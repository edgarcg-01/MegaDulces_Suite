# Contexto del proyecto Trade Marketing (auto-cargado por Claude Code)

> Se lee en **cada sesión de cada dev**. Aquí sólo va lo que evita un error en cualquier tarea; tope, **150 líneas**.
> Lo de una capa o carpeta va, con su cifra, a [`.claude/rules/`](.claude/rules/), que se carga sola al tocarla; un
> procedimiento va a una skill; lo que no admite excepción, a un hook. Una regla nueva reemplaza a otra. ⛔ **No borres la
> cifra de una ley ni cambies su número**: cientos de lugares las citan así. De dónde sale cada una:
> [`HISTORIA_DE_LAS_REGLAS.md`](docs/HISTORIA_DE_LAS_REGLAS.md) (ADR-134 y ADR-138).

**Qué es:** la suite operativa de Mega Dulces (distribuidora de dulces en MX, 9 sucursales): comercial, compras, almacén,
logística, finanzas, contabilidad, RH y portal B2B, multi-tenant con RLS. **El ERP es Kepler**, un Postgres por sucursal:
se lee por el ODS (`kepler_ods.*`) y lo escribe la Suite (ley 7). La contabilidad se registra en ContPAQi (ADR-040).
⛔ El POS Wincaja se retiró en sep-2026: `wincaja.*` es histórico y no se lee como vivo.

## ⛔ Nunca, sin autorización explícita

1. **Crear un importer.** Todo dato sale del ODS por vista. Si no se puede derivar, parar y decirlo.
2. **Copiar una tabla** (`*_bak`, la misma en otro schema, una 2ª materialización). Se deriva o se extiende la que existe.
3. **Compilar o levantar el backend en local** (`nx serve`, `nx build`, `node dist/...`). Compila el CI; se verifica
   leyendo prod. *Cifra: un backend local dejó 6 conexiones abiertas en la base de producción.* 🔒 hook
4. **Invocar Python.** Node/TS/JS, SQL, PowerShell/Bash. *Cifra: 9 procesos colgados quemaban 8.8 de 12 núcleos.* 🔒 hook
5. **Borrar tablas, columnas o migraciones aplicadas** en prod.
6. **Hacer push, abrir o mergear un PR** (Claude). El push pide confirmación. 🔒 hook
7. **Tocar CORS o credenciales.** El `.env` no se lee ni se edita desde la sesión. 🔒 hook
8. **Editar en el checkout compartido, o dejar vivos una rama o un worktree ya entregados.** Se trabaja como dice «El
   carril». *Cifra: el árbol único llegó a 183 commits de atraso, con 286 archivos modificados y 38 stashes.*
9. **Escrituras pesadas en horario hábil.** *Cifra: un `CREATE MATERIALIZED VIEW` sostuvo 22 min el candado de migraciones.*
10. **Soltar algo a prod en la veda de un evento en vivo** (inventario, arranque con gente). Desde 7 días antes no
    entra nada nuevo a su alcance; sin ensayo con gente real aprobado 2 días antes, se mueve la fecha; y el día del
    evento no sale a prod **nada, de ningún módulo**, salvo el arreglo que se pidió. *Cifra: cada push reinicia la API, y el 8-dic se reinició con gente contando.*
11. **Intervenir por fuera del sistema con gente operando**: ni datos, ni papeles, ni estados por la API o la base.
    Se usa una acción del sistema o se ensaya en una copia. *Cifra: cambiar por la API a tres contadores canceló 136 recuentos.*

## El carril: una sesión, un worktree, y se entrega a `main`

> **El PR dejó de ser obligatorio el 2026-12-29** (Edgar: «eso vuelve lento el desarrollo»), seis días después de
> que ADR-138 lo impusiera. Lo que el PR compraba —una revisión— acá casi nadie la hacía: cada dev mergeaba el
> suyo. Lo que costaba era un ciclo de CI entero por entrega, con ocho sesiones trabajando a la vez. **El worktree
> por sesión se queda**, porque resuelve otra cosa: que no se pisen.

```bash
git fetch origin && git worktree add --no-track -b <tema> .claude/worktrees/<tema> origin/main   # la sesión se abre ahí
git commit -m "feat([A.0mt.1.1]): qué cambia" -- <rutas>                                         # siempre con pathspec
git push origin HEAD:refs/heads/main                                                             # medido contra la punta viva
git worktree remove .claude/worktrees/<tema> && git branch -D <tema>                             # en cuanto entró
```

- ⛔ **Sin enlazar `node_modules`**: dentro de `.claude/worktrees/` se resuelve solo, y un enlace ya destruyó el del
  checkout principal. Tampoco se copia el `.env`. Nunca `git add -A`, `--amend`, `--no-verify` ni `git stash` a secas.
  *Cifra: un commit sin pathspec borró 4,887 archivos.*
- **Se entrega empujando a `main`.** Sin PR de por medio, **el push es el único momento en que se mide lo que entra**:
  `git fetch` y `--numstat` contra la punta viva **antes** de empujar, y las 47 compuertas del pre-push son lo que
  queda entre un defecto y producción. ⛔ **Empujar es desplegar: en veda no se empuja.**
- **El PR sigue existiendo para lo que lo necesita**: un cambio grande que alguien tiene que mirar, o uno que toca
  un archivo de [`CODEOWNERS`](.github/CODEOWNERS) (migraciones, Kepler, permisos, CI, `ops/`), que espera la
  aprobación de Edgar. Deja de ser el camino por omisión. El auto-merge está apagado (`node scripts/auto-merge.js`).
- **Con `main` en rojo no entra nada nuevo, sólo el arreglo.** *Cifra: `Lint & test` pasó 45 corridas seguidas en rojo.*
  Se lee por job, porque GitHub marca «success» con ése caído. `Caja General · base real` no cuenta (Edgar, 2026-12-24).
- **Una fase, un dueño.** Antes de tocar la de otro se le avisa.
- **Llegar a prod:** lo que sella el CI se despliega solo (ADR-133), y el testigo es `/api/health`. ⭐⭐ La skill
  [`entrega`](.claude/skills/entrega/SKILL.md) se carga **antes** de cualquier pull, push, PR o migración; lo que hay
  que revisar antes de entregar está en [`PROTOCOLO_DEL_PR.md`](docs/PROTOCOLO_DEL_PR.md) y vale igual sin PR de por
  medio, porque son controles sobre el cambio, no sobre la forma de mandarlo («ONBOARDING §8.0b» para quien lo cite así).
- **Migraciones:** se generan (`node scripts/nueva-migracion.js <nombre>`; ⚠️ `npm run migrate:new` corre
  `migrate:latest`), idempotentes, y en prod **una por una**. *Cifra: 187 de 1,084 compartían marca de tiempo.*
- ⛔ **El repo es PÚBLICO**: ni cifras del negocio ni credenciales en un `.md`, y ningún runner propio de Actions.

## Cómo se hace el trabajo

Antes de generar algo se lee [«Cómo trabajamos juntos»](docs/METODO_DE_TRABAJO.md#a-cómo-trabajamos-juntos-de-cualquier-tamaño). Lo mínimo:

- **La ficha antes que el código**, y el **tamaño se cuenta** con las cinco preguntas del [método §A.5](docs/METODO_DE_TRABAJO.md#a5-el-tamaño-se-cuenta-no-se-supone).
  En lo mediano y lo grande no se escribe código sin el «sí» de Edgar.
- **Cada rebanada recorre C0 dato → C1 dominio → C2 API → C3 interfaz → C4 proceso**, delgada y verificada, antes de
  abrir la siguiente ([método §1](docs/METODO_DE_TRABAJO.md#1-las-capas--el-eje-que-secuencia); se revisa el 2027-01-08). Se prueba en el CI o en una
  copia, nunca sobre lo vivo, antes de que la use una persona ([§A.3b](docs/METODO_DE_TRABAJO.md#a3b-probar-y-simular)).
- **Una advertencia frena o se firma.** Un «NO MEDIDO» de algo que va a uso real es un alto o una decisión de Edgar por escrito.
- **Terminado es haber mirado el resultado**: el CI por job, la pantalla con la cuenta del papel y en su equipo, la
  cifra contra su testigo. Al cerrar se dice «Miré: …» o «no miré».
- **Un 🧪 de más de 14 días** se prueba con su papel, o se cierra ✅, ⏸️ o ❌. *Cifra: en 30 días abrieron 10 fases y salieron 2.*
- **Un documento nuevo sólo entra si reemplaza o cierra otro.** El avance se mide en items cerrados.
- **Claude avanza sin pausas largas**: decide herramienta, diseño y proceso, y lo anuncia. A Edgar se le pregunta sólo
  lo suyo (dinero, personas, prioridad, lo irreversible o hacia afuera), todo junto y con recomendación.

## Las 16 leyes

> El texto y la cifra de 1 a 8 están en [`leyes-servidor.md`](.claude/rules/leyes-servidor.md), y los de 11 a 14 en
> [`leyes-interfaz.md`](.claude/rules/leyes-interfaz.md): se cargan solos al tocar ese código. **Para planear o revisar
> sin abrirlo, se leen a mano.** ✅ la frena un candado · ◐ en parte · ⬜ se cumple a mano y se declara.

1. Una sola fuente: el ODS, por vista. ◐
2. Toda magnitud dice qué es: moneda, impuestos, unidad, factor, zona. ◐
3. Todo documento es una máquina de estados; lo asentado no se edita, se revierte. ⬜
4. Cada peso y cada pieza cuadra con tres controles. ◐
5. Una regla de negocio es un dato con dueño y vigencia, no un número en el código. ⬜
6. Toda escritura es completa o no ocurre, y repetirla no duplica. ◐
7. **Lo que se hace en la Suite, la Suite lo escribe en Kepler**, por una capa que traduce y se enciende por escalera. ◐
8. El permiso es una llave por acto y se reparte; el aislamiento por tenant se prueba. ◐
9. **Una sola pieza por acto en todo el ERP, y se busca antes de crear otra.** Un primitivo inventado en una fase va
   a `libs/` o queda como deuda con nombre (ADR-056). — *Ocho fases inventaron cada una su bandeja de hallazgos.* ◐
10. **Cada acto vive en un solo lugar, y una tarea lee pocos archivos**: módulos partidos por acto, límites entre
    módulos que se verifican solos y conocimiento cargado donde se usa. No hay tope de líneas: lo medido es cuánto
    lee la tarea. — ✅ límites de Nx en los 20 proyectos; ◐ reglas por carpeta
11. Cada pantalla es de un tipo y cierra un acto para un papel. ◐
12. Toda cifra se recorre hasta su documento, y lo no medido se declara: nunca se pinta como cero ni como verde. ◐
13. Ninguna acción pierde ni duplica trabajo. ⬜
14. Toda pantalla se arma con las piezas del sistema. ◐
15. **Nada sale sin que lo use su papel, en su equipo y con datos reales**, y lo nuevo se puede apagar por sucursal.
    — *9 de los 26 errores del 13+13 eran de pantallas que nadie usó con su papel.* ⬜
16. **Lo que no admite excepción lo frena un candado, y la prueba no la dicta el código que prueba.** Toda compuerta
    tiene su prueba negativa; el valor esperado sale de un testigo; la sesión que implementa no cambia una prueba que ya
    existía sin pedirlo, ni las listas de excepciones, que sólo bajan; un caso que se salta solo no cuenta como verde; un
    commit que cambia un número lleva la medición antes y después. — *La batería del inventario estuvo roja dos días sin frenar nada.* ◐

## Entorno

- **Producción es el servidor `md` (`192.168.0.222`) en k3s, NO Railway**, que es la prod vieja y congelada: medir ahí
  triunfa en el lugar equivocado. Base `pg-prod` en `:5434`, base `railway` (mismo nombre que la vieja: se verifica por
  `system_identifier`). Prueba de vida: `curl http://192.168.0.222:30080/api/health`, que no toca la base.
- ⛔⛔ **A dónde apunta tu `.env` se mide, no se hereda.** En la máquina de Edgar apunta a **prod viva**. Antes de correr
  algo que lo lea, se imprime el **host** (nunca la URL: lleva credenciales) y, si escribe, el `system_identifier`.
- **Primer tenant:** `mega_dulces`, `00000000-0000-0000-0000-00000000d01c`. TZ del backend: `America/Mexico_City`.
- **Convenciones:** snake_case en la base y en `role_name`; URLs, DTO y columnas nuevas en **inglés**, salvo términos de
  dominio (`folio`). Fechas con `libs/platform-core/src/lib/date/mx-date.ts`. `Logger` de NestJS, no `console.log`.
- Despliegue, ingesta y pruebas: [`ops/README.md`](ops/README.md) y la regla [`entorno`](.claude/rules/entorno.md).

## Dónde está cada cosa

> ⛔ Los documentos de 40 KB para arriba abren con un **índice** (`npm run docs:indices`): se busca el tema y se lee ese
> tramo entero. **Leer un fragmento por grep y dar la regla por cumplida es el modo de fallar acá.**

| Para | Se lee |
|---|---|
| Llegar al proyecto | [`ONBOARDING.md`](ONBOARDING.md): instalar, orientar a tu Claude, dueños por área y zonas compartidas |
| Tocar base, permisos o dinero | [`GOTCHAS.md`](docs/GOTCHAS.md), las trampas ya vividas |
| Usar un dato del ERP o multiplicar columnas | [`ERP_KEPLER.md`](docs/ERP_KEPLER.md) · [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) |
| Publicar una cifra | ⭐⭐ [`VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md), qué arbitra cada número (ADR-059) |
| Escribir o cambiar una pantalla | la skill [`diseno`](.claude/skills/diseno/SKILL.md), obligatoria; para juzgarla, [`auditoria-diseno`](.claude/skills/auditoria-diseno/SKILL.md). La ley es [`ESTANDAR_DE_INTERFACES.md`](docs/ESTANDAR_DE_INTERFACES.md) |
| Contradecir una decisión | los [ADR](docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md): 010 tenants, 040 integrar y no construir, 054 permisos, 056 procedencia, 059 testigo, 133 despliegue, 134 y 138 reglas |
| Crear o cerrar un módulo | [`MATRIZ_ACCESOS.md`](docs/MATRIZ_ACCESOS.md), accesos por puesto; se regenera al cerrarlo |
| Ubicarse en el código | [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`MAPA_DE_MODULOS.md`](docs/MAPA_DE_MODULOS.md) · [`ARQUITECTURA_DATOS.md`](docs/ARQUITECTURA_DATOS.md) · [`INDEX.md`](docs/IMPLEMENTACION/INDEX.md) |

## Seguimiento

- **Estados:** ⬜ TODO · 🔨 EN CÓDIGO · 🧪 PROBADO · 🚀 STAGING · ✅ PROD · ⚠️ BLOCKED · ❌ REVERTED. ⭐ **🧪 no es cerrar.**
- Item que cambia de estado: [tracker](docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md). Checkpoint con sus lecciones:
  [log](docs/IMPLEMENTACION/03_LOG_REVISIONES.md). Decisión técnica: ADR. Hallazgo: [`AUDITORIA_BASE_INICIAL.md`](docs/IMPLEMENTACION/AUDITORIA_BASE_INICIAL.md).
  Cambio que nota el usuario: [`CHANGELOG.md`](CHANGELOG.md).
- **Fases:** manda el [«Tablero PM»](https://github.com/users/edgarcg-01/projects/2); su espejo es el [roadmap](docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md).
  Una fase nueva copia [`_PLANTILLA_FASE.md`](docs/IMPLEMENTACION/FASES/_PLANTILLA_FASE.md) y agrega su fila ahí: sin fila, no existe.
