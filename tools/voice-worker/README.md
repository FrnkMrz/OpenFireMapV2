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
   Die Vorlage erlaubt nur `https://openfiremap.org` als Herkunft und nur `cloudflare` als Anbieter. Für den lokalen
   Test darum in derselben `.dev.vars` beides erweitern (überschreibt die `[vars]` nur bei `wrangler dev`):
   ```text
   ALLOWED_ORIGINS=https://openfiremap.org,http://localhost:5173
   ALLOWED_PROVIDERS=cloudflare,gemini
   ```
   Ohne diese Zeilen antwortet der Worker auf Aufrufe von `localhost:5173` mit `HTTP 403`, mit
   `voice_provider=gemini` mit `HTTP 400`.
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
   Die Vorlage legt dabei die eigene Domain `voice.openfiremap.org` an (`routes` mit `custom_domain = true`) und schaltet
   die `*.workers.dev`-Adresse ab (`workers_dev = false`). Die Karte akzeptiert nur Endpunkte aus
   `Config.voice.allowedEndpoints`, die auch in der CSP (`connect-src`) stehen; ein anderer Host braucht beide Änderungen
   und einen Eintrag in der Datenschutzerklärung. Das Binding `VOICE_RATE_LIMITER` braucht Wrangler ≥ 4.36.
2. Zufälliges Test-Token als Worker-Secret setzen (niemals ins Repo committen!):
   ```bash
   openssl rand -hex 16 | npx wrangler secret put VOICE_TEST_TOKEN
   ```
   Sobald `VOICE_TEST_TOKEN` gesetzt ist, lehnt der Worker jede Anfrage ohne passendes `X-Voice-Token` sofort mit `HTTP 401` ab — bevor ein KI-Aufruf entsteht.
3. Im eigenen Handy-Lesezeichen öffnen (Standard-Endpunkt auf `openfiremap.org` ist `https://voice.openfiremap.org`):
   `https://openfiremap.org/?voice=1&voice_provider=cloudflare&voice_token=<DEIN_TOKEN>`
   *(Ein abweichender Endpunkt aus `Config.voice.allowedEndpoints` kann optional per `voice_endpoint=...` angegeben werden; `voice_token` wird nach dem Einlesen direkt aus der Adresszeile entfernt.)*

## Automatisches Deployment via GitHub Actions (optional)
Der Workflow [`.github/workflows/voice-worker.yml`](../../.github/workflows/voice-worker.yml) testet und deployt den Worker automatisch bei Änderungen unter `tools/voice-worker/` oder `src/js/assistant/registry.js` auf `main` (sowie manuell per *Run workflow*).

1. In GitHub unter **Settings → Secrets and variables → Actions** zwei Repository-Secrets anlegen:
   - `CLOUDFLARE_API_TOKEN` (Cloudflare API-Token mit *Account → Workers Scripts: Edit* sowie *Zone `openfiremap.org` → Workers Routes: Edit* / *DNS: Edit*)
   - `CLOUDFLARE_ACCOUNT_ID` (deine Cloudflare Account-ID)
2. Solange die Secrets noch nicht gesetzt sind, führt der Workflow bei einem Push auf `main` nur einen `--dry-run` aus (prüft Tests und Bundle, schlägt nicht fehl).
3. Bestehende Worker-Secrets (`VOICE_TEST_TOKEN`, `GEMINI_API_KEY`) bleiben bei jedem `wrangler deploy` automatisch erhalten.

## Werkzeuge & Oberfläche
- Unterstützt deterministische Karten- und Such-Tools (`find_objects`, `map_control`, `osm_tag_helper`, `share_position_card`) inkl. Multi-Tool-Ketten (max. 3) und 2-Schritt-Kurzzeitkontext ohne GPS-Übertragung.
- **Desktop:** Der Mikrofon-Knopf sitzt unten mittig (kollisionsfrei zur Status-Box unten rechts).
- **Smartphone / Mobile-UI:** Der Mikrofon-Knopf sitzt unten rechts (Status-Box oben rechts, Ortung unten mittig).

## Sicherheit & Datenschutz
- System-Prompt und Tool-Schemas werden direkt aus `src/js/assistant/registry.js` eingebunden (serverseitig fest).
- Kein Logging von Audio, Transkripten oder Nutzereingaben.
- Hartes Limit: max. 1 MB Audio, max. 400 Zeichen Text, Rate-Limit pro IP + weltweites Tagescap. Das Minutenlimit zählt mit dem
  Binding `VOICE_RATE_LIMITER` (`[[ratelimits]]`, siehe `wrangler.toml.example`) über alle Isolates eines Standorts;
  das Tagesbudget (`DAILY_LIMIT`) zählt mit dem SQLite-Durable-Object `VOICE_DAILY_BUDGET` (`DailyBudgetCounter`) atomar
  und weltweit verbindlich über alle Rechenzentren und Isolate-Neustarts hinweg (fällt ohne Binding auf den Isolate-Zähler zurück).
- Optionales Secret `VOICE_TEST_TOKEN` schützt Test-Deployments vor fremder Nutzung (HTTP 401 ohne Token).
