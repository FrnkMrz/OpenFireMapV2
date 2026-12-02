---
title: Eksport
description: Eksportuj plan hydrantów jako PNG lub PDF, a obiekty jako GPX lub CSV.
eyebrow: Eksport
lead: Zamień widok mapy w plan do druku lub listę punktów do nawigacji i arkusza kalkulacyjnego.
order: 5
---

## Jaki format wybrać? {#formate}

| Format | Wynik |
|---|---|
| **PNG** | obraz z tytułem, skalą, datą i atrybucją |
| **PDF** | ten sam plan gotowy do druku |
| **GPX** | obiekty jako punkty trasy |
| **CSV** | tabela ze szczegółami obiektów |

Eksport jest dostępny tylko na komputerze. Do planu z siatką i indeksem ulic użyj [planu miasta](../town-plan/).

## Krok po kroku {#ablauf}

:::figure export frame=plain spots=format,select,view,zoom,png,gpx
Menu eksportu.
:::

:::steps
1. Otwórz eksport przyciskiem ze strzałką w dół.
2. Wybierz format dowolny lub A4 poziomo/pionowo.
3. Zaznacz prostokąt albo wybierz **Use visible area**.
4. Ustaw poziom szczegółów od 15 do 18.
5. Dla PNG/PDF wybierz mapę bazową **KOLOR** lub **C/B** (zob. [niżej](#farbe)).
6. Dla PNG/PDF wybierz **PLAN** lub **TYLKO MAPA** (zob. [niżej](#nur-karte)).
7. Wybierz PNG, PDF, GPX lub CSV.
8. Sprawdź tytuł i kliknij **Create**.
:::

Okno pokazuje postęp; **Cancel Process** przerywa eksport.

## Zawartość planu {#plan}

PNG i PDF zawierają mapę, tytuł, skalę, datę i atrybucję OpenStreetMap.

## Kolor czy czerń i biel {#farbe}

W sekcji **Mapa bazowa (PNG/PDF)** opcja **KOLOR** rysuje mapę w zwykłych barwach. **C/B** rysuje mapę bazową w wyrazistych odcieniach szarości z wysokim kontrastem, z myślą o drukarkach laserowych i kopiarkach. Symbole straży pożarnej i granice gmin pozostają kolorowe. Zdjęcia lotnicze są tylko zamieniane na skalę szarości. Ustawienie nie jest zapisywane.

## Tylko mapa {#nur-karte}

Opcja **TYLKO MAPA** daje sam wycinek mapy, bez ramki, tytułu i stopki, np. do własnych dokumentów. Skala jest w lewym dolnym rogu. Informacja o źródłach (OpenStreetMap i mapa podkładowa) jest mała w prawym dolnym rogu i musi pozostać widoczna. W PDF formaty A4 wypełniają całą stronę; przy **Dowolny** strona ma rozmiar obrazu.

## GPX i CSV {#gpx-csv}

**GPX** zawiera obiekty jako punkty trasy z nazwą i szczegółami. **CSV** to tabela z typem, identyfikatorem, współrzędnymi i dostępnymi danymi.

:::figure title frame=plain
Sugerowany tytuł można zmienić przed utworzeniem planu.
:::

## Ograniczenia {#grenzen}

Maksymalny obszar to 10 × 10 km. Dla większego obszaru zmniejsz poziom szczegółów albo wybierz mniejszy fragment. Zachowaj napis „© OpenStreetMap contributors”.
