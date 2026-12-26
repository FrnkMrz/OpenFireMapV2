# Ortsplan-Editor: Plan und Entscheidungen (26.12.2026)

## Problem

Drei Schritte, dann eine zweite Seite mit eigenem Bearbeitungsmodus. Wer am Ende etwas ändern wollte, musste zurück.
Zu viele Einstellungen auf einmal, und die Seite sah nicht aus wie der Rest von OpenFireMap.

## Entscheidungen

1. **Ein Editor.** Das Blatt ist von Anfang an sichtbar und bleibt es. Es gibt keinen getrennten Prüfschritt.
2. **Anfassen statt einstellen.** Jedes Objekt wird auf dem Blatt gezogen und an den Ecken vergrößert. Rechts steht nur, was sich nicht anfassen lässt
   (Ort, Papier, Maßstab, Vorlage, an/aus). Seltenes liegt unter „Mehr Optionen“.
3. **Vorlagen als Startpunkt.** Fünf Anordnungen; „Neu ausrichten“ führt zurück. Verschobene Objekte behalten ihre Lage beim Wechsel des Papiers,
   weil sie als Bruchteil des Papiers an der nächsten Ecke hängen.
4. **Vorschau = Druck.** Ein Zeichencode für beide.
5. **QR-Code als Objekt.** Er zeigt auf die Hauptkarte mit passendem Zoom, nicht auf den Plan: Am Handy zählt die aktuelle Karte.
6. **Zustand hinter `#`.** Nichts geht an den Server, alte Links werden weiter gelesen.
7. **Aussehen wie die Hilfe:** Barlow, helle Fläche, Signalrot nur für die Hauptaktion.

## Bewusst weggelassen

- Bedienung am Smartphone (das Blatt braucht Platz), Mehrsprachigkeit der Oberfläche, Suche beim Tippen (Nominatim-Regeln).
