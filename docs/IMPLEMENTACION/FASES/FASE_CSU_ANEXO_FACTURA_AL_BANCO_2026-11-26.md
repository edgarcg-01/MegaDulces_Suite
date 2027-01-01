<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_FACTURA_AL_BANCO_2026-11-26.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase CSU · Anexo FB — De la factura al banco

> Anexo de [`FASE_CSU_CORTES_SUCURSALES.md`](FASE_CSU_CORTES_SUCURSALES.md). Método:
> [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Pedido de Francisco, 2026-11-26, después de rastrear a
> mano las facturas de contado de Morelia Abastos: *«el reporte de facturas por tipo y notas de crédito aplicadas,
> ¿dónde puede vivir este módulo, y que amarre ese flujo con la trazabilidad de depósitos?»*. Maqueta aprobada por
> Francisco el mismo día («avanzamos»): [lienzo privado](https://claude.ai/artifact/Qn97ajsHCG11b2hRkymEgG), 4 pantallas.

```
OBJETIVO: Que Cortes / Sucursales diga, de cada corte y de cada factura de contado, si el dinero llegó al banco
          o a Caja General, con el renglón del estado de cuenta como testigo; y que lo que no llegó se vea con
          su causa (sin depósito, otra cuenta, sin estado de cuenta, no hallado), nunca como silencio.
MÉTRICA 1 (llegó): pesos aplicados por Kepler a los cortes cuyo destino la pantalla dice, con testigo
          HOY (2026-11-26): 0 — el paso «Llegó a la empresa» dice «Todavía no se mide» (CSU.2)
          MEDIDO CON EL TESTIGO DE LA PANTALLA (la conciliación de Bancos, CSU.26, 1–25 nov, 8 sucursales):
          $19,886,107.18 de $27,672,286.79 aplicados (71.9 %) están en el banco o en Caja General; $5,672,784.87
          esperan a que Bancos tenga el banco de esa fecha (Santander 1604); el resto, clasificado (§2b)
          → META: 100 % de lo aplicado clasificado en pantalla, ninguna clase en silencio
MÉTRICA 2 (venta sin forma de pago): cortes que pasan lo que la caja registró cobrado, con su causa a la vista
          HOY: se pintan «Corte distinto» sin causa (CSU.7: «otra causa, sin investigar»)
          MEDIDO CON EL MOTOR (CSU.27, 1–25 nov): 34 «Corte distinto» arriba de lo esperado; 33 tienen testigo
          (corte = venta del turno − devoluciones) → venta sin forma de pago $471,283.35 (23 en Morelia Abastos)
          → META: 33 de 33 con su causa y con «¿llegó su dinero?»; el que no tiene testigo, dicho como tal
MÉTRICA 3 (rastro de una factura): clics para saber en qué corte y en qué cuenta quedó una factura de contado
          HOY: no se puede en la Suite (se hizo con consultas a mano) → META: 1 búsqueda + 1 clic
CAPA TOPE: C3
ÁREA:      Finanzas (Ingresos / Tesorería)
DUEÑO:     Edgar (PM; dueño de CSU) · desarrollo: Francisco con Claude (D2 = b)
ESTADO:    🔨 — D1 = a y D2 = b elegidas por Francisco el 2026-11-26 y RATIFICADAS por Edgar el
           2026-12-09 (*«si, que avance»*): el rastreo vive dentro de Cortes / Sucursales y lo
           construye Francisco con Claude. No es
           fase nueva: son items de CSU (🟢 entregada), que vuelve a la tabla activa con 10 fases 🔨 contra el
           cupo de 4. La pantalla la movió Edgar (CSU.21–25): antes de tocar el componente, mirar origin/main
```

Medido en `pg-prod` (`system_identifier` 7688376744939610156), usuario `francisco`, `BEGIN READ ONLY`, el
2026-11-26. Script reproducible fuera del repo (`C:\DEV\_tmp\rastreo-facturas-08\medir-red.js`); al construir C0
la consulta pasa al servicio y el script se retira.

## 1. En una pantalla

Cortes / Sucursales ya sigue **corte → cobros aplicados → cuenta de Kepler** (CSU.1, CSU.8). Le faltan los dos
extremos, y son justo los que se hicieron a mano:

| Tramo | Hoy | Lo que agrega este anexo |
|---|---|---|
| La venta del turno: tickets, facturas de contado por tipo, notas de crédito | Sólo devoluciones POS del turno (CSU.7) | Tickets del turno, facturas `U-D-12` y `U-D-5` con sus notas `U-A-21/25`, y la **venta sin forma de pago** |
| Corte → cobro → cuenta | ✅ CSU.1, CSU.8 | — |
| Cobro → renglón del banco | ⬜ CSU.3 | Liga de la conciliación → mismo importe → suma de varios depósitos del mismo día |
| Cobro en efectivo → Caja General | ⬜ CSU.4 | Su entrada `CI-…` y el corte `CC-…` de Caja General |
| Una factura → su corte → su banco | No existe | Pestaña «Facturas de contado» + el rastro de una factura; el buscador acepta factura y ticket |

**La cadena, medida (no supuesta):** factura `U-D-12-1` (`kdm1.c37/c38/c39` = ticket `U-D-10`, caja = `c38`) →
ticket (`c80` = turno, `c97` = «pagó|cambio») → corte `U-D-23` en `kdue` (`c16` = `Caja <caja>-<turno>`) →
`analytics.kepler_kdm5_vigente` (`c9=23, c10=1, c11` = folio del corte) → depósito `U-A-5` (`kdm1.c45` = cuenta) →
`finance.bank_recon_matches` / `finance.bank_statement_lines` (banco) o `finance.cash_ledger.origen_ref =
'<suc>|U-A-5|<folio>|<cuenta>'` (Caja General).

**Controles con respuesta conocida** (los usa toda prueba de este anexo):

| Caso | Resultado esperado |
|---|---|
| Factura `0000376` (Morelia Abastos, 2-nov) | ticket 3-5114 → corte `0000161` → 4 depósitos → Santander 1604, los 4 en el estado de cuenta |
| Corte `0000161` | 118 tickets $182,383.10 − devoluciones $8,751.25 = **$173,631.85, igual al corte**; venta sin forma de pago $89,436.19 |
| Facturas `0000379`/`0000380` | corte `0000163` → Caja General `CI-2026-00343` → `CC-2026-00023` (**probable**: el corte se repartió en dos cuentas) |
| Depósito `UA0501-0000401` ($8,335.54) | Kepler dice BBVA 4176; el abono está en **Banorte 7744** el 4-nov → «otra cuenta» |
| Zamora Centro, 4-nov | 4 depósitos de Kepler suman $26,942.50 = **un** abono en BB 854 → «agrupado» |

## 2. El universo medido (1 al 25-nov-2026)

| Concepto | Cortes | Pesos |
|---|---:|---:|
| Vendido en cortes (8 sucursales con corte) | 707 | $32,091,434.50 |
| Kepler aplicó depósito | — | $27,672,286.79 |
| → en el estado de cuenta de su cuenta | — | $24,019,249.82 |
| → en Caja General | — | $1,385,652.71 |
| → cuenta puente de Kepler (devoluciones, ajuste a saldo) | — | $24,104.35 |
| → cuenta de caja sin asiento en el libro de Caja General | — | $79,394.35 |
| → la cuenta aún no tiene estado de cuenta para esa fecha | — | $1,440,229.62 |
| → **probable otra cuenta** (el mismo importe, exacto, en otra cuenta) | — | $307,795.04 |
| → **no hallado** | — | $415,860.90 |
| Sin depósito en Kepler | — | $4,419,146.04 |
| Venta sin forma de pago | 41 | $686,250.43 |

**Cómo se halló el banco** (1,136 depósitos): 1,053 por la liga de la conciliación (motor de Bancos), 76 por el
mismo importe en la misma cuenta (±$5, del −3 al +7 día) y 7 por suma exacta de 2 a 5 depósitos del mismo día.

**Por sucursal**, lo que no llegó o no se halló:

| Sucursal | Aplicado | No hallado | Probable otra cuenta | Sin depósito | Venta sin forma de pago |
|---|---:|---:|---:|---:|---:|
| Padre Hidalgo | $4,660,786.94 | $7,349.59 | $18,284.13 | $553,256.35 | 5 · $214,639.86 |
| Morelia Abastos | $9,896,260.94 | — | $8,335.54 | $1,724,488.08 | 23 · $447,554.47 |
| Morelia Madero | $2,694,798.47 | — | — | $273,868.11 | — |
| 8 Esquinas | $4,062,006.28 | $460.57 | $55,392.36 | $268,215.78 | — |
| La Piedad Abastos | $1,466,966.50 | — | — | $605,446.95 | 3 · $2,439.66 |
| Yurécuaro | $654,673.17 | $58,765.56 | $40,675.00 | $12,492.61 | 1 · $66.25 |
| Canindo | $3,326,490.27 | $4,300.00 | $182,628.30 | $630,952.57 | 5 · $12,342.21 |
| Zamora Centro | $910,304.22 | $344,985.18 | $2,479.71 | $350,425.59 | 4 · $9,207.98 |

### 2b. La misma red, con el testigo de la pantalla (CSU.26)

El cruce de arriba se hizo a mano y también buscaba por importe. **La pantalla no lo hace**: su testigo es la
conciliación de Bancos (§7, CSU.26), para no tener dos reglas del mismo hecho (ADR-056). Medido con el código de
CSU.26 contra prod (`database/scripts/csu26-llegada-prod.js`, 1–25 nov, 1,298 depósitos, consulta en 314 ms):

| Clase | Pesos aplicados | Qué dice la pantalla |
|---|---:|---|
| En el banco (pareo de la conciliación) | $18,500,454.47 | el renglón del estado de cuenta |
| En Caja General | $1,385,652.71 | la entrada `CI-…` y su corte `CC-…` |
| Bancos todavía no tiene el banco de esa fecha | $5,672,784.87 | «todavía no se puede saber», con la fecha hasta la que llega el libro |
| Sin conciliar (el libro cubre la fecha y no hay pareo) | $2,009,896.04 | «sin conciliar en Bancos» |
| Caja sin asiento en el libro de Caja General | $79,394.35 | «falta su entrada en Caja General» |
| Puente (devoluciones, ajuste a saldo) | $24,104.35 | fuera de lo que debió llegar |

**Llegó: 71.9 %.** La diferencia contra el 91.8 % del cruce a mano es casi toda **Santander 1604**: es una de las
tres cuentas de banco activas que no se han pasado al estado de cuenta (`statement_source_since` vacío, con BB 3660
y STDR 5565; las otras 15 pasaron entre el 31-oct y el 10-nov), así que su libro termina el **10-nov** y la
conciliación no puede casar lo posterior. De los $5,672,784.87 «todavía no se puede saber», **$5,667,870.06 son
de Santander 1604**; el resto, depósitos del 26-nov y uno que Kepler fechó el 13-dic (`04 UA0501-0000134`).
Santander 1604 también tiene $816,307.38 «sin conciliar» con fecha hasta el 10-nov: si son abonos que cayeron
después del corte del libro, **NO MEDIDO**. Morelia Abastos (43.1 %) y Morelia Madero (66.2 %) depositan ahí.
**Pasar Santander 1604 al banco es de Bancos (BFU), no de esta pantalla** (§8).

> **Revisión del 2026-11-27 (CSU.26):** el último día de cada libro ya no se toma como completo, porque en 7 de 16 cuentas
> viene cortado. Con eso, del 1 al 25-nov, «por saber» queda en **$6,729,466.09** y «sin conciliar» en **$947,177.60**
> (99 depósitos). Santander 1604 casi sale de «sin conciliar»: de los $816,307.38 de arriba quedan $44,311.71. La
> tabla de arriba es la medición del 26-nov, con la regla anterior.

**El universo no es el trabajo.** El trabajo de C0 es clasificar los $27.7 M aplicados con testigo, no
«encontrar» los $415,860.90: esos se declaran «no hallado» con su búsqueda escrita. **Zamora Centro concentra
el 83 % de lo no hallado** ($344,985.18; 22 depósitos a BB 854). La hipótesis, vista en un solo día (4-nov:
cuatro documentos de Kepler = un abono): el banco recibe un depósito por día de venta y Kepler lo registra
partido, a veces con fechas distintas; sumar por el día que dice el concepto («VENTA DEL DIA dd/mm») es la
siguiente regla a probar. **NO MEDIDA** hoy.

## 3. Lo que creíamos y cayó

| # | Lo que se decía | Lo que midió prod |
|---|---|---|
| 1 | «La cuenta del depósito dice por dónde viajó el dinero de cada ticket» | Kepler liga el depósito al **corte**. Sólo 30 de 168 cortes de Morelia Abastos cuadran forma de pago por forma de pago: atribuir un depósito a un ticket **no se hace** |
| 2 | «Corte distinto» = faltante o error del cajero (CSU.7: «otra causa, sin investigar») | En 41 cortes el corte pasa lo que la caja registró cobrado: **venta sin forma de pago** (p. ej. ticket 3-5114, $66,086.21, pagó $0). En los ya depositados, el dinero llegó |
| 3 | CSU.3 «necesita cargar el estado de cuenta de octubre» | La conciliación ya liga 1,053 depósitos de cortes; el hueco real es otro: el libro de Santander 1604 termina el 10-nov (lo atiende BFU, métrica 3) y lo posterior vive en `bank_statement_lines` |
| 5 | «91.8 % llegó» (cruce a mano, con búsqueda por importe) | Con el testigo de Bancos, 71.9 %: lo demás es Santander 1604 sin pasar al banco. Un segundo buscador en esta pantalla lo habría tapado |
| 4 | «Los cortes del 19 al 25-nov no tienen depósito» (lectura de las 13:35) | Kepler aplica los depósitos días después: horas más tarde la misma consulta ya daba depósito hasta el corte del 23-nov. «Sin depósito» lleva su **edad**, no un veredicto |

## 4. Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D1 | ¿Dónde vive? | (a) dentro de Cortes / Sucursales, pestaña nueva en «Cortes y arqueos» · (b) módulo aparte | ✅ **(a)**, elegida por Francisco el 2026-11-26 y ratificada por Edgar el 2026-12-30: la cadena corte → cobro → cuenta ya vive ahí y su paso 3 está vacío esperando esto; un segundo módulo sería un segundo primitivo del mismo hecho (ADR-056) |
| D2 | ¿Quién lo construye? | (a) Edgar · (b) Francisco con Claude, completo · (c) partido por capas | ✅ **(b)**, elegida por Francisco el 2026-11-26 y ratificada por Edgar el 2026-12-30. Se recomendaba (c) por el componente compartido: C0–C2 van en archivos nuevos, y antes de tocar `finanzas-cortes-sucursales.component.ts` se mira `origin/main` |
| D3 | Unidad de la pestaña | facturas · tickets | **Facturas** (lo pedido). Los tickets sin factura se ven sólo dentro de su corte |
| D4 | Nombre del hallazgo | «Corte distinto» · «Venta sin forma de pago» | **«Venta sin forma de pago»** cuando el corte pasa lo cobrado según la caja; sigue contando en «Sin cuadrar» (CSU.21) |
| D5 | ¿Desde cuántos días «sin depósito» es alerta? | sin alerta · N días | Que lo diga Tesorería. Visto en Morelia Abastos: depósitos aplicados hasta 7 días después del corte (`0000161`: del 3 al 9-nov). La distribución en la red, medida el 2026-12-15 (§16). ✅ **5 días hábiles, como Bancos**: propuesta de Francisco, firmada por Edgar el 2026-12-15 |
| D6 | CSU.5 «cobro sin corte» | mostrar · no | Pendiente desde octubre; no bloquea este anexo. ✅ **Edgar, 2026-12-30: no se muestra por ahora** y CSU.5 queda ⏸️. Es un cobro aplicado a otro documento, no un faltante del corte, y no se ha vuelto a medir desde octubre. Se reabre si Finanzas lo pide, empezando por medirlo |

## 5. Qué NO incluye

- **No escribe nada** en Kepler, en Bancos ni en Caja General: es lectura. Ligar un abono «no hallado» a mano es
  trabajo de Bancos (BFU), no de esta pantalla; aquí se ve y se abre allá.
- No reparte un depósito entre tickets ni atribuye forma de pago (§3 fila 1).
- No toca el arqueo del cajero ni sus conteos (CSU.16–25).
- No incluye facturas que no salen de un ticket de caja: Telemarketing (`U-D-8`, salen de un embarque), crédito,
  ni la factura global (`U-D-6`, 25 en el periodo, $9.58 M: qué cubre está **por confirmar**).
- Sin importer ni tabla nueva: todo sale de `kepler_ods.*` y de tablas propias de Bancos y Caja General.

## 6. El orden

| Orden | Frente | Por qué ahí |
|---|---|---|
| 1 | **CSU.26** cobro → banco / Caja General (C0) | Lleva casi todo el dinero ($27.7 M) y los datos ya existen; cierra CSU.3 y CSU.4 |
| 2 | **CSU.27** motor «¿llegó?» y venta sin forma de pago (C1) | Sin él la pantalla no puede decir nada; explica los «Corte distinto» |
| 3 | **CSU.28** la venta del turno (C0+C1) | Da el porqué de la venta sin forma de pago y amarra la factura |
| 4 | **CSU.29**, **CSU.30** contrato y endpoints (C2) | Con la capa de abajo verificada |
| 5 | **CSU.31**, **CSU.32** pantallas (C3) | Último; la maqueta ya está aprobada por Francisco |

## 7. Las capas y sus items

- [x] **[CSU.26]** ✅ **Cada depósito aplicado a un corte dice dónde está: renglón del banco, Caja General, o por
  qué todavía no se puede decir** — 2026-11-26. **Para:** Tesorería, Finanzas, Contabilidad (los roles de
  `FINANCE_CORTES_VER`). **Por qué:** métrica 1, $27,672,286.79 del 1 al 25-nov. **Capa:** C0 (+ la clase de cada
  depósito). **Depende de:** nada (absorbe CSU.3 y CSU.4).
  **Hecho:** `libs/finance/src/lib/cortes-sucursales/llegada-al-banco.ts` — `SQL_LLEGADA` (cabecera del depósito en
  kdm1 por `ix_kdm1_abono_doc`, pareos de `bank_recon_matches`, asientos de `cash_ledger`, la cuenta de Bancos que
  concilia cada cuenta de Kepler y hasta dónde llega su libro) y `clasificarLlegada` (7 clases). ⭐ **El testigo es
  la conciliación de Bancos**, no un pareo propio (§2b); los pases débiles (`PASES_DEBILES`, del motor de
  categoría) salen marcados para decir «probable».
  **Criterios (los cinco, verificados en prod con `database/scripts/csu26-llegada-prod.js`):**
  - `UA0501-0000363` → en el banco: Santander 1604, 3-nov, $8,600.00, pareo `motor-tes`.
  - `UA0501-0000366` (cuenta 0011) → en Caja General: `CI-2026-00343` → `CC-2026-00023`.
  - `UA0501-0000538` (Santander 1604, 24-nov) → «Bancos todavía no tiene el banco de esa fecha», libro hasta el 10-nov — **nunca** «no llegó».
  - `UA0501-0000401` (BBVA 4176, 4-nov) → sin conciliar (su abono está en Banorte 7744: lo resuelve Bancos).
  - `UA0501-0000495` (cuenta 0001 DEVOLUCIONES) → puente.
  - La suma de las clases da los $27,672,286.79 aplicados (§2b).
  **Pruebas:** `llegada-al-banco.spec.ts` 17/17; 8 mutantes, los 8 mueren. **Rendimiento:** la red, un mes, 314 ms
  (la primera versión casaba la conciliación con `IN (SELECT …)` y pasaba de 90 s: la tabla no tiene índice por
  documento; ahora se lee una vez por la lista de folios). **¿Escribe?** no.
  **✅ 2026-11-30:** en prod desde el 28-nov (#652) y verificado en prod: §13.
  **No incluye:** ligar a mano lo sin conciliar, ni pasar Santander 1604 al banco (BFU).
  **Revisión independiente del diff (2026-11-27), dos cambios:**
  - **El último día del libro ya no cuenta como cubierto** (`libro_hasta <= fecha` → «por saber»). Medido ese día: en
    **7 de 16** cuentas el último día trae menos de la mitad de los abonos de un día hábil (BBVA 4176: 9 contra 23.8),
    y el banco asienta el 95 % de los depósitos el mismo día y el 99 % a más tardar al siguiente (1,341 casados). Antes
    → después, la red del 1 al 25-nov con los datos de ese día: «sin conciliar» **128 depósitos $2,003,858.82 → 99
    $947,177.60**; «por saber» $5,672,784.87 → **$6,729,466.09**; «llegó» sin cambio ($19,892,144.40, 71.9 %). Santander
    1604 «sin conciliar» bajó de $816,307.38 a $44,311.71: eran depósitos del 10-nov, el último día de su libro. Los
    cinco controles siguen dando lo mismo. Una cuenta que Bancos no concilia sigue «sin conciliar» (0 casos hoy).
  - **Un asiento de Caja General cancelado no es testigo** (`estado <> 'cancelado'`, como todo lector de
    `cash_ledger`). En toda la historia de prod hay 545 asientos de depósitos y **0 cancelados**: no cambia ninguna
    cifra hoy, y su negativa contra datos reales no se pudo hacer (no hay casos) — NO MEDIDO.
- [x] **[CSU.27]** ✅ **El corte dice si su dinero llegó, y la venta sin forma de pago deja de ser «Corte distinto»**
  — 2026-11-26. **Capa:** C1 (+ la venta del turno como testigo, C0). **Depende de:** CSU.26 (🧪).
  **Hecho:** `libs/finance/src/lib/cortes-sucursales/llegada-del-corte.ts`:
  - `SQL_VENTA_TURNO` + `ventaDelTurno`: tickets del turno por caja, folio de turno y ±1 día (por `ix_kdm1_venta_fecha`;
    la red, un mes, 369 ms). Ambiguo si otro corte de la misma caja-turno está a ±3 días (en nov: 0).
  - ⭐ **El testigo, medido:** el corte es igual, al centavo, a la venta del turno menos sus devoluciones en **698 de
    707** cortes (98.7 %).
  - `ventaSinFormaDePago`: sólo cuando el corte salió `corte_distinto`, ARRIBA de lo esperado, y es igual a la venta
    del turno menos devoluciones. Usa el `veredictoCuadre` que ya existe (no una regla paralela). `sobrante_arqueo` no
    se renombra: ya tiene causa.
  - `llegadaDelCorte`: `sin_deposito` (con su edad en días) → `sin_conciliar` → `parcial` → `por_saber` → `llego`,
    sumando lo que cada depósito aplicó a ESTE corte; lo puente no falta.
  **Criterios (verificados en prod con `database/scripts/csu27-corte-prod.js`):** `0000161` → llegó + venta sin forma
  de pago $89,436.19 (118 tickets); `0000165` → sin conciliar $8,335.54; `0000163` → llegó; Zamora Centro `0000154`
  («Corte distinto» +$188.33, el corte no es la venta del turno) → **sin causa**; «sin depósito» ⇔ sin cobros
  aplicados (0 fuera de 707).
  **Medido (1–25 nov, 707 cortes):** llegó 368 · por saber 84 (Santander 1604) · parcial 53 · sin conciliar 118 ·
  sin depósito 84. Hay cortes con depósito parcial de hasta 25 días (Padre Hidalgo 20, 8 Esquinas 8): **NO MEDIDO**
  si es dinero que falta o depósitos aplicados a otro documento (CSU.5).
  **Pruebas:** `llegada-del-corte.spec.ts` 19/19 (con CSU.26, 36/36); 11 mutantes, los 11 mueren.
  **✅ 2026-11-30:** en prod desde el 28-nov (#652) y verificado en prod: §13.
- [x] **[CSU.28]** ✅ **El detalle del corte muestra la venta del turno: tickets, devoluciones y facturas de
  contado con sus notas** — 2026-11-26. **Capa:** C0+C1. **Depende de:** CSU.27 (la venta del turno y `mismoTurno`).
  **Hecho:** `libs/finance/src/lib/cortes-sucursales/facturas-de-contado.ts`:
  - `SQL_FACTURAS_CONTADO`: las facturas `U-D-5` y `U-D-12` no canceladas que salen de un ticket, con su ticket (caja,
    folio, turno, fecha, total, «pagó|cambio» tal cual) y sus notas `U-A-21/25`. Trae las del periodo por fecha de
    factura Y las de los tickets del periodo: la misma consulta sirve al detalle del corte y a la pestaña (CSU.30).
    Medido: la factura sale el mismo día o el siguiente en el 95 %, pero hasta **83 días** después del ticket.
  - `mismoTurno` (en `llegada-del-corte.ts`) es la regla ÚNICA ticket → corte: la usan la venta del turno y las
    facturas, para que no puedan contradecirse.
  - `facturasDelTurno`, `corteDeFactura` (sin corte dice por qué: `sin_ticket` · `antes_del_corte_pos` · `sin_corte`
    · `ambiguo`) y `ventaDelTurnoDetalle` (tickets, devoluciones, neto, ¿igual al corte?, facturas).
  **Criterios (verificados en prod con `database/scripts/csu28-turno-prod.js`):** `0000161` → 118 tickets $182,383.10
  − $8,751.25 = $173,631.85, igual al corte, con `0000373`, `0000374` y `0000376`; `0000376` → nota `UA2501-0000017`
  −$8,392.25, neto $57,694.49; `0000379`/`0000380` → corte `0000163`; `0000471` (14-nov) → corte `0000024` de
  octubre (su ticket es del 6-oct); `0000539` → antes del corte POS. **Testigo independiente:** Morelia Abastos
  `U-D-12` 246 · $1,237,163.50 · 4 notas −$9,240.55 y `U-D-5` 251 · $586,310.30, iguales a la consulta directa a kdm1.
  **Cobertura (1–25 nov, red):** 3,658 facturas; 3,648 con su corte; 10 de tickets anteriores al 1-oct; ninguna en
  dos cortes.
  **Rendimiento:** la consulta pasó de 5.7 s a **174 ms** (el catálogo de tipos se leía por factura, y facturas contra
  tickets se casaban con un Nested Loop: 22 M filas descartadas; ahora por llave, la lección de CSU.22).
  **Pruebas:** `facturas-de-contado.spec.ts` 18/18 (las de Cortes / Sucursales, 115/115); 10 mutantes, los 10 mueren.
  **No incluye:** forma de pago por ticket (`c97` se muestra tal cual; un ticket con tarjeta y «0|0»: NO MEDIDO).
- [x] **[CSU.29]** ✅ **El contrato de Cortes / Sucursales trae la llegada al banco y la venta del turno** —
  2026-11-26. **Capa:** C2. **Depende de:** CSU.26–28 (🧪).
  **Hecho:**
  - Contrato (`cortes-sucursales.contract.ts`), una sola definición que también usa la librería:
    `CorteCobro.llegada` (`CobroLlegada`: clase, renglones del banco, asientos de Caja General, cuenta de Bancos y
    hasta dónde llega su libro), `CorteRow.llegada` / `venta_turno` / `venta_sin_forma_de_pago`, y en la respuesta
    `llegada` (`CortesLlegadaResumen`) y `venta_sin_forma_de_pago`. **`null` = no se midió**, nunca «no llegó».
  - Servicio: `anexarFacturaAlBanco` corre `SQL_LLEGADA` y `SQL_VENTA_TURNO` **en paralelo**, cada una en su
    conexión, después de la consulta de siempre; si una falla, su parte queda `null` y la pantalla de siempre sigue.
    `anexarLlegadaYVenta` (pura) cuelga todo y arma los resúmenes. El motor de Edgar sólo inicializa los campos en
    `null` (3 renglones). Las facturas del turno NO van en la lista: van en su consulta (CSU.30), para no pesar.
  - Consumidores recorridos: 9 archivos (la pantalla, sus 5 specs, Caja General y su spec, `cash-ledger.service`);
    todos arman sus datos con conversión de tipo, ninguno se rompe; `check:pantalla -- finanzas-cortes-sucursales`
    tipa en verde, 0 fallas nuevas.
  **Medido en prod** (`database/scripts/csu29-respuesta-prod.js`, el camino del servicio con jiti):
  - **Peso:** 1–25 nov 1,081 → 1,616 KB (gzip **103 → 137 KB**); octubre completo 1,462 → 2,207 KB (gzip **136 →
    175 KB**).
  - **Tiempo dentro de la base** (EXPLAIN ANALYZE, mediana de 3): `SQL_LLEGADA` 188–204 ms, `SQL_VENTA_TURNO`
    345 ms (nov) y **507 ms (octubre completo)**. En paralelo, el anexo tarda lo de la más lenta: **el criterio
    «< 500 ms por mes» falla por 7 ms en un mes completo** → deuda `[CSU.29b]`. Desde fuera del clúster, con red,
    529–651 ms; dentro de prod, de punta a punta: NO MEDIDO.
  - **Invariantes**, en los 707 cortes de nov y los 906 de oct: llegó + por saber + sin conciliar + puente =
    aplicado, y aplicado + sin depósito = monto (0 fuera). `0000161`: 4 depósitos en el banco, llegó, venta sin
    forma de pago $89,436.19.
  **Pruebas:** `llegada-del-corte.spec.ts` +7 (Cortes / Sucursales 122/122), con «la consulta falló → null».
  **Arranque:** no se tocaron decoradores ni lo que Nest inyecta (mismo constructor); el arranque del servicio
  NO se verificó en local (regla 3): lo verifica el despliegue.
- [ ] **[CSU.29b]** ⬜ **La venta del turno de un mes completo, en menos de 500 ms** — deuda de CSU.29. Hoy 507 ms
  dentro de la base (octubre): lee ~todos los documentos `U-D` del mes por `ix_kdm1_venta_fecha` para sumar los
  tickets. Opción: índice que cubra `(c9::date, sucursal, c5, c80, c16)` para tickets, creado `CONCURRENTLY` fuera de
  horario (regla 9). Medir antes/después con `csu29-respuesta-prod.js`.
- [x] **[CSU.30]** ✅ **Facturas de contado por tipo, con sus notas y su rastro, en la API** — 2026-11-26.
  **Capa:** C2. **Depende de:** CSU.28, CSU.29 (🧪).
  **Hecho:** `GET /finance/cortes-sucursales/facturas?month|from+to&sucursal&corte` → `FacturasContadoResponse`:
  resumen por tipo (facturas, monto, notas, neto y **el estado del corte** de cada factura: su llegada, por qué no
  tiene corte, o «no medido»), las facturas con su ticket, notas y corte, y los cortes una vez cada uno (el MISMO
  `CorteRow` de la pestaña Cortes: llegada, depósitos con su renglón del banco, venta sin forma de pago). Los cortes
  salen de `list()` del periodo ±1 día; una factura cuyo ticket es de fuera sale `otro_periodo` (no «sin corte»).
  Con `corte`: las facturas de su turno aunque la factura sea de otra fecha (el detalle del corte, CSU.31).
  `armarFacturas` es pura; el contrato trae los tipos de factura (una sola definición que usa la librería).
  **Criterios (verificados):**
  - ❌ Sin `FINANCE_CORTES_VER` no se entra: la ruta lleva la MISMA llave que la lista (`cortes-sucursales.arranque.spec.ts`
    lee la metadata que lee `RolesGuard`; el 403 en vivo: NO MEDIDO, sin API local).
  - ❌ Una tienda que pide otra sucursal → 403 **sin tocar la base**; una sucursal que no es código de 2 dígitos → 400.
  - En prod (`database/scripts/csu30-facturas-prod.js`): Morelia Abastos `U-D-12` 246 · $1,237,163.50 · 4 notas
    −$9,240.55 y `U-D-5` 251 · $586,310.30; `0000376` → corte `0000161` (llegó, venta sin forma de pago $89,436.19);
    `0000471` → `otro_periodo`; `0000539` → `antes_del_corte_pos`; con `corte=0000161` salen 373, 374 y 376.
  - Invariantes: cada factura tiene corte o por qué no, y su corte está en el mapa; por tipo, los estados suman las
    facturas.
  **Peso:** la red entera, 1–25 nov, 2 MB (gzip **197 KB**); una sucursal (Morelia Abastos) gzip **33 KB** → la
  pantalla pide por sucursal. **Tiempo** (desde fuera del clúster): los cortes con su llegada 1.4 s (lo mismo que la
  pestaña Cortes) + facturas 0.4 s; dentro de prod: NO MEDIDO.
  **Pruebas:** 138/138 en Cortes / Sucursales (+16: `armarFacturas`, «otro periodo», el corte de septiembre de
  Padre Hidalgo, rutas y permisos, 403/400). `lint:boundary` sin hallazgos; `check:pantalla` 0 nuevas.
  **Arranque:** mismo constructor y mismas dependencias (verificado por aridad y módulo en el spec); una ruta GET
  más con `@Query` de texto. NO se levantó la API en local (regla 3).
  **Corrige:** el error de tipos de `trx.raw(SQL_LLEGADA, …)` que traía el commit de CSU.29 (los parámetros eran
  `unknown[]`); no lo vi en esa revisión.
- [ ] **[CSU.31]** 🚀 **Cortes / Sucursales responde «¿llegó el dinero?»** — 2026-11-26. **Capa:** C3.
  **Depende de:** CSU.29. Pantallas 1 y 2 de la maqueta. Skill `diseno` + `check:pantalla` antes y después.
  **Criterios de la prueba visual (§10):** CSU.UI.1–7 y CSU.UI.9–11. ⛔ Sale **junto con CSU.29**: con la llegada
  en la respuesta y la pantalla diciendo «Todavía no se mide», la pantalla negaría un dato que ya tiene (CSU.UI.8).
  **Hecho** (`finanzas-cortes-sucursales.component.ts`, diseño en §11):
  - **La respuesta del periodo**, en una frase sobre los indicadores (`fraseDelPeriodo`): cuánto de lo aplicado
    llegó, lo «por saber» con su cuenta y hasta dónde llega su estado de cuenta, lo sin conciliar, lo sin depósito y
    la venta sin forma de pago. Cada número que cuenta cortes es un botón que los muestra.
  - **5 indicadores**: entra «Llegó a la empresa» (neutro; sin medición dice «No medido»). «Llegó», «Pendiente» y
    «Sin cuadrar» filtran la lista (`drill` de `MetricStrip`); otro toque lo quita.
  - **«Mostrar»** reemplaza «Sólo con saldo»: 9 filtros, cada uno con su número; los de llegada se apagan si no se
    midió. Con un filtro, la pista dice «N de M cortes · filtro · monto» y «Quitar filtro». ⭐ Una sola regla
    (`cumpleFiltro`) para la frase, los indicadores, «Mostrar» y la pista; los de llegada van por monto, así que la
    suma de los filtrados es la del resumen al centavo.
  - **La lista:** «¿Llegó?» reemplaza a «Cobro» y la caja-turno va bajo el folio (8 columnas, eran 9); cada celda
    con su rótulo y `role="cell"` para el celular; la fila del día dice «Llegó todo», «N por saber», «N sin
    conciliar» (sin medición, «Todo cobrado» como antes). «Corte distinto» se llama «Venta sin forma de pago»
    cuando la venta del turno lo explica (D4).
  - **El detalle, en 3 pasos** con su respuesta arriba (`fraseDelCorte`): 1 la venta del turno (tickets,
    devoluciones, igual al corte, lo que la caja registró cobrado, la venta sin forma de pago) y **las facturas de
    contado del turno** (CSU.30, pedidas al abrir el corte, con «Reintentar» si fallan); 2 el arqueo, como estaba;
    3 cada depósito con dónde llegó debajo: el renglón del banco (y si es un abono que cubre varios), la entrada de
    Caja General y su corte, o por qué todavía no se puede saber. El «Todavía no se mide» se fue.
  - **Debajo de 68.75rem** el detalle se abre en `app-side-peek` (CSU.UI.3).
  - CSU.UI.1: el «último cobro» es el de hasta hoy; los fechados en el futuro se dicen y un clic los busca (el
    buscador ahora encuentra por fecha de cobro y por estado de llegada). CSU.UI.6: encabezados a 12 px. CSU.UI.9:
    desplegar, enlaces y «Actualizar» a 44 px con puntero grueso. CSU.UI.10: el subtítulo en un renglón.
  - La ayuda de la pantalla (`context-help.dictionary.ts`) suma el grupo «¿Llegó el dinero?»: llegó, por saber, sin
    conciliar, sin depósito, venta sin forma de pago y «Mostrar».
  **Verificado en nivel A** (2026-11-27, la pantalla viva en los 3 perfiles contra `pg-prod` en sólo lectura, API
  local con CSU.29; `…/facturas` servida con la respuesta que arman las MISMAS funciones de CSU.30 contra prod,
  porque el `dist` local es anterior; escrituras bloqueadas; guiones `C:\DEV\_tmp\csu-visual\prueba31.js`):

  | Criterio | Antes | Después |
  |---|---|---|
  | CSU.UI.1 | «último cobro: 13/12/26» | «último cobro: 26/11/26 · 1 cobro con fecha posterior a hoy» (un clic lo busca) |
  | CSU.UI.2 | 0 de 4 indicadores llevan a sus cortes | **los 3 indicadores y los 5 números de la frase dan, en la pista, su mismo número** (189 · $19,886,107.18 · $5,682,259.07 · 93 · 121 · 184 · 103 · 33), en los 3 perfiles; «Mostrar» con sus 9 números |
  | CSU.UI.3 | el detalle a 54 px (celular) y 69 px (Fold) del borde, detrás de la barra | panel lateral con el título a la vista en Fold y celular; Escape lo cierra y el foco vuelve a la fila |
  | CSU.UI.4 | 9 renglones sin rótulo por corte | cada celda apilada con su rótulo («Monto», …) |
  | CSU.UI.5 | 9 columnas; el Fold se desplaza 47 px dentro de la tabla | 8 columnas; 0 px (716/716) |
  | CSU.UI.6 | encabezados a 16 px | 12 px |
  | CSU.UI.9 | 28×28 al dedo (20×28 en celular); enlaces de 18 px | 0 objetivos bajo 44 px en Fold y celular |
  | CSU.UI.10 | subtítulo de 6 renglones en celular | 1 renglón en escritorio y Fold, 3 en celular (sin cortes raros) |
  | Contraste AA | — | 0 fallas en claro y oscuro (el enlace de la frase, lo más justo: 4.54 en claro, 5.87 en oscuro); en Alto Contraste el número de la frase conserva su subrayado |

  El detalle de `0000161`: «El dinero del corte llegó: $173,631.85 en 4 depósitos del 03/11/26 al 09/11/26 a STDR
  1604», la venta sin forma de pago $89,436.19 con su venta del turno, **sus 7 facturas de contado del turno** (4
  «TK Contado» que la maqueta no mostraba) y cada depósito con su renglón del banco (uno: «un abono que cubre este y
  otros depósitos», $146,040.00). La prueba encontró y se corrigió: columnas de facturas pegadas, 15 px que aún se
  desplazaban en el Fold, un enlace de 37 px de ancho, los ceros del folio del ticket y el texto de la nota.
  **Pruebas:** `finanzas-cortes-sucursales.llegada.spec.ts` 29/29 (las de la pantalla, 79/79; con la ayuda, 106/106);
  **15 mutantes, los 15 mueren**. Tipos de la plantilla: `ngc` sobre el componente aislado, 0 errores, con su
  negativa en rojo (TS2339) — ⚠️ sobre la app entera la revisión de plantillas NO corre mientras el árbol traiga un
  error de tipos ajeno (hoy `autoabasto-a-mano.component.ts`, de otra sesión, sin commitear): la negativa salía verde.
  `check:pantalla` 0 nuevas; eslint 0 errores; `lint:boundary` sin hallazgos.
  **NO MEDIDO:** lector de pantalla; zoom 200 % y reflujo a 320 px; el tiempo en prod (CSU.UI.11); el `GET …/facturas`
  real (sólo su respuesta, calculada); el marco creció ~95 px en escritorio por la frase (la primera fila de sucursal
  pasó de 501 a ~600 px): se cambió por las tarjetas de la maqueta, pero no se recortó.
  **Revisión independiente del diff (2026-11-27)**, verificada en el código y medida en prod antes de tocar nada:
  - un corte saldado sólo con devoluciones o ajustes (puente) decía «Llegó» con $0 llegado → «Saldado con devoluciones
    o ajustes», y «Llegó todo» en el día exige dinero llegado (0 casos del 1 al 25-nov);
  - «sin conciliar» decía «no están ni en el banco ni en Caja General» → dice que falta el testigo, no el dinero;
  - un corte sin caja-turno, o con la venta del turno sin ligar, decía «Ningún ticket de este turno se facturó» sin
    haber buscado → «No se pueden buscar…», y no se piden;
  - un filtro de llegada sobrevivía a una recarga sin medición (lista vacía que se lee «ninguno») → se quita;
  - el enlace «N conteos fuera de corte» abría una lista de cortes → la pista dice cuántos conteos hay en la lista y
    cuántos caen en días sin cortes;
  - en el backend: el último día del libro y los asientos cancelados (ver CSU.26), y la orilla del rango en facturas
    (CSU.30: el ticket del primer o último día buscado sin corte es «otro periodo», no «sin corte»).
  Con la regla nueva de CSU.26 los números de la frase cambian: «por saber» 93 → **119** cortes, «sin conciliar» 121 →
  **92**; «con dinero que ya llegó» sigue en 549. Las llaves sin sub-tipo (`c5`) que señaló la revisión: **0 colisiones**
  medidas (U-A-5, U-D-5 y U-D-12 todas con sub 1; las notas U-A-21/25 sin folios repetidos entre subs). Pruebas: el
  spec de la pantalla 35/35, finance 139/139; **8 mutantes de los arreglos, los 8 mueren**.
  **🚀 en prod desde el 28-nov (#652); verificado el 2026-11-30 (§13) salvo el tiempo:** CSU.UI.11 no pasa (la
  consulta del mes tarda 1.6–1.9 s, 5.9 s la primera) → `[CSU.33]`. **Falta para ✅:** CSU.33 y que Edgar firme D1–D2.
- [ ] **[CSU.32]** 🧪 **Pestaña «Facturas de contado» y el rastro de una factura; el buscador acepta factura y
  ticket** — 2026-11-26. **Capa:** C3. **Depende de:** CSU.30. Pantallas 3 y 4 de la maqueta; descarga a Excel.
  **Criterios de la prueba visual (§10):** CSU.UI.2 (sus indicadores filtran), CSU.UI.4 (filas con rótulo en
  celular), CSU.UI.12 (se pide por sucursal).
  **Hecho (2026-11-29, diseño en §12):** tercera pestaña de «Cortes y arqueos» (`/finanzas/cortes-sucursales/facturas`,
  permiso de Cortes, sin permiso nuevo). Arriba 4 indicadores que filtran (facturas, «su corte ya llegó», «esperan el
  depósito», con nota de crédito) y «Además:» con el resto (por saber, sin conciliar, sin corte, facturadas otro día),
  cada número abre su lista; «Por tipo» de la API, cada tipo filtra; la lista (8 columnas, 50 por página, rótulos en
  celular) con «A dónde» = la cuenta del corte cuando es UNA y «N cuentas» cuando se repartió; el **rastro** en panel
  lateral: la respuesta (en qué corte entró y dónde está su dinero) y 4 pasos (factura y notas · ticket · corte y su
  venta del turno · depósitos y dónde está cada uno). Buscador por folio con o sin ceros y con su tipo, ticket
  (`3-5114`), nota, corte, cuenta, cliente o monto. Excel de lo que se ve. Ida y vuelta: el folio en el detalle del
  corte (CSU.31) abre su rastro (`?factura=<tipo>-<folio>`) y el rastro abre su corte (`?corte=<clave>`, Cortes lo
  abre con su día). **API:** cada factura trae su `estado` (la MISMA regla que `por_corte`) y la respuesta el
  `plazo_cobro_dias`; las frases de la llegada salieron a `cortes-sucursales.shared.ts` para que las dos pestañas
  pinten igual (ADR-056).
  **Verificado:** en prod (sólo lectura, 1–28 nov) el estado de cada factura suma exactamente `por_corte` de su tipo,
  en la red y en Morelia Abastos; spec 18/18 (pantallas de Cortes 85/85), finance 141/141; `ngc` aislado 0 con
  negativa (TS2339) y `tsgo` 0 con negativa (TS2741); `check:pantalla` 10/10 reglas sin deuda. **Prueba visual en
  nivel A, 3 perfiles**, con la vista local y la respuesta de facturas armada por las funciones nuevas contra prod:
  los 4 indicadores y los 4 números de «Además» dan su mismo número en la lista (559 · 112 · 157 · 4 · 276 · 7 · 7 ·
  21); la Métrica 3 = **1 búsqueda + 1 clic** (`ud121-376` → el rastro de `0000376`: corte `0000161`, Santander
  1604, los 4 depósitos en el banco); el panel con el título a la vista en Fold y celular, Escape devuelve el foco a
  la fila; sin desborde (1440/1440, 750/750, 390/390); contraste AA en claro y oscuro (lo más justo: el enlace, 5.0);
  el Excel se descarga; 0 errores de consola propios. La prueba encontró y se corrigió: la cabecera del celular (el
  título a una palabra por renglón y la píldora encima), los espacios de «Además» y el indicador marcado sin filtro.
  **NO MEDIDO:** el `GET …/facturas` nuevo en la API real (la local es del 26-nov; la respuesta se sirvió desde las
  mismas funciones); el tiempo en prod; lector de pantalla. **Heredado:** filtros bajo 44 px al dedo (CSU.UI.13).
- [ ] **[CSU.33]** 🚀 **La lista de cortes no espera a la llegada: un mes abre en menos de 1.5 s** — 2026-11-30.
  **🚀 en prod desde el 2026-12-02 (#679); medido en prod el 2026-12-04 (§15b).** La consulta de la lista, 1.04–1.18 s
  (antes 1.56–1.88); la lista en pantalla, 1.66–1.86 s desde entrar (antes 2.05–2.35). **Falta para ✅:** la mediana en
  pantalla es 1.86 s y el criterio pide menos de 1.5 s; y en toda la red la pantalla salta al llegar el anexo
  (CLS 0.275 → `[CSU.33b]`).
  **Capa:** C2+C3. **Depende de:** que #656 (CSU.32) entre a `main`, porque toca el mismo componente y el mismo
  servicio. **Por qué:** CSU.UI.11, medido en prod el 2026-11-30 (§13). La consulta de noviembre tarda **1.56–1.88 s**
  y la primera del día **5.87 s**. La pantalla tiene la cifra de «Llegó a la empresa» a los 2.05–2.35 s (7.49 s la
  primera). La regla de §10: «si pasa de 1.5 s, la llegada se pide aparte (no bloquea la lista)».
  **De dónde salen los segundos** (`csu29-respuesta-prod.js`, noviembre completo, desde fuera del clúster):
  - la respuesta de siempre: **1,268 ms**;
  - el anexo, con sus dos consultas en paralelo: **590 ms**;
  - el armado: 24 ms.
  En el navegador el JSON pesa **3.8 MB**. El peso comprimido en el cable: NO MEDIDO (la intercepción de la prueba
  lo oculta).
  **Lo que este item NO alcanza:**
  - Sacar la llegada deja la lista en ~1.3 s: baja de 1.5 s, pero queda **lejos de los 500 ms**. Lo que sobra es la
    respuesta de siempre (el motor de Edgar), y este item no la toca.
  - Por qué la primera carga del día tarda 5.9 s: NO MEDIDO (¿la caché de la base fría?).
  **De paso:** el `GET …/facturas` de UN corte tarda **1.32 s** por 6 KB, porque arma los cortes de la red del día
  aunque se pida una sucursal (lo que ya nombraba CSU.29b).
  **Criterio:** la lista con sus indicadores en menos de 1.5 s (mediana de 3 cargas en prod). La llegada se pinta
  después, con su «midiendo…» declarado y nunca como cero (ADR-056). Medición antes y después en prod (regla 15).
  **Medido HOY, antes de tocar nada** (2026-12-01, `csu33-partes` en `C:DEV_tmp`: cada paso de `list()` con las consultas
  sacadas del código, noviembre, 3 vueltas, tiempo en la base sin red): la lista son 6 consultas en serie, **368–387 ms**
  (cortes 165 y cobros 170; el resto, menos de 40); el anexo, **441–522 ms** (la venta del turno; la llegada, 206–222).
  En la API de prod la espera era de 1.34–1.68 s: el resto es armado, JSON y red.
  **Hecho (2026-12-01, diseño en §15):**
  - **API.** `GET …/cortes-sucursales?llegada=aparte` da la lista sin el anexo y con `llegada_aparte: true`.
    `GET …/cortes-sucursales/llegada` da el anexo (`CortesLlegadaAnexo`) por el MISMO camino: `cortesDelPeriodo` +
    `anexarFacturaAlBanco` + `anexoDeLaRespuesta`. Sin la opción, la lista de siempre, para las facturas y para
    cualquier otro consumidor. Mismo permiso, mismo alcance.
  - **Pantalla.** Pide los dos EN PARALELO y pinta la lista en cuanto llega.
    - Hasta que llega el anexo dice «midiendo» en la cifra, la frase, «Mostrar», la celda «¿Llegó?» y el detalle;
      la frase guarda el lugar de lo que va a decir.
    - Si el anexo falla, dice «no medido» y quita el filtro de llegada.
    - Una API que no conoce la opción manda la lista completa, y el anexo se cancela.
    - El anexo de una carga anterior no se cuelga de la nueva.
  **Verificado:**
  - **Contra prod, con datos reales** (`database/scripts/csu33-anexo-prod.js`): lista + anexo = la respuesta de siempre,
    **campo por campo** (849 cortes, 1,601 depósitos). Su control negativo sale rojo. El peso de la lista baja de
    2,057 a **1,306 KB** (gzip de 174 a 124 KB; sin los conteos del cajero); el anexo pesa 877 KB (61 KB).
    ⚠️ **Corregido el 2026-12-04 (§15b):** con la API real la lista aparte pesa **3,430 KB** contra 4,247 de la
    completa (−19 %), y el anexo 947 KB. Los 1,306 KB no traían los conteos del cajero, que son la mayor parte.
  - **Pruebas:** en finance, `llegada-aparte` 6 y el arranque con la ruta nueva 6. En la vista,
    `finanzas-cortes-sucursales.aparte.spec.ts` 14.
  - **22 mutantes, los 22 mueren** (3 de ellos, de la reserva de la frase).
  - **Prueba visual en nivel A, 3 perfiles.** La lista al instante y el anexo 2.5 s después; escrituras bloqueadas.
    - El estado «midiendo» se ve completo, con contraste de 7.03 en claro y en oscuro, y el anexo se cuelga solo.
    - **La prueba encontró un salto:** al llegar el anexo la frase crecía y bajaba la pantalla 21 px en escritorio,
      86 en el Fold y 136 en el celular (DESIGN §V pide CLS 0).
    - **Con la reserva:** 0 px, 0 px y 10 px. Los 10 px del celular son la letra de un valor de texto del
      `MetricStrip` compartido (7 px, igual que su «No medido» de siempre) y 2 px de la frase.
  **NO MEDIDO:**
  - ~~el tiempo en prod después de soltar~~ → medido el 2026-12-04 (§15b);
  - por qué tarda la primera del día (ahora 2.98 s la lista, antes 5.87 s la completa);
  - la carga extra en la base: el anexo vuelve a armar la lista. En prod, la petición del anexo tarda 1.47–1.83 s
    (5.96 s la primera), en paralelo; cuánto de eso es la lista armada otra vez: NO MEDIDO.
- [ ] **[CSU.33b]** 🧪 **La frase guarda lugar para todo lo que va a decir: CLS 0 en toda la red** — 2026-12-04.
  **🧪 en código 2026-12-04 (diseño y medición en §15c):** la tabla no se mueve al llegar la llegada en los 12 casos
  de la prueba visual (3 perfiles × 4 casos); en el caso de prod el CLS baja de 0.275 a 0.050 en escritorio.
  **Queda:** en el Fold, con nada pendiente, CLS 0.11 por las tarjetas del `MetricStrip` (CSU.UI.17); falta PR,
  soltar y medir en prod.
  **Capa:** C3. **Por qué:** CSU.UI.16, medido en prod (§15b). En noviembre, sin sucursal, al llegar el anexo la tabla
  de sucursales baja **21 px** y el CLS es **0.275** (malo: pasa de 0.25). **Causa probable** (NO verificada renglón por
  renglón): la frase final nombra **dos** cuentas sin estado de cuenta (STDR 1604 llega al 10/11/26; BBVA 2182 llega
  al 03/12/26) y `RESERVA_LLEGADA` guarda lugar para una. Con la sucursal 08 (una cuenta), la tabla no se mueve.
  ⚠️ **Corregido al medirlo (§15c):** la segunda cuenta era la causa menor. De los 92 caracteres que faltaban, 59 eran
  la primera oración (lo que llegó con su % y las devoluciones), 28 la segunda cuenta y 5 cifras más anchas. Y en el
  Fold y el celular había dos causas más: cada número-enlace es una caja de 44 px al dedo, y la tira de cifras se
  reacomodaba cuando la nota de «Llegó» crecía.
  **Criterio:** en prod, la tabla no se mueve al llegar el anexo, en toda la red y por sucursal, con una y con dos
  cuentas por saber; prueba visual en los 3 perfiles.
- [ ] **[CSU.34]** 🧪 **El detalle del corte, en un trazo: corte → conteo → depósito → banco** — 2026-11-30.
  Pedido de Francisco al revisar en prod: *«más legible en un trazo: corte, conteo, depósito»*. **Capa:** C2+C3.
  **Por qué:** la liga con el banco vive en el paso 3, debajo de la venta y del arqueo. Para seguir el dinero de un
  corte hay que leer los tres pasos. Además, el paso 3 **afirma algo falso** (CSU.UI.15).
  **Lo que pide:**
  - El trazo arriba del detalle: el corte (fecha, caja-turno, monto), el conteo del cajero (efectivo contado contra
    esperado) y, por cada depósito, una fila depósito → renglón del banco o entrada de Caja General, con su fecha y
    su estado. Cada nodo baja a su paso, donde queda el desglose.
  - Dos datos que la respuesta todavía no trae:
    - el **total del depósito**: `SQL_LLEGADA` ya lo lee (`h.total`) y no llega al contrato;
    - **cuándo lo ligó Bancos**: `bank_recon_matches.created_at`, que contesta «¿en qué momento se une?».
  - Si el depósito se repartió, se nombra el otro corte y se abre desde ahí.
  **Caso de prueba** (8 Esquinas, 22-nov). El corte `0000204` cerró el 22/11 a las 15:48, por $68,323.62. El 23/11
  se depositaron $90,000.00 en efectivo en Santander 2169: `UA0501-0000401` «VENTAS 22/11/2026 8E», repartido en
  $68,323.62 a `0000204` y $21,676.38 a `0000205`. El 25/11 a las 15:37, Bancos lo casó (`motor-tes`) con STDR 2169
  23/11 $90,000.00 «DEPOSITO EN EFECTIVO».
  **Hecho (2026-11-30, diseño en §14):**
  - **API:** `CobroLlegada.total_deposito` y `CobroRenglonBanco.ligado_en` (`null` = no se midió). `SQL_LLEGADA` los
    lee de `h.total` y de `bank_recon_matches.created_at`, en hora de México.
  - **Pantalla:** «Del corte al banco» arriba del desglose, y el paso 3 se va. Las paradas:
    - «Corte» baja a la venta del turno (`#cs-venta-t`);
    - «Conteo» baja a lo que contó el cajero, con `celdaDelCajero`, la misma regla que la columna de la lista;
    - un «Depósito N de M» por cada depósito, con su nota (`notasDelDeposito`) y dónde llegó, más la hora de la liga.
    El folio del otro corte lo abre (`abrirCorte`: su sucursal y su día).
  - **El mismo arreglo en el rastro de «Facturas de contado».** Ahí el otro corte sólo se nombra si viene en la
    respuesta, que trae los cortes CON facturas; si no, la nota dice «Kepler aplicó $X fuera de este corte», que es
    cierto. Medido en `0000219` (8 Esquinas): su depósito de $90,000.00 está en 4 cortes y Facturas sólo trae uno.
  **Verificado:**
  - **El defecto, medido en prod con la función nueva** (noviembre, 1,831 cobros en 819 cortes):
    - «cubre este y otros depósitos»: 588 → **14**, las 14 ciertas (Zamora, lote o grupo);
    - **638 repartidos**: 613 nombran su corte, 20 además lo que quedó fuera del periodo y 5 dicen «fuera de este
      corte»;
    - 102 «centavos» y 0 «distinto».
  - **La consulta nueva en prod:** las invariantes siguen en 0 fuera. El anexo pasó de 590 a 532 ms y el peso, de 155
    a 163 KB comprimidos.
  - **Pruebas:** spec `finanzas-cortes-sucursales.trazo.spec.ts` 25/25; Facturas +1; finance +5 (146/146); en la
    copia limpia, finanzas de la vista 2,268/2,268.
  - **Tipos:** `ngc` aislado 0, con su negativa (TS2339); `tsgo` 0, con su negativa (TS2741).
  - **Compuertas:** `check:pantalla` 0 nuevas en las dos pantallas; unidades, cifra, montos, teclado y motion en
    verde; eslint 0 errores. `estilos` y `cascada` salen rojos sólo por deuda ajena (Pagos de otra sesión y la base
    de `origin/main`).
  - **Prueba visual en nivel A, 3 perfiles.** Vista local servida desde una copia limpia; la API local, a la que se
    le puso la llegada armada contra prod con las MISMAS funciones; escrituras bloqueadas.
    - `0000204`: «El depósito es de $90,000.00; $21,676.38 se aplicaron al corte 0000205» y «Bancos lo ligó el
      25/11/26 a las 15:37». El folio abre `0000205`, que muestra sus 4 depósitos y «$0.10 menos que el depósito».
    - Zamora `0000097`: la frase cierta sigue.
    - Navegación: «Corte» y «Conteo» llevan el foco a su desglose.
    - Sin desborde (1440/1440, 750/750, 390/390); 0 objetivos bajo 44 px al dedo.
    - Contraste: 7.73 en claro y 6.91 en oscuro; el folio, 5.0.
  - **18 mutantes, los 18 mueren** (en la copia limpia): entre ellos, volver a comparar contra lo aplicado, quitar el
    &ngsp; del folio, juzgar el conteo con otra regla y que Facturas no use la nota.
  **La prueba corrigió el diseño:**
  - Angular recortaba el espacio antes del folio («al corte0000205»). Ahora va con `&ngsp;` y una prueba lo cuida.
  - El conteo de `0000204` es **$60,962.50 declarados**, no $61,177.82: ésos son los que Kepler esperaba en bruto.
    Menos $215.39 de devoluciones, la diferencia es $0.07, y por eso cuadra.
  **NO MEDIDO:** el tiempo en prod (va con CSU.33); lector de pantalla; el GET …/facturas real con los campos
  nuevos (se sirvió el armado por las mismas funciones); `tsgo` no tipa los specs de `libs/finance`.

## 8. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Dos manos en el mismo componente | Francisco (D2 = b) | CSU.21–25 de Edgar tocan `finanzas-cortes-sucursales.component.ts` | mirar `origin/main` antes de C3 y tocar el componente en un bloque |
| **Santander 1604 sin pasar al banco** ($5,672,784.87 «todavía no se puede saber» del 1 al 25-nov) | Edgar (BFU) / Tesorería | su libro termina el 10-nov; es la única cuenta de banco activa sin `statement_source_since` | «Usar el banco» en Bancos (CB.60b); la conciliación vuelve a casar sola (CB.53). Esta pantalla NO lo rodea |
| Lo no hallado de Zamora Centro | por asignar | depósitos partidos por día de venta | regla por concepto (§2), medida antes de pintarla |

## 9. DoD

- [ ] Métrica 1 y 2 re-medidas con la consulta del servicio (no con el script) y comparadas con §2
- [ ] Los 5 controles de §1 en las pruebas, con una prueba negativa por clase
- [ ] Ningún peso se pinta «llegó» sin renglón de banco o asiento de Caja General
- [ ] Permiso `FINANCE_CORTES_VER` repartido (ya lo está: CSU.1/CSU.6) y la pestaña nueva en el menú
- [ ] `check:pantalla` sin fallas nuevas; prueba visual en los 3 perfiles
- [ ] Tracker, log y CHANGELOG al cerrar
- [ ] Edgar firma D1–D2

## 10. Prueba visual de la pantalla de hoy — criterios de CSU.31/32 (2026-11-27)

**Nivel A** (la pantalla viva, `auditoria-diseno` §5): vista en `localhost:4200` y API local (el `dist` del
26-nov 23:51, que ya trae CSU.29) contra `pg-prod` en sólo lectura; noviembre, la red, usuario `superoot`;
escritorio 1440×900, Fold 7 abierto 750×832 táctil y celular 390×844 táctil. Recorrido: entrar → elegir Morelia
Abastos → desplegar un día → buscar `0000161` → abrir el corte; más cargando, falla (500 y «Reintentar»),
septiembre, teclado, oscuro y Alto Contraste. Toda escritura bloqueada (sólo se intentó la telemetría). Guiones
fuera del repo: `C:\DEV\_tmp\csu-visual\` (`prueba.js`, `recorrer.js`); cada instrumento con su control
(contraste 21 / 4.48; buscar un folio conocido; `--tap-min` aplica en táctil y no en escritorio).

**La prueba de la frase.** Hoy la pantalla contesta *«¿cuánto vendió cada caja y cuánto falta cobrar?»* **y**
*«¿cuadró el arqueo?»*. CSU.31 le agrega *«¿llegó el dinero?»*. Tres preguntas en una pantalla sólo caben si cada
corte las contesta en **un** estado y la respuesta del periodo va primero (pantalla 1 de la maqueta); sumar una
franja o columnas por pregunta es lo que hoy ya satura la vista (CSU.UI.5, CSU.UI.10).

**Jerarquía para CSU.31:** primario = la respuesta del periodo (una frase y sus cifras) · secundario = la lista
por día con su estado · terciario = folios, cajas y cuentas.

| # | Sev | Lo que se midió y lo que cuesta | Ley | Criterio de aceptación |
|---|---|---|---|---|
| CSU.UI.1 | 🔴 | La pista dice «último cobro aplicado en Kepler: **13/12/26**» con hoy 27/11: un cobro con fecha futura en Kepler (`04 UA0501-0000134`, $275.31) es el máximo, y la pantalla lo publica como frescura en la red y en cada sucursal | Ley 0 · ADR-056 · Cruce 2 | La fecha es la última **≤ hoy**; los de fecha futura se declaran («1 cobro con fecha posterior a hoy en Kepler») y se encuentran con el buscador. Prueba negativa: un cobro futuro en el spec no mueve «último cobro» |
| CSU.UI.2 | 🔴 | Ninguna cifra de arriba lleva a sus cortes: 0 de 4 indicadores se tocan; buscar «sin cuadrar» da **0** (los 189 se encuentran abriendo 208 días en 3 páginas); «$2,295,215.00 con más de 3 días» no tiene filtro («Sólo con saldo» da 184 cortes revueltos con los que están en plazo); los 385 conteos fuera de corte sólo se ven día por día. Las cifras nuevas (llegó, venta sin forma de pago, por saber, sin conciliar) nacerían igual | Cruce 1 · Q.4 | Cada indicador —los de hoy y los nuevos— filtra la lista: al tocarlo se ven exactamente esos cortes y la pista dice «N de N»; «Quitar filtro» lo deshace. Prueba: filas filtradas = cifra del indicador |
| CSU.UI.3 | 🔴 | En celular y Fold el detalle del corte se abre **debajo de toda la lista**: su borde queda en y=790 de 844 (detrás de la barra inferior); en el Fold asoman 69 px. Tocar un corte no cambia nada a la vista, y ahí vive el paso «Llegó a la empresa» | Visibilidad · Doherty (se pierde el hilo) | Debajo de 68.75rem el detalle se abre en `app-side-peek` (o la vista baja a su título con el foco ahí); al cerrarlo, el foco vuelve a la fila. Medido en los 3 perfiles: el título del detalle dentro de la vista después del toque |
| CSU.UI.4 | 🟠 | En celular, la tabla de cortes del día y la de «contado fuera de un corte» se apilan **sin rótulos**: 9 renglones sin nombre por corte («$173,631.85 / $173,631.85 / $0.00 / Cobrado…»); no se sabe cuál es Monto y cuál Cobrado | Cruce 2 · Comprensión | Cada celda apilada lleva su rótulo (`data-label`, como las filas de día), o la fila apilada se reduce a lo que decide, con rótulo |
| CSU.UI.5 | 🟠 | En el Fold la tabla del día (9 columnas) se sale 47 px y corta «Billetes y monedas»; el encabezado fijo, de 3 renglones, tapa la primera fila de días. Si CSU.31 **suma** columnas, la cortada sería la de la llegada | Tablas · Tesler | A 750 px ninguna columna se corta (sin desplazamiento lateral dentro de la tabla): la llegada **reemplaza o funde** columnas, no se suma |
| CSU.UI.6 | 🟠 | Encabezados de las tablas principales a **16 px/600**, más grandes que las celdas (14 px) e iguales al título de la sección; con su sub-rótulo bajan a 3 renglones. En la misma lista conviven dos estilos de encabezado (16 px arriba, 11 px en mayúsculas en la anidada) | Q.5 · Jerarquía | Encabezados del tamaño de la celda o menores, un solo estilo; la jerarquía de arriba, por escala de letra y contraste, no por cajas |
| CSU.UI.7 | 🟠 | «sin cuadrar» sale rojo en **8 de 8** sucursales (189 de 737 cortes, 26 %): el rojo ya no distingue; la sucursal elegida se pinta entera en color de acción y se lee como alarma; una celda de día junta verde, rojo y azul | Color · Von Restorff | Presupuesto: neutro + acción (sólo selección y botón principal) + rojo sólo para lo que está mal. «Llegó» va neutro, no verde; rojo sólo para «sin conciliar» y «sin depósito» vencido (D5); «por saber» neutro con su texto |
| CSU.UI.8 | 🔴 | Con CSU.29 desplegado y sin CSU.31, el paso 3 diría «Todavía **no se mide**» con la llegada ya en la respuesta (medido en local: la respuesta trae `llegada`) | Ley 0 · ADR-056 | CSU.29 y CSU.31 se sueltan juntos. Si la medición falla (`llegada: null`) se dice «No se pudo medir la llegada», nunca «no llegó» |
| CSU.UI.9 | 🟠 | Al dedo: el botón de desplegar mide 28×28 (20×28 en celular), «ver todas / limpiar / desplegar todos» 18 px de alto, «Actualizar» 28 px. Control: lo que ya usa `--tap-min` (el aviso «Cajero») sí llega a 44 | Fitts | Todo lo nuevo y lo que CSU.31 toque, ≥ 44 px con `pointer: coarse` vía `--tap-min` |
| CSU.UI.10 | 🟠 | Marco contra trabajo: en escritorio el 62 % de lo visible es marco antes de la primera fila y la lista de cortes empieza bajo el pliegue; en celular el encabezado mide 240 px (subtítulo de 6 renglones, «CONTADO» en uno propio), el primer monto está a 626 de 694 px y el primer día a 4.4 pantallas (8 tarjetas de sucursal de 242 px). Con el detalle abierto, 59 montos a la vista; «$173,631.85» 5 veces | Carga · Hick · F | La respuesta del periodo va arriba en una frase y CSU.31 no agrega franjas: lo nuevo reemplaza (una cifra que ya no decide) o entra en lo que hay; el subtítulo en un renglón |
| CSU.UI.11 | 🟠 | La respuesta de noviembre pesa **3.4 MB** de JSON (737 cortes; comprimida en el cable) y tarda 1.1–1.2 s con la API local (3.6 s la primera vez); la regla es < 500 ms. **En prod (2026-11-30, §13): 1.56–1.88 s, y 5.87 s la primera del día; 3.8 MB de JSON → no pasa: `[CSU.33]`** (🧪 en código 2026-12-01: la llegada aparte; medir después de soltar) | Doherty · Rendimiento | Medir en prod antes y después de soltar CSU.29+31; si pasa de 1.5 s, la llegada se pide aparte (no bloquea la lista) |
| CSU.UI.12 | 🟡 | La pestaña de facturas de la red pesa 197 KB comprimidos contra 33 KB por sucursal (CSU.30) | Rendimiento | CSU.32 pide por sucursal |
| CSU.UI.13 | 🟠 | **Heredado, del sistema (2026-11-29, prueba de CSU.32):** en el Fold, con puntero táctil, los filtros miden menos de 44 px al dedo — buscador y calendario 38 px, selectores 35 px — **igual en Cortes / Sucursales** (ya en prod). Son los controles de PrimeNG sin regla táctil en `styles.css` (sólo existe la de 16 px contra el zoom de iOS) | Fitts · 44 px | No se arregla en CSU.32: es un cambio global de CSS que toca todas las pantallas. Item propio del sistema de diseño, con su prueba en varias pantallas |
| CSU.UI.14 | 🟡 | **En prod (2026-11-30, lo vio Francisco):** «Mostrar» ofrece «Días con conteos fuera de corte · 414». Ese 414 son **cortes** (como en todas las opciones), pero se lee como 414 días, y noviembre no tiene más de 240 días-sucursal | Cruce 2 · Comprensión | La etiqueta nombra lo que cuenta su número: «En días con conteos fuera de corte», con una prueba de que ninguna opción nombra otra unidad (y su negativa). Arreglado en local; sale con el siguiente PR |
| CSU.UI.15 | 🔴 | **En prod (2026-11-30, medido en noviembre completo):** el paso 3 dice «un abono que cubre este y otros depósitos» cuando el renglón del banco ≠ lo **aplicado a este corte**. Sale **588 veces y es cierto en 14**: los abonos que Bancos casó por lote o agrupados, todos de Zamora Centro. **En 476 el depósito se repartió entre varios cortes**: el banco es igual al total del depósito (`0000204`: banco $90,000.00 = `UA0501-0000401`, que dio $68,323.62 a este corte y $21,676.38 al `0000205`). **En 98 el banco difiere del depósito por centavos** (redondeo o comisión, casado con tolerancia) | Cruce 2 · Ley 0 | La frase sale de comparar contra el **total del depósito** y el tipo de pareo. Repartido → «el depósito es de $X; $Y fueron al corte Z». Con tolerancia → «el banco registró $X ($d de diferencia)». Sólo lote o grupo → «un abono que cubre este y otros depósitos». Con prueba por caso y su negativa. **Arreglado en CSU.34 (local, 2026-11-30): 588 → 14, las 14 ciertas** |
| CSU.UI.16 | 🟠 | **En prod (2026-12-04, medido en noviembre sin sucursal):** al llegar la llegada (CSU.33), la tabla de sucursales baja **21 px** y el CLS es **0.275**. La frase final nombra dos cuentas sin estado de cuenta (STDR 1604 y BBVA 2182) y la reserva guarda lugar para una (causa probable). Con la sucursal 08 la tabla no se mueve (CLS 0.0325) | DESIGN §V · Respeto | `[CSU.33b]` 🧪 (2026-12-04): la tabla ya no se mueve en ningún perfil (§15c) |
| CSU.UI.17 | 🟡 | **Heredado, del sistema (2026-12-04, prueba de CSU.33b):** la tira de cifras (`MetricStrip`) acomoda sus tarjetas por lo ancho de su texto. Cuando una nota cambia de largo, las tarjetas se reacomodan dentro de la tira aunque la tira no cambie de alto. En el Fold, en un mes sin nada pendiente, eso es un CLS de 0.11 con la tabla quieta | DESIGN §V · Respeto | Columnas estables en `MetricStrip` (componente compartido, todas las pantallas): item del sistema de diseño, no de esta pantalla |

**Lo que pasa (✓):** contraste AA sin fallas en claro y oscuro, en los 3 perfiles (lo más justo: pastillas ámbar
4.52 y verde 4.57); cargando, falla con «Reintentar» que funciona y el aviso de septiembre; `/` lleva al buscador y
el foco se ve en todo el recorrido; ningún perfil se desplaza de lado; en Alto Contraste las pastillas conservan
borde y texto (medido por estilo).

**NO MEDIDO:** lector de pantalla, zoom al 200 % y reflujo a 320 px, la respuesta al toque (INP) y el tiempo en
prod.

**Veredicto de la pantalla de hoy, por capa:** Veracidad 🔴 (CSU.UI.1, .2) · Visibilidad 🔴 en celular y Fold
(CSU.UI.3) · Comprensión, Tablas, Jerarquía, Color y Rendimiento 🟠 · Contraste, estados y teclado ✓. Las 🔴 son
criterio de CSU.31: no pasa a 🚀 sin ellas.

## 11. CSU.31 — el diseño, antes de la plantilla (2026-11-27)

Los doce pasos de `diseno` §0a, cortos; la maqueta aprobada (pantallas 1 y 2) se respeta salvo donde §10 la corrige.

1. **Propósito.** *«¿Dónde está hoy el dinero que vendió cada caja?»* — por cobrar en Kepler, aplicado sin testigo,
   o ya en el banco o en Caja General. Absorbe «¿cuánto falta cobrar?»; «¿cuadró el arqueo?» sigue en el detalle
   (paso 2), como hoy.
2. **Quién entra** (`analytics.ui_usage`, 30 días al 27-nov): `finanzas_operativo` 339 consultas en 24 días ·
   `encargado_tienda` 125 en 15 (sólo su sucursal) · `superadmin` 24 · `direccion` 19 · `contabilidad` 10 · otros 5.
   En celular: 1 persona-día contra 55 en computadora (`uso-movil.js`): se diseña para escritorio y no se rompe
   en el Fold ni en el celular.
3. **El estado real** (CSU.27, 1–25 nov, 707 cortes): llegó 368 · por saber 84 · parcial 53 · sin conciliar 118 ·
   sin depósito 84. Lo que más pesa es «por saber» ($5.67 M en Santander 1604): **es lo primero que se dice**, con
   la cuenta y hasta qué día llega su libro.
4. **Nivel 0, en este orden:** la respuesta del periodo en una frase (reemplaza el renglón «Periodo …»; no es una
   franja nueva) → 5 indicadores (Vendido · Cobrado en Kepler · **Llegó a la empresa** · Pendiente de cobro · Sin
   cuadrar) → la lista por día.
5. **Qué NO se ve:**

   | Pieza de la maqueta o de hoy | Decisión | Por qué |
   |---|---|---|
   | Tarjetas «Lo que hay que revisar» (maqueta) | fuera | son filtros vestidos de franja (CSU.UI.10); las mismas cifras filtran desde la frase y el selector |
   | Columnas «Llegó» y «A dónde» en la lista (maqueta) | fuera | la tabla ya se corta en el Fold (CSU.UI.5): el estado de llegada **reemplaza** la columna «Cobro»; la cuenta va en el detalle, por depósito |
   | Columna «Caja» de la tabla del día | se funde en «Corte» (renglón de abajo) | una columna menos para que quepa en 750 px |
   | Paso «Llegó a la empresa» separado del de cobros (maqueta) | se funden: cada depósito dice debajo dónde llegó | el mismo depósito escrito dos veces era repetición (CSU.UI.10) |
   | Interruptor «Sólo con saldo» | se vuelve el selector **«Mostrar»** | un control por otro: cada opción con su número, igual al indicador (CSU.UI.2) |

6. **Mapa de desglose** (cada cifra → dónde se abre → qué trae → de dónde sale):

   | Cifra | Se abre en | Trae | Fuente |
   |---|---|---|---|
   | Llegó a la empresa | «Mostrar: Llegó» (los cortes) → el corte | cada depósito con su renglón del banco o su `CI`→`CC` | `CortesLlegadaResumen`, `CobroLlegada` |
   | Por saber · Parcial · Sin conciliar · Sin depósito (frase) | «Mostrar» con esa clase → el corte | por depósito: cuenta, hasta dónde llega el libro, o la edad sin depósito | `CorteLlegada`, `CobroLlegada` |
   | Pendiente · con más de N días | «Mostrar: Con saldo» / «Con saldo de más de N días» | los cortes con saldo | `CorteRow.saldo` |
   | Sin cuadrar · Venta sin forma de pago | «Mostrar» con esa clase → paso 1 y 2 del corte | la venta del turno contra lo que la caja registró cobrado | `CorteRow.sin_cuadrar`, `venta_turno` |
   | Conteos fuera de corte | «Mostrar: Días con conteos fuera de corte» | los conteos del día | `conteos_fuera_de_corte` |
   | Facturas del turno (detalle) | dentro del paso 1 | factura, tipo, ticket, monto, nota | `GET …/facturas?corte=<clave>` (CSU.30), pedido al abrir el corte |

7. **Accesibilidad de la información:** toda cifra a 1 clic de sus cortes; el corte, a 1 clic de cada depósito con
   su renglón del banco (fecha, concepto, monto) o su entrada de Caja General. El selector «Mostrar» se usa con
   teclado. Los estados llevan palabra, nunca sólo color. El **documento fuente** (el estado de cuenta) vive en
   Bancos: aquí se ve el renglón; abrir el archivo del estado de cuenta: **NO** en este item.
8. **Ligas:** de dónde viene = el corte `U-D-23` y sus tickets (Kepler); a dónde va = el renglón del banco (Bancos)
   o la entrada `CI-…` y su corte `CC-…` (Caja General). Ligar a mano lo sin conciliar es de Bancos.
9. **¿Le toca a esta pantalla?** Sí (D1 = a). La pestaña de facturas y el rastro de una factura son CSU.32.
10. **La maqueta:** las pantallas 1 y 2 del lienzo, con los cambios del paso 5. Se conserva todo lo de Edgar (arqueo,
    conteos del cajero, devoluciones, cancelados).
11. **Criterios:** CSU.UI.1–11 (§10). Además: el estado de llegada de un corte se pinta igual en la lista, en la
    frase del detalle y en su paso 3; `null` = «no se pudo medir», nunca «no llegó».
12. **Lo que la interfaz NO resuelve:** Santander 1604 sin pasar al banco (BFU); cuántos días sin depósito son
    alerta (D5, de Tesorería: mientras, el plazo de cobro que ya usa la pantalla); el tiempo de la venta por turno
    (CSU.29b).

**Jerarquía:** primario = la frase del periodo y los 5 indicadores · secundario = la lista por día con su estado ·
terciario = folios, caja-turno y cuentas. **Color:** neutro para «llegó» y «por saber»; ámbar para lo que espera
más del plazo («sin depósito» vencido, «sin conciliar»); rojo sólo lo que ya era rojo (faltante de arqueo, cobrado
de más).

## 12. CSU.32 — el diseño, antes de la plantilla (2026-11-29)

Escrito antes de la primera línea de plantilla (`diseno` §0a). Medido en `pg-prod` (`system_identifier`
7688376744939610156), sólo lectura, con la misma consulta de la API (`csu30-facturas-prod.js`), del 1 al 28-nov.
CSU.26–31 están en prod desde el 2026-11-28 (`/api/health` sirve `fec20d4b0`, que contiene el merge `240662d68`).

1. **Propósito.** Cerrar la Métrica 3: de una factura de contado, saber **en qué corte entró y si llegó su dinero**
   con 1 búsqueda y 1 clic. Prueba de la frase: *«¿llegó el dinero de cada factura de contado?»* (una pregunta).
2. **Quién entra.** El permiso es el de Cortes (`FINANCE_CORTES_VER`, ya repartido: no hay permiso nuevo). En 30
   días la lista de cortes tuvo 484 llamadas en 26 días (finanzas, finanzas operativo, contabilidad, dirección,
   encargado y auxiliar de tienda), y las facturas del turno de CSU.31 ya llevan 104 en 2 días (encargado de tienda,
   finanzas operativo). Encargado y auxiliar ven sólo su sucursal (CSU.6).
3. **El estado real (1–28 nov, la red).** 4,133 facturas de contado: «Cont No Fiscal» (`U-D-12`) 2,373 por
   $3,147,685.42 con impuestos, «TK Contado» (`U-D-5`) 1,760 por $2,097,049.31; 144 notas de crédito por
   −$41,970.65. Por el corte de su ticket: **2,057 en cortes cuyo dinero llegó**, 459 por saber, 251 en cortes a los
   que les falta depositar, 493 sin conciliar, 841 sin depósito, 32 sin corte (12 de antes del corte POS, 20 de otro
   periodo). Lo que decide el diseño:
   - **Sólo 1,586 (38 %) están en un corte que se depositó a UNA cuenta**; 1,674 (41 %) en cortes repartidos en
     varias y 841 (20 %) en cortes sin depósito. Kepler liga el depósito al corte, no a la factura: la columna dice
     la cuenta cuando es una y «N cuentas» cuando son varias, **nunca atribuye** (§5). La «probable» de la maqueta
     (dos facturas que suman casi el depósito a Caja General) **se retira**: es atribuir por monto.
   - **159 folios se repiten entre los dos tipos** en la misma sucursal: la factura se nombra con su tipo
     (`UD1201-0000376`), y el buscador encuentra las dos.
   - 237 se facturaron otro día que el ticket; 15 tickets tienen dos facturas.
   - Peso: la red 2,256 KB (219 KB comprimidos); una sucursal, hasta 1,504 facturas al mes (Morelia Madero).
4. **Qué ve, en qué orden (nivel 0).** La frase del periodo (Q.1): *«De N facturas de contado, X están en cortes
   cuyo dinero ya llegó (…); Y esperan…»*, cada número filtra · la tabla **Por tipo** (facturas, monto con
   impuestos, notas, neto, en cortes que llegaron), cada renglón filtra la lista · la lista de facturas.
5. **Qué no ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | La factura global `U-D-6` (maqueta) | fuera de la tabla; una nota dice que existe y por qué no entra | no sale de un ticket de caja (§5); qué cubre está por confirmar |
   | «Probable: Caja General» (maqueta) | se retira | atribuir por monto (§5); 41 % de las facturas están en cortes repartidos |
   | «Ticket sin forma de pago» en el renglón (maqueta) | se retira del renglón | `c97` no es la forma de pago (CSU.28): el rastro dice lo que el ticket trae, literal, y la venta sin forma de pago se dice del corte |
   | Selector de tipo | no hay: el renglón de «Por tipo» filtra | un control menos (Hick) |

6. **El mapa de desglose.**

   | Cifra | Se abre en | Trae | Fuente |
   |---|---|---|---|
   | Cada número de la frase | «Mostrar» con esa clase | las facturas de esa clase; la lista llega al número | `FacturasContadoTipo.por_corte` |
   | Renglón de «Por tipo» | la lista filtrada por ese tipo | sus facturas | `FacturasContadoTipo` |
   | Una factura | el **rastro**, en un panel lateral | 1 factura y sus notas · 2 ticket · 3 corte y su venta del turno · 4 depósitos aplicados al corte · 5 dónde está cada uno (renglón del banco o `CI`→`CC`) | `FacturaContado` + `cortes[clave]` (la misma llegada de CSU.31) |
   | El corte del rastro | Cortes / Sucursales con ese corte abierto | el detalle de CSU.31 | `?month&sucursal&corte` |
   | Una factura en el detalle del corte (CSU.31) | su rastro, en esta pestaña | | `?…&factura=<tipo>-<folio>` |

7. **Accesibilidad.** La factura se encuentra por folio con o sin ceros y con su tipo (`376`, `UD1201-376`,
   `ud121-376`), por su ticket (`3-5114`), cliente, monto o folio del corte; `/` lleva al buscador. Cada renglón se
   abre con Enter; el panel cierra con Esc. Los estados llevan palabra. Montos «con impuestos» (`kdm1.c16`, que
   lleva IVA e IEPS). El **documento fuente** (PDF o XML de la factura): **NO** en este item, no se midió dónde vive.
8. **Ligas.** Ida y vuelta con el detalle del corte (paso 6). El banco y Caja General se leen, no se ligan aquí.
9. **¿Le toca a esta pantalla?** Sí (D1 = a): tercera pestaña de «Cortes y arqueos», con el permiso de Cortes.
10. **La maqueta.** Pantallas 3 y 4 del lienzo, con los cambios del paso 5. Sucursal en un selector (quien ve una
    sola sucursal no lo necesita) que **se pide al servidor**: así «Por tipo» es el de la API (`tipos`), no una
    segunda suma en el navegador. «Todas» pide la red (222 KB comprimidos, menos que la lista de cortes); una
    sucursal, hasta 36 KB (CSU.UI.12). ⚠️ Pedir una sucursal no le ahorra tiempo al servidor: arma los cortes de la
    red igual (1.2–2.9 s en la base, deuda de CSU.29b).
11. **Criterios.** CSU.UI.2 (cada número filtra y la lista llega a su número), CSU.UI.4 (en celular cada renglón
    con rótulo), 44 px al dedo, contraste AA en claro y oscuro, Métrica 3 = 1 búsqueda + 1 clic, el Excel lleva lo
    que se ve.
12. **Lo que la interfaz NO resuelve.** En qué cuenta quedó una factura cuyo corte se repartió (Kepler no lo
    guarda) · la factura global `U-D-6` · el PDF o XML · Santander 1604 sin pasar al banco (BFU) · el tiempo de la
    API (CSU.29b: arma los cortes de la red aunque se pida una sucursal).

**Jerarquía:** primario = la frase · secundario = «Por tipo» y la lista · terciario = folios, ticket, cuentas.

## 13. CSU.26–31 verificado en prod (2026-11-30)

**Cómo se midió:** Francisco revisó la pantalla en su navegador, y además inició sesión en una ventana aparte, con
un perfil propio que se borra al terminar. Con esa sesión, una prueba recorrió la pantalla **sin escribir nada**:
toda escritura se respondía con 403 antes de salir, y sólo hubo 7 envíos de telemetría, todos bloqueados.
`/api/health` sirve `5893f056e`, que contiene el PR #652. Los guiones y las capturas tienen datos de prod: viven
fuera del repo.

| Qué se verificó | Resultado |
|---|---|
| La liga `?month=2026-11&sucursal=08` | Abre con «Viendo Morelia Abastos» en las 3 cargas. En la captura de Francisco no había sucursal elegida, pero fue un clic: un indicador la quita a propósito |
| Las cifras de la captura de Francisco (818 cortes) | Llegó + devoluciones + por saber + sin conciliar = lo cobrado, al centavo ($29,566,598.82). Vendido − cobrado = pendiente. Las 8 sucursales suman los indicadores (818 cortes, 209 sin cuadrar) |
| CSU.UI.2: cada número lleva a sus cortes | Los 3 indicadores y los 5 números de la frase dan su mismo número en la pista: 209 · $21,935,530.57 · $7,338,889.01 · 100 · 104 · 225 · 143 · 37 |
| Las invariantes del servicio (noviembre, 819 cortes) | `csu29-respuesta-prod.js`: 0 cortes fuera de llegó + por saber + sin conciliar + puente = aplicado, y 0 fuera de aplicado + sin depósito = monto |
| El detalle de `0000161` | Igual que en la prueba local (CSU.31): llegó $173,631.85 en 4 depósitos a STDR 1604; venta sin forma de pago $89,436.19; los 3 pasos; 7 facturas del turno |
| El `GET …/facturas` real (CSU.30) | HTTP 200 con las mismas 7 facturas que la respuesta calculada de la prueba local; tarda 1.32 s |
| CSU.UI.11, el tiempo (consulta de noviembre) | Carga 1: 5.87 s (5.59 s de espera), la cifra en pantalla a los 7.49 s. Carga 2: 1.88 s, en pantalla a los 2.35 s. Carga 3: 1.56 s, en pantalla a los 2.05 s. JSON de 3.8 MB → **no pasa: `[CSU.33]`** |
| La consola | Sólo el beacon de Cloudflare Insights, que la política de contenido de la página bloquea; nada de esta pantalla |
| 1 carga de 6 | No terminó en 2 minutos. A la misma hora, una consulta de medición a la base tampoco respondió, y no se reprodujo. Por qué: NO MEDIDO |

**Métrica 1, con la consulta del servicio en prod (1–30 nov):** llegó **$21,935,530.57 de $29,566,598.82 (74.2 %)**.
Por saber $6,478,080.65: Santander 1604 sigue sin estado de cuenta después del 10-nov (§8).

**Lo que la revisión de Francisco encontró:** CSU.UI.14, la etiqueta de «Mostrar» que nombraba días y contaba
cortes. Arreglado en local, con su prueba y su negativa.

## 14. CSU.34 — el trazo, antes de la plantilla (2026-11-30)

**La frase:** «¿por dónde pasó el dinero de este corte, y dónde está hoy?». Contesta UNA pregunta; la venta del turno y
el arqueo son su desglose, no otras preguntas.

1. **Qué ve primero.** La respuesta del corte (la frase de CSU.31, igual) y debajo **«Del corte al banco»**, una vía
   vertical en el orden del dinero:
   - **Corte:** fecha, caja-turno y monto;
   - **Conteo:** quién contó, cuántos retiros y el cierre, el efectivo declarado y el MISMO veredicto que la columna
     «Cajero» de la lista (`celdaCajero`);
   - **por cada depósito:** su fila (fecha, folio, forma, cuenta de Kepler, lo aplicado) y debajo **a dónde llegó**:
     el renglón del banco, la entrada de Caja General, o por qué todavía no se sabe (`llegadaDelCobro`, igual);
   - **al pie:** llegó de lo aplicado y el saldo del corte.
2. **Qué no ve.** El paso 3 deja de existir: su contenido ES la vía (repetirlo sería el mismo dato dos veces). Los
   pasos 1 y 2 quedan abajo como desglose, sin cambios.
3. **Accesibilidad.** «Corte» baja a la venta del turno, «Conteo» a lo que contó el cajero (`verConteos`, el mismo de
   la lista), y el otro corte de un depósito repartido se abre con un clic. El estado lleva palabra e ícono, no sólo
   color. En celular y en el panel lateral, la misma vía (ya es vertical). Sin cajas nuevas: la vía es una línea.
4. **Ligas.** Un depósito repartido nombra **a qué otro corte** fue el resto, con su monto (`otrosCortesDelDeposito`,
   sobre los cortes ya cargados). Si ese corte cae fuera del periodo, se dice. El renglón del banco dice **cuándo lo
   ligó Bancos** (`ligado_en`): ésa es la respuesta a «¿en qué momento se une?».
5. **¿Le toca a esta pantalla?** Sí: es la misma pregunta de Cortes, reordenada. La API suma sólo dos datos que ya
   lee: el total del depósito (`total_deposito`, de `h.total`) y la fecha de la liga (`bank_recon_matches.created_at`).

**La nota del renglón** (`notasDelDeposito`; arregla CSU.UI.15). Sale de comparar el banco contra el **total del
depósito**, no contra lo aplicado a este corte:
- **repartido** — el total pasa lo aplicado: «el depósito es de $90,000.00; $21,676.38 se aplicaron al corte
  0000205»;
- **varios** — el pareo es por lote o grupo: «un abono del banco que cubre este y otros depósitos»;
- **centavos** — banco y depósito difieren hasta $1.00: «el banco registró $X, $0.10 menos que el depósito». El
  peso es el tope medido en noviembre: tolerancia, cruzado y 2 partes llegan a $1.00 como máximo;
- **distinto** — otra diferencia: se dicen los dos montos, sin explicarla;
- **sin total** (no se midió): no se afirma nada.

**Maqueta** (el caso de prueba, 8 Esquinas):
```
Del corte al banco
● Corte      22/11/26 · caja 3-278                                       $68,323.62
│
● Conteo     (la cajera) · 4 retiros y el cierre · efectivo $60,962.50   [Cuadra]
│
● Depósito   23/11/26 · UA0501-0000401 · otro · SANTANDER 2169            $68,323.62
│              el depósito es de $90,000.00; $21,676.38 se aplicaron al corte 0000205 ↗
│   ✓ En el banco   STDR 2169 · 23/11/26 · $90,000.00 · «DEPOSITO EN EFECTIVO»
│                   Bancos lo ligó el 25/11/26 a las 15:37
Llegó, de lo aplicado al corte                                $68,323.62 de $68,323.62
Saldo del corte                                                                  $0.00
```

**Jerarquía:** primario = la frase del corte · secundario = la vía · terciario = folios, conceptos y la hora de la
liga. **Criterios:** 0 frases «cubre este y otros depósitos» donde el depósito sólo se repartió (los 476 de
noviembre); el otro corte se abre en 1 clic; los 3 perfiles sin desborde; contraste AA; 44 px al dedo en lo nuevo.

## 15. CSU.33 — la lista no espera a la llegada (2026-12-01)

**La frase:** «¿qué cortes hay en el periodo?» debe contestarse en menos de 1.5 s, aunque «¿llegó su dinero?» tarde más.

1. **Qué ve primero.** Lo mismo que antes, en el mismo lugar. Lo que depende del anexo dice «midiendo»:
   - la cifra «Llegó a la empresa» («Midiendo… · llega en un momento»);
   - la frase (lo aplicado, y que se está midiendo si llegó);
   - la celda «¿Llegó?» de cada corte;
   - en el detalle, «Midiendo si llegó…» por depósito.
2. **Qué no ve.** Ningún cero ni «no se pudo medir» mientras el anexo viene en camino (ADR-056). Los filtros que
   dependen del anexo se apagan con «midiendo…», y no se quitan.
3. **Accesibilidad.** «midiendo» con su palabra, en gris, no sólo color; `aria-busy` donde se mide. La reserva de
   la frase es `aria-hidden`: un lector no la lee.
4. **Ligas.** Ninguna nueva; el corte abierto se vuelve a tomar de la respuesta completa al llegar el anexo.
5. **¿Le toca a esta pantalla?** Sí: es la misma pantalla, más rápida. Las facturas y cualquier otro consumidor siguen
   pidiendo la lista completa.

**El salto (CLS 0).** El anexo agrega a la frase lo por saber, lo sin conciliar y la venta sin forma de pago. Mientras
se mide, la frase lleva un esqueleto de ese MISMO texto (`RESERVA_LLEGADA`, `RESERVA_VENTA`): se acomoda en
renglones como el final a cualquier ancho. Si el final trae menos oraciones (una sucursal sin «por saber»), la
pantalla sube un poco; no se adivina más.

## 15b. CSU.33 medido en prod (2026-12-04)

**Cómo se midió:** igual que el antes (§13). Francisco inició sesión en una ventana aparte, con un perfil propio que se
borró al terminar. Una prueba recorrió la pantalla **sin escribir nada**: 12 envíos de telemetría, todos bloqueados
antes de salir. `/api/health` sirve `160f6f568`, que contiene el #679. Un reloj dentro de la página anota cuándo
aparece la lista (la cifra de «Vendido en cortes» y la tabla de sucursales) y cuándo se cuelga la llegada (la cifra
de «Llegó a la empresa»); el navegador da el tiempo de cada petición. Guion y capturas fuera del repo (datos de prod).

| Carga (noviembre, sucursal 08: la misma liga del antes) | Lista: consulta | Lista en pantalla | Llegada colgada | Antes: consulta · cifra en pantalla |
|---|---:|---:|---:|---|
| 1, la primera | 2.98 s | 5.16 s | 8.04 s | 5.87 s · 7.49 s |
| 2 | 1.18 s | 1.86 s | 2.50 s | 1.88 s · 2.35 s |
| 3 | 1.04 s | 1.66 s | 2.06 s | 1.56 s · 2.05 s |

- **Diciembre, el mes que abre la gente:** la consulta 0.55–0.70 s y la lista en pantalla a los 1.18–1.21 s; la
  llegada, 64–95 ms después.
- **Noviembre, toda la red:** la lista a los 1.99 s y la llegada 0.46 s después.
- **«Midiendo»** se vio en las 7 cargas, y la frase final no lo conserva en ninguna.
- **Exactitud, con la API real:** la lista aparte y el anexo, colgados como los cuelga la vista, dan la lista
  completa **campo por campo** (noviembre: 849 cortes, 2,276 cobros). Las tres se pidieron en paralelo para que el
  ODS no se moviera entre una y otra. El control (quitar un cobro del anexo) sale distinto.
- **Peso:** la lista aparte **3,430 KB** contra 4,247 KB de la completa (−19 %); el anexo, 947 KB. ⚠️ Esto corrige
  lo que se dijo al enviar el PR (1,306 contra 2,057 KB): aquella medición no traía los conteos del cajero.
- **El salto (CLS):** con la sucursal 08 la tabla no se mueve (CLS 0.0325, bueno); diciembre 0.028; a 390 px de
  ancho, 0. **En noviembre sin sucursal la tabla baja 21 px y el CLS es 0.275** (CSU.UI.16 → `[CSU.33b]`).

**Veredicto.** La lista ya no espera a la llegada: la consulta bajó de 1.56–1.88 s a 1.04–1.18 s, y la primera del
día de 5.87 a 2.98 s. **CSU.33 no cierra todavía:** su criterio es la lista **en pantalla** en menos de 1.5 s, y la
mediana es 1.86 s; de eso, 0.5–0.6 s son el arranque de la app antes de pedir nada (se midió recargando la página,
como el antes). Lo que sobra es la respuesta de siempre (el motor) y CSU.33b.

**De paso, para el siguiente frente:** «Pendiente de cobro» de noviembre (saldo sin depósito en Kepler) era
**$7,338,889.01 en 225 cortes** el 30-nov y hoy es **$1,238,422.88 en 96 cortes**, todos con más de 3 días. La mayor
parte se aplicó después. Cuántos días tardó cada uno: NO MEDIDO (es la pregunta de D5).

## 15c. CSU.33b — que la tabla no se mueva (2026-12-04)

**La frase:** al llegar «¿llegó el dinero?», lo que ya se estaba leyendo no se mueve.

1. **Qué ve primero.** Lo mismo que con CSU.33: la lista, y «midiendo» donde va la llegada. Las notas de dos cifras
   ahora lo dicen: «Llegó a la empresa» dice «midiendo cuánto llegó y cuánto queda por saber» (antes «llega en un
   momento»), y «Sin cuadrar» dice «midiendo la venta sin forma de pago» (antes «corte, cajero o desglose», que
   mientras se medía se leía como la causa).
2. **Qué no ve.** Ningún salto. Si la frase final sale más corta que su reserva, el espacio que sobra queda en
   blanco hasta el primer clic, toque o tecla, y ahí se cierra.
3. **Accesibilidad.** La reserva sigue `aria-hidden`; nada nuevo que leer en voz alta.
4. **Ligas.** Ninguna nueva.
5. **¿Le toca a esta pantalla?** Sí. La tira de cifras (`MetricStrip`) es compartida: no se tocó (CSU.UI.17).

**Por qué ninguna reserva de texto fija acierta.** La frase final depende de lo que trae la llegada: si hay
devoluciones, cuántas cuentas faltan, si hay algo sin conciliar. Puede salir más larga o más corta que cualquier
esqueleto. Por eso son dos piezas:
- **No crecer:** la reserva cubre lo MÁS que la frase medida puede decir (devoluciones, dos cuentas «y otras», sin
  conciliar, venta sin forma de pago, cifras tan anchas como lo vendido). Cada número que será enlace se reserva con
  la caja del enlace: con puntero táctil es de 44 px y no se parte (CSU.UI.9).
- **No encoger sola:** al colgar la llegada, la frase y las cifras guardan el alto que tenían. Se suelta con el
  siguiente clic, toque o tecla, porque el navegador no cuenta como salto lo que se mueve justo después de uno.

**Prueba visual, sin servidores.** La vista compilada de una copia limpia se sirvió desde disco, y la API se simuló
con la respuesta de noviembre guardada el 30-nov, partida con la misma función del servidor: la lista al instante y
la llegada 2.5 s después. Escrituras bloqueadas. Cuatro casos: **A** toda la red tal cual (devoluciones y dos cuentas
por saber, el caso de prod), **B** nada por saber ni sin conciliar (la frase final es más corta), **C** la sucursal
08 y **D** tres cuentas («y otras»).

| Perfil | La tabla al llegar la llegada (A · B · C · D) | CLS (A · B · C · D) |
|---|---|---|
| Escritorio 1440×900 | 0 · 0 · 0 · 0 px | 0.050 · 0.004 · 0.025 · 0.050 |
| Fold 7 750×832, táctil | 0 · 0 · 0 · 0 px | 0.017 · **0.111** · 0.082 · 0.017 |
| Celular 390×844, táctil | 0 · 0 · 0 · 0 px | 0.002 · 0.001 · 0.001 · 0.001 |

- **El antes**, en prod (§15b): escritorio, caso A, la tabla bajaba 21 px y el CLS era 0.275. Con la primera versión
  de este arreglo (sólo la reserva de texto), la prueba midió en el Fold +97 px (+23 de la frase por las cajas de
  44 px y +74 porque la tira de cifras ganó una fila) y en el celular +30.
- **Controles:** sin la reserva (N1) la tabla baja 42 px; sin el candado (N2) sube 42 px. El instrumento ve el salto.
- En los 12 casos el primer clic suelta el alto, y lo que la tabla sube con ese clic no cuenta como salto.
- **Lo que no pasa:** Fold, caso B, CLS 0.111. La tabla no se mueve; se reacomodan las tarjetas dentro de la tira
  (CSU.UI.17). Y el hueco que queda hasta el primer toque llega a 165 px en el celular en el caso B.

**NO MEDIDO:** en prod (va después de soltar); lector de pantalla.

## 16. CSU.49 — cuánto tarda el dinero en llegar y cuánto en capturarse (🔨 firmada el 2026-12-15; R1 🧪)

**Pedido de Francisco (2026-12-15):** *«necesitamos un análisis profundo de cómo se cuadra el cierre de día con
depósitos y fechas… hasta con qué desfase está entrando el dinero de la venta»*. Contesta la **D5** de §4, que seguía
«NO MEDIDA».

**Qué pasa hoy.** La pantalla dice «Sin depósito · N días» cuando Kepler no tiene el cobro aplicado al corte. Eso mide
**cuándo se captura**, no cuándo llega el dinero: de lo que marca con más de 3 días, tres cuartas partes ya estaban en
el banco. Quien la lee busca un faltante donde hay un pendiente de captura.

**Lo medido** (prod, sólo lectura, autorizado por Francisco; venta de octubre y noviembre, 8 sucursales; 94 % del dinero
con testigo en Bancos o en Caja General; control: los totales de la pantalla, al centavo):

| Días corridos desde la venta | Mediana | En 3 días | En 5 | En 7 |
|---|---|---|---|---|
| Entra al banco o a Caja General | **2** | 77 % | 93 % | 97 % |
| Se captura en Kepler | **5** | 33 % | 56 % | 78 % |

| Sucursal | Banco: mediana / 9 de cada 10 | Kepler: mediana / 9 de cada 10 | Con testigo |
|---|---|---|---|
| 01 Padre Hidalgo | 1 / 3 | 3 / 7 | 94 % |
| 02 La Piedad Abastos | 1 / 3 | 5 / 8 | 97 % |
| 03 8 Esquinas | 1 / 3 | 3 / 6 | 96 % |
| 04 Yurécuaro | 1 / 4 | 2 / 4 | 84 % |
| 05 Zamora Centro | 2 / 4 | 7 / 14 | **37 %** |
| 06 Canindo | 1 / 3 | 4 / 6 | 95 % |
| 07 Morelia Madero | 3 / 5 | 6 / 9 | 93 % |
| 08 Morelia Abastos | 3 / 7 | 7 / 14 | 98 % |

| Con qué plazo se marca (promedio por día, 14-oct a 30-nov; % del dinero marcado) | Cortes | Ya en el banco | No había llegado | Sin testigo |
|---|---|---|---|---|
| Más de 3 días corridos (hoy) | 84 | 76 % | 16 % | 9 % |
| Más de 3 días hábiles | 62 | 77 % | 13 % | 10 % |
| **Más de 5 días hábiles** | **34** | 78 % | 12 % | 10 % |

Cambiar el plazo quita volumen, **no** vuelve cierto el rótulo: la proporción no se mueve. Lo que lo vuelve cierto es el
texto.

**Depósitos anteriores a la venta que dicen cubrir:** 232 en dos meses (3.8 por día, 5 % del dinero), confirmados con la
fecha del banco; en los 232 el turno cerró el mismo día del corte o después. 01 y 03 juntan 141. Es un cobro aplicado al
corte equivocado.

| | |
|---|---|
| **Acto** | saber cuánto tarda en llegar al banco el dinero de cada corte |
| **Quién** | Finanzas (Ingresos), en escritorio: revisa y reclama. Encargado y auxiliar de tienda: sólo su sucursal. Los demás roles con `FINANCE_CORTES_VER` sólo miran |
| **Cuándo** | a diario, al revisar los cortes. Sin fecha comprometida y sin evento en vivo |
| **Tamaño** | **mediano**: dos papeles, maneja dinero y cambia una regla que otra pestaña lee (`plazo_cobro_dias`, en Facturas). No escribe, no toca Kepler y no es módulo nuevo. Se cuenta igual que en `[CB.132.1]`: los roles que sólo miran no suman |
| **Datos** | ya existen: la fecha del banco (`bank_movements`), y la captura en `kdm1.c68`. `c9` **no** es la captura: es la fecha del depósito que teclea la tienda. Sin tabla, sin copia y sin migración |
| **Hereda** | `SQL_LLEGADA` y `clasificarLlegada` (CSU.26/27); el trazo del corte (CSU.34); el hueco fijo de la frase (CSU.33b); y **dos reglas para lo mismo**: aquí `PLAZO_COBRO_DIAS` = 3 corridos, en Bancos `PLAZO_DE_CAPTURA` = 5 hábiles |

**Rebanadas** (cada una con sus capas, verificada antes de abrir la siguiente):

1. 🧪 **R1 — el rótulo dice la verdad** (abajo, cómo quedó). «Sin depósito · N días» pasa a «Sin capturar en Kepler · N días hábiles», con el
   plazo de D5 leído de un solo lugar. Cambian la frase de arriba, la ayuda y la pestaña Facturas.
2. **R2 — los dos tiempos.** Cada depósito del trazo dice «entró al banco el 4-dic · capturado el 9-dic», y cada sucursal
   trae «tarda en llegar» y «tarda en capturarse». `SQL_LLEGADA` lee además `c68`.
3. **R3 — el depósito anterior a su venta se ve.** Marca en el corte y filtro para juntarlos. No cuentan las
   transferencias, que un cliente sí puede mandar antes de comprar (0.7 % de lo medido).
4. **Después, con ficha propia:** separar por sucursal «ya está en el banco, falta capturarlo» de «no ha llegado». Depende
   de D9.

**Decisiones — ✅ Edgar dijo que sí a las cuatro (2026-12-15, dicho a Francisco), como Francisco las propuso:**

| # | Decisión | Firmado | La alternativa que se descartó |
|---|---|---|---|
| **D5** | ¿Desde cuántos días es alerta? | **5 días hábiles**, la misma regla de Bancos, en un solo lugar: 34 cortes al día en vez de 84 | 3 hábiles: avisa antes, con 62 |
| **D7** | ¿Qué se hace con un depósito anterior a su venta? | **Sólo avisar**; la tienda lo corrige en Kepler y el aviso se quita solo. Cuenta desde que sale; lo anterior queda como historia | Que Finanzas lo marque «revisado» con su motivo: escribe, y crece el tamaño |
| **D8** | Zamora Centro, ¿cómo captura? | **Un cobro por cada ficha de depósito**, repartido entre sus cortes, como las demás. Hoy captura uno por corte y el banco recibe varios cortes juntos: por eso sólo 37 % tiene testigo | Dejarlo así y ligar a mano en Bancos |
| **D9** | ¿Cuándo prueba Tesorería la referencia `SSMMDD` (firmada el 2026-12-10, `[CB.132.1]`)? | **Esta semana**: 0 de los 329 depósitos en efectivo desde el 10-dic la traen | Esperar: la rebanada 4 no puede empezar |

**Lo que se probó y no sirve, para no volver a intentarlo:**

- **Separar «no ha llegado» por grupo de cuentas.** En 48 de 48 días lo suelto del banco alcanzaba para cubrir todo lo
  vencido del grupo, y en 47 de ellos o más parte no había llegado. Daría un verde falso; hace falta la sucursal en la
  referencia.
- **Ligar Zamora Centro por la suma del día.** Coincide en 1 de 20 días a ±$1 y en 3 de 20 a ±$50. Aflojar la regla de
  liga no lo arregla; lo arregla D8.

**No resuelve:** por qué en Morelia el dinero tarda 3 días y no 1, ni cada cuándo captura cada tienda. Son de práctica, no
de pantalla.

**Casos que tiene que cumplir:** fin de semana: un corte del viernes lleva 1 día hábil el lunes · depósito sin testigo:
dice «sin confirmar en Bancos», nunca una fecha de llegada · estado de cuenta que no cubre esa fecha: igual · depósito del
mismo día de la venta: no se marca; del día anterior, sí · cobro que escribió la Suite: no se marca como tecleado por la
tienda · un depósito repartido en dos cortes: cada uno con su cuenta · cobro vuelto a guardar semanas después: manda su
última captura, y se ve.

**Pruebas:** los valores esperados son las tablas de arriba, sacadas con un guion aparte del código; se repite la cuenta
de los 48 días. Pantalla en los tres perfiles, con la cuenta de un corte hecha a mano.

**Antes y después:** de lo marcado como vencido, cuánto ya estaba en el banco (hoy 76 %; con el rótulo nuevo deja de leerse
como faltante); mediana de captura, hoy 5 días; depósitos anteriores a su venta, hoy 3.8 por día.

**NO MEDIDO:** cuántas personas abren la pantalla a diario. Los festivos no se descuentan (Bancos tampoco): en la semana de
un festivo la alerta se adelanta un día.

### R1 — cómo quedó (🧪 2026-12-15, sin soltar)

- **Un solo plazo.** `PLAZO_DE_CAPTURA` (5), `diasHabiles` y `pasoElPlazoDeCaptura` viven en
  `libs/contracts/src/finance/plazo-de-captura.ts`; Bancos y Cortes los leen de ahí y desaparece `PLAZO_COBRO_DIAS` = 3.
  El campo `plazo_cobro_dias` de la API conserva su nombre, ahora en días hábiles: una pantalla abierta desde antes no se rompe.
- **Cortes:** «Sin capturar en Kepler · N días hábiles» en la lista, el panel, la frase, el filtro y la cifra de arriba.
  **«Falta depositar $X» pasa a «Falta capturar $X»**: no estaba escrito en la ficha, y afirmaba lo mismo que no se sabe.
- **Facturas de contado:** «Falta captura en Kepler» en la cifra y en el filtro. La ayuda explica los dos términos. El
  buscador de Cortes acepta también las palabras de antes («sin depósito»).
- **Se queda igual:** «Pendiente de cobro» y «Saldo por cobrar», que hablan del saldo en Kepler y siguen siendo ciertos.
- **Contra lo medido:** con los mismos datos, la función nueva deja 63 cortes vencidos donde la anterior dejaba 141, y el
  promedio de los 48 días da 34 por día. Los dos, iguales al guion aparte con que se escribió la ficha.
- **Pruebas:** 11 nuevas de la regla y las de la pantalla; seis aserciones y un dato de pruebas que ya existían cambiaron
  porque cambió la regla firmada. Cinco mutaciones, las cinco atrapadas. Pantalla: 75 de 75 en escritorio, Fold 7 y celular,
  claro y oscuro, con la respuesta que arma el motor real sobre los cortes de diciembre y la API simulada.
- **Guiones y pruebas de base:** nueve guiones de control y dos pruebas cargan estos archivos sueltos y se quedaban sin la regla
  nueva; se les dijo dónde está. Lo encontró la revisión independiente, no una compuerta.
- **Queda para R2:** «Abierto desde … · N d», en la tabla por sucursal, sigue en días corridos junto a la etiqueta en hábiles.
- **Lo que se acepta:** en el Fold 7, y en el escritorio con el panel abierto, la etiqueta ocupa tres renglones
  (en el Fold la fila crece 16 px). Ensanchar la columna sacaba la tabla 39 px de lado.
- **NO MEDIDO:** en prod con la persona que revisa cortes (va después de soltar).

**Lo que no es código y necesita quién lo avise:** D8, a Zamora Centro (un cobro por ficha de depósito), y D9, a Tesorería
(seis depósitos de prueba con `SSMMDD`).

## 17. CSU.51 — el depósito se identifica una sola vez, en la Suite (🔨 GRANDE, firmada el 2026-12-16)

**Pedido de Francisco (2026-12-16):** que desde el **1 de enero de 2027** ya no se haga el libro del banco en Drive; que
todo se identifique en la Suite, casi todo solo, y que lo poco que identifique una persona dispare el registro en Kepler.
Incluye su pedido de la mañana: que la gestora de ingresos vea **el día completo de cada sucursal** y mida el cumplimiento.

**Qué pasa hoy.** La Suite dejó de leer el libro el 2026-11-19 (D10 de [BFU](FASE_CB_ANEXO_BANCO_FUENTE_UNICA.md)), pero
Tesorería lo sigue llenando: vuelve a teclear cada renglón del banco para agregarle **tienda, cliente y día de venta**.
Después, lo mismo se captura en Kepler y la Suite lo casa. El inventario del libro (BFU §3) no tiene dos de esas tres
columnas: el nombre del cliente y el día de venta.

**Lo medido** (2026-12-16; libros de noviembre y del 1 al 15 de diciembre contra la lectura de prod del 15-dic, sin
lecturas nuevas; sólo depósitos, sin retiros):

| Pregunta | Resultado |
|---|---|
| ¿Cuánto se teclea? | 5,658 renglones en noviembre, entre depósitos y retiros |
| ¿La Suite ya tiene el mismo depósito? | **97 %** (2,636 de 2,701 en noviembre). 7 de cada 10 de los que faltan son de la cuenta BB 3660; tampoco está INVER BB |
| ¿El libro dice lo mismo que Kepler? | La tienda, en **99.1 %**; el día de venta, en **95.3 %**. Es el mismo trabajo dos veces |
| Tarjeta: ¿se identifica sola? | **Sí**: la afiliación da la tienda en 317 de 318 (aprendida en noviembre, probada en diciembre) |
| Efectivo: ¿basta el texto del banco? | **No**: propone 14–21 % y acierta cerca de 80 % |
| Efectivo **con su ficha** (banco, importe exacto y fecha ±1 día) | Un solo renglón posible en **93–94 %**; con la misma fecha, 96 %. Control con el importe cambiado: 1 % o menos por azar |
| Transferencias con su comprobante, misma regla | 92–95 %; control, 1.4 % o menos |
| Transferencias de clientes, sólo por su historial | Propone un tercio y acierta 84 %: sirve para **proponer**, nunca para resolver sola |

**Cuántos depósitos quedan para una persona** (noviembre, por día hábil, de 126 que entran):

| Qué fichas llegan a la Suite | A mano |
|---|---|
| Ninguna (sólo la tarjeta sale sola) | 89 |
| Las de tienda | 48 |
| Las de tienda y el efectivo de los clientes | 24 |
| Todas, también las transferencias de clientes | **12** |

⭐ De aquí salen las dos piezas, y no valen lo mismo. La **pantalla** basta para dejar el libro: las mismas personas
identifican lo mismo, sin volver a teclear el renglón. La **ficha** es la que baja el trabajo, y la de los clientes pesa
casi tanto como la de las tiendas.

```
FICHA: CSU.51 — El depósito se identifica una sola vez, en la Suite
1. Acto:       decir de qué tienda y día, o de qué cliente, es cada depósito del banco.
2. Quién:      en computadora: la gestora de ingresos (tiendas), telemarketing (sus clientes), Crédito y
               Cobranza (los demás clientes) y Tesorería (lo que queda). En celular: el encargado o auxiliar
               de cada tienda, que sube la foto de su ficha (4 o 5 al día por tienda).
3. Cuándo:     a diario. El libro se deja el 2027-01-08 si pasa la compuerta (era el 2027-01-01; Edgar lo dejó una semana más, D15). No es un evento, pero cae en temporada alta.
4. Tamaño:     GRANDE. A.5: más de tres papeles → sí; maneja dinero → sí; cambia un dato que otra pieza lee
               (Bancos, Cortes) → sí; escribe en Kepler (R4) → sí; evento → no.
5. Datos:      el renglón del banco, de las descargas que ya sube Tesorería (finance.bank_movements); cortes y
               cobros, de kepler_ods. Pesos con impuestos, como el corte. Dato nuevo: sólo lo que dice la
               persona (tienda y día, o cliente; quién y cuándo). Nunca cambia importe, fecha ni concepto.
               Testigo mientras conviven: el libro. Después: el documento de Kepler.
6. Heredado:   el escritor del cobro U-A-5 y sus candados (CB-DT); la referencia SSMMDD y la pestaña
               «Efectivo de tienda» (CB.132); el cobro U-A-7 timbrado por Kepler (CAU); la lectura de fichas,
               finance.collection_deposits y el enlace para clientes (CC). No se escribe otro de ninguno.
               Choque: ficha-en-banco.ts busca a ±$1 en cualquier banco y con eso 8 % iba a otro cobro; aquí
               se exige banco e importe exacto, en la misma pieza.
7. Decisiones: D10–D15, abajo.
8. Rebanadas:  R1 a R5, abajo.
9. Pruebas:    abajo.
```

### Rebanadas

| # | Qué se puede hacer al terminarla | Quién la usa primero | ¿Hace falta para dejar el libro? |
|---|---|---|---|
| **R1** | **«Depósitos por identificar»**: lo seguro ya sale resuelto; en lo demás se elige tienda y día, cliente, o «no es venta» con su motivo. Cada quien ve lo suyo, sin saldos. Entran BB 3660 e INVER BB. **No escribe en Kepler** | Tesorería y la gestora | **Sí** |
| **R2** | **La ficha entra con foto**: la tienda desde el celular, con el día de venta; telemarketing, con su cliente. Se une sola a su renglón del banco | Una tienda, y telemarketing | No, pero baja de 89 a 12 |
| **R3** | **La hoja del día**: una sucursal, un día: lo que marcaron las cajas, lo que llegó, la diferencia con su causa y qué ficha falta | La gestora | No |
| **R4** | **Confirmar escribe el cobro en Kepler** y lo aplica a los cortes de ese día. Por tienda, con interruptor y ensayo. Los clientes siguen el camino de CAU | Canindo | No |
| **R5** | **Cumplimiento por sucursal**: cuántos días quedaron completos a tiempo. Noviembre: 97 de 240 en 5 días hábiles | La gestora y Finanzas | No |

R3 y R5 ya tienen dibujo, hecho con un día real: [lienzo privado](https://claude.ai/artifact/V6trn3BvmRgHsR8g2QoHYz)
(lo comparte Francisco). R1 se dibuja antes de escribir su código.

### El calendario para llegar al 1 de enero

| Fecha | Qué |
|---|---|
| Viernes 18-dic | Respuesta de Tesorería: para qué más usa el libro. La firma de Edgar llegó el 16 |
| Martes 22-dic | R1 en uso |
| 23 al 30-dic | **En paralelo**: se identifica en la Suite y el libro se sigue llenando (5 días hábiles) |
| Jueves 31-dic | **Decidido por Edgar el 2026-12-30: el libro sigue una semana más (D15).** Francisco mide de todos modos las cuatro condiciones, para decir qué faltó. No se adelanta R1.2 para que pase. **Medido el 31-dic:** pasan la 1 y la 2; la 3 no, porque nadie identificó a mano; la 4 sin respuesta (ver «La compuerta, medida») |
| Jueves 7-ene | Se revisa otra vez la compuerta, con la medición de las cuatro condiciones, y Edgar decide |
| 8-ene | Si pasaron las cuatro, ya no se llena el libro |

**La compuerta para dejarlo**, medida en esos cinco días: (1) todos los depósitos del libro están en la Suite; (2) lo que la
Suite resolvió sola coincide con el libro en 99 % o más; (3) al cierre de cada día no quedan más pendientes en la Suite que en
el libro; (4) Tesorería confirma que no lo usa para nada más. El libro se compara aparte: **no vuelve a ser fuente de la Suite**.
Si la firma se atrasa, se acorta el paralelo; con menos de tres días, se mueve la fecha.

R4 va en enero: escribe en Kepler y necesita ensayo. Prometerlo para el 1 sería prometer de más.

### Decisiones — ✅ Edgar dijo que sí a las seis (2026-12-16, en el documento de firma)

| # | Decisión | Firmado | Quién lo propuso |
|---|---|---|---|
| **D10** | ¿Quién identifica? | **La gestora, las tiendas; telemarketing, sus clientes; Tesorería, el resto.** Los clientes que no son de telemarketing, Crédito y Cobranza (D18 de BFU) | Francisco |
| **D11** | ¿La tienda manda foto de su ficha, además de la referencia de 6 dígitos (DEF1, 2026-12-10)? | **Las dos.** Hasta el 15-dic ningún depósito traía la referencia. Si llega, el depósito sale solo y la foto no hace falta | Francisco |
| **D12** | ¿En qué tienda empieza a escribir en Kepler? | **Canindo**: ahí ya está encendido el registro de cobros de clientes | Francisco |
| **D13** | ¿Confirmar en la Suite escribe en Kepler? | **Sí, desde R4 y por tienda.** Cambia la D16 de BFU, donde el área confirma aquí y captura allá; así, cuatro formas de ligar a mano tenían cero usos el 23-nov | Francisco |
| **D14** | En la tienda piloto, ¿quién teclea el cobro del efectivo? | **Nadie: la ficha lo reemplaza.** Si la tienda lo teclea, la Suite no escribe. En tarjeta se decidió distinto (la tienda sigue y se cancela el duplicado); aquí sería pedirle dos veces lo mismo | Claude, con el visto de Francisco |
| **D15** | ¿Y si la compuerta no pasa el 31-dic? | **El libro sigue una semana más** y se dice qué faltó. **Aplicada por Edgar el 2026-12-30:** se revisa otra vez el 7-ene | Claude, con el visto de Francisco |

### Pruebas

- **El acierto:** lo que la Suite resuelve sola en noviembre y diciembre contra el libro y contra Kepler; valores esperados, los
  de las tablas de arriba, sacados con guiones aparte. Control negativo: importe y fecha cambiados.
- **Contra base real en el CI:** identificar, corregir y deshacer, con el rol de cada papel; repetir no duplica; telemarketing
  no recibe depósitos de tienda y la pantalla nunca trae saldos.
- **Simulación, con su respuesta:** dos fichas para el mismo renglón: *frena* · ficha que todavía no está en el banco: *avisa*
  hasta que el estado de cuenta cubra la fecha · un depósito con dos días de venta (3.5 % en noviembre): *se reparte* · préstamo
  o traspaso: *«no es venta»* · Kepler ya tiene el documento: *sale resuelto*; si contradice lo dicho, *se marca, no se pisa* · dos
  personas en el mismo renglón: *gana la primera y se avisa* · foto ilegible: *la persona escribe el importe*.
- **Con gente:** los cinco días en paralelo son el ensayo de R1, con las cuentas reales y sin escribir en Kepler. R4 lleva el
  suyo, aprobado por escrito.

### Antes y después

| Medida | Hoy | Meta |
|---|---|---|
| Renglones que se vuelven a teclear en el libro | 5,658 al mes | 0 desde el 8-ene, si pasa la compuerta |
| Depósitos que identifica una persona, por día hábil | 89 de 126 | 89 con R1, sin volver a teclear · 12 con todas las fichas |
| Días desde la venta, medianas de §16 | Llega al banco en 2; se captura en Kepler en 5 | Se captura el día que se identifica, donde R4 esté encendido |
| Días de sucursal completos a tiempo | 97 de 240 | La fija Edgar con el primer mes medido |

**Al firmarse, cierra o absorbe:** BFU.1.5, BFU.4.5.4, BFU.4.5.5 y BFU.4.5.7; y apaga, sin borrar, las formas de ligar a mano que
reemplace (D17 de BFU). La R2 de `[CSU.49]` (los dos tiempos de cada depósito) entra en R3.

**NO MEDIDO:**
- **Qué tan bien lee la foto** de una ficha real. El 93–96 % supone una lectura correcta; se mide con fichas reales antes de abrir R2.
- **Para qué más se usa el libro** (saldos, reporte de retiros) y quién lo consulta. Se pregunta a Tesorería; es condición para dejarlo.
- ~~Con qué rol entra la gestora de ingresos~~: contestado el 2026-12-16, en «R1 — cómo quedó».
- **Cuántos clientes mandarían su comprobante**, y por dónde: WhatsApp sigue sin proveedor (ADR-006); el enlace para clientes existe.
- **Diciembre completo:** el libro llegaba al 15 y los días recientes todavía tenían muchos sin identificar, por eso la carga diaria es la de noviembre.

**No resuelve:** la venta a crédito que la caja marca como efectivo (vista en el único día revisado a fondo). La hoja del día la va
a mostrar como «sin cobro en Kepler»; si se permite y cómo se captura es una decisión aparte de Edgar. Tampoco los retiros del
libro: siguen su camino en BFU.

### R1 — cómo quedó (en producción desde el 2026-12-17; falta que la use su gente)

Dos pantallas en Bancos y conciliación, y en el menú de telemarketing: **Depósitos por identificar** (bandeja) y **Depósitos
identificados** (lista). Ninguna escribe en Kepler ni enseña el saldo. Francisco dio el visto al dibujo el 2026-12-16.

**Lo que cambió contra el dibujo**, y por qué:

| Dibujo | Quedó | Por qué |
|---|---|---|
| No decía cómo cambia de lista Tesorería | Con la tira de cifras, y sólo la ve quien tiene más de una lista | El número que falta en cada lista es lo que decide a cuál ir |
| «Otros 25 se identificaron solos» | «Otros N ya están identificados» | Entre ellos hay los que ya estaban en Kepler: no los resolvió la Suite |
| «No te falta ninguno» siempre que la lista está vacía | Con una cuenta atrasada: «…de los que ya están aquí», y cuál va atrasada | Un estado de cuenta sin subir hacía ver la lista completa |
| Tres estados contra Kepler: coincide, distinto y falta capturar | Dos más: «Sólo en Kepler» y «Sin dato» | Lo que nadie dijo aquí no «coincide», y una cuenta que no se concilia no tiene con qué compararse: «Falta capturar» sería falso |
| Lo identificado sólo se corregía | También se puede quitar la respuesta | Quien contestó el depósito equivocado no siempre sabe de quién es |

**Lo que encontró la revisión independiente** (un agente sin contexto, sobre la pantalla entera): 15 defectos, todos corregidos. Los que
habrían engañado a alguien: «no te falta ninguno» con un estado de cuenta sin subir, «falta capturar» en una cuenta que no se concilia, un «Corregir» que el servidor iba a negar, lo pasado a otra lista que ya no
se podía deshacer al recargar, y un reparto escrito que se borraba al marcar otro depósito.

**Medido en producción** (2026-12-16, sólo lectura, autorizada por Francisco; la consulta real de la pantalla, del 16-nov al 16-dic):
- **Tardaba de 2 a 9 segundos y se corrigió antes del PR.** Cruzar los cobros con sus cortes y sus cajas dentro de la base hacía 8
  millones de comparaciones. Se leen por separado y se cruzan en el servidor: de 2.1 a 0.6–1.2 s con un mes, de 2.8–9.5 a 0.6 s con dos,
  y ninguna lectura pasa de 0.25 s. Mismo resultado en 4 rangos (el mayor, 3,752 depósitos con documento): 0 diferencias.
- **De 3,247 depósitos, a una persona le tocan 106 por día hábil:** 54 de sucursales, 41 de clientes y 11 del resto. Es la carga de R1
  sin la ficha con foto; la ficha de la fase había estimado 89.
- **Al abrir hoy saldrían 554 por identificar:** 386 de sucursales, 71 de clientes y 97 del resto. Dos de cada tres son de los últimos 10 días.
- **La única cuenta que no se concilia es BB 3660** (66 depósitos, salen «Sin dato»). Las otras dos de las que se sospechaba sí se concilian.
- ⚠️ **El reparto de la migración casi no alcanza a nadie que hoy use Bancos.** El rol `tesoreria` no ha abierto Bancos en 21 días;
  quienes lo usan son `finanzas` y `finanzas_operativo`. Y `vendedor_telemarketing`, que levanta la mayoría de las cotizaciones, no recibe la
  lista de clientes. Francisco decidió a quién el 2026-12-16 (abajo).

**A quién se le da cada permiso (Francisco, 2026-12-16).** Sale de quién capturó en Kepler los cobros del 16-nov al 16-dic:

| Lista | Quién la opera | Cómo se da | Qué dice Kepler |
|---|---|---|---|
| Sucursales, zona La Piedad (con Yurécuaro) | La auxiliar de Finanzas que captura esa zona | A la persona | Es quien más cobros de sucursal captura a mano; los de Yurécuaro los captura hoy la gerencia de zona |
| Sucursales, zona Zamora (Zamora Centro y Canindo) | El responsable de los cobros de esa zona | A la persona | Hoy los capturan otras dos personas |
| Clientes | Crédito y Cobranza: los cobros de los pedidos de telemarketing | Rol `credito_cobranza` (migración) y, a la persona, la auxiliar cuyo rol es `finanzas_operativo` | Captura casi todos los cobros a clientes |
| Las tres | Finanzas; una de las tres personas lleva además las sucursales de la zona Morelia | Rol `finanzas` | Captura los traspasos y los cobros de Morelia Madero y Morelia Abastos |
| Las tres, para supervisar | La supervisora de ingresos (auxiliar de Finanzas) | A la persona, con `…_RESTO` | — |

- **Supervisar pide la llave del resto:** la de sucursales sólo deja ver y corregir esa lista; la del resto ve las tres y corrige o deshace
  lo de cualquiera.
- ⚠️ **Se aparta de D10 en dos cosas, y Edgar tiene que saberlo.** Los clientes de telemarketing los identifica Crédito y Cobranza:
  telemarketing no captura ningún cobro en Kepler. Y el resto lo lleva `finanzas`, porque `tesoreria` casi no
  llega a quien hoy trabaja con Bancos. Los roles `telemarketing` y `tesoreria` conservan lo que les da la migración.
  **✅ Edgar, 2026-12-30: de acuerdo con las dos y con la tabla de arriba.**
- **La lista de sucursales es una sola para las tres zonas.** Cada quien la separa con el filtro por cuenta que la pantalla ya tiene: ocho cuentas
  son casi de una sola zona y dos reciben de dos zonas. Si dos personas contestan el mismo, gana la primera y se avisa. No se
  da a más personal de tienda.
- Se asigna en Administración cuando R1 esté en producción, sin código; quien lo reciba vuelve a entrar.

**Pruebas:** 75 comprobaciones del servicio real contra Postgres como `app_runtime`; 94 del servidor y 81 de las pantallas; 56 errores
puestos a propósito, los 56 salen en rojo; recorrido en escritorio, oscuro, Fold 7 y celular con el
servicio real, 303 comprobaciones sin fallas.

**En producción (2026-12-17):** Edgar fusionó el PR #807; `/api/health` sirve un commit que lo contiene, con sus dos migraciones. Que
las migraciones están aplicadas se deduce de que el despliegue no avanza con una pendiente; no se vio en la base.

**Falta:** repartir los permisos (la llave de las sucursales hoy no la tiene nadie fuera de `superadmin`) y que quien los reciba vuelva
a entrar; el paralelo con Tesorería del 23 al 30. **NO MEDIDO:** lector de pantalla, `forced-colors` y zoom. Las dos listas, leídas
por la API de producción para el ensayo de abajo, contestaron en 1 a 2.6 s con 17 días.

### La compuerta, ensayada con el 1 al 17 de diciembre (2026-12-17)

Se ensayó antes del paralelo para saber desde ahora si la condición 2 se alcanza, y no hasta el 31. **Cómo se midió:** un guion fuera
del repo lee el libro, exportado de Drive, y las dos listas de la API de producción, sólo con GET y con la sesión de Francisco
(autorizado por él). Un depósito del libro está en la Suite si coinciden la cuenta, el día y el importe; si no, la misma cuenta y el
mismo importe con hasta 2 días de diferencia. **Controles:** con los importes del libro movidos un centavo, la condición 1 da 0 %; con
las sucursales revueltas, la 2 da 39 %; con el nombre del cliente de otro depósito, los clientes dan 4 de 490.

| Condición | Ensayo, 1 al 17 de diciembre | |
|---|---|---|
| 1. Todo depósito del libro está en la Suite | 95.8 % (1,847 de 1,928) | Falta: abajo |
| 2. Lo que la Suite resolvió sola coincide con el libro, 99 % o más | **99.3 %** (1,428 de 1,438). Por terminal 391 de 392; por documento de Kepler 1,037 de 1,046; clientes, comparados por nombre, 483 de 490 | **Pasa** |
| 3. Al cierre del día, no más pendientes en la Suite que en el libro | 337 contra 325, sin que nadie haya identificado todavía en la Suite | Se juzga en el paralelo |
| 4. Tesorería no usa el libro para nada más | — | A mano |

- **De los 81 depósitos del libro sin par en la Suite**, 52 son de días que su cuenta todavía no sube y 12 del último día subido, a
  media jornada. Faltan de verdad 17: 13 de la cuenta de inversión de BanBajío, 3 de Banamex de un mismo día y un ajuste de centavos.
- ⚠️ **La ficha decía que R1 traía la cuenta de inversión de BanBajío, y no la trae:** la Suite no tiene ninguno de sus movimientos. Son
  rendimientos de todos los días, no venta. La opción era subir su estado de cuenta o sacarla de la compuerta.
  ✅ **Edgar, 2026-12-30: sale de la compuerta**, con nombre, y no como depósito que falta: no hay
  nada que identificar en ella. Su estado de cuenta se sube aparte, para Bancos, sin detener lo del libro.
- **Para que la condición 1 pueda pasar, Tesorería sube cada día del paralelo todas las cuentas completas.** Con una cuenta un día
  atrás, la condición falla aunque la Suite esté bien.
- **Cómo escribe el libro en diciembre**, que el guion tuvo que aprender: la columna de clave de sucursal casi no se llena y la tienda va
  en el texto («VENTAS PH», «MORELIA MADERO»); «TLMK PH» es la mesa de telemarketing, no la sucursal del cliente; 16 renglones traen el
  año mal tecleado; 16 depósitos están anotados uno o dos días distinto que en el banco. La equivalencia de nombres salió del libro de
  noviembre, que sí traía la clave.
- **El día de venta coincide en 94.9 %** (741 de 781 donde los dos lo dicen). No es parte de la compuerta: en 12 el libro está a un mes
  de distancia (mes mal tecleado) y en casi todos los demás la Suite repite a Kepler, que es el documento que manda.
- **Las 10 que no coinciden:** dos depósitos iguales del mismo día que Kepler casó cruzados entre dos clientes; una tarjeta que el libro
  da a otra tienda; un depósito que el libro da a una tienda y Kepler a otra; uno que el libro da a un cliente y Kepler a una tienda;
  tres donde un lado nombra al negocio y el otro a una persona, que pueden ser el mismo cliente; uno con dos personas distintas; y uno
  que es el mismo cliente con el nombre cortado, que el guion no reconoció.

### La compuerta, medida con el paralelo del 23 al 30 de diciembre (2026-12-31)

Edgar ya había aplicado D15 el 30-dic; esta medición dice qué falta para el 7-ene. **Cómo se midió:** el mismo guion del ensayo, con
el libro de Drive tal como estaba el 31-dic por la tarde y las listas de la API de producción (sólo GET, con la sesión de Francisco,
autorizado por él). Dos cambios, los dos declarados antes de correrlo: la cuenta de inversión de BanBajío sale (Edgar, 2026-12-30; 20
renglones en diciembre) y se cuenta lo que identificó una persona. **Controles:** con los importes movidos un centavo, la condición 1
da 0 %; con las sucursales revueltas, la 2 cae a 39.6 %; con el nombre de otro cliente, coinciden 6 de 981. Del 1 al 22 de diciembre el
libro da exactamente lo mismo que en la medición del 28-dic; lo nuevo es sólo del 23 y 24, que Tesorería terminó de capturar después.

| Condición | Paralelo, 23 al 30 de diciembre | |
|---|---|---|
| 1. Todo depósito del libro está en la Suite | **100 %** (837 de 837); 11 con uno o dos días de diferencia | **Pasa** |
| 2. Lo que la Suite resolvió sola coincide con el libro, 99 % o más | **99.4 %** (525 de 528). Por documento de Kepler 369 de 372; por terminal 156 de 156; clientes, por nombre, 177 de 179 | **Pasa** |
| 3. Al cierre del día, no más pendientes en la Suite que en el libro | El 30-dic, **262 contra 240** | **No pasa, ningún día** |
| 4. Tesorería no usa el libro para nada más | Sin respuesta todavía | **No medido** |

- **La condición 3 falla por uso, no por el motor.** En el paralelo **nadie identificó un depósito a mano en la Suite**; en todo
  diciembre, uno. Lo que la Suite resuelve sola deja más pendientes que el libro después del trabajo de Tesorería, y la diferencia crece
  con los días:

  | Día | 23 | 24 | 26 | 27 | 28 | 29 | 30 |
  |---|---:|---:|---:|---:|---:|---:|---:|
  | Pendientes en la Suite, acumulados | 34 | 51 | 64 | 65 | 112 | 152 | 262 |
  | Sin identificar en el libro, acumulados | 26 | 40 | 52 | 52 | 91 | 134 | 240 |

  Los 262 del 30-dic son 180 de la lista de tiendas, 61 de telemarketing y 21 de Tesorería. Con la foto de hoy, si la gente identifica
  en la Suite unos 25, empezando por los del 23 y 24, la condición pasa todos los días del paralelo. La foto del 7-ene será otra: el
  libro sigue llenándose y Tesorería sigue identificando en él. ⚠️ **No medido:** si las personas del reparto ya tienen su llave en la
  Suite. Cero identificados puede ser falta de llave o falta de uso, y eso se mira antes del 7-ene.
- **Las 3 que no coinciden en la condición 2:** el mismo cliente con el nombre mal tecleado en el libro, que el guion no reconoce; dos
  clientes distintos; y una tienda distinta entre el libro y Kepler.
- **Diciembre entero, como referencia y no como compuerta:** la condición 1 da 3,496 de 3,498; de los dos, uno está en la Suite con tres
  días de diferencia (el guion tolera dos) y el otro es un ajuste de centavos que sólo vive en el libro. La condición 2 da 98.6 % (2,762
  de 2,802): varias de las 40 son nombres tecleados distinto y depósitos iguales del mismo día emparejados cruzados entre sí. El guion
  **no se ajustó** después de ver esa cifra, para que siga siendo comparable con el 17 y el 28-dic.
- **Para el 7-ene faltan dos cosas, y ninguna es código:** que las personas del reparto identifiquen en la bandeja (condición 3) y la
  respuesta de Tesorería sobre para qué más usa el libro (condición 4). R1.2 bajaría los pendientes, pero no se adelanta para que pase.

### R1.1 — un día que falta en medio (🔨 2026-12-17, en código)

**El defecto (ley 12), encontrado en el ensayo:** a una cuenta de Banamex le falta el estado de cuenta de un día (el 8 de
diciembre: subieron del 3 al 7 y del 9 en adelante) y la bandeja decía «No te falta ninguno». R1 sólo miraba el último día subido de
cada cuenta; un hueco en medio no se veía, y sus 3 depósitos no estaban en ninguna lista.

**Ficha.** *Acto:* que la bandeja diga a qué cuenta le faltan movimientos y de qué días. *Quién:* los tres papeles de la bandeja,
cada uno con sus cuentas; Tesorería, todas. *Cuándo:* al abrir la bandeja, cada vez. *Tamaño:* dentro de CSU.51 (grande, firmada).
De las cinco preguntas sólo contesta que sí la de los papeles (tres); no escribe, no es módulo nuevo y el cuadre de Bancos sigue
dando lo mismo (con prueba). Cumple una promesa ya firmada de R1 —«no te falta ninguno» sólo si es verdad— sin decisiones de negocio
nuevas. *Datos:* los archivos del estado de cuenta y, de sus renglones, sólo los saldos que hacen falta. *Heredado:* el cuadre de la
descarga de Bancos (`[CB.73]`), el mismo instrumento, ahora con todas sus roturas y no sólo la primera (ley 9: una pieza, no dos).

**Qué es un hueco:** un lugar donde el saldo no sigue de un archivo al otro. Un día sin archivo en el que el saldo no se movió **no**
es hueco: no hubo movimientos que faltaran. Se miran los archivos del rango, el último de antes y el primero de después (sin éste, un
hueco al final del rango no se ve: lo cazó la prueba contra Postgres). La frase: «Al estado de cuenta de Banamex 9999 le faltan
movimientos del martes 8 de diciembre», junto a la de las cuentas atrasadas, y el título pasa a «No te falta ninguno de los que ya
están aquí».

**Pruebas:** 12 nuevas en el servidor y 4 en la pantalla, sin tocar las que existían; 7 mutantes, los 7 cazados (uno de ellos, que el
cuadre de Bancos dejara de detenerse en la primera rotura, no lo veían las pruebas viejas: ahora sí). La consulta corrió contra
Postgres local con datos inventados y el rol de la app: el hueco sale en todo rango que lo toca y en ninguno que no; otro tenant no ve
nada; quitando el saldo que justifica un archivo encimado, aparece el segundo hueco. 11 ms en local.

**Miré (2026-12-17, 11:55 p.m.):** la pantalla viva en local, con la API local leyendo producción en sólo lectura y la sesión de
Francisco, del 1 al 17 de diciembre. Las tres listas dicen que a la cuenta de Banamex le faltan movimientos del martes 8 de diciembre
(el día que encontró el ensayo) y ninguna inventa otro hueco; las dos cuentas de Santander atrasadas siguen saliendo como antes.
Capturas en escritorio, Fold y celular, claro y oscuro: la frase va en la línea de abajo del título y a 390 px no se corta. La lista
tardó de 1.1 a 1.5 s ya caliente (la primera, 3.5 s), pidiendo desde la PC de Francisco a la base de `md` por la red. **NO MEDIDO:**
cuánto suma R1.1 por sí solo (no se aisló de lo que ya tardaba R1) y el tiempo dentro del servidor de producción; se mide al soltarlo.

### R1.2 — la clave de crédito dice la sucursal, y lo que Kepler ya cobró sale resuelto (✅ ficha del 2026-12-29, firmada por Edgar el 2026-12-30; sin código)

**Pedido de Francisco (2026-12-29), con una captura de «Lo demás»:** un depósito en efectivo con la referencia `C3xxx` espera a
Tesorería, y la tarjeta ofrece al mismo cliente en cinco sucursales o más. *«Cuando las referencias comienzan con C1, C2, C3 sólo
otorgan crédito Padre Hidalgo, Morelia Abastos y Canindo.»*

**Lo medido** (la lectura de producción del 28-dic, del 1 al 24 de diciembre; sin lecturas nuevas):

- De los 429 depósitos pendientes, **38 traen una clave de crédito** en el texto del banco: 33 de la zona de Zamora, 30 en «Lo
  demás». R1 no los resuelve porque la clave existe en las nueve bases (el maestro de clientes se copia entre sucursales) y
  `porElCliente` pide una sola cuenta. CAU los reconoce igual: en nueve cuentas.
- **30 de esos 38 ya tienen su cobro en Kepler**, según el testigo de CAU (el mismo cliente, el mismo importe, cerca de la
  fecha): Crédito ya los capturó. R1 no lo ve porque sólo mira la conciliación (`bank_recon_matches`), que no los liga.
- De los otros 8: 4 no tienen cobro y ninguna factura del cliente cuadra sola (eso es R4a y R4b, abajo); 4 traen la clave en la
  referencia del depositante de BBVA, que R1 lee y CAU no.
- La forma `CR####` (crédito, la nueva de ALC D8) **no la lee nadie**: ni R1 ni CAU.
- Sólo Padre Hidalgo, Canindo y Morelia Abastos venden a crédito (CAU.3.3, medido el 2026-12-18).
- **La regla coincide con Kepler en 30 de 30**: los 30 cobros que Crédito capturó están en la sucursal que dice la zona de su
  clave (el primer candidato de CAU; el 19-dic CAU no halló ningún depósito con dos). Y 34 de los 38 clientes tienen ficha en esa
  sucursal; los otros 4 (los de BBVA) no se pudieron revisar con esta lectura.
- Si esos 38 salen de las listas, quedan 391 pendientes contra 414 sin identificar del libro: la condición 3 de la compuerta
  pasaría. «Hasta 38», por esos 4.

**La regla (Francisco, 2026-12-29).** La clave de crédito dice su zona (ALC D8: `C1xxx` y `CR1###` La Piedad, `C2`/`CR2` Morelia,
`C3`/`CR3` Zamora), y en cada zona da crédito una sola sucursal: **1 → Padre Hidalgo, 2 → Morelia Abastos, 3 → Canindo**.

```
FICHA: CSU.51 R1.2 — La clave de crédito dice la sucursal, y lo que Kepler ya cobró sale resuelto
1. Acto:       decir de qué cliente es un depósito que trae su clave de crédito, sin que lo diga una persona.
2. Quién:      lo hace la Suite. Lo notan los tres papeles de la bandeja: el depósito sale de su lista y entra a
               «identificados» con su razón.
3. Cuándo:     al abrir la bandeja, como hoy (se calcula al leer; no se guarda nada por depósito).
4. Tamaño:     MEDIANO. A.5: tres papeles ven el resultado → sí; cambia una regla que otra pieza lee (lo
               identificado lo cuenta la compuerta del 31-dic) → sí; escribe en Kepler → no; módulo nuevo → no;
               evento → no. No registra cobros ni cambia lo que hace CAU.
5. Datos:      el texto del banco (ya leído); las fichas de cliente de kepler_ods.kdud; los cobros U-A-7 que CAU
               ya lee para su testigo. Dato nuevo: las tres respuestas de la regla en las definiciones de negocio
               (platform.business_definitions), con quién la contestó, cuándo y desde qué fecha rige (ley 5).
6. Heredado:   las formas de clave de CAU (leerCodigosDeCliente, base del lector propio), los criterios de su
               testigo (cobroDelDepositoEnKepler) y su lectura de cobros, las definiciones de negocio de DP. No se
               escribe otro de ninguno (ley 9).
               ⛔ El lector y la propuesta de CAU quedan iguales: si CAU leyera la zona o CR####, registraría cobros
               solo, y eso es R4a.
7. Decisiones: D16–D19, abajo.
8. Rebanadas:  C0 medir el crédito fuera de zona en todas las claves de crédito (lectura de producción autorizada) y
               las tres preguntas en las definiciones, sin respuesta (migración que sólo inserta) → C1 la regla pura
               en identificacion.ts, con el apareo depósito–cobro antes del motor → C2 la lectura (definiciones
               vigentes a la fecha del depósito y cobros de Kepler de la ventana) en la consulta de la bandeja, con
               el tiempo medido antes y después → C3 la evidencia en la tarjeta y en «identificados» («Por su clave
               de crédito», «Kepler ya tiene el cobro U-A-7 0000000») → C4 la compuerta antes y después, separando
               cada razón, y la bandeja vista con su papel.
9. Pruebas:    abajo.
```

**Cómo decide**, en este orden, después de lo que ya decide R1 (la persona, la conciliación, la terminal, la referencia de tienda):

1. **Kepler ya tiene el cobro.** El texto trae una clave (o un RFC que identifica) y Kepler tiene un cobro U-A-7 de esas cuentas
   por ese importe, con los criterios del testigo de CAU (al centavo, o hasta un peso menos; desde 3 días antes del depósito), y
   además:
   - **una sola cuenta entre los candidatos.** La función de CAU (`cobroDelDepositoEnKepler`) devuelve el primero que encuentra y
     no se usa tal cual: se juntan todos y, si son de dos cuentas, no se elige. CAU no cambia.
   - **un cobro para un solo depósito.** Los cobros se aparean con los depósitos antes del motor: un cobro compatible con dos
     depósitos no resuelve ninguno, y un cobro ya conciliado con otro renglón del banco no cuenta. El resultado no depende del orden
     de lectura.
   - **una ventana fija por depósito, de los dos lados** (de 3 días antes a N días después; N sale de la medición de C0), y la
     consulta trae los cobros de esa ventana aunque se pida un solo día: el mes, la semana, el día y un solo renglón dan lo mismo.

   El depósito es de la cuenta del cobro, y la razón es su folio. El testigo se guarda aparte en lo que lee la bandeja y en lo que
   recibe la pantalla: la conciliación real conserva su lugar y «Kepler dice otra cosa» se sigue calculando contra la persona.
2. **La clave de crédito.** Un lector propio de la bandeja lee `C####` y además `CR####` (`MD06CR1234` ya lo lee la forma `MD`), y
   ese mismo lector decide qué fichas de cliente se cargan. `C1234` y `CR1234` son claves distintas: no se igualan. Si la clave es de
   crédito, no trae sucursal adelante y la sucursal de su zona tiene esa ficha, el depósito es de esa cuenta. La regla que vale es
   la vigente **a la fecha del depósito**, no la de hoy. Con sucursal adelante (`06C1234`, `MD06C1234`) gana lo que dice el texto,
   como hoy.
3. Si la regla no está contestada, si la zona no tiene respuesta o si la sucursal de su zona no tiene la ficha: **como hoy**. La
   tarjeta ofrece las cuentas con esa clave y no se adivina.
4. La persona sigue mandando, como hoy. Lo identificado así pasa a «identificados», donde se puede corregir como lo que sale por la
   terminal o la referencia; «pasar» e «identificar» lo rechazan como ya identificado, y si una persona deshace lo suyo, vuelve a
   valer la lectura automática.

**Lo que cuesta.** La migración sólo inserta: mientras esté pendiente, la compuerta del despliegue la declara `NO_MEDIDO` y frena todo
el despliegue. Se aplica en `md` justo después de fusionar, antes de que el vigía suelte (Francisco no tiene la llave de `md`). Las
preguntas nacen sin dueño, como las de DP; mientras nadie se las asigne a Francisco, nadie las puede contestar, y hasta que él las
conteste nada cambia en la bandeja.

| # | Decisión | Recomendación |
|---|---|---|
| **D16** | ¿La regla de zona vive como tres definiciones de negocio, asignadas a Francisco? | **Sí.** Quién da crédito puede cambiar; así cambia con una respuesta nueva, sin código. Francisco escoge desde qué fecha rige al contestar; Edgar se las asigna en la Suite |
| **D17** | ¿«Kepler ya tiene el cobro» cuenta como identificado aunque la conciliación no lo ligue, con una sola cuenta y un cobro por depósito? | **Sí.** Son los criterios con los que CAU evita registrar dos veces, más la unicidad en los dos sentidos |
| **D18** | ¿`CR####` y la zona se leen sólo en la bandeja, y CAU sigue igual hasta R4a? | **Sí.** En CAU, leerlas registraría cobros solos en Kepler: eso se decide con R4a |
| **D19** | La lectura de cobros U-A-7 vive dentro de la consulta de CAU. ¿Se saca a una función compartida, sin cambiar lo que CAU lee? | **Sí.** Así la bandeja no carga la de CAU entera (facturas, aplicaciones, cartera) ni escribe una segunda lectura (ley 9). Es código de CAU: se pide aquí |

**✅ Firma de Edgar (2026-12-30): sí a la ficha de R1.2 y a D16, D17, D18 y D19, como están recomendadas.** Se puede escribir el código,
en el orden de la ficha y con esto claro:

1. **Primero C0.** Si la medición encuentra crédito fuera de zona, se para y se trae la cifra antes de seguir con C1.
2. **CAU no cambia** (D18 y D19): sus pruebas quedan como están y tienen que pasar sin tocarlas.
3. **La migración se coordina antes de fusionar.** Mientras esté pendiente frena el despliegue de todos, y Francisco no tiene la llave
   de `md`: avisa a Edgar con el PR listo, y Edgar la aplica al fusionar.
4. **Después de la migración**, Edgar asigna a Francisco las tres definiciones en la Suite (antes no existen) y Francisco las contesta
   con la fecha desde la que rigen. Hasta entonces nada cambia en la bandeja.

**C0 medido el 2026-12-30** (lectura de producción autorizada por Francisco, sólo lectura). Encontró crédito fuera de zona, así que, como
pide la condición 1, se paró antes de C1:

- **Cobros `U-A-7` de 2026 de clientes con clave de crédito: 3 de 3,510 fuera de su zona**, de dos clientes de La Piedad cobrados en
  Morelia Abastos. Los `CR####`, todos en su zona.
- **Facturas de cartera de 2026 de esos clientes: 1,955 de 7,694 fuera de su zona.** 1,948 son de **CEDIS**, de clientes de las tres
  zonas; las otras 7, de otras sucursales. CAU ya midió que en CEDIS no se aplica ningún depósito (cero cobros en 120 días, 2026-12-18), y
  por eso CEDIS no se enciende en CAU.
- **Depósitos de noviembre y diciembre con clave de crédito en el texto del banco: 180.** 166 tienen su cobro en Kepler (el mismo cliente
  y el mismo importe, de 3 días antes a 30 después): **los 166 en la sucursal de su zona**, ninguno con candidatos en dos sucursales. 14
  no tienen cobro. Sólo uno trae la sucursal escrita: casi todos dependen de la regla de zona.
- **Días entre el depósito y su cobro**, de los 166: 130 el mismo día, 5 de 1 a 3, 24 de 4 a 7, 5 de 8 a 14 y 2 de 15 a 30; ninguno
  antes del depósito.
- **Control:** los `U-A-7` de diciembre por sucursal dieron lo mismo que en la lectura de anticipos del mismo día.

| # | Decisión | Recomendación |
|---|---|---|
| **D24** | ¿CEDIS es destino de la regla de zona? | **No**, igual que en CAU: ahí no se aplica ningún depósito. Una clave de crédito nunca manda un depósito a CEDIS |
| **D25** | ¿Los cobros fuera de zona frenan la regla? | **No.** Son 3 de 3,510. El paso «Kepler ya tiene el cobro» va antes que la zona: si Crédito ya capturó el cobro en otra sucursal, el depósito sale con esa cuenta; si no, la persona lo corrige en «identificados» |
| **D26** | ¿Qué ventana para «Kepler ya tiene el cobro»? | **De 3 días antes a 14 después**: cubre 164 de 166. Los 2 de más de 14 días quedan para una persona, como hoy |

**✅ Edgar dijo que sí a las tres (2026-12-30).** Quedan como las propuso la recomendación, sin cambios.

⚠️ **Lo que D26 NO midió.** La ventana se eligió mirando sólo la cobertura —164 de 166 con 14 días, 166 con 30—, y los dos
errores no cuestan lo mismo: un depósito que queda para una persona cuesta un minuto, mientras que un emparejamiento falso
—otro cobro del mismo cliente por el mismo importe, en otro mes— manda el dinero a la cuenta equivocada y después hay que
desarmarlo. **Cuánto sube ese riesgo al pasar de 14 a 30 días no se midió.** Los 14 días van en el sentido prudente, que es
por lo que se firman; si alguna vez se propone estirarlos, lo que hay que medir es eso y no la cobertura.

⚠️ **Y lo que el «166 de 166» sí prueba, para que no se cite de más.** No es evidencia independiente de la regla de zona:
a la tasa que el propio C0 mide —3 de 3,510, o 0.085 %—, en una muestra de 166 se esperan 0.14 errores, así que hay cerca
de 87 % de probabilidad de ver cero aunque la regla falle exactamente a esa tasa. El número que sostiene la conclusión es
el 3 de 3,510, medido sobre una población 21 veces mayor. La regla se firma igual porque D25 resuelve el caso fuera de
zona por el orden de los pasos —«Kepler ya tiene el cobro» corre antes que la zona—, no por la estadística.
Con esto **C1 puede empezar**. Sigue en pie que la migración se coordina con
él antes de fusionar, porque una sin aplicar detiene el despliegue de todos.

**La crítica de Codex (2026-12-29, sólo lectura)** cambió la primera versión de esta ficha en cinco puntos, comprobados en el código
antes de escribirlos: la unicidad de la cuenta y del cobro (la función de CAU devuelve el primero; en los depósitos a mano, CAU no
aparta los cobros ya usados); la ventana fija de los dos lados; el testigo representado aparte de la conciliación; el lector propio
que también decide qué fichas se cargan; y la vigencia a la fecha del depósito. Pidió además medir el crédito fuera de zona en
**todas** las claves de crédito, no sólo en las 38 de la muestra: es el C0.

**Pruebas.**

- **La regla, pura** (archivo de pruebas nuevo; no se tocan los que existen): una clave `C3` con fichas en las nueve sucursales va a
  Canindo; `CR3###`, `06CR3###` y `MD06CR3###` también; con sucursal adelante gana el texto; sin respuesta, zona sin respuesta,
  respuesta que todavía no regía el día del depósito o sucursal sin la ficha, como hoy; dos claves, nada; un cobro de Kepler del
  mismo cliente e importe lo resuelve con su folio; de otro importe, fuera de la ventana, de dos cuentas, ya conciliado con otro
  renglón o compatible con dos depósitos, no; lo dicho por una persona no se pisa. Cada regla con un mutante que tiene que salir rojo.
- **El mismo resultado con cualquier rango:** el mes, la semana, el día y un solo renglón.
- **Contra base real en el CI:** las definiciones se leen con el rol de la app; otro tenant no las ve; identificar, corregir, pasar y
  deshacer sobre un depósito resuelto por la regla.
- **La pantalla:** lo que recibe dice «Kepler ya tiene el cobro» cuando sólo hay testigo, y «Kepler dice otra cosa» cuando la
  persona eligió otra cuenta.
- **Repetición con la lectura del 28-dic:** salen de las listas hasta 38; control: ningún depósito sin clave cambia y ninguno ya
  identificado se pierde. La condición 3 de la compuerta, antes y después, contando aparte lo que salió por la zona, por el testigo y
  por la conciliación.
- **Tiempo:** la bandeja hoy tarda de 1 a 2.6 s; se mide antes y después, la consulta y el armado por separado. Si sube, la lectura
  de cobros se acota a las cuentas e importes del rango.

### R4a y R4b — el cobro y el anticipo desde la identificación (propuesta del 2026-12-29; D20–D23 contestadas el 2026-12-30; GRANDE, sin ficha firmada)

**Pedido de Francisco (2026-12-29):** al escoger al cliente, ver sus documentos por cobrar y escoger a cuál se abona; si no tiene a
cuál, que se proponga un anticipo; y que el cobro o el anticipo queden en Kepler desde la identificación.

**R4a — el cobro, aplicado al documento que escoge la persona.** Casi todo ya existe en CAU: las facturas fiscales vivas del cliente
(`OpenInvoiceDto`), el reparto entre varias con la última parcial (CAU.4.5, `repartirCobro`), el registro del U-A-7 timbrado con su
bitácora, su interruptor por sucursal y su tope diario, y el reparto automático (CAU.4.6). Lo que falta es la liga: lo que identifica
una persona en esta bandeja no lo lee CAU (CAU reconoce al cliente sólo por clave o RFC). Choca con dos cosas ya firmadas:

- R1 promete que **la pantalla nunca trae saldos** (prueba de R1). Escoger el documento pide verlos.
- CAU §8.4 (firmado el 2026-12-20, ajustado el 24) manda esa decisión, para Crédito, a **«Por decidir»** (CAU.8.6), que todavía no
  existe. «Depósitos por identificar» se queda para Telemarketing y Tesorería.

| # | Decisión | Recomendación |
|---|---|---|
| **D20** | ¿Lo que identifica una persona como «un cliente» alimenta a CAU como tercera forma de reconocerlo (además de clave y RFC)? | **Sí.** Sin pantalla nueva, el registro y el reparto automático de CAU lo aplican con su tope y sus candados; a la persona sólo le queda lo que CAU no puede |
| **D21** | ¿Dónde escoge la persona el documento: en la tarjeta de esta bandeja, montando la pieza de reparto de CAU, o en «Por decidir»? | **En la tarjeta, con la misma pieza de CAU**, sólo para quien tiene la llave de registrar (Crédito y Tesorería); «Por decidir» la reutiliza después. Una pieza, dos lugares (ley 9) |
| **D22** | Con esa llave, ¿la tarjeta muestra los saldos del cliente? | **Sí, sólo con esa llave.** Telemarketing identifica sin ver saldos, como hoy |

**✅ Respuesta de Edgar (2026-12-30): sí a D20, D21 y D22, como base de la ficha de R4a.** No autoriza código: R4a es grande, escribe en
Kepler y espera su propia ficha firmada, con la crítica de Codex. La ficha tiene que traer:

- **Un interruptor propio, por sucursal, que nace apagado** (leyes 7 y 15), y empieza en Canindo (D12). CAU ya registra y reparte sin
  clic en las ocho sucursales: sin él, el primer día una identificación equivocada saldría timbrada en cualquiera.
- **Qué pasa si la persona se equivocó** y el cobro ya quedó en Kepler: quién lo cancela, dónde y con qué documento (ley 3).
- **El cambio a la promesa de R1** («la pantalla nunca trae saldos»), con su prueba: quien no tiene la llave no los recibe del servidor,
  no sólo no los ve.

**R4b — el anticipo.** Kepler lo registra como `U-A-40`; CAU lo dejó fuera a propósito («Anticipos … siguen igual en Kepler»). Un
anticipo lleva su CFDI y después se aplica a la factura con otro documento, así que antes de proponer nada hay que medir: cuántos
`U-A-40` hay en 2026 por sucursal, si se timbran, cuánto tardan en aplicarse y con qué documento, y cuántos depósitos de clientes de
crédito llegan sin factura viva que cubrir (anticipo de verdad, o una factura que todavía no llega al ODS).

| # | Decisión | Recomendación |
|---|---|---|
| **D23** | ¿Se abre el anticipo como rebanada de CSU.51, aunque cambia el alcance de CAU? | **Primero la medición** (lectura de producción, autorizada por Francisco) y la decisión con la cifra, revisada con quien lleva lo fiscal. Ni código ni ficha completa antes. **Con la cifra, Edgar decidió el 2026-12-30 no abrirlo por ahora** |

**✅ Respuesta de Edgar (2026-12-30): sí a D23, primero la medición.** Con la cifra se decide, junto con quien lleva lo fiscal. Hasta entonces
el anticipo se sigue capturando en Kepler, como hoy.

**Medido el 2026-12-30** (lectura de producción autorizada por Francisco, sólo lectura, del 1 de enero al 29 de diciembre de 2026):

- **En todo el año hay 3 `U-A-40`, los tres en CEDIS** (febrero, mayo y julio; el de mayo, cancelado). Ninguno en Padre Hidalgo, Canindo
  ni Morelia Abastos, las tres que dan crédito, y ninguno desde julio.
- **No se timbran:** los dos vivos no tienen ficha de CFDI (`kdfe33m1`).
- **No se aplican:** los dos siguen sin aplicar a ningún documento (`kdm5`), así que no hay tiempo de aplicación que medir.
- **Control:** la misma consulta con el tipo `7` encuentra los cobros `U-A-7` de diciembre en las tres sucursales de crédito; el cero de
  anticipos no es el filtro.
- **Los depósitos de clientes** (la lectura del 28-dic, del 1 al 24 de diciembre): de 88 que CAU reconoce por clave o RFC, 75 ya tienen su
  `U-A-7` aplicado a facturas, 8 traen la clave y no tienen cobro ni una factura que cuadre sola, y 5 no se identifican.

**Qué quiere decir.** En Kepler el anticipo de cliente casi no se usa: proponerlo desde la bandeja no traduce algo que la gente ya hace, abre
una práctica nueva y fiscal (el anticipo lleva su CFDI y otro documento para aplicarlo). Los 8 sin cobro parecen más un pago que cubre
varias facturas (lo reparte CAU.4.5) o un cobro que todavía no se captura que un anticipo. **No medido:** los cobros `U-A-7` vivos sin
aplicar, el dinero que el cliente dejó a favor («anticipo de hecho»); sale de otra lectura.

✍️ **Decidido por Edgar el 2026-12-30, como lo propuso Francisco con esta cifra: R4b no se abre por ahora.** Lo
que queda va a R4a y a «Por decidir»; si Contabilidad quiere empezar a usar el anticipo, se decide aparte con ella.

Tamaño de las dos: **grande** (escriben en Kepler). Antes del «sí», cada ficha pasa por una crítica de Codex en sólo lectura.

## Bitácora

- **2026-11-26** — Rastreo a mano de 623 facturas de contado de Morelia Abastos (10-sep → 26-nov) y cruce con el
  banco de los 41 cortes con hueco: los 128 depósitos están en el banco. Francisco pide dónde vive el módulo; se
  propone este anexo, se hace la maqueta y Francisco la aprueba. Medición de la red (§2).
- **2026-11-26 (noche)** — Francisco elige D1 = a y D2 = b. CSU.26 🧪: el testigo pasa a ser la conciliación de
  Bancos (§2b) — llegó 71.9 %; el hueco grande es Santander 1604 sin pasar al banco (bloqueo de BFU, §8).
- **2026-11-26 (noche)** — CSU.27 🧪. La venta del turno resultó testigo del corte en 698 de 707; con ella, la venta
  sin forma de pago baja de «41 cortes / $686,250.43» (regla hecha a mano en el rastreo) a **33 / $471,283.35** (la
  regla del motor + testigo). La cifra que vale es la segunda.
- **2026-11-26 (noche)** — CSU.28 🧪. Las 3,658 facturas de contado de la red (1–25 nov) tienen su ticket; 3,648 su
  corte. Falta colgar CSU.26–28 del servicio y el contrato (CSU.29): ahí se toca el código de Edgar.
- **2026-11-26 (noche)** — CSU.29 🧪. `origin/main` no traía cambios de Edgar en CSU. La respuesta ya trae la llegada
  y la venta del turno; +34 a +39 KB comprimidos por mes; el anexo cuesta lo de la venta por turno (345–507 ms en la
  base): `[CSU.29b]` queda como deuda con nombre. Sigue CSU.30 (las facturas en la API) y después la pantalla.
- **2026-11-27** — CSU.30 🧪: la API de facturas, con el estado del corte de cada una. En la red (1–25 nov), de 2,082
  «Cont No Fiscal» 1,420 están en cortes que llegaron; de 1,576 «TK Contado», 594. Lo que falta es C3 (CSU.31 y
  CSU.32): ya toca el componente de Edgar.
- **2026-11-27** — Prueba visual en nivel A de la pantalla de hoy, en los 3 perfiles, antes de tocarla (§10): 3 🔴
  de la pantalla de hoy (una fecha futura de Kepler publicada como «último cobro», cifras que no llevan a sus
  cortes, el detalle fuera de la vista en celular y Fold), 1 🔴 de la entrega (CSU.29 y CSU.31 salen juntos), 7 🟠
  y 1 🟡. Quedan como criterios de CSU.31 y CSU.32.
- **2026-11-27** — CSU.31 🧪: la pantalla dice dónde está el dinero. Diseño escrito antes de la plantilla (§11);
  la prueba visual de después, en los 3 perfiles, cumple CSU.UI.1–6, 9 y 10 (cada cifra lleva a su número, el
  detalle a la vista en celular y Fold); CSU.UI.8 y 11 esperan a soltar CSU.29–31 juntos. Sigue CSU.32 (la pestaña
  de facturas y el rastro de una factura).
- **2026-11-27** — Antes de enviar el PR, una revisión independiente del diff encontró 4 defectos y 4 casos de borde.
  Cada uno se verificó en el código y se midió en prod: el que pesaba era el último día del libro de Bancos, que viene
  cortado en 7 de 16 cuentas (29 depósitos, $1,056,681.22, pasan de «sin conciliar» a «por saber»). Los demás son 0
  casos hoy y se corrigieron igual; las llaves sin sub-tipo, 0 colisiones, se declaran.
- **2026-11-29** — CSU.26–31 en prod desde el 28-nov (`/api/health` sirve `fec20d4b0`, que contiene el merge
  `240662d68` del PR #652). CSU.32 🧪: diseño escrito antes de la plantilla (§12) y la pestaña construida. Lo que la
  medición cambió del diseño: sólo el 38 % de las facturas está en un corte depositado a una sola cuenta, así que
  la pantalla nunca atribuye una cuenta a una factura (se retiró la «probable» de la maqueta); 159 folios se repiten
  entre tipos, así que la factura se nombra con su tipo. Hallazgo heredado del sistema: los filtros bajo 44 px al
  dedo (CSU.UI.13).
- **2026-11-30** — Francisco revisó la pantalla en prod, y la prueba de sólo lectura la recorrió con su sesión
  (§13). CSU.26–30 pasan a ✅: las cifras cierran al centavo y cada número lleva a sus cortes. El `GET …/facturas`
  real devuelve lo mismo que se había calculado. CSU.31 queda 🚀 porque el tiempo no pasa: 1.6–1.9 s, y 5.9 s la
  primera del día; de eso, 1.27 s son la respuesta de siempre y 0.59 s el anexo → `[CSU.33]`, que sigue después del
  #656. De la revisión de Francisco sale CSU.UI.14: «Mostrar» decía «Días…» y contaba cortes.
- **2026-11-30 (tarde)** — Francisco preguntó «¿en qué momento se une con el depósito en banco?» y pidió verlo «más
  legible en un trazo». CSU.34 🧪: «Del corte al banco» arriba del detalle, con la hora en que Bancos ligó cada
  depósito. Al responderle apareció CSU.UI.15: la nota «cubre este y otros depósitos» era falsa en 574 de 588 casos de
  noviembre. Ahora compara contra el total del depósito y nombra el otro corte; queda en 14, las ciertas. Sale después
  del #656, en su propio PR.
- **2026-12-01** — CSU.34 en prod (#666). CSU.33 🧪: la lista se pide con `llegada=aparte` y el anexo a `…/llegada`,
  en paralelo. Medido antes de tocar: la lista son 6 consultas en serie (~0.38 s en la base) y el anexo 0.44–0.52 s; lista
  + anexo = la respuesta de siempre con datos reales. La prueba visual encontró que la frase, al crecer, bajaba la
  pantalla hasta 136 px; con un esqueleto del mismo texto, 0 px en escritorio y Fold, 10 px en celular.
- **2026-12-04** — CSU.33 medido en prod (§15b): la consulta de la lista 1.04–1.18 s (antes 1.56–1.88), la primera
  del día 2.98 s (antes 5.87); lista + anexo = la completa con la API real. Queda 🚀: la lista en pantalla tarda
  1.66–1.86 s y en toda la red la pantalla salta 21 px (CLS 0.275) → CSU.UI.16 y `[CSU.33b]`. Se corrige el peso
  dicho en el PR: 3,430 KB contra 4,247, no 1,306 contra 2,057.
- **2026-12-04 (tarde)** — CSU.33b 🧪 (§15c): la tabla ya no se mueve al llegar la llegada en los 3 perfiles. Al
  medirlo se corrigió la causa que se había anotado: la segunda cuenta era la menor; pesaban más la primera oración,
  las cajas de 44 px de los enlaces al dedo y la tira de cifras. Queda CSU.UI.17, del `MetricStrip` compartido.
- **2026-12-15** — Francisco pidió saber con cuánto desfase entra el dinero de la venta. Medido (§16): llega en 2 días y se
  captura en 5, así que «Sin depósito» mide captura y no dinero. Al probar las propuestas cayeron dos: separar por grupo
  de cuentas y ligar Zamora Centro por la suma del día. Queda la ficha de `[CSU.49]`, sin código: Francisco propuso D5, D7, D8
  y D9 el mismo día.
- **2026-12-15 (noche)** — Edgar dijo que sí a las cuatro. R1 🧪: el rótulo dice «Sin capturar en Kepler» y el plazo es uno solo
  con Bancos, 5 días hábiles. Sigue R2 (los dos tiempos).
- **2026-12-16** — Francisco pide dejar el libro del banco en Drive antes del 1 de enero e identificar todo en la Suite, y que eso
  dispare el registro en Kepler. Medido (§17): el libro repite lo que después se captura en Kepler (tienda 99 %, día 95 %); la
  tarjeta sale sola; el efectivo necesita su ficha. Queda la ficha de `[CSU.51]`, GRANDE y sin código: Francisco propuso D10 a
  D13 y aceptó D14 y D15.
- **2026-12-16 (tarde)** — Edgar dijo que sí a las seis. Arranca R1, «Depósitos por identificar».
- **2026-12-16 (noche)** — R1: el motor está hecho y probado (`e202cadd0`, `40840861e`) y la pantalla está dibujada con un día
  real, en espera del visto de Francisco antes de escribirla. Medido al construirlo: la tarjeta da su sucursal 714 de 715 veces,
  y el día de la venta sólo entre semana (el banco junta el viernes, sábado y domingo en el lunes). ⭐ **BBVA pega al folio la
  referencia que tecleó quien depositó** (7 dígitos del banco y 8 de la referencia) y nadie la leía: la traen 158 de 655
  depósitos de ventanilla, y de los 151 con documento en Kepler los 151 son cobro de un cliente. En los cobros de Canindo, los que
  traen clave pasan de 10 a 44 de 411. ⚠️ **Pendiente de Edgar:** Cobros de clientes (CAU, timbra ante el SAT) y la `SSMMDD` de la
  sucursal (CB.132) siguen sin leerla; una `SSMMDD` depositada en ventanilla de BBVA hoy no se reconoce. La pieza que la separa
  ya existe (`referenciaDelDepositante`) y falta decidir si esos dos la usan. **Contestado el 2026-12-30, abajo.**
- **2026-12-16 (cierre de R1)** — Francisco dio el visto al dibujo y R1 queda 🧪: el servidor en `6a91f65c3` y las dos pantallas en el
  commit de este renglón. Lo que cambió contra el dibujo y lo que encontró la revisión independiente están en «R1 — cómo quedó». Sigue soltarla:
  migraciones, permisos, y el uso con Tesorería y la gestora antes del 22.
- **2026-12-16 (antes del PR)** — Francisco autorizó una lectura en producción y encontró dos cosas que ninguna prueba local veía: la
  consulta tardaba de 2 a 9 segundos (corregida, mismo resultado) y el reparto de permisos no alcanza a quienes usan Bancos. Las cifras están
  en «R1 — cómo quedó». Lección: con pocas filas de prueba el planeador elige bien; un cruce de tres listas se mide con los datos reales.
  Las compuertas del push encontraron además estilos que atravesaban componentes y cinco pruebas que no iban a cargar en el CI; al mirar
  las capturas, que en modo oscuro lo marcado no se distinguía. Corregido todo antes del PR.
- **2026-12-16 (reparto)** — Francisco decidió quién opera cada lista y quién supervisa, con lo que dice Kepler de quién captura hoy. La tabla
  está en «R1 — cómo quedó». Falta avisar a Edgar lo que se aparta de D10 y asignarlo cuando R1 llegue a producción.
- **2026-12-17 (en producción y compuerta ensayada)** — R1 llegó a producción. Se ensayó la compuerta con el 1 al 17 de diciembre: la
  condición 2 ya pasa (99.3 %); la 1 no, por estados de cuenta sin subir y por la cuenta de inversión de BanBajío, que no está en la Suite.
  Las cifras están en «La compuerta, ensayada». Lección: el primer resultado dio 91 % y era el lector del libro, no la Suite: en diciembre
  la tienda se escribe en el texto y no en la clave. Un testigo escrito a mano se lee con controles que lo hagan fallar, igual que la
  pieza que se mide.
- **2026-12-29 (R1.2, R4a y R4b)** — Francisco confirma la regla de zona de las claves de crédito y pide aplicar el depósito a un
  documento o a un anticipo desde la identificación. Con la lectura del 28-dic: 38 pendientes traen clave de crédito y 30 ya tienen su
  cobro en Kepler, que R1 no veía. Ficha de R1.2 (mediana) y propuesta de R4a y R4b (grandes) en §17. Lección: antes de proponer una
  pieza nueva se buscó en CAU, y ya registraba, repartía y leía la cartera; lo que faltaba era la liga entre las dos bandejas. La
  crítica de Codex cambió la ficha en cinco puntos (unicidad de cuenta y de cobro, ventana fija, testigo aparte de la conciliación,
  lector propio, vigencia a la fecha del depósito), comprobados en el código antes de escribirlos.
- **2026-12-30 (respuestas de Edgar)** — Firmada la ficha de R1.2 con D16 a D19. D20 a D22, sí como base de la ficha de R4a; D23, primero la
  medición. Ratificadas D1 y D2, y el reparto de las listas que se apartaba de D10. El 31-dic se decide con la medición, y si algo no pasa
  aplica D15. El mismo día firmó las dos que quedaban con propuesta: D6 (el «cobro sin corte» no se muestra por ahora) y la cuenta de inversión de BanBajío (sale de la compuerta).
- **2026-12-30 (el libro, una semana más)** — Edgar aplica D15 sin esperar al 31-dic: el libro sigue y se revisa otra vez el 7-ene. Francisco mide de
  todos modos las cuatro condiciones el 31-dic, para decir qué falta.
- **2026-12-30 (la referencia de BBVA, el pendiente del 16-dic)** — **Cobros de clientes (CAU) no la lee todavía:** leerla registraría cobros
  solos en Kepler, así que se decide en la ficha de R4a, igual que `CR####` (D18). **«Efectivo de tienda» (CB.132) sí la necesita, y ya:**
  desde el 29-dic las ocho tiendas anotan `SSMMDDV`. Comprobado con el código de `main` y un renglón armado: en ventanilla de BBVA el número
  va pegado al folio y esa pantalla no lo ve; en Practicaja, que lo separa, sí. Esta bandeja lo lee en los dos. Es sólo lectura y es de
  Edgar, no de Francisco: `[CB.132.5]`. Mientras, un «sin referencia» de BBVA ahí no prueba que la tienda no la puso.
- **2026-12-30 (R4b medido)** — Con lectura de producción autorizada por Francisco: en todo 2026 hay tres anticipos de cliente (`U-A-40`),
  los tres en CEDIS, sin timbrar y sin aplicar; ninguno en las sucursales de crédito. La propuesta para D23 es no abrir R4b por ahora; se
  decide con Edgar y con quien lleva lo fiscal. Lección: la pregunta «¿cómo lo capturan hoy?» se contesta antes de diseñar; aquí la
  respuesta fue que casi nadie lo hace.
- **2026-12-30 (C0 de R1.2)** — Con lectura de producción autorizada por Francisco: la regla de zona acierta en los 166 depósitos con clave
  de crédito que tienen su cobro en Kepler, y sólo 3 de 3,510 cobros del año están fuera de su zona; la cartera de CEDIS sí lo está, pero ahí
  no se aplica ningún depósito. Se paró antes de C1, como pidió Edgar, y se le propusieron D24 a D26, que firmó ese mismo día. Lección: la cartera y el dinero no viven
  en el mismo lugar; CEDIS tiene la cuarta parte de las facturas de crédito y ninguno de sus cobros.
- **2026-12-31 (la compuerta, medida)** — Con lectura de producción autorizada por Francisco, el paralelo del 23 al 30 de diciembre: pasan
  la condición 1 (todos los depósitos del libro están en la Suite) y la 2 (lo que la Suite resolvió sola coincide en 99.4 %); no pasa la
  3 (262 pendientes contra 240 el 30-dic) y la 4 sigue sin la respuesta de Tesorería. En el paralelo nadie identificó a mano en la Suite.
  Lección: la compuerta se atora en el uso y no en el motor; lo que la Suite hace sola ya alcanza, y lo que necesita a una persona no lo
  tomó nadie. La condición que falta se resuelve con capacitación y llaves, no con código.
