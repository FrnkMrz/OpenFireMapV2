---
title: Export
description: Exporter un plan de bornes en PNG ou PDF et des objets en GPX ou CSV.
eyebrow: Export
lead: Transformez une vue de carte en plan imprimable ou en liste de points pour la navigation et les tableurs.
order: 5
---

## Quel format choisir ? {#formate}

| Format | Résultat |
|---|---|
| **PNG** | image avec titre, échelle, date et attribution |
| **PDF** | même plan prêt à imprimer |
| **GPX** | objets sous forme de points de cheminement |
| **CSV** | tableau des informations de chaque objet |

L’export est réservé aux ordinateurs. Pour un plan avec quadrillage et index des rues, utilisez le [plan de ville](../town-plan/).

## Étapes {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Menu d’export.
:::

:::steps
1. Ouvrez le menu avec le bouton représentant une flèche vers le bas.
2. Choisissez le format libre ou A4 paysage/portrait.
3. Tracez un rectangle ou choisissez **Use visible area**.
4. Choisissez PNG, PDF, GPX ou CSV. Pour PNG/PDF, la fenêtre **Créer le plan** s’ouvre avec les réglages suivants.
5. Sélectionnez le niveau de détail de 15 à 18.
6. Pour PNG/PDF, choisissez le fond de carte **COULEUR** ou **N/B** (voir [ci-dessous](#farbe)).
7. Pour PNG/PDF, choisissez **PLAN** ou **CARTE SEULE** (voir [ci-dessous](#nur-karte)).
8. Vérifiez le titre et sélectionnez **Create**.
:::

Une fenêtre indique la progression ; **Cancel Process** interrompt l’export.

## Contenu du plan {#plan}

Le PNG et le PDF contiennent la zone, le fond de carte, les objets, le titre, l’échelle, la date et l’attribution OpenStreetMap.

## Couleur ou noir et blanc {#farbe}

Sous **Fond de carte**, **COULEUR** dessine la carte dans ses couleurs habituelles. **N/B** dessine le fond de carte en gris soutenus avec un fort contraste, pour les imprimantes laser et les photocopieurs. Les symboles des pompiers et les limites communales restent en couleur. Les images aériennes sont seulement converties en niveaux de gris. Le réglage n’est pas enregistré.

## Carte seule {#nur-karte}

Avec **CARTE SEULE**, vous obtenez uniquement l’extrait de carte, sans cadre, titre ni pied de page, par exemple pour vos propres documents. L’échelle est en bas à gauche. Les sources (OpenStreetMap et fond de carte) figurent en petit en bas à droite et doivent rester visibles. En PDF, les formats A4 remplissent toute la page ; avec **Libre**, la page a la taille de l’image.

## GPX et CSV {#gpx-csv}

**GPX** contient les objets sous forme de points avec leur nom et leurs détails. **CSV** est un tableau avec le type, la référence, les coordonnées et les autres informations disponibles.

:::figure title frame=plain
Le titre suggéré peut être modifié avant la création du plan.
:::

## Limites {#grenzen}

La zone maximale est de 10 × 10 km. Pour une grande zone, choisissez moins de détails ou sélectionnez un cadre plus petit. Conservez toujours la mention « © OpenStreetMap contributors ».
