# FASE CPA — Qué se automatiza teniendo las pólizas de ContPAQi

> Esto es el **`§8` que [`FASE_CP8`](FASE_CP8_PUENTE_CONTPAQI.md) dejó pendiente a propósito**
> (*"una vez terminado el puente generamos un plan de implementación con todo lo que se pueda
> hacer teniendo esta conexión"*, pedido de Edgar). Se escribe ahora porque la **vuelta ya es un
> hecho medible**, no un supuesto: el carril corre y la tabla está llena.
>
> **Todo lo de abajo está medido contra PROD** (`system_identifier 7688376744939610156`,
> `192.168.0.222:5434`) el **2026-10-10 ~09:30**, en lectura. Ninguna cifra es estimada.

---

## 1. Lo que de verdad tenemos (medido, no declarado)

| | Medido |
|---|---|
| `analytics.gl_polizas` | **130,134 pólizas** · 2025-01-01 → 2026-10-31 |
| `analytics.gl_poliza_lines` | **557,251 renglones** |
| De ContPAQi | 19,418 pólizas · **249,677 renglones** |
| De Kepler | 110,716 pólizas · 306,091 renglones |
| Frescura | último `computed_at` **hoy 09:20**; `feed_contpaqi` `ok` 09:25, `contpaqi_add_cfdis` `ok` 09:23 |
| `fiscal.cfdis` | **428,626** CFDIs · 407,183 asociados · **21,249 sin asociar** |

⭐ **El canal del token está libre:** `concepto` viene lleno en **16 de 557,251** renglones
(0.003 %) y `referencia` en casi ninguno. Lo que `[CP.8]` §1 supuso — que hay 100 caracteres
disponibles para correlacionar — **es cierto y está medido**.

---

## 2. ⭐⭐ El hallazgo que reencuadra todo: no hay que INVENTAR asientos

**Kepler ya contabiliza.** En septiembre-2026 produjo **15,802 pólizas / 45,783 renglones** con su
propio catálogo (`115` clientes, `102` bancos, `201` proveedores, `401-*` ventas, `511` compras,
`611-003` comisiones, `515-*` traspasos). En el mismo mes, ContPAQi recibió **901 pólizas /
11,231 renglones**.

> **O sea: la contadora está retecleando, resumida, contabilidad que Kepler ya hizo — y que
> nosotros ya tenemos del lado de acá, al documento.**

Eso cambia el problema. No es *"armar un asiento desde un evento"* (difícil, opinable); es
**traducir** un asiento que ya existe, de un catálogo grueso a uno fino:

| | Kepler | ContPAQi |
|---|---|---|
| Bancos | `102` — **una sola cuenta** | `1020260000 BBVA BANCOMER 0489962182` — **una por cuenta** |
| Clientes | `115` | `1030180001 CLIENTES 0% YURECUARO` — por sucursal y por tasa |
| Proveedores | `201` | `2120000366 CANAP BOLSAS` — uno por tercero |

Y **el diccionario ya está a medio construir, sin pedirle nada a nadie**:

- `finance.bank_accounts.contpaqi_cuenta` → **18 de 20 cuentas** mapeadas (`[CP.2]`).
- `contpaqi.supplier_accounts` → **362 `confirmado` + 59 `uuid_solido`** (`[CP.8.20]`, derivado
  por UUID contra `AsocCFDIs`, estructural).
- `analytics.contpaqi_accounts` → **8,811 cuentas** con su nombre, consultables.
- `finance.kepler_accounts` → 181 cuentas del lado Kepler.

---

## 3. El inventario de lo que se captura a mano, por familia

Clasificado por el texto del `concepto` de la póliza, **jul–sep 2026** (3 meses cerrados).
⚠️ Es una heurística de texto; `otros` (4.0 %) es lo que no clasifica y **se declara, no se
reparte**.

| Familia | Pólizas | Renglones | % renglones | Cargos | ¿Tenemos la fuente? |
|---|---:|---:|---:|---:|---|
| Ventas mensual × sucursal (`VENTAS <suc>`) | 33 | **10,192** | 27.7 % | $129.6 M | ✅ CB + CC + sell-out |
| Pago de gasto (`PAGO …`) | 1,125 | **8,165** | 22.2 % | $173.1 M | ✅ `erp_supplier_payments` + `bank_movements` |
| Venta diaria × sucursal (`VTA dd/mm Suc NN`) | 984 | **7,960** | 21.6 % | $146.2 M | ✅ sell-out + cortes (CSU) |
| **Comisiones bancarias** | 43 | **4,596** | 12.5 % | $1.15 M | ✅ `finance.bank_movements` |
| Nómina (`NOM nn …`) | 401 | 2,118 | 5.7 % | $13.0 M | ⛔ **Fase RH** (Mega Talento) |
| Otros / sin clasificar | 87 | 1,475 | 4.0 % | $15.9 M | ⚠️ por revisar |
| Libro de compras | 2 | 1,222 | 3.3 % | $74.7 M | ✅ **Fase LC, ya construida** |
| Traspasos entre cuentas | 50 | 1,106 | 3.0 % | $79.0 M | ✅ CB (ya valida TI = TE) |
| Cheque cancelado | 44 | 0 | — | — | (no es trabajo) |
| **Total** | **2,769** | **36,834** | | | |

→ **~923 pólizas y ~12,278 renglones al mes.**

⭐⭐ **El 90.2 % de esos renglones (33,241 de 36,834) tiene su fuente YA cargada en nuestra base,
y a grano más fino que el que ella captura.** Lo que no: nómina (5.7 %, depende de Fase RH) y
`otros` (4.0 %).

### 3.1 Dos cosas que sólo se ven abriendo los renglones

**(a) `VENTAS <sucursal>` no es una póliza de ventas: es de COBRANZA.** Abierta
`VENTAS YURECUARO` de sep: **66 cargos a `1020260000` (un renglón por depósito)** contra 30
abonos a `CLIENTES 0%`, 30 a `CLIENTES C/IVA` y 30 a `IEPS DE CLIENTES` — o sea **un renglón por
día por tasa**. Las dos piernas las tenemos: los depósitos en `finance.bank_movements` y
`analytics.erp_collections`; el desglose por tasa, en el propio renglón de Kepler.

**(b) Las comisiones bancarias son el peor negocio de todos:** **4,596 renglones por $1.15 M**
— la familia con más tecleo por peso de todo el libro, y la que sale entera de una columna que CB
ya clasifica. Una sola póliza (`COMISIONES BBVA 4176`, sep) trae **425 renglones**.

---

## 4. ⛔ Lo que está parado HOY, y se ve sólo porque tenemos las pólizas

| | Medido el 2026-10-10 |
|---|---|
| ⛔ **Septiembre-2026 NO tiene póliza de compras.** | Los 4 aciertos de `%COMPRAS%` en sep son `NOM 38 COMPRAS` (nómina del área). El libro de jul ($33.8 M, 607 renglones) y ago ($40.9 M, 633) **sí existen** |
| ⚠️ Esto **corrige a [`FASE_LC`](FASE_LC_LIBRO_DE_COMPRAS.md)** | El doc dice *"jul y ago-2026 no tienen hoja → no existe la póliza"*. Ya no es cierto: se pusieron al día. El hueco vivo es **septiembre**, y la Fase LC ya tiene el módulo para emitirlo |
| ⛔ **La asociación de CFDI se está atrasando** | CFDIs **recibidas** sin asociar: may 154/$3.5 M · jun 129/$3.7 M · jul 294/$10.1 M · ago 419/$22.6 M · **sep 562/$30.2 M** · oct 360/$19.0 M. En todo 2026: **2,543 por $106,654,164** |
| ⚠️ *(corregido)* | Una primera cuenta mezcló `recibidas` **y** `emitidas` y daba 618 en sep. Son dos universos: las emitidas sin asociar son 1,065/$13.5 M y es **otro problema**. Los números de arriba son sólo recibidas |
| ❓ Hipótesis, no afirmación | El rezago de asociación de sep ($30.2 M) y la póliza de compras ausente de sep son, en monto, **el mismo hueco**. Es coherente —sin póliza no hay a qué asociar— pero no está probado |
| ⚠️ `contpaqi.poliza_exports` | **0 filas.** Nunca se ha entregado nada. El puente está escrito y no estrenado |
| ⚠️ `contpaqi.account_rules` | 21 filas, **ninguna utilizable** (2 `derivada`, las dos `no_aplica`) |
| ⚠️ Basura de fechas en CB | `finance.bank_movements` tiene 6 movimientos fechados **`0206-02`** y 17 en **`2027-08`**. Nadie los ve |

---

## 5. Las tres cosas que se pueden automatizar, en orden de lo que cuestan

### A — Sin emitir NADA (riesgo cero, sólo lectura, se puede hacer ya)

El dato ya está de los dos lados; lo único que falta es **comparar y publicar**.

1. **Semáforo de cierre contable** — una pantalla que diga, por mes × familia, *qué ya está
   asentado y qué no*. Hoy nadie tiene eso: el hueco de septiembre se encontró con una consulta,
   no con un tablero. Fuente: `gl_polizas` contra el calendario de familias de §3.
2. **Cuadre Kepler ↔ ContPAQi por renglón** — `201` contra `2120*`, `102` contra `1020*`,
   `401-*` contra `401/403`, usando los diccionarios de §2. Lo que no case es, literalmente, la
   lista de pendientes de la contadora.
3. **Detector de rezago de asociación de CFDI** — ya hay señal (`fiscal.cfdis.aso_contabilidad`)
   y ya hay bandeja (`finance.findings`, Maat). Falta la regla.

⭐ Estas tres **no dependen del contador, ni del SDK, ni de que ContPAQi acepte un archivo**.

### B — Emitiendo el TXT (la ida), por orden de rendimiento

El orden correcto **no** es por monto: es por *renglones tecleados ÷ dificultad del mapa*.

| Orden | Familia | Renglones/mes | Por qué va ahí |
|---|---|---:|---|
| 1 | **Comisiones bancarias** | ~1,532 | Mapa **ya resuelto** (18/20 cuentas), una cuenta de gasto, importe chico → si sale mal, el daño es mínimo. **Es el ensayo ideal** |
| 2 | **Libro de compras** | ~410 | El módulo **ya está construido y probado** (LC.9–LC.16, 4 puertas anti-duplicado). Y hay un mes pendiente |
| 3 | **Traspasos entre cuentas** | ~369 | Las dos piernas son cuentas de banco mapeadas; CB ya valida que cuadre |
| 4 | **Pago de gasto** | ~2,722 | `poliza-egreso.ts` ya existe. Depende de las **reglas por categoría** (§6) |
| 5 | **Cobranza + venta diaria** | ~6,050 | El más grande, y el que más mapa necesita (cuentas por sucursal × tasa) |

### C — Lo que no depende de nosotros

- **Nómina** (~706 renglones/mes): Fase RH / Mega Talento. Hasta que exista, se declara.
- **`otros`** (~492/mes): hay que abrirlo antes de prometer nada.

---

## 6. Los tres candados, y cuál es de verdad

1. ⛔ **Nunca se ha importado un TXT nuestro.** El formato ya está validado contra una
   exportación real y contra el propio esquema de ContPAQi (`[CP.8.26]`/`[CP.8.28]`), pero *que
   el token vuelva* sigue siendo una **hipótesis con mecanismo**, no un hecho. **Se cierra con un
   clic de la contadora** sobre los dos archivos de prueba de `[CP.8.24]`
   ([runbook](../RUNBOOKS/CONTPAQI_PRUEBA_IMPORTACION.md)). **Es el único candado que bloquea a
   los cinco renglones de §5-B, y no cuesta código.**
2. ⚠️ **El mapa firmado (E3).** Pero **sólo lo necesitan las familias 4 y 5**: bancos y
   proveedores ya están derivados, y las cuentas de ventas/clientes por sucursal se pueden
   proponer desde `contpaqi_accounts` para que ella sólo confirme.
3. ⛔ **La regla de oro no se toca:** ADR-040 — ContPAQi es el SoR, **no le escribimos a la base**,
   y **el motor arma, la contadora decide**. Nada de esto cierra un libro solo.

---

## 7. Lo que recomiendo hacer, y en qué orden

1. **Pedir el clic** (archivos A y B de `[CP.8.24]` + la bitácora `.xls`). Sin eso, §5-B entero
   es teoría. Cuesta minutos de una persona.
2. **Construir §5-A mientras tanto** — rinde solo, no espera a nadie, y el semáforo de cierre es
   lo que habría gritado el hueco de septiembre.
3. **Estrenar la ida con comisiones bancarias**, no con lo grande.
4. **Emitir el libro de compras de septiembre** con el módulo que ya existe.
5. Recién entonces, el mapa de ventas/clientes con la contadora.

### Definición de TERMINADO (hereda `[CP.8]` §5, ADR-056)

Una familia está automatizada cuando, **medido**: el evento recorre `armada → entregada →
aplicada` **sin que nadie teclee el resultado**; reenviarla **no duplica** (probado a propósito);
un asiento descuadrado **se rechaza** (probado a propósito); y lo que no se pudo verificar sale
como `no verificado` **con motivo**, nunca como `aplicada`.

⛔ **No cuenta como terminado:** *"el TXT se generó"*.

---

## 8. Barrido por área operativa (lo que §1–§7 NO cubría)

⚠️ Lo anterior mide **la carga de trabajo del contador**. Esta sección contesta la otra mitad:
*¿qué le sirve a cada área tener las pólizas?* Medido sobre el catálogo completo (8,811 cuentas)
y la balanza 2026.

### 8.1 ⛔⛔ El hallazgo que define el límite: la contabilidad NO lleva inventario

Buscadas las palabras `INVENTARIO`, `MERCANC`, `ALMACEN` y `COSTO` en las 8,811 cuentas: los
**únicos dos aciertos son un proveedor** llamado `ALMACENADORA Y MAQUILA`. No hay cuenta de
inventarios, no hay costo de ventas, y el activo fijo entero de 2026 es **una** cuenta
(`1290000000 EQUIPO DE REPARTO`, $409,828).

> **Se lleva por método analítico: compras por proveedor (`5010`/`5020`/`5050`…), no COGS.**

Consecuencias, que conviene decir antes de que alguien las prometa:

- ⛔ **Almacén / Inventario no tiene — ni va a tener — árbitro contable.** El descuadre de
  [`FASE_IC`](FASE_IC_INVENTARIO_CONTINUO.md) ($6.6 M) y el margen de
  [`FASE_MR`](FASE_MR_MOTOR_RENTABILIDAD.md) **no se pueden cuadrar contra libros**. No es un
  hueco que se llene: es una propiedad del método contable.
- ⛔ **Logística tampoco.** Los costos de flota viven revueltos en `5200` (gastos, 107 cuentas);
  la contabilidad **no segmenta por vehículo ni por guía**. El valor de flota sigue sin testigo fiscal.
- ⭐ Y explica el *gap fiscal-vs-operación* de `[CP.4]`: no es un error, es que miden cosas
  distintas.

### 8.2 Dónde SÍ hay valor, por área

| Área | Qué traen las pólizas (medido 2026) | Qué habilita, que hoy no existe |
|---|---|---|
| **Compras / CxP** | `2120` **158 cuentas de proveedor**, $590 M · compras por tercero `5010`+`5020`+`5050`… $362 M | **Árbitro de la deuda por tercero.** [`FASE_ECA`](FASE_ECA_ESTADO_CUENTA_ACREEDORES.md) ya chocó Kepler $138.8 M vs ContPAQi $79.4 M **sin poder arbitrarlo**: el mapa de `[CP.8.20]` lo vuelve comparable proveedor por proveedor |
| **Ventas** | `4010` 0% + `4030` c/IVA — **24 cuentas con movimiento, por sucursal × canal × tasa**. Sep-2026: **$43,332,893** | El **único testigo fiscal** del sell-out, y al grano que importa (SUC / TLMKT / RUTA). ⚠️ `RUTA 23` reporta **$12,452 en el mes**: o la venta en ruta casi no se factura, o no está donde creemos |
| **Cobranza / CxC** | `103*` clientes por sucursal y tasa: saldo al cierre de sep **$27.4 M** | ⚠️ Nuestra cartera viva dice **$64.7 M** (1,388 clientes, medido hoy 09:38). **2.4× de diferencia, sin arbitrar.** No afirmo cuál está bien — afirmo que nadie lo está mirando |
| **Finanzas / Tesorería** | `1020` 18 bancos, $1,395 M, 45,151 renglones · `2140` créditos 21 ctas $119.8 M · `5500` intereses $2.8 M | Ya cubierto por CB/ECA. El aporte nuevo es la **deuda bancaria**, que sólo vive aquí |
| **Fiscal** | `1060` IVA acreditable $15.1 M · `2160` IVA trasladado $16.1 M · `2190` IEPS $22.6 M · `1470` retenciones $69.1 M | Cuadre de IVA/IEPS contra lo que el CFDI declara — [`FASE_LC`](FASE_LC_LIBRO_DE_COMPRAS.md) ya encontró $69,587.97 de IEPS por cuota mal capturado |
| **RH / Nómina** | `2150` sueldos por pagar **13 cuentas por sucursal**, $32.9 M · `2110` retenciones · 2 % sobre nómina en `5200` | Costo laboral por sucursal, que hoy no existe en la Suite. Depende de [`FASE_RH`](FASE_RH_MIGRACION_MEGA_TALENTO.md) |
| **Almacén / Inventario** | ⛔ **nada** (§8.1) | — |
| **Logística** | ⛔ casi nada (§8.1) | — |

### 8.3 ⛔⛔ Y al barrer por área apareció el costo real del mes que falta

El hueco de septiembre (§4) no es un trámite atrasado. Medido en la balanza:

| Mes | Pagos a proveedor (`2120` cargos) | Compras (`2120` abonos) | Saldo fin |
|---|---:|---:|---:|
| 2026-07 | $33.6 M | $33.8 M | $95.5 M |
| 2026-08 | $30.5 M | $40.9 M | $109.9 M |
| **2026-09** | **$30.3 M** | **$0** | **$51.7 M** |

> **En septiembre se pagaron $30.3 M a proveedores y se registraron CERO compras.** El pasivo
> cayó $58.2 M sin que nadie comprara menos, y `501`–`508` bajó de $45.9 M a $10.9 M.

⭐ **O sea: el balance de septiembre está mal por ~$40 M de pasivo y ~$35 M de costo**, y la causa
es exactamente la póliza que el módulo de [`FASE_LC`](FASE_LC_LIBRO_DE_COMPRAS.md) ya sabe
generar. **Ése es el caso de negocio de §5-A punto 1** — un semáforo de cierre lo habría gritado
el 1 de octubre; se encontró el 10, y por casualidad.

---

## ⭐ PLAN DE IMPLEMENTACIÓN

> **ADR-088 propuesto.** *La contabilidad no se construye: se TRADUCE. Kepler ya asienta cada
> documento; ContPAQi es el SoR fiscal; la Suite traduce de un catálogo al otro, y lo que no
> tiene mapa se DECLARA, nunca se arma con una cuenta inventada.* Hereda ADR-040 (nunca
> escribimos a la base de ContPAQi) y ADR-056 (lo que no se pudo medir se declara).

## 9. Lo que YA existe y no se vuelve a construir

⭐ Medido en el repo antes de planear nada. **Casi todo el puente está escrito; lo que falta es
estrenarlo.**

| Pieza | Dónde | Estado |
|---|---|---|
| Armador de egreso (puro, 33 ✓) | `libs/finance/.../contpaqi/poliza-egreso.ts` | ✅ |
| Armador por lote + servicio | `contpaqi-armado.service.ts` | ✅ (hoy **rechaza todo**, con motivo) |
| Motor del cuadre (token vs importe, 35 ✓) | `contpaqi/cuadre.engine.ts` + `contpaqi-cuadre.service.ts` | ✅ |
| Sink de archivo (42 ✓, devuelve `entregada`, nunca `aplicada`) | `txt-sink.adapter.ts` | ✅ |
| Emisor del TXT + renglones `AD` (UUID) | `purchase-book/poliza-txt.ts` | ✅ validado byte a byte |
| Bandeja del puente (API + pantalla) | `contpaqi-bridge.controller.ts` · `/contabilidad/contpaqi-puente` | ✅ en prod |
| Permisos `FISCAL_CONTPAQI_BRIDGE_VER/_GESTIONAR` | | ✅ **ya repartidos** |
| Módulo completo del Libro de Compras (20 endpoints, 4 puertas anti-duplicado) | `libs/finance/.../purchase-book/` | ✅ |
| Diccionarios | `bank_accounts.contpaqi_cuenta` 18/20 · `supplier_accounts` 421 · `contpaqi_accounts` 8,811 | ✅ |
| Carriles de vuelta (@1 min, @2 h) | `ops/vl/crontab.feeds` | 🟢 corriendo |

⛔ **Y lo que NO existe, medido:** `contpaqi.poliza_exports` **0 filas** · `account_rules`
**0 utilizables** · `finance.purchase_book_runs` **3 corridas, ninguna `entregada`**.

> ⛔⛔ **Corrección que cambia la ruta crítica:** yo había supuesto que el TXT del libro de
> compras *"ya se entrega a mano"*. **Es falso.** Las 3 corridas del módulo están en `generado` o
> `borrador`, ninguna `entregada`, y no hay corrida de ago ni de sep. El TXT que la contadora sí
> usa sale de **su Excel**, no de nosotros. → `[CPA.3]` (el clic) **también bloquea al libro de
> compras**, no sólo a los egresos.

---

## 10. Los sprints

Estados: ⬜ TODO · 🔨 EN CÓDIGO · 🧪 PROBADO · 🚀 PROD · ✅ CERRADO.

### Bloque A — rinde sin depender de nadie (sólo lectura, riesgo cero)

#### `[CPA.0]` Semáforo de cierre contable 🚀 LAS 2 MIGRACIONES EN PROD 2026-10-10
**Por qué primero:** es lo único que habría gritado el hueco de septiembre el día 1. No espera al
contador, ni al SDK, ni a que ContPAQi acepte nada.

> **Entregado (sin aplicar a prod):** vista `analytics.v_contpaqi_cierre_mensual`
> (mig `20261010100305`) · umbrales en `analytics.kpi_thresholds` (mig `20261010101128`) ·
> índice cubriente de `fiscal.cfdis` (mig `20261010101129`, **fuera de horario**) ·
> `ContpaqiCierreService` + `GET /contabilidad/contpaqi/cierre` · pantalla `/contabilidad/cierre`
> con su pestaña y su nodo en el árbol · candado `test-newdb-contpaqi-cierre.js` en la regresión.
>
> **La regla vive en `cierre.engine.ts`, pura** (mismo reparto que `cuadre.engine.ts` de
> `[CP.8.10]`), y el componente exporta las suyas (`faltantesDe`, `peorDeCerrados`, …) como hizo
> `[CP.8.33]`: lo que puede mentir con un número se prueba con funciones, no montando un
> componente.
>
> **Medido contra prod hoy:** la vista da **110 filas** (22 meses × 5 familias); la forma
> optimizada contra la directa, **0 diferencias** y de 1,150 ms a **938 ms**; el candado de base
> corre **4 ✔ · 0 ✘ · 7 ◻ NO MEDIDO** (los 7 son lo que no se puede medir hasta aplicar las
> migraciones — se declaran, no se dan por buenos). **Candados de regla: engine 20/20 · pantalla
> 16/16 · guards + contabilidad 67/67 · contracts/authz 79/79**, con prueba negativa en cada
> regla.
>
> ⛔ **Dos afirmaciones mías que los candados desmintieron**, corregidas en el código y no
> escondidas: (1) escribí que comparar umbrales en **texto** "miente" — es falso en este camino,
> JavaScript coacciona cuando el otro lado es número, y lo que de verdad protege es que el engine
> numere la **cobertura**; (2) recorrí `AUTHZ_TREE` como lista plana y tiene **dos niveles**
> (`projects → modules`), con lo que tres aserciones decían "el nodo no existe" sobre algo que sí
> estaba.
>
> ⛔ **Dos rojos AJENOS, encontrados al correr las suites vecinas:** `authz-selection` pasó de 18
> a **19 pantallas** —efecto **correcto** de reusar `FISCAL_CONTAB_VER` en vez de estrenar
> permiso, y la lista crece **enumerando** la pantalla, no subiendo un contador—; y
> **`landing-guards` llevaba días rojo en `main`** por `[CP.8.32]`/`[CP.8.33]`
> (`FISCAL_CONTPAQI_BRIDGE_GESTIONAR` abre el módulo en el árbol y la ruta sólo acepta `_VER`),
> declarado ahora en `DEUDA` con motivo, que es lo que ese spec pide.
>
> 🚀 **EN PROD 2026-10-10 — batches 879 y 880.** Aplicadas una por una con
> `apply-one-migration-prod.js` dentro del pod `api` de k3s, con identidad de clúster verificada
> (`7688376744939610156`) y **pre-vuelo desde el pod de Postgres**, no desde `edgar`: el runbook
> avisa que desde ese rol el `query` de las demás sesiones viene en blanco y se lee como *"no hay
> nada corriendo"*. Salió limpio y el rollout estaba terminado. 0.1 s cada una.
>
> **El candado contra prod: 21 ✔ · 0 ✘ · 1 ◻ NO MEDIDO.** Lo verificado en vivo: la vista ve
> `(2026-09, compras)` con 0 renglones y $0 mientras el `GROUP BY` no la ve; señal + provisional
> **cuadra con la balanza al peso** en 12 pares; las 231 pólizas futuras quedan fuera de la señal
> y `16,007,700 + provisional = 52,813,192` al centavo; los 5 umbrales con procedencia,
> `manual_lock` y escalando a una silla con gente; `security_invoker` puesto y un tenant falso
> devolviendo cero.
>
> ⛔ **Y una cifra mía que la medición en prod corrigió:** yo había declarado **938 ms**. La vista
> ya creada mide **833–1,261 ms** (el 938 era la consulta cruda, sin la indirección de la vista
> ni el filtro del consumidor). Desglose medido en prod: testigo CFDI **~400 ms** · señal
> ~130 ms · testigo banco ~70 ms · el resto, armado y mediana.
> ⚠️ **Eso cambia lo que el índice puede prometer:** quitar los ~400 ms del `Seq Scan` deja la
> vista en **~450–500 ms**, o sea **al borde del gate, no cómodamente debajo**. Se vuelve a medir
> con el índice puesto; si no alcanza, el siguiente candidato es el armado, no el testigo.
>
> ⛔⛔ **EL ÍNDICE SE APLICÓ Y NO SIRVIÓ — y el defecto es mío.** Verificado el 2026-10-10 con el
> índice ya en prod (`indisvalid`, 6,320 kB): el testigo CFDI sigue en **436–567 ms** y la vista
> en **888–1,330 ms**. El plan sigue eligiendo `Seq Scan`, mismos 58,900 buffers.
>
> La causa está en la definición que quedó grabada:
> `WHERE (fecha >= '2024-12-31 18:00:00-06'::timestamp with time zone)`.
> ⭐ **`fiscal.cfdis.fecha` es `timestamptz`, no `date`**, y yo escribí el predicado parcial con un
> literal `DATE '2025-01-01'`. Para usar un índice parcial, Postgres tiene que **demostrar** que
> el filtro de la consulta implica el predicado del índice; comparar `timestamptz` contra `date`
> depende del `TimeZone` de la sesión, que no es inmutable, así que **no puede demostrarlo** y
> descarta el índice. No hay error, no hay aviso: simplemente nunca se usa.
>
> ⚠️ Y confirma que **el índice no era el único costo**: forzando `enable_seqscan=off` el
> planificador toma *otro* índice y baja a **316 ms**, no a decenas. O sea que aun arreglado, el
> gate de 500 ms **no está garantizado** — había que medirlo, no suponerlo (era justo lo que esta
> ficha declaraba como "al borde, no cómodamente debajo").
>
> ### ✅ ARREGLADO 2026-10-10 — y no era el índice, era el literal de la vista
>
> Otra sesión ya había corregido el predicado del índice para que **se pudiera crear**
> (`8edb4f070`: `DATE` → `TIMESTAMPTZ`, porque un índice parcial exige predicado inmutable). Eso
> resolvió la creación; lo que yo medí es otra cosa: **creado y válido, el planificador seguía sin
> elegirlo.**
>
> La causa estaba **del lado de la consulta**: la vista filtraba `fecha >= DATE '2025-01-01'`
> contra un índice parcial en `timestamptz`. Postgres tiene que **demostrar** que el filtro
> implica el predicado, y la conversión `date → timestamptz` depende del GUC `TimeZone` (STABLE,
> no constante al planear): no lo puede probar y descarta el índice **en silencio**.
>
> | Literal en la vista | Plan | Tiempo |
> |---|---|---:|
> | `DATE '2025-01-01'` | `Seq Scan`, 58,900 buffers | **538.7 ms** |
> | `TIMESTAMPTZ '2025-01-01 00:00:00+00'` | **`Index Only Scan`** | **109.5 ms** |
>
> 🚀 **Migración `20261010120742` en prod (batch 882)**, un `CREATE OR REPLACE VIEW` de 0.2 s con
> `security_invoker` y el `GRANT` re-aplicados (ADR-057). Sólo se tocó el testigo de CFDI: el de
> `bank_movements` sigue con `DATE` **a propósito**, porque `movement_date` **es** `date` y ahí no
> hay conversión que probar.
>
> **La vista pasó de 888–1,330 ms a 548–680 ms.** Desglose medido con el índice ya en uso:
> testigo CFDI 115 · señal 110 · testigo banco 61 · meses 20 · futuras 5 = **~320 ms de partes,
> contra 548 de la vista entera**.
> ⚠️ **Sigue arriba del gate de 500 ms, y se declara.** Lo que falta **no es otra fuente lenta:
> es el ARMADO** (el `CROSS JOIN` mes × familia, la base materializada y la mediana). Quien lo
> persiga, que empiece por ahí — está escrito en el candado para que no haya que re-descubrirlo.
>
> ⛔⛔ **La lección, que vale más que los 430 ms:** el candado preguntaba si el índice **existía**.
> Existía, era válido, pesaba 6,320 kB — y no servía para nada. **Un gate sobre un índice tiene
> que mirar el PLAN, no el catálogo.** Ahora lo hace, y falla si alguien vuelve a romper la
> implicación. ⚠️ Y el `NO MEDIDO` del gate **ya había envejecido**: culpaba a un índice que
> faltaba cuando el índice ya estaba en uso. Una causa escrita a mano caduca sin avisar.
>
> **`[PGP.228]` (2026-11-30): el testigo de Ventas cambió de definición, y el Index Only Scan se dejó a propósito.**
> Sumaba todas las emitidas; desde el 27-oct la carga trae la nómina (tipo N) y la cobertura de 2026 bajó de ~0.90 a
> ~0.87 sin que nadie tocara la vista (la banda de arriba se midió el 10-oct, antes de esa carga). Ahora es la factura
> de venta: tipo I, del 612, no cancelada (anexo NF de PGP §11). Cobertura 2026 0.8537–0.8998 → 0.8979–0.9355; ningún
> mes cambia de estado. Esas tres columnas no están en el `INCLUDE`: el testigo lee el heap y la vista pasa de 662–924 ms
> a 972–1,096 ms (la pantalla lee la matvista). El candado del plan medía una copia de la consulta vieja; ahora toma el
> filtro de la migración y exige índice sin `Seq Scan`. Recuperar el Index Only Scan es un índice con esas columnas.
>
> ~~**El arreglo:** una migración nueva que lo recree **sin predicado parcial**~~
> (`(tenant_id, fecha) INCLUDE (rol, total)`, ~26 MB estimados sobre 428,626 filas), o con el
> predicado escrito como `timestamptz`. Y el candado tiene que dejar de preguntar si el índice
> *existe* y empezar a preguntar si el plan **lo usa** — un índice que nadie elige se ve igual
> que uno que no está.
>
> ⚠️ **Falta:** rehacer el índice (`20261010101129` ya está aplicado, pero inútil) · `git push` +
> redeploy api+view (hoy prod tiene la vista pero **no el endpoint ni la pantalla**) · validación
> visual. **Sin permiso nuevo → sin re-login.**
>
> ⛔⛔ **Y el orden NO es libre: el índice va ANTES del push, o se congelan los despliegues de
> TODOS.** Medido el 2026-10-10 contra el script, no contra la doc. `auto-deploy.sh` ya no frena
> por cualquier migración pendiente (`[CD.1]` lo volvió discriminante): pregunta si el código que
> se despliega **nombra** los objetos que la migración crea. Pero `compuerta-migraciones.sh`
> extrae objetos de `CREATE TABLE|SCHEMA|VIEW|MATERIALIZED VIEW`, `ALTER TABLE`, `ADD COLUMN` y
> del builder de knex — **`CREATE INDEX` no está en la lista**. Corridos sus cinco patrones sobre
> `20261010101129`: **cero objetos**, y la línea 318 del script dice
> `NO_MEDIDO hay migraciones de las que no se pudo extraer ningun objeto` → `exit 1`.
>
> ⭐ El sesgo del freno es correcto —no adivinar es ADR-056—; lo que está incompleto es el
> extractor. Dos salidas, y la primera es la barata: **aplicar el índice antes de empujar**. La
> segunda, para que no vuelva a pasarle a nadie: **enseñarle `CREATE INDEX` al extractor**, que
> hoy manda a `NO_MEDIDO` a toda una familia de migraciones legítimas.
>
> ⛔ **Procedencia rota, declarada:** los 14 archivos de `[CPA.0]` **no están en un commit
> propio**. Viajaron dentro de `a048f617b test([CP.8.35])`, de otra sesión, porque yo los había
> dejado en el índice —que es **compartido por ~10 sesiones**— y esa sesión commiteó sin
> pathspec. Nada se perdió; lo que se perdió es poder encontrarlos por `git log` buscando la
> fase. **No se amenda** (hay commits encima y rompería a las otras sesiones).
> ⭐ La lección, ya en la memoria del proyecto: `git commit -- <rutas>` lee del **worktree** y
> no necesita `git add`; **stagear no agrega seguridad, sólo abre la ventana** en la que otro
> te barre.

- Vista `analytics.v_contpaqi_cierre_mensual` — **derivada** de `gl_polizas` +
  `contpaqi_ledger_monthly` (`derive-no-copy`, sin importer). Grano: `(anio_mes × familia)` con
  las 9 familias de §3.
- **CINCO estados, no tres** (ADR-056): `asentado` · `parcial` · `ausente` · `sin_medir` ·
  `no_aplica`. ⛔ Un mes sin medición **no sale verde**.
- Detector duro, ya medido: familia compras = `2120` con `cargos > 0` **y** `abonos = 0` →
  `ausente`. Reproduce jul/ago `asentado` y sep `ausente` sin tocar un parámetro.
- Pantalla: pestaña **Cierre** en `/contabilidad` (`contabilidad-tabs.ts`), permiso
  `FISCAL_CONTAB_VER` — **ya repartido, sin migración de permisos, sin re-login**.
- **Candado** `test-newdb-contpaqi-cierre.js`: jul/ago `asentado`, sep `ausente`, y **mutación a
  rojo** apagando el detector (si sep sale verde, el test falla).
- ⚠️ No lleva latido propio: es una vista. La frescura la declara `feed_contpaqi` vía
  `cron_runs`, y **se publica en pantalla** (si el carril está caído, el semáforo lo dice).

#### `[CPA.1]` Cuadre Kepler ↔ ContPAQi por rubro ⬜
- Vista `analytics.v_gl_cuadre_mensual`: `201`↔`2120*` · `102`↔`1020*` · `401-*`↔`401/403` ·
  `511`↔`501/502/505…`, usando los diccionarios de §2.
- Cada fila publica **`cobertura_mapa`** junto al número. ⛔ Lo que no tiene mapa sale
  `no_comparable` **con motivo**, nunca cero (`[CE.8]`: declarar «no se puede medir» lo que sí se
  puede es la falla simétrica de dibujar un cero).
- **Prueba negativa:** quitarle una cuenta al crosswalk tiene que mover la cobertura y marcar esa
  fila, no cambiar el total en silencio.

#### `[CPA.2]` Arbitrar la cartera: $27.4 M vs $64.7 M ⬜
- **No es construir: es medir y declarar.** Comparar `103*` por sucursal contra
  `analytics.customer_receivables` agregado por sucursal, con las diferencias **nombradas**
  (corte distinto, clientes de contado, documentos no facturados, septiembre incompleto).
- ⭐ Entregable válido: *"la contabilidad está bien y nuestra cartera infla"*. Lo que no es válido
  es publicar los dos números sin decir cuál manda.
- Hereda la regla de [`VERDAD_ABSOLUTA`](../../VERDAD_ABSOLUTA.md): el hueco se declara con
  **nombre y monto**.

#### `[CPA.0.1]` ⛔ Auditoría adversaria del semáforo: dos formas en que todavía puede mentir ⬜

Medido contra prod el 2026-10-10, preguntándole a la vista **cómo podría engañar**, no si funciona.

**⛔ Hueco 1 — un mes posteado DOS VECES se ve sano.** `direction` es `higher_is_better` en las
cinco familias, así que `clasificarKpi` sólo mira el piso: **una cobertura de 2.0 sale `ok`**. Si
la póliza de compras de un mes se asentara duplicada —el riesgo exacto contra el que el Libro de
Compras tiene cuatro puertas— la cobertura treparía y el tablero diría **verde**.
*Medido hoy: la máxima cobertura de un mes cerrado es **1.3868** (gastos, 91 celdas), así que
**hoy no ocurre**. Pero el diseño no lo vería.* ⚠️ Y no se arregla poniendo `lower_is_better`: eso
rompe la detección de ausencia, que es para lo que existe. Hace falta **declarar lo alto aparte**,
no invertir el criterio.

**⛔ Hueco 2 — la mediana puede descansar en UN solo mes, y la vista no dice cuántos.** Para
`gastos` y `nomina` el patrón de comparación es la mediana de los 6 meses previos, pero sólo se
cuentan los meses con renglones. Medido: `2025-02 gastos` y `2025-02 nomina` la calculan con
**1 mes**; `2025-03`, con 2. Un veredicto sobre n=1 se publica **idéntico** a uno sobre n=6.
Es la misma lección de `[CP.8.20]`: *pureza perfecta sobre n=1 no es certeza.*

**✅ Lo que la auditoría sí confirmó que funciona:** `bancos` **no tiene testigo en ningún mes de
2025** —`finance.bank_movements` arranca en 2026-01— y la vista lo publica como `sin_medir` con
señal de $120–215 M al lado, **no como cero ni como verde**. El tercer estado de ADR-056 está
haciendo su trabajo sobre datos reales. Y cero incoherencias entre `senal` y `senal_renglones`.

**El arreglo propuesto** (una migración de vista + engine + pantalla + candado): publicar
`mediana_meses` y un `cobertura_alta` que marque lo que se despega por arriba, para que un mes
duplicado y un mes sano **dejen de verse igual**.

#### `[CPA.0.2]` ✅ El gate de 500 ms, cerrado — y el candado medía lo que no era

**⛔ El número que yo venía publicando estaba mal.** Medido el 2026-10-12 sobre 9 corridas: el
`count(*)` que el candado cronometraba daba **563 ms**, y **la consulta real del servicio**
—`SELECT *` de 13 meses con `ORDER BY`, que es lo que corre la pantalla— daba **900–1,291 ms,
mediana 1,078**. Casi el doble. *Medir una consulta parecida es no medir.*

**Y el candado además elegía su mejor tiro:** `Math.min` de 3 corridas. Con 8 de 10 bajo 500 y 2
arriba, reportaba *"477 ms, cumple"*. Ahora manda la **mediana** y el p90 se publica al lado.

**Dos optimizaciones de SQL probadas y DESCARTADAS** (las dos con paridad verificada, por eso se
pudieron descartar sin miedo):

| Intento | Resultado |
|---|---|
| Filtro de cuentas por **rangos** para que entre `ix_gll_cuenta` | El índice **se usa** (Bitmap Heap Scan) y el tiempo **no cambia**: 123 vs 124 ms |
| **Reformular la señal** sacando el `LEFT JOIN` de 141,914 líneas contra 231 pólizas futuras | Aislada es más rápida (193 vs 244 ms) ⛔ **y dentro de la vista es PEOR: 643 vs 563**. Al referenciarse dos veces, `fam_de` se materializa |

⭐⭐ *Una optimización medida en aislamiento miente sobre el conjunto.* La segunda daba **110
filas idénticas, 0 diferencias** — y aun así se tiró.

**La solución es el patrón que el repo ya tenía:** `analytics.mv_contpaqi_cierre_mensual`
(mig `20261012081551`, **prod batch 885**), que es `SELECT *` de la vista —**la definición sigue
viviendo en un solo lugar**— más el carril `refresh-cierre-matview.js` **@15 min** con latido de
entrega y umbral en `CRON_JOBS`.

> **889 ms → 3 ms** en la consulta real. Ejercitado en el pod: refresca 110 filas en **423 ms**,
> y el latido quedó en `ok · 110 filas`.

⚠️ **Dos frescuras, y las dos se publican:** `data_as_of` (cuándo llegó la última póliza, @1 min)
y `refrescado_en` (cuándo se recalculó el veredicto, @15 min). Publicar sólo la primera diría
«al minuto» sobre un cálculo de ayer. `composeFreshness` se queda con el **peor** eslabón.

⚠️ **Postgres NO aplica RLS a una matvista** (`[C.1]`): el `tenant_id` viaja en la llave y el
servicio **filtra explícito**. Si eso se olvida, un tenant ve los libros de otro.

⛔ **Prueba negativa nueva:** el candado compara matvista contra vista **fila por fila**. Un
refresh que dejó de correr sirve un veredicto viejo **sin dar un solo error**, y en un semáforo de
cierre eso se lee como «todo asentado».

**Candado: 29 ✔ · 0 ✘ · 0 ◻ NO MEDIDO.**

### Bloque B — la dependencia humana (cero código)

#### `[CPA.3]` El clic ⬜ ⛔⛔ RUTA CRÍTICA DE TODO EL BLOQUE C
- Archivos **A** y **B** de `[CP.8.24]` (`database/scripts/generar-prueba-contpaqi.js`), importar
  con **`Cargar sin Afectar`** marcado, y guardar la **bitácora `.xls`** que ContPAQi escribe
  sola. Hoja: [`CONTPAQI_PRUEBA_IMPORTACION`](../RUNBOOKS/CONTPAQI_PRUEBA_IMPORTACION.md).
- **Qué contesta:** si el `SEP` del layout es el correcto, y si el token vuelve por el carril
  @1 min. Hoy las dos son **hipótesis con mecanismo**, no hechos.
- Cuesta minutos de una persona y **no cuesta código**.

#### `[CPA.4]` El mapa firmado (media hora del contador) ⬜
- Sólo lo necesitan **gasto** (`[CPA.8]`) y **ventas/clientes** (`[CPA.9]`). Bancos y proveedores
  ya están derivados.
- La Suite **propone** desde `contpaqi_accounts` (8,811) y el contador **confirma**; no se le pide
  que escriba de cero.
- Entregable: filas en `contpaqi.account_rules` con `estado='aprobada'` y `aprobada_por` lleno.

### Bloque C — la ida, en orden de rendimiento (renglones ÷ dificultad del mapa)

#### `[CPA.5]` Septiembre: el libro de compras que falta 🔍 MEDIDO 2026-10-10 — no es lo que yo creía

> ⛔⛔ **El plan decía "usar el módulo tal cual". No se puede: el módulo se niega, y tiene razón.**
> Reproducidas sus reglas contra prod (sólo lectura), septiembre-2026 da **1,068 CFDIs recibidas
> tipo I**, de los cuales 86 ya están en póliza y **982 entrarían**. Pero el botón de generar sale
> apagado por **618 facturas de 117 RFCs que no tienen cuenta de proveedor** en el mapa que LC
> usa (`finance.gl_supplier_accounts`, 901 RFCs).
>
> **Dos hipótesis mías, las dos REFUTADAS midiendo** (por eso se miden):
>  1. *"`analytics.contpaqi_suppliers` tiene 3,375 RFCs y cubre 110 de los 117"* — cubre los
>     nombres, **no la cuenta**. Probé que su `codigo` fuera el sufijo contable: **0 de 902
>     coinciden** (código `666` ↔ sufijo `0005272`). Son numeraciones distintas.
>  2. *"lo cubre `contpaqi.supplier_accounts` de `[CP.8.20]`"* — cubre **3 de 117**.
>
> Derivando por nombre exacto contra las **8,811 cuentas** de ContPAQi: **3 más**. Quedan **114
> RFCs ($5,093,917) que de verdad NO tienen cuenta `2120` en ContPAQi.**
>
> ⭐⭐ **Y al mirar QUIÉNES son, el problema cambia de naturaleza:** IMSS ($1,339,780),
> INFONAVIT, BBVA, una gasolinera con **181 facturas en el mes**, una arrendadora, traslado de
> valores. **No son proveedores de mercancía: son GASTO.** No tienen cuenta `2120` porque no les
> toca una — la contabilidad los asienta por el otro camino, las ~375 pólizas mensuales de
> `PAGO …` que §3 ya había contado como una familia **aparte**.
>
> → **El bloqueo no es un mapa incompleto: es que LC toma TODO CFDI recibido tipo I y espera que
> cada emisor sea un proveedor de mercancía.** Mezcla las dos familias que `[CPA.0]` separa.
>
> **Lo que sí está listo:** las **450 facturas con mapa suman $38,229,166** — el libro de
> septiembre está **88 % completo por valor**; lo bloqueado son $5.2 M (12 %) en una cola larga.
>
> ### ⭐⭐ La lista para la contadora: **9 RFCs, no 117**
>
> El diagnóstico se confirmó con un **testigo estructural**, no con una corazonada sobre el
> nombre: para cada RFC se miró **a qué cuenta ató ContPAQi sus CFDIs** alguna vez
> (`gl_poliza_lines.cfdi_uuid`). Resultado sobre los 117:
>
> | | RFCs | Importe sep |
> |---|---:|---:|
> | **GASTO** — ContPAQi los ató a `5xxx`/`21xx`/`147`/`106`/`102`, **nunca** a `501/502/2120` | **108** | **$4,616,189** |
> | **MERCANCÍA** — ya atados a `501/502/2120` | 2 | $37,332 |
> | Sin evidencia — ningún CFDI suyo atado jamás | 7 | $569,268 |
>
> ⭐ **El 88 % de lo bloqueado es gasto que no le toca estar en el libro de compras.** El ejemplo
> que lo dice solo: una gasolinera con **181 facturas en septiembre y 2,174 en el año**, cuyos
> CFDIs ContPAQi ató 1,497 veces a `1020` (bancos) y 499 a `5200` (gastos). Eso no es una compra.
>
> **Y de los 9 que quedan, 3 ni siquiera son trabajo de ella:** ya tienen cuenta `2120` en
> ContPAQi y lo que falta es **agregarlos al mapa de LC** (trabajo nuestro). Los otros 6 son
> $477,729, y cuatro se ven mercancía nueva — dos de ellos, **$431,245 entre los dos, con una
> sola factura cada uno**.
>
> ⚠️ **El clasificador no puede con los 6 restantes y se declara:** sin un solo CFDI atado no hay
> testigo, y ahí entran mezclados tanto mercancía nueva como gasto obvio (hay uno de **$51** de
> publicidad). Esos seis los separa una persona en dos minutos mirando el importe; lo que el
> candado no puede hacer es **adivinarlo**.
>
> ⛔ **La lista con RFCs y nombres NO se commitea** — el repo es público, misma regla que el TXT
> real de `[CP.8]`. Vive fuera de git y se entrega por el canal que corresponda.
>
> **Lo que falta, y de quién es:**
>  · ⛔ **Decisión (contadora + Edgar):** acotar el universo del libro a compras de mercancía, o
>    declarar explícitamente qué RFC de gasto entra. Es criterio contable, no código.
>  · ⚠️ De los 114 hay **unos pocos que sí parecen mercancía nueva** (`DISTRIBUIDORA COLOMBINA DE
>    MEXICO` $242,785 · `DISTRIBUIDORA DE BASICOS DEL CENTRO` $188,460, una factura cada uno): a
>    ésos hay que **darles de alta la cuenta en ContPAQi**, y eso sí desbloquea dinero del libro.
>  · ⛔ **Y ninguna de las dos se puede empezar sin `[CPA.3]`** (el clic): aunque el mes quedara
>    limpio, nunca se ha importado un TXT nuestro.
- **Usar el módulo que ya existe** (`POST /finance/purchase-book/:mes/generar` + `/archivo`), no
  construir nada.
- ⚠️ **El riesgo real es duplicar:** `2120` de sep ya trae $30.3 M de pagos asentados. Las cuatro
  puertas de `[LC.14]`/`[LC.15]` (UUID exacto, importe, `concepto`, CSV del asociador) existen
  justo para esto y **bloquean sin override** en la puerta exacta.
- **Terminado medible:** la balanza de sep pasa de `abonos 2120 = $0` a ~$35–40 M, y el saldo fin
  de $51.7 M a ~$110 M. ⛔ No cuenta *"el TXT se generó"*.
- Depende de `[CPA.3]` sólo para la **verificación**; el archivo se puede preparar antes.

#### `[CPA.6]` Comisiones bancarias — el ensayo de la ida automática ⬜
- ~**1,532 renglones/mes por $383 K/mes**: la familia con más tecleo por peso del libro entero, y
  la de mapa ya resuelto (18/20 cuentas). **Si sale mal, el daño es mínimo** — por eso va primero
  y no lo grande.
- Una póliza por `(cuenta de banco × mes)`, token en `concepto`, el cuadre la asciende sola.
- **Candados obligatorios, con prueba negativa cada uno:** reenviar el mismo evento **no
  duplica** · un asiento descuadrado **se rechaza** · un token que no vuelve queda
  `no_verificado` **con motivo**, jamás `aplicada`.

#### `[CPA.7]` Traspasos entre cuentas ⬜
~369 renglones/mes. Las dos piernas son cuentas de banco ya mapeadas y **CB ya valida TI = TE**,
o sea que el asiento se comprueba contra un invariante que ya existe.

#### `[CPA.8]` Pago de gasto ⬜ *(depende de `[CPA.4]`)*
~2,722 renglones/mes. `poliza-egreso.ts` y el armado por lote ya están; el IVA sale del **hermano
en el banco** (76.8 %, placebo 0.1 %) y el 23.2 % restante se arma con IVA 0 **y motivo escrito**.

#### `[CPA.9]` Cobranza + venta diaria por sucursal ⬜ *(depende de `[CPA.4]`)*
~6,050 renglones/mes — el más grande y el de mapa más caro (cuenta por sucursal × canal × tasa).
Va **al final** a propósito: para cuando llegue, los cuatro anteriores ya probaron el camino.

> **Ficha de la mitad «venta diaria» — escrita el 2026-12-29.** Visto de Francisco a D1–D8 el mismo día.
> ✅ **FIRMADA por Edgar el 2026-12-30: «sí» a D1–D8** (D3 con el ajuste de las dos globales). ⛔ **Sin código hasta que pase
> R0**, y D4, D5 y D8 esperan el visto de Contabilidad. El repo es público: los importes, el
> ejemplo renglón por renglón, los días por revisar y el mapa de cuentas están en el documento privado de la
> ficha, que tiene Francisco. La **cobranza** queda fuera y lleva ficha propia.

1. **Acto:** Contabilidad copia de la Suite la póliza de venta de un día y un punto de venta.
2. **Quién:** la persona de Contabilidad que hoy la captura a mano.
3. **Cuándo:** cada día, cuando ya se timbró la factura global del día anterior.
4. **Tamaño: mediano.** Maneja dinero y corrige un dato que ya lee «Mi cierre». Un solo papel, sin módulo nuevo, no
   escribe en Kepler y no se usa en un evento.
5. **Datos:** `fiscal.cfdis` emitidas, `kepler_ods.kdm1.c43` (canceladas), `analytics.gl_polizas` y
   `gl_poliza_lines` (lo ya capturado), `analytics.contpaqi_accounts`. Todos llegan ya; no hace falta importer.
6. **Heredado:** pantalla `/contabilidad/mi-cierre`, permisos `FISCAL_CONTAB_*`, `dia-del-cfdi.sql.ts` y
   `poliza-txt.ts` (nunca importado de verdad). ⚠️ `mi-cierre.engine.ts` declara como fuente de `venta_diaria` el
   sell-out y los cortes: la medición dice que son los CFDI, y se corrige en R1.
7. **Lo que no resuelve:** ligar los CFDI a la póliza en ContPAQi; Contabilidad lo sigue haciendo aparte.

**La regla, medida en prod (noviembre de 2026, sólo lectura).** Una póliza de diario por día y punto de venta:

| Punto | Facturas | Notas de crédito |
|---|---|---|
| Tienda | mostrador `UD0501` + global `UD0601` | `UA2101` |
| Telemarketing | `UD0801` | `UA2103` |
| Rutas 23 y 25 | series propias (`06-002UD0501`, `06-005UD0501`, `01-005UD0501`) | — |

- **Abonos:** ventas 0 % (`401`), ventas c/IVA (`403`), IVA (`216`) e IEPS (`219`) trasladados, de las facturas.
- **Cargos:** devoluciones 0 % (`406`) y c/IVA (`408`), IVA e IEPS de las notas, y clientes (`103`) por el neto en tres
  cuentas: 0 %, c/IVA (lleva el IVA) e IEPS.
- **Venta c/IVA = IVA ÷ 0.16**; 0 % = total − esa base − IVA − IEPS. ⚠️ `subtotal_iva_16` no casa los días con global.
- **Las canceladas se quitan con Kepler** (`c43 = 'C'`): `estatus_sat` puede seguir en «desconocido».
- **Resultado:** cuadran 298 de 312 pólizas de tienda y telemarketing (95.5 %), 120 de 127 de notas y 9 de 9 de rutas.
  Placebo contra el día siguiente: 0.

| # | Decisión | Recomendación (visto de Francisco, 2026-12-29) |
|---|---|---|
| D1 | ¿Se construye copiar y pegar? | Sí, empezando por Morelia Abastos, que cuadró los 30 días de noviembre |
| D2 | ¿Cómo se escribe después en ContPAQi? | Archivo que Contabilidad importa; si no alcanza, SDK. ⛔ Nunca directo a la base (ADR-040) |
| D3 | ¿Qué días se ofrecen para copiar? | Sólo los completos: global timbrada, cuentas en el mapa y cargos = abonos. Los demás se ven con su motivo. Dos globales con la misma fecha sólo avisan, si no comparten tickets |
| D4 | ¿Canceladas en Kepler que aún no constan ante el SAT? | Fuera de la póliza y listadas junto a ella |
| D5 | ¿El día ya tiene póliza? | No se ofrece copiar; se compara con la calculada y se avisa si parece provisional |
| D6 | ¿Dónde vive? | En «Mi cierre», sin módulo nuevo y con los permisos que existen |
| D7 | ¿Entran las rutas 23 y 25? | Sí, en R2 |
| D8 | ¿La global semanal (`[CSU.GL.6]`, piloto Yurécuaro)? | En la fecha de la global; entre semana, sólo mostrador y «semana abierta» |

D4, D5 y D8 se confirman con Contabilidad antes de construir. ⚠️ D5 choca con el piloto (Edgar, 2026-12-30): la 08 trae
póliza, al parecer provisional, casi todos los días desde el 16-dic, y así R1 casi nunca ofrecería copiar. En R0 se
acuerda con Contabilidad qué se hace con la provisional.

| Rebanada | Entrega | Pasa cuando |
|---|---|---|
| R0 | Prueba de 5 minutos de pegado, mapa de cuentas (`[CPA.4]`) firmado por Contabilidad y acuerdo sobre las provisionales | se sabe dónde pega, el mapa está firmado y D4, D5 y D8 tienen el visto de Contabilidad |
| R1 | Un punto: ver el día, sus facturas y avisos, y copiar | 5 días seguidos usada sin corregir renglones |
| R2 | Los 11 puntos y las 2 rutas | un mes completo contra lo capturado |
| R3 | La misma póliza en archivo importable | `[CPA.3]` sale bien, primero sin afectar saldos |
| R4 | SDK, sólo si el archivo no alcanza | ficha propia |

⚠️ **NO MEDIDO: que la captura de ContPAQi acepte pegar varios renglones.** Es R0 y es un alto: si no acepta, se prueba
la Hoja Electrónica de ContPAQi antes de escribir código.

**Pruebas:** noviembre completo y el día de control contra lo capturado. No ofrece copiar si falta la global, dos
globales comparten tickets, falta una cuenta, no cuadra o ya hay póliza. Avisa, sin bloquear, si hay dos globales con la
misma fecha, y muestra qué día de venta cubre cada una: medido en la 08, una global de diciembre se canceló y la que la
repuso salió con fecha de tres días después, junto a la de ese día. Avisa si una factura se cancela después de copiar.
Simulacro: la persona de Contabilidad copia, pega y revisa un día real en su equipo, sin afectar saldos.

#### `[CPA.10]` La bandeja «Mi cierre» 🔨 EN CÓDIGO 2026-10-12 — *la mitad que faltaba: la adopción*

> ⛔⛔ **El diagnóstico que reencuadra el Bloque A, medido contra PROD el 2026-10-12.** Esta fase
> midió bien *qué* automatizar y no midió *por qué contabilidad no entra*. `analytics.ui_usage`,
> ventana 2026-09-30 → 2026-10-12, rol `contabilidad`:
>
> | | |
> |---|---:|
> | Hits totales, 10 días activos | **3,604** |
> | Hits a `/api/fiscal/*` | **0** |
> | Hits a `/api/contabilidad/*` | **0** |
> | Hits a `/api/finance/expenses/*` (comprobación de gastos) | **1,806** (50.1 %) |
>
> Y **no es acceso**: el rol tiene los **19 permisos `FISCAL_*` en `true`** y entran a diario
> (johana_tafoya hoy 12:59, ernesto_zarate hace 2 d, 4 usuarios activos). Las 16 pestañas del
> proyecto —≈9,000 líneas de front, 12 sub-módulos en `libs/fiscal`— tienen **cero tráfico de la
> gente para la que se construyeron**.
>
> ⭐ **Contabilidad YA adoptó la Suite; lo que no adoptó es su propio módulo.** El que sí usan
> tiene cuatro cosas que `/contabilidad` no tiene: cola personal (`GET /mine`), OCR que teclea
> por ellos, cierre de tres salidas y empuje. `/contabilidad` es un visor: **6 de 16 servicios
> son sólo GET**.
>
> ⛔ **Y eso corrige el orden del `[CPA.0]`**: el semáforo es una pantalla de **sólo lectura**, o
> sea el mismo género del que ya hay 16 con cero tráfico, y le informa a la contadora algo que
> ella ya sabe (que septiembre está pendiente; es quien no lo hizo). Rinde para **nosotros**, no
> para ella. Lo primero tiene que quitarle tecleo de las manos, no agregarle pantalla a los ojos.

**Entregado (sin aplicar a prod):** vista `analytics.v_contpaqi_captura_mensual`
(mig `20261012165455`) · `mi-cierre.engine.ts` puro + su candado · `MiCierreService` +
`GET /contabilidad/mi-cierre` y `POST /:eventoTipo/:periodo/resultado` · pantalla
`/contabilidad/mi-cierre`, **portada del proyecto** (primera pestaña y destino de
`FISCAL_CONTAB_VER` en `CONTABILIDAD_LANDING`) · candado `test-newdb-mi-cierre.js`.

**Taxonomía propia, y por qué no reusa la de `[CPA.0]`:** el semáforo agrupa por **cuenta**
(`2120`, `1020`, `401*`) y contesta *¿está asentado?*. La bandeja agrupa por **concepto** y
contesta *¿qué tecleo y cuánto me armás?*. Son dos preguntas; la bandeja **no re-juzga** si el
mes está completo — **compone** el veredicto del semáforo para su alerta.

**⛔⛔ Dos patrones que el clasificador obvio pierde, medidos:**

1. **`VTA.` lleva PUNTO, no espacio.** El concepto real es `VTA.4/9/26 Suc. 3 Morelia Madero`.
   Con `ILIKE 'VTA %'` la venta diaria cae de 2,653 a 1,181 renglones/mes y **los 1,472 restantes
   se van a `otros`** sin que nada falle: el total cuadra idéntico con las dos formas. El candado
   corre **ambas** y exige que difieran.
2. **`TLMKT <sucursal>` es una familia propia** (408 renglones/mes), que §3 tenía enterrada en su
   `otros` del 4.0 %. Separándola —y a `GASTOS *`— el bucket sin clasificar baja a **44
   renglones/mes (0.4 %)**.

**El reparto corregido (jul–sep 2026, renglones/mes):** cobranza 3,477 · pago_gasto 2,722 ·
venta_diaria 2,653 · comisiones 1,532 · nomina 706 · telemarketing 408 · libro 407 · traspasos
371 · otros 44 · gastos_varios 37 = **12,357/mes**. ⭐ **El techo real es 93.6 %, no 90**, y la
venta diaria da **7,960 renglones en jul–sep: idéntico al conteo de §3**, que es otra derivación.

**⛔⛔ El decode de comisiones REFUTA el diseño que `[CPA.6]` daba por hecho.** Se midió antes de
armar nada:

- Nuestro clasificador de banco ve **$141,343** de comisiones en sep; ContPAQi asienta
  **$380,818** — el **37 %** (y en julio, el **6 %**). **No es cobertura de la base**: nuestros
  movimientos de banco cubren **90–114 %** del `1020*` de ContPAQi todos los meses.
- Están partidas en **tres categorías que son el mismo asiento**: `comision_bancaria` $43,246 +
  `comisiones_venta` **$230,176** (tasa de descuento de TPV, el grueso) + su `iva_acreditable`
  $2,460 + `gasto_admin` $93,603 = **$369,485 ≈ 97 %** de lo que ContPAQi asienta.
- ⛔ **El IVA llega como un movimiento APARTE**, no se calcula: el armador tiene que **parear**,
  no derivar. Mi mockup dibujaba `gasto / IVA / banco` por movimiento y **es falso**.
- ⭐ **El mapa de cuentas se DERIVA de sus propios libros, sin pedirle nada a la contadora:**
  cargo a `5200650000 COMISIONES Y SITUACIONES`, IVA a `1060000000 IVA ACREDITABLE`, banco a su
  `1020*` (**18 de 20** mapeados, y el **100 %** de las comisiones clasificadas tiene su banco
  mapeado). ⚠️ `5500010000 INTERESES` vive en esas mismas pólizas y **NO es comisión**.
- ⛔ Y ContPAQi **no arma una póliza por movimiento**: pone **un abono por movimiento** y **un
  cargo resumido por banco** (59 renglones de cargo contra ~5,500 de abono en 4 meses).

→ **`[CPA.6]` sigue ⬜, con el mapa ya derivado y la estructura corregida.** Lo que falta no es el
diccionario: son **2 cuentas de banco** sin asignar y conciliar `comisiones_venta`.

**⛔ Y el candado destapó un defecto PREEXISTENTE de `libs/contracts`:** `indiceDeClaves` era
`Map<string, Ubicacion>` con `ix.set(k, …)` → **gana el último módulo del árbol** y una clave
compartida queda atribuida a una sola pantalla. La UI de roles le decía a quien quita
`FISCAL_CONTAB_VER` que cerraba **una** pantalla cuando cierra **tres**. Al agregar la bandeja,
las dos viejas **desaparecieron** de la lista y el candado `[AU.33]` lo gritó. Corregido a
uno-a-muchos: las 27 claves del caso real pasan de **19 a 25 pantallas**, y **5 de las 6 nuevas
ya existían** (`finanzas/egresos`, `estado-cuenta-acreedores`, `hallazgos`, `pagos-comprobantes`,
`pronto-pago`). ⚠️ Eso **refuta un comentario del propio spec**: `FINANCE_FINDINGS_GESTIONAR`
**sí** tiene módulo «Hallazgos» propio. La invariante `suma === 27` se reemplazó por la correcta
—*el conjunto de claves repartidas es exactamente LAS_27*—: la vieja sólo se sostenía porque el
índice sub-reportaba, o sea **comparaba el sub-reporte contra sí mismo**.

**Medido:** la consulta da **120–129 ms** en tres corridas contra prod (gate 500) → **sin
matvista**, a diferencia de `[CPA.0.2]`. Candados: engine **23/23** (mutado a **rojo 2/23**
colapsando `verificada` `null`→`true`) · `test-newdb-mi-cierre.js` **18 ✔ · 0 ✘ · 4 ◻** contra
prod (3 ◻ esperan la migración; el 4º es que `poliza_exports` sigue en **0 filas**, que es el
hecho) · contracts **563/563** · landing-guards **39/39** · finance **1139/1139** · view
**3069/3073** (el que falla es de Caja General, verde en aislamiento 187/187 y ajeno a esto).

**Sin permiso nuevo:** reusa `FISCAL_CONTAB_VER/_GESTIONAR`, verificados `true` en el rol
`contabilidad` en prod → **sin migración de permisos y sin re-login** (`[LC.6.2]`).

**⬜ Falta:** aplicar la migración a prod · `git push` (sin autorizar) · redeploy · validación
visual. **No construido, y se declara:** el armador de comisiones (`[CPA.6]`, ahora con el mapa
derivado), el side-peek de detalle y la bandeja de CFDI sin asociar — las tres diseñadas y
aprobadas, ninguna escrita.

### Bloque D — lo que se declara y NO se promete

| | Motivo |
|---|---|
| **Nómina** (~706 renglones/mes) | Depende de [`FASE_RH`](FASE_RH_MIGRACION_MEGA_TALENTO.md). Hasta entonces el semáforo la marca `no_aplica`, no `ausente` |
| **Almacén / Inventario** | §8.1 — la contabilidad **no lleva inventario ni COGS**. No hay árbitro y no lo va a haber |
| **Logística / flota** | §8.1 — `5200` no segmenta por vehículo ni por guía |
| **`otros`** (~492 renglones/mes) | Hay que **abrirlo y medirlo** antes de prometer nada |

---

## 11. Ruta crítica

```text
[CPA.0] semáforo ─┐
[CPA.1] cuadre    ├─► rinden solos, HOY, sin depender de nadie
[CPA.2] cartera  ─┘

[CPA.3] EL CLIC ──┬─► [CPA.5] libro de sep ──► [CPA.6] comisiones ──► [CPA.7] traspasos
                  │
[CPA.4] el mapa ──┴─────────────────────────► [CPA.8] gasto ──► [CPA.9] cobranza+venta
```

⭐ **Las dos dependencias humanas son independientes entre sí**: el clic no espera al mapa, y el
mapa no espera al clic. Lo único que bloquea a todo el bloque C es el clic, y **no cuesta código**.

---

## 12. Definición de TERMINADO (hereda `[CP.8]` §5, ADR-056)

Por familia, y **medido contra prod**:

1. El evento recorre `armada → entregada → aplicada` **sin que nadie teclee el resultado**.
2. `poliza_exports.verificada = true` en ≥ 95 % de los eventos entregados del último mes cerrado,
   y **el resto con motivo escrito** — ninguno en `NULL` pasado el plazo.
3. El latido reporta **eventos sincronizados**, con umbral en `CRON_JOBS`, y **se probó en rojo**.
4. Reenviar el mismo evento **no duplica** — verificado a propósito, no por construcción.
5. Un asiento descuadrado **es rechazado**, probado mandándolo a propósito.

⛔ **No cuentan como terminado:** *"el TXT se generó"*, *"la migración se aplicó"*, *"la pantalla
abre"*.

---

## 13. Riesgos y decisiones abiertas

| | | Mitigación / dueño |
|---|---|---|
| ⛔⛔ | **La bandeja de hallazgos no se lee.** Medido: `finance.findings` tiene **157,184 en `nuevo`** y **172 `descartado`** — y `ppd_sin_rep` sola son 149,482. Meter ahí un detector más es escribir en una pared | Por eso `[CPA.0]`–`[CPA.2]` publican en **pantalla propia**, no en `findings`. Que la bandeja tenga dueño es **otra fase** |
| ⛔ | El `SEP` del TXT y el regreso del token siguen sin probarse | `[CPA.3]` |
| ⚠️ | El contador **edita el concepto** al revisar → el token se pierde | Cae a `no_verificado` **con motivo**, nunca a `aplicada` falsa. Y se mide |
| ⚠️ | Septiembre lleva $30.3 M de pagos asentados: el libro puede **duplicar** | Las 4 puertas de `[LC.14]`/`[LC.15]`; la exacta **bloquea sin override** |
| ⚠️ | Basura de fechas en CB (`0206-02`, `2027-08`) entra al asiento | Validación de rango en el armador, **declarada**, no corregida en silencio |
| ❓ | **¿Quién es el dueño del semáforo?** Sin dueño, un tablero rojo no mueve a nadie | Decisión de Dirección/Finanzas |
| ❓ | ¿`RUTA 23` factura $12,452/mes de verdad, o la venta en ruta está en otra cuenta? | Sondeo dentro de `[CPA.1]` |
| ⛔ | ADR-040 intacto: **no escribimos a la base de ContPAQi**, y **el motor arma, el contador decide** | No negociable |

---

## 14. Orden sugerido de ejecución

1. **Pedir el clic hoy** (`[CPA.3]`) — es lo único que tarda por calendario ajeno.
2. **`[CPA.0]` en paralelo** — rinde sin esperar a nadie y es el que convierte "se nos pasó
   septiembre" en algo que no vuelve a pasar.
3. **`[CPA.5]`** en cuanto el clic conteste: septiembre es dinero mal declarado **hoy**.
4. **`[CPA.6]`** como ensayo de la ida automática.
5. `[CPA.1]` / `[CPA.2]` cuando haya hueco — rinden solos, no bloquean a nadie.
6. `[CPA.4]` → `[CPA.7]` → `[CPA.8]` → `[CPA.9]`.
