# LE · Anexo — La Ventanilla deja de existir: todo es `/finanzas/caja-general`

> **Decisión de Edgar, 2026-12-01:** *«ventanilla no debe existir ya. todo es /caja-general»*.
> **Lo que la disparó:** su vale de Yurécuaro (`0000154`, $960, viáticos) no aparece en caja general
> — *«es por eso que tiene que salir ahí, para que lo puedan pagar»*.
>
> Frente de **LE** (ya 🔨). No abre fase.

---

## 1. Lo medido hoy (prod, sólo lectura, `system_identifier` 7688376744939610156)

| Hecho | Cifra |
|---|---|
| Quién tiene la clave `FINANCE_CAJA_VENTANILLA` | **un solo rol: `direccion`**. Ningún rol de caja la tiene |
| Qué libro escribe cada pantalla | **el mismo**: `finance.cash_ledger` (Captura por `cash-ledger`, la Ventanilla por `cashbook`) |
| Cuánto pesa cada una | Captura **9,719** líneas · Ventanilla **1,365** |
| Uso real del libro | **1,708 movimientos** y **42 cortes**, el último del 30-nov |

⛔ **Dos interfaces para el mismo flujo y el mismo libro**, y la segunda la ve una sola persona. Es
exactamente lo que la regla «una sola interfaz por flujo» prohíbe, y por eso la decisión se toma sin
más medición.

## 2. Por qué el vale no aparece — el hueco que esto destapa

La lista «Por pagar» de la Ventanilla no muestra **gastos por pagar**: muestra **pagos que Kepler ya
escribió** (`movimientos-pendientes`: `kdm1.c45` contra `kdb1`) y que faltan registrar en el libro.

Un gasto autorizado **no tiene todavía su `X-D-26`**, así que para esa lista no existe. Nadie
convierte un gasto autorizado en una orden de pago: **ése es el eslabón que falta**, y es el que
pide el PM.

Medido el mismo día: **27 cargos de gastos escritos por la Suite siguen abiertos, $175,352.85 con
impuestos**; en Yurécuaro hay **27 gastos vivos sin pagar** de 113 en 180 días. Cuando se pagan, se
pagan rápido (mediana **0 días**, máximo 7): la demora **no es trámite, es que nadie los ve**.

⚠️ **Y la Ventanilla es sólo del cajón de Oficinas** (`SUCURSAL_CAJA_GENERAL = '00'`), mientras que
**las 9 sucursales tienen su propia clave `0011` CAJA GENERAL** en `kdb1`, con movimientos propios
(Yurécuaro: 45 salidas en el año). El vale de la 04 lo paga la caja de la 04.

## 3. El trabajo, en orden

| # | Qué | Por qué en ese lugar |
|---|---|---|
| **1** | **La cola «Gastos autorizados por pagar» dentro de `/finanzas/caja-general`**: los cargos abiertos (`kdxe.c20 > 0`) de los `X-A-10`, por sucursal, con su vale, su acreedor y su antigüedad | Es lo que contesta el pedido: que el gasto **se vea** donde se paga. Deriva del ODS, no escribe nada |
| **2** | **Mudar el acto de pagar** de la Ventanilla a Captura (`plan`, `pagar`, suspenso, reposiciones, custodias) | Las dos escriben el mismo `cash_ledger`; lo que se muda es la pantalla, no el libro |
| **3** | **Quitar la bifurcación de la ruta** (`canMatch: trabajaEnVentanilla`) y, cuando nadie la use, retirar la clave | Hoy la ruta sirve dos componentes según un permiso que tiene un solo rol |
| **4** | **Que la cola cubra las 9 cajas**, no sólo la 00 | El cargo vive en los libros de su sucursal |
| **5** | Y después, **que pagar escriba el `X-D-26`** en Kepler | Es PGP O3, ya planeado: escritura de dinero, con canario y tope |

⛔ **Candado:** mientras 2 no esté mudado, la Ventanilla **no se borra**: se deja alcanzable para
`direccion` hasta que Captura haga todo lo que ella hacía, verificado contra el libro.

## 4. Lo que queda por decidir

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿La cola de gastos por pagar la ve cada caja sólo con lo suyo, o Oficinas ve todo? | Cada caja lo suyo, y Oficinas todo: el cargo vive en la sucursal, pero Tesorería necesita el total |
| **D2** | ¿Un gasto autorizado se puede pagar **parcial** desde la caja? | No en la primera versión: paga completo o no paga. El parcial existe en Kepler y pide su propia prueba |
