# Contexto del proyecto Trade Marketing (auto-cargado por Claude Code)

> Se lee en **cada sesión de cada dev**: cada línea se paga muchas veces. Tope: **menos de 200 líneas**,
> porque un archivo más largo baja el apego (documentación de Claude Code). Aquí no entra texto nuevo: una ley
> nueva entra con su candado o reemplazando a otra, y lo que sólo vale en una carpeta va a
> [`.claude/rules/`](.claude/rules/) (se carga al tocar esa carpeta) o a una skill. ⛔ **No borres la cifra de una
> ley**: es lo que impide racionalizarla. Las 26 reglas anteriores, íntegras, y dónde quedó cada una:
> [`HISTORIA_DE_LAS_REGLAS.md`](docs/HISTORIA_DE_LAS_REGLAS.md#2026-12-09--las-26-reglas-se-funden-en-16-leyes) (ADR-134).

## Antes de generar cualquier cosa, de un rótulo a un módulo

Se lee entera [«Cómo trabajamos juntos»](docs/METODO_DE_TRABAJO.md#a-cómo-trabajamos-juntos-de-cualquier-tamaño). Lo mínimo:

- **La ficha antes que el código**: acto, quién, cuándo, tamaño, datos, heredado, decisiones, rebanadas y pruebas. El
  **tamaño se cuenta** con las cinco preguntas del [método §A.5](docs/METODO_DE_TRABAJO.md#a5-el-tamaño-se-cuenta-no-se-supone); en lo mediano y lo grande no se escribe código sin el «sí» de Edgar.
- **Cada rebanada recorre las capas C0 dato → C1 dominio → C2 API → C3 interfaz → C4 proceso**, delgada y
  verificada, antes de abrir la siguiente ([método §1](docs/METODO_DE_TRABAJO.md#1-las-capas--el-eje-que-secuencia);
  experimento firmado el 2026-12-09, se revisa el 2027-01-08), y **se prueba y se simula antes de que la use una persona**: en el CI o en una copia, nunca sobre lo vivo ([§A.3b](docs/METODO_DE_TRABAJO.md#a3b-probar-y-simular)).
- **Una advertencia frena o se firma.** Un «NO MEDIDO» o «sin validación visual» de algo que va a uso real es un
  alto o una decisión de Edgar por escrito, nunca una nota.
- **Terminado es haber mirado el resultado**: el CI completo por job, la pantalla con la cuenta del papel y en su
  equipo, la cifra contra su testigo. Al cerrar se dice «Miré: …» o «no miré».
- **Antes de generar, quién lo va a leer.** Un documento nuevo sólo entra si reemplaza o cierra otro, y el avance
  se mide en items cerrados, no en líneas escritas.

## ⛔ Nunca, sin autorización explícita

1. **Crear un importer.** Todo dato sale del ODS (`kepler_ods.*`) por vista. Si no se puede derivar, parar y decirlo.
2. **Copiar una tabla** (`*_bak`, la misma en otro schema, una 2ª materialización). Se deriva o se extiende la que existe.
3. **Compilar o levantar el backend en local** (`nx serve`, `nx build`, `node dist/...`). Compila el CI; se verifica
   leyendo prod; lo niega `candados-de-sesion.js`. *Cifra: un backend local dejó 6 conexiones abiertas en la base de producción.*
4. **Invocar Python.** Node/TS/JS, SQL, PowerShell/Bash. Lo frena `bloquea-python.js`. *Cifra: 9 procesos colgados
   quemaban 8.8 de 12 núcleos.*
5. **Borrar tablas, columnas o migraciones aplicadas** en prod.
6. **Hacer push o abrir un PR** (Claude; los devs sí empujan a `main`). El push pide confirmación (`candados-de-sesion.js`).
7. **Tocar CORS o credenciales.** El `.env` no se lee ni se edita desde la sesión: lo niegan el hook y `settings.json`.
8. **Crear ramas o worktrees.** Se trabaja sobre `main`, en el checkout compartido, commiteando con pathspec.
9. **Escrituras pesadas en horario hábil.** *Cifra: un `CREATE MATERIALIZED VIEW` sostuvo 22 min el candado de migraciones.*
10. **Soltar algo a prod en la veda de un evento en vivo** (inventario, arranque con gente). Desde 7 días antes no
    entra nada nuevo a su alcance; sin ensayo con gente real aprobado 2 días antes, se mueve la fecha; y el día del
    evento no sale a prod **nada, de ningún módulo**, salvo el arreglo que se pidió. *Cifra: cada push reinicia la API, y el 8-dic se reinició con gente contando.*
11. **Intervenir por fuera del sistema con gente operando**: ni datos, ni papeles, ni estados por la API o la base.
    Se usa una acción del sistema o se ensaya en una copia. *Cifra: cambiar por la API a tres contadores canceló 136 recuentos.*

## Las 16 leyes — valen para todo módulo, pantalla o integración

> Cada una con su cifra y su candado: ✅ la frena · ◐ en parte · ⬜ todavía es intención, se cumple a mano y se declara.

**C0 · Dato**
1. **Una sola fuente.** El dato del ERP sale de `kepler_ods` por vista; nada se copia. Una fuente nueva no se
   adivina: se contrasta contra un testigo y se prueba la unidad ([`ERP_KEPLER.md`](docs/ERP_KEPLER.md) §5).
   — *Una tabla de cobranza quedó vacía en prod porque su importer nunca corrió.* ◐
2. **Toda magnitud dice qué es y viaja en un solo tipo**: el dinero, con su moneda y si lleva impuestos (en compras,
   con impuestos desde el pedido); la cantidad, con su unidad, su factor y su equivalente en la unidad base; la
   fecha, con su zona. Se convierte en un solo lugar. — *El factor de caja del ERP coincide con el del catálogo en
   el 4.1 % de los casos.* ◐ `check:montos`, `check:unidades`

**C1 · Dominio**
3. **Todo documento es una máquina de estados.** Lo asentado no se edita ni se borra: se cancela o se revierte con
   otro documento. Ningún estado se queda sin salida; cada cambio dice quién, cuándo y por qué; la transición pasa
   por un solo método del servidor, en todos los caminos que escriben. — *Pagos tenía 104 de 109 detenidos en un paso.* ⬜
4. **Cada peso y cada pieza cuadra con tres controles**: la suma, uno por cada documento y un testigo externo. Un
   documento se salda, no se consume. — *Con el predicado roto, 1,107 de 1,119 seguían cuadrando.* ◐ Cuadre 3 vías
5. **Una regla de negocio es un dato con dueño y vigencia**, nunca un número ni un folio escrito en el código.
   — *Quién recuenta se decidió en vivo, y el folio quedó escrito en el código.* ⬜

**C2 · Escritura e integración**
6. **Toda escritura es completa o no ocurre, y repetirla no duplica**: llave de idempotencia, y lo que dispara sale
   por una bandeja en la misma transacción. Un endpoint que escribe no está probado hasta que corrió contra base
   real, con el rol de la app y con lo que manda la pantalla; al agregar `NOT NULL` o cambiar una PK se recorren
   todos los caminos que insertan. — *Un arqueo quedó 8 días en cero filas por una columna que sólo un camino llenaba.* ◐
7. **Cada frontera tiene contrato**: entre módulos, sólo por lo que el módulo publica; con el ERP, ContPAQi o el
   banco, por una capa que traduce y no decide. Escribir afuera exige interruptor y ensayo. — *74 claves de cliente
   son dos clientes distintos según la base.* ◐
8. **El permiso es una llave por acto y se reparte** (un módulo no está entregado hasta que su permiso está repartido
   en prod), **y el aislamiento por tenant se prueba**: tablas nuevas con `tenant_id` UUID NOT NULL y campos de
   auditoría, vistas con `security_invoker`, `SET LOCAL`, índices únicos con `tenant_id`, y nunca probar como
   superusuario. — *72 vistas leen tablas con RLS como superusuario: con un tenant no fugan; con el segundo, sí.* ◐

**Estructura**
9. **Una sola pieza por acto en todo el ERP, y se busca antes de crear otra.** Un primitivo inventado en una fase va
   a `libs/` o queda como deuda con nombre (ADR-056). — *Ocho fases inventaron cada una su bandeja de hallazgos.* ◐
10. **Cada acto vive en un solo lugar, y una tarea lee pocos archivos**: módulos partidos por acto, límites entre
    módulos que se verifican solos y conocimiento cargado donde se usa. No hay tope de líneas: lo medido es cuánto
    lee la tarea. — ✅ límites de Nx en los 20 proyectos; ◐ reglas por carpeta

**C3 · Interfaz** — la ley de diseño es [`ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md)
11. **Cada pantalla es de un tipo y cierra un acto para un papel**: muestra primero lo que espera su decisión, con
    una sola acción primaria y la densidad de su equipo. — *El paso detenido de Pagos aparecía en tercer lugar.* ◐
12. **Toda cifra se recorre hasta su documento, y ningún rótulo dice algo distinto de lo que muestra.** Lo no medido
    se declara (`unknown`, `measured: false`, «NO MEDIDO»), nunca se pinta como cero ni como verde. — *Un libro
    decía 248 movimientos y pintaba 100.* ◐ `check:cifra`
13. **Ninguna acción pierde ni duplica trabajo**: se puede deshacer, lo irreversible se confirma, el doble clic no
    repite y lo que el sistema ya sabe no se pide. — *Pagos pedía 30 clics donde bastaban 6.* ⬜
14. **Toda pantalla se arma con las piezas del sistema**, que el agente consulta y el lint hace cumplir: cada tipo de
    pantalla es una plantilla con todos sus estados. — *203 pantallas no distinguían cargando, vacío y error.* ◐ `check:pantalla`

**C4 · Proceso y verificación**
15. **Nada sale sin que lo use su papel, en su equipo y con datos reales**, y lo nuevo se puede apagar por sucursal.
    — *9 de los 26 errores del 13+13 eran de pantallas que nadie usó con su papel.* ⬜
16. **Lo que no admite excepción lo frena un candado, y la prueba no la dicta el código que prueba.** Toda compuerta
    tiene su prueba negativa; el valor esperado sale de un testigo; la sesión que implementa no cambia una prueba que ya
    existía sin pedirlo, ni las listas de excepciones, que sólo bajan; un caso que se salta solo no cuenta como verde; un commit que cambia un
    número lleva la medición antes y después. — *La batería del inventario estuvo roja dos días sin frenar nada.* ◐
    editar una prueba de `main` o una lista de excepciones pide confirmación (`candados-de-sesion.js`); la batería del inventario frena el sello (`check-sello-exige.js`)

## Modo de trabajo

- **4 devs** (lead y PM: Edgar) con mucho apoyo de Claude Code. Los `.md` del repo son la memoria compartida (la de
  Claude no se comparte). Dev nuevo: [`ONBOARDING.md`](ONBOARDING.md) (§8.0 `npm run hooks:install`, obligatorio por
  máquina) y, para su Claude, [`docs/CLAUDE_ONBOARDING.md`](docs/CLAUDE_ONBOARDING.md).
- ⛔⛔ **Sobre `main`, en el checkout compartido**: commit **siempre con pathspec** (`git commit -- <rutas>`), nunca
  `git add -A` ni `--amend`. *Cifra: un commit sin pathspec borró 4,887 archivos.* Lo que creás, lo borrás.
- ⭐⭐ **El carril de entrega —PR, pull, push, soltar, migración— vive en la skill [`entrega`](.claude/skills/entrega/SKILL.md)**,
  que se carga antes de tocarlo. Soltar no es desplegar; el testigo de que algo llegó es `/api/health`, que no toca la base.
- **`main` protegida**: exige build y secret scan, bloquea force-push; `enforce_admins: false`. El PR es el carril del
  CI, no una revisión. ⛔ **El repo es PÚBLICO**: nada de cifras del negocio ni credenciales en un `.md`, y está
  prohibido un runner propio de Actions.
- **El candado de producción es `ci-green`**: `sellar` lo mueve cuando pasan build, secret scan y la batería del
  inventario (ADR-134 D5), y lo sellado se despliega solo (ADR-133). Lo rojo de otros jobs sí llega a prod.
- **Lo que ya se ejecuta** ([`.claude/settings.json`](.claude/settings.json), [`scripts/hooks/`](scripts/hooks/)):
  `bloquea-python.js`, `candados-de-sesion.js` (push, prueba de `main` y lista de excepciones piden confirmación;
  backend local y `.env`, negados), `verifica-al-cerrar.js` (compuertas rápidas al terminar el turno) y `recuerda-diseno.js`.
- **Migraciones**: se **generan** (`node scripts/nueva-migracion.js <nombre>`; ⚠️ `npm run migrate:new` corre
  `migrate:latest`), idempotentes (`hasColumn` antes de `addColumn`), y en prod **una por una** con la skill
  `entrega`, nunca `migrate:latest`. *Cifra: 187 de 1,084 migraciones compartían marca de tiempo.*
- **Commits**: `feat([A.0mt.1.1]): descripción`, con el código del tracker entre corchetes. Antes de un PR, el
  protocolo de [`ONBOARDING.md` §8.0b](ONBOARDING.md), punto por punto contra tu diff.
- **Claude avanza sin pausas largas**: las decisiones de herramienta, diseño y proceso las toma y las anuncia; a
  Edgar se le pregunta sólo lo suyo (dinero, personas, prioridad, lo irreversible o hacia afuera), todo junto y con
  recomendación. Estilo conciso. La profundidad la fija `effortLevel` (`medium`, decisión de Edgar).

## Qué es el proyecto

**Suite operativa de Mega Dulces** (distribuidora de dulces en MX, 9 sucursales): trade marketing, comercial, compras,
almacén, logística, finanzas, contabilidad, RH y portal B2B, **multi-tenant con RLS**. **ERP: Kepler** (un Postgres por
sucursal): la suite lo lee por el ODS y sólo escribe en él detrás de interruptores (ley 7). ⛔ **El POS Wincaja se retiró**:
dejó de alimentarse en sep-2026 (medido en prod: **cero** movimientos desde octubre), así que `wincaja.*` es histórico y no se lee
como vivo; la caja de mostrador es la fase PDV. Contabilidad: **ContPAQi** es el sistema de registro (ADR-040). El **stack**
está en `package.json`, no acá: cuando se escribía «NestJS 11» el repo ya iba en la 12. Prod corre en k3s sobre `md`.
Mapas: [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`MAPA_DE_MODULOS.md`](docs/MAPA_DE_MODULOS.md) · [`ARQUITECTURA_DATOS.md`](docs/ARQUITECTURA_DATOS.md). Pendientes de decidir: WhatsApp BSP (ADR-006), LLM (ADR-007), fintech (ADR-008).

## Entorno — lo que no se puede ignorar

- **Producción es el servidor `md` (`192.168.0.222`) en k3s, NO Railway.** Base `pg-prod` en `:5434`, base `railway`
  (⚠️ el mismo nombre que la vieja: verificá siempre por `system_identifier`). Prueba de vida:
  `curl http://192.168.0.222:30080/api/health`. ⚠️ **Railway es la prod vieja y congelada**: medir ahí triunfa en el
  lugar equivocado.
- ⛔⛔ **A dónde apunta tu `.env` se mide, no se hereda.** En la máquina de Edgar apunta a **prod viva**. Antes de
  correr algo que lea el `.env`, imprimí el **host** (nunca la URL: lleva credenciales) y, si escribe, el `system_identifier`.
- **Primer tenant:** `mega_dulces`, `00000000-0000-0000-0000-00000000d01c`. TZ del backend: `America/Mexico_City`.
- Despliegue, ingesta, desarrollo local y pruebas en CI: [`ops/README.md`](ops/README.md) y la regla
  [`entorno`](.claude/rules/entorno.md), que se carga al tocar `ops/`, `database/`, `scripts/` o `.github/`.

## Dónde está cada cosa

> ⛔ Los documentos de 40 KB para arriba abren con un **índice navegable** (`npm run docs:indices`): buscá tu tema y
> leé sólo ese tramo. **Leer un fragmento por grep y dar la regla por cumplida es el modo de fallar acá.**

| Archivo | Para qué |
|---|---|
| [`docs/METODO_DE_TRABAJO.md`](docs/METODO_DE_TRABAJO.md) | ⛔⛔ Cómo se ordena y se hace el trabajo; §A, cómo trabajamos juntos |
| [`00_ROADMAP_FASES_DETALLE.md`](docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md) | **El estado de las fases** (arriba, entre marcadores) y el detalle de cada una |
| [`01_TRACKER_PROGRESO.md`](docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md) | Kanban vivo. ⛔ El más grande del repo: siempre por índice |
| [`02_DECISIONES_ARQUITECTURA.md`](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md) | Los ADR, que se leen antes de contradecir una decisión. Los del día a día: 010 multi-tenancy, 040 integrar y no construir, 054 el permiso es una clave, 056 verdad y procedencia, 059 la cifra se arbitra contra un testigo, 133 lo sellado se suelta solo, 134 las leyes |
| [`03_LOG_REVISIONES.md`](docs/IMPLEMENTACION/03_LOG_REVISIONES.md) | Historial de checkpoints, con sus lecciones |
| [`docs/VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md) | ⭐⭐ Qué arbitra cada número (ADR-059): antes de publicar una cifra |
| [`docs/GOTCHAS.md`](docs/GOTCHAS.md) | Las trampas ya vividas (RLS, transacciones, migraciones, permisos, dinero) |
| [`docs/ERP_KEPLER.md`](docs/ERP_KEPLER.md) · [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) | El ERP, el ODS y sus unidades: antes de multiplicar dos columnas |
| [`docs/ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md) | ⭐⭐ Cuándo una interfaz está bien; gana sobre todo lo demás de diseño |
| [`docs/MATRIZ_ACCESOS.md`](docs/MATRIZ_ACCESOS.md) | Accesos por puesto: antes de crear un módulo, y se regenera al cerrarlo |
| [`docs/HISTORIA_DE_LAS_REGLAS.md`](docs/HISTORIA_DE_LAS_REGLAS.md) | De dónde sale cada ley y dónde quedó cada regla anterior |
| [`docs/IMPLEMENTACION/INDEX.md`](docs/IMPLEMENTACION/INDEX.md) | Mapa de toda la documentación |

## Tracking (mantener vivo)

- **Estados por item:** ⬜ TODO · 🔨 EN CÓDIGO · 🧪 PROBADO · 🚀 STAGING · ✅ PROD · ⚠️ BLOCKED · ❌ REVERTED.
  ⭐ **🧪 no es cerrar**: cierra ✅, ⏸️ o ❌.
- Item que cambia de estado: tracker. Checkpoint: log con sus lecciones. Decisión técnica: ADR. Finding nuevo:
  [`AUDITORIA_BASE_INICIAL.md`](docs/IMPLEMENTACION/AUDITORIA_BASE_INICIAL.md). Feature relevante: [`CHANGELOG.md`](CHANGELOG.md).
- **Fases:** el estado lo lleva el PM en el [«Tablero PM»](https://github.com/users/edgarcg-01/projects/2); si el tablero
  y la tabla discrepan, manda el tablero. Una fase nueva copia [`_PLANTILLA_FASE.md`](docs/IMPLEMENTACION/FASES/_PLANTILLA_FASE.md)
  y **agrega su fila al estado de las fases**: sin fila, la fase no existe. No hay tope de fases 🔨: cada una tiene
  dueño y cierre comprometido (`node .claude/skills/pm/caducidad.js`) y el flujo se publica (`node .claude/skills/pm/tablero.js`).

## Convenciones técnicas

- snake_case en la base y en `role_name`; URLs, query params, DTO y columnas nuevas en **inglés** (español sólo para
  términos de dominio como `folio`). Fechas con `libs/platform-core/src/lib/date/mx-date.ts`. `Logger` de NestJS, no
  `console.log` (⬜ sin regla de eslint que lo frene: se cumple a mano). Diffs de `role_permissions` JSONB con
  `permissions -> 'KEY' IS NULL`, no `?`.

## Diseño («Mercado»)

La ley es [`ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md). Para escribir o cambiar frontend, la skill
[`diseno`](.claude/skills/diseno/SKILL.md) (obligatoria); para juzgar una pantalla, [`auditoria-diseno`](.claude/skills/auditoria-diseno/SKILL.md).
Antes de generar una pantalla: las cinco preguntas por escrito, [`REGLAS_DE_INTERFAZ.md`](docs/REGLAS_DE_INTERFAZ.md) y
[`VOCABULARIO_DE_PANTALLA.md`](docs/VOCABULARIO_DE_PANTALLA.md) enteras, y su tipo en [`TIPOS_DE_PANTALLA.md`](docs/TIPOS_DE_PANTALLA.md).
Las superficies, tipografías y tokens se cargan solos al tocar un archivo de interfaz: [regla `diseno`](.claude/rules/diseno.md).
