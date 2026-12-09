# Contexto del proyecto Trade Marketing (auto-cargado por Claude Code)

> Este archivo se lee en **cada sesión de cada dev**: cada KB se paga muchas veces. Mantenerlo
> **breve, actualizado, accionable**. Cada regla lleva **una** cifra que la justifica; la historia
> completa de cómo se ganó vive en [`docs/HISTORIA_DE_LAS_REGLAS.md`](docs/HISTORIA_DE_LAS_REGLAS.md).
> ⛔ **No borres ni «simplifiques» la cifra de una regla**: es lo que impide racionalizarla. Si una
> regla y un relato se contradicen, **gana la fecha más nueva** y se corrige acá.

---

## ⛔ Las 26 reglas, en una pantalla

**Nunca, sin autorización explícita:**
1. **Crear un importer.** Todo dato sale del ODS (`kepler_ods.*`), de UNA tabla principal, por VISTA. Si no se puede derivar: **parar y decirlo**.
2. **Copiar una tabla** (`*_bak`, "la misma en otro schema", 2ª materialización). Derivá o extendé la que existe.
3. **Compilar o levantar el backend en local** (`nx serve`, `nx build`, `node dist/...`). Compila **el CI**; se verifica **leyendo prod**.
4. **Invocar Python.** Node/TS/JS, SQL y PowerShell/Bash. Un `python - <<EOF` mal formado **no falla: espera stdin para siempre**.
5. **Borrar tablas, columnas o migraciones aplicadas** en prod.
6. **Hacer push o abrir PR** (Claude; los devs sí empujan a `main`, ver «Modo de trabajo»).
7. **Tocar CORS o credenciales.**
8. **Crear ramas o worktrees.** Se trabaja sobre `main`, en el checkout compartido, **commiteando con pathspec**.
9. **Escrituras pesadas en horario hábil** (un `CREATE MATERIALIZED VIEW` ya sostuvo el candado de migraciones 22 min).

**Siempre, por default:**
10. **Nunca adivinar una fuente de datos** — investigarla, contrastarla contra un hecho independiente y **probar la unidad**.
11. **Lo que no se pudo medir se DECLARA** (`unknown`, `measured:false`, `NO MEDIDO`), **nunca se dibuja como cero ni como verde**.
12. **Un gate sin prueba negativa es una intención**: rompelo a propósito una vez y verificá el rojo.
13. **Un endpoint que ESCRIBE no está probado** hasta que una prueba lo ejerció contra base real, con el payload de la pantalla.
14. **Al agregar una columna `NOT NULL` o cambiar una PK**: recorrer TODOS los caminos que insertan en esa tabla.
15. **Un commit que cambia un número** no cierra sin la medición antes/después. Optimizar va **aparte** de cambiar alcance de negocio.
16. **Un primitivo inventado en una fase no cierra la fase** (ADR-056): va a `libs/` o queda como deuda con nombre.
17. **Migraciones**: se **generan** (`node scripts/nueva-migracion.js`), idempotentes, y en prod **una por una** (`apply-one-migration-prod.js`), nunca `migrate:latest`.
18. **Tablas nuevas**: `tenant_id` UUID NOT NULL + audit fields. Naming snake_case, inglés salvo término de dominio.
19. **Al cerrar un item**: actualizar `01_TRACKER_PROGRESO.md` y `03_LOG_REVISIONES.md` (⬜→🔨→🧪→🚀→✅), y ADR si hubo decisión.
20. **Un módulo no está entregado** hasta que su permiso está **repartido** en prod, no sólo declarado en el enum.

**Lo que se escribe obliga** (Edgar, 2026-12-08, después del primer 13+13 real: *«sentemos un precedente; de ahora en adelante cada sesión aprenderá de nuestro error»*):

21. **Una advertencia FRENA o se FIRMA; «quedó documentado» no existe.** La regla 11 pide declarar lo no medido, pero declararlo no basta: todo «NO MEDIDO», «sin validación visual» o riesgo de algo que va a uso real se vuelve un **candado que frena**, o una **decisión de Edgar por escrito** que lo asume. *Cifra: cada falla del 13+13 del 8-dic estaba escrita 2–4 días antes (ensayo sin hacer, «con la gente que tiene cuenta no alcanza», «27 de 28 contadores a recuento completo»), y 12 de 18 commits de pantalla salieron declarando algo sin ver o sin medir (6, literalmente «sin validación visual»).*
22. **Una lección es ESTRUCTURA o no está aprendida**: pieza compartida en `libs/`, candado o prueba con el caso real. Un comentario o un anexo no se hereda. **Antes de construir una pieza, buscá la lección ya escrita de su tema** y heredala. *Cifra: la lección de unidades (factor del ERP = catálogo en 4.1 %) vivía en comentarios de «Contar»; «Recontar», hecho un día después, sólo pedía la unidad base y fabricó diferencias falsas, y el parche de esa noche la repitió.*
23. **Un evento en vivo (inventario, arranque con gente) tiene veda.** Desde 7 días antes no entra nada nuevo a su alcance; si 2 días antes no hay **ensayo con gente real aprobado con ese código**, se mueve la fecha o se recorta; el día del evento sólo sale el arreglo que se pidió, porque **cada push se despliega solo y reinicia la API**. *Cifra: el 8-dic entraron 22 commits del inventario y 26 ajenos con la gente contando, y la precaptura se diseñó la víspera.*
24. **Antes de generar, quién lo va a leer y cuándo.** Generar es casi gratis y poner atención es caro: un documento nuevo sólo entra si **reemplaza o cierra** otro, cada fase tiene **una página** que el PM lee (estado, lo que frena, lo que decide), y el avance se mide en **items cerrados**, no en líneas escritas. *Cifra: la fase ICR llegó al inventario con 29 documentos (1.2 MB), 1,529 marcas ⛔/⭐ en el código del inventario y 2 de sus 24 items cerrados.*
25. **Con gente operando, no se interviene por fuera del sistema**: ni datos, ni papeles, ni estados cambiados por la API o la base. Se usa una acción del sistema o se ensaya antes en una copia. *Cifra: el 8-dic, cambiar por la API a tres contadores a recontadores descartó sus capturas, canceló 136 recuentos y le abrió el folio a una persona ajena (E13, E14).*
26. **Al montar algo nuevo sobre una pieza existente, se listan los comportamientos que hereda y se prueba la combinación.** *Cifra: 5 errores del 8-dic vivían en la frontera (el folio de prueba del 2-dic contra el candado del 6-dic; el «modo abierto» de junio debajo del 13+13; la precaptura en dos tiempos sobre la siembra de un tiempo).* El detalle, error por error: [el proceso detrás de cada error](docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#el-proceso-detrás-de-cada-error).

---

## Modo de trabajo

**Equipo de 4 devs** (lead y PM: Edgar). El trabajo se apoya fuerte en **Claude Code**: los `.md` del repo son la memoria compartida entre sesiones y máquinas (la memoria personal de Claude **no** se comparte); mantenerlos al día es **mandatorio** al cerrar cualquier item. Un dev nuevo: [`ONBOARDING.md`](ONBOARDING.md) (§8.0 `npm run hooks:install` es **obligatorio por máquina**) y, para su Claude, [`docs/CLAUDE_ONBOARDING.md`](docs/CLAUDE_ONBOARDING.md).

- ⛔⛔ **Sobre `main`, en el checkout compartido, sin ramas ni worktrees** (Edgar, 2026-10-08 y 10-12). Varias sesiones comparten árbol e índice: **commit SIEMPRE con pathspec** (`git commit -- <rutas>`), nunca `git add -A`, nunca `--amend`. *Cifra: un commit sin pathspec borró 4,887 archivos; un barrido encontró 14 ramas y 4 worktrees muertos, ninguno aportaba nada.* Una rama sólo si el trabajo no puede entrar a medias, contra `main` y se borra al mergear. Lo que creás, lo borrás. ⚠️ Al quitar un worktree: `cmd /c rmdir node_modules` **antes** de `git worktree remove` (al revés ya destruyó el `node_modules` compartido).
- **Los devs empujan a `main`; Claude no empuja sin pedir** (regla 6). La compuerta es el `pre-push` local (sobre *tus* archivos) y después el CI.
- ⭐⭐ **El carril de entrega —PR, pull, push, SOLTAR, migración— vive en la skill [`entrega`](.claude/skills/entrega/SKILL.md)** y se carga **antes** de tocarlo. *Cifra: prod estuvo 23 h sin actualizarse con dos tramos sellados detrás.* Lo esencial: **soltar NO es desplegar**; la mergeabilidad de GitHub es una caché; el `pre-push` lee el árbol y el CI el commit; el único testigo de que algo llegó es **`/api/health`**.
- **Protección de `main`** (medido 2026-10-27): exige `Build & typecheck (affected)` + `Secret scan (gitleaks)`, bloquea force-push y borrado. ⛔ **`enforce_admins: false`**: el admin la saltea. **El PR es el carril del CI, no una revisión** (reviews obligatorios: no). ⛔ **El repo es PÚBLICO**: lo que se escribe en un `.md` (IPs, cifras del negocio) es público, y un runner propio de Actions está prohibido.
- ⭐ **El candado de producción es `ci-green`**: `sellar` lo mueve cuando pasan `build` + `secret-scan`, y `ops/prod/auto-deploy.sh` se niega a desplegar lo que no bendijo. `main` puede ponerse roja; lo rojo no llega a prod. Lógica y candado: `npm run check:compuerta-ci`.
- **Tres reglas se EJECUTAN, no se piden** ([`.claude/settings.json`](.claude/settings.json), código en [`scripts/hooks/`](scripts/hooks/)): `bloquea-python.js` rechaza `python/pip` y dice qué usar (*cifra: 9 procesos colgados quemaban 8.8 de 12 núcleos, ~366 h de CPU*); `verifica-al-cerrar.js` corre las compuertas rápidas al terminar el turno y devuelve el rojo.
  Y la tercera: `recuerda-diseno.js` le pone enfrente a la sesión el criterio de diseño la primera vez que toca una pantalla (*cifra: el preconteo del 13+13 pasó ficha y compuertas con tres afirmaciones falsas en pantalla*). `hooks:install` además enlaza las skills de `.agents/skills/` (`modern-web-guidance`).
- **La profundidad del razonamiento la fija `effortLevel`** en `~/.claude/settings.json` (personal, no versionado): **`medium`** por decisión de Edgar (2026-10-14). Si una sesión «va plana», ese es el dial.
- ⭐ **Una migración se GENERA**: `node scripts/nueva-migracion.js <nombre>`. ⚠️ `npm run migrate:new` **no crea nada: corre `migrate:latest`**. *Cifra: 187 de 1,084 migraciones compartían marca de tiempo.*

---

## Qué es el proyecto

**Suite operativa de Mega Dulces** (distribuidora de dulces en MX, 9 sucursales): nació como app de trade marketing y auditoría de ejecución en PdV, y hoy cubre comercial, compras, almacén, logística, finanzas, contabilidad, RH y un portal B2B, **multi-tenant con RLS**.

- **ERP: Kepler** (un Postgres por sucursal). La suite **lo lee** por el ODS (`kepler_ods.*`) y **no escribe en él** (la escritura Suite→Kepler está apagada). POS: Wincaja. Contabilidad: **ContPAQi** es el sistema de registro (ADR-040; la suite arma el archivo, nunca escribe directo).
- **Stack:** NestJS 11 + Knex + PostgreSQL + Socket.IO · Angular standalone + PrimeNG + Tailwind · Capacitor + Dexie (vendedor offline) · Nx monorepo · **prod en k3s sobre el servidor propio `md`** (ver «Datos del entorno»).
- **Mapas:** código en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · cómo se conectan los módulos en [`docs/MAPA_DE_MODULOS.md`](docs/MAPA_DE_MODULOS.md) · tablas en [`docs/ARQUITECTURA_DATOS.md`](docs/ARQUITECTURA_DATOS.md) (⚠️ su §1 todavía dibuja Railway como prod).

---

## Reglas críticas, con su evidencia

### ⛔ NO hacer sin autorización explícita
- **⭐ REGLA PRINCIPAL — CERO importers: todo dato sale del ODS, de UNA tabla principal, normalizada, documentada y verificada.** Gana ante cualquier otra consideración («ya hay un script», «es más rápido»). Dataset nuevo = **VISTA `derive-no-copy` sobre `kepler_ods`** (fresca sin mantenimiento, la alimenta `OdsLiveLoop`). Tabla real SOLO para datos propios (HITL, OCR, feedback) o snapshots. `database/importers/**` **no es canónico**: es lo que se está retirando. *Cifra: `analytics.customer_receivables` quedó en prod como tabla vacía porque el importer nunca corrió; el arreglo fue una vista sobre `kepler_ods.kdue`.*
- **NUNCA copiar tablas** (`*_bak`, `*_old`, otro schema, 2ª materialización). Materializar por costo es legítimo; materializar un valor **inventado** no. [`GOTCHAS.md` §32](docs/GOTCHAS.md), caso canónico §29.
- **⛔⛔ NADA de compilar ni levantar el backend en local** (`nx serve`, `nx build`, `node dist/...`). Compila el CI; los datos se verifican **leyendo prod**. *Cifra (2026-10-02): un backend local quedó con 6 conexiones a la base de PRODUCCIÓN, y un `CREATE MATERIALIZED VIEW` local sostuvo el candado de migraciones 22 min y se revirtió entero.* Lo pesado contra prod va fuera de horario hábil y se avisa.
- **No borrar tablas** en prod · **no borrar columnas** sin confirmación · **no borrar migraciones aplicadas** (Knex compara `knex_migrations` con el filesystem → «directory corrupt» → crash loop; vivido).
- **No hacer push ni crear PRs sin pedir** · **no tocar CORS ni credenciales** (diferido 2026-05-26, `[A.0bis.1-3]` BLOCKED).
- **⛔ NADA DE PYTHON**, ni para un script de un solo uso. En su lugar: `Edit`/`Write`, `node -e` sin heredoc, o `Write` al scratchpad + `node <ruta>`. *Cifra: 9 `python.exe -` huérfanos, 8.8 de 12 núcleos, ~366 h de CPU; al matarlos `nx build api` bajó de 2m05s a 1m03s.* [`GOTCHAS.md` §79](docs/GOTCHAS.md).

### ✅ SÍ hacer por default
- **NUNCA adivinar una fuente de datos** (cualquier `cN` de Kepler, columna sin documentar, feed): contrastarla contra un hecho independiente (¿costo? contra lo pagado; ¿precio? contra lo cobrado) y **probar la unidad** (¿1, `bf` o `1/bf`?). Si no alcanza, **declararlo**. Protocolo: [`ERP_KEPLER.md`](docs/ERP_KEPLER.md) §5 regla 0. *Cifra: ADR-051 (3.3 pp de margen falso por mezclar pieza y caja) y CANON.0.1 (costos 32×).*
- **Commits locales** al completar un item del tracker: `feat([A.0mt.1.1]): descripción`.
- **Antes de enviar un PR: el protocolo de [`ONBOARDING.md` §8.0b](ONBOARDING.md)**, punto por punto contra tu diff (cada punto ya costó un incidente). Lo mínimo: contra `main` y nunca apilado · `origin/main` fusionado **y re-probado** · `npm run check:mig-colisiones` al abrir y antes del merge · si cambiás un tipo de `libs/contracts`, recorrer **todos** sus consumidores (vitest no tipa plantillas) · en frontend, `diseno` + `npm run check:pantalla -- <módulo>` **antes y después** · tocar decoradores o firmas inyectadas de Nest = probar `design:paramtypes` o declarar «arranque no verificado» (*#414 tiró la API en prod con el CI en verde*) · una compuerta roja por causa ajena es **NO MEDIDA para tu cambio** · lo que no pudiste ver se declara «sin validación visual».
- **Un primitivo inventado en una fase NO cierra la fase** (ADR-056): vive en `libs/` o queda como deuda con nombre. *Cifra: ocho fases inventaron su propia bandeja de hallazgos; la frescura llegó a 4 de 171 endpoints.*
- **Un commit que cambia un número** no se cierra sin la medición antes/después; si el diff toca un `WHERE` de negocio, no es optimización.
- **Lo que no se pudo medir se DECLARA** (ADR-056): el dato (`status: 'unknown'`), la cobertura (`measured: false`) y los tests (`NO MEDIDO`, no ✔).
- ⛔ **Todo monto dice si lleva impuestos** («con IVA», «sin IVA», «con impuestos», «a precio»), y en compras el dinero se muestra **con impuestos desde el pedido**; lo que se guarda conserva la base de Kepler. *Cifra: el pedido valuaba sin impuestos lo que se paga con ellos (~8.6 % de menos) y una OC sin base hizo pensar en IVA doble.* [GOTCHAS §96](docs/GOTCHAS.md), `npm run check:montos`. Igual con las **cantidades: dicen su unidad** (cajas, piezas, paquetes), `npm run check:unidades`.
- **Un gate sin prueba negativa es una intención**: rompelo una vez y verificá el rojo.
- ⛔⛔ **Un endpoint que ESCRIBE no está probado hasta que una prueba lo ejerció contra una base real, con el payload de la pantalla** — en el CI o un entorno de pruebas, **nunca la laptop apuntando a prod**. *Cifra (2026-10-14): `POST /cortes/:id/contar` daba 500 por una columna `NOT NULL` que sólo uno de los dos caminos de inserción llenaba; `finance.cash_ledger_cut_denominations` llevó 8 días en cero filas y se leyó como «nadie usa el módulo».* **Cero filas por defecto es indistinguible de cero por desuso**: descartar el defecto antes de culpar a la gente. Al agregar `NOT NULL` o cambiar una PK, `grep` de la tabla y recorrer **todos** los caminos que insertan.
- **Pruebas en CI** (re-medido 2026-10-15): 526 `.spec.ts` corren (target `test` inferido por `@nx/vitest`: preguntale a Nx, no al `project.json`); el job `pruebas-db` corre las 348 suites de `database/run-all-tests.js` que sólo piden Postgres, **informativo**; las 65 suites HTTP siguen fuera.
- Tracker y log al cerrar items · ADR en `02_DECISIONES_ARQUITECTURA.md` por decisión técnica relevante · migraciones idempotentes (`hasColumn` antes de `addColumn`) · `Logger` de NestJS, no `console.log` · tablas nuevas con `tenant_id` UUID NOT NULL + audit fields.

### Convenciones técnicas
- Naming snake_case en DB y `role_name`.
- **URLs, query params, DTO fields y columnas nuevas: English snake_case** (`zone_id`, `route_id`, `date_from`, `date_to`, `user_id`). Español sólo para términos de dominio sin traducción limpia (`exhibicion`, `folio`); el legado ES queda como alias.
- TZ del backend: `America/Mexico_City` (helpers en `libs/platform-core/src/lib/date/mx-date.ts`).
- Schemas: `commercial.*`, `analytics.*`, `finance.*`, `fiscal.*`, `logistics.*`, `trade.*`, `identity.*`, `kepler_ods.*`.
- Diffs de `role_permissions` JSONB: `permissions -> 'KEY' IS NULL`, NO el operador `?` (knex no lo escapa).

---

## Sistema de tracking (mantener vivo)

| Archivo | Cuándo actualizar |
|---|---|
| [`01_TRACKER_PROGRESO.md`](docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md) | **CADA vez** que un item cambia estado (⬜→🔨→🧪→🚀→✅) |
| [`02_DECISIONES_ARQUITECTURA.md`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md) | Al tomar decisión técnica relevante (crear ADR) |
| [`03_LOG_REVISIONES.md`](docs/IMPLEMENTACION/03_LOG_REVISIONES.md) | Al cerrar un sprint o checkpoint |
| [`AUDITORIA_BASE_INICIAL.md`](docs/IMPLEMENTACION/AUDITORIA_BASE_INICIAL.md) | Si aparece finding nuevo no listado |
| [`/CHANGELOG.md`](CHANGELOG.md) | Al cerrar feature/sprint relevante: una entry por fecha, Added/Changed/Fixed/Internal |

**Estados por item:** ⬜ TODO · 🔨 EN CÓDIGO · 🧪 PROBADO · 🚀 STAGING · ✅ PROD · ⚠️ BLOCKED · ❌ REVERTED

---

## Roadmap — índice de estado

> ⛔⛔ **CÓMO SE ORDENA EL TRABAJO: [`docs/METODO_DE_TRABAJO.md`](docs/METODO_DE_TRABAJO.md)** (Edgar, 2026-10-14). Cuatro capas **C0 dato → C1 dominio → C2 API → C3 UI** y una fase **no sube de capa hasta que la de abajo está verificada**; **sin métrica medida HOY no se abre la fase**; DoD de 8 puntos (el 8º, desde el 2026-12-08: ninguna advertencia abierta). Fase nueva = copiar [`FASES/_PLANTILLA_FASE.md`](docs/IMPLEMENTACION/FASES/_PLANTILLA_FASE.md) **y agregar su fila acá** — sin fila, la fase no existe.
>
> ⛔⛔ **NO hay tope de fases 🔨, y tampoco un portón de Fase 0** (Edgar, 2026-11-27). El tope de 4 rigió del 2026-10-14 al 2026-11-27 y **se retiró porque no limitaba**: medido ese día, en **90 días entraron 12 fases a 🔨 y salieron CERO**, con el tope saltado **ocho veces**, cada una con su renglón «abierta por encima del cupo». Lo que queda en su lugar: **cada fase 🔨 tiene dueño y cierre comprometido** (`node .claude/skills/pm/caducidad.js`, la que pierde cualquiera de los dos cae a ⏸️ sola) y el **flujo se publica** (`node .claude/skills/pm/tablero.js`: abren vs cierran a 30 y 90 días). ⭐ **🧪 no es cerrar** —cierra ✅, ⏸️ o ❌—: 330 items 🧪 son lo que pasa cuando «probado» cuenta como terminado.
>
> ⭐ **El cuello sigue siendo el mismo, y ahora se mide en vez de topearse.** Lo que lo motivó, el 2026-10-14: **26 fases abiertas a la vez** para 4 devs, **181 docs de fase contra 48 filas de roadmap**, y un tracker donde el estado más grande no es «hecho» ni «por hacer» sino **«probado y sin aterrizar» (330 🧪) + «bloqueado» (271 ⚠️) = 601 contra 395 en prod**. El cuello **no es la calidad del código** —ya hay ~25 compuertas `check:*`, cada una con su prueba negativa `:self`—: es que **se abre más de lo que se cierra**. La campaña de aterrizaje (§7 del método) sigue siendo el trabajo más valioso del tablero, pero **compite por tiempo, no bloquea aperturas**.

> ⛔ **El detalle completo de cada fase vive en [`00_ROADMAP_FASES_DETALLE.md`](docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md)** — no se repite acá.
> Esta tabla sólo dice **qué fases existen y en qué estado están**. Para trabajar sobre una fase, abrí su plan en [`docs/IMPLEMENTACION/FASES/`](docs/IMPLEMENTACION/FASES/).

> ⭐ **El control de estado lo lleva el PM** en el GitHub Project privado [«Tablero PM»](https://github.com/users/edgarcg-01/projects/2) (una tarjeta por fase: dueño, revisión, motivo de cada cambio). Primera revisión fase por fase: **2026-10-19** (16 🔨 → 5 🔨 + VP 🟡). Segunda, **2026-12-04** (Edgar: «hazlo tu»): las 15 fases 🔨 tenían tarjeta completa **1**, y las otras 14 caían solas a ⏸️ por el método §3.0b. ⛔ **Pausarlas habría sido teatro**: medido sobre los asuntos de commit de 45 días, 11 de las 15 están calientes (PQ 275 commits, PGP 373, GP 150, LE 106). Así que se les puso **dueño y cierre comprometido** —la fecha la puso el PM a falta de una del dueño, y **el dueño la corrige**— y sólo salieron de 🔨 las cuatro que la medición respalda: **DN** y **MDT** a ⏸️ por frías, **CSU** y **CB-TR** a ⚠️ porque lo que les falta es una firma de Edgar, no código. Quedan **11 🔨, las 11 con dueño y fecha**. Si esta tabla y el tablero discrepan, **manda el tablero** y se corrige acá.

🟢 cerrada (beta) · 🚀 en prod · 🧪 en código, probada · 🔨 en curso / diseñada · 🟡 parcial · 🔴 planeada, sin código · ⏸️ en espera · ⚠️ bloqueada (espera a alguien con nombre) · ⬜ TODO

| Fase | Tema | Estado |
|---|---|---|
| **A.-1** | Auditoría base | ⬜ |
| **A.0-multitenant** | Nueva DB multi-tenant | ⬜ |
| **A.0bis** | Plan correctivo audit (post-multitenant) | ⏸️ |
| **A.1-A.7** | Fundaciones (Sentry, Pino, Redis, CI, etc.) | ⏸️ |
| **F** | WhatsApp Bot conversacional | ⏸️ |
| **G** | Growth (campañas + promociones) | ⏸️ |
| **H** | Fintech (wallet) | ⏸️ |
| **I** | ML credit risk + WS scaling | ⏸️ |
| **Horus** | Supervisor AI de ejecución (Trade) | ⏸️ |
| **LM** | Última Milla (entrega a domicilio local en moto) | ⏸️ |
| **VR** | Venta en Ruta (autoventa offline-first, lap/móvil) | ⏸️ |
| **Maat** | AI de Finanzas (conocimiento + chat + patrones) | ⏸️ |
| **AB** | Autoabasto: Compras decide el traspaso, cada sucursal ve su mesa (ADR-100). **Reabierta por Edgar el 2026-11-23** para rediseñar la interfaz ([anexo](docs/IMPLEMENTACION/FASES/FASE_AB_ANEXO_INTERFAZ_2026-11-23.md)): el pedido ya está hecho, la pantalla muestra sólo lo que pide decisión y el detalle se abre partido en las órdenes en que se arma | 🔨 |
| **CC** | Comprobantes de Cobranza (ficha de depósito + OCR) | ⏸️ |
| **LC** | Libro de Compras (el proceso aquí, a ContPAQi solo el TXT) | ⏸️ |
| **MR** | Motor de Rentabilidad (cascada de margen) | ⚠️ |
| **VP** | Verdad y Procedencia (el número declara con qué se calculó) | ⏸️ |
| **SN** | Suite: navegación por espacios ("Mi trabajo" en `/projects`) | 🧪 |
| **FLT** | Lista de faltantes (la venta que NO ocurrió) | 🧪 |
| **PU** | Presupuestos (motor de planeación y control) | 🧪 |
| **PO** | Post-corte del 1-oct-2026 (el `00` dejó de concentrar) | ⏸️ |
| **NP** | Productos nuevos (seguimiento a 30/60/90 días) | 🧪 |
| **PF** | Flujo de venta de cualquier producto (Compras › Catálogo › Productos) | 🧪 |
| **MS** | Mesa de Servicio (tickets de servicio) | ⏸️ |
| **MSP** | Mesa de Servicio · área «Presupuestos y Requerimientos» (coordina Ernesto Zárate): sólo levantan encargados, auxiliares y gerencias de zona; dictamen obligatorio; órdenes de servicio ligadas a Mantenimiento/TI. Frente de MS, construido por cola ([plan](docs/IMPLEMENTACION/FASES/FASE_MSP_PRESUPUESTOS_Y_REQUERIMIENTOS.md)). **Pedido el 2026-11-18: falta que el PM lo ratifique** | 🔨 |
| **CGA** | Caja General: cazar el ingreso/egreso pendiente (ruta detalle, vecinal, proveedores en efectivo) — absorbida por LE el 2026-10-27 | ⏸️ |
| **LE** | Libro de efectivo de partida doble: Caja General + CAOS como un banco; opera como **ventanilla bancaria** (ADR-112: billetes en la bóveda, ninguna salida sin orden, pagar es registrar); reemplaza a CGA. **Reestructurada el 2026-12-04** ([plan v3](docs/IMPLEMENTACION/FASES/FASE_LE_PLAN_V3_EL_MOTOR_SE_SUPERVISA_SOLO_2026-12-04.md), «el motor se supervisa solo»): el motor **ya está encendido** —834 asientos, partida doble real, descuadre 0— y **detenido en la jornada del 27-oct** porque su apertura espera una firma que nadie dio. **Anexo de seguridad del 2026-12-05** ([la caja cerrada](docs/IMPLEMENTACION/FASES/FASE_LE_ANEXO_CAJA_CERRADA_2026-12-05.md)): nada entra sin anuncio, nada sale sin orden. *Cifra: el carril que verifica el ingreso lleva desde el 24-nov sin asentar nada y falla **89 de 89** corridas; lo tumban **3 cobros con fecha futura** mal tecleados en una ruta, y el error se grita una vez por minuto sin destinatario.* **Anexo de entrega parcial del 2026-12-07, pedido por Edgar** ([el documento se salda, no se consume](docs/IMPLEMENTACION/FASES/FASE_LE_ANEXO_ENTREGA_PARCIAL_2026-12-07.md)): un cobro que se entrega poco a poco sólo admite **un** movimiento, y el resto deja de existir para el módulo. *Cifra: de 1,412 pares documento–movimiento, uno lleva **$115,000 de $550,000** y los $435,000 que faltan no están en el libro, ni en la bandeja, ni en hallazgos —ahí hay **cero** filas de la clase que debía levantarlos—; el Cuadre los pinta como «entró $435,000 menos».* ⛔ Espera al PM: D41–D52 (dueño, derogar las reglas que exigen un supervisor que no existe, y las 12 cuentas con llave de caja) y **D53–D56** (abrir el candado `ux_cash_ledger_origen_vivo`, si se permite entregar de más, la tolerancia de saldado y quién liga) | 🔨 |
| **ECA** | Estado de cuenta de acreedores (por tipo) | 🧪 |
| **RH** | Recursos Humanos: migración de Mega Talento | 🔨 |
| **GP** | Gestión de pedidos en almacén (surtido/checado/embarque sin papel). Reestructurada el 2026-11-13: la Suite escribe cada estatus en Kepler (ADR-117). **E1 (consola maestra) abierta por Edgar el 2026-11-13** | 🔨 |
| **PGP** | Pago a proveedor de punta a punta (firma → ejecución → `X-D-26` escrito en Kepler). el PM abrió O3 (escribir el pago en Kepler) el 2026-11-04 | 🔨 |
| **PQ** | `/compras/pedido`: del sugerido al ERP sin inventar nada (lo aprobado sale, agenda de proveedores, lazo cerrado; M1/M2 medidas) | 🔨 |
| **FC** | Flotilla: costo por unidad — reemplaza la hoja «TRANSPORTES 2026» (anexo FCU; todo con pantalla). **Pausada (2026-11-06).** **Anexo FCO propuesto el 2026-12-04** ([plan](docs/IMPLEMENTACION/FASES/FASE_FC_ANEXO_FCO_EXPEDIENTE_TALLER_DINERO_2026-12-04.md)): ruta del dinero por uso ($2.65 M en 90 días, 0 % amarrado a una unidad), viáticos sin autorreporte, taller y expediente. ⛔ Espera al PM: D1 reabrir, D2 dueño y fecha | ⏸️ |
| **MX** | Movimientos por excepción: el Diario (`/almacen/movimientos`) pasa a reportería y se auditan sólo las diferencias. **Pausada (2026-11-06).** | ⏸️ |
| **BU** | Un solo buscador: toda caja usa `applySmartSearch` (multi-token, proveedor+folio+monto como "delicias 396 248") y el usuario lo descubre; retira el duplicado `contpaqi/busqueda.ts` (ADR-056). Hoy 22/47 services migrados, 25 crudos | ⬜ |
| **DP** | Definiciones de negocio: la regla que falta se PREGUNTA en el sistema (dueño, tipo, vigencia) y contestarla es configurarla; primer consumidor, las 17 preguntas de Comisiones RD. **Pausada (2026-11-06).** | ⏸️ |
| **TOR** | Torres de control: Sistemas (servidores y carriles de Kepler) y Desarrollo (nuestra infraestructura); reemplaza `/admin/db-health`. **Pausada (2026-11-06).** | ⏸️ |
| **ALC** | Alta de clientes desde la constancia del SAT (o a mano) → crédito con firma → liga con la clave de Kepler; la Suite NO escribe `kdud` (D1-b, de Edgar). **Reabierta por Edgar el 2026-12-03** ([anexo](docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md)): *«ahora nosotros seremos el concentrador»* — el maestro de clientes pasa a la Suite. El alta YA propaga (145 de 151 claves nuevas en las 9 bases); lo que diverge es el CAMBIO: 104 fichas con nombre distinto, 147 con RFC distinto y **74 claves que son dos clientes diferentes según la base**. Falta C0: `SC` no está en el ODS (9 de 10 bases) | 🔨 |
| **DN** | Demanda negada para Compras: lo que el cliente pide y no hay. Frente 1 del [anexo A](docs/IMPLEMENTACION/FASES/FASE_DN_ANEXO_AVISO_AL_AGENDAR.md): el vendedor captura sin bloqueo y el servidor registra lo agotado al agendar (ADR-115). **aprobada por Edgar el 2026-11-07** (lo comunicó Francisco). **Pausada por el PM el 2026-12-04**: un commit en 45 días, el último el 2026-11-08. No se borra nada; vuelve a 🔨 con dueño y fecha. | ⏸️ |
| **RP** | Reporte de problema de producto: cualquiera reporta en ≤2 toques un producto mal (precio, impuesto, código de barras, descripción, margen) desde donde lo ve (ficha, POS con scan); cae como ticket en la cola Catálogo para que Compras lo corrija en Kepler. **Frente de MS** (cola + categorías + entradas precargadas, no un reporter nuevo). Dueño: Felipe/Sistemas. Abierta 2026-11-11 por Edgar | ⬜ |
| **ICR** | Inventario físico total con **cuadre a cero**: todo a cero y sólo existe lo contado; el universo es el **mapa de ubicaciones** (piso, bodega, andén, zonas especiales) y una **compuerta de cobertura** (100 % de ubicaciones cerradas + recuento de lo que pasa a cero) reemplaza a «ni un SKU sin contar»; cada peso de diferencia con causa; ajuste con fecha del corte. **Plan reemplazado por Edgar el 2026-12-01** ([plan](docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md) · [análisis](docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_ANALISIS_LINEA_BASE_2026-12-01.md) · [investigación](docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_INVESTIGACION_CUADRE_A_CERO_2026-12-01.md)); **reescrito sobre un análisis generado**: cada cifra cita su medición. Medido: exactitud de los trimestrales en Kepler **23–61 %**; lo no contado que sigue positivo es **77–95 %** sin venta; sólo **2 de 8** tiendas tienen mapa. Falta **dueño y fecha de cierre**, y las decisiones D-Z2/D-Z3/D-Z4/D-Z8. **Anexo del 2026-12-03, pedido por Edgar** ([prevención y depuración](docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md)): la negligencia de levantamiento se pesca **mientras se cuenta** (5 compuertas) y sólo lo que sobrevive va a Prevención — que existe, está repartida a 3 personas y lleva **1 expediente en toda su historia**. *Cifra: del faltante que publicó Yurécuaro, **$147,125 de $234,106 (63 %)** sale de renglones donde nunca se fijó una cantidad; 270 pares (producto, anaquel) por $163,798 se contaron en la vuelta 1 y la vuelta 2 cerró el anaquel sin volver a verlos* | 🔨 |
| **UB** | Ubicación de mercancía (almacén y tienda): código `BA053`, captura masiva, asignación por producto y **presentación** (caja/paquete/pieza de la escalera Kepler), excedente y rotación PEPS. UB.0–UB.2 en prod (#317, #324); UB.3a en PR. Piloto PH. **Aprobada por Edgar (verbal, 2026-11-13; lo comunicó Francisco)**. Anexo del 2026-11-26, pedido por Edgar: **el croquis de la sucursal se configura** ([plan](docs/IMPLEMENTACION/FASES/FASE_UB_ANEXO_PLANOGRAMA.md)) — la captura sólo sabía generar rejillas y **60 de 315 ubicaciones de PH (19 %) eran cabeceras dadas de alta como pasillos** | 🔨 |
| **RD** | Comisiones de Ruta Directa: que la quincena se calcule, se firme y se **entregue** desde la Suite. Medido el 2026-11-27: **0 de 23 corridas aprobadas, nunca**; el motor paga **−8.0 %** contra el Excel y **cero exportación**. El 89 % de esa diferencia es **un día que la ingesta trajo a medias** (23-feb: Wincaja cargó 7 de 17 sucursales) que `dias_esperados`, derivado de la propia fuente, no podía ver. Plan por capas en [`FASE_RD_CIERRE`](docs/IMPLEMENTACION/FASES/FASE_RD_CIERRE.md) + [auditoría](docs/IMPLEMENTACION/FASES/FASE_RD_ANEXO_AUDITORIA_COMISIONES_2026-11-27.md). **Abierta por Edgar el 2026-11-27** («ábrela») | 🔨 |
| **MDT** | Migración de MDTask (`IngeDavid2209/mega-dulces-app`, Railway + Firebase): 19 dominios a su dueño en la Suite o retirados; promos se cortan a MKT, personal a RH, pagos de servicios a Finanzas, el vale de servicio es dominio propio (no MS). Primero: seguridad de MDTask (contraseñas en claro) y medir `eajd`. Plan en [`FASE_MDT`](docs/IMPLEMENTACION/FASES/FASE_MDT_MIGRACION_MDTASK.md). **Abierta por Edgar el 2026-11-13** («implementemos todo»). **Pausada por el PM el 2026-12-04**: ocho commits en 45 días, el último el 2026-11-14, y sigue sin medir `eajd`. | ⏸️ |
| **CSU** | Cortes/Sucursales — **vuelve a la tabla activa** desde «entregadas 🟢» por el [anexo FB «de la factura al banco»](docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_FACTURA_AL_BANCO_2026-11-26.md) (pedido de Francisco, 2026-11-26): de cada corte y cada factura de contado, **si el dinero llegó al banco o a Caja General**, con el renglón del estado de cuenta como testigo; lo que no llegó se ve **con su causa**, nunca como silencio. Medido 1–25 nov, 8 sucursales: **$19.9 M de $27.7 M aplicados (71.9 %)** clasificados, y $5.67 M esperan a que Bancos tenga el banco de esa fecha. ⛔ Espera a Edgar: **ratificar ADR-129, D1–D3 y la clave de permiso (D7)**, los permisos de escritura en el Kepler de la 03 (`csu39_factura_no_fiscal.sql`), `KEPLER_FACTURA_NO_FISCAL_ESCRITURA=encendida` en el secreto `kepler-push`, y la migración `20261201195541` + el interruptor de la 03 (canario CSU.40) **Bloqueada por el PM el 2026-12-04**: lo que falta no es código, es la firma de Edgar (ADR-129, D1–D3, D7, el interruptor de la 03). Escribir en Kepler vivo espera firma explícita, sin plazo. | ⚠️ |
| **VER** | La versión que corre se dice, se lee y se puede nombrar: «producto · fecha» para las personas (el commit se queda para las máquinas) y el estado «en prod desde» lo escribe el acto de soltar, no una persona (ADR-122). Plan en [`FASE_VER`](docs/IMPLEMENTACION/FASES/FASE_VER_VERSION_VISIBLE.md). **NO abierta: prioridad 4** | ⏸️ |
| **CB-TR** | Traspasos entre cuentas propias: la descarga del banco (y, antes de ella, el libro de Tesorería) caza cada traspaso y la Suite escribe SOLA el `N-A-26` en Kepler, con su PDF de soporte; hoy lo teclean a mano 2 personas con días de atraso (mayo: 106 en el banco, 0 en Kepler). Anexo de CB ([plan](docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md)); C0–C3 en código y probados (98.2 % contra Kepler; escritor ejercido con COMMIT en local). **Falta: PR, ensayo desde `md` y que Edgar encienda la escritura (§4b)** **Bloqueada por el PM el 2026-12-04**: cero commits en 45 días porque el código ya está (C0–C3 probados, 98.2 % contra Kepler); espera a que Edgar encienda la escritura. ⭐ **Es la tarjeta de prioridad 1 del tablero**: Alto $ × esfuerzo S. | ⚠️ |
| **CB-DT** | Depósitos de terminal: la Suite escribe sola en Kepler el cobro (`U-A-5`) de la venta con tarjeta de cada tienda, aplicado a su corte, conforme llega la descarga del banco; reusa el escritor de cobros de `[CC.33]` ([plan](docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md)). **Abierto por Edgar el 2026-12-06.** *Cifra: en noviembre, 695 de 743 depósitos los tecleó a mano alguna de 7 personas en las tiendas, con 3 días de atraso mediano; la Suite, ninguno.* C1 en curso por lo que **el banco y el arqueo prueban juntos al centavo** (~1 de cada 5 depósitos; DDT6, Edgar 2026-12-06): el detector, el armador del cobro y el candado (C1), en código y probados; el escritor (C2) también, ensayado con `ROLLBACK` contra el Kepler vivo de dos tiendas, y la pasada que lo dispara, con su bitácora, en prod y apagada desde el 2026-12-06. La regla del día ya es sólo de la tarjeta (CB.103.2, en prod desde el 2026-12-06) y el vigía del cobro doble está probado (CB.103.3); ⛔ antes de la orden de DDT1 falta cobertura: la Suite prueba ~17 % de los depósitos, y **ninguna tienda se enciende sin su orden** (sin ella, 3 de cada 4 cobros de la Suite los teclea la tienda después: cobro doble); ⚠️ la 04 no rotula su tarjeta: no es canario sin DDT1. El resto espera el detalle de liquidaciones que Tesorería pide a BBVA y Banorte (DDT5). Faltan DDT1 (las tiendas dejan de teclear: sin ella la Suite sólo escribiría ~7 %), DDT2 (encender) y DDT3 (dueño y cierre) ⭐ **Encendida por Edgar el 2026-12-08** (*«encendámoslos y borramos los duplicados que escriban las tiendas»*) en 00–03 y 05–08; la 04 no, porque no rotula su tarjeta. La pasada del arranque escribió **7 cobros** en Kepler. Las tiendas siguen tecleando: lo que vuelvan a teclear de lo ya escrito lo cancela la Suite (`[CB.103.5]`, en C0) y, mientras, el vigía lo lista con sus dos folios. | 🔨 |
| **CB-TJ** | Compras con la tarjeta empresarial (gasolina y casetas): la descarga del banco trae el comercio y la tarjeta, y la Suite escribe sola su gasto y su pago en Kepler —al acreedor del comercio, en la sucursal de la tarjeta, ligado a su factura— con la cadena de las comisiones ([anexo](docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md)). **Abierto por Edgar el 2026-12-07.** *Cifra: en noviembre, 338 de 407 compras (≈ $585 mil) las tecleó a mano una persona, con 5 días de atraso mediano; la Suite, 2.* C0 medido: el comercio dice su acreedor (97.6 %), la tarjeta su sucursal (95.8 %) y la factura del comercio existe en 84 %. ⛔ Pero el **reparto del gasto entre departamentos no se deriva** (`[CB.110.1]`: 40 % de los gastos se reparte, lo decide la unidad y el viaje, y la tarjeta no es de una unidad; nada pasa del 72 %). **DTJ5 decidida por Edgar el 2026-12-07**: la Suite arma todo y una persona sólo confirma el reparto propuesto, hasta que la unidad se declare al cargar; el armador (C1, `[CB.111]`) está en código y probado, y C2 (`[CB.112]`, la pasada) también, **apagada**: la persona confirma el reparto y la Suite escribe solicitud, gasto y pago en el minuto, sin botón; la sombra da **46 % de compras sin un solo cambio** con dos semanas de historia. **Encendida por Edgar el 2026-12-07** (tope 100 por día y sucursal; DTJ3: la 4166 desde el 1-nov), con el ensayo con `ROLLBACK` verde en la 00. **DTJ5 cambió el mismo día: «sin intervención»** — la compra con la propuesta completa se escribe sola (la primera pasada, ≈ 86 compras y $137 mil) y lo que la Suite no sabe espera a una persona. **Escribiendo sola desde el 2026-12-07**: la primera pasada escribió 86 de 86 compras ($137 mil), cero rechazadas; 62 esperan a una persona. ⚠️ Para Contabilidad: 36 de esos gastos abonan la 203 y su pago carga la 201. Faltan DTJ1 (¿el gasto espera la factura?), DTJ2 (una compra = un gasto, medido) y DTJ4 (dueño y cierre) | 🔨 |
| **CB-EC** | Todo el estado de cuenta, escrito en Kepler y clasificado: un entregable por frente que sólo se cumple cuando la Suite **ya** escribe esa información, casada al centavo en el Cuadre 3 vías y con su clase ([anexo](docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_ESCRITO_Y_CLASIFICADO_2026-12-08.md)). Ordena y pone la misma vara a CB-TR, CB.62, PGP, CB-TJ, CB-DT y los cargos del banco. *Cifra (prod, sólo lectura, 2026-12-08): en noviembre la Suite escribió el 15 % de 5,425 movimientos; en la primera semana de diciembre, sin la cobranza, ya escribe el **80 %** y el 98 % de lo suyo casa con el banco. La cobranza —casi la mitad de las piezas— sigue **100 % a mano**, y 91 movimientos por $8.9 M quedaron sin clase.* **Propuesto el 2026-12-08** a pedido de Edgar. ⛔ Espera al PM: D1 (dueño y cierre), D2 (metas), D3 (encender CB-DT), D4 (revisión de lo escrito solo), D5 (Contabilidad, acreedores) y D8 (Finanzas deja de capturar lo encendido) | ⬜ |
| **EA** | Evaluación por apartado: cada región de una pantalla se gana su lugar (dice la verdad, la persona la necesita para decidir, pesa lo que importa), con una ficha y un veredicto que Edgar firma por pantalla. **Pedida por Edgar el 2026-12-06** («ser muy críticos con lo que mostramos, cómo se muestra y la jerarquía»). Primer frente: las cinco superficies del 13+13, **191 apartados**, ninguno visto en pantalla; dos 🔴 ya verificados en el código ([plan](docs/IMPLEMENTACION/FASES/FASE_EA_EVALUACION_POR_APARTADO.md)). D1 (b), D2 (a) y D7, firmadas. **Segundo frente, «cómo se genera»** ([anexo](docs/IMPLEMENTACION/FASES/FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)): la hoja corta, el vocabulario y los siete tipos de pantalla, firmados, con sus compuertas (texto, ficha en el commit, tipo declarado, receta por tipo). ⛔ Espera al PM: D5 (dueño y cierre; propuesto el 2026-12-11) y, del anexo, D1 (base de componentes) y D4 (qué compuertas de UI frenan) | ⬜ |
| **SE** | Entrega de equipos: el acta de laptop, celular, tablet, escáner e impresora de tickets, con folio, fotos, firma y PDF, en vez de un Word suelto. Backend construido y probado **en local** por Sistemas (declarado: 23 commits, 120 unitarias y 60 de integración); **nada empujado**. Medido en prod el 2026-12-07: el esquema no existe, la migración tiene 0 filas en el ledger y 0 roles tienen la llave. ⚠️ El denominador de su métrica (25–28 equipos) está **declarado, no contado** ([plan](docs/IMPLEMENTACION/FASES/FASE_SE_SISTEMAS_ENTREGAS.md)). ⛔ Espera a Edgar: **D1 con dueño y fecha** (propuesto Felipe desde el 2026-11-24, 13 días sin confirmar), y D1 **no se firma sin D8 de RGA** porque comparten la migración (§4b) | ⬜ |
| **RGA** | Registro de activos: cada activo de la empresa —cómputo, mobiliario y lo demás— con UNA ficha y UNA etiqueta (código + QR), y siempre se sabe dónde está: con quién, instalado, en resguardo, en reparación o de baja con dictamen. Es la mitad que creció de la tarjeta de SE cuando Sistemas pidió registrar «todo tipo de activo» ([plan](docs/IMPLEMENTACION/FASES/FASE_RGA_REGISTRO_DE_ACTIVOS.md)). ⛔⛔ **No se abre: su denominador no existe en ninguna fuente** —nadie sabe cuántos activos hay—; el primer item es contarlos con etiqueta en la mano. *Cifra (2026-12-07): el proceso que propone arranca en la orden de servicio de la Mesa, y hay **0 órdenes en toda la Mesa** sobre 185 solicitudes; en cambio la compra de activos sí arrancó, con 2 solicitudes y 4 renglones, el último el 5-dic.* ⛔ Espera a Edgar: D8 (**hoy**, junto con D1 de SE), D19 y D24 (con Francisco), D20, D18 y D16 | ⬜ |

### Entregadas — 23 fases fuera del tablero activo (🟢 beta / 🚀 en prod)

> Salieron de la tabla de arriba el 2026-11-06 para dejar espacio. **Su detalle sigue en
> [`00_ROADMAP_FASES_DETALLE.md`](docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md)**; si una vuelve a
> abrirse (bug, extensión), regresa a la tabla activa con su nuevo estado.

🚀 **en prod:** CB Conciliación bancaria · CP Conector ContPAQi · IC Inventario Continuo · CE Costo estándar de Kepler.

🟢 **beta:** B Core Comercial · C Sales Intelligence · D Catálogo+Portal B2B+Pedidos · E Telemarketing · J Logística · LT Rastreo GPS de flota · K AI product match · RA Reabastecimiento · RE Recepción de Mercancía 360 · CA CEDIS→ODS · WR Réplica Wincaja · AX Anexo de venta · OBS Ingesta sin silencio · CV Catálogo+verificador+tienda · VL VPS local · TP Calendario de Pagos · CDRP Cuadro de Resultados por Puesto · VAC Verificador acople al estándar. *(CSU Cortes/Sucursales volvió a la tabla activa el 2026-12-01 por su anexo FB.)*

---

## Documentación clave

> ⛔ **Los documentos de 40 KB para arriba NO caben en una ventana de contexto.** Abren con un
> **índice navegable** (sección → línea → KB): buscá tu tema ahí y leé sólo ese tramo con
> `sed -n 'DESDE,HASTAp' <archivo>`. Los índices los refresca `npm run docs:indices`;
> `npm run check:docs-indices` se pone rojo si quedaron rancios.
> **Leer un fragmento por grep y dar la regla por cumplida es el modo de fallar acá.**

Tamaños medidos el 2026-10-27.

| Archivo | KB | Para qué |
|---|---:|---|
| [`ONBOARDING.md`](ONBOARDING.md) | 76 | **Empezar acá** — máquina, flujo git, §8.0b protocolo de PR |
| [`docs/ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md) | 20 | ⭐⭐ **Cuándo una interfaz está BIEN**. Arriba de `DESIGN.md`: si se contradicen, gana éste |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 12 | Mapa de código: apps, dominios (libs), DBs, feeds, servicios externos |
| [`docs/MAPA_DE_MODULOS.md`](docs/MAPA_DE_MODULOS.md) | 30 | Cómo se implementa un módulo y cómo conviven (acople medido entre dominios) |
| [`docs/GLOSSARY.md`](docs/GLOSSARY.md) | 7 | Términos de dominio + nombres internos (Thot/Horus/Maat, Kepler, fases) |
| [`docs/VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md) | 365 | ⭐⭐ **FUENTE PRINCIPAL DE RAZÓN** (ADR-059): qué arbitra cada número y qué se declara. **Antes de publicar una cifra, leé su sección** |
| [`docs/GOTCHAS.md`](docs/GOTCHAS.md) | 290 | Las trampas ya vividas (RLS, transacciones, migraciones, permisos, dinero, cron). Entrá por el índice |
| [`docs/ERP_KEPLER.md`](docs/ERP_KEPLER.md) | 117 | Decode del ERP Kepler + pipeline `kepler_ods` |
| [`docs/UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) | 64 | Unidades y factores de caja (el catálogo discrepa 73.6 % con el ERP). **Antes de multiplicar dos columnas** |
| [`docs/MATRIZ_ACCESOS.md`](docs/MATRIZ_ACCESOS.md) | 43 | Accesos por puesto, generada desde prod (`npm run docs:matriz-accesos`). **Antes de crear un módulo, y regenerar al cerrarlo** |
| [`docs/ARQUITECTURA_DATOS.md`](docs/ARQUITECTURA_DATOS.md) | 18 | Schemas, tablas, FKs, flujo |
| [`docs/HISTORIA_DE_LAS_REGLAS.md`](docs/HISTORIA_DE_LAS_REGLAS.md) | 37 | La historia completa de cada regla de este archivo (texto íntegro al 2026-10-27) |
| [`docs/IMPLEMENTACION/INDEX.md`](docs/IMPLEMENTACION/INDEX.md) | 11 | Mapa de toda la documentación |
| [`00_ROADMAP_FASES_DETALLE.md`](docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md) | 229 | Detalle íntegro de las fases. Una fila por fase: `grep -n '\| **XX**'` |
| [`01_TRACKER_PROGRESO.md`](docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md) | **2,072** | Kanban en vivo. ⛔ El más grande del repo: **siempre por índice**, nunca entero |
| [`02_DECISIONES_ARQUITECTURA.md`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md) | 441 | **99 ADRs** (hasta ADR-104) |
| [`03_LOG_REVISIONES.md`](docs/IMPLEMENTACION/03_LOG_REVISIONES.md) | 1,170 | Historial de checkpoints |
| [`docs/PLAN_PLATAFORMA_B2B.md`](docs/PLAN_PLATAFORMA_B2B.md) | 28 | Visión completa — sólo al planear features grandes |

---

## Datos del entorno

- **⭐⭐ PRODUCCIÓN = el servidor `md` (`192.168.0.222`), NO Railway — desde el 2026-09-22.** Dominio `megadulcessuite.com`. DB **`pg-prod`, `192.168.0.222:5434`**, base `railway` (⚠️ **mismo nombre** que la vieja: verificá siempre por **`system_identifier`**, nunca por el nombre).
- **⛔⛔ Prod corre en k3s desde el 2026-10-01**, no en Docker Compose ([`ops/k3s/`](ops/k3s/)). Namespaces `prod` e `ingesta`; NodePorts `:30080` suite · `:30081` portal · `:30082` vendedor. Prueba de vida: `curl http://192.168.0.222:30080/api/health`. ⛔ Los **deployments** se llaman `api · caddy · cloudflared · garage · pg-prod · pg-rag · pgvector-md · portal · redis · vendor · worker` (`prod-api`/`prod-caddy` son nombres de **imagen**: `kubectl` da `not found`).
- **⭐ Se despliega solo, y desde el 2026-12-08 también se SUELTA solo** (`[OPS.CD.1]`, ADR-133): el job `sellar` del CI mueve `prod-release` en cuanto sella, sólo hacia adelante. ⛔ Antes de un `soltar.sh --volver` se apaga con `gh variable set SOLTAR_AUTOMATICO --body apagado`, o el siguiente sello deshace el regreso. *Cifra: entre sellar y soltar a mano pasaban 7 min de mediana y hasta 52.* Una migración se aplica **en cuanto se empuja**: si el código la necesita, el vigía frena y reintenta hasta que esté. El gatillo es `prod-release`, y quien lo cumple es el **servicio systemd `vigia-despliegue`** (activo en `md` desde el 2026-11-14), no el `crontab` —ese renglón sigue comentado, y creerle manda a desplegar a mano algo que ya se está desplegando—. *Medido el 2026-11-23: soltado `e80e10be4`, el vigía arrancó en 10 s, verificó `ci-green` y migraciones y bajó las imágenes de GHCR.* El detalle vigente está en [`ops/README.md`](ops/README.md) (al día desde el 2026-11-02), y la skill `entrega` lleva el carril entero. ⛔ **Soltar no es desplegar, y desplegar no es haber llegado**: el único testigo es `/api/health`.
- Migraciones en prod: **una por una** con `apply-one-migration-prod.js` (⛔ nunca `migrate:latest`: hay **dos** `knex_migrations`). Runbook: [`ops/prod/RUNBOOK-despliegue.md`](ops/prod/RUNBOOK-despliegue.md).
- ⚠️ **Railway = prod VIEJA y congelada** (sin escrituras desde el 23-sep). Medir contra eso **triunfa en el lugar equivocado** (ya costó una auditoría entera y una migración aplicada al clúster muerto). ⛔⛔ **A dónde apunta tu `.env` NO se hereda: se mide.** Esta línea decía «el `FLEET_DB_URL` del `.env` local todavía apunta ahí» y el 2026-11-25 se midió **falso** en la máquina de Edgar: `DATABASE_URL`, `DATABASE_URL_NEW` y `FLEET_DB_URL` apuntan a **`192.168.0.222:5434`, prod VIVA**. El filo corre para los dos lados, y el segundo es el peligroso: creerle a esta línea y correr un script «inofensivo» es **tocar producción**. Antes de correr algo que lea el `.env`, imprimí **el host** (nunca la URL entera: lleva credenciales) y, si escribe, el **`system_identifier`** — las dos bases se llaman `railway`.
- **⭐ La ingesta** corre en `md` (`ssh superoot@192.168.0.222`) desde el 2026-09-11, sin sesión de usuario; ahí vive la fuente (Postgres `:5433` con las réplicas lógicas de las sucursales). En `.249` sólo quedan los 3 carriles de Wincaja y el respaldo. **Qué corre dónde, medido: [`ops/README.md`](ops/README.md).**
- **Desarrollo:** stack Docker local (`npm run dev:up`, `.env.dev.example`). ⛔ `192.168.0.245` ya no se usa. Los smoke tests exigen destino seguro (`assert-safe-target`).
- **Primer tenant:** `mega_dulces`, UUID `00000000-0000-0000-0000-00000000d01c`.
- Pendientes de decidir: WhatsApp BSP (ADR-006) · LLM provider (ADR-007) · partner fintech (ADR-008).

---

## ADRs

Vigentes, con su razonamiento, en [`02_DECISIONES_ARQUITECTURA.md`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md). **Leé ahí antes de contradecir una decisión, no de memoria.** Los que gobiernan el día a día: **ADR-010** multi-tenancy (`tenant_id` + RLS) · **ADR-040** integrar, no construir (ContPAQi = SoR contable) · **ADR-056** verdad y procedencia · **ADR-059** la cifra se ARBITRA contra un testigo del mismo ERP y grano · **ADR-054** el permiso es una CLAVE, no una tupla.

---

## Notas de operación con Claude

- **Avanzar sin pausas largas y tomar decisiones razonables.** Las de herramienta, diseño y proceso las toma Claude y las anuncia con su porqué; se pregunta sólo lo que es de Edgar (dinero, personas, prioridades de negocio, acciones irreversibles o hacia afuera).
- **Estilo CONCISO**: confirmación + qué sigue; el tracker registra el detalle. Expandir sólo ante un bug raro o una decisión de arquitectura.
- **Commits:** `feat([A.0mt.1.1]): descripción`, código del tracker entre corchetes.
- **Al cerrar item:** `[x]` + ✅ + fecha · **al cerrar sprint:** entry en `03_LOG_REVISIONES.md` con lecciones · **finding nuevo:** a `AUDITORIA_BASE_INICIAL.md`.

---

## Design System («Mercado», 2 surfaces)

> ⭐⭐⭐ **LA LEY ESTÁ EN [`docs/ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md)**: cuándo una interfaz está bien, en cinco capas (**veracidad · alcance · comprensión · sencillez · respeto**). Ley 0: **«Nada afirma lo que no es, y todo lo que importa se puede alcanzar.»** `DESIGN.md` y las skills son cómo se cumple con «Mercado»; si se contradicen, **gana el estándar**.

**Dos skills, porque construir y auditar son oficios distintos:** [`diseno`](.claude/skills/diseno/SKILL.md) para **escribir o cambiar** frontend (obligatoria) · [`auditoria-diseno`](.claude/skills/auditoria-diseno/SKILL.md) para **juzgar** una pantalla existente. *Cifra: una auditoría de `/finanzas/caja-general` no vio un libro que publicaba 248 movimientos y pintaba 100 ($1,943,998.57 invisibles): las compuertas verifican PRESENCIA de piezas, no que un rótulo mienta.* Todo instrumento que escribas arranca con un control cuya respuesta ya conocés.

⛔⛔ **Antes de generar una interfaz, cinco preguntas POR ESCRITO** ([`diseno` §0b](.claude/skills/diseno/SKILL.md)): qué debe ver el usuario y en qué orden · qué no · qué accesibilidad necesita la información · si está ligada a otro proceso · si este proceso la debe ver. *Cifra (2026-10-29): una sesión «simplificó» `/compras/oc-abiertas` y dejó la lista por la orden más vieja (un clic extra cada vez), sin el folio de la requisición que la originó (el dato existía en 35 OC) y con ~17 piezas de marco; lo encontró el PM, no una compuerta.* La gente se abruma: cada pieza se gana su lugar.

⭐⭐ **La hoja corta se lee ENTERA antes de generar o cambiar una pantalla: [`docs/REGLAS_DE_INTERFAZ.md`](docs/REGLAS_DE_INTERFAZ.md)** (22 reglas, menos de 6 KB) y, para todo texto que ve el usuario, [`docs/VOCABULARIO_DE_PANTALLA.md`](docs/VOCABULARIO_DE_PANTALLA.md). Cada pantalla se arma y se audita con la anatomía de **su tipo** ([`docs/TIPOS_DE_PANTALLA.md`](docs/TIPOS_DE_PANTALLA.md), siete): `diseno` y `auditoria-diseno` leen los mismos tres. *Cifra (2026-12-07): lo obligatorio de la guía completa suma 164–215 KB, más de cuatro veces lo que cabe en una lectura; entre 645 y 839 párrafos explicativos y 659 errores del servidor pintados tal cual llegaron a pantalla ([investigación](docs/IMPLEMENTACION/FASES/FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)).*

- **Storefront** (`/portal/*`): Poppins de display (sólo aquí) + Hanken Grotesk + Geist Mono. Decoración intencional, ilustraciones SVG, densidad cómoda. Fraunces se retiró el 2026-06-24.
- **Operations** (`/dashboard/*`, `/comercial/*`, `/logistica/*`, `/admin/*`, `/vendor/*`, `/telemarketing/*`): **sin Poppins ni ilustraciones**. Page-head Hanken Bold. Tabla densa + master-detail. Densidad compact++. Tesis «esto es serio».

Comparten: neutros **Zinc** de PrimeNG Aura, una sola familia en las 3 apps y los dos modos (2026-09-14; Stone se retiró), sunset acción (`--action`), IA ember (mata morado `#8b5cf6` y azul `#2563EB`), dark **zinc `#09090B`** en las 3 apps (el espresso se retiró el 2026-09-14; mata `#000` puro), escala de radios. Tokens en [`libs/design-tokens/tokens.css`](libs/design-tokens/tokens.css), **archivo único para las 3 apps**. No desviarse sin aprobación. La migración Operations de `tokens.css` está aplicada desde el 2026-06-16.
