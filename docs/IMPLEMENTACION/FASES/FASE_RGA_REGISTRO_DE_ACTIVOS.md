# Fase RGA — Registro de activos: una ficha, una etiqueta y siempre se sabe dónde está

> **Plan de record del PM**, escrito el 2026-12-07 por orden de Edgar («deben existir dos planes»).
> Es la **otra mitad** de la tarjeta [#103 del Tablero PM](https://github.com/edgarcg-01/MegaDulces_PM/issues/103):
> la que creció cuando Sistemas pidió registrar **todo tipo de activo, incluyendo archiveros, escritorios**.
> Su hermana, el acta de entrega, vive en [`FASE_SE_SISTEMAS_ENTREGAS.md`](FASE_SE_SISTEMAS_ENTREGAS.md).
> El detalle técnico que le dio origen está en el anexo del ciclo de vida que Sistemas escribió
> (`planes/SE/FASE_SE_ANEXO_CICLO_DE_VIDA.md` del repo del Tablero; original en commits locales, sin empujar).
> Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO:  Que cada activo de la empresa —cómputo, mobiliario y lo demás— tenga UNA ficha con su
           etiqueta (código + QR), y que en todo momento se sepa dónde está y por qué: con quién,
           instalado dónde, guardado en qué resguardo, en reparación con qué solicitud, o dado de
           baja con qué dictamen.
MÉTRICA:   Activos con etiqueta y ubicación conocida en la suite / activos presentes.
           HOY: numerador 0 (medido el 2026-12-07: los esquemas `it_assets`/`assets` no existen en prod).
           ⛔⛔ EL DENOMINADOR NO EXISTE EN NINGUNA FUENTE. Nadie sabe cuántos activos hay.
           META: no se fija hasta tener el denominador.
CAPA TOPE: C3
ÁREA:      Finanzas (Presupuestos y Control de Activos) + Plataforma (Sistemas)
DUEÑO:     ⬜ SIN ASIGNAR
ESTADO:    ⬜ NO SE ABRE — sin métrica medida hoy (método: la fase queda ⬜ y su primer item es medirla)
```

**Cómo se midió lo de este documento.** Consulta de **sólo lectura** a `pg-prod` el **2026-12-07**,
`system_identifier` **7688376744939610156** (prod VIVA), dentro de `BEGIN READ ONLY`. Lo que no se midió
se dice **NO MEDIDO**.

---

## 1. Por qué esta fase NO se abre todavía

No es un juicio sobre la idea: es que **le falta el número de hoy**, y el método dice que una fase así
queda ⬜ y su primer item es medirlo.

**Las tres fuentes que dicen algo de los activos, y por qué ninguna cuenta** (re-medido el 2026-12-07):

| Fuente | Qué tiene | Por qué no es el denominador |
|---|---|---|
| **La suite** | Los esquemas `it_assets`, `assets` y `sistemas` **no existen** en prod; la migración tiene **0 filas** en el ledger | No hay nada que contar |
| **`kepler_ods.kdt1`** (catálogo de activos fijos del ERP) | **993 renglones = 181 claves** replicadas por sucursal | Dice qué **tipo** de bien hay en una sucursal («MONITOR LG», «MOUSE KIT»), **no la unidad**: sin serie, sin persona. ⚠️ Sus columnas `cN` **no están documentadas**: antes de apoyar una regla en ellas hay que contrastarlas con Contabilidad (regla 10) |
| **La hoja externa de Sistemas** | 30 renglones parciales: 17 en grupos de **serie repetida**, el número de inventario 1 **dos veces**, 12 sin número y 9 sin sucursal | Sus llaves chocan consigo mismas. Y copiarla sería un **importer** (regla 1) |

⭐ **El denominador sólo puede salir de ir a contar con una etiqueta en la mano.** Ése es `[RGA.1]`, y es
trabajo de operación, no de código.

---

## 2. ⛔ El hallazgo que hay que resolver antes de construir nada

El plan de Sistemas hace nacer **todo activo** de una solicitud en la Mesa de Presupuestos de Ernesto,
que Ernesto dictamina y que después manda como **orden de servicio** a TI (preparar) o a Mantenimiento
(instalar). Medido hoy en prod, sobre **185 solicitudes** en las diez colas de la Mesa:

| Paso del proceso propuesto | Uso real, hoy |
|---|---|
| Levantar la solicitud en «Presupuestos y Requerimientos» | **6 solicitudes** (4 de gastos operativos, **2 de compra de activos**), la última el 5-dic |
| Las dos de compra de activos | `SRV-2026-00142` «IMPRESORA NUEVA» (27-nov, en proceso) · `SRV-2026-00167` «Teléfono celular» (2-dic, asignado) |
| Comprar con el renglón de activo de «Pedir un gasto» | **4 renglones de activo** capturados, el último el 5-dic ⭐ *el 27-nov eran 0: el carril arrancó esta semana* |
| **La orden de servicio a TI o Mantenimiento** | ⛔ **CERO, en toda la Mesa, desde que existe.** Ni una sola |

⭐ **Y un cero no se interpreta: se investiga.** «Cero filas por un defecto es indistinguible de cero
filas por desuso» (criterios §3). El paso 5 del proceso propuesto —el que reparte el trabajo a TI y a
Mantenimiento— **nunca se ejerció**, así que no se sabe si nadie lo necesita o si está roto. Construir
`[RGA.21]` encima de él sin averiguarlo es apoyarse en algo que no se ha probado una vez.

**`[RGA.0]` es eso:** ejercer la orden de servicio una vez, de punta a punta, con una solicitud real.

---

## 3. Qué NO incluye

- ⛔ **El acta de entrega** y todo lo que ya está construido alrededor de ella: eso es
  [`FASE_SE`](FASE_SE_SISTEMAS_ENTREGAS.md). Acá el acta es **un evento** en la vida de un activo.
- **Escribir en Kepler**: el alta en `kdt1` es de PGP §20 y espera **DS49**.
- **Depreciación y pólizas**: son de Contabilidad.
- **Vehículos**: aunque son activo, siguen en FC.1, que ya tiene su acta.
- **Celulares como línea telefónica** (plan, número): sólo el aparato.
- **Importar la hoja externa**: sería un importer (regla 1) y trae series repetidas.

---

## 4. Las capas

### C0 · Dato — *lo único que se planea en detalle hoy*

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| **RGA.0** | ⭐ Ejercer **una** orden de servicio de la Mesa, de punta a punta, con una solicitud real | ⬜ | Hoy hay **0 en toda la Mesa**. Descartar el defecto antes de decir que nadie la usa |
| **RGA.1** | ⭐ **Contar los activos presentes** con etiqueta en la mano: el denominador de la métrica | ⬜ | Es el único árbitro posible (§1). Sale de tocar cada bien, no de una consulta |
| RGA.2 | Los 22 departamentos de `identity.departments` ganan su **código de 3 letras** para la etiqueta | ⬜ | Medido hoy: **22 departamentos, 0 con código de 3 letras**. ⚠️ Los centros de costo de Kepler (`kdc3`) **no sirven**: el mismo departamento lleva número distinto por sucursal |
| RGA.3 | Vista `derive-no-copy` sobre `kepler_ods.kdt1` para validar la clave del activo contable | ⬜ | ⛔ Antes: contrastar `c1`/`c2`/`c15` con **Contabilidad** (regla 10). Depende de **DS49** |

⛔ **Las capas C1, C2 y C3 no se planean en detalle hasta que C0 tenga árbitro** (método). Lo que sigue
es el **alcance**, no el plan: sirve para dimensionar y para no perder lo que Sistemas ya decidió.

### C1–C3 · El alcance, en una pantalla

- **Ciclo de vida:** disponible (en resguardo) → asignado (con acta) o instalado (sucursal y
  departamento) → al recuperarlo, según llega: bueno → resguardo y preparación · dañado → reparación con
  su solicitud de TI · faltante → baja. Dañado sin arreglo → baja con dictamen.
- **Etiqueta:** código `01-SIS-0012` (sucursal + 3 letras del departamento + consecutivo) y un QR que
  abre la ficha interna. Sale por el rollo de la TE200 con **las piezas que la suite ya tiene** (las
  mismas de las etiquetas de caja y de ubicación), o en hoja carta con varios registros y PDF.
  ⚠️ **El material NO ESTÁ MEDIDO:** el papel térmico se borra con el calor y el roce, y un bien que vive
  años pide poliéster con cinta.
- **Resguardo:** un catálogo de lugares que nace con un solo renglón, el área de Sistemas TI, para que
  una bodega nueva sea configuración y no una migración.
- **La historia** se arma con lo que ya existe (las actas y la bitácora del módulo): **no hace falta una
  tabla nueva de movimientos**.

---

## 5. El modelo de datos, y por qué su decisión es de HOY

⛔⛔ **Ésta es la única parte de RGA que no puede esperar.** RGA y SE **comparten la misma tabla**
(`devices`), y su migración **todavía no está aplicada en ningún ambiente compartido** (medido hoy:
0 filas en el ledger). Mientras siga así, el modelo se corrige **editando el mismo archivo**. En cuanto
SE aterrice sin él, RGA tendrá que **alterar tablas con datos adentro**.

| Cambio | Por qué |
|---|---|
| `asset_types` (catálogo) en vez de una lista fija: la lista de tipos es abierta (D9) | Crecerla pasa a ser configuración |
| `status`: sumar `instalado` y `en_reparacion` a los tres de hoy | El ciclo de vida (§4) |
| `asset_tag` único por tenant, con su consecutivo por sucursal y departamento | La identidad de la unidad |
| `department_code`, junto al `warehouse_code` que ya existe | Filtrar por sucursal y departamento (D10) |
| `storage_places` + `storage_place_id`, obligatorio si está disponible | Dónde quedó (D13) |
| «preparado para reasignar» (quién y cuándo) | D15 |
| Motivo y fecha de baja (`danado`, `extraviado`, `robado`, `obsoleto`) | Baja con dictamen |
| `kepler_asset_code` opcional + el origen (solicitud o inventario inicial) y la liga a la compra | §4 y D24 |
| Renombrar el esquema `it_assets` → `assets` | Con D9 el nombre ya no describe lo que guarda (archiveros, escritorios) |

⚠️ **Regla 14:** `status` y el lugar de resguardo cambian **quién inserta y quién actualiza** `devices`.
Antes de cerrar este item se recorren **todos** los caminos que escriben ahí, y cada uno queda con prueba.

---

## 6. Decisiones

### 6a. Las que esperan a Edgar

| # | Decisión | Opciones | Recomendación | Firma |
|---|---|---|---|---|
| **D8** | ¿Se acepta que el alcance crezca de «actas» a «registro de activos»? | (a) sí, completa · (b) **sí, pero el modelo entra ya a la migración y las pantallas van después, con dueño y fecha** · (c) no | **(b)**, y ⛔ **es de hoy**: va junto con D1 de SE (§5). Un día ahora contra un arreglo caro después | Edgar |
| **D19** | ¿Un solo registro de activos para la empresa, el mismo que PGP §20 propuso para el alta de Control de Activos? | (a) **uno solo** · (b) dos ligados | **(a)**: dos listas del mismo bien son lo que prohíbe la regla 2, y el esquema se renombra gratis sólo mientras la migración no esté aplicada | **Edgar con Francisco** (dueño de las DS de PGP) |
| **D20** | ¿Quién da de alta, etiqueta y mueve cada clase de bien? | (a) **Sistemas el cómputo y comunicaciones; Presupuestos y Control de Activos lo demás** · (b) Sistemas todo · (c) Control de Activos todo | **(a)**, con una llave por clase: es lo que DS56 ya decidió y lo que cada quien sabe hacer | Edgar |
| **D18** | Un equipo dañado sin reparación que hay que reponer, ¿pasa a Presupuestos como requerimiento ligado? | (a) sí · (b) no | Es **la misma petición** que hizo la coordinación de Presupuestos y lo que Edgar revirtió en `[MSP.5]` el 2026-11-25, sin motivo escrito. **Decidirlas juntas** | Edgar |
| **D16** | ¿Cómo entra lo que ya existe? | (a) **inventario físico con etiqueta, desde cero** · (b) importar la hoja | **(a)**: (b) es un importer (regla 1) y la hoja trae series repetidas; etiquetar obliga a tocar cada bien de todos modos | Edgar |
| **D24** | ¿El renglón de activo de «Pedir un gasto» guarda el folio de la solicitud que lo originó? | (a) sí, una columna opcional en la tabla que ya existe · (b) no | **(a)**. Sistemas ya dijo que sí; toca PGP | **Edgar con Francisco** |

⏸️ **D17** (de dónde sale la clave del activo contable) **no se puede contestar todavía**: depende de
**DS49**, que sigue abierta. No se sube al embudo hasta que DS49 se firme.

### 6b. Las que Sistemas ya firmó el 2026-11-27 (no se vuelven a preguntar)

| # | Qué quedó |
|---|---|
| **D9** ✅ | Se registra **todo tipo de activo**, incluyendo archiveros y escritorios |
| **D10 / D21** ✅ | Código `01-SIS-0012` (sucursal + 3 letras del departamento + consecutivo); al cambiar de sucursal o departamento **se reetiqueta** y el código viejo queda en la historia |
| **D11** ✅ | El QR lleva a la **ficha interna**, con sesión |
| **D12** ✅ | Rollo de la TE200; si no hay en el momento, hoja carta con varios registros y PDF |
| **D13** ✅ | El resguardo es **el área de Sistemas TI** |
| **D14** ✅ | Llevan acta: laptop, tablet, celular, escáner e impresora de tickets. Lo demás va instalado |
| **D15** ✅ | El equipo se **prepara** antes de asignar y de reasignar, también la primera vez |
| **D22** ✅ | Todo activo nuevo **nace de una solicitud** en la Mesa de Presupuestos; la única alta sin solicitud es el inventario inicial |
| **D23** ✅ | Por ahora piden sólo encargado de sucursal, su auxiliar y jefe de zona |

---

## 7. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| La fase **no puede abrirse** | — | No hay métrica de hoy: el denominador no existe | `[RGA.1]`, contar con etiqueta en la mano |
| El proceso arranca en un paso **nunca ejercido** | **sin dueño** | 0 órdenes de servicio en toda la Mesa | `[RGA.0]`: ejercer una, de punta a punta |
| La fase **no tiene dueño** | **Edgar** | Cruza Sistemas, Control de Activos y la Mesa de Ernesto | D20 nombra a quién por clase de bien; falta la persona y la fecha |
| El modelo se encarece en cuanto SE aterrice | **Edgar** | Comparten tabla y la migración aún no se aplica | D8, hoy, junto con D1 de SE |
| `kdt1` sin documentar | Contabilidad | Las columnas `cN` se leyeron, no se documentaron | Contrastarlas antes de apoyar cualquier regla (regla 10) |
| El material de la etiqueta | Sistemas | NO MEDIDO: térmico se borra; un activo vive años | Medir la impresora y el rollo al implementar |
| La app externa sigue publicada | Sistemas | Dejar de usarla no la despublica: su hoja y sus fotos siguen compartidas «con cualquiera con el enlace» | Darla de baja y restringir los enlaces. Es una sola vez |

---

## 8. Definición de Terminado

- [ ] 1. Métrica **remedida** con el denominador **contado**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + fila del roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, con el permiso **repartido** por clase de bien (regla 20), o escrito qué falta

---

## 9. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-11-27 | Sistemas pide reestructurar el plan de actas hacia el registro de activos y contesta D9–D15 y D21–D23. Se encuentra que PGP §20 ya puso el alta de activos en Control de Activos (DS56 ✅, DS49 pendiente) | 0Sistemas |
| 2026-12-05 | El anexo se copia al Tablero para la revisión de Edgar | 0Sistemas |
| **2026-12-07** | **Auditoría del PM.** Re-medido en prod: las cifras del anexo aguantan; **dos se movieron a su favor** (el carril de compra de activos arrancó: 2 solicitudes y 4 renglones, el último el 5-dic). **Hallazgo nuevo:** la orden de servicio en la que el proceso se apoya tiene **0 usos en toda la Mesa**. Edgar ordena partir el alcance en dos planes: éste y [`FASE_SE`](FASE_SE_SISTEMAS_ENTREGAS.md). La fase queda **⬜ no abierta** por falta de denominador | Claude (PM) |
