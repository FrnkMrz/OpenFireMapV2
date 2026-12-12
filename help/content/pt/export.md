---
title: Exportação
description: Exporte uma planta de hidrantes em PNG ou PDF e objetos em GPX ou CSV.
eyebrow: Exportação
lead: Transforme uma vista do mapa numa planta para imprimir ou numa lista de pontos para navegação e folhas de cálculo.
order: 5
---

## Que formato escolher? {#formate}

| Formato | Resultado |
|---|---|
| **PNG** | imagem com título, escala, data e atribuição |
| **PDF** | a mesma planta pronta a imprimir |
| **GPX** | objetos como pontos de passagem |
| **CSV** | tabela com detalhes de cada objeto |

A exportação só está disponível no computador. Para uma planta com grelha e índice de ruas, use a [planta da cidade](../town-plan/).

## Passo a passo {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Menu de exportação.
:::

:::steps
1. Abra o menu pelo botão com a seta para baixo.
2. Escolha formato livre ou A4 horizontal/vertical.
3. Desenhe um retângulo ou escolha **Use visible area**.
4. Escolha PNG, PDF, GPX ou CSV. Com PNG/PDF abre-se a janela **Criar mapa** com as definições seguintes.
5. Selecione o nível de detalhe de 15 a 18.
6. Para PNG/PDF, escolha o mapa base em **COR** ou **P/B** (ver [abaixo](#farbe)).
7. Para PNG/PDF, escolha **PLANTA** ou **SÓ MAPA** (ver [abaixo](#nur-karte)).
8. Confirme o título e selecione **Create**.
:::

Uma janela mostra o progresso; **Cancel Process** cancela a exportação.

## Conteúdo da planta {#plan}

PNG e PDF incluem mapa, título, escala, data e atribuição OpenStreetMap.

## Cor ou preto e branco {#farbe}

Em **Mapa base**, **COR** desenha o mapa nas cores normais. **P/B** desenha o mapa base em cinzentos fortes com contraste elevado, pensado para impressoras laser e fotocopiadoras. Os símbolos dos bombeiros e os limites municipais continuam a cores. As imagens aéreas são apenas convertidas em tons de cinzento. A definição não é guardada.

## Só mapa {#nur-karte}

Com **SÓ MAPA** obtém apenas o recorte do mapa, sem moldura, título nem rodapé, por exemplo para os seus próprios documentos. A escala fica em baixo à esquerda. A atribuição (OpenStreetMap e mapa de fundo) aparece pequena em baixo à direita e tem de ficar visível. No PDF, os formatos A4 preenchem a página inteira; com **Livre**, a página tem o tamanho da imagem.

## GPX e CSV {#gpx-csv}

**GPX** contém objetos como pontos com nome e detalhes. **CSV** é uma tabela com tipo, referência, coordenadas e restantes dados disponíveis.

:::figure title frame=plain
O título sugerido pode ser alterado antes de criar a planta.
:::

## Limites {#grenzen}

A área máxima é 10 × 10 km. Para áreas grandes, reduza o detalhe ou escolha uma zona menor. Mantenha “© OpenStreetMap contributors” visível.
