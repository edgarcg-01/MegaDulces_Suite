# ICR · Anexo · Bitácora de agentes de la reconstrucción (2026-12-02)

> **Para qué:** que el trabajo de cada agente sea **trazable** y que los agentes estén en
> **sincronía**. Aquí vive, en un solo lugar: quién construye qué, qué archivos y migraciones son
> suyos, qué **contratos** publicó para los demás, qué decisiones del PM recibió y qué le falta.
> ⛔ Todo agente lee esta bitácora antes de entregar y la cita en su entrega. La actualiza el PM.
> El estado por item vive en `01_TRACKER_PROGRESO.md` (bloque ICR.Z); el plan en
> [`FASE_ICR_PLAN_CUADRE_A_CERO.md`](FASE_ICR_PLAN_CUADRE_A_CERO.md); la prueba de punta a punta en
> [`FASE_ICR_ANEXO_SIMULACION_2026-12-02.md`](FASE_ICR_ANEXO_SIMULACION_2026-12-02.md).

## 1. Quién hace qué

| Agente | Etapas | Items | Estado | Commit |
|---|---|---|---|---|
| **N** · huecos del backend T0 | 4–7 | ICR.Z.T0 (sin equivalencia en listItems, notas, cancelar, compuerta NO MEDIDA) | ✅ entregado 2026-12-02 · 38/38 IT · 6 mutaciones en rojo | en integración |
| **Flujo de vueltas** · verificación (no construye) | 4–5 | Procedimiento de ceros por vuelta sobre prod `c02e0ef60` | ✅ 6/6 en base local · pasó a la guía | `66b2fd8f7` (guía) |
| **A** · la cola | 4–5 | ICR.Z1.15 (la cola reparte todo el mapa) · ICR.Z1.2 (rack cerrado vacío) | ✅ entregado · 19/19 IT · 6 mutaciones en rojo · 56 de 56 racks medidos en prod (sólo lectura) | `7cab8b8ed` |
| **B** · corte y siembra | 1–3 | ICR.Z0.1 (siembra con negativos) · ICR.Z0.4 (corte, capitán, acta de corte) | ✅ entregado · 6/6 + 70/70 IT conjuntas · 5 mutaciones en rojo · acta idéntica a la del script contra prod | `c76954b01` (piezas propias; cableado en integración) |
| **C** · compuerta y supervisor | 5 | ICR.Z1.6 conectada · Z1.5 muestras · Z1.12 · acta de cobertura · pantalla del supervisor (zona, desglose, tablero por vuelta) | 🔨 trabajando | — |
| **D** · regla y conciliación | 0, 6, 7 | ICR.Z1.1 · Z1.8 causas con acción · Z1.9 ajuste contra la foto · Z1.10 segregación y aprobación | 🔨 trabajando | — |
| **E** · Kepler y exportación | 7 | Lotes N-A-30/N-D-30 con fecha del corte, acuse, escritor registrado y apagado | ✅ entregado · 24 pruebas (11 puras, 9 IT, 4 de arranque) · 7 mutaciones en rojo | `144d7ad5b` (falta la ruta de la pantalla: integración) |
| **F** · pantalla del contador | 4 | ICR.UI.8 (rack ancla + ventana) · Z1.14 (sumar + deshacer + doble toque) · «Está vacío» · Z1.13 | ✅ entregado · 10/10 IT + 72/72 conjuntas · 133/133 front · mutaciones en rojo | `13e226022` (submitCount y comercial.service en integración) |
| **H** · conteo por nivel | 4 | ICR.Z1.3 (la captura lleva el nivel: se escanea la etiqueta TC061, TC062… sin botón) · niveles sin visitar se declaran vacíos al cerrar el rack · ICR.Z0.8 (el conteo agrega al mapa lo encontrado y propone quitar lo no encontrado) | 🔨 trabajando (dueño de submitCount y la pantalla del contador desde que F entregó) | — |
| **G** · indicadores y reporte final | 8 | ICR.Z.A3 · reporte final · rastro por producto | ✅ entregado · 34 pruebas (25 puras, 5 IT, 4 de cableado) · mutaciones en rojo · scripts idénticos contra prod | `d9745c9d6` (módulo, index y ruta en integración) · 🔨 bajando el rastro de 1.1 s a < 500 ms |

## 2. Contratos publicados (lo que un agente le da a otro)

| De | Para | Contrato |
|---|---|---|
| A | F | `POST counts/:id/rack/finish` body `{ aisle_id, vacio?: boolean }` → 200 `{ ok, cerrado:{aisle_id,pass,faltan_del_catalogo,vacio}, siguiente }` · 409 `RACK_VACIO_CON_CAPTURAS` (el rack sigue siendo suyo) · 400 si `vacio` no es booleano |
| A | C | `inventory_count_rack_state.closed_empty` (true vacío · false cierre normal · NULL no dicho), `closed_empty_by`, `closed_empty_at`; tablero `racks[].closed_empty` y `resumen.vacios` |
| B | todos | Folio `full`: `stock_source='erp_libro'`, `expected_qty` **puede ser negativo**, `cut_at`, `captain_user_id`; `GET counts/:id/cut-act`; arnés de pruebas `libro-del-corte.arnes-it.ts` (crea las vistas del corte en la base local por suite) |
| N | C | `GET :id/items` con `sin_equivalencia` y `sin_equivalencia_pendiente` (`?status=sin_equivalencia`) · `GET :id/progress` con `notes` · `resolve` exige `reason_code` en renglones sin equivalencia |
| F | C, D, todos | `POST counts/:id/count` con `capture_kind: 'add'|'replace'` (NULL = reemplaza, compatible con la pantalla vieja) y `undo_of: <scan_uuid>` (404 `CAPTURA_NO_ENCONTRADA` · 403 `DESHACER_AJENA`); respuesta con `capture_mode:'summed'`, `own_total`, `own_parts`; bitácora con `capture_kind` y `undoes_scan_uuid`. **La captura viva es un PLIEGUE** (add suma, replace/NULL reemplaza, undo saca): toda definición de «viva» debe usarlo |
| D | C, E, G | Catálogo cerrado de causas **con acción** (ajusta / no ajusta-se captura documento / ajusta + corregir factor / ajusta + investigación) · acta de cobertura firmada como requisito de `reconcile` en `full` *(pendiente de entrega)* |
| C | D | Tabla del acta de cobertura y `GET counts/:id/gate` *(pendiente de entrega)* |
| G | C, pantalla | `GET counts/:id/indicators?horas=N` → `IndicadoresDelInventario` (cada indicador `{medido:true,valor,universo}` o `{medido:false,motivo,universo,parcial}`; `reporte` con diferencias por producto y «qué se hace» desde `CAUSAS_DE_DIFERENCIA.accion` de D) · `GET counts/:id/items/:itemId/trail` → `RastroDelRenglon` (vueltas con clase add/replace/undo, recuentos, fijado a mano, documentos Kepler antes/después/tránsito, venta desde el último conteo, qué se hace) · los documentos y el acuse los lee de E, no los recalcula |
| E | G, D | `GET counts/:id/ajuste-kepler` (neto y bruto sin IVA, lotes, `se_resuelve_capturando`, `terminado`/`falta`) · `POST …/generar`, `…/lotes/:id/exportar`, `…/acuse` (tercero; 403 `ACUSE_NO_TERCERO`), `…/contraajuste` · constante `ACCION_CAUSA_CAPTURAR_DOCUMENTO` = `capturar_documento` |

## 3. Decisiones del PM entregadas a los agentes

> Todas entre las 00:00 y la 01:00 del 2-dic (hora del reloj de la máquina). Se numeran por orden de entrega, no por hora.

| Orden | A quién | Decisión |
|---|---|---|
| 1 | C | Pantalla del supervisor: orden avance → atiende ahora → personas → mapa → compuerta; sin cantidades mientras la vuelta está abierta |
| 2 | G | Formato del reporte final (resultado, 5 cifras, cascada por causa, conteo, Kepler, NO MEDIDO, controles, firmas) |
| 3 | F, C | Contratos de A (vacío) |
| 4 | B | La vista del libro faltaba en la base local y rompía suites ajenas → arnés |
| 5 | C | Todo se desglosa: anaquel, persona, aviso; cantidades al cerrar la vuelta |
| 6 | G, D, E | Lista de faltantes y sobrantes con rastro; **la causa decide la acción**; lo que «no ajusta» no va a N-A-30/N-D-30 |
| 7 | C | El supervisor ve **sólo su zona**; el capitán ve todo; los dos casos de la compuerta (Kepler tiene y nadie contó · contado y Kepler no tiene) |
| 8 | F | En `full`, el producto que se agrega al capturarlo toma el teórico del libro (puede ser negativo) |
| 9 | D | En `full`, libro ≤ 0 y contado > 0 → siempre «sobrante por verificar», sin umbral; libro ≤ 0 y contado 0 → «negativo llevado a lo contado» |
| 10 | C | Los negativos sin contar entran a la hoja de recuento en su propio grupo; la condición 2 no es verde sin ellos |
| 11 | E | El ajuste a Kepler se calcula contra la foto con negativos (−5 contado en 0 = entrada de 5) |
| 12 | H | **Pedido de Edgar:** se cuenta por rack, pero el contador dice el nivel escaneando su etiqueta (TC061 → nivel 1, TC062 → nivel 2), sin botón; al cerrar, cada nivel sin visitar se declara vacío o se cuenta; el conteo completa el mapa (agrega solo, propone quitar). Supersede la nota «una etiqueta por anaquel basta» de ICR.Z1.3 |
| 13 | C, D | Llevar el pliegue add/undo a la «viva» de la compuerta (C) y a `SIN_EQUIVALENCIA` (D); hoy usan la última fila y un undo da falso «sin equivalencia» |
| 14 | D | **Un dueño por momento:** antes de exportar, la corrección es el contraajuste por renglón de D; después de exportar un lote, sólo el contraajuste de lote de E. El catálogo de causas lleva `accion`, con `capturar_documento` de E |

## 4. Migraciones nuevas, en el orden en que se aplican en prod

> ⛔ Una por una con `apply-one-migration-prod.js`, **antes** del despliegue del código que las usa.

| # | Migración | De | Sin ella |
|---|---|---|---|
| 1 | `20261202000315_icr_z1_2_rack_cerrado_vacio` | A | cada «Terminé» da 500 |
| 2 | `20261202000453_icr_z0_corte_y_capitan_del_folio_total` | B | abrir un folio total y el acta de corte dan 500 |
| 3 | `20261202000601_icr_z7_lotes_de_ajuste_a_kepler` | E | generar/exportar el ajuste da 500 (el resto del folio funciona) |
| 4 | `20261202000639_icr_z1_14_la_captura_suma_y_se_deshace` | F | **cada captura da 500** |
| … | *(las de C, D, G al entregar)* | | |

## 5. Commits

| Commit | Qué | Agente |
|---|---|---|
| `fb6e4e22c` | Hoja de respuestas de la simulación (escrita por el PM antes de correrla) | PM |
| `7cab8b8ed` | La cola reparte todo el mapa; rack cerrado vacío | A |
| `c76954b01` | Corte, capitán y acta de corte (piezas propias) | B |
| `144d7ad5b` | Ajuste a Kepler contra la foto: lotes, acuse, contraajuste, escritor apagado | E |
| `d9745c9d6` | Indicadores, reporte final y rastro por producto | G |
| `13e226022` | Pantalla del contador: anaquel ancla, ventana al cambiar, suma con deshacer, doble toque, «Está vacío», aviso del mapa | F |

> Los archivos compartidos (`inventory-count.service.ts`, `commercial-inventory.module.ts`,
> `libs/contracts/src/index.ts`, `comercial.service.ts`, las pantallas de sesiones y detalle) los
> editan varios agentes a la vez: van en **un commit de integración** cuando todos entreguen y el
> verificador independiente pase. Lo exclusivo de cada agente se commitea al entregar.

## 6. Riesgos abiertos entre agentes

- **Pruebas en paralelo sobre la misma base local:** una suite crea y borra vistas reales; dos agentes a la vez pueden chocar. Regla: ante un rojo raro, reintentar una vez antes de concluir.
- **Carrera «cerrar vacío» contra una captura simultánea** (A): la compuerta (C) trata `closed_empty = true` con capturas como contradicción, nunca verde.
- **Partes que asumían teórico ≥ 0** (B): `submitCount` (F), umbral de discrepancia (D), compuerta (C), escritor a Kepler (E). Todas con decisión entregada (§3).
- **La cola cuenta como capturada una captura deshecha** (`productos_capturados`, `ya_contado`, `faltan_del_catalogo`): pendiente para la integración.
- **Los indicadores dependen de la migración 4 (`capture_kind`)**: sin ella salen NO MEDIDO en dinero y exactitud (no fallan).
- **Ventana de 60 s del doble toque sin calibrar**: se mide con las recapturas del conteo del 2-dic.
- **`book_at_count` en folios no congelados** se lee de `commercial.stock` (muerta): pendiente de dueño.
