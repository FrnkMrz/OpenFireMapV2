import { afterEach, expect, test, vi } from "vitest";
import { SheetSource } from "../../src/js/ortsplan/sheet-source.js";

const part = (n) => new Response(new Uint8Array(n), { status: 206, headers: { "Content-Length": String(n) } });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test("eine zu kurze Teilantwort wird am Zwischenspeicher vorbei neu geholt", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(part(1644)).mockResolvedValueOnce(part(2703));
  vi.stubGlobal("fetch", fetchMock);
  const res = await new SheetSource("https://example.test/a.pmtiles").getBytes(100, 2703);
  expect(res.data.byteLength).toBe(2703);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][1]).toMatchObject({ cache: "no-store" });
});

test("ein Netzfehler wird auch nach einer Pause noch einmal versucht, ein dauerhafter gemeldet", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(part(10));
  vi.stubGlobal("fetch", fetchMock);
  const ok = new SheetSource("https://example.test/a.pmtiles").getBytes(0, 10);
  await vi.runAllTimersAsync();
  expect((await ok).data.byteLength).toBe(10);

  fetchMock.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
  const bad = expect(new SheetSource("https://example.test/a.pmtiles").getBytes(0, 10)).rejects.toThrow("Failed to fetch");
  await vi.runAllTimersAsync();
  await bad;
  expect(fetchMock).toHaveBeenCalledTimes(4); // zwei Anläufe zu je zwei Abrufen (RangeSource)
});

test("nach einem Abbruch wird nicht wiederholt", async () => {
  const ctrl = new AbortController();
  const fetchMock = vi.fn(async () => { ctrl.abort(); throw new TypeError("Failed to fetch"); });
  vi.stubGlobal("fetch", fetchMock);
  await expect(new SheetSource("https://example.test/a.pmtiles").getBytes(0, 10, ctrl.signal)).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("ein Abbruch während der Pause beendet das Warten sofort", async () => {
  vi.useFakeTimers();
  const ctrl = new AbortController();
  const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  vi.stubGlobal("fetch", fetchMock);
  let error = null;
  new SheetSource("https://example.test/a.pmtiles").getBytes(0, 10, ctrl.signal).catch((e) => { error = e; });
  await vi.advanceTimersByTimeAsync(100);
  expect(error).toBeNull();
  expect(vi.getTimerCount()).toBe(1); // die Pause läuft
  ctrl.abort();
  await vi.advanceTimersByTimeAsync(0);
  expect(error?.name).toBe("AbortError");
  expect(vi.getTimerCount()).toBe(0);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
