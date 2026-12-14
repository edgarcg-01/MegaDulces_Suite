<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 327 KB, 5595 líneas, 124 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/GOTCHAS.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 137 | 147 | 1 | GOTCHAS y lecciones — conocimiento tribal del proyecto |
| 148 | 171 | 1 | 1. Multi-tenant / RLS (la trampa #1 del proyecto) |
| 172 | 205 | 2 | 2. Transacciones — el request entero va en UNA trx |
| 206 | 257 | 4 | 3. Migraciones Knex — la trampa que tumba el deploy |
| 258 | 314 | 4 | 4. Permisos / authz — agregar un permiso son 5 touch-points (y un PROYECTO nuevo, 6) |
| 315 | 366 | 3 | 5. Knex — gotchas de sintaxis |
| 367 | 378 | 1 | 6. Dinero |
| 379 | 402 | 2 | 7. Cron / timezone |
| 403 | 416 | 1 | 8. Verificar builds y tests (no te mientas a vos mismo) |
| 417 | 437 | 1 | 9. Git / workflow |
| 438 | 450 | 1 | 10. Arrancar la API en Windows |
| 451 | 466 | 1 | 11. Soft-delete — columna `activo` GENERATED |
| 467 | 492 | 1 | 12. TypeScript — `typescript` sigue en 6.0.3 aunque el latest sea 7.x |
| 493 | 541 | 3 | 13. Feeds on-prem — "tarea Running" NO significa que el feed corra |
| 542 | 556 | 1 | 14. Espejo de feeds a la réplica de pruebas (`FEEDS_MIRROR_URL`) |
| 557 | 574 | 1 | 15. `run-prod-feeds.js` — un step `[ruta, ...flags]` puede matar el modo entero |
| 575 | 616 | 3 | 16. Trampas chicas de los feeds on-prem (ya vividas) |
| 617 | 656 | 2 | 17. `DATABASE_URL_NEW` tiene DOS roles — y moverla calla el CDC |
| 657 | 680 | 1 | 18. Rotar `FEEDS_INGEST_KEY` deja ciegos a los consumidores WAL (y su alerta también) |
| 681 | 716 | 2 | 19. derive-no-copy tiene un GATE DE COSTO (no todo lo derivable puede ser vista) |
| 717 | 736 | 1 | 20. `MAX(texto)` para desempatar depende del COLLATION → el mismo importer da distinto por DB |
| 737 | 771 | 2 | 21. El ODS corre los timestamps +6h por un carril y no por el otro → filas DUPLICADAS |
| 772 | 824 | 3 | 22. El ODS conserva filas borradas aguas arriba (el poll es ciego a los DELETE) |
| 825 | 882 | 2 | 23. `loose: true` de swc: el PUT que devolvía 500 (y por qué `.swcrc` no lo arregla) |
| 883 | 961 | 4 | 24. El Postgres de oficina es COMPARTIDO y el password de un rol es del cluster |
| 962 | 1012 | 2 | 25. `DATABASE_URL` y `DATABASE_URL_NEW` tienen que ser la MISMA base física |
| 1013 | 1049 | 2 | 23. Repointear al ODS: "mismo SQL" NO implica "mismo plan" |
| 1050 | 1070 | 1 | 24. Reconciliar residuo del ODS por (tabla, SUCURSAL), nunca por el delta global |
| 1071 | 1102 | 2 | 25. Una columna que se llama `_cajas` puede no estar en cajas — cruzá magnitudes |
| 1103 | 1125 | 1 | 26. `WITH x AS (...)` que el planner inlinea: 30 s → 15 min |
| 1126 | 1147 | 1 | 27. Dos versiones del mismo importer escribiendo la misma tabla |
| 1148 | 1176 | 1 | 28. Una vista normalizada puede ser 1000× más lenta que la tabla cruda (btrim mata el índice) |
| 1177 | 1229 | 3 | 29. Hay DOS `knex_migrations` y el `search_path` te da la equivocada |
| 1230 | 1237 | 1 | correr knex (esas quedan como "completed", sólo corren las tuyas) |
| 1238 | 1288 | 3 | 30. "Proceso vivo" no es "feed vivo": el descubrimiento vacío que se cachea |
| 1289 | 1333 | 2 | 31. El folio se recicla: unir por folio filtrando fecha en UNA sola punta duplica |
| 1334 | 1391 | 4 | 32. `buf.clear()` después de un `await`: el CDC que perdía 2-7% de las filas todos los días |
| 1392 | 1441 | 3 | 32. REGLA: nunca hacer copias de tablas — siempre la tabla principal |
| 1442 | 1492 | 3 | 33. La bomba de calendario: la replicación lógica no replica DDL |
| 1493 | 1602 | 7 | 34. Un backtick en un comentario de `styles`/`template` rompe el build sin decir dónde |
| 1603 | 1650 | 2 | 33. Un rol dedicado "sólo lectura" tumbó producción porque el login SÍ escribe |
| 1651 | 1696 | 3 | 35. Un carril de ingesta con DOS dueños: el muerto pasa el healthcheck con el pulso del vivo |
| 1697 | 1741 | 2 | 36. La ingesta del ODS: tres saltos, y por qué el tercero no puede ser replicación lógica |
| 1742 | 1790 | 3 | 37. Un hueco en un contador NO es una fila perdida (y el centinela que estira el calendario) |
| 1791 | 1876 | 5 | 38. Un `ALTER TABLE` que ESPERA no es lento: encola a todos detrás de sí (y tumba el login) |
| 1877 | 1901 | 1 | 39. Correr un importer A MANO mientras existe su tarea programada: te lo matan a los 13 min |
| 1902 | 1975 | 4 | 40. `1fr` no baja de `min-content`: la pantalla que se sale del teléfono y **no** scrollea |
| 1976 | 2018 | 2 | 41. PrimeNG v22 **ignora `styleClass`** en `p-select` y `p-inputnumber` (108 usos sospechosos) |
| 2019 | 2070 | 3 | 42. Un header de seguridad puede matar una feature entera, y sólo se ve en producción |
| 2071 | 2193 | 5 | 43. §33 otra vez, pero sin calendario — y el `GRANT` que dice que sí y no hace nada |
| 2194 | 2236 | 3 | 37. Dark mode: los **alias** de token están congelados en su valor CLARO (`--border`, `--surface-card`, `--c-t |
| 2237 | 2269 | 2 | 44. `nx build` desde un git worktree compila el OTRO checkout (y el build sale verde) |
| 2270 | 2302 | 2 | 45. Un byte NUL dentro de un literal de string: el archivo se ve normal y `grep` lo llama binario |
| 2303 | 2325 | 1 | Un `node_modules` enlazado por junction hace que nx pruebe OTRO árbol (2026-09-10) |
| 2326 | 2370 | 3 | …y BORRAR ese junction con `Remove-Item` vacía el `node_modules` de TODOS (2026-09-11) |
| 2371 | 2388 | 1 | Un `computed()` que lee una propiedad plana se queda clavado (2026-09-10) |
| 2389 | 2440 | 3 | Un `ADD COLUMN` sobre una tabla de 50 filas encoló 11 sesiones de producción (2026-09-10) |
| 2441 | 2478 | 2 | 46. Cambiar `stdio: 'inherit'` por tubos rompe `close`, y el síntoma es un cuelgue de 10 minutos |
| 2479 | 2525 | 2 | 47. `dotenv.config()` imprime un banner a stdout — y contamina cualquier `$(node -e …)` |
| 2526 | 2561 | 2 | 48. ⛔ `git commit --amend` en este repo pisa el commit de OTRA sesión |
| 2562 | 2771 | 13 | 49. Un auto-ajuste que mide UNA vez es un bug diferido: se re-mide cuando cambia el INSUMO, no en "el momento" |
| 2772 | 2805 | 2 | 50. Un folio de Kepler NO identifica un turno: se reusa el mismo día en la misma caja |
| 2806 | 2819 | 1 | 51. `COMMENT ON` no acepta bind params |
| 2820 | 2939 | 6 | 52. ❌ REFUTADO — se midió la base de DESARROLLO y se publicó como incidente de producción |
| 2940 | 2975 | 2 | 53. En Windows, la CAJA de la letra de unidad decide si Angular compila tus tests |
| 2976 | 3001 | 1 | 54. Un signo de menor en un comentario CSS también rompe el archivo (hermano del §34) |
| 3002 | 3112 | 6 | 55. Una tabla que el POS publica y el espejo no escucha: el hueco que NINGÚN latido puede ver |
| 3113 | 3182 | 4 | 56. ⛔⛔ REFUTÁ TU PROPIA IDEA antes de escribir algo que cambie cómo opera el equipo |
| 3183 | 3260 | 3 | 57. Dos silencios de Nx: un `exclude` que no excluye y un comentario `//` que se come el JSON |
| 3261 | 3325 | 2 | 58. Un secreto pasado *adentro* del `RUN` sale impreso en el log de build |
| 3326 | 3374 | 2 | 59. Un diálogo sin botones: `pTemplate="footer"` dejó de proyectar en PrimeNG 22 |
| 3375 | 3510 | 7 | 60. La imagen de prod cargaba 618 MB de Angular que la api nunca requiere — y el `--chown` de un `COPY` costab |
| 3511 | 3545 | 2 | 61. `windowsHide` no es cosmético: 4 de 6 lectores del `.mdb` abrían consola en el escritorio |
| 3546 | 3602 | 3 | 62. `CI=true` × Nx Cloud: ~45–80 s de peaje POR CORRIDA, aunque no haya nada que compilar |
| 3603 | 3658 | 3 | 63. Arreglar que un control SE VEA no es arreglar que FUNCIONE — y un `computed()` sobre campo plano queda con |
| 3659 | 3699 | 2 | 64. Un latido atado al SINK: mudar cómo se embarcan las filas apagó la vigilancia, y el tablero quedó verde |
| 3700 | 3727 | 1 | 65. `ALTER SYSTEM` no hace nada, en silencio, sobre un parámetro que el compose pasa por `-c` |
| 3728 | 3801 | 5 | 66. El shadow del ODS es estado POR RÉPLICA, no por destino — y al mudar prod dio por enviado lo que nunca lle |
| 3802 | 3839 | 2 | 67. Postgres NO acepta parámetros ligados en `SET` — y el doble del test no lo ve |
| 3840 | 3897 | 3 | 68. `nx build` verde no dice NADA sobre si la app arranca — el grafo de inyección se resuelve al levantar el p |
| 3898 | 3944 | 2 | 69. Dos `SAVEPOINT` concurrentes sobre la misma transacción: `Promise.all` deja la medición ciega y filtra un  |
| 3945 | 3988 | 2 | 70. Una interfaz declarada a mano NO puede atrapar un desajuste de wire — y el spec tampoco, porque su fixture |
| 3989 | 4057 | 4 | 71. `knex.raw()` se come los `?` de una REGEX y los convierte en `$1`, `$2` — aunque no le pases bindings |
| 4058 | 4089 | 2 | 72. El gate de tipado es un comando APARTE: `tsc` y los dos `nx build` pasan en verde con violaciones adentro |
| 4090 | 4144 | 3 | 73. En LOCAL todos los websockets fallan: el proxy de dev enruta `/socket.io` y la app pide `/reports/socket.i |
| 4145 | 4186 | 3 | 74. Un `mv` sobre un archivo montado como *bind mount* desengancha el montaje PARA SIEMPRE — el contenedor sig |
| 4187 | 4264 | 6 | 75. `npm run migrate:new` sobre una base VACÍA no llega al final: se detiene en la migración 88, y otra vez en |
| 4265 | 4296 | 2 | 76. `diff -rq` SIGUE los symlinks: dos directorios "idénticos" pueden ser uno solo y catorce enlaces |
| 4297 | 4328 | 1 | 77. `git commit -- <ruta>` DESHACE un `git rm --cached` de esa misma ruta, y sale exit 0 |
| 4329 | 4369 | 2 | 78. Un commit de RESTAURACIÓN se lleva la autoría de cada línea que toca: el `git blame` posterior apunta a qu |
| 4370 | 4421 | 3 | 79. ⛔ Nada de Python — y el costo de que la regla viviera sólo en la memoria de UNA sesión |
| 4422 | 4477 | 3 | 80. ⛔⛔ Un ENSAYO que no usa el rol del que EJECUTA no ensayó nada — y `LEFT JOIN` convierte eso en `NULL` sin  |
| 4478 | 4515 | 2 | 81. ⛔ `updated_at` no dice cuándo cambió el dato: dice cuándo pasó el importer — y eso es el 91.4% del catálog |
| 4516 | 4583 | 4 | 82. ⛔⛔ `String(fecha).slice(0,10)` sobre una columna `date` da `"Wed May 27"` — y publicó una acusación de $18 |
| 4584 | 4663 | 4 | 83. ⛔⛔ Un corpus vectorial AUSENTE se ve EXACTAMENTE igual que «este producto no está en el catálogo» — 24 día |
| 4664 | 4726 | 3 | 84. ⛔⛔ Un shipper VERDE con `rows_affected = 0` puede ser que murió el ORIGEN, no la tubería — y el carril her |
| 4727 | 4756 | 3 | 85. ⛔⛔ Un parámetro DECORADO tipado con un nombre que también es un VALOR mata el arranque de la API — y todo  |
| 4757 | 4814 | 3 | 86. ⛔⛔ `doc_tipo + folio` NO identifica un cobro: el folio de camioneta es consecutivo POR UNIDAD — capturar u |
| 4815 | 4968 | 7 | 87. ⛔⛔ Un latido escrito por el CONSUMIDOR dice «ok» mientras el dato del productor está atascado — y mi propi |
| 4969 | 4978 | 2 | 88. ⛔⛔ `@Throttle({ default: … })` NO limita nada: los tiers se llaman `short`, `medium` y `long` |
| 4979 | 5024 | 3 | 89. ⛔⛔ Un documento CANCELADO en Kepler deja su aplicación VIVA en `kdm5` — quien suma `kdm5.c13` cuenta diner |
| 5025 | 5055 | 2 | 90. ⛔ `styleClass` en `p-inputicon` dibuja una lupa de 0 px, y `track i` sobre un esqueleto repite la llave (N |
| 5056 | 5087 | 4 | 91. ⛔ Seis trampas de HERRAMIENTA que no avisan — y las seis cobraron en el ciclo de Caducidades (2026-10-16) |
| 5088 | 5106 | 3 | 92. ⛔ Un índice de EXPRESIÓN sin `ANALYZE` no existe para el planificador — y la prueba que apaga `enable_seqs |
| 5107 | 5134 | 6 | 93. ⛔ `/api/health` en verde con la suite en blanco: el 404 que la CDN guarda durante un despliegue |
| 5135 | 5215 | 6 | 94. ⛔⛔ Una prueba escrita en el Kepler vivo es un documento REAL: la sucursal la ejerce en minutos y la Suite  |
| 5216 | 5260 | 3 | 95. ⛔⛔ Un pago a proveedor no se arregla por caso: se mide el cuadre de los libros, o el pago doble pasa entre |
| 5261 | 5316 | 4 | 96. ⛔⛔ Todo monto dice si lleva impuestos: una cifra sin base hace dudar del cobro y hace comprar de más |
| 5317 | 5357 | 3 | 97. ⛔ `CREATE OR REPLACE VIEW` sólo deja AGREGAR columnas al final — y un medidor que filtra por viewport absu |
| 5358 | 5389 | 2 | 98. ⛔ Una compuerta de trinquete no se mide con `grep`: el número que decide es el del script |
| 5390 | 5506 | 7 | 99. ⛔⛔ Un kernel nuevo bloqueó las SEÑALES entre procesos: PostgreSQL arranca, recupera y se queda dormido PAR |
| 5507 | 5508 | 1 | 1. ¿esta corriendo postgres, o solo el entrypoint? (sin `ps` en la imagen) |
| 5509 | 5510 | 1 | 2. ¿trabaja o duerme?  1 nucleo + 1 MiB = gosu colgado · 0 % + 0 disco = esperando una señal |
| 5511 | 5512 | 1 | 3. que dice el cluster de si mismo |
| 5513 | 5513 | 1 | 4. subir el detalle: sin esto el log NO dice nada entre «redo done» y el cuelgue |
| 5514 | 5518 | 1 |    -c log_min_messages=debug1   -> se ve «resetting unlogged relations», MultiXact… y ahí se corta |
| 5519 | 5568 | 3 | 100. ⛔⛔ El gasto (X-A-10) NO mueve la caja: deja un cargo por pagar, y «aplicado» no es «el dinero salió» |
| 5569 | 5627 | 4 | 101. ⛔⛔ `hasTable('esquema.tabla')` devuelve FALSE: la migración se salta a sí misma y dice OK |
| 5628 | 5641 | 1 | 102. ⛔ `jsonb_set(x, ruta, NULL)` devuelve NULL — y la columna NOT NULL truena (o, si admite NULL, se BORRA en |
| 5642 | 5669 | 2 | 103. ⛔⛔ `archive-async` de pgBackRest con Postgres como PID 1 del contenedor TUMBA la base |
| 5670 | 5690 | 2 | 104. ⛔⛔ Un `now()` en cada fila de una matvista hace que `REFRESH … CONCURRENTLY` la reescriba ENTERA |
| 5691 | 5715 | 1 | 105. ⛔⛔ Un build acotado a `nx affected` DEJA DE MIRAR un proyecto que ya no compila, y los commits siguientes |
| 5716 | 5717 | 1 | ¿el run construyó DE VERDAD el proyecto, o lo salteó por no estar afectado? |
| 5718 | 5731 | 1 | 0 = NO se midió. El verde de ese job no absuelve a `view`. |

<!-- INDICE-AUTO:FIN -->

# GOTCHAS y lecciones — conocimiento tribal del proyecto

> Cada entrada nació de un bug ya vivido (varios tumbaron producción). Léelo antes de tocar
> DB, permisos, migraciones o dinero. Si te pegas con algo nuevo no listado, **agrégalo aquí**
> en el mismo PR — este archivo es la memoria compartida del equipo.
>
> Fuente: consolidado de la memoria de trabajo con Claude (antes vivía solo en la máquina del lead).
> Los file:line pueden estar desactualizados — verificá contra el código actual antes de asumir.

---

## 1. Multi-tenant / RLS (la trampa #1 del proyecto)

Las tablas de `commercial.*`, `analytics.*` y `logistics.*` tienen **`FORCE ROW LEVEL SECURITY`** con policy
`USING (tenant_id = current_tenant_id())`. Sin el contexto de tenant seteado, `current_tenant_id()` es `NULL`
→ la policy devuelve **0 rows sin error**. Es invisible en logs: no hay excepción, solo un result set vacío.

**Síntoma:** un endpoint devuelve `[]` cuando debería tener data → **lo primero que hay que revisar.**

**Regla:**
- **Request handlers (controllers HTTP):** inyectar `TenantKnexService` y envolver cada operación en
  `.run(async (trx) => { ... })`. Eso abre transacción + `SET LOCAL app.tenant_id` (leído del
  AsyncLocalStorage que puebla el `TenantContextInterceptor`).
- **Cron cross-tenant** (sin contexto HTTP): inyectar `KNEX_NEW_DB_ADMIN` (corre como `postgres`, **bypassa RLS**).
  Solo para jobs internos que tocan a todos los tenants. **Nunca** exponerlo a un controller.
- **Cron scoped por tenant:** enumerar tenants con el admin y por cada uno abrir trx con `SET LOCAL app.tenant_id`.
- **Nunca** inyectar `KNEX_NEW_DB` (sin admin) en un controller sin `TenantKnexService.run()`.

**Conexión legacy (`KNEX_CONNECTION`, user `postgres`) bypassa RLS** → ahí el aislamiento por tenant
**no** viene de la policy: hay que filtrar `tenant_id` **explícito** en cada query. Cualquier query a
`role_permissions` (read o write) DEBE llevar `tenant_id`; un `.first()` sin él devuelve una fila arbitraria
de otro tenant.

---

## 2. Transacciones — el request entero va en UNA trx

Con `ENABLE_MULTITENANT=true`, el interceptor envuelve **toda request autenticada en una sola transacción**.
En Postgres, un error en cualquier statement **aborta la transacción entera**.

**Consecuencia:** un `try/catch` que **traga** un error de DB (23505, 42P01, etc.) y **sigue queryeando** en la
misma request tira `25P02` ("current transaction is aborted"). Y si no hay query posterior, el COMMIT hace
**rollback silencioso**: el usuario recibe 200 OK pero **nada se persiste**.

**Regla:** todo query opcional / best-effort dentro de una request va por **SAVEPOINT** (`trySavepoint` →
`ROLLBACK TO SAVEPOINT` sin abortar la trx), **nunca** `try/catch` pelado. Para audit logs que deben sobrevivir
al rollback: conexión separada con su propio `SET LOCAL app.tenant_id`.

⚠️ **Un `catch` POR ÍTEM no aísla nada — el que aísla es el savepoint** (3ª recurrencia, `[SN.22]` 2026-09-12).
`GET /users/me/work` mide ~15 colas y cada una tiene su propio `try/catch` que la declara en `no_medido` («esa
bandeja no respondió»). Eso *es* la feature (ADR-056). Pero dentro de la trx compartida la promesa es **falsa**:
un `42P01` real —`identity.position_responsibilities` no existe en `platform_test`, la base de la API de
desarrollo— se tragó en su catch y **las 14 mediciones siguientes murieron con `25P02`**, cada una reportando su
propio motivo como si fuera independiente. En pantalla: todo en «Sin medir», para todos los usuarios.
Dos reglas que salen de ahí:

- **El `catch` va SIEMPRE por FUERA del savepoint.** Si se atrapa adentro, el error no escapa, el savepoint se
  libera como si todo hubiera ido bien y el aislamiento queda de adorno.
- **Un `catch` que engorda una lista de "no medido" es peor que un error**, porque *parece* degradación
  controlada. Y el smoke se ponía **verde** con la respuesta vacía —menos aserciones, ninguna roja, 125→104
  checks— hasta que se agregó una aserción que **falla si dos o más fallas traen `25P02`**.

**Relacionado:** recrear una vista que la app consulta en caliente (`DROP+CREATE`, o incluso `CREATE OR REPLACE`)
invalida los planes cacheados de las conexiones vivas → `0A000 'cached plan must not change result type'` → si un
catch lo traga, `25P02`. Es transitorio (se cura al reciclar el pool) pero rompe operaciones en vuelo. Protegé el
dbWork con SAVEPOINT.

---

## 3. Migraciones Knex — la trampa que tumba el deploy

- **Nunca borrar / renombrar una migración ya aplicada.** El start de prod corre `knex migrate:latest`, que
  valida `knex_migrations` (registros) vs los archivos de la imagen. Un registro sin archivo →
  `"The migration directory is corrupt, the following files are missing: X"` → **crash loop → prod caída.**
- **Nunca insertar filas en `knex_migrations` a mano.** Mismo resultado si el archivo no está en el deploy.
  Para que una tabla exista en prod ya: correr solo `mig.up(knex)` (sin registrar). Cuando el archivo llegue a
  `main`, `migrate:latest` lo corre y el guard idempotente lo vuelve no-op.
- **Toda migración lleva guard idempotente al inicio:** `if (await knex.schema.hasColumn(...)) return;` /
  `hasTable`. Siempre.
- Si prod ya crasheó por un registro huérfano: `DELETE FROM knex_migrations WHERE name='<archivo>.js'`
  (borra el registro, **no** la tabla ni el archivo).
- **4 devs = timestamps que chocan.** Coordiná el nombre/timestamp de migraciones nuevas; no reordenar.
  Con 4 personas el riesgo sube, y no es teórico: el 2026-09-07 una migración de esta sesión nació con
  el MISMO timestamp que una ya aplicada en prod por otro dev (`…210000`) y hubo que renombrarla. **Antes
  de crear una migración, mirá `public.knex_migrations` en prod, no sólo el filesystem** — el archivo
  puede no existir en tu clon y la migración estar aplicada igual.
- ⛔ **Nunca AGREGARLE columnas a una migración ya aplicada.** Es la trampa hermana de la primera, y
  duele más porque **no avisa**: Knex no vuelve a ejecutar lo que tiene registrado, así que lo que le
  agregues después **no llega nunca** a las DBs donde ya corrió. Ser idempotente no salva — el problema
  no es que corra dos veces, es que **no corre**. Y el diff se ve perfecto: local y `platform_test`
  (donde el archivo corrió completo) quedan con las columnas, prod no, y nadie lo nota hasta que la
  pantalla truena.
  - **Vivido 2026-09-03 (`[RE.26.2]`):** `20260902160000` corrió en prod (batch 251) con 3 columnas; le
    agregué `folio_interno` + `folio_interno_ok` el mismo día. Toda la lista de `/compras/costo-por-compra`
    devolvió **500 · `42703 column "folio_interno" does not exist`**. Lo que se agrega después va en
    **archivo nuevo, siempre** (acá: `20260903120000`).
  - **La otra mitad, en el código:** un solo `existeCol('prov_score')` gateaba los 5. Si un grupo de
    columnas **puede llegar en otro despliegue, se prueba solo** — un probe compartido convierte un
    "falta una columna" en una pantalla caída. El guard existía justo para eso y no sirvió porque
    preguntaba por la columna equivocada.
  - Antes de dar por aplicada una migración, mirá **las columnas**, no el registro. Pero preguntale a
    `pg_attribute`, **no** a `information_schema.columns`: el `information_schema` **no lista
    MATVISTAS** (sólo tablas y vistas), así que sobre una matview devuelve cero filas y eso se lee
    igual que *"la columna no está"*. Vivido el 2026-09-07: el chequeo dijo que `mv_sellout_monthly` y
    `mv_kepler_sales_daily` no tenían `monto_neto` —su hermana `v_sellout_daily`, vista normal, sí
    aparecía— y la conclusión era re-aplicar una migración que arranca con
    `DROP MATERIALIZED VIEW … CASCADE` **en prod**. Con `pg_attribute`: 12/12 OK, ya estaba aplicada.

    ```sql
    SELECT a.attname FROM pg_attribute a
      JOIN pg_class k ON k.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = k.relnamespace
     WHERE n.nspname = 'analytics' AND k.relname = 'mv_sellout_monthly'
       AND a.attnum > 0 AND NOT a.attisdropped;
    ```

    Y el chequeo no termina en que la columna exista: **medí una invariante del dato**
    (acá `monto_neto <= monto`). Que la columna esté no dice que se haya poblado bien.

---

## 4. Permisos / authz — agregar un permiso son 5 touch-points (y un PROYECTO nuevo, 6)

Al agregar un valor al enum `Permission`, si no lo cableás en todos lados el endpoint tira
`403 "No tienes los permisos dinámicos necesarios"` para todo rol que no sea admin de plataforma (superadmin pasa siempre).

1. **Enum ÚNICO** `libs/contracts/src/authz/permissions.ts` (`[ID.28]`). Los archivos `permissions.ts` de
   `platform-core`, `apps/view`, `apps/vendor` y `apps/portal` son **re-exports de una línea**: no se editan.
2. **Gate del endpoint** con `@RequirePermissions(Permission.X)`.
3. **Guard de la ruta** en `app.routes.ts` con `permissionGuard(Permission.X)` — y si la ruta es el ÍNDICE de un
   proyecto, el `*HomeGuard` correspondiente en `core/guards/permission.guard.ts` tiene que poder mandar a
   alguien con esa clave a una pantalla que la acepte (`landing-guards.spec.ts` lo comprueba leyendo las rutas).
4. **`permission-meta.ts`** (label/description/category) + **`authz-tree.ts`** (para que aparezca como casilla en
   `/admin/roles`) — los dos en `libs/contracts/src/authz/`. Un permiso fuera del árbol es INVISIBLE: nadie lo
   puede otorgar ni revocar desde la UI. Lo vigila `database/tests/test-authz-route-coverage.js` [2].
5. **Frontend gating del botón:** `perms.has(Permission.X)` (`PermissionsService`; el god-mode va adentro).
   Nunca leer `auth.user()?.permissions` a mano: son dos fuentes para la misma pregunta.
6. **Sólo si es un PROYECTO nuevo** (prefijo de ruta con su propio `LayoutComponent`): darle casa en
   `libs/contracts/src/authz/suite-map.ts` — el mapa de espacios de la landing "Mi trabajo" (ADR-061). Sin casa,
   `suite-map.spec.ts` falla ("0 entradas primarias") y el proyecto no tiene puerta. La visibilidad de la puerta se
   DERIVA de los permisos de sus módulos con ruta: **no hay lista `anyOf` que mantener**.

> **Eran 6 hasta ADR-054 (2026-09-02), que retiró CASL.** El paso que decía *"Backend `ability.factory.ts` —
> AMBOS mapas `permissionToSubject` + `permissionToAction`"* ya no existe: **el archivo fue borrado.** El gate es
> lookup por **clave exacta**. Y desde `[ID.28]` **el enum es UNO**: la versión anterior de esta receta decía "hay 5
> copias, mantener en sync" y mandaba a un test con nombre equivocado (`test-newdb-authz-route-coverage.js`; el
> real es `test-authz-route-coverage.js`). Corregido en `[SN.5]` (2026-09-10).
>
> **`scripts/check-authz-tree.js` ya no existe** (borrado en `[SN.5]`): leía los shims re-export, contaba 0 claves
> y pintaba verde. Un gate que compara dos nadas siempre concuerda.

**El 5º paso no siempre es un botón: a veces el gate va a nivel CAMPO.** Cuando el endpoint es compartido con
otra operación legítima (el mismo `POST /users` da de alta personas y kioscos), un `@RequirePermissions` en la
ruta cierra las dos. Ahí el gate vive en el service y mira lo que el request PIDE — el precedente es
`assertCanAssignRole` / `assertCanSetDeviceSession` en `libs/trade/.../users.service.ts`, y
`checkCatalogManageAccess()` en `catalogs.controller.ts`. Un gate así necesita **tres** aserciones, no dos: el
403 sin la clave, el 201 con la clave, **y el 201 sin la clave para el request que no toca el campo gateado**.
Sin la tercera, un gate de ruta pasaría el test igual.

**El `RolesGuard` es EXACT-KEY** (`permissions[perm] === true`): un sub-permiso restrictivo (`COMPRAS_VALIDAR`)
NO lo hereda quien tiene el hermano amplio (`COMPRAS_GESTIONAR`). Eso permite separar "validar" de "gestionar".

**Rollout restrictivo** (que NO todos tengan): no lo pongas en el preset ni en seed → sin migración; se asigna a
mano en `/admin/roles`. **Rollout por-default a un rol existente:** backfill idempotente con
`permissions -> 'KEY' IS NULL` (NO el operador `?` de JSONB — knex no lo escapa). Correr solo el UPDATE contra
prod, sin registrar en `knex_migrations` (§3).

**Siempre después de otorgar un permiso: RE-LOGIN.** El permiso vive en el JWT armado al login; las sesiones
abiertas no lo ven hasta cerrar y volver a entrar. (El backend sí lo lee fresco vía permsCache TTL ~30s.)

**Regla dura de vistas:** cada vista debe ser 100% funcional con SUS permisos — incluidos los endpoints que
**llenan sus filtros** (lookups de sucursal, marca, proveedor…). Un lookup compartido entre varias vistas usa
`@RequireAnyPermission(...)`, no el permiso de una sola. Probar con un **rol de permiso mínimo**, no con admin
(`manage:all` oculta el bug). **Nunca** tragar el 403 de un lookup con `error: () => undefined` → parece "sin
datos" cuando es "sin permiso".

---

## 5. Knex — gotchas de sintaxis

- **`?` literal dentro de `knex.raw()`** se interpreta como placeholder de binding, aunque esté entre comillas SQL
  → `42P18: could not determine data type of parameter $1` → 500. Ej: `raw("COALESCE(x,'?')")` revienta.
  No pongas `?` en literales; los bindings reales van como `raw('col ILIKE ?', [val])`.
- ⛔⛔ **Y tiene un SEGUNDO síntoma, que no revienta: el `?` ENTRE COMILLAS se sustituye en silencio
  y produce SQL válido pero distinto.** Medido el 2026-10-14 en `[VEC.8.2]`, y costó **tres corridas
  fallidas en producción (~4 h) y cuatro diagnósticos equivocados**. La definición de
  `analytics.mv_new_products` declara la unidad desconocida con un literal `'?'` —el marcador de
  ADR-056— y lo hace **nueve veces**:

  ```sql
  COALESCE(k.unidad, '?'::text) AS unidad,                               -- en el SELECT
  GROUP BY k.tenant_id, k.sku, k.plaza, (COALESCE(k.unidad, '?'::text))  -- en el GROUP BY
  ```

  Knex numeró los nueve `?` y entregó `'$5'` arriba y `'$6'` abajo. Para Postgres son **dos
  literales de texto perfectamente válidos** —ningún `42P18`, ninguna ambigüedad de tipo— pero ya
  **no son la misma expresión**, así que el `GROUP BY` dejó de cubrir al `SELECT` y la base
  respondió, con toda la razón:

  ```
  column "k.unidad" must appear in the GROUP BY clause or be used in an aggregate function
  ```

  ⭐ **Un error de la base puede estar describiendo lo que tu capa de transporte le entregó, y no lo
  que vos escribiste.** Cuatro veces busqué la causa del lado de Postgres (round-trip de
  `pg_get_viewdef`, `search_path`, el modo *pretty*, una dependencia plpgsql invisible para
  `pg_depend`): las cuatro refutadas, porque ninguna lo era.
- ⛔ **El escape documentado `\\?` NO funciona** — se probó antes de confiar en él, contra prod con
  **knex 3.2.7**, sobre `SELECT COALESCE(NULL, '?'::text) AS a, COALESCE(NULL, '?'::text) AS b`:

  | forma | resultado |
  |---|---|
  | `raw(sql)` | `{"a":"$1","b":"$2"}` ← se come el literal |
  | `raw(sql, [])` | FALLA `Expected 0 bindings, saw 2` |
  | `raw(sql)` con `\\?` | `{"a":"$1","b":"$2"}` ← **el escape no surte efecto** |
  | cliente `pg` directo | `{"a":"?","b":"?"}` ← el único que respeta el texto |

  ⇒ **Cuando el SQL es AJENO —una definición deparseada con `pg_get_viewdef`, un `indexdef`, un
  `COMMENT`— no lo mandes por `knex.raw()`.** Ese texto no es tuyo y puede traer cualquier carácter;
  va por un cliente `pg` dedicado, que manda el texto tal cual. Knex se queda para las consultas que
  vos escribís, donde `?` es lo que debe ser.
- ⚠️ **Validá los queries de knex ejecutándolos VÍA KNEX**, no con `pg` directo ni con `psql`: el bug
  del `?` sólo aparece por knex. ⭐ **Esta línea ya estaba escrita acá y la violé igual**: las cuatro
  pruebas aisladas de `[VEC.8]` —recrear la matvista, poblarla, llamar a la función plpgsql, agregar
  los índices— se corrieron **todas por `psql`**, y **todas pasaron**, mientras la corrida real
  seguía fallando. *Una regla escrita no sirve si la prueba que hacés no la ejerce.*
- Operador `?` de JSONB en knex.raw → mismo problema; usá `permissions -> 'KEY' IS NULL`.

---

## 6. Dinero

Los `numeric` de Postgres llegan como **STRING** por JSON. `String.prototype.toLocaleString('es-MX',
{ style:'currency' })` **ignora** las opciones de currency → sale sin `$` ni comas. Un `Number` sí las respeta.

**Regla:** todo helper de dinero coerciona primero:
`(Number(v ?? 0) || 0).toLocaleString('es-MX', { style:'currency', currency:'MXN', maximumFractionDigits:0 })`.
Nunca `(v || 0).toLocaleString(currency)` con `v: number` declarado — el tipo miente, en runtime es string.
Cantidades / piezas NO son dinero → `| number` sin `$`.

---

## 7. Cron / timezone

El contenedor de prod corre en **`TZ=America/Mexico_City`** (no UTC). Un `@Cron('0 0 3 * * *')` **sin** `timeZone`
usa la hora local del proceso = MX. Los crons viejos escritos asumiendo UTC (`'0 0 9' = 3AM MX`) disparan a las
**9 AM MX** — 6h tarde, en hora pico, y llegaron a tumbar la API (pool saturado → 504/502).

**Regla:** todo `@Cron` con hora fija lleva `{ timeZone: 'America/Mexico_City' }` y la hora en wall-clock MX.
Los intervalos (`*/5`, `*/15`) no dependen de TZ. Escaloná los batches pesados de madrugada.

**Verificado en prod (2026-08-26), porque es fácil sacar la conclusión al revés.** `vehicle-witness-audit`
declaraba `@Cron('0 25 4 * * *')` **sin** `timeZone` y sus 581 hallazgos `vehicle_stop_no_capture` se crean a las
**04:25 MX / 10:25 UTC**: dispara a la hora que dice. La TZ del proceso la fija el
[`Dockerfile`](../Dockerfile) (`ln -sf .../America/Mexico_City /etc/localtime` + `TZ=America/Mexico_City`; igual
en `Dockerfile.worker`). O sea: **un cron sin `timeZone` NO está corriendo 6h corrido hoy** — el corrimiento de
6h es el de un cron *escrito asumiendo UTC*, que es otra cosa. Antes de "arreglar" un `@Cron` sin `timeZone`,
comprobá a qué hora escribe de verdad (`created_at AT TIME ZONE 'America/Mexico_City'` en la tabla que puebla).

**¿Y entonces por qué pinearlo?** Porque el comportamiento correcto depende de una línea del Dockerfile: si
alguien saca el `TZ`, los crons pineados siguen bien y los que no, se corren 6h en silencio. El `timeZone`
explícito pone la intención en el código, no en el entorno. Al 2026-08-26 quedan pineados los 4 que faltaban
(`cleanOldPhotos`, `pod-geo-audit`, `vehicle-witness-audit`, `trip-builder-scanner`).

---

## 8. Verificar builds y tests (no te mientas a vos mismo)

- **Nunca pipear `nx build` a `tail`/`grep`.** El exit code que ves es el del pipe (tail/grep casi siempre
  salen 0), NO el de nx. Un build FALLIDO reporta "exited with code 0" → commiteás código roto. (Pasó:
  commit `553d1704` shippeó con `NG8002`/`TS2339` reales.) Corré `npx nx build <proj> --skip-nx-cache` **sin
  pipe** y leé el output buscando `Successfully ran target build` y que no haya `NG8002`/`error TS`/`ERROR in`.
  (`NG8113 ... is not used` son warnings inofensivos.)
- **La regression suite es la fuente de verdad de "cerrado", no las notas.** Antes de declarar una fase verde,
  corré `npm run regression`. Docs/tracker de >3 días atrás no son confiables (una vez reportaban 19/19 y al
  re-correr salieron 12/19).
- El happy-path con `superoot` (`manage:all`) oculta bugs de permisos. Probá con un rol de permiso mínimo.

---

## 9. Git / workflow

- **Nunca `git add -A` / `git add .`** en este repo: el working tree suele tener trabajo concurrente sin
  commitear + dumps SQL grandes sueltos → barrés archivos ajenos y binarios gigantes a tu commit. Stageá
  **paths explícitos**.
- Deshacer un commit con archivos de más: `git reset --mixed HEAD~1` → re-stagear solo lo tuyo → re-commitear.
- Commiteá tu trabajo verde **de inmediato** con paths explícitos, aunque sea a mitad de tarea. (El entorno tiene
  automatización de git que a veces **revierte** lo no commiteado.)
- Flujo de equipo: rama por feature + PR + review + CI verde. `main` protegida. Ver [ONBOARDING.md](../ONBOARDING.md) §8.
- ⛔ **`git checkout -b mi-rama origin/main` + `git push` apunta a `main`.** Este repo tiene
  `push.default = upstream`, y crear la rama así le deja `origin/main` como upstream → **el push resuelve el
  destino al upstream, no a una rama con tu nombre**. Pasó el 2026-08-26: `git push -u origin fix/cron-timezone-explicit`
  respondió `! [remote rejected] fix/cron-timezone-explicit -> main (protected branch hook declined)`. Lo único que
  lo frenó fue la protección de `main`.
  **Cómo evitarlo:** creá la rama sin upstream (`git switch -c mi-rama` estando en el commit base, o
  `git branch --unset-upstream` después), o pusheá siempre con refspec explícito:
  `git push -u origin mi-rama:refs/heads/mi-rama` — con `src:dst` el `push.default` no participa.
  Si ya te pasó, no hay daño: el hook rechaza antes de escribir.

---

## 10. Arrancar la API en Windows

`nx serve api` (`npm run api`) falla en Windows con `spawn ENAMETOOLONG` (la línea de comando excede el límite).
Usar:
```
npx nx build api && node dist\apps\api\main.js
```
Boot OK cuando loguea `Nest application successfully started`. El puerto es **3334 fijo** (ignora `PORT=`).
Un proceso viejo del API queda **stale** (no recarga código nuevo) → endpoints nuevos dan 404 aunque el build
esté verde → reiniciá el proceso. `npm run api:dev` (node --watch) también evita el ENAMETOOLONG con auto-recarga.

---

## 11. Soft-delete — columna `activo` GENERATED

En el schema multi-tenant, 12 tablas de `public.*` (`catalogs`, `zones`, `visits`, `daily_captures`,
`role_permissions`, `scoring_*`, `exhibitions`, `exhibition_photos`, `rubric_levels`, `daily_assignments`)
tienen `activo BOOLEAN GENERATED ALWAYS AS (deleted_at IS NULL) STORED`. **Solo se puede LEER, no escribir.**
Un `insert/update({ activo: ... })` tira error → bug silencioso.

- Soft-delete: `.update({ deleted_at: knex.fn.now() })`.
- Reactivar: `.update({ deleted_at: null })`.
- Filtrar activos: `.whereNull('deleted_at')`.

Las tablas con `activo` **real** (no GENERATED) — `users`, `stores`, `tenants`, `brands`, `products`, todas las
`commercial.*` y `logistics.*` — usan el write tradicional `.update({ activo: false })`.

---

## 12. TypeScript — `typescript` sigue en 6.0.3 aunque el latest sea 7.x

TypeScript 7 es el compilador reescrito en **Go**. **No se puede** subir el `typescript` del workspace:
el paquete `typescript@7` ya no exporta la API JS del compilador (sus `exports` son `.` → `lib/version.cjs`
y `./unstable/*`), y **Angular AOT, `ts-jest` y el lint tipado consumen esa API**. Los peers lo bloquean
explícitamente:

| Paquete | peer `typescript` |
|---|---|
| `@angular/compiler-cli` 22.x | `>=6.0 <6.1` |
| `ts-jest` 29.x | `>=4.3 <7` |
| `typescript-eslint` 8.x | `>=4.8.4 <6.1.0` |

`6.0.3` es el último de la línea 6.x — no hay nada que bumpear. Se reevalúa cuando Angular libere soporte.

**Lo que sí corre hoy:** `npm run typecheck:fast` = `tsgo` (mismo compilador Go, paquete
`@typescript/native-preview`, bin `tsgo` → **no choca** con el bin `tsc` de TS 6) sobre
[`tsconfig.ts7.json`](../tsconfig.ts7.json). Cubre api + libs de backend (3,524 archivos): **~15 s vs ~35 s**
del `tsc` actual, 0 errores, exit code correcto (1 si hay error) → usable en CI. **No participa de ningún build.**

`tsconfig.ts7.json` es standalone a propósito: TS 7 **removió `baseUrl`** (`TS5102`) y exige `paths`
relativos (`./libs/...`, si no `TS5090`), así que no puede extender `tsconfig.base.json`. Si cambian los
`paths` de la base, replicarlos ahí.

---

## 13. Feeds on-prem — "tarea Running" NO significa que el feed corra
> ⚠️ **Actualizado 2026-09-11.** Esta sección describe el mundo de las **tareas de Windows en
> `.249`**, que hoy sólo aplica a los **3 carriles de Wincaja** y al respaldo (Fase VL.5/VL.6). Los
> otros 13 carriles corren en el servidor Linux `md` como contenedores — ver
> [`ops/README.md`](../ops/README.md).
>
> **La lección NO caducó, cambió de disfraz.** En `md` el equivalente exacto de "tarea Running" es
> **`docker inspect` diciendo `healthy`**, y volvió a morder el mismo día de la mudanza: el
> `store-poller` quedó colgado 6 min en un `client.end()` contra una sucursal (socket en
> `FIN_WAIT1`), con el proceso vivo, el log mudo y el contenedor rotulado `healthy` — porque su
> healthcheck heredado salía por la rama "no se evalúa". Lo encontró un humano, no el sistema.
> **El veredicto no es el rótulo del supervisor: es el latido de ENTREGA en `analytics.cron_runs`
> de prod** (ADR-053). Y un veredicto sin brazo tampoco sirve: el brazo es el servicio `autoheal`.


Los loops del CDC del ODS (`\Tienda\OdsLiveLoop`, `\Tienda\OdsFullMirror`) son un `.cmd` con `:loop` que
relanza `node` cada iteración. Si el `node` se cuelga, **la tarea sigue en `Running` y el proceso sigue
vivo** — se ve todo sano y no se está replicando nada. Pasó: 2 días congelado (24-ago 05:18 → 26-ago),
con `kepler_ods` viejo en prod y con él **toda la capa derive-no-copy** que cuelga de ahí.

**La señal real es el `mtime` del log, no el estado de la tarea ni el proceso:**

```bash
ls -l --time-style=+%Y-%m-%d_%H:%M /c/KeplerRunner/logs/*.log     # ¿cuál se quedó atrás?
```

Confirmación: si el proceso lleva minutos vivo con ~0s de CPU, está colgado, no trabajando.

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'replicate-ods-live' } |
  ForEach-Object { "pid={0} arrancado={1:HH:mm} cpu_s={2}" -f $_.ProcessId, $_.CreationDate, [math]::Round($_.UserModeTime/1e7) }
```

**Arreglo:** matar el `node`. El `:loop` del `.cmd` sigue vivo esperándolo → arranca pasada nueva solo.
No hace falta reiniciar la tarea.

**Frescura del lado destino** (lo que hay que mirar para saber si prod está al día):

```sql
SELECT count(*) FROM kepler_ods._sync_status WHERE last_push_at > now() - interval '10 min';
```

Ojo con dos cosas al diagnosticar:
- El `FeedGuardian` **no** cubre estos loops (vigila los modos de `run-feeds.cmd`), así que nadie avisa.
- `{"code":404,"message":"Application not found"}` es el **edge de Railway**, no `feeds-ingest` (la app
  responde `{"error":"not found"}`). Para saber si la app está viva: `POST /ingest/raw-upsert` sin key
  debe dar **401**; un 404 ahí sí es la app caída.

## 14. Espejo de feeds a la réplica de pruebas (`FEEDS_MIRROR_URL`)

`lib/sink.js` puede aplicar cada changeset a una **segunda** DB además del destino primario (una lectura
del origen local → dos destinos). Hoy: `192.168.0.245:5432/platform_test` (estructura de prod, sin data).

- Se prende con `FEEDS_MIRROR_URL` en `.env` (cubre los loops del ODS, que sí cargan dotenv) y en
  `C:\KeplerRunner\run-feeds.cmd` (para `import-branch-stock-live` / `-goods-receipts` / `-purchase-docs`,
  que **no** cargan dotenv — y así debe quedar: con dotenv, una corrida manual apuntaría a la copia stale
  de `localhost:5433` en vez de fallar).
- Es **best-effort**: si el espejo falla, el feed primario sigue igual. Quitar la env = rollback total.
- Al agregar un `Client` de pg de larga vida a un importer, **`unref()` el socket** o el proceso no termina
  nunca (los importers cierran con `process.exitCode`, no `process.exit()`) → ver gotcha #13.
- Solo replica **hacia adelante**: el watermark ya viene avanzado, la réplica no tiene historia.
- Smoke: `node database/importers/_smoke-sink-mirror.js` (7 aserciones, no toca prod).

## 15. `run-prod-feeds.js` — un step `[ruta, ...flags]` puede matar el modo entero

Una entrada de `STEPS` puede ser una ruta **o** `[ruta, ...flags]`. El archivo tiene `pathOf(entry)`
para eso, pero cualquier función que use la entrada cruda con `path.basename()` tira
`ERR_INVALID_ARG_TYPE` **antes de correr el primer paso** → el modo completo muere al arrancar.

Ya pasó: el commit que agregó el primer step-array (24-ago-2026) dejó el **`nightly` de prod sin
correr el 25 y el 26** — dos noches sin `sales_daily`, `import-margin`, `sales_monthly`,
`inventory-health`, `reorder-policy` ni DRP. Nadie se enteró: el runner sale con código ≠ 0 pero
**nada mira el resultado del nightly**.

Al tocar `STEPS` o cualquier helper que lo recorra: **siempre `pathOf(s)`**, nunca la entrada cruda.
Y para verificar que un modo arranca, alcanza el dry-run (sin `--apply`):

```bash
node database/importers/kepler/run-prod-feeds.js <modo> | head -3
```

## 16. Trampas chicas de los feeds on-prem (ya vividas)

- **`psql.exe` escribe CRLF.** Un `psql -tAc "select relname …" > lista.txt` deja `\r` pegado a cada
  nombre; después `pg_dump -t` "no encuentra tablas" y el `TRUNCATE` dice "no existe la relación".
  Pasar siempre por `tr -d '\r'`.
- **⛔ `_row_hash` NO es identidad: no sobrevive una re-lectura.** En el espejo crudo de Wincaja las
  tablas SIN PK natural escriben con `ON CONFLICT (_row_hash) DO NOTHING`, y es tentador leer eso
  como "re-leer es idempotente". **No lo es.** Medido el 2026-09-07: al agregar una ventana de
  solape al carril incremental, 5,401 filas ya presentes se INSERTARON de nuevo — y las 10,802 filas
  de los grupos duplicados tenían **10,802 hashes DISTINTOS**. O sea el hash de la misma fila cambia
  entre pasadas, así que el `DO NOTHING` nunca dispara. Ese conflict target sólo funciona bajo el
  supuesto de que el movimiento es **inmutable y se lee UNA vez** (append-only estricto).
  **Consecuencia:** el remedio para una fuga del carril incremental **no** es un solape de lectura.
  Wincaja sí edita: el documento `C960007665` (w32, 28-ago) recibió 2 líneas por **$3,748.16**
  después de que el watermark pasó su `Consecutivo` → invisibles para siempre. El remedio correcto
  es la **recarga por corte** del carril histórico (`import-wincaja-hist.js`, `DELETE` por
  `_dataset` + reinsert = idempotente **por construcción**, no por suerte), agendada como
  reconciliador. `DetallesMovAlmacen` no tiene columna de número de línea, así que `(Consecutivo,
  Articulo)` puede repetirse legítimamente dentro de un ticket → no hay clave natural que permita
  convertirlo en `DO UPDATE`.
  Para auditar duplicados de este tipo: agrupar por `(Consecutivo, Articulo, CantidadRegular,
  ValorVenta)` y contar `> 1`; el piso legítimo medido en toda la historia previa de `w32` es **4
  grupos**. Y ⚠️ **no comparar contra `hNN` sin mirar la fecha del corte**: `hNN/Actuales` es un
  SNAPSHOT, así que los tickets posteriores aparecen sólo en el vivo y simulan duplicados.
- **RESUELTO 2026-09-07 — las 7 réplicas lógicas siguen la MISMA convención `kepler_md_XX`.**
  Hasta esa fecha la rama 03 vivía en `kepler_pilot` (nombre del piloto original) y coexistía con un
  `md_03` **congelado el 15-jun** que nadie escribía ni leía: **dos bases con nombre de la 03, una
  viva y una muerta**, y usar la equivocada daba data de tres meses atrás **sin ningún error**. Se
  renombró `kepler_pilot` → `kepler_md_03` y se soltó el sobrante (2,472 MB).
  Lección que deja: la excepción de nombre estaba copiada a mano en **nueve** archivos
  (`localDbName()` duplicado), así que "cosmético" costó nueve ediciones más un rebuild de imagen.
  Si vuelve a hacer falta un nombre fuera de convención, que viva en **un solo** resolvedor
  compartido — mismo criterio que `v_warehouse_box_factor` para el factor de caja.
- **`sslmode=no-verify` no existe en libpq.** Es cosa de node-postgres. Para `psql`/`pg_dump` contra
  el proxy de Railway va `sslmode=require`.
- **Editar un `.cmd` que está corriendo** corre el offset de lectura de `cmd.exe` y puede hacerle
  ejecutar un fragmento partido. Si el cambio es un reemplazo de **igual largo** (p. ej. rotar una
  key por otra del mismo tamaño) no se mueve ningún byte y es inofensivo. Si cambia el tamaño:
  detener la tarea, editar, arrancar.
- **`session_replication_role = replica`** (como superuser) apaga triggers y chequeo de FK — sirve
  para cargas masivas sin pelear el orden entre tablas. Lo que **no** apaga son los índices UNIQUE.

## 17. `DATABASE_URL_NEW` tiene DOS roles — y moverla calla el CDC

Esa var significa dos cosas distintas según quién la lee:

| Quién | Para qué la usa |
|---|---|
| API (`new-database.module.ts`) | conexión **admin** (`KNEX_NEW_DB_ADMIN`, REFRESH de MVs) |
| `knexfile-newdb.js` | destino de las **migraciones** |
| `replicate-ods-live.js` / `ods-cdc-wal.js` | **BASE de la FUENTE**: de ahí derivan `kepler_md_XX` (los replicas lógicos del contenedor `:5433`) |

⚠️ **Dónde está ese `:5433` desde el 2026-09-11:** en el servidor Linux **`md` · 192.168.0.222**,
no en la máquina de escritorio `.249` — la fuente se mudó con los carriles, como una unidad
(ADR-060). En `md` los contenedores la alcanzan por la red de Docker y los devs por
`192.168.0.222:5433`. Ver [`ops/README.md`](../ops/README.md) §6.

⭐ **Y por eso el latido NO usa esta variable.** `ODS_HB_URL` (con `FLEET_DB_URL` de respaldo) es
una var propia justamente para que el latido viaje a **prod** y no a la fuente: un latido escrito
en el contenedor de réplicas es invisible para el tablero, que vive en prod — el modo de falla
exacto que la Fase OBS existe para eliminar.

Ese tercer uso es la trampa. Si dev mueve `DATABASE_URL_NEW` para apuntar la app a otra base
(p. ej. la réplica de pruebas en `.245`), el CDC se va a buscar los replicas al server equivocado
y **se calla**: loguea `no conecta — skip` por rama y la pasada termina "bien" sin shipear nada.
`kepler_ods` en prod se congela en silencio y con él toda la capa derive-no-copy.

**Desde 2026-08-26 la fuente tiene env propia: `ODS_SOURCE_BASE`** (fallback a `DATABASE_URL_NEW`
por compatibilidad). Está fijada explícitamente en `run-ods-live-loop.cmd`,
`run-ods-full-mirror.cmd`, `run-ods-loop.cmd` y en `ecosystem.cdc.config.js` — ahí **sin** fallback
a `DATABASE_URL_NEW`, porque heredarla reintroduce la trampa.

Al mover la app a otra base, mover **las dos**:

- `DATABASE_URL_NEW_RUNTIME` → rol **`app_runtime`** (con RLS). NUNCA `postgres`: el runtime tiene
  que ejercitar RLS o los bugs de aislamiento entre tenants no aparecen en dev.
- `DATABASE_URL_NEW` → rol `postgres` (admin: migraciones + REFRESH MV).

Y verificar que el rol `app_runtime` existe **con la contraseña correcta** en el server destino: en
`.245` existía con una contraseña vieja del snapshot de junio y ninguna credencial de la máquina
servía. Sin eso el API no arranca contra esa base.

## 18. Rotar `FEEDS_INGEST_KEY` deja ciegos a los consumidores WAL (y su alerta también)

Los 7 `cdc-wal-XX` de PM2 heredaban la key **del shell del operador** al momento de
`pm2 start`. Al rotarla (Railway + los `.cmd` de KeplerRunner) esos procesos siguen con la
vieja en memoria → **`HTTP 401` en cada flush, cada 3 segundos**, con `pm2 ls` diciendo
`online`. Vivido el 2026-08-26.

Lo que lo vuelve traicionero: **el latido de esos consumidores viaja por el MISMO sink**. Si el
sink no autoriza, tampoco late — el dead-man's switch de Salud BD (`cdc_wal_00..06`) se queda
mudo exactamente cuando hace falta. Un sensor que depende del canal que vigila no sirve.

**Al rotar la key, la lista completa es:**

1. Railway (`railway variables -s feeds-ingest --set …`).
2. Los `.cmd` de `C:\KeplerRunner` (6 archivos). Generá la key nueva **del mismo largo** que la
   vieja: el reemplazo no mueve bytes y editar un `.cmd` en ejecución deja de ser riesgoso.
3. `.env` del repo (`FEEDS_INGEST_KEY`) — de ahí la lee `ecosystem.cdc.config.js`.
4. **`pm2 restart cdc-wal-00 … cdc-wal-06 --update-env`** + `pm2 save` (si no, un reboot
   resucita con la vieja).
5. Verificar: que los `*-error.log` de PM2 dejen de crecer **y** que `analytics.cron_runs`
   muestre `cdc_wal_0*` con `updated_at` fresco. Lo primero solo no alcanza.

`ecosystem.cdc.config.js` ahora carga el `.env` del repo y **lanza** si la key falta: fallar al
arrancar es mucho mejor que 7 procesos logueando 401 en silencio.
## 19. derive-no-copy tiene un GATE DE COSTO (no todo lo derivable puede ser vista)

La regla "todo lo derivable sale del ODS" necesita un calificador: **derivable Y barato de derivar
por query**. Medido en prod el 2026-08-26 sobre `analytics.stock_movements`, el mismo derive que el
importer corre server-side, pero como vista:

| query (almacén con 57,933 líneas en 120d) | tabla | vista derivada |
|---|---|---|
| agregado x producto, 1 almacén, 30d | 259 ms | **133,807 ms** (517×) |
| drill-down por folio | 154 ms | 13,734 ms (89×) |
| serie diaria, 1 almacén, 30d | 239 ms | 61,910 ms (259×) |
| tipos de documento, 1 almacén, 120d | 542 ms | **timeout (>180 s)** |

**Por qué:** el join a `kdm2` va envuelto en `btrim()` y casts (`(l.c4)::int`) → ningún índice
aplica; y `warehouse_id`/`product_id` **nacen del join** (con `commercial.warehouses` y
`catalog.products`), así que el filtro del consumidor no baja al scan del ODS. Los ~1.9 GB de esa
tabla no son copia redundante: son una **proyección indexada**. Reproducí la medición con
[`database/scripts/bench-ods-derive-stock-movements.js`](../database/scripts/bench-ods-derive-stock-movements.js)
antes de proponer el refactor otra vez.

**Corolario contra-intuitivo:** las tablas grandes son grandes *porque* son caras de derivar. Los
candidatos reales a vista son los **chicos** (miles de filas, lookups puntuales), no los GB.

**Segundo filtro, antes del costo: ¿cuántos escritores tiene la tabla?** Varias `analytics.*` que
parecen espejo de Kepler son **uniones**: `stock_movements` = Kepler + Wincaja (`source_branch LIKE
'W%'`, y Wincaja vive en otra DB) + re-derivación por bloques de `services/feeds-ingest`;
`gl_polizas`/`gl_poliza_lines` = Kepler + ContPAQi (columna `source`). Una vista solo puede cubrir
la mitad que sale del ODS.

**Y si la tabla está en un schema con RLS, el filtro de tenant se muda ADENTRO de la vista.** Una
vista no hereda RLS. `finance.kepler_accounts` tenía RLS forzada con `tenant_id =
current_tenant_id()` y su lector (CB.13) **no filtra tenant** — confía en la policy. Al convertirla
(mig `20260826190000`) el `WHERE tenant_id = current_tenant_id()` va dentro de la vista: mismas
semánticas (sin tenant en sesión → 0 filas) y el smoke lo verifica *como superusuario*, a quien la
RLS no aplicaría.

## 20. `MAX(texto)` para desempatar depende del COLLATION → el mismo importer da distinto por DB

`import-kepler-accounts.js` resolvía "¿cuál de los N nombres de esta cuenta uso?" con
`MAX(cuenta_nombre)`, que es orden alfabético. Para la cuenta `605-005`, renombrada en Kepler
(`MANTENIMIENTO CAMARAS SEGUTRID` → `MANT. NO BREAK`):

- prod (`en_US.utf8`) → elige `MANT. NO BREAK`
- réplica .245 (`Spanish_Mexico.1252`) → elige `MANTENIMIENTO CAMARAS SEGUTRID`

Mismo código, misma data, **dos resultados**, porque `en_US` ignora la puntuación al comparar y
`Spanish_Mexico.1252` no. Eran 3 cuentas afectadas. Si tenés que elegir una fila de un grupo,
desempatá por un criterio **semántico** (`ORDER BY anio_mes DESC` = el valor vigente), no
alfabético; y si el orden textual es inevitable, pinealo con `COLLATE "C"`.

Aplica igual a `DISTINCT ON ... ORDER BY texto`, `MIN()`, `string_agg(... ORDER BY texto)` y a
cualquier fingerprint md5 armado con `string_agg` ordenado por texto: entre DBs con collation
distinto, el hash cambia sin que cambie la data.

---

## 21. El ODS corre los timestamps +6h por un carril y no por el otro → filas DUPLICADAS

Medido en prod el 2026-08-26. `kepler_ods` guarda los `timestamp without time zone` **+6 h**
respecto del origen por el carril del **poll**, y sin corrimiento por el carril del **WAL**:

| | origen (`:5433/kepler_pilot`) | `kepler_ods` |
|---|---|---|
| `kdm1.c9` (fecha del documento) | `2025-01-01 00:00:00` | `2025-01-01 06:00:00` |
| `kdc22607.c2` (fecha del asiento) | `2026-07-01 00:00:00` | `2026-07-01 06:00:00` |

**Por qué:** `replicate-ods-live.js` hace `SELECT` y node-postgres devuelve un `Date` de JS, que
interpreta el valor como hora **local** (MX, `TZ` fijada en el Dockerfile) y al re-escribirlo lo
serializa como UTC → +6 h. `ods-cdc-wal.js` no: pgoutput entrega los valores como **texto** y nunca
pasan por un `Date`. **La fuente fiel es el WAL.**

**Hoy es inocuo para los consumidores** — y por poco: en el origen **100 %** de esos valores están a
medianoche y 0 % después de las 18:00, así que +6 h no cruza el día y todo `c9::date` sigue dando la
fecha correcta. El día que Kepler guarde una hora real, los documentos de la tarde caen al día
siguiente.

**Lo que NO es inocuo: duplica filas.** El timestamp es parte de la PK, así que la misma fila lógica
entra dos veces (una a `00:00`, otra a `06:00`) y el UPSERT no puede colapsarlas. En `kdc22608`
(pólizas del mes abierto): 04 tiene 1,105 filas a las 06:00 + 200 a las 00:00 = **200 grupos
duplicados**; el total son **1,120 filas extra** en 6 sucursales (el CEDIS `00` tiene 0). **Eso
duplica asientos en la balanza y en el P&L de Maat** si se leen del ODS. El mes CERRADO `kdc22607`
cuadra exacto: el problema es de lo que se sigue escribiendo.

**Por qué sigue pasando:** los dos carriles están vivos a la vez (`\Tienda\OdsLiveLoop` +
`\Tienda\OdsFullMirror` en `Running` y los 7 `cdc-wal-XX` de PM2). El cutover CDC.6 preveía
**apagar el poll** tras validar en sombra y no se hizo, así que los duplicados crecen a diario.

**Arreglo:** completar el cutover (apagar el poll) o normalizar su renderizado de timestamps
(mandar texto, no `Date`); después deduplicar quedándose con la fila del WAL. Diagnóstico
reproducible: `database/importers/kepler/reconcile-ods-deletes.js` los cuenta y NO los borra.

## 22. El ODS conserva filas borradas aguas arriba (el poll es ciego a los DELETE)

Mismo día, mismo origen. El poll es UPSERT-only: **no puede ver un DELETE**. El WAL sí los aplica
(handler `raw-delete`), pero sólo trae cambios posteriores a la creación de su slot. Todo lo borrado
antes de esa ventana —o durante un hueco del consumidor, como los **2 días congelados** del
24 al 26-ago— queda en el ODS para siempre. Medido:

| tabla | fuente | ODS | Δ | residuo |
|---|---|---|---|---|
| `kdpord` | 77,343 | 81,148 | **+3,805** | 4.92 % |
| `kdii` | 66,534 | 66,667 | +133 | 0.20 % |
| `kdud` | 8,233 | 8,239 | +6 | 0.07 % |
| `kdm1` / `kdm2` | — | — | **−212 / −1,159** | atraso normal del CDC, no residuo |

Verificado por muestreo además del conteo: de 400 llaves de `kdpord`/sucursal 01 tomadas del ODS,
**29 (7.2 %) ya no existen** en la réplica.

**Antes de repointear cualquier importer al ODS, reconciliá.** Un feed que lea `kdpord` del ODS ve
pedidos que ya no existen. `reconcile-ods-deletes.js` hace el anti-join por PK y manda los borrados
por el sink; corré primero en dry-run.

**Y ojo con la llave:** el corrimiento de timestamps del §21 rompe la comparación por PK. La primera
versión de ese script reportó **1527/1527 huérfanas** en un mes cerrado y lo único que evitó borrar
1,527 asientos legítimos fue el guard de `--max-pct`. Si vas a comparar llaves entre el ODS y el
origen y la PK incluye un timestamp, normalizá al día (`date_trunc`) — y sólo si verificaste que el
origen guarda esa columna siempre a medianoche.

### §21–22 — aplicado el 2026-08-27 (qué números cambiaron)

Por si alguien nota que un tablero "bajó" sin explicación:

- **Poll deshabilitado** (`\Tienda\OdsLiveLoop` + `OdsFullMirror`). Antes de apagarlo se verificó que
  los 7 consumidores WAL entregaban en vivo y que `ods_cdc_pub` cubre **todas** las tablas de cada
  rama (319–350 según sucursal; **ninguna** tabla del ODS quedó sin publicar en las 7).
- **Dedup (§21): 1,141 filas borradas** — `kdc22608` 1,120 · `kduf` 15 · `kdpv_bitacora_precios` 6.
  Verificado por dos caminos: 0 duplicados restantes, y los conteos `kdc22608` origen-vs-ODS
  cuadran ahora en las 7 sucursales (30,161 = 30,161; antes +1,120). `orglogtbl_26` se omitió sola
  (1,281,402 filas con hora real en el origen).
- **Reconciliación (§22): 4,424 filas borradas** — `kdpord` 4,285 · `kdii` 133 · `kdud` 6. Dry-run
  posterior: *"sin residuo, el ODS coincide con las réplicas en todo lo comparado"*.
- **Efecto visible:** `analytics.erp_shipments` es VISTA sobre `kepler_ods.kdpord`, y la consumen la
  pantalla de analytics y una tool de Thot ("cuánto se embarcó", "% embarcado"). Pasó de
  **76,499 → 72,269 filas · 69,732 → 65,780 folios · 3,347,950 → 3,159,289 unidades**: son
  **−188,661 unidades en 3,952 folios** que ya no existían en Kepler y se estaban contando. El
  tablero no se rompió: dejó de sobre-reportar.

**Lo que NO se arregló:** el corrimiento +6 h en sí. Quedan ~5.7 M filas con la hora corrida en 39
tablas, pero como filas ÚNICAS (no duplican) y con el origen a medianoche, el `::date` de los
consumidores sigue correcto. Corregirlas es una migración aparte (toca PKs). Con el poll apagado no
entran filas corridas nuevas.

---

## 23. `loose: true` de swc: el PUT que devolvía 500 (y por qué `.swcrc` no lo arregla)

**Síntoma en prod:** todo `PUT /api/users/:id` respondía **500**.

```
TypeError: Class constructor PartialTypeClass cannot be invoked without 'new'
    at new UpdateUserDto (/app/dist/apps/api/main.js)
    at ClassTransformer.plainToInstance  ← el ValidationPipe
```

**Causa.** `@nx/webpack` le pasa a `swc-loader` sus opciones **inline** con
`loose: true` hardcodeado (`@nx/webpack/dist/src/plugins/nx-webpack-plugin/lib/compiler-loaders.js`).
Con `legacyDecorator` —que Nest necesita para DI y class-validator— SWC envuelve
toda clase **decorada** en una función, y **sólo en modo loose** llama al padre
con `_Padre.apply(this, arguments)`:

```js
function UpdateUserDto() {
    return _PartialType.apply(this, arguments) || this;   // ← rompe
}
```

Eso funciona entre dos funciones ES5, pero explota si el padre es una clase
ES2015 **real**. Justo el caso de `UpdateUserDto extends PartialType(UserWriteDto)`:
`PartialType` viene de `@nestjs/swagger`, o sea de `node_modules`, que el loader
**excluye** → llega como clase nativa.

`CreateUserDto extends UserWriteDto` se salvaba de casualidad: su padre también
lo degrada SWC, así que el `.apply` entre dos funciones ES5 no se queja. Por eso
el POST andaba y **sólo** fallaba el PUT.

**Editar `apps/api/.swcrc` NO sirve.** Cuando swc-loader recibe opciones inline
**ignora el `.swcrc`**. Verificado: con `"loose": false` en ese archivo el bundle
salía byte-idéntico.

**El arreglo** es un plugin de webpack que corre DESPUÉS de `NxAppWebpackPlugin`
y le pisa la opción en la regla del loader (`SwcSinLoose` en
`apps/api/webpack.config.js`). Sin loose, SWC emite el super call con
`Reflect.construct` y ambos casos andan.

**Prueba aislada** (el mecanismo, sin el resto del bundle):

```
loose=true  → FALLA  Class constructor PartialTypeClass cannot be invoked without 'new'
loose=false → OK     {"status":"active","nombre":"x"}
```

**Cómo detectarlo sin esperar el 500:** buscar en el bundle
`grep -c "\.apply(this, arguments) || this" dist/apps/api/main.js`. Si da > 0,
hay clases decoradas que heredan con el patrón roto.

**Regla:** cualquier DTO que use `PartialType` / `PickType` / `OmitType` /
`IntersectionType` **y** tenga decoradores propios entra en este caso. Hoy sólo
`UpdateUserDto` cumple las dos condiciones; si aparece otro, ya está cubierto por
el plugin.

---

## 24. El Postgres de oficina es COMPARTIDO y el password de un rol es del cluster

**Síntoma:** `28P01 la autentificación password falló para el usuario «app_runtime»`
→ **toda la superficie multi-tenant en 500**, y el causante está en otra
computadora. Se arregla, y minutos después vuelve.

`KNEX_NEW_DB` corre como `app_runtime` (`NOSUPERUSER NOBYPASSRLS`): es el único
rol con el que el aislamiento por tenant se aplica de verdad, así que si no
autentica no hay endpoint multi-tenant que responda.

**Lo que hay que entender:** el password de un rol de Postgres es **del cluster,
no de una base**. `192.168.0.245` hospeda `platform_test`, `postgres_platform`,
`Mega_Dulces`, `hr` y `KP_CONCENTRADA`, y **hay más de un dev conectado a la
misma base** (verificado con `pg_stat_activity`: dos máquinas sobre
`platform_test`). Quien cambia esa credencial se la cambia a todos, en todas las
bases y en todas las máquinas, sin dejar rastro de quién.

**La trampa que lo disparaba:** `20260526000003_create_app_runtime_role.js` hacía
`ALTER ROLE app_runtime WITH PASSWORD` **incondicional** — así que un
`migrate:latest` contra cualquier base donde esa migración estuviera pendiente
(p.ej. `hr`, que no la tiene) rotaba la credencial de todo el cluster. Ya está
guardada: sólo setea la password si el rol se acaba de crear o si
`APP_RUNTIME_PASSWORD` viene explícita.

**Diagnóstico, en orden:**

1. ¿Autentica? Probar el login con la password del `.env`.
2. ¿Es la que creés? **Verificar el verificador SCRAM** en vez de adivinar:
   `rolpassword` tiene la forma `SCRAM-SHA-256$<iter>:<salt>$<storedKey>:<serverKey>`,
   y se comprueba con `PBKDF2(pass, salt, iter, 32, sha256)` →
   `HMAC(salted, "Client Key")` → `SHA256(...)` == `storedKey`. Es determinista y
   contesta "la cambiaron" sin especular.
3. ¿Quién más está? `SELECT usename, client_addr, datname FROM pg_stat_activity
   WHERE backend_type='client backend'`. Si aparece otra IP, es coordinación, no
   un bug.

**Rotarla:** `setup-runtime-role.js` es **sólo para Railway** (fuerza SSL y muere
contra el cluster de oficina). Para on-prem hay
`setup-runtime-role-local.js`, que decide el SSL por el host, exige `--yes` y
avisa qué bases quedan afectadas.

**El valor por default es `app_runtime`** — lo trae `.env.dev.example`, así que
todos los devs arrancan con ése. Ante un desajuste, volver al default suele
reparar **las dos** máquinas a la vez; poner una fuerte obliga a actualizar el
`.env` de todo el mundo.

**`KP_CONCENTRADA` ya NO comparte `app_runtime`, resuelto de punta a punta
2026-09-02.** El app `apps/catalogo-kp` (Fase CV) también vive en el
cluster `.245`; usa un rol **propio**, `catalogo_kp_runtime`
(`apps/catalogo-kp/sql/007_rol_dedicado.sql`), creado y verificado en el
cluster real (`rolcanlogin`, grants exactos por schema, `DELETE`
confirmado denegado). **El corte del `.env` de producción de
`megadulces-api-ready` en `.163` (el proyecto standalone del que viene esta
migración) ya se ejecutó** — `PG_USER`/`PG_PASSWORD` apuntan a
`catalogo_kp_runtime`, reiniciado y verificado sin downtime real (respaldo
del `.env` anterior en `.env.bak-2026-09-02_1725`). El acoplamiento que
causó el incidente de abajo ya no existe: rotar `app_runtime` en cualquier
otra parte del cluster no puede volver a tumbar este proceso. Detalle
completo en `FASE_CV`, sección "Paso 2" del runbook
`RUNBOOKS/CV_CORTE_CATALOGO_KP.md`. Si `setup-runtime-role-local.js` no
menciona `catalogo-kp` entre las bases afectadas por `app_runtime`, es
correcto — ya no aplica.

**Confirmado en vivo el 2026-09-01:** intentando la verificación de CV.5
contra el `KP_CONCENTRADA` real, la contraseña de `app_runtime` guardada en
el `.env` de producción de `megadulces-api-ready` (en `.163`) fue
**rechazada** por el cluster real (`28P01`), verificado también con `psql`
directo, sin código de por medio. La API en `.163` seguía respondiendo
porque sus conexiones ya estaban abiertas desde antes del desajuste —
Postgres no cierra sesiones activas al rotar una contraseña, sólo rechaza
intentos nuevos —, así que un reinicio de ese proceso en ese momento habría
repetido la caída del 27/08. Se resolvió esa misma noche (23:12, confirmado
en el log del vigilante) y sigue estable desde entonces — pero el `.env` de
producción sigue en `app_runtime`, no en el rol dedicado, así que el riesgo
de fondo (rotar la contraseña compartida del cluster) no desaparece hasta
el corte del Paso 2 de `RUNBOOKS/CV_CORTE_CATALOGO_KP.md`.

---

## 25. `DATABASE_URL` y `DATABASE_URL_NEW` tienen que ser la MISMA base física

**Síntoma:** `42703 column u.route_id does not exist` (o cualquier columna
recién migrada) en `/api/users`, **con la migración aplicada y verificada**. Y el
login andando en el mismo instante.

**Causa.** `UsersService` —y todo lo que use `KNEX_CONNECTION`— lee de
`DATABASE_URL`, mientras `auth-mt/login` y el resto del stack multi-tenant leen
de `DATABASE_URL_NEW` (`KNEX_NEW_DB`). El módulo lo dice en su encabezado:
*"post-cutover: misma physical DB que NewDatabaseModule"*. Si las dos apuntan a
bases distintas, **el login autentica contra una y la lista de usuarios lee de
otra** — con ids que no se corresponden.

Vivido el 2026-08-28 en local:

| | `DATABASE_URL` (5433) | `DATABASE_URL_NEW` (.245) |
|---|---|---|
Usuarios | **81** | **154** |
Última migración | 2026-08-27 | 2026-08-29 |
`identity.user_roles` | no existía | existía |

**Y la trampa de por qué estaba así:** el contenedor `pgvector-md`
(`localhost:5433`) es el único con la extensión `vector`, y como
`VECTOR_DATABASE_URL` **no estaba seteada**, el matcher de AI caía a su fallback
(`KNEX_CONNECTION` → ver `vector-database.module.ts`). O sea que apuntar
`DATABASE_URL` al contenedor pgvector era lo que mantenía la búsqueda por IA
funcionando, al precio de que la app leyera `identity.*` de una base equivocada.

**La configuración correcta** separa las dos cosas:

```
DATABASE_URL=<la MISMA que DATABASE_URL_NEW>
DATABASE_URL_NEW=postgresql://postgres:…@192.168.0.245:5432/platform_test
VECTOR_DATABASE_URL=postgresql://postgres:…@localhost:5433/postgres_platform
```

Con eso el arranque loguea las tres por separado y se puede leer de un vistazo:

```
[DatabaseModule]       Connecting to legacy DB via DATABASE_URL
[VectorDatabaseModule] Conectando a la DB vector dedicada vía VECTOR_DATABASE_URL
[NewDatabaseModule]    Connecting to new multi-tenant DB at <from DATABASE_URL_NEW_RUNTIME>
[AiProductMatcher]     Matcher usa la DB vector dedicada (product_embeddings)
```

Si ves `VECTOR_DATABASE_URL no configurada — el matcher usará la fuente legacy`,
estás en la configuración vieja.

**Cómo detectarlo en 10 segundos:** correr la misma query contra las dos URLs.
Si `SELECT count(*) FROM identity.users` no da el mismo número, son bases
distintas y cualquier cosa que cruce las dos conexiones va a mentir.
## 23. Repointear al ODS: "mismo SQL" NO implica "mismo plan"

El shim `md` (mig `20260827130000`) deja el SQL de un importer byte-idéntico: una vista por tabla de
`kepler_ods` filtrada por `sucursal = current_setting('app.kepler_sucursal')`, y el importer sólo
cambia "abrir una conexión por sucursal" por "setear un GUC por sucursal". Eso funciona — pero el
**plan** cambia, y ahí se pierde el día.

`import-in-transit` repointeado fue **matado por timeout a los 900 s** en su primera corrida. La
query simple que había medido antes (56 ms) no era representativa: la real trae un `NOT EXISTS`
correlacionado que usa `md.kdm1` tres veces.

**La causa:** el ODS ya tenía índices **de EXPRESIÓN** construidos con `btrim` para las consultas de
la fase AX —`(sucursal, btrim(c39)) WHERE c2='X' AND c3='A'`— y el SQL del importer usa `c39`
**pelado**. Un índice de expresión **no aplica a la columna cruda**, así que el back-pointer de la
cadena de compra se resolvía como `Filter`, no `Index Cond`:

```
Nested Loop
  -> Index Scan using kdm1_pkey   Index Cond: (sucursal = current_setting(...) AND c2='X' …)
                                  Filter: (c37 = '35' AND c39 = '0001521')   <-- acá se muere
```

| sucursal 03, ventana 120 d | |
|---|---|
| sin índice sobre la columna cruda | **timeout >120 s** |
| con `(sucursal, c39, c37) WHERE c2='X' AND c3='A'` (mig `20260827140000`) | **128 ms** |

**Regla:** cada importer que se repointee necesita su pasada de índices sobre el ODS, y hay que mirar
el **plan** (`EXPLAIN`), no confiar en que ande porque el SQL no cambió. Y medir la query REAL, no
una simplificada.

**Y NO es cierto que el repointeo sea más rápido por sí mismo.** Con el mismo índice en la réplica
local, el lado LAN quedó más rápido que el ODS (60 ms vs 275 ms: es local contra el proxy de
Railway). La ventaja del repointeo es **quitar el paso on-prem** —una caja menos que tiene que estar
prendida, un enlace menos que puede cortarse, un timeout menos que puede matar el modo entero— no la
latencia.

## 24. Reconciliar residuo del ODS por (tabla, SUCURSAL), nunca por el delta global

El delta global de `kdm2` era **−1,159** — o sea "el ODS va atrás", atraso normal del CDC. Pero por
sucursal había **residuo real**: `01 +484`, `06 +150`, `00 +28`. El atraso de unas ramas **enmascara**
el residuo de otras en la suma.

Y comparar por **llave** encontró todavía más de lo que sugerían los conteos: **2,322 filas
huérfanas** en `kdm2` (01=1,858 · 06=387 · 02=9 · 05=5 · 04=3), porque atraso y residuo se compensan
dentro de la misma rama.

**Cómo se manifestó:** el A/B del repointeo de `import-in-transit` daba 5 sucursales idénticas y la
**01 con 172 diferencias** contra el ODS **vivo** (no era frescura). Las cabeceras de OC coincidían
exactas (523 = 523) — la diferencia estaba en las LÍNEAS. Tras reconciliar `kdm2`: **7/7 idénticas,
0 diferencias**.

**Regla:** el residuo se mide y se borra por `(tabla, sucursal)` con `reconcile-ods-deletes.js`, y las
tablas grandes NO se saltan en silencio (`--include-big`; el script las lista si las omite). Un
`kdm2` con 0.39 % de residuo en una rama descuadra el tránsito de compras, que es dinero.

---

## 25. Una columna que se llama `_cajas` puede no estar en cajas — cruzá magnitudes

`kdm2.c9` es la cantidad de la línea **en la unidad que dice `c11`**: en una misma OC conviven `PAQ`,
`PZA`, `KG` y `CJA`. `import-in-transit` sumaba `c9` crudo y el fact lo copiaba a `transit_cajas`; el
motor del pedido lo restaba como cajas. Resultado: **$1,931M declarados "en camino" contra $54M de
inventario real**, el sugerido en cero y ~$5.9M de compra suprimida durante 7 semanas.

**Por qué no se vio:** cada pieza se veía razonable por separado. El importer sumaba bien, el fact
copiaba bien, el motor restaba bien. Sólo el **cruce de dos magnitudes** delata el error — y nadie
comparaba tránsito contra inventario. Peor: `criticalStock` ya dividía la MISMA columna por el factor
de caja, o sea el repo contenía las dos lecturas opuestas y ninguna prueba las enfrentaba.

**Reglas que quedan:**

1. Para convertir unidades de Kepler, **el nombre de la unidad no sirve** — en la sucursal 03 las
   líneas `PZA` traen ratio de costo 13.5 (son cajas). **El dinero sí**: `c9 × c12` es invariante a la
   unidad, así que `c12 / costo_por_unidad_de_stock` = cuántas unidades de stock trae la línea.
   Mismo principio que ya usó RA-PRO.28.5 para recuperar el factor de caja desde el costo.
2. Todo feed que produzca una cantidad que después se **resta de otra** lleva un control de cordura
   entre las dos magnitudes, y lo imprime en cada corrida.
3. Al renombrar una columna al materializar un fact (`qty_in_transit` → `transit_cajas`), el rename
   **es** una conversión: o la hacés explícita o no cambies el nombre.

**Cómo quedó:** el tránsito dejó de ser tabla + importer. Se **deriva del ODS** dentro del CTE `tr` de
`import-replenishment-plan`, reusando el mismo `econ` (bf y costo) que el resto del fact — la
conversión ocurre UNA vez, donde viven los factores, y ya no hay dos representaciones que puedan
divergir. Medido: el derive suelto cuesta 11.6 s, pero **plegado al fact que ya calcula `econ` el
build completo pasa de 2.8 s a 3.3 s**. Es el corolario de §19 al derecho: un derive caro por
separado puede ser barato si se pliega a la query que ya tiene sus insumos en memoria.

---

## 26. `WITH x AS (...)` que el planner inlinea: 30 s → 15 min

`import-replenishment-plan` incorporó una CTE que deriva la curva de supervivencia de las OC
(`surv_raw`: barrido de 220 días de `kdm1` con subconsulta correlacionada, **2 s** por sí sola) y
la joinea contra cada línea de OC del tránsito. La corrida pasó de **~30 s a más de 15 minutos**.

Causa: desde Postgres 12 una CTE no recursiva referenciada **una sola vez** se **inlinea** — deja
de ser una barrera de optimización. El planner la empujó adentro del join y terminó re-evaluando
esos 2 s por cada línea.

Regla: **si una CTE es cara de calcular y barata de guardar, escribila `AS MATERIALIZED`.**

```sql
surv_raw AS MATERIALIZED (...),   -- 2 s, se calcula UNA vez
surv     AS MATERIALIZED (...)    -- 8 filas
```

Con eso volvió a 35 s. El síntoma es engañoso: la consulta no falla ni avisa, sólo se vuelve lenta
de golpe, y `EXPLAIN` de la CTE sola sigue midiendo 2 s (el problema son las N ejecuciones, no una).
Sospechá de esto cuando agregues una CTE analítica a una consulta que ya funcionaba.

---

## 27. Dos versiones del mismo importer escribiendo la misma tabla

Al agregar `transit_eff_cajas` al fact del pedido corrí el importer NUEVO contra prod desde un
worktree. Doce minutos después el runner on-prem corrió el importer **viejo** desde el checkout
principal: reescribió `transit_cajas` con la lógica anterior y dejó `transit_eff_cajas` intacta
(no está en su lista de columnas), además de insertar filas nuevas con esa columna en NULL. La
tabla quedó con **dos mitades calculadas por dos versiones distintas** — sin error, sin log.

Lo cazó el smoke, porque cruza magnitudes: `transit_eff_cajas > transit_cajas` es imposible por
construcción (la probabilidad es ≤ 1), así que 5,569 filas violándolo sólo podían venir de dos
cálculos mezclados.

Reglas:

1. Una columna nueva en un fact que puebla un feed on-prem **se deja en NULL** hasta que el runner
   tome el código nuevo. El lector debe tener `COALESCE(nueva, vieja)` para que NULL signifique
   "comportamiento previo", no "cero".
2. Todo invariante entre dos columnas del mismo fact merece una aserción en el smoke. Es la única
   forma de ver una carrera entre versiones que no deja rastro en ningún log.

---

## 28. Una vista normalizada puede ser 1000× más lenta que la tabla cruda (btrim mata el índice)

`analytics.erp_purchase_docs` normaliza `kepler_ods.kdm1` con `btrim()` en todas las columnas —
correcto para leer, veneno para la cadena de documentos. Al armar `analytics.erp_purchase_orders`
encima de esa vista, resolver "¿esta OC tiene orden de entrada?" pasó de **332 ms a 331 s**.

Motivo: el índice que sostiene la cadena es

```sql
ix_ods_kdm1_xa_c39 ON kepler_ods.kdm1 (sucursal, c39, c37) WHERE c2='X' AND c3='A'
```

sobre las columnas **crudas**. Escribir `btrim(vale.c39::text) = d.folio` lo inutiliza → seq scan
por cada OC. La vista quedó comparando en crudo (`c4=35`, `c37=35`, `c39=c6`) y saneando sólo la
SALIDA. Mismo resultado, 1000× más rápido.

Reglas al normalizar sobre el ODS:

1. **El btrim va en el SELECT, nunca en el JOIN ni en el WHERE** que deba usar índice. Mirá primero
   `pg_indexes` de la tabla: si el índice es sobre la columna cruda, el predicado también.
2. **Toda vista con subconsulta por fila necesita `MATERIALIZED` río arriba en el consumidor.** La
   vista de OC trae un `EXISTS` por fila; al joinearla con los renglones, el planner lo evaluó una
   vez POR RENGLÓN y la corrida del fact se fue a >10 min. `oc_open AS MATERIALIZED (…)` primero,
   join después: 41 s. (Es el mismo mecanismo del §26, ahora disparado desde una vista.)
3. **Medí antes de mover el camino caliente a una vista.** Que sea la capa correcta no la hace
   gratis; el gate de costo (§19) aplica igual.

---

## 29. Hay DOS `knex_migrations` y el `search_path` te da la equivocada

En la DB nueva conviven `public.knex_migrations` (**la real**, la que configura
`knexfile-newdb.js` con `schemaName: 'public'`) e `identity.knex_migrations`. Y el
`search_path` de la base es:

```
{pg_catalog, identity, catalog, trade, commercial, logistics, public}
```

`identity` va **antes** que `public`. Un `SELECT ... FROM knex_migrations` sin calificar lee la
vacía, devuelve 0 filas y **no falla**. Auditando el estado de prod me llevó a concluir que no
había ninguna migración registrada, cuando había 517 y sólo faltaban 3.

**Siempre `public.knex_migrations` explícito.** Y desconfiá de cualquier nombre de tabla sin
calificar que pueda existir también en `identity` / `catalog` / `commercial`.

### La otra mitad del problema: el ledger equivocado también se ESCRIBE

`identity.knex_migrations` ya no está vacía y no es un adorno: **cualquier runner ad-hoc que arme su
knex sin `migrations.schemaName` registra ahí**, porque el default de knex es el `search_path`. Y una
migración registrada en `identity` está, para el knex bien configurado, **pendiente** → el próximo
`migrate.latest()` la vuelve a correr.

Medido en prod el 2026-09-07: 4 filas en `identity` (eran 2 cinco días antes — la tabla estaba
creciendo), las 4 con su DDL ya aplicado y **ninguna** en `public`. Entre ellas
`20260905120000_sellout_monto_neto_descuento.js`, cuyo `up()` arranca con
`DROP MATERIALIZED VIEW analytics.mv_kepler_sales_daily CASCADE` — re-aplicarla dropeaba la cadena
del sell-out en prod. Se re-registraron en `public` (batch 304) preservando su `migration_time`, sin
borrar nada, y la tabla quedó con un `COMMENT` que dice que si vuelve a crecer hay un runner mal
configurado. **La tabla es el sensor de su propia causa.**

Para aplicar UNA a prod, usá `database/scripts/apply-one-migration-prod.js` (declara
`schemaName: 'public'` y lee `FLEET_DB_URL`, que es prod — `DATABASE_URL_NEW` del `.env` no lo es).
Detector, corre en segundos:

```sql
SELECT i.name FROM identity.knex_migrations i
 WHERE NOT EXISTS (SELECT 1 FROM public.knex_migrations p WHERE p.name = i.name);
```

### Registrar migraciones ya aplicadas a mano

Cuando el DDL se aplicó a mano (para probar antes del deploy), NO se hace `INSERT` en
`knex_migrations` (§ver la regla de "directory corrupt"). Se corre knex: como las migraciones son
idempotentes (`hasColumn` / `hasTable` / `CREATE OR REPLACE`), el DDL es no-op y lo único que pasa
es que quedan registradas.

El obstáculo en un worktree multi-agente: knex aborta si hay filas registradas **sin archivo** en
el directorio — y las migraciones de la otra rama están justo así. Solución sin ensuciar la rama:

```bash
git show <commit>:database/migrations-newdb/<archivo> > database/migrations-newdb/<archivo>
# correr knex (esas quedan como "completed", sólo corren las tuyas)
rm database/migrations-newdb/<archivo>
```

Quedan untracked, nunca entran al commit. Y preferí `migrate.up()` una por una sobre
`migrate:latest`: si aparece una pendiente que no es tuya, te enterás antes de correrla.


## 30. "Proceso vivo" no es "feed vivo": el descubrimiento vacío que se cachea

Del 27 al 31 de agosto de 2026 la réplica Wincaja estuvo **4 días sin mover un solo dato**
mientras `pm2 ls` decía `online` para los dos carriles. Ciclaban puntuales, cada 2 min,
imprimiendo:

```
=== 30 Morelia Abastos → w30 (0 tablas carril=inc) ===
  → 0 inc / 0 hash · read 0 · wrote 0 · 0.0s
```

Tres bugs independientes que **se tapaban entre sí**:

**(a) Se cacheó un fallo.** `branchSchema()` descubría el esquema del `.mdb` una vez y lo
guardaba en un `Map`. Con la fuente inalcanzable devolvía `[]`, cacheaba `[]`, y **no
reintentaba nunca** — ni volviendo la red se recuperaba solo.

> **Un descubrimiento vacío nunca es un estado válido.** Es la fuente inalcanzable
> disfrazada de éxito. Tiene que **tirar**, y **no** cachearse: el próximo ciclo reintenta.
> Cachear sólo el resultado bueno.

**(b) El vigilante falló por la misma causa que lo vigilado.** El heartbeat abortaba con
`sin DATABASE_URL_NEW/DATABASE_URL` porque PM2 no hereda el entorno del shell de forma
confiable, y el ecosystem no la pasaba. Lo único que podía avisar estaba mudo. En un proceso
desatendido, **arrancar sin destino de heartbeat debe ser fatal**, no un warning que se
reintenta 3 veces y sigue.

**(c) Un fallo parcial cortaba el todo.** `for (const b of list) await syncBranch(c, b)`:
si la sucursal 30 tiraba, 32 y 00 ni se intentaban. Aislar por unidad y reportar cuántas
fallaron.

**La trampa de fondo:** la ruta era `Z:/...`, y **los mapeos de unidad de Windows son por
sesión de login**. Un servicio, una tarea como SYSTEM o un PM2 levantado en otra sesión
**puede no ver `Z:` nunca**. Usar UNC (`\servidor\share\...`), que no depende de la sesión.

**Y el remate, que es la lección más cara:** el sensor de datos **sí detectó todo**.
`wincaja_branch_stale` estaba en `critical` con 154 h (umbral 72) y llevaba **18.9 días
abierta**, junto a otras 23 alertas — **ninguna reconocida**. La detección fue perfecta; lo
que falló fue avisarle a un humano: el WS emite **sólo en transiciones** (anti-spam), así que
el toast salió una vez, hacia quien tuviera la pestaña abierta en ese instante, y después
silencio.

> **Un toast a un navegador abierto no es una notificación.** Y una bandeja que nadie puede
> vaciar entrena a ignorarla — el mismo argumento que ya estaba escrito en `db-health.service`
> para una alarma que nunca se apagaba, ahora aplicando a la bandeja entera.

**Al diagnosticar un feed, no preguntes si el proceso está vivo — preguntá cuándo avanzó el
dato por última vez.** `max(business_date)` por sucursal, o el watermark. Estuvo `online`
los 4 días.


## 31. El folio se recicla: unir por folio filtrando fecha en UNA sola punta duplica

Comparando las ventas del fact contra Kepler me dio que teníamos **$4.35M contra $8.59M** — o sea
que faltaba la mitad. Falso. La consulta era mía:

```sql
-- MAL: el filtro de fecha está sólo en el encabezado
FROM kepler_ods.kdm2 l
JOIN kepler_ods.kdm1 h ON h.sucursal=l.sucursal AND h.c1=l.c1 AND h.c2=l.c2
                      AND h.c3=l.c3 AND h.c4=l.c4 AND h.c6=l.c6
WHERE h.c9::date >= current_date - 30        -- ← sólo el header
```

`kdm1` **es único** por esas llaves dentro de la ventana (lo verifiqué: 20,261 grupos / 20,261
filas), así que el fan-out no venía de ahí. Venía de que **el folio `c6` se recicla con el tiempo**:
las líneas de `kdm2` no tenían filtro de fecha, así que líneas de folios viejos se pegaron a
encabezados recientes con el mismo número. Kepler quedó inflado **2×**.

**La línea trae su propia fecha (`kdm2.c32`).** Con ella, sin join:

```sql
FROM kepler_ods.kdm2
WHERE sucursal='03' AND c1='03' AND c2='U' AND c3='D' AND c4='10'
  AND c32::date >= current_date - 30
```

→ $4,336,013 contra nuestros $4,353,308. **Razón 1.004.** Los datos siempre estuvieron bien.

**Regla:** al unir por folio, acotá la fecha en **las dos puntas**, o usá la fecha propia del
detalle. Y si el folio es la llave, asumí que se recicla salvo prueba en contrario.

### El gotcha de fondo: desconfiá de tu propia consulta cuando el número sorprende

Casi reporto un hueco de $4M que no existía. Lo que lo evitó no fue revisar el pipeline: fue que
**0.5445 estaba sospechosamente cerca de ½**, y los números redondos son firma de duplicación, no
de pérdida. Un feed que se cae da huecos irregulares por día; el 2× exacto grita "join".

Antes de reportar que falta data, corré la magnitud **sin el join** y comparala. Si el total sin
join cuadra, el problema es tu consulta. En la misma sesión pisé otras dos del mismo tipo —asumir
que el doctype de venta era `U-A-10` (es *"Entrada por Devolución"*; el bueno es `U-D-10`) y que el
SKU de `kdm2` era `c3` (es `c8`)—, y **las tres devuelven resultados plausibles**: cero filas, o un
número creíble. Ninguna falla ruidosamente. Ver [`ERP_KEPLER.md`](ERP_KEPLER.md) §2.2 y §5 regla 0.

---

## 32. `buf.clear()` después de un `await`: el CDC que perdía 2-7% de las filas todos los días

**Síntoma (2026-08-31):** Edgar abre una factura en `/comercial/documentos` y la pantalla dice
*"su único renglón es de servicio, no hay mercancía que desglosar"*. La factura
(`06 UD0801-0000265`, $4,518.00) tiene **3 renglones reales** en Kepler que suman exactamente el
total de la cabecera. Al barrer: **~4,200 filas ausentes** en 12 días, en las 7 sucursales y en 5
tablas (`kdm2` renglones de venta, `kdij`, `kdue` saldos de clientes, `kdm1`, `kdpord`).

**Lo que NO era.** El barrido anterior de folios (cabeceras de `kdm1`) daba verde: las cabeceras sí
llegaban. Tampoco era el slot `lost` ni el 404 del ingest (esos fueron eventos de minutos). La
pérdida era **continua y proporcional**: cuadraba al 25 de agosto y desde el 26 perdía todos los
días entre 2% y 7%.

**Causa.** En `ods-cdc-wal.js`, el flush hacía:

```js
for (const [, { meta, rows }] of buf) { await sink.ship('raw-upsert', ...); }  // cientos de ms
buf.clear();                       // ← borra TAMBIÉN lo que llegó durante el await
service.acknowledge(lastLsn);      // ← y ackea hasta la ÚLTIMA fila vista, incluidas las borradas
```

El stream sigue llenando `buf` mientras el ship está en vuelo. Al volver, `clear()` las mata sin
haberlas enviado y el `acknowledge` le dice a Postgres que ya están → ese WAL se descarta y **la
pérdida es permanente**. Encima `setInterval` no espera a la pasada anterior, así que dos flush
concurrentes se pisaban el mismo Map. La fracción perdida ≈ *tiempo enviando ÷ tiempo total*: por eso
un porcentaje estable, no un hueco.

**Por qué apareció el 26 de agosto** y no antes: el bug siempre estuvo, pero hasta esa fecha corría
en paralelo el POLL (`replicate-ods-live`), cuyo carril ctid + ventana de seguridad re-shipeaba todo
y tapaba el agujero. Se deshabilitó el 26/08 por el corrimiento +6h (§21) — y con él se fue **la
única cosa capaz de sanar huecos**. Un stream de WAL no tiene reintento hacia atrás.

**Fix (dos partes).**
1. `ods-cdc-wal.js` — **swap, no clear**: se toma el lote y se deja un `Map` nuevo en su lugar; lo que
   llega durante el ship cae en el nuevo. Se ackea el LSN capturado **en el swap**, nunca uno
   posterior al lote enviado. Guard `flushing` contra re-entrada. Un ship fallido re-encola sin pisar
   lo más nuevo (el destino es UPSERT idempotente).
2. `reconcile-ods-window.js` (nuevo) — la red de seguridad, de vuelta y sin el bug del poll: compara
   las **llaves primarias** de la ventana reciente (replica local vs `kepler_ods`) y repone sólo el
   delta por el mismo `raw-upsert`. Verificado antes de correrlo: ninguna de las 5 tablas tiene
   columna de fecha en su PK, así que re-shipear con el corrimiento +6h **no** duplica (§21).

### Las dos lecciones que valen más que el bug

**Un `await` dentro de un ciclo que después limpia el buffer compartido es siempre sospechoso.**
En JS nada corre "en medio" de una línea, pero un `await` es exactamente eso: un hueco donde el
resto del programa avanza. Si entre el `await` y el `clear()` alguien puede escribir en la misma
estructura, ese alguien pierde. El patrón correcto es *tomar y reemplazar*, no *usar y vaciar*.

**Los sensores medían frescura; el fallo era de completitud.** Las ~20 alertas miran `max(fecha)`, y
con datos frescos alrededor un agujero en el medio es invisible. Y no es que estuvieran rotas: los 7
latidos `cdc_wal_00..06` estuvieron **verdes y correctos los seis días** — *un latido prueba que el
caño se mueve, no que llegó todo*. Ninguna alerta podía ver esto: lo encontró un humano abriendo una
factura. Peor, la pantalla **traducía "cero renglones" a "es una venta de servicio"** — un hueco de
datos disfrazado de hecho de negocio, que por definición nadie reporta. El cierre es `cdc_reconcile`
(`reconcile-ods-window --watch`): compara **llaves**, no fechas, y late con lo que encontró.
Cuando una pantalla explique una ausencia, tiene que distinguir *"el ERP dice que no hay"* de
*"no nos llegó"*: son la misma pantalla vacía y problemas opuestos.
## 32. REGLA: nunca hacer copias de tablas — siempre la tabla principal

Regla dura de Edgar. **No existe la copia "temporal", "de respaldo" o "por si acaso":** ni `*_bak` /
`*_old` / `*_tmp`, ni la misma tabla duplicada en otro schema, ni una segunda materialización de algo
que ya tiene tabla. Si hace falta otra forma del dato: **derivá** (vista) o **extendé la tabla que ya
existe** (columna aditiva, nullable, idempotente).

**Por qué es regla y no preferencia.** Una copia no se queda quieta: desde el minuto uno hay dos
filas que pueden decir cosas distintas y nada que las obligue a coincidir. Pero el modo de falla que
la hace cara es otro: **una copia vacía se ve igual que una tabla legítimamente vacía**, así que el
consumidor no falla — *concluye*. El caso canónico es §29 (las dos `knex_migrations`): la vacía en
`identity` contestó "0 aplicadas" durante dos días, a dos sesiones distintas, sin un solo error.

**Medido: la regla predice dónde está el daño.** Auditando las 22 fuentes del margen (Fase MR,
2026-08-31) por naturaleza real — primaria / vista derivada / SoR de la app / copia materializada:

| Clase | Datos rotos |
|---|---|
| Primaria (`kepler_ods.*`) | 0 |
| Vista derivada (`analytics.v_*`, `erp_*`) | 0 |
| Copia materializada | **todos** |

Los cinco datos averiados —el costo por markup, `sales_daily.units_base`,
`catalog.products.unit_sale`, `factor_purchase` y el rótulo `kdm2.c11`— son copias (columna copiada
o tabla materializada). Todo lo sano es la primaria o una vista sobre ella.

**La distinción que hay que conservar:** materializar **por costo** es legítimo — derivar tiene un
gate medido (§19: una vista sobre `stock_movements` costó 517×) y `analytics.sales_daily` con 4.4 M
filas es una **proyección indexada**, no redundancia gratuita. El pecado no es materializar: es
**materializar un valor inventado**. El costo por markup no es copia de ningún costo del ERP — es un
número que no existe en ninguna fuente, y por eso ninguna verificación contra el origen podía
atraparlo.

**Y siguió contestando dos días.** Al volver a intentar el 2026-08-31, el script de diagnóstico
—que consultaba `SELECT ... FROM knex_migrations` sin calificar— reportó **"aplicadas en prod: 0 ·
pendientes: 517"**. El estado real era 516 aplicadas / batch 233 / **1 pendiente**. Nada había
cambiado en prod: cambió cuál de las dos tablas respondía. Una copia vacía no se delata sola porque
*vacío* es un estado legítimo; el único antídoto es calificar el schema.

**Cómo se evita:**

1. Antes de crear una tabla: *¿este dato ya tiene tabla? ¿puede ser vista? ¿puede ser una columna de
   la que ya existe?* Las tres en no → recién ahí es tabla nueva.
2. Si materializás por costo, que cada columna tenga **origen verificable** en la primaria. Una
   columna sin origen no es una proyección: es una invención.
3. Para respaldar antes de un cambio riesgoso no se copia la tabla: **dump** afuera de la DB, o un
   `down()` real en la migración.

---

## 33. La bomba de calendario: la replicación lógica no replica DDL

**Síntoma (2026-09-01, 00:00):** tres réplicas de Kepler (`md_01`, `md_03`, `md_06`) dejan de
recibir. La subscription sigue `enabled`, el proceso del CDC sigue `online`, su latido sigue en
**verde**. Lo único que lo dice está en el log del contenedor:

```
ERROR:  logical replication target relation "md.kdc22609" does not exist
LOG:    background worker "logical replication apply worker" exited with exit code 1
LOG:    logical replication apply worker for subscription "sub_md_01" has started
ERROR:  logical replication target relation "md.kdc22609" does not exist
```

...cada 5 segundos, para siempre. **Kepler particiona por calendario** y creó la tabla de pólizas de
septiembre en el publisher. La replicación lógica de Postgres **no replica DDL**: el subscriber no la
tiene, el apply worker muere al primer INSERT que la toca, y no aplica NADA más — ni de esa tabla ni
de ninguna otra. La rama se congela entera por una tabla que nadie había creado.

Cuando lo encontramos ya había 3 sucursales muertas y las otras 3 a punto de caer en cuanto entrara
su primera póliza de septiembre. El slot de la 06 iba en **795 MB de rezago creciendo**, camino al
cap de 10 GB — o sea camino a `wal_status='lost'`, que es pérdida PERMANENTE (§32).

**Familias con fecha en el nombre** (medidas en el schema, no supuestas):

| familia | cadencia | ejemplo | próxima |
|---|---|---|---|
| `kdc2<YY><MM>` | **mensual** | `kdc22608` | cada día 1 |
| `kdcn<YY>` | anual | `kdcn26` | `kdcn27` |
| `orglogtbl_<YY>` | anual | `orglogtbl_26` | `orglogtbl_27` |
| `kdmx_<YY>` | anual | `kdmx_26` | `kdmx_27` |

El **1 de enero de 2027 vencen las cuatro a la vez**.

**Fix inmediato:** `CREATE TABLE md.<nueva> (LIKE md.<hermana más reciente> INCLUDING ALL)` en cada
réplica. El worker se recupera solo en segundos (no hace falta tocar la subscription) y el rezago del
slot se drena: 795 MB → 84 kB en un minuto.

**Prevención:** `ensure-monthly-tables.js` pre-crea los períodos por delante (2 meses, 1 año) usando
como molde la hermana más reciente de cada familia; si la familia no existe en esa réplica, la salta
en vez de inventar un molde. Corre dentro del loop de `reconcile-ods-window --watch`, antes de
reconciliar: reponer filas no sirve de nada si la fuente dejó de recibir.

### La lección

**Un `enabled` no es un `running`.** `pg_subscription.subenabled` decía `true` en las tres muertas;
lo que las delataba era `pg_stat_subscription.received_lsn IS NULL` (sin worker). Y ninguna de las
capas de arriba lo notaba: el CDC seguía latiendo en verde porque *él* estaba bien — su fuente era la
que había dejado de moverse. Tres monitores en verde, cero datos. Para diagnosticar la replicación
lógica hay que mirar `pg_stat_subscription` y **el log del contenedor**, que es donde el error vive.


## 34. Un backtick en un comentario de `styles`/`template` rompe el build sin decir dónde

Los componentes Angular llevan el CSS y el HTML en **template literals**. Un backtick dentro de un
comentario —en un comentario CSS, o en un `<!-- ... -->` del HTML— **cierra el literal antes de
tiempo**. El compilador falla con:

```
FatalDiagnosticError: Code: 1010, Message: Failed to resolve styles at position 1 to a string
```

...o con errores de TypeScript aún más desorientadores (`Cannot find name 'styles'`,
`Cannot find name 'policy'`). **Ninguno nombra el archivo.** Con cientos de componentes eso es una
búsqueda a ciegas.

**Regla:** nada de backticks dentro de `template:` ni del arreglo de `styles`, ni siquiera en
comentarios. En prosa poné el identificador en negritas o sin adornos. En los **JSDoc de la clase**
(fuera del decorador) los backticks sí son válidos y ahí conviene usarlos.

Pisada dos veces en la misma sesión (2026-09-01): una en un comentario CSS de
`almacen-area-shell.component.ts`, otra en un comentario HTML de `anden-caducidad.component.ts`.
Si el build tira `1010` y el diff toca un componente, buscá el backtick antes de buscar el CSS.

**Y el `1010` NO es la única cara.** Medido el 2026-11-28, el mismo defecto —un nombre de clase
entre acentos graves, dentro de un comentario de CSS— se pisó **dos veces en el mismo archivo en un
día** y cada vez salió por una puerta distinta:

| Quién lo cachó | Qué dijo |
|---|---|
| `ngc --noEmit` | `TS1005` — un error de sintaxis de TypeScript, sin relación aparente con el CSS |
| vitest | **«no tests»**: el archivo no carga, así que sus pruebas no existen — y una suite que desaparece **se ve igual que una suite en verde** |

⛔ La segunda es la peligrosa: nadie lee «0 pruebas» como una falla. **Una suite que desaparece se
ve igual que una suite en verde** — que es, letra por letra, lo que ya tenía medido
[§ *check-spec-vivo*](../scripts/check-spec-vivo.js) para su propia causa (166 pruebas llevaban
meses sin correr y el resumen subía igual).

⚠️ **Y su alcance es `libs/` a propósito, no por descuido.** Un `import ... from 'vitest'` es fatal
bajo `libs/*/vitest.config.ts` y inofensivo bajo `apps/view/vitest.config.ts`; verificado el
2026-11-28 que las dos configuraciones difieren justo donde se esperaría (`libs/commercial`:
`environment: 'node'`, sin `setupFiles` ni plugin de Angular — `apps/view`: `jsdom`,
`@analogjs/vite-plugin-angular` y `setupFiles: ['src/test-setup.ts']`). Ejercido de los dos lados el
mismo día: en `libs/` la suite da «1 failed, no tests» con sus casos sin correr; en `apps/view`, la
misma línea corre en verde. ⛔ **Que las configuraciones difieran no prueba que sean LA causa** — el
propio script deja el porqué sin establecer a propósito, y una compuerta puede congelar un hecho
medido sin inventarle un mecanismo.

### ⛔⛔ Y el arreglo NO se verifica corriendo ese spec solo: da verde aunque siga roto

**Medido el 2026-11-30, el mismo archivo, la misma máquina, el mismo árbol, en el mismo minuto:**

| Cómo se corrió | Qué dijo |
|---|---|
| `npx vitest run --config libs/commercial/vitest.config.ts <el spec>` | **14 passed** ✅ — con el `import` roto todavía puesto |
| `npx nx test commercial` | `abandono.spec.ts (0 test)` · `FAIL` · `TypeError: Cannot read properties of undefined (reading 'config')` |

Correr el archivo suelto resuelve la raíz de otra manera y **carga perfecto**. Es un falso verde, y
es el camino al que uno va por reflejo después de tocar una línea. Dos sesiones distintas cayeron
en él el mismo día, cada una con su archivo, y las dos iban a reportar «pasó de 0 a N pruebas»
como medición. ⭐ **A las dos las salvó el segundo instrumento, no el cuidado** — que es
el hallazgo, porque «ser más cuidadoso» no es una contramedida y correr un segundo instrumento sí.

⭐ **El control que sí prueba el arreglo es el DELTA del conteo bajo el runner real.** No el verde,
no el absoluto: la **diferencia**. En este caso `nx test commercial` tenía que subir exactamente
**14** — los casos del archivo — y subió 14 (3,817 → 3,831 en el árbol de quien lo arregló; el
absoluto difería del mío porque el árbol se había movido, el delta no). Si el total no sube lo que
el archivo declara, **el archivo sigue sin cargar aunque la compuerta se haya puesto verde**, que es
exactamente lo que la compuerta existe para evitar.

⚠️ **Y al documentar un síntoma, nombrá el instrumento al lado**, porque cambia: bajo `nx test` el
archivo sí sale como `FAIL` además de `(0 test)`. Lo que el gate congeló nunca fue «no hay rojo»
sino que **el número grande sigue creciendo y nadie mira la línea de archivos**
(`Test Files 10 failed | 32 passed · Tests 441 passed`). Un síntoma sin su instrumento se lee como
una propiedad del defecto, y no lo es.

⭐ **Pero no hay que deducirlo de los síntomas: hay una compuerta que lo nombra en 4 segundos.**
`npm run check:templates` (`scripts/check-template-literals.js`) parsea los 608 `*.component.ts`
sin resolver tipos ni `node_modules`, imprime el archivo, la línea y un
*«EMPEZÁ POR ACÁ — línea NNN»* con el texto del comentario culpable. `ngc` y vitest **no dicen el
archivo**: dan `TS1005` a cientos de líneas de distancia, o nada.

El orden correcto, entonces, cuando `ngc` tira un error de sintaxis raro o una spec que existía
reporta cero casos y el diff toca un componente:

1. `npm run check:templates` — 4 s, nombra el archivo y la línea;
2. recién después `ngc --noEmit` o vitest.

Ya está en el `pre-push` (es una de las 31 de `DEL_PUSH` en `scripts/compuertas.js`, junto con
`spec-vivo` y `cascada`), así que el defecto **no llega a `main`**. Lo que cuesta es el rato entre
que se escribe y que alguien lo empuja — y ahí nadie lo corre, porque cuando algo falla se va por
reflejo a `ngc` o a vitest.

⭐ **El 2026-11-28 se pisó al menos cinco veces en el mismo día, en dos archivos y dos sesiones que
no se hablaron.** Dos en `almacen-ubicaciones-asignacion.component.ts` y tres en
`comercial-inventory-count.component.ts` — el conteo de cada archivo lo reportó la sesión que lo
vivió, así que el total es un piso, no un cierre —, siempre con la misma forma — un nombre de clase entre
acentos graves dentro de un comentario de CSS, escrito justo mientras se documentaba la regla. Que
le pase el mismo día a dos personas que no se cruzaron es lo que lo vuelve **una trampa del
formato, no un descuido de alguien**: el template literal no tiene forma de distinguir un backtick
de prosa de uno de código. Correr la compuerta **antes** de las herramientas lentas es todo el
truco — 4 s contra minutos, y además nombra el archivo.

⛔⛔ **Y hay una cuarta cara, la peor de todas: mata el watcher de `nx serve`.** El mensaje es
«Angular compilation initialization failed», y después de eso **el servidor sigue contestando 200
con el bundle VIEJO y deja de recompilar**. Los cambios siguientes no aparecen y uno termina
diagnosticando la pantalla equivocada durante un rato largo. Reiniciar no es trivial: el proceso
queda vivo, hay que ubicar el PID (`Get-NetTCPConnection -LocalPort <puerto>`) y matarlo. Si vas a
verificar un cambio contra un servidor en marcha, confirmá que el bundle **se regeneró** (contar
las líneas `bundle generation complete` antes y después): un watcher muerto sirve el código
anterior sin avisar, y eso **se ve igual que «mi cambio no funcionó»**.

## 33. Un rol dedicado "sólo lectura" tumbó producción porque el login SÍ escribe

**Contexto:** Fase CV (`catalogo-kp`). El rol `catalogo_kp_runtime`
(`apps/catalogo-kp/sql/007_rol_dedicado.sql`, CV.8) se diseñó copiando los
mismos permisos de `app_runtime`, con el criterio "`admin.usuarios` es
sólo lectura — de ahí sale el login del tablero". Ese criterio estaba mal:
`auth.service.ts::login()` SÍ escribe, hace
`UPDATE admin.usuarios SET ultimo_login = NOW()` en cada inicio de sesión
exitoso.

**Qué pasó (2026-09-03, ya con el corte real del Service — CV.15 — en
producción):** alguien inició sesión de verdad (probando `catalogo.html` o
el reporte nuevo de MKT, CV.16) y ese `UPDATE` chocó con "permiso denegado
a la tabla usuarios". El error se vio en `api3000.log`
(`[ExceptionsHandler] ... permiso denegado`), y poco después el proceso
dejó de responder — no hay una prueba definitiva de que ESE error haya sido
la causa exacta de la caída (no dejó un stack de crash, sólo se cortó el
log), pero coincide en tiempo y de todas formas era un bug real: **todo
login real** (no las consultas de datos, que sí se habían probado) iba a
fallar con 500 hasta corregirlo.

**Por qué no se detectó en las verificaciones de CV.8–CV.15:** todas las
pruebas de ese rol usaron JWTs auto-firmados para probar endpoints
protegidos (`/api/kp/productos`, `/api/admin/*`) — nunca se ejercitó el
propio `POST /api/auth/login` de punta a punta contra el rol nuevo, que es
la ÚNICA ruta que escribe en `admin.usuarios` fuera de la gestión de
usuarios. Un `SELECT` que funciona no prueba que un `UPDATE` funcione.

**Arreglado:**
1. `GRANT UPDATE ON admin.usuarios TO catalogo_kp_runtime` aplicado al
   cluster real (aditivo, sin `DELETE`) y corregido en
   `007_rol_dedicado.sql` para que una futura recreación del rol ya lo
   traiga bien.
2. Defensa en profundidad en `auth.service.ts`: el `UPDATE` de
   `ultimo_login` ahora va en un `try/catch` que sólo loguea — es una
   comodidad de auditoría, no una condición del login. Mismo criterio ya
   usado en `monitor/errores.service.ts` para el `DELETE` que
   `app_runtime` tampoco tenía.

**Lección:** al diseñar un rol dedicado, "de dónde sale el login" no es lo
mismo que "qué hace el login" — hay que leer el código de la operación
completa (login real, no sólo lectura de credenciales), no inferir el
permiso necesario por el nombre de la funcionalidad. Y una verificación de
permisos que sólo prueba `SELECT` en una tabla no dice nada sobre si el
`UPDATE`/`INSERT` de esa misma tabla también funciona.

---

## 35. Un carril de ingesta con DOS dueños: el muerto pasa el healthcheck con el pulso del vivo

**La regla: un carril = UN dueño. Y el dueño de la ingesta del ODS es Docker.**

El 2026-09-04 `/comercial/documentos` "no se actualizaba al momento". La pantalla no tenía nada: lee
vistas en vivo sobre `kepler_ods`, así que su frescura *es* la del ODS. Lo que había abajo:

- El contenedor `ods-live-hot` llevaba **15 h colgado** (proceso vivo, CPU 0.00 %, cero salida desde
  `latido (end) falló: Connection terminated unexpectedly`) y Docker decía `Up 2 days (healthy)`.
- **Cinco de las siete ramas** (02-06) llevaban **14 h 56 min** sin una sola pasada del carril
  caliente. Ventas las tapaba a medias el reconciliador @15 min; catálogo, precio, costo y existencia
  de esas cinco ramas no las tapaba nadie.

Tres trampas encadenadas, y ninguna se ve desde el código de la app:

**1. `analytics.cron_runs` es UN renglón por carril, sin host** — `PRIMARY KEY (tenant_id, job_key)`.
El mismo shipper corría en Docker, en una tarea de Windows (`\Tienda\OdsLiveLoop` →
`run-ods-live-loop.cmd`) y dormía en el `dump.pm2` listo para revivir en el próximo reboot. Los tres
escribían **el mismo renglón** con la misma `ODS_HB_KEY`. `ops/ingest/health.js` sólo miraba la
antigüedad de ese renglón → el contenedor muerto salía `healthy` porque la tarea de Windows le
prestaba el pulso desde otra máquina. Arreglado: el healthcheck ahora compara `cron_runs.host` contra
su propio `os.hostname()` y se declara enfermo si el pulso es de otro.

**2. `FeedGuardian` mata por MTIME DE LOG, no por trabajo hecho.** Su criterio de "trabado" es que el
log no crezca en `maxMin` minutos. Una pasada real del ODS pasa más de 10 min sin imprimir, así que el
guardian mataba el `node` **a mitad de pasada** cada ~20 min y el `:loop` del `.cmd` re-arrancaba
**desde la rama 00**: las ramas 02-06 eran inalcanzables por construcción. En `guardian.log` se ve
clarito, cuatro veces en una hora: `LOOPS REVIVIDOS: OdsLiveLoop (trabado, log 11min, node matado)`.
⚠️ `LiveFastLoop` y `LivePoller` siguen bajo ese criterio y hoy sobreviven **sólo porque loguean
seguido**. Si a alguno se le alarga una pasada silenciosa, le pasa lo mismo.

**3. `HEALTHCHECK` de Docker no reinicia nada.** En Docker standalone `restart: unless-stopped`
reacciona a que el proceso **muera**; `unhealthy` es sólo un rótulo (reiniciar por salud lo hace
Swarm). El `Dockerfile` afirmaba lo contrario y esa creencia costó las 15 h: el diagnóstico funcionó,
faltaba el brazo. Ahora `ops/vl/docker-compose.yml` trae el servicio `autoheal`, **acotado por
etiqueta** (`AUTOHEAL_CONTAINER_LABEL=autoheal`) para que no toque `pgvector-md`, `api` ni `view`.

**Y el gatillo del cuelgue:** `pg` **no trae timeout de conexión por default**. `latir()` y
`marcarRamas()` de `replicate-ods-live.js` abrían su `Client` sin `connectionTimeoutMillis` (el resto
del script sí lo tenía, vía `CONN`). El latido es lo único que sale de la LAN y es lo primero de cada
ciclo: un `connect()` contra un peer que no contesta ni resetea espera **para siempre** y clava el
`for(;;)` del `--watch`. Regla: **toda conexión `pg` lleva `connectionTimeoutMillis`, y con más razón
la de telemetría** — la que menos importa es la que te deja el proceso vivo y mudo.

---

## 36. La ingesta del ODS: tres saltos, y por qué el tercero no puede ser replicación lógica

```
POS Kepler (LAN privada, 6 hosts)          publicación `ods_pub`
        │  replicación lógica (pull)
        ▼
:5433  kepler_md_00,01,02,03,04,05,06                ← schema `md`, contenedor `pgvector-md`
        │  shipper HTTP (feeds-ingest) — ops/vl/docker-compose.yml
        ▼
Railway  kepler_ods.<tabla>  (una tabla por tabla de Kepler, con columna `sucursal`)
```

**Por qué el tercer salto NO puede ser replicación nativa** — y por eso hay un proceso, no un
`CREATE SUBSCRIPTION`:

1. **Va al revés.** La replicación lógica de Postgres es **pull**: el suscriptor marca al publicador.
   Prod vive en Railway y los publicadores son cajas POS en LAN privada sin IP pública. Railway no
   puede marcarles.
2. **Es fan-in.** El ODS mete 7 fuentes en UNA tabla con columna discriminadora `sucursal`. La
   replicación nativa mapea por `schema.tabla` y no sabe agregar una columna ni resolver el choque de
   PK entre ramas.

Lo que **sí** hizo falta eliminar fue el `.cmd`: era una segunda copia del mismo shipper que ya vivía
en Docker. Ver §35.

**Convención de nombres de los réplicas (uniformada 2026-09-07):** `kepler_md_XX`, schema `md`, las
**siete sin excepción**. Antes la rama 03 vivía en `kepler_pilot` y buscar `kepler_md_03` a mano daba
`database "kepler_md_03" does not exist`, mandando a investigar un fantasma — eso ya no pasa. El
resolvedor sigue siendo `localDbName()` en
[`replicate-ods-live.js`](../database/importers/kepler/replicate-ods-live.js), hoy sin casos
especiales. **La suscripción conserva su nombre histórico `sub_pilot`** (renombrar una suscripción no
aporta nada y sí toca el slot del publicador): si ves `sub_pilot` alimentando `kepler_md_03`, está
bien.

**Bases huérfanas en `:5433` que NO se tocan y no alimentan nada** (declaradas para que nadie las
confunda con la fuente). Inventario re-medido el 2026-09-07: `kepler_consolidado` (516 MB),
`railway_backup_check` (35 MB), `lpa_r42` (15 MB) y `r10` (12 MB) — las cuatro con **0 conexiones**.
La `md_03` que este párrafo declaraba (2.4 GB, 329 tablas, 0 subscriptions) **ya no existe**: se
dropeó el 2026-09-07 junto con el rename `kepler_pilot` → `kepler_md_03`, justo porque tener dos
bases con nombre de la 03 —una viva y una congelada— era la trampa perfecta para leer la equivocada.
Las que sí alimentan: `kepler_md_00..06` (875 MB a 2,928 MB, todas con conexión activa) y `wincaja`
(38 GB, la réplica cruda de Access).

---

## 37. Un hueco en un contador NO es una fila perdida (y el centinela que estira el calendario)

Auditando el carril incremental de Wincaja —que avanza por watermark sobre `Consecutivo`— los huecos
en la secuencia parecían la prueba de que se perdían filas: **w32 con el 80% del rango ausente y un
tramo de 21,602 consecutivos seguidos, w30 45%, w00 57%.**

No lo eran. `w30` cubre `2026-08-01 → 2026-09-06` con **CERO días sin documento** (31/31 de agosto) y
al mismo tiempo le "faltan" 19,290 consecutivos. **Un contador con huecos y una cobertura sin huecos
no pueden ser la misma falla:** el `Consecutivo` de Wincaja es global a la base y
`MaestroMovAlmacen` trae una sola familia de documentos (`Tipo` V=25,156 de 25,815), repartida
además entre 8 cajas. El contador **no es denso** y nunca lo fue.

**Regla:** antes de tratar una discontinuidad como pérdida, probá que el contador es denso. Basta un
contraejemplo para tumbar la hipótesis. Y medí la cobertura donde el negocio la tiene —**en el
tiempo** (días con cero documentos dentro del rango), no en el número.

### El centinela de Access estira el calendario

**7 filas de `w32."MaestroMovAlmacen"` están fechadas `2000-01-01`** (con consecutivos normales,
13,539..37,160): es la fecha centinela de Access, no dato. Con ellas dentro, el conteo de "días sin
documento dentro del rango" pasó de 0 a **9,677** — 26 años de hueco inexistente, porque el rango se
calcula `min..max` y un centinela en la punta convierte todo lo de en medio en falta. Cualquier
métrica de cobertura que derive su rango de los datos necesita recortar los extremos centinela.

### Y los dos instrumentos que mintieron en el camino

- **El formato de fecha en Wincaja es POR TABLA, no por base.** `MaestroMovAlmacen."Fecha"` es TEXT
  en **ISO** (`2026-08-25T00:00:00`); otras tablas usan `MM/DD/YY` (con `01/00/00` que revienta el
  `::date`). La guarda de formato copiada de la otra auditoría **rechazó el 100%** de las filas y
  reportó "fecha no parseable" en las tres sucursales. Mirá valores antes de parsear.
- **`Consecutivo` es `numeric`, no texto** — `WHERE "Consecutivo" ~ '^[0-9]+$'` tira
  `operator does not exist: numeric ~ unknown`.
- **Un script de medición en background NO se canaliza por `sed`/`grep`:** buffean, así que el error
  de arriba no salió nunca y el proceso se veía "corriendo" con salida vacía. Dos veces seguidas.
  Escribí directo al archivo de salida y filtrá al leerlo.

### Lo que sí queda pendiente

El modo de falla real del watermark —un documento escrito al `.mdb` con `Consecutivo` **por debajo**
del último visto— sigue siendo posible, pero **no se detecta desde la réplica**: hay que comparar
contra el `.mdb`. Lo que lo cazaría es un **sensor de cobertura diaria** por sucursal. Propuesto, no
construido: hoy no hay evidencia medida de que haga falta.

**Y no confundir dos coberturas:** la réplica CDC sólo tiene lo que trae el `.mdb` **vivo** — `w30`
arranca el 1-ago-2026 y `w32` el 1-jul-2026. La historia 2025→2026 vive en la carga histórica, que
es otro camino y otros archivos.

---

## 38. Un `ALTER TABLE` que ESPERA no es lento: encola a todos detrás de sí (y tumba el login)

**Vivido el 2026-09-09, en prod, con una migración de una sola columna.**

`ALTER TABLE identity.users ADD COLUMN token_ttl_days integer` — aditiva, nullable, sobre una
tabla de ~150 filas. En Postgres 11+ eso es **metadata-only**: no reescribe nada, tarda
milisegundos. Se aplicó sin `lock_timeout` justamente por eso: "la tabla es chica".

**El tamaño de la tabla nunca fue el riesgo.** El riesgo es *quién más la tiene tomada*:

```
pid 526561  COPY kepler_ods.kdmx_25 TO stdout        ← application_name = pg_dump
pid 531213  ALTER TABLE identity.users ADD COLUMN…   ← bloqueada por 526561
pid 529973  select activo, deleted_at from identity.users where id=$1   ← bloqueada por 531213
pid 530630  select … from commercial…                                   ← bloqueada por 531213
```

**Y el bloqueador no era el feed, aunque su query lo pareciera: era `pg_dump`.** El `COPY … TO
stdout` de una tabla del ODS es lo que el dump estaba copiando *en ese instante*; su sesión
sostenía `AccessShareLock` sobre **todo** — las 15 tablas de `identity` incluidas — porque eso es
exactamente lo que hace un respaldo consistente: abre una transacción, toma todo y no suelta hasta
terminar. Se confirma con `application_name` y con `pg_locks`, no con la query visible:

```sql
select pid, application_name, extract(epoch from now()-xact_start)::int
  from pg_stat_activity where pid = <bloqueador>;      -- pg_dump, 2289s
select c.relname, l.mode from pg_locks l join pg_class c on c.oid = l.relation
 where l.pid = <bloqueador> and c.relname = 'users';   -- AccessShareLock, granted
```

**Consecuencia operativa: mientras corre el respaldo, prod es una ventana SIN DDL.** Acá el
respaldo es `TradeMarketing-DailyBackup` (Task Scheduler, **17:00 local, diario**) y desde que el
2026-09-08 se corrigió para apuntar de verdad a prod, dumpea **15.9 GB** — así que la ventana dura
lo que dure eso, no unos minutos. Antes nadie lo había visto porque el respaldo venía copiando la
base equivocada.

El `ALTER` pide **ACCESS EXCLUSIVE**. En Postgres, **una petición de lock que espera encola detrás
de sí a todo el que llegue después**, aunque ese lock sería compatible con el que ya está tomado.
O sea: mientras el ALTER esperaba, *cada request* de la app se apilaba detrás, porque
`[AUTHZ-HARD.2]` (`jwt-auth.guard`) lee `identity.users` en **todas**. Un ALTER de milisegundos se
convirtió en una caída del login que duró lo que duró la transacción del feed.

### La regla

**Toda migración que tome ACCESS EXCLUSIVE sobre una tabla que la app lee en caliente empieza con
`SET LOCAL lock_timeout`.** `SET LOCAL` porque knex corre cada migración en su transacción: muere
con ella y no le cambia el timeout a la sesión de nadie más.

```js
exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '3s'`);
  await knex.raw(`ALTER TABLE identity.users ADD COLUMN …`);
};
```

Con eso el peor caso es un **reintento** (falla en 3 s con `55P03`, sin encolar a nadie) en vez de
un **incidente**. Se reintenta cuando el feed no esté en medio de una transacción larga.

Verificado a propósito, no asumido: con una sesión sosteniendo `SELECT … FROM identity.users`
dentro de una transacción abierta, el ALTER se rindió a los **3025 ms** con `code 55P03`. Un gate
sin prueba negativa es una intención (ADR-056).

### Cómo se sale del incidente

1. Mirá la cadena, no el síntoma: `pg_blocking_pids(pid)` sobre `pg_stat_activity` dice **quién
   bloquea a quién**. Sin eso, "la app está lenta" no lleva a ninguna parte.
2. **Cancelá tu propia sentencia**, no la del otro: `pg_cancel_backend(<pid del ALTER>)`.
   `pg_cancel_backend` (no `terminate`) y sólo sobre el pid que vos lanzaste. La cola drena sola.
3. Verificá que no quedó estado a medias: la columna, la fila en `knex_migrations`, un constraint
   huérfano, y **`knex_migrations_lock.is_locked`** — si el proceso muere en mal momento, el lock
   de migraciones queda tomado y ninguna migración posterior corre. Acá quedó en `0`, limpio.

### Dos trampas de alrededor

- **`node script.js | grep …` reporta el exit code del `grep`.** El runbook dijo "exit code 0" de
  una migración que **falló** (`canceling statement due to user request`). Ya está documentado para
  `nx build`; vale igual para cualquier script. Leé el archivo de salida, no el código del pipe.
- **`options=-c lock_timeout=5000` en la cadena de conexión no sirve contra Railway**: el proxy
  rechaza ese parámetro de arranque y la conexión ni se abre. El `SET LOCAL` dentro de la migración
  sí funciona, y además viaja versionado con ella.

Para aplicar UNA migración a prod (no `migrate:latest`, que arrastra las pendientes de otros):
`node database/scripts/apply-one-migration-prod.js <archivo>` — ya existe, apunta a `FLEET_DB_URL`
y tiene un `--list`.
---

## 39. Correr un importer A MANO mientras existe su tarea programada: te lo matan a los 13 min

Lección de **CV.24**, escrita acá el 2026-09-09. Estaba citada en el CHANGELOG como
"`GOTCHAS.md` §38" y **nunca se había escrito**: el §38 lo ocupó el incidente del lock de
CH.1, así que la referencia apuntaba al vacío. Vivía sólo en la memoria personal de una
sesión, que no se comparte entre máquinas — o sea, no existía para el equipo.

**El síntoma engaña:** un `FATAL 57P01` (`terminating connection due to administrator
command`) a los ~13 minutos de arrancar el backfill. Parece que Railway te cortó la
conexión, y se pierde tiempo buscando límites del proveedor.

**No es Railway: es nuestro propio barredor.** `scripts/kill-stale-feeds.ps1` corre
programado y mata los procesos de feed que llevan mucho tiempo vivos, porque existe para
levantar los que se cuelgan (§ del patrón de feeds on-prem). Un importer lanzado a mano se
ve exactamente igual que un feed colgado.

**Cómo se sale:** subir en **escalera** en vez de una corrida larga. El backfill de CV.24 se
hizo en 30 → 90 → 180 → 260 días, para que ninguna pasada cruce el techo de los ~13 min.

**Corolario:** antes de correr un importer a mano contra prod, mirá si tiene tarea programada.
Y no confundas "el proceso murió" con "el proceso falló": el `57P01` no dice nada sobre si las
filas que ya shipeó quedaron bien.

---

## 40. `1fr` no baja de `min-content`: la pantalla que se sale del teléfono y **no** scrollea

Vivido dos veces el mismo día en `/tienda/arqueo` (SM.31) y `/tienda/caducidades` (SM.32, y ya
estaba en producción). El síntoma engaña: la pantalla se ve cortada del lado derecho **y no se
puede correr en horizontal**. Medido, era esto:

```js
document.documentElement.scrollWidth   // 390  ← el navegador dice que no hay desborde
document.querySelector('.surf-page').getBoundingClientRect().width  // 390
getComputedStyle(document.querySelector('.surf-page')).gridTemplateColumns  // "512px" ← acá está
```

El track medía 512px dentro de un contenedor de 390. **`1fr` es `minmax(auto, 1fr)`**, y ese `auto`
es el **min-content del contenido**: el track no baja de ahí aunque el contenedor sea más chico.
El contenido desborda hacia afuera, la página **recorta** (nadie tiene `overflow: auto`) y
`scrollWidth` no lo reporta porque el desborde está dentro de un hijo, no en el documento. Resultado:
122px de UI que **no existen** para el usuario. No hay error en consola, no hay barra de scroll.

**Quién pone el piso** (los cuatro casos que aparecieron, en orden de frecuencia):

1. **Un flex sin `flex-wrap`.** Es el más traicionero porque no se ve venir: `.arq-hint` tenía ~10
   hijos flex (cada `<kbd>` cuenta uno) y su min-content era la **suma** de todos → ~400px.
   Un `<p>` con texto suelto wrappea; un `display: flex` con hijos elemento, no.
2. **`white-space: nowrap` + `text-overflow: ellipsis`.** El ellipsis hace creer que el texto ya
   está "resuelto", pero el min-content sigue siendo la frase COMPLETA (`.evp-sub`: 399px).
3. **Una tabla ancha.** `overflow-x: auto` en su contenedor **no alcanza**: el item del grid sigue
   aportando su min-content. Hace falta **`min-width: 0` en el item** para que el track se rinda —
   recién entonces la tabla tiene de dónde scrollear.
4. **Un `<input>` con `width` fijo** (o sin nada: su ancho intrínseco son ~20 caracteres, ~200px).
   En un flex, `flex: 1 1 0` + `min-width: 0` no siempre basta; hay que mirar el número.

**El arreglo, en este orden:**

- `minmax(0, 1fr)` en vez de `1fr` en el grid que apila. Vale también para el **track `auto`
  implícito**: un `display: grid` sin `grid-template-columns` se dimensiona al min-content del hijo
  y lo deja desbordar **aunque el padre tenga `min-width: 0`**.
- `minmax(min(15.5rem, 100%), 1fr)` en los grids intrínsecos: con el mínimo pelado, en un teléfono
  la única columna mide 248px dentro de un contenedor de 230.
- `min(Xrem, 100%)` en todo `width`/`min-width` fijo.
- `flex-wrap` donde haya más de dos hijos flex.
- `container-type: inline-size` en el panel: **además de habilitar las `@container`, corta la fuga
  de min-content hacia el grid padre** (el elemento deja de aportar el min-content de su contenido).

**Cómo medirlo** (a ojo no se ve; el número es el que manda):

```js
// 1) ¿qué se sale, y tiene scroller propio?
const vw = document.documentElement.clientWidth;
[...document.querySelectorAll('.surf-page *')].filter(el => {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.right <= vw + 1) return false;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowX;
    if (o === 'auto' || o === 'scroll') return false;   // scrollea: está bien
  }
  return true;
}).map(el => el.tagName + '.' + el.className);

// 2) quién pone el piso: min-content REAL de cada candidato
const mc = el => { const p = el.style.width; el.style.width = 'min-content';
  const w = el.getBoundingClientRect().width; el.style.width = p; return Math.round(w); };
```

**Trampa dentro de la trampa:** `flex-direction: column` **+ `flex-wrap: wrap` es multilínea**, y en
un multilínea el ancho de la línea lo fija el **contenido**, no el contenedor — `align-items: stretch`
estiraba los hijos a 275px dentro de un padre de 218. Si se apila para que quepa, va `flex-wrap: nowrap`.

**Y la que DESIGN §R ya avisaba:** `container-type` implica contención de **layout**, así que el
elemento pasa a ser bloque contenedor de sus descendientes `position: fixed`. Ponerlo en un
componente que ancla un overlay a pantalla completa (`.psf-cam-ov { position: fixed; inset: 0 }`)
lo encoge al tamaño del componente. El contenedor va en el **wrapper de layout**, nunca en el nodo
que ancla el overlay.
---

## 41. PrimeNG v22 **ignora `styleClass`** en `p-select` y `p-inputnumber` (108 usos sospechosos)

La clase no llega al elemento. No hay warning, no hay error: el CSS simplemente **nunca aplica** y
la regla queda de adorno en el bloque `styles`.

```html
<p-select styleClass="arq-fld arq-fld-suc" ... />
```
```js
document.querySelector('p-select').className
// "p-component p-inputwrapper p-select ng-untouched ..."   ← ni arq-fld ni arq-fld-suc
```

Encontrado dos veces el mismo día, en dos componentes sin relación:
- `.arq-fld` (tipografía + alto de campo) nunca llegó a los `p-select` del arqueo → se quedaban en
  35px con la tipografía por defecto mientras los `input` hermanos medían 44.
- `.cad-qty-w { max-width: 12rem }` nunca aplicó a un `p-inputnumber` → el campo venía **sin tope
  desde el día uno** (275px, y a 320px se salía de la tarjeta).
- `.cad-suc-pick { min-width: 14rem }` idem: el selector de sucursal jamás midió los 14rem que pedía.

**`inputStyleClass` SÍ se propaga** (llega al `<input>` de adentro) — por eso `.cad-qty-in` funcionaba
y confundía el diagnóstico: parte del estilo aplicaba y parte no.

**Arreglo:** apuntar al **elemento**, no a la clase.

```css
:host ::ng-deep .arq-panel p-select { min-height: 44px; align-items: center; }
:host ::ng-deep .cad-qty p-inputnumber { max-width: min(12rem, 100%); }
```

**Alcance sin auditar:** el barrido del repo da **108 `styleClass` sobre `p-select` en 41 archivos**
y **6 sobre `p-inputnumber`**. Todos son sospechosos de ser letra muerta. Antes de "arreglarlos" en
masa hay que mirar caso por caso: varios están compensados por otra regla o por el layout, y hacerlos
efectivos **cambia el aspecto** de pantallas que hoy nadie reporta como rotas.

```bash
grep -rho "<p-select[^>]*styleClass=\"[^\"]*\"" apps/view/src/app --include=*.ts | wc -l   # 108
```

**Cómo verificarlo en 5 segundos** antes de perder media hora: abrir la pantalla y leer
`element.className`. Si la clase no está, el CSS no aplica — no importa cuán correcto sea el selector.
---

## 42. Un header de seguridad puede matar una feature entera, y sólo se ve en producción

El asistente por voz de `/tienda/caducidades` **nunca funcionó en producción**. En local funcionaba perfecto, así que se probó, se aprobó y se desplegó tres veces sin que nadie lo notara.

La consola del navegador lo decía, pero enterrado entre 15 avisos de preload:

```
[Violation] Permissions policy violation: microphone is not allowed in this document.
```

Causa: `nginx.conf` mandaba, desde `A.0bis.19` (2026-05-26, **anterior a la feature**):

```nginx
add_header Permissions-Policy "geolocation=(self), camera=(self), microphone=()" always;
```

**`microphone=()` es una lista vacía, y una lista vacía niega a TODOS — incluido el propio sitio.** No es "sin restricción": es la forma más restrictiva que existe. `camera=(self)` y `geolocation=(self)` sí permitían, así que la cámara del escáner andaba y el micrófono no, lo cual mandaba a buscar el bug al componente.

**Por qué no se ve en local:** el dev server de Angular **no manda esta cabecera**. Cualquier cosa que dependa de `Permissions-Policy`, `CSP`, `HSTS` o `X-Frame-Options` se comporta distinto detrás de nginx, y eso sólo pasa en la imagen de Docker. Probar la feature en `ng serve` **no prueba nada** sobre estos headers.

**Diagnóstico en 2 llamadas, sin adivinar:**

```bash
curl -sI https://<host>/ | grep -i permissions-policy
```
```js
// en la consola de la página real (funciona sin estar logueado):
document.featurePolicy.allowsFeature('microphone')  // false = lo mata la cabecera
document.featurePolicy.allowsFeature('camera')      // true  = comparación de control
await navigator.mediaDevices.getUserMedia({audio:true})  // NotAllowedError instantáneo
```

Si con la cabecera arreglada `getUserMedia` **se queda esperando** en vez de rechazar al instante, está bien: eso es el prompt de permiso del navegador.

**Segunda trampa, dentro de la misma:** en nginx `add_header` **NO se hereda** en un `location` que declara sus propios `add_header`. Los headers están **duplicados a propósito** en el bloque global y en `location /`. Cambiar sólo el global **no arregla nada**, porque el `index.html` lo sirve el `location`. Hay que cambiar las dos copias — y son 3 archivos (`nginx.conf`, `apps/vendor/nginx.conf`, `apps/portal/nginx.conf`), o sea 6 lugares.

**Cómo verificarlo antes de desplegar** (nginx en Docker con la config de verdad, sin esperar el deploy):

```bash
sed 's/\$PORT/8080/g' nginx.conf > /tmp/default.conf   # $PORT lo inyecta Railway
docker run -d --name ngxtest -p 18080:8080 \
  -v /tmp/default.conf:/etc/nginx/conf.d/default.conf:ro \
  -v /tmp/html:/usr/share/nginx/html:ro nginx:alpine
curl -sI http://127.0.0.1:18080/ | grep -i permissions-policy
```

Eso valida **la sintaxis y el valor servido** de una sola pasada. Un `nginx -t` con el archivo crudo falla por el `$PORT` sin expandir y hace creer que la config está mal.

**Regla:** al agregar una capacidad del navegador (micrófono, cámara, GPS, portapapeles, pantalla), revisar `Permissions-Policy` en los 3 `nginx.conf` **en el mismo PR que la feature**, y abrir sólo `(self)` y sólo donde esa capacidad se usa de verdad. El portal del cliente sigue con `microphone=()` porque no dicta: la lista vacía es correcta **cuando la feature no existe**.

---

## 43. §33 otra vez, pero sin calendario — y el `GRANT` que dice que sí y no hace nada

**2026-09-09, 13:39 MX.** La rama `00` (Oficinas) deja de replicar. Mismo síntoma exacto de §33:

```
ERROR:  logical replication target relation "md.kdrhfpag" does not exist
LOG:    background worker "logical replication apply worker" exited with exit code 1
```

…**3,536 veces en 5 horas**. Lo encontró un humano quejándose de que "pgvector daba errores y
consumía", no una alarma: la subscription seguía `enabled`, el contenedor `Up`, y los otros siete
carriles verdes. Igual que en §33, **el latido no lo ve** — porque el latido mide al shipper, y el
shipper estaba vivo leyendo un replica congelado.

Lo que este caso agrega a §33, y que la mitigación de §33 **no** cubre:

### 1. No era una tabla de calendario. `ensure-monthly-tables.js` no la iba a crear

Eran **7 tablas de RH** que alguien estrenó en el Kepler de Oficinas: `kdfe33nomem`, `kdrhdfes`,
`kdrhfeba`, `kdrhfpag`, `kdrhhor`, `kdrhrut`, `kdrhtpcn`. §33 previene la familia `kdc2<YY><MM>`
porque rota con el almanaque; esto no rota, aparece cuando el negocio estrena un módulo.

**La detección que sí sirve, y es barata** — comparar el catálogo de las dos puntas, por rama:

```sql
-- en el publisher y en el subscriber, y restar
SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='md' AND c.relkind='r';
```

Medido ese día: rama 00 → publisher 355 / subscriber 351, **faltan 7**. Ramas 01-05 → **0 faltantes**.
El arreglo del DDL ya existe y es idempotente:
`node database/importers/kepler/setup-branch-subscriber.js --branch=00 --apply` (creó las 7, saltó
las 348 que ya estaban).

### 2. Crear la tabla no alcanza: `ALTER DEFAULT PRIVILEGES` se registra POR ROL

Con las tablas creadas el apply worker revivió y las 5 tablas clave se pusieron al día al instante
(`kdm1` 117,837 = 117,837, Δ=0 en las cinco). Pero la copia inicial de las 7 nuevas no arrancaba:

```
ERROR: could not start initial contents copy for table "md.kdrhtpcn":
       ERROR: permiso denegado a la tabla kdrhtpcn
```

La causa está en `pg_default_acl` del publisher, y es de manual:

```
platform_ro=r/sa          ← default privs otorgados POR `sa`     → sí cubre tablas nuevas
ods_repl=r/postgres       ← default privs otorgados POR `postgres` → NO cubre nada
```

**`ALTER DEFAULT PRIVILEGES` sólo aplica a los objetos que cree el rol que lo ejecutó.** El de
`ods_repl` se corrió como `postgres`, pero **Kepler crea sus tablas como `sa`**. O sea que la
concesión nunca se aplicó a una sola tabla nueva, desde siempre — y va a volver a pasar con la
próxima. El arreglo definitivo hay que correrlo **con `sa` o superusuario en el POS**:

```sql
GRANT SELECT ON ALL TABLES IN SCHEMA md TO ods_repl;
ALTER DEFAULT PRIVILEGES FOR ROLE sa IN SCHEMA md GRANT SELECT ON TABLES TO ods_repl;
--                       ^^^^^^^^^^^^ esto es lo que faltaba
```

### 3. ⚠️ Un `GRANT` de quien no es dueño **no falla: avisa** — y `node-postgres` oculta el aviso

Al intentarlo con `platform_ro` la sentencia **devolvió éxito**:

```js
await c.query('GRANT SELECT ON md.kdrhfpag TO ods_repl');   // sin excepción
```

…y no otorgó nada. Postgres emite un **WARNING**, no un ERROR:

```
WARNING: no se otorgaron privilegios para «kdrhfpag»
```

`pg` no expone los avisos salvo que uno se suscriba. Para verlos:

```js
c.on('notice', (n) => console.log('[WARNING]', n.message));
```

**Nunca des por hecho un `GRANT` porque no tiró excepción.** Comprobalo con el motor:

```sql
SELECT has_table_privilege('ods_repl', 'md.kdrhfpag', 'SELECT');   -- false
```

Es la misma familia de §33 de la otra numeración (*"un `SELECT` que funciona no prueba que un
`UPDATE` funcione"*): la operación que informa éxito no es la que prueba el efecto.

### 4. El tablesync que falla NO hace backoff: 129% de CPU

Con las tablas creadas pero sin permiso, los workers de copia inicial reintentan cada
`wal_retrieve_retry_interval` (**default 5 s**) **para siempre**, y con 7 tablas eso fue
**83 intentos por minuto y 129% de CPU** en el contenedor — un core entero. Ése era el "consumía"
del reporte original.

Mitigación mientras no esté el `GRANT` (es `sighup`, no reinicia nada, y es reversible):

```sql
ALTER SYSTEM SET wal_retrieve_retry_interval = '60s';
SELECT pg_reload_conf();
```

Medido: **77 → 7 líneas/min y 129% → 0.19% de CPU**, con la replicación intacta (`lag=1s`).
⚠️ Es global al cluster: retrasa hasta 60 s la reconexión de *cualquier* subscription que se caiga.
**Volverlo a 5 s cuando el `GRANT` esté puesto.**

### El orden correcto, para la próxima

1. Comparar catálogos de las dos puntas y **crear TODAS las tablas faltantes**, no sólo la del error
   (el log sólo nombra la primera que estorbó; ese día había 4 distintas en el histórico).
2. `ALTER SUBSCRIPTION sub_md_NN REFRESH PUBLICATION`.
3. **Validar la inserción**, no el estado del worker: `pg_subscription_rel.srsubstate` debe llegar a
   `r`, y los conteos de las dos puntas tienen que coincidir. Un worker `VIVO` con `lag=0s` convive
   perfectamente con 7 tablas en `d` (copiando) que no avanzan nunca.
confunda con la fuente): `md_03` (2.4 GB, 329 tablas en `md`, **0 subscriptions**, congelada) y
`kepler_consolidado` (516 MB, 0 tablas en `md`).

---

## 37. Dark mode: los **alias** de token están congelados en su valor CLARO (`--border`, `--surface-card`, `--c-text-*`)

**Síntoma:** escribís CSS "sin hex crudo", como manda `DESIGN.md`, y en oscuro te sale una columna
**blanca** en medio de la tabla, o el título de la página **invisible**. En claro se ve perfecto.

**Medido en runtime** (Chrome DevTools, `/compras/reclamos` y `/compras/hallazgos`, body con
`theme-monochrome`, 2026-09-08):

| Token | En oscuro | |
|---|---|---|
| `--text-main` `--text-muted` `--text-faint` | `#FBF4E9` `#B0A595` `#837A6C` | ✅ correcto |
| `--border-color` `--card-bg` `--layout-bg` `--hover-bg` | `#2A2A2A` `#1A1A1A` `#111111` `#252525` | ✅ correcto |
| `--ink-rgb` `--bad-fg` `--warn-fg` `--ok-fg` `--action` | flipean bien | ✅ correcto |
| **`--border`** **`--divider`** **`--c-divider`** | **`#E8E2D7`** (¡hairline claro!) | ❌ congelado |
| **`--surface-card`** **`--c-surface-1`** | **`#FFFFFF`** (¡celda blanca!) | ❌ congelado |
| **`--c-text-1`** **`--c-text-2`** | **`#100D09`** `#5E564B` | ❌ congelado |
| `--surface` · `--text-body` | *vacío* | ❌ **no existen** |

**Causa (es CSS puro, no un bug de nadie en particular):** la capa de alias está declarada en
**`:root`** (`libs/design-tokens/tokens.css` ~226-250 y ~188: `--border: var(--border-color)`,
`--surface-card: var(--card-bg)`, `--c-text-1: var(--text-main)`) mientras el **tema oscuro vive en
`body.theme-monochrome`**. Una custom property se sustituye **en el elemento donde se declara**: el
alias resuelve `var(--card-bg)` *en `:root`*, donde todavía rige el valor claro, y ese valor ya
resuelto se hereda hacia abajo. La override de `body` nunca lo alcanza.

**Regla:** en CSS nuevo usá **sólo tokens que el bloque oscuro redefine** —
`--text-main/-muted/-faint` · `--border-color` · `--card-bg` · `--layout-bg` · `--hover-bg` ·
`--ink-rgb` · `--bad-fg`/`--warn-fg`/`--ok-fg` · `--action`. Y **verificá el token en el elemento**,
no en `documentElement`: `getComputedStyle(miCelda).getPropertyValue('--surface-card')` — leerlo del
root da el valor claro y te miente en la dirección exactamente equivocada.

**No alcanza con "probé en oscuro" a ojo:** el fondo de página sí flipea (viene de `--layout-bg`),
así que la pantalla *parece* correcta y el defecto queda en detalles — una celda sticky, un hairline,
un `h1`.

⚠️ **Pendiente de decisión (Edgar):** el `h1`/subtítulo de `.surf-page-head` usa `--c-text-1`/`--c-text-2`
(`apps/view/src/styles.css:2631-2643`), así que **el título de TODA pantalla Operations está
ilegible en oscuro** — reproducido en `/compras/hallazgos`, que nadie tocó. El arreglo es mover la
capa de alias a `body` (o duplicarla dentro de `body.theme-monochrome`), pero toca las ~30 pantallas
a la vez, así que va como item propio y no colgado de una feature.

---

## 44. `nx build` desde un git worktree compila el OTRO checkout (y el build sale verde)

Pasó dos veces el mismo día, y es de las peores porque **el build reporta éxito**:

```bash
cd /c/Users/Administrator/tm-arqueo-desglose   # worktree, rama con mis cambios
npx nx build api --skip-nx-cache               # exit 0, "Successfully ran target build"
grep -c solo_hoy dist/apps/api/main.js         # 0  ← mi cambio NO está
```

El bundle salió en `C:/Users/Administrator/Trade_marketing/dist/apps/api` (el checkout **principal**, que estaba en otra rama), compilando *sus* fuentes. Un `git worktree` no tiene `node_modules` propios: apuntan por junction a los del repo principal, `npx` resuelve el `nx` de allá y nx toma **ese** directorio como workspace root, sin importar el `cwd`. `NX_DAEMON=false` **no** alcanza.

**Consecuencia:** todo el ciclo de verificación miente. El smoke corre contra una API construida de otra rama y falla sólo en las aserciones nuevas — que se lee exactamente igual que "mi feature está mal". Se pierde media hora buscando el bug en el lugar equivocado.

**Arreglo:**

```bash
NX_WORKSPACE_ROOT_PATH="$PWD" npx nx build api --skip-nx-cache
```

**Y la regla que importa: nunca confiar en el exit code — verificar el ARTEFACTO.** Basta un marcador del cambio:

```bash
grep -c "<algo que sólo existe en mi cambio>" dist/apps/api/main.js   # tiene que dar > 0
ls -la dist/apps/<app>/main.js                                        # y la fecha, de HOY
```

Vale para los tres proyectos (`api`, `view`, `vendor`) y para `nx test`. Si el `dist` del worktree tiene fecha vieja mientras el build dijo OK, es esto.

**Emparentado:** el mismo junction hace que la línea de comandos de un `nx serve` muestre siempre `Trade_marketing\node_modules`, así que **la ruta del proceso no dice qué rama está sirviendo** — hay que mirar el artefacto igual.

---

## 45. Un byte NUL dentro de un literal de string: el archivo se ve normal y `grep` lo llama binario

`libs/reconciliation/src/lib/store-arqueo.controller.ts` tenía, commiteado:

```ts
cajero_code: revela ? undefined : (user?.username || '\x00'),   // ← NUL real, no la secuencia
```

Los otros dos usos del mismo patrón en ese archivo usan `' '` (un espacio) — un centinela que no casa con nada y **falla cerrado**: sin username, la cajera no ve nada. Con el NUL falla distinto: **Postgres no admite NUL en `text`**, así que `upper(cajero_code) = <NUL>` levanta `22021 invalid byte sequence for encoding "UTF8": 0x00` y el endpoint devuelve **500** en vez de una lista vacía.

Cómo se delata, y es fácil pasarlo por alto: `grep` deja de tratar el archivo como texto.

```
Binary file libs/reconciliation/src/lib/store-arqueo.controller.ts matches
```

Ese aviso es la pista. Para encontrarlos en todo el repo:

```bash
python -c "
import os, io
for base in ('libs','apps','database'):
    for root, ds, fs in os.walk(base):
        if 'node_modules' in root: continue
        for f in fs:
            if f.endswith(('.ts','.js','.json','.css','.html','.md')):
                p = os.path.join(root, f)
                if b'\x00' in io.open(p,'rb').read(): print(p)
"
```

**Un falso positivo legítimo:** `libs/fiscal/src/lib/cfdi/cfdi.service.ts` tiene caracteres de control **a propósito** dentro del regex que limpia nombres de archivo, y lo declara con un `eslint-disable-next-line no-control-regex` justo arriba. Ese se queda: si el `eslint-disable` está, es intencional; si no está, es corrupción.

## Un `node_modules` enlazado por junction hace que nx pruebe OTRO árbol (2026-09-10)

Para no reinstalar el monorepo en un worktree nuevo, se enlaza `node_modules` con un junction al del checkout principal. Los builds salen bien — pero **`nx test` corre los specs del OTRO árbol**, y lo hace en silencio: reporta verde y ni un archivo de tu rama se ejecutó.

Se ve con `--listTests`, que imprime rutas absolutas:

```
npx nx test commercial -- --listTests
C:\\Users\\Administrator\\Trade_marketing\\libs\\commercial\\...   <-- el checkout principal, no el worktree
```

**Por qué:** Windows resuelve el junction al **destino**, así que cualquier herramienta que pase por `node_modules` y camine hacia arriba buscando la raíz del workspace aterriza en el árbol original. No es el daemon: con `NX_DAEMON=false` pasa igual.

**Cómo medirlo de verdad** — jest directo, con `rootDir` absoluto al worktree:

```bash
cd <worktree>/libs/commercial
node ../../node_modules/jest/bin/jest.js --config jest.config.ts \
  --rootDir "<ruta absoluta del worktree>/libs/commercial"
```

La diferencia no es cosmética: en la rama de integración nx decía **2 suites / 30 tests** en `commercial` y la corrida real eran **4 / 60**; en `view`, **5 / 56** contra **15 / 184**. Un "verde" que no ejecutó tu código es peor que un rojo.

## …y BORRAR ese junction con `Remove-Item` vacía el `node_modules` de TODOS (2026-09-11)

El hermano del anterior, y el caro: limpiar el worktree temporal con

```powershell
Remove-Item 'C:\tmp\integ5\node_modules' -Force -ErrorAction SilentlyContinue
```

**no borra el enlace: borra lo que hay del otro lado.** Windows PowerShell 5.1 atraviesa el punto de reanálisis, así que ese comando empieza a vaciar el `node_modules` del checkout principal — el de todas las sesiones.

**Pasó dos veces el mismo día** (2026-09-11), y la segunda quedó cronometrada: junction creado 13:23:27, `Remove-Item` 13:25:14, `node_modules` mutilado 13:25:35.

**Cómo se reconoce**, porque el síntoma engaña — parece que "faltan unos paquetes":

- faltan **`.bin`**, **`.package-lock.json`**, `@angular`, `@angular-devkit`, `@babel` … es decir, **todo lo que va alfabéticamente primero**;
- el último scope alcanzado queda **a medio borrar** (acá `@capacitor`: 5 de los 10 paquetes del lock) y su fecha de modificación es el instante exacto del corte;
- todo lo que sigue alfabéticamente está intacto, con fechas viejas;
- **no hay log de npm** a esa hora (npm siempre deja uno) ni nada en la cuarentena de Defender.

El borrado se detiene a mitad porque algún archivo está tomado por un proceso vivo — y `-ErrorAction SilentlyContinue` se come ese error, así que el comando **reporta éxito**. Al terminar, ni el build ni jest arrancan (`Cannot find module '@babel/generator'`), y el dev server de quien lo tuviera arriba se queda sin watcher.

**Qué hacer en su lugar.** Para quitar un junction sin tocar el destino:

```powershell
cmd /c rmdir "C:\tmp\integ5\node_modules"          # rmdir SIN /s borra sólo el enlace
[System.IO.Directory]::Delete("C:\tmp\integ5\node_modules", $false)   # equivalente en .NET
```

O directamente `git worktree remove <ruta> --force`, que ya deja el árbol limpio sin que nadie tenga que borrar el enlace a mano. `rm -rf` de Git Bash tampoco atraviesa el junction, pero mezclar los dos mundos en el mismo script es justo lo que produjo el incidente.

**Medido en vivo el 2026-09-11**, quitando los dos junctions huérfanos que habían quedado armados, contando el destino antes y después de cada `rmdir`:

```
ANTES:                  @angular=12  @babel=113  total=1421
rmdir C:\tmp\integ5\node_modules      -> @angular=12  @babel=113  total=1421
rmdir C:\tmp\verify-fpr\node_modules  -> @angular=12  @babel=113  total=1421
```

Cero diferencia: `rmdir` sin `/s` quita el enlace y no toca lo que hay del otro lado. Ese contraste es el gotcha entero.

⚠️ **El enlace sobrevive al worktree.** En los dos incidentes `git worktree list` ya no mostraba nada —los worktrees estaban removidos del registro— y el junction seguía vivo dentro de un directorio huérfano en `C:\tmp`. Un worktree quitado no garantiza que el enlace se haya ido: se comprueba con
`Get-ChildItem C:\tmp -Directory -Recurse -Depth 2 -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }`.

**Reponerlo:** `npm install --no-audit --no-fund` desde la raíz. Repone lo faltante sin tocar `package-lock.json` (medido: 385 paquetes, ~2 min). Avisá antes: le reescribe `node_modules` por debajo a cualquier dev server o watcher vivo de las demás sesiones.

## Un `computed()` que lee una propiedad plana se queda clavado (2026-09-10)

Reportado como *"a pesar de que elijo la sucursal no me libera el guardar"* en `/tienda/caducidades`. No era el permiso ni el alcance: el botón se gateaba con

```ts
readonly falta = computed(() => { ...
  if (this.puedeElegirSucursal() && !this.warehouseId) pend.push('la sucursal');  // ← campo plano
});
warehouseId = '';        // NO es signal
cantidad: number | null = 1;   // tampoco
```

Un `computed` **sólo se re-evalúa cuando cambia un signal que leyó**. `[(ngModel)]` escribía el campo plano, ningún signal cambiaba, y el `computed` servía su valor cacheado: *"falta la sucursal"* con la sucursal ya elegida. Lo desconcertante es que **se arreglaba solo** al tocar producto o fecha — ésos sí son signals y despertaban el cálculo.

**La regla:** todo lo que un `computed` lea tiene que ser signal. Si viene de `ngModel`, va como `[ngModel]="sig()" (ngModelChange)="sig.set($event)"` — el banana-in-box no existe para signals.

**Y el contraste que lo explica:** en `/tienda/arqueo` el mismo tipo de compuerta es `canSubmit(): boolean`, un **método**, y ahí nunca falló: los métodos se re-evalúan en cada ciclo de change-detection. Migrar un método a `computed` es un cambio de semántica, no una optimización — si sus dependencias no son signals, lo rompe en silencio.

## Un `ADD COLUMN` sobre una tabla de 50 filas encoló 11 sesiones de producción (2026-09-10)

`ALTER TABLE identity.role_permissions ADD COLUMN is_platform_admin ...` — 50 filas, milisegundos de
trabajo real. Se colgó 5 minutos y dejó **11 sesiones esperando**, entre ellas el
`select * from role_permissions where lower(role_name) = $1`, que es **el lookup de permisos que la
API hace en cada request**.

**La mecánica.** `ADD COLUMN` pide **ACCESS EXCLUSIVE**. No lo pudo obtener porque un `pg_dump`
llevaba **53 minutos** con una transacción abierta y un `AccessShareLock` sobre esa tabla. Y acá está
lo que lo vuelve un incidente y no una espera: **Postgres encola los pedidos de lock en orden**, así
que desde el instante en que el `ALTER` se puso a esperar, **toda lectura nueva de la tabla se formó
detrás de él** — aunque el lector sólo quisiera un `SELECT` y el dump se lo hubiera concedido sin
problema. Un lector barato queda atrapado detrás de un escritor que espera.

**El tamaño de la tabla no tiene nada que ver.** Lo que importa es (a) qué tan caliente es —cuántos
la leen por segundo— y (b) si hay una transacción larga abierta. `role_permissions` tiene 50 filas y
se lee en cada request autenticado: es de las más calientes de la base.

**La regla:** `SET LOCAL lock_timeout` antes de cualquier DDL, y **especialmente en las tablas chicas
y calientes**. Con `'3s'`, si el lock no está libre la migración **falla rápido** y no pasa nada;
sin él, se convierte en una caída de login. Reintentar es barato; bloquear la autenticación no.

```js
exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '3s'`);   // ← ANTES del DDL
  await knex.schema.withSchema('identity').alterTable('role_permissions', (t) => { /* … */ });
};
```

**Cómo se detecta.** Si un DDL trivial no termina en segundos, mirar `pg_locks` en vez de esperar:

```sql
SELECT l.pid, l.mode, l.granted, a.state,
       EXTRACT(EPOCH FROM (now() - a.xact_start))::int AS xact_seg, a.query
  FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
 WHERE l.relation = 'identity.role_permissions'::regclass;
```

Cancelar con `pg_cancel_backend(pid)` (no `pg_terminate_backend`): la transacción del `ALTER` revierte
limpia y la cola se libera sola. Verificado: 0 filas tocadas, sin registro en `knex_migrations`.

⚠️ **Y lo que duele:** este repo **ya conocía la trampa**. La Fase LC la documenta para
`gl_poliza_lines` (480k filas, *"una por una con `lock_timeout`, NO `migrate.latest()`"*). La lección
se había escrito como *"cuidado con las tablas grandes"*, y por eso no se aplicó acá. El criterio
correcto es **caliente**, no **grande**.

⚠️ **Corolario operativo:** mientras corre un `pg_dump` no entra ningún DDL. Si una migración falla
con `canceling statement due to lock timeout`, no es un bug de la migración — es que hay un volcado
abierto. Se reintenta después, no se sube el timeout.

---

## 46. Cambiar `stdio: 'inherit'` por tubos rompe `close`, y el síntoma es un cuelgue de 10 minutos

Vivido el **2026-09-11** en `run-prod-feeds.js` (VL.6.4), y **no llegó a producción porque se probó
a propósito** — con `close` a secas habría entrado esa misma noche al nocturno.

Para quedarse con la última línea de salida de un subproceso hay que pasar de `stdio: 'inherit'` a
tubos. Eso cambia una garantía que antes era gratis:

- `'exit'` dispara cuando sale **el proceso**.
- `'close'` dispara cuando se cierran **los flujos** — y un **nieto** que heredó el tubo los
  mantiene abiertos aunque el hijo ya haya salido hace rato.

Con `inherit` los flujos son los del padre y el problema no existe. Con tubos, un paso que sale en
un segundo se queda esperando a su nieto hasta que lo mate el timeout, **y queda registrado como
fallado**. Medido con un importer de mentira que deja un nieto de 30 s:

| | Resuelve en | Código |
|---|---|---|
| sólo `close` | **8,046 ms** (el timeout) | **124** |
| `exit` + gracia de 500 ms | **613 ms** | **0** |

No es hipotético: `import-auto-received`, `import-cash-cuts` e `import-caja-general` lanzan
subprocesos, y los tres están en el nocturno.

**El patrón correcto** — `exit` manda, `close` gana si llega antes (en el camino normal la gracia
no cuesta nada), y la cola de salida se captura igual en los dos casos:

```js
proc.on('exit',  (code) => { gracia = setTimeout(() => finish(code ?? 1), 500); });
proc.on('close', (code) => finish(code ?? 1));
```

⚠️ **Corolario:** un proceso padre con un tubo abierto **tampoco termina solo** — el listener de
`'data'` mantiene vivo el bucle de eventos hasta que muera el nieto. `run-prod-feeds` sale con
`process.exit()` explícito, así que no le pega; un script que dependa de terminar por sí mismo, sí.

---

## 47. `dotenv.config()` imprime un banner a stdout — y contamina cualquier `$(node -e …)`

Vivido el **2026-09-12** repuntando los carriles de Wincaja (VL.7.3). Para pasarle la URL de prod
a PM2 sin escribirla en el repo, lo natural es:

```sh
export DATABASE_URL_NEW="$(node -e "require('dotenv').config(); process.stdout.write(process.env.FLEET_DB_URL)")"
```

**Está mal.** `dotenv` moderno escribe a **stdout** una línea de cortesía al cargarse:

```
◇ injected env (52) from .env // tip: ⌘ enable debugging { debug: true }
```

Así que `$( )` captura **el banner pegado a la URL**. La variable queda no vacía —o sea que un
`[ -n "$VAR" ]` la da por buena— pero `pg` la parsea como cadena con espacios, en formato
`clave=valor`, y termina resolviendo un host inventado:

```
[cron-heartbeat] begin wincaja_replica_inc: getaddrinfo ENOTFOUND base
```

Lo insidioso es **dónde** falla: el carril arranca, `pm2 ls` lo pone `online`, la réplica escribe
bien… y lo único que se rompe es el **latido**. O sea que el proceso queda mudo justo cuando
acabás de moverlo, que es cuando más falta hace verlo. Además el texto del banner **rota al azar**
entre varios tips, así que el síntoma cambia de una corrida a otra.

**Lo correcto** — `parse()` sólo lee y devuelve, no imprime ni toca `process.env`:

```sh
export VAR="$(node -e "const fs=require('fs');process.stdout.write(require('dotenv').parse(fs.readFileSync('.env')).FLEET_DB_URL||'')")"
```

⚠️ **Y verificá la FORMA, no que esté llena.** Un `[ -n "$VAR" ]` no distingue una URL de una URL
con basura adelante. Parsearla y comparar el largo cuesta una línea:

```sh
node -e "const u=new URL(process.env.VAR); console.log(u.hostname, process.env.VAR.length)"
```

⚠️ Aplica a **cualquier** librería que salude por stdout (`dotenv`, algunos loaders de TS, CLIs con
telemetría). La regla general: **stdout de un proceso Node no es un canal confiable para capturar
un valor**, salvo que hayas apagado todo lo que pueda escribir ahí.

---

## 48. ⛔ `git commit --amend` en este repo pisa el commit de OTRA sesión

**Vivido el 2026-09-12, por mí, con daño real.**

Ya estaba documentado que el **índice de git está compartido** por ~10 sesiones y que por eso
hay que commitear con pathspec (`git commit -m "msg" -- <rutas>`). Lo que faltaba decir es que
**`--amend` tiene el mismo problema y el pathspec no lo salva**: `--amend` no toca rutas, toca
**HEAD**, y en este árbol HEAD cambia sin que tu sesión se entere.

La secuencia medida:

```text
e1855327  yo commiteo VU.2                       <- mi trabajo
285b34f0  yo amendo (el asunto salio con "@ ")   <- todavia era mio
d5d60421  yo amendo otra vez                     <- todavia era mio
d8c52bf7  OTRA sesion commitea GOTCHAS 47
29713d09  OTRA sesion commitea fix([SN.22])      <- HEAD ahora es de ELLOS
cce577d0  yo amendo -> le puse MI mensaje a SU commit
```

El contenido **no se perdió** (`git diff --stat 29713d09 cce577d0` = vacío): lo que se perdió fue
el **mensaje**, que es donde este proyecto guarda el porqué. Y cuando lo noté ya había otro commit
encima, así que ni siquiera se podía re-enmendar sin un rebase — que en un árbol donde otras
sesiones están commiteando es mucho peor que el problema.

**La regla:**

- ⛔ **Nunca `git commit --amend` acá.** Ni para arreglar un mensaje. Si el mensaje salió mal, se
  vive con él o se agrega un `git notes`.
- ✅ Un mensaje equivocado se corrige con **`git notes add -F <archivo> <sha>`**: no reescribe
  historia, aparece en `git log`, y se puede poner sobre un commit que ya no es HEAD.
- ⚠️ Y la causa del mensaje dañado: **no uses `-m` con acentos graves ni here-strings de
  PowerShell en Bash**. Un `` `qty_unit` `` dentro de `-m "..."` lo ejecuta el shell
  (`qty_unit: command not found`) y lo sustituye por vacío; un `@'…'@` deja el `@` pegado al
  asunto. Para un mensaje largo: escribilo a un archivo y `git commit -F <archivo> -- <rutas>`.

## 49. Un auto-ajuste que mide UNA vez es un bug diferido: se re-mide cuando cambia el INSUMO, no en "el momento"

La etiqueta de anaquel (`label.component.ts`) ajusta el tamaño del precio midiendo el ancho del
texto. Se arregló **tres veces** en tres sesiones, y las tres veces con la misma forma: *"faltaba
medir en tal momento"* — esperar `fonts.check` en vez de `fonts.ready`; colgar el re-layout también
de `ngOnChanges`; volver a medir el número al cierre del pase. Cada una dejó abierto el momento
siguiente, y la tercera se publicó como **la causa** de un desborde que no arreglaba.

**Lo que se midió en la caja que fallaba (Yurécuaro, 2026-09-15), con ese tercer parche ya en
producción** (verificado leyendo el chunk servido: `layout()` terminaba en `fitPrice` x2):

```
precio 15 mm (el techo) · ancho 127 px · necesita 142 · disponible 120 · cabe: false
```

Para haber **crecido** hasta 15 mm el bucle tuvo que medir el número en **≤ 107 px** en ese
instante. Ahora medía 127. **El mismo número, en la misma caja (129 px en ambas lecturas), era 19 %
más ancho que cuando se midió.** La caja no se movió; cambió el *insumo* de la medida (texto o
tipografía) DESPUÉS del pase, y nada volvía a medir. Ningún reorden de llamadas cierra eso.

**La regla:** una medida de texto depende de tres insumos —geometría, texto, tipografía— y vale
sólo mientras ninguno cambie. El diseño robusto no es "encontrar el momento", es **observar los
tres y re-medir cuando la firma de los tres cambia, y sólo entonces**:

- `ResizeObserver` sobre la raíz (geometría: re-escala de la hoja, entrar a impresión);
- `MutationObserver` sobre la raíz con `childList + characterData + subtree` y **sin `attributes`**
  — los ajustes escriben `style.fontSize`, observarlo sería un lazo;
- `document.fonts` `loadingdone` **más la verdad leída AL MEDIR**, no una bandera puesta una vez;
- una **firma** `ancho×alto | fuentesOk | textContent`: si no cambió, no hay pase (idempotente);
- y al terminar, el **veredicto en el DOM** (`data-etq-fit = ok | overflow | sin_medida`) para
  que quien imprime lo DIGA, en vez de imprimir callado. Lo que no se pudo medir es `sin_medida`,
  nunca `ok` (ADR-056).

**Dos trampas que estaban debajo y que esto destapó:**

1. ⛔ **`FontFaceSet.check()` devuelve `true` cuando NINGUNA `@font-face` coincide** con la familia
   preguntada ("no hay nada que cargar"). Es la especificación. Con las familias por `@import` a
   `fonts.googleapis.com` dentro del CSS del componente, en la ventana entre montar el componente
   y bajar ese CSS `check('11mm Anton')` decía **sí** sin que Anton existiera. Cuando el navegador
   expone la lista de caras (`FontFaceSet` es iterable), exigir además una cara de esa familia con
   `status === 'loaded'`.
2. ⛔ **Una bandera de una sola vez con tope de tiempo** (`FUENTES_OK = true` al resolver una espera
   que también resolvía a los 3 s) gobernaba el **crecimiento**: internet lento → creció contra la
   fuente de respaldo → Anton llegó a los 4 s → nadie re-midió. La espera con tope sólo puede
   gobernar una **marca** ("ya se puede clonar a impresión"); la verdad para decidir el techo se
   lee en el instante de decidir.

Y la raíz de que dos cajas iguales midieran distinto: **las fuentes bajaban de internet en cada
caja**. Ahora viajan con la app (`apps/view/src/assets/fonts`, OFL junto a los archivos; Baloo 2
es variable y un archivo cubre 500–800). Una dependencia de red por máquina no es una fuente de
verdad, es una fuente de variación.

**Cómo se probó:** siete pruebas nuevas en jsdom (mutar el texto sin pasar por Angular → re-mide;
escribir `style` → **no** re-mide; `loadingdone` con la firma cambiada → re-mide una vez, y el
mismo aviso sin cambio → cero; dos pedidos sin cambio → cero pases; el veredicto en jsdom es
`sin_medida`), y se rompió a propósito dos veces (quitar el `mo.observe`, quitar el
`addEventListener('loadingdone')`): **2 fallas cada vez**, verde al restaurar. Ver `label.component.ts`
(encabezado + `observar()`/`ajustar()`) y `etiqueta-hoja.spec.ts`.

### 49.1 · Corolario: un `@font-face` dentro de los estilos de un COMPONENTE no existe hasta que ese componente se renderiza

Al mover las fuentes de la etiqueta desde `fonts.googleapis.com` a `assets/`, las declaré en los
`styles: [...]` del propio componente. **Angular inyecta los estilos de un componente en el primer
render de ese componente.** Consecuencia medida, con el build ya en producción:

- Con la pantalla de etiquetas abierta y **sin ninguna etiqueta en la cola** no existía ninguna
  `@font-face` → el navegador no tenía qué descargar → `document.fonts.load()` resolvía sin bajar
  nada, y el chip de la pantalla declaraba, correctamente, **"falta Anton, Bebas Neue y Baloo 2"**.
- Al agregar el primer producto se inyectaban los estilos y **recién ahí** empezaba la descarga.
  O sea: **la primera etiqueta siempre se medía contra la tipografía de respaldo**, y el resultado
  dependía de quién ganara la carrera en esa máquina. Medido, mismo producto y mismo Chrome 152:
  un equipo `ok 11.75mm`, el otro `overflow 15mm` (el techo).
- Por qué el techo: para **crecer** hasta 15 mm el bucle tuvo que medir ≤107 px, y después el
  mismo número medía 127. La cadena de respaldo (`Impact, Haettenschweiler, Arial Narrow`) tiene
  fuentes **más angostas** que Anton; crecer contra una de ellas deja el número más grande de lo
  que Anton aguanta. Es exactamente el modo de falla que el propio archivo tenía documentado, y
  el seguro que lo evitaba (`fuentesOk`) no alcanzaba porque las caras **todavía no existían**.

**Reglas:**

- ⛔ Un `@font-face` (y cualquier `@import` de tipografía) va en el **CSS global**, nunca en los
  estilos de un componente. Si el tamaño de algo depende de esa fuente, la declaración tiene que
  existir **antes** que el primer elemento que la usa.
- ⚠️ Y el chip que decía "tipografía ✓" en ese mismo estado **mentía** por la trampa de §49: sin
  ninguna cara que coincida, `check()` devuelve `true`. Al exigir `status === 'loaded'` el chip
  pasó a decir la verdad — y la verdad era que las fuentes no estaban. *Un diagnóstico que se
  vuelve "más ruidoso" después de hacerlo estricto no está roto: está destapando lo que tapaba.*
- ✅ **El invariante que no depende de entender la causa:** un pase de ajuste **no puede TERMINAR
  en desborde si un tamaño menor cabe**. Si el veredicto sale `overflow`, se re-ajusta y se vuelve
  a juzgar (un reintento; si sigue, es que no cabe ni en el piso y se declara). Esto habría
  contenido el defecto sin saber nada de tipografías.
- ✅ **El rastro de la medición se escribe en el DOM** (`data-etq-medida` = tamaño | ancho del
  número | espacio | con qué tipografía). El dato que importaba —el ancho **en el instante de
  medir**— no quedaba en ningún lado, y por eso costó cuatro hipótesis refutadas y un parche
  publicado que no arreglaba nada.

### 49.2 · La causa de fondo: `document.fonts` dice "cargada" ANTES de que el navegador re-maquete el texto

Tres entregas después (§49, §49.1) la etiqueta seguía saliendo mal en una caja y bien en la de al
lado. Lo que lo destrabó fue una frase del operador, no una sonda: **«si cambio las dimensiones se
hace pequeño el número; si lo dejo normal queda grande; en otra computadora sale normal»**.

El rastro que la propia etiqueta escribía (`data-etq-medida`) decía:

```
ok :: 15mm | 91 | 120 | fuentes
```

Con Anton cargada y pintando. Pero **`$86.00` en Anton a 15 mm mide 127 px, no 91** — y 91 px es
exactamente lo que ese número mide a **10.75 mm**. O sea: *el estilo ya decía 15 mm y el elemento
seguía MEDIDO con la maquetación de la tipografía anterior.*

**`document.fonts.check()` / el evento `loadingdone` informan que la cara terminó de cargar, no que
el texto que la usa ya se volvió a maquetar.** El bucle crece contra el ancho viejo (más chico)
hasta el techo; cuando el navegador re-maqueta con la fuente definitiva el número se ensancha y
desborda. De ahí las tres observaciones: redimensionar lo arregla (fuerza re-layout), la otra
computadora sale bien (ahí el swap ocurre antes de medir), y el veredicto decía `ok` porque
**estaba juzgando con la misma medida vieja**.

**Y por qué el mecanismo de §49 no lo veía:** la firma vigilaba `root.offsetWidth/offsetHeight`, y
esta etiqueta es de **tamaño fijo** (82×35 mm) — esos números no cambian nunca, así que el
`ResizeObserver` de la raíz **no dispara jamás**. La firma vigilaba las *causas* que se me
ocurrieron (geometría, texto, tipografía) y ninguna de las tres cubre un re-maquetado del navegador.

**La regla, y es general para cualquier auto-ajuste que mida texto:**

> **Vigilá el EFECTO, no sólo las causas: la firma tiene que incluir la medida misma.**
> Y **cada pase que maqueta pide un pase de verificación** en el cuadro siguiente, así una
> re-maquetación tardía se corrige sola sin depender de que algún evento avise. Converge porque la
> firma se recalcula *después* de maquetar: si nada se movió, el pase siguiente no hace nada.

```
firma = root.offsetWidth × offsetHeight | fuentesOk | priceEl.offsetWidth × offsetHeight | textContent
                                                      ^^^^^^^^^^^^^^^^^^ la pieza que faltaba
```

⚠️ **Un veredicto que se calcula con la medida sospechosa no es una red de seguridad.** El
invariante de §49.1 («un pase no puede terminar en desborde si un tamaño menor cabe») estaba puesto
y **no se disparó**, porque `veredicto()` leía los mismos 91 px. Una compuerta que comparte el dato
defectuoso con lo que vigila no vigila nada.

**Probado con una prueba de COMPORTAMIENTO, no un candado de texto:** en jsdom se simula el ancho
medido cambiando de 91 a 127 **sin ningún evento** (ni resize, ni `loadingdone`, ni cambio de
texto) y se exige que haya un segundo pase de ajuste, y que después converja (si no, sería un lazo
por cuadro). Roto a propósito de dos formas —sacar la medida de la firma, sacar el pase de
verificación— y las dos dan **rojo en esa prueba**.

### 49.3 · La solución de fondo: el tamaño se CALCULA con las métricas de la tipografía, no se mide del DOM

Cuatro entregas seguidas (§49, §49.1, §49.2) fueron **la misma forma de arreglo** — *"medir el DOM
en el momento correcto"* — y las cuatro fallaron en la misma caja:

| | qué se hizo | qué se asumió |
|---|---|---|
| ET.5 | re-medir al cierre del pase | "la caja se movió después" |
| ET.6 | observadores + firma | "faltaba detectar el cambio" |
| ET.6b | fuentes locales + reintento | "la fuente llega tarde" |
| ET.6c | la medida entra en la firma | "el navegador re-maqueta tarde" |

**Lo frágil no era el momento: era medir el DOM.** Mientras el tamaño dependa de leer `offsetWidth`
de un elemento vivo, existe un estado del navegador —tipografía a medio aplicar, maquetación
diferida, capa compuesta— en el que ese número miente, y se persigue el estado número cinco.

**La regla:**

> Un auto-ajuste de texto se resuelve con **aritmética sobre las métricas de la fuente**
> (`canvas.measureText`), no con un bucle que lee el elemento. El ancho es **afín** en el cuerpo,
> así que se mide una vez a un tamaño de referencia y se despeja:
>
> ```
> tamaño_máx = min( techo,
>                   (disponible/K − fijo_px) / ancho_por_mm,     ← por ancho
>                   disponible_alto / (px_por_mm · line-height) ) ← por alto
> ```
>
> Sin elemento, sin reflow, sin maquetación y por lo tanto **sin momento**: el mismo texto con la
> misma fuente da siempre el mismo resultado. Y si la fuente aún no está usable, el canvas resuelve
> la cadena de respaldo igual que el DOM — o sea mide **la que va a pintar**, que es lo correcto.

**Los cuatro detalles que hacen que la cuenta sea exacta y no aproximada:**

1. **Cada pedazo se mide con SU cuerpo.** El signo va a `.5em` y el punto a `.78em`; medir la
   cadena entera a un solo tamaño da de más y el precio saldría más chico de lo que puede.
2. **Lo que está en mm no escala con el cuerpo.** El `margin-right` del signo es un término
   independiente (`fijo_px`), no parte del ancho por milímetro — por eso la fórmula es afín.
3. **Se redondea hacia ABAJO al paso.** Redondear hacia arriba es volver a desbordar.
4. **Las constantes del CSS que usa el cálculo (`line-height`, los `em`, el margen) están
   duplicadas en el TS y el spec exige que coincidan.** Si se mueve una sola, el tamaño se decide
   contra una geometría que no es la que se imprime.

⚠️ **Y el veredicto tiene que juzgar con la MISMA regla.** Mientras `veredicto()` leía
`offsetWidth`, decía `ok` sobre un número desbordado porque leía los mismos 91 px falsos que habían
causado el desborde. *Una compuerta que comparte el dato defectuoso con lo que vigila no vigila nada.*

**El camino viejo (bucle sobre `offsetWidth`) se conserva SÓLO para cuando no hay canvas** (jsdom,
algún kiosco viejo), y ahí vale lo de siempre: es lo que había.

**Probado con la propiedad, no con el síntoma:** en jsdom se sustituye el medidor por métricas de
mentira pero coherentes y se hace que `offsetWidth` **mienta en las dos direcciones** — 1 px (que
antes hacía crecer hasta el techo de 15 mm) y 9999 px (que lo hundía al piso de 4.5). **Las dos
mentiras dan el mismo tamaño.** Si alguien vuelve a hacer que el ancho salga del elemento, esas dos
lecturas se separan y la prueba se pone roja. Tres roturas a propósito verificadas (quitar el
camino determinista, devolver el veredicto a `offsetWidth`, medir el punto con el cuerpo del
número) → rojo cada una.

⚠️ **Al escribir esa prueba, el primer pase usaba `offsetWidth = 0`** — que es lo que jsdom ya
devolvía, así que la firma no cambiaba, **no se re-maquetaba y se leía el tamaño viejo**. Una
prueba que no cambia el estado que dice ejercer no prueba nada; las dos mentiras tienen que ser
distintas entre sí **y del valor inicial**.

## 50. Un folio de Kepler NO identifica un turno: se reusa el mismo día en la misma caja

Medido en prod (SM.35, 2026-09-15) sobre `kepler_ods.kdpv_folio_caja`: el folio
`c3` tiene **15 claves duplicadas** en la clave `(sucursal, caja, fecha, folio)`,
**las 15 con dinero distinto**. El caso canónico: suc01 caja1 del 03/09, folio
**68**, son **dos turnos de dos cajeros** —`10C01` con esperado $53,474.85 y
retiro $49,000, y `26VHGH` con $12,184.01 y retiro $0—.

Qué cobró:

- El `DISTINCT ON (sucursal, caja, fecha, folio)` del sync (y de su gemelo
  `load-cash-cuts-from-ods.js`) se quedaba con **uno** y el otro **no existía**
  en `analytics.cash_cuts`: **16 filas, $485,076.32 de esperado y $278,900 de
  retiro** perdidos en silencio. No faltaba una columna — faltaba el turno.
- `compare()` buscaba el corte con `.where({tenant_id, warehouse_code, folio}).first()`
  **sin orden**: podía comparar el arqueo de una cajera contra el corte de otra,
  de cuatro días antes.
- El join de `porCajera()` ligaba el arqueo por `cash_cut_folio = folio` sin caja
  ni fecha, así que podía colgarle a una cajera el conteo de la compañera.

**Regla:** para identificar un turno hacen falta `sucursal + caja + fecha +
folio + cajero de cierre` (`c8`). Y si la clave única de la tabla destino no
incluye al cajero, el `DISTINCT ON` **no puede** incluirlo: el `ON CONFLICT`
revienta con *"cannot affect row a second time"*. Se cambian las dos juntas.

⚠️ En un índice único los NULL son **distintos** por default: sin
`NULLS NOT DISTINCT` (PG15+) dos cortes sin cajero del mismo folio vuelven a
coexistir y el agujero sigue abierto.

⚠️ Y el corolario general: **un test que no escribe no prueba un `ON CONFLICT`**.
`test-newdb-cash-cuts-sync.js` estaba verde con 0 cortes en su ventana, así que
un target de conflicto que no resolviera habría pasado inadvertido hasta correr
en una sucursal con datos — y ahí deja de traer cortes enteros, no un campo.

## 51. `COMMENT ON` no acepta bind params

`knex.raw("COMMENT ON COLUMN t.c IS ?", [texto])` falla con
`syntax error at or near "$1"`. `COMMENT ON` toma un **literal**, no un
parámetro. Va inline con la comilla escapada:

```js
await knex.raw(`COMMENT ON COLUMN t.c IS '${String(txt).replace(/'/g, "''")}'`);
```

Cuesta caro porque revienta **a mitad de la migración**: el `ADD COLUMN` de
arriba ya corrió, y si la migración no fuera transaccional quedaría la columna
sin el comentario y el ledger sin la fila.

## 52. ❌ REFUTADO — se midió la base de DESARROLLO y se publicó como incidente de producción

> ### ⚠️ Leer esto antes que el resto de la sección
>
> **El incidente NUNCA existió en producción.** Re-medido el **2026-09-18 20:26 MX** contra las dos
> bases en el mismo minuto:
>
> | tabla | `platform_test` (dev, `.245`) | **producción** |
> |---|---|---|
> | `kdii` | 04-sep · **14.2 días** | 20:12:49 · **13.9 min** |
> | `kdik` / `kdil` | 04-sep · **14.2 días** | 20:26:25 · **0.3 min** |
> | `kdm2` | 09-sep · **9.1 días** | 20:26:39 · **0.1 min** |
> | detector de 10 min | **0 vivos de 59** | **17 vivos de 240** |
>
> Las fechas de dev coinciden **exactamente** con las que esta sección reportó: es la misma base,
> y sigue congelada hoy. Está bien que lo esté — **nadie alimenta el `kepler_ods` de dev**; los
> carriles on-prem escriben a prod (`ods_live_hot` corriendo, `ods_live_mirror` ok hace 2.4 min con
> 464 filas, `cdc_reconcile` ok hace 14.8 min). Lo mismo vale para las fechas de agosto que esta
> sección cita de `analytics.cron_runs`: son de dev. En prod, `feed_stock` cerró hace 2.9 minutos.
>
> **El dato para refutarlo estaba en esta misma sección**, en la frase "confirmado directo contra
> `platform_test`". Nadie lo leyó como lo que era. De ahí sale la regla del **§56**.
>
> ### Lo que SÍ es cierto y sigue vivo — el hallazgo era bueno, la causa no
>
> * **Zamora `05` vale $12.37M** de inventario a costo en el ODS. Real: la réplica del POS —el ERP
>   mismo— devuelve **$12,368,582**, idéntico al peso, 3,241 SKUs. El ODS es fiel a su fuente.
> * **El producto `17237` tiene 30,250.54 unidades en Zamora** contra 21–86 en las otras cinco
>   sucursales, a $53 = **$1,603,278**. Error de captura real en Kepler, **sin dueño asignado**.
> * ❌ Pero el resto (~$8.8M) **no es "existencia de hace 12 días sin descontar ventas"**: el carril
>   no estaba atrasado y el ERP declara esa cifra. Si el inventario real de Zamora fuera ~$2M, el
>   problema está en Kepler, no en la replicación — y esa comparación necesita su propia fuente.
>
> **Pendiente real, medido el 2026-09-18:** `kdik`/`kdil` (existencia) cubren **8 sucursales — falta
> `08` Morelia Abastos**, que arrancó ese día. Y en `kdm1` hay documentos con **fecha futura**: `00`
> tiene 37 hasta el 2026-12-31, `01` diez hasta el 09-25, `02` uno hasta el 12-14. Las matvistas del
> sell-out filtran `c9 <= hoy`, así que están protegidas; cualquier consulta que no filtre, no.

<details>
<summary>Texto original del 2026-09-16, conservado como hipótesis refutada</summary>

**Hallado 2026-09-16** mientras se investigaba por qué el indicador de
frescura de `catalogo-kp` salía en blanco (`0SistemasMD/catalogo-kp`,
`docs/CHECKPOINT.md`, pendientes #1 y #2 de esa fecha). Confirmado directo
contra `platform_test` con el rol de sólo lectura `dev_sistemas`:

```sql
SELECT table_name, last_push_at, rows_last
FROM kepler_ods._sync_status
WHERE table_name IN ('kdii','kdik','kdil','kdm2');
```

| tabla  | qué es                    | último push (`last_push_at`) |
|--------|---------------------------|-------------------------------|
| `kdii` | catálogo                  | 2026-09-04 21:26:59 UTC       |
| `kdik` | existencia/valuación      | 2026-09-04 21:27:25 UTC       |
| `kdil` | existencia/acumulados     | 2026-09-04 21:27:25 UTC       |
| `kdm2` | ventas                    | 2026-09-09 23:44:13 UTC       |

Vuelto a medir el 2026-09-16 21:16 UTC: **12 días sin moverse** en
catálogo/existencia, **7 días** en ventas. Una primera revisión
(2026-09-10, ver el mismo CHECKPOINT de catalogo-kp) sólo había
encontrado `kdii`/`kdik`/`kdil` frenadas, con `kdm2` "casi al día"
(~1 día de atraso en ese momento) — **`kdm2` se congeló recién DESPUÉS**
de esa revisión. Ya no es un carril aislado: son 3 de 4 medidos, y el
cuarto se apagó mientras se investigaba el primero.

**`analytics.cron_runs`** (la fuente que ya usa el resto de la Suite,
ver §17/§35) da fechas **todavía más atrasadas y que no concuerdan**
con `_sync_status`:

| `job_key`            | `last_finish` |
|-----------------------|---------------|
| `feed_catalog`        | 2026-08-26    |
| `feed_stock`          | 2026-08-26    |
| `kepler_sales_fact`   | 2026-08-27    |
| `kepler_stock`        | 2026-09-02    |

Dos fuentes de frescura para el mismo pipeline, dos calendarios
distintos de "última corrida", y ninguno coincide con el otro — lo que
sugiere que puede haber más de un carril fantasma (uno que ya nadie
alimenta hace semanas, marcado como si fuera la señal viva) o que
`_sync_status` y `cron_runs` dejaron de ser la misma verdad en algún
punto sin que nadie lo notara.

**Impacto de negocio ya confirmado** (investigado en catalogo-kp,
2026-09-10): comparando Zamora Centro (sucursal 05) contra Kepler en
vivo, el catálogo mostraba $12.06M de inventario a costo vs. ~$2M
reales. De esa brecha, $1.26M es un error de captura real y aislado en
Kepler (producto `17237`, 30,240.7 KG capturados vs. 22–46 KG normal en
cualquier otra sucursal — huele a punto decimal, no corregible desde
aquí). El resto (~$8.8M) es simplemente existencia de hace 12 días que
no ha descontado 12 días de ventas — afecta a TODA la base, no sólo
Zamora.

**Huele a §35** (el healthcheck dice "healthy" con el proceso muerto
adentro), pero no se pudo confirmar contra los hosts reales desde una
sesión sin SSH/RDP a las máquinas on-prem que corren el shipper.
**Lo que falta revisar, en la máquina real:**
1. Estado del contenedor/proceso que hoy sirve este carril (`ods-live-hot`
   u otro) — uptime declarado vs. última fila de verdad escrita.
2. `guardian.log` de FeedGuardian — ¿mató el proceso a media pasada
   como en §35, dejando las ramas de catálogo/existencia sin alcanzar?
3. Si el shipper de `kdii`/`kdik`/`kdil`/`kdm2` corre por Docker, por
   tarea de Windows, o por los dos a la vez pisando el mismo renglón
   (el bug exacto de §35).
4. Por qué `analytics.cron_runs` no se escribe para estos 4 `job_key`
   desde el 26–27 de agosto — mismo proceso que además alimenta
   `_sync_status`, o carriles completamente separados que fallaron cada
   uno por su cuenta.

No se reinició nada desde acá — ni acceso a los hosts, ni sentido:
mismo criterio que §35/§39, reiniciar a mano sin entender la causa real
sólo esconde el síntoma hasta la próxima vez.

</details>

⚠️ Los cuatro puntos "lo que falta revisar en la máquina real" de arriba **ya no aplican**: se
revisó desde `md` el 2026-09-18 y los carriles están vivos. No hay proceso muerto que buscar.

## 53. En Windows, la CAJA de la letra de unidad decide si Angular compila tus tests

**Síntoma:** la misma suite, el mismo comando, dos resultados.

```
npx vitest run   (parado en apps/view) → RUN v4.1.11 C:/Users/…/apps/view →   6 fallas · 0 avisos
npx nx test view                       → RUN v4.1.11 c:/Users/…/apps/view → 125 fallas · 32 avisos
```

El aviso que salía era éste, 32 veces:

```
[@analogjs/vite-plugin-angular]: "…/label.component.ts" contains Angular decorators
but is not in the TypeScript program. Ensure it is included in your tsconfig.
```

**Y el tsconfig estaba bien.** Se midió: `readConfiguration()` devolvía **495 rootNames**, con
esos archivos adentro. Lo que fallaba era la BÚSQUEDA, no el programa: Node hereda de
`process.cwd()` la caja de la letra de unidad, Nx lanza el comando con `c:` minúscula, Vite
normaliza los ids de módulo contra esa raíz, y el compilador de Angular indexa con la ruta que le
devuelve TypeScript (`C:` mayúscula). Dos cadenas que apuntan al mismo archivo y no son iguales.

**Fix:** `raizCanonica()` en [`vitest.shared.ts`](../vitest.shared.ts) — se fuerza la mayúscula
antes de dársela a Vite y al plugin.

⚠️ **Lo caro no fue el bug, fue la pista falsa.** Las primeras mediciones decían, de forma
perfectamente consistente, que el problema era el paralelismo: serializado pasaba, en paralelo
fallaba, y hasta había una explicación creíble (la compilación de Angular es un estado compartido).
Era casualidad: **todas** las corridas directas eran en mayúscula y **todas** las de Nx en
minúscula. La variable verdadera estaba pegada a la falsa. Se destrabó recién al cruzar las dos en
una tabla de cuatro celdas; probando una sola variable, la respuesta equivocada se confirmaba las
veces que quisieras.

Cuando "A falla y B pasa" tenga una explicación demasiado redonda, buscá qué OTRA cosa cambió junto
con A y B antes de creerle.

## 54. Un signo de menor en un comentario CSS también rompe el archivo (hermano del §34)

§34 dice que un backtick en un comentario de `styles:` parte el template literal. Hay un segundo
carácter con el mismo efecto y otro camino: el **signo de menor**.

Angular, al inlinear un bloque de CSS, escapa ese signo a su forma CSS (barra, `3`, `c`) para que
no cierre una etiqueta de estilos en el HTML. Ese texto termina dentro de una cadena de JavaScript,
donde `\3` es un **escape octal heredado — prohibido en módulos ESM**. Resultado:

```
RollupError: Parse failure: Legacy octal escape is not permitted in strict mode
At file: virtual:angular:jit:style:inline;51fb13ac2f5252d0:156:56
```

El archivo señalado es **virtual**, y el mensaje habla de octales: nada apunta a que escribiste
"un elemento de estilos" con los signos literales en un comentario.

Vivido el 2026-09-17 en `tienda-etiquetas.component.ts` (`[NX.3]`): la suite entera de esa pantalla
—7 pruebas— no cargaba. **Con jest no pasaba**, porque ts-jest nunca hace pasar el CSS por un
parser de JavaScript; apareció al migrar a Vitest. Y se pisó DOS veces: la primera al escribir el
comentario que documentaba el fix, que traía el mismo signo y además backticks.

**Regla:** dentro de `template:` y del arreglo de `styles:` — ni backticks, ni signos de menor o
mayor, tampoco en comentarios. Nombrá los elementos en prosa ("el elemento body", "un elemento de
estilos"). En los JSDoc de la clase, fuera del decorador, no hay problema.

## 55. Una tabla que el POS publica y el espejo no escucha: el hueco que NINGÚN latido puede ver

La publicación de los POS Kepler es `ods_pub_pilot FOR TABLES IN SCHEMA md`. Eso hace que una tabla
nueva del origen **entre sola a la publicación** — y de ahí sale la falsa tranquilidad: parece que
el esquema se mantiene solo. No se mantiene. El **suscriptor** no escucha esa tabla hasta que
alguien corre `ALTER SUBSCRIPTION … REFRESH PUBLICATION`.

Y Kepler crea **una tabla de póliza contable por mes**: `kdc2YYMM`. Así que cada 1° de mes, la
contabilidad del mes nuevo deja de replicarse y **nada se pone rojo**: la suscripción sigue
`enabled`, el apply worker sano, el lag en segundos, `pg_stat_subscription` impecable. No hay nada
que pueda fallar, porque no hay nada intentándolo. La tabla simplemente no está en
`pg_subscription_rel`.

⚠️ Y es un hueco que los sensores existentes **no pueden** ver, por construcción:
`ods_live_hot`/`ods_live_mirror` miden que el caño se mueva, y `cdc_reconcile` mide que no falten
filas **de lo que el espejo escucha**. Ninguno mira lo que no escucha.

### Son TRES capas distintas, y la primera tapa a la segunda

| | síntoma | dónde se ve |
|---|---|---|
| **1. sin permiso** (`ERP_KEPLER.md` §4.2b) | `srsubstate='d'` reintentando para siempre | `pg_subscription_rel` |
| **2. sin suscribir** (esta sección) | la tabla no existe en `pg_subscription_rel` | **en ningún lado** |
| **3. sin tabla local** | el `REFRESH` aborta entero | sólo al intentar el REFRESH |

Medido el 2026-09-18, y el orden importó: primero se cerró la capa 1 con
`database/scripts/kepler-pos-grant-ods.js` (13 tablas trabadas → 0) y **recién entonces** se vio la
capa 2, porque mientras Canindo tenía `kdc22609` sin permiso, nadie miró si además estaba suscrita.

* `kdc22609` sin suscribir en `md_06` Canindo: **2,162 renglones de septiembre** esperando en el
  origen, con 6,322 documentos vendidos ese mes y agosto replicado normal (1,971 renglones).
* `kdc22610` (octubre) sin suscribir en **7 de 9 ramas**.

### ⛔⛔ CORRECCIÓN 2026-09-21 — la capa 3 NO es silenciosa: MATA LA RAMA ENTERA

Lo de abajo describe la capa 3 como "la tabla no se puede suscribir". **Es peor que eso**, y lo
cobró Morelia Abastos tres días después de escribir esta sección.

Si el origen **crea** una tabla después del último `REFRESH` y **alguien le escribe una fila**, el
publicador manda ese cambio igual (la publicación es por schema, la tabla entró sola). El apply
worker recibe un cambio para una relación que no existe localmente y **muere**:

```
ERROR: logical replication target relation "md.kdvavance" does not exist
```

Postgres relanza el worker cada 60 s y vuelve a morir. **No es esa tabla la que se pierde: es la
sucursal completa.** `sub_md_08` estuvo así del **19 al 21 de septiembre** — 929 documentos de
venta detenidos, dos días de Morelia Abastos, incluido el domingo entero (488 documentos).

⚠️ **Y los dos indicadores obvios estaban VERDES:**

| indicador | decía | realidad |
|---|---|---|
| `pg_subscription_rel` con `srsubstate<>'r'` | **0** | la rama llevaba 2 días muerta |
| `kepler-replica-refresh.js` | **`+0`, "al día"** | el REFRESH no ve la tabla que rompe |
| `pg_subscription.subenabled` | **`true`** | sí, y sin worker |

Los tres son ciertos y ninguno sirve. **El único que lo ve es `pg_stat_subscription`**: la fila de
esa suscripción sale con **`pid` NULL** y `latest_end_time` NULL, mientras las sanas traen pid y
1-12 segundos de rezago.

```sql
-- en cada kepler_md_NN: una rama sin worker es una rama muerta, por enabled que esté
SELECT subname, pid, latest_end_time,
       round(extract(epoch FROM (now() - latest_end_time)))::int AS seg
  FROM pg_stat_subscription WHERE pid IS NULL OR latest_end_time < now() - interval '10 min';
```

Y el motivo exacto sólo está en el log del contenedor, no en ningún catálogo:

```bash
docker logs --since 30m pgvector-md 2>&1 | grep -iE "ERROR|FATAL|does not exist" | tail
```

El arreglo es el mismo (`kepler-replica-refresh.js` crea la tabla desde un donante y reintenta:
`+9 tablas, todas en 'r' en 81 s`, y la rama recuperó los 929 documentos en menos de un minuto),
pero **el que lo detecta es otro**. Esto es exactamente ADR-056: el latido prueba que el caño se
mueve, no que llegó todo — y acá ni siquiera había latido por rama.

### ⛔ La capa 3: `REFRESH PUBLICATION` es atómico

Si el origen publica una tabla que la réplica no tiene localmente, el `REFRESH` **falla entero** con
`relation "md.X" does not exist` y no suscribe **ninguna** — ni las que sí podía. Medido: 14 tablas
así (RH, nómina CFDI y dos pólizas viejas), heredadas de instalaciones de Kepler con versiones
distintas entre plazas. O sea que la capa 3 **bloquea el arreglo de la capa 2**, y el mensaje sólo
nombra una tabla por intento.

El arreglo es crear la tabla faltante en la réplica y reintentar. El DDL sale de **otra réplica que
sí la tenga**, no del origen — las contraseñas de los POS no son uniformes. Antes de copiar hay que
comparar la firma (columnas, tipos, NOT NULL, PK) en **todas** las réplicas que la tengan: si no son
idénticas, no se adivina.

⚠️ Y la tabla nueva **no puede nacer con los permisos por default**: el `pg_default_acl` del schema
`md` en la réplica otorga a `platform_ro` y `dev_ro` pero **no a `app_runtime`** — el mismo cable
cruzado del §4.2b, de este lado. Se copian los grants de una tabla hermana (`md.kdm1`).

### Lo que queda puesto

`database/scripts/kepler-replica-refresh.js` hace las tres cosas y **re-mide el estado** (no se
conforma con que el comando no falle). Corre diario 06:22 MX desde `ops/vl/crontab.feeds`, con
latido `kepler_replica_refresh` y umbral en `CRON_JOBS`.

⚠️ **Diario aunque el hueco sea mensual.** Un job mensual no se puede vigilar: pasaría 29 días
"vencido" y su umbral tendría que ser tan holgado que no avisaría de nada.

⚠️ **No se puede adelantar.** Correrlo el 18 de septiembre NO suscribe la tabla de octubre: la
`kdc22610` que aparece en las réplicas es una sombra del `pg_dump` con que se armó el espejo — en
el origen todavía no existe, Kepler la crea el 1°. Medido: el `REFRESH` de ese día dio `+0` en las
7 ramas que la tenían localmente.

## 56. ⛔⛔ REFUTÁ TU PROPIA IDEA antes de escribir algo que cambie cómo opera el equipo

**Regla dura, sin excepciones.** Antes de escribir cualquier cosa que le diga a otro qué hacer o
qué no hacer, tenés que intentar **demostrar que estás equivocado**, y dejar ese intento escrito en
el mismo texto. Si no podés nombrar qué evidencia te haría estar equivocado, **todavía no lo
escribas**.

Aplica a: un `⛔ ABIERTO` · un "no usar" · "incidente activo" · "chequeo obligado antes de publicar
cualquier número" · un umbral de alerta · una fila de tablero · un comentario de código que
desaconseja una ruta · un runbook · un mensaje de commit que afirma una causa.

No aplica a describir lo que hiciste. Aplica a **afirmar por qué pasa algo** y a **mandar a otros a
actuar**.

### Las cinco preguntas, cada una con su caso vivido

1. **¿Contra QUÉ base, host y rol lo medí? Nombralo en el texto.**
   §52 midió `platform_test` —la base de **desarrollo** de `.245`— y lo publicó como incidente de
   **producción**. Medido el 2026-09-18, mismo minuto, las dos bases: dev `kdii/kdik/kdil` congeladas
   hace **14.2 días** y `kdm1/kdm2` hace **9.1**; prod las mismas cuatro empujando hace **0.1 a 13.9
   minutos**. El propio §52 decía "confirmado directo contra `platform_test`" — el dato para
   refutarlo estaba **en la misma frase**, sin que nadie lo leyera como lo que era.

2. **¿Quién ESCRIBE ese dato?** Si no hay nadie alimentándolo, "congelado" es el comportamiento
   esperado, no una falla. El `kepler_ods` de dev da **0 carriles vivos de 59** y está perfecto así:
   los carriles on-prem escriben a prod, nunca a dev.

3. **¿Hay un segundo testigo independiente, del mismo grano?** (ADR-059.) El ODS decía que Zamora
   tenía $12,368,582 de inventario; la réplica del POS —el ERP mismo— dijo **$12,368,582**, idéntico
   al peso, 3,241 SKUs. Eso convirtió "el dato llega atrasado" en "el dato llega perfecto y el ERP
   dice eso".

4. **¿Cómo se vería "sano"?** Si no podés describirlo, no podés afirmar que está enfermo. El
   "detector de 10 minutos" de §52 devuelve **17 de 240** en prod: no significa nada sin denominador
   ni umbral, porque la mayoría de esas 240 son tablas **legítimamente estáticas** (pólizas de meses
   cerrados de 2025, catálogos de 3 filas). Un número sin umbral registrado se lee como rojo o como
   verde según el ánimo del que mira.

5. **¿Qué va a hacer el lector con esto, y qué cuesta si me equivoco?** §52 ordenaba un "chequeo
   obligado antes de publicar cualquier número". El costo de que esté mal no es un número mal: es
   que **todo el sistema quede bajo sospecha**, y que la próxima persona empiece a trabajar
   desconfiando de datos que están bien.

### ⚠️ Separá el HALLAZGO de la CAUSA — se puede acertar uno y errar la otra

§52 tenía el número **bien** y la causa **mal**, y eso es más peligroso que equivocarse en los dos:
el número correcto le da credibilidad a la causa falsa.

* Cierto y **vigente hoy**: Zamora `05` vale $12.37M en el ODS, y el producto `17237` tiene
  **30,250.54** unidades contra 21–86 en las otras cinco sucursales — $1.6M de un error de captura
  real en Kepler.
* Falso: que el resto (~$8.8M) fuera "existencia de hace 12 días sin descontar ventas". El carril
  no estaba atrasado; el ERP dice exactamente esa cifra.

Un hallazgo correcto con causa falsa manda a todo el equipo a arreglar lo que no está roto, y deja
lo que sí está roto (la captura del `17237`) sin dueño.

### Lo que un `⛔ ABIERTO` debe traer, o no se escribe

* **Fecha y base/host** de la medición, textual.
* **Dueño** — quién lo levanta.
* **Cómo se re-mide**, con la consulta y contra qué se compara.
* **Qué lo cerraría** — la condición concreta.

Sin eso es un rojo permanente. Y un rojo permanente enseña a ignorar el archivo entero: es
exactamente el argumento que este repo ya escribió sobre `feed_catalog` y sobre los `cdc_wal_*` en
`CRON_JOBS`, aplicado a la documentación.

---

## 57. Dos silencios de Nx: un `exclude` que no excluye y un comentario `//` que se come el JSON

Los dos se descubrieron el 2026-09-18 en la Fase NX, y comparten familia: **la configuración
queda mal y nada avisa** — el resultado se ve idéntico al correcto.

### 57.1 `exclude` de un plugin toma PATRONES DE ARCHIVO, no nombres de proyecto

Al crear `database/project.json` (para tener el target `regression`), `@nx/eslint/plugin` le
infirió un `lint` automáticamente: **1089 problems / 468 errors** sobre 238 archivos que nunca
estuvieron lintados, de golpe dentro de `nx run-many -t lint` y de `npm run check`.

Para sacarlo se registró el `exclude` en `nx.json`… con el nombre del proyecto:

```jsonc
{ "plugin": "@nx/eslint/plugin", "exclude": ["database"] }   // ⛔ NO HACE NADA
```

**No tira error, no imprime warning, y el target se sigue infiriendo.** Sólo se nota si uno va a
comprobar con `nx show project database` — que es justo lo que no se hace cuando el cambio
"obviamente" funcionó. Lo correcto:

```jsonc
{ "plugin": "@nx/eslint/plugin", "exclude": ["database/**"] }  // ✅
```

Lo dice el schema, y conviene leerlo antes que la documentación:
`node_modules/nx/schemas/nx-schema.json` → `definitions.plugins` → `exclude`:
*"File patterns which are excluded by the plugin"*.

> ⚠️ Y el fondo del asunto: **crear un proyecto de Nx no es gratis.** Los plugins registrados le
> infieren targets a cualquier cosa que tenga un `project.json`. Antes de agregar uno, correr
> `nx show project <nombre>` y mirar qué apareció sin pedirlo.

### 57.2 Al quitar comentarios de un JSONC, primero las líneas `//` — después los bloques

Un parser casero de JSONC (hacen falta: `tsconfig.base.json` y `tsconfig.ts7.json` llevan
comentarios) que haga esto está roto:

```js
s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');   // ⛔ orden invertido
```

Un comentario de **línea** que contenga `/*` —por ejemplo al documentar el alias
`@megadulces/contracts/authz/*`— abre un comentario de **bloque** falso que se come el archivo
hasta el siguiente `*/`. El síntoma no menciona comentarios ni el alias:

```
SyntaxError: Unexpected non-whitespace character after JSON at position 18 (line 7 column 12)
```

…en una línea que no tiene nada que ver. El orden correcto:

```js
s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');   // ✅
```

El `^\s*` del regex de línea no es decorativo: sin él, un `https://…` dentro de un string se
confundiría con un comentario.

Es la misma familia que **§34** y **§54** (puntuación adentro de un comentario que termina el
comentario), esta vez en JSON en vez de CSS.

### 57.3 La regla de fondo, que ya cobró tres veces

**Si un target depende de algo fuera de su `projectRoot`, ese algo va en sus `inputs`.**

| Cuándo | Qué faltaba | Qué servía en silencio |
|---|---|---|
| `[NX.1]` | `database/migrations` en `build` de api | un bundle sin la migración nueva |
| `[NX.3]` | `vitest.shared.ts` en `sharedGlobals` | pruebas que no re-corrían al cambiar su config |
| `[NX.7]` | `tsconfig.ts7.json` en `typecheck` | un typecheck verde con el mapa de `paths` cambiado |

En los tres el modo de falla es **mudo**: no hay error, hay un resultado viejo presentado como
nuevo. La comprobación es una sola línea y hay que hacerla siempre: tocar el archivo de afuera y
exigir que el target **re-corra** (`0/1 hit`). Si sigue dando `1/1 hit`, el input falta.

---

## 58. Un secreto pasado *adentro* del `RUN` sale impreso en el log de build

Medido en producción el **2026-09-18**, en el primer deploy real con el token de Nx Cloud.

El Dockerfile decía esto, que parece inofensivo:

```dockerfile
ARG NX_CLOUD_ACCESS_TOKEN=
RUN NODE_OPTIONS="--max-old-space-size=4096" \
    NX_CLOUD_ACCESS_TOKEN="$NX_CLOUD_ACCESS_TOKEN" \
    npx nx build api --configuration=production
```

Y el log de build de Railway imprimió, textual:

```
[builder 8/8] RUN NODE_OPTIONS="--max-old-space-size=4096"
    NX_CLOUD_ACCESS_TOKEN="<el token COMPLETO, en claro>"     npx nx build api --configuration=production
```

**BuildKit hace eco de cada `RUN` con los `ARG` YA EXPANDIDOS.** No hay enmascarado: lo que esté
en el texto del comando se publica. Railway enmascara variables en los logs de *deploy*, no en los
de *build*.

### El arreglo: `ENV` en línea propia

```dockerfile
ARG NX_CLOUD_ACCESS_TOKEN=
ENV NX_CLOUD_ACCESS_TOKEN=${NX_CLOUD_ACCESS_TOKEN}
RUN NODE_OPTIONS="--max-old-space-size=4096" \
    npx nx build api --configuration=production
```

Las instrucciones `ENV` **no se imprimen como paso**, así que el valor no aparece. El proceso lo
recibe igual.

**Verificado con control negativo** (dos builds de una imagen mínima, `--progress=plain`):

| Variante | Qué imprime el log |
|---|---|
| Inline en el `RUN` | `RUN SECRETO="VALOR-SUPER-SECRETO-123" …` ⛔ |
| `ENV` en línea propia | *(nada)* ✅ |

Sin el control negativo no se puede afirmar que el fix sirve: "no lo vi en el log" también es lo
que pasa cuando el grep está mal escrito.

### Los dos matices que conviene saber

* **El `ENV` vive en el stage `builder`, que es descartable.** En un multi-stage el runner es otro
  `FROM`, así que el valor no viaja a la imagen publicada. Si algún día el build deja de ser
  multi-stage, esto vuelve a ser un problema — ahí sí queda en `docker history`.
* **Quien lee logs de build de Railway normalmente también puede leer las variables del servicio
  en el panel**, así que la exposición marginal *dentro* de Railway es chica. Deja de serlo en
  cuanto un log se pega en un chat, un ticket o una captura.

### Qué hacer si ya pasó

El log viejo no se reescribe: **rotar el token** en el proveedor y volver a cargarlo. Es barato y
es la única acción que realmente cierra la exposición.

Relacionado: el incidente de credenciales de DB en texto plano en los lanzadores (Fase VL) es la
misma familia — *un secreto que viaja como texto en algo que alguien más va a leer*.

---

## 59. Un diálogo sin botones: `pTemplate="footer"` dejó de proyectar en PrimeNG 22

**Medido en vivo el 2026-09-19.** En `/finanzas/caja-general`, los diálogos *"Registrar movimiento
de caja"* y *"Abrir corte de caja"* se abrían con **cero botones**: `.p-dialog-footer` no existía en
el DOM y el arreglo de botones del diálogo venía vacío. Sin Guardar y sin Cancelar, o sea que
**nadie podía registrar un movimiento ni abrir un corte desde esa pantalla**.

### La causa

```html
<!-- ❌ PrimeNG 22: no proyecta nada. El diálogo se abre sin pie. -->
<ng-template pTemplate="footer"> … </ng-template>

<!-- ✅ -->
<ng-template #footer> … </ng-template>
```

### Por qué no lo atrapó NADA

* **Cero errores en consola.** Angular acepta el `ng-template` como válido; simplemente nadie lo
  consume, así que el contenido se descarta en silencio.
* **`nx build` pasa en verde.** **`nx typecheck` también.** No es un error de tipos ni de sintaxis.
* **`check:templates` tampoco lo ve**, y con razón: ese candado busca puntuación que rompe el
  literal, no APIs de librería que cambiaron de nombre.
* La única forma de verlo es **abrir el diálogo**. Un smoke que llama al endpoint de guardado pasa
  perfecto, porque el backend está bien — lo que falta es el botón que lo llama.

### El alcance, medido antes de generalizar

No es que `pTemplate` haya muerto: **`pTemplate="header"` sobre `p-table` sigue funcionando** (las 3
apariciones que quedan en el repo renderizan bien, verificado). Es específico del **pie de
`p-dialog`**. Al momento del arreglo, **50 de las 53 pantallas con `p-dialog` ya usaban `#footer`**;
las 3 rezagadas vivían todas en el mismo archivo, que es justo cómo sobrevive un patrón viejo: nadie
volvió a abrir esa pantalla.

### La regla

> Al subir de major una librería de UI, **el build en verde no dice nada sobre lo que se renderiza.**
> Lo que cambió de forma se ve abriendo la pantalla, no compilando.

Y la de siempre en este repo: una pantalla no está entregada hasta que alguien la abrió. Es la misma
familia que el §34 (comentario que rompe el estilo y el build sólo avisa como *warning*) y que
`AU.32` (un candado que se ponía verde leyendo el código fuente en vez de ejercer la ruta).

Encontrado de casualidad construyendo la Lista de faltantes (Fase FLT), al chocar con el mismo
defecto en un diálogo nuevo.

---

## 60. La imagen de prod cargaba 618 MB de Angular que la api nunca requiere — y el `--chown` de un `COPY` costaba 1m 30s

**Medido el 2026-09-21**, sobre el build real de Railway del servicio `MegaDulces`
(5m 21s de punta a punta). El desglose por paso dejó el diagnóstico servido:

| paso | tiempo | % |
|---|---|---|
| `nx run-many -t build -p view,api --parallel=1` | 2m 02s | 38% |
| `COPY --from=prod-deps --chown=node:node node_modules` | **1m 30s** | 28% |
| `exporting to docker image format` | **1m 13s** | 23% |
| `image push` (633.4 MB) | 21s | 7% |

O sea: **compilar era el 38%; mover y empaquetar `node_modules` era el 58%.**

### Causa 1 — el manifiesto equivocado

El stage `prod-deps` instalaba `npm ci --omit=dev` desde el `package.json` de la
**raíz**, que declara 116 deps de producción porque en ese monorepo conviven la
api y tres apps de Angular. Pero la imagen sólo corre dos cosas: el bundle de la
api y `npx knex migrate:latest`.

`apps/api/webpack.config.js` ya emitía `generatePackageJson: true` desde siempre
— o sea que el build **ya estaba escribiendo** en `dist/apps/api/` el manifiesto
con las 64 deps que el grafo de imports realmente usa, más su `package-lock.json`
podado. Nadie lo usaba.

Instalar uno u otro, medido con `npm ci` de verdad adentro de Docker:

| árbol | tamaño | archivos |
|---|---|---|
| manifiesto de la raíz | 1,210 MB | 102,821 |
| manifiesto generado | 592 MB | 58,914 |
| | **−618 MB (−51%)** | **−43,907 (−43%)** |

Lo que sobraba: `@imgly` 184 MB, `@angular` 64 MB, `@zxing` 29 MB, PrimeNG +
temas + iconos 26 MB, chart.js, leaflet, gsap, dexie, capacitor, ngrx, zone.js.

### Causa 2 — `--chown` en un `COPY` entre stages

Con `--chown`, BuildKit **no puede reusar los inodos del snapshot origen**: crea
uno nuevo por archivo. Sobre decenas de miles de archivos chicos eso es el 1m 30s.
El `chown -R` equivalente hecho en el stage `prod-deps` queda dentro de una capa
**cacheada** y el `COPY` del runner preserva el owner gratis.

### El antes/después, build local completo, misma máquina

| | viejo | nuevo |
|---|---|---|
| `COPY node_modules` → runner | 88.6s | **26.9s** (−70%) |
| `exporting to docker image format` | 115.3s | **85.3s** (−26%) |
| imagen | 3.97 GB | **3.11 GB** (−860 MB) |

⚠️ Las dos causas se arreglaron en el mismo commit, así que **la atribución
entre "menos archivos" y "sin `--chown`" no quedó aislada**. Lo que sí quedó
medido es el efecto combinado.

### ⛔ El modo de falla que esto abre, y su candado

`generatePackageJson` deriva la lista de los `externals` que **webpack ve** en el
grafo. Un `require(unaVariable)` no está en el grafo → no entra al manifiesto →
no se instala → `MODULE_NOT_FOUND` recién en el arranque de prod. Un build verde
no lo detecta.

Por eso el stage `runner` corre `scripts/check-bundle-externals.js`: saca del
bundle emitido los `require("...")` **literales** —árbitro independiente del
manifiesto— y exige que cada uno resuelva contra el árbol podado. Si el recorte
se pasa de listo, **rompe el build**, no el boot. Prueba negativa hecha: contra
un `node_modules` vacío sale 1 nombrando los 59.

Ese candado cubre el error de *poda*, no el de *análisis estático*. Para el
segundo el testigo es arrancar el contenedor: se hizo, y los ~200 módulos de Nest
inicializan con **0 `MODULE_NOT_FOUND`**; `npx knex` resuelve y `migrate.sh` llega
hasta el intento de conexión.

### Lo que hay que saber al tocarlo

- `prod-deps` ahora **depende de `builder`** (le copia el manifiesto). Sigue
  cacheándose por contenido, y el manifiesto de la api sólo cambia cuando cambia
  su grafo de dependencias — bastante más raro que "cambió código". Pero cuando
  cambia, paga el `npm ci` (~50s en caliente) en vez de los 5 ms de hoy.
- Regla general: **`--chown` en un `COPY` de muchos archivos chicos entre stages
  se paga en wall-clock cada build.** Poné el owner correcto en el stage origen.

### ⚠️ El resultado en prod, y por qué la proyección no vale

Deploy del **2026-09-21 16:10** contra el de las 09:03:

| paso | antes | después | Δ |
|---|---|---|---|
| `COPY node_modules` → runner | 1m 30s | **52s** | −38s |
| `prod-deps` `npm ci` | 0 ms (cached) | 11s | +11s (previsto) |
| candado de externals | — | 1s | +1s |
| `exporting to docker image format` | 1m 13s | **1m 38s** | **+25s** |
| `image push` | 633.4 MB | **428.7 MB** | −32% |

**Neto sobre lo tocado: ≈ empate en wall-clock**, con la imagen 32% más liviana. La proyección
previa (−85s) era una regla de tres sobre razones medidas en OTRA máquina; **no se cumplió**, y
la lección es que *una razón medida en local no se traslada a un builder que no controlás*.

Los **+25s de `exporting` quedan SIN ATRIBUIR**: el `RUN` del candado quedó después del `COPY`
masivo en el stage final (esa capa hace diffear ~60k archivos, y el costo cae en `exporting`, no
en el renglón del `RUN`, que reportó 1s), pero el otro candidato es la caché de capas del builder
de Railway. **La medición local no arbitra**: ahí `exporting` bajó, pero el build viejo escribió
todas las capas y el nuevo reusó `deps`/`builder`. El candado se movió a `prod-deps` —cuyas capas
nunca se exportan— porque ahí es gratis, **no** porque esté probado que era la causa.

⭐ La pregunta que quedó abierta y vale más que esos 25s: con el esquema viejo, `prod-deps` estaba
cacheado (5 ms) y aun así el `COPY` de su `node_modules` tardaba 1m 30s. **Una capa cuyo origen
está cacheado no debería re-materializarse.** Si el próximo deploy sin cambios en el manifiesto la
sigue pagando, el problema no es el árbol sino la caché de capas del builder.

### ⭐ El tercer dato, y la conclusión: `exporting` no escala con el tamaño

Rehaciendo el build local **en frío** con el candado ya movido a `prod-deps`:

| build local | imagen | `exporting` |
|---|---|---|
| viejo, **en frío** | 3.97 GB | 115.3s |
| nuevo, candado en `runner`, **en caliente** | 3.11 GB | 85.3s |
| nuevo, candado en `prod-deps`, **en frío** | 3.11 GB | **116.3s** |

**En frío contra frío, quitar 860 MB movió el export 1 segundo.** `exporting` escala con cuántas
capas son NUEVAS, no con los bytes de la imagen — y el `RUN` extra en el stage final tampoco lo
explica (el build que lo tenía fue el más rápido, por estar tibio).

O sea que **las dos hipótesis de tamaño que parecían obvias son falsas**, y el candidato que queda
para los +25s de prod es el estado de la caché de capas del builder de Railway, que no se observa
desde acá. Lo atribuible y real es el `COPY` (−38s) y el push (−32%).

> Lección transversal: **un paso caro no siempre se abarata reduciendo lo que procesa.** Antes de
> optimizar por tamaño, medí si el costo es por bytes o por *cantidad de unidades nuevas*. Acá dos
> razonamientos plausibles —"menos MB → export más rápido" y "un `RUN` de más → export más
> lento"— cayeron con una sola corrida en frío.

---

## 61. `windowsHide` no es cosmético: 4 de 6 lectores del `.mdb` abrían consola en el escritorio

**Síntoma reportado (2026-09-21):** *"se está abriendo un task scheduler en mi PC"* — una consola
negra apareciendo cada pocos minutos en `.249`.

**No era una tarea de más.** Las tres tareas frecuentes (`\Kepler\FeedGuardian` PT5M,
`\WincajaLive` PT10M, `\WincajaSyncActual`) ya lanzan por `wscript.exe` con un `*-hidden.vbs` que
usa `sh.Run …, 0, True` — ventana oculta. El agujero estaba **un nivel más abajo**.

`child_process.spawnSync` en Windows tiene **`windowsHide: false` por defecto**. Los extractores
de Wincaja lanzan PowerShell **32-bit** (obligatorio para Jet/Access) una vez por lectura, y sin
esa opción cada lectura abre su propia consola. `run-wincaja-live.ps1` hace **3 lecturas por
pasada** (existencia + ventas + movimientos) **cada 10 minutos**.

⛔ **Lo que hace a esto una lección y no un bug:** `lib/access-adapter.js` ya tenía el arreglo,
con este comentario textual —

> `windowsHide: true, // NO abrir ventana de consola por cada lectura (bajo PM2/interactivo salían visibles)`

— o sea que **el problema ya se había encontrado y resuelto en un archivo, y los otros cuatro
nunca se actualizaron**. Auditados los 6 `spawnSync(PS32, …)` del repo: 2 ocultaban, **4 no**
(`wincaja-live-extract.js`, `wincaja-sales-extract.js`, `wincaja-stock-extract.js`,
`import-wincaja.js`).

**Regla:** al arreglar algo en un lector/lanzador, **auditar los hermanos en el mismo commit**. Un
arreglo que vive en un solo archivo es una nota al pie, no un arreglo. Es la misma familia que
`ADR-056`: *el primitivo que no se generaliza vuelve a costar.*

⛔ **Y lo que NO se hizo, a propósito:** borrar la tarea. `WincajaLive` es uno de los 3 carriles
que la Fase VL dejó en `.249` porque Jet 32-bit no corre en el servidor Linux, y `FeedGuardian`
es el guardián de los feeds. La ventana molesta se apaga en el `spawn`; apagar la tarea apaga
ingesta de producción y nadie se entera hasta que falta el dato.

---

## 62. `CI=true` × Nx Cloud: ~45–80 s de peaje POR CORRIDA, aunque no haya nada que compilar

**Medido el 2026-09-21.** El paso `nx run-many` del build de prod tardaba **2m 54s** mientras el
propio Nx reportaba `Run duration: 1m 41s` → **73 s que no compilan nada**. Reproducido en local:
una corrida con **los 3 targets en caché** (`Run duration: 669 ms`) tardaba **86 s de reloj**.

### El 2×2 que lo atribuye

Sobre un target trivial **ya cacheado** (cero compilación, cero bytes que subir), 3–6 corridas
por celda, alternadas para descartar el orden:

| | `CI` sin setear | `CI=true` |
|---|---|---|
| daemon **ON** | 4.7–7.9 s | **75.7–88.6 s** |
| daemon **OFF** | 5.5–6.2 s | **50.1–55.7 s** |
| **sin Nx Cloud** | 4.8–8.0 s | 4.8–8.0 s |

**El peaje existe SÓLO en la intersección `CI=true` × Nx Cloud.** Ni el uno ni el otro por
separado. Los conjuntos no se tocan: el peor caso sin la intersección (8.0 s) está muy por debajo
del mejor caso con ella (36 s en la tanda más ruidosa, 50 s en la limpia).

### Dos hipótesis propias, refutadas por la medición

1. **`git: not found`** — el log del build lo imprime 5 veces (la imagen `node:20-bookworm-slim`
   no trae git) y parecía obvio que Nx caía a un camino lento. **Falso:** construir el grafo tarda
   5.6–6.0 s con git en el PATH y 5.8–6.0 s sin él.
2. **El daemon apagado** — también falso, y al revés de lo esperado: con `CI=true` el daemon
   encendido es **peor** (75–88 s contra 50–55 s).

### El arreglo, y por qué es seguro

`CI=true` estaba en TRES stages de cada Dockerfile. Sólo se quita del stage **`builder`**, que es
el único donde corre `nx`; se queda en `deps` y `prod-deps`, donde npm sí lo necesita para no ser
interactivo. Verificado con grep: **nada de nuestro código lee `process.env.CI`** — sus únicos
consumidores son npm, la CLI de Angular y Nx.

Prueba de que compila igual, con el env exacto del stage nuevo (`NX_DAEMON=false`, sin `CI`) y
`--skip-nx-cache` para forzar compilación real:

```
rc=0 · Successfully ran target build for 2 projects · artefactos generados
wall 69 s vs Run duration 1m 4s → gap de 5 s  (antes: 83 s)
```

### Lo que hay que saber

- ⚠️ **El MECANISMO es hipótesis**, el efecto está medido. La sospecha razonable es que en modo CI
  el runner de Nx Cloud espera la confirmación del run antes de salir, en vez de reportar
  best-effort. No se verificó y no hace falta para decidir.
- ⚠️ **Confirmación independiente:** el gap de prod (73 s, Railway, otra red, otra máquina) cuadra
  con estos ~63 s de peaje + ~6 s de grafo + ~1.3 s de `npx`.
- ⚠️ `npx nx` cuesta **1,342 ms** contra **90 ms** de `node node_modules/nx/bin/nx.js`. Chico pero
  gratis, por si alguna vez se persiguen los últimos segundos.
- ⭐ **Regla general:** cuando un paso de build tarda más que la suma de lo que declara hacer, el
  hueco se mide, no se atribuye. Acá el hueco era **la mitad del build**, y las dos causas que
  parecían evidentes eran las dos falsas.

## 63. Arreglar que un control SE VEA no es arreglar que FUNCIONE — y un `computed()` sobre campo plano queda congelado

**Medido el 2026-09-22, auditando `/finanzas/caja-general`.** Cuatro días antes, el §59 de este
mismo documento había arreglado los tres `p-dialog` que abrían sin botones (`pTemplate="footer"` →
`#footer`). El botón **Guardar** volvió a pintarse. Y seguía sin servir:

```ts
// ⛔ como estaba
f: { … } = this.formVacio();                                  // campo PLANO
bloqueos = computed<MotivoBloqueo[]>(() => motivosDeBloqueo(this.f));
// plantilla
[disabled]="bloqueos().length > 0 || guardando()"
```

Un `computed()` de Angular sólo se invalida cuando se lo avisa un **productor reactivo**. Este no
lee ninguna señal —`motivosDeBloqueo` es puro y su archivo ni siquiera importa `@angular/core`—,
así que **se evalúa una vez, al abrir el diálogo con el formulario vacío, y cachea para siempre**.
Ejecutado contra el runtime real de Angular:

```
1) primera lectura (form vacío): ["falta_concepto","glosa_corta","monto_invalido"]
2) motivos REALES tras llenarlo: []
3) lo que el computed publica:   ["falta_concepto","glosa_corta","monto_invalido"]
   Guardar [disabled] -> true      ← de por vida
```

La persona llenaba todo bien, veía la lista roja de motivos que ya no aplicaban, y no podía
guardar. Doble candado: el `[disabled]` y un `if (this.bloqueos().length) return;` dentro de
`guardar()`, los dos leyendo el mismo valor fósil.

**Por qué nadie lo vio.** Es mudo por construcción, y la app corre `provideZonelessChangeDetection()`:
sin error, sin warning, `nx build` verde, `nx typecheck` verde, `check:templates` verde. La única
forma de verlo era abrir el diálogo y teclear.

**Lo que hace este caso distinto: la lección ya estaba escrita y no alcanzó.** El 2026-09-14 el
mismo defecto se encontró en `almacen-analisis-bi.component.ts` y se dejó
`almacen-analisis-bi.reactividad.spec.ts`, que prueba la regla en aislamiento. Ocho días después
reapareció en otra pantalla. **Un spec que prueba el principio no revisa el código que se escribe
después: eso lo hace un barrido.** De ahí `scripts/check-signal-reactivity.js` (en `npm run check`),
que marca todo `this.campo` leído dentro de un `computed(...)` cuando el campo no es señal **y**
cambia en algún lado. Barrido inicial: **24 casos en 8 pantallas más**, enumerados uno por uno en
el propio script — 3 congelados de verdad (el indicador de "hay filtros puestos" nunca se enciende,
así que el botón de limpiar filtros no aparece), 3 parciales (se recalculan por otra señal del
cuerpo, no por el campo) y 1 correcto a propósito (señal de versión deliberada).

**Reglas:**
- Si un `computed` va a depender de algo, ese algo es una **señal**. Se lee **primero e
  incondicional**: un `&&` que corte antes lo deja sin dependencias (ya mordió en Existencia Crítica).
- `signal.update(v => ({...v, campo}))`, nunca mutar `f().campo`: el signal notifica por identidad.
- **Un control visible no es un control que funciona.** Al arreglar un defecto de render, probar la
  acción de punta a punta — si no, se cambia "no hay botón" por "el botón no hace nada".
- Una pantalla sin una sola prueba no tiene forma de contradecir al build. `/finanzas/caja-general`
  tenía spec de su lógica pura y **cero** de la pantalla; ahí vivían los dos defectos.

---

## 64. Un latido atado al SINK: mudar cómo se embarcan las filas apagó la vigilancia, y el tablero quedó verde

**Medido el 2026-09-23 en `md`.** `ods-live-hot` y `ods-live-mirror` llevaban **3 horas
reiniciándose cada 5 minutos** (39 reinicios en el día) y la causa no era el contenedor ni la
carga: era una condición en `replicate-ods-live.js`.

```js
const late = (APPLY || WATCH_SEC) && sink.sinkMode() === 'http';   // ⛔
```

`[OBS.1]` (`3375d0d7`, 02-sep) la escribió cuando esos carriles shipeaban por **http**, así que
atarla al sink era, ese día, equivalente a "siempre". **`[VL.11]` los pasó a escribir directo a
`pg-prod` (`FEEDS_SINK=pg`) y con eso apagó el latido que OBS.1 acababa de instalar** — sin tocar
ese archivo y sin que nada avisara.

La cadena completa, verificada de punta a punta:

```
sink=pg → late=false → no se escribe analytics.cron_runs
        → el renglón queda con 22.9 h de antigüedad … y con su `status='ok'` VIEJO
        → health-lane.sh lo lee vencido → unhealthy → autoheal reinicia → otra vez
```

**Las dos lecciones, que son distintas:**

1. **Un latido no puede depender de CÓMO viaja el dato que vigila.** `latir()` abre su propio
   cliente contra `ODS_HB_URL` y no toca el sink; la condición nunca tuvo justificación técnica,
   la tuvo la coincidencia de que ese día las dos cosas iban juntas. Es primo hermano de §18 (*el
   latido no viaja por el canal que vigila*): acá no viajaba por él, pero **dependía** de él.
2. ⛔ **Un renglón de latido que deja de escribirse conserva su último `status`.** No se pone en
   rojo: se queda en `ok` envejeciendo. Por eso el tablero no gritó mientras el carril se moría —
   el mismo falso verde que la Fase OBS existe para eliminar, reintroducido por la mudanza a
   on-prem. **Al barrer `cron_runs`, ordená por antigüedad, nunca por `status`** (ya está dicho en
   `ops/README.md` §5 y volvió a cobrar).

⚠️ **Y `RestartCount` miente acá**: `docker inspect` mostraba `0 reinicios` mientras `autoheal`
lo reiniciaba cada 5 minutos, porque ese contador es de la *política* de reinicio, no de los
`docker restart` que manda alguien de afuera. El que dice la verdad es el log de `ods-autoheal`.

---

## 65. `ALTER SYSTEM` no hace nada, en silencio, sobre un parámetro que el compose pasa por `-c`

**Medido el 2026-09-23 en `pg-prod`.** La precedencia de configuración de Postgres en esta
máquina es: **línea de comandos > `postgresql.auto.conf` > `postgresql.conf`**. Y el modo de
falla es el peor posible, porque **todo responde que sí**:

```
ALTER SYSTEM SET work_mem = '64MB';   →  ALTER SYSTEM      (aceptado)
SELECT pg_reload_conf();              →  t                 (recargado)
SELECT setting, source FROM pg_settings WHERE name='work_mem';
                                      →  65536 | command line   ⛔ NO SE MOVIÓ
```

Los ~15 parámetros del bloque `command:` de `pg-prod` en
[`ops/prod/docker-compose.yml`](../ops/prod/docker-compose.yml) (`shared_buffers`,
`effective_cache_size`, `work_mem`, `maintenance_work_mem`, `max_connections`…) **sólo se cambian
ahí**. Quien intente afinarlos con `ALTER SYSTEM` va a ver tres confirmaciones y cero efecto.

Para lo que **no** está en el compose (por ejemplo `log_min_duration_statement`), `ALTER SYSTEM` +
`pg_reload_conf()` sí funciona y evita reiniciar producción — que es como se aplicó `[DB-MEM.18]`.

⚠️ **Verificá una recarga en una sesión NUEVA.** `pg_reload_conf()` manda la señal, pero el backend
que la disparó sigue contestando el valor viejo hasta el próximo límite de comando. Leer
`pg_settings` en el mismo `psql -c` encadenado hace creer que el cambio no se aplicó — pasó acá, y
casi manda a buscar un problema que no existía.

---

## 66. El shadow del ODS es estado POR RÉPLICA, no por destino — y al mudar prod dio por enviado lo que nunca llegó

`ods.shadow` es `(table_name, pk_text, h)`. **No tiene una sola columna que diga a qué destino se
shipeó la fila.** Mientras hubo un destino eso fue invisible. Cuando prod se mudó de Railway a
`pg-prod` (2026-09-22/23) el shadow siguió contestando *"esa fila ya la mandé"* — y era **cierto**:
la había mandado al destino viejo. El carril quedó convencido de no tener nada pendiente contra un
destino que nunca vio esas filas, y el shadow no admite reintento: una fila sólo se corrige si el
dato vuelve a cambiar por sí solo.

**Medido el 2026-09-23/24, filas atascadas reparadas con `--full --apply`:**

| tabla | filas | qué es |
|---|---|---|
| `kdii` | 460 precio + 39 factor | la escalera de precio que lee el verificador del mostrador |
| `kdud` | 168 (41/41/40/46 en ramas 05-08) | maestro de clientes: crédito, límite, zona |
| `kdpv_prov_prod` | 145 (15–17 × 9 ramas) | el testigo de costo de ADR-057/059 |

En `kdii`: **329 de 460 publicaban MÁS BARATO** que lo que la sucursal cobra, una en **$0.00**
(`10215 CACAHUATE PASTEL`, real $54.33, en 4 ramas). La prueba de que no era rezago: el propio
carril en seco reportaba **0 candidatas en las 9 ramas** mientras las filas diferían.

⭐ **`kdil` y `kdik` no estaban atascadas, y ésa es la respuesta.** Son las dos únicas de
`ODS_HASH_RESYNC_TABLES`, la red que cada hora ignora el shadow una pasada. La red ya existía,
funciona, y estaba puesta en **2 de las 17** tablas del carril hash.

⛔ **Y la exclusión de `kdii` no fue un olvido.** El comentario del archivo la justifica textual:
*"para NO pagar egress de re-shipear catálogos grandes (kdii 37MB)"*. Era correcto cuando el
destino era Railway y cada re-ship cruzaba internet. **Desde `[VL.11]` el destino vive en la misma
máquina que las réplicas: ese egress es loopback.** La regla sobrevivió a su motivo.
*Cada vez que cambie dónde corre algo, hay que volver a preguntarse qué reglas se escribieron para
el lugar viejo.*

### Cómo medir esto sin inventar daño — tres falsos positivos que ya cobraron

Comparar réplica contra ODS **no es restar agregados**: los dos daños se restan entre sí (prod tiene
filas **de más** por los DELETE que el CDC no propaga y filas **viejas** por esto). Hay que cruzar
por PK. Y el cruce miente de tres formas, las tres vividas en una sola sesión:

1. **Filas en vuelo.** La réplica y prod se leen en instantes distintos y el carril escribe cada
   15 s. Se cruza **dos veces** y sólo cuenta lo que sobrevive a las dos.
2. **Escala numérica.** `jsonb <> jsonb` compara numéricamente; `hashtext(jsonb::text)` compara
   TEXTO: `54.33` y `54.3300` salen distintos sin serlo. Medido: `kdii`/rama 04 dio **129
   "atascadas"** que una comparación jsonb desmintió en cero. Se normaliza con `trim_scale()`.
3. ⭐ **Tipo de columna.** `kdpv_descuxq` reportó **~7,000–12,000 filas distintas por rama, o sea
   toda la tabla** — y ninguna había cambiado: la réplica guarda `timestamp` y el ODS `timestamptz`,
   así que una fecha de 1800 se convierte con el **LMT de México (−06:36:36)** y `1800-01-01
   00:00:00` se publica como `1800-01-01T06:36:36`. Cien por ciento de una tabla "distinta" casi
   nunca es daño: es el esquema.

**Protocolo:** el cruce por PK sólo produce *candidatas*; antes de llamarlo daño hay que abrir la
fila con `jsonb_each` y ver **qué columna** cambia. Eso es lo que evitó re-shipear 64,000 filas
para nada. Y el control de que el detector sirve: sus números tienen que coincidir con lo que el
carril escribe. En `kdud` coincidieron exacto (0/0/0/0/0 y 41/41/40/46).

### El arreglo

`[NORM.3b]` (commit `a36fa861`): `kdii` entra a `ODS_HASH_RESYNC_TABLES`, y sobre todo
**`ods.sink_ident`** guarda la identidad del destino (host:puerto/base, jamás la credencial) al lado
del shadow; si cambia, el carril hash hace una pasada ignorando el shadow. Sin eso, el próximo
cambio de destino repite este incidente idéntico. Prueba negativa en
`database/tests/test-ods-dest-fingerprint.js`.

### Lo que sigue abierto, declarado

- **`kdpv_descuxq` rama 01: 511 filas que la réplica tiene y prod no.** Real, no artefacto.
- **`kdpv_bitacora_precios` (8.3 M filas): sin medir.**
- `kdik`: 5/6/1 filas en tres ramas, números chicos, no confirmado como atascado.
- Los **fantasmas** (el DELETE que el CDC no propaga) siguen intactos: 392 en `kdii`, 12–14 en
  `kdpv_prov_prod`, 3–5 en `kdud`. Es deuda aparte, con nombre.
- El corrimiento `timestamp` → `timestamptz` del ODS: las fechas de esas columnas se publican
  desplazadas. No se tocó.

---

## 67. Postgres NO acepta parámetros ligados en `SET` — y el doble del test no lo ve

**El incidente (2026-09-23, prod):** `[ID.37]` unificó las dos puertas de login en un núcleo
compartido. Al mudar el código se "mejoró" esta línea, que venía con interpolación:

```ts
await trx.raw(`SET LOCAL app.tenant_id = '${tenant.id}'`);   // antes
await trx.raw('SET LOCAL app.tenant_id = ?', [tenant.id]);   // "mejorado" → 42601
```

Parece más seguro y es **inválido**: `SET` es un comando de utilidad, no acepta parámetros
ligados. Knex convierte el `?` en `$1` y el servidor responde
`42601 syntax error at or near "$1"`. Resultado: **el login devolvía 500 a todo el mundo.**
Lo arregló `[VL.16]` volviendo a la forma que el repo **ya usaba en 13 lugares**:

```ts
await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant.id]);   // ✅
```

`set_config(clave, valor, true)` tiene la misma semántica (`true` = LOCAL, se revierte al cerrar
la transacción) y **sí** acepta el parámetro. Vale para cualquier GUC: `lock_timeout`,
`statement_timeout`, `search_path`. Con valor **constante** (`SET LOCAL lock_timeout = '3s'`) el
`SET` directo está bien — el problema es sólo el parámetro.

### ⚠️ Por qué ningún test lo atrapó

El núcleo de login tiene **13 pruebas con dobles de Knex**, y pasaron todas: un doble no ejecuta
SQL, así que **no puede rechazar SQL inválido**. Un smoke HTTP contra Postgres real sí lo habría
visto en el primer login — y existía uno escrito (`http-session-revocation-test.js`), pero quedó
**declarado NO MEDIDO** por no haber API viva en esa sesión. El hueco declarado era exactamente
donde estaba el defecto.

**La regla:** un cambio en la forma de una consulta —no en su lógica— **no lo cubre un test con
dobles**. Si se toca SQL, hay que ejercerlo contra Postgres antes de decir que está verificado
(ADR-044, y acá el precio fue el login entero).

---

## 68. `nx build` verde no dice NADA sobre si la app arranca — el grafo de inyección se resuelve al levantar el proceso

**Medido el 2026-09-24, con producción caída de por medio.** El commit `4cebb6aa` (PR #151) dejó
`FinanceExpedienteGastoModule` sin importar `CloudinaryModule`, que es quien exporta
`ObjectStorageService`. Nest aborta el proceso entero:

```
UnknownDependenciesException: Nest can't resolve dependencies of the ExpedienteGastoService
(TenantKnexService, TenantContextService, ?, ExpenseProofsService).
ObjectStorageService at index [2] is not available in FinanceExpedienteGastoModule
```

### ⭐ Lo que hace a este caso distinto de un bug cualquiera

**Todo estaba verde.** `nx build api`, `nx typecheck`, `nx lint` y las **159 pruebas de
`libs/finance`** pasaron. El tipo de `ObjectStorageService` está perfectamente escrito e
importado; lo que está mal es el **grafo de módulos**, y eso Nest lo arma **en arranque**.

O sea: es una clase de defecto que **ninguna herramienta estática ve** y que **ningún test
unitario ve** (los tests instancian el servicio a mano, con dobles — nunca piden el módulo real).
El primer proceso que lo levanta es el que se entera. Ese día, el primero fue producción.

### Por qué llegó hasta ahí

- La suite de `libs/finance` construye `ExpedienteGastoService` directamente, no por el módulo.
- El CI de GitHub está **apagado** desde el 2026-08-25 y `main` **no exige ningún check**.
- El despliegue automático fue lo único que lo detectó… desplegándolo.

### La regla

**Antes de pushear, correr `npm run check`**, que desde `[VL.19]` incluye la compuerta `boot`
(`scripts/check-boot.js`): levanta `dist/apps/api/main.js`, espera a que escuche y clasifica el
resultado. **Cuesta ~4 s** con el compilado fresco.

Tres detalles que costaron una iteración cada uno y que conviene conocer antes de tocarla:

1. ⛔ **La compuerta le pasa un `JWT_SECRET` descartable.** Su primera corrida real salió roja por
   el freno `[AUTHZ-HARD]`, que aborta si el secreto es el default público del repo. El freno está
   bien — pero lo dispara el `.env` local de cada quien, no un defecto que se arregle en un commit.
   **Una compuerta que se pone roja por algo que el código no controla enseña a ignorarla.**
2. ⚠️ **Un `dist` rancio mide el código viejo y sale verde.** Por eso compara la fecha del
   compilado contra el `.ts` más nuevo y reconstruye si hace falta.
3. ⚠️ **Sin base de desarrollo alcanzable el arranque se cuelga por una razón ajena al código** →
   reporta `NO MEDIDO` y sale con 0, nunca verde (ADR-056).

### La prueba negativa, que acá es la mitad del valor

`node scripts/check-boot.js --probar-negativo` levanta un **Nest real** con el mismo defecto
(un servicio que inyecta un proveedor que su módulo no tiene) y exige el rojo, más el clasificador
contra el texto literal del incidente. Y se verificó además **contra el módulo real**: quitándole
el import, la compuerta lo caza en **3.5 s** con el mensaje exacto y sale con 1.

⚠️ **Lo que sigue abierto:** con el CI apagado, la compuerta **sólo corre si alguien la escribe**.
Existe, pero nada la obliga. Runbook completo en
[`ops/prod/RUNBOOK-despliegue.md`](../ops/prod/RUNBOOK-despliegue.md).

---

## 69. Dos `SAVEPOINT` concurrentes sobre la misma transacción: `Promise.all` deja la medición ciega y filtra un `statement_timeout`

**Vivido el 2026-09-25 en `[GX.19]`** (atrapado antes de mergear, no en producción — pero el código
ya estaba escrito y compilaba).

Los medidores de procedencia (`tableAt`, `stepAt` en `libs/platform-core/.../provenance/freshness.ts`)
se protegen con un `SAVEPOINT` para que un fallo suyo no aborte la transacción **del reporte** que
vienen a describir. Está bien pensado… hasta que dos corren a la vez:

```ts
// ⛔ MAL
const [paso, tabla] = await Promise.all([
  stepAt(trx, 'feed_nightly/import-expenses-polizas.js', tenantId),
  tableAt(trx, 'analytics.expense_entries', 'computed_at'),
]);
```

Knex serializa las consultas de una transacción sobre su única conexión, pero **no ordena dos
cadenas `async` independientes**. La intercalación posible es:

```
SAVEPOINT vp_step · SAVEPOINT vp_freshness · … · RELEASE vp_step · RELEASE vp_freshness
                                                       ↑ destruye vp_freshness     ↑ 3B001
```

En Postgres, liberar un savepoint **destruye los que se abrieron después**. El segundo `RELEASE`
falla, lo atrapa el `catch` del medidor, y éste devuelve `null` → la frescura se declara
**«sin medir»**. Es el peor resultado posible: no es que el dato esté viejo, es que **el defecto es
nuestro y se disfraza de dato no medible** — exactamente la mentira que la Fase VP existe para
cerrar, cometida por el código que la implementa.

Y hay un segundo daño, más silencioso: `tableAt` hace `SET LOCAL statement_timeout = '2s'` mientras
mide. Con otra consulta intercalada en esa misma transacción, **ese tope le cae encima** — la
consulta de procedencia tumbando la consulta real por timeout.

**Regla:** dentro de una misma transacción, todo lo que abra `SAVEPOINT` o toque `SET LOCAL` corre
**en fila**, nunca en `Promise.all`. El paralelismo ahí no compra nada (van por índice, y `tableAt`
cachea 60 s) y cuesta una medición falsa.

⚠️ El síntoma es traicionero porque **no rompe nada visible**: la píldora dice «sin medir» de vez en
cuando, que es justo lo que uno esperaría de un medidor honesto. Nadie va a buscar un bug ahí.

**Dónde mirar si aparece:** cualquier `Promise.all` que incluya `tableAt`, `stepAt`, o un
`trx.raw('SAVEPOINT …')` propio.

---

## 70. Una interfaz declarada a mano NO puede atrapar un desajuste de wire — y el spec tampoco, porque su fixture se escribió contra la misma interfaz vieja

**Vivido el 2026-09-25 en `[IG.1]`** (atrapado antes de desplegar, por una relectura del diff, no
por una compuerta).

Al generalizar `expense-coverage.ts` → `period-coverage.ts` para que sirviera a ingresos, el campo
`sucursal` pasó a `grupo` y la respuesta del servidor pasó a emitir `grupos` / `grupos_todos` /
`grupos_parciales`. El frontend de `/finanzas/egresos` seguía **declarando a mano**:

```ts
export interface ExpenseCoverage {
  sucursales: string[];
  sucursales_todos: string[];     // ← el servidor ya no manda esto
  …
}
```

**Las tres compuertas siguieron en verde**, y cada una por su propio motivo:

| compuerta | por qué no lo vio |
|---|---|
| `nx build view` (AOT, `strictTemplates`) | el template usa `cov.sucursales_todos.length` y **según la interfaz ese campo existe**. TypeScript valida contra lo DECLARADO, no contra lo que llega por HTTP. |
| `nx build api` | del lado del servidor todo era coherente: el que cambió el nombre fue él. |
| el spec del componente | su fixture estaba escrito **contra la misma interfaz vieja**, así que montaba con `sucursales_todos` y pasaba. Un doble confirma lo que uno cree, no lo que el otro lado manda. |

En producción `cov.sucursales_todos` habría sido `undefined` y `.length` **revienta el render entero
del componente**, no sólo la banda.

**La regla:** la forma del wire vive en `libs/contracts` y los dos lados la IMPORTAN. No es
preferencia de estilo — es la única forma de que renombrar un campo sea un **error de compilación**
en vez de un `undefined` en el navegador. Con el tipo compartido, la prueba negativa se pone roja:
volver a poner `sucursales_todos` en el fixture tira **5 tests**.

⚠️ **El olor a buscar:** cualquier `export interface` en un `*.service.ts` de `apps/view` que
describa una respuesta HTTP. Si existe, hay dos definiciones de la misma cosa y nada obliga a que
coincidan. Es exactamente cómo el tipo `Freshness` terminó copiado a mano a los tres días de nacer
(el caso que fundó `provenance.contract.ts`).

⚠️ **Y el corolario incómodo:** un spec verde sobre un fixture propio **no prueba que el contrato se
respete**. Prueba que el componente es coherente consigo mismo. Lo mismo que ya está escrito en §67
para el SQL: *un doble nunca valida el otro lado*.

---

## 71. `knex.raw()` se come los `?` de una REGEX y los convierte en `$1`, `$2` — aunque no le pases bindings

**Vivido el 2026-09-25 en `[IG.0.1]`, y llegó a producción.**

`knex.raw(sql)` parsea `?` como placeholder posicional **siempre**, sin importar que no haya array
de bindings. En una regex de Postgres el `?` es un cuantificador, así que una migración que crea una
función con regex instala esto:

```sql
-- lo que se escribió            -- lo que knex instaló en prod
up ~ '(R\.?D\.?|RUTA)\D*\d+'     up ~ '(R\.$1D\.$2|RUTA)\D*\d+'
```

**Y no falla.** La función se crea, la consulta corre, el total sigue cuadrando al centavo. Lo único
que miente es la clasificación:

| canal | instalado (roto) | correcto |
|---|---:|---:|
| mostrador | $6,324,400.46 | $33,807,924.40 |
| otro (residuo) | $39,300,333.58 | $5,021,917.61 |
| reparto vecinal | *desaparece* | $1,461,182.10 |

⚠️ **Lo que hizo que se escapara de la revisión:** la función se verificó creándola en `pg_temp`
**con `psql`**, y ahí los cinco canales cuadraban exactos. **`psql` no toca los `?`; `knex` sí.** Se
probó con un ejecutor distinto del que despliega, y el bug vive justo en esa diferencia. Es el
espejo de §67 (`SET` no acepta parámetros ligados) y de la Fase CV.7 (allá los `$1` nativos no
servían porque knex sólo entiende `?`).

**La regla:** en un SQL que viaja por `knex.raw`, **no escribas ni un `?`**. No lo escapes como
`\?` —funciona, pero deja una trampa que el siguiente que edite el archivo no puede adivinar—:
escribí la regex sin él.

```
\.?        →  \.{0,1}
TLMKT?     →  TLMKT{0,1}
(?:A|B)    →  (A|B)   ← grupo normal, y corré el índice del `regexp_match`
```

**Cómo detectarlo sin esperar a que alguien lo note.** Dos comprobaciones baratas, las dos ya en
`test-newdb-income-parity.js`:

```sql
-- 1. estructural: ninguna regex de la función puede contener $N
SELECT pg_get_functiondef(p.oid) ~ '~ ''[^'']*\$\d' AS rota
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'analytics' AND p.proname = 'income_entries_src';

-- 2. barrido de todo prod, para saber si le pasó a alguien más
SELECT n.nspname||'.'||p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE p.prokind = 'f' AND pg_get_functiondef(p.oid) ~ '~ ''[^'']*[$][0-9]';
```

El barrido se corrió el 2026-09-25 contra prod: **una sola función afectada**, la de este incidente.

⚠️ **Y la lección que vale más que el bug:** el candado de paridad comparaba el TOTAL y también
**por canal**. El total salió verde. Si sólo hubiera comparado totales, esto entraba a producción
sin un solo ruido — y el número grande de la pantalla habría estado bien todo el tiempo.

**Otra vez, el 2026-11-30 (`[PGP.228]`), y con la otra cara.** `INSOLUTO_SAT` (el ajuste de abono, `[GP.R.3]`) traía
`'<[a-zA-Z0-9]*:?DoctoRelacionado …'` y SÍ se le pasaban bindings (3). Con bindings knex no sustituye en silencio:
**lanza** `Expected 3 bindings, saw 4`. Y el que llamaba lo atrapaba con un `try/catch` que convertía cualquier error en
`null` = «no medido»: la consulta **no corrió ni una vez** desde que existe, y se leía como «no hay complemento». Se
arregló con `:{0,1}`. Barrido del repo ese día (`regexp_*`/`substring`/`~` con un `?` dentro de las comillas, en
`libs` y `apps/api`): cero casos más; la negativa (el archivo de antes) sí aparece.
⭐ **La lección de este segundo caso:** un `catch` que traduce todo error a «no medido» es correcto para el usuario y
ciego para el programador — si el «no medido» sale **siempre**, es un defecto, no un dato. Mide cuántas veces sale.

---

## 72. El gate de tipado es un comando APARTE: `tsc` y los dos `nx build` pasan en verde con violaciones adentro

**Medido el 2026-09-28, dos features distintas el mismo día.** Al preparar el PR del módulo de
gastos, `npx tsc --noEmit` de api y view, `nx build view` y `nx build api` dieron **los cuatro
verdes**. `node scripts/lint-boundary-gate.js` dio **19 violaciones en líneas nuevas** — 11 mías y
8 de otra sesión, que también había pasado los tres builds en verde sin enterarse.

Ninguno de los builds corre ese gate. `tsc` no se queja de un `any` explícito ni de una función del
borde sin tipo de retorno: **son reglas de ESLint, no del compilador**.

```bash
node scripts/lint-boundary-gate.js   # va aparte, y no lo dispara ningún build
```

⭐ **La lección que vale más que el gate.** Arreglar las 11 violaciones destapó lo de fondo: el tipo
`ReaperturaPendiente` había nacido en el servicio y **el mismo día** ya estaba copiado campo por
campo en el servicio del frontend. La otra sesión encontró **exactamente el mismo defecto** en su
feature, el mismo día. No es casualidad: el camino corto siempre es escribir el tipo de los dos
lados, compila igual de los dos lados, y **el día que se desincronizan nadie se entera**. Es lo que
ADR-056 midió y lo que `libs/contracts` existe para impedir.

⚠️ **Por qué el mensaje del gate puede llevarte a lo contrario:** dice *«Tipalo con el contrato de
`libs/contracts`»*, y en un checkout compartido `libs/contracts/src/index.ts` suele estar modificado
por otra sesión — no se puede stagear parcial, así que agregar ahí tu export se lleva trabajo ajeno
a medias. Si te pasa, **coordiná con quien lo tenga tomado** (o commiteá tu contrato primero y
avisá) en vez de tipar local y dejar la duplicación viva.

**Regla:** antes de abrir un PR, correr el gate. Verde en `tsc` y en los builds **no dice nada**
sobre el tipado del borde — misma familia que **§68** (`nx build` verde no dice nada sobre si la app arranca).

---

## 73. En LOCAL todos los websockets fallan: el proxy de dev enruta `/socket.io` y la app pide `/reports/socket.io`

**Síntoma**, tal cual sale del panel de red:

```
products   500  xhr   ventas-detalle.component.ts:353   1.0 kB   1 min
routes     304  xhr   ventas-detalle.component.ts:299   0.9 kB   45.23 s
socket.io/?EIO=4&transport=websocket  Finished  ws  20.00 s
socket.io/?EIO=4&transport=websocket  Finished  ws  20.00 s
socket.io/?EIO=4&transport=websocket  Finished  ws  19.96 s
```

Se lee como «las consultas están lentas». **No lo están.** Medido contra la misma DB que nombra el
`.env` (2026-09-29):

```
conectar                       36 ms
routes            20 filas      9 ms en frío ·  3 ms en caliente
products       5,000 filas     25 ms  (matvista poblada: 6,016 sku / 6,298 cliente)
```

**La causa.** El servidor monta socket.io en `path: '/reports/socket.io'`
([`apps/api/src/main.ts`](../apps/api/src/main.ts)) y **los 13 servicios de socket del front** lo
piden con ese mismo path. `apps/view/proxy.conf.json` enrutaba **`/socket.io`** — el path por
default, que **no usa nadie**. Así que el upgrade nunca ocurría: la petición caía en el dev server
de Angular, que no habla socket.io, y moría a los **20 s** (el `timeout` por default de
socket.io-client) para reintentar hasta 10 veces.

**Por qué arrastra a lo demás, que es la parte que no se ve.** Con HTTP/1.1 el navegador permite
~6 conexiones por origen. Tres websockets colgados se quedan con tres de esos seis durante 20 s,
una y otra vez, así que los XHR **hacen cola**. Por eso un `304` —que no trae cuerpo y el servidor
resuelve en milisegundos— aparece con **45 s**: ese número es espera, no trabajo.

⚠️ **Ojo con esa lectura, igual.** Un `304` largo *también* puede ser trabajo real cuando el ETag
se calcula sobre el cuerpo completo (el servidor hace la consulta y recién después decide que no
cambió). Las dos explicaciones dan el mismo renglón en DevTools. **Lo que las separa es cronometrar
la consulta aparte**, que es lo que hicimos arriba: 3 ms.

**El arreglo** es una línea en `apps/view/proxy.conf.json` — la regla exacta, no `/reports` a secas,
para no tapar ninguna ruta del front:

```json
"/reports/socket.io": { "target": "http://localhost:3401", "secure": false, "ws": true }
```

⚠️ **Antes de culpar al proxy, mirá si el API está arriba.** En el caso que originó esta entrada
**sólo escuchaba el 4200**; en el 3401 no había nada, y un proxy sin destino da 500 y esperas largas
por su cuenta. `Get-NetTCPConnection -State Listen | ? LocalPort -in 3401,4200` lo dice en un
segundo. Son **dos** fallas distintas que producen el mismo síntoma, y arreglar una sola deja la
pantalla igual de lenta.

⚠️ `environment.apiUrl` es `'/api'` (relativo), así que `wsBase()` devuelve el origen del dev server
y **todo el tráfico de sockets pasa por el proxy**. Con una `apiUrl` absoluta iría directo al API y
esta trampa no aparecería — por eso no se ve en producción, donde Caddy sirve todo del mismo origen.

## 74. Un `mv` sobre un archivo montado como *bind mount* desengancha el montaje PARA SIEMPRE — el contenedor sigue leyendo el archivo viejo, sin un solo error

Un bind mount **de archivo** (no de directorio) ata el **inodo**, no el nombre. Docker resuelve la
ruta una vez, al crear el contenedor, y se queda con ese inodo.

`mv -f nuevo viejo` **no sobrescribe**: desenlaza el inodo viejo y pone uno nuevo con el mismo
nombre. El host ve el archivo actualizado; el contenedor sigue leyendo el inodo original, que ya no
tiene nombre pero sigue vivo porque el montaje lo referencia. **Nada falla.** No hay error, no hay
aviso, y `docker inspect` sigue mostrando el montaje con la ruta correcta.

**Medido el 2026-09-30 en `md`**, con el balanceo de `api2` ya escrito en el `Caddyfile`:

```
host    inodo 7733543   mtime 2026-09-30 19:13   api-balanceado ×3
dentro  inodo 7734129   mtime 2026-09-24 18:36   api-balanceado ×0
```

**Todo cambio de `Caddyfile` desde el 24-sep fue invisible**, seis días, y el síntoma era que
`ops/prod/deploy.sh --recrear caddy` imprimía `── Recreando: caddy ──` y no recreaba nada.

**Por qué el `mv` estaba ahí, y por qué para los `.sh` es correcto.** `sh` lee un guion **por
posición** mientras lo ejecuta: sobrescribir el inodo de un guion en curso le hace ejecutar basura
desde el byte donde iba, y `auto-deploy.sh` puede estar corriendo (dispara cada 5 min). Para un
guion, `mv` es la forma segura. La regla real no es "usar `mv`" sino:

| el archivo lo lee… | cómo se actualiza |
|---|---|
| un intérprete, **por posición, mientras corre** (`.sh`) | `mv -f` (inodo nuevo) |
| un proceso que lo lee **entero al arrancar** y está **montado** (`Caddyfile`, `nginx.conf`) | `cat nuevo > viejo` (conserva el inodo) |

**Y conservar el inodo no alcanza.** Caddy lee su config **sólo al arrancar**: con el inodo bien,
la config nueva queda en disco y nunca en memoria. Además Compose compara la **especificación** del
servicio —imagen, puertos, variables—, y un archivo montado distinto no le cambia nada, así que
`docker compose up -d caddy` es un **no-op silencioso** para un cambio de configuración. Hace falta
`--force-recreate` (o un `caddy reload`). Las dos mitades están en `ops/prod/deploy.sh` (`[INFRA.6]`).

> ⚠️ **Cómo se reconoce**, porque el síntoma no apunta al archivo: el cambio de config "no hace
> efecto" y uno sospecha de la sintaxis. El diagnóstico son dos comandos —
> `stat -c %i <ruta en el host>` contra `docker exec <c> stat -c %i <ruta adentro>`. Si los inodos
> difieren, el montaje está roto y **ningún reinicio lo arregla**: hay que recrear el contenedor.


## 75. `npm run migrate:new` sobre una base VACÍA no llega al final: se detiene en la migración 88, y otra vez en la primera que necesita `kepler_ods`

**Qué se vivió (2026-10-01, Fase MS).** Se levantó un Postgres 18 limpio y se corrió `npm run migrate:new`
siguiendo `ONBOARDING.md`. Se detiene **dos veces**, por motivos distintos:

| Migración | Error | Causa |
|---|---|---|
| **88** `20260608140000_create_morelia_madero_zone_routes` | `zones_tenant_id_foreign` violada | Inserta con el UUID fijo del tenant `mega_dulces`, que **crea una semilla** (`seeds-newdb/01_first_tenant_mega_dulces.js`), no una migración. Las migraciones posteriores asumen que ya existe porque en prod ya existía. |
| **435** `20260819120000_erp_goods_receipts_live_view` | `relation "kepler_ods.kdm1" does not exist` | Las tablas de `kepler_ods.*` **no las crea ninguna migración**: las crea la ingesta del ERP al replicar. Cientos de migraciones posteriores les montan índices y vistas. |

**La primera se arregla** sembrando solo la `01` (`npx knex seed:run --knexfile database/knexfile-newdb.js
--specific=01_first_tenant_mega_dulces.js`). **La segunda no tiene arreglo dentro del repo**: no hay forma de
reconstruir `kepler_ods` desde las migraciones, y poner tablas de mentira es un pozo (hay vistas que castean
columnas `c1..cN` con tipos concretos).

> ⚠️ **Por qué es peligroso.** `migrate:new` no falla de entrada: **avanza 435 migraciones y falla a la
> mitad**, dejando una base a medio hacer que *parece* una base de desarrollo. Quien la use encuentra
> tablas que faltan sin que nada le diga por qué. Un `knex_migrations` con 435 filas no significa "casi
> terminó": significa que las ~540 restantes nunca se probaron contra esa estructura.
> (El denominador envejece solo: ese día había **975** migraciones y crecen cada semana — lo que
> no cambia es **dónde** se detiene, que es lo útil de este §.)

**Qué hacer.** Para una base de desarrollo con la **estructura real de prod**, un dump **solo de estructura**
más los datos de `knex_migrations`, desde una persona con acceso a `md`:

```sh
ssh superoot@192.168.0.222 "docker exec pg-prod pg_dump -U postgres -d railway --schema-only --no-owner" > prod_schema.sql
ssh superoot@192.168.0.222 "docker exec pg-prod pg_dump -U postgres -d railway --data-only -t '*.knex_migrations' -t '*.knex_migrations_lock' --no-owner" > prod_knex_migrations.sql
```

Se restaura en una base vacía, se siembran el tenant, los roles y el usuario con las semillas del repo y se
corre `migrate:new` solo para lo pendiente. **Hay DOS tablas `knex_migrations`** (§29): pedirlas ambas.

**Sin acceso a prod (2026-10-02): `npm run dev:bootstrap-vacia -- --url <postgres local>`.** El script hace, en
el orden en que fallaron, lo que hubo que improvisar a mano: el tenant, las tablas de `kepler_ods.*` **vacías**
desde `docs/esquema-bd-prod-columnas.csv`, `catalog.products_top_sellers` (en prod es tabla; la migración la
crea como vista materializada), las extensiones en `public`, los perfiles `piso_tienda`/`administrativo`, las
zonas y el usuario superoot; y **marca aplicadas sin ejecutarlas** las migraciones que asertan sobre datos
reales del ERP (todas posteriores a `20260819120000`; antes de esa frontera todo fallo es estructural y el
script **se detiene** en vez de saltarlo). Lo que salta queda en `public._dev_bootstrap_log`.

⚠️ **Esa base valida ESTRUCTURA e invariantes, no comportamiento con datos**: las ~70 migraciones saltadas son
justo las vistas y matvistas analíticas. Y la lección que trae el script: **las migraciones fijan `search_path`
a nivel de ROL** (`ALTER ROLE postgres SET search_path…`, `20260603140000`), o sea para **todo el clúster**. Una
segunda base en el mismo servidor hereda el path de la primera y se comporta distinto (se vio: `hasTable`
resolvió otra tabla y una migración temprana falló), y de paso se lo cambia a la primera. **Un clúster, una
base de desarrollo** — Docker propio, otro puerto; no el Postgres nativo de tu máquina.

⛔ **No** apuntar el `.env` a prod para "tener estructura": es el defecto que dio origen a este §.
⛔ **No** confiar en `ONBOARDING.md` §5 hasta que se corrija: sus pasos (`dev:up` → `migrate:new` →
`seed:new`) no funcionan sobre una base vacía. Pendiente.

**Lo que SÍ funcionó sin acceso a prod (2026-10-02, Fase MS)** — una base desechable en Docker, armada así,
en el orden en que cada cosa falló:

| Cuándo falla | Por qué | Arreglo |
|---|---|---|
| migración **88** | falta el tenant | semilla `01_first_tenant_mega_dulces` |
| migración **435** | faltan las tablas de `kepler_ods.*` | crearlas **vacías** desde `docs/esquema-bd-prod-columnas.csv` (235 tablas, sólo nombres y tipos) |
| **455** (`fk_isolated_tables`) | `catalog.products_top_sellers` es **tabla en prod** pero la migración la crea como **vista materializada** | reemplazarla por una tabla vacía con las mismas columnas (y recrear la vista pública que depende de ella) |
| **502** | `pg_trgm`/`unaccent` quedaron en el schema `identity` (la migración corrió con ese `search_path`) | `ALTER EXTENSION … SET SCHEMA public` |
| **507** | faltan los perfiles `piso_tienda` y `administrativo` (datos de prod) | crearlos sin permisos |
| **610** | faltan las zonas `MORELIA ABASTOS` y `LA PIEDAD RD` (datos de prod) | crearlas |
| **668** | exige una persona activa con god-mode | semilla `03_mega_dulces_superoot_user` |
| ~80 migraciones | **aserciones sobre datos reales del ERP** («la vista no trae 0 filas», «existe la ficha de fulano») | **marcarlas aplicadas** en `knex_migrations`, **salvo** las que tocan identidad/puestos/responsabilidades/roles/permisos |

⚠️ Lo que eso significa: **una base así valida ESTRUCTURA e invariantes, no comportamiento con datos.** Las `80
migraciones saltadas son justo las vistas y matvistas analíticas. Sirve para probar un esquema nuevo (la
Mesa de Servicio: 130 aserciones), **no** para medir nada del ERP. Y el diagnóstico de fondo no cambia: el repo
**no tiene una forma soportada** de levantar una base de desarrollo; sigue siendo trabajo pendiente.

**Y una trampa del propio `.env`:** `DATABASE_URL_NEW` apuntaba a `192.168.0.245/platform_test` con un rol
de solo lectura, un servidor que **ya no es una base de desarrollo** y que ni conecta (`3D000`) aunque
`pg_database` lo lista. El `.env` no avisa. Antes de migrar, verificar **a qué clúster apunta de verdad**
(`pg_control_system()` y el host), no el nombre de la variable (ver §52).

---

## 76. `diff -rq` SIGUE los symlinks: dos directorios "idénticos" pueden ser uno solo y catorce enlaces

**Vivido el 2026-10-02, limpiando el repo.** `.agents/skills/` y `.claude/skills/` tenían 15
archivos cada uno y `diff -rq` no reportaba **una sola diferencia**. Conclusión natural: uno es
copia del otro, se retira la copia. Se borró `.agents/`.

⛔ **No eran dos copias.** `.claude/skills/*` son **14 symlinks** que apuntan a
`.agents/skills/*`. `diff -rq` los siguió y comparó el contenido **consigo mismo** — por eso
daba idéntico: era literalmente el mismo archivo leído dos veces. Al borrar el destino, los 14
enlaces quedaron colgando y **todas las skills dejaron de cargar**. El síntoma no menciona
symlinks: `git status` empieza a escupir `could not open directory '.claude/skills/<nombre>/'`.

**Cómo verlo ANTES de borrar:**

```bash
ls -la <dir>                 # un symlink se delata con `l` al inicio y la flecha ->
find <dir> -type l           # lista sólo los enlaces
diff -rq --no-dereference A B   # compara los enlaces como enlaces, no lo que apuntan
```

⭐ **Es la misma familia que el `node_modules` enlazado por junction** que `git worktree remove`
destruía (ver la memoria del proyecto sobre worktrees): *una herramienta que sigue el enlace
actúa sobre el destino, no sobre el enlace*. Vale para `diff`, `rm -rf`, `git rm -r`,
`Remove-Item -Recurse` y `git worktree remove`.

⚠️ Y la lección de método, que es la que duele: **la evidencia que justificaba el borrado era la
herramienta equivocada.** "Cero diferencias" no significaba "es una copia redundante", significaba
"estás mirando el mismo archivo dos veces". Antes de borrar algo por duplicado, comprobá que de
verdad son dos objetos.

---

## 77. `git commit -- <ruta>` DESHACE un `git rm --cached` de esa misma ruta, y sale exit 0

**Vivido el 2026-10-02.** Se quiso sacar `graphify-out/` (54 archivos, 2.2 MB de salida
generada) del control de versiones sin borrarlo del disco, que es lo que hace `--cached`:

```bash
git rm -r --cached graphify-out        # saca del índice, DEJA los archivos en disco
git commit -F msg -- graphify-out …    # ⛔ pathspec
```

⛔ **El pathspec de `git commit` re-stagea desde el working tree.** Como los archivos siguen
en disco —eso es exactamente lo que hace `--cached`— git los volvió a agregar y **deshizo el
`rm` dentro del mismo comando**. El commit salió **exit 0**, con su mensaje describiendo una
purga que no ocurrió, y los 54 archivos siguieron versionados en `main`.

**Cómo hacerlo bien:** commitear **sin** pathspec sobre esas rutas, después de verificar que el
índice sólo tiene lo tuyo (obligatorio acá: el índice lo comparten varias sesiones).

```bash
git rm -r --cached <dir>
git diff --cached --name-only        # ¿hay algo que no sea mío?
git commit -F msg                    # sin `-- <dir>`
git ls-files <dir> | wc -l           # ⭐ 0, o no pasó
```

⚠️ **La lección de método, que es lo que importa:** el commit salió en verde y su mensaje
quedó como único testimonio — y el mensaje mentía. Lo delató un barrido posterior que volvió a
listar los 54 como "versionados sin consumidor". **Después de actuar hay que volver a medir el
estado, no releer lo que uno escribió que hizo.**

---

## 78. Un commit de RESTAURACIÓN se lleva la autoría de cada línea que toca: el `git blame` posterior apunta a quien restauró, no a quien escribió

**Encontrado el 2026-10-08, investigando quién había escrito un comentario.**

En `apps/view/src/app/modules/comercial/comercial.service.ts:4013` hay un comentario que nombra
de pasada un hueco de diseño que tres sesiones tardaron una tarde en derivar:

> `/** [GX.19] Cobertura declarada — la FORMA es `Coverage` de `@megadulces/contracts`, más el detalle. */`

Al buscar quién lo había escrito, el `blame` devolvió **`f058bf500`**, que resulta ser el commit
citado en este mismo repo como la evidencia del riesgo del índice compartido. La coincidencia
parecía significativa —*«el comentario que nombra el hueco y el commit que nombra el riesgo son el
mismo»*— y es **falsa**.

⛔ **`f058bf500` es el commit que RESTAURÓ el árbol** después de que un `git commit` sin pathspec
borrara 4,887 archivos. Medido: **4,882 archivos modificados, 1,130,875 inserciones**. Como
reintrodujo cada línea, el `blame` de **todas** ellas apunta ahí, independientemente de quién las
haya escrito originalmente.

⇒ **Hoy hay ~1.13 millones de líneas de este repo cuya autoría aparente es el commit de una
restauración.** El autor real de cualquiera de ellas es anterior y `git blame` a secas **no lo
muestra**.

**Cómo investigar autoría de verdad cuando el blame cae en un commit sospechoso:**

```bash
git log --diff-filter=M --format='%h %an %ad %s' --date=short -S'<el texto exacto>' -- <archivo>
```

`-S` busca **cuándo apareció o desapareció el texto**, así que atraviesa la restauración y encuentra
la introducción real. Verificar siempre el commit que el blame devuelve: si su `--stat` dice miles
de archivos y cero borrados, es una restauración o una importación masiva, no una autoría.

⭐ **Por qué está acá y no en la fase que lo encontró:** es una trampa de **git**, no del dominio.
Quien investigue autoría dentro de seis meses no va a tener el hilo donde salió. Y es, en su forma,
el mismo defecto que el repo documenta en otros diez lugares: **un dato correcto —el blame SÍ dice
`f058bf500`— sosteniendo una conclusión falsa.** Lo que lo destapa es mirar qué hizo ese commit,
no confiar en que el blame contesta la pregunta que uno cree estar haciendo.

---

## 79. ⛔ Nada de Python — y el costo de que la regla viviera sólo en la memoria de UNA sesión

**La regla, en una línea:** las herramientas de este repo son **Node/TypeScript/JavaScript**
(scripts, gates, importers), **SQL**, y **PowerShell/Bash** para el shell. **Python no se usa para
nada**, ni para un script de un solo uso en el scratchpad.

Lo pidió Edgar el **2026-10-05**: *«no uses python, sólo trabajar con los lenguajes del proyecto»*.

**Lo que costó, medido el 2026-10-12:** **9 procesos `python - <<EOF` colgados desde el 7-oct**,
quemando **8.8 de 12 núcleos** y **~366 horas de CPU** acumuladas. Al matarlos, `nx build api` pasó
de **2m05s a 1m03s** — la mitad del tiempo de build de todo el equipo se lo estaba comiendo un
intérprete esperando una entrada que nunca llegó.

⚠️ **Por qué nadie los vio en cinco días.** Un heredoc mal formado contra `python -` **no falla:
espera `stdin` para siempre.** No hay error, no hay exit code, no hay log. El proceso simplemente
se queda. Es la misma familia que el resto de este documento: *algo que no se rompe, se queda
callado*.

### ⭐⭐ Y la causa de fondo no fue Python

La instrucción existía desde el 5-oct, pero vivía **sólo en la memoria personal de una sesión**. Y
este repo ya lo advierte en [`CLAUDE.md`](../CLAUDE.md): *«La memoria personal de Claude NO se
comparte entre máquinas — todo lo que deba verlo el equipo va a estos `.md`»*.

O sea: **las otras ~16 sesiones nunca recibieron la regla.** No la desobedecieron; no podían verla.
Siete días después, el costo aparecía como «el build está lento», que es un síntoma que nadie
conecta con una instrucción dada en otra conversación.

⭐ La lección es más grande que Python: **una regla guardada donde sólo la ve quien la recibió no
es una regla, es un recuerdo.** Si algo debe atar al equipo, va en `CLAUDE.md` o acá.

### Qué hacer en su lugar

- Para escribir o cambiar archivos del repo: **`Edit`/`Write`**, nunca un script. (Edgar quiere el
  diff lado a lado en VSCode — ver `feedback_use_edit_tool_for_visible_diffs`.)
- Para manipular datos fuera de esas herramientas: **`node -e "..."`** con comillas dobles y **sin
  heredoc**.
- Si el script necesita varias líneas: escribirlo primero al scratchpad con `Write` y correrlo con
  **`node <ruta>`**.
- Heredocs de shell (`cat > /tmp/x.sql <<'SQL'`) sí están bien: **terminan solos**. El peligro no es
  el heredoc, es el **intérprete que se queda esperando** al otro lado.

### Cómo detectar si volvió a pasar

```bash
ps aux | grep "[p]ython" | head        # en el host de la ingesta y en la máquina de trabajo
```

Cualquier `python` vivo en este proyecto es un hallazgo, no un proceso normal.

---

## 80. ⛔⛔ Un ENSAYO que no usa el rol del que EJECUTA no ensayó nada — y `LEFT JOIN` convierte eso en `NULL` sin un solo error

**2026-10-13, `[CG.129]`/`[CG.130]`.** Una migración ajustó 25 ingresos de caja a su cuenta
correcta y dejó `kepler_cuenta_nombre` **en `NULL` en los 25**. El ensayo previo —hecho contra
prod, en una consulta real, antes de aplicar— había dicho **«25 de 25 resuelven nombre»**.

Era cierto. **Con el rol equivocado.**

```
finance.kepler_accounts   desde la máquina de trabajo ..... 182 filas
finance.kepler_accounts   desde el pod (`postgres`) .......   0 filas
```

No es una tabla: es una **vista con `security_invoker = true`** que lee de
`analytics.ledger_monthly`. El `LEFT JOIN` devolvió `NULL` y la migración terminó en **OK**.

### Por qué es peor que un error

El síntoma fue **el dato correcto con la etiqueta vacía**: la cuenta quedó bien (`115/071`) y el
nombre en blanco. La pantalla muestra **el nombre, no el código**, así que el movimiento
corregido se veía sin cuenta — y nadie lo iba a leer como un error *de la corrección*. Un
`UPDATE` que falla se ve; uno que escribe `NULL` se parece a un dato que nunca existió.

### Es la misma trampa que §14.3 y `[CP.8.44]`, girada

- `[CP.8.39]`: `information_schema.role_table_grants` **filtra por el privilegio de quien lee** y
  decía «ningún grant» para cuatro tablas. Se mide con `has_table_privilege`.
- `[CP.8.44]`: los 10 candados del puente leían como `dev_ro`, que sí tenía `USAGE`, mientras
  producción corría sin él. *Un candado que se conecta con otro rol que el de producción verifica
  un permiso que nadie ejerce.*
- **Acá, al revés:** se **ensayó con un rol y se ejecutó con otro**.

⭐ El patrón común no es «permisos»: es **medir con una identidad distinta de la que actúa**.

### Qué hacer

1. **Correr el ensayo desde donde corre la migración** — dentro de `prod-api`, no desde la
   máquina de trabajo. El rol, el search_path y el RLS viajan con el lugar.
2. **`node database/scripts/check-fuente-visible-para-el-rol.js --migracion <archivo.js>`**
   (`[CG.131]`): saca los `schema.objeto` del texto de la migración y dice, para el rol actual,
   si existe, de qué tipo es, si es vista con `security_invoker`, si tiene RLS forzado y
   **cuántas filas ve**. Cero filas en una fuente que debería tener datos es el hallazgo.
3. **Que la migración compruebe su propio efecto.** `[CG.129]` verificaba que la cola quedara en
   0 —y quedó— pero no que los nombres se hubieran escrito. `[CG.130]` lanza si queda un solo
   reclasificado sin nombre. *Una migración de datos que no comprueba su efecto es un `UPDATE`
   con esperanza, y el candado tiene que mirar **todo** lo que el `SET` tocó, no una parte.*

⚠️ **Cero filas no es un veredicto.** Una tabla recién creada también está vacía, y desde fuera no
se distingue de una invisible por permisos. Por eso `[CG.131]` publica **cuántas ve ese rol** y no
«bien/mal»: dibujar el veredicto sobre esa ambigüedad sería la misma falta que viene a cerrar.

⚠️ Y `finance.kepler_accounts` **se llama como una tabla y es una vista**. El nombre no dice el
tipo, y `relkind` sí: antes de apoyar un `JOIN` en algo de `finance.*`, mirar qué es.

---

## 81. ⛔ `updated_at` no dice cuándo cambió el dato: dice cuándo pasó el importer — y eso es el 91.4% del catálogo marcado «hoy»

**Medido en prod el 2026-10-15** (`catalog.products`, universo real de la pantalla = 9,971 activos
con SKU):

| Lo que se mira | Cuántos |
|---|---:|
| `updated_at::date = hoy` | **9,115 (91.4%)** — la mayoría estampados en UN minuto, a las 09:00 |
| `updated_by IS NOT NULL` | **0 (0%)** de 9,971 |
| Cambio REAL registrado (`analytics.master_data_history`) | **2,857 (28.7%)** |

Los importers hacen `UPDATE` por miles **sin cambiar nada**, y cada uno mueve `updated_at`. Publicar
esa columna como «última modificación» pinta un catálogo entero revisado hoy, y **ninguna fila
aparece nunca como pendiente**: la pantalla no se ve rota, se ve al día. Es la forma de dibujar un
verde que ADR-056 prohíbe, sólo que llegando por la puerta de atrás.

⭐ **Lo que sí lo dice ya existe**: `analytics.master_data_history` (VP.3.1), que escribe el trigger
`analytics.log_master_data_change` — y que **descarta el UPDATE no-op a propósito**, con ese motivo
escrito en el `plpgsql` desde el 2026-09-07. O sea que el repo ya había resuelto esto y la trampa es
no ir a buscarlo: hasta `[PF.10]` (2026-10-15) la tabla tenía **cero consumidores en TypeScript**,
sólo triggers escribiéndola.

⚠️ **Dos límites que se DECLARAN, no se dibujan** (es lo que distingue el dato del adorno):

1. **El log tiene piso.** Arranca el **2026-09-07**, cuando se instaló el trigger. Sin fila **no es
   «nunca se tocó»**: es «sin cambio desde el 7-sep». La pantalla nombra esa fecha; sin eso, el 71.3%
   que dice «Sin cambios» se lee como un producto abandonado desde siempre.
2. **Vigila 7 columnas, no la fila entera**: `nombre, barcode, factor_sale, factor_purchase,
   cost_base, cost_with_tax, cost_per_case`. Un cambio en cualquier otra **no aparece**.
3. **Ningún cambio lo hizo una persona.** Los 7,040 registros son de importers (`actor` NULL o
   `importer:*`), `db_role = postgres`. Si la pregunta es «¿quién lo revisó?», esta tabla **no la
   contesta** y hace falta un registro HITL propio (el molde está en `catalog.new_product_reviews`,
   `[NP.4]`). ⭐ Confundir «cambió solo» con «alguien lo revisó» es el mismo error que ya costó leer
   **cero filas por un defecto** como falta de adopción (ver la regla del endpoint que escribe).

**Antes de publicar una fecha de «última modificación» de cualquier tabla**: contá cuántas filas
caen en el día de hoy. Si es casi todo el universo, estás mirando el paso del feed, no un cambio.

## 82. ⛔⛔ `String(fecha).slice(0,10)` sobre una columna `date` da `"Wed May 27"` — y publicó una acusación de $18.5 M

**Medido en producción el 2026-10-15**, auditando `/finanzas/caos`. El cron `caos_ingreso_conciliar`
latía en `error` **cada hora** y `finance.caos_ingreso_atribucion` llevaba meses en **cero filas**:

```
755 depósito(s) sin respaldo y ninguno cubierto en esta corrida
```

La pantalla publicaba eso como un hecho del negocio: *«Sin respaldo (ningún cobro lo explica):
$18,500,100 · 757 depósitos»*. Leído por un humano, eso dice **que entraron $18.5 M a la caja
fuerte sin ningún cobro detrás**. No había tal cosa.

### El mecanismo

`node-pg` devuelve una columna `date` como **objeto `Date`**, no como string:

```js
String(v)             // "Wed May 27 2026 00:00:00 GMT-0600 (hora estándar central)"
String(v).slice(0,10) // "Wed May 27"      ← lo que el motor comparaba
corte del depósito    // "2026-05-27"
"Wed May 27" > "2026-05-27"  →  true
```

Toda fecha de cobro empieza con letra de día (`W`,`M`,`T`,`F`,`S`), que en comparación de strings
ordena **después** de cualquier `"2026-…"`. El motor corta con `if (c.fecha > corte) break;`, así
que el `break` disparaba en el **primer** cobro de cada uno de los 755 depósitos. Cero
aplicaciones ⇒ los 755 «sin respaldo».

### Por qué las pruebas estaban verdes

`caja-caos-ingreso.engine.spec.ts` tenía 12 casos en verde, todos alimentando `fecha: '2026-09-09'`
— strings ya limpios. **El defecto vivía en el paso que convierte la fila del driver en ese
string**, que ninguna prueba ejercía. Es la misma familia que «un doble de Knex no ejecuta SQL»:
una prueba con datos de laboratorio no puede ver un defecto de adaptador.

### Las tres reglas

1. **Para una columna `date` usá `diaDeFecha()`** (`libs/contracts/src/finance/dia-negocio.contract.ts`),
   que entiende `Date` y `YYYY-MM-DD`. Para un `timestamptz` cuyo DÍA DE NEGOCIO querés,
   `diaMxDeInstante()`. Nunca `String(v).slice(0,10)`, nunca `.toISOString().slice(0,10)` (ése da
   el día en **UTC**, que después de las 18:00 de México ya es otro).
2. **Una fecha ilegible GRITA, no se degrada.** El motor devolvía `''` ante un instante
   irreconocible, y `''` es menor que cualquier fecha: el depósito no consumía nada y salía «sin
   respaldo». Un error de lectura se publicaba como un hallazgo de negocio. Hoy
   `repartirIngresosCaos` tira `CaosFechaIlegibleError` nombrando el registro y diciendo con qué
   reemplazar la línea.
3. **La prueba va contra el DRIVER, no contra literales.** `caos-ingreso-recon.reparto-real.spec.ts`
   lee las filas reales, arma los cobros con **la misma línea que usa el servicio** y verifica la
   ley. Medido tras el arreglo: **758 depósitos · 758 cubiertos · 0 sin respaldo**, $18,513,100
   respaldados al 100%.

### ⭐ Y la lección que no es de fechas

**Cero filas por un defecto es indistinguible de cero filas por desuso** — y acá fue peor: el
defecto no producía un cero, producía una **acusación con monto y nombre**. Antes de leer un
número como un problema de la gente, mirá el latido del carril que lo calcula. Si está en `error`,
ese número no describe nada. Por eso el panel ahora pone el latido **arriba** de las cifras y, en
rojo, dice explícitamente que lo de abajo no describe un reparto.

⚠️ **La familia es ancha.** Al recorrerla se encontró el mismo defecto en
`cash-ledger.service.ts` sobre la **misma vista y la misma columna** (`fecha_valor` de
`finance.v_caja_movimientos_pendientes`) y en un camino que **escribe** al libro. Buscalo así:

```bash
grep -rn "String([a-zA-Z_.]*\(fecha\|date\|_at\)[a-zA-Z_.]*)\.slice(0, *10)" --include=*.ts libs apps
```

## 83. ⛔⛔ Un corpus vectorial AUSENTE se ve EXACTAMENTE igual que «este producto no está en el catálogo» — 24 días de tickets del vendedor en cero

**Síntoma reportado** (2026-10-16, foto de la app del vendedor): el OCR del ticket lee las 9
líneas perfecto —`1PAQ BUBBALOO FRESA 239.7 GR/ 47`, `1PAQ TRIDENT 4 S MENTA /40 MONDEL`— y las
9 salen **«— sin match —»**. `0 de 9 confirmados · 0 en planograma`.

**No era el OCR ni el matcher.** Las dos tablas del vector store **no existían**:

```
$ psql -d railway -c "select to_regclass('public.active_product_embeddings'),
                             to_regclass('public.product_embeddings')"
 to_regclass | to_regclass
-------------+-------------
             |                 ← las dos NULL. Cluster entero: railway = 7902 kB.
```

`knnCandidates()` tiraba `relation "active_product_embeddings" does not exist`, y el
**catch POR ITEM** de `matchExtractedItems()` lo convertía en `suggested: null,
confidence: 'no_match'`. En pantalla: nueve "sin match". Idéntico a un catálogo que
no tiene esos productos.

### Cómo llegó ahí

1. El corpus se construyó el **2026-06-04** con un script **one-shot**
   (`database/scripts/embed-active-products.js`) contra la DB vector de **Railway**.
2. Prod se mudó a `md` el **2026-09-22**. `pg-rag` nació vacío (el directorio de datos
   `/home/superoot/pg-k3s/rag/18` es del 22-sep) y **el one-shot nunca se re-corrió**.
3. La migración a k3s del 1-oct **midió el vacío y lo descartó**:
   [`ops/k3s/50-pg-rag.deployment.yaml`](../ops/k3s/50-pg-rag.deployment.yaml) abre con
   *«ESTE VA PRIMERO PORQUE NO IMPORTA. Medido antes de tocarlo: dos bases de ~8 MB, 62.7 MB de
   volumen y CERO clientes conectados»*. **Era el vector store del matcher de productos.**

⭐ **«Cero clientes conectados» en un pool con `pool.min = 0` no significa que nadie lo use:
significa que nadie lo estaba usando EN ESE INSTANTE.** Es la medición que convirtió un
servicio vivo en el canario desechable de la migración.

### Lo que lo gritaba, y nadie leía

El `EmbeddingSyncService` del worker venía fallando **cada 15 minutos**:

```
[EmbeddingSyncService] tick() falló: select "product_id", "source_text", "in_planogram"
  from "product_embeddings" - relation "product_embeddings" does not exist
```

Un cron en rojo cada cuarto de hora durante 24 días, en un log que nadie abre. **El error
existía; lo que faltaba era que llegara a la pantalla de alguien que pudiera actuar.**

### Los tres defectos que lo hicieron invisible (arreglados en `[K.VEC.1]`)

1. **El catch por item disfrazaba la infra de dato.** Ahora `assertCorpusReady()` sondea el
   corpus ANTES de embeber: ausente o vacío → **503 con causa**, no 200 con ceros. Y no le
   paga a Voyage por una consulta que no tiene contra qué correr. Prueba negativa en
   `ai-product-matcher.corpus.spec.ts` (3 de los 5 casos son el rojo).
2. **Un corpus roto secuestraba al otro.** `tick()` corría `syncBatch()` (catalog) y
   `syncActiveBatch()` (el del ticket) bajo **un solo `try`**: la excepción del primero
   abortaba el tick antes de llegar al segundo. Dos corpus independientes, dos `try`.
3. **`init-vector-db.js` estaba rancio.** Creaba `product_embeddings` **sin `in_planogram`**,
   columna que el servicio agregó después y que el KNN filtra. ⚠️ Y un
   `CREATE TABLE IF NOT EXISTS` **no agrega columnas a una tabla que ya existe**, así que el
   desfase sobrevivía a re-correr el script: medido en vivo, el tick siguiente a crear las
   tablas murió con `column "in_planogram" does not exist`. El script ahora lleva el
   `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` que lo hace idempotente de verdad.

### La regla

**Si un servicio depende de una tabla que un script de un solo uso llenó alguna vez, esa tabla
no está respaldada por nada.** No está en una migración, no la recrea el deploy, no la
restaura el runbook. Sobrevive mientras nadie mueva el servidor. Lo que carga un corpus va al
procedimiento de restauración, o el corpus se declara ausente en voz alta cuando no está.

⚠️ **Y la hipótesis que NO era, para que nadie la reconstruya:** el `search_path` de prod es
`identity, catalog, trade, commercial, logistics, public`, con `catalog` **antes** de `public`.
El `this.knex('products as p')` sin calificar del sync resolvía a `catalog.products` (la tabla
real, que sí tiene `in_planogram`), **no** a la vista compat `public.products` (que no la
expone). La fuente nunca estuvo rota; el único bloqueo fue la columna del lado vector. Se
calificó el schema igual, pero como **endurecimiento**, no como arreglo.

---

## 84. ⛔⛔ Un shipper VERDE con `rows_affected = 0` puede ser que murió el ORIGEN, no la tubería — y el carril hermano es lo único que los separa

**2026-10-16, Caja General.** `caja_general_ship` llevaba **7,517 corridas `ok`** y la última había
terminado hacía tres minutos. Todo verde. Y `caja_general_ods.doctos` —el libro de caja del Access
«Control», 117,641 filas— **no recibía una fila desde el 2026-10-10 18:49**, seis días antes.

```
analytics.cron_run_log  job_key='caja_general_ship'
  finished_at              status  rows_affected
  2026-10-16 15:55:27      ok      0
  2026-10-16 15:50:27      ok      0
  2026-10-16 15:45:27      ok      0      ← y así, cada 5 minutos

caja_general_ods._ship_watermark
  cg20   | Doctos | wm = 2026-10-10 18:49:19 | updated_at = 2026-10-16 15:55:26
                    ^^^ congelado              ^^^ avanza
```

⭐ **`updated_at` avanzando con `wm` congelado es la firma exacta del caso:** el job corre, mira,
no encuentra nada nuevo, y sella la hora de haber mirado. **Eso no es un fallo — es el
comportamiento correcto.** Lo que engaña es leerlo como salud del dato.

### Las dos lecturas, y por qué no se pueden distinguir desde el latido

| Lectura | Qué implica | Qué se hace |
|---|---|---|
| **La tubería murió** | el `.mdb` tiene filas nuevas y el shipper no las trae | incidente: arreglar el carril |
| **El origen murió** | nadie escribe más en el `.mdb` | **no hay nada que arreglar** — la migración ya pasó |

Las dos producen **exactamente el mismo latido**: verde, puntual, cero filas. Diagnosticar la
primera cuando era la segunda manda a alguien a "arreglar" un feed sano; diagnosticar la segunda
cuando era la primera deja el dato muerto sin que nadie lo note.

### El control que las separa: el CARRIL HERMANO

El mismo shipper, la misma máquina, el mismo crontab, replicando **otro** archivo:

```
BDatos.mdb              (la caja)     mtime 2026-10-10 12:39   wm 2026-10-10   ← muerto
BMovimientosCajas.mdb   (los arqueos) mtime 2026-10-15 18:16   wm 2026-10-16   ← vivo
```

**Un carril vivo y otro quieto bajo el mismo job prueba que el job funciona.** Si los dos
estuvieran quietos, la conclusión correcta sería la contraria. Y el `mtime` del archivo fuente lo
confirma desde afuera del sistema, sin preguntarle a la tubería por su propia salud.

### La regla

**Un latido verde describe al proceso, nunca al dato.** Antes de llamar «sano» a un feed con cero
filas, confirmalo con algo que **no sea el propio feed**: el `mtime` del archivo fuente, un carril
hermano bajo el mismo job, o un hecho independiente del mismo dominio (acá: Kepler seguía
registrando movimientos de caja hasta el día de la medición, así que la operación no se había
detenido — sólo el Access).

⚠️ **Hermano de §30** («proceso vivo» no es «feed vivo»), **§35** (un carril con dos dueños pasa el
healthcheck con el pulso del vivo), **§55** (la tabla que el POS publica y el espejo no escucha) y
**§64** (un latido atado al sink). Es la misma familia: *lo que vigila y lo que importa son dos
cosas distintas, y hay que atarlas a propósito.*

⛔ **Y el corolario que ya costó caro en este proyecto:** **cero filas por un defecto es
indistinguible de cero filas por desuso.** Descartá el defecto ANTES de culpar a la gente — en
octubre se reportó «1 corte abierto, 0 cerrados en toda la historia» como falta de adopción, y era
un `NOT NULL` que tiraba 500.
## 85. ⛔⛔ Un parámetro DECORADO tipado con un nombre que también es un VALOR mata el arranque de la API — y todo el CI sale en verde

**2026-10-15, `[VAC.FIX]` (causado por #414).** El pod de la API entró en **CrashLoopBackOff** y el despliegue no convergió:

```
TypeError: Cannot read properties of undefined (reading 'constructor')
    at ModelPropertiesAccessor.applyMetadataFactory (@nestjs/swagger)
[start] API process died during boot.
```

**El mecanismo.** `libs/contracts` usa la convención `export const X = z.object(...)` + `export type X = z.infer<typeof X>` (30 contratos). Un `X` es a la vez **valor y tipo**. Eso es inofensivo en todos lados **menos** como tipo de un parámetro **decorado**: con `emitDecoratorMetadata`, TypeScript resuelve el nombre, ve que hay un valor con ese nombre y emite **el objeto Zod** en `design:paramtypes`. `@nestjs/swagger` introspecciona esos tipos esperando **clases** y revienta al arrancar.

```ts
// ⛔ mata el arranque
getPrecio(@Query(new ZodValidationPipe(VerificadorPrecioQuery)) query: VerificadorPrecioQuery) {}

// ✅ un alias local de SOLO tipo no tiene valor homónimo: se emite `Object`
type PrecioQuery = VerificadorPrecioQuery;
getPrecio(@Query(new ZodValidationPipe(VerificadorPrecioQuery)) query: PrecioQuery) {}
```

**Por qué el CI no lo vio.** `Build & typecheck` y `Secret scan` —los requeridos— pasaron (el mensaje de `[VAC.FIX]` cuenta los cuatro checks en verde). El tipo está bien escrito; lo que falla es la **metadata de arranque**, y **ningún job levanta la API** (deuda `VP.5`, `ci.yml:359`). Tampoco lo vieron **dos pruebas por regex** sobre el texto del controlador: afirmaban el renglón que mataba el arranque y lo daban por bueno. Y la compuerta local `boot` —la única que lo habría visto— **murió antes** por una dependencia ajena (`pdf-lib`) y se clasificó como «roja y ajena».

**Cómo se vigila ahora.** `kp.controller.spec.ts` lee `Reflect.getMetadata('design:paramtypes', …)` del controlador y exige que **ningún tipo emitido sea un objeto Zod**; comprueba **primero que hay metadata** (sin `emitDecoratorMetadata` la lista sale vacía y pasaría sin medir nada). Probada en los dos sentidos: con el alias, verde; devolviendo el defecto, falla sólo esa prueba.

**Regla.** En un parámetro **decorado**, el tipo **nunca** es un nombre que también exista como valor: alias local de sólo tipo. Al tocar decoradores o firmas inyectadas, una prueba de metadata y, si no se puede demostrar el arranque, **declararlo en el PR** (`ONBOARDING.md` §8.0b, puntos 30 y 31). `kp.controller.ts` es el **primer** controlador que usa `ZodValidationPipe`: no había idiom de la casa que copiar; el siguiente que lo use copia este alias.


---

## 86. ⛔⛔ `doc_tipo + folio` NO identifica un cobro: el folio de camioneta es consecutivo POR UNIDAD — capturar uno ESCONDIÓ 157 movimientos y $1,325,687.43

**Qué pasó, medido en prod el 2026-10-16.** El día que se cablearon cuatro camionetas al push de cobros,
Edgar capturó el cobro de la ruta 28 y **desapareció el de la ruta 22**:

```
01-006  ruta_28  U-A-5 0000013  $13,699.00  ← capturado; glosa "U-A-5 0000013 · CONTADO"
01-002  ruta_22  U-A-5 0000013  $15,321.00  ← INVISIBLE en la bandeja
```

El descuento anti-duplicado de `movimientosPendientes()` (`[CG.85]`, `cash-ledger.service.ts`) preguntaba:

```sql
-- EL DEFECTO
EXISTS (SELECT 1 FROM finance.cash_ledger yac
         WHERE yac.tenant_id = v.tenant_id AND yac.deleted_at IS NULL
           AND yac.estado <> 'cancelado'
           AND yac.glosa LIKE v.doc_tipo || ' ' || v.folio || '%')
```

⭐ **`doc_tipo + folio` no es una identidad.** El folio de la camioneta es consecutivo **por unidad**,
no global: **dos unidades comparten folio el mismo día de forma rutinaria**. Cada captura tapaba a
todos sus homónimos de otras sucursales. Alcance real medido al arreglarlo: **157 movimientos /
$1,325,687.43 invisibles**; el arreglo (`[CGA-A.9]`, acotar el descuento a `origen_tipo = 'caos'`,
que es para lo único que se escribió) recupera **141**. Los **16 restantes · $211,548.14** son el
hueco declarado: capturas desde CAOS que chocan entre sí.

⛔ **El modo de fallar es el peor posible: el dinero no se pierde ni se duplica — SE VUELVE INVISIBLE.**
La fila sigue en `finance.v_caja_movimientos_pendientes`, con su importe correcto, y la pantalla
simplemente no la ofrece. **No hay error, no hay log, no hay descuadre que alguien note.** Nadie la
captura y nadie se entera. Es indistinguible de «ese día no hubo cobro» — el mismo patrón que §83
(corpus ausente ≡ producto inexistente) y que el arqueo de 8 días en cero.

### La regla general — tres, no una

1. ⛔ **Un descuento anti-duplicado se hace por LLAVE, nunca por TEXTO.** `glosa` es prosa para el
   humano; que hoy empiece con `doc_tipo folio` es una coincidencia de formato, no un contrato.
   La llave es `origen_tipo + origen_ref`, y `origen_ref` lleva la **sucursal**. Si el origen no
   la trae, el defecto es del origen: se arregla ahí, no se compensa con un `LIKE`.
2. ⛔ **Un `LIKE` sobre una columna de texto libre dentro de un `NOT EXISTS` es un filtro que BORRA
   filas sin dejar rastro.** Mismo patrón que «un filtro validado en UNA sucursal borra otra».
   Antes de meter uno, preguntá qué pasa si dos filas distintas producen el mismo prefijo.
3. ⭐ **Un filtro que QUITA filas de una bandeja necesita su propio detector que las cuente.** No
   alcanza con probar que el filtro «funciona»: hay que medir **cuánto se lleva puesto**.

### Lo que lo vigila desde hoy

`npm run check:cobro-escondido` (`database/scripts/check-cobro-escondido.js`) compara **lo que la
vista publica** contra **lo que la bandeja deja pasar** y nombra la diferencia.
⭐ **Es la única compuerta de esta familia que sale con `exit 1` cuando ENCUENTRA algo** — un cobro
escondido no es una decisión de negocio pendiente, es dinero que nadie puede ver. Su prueba
negativa (`--self-test`) corre el descuento **sin acotar** y exige que esconda MÁS:
`16` (vigente) contra `157` (el defecto). Si los dos dan igual, **lo declara como no medido**, no
lo da por bueno.


---

## 87. ⛔⛔ Un latido escrito por el CONSUMIDOR dice «ok» mientras el dato del productor está atascado — y mi propio detector lo leyó como verde

**Vivido el 2026-10-19. El error es mío: yo elegí dónde va el latido, y escribí el razonamiento al lado.**

### Lo que pasó

La ruta 27 cerró su día, imprimió su ticket —`UA0501-0000017`, `$19,939.00`, dos cortes POS— y
**la venta no aparecía en la suite**. El reporte llegó como «la 27 no aparece», o sea: como un
problema de una camioneta.

No era de una camioneta. La cadena tiene **tres saltos** y el que se rompió no era el que todos
miraban:

```
camioneta → ingest.route_collections_stg      push del .cmd       ✔ corrió 20:01, 25 filas
stg → mart.cobros_ruta                        merge()             ⛔ NO corrió sobre ese lote
mart → analytics.route_collections (prod)     cron cada 10 min    ✔ corría, leía un mart viejo
```

La prueba de que el merge no corrió es que **`stg` seguía lleno**: el merge termina con
`DELETE FROM ingest.route_collections_stg WHERE truck = p_truck`. 27 filas ahí significan que
nadie las consumió. Y los filtros no descartaban nada — **27 de 27 válidas**, cero sin fecha,
cero sin folio.

### Por qué nada avisó, que es la parte que me toca

`ingest.merge_route_collections()` escribe el latido, y en esa función hay un comentario mío:

> ⚠️ El latido va ACÁ y no en el `.cmd`: si lo escribiera el agente, un push que sube cero filas
> igual diría "ok". Escrito por el merge, mide **ENTREGA**.

**Eso es falso, y lo escribí como si fuera la justificación.** Un latido escrito por el merge mide
*«el último merge que corrió, corrió bien»*. No mide entrega: mide **la última vez que el
consumidor se despertó**. Si el productor deja su lote y el consumidor nunca arranca, el latido
conserva el verde del intento anterior y no hay fila nueva que contradiga nada.

Medido ese día: `route_collections_heartbeat` decía `ruta_27 · last_ok 20:01 · 25 filas · ok`
mientras sus 27 filas del 19-oct seguían en `stg`.

⛔ Y arrastró al detector: **`check-camioneta-sin-cobro.js` cruza los dos latidos**
(`route_push_heartbeat` vs `route_collections_heartbeat`) y clasifica `carril_caido` cuando la
venta es fresca y el cobro rancio. Con los dos latidos frescos y el dato atascado **entre** ellos,
la unidad sale sana. El detector no falló por un umbral mal puesto: **falló porque los dos
testigos que compara están del mismo lado del corte.**

### La regla

⭐ **Un latido mide el proceso que lo escribe, nunca el que lo alimenta.** Si el productor deposita
en una bandeja y el consumidor la vacía, el único hecho que prueba entrega es **la bandeja vacía**
— no el sello del consumidor.

Para que un latido mida entrega tiene que incluir, en la misma escritura, **lo que quedó sin
consumir**. Un `rows_pendientes` al lado del `rows_last` habría puesto esto en rojo sin que nadie
mirara.

### El corolario que vale para cualquier carril por bandeja

⚠️ **Toda bandeja intermedia necesita su propio detector de residuo, y ese detector NO puede
depender de que el consumidor corra.** Lo que hay que vigilar no es «¿el consumidor salió bien?»
sino «¿quedó algo que debería haberse ido?». Son preguntas distintas y sólo la segunda se vuelve
roja cuando el consumidor no aparece.

Es el hermano de **§84** —un shipper verde con `rows_affected = 0` puede ser que murió el origen—
girado: acá el origen está vivo, el shipper está verde, y **lo que murió es el escalón del medio**.
En los dos casos el error es el mismo: *se declara sano un tramo midiendo sus puntas*.

### Lo que lo destrabó, y lo que falta

Corriendo `ingest.merge_route_collections('ruta_27')` a mano: `mart` pasó de 17-oct a 19-oct y el
cron de las 20:24 lo levantó solo. En prod quedó `ruta_27 · 19-oct · $19,939.00`, al centavo
contra el ticket.

⛔ **Eso es el parche, no la solución.** Las dos correcciones de fondo, en orden de lo que cuesta
cada una:

1. **Que no haya merge que pueda no correr.** `mart.cobros_ruta` como **vista sobre `stg`**, con el
   dedup adentro. Un paso que no existe no se puede saltar.
2. **Que no haya cron.** El servidor FDW `runner_rutas` **ya existe en prod y tiene CERO tablas
   foráneas** — la tubería estaba puesta y sin usar. Con una tabla foránea sobre
   `mart.cobros_ruta`, `analytics.route_collections` pasa a ser vista y el lag de 10 minutos
   desaparece. Medido: 173 filas, 176 kB, **24 ms** leer la tabla entera, y un solo dependiente
   (`finance.v_caja_movimientos_pendientes`).
3. **Mientras tanto**, el latido lleva `rows_pendientes`.

⚠️ El costo de (2), que es real: la bandeja pasa a depender de que el runner responda. Un runner
caído **da error** en vez de lista vacía — que es lo correcto (error ≠ vacío, ADR-056) pero se ve.
El `connect_timeout=5` del servidor acota el peor caso a 5 segundos.

### 87.1 · Corolario — recrear una MATVISTA desde `psql` la deja en CERO si su fuente filtra por `current_tenant_id()`, y **no da error**

**Vivido el 2026-10-19, en la misma tarde que §87 y por mi mano.**

Al convertir `analytics.route_collections` de tabla a vista (`[CGA-A.22]`) hubo que soltar y
recrear toda su cadena de dependientes. El último escalón es una **matvista**:

```
analytics.route_collections
  → finance.v_caja_movimientos_pendientes
      → analytics.mv_caja_autofill_entidad
```

El script corrió como `kubectl exec ... psql -U postgres`, hizo
`CREATE MATERIALIZED VIEW ... AS <definición capturada viva>`, **terminó con éxito** y la
comprobación imprimió:

```
 autollenado_filas
-------------------
                 0
```

Tenía **285**. Ninguna línea de error, ningún aviso.

⛔ **La causa:** `CREATE MATERIALIZED VIEW` **ejecuta la consulta en ese momento** para poblarse.
La definición lee `finance.v_caja_movimientos_pendientes`, cuyo `WHERE` incluye
`tenant_id = current_tenant_id()`, y esa función es:

```sql
SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
```

Una sesión de `psql` no tiene `app.tenant_id`, así que devuelve `NULL`, el `WHERE` no casa con
nada y la matvista nace **poblada de cero filas** — que no es lo mismo que vacía por falta de
datos, pero se ve exactamente igual.

⚠️ **Y lo que rompe es silencioso y a distancia**: el autollenado de Caja General pasó a contestar
«sin propuesta» para TODA entidad. Nadie se entera por un log: se entera quien captura, un rato
después, cuando la pantalla deja de proponer.

### La regla

⭐ **Toda sentencia que POBLA algo —`CREATE MATERIALIZED VIEW`, `REFRESH`, un `INSERT ... SELECT`
de backfill— corrida fuera de la aplicación necesita fijar el tenant ANTES:**

```sql
SET app.tenant_id = '00000000-0000-0000-0000-00000000d01c';
REFRESH MATERIALIZED VIEW analytics.mv_caja_autofill_entidad;
```

Y **la comprobación no es que el comando haya salido bien: es contar las filas y compararlas con
lo que había**. Un `CREATE` exitoso no dice nada sobre el contenido.

⛔ Esto ya había pasado **y ya estaba escrito**: `[CG.180]` lo documentó cuando esa misma matvista
llegó a producción con cero filas por una migración que leía una vista filtrada por tenant sin
fijarlo —*"misma sesión y mismo instante, sin tenant 0 filas, con tenant 13,302"*—. Lo repetí el
mismo día en que lo cité. **Tener la trampa escrita no alcanza si la lista de verificación del
momento no la incluye**, y por eso queda acá, pegada al procedimiento que la dispara.

⚠️ No es sólo de matvistas: aplica a **cualquier objeto que se llena al crearse** y a cualquier
script de carga. Si el `SELECT` de adentro pasa por una vista con RLS o con filtro por tenant, el
resultado depende de una variable de sesión que nadie puso.

---

## 88. ⛔⛔ `@Throttle({ default: … })` NO limita nada: los tiers se llaman `short`, `medium` y `long`

**Medido el 2026-10-16.** `ThrottlerModule.forRoot` (`apps/api/src/app.module.ts`) declara tres tiers **con nombre**. El guard (`@nestjs/throttler` 6.5) recorre los tiers configurados y, para cada uno, lee la metadata `THROTTLER:LIMIT`+nombre del handler. Un `@Throttle({ default: { limit: 20, ttl: 60_000 } })` guarda `THROTTLER:LIMITdefault`, que **ningún tier lee**: ni error, ni aviso, ni log. El endpoint queda sólo con los topes globales (10/s, 60/10 s, 200/min por IP).

⭐ **Cómo se encontró:** al revisar mi propio PR (el dictado, un servicio de **pago por uso**) contra el código del guard, no contra lo que decía la descripción («20 por minuto»). Un endpoint con un tope que no existe se ve idéntico a uno con tope: la única prueba es mirar la metadata o disparar 21 peticiones.

✅ **Corregido por `[THR.1]` (#424, mergeado el 2026-10-21):** los cuatro endpoints de `libs/commercial/src/lib/commercial-analytics/commercial-analytics.controller.ts` (líneas 929, 1444, 1457 y 1468) pasaron de `default` a `long`, y eso **cambió su comportamiento**: antes no tenían tope y ahora la petición 16.ª (chat del sell-out, 15/min) o la 21.ª (incentivo de ruta, `.xlsx` y `.pdf`, 20/min) por minuto responde 429. Los que ya estaban bien usan `short`/`long` (p. ej. `commercial-catalog-search`: `@Throttle({ long: … })`). ⚠️ **Sin verificar:** que en prod el tope distinga por IP real (detrás del proxy).

**Cómo evitarlo:** el nombre de la clave es el de un tier **configurado** (`short`/`medium`/`long`). Lo vigila la compuerta `npm run check:throttle-names` (pre-push y CI; su prueba negativa es `npm run check:throttle-names:self`) sobre **todo** `apps/` y `libs/`: falla si un `@Throttle` o `@SkipThrottle` usa un tier que `app.module.ts` no configura. El candado previo `libs/service-desk/src/lib/dictado-throttle.spec.ts` sigue vigente para el dictado. **Queda declarado como deuda, con ratchet en el script:** el `@SkipThrottle()` a nivel de clase de 2 controladores de ingesta de checadas (`libs/hr`) equivale a `{ default: true }` y no salta nada; quitarlo cambia la protección de un endpoint público, así que decide RH/seguridad.

## 89. ⛔⛔ Un documento CANCELADO en Kepler deja su aplicación VIVA en `kdm5` — quien suma `kdm5.c13` cuenta dinero que no existe

**Medido en prod el 2026-10-21 (`[CSU.11]`).** El PM reportó un cobro cancelado (`UA0501`, sucursal 06) que seguía contando en Cortes/Sucursales.

### Qué hace Kepler al cancelar

| Dónde | Qué queda |
|---|---|
| Cabecera `kdm1` | `c43 = 'C'` e importe `c16 = 0` |
| Abono en `kdue` | importe 0 |
| **Aplicación en `kdm5`** | **el monto completo** (`c13`) |

Cualquier consulta que sume `kdm5` sin mirar la cabecera cuenta como pagado algo que se canceló.

### Lo que costaba

**854 de 70,478 aplicaciones** son de documentos cancelados (12,804 cabeceras canceladas en `kdm1`):

| Dónde pegaba | Qué cambia |
|---|---|
| Cortes/Sucursales, octubre | cobrado inflado **$171,986.56** (14 cobros). Varios cortes aparecían **sobrecobrados**: el cobro cancelado más el que lo reemplazó |
| Cartera abierta (`erp_receivable_documents`) | saldo subestimado **$165,615.07** en 21 documentos |
| Facturas (`erp_receivable_doc`) | **13 salían «pagadas» sin estarlo** (6 `D-13`, 7 `D-8`) |
| Proveedores (pagos `X-D` a entradas) | **$13.3 M** de aplicaciones canceladas — rastreo pendiente por pantalla |

### Por qué se repetía

Ya se había corregido **tres veces**, cada consumidor con su propio filtro: `income_bridge_src`, `erp_collections` y el `LATERAL` de `v_route_credit_sales`. Este último lo aplicaba a la **fecha** del cobro y **no al monto**: el `sum(m.c13)` seguía contando el cancelado. Cada consumidor nuevo tenía que acordarse, y el siguiente no se acordaba.

### La regla

- Las aplicaciones se leen de **`analytics.kepler_kdm5_vigente`**: mismas columnas que `kdm5`, sin las de documentos cancelados. La cabecera se busca por la llave de `kdm1` del documento dueño (`sucursal = c1`), sin índice nuevo.
- Se migra un consumidor **cambiando sólo el nombre de la tabla**.
- **`check:kdm5-vigente`** (en el `pre-push`) pone rojo leer `kepler_ods.kdm5` crudo en `apps/`, `libs/` o en una migración nueva.
- `--db` revisa el **catálogo**, porque una vista recreada desde `pg_get_viewdef` no deja texto en el repo.
- Un documento cuya cabecera **no** está en el ODS se conserva: no se sabe si está cancelado, y quitarlo sería inventar.

⚠️ **El caso reportado no era el folio que decía la nota.** En el ODS no hay ningún `UA0501-0000076` cancelado: está activo en las 8 sucursales. En la 06, el corte `UD2301-0000033` tiene el `…075` **cancelado** ($10,962.00) junto al `…076` vivo ($1,867.00). Antes de corregir un folio, se busca el patrón.

**La otra mitad: la CABECERA (`[CSU.12]`, medido el mismo día).** Que Kepler ponga `c16 = 0` en la cabecera cancelada **no basta**. Lo que no viene de `c16` sigue vivo:
- el **descuento `c84`** de un pago cancelado: $1.45 M en el pronto pago;
- un **importe contable** agregado de otra tabla: $3.18 M en `expense_documents`;
- las **líneas** de `kdm2`.

Toda vista que lee `kdm1` con dinero filtra `btrim(coalesce(c43,'')) <> 'C'`. `check:kdm5-vigente:db` lista las que no, con las excepciones declaradas (el ticket POS U-D-10, donde `c43` no es señal).

## 90. ⛔ `styleClass` en `p-inputicon` dibuja una lupa de 0 px, y `track i` sobre un esqueleto repite la llave (NG0955)

**Medido el 2026-10-21 (`[CSU.13]` → `[CSU.15]`).** Dos defectos de plantilla sin error de build, sin typecheck rojo y sin ninguna compuerta que los viera. Salieron al abrir Cortes en un navegador real y estaban copiados en todo `apps/view`.

### 1 · `styleClass` en `p-inputicon` y `p-iconfield`

En PrimeNG 22.0.6 los dos componentes tienen una sola entrada, `hostName`. **No tienen `styleClass`**, así que Angular lo emite como atributo HTML muerto (`styleclass="pi pi-search"`):

| Componente | Qué se pierde | Cuántos había |
|---|---|---|
| `<p-inputicon styleClass="pi pi-search" />` | el ícono ES la clase: **lupa de 0 px** | 36 |
| `<p-iconfield styleClass="cp-search">` | la clase del buscador: su `min-width` nunca llegó | 28 |

Medido en `/compras/proveedores`: lupa de 0 px y buscador con `min-width: 0px`. Con la clase puesta, la lupa mide 14 px con su glifo y el buscador los 16rem que pedía `.cp-search`.

**El arreglo es `class=` estático.** Angular lo conserva junto a la clase que pone el host, medido en Ventas al detalle: `class="pi pi-search p-inputicon"`, 14 px. Meter un `<i>` adentro también funciona, pero no hace falta.

⚠️ La primera explicación (CSU.13) decía que PrimeNG «pisa el `class`». Era falsa y se corrigió midiendo: ver `ONBOARDING.md` §8.0b punto 59.

### 2 · `track i` sobre `Array.from({ length: N })`

`Array.from({ length: 8 })` sin mapeador da ocho `undefined`. Con `@for (i of skel; track i)` las ocho filas tienen la misma llave: Angular escribe **NG0955** en la consola cada vez que aparece el esqueleto y deja de saber qué fila es cuál. Lo mismo pasa con `new Array(8)` y con `new Array(8).fill(0)`.

**El arreglo es `track $index`**: el esqueleto no tiene identidad, su posición sí. Un literal con valores distintos (`[0, 1, 2]`) está bien.

### La regla

- `check:primeng` tiene `p-inputicon` y `p-iconfield` en `SIN_STYLECLASS`, con **techo 0**.
- `check:track` (en el `pre-push`) marca cualquier `@for` cuya llave sea el elemento de un arreglo de relleno. Su prueba negativa es `npm run check:track:self`.
- Las dos se probaron contra el `main` sin barrer: rojas con 36 + 28 y 28, los números del inventario.

## 91. ⛔ Seis trampas de HERRAMIENTA que no avisan — y las seis cobraron en el ciclo de Caducidades (2026-10-16)

Ninguna es del producto: son de las herramientas con las que se arma, se prueba y se empuja. Las seis **fallan en silencio o con un error que apunta a otro lado**; la primera se vio porque un diff salió con 7,706 líneas de más.

### 1. `String.replace(a, texto)` interpreta `$'`, `$&` y `` $` `` dentro de `texto`

La entrada del CHANGELOG citaba `'^[0-9]{2}$'`. El `$'` se leyó como «inserta lo que sigue al texto reemplazado» y pegó **media copia del archivo**: el parche del CHANGELOG pasó de ~25 a **+7,706 líneas** sin ningún error. **Usa una función:** `s.replace(a, () => texto)`. Y mira siempre `git diff --stat` antes de dar por bueno un script de edición: el tamaño del diff es la alarma.

### 2. Knex `groupBy(trx.raw(...), 'w.name')` descarta los argumentos que siguen a un `raw`

El SQL salió sin `w.name` en el `GROUP BY` y Postgres respondió `42803 column "w.name" must appear in the GROUP BY clause`. Con `groupBy('r.review_date', trx.raw(...), 'w.name')` (el `raw` no primero) sí funcionaba, así que parecía correcto. **Usa `groupByRaw('<expresión>, w.name')`** o pon los nombres de columna antes del `raw`. Un doble de Knex no lo ve: sólo una base real (punto 36 de `ONBOARDING.md` §8.0b).

### 3. Los blobs de git son LF y el árbol de trabajo está en CRLF (`core.autocrlf=true`)

Al meter un archivo del disco tal cual en un blob (`hash-object`) o en `git merge-file`, **todo el archivo** aparece cambiado y la fusión marca conflictos de archivo entero aunque sólo cambiaste 10 líneas. **Normaliza a LF** (`texto.split('\r\n').join('\n')`) antes de usarlo, y compara siempre contenido normalizado.

### 4. Git Bash convierte `origen/rama:ruta` en una ruta de Windows

`git show origin/main:.github/workflows/ci.yml` falla con `ambiguous argument 'origin\main;.github\workflows\ci.yml'` porque MSYS reescribe el argumento. **Prefija `MSYS_NO_PATHCONV=1`** (o usa la herramienta de archivos). El mensaje apunta a «revisión desconocida», no al shell.

### 5. Un `console.warn('NO MEDIDO')` al tope de un spec que se salta NO se imprime

Las pruebas `*-real.spec.ts` avisan con `console.warn` cuando falta la variable de la base y se saltan; en vitest 4.1.11 con el reporter por defecto la corrida sólo muestra `7 skipped`, **sin la advertencia**. El «se salta declarándolo» del código no llega a quien corre las pruebas. Mientras no cambie el reporter, la declaración vive en la **descripción del PR** y en el título del `describe`; no confíes en el `warn`.

### 6. Las barras invertidas de una expresión regular en un heredoc o en `node -e` se «colapsan»

`/\\\|/g` escrito en un heredoc llegó al archivo como `/\\|/g` (barra **o** vacío): la expresión casaba con la cadena vacía y el script insertó `|` entre cada letra («`|L|o|g|`»). Costó cuatro tropiezos en una tarde. **Escribe los scripts con la herramienta de archivos, no con heredoc ni `node -e`**, y para una barra invertida usa `String.fromCharCode(92)` en lugar de escapes (complementa el punto 16 de `ONBOARDING.md` §8.0b, que ya prohíbe `node -e` con acentos graves).

### La regla

**Un script que edita archivos o arma commits se valida por su RESULTADO, no por su código:** el tamaño del diff (`--stat`), una prueba negativa que fuerce el rojo, y comparar contra lo esperado (aquí: reproducir **exactamente** el índice de `03_LOG_REVISIONES.md` antes de usar mi generador sobre uno nuevo). Si el resultado no tiene la forma esperada, el error está en la herramienta antes que en el contenido.

## 92. ⛔ Un índice de EXPRESIÓN sin `ANALYZE` no existe para el planificador — y la prueba que apaga `enable_seqscan` no lo ve

### Lo que pasó (2026-10-30)

Las migraciones de CP.9.3 crearon nueve índices sobre `upper(btrim(uuid))` y parecidas en la réplica de ContPAQi, que ya estaba cargada. Las tablas tenían estadísticas de sus COLUMNAS (autovacuum las analizó después de la carga), pero no de la EXPRESIÓN: ésas sólo las junta un `ANALYZE` corrido **después** de crear el índice. Sin ellas, Postgres estima cualquier igualdad sobre la expresión con la selectividad por defecto, **el 0.5 % de la tabla**: para un UUID con 4 asociaciones estimaba **4,999** (el 0.5 % de 999,786), y la consulta del dictamen tardaba **~9 s** recorriendo `ct_asoccfdis` y `ct_movimientospoliza` enteras. Autovacuum no lo arregla: re-analiza cuando cambia el 10 % de las filas, y una réplica casi no cambia. Con el `ANALYZE` (2026-10-31): estima 3 donde hay 4, y la consulta bajó a ~100–250 ms.

### Por qué la prueba no lo vio

La prueba de la migración hacía `SET LOCAL enable_seqscan = off` y comprobaba que el plan nombrara el índice. Eso prueba que el índice **se puede** usar, no que el planificador lo **elige**: lo forzaba con o sin estadísticas. Y con siete filas sintéticas cualquier plan es instantáneo.

### La regla

- **Migración que crea un índice de expresión sobre una tabla con datos → `ANALYZE` de esa tabla en la misma migración.** Si ya se aplicó sin él, el `ANALYZE` va por `pgprod.sh`, no en una migración nueva: una migración que no crea objetos, `ops/prod/compuerta-migraciones.sh` la ve `NO_MEDIDO` y **frena el despliegue de todos**.
- **La prueba de un índice mira el plan NATURAL**, con filas suficientes y las estadísticas como quedarían en prod, y empieza con un **control de respuesta conocida**: sin estadísticas de la expresión, el UUID se estima en el 0.5 % exacto de la tabla. Si el control no da, la prueba no reproduce el caso.
- `analyzeIndicesSinEstadisticas` (`database/importers/lib/analyze-if-stale.js`) los encuentra y los analiza; la réplica de ContPAQi la corre en cada vuelta que escribe. ⛔ Un `ANALYZE` sin permiso **no falla**: avisa y se salta la tabla. Por eso la función devuelve lo que sigue pendiente.
- Para ver si una expresión tiene estadísticas: `SELECT * FROM pg_stats WHERE tablename = '<nombre del ÍNDICE>'`. Aparecen con el nombre del índice, no con el de la tabla. ⛔ **Sólo las ve el dueño de la tabla o un superusuario**: desde otro rol salen 0 filas aunque existan (desde `edgar`, 0 de 9 con las nueve ya puestas). Desde un rol de lectura, la prueba es la estimación de `EXPLAIN`.

---

## 93. ⛔ `/api/health` en verde con la suite en blanco: el 404 que la CDN guarda durante un despliegue

### Lo que pasó (2026-11-10)

Yurécuaro y 8 Esquinas abrieron la suite **en blanco** durante horas. Producción estaba sana: `/api/health` contestaba, los pods corrían, la base respondía, el túnel sin un error. Desde la oficina todo funcionaba. Lo que fallaba era **un archivo**: `main-FXZ7HISR.js` daba **404** a esas sucursales y **200** desde la oficina y desde tres caminos de red distintos.

**Nadie se equivocó.** Producción corre en **dos copias** y un despliegue las cambia de a una, así que durante un minuto conviven las dos versiones detrás del mismo NodePort. En esa ventana un navegador recibió el `index.html` **nuevo** —que se sirve `no-store`, siempre fresco, y por eso siempre nombra el bundle más nuevo— y pidió ese bundle a la copia **vieja**, que todavía no lo tenía: 404.

Cloudflare **guardó ese 404**. Los bundles se declaran `public, max-age=31536000, immutable` —correcto, porque llevan su huella en el nombre— así que el borde lo repartió durante días. La oficina no se enteró porque **no pasa por Cloudflare**: resuelve por la LAN.

### Por qué costó una mañana diagnosticarlo

- **`/api/health` estuvo VERDE todo el tiempo.** Mide que la API conteste, no que la aplicación se pueda abrir. Son preguntas distintas y nadie hacía la segunda.
- **La caché del borde es POR NODO.** El nodo que atiende a Michoacán tenía el 404; el de la oficina no. Medir desde la oficina da verde **siempre**, y ese verde no dice nada sobre la sucursal.
- Se descartaron en orden, y los cuatro primeros fueron **equivocados**: caché del navegador (falla también en privado), service worker (idem), navegador viejo (era Chrome 157), y de nuevo Cloudflare —abandonado por leer mal un "solo uno"—. ⭐ **Lo que lo resolvió fue la consola del navegador de la sucursal**, que lo dijo en un renglón: `GET …/main-FXZ7HISR.js 404`. Se pidió al cuarto intento y debió ser lo primero.
- ⛔ **El auto-rescate `[RES.5]` no podía ganar**: limpia el estado LOCAL y recarga. Acá lo roto está río arriba, así que la recarga vuelve a pedir la misma dirección. Peor: se marca «ya intenté» y se rinde, dejando la pantalla en blanco para siempre.

### La regla

- **Una sucursal en blanco NO se diagnostica desde la oficina.** Lo primero que se pide es la **consola del navegador de esa máquina** (`F12` → Console → `F5`) y la **dirección literal de la barra**. Todo lo demás es adivinar.
- **Prueba de un clic que parte el problema en dos**, y no necesita saber nada: que abran `https://interno.megadulcessuite.com/api/health` y `https://megadulcessuite.com/api/health`. Si las dos dan texto, la red está bien y el problema es la app o el navegador; si fallan, es red.
- **`npm run check:suite-publica`** (`scripts/check-suite-publica.js`) abre el `index.html` por el origen real, lee qué archivos declara, saca los trozos que importa el bundle y comprueba que **todos** contesten 200 — 3 directos + 324 trozos el día que se escribió. Trae prueba negativa (`:self`, 6 casos). ⛔ **Mide el nodo de la CDN que te atiende a VOS**: verde acá no descarta una plaza rota.
- **`[RES.6]`** (inline en `apps/view/src/index.html`): si un `<script>` no carga, lo vuelve a pedir **con un parámetro único** —otra entrada en el borde, así que la petición llega al origen—. Una vez por archivo, nunca dos. No arregla la causa: es la red.
- ⭐ **La cura de raíz es purgar la CDN al terminar cada despliegue.** Hace falta un token de Cloudflare con permiso `Cache Purge`; los dos que existen (`CLOUDFLARE_DNS_API_TOKEN` para los certificados, `CLOUDFLARE_TUNNEL_TOKEN` para el túnel) **no sirven** para eso.
- ⭐⭐ **Volvió a pasar el 2026-11-24** (`chunk-26e3Lv6b.js`, la lista de Cotizaciones; el aviso «Hay una actualización lista» y recargar no sacaba a nadie, porque un trozo cargado con `import()` no lo cubre `[RES.6]`). **Y la mitad de la causa era NUESTRA:** los tres `nginx.conf` ponían `add_header Cache-Control "public, max-age=31536000, immutable" always;` — el `always` manda la marca **también en el 404**, y con eso Cloudflare guarda el «no existe» por un año. Desde `[COT.56.1]` la marca sale de un `map $status`: 200/206/304 → el año; **cualquier error → `no-store`**. Probado con un nginx 1.27 desechable en `md`: nueva → 404 `no-store`; la de antes → 404 `immutable` (la negativa). Con eso la carrera del despliegue puede seguir dando un 404 en ese minuto, pero ya no queda guardado. ⛔ Lo que ya está guardado **no se va solo**: se purga en el panel de Cloudflare.
- ⛔ **Abrir la Suite por la IP y HTTP plano da una pantalla en blanco SIN un solo error visible**, y no es culpa del navegador de quien mira. Prod manda `Content-Security-Policy: … upgrade-insecure-requests`, así que el navegador pide `main-*.js`, el CSS, el logo y el manifiesto por `https://192.168.0.222:30080` —donde no hay TLS— y los nueve fallan con `ERR_SSL_PROTOCOL_ERROR`. El HTML sí llega (HTTP 200, 26,479 bytes): por eso el título dice «Mega Dulces» y el cuerpo queda vacío. Medido el 2026-12-11 en Chrome **y en un Playwright recién abierto**, que no tiene HSTS ni preferencias: **descartar «es mi navegador» exige un navegador limpio, no un segundo intento en el mismo.** ⭐ La entrada de la gente es `https://interno.megadulcessuite.com`, nunca la IP; la IP con HTTP sirve para `/api/health`, que es JSON y no pide subrecursos — por eso el testigo de despliegue de `CLAUDE.md` **sí** funciona ahí y la pantalla no.
- ⭐⭐ **Las plazas no deberían pasar por Cloudflare.** `interno.megadulcessuite.com` tiene un registro A público que apunta a `192.168.0.222`, certificado válido, y sondeado en sep-2026 resuelve desde los 8 routers de plaza sin tocar nada. Medido el 2026-11-10: sirve la misma versión, 327/327 archivos, sin `cf-ray`. ⚠️ Sólo funciona **adentro**: una laptop que sale de la red deja de resolverlo, y cambiar de dominio obliga a iniciar sesión otra vez.

## 94. ⛔⛔ Una prueba escrita en el Kepler vivo es un documento REAL: la sucursal la ejerce en minutos y la Suite ya no la puede deshacer

### Lo que pasó (2026-11-19, `[PGP.122]`, canario en Zamora Centro)

Para probar de punta a punta la solicitud de gasto escrita por la Suite, se pidió una solicitud de
prueba («pido yo, firma otro, y se cancela»). La Suite la escribió bien: `X-A-15` `0000091`, estado
`A`, marca `SUITE SG-…`, contador `KFXA1501.05` en 92, todo como Kepler. **El defecto no fue de
código.**

La prueba tenía **cara de gasto verdadero**: $4,000.00, acreedor `GNFB002`, concepto «BONO
CUBRIMIENTO VENTAS MES». Y lo que la Suite escribe en Kepler **nace autorizado**, que en Kepler
quiere decir **«listo para ejercer»**. A las 11:18 se escribió; a las 11:22 el usuario `61` de la
sucursal capturó el `X-A-10` `0000086` por $4,000.00 ligado a ella (`15/0000091`), y la solicitud
pasó a `F`. **Cuatro minutos.** Nadie en la sucursal sabía que era prueba, ni tenía cómo saberlo.

Desde ese momento la Suite ya no la puede cancelar: la regla de Kepler (DS40, la misma que respeta
la Suite) no deja cancelar una solicitud con gasto vivo, y «Cancela gasto CFDI» desde la Suite
todavía no existe. Deshacerlo quedó en manos de personas, en Kepler: primero cancelar el gasto
`0000086`, después la solicitud `0000091`.

### Por qué pasó

- **En un ERP vivo no hay «modo prueba».** Un documento escrito en Kepler es indistinguible de uno
  real para quien lo ve en su pantalla. La marca `SUITE SG-…` dice **quién lo escribió**, no que
  sea de mentira.
- **«Se escribe y luego se cancela» supone que nadie actúa en medio.** La ventana para deshacer
  dura lo que la sucursal tarde en aplicar, y la sucursal trabaja rápido, que es lo que se quiere.
- **La prueba parecía verdadera a propósito**, para que el recorrido fuera realista. Ese realismo
  es justo lo que la hizo ejecutable.

### La regla

- ⛔⛔ **Nunca se prueba escribiendo en el Kepler vivo.** Para probar hay dos carriles, y ninguno
  deja rastro:
  - el **ensayo con `ROLLBACK`** ([`ops/prod/ensayo-pago-kepler/`](../ops/prod/ensayo-pago-kepler/README.md)):
    corre el adaptador real contra Kepler y termina sin escribir;
  - la **prueba con ventana del navegador** (`e2e/solicitud-gasto/`): pantalla de prod contra una
    API sintética, sin que nada salga del navegador (`salieron: []`).
- ⭐ **El canario de un carril que escribe en Kepler se hace con un documento VERDADERO**: el gasto
  que la sucursal iba a capturar de todos modos, avisando a esa persona. Si sale mal, se corrige
  como cualquier documento real, y no hay nada que esconder.
- ⭐ **Antes de prender una escritura, preguntar qué hace la sucursal con el documento en cuanto
  aparece.** Si lo ejerce (aplica, paga, surte), la ventana para deshacer es de minutos y la Suite
  tiene que poder deshacer lo que sigue (aquí, «Cancela gasto CFDI»), o no se escribe nada de
  prueba.
- Si de todas formas hace falta un documento de prueba en Kepler (decisión de Edgar, con nombre y
  fecha): **se avisa antes a la sucursal**, el concepto dice `PRUEBA — NO EJERCER` y el importe es
  simbólico ($1.00). Un concepto creíble es una invitación a ejercerlo.

### Deshacerlo en Kepler enseñó tres cosas más (medido en `md.kdm1` de Zamora Centro, 2026-11-19)

1. **Kepler NO revisa el gasto vivo al cancelar una solicitud: es su regla, no un permiso.** Medido
   en `md.kdm1` de las 9 sucursales el mismo día: **43 solicitudes canceladas con su gasto todavía
   vivo** (`X-A-10` en `N` con saldo), en 4 sucursales y por 6 usuarios distintos (`0FINSC`,
   `0SISTEMAS`, `0TESORERIA`, `61`, `82`, `MD`), entre nov-2025 y nov-2026: **$159,794.54 en
   gastos colgando de una solicitud cancelada**, 38 de ellos en la 00. La premisa DS40 («sólo A o N,
   sin gasto vivo, igual que Kepler») es falsa en su segunda mitad: **la Suite es más estricta que
   Kepler, y a propósito** — cancelar la solicitud con el gasto vivo deja exactamente esos huérfanos.
   (Un `X-A-10` nunca aparece en `F`: su «vivo» es `N` con saldo.)
2. ⛔ **Cancelar el gasto REVIVE la solicitud.** Al cancelar el `X-A-10` `0000086` (15:04), Kepler
   le devolvió el saldo a la `0000091` y la regresó a `A` con $4,000.00 disponibles, **aunque ya
   estaba en `C`**. Una solicitud cancelada volvió a quedar ejercible sin que nadie lo pidiera.
   Se cerró cancelándola otra vez (15:06).

3. ⛔ **Kepler BORRA los renglones (`kdm6`) al cancelar, y el ODS los conserva.** En el Kepler vivo
   de la 05 (el único donde `kepler_push` puede leer `kdm6`): **31 de 31** `X-A-15`/`X-A-10`
   canceladas sin renglones y **148 de 148** vivas con renglones; los contadores de la tabla marcaron
   el `DELETE` al minuto de cada cancelación (13:41 y 15:04). `kepler_ods.kdm6` todavía tiene los
   renglones de `0000091` y `0000086`: es el §22 (el ODS no ve los `DELETE`). La F3 se había
   construido sobre «los renglones se conservan, 364 de 364», **medido en el ODS: un artefacto**. La
   cancelación de la Suite dejaba vivos renglones que Kepler borra; `[PGP.122.8]` la corrige
   (borra exactamente los leídos y guarda su foto en la bitácora). **Toda pregunta «¿Kepler conserva
   o borra?» se mide en el Kepler vivo o en sus contadores, nunca en el ODS.** Y quien sume
   `kepler_ods.kdm6` sin cruzar el estado de `kdm1` cuenta como vivos los renglones de documentos
   cancelados.

**El orden para deshacer es siempre: primero el gasto (`Cancela gasto CFDI`), después la solicitud
(`Cancela sol gasto`), y al final leer los dos en `C`.** Cuando la Suite tenga «Cancela gasto CFDI»,
tiene que cancelar la solicitud en el mismo acto o, como mínimo, releerla después: si no, deja
dinero autorizado vivo.

## 95. ⛔⛔ Un pago a proveedor no se arregla por caso: se mide el cuadre de los libros, o el pago doble pasa entre los arreglos

### Lo que pasó (2026-11-23, `[PGP.197]`, anexo CL)

Entre el 26-oct y el 22-nov el Calendario de Pagos recibió más de veinte arreglos, cada uno correcto para el caso que lo
pidió (pagos atrasados, notas de crédito, liberación, reprogramar, partir en transferencias). Aun así, una factura de
CD031 se pagó **dos veces**: el 9-nov Tesorería la pagó y la capturó en Kepler, el pago del Calendario de ese día se
**canceló** aunque el dinero ya había salido, la factura volvió a quedar «por pagar» y el 13-nov el Calendario la pagó
otra vez. Las dos transferencias están en la descarga del banco, al mismo beneficiario.

Ningún arreglo lo vio porque la factura era una **obligación capturada** (`supplier_payable`) y todo lo que comparaba
contra Kepler miraba sólo la factura **derivada** (`kepler_payable`). Cuando se buscó **por regla y no por caso**,
apareció en un día: 16 pagos cancelados con su dinero ya fuera (dos más de ellos, pagos dobles: CH001 y CF005); la misma
factura capturada en CEDIS y en la sucursal («espejo»), con una copia pagada y la otra abierta; cheques cobrados que
seguían «pendientes»; un pago de Effem que salió en dos SPEI y seguía «pendiente», listo para pagarse otra vez; y que
más de una cuarta parte de lo «vencido» era deuda financiera, no de proveedores.

### Por qué pasó

- **Cada reporte se atendió como un caso.** El arreglo cerraba el síntoma; nadie preguntó si los libros del pago
  (Calendario, Kepler, banco, SAT) cuadran entre sí.
- **Dos caminos al mismo hecho y la regla en uno solo.** Derivada y capturada son la misma deuda; transferencia, cheque y
  efectivo, el mismo pago; Suite y Tesorería escriben en el mismo Kepler.
- **Los caminos de vuelta no tenían guarda.** Cancelar, reprogramar y liberar devuelven la factura a «por pagar» sin
  mirar si el dinero ya salió.
- **Los testigos no se midieron, ni para creerles ni para sospechar de ellos.** El testigo «salió del banco» cuenta un
  SPEI devuelto como pago y no reconoce un pago partido en dos transferencias. Y al revés: en el mismo análisis se afirmó
  que el Excel del banco tenía renglones repetidos y que un SPEI grande no tenía explicación; medido, el Excel era
  copia fiel (los pares eran devoluciones) y el SPEI era la mitad del pago de Effem, con el folio de la factura en la
  referencia.
- **Un motivo de rechazo se contó como diagnóstico.** «Kepler ya la tiene saldada» era tres cosas distintas.

### La regla

- ⛔⛔ **Ante cualquier reporte de pagos, primero el cuadre**: correr las reglas del
  [anexo CL](IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CUADRE_DE_LIBROS.md) §2 sobre todo el universo; el caso reportado es una
  fila más. El arreglo se diseña para la regla que se rompe, no para la fila.
- ⭐ **Uno a uno y con control negativo:** cada salida explica un solo pago (por cuenta y por rango), y cada cruce por
  importe se repite con +$100 o con la fecha corrida.
- ⭐ **Toda regla nueva se recorre en todos los caminos** (derivada/capturada, transferencia/cheque/efectivo,
  Suite/Tesorería) **y en los de vuelta** (cancelar, reprogramar, liberar, partir, cancelar en Kepler).
- ⭐ **Antes de afirmar, la calidad del testigo:** qué cubre, desde cuándo, qué devuelve y qué parte (anexo CL §4). Una
  salida con su devolución no es un pago; dos salidas con la misma referencia pueden ser un solo pago.
- ⭐ **Una afirmación hecha sin la medición completa se corrige en voz alta en cuanto se mide.**

## 96. ⛔⛔ Todo monto dice si lleva impuestos: una cifra sin base hace dudar del cobro y hace comprar de más

### Lo que pasó (2026-11-26/27, `[PQ.161]`–`[PQ.165]`)

Edgar abrió la OC 00-0007505 en `/compras/oc-abiertas` y preguntó *«¿no se está aplicando doble vez el IVA?»*. La
pantalla mostraba un total de $202,496.92 y, abajo, «esperado $175,767». No había IVA doble: el total de Kepler
(`kdm1.c16`) lleva IVA e IEPS, los renglones (`kdm2.c13`) no, y el «esperado» era el total **con** IVA × la
probabilidad de que llegue (86.8 %), que **por casualidad** se parecía al subtotal **sin** IVA ($174,566.29). Ninguna de
las tres cifras decía su base.

Al inventariar el flujo cifra por cifra apareció lo grave: el **pedido** —donde se decide cuánto comprar— valuaba todo
**sin** impuestos, mientras la OC, la deuda con el proveedor y la venta iban **con** ellos. Edgar: *«se paga con
impuestos; lo correcto es siempre agregar los impuestos desde que se genera la compra, para no sobrecomprar»*, y luego
*«todo es con impuestos»*.

### Por qué pasó

- **Cada pantalla heredó la base de su fuente** sin decirla: Kepler guarda el renglón sin impuestos y el documento con
  ellos; el plan de reabasto, sin; la venta, con y a precio. Juntas en una pantalla, se suman y se comparan como si fueran
  lo mismo.
- **La diferencia no se ve a ojo.** No es «+16 %»: el 71.5 % del valor comprado lleva sólo IEPS 8 % y nada de IVA; el
  pedido sube ~8.6 % en promedio. Un número 8 % más bajo parece correcto.
- **Había una columna que parecía la respuesta y no lo era.** `catalog.products.iva_purchase_rate` es una tabla copiada
  que discrepaba de Kepler en 349 productos (más 3,170 vacíos). La tasa verdadera es la ficha `kepler_ods.kdii`
  (`c18` IVA, `c19` IEPS, en negativo): reproduce el `c16` de 3,381 de 3,381 OC sin descuento de encabezado.
- **Tres cifras mal calculadas se escondían detrás de la falta de rótulo:** el «Sugerido» del ciclo caía a
  `cost_with_tax` (con impuestos) dentro de una suma sin impuestos; la rotación del post-mortem divide venta con IVA
  entre compra sin IVA; «este producto %» dividía sin entre con.

### La regla

- ⛔⛔ **Toda cifra de dinero que se publica dice su base**: «con IVA», «sin IVA», «con impuestos» (IVA + IEPS) o
  «a precio». En el encabezado, en la bajada del KPI o en su `title`. Lo hace cumplir `npm run check:montos`
  (`scripts/check-monto-con-base.js`, en el `pre-push`; `:self` con su prueba negativa). Nació con 479 montos sin base
  sellados como deuda en 181 archivos; frena lo NUEVO.
- ⛔ **El dinero de una compra se muestra con impuestos, desde el pedido** (decisión de Edgar, 2026-11-27): con la
  fórmula de Kepler — total = Σ importe × (1 + IVA% + IEPS%), sin IVA sobre el IEPS — y la tasa de la ficha `kdii` del
  almacén (o de CEDIS). Primitivos: `conImpuestos`/`tasaImpuestos` en `libs/contracts` y `JOIN_IMP`/`FACTOR_IMP`
  en `commercial-replenishment.service.ts`.
- ⛔ **Lo que se GUARDA no cambia de base**: `unit_cost`, `line_cost` y `total_cost` de la requisición, y el renglón
  de Kepler, van sin impuestos porque así los escribe Kepler. Cuando una pantalla necesita las dos, viajan dos campos
  (`unit_cost` / `unit_cost_ci`); nunca se cambia el significado del que se guarda (una prueba lo cuida con su
  mutante).
- ⭐ **Antes de rotular, se mide la base** contra su fuente; el rótulo no se adivina. Una columna cuyo nombre dice
  «tax» no es la tasa: se arbitra contra un documento real.
- ⭐ **Al sumar o dividir dos montos, primero se pregunta si comparten base** (con/sin impuestos, a costo/a precio). Si
  no, la cifra está mal aunque el rótulo diga la verdad.
- ⛔ **Toda cantidad de mercancía dice su unidad** (cajas, piezas, paquetes, kg). Lo hace cumplir `npm run check:unidades`
  (`scripts/check-cantidad-con-unidad.js`, 119 sellados). *Caso (`[PQ.166]`/`[PQ.167]`): el Excel de la requisición rotulaba
  «Piezas» lo que eran cajas, y «Existencia» va en cajas en la ficha de la requisición y en piezas en `/compras/hallazgos`.*
- ⭐ **Un respaldo de `COALESCE` no puede cambiar la base ni la unidad.** `COALESCE(cost_with_tax, cost_base, 0)` mezclaba con y
  sin impuestos, por pieza y por bulto, y publicaba $0 (456 hallazgos); la «Venta/mes» caía al COSTO cuando faltaba el markup
  (2,138 productos). Si falta el dato de la base buena, se declara (`NULL` + «sin costo»), no se sustituye por otro.

---

## 97. ⛔ `CREATE OR REPLACE VIEW` sólo deja AGREGAR columnas al final — y un medidor que filtra por viewport absuelve lo que nadie ve

Dos trampas distintas, las dos medidas el **2026-11-27** en la fase RD, y las dos del mismo tipo:
**la herramienta hace algo más estrecho de lo que su nombre promete.**

### 97.1 La vista: las columnas nuevas van al final, siempre

`CREATE OR REPLACE VIEW` **no puede** insertar una columna en medio, ni renombrar, ni reordenar.
Sólo **agregar al final**. Y el error no dice «no puedo reordenar»: dice que querés **renombrar**,
porque Postgres compara posición por posición.

```
ERROR: cannot change name of view column "carga_truncada" to "dias_habiles_despues"
```

El cambio real era **agregar dos columnas** a `analytics.v_rd_dia_cobertura`. Se habían puesto en
el lugar donde se leían mejor —junto a lo que explican— y eso bastó para tirar la migración.

- ⭐ **El arreglo es de una línea**: las columnas nuevas, al final del `SELECT`, con un comentario
  que diga por qué están ahí. Si de verdad hacen falta en medio, es `DROP VIEW` + `CREATE`, y
  entonces **los `GRANT` no sobreviven**: hay que registrar la ACL antes y verificarla después.
- ⭐⭐ **Lo que se midió en vez de suponerlo**: antes de reaplicar, se comprobó que el fallo **no
  dejó nada a medias** —la migración corre en transacción, así que la tabla quedó sin las columnas,
  la vista sin ellas y `knex_migrations` sin la fila—. Suponer «algo a medias» lleva a escribir una
  limpieza que es lo único que de verdad rompe algo.

### 97.2 El medidor: filtrar por «lo visible» es filtrar por «lo que ya se sabe que está bien»

El instrumento de contraste de la skill `auditoria-diseno` descarta lo que no está dentro de la
ventana (`r.top < innerHeight && r.bottom > 0`). Es razonable —mide lo que se ve— y aun así
**oculta justo lo que hay que encontrar**: en `/comercial/comisiones` devolvió **1** texto bajo el
piso; midiendo el módulo entero son **2**, y el peor (**2.15:1**, los días trabajados) estaba
**debajo del pliegue**.

- ⛔ **Un medidor de accesibilidad que filtra por viewport absuelve lo que nadie ve.** El contraste
  se mide sobre **todo el componente**; «visible» para esto significa pintado
  (`width > 0 && height > 0 && visibility !== 'hidden'`), no «dentro de la ventana».
- ⭐ El mismo filo, al revés, para la **carga**: ahí sí interesa sólo la primera pantalla, porque
  la pregunta es qué abruma al abrir. **Son dos preguntas distintas y necesitan dos recortes
  distintos**; usar uno para las dos es lo que produjo el número que faltaba.

## 98. ⛔ Una compuerta de trinquete no se mide con `grep`: el número que decide es el del script

`check:cascada` congela la deuda de `::ng-deep` y `!important` en un sello (hoy 580 / 1092) y se
pone roja si sube. Medirla con `grep -c` **da un número distinto al que decide**, y el error corre
para los dos lados.

**Lo medido el 2026-11-28**, en `comercial-inventory-count.component.ts`, con dos sesiones mirando
el mismo archivo: `grep -c 'ng-deep'` daba **17** contra los **16** de `HEAD`, o sea un `+1` que
parecía deuda nueva. Ese `+1` era un `::ng-deep` **escrito dentro de un comentario** —precisamente
el comentario que explicaba por qué la regla NO lo usa, con la cuenta de especificidad:
`.ic-terminar` va en el `<button>` de esa misma plantilla, así que el encapsulado la compila a
`.ic-terminar[_ngcontent-x]` (0,2,0) y le gana a `.p-button` (0,1,0) sin perforar nada.

`scripts/check-cascada.js` pasa el fuente por `sinComentarios()` **antes** de contar (tiene sus
casos de prueba: «dentro de bloque `/* */` → exento», «dentro de `//` → exento»). Entonces:

- ⛔ **El `grep` sobrecuenta**: suma lo que está explicado y no escrito, y manda a buscar una
  violación que no existe.
- ⛔ **Y también puede absolver**: documentar una regla de vendor con su comentario no la borra del
  conteo real si la regla sigue escrita; el único veredicto es `node scripts/check-cascada.js`.
- ⭐ **El `--ranking` dice el TOTAL por archivo, no el crecimiento.** Para saber *dónde* creció hay
  que contar con el mismo contador en las dos revisiones (sello y base) y restar; si no, se culpa
  al archivo más grande, que casi nunca es el que se movió.

**El corolario que costó medio día de tres sesiones:** la compuerta distingue «creció por tu culpa»
de «ya venía en la base», y el mensaje lo dice (*«contra origin/main, ningún archivo de este árbol
creció»*). Ese renglón es el que hay que leer antes de salir a buscar culpables en el propio diff:
ese día el `+3 / +2` venía de **cinco features ya mergeadas**, ninguna del árbol compartido.
⛔ Y resellar el baseline no es el arreglo — la métrica es que **baje**, no que se acomode.

---

## 99. ⛔⛔ Un kernel nuevo bloqueó las SEÑALES entre procesos: PostgreSQL arranca, recupera y se queda dormido PARA SIEMPRE — sin un solo error

**Producción estuvo caída 10 h 15 min** (2026-11-29 21:50 → 2026-11-30 08:05) y nadie lo supo hasta
la mañana. No fue disco (67 GB libres), ni RAM (20 de 28 GB), ni corrupción, ni carga.

### Qué pasó

El servidor `md` se reinició la noche del 29-nov y arrancó con el kernel **`7.0.0-44`** en lugar del
**`7.0.0-38`** con el que venía corriendo desde el 1-nov. El `-44` estaba instalado desde el 5-nov y
**nunca se había activado**: el reinicio fue el primero en 28 días. La bomba llevaba tres semanas
armada sin que nadie pudiera verla.

Bajo ese kernel, **AppArmor niega señales entre procesos dentro de los contenedores**:

```
apparmor="DENIED" operation="signal" … signal=urg peer="cri-containerd.apparmor.d//&unconfined"
```

Medido el 2026-11-30 entre las 08:00 y las 08:30 — **media hora**:

| | |
|---|---:|
| negaciones de AppArmor en total | **1,995** |
| de ellas, `operation="signal"` | **1,891** |
| **`signal=urg`** (la que mata a Postgres) | **911** |
| `signal=int` · `term` · `usr` · `kill` | 897 · 52 · 19 · 16 |

⭐ **Y no es sólo Postgres**: en los `comm=` aparecen `caddy`, `cloudflared`, `coredns`, `chromium`
y `dozzle`. Sobreviven porque no dependen de esa señal; Postgres sí.

### Por qué mata a PostgreSQL y no se ve

**PostgreSQL 16+ despierta a sus procesos auxiliares con `SIGURG`.** Sin esa señal, el arranque:

1. abre los sockets y escucha — o sea que **contesta**, con `FATAL: the database system is starting up`;
2. hace el replay del WAL (medido: entre **0.13 s** y **4.66 s**);
3. llega al **checkpoint de fin de recuperación**, que el proceso `startup` le pide al `checkpointer`
   y **espera** a que termine… y el `checkpointer` nunca despierta.

A partir de ahí: `startup` y `checkpointer` **dormidos**, **0 % de CPU, 0 de disco**, `pg_control`
congelado en `in crash recovery`, y el log **sin una sola línea más**. ⛔ **No hay error que leer**:
ésa es la razón de que costara una mañana. Ni siquiera responde a un `fast shutdown` — hay que
esperar a que kubelet lo mate con `SIGKILL` al vencer el `terminationGracePeriodSeconds`.

⛔⛔ **El mismo kernel cuelga a `gosu`**, que es con lo que la imagen de Postgres baja de root a
`postgres` — el runtime de Go también usa `SIGURG`. Síntoma: PID 1 en estado `R` **quemando un
núcleo entero con 1 MiB de memoria** (Postgres con `shared_buffers=8GB` usaría varios GB) y el log
del contenedor **completamente vacío**. La prueba, con su control, dentro del pod:

```
gosu postgres echo ok                 -> se cuelga (timeout, exit 124)
setpriv --reuid=postgres … echo ok    -> ok, exit 0
```

⭐ **El control que lo cerró: los TRES pods caídos eran los tres Postgres** (`pg-prod`, `pg-rag`,
`pgvector-md`) — los tres que usan `gosu`. La API, Redis, el portal y el worker siguieron arriba.

### ⛔ El instrumento equivocado te dice que no pasa nada

`dmesg | grep -c apparmor.*DENIED` dio **0** y casi me hace descartar la causa correcta.
**Las negaciones están en `journalctl -k`, no en el buffer de `dmesg`.** Mismo host, misma ventana,
mismo minuto: **0 contra 1,995**.

```bash
journalctl -k --since "-10m" | grep -c 'apparmor.*DENIED.*signal'   # el bueno
journalctl -k --since "-10m" | grep -i 'apparmor.*DENIED.*signal' | grep -oE 'signal=[a-z]+' | sort | uniq -c
```

### Las cuatro salidas, y lo que cuesta cada una

| | Qué | Cuándo sirve |
|---|---|---|
| **1** | `securityContext.runAsUser: 999` en el pod | Esquiva `gosu`: el entrypoint sólo lo invoca si corre como root (`docker-entrypoint.sh` línea 341). **Necesaria pero NO suficiente** — Postgres arranca y se cuelga igual en el checkpoint |
| **2** | `postgres --single` | **Recupera de verdad**: un solo proceso no necesita despertar a nadie. Medido: el checkpoint que no ocurría en 20 min se hizo en **27 ms**, `exit=0`. Deja el cluster cerrado limpio y el arranque siguiente **abre en 20 ms** porque ya no hay nada que recuperar |
| **3** | `securityContext.appArmorProfile: {type: Unconfined}` | Cura el caso: ya no hay señal que negar. ⛔ **Baja una defensa del contenedor** y hay que repetirlo pod por pod |
| **4** | **Arrancar con el kernel `7.0.0-38`** | ⭐ La cura de fondo: es volver a lo que corrió 28 días sin un problema, y cubre al clúster entero, no sólo a la base. Cuesta un reinicio y `sudo` |

⛔ **Las salidas 1 y 2 son un parche, no un arreglo**: con el kernel malo, **cada apagado sucio
vuelve a trabar la base** y hay que repetir la recuperación a mano. Pasó dos veces la misma mañana.

### ⭐ Corrección del 2026-12-08: no es «el kernel bloquea señales», es el APILADO que el `-44` ya no deja pasar

Medido por arranque en `journalctl -k`:

| arranque | kernel | «converted to stacking» | señales negadas |
|---|---|---:|---:|
| 1 → 29 de noviembre | `7.0.0-38` | 1,090,790 | **137** (en 4 semanas) |
| desde el 30 de noviembre | `7.0.0-44` | sí | **217,684** |

**El apilado ya existía con el `-38`.** `kernel.apparmor_restrict_unprivileged_unconfined = 1` (de
`/usr/lib/sysctl.d/10-apparmor.conf`, julio) hace que `runc` no ponga el perfil del contenedor solo, sino
apilado: `cri-containerd.apparmor.d//&unconfined`. Con el `-38` las señales entre dos procesos apilados
pasaban. Con el `-44` la regla del perfil (`signal peer=cri-containerd.apparmor.d`) ya no casa con el
apilado, y se niega **toda** señal entre procesos del mismo contenedor.

Por eso no son sólo Postgres y `gosu`. En 24 h, `tini` no reenvió SIGTERM a `node` **106 veces**, así que la api
y el worker mueren por SIGKILL en cada despliegue. Y `chromium` no pudo matar a sus hijos **915 veces**.
`gt-valkey` estuvo 8 días con `gosu` colgado quemando **un núcleo entero** mientras el pod decía Running 1/1
(`[OPS.AA.1]`).

⭐ **Hay una quinta salida, sin reiniciar:** `kernel.apparmor_restrict_unprivileged_unconfined = 0` en
`/etc/sysctl.d/20-apparmor.conf` + `sysctl -w`. Pide `sudo` (Cockpit), y cada contenedor nuevo nace sin
apilar. ⚠️ Es **hipótesis** hasta probarla con un pod: `[OPS.AA.2]`.

### ⭐⭐ Y lo que convirtió una caída en una caída INVISIBLE

**`/api/health` contestó `{"status":"ok"}` durante las 10 horas**, porque **no toca la base**. La
API estaba viva; lo que no había era datos. Por eso el único testigo que todos miramos —y el que
usa el vigía de despliegue— dijo que todo estaba bien mientras nadie podía trabajar.

⭐ **Un testigo de vida que no toca la base no es un testigo.** Y el costo de creerle: la ingesta
llevaba **~122 reinicios por carril** (`ods-live-hot`, `ods-live-caja`, `ods-live-mirror`,
`caos-live`) desde el mismo minuto, y nadie lo vio hasta que alguien quiso cotizar.

### Al diagnosticar un arranque de Postgres que no termina

```bash
# 1. ¿esta corriendo postgres, o solo el entrypoint? (sin `ps` en la imagen)
kubectl -n prod exec <pod> -- sh -c 'for d in /proc/[0-9]*; do tr "\0" " " < $d/cmdline; echo; done'
# 2. ¿trabaja o duerme?  1 nucleo + 1 MiB = gosu colgado · 0 % + 0 disco = esperando una señal
kubectl -n prod top pod -l app=pg-prod
# 3. que dice el cluster de si mismo
kubectl -n prod exec <pod> -- pg_controldata -D /var/lib/postgresql/18/docker | grep -E 'cluster state|last modified'
# 4. subir el detalle: sin esto el log NO dice nada entre «redo done» y el cuelgue
#    -c log_min_messages=debug1   -> se ve «resetting unlogged relations», MultiXact… y ahí se corta
```

---

## 100. ⛔⛔ El gasto (X-A-10) NO mueve la caja: deja un cargo por pagar, y «aplicado» no es «el dinero salió»

**Dónde pega:** cualquier pantalla que siga un vale de gasto, y cualquier respuesta a «¿por qué mi
gasto no sale en caja?». Lo encontró Edgar el 2026-11-30, mirando su propio vale.

**La cadena real en Kepler**, y en qué paso se mueve el dinero:

| Documento | Qué hace | ¿Mueve la caja? |
|---|---|---|
| `X-A-15` (solicitud) | la autorización del gasto | **no** |
| `X-A-10` (gasto) | **cargo** en la cuenta por pagar del acreedor (`kdxe`, `c3='A'`) + su póliza D | **no** |
| `X-D-26` (pago; a veces `X-D-25`, `X-D-55`) | abona el cargo (`kdxf`) y sale de la cuenta de tesorería | **sí** |

**Medido en prod ese día:** en `analytics.bank_movement_legs` —de donde come
`/finanzas/caja-general`— **no existe ni un X-A-10 ni un X-A-15**: sus 13 tipos son todos de
tesorería (`U-A-5`, `X-D-26`, `U-A-7`, `N-A-26`, `U-A-25`, `X-D-25`, `X-A-45`, `X-D-60`, `U-A-35`,
`N-A-10`, `N-A-15`, `X-D-10`, `U-A-40`). Y la pantalla además filtra `account_label='CG'` (la clave
`0011`, la caja general del ERP, sin filtro de sucursal: las 9 aparecen).

⛔ **Por eso «aplicada (F) = el dinero salió» es falso la mayor parte del tiempo**: de 3,880 gastos
de 90 días, 87.0 % estaban pagados, **pero de los recién aplicados (≤ 2 días) sólo 7 de 45**. Del
cargo al pago: mediana **1 día**, p90 5, máximo 71 (n = 7,464 aplicaciones). Una pantalla que lee
la `F` y anuncia que el dinero salió acierta a los pocos días y miente el día que la persona
pregunta.

**Cómo se contesta bien** (`kdxe` del cargo `A`/`10`/`1`, llave única: 7,416 llaves, 0 duplicadas):

```sql
-- ¿ya salió el dinero de ESTE gasto?  c20 = 0 -> pagado;  > 0 -> todavía no
SELECT c11 AS cargo_con_impuestos, c20 AS saldo
  FROM kepler_ods.kdxe
 WHERE sucursal = :suc AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND c6 = :folio_del_gasto;
```

⛔ **El hecho es `c20`, NUNCA la suma de `kdxf`.** El ODS no ve los DELETE de Kepler (§22) y las
aplicaciones se acumulan: el cargo 05/`0000069` ($136.73, saldo 0) trae **seis** aplicaciones que
suman $185.50. De `kdxf` se toma el documento y la fecha como **referencia para ir a buscarlo**
(`XD2601-0000113`), no un importe.

⚠️ **El cargo es CON IMPUESTOS** (§96): medido, `kdxe.c11` es igual al total del gasto
(`kdm1.c16`) en 2,594 de 2,608, con el IVA (`c13`) adentro.

⚠️ Y `kdm1.c42` del gasto **no** baja al pagarse: quien baja es `kdxe.c20`. Medir el saldo en
`c42` hace parecer que no se paga nunca ninguno.

Lo que lo consume: el paso «Pago» de la ruta del vale (`G-PAG.1`, `ruta-del-vale.ts`), que sin
lectura dice **«sin leer», jamás «sin pagar»**.

---

## 101. ⛔⛔ `hasTable('esquema.tabla')` devuelve FALSE: la migración se salta a sí misma y dice OK

**Medido el 2026-12-01 en prod.** La migración `20261201103848_sube_tope_comisiones_terminal_20.js`
—subir de 5 a 20 el tope diario de escritura de comisiones— se aplicó, quedó registrada en el
ledger (`public.knex_migrations` id 2207), el envoltorio imprimió `OK → … · 0.1 s`… y **no movió ni
una fila**. El `tope_dia` siguió en 5 en las ocho sucursales, con el `updated_at` del 27-nov.

La causa estaba en la primera línea del guardia idempotente que §(migraciones) pide poner siempre:

```js
const existe = await knex.schema.hasTable('commercial.kepler_push_switch'); // ⛔ false
if (!existe) return;                                                        // ← salió por acá
```

⭐ **`hasTable` NO parte el esquema del nombre.** Busca una tabla *llamada*
`commercial.kepler_push_switch`, que no existe. Medido contra prod, con su control:

| lo que se preguntó | respuesta |
|---|---|
| `knex.schema.hasTable('commercial.kepler_push_switch')` | **false** |
| `knex.schema.withSchema('commercial').hasTable('kepler_push_switch')` | **true** |
| `knex.schema.hasTable('kepler_push_switch')` | false (depende del `search_path`) |

**La forma correcta es `withSchema`.** Y vale igual para `hasColumn`.

### Lo que lo volvió invisible, que es la mitad de la trampa

1. ⛔ **Un guardia idempotente mal escrito no falla: convierte la migración en un no-op.** Es la
   peor forma de fallar, porque el ledger queda con la migración aplicada y **nadie la va a volver
   a correr**: hay que escribir otra.
2. ⛔ **La guardia de verificación estaba DESPUÉS del `return`.** La migración traía
   `if (r !== 8) console.log(...)`, que nunca se ejecutó: el `return` temprano salió antes. Una
   guardia que vive después del punto por donde se escapa la función no protege de nada — y una
   que sólo imprime tampoco: tiene que **tirar la transacción**.
   ⚠️ **Corrige lo que decía este punto hasta el 2026-12-01**: afirmaba que el envoltorio «no
   relaya el stdout del pod». **Es falso, y lo refutó la corrección misma**: al aplicar
   `20261201133631`, su `console.log` apareció en la terminal
   (*«tope=20 en las 8 filas de comisiones_terminal; esta corrida cambió 8»*). El `console.log`
   de la vieja no se vio porque **no corrió**, no porque se perdiera. ⭐ Dos explicaciones del
   mismo silencio, y la cómoda —«la herramienta se come la salida»— era la equivocada.
3. ⚠️ **La primera explicación fue otra y estaba equivocada.** La tabla tiene `FORCE ROW LEVEL
   SECURITY` con la política `tenant_id = current_tenant_id()`, así que «el UPDATE no vio las
   filas por RLS» cuadraba perfecto. No era: medido desde el propio pod, el aplicador entra como
   **`postgres`, superusuario, y saltea RLS** — ve las 8 filas con `app.tenant_id` en NULL. ⭐ Y el
   instrumento con el que casi lo confirmo también mentía: el rol `edgar` trae `app.tenant_id`
   **fijado a nivel de rol**, así que desde la laptop `current_tenant_id()` nunca da NULL y la
   prueba «con y sin tenant» da 8 y 8. **Una hipótesis que explica el síntoma no es la causa.**

### La regla

- `withSchema(esquema).hasTable(tabla)`, nunca el nombre con punto.
- Si la tabla **tiene** que existir, el guardia **lanza**, no `return`: un `return` silencioso en
  una migración correctiva es un no-op registrado.
- Toda migración que sólo hace `UPDATE` **verifica su estado final** y tira la transacción si no
  quedó como debe. No cuenta las filas que cambió —eso rompe la idempotencia—: comprueba que al
  salir no quede ninguna fila sin mover.
- Y después de aplicar, **se vuelve a leer la tabla**. El `OK` del envoltorio dice que la
  migración corrió, no que haya hecho algo.

## 102. ⛔ `jsonb_set(x, ruta, NULL)` devuelve NULL — y la columna NOT NULL truena (o, si admite NULL, se BORRA entera)

*Medido el 2026-12-03 en `[NP.7.F.3]`, contra Postgres real (local).* Anotar el resultado de un borrado en
`sheet.rostros_borrados[i]` con `jsonb_set(sheet, ruta, to_jsonb(?::text))` y un `error` en `null` daba
`null value in column "sheet"`: `to_jsonb(NULL::text)` es **NULL de SQL**, no el `null` de JSON, y `jsonb_set`
con un valor NULL devuelve NULL **para todo el documento**. En una columna que admite NULL no truena: **la borra**.

⭐ **Las pruebas con dobles en memoria pasaban** (en JavaScript, `b.error = null` hace lo esperado). Sólo la
prueba contra la base lo vio, y dentro de una transacción compartida el error tapó a las 13 pruebas siguientes
con «current transaction is aborted»: la primera línea roja no era la causa.

**La regla:** todo valor que puede ser nulo y entra a `jsonb_set` va como `coalesce(to_jsonb(?), 'null'::jsonb)`
(o `jsonb_set_lax(..., 'use_json_null')`, PG 13+). Y un UPDATE de jsonb se prueba contra la base, no sólo con dobles.

## 103. ⛔⛔ `archive-async` de pgBackRest con Postgres como PID 1 del contenedor TUMBA la base

*Medido en prod el 2026-12-07, de 23:49 a 23:57 (`[OPS.OFF.2]`, `b5dd1716c`, revertido en `136c1e054`).* Al
encender `archive-async=y` con el repositorio en R2, `pg-prod` entró en ciclo cada ~12 s:

```
untracked child process (PID n) exited with exit code 103
terminating any other active server processes
```

El `archive-push` asíncrono deja un proceso hijo que se desprende y queda **huérfano**. En un contenedor, el
huérfano lo adopta el PID 1, que es el **postmaster**. Cuando ese hijo sale con error, Postgres lo lee como la
caída de uno de sus procesos y reinicia todos. El siguiente `archive-push` vuelve a fallar, y así sigue.
Fueron 8 minutos de caída hasta `kubectl rollout undo`, sin pérdida de datos.

El error 103 venía de otra causa: la imagen `trade-prod-pg` instala pgBackRest con `--no-install-recommends` y
**no trae `ca-certificates`**, así que contra R2 fallaba con «unable to get local issuer certificate». La
configuración se había probado en el pod `backup`, **cuya imagen sí los trae**: se probó en la imagen equivocada.

**La regla:**
- Si el postmaster es PID 1, no se usa `archive-async`, salvo que haya un init como PID 1 (`shareProcessNamespace: true` o
  `tini`). El archivado síncrono también acota `pg_wal` con `archive-push-queue-max`.
- Un cambio al contenedor de la base se prueba **en la imagen exacta, como postmaster PID 1**, sobre una copia
  restaurada, contra una ruta de ensayo, y **provocando un error de red** a propósito, que es la negativa.
- Si pasa: `kubectl rollout undo deploy/pg-prod`, y **revertir en git**, o el siguiente despliegue vuelve a aplicar
  el manifiesto roto. `kubectl diff -f` comprueba que el revertido no cambia lo que corre. Tras la caída, los carriles
  de `ingesta` quedan en CrashLoopBackOff con ECONNREFUSED: borrar sus pods los levanta.

## 104. ⛔⛔ Un `now()` en cada fila de una matvista hace que `REFRESH … CONCURRENTLY` la reescriba ENTERA

**Síntoma:** una matvista que casi no cambia escribe en cada refresco tanto WAL como pesa ella misma, y la base
crece en WAL, vacuum y respaldo sin que el dato se mueva.

**Medido el 2026-12-08 (`[OPS.WAL.1]`):** `mv_unit_truth` (251,372 filas) escribía **126 MB de WAL por
refresco** y `mv_logistics_guide_cost` 131 MB, cada 30 min: **el 45 %** del WAL de toda la base. Comparando
la matvista sin su sello contra su definición evaluada 20 min después, cambiaban de verdad **0 filas** en la
primera y el 1.5 % en la segunda.

**Por qué:** `CONCURRENTLY` compara fila por fila la foto vieja contra la nueva y sólo escribe la diferencia.
Si cada fila lleva `now() AS refreshed_at` (o `computed_at`), **todas** son distintas en cada refresco: se
borran y se vuelven a insertar todas, con sus índices. El sello que debía decir «de cuándo es» es lo que más
escribe. En prod hay 25 matvistas con `now()` en su definición.

**Cómo se hace:** el sello va fuera de las filas, en `analytics.mv_refresh_stamps`, que escribe
`AnalyticsRefreshService` tras cada refresco bueno con la hora de su **arranque** (nunca más nueva que la foto)
y lee `materializedAt()` de `platform-core`. Una matvista nueva **no** lleva `now()` por fila. Quitársela a una
que existe exige redefinirla (DROP + CREATE … WITH DATA, sus índices y sus GRANT): fuera de horario y
**después** de desplegar el código que escribe el sello, o su edad queda sin medir hasta el siguiente refresco.

## 105. ⛔⛔ Un build acotado a `nx affected` DEJA DE MIRAR un proyecto que ya no compila, y los commits siguientes SELLAN en verde sobre él

`Build & typecheck (affected)` construye **sólo los proyectos que el commit vuelve afectados**. Si un
commit rompe `apps/view` y los siguientes no tocan nada de lo que `view` depende, el job no lo
construye y sale en **verde** — y `sellar` mueve `ci-green` y `prod-release` sobre un proyecto que no
compila. El verde no dice «compila»: dice «no se miró».

**Medido el 2026-12-14 en `main`:**

| commit | `view:build` corrió | Build & typecheck | selló |
|---|---|---|---|
| `269467de4` | sí | **rojo** (3 × `TS2339`) | no |
| `d86e2b530` | **no** | verde | **sí** |
| `9b5ca53d1` | **no** | verde | **sí** |
| `63552e6e0` | **no** | verde | **sí** |
| `a7d36f42c` | sí (tocó `libs/contracts`) | **rojo**, los mismos 3 | no |

Los tres errores eran de plantilla, en `apps/view/src/app/modules/comercial/pages/comercial-customers.component.ts`:
`r.activas.valor`, `r.credito_asignado.valor` y `r.credito_asignado.de`, contra `activas: number` en
`libs/contracts/src/http/customer-summary.contract.ts`. Estuvieron en `main` **todo ese tramo**, y
`ci-green` quedó apuntando a `63552e6e0`, sellado sobre un `view` roto.

**Cómo no comerse el verde falso:**

```bash
# ¿el run construyó DE VERDAD el proyecto, o lo salteó por no estar afectado?
gh run view <run-id> --log | sed 's/\x1b\[[0-9;]*m//g' | grep -c "nx run view:build"
# 0 = NO se midió. El verde de ese job no absuelve a `view`.
```

⭐ **Y al revés: si el build se pone rojo con TU commit, medí antes de arreglar nada ajeno.** Compará
el archivo culpable entre tu padre y tu commit; si es idéntico, el defecto es anterior y lo tuyo sólo
volvió a encender la luz:

```bash
git rev-parse "<padre>:<archivo>"   # si los dos sha coinciden,
git rev-parse "<tu-commit>:<archivo>"  # vos no lo tocaste
```

⛔ El rojo de uno **traba el sello de todos**: mientras `view` no compile, ningún frente suelta a prod.
