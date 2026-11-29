---
title: Questions fréquentes
description: Réponses sur la carte, les données, l’export, les plans de ville, les contributions et le projet.
eyebrow: FAQ
lead: Voici les réponses aux questions courantes. Si la vôtre manque, écrivez à info@openfiremap.org.
order: 10
---

## Carte et commandes {#karte}

### Pourquoi ne vois-je aucune borne ? {#keine-hydranten}

Les bornes apparaissent à partir du niveau 15. Zoomez davantage. Si aucune n’apparaît, elles n’ont peut-être pas encore été ajoutées dans cette zone. [Vous pouvez le faire](../contribute/).

### Comment afficher les détails d’une borne ? {#details}

Sur ordinateur, survolez le symbole à partir du niveau 18. Sur smartphone, touchez-le dès le niveau 17. Au clavier, sélectionnez-le avec <kbd>Tab</kbd> et appuyez sur <kbd>Entrée</kbd>.

### Que signifie le cercle autour d’une borne ? {#kreis}

Il indique un rayon de 100 mètres et apparaît dès le niveau 16. Après avoir utilisé « Ma position », une ligne affiche aussi la distance.

### Que signifient les lettres ? {#buchstaben}

**U** désigne une borne souterraine, **O** une borne en colonne et **Ø** une colonne sèche. Voir les [symboles](/symbols/).

### Comment partager une vue ? {#teilen}

Utilisez le bouton de partage. Le lien conserve le lieu, le zoom et le fond de carte.

### Puis-je installer OpenFireMap comme une application ? {#app}

Ajoutez le site à l’écran d’accueil depuis Safari sur iPhone ou Chrome sur Android. Voir le [guide smartphone](../phone/#app).

### La carte fonctionne-t-elle hors ligne ? {#offline}

Partiellement. Les zones en cache restent visibles un certain temps, mais les nouvelles zones et recherches nécessitent Internet. Un [plan imprimé](../town-plan/) est plus fiable.

## Données et actualité {#daten}

### D’où viennent les données ? {#herkunft}

D’[OpenStreetMap](https://www.openstreetmap.org/), où les bénévoles ajoutent les objets.

### Pourquoi la carte est-elle plus rapide en Europe ? {#schneller}

Les données de 45 pays européens sont préparées à l’avance. Il en va de même pour le Japon, Taïwan, la Malaisie, Singapour et Brunei. Ailleurs, la carte interroge l’API Overpass. Voir [Données et actualité](../data/#ladeweg).

### Quand ma nouvelle borne apparaîtra-t-elle ? {#neu}

Après le traitement du changement par Overpass. Le cache ou la charge du serveur peuvent retarder l’affichage ; aucun délai précis n’est garanti.

### Quelle est la fraîcheur des données ? {#aktuell}

Consultez la date dans la zone d’état ou la [page d’état](/status/).

### La carte ne charge pas. Que faire ? {#laedt-nicht}

Zoomez pour réduire la requête et réessayez plus tard. Si tous les serveurs sont surchargés, patientez.

### Les données sont-elles fiables pour une intervention ? {#verbindlich}

Non. Elles peuvent être incomplètes ou erronées et ne remplacent pas les informations officielles. En urgence, appelez les secours.

## Export et plan de ville {#export}

### Pourquoi l’export n’est-il pas disponible sur smartphone ? {#export-handy}

L’export et le plan nécessitent beaucoup de mémoire et un grand écran.

### Quelle est la taille maximale d’un export ? {#export-groesse}

10 × 10 km. Pour une zone plus grande, le [plan de ville](../town-plan/) peut mieux convenir.

### Quelle différence entre export et plan de ville ? {#unterschied}

L’[export](../export/) crée une image, un PDF ou une liste de points. Le [plan de ville](../town-plan/) ajoute une échelle fixe, une grille et un index des rues.

### L’échelle imprimée est incorrecte. {#massstab}

Imprimez à **Actual size** ou **100 %**, pas « Fit to page », puis vérifiez l’échelle avec une règle.

### Puis-je partager des plans avec ma caserne ? {#drucken}

Oui. La mention « © OpenStreetMap contributors » doit rester visible sur chaque plan.

## Contribuer {#mitmachen}

### Une borne manque ou est mal positionnée. {#korrigieren}

Corrigez-la dans OpenStreetMap avec un compte gratuit. Voir [Ajouter des bornes](../contribute/).

### Nous sommes un service d’incendie et voulons relever les hydrants de notre secteur. Comment faire ? {#feuerwehr}

Le mieux est d’organiser une soirée d’exercice ou une visite de la ville en équipes. Un guide pas à pas existe pour les sapeurs-pompiers en Allemagne, uniquement en allemand : [Für Feuerwehren](/help/fire-brigades/). Ailleurs, le guide [Ajouter des bornes](../contribute/) présente les outils.

### Puis-je copier les plans de la commune ? {#plaene}

Uniquement avec une autorisation explicite. Ajoutez de préférence ce que vous avez vérifié sur place.

### Puis-je utiliser les couches de secours dans ma carte ? {#overlay}

Oui, via la superposition. Consultez la [page de superposition](/overlay/). La superposition raster n’existe que pour l’Allemagne, l’Autriche, la Suisse, le Luxembourg et le Liechtenstein. Elle n’est pas disponible en dehors de ces cinq pays.

## Projet et mentions légales {#projekt}

### Est-ce une carte officielle des pompiers ? {#offiziell}

Non. OpenFireMap est un projet privé non commercial basé sur OpenStreetMap.

### Combien coûte OpenFireMap ? {#kosten}

Rien. Aucun compte, publicité ou abonnement. Le code est disponible sur [GitHub](https://github.com/FrnkMrz/OpenFireMapV2).

### Quelles données OpenFireMap conserve-t-il à mon sujet ? {#datenschutz}

La carte fonctionne dans votre navigateur. Les réglages, la dernière vue et le cache y sont enregistrés localement. Voir la [politique de confidentialité](/datenschutz/#en).

### Comment vous contacter ? {#kontakt}

Écrivez à [info@openfiremap.org](mailto:info@openfiremap.org) ou ouvrez un [ticket GitHub](https://github.com/FrnkMrz/OpenFireMapV2/issues).
