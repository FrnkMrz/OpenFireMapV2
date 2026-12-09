# OpenFireMap Voice-Worker (Prototyp für Option 1 & Option 2)

Schlanker Cloudflare-Worker-Proxy für die Voice-First-Bedienung von OpenFireMap.  
Beide Anbieter laufen über denselben Vertrag (`POST /v1/voice` für Audio, `POST /v1/command` für Text-Korrekturen):

- **Option 1 (`provider=gemini`)**: Google Gemini Flash — natives Audio-Input + Tool-Calling in **einem** Request.
- **Option 2 (`provider=cloudflare`)**: Cloudflare Workers AI — Whisper + Tool-Calling direkt im bestehenden Cloudflare-Account (Zielkandidat).

## Lokal testen (zusammen mit `npm run dev` auf Port 5173)

1. Beispiel-Konfiguration kopieren (bleibt lokal, nicht committen):
   ```bash
   cp tools/voice-worker/wrangler.toml.example tools/voice-worker/wrangler.toml
   ```
2. Für **Option 1 (Gemini)** lokal eine `.dev.vars` in `tools/voice-worker/` anlegen:
   ```text
   GEMINI_API_KEY=dein_key_hier
   ```
   *(Für **Option 2 / Cloudflare Workers AI** braucht es keinen extra API-Key — nur `wrangler login` im bestehenden Cloudflare-Account.)*
3. Worker lokal starten:
   ```bash
   cd tools/voice-worker && npx wrangler dev --port 8787
   ```
4. OpenFireMap lokal mit Feature-Flag öffnen:
   - **Option 2 (Cloudflare Workers AI):**  
     `http://localhost:5173/?voice=1&voice_endpoint=http://localhost:8787&voice_provider=cloudflare`
   - **Option 1 (Gemini Flash):**  
     `http://localhost:5173/?voice=1&voice_endpoint=http://localhost:8787&voice_provider=gemini`

## Deploy für private Handy-Tests (mit `VOICE_TEST_TOKEN`)
1. Worker in den eigenen Cloudflare-Account deployen (nur Option 2 / Cloudflare Workers AI nötig, kein `GEMINI_API_KEY` erforderlich):
   ```bash
   cd tools/voice-worker
   npx wrangler deploy
   ```
2. Zufälliges Test-Token als Worker-Secret setzen (niemals ins Repo committen!):
   ```bash
   openssl rand -hex 16 | npx wrangler secret put VOICE_TEST_TOKEN
   ```
   Sobald `VOICE_TEST_TOKEN` gesetzt ist, lehnt der Worker jede Anfrage ohne passendes `X-Voice-Token` sofort mit `HTTP 401` ab — bevor ein KI-Aufruf entsteht.
3. Im eigenen Handy-Lesezeichen öffnen:
   `https://openfiremap.org/?voice=1&voice_endpoint=<WORKER_URL>&voice_provider=cloudflare&voice_token=<DEIN_TOKEN>`

## Sicherheit & Datenschutz
- System-Prompt und Tool-Schemas werden direkt aus `src/js/assistant/registry.js` eingebunden (serverseitig fest).
- Kein Logging von Audio, Transkripten oder Nutzereingaben.
- Hartes Limit: max. 1 MB Audio, max. 400 Zeichen Text, Rate-Limit pro IP + Tagescap. Das Minutenlimit zählt mit dem
  Binding `VOICE_RATE_LIMITER` (`[[ratelimits]]`, siehe `wrangler.toml.example`) über alle Isolates eines Standorts,
  ohne Binding nur je Isolate. Das Tagesbudget zählt weiter je Isolate (weltweit verbindlich nur mit Durable Object),
  darum in Produktion `VOICE_TEST_TOKEN` gesetzt lassen.
- Optionales Secret `VOICE_TEST_TOKEN` schützt Test-Deployments vor fremder Nutzung (HTTP 401 ohne Token).
