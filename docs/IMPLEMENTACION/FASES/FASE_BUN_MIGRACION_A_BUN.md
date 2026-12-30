# Fase BUN — Migrar la suite de Node a Bun

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: la suite corre sobre Bun — pruebas, scripts y el runtime de la API — en vez de Node 22.
MÉTRICA:  minutos del job `Lint & test` del CI — HOY: 29 min (de los cuales `Test (affected)` = 26 min),
          medido el 2026-12-30 sobre la corrida de 7ee680009 → META: a definir con la rebanada R1 medida.
CAPA TOPE: C4 — pero **sólo R1 está abierta**: su tope real hoy es C2.
ÁREA:      Plataforma
DUEÑO:     Claude (sesión `tope-salidas`)
ESTADO:    🔨 — abierta el 2026-12-30, **únicamente hasta la rebanada R1**
```

⛔ **Edgar firmó la ficha el 2026-12-30, y firmó R1 sola.** R2 (knex), R3 (Angular) y R4 (producción) siguen
cerradas: se deciden con la cifra que R1 mida, no antes. Escribir código de R2–R4 sin esa segunda firma es
salirse del alcance.

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Que el CI, los scripts y la API corran sobre Bun sin que nadie note un cambio de comportamiento. |
| **Quién** | Las ocho sesiones de desarrollo que esperan el CI; y, de rebote, todo usuario de la Suite cuando la rebanada de producción llegue a la API. |
| **Cuándo** | Sin fecha de uso real: no la pide una persona de operación. Las rebanadas R1–R3 no tocan producción. La R4 (runtime de la API) **cae bajo veda de inventario**: la API corre mientras hay gente contando. |
| **Tamaño** | **GRANDE, con veda.** Las cinco preguntas de §A.5: ¿dos papeles o más? **sí** (las ocho sesiones) · ¿escribe o maneja dinero? **sí** (el runtime de la API escribe todo) · ¿cambia algo que otra pieza ya lee? **sí** (el runtime entero) · ¿escribe en Kepler? **sí** · ¿se usa en un evento con gente a la vez? **sí** (inventarios, cortes). |
| **Datos** | Ninguno de negocio. Todo lo medido es del repo y del CI, el 2026-12-30: 2,846 archivos de prueba · 442,059 líneas · 19 proyectos Nx · 5 apps · Node 22 en los 9 escalones del Dockerfile. |
| **Heredado** | `vitest` 4.1.11 con 17 configuraciones · `knex` 3.2.7 · Angular 22.2.4 (`TestBed` en 639 specs) · NestJS 12.3.2 · 165 scripts de `package.json`, 137 de ellos con `node` · el Dockerfile con 5 etapas `node:22-bookworm-slim` · 5 deployments de k3s que arrancan con `node` explícito. |
| **Decisiones** | **D1** — ¿la fase se abre, con el tablero en +20 fases en 90 días y cero cierres? *Recomendación: abrirla sólo hasta R1, medir, y decidir R2–R4 con esa cifra en la mano.* **D2** — ¿Bun reemplaza a vitest, o sólo lo acompaña? *Recomendación: reemplazar, porque mantener dos corredores duplica el costo de cada spec nuevo.* **D3** — ¿la API de producción cambia de runtime? *Recomendación: no decidirlo hoy; depende de lo que R1–R3 midan.* |
| **Rebanadas** | **R1** los 1,864 specs que hoy ya corren · **R2** los 340 de knex · **R3** los 639 de Angular · **R4** scripts y runtime de producción. En ese orden, y cada una se mide antes de abrir la siguiente. |
| **Pruebas** | La compuerta de esta fase es que **Bun y vitest cuenten las mismas pruebas y den el mismo veredicto, archivo por archivo**. Sin eso, un verde de Bun no vale (ver §5). |
| **Firma de Edgar** | **2026-12-30 — firmada sólo hasta R1**: «si, abrila hasta la primera rebanada». R2, R3 y R4 esperan la cifra de R1. |

---

## 1. Qué problema resuelve

El CI tarda **29 minutos** en `Lint & test`, y **26 de esos 29 son `Test (affected)`** (1,580 s, medido el
2026-12-30). Con ocho sesiones trabajando a la vez, esa espera se paga muchas veces al día.

Lo que Bun promete, medido acá y no supuesto: sobre un directorio de **6 specs donde los dos corredores ven
exactamente las mismas 62 pruebas**, vitest tarda **62 s de pared** (5,04 s de corrida más el arranque) y
`bun test` tarda **1 s**. Las 62 pasan en los dos.

Lo que **no** se midió y no se da por bueno: que ese factor se sostenga sobre el repo entero (ver §5).

---

## 2. Qué NO incluye

- **No** cambia el gestor de paquetes. `npm install` se queda: en el CI tarda 16 s y su caché no falló en
  12 corridas seguidas, así que no hay nada que ganar y sí un lockfile que romperle a ocho sesiones.
- **No** cambia Nx, Angular, NestJS ni vitest como librerías: cambia **quién las ejecuta**.
- **No** toca el ODS, Kepler, ni ninguna cifra de negocio.
- **No** incluye reescribir pruebas para que pasen. Una prueba que falla en Bun y pasa en vitest es un
  defecto de la migración, no de la prueba.

---

## 3. Las capas

### C0 · Dato
No aplica: esta fase no toca datos.

### C1 · Dominio
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| BUN.1.1 | Comparador que corre un spec en los dos corredores y declara si **vieron el mismo número de pruebas** y dieron el mismo veredicto | ⬜ | la salida de vitest, archivo por archivo |
| BUN.1.2 | Correr el comparador sobre los 2,846 specs y publicar la tabla de diferencias | ⬜ | BUN.1.1 |

### C2 · API
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| BUN.2.1 | **R1** — los 1,864 specs que no tocan knex, `TestBed` ni `@nestjs/testing` corren en Bun con el mismo veredicto que en vitest | ⬜ | BUN.1.1 sobre los 1,864 |
| BUN.2.2 | **R2** — `import { Knex }` → `import type { Knex }` en los 445 archivos que lo escriben sin `type` | ⬜ | `npx tsc --noEmit` por proyecto, y BUN.1.1 sobre los 340 specs de knex |
| BUN.2.3 | **R3** — entorno de DOM para los 639 specs de Angular (`document`, `window`, `localStorage`, `DOMParser`) y el compilador JIT | ⬜ | BUN.1.1 sobre los 639 |
| BUN.2.4 | Adaptador para los temporizadores falsos y `vi.unstubAllGlobals` (29 + 5 fallos medidos) | ⬜ | BUN.1.1 |

### C3 · UI
No aplica.

### C4 · Proceso
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| BUN.4.1 | El CI corre las pruebas con Bun, y se publica el minuto a minuto antes y después | ⬜ | el job `Lint & test`, por job y no por el verde de GitHub |
| BUN.4.2 | Los 137 scripts de `package.json` que llaman `node` pasan a Bun, uno por uno | ⬜ | cada script, corrido |
| BUN.4.3 | **R4** — Bun instalado en `md` y el runtime de la API, bajo veda y con interruptor de regreso a Node | ⬜ | `/api/health`, y la decisión D3 firmada |

---

## 4. Decisiones (→ ADR)

| # | Decisión | Recomendación | Estado |
|---|---|---|---|
| D1 | ¿Se abre la fase, con el tablero creciendo? | Abrirla **sólo hasta R1**; medir; decidir el resto con esa cifra | ✅ **Edgar, 2026-12-30: sí, hasta R1** |
| D2 | ¿Bun reemplaza a vitest o lo acompaña? | Reemplazar: dos corredores duplican el costo de cada spec nuevo | ⬜ |
| D3 | ¿La API de producción cambia de runtime? | No decidirlo hoy. Depende de R1–R3 | ⬜ |

---

## 5. Riesgos y bloqueos

⛔⛔ **El riesgo principal es que Bun se lea como verde sin haber corrido.** Medido el 2026-12-30 sobre los
mismos 30 archivos de `libs/commercial`:

| | vitest | `bun test` |
|---|---:|---:|
| archivos que cargan completos | 30 de 30 | **8 de 30** |
| pruebas que **ve** | **334** | **134** |
| pruebas que pasan | 334 | 112 |

Bun no ve 200 de las 334 (el 60 %), porque **un archivo que falla al cargar no registra ninguna de sus
pruebas** y sólo cuenta como un fallo. Por eso la primera lectura de esta medición —«17,621 de 18,456 pasan,
el 95,5 %»— **estaba inflada**: no es que el 95,5 % pase, es que Bun sólo cuenta lo que logra cargar. La
compuerta de la fase (BUN.1.1) existe para que eso no se repita.

⚠️ **NO MEDIDO:** qué fracción de los 2,846 specs del repo carga completa en Bun. La muestra de arriba es de
`libs/commercial`, que es el dominio con más `knex` y por eso el peor caso. La cuenta global está entre ese
27 % y un techo del 55 % que se deduce de los 835 fallos sobre 1,864 archivos, y **no se va a afirmar ninguna
de las dos** hasta que BUN.1.2 la mida archivo por archivo.

Las causas de los 835 fallos, clasificadas:

| Causa | Fallos | Dificultad |
|---|---:|---|
| `Export named … not found` (knex y pares) | 341 | mecánica |
| `TypeError: require` (CJS/ESM) | 209 | por paquete |
| Falta el DOM (`localStorage`, `document`, `window`, `DOMParser`) | 214 | baja (precarga) |
| Angular necesita el compilador JIT | 63 | **alta** |
| Temporizadores falsos de vitest | 29 | media |
| **Aserciones que de verdad fallan** | **11** | a investigar una por una |

Otros riesgos:

- **El arranque de Bun en Windows es más lento que el de Node**: 90 ms contra 84 ms, 30 corridas alternadas.
  La ganancia está en cargar y transformar módulos, no en arrancar. En Linux no está medido.
- **`md` no tiene Bun instalado.** Producción es la última rebanada, nunca la primera.
- **La veda.** R4 reinicia la API: no entra en los días de inventario.
- **El tablero.** 62 fases, 20 abiertas, **+20 en 90 días con cero cierres**. Esta fase no mueve ninguna
  cifra de negocio y compite por tiempo con las que sí.

---

## 6. Definición de Terminado

1. BUN.1.1 corre en el CI y **falla en rojo** si Bun y vitest no ven las mismas pruebas (prueba negativa incluida).
2. La tabla de diferencias publicada, con la lista nombrada de lo que Bun no puede correr.
3. El minuto a minuto del job `Lint & test` antes y después, leído **por job**.
4. Ninguna prueba se borró, se saltó ni se aflojó para que Bun pasara.
5. Si se llega a R4: `/api/health` contesta el commit nuevo, y el regreso a Node se puede hacer sin un despliegue.

---

## 7. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-30 | Medición inicial, antes de abrir la fase. Edgar pidió «cambiemos todo el sistema posible a Bun» y eligió el alcance completo (runtime, pruebas y producción). Se midió el repo, se corrieron 1,864 specs en Bun y se encontró que Bun no ve el 60 % de las pruebas de los archivos que no carga. La ficha queda ⬜ a la espera de la firma. |
