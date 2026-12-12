---
title: Esportazione
description: Esporta un piano idranti come PNG o PDF e gli oggetti come GPX o CSV.
eyebrow: Esportazione
lead: Trasforma una vista della mappa in un piano stampabile o in un elenco di punti per la navigazione e i fogli di calcolo.
order: 5
---

## Quale formato scegliere? {#formate}

| Formato | Risultato |
|---|---|
| **PNG** | immagine con titolo, scala, data e attribuzione |
| **PDF** | lo stesso piano pronto per la stampa |
| **GPX** | oggetti come waypoint |
| **CSV** | tabella con dettagli degli oggetti |

L’esportazione è disponibile solo su computer. Per un piano con griglia e indice stradale usa il [piano della città](../town-plan/).

## Passaggi {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Menu di esportazione.
:::

:::steps
1. Apri il menu con il pulsante a freccia verso il basso.
2. Scegli formato libero o A4 orizzontale/verticale.
3. Disegna un rettangolo oppure scegli **Use visible area**.
4. Scegli PNG, PDF, GPX o CSV. Con PNG/PDF si apre la finestra **Crea mappa** con le impostazioni seguenti.
5. Imposta il livello di dettaglio da 15 a 18.
6. Per PNG/PDF scegli la mappa di base **COLORE** o **B/N** (vedi [sotto](#farbe)).
7. Per PNG/PDF scegli **PIANTA** o **SOLO MAPPA** (vedi [sotto](#nur-karte)).
8. Controlla il titolo e scegli **Create**.
:::

Una finestra mostra l’avanzamento; **Cancel Process** interrompe l’esportazione.

## Contenuto del piano {#plan}

PNG e PDF includono la mappa, il titolo, la scala, la data e l’attribuzione OpenStreetMap.

## Colore o bianco e nero {#farbe}

In **Mappa di base**, **COLORE** disegna la mappa nei suoi colori normali. **B/N** disegna la mappa di base in grigi decisi con contrasto elevato, pensata per stampanti laser e fotocopiatrici. I simboli dei vigili del fuoco e i confini comunali restano a colori. Le immagini aeree vengono solo convertite in scala di grigi. L’impostazione non viene salvata.

## Solo mappa {#nur-karte}

Con **SOLO MAPPA** ottieni solo l’area della mappa, senza cornice, titolo e piè di pagina, ad esempio per i tuoi documenti. La scala è in basso a sinistra. L’attribuzione (OpenStreetMap e mappa di sfondo) compare in piccolo in basso a destra e deve restare visibile. Nel PDF i formati A4 riempiono tutta la pagina; con **Libero** la pagina ha le dimensioni dell’immagine.

## GPX e CSV {#gpx-csv}

**GPX** contiene gli oggetti come waypoint con nome e dettagli. **CSV** è una tabella con tipo, riferimento, coordinate e altri dati disponibili.

:::figure title frame=plain
Il titolo suggerito si può modificare prima di creare il piano.
:::

## Limiti {#grenzen}

L’area massima è di 10 × 10 km. Per zone grandi scegli meno dettagli o un’area più piccola. Mantieni visibile “© OpenStreetMap contributors”.
