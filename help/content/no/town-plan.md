---
title: Lag et bykart
description: Trinnvis veiledning til et utskriftsklart by- og hydrantkart med rutenett, tegnforklaring, målestokk og gateindeks, som PDF eller PNG.
eyebrow: Bykart
lead: Bykartet gjør OpenFireMap om til et utskriftsklart ark fra A4 til A0, med ruter, tegnforklaring, nordpil, målestokklinjal og gateindeks.
order: 6
---

## Hva bykartet brukes til {#wofuer}

Et utskrevet kart fungerer uten nett, batteri og selv med hansker. Typiske bruksområder:

- **Veggåkart** på brannstasjonen med alle hydranter i innsatsområdet
- **Kjøretøymappe** med kart over enkelte bydeler
- **Øvelser** og opplæring av nye medlemmer
- **Forhåndsplanlegging** for steder med stort behov for brannvann

I motsetning til [eksporten](../export/) har bykartet fast målestokk, rutenett med ruter (A1, B2 …) og gateindeks som viser rutene for hver gate.

## Dette trenger du {#voraussetzungen}

Du trenger en datamaskin. Kartet dekker Tyskland, Østerrike, Sveits, Liechtenstein og Luxembourg. Åpne [bykartet](/ortsplan/), skriv stedsnavnet og trykk på <kbd>Enter</kbd>.

:::note Brukergrensesnitt på tysk
Verktøyet finnes bare på tysk. Tyske tekster står med fet skrift, fulgt av oversettelsen. Kartet ditt blir lagret i nettleseren.
:::

## Trinn 1: Sted og papir {#schritt-1}

:::figure plan-1 frame=browser
Søk etter stedet, og velg papir og målestokk.
:::

Det du ser, er allerede det ferdige arket. Dra i kartet for å velge område; musehjulet endrer målestokken. Til høyre velger du papir (A4 til A0), retning, målestokk og en **Vorlage** (mal).

## Trinn 2: Fri utforming {#schritt-2}

:::figure plan-2 frame=browser
Flytt og endre størrelsen på hvert element rett på arket.
:::

Klikk på et element på arket: tegnforklaring, tittel, gateregister, målestokk, nordpil, QR-kode eller tekst. Dra for å flytte det, eller dra i et hjørne for å endre størrelsen. Piltastene virker også. Angre-pilen øverst tar tilbake hvert steg, og **Neu ausrichten** (juster på nytt) gjenoppretter malen.

## Trinn 3: Innhold og QR-kode {#schritt-3}

:::figure plan-3 frame=browser
Vis eller skjul elementer, og lagre som PDF eller PNG.
:::

Under **Auf dem Blatt** (på arket) viser eller skjuler du elementer og legger til egen tekst. QR-koden åpner akkurat dette området i OpenFireMap på en telefon.

## Det ferdige arket {#blatt}

:::figure plan-sheet frame=browser
Det ferdige arket med kart, tegnforklaring, gateregister og QR-kode.
:::

**PDF speichern** (lagre PDF) lager arket i papirstørrelse for utskrift, **PNG** lagrer et bilde. Får ikke gateregisteret plass, fortsetter det på side to.

## Skriv ut riktig {#drucken}

:::steps
1. Åpne PDF-en og velg **Skriv ut**.
2. Sett skaleringen til **Faktisk størrelse** eller **100 %**, ikke «Tilpass til side». Da blir målestokken riktig.
3. Velg papirformatet du har valgt (A2 og større skrives vanligvis ut på trykkeri).
4. Kontroller målestokklinjal med en linjal etter utskrift.
:::

## Greit å vite {#wissen}

- Dataene er like oppdaterte som OpenStreetMap; datoen trykkes på arket. Lag nye planer etter større endringer i byen.
- Bykartet skriver automatisk ut «© OpenStreetMap contributors». Krediteringen må bli stående.
- Mangler en hydrant på kartet, mangler den i OpenStreetMap. [Legg den til](../contribute/), så kommer den med på neste plan.

:::warn Ikke et offisielt dokument
Bykartet erstatter ikke planer fra vannverk eller kommune. Kontroller viktige detaljer på stedet.
:::
