// Ausgabe des Planblatts: jede zusammengesetzte Seite (PNG) kommt in Papiergroesse auf eine PDF-Seite.
// Die Pixel bleiben unveraendert (kein Neuberechnen, kein JPEG): das PDF druckt genau, was das PNG zeigt, im gewaehlten Papierformat.
// jsPDF wird erst beim Klick geladen, damit die Seite selbst nicht dafuer wartet.

/** Dateiname ohne Sonderzeichen: Ortsname, Papier, Maßstab. */
export function planFileName({ place, scale, paper, page = "", ext = "pdf" }) {
  const slug = String(place || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return ["ortsplan", slug, paper.slice(0, 2), `1-${scale}`, page].filter(Boolean).join("-") + `.${ext}`;
}

/** Seitenformat fuer jsPDF: Quer-/Hochformat aus den Massen, Einheit mm. */
export function pdfPageFormat([w, h]) {
  return { orientation: w >= h ? "landscape" : "portrait", format: [Math.min(w, h), Math.max(w, h)] };
}

/**
 * Baut das PDF. pages: PNG als Uint8Array oder data-URL (Blatt, danach Folgeseiten). paperMm: [Breite, Hoehe] des Papiers.
 * Rueckgabe: Blob (application/pdf).
 */
export async function buildPdf({ pages, paperMm, title, subject }) {
  if (!pages?.length) throw new Error("Kein Blatt zum Speichern: die Seite ist noch nicht fertig");
  const { jsPDF } = await import("jspdf");
  const [w, h] = paperMm;
  const { orientation, format } = pdfPageFormat(paperMm);
  const doc = new jsPDF({ orientation, unit: "mm", format, compress: true });
  doc.setProperties({
    title: title || "Ortsplan",
    subject: subject || "© OpenStreetMap contributors (ODbL; https://www.openstreetmap.org/copyright)",
    creator: "OpenFireMap.org",
  });
  for (let i = 0; i < pages.length; i++) {
    if (i > 0) doc.addPage(format, orientation);
    doc.addImage(pages[i], "PNG", 0, 0, w, h, undefined, "FAST");
  }
  return doc.output("blob");
}
