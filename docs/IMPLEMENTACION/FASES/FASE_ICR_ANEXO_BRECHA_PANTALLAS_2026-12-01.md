# ICR · Cuadre a cero — brecha de PANTALLAS (conteo físico y ubicaciones)

> **Anexo de la Fase ICR · brecha contra el plan de cuadre a cero.** Análisis de sólo lectura sobre `origin/main` (commit `a60facf67`, el que corre en prod según `/api/health`), hecho por un agente analista el 2026-12-01 por encargo del PM. Insumo de la **capa 2** del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md). Lo marcado NO VERIFICADO es inferencia.

> **Nivel de evidencia: C (fuente).** Todo se leyó de `origin/main` (`git show origin/main:<ruta>`), no del árbol local.
> Nada visual está medido: tamaños, pliegue, si algo «se ve» o «se ve apretado», foco real, `forced-colors`, lector de pantalla y recorrido con teclado quedan **NO MEDIDOS**.
> El contraste sí se calculó a partir de los tokens (`libs/design-tokens/tokens.css` en origin/main), con los controles 21.00 y 4.48 en verde.
> **NO VERIFICADO** marca lo inferido: comportamiento del servidor que no se leyó, o rutas de entrada que podrían existir fuera de lo revisado.
>
> Contra qué se juzga: el plan `docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md` (etapas 0–8, §13), `docs/ESTANDAR_DE_INTERFACES.md` (capas 1 Veracidad · 2 Alcance · 3 Comprensión · 4 Sencillez · 5 Respeto) y `auditoria-diseno` §1 y §3c.
> Fuentes de código: `apps/view/src/app/app.routes.ts`, `modules/almacen/almacen-tabs.ts`, `modules/comercial/pages/comercial-inventory-*`, `core/services/inventory-offline.service.ts`, `modules/comercial/comercial.service.ts`, `modules/almacen/pages/*ubicaciones*`, `libs/contracts/src/http/warehouse-locations.contract.ts`, `libs/commercial/src/lib/commercial-inventory/inventory-count.{controller,service}.ts` (sólo para comparar los endpoints con lo que llama la pantalla) y `docs/MODULOS/inventario-flujo-completo.md`.

---

## 0. Lo principal, en ocho líneas

1. **La pantalla del contador es buena base y hay que MEJORARLA, no reconstruirla.** Ya trae la cola de racks, la captura sin red, la ceguera y la unidad declarada. Le falta lo central del cuadre a cero: **cerrar una ubicación vacía como «0 a propósito»** («Terminé» con cero capturas no se distingue de un rack saltado).
2. **El universo de la cola no es el mapa.** A la cola sólo entran los racks que tienen productos del folio asignados en el catálogo (`[ICR.M24]`): en Yurécuaro quedaron **8 de 56 fuera**, y la pantalla no lo dice. Con cuadre a cero, ese hueco borra mercancía real.
3. **Hoy la «cobertura» se cuenta por productos × vueltas, no por ubicaciones.** Con el plan nuevo, ese rótulo pasaría a mentir.
4. **La pantalla del folio (`/almacen/inventory/sessions/:id`) es cuatro pantallas en una**: supervisión en vivo, revisión, conciliación y equipo. El plan reparte esos papeles entre supervisor, mesa de control y Contraloría. Recomendación: conservar el tablero de racks y **reconstruir revisión y aprobación** en pantallas propias.
5. **Faltan siete pantallas**: evento y planeación, mapa contra cuenta física, preparación y corte, **compuerta de cobertura con «pasan a cero» y sobrantes**, investigación por causa, aprobación con separación de funciones, y exportación con acuse de Kepler. El backend de exportación ya existe y no tiene pantalla.
6. **Un rótulo falso en el código vigente:** el chip «sin unidad» se pinta en **todos** los productos reconocidos. Lo dejó `@if (false) {…} @else {…}`, del commit `653273696` (`[ICR.M46]`).
7. **El motivo de una diferencia es opcional** («Clasificar (opcional)»). El plan lo exige y lo saca de un catálogo cerrado.
8. **Medición en uso:** el servidor guarda la hora en que **sube** cada captura, no la hora en que se hizo (`client_ts` se queda en el teléfono). Además, «borrar» se guarda como «contado en cero», y los rechazos sólo viven en el teléfono.

---

## 1. Inventario de pantallas

| # | Ruta (origin/main) | Componente | Usuario | Etapa del plan | Qué resuelve hoy |
|---|---|---|---|---|---|
| P1 | `/almacen/inventory/count` (pantalla de foco, sin marco; guard `contarInventarioGuard`, `countFocusGuard`) | `comercial-inventory-count.component.ts` (2,239 líneas) + `inventory-offline.service.ts` | **Contador** | 4 | Elige folio → inicia jornada → la cola le **entrega** un rack → escanea o busca (código, SKU, nombre) → cantidad + unidad → registra (Dexie primero, después sube) → «Terminé» cierra el rack y trae el siguiente. Tiene feed de los últimos 15 con Corregir/Borrar, avisos de duplicado con «Sumar», bandeja de ambiguos, rechazados, línea de «guardado en este equipo», estado de la descarga del catálogo y registro de interrupciones |
| P2 | `/almacen/inventory/sessions` | `comercial-inventory-sessions.component.ts` | Supervisor / encargado que asigna | 1 (parcial), 3 (la foto al abrir) | Lista de folios (tope 200, declarado) con avance, estado y alertas de abandono. Diálogo «Abrir folio»: almacén, Total/Cíclico ABC, congelar movimientos, doble ciego, umbral de recuento (nace vacío), contadores y supervisores. Diálogo «Asignar» |
| P3 | `/almacen/inventory/sessions/:id` (SUPERVISAR) | `comercial-inventory-session-detail.component.ts` (1,295 líneas) | Supervisor **y** reconciliador **y** quien asigna | 4, 5 (parcial), 6 (parcial), 7 (parcial) | Feed en vivo (50), tira de 5 KPI, fase y avance, **tablero de racks en curso** con detenidos (≥15 min), lista de faltantes con «Avanzar igual», bloqueos de cierre, «Calcular discrepancias» (fuera de la fase de conteo), Reconciliar, Cancelar (detrás de «Más acciones»), equipo (fuera de la fase de conteo), interrupciones, jornadas, tabla de artículos con teórico, C1, C2, C3, final y varianza (tope 2,000, declarado, con búsqueda en el servidor) y diálogo «Resolver» |
| P4 | `/almacen/inventory/ira` | `comercial-inventory-ira.component.ts` | Supervisor / Capitán | 8 | IRA por piezas y por valor, variación neta, merma por causa y folios recientes. Declara cuando no hay ningún folio reconciliado y cuántos renglones van sin costo |
| P5 | `/almacen/inventory/diferencias` | `comercial-inventory-variance.component.ts` (1,541 líneas) | Prevención / Dirección / Contraloría | 8 (línea base de Kepler), 6 (la ecuación) | Diferencias del trimestral **de Kepler**: $ sobrante, $ faltante, $ neto, cobertura del trimestre, y conciliación (rollforward) por producto: Había, Entró, Salió, Debía quedar, Se contó, Sin explicar, Veredicto |
| P6 | `/almacen/inventory/abc` («Programa») | `comercial-inventory-abc.component.ts` | Supervisor | 1 (sólo para el cíclico) | Agenda del cíclico por ABC. El propio `almacen-tabs.ts` documenta que hoy publica el catálogo entero como vencido |
| P7 | `/almacen/inventory/aisles` («Pasillos») y `/almacen/inventory/sessions/:id/teams` | `comercial-inventory-aisles` / `-teams` | Quien asigna | — | Editor de pasillos y equipos sobre `commercial.warehouse_aisles`. `[ICR.M53]` lo declara **muerto** (4 filas en toda la base, 0 en Yurécuaro) |
| P8 | `/almacen/ubicaciones` | `almacen-ubicaciones-mapa.component.ts` (1,740) con `ubicaciones-captura` y `ubicaciones-carretas` adentro | Quien gestiona ubicaciones / Capitán | 1 (mapa), 2 (etiquetas) | Mapa por zona **B (bodega) / T (tienda)**, croquis de muebles y caras, estados por rack (alta, con mercancía, bloqueada, baja, sin dar de alta), código libre (legado), alta individual, **captura masiva** (por rango o Excel, con «Ya existe» y «Repetida»), carretas, **impresión de carteles y etiquetas** |
| P9 | `/almacen/ubicaciones/asignacion` | `almacen-ubicaciones-asignacion.component.ts` | Quien acomoda | 1 y 2 (insumo) | Producto → ubicación y presentación. Es lo que alimenta la cola de racks y el aviso «faltan del catálogo» |
| P10 | `/almacen/inventory/ubicaciones` | `almacen-ubicaciones.component.ts` (WMS-REC) | Almacenista que recibe | — | Ubicaciones de recepción y acomodo, anterior a UB. ⚠️ Su `<h1>` también dice «Ubicaciones»: dos pantallas con el mismo nombre para cosas distintas (Comprensión 3.9). Si las dos están en un menú: NO VERIFICADO |
| — | `/almacen/inventory` («Existencia y apartados»), `/inventory-health`, `/inventory/expiring` | `comercial-inventory`, `-health`, `-expiring` | Varios | Fuera del flujo | Existencia y salud. `expiring` puede ser insumo de la etapa 2 (separar lo caduco) |

**Puertas (Alcance 2.4).** En `almacen-tabs.ts`, Programa, Folios, Diferencias, IRA y **Pasillos** son pestañas; «Contar» es una entrada de foco con permiso `COMMERCIAL_INVENTORY_CONTAR`. El guard de la ruta, en cambio, deja pasar a quien está **asignado sin la clave** (`[IC.27]`: «90 promotoras activas, ninguna con la clave»). **NO VERIFICADO** que esas personas tengan otra puerta: no se encontró en `apps/view/src` otro enlace a `/almacen/inventory/count`.

---

## 2. Veredicto por pantalla y por usuario

Leyenda: **CONSERVAR** · **MEJORAR** (misma pantalla, cambios acotados) · **RECONSTRUIR** (el papel cambia; se reutilizan piezas) · **RETIRAR** · **FALTA**.

### P1 · Contador → **MEJORAR**

**Por qué no se reconstruye.** Ya cumple buena parte de lo que pide el §13.2: toma su rack sin elegir (`[ICR.M8b]`), siempre sabe qué le falta subir (`[ICR.M41]`, `[ICR.M51]`), no pierde nada sin red (Dexie, `beforeunload` con la cola sucia, `[ICR.M5]`), muestra la cuenta antes de aceptar (`[ICR.M6]`), el botón dice lo que va a escribir y la ceguera viene del servidor. Capa 5 (Respeto) bien encaminada; Capa 1 con huecos concretos (§4).

**Qué falta para el cuadre a cero, atado al plan:**

| Cambio | Etapa / regla del plan | Capa |
|---|---|---|
| **Cerrar la ubicación vacía a propósito.** Hoy «Terminé» cierra igual un rack con 40 capturas que uno con 0. Hace falta un gesto distinto, «Está vacía», o pedir confirmación cuando se cierra con cero capturas, y que el servidor lo guarde como un hecho | 4 «Cada ubicación se cierra, aunque esté vacía… no capturar ≠ cero» | 1.3 |
| **El aviso de rack incompleto deja de ser un toast de 8 s.** `faltan_del_catalogo` sale en un toast (`life: 8000`) y no queda en pantalla ni le llega al supervisor (el tipo `InventoryRackBoard` no trae el campo) | 5 (rack saltado = el error más caro, §9) | 2.5, 3.3 |
| **Borrar no es contar cero.** `borrarDelFeed` manda `quantity: 0`, así que en la bitácora un borrado y un «no hay ninguno» son la misma fila. Con cuadre a cero, el segundo es una afirmación que borra existencia | 0 «Cuadre a cero», 4 | 1.1, 1.3 |
| **«Anotar lo que se ve» (3 cajas + 2 displays + 7 piezas).** Hoy cada captura lleva una cantidad y una unidad, y dentro del mismo rack la segunda **reemplaza** a la primera (`capture_mode: 'correction'`). «Sumar» suma `previous_own_qty + cantidad` sin mirar la unidad. NO VERIFICADO qué hace el servidor con dos unidades distintas | 4 «Se anota lo que se ve» | 1.1, 5.1 |
| **Modo recuento dirigido**: «cuenta el producto X en todas sus ubicaciones» para la lista de «pasan a cero» y la de sobrantes, por otra persona | 5 | — |
| **Confirmar dónde está parado**: escanear el cartel del rack al empezar y al terminar. El censo de UB ya sabe leer un `BA053` (`ubicaciones-censo.logica.ts`, `clasificarLectura`) [R] | 4 «cada ubicación tiene un solo dueño», 1 «mapa» | 4.7 |
| **Unirse a un rack o soltarlo.** El servidor manda `puedes_unirte` y la pantalla lo guarda en `puedoUnirme` sin pintarlo nunca. `soltarRack()` existe y no se ofrece. `rackJoin` no lo llama ningún componente | 4 Supervisión, §13.2 «abandono» | Retrabajo (§3c «proceso que no termina») |
| **El feed sobrevive a recargar.** Vive en memoria (`feed` signal), así que al recargar ya no se puede corregir lo anterior. La línea de Dexie dice cuántas hay, pero no deja corregirlas | 4 | 5.1 |
| **La unidad en cada cifra.** El feed pinta `{{ e.qty }}` sin `e.unit` (el dato viaja en `FeedEntry`) | — (regla `check:unidades`) | 1.1 |
| **«el montón»** aparece sin definir («todo cae en el montón») | — | 3.8 |

**Ficha §3c (nivel C).**
- *Carga:* mientras se cuenta hay ~8 controles fijos (Terminé, Terminar, código, cámara, cantidad con +/−, unidad, Registrar) más **2 por cada renglón del feed** (Corregir, Borrar), hasta 15 renglones. Pueden coincidir **hasta 6 avisos** (guardado, red, catálogo, ambiguos, duplicados, rechazados). Alto en px: NO MEDIDO.
- *Comprensión:* prueba de la frase: «¿qué cuento ahora y quedó guardado?». Son dos preguntas, pero están acopladas y aceptables. Terminar es sólo un icono (`pi-flag-fill`, con `aria-label`), y con `severity="success"` el verde pinta la acción irreversible. Visual: NO MEDIDO.
- *Accesibilidad (calculado):* claro: rack 15.12, nombre del rack (`--fg-2` sobre el chip) 5.87, «sin rack» (`--warn-soft-fg` sobre la barra) 6.15, `.ic-net` ámbar 6.37, rojo 6.80, verde 6.49. Oscuro: 13.35, 5.44, 10.96, 10.62, 8.74 y 11.56. **Todos pasan AA.** Regiones vivas: `role="status"` en guardado, red y duplicados, y `aria-live="polite"` en el producto reconocido. Por cada captura se actualizan probablemente 2–3; cuántos anuncios produce de verdad: NO MEDIDO. `forced-colors`, 44 px reales y teclado: NO MEDIDOS.
- *Retrabajo:* «Sumar» evita volver a escanear (bien). Corregir sólo los últimos 15, y sólo en esta carga.

### P2 · Lista de folios → **CONSERVAR la lista / MEJORAR «Abrir folio»**

La lista es honesta: declara el tope de 200, «Sin snapshot», el avance por trabajo (`[ICR.M23]`) y las alertas de abandono. Pero **«abrir un folio» no es «planear un evento»** (etapa 1). Faltan fecha y hora de corte, capitán de otra sucursal, coordinador, cuadrilla contra el ritmo medido, tolerancias firmadas por clase, **mapa aprobado** como condición para abrir, y el modo «cuadre a cero» como tipo distinto de «Total».
Además, `docs/MODULOS/inventario-flujo-completo.md` dice que se elige «ritmo diario/mensual/trimestral/adhoc», y en `typeOptions` sólo hay Total y Cíclico ABC. El documento y la pantalla no coinciden: NO VERIFICADO si el ritmo se fija en otro lado.
Capas: 1.1 (el documento afirma un control que la pantalla no ofrece) y 4.7.

### P3 · Folio: supervisor + reconciliador → **RECONSTRUIR (partir por usuario), conservando piezas**

**Prueba de la frase: falla.** Contesta al menos tres preguntas: ¿cómo va y quién está detenido?, ¿qué diferencias hay?, ¿puedo cerrar? Tiene unas 12 secciones. «Contados» y «Discrepancias» se repiten en la tira, en el filtro y en el pie de bloqueos (Sencillez 4.0b, carga de repetición §3c).

| Usuario del §13.2 | Qué le sirve hoy de P3 | Veredicto | Por qué |
|---|---|---|---|
| **Supervisor** (tableta o laptop; «¿puedo cerrar, y si no qué falta?») | Tablero de racks (`[ICR.M54]`), detenidos a 15 min, faltantes por rack (`[ICR.M38]`), bloqueos (`[CNT.1]`), interrupciones y jornadas | **MEJORAR** y separar en su propia vista | Sólo lista los racks **en curso**: «terminados» y «sin empezar» son números sueltos que no se pueden recorrer (Cruce 1). No puede **liberar ni reasignar** un rack (§13.2 mide justamente «hasta liberar o reasignar»). No ve los racks que quedaron fuera de la cola (`[ICR.M24]`). No distingue «terminado vacío» de «terminado con capturas» |
| **Mesa de control** (laptop; «ve las 4 condiciones y cada lista sin buscar») | Bloqueos y faltantes | **FALTA** (ver §3, F4) | No existen: cobertura por ubicación, «pasan a cero», sobrantes, muestra en dos sentidos, fuera de recorrido, ni acta |
| **Contraloría** (escritorio; «cada diferencia trae su sospecha… nada se aprueba dos veces») | Tabla de artículos y diálogo «Resolver» | **RECONSTRUIR** (ver F5 y F6) | El motivo es **opcional** (`placeholder="Clasificar (opcional)"`, `showClear`), cuando el plan lo pide obligatorio. No hay sospecha ni ecuación por renglón. «Valor en riesgo» no dice su base ni si lleva impuestos. Quien resuelve también puede reconciliar: no hay doble mano (etapa 0 «separación de funciones», etapa 7 «aprueba quien no contó»). El campo «Cantidad física final» no lleva `maxFractionDigits`, así que, según el razonamiento de `[ICR.M59]`, es sólo de enteros y medio kilo no se puede resolver (NO VERIFICADO en pantalla viva). Además no dice la unidad |
| **Capitán** | — | Ver P4 y F7 | — |

**Lo que se conserva tal cual:** los estados `no_medido` de la tira (`[IC.F18]`), el cierre que falla cerrado (`[IC.F11]`), la tabla con tres mensajes de vacío distintos (`[IC.F17]`), el tope de 2,000 declarado con búsqueda en el servidor (`[IC.F5]`), «Cancelar» apartado y con el folio en el rótulo (`[ICR.M53]`), y el equipo que no se edita mientras se cuenta.

### P4 · IRA → **MEJORAR**

Le falta, para la etapa 8: **diferencia bruta** (sólo publica la neta), la comparación contra la **línea base** A1–A9, «pasan a cero» y sobrantes con el % que confirmó el recuento, % de la diferencia bruta explicada, merma conocida y desconocida por separado, faltante sin explicar contra el 3 % del costo, ritmo y tiempos.
Bien hecho: declara cuando no hay folio reconciliado y los renglones sin costo.
Hallazgo: los montos («Valor», «Variación neta») no dicen si llevan impuestos (Veracidad 1.7). Y como el motivo es opcional, «Shrinkage por causa» puede dejar fuera lo no clasificado sin decirlo: NO VERIFICADO si aparece un renglón «sin motivo».

### P5 · Diferencias (Kepler) → **CONSERVAR**, y reutilizarla

Ya publica bruta y neta («$ sobrante / $ faltante / $ neto»), cobertura y la **ecuación** de la etapa 6 por producto (Había + Entró − Salió = Debía quedar contra Se contó → Sin explicar). Es la pieza que hay que reusar en la investigación (F5), no reinventar (ADR-056, Respeto 5.4). Pendiente: decir «a costo, sin IVA» en cada monto (1.7).

### P6 · Programa ABC → **CONSERVAR para el cíclico; no es el calendario del trimestral**

### P7 · Pasillos y Equipos → **RETIRAR**

`[ICR.M53]` sacó «Equipos por pasillo» de P3 porque lee un catálogo muerto, pero la pestaña **«Pasillos» sigue en el menú** (`almacen-tabs.ts`, en `tabs` y en `landing`) y las dos rutas siguen vivas. Es un primitivo muerto que se sigue ofreciendo (Veracidad 1.1, ADR-056).

### P8 · Mapa de ubicaciones → **MEJORAR** (es el universo de cobertura)

Bien: estados honestos (los huecos de numeración salen como «sin dar de alta»; «Con mercancía» se declara `no_medido` cuando no hay escaneos), captura masiva con «Ya existe» y «Repetida», carteles y etiquetas para la etapa 2.

Le falta para servir de **universo del cuadre a cero**:
- **Zonas del plan que no existen.** `LocationZone = 'T' | 'B'` y `LocationKind` = surtido, reserva, tienda_piso, tienda_cabecera, recepción, cuarentena y merma. **No hay** devolución, consignación, mercancía de terceros ni **camionetas de ruta** (etapa 1). Ninguna de esas ubicaciones va a poder cerrarse.
- **Versión aprobada del mapa** para un evento (etapa 1 «mapa aprobado»; etapa 2 «después no se mueve ningún mueble»). No hay estado de aprobación ni congelado (0 coincidencias de `aprob` o `congelad` en el componente).
- **Cuenta física del capitán contra el mapa** (etapa 1, §10). No existe.
- **El mapa como universo de la cola**: hoy la cola siembra desde las ubicaciones **con productos asignados** del folio (`[ICR.M24]`), no desde el mapa. Para el cuadre a cero tiene que ser lo contrario: todo rack activo del mapa entra a la cola, tenga o no algo asignado.
- 6 de 8 tiendas no tienen mapa [A5]: la pantalla es la puerta de la etapa 1, y hoy no dice «esta tienda no puede abrir un cuadre a cero».

### P9 · Asignación → **CONSERVAR**

Sostiene la señal «faltan del catálogo» y la búsqueda «¿dónde vive este producto?» (útil para el recuento «en todas sus ubicaciones»). Ya reporta sus rechazos por `UsoService.reportarIncidente` (ver §5).

### Servicio offline → **MEJORAR** (ver §4 V13 y §5)

---

## 3. Pantallas que FALTAN, por etapa

| # | Pantalla | Usuario | Etapa | Qué tiene que contestar | De qué se arma |
|---|---|---|---|---|---|
| **F1** | **Evento trimestral** (planeación + calendario de la red) | Coordinador / Capitán | 1 | ¿Qué tienda, qué domingo, quién es el capitán (de otra sucursal), cuánta cuadrilla, con qué tolerancias firmadas, con qué mapa aprobado? Y para la red: piloto → corregir instructivo → siguiente tienda | P2 (abrir folio) como último paso del evento, no como el evento |
| **F2** | **Mapa contra cuenta física** + zonas especiales | Capitán | 1–2 | ¿Las ubicaciones del mapa son las que hay en la tienda? ¿Duplicados? ¿Dañado, devolución, consignación y camionetas tienen ubicación? | P8 + una captura de «conté N racks en esta zona» |
| **F3** | **Preparación y acta de corte** | Capitán / Encargado (atestigua) | 2–3 | Lista de verificación: etiquetas = mapa = cuenta física, preconteo de cajas selladas, negativos revisados (191–794 por tienda [A2]), pendientes capturados, traspasos congelados, tabla de presentaciones verificada por familia, granel con peso promedio. **Corte:** hora, último y primer folio por tipo de documento, foto del teórico **con negativos**, lo recibido tarde apartado | Nueva. El «congelar movimientos» de P2 congela la Suite; si congela Kepler: NO VERIFICADO |
| **F4** ⭐ | **Compuerta de cobertura y auditoría** | **Mesa de control** | 5 | Las cuatro condiciones, sin buscar: (1) **100 % de ubicaciones del mapa cerradas**, contando las vacías a propósito; (2) lista de **«pasan a cero»** (con existencia en la foto y sin captura, o capturado en 0), priorizada por «sin venta desde el último conteo» [A3], **asignada a otro equipo** y recontada en todas sus ubicaciones; (3) **sobrantes** revisados; (4) **fuera de recorrido** declarado (tránsito, terceros, camionetas). Muestra en dos sentidos. Botón de **acta de cobertura**; sin acta no se aplica el cero | Bloqueos de P3, tablero de racks, `faltan_del_catalogo`, búsqueda por ubicación de P9 |
| **F5** | **Investigación por causa** | Contraloría | 6 | Por renglón: la **sospecha** en el orden del plan (recuento → corte → parecido → mal ubicado → unidad o costo → captura → merma conocida → desconocida), la ecuación (reusar el rollforward de P5), un **código de causa obligatorio** de catálogo cerrado, evidencia, reclasificación de pares (faltante de uno = sobrante del otro), y el cuadre «Σ causas + merma desconocida declarada = bruta». Plazo de 24 h visible | Rollforward de P5 + tabla de P3 |
| **F6** | **Aprobación escalonada y separación de funciones** | Contraloría / aprobador | 7 | ¿Quién contó, quién captura, quién aprueba? Que sean personas distintas, por monto. Valuación **a costo, sin IVA y dicho**, sólo con costo de unidad coherente [A1b]. Lo aprobado no se edita: contraajuste ligado | Reconciliar de P3 pasa aquí, detrás de la doble mano |
| **F7** | **Exportación a Kepler + acuse + expediente** | Contraloría | 7 | Reporte N-D-30 / N-A-30, captura en Kepler, **acuse con folio**, estado (sin emitir / exportado / capturado), y el expediente fiscal (actas, capturas, bitácora del corte, reconteos, aprobaciones; 5 años) | ⚠️ **El backend ya existe** (`GET :id/kepler-export`, `POST :id/kepler-export/ack`, `GET :id/kepler-export/status` en `inventory-count.controller.ts`) y **ningún componente lo llama**: es un proceso que no termina (§3c Retrabajo) |
| **F8** | **Indicadores del evento contra la línea base** | Capitán / Edgar | 8 | Cobertura, exactitud por renglón y por ABC, no contados con existencia (debe ser 0), negativos (debe ser 0), pasan a cero y sobrantes confirmados, bruta y neta, % explicado, merma conocida y desconocida, contra el 3 % del CFF, ritmo, horas del corte al ajuste, % de renglones que cambian entre vueltas. Cada cifra con su A1–A9 al lado y **la misma cifra que el análisis** (§13.2) | Evolución de P4 |

---

## 4. Hallazgos de veracidad (sólo lo que se ve en el código)

| # | Dónde | Qué afirma, y por qué puede mentir | Capa | Seguridad |
|---|---|---|---|---|
| **V1** 🔴 | P1, plantilla líneas ~642–660 | `@if (false) { chip con unidad } @else { <span … aria-label="Este producto no tiene unidad declarada en el catálogo">sin unidad</span> }`. La rama `else` corre **siempre** que hay producto reconocido, así que «sin unidad» se pinta junto al selector que muestra la unidad. Lo introdujo `653273696` (`[ICR.M46]`), que cambió `@else if (unidad())` por `@if (false)` | 1.1 | Lógica segura; visual NO MEDIDO |
| **V2** | P1 `refreshProgress()` | Se suscribe sin manejar el error. Si falla, la pantalla publica «llevas **0** · el folio **0/0**» (`?? 0`) | 1.3 | Seguro en el fuente |
| **V3** | P1 feed, P3 feed en vivo, tabla de artículos y diálogo «Resolver» | Cantidades sin unidad: `e.qty`, `e.qty \| number`, columnas Teórico/C1/C2/C3/Final/Var y «Cantidad física final». La unidad sólo aparece en «Resolver» cuando se contó en otra | 1.1 (`check:unidades`) | Seguro |
| **V4** | P3 rail «En vivo» | Pinta `e.qty`. `inventario-flujo-completo.md` dice «**sin la cantidad**, porque el conteo es ciego». El supervisor no es ciego, así que puede ser correcto; pero el documento o la pantalla afirman algo falso | 1.1 | NO VERIFICADO si el servidor manda `qty` |
| **V5** | P3 «Valor en riesgo», P4 «Valor» y «Variación neta», P5 «$ …» | Montos sin decir si llevan impuestos ni su base. `value_at_variance` no dice si es neto o absoluto. Se valúa con un costo que [A1b] declara no confiable | 1.6, 1.7 | Seguro el rótulo; la semántica, NO VERIFICADA |
| **V6** | P3 diálogo «Resolver» | Motivo «Clasificar (opcional)» con `showClear`. El documento del flujo dice «con un motivo de una lista cerrada… no es decoración». El plan lo exige | 1.1 | Seguro |
| **V7** | P3 `reconcile()` | El toast dice «N ajustes · delta neto X». El documento dice que el cierre devuelve **valor** y **cuántos renglones no se pudieron valuar**; el tipo de `inventoryReconcile` no los declara y la pantalla no los pinta. «No se pudo valuar» se pierde en la frontera | 1.3 | NO VERIFICADO qué manda el servidor |
| **V8** | P3 «Avanzar igual» y «Cancelar folio» | El documento dice «con el motivo registrado». La pantalla manda sólo `{ forzar: true }`, y `inventoryCancelCount(countId, reason?)` nunca recibe `reason` | 1.1 | Seguro en la pantalla |
| **V9** | P3 tablero de racks | «N terminados · M en curso · K sin empezar»: (a) sólo «en curso» se puede recorrer (Cruce 1); (b) el universo excluye los racks sin productos del folio (`[ICR.M24]`: 8 de 56 en Yurécuaro) y la pantalla no lo declara; sí declara `sin_orden_de_recorrido`; (c) «terminado» junta el rack vacío confirmado con el que se cerró sin contar | 1.2, 1.5, 1.3 | (a)(c) seguros; (b) según el mensaje del commit |
| **V10** | P1 «Terminé» | El aviso de faltantes es un toast de 8 s; el supervisor no lo recibe | 2.5 | Seguro |
| **V11** | P3 tira «Cobertura», P1 «el folio X/Y», P2 «Avance» | Cuentan **productos × vueltas**. El plan define la cobertura como **ubicaciones cerradas / ubicaciones del mapa**. Con el plan nuevo, el mismo rótulo afirmaría otra cosa | 1.1 | Seguro |
| **V12** | Topes sin aviso | Feed del contador `slice(0, 15)`; avisos `slice(0, 20)`; feed en vivo `slice(0, 50)`; interrupciones `slice(0, 12)`. Ninguno dice que corta. (Los de 2,000 artículos, 200 folios y faltantes **sí** se declaran) | 1.2 | Seguro |
| **V13** | `inventory-offline.service.ts` `flush()` | Un 4xx que no sea 409 (400, 403, 422) entra en «reintentar luego» **para siempre**. Mientras tanto la pantalla dice «sin subir todavía (se suben solas al haber señal)», una promesa que no se cumple | 1.1, 5.1 | Seguro en el cliente; si el servidor devuelve esos códigos: NO VERIFICADO |
| **V14** | P1 borrar | «Borrado» se guarda como `quantity: 0`, indistinguible de «contado: no hay». Con cuadre a cero, un borrado puede dejar un renglón como **contado en 0** en vez de **no contado**. El plan lo mitiga sólo si F4 mete «capturado en 0» en la lista de «pasan a cero» | 1.3 | Seguro en el cliente; cómo agrega el servidor: NO VERIFICADO |
| **V15** | P3 «0 % cubierto» | `pass_coverage_pct ?? 0` | 1.3 | Menor |
| **V16** | Menú «Pasillos» | Ofrece una herramienta muerta (ver P7) | 1.1 | Seguro |
| **V17** | Puerta del contador asignado | Ver §1 «Puertas» | 2.4 | NO VERIFICADO |

**Positivos que hay que preservar al reconstruir:** `no_medido` en lugar de ceros (`[IC.F18]`), cierre que falla cerrado (`[IC.F11]`), vacío ≠ sin permiso ≠ error (`[IC.F17]`), topes declarados (`[IC.F5]`, `[IC.13]`), catálogo `null` ≠ 0 (`[ICR.M5]`), «sin subir» separado de «esperan que digas cuál» (`[ICR.M51]`), y el botón que dice lo que escribe (`[ICR.M6]`).

**Sobre las pruebas:** las `*.spec.ts` de P1 y P2 son pruebas **sobre el texto del fuente** (el propio componente dice «esta pantalla no se puede montar en una prueba»): verifican presencia, no comportamiento. V1 pasó con ellas en verde.

---

## 5. Lo que ya se registra para medir la interfaz en uso (§13.3), y lo que falta

### Ya existe (lo genera el sistema)

| Dato | Dónde | Sirve para | Salvedad |
|---|---|---|---|
| Una fila por captura: `scan_uuid`, `applied_by`, `applied_at`, `quantity`, `quantity_native`, `unit`, `unit_factor`, `unit_source`, `aisle_id`, `slot` | `commercial.inventory_count_scan_log` (servicio, `submitCount`) | **Retrabajo**: correcciones y pisadas (más de una fila por `(item, slot, aisle, persona)`), sumas entre racks, unidad declarada contra catálogo. Ritmo | ⛔ `applied_at` es `clock_timestamp()` **al subir**, no al capturar. Sin red, el tiempo por captura sale falso |
| Jornadas: `started_at`, `finished_at`, `items_counted`, `units_counted`, `interruptions`, `interrupt_seconds` | `GET :id/sessions` (tabla «Jornadas» de P3) | Tiempo por jornada, ritmo por persona | — |
| Interrupciones: `left_at`, `returned_at`, `duration_seconds`, `source` | `POST/GET :id/interruption(s)` (P1 las manda con ≥2 s) | Salidas de la app durante el conteo | Es integridad, no abandono de tarea |
| Racks: `taken_at`, `minutos_tomado`, `finished_at`, `released_at`, `release_reason`, `personas`, `productos_capturados`, `ultima_captura`, `minutos_sin_capturar` | `GET :id/rack/board` | **Éxito de tarea** (cerrados / tomados), **abandono** (liberados), tiempo por ubicación, detenidos | La pantalla no puede liberar ni unirse: `release_reason` casi no tiene por dónde llenarse |
| `capture_mode` (`first`/`correction`/`added`), `other_captures`, `previous_own_qty` | Respuesta de `POST :id/count` | Pisadas y duplicados | Se pinta y se descarta: no se guarda si la persona aceptó «Sumar» (NO VERIFICADO del lado del servidor) |
| Canal genérico de eventos de uso | `UsoService.reportarIncidente` → `POST /telemetry/suite` → `commercial.portal_telemetry_events` | Eventos de interfaz **sin tabla nueva** (ADR-056) | Lo usan Surtir, Ubicar, Revisión y Pedido. **El conteo no lo usa** |
| Web Vitals por ruta | `UsoService.medirWebVitals()` | INP de P1 y P3 | — |

### Falta (eventos nuevos, por el canal existente o como columna)

1. **`client_ts` al servidor.** El teléfono ya lo guarda en Dexie (`queueScan`) y no lo manda en el `POST`. Sin esto no hay «segundos por captura» confiables.
2. **Borrado ≠ cero**: una marca de intención (`borrado` / `corrección` / `conteo`) en la captura. Sin ella el retrabajo no se puede medir y V14 sigue.
3. **Lo que no llegó**: al «Terminar», mandar el conteo de `pendientes`, `esperando` (ambiguos) y `descartados` del teléfono. Hoy sólo viven en Dexie, y el supervisor no se entera de los 409 rechazados.
4. **Rechazos y ambigüedades**: `estado: 'ambiguo'|'descartado'`, `motivo_descarte` e `intentos_fallidos` se quedan en el teléfono. Hace falta reportarlos (`reportarIncidente('conteo_rechazado'…)`).
5. **Búsqueda y elección**: código no reconocido (`notFound`), búsqueda por nombre, candidatos mostrados contra el elegido, «Otra unidad…» elegida, «Sumar» aceptado. Hoy nada se registra.
6. **Rack cerrado incompleto**: `faltan_del_catalogo > 0` al cerrar. Se calcula y sólo se muestra en un toast.
7. **Rack cerrado vacío a propósito** (depende de F4 y P1).
8. **Supervisor**: abrir pantalla → liberar o reasignar (acción inexistente). **Mesa**: fin del conteo → acta. **Contraloría**: renglones investigados por hora, % aprobados sin causa (hoy medible sólo si el motivo deja de ser opcional), y del acta al ajuste.
9. **Control (§13.3 ⛔)**: cada métrica nueva necesita una respuesta conocida por otro camino. Para el tiempo por captura, una jornada de prueba con capturas cronometradas a mano. Hoy ninguna lo tiene.

---

## 6. Lo NO MEDIDO de esta revisión

Alturas, pliegue y marco contra trabajo en px · si V1 se ve en la pantalla (la lógica es segura) · objetivos de 44 px reales · recorrido con teclado · `forced-colors`, zoom y reflujo a 320 px · lector de pantalla y cuántos anuncios hace cada captura · si el servidor manda `qty` al feed en vivo (V4), el valor y los no valuados al reconciliar (V7), y qué hace con dos unidades en el mismo rack · si existe otra puerta para el contador asignado sin clave (V17) · si P10 y P8 están las dos en un menú.
