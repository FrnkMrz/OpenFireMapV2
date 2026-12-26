// Einrasten beim Verschieben auf dem Blatt (rein, ohne DOM, mit Vitest prüfbar). Alle Maße in mm.

/** Linien, an denen ein Objekt einrastet: Papiermitte und -rand, Kartenfeld (Kante und Innenabstand), Kanten und Mitten der anderen Objekte. */
export function snapLines({ rects, moving, paper: [W, H], margin, inset }) {
  const x = [margin, W / 2, W - margin], y = [margin, H / 2, H - margin];
  for (const [name, r] of Object.entries(rects)) {
    if (name === moving || !r) continue;
    x.push(r.x, r.x + r.w / 2, r.x + r.w);
    y.push(r.y, r.y + r.h / 2, r.y + r.h);
    if (name === "map") {
      x.push(r.x + inset, r.x + r.w - inset);
      y.push(r.y + inset, r.y + r.h - inset);
    }
  }
  return { x, y };
}

function nearest(edges, lines, thr) {
  let best = null;
  for (const e of edges) for (const l of lines) {
    const d = l - e;
    if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line: l };
  }
  return best;
}

/** Verschobenes Rechteck einrasten: jede Achse für sich, die nächste Linie gewinnt. */
export function snapMove(r, lines, thr) {
  const sx = nearest([r.x, r.x + r.w / 2, r.x + r.w], lines.x, thr), sy = nearest([r.y, r.y + r.h / 2, r.y + r.h], lines.y, thr);
  return { x: r.x + (sx?.d ?? 0), y: r.y + (sy?.d ?? 0), guides: { x: sx?.line ?? null, y: sy?.line ?? null } };
}

/** Gezogene Kanten einrasten: liefert die korrigierte Bewegung. */
export function snapResize(start, handle, dx, dy, lines, thr) {
  const ex = handle.includes("w") ? start.x + dx : handle.includes("e") ? start.x + start.w + dx : null;
  const ey = handle.includes("n") ? start.y + dy : handle.includes("s") ? start.y + start.h + dy : null;
  const sx = ex === null ? null : nearest([ex], lines.x, thr), sy = ey === null ? null : nearest([ey], lines.y, thr);
  return { dx: dx + (sx?.d ?? 0), dy: dy + (sy?.d ?? 0), guides: { x: sx?.line ?? null, y: sy?.line ?? null } };
}
