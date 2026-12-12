/**
 * ==========================================================================================
 * DATEI: tools/voice-worker/src/worker.js
 * ZWECK: Schlanker Cloudflare-Worker-Proxy für den OpenFireMap Voice-First-Assistenten.
 * ==========================================================================================
 * Unterstützt beide Test-Optionen hinter demselben Vertrag:
 *   - Option 1 ('gemini'):     Google Gemini Flash (natives Audio + Tool-Calling in 1 Request)
 *   - Option 2 ('cloudflare'): Cloudflare Workers AI (Whisper + Tool-Calling im eigenen CF-Account)
 *
 * Sicherheits- & Datenschutz-Leitplanken:
 *   - System-Prompt & Tool-Schemas liegen fest serverseitig (Single Source of Truth aus registry.js).
 *   - Kein Logging von Audio, Transkripten oder Nutzereingaben.
 *   - Strikte CORS-Allowlist, Größenlimits (1 MB Audio / 400 Zeichen Text), Rate-Limit & Tagescap.
 *   - Keine Secrets oder Betriebsdaten im Repo (API-Key nur als Wrangler-Secret).
 */

import {
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOL_SCHEMAS,
  ASSISTANT_TOOL_NAMES,
  MAX_TOOL_CHAIN
} from '../../../src/js/assistant/registry.js';

const MAX_AUDIO_BYTES = 1_000_000;
const MAX_UPLOAD_BODY_BYTES = 1_100_000; // Content-Length-Obergrenze vor formData()
const MAX_COMMAND_BODY_BYTES = 16 * 1024;
const MAX_TEXT_CHARS = 400;
const MAX_HISTORY_ITEMS = 2;
const DEFAULT_ALLOWED_ORIGINS = ['https://openfiremap.org'];
const DEFAULT_ALLOWED_PROVIDERS = ['cloudflare'];
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_CF_STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
const DEFAULT_CF_LLM_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const WHISPER_FIRE_PROMPT =
  'Feuerwehr, OpenFireMap, Unterflurhydrant, Überflurhydrant, Wandhydrant, Saugstelle, Löschwasserteich, Löschwasserbehälter, Zisterne, DN 80, DN 100, DN 150, Doppel-B, Schlauchleitung, BayernAtlas, Defibrillator, fehlende Fotos.';

// Schutzgrenzen:
// - Mit Binding VOICE_RATE_LIMITER ([[ratelimits]] in wrangler.toml) zählt das Minutenlimit je IP über alle Isolates
//   eines Cloudflare-Standorts.
// - Mit Binding VOICE_DAILY_BUDGET (Durable Object `DailyBudgetCounter`) zählt das Tagesbudget (`DAILY_LIMIT`) atomar
//   und weltweit verbindlich über alle Rechenzentren und Isolate-Neustarts hinweg.
// - Ohne Bindings (z. B. lokale Tests) greifen die In-Memory-Grenzen je Isolate als Rückfallebene.
const ipHits = new Map();
let dailyCount = { day: '', count: 0 };

/**
 * Weltweit verbindlicher Tageszähler (Cloudflare Durable Object, SQLite-Backend).
 * Zählt atomar pro UTC-Tag (`YYYY-MM-DD`) unter genau einem globalen Schlüssel (`global-daily-budget`).
 */
export class DailyBudgetCounter {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
    }
    const rawLimit = Number(body?.limit);
    const perDay = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 500;
    const explicitDay =
      typeof body?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;

    const run = async () => {
      // Tag erst innerhalb des serialisierten Durable-Object-Abschnitts bestimmen, damit
      // verzögerte Anfragen um Mitternacht UTC niemals einen neueren Tageszähler überschreiben.
      const day = explicitDay || new Date().toISOString().slice(0, 10);
      const key = `day:${day}`;
      const current = Number(await this.state.storage.get(key)) || 0;
      if (current >= perDay) {
        return { allowed: false, count: current, limit: perDay, day };
      }
      const next = current + 1;
      await this.state.storage.put(key, next);
      // Nur streng ältere Tageseinträge aufräumen (ISO-8601-Schlüssel sind lexikografisch sortiert)
      if (typeof this.state.storage.list === 'function' && typeof this.state.storage.delete === 'function') {
        const entries = await this.state.storage.list({ prefix: 'day:' });
        const stale = [];
        for (const k of entries.keys()) {
          if (k < key) stale.push(k);
        }
        if (stale.length) {
          await this.state.storage.delete(stale);
        }
      }
      return { allowed: true, count: next, limit: perDay, day };
    };

    const result =
      typeof this.state.blockConcurrencyWhile === 'function'
        ? await this.state.blockConcurrencyWhile(run)
        : await run();

    return new Response(JSON.stringify(result), {
      status: result.allowed ? 200 : 429,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }
}

function resetDailyIfNeeded(now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (dailyCount.day !== day) {
    dailyCount = { day, count: 0 };
  }
}

export function checkRateLimits({ ip, now = Date.now(), perMinute = 20, perDay = 500, skipDaily = false }) {
  if (!skipDaily) {
    resetDailyIfNeeded(now);
    if (dailyCount.count >= perDay) {
      return { allowed: false, reason: 'daily_limit' };
    }
  }
  const key = ip || 'unknown';
  const windowStart = now - 60_000;
  const recent = (ipHits.get(key) || []).filter((ts) => ts > windowStart);
  if (recent.length >= perMinute) {
    ipHits.set(key, recent);
    return { allowed: false, reason: 'ip_rate_limit' };
  }
  recent.push(now);
  ipHits.set(key, recent);
  if (!skipDaily) {
    dailyCount.count += 1;
  }
  return { allowed: true };
}

function consumeIsolateDailyBudget(perDay, now = Date.now()) {
  resetDailyIfNeeded(now);
  if (dailyCount.count >= perDay) {
    return { allowed: false, reason: 'daily_limit' };
  }
  dailyCount.count += 1;
  return { allowed: true };
}

async function consumeGlobalDailyBudget(env, perDay) {
  const binding = env?.VOICE_DAILY_BUDGET;
  if (!binding || typeof binding.idFromName !== 'function' || typeof binding.get !== 'function') {
    return null;
  }
  try {
    const id = binding.idFromName('global-daily-budget');
    const stub = binding.get(id);
    const req = new Request('https://daily-budget/consume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: perDay })
    });
    const res = await stub.fetch(req);
    if (res.status === 429) {
      return { allowed: false, reason: 'daily_limit' };
    }
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.allowed === false) {
      return { allowed: false, reason: 'daily_limit' };
    }
    return { allowed: true };
  } catch {
    return null;
  }
}

export function resetRateLimitsForTests() {
  ipHits.clear();
  dailyCount = { day: '', count: 0 };
}

function getAllowedOrigins(env) {
  if (typeof env?.ALLOWED_ORIGINS === 'string' && env.ALLOWED_ORIGINS.trim()) {
    return env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return DEFAULT_ALLOWED_ORIGINS;
}

function getAllowedProviders(env) {
  if (typeof env?.ALLOWED_PROVIDERS === 'string' && env.ALLOWED_PROVIDERS.trim()) {
    const list = env.ALLOWED_PROVIDERS.split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((p) => p === 'cloudflare' || p === 'gemini');
    if (list.length) return list;
  }
  return DEFAULT_ALLOWED_PROVIDERS;
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = getAllowedOrigins(env);
  const allowOrigin = allowed.includes(origin) ? origin : '';
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Voice-Token',
    Vary: 'Origin'
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function jsonResponse(body, status, request, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request, env)
    }
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Konvertiert JSON-Schema-Tools in Gemini-`functionDeclarations` (ohne additionalProperties). */
function stripAdditionalProperties(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(stripAdditionalProperties);
  const copy = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'additionalProperties') continue;
    copy[k] = stripAdditionalProperties(v);
  }
  return copy;
}

function toGeminiTools() {
  return [
    {
      functionDeclarations: ASSISTANT_TOOL_SCHEMAS.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: stripAdditionalProperties(t.parameters)
      }))
    }
  ];
}

function toOpenAiStyleTools() {
  return ASSISTANT_TOOL_SCHEMAS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters
    }
  }));
}

function sanitizeToolCall(rawCall) {
  if (!rawCall || typeof rawCall.name !== 'string') return null;
  if (!ASSISTANT_TOOL_NAMES.includes(rawCall.name)) return null;
  let args = rawCall.arguments ?? rawCall.args ?? {};
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    args = {};
  }
  return { name: rawCall.name, arguments: args };
}

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  const out = [];
  for (const item of rawHistory.slice(-MAX_HISTORY_ITEMS)) {
    const text = typeof item?.text === 'string' ? item.text.trim().slice(0, 140) : '';
    const tools = Array.isArray(item?.tools)
      ? item.tools.filter((t) => typeof t === 'string' && ASSISTANT_TOOL_NAMES.includes(t)).slice(0, MAX_TOOL_CHAIN)
      : [];
    if (text || tools.length) out.push({ text, tools });
  }
  return out;
}

function buildContextLine({ lang = 'de', zoom = null, layer = null, history = [] }) {
  const parts = [`Sprache: ${lang}`];
  if (Number.isFinite(zoom)) parts.push(`Zoom: ${zoom}`);
  if (layer) parts.push(`Aktive Ebene: ${layer}`);
  let line = `Kartenkontext (${parts.join(', ')}). Keine GPS-Koordinaten vorhanden.`;
  if (history.length) {
    const histText = history
      .map((h) => `„${h.text}“ → [${h.tools.join(', ')}]`)
      .join(' | ');
    line += `\nVorherige Befehle dieser Sitzung (für Folgefragen): ${histText}`;
  }
  return line;
}

/**
 * Deterministischer Ultra-Fast-Path (0 ms LLM) für eindeutige, kurze Kartenbefehle
 * direkt nach der Spracherkennung. Kombinierte Befehle („… und …“) oder Rückfragen
 * gehen weiterhin an das Sprachmodell.
 *
 * @param {string} rawText
 * @returns {{ name: string, arguments: Record<string, unknown> } | null}
 */
export function matchInstantVoiceCommand(rawText) {
  const clean = String(rawText || '')
    .toLowerCase()
    .replace(/[.,!?;:„“"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  const words = clean.split(' ');
  // Komplexe/kombinierte Befehle immer ans LLM geben
  if (words.length > 7 || /\b(und|oder|aber|sowie|gehe|suche|hydrant|saugstelle|teich|zisterne|schlauch|pumpe|übung|vergleiche|tag|hilfe|funk|ruf)\b/.test(clean)) {
    return null;
  }

  const isOff = /\b(aus|ausschalten|beenden|weg|deaktivieren|verstecken)\b/.test(clean);

  if (/\b(fehlende fotos|fotolücken|ohne foto|ohne fotos)\b/.test(clean)) {
    return { name: 'map_control', arguments: { photoGapsMode: !isOff } };
  }
  if (/\b(radius|100 meter|hundert meter|hydrantenradius)\b/.test(clean)) {
    return { name: 'map_control', arguments: { hydrantRadius: !isOff } };
  }
  if (/\b(bayern|bayerisch|bayerische|bayerischen|vermessungsamt|vermessungsamtskarte|vermessungsverwaltung|bayernatlas)\b/.test(clean)) {
    const isAerial = /\b(luftbild|satellit|dop)\b/.test(clean);
    return { name: 'map_control', arguments: { layer: isAerial ? 'bayern_dop' : 'bayern' } };
  }
  if (/\b(nacht|nachtmodus|dunkel|dark)\b/.test(clean)) {
    return { name: 'map_control', arguments: { layer: 'ofm_night' } };
  }
  if (/\b(satellit|satellitenbild|luftbild)\b/.test(clean)) {
    return { name: 'map_control', arguments: { layer: 'satellite' } };
  }
  if (/\b(basiskarte|openfiremap|ofm)\b/.test(clean)) {
    return { name: 'map_control', arguments: { layer: 'ofm' } };
  }
  if (/\b(topo|topografie|topografisch)\b/.test(clean)) {
    return { name: 'map_control', arguments: { layer: 'topo' } };
  }
  if (/\b(standardkarte|standard|osm)\b/.test(clean)) {
    return { name: 'map_control', arguments: { layer: 'osm' } };
  }
  if (/\b(reinzoomen|hineinzoomen|näher ran|zoom rein)\b/.test(clean)) {
    return { name: 'map_control', arguments: { zoomDelta: 2 } };
  }
  if (/\b(rauszoomen|herauszoomen|weiter weg|zoom raus)\b/.test(clean)) {
    return { name: 'map_control', arguments: { zoomDelta: -2 } };
  }
  if (/\b(teile|teilen|schick|schicke|senden)\b/.test(clean) && /\b(position|standort|karte|bild|whatsapp)\b/.test(clean)) {
    const useCenter = /\b(kartenmitte|ausschnitt)\b/.test(clean);
    return { name: 'share_position_card', arguments: { anchor: useCenter ? 'map_center' : 'user_location' } };
  }

  // Kurzer Orts-Sprung: „Springe nach Weißenbach“ / „Zeig mir Schnaittach“
  const gotoMatch = String(rawText || '')
    .trim()
    .replace(/[.!?]+$/, '')
    .match(/^(?:springe|spring|geh|gehe|flieg|fliege|zeig|zeige)(?:\s+mal|\s+mir)?\s+(?:nach|zu|in)\s+(.{2,80})$/i);
  if (gotoMatch && gotoMatch[1]) {
    return { name: 'map_control', arguments: { gotoQuery: gotoMatch[1].trim() } };
  }

  return null;
}

/**
 * Option 1: Google Gemini Flash (natives Audio + Tool-Calling in 1 Request).
 */
export async function runGeminiProvider({ audioBytes, mimeType, text, context, env, fetchImpl = fetch }) {
  if (!env?.GEMINI_API_KEY) {
    throw Object.assign(new Error('GEMINI_API_KEY ist im Worker nicht konfiguriert.'), { status: 503 });
  }
  const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const parts = [{ text: buildContextLine(context) }];

  if (audioBytes) {
    parts.push({
      inlineData: {
        mimeType: mimeType || 'audio/webm',
        data: arrayBufferToBase64(audioBytes)
      }
    });
    parts.push({
      text: 'Höre dir den kurzen deutschen Feuerwehr-Sprachbefehl an. Gib als kurzen Text exakt wieder, was der Nutzer gesagt hat (nur das Transkript, 1 Zeile), UND rufe 1 bis höchstens 3 passende Tools in Reihenfolge auf (oder lehne kurz in 1 Satz ab, falls außerhalb von OpenFireMap).'
    });
  } else {
    parts.push({ text });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: ASSISTANT_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts }],
      tools: toGeminiTools(),
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 350,
        thinkingConfig: { thinkingLevel: 'minimal' }
      }
    })
  });

  if (!res.ok) {
    throw Object.assign(new Error(`Gemini-API Fehler (HTTP ${res.status}).`), { status: 502 });
  }

  const data = await res.json();
  const candidateParts = data?.candidates?.[0]?.content?.parts || [];
  const toolCalls = [];
  const textParts = [];

  for (const part of candidateParts) {
    if (part.functionCall && toolCalls.length < MAX_TOOL_CHAIN) {
      const clean = sanitizeToolCall({ name: part.functionCall.name, arguments: part.functionCall.args });
      if (clean) toolCalls.push(clean);
    }
    if (typeof part.text === 'string' && part.text.trim()) {
      textParts.push(part.text.trim());
    }
  }

  const toolCall = toolCalls[0] || null;
  const spokenTranscript = text || (toolCall ? textParts.join(' ').trim().slice(0, 200) : '');

  return {
    provider: 'gemini',
    transcript: spokenTranscript,
    toolCall,
    toolCalls,
    refusal: !toolCall ? textParts.join(' ').slice(0, 300) || 'Befehl konnte keinem Werkzeug zugeordnet werden.' : null
  };
}

/**
 * Option 2: Cloudflare Workers AI (Whisper + Tool-Calling direkt im eigenen CF-Account).
 */
export async function runCloudflareAiProvider({ audioBytes, text, context, env }) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    throw Object.assign(new Error('Cloudflare AI-Binding (env.AI) ist nicht konfiguriert.'), { status: 503 });
  }

  let transcript = typeof text === 'string' ? text.trim() : '';

  if (audioBytes && !transcript) {
    const sttModel = env.CF_STT_MODEL || DEFAULT_CF_STT_MODEL;
    // whisper-large-v3-turbo erwartet Base64-String; älteres @cf/openai/whisper ein Byte-Array
    const audioPayload = sttModel.includes('v3-turbo')
      ? arrayBufferToBase64(audioBytes)
      : [...new Uint8Array(audioBytes)];
    const sttRes = await env.AI.run(sttModel, {
      audio: audioPayload,
      language: context.lang || 'de',
      initial_prompt: WHISPER_FIRE_PROMPT
    });
    transcript = typeof sttRes?.text === 'string' ? sttRes.text.trim() : '';
    if (!transcript) {
      return {
        provider: 'cloudflare',
        transcript: '',
        toolCall: null,
        toolCalls: [],
        refusal: 'Keine Sprache erkannt – bitte kurz wiederholen.'
      };
    }
  }

  // Eindeutige Kurzbefehle sofort ohne LLM-Runde ausführen (0 ms LLM-Latenz)
  const instantCall = matchInstantVoiceCommand(transcript);
  if (instantCall) {
    return {
      provider: 'cloudflare',
      transcript,
      toolCall: instantCall,
      toolCalls: [instantCall],
      refusal: null
    };
  }

  const llmModel = env.CF_LLM_MODEL || DEFAULT_CF_LLM_MODEL;
  const llmRes = await env.AI.run(llmModel, {
    messages: [
      { role: 'system', content: ASSISTANT_SYSTEM_PROMPT },
      { role: 'user', content: `${buildContextLine(context)}\nNutzerbefehl: ${transcript}` }
    ],
    tools: toOpenAiStyleTools(),
    max_tokens: 450,
    temperature: 0.1
  });

  const rawCalls = llmRes?.tool_calls || llmRes?.choices?.[0]?.message?.tool_calls || [];
  const toolCalls = [];
  if (Array.isArray(rawCalls)) {
    for (const raw of rawCalls) {
      if (toolCalls.length >= MAX_TOOL_CHAIN) break;
      const clean = sanitizeToolCall({
        name: raw?.name || raw?.function?.name,
        arguments: raw?.arguments ?? raw?.function?.arguments
      });
      if (clean) toolCalls.push(clean);
    }
  }
  const toolCall = toolCalls[0] || null;

  const fallbackText =
    typeof llmRes?.response === 'string'
      ? llmRes.response.trim()
      : typeof llmRes?.choices?.[0]?.message?.content === 'string'
        ? llmRes.choices[0].message.content.trim()
        : '';

  return {
    provider: 'cloudflare',
    transcript,
    toolCall,
    toolCalls,
    refusal: !toolCall ? fallbackText.slice(0, 300) || 'Befehl konnte keinem Werkzeug zugeordnet werden.' : null
  };
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Begrenzt auch Anfragen ohne Content-Length, bevor der JSON-Parser Daten übernimmt.
async function readCommandBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_COMMAND_BODY_BYTES) {
    throw Object.assign(new Error('Textbefehl zu groß.'), { status: 413 });
  }
  if (!request.body) throw Object.assign(new Error('JSON fehlt.'), { status: 400 });
  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_COMMAND_BODY_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > buffer.byteLength) {
        void reader.cancel().catch(() => {});
        throw Object.assign(new Error('Textbefehl zu groß.'), { status: 413 });
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder().decode(buffer.subarray(0, length)));
  } catch {
    throw Object.assign(new Error('Ungültiges JSON.'), { status: 400 });
  }
}

export async function handleWorkerRequest(request, env = {}, { fetchImpl = fetch } = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405, request, env);
  }

  const allowedOrigins = getAllowedOrigins(env);
  const origin = request.headers.get('Origin') || '';
  if (origin && !allowedOrigins.includes(origin)) {
    return jsonResponse({ error: 'Origin not allowed' }, 403, request, env);
  }

  // Optionales Test-Secret (VOICE_TEST_TOKEN): Wenn gesetzt, lehnt der Worker alle
  // Anfragen ohne passendes X-Voice-Token sofort mit 401 ab – bevor KI-Aufrufe entstehen.
  // Ist kein Token gesetzt, ist ein erlaubter Origin zwingend erforderlich (kein offener curl-Zugang).
  const expectedToken = typeof env?.VOICE_TEST_TOKEN === 'string' ? env.VOICE_TEST_TOKEN.trim() : '';
  if (expectedToken) {
    const provided = (request.headers.get('X-Voice-Token') || '').trim();
    if (!timingSafeEqual(provided, expectedToken)) {
      return jsonResponse({ error: 'Unauthorized' }, 401, request, env);
    }
  } else if (!origin) {
    return jsonResponse({ error: 'Origin required' }, 403, request, env);
  }

  const rawPerMinute = Number(env.RATE_LIMIT_PER_MIN);
  const perMinute = Number.isFinite(rawPerMinute) && rawPerMinute > 0 ? Math.floor(rawPerMinute) : 20;
  const rawPerDay = Number(env.DAILY_LIMIT);
  const perDay = Number.isFinite(rawPerDay) && rawPerDay > 0 ? Math.floor(rawPerDay) : 500;

  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (env.VOICE_RATE_LIMITER && typeof env.VOICE_RATE_LIMITER.limit === 'function') {
    let shared;
    try {
      shared = await env.VOICE_RATE_LIMITER.limit({ key: `ip:${ip}` });
    } catch {
      shared = null; // Binding gestört: nicht blockieren, die In-Memory-Grenzen greifen weiter
    }
    if (shared && shared.success === false) {
      return jsonResponse({ error: 'Rate limit exceeded', reason: 'ip_rate_limit' }, 429, request, env);
    }
  }
  // 1. Minutenlimit je IP zuerst prüfen (damit Spammer das globale Tagesbudget nicht verbrauchen)
  const minuteCheck = checkRateLimits({ ip, perMinute, perDay, skipDaily: true });
  if (!minuteCheck.allowed) {
    return jsonResponse({ error: 'Rate limit exceeded', reason: minuteCheck.reason }, 429, request, env);
  }
  // 2. Globales Tagesbudget (Durable Object VOICE_DAILY_BUDGET) oder Rückfall auf Isolate-Zähler
  const globalDaily = await consumeGlobalDailyBudget(env, perDay);
  const dailyCheck = globalDaily ?? consumeIsolateDailyBudget(perDay);
  if (!dailyCheck.allowed) {
    return jsonResponse({ error: 'Rate limit exceeded', reason: dailyCheck.reason }, 429, request, env);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');

  const allowedProviders = getAllowedProviders(env);
  let provider = allowedProviders.includes(env.DEFAULT_PROVIDER) ? env.DEFAULT_PROVIDER : allowedProviders[0];
  let audioBytes = null;
  let mimeType = 'audio/webm';
  let text = '';
  const context = { lang: 'de', zoom: null, layer: null, history: [] };

  try {
    if (path === '/v1/voice') {
      const contentLength = Number(request.headers.get('Content-Length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BODY_BYTES) {
        return jsonResponse({ error: 'Sprachaufnahme ist zu groß (maximal 1 MB).' }, 413, request, env);
      }
      const form = await request.formData();
      const audio = form.get('audio');
      if (!audio || typeof audio.arrayBuffer !== 'function') {
        return jsonResponse({ error: 'Audio-Feld fehlt.' }, 400, request, env);
      }
      audioBytes = await audio.arrayBuffer();
      if (audioBytes.byteLength === 0 || audioBytes.byteLength > MAX_AUDIO_BYTES) {
        return jsonResponse({ error: 'Audio leer oder größer als 1 MB.' }, 400, request, env);
      }
      mimeType = audio.type || 'audio/webm';
      const reqProvider = String(form.get('provider') || '').trim().toLowerCase();
      if (reqProvider && !allowedProviders.includes(reqProvider)) {
        return jsonResponse({ error: 'Angeforderter Anbieter ist nicht freigeschaltet.' }, 400, request, env);
      }
      if (reqProvider) provider = reqProvider;
      context.lang = String(form.get('lang') || 'de').slice(0, 8);
      const z = Number(form.get('zoom'));
      if (Number.isFinite(z)) context.zoom = Math.round(z);
      const l = form.get('layer');
      if (typeof l === 'string' && l.trim()) context.layer = l.trim().slice(0, 32);
      const h = form.get('history');
      if (typeof h === 'string' && h.trim()) {
        try {
          context.history = sanitizeHistory(JSON.parse(h));
        } catch {
          context.history = [];
        }
      }
    } else if (path === '/v1/command') {
      const body = await readCommandBody(request);
      text = typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_TEXT_CHARS) : '';
      if (!text) {
        return jsonResponse({ error: 'Textbefehl fehlt.' }, 400, request, env);
      }
      const reqProvider = String(body?.provider || '').trim().toLowerCase();
      if (reqProvider && !allowedProviders.includes(reqProvider)) {
        return jsonResponse({ error: 'Angeforderter Anbieter ist nicht freigeschaltet.' }, 400, request, env);
      }
      if (reqProvider) provider = reqProvider;
      context.lang = String(body?.lang || 'de').slice(0, 8);
      if (Number.isFinite(body?.zoom)) context.zoom = Math.round(body.zoom);
      if (typeof body?.layer === 'string' && body.layer.trim()) context.layer = body.layer.trim().slice(0, 32);
      context.history = sanitizeHistory(body?.history);
    } else {
      return jsonResponse({ error: 'Not Found' }, 404, request, env);
    }

    const result =
      provider === 'gemini'
        ? await runGeminiProvider({ audioBytes, mimeType, text, context, env, fetchImpl })
        : await runCloudflareAiProvider({ audioBytes, text, context, env });

    return jsonResponse(result, 200, request, env);
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 500;
    if (status === 413) return jsonResponse({ error: 'Textbefehl ist zu groß (maximal 16 KiB).' }, status, request, env);
    if (status === 400) return jsonResponse({ error: 'Ungültiger JSON-Textbefehl.' }, status, request, env);
    // Keine internen Anbieter-Fehlermeldungen 1:1 nach außen geben
    const safeError =
      status === 503
        ? 'Sprachdienst ist derzeit nicht konfiguriert.'
        : status === 502
          ? 'Sprachdienst vorübergehend nicht erreichbar.'
          : 'Interner Fehler im Sprach-Proxy.';
    return jsonResponse({ error: safeError }, status, request, env);
  }
}

export default {
  fetch(request, env) {
    return handleWorkerRequest(request, env);
  }
};
