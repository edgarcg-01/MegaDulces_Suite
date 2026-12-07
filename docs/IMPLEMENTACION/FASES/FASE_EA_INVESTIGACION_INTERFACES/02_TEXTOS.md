# Investigación 2 — El texto que ve el usuario (UX writing)

**Fecha:** 2026-12-07 · **Alcance:** `apps/view` (barrido completo) + `apps/vendor` y `apps/portal` (totales) · **Modo:** sólo lectura, análisis estático del código. **Sin validación visual**: nada de esto se miró en una pantalla encendida.

---

## 0. Lo esencial

1. **La interfaz explica en vez de indicar.** Entre **645 y 839 bloques de texto de más de 25 palabras** en `apps/view` (cota baja = tramo continuo sin ramas `@if`; cota alta = bloque entero). Son **16–20 % de todas las palabras visibles** (26,909–34,187 de 170,837). Se concentran en Compras y Finanzas (`/compras/pedido` 26, `/finanzas/bancos` 30, `/finanzas/calendario-pagos` 24) y en la **pantalla de entrada, `/projects`, donde el 32 % de las palabras está en párrafos**. Las pantallas de piso están limpias: `/almacen/surtir`, `/almacen/pedidos/revision` y `/tienda/live` no tienen ni un párrafo.
2. **Vocabulario de ingeniería y del propio proyecto llega a la pantalla.** Son **383 textos con el vocabulario de las reglas internas** («sin medir», «derivado del ERP», «testigo», «universo», «espejo»), **175 con términos de ingeniería** («motor», «feed», «ODS», «ingesta», «réplica», «API», «cron», «LLM»), **50 con nombres de tablas o columnas** (`kdm1`, `kdue`, `analytics.erp_purchase_orders`, `fiscal.cfdis`, `c84`) y **18 con códigos del tracker o de decisiones** (`ADR-021`, `RA-PRO.41`, `D35`, `P-06`). También aparecen nombres internos (Thot/Horus/Maat, 47 textos) y frases de plan de trabajo («capturarla es el siguiente paso de esta fase»).
3. **Los errores llegan crudos.** En **659 lugares de `apps/view`** (240 archivos), el mensaje del servidor se pinta tal cual. Desglose:
   - **83** caen a `HttpErrorResponse.message` («Http failure response for …: 0 Unknown Error»). Es justo lo que ve un teléfono que se quedó sin red.
   - Un error 500 muestra «Internal server error», en inglés.
   - De los **2,960 mensajes literales del API**, el **28 %** trae nombres de campo o formatos de programador («brand_id inválido», «se espera YYYY-MM-DD»).
   - **312 avisos se titulan sólo «Error»**.
   - Ya existe un buen traductor, `motivoHttp`, pero sólo lo usan **13 archivos**.
4. **En teléfono los montos pierden «con IVA».** En el diseño de tabla para teléfono (`dense-table.css`) el encabezado desaparece y el rótulo que queda es el `data-label` de cada celda. Encontré **18 celdas cuyo rótulo de teléfono pierde lo que sí dice el encabezado** (15 de ellas, «con IVA / con impuestos»). Un caso es `/compras/oc-abiertas`: en escritorio dice «Total con IVA», en teléfono dice «Total». Esa pantalla es justo la del incidente que originó la regla de los impuestos. La compuerta `check:montos` sólo lee `<th>`, así que no lo ve.
5. **No hay guía de contenido.** La regla «botones y avisos cortos, sin párrafos» vive sólo en la memoria personal de Claude y en documentos de fase. No está en `ESTANDAR_DE_INTERFACES.md` ni en la skill `diseno`. Además, las reglas de veracidad del estándar (§1.3, §1.6, §3.2: «declarar», «decir con qué se calculó», «explicar el número en llano») **empujan a escribir más**, y nada les pone límite de largo ni de registro.

---

## 1. Método

**Universo.** 1,140 archivos `.ts`/`.html` de `apps/view/src/app` sin `.spec` (566 con plantilla inline, 22 `.html`), más 157 de `apps/vendor` y `apps/portal`. `libs/` no tiene componentes de interfaz (verificado: 0 `*.component.ts`).

**Extractor** (`inv2-extract.js`, Node, sin compilar nada):
- Un lexer de TS separa strings de comentarios: `//` y `/* */` se borran **antes** de buscar nada.
- De cada `template:` y cada `.html`:
  - Quita `<!-- -->`, enmascara `{{ }}` y quita la sintaxis `@if/@for/@switch/@let`.
  - Junta el texto por bloque (las etiquetas en línea, como `b`, `span`, `code` o `label`, no cortan el bloque).
  - Toma los atributos de texto (`placeholder`, `title`, `pTooltip`, `aria-label`, `label`, `header`, `sub`, `hint`…) tanto estáticos como `[attr]="'literal'"`.
  - Toma los literales dentro de `{{ }}` (excepto argumentos de pipe y comparaciones).
  - Toma las interpolaciones que pintan un `id` crudo, sólo si están en texto o en un atributo de texto (no en `id=`/`for=`).
- Del TS toma los strings que llegan a pantalla por clave (`summary`, `detail`, `message`, `header`, `label`, `title`, `texto`, `aviso`…) o por `.set(`/`.next(` de señales de error y aviso.
- Por separado busca los lugares donde `err.message` o `err.error.message` termina en un toast, una señal o un texto.

**Clasificador** (`inv2-classify.js` + `inv2-rules.txt`):
- Usa expresiones regulares con una frontera de palabra que entiende acentos. El `\b` de JS no los ve: «Logística» se contaba como «log», hasta que lo corregí.
- B1 usa como **cota baja** el tramo continuo más largo entre ramas `@if/@else`, porque las ramas alternativas se fundían en un solo «párrafo». La cota alta es el bloque entero.

**Controles.**
- **Positivos (los encontró):**
  - `tienda-live.component.ts:64` «Tickets de venta de cada sucursal al instante · KPIs del día · ritmo por hora».
  - `login.component.html:149` «Iniciar Sesión».
  - `televenta-quotes.component.ts:404` «No se pudieron cargar las cotizaciones».
- **Negativos (no los encontró, como debe ser):**
  - El comentario HTML `tienda-live.component.ts` «Rejilla 3×2. Se lee en las dos direcciones…».
  - El comentario CSS «El selector .tda-vs vive en tienda-shared.css».
- **Defectos que el control me hizo corregir en el camino:**
  - Las entidades `&iacute;` salían como espacio.
  - Las interpolaciones dentro de `id="…{{ }}"` contaban como ID visible: A6 bajó de 47 a 15.
  - Los `aria-label` contaban como texto duplicado: C3 bajó de 288 a 93.

**Falsos positivos.** Revisé a mano 10 hallazgos por categoría con una semilla fija (`inv2-samples.json`). El % de la tabla es lo que observé en esa muestra, redondeado: es una estimación, no una medición.

---

## 2. Totales por categoría

Unidades de texto visibles: **view 36,585 (170,837 palabras)** · vendor 1,286 (5,458) · portal 589 (1,699). Las categorías se solapan: un mismo texto puede caer en A3 y B1.

| Cat. | Qué mide | view | archivos view | vendor | portal | 24 rutas prioritarias | FP estimado | 3 ejemplos (`archivo:línea` · ruta) |
|---|---|---:|---:|---:|---:|---:|---|---|
| **A1** | Código del tracker, ADR o decisión | 17 (+1 que la regex no vio: `P-06`) | 15 | 0 | 0 | 3 | ~10 % | `compras-pedido-real.component.ts:502` (/compras/pedido) «Estacionalidad (RA-PRO.41): cuánto vende el horizonte…» · `finanzas-caja-ventanilla.component.ts:513` (/finanzas/caja-general) «…se da como responsabilidad en Administración › Responsabilidades (D35).» · `mi-trabajo.component.html:749` (/projects) «De qué responde cada puesto todavía no está definido (P-06)…» |
| **A2** | Tabla, esquema, columna o identificador | 50 | 34 | 0 | 1 | 5 | ~10 % | `compras-oc-abiertas.component.ts:106` (/compras/oc-abiertas) «La vista analytics.erp_purchase_orders todavía no trae estado_cadena.» · `bancos/caja-ingreso-ref.component.ts:125` (/finanzas/bancos) «Kepler (mayoreo) = tesorería (kdm1) + cobranza (UA0501)…» · `contabilidad-cierre.component.ts:221` «Consulta … ms — arriba del límite de 500 ms; falta el índice de fiscal.cfdis» |
| **A3** | Término de ingeniería (motor, feed, ODS, ingesta, réplica, API, cron, LLM…) | 175 | 84 | 2 | 4 | 20 | ~10–20 % (incluye texto de código muerto, ver §6) | `comercial-egresos.component.ts:273` (/finanzas/egresos) «Sin proveedores (¿corrió el feed de AP?).» · `finanzas-caja-general.component.ts:1481` (/finanzas/caja-general) «…revisa el carril del ODS antes de seguir.» · `bancos/bancos-cuentas.component.ts:58` (/finanzas/bancos) «La API todavía no dice la fuente» |
| **A4** | Vocabulario interno del proyecto (sin medir, medido, derivado, testigo, universo, espejo, frescura) | 383 | 132 | 5 | 0 | 70 | ~10–20 % | `almacen-existencia.component.ts:59` (/almacen/inventory/existencia y /compras/existencia) «Qué hay y dónde, derivado del ERP…» · `tienda-arqueo.component.ts:110` (/tienda/arqueo) «Frescura sin medir», con el `title` «No hay latido del carril que trae los turnos» · `comercial-inventory-variance.component.ts:587` «…no se pudieron juzgar: les falta un testigo…» |
| **A5a** | Inglés sin adaptar | 232 | 98 | 7 | 7 | 5 | ~20 % («Top» es de uso común) | `bancos/bancos-three-way.component.ts:531` (/finanzas/bancos) «…el Δ del día suelto puede ser *timing*. dup = duplicados…» · `bancos/bancos-conciliacion.component.ts:39` (/finanzas/bancos) «…Δ informativo, no un gap.» · `comercial-promotions.component.ts:815` «Es un soft-delete: queda inactiva…» |
| A5b | Anglicismo común (stock, SKU, KPI, link, ticket, email) — sólo informativo | 319 | 126 | 12 | 10 | 51 | n/a | «SKU» en 92 archivos; «stock muerto» como pestaña en `almacen-tabs.ts:134` |
| **A6** | ID interno a la vista | 15 | 10 | 0 | 0 | 3 | ~40 % | `finanzas-caja-general.component.ts:2386` (/finanzas/caja-general) «Corte {{ m.corte_id }}» · `finanzas-caja.component.ts:175` «{{ r.mov_id }}» · `caos/finanzas-caos.component.ts:152` «{{ p.desde_id }}…{{ p.hasta_id }}» |
| **B1** | Párrafo de más de 25 palabras | **645** (cota baja) – 839 (cota alta) | 252 | 4 | 1 | 129 | cota baja ~5 %; la alta infla con ramas fundidas | `mi-trabajo.component.html:529` (/projects) «Tu actividad está pausada. Respondes de … pero esa bandeja está apagada por ahora porque su fuente no es confiable. No es que no tengas trabajo: es que ese trabajo no se está repartiendo…» · `compras-pedido-real.component.ts:1749` (/compras/pedido, `title` de 80 palabras) «Lo que muestra la columna V30d: la demanda diaria que calcula el motor, por 30. Difiere de la venta real de arriba por tres cosas, todas a propósito…» · `bancos/bancos-three-way.component.ts:175` (/finanzas/bancos, 69 palabras) «El cuadre es banco contra ContPAQi…» |
| **B2** | Narra cómo se calcula o cómo funciona el sistema (12+ palabras) | 411 | 211 | 2 | 0 | 83 | ~20 % | `compras-pedido-real.component.ts:1419` (/compras/pedido) «…La cadencia es la derivada de sus entregas en Kepler (acierta en 1 de 4 canales): capturarla es el siguiente paso de esta fase.» · `comercial-comisiones.component.ts:1248` «…Se queda corto a propósito: una pantalla que promete de más sobre el sueldo de alguien se deja de leer…» · `finanzas-calendario-pagos.component.ts:1392` (/finanzas/calendario-pagos) «…se hace en Kepler: la Suite todavía no escribe ese movimiento. Esta pantalla dice qué hay y cuánto…» |
| **C1** | Fuente, procedencia o frescura repetida | 101 | 55 | 1 | 0 | 28 | ~20 % | `finanzas-ingresos.component.ts:71` «…desglose por canal y plaza · derivado del ODS al minuto» · `mi-trabajo.component.html:347` (/projects) «Margen sin medir · su fuente no trae costo» · `bancos/bancos-cuentas.component.ts:183/192` (/finanzas/bancos) columnas «Fuente» y «Cierra (en su fuente)» |
| **C2** | Metadato técnico (versión del servidor, ms, filas) | 42 | 29 | 1 | 0 | 10 | ~50 % | `finanzas-caja-general.component.ts:1471` (/finanzas/caja-general) «Autollenado: sin medir — esta versión del servidor no informa el estado de su fuente.» · `almacen-movimientos.component.ts:768` «…(el servidor sirve hasta 500 filas, problemas primero)…» · `tienda-etiquetas.component.ts:297` (/tienda/etiquetas) el subtítulo siempre visible «· impresión aislada ✓» |
| **C3** | Mismo texto dos veces en el mismo archivo (4+ palabras) | 93 | 62 | 2 | 1 | 30 | **~70 %**: estáticamente no se sabe si las dos están en pantalla a la vez | `bancos/bancos-three-way.component.ts:217/220` (/finanzas/bancos) el mismo `title` «Kepler tesorería (informativo — parcial, no incluye ventas de tienda del 102)» en dos celdas de **cada** renglón · `supervisor-ai.component.ts:150/385` «Redacción determinista (sin LLM)» |
| **D1** | Rótulo vago | 85 | 61 | 4 | 6 | 9 | ~10 % | `login.component.html:49` (/login) «Portal de Acceso» · `caja-reposicion.component.ts:258/407/514` (/finanzas/caja-general) «Detalle» ×3 · `reports.component.html:684` «Información General» |
| D1b | Toast titulado sólo «Error» (o «Éxito»/«Listo») | **328** (312 «Error») | 79 | — | — | — | ~0 % | `finanzas-presupuesto.component.ts:1938` `summary: 'Error', detail: e?.error?.message` · el mismo patrón en `finanzas-tareas.component.ts:482` |
| **D2** | Emoji (de color / ⚠️⛔) | 7 / 36 | 6 / 18 | 4 / 0 | 0 | 1 / 6 | ~10 % | `visits.component.html:19` «🛰️ GPS Tracking 📍 Rutas Optimizadas ⏱️ Tiempo Real» · `televenta-quote-detail.component.ts:672` (/telemarketing/cotizaciones/:id) «✅ PRECIO DE MAYOREO POR VOLUMEN APLICADO» · `compras-pedido-real.component.ts:498` (/compras/pedido) «⛔ El Pedido NO la descuenta…» |
| **D3** | Marketing o entusiasmo | 13 | 10 | 0 | 3 | 1 | ~50 % | `reports.component.html:6` «Mercadeo Inteligente» · `captures.component.html:1392` «¡Visita Registrada!» · `televenta-quote-detail.component.ts:649` «¡Descuento por volumen disponible en …!» |
| **E** | Rótulo que promete otra cosa (el de teléfono pierde lo que dice el encabezado) | **18** de 1,470 `data-label` | 6 | — | — | 8 | 2 de 2 verificados a mano | `compras-oc-abiertas.component.ts:270` (/compras/oc-abiertas) `data-label="Total"` ← `<th>` «Total con IVA» (:246) · `compras-pedido-real.component.ts:1628` (/compras/pedido) «Valor» ← «Valor con impuestos» · `finanzas-cortes-sucursales.component.ts:687/723/927` «Monto» ← «Monto con impuestos» |
| **F1** | Mayúsculas al estilo inglés | 231 | 85 | 11 | 3 | 12 | ~10 % | `login.component.html:149/159` (/login) «Iniciar Sesión» · «Recuperar Acceso» · `metas-config.service.ts:143` «Health Rate» · `ventas-detalle.component.html:90` «Sucursal Madre» |
| **F2** | Sinónimos en el mismo archivo | ver §4.5 | | | | | | `compras-pedido-real.component.ts:500` «Costo/Cja» y `:1747` «cj» en la misma pantalla · `compras-entradas.component.ts:308` «OC» y `:396` «orden de compra» |
| **G1a** | Pinta `err.message` de `HttpErrorResponse` (inglés técnico) | **83 lugares** | 53 | 20 | 23 | 9 | ~10 % (`http-motivo.ts` es el traductor bueno) | `televenta-quotes.component.ts:405` (/telemarketing/cotizaciones) `detail: err?.error?.message \|\| err?.message` · `reparto-surtido.component.ts:1225` igual · `logistica-photos.component.ts:232` `detail: e.message` (el error de la cámara, en inglés) |
| **G1b** | Pinta `e.error.message` del servidor tal cual | **576 lugares** (659 contando G1a) | 223 | 21 | 1 | 89 lugares | Es una **exposición**, no un error confirmado: técnico en todos los 5xx y en ~28 % de los 4xx | `finanzas-presupuesto.component.ts:1938` · `comercial-inventory-count.component.ts:2969` · `alta-clientes-duplicados.component.ts:303` |
| G2 | Texto técnico de error escrito a mano | 2 | 2 | 0 | 0 | 0 | — | `errors/not-found.component.ts:31` «Error 404» |

Otras mediciones del barrido (`inv2-b.txt`, `inv2-extra.txt`):
- **Subtítulos de página** (`surf-page-sub` y parecidos):
  - Hay 208, con mediana de 18 palabras; **80 pasan de 20** y 8 pasan de 40.
  - Varios narran la tabla que está justo abajo: «Una fila por producto, una columna por almacén» (`almacen-existencia.component.ts:59`) o «Un renglón por proveedor…» (`compras-pedido-real.component.ts:1419`). Hay 14 frases así.
- **Tooltips:**
  - 1,180 `title`/`pTooltip` en total: 42 de más de 25 palabras y 5 de más de 50.
  - En touch no existen, y la regla 3.8 del estándar ya lo dice.
- **Botones:**
  - 2,461 textos dentro de `<button>`: 275 de más de 4 palabras y 125 de más de 7.
  - Cuentan también las tarjetas que son botones, así que hay que leerlo como cota alta.
- **Nombres internos y del sistema:**
  - «la Suite» como nombre propio ante el usuario: 154 textos en 76 archivos.
  - Thot/Horus/Maat: 47 textos en 18 archivos.
- **Énfasis y códigos:**
  - Mayúsculas sostenidas de énfasis («NO», «YA», «SÓLO») dentro de oraciones: 70 en 44 archivos.
  - Códigos de documento de Kepler a la vista (X-A-10, U-A-5, X-D-26, XA1501): 86 textos en 39 archivos. Finanzas los reconoce; el piso, no.
  - Cuenta contable por número («la 201», «del 102»): 26 textos en 8 archivos.
- **Kepler:** se nombra en 1,404 textos de 253 archivos. Casi siempre es legítimo, porque el usuario conoce Kepler. Se cuenta porque la mitad de un aviso suele ser «en Kepler…».

---

## 3. Las 24 rutas que hacen el 80 % del uso

Componente raíz más sus hijos locales (2 niveles). Las columnas de categoría son ocurrencias; «palabras» suma todos los estados de la pantalla, no lo que hay a la vez.

| Ruta | palabras | A1 | A2 | A3 | A4 | A5a | A6 | B1 | B2 | C1 | D1 | F1 | G1a | G1b |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| /projects | 685 | 0 (+1 `P-06`) | 0 | 0 | 3 | 0 | 0 | 2 | 1 | 5 | 0 | 0 | 0 | 0 |
| /tienda/arqueo | 1,289 | 0 | 0 | 1 | 3 | 0 | 0 | 1 | 3 | 0 | 1 | 1 | 0 | 5 |
| /finanzas/gastos | 1,859 | 0 | 0 | 1 | 0 | 0 | 0 | 4 | 6 | 0 | 0 | 0 | 0 | 13 |
| /finanzas/mis-gastos | 869 | 0 | 0 | 0 | 1 | 0 | 0 | 1 | 3 | 0 | 0 | 0 | 0 | 2 |
| /tienda/etiquetas | 510 | 0 | 0 | 0 | 1 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 1 | 1 |
| /login | 43 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 4 | 0 | 0 |
| /tienda/verificador | 509 | 0 | 0 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 1 |
| /telemarketing/cotizaciones/nueva | 884 | 0 | 0 | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | 5 |
| /compras/entradas | 1,075 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 1 | 0 | 0 | 1 | 0 | 5 |
| /telemarketing/cotizaciones/:id | 1,228 | 0 | 0 | 1 | 0 | 0 | 0 | 2 | 3 | 1 | 0 | 0 | 2 | 11 |
| /almacen/surtir | 772 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| /telemarketing/documentos | 861 | 0 | 0 | 1 | 3 | 0 | 0 | 3 | 3 | 1 | 0 | 0 | 0 | 3 |
| /almacen/inventory/existencia + /compras/existencia | 276 | 0 | 0 | 0 | 2 | 0 | 0 | 3 | 2 | 1 | 0 | 0 | 0 | 0 |
| /almacen/pedidos/revision | 686 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| /compras/pedido | 5,038 | 1 | 0 | 6 | 15 | 0 | 0 | 26 | 19 | 6 | 0 | 0 | 0 | 8 |
| /finanzas/calendario-pagos | 5,622 | 0 | 0 | 0 | 6 | 0 | 0 | 24 | 15 | 1 | 2 | 2 | 0 | 17 |
| /tienda/live | 145 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| /compras/oc-abiertas | 1,586 | 0 | 1 | 2 | 3 | 0 | 0 | 4 | 7 | 0 | 0 | 0 | 0 | 5 |
| /telemarketing/cotizaciones | 168 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| /finanzas/egresos | 325 | 0 | 0 | 2 | 2 | 2 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| /finanzas/bancos | 5,308 | 0 | 4 | 4 | 10 | 2 | 0 | 30 | 15 | 11 | 2 | 2 | 0 | 4 |
| /servicio/solicitudes | 959 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| /finanzas/caja-general (ventanilla) | 1,347 | 1 | 0 | 0 | 1 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 2 | 0 |
| /finanzas/caja-general (captura) | 4,884 | 0 | 0 | 1 | 19 | 0 | 3 | 16 | 2 | 1 | 3 | 1 | 2 | 5 |

Proporción de palabras que está en párrafos (cota baja):
- **/projects 32 %**.
- **/almacen/inventory/existencia 32 %**.
- /finanzas/bancos 24 %.
- /compras/pedido 23 %.
- /finanzas/calendario-pagos 17 %.
- /tienda/etiquetas 13 %.
- /telemarketing/documentos 13 %.
- Las de piso, cero o casi cero: surtir 0 %, revisión 0 %, live 0 %, arqueo 3 %, cotización nueva 3 %, verificador 6 %.

**Lectura:** el problema no es parejo. Las pantallas del piso (surtido, revisión, verificador, live) ya están cortas. El texto de sobra se acumula en Compras y Finanzas, en la pantalla de entrada de todos (`/projects`) y en Existencia, que es una pantalla de consulta: de sus 276 palabras, un tercio son párrafos.

---

## 4. Hallazgos con su evidencia

### 4.1 La regla de veracidad se tradujo en prosa (A4, B2, C1)
- El vocabulario de VERDAD_ABSOLUTA y ADR-056 («sin medir», «derivado», «testigo», «fuente», «universo») aparece en **383 textos**, y 70 de ellos están en las rutas prioritarias.
  - En `/finanzas/caja-general` hay 19 casos, por ejemplo «sin medir» como bajada de KPI en `finanzas-caja-general.component.ts:7123/7126`.
  - En `/compras/pedido` hay 15.
- El estándar pide declarar lo no medido (§1.3), decir con qué se calculó (§1.6) y «explicar el número en llano» (§3.2). La IA lo cumple escribiendo la explicación **en la pantalla y en el vocabulario del ingeniero**, y nada la limita.
- Hay un ejemplo de manual en `/tienda/arqueo`, la segunda ruta más usada (`tienda-arqueo.component.ts:110-111`). Le dice a una cajera «Frescura sin medir», y el `title` explica «No hay latido del carril que trae los turnos».

### 4.2 Diagnósticos de ingeniería permanentes (C2, A3)
- `tienda-etiquetas.component.ts:297`: el subtítulo de /tienda/etiquetas muestra **siempre** «· impresión aislada ✓». Es un diagnóstico del service worker para soporte. Sólo sirve cuando sale la otra rama, «versión vieja — al imprimir sale toda la pantalla ✗».
- `finanzas-caja-general.component.ts:1471/1559/1671`: tres avisos dicen «esta versión del servidor no informa…».
- `contabilidad-cierre.component.ts:221`: dice «Consulta N ms — arriba del límite de 500 ms; falta el índice de fiscal.cfdis».
- `comercial-egresos.component.ts:273/317` (/finanzas/egresos): dice «¿corrió el feed de AP?» y «(¿corrió el feed?)». Le pregunta al usuario algo que sólo Sistemas puede contestar.

### 4.3 Lenguaje de proyecto y de hoja de ruta
- `compras-pedido-real.component.ts:1419`: «capturarla es el siguiente paso de esta fase».
- `mi-trabajo.component.html:749`: «(P-06)».
- `finanzas-caja-ventanilla.component.ts:513`: «(D35)».
- `supervisor-ai.component.ts:595`: «(ADR-021)».
- Hay 34 avisos del tipo «la Suite todavía no…» o «por ahora…». Un ejemplo es `autoabasto-a-mano.component.ts:561`: «…por ahora se cancela en Kepler: la Suite todavía no cancela un pedido de sucursal».

### 4.4 Errores (G)
- Aparecen **659 lugares** en view, 41 en vendor y 24 en portal.
- El patrón dominante es `detail: e?.error?.message`, a veces `|| e?.message`. Hay dos riesgos:
  - **5xx.** El filtro global del API (`apps/api/src/all-exceptions.filter.ts`) delega en el de Nest, que contesta `{"message":"Internal server error"}`. El `|| 'texto en español'` no entra, porque el mensaje sí existe.
  - **4xx.** Revisé 2,960 mensajes literales de `*Exception('…')` en `apps/api` y `libs`. **837 (28 %)** traen un `snake_case` o un formato técnico: «brand_id inválido», «year_month inválido (YYYY-MM)», «from/to deben ser YYYY-MM-DD», «falta aplicar la migración CB.60b». La `ZodValidationPipe` contesta «Payload invalido».
- El caso de **red caída**, que es el normal en un teléfono en piso, cae a `HttpErrorResponse.message` en 83 lugares.
- El título del aviso es «Error» en 312 casos, así que el usuario no sabe ni qué falló.
- **La solución ya existe:** `apps/view/src/app/modules/almacen/shared/http-motivo.ts` (`motivoHttp`) traduce por estado: sin red → «No hubo respuesta del servidor al {acción}. Revisa la conexión o el WiFi…». Hoy lo usan 13 archivos de 240. `shared/util/toast.util.ts` (`toastError`) lo usan 2.

### 4.5 Vocabulario inconsistente (F)
Ocurrencias en `apps/view`, con el número de archivos donde la variante convive con su sinónimo:
- **Unidades:**
  - pieza: «piezas» 119 · «pz» 21 · «pza/PZA» 12 · «pzs» 4 (`almacen-movimientos.component.ts:478` «Δ pzs»).
  - caja: «cj» 24 · «cja/Cja» 20. **Las dos en `/compras/pedido`**: «Costo/Cja con impuestos» en `:500` y «… cj» en `:1747`.
- **Impuestos:**
  - «con impuestos» 109 · «con IVA» 32 · «+ IVA» 4 · «IVA incluido» 2 · «c/IVA» 1.
  - «con IVA» y «con impuestos» conviven en 4 archivos, entre ellos `compras-pedido-real` (`:320` «Le debemos … con IVA» y `:492` «$ Pedido con impuestos»).
  - No son sinónimos, porque «con impuestos» suma el IEPS, pero en la misma pantalla se leen como si lo fueran.
- **Documento:** «OC» 84 frente a «orden de compra» 35; conviven en 9 archivos (`compras-entradas.component.ts:308` «OC» y `:396` «Abrir la orden de compra»).
- **Existencia:**
  - «existencia» 127 · «inventario» 104 · «stock» 49; conviven en 9 archivos.
  - `almacen-tabs.ts` tiene como pestañas hermanas «Existencia», «Inventario» y «Stock muerto».
- **Persona a la que se le paga:** «proveedor» 715 · «acreedor» 56 · «beneficiario» 48; «proveedor» y «acreedor» conviven en 12 archivos.
- **Mayúsculas al estilo inglés** (231): «Iniciar Sesión», «Recuperar Acceso», «Portal de Acceso» en /login; «Health Rate», «Score Global», «Avg Score» en dashboard.

### 4.6 Teléfono: el rótulo de la celda no es el encabezado (E)
- `libs/ui-web/src/dense-table.css:115/166`: en pantalla angosta el `<thead>` se oculta y cada celda pinta su `data-label` con `::before`.
- `inv2-dlabel.js` encontró **18 `data-label` que pierden el calificador del encabezado**, sobre 1,470 en 152 archivos:
  - `/compras/oc-abiertas`: 1.
  - `/compras/pedido`: 6 («Sugerido», «Comprado», «Valor», «Costo», «Inmovilizado»).
  - `/finanzas/bancos` (terminal): 2.
  - `finanzas-cortes-sucursales`: 5.
  - `estado-cuenta-acreedores`: 3.
  - `tickets-sin-factura`: 1.
- `scripts/check-monto-con-base.js` (líneas 18 y 67) sólo analiza `<th>` y KPIs. **No ve el `data-label`**, que es lo que de verdad se lee en un teléfono.
- La heurística empareja por prefijo y verifiqué 2 a mano: `oc-abiertas:246/270` y `pedido-real:1619/1628`.

### 4.7 Rótulos vagos y sin contenido (D)
- **85 rótulos genéricos**: «Detalle» (×3 en `caja-reposicion`), «Información General», «Datos generales», «Opciones», «Otros».
- En `/login`, el texto bajo el logo es «Portal de Acceso».
- En `/tienda/live`, el subtítulo «Tickets de venta de cada sucursal al instante · KPIs del día · ritmo por hora» repite lo que la pantalla ya muestra.
- Los emojis que quedan son 43 textos con ⚠️, ⛔, ✅ o 🛰️. La compuerta `check-no-emoji-ui.js` existe con techo de 75 (línea 35), así que tolera los que ya estaban.

---

## 5. ¿Existe una guía de contenido (voz, tono, vocabulario)?

**No existe un documento de contenido.** Hay reglas sueltas:

| Fuente | Qué cubre del texto | Qué NO cubre |
|---|---|---|
| `docs/ESTANDAR_DE_INTERFACES.md` | §1.1 el rótulo dice lo que muestra · §1.3 lo no medido se declara · §1.6 el número dice con qué se calculó · **§1.7 todo monto dice si lleva impuestos y toda cantidad su unidad** · §3.2 explicar el número en llano · §3.8 la jerga va a un diccionario versionado (`<app-context-help>`), no a un `title` · §3.9 nombrar como lo nombra quien lo usa · §4.0b la prueba de la frase | Largo máximo de avisos, botones y subtítulos · registro (tú/usted, imperativo) · lista de términos prohibidos de ingeniería o proyecto · inglés y mayúsculas · cómo se escribe un error (qué pasó + qué hacer) · cuándo **no** explicar. §1.3, §1.6 y §3.2 empujan a escribir más y nada lo equilibra |
| `.claude/skills/diseno/SKILL.md` | §4 «iconos, nunca emojis» · «una sucursal se nombra, jamás se numera» (pipe `\| sucursal`, con compuerta) · Q.2 explicar el número · Q.7 la jerga al diccionario · §9 «nombrar un módulo con sustantivo, no con un guion explicativo» · l.325: rechaza las reglas de *copy* en inglés de Vercel (Title Case) | Las mismas ausencias. No recoge la regla de Edgar «botones y avisos cortos, sin párrafos» ni «para usuarios sin capacitación» |
| `DESIGN.md` | l.76 y l.1041: estados vacío y error «con CTA + microcopy de dominio» · **l.1076: «Microcopy = capa de diseño… en español operativo de Mega Dulces con acción de recuperación, nunca "No data found"»** · D.2: la jerga necesita afordancia | Es una línea, sin ejemplos, sin largo ni vocabulario |
| `docs/GLOSSARY.md` | Términos de dominio y nombres internos **para desarrolladores** (CEDIS, folio, SKU = `kdii.c1`, Thot/Horus/Maat) | No es un vocabulario para el usuario: no dice «usa *producto*, no *SKU/artículo*» ni «*cj* o *caja*». Mezcla «Tenant» y «RLS» con términos de negocio |
| `shared/context-help/context-help.dictionary.ts` | El diccionario versionado de §3.8 (~68 entradas; `<app-context-help>` se usa en 113 archivos) | Es en sí la mayor fuente de texto de la app (4,994 palabras, 83 párrafos de más de 25 palabras). No tiene tope de largo |
| Compuertas `check:*` | `check:montos` (base de impuestos en `<th>`/KPI) · `check:unidades` · `check-no-emoji-ui` (techo 75) · `check-sucursal-pipe` | Nada mide largo, jerga, inglés, códigos internos ni errores crudos. `check:montos` no mira `data-label` |
| Memoria personal de Claude y docs de fase | «Botones y avisos cortos, sin párrafos que los expliquen», «interfaces para usuarios sin capacitación» (memoria; **CLAUDE.md dice que la memoria personal no se comparte**). `FASE_ICR_ANEXO_REPORTE_FINAL…:13` E1: «cada estado dice en una línea qué hacer ahora; los errores dicen qué hacer». `FASE_GP_AUDITORIA_INTERFACES.md:482` mueve párrafos al «?» | Está en el lugar equivocado: otra sesión de Claude que genera una pantalla en otra máquina **no lo ve** |

---

## 6. Límites de esta medición

- **Es estática.** No sé qué rama de un `@if` ve cada usuario ni con qué frecuencia. «Palabras por pantalla» suma todos los estados. B1 da dos cotas por eso.
- **Texto desde TS.** Sólo capturé strings con claves conocidas (`summary`, `label`, `texto`…) y señales de error. Los textos armados en `computed()` con otros nombres no entran, así que hay subconteo. También entran strings de **código muerto**: `tienda-arqueo.component.ts:1084` («La ingesta de Kepler viene fallando…») está en `odsViejo`, que ninguna plantilla usa (verificado con `grep`). Por eso A3 lleva FP de 10–20 %.
- **C3 (duplicados)** no se puede medir bien sin la pantalla encendida: ~70 % de FP.
- **G1b** mide exposición (el mensaje del servidor pasa sin filtro), no que cada caso sea técnico. El 28 % sale de los literales del API, no de los errores que ocurren en producción.
- **No medido:** qué textos ven de verdad los usuarios en producción (no hay telemetría de estados), la legibilidad en teléfono real y la lectura con lector de pantalla.

---

## 7. Archivos

Todo en el scratchpad de la sesión del 2026-12-07 (temporal, no versionado):

- `inv2-extract.js`: el extractor. Su salida es `inv2-units.json`, con ~39,300 unidades.
- `inv2-classify.js` + `inv2-rules.txt`: el clasificador. Producen:
  - `inv2-summary.json`: totales, rutas, familias de vocabulario y archivos con más hallazgos.
  - `inv2-samples.json`: las 10 muestras por categoría.
  - `inv2-prio-hits.json`: todos los hallazgos de las 24 rutas.
- `inv2-b.js`: párrafos, subtítulos, Kepler y «la Suite» → `inv2-b.txt`.
- `inv2-extra.js`: botones, códigos, toasts genéricos y sinónimos que conviven → `inv2-extra.txt`.
- `inv2-dlabel.js`: celdas de teléfono que pierden el calificador.
- `inv2-api.js` + `inv2-api-msgs.txt`: los 2,960 mensajes del API.
- `inv2-q.js <units.json> <regex> [filtroArchivo] [max]`: consulta libre.
