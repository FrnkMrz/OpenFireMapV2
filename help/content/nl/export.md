---
title: Export
description: Exporteer een brandkraanplan als PNG of PDF en objecten als GPX of CSV.
eyebrow: Export
lead: Maak van een kaartweergave een afdrukbaar plan of een puntenlijst voor navigatie en spreadsheets.
order: 5
---

## Welk formaat waarvoor? {#formate}

| Formaat | Resultaat |
|---|---|
| **PNG** | afbeelding met titel, schaal, datum en bronvermelding |
| **PDF** | hetzelfde plan, klaar om af te drukken |
| **GPX** | objecten als routepunten |
| **CSV** | tabel met details per object |

Export is alleen op een computer beschikbaar. Gebruik het [stadsplan](../town-plan/) voor een plan met raster en straatregister.

## Stap voor stap {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Het exportmenu.
:::

:::steps
1. Open het menu met de knop met de pijl omlaag.
2. Kies vrije verhouding of A4 liggend/staand.
3. Teken een rechthoek of kies **Use visible area**.
4. Kies PNG, PDF, GPX of CSV. Bij PNG/PDF opent het venster **Kaart maken** met de volgende instellingen.
5. Kies detailniveau 15 tot 18.
6. Kies voor PNG/PDF de basiskaart in **KLEUR** of **Z/W** (zie [hieronder](#farbe)).
7. Kies voor PNG/PDF **PLAN** of **ALLEEN KAART** (zie [hieronder](#nur-karte)).
8. Controleer de titel en klik op **Create**.
:::

Een voortgangsvenster toont de status; **Cancel Process** breekt de export af.

## Inhoud van het plan {#plan}

PNG en PDF bevatten de kaart, titel, schaal, datum en OpenStreetMap-bronvermelding.

## Kleur of zwart-wit {#farbe}

Onder **Basiskaart** tekent **KLEUR** de kaart in de gewone kleuren. **Z/W** tekent de basiskaart in krachtige grijstinten met veel contrast, bedoeld voor laserprinters en kopieerapparaten. De brandweersymbolen en gemeentegrenzen blijven in kleur. Luchtfoto’s worden alleen naar grijstinten omgezet. De instelling wordt niet bewaard.

## Alleen kaart {#nur-karte}

Met **ALLEEN KAART** krijg je alleen de kaartuitsnede, zonder kader, titel en voettekst, bijvoorbeeld voor eigen documenten. De schaal staat linksonder. De bronvermelding (OpenStreetMap en achtergrondkaart) staat klein rechtsonder en moet zichtbaar blijven. In de pdf vullen de A4-formaten de hele pagina; bij **Vrij** is de pagina zo groot als de afbeelding.

## GPX en CSV {#gpx-csv}

**GPX** bevat objecten als routepunten met naam en details. **CSV** is een tabel met type, referentie, coördinaten en overige beschikbare gegevens.

:::figure title frame=plain
De voorgestelde titel kan worden aangepast voordat je het plan maakt.
:::

## Grenzen {#grenzen}

Het gebied is maximaal 10 × 10 km. Kies minder detail of een kleiner gebied voor grote zones. Laat “© OpenStreetMap contributors” zichtbaar.
