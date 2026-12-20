# Fase NCC — Notas de crédito a clientes

```
OBJETIVO: que cada devolución o bonificación a un cliente quede con la nota que le corresponde ante el SAT y
          en Kepler, vista y revisada desde la Suite
MÉTRICA:  devoluciones de contado cuya pieza devuelta facturó la global sin nota que la compense
          — HOY (1-oct → 14-dic-2026, medido desde el repo): 345 de 366 devoluciones no fiscales con liga, 0 compensadas
          → META: 0 nuevas al mes desde la fecha que fije D1, y lo de 2026 resuelto según D3
CAPA TOPE: C0 (R0 medido el 2026-12-15; sin código de producto)
ÁREA:      Finanzas (Ingresos · Contabilidad)
DUEÑO:     Francisco (con Claude)
ESTADO:    🔴 planeada — ficha y D0, D2, D3, D5, D7 y D8 firmadas por Edgar el 2026-12-17; R1 puede empezar
```

**Con qué se midió:** pg-prod, `system_identifier` verificado, `BEGIN READ ONLY`, el 2026-12-13. Se cruzaron
`kepler_ods.kdm1`/`kdm2` (Kepler) con `fiscal.cfdis` (el XML timbrado). Los scripts y sus salidas llevan montos,
así que viven fuera del repo (equipo de Francisco, `C:\DEV\_tmp\nc-clientes\`, `q0`–`q14`). `[NCC.0.2]` los
trae al repo sin montos. **Aquí no se publica ningún monto: son cifras del negocio.**

**Desde el 2026-12-15 se re-mide con** `node database/scripts/ncc0-devoluciones-en-global-prod.js [desde] [hasta]` (sólo
lectura, 2 min, cinco controles). Lo que cambió respecto a §1 está en §1.4, y manda sobre §1 donde discrepen.

**Cómo nació:** Francisco preguntó si las notas de crédito a clientes son *«un módulo que aún no hacemos y ya
necesitamos pisar»*. Al medirlo salió el hallazgo de §1. Su decisión: *«tenemos que revisar y crear desde la Suite el
módulo de notas de crédito de clientes»*. Es el gemelo, del lado de clientes, de `[ECA.10]`/`[ECA.11]` (notas de
proveedores, [anexo NS](FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md)).

---

## 0. Ficha — completa el 2026-12-15, espera la firma de Edgar

| | |
|---|---|
| **Acto** | Devolver una venta de telemarketing desde la Suite: escoger la factura y las piezas, y que Kepler haga la nota y la timbre. Antes, una lista que sólo lee: lo que la global facturó de más por piezas devueltas. La bonificación sin devolución queda fuera (D0). |
| **Quién** | Telemarketing de 01, 06 y 08: 8 personas, en escritorio. · Contabilidad usa la lista y hace en Kepler las notas de compensación (D3); quién primero, por nombrar (D7). · Prevención autoriza las de mil pesos en adelante (D5). · Edgar firma y enciende por sucursal. |
| **Cuándo** | No es un evento: unas 4 notas al día entre las tres sucursales, con un máximo medido de 23 en un día en la 06. La lista, antes de cerrar diciembre (D7). El piloto, después del de la global y sin tocar del 30-dic al 2-ene (D8). |
| **Tamaño** | La lista, chica: sólo lee y reusa una consulta probada. La devolución, **grande:** escribe en Kepler, timbra ante el SAT, mueve inventario y la tocan tres papeles. |
| **Datos** | §1 y §1.1. Testigo: el XML timbrado de la global (`fiscal.cfdis.xml`), contra Kepler renglón por renglón. |
| **Heredado** | §1.3 |
| **Decisiones** | §4. D0, D2, D3, D5, D7 y D8 firmadas por Edgar el 2026-12-17 en la tarjeta de decisiones (fuera del repo, lleva importes). D4 es de Contabilidad. |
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

**Inferido el 2026-12-13; medido el 2026-12-15 (§1.4):** por qué Kepler lo hace. La lectura es que la devolución contra la `U-D-12` le regresa el
pendiente (`kdm2.c24`) al renglón del ticket, y la global de la noche lo toma, como ya probó `[CSU.45]` con
`c24` > 0. Se confirma en `[NCC.0.3]`.

**Qué significa:** o se paga impuesto sobre ventas devueltas, o, si la póliza de la `U-A-25` baja la venta, la
contabilidad queda por debajo de lo que dicen los CFDI emitidos. Cuál de las dos es la dice el contador. La póliza
de la `U-A-25`: medida el 2026-12-15 (§1.4): **la contabilidad también queda inflada**.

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

### 1.4 R0, medido el 2026-12-15 (1-oct → 14-dic, 8 sucursales)

**El mecanismo (`[NCC.0.3]`).** Devolver contra la factura le regresa al renglón del ticket su pendiente (`kdm2.c24`) por
exactamente lo devuelto, y la siguiente global de contado toma todo ticket de contado con pendiente. No hizo falta una foto
antes y después: se compararon los dos grupos.

| Control | Resultado |
|---|---|
| Devuelto y todavía sin facturar: pendiente = lo devuelto | 137 de 137 renglones |
| Convertido **sin** devolución, en días que siguen sin global: pendiente = 0 | 492 de 492 |
| Cada renglón devuelto tiene destino | 637 de 637: 417 los tomó la global, 137 siguen abiertos, 80 se volvieron a facturar (cambio de cliente), 3 sin ticket |
| XML de la global = lo no facturado del ticket + lo devuelto | 331 de 331 tickets; 12 sin XML en la Suite |
| Negativo: el que ninguna global tomó no está en el XML de su día | 97 de 97 |
| Los mismos tickets que la pantalla Factura global (`[CSU.GL.1]`), que los busca al revés | 344 y 344 |

- **El camino fiscal está limpio:** ninguna devolución `U-A-21` contra `U-D-5` acabó en una global (0 de 146 renglones). Casi
  todo lo que sigue abierto es de clientes con clave, y la global de contado no los toma.
- **La póliza (noviembre):** las 133 `U-A-25` tienen póliza y bajan la venta; la `U-D-12` y la global la suben. La pieza
  devuelta queda como vendida en el SAT **y** en la contabilidad: la nota de compensación corrige los dos.
- **Lo que se queda sin CFDI:** en 314 de 345 tickets la caja convirtió el ticket **completo**, así que lo que el cliente sí se
  llevó se queda en la `U-D-12` no fiscal y lo timbrado es lo que devolvió. En los otros 31 (27 de la 02) sólo convirtió el
  renglón devuelto y el resto sí entró a la global. Va al contador junto con D3.
- **Lo que hay que compensar es el precio de la pieza en la global, no el importe de la nota.** Difieren cuando la caja
  captura mal: en un caso devolvieron 20 paquetes de un ticket de 6 (eran piezas), Kepler lo dejó pasar y la global facturó 20.
- **Reparto (`[NCC.0.5]`):** 1,026 notas con y sin liga, 44 personas; cuatro de cada cinco son de menos de mil pesos y 272 no
  dicen de qué factura salieron (245 son fiscales de caja). ⭐ **Telemarketing (`U-A-21-3`) pesa dos tercios del importe:** 309
  notas en 01, 06 y 08, hechas por 8 personas (una sola hace las 127 de la 06), 306 con su factura, y 137 de las 194 de mil
  pesos o más. Motivos que escriben: caducado, caja dañada, mal cotizado, no lo pidió.

⛔ **Hallazgo aparte, el de más dinero: una global de noviembre lleva TODOS sus tickets dos veces** (306 tickets; Kepler, XML y
póliza coinciden en el doble; no se encontró nada que la compense). Es la única desde julio. La causa probable ya está leída en el
programa de Kepler: abrir dos veces la ventana de tickets los repite (anexo TF §8i). Folio e importe, fuera del repo. `[NCC.0.6]`

**Telemarketing por dentro (`U-A-21-3`, 1-oct → 14-dic; sin canceladas).** Cambia para qué sirve la rebanada: aquí no sobra
facturación, falta control.

- **No tiene el problema de la caja.** La nota también le regresa el pendiente al embarque `U-D-41`, pero sólo 7 de 508
  renglones (4 notas) se volvieron a facturar, y parecen correcciones. No se midió dinero perdido.
- **282 de 306 son parciales.** Se hacen a los 9 días de la factura en la 01, 5 en la 06 y 2 en la 08 (medianas).
- **En 243 de 306 factura y devuelve la misma persona**, y en el sistema nadie más la revisa. 23 notas pasan de cinco mil pesos
  y suman casi la mitad del importe; 62 pasan de dos mil y suman dos tercios. Es lo que decide D5.
- **El motivo se escribe a mano**: «no lo pidió» 89, precio o cotización 27, caducado 20, dañado 10. En el resto no se puede contar.
- ⚠️ **NO MEDIDO:** 86 renglones cuyo embarque quedó en cero sin que nada más los tomara, y 36 sin liga a un renglón de la
  factura. Se miden en R2, antes de armar la primera.

**Lo de la caja se acaba.** Con la global pedida desde la Suite ya no entra lo devuelto (firmado en CSU.GL), así que lo que falta
compensar es finito: 343 tickets, 232 globales, 23 combinaciones de sucursal y mes. Por eso D3 recomienda que Contabilidad haga esas
notas con la lista, y que el trabajo de escribir en Kepler se gaste en telemarketing, que es lo que se repite.

**El camino para timbrar (`[NCC.0.4]`), leído en los programas de Kepler y en `kdmm`; nada se ha timbrado así:**

- El alta `DocNew` acepta una lista `CFDI_rel` (tipo de relación y UUID) y la pasa al CFDI. Nada en el programa impide que el
  UUID sea el de una global. Kepler ya timbra notas con relación 03 (más de 380 desde octubre), ninguna contra una global.
- ⛔ **La `U-A-21` no sirve para compensar:** afecta inventario (`kdmm.c8 = 'S'`, y se ve en el kardex). La pieza ya volvió al
  almacén con la `U-A-25`; entraría dos veces. Tampoco va contra la `U-D-12` ni el ticket: le regresaría el pendiente.
- **Candidata: `U-A-26-1` «Bonificación CFDI»**: timbra y no toca inventario, configurada igual en las 8 sucursales. **0 usos en
  2026**, y su pantalla no está en la caché de esta laptop: falta leerla y ensayarla en una copia.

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
| NCC.0.1 | Panorama y hallazgo (§1) | ✅ re-medido por NCC.0.2 | XML timbrado (331 de 331) |
| NCC.0.2 | La cadena nota → `U-D-12` → ticket → renglón de la global en el repo, sin montos en la salida pública: `database/scripts/ncc0-devoluciones-en-global-prod.js` | ✅ 2026-12-15, §1.4 | XML de la global; control: devolución cuya pieza no entró (97 tickets) |
| NCC.0.3 | **Por qué la global toma la pieza:** `kdm2.c24` del renglón del ticket antes y después de una devolución (foto antes/después, como CSU anexo TF). Sólo lectura, sobre una devolución que ocurra sola; no se provoca una en prod | ✅ 2026-12-15, §1.4 | devueltos (137) contra no devueltos (492) |
| NCC.0.4 | ¿Kepler (`DocNew`, como CAU) puede timbrar una `U-A-21` con `CfdiRelacionado` a la global? Leer lo medido en CAU antes de medir nada | 🔨 la relación sí; la `U-A-21` no, la `U-A-26-1` es la candidata (§1.4). Falta leer su pantalla y ensayar en una copia | un CFDI real de Kepler con relación |
| NCC.0.5 | Reparto de las devoluciones por tamaño, sucursal y persona (para D5) | ✅ 2026-12-15, §1.4 | conteos que cierran contra §1 |
| NCC.0.6 | La global con todos sus tickets dos veces: avisar a Contabilidad, ver si sigue viva en el SAT y cómo se corrige | ⬜ espera a Contabilidad | tickets del día, XML y póliza |

### C1 → C3 · por rebanada (se detallan cuando su capa de abajo tenga testigo)

| Rebanada | Qué | Escribe | Quién la usa primero |
|---|---|---|---|
| **R1** | **Lo que la global facturó de más y falta compensar**: por sucursal y mes, con su global, sus tickets, su desglose por tasa y si ya la cita una nota. ⭐ **La misma regla y el mismo dinero que `[CSU.GL.1]`, en otra consulta** (corregido el 2026-12-17): reusar la suya tardó 43 s por un mes de globales, porque recorre toda la venta de contado. R1 entra por las devoluciones de caja y busca qué renglones de factura o global tomaron cada ticket, con el índice parcial `ix_ncc1_kdm2_origen_ticket` (sin él, 205 s; sin esa búsqueda, menos de un segundo). Lo de más es la parte del total del ticket con impuestos, como lo lleva el XML; el `kdm2.c13` de la global difiere del XML por centavos y no se usa. Controles en prod con `database/scripts/ncc1-global-de-mas-prod.js` (globales de nov-2026): los mismos tickets que `[CSU.GL.1]` (99 y 99), el mismo dinero ticket por ticket (99 de 99 a 5 centavos o menos) y el XML timbrado (107 de 107). v1 = sólo devoluciones: cada global lleva la parte devuelta de cada renglón (la devolución se carga primero a la global de esa noche) y lo que además repitió (`[NCC.0.6]`) se dice aparte y no entra en la nota; los controles comparan devuelto + repetido contra `[CSU.GL.1]`. Cada global dice si **falta compensar**, si **la nota no alcanza**, si su **CFDI está cancelado** o si está **compensada**. Las notas vigentes y las globales que se citan entre sí forman un **grupo** y se compensan juntas: alcanza si la suma de sus notas, cada una una vez, cubre lo de más de sus globales de la lista, con 5 centavos más 1 por global de holgura. Así dos notas pueden completar una global y una nota por mes cubre varias; decidirlo nota por nota dejaba para siempre en «no alcanza» una global compensada con dos notas (tercera revisión, 2026-12-18). Una nota cancelada no cuenta, y la pantalla dice hasta cuándo llegaron los comprobantes emitidos. **La global cuyas notas no alcanzan va en su propia vista, con lo que les falta (una vez por grupo), y no entra en «Falta compensar»** ni en los folios que se copian por mes: si entrara, la nota nueva la compensaría otra vez (segunda auditoría, 2026-12-18). **La de CFDI cancelado en el SAT también va aparte**: una nota no puede citarlo, así que no entra en la nota del mes ni cuenta como «sin folio fiscal». Una nota que cita comprobantes que no están en la lista lo dice, porque su total puede ir repartido. Por omisión se ven los tres meses de calendario hasta hoy, para que un mes sin compensar no se esconda. Mide que deje de pasar cuando la global salga de la Suite | no | Contabilidad |
| **R2** | **Armar la devolución de telemarketing** sin mandarla: reproduce una `U-A-21-3` ya timbrada y se compara campo por campo. Antes se captura lo que el programa de Kepler manda al hacer una, como la R0 de CSU.GL; no se provoca ninguna | no | — |
| **R3** | **Pedirla**, con interruptor por sucursal, usuario propio en Kepler y el mismo escritor de `[CSU.GL.3]` y CC.40; primero contra una copia | **sí** | Telemarketing de la 06 |
| **R4** | Motivo de una lista, autorización por regla con dueño y vigencia (ley 5), botón y piloto | sí | Telemarketing y quien autorice |

Las R2 y R3 anteriores salen si se firma D3(a): la compensación la hace Contabilidad en Kepler, y que la pieza no entre a la global lo resuelve
`[CSU.GL.3]`. Mientras llega, esos tickets se marcan en `N` en la ventana de Kepler.

⛔ Cargar la skill `diseno` antes del primer archivo de C3 (R1). **R1 reusa `FINANCE_CORTES_VER`** (corregido el 2026-12-17): lee los mismos documentos que la pestaña Factura global, con el mismo alcance por sucursal, y entra como pestaña de Cortes y arqueos («Devoluciones en la global»), que ya está en el sidebar. Su tiempo se mide en prod con el índice creado y con tres meses de globales, lo que abre por omisión; el índice va **antes** que el código y fuera del horario de las sucursales (receta en la cabecera de la migración `20261217224429_ncc1_indice_origen_ticket_en_kdm2.js`).

---

## 4. Decisiones

| # | Decisión | Opciones | Recomendación | Quién |
|---|---|---|---|---|
| D0 | **El acto: ¿qué se hace desde la Suite y en qué orden?** | (a) la lista de lo que la global facturó de más y después la devolución de telemarketing · (b) sólo la lista, por ahora · (c) otra | **(a).** Telemarketing son dos tercios del importe, 8 personas y 306 de 309 notas con su factura. Su valor es control, no dinero perdido: si eso no urge, la respuesta es (b). **La bonificación sin devolución, fuera:** 10 notas y 35 ajustes en todo 2026 | Francisco propuso; **Edgar validó el 2026-12-17** |
| D1 | Dónde se corta la causa | (a) que la pieza no entre a la global · (b) dejarla y compensar con nota · (c) las dos | **(c).** (a) ya la firmó Edgar el 2026-12-14 en CSU.GL (D2: sin lo devuelto); falta (b), para lo ya facturado | Contador + Edgar |
| D2 | Quién timbra la devolución de telemarketing | (a) Kepler, pedida por la Suite (`DocNew`, `U-A-21-3`) · (b) la Suite con FE.12 y después reflejarla en Kepler | **(a):** es lo que Edgar firmó para la global; Kepler pone folio, inventario y timbre en un paso, y se reusa el mismo camino y usuario. (b) deja que la nota y el inventario se escriban aparte | Francisco propuso; **Edgar validó el 2026-12-17** |
| D3 | Quién hace las notas de lo que la global ya facturó de más | (a) Contabilidad, en Kepler, con la lista de la Suite · (b) la Suite se las pide a Kepler · (c) no se corrige lo pasado | **(a):** es finito (23 combinaciones de sucursal y mes). La nota es la `U-A-26-1`, que no mueve inventario y hay que ensayar en una copia antes de la primera. Una por mes o una por global: lo dice el contador. La repetida (`[NCC.0.6]`) va aparte | Francisco propuso; **Edgar validó el 2026-12-17** |
| D4 | Las notas fiscales de caja sin `CfdiRelacionados` (238 desde oct) | exigir relación · dejarlas | Lo dice el contador | Contador |
| D5 | ¿Una devolución grande la autoriza alguien? | (a) desde cinco mil pesos, la gerencia de la sucursal · (b) desde dos mil · (c) no, como hoy · otra | **Firmada (otra): desde mil pesos, la autoriza Prevención** (rol `prevencion`; las dos personas, nombradas en la tarjeta). Son 137 de 309 notas, unas 13 por semana, y casi nueve de cada diez pesos. El monto es un dato con dueño (ley 5), no una constante. Sólo vale para lo que se haga en la Suite | Francisco propuso; **Edgar validó el 2026-12-17** |
| D6 | `[CSU.45]`: separar del detector de doble factura los tickets cuya `U-D-12` tiene devolución | — | **Tomada por Claude (técnica), 2026-12-13:** sí. Es otra clase, «pieza devuelta en la global»; mezclarla infla la doble factura. Se hace en CSU, con su dueño | anunciada |
| D7 | Cuándo usa Contabilidad la lista y quién primero | antes de cerrar diciembre · en enero | **Antes de cerrar diciembre.** El nombre, por dar | Francisco propuso; **Edgar validó el 2026-12-17** |
| D8 | Dónde y cuándo es el piloto de telemarketing | la 06 · la 08 · otra | **La 06, con una nota chica:** una sola persona hace todas. Después del piloto de la global y sin tocar del 30-dic al 2-ene; luego la 08 y la 01 | Francisco propuso; **Edgar validó el 2026-12-17** |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| La primera nota de compensación no tiene camino probado | Contabilidad, con Claude | La `U-A-26-1` nunca se ha usado: no se sabe qué póliza hace ni si su pantalla pide algo más | leer su pantalla en Kepler y ensayar en una **copia**; ningún timbre real sin el visto de Edgar |
| `[CSU.GL.1]` no ve una factura fechada más de 5 días antes que su ticket | dueño de CSU.GL | 1 de 345: una `U-D-12` capturada con fecha de agosto para un ticket de diciembre | R1 la hereda: ampliar la ventana o buscar la factura por ticket |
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
| 2026-12-15 | R0 cerrado desde el repo (§1.4): mecanismo confirmado, XML 331 de 331, y los mismos tickets que Factura global. Cae la `U-A-21` como nota de compensación; candidata `U-A-26-1`. R3 pasa a CSU.GL. Hallazgo aparte: una global con todos sus tickets dos veces. Los controles 3 y 5 salieron en rojo la primera vez: el esperado no contaba lo que la caja no convirtió | Francisco · Claude |
| 2026-12-15 | Contabilidad ya revisa la global repetida (`[NCC.0.6]`). Francisco pide avanzar. Telemarketing medido por dentro: no hay doble factura, falta control. Cambia la recomendación: la compensación es finita y la haría Contabilidad con la lista; lo que se escribe desde la Suite es la devolución de telemarketing. Ficha completa; las decisiones van en una tarjeta para Edgar, fuera del repo | Francisco · Claude |
| 2026-12-17 | **Edgar firmó la ficha y D0, D2, D3, D5, D7 y D8 tal como las propuso Francisco**, sin negociar ninguna. D5 cambió en la propuesta: desde mil pesos, autoriza Prevención. Faltan los nombres de quién de Contabilidad usa R1 primero y del contador que decide el criterio de D3 | Francisco · Edgar · Claude |
| 2026-12-17 | El guion marcó en rojo el control 2a: un renglón de la 07 tuvo dos devoluciones el mismo día y su pendiente era la suma. El defecto era del control, no del mecanismo: ahora compara contra lo devuelto en el renglón, sumando sus notas. Re-corrido del 1-oct al 16-dic, los cinco en verde; la negativa (un pendiente alterado en una copia) sale en rojo | Claude |
