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
| **C** · compuerta y supervisor | 5 | ICR.Z1.6 conectada · Z1.5 muestras · Z1.12 · acta de cobertura · pantalla del supervisor (zona, desglose, tablero por vuelta) | ✅ entregado · 64/64 backend · 81/81 front · 121/121 con escrituras, motivo y cuadre · 10 mutaciones en rojo | `33a7febd2` (advancePass, getProgress, módulo y detalle del folio en integración) |
| **D** · regla y conciliación | 0, 6, 7 | ICR.Z1.1 · Z1.8 causas con acción · Z1.9 ajuste contra la foto · Z1.10 segregación y aprobación | ✅ entregado · 18/18 IT · 613/614 de la carpeta · 16 mutaciones en rojo · el cuadre a cero aplica a todo `full` (la pantalla no manda ritmo: con la regla anterior ningún total habría cerrado a cero) | `1653f4f08` + `95241a188` (servicio y `escrituras.it.spec` en integración) |
| **E** · Kepler y exportación | 7 | Lotes N-A-30/N-D-30 con fecha del corte, acuse, escritor registrado y apagado | ✅ entregado · 24 pruebas (11 puras, 9 IT, 4 de arranque) · 7 mutaciones en rojo | `144d7ad5b` + `3116b6dfb` (fuente única `adjustment_qty`, 27 pruebas) · ruta de la pantalla en integración |
| **F** · pantalla del contador | 4 | ICR.UI.8 (rack ancla + ventana) · Z1.14 (sumar + deshacer + doble toque) · «Está vacío» · Z1.13 | ✅ entregado · 10/10 IT + 72/72 conjuntas · 133/133 front · mutaciones en rojo | `13e226022` (submitCount y comercial.service en integración) |
| **H** · conteo por nivel | 4 | ICR.Z1.3 (la captura lleva el nivel: se escanea la etiqueta TC061, TC062… sin botón) · niveles sin visitar se declaran vacíos al cerrar el rack · ICR.Z0.8 (el conteo agrega al mapa lo encontrado y propone quitar lo no encontrado) | ✅ entregado · 654/654 backend · 491/491 front · 12 mutaciones en rojo · arregló los 2 defectos de la simulación · 🔨 terminando 5 pendientes de pantalla (unidad en botones, un solo aviso, últimos 5, tableta, caminata) | `4dba2d75f` (servicio, cola y pantalla en integración) |
| **Simulación** (tester, no construye) | 0–8 | Inventario de punta a punta contra la hoja del PM | ✅ corrida 1: 9 de 10 renglones, exportación exacta, 5 de 5 rechazos; 3 defectos con dueño | `c94b8a21a` |
| **Auditoría de diseño** (sólo lectura) | 4–8 | Seis pantallas con `auditoria-diseno` + `modern-web-guidance`, claro y oscuro, usuario sin capacitación con lector | ✅ entregada: veracidad 🔴, alcance 🔴, respeto 🔴, comprensión 🟠, sencillez 🟠, contraste 🟠; 10 arreglos priorizados | (informe en el chat del PM; correcciones repartidas) |
| **I** · integración | — | Pendientes de integración + defectos de la simulación + hallazgos de detalle y ajuste | 🔨 trabajando | — |
| **J** · pantallas supervisor, abrir folio, acta, reporte | 4–8 | Hallazgos de la auditoría en esas pantallas | 🔨 trabajando | — |
| **K** · informe final | 8 | Informe para Dirección General y Prevención ([estructura](FASE_ICR_ANEXO_REPORTE_FINAL_Y_CRITERIOS_DE_EDGAR_2026-12-02.md)): venta del periodo, categoría, comparativo, causas conocida/desconocida/administrativa, hallazgos con dueño y fecha, versión y firmas | 🔨 trabajando | — |
| **L** · ayuda por niveles | 4 | ICR.Z1.16 (decisión 22): en archivos nuevos y, cuando H entregue, enganchado a la cola, la captura y la pantalla | 🔨 trabajando | — |
| **M** · ubicaciones especiales | 2 | ICR.Z0.2 tipos de ubicación · ICR.Z1.7 su efecto (merma conocida, ajeno fuera del ajuste, tránsito aparte) | 🔨 trabajando | — |
| **N2** · presentaciones | 4 | ICR.Z0.3 factor verificado (el «Fijar a mano» lo guarda solo) · ICR.Z1.4 mixta y granel por peso | 🔨 trabajando | — |
| **O** · costo y familias | 0 | ICR.Z0.5 costo coherente (vista con «usable») · ICR.Z0.6 familias y categoría desde el ODS | 🔨 trabajando | — |
| **P** · etiquetas impresas | 2 | ICR.Z.P2 imprimir etiquetas Code 128 por nivel desde Ubicaciones (urgente: el conteo por nivel las exige) | 🔨 trabajando | — |
| **G** · indicadores y reporte final | 8 | ICR.Z.A3 · reporte final · rastro por producto | ✅ entregado · 34 pruebas (25 puras, 5 IT, 4 de cableado) · mutaciones en rojo · scripts idénticos contra prod | `d9745c9d6` (módulo, index y ruta en integración) · rastro bajado a 121–229 ms con resultado idéntico contra prod (`df00df125`) |

## 2. Contratos publicados (lo que un agente le da a otro)

| De | Para | Contrato |
|---|---|---|
| A | F | `POST counts/:id/rack/finish` body `{ aisle_id, vacio?: boolean }` → 200 `{ ok, cerrado:{aisle_id,pass,faltan_del_catalogo,vacio}, siguiente }` · 409 `RACK_VACIO_CON_CAPTURAS` (el rack sigue siendo suyo) · 400 si `vacio` no es booleano |
| A | C | `inventory_count_rack_state.closed_empty` (true vacío · false cierre normal · NULL no dicho), `closed_empty_by`, `closed_empty_at`; tablero `racks[].closed_empty` y `resumen.vacios` |
| B | todos | Folio `full`: `stock_source='erp_libro'`, `expected_qty` **puede ser negativo**, `cut_at`, `captain_user_id`; `GET counts/:id/cut-act`; arnés de pruebas `libro-del-corte.arnes-it.ts` (crea las vistas del corte en la base local por suite) |
| N | C | `GET :id/items` con `sin_equivalencia` y `sin_equivalencia_pendiente` (`?status=sin_equivalencia`) · `GET :id/progress` con `notes` · `resolve` exige `reason_code` en renglones sin equivalencia |
| H | C, D, G, L | `submitCount` acepta `bin_id` y `captured_at` (409 `NIVEL_FUERA_DEL_RACK`, `RACK_NO_ES_TUYO`) · «Terminé» acepta `niveles_vacios` (409 `NIVELES_SIN_DECLARAR`, `NIVEL_VACIO_CON_CAPTURAS`) · la cola publica `rack.niveles[]` · nivel cubierto = captura viva, o «lo cuenta otro» en ese nivel, o `inventory_count_level_state.empty` · `GET :id/rack/lo-cuenta-otro` · `GET :id/map`, `POST :id/map/apply`, `POST :id/map/remove` y `aplicarEncontrados(trx,countId,uid)` · `scan_log.client_captured_at` = hora del teléfono |
| F | C, D, todos | `POST counts/:id/count` con `capture_kind: 'add'|'replace'` (NULL = reemplaza, compatible con la pantalla vieja) y `undo_of: <scan_uuid>` (404 `CAPTURA_NO_ENCONTRADA` · 403 `DESHACER_AJENA`); respuesta con `capture_mode:'summed'`, `own_total`, `own_parts`; bitácora con `capture_kind` y `undoes_scan_uuid`. **La captura viva es un PLIEGUE** (add suma, replace/NULL reemplaza, undo saca): toda definición de «viva» debe usarlo |
| D | C, E, G | `commercial.inventory_variance_causes` (19 causas) con `accion` (`capturar_documento` y `no_ajusta_recuento` dejan `adjustment_qty`=0) · en cada renglón reconciliado: `variance`, **`adjustment_qty` (la ÚNICA fuente del ajuste)**, `adjustment_action`, costo congelado · rutas `POST :id/approve-adjustment`, `POST :id/items/:itemId/counter-adjust`, `POST :id/counter-adjustments/:caId/approve`, `GET :id/cause-suggestions` · bloqueos `sin_acta_de_cobertura`, `sin_causa` · códigos `CAUSA_OBLIGATORIA`, `CAUSA_NO_VALE_EN_TOTAL`, `APROBACION_REQUERIDA`, `APROBACION_NO_CORRESPONDE`, `RENGLON_YA_EXPORTADO`, `MIGRACION_PENDIENTE`, `SOBRANTE_LO_CONFIRMA_OTRA_PERSONA` · el cierre del total **no escribe existencia** |
| C | D, G, pantalla | `commercial.inventory_count_coverage_acts` (un acta por vuelta; `actaDeCoberturaFirmada(trx,countId,vuelta)` → boolean|null) · `GET :id/gate` (condiciones, listas `pasan_a_cero`/`falto_en_una_ubicacion`/`negativo_sin_contar` con `donde_buscar` y `no_debe_recontar`, sin cantidades) · `POST :id/gate/sign` (409 `COMPUERTA_NO_VERDE`) · `POST :id/gate/recounts` (409 `RECONTADOR_YA_LO_CONTO`) · `POST :id/gate/out-of-route` · `GET/POST :id/gate/sample` · `GET :id/gate/rack/:aisleId` · `GET/POST :id/supervisor-zones` · `advancePass` full→revisión sin acta: 409 `ACTA_DE_COBERTURA_SIN_FIRMAR` aunque se fuerce |
| G | C, pantalla | `GET counts/:id/indicators?horas=N` → `IndicadoresDelInventario` (cada indicador `{medido:true,valor,universo}` o `{medido:false,motivo,universo,parcial}`; `reporte` con diferencias por producto y «qué se hace» desde `CAUSAS_DE_DIFERENCIA.accion` de D) · `GET counts/:id/items/:itemId/trail` → `RastroDelRenglon` (vueltas con clase add/replace/undo, recuentos, fijado a mano, documentos Kepler antes/después/tránsito, venta desde el último conteo, qué se hace) · los documentos y el acuse los lee de E, no los recalcula |
| E | G, D | `GET counts/:id/ajuste-kepler` (neto y bruto sin IVA, lotes, `se_resuelve_capturando`, `terminado`/`falta`) · `POST …/generar`, `…/lotes/:id/exportar`, `…/acuse` (tercero; 403 `ACUSE_NO_TERCERO`), `…/contraajuste` · constante `ACCION_CAUSA_CAPTURAR_DOCUMENTO` = `capturar_documento` · resumen con `fuente_del_ajuste` (`adjustment_qty`|`calculo`) y `control_difiere`; 409 `AJUSTE_CONTROL_DIFIERE` |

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
| 18 | H, I, J | **Criterio de Edgar para toda pantalla:** usuario sin capacitación; contador en teléfono/tableta con lector; guía el siguiente paso; vocabulario del piso; skills `diseno` + `modern-web-guidance` + `auditoria-diseno`; validar claro y oscuro |
| 19 | H | Simulación: caja con factor 1 por omisión = sin equivalencia (nunca 1); el producto que el contador ya contó en la vuelta 1 no lo atora: «déjalo, lo cuenta otra persona» y va a la lista del supervisor; hora del teléfono en la bitácora |
| 20 | I | Simulación: el reporte lee `adjustment_qty`; cada acta evalúa su vuelta; el supervisor puede cambiar la causa de un pasado a cero; `dentro_tolerancia` automático |
| 21 | H, I, J | Auditoría: doble captura como ventana bloqueante; el detalle del folio no muestra cantidades ni teórico mientras se cuenta; una lectura fallida nunca se pinta como 0; una sola cobertura (ubicaciones cerradas); abrir un total en 3 controles con capitán obligatorio y umbral 5 % por defecto |
| 23 | todos | **Edgar: «nada queda pendiente»**: se construye ya todo el plan, incluido lo que se iba a cubrir con procedimiento (M, N2, O, P) y la ayuda por niveles (L, enganchada al entregar H) |
| 22 | L | **Pregunta de Edgar: ¿qué pasa cuando hay gente libre y sólo quedan anaqueles tomados?** Hoy el servidor sabe «unirse» al rack entero, pero la pantalla no lo ofrece: la persona ve «No quedan racks libres» y se queda parada. Decisión: **ayuda automática por niveles** (K5). Cuando no hay anaquel libre de ninguna vuelta, la cola le asigna sola la **mitad superior de los niveles pendientes** del anaquel con más niveles por contar (mínimo 2 pendientes), sin elegir: «Ayuda en **TC06**: niveles **4 y 5** (Laura cuenta del 1 al 3)». A la dueña se le anuncia con ventana: «Te ayuda **Pedro** con los niveles 4 y 5». Cada nivel tiene un solo dueño: si uno escanea el nivel del otro, «Ese nivel lo cuenta Pedro». El anaquel se cierra cuando todos sus niveles están cerrados; la segregación del segundo conteo vale para los dos. Si no queda ningún anaquel con 2+ niveles pendientes: la persona pasa a **recontador** (hojas de la compuerta) y, si no hay recuento, el supervisor la manda a descanso. Lo construye un agente L **cuando H entregue** (son sus archivos) |
| 15 | D | El cuadre a cero aplica a **todo folio `full`**, no sólo `full`+`trimestral`: depender de elegir el ritmo en un diálogo es el error humano que se evita |
| 16 | E | El exportador lee `adjustment_qty` de D (una sola fuente); su cálculo propio queda como control y, si difiere, no genera el lote |
| 17 | C | `getProgress` pasa el acta a `bloqueosParaReconciliar`; la pantalla muestra `sin_acta_de_cobertura`, `sin_causa` y la segunda firma |
| 13 | C, D | Llevar el pliegue add/undo a la «viva» de la compuerta (C) y a `SIN_EQUIVALENCIA` (D); hoy usan la última fila y un undo da falso «sin equivalencia» |
| 14 | D | **Un dueño por momento:** antes de exportar, la corrección es el contraajuste por renglón de D; después de exportar un lote, sólo el contraajuste de lote de E. El catálogo de causas lleva `accion`, con `capturar_documento` de E |

## 4. Migraciones nuevas, en el orden en que se aplican en prod

> ⛔ Una por una con `apply-one-migration-prod.js`, **antes** del despliegue del código que las usa, **en orden de marca de tiempo**: 000315 (A) → 000427 (C) → 000453 (B) → 000601 (E) → 000639 (F) → 000700 (D) → las de H. La tabla de abajo es el orden en que se entregaron.

| # | Migración | De | Sin ella |
|---|---|---|---|
| 1 | `20261202000315_icr_z1_2_rack_cerrado_vacio` | A | cada «Terminé» da 500 |
| 2 | `20261202000453_icr_z0_corte_y_capitan_del_folio_total` | B | abrir un folio total y el acta de corte dan 500 |
| 3 | `20261202000601_icr_z7_lotes_de_ajuste_a_kepler` | E | generar/exportar el ajuste da 500 (el resto del folio funciona) |
| 4 | `20261202000639_icr_z1_14_la_captura_suma_y_se_deshace` | F | **cada captura da 500** |
| 6 | `20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta` | C | la compuerta, el acta y las zonas dan 500 / `COMPUERTA_SIN_MIGRACION`; D toma el acta como NO firmada (no cierra) |
| 7 | `20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa` | H | **cada captura, «dame el siguiente» y «Terminé» dan 500** |
| 5 | `20261202000700_icr_z1_causas_aprobacion_y_contraajuste` | D | reconciliar, causas y contraajuste dan 500 / `MIGRACION_PENDIENTE` |
| … | *(las de C, D, G al entregar)* | | |

## 5. Commits

| Commit | Qué | Agente |
|---|---|---|
| `fb6e4e22c` | Hoja de respuestas de la simulación (escrita por el PM antes de correrla) | PM |
| `7cab8b8ed` | La cola reparte todo el mapa; rack cerrado vacío | A |
| `c76954b01` | Corte, capitán y acta de corte (piezas propias) | B |
| `144d7ad5b` | Ajuste a Kepler contra la foto: lotes, acuse, contraajuste, escritor apagado | E |
| `d9745c9d6` | Indicadores, reporte final y rastro por producto | G |
| `4dba2d75f` | La captura lleva el nivel; el conteo completa el mapa; «lo cuenta otro»; caja con factor ≤ 1 sin equivalencia | H |
| `33a7febd2` | La compuerta en el sistema, acta de cobertura, muestras, zonas, panel del supervisor | C |
| `95241a188` | El cuadre a cero aplica a todo folio total | D |
| `3116b6dfb` | La exportación toma `adjustment_qty` del cierre; su cálculo queda de control | E |
| `df00df125` | El rastro: tránsito filtrado antes de la vista (0.9–1.0 s → 121–229 ms) | G |
| `1653f4f08` | Regla del cuadre a cero, catálogo de causas con acción, segunda firma, contraajuste por renglón | D |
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
- **El ajuste de E nunca corrió contra un folio cerrado por el `reconcile` real de D** (la prueba arma las columnas a mano): lo cubre la simulación.
- **Para la integración (de C):** `computeDiscrepancies` (D) pasa un folio de `counting` a `review` sin acta: en `full` debe exigirla igual que `advancePass` · el botón de avanzar sigue visible aunque el servidor lo bloquee: ocultarlo con su motivo · probar que el supervisor libera el anaquel de otro · el filtro por zona se hace en el cliente (el tablero de A no filtra) · la firma no pide contraseña otra vez (deuda) · 8 violaciones `any`/tipo de retorno en las rutas nuevas de D · **las mutaciones de C reescribieron `inventory-count.service.ts` ~20 s cada una**: verificado después que siguen los cambios de B, D, F, N y H.
- **Monto de la segunda firma: decisión de Edgar pendiente** (`platform.business_definitions`, `inventario.icr.umbral_aprobacion_ajuste`). Mientras tanto todo ajuste con valor, o sin costo, pide segunda firma.
- **Custodio ≠ aprobador no implementado**: no hay dato de quién es el encargado de cada sucursal.
- **`inventory-count.ubicacion-del-catalogo.spec.ts` en rojo** por el texto nuevo de la siembra de `openCount` (B): se arregla en la integración.
- **`book_at_count` en folios no congelados** se lee de `commercial.stock` (muerta): pendiente de dueño.
