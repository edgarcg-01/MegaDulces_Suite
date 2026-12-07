# Fase CB · Anexo TJ — Compras con la tarjeta empresarial: gasolina y casetas, de la descarga a Kepler sin teclearlas

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Hermano de los anexos de comisiones
> ([`NADA_ESPERA`](FASE_CB_ANEXO_NADA_ESPERA_2026-12-04.md), `[CB.62]`), traspasos
> ([`TRASPASOS_ENTRE_CUENTAS`](FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md)) y depósitos de terminal
> ([`DEPOSITOS_DE_TERMINAL`](FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md)): mismo principio, otro documento.
> Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> ⛔ El repo es público: cifras redondeadas y códigos de Kepler; ni nombres de capturistas, ni números de tarjeta o de
> cuenta completos, ni RFC de terceros.

```
OBJETIVO:  que cada compra con la tarjeta empresarial (gasolina, casetas) que trae la descarga del banco llegue a Kepler
           como su gasto y su pago —al acreedor del comercio, en la sucursal de la tarjeta, ligado a la factura del
           comercio cuando existe— desde la Suite, conforme llega la descarga, sin que nadie lo teclee.
MÉTRICA:   compras con tarjeta cuyo pago escribió la Suite — HOY (noviembre de 2026, medido el 2026-12-07): 2 de 407
           (≈ $585 mil); 338 las capturó a mano UNA persona de Finanzas, con 5 días de atraso mediano (p80: 9); 67 sin
           documento casado.
           → META: 100 % de las compras posteriores al encendido escritas por la Suite el día en que entra la
           descarga; 0 tecleadas; 0 detenidas sin motivo y dueño a la vista.
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería) · Contabilidad · Flotilla
DUEÑO:     ⬜ falta (DTJ4)
CIERRE:    ⬜ falta (DTJ4)
ESTADO:    🔨 — abierto por Edgar el 2026-12-07 («sí, sigue con las compras con tarjeta», después de «sigue tú con lo
           tuyo de automatizar todo lo que salga de los estados de cuenta»). C0 medido (§2): el banco trae el comercio
           (RFC), la tarjeta dice la sucursal y la factura del comercio existe en 84 de cada 100 compras. Antes de C1:
           las decisiones DTJ1–DTJ3.
```

---

## 1. Qué problema resuelve

**El pedido.** Edgar, 2026-12-07: *«nada debe pedir escribir a mano y nada debe estar rezagado»*, y *«sigue tú con lo
tuyo de automatizar todo lo que salga de los estados de cuenta»*. Medido ese día qué sigue tecleando una persona de lo
que trae el banco (noviembre, sólo lectura), por categoría: cobranza (2,222), comisión e IVA (814), **gasto de venta y
gasto logístico (≈ 350)**, traspasos (130), nómina (103). El tercer montón casi entero son **compras con la tarjeta
empresarial de BanBajío**: gasolina y casetas.

**Cómo se captura hoy** (medido): por cada compra, un pago `X-D-26` con referencia «TARJETA», de la cuenta de la tarjeta,
aplicado a un gasto `X-A-10` del **acreedor del comercio** (la estación, la caseta). Es la misma cadena que las
comisiones (`[CB.62]`): solicitud `X-A-15` → gasto `X-A-10` → pago `X-D-26`. Una sola persona la teclea.

---

## 2. C0 — Lo medido (`pg-prod`, `system_identifier 7688376744939610156`, sólo lectura, 2026-12-07)

Universo: la descarga del banco, renglones «Compra - Disposicion por POS …», del 20-oct al 30-nov (la descarga de esa
cuenta empieza en noviembre).

| Hecho | Cifra | Árbitro / control |
|---|---|---|
| **El universo** | **407 compras, ≈ $585 mil**, todas en la tarjeta de BanBajío; 0 devoluciones | la descarga (`bank_statement_lines`) |
| **El comercio viene en el concepto** | el RFC del comercio en **400 de 407 (98.3 %)** | lectura del concepto |
| **Cómo se captura** | **340 casadas**, todas con un `X-D-26` aplicado a un `X-A-10`; **338 de una persona**, 2 de la Suite; atraso mediano **5 días**, p80 **9** | `bank_recon_matches` + `kdm1` (`c67`, `c68`) |
| **Pagos por gasto** | 244 gastos: **202 con un solo pago**, 42 juntan 2 o más compras | `kdm5` vigente |
| **RFC del comercio → acreedor de Kepler** | 21 RFC; **acierta 322 de 330 (97.6 %)** dejando fuera el caso que se juzga; 6 RFC con un caso suelto en otro acreedor (parecen tecleos) | leave-one-out |
| **La tarjeta → la sucursal del documento** | 28 tarjetas, cada una casi siempre de una sucursal; **acierta 323 de 337 (95.8 %)** dejando fuera el caso. Sucursales: 00 (161), 06 (69), 08 (47), 01 (41), 07 (20) | leave-one-out |
| **La factura del comercio** | **337 de 400 compras (84.3 %)** tienen una factura recibida del MISMO comercio por su importe (±$1, ±10 días); asignando cada factura a una sola compra, 335. **Placebo** (el mismo comercio, importe + $13.37): **13** | `fiscal.cfdis` (rol recibidas) |
| **Sin ninguna factura** | 2 de 26 RFC no tienen ninguna en la ventana: **59 compras** (parecen casetas) | `fiscal.cfdis` |

⛔ **Lo que C0 todavía no midió** (`[CB.110.1]`): de dónde salen el **proyecto y el departamento** del gasto (en las
comisiones, la plantilla del último gasto del mismo acreedor y sucursal, 255 de 255), si el gasto de Finanzas **lleva el
UUID** de la factura, y qué agrupa a los 42 gastos con varias compras (¿una factura que ampara varios tickets?).

---

## 3. Cómo se resuelve, y por qué así

**No se inventa un escritor: se reusa la cadena de las comisiones** (ADR-056). `[CB.62]` ya escribe solicitud, gasto y
un pago por cargo del banco, con su bitácora, su reintento con freno, su candado contra lo que capturó Finanzas y su
pasada por evento (`bancos_movimientos`). Lo que cambia es **quién es el acreedor y de dónde salen sus datos**:

| Pieza | Comisiones (`[CB.62]`) | Compras con tarjeta |
|---|---|---|
| El cargo del banco | comisión e IVA de la terminal | la compra con la tarjeta |
| El acreedor | el banco (`GB…`) | **el comercio**: su RFC del concepto → su acreedor en Kepler (97.6 %) |
| La sucursal | la terminal | **la tarjeta** (95.8 %) |
| El día | la fecha del cargo, declarada | la fecha de la compra que trae el concepto («10nov2026»), o la del cargo |
| El documento que ampara | ninguno (lo declara) | **la factura del comercio** cuando existe (84 %): su UUID se liga al gasto |
| Agrupación | un día por sucursal y acreedor | por definir (DTJ2): una compra = un gasto, o una factura = un gasto |

⭐ **El candado es el mismo que ya existe**: antes de escribir, la Suite busca en el Kepler vivo un pago de esa cuenta
por ese importe (como el de comisiones, `esSuDeposito`); si Finanzas lo capturó, cede. Después del encendido, lo que
Finanzas teclee por costumbre se **reporta** (como `[CB.62.38]`), no frena.

---

## 4. Las capas

### C0 · Dato
| # | Item | Estado | Evidencia |
|---|---|---|---|
| CB.110 | El universo, la forma de la captura, RFC → acreedor, tarjeta → sucursal y la factura (§2) | ✅ 2026-12-07 | §2 |
| CB.110.1 | Proyecto y departamento del gasto; si el gasto lleva el UUID; qué agrupan los gastos con varias compras | ⬜ | — |

### C1 · Dominio
| # | Item | Estado |
|---|---|---|
| CB.111 | **El armador**: del renglón del banco a la entrega de la cadena de comisiones (acreedor por RFC, sucursal por tarjeta, plantilla, factura). Lo que no se resuelva queda detenido con su motivo, nunca adivinado | ⬜ espera DTJ1–DTJ3 |

### C2 · API y escritura
| # | Item | Estado |
|---|---|---|
| CB.112 | **La pasada**: el motor de comisiones generalizado al acreedor del comercio, con su interruptor por sucursal que nace apagado y su ensayo con `ROLLBACK` | ⬜ |

### C3 · UI
| # | Item | Estado |
|---|---|---|
| CB.113 | En Bancos › Contra Kepler: lo escrito, lo detenido con su motivo y quién lo destraba. Sin botón de escribir | ⬜ |

---

## 5. Decisiones

| # | Decisión | Quién | Recomendación | Estado |
|---|---|---|---|---|
| **DTJ1** | **¿El gasto espera la factura del comercio?** | Edgar con Contabilidad (deducibilidad) | **Sí, con plazo**: se escribe ligado a su factura en cuanto aparece (84 %); a los N días sin factura (las casetas, 15 %), se escribe declarando que no la tiene, y queda en la lista de Contabilidad | ⬜ |
| **DTJ2** | **¿Una compra = un gasto, o una factura = un gasto?** | Edgar con Contabilidad | **Una factura = un gasto** cuando la factura ampara varias compras; si no, una compra = un gasto (hoy 202 de 244 ya son uno a uno). Se confirma con `[CB.110.1]` | ⬜ |
| **DTJ3** | **Finanzas deja de capturar las compras con tarjeta** desde el encendido de cada sucursal | Edgar (personas y proceso) | **Sí**, igual que en comisiones (D1/D3): la Suite escribe; lo que se teclee después se reporta | ⬜ |
| **DTJ4** | **Dueño y fecha de cierre** | Edgar | — | ⬜ |

⚠️ **La tarjeta dice la sucursal, no la unidad.** Saber qué vehículo cargó cada litro es la Flotilla (anexo FCO,
pausado): este frente no lo resuelve ni lo inventa.

---

## 6. Riesgos y bloqueos

| Riesgo | Dueño | Qué lo destraba |
|---|---|---|
| Dos pagos de la misma compra (Finanzas + Suite) | Claude | el candado de §3 y DTJ3 |
| Un RFC sin acreedor en Kepler, o con dos | Claude | se detiene con su motivo (el dato dice cuál falta dar de alta); nunca se escribe al acreedor equivocado |
| Una tarjeta nueva sin historia | Claude | se detiene hasta que su sucursal se conozca; nunca se adivina |
| Permisos de Kepler por sucursal (el GRANT del gasto, como en comisiones) | Sistemas | `ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql` |

---

## 7. Definición de Terminado

- [ ] Métrica de la cabecera remedida un mes después del encendido
- [ ] Cada capa verificada o declarada NO MEDIDA
- [ ] El escritor ejercido contra una base real (ensayo con `ROLLBACK` + canario)
- [ ] Toda compuerta nueva rota a propósito una vez
- [ ] Ningún primitivo nuevo fuera de `libs/`: la cadena es la de `[CB.62]`
- [ ] Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] En prod y encendido, o escrito por qué no

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-07 | Edgar: *«sigue tú con lo tuyo de automatizar todo lo que salga de los estados de cuenta»* y *«sí, sigue con las compras con tarjeta»*. Se mide qué sigue tecleando una persona de lo que trae el banco, y el tercer montón son las compras con la tarjeta de BanBajío. C0 (§2): 407 compras en noviembre, 338 de una persona; el comercio viene en el concepto (98 %) y dice su acreedor (97.6 %); la tarjeta dice la sucursal (95.8 %); la factura del comercio existe en 84 % (placebo 3 %). Se plantean DTJ1–DTJ4 | Edgar · Claude |
