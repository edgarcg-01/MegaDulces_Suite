# App del vendedor › Trabajo sin señal (la cola del teléfono y «Mi ruta»)

> `[VTK.19]`–`[VTK.24]`, `[VTK.26]`, `[VTK.29]`–`[VTK.33]` · 2026-11-16 a 2026-11-26 · 🧪 en código y probado, sin usarse en un teléfono real

## El problema

Una auditoría por lectura de `apps/vendor` (commit `aee639d`) señaló seis fallas del modo sin señal.
Antes de tocar cada una se confirmó en el código, y las seis se sostuvieron:

| # | Lo que fallaba | Consecuencia |
|---|---|---|
| `[VTK.19]` | La cola de tickets de ruta posteaba a `/route-tickets/...`; el controlador es `commercial/route-tickets` | Todo ticket guardado sin señal recibía 404 y moría a los 5 intentos. Además gastaba intento con cualquier falla (también sin señal). |
| `[VTK.20]` | `ngsw-config.json` traía `/api/route-tickets`, `/api/route-tickets?**` y `/api/commercial/pricing/**` | Reglas de caché que no cubrían ninguna ruta: daban a entender que esos datos estaban disponibles sin señal. |
| `[VTK.21]` | El sync de cada minuto sólo arrancaba con visitas pendientes | Un pedido o un ticket guardado sin señal no se subía hasta que llegara el evento `online` (que en el celular suele no llegar) o una visita nueva. |
| `[VTK.22]` | Los pedidos trataban el 500 como definitivo y gastaban intento con el 401 | Una sesión vencida a media ruta mataba los pedidos en 5 ciclos. |
| `[VTK.23]` | Ninguna cola filtraba por usuario | En un teléfono compartido, la vendedora B subía con su token (y firmaba como suyos) los pedidos, tickets, clientes y visitas que dejó la vendedora A, y su aviso de pendientes contaba los de A. |
| `[VTK.24]` | «Mi ruta» no tenía copia propia | Sin señal no había lista de clientes en la app instalada. En el navegador la cubría el service worker hasta 2 h, sin decir de cuándo era y sin distinguir usuario. |

## La solución

- **Una sola regla de qué falla gasta un intento** (`core/http/falla-de-sync.ts`), la que ya usaban las
  visitas: 401 = sesión vencida (se avisa con `sessionExpired$`, no gasta, deja de subir el resto); `0`,
  `408`, `429`, `500` y los 5xx de pasarela = transitoria (no gasta; tras 20 seguidas cuenta como
  permanente, para que un 500 que nunca se arregla termine visible como «muerto»); lo demás gasta. La
  usan los tickets y los pedidos.
- **Tickets:** URL corregida. La lectura del OCR se guarda en el ticket: si falla el guardado, el
  reintento no vuelve a subir la foto. El servidor ya rechaza con 409 un ticket repetido (corte,
  referencia o folio).
- **ngsw:** se QUITARON los tres patrones en vez de alinearlos. Alinear precios a `price-lists` con la
  estrategia `performance` serviría precios de hasta un día sin decir de cuándo son, y la caducidad del
  catálogo de precios es una decisión de negocio pendiente. Una prueba exige que cada patrón `/api/...`
  cubra una ruta real de la API.
- **El ciclo de cada minuto** cuenta en Dexie lo activo de todas las colas que el sync sube (visitas,
  pedidos, tickets, clientes, tiendas y ventas huérfanas). Lo «muerto» no lo dispara: espera el
  «Reintentar» del usuario.
- **Teléfono compartido:** se sube y se cuenta sólo lo que tiene el `userId` (el `sub` del JWT) de la
  sesión abierta (`cola-del-usuario.ts`). Lo de otra persona se queda intacto en el teléfono hasta que
  vuelva a entrar. Aplica también a lo que se VE: el aviso de pendientes, «Reintentar todo», el contador
  de tickets de Cierre de ruta y la lista de pedidos sin subir. **`[VTK.26]`** Y para que lo de otra
  persona no se quede ahí sin que nadie se entere, arriba de la app se avisa: «En este teléfono hay 3
  pedidos y 1 ticket de ruta sin subir de otra persona. Se suben cuando esa persona entre aquí con su
  usuario.» (decisión del 2026-11-16: avisar, sin tocar la API).
- **«Mi ruta» sin señal:** cada lectura con señal guarda en Dexie la cartera y los pedidos de hoy (los
  dos o ninguno), con llave por vendedor. Sin señal se pinta esa copia **sólo si es de hoy** (CDMX), con
  el aviso «Sin señal: es tu ruta como estaba a las 09:42. Lo que hagas ahora se ve aquí cuando vuelva la
  señal.» y un botón Reintentar. Una copia de **otro día** no se usa como ruta: debajo del error se ve
  **sólo como historial** (decisión del 2026-11-16), «Historial: tu ruta del dom 15 de nov, guardada a
  las 18:40», de sólo lectura (sin botones ni enlaces) y con cada estado en pasado («Pidió $1,520.50»,
  nunca «Pedido hoy»). Al volver la señal se va. Un error del servidor que no es falta de señal no se
  tapa con la copia.

## Lo que se agregó después (2026-11-23 a 2026-11-26)

- **`[VTK.29]` Lo que falla se dice.** El catálogo que no baja dice por qué y ofrece «Reintentar»; una sesión
  vencida regresa a la pantalla donde estaba la persona. Lo que falla se reporta a `POST /telemetry/portal`
  con `env=vendor`: la ruta va sin ids ni búsqueda, con tope de 30 por minuto.
- **`[VTK.30]` La ruta se guarda entera al iniciarla**: sin señal se abre cualquier cliente de la ruta.
- **`[VTK.31]` La visita sin señal no se pierde.** Se guarda en el teléfono y sube con su hora real. La API
  acepta `visited_at` y `ended_at` opcionales (nunca del futuro, hasta 72 h atrás); repetir la misma hora no
  duplica. Sin esos campos se comporta igual que antes.
- **`[VTK.32]` Las indicaciones para el surtidor viajan con el pedido**, y las pantallas se actualizan solas
  al volver la señal.
- **`[VTK.33]` La app cabe en celulares angostos**: buscadores, encabezado, carrito y menú «Más».

## Cómo se implementó

- `apps/vendor/src/app/core/http/falla-de-sync.ts` · `core/services/cola-del-usuario.ts` ·
  `modules/vendor/mi-ruta-copia.ts`: lógica pura, con sus pruebas.
- `OfflineSyncService` inyecta `AuthService` para saber quién tiene la sesión. Los métodos de
  `OfflineDatabaseService` que cuentan o reviven (`getEstadisticasOffline`, `revivirTodosMuertos`,
  `contarRouteTicketsPendientes`) piden el usuario como parámetro obligatorio: el compilador obliga a
  cada llamador a decir de quién.
- La copia de «Mi ruta» vive en la tabla `catalogos` (llave `mi-ruta:<userId>`), igual que la copia de
  precios del checador: sin versión nueva de Dexie.
- `VendorService.home()` salta el service worker con `ngsw-bypass` **como parámetro**. La API sólo acepta
  los encabezados `Content-Type, Accept, Authorization, X-Requested-With`: un encabezado propio fallaría
  el preflight de CORS en la app instalada.
- La API cambia sólo en `[VTK.31]` (hora real de la visita). Sin contratos ni migraciones.

## Cómo se probó

| Qué | Resultado |
|---|---|
| Pruebas nuevas (servidor y Dexie de mentira, sin red ni base): **79** | `falla-de-sync` 16 · `offline-sync.service` 30 · `ngsw-config` 8 · `cola-del-usuario` 3 · `offline-database.usuario` 5 · `mi-ruta-copia` 8 · `vendor-mi-ruta-sin-senal` 9 (el mensaje del commit `ea384b492` dice 19 para `falla-de-sync`: son 16) |
| Prueba negativa: cada arreglo roto a propósito, uno a la vez | 7 + 3 + 5 + 4 + 11 + 15 = **45 sabotajes, los 45 en rojo** |
| Suite completa del vendor | 495/495 |
| Tipos | `tsc` de la app y de los specs: 0 errores · `ngc` (plantillas): 0, con control (un error a propósito sí sale) |
| Compuertas | `lint-changed` sin errores en líneas nuevas · `lint-boundary-gate` verde · `check:templates` verde |

**NO MEDIDO:** nada de esto se vio en un teléfono real sin señal, ni en la app instalada (hoy no existe:
va en otro PR). Tampoco se midió en prod cuántos tickets o pedidos murieron
por estas fallas: lo que muere se queda en el teléfono y el servidor no lo ve.

## Lo que queda abierto

- **Clientes dados de alta sin señal** tienen la misma falla que tenían los tickets (cualquier falla gasta
  intento, incluso sin señal o con 401) y, al morir, no se cuentan en ningún aviso. No se tocó: no estaba
  en el alcance.
- **`tiendasPendientes` no guarda quién la creó**: no se puede filtrar por usuario sin cambiar el esquema.
- **`apps/view` tiene su propia copia** de `OfflineSyncService` con dos de estos defectos: el ciclo de cada
  minuto sólo mira visitas, y las visitas y ventas huérfanas no se filtran por usuario. No tiene colas de
  pedidos ni de tickets. Su `ngsw-config.json` trae el mismo `/api/commercial/pricing/**` muerto. No se
  tocó.
- **Decisiones de negocio pendientes** (no se tocaron): qué hacer cuando el token vence a media ruta sin señal; que sin señal no se bloquee por existencia (y
  `replaceLines`); cuánto dura la copia de precios. Lo que dejó en el teléfono alguien que ya no vuelve
  ya se avisa (`[VTK.26]`), pero sólo su dueña lo puede subir: hacerlo desde otra sesión pediría cambiar
  la API.
