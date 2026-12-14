# Fase NCC — Notas de crédito a clientes

```
OBJETIVO: que cada devolución o bonificación a un cliente quede con la nota que le corresponde ante el SAT y
          en Kepler, vista y revisada desde la Suite
MÉTRICA:  devoluciones de contado cuya pieza devuelta facturó la global sin nota que la compense
          — HOY (1-oct → 12-dic-2026): 333 de 356 devoluciones no fiscales, 0 compensadas
          → META: 0 nuevas al mes desde la fecha que fije D1, y lo de 2026 resuelto según D3
CAPA TOPE: C0 (medido; sin código)
ÁREA:      Finanzas (Ingresos · Contabilidad)
DUEÑO:     Francisco (con Claude)
ESTADO:    🔴 planeada — ficha sin firmar; arranca el 2026-12-14
```

**Con qué se midió:** pg-prod, `system_identifier` verificado, `BEGIN READ ONLY`, el 2026-12-13. Se cruzaron
`kepler_ods.kdm1`/`kdm2` (Kepler) con `fiscal.cfdis` (el XML timbrado). Los scripts y sus salidas llevan montos,
así que viven fuera del repo (equipo de Francisco, `C:\DEV\_tmp\nc-clientes\`, `q0`–`q14`). `[NCC.0.2]` los
trae al repo sin montos. **Aquí no se publica ningún monto: son cifras del negocio.**

**Cómo nació:** Francisco preguntó si las notas de crédito a clientes son *«un módulo que aún no hacemos y ya
necesitamos pisar»*. Al medirlo salió el hallazgo de §1. Su decisión: *«tenemos que revisar y crear desde la Suite el
módulo de notas de crédito de clientes»*. Es el gemelo, del lado de clientes, de `[ECA.10]`/`[ECA.11]` (notas de
proveedores, [anexo NS](FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md)).

---

## 0. Ficha — borrador para completar el 2026-12-14

| | |
|---|---|
| **Acto** | Que cada devolución a un cliente salga con la nota que le corresponde ante el SAT. *(Borrador: confirmar con Francisco si la bonificación entra al mismo acto o es otra rebanada.)* |
| **Quién** | Caja de sucursal: hace la devolución en Kepler POS. Sep–dic capturaron notas 41 usuarios distintos (fiscales) y 48 (no fiscales). · Contabilidad: compensa y timbra la nota. · Crédito y cobranza: notas a clientes con RFC. · Edgar firma. Equipos: caja de sucursal y escritorio. Personas por nombre: NO MEDIDO. |
| **Cuándo** | No es un evento. Fecha de uso real: la fija D1. Si D3 pide compensar 2026, el límite lo pone el cierre del ejercicio (lo dice el contador). |
| **Tamaño** | **Grande.** Lo usan tres papeles o más; maneja dinero; escribe en Kepler o timbra; cambia lo que leen CSU (cortes y tickets sin factura) e Ingresos. |
| **Datos** | §1 y §1.1. Testigo: el XML timbrado de la global (`fiscal.cfdis.xml`), contra Kepler renglón por renglón. |
| **Heredado** | §1.3 |
| **Decisiones** | §4 (D1–D7) |
| **Rebanadas** | §3: R0 medir en el repo · R1 la lista diaria para Contabilidad (lectura) · R2 la nota de compensación (escribe, con interruptor) · R3 el procedimiento de caja · R4 la autorización |
| **Pruebas** | Por definir con las rebanadas. Lo mínimo: la cadena contra el XML (control: una devolución cuya pieza NO entró a la global) y, en R2, el ensayo de escritura en una copia con su baja. |
| **Firma de Edgar** | pendiente |

---

## 1. Qué problema resuelve — la global factura lo que se devolvió

La devolución de contado que se hace en caja sin CFDI deja la pieza devuelta **dentro de la factura global de
esa noche**. Se declara al SAT una venta que el cliente devolvió, con su dinero pagado en caja, y **ninguna nota la
compensa**.

**El procedimiento en caja (medido):** la misma persona, el mismo día y con minutos de diferencia (por ejemplo,
ticket 15:48, conversión 15:53, nota 15:56):

1. vende el ticket `U-D-10`;
2. lo convierte en factura **no fiscal** `U-D-12`, lo que lo saca del pendiente de la global;
3. hace la devolución **no fiscal** `U-A-25` contra esa `U-D-12`;
4. esa noche, la global `U-D-6` toma **exactamente las piezas devueltas**, y lo que el cliente se quedó sigue en la `U-D-12`.

| Evidencia (1-oct → 12-dic-2026) | Medido |
|---|---|
| Devoluciones `U-A-25` ligadas a una `U-D-12` | 356 por el cruce de renglones; 355 por la liga de cabecera (de 385 `U-A-25` en el periodo). La diferencia de 1: NO MEDIDA |
| …capturadas por la misma persona que hizo la `U-D-12`, el mismo día | 343 |
| …cuya pieza devuelta tomó una global viva | **333 notas · 403 renglones**: la cantidad que tomó la global = la devuelta en todos |
| Global hecha **después** de la devolución (hora `kdm1.c69`) | 397 de 406 renglones; el renglón del ticket queda hoy con `c24` = 0 |
| **Testigo SAT:** el ticket aparece como concepto en el XML de su global (`NoIdentificacion` = `UD10cc-folio-renglón`) | 29 de 29 en una muestra nov–dic; en **28 de 29** el importe del concepto es lo devuelto antes de impuestos (razón 1.00, 1.08 o 1.16) |
| Egresos (cualquier serie) con `CfdiRelacionado` a una global desde oct | **0** |
| Sucursales donde la `U-D-12` existe casi sólo para devolver (desde oct) | 04: 46 de 53 · 05: 5 de 6 · 06: 42 de 42 |
| `U-D-12` escritas por la Suite (`c67` = `SUITE`) con devolución | **0**: lo que hace CSU no entra aquí |

**Inferido, no medido:** por qué Kepler lo hace. La lectura es que la devolución contra la `U-D-12` le regresa el
pendiente (`kdm2.c24`) al renglón del ticket, y la global de la noche lo toma, como ya probó `[CSU.45]` con
`c24` > 0. Se confirma en `[NCC.0.3]`.

**Qué significa:** o se paga impuesto sobre ventas devueltas, o, si la póliza de la `U-A-25` baja la venta, la
contabilidad queda por debajo de lo que dicen los CFDI emitidos. Cuál de las dos es la dice el contador. La póliza
de la `U-A-25`: NO MEDIDA.

### 1.1 El panorama de las notas a clientes (2026)

| Pieza | Medido |
|---|---|
| **Kepler es el único emisor hoy.** Notas fiscales `U-A-21` timbradas por Kepler (serie `SSUA21TT`) | 1,380 del SAT → 1,380 en Kepler (1,370 al mismo importe ±$1). Al revés: 1 nota de Kepler sin CFDI |
| Ritmo de `U-A-21` (oct–nov) | ~250 al mes |
| `U-A-21-1` de caja (fiscal) desde oct | 237 **sin liga** en cabecera ni renglones; su CFDI va sin `CfdiRelacionados` (238) |
| `U-A-21-3` telemarketing | ligadas a `D-8`; CFDI con relación 03 |
| `U-A-25` no fiscal | 2,569 en 2026. Hasta sep casi sin liga, y el CEDIS a sus puntos de venta. Desde oct, 92 % ligadas a `U-D-12` (§1); 30 sin liga |
| **La Suite nunca ha emitido una nota** | FE.12 (`POST fiscal/emision/:uuid/nota-credito`): 0 CFDI con `source = 'manual'`, `fiscal.invoice_sequences` vacía |
| **Serie `NCRE`** | 2,343 notas: el **sistema anterior a Kepler**, mismo PAC que sus series de ingreso (A, B, BT, F, FD, H, AT) y sus pagos. Se apagó por código postal entre jun y sep-2026, al pasar cada sucursal a Kepler. Historia, no flujo |
| `U-A-30` Ajuste Abono del 30-sep | Ya documentado: es el corte de [GP](FASE_GP_ANEXO_RESTOS_DE_COBRO.md) §1.3. No es de esta fase |

### 1.2 Lo que creíamos y cayó

| # | Lo que se decía | Lo que midió prod |
|---|---|---|
| 1 | «La nota a clientes es un módulo de emisión que falta» | Kepler ya timbra y cuadra con el SAT. Lo que falta es la nota que **no** se hace (§1) y verla |
| 2 | «El riesgo es que el ticket ya estuviera en la global» | Al revés: la devolución **mete** la pieza a la global |
| 3 | «`NCRE` es Wincaja» (hipótesis del mismo día) | Es el sistema anterior a Kepler, con su propio PAC y sus propias series |
| 4 | `[CSU.45]`: «ticket en `U-D-12` y en la global = doble factura de lo vendido» | Una parte son **piezas devueltas** facturadas. Un caso del experimento de CSU.45 (03, caja 7, folio 0001906) es una devolución. No es doble: es la pieza devuelta en la global |

### 1.3 Heredado — lo que ya existe y se toca

| Pieza | Qué hace hoy | Qué choca |
|---|---|---|
| FE.12 `libs/fiscal/src/lib/emision/` | Timbra una nota de crédito desde `/contabilidad/facturar` con PAC propio (`FISCAL_FACTURAR_GESTIONAR`) | 0 usos. Timbrar fuera de Kepler deja la nota sin aplicar en Kepler: es una segunda pieza para el mismo acto (ley 9, ADR-040). Ver D2 |
| `[ECA.11]` `creditor-statements/nota-kepler.armador.ts` + `kepler-nota-sink.*` | Escribe en Kepler las notas del SAT de **proveedores** | Es el molde del escritor; se busca antes de crear otro (ley 9) |
| `[CAU]` `DocNew` | Timbra en Kepler un cobro de crédito desde la Suite | Camino candidato para que Kepler timbre la `U-A-21` de compensación. Medir en `[NCC.0.4]` |
| `[CSU.7]` `cortes-sucursales.service.ts` | El cuadre de caja se juzga neto de `U-A-21-1` + `U-A-25-1` | Cambiar el procedimiento de caja (D1) cambia lo que neta. Recorrer antes |
| `[CSU.45]` `tickets-sin-factura*.ts` | Detector de doble factura (ticket en `U-D-12`/`U-D-5` y en la global) | Cuenta estos casos como doble factura (§1.2 #4). Ver D6 |
| `facturas-de-contado.ts`, `income_bridge_src` (`nota_credito`), preventa `estadoNotaCredito` | Leen las notas de Kepler | Sólo leen; no cambian por R1 |

---

## 2. Qué NO incluye

- **Notas de proveedores:** eso es `[ECA.11]`.
- **La política de la global y la conversión a `U-D-12`:** eso es CSU (anexo TF). Aquí sólo se separa la devolución.
- **Lo anterior a oct-2026:** las `U-A-25` no tenían liga y no se pueden rastrear al ticket. Queda declarado, no medido.
- **El `U-A-30` del 30-sep:** es GP.
- **Escribir en Kepler o timbrar sin interruptor y sin ensayo** (ley 7).
- **Cambiar datos de Kepler por fuera del sistema** (regla 11).

---

## 3. Las capas y las rebanadas

### C0 · Dato (R0, el 2026-12-14)

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| NCC.0.1 | Panorama y hallazgo (§1) | 🧪 2026-12-13, fuera del repo | XML timbrado (28 de 29) |
| NCC.0.2 | La cadena nota → `U-D-12` → ticket → renglón de la global en el repo, sin montos en la salida pública: `database/scripts/ncc0-devoluciones-en-global-prod.js` | ⬜ | XML de la global; control: devolución cuya pieza no entró (76 renglones hoy) |
| NCC.0.3 | **Por qué la global toma la pieza:** `kdm2.c24` del renglón del ticket antes y después de una devolución (foto antes/después, como CSU anexo TF). Sólo lectura, sobre una devolución que ocurra sola; no se provoca una en prod | ⬜ | ODS antes/después |
| NCC.0.4 | ¿Kepler (`DocNew`, como CAU) puede timbrar una `U-A-21` con `CfdiRelacionado` a la global? Leer lo medido en CAU antes de medir nada | ⬜ | un CFDI real de Kepler con relación |
| NCC.0.5 | Reparto de las devoluciones por tamaño, sucursal y persona (para D5) | ⬜ | conteos que cierran contra §1 |

### C1 → C3 · por rebanada (se detallan cuando su capa de abajo tenga testigo)

| Rebanada | Qué | Escribe | Quién la usa primero |
|---|---|---|---|
| **R1** | **Lista diaria «piezas devueltas que facturó la global»**: por sucursal y global, con ticket, `U-D-12`, devolución, renglones e importe; y las de caja fiscales sin relación | no | Contabilidad |
| **R2** | La nota de compensación contra la global (D2 dice quién timbra), idempotente, con interruptor por sucursal y ensayo en una copia | **sí** | Contabilidad |
| **R3** | El procedimiento de caja (D1): una devolución que no meta la pieza a la global | según D1 | Caja de una sucursal piloto |
| **R4** | Autorización de devolución y bonificación por regla con dueño y vigencia (ley 5) | sí | Gerencia de sucursal |

⛔ Cargar la skill `diseno` antes del primer archivo de C3 (R1). Permiso propio, entrada de sidebar, <500 ms.

---

## 4. Decisiones

| # | Decisión | Opciones | Recomendación | Quién |
|---|---|---|---|---|
| D1 | Dónde se corta la causa | (a) cambiar la devolución en caja para que la pieza no entre a la global · (b) dejarla y compensar con nota · (c) las dos | **(c):** (a) hacia adelante, (b) para lo ya facturado y como red | Contador + Finanzas + Edgar |
| D2 | Quién timbra la nota de compensación | (a) Kepler, `U-A-21` escrita por la Suite (`DocNew`, molde ECA.11/CAU) · (b) la Suite con FE.12 y después reflejarla en Kepler | **(a):** Kepler es el emisor de hoy y la nota tiene que quedar aplicada en Kepler. (b) es una segunda pieza y deja a Kepler sin la nota. Depende de `[NCC.0.4]` | Edgar |
| D3 | Qué se hace con las 333 de 1-oct → hoy | una nota por global · una por día y sucursal · ninguna | La Suite entrega la lista por global (R1) y decide el contador | Contador |
| D4 | Las notas fiscales de caja sin `CfdiRelacionados` (238 desde oct) | exigir relación · dejarlas | Lo dice el contador | Contador |
| D5 | ¿Una devolución o bonificación arriba de un monto la autoriza alguien? | sí, con regla con dueño · no | Medir primero (`[NCC.0.5]`) y decidir después; no entra antes de R2 | Edgar |
| D6 | `[CSU.45]`: separar del detector de doble factura los tickets cuya `U-D-12` tiene devolución | — | **Tomada por Claude (técnica), 2026-12-13:** sí. Es otra clase, «pieza devuelta en la global»; mezclarla infla la doble factura. Se hace en CSU, con su dueño | anunciada |
| D7 | Fecha de uso real de R1 y quién de Contabilidad la usa primero | — | Antes del cierre de diciembre | Francisco / Edgar |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| R2 sin camino de timbrado | Claude | No se sabe si `DocNew` timbra una `U-A-21` relacionada a la global | `[NCC.0.4]` |
| Las cifras de §1 envejecen | Claude | Cada día entran devoluciones | `[NCC.0.2]` en el repo, re-medible |
| D1/D3/D4 son fiscales | Contador (por nombrar, Francisco) | El impuesto no lo decide la Suite | Tarjeta de decisión fuera del repo (lleva montos) |

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla; escenarios de falla simulados con su control; simulacro con gente aprobado (método §A.3b)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + estado de las fases del roadmap al día
- [ ] 7. **En prod y ya lo usó la persona que lo va a usar**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: cada NO MEDIDO o riesgo es un candado o una firma de Edgar

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-13 | C0 medido en prod (sólo lectura): Kepler emite y cuadra; FE.12 sin uso; `NCRE` = sistema anterior. Hallazgo: la devolución de contado mete la pieza devuelta a la global (333 de 356, testigo XML 28 de 29, 0 compensadas). Francisco decide hacer el módulo desde la Suite; fase abierta en 🔴 para arrancar el 2026-12-14 | Francisco · Claude |
