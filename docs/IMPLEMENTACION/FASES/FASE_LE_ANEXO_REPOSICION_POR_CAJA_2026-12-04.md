# LE · Anexo — la reposición dice a QUÉ CAJA se le repone, y entran las 9

> **Pedido de Edgar, 2026-12-04:** *«ahora me parece buena idea porque para reposiciones agreguen
> la caja de cada sucursal para saber que esos gastos se van a reponer, y lo de caja general de
> oficinas (aunque la reposición también sale de caja general)»*.
>
> **Firmado el mismo día, las tres decisiones de alcance:** va como **anexo de LE** (no fase nueva) ·
> la reposición se mira **por caja de cada sucursal** · entran **las 9**.

```
OBJETIVO: que cada peso que sale de una caja en efectivo se pueda ver con el nombre de la caja
          que lo puso, y que esa caja sepa cuánto le falta por recuperar.
MÉTRICA:  pesos de salida de efectivo que caen en una reposición con CAJA identificada
          HOY: 0 % — $0 de $16,049,631.54 (con impuestos, 1,612 salidas, 1-oct a 4-dic 2026,
               65 días, medido el 2026-12-04 contra pg-prod, system_identifier
               7688376744939610156).
               ⚠️ No es que no haya reposición: hay $1,553,248.80 en 39 hojas pagadas (9.7 %
               del dinero). Es que la hoja es de ZONA y 10 de esas 39 mezclan dos sucursales,
               así que NINGUNA dice cuánto le toca a cada caja.
          META: la fija Edgar junto con D0 (ver §4)
CAPA TOPE: C3
ÁREA:      Finanzas
DUEÑO:     ⛔ sin asignar — lo decide el PM (§4, D0)
```

---

## 1. Qué se midió, y con qué control

Todo lo de abajo salió de consultas de **sólo lectura** contra `pg-prod` el **2026-12-04**, usando
**el mismo predicado que ya corre en producción** (`consultasReposicion.docs()` de
`libs/finance/src/lib/caja/caja-reposicion.query.ts`): salidas de la clave de banco `0011`
—CAJA GENERAL—, con `signo < 0`, `es_traspaso = false` e `importe > 0`. Medir un predicado
parecido no prueba el que corre.

**Universo:** todas las salidas de efectivo del **1-oct-2026 al 4-dic-2026** (65 días). Incluye
pagos a proveedor de contado y gastos: es exactamente lo que una hoja de reposición puede contener.
**Todos los montos llevan impuestos.**

### 1.1 Qué pone cada caja, y cuánto de eso llega a una hoja

| Caja | Salidas | Monto (con imp.) | En una hoja | Monto en hoja | Cobertura |
|---|---:|---:|---:|---:|---:|
| **00 · Caja General, oficinas** | 495 | **$8,791,585.04** | 0 | $0.00 | **0 %** |
| 01 | 170 | $1,953,813.46 | 0 | $0.00 | 0 % |
| 02 | 62 | $238,018.57 | 0 | $0.00 | 0 % |
| 03 | 82 | $537,437.97 | 0 | $0.00 | 0 % |
| 04 | 48 | $58,643.54 | 0 | $0.00 | 0 % |
| 05 | 21 | $179,805.51 | 0 | $0.00 | 0 % |
| 06 · Canindo | 220 | $796,092.20 | 59 | $200,286.84 | 25.2 % |
| 07 · Morelia Madero | 155 | $523,825.52 | 52 | $222,399.62 | 42.5 % |
| 08 · Morelia Abastos | 359 | $2,970,409.73 | 135 | $1,130,562.34 | 38.1 % |
| **Total** | **1,612** | **$16,049,631.54** | **246** | **$1,553,248.80** | **9.7 %** |

**El control:** los $1,553,248.80 se midieron por **dos caminos independientes** —sumando por pago
(cruce de cada salida contra los renglones vigentes de hoja) y sumando por hoja (lateral sobre
`finance.expense_sheet_lines`)— y **coinciden al centavo**. Las 9 sucursales aparecen y **ninguna
salida quedó sin caja**: el `GROUP BY` devolvió exactamente 9 grupos, sin nulos. O sea que el dato
para adjudicar cada peso a su caja **ya existe y está completo**; lo que falta es usarlo.

### 1.2 Los tres huecos, en orden de dinero

**a) La caja de oficinas está excluida por una constante, y es más de la mitad del dinero.**
`caja-reposicion.engine.ts:50` dice `SUCURSALES_SIN_REPOSICION = [SUCURSAL_CAJA_GENERAL]`, o sea
la `00`. Cada documento de esa caja se descarta en `aDoc()` antes de llegar a ninguna vista. Son
**$8,791,585.04 — el 54.8 % de todo el efectivo que sale**, invisible para este módulo por diseño.

⭐ Y la exclusión **tenía una razón buena**: a la `00` no se le *repone*, porque la `00` es de donde
sale el dinero. Edgar lo dijo en el mismo pedido. Pero «no se le repone» no es lo mismo que «no se
ve»: hoy el módulo trata esas dos cosas como una sola, y por eso el 54.8 % del dinero no tiene
pantalla. El arreglo está en §3, C1.

**b) Cinco sucursales no tienen hoja ninguna.** `01` a `05` suman **383 salidas, $2,967,719.05**, y
**cero** renglones de hoja en 65 días. El motor sí les arma instancias por sucursal × día, pero
nadie cierra una hoja: `ZONAS_HOJA_GASTOS` (en `libs/contracts/src/finance/hoja-gastos.contract.ts`)
sólo declara **dos** zonas, `morelia` (`08`, `07`) y `canindo` (`06`).

**c) Donde sí hay hoja, la hoja no dice de qué caja es cada peso.** Las **39** hojas están todas en
estado `pagada`, y **10 de ellas (25.6 %) mezclan dos sucursales**. Como la hoja se paga con **un
solo retiro**, al mirarla no se puede contestar la pregunta de Edgar —*«¿esos gastos de qué caja
son y a quién se le van a reponer?»*— sin abrir renglón por renglón.

### 1.3 Lo que NO se midió, y se declara

- **Cuánto de los $8.79 M de la `00` es gasto propio de oficinas y cuánto es pagado por cuenta de
  otra sucursal.** La consulta que lo separa **ya existe** (`consultasReposicion.cargoOficinas()`,
  que lee el centro `kdm1.c12` con patrón `C-…` y su nombre del catálogo `kdxv`), pero **no se corrió
  hoy**. Es la primera tarea de C0 (§3) y el número manda sobre cómo se presenta la `00`.
- **Si algún renglón de hoja se adjudicó a una caja distinta de la del documento.** El desglose que
  propone este anexo se deriva de `origen_ref` (`sucursal|doc_tipo|folio|clave_banco`), que viene del
  propio documento de Kepler. Si alguna vez se capturó un renglón «prestado» a otra caja, este
  método lo mostraría en la caja del documento. **No se midió si eso pasa.** El control de C1 lo caza.
- **Nada de esto dice si el gasto estaba autorizado.** Eso es el anexo hermano del mismo día
  (`FASE_LE_ANEXO_GASTO_EN_EFECTIVO_2026-12-04.md`), y los dos se tocan: el gasto que no está en el
  libro tampoco puede adjudicarse a una caja.

---

## 2. Lo que YA existe y no se reconstruye

⛔ Antes de escribir una línea: casi todo el dato necesario está puesto. Lo que falta es un **eje**,
no una tubería.

| Pieza | Dónde vive | Qué aporta |
|---|---|---|
| Adjudicación de cada salida a su caja | `analytics.bank_movement_legs.sucursal` | el dato, completo: 1,612 de 1,612 |
| Instancias por sucursal × día | `caja-reposicion.engine.ts` | ya existen para `01`–`08` |
| Hojas de zona, renglones y depósito | `hoja-gastos.service.ts`, `expense_sheets`, `expense_sheet_lines` | el ciclo completo, probado |
| La caja de cada renglón de hoja | `expense_sheet_lines.origen_ref`, campo 1 | **derivable hoy, sin migración** |
| Oficinas pagando por otra sucursal | `consultasReposicion.cargoOficinas()` | el centro `C-…` de `kdm1.c12` ya lo separa |
| Nombre de cada caja | `warehouseName()`, `WAREHOUSE_DISPLAY_ORDER` | nombres, no códigos |

⭐ **Consecuencia que ahorra trabajo: este anexo no necesita ninguna tabla nueva ni ninguna
migración.** El desglose por caja es una derivación de datos que ya están escritos.

---

## 3. El plan por capas

### C0 · Dato — 🟡 casi listo

1. **Correr `cargoOficinas()` sobre los 65 días** y publicar la partición de los $8,791,585.04 en
   (a) gasto propio de oficinas y (b) pagado por cuenta de otra sucursal, con su centro y su nombre.
   Esa cifra decide D1.
2. **Control negativo obligatorio:** una salida de la `00` cuyo centro **no** empieza con `C-` no
   debe caer en (b). Romperlo a propósito una vez y ver el rojo.
3. **Declarar la cobertura del centro:** cuántas de las 495 salidas de la `00` traen `c12` legible y
   cuántas no. Las que no, se dicen `sin centro`, **nunca se reparten**.

### C1 · Dominio — ⬜ no existe

**La decisión de diseño que gobierna todo:** la caja de oficinas y las ocho cajas de sucursal
contestan **preguntas distintas**, y meterlas en la misma columna sería conflación.

- Para `01`–`08`: *«¿cuánto hay que devolverle a esta caja?»* → un **pendiente**.
- Para `00`: *«¿cuánto salió de aquí, y a qué caja se fue?»* → un **consumo**, nunca un pendiente.

Entonces:

1. Un eje nuevo `porCaja()` que recorre los documentos ya clasificados y devuelve **las 9 cajas
   siempre**, cada una con `{ sucursal, nombre, salidas, monto, en_hoja, pendiente, modo }`, donde
   `modo` es `'se_repone'` (01–08) o `'consume'` (00).
2. **Las 9 siempre, aunque una venga en cero**, con `medido: true`. ⛔ Un cero por ausencia de
   movimiento y un cero por no haber mirado **no se pueden dibujar igual** (regla 11).
3. `SUCURSALES_SIN_REPOSICION` **no se vacía**: sigue diciendo a quién no se le repone. Lo que
   cambia es que dejar de reponer ya no implica dejar de ver.
4. `desgloseDeHoja(hoja)` → subtotales por caja de los renglones vigentes.
5. **Pruebas negativas, las dos:**
   - una hoja con dos sucursales que devuelva **un solo** subtotal es **rojo**;
   - la suma de los subtotales por caja que **no** dé el total de la hoja al centavo es **rojo**.
   Con los datos de hoy eso se ejercita de verdad: **10 hojas reales** mezclan dos cajas.

### C2 · API — ⬜ no existe

1. `GET /finance/caja/reposicion` suma `por_caja: [...9...]` a lo que ya devuelve. Sin endpoint
   nuevo: el eje viaja con la respuesta que la pantalla ya pide.
2. Cada hoja de `hojas` y de `hojasControl` suma `desglose_por_caja: [{ sucursal, nombre, renglones,
   monto }]`.
3. **Sin permiso nuevo.** La clave de Caja General que ya rige el módulo alcanza; inventar una
   segunda tropieza con la regla 20 (un módulo no está entregado hasta que su permiso está repartido
   en prod).
4. Prueba contra base real con el payload de la pantalla, no un *mock*: es la única forma de que el
   desglose se mida contra las 39 hojas que existen.

### C3 · UI — ⬜ no existe

Pantalla: `/finanzas/caja-general`, pestaña **Reposición**
(`apps/view/src/app/modules/finanzas/pages/caja-general/caja-reposicion.component.ts`, 1,824 líneas).
Se **agrega un eje**, no se rediseña la pantalla.

**Las cinco preguntas, contestadas por escrito antes de maquetar** (skill `diseno` §0b):

1. **¿Qué ve al entrar, y en qué orden?** Primero **las 9 cajas con su pendiente**, de mayor a menor.
   Hoy la pantalla abre en el trabajo (hojas e instancias); el estado —*quién está esperando su
   dinero*— no aparece en ningún lado.
2. **¿Qué NO ve?** Las cajas en cero no desaparecen: se muestran atenuadas y agrupadas al final, con
   su `0` explícito. Un cero medido es información; esconderlo lo vuelve indistinguible de un hueco.
3. **¿Qué accesibilidad necesita?** Cada caja abre a sus salidas (nivel 1, en la fila). Cada salida
   lleva a su documento de Kepler y a su renglón del libro, con el folio visible y buscable.
   Por **nombre** de sucursal, no por código.
4. **¿Está ligada a otro proceso?** Sí, a tres: la hoja de gastos (de dónde sale el retiro), el libro
   de Caja General (dónde quedó escrito el egreso) y el gasto autorizado `XA1001` (el anexo hermano).
   El folio de los tres se ve en la fila.
5. **¿Le toca a esta pantalla?** Sí. Es el único lugar donde ya conviven el pago, el retiro y la hoja.

**Jerarquía declarada** (Q.5): **primario** = el pendiente por caja · **secundario** = la hoja y su
depósito · **terciario** = el folio de cada documento. Los montos en `tabular-nums`.

**La caja de oficinas se pinta aparte**, con su propio rótulo —*lo que salió de aquí*, no *lo que se
le debe*— y partida en gasto propio contra pagado por cuenta de otra sucursal. ⛔ Ponerle un
«pendiente de reposición» a la `00` sería un rótulo que miente, y eso es lo que la ley 0 del
estándar prohíbe.

---

## 4. Lo que necesita firma del PM

> Las tres de alcance ya están firmadas (anexo de LE · por caja · las 9). Lo que sigue son las que
> mueven dinero o personas. Cada una lleva recomendación: decidir debería ser decir «sí» o corregir.

| # | Decisión | Recomendación | Por qué |
|---|---|---|---|
| **D0** | **Dueño y fecha de cierre** | ⛔ sin esto el anexo no arranca | Una fase 🔨 sin dueño ni fecha cae a ⏸️ sola (`caducidad.js`). Y el tablero ya mide 12 fases abiertas y cero cerradas en 90 días: abrir sin dueño es engordarlo |
| **D1** | La `00` se presenta como caja que **consume** (lo que salió de aquí) y no como caja que se repone | **Sí, consume** | Es lo que Edgar ya dijo: *«la reposición también sale de caja general»*. Ponerle un pendiente sería inventar una deuda de la caja consigo misma |
| **D2** | La hoja de zona **sigue siendo la unidad de pago** (un retiro paga a dos sucursales) y la caja es **desglose**, no una hoja por caja | **Sí, sigue** | Partirla cambia la operación de Morelia, que hoy funciona: 10 hojas reales se pagan así. El desglose da la visibilidad sin tocar el proceso. Si después se quiere partir, el desglose es justo el dato que lo permitiría decidir con números |
| **D3** | Las cinco sucursales sin hoja (`01`–`05`, **$2,967,719.05** en 65 días) ¿arrancan hoja, o se quedan con instancia por sucursal × día? | **Primero el eje, después la hoja** | El eje por caja las hace visibles sin pedirle nada a nadie. Abrir cinco hojas nuevas es proceso con personas: se decide viendo sus cifras, no antes |

**Lo que NO se le pide a Edgar y se hace:** los renglones del tracker. Se agregan **cuando D0 tenga
dueño** —antes serían items sin dueño, que es exactamente lo que el método pide dejar de producir.

---

## 5. Lo que este anexo NO resuelve, dicho de frente

- **No impide un pago duplicado.** La medición del mismo día encontró **107 gastos pagados con dos
  documentos `X-D-26` distintos, $219,679.79 con impuestos**, y ningún candado de hoy los ve: cada
  uno cuida *su* tabla. El eje por caja los hace **más fáciles de encontrar**, no imposibles de
  cometer. El candado de punta a punta es trabajo aparte, y el primer lugar donde ese cruce existe
  es la vista `analytics.v_pago_salda_gasto` que entró a prod el 2026-12-04 (`[CG.146]`).
  ⚠️ Esos $219,679.79 son **el universo a revisar, no una pérdida confirmada**: falta comprobar que
  los dos documentos sean salidas vivas y no una cancelada que Kepler dejó en pie.
- **No cierra el hueco del gasto autorizado.** Lo que no entra al libro no se puede adjudicar a una
  caja. Ese es el anexo hermano del mismo día.
- **No dice si una caja está cuadrada.** Dice cuánto salió y cuánto se repuso. El arqueo físico es
  otro frente de LE.

---

## 6. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-04 | Edgar pide ver la caja de cada sucursal en Reposición y lo de Caja General de oficinas. Firma las tres de alcance: anexo de LE · por caja · las 9. Se mide el universo contra prod (1,612 salidas, $16,049,631.54, 65 días) y se escribe este plan. Pendiente: D0 |
