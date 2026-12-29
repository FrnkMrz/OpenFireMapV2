---
title: Ortsplan erstellen
description: In wenigen Minuten zum druckfertigen Orts- und Hydrantenplan: Ort suchen, alles direkt auf dem Blatt verschieben, als PDF oder PNG speichern.
eyebrow: Ortsplan
lead: Der Ortsplan macht aus OpenFireMap ein druckfertiges Blatt in A4 bis A0. Du gestaltest es direkt auf dem Blatt: Was du siehst, wird gedruckt.
order: 6
---

## Wofür der Ortsplan da ist {#wofuer}

Ein gedruckter Plan funktioniert ohne Netz, ohne Akku und auch mit Handschuhen. Typische Einsätze:

- **Aushang** im Gerätehaus mit allen Hydranten im Ausrückebereich
- **Fahrzeugmappe** mit Plänen der einzelnen Ortsteile
- **Übungen** und Einweisung neuer Kameradinnen und Kameraden
- **Vorplanung** für Objekte mit erhöhtem Löschwasserbedarf

Anders als der [Export](../export/) hat der Ortsplan einen festen Maßstab, ein Gitter mit Planquadraten (A1, B2 …) und ein Straßenverzeichnis, das jeder Straße ihre Planquadrate zuordnet.

## Was du brauchst {#voraussetzungen}

- **Einen Computer** mit aktuellem Browser. Am Smartphone ist der Ortsplan gesperrt, weil das Blatt einen großen Bildschirm braucht.
- **Ein Gebiet in Deutschland, Österreich, der Schweiz, Liechtenstein oder Luxemburg.** Die Grundkarte des Ortsplans deckt diese fünf Länder ab, dazu einen Streifen der Nachbarländer. Außerhalb erscheint ein Hinweis.

Öffne **[openfiremap.org/ortsplan](/ortsplan/)**, gib deinen Ort ein und drücke <kbd>Enter</kbd>. Wenige Sekunden später liegt das fertige Blatt vor dir.

:::note Bedienoberfläche auf Deutsch
Der Ortsplan ist zurzeit nur auf Deutsch. Dein Plan bleibt im Browser gespeichert, du kannst später weitermachen. Mit der Adresse aus der Adresszeile öffnest du ihn auch an einem anderen Computer.
:::

## Schritt 1: Ort und Papier {#schritt-1}

:::figure plan-1 frame=browser
Links das Blatt, rechts die Einstellungen. Nach der Ortssuche ist der Plan schon druckfertig.
:::

- **Ausschnitt:** Zieh die Karte auf dem Blatt an die richtige Stelle. Das Mausrad ändert den Maßstab.
- **Papier:** A4, A3, A2, A1 oder A0, dazu **Quer** oder **Hoch**.
- **Maßstab:** mit Minus und Plus oder aus der Liste. Daneben steht, wie viele Kilometer auf das Blatt passen.
- **Vorlage:** Fünf fertige Anordnungen, von der klassischen Aufteilung bis zur Karte, die das ganze Blatt füllt.

:::tip Welcher Maßstab?
Für einen Ortskern mit vielen Hydranten ist 1:2.000 bis 1:4.000 gut lesbar. Für ein ganzes Dorf mit Umgebung reicht oft 1:7.500 bis 1:10.000. Wird es zu eng, nimm ein größeres Papier statt eines kleineren Maßstabs.
:::

## Schritt 2: Frei gestalten {#schritt-2}

:::figure plan-2 frame=browser
Ein Klick auf die Legende zeigt den Rahmen zum Verschieben und Vergrößern und die Werkzeugleiste.
:::

Alles auf dem Blatt lässt sich anfassen: Titel, Legende, Straßenverzeichnis, Maßstab, Nordpfeil, QR-Code und eigener Text.

- **Verschieben:** Objekt mit der Maus ziehen. Rote Linien zeigen, wenn es bündig mit einem anderen Objekt oder dem Rand liegt. Mit <kbd>Alt</kbd> rastet nichts ein.
- **Größe:** an einer Ecke ziehen oder Minus und Plus in der schwarzen Leiste.
- **Karte:** einmal auf die Karte klicken. Dann erscheinen Griffe an den Rändern und oben ein blauer Knopf, mit dem du das ganze Kartenfeld verschiebst. **Sperren** schützt den Ausschnitt vor versehentlichem Verschieben.
- **Untergrund:** Liegt ein Objekt auf der Karte, bekommt es einen weißen Untergrund. In der Leiste schaltest du ihn ab.
- **Tastatur:** mit <kbd>Tab</kbd> auswählen, mit den Pfeiltasten verschieben (<kbd>Umschalt</kbd> für größere Schritte), <kbd>Entf</kbd> blendet aus.

Der Pfeil oben links nimmt jeden Schritt zurück. **Neu ausrichten** stellt die Vorlage wieder her.

## Schritt 3: Inhalt und QR-Code {#schritt-3}

:::figure plan-3 frame=browser
Unter „Auf dem Blatt“ schaltest du die Objekte ein und aus.
:::

- **Auf dem Blatt:** jedes Objekt lässt sich ein- und ausschalten. Die Quellenangabe bleibt immer, sie ist Pflicht.
- **QR-Code:** Wer ihn mit dem Handy scannt, sieht genau diesen Ausschnitt in OpenFireMap, mit den aktuellen Hydranten. Mit **Testen** in der Leiste probierst du den Link aus.
- **Straßenverzeichnis:** Mit **Eigene Seite** in der Leiste kommt es auf ein zweites Blatt, und die Karte bekommt mehr Platz.
- **Durchfahrtshöhen und Gewichtsgrenzen:** Kleine rote Schilder zeigen niedrige Durchfahrten und schwache Brücken, die Legende erklärt sie. Beide lassen sich einzeln ausschalten. Gewichtsgrenzen von Straßen stehen nur bis etwa 1:5.000 klein neben der Fahrbahn. Steht ein Hydrant auf der Stelle, rückt das Schild ein Stück nach oben. Ist es sehr eng, kann ein Schild fehlen, und nicht jede Grenze ist in OpenStreetMap eingetragen. Mehr dazu unter [Die OpenFireMap-Karte](../basemap/#limits).
- **Eigener Text:** zum Beispiel Name der Feuerwehr, Stand oder Ansprechpartner.
- **Bahnübergänge:** Bis etwa 1:5.000 zeigt ein Andreaskreuz die Art der Schranke und ein Lichtzeichen, bei kleineren Maßstäben steht nur ein Kreuz im Kreis. Das Andreaskreuz hat die Form des jeweiligen Landes. Steht ein Hydrant auf der Stelle, rückt das Zeichen nach oben. Ist es sehr eng, bleibt nur das Kreuz im Kreis. Mehr dazu unter [Die OpenFireMap-Karte](../basemap/#bahnuebergaenge).
- **Legende:** Sie erklärt nur, was auf dem Blatt vorkommt, auch die Zeichen der [Bahnübergänge](../basemap/#bahnuebergaenge).
- **Mehr Optionen:** Druckqualität (150, 200 oder 300 dpi) und was in der Legende steht.

## Das fertige Blatt {#blatt}

:::figure plan-sheet frame=browser
Die Vorlage „Leiste rechts“ mit Legende, Maßstab, Straßenverzeichnis und QR-Code neben der Karte.
:::

- **PDF speichern:** das Blatt in Papiergröße, bereit zum Drucken.
- **PNG:** das Blatt als Bild, zum Beispiel für eine Präsentation.

Passt das Straßenverzeichnis nicht auf das Blatt, geht es auf einer zweiten Seite weiter. Du siehst sie unter dem Blatt.

## Richtig drucken {#drucken}

:::steps
1. Das PDF öffnen und **Drucken** wählen.
2. Bei der Skalierung **Tatsächliche Größe** oder **100 %** einstellen, nicht „An Seite anpassen“. Nur so stimmt der Maßstab.
3. Das Papierformat wählen, das du eingestellt hast (A2 und größer meist im Copyshop).
4. Nach dem Druck die Maßstabsleiste mit einem Lineal prüfen.
:::

## Gut zu wissen {#wissen}

- Die Daten sind so aktuell wie OpenStreetMap; das Datum steht auf dem Blatt. Drucke Pläne nach größeren Änderungen im Ort neu.
- Die Quellenangabe „© OpenStreetMap-Mitwirkende“ druckt der Ortsplan von selbst mit. Sie muss auf dem Plan bleiben.
- Fehlt ein Hydrant auf dem Plan, fehlt er in OpenStreetMap. [Trag ihn ein](../contribute/), dann ist er beim nächsten Plan dabei.

:::warn Keine amtliche Unterlage
Der Ortsplan ersetzt keine Pläne des Wasserversorgers oder der Gemeinde. Prüfe wichtige Angaben vor Ort.
:::
