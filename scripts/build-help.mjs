// Baut die Hilfe-Seiten (/help/) aus Layout, Seitenvorlagen und Texten je Sprache.
//
// Quellen (alle unter help/):
//   layout.html        Rahmen jeder Seite (Kopf, CSP, Kopfzeile, Fuß)
//   pages/<seite>.html Inhalt einer Seite
//   text/<sprache>.json Texte, flach mit Punkt-Schlüsseln ("hero.title"); Werte dürfen einfache Inline-Auszeichnung
//                      enthalten (<strong>, <kbd>, <a>), weil sie nur aus dem Repo kommen
//   shots.json         Hotspot-Positionen der Bildschirmfotos (help/screenshots.mjs)
//
//   content/<sprache>/<seite>.md Anleitungsseiten (Markdown mit Frontmatter und Blöcken, siehe renderArticle)
//   article.html       Rahmen einer Anleitungsseite (Kopf, Inhaltsverzeichnis, Blättern)
//
// Platzhalter in Layout und Vorlagen:
//   {{schlüssel}}          Text aus text/<sprache>.json (fehlt er, bricht der Build ab)
//   {{@lang}}, {{@home}}, {{@content}}, {{@page}}, {{@languageLinks}}, {{@alternates}}
//   {{@img:desktop}}       Pfad des Bildschirmfotos dieser Sprache (desktop, mobile, mobile-menu)
//   {{@spot:desktop:search}} data-x/data-y (Prozent) für einen Hotspot
//   <!--only:de-->…<!--/only-->  erscheint nur in den genannten Sprachen (Komma-Liste), z. B. für Seiten mit languages: de
//
// Ausgabe: help/index.html (Standardsprache) und help/<sprache>/index.html (weitere aktive Sprachen).
// Die erzeugten Dateien sind nicht versioniert (.gitignore); vite.config.mjs ruft buildHelpPages() vor jedem Lauf auf.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { renderLegend } from './help-basemap-legend.mjs';

export const HELP_DEFAULT_LANG = 'de';
export const HELP_X_DEFAULT_LANG = 'en';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** URL-Pfad einer Seite in einer Sprache ("index" ist die Startseite) */
export function helpUrl(lang, page = 'index') {
  const base = lang === HELP_DEFAULT_LANG ? '/help/' : `/help/${lang}/`;
  return page === 'index' ? base : `${base}${page}/`;
}

/** Dateipfad (relativ zum Repo) der erzeugten Seite */
export function helpOutFile(lang, page = 'index') {
  const parts = ['help'];
  if (lang !== HELP_DEFAULT_LANG) parts.push(lang);
  if (page !== 'index') parts.push(page);
  return join(...parts, 'index.html');
}

/** Sprachen mit Textdatei, in der Reihenfolge des gemeinsamen Sprachkatalogs. */
export function listHelpLanguages(root = defaultRoot) {
  const config = JSON.parse(readFileSync(join(root, 'help', 'languages.json'), 'utf8'));
  if (config.default !== HELP_DEFAULT_LANG || config.xDefault !== HELP_X_DEFAULT_LANG) throw new Error('Standardsprachen in help/languages.json und build-help.mjs stimmen nicht überein');
  const codes = new Set(config.languages.map(({ code }) => code));
  if (codes.size !== config.languages.length) throw new Error('help/languages.json enthält doppelte Sprachcodes');
  if (config.languages.some(({ code, name }) => !/^[a-z]+$/.test(code) || !name)) throw new Error('Jede Sprache braucht einen gültigen Code und einen nativen Namen');
  if (config.languages.some(({ dir, hreflang }) => (dir && !['ltr', 'rtl'].includes(dir)) || (hreflang && !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(hreflang)))) throw new Error('Ungültige Schreibrichtung oder hreflang-Angabe in help/languages.json');
  if (!codes.has(config.default) || !codes.has(config.xDefault)) throw new Error('Standard- und x-default-Sprache fehlen im Sprachkatalog');

  const appLanguages = new Set(readdirSync(join(root, 'src', 'js', 'lang')).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '')));
  if (appLanguages.size !== codes.size || [...appLanguages].some((code) => !codes.has(code))) throw new Error('help/languages.json muss dieselben Sprachcodes wie src/js/lang/ enthalten');

  const textDir = join(root, 'help', 'text');
  const present = new Set(readdirSync(textDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')));
  const unknown = [...present].filter((code) => !codes.has(code));
  if (unknown.length) throw new Error(`Unbekannte Hilfe-Sprachen in help/text: ${unknown.join(', ')}`);
  const langs = config.languages.filter(({ code }) => present.has(code)).map(({ code }) => code);
  for (const required of [config.default, config.xDefault]) {
    if (!present.has(required)) throw new Error(`Basissprache ${required} fehlt in help/text`);
  }
  return langs;
}

// Bleibt für Build- und Testwerkzeuge einfach nutzbar; die Liste kommt aus help/text/.
export const HELP_LANGS = listHelpLanguages();

export function loadHelpText(root, lang) {
  return JSON.parse(readFileSync(join(root, 'help', 'text', `${lang}.json`), 'utf8'));
}

export function listHelpPages(root) {
  return readdirSync(join(root, 'help', 'pages'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => f.replace(/\.html$/, ''))
    .map((f) => (f === 'start' ? 'index' : f))
    .sort();
}

/** Entfernt Abschnitte <!--only:de,…-->…<!--/only-->, die nicht für diese Sprache gelten (vor dem Einsetzen der Texte). */
export function stripOtherLanguages(template, lang) {
  return template.replace(/<!--only:([a-z,\s]+)-->([\s\S]*?)<!--\/only-->/g, (_m, list, inner) =>
    list.split(',').map((code) => code.trim()).includes(lang) ? inner : '');
}

/**
 * Sprachen einer Anleitungsseite: Frontmatter "languages: de" (Komma-Liste) in der deutschen Fassung beschränkt
 * die Seite auf diese Sprachen (z. B. Inhalte, die nur für Deutschland gelten). Ohne Angabe: alle Hilfe-Sprachen.
 */
export function articleLanguages(meta, helpLangs) {
  if (!meta.languages) return helpLangs;
  const list = meta.languages.split(',').map((code) => code.trim()).filter(Boolean);
  if (!list.includes(HELP_DEFAULT_LANG)) throw new Error(`languages: ${meta.languages} muss ${HELP_DEFAULT_LANG} enthalten`);
  return helpLangs.filter((code) => list.includes(code));
}

/** Setzt alle Platzhalter ein. Unbekannte Schlüssel sind ein Fehler, damit kein "{{…}}" ausgeliefert wird. */
/** Nutzt bis zur Aufnahme lokalisierter Screenshots die englischen Bilder als Vorlage. */
function helpImageLanguage(root, lang, image) {
  if (!root) return lang;
  return existsSync(join(root, 'public', 'help', 'img', `${lang}-${image}.jpg`)) ? lang : HELP_X_DEFAULT_LANG;
}

export function renderTemplate(template, { root, text, vars, shots, lang, file }) {
  return stripOtherLanguages(template, lang).replace(/\{\{\s*([@\w.:-]+)\s*\}\}/g, (_m, key) => {
    if (key.startsWith('@img:')) return `/help/img/${helpImageLanguage(root, lang, key.slice(5))}-${key.slice(5)}.jpg`;
    if (key.startsWith('@spot:')) {
      const [, device, id] = key.split(':');
      const p = shots?.[lang]?.[device]?.[id] || shots?.[HELP_X_DEFAULT_LANG]?.[device]?.[id];
      if (!p) throw new Error(`${file}: Hotspot ${device}:${id} fehlt in help/shots.json (${lang})`);
      // Als Datenattribute: help.js setzt die Lage per CSSOM (die CSP erlaubt keine style-Attribute)
      return `data-x="${p.x}" data-y="${p.y}"`;
    }
    if (key.startsWith('@')) {
      const name = key.slice(1);
      if (!(name in vars)) throw new Error(`${file}: unbekannte Variable ${key}`);
      return vars[name];
    }
    if (!(key in text)) throw new Error(`${file}: Text "${key}" fehlt in help/text/${lang}.json`);
    return text[key];
  });
}

/** Breite und Höhe eines JPEG aus dem SOF-Abschnitt (für width/height am <img>, gegen Layout-Sprünge) */
export function jpegSize(buffer) {
  let i = 2;
  while (i < buffer.length) {
    if (buffer[i] !== 0xff) { i++; continue; }
    const marker = buffer[i + 1];
    const len = buffer.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('JPEG ohne Größenangabe');
}

/** Liest einfache Frontmatter ("schlüssel: wert" je Zeile) */
export function parseFrontmatter(src, file) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error(`${file}: Frontmatter fehlt`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  for (const k of ['title', 'description', 'eyebrow', 'lead', 'order']) {
    if (!meta[k]) throw new Error(`${file}: Frontmatter "${k}" fehlt`);
  }
  return { meta, body: src.slice(m[0].length) };
}

export function listArticles(root) {
  const dir = join(root, 'help', 'content', HELP_DEFAULT_LANG);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
}

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Wandelt eine Anleitungsseite (Markdown) in HTML. Zusätzlich zu Markdown:
 *   ## Überschrift {#id}          feste Anker-ID (gleich in allen Sprachen), landet im Inhaltsverzeichnis
 *   :::tip|note|warn [Titel]     Hinweiskasten
 *   :::figure bild frame=browser|phone|plain spots=a,b,c [set=name]
 *   :::figure bild pair=bild2 labels=A,B   zwei Bilder nebeneinander (Unterstrich in Beschriftung = Leerzeichen)
 *   Bildunterschrift
 *   :::                          Bildschirmfoto mit nummerierten Markierungen aus help/shots.json (<sprache>.<bild> bzw. <sprache>.<set>)
 *   :::steps                     die folgende nummerierte Liste als Schrittfolge
 *   :::diagram name
 *   Bildunterschrift
 *   :::                          Schaubild help/diagrams/<sprache>/<name>.svg, direkt eingebettet (Texte bleiben Text);
 *                                Farben nur über Klassen aus help.css, weil die CSP keine Inline-Stile erlaubt
 *   :::legend Standard | Nacht | Bedeutung
 *   schlüssel | Bedeutung
 *   :::                          Legende der OpenFireMap-Grundkarte, Muster aus dem Kartenstil (help-basemap-legend.mjs)
 */
export function renderArticle(md, { lang, shots, root, file, marked }) {
  const toc = [];
  const blocks = [];
  const hold = (html) => { blocks.push(html); return `\n\n<!--block:${blocks.length - 1}-->\n\n`; };

  const src = md.replace(/^:::(\w+)([^\n]*)\n([\s\S]*?)^:::\s*$/gm, (_m, kind, args, inner) => {
    args = args.trim();
    if (kind === 'figure') {
      const [name, ...rest] = args.split(/\s+/);
      const opts = Object.fromEntries(rest.map((r) => r.split('=')));
      const imageLang = helpImageLanguage(root, lang, name);
      const imgPath = `/help/img/${imageLang}-${name}.jpg`;
      const disk = join(root, 'public', imgPath);
      if (!existsSync(disk)) throw new Error(`${file}: Bild ${imgPath} fehlt`);
      const { width, height } = jpegSize(readFileSync(disk));
      const caption = marked.parseInline(inner.trim());
      const ids = opts.spots ? opts.spots.split(',') : [];
      const spots = ids.map((id, i) => {
        const set = opts.set || name;
        // Lagen der Sprache, deren Bild gezeigt wird: ohne eigenes Bild sind es die englischen (sonst verrutschen die Nummern)
        const p = shots?.[imageLang]?.[set]?.[id] || shots?.[HELP_X_DEFAULT_LANG]?.[set]?.[id];
        if (!p) throw new Error(`${file}: Hotspot ${set}:${id} fehlt in help/shots.json (${lang})`);
        return `<span class="spot" aria-hidden="true" data-x="${p.x}" data-y="${p.y}">${i + 1}</span>`;
      }).join('');
      const frame = opts.frame || 'plain';
      // Alternativtext = Bildunterschrift ohne Markdown-Zeichen; escapeAttr macht ihn als Attribut sicher
      const alt = escapeAttr(inner.trim().replace(/[*_`]/g, ''));
      if (opts.pair) {
        // Zwei Bilder nebeneinander (z. B. hell und Nacht), je mit kurzer Beschriftung aus labels=A,B
        const labels = (opts.labels || '').split(',');
        if (labels.length !== 2 || labels.some((l) => !l) || ids.length) throw new Error(`${file}: figure pair= braucht labels=A,B und keine spots`);
        const one = (imgName, label) => {
          const lang2 = helpImageLanguage(root, lang, imgName);
          const path2 = `/help/img/${lang2}-${imgName}.jpg`;
          if (!existsSync(join(root, 'public', path2))) throw new Error(`${file}: Bild ${path2} fehlt`);
          const size2 = jpegSize(readFileSync(join(root, 'public', path2)));
          const text = escapeAttr(label.replace(/_/g, ' '));
          return `<div class="pair-item"><p class="pair-label" aria-hidden="true">${text}</p><div class="plain-shot"><div class="shot-canvas"><img src="${path2}" alt="${text}: ${alt}" width="${size2.width}" height="${size2.height}" loading="lazy"></div></div></div>`;
        };
        return hold(`<figure class="fig fig-pair"><div class="pair">${one(name, labels[0])}${one(opts.pair, labels[1])}</div><figcaption>${caption}</figcaption></figure>`);
      }
      const img = `<div class="shot-canvas"><img src="${imgPath}" alt="${alt}" width="${width}" height="${height}" loading="lazy">${spots}</div>`;
      const framed = frame === 'browser'
        ? `<div class="browser"><div class="browser-bar"><i></i><i></i><i></i><span>openfiremap.org</span></div>${img}</div>`
        : frame === 'phone' ? `<div class="phone-big">${img}</div>` : `<div class="plain-shot">${img}</div>`;
      return hold(`<figure class="fig fig-${frame}">${framed}<figcaption>${caption}</figcaption></figure>`);
    }
    if (['tip', 'note', 'warn'].includes(kind)) {
      const title = args ? `<p class="callout-title">${marked.parseInline(args)}</p>` : '';
      return hold(`<aside class="callout callout-${kind}">${title}${marked.parse(inner)}</aside>`);
    }
    if (kind === 'diagram') {
      const name = args;
      const disk = join(root, 'help', 'diagrams', lang, `${name}.svg`);
      if (!/^[a-z0-9-]+$/.test(name) || !existsSync(disk)) throw new Error(`${file}: Schaubild help/diagrams/${lang}/${name}.svg fehlt`);
      const svg = readFileSync(disk, 'utf8').trim();
      if (!svg.startsWith('<svg') || /\sstyle=|<style|<script|\son[a-z]+=/i.test(svg)) throw new Error(`${file}: Schaubild ${name}.svg darf keine Stile, Skripte oder Ereignis-Attribute enthalten`);
      const caption = marked.parseInline(inner.trim());
      const label = escapeAttr(inner.trim().replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
      // Breites Bild: am Handy seitlich verschiebbar, darum per Tastatur erreichbar (tabindex) und benannt
      return hold(`<figure class="fig fig-diagram"><div class="diagram" tabindex="0" role="img" aria-label="${label}">${svg.replace('<svg', '<svg aria-hidden="true" focusable="false"')}</div><figcaption>${caption}</figcaption></figure>`);
    }
    if (kind === 'legend') return hold(renderLegend(args, inner, (t) => marked.parseInline(t), file));
    if (kind === 'steps') return hold(`<div class="md-steps">${marked.parse(inner)}</div>`);
    throw new Error(`${file}: unbekannter Block :::${kind}`);
  });

  let html = marked.parse(src);
  html = html.replace(/<h([23])>([\s\S]*?)\s*\{#([a-z0-9-]+)\}<\/h\1>/g, (_m, level, text, id) => {
    if (level === '2') toc.push({ id, text });
    return `<h${level} id="${id}">${text}</h${level}>`;
  });
  html = html.replace(/<p><!--block:(\d+)--><\/p>|<!--block:(\d+)-->/g, (_m, a, b) => blocks[Number(a ?? b)]);
  // Externe Links als solche kennzeichnen
  html = html.replace(/<a href="(https?:\/\/[^"]+)">/g, '<a href="$1" rel="noopener">');
  return { html, toc };
}

/**
 * Erzeugt alle Hilfe-Seiten und gibt die Vite-Einstiege zurück ({ help: '/…/help/index.html', help_en: … }).
 * @param {{ root?: string, write?: boolean }} [options]
 */
export function buildHelpPages({ root = defaultRoot, write = true } = {}) {
  const helpLangs = listHelpLanguages(root);
  const catalog = JSON.parse(readFileSync(join(root, 'help', 'languages.json'), 'utf8'));
  const languageByCode = Object.fromEntries(catalog.languages.map((entry) => [entry.code, entry]));
  const layout = readFileSync(join(root, 'help', 'layout.html'), 'utf8');
  const articleTpl = readFileSync(join(root, 'help', 'article.html'), 'utf8');
  const shotsFile = join(root, 'help', 'shots.json');
  const shots = existsSync(shotsFile) ? JSON.parse(readFileSync(shotsFile, 'utf8')) : {};
  const marked = new Marked({ gfm: true });
  const inputs = {};
  const pages = {};

  if (write) {
    const languageFile = join(root, 'public', 'help', 'active-languages.json');
    const languageJson = `${JSON.stringify({ default: HELP_DEFAULT_LANG, xDefault: HELP_X_DEFAULT_LANG, languages: helpLangs }, null, 2)}\n`;
    mkdirSync(dirname(languageFile), { recursive: true });
    if (!existsSync(languageFile) || readFileSync(languageFile, 'utf8') !== languageJson) writeFileSync(languageFile, languageJson);
  }

  const emit = (lang, page, html) => {
    const out = helpOutFile(lang, page);
    pages[out] = html;
    if (write) {
      mkdirSync(dirname(join(root, out)), { recursive: true });
      // Nur schreiben, wenn sich etwas geändert hat (sonst löst der Vite-Watcher endlos neu aus)
      const target = join(root, out);
      if (!existsSync(target) || readFileSync(target, 'utf8') !== html) writeFileSync(target, html);
    }
    inputs[`help${lang === HELP_DEFAULT_LANG ? '' : '_' + lang}${page === 'index' ? '' : '_' + page}`] = join(root, out);
  };

  const baseVars = (lang, page, pageLangs = helpLangs) => {
    const altLang = lang === HELP_X_DEFAULT_LANG ? HELP_DEFAULT_LANG : HELP_X_DEFAULT_LANG;
    // Gibt es die Seite in einer Sprache nicht, führt der Sprachwechsel zur Startseite dieser Sprache
    const languageLinks = helpLangs.map((code) => {
      const info = languageByCode[code];
      const current = code === lang ? ' aria-current="page"' : '';
      const htmlLang = info.hreflang || code;
      return `<li><a href="${helpUrl(code, pageLangs.includes(code) ? page : 'index')}" lang="${escapeAttr(htmlLang)}" hreflang="${escapeAttr(htmlLang)}" dir="auto"${current}>${escapeAttr(info.name)} <span>${escapeAttr(code.toUpperCase())}</span></a></li>`;
    }).join('');
    const alternates = pageLangs.map((code) =>
      `<link rel="alternate" hreflang="${escapeAttr(languageByCode[code].hreflang || code)}" href="https://openfiremap.org${helpUrl(code, page)}">`
    ).concat(pageLangs.includes(HELP_X_DEFAULT_LANG) ? [`<link rel="alternate" hreflang="x-default" href="https://openfiremap.org${helpUrl(HELP_X_DEFAULT_LANG, page)}">`] : []).join('\n    ');
    const info = languageByCode[lang];
    return {
      lang,
      htmlLang: info.hreflang || lang,
      // Impressum/Datenschutz: Deutsch oben, alle anderen Sprachen zur englischen Fassung
      legalHash: lang === 'de' ? '' : '#en',
      dir: info.dir || (['ar', 'ur'].includes(lang) ? 'rtl' : 'ltr'),
      altLang,
      langShort: lang.toUpperCase(),
      langName: info.name,
      languageLinks,
      alternates,
      page,
      home: helpUrl(lang),
      altHome: helpUrl(altLang),
      self: helpUrl(lang, page),
      alt: helpUrl(altLang, pageLangs.includes(altLang) ? page : 'index'),
    };
  };

  // Aktuelle Seite in der Kopf-Navigation markieren
  const markCurrent = (html, self) => html.replace(/(<nav class="nav"[\s\S]*?<\/nav>)/, (nav) =>
    nav.replace(`<a href="${self}">`, `<a href="${self}" aria-current="page">`));

  // 1) Seiten aus HTML-Vorlagen (Startseite)
  for (const page of listHelpPages(root)) {
    const source = page === 'index' ? 'start' : page;
    const body = readFileSync(join(root, 'help', 'pages', `${source}.html`), 'utf8');
    for (const lang of helpLangs) {
      const text = loadHelpText(root, lang);
      const vars = { ...baseVars(lang, page), metaTitle: text['meta.title'], metaDescription: text['meta.description'] };
      const ctx = { root, text, shots, lang, file: `pages/${source}.html` };
      const content = renderTemplate(body, { ...ctx, vars });
      emit(lang, page, markCurrent(renderTemplate(layout, { ...ctx, file: 'layout.html', vars: { ...vars, content } }), vars.self));
    }
  }

  // 2) Anleitungsseiten aus Markdown (help/content/<sprache>/<seite>.md)
  const slugs = listArticles(root);
  const slugLangs = Object.fromEntries(slugs.map((slug) => {
    const file = `content/${HELP_DEFAULT_LANG}/${slug}.md`;
    const { meta } = parseFrontmatter(readFileSync(join(root, 'help', file), 'utf8'), file);
    return [slug, articleLanguages(meta, helpLangs)];
  }));
  for (const lang of helpLangs) {
    const text = loadHelpText(root, lang);
    const articles = slugs.flatMap((slug) => {
      const file = `content/${lang}/${slug}.md`;
      const full = join(root, 'help', file);
      if (!slugLangs[slug].includes(lang)) {
        if (existsSync(full)) throw new Error(`${file}: die Seite gibt es nur in ${slugLangs[slug].join(', ')} (Frontmatter languages), Datei entfernen`);
        return [];
      }
      if (!existsSync(full)) throw new Error(`${file} fehlt (gibt es auf Deutsch)`);
      const { meta, body } = parseFrontmatter(readFileSync(full, 'utf8'), file);
      return [{ slug, file, meta, body }];
    }).sort((a, b) => Number(a.meta.order) - Number(b.meta.order));

    articles.forEach((a, i) => {
      const { html, toc } = renderArticle(a.body, { lang, shots, root, file: a.file, marked });
      const vars = baseVars(lang, a.slug, slugLangs[a.slug]);
      const prev = articles[i - 1], next = articles[i + 1];
      const pagerLink = (x, cls, label) => x
        ? `<a class="pager-link ${cls}" href="${helpUrl(lang, x.slug)}"><span>${label}</span><strong>${x.meta.title}</strong></a>`
        : '<span></span>';
      const articleVars = {
        ...vars,
        metaTitle: `${a.meta.title} – ${text['meta.suffix']}`,
        metaDescription: a.meta.description,
        eyebrow: a.meta.eyebrow,
        title: a.meta.title,
        lead: marked.parseInline(a.meta.lead),
        body: html,
        toc: toc.map((t) => `<li><a href="#${t.id}">${t.text}</a></li>`).join(''),
        pager: pagerLink(prev, 'prev', text['article.prev']) + pagerLink(next, 'next', text['article.next'])
      };
      const ctx = { root, text, shots, lang, file: 'article.html' };
      const content = renderTemplate(articleTpl, { ...ctx, vars: articleVars });
      emit(lang, a.slug, markCurrent(renderTemplate(layout, { ...ctx, file: 'layout.html', vars: { ...articleVars, content } }), vars.self));
    });
  }
  return { inputs, pages };
}

/** Vite-Plugin: baut die Seiten im Dev-Server neu, sobald sich eine Quelle unter help/ ändert */
export function helpPagesPlugin({ root = defaultRoot } = {}) {
  const sourceDir = join(root, 'help');
  const isSource = (file) => file.startsWith(sourceDir) && !file.endsWith('index.html');
  return {
    name: 'ofm-help-pages',
    configureServer(server) {
      server.watcher.add(sourceDir);
      server.watcher.on('change', (file) => {
        if (!isSource(file)) return;
        try {
          buildHelpPages({ root });
          server.ws.send({ type: 'full-reload' });
        } catch (err) {
          server.config.logger.error(`[help] ${err.message}`);
        }
      });
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { inputs } = buildHelpPages();
  console.log('Hilfe-Seiten gebaut:', Object.values(inputs).map((p) => p.replace(defaultRoot + '/', '')).join(', '));
}
