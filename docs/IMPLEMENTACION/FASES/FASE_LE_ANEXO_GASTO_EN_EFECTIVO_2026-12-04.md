# LE · Anexo — el gasto autorizado que se paga en efectivo entra al libro

> **Pedido de Edgar, 2026-12-04:** *«necesito que en caja general salgan los XA. Todo gasto
> autorizado y se paga en efectivo debe aparecer aquí»*, y acto seguido *«pero sólo de dos semanas
> para acá; enviémoslo lo más pronto posible y luego generemos un plan estructurado»*.
>
> Este documento es ese plan. La parte urgente —**verlos**— ya salió; lo que queda es **registrarlos**.

```
OBJETIVO: que la salida de efectivo por un gasto autorizado quede escrita en el libro de
          Caja General como lo que es, y no dependa de que alguien la teclee aparte.
MÉTRICA:  gasto en efectivo autorizado que el libro reconoce COMO GASTO
          HOY: 0 % — 0 de 1,033 documentos ($4,757,405.15 con impuestos, 60 días,
               medido el 2026-12-04 contra pg-prod
          META: la fija Edgar junto con D1 (ver §5)
CAPA TOPE: C3
ÁREA:      Finanzas
DUEÑO:     ⛔ sin asignar — lo decide el PM (§5, D0)
```

---

## 1. Qué se midió, y con qué control

Todo lo de abajo salió de consultas de **sólo lectura** contra `pg-prod`
(`system_identifier 7688376744939610156`) el **2026-12-04**. Cada instrumento cierra con un control
de conservación; donde el control falló, se dice.

### 1.1 El universo

`finance.expense_proofs` es el único lugar donde vive **`forma_pago`**: Kepler no sabe si un gasto se
pagó en efectivo o por banco. Por eso el universo sale de la Suite y Kepler queda como **testigo del
estado**, nunca como origen.

| Ventana | Gastos en efectivo autorizados | Importe (con impuestos) |
|---|---:|---:|
| 14 días (la que se entregó) | 257 | $1,493,907.09 |
| 60 días | 1,073 | — |

### 1.2 El hallazgo que manda

De los **1,033** gastos de 60 días que tienen su documento `XA1001` en Kepler
(**$4,757,405.15 con impuestos**):

| Cómo llega al libro de Caja General | Documentos | Importe (con impuestos) |
|---|---:|---:|
| **como gasto capturado** | **0** | **$0.00** |
| por su pago `X-D-26` (queda como `pago_proveedor`) | 783 | — |
| **por ninguna vía: el billete salió y el libro no lo sabe** | **250** | **$1,077,068.67** |
| *CONTROL* | *1,033 == 1,033 ✅* | |

Y el libro, mirado de frente en la misma ventana que se entregó (14 días), sólo conoce **dos**
orígenes: `pago_proveedor` (233 movimientos) y `cobro` (139). **`origen_tipo = 'gasto'` tiene cero
filas en toda su historia.**

⛔ **Cero filas por defecto es indistinguible de cero por desuso.** Acá el defecto está descartado por
medición: no es que nadie use el camino, es que **el camino no existe** — ningún endpoint escribe un
movimiento con ese origen.

### 1.3 Por qué la cola existente no los veía

`[CG.145]` ya arma una cola de gastos por pagar, pero la arma **preguntándole a Kepler quién sigue
debiendo** (`kdxe.c20 > 0`). En cuanto alguien salda el cargo allá, el gasto desaparece de la
pantalla — **justo cuando el billete ya salió de la caja**. De los 257 de 14 días:

| Estado | Documentos | Importe (con impuestos) |
|---|---:|---:|
| ya saldado en Kepler → **invisible para la cola** | 166 | $548,976.76 |
| sale en la cola actual | 67 | $912,595.91 |
| sin `XA1001` en Kepler | 16 | $21,988.92 |
| `XA` cancelado en Kepler | 2 | $3,283.50 |
| *CONTROL* | *251 == 251 ✅* | |

*(los 6 restantes de los 257 no traen folio de solicitud: salen como «sin solicitud»)*

### 1.4 Dos trampas de medición, para que nadie las repita

1. **Cruzar por folio de solicitud sin la sucursal infla el resultado.** El control negativo mostró
   que **637 folios de solicitud existen en más de una base**. El cruce correcto es
   `(sucursal, folio)`.
2. **La conservación no se cumplía sola:** el desglose por causa sumaba 1,080 contra un universo de
   1,073 porque **7 solicitudes tienen DOS documentos `XA` en la misma sucursal**. La consulta que se
   entregó usa `DISTINCT ON (sucursal, solicitud)` y por eso su universo cierra exacto.

---

## 2. Lo que YA se entregó — `[CG.147]`, el 2026-12-04

Una bandeja en `/finanzas/caja-general` que **expone** el gasto en efectivo autorizado de los últimos
**14 días** que no está en el libro. Es **sólo lectura**: no escribe nada.

- El universo sale de la Suite; Kepler sólo dice en qué estado está cada documento.
- Cada renglón dice **qué le falta, en palabras**: *sin solicitud · sin documento · cancelado ·
  sin cargo · pagado en Kepler*.
- Lo que ya está en el libro, o sigue en la cola de «por pagar», **no se repite** ahí.
- La sección **no se dibuja** si el backend no manda el campo: no se inventa un cero (ADR-056). El
  universo y su monto están siempre a la vista, aunque la tabla nazca cerrada.
- Consulta verificada contra prod: **147–194 ms**.

**Qué cambia esto, con honestidad:** hace visible un dinero que antes no se veía. **No lo registra.**
Mientras el registro no exista, la bandeja es una lista de pendientes que alguien tiene que atender a
mano, y la métrica de arriba sigue en 0 %.

---

## 3. El plan por capas

La regla del método: **una capa no sube hasta que la de abajo está verificada.**

### C0 · Dato — ✅ verificado el 2026-12-04

El origen está documentado (`finance.expense_proofs` para el universo y la forma de pago;
`kepler_ods.kdm1` y `kepler_ods.kdxe` como testigos del estado), la unidad está probada
(`importe` = base + IVA, 16.0 % exacto en las filas que declaran `vat_amount`: es el **total pagado,
con impuestos**) y el universo cierra contra su control. Sin importer: todo sale del ODS por vista.

**Queda abierto en C0:** los **16 documentos sin `XA1001` en Kepler** ($21,988.92 con impuestos,
14 días). Hoy se declaran «sin documento». Nadie midió todavía si es retraso de captura o si ese
gasto nunca llegó al ERP. **Es el primer item de C1.**

### C1 · Dominio — ⬜ no existe

La regla de negocio que falta, en una frase: **un gasto autorizado que se paga en efectivo es una
salida del libro, y se escribe cuando el efectivo sale.** Hoy esa regla no vive en ningún lado: por
eso `origen_tipo='gasto'` nunca se usó.

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.GE.1` | medir los 16 «sin documento»: ¿retraso de captura o gasto que nunca llegó al ERP? | el reparto por antigüedad, con su control |
| `LE.GE.2` | la regla: de un `expense_proof` en efectivo validado sale **un** movimiento del libro, con su cuenta, su centro de costo y su beneficiario | prueba que la ejerce, incluido el caso de la solicitud con **dos** documentos `XA` |
| `LE.GE.3` | la regla de **idempotencia**: el mismo gasto no puede entrar dos veces, ni por reintento ni por doble clic | prueba negativa: ejercerla dos veces y verificar que escribe una |

### C2 · API — ⬜ no existe

⛔ Este es el punto donde el DoD muerde: **un endpoint que escribe no está probado hasta que una
prueba lo ejerció contra base real con el payload de la pantalla** — en el CI, nunca la laptop contra
prod.

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.GE.4` | el endpoint que registra el gasto en el libro (`origen_tipo='gasto'`, `origen_uuid` = el `expense_proof`) | prueba contra base real con el payload de la pantalla |
| `LE.GE.5` | la clave de permiso, propia (ADR-054), **repartida en prod** — no sólo declarada en el enum (regla 20) | `npm run docs:matriz-accesos` regenerada |

⚠️ **`origen_uuid` es la liga que evita el duplicado**, y hoy la columna existe sin un solo uso para
este origen. Al escribirla hay que recorrer **todos** los caminos que insertan en `finance.cash_ledger`
antes de agregarle cualquier restricción.

### C3 · UI — 🟡 la mitad entregada

Lo que falta es **el acto**: que desde la bandeja de `[CG.147]` la persona pueda registrar, sin
teclear de nuevo lo que el sistema ya sabe.

| Item | Qué entrega |
|---|---|
| `LE.GE.6` | registrar desde la fila, con la cuenta y el centro de costo ya propuestos; en lote para los que ya traen todo |
| `LE.GE.7` | lo que no se pudo registrar se dice **con su causa y su dueño**, nunca como silencio |

⛔ Antes de tocar C3: skill `diseno`, las cinco preguntas por escrito, y
`npm run check:pantalla -- finanzas` **antes y después**.

---

## 4. Lo que la auditoría de la pantalla dejó abierto

Estos hallazgos son de `/finanzas/caja-general` y **no los resuelve este anexo**. Se listan acá para
que no se pierdan; el más caro vuelve a ser de **veracidad**.

| # | Hallazgo | Costo medido |
|---|---|---|
| 1 | 🔴 Los dos filtros del libro publican su conteo sobre **las filas que se trajeron**, mientras el encabezado cuenta **el periodo entero**. En noviembre: el encabezado dice 915 y el filtro «Todo» dice 500 | **415 movimientos / $5,946,619.12 con impuestos** que la pantalla no puede alcanzar ni anuncia |
| 2 | 🔴 `cortes.listar()` **no devuelve `has_more`**: tope duro de 200, la pantalla pide 50, y nada dice que haya más | NO MEDIDO — falta contar cuántos cortes quedan fuera |
| 3 | 🟡 El KPI del libro se calcula sobre todo el periodo y las filas vienen topeadas: **dos universos en la misma vista**, sin decirlo | es el Cruce 5 de `auditoria-diseno` |

⭐ El 1 y el 2 son el **Cruce 1** («toda cifra publicada se tiene que poder recorrer»), el mismo que
ya costó `[CG.127]`. Que vuelva a aparecer en la misma pantalla dice que el arreglo de entonces fue
puntual y no de la pantalla.

---

## 5. Lo que necesita firma del PM

| # | Decisión | Recomendación, y por qué |
|---|---|---|
| **D0** | **Dueño y fecha de cierre de este anexo** | Sin los dos, cae a ⏸️ sola por `caducidad.js`. Y el tablero ya trae **+15 en 90 días con cero cierres**: esto entra como anexo de LE, **no como fase nueva** |
| **D1** | ¿El registro es **automático** al validarse el gasto, o un **acto** de la persona de Caja General? | **Acto, no automático.** ADR-112 ya fijó que Caja General opera como ventanilla bancaria: *ninguna salida sin orden, pagar es registrar*. Automatizarlo contradice el ADR vigente y además escribiría 250 movimientos viejos de un golpe |
| **D2** | Los **783** que hoy entran como `pago_proveedor` por su `X-D-26`: ¿se reclasifican a gasto, o se dejan? | **Dejarlos, y ligarlos.** Reclasificar reescribe historia ya cuadrada; ligar el movimiento a su `expense_proof` da la trazabilidad sin tocar el saldo |
| **D3** | Los **250 que no están por ninguna vía** ($1,077,068.67 con impuestos, 60 días): ¿se regularizan con fecha de origen, o se declaran y se arranca limpio? | **Declarar y arrancar limpio.** Meterlos con fecha vieja mueve saldos de cortes ya firmados. Van a una lista con nombre y causa, y se resuelven uno por uno |
| **D4** | La ventana de **14 días**: ¿se queda, o se amplía cuando exista el registro? | **Queda en 14 mientras sea sólo lectura.** Al abrir el registro, que la elija quien opera: con 60 días la cola trae 1,073 renglones y deja de ser una jornada de trabajo |
| **D5** | ¿Quién registra? La clave de permiso | **Propia** (`finance.cash_ledger.gasto.registrar`), no colgada de una existente. *Cifra: una sola clave para todo el módulo ya creó un abrazo mortal con la regla 20* |

---

## 6. Lo que este anexo NO resuelve, dicho de frente

- **No registra nada todavía.** La métrica sigue en **0 %** hasta que C2 exista.
- **Los 16 sin documento en Kepler no tienen diagnóstico**: se declaran, no se explican.
- **El hueco de alcance de la pantalla (§4) sigue abierto**, y es dinero que hoy no se puede ver:
  $5,946,619.12 con impuestos en noviembre.
- **Nada de esto se midió en la pantalla viva** (nivel B, base de datos). El alto, el pliegue y el
  recorrido con teclado de la bandeja nueva están **NO MEDIDOS**.

---

*Medido y escrito el 2026-12-04. Entregado: `[CG.147]` (commit `ef24bac5e`).*
