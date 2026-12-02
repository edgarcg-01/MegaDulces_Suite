<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 94 KB, 1356 líneas, 18 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 30 | 64 | 2 | Fase ICR — Capa 4: diseño de interfaz por usuario |
| 65 | 86 | 1 | Índice |
| 87 | 189 | 8 | 0. Convenciones comunes |
| 190 | 341 | 12 | 1. F4 · Compuerta de cobertura — mesa de control (laptop) ⭐ |
| 342 | 472 | 9 | 2. P1 · Contar — contador (teléfono 390 px, escáner, de pie) |
| 473 | 593 | 8 | 3. P3a · Supervisión en vivo — supervisor (tableta) |
| 594 | 716 | 9 | 4. F5 · Investigación por causa — investigador de Contraloría (escritorio) |
| 717 | 812 | 6 | 5. F6 · Aprobación por monto — aprobador (escritorio) |
| 813 | 905 | 5 | 6. F7a · Exportación a Kepler y acuse — tercero que captura (escritorio) |
| 906 | 990 | 4 | 7. P1-rec · Recuento dirigido — equipo de recuento (teléfono 390 px) |
| 991 | 1075 | 5 | 8. F3b · Acta de corte — capitán (firma) y encargado (testigo), tableta |
| 1076 | 1148 | 4 | 9. F2 · Mapa contra cuenta física — capitán (tableta, caminando) |
| 1149 | 1223 | 4 | 10. F8 · Indicadores del evento — capitán, Edgar (cualquier dispositivo) |
| 1224 | 1301 | 4 | 11. F1 · Evento trimestral — coordinador (escritorio) |
| 1302 | 1319 | 1 | 12. Resumen de clics y decisiones |
| 1320 | 1366 | 11 | 13. Observaciones de diseño UI — revisión del plan (2026-12-01) |
| 1367 | 1380 | 1 | 14. Lo NO MEDIDO |
| 1381 | 1386 | 1 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# Fase ICR — Capa 4: diseño de interfaz por usuario

> **Anexo de la Fase ICR · capa 4 del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md).** Diseño por usuario de las 11 interfaces prioritarias, escrito por un agente de diseño con las skills `diseno` y `auditoria-diseno` el 2026-12-01. Nivel C (sin pantalla viva): todo lo visual queda NO MEDIDO. Las cifras de las maquetas son ilustrativas salvo las marcadas [A1]–[A9]. Las decisiones del PM sobre sus observaciones están en la §17 del plan.

<!-- INDICE-AUTO:INICIO -->
<!-- INDICE-AUTO:FIN -->

> **Qué es.** La cuarta capa del [plan de cuadre a cero](FASE_ICR_PLAN_CUADRE_A_CERO.md) (§11): por cada
> interfaz de la [capa 3](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md), **cómo se ve, en qué
> orden se lee, qué estados tiene, qué texto dice y qué hace sola**, para el dispositivo de su usuario.
> Superficie **Operations** del sistema «Mercado»: densa, seria, sin ilustraciones ni Fraunces.
>
> **Escrito el 2026-12-01** por un agente de diseño, para el PM, en sólo lectura.
>
> **Contra qué se diseña** (en este orden de autoridad): [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md)
> → [`auditoria-diseno/VALORES.md`](../../../.claude/skills/auditoria-diseno/VALORES.md) → skill `diseno`
> (§0a, §0b, §3a–3e) → `DESIGN.md`. Los hallazgos de las pantallas de hoy salen de la
> [brecha de pantallas](FASE_ICR_ANEXO_BRECHA_PANTALLAS_2026-12-01.md) (V1–V17) y del
> [anexo del supervisor](FASE_ICR_ANEXO_SUPERVISOR_2026-12-01.md) [S].
>
> **Los dos principios de Edgar mandan en cada ficha:** (1) la menor cantidad de clics, dejando
> preparado el siguiente paso; (2) lo que el sistema puede hacer solo, lo hace, y la persona decide
> la excepción. Y la queja de fondo: **«la interfaz abruma a la gente»**. Por eso cada ficha dice
> también **qué NO está** en la pantalla.

> ⛔ **Nivel de evidencia: C (documentos, fuente y tokens).** Ninguna de estas pantallas existe
> todavía, y las que existen no se abrieron en vivo. **Nada visual está medido**: alturas reales,
> lo que cabe arriba del teclado del teléfono, foco real, `forced-colors`, lector de pantalla, INP y
> tiempos de consulta son **NO MEDIDO** en todas las fichas. El **contraste sí está calculado** desde
> `libs/design-tokens/tokens.css`, con los controles en verde (§0.3). Las cifras de ejemplo en las
> maquetas (Yurécuaro, 56 ubicaciones, 214 «pasan a cero», montos) **son ilustrativas** salvo las que
> llevan su marca [A1]–[A9] o el anexo de donde salen.

---

## Índice

| § | Interfaz | Usuario · dispositivo | Prioridad |
|---|---|---|---|
| 0 | Convenciones comunes (jerarquía, contraste, estados, color, `aria-live`) | — | — |
| 1 | **F4 · Compuerta de cobertura** | Mesa de control · laptop | 1 |
| 2 | **P1 · Contar** | Contador · teléfono 390 px con escáner, de pie | 2 |
| 3 | **P3a · Supervisión en vivo** | Supervisor · tableta | 3 |
| 4 | **F5 · Investigación por causa** | Investigador (Contraloría) · escritorio | 4 |
| 5 | **F6 · Aprobación por monto** | Aprobador · escritorio | 5 |
| 6 | **F7a · Exportación a Kepler y acuse** | Tercero que captura · escritorio | 6 |
| 7 | **P1-rec · Recuento dirigido** | Equipo de recuento · teléfono 390 px | 7 |
| 8 | **F3b · Acta de corte** | Capitán (firma) · encargado (testigo) · tableta | 8 |
| 9 | **F2 · Mapa contra cuenta física** | Capitán · tableta, caminando | 9 |
| 10 | **F8 · Indicadores del evento** | Capitán, Edgar · cualquiera | 10 |
| 11 | **F1 · Evento trimestral** | Coordinador · escritorio | 11 |
| 12 | Resumen de clics y decisiones | — | — |
| 13 | **Observaciones de diseño UI — revisión del plan** (formato `auditoria-diseno` §9) | — | — |
| 14 | Lo NO MEDIDO | — | — |

---

## 0. Convenciones comunes

Lo que vale para las once pantallas se escribe una vez aquí; cada ficha dice sólo lo propio.

### 0.1 Jerarquía: los tres niveles y sus tokens

| Nivel | Qué es | Escritorio / tableta | Teléfono (P1, P1-rec) |
|---|---|---|---|
| **Primario** | El veredicto: la respuesta a la pregunta de la pantalla | Cifra titular `--fs-display` (40 px) + `--fw-black` (800), **una por vista**, con su frase al lado en `--fs-lg` (18 px) + `--fw-bold` + `--fg-1` | Sin cifra titular: el lugar donde está parado (`--fs-h2`, 20 px, `--fw-bold`, `--fg-1`) y el producto en la mano (`--fs-lg`, `--fw-bold`) |
| **Secundario** | Lo que hay que hacer: la lista de trabajo | Números de condición o de grupo `--fs-h3` (16 px) `--fw-bold`; rótulos `--fs-body` (14 px) `--fw-medium` `--fg-1`; celdas `--fs-sm` (13 px) `--fw-regular` `--fg-1` | Cantidad en el campo `--fs-h2` (20 px) tabular; rótulos `--fs-body` |
| **Terciario** | Contexto: folios, horas, quién, la unidad base | `--fs-xs` (12 px) `--fg-3`; encabezados de columna `--fs-micro` (11 px) `--fw-medium` `--fg-2` | `--fs-xs` `--fg-3`, nunca menos (de pie, con luz de tienda) |

- **El título de página** (`surf-page-head`, `--fs-h2` Hanken Bold) queda **arriba pero más chico que la cifra
  titular**: el veredicto domina por tamaño y peso (Q.1), no el nombre de la pantalla.
- **Todo número** con `tabular-nums` y alineado a la derecha (`comm-num` en `th` y `td`). Ninguna cifra anima
  al cargar: nace con su valor final (`instant`, STD §2.5).
- **Sólo 4 pesos.** `--fw-black` sólo en la cifra titular.

### 0.2 Piezas del sistema que usan todas (no se reinventan)

`surf-page` + `surf-page-head` · `app-metric-strip` sólo donde hay 3+ cifras hermanas (F5, F6, F8) ·
`app-load-state` (los tres estados) · `app-freshness-pill` (con su `staleAfterSec` **escrito en cada ficha**) ·
`app-side-peek` (detalle sin perder la lista, 480–560 px) · `p-table` con
`surf-table surf-table--plain surf-table--sticky` · `p-tag` para estados · `p-toast` + `p-confirmDialog` ·
`app-context-help` para la jerga («cuadre a cero», «pasan a cero», «sobrante», «fuera de recorrido»,
«merma desconocida», «acuse») desde el diccionario versionado, **nunca en un `title`** ·
`app-descartar-cambios` donde se captura · `app-ultimo-agregado` en el teléfono.

### 0.3 Contraste — calculado, con controles

Script `contraste.js` (fórmula WCAG de `auditoria-diseno` §3c). **Controles:** negro/blanco **21.00** ✓,
`#777777`/blanco **4.48** ✓, `--warn-fg`/blanco **2.15** ✓ y `--ok-fg`/blanco **3.30** ✓ (los valores que la
skill da por conocidos). Fondos: claro tarjeta `#FFFFFF`, layout `#F4F4F5`; oscuro (`.theme-monochrome`)
tarjeta `#18181B`, layout `#09090B`, hover `#27272A`; los `-soft-bg` del oscuro se compusieron (alfa 0.15
sobre tarjeta).

| Token como texto (o borde) | Claro | Oscuro | Pasa | Uso en esta capa |
|---|---:|---:|---|---|
| `--fg-1` sobre tarjeta | 19.90 | 16.97 | ✓ | primario y celdas |
| `--fg-1` sobre layout | 18.10 | — | ✓ | |
| `--fg-2` sobre tarjeta | 7.73 | 6.91 | ✓ | encabezados de columna, rótulos secundarios |
| `--fg-3` sobre tarjeta | 5.28 | 5.25 | ✓ | terciario |
| `--fg-3` sobre layout | **4.80** | 5.89 | ✓ (justo en claro) | terciario fuera de tarjeta: evitarlo en 11 px |
| ⚠️ `--fg-3` sobre hover / fila seleccionada (oscuro) | — | **4.41** | **✗ AA** | ⛔ en filas seleccionables (F4, F5, P3a) el terciario de la fila seleccionada sube a `--fg-2` |
| `--bad-soft-fg` sobre `--bad-soft-bg` | 6.80 | 7.50 | ✓ | «detenido», «rechazado», «no se pudo» |
| `--bad-soft-fg` sobre tarjeta | 8.31 | 9.33 | ✓ | |
| `--warn-soft-fg` sobre `--warn-soft-bg` | 6.37 | 8.90 | ✓ | (casi no se usa: «falta» va con peso, §0.5) |
| `--ok-soft-fg` sobre `--ok-soft-bg` | 6.49 | 9.80 | ✓ | (no se usa: «hecho» va sin tono, §0.5) |
| `--bad-fg` como icono o borde | 4.83 | 6.40 | ✓ (≥ 3:1) | icono de «detenido»; ⛔ nunca como texto chico en claro fuera de tarjeta |
| `--action-ink` sobre `--action` (botón principal) | 5.00 | 5.23 | ✓ | el único botón principal |
| `--focus-ring` (= `--action`) sobre tarjeta / layout | 5.00 / 4.54 | 5.23 / 5.87 | ✓ (≥ 3:1) | anillo de foco 2 px; ⛔ nunca `--action-ring` como `outline` (1.44:1) |
| ⚠️ `--border-color` como **único** borde de un campo | **1.27** | **1.19** | **✗ 1.4.11** | ⛔ el campo de cantidad del teléfono y los de captura llevan el borde de `.p-inputtext` (verificar que no sea `--border-color`: NO VERIFICADO); los divisores de fila sí pueden ser `--border-color` (no son controles) |

`--warn-fg` y `--ok-fg` **nunca** como texto (2.15 y 3.30).

### 0.4 Estados: lo que toda pantalla de esta fase tiene

| Estado | Cómo se pinta | Texto base (cada ficha lo concreta) |
|---|---|---|
| **Cargando** | Esqueleto **del tamaño real** de la lista y del veredicto; nunca ruedita de bloque | — (sin texto; `aria-busy="true"` en la región) |
| **Vacío** | Ícono mediano + título neutro + qué significa + **la acción**, alineado a la izquierda | Cada ficha |
| **Falló** | Distinto del vacío: qué pasó + **Reintentar**. ⛔ **Nunca** pinta «0» ni ✓ | «No se pudo leer …. [Reintentar]» |
| **Dato añejo** | `app-freshness-pill` con «actualizado hace N»; pasado su `staleAfterSec`, la píldora sube a peso `--fw-bold` + ícono `pi-clock` y **las acciones que dependen del dato se deshabilitan** | «Sin actualizar desde hace 6 min» |
| **Lote parcial** | «48 listos · 2 no se pudieron»; los fallidos **siguen seleccionados** y dicen por qué, por nombre | Cada ficha |
| **Sin red** (P1, P1-rec, F2) | Línea fija con ícono `pi-wifi` + palabra; lo capturado se guarda en el equipo (Dexie) | «Sin red · 6 capturas guardadas en este teléfono» |

**Casos de borde comunes:**
- **Listas largas**: paginación del servidor (25/50/100), **total declarado siempre**: «Se muestran 50 de 428».
  ⛔ Nada de `slice()` callado (V12 de la brecha).
- **Nombre de 80 caracteres**: se parte en **dos líneas** (`text-wrap: pretty`); ⛔ **nunca «…»** en un nombre de
  producto, folio o razón social (STD §2.5). En el teléfono, hasta tres líneas.
- **Monto de 8 dígitos**: la columna reserva «−$12,345,678.90» (15 caracteres en Geist Mono a 13 px ≈ 9 rem);
  el signo va pegado y la base («a costo, sin IVA») va **en el encabezado**, no en cada celda.
- **Sucursal por nombre** (`| sucursal`): «Yurécuaro», jamás «05».
- **Ubicaciones** por su código del mapa (`BA053`, «T-03 · nivel 2»), segmentado sólo por CSS: lo copiado sale sin adornos.

### 0.5 Presupuesto de color (STD §3.10)

| Tono | Papel único en esta fase | Nunca para |
|---|---|---|
| `--action` | **El único botón principal de cada vista** (y el anillo de foco) | la condición elegida, la ubicación activa, el paso, una barra de avance |
| `--bad-*` | Lo que está mal **y pide hacer algo**: contador detenido, captura rechazada, lectura que falló, separación de funciones rota | «falta», «pendiente», «vence pronto», «faltante» de inventario (el faltante es un dato, no un error) |
| Sin tono | «Hecho» = `pi-check` + palabra; «Falta» = **peso** (`--fw-bold`) + `pi-clock`; lo elegido = color de texto `--fg-1` + fondo `--overlay-selected` | — |

Ningún estado depende sólo del color: siempre palabra + ícono (vale para `forced-colors`, NO MEDIDO).

### 0.6 `aria-live`: un anuncio por cambio de estado

Cada pantalla tiene **una** región `aria-live="polite"` y anuncia **sólo cambios de estado** (una condición
que se cumple, una captura guardada, una red que se cae), **nunca cada tanda** de una lista que se refresca.
Las listas en vivo (F4, P3a) **no** son regiones vivas. Los errores que bloquean usan `role="alert"` una vez.

### 0.7 Dispositivos

| Usuario | Dispositivo de diseño | Puntero | Mínimo táctil |
|---|---|---|---|
| Contador, recuento | **390 × 844**, teclado numérico abierto: **~420 px útiles de alto** [capa 3, U4] | `coarse` | **48 px** en lo que se toca cien veces (sobre el piso de 44) |
| Supervisor, capitán | Tableta **1024 × 768** apaisada; se revisa también a 768 vertical | `coarse` | 44 px (`--tap-min`) |
| Mesa, investigador, aprobador, tercero, coordinador | Laptop / escritorio **1280–1440** de ancho, contenido 1,180–1,280 px | `fine` | 24 px; filas de 40 px |
| Edgar | Cualquiera; se diseña a 390 y a escritorio | ambos | — |

---

## 1. F4 · Compuerta de cobertura — mesa de control (laptop) ⭐

### 1.1 La frase y las cinco preguntas

- **La frase** (reescrita, sin «y»): ***«¿Qué falta para poder aplicar el cero?»*** — cuando no falta nada, la
  respuesta es «nada: genera el acta». La de la capa 3 («¿se puede aplicar el cero, y si no, qué falta?») es la
  misma pregunta dicha dos veces.
- **(1) Qué ve y en qué orden:** el veredicto (cuántas de las cuatro condiciones faltan) → las cuatro condiciones
  en una columna, cada una con su número contra su universo → **la lista de la primera condición que falta, ya
  abierta** → la muestra en dos sentidos → el acta.
- **(2) Qué no ve:** montos y diferencias (son de F5); cantidades teóricas o contadas (la mesa no las necesita
  para decidir si se cubrió todo); el resolver; «avanzar» o «forzar» (son del supervisor, y `forzar` **nunca**
  salta esta pantalla); jornadas e interrupciones.
- **(3) Accesibilidad:** cada lista con su total declarado y búsqueda en el servidor (por producto, código o
  ubicación, *debounce* 250 ms); cada condición se elige con flechas ↑/↓ y `Enter`; atajos escritos en pantalla
  (`1`–`4` saltan a la condición); de una fila al recuento o a la supervisión con su filtro puesto.
- **(4) Ligas:** llega de **P3a** (al cerrar la última vuelta); manda a **P1-rec** (el recuento que reparte);
  lee el **mapa congelado de F2** (universo de la condición 1) y los **folios del corte de F3b** (tránsito);
  lee el conteo de camión (`/almacen/rutas/contar`); con el acta firmada abre **F5** y deja la acción del cero
  lista para **F6**.
- **(5) ¿Le toca a esta pantalla?** Sí, y sólo a ella: es la única que puede decir «se recorrió todo». Ninguna
  otra pantalla de la fase lleva un botón que aplique el cero.

### 1.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | «**2 de 4**» + «Todavía no puedes aplicar el cero» | cifra `--fs-display`/`--fw-black`/`--fg-1`; frase `--fs-lg`/`--fw-bold`/`--fg-1` |
| **Secundario** | Las cuatro condiciones (número contra universo + estado en palabra) y la lista abierta | número `--fs-h3`/`--fw-bold`; nombre `--fs-body`/`--fw-medium`; celdas `--fs-sm` |
| **Terciario** | Universo («mapa aprobado el 27-feb · 56 ubicaciones»), hora de corte, folio, píldora de frescura, quién tiene cada recuento | `--fs-xs`/`--fg-3` |
| **A pedido** | La muestra en dos sentidos (bloque cerrado que dice, cerrado, «20 de 40 revisadas · 1 zona falló»), el historial del acta | — |

### 1.3 Esqueleto (laptop, 1280 px)

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Compuerta de cobertura · Yurécuaro            Corte: dom 28-feb 07:00 · INV-2027-00015   │ head --fs-h2
│                                                                  [actualizado hace 8 s]  │ píldora
├──────────────────────────────────────────────────────────────────────────────────────────┤
│  2 de 4   Todavía no puedes aplicar el cero.                                             │ PRIMARIO
│           Faltan 37 productos por recontar y 2 ubicaciones abiertas.                     │ (la frase dice el trabajo)
├───────────────────────────────┬──────────────────────────────────────────────────────────┤
│ CONDICIONES                   │ 2 · Pasan a cero — 177 de 214 recontados                 │
│                               │ [buscar producto, código o ubicación______]  Pendientes ▾│
│  1  Ubicaciones cerradas      │──────────────────────────────────────────────────────────│
│     54 de 56   (o) Falta      │ PRODUCTO              VENDIÓ DESDE   UBICACIONES  RECUENTO│
│                               │                       EL ÚLTIMO      POSIBLES             │
│ >2  Pasan a cero recontados   │                       CONTEO                              │
│     177 de 214 (o) Falta      │ Mazapán De la Rosa    Sí             3            Ana R.  │
│                               │ 30 g · caja 30 pzas                               en curso│
│  3  Sobrantes revisados       │ Paleta Payaso...      Sí             2            Sin     │
│     12 de 12   ✓ Hecho        │                                                  asignar ⚠│
│                               │ ...                                                       │
│  4  Fuera de recorrido        │──────────────────────────────────────────────────────────│
│     2 de 3     (o) Falta      │ Se muestran 25 de 37 pendientes · [Ver los 214]   ‹ 1 2 ›│
│     [Declarar terceros]       │                                                          │
│                               │                                                          │
│ ▸ Muestra en dos sentidos     │                                                          │
│   20 de 40 · 1 zona falló     │                                                          │
├───────────────────────────────┴──────────────────────────────────────────────────────────┤
│ Se habilita cuando se cumplan las 4.                       [ Generar acta de cobertura ] │ primario deshabilitado
└──────────────────────────────────────────────────────────────────────────────────────────┘
   columna 300 px fija · detalle flexible · barra de acción pegada abajo
```

- **Foco al entrar:** la **primera condición que falta**, con su lista ya abierta a la derecha (siguiente paso
  preparado). Si las cuatro se cumplen, el foco cae en «Generar acta de cobertura».
- **La lista de cada condición:**
  - **1 · Ubicaciones cerradas** — las **abiertas** primero: ubicación, quién la tiene, desde hace cuánto,
    «nunca entregada» si no entró a la cola. Al pie, «cerradas vacías a propósito: 12» recorrible. Liga:
    «Ver en Supervisión» con la ubicación filtrada (la mesa no libera racks: eso es del supervisor).
  - **2 · Pasan a cero** — producto, presentación, «vendió desde el último conteo» (Sí/No), ubicaciones
    posibles (número, se abre a la lista), estado del recuento (sin asignar · asignado a X · en curso ·
    **encontrado** · **no está**). ⛔ Sin cantidades: ni la teórica ni la contada.
  - **3 · Sobrantes** — lo mismo, espejo.
  - **4 · Fuera de recorrido** — tres renglones fijos: **Tránsito** (lo arma el sistema de los folios del corte),
    **Camionetas de ruta** (lo arma el conteo de camión), **Mercancía de terceros** (la declara la mesa, con
    motivo). Cada uno dice su evidencia: «3 traspasos en tránsito: T-1180, T-1181, T-1185».

### 1.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto: la cifra titular, cuatro renglones de condición y 8 filas de lista |
| Vacío (no hay evento en esta fase) | «Todavía no hay conteo que revisar. La compuerta se abre cuando el supervisor cierre la última vuelta de Yurécuaro.» [Ver supervisión] |
| Vacío de una lista | Condición 2 cumplida: «Los 214 productos que pasan a cero ya se recontaron: 191 no estaban y 23 aparecieron.» (sin botón: no hay nada que hacer) |
| Falló | «No se pudo leer la compuerta. Lo que ves es de hace 4 min y no sirve para generar el acta. [Reintentar]» — ⛔ **ninguna condición se pinta ✓ con una lectura fallida** y el botón del acta se apaga |
| Dato añejo | `staleAfterSec = 60`. Pasado el minuto: píldora en negrita «Sin actualizar desde hace 3 min» y **el botón del acta se deshabilita** aunque las cuatro estén cumplidas; el servidor **revalida** las cuatro al generar |
| Lote parcial | Reasignar 12 recuentos a otra persona: «10 reasignados · 2 no se pudieron: ya estaban en curso (Mazapán De la Rosa, Paleta Payaso)»; los dos siguen seleccionados |
| Lista topada | «Se muestran 25 de 37 pendientes» con paginador; el filtro por defecto es **Pendientes**, y «Ver los 214» quita el filtro |
| Nombre de 80 caracteres | Dos líneas en la columna Producto; la presentación en `--fs-xs` abajo |
| Muchas ubicaciones posibles | «11» abre el `side-peek` con las once en orden de recorrido |

### 1.5 Clics con N registros

| Tarea (Yurécuaro, ilustrativo: 214 pasan a cero, 12 sobrantes, 3 excepciones) | Hoy | Meta |
|---|---|---|
| Armar las cuatro listas | **∞** (no existe) | **0** — se arman solas al cerrar la última vuelta |
| Repartir el recuento a personal ajeno | ∞ | **0** — automático; **2 por excepción** (fila → «Reasignar a …», con la persona libre ya propuesta) |
| Fuera de recorrido | ∞ | **0** para tránsito y camionetas si su evidencia es un documento; **2** para terceros (motivo + Enter) |
| Generar el acta | ∞ | **1** |
| **Total de la mesa** | **∞** | **≈ 9** (3 excepciones × 2 + 2 + 1) |
| Firma del capitán | — | **1**, **desde su propia sesión** (ver ICR.UI.1) |

**Siguiente paso que deja listo:** al generar el acta, la pantalla queda en «Esperando la firma de *Capitán*
(le llegó a su tableta)»; con la firma, **F5 se abre con las diferencias ya calculadas** y la acción que lleva a
cero lo recontado queda armada para F6.

### 1.6 Lo que hace el sistema solo, y la única decisión

- **Solo:** calcula las cuatro condiciones en vivo; arma «pasan a cero» (con existencia en la foto y sin captura,
  capturado en 0, o faltantes del catálogo) y sobrantes; **reparte** el recuento a quien no contó esa zona;
  llena tránsito y camionetas desde sus documentos; marca cada condición cuando se cumple; genera la muestra
  (mitad al azar, mitad dirigida); reabre las ubicaciones de la zona que falla la muestra.
- **La única decisión de la mesa:** **declarar lo que el sistema no puede saber** (mercancía de terceros) y
  **generar el acta**. Las excepciones de reparto son corrección, no decisión.

### 1.7 Texto literal

| Dónde | Texto |
|---|---|
| Título | **Compuerta de cobertura** |
| Veredicto, falta | «**2 de 4** · Todavía no puedes aplicar el cero. Faltan 37 productos por recontar y 2 ubicaciones abiertas.» |
| Veredicto, listo | «**4 de 4** · Ya puedes generar el acta de cobertura.» |
| Condiciones | «Ubicaciones cerradas» · «Pasan a cero recontados» · «Sobrantes revisados» · «Fuera de recorrido declarado» |
| Estado de condición | «Hecho» (`pi-check`) · «Falta» (`pi-clock`, en negrita) |
| Universo | «De las 56 ubicaciones del mapa aprobado el sáb 27-feb. 12 se cerraron vacías a propósito.» |
| Columna | «Vendió desde el último conteo» (con `app-context-help`: «Si se vendió, estuvo en la tienda hace poco: recuéntalo primero.») |
| Terceros | Botón «Declarar terceros» → diálogo «¿Qué mercancía de terceros hay en la tienda y dónde?» · campo obligatorio · «Declarar» |
| Botón principal | **Generar acta de cobertura** · deshabilitado: «Se habilita cuando se cumplan las 4.» |
| Después | «Acta generada. Esperando la firma de *Capitán* — le llegó a su tableta.» |
| Error de firma propia | «No puedes firmar esta acta: no eres el capitán del evento.» |
| Ayudas (`app-context-help`) | «pasan a cero», «sobrante», «fuera de recorrido», «muestra en dos sentidos», «vacía a propósito» |

Cantidades: «ubicaciones», «productos». No hay montos en esta pantalla.

### 1.8 Riesgos contra `VALORES.md`

| § | Renglón | Riesgo en F4 | Criterio |
|---|---|---|---|
| 1 | Cifra contra filas recorribles | «177 de 214» tiene que llegar a 214 filas | paginación con total; «Ver los 214» |
| 1 | Dato no medido | una lectura fallida que pinta ✓ es el peor error de la fase | ver «Falló» y «Dato añejo» |
| 2 | `--fg-3` en fila seleccionada (oscuro) | **4.41** | el terciario de la fila elegida sube a `--fg-2` (6.91) |
| 2 | `aria-live` | la lista se refresca cada pocos segundos | sólo se anuncia «Condición 2 cumplida» o «Ya puedes generar el acta» |
| 2 | Tarea sin mouse | — | `1`–`4`, flechas, `Enter`, `/` para buscar; escritos en la barra |
| 3 | Plegados que definen el estado | la muestra va plegada | plegada **dice** «20 de 40 · 1 zona falló»; si falló una zona, la condición 1 se reabre y eso sí se ve |
| 7 | Tonos por papel | «Sin asignar» con ícono de alerta | `--bad` sólo para «sin asignar» y «no se pudo leer»; «falta» va en negrita sin tono |
| 11 | Acciones primarias | 1 | sólo «Generar acta de cobertura» |
| 15 | Consulta al cargar < 500 ms | cuatro condiciones sobre 4,000+ productos | **NO MEDIDO**: el endpoint no existe; el criterio entra al item de C2 |

---

## 2. P1 · Contar — contador (teléfono 390 px, escáner, de pie)

### 2.1 La frase y las cinco preguntas

- **La frase:** ***«¿Qué tengo que contar ahora?»*** — «¿quedó guardado?» deja de ser pregunta: es una **línea de
  estado fija**, no una sección.
- **(1) Qué ve y en qué orden** (vigente desde `[ICR.M12]`): dónde estoy parado → qué tengo en la mano → en qué
  presentación y cuánto → registrar. Abajo, lo último que anoté.
- **(2) Qué no ve:** el teórico, la diferencia, lo que contó otro, el avance del folio (sólo «llevas N»), el
  título de la pantalla, «Terminar jornada» junto a lo que se toca cien veces.
- **(3) Accesibilidad:** todo arriba del teclado; ≥ 48 px en lo repetido; `inputmode="numeric"` en cantidad,
  `enterkeyhint="done"`; el producto reconocido con nombre y presentación, no sólo código.
- **(4) Ligas:** la cola de racks entrega la ubicación; el supervisor (P3a) ve su ubicación y su último latido; lo
  cerrado vacío alimenta la condición 1 de F4.
- **(5) ¿Le toca?** Sí. La mejora es para el cuadre a cero: **vacía a propósito ≠ saltada**, **borrar ≠ contar
  cero**, **varias presentaciones en una anotación**.

### 2.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | La ubicación («T-03 · nivel 2») y, al escanear, el producto | `--fs-h2`/`--fw-bold`; producto `--fs-lg`/`--fw-bold` |
| **Secundario** | Campos de cantidad por presentación, el total convertido, «Registrar» | campo `--fs-h2` tabular, 56 px de alto; rótulo `--fs-body` |
| **Terciario** | «Llevas 14 aquí», estado de red y subida, código del producto | `--fs-xs`/`--fg-3` |
| **A pedido** | Lo anotado en esta ubicación (corregir), ambiguos, rechazados | hoja inferior |

### 2.3 Esqueleto (390 × ~420 útiles con el teclado abierto)

```
┌──────────── 390 ────────────┐
│ T-03 · nivel 2       ⋯      │ 48  ubicación (primario) · menú (Cerrar sin cartel, Jornada)
│ Llevas 14 · ✓ todo subido   │ 24  terciario + estado de subida (palabra + ícono)
├─────────────────────────────┤
│ [ Escanea producto o cartel ]│ 48  campo de escaneo con foco permanente · [cámara]
├─────────────────────────────┤
│ Mazapán De la Rosa 30 g     │ 48  producto (hasta 3 líneas)
│ 750123456789 · lo escaneaste│ 20  como caja
│ Cajas (30)    [   3  ]      │ 56  ← foco: la presentación escaneada
│ Displays (6)  [      ]      │ 48
│ Piezas        [      ]      │ 48
│ = 90 piezas                 │ 20  total convertido (es SU conteo, no el teórico)
│ [   Registrar  ·  Enter   ] │ 48  botón principal
├─────────────────────────────┤
│▔▔▔▔▔ teclado numérico ▔▔▔▔▔▔│
└─────────────────────────────┘
Con el teclado cerrado, debajo: «Anotado aquí» (lo de ESTA ubicación, no los últimos 15)
y, si hay, «2 esperan que digas cuál» · «1 no se pudo subir».
```

- **Foco:** al escanear un producto, el campo de **la presentación que viene en el código** (caja si escaneó
  la caja); `Tab`/`Siguiente` pasa a las otras; `Enter` en cualquiera registra.
- **Sin producto escaneado**, el bloque del producto dice «Escanea lo que tienes en la mano.» y abajo, **sólo si
  no hay ninguna anotación en la ubicación**, el botón secundario **«Está vacía»**.
- **Cerrar:** escanear **el cartel de la misma ubicación** cierra (0 toques). Si el sistema esperaba productos
  que no se anotaron, sale una **hoja inferior** (no un toast): «Esta ubicación suele tener 3 productos que no
  anotaste: Mazapán…, Paleta…, Bubulubu…. ¿Los buscaste?» → **«No están, cerrar»** · «Seguir contando».
- **Reabrir:** al cerrar, «T-03 · nivel 2 cerrada · 14 productos · [Reabrir]» queda visible 30 s junto a la
  siguiente ubicación ya entregada.

### 2.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Cargando catálogo | «Bajando el catálogo de productos: 6,200 de 11,816» con barra (`scaleX`); se puede escanear desde que termina; si falla: «No se pudo bajar el catálogo. Sin él no se reconocen los códigos. [Reintentar]» |
| Esperando ubicación | Esqueleto de la barra de ubicación; «Pidiendo tu siguiente ubicación…» en línea, < 300 ms de ruedita |
| Vacío (no hay más ubicaciones) | «Ya no quedan ubicaciones por contar en tu zona.» + estado de subida + **[Cerrar jornada]** (sólo se habilita con 0 sin subir; si hay: «Quedan 3 sin subir: no cierres hasta que suban») |
| Falló al pedir ubicación | «No se pudo pedir tu siguiente ubicación. Tus capturas están guardadas. [Reintentar]» |
| Sin red | Línea fija: «Sin red · 6 capturas guardadas en este teléfono» (`pi-wifi`, peso); se sigue contando; ⛔ la ubicación **no** se cierra sin red si el cierre necesita confirmar con el servidor: «Se cierra en cuanto haya red» |
| Rechazo del servidor (4xx) | «1 captura no se pudo subir: el folio ya no acepta capturas. Avísale a tu supervisor.» — ⛔ no «se suben solas» (V13) |
| Código no reconocido | «No reconozco 7501234567890.» + campo «Búscalo por nombre» (`enterkeyhint="search"`) |
| Código ambiguo | «Este código es de 2 productos. ¿Cuál tienes en la mano?» + dos botones de 48 px con nombre y presentación |
| Duplicado en la ubicación | «Ya anotaste 3 cajas de este producto aquí.» **[Sumar] (Enter)** · [Reemplazar] |
| Lote parcial (subida) | «12 subidas · 2 no se pudieron» con las dos por nombre en «Anotado aquí» |
| Nombre de 80 caracteres | hasta 3 líneas a `--fs-lg`; si con eso el campo de cantidad queda bajo el teclado, la vista se desplaza al campo (NO MEDIDO a 420 px) |
| Cantidad grande | hasta 6 dígitos sin saltar de renglón; `max` del servidor |

### 2.5 Clics con N capturas en una ubicación

| Tarea | Hoy *(est., capa 3)* | Meta |
|---|---|---|
| Por captura | escanear (gatillo) + cantidad + Registrar = **2**; +1 si la unidad no es la del código | **2** (cantidad + Enter); +1 por cada presentación extra (cantidad + `Siguiente`) |
| «3 cajas + 2 displays + 7 piezas» | **imposible**: la segunda captura reemplaza a la primera (K6) | **4** (3, Sig., 2, Sig., 7, Enter → cuenta como 3 campos + Enter) |
| Cerrar con capturas | **1** «Terminé» | **0**: escanear el cartel |
| Cerrar vacía | **1**, indistinguible de saltada | cartel + **1** «Está vacía» |
| Cerrar con faltantes esperados | toast de 8 s que se va | **1** «No están, cerrar» (la excepción) |
| **N = 40 capturas, 1 ubicación** | ≈ **81** | ≈ **80**, pero **lo que gana es verdad**: vacía ≠ saltada, varias presentaciones, borrar ≠ cero |

**Siguiente paso que deja listo:** la siguiente ubicación **ya entregada** en la misma respuesta del cierre
(existe, `[ICR.M8b]`), con el campo de escaneo enfocado.

### 2.6 Lo que hace el sistema solo, y la única decisión

- **Solo:** entrega la ubicación; reconoce el producto; **preselecciona la presentación del código**; convierte a
  piezas; detecta el duplicado; guarda en el teléfono y sube; cierra con el cartel; manda la hora **de la
  captura** (no de la subida) y un latido al servidor (para que P3a no lo dé por detenido cuando sólo no hay red).
- **La decisión del contador:** **cuánto hay**, y **«está vacía» / «no están»**. Nada más.

### 2.7 Texto literal

| Dónde | Texto |
|---|---|
| Estado | «Llevas 14 · todo subido» · «Llevas 14 · 3 por subir» · «Sin red · 6 capturas guardadas en este teléfono» |
| Campo | «Escanea producto o cartel» |
| Producto | «Lo escaneaste como caja de 30 piezas» |
| Rótulos de campos | «Cajas (30 piezas)» · «Displays (6 piezas)» · «Piezas» — ⛔ se corrige V1: **nunca** «sin unidad» junto a una unidad |
| Total | «= 90 piezas» |
| Botón principal | **Registrar** |
| Vacía | Botón «Está vacía» → «¿T-03 · nivel 2 está vacía? Se guarda como 0 a propósito.» **[Sí, está vacía]** · [Volver] |
| Faltantes esperados | «Esta ubicación suele tener 3 productos que no anotaste: …. ¿Los buscaste?» **[No están, cerrar]** · [Seguir contando] |
| Cerrada | «T-03 · nivel 2 cerrada · 14 productos.» [Reabrir] · «Sigue: T-04 · nivel 1» |
| Borrar (en «Anotado aquí») | «Quitar» → «¿Quitar 3 cajas de Mazapán…? No cuenta como 0.» |
| Sin cartel (menú) | «Cerrar sin cartel» → «¿Por qué no pudiste escanear el cartel?» (opciones: no tiene cartel · está dañado · otro) |

### 2.8 Riesgos contra `VALORES.md`

| § | Renglón | Riesgo en P1 | Criterio |
|---|---|---|---|
| 1 | Rótulo contra celda | **V1**: «sin unidad» se pinta siempre | rótulo por presentación; la prueba ejerce el render, no el texto del fuente |
| 1 | Dato no medido | **V2** «0/0» si falla; **V14** borrar = 0 | «Llevas —» si falla; «Quitar» manda una intención distinta de «0» |
| 2 | Objetivo táctil | contador de pie, con el producto en la otra mano | 48 px en campos y Registrar; separación ≥ 8 px entre «Sí, está vacía» y «Volver» |
| 2 | Borde del campo | `--border-color` daría 1.27:1 | el campo de cantidad con borde ≥ 3:1 (p. ej. `--fg-2`, 7.73) — verificar el de `.p-inputtext` |
| 2 | `aria-live` | 2–3 regiones hoy por captura (brecha, ficha §3c) | **una**: «Guardado: 3 cajas de Mazapán De la Rosa»; la red sólo al cambiar |
| 2 | Zoom | campo a 16 px mínimo en táctil (CSS global) | no bajar el campo de cantidad de 20 px |
| 5 | Áreas seguras | barra inferior en iPhone | `env(safe-area-inset-bottom)` en la hoja inferior |
| 9 | Cambios sin guardar | campos llenos y se escanea otro producto | lo tecleado sin registrar **se registra solo** al escanear el siguiente (es lo que el contador quiso) o pregunta; decisión en la piloto (NO MEDIDO) |
| 9 | Doble clic | Registrar dos veces | el botón se apaga en el primer toque; el `scan_uuid` hace idempotente la subida |
| 11 | Avisos a la vez | hoy pueden coincidir **6** | uno arriba (red/subida) y el resto en la hoja «Anotado aquí» con su conteo |
| 15 | INP < 200 ms | captura en teléfono de gama media | **NO MEDIDO**; Web Vitals por ruta ya existe (`UsoService.medirWebVitals`) |

---

## 3. P3a · Supervisión en vivo — supervisor (tableta)

### 3.1 La frase y las cinco preguntas

- **La frase** (reescrita): ***«¿Qué está deteniendo la vuelta?»*** — «¿va a tiempo?» es el veredicto que la
  contesta (la hora estimada de término), no una segunda pregunta.
- **(1) Qué ve y en qué orden** [S §3]: veredicto de la vuelta (cuántas ubicaciones faltan y a qué hora termina a
  este ritmo) → **detenidos** (persona, ubicación, minutos) con su acción → todas las ubicaciones en orden de
  recorrido, por estado → quién está en cada una.
- **(2) Qué no ve:** ⭐ **el teórico y las diferencias** (antes de la conciliación no existen [S §2]; tampoco en
  reconciliación: eso es F5, no el supervisor — se corrige el nivel 2 de [S §3]); editar el equipo; «Equipos por
  pasillo»; «Calcular discrepancias»; «Reconciliar»; «Cancelar» en la barra; jornadas e interrupciones a primer
  nivel.
- **(3) Accesibilidad:** «detenido» con palabra e ícono; toda ubicación tocable a 44 px; de la persona a sus
  capturas a un toque.
- **(4) Ligas:** ve el latido de **P1**; al cerrar la última vuelta manda a **F4**; si hay dos supervisores, el
  reparto de ubicaciones sale de **F1**.
- **(5) ¿Le toca?** Sí: es la única pantalla que puede **liberar o reasignar** una ubicación (hoy imposible).

### 3.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | «**9**» ubicaciones por cerrar + «A este ritmo terminas a las 13:40 · el corte de la vuelta es a las 13:00» | `--fs-display`/`--fw-black`; frase `--fs-lg`/`--fw-bold` |
| **Secundario** | Detenidos (fila con persona, ubicación, minutos y dos acciones); rejilla de ubicaciones | `--fs-body`/`--fw-bold` en el nombre; minutos `--fs-h3` tabular |
| **Terciario** | Ritmo de la última media hora, vuelta, píldora | `--fs-xs`/`--fg-3` |
| **A pedido** | Persona → capturas, jornadas, interrupciones (side-peek) | — |

### 3.3 Esqueleto (tableta 1024 × 768)

```
┌────────────────────────────────────────────────────────────────────────────────┐
│ Supervisión · Yurécuaro · vuelta 1                        [actualizado hace 5 s]│
├────────────────────────────────────────────────────────────────────────────────┤
│  9   ubicaciones por cerrar de 56.                                             │ PRIMARIO
│      A este ritmo terminas a las 13:40; la vuelta cierra a las 13:00.          │
│      Ritmo: 42 capturas por hora en la última media hora                       │ terciario
├────────────────────────────────────────────────────────────────────────────────┤
│ DETENIDOS (2)                                                                  │
│ ⚠ Luis M.   T-07 · nivel 1   18 min sin capturar   [Reasignar a Ana] [Liberar] │ fila 56 px
│ ⊘ Ana R.    B-02 · nivel 3   sin señal hace 12 min · 6 capturas en su teléfono │ ← distinto: NO es detenido
├────────────────────────────────────────────────────────────────────────────────┤
│ UBICACIONES (56)   Todas ▾                                                     │
│ ┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐┌────┐       │ mosaicos 72×56
│ │T-01││T-02││T-03││T-04││T-05││T-06││T-07││...                               │  código + palabra
│ │✓14 ││✓ 0 ││◷ en││○ sin││    ││    ││⚠ det│                                  │  ✓14 = cerrada, 14 prod.
│ └────┘└────┘└────┘└────┘└────┘└────┘└────┘                                    │  ✓0  = vacía a propósito
│ Leyenda: ✓ cerrada (con N productos) · ✓0 vacía a propósito · ◷ en curso ·     │
│          ○ sin empezar · ⚠ detenida                                            │
├────────────────────────────────────────────────────────────────────────────────┤
│                                     (al 100 %)  [ Avisar a la mesa de control ] │
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Foco al entrar:** el primer detenido, con «Reasignar a …» enfocado (la persona libre más cercana en el
  recorrido, ya propuesta). Sin detenidos, la rejilla.
- **La rejilla muestra las 56**, no sólo «en curso» (V9): terminadas, vacías, en curso, sin empezar y
  **nunca entregadas** (las que quedaron fuera de la cola, si las hubiera, con «fuera de la cola»).
- Al llegar al 100 %, el sistema **ya avisó** a la mesa; el botón queda como «Ver la compuerta».
  «Pasar a la vuelta 2» (si la piloto decide segundo conteo total) es la acción principal sólo en ese momento.

### 3.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de la cifra, 2 filas de detenidos y la rejilla de 56 mosaicos |
| Vacío (la vuelta no ha empezado) | «La vuelta empieza cuando el capitán firme el acta de corte.» [Ver acta de corte] |
| Vacío de detenidos | «Nadie está detenido.» (una línea, sin caja) |
| Falló | «No se pudo leer el avance. Lo que ves es de hace 2 min. [Reintentar]»; liberar y reasignar se apagan |
| Dato añejo | `staleAfterSec = 30` (el piso cambia rápido): pasado, píldora en negrita y las acciones se apagan |
| Lote parcial | «Liberar las 3 de Luis»: «2 liberadas · 1 no: tiene capturas sin subir» |
| **Sin señal ≠ detenido** | Si el teléfono no manda latido, la fila dice «sin señal hace 12 min · 6 capturas en su teléfono» con ícono `pi-wifi` tachado, **sin** acción de reasignar a un toque: «Reasignar igual» pide confirmación nombrando las capturas que se pueden pisar |
| Nombre largo | dos líneas en la fila de detenido; en el mosaico sólo el código de ubicación |
| Más de 2 supervisores | cada uno ve **su tramo** del recorrido; «Ver todo el piso» a un toque |

### 3.5 Clics con N ubicaciones detenidas

| Tarea | Hoy | Meta |
|---|---|---|
| Liberar o reasignar una ubicación | **∞** (no se puede) | **1** («Reasignar a Ana», persona propuesta) o **2** (elegir a otra) |
| N = 4 detenidas | ∞ | **4–8** |
| Avanzar de vuelta | 1 + confirmación; «Avanzar igual» manda `forzar` sin motivo (V8) | **1** al 100 % (propuesto); «Avanzar igual» = motivo obligatorio + confirmar, y **no salta F4** |
| Avisar a la mesa | — | **0** (automático) |

**Siguiente paso que deja listo:** tras reasignar, el foco baja al siguiente detenido; al 100 %, la mesa ya
recibió el aviso y la pantalla ofrece «Ver la compuerta».

### 3.6 Lo que hace el sistema solo, y la única decisión

- **Solo:** reparte ubicaciones (cola); detecta silencios > 15 min **con el latido del teléfono** (no con la hora
  de subida); propone a quién reasignar; calcula el ritmo y la hora de término; propone el avance al 100 %;
  avisa a la mesa.
- **La decisión del supervisor:** **liberar o reasignar** (excepción) y **pasar de vuelta** (o avanzar igual, con
  motivo).

### 3.7 Texto literal

| Dónde | Texto |
|---|---|
| Título | **Supervisión · Yurécuaro · vuelta 1** |
| Veredicto | «**9** ubicaciones por cerrar de 56. A este ritmo terminas a las 13:40; la vuelta cierra a las 13:00.» |
| Veredicto al 100 % | «**56 de 56** cerradas. Ya le avisamos a la mesa de control.» [Ver la compuerta] |
| Detenido | «Luis M. · T-07 · nivel 1 · 18 min sin capturar» |
| Sin señal | «Ana R. · B-02 · nivel 3 · sin señal hace 12 min · 6 capturas en su teléfono» |
| Acciones | **Reasignar a Ana** · «Liberar» · «Reasignar a otra persona…» |
| Liberar | «¿Liberar T-07 · nivel 1? Luis dejará de tenerla y la tomará el siguiente que quede libre.» |
| Avanzar igual | «¿Por qué avanzas con 3 ubicaciones abiertas?» (obligatorio) · «Esto no aplica el cero: la mesa de control las va a ver abiertas.» |

### 3.8 Riesgos contra `VALORES.md`

| § | Renglón | Riesgo | Criterio |
|---|---|---|---|
| 1 | Rótulo contra lo que muestra | «detenido» con un teléfono sin red es **falso** | latido + hora de captura; «sin señal» distinto (ICR.UI.2) |
| 1 | Cifra recorrible | «N terminados» hoy no se recorre (V9) | cada estado del mosaico filtra la rejilla |
| 2 | Objetivo táctil | mosaicos de 56 | ≥ 44 × 44; 72 × 56 propuesto |
| 2 | Color solo | estados por color | ícono + palabra en cada mosaico; leyenda visible |
| 7 | `--bad` | sólo «detenido» | «sin señal» sin rojo (no es error de la persona) |
| 11 | Controles por renglón | ≤ 3 | Reasignar a X · Liberar · (otra persona en el side-peek) |
| 13 | Ritmo | si se dibuja, eje en 0 y unidad «capturas por hora» | sparkline SVG; hueco sin datos se ve |

---
## 4. F5 · Investigación por causa — investigador de Contraloría (escritorio)

### 4.1 La frase y las cinco preguntas

- **La frase:** ***«¿Por qué difiere cada renglón?»***
- **(1) Qué ve y en qué orden:** cuánto falta por explicar (en pesos y renglones) y para cuándo → los grupos de
  sospecha en el orden del plan (corte → producto parecido → mal ubicado → unidad o costo → captura → merma
  conocida → sin sospecha) con su conteo y monto → dentro del grupo, los renglones **por cuánto cuestan** → por
  renglón, la ecuación y la evidencia.
- **(2) Qué no ve:** el resolver de cantidades «a mano» sin causa; la aprobación; el avance del conteo.
- **(3) Accesibilidad:** cada monto con su base («a costo, sin IVA»); cada cantidad con su unidad; **neta y bruta
  juntas**; cada folio de evidencia se abre (documento de Kepler, ubicación donde apareció); teclado completo
  (`j`/`k` entre renglones, `Enter` abre, `c` elige causa).
- **(4) Ligas:** llega de **F4** (con el acta firmada); la ecuación es la de **P5** (se reusa, no se reinventa);
  los folios del corte vienen de **F3b**; dónde vive el producto, de **P9**; el comentario del encargado; sale a
  **F6**. Los expedientes de Prevención: se abren desde aquí sólo para la merma desconocida grande (decisión
  Q18 del PM, pendiente).
- **(5) ¿Le toca?** Sí. Hoy el motivo es opcional (V6) y hay tres catálogos de causa: esta pantalla tiene **uno**,
  obligatorio en folios de cuadre a cero.

### 4.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | «**$18,420.50** sin explicar · 23 renglones · vence mañana a las 10:00» | cifra `--fs-display`/`--fw-black`; frase `--fs-lg`/`--fw-bold` |
| **Secundario** | `app-metric-strip`: bruta · neta · explicada · merma desconocida declarada; los grupos; la tabla | tira `--fs-lg`; grupos `--fs-h3`; celdas `--fs-sm` |
| **Terciario** | Base y universo de los montos, folio, quién contó | `--fs-xs`/`--fg-3` |
| **A pedido** | Side-peek del renglón: ecuación, capturas por ubicación, documentos del corte, comentario | — |

### 4.3 Esqueleto (escritorio)

```
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ Investigación · Yurécuaro · INV-2027-00015                          [actualizado hace 1 min]│
├────────────────────────────────────────────────────────────────────────────────────────────┤
│ $18,420.50  sin explicar · 23 renglones · vence mañana a las 10:00                         │ PRIMARIO
│ Bruta $96,310.50 · Neta −$41,220.30 · Explicada $77,890.00 · Merma desconocida $0.00       │ tira
│ A costo, sin IVA. 253 renglones con diferencia: 249 valuados; 4 sin costo coherente van en piezas, sin monto.  │ terciario
├────────────────────────────┬───────────────────────────────────────────────────────────────┤
│ SOSPECHA                   │ Corte · probado por documento — 14 renglones · $8,200.00       │
│ >Corte (probado)  14  $8.2K│ [ Aceptar las 14 como «documento del otro lado del corte» ]    │
│  Parecidos (pares) 6  $3.1K│───────────────────────────────────────────────────────────────│
│  Mal ubicado      9  $5.0K │ PRODUCTO          DEBÍA   CONTADO  DIF.     MONTO   EVIDENCIA   │
│  Unidad o costo   4   —    │                   QUEDAR                    (SIN IVA)           │
│  Captura          3  $0.9K │ Bubulubu 35 g     120 pz  0 pz    −120 pz  $1,020.00 V-88213   │
│  Merma conocida   2  $0.4K │                                                    09:14 ↗     │
│  Sin sospecha    23 $18.4K │ ...                                                             │
│                            │ Se muestran 14 de 14                                            │
│ Explicado 230 de 253       │                                                                 │
└────────────────────────────┴───────────────────────────────────────────────────────────────┘
│                              [ Declarar el resto como merma desconocida ] (cuando toque)    │
```

- **Foco al entrar:** el **primer grupo con causa probada y pendiente**, con «Aceptar las 14…» enfocado: es el
  clic que más pesos explica por clic (siguiente paso preparado).
- **«Sin sospecha»** queda al final de la columna aunque sea el más caro: es lo que se investiga **después** de
  vaciar lo barato (orden del plan). Dentro de él, por monto.
- **Renglón del grupo sospechado** (no probado): la causa sugerida ya viene **escrita en la celda Causa** como
  propuesta, con el sello de que la propuso el sistema; confirmar exige la evidencia (folio, foto, comentario).
- **Pares** (faltante de uno, sobrante de otro de la misma familia): una fila doble que se acepta como **una
  reclasificación**, no dos ajustes.
- **Sin costo coherente**: el monto dice «—» y la fila «sin costo coherente: 60 g a $949.25 la pieza no cuadra con
  la unidad» [A1b]; ⛔ nunca $0.00.

### 4.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de cifra, tira de 4, 7 grupos y 10 filas |
| Vacío (no hay acta de cobertura) | «La investigación empieza cuando se firme el acta de cobertura de Yurécuaro.» [Ver la compuerta] |
| Vacío (todo explicado) | «Todo explicado: $96,310.50 de diferencia bruta tienen causa.» **[Mandar a aprobación]** (o pasa solo, §4.6) |
| Falló | «No se pudieron leer las diferencias. [Reintentar]» — la tira **no** muestra $0.00: muestra «—» |
| Dato añejo | `staleAfterSec = 300`; el comentario del encargado puede llegar después: «1 comentario nuevo» |
| Lote parcial | «Aceptar las 14»: «13 aceptadas · 1 no: el documento V-88213 se canceló en Kepler» (queda seleccionada, pasa a «Sin sospecha») |
| Monto de 8 dígitos | columna de 9 rem; la tira usa `money()`, no `moneyShort()` (la abreviatura «$8.2K» sólo en la columna de grupos, con el monto completo en su `aria-label` y en el encabezado del grupo) |
| Plazo vencido | «Venció hace 3 h» en **negrita**, sin rojo (es urgencia, no error, STD §3.10) |

### 4.5 Clics con N renglones

| Tarea (ilustrativo: 120 renglones con diferencia) | Hoy *(est.)* | Meta |
|---|---|---|
| Por renglón | «Resolver» = abrir + cantidad + motivo opcional + guardar ≈ **4** | probado: **1 por grupo**; sospechado: **2** (confirmar causa + evidencia); sin sospecha: **3** (elegir causa + evidencia + guardar) |
| N = 120 (75 probados en 5 grupos · 30 sospechados · 10 sin sospecha · 5 a desconocida) | ≈ **480** | 5 + 60 + 30 + **1** (desconocida) ≈ **96** |

**Siguiente paso que deja listo:** al aceptar un grupo, el foco salta al siguiente grupo pendiente; cuando
«Σ causas + merma desconocida = bruta», el documento **pasa solo a F6** con su resumen y la pantalla lo dice.

### 4.6 Lo que hace el sistema solo, y la única decisión

- **Solo:** calcula la ecuación por producto; **propone la causa** en el orden del plan; **prueba** las que tienen
  documento (otro lado del corte, encontrado por el recuento en otra ubicación, par de familia); valúa sólo con
  costo coherente y **declara** el resto; suma «Σ causas + desconocida = bruta»; manda a F6 al cuadrar.
- **La decisión del investigador:** **la causa de lo que el sistema sólo sospecha** y **cuánto se declara merma
  desconocida**.

### 4.7 Texto literal

| Dónde | Texto |
|---|---|
| Título | **Investigación** |
| Veredicto | «**$18,420.50** sin explicar · 23 renglones · vence mañana a las 10:00» |
| Base | «A costo, sin IVA. 253 renglones con diferencia: 249 valuados; 4 sin costo coherente van en piezas, sin monto.» |
| Botón de grupo | **Aceptar las 14 como «documento del otro lado del corte»** |
| Causa propuesta | «Propuesta del sistema: mal ubicado — el recuento lo encontró en B-02 · nivel 3.» |
| Evidencia obligatoria | «Agrega el folio, una foto o una nota para guardar esta causa.» |
| Desconocida | **Declarar el resto como merma desconocida** → «Se declaran $4,120.00 a costo, sin IVA, en 5 renglones como merma desconocida. ¿Seguro?» |
| Separación | «No puedes investigar este folio: contaste en él.» |
| Ayudas | «diferencia bruta», «diferencia neta», «merma desconocida», «costo coherente», «documento del otro lado del corte» |

### 4.8 Riesgos contra `VALORES.md`

| § | Renglón | Riesgo | Criterio |
|---|---|---|---|
| 1 | Dato no medido | costo faltante como $0 (hoy en `reconcile` e IRA) | «—» + motivo; totales declaran cuántos quedaron fuera |
| 1 | Número dice con qué se calculó | montos sin base (V5) | «a costo, sin IVA» en el encabezado de tira y columnas |
| 1 | Unidad | V3: cantidades sin unidad | «pz», «cj» en cada cantidad, con la unidad base declarada |
| 4 | Tres niveles | tira de 4 + cifra titular + grupos | la tira en `--fs-lg`, la titular sola en `--fs-display` |
| 7 | Color de grupo | 7 grupos | sin tinte; nombre + conteo + monto |
| 14 | IA / motor | la causa propuesta parece dato | sello «Propuesta del sistema» + botón «Confirmar», nunca aplicada sin un clic (salvo lo **probado** por documento, que también se acepta en lote) |
| 9 | Doble clic | «Aceptar las 14» | apagado síncrono; el servidor idempotente por renglón |

---

## 5. F6 · Aprobación por monto — aprobador (escritorio)

### 5.1 La frase y las cinco preguntas

- **La frase:** ***«¿Apruebo este ajuste?»***
- **(1) Qué ve:** el ajuste en una línea (neto, faltante, sobrante, a costo sin IVA) → quién contó, quién
  investigó, quién aprueba (verificado) → el faltante sin explicar contra el 3 % del costo del inventario → las
  excepciones por nombre → el nivel que le toca y si sube a Dirección.
- **(2) Qué no ve:** el detalle de captura; editar cantidades o causas (para eso «Regresar a investigación»).
- **(3) Accesibilidad:** cada total se desglosa a sus renglones en un side-peek (agrupados por causa); teclado.
- **(4) Ligas:** de **F5** (regresar vuelve ahí con el motivo); a **F7a** (al aprobar se genera el documento) y a
  Contabilidad (póliza).
- **(5) ¿Le toca?** Sí: hoy «Reconciliar» está en P3, verde, durante el conteo, en un solo nivel [S §4].

### 5.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | «**−$41,220.30** neto a costo, sin IVA · Ajuste de Yurécuaro listo para aprobar» | `--fs-display`/`--fw-black`; frase `--fs-lg`/`--fw-bold` |
| **Secundario** | Tira: faltante · sobrante · bruta · sin explicar / 3 %; las tres personas; excepciones | `--fs-lg`; nombres `--fs-body`/`--fw-medium` |
| **Terciario** | Folio, fechas, versión del instructivo | `--fs-xs`/`--fg-3` |

### 5.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ Aprobación · Yurécuaro · INV-2027-00015                                              │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ −$41,220.30  neto, a costo sin IVA · Ajuste de Yurécuaro listo para aprobar          │ PRIMARIO
│ Faltante $68,765.40 · Sobrante $27,545.10 · Bruta $96,310.50                         │ ↗ cada uno se desglosa
│ Merma desconocida $4,120.00 = 0.3 % del costo del inventario (el SAT puede estimar   │
│ a partir de 3 %)                                                                     │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ ✓ Contaron 14 personas · ✓ Investigó María L. · ✓ Apruebas tú (no contaste ni        │
│   investigaste)                                                                      │
│ Nivel 1 de 2: por pasar de $25,000.00, después lo aprueba Dirección                  │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ EXCEPCIONES (2)                                                                      │
│ · 4 renglones sin costo coherente: van en piezas, sin monto (Bubulubu…, …) ↗         │
│ · 1 causa con evidencia sólo de comentario: Paleta Payaso… ↗                         │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ [Regresar a investigación]                                     [ Aprobar ajuste ]   │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Foco al entrar:** «Aprobar ajuste» si no hay bloqueos; con un bloqueo de separación de funciones, el botón
  está deshabilitado y el foco va a la línea que lo explica.
- «Regresar a investigación» es fantasma y **separado** del principal (Von Restorff).

### 5.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de cifra, tira y tres líneas |
| Vacío | «No hay ajustes esperando tu aprobación.» (con la lista de los últimos aprobados a un clic) |
| Falló | «No se pudo leer el ajuste. [Reintentar]»; «Aprobar» apagado |
| Dato añejo | `staleAfterSec = 600`; si F5 cambió algo después de que se abrió: «El ajuste cambió hace 2 min (María L. regresó un renglón). [Ver de nuevo]» y «Aprobar» se apaga hasta recargar |
| Separación rota | «No puedes aprobar: investigaste 12 renglones de este folio.» (`--bad-soft-fg`, con ícono `pi-lock`) |
| Nivel 2 | Para Dirección: la misma pantalla, con «Nivel 1 aprobado por *Persona* el 3-mar» arriba |
| Monto de 8 dígitos | `−$12,345,678.90` cabe en la cifra titular a 40 px en 1,180 px de ancho (≈ 360 px) |

### 5.5 Clics

| Tarea | Hoy *(est.)* | Meta |
|---|---|---|
| Aprobar | «Reconciliar» + confirmar = **2**, un nivel | **2** por aprobador (Aprobar + confirmar); **4** con dos niveles |
| Regresar | — | **2** (motivo + Enter) |

**Siguiente paso:** al aprobar, **el documento para Kepler se genera solo** y aparece en F7a con su responsable
avisado; la póliza queda armada para Contabilidad.

### 5.6 Solo y decisión

- **Solo:** verifica las tres personas; calcula el nivel por monto; calcula el 3 %; arma la lista de excepciones;
  genera el documento al aprobar; bloquea editar lo aprobado (contraajuste ligado).
- **Decisión:** **aprobar o regresar**.

### 5.7 Texto literal

«**Aprobación**» · «Ajuste de Yurécuaro listo para aprobar» · botón **Aprobar ajuste** · confirmación: «¿Apruebas
el ajuste de Yurécuaro por −$41,220.30 neto, a costo sin IVA? Ya no se podrá editar: para corregirlo se hace un
contraajuste.» **[Aprobar]** [Cancelar] · «Regresar a investigación» → «¿Qué tiene que revisar María?»
(obligatorio) · ayudas: «aprobación por monto», «3 % del costo del inventario», «contraajuste».

### 5.8 Riesgos

| § | Renglón | Criterio |
|---|---|---|
| 1 | Total sin desglose | faltante, sobrante, bruta y desconocida se abren a sus renglones en el side-peek |
| 1 | Universo | «Contaron 14 personas» se abre a los 14 nombres |
| 7 | Destructiva | «Aprobar» es la acción del día, no destructiva; «Regresar» fantasma y lejos |
| 9 | Doble clic | apagado síncrono; el servidor rechaza una segunda aprobación del mismo nivel |
| 2 | Color solo | los ✓ de las tres personas con palabra («no contaste ni investigaste») |

---

## 6. F7a · Exportación a Kepler y acuse — tercero que captura (escritorio)

### 6.1 La frase y las cinco preguntas

- **La frase:** ***«¿Ya quedó el ajuste en Kepler?»***
- **(1) Qué ve:** el estado en palabras (sin descargar · descargado, falta capturarlo · capturado con folio ·
  Kepler ya lo muestra) → los documentos `N-A-30` (sobrante) y `N-D-30` (faltante) con fecha del corte → el folio
  de Kepler y su cruce.
- **(2) Qué no ve:** la investigación ni la aprobación.
- **(3) Accesibilidad:** el archivo se nombra solo con tienda, fecha y folio; el folio de Kepler se teclea y se
  valida al salir del campo.
- **(4) Ligas:** de **F6**; a **Kepler** (captura) y al **ODS** (acuse automático); al acusar, **F8** se genera
  y **F7b** recibe la evidencia.
- **(5) ¿Le toca?** Sí: el backend existe (`GET :id/kepler-export`, `POST …/ack`, `GET …/status`) y **ninguna
  pantalla lo llama**: hoy un folio aprobado no mueve el ERP.

### 6.2 Orden de lectura

| Nivel | Pieza | Tokens |
|---|---|---|
| **Primario** | El estado: «Falta capturarlo en Kepler» / «Quedó en Kepler: N-D-30 12345» | `--fs-h2`/`--fw-bold` (sin cifra titular: no es un número) |
| **Secundario** | Los dos documentos (renglones, unidades, monto a costo sin IVA) y la acción del paso | `--fs-body`; celdas `--fs-sm` |
| **Terciario** | Quién aprobó, quién descargó y cuándo, última revisión del ODS | `--fs-xs`/`--fg-3` |

### 6.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Exportación a Kepler · Yurécuaro · INV-2027-00015                            │
├──────────────────────────────────────────────────────────────────────────────┤
│ Falta capturarlo en Kepler.                                                  │ PRIMARIO
│ Lo aprobó Laura P. el 3-mar · lo descargaste hoy a las 09:12                 │ terciario
├──────────────────────────────────────────────────────────────────────────────┤
│ DOCUMENTO   RENGLONES   UNIDADES        MONTO (A COSTO, SIN IVA)  FECHA      │
│ N-D-30      190         −2,410 piezas   $68,765.40                28-feb-27  │
│ N-A-30       63           +905 piezas   $27,545.10                28-feb-27  │
├──────────────────────────────────────────────────────────────────────────────┤
│ Folio que te dio Kepler                                                      │
│ N-D-30 [ 12345 ]   N-A-30 [ 12346 ]               [ Registrar acuse ]        │
│ Buscando el documento en Kepler… última revisión hace 4 min                  │ el sistema intenta solo
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Paso 1** (sin descargar): el principal es **«Descargar documento para Kepler»**; **paso 2**: **«Registrar
  acuse»**; **paso 3**: sin acción, «Quedó en Kepler».
- **Acuse automático:** si el ODS replica el documento, el sistema lo encuentra, **cruza renglones y unidades** y
  acusa solo: «Lo encontramos en Kepler: N-D-30 12345 con 190 renglones, cuadra.» (Q14: que el ODS lo replique
  a tiempo está **NO VERIFICADO**.)

### 6.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Vacío | «No hay ajustes aprobados por capturar.» |
| Falló | «No se pudo generar el documento. [Reintentar]» |
| **Re-descarga** | «Este documento ya lo descargó *Persona* el 3-mar a las 09:12. Si lo capturas otra vez en Kepler, el ajuste se duplica.» [Descargar de nuevo] [Cancelar] |
| **Acuse que no cuadra** | «El folio 12345 existe en Kepler pero trae 188 renglones de 190: faltan 2 (Bubulubu…, …).» — `--bad-soft-fg`, el acuse **no** se registra como cuadrado |
| **Dos documentos para el mismo folio** | «Kepler tiene dos N-D-30 con este ajuste (12345 y 12351). Uno sobra: cancélalo en Kepler.» |
| Folio mal tecleado | validación al salir del campo: «Kepler no tiene un N-D-30 12354 en Yurécuaro.» (si el ODS lo puede saber; si no: se acepta y queda «sin verificar en Kepler») |
| Separación | «No puedes registrar el acuse: aprobaste este ajuste.» |

### 6.5 Clics

| Tarea | Hoy | Meta |
|---|---|---|
| Exportar y acusar | **∞** (imposible desde la pantalla) | captura manual: **1** descargar + **2** acuse (folios + Enter) = **3**; con lectura del ODS: **1** (sólo descargar); con escritura de la Suite (K2, de Edgar): **0** |

**Siguiente paso:** al acusar, **F8 se genera** y la pantalla lo dice con su liga: «Listo. Los indicadores del
evento ya están: [Ver indicadores]».

### 6.6 Solo y decisión

- **Solo:** genera el documento con fecha del corte, idempotente; nombra el archivo; busca el documento en el ODS
  y acusa; cruza renglones y unidades; detecta duplicados; corre F8.
- **Decisión:** ninguna de fondo — **capturar en Kepler** es captura (CAP), y se queda humana sólo mientras la Suite
  no escriba (K2).

### 6.7 Texto literal

«**Exportación a Kepler**» · «Falta descargarlo» · «Falta capturarlo en Kepler» · «Quedó en Kepler: N-D-30 12345 y
N-A-30 12346» · botones **Descargar documento para Kepler** / **Registrar acuse** · archivo
`ajuste-inventario_yurecuaro_2027-02-28_INV-2027-00015.txt` · ayudas: «acuse», «N-A-30 / N-D-30».

### 6.8 Riesgos

| § | Renglón | Criterio |
|---|---|---|
| 1 | Mismo universo | la pantalla, el archivo y el acuse cuentan los mismos 253 renglones; si no, se dice |
| 9 | Doble clic / retrabajo | descargar dos veces avisa; registrar acuse se apaga en el primer clic |
| 10 | Número publicado | «unidades» siempre con su unidad base (piezas) |

---

## 7. P1-rec · Recuento dirigido — equipo de recuento (teléfono 390 px)

### 7.1 La frase y las cinco preguntas

- **La frase:** ***«¿Está este producto en alguna de estas ubicaciones?»***
- **(1) Qué ve:** el producto a buscar (nombre, presentación, foto si existe; cobertura de fotos NO MEDIDA) → sus
  ubicaciones posibles en orden de recorrido, cada una con su estado → al final, «No está en ninguna».
- **(2) Qué no ve:** ⛔ la cantidad teórica y el primer conteo. **Sí sabe que «debería estar»**: es inevitable y
  se declara en la ayuda.
- **(3) Accesibilidad:** igual que P1 (48 px, teclado numérico, todo arriba del teclado).
- **(4) Ligas:** la tarea sale de **F4** y su resultado vuelve ahí; «encontrado fuera de sus ubicaciones» alimenta
  la causa «mal ubicado» de **F5** y la asignación de **P9** para el siguiente evento.
- **(5) ¿Le toca?** Sí: es lo que impide borrar mercancía que sí estaba.

### 7.2 Orden de lectura

Primario: el producto (`--fs-lg`/`--fw-bold`) · secundario: la lista de ubicaciones con estado (`--fs-body`,
48 px por fila) y el campo de cantidad cuando lo encuentra · terciario: «producto 12 de 37 de tu lista»
(`--fs-xs`/`--fg-3`).

### 7.3 Esqueleto

```
┌──────────── 390 ────────────┐
│ Busca este producto   12/37 │
│ Mazapán De la Rosa 30 g     │ primario
│ caja de 30 · display de 6   │
├─────────────────────────────┤
│ Escanea el cartel donde estás│ campo de escaneo (foco)
├─────────────────────────────┤
│ ✓ T-03 · nivel 2  no estaba │
│ ◉ T-05 · nivel 1  estás aquí│ ← al escanear el cartel
│ ○ B-02 · nivel 3            │
├─────────────────────────────┤
│ (al escanear el producto en T-05)
│ Cajas (30) [  2 ]  Piezas [ ]│
│ [ Registrar · Enter ]        │
│ [ No está en ninguna ]       │ secundario, habilitado al escanear los 3 carteles
└─────────────────────────────┘
```

- **Escanear el siguiente cartel sin capturar** marca la ubicación anterior como «no estaba» (0 toques).
- **Escanear un cartel que no está en la lista** se acepta: «Lo buscas en C-01, que no es una de sus
  ubicaciones. Si lo encuentras aquí, se anota como mal ubicado.»

### 7.4 Estados y casos de borde

Cargando (esqueleto del producto y 3 filas) · vacío: «Ya no tienes productos por recontar.» [Cerrar jornada] ·
falló: «No se pudo pedir tu siguiente producto. Lo que anotaste está guardado. [Reintentar]» · sin red: igual que
P1 · cartel ilegible: «No pude escanear el cartel» en el menú → elegir la ubicación de la lista + motivo ·
producto sin foto: sólo texto, sin hueco gris · lista de 11 ubicaciones: desplazable con su total «3 de 11
revisadas».

### 7.5 Clics

| Tarea (ilustrativo: 214 productos, ~2 ubicaciones cada uno, 10 % aparece) | Hoy | Meta |
|---|---|---|
| Producto que aparece | **∞** (no existe) | **2** por ubicación donde aparece (cantidad + Enter) |
| Producto que no aparece | ∞ | **1** «No está en ninguna» (tras escanear los carteles) |
| N = 214 | ∞ | ≈ 21 × 2 + 193 × 1 ≈ **235 toques** + ~430 disparos del escáner |

**Siguiente paso:** el siguiente producto de su lista, **ordenado por recorrido** para no cruzar la tienda.

### 7.6 Solo y decisión

Solo: arma la lista, la ordena por recorrido, la entrega, marca «no estaba» al pasar al siguiente cartel, rechaza
que recuente quien contó esa ubicación. Decisión: **«no está en ninguna»** y la cantidad.

### 7.7 Texto literal

«Busca este producto» · «Escanea el cartel donde estás» · «Estás en T-05 · nivel 1» · «no estaba» · botón
**Registrar** · «No está en ninguna» → «¿Revisaste las 3 ubicaciones? Se va a contar como que no está.» [Sí, no
está] [Volver] · ayuda: «Sabes que este producto debería estar; no sabes cuánto. Busca y anota lo que veas.» ·
error de separación: «No puedes recontar T-03: la contaste tú.»

### 7.8 Riesgos

| § | Renglón | Criterio |
|---|---|---|
| 1 | Ceguera | 0 cantidades teóricas en la respuesta del servidor (no basta con no pintarlas: Cruce 6, lo que viaja) |
| 2 | Táctil | 48 px; «No está en ninguna» separado ≥ 16 px de «Registrar» |
| 9 | Poka-yoke | «No está en ninguna» deshabilitado hasta escanear todos los carteles, con el motivo escrito |

---

## 8. F3b · Acta de corte — capitán (firma) y encargado (testigo), tableta

### 8.1 La frase y las cinco preguntas

- **La frase** (reescrita): ***«¿Contra qué cifra se va a comparar lo contado?»*** — «qué documentos quedan fuera»
  es parte de esa cifra, no otra pregunta.
- **(1) Qué ve:** el estado del acta (falta tu firma) → hora de corte y resumen de la foto (renglones, negativos,
  valor a costo sin IVA con su cobertura de costo) → folios por tipo (último antes, primero después) → tránsito →
  recibido tarde y apartado.
- **(2) Qué no ve:** el teórico por producto (está en la foto guardada; no hace falta para firmar).
- **(3) Accesibilidad:** cada folio se abre; montos con base; cantidades con unidad; firmar a 44 px.
- **(4) Ligas:** sale sola desde **F1** a la hora del evento; sus folios alimentan la causa «corte» de **F5** y la
  foto es contra la que se calcula el ajuste de **F6/F7a**; al firmarse, abre la cola de **P1**.
- **(5) ¿Le toca?** Sí: sin acta no hay «ajuste contra la foto» (K2).

### 8.2 Orden de lectura

Primario: «**Falta tu firma**» + «Corte: domingo 28-feb-2027, 07:00» (`--fs-h2`/`--fw-bold`) · secundario: la
foto «4,212 productos · 318 en negativo · $1,284,330.10 a costo, sin IVA» (`--fs-lg`), la tabla de folios
(`--fs-sm`) · terciario: «foto tomada a las 07:00:03», quién atestigua.

### 8.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Acta de corte · Yurécuaro                                                    │
│ Falta tu firma. Corte: domingo 28-feb-2027, 07:00                            │ PRIMARIO
│ Foto: 4,212 productos · 318 en negativo · $1,284,330.10 a costo, sin IVA     │
│ (valuados 4,198; 14 sin costo coherente)              foto tomada 07:00:03   │
├──────────────────────────────────────────────────────────────────────────────┤
│ DOCUMENTO              ÚLTIMO ANTES        PRIMERO DESPUÉS                    │
│ Venta                  V-88213  06:58      V-88214  09:12 ↗                   │
│ Recepción              R-1120   sáb 18:40  — (ninguno)                        │
│ Traspaso de salida     T-1185   sáb 17:02  —                                  │
│ Traspaso de entrada    T-1179   sáb 16:30  —                                  │
│ Devolución             D-0412   vie 11:20  —                                  │
├──────────────────────────────────────────────────────────────────────────────┤
│ En tránsito (no cuenta en ninguna tienda): 3 traspasos — T-1180, T-1181,     │
│ T-1185 ↗                                                                     │
│ Recibido después del corte, apartado sin abrir: ninguno                      │
├──────────────────────────────────────────────────────────────────────────────┤
│ Testigo: Rosa G. (encargada) — firmó 07:04       [ Firmar acta de corte ]    │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 8.4 Estados y casos de borde

| Estado | Qué se ve |
|---|---|
| Antes de la hora | «La foto se toma sola el domingo 28-feb a las 07:00.» (cuenta regresiva en texto, sin animación) |
| **Falló la foto** | «No se pudo tomar la foto a las 07:00. Nadie puede empezar a contar hasta que se tome. [Reintentar ahora]» — `role="alert"` una vez |
| Falta el testigo | «Falta la firma del testigo (encargada).» — el capitán puede firmar primero |
| Venta después del corte | aparece como «primero después» con su hora, y su folio entra a la causa «corte» |
| Separación | «No puedes firmar como capitán: eres de Yurécuaro.» |
| Firmada | «Acta firmada a las 07:06. La cola de ubicaciones está abierta: 14 contadores ya pueden empezar.» |

### 8.5 Clics

Hoy *(est.)*: «Abrir folio» + diálogo de cinco decisiones ≈ **8–10**, sin acta. Meta: **0** para generar + **1**
firma del capitán + **1** del testigo, cada uno **en su sesión**.

**Siguiente paso:** al firmar los dos, **la cola se abre** y cada contador recibe su primera ubicación al entrar.

### 8.6 Solo y decisión

Solo: a la hora, toma la foto (con negativos, de la vista sin piso, principio 3), registra último y primer folio por
tipo, lista el tránsito, arma el acta, abre la cola al firmarse. Decisión: **firmar** (capitán) y **atestiguar**
(encargado).

### 8.7 Texto literal

«**Acta de corte**» · «Falta tu firma» · botón **Firmar acta de corte** → «Firmas que el corte de Yurécuaro es el
domingo 28-feb-2027 a las 07:00 y que la foto tiene 4,212 productos. ¿Firmar?» [Firmar] [Cancelar] · testigo:
botón **Firmar como testigo** · ayudas: «hora de corte», «foto del teórico», «tránsito».

### 8.8 Riesgos

| § | Renglón | Criterio |
|---|---|---|
| 1 | Número dice con qué se calculó | el valor de la foto declara cuántos renglones valuó con costo coherente [A1b] |
| 1 | Dato no medido | si falta un tipo de documento en el ODS: «sin dato», no «—(ninguno)» |
| 5 | Tableta | la tabla de 3 columnas cabe a 768 px sin apilar |

---

## 9. F2 · Mapa contra cuenta física — capitán (tableta, caminando)

### 9.1 La frase y las cinco preguntas

- **La frase:** ***«¿Las ubicaciones del mapa son las que hay en la tienda?»***
- **(1) Qué ve:** el veredicto (zonas por contar / zonas que difieren / todo coincide) → una fila por zona del plan
  (tienda, bodega, andén, dañado, devolución, consignación, terceros, camionetas), con **su cuenta primero** y el
  número del mapa **después** de capturarla.
- **(2) Qué no ve:** productos, existencias, el croquis detallado (P8); ⭐ **el número del mapa antes de contar**
  (es un testigo: si lo ve antes, se ancla a él).
- **(3) Accesibilidad:** un número por zona con teclado numérico; 48 px; las zonas que no existen en el mapa se
  dicen.
- **(4) Ligas:** corregir abre **P8** con la zona filtrada; aprobar congela el mapa y lo marca en **F1**; el mapa
  congelado es el universo de **F4**.
- **(5) ¿Le toca?** Sí: con cuadre a cero, una ubicación que no está en el mapa no se cuenta y se borra; 6 de 8
  tiendas no tienen mapa [A5].

### 9.2 Orden de lectura

Primario: «Faltan 2 zonas por contar» (`--fs-h2`/`--fw-bold`) · secundario: filas de zona con campo «contaste»
(`--fs-h3` tabular) · terciario: «mapa del 20-feb, 324 ubicaciones», quién lo editó por última vez.

### 9.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────┐
│ Mapa contra cuenta física · Yurécuaro                         │
│ Faltan 2 zonas por contar.                                    │ PRIMARIO
├──────────────────────────────────────────────────────────────┤
│ ZONA           CONTASTE     EN EL MAPA     RESULTADO          │
│ Tienda         [ 286 ]      286            ✓ coincide         │
│ Bodega         [  40 ]       38            difieren 2  [Corregir en el mapa] │
│ Andén          [     ]      (lo ves al capturar)              │ ← ciega
│ Dañado         [     ]      no existe en el mapa  [Darla de alta] │
│ ...                                                           │
├──────────────────────────────────────────────────────────────┤
│                                          [ Aprobar el mapa ] │ deshabilitado hasta coincidir
└──────────────────────────────────────────────────────────────┘
```

### 9.4 Estados y casos de borde

Cargando (8 filas) · tienda sin mapa: «Yurécuaro no tiene mapa todavía: no puede abrir un cuadre a cero.» [Dar de
alta ubicaciones] · falló: «No se pudo leer el mapa. [Reintentar]» · sin red: las capturas se guardan y se
comparan al volver · mapa editado después de capturar: «El mapa de bodega cambió hace 5 min (Persona). Vuelve a
contar bodega.» · aprobado: «Mapa aprobado y congelado para el evento del 28-feb. Nadie puede dar de alta ni de
baja ubicaciones hasta que cierre.»

### 9.5 Clics

Hoy **∞** (no existe). Meta: **N** capturas (una por zona, testigo) + **1** aprobar; cada diferencia, +1 al mapa
(corrección en P8) y volver.

**Siguiente paso:** si difiere, «Corregir en el mapa» abre P8 filtrada y al volver la zona queda por recontar; si
coincide, aprobar congela y marca la condición en F1.

### 9.6 Solo y decisión

Solo: compara, oculta el número del mapa hasta la captura, congela al aprobar, bloquea cambios durante el evento
(U3). Decisión: **contar** (testigo) y **aprobar**.

### 9.7 Texto literal

«**Mapa contra cuenta física**» · «¿Cuántas ubicaciones contaste en bodega?» · «coincide» · «difieren 2» · «no
existe en el mapa» · **Aprobar el mapa** → «Al aprobarlo, el mapa queda congelado hasta que cierre el inventario.»

### 9.8 Riesgos

§2 táctil 48 px · §9 entrada tolerante (acepta «286 », no acepta «2O6») · §1 la «coincidencia» depende de que P8
no tenga ubicaciones duplicadas (0 duplicadas es criterio de P8).

---

## 10. F8 · Indicadores del evento — capitán, Edgar (cualquier dispositivo)

### 10.1 La frase y las cinco preguntas

- **La frase** (reescrita): ***«¿El inventario mejoró el registro?»*** — el «por qué» es el desglose de cada
  indicador, no otra pregunta.
- **(1) Qué ve:** el veredicto en una línea (exactitud y no contados con existencia, contra la línea base) → los
  12 indicadores de la etapa 8, **cada uno con su línea base al lado** → lecciones con dueño.
- **(2) Qué no ve:** renglones de captura; acciones de operación.
- **(3) Accesibilidad:** a 390 px se apila; cada cifra se desglosa a un clic; lo NO MEDIDO dice por qué.
- **(4) Ligas:** se genera al acusar (**F7a**); su ritmo medido se carga en el siguiente **F1**.
- **(5) ¿Le toca?** Sí, y **Dirección entra sin la llave de supervisar** (U5).

### 10.2 Orden de lectura

Primario: «**91.4 %**» exactitud por renglón + «antes 23.3–61.1 % [A1]» (`--fs-display` / `--fs-lg`) · secundario:
tabla de 12 indicadores (valor · línea base · meta · unidad) · terciario: «misma cifra que el análisis del evento,
corrido el 3-mar 08:00», base de montos.

### 10.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Indicadores · Yurécuaro · trimestral de febrero 2027                         │
│ 91.4 %  exactitud por renglón · antes 23.3–61.1 % (septiembre, Kepler)       │ PRIMARIO
│ No contados con existencia: 0 (antes 48–550) · Negativos: 0 (antes 191–794)  │
├──────────────────────────────────────────────────────────────────────────────┤
│ INDICADOR                         ESTE EVENTO    ANTES        META           │
│ Cobertura (ubicaciones)           56 de 56       sin mapa     100 %  ✓       │
│ Pasan a cero confirmados          191 de 214     no medido    —              │
│ Diferencia bruta (costo, sin IVA) $96,310.50     no confiable —              │
│ % de la bruta explicada           95.7 %         no medido    —              │
│ Faltante sin explicar / costo     0.3 %          no medido    < 3 %  ✓       │
│ Ritmo                             42 renglones por hora-persona  no medido  — │
│ ...                                                                          │
├──────────────────────────────────────────────────────────────────────────────┤
│ Lecciones (3) · 2 con dueño · 1 sin dueño  [Asignar]                          │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Sin rojo ni verde** donde no hay meta (VALORES §1); con meta, ✓ + palabra, sin tono.
- «Antes» dice su universo y su fecha (septiembre, trimestral de Kepler) — no es el mismo instrumento que «este
  evento», y se dice.

### 10.4 Estados y casos de borde

Cargando (esqueleto de cifra y 12 filas) · vacío: «Los indicadores salen cuando se registre el acuse en Kepler.»
[Ver exportación] · falló: «No se pudieron calcular los indicadores. [Reintentar]» · **la pantalla y el análisis
no coinciden**: «La pantalla y el análisis del evento difieren en la exactitud (91.4 % contra 90.8 %). Avísale
a Sistemas.» (control de §13.2: nunca se publica en silencio) · indicador NO MEDIDO: «—» + «no medido: falta
`client_ts`».

### 10.5 Clics

Hoy: P4 se abre sólo con `SUPERVISAR`; Dirección no entra. Meta: **0** para generar; lectura sin clics; desglose a
**1**.

### 10.6 Solo y decisión

Solo: corre el análisis al acusar, compara con la línea base, carga el ritmo en el siguiente evento. Decisión: **las
lecciones y sus dueños**.

### 10.7 Texto literal

«**Indicadores**» · «exactitud por renglón» · «antes» · «meta» · «no medido» · «no confiable» · «misma cifra que el
análisis del evento» · ayudas: «exactitud por renglón», «diferencia bruta y neta», «merma conocida y desconocida»,
«3 % del CFF».

### 10.8 Riesgos

§1 indicador sin meta sin color · §1 gráfica con hueco (si se dibuja la serie por trimestre, el trimestre sin dato
es hueco) · §13 eje en 0 · §10 montos con `money()` · §2 a 390 px: tabla de 4 columnas con `.dt-stack`.

---

## 11. F1 · Evento trimestral — coordinador (escritorio)

### 11.1 La frase y las cinco preguntas

- **La frase** (reescrita): ***«¿Qué le falta a este evento para poder abrirse?»*** — tienda y domingo son la
  identidad del evento, no otra pregunta.
- **(1) Qué ve:** el veredicto («faltan 2: mapa sin aprobar, tolerancias sin firmar») → la lista de lo que lo
  completa: fecha y hora de corte, capitán, tres grupos con tamaño asignado contra calculado, tolerancias por
  clase, mapa aprobado, instructivo vigente.
- **(2) Qué no ve:** productos, teórico, avance de conteo. El calendario de la red es otra vista del módulo.
- **(3) Accesibilidad:** cada «falta» con palabra e ícono y su liga al lugar donde se arregla; teclado completo.
- **(4) Ligas:** F2 (mapa), firma de Edgar (tolerancias), F3b (a la hora, abre el folio solo), F8 (ritmo).
- **(5) ¿Le toca?** Sí: los 14 folios de la Suite se abrieron sin capitán, sin corte y sin tolerancias [A6].

### 11.2 Orden de lectura

Primario: «Faltan **2**: mapa sin aprobar, tolerancias sin firmar» (`--fs-h2`/`--fw-bold`; el 2 no es cifra
titular: el veredicto es la lista) · secundario: la lista de verificación (`--fs-body`) · terciario: versión del
instructivo, quién propuso la fecha.

### 11.3 Esqueleto

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Evento · Yurécuaro · domingo 28-feb-2027                                     │
│ Faltan 2: mapa sin aprobar, tolerancias sin firmar.                          │ PRIMARIO
├──────────────────────────────────────────────────────────────────────────────┤
│ ✓ Fecha y hora de corte     dom 28-feb-2027, 07:00 (propuesta: la tienda     │
│                             vende 5 veces en 90 domingos [A8])               │
│ ✓ Capitán                   Jorge T. (Sahuayo)                               │
│ ✓ Contadores                14 asignados · sugeridos 14 (ritmo de referencia,│
│                             todavía no medido)                               │
│ ✓ Recuento                  6 asignados · sugeridos 6 (48–550 pasan a cero)  │
│ ✓ Supervisores              2 (1 por cada 8 contadores)                      │
│ ◷ Mapa aprobado             falta — el capitán lo cuenta en F2  [Ir al mapa] │
│ ◷ Tolerancias por clase     falta la firma de Edgar (una por trimestre)      │
│ ✓ Instructivo               versión 2027-01, vigente                         │
├──────────────────────────────────────────────────────────────────────────────┤
│                                              [ Publicar evento ] (deshab.)   │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 11.4 Estados y casos de borde

Cargando · vacío: «No hay eventos planeados. El siguiente sugerido es Yurécuaro, domingo 28-feb.» [Aceptar
sugerencia] · falló: [Reintentar] · **custodio en un grupo**: «Rosa G. es encargada de Yurécuaro: no puede
contar en su tienda.» · **persona de la tienda sin pareja**: «Pedro S. es de Yurécuaro: sólo puede contar en pareja
con alguien de fuera. [Elegir pareja]» · **capitán de la misma sucursal**: rechazado con su nombre · fecha que no es
domingo: se permite con advertencia en texto («ese día la tienda vende»).

### 11.5 Clics

Hoy: **no existe**; abrir un trimestral en P2 ≈ **8–10** *(est.)*. Meta: **≈ 5** por evento (aceptar fecha,
elegir capitán, aceptar cuadrilla calculada, confirmar grupos, publicar) + **1** firma de tolerancias por
trimestre (Edgar).

**Siguiente paso:** al publicar, el capitán recibe **F2** con el mapa de su tienda; a la hora de corte, F3b sale
sola y el folio se abre.

### 11.6 Solo y decisión

Solo: propone calendario y fecha, calcula cuadrilla y recuento, rechaza custodios y capitán local, precarga
tolerancias, liga el instructivo vigente. Decisión: **fecha, capitán, nombres de los grupos, publicar**.

### 11.7 Texto literal

«**Evento**» · «Faltan 2: …» · «sugeridos 14 (ritmo de referencia, todavía no medido)» · **Publicar evento** →
«Al publicarlo, el capitán recibe el mapa para contarlo y el domingo a las 07:00 se toma la foto sola.» · ayudas:
«capitán», «tolerancias por clase», «pareja de fuera».

### 11.8 Riesgos

§1 número que dice con qué se calculó (la cuadrilla sugerida con un ritmo no medido) · §9 datos ya capturados (el
capitán y los grupos del evento anterior se proponen, no se vuelven a teclear) · §11 ≤ 6 elementos seguidos: la
lista tiene 8 → dos bloques: «Quién» (capitán, grupos) y «Con qué» (fecha, mapa, tolerancias, instructivo).

---

## 12. Resumen de clics y decisiones

| Interfaz | Usuario | Clics hoy | Clics meta | La única decisión |
|---|---|---|---|---|
| F4 | Mesa | ∞ | ≈ 9 por evento | declarar terceros · generar el acta |
| P1 | Contador | ≈ 2N + 1 | ≈ 2N; cerrar 0 (cartel); vacía 1 | cuánto hay · «está vacía» / «no están» |
| P3a | Supervisor | ∞ (liberar) | 1–2 por detenido; avanzar 1 | liberar o reasignar · pasar de vuelta |
| F5 | Investigador | ≈ 4N | 1 por grupo probado + 2 por sospechado + 1 | causa de lo sospechado · merma desconocida |
| F6 | Aprobador | 2 (un nivel) | 2 por nivel | aprobar o regresar |
| F7a | Tercero | ∞ | 3 (manual) · 1 (ODS) · 0 (K2) | — (captura) |
| P1-rec | Recuento | ∞ | 2 por hallazgo · 1 por «no está» | cantidad · «no está en ninguna» |
| F3b | Capitán / encargado | ≈ 8–10 | 1 + 1 | firmar · atestiguar |
| F2 | Capitán | ∞ | N zonas + 1 | contar (testigo) · aprobar |
| F8 | Capitán / Edgar | sin acceso (Dirección) | 0 | lecciones |
| F1 | Coordinador | ≈ 8–10 (P2) | ≈ 5 + 1 firma trimestral | fecha · capitán · grupos · publicar |

---

## 13. Observaciones de diseño UI — revisión del plan (2026-12-01)

> **Evidencia: nivel C.** Se leyeron el plan (§13–§16), los anexos de la capa 3, de brecha de pantallas y del
> supervisor, y los tokens. **No se abrió ninguna pantalla**: cada observación es **un criterio a verificar** en
> la pantalla viva (revisión de nivel A, `auditoria-diseno` §5), no un defecto medido. Severidad: 🔴 la pantalla
> afirmaría algo falso, escondería lo que importa o perdería/duplicaría trabajo → **bloquea pasar C3 a 🚀** ·
> 🟠 se resuelve dentro de la fase · 🟡 mejora o deuda con nombre.

**La prueba de la frase**, por pantalla (las que la capa 3 escribió con «y» se reescriben):

| Pantalla | Capa 3 | Propuesta |
|---|---|---|
| F4 | ¿Se puede aplicar el cero, y si no, qué falta? | **¿Qué falta para poder aplicar el cero?** |
| P1 | ¿Qué cuento ahora, y quedó guardado? | **¿Qué tengo que contar ahora?** («guardado» es una línea de estado) |
| P3a | ¿Va a tiempo, y quién está detenido? | **¿Qué está deteniendo la vuelta?** (la hora de término es el veredicto) |
| F5 · F6 · F7a · P1-rec · F2 | (una sola pregunta) | sin cambio |
| F3b | ¿Contra qué cifra… y qué documentos quedan fuera? | **¿Contra qué cifra se va a comparar lo contado?** |
| F8 | ¿El inventario mejoró el registro, y por qué? | **¿El inventario mejoró el registro?** (el porqué es el desglose) |
| F1 | ¿Qué tienda qué domingo, y qué le falta…? | **¿Qué le falta a este evento para poder abrirse?** |

**La jerarquía propuesta** (§Q.5), en una línea por pantalla: F4 primario = condiciones que faltan; secundario =
la lista de la primera que falta; terciario = universo y hora · P1 = ubicación / producto y cantidad / estado de
subida · P3a = ubicaciones por cerrar y hora de término / detenidos / ritmo · F5 = sin explicar / grupos y
renglones / base · F6 = neto / tira y personas / folio · F7a = estado / documentos / quién y cuándo.

| # | Sev | Observación y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| **ICR.UI.1** | 🔴 | **La firma del acta puede afirmar una firma que no ocurrió.** El plan pone en F4 «1 *generar acta* + 1 firma del capitán» en la laptop de la mesa, y en F3b «1 firma del capitán + 1 del encargado». Si la firma se da con la sesión de quien tiene la pantalla abierta, el acta de cobertura —la única llave del cero— dice «firmó el capitán» sin que el capitán estuviera. Con cuadre a cero, eso es aplicar el borrado de 48–550 productos por tienda [A3] sin testigo | STD §1.1 (lo que la pantalla afirma) · etapa 0 «separación de funciones» | **0** botones «firmar por otro». La firma sólo se da desde la sesión del firmante (su tableta o teléfono); la pantalla de la mesa dice «Esperando la firma de *Capitán* — le llegó a su tableta». La prueba de C2 intenta firmar con otra sesión y espera el rechazo (regla 12: rota a propósito) |
| **ICR.UI.2** | 🔴 | **«Detenido» miente cuando el teléfono no tiene red.** El servidor guarda la hora de **subida** de cada captura, no la de captura [brecha §5]: un contador que cuenta sin red aparece «18 min sin capturar». El plan da al supervisor «liberar o reasignar en 2 clics» con la persona libre propuesta: reasignar una ubicación que alguien está contando sin red produce dos conteos de la misma ubicación y pisadas (hoy ya 11 de 24 capturas, 46 %, corregidas o pisadas [§13.2]) | STD §1.1 · §5.1 (no se pierde ni duplica trabajo) | P1 manda `client_ts` y un latido; P3a distingue **«sin capturar 18 min»** (acción a 1 clic) de **«sin señal hace 12 min · 6 capturas en su teléfono»** (reasignar pide confirmación nombrando las capturas). Sin latido implementado, P3a **no** propone reasignar |
| **ICR.UI.3** | 🔴 | **La compuerta podría habilitar el acta con datos viejos o con una lectura fallida.** F4 es una vista en vivo de cuatro condiciones; el plan no dice qué pasa si la actualización falla o se atrasa. Un ✓ pintado con el último dato bueno, o un «0 pendientes» por error de lectura (el caso «0 cortes» del estándar §1.3), habilita el cero | STD §1.3 · §3.6 | `staleAfterSec = 60`; pasado, «Generar acta» se apaga; una lectura fallida **nunca** pinta ✓ ni 0 (pinta «—» y «no se pudo leer»); el servidor **revalida** las cuatro condiciones al generar y rechaza si alguna no se cumple. Prueba negativa: simular la falla y ver el botón apagado |
| **ICR.UI.4** | 🔴 | **La misma palabra con dos universos.** «Cobertura», «avance» y «el folio X/Y» cuentan hoy **productos × vueltas** (V11) en P1, P2 y P3; el plan define la cobertura como **ubicaciones cerradas / ubicaciones del mapa**. Si F4 y F8 usan la nueva y P2/P3a la vieja, «cobertura 100 %» en la lista de folios convive con «54 de 56» en la compuerta. Además, el universo de la cola no es el mapa (8 de 56 fuera en Yurécuaro, `[ICR.M24]`) | STD §1.5 · §1.1 | «Cobertura» se reserva a **ubicaciones del mapa congelado**, y dice su universo («de las 56 del mapa aprobado el 27-feb»); lo de productos se rotula «renglones contados». P3a muestra las 56, con «fuera de la cola» si alguna no entró. Cruce 5 en la revisión de nivel A: P2, P3a, F4 y F8 dan la misma cifra |
| **ICR.UI.5** | 🟠 | **El orden de «pasan a cero» está dicho al revés de lo que protege.** El plan prioriza la lista «por *sin venta desde el último conteo*» [A3]. Lo que **no** se vendió es 77–95 % fantasma: es lo que menos riesgo tiene de borrar mercancía real. Lo que **sí** se vendió estuvo en la tienda hace poco: es lo que más probablemente está y se saltó. Recontar primero lo fantasma gasta el tiempo del equipo de recuento en lo que casi seguro no está | etapa 5 «la bandera roja más útil» · `diseno` §0b-1 (el orden es el de la tarea) | Orden por defecto de la condición 2 y de la lista de P1-rec: **«vendió desde el último conteo: Sí» primero**, después por recorrido; la columna se ve con su ayuda. Si el PM decide lo contrario, que lo escriba con su porqué |
| **ICR.UI.6** | 🟠 | **F2 le enseña al testigo la respuesta antes de que cuente.** La capa 3 dice que F2 muestra «en el mapa N · contaste M». La cuenta física del capitán es el **testigo** del mapa; si ve el 38 antes de contar la bodega, se ancla a él y el control vale menos | etapa 1 «tener contra qué comparar» · mismo principio que el conteo ciego | El número del mapa aparece **después** de capturar la cuenta de la zona («lo ves al capturar»). La prueba de C3 verifica que la respuesta del servidor no traiga el número antes de la captura (Cruce 6, lo que viaja) |
| **ICR.UI.7** | 🟠 | **La muestra en dos sentidos no está atada a ninguna condición.** El plan pide la muestra y que la zona que falla se recuente entera, pero el acta se habilita con cuatro condiciones que no la incluyen; la capa 3 la pone «abajo». Se puede firmar el acta con la muestra a medias | etapa 5 · STD §2.1 (lo que define el estado no se pliega) | Decisión del PM, escrita: recomendación — la zona que falla la muestra **reabre sus ubicaciones** (condición 1) y la muestra terminada es requisito de la condición 1. Plegada, la muestra dice «20 de 40 · 1 zona falló» |
| **ICR.UI.8** | 🟠 | **«0 toques para cerrar» depende de un cartel que puede no estar.** La meta de P1 cierra la ubicación escaneando su cartel. Sin cartel legible no hay cierre (el contador se queda atorado o «Termina» la jornada con la ubicación abierta), y un escaneo accidental del cartel cierra sin querer. Hoy el aviso de faltantes es un toast de 8 s (V10) | `diseno` M.6 (todo gesto tiene su botón) · STD §2.5 · §5.1 | «Cerrar sin cartel» en el menú, con motivo de una lista; al cerrar, «Reabrir» visible 30 s; el aviso de productos esperados es una **hoja** con «No están, cerrar» / «Seguir contando», nunca un toast. F3a verifica etiquetas = mapa antes del evento |
| **ICR.UI.9** | 🟠 | **Descargar dos veces el documento para Kepler duplica el ajuste.** F7a ofrece «1 descargar + 2 acuse»; nada en el plan impide que dos personas (o la misma, dos días) lo descarguen y capturen. El escritor actual «escribe la diferencia contraria si corre dos veces» [§14.1 principio 5] | STD §5.1 · VALORES §9 (doble clic, retrabajo) | Volver a descargar avisa quién y cuándo lo descargó; el acuse **cruza renglones y unidades** contra el ODS; dos documentos de Kepler para el mismo folio se señalan por nombre |
| **ICR.UI.10** | 🟠 | **Los montos de F3b, F5, F6 y F8 se calcularían con un costo que el propio plan declara no confiable.** [A1b]: un producto de 60 g a $949.25 la pieza. Si los totales suman sólo lo valuado sin decirlo, o ponen $0 donde falta costo (como hoy `reconcile` e IRA), la bruta, la neta y el 3 % del CFF se publican chicos | STD §1.3 · §1.6 · §1.7 | Todo total dice «a costo, sin IVA» y **cuántos renglones valuó**: «249 valuados; 4 sin costo coherente van en piezas, sin monto». Nunca $0.00 por costo faltante |
| **ICR.UI.11** | 🟠 | **La cuadrilla «calculada» de F1 usaría un ritmo que no existe.** El ritmo propio está NO MEDIDO (27 capturas [A7]); F1 propone «aceptar cuadrilla calculada» en un clic. Un 14 sin su fuente se lee como medido | STD §1.6 | «Sugeridos 14 (ritmo de referencia, todavía no medido)»; cuando haya ritmo medido, «con el ritmo de la piloto: 42 renglones por hora-persona» |
| **ICR.UI.12** | 🟠 | **Lo que cabe arriba del teclado del teléfono es una suposición.** P1 suma tres campos por presentación, el producto en hasta tres líneas, la ubicación y el estado, en ~420 px útiles (estimado, Q16 NO MEDIDO). Si el campo de cantidad queda debajo del teclado, la captura se hace a ciegas o con un desplazamiento extra por captura (×N) | `diseno` §3e M.3 · VALORES §2 (foco tapado) | Prueba de los ocho disparos en el teléfono real de la piloto; criterio: el campo enfocado y «Registrar» **visibles** con el teclado abierto, en 390 × 844 y 360 × 800, sin desplazar |
| **ICR.UI.13** | 🟡 | **Cinco de las once frases de la capa 3 llevan «y».** Ver la tabla de arriba. No es conflación (cada una es una pregunta dicha dos veces), pero si se construye tal cual, el veredicto se parte en dos bloques que compiten | STD §4.0b | Las frases propuestas arriba, en el doc de fase de C3 |
| **ICR.UI.14** | 🟡 | **Dos anexos dicen cosas distintas del supervisor.** El anexo del supervisor [S §3] le da un «nivel 2» con las discrepancias en dinero durante la reconciliación; la capa 3 (§5.1) dice que el supervisor no ve teórico ni diferencias. Si se construye desde el anexo, P3a crece con una sección de dinero que no es suya | STD §1.4 · `diseno` §0b-5 | P3a **sin** teórico ni diferencias en ninguna fase; las diferencias viven en F5. Corregir el anexo del supervisor o anotar que la capa 3 lo reemplaza |

**Después:** las cuatro 🔴 se vuelven items de C3 al abrir la tanda T4, y sólo la revisión de nivel A en pantalla
viva (§5 de `auditoria-diseno`) las da por cerradas — nunca esta revisión.

---

## 14. Lo NO MEDIDO

Todo lo visual, en las once pantallas: alturas y marco contra trabajo en px · lo que cabe arriba del teclado real
(Q16) · objetivos táctiles reales · recorrido con teclado · `forced-colors` · zoom y reflujo a 320 px · lector de
pantalla y número real de anuncios · INP y CLS · consulta de carga < 500 ms (los endpoints de F1–F8 **no
existen**) · cobertura de fotos de producto para P1-rec · si el borde de `.p-inputtext` pasa 3:1 (el de
`--border-color` **no**: 1.27 / 1.19, calculado) · si el ODS replica `N-A-30`/`N-D-30` a tiempo para el acuse
automático (Q14) · el ritmo propio (Q15) · si la persona que cuenta prefiere que lo tecleado sin registrar se
registre solo al escanear el siguiente producto (piloto, §13.4).

**Calculado** (nivel C, con controles 21.00 / 4.48 / 2.15 / 3.30 en verde): la tabla de §0.3. Un renglón falla AA
en uso real de esta capa — `--fg-3` sobre fila seleccionada en oscuro (4.41) — y uno falla 1.4.11 si se usa como
borde único de un campo — `--border-color` (1.27 / 1.19).

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-01 | Capa 4 escrita: once interfaces en orden de prioridad, cada una con la frase y las cinco preguntas, orden de lectura con tokens, esqueleto para el dispositivo de su usuario, estados y casos de borde, clics hoy → meta con el siguiente paso, lo que hace el sistema solo, texto literal y riesgos contra `VALORES.md`. Contraste calculado con controles. Catorce observaciones al plan (4 🔴, 8 🟠, 2 🟡) | Agente de diseño, para el PM |
