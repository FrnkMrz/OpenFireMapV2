---
title: Skapa en stadsplan
description: Steg för steg till en utskriftsklar stads- och brandpostplan med rutnät, teckenförklaring, skala och gateregister, som PDF eller PNG.
eyebrow: Stadsplan
lead: Stadsplanen gör OpenFireMap till ett utskriftsklart ark från A4 till A0, med rutnät, teckenförklaring, nordpil, skalstock och gateregister.
order: 6
---

## Vad stadsplanen används till {#wofuer}

En utskriven plan fungerar utan nät, batteri och även med handskar på. Vanliga användningar:

- **Väggplan** på brandstationen med alla brandposter i insatsområdet
- **Fordonsmapp** med planer över olika distrikt
- **Övning** och introduktion av nya medlemmar
- **Förplanering** av platser med stort behov av brandvatten

Till skillnad från [exporten](../export/) har stadsplanen fast skala, rutnät med rutor (A1, B2 …) och ett gateregister som visar rutorna för varje gata.

## Vad du behöver {#voraussetzungen}

Du behöver en dator. Kartan täcker Tyskland, Österrike, Schweiz, Liechtenstein och Luxemburg. Öppna [ortskartan](/ortsplan/), skriv ortens namn och tryck på <kbd>Retur</kbd>.

:::note Gränssnitt på tyska
Verktyget finns bara på tyska. Tyska texter står i fetstil, följda av översättningen. Din karta sparas i webbläsaren.
:::

## Steg 1: Ort och papper {#schritt-1}

:::figure plan-1 frame=browser
Sök efter orten och välj papper och skala.
:::

Det du ser är redan det färdiga bladet. Dra i kartan för att välja område; mushjulet ändrar skalan. Till höger väljer du papper (A4 till A0), riktning, skala och en **Vorlage** (mall).

## Steg 2: Fri layout {#schritt-2}

:::figure plan-2 frame=browser
Flytta och ändra storlek på varje objekt direkt på bladet.
:::

Klicka på ett objekt på bladet: teckenförklaring, rubrik, gaturegister, skala, nordpil, QR-kod eller text. Dra för att flytta det eller dra i ett hörn för att ändra storleken. Piltangenterna fungerar också. Ångra-pilen högst upp tar tillbaka varje steg och **Neu ausrichten** (justera om) återställer mallen.

## Steg 3: Innehåll och QR-kod {#schritt-3}

:::figure plan-3 frame=browser
Visa eller dölj objekt och spara som PDF eller PNG.
:::

Under **Auf dem Blatt** (på bladet) visar eller döljer du objekt och lägger till egen text. QR-koden öppnar exakt det här området i OpenFireMap i mobilen.

## Det färdiga arket {#blatt}

:::figure plan-sheet frame=browser
Det färdiga bladet med karta, teckenförklaring, gaturegister och QR-kod.
:::

**PDF speichern** (spara PDF) skapar bladet i pappersstorlek för utskrift, **PNG** sparar en bild. Får gaturegistret inte plats fortsätter det på sida två.

## Skriv ut korrekt {#drucken}

:::steps
1. Öppna PDF-filen och välj **Skriv ut**.
2. Ställ in skalning på **Faktisk storlek** eller **100 %**, inte «Anpassa till sida». Då blir skalan korrekt.
3. Välj pappersstorleken du har valt (A2 och större skrivs oftast ut på tryckeri).
4. Kontrollera skalstocken med en linjal efter utskrift.
:::

## Bra att veta {#wissen}

- Data är lika aktuell som OpenStreetMap; datumet trycks på arket. Skriv ut nya planer efter större förändringar i staden.
- Stadsplanen skriver ut «© OpenStreetMap contributors» automatiskt. Krediteringen måste vara kvar.
- Om en brandpost saknas i planen saknas den i OpenStreetMap. [Lägg till den](../contribute/) så kommer den med i nästa plan.

:::warn Inte ett officiellt dokument
Stadsplanen ersätter inte planer från vattenverk eller kommun. Kontrollera viktiga detaljer på plats.
:::
