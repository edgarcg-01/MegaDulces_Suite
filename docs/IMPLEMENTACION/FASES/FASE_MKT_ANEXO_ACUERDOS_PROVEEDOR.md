# Fase G · frente G1 — Anexo: promociones con proveedor, del pacto al cumplimiento (`[MKT.32]`–`[MKT.44]`)

> **Qué es:** el detalle del frente **G1 · Alta de promoción** del plan maestro
> [`FASE_G_GROWTH_CAMPANAS.md`](FASE_G_GROWTH_CAMPANAS.md) (issue #96 del PM). Continúa la fase MKT
> ([`FASE_MKT_RANKING_PROMOCIONES.md`](FASE_MKT_RANKING_PROMOCIONES.md)), aprobada por el PM como continuación el 2026-11-20. Termina `[MKT.1]` (tablas y endpoints que existen
> en prod desde el 2026-10-01 y nadie usa) y lo conecta con el Ranking que ya está en prod (`[MKT.28]`–`[MKT.31]`, #560).
> **Método:** [`METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md) — capas C0 → C3, una capa no sube hasta que la de abajo está verificada.
> **Hereda:** ADR-056 (lo no medido se declara) · ADR-059 (la cifra se arbitra) · regla principal (cero importers: el pacto es dato propio, lo vendido sale de Kepler).

```
OBJETIVO: que cada promoción pactada con un proveedor quede en la Suite con su evidencia, y no se cierre
          hasta que el proveedor cumpla lo que prometió (nota de crédito, producto sin cargo, pago…).
MÉTRICA:  promociones con expediente en la Suite — HOY: 0 (prod, 2026-11-20) → META: toda promoción nueva
          con evidencia y folio · fecha: [la fija el PM]
          2ª: promociones terminadas «esperando al proveedor», con días — HOY: NO MEDIDO (no existe registro)
CAPA TOPE: C3
ÁREA:      Comercial / Mercadotecnia
DUEÑO:     Francisco desde el 2026-12-18 (David dejó el proyecto); antes, el dev de MKT
ESTADO:    ✅ en prod desde el 2026-12-04 (#697), sin uso: 0 acuerdos el 2026-12-18 · lo que falta va a PAM
```

**Estado medido en prod el 2026-12-18** (sólo lectura, verificada por `system_identifier`; prod sirve `798ffc967`, que
contiene el #697):

| Qué | Estado |
|---|---|
| `[MKT.32]`, `[MKT.35]`, `[MKT.37]`, `[MKT.38]`, `[MKT.40]`–`[MKT.42]`, `[MKT.55]` y `[MKT.68]` | ✅ en prod con #697 (2026-12-04). La migración de `[MKT.32]` se aplicó ese día |
| Uso | **0 filas** en las cuatro tablas de acuerdos: nadie ha levantado un acuerdo |
| `[MKT.33]`, `[MKT.34]`, `[MKT.36]`, `[MKT.39]`, `[MKT.43]` y `[MKT.44]` | ⬜ nunca se hicieron. Los toma la fase [PAM](FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md): lo vendido por acuerdo en R2 y el PDF para el proveedor en R4 |
| `[MKT.43]` | La decisión D29 de PAM (2026-12-17) cambia lo que dice su fila en C3: el importe cobrado va **a la vista** en el estado de inversión, para que cuadre con las notas de crédito del proveedor |
| La llave | `MKT_AGREEMENTS_GESTIONAR` y `_VER` repartidas a `jefe_marketing` y `marketing` (`[PAM.0.1]`) |

**Cómo se midió el HOY** (2026-11-20, sólo lectura, `pg-prod` verificada por `system_identifier`, transacción `READ ONLY`):
`commercial.promo_agreements` / `_codes` / `_channels` / `_files` = **0 filas** · migraciones de `[MKT.1]` aplicadas el
2026-10-01 · `analytics.ui_usage` 30 días: `GET /promo-agreements` **1** llamada (superadmin), el Ranking **105**
(Mercadotecnia sí entra a MKT, pero no a Acuerdos).

---

## 1. Qué problema resuelve

Mercadotecnia negocia promociones con los proveedores en papel (formato **MKTN001**). El proveedor manda su
aprobación por correo, WhatsApp o PDF y **promete algo a cambio**: una nota de crédito por lo regalado,
cajas sin cargo, promocionales o un pago. Hoy:

| Hecho | Medido / fuente |
|---|---|
| Lo pactado vive en papel; la Suite tiene 0 acuerdos | prod, 2026-11-20 |
| Nadie sigue si el proveedor **cumplió**: no hay registro de lo que se le debe a Mega Dulces | NO MEDIDO — es justo lo que falta |
| `[MKT.1]` construyó tablas, endpoints y permisos, pero **ninguna pantalla crea, autoriza ni cierra** | `mkt-acuerdos.component.ts` sólo lista; `crear`, `autorizar`, `cambiarEstado` no tienen consumidor |
| Cerrar un acuerdo **no pide ninguna evidencia** | `promo-agreements.service.ts:478` |
| La evidencia se sube **tecleando un enlace**, no un archivo | `subirEvidencia`, `promo-agreements.service.ts:506` |
| El folio sale del **mismo contador que los pedidos** (cada acuerdo se come un número de pedido) | `promo-agreements.service.ts:608` y `commercial-orders.service.ts:3665` |
| Un canal se modela como **almacén**: Mayoreo, Ruta diaria y Ruta vecinal no caben | `commercial.warehouses` en prod = sucursales 00–08 |
| Las tiendas consultan los acuerdos de su sucursal y les sale vacío | `ui_usage`: 33 llamadas a `/promo-agreements/sucursal/:code` en 17 días |

**Qué cambia para Mercadotecnia:** abre la Suite y ve sus promociones **activas con lo que llevan vendido**;
da de alta una promoción empezando por la evidencia del proveedor; ve qué proveedores **le deben** y desde
cuándo; y exporta un **PDF para el proveedor** con lo vendido, para cobrar la nota de crédito.

---

## 2. Cómo cambió el pedido (sesión de diseño, 2026-11-19/20)

| # | Lo que se pidió | Efecto en el plan |
|---|---|---|
| 1 | «Un expediente con lo que manda el proveedor, como evidencia» | `promo_agreement_files` con tipo *negociación*; se sube un archivo, no un enlace |
| 2 | «Un ciclo: cuando el proveedor cumpla, se adjunta la evidencia y se cierra» | Estado «esperando al proveedor» + regla: **no se cierra sin prueba de cumplimiento** |
| 3 | «Con el mensaje del proveedor basta como aprobación» (jefe de MKT) | **No se autoriza sin evidencia del proveedor**; la firma en papel deja de ser requisito |
| 4 | «El folio empieza de nuevo» | Folio `MKT-0001` con **contador propio**, continuo |
| 5 | «MDTask se olvida, todo queda en este módulo» | Las promociones salen de la fase MDT (cambia su D9b) |
| 6 | «La evidencia al principio de la alta» | La alta abre con la evidencia (paso 1) |
| 7 | «Al principio, las activas y lo que llevan vendido» | «Lo vendido» **entra a la v1** (antes era una entrega posterior) |
| 8 | «Los códigos los buscan libres en Kepler» | La alta **no** pide el código; se anota en el expediente. ⭐ Los códigos **se reutilizan**: se ligan siempre con la vigencia |
| 9 | «Exportar el PDF para el proveedor» + «historial por proveedor y producto» + «buscador» | `[MKT.43]`, `[MKT.44]` |

---

## 3. Qué NO incluye

- **Crear el código de promoción en Kepler:** se sigue haciendo en Kepler, como hoy. La Suite sólo anota cuál se usó. La Suite **no escribe en Kepler**.
- **Detectar sola la nota de crédito del proveedor.** Existe `analytics.v_supplier_credits` (`[PGP.17]`), pero ligar NC ↔ promoción por proveedor + monto + fecha ya falló en otro módulo (RE.62: 36 de 42 tomaban la nota equivocada). En la v1 una persona adjunta la prueba; Kepler podrá **sugerir** después.
- Migrar los folios en papel ni lo capturado en MDTask: el historial empieza en `MKT-0001`.
- Firma electrónica; la mecánica estructurada por renglón (sigue como texto, una línea por mecánica); incentivos y «pesos por caja» (van aparte en la fase MKT).
- Cambiar la evidencia de ejecución por plaza (fotos de la exhibición) que `[MKT.1]` ya tiene: se conserva.
- CORS, credenciales, variables de entorno: nada.

---

## 4. Decisiones

| # | Decisión | Opciones | Resolución |
|---|---|---|---|
| D1 | Folio | a) seguir el número del papel · b) `MKT-0001` con contador propio | ✅ **b**, continuo, sin reinicio anual (dev de MKT, 2026-11-20). El prefijo evita confundirlo con los folios en papel |
| D2 | Qué es un canal | a) almacén (hoy) · b) canal de venta + sucursal | ✅ **b**: las mismas 4 palabras del Ranking (`mostrador`, `preventa`, `ruta`, `mayoreo`). Ruta vecinal = `preventa`, Ruta diaria = `ruta` |
| D3 | Qué archivos se aceptan | a) PDF e imagen · b) casi todo | ✅ **b**, pero **nunca** ejecutables, HTML, SVG ni scripts (riesgo de ejecutar código al abrirlos); 15 MB por archivo. Lista propia del módulo: la de `platform-core` es compartida y no se amplía |
| D4 | Cupo de fases | continuación de MKT · esperar | ✅ **continuación de MKT** (PM, 2026-11-20) |
| D5 | Cuándo se anota el código de Kepler | en la alta · en el expediente | ✅ **en el expediente**, en cualquier momento antes de cerrar (pedido 8) |
| D6 | De dónde sale la lista de códigos | a) `mkt_ranking_promos` · b) los de Kepler que lee el Ranking (`catalog.products.is_promo`) | ✅ **b**: `mkt_ranking_promos` tiene 0 filas en prod; el Ranking ya lee de Kepler |
| D7 | Desglose LP/CAN/MOR de Mayoreo y Ruta diaria | — | LP = La Piedad Abastos · CAN = Canindo · **MOR = ⬜ ¿Morelia Madero, Morelia Abastos o las dos?** (pregunta a Mercadotecnia) |
| D8 | «Vendido» en qué unidad | paquetes (veces que se aplicó el código, como el Ranking) · piezas · cajas | ⬜ **pregunta a Mercadotecnia**; la maqueta usa paquetes |
| D9 | «Piezas regaladas» del reporte para la NC | calcular desde la mecánica · capturar | ⬜ **pregunta a Mercadotecnia**: Kepler no liga el código con el producto regalado y la mecánica es texto. Mientras, el PDF dice «por definir», nunca 0 |
| D10 | ¿Los códigos se reutilizan? | — | ⬜ confirmar con Mercadotecnia. El diseño ya lo supone (código + vigencia) |
| D11 | Dinero de preventa/ruta/mayoreo | mostrar marcado «sin contrastar» · contrastarlo antes | Recomiendo **contrastarlo en `[MKT.34]`** contra Kepler; hasta entonces se muestra con «*» y su explicación (ADR-056) |
| D12 | `/mkt/resultado` (`[MKT.6]`) y `v_promo_agreement_sellout` | conservar · absorber en el expediente | Recomiendo **absorber**: dos lugares que miden «lo vendido» del mismo acuerdo terminan diciendo cosas distintas (ADR-056). Decide el PM |
| D13 | Cerrar sin la prueba porque el proveedor no cumplió | a) es «cancelada» · b) desenlace propio **«no cumplió»**, con motivo obligatorio | ⬜ **Propuesta, sólo en local** hasta que el PM la vea. Recomiendo **b**: si todo cae en «cancelada», el historial del proveedor no dice quién quedó a deber, que es justo lo que se usa en la siguiente negociación. Cancelar queda para la que se cae **antes** de empezar |

### Antes de codear — estándar del issue #95 (5 preguntas + capa)

Rebanada que se construye primero, **en local**: `[MKT.32]` (C0) → `[MKT.35]` (C1) → `[MKT.37]`, `[MKT.38]` (C2). Las pantallas (C3) esperan a que esas tres capas estén verificadas.

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | ¿Qué debe ver el usuario al entrar, y en qué orden? | El jefe de MKT: primero las promociones **activas con lo que llevan vendido**; luego cuántas esperan al proveedor. Dentro del expediente, primero lo que falta para cerrarla |
| 2 | ¿Qué NO debe ver? | Notas internas, quién autorizó e importes **nunca** salen en el PDF del proveedor; en la bandeja, nada de texto de relleno en las cifras |
| 3 | ¿Qué accesibilidad necesita la información? | La aprobación del proveedor y la prueba de cumplimiento se **ven** desde el expediente (visor que ya existe) y se ubican por folio `MKT-NNNN`; el historial se busca por proveedor, producto, folio o código |
| 4 | ¿Está ligada a otro proceso? | Kepler (los códigos de promoción, ligados por **código + vigencia**), el Ranking (lo vendido sale del mismo cálculo) y Compras/CxP (la nota de crédito del proveedor) |
| 5 | ¿Este proceso la debe ver? | Sí: Mercadotecnia la levanta y la cierra (`MKT_AGREEMENTS_GESTIONAR`); las plazas sólo ven y suben la evidencia de su canal (`MKT_AGREEMENT_EVIDENCE_SUBIR`) |

**Capa de cada item:** `[MKT.32]` C0 · `[MKT.35]` C1 · `[MKT.37]` C2 · `[MKT.38]` C2. **OK del par: ⬜ pendiente** (se pide antes de pasar de C0).

---

## 5. Las capas

Cada capa se trabaja con su skill y se verifica antes de subir (`diseno`, `auditoria-diseno` y `entrega` son del repo; `criterio`, `capa-*`, `cierre-por-capas`, `bitacora-de-fase` y `sin-inventar` son la disciplina local del dev). **Ningún item de C3 empieza hasta que C0–C2 estén verificados.**

| Capa | Skill de apoyo | Qué la verifica |
|---|---|---|
| Antes de cada item | `criterio` (ficha: capas, fuente, impacto, reglas, plan, verificación) | La ficha escrita antes de la primera línea |
| C0 · Dato | `capa-datos` + `sin-inventar` | Cifra arbitrada contra un testigo del mismo ERP y grano |
| C1 · Dominio | `capa-dominio` | Prueba unitaria que puede fallar |
| C2 · API | `capa-api` | Prueba contra base real con el payload de la pantalla (CI `pruebas-db`) |
| C3 · Interfaz | `capa-interfaz` + `diseno` + `auditoria-diseno` §9 | `check:pantalla` antes y después, sin fallas nuevas |
| C4 · Plataforma | `capa-plataforma` + `entrega` | Migración aplicada una por una; `/api/health` con el commit |
| Al cerrar | `cierre-por-capas` + `bitacora-de-fase` | Reporte VERIFICADO / NO MEDIDO / PENDIENTE; tracker y log al día |

### C0 · Dato

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| MKT.32 | **El acuerdo guarda canal + sucursal, su propio folio, el proveedor del catálogo y la prueba de cumplimiento** — migración generada (`node scripts/nueva-migracion.js`), idempotente: secuencia propia del folio; `promo_agreement_channels` con `canal` (CHECK de las 4 palabras) y `warehouse_id` opcional, nueva llave única canal + sucursal; `supplier_id` con FK a `catalog.suppliers`; tipo de archivo `cumplimiento`; `promo_agreement_codes` con su vigencia | ✅ en prod con #697: migración aplicada el 2026-12-04 (medido el 2026-12-18). En local desde el 2026-11-21: migración escrita y aplicada en la base local; revisada contra el esquema de prod en sólo lectura (0 filas en las 4 tablas, Postgres 18, sólo depende `v_promo_agreement_sellout` y no pierde columnas); idempotente, `down` devuelve el esquema de antes; 14 pruebas negativas de los candados nuevos dan lo esperado. **El folio propio va en C1**, sin tabla nueva | Prueba de migración en el CI. Regla 14: recorrer **todos** los caminos que insertan (`promo-agreements.service.ts`, 2 semillas, 2 pruebas de base). Prod tiene 0 filas: sin conversión de datos |
| MKT.33 | **Lo vendido de una promoción, de su primer día a hoy, por canal y sucursal** — lectura de `analytics.v_kepler_sales_lines` por **código + vigencia** (los códigos se reutilizan), sin copiar nada | ⬜ | **Dos implementaciones:** para una semana completa debe cuadrar con el Ranking de esa semana · placebo: un código fuera de su vigencia da 0 renglones de este acuerdo · tiempo medido con la promoción más larga (NO MEDIDO hoy; la semana del Ranking tarda ~2.6 s) |
| MKT.34 | **El dinero de preventa, ruta y mayoreo queda contrastado** — `DINERO_CONTRASTADO` pasa a `true` sólo canal por canal, después del arbitraje | ⬜ | Contra el importe de Kepler (`kdm1.c16`) del mismo documento; si no cuadra, se queda en `false` y se dice |

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| MKT.35 | **El ciclo de la promoción es una regla pura**: borrador → autorizada → activa / esperando al proveedor (**derivadas de la vigencia**, sin botón) → cerrada · cancelada con motivo. **No se autoriza sin evidencia del proveedor; no se cierra sin prueba de cumplimiento** | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: `promo-agreements.ciclo.ts` + 32 unitarias, prueba negativa roja verificada | Unitarias con los cinco caminos (feliz, sin evidencia, vigencia «hasta agotar», cancelada, cerrada que intenta reabrirse) |
| MKT.36 | **Lo vendido por promoción reutiliza la lógica del Ranking** (`mkt-venta.logic.ts`) con un rango de fechas en vez de una semana — un solo cálculo para Ranking y expediente (ADR-056) | ⬜ | Unitarias + la misma semana da la misma cifra por los dos caminos |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| MKT.37 | **Alta, autorización y cierre aplican el ciclo**: crear/editar borrador, autorizar (**409** sin evidencia), cerrar (**409** sin cumplimiento), agregar código de Kepler con su vigencia. Permisos existentes, ya repartidos: `MKT_AGREEMENTS_GESTIONAR` / `_VER` | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: servicio contra Postgres real, 18 casos (`promo-agreements.it.spec.ts`); capa HTTP NO MEDIDA | sí | ⛔ Obligatoria, con el payload de la pantalla: alta → archivo → autorizar → cerrar; y los dos 409 |
| MKT.38 | **Se sube el archivo, no un enlace** — multipart (un archivo por envío, 15 MB) con `ObjectStorageService`; lista blanca de tipos (D3) validada por contenido; se sirve con URL firmada. No se toca el límite global del cuerpo JSON en `main.ts` | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: `promo-agreements.archivo.ts` + 10 unitarias; `.exe` como `.pdf` rechazado; bucket simulado en la prueba | sí | ⛔ Obligatoria: un PDF entra; un `.exe` renombrado a `.pdf` **se rechaza** (prueba negativa) |
| MKT.39 | **Historial por proveedor y por producto, con buscador** — usa `applySmartSearch` (`libs/platform-core/src/lib/search/smart-search.ts`), no un buscador nuevo | ⬜ | no | Contra base real con datos de prueba ficticios |

### C3 · Interfaz

⛔ Antes del primer item: sección «Observaciones de diseño UI — revisión del plan» al final de este doc (`auditoria-diseno` §9). Sus 🔴 se vuelven items aquí. Maqueta validada con el usuario: <https://claude.ai/artifact/67jLkUDTPbN3bXKjzewMQD> (privada: el dev la comparte con el PM).

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| MKT.40 | **La bandeja abre en las promociones activas con lo que llevan vendido** — pestañas Activas · Esperando al proveedor · Borradores · Cerradas; cifras sin texto de relleno; el dinero sin contrastar marcado con «*» y su ayuda | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: pestañas por etapa con su cuenta, «esperando» con días (la más vieja arriba), resumen de lo urgente; **«lo vendido» NO** (falta `[MKT.33]`): se dice y se manda al Ranking | antes 2 fallas en deuda (§2, §9) + 3 avisos → después **0 fallas, 0 avisos** |
| MKT.41 | **La alta empieza por la evidencia del proveedor** — 5 pasos: evidencia · proveedor y vigencia · mecánica · qué prometió · canales. «Autorizar» deshabilitado hasta tener evidencia | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: `/mkt/acuerdos/nueva` (`?borrador=` continúa); evidencia primero, buscador de proveedores propio (`GET …/proveedores`, `applySmartSearch`), canales por las 4 palabras del Ranking; guarda el borrador antes de subir (si una subida falla, no se duplica) | pantalla nueva → **0 fallas** (10 reglas) |
| MKT.42 | **El expediente lleva el ciclo hasta cerrar con la prueba** — pasos del ciclo, lo pactado, lo vendido por canal, archivos con el visor que ya existe (`app-doc-viewer`), historial de movimientos, «agregar código» | ✅ en prod con #697 (2026-12-04), sin uso al 2026-12-18. En local desde el 2026-11-23: `/mkt/acuerdos/:id`; lo que falta para avanzar primero, pasos del ciclo, archivos con `app-doc-viewer` (URL firmada), códigos con su vigencia y aviso de cruce, cerrar / «no cumplió» / cancelar con motivo, historia armada con lo que ya se guarda. **Lo vendido y el PDF NO** (`[MKT.33]`, `[MKT.43]`) | pantalla nueva → **0 fallas** (10 reglas) |
| MKT.43 | **PDF para el proveedor** desde el expediente y el historial — reutiliza `compras-pdf-comun.ts` como lo hace `mkt-venta-pdf.ts`. El importe cobrado va **apagado** por defecto (dato interno); **nunca** salen notas internas, quién autorizó, adjuntos ni otros proveedores | ⬜ | medir antes |
| MKT.44 | **Historial de promociones con buscador** — por promoción y por producto; filtros proveedor, periodo, canal | ⬜ | medir antes |

La entrada ya existe en el menú: «Promociones MKT» › pestaña «Acuerdos». Carga < 500 ms o se declara.

### C4 · Plataforma

| Paso | Cómo |
|---|---|
| Migración `[MKT.32]` en prod | ✅ Aplicada el 2026-12-04 (ledger de prod, medido el 2026-12-18) |
| Despliegue | Carril de la skill `entrega`; testigo único: `/api/health` con el commit |
| Almacenamiento de archivos | Ya funciona en prod (Mesa de Servicio guarda archivos; último el 2026-11-19). Sin cambios de configuración |

---

## 6. Entregas (PRs)

| Orden | PR | Contiene | Por qué en este orden |
|---|---|---|---|
| 1 | C0–C2 | `[MKT.32]`–`[MKT.39]` | La pantalla no se construye sobre un dato sin árbitro (método §1) |
| 2 | C3 | `[MKT.40]`–`[MKT.44]` | Sólo con C0–C2 verificados y la revisión de diseño hecha |

---

## 7. Riesgos y bloqueos

| Bloqueo / riesgo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| D7 · MOR | Jefe de Mercadotecnia | Hay dos sucursales en Morelia | Su respuesta; no bloquea C0 |
| D8 · unidad de «vendido» | Jefe de Mercadotecnia | Paquetes ≠ piezas ≠ cajas | Su respuesta antes de `[MKT.40]` |
| D9 · piezas regaladas | Jefe de Mercadotecnia | Kepler no liga código ↔ producto regalado | Cómo lo calcula hoy; hasta entonces «por definir», nunca 0 |
| D10 · reutilización de códigos | Jefe de Mercadotecnia | Si no se reutilizan, el diseño sigue sirviendo; si sí, la vigencia es obligatoria | Confirmación |
| D12 · `/mkt/resultado` | PM | Dos medidas del mismo hecho | Decisión antes de `[MKT.42]` |
| Tiempo de «lo vendido» en promociones largas | Francisco | NO MEDIDO | Medirlo en `[MKT.33]`; si pasa de 500 ms, se carga aparte y no frena la bandeja |
| Archivos con cambios de otra sesión (`main.ts`) | — | Árbol compartido | ✅ Cerrado: entró con #697 por multipart, sin tocar `main.ts` |

---

## 8. Definición de Terminado

- [ ] 1. Métrica remedida en prod: promociones con expediente (antes 0) y «esperando al proveedor» con días
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. `[MKT.37]` y `[MKT.38]` ejercidos contra base real con el payload de la pantalla
- [ ] 4. Las reglas nuevas rotas a propósito una vez: autorizar sin evidencia → 409 · cerrar sin prueba → 409 · `.exe` disfrazado → rechazado
- [ ] 5. Sin primitivos nuevos fuera de `libs/`: buscador, PDF, almacenamiento y visor son los que ya existen
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y la fila de MKT en el roadmap de `CLAUDE.md` al día
- [ ] 7. En prod, confirmado con `/api/health`

---

## 9. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-20 | Investigación en tres frentes (canales, cumplimiento del proveedor, expediente/folio); lectura de prod en sólo lectura; maqueta de 5 pantallas validada con el usuario; el PM aprueba abrirla como continuación de MKT | dev de MKT + Claude |
| 2026-11-21 | `[MKT.32]` 🔨 en local: migración `20261121090019_mkt32_promo_agreements_ciclo_proveedor.js`. Revisada contra prod (sólo lectura): no hay filas que convertir y la única vista dependiente no se rompe. **Hallazgo:** la base local se armó con un borrador viejo de `[MKT.1]` (columnas `canal_tipo`, `salida_count`, `exhibicion_count`, tabla `promo_agreement_sequences`) que no existe en el repo ni en prod; se le quitaron sus 2 CHECK propios para que la prueba local se parezca a prod. «No cumplió» (D13) entra sólo en local, como propuesta. Sin commit ni push | dev de MKT + Claude |
| 2026-11-23 | `[MKT.35]` C1 y `[MKT.37]`/`[MKT.38]` C2 en local, sin commit. Regla pura del ciclo (`etapaDe` deriva por iniciar/activa/esperando de la vigencia; autorizar exige aprobación del proveedor; cerrar exige prueba de cumplimiento; «no cumplió» sólo si ya empezó; cancelar sólo si no ha empezado; el borrador se descarta, no se cancela) y folio `MKT-NNNN` con candado propio, sin usar el contador de pedidos. Endpoints nuevos: editar/descartar borrador, cerrar, no-cumplio, cancelar, códigos (409 con cruces), archivos (multipart, lista blanca por contenido) y URL firmada. **Defecto corregido de `[MKT.1]`:** `soloFecha` convertía un `date` de pg (llega como `Date`) en «Mon Oct 05». La prueba de integración construye el esquema del REPO dentro de una transacción revertida, porque la base local está desviada (le falta `cajas_can`). NO MEDIDO: capa HTTP (multer, guard, arranque); el PDF por HTTP real; candado de folio con dos autorizaciones simultáneas | dev de MKT + Claude |
| 2026-11-23 (2) | C3 en local, sin commit, **por decisión del dev** («hazlo tú») con la capa HTTP de C2 todavía NO MEDIDA (la API local estaba apagada y la sesión no la levanta). `[MKT.40]` bandeja, `[MKT.41]` alta y `[MKT.42]` expediente; `[MKT.43]` y `[MKT.44]` no se empezaron. **Hallazgo:** la pantalla de `[MKT.1]` en `main` leía el expediente como `d.cabecera[...]` y el servidor lo manda plano: abrir una fila tronaba (también en prod); el expediente nuevo lo reemplaza. C2 suma `GET …/proveedores` (los buscadores existentes piden permisos de Productos o Compras). Pruebas: 92 del módulo (servidor, con base local) + 17 de la pantalla + la de la bandeja adaptada (`perms.has`) y `landing-guards`; regla de la pantalla rota a propósito → rojo. NO MEDIDO: nada se vio en un navegador; capa HTTP; D8 (unidad de lo vendido) y D12 siguen abiertas | dev de MKT + Claude |
| 2026-11-24 | `[MKT.41]`/`[MKT.42]` **la alta sigue el formato MKTN001** (lo señaló el dev al compararla con un formato en papel). Faltaban, aunque el servidor ya los guardaba desde `[MKT.1]`: periodo, detalle y fecha del presupuesto, conceptos del presupuesto de MKT y la distribución de cajas (producto, COD, con/sin cargo, cajas por canal, LP / CAN / MOR). Los canales pasan a **las 11 casillas del papel** (8 sucursales + Mayoreo + Ruta diaria + Ruta vecinal); Mayoreo y Ruta diaria van sin sucursal y su reparto se dice en LP / CAN / MOR. Siguen distintos **a propósito**: folio `MKT-NNNN` (D1), códigos en el expediente (D5) y sin firmas (pedido 3). Consecuencia: Mayoreo, Ruta diaria y Ruta vecinal no aparecen en «Mi plaza» de ninguna sucursal (su evidencia la sube MKT desde el expediente). Pruebas: 21 del ciclo (incluido leer un borrador viejo con Mayoreo por sucursal) + bandeja; regla rota a propósito → rojo; `check:pantalla` 0 fallas en las 3; plantillas typechequean. NO MEDIDO: nada visto en navegador. Abiertas: qué es «PERIODO» y D7 (MOR) | dev de MKT + Claude |
| 2026-11-24 (2) | `[MKT.41]` **pulido de la alta con visto bueno del dev** sobre la maqueta `docs/maquetas/MKT41-alta-promocion-pulido.html` (skill `pulido-de-pantalla`): hoja con 5 bandas en el orden del MKTN001 + columna fija con evidencia, qué falta (con su banda) y botones; canales y cajas en una sola rejilla; **con / sin cargo por canal** como las dos columnas del papel, con renglón «Todos» (el general `distribucion_cargo` se deriva sólo si todos coinciden); sucursales en el **orden del papel** sólo en esta captura (P2). Arreglo de paso: 4 tokens CSS que no existen (`--surf-sunken`, `--surf-page`, `--tone-ok`, `--tone-bad`/`--tone-warn`) en alta, expediente y bandeja. Pruebas: 25 del ciclo + bandeja (39); plantillas con `check:templates-types --files=` (prueba negativa: un campo inexistente → rojo; **sin `--files` la compuerta no mira archivos sin commitear**: su verde anterior sobre estas pantallas no medía nada); `check:pantalla` 0 fallas. **Validación visual: el dev la vio en local y la aprobó (2026-11-24).** NO MEDIDO: el recorrido completo por HTTP (alta → autorizar → expediente) | dev de MKT + Claude |
| 2026-11-27 | **Commit local** del trabajo de alta (`[MKT.32]`–`[MKT.42]`, 21 archivos; en `app.routes.ts` sólo el bloque de MKT con índice temporal). ⚠️ El primer armado dejó el bloque de rutas DENTRO de `resultado` (aplicar un parche sin contexto): no compilaba; se corrigió en un commit aparte y se verificó parseando el archivo commiteado (0 errores contra 93 del roto). Pruebas antes del commit: 73 + **20 contra Postgres real (local)** + 39 de la pantalla. `check:mig-colisiones`: verde en git, NO MEDIDO contra el ledger de prod | dev de MKT + Claude |
| 2026-11-27 (2) | `[MKT.55]` **validar el código de Kepler** (PM, punto 1): `GET …/codigo-kepler/:code` (sólo lectura, `GESTIONAR`) y, en el expediente, al salir del campo «Código»: su nombre HOY en Kepler, si es promoción (regla `esCodigoSimbolico` de `libs/contracts`, no se copia), **con qué nombres se ha vendido** (`kdm2.c10`, por nombre: fechas, tickets, sucursales) y avisos (no existe · no es promoción · reutilizado · nunca vendido · sin venta en más de 28 días). **Sólo avisa** (recomendación aceptada por el dev). «Vencida» nunca se afirma: Kepler no guarda vigencia; se dice la última venta. ⚠️ La historia es de mostrador y mayoreo (el anti-réplica descarta los documentos de ruta, ERP_KEPLER §3.z.3): se dice en pantalla. **Rendimiento medido en prod (sólo lectura):** la unión directa `kdm2`↔`kdm1` tardaba 12–18 s por código; con las líneas primero por `ix_kdm2_sku_venta` (CTE `MATERIALIZED`), **20–153 ms**, mismos resultados (`00917` 1 nombre / 50 tickets; `04023` y `95489` 3 nombres; un código inexistente, vacío). Pruebas: 9 (con negativas: no existe, producto, 28 días justos, código mal formado → 400 sin tocar la base). `ngc` 0 · `check:pantalla` 0 fallas. NO MEDIDO: la pantalla viva y la capa HTTP | dev de MKT + Claude |
| 2026-12-01 | **Aviso desde Compras** (`[PQ.3.10.2]`, [anexo C §10.24](FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md)): los acuerdos de Mercadotecnia que salen de una reunión con el proveedor (Citas) ya se ligan a su MKTN001, del lado de Compras: columna `commercial.supplier_agreements.promo_agreement_id` (+ quién y cuándo; un MKTN001 cumple a lo más un acuerdo). **Este módulo no cambió.** Para `[MKT.32]`/`[MKT.41]`: el alta puede nacer ligada al acuerdo que la origina; guardar `supplier_id` hace que Compras sepa si es el mismo proveedor (hoy el alta sólo guarda el texto); abrir un MKTN001 por id (`/mkt/acuerdos?acuerdo=`) dejaría llegar directo desde el acuerdo | Francisco + sesión Claude (Compras) |
| 2026-12-18 | **Medido en prod** (sólo lectura): `[MKT.32]`, `[MKT.35]`, `[MKT.37]`, `[MKT.38]`, `[MKT.40]`–`[MKT.42]`, `[MKT.55]` y `[MKT.68]` están en prod con #697 desde el 2026-12-04, con la migración de `[MKT.32]` aplicada ese día; las cuatro tablas siguen en 0 filas. `[MKT.33]`, `[MKT.34]`, `[MKT.36]`, `[MKT.39]`, `[MKT.43]` y `[MKT.44]` nunca se hicieron y pasan a la fase PAM. David dejó el proyecto: desde hoy lo lleva Francisco | Francisco y Claude |
