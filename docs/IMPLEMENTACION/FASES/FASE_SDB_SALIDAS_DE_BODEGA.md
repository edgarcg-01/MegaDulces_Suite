# Fase SDB — Salidas de bodega

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: el almacenista registra todo lo que sale de la bodega, con su caducidad, y la sucursal sabe qué salió cada día
MÉTRICA:  salidas de bodega registradas por sucursal y día — HOY (2026-12-20): ninguna; no existe el registro, y
          cuánto sale de la bodega en un día es NO MEDIDO (Kepler no separa bodega de piso) → META: las 9 sucursales
          registran cada salida desde el 2027-01-08
CAPA TOPE: C4
ÁREA:      Comercial (Almacén)
DUEÑO:     pendiente de asignar en el Tablero PM
ESTADO:    🔨
```

**Es un submódulo propio de Almacén**, no una parte del inventario (Edgar, 2026-12-20: *«no debe ser únicamente del
inventario, debe ser un sub-módulo, y nosotros considerarlo»*). Se registra todo el año, haya inventario o no. El
inventario y las caducidades son **lectores** del registro, no sus dueños: lo consideran en sus propias rebanadas (§3).

Nace de la propuesta M8 del [anexo de preconteo](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md#m8--registrar-lo-que-sale-de-la-bodega-en-vez-de-prohibirlo-propuesta-de-edgar-2026-12-20):
en vez de prohibir que algo salga de una bodega precapturada, se registra cada salida.

---

## 0. Ficha

| | |
|---|---|
| **Acto** | El almacenista registra lo que saca de la bodega: producto, cantidad con su unidad y su equivalente en piezas, caducidad, sucursal, quién y cuándo |
| **Quién** | Registra: el almacenista y el encargado de bodega, en su teléfono. Consulta la lista del día: el encargado de tienda y el supervisor (control) |
| **Cuándo** | Siempre, cada vez que algo sale de la bodega. No depende de ningún evento |
| **Tamaño (§A.5)** | Dos papeles: sí · escribe cantidades: sí · cambia un dato que otra pieza lee: no, en la rebanada 1 · submódulo nuevo: **sí** · evento con gente a la vez: no → **grande** |
| **Datos** | Producto y presentaciones del catálogo de Kepler por el ODS (el factor de la caja con su testigo de costo, ley 2); la sucursal; la caducidad que se captura. No copia nada, no escribe en Kepler y no mueve los lotes de caducidad (`commercial.stock_lots`) |
| **Heredado (ley 9)** | La búsqueda del producto de la recepción (`ReceivingBoxesService`, que el módulo de recepción publica); la captura de cantidad con unidad del conteo (`app-cantidad-contada`, sin cambios); la máscara de caducidad del andén. No se escribe otra |
| **Decisiones** | Firmadas por Edgar el 2026-12-20 como se recomendaron: D1 una caja sin fecha se registra «sin fecha» y queda declarada · D2 un error se cancela con motivo; nunca se edita ni se borra (ley 3) · D3 dos llaves, registrar y ver, repartidas por migración (ley 8) · D4 vive en el menú de Almacén como área propia |
| **Rebanadas** | 1 · el registro y la lista del día (§3). 2 · el inventario lo considera. 3 · las caducidades lo consideran |
| **Pruebas** | Contra base real con el rol de la app: registrar, repetir sin duplicar, cancelar, sin permiso rechaza, otro tenant no ve, la app no edita ni borra, una caja de 24 = 24 piezas. Simulacro: un almacenista registra y cancela una salida de prueba en su sucursal |
| **Firma de Edgar** | 2026-12-20: «construyamos ya» |

## 1. Qué problema resuelve

Lo que sale de la bodega hacia el piso no queda escrito en ningún lado: Kepler tiene bodega y piso en el mismo almacén.
Sin ese registro no se sabe qué se surtió, qué caducidad pasó al piso, ni se puede precapturar la bodega antes de un
inventario sin prohibir que se surta el piso.

## 2. Qué NO incluye

- Mover existencia, ni en Kepler ni en la Suite. Es control.
- Mover los lotes de caducidad de bodega a piso (rebanada 3).
- Restar las salidas en el inventario (rebanada 2).

## 3. Las rebanadas

### `[SDB.1]` Rebanada 1 — el registro (construida el 2026-12-20) 🧪

| Capa | Qué quedó | Cómo se probó |
|---|---|---|
| C0 | `commercial.bodega_exits` (migración `20261220143438`): cantidad, unidad, factor y piezas calculados por el servidor; caducidad o «sin fecha» declarado (CHECK); llave única por tenant; estado registrada o cancelada con quién, cuándo y por qué; RLS forzada; la app sólo inserta y cancela (la migración revisa sus propios privilegios) | `salidas-de-bodega.it.spec.ts`, 11 casos contra Postgres local como `app_runtime`, en una transacción revertida |
| C1–C2 | Módulo propio `CommercialBodegaExitsModule` (`libs/commercial/src/lib/commercial-bodega-exits/`), que publica su servicio para los lectores. `GET commercial/bodega-exits/branches · /products · ?sucursal=&dia=` y `POST commercial/bodega-exits · /:id/cancel`. Las unidades salen de la escalera de Kepler con el árbitro del conteo y la recepción; una unidad sin factor confirmado guarda las piezas en blanco, nunca inventadas | Los 11 casos (caja de 24 = 48 piezas en 2 cajas, misma llave no duplica, sin fecha, unidad sin testigo, unidad que no existe, sin alcance no escribe, cancelar dos veces, otro tenant no ve, la app no edita ni borra); negativa: piezas a factor 1 pone 3 en rojo. `sdb1-salidas-de-bodega.metadata.spec.ts`: el submódulo arranca con su controlador, su servicio y sus llaves, fuera de la recepción; negativa: sin la exportación de la recepción, rojo |
| Llaves | `ALMACEN_SALIDAS_BODEGA_REGISTRAR` (almacenista, encargado de bodega) y `_VER` (encargado de tienda, supervisor), repartidas por la migración `20261220143439`, que se detiene si nadie alcanza la llave | Se mide al aplicarla en prod |
| C3 | Área «Salidas de bodega» en el menú de Almacén. `/almacen/salidas-bodega` (piso): escanear → producto con nombre completo y SKU → cantidad → caducidad o «Sin fecha» → «Registrar salida» → de vuelta al escaneo con el teclado cerrado; lo último registrado queda a la vista con «Cancelar salida». `/almacen/salidas-bodega/dia` (lista): cifras del día, lo más reciente arriba, canceladas con su motivo | `check:pantalla` 13/13 en las dos; `ngc` de las dos sin errores (control con un método inexistente: rojo). ⚠️ **Sin validación visual**: el front local no compila por cambios sin commitear de otra sesión; se mira sobre el paquete de prod al desplegar |
| C4 | Un almacenista lo usa en su sucursal | Pendiente |

### `[SDB.2]` Rebanada 2 — el inventario lo considera ⬜

La bodega al corte = precaptura − salidas registradas + lo recibido después. Lo diseña y lo decide el inventario
([anexo de preconteo, M7 y M8](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md)); este módulo sólo publica el dato.
Después del 29 de diciembre.

### `[SDB.3]` Rebanada 3 — las caducidades lo consideran ⬜

Qué caducidad pasó al piso y qué queda en bodega cerca de vencer. Pide decidir si la salida mueve el lote de
`commercial.stock_lots` o sólo se cruza con él.

## 4. Riesgos

- **Una salida que nadie registra no se ve.** En el inventario, el sello sigue como testigo: roto sin salida registrada
  es la alarma.
- **Cuánto se registra al día: NO MEDIDO** hasta que se use. Se mide en la primera semana.

## 5. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-20 | Ficha y rebanada 1 construida, primero como `[ICR.SB.1]` dentro del anexo de preconteo; el mismo día, a pedido de Edgar, pasa a submódulo propio de Almacén con su fase, su código `[SDB]` y su módulo en el servidor. Sin empujar | Claude, pedido por Edgar |
