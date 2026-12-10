// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildSharePositionPayload,
  resolveShareTileLayer,
  shareOrDownloadPositionCard
} from '../src/js/share-position-card.js';

describe('share-position-card', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('erzeugt Permalink, Geo-URI, WhatsApp-Text inkl. nächster Wasserstelle und Dateiname', () => {
    const payload = buildSharePositionPayload({
      lat: 49.555,
      lon: 11.35,
      zoom: 17,
      layerKey: 'ofm',
      source: 'user_location',
      elements: [
        {
          type: 'node',
          id: 1,
          lat: 49.5553,
          lon: 11.3502,
          tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '100' }
        }
      ],
      origin: 'https://openfiremap.org'
    });

    expect(payload.permalink).toBe('https://openfiremap.org/#17/49.55500/11.35000/ofm');
    expect(payload.geoUri).toBe('geo:49.55500,11.35000');
    expect(payload.fileName).toBe('openfiremap-position-49.55500-11.35000.png');
    expect(payload.shareText).toContain('Mein Standort (OpenFireMap): 49.55500, 11.35000');
    expect(payload.shareText).toContain('Unterflurhydrant (DN 100)');
    expect(payload.shareText).toContain(payload.permalink);
  });

  it('zeichnet bei Vektorebenen die CARTO-Vektorkarte, mit CORS-fähigem Raster-Rückfall inkl. Attribution', () => {
    const ofm = resolveShareTileLayer('ofm');
    expect(ofm.vector.key).toBe('voyager');
    expect(ofm.vector.styleUrl).toMatch(/\/gl\/voyager-gl-style\/style\.json\?key=/);
    expect(ofm.key).toBe('voyager_raster');
    expect(ofm.urlTemplate).toContain('rastertiles/voyager');
    expect(ofm.attribution).toContain('CARTO');

    const night = resolveShareTileLayer('ofm_night');
    expect(night.vector.key).toBe('dark');
    expect(night.key).toBe('dark_raster');

    const sat = resolveShareTileLayer('satellite');
    expect(sat.key).toBe('satellite');
    expect(sat.vector).toBeNull();
    expect(sat.attribution).toBeTruthy();
  });

  it('nutzt Web Share API mit PNG-Datei + Link und fällt bei NotAllowedError sauber auf Download + Clipboard zurück', async () => {
    const payload = buildSharePositionPayload({ lat: 49.555, lon: 11.35 });
    const blob = new Blob([new Uint8Array(16)], { type: 'image/png' });

    const shareSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: shareSpy, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });

    const res1 = await shareOrDownloadPositionCard({ blob, payload });
    expect(res1.method).toBe('web_share');
    expect(shareSpy).toHaveBeenCalledTimes(1);
    expect(shareSpy.mock.calls[0][0].url).toBe(payload.permalink);
    expect(shareSpy.mock.calls[0][0].files).toHaveLength(1);

    // NotAllowedError -> Fallback auf Download + Clipboard
    shareSpy.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const res2 = await shareOrDownloadPositionCard({ blob, payload });
    expect(res2).toEqual({ method: 'download', copied: true });
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(payload.shareText);
  });
});
