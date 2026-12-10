# Fase SE — Entrega de equipos: el acta de laptop, celular, tablet, escáner e impresora de tickets

> **Plan de record del PM**, escrito el 2026-12-07 por orden de Edgar («deben existir dos planes»).
> Parte la tarjeta [#103 del Tablero PM](https://github.com/edgarcg-01/MegaDulces_PM/issues/103) en dos:
> **acá** vive el acta de entrega (lo construido), y en
> [`FASE_RGA_REGISTRO_DE_ACTIVOS.md`](FASE_RGA_REGISTRO_DE_ACTIVOS.md) el registro de activos de la
> empresa, que es de otro tamaño y otro dueño. El método que las gobierna:
> [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
>
> ⚠️ **Sistemas tiene una versión local de este archivo, sin empujar** (commits `45dae79ec` … `0cddadf78`,
> declarados en la tarjeta). Cuando los empuje, los dos se reconcilian en **uno**: el **alcance y la
> frontera** los fija este documento; el **detalle de lo construido** lo aporta el suyo, que es quien lo
> midió. No se dejan dos planes de la misma fase (criterios §2.4).

```
OBJETIVO:  Que cada equipo que Sistemas entrega, devuelve, reasigna o cambia quede en un acta con
           folio, fotos y firma, consultable por folio, serie o IMEI, en vez de un Word suelto por equipo.
MÉTRICA:   Cobertura de actas = equipos asignados con acta firmada VIGENTE en la suite / equipos asignados.
           HOY: 0 — el numerador es 0 porque el módulo no existe en prod (medido el 2026-12-07).
           ⚠️ El denominador «25–28» lo DECLARÓ Sistemas; nadie lo contó. Contarlo es [SE.11].
           META: la fija Edgar al firmar D1.
CAPA TOPE: C3
ÁREA:      Plataforma (Sistemas)
DUEÑO:     ⬜ SIN CONFIRMAR — la tarjeta propone a Felipe (Sistemas) desde el 2026-11-24; a hoy, 13 días sin confirmar
ESTADO:    ⬜ propuesta — no se abre sin dueño y cierre comprometido (método §3.0b)
```

**Cómo se midió lo de este documento.** Consulta de **sólo lectura** a `pg-prod` el **2026-12-07**,
`system_identifier` **7688376744939610156** (prod VIVA), dentro de `BEGIN READ ONLY`. Lo que no se midió
se dice **NO MEDIDO**. ⛔ Todo lo que se afirma del **código construido** viene de la tarjeta #103, es
decir **lo declaró Sistemas**: el PM no lo ejerció. Donde eso importa, está marcado.

---

## 1. Qué problema resuelve

Sistemas llena un Word por cada equipo que entrega (`Formato de entrega de LAPTOP/CELULAR/TABLET.docx`).
No hay folio, no hay historia, no hay forma de preguntar «¿quién tiene esta laptop?» y, cuando un equipo
vuelve dañado, no queda constancia de con quién estaba ni en qué estado se recibió.

**Medido en prod el 2026-12-07:**

| Hecho | Medición |
|---|---|
| El módulo en prod | Los esquemas `it_assets`, `assets` y `sistemas` **no existen** |
| Su migración | `20261124122815` tiene **0 filas** en `public.knex_migrations` |
| Su permiso | **0 roles** tienen una clave `SISTEMAS_ENTREGAS_*` ni `ASSETS_*` (regla 20: sin repartir, el módulo no está entregado) |
| De dónde saldría la persona que firma | `hr.employees` tiene **0 filas**: hoy el nombre se teclea en el acta |

**Lo que Sistemas declara construido en local** (tarjeta #103; **NO MEDIDO por el PM**): acta con folio
`ENT-AAAA-NNNN`, fotos, lectura de la etiqueta con IA que el técnico confirma, PDF, tres formas de firma
(impresa, en pantalla, en pantalla con código por correo), QR de verificación, devolución con cargo
sugerido, reasignación y cambio de equipo. 23 commits, 120 pruebas unitarias y 60 de integración en verde
contra Postgres real. **No hay pantallas.**

---

## 2. Qué NO incluye

- ⛔ **El registro de activos de la empresa** (mobiliario, archiveros, escritorios, etiqueta por activo,
  resguardo, reparación, baja con dictamen). Eso es [`FASE_RGA`](FASE_RGA_REGISTRO_DE_ACTIVOS.md).
  Acá sólo se entregan **los cinco tipos que van con una persona** y se firman.
- **Cobrar** el cargo de una devolución: el acta lo **declara**; cobrarlo es de Finanzas o RH. Nada se
  escribe en Kepler ni en ContPAQi.
- Cambiar de equipo **y** de persona a la vez: son dos movimientos.
- Vehículos: su acta ya existe en FC.1, y es otro dominio.
- Credenciales nuevas: sólo se confirman las que ya existen (regla 7).
- Sincronizar con la hoja externa de Sistemas, o leer el QR de un papel firmado a mano.

---

## 3. Las capas

### C0 · Dato

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| SE.0 | Cuántos equipos asignados hay (25–28 **declarados**) | 🧪 declarado | ⛔ **Sin árbitro.** No hay fuente que los cuente: la hoja externa de Sistemas trae 30 renglones con 17 series repetidas y 9 sin sucursal, y `kepler_ods.kdt1` (993 renglones, **181 claves**, medido hoy) dice qué **tipo** de bien hay por sucursal, no la unidad. El número real sale de [SE.11] |
| SE.2 / SE.2a | La migración se aplica, registrada donde debe, con los nombres y la auditoría de la casa | 🧪 (local) | Verificación SQL: los objetos salen `f` antes y `t` después |
| SE.4 | El esquema existe en prod | ⬜ | La misma verificación, corrida en `md` por alguien con la llave |

⛔ **La métrica de esta fase no tiene denominador contado.** Mientras siga declarado, el porcentaje de
cobertura **se publica como NO MEDIDO**, nunca como 0 % ni como 100 % (ADR-056).

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| SE.R | La revisión previa aplicada: 27 de 29 hallazgos, 11 remates y 11 observaciones | 🧪 (local, declarado) | Cada arreglo con lógica roto a propósito una vez; detalle en la sub-tarea #120 |
| SE.10 | Cambiar el equipo de una persona es un solo movimiento y sólo devuelve lo que sale | 🧪 (local, declarado) | — |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| SE.1 | La API de entrega de equipos cableada en la suite (19 rutas con permiso + 5 públicas de firma y QR) | 🧪 (local, declarado) | sí | 60 de integración contra Postgres con RLS y Chromium real (declarado) |
| SE.3 | La API **arranca** con el módulo: `boot-api.yml` sobre el commit del PR, con un commit ya en prod como control | ⬜ | — | ⛔ Sin esto el arranque de Nest **no está verificado**: cambiaron firmas de `@Body()` y hay ruta nueva (#414 tiró la API en prod con el CI en verde) |
| SE.5 | `SMTP_*` y `ANTHROPIC_API_KEY` existen en k3s | ⬜ | — | Sin correo no sale el código de firma; la firma impresa funciona igual |
| SE.8 | Los endpoints que **escriben** probados por HTTP con el payload de la pantalla | ⬜ | sí | ⛔ Regla 13. Fija los payloads **antes** de construir la pantalla |
| SE.M | A la IA sólo sale lo necesario: código de firma fuera del asunto, foto sin EXIF ni GPS | 🧪 parcial (5 de 8, declarado) | — | — |

### C3 · UI

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| SE.P | Las páginas públicas de firma y verificación dicen la verdad desde un celular | 🧪 parcial (11 de 15, declarado) | — |
| SE.6 | `/equipos`: el técnico captura, revisa la lectura IA y pide firmas | ⬜ | pendiente |
| SE.5b | Quien entrega equipo tiene la llave (regla 20) | ⬜ | — |
| SE.7 | Piloto en Corporativo | ⬜ | — |
| SE.11 | **Contar** los equipos asignados y firmar su acta: es el denominador de la métrica | ⬜ | — |

⛔ Cargar la skill [`diseno`](../../../.claude/skills/diseno/SKILL.md) **antes** de tocar el primer archivo
de C3, con sus cinco preguntas por escrito.

---

## 4. Decisiones

| # | Decisión | Opciones | Recomendación | De quién |
|---|---|---|---|---|
| **D1** | ¿Se abre SE, con qué alcance, **con quién de dueño y para cuándo**? | (a) en pausa · (b) **aterrizar sólo C0–C2**: PR, migración y variables, con el permiso sin repartir, así que nadie nuevo ve nada · (c) completa | **(b)**, y es lo más barato del tablero: el código ya existe, revisado y probado. ⛔ Pero **(b) no se puede firmar sin D8 de RGA**: ver §4b | Edgar |
| **D2** ✅ | Esquema y API en inglés (regla 18) | — | ✅ Ya hecho en local. **Ratificación de trabajo hecho: no necesita a Edgar** (embudo §1) | — |
| **D3** | Quién recibe el permiso (regla 20) | (a) sólo `superadmin` en el piloto · (b) un rol de técnico con `GESTIONAR` y `VER` para quien cobra | **(a) en el piloto**, (b) antes de salir de Corporativo. Quién recibe `VER` lo dicen Sistemas y RH, no Edgar | Sistemas + RH |
| **D4** | Datos personales: fotos a un tercero, plazos de resguardo, quién ve la evidencia, aviso de privacidad, derechos ARCO, si la serie o el IMEI van en el QR | Las 10 preguntas de #122 y 3 de #121 | **La firma Dirección, no Edgar.** Legal contesta **antes de [SE.11]**, que junta 25–28 firmas de golpe | Dirección |
| **D5** ✅ | Qué es «la renovación» | — | ✅ Cuando cambia el equipo o la persona (Sistemas) | Sistemas |
| **D6** ✅ | Carga inicial: se firman de nuevo todos | — | ✅ Sistemas. **Ratificación: no necesita a Edgar** | Sistemas |

### 4b. ⛔ Por qué D1 y D8 no se firman por separado

Las dos fases **comparten la misma tabla** (`devices`), y su migración **todavía no está aplicada en
ningún ambiente compartido** (medido hoy: 0 filas en el ledger). Mientras siga así, cambiar el modelo
cuesta **editar el mismo archivo**. En cuanto SE aterrice su C0 sin el modelo completo, RGA tendrá que
**alterar tablas con datos adentro**.

**Recomendación del PM:** partir los planes **sí**, pero meter el modelo completo de RGA §7 a la migración
**antes** de que SE salga. Es un día ahora contra un arreglo caro después. Eso convierte a D8 en una
decisión **de hoy**, no del segundo tramo.

---

## 5. El orden

| Orden | Qué | Por qué ahí |
|---|---|---|
| 1 | D1 (con dueño y fecha) **y** D8 de RGA, juntas | §4b: sin las dos, o no se empuja nada o se empuja un modelo que habrá que alterar |
| 2 | El modelo completo entra a la migración ([RGA.12]) | Mientras es gratis |
| 3 | **PR a `main`** armado sobre `origin/main` sólo con los commits de SE; 1 conflicto trivial declarado en `scripts/docs-indices.js` | El envoltorio de migraciones exige que el archivo esté en `origin/main` |
| 4 | [SE.3] `boot-api.yml` sobre el commit del PR | El arranque de Nest no está verificado |
| 5 | [SE.4] migración en prod, **antes de soltar**, por alguien con llave a `md`, una por una | Una migración pendiente puede frenar el despliegue (`compuerta-migraciones.sh`) |
| 6 | [SE.5] variables en k3s | Sin correo no sale el código de firma |
| — | *Segundo tramo, con dueño y fecha:* [SE.8] → [SE.6] → [SE.5b] → [SE.7] → [SE.11] | La prueba HTTP fija los payloads antes de la pantalla |

---

## 6. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| No se empuja nada | **Edgar** | D1 sin firmar, 13 días | D1 + dueño + fecha |
| La fase no tiene dueño | **Edgar** | La tarjeta propone a Felipe «por confirmar»; nadie confirmó | Nombrarlo |
| El denominador de la métrica está declarado, no contado | Sistemas | No hay fuente que cuente los equipos | [SE.11]; hasta entonces la cobertura se publica NO MEDIDA |
| Las 60 pruebas de integración **no corren en ningún job del CI** | Quien tenga permiso sobre `.github/workflows` | Nunca se cablearon | Agregar el job antes de [SE.8] |
| [SE.4] no se puede correr desde la PC de Sistemas | Quien tenga la llave de `md` | Sin SSH | Correrlo después del merge |
| Retención de lo que se manda al proveedor de IA | **Edgar** | NO VERIFICADO: las páginas oficiales se contradicen | Confirmarlo en la consola y el contrato |
| ⛔ **Fuera de esta fase, y ya en prod:** los enlaces públicos quedan con su token en los registros de errores 5xx de la API (#119, 5 dominios) | **sin dueño** | Código compartido | Prioridad 0: no espera a ninguna decisión de alcance |

---

## 7. Definición de Terminado

- [ ] 1. Métrica **remedida** con el denominador **contado**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + fila del roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, con el permiso **repartido** (regla 20), o escrito por qué no y qué falta

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-24 | Sistemas trae el backend de fuera del repo y lo integra en local. Tarjeta #103 abierta para la revisión de Edgar. Propone a Felipe como dueño, «por confirmar» | 0Sistemas |
| 2026-11-25 | Sub-tareas #120 (revisión previa), #121 (páginas públicas), #122 (privacidad de la lectura IA) y #119 (seguridad, **ya en prod**) | 0Sistemas |
| 2026-11-27 | Sistemas pide reestructurar hacia el registro de activos. Nace el anexo del ciclo de vida | 0Sistemas |
| 2026-12-05 | Copia del anexo al Tablero, sin la premisa del tope de 4 fases | 0Sistemas |
| **2026-12-07** | **Auditoría del PM.** Re-medidas en prod las cifras de la tarjeta: **todas aguantan** (esquema ausente, 0 en el ledger, 0 roles, `kdt1` 993/181, `identity.departments` 22 sin código de 3 letras). Edgar ordena partir en dos planes: **éste** y [`FASE_RGA`](FASE_RGA_REGISTRO_DE_ACTIVOS.md). Se registra que D1 y D8 **no se firman por separado** (§4b) | Claude (PM) |
