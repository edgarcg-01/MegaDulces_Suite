# ICR · Anexo · Mini-simulación auditada de un inventario total (2026-12-02)

> **Para qué:** antes de soltar el módulo reconstruido, un inventario completo de punta a punta
> (corte → dos vueltas → compuerta → conciliación → ajuste → exportación → reporte) contra base
> real **local**, por los mismos servicios que usa la pantalla. **La hoja de respuestas la escribe
> el PM antes de correrla, aparte de quienes construyeron** (árbitro independiente: regla 12 y
> «cruzar dos implementaciones»). Si un número del sistema no coincide con esta hoja, gana la hoja
> hasta que se demuestre que la hoja está mal, y eso se escribe aquí.
>
> ⛔ Nada de esto corre contra prod ni levanta el backend local (CLAUDE.md reglas 3 y 13): es una
> prueba de integración en `TP_IT_DB`, en una transacción que se revierte.

## 1. El escenario

**Almacén SIM**, foto al corte con la tienda cerrada. Siete racks activos:

| Rack | Zona | Asignaciones en el mapa | Qué hay físicamente |
|---|---|---|---|
| TA01 | Tienda A | P1 | P1 × 12 cj |
| TA02 | Tienda A | P7, P8 | P7 × 9 (en dos montones: 5 y 4), P8 × 102 |
| TB01 | Tienda B | P3, P11 | P3 × 4, P11 × 48 |
| TB02 | Tienda B | P4, P5 | P4 × 10, P5 × 3 cajas de 6 pz (18 pz) |
| TC01 | Tienda C | **ninguna** | P9 × 4 (producto sin existencia ni ubicación) |
| BA01 | Bodega A | P7 | P7 × 6 |
| BA02 | Bodega A | P6 | **vacío** |

**Personas:** capitán CAP · supervisores S1 (zona Tienda) y S2 (zona Bodega) · contadores C1–C6 ·
recontadores R1, R2 · aprobador AP (Contraloría). Nadie de la tienda cuenta.

**Productos (libro de Kepler al corte, costo neto sin IVA):**

| Producto | Libro al corte | Costo | Qué pasa en la simulación |
|---|---:|---:|---|
| P1 | 20 cj | $100 | Faltan 8. C1 captura 12 y, por doble toque, otra vez 12 a los 5 s → «Era el mismo» |
| P2 | **−5** | $50 | Negativo; no existe físicamente; nadie lo cuenta |
| P3 | **−3** | $50 | Negativo; se encuentran 4 |
| P4 | 2 | $40 | Se cuentan 10: hay un traspaso de 8 desde otra sucursal **en tránsito sin recibir** |
| P5 | 30 pz | $10 | Se captura «3 CJA» sin factor conocido → sin equivalencia → S1 fija 18 pz con motivo |
| P6 | 12 | $8 | Asignado a BA02, que está vacío: nadie lo encuentra en ninguna vuelta |
| P7 | 15 | $20 | 9 en TA02 (capturado 5 y luego +4, suma) y 6 en BA01 |
| P8 | 100 | $1 | Se cuentan 102 (dentro del umbral de 5 %) |
| P9 | — (no está en el folio) | $30 | Se encuentran 4 en TC01; el sistema lo agrega al capturarlo |
| P11 | 50 | $5 | Vuelta 1: 48 · vuelta 2: 40 (error de conteo) · recuento de un tercero: 48 |

## 2. El guion (y lo que se verifica en cada paso)

1. **Corte:** se abre el folio `full` → la foto trae P2 y P3 **negativos** (no aplastados a 0); `cut_at` guardado; el acta de corte responde.
2. **Cola:** siembra los **7** racks (TC01 sin asignaciones incluido) + el montón.
3. **Vuelta 1:** C1–C6 toman racks de la cola. BA02 se cierra **vacío** (C5). Probar a propósito: cerrar TA01 «vacío» con capturas → **409**. P1 doble toque → queda **12**, no 24. P7 en TA02: 5 + 4 → **9**.
4. **Vuelta 2 por rack:** cada rack cerrado nace en vuelta 2 y **nunca** va a quien hizo su vuelta 1. C1 intenta capturar P1 en vuelta 2 → **409**.
5. **Compuerta de la vuelta 1:** «pasan a cero» = **{P6}**; sobrantes (libro ≤ 0 y contado > 0) = **{P3, P9}**; P5 aparece como **sin equivalencia** (la compuerta no puede salir verde hasta fijarlo). R1 recuenta P6 sin anaquel → **0** en `count_1`. Firma del acta: rechazada mientras haya algo en rojo; aceptada con todo en verde.
6. **Vuelta 2 y su compuerta:** P11 sale 40 → discrepancia; R2 (que no lo contó) recuenta **48**. P6 → 0 por R2 (no R1). Acta de la vuelta 2.
7. **Conciliación:** causas del catálogo: P1 merma desconocida · P2 y P3 negativo de Kepler · P4 traspaso sin capturar · P5 error de unidad · P6 merma desconocida · P8 dentro de tolerancia · P9 sobrante sin documento · P11 merma desconocida.
8. **Cierre:** C1 intenta reconciliar → **rechazado** (contó). AP reconcilia → ok. Reconciliar otra vez / recalcular → **no** aplica dos veces.
9. **Exportación y reporte:** documentos, reporte y rastro de un producto (P4).

## 3. La hoja de respuestas

**Cantidad final y ajuste por producto** (ajuste = final − libro al corte):

| Producto | Final | Ajuste | Valor sin IVA | Va a | Causa |
|---|---:|---:|---:|---|---|
| P1 | 12 | −8 | −$800 | N-D-30 | Merma desconocida |
| P2 | 0 | +5 | +$250 | N-A-30 | Negativo de Kepler |
| P3 | 4 | +7 | +$350 | N-A-30 | Negativo de Kepler |
| P4 | 10 | **0** (+8 por documento) | ($320, no se ajusta) | **Lista «capturar documento»** | Traspaso sin capturar |
| P5 | 18 | −12 | −$120 | N-D-30 | Error de unidad (+ corregir factor) |
| P6 | 0 | −12 | −$96 | N-D-30 | Merma desconocida |
| P7 | 15 | 0 | $0 | — | Cuadra (suma de dos racks) |
| P8 | 102 | +2 | +$2 | N-A-30 | Dentro de tolerancia |
| P9 | 4 | +4 | +$120 | N-A-30 | Sobrante sin documento |
| P11 | 48 | −2 | −$10 | N-D-30 | Merma desconocida |

**Totales que el reporte tiene que dar:**

- **Diferencia neta ajustada:** −$304 sin IVA (−800 + 250 + 350 − 120 − 96 + 2 + 120 − 10).
- **Diferencia bruta ajustada:** $1,748 sin IVA (suma de valores absolutos de lo ajustado).
- **Aparte, se resuelve con documento:** P4, +8 unidades, $320.
- **N-A-30:** 4 renglones (P2, P3, P8, P9), +18 unidades, +$722. **N-D-30:** 4 renglones (P1, P5, P6, P11), −34 unidades, −$1,026. Fecha de los dos: la del corte.
- **Ubicaciones:** 7 de 7 cerradas en las dos vueltas (BA02 como vacío confirmado las dos veces, por personas distintas).
- **Pasaron a cero tras recuento:** 1 (P6) · **negativos llevados a lo contado:** 2 (P2, P3).
- **Rechazos esperados (todos deben ocurrir):** vacío con capturas (409) · segunda vuelta de quien hizo la primera (409) · firma del acta en rojo · reconciliar quien contó · doble ajuste.

## 4. Resultado

*(Se llena al correrla: qué coincidió, qué no y por qué.)*
