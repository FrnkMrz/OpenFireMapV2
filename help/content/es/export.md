---
title: Exportar
description: Exporta un plano de hidrantes como PNG/PDF y objetos como GPX/CSV.
eyebrow: Exportar
lead: Convierte una vista del mapa en un plano imprimible o una lista de puntos para navegación y hojas de cálculo.
order: 5
---

## Qué formato elegir {#formate}

| Formato | Resultado |
|---|---|
| **PNG** | imagen con título, escala, fecha y atribución |
| **PDF** | el mismo plano listo para imprimir |
| **GPX** | objetos como puntos de ruta |
| **CSV** | tabla con los detalles de cada objeto |

La exportación solo está disponible en ordenador. Para una hoja con cuadrícula e índice, usa el [plano urbano](../town-plan/).

## Paso a paso {#ablauf}

:::figure export frame=plain spots=format,select,view,zoom,png,gpx
Menú de exportación.
:::

:::steps
1. Abre el menú con el botón de flecha hacia abajo.
2. Elige formato libre o A4 horizontal/vertical.
3. Dibuja un rectángulo o elige **Use visible area**.
4. Selecciona el nivel de detalle de 15 a 18.
5. Para PNG/PDF, elige **PLANO** o **SOLO MAPA** (ver [abajo](#nur-karte)).
6. Elige PNG, PDF, GPX o CSV.
7. Revisa el título y pulsa **Create**.
:::

Una ventana muestra el progreso. **Cancel Process** detiene la exportación.

## Contenido {#plan}

PNG y PDF incluyen el mapa, título, escala, fecha y atribución de OpenStreetMap. GPX y CSV contienen los objetos del área seleccionada y sus datos registrados.

## Solo mapa {#nur-karte}

Con **SOLO MAPA** obtienes solo el recorte del mapa, sin marco, título ni pie, por ejemplo para tus propios documentos. La escala está abajo a la izquierda. La atribución (OpenStreetMap y mapa de fondo) aparece en pequeño abajo a la derecha y debe seguir visible. En PDF, los formatos A4 llenan toda la página; con **Libre**, la página tiene el tamaño de la imagen.

## GPX y CSV {#gpx-csv}

**GPX** contiene objetos como puntos de ruta con nombre y detalles. **CSV** es una tabla con el tipo, referencia, coordenadas y otros datos registrados.

:::figure title frame=plain
El título sugerido puede modificarse antes de crear el plano.
:::

## Límites {#grenzen}

El área máxima es de 10 × 10 km. Para zonas grandes, usa menos detalle o selecciona un área menor.

**Atribución:** 

Conserva en todos los planos el texto “© OpenStreetMap contributors”.
