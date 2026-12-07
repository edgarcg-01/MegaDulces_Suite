> **Ficha de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · S1 «Contar», modo conteo** (`/almacen/inventory/count`).
> Escrita el 2026-12-07, día del simulacro del 13+13, a pedido del PM: *«analiza como una vez iniciando el conteo no
> se pueda salir del mismo y se almacenen offline todos los productos, códigos de barra, unidades de medida, etc. que
> el consumo de batería»*. Complementa a [`S1_CONTAR.md`](S1_CONTAR.md).
>
> **Evidencia.** Nivel **C**: el código de `origin/main` al `a9b49193b` (las líneas citadas son de esa versión; el
> árbol compartido tiene además cambios sin commit de otra sesión en `comercial-inventory-count.component.ts`, sobre
> la lista de lo anotado, `[EA.1.7]`, que no tocan nada de lo de aquí). Nivel **A** (pantalla viva sin gente):
> `e2e/inventario-fisico/ea-modo-conteo.e2e.ts`, **7 pruebas en verde**, contra el bundle de producción, teléfono
> 390 × 844 con toque, toda la API contestada dentro del navegador (escrituras bloqueadas por el atrapa-todo,
> `exigirQueNadaEscribio` en las 7). Catálogo **sintético del tamaño de La Piedad**: 3,204 productos (3,198
> renglones de libro estimados en la especificación 13+13), 6 de cada 10 con código de caja, 3 de cada 10 con paquete.
> Los JSON de cada medición quedan en la carpeta de salida de cada prueba (no se versionan).
>
> ⚠️ **Lo que este instrumento NO mide, dicho:** Chrome de escritorio emulando un teléfono **no mide batería**, ni lo
> que Android hace con una pestaña oculta o la pantalla bloqueada, ni la cámara (fuera de https Chrome la esconde),
> ni el service worker (el arnés lo bloquea). Lo que mide es **cuánto trabajo pide la página**: peticiones,
> temporizadores, sockets, tiempo de CPU del hilo principal. **Nivel A+ (con gente, con teléfonos reales): NO MEDIDO.**
>
> Severidad: 🔴 pierde o duplica trabajo, deja a la persona sin poder contar, o afirma algo falso · 🟠 cuesta toques,
> batería o confusión · 🟡 detalle. Esfuerzo: S (horas) · M (un día) · L (más).

# S1 · Modo conteo: salidas, contar sin señal y batería

## Resumen

| # | Hallazgo | Sev | Medido |
|---|---|---|---|
| R1 | Si la app se recarga o se cierra **sin señal**, al reabrir no se puede contar: sólo «No contesta el servidor. Revisa la señal.», aunque el teléfono guarda el catálogo entero y lo anotado | 🔴 | A |
| R2 | Dos productos con **el mismo código de barras**: el teléfono elige uno en silencio, **también con señal**, y la captura se va al producto equivocado | 🔴 | A |
| N1 | «Atrás» de Android con la app abierta directo en el conteo: **sale sin preguntar** (si todo subió) | 🟠 | A |
| N2 | 401 a media cuenta: cada ~20 s pregunta «Tienes un conteo en curso… ¿Quieres salir?», sin decir que la sesión venció; al salir se borra la lista de lo anotado y el catálogo | 🟠 | A |
| N3 | Cada vez que se bloquea la pantalla: aviso «Interrupción registrada · Saliste de la app 60s — queda en la bitácora del folio.» | 🟠 | A |
| N4 | El catálogo entero (1.3 MB) se vuelve a bajar y a escribir **cada 10 min** | 🟠 | A |
| N5 | El sondeo del reparto (cada 20 s) **sigue con la pantalla oculta** | 🟠 | A |
| N6 | La cámara decodifica hasta 10 veces por segundo a 1280×720, sin tope de tiempo y sin apagarse al ocultarse | 🟠 | C |
| N7 | El audio de las señales queda encendido toda la jornada | 🟠 | A (estado), C (costo) |
| N8 | Elegir un producto en «Buscar» sin señal pierde sus unidades (el teléfono sí las tiene) | 🟠 | C |
| N9 | Si el catálogo completo falla y baja el de respaldo (sin unidades), la pantalla calla: sin señal no habrá conversión a piezas | 🟠 | C |
| N10 | Sin señal: los textos de «Terminé» y del siguiente anaquel no dicen que la causa es la señal | 🟠 | C |
| N11 | La barra «Haz tu arqueo» se pinta encima del conteo para quien tiene la clave de arqueo | 🟠 | C |
| N12 | «Recontar» lleva el marco completo y no bloquea la recarga automática | 🟠 | C |

---

## 1. Una vez iniciado el conteo, ¿se puede salir sin querer?

### 1.1 Lo que ya está bien (no se toca)

- **El marco se quita.** Con la jornada activa no hay barra lateral, barra de abajo, migas, campana, avatar, logo,
  «Levantar productos» ni «Reportar un problema» (`layout.component.html:14, 32, 244, 443`; `useBottomNav` en
  `layout.component.ts:1575`; señal `CountFocusService.sinMarco`). **Medido:** 0 enlaces visibles con la jornada activa.
- **La recarga automática por versión nueva está bloqueada** mientras la pantalla está abierta
  (`bloquearRecargaAutomatica('conteo-de-inventario')`, `comercial-inventory-count.component.ts:2575`; la respeta
  `app.component.ts:231`). La versión llega al salir.
- **«Algo falló en esta pantalla»** sólo recarga si la persona toca «Recargar» (`app-error-outlet.component.ts:348`).
- **No hay cierre de sesión por inactividad** en la app (búsqueda en `apps/view/src/app`: sólo existe en otras pantallas).
- **Navegar dentro de la app con la jornada activa pasa por el guard** `countFocusGuard` (`app.routes.ts:1965`).
  **Medido:** «atrás» cuando se entró al conteo desde otra pantalla de la app → `confirm` «Tienes un conteo en curso:
  si sales ahora se interrumpe. ¿Quieres salir de todas formas?»; con «Cancelar» la persona sigue en el conteo, con el
  campo del lector.
- **Cerrar o recargar con capturas por subir pregunta** (`beforeunload`, `:2642`). **Medido:** con 1 por subir, la
  recarga levantó el diálogo del navegador (texto genérico: desde 2019 ningún navegador deja poner uno propio).
- **Al volver con señal se retoma solo.** **Medido:** tras la recarga, con señal y «Reintentar», la pantalla volvió
  sola a «Tu anaquel ahora es TC06 · Escanea la etiqueta del nivel 1», con «Lo anotado en este anaquel» completo
  (lo guarda `conteo-anotado-del-telefono.ts` en el teléfono) y la captura pendiente subió. 🟡 Se pierde el **nivel**:
  hay que volver a escanear la etiqueta del nivel 1 aunque estuviera en el 3.

### 1.2 Inventario de salidas

| Salida | Qué pasa con lo capturado y con la jornada | Evidencia | Sev |
|---|---|---|---|
| «Salir del conteo» (al pie) | Pide confirmar: «¿Ya terminaste por hoy? Lo que no subió se sigue subiendo.» → «Sí, salir» **termina la jornada** (`finishCount`, sube antes lo pendiente). Sin señal no puede terminar: aviso «No se pudo terminar» | `:1294`, `finishCount` | ✅ debe seguir (es la única salida deliberada, y cierra la jornada como corresponde) |
| «Salir» del encabezado | Sólo existe **antes** de iniciar; lleva a Almacén sin preguntar (no hay nada que proteger) | `:2461` | ✅ |
| Menú, barra de abajo, migas, campana, avatar, logo | No se pintan | arriba | ✅ |
| Toast de Mesa de Servicio | Vive en la raíz (`app.component.html`); su enlace navega → pasa por el guard | `service-desk-aviso-toast.component.ts:101` | 🟡 |
| Barra «Haz tu arqueo» | Fija arriba (`position: fixed`, `z-index: 1200`), **también sobre el conteo**, para quien tiene `STORE_ARQUEO_CAPTURAR` (cajeros, encargados). Tocarla navega → guard | `app.component.html:15`, `app.component.css:8` | 🟠 **N11** |
| «Atrás» con la app abierta directo en el conteo (enlace, app instalada) | Sale de la app **sin preguntar** si todo subió; con pendientes, sólo el diálogo genérico del navegador. En la app nativa (Capacitor) el `beforeunload` puede no dispararse | **Medido:** «atrás» → `about:blank`, 0 diálogos | 🟠 **N1** |
| «Atrás» entrando desde la app | Guard con `confirm` (ver 1.1) | **Medido** | ✅ |
| Recargar / cerrar la pestaña o la app / Android mata la pestaña en segundo plano | Lo capturado **no se pierde** (Dexie + lista en el teléfono). Al reabrir **con señal** se retoma; **sin señal no** | **Medido** | 🔴 **R1** |
| Bloquear la pantalla / cambiar de app | La página sigue viva. Al volver (≥ 2 s): `POST …/interruption` y toast | **Medido:** «Interrupción registrada · Saliste de la app 60s — queda en la bitácora del folio.» | 🟠 **N3** |
| Versión nueva del service worker | Recarga bloqueada en el conteo ✅. Excepción: el estado `unrecoverable` del SW recarga siempre (`app.component.ts:251`) | C | 🟡 |
| 401 (token vencido o revocado) | Ver N2 | **Medido** | 🟠 **N2** |

### 1.3 Hallazgos y cambios propuestos

**🔴 R1 · Reabrir sin señal deja a la persona sin poder contar.** Medido: con la jornada activa, una captura sin
señal y la app recargada sin señal, la pantalla queda en «Conteo de inventario · Escanea el código y registra la
cantidad física… · Salir · **No contesta el servidor. Revisa la señal.** · Reintentar». Ni campo del lector ni
«Iniciar conteo». Y en el teléfono estaban **8,328 entradas del catálogo** y la captura pendiente. Causa: la lista de
folios (`loadFolios`, `:2767`) y el arranque de la jornada (`startCount`, `:2867`) sólo salen del servidor, y
`retomarFolio` se rinde sin red (`:2863`, `if (!uid || !this.offline.online()) return;`). El anaquel y sus niveles
viven sólo en memoria. Es lo que pasa cuando Android cierra la pestaña en segundo plano, la batería se acaba o
alguien desliza la app, en una zona sin señal.

- **Hoy (S, seguro):** que el texto diga lo que el teléfono sí tiene, en vez de sólo «revisa la señal». Cuando hay
  capturas guardadas: **«Sin señal. Tus N capturas están guardadas en este teléfono. Para seguir contando, acércate a
  donde haya señal y toca «Reintentar».»** Y en la capacitación de mañana, en voz alta: **«No cierres la app ni la
  deslices. Si se cerró y no hay señal, camina a donde haya señal y toca Reintentar: lo que anotaste no se pierde.»**
  Y ubicar antes del inventario dónde hay señal en la sucursal.
- **Después (M):** retomar sin red. Guardar en el teléfono, por persona y folio, lo último que dijo el servidor
  (folio, fase leída, anaquel con su tira de niveles, nivel actual) y, si al abrir no hay red, reconstruir la pantalla
  desde ahí con el aviso **«Sin señal. Sigues en TC06, nivel 2. Lo que anotes se guarda aquí y se sube solo.»** Al
  volver la señal manda el servidor (`startCount` es idempotente y la cola ya sabe esperar la fase). No es una copia
  de datos del ERP: es el estado de la propia pantalla.

**🟠 N1 · «Atrás» sale de la app sin preguntar.** Con la jornada activa, al iniciar se agrega una entrada propia al
historial y el `popstate` la repone y abre la confirmación que ya existe («¿Ya terminaste por hoy?…»). Así el botón
físico de Android hace lo mismo que «Salir del conteo». (S, pide su prueba e2e: la de este archivo ya mide el caso.)

**🟠 N2 · 401 a media cuenta.** Medido, contestando «Cancelar»: la pregunta «Tienes un conteo en curso: si sales
ahora se interrumpe. ¿Quieres salir de todas formas?» **volvió a los 15, 35 y 55 s** (la dispara el sondeo del
reparto) y el token ya estaba borrado: quedarse es quedarse en una pantalla muerta. Contestando «Aceptar»: al login
(`?reason=expired`); se borró **la lista de lo anotado** (`ic-anotado:` no está en `PREFIJOS_TRABAJO_SIN_ENVIAR`,
`session-cleanup.ts:83`) y **la base offline entera** (persona que no es de campo y sin pendientes,
`offline-wipe.ts:89`): al volver hay que tocar «Iniciar conteo» y bajar otra vez el catálogo. El token dura **12 h**
(`apps/api/src/modules/auth/auth.module.ts:12`) y la app no lo renueva.
- **Hoy (operativo, sin código):** que todos entren con su usuario **el martes al llegar**, con señal, aunque ya
  hayan entrado el lunes en el simulacro. Así el token cubre la jornada.
- **Después (S):** agregar `ic-anotado:` a `PREFIJOS_TRABAJO_SIN_ENVIAR` (el 401 es involuntario) y que el guard no
  pregunte cuando la navegación la manda el cierre de sesión; el texto de esa salida: **«Tu sesión venció. Vuelve a
  entrar con tu usuario: lo que anotaste no se pierde.»**

**🟠 N3 · El aviso de interrupción en cada bloqueo de pantalla** (`:2678`). La bitácora es para el supervisor; a la
persona le dice «Saliste de la app» por algo que hizo el teléfono. Quitar el toast (la bitácora sigue) o cambiarlo
por **«Sigues en TC06, nivel 2.»** (S).

**🟠 N11 · La barra «Haz tu arqueo» sobre el conteo.** Pintarla sólo si `!countFocus.sinMarco()` (S). El aviso no se
pierde: vuelve al salir del conteo.

**🟠 N12 · «Recontar» (`comercial-inventory-recuento.component.ts`) no tiene modo conteo.** Contra lo que supone el
pedido, no usa `CountFocusService` (lleva barra lateral, superior y de abajo), ni `bloquearRecargaAutomatica`, ni
`beforeunload`. Es en línea por diseño, pero una recarga automática al bloquear la pantalla borra la cantidad
tecleada. Aplicarle `focus.entrar()/salir()` y el bloqueo de recarga (S).

**El «modo conteo» mínimo**, entonces: lo que ya existe (sin marco, guard, recarga bloqueada, `beforeunload`) **más**
N1 (atrás), N11 (arqueo), N2 (401) y R1 (reabrir sin señal). **Debe seguir existiendo** «Salir del conteo» con su
confirmación: es la única forma de terminar la jornada y de prestar el teléfono, y quitarla obligaría a la gente a
matar la app, que es justo lo que deja trabajo sin subir.

**Decisión del PM: el Wake Lock** (que la pantalla no se apague mientras hay jornada). Sin él, cada bloqueo cuesta
desbloquear, y con N3, un aviso. Con él, la pantalla encendida es lo que más batería gasta. Recomendación: encenderlo
sólo con jornada activa y pantalla visible, soltarlo al salir, y que haya cargadores en la sucursal.

---

## 2. ¿Se guarda offline todo lo necesario para contar sin señal?

Al iniciar la jornada (`startCount` → `prefetchCatalog`), el teléfono baja `GET counts/:id/catalog/telefono`
(`libs/commercial/src/lib/commercial-inventory/catalogo-del-telefono.ts`) y lo guarda en Dexie
(`TradeMarketingOfflineDB.inventoryCatalog`, una entrada por cada código, más la llave normalizada y la del SKU,
`inventory-offline.service.ts:372-418`); después lo carga a memoria para reconocer sin esperar a la red.

| Dato | ¿Se baja? | ¿De dónde? | ¿Qué falla sin él, sin red? |
|---|---|---|---|
| Lista de folios y jornada | **No** | `counts/mine`, `session/start` | **🔴 R1**: al reabrir sin red no se puede contar |
| Productos del folio (nombre, SKU, marca) | Sí, **todos** los renglones del folio, tope 20,000 (`:183`); La Piedad ≈3,200 | `commercial.inventory_count_items` + `public.products` + `catalog.brands` | — |
| Productos fuera del folio | No | — | Con señal el servidor los reconoce por el catálogo del almacén; sin señal sale «no reconocido» y se anota **por código** (se identifica al subir o queda «sin nombre» para el supervisor). 🟡 |
| Todos los códigos, también caja y paquete, con su unidad | Sí | `catalog.product_barcodes` + `public.products.barcode` | — · **pero 🔴 R2** con códigos compartidos |
| Unidades y factor de cada presentación, cuál es la nativa | Sí | Escalera de Kepler de la sucursal (`analytics.v_kepler_unit_ladder`, vista sobre `kepler_ods.kdii`) + presentaciones verificadas. Ya sale del ODS por vista: no hace falta nada nuevo | **Medido sin red:** caja escaneada → «3 cja × 24 = 72 pza» y «Anotado … 3 cja (= 72 pza) · Se sube cuando vuelva la señal» |
| Buscador por nombre | Sí (busca en Dexie, `buscador-de-producto-conteo.component.ts:603-635`) | el mismo catálogo | 🟠 **N8**: al elegir, `elegirProducto` (`:4419`) va al servidor **sin tope de tiempo**; sin red se queda con el producto **sin unidades**, aunque Dexie las tiene |
| Ubicación (mapa) | Sí, si hay mapa | `commercial.v_product_bin_location` | La Piedad no tiene mapa: llega vacía, igual que con señal |
| Anaquel, niveles, tira | **Sólo en memoria** | `rack/next` | Se pierde al recargar (R1) |
| Siguiente anaquel | **No** se puede pedir sin red | `rack/next` | Cerrar está bloqueado a propósito (D5: «nadie cierra con capturas por subir»). 🟠 **N10**: el texto no dice la causa |
| Código ambiguo | **No** | — | **🔴 R2** |
| Código desconocido | — | — | Se anota por código (`puedeAnotar`, `:3628`) y lo resuelve el servidor al subir. ✅ |

**🔴 R2 · Un código de dos productos se cuenta en uno solo, en silencio.** La llave del catálogo del teléfono es
`folio:código` (`inventory-offline.service.ts:390`), así que de dos productos con el mismo código **sobrevive el último
escrito**; y el teléfono reconoce **antes** de preguntar al servidor (`reconocerEnElTelefono`, `:3733`), también con
señal. La captura viaja con ese `product_id` y el servidor no vuelve a revisar. Medido con dos productos de código
`7500000000999`: la pantalla mostró «Tenedor desechable 50P», **cero peticiones al servidor**, y en Dexie había una
sola entrada para ese código; el servidor falso sí contestaba `409 CODIGO_AMBIGUO` (control). Es exactamente el caso
que el comentario de `resolveLocal` dice evitar («devolver uno al azar contaría la mercancía en el renglón
equivocado, en silencio»), y el de la cuchara y el tenedor del folio de Yurécuaro.
- **Hoy (S, seguro):** en `cacheCatalogoDelTelefono` contar cuántos productos comparten cada código y **no guardar
  la llave de los códigos compartidos** (las llaves de SKU sí). Con señal el escaneo cae al servidor, que ya pregunta
  cuál es (`CODIGO_AMBIGUO`, botones grandes); sin señal se anota por código y llega a la bandeja «esperan que digas
  qué producto». Con su prueba: la #4 de este archivo debe pasar a «pregunta cuál».
- **Cuántos códigos compartidos tiene el folio de La Piedad: NO MEDIDO** (se mide en prod, sólo lectura, sobre
  `catalog.product_barcodes` de los productos del folio).

**🟠 N8 · «Buscar» sin señal pierde las unidades.** Al elegir sin red, tomar `units_available` y `unit_default` de la
entrada de Dexie del producto en vez de quedarse con el producto «básico», y ponerle tope de tiempo a la consulta (S).

**🟠 N9 · Catálogo de respaldo sin unidades, en silencio.** Si `catalog/telefono` falla o tarda más de 60 s, baja el
catálogo de siempre (sin unidades) y el estado queda «listo» (`:4264-4276`). Ahí sin señal no hay «3 cajas = 72
piezas». Un estado propio con el texto **«El catálogo bajó sin unidades: sin señal no podré convertir cajas a piezas.
Toca «Reintentar» con señal.»** (S).

**🟠 N10 · Sin señal, los textos de cierre y de anaquel.** Hoy dicen «Faltan N capturas por subir. Toca «Terminé»
cuando suban.» (`conteo-niveles.ts:260`) y, al pedir anaquel, «No se pudo pedir tu anaquel: avisa al supervisor»
(`:3294`), que manda a molestar al supervisor por falta de señal. Sin red: **«Sin señal: TC06 se cierra cuando suban
tus N capturas. Acércate a donde haya señal.»** y **«Sin señal: tu siguiente anaquel llega cuando vuelva la señal.»** (S).

**Tamaño, medido con el catálogo sintético de 3,204 productos:** respuesta de **1.33 MB** sin comprimir (la API
comprime con `compression`, nivel de compresión real NO MEDIDO); **8,328 entradas** en Dexie, **≈4.1 MB** en JSON;
bajar y guardar tardó **1.8 s** en escritorio (teléfono NO MEDIDO); memoria de la página **18.6 MB**. **Riesgo de que
el navegador lo borre: bajo.** La base pide `navigator.storage.persist()` al abrirse
(`offline-database.service.ts:391`); Chrome lo concede solo a sitios instalados o muy usados y sólo borra bajo falta
de espacio, y 4 MB es poco. Si lo concedió o no en los teléfonos: NO MEDIDO (fuera de https no existe
`navigator.storage`). 🟡 Lo que **sí** borra el catálogo es cerrar sesión sin pendientes (N2).

---

## 3. Batería durante una jornada de conteo

Medido con la pantalla quieta **150 s**, jornada activa, anaquel tomado, todo subido:

| Qué | Frecuencia | ¿Para oculta o sin red? | Medido | Costo relativo |
|---|---|---|---|---|
| **Pantalla encendida** | siempre | — | NO MEDIBLE aquí | **El mayor**. Decisión Wake Lock (sección 1) |
| **Cámara + decodificador** (`@zxing/browser`) | mientras está abierta: un intento cada 100 ms a 1280×720 (`:2702`); se apaga al leer (`onScanned`) y al salir | **No** se apaga al ocultarse; **sin tope** de tiempo | NO MEDIDO (sin cámara en el arnés) | **Alto mientras está abierta** — 🟠 **N6** |
| **Catálogo entero otra vez** | cada 10 min (`:4255`) | Para sin red; **no** mira si está oculta | **4 descargas en 40 min**, 1.33 MB cada una + reescribir 8,328 entradas | **Medio-alto**; en 10 h, ≈60 descargas por teléfono sobre la red de la tienda — 🟠 **N4** |
| **Sondeo del reparto** `GET rack/reparto` | cada 20 s (`:2274-2294`) | Para sin red; **no** para oculta | **2.8 peticiones/min** quieta; **3 en 60 s oculta** | Medio (≈1,800 peticiones por teléfono en 10 h) — 🟠 **N5** |
| **Audio de las señales** (`AudioContext`) | se crea en la primera señal (`:3896`) | **nunca** se suspende | **Medido:** pasa a `running` al anotar y sigue así 45 s después | Bajo-medio, NO MEDIDO — 🟠 **N7** |
| Socket `/alerts` (aviso de salud y Mesa de Servicio) | 1 conexión abierta; latido del servidor | no | **6 intentos** sin servidor (1 + 5 reintentos, `alerts-socket.service.ts:76`); en prod queda conectado | Bajo |
| Socket `/store` (arqueo) | sólo con clave de arqueo | no | no se abrió para el contador | Bajo |
| Revisión de versión del service worker | cada 30 min + al volver a la app (piso 5 min) | — | `ngsw.json` pesa **68.6 KB (27.7 KB comprimido)**; con un despliegue baja los trozos cambiados de **610** en prefetch | Bajo; alto el día de un despliegue |
| Cola de subida | cada 15 s (`:4302`) | sí (sin red no pide) | **10 vueltas, 0 peticiones** con todo subido | Mínimo ✅ |
| Animaciones CSS | — | — | **0** corriendo con la pantalla quieta; 0 layouts y 0 recálculos de estilo | Ninguno ✅ |
| CPU de la página quieta | — | — | **2.65 s de tarea en 150 s** (≈1.8 % de un hilo, escritorio); 0.29 s de script | Bajo |

**Lo que conviene apagar o espaciar, en orden de lo que más gasta:**

1. **Pantalla** — decisión del PM (Wake Lock sí/no, brillo, cargadores).
2. **🟠 N6 Cámara:** que se cierre sola a los 20 s sin leer, con **«La cámara se apagó para cuidar la batería. Toca la
   cámara para leer otra vez.»**; que se apague al ocultarse la página; 640×480 y un intento cada 200 ms bastan para
   EAN/UPC (a validar en el simulacro con teléfonos reales). (S)
3. **🟠 N4 Catálogo:** bajarlo al iniciar y luego **cada 60 min**, sólo con la pantalla visible, o sólo si cambió
   (ETag/304; si hoy el servidor contesta 304: NO MEDIDO). Es cambiar una constante y una condición. (S)
4. **🟠 N5 Reparto:** usar `pollVisible` (`core/utils/poll-visible.ts`, ya existe para esto) y espaciar a 60 s. (S)
5. **🟠 N7 Audio:** `suspend()` al terminar cada tono y `resume()` en la siguiente señal. (S)
6. **Despliegues el martes** — decisión del PM: congelarlos durante el inventario evita que los teléfonos bajen una
   versión nueva a media jornada y que convivan dos versiones.
7. Socket `/alerts`: no montar el aviso de salud ni el de Mesa de Servicio con `sinMarco` (S, 🟡).

---

## 4. Qué hacer

**HOY, antes del simulacro / del inventario** (sólo 🔴 baratos y seguros):
1. **R2** — no guardar en el teléfono la llave de un código que tienen dos o más productos (S), con la prueba #4
   invertida. Y medir en prod, sólo lectura, cuántos códigos compartidos trae el folio de La Piedad.
2. **R1 (parte barata)** — el texto «Sin señal. Tus N capturas están guardadas en este teléfono. Para seguir
   contando, acércate a donde haya señal y toca «Reintentar».» (S).
3. **R1 y N2, operativo, sin código:** en la capacitación, «no cierres ni deslices la app; si se cerró sin señal, ve
   a donde haya señal y toca Reintentar»; todos entran con su usuario el martes al llegar; ubicar los puntos con señal.

**Después:** R1 completo (retomar sin red, M) · N1 atrás · N2 sesión vencida · N3 aviso de interrupción · N4 catálogo
cada 60 min (o hoy, si el PM lo acepta: es una constante) · N5 reparto · N6 cámara · N7 audio · N8 buscar sin señal ·
N9 catálogo de respaldo · N10 textos sin señal · N11 barra de arqueo · N12 Recontar.

**Decisiones del PM:** Wake Lock (pantalla siempre encendida durante la jornada) y cargadores · congelar despliegues
el martes · si N4 entra hoy.

---

## 5. Cómo se midió

`e2e/inventario-fisico/ea-modo-conteo.e2e.ts` (nueva). Correr:
`npx playwright test -c e2e/inventario-fisico/playwright.config.ts ea-modo-conteo --output <carpeta propia>`.

| # | Prueba | Qué fija |
|---|---|---|
| 1 | Pantalla quieta 150 s + 60 s «oculta» | peticiones por ruta, temporizadores (`setInterval/setTimeout` envueltos antes del bundle), sockets, `Performance.getMetrics` (CDP), animaciones; control: el sondeo del reparto aparece |
| 2 | Reloj adelantado 40 min (`page.clock.fastForward`) | descargas del catálogo: 1, 2, 3, 4 |
| 3 | Sin señal: contar, recargar, volver | reconocer y convertir sin red; diálogo al recargar; pantalla al reabrir sin red; Dexie y lista intactos; retoma con señal |
| 4 | Código compartido | qué producto muestra, si pregunta al servidor, entradas en Dexie; control: el servidor falso contesta 409 |
| 5 | 401 a media cuenta | cuántas veces pregunta, qué texto, qué se borra |
| 6 | «Atrás» directo y desde la app | sale sin preguntar / guard |
| 7 | Tamaño del catálogo y audio | entradas y bytes en Dexie, tiempo de bajar y guardar, estado del `AudioContext` (CDP `WebAudio`) |

⚠️ La prueba 6 tiene un tercer tramo («atrás» contestando «Aceptar») cuyo resultado no es concluyente (la historia
quedó en el mismo conteo después del «Cancelar» anterior); no se usa en esta ficha.
