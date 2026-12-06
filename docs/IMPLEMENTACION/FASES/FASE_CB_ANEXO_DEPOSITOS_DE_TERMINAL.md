# Fase CB · Anexo DT — Depósitos de terminal: el cobro de la venta con tarjeta, de la descarga a Kepler sin teclearlo

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Hermano de los anexos de
> comisiones ([`NADA_ESPERA`](FASE_CB_ANEXO_NADA_ESPERA_2026-12-04.md), `[CB.62]`) y de traspasos
> ([`TRASPASOS_ENTRE_CUENTAS`](FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md), `[CB.91]`–`[CB.99]`): mismo principio, otro
> documento. Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> ⛔ El repo es público: aquí van cifras redondeadas y códigos de Kepler; ni nombres de capturistas ni números de cuenta.

```
OBJETIVO:  que cada depósito de terminal que el banco abona por la venta con tarjeta de una tienda llegue a Kepler
           como su cobro (U-A-5, aplicado al corte de caja de esa tienda) desde la Suite, conforme llega la descarga,
           sin que nadie lo teclee.
MÉTRICA:   depósitos de terminal cuyo cobro escribió la Suite — HOY (noviembre de 2026, medido el 2026-12-06):
           0 de 679 (≈ $6.9 M). 635 los tecleó a mano alguna de 7 personas en las tiendas, con 3 días de atraso
           mediano (p80: 6); 44 (≈ $86 mil) siguen sin cobro.
           → META: 100 % de los depósitos de terminal posteriores al encendido, escritos por la Suite el mismo día
           en que entra la descarga; 0 tecleados; 0 detenidos sin motivo y dueño a la vista.
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería) · Sucursales
DUEÑO:     ⬜ falta (DDT3)
CIERRE:    ⬜ falta (DDT3)
ESTADO:    🔨 — abierto por Edgar el 2026-12-06 («sí, abre el frente 1 como anexo de CB»). C0 medido; C1–C3 ⬜
```

---

## 1. Qué problema resuelve

**El pedido.** El 2026-12-06 se midió qué más se puede automatizar con los estados de cuenta, después de las
comisiones (`[CB.62]`) y los traspasos (`[CB.91]`–`[CB.99]`). De los ~2,800 renglones del banco que alguien todavía
teclea en Kepler cada mes, el 80 % son depósitos de cobranza, y la parte más grande y mejor resuelta son **los
depósitos de terminal**: la venta con tarjeta de cada tienda. Edgar: *«sí, abre el frente 1 como anexo de CB»*.

**Lo medido** (`pg-prod`, `system_identifier 7688376744939610156`, sólo lectura, 2026-12-06; descarga del banco del 1
al 30 de noviembre; el SQL, en §9):

| Hecho | Cifra | Fuente |
|---|---|---|
| El universo | **679 depósitos de terminal** («VENTAS DEBITO/CREDITO … TERMINALES», «VENTAS TDC INTER»), ≈ $6.9 M, en **3 cuentas BBVA** | `finance.bank_movements` (`sync_source='banco'`) |
| Con cobro en Kepler | **635 (93.5 %)**, todos `U-A-5` «Cobro PUE»; 44 sin cobro (≈ $86 mil) | `finance.bank_recon_matches` |
| La forma del cobro | **uno por depósito** (635 de 635), cliente `CONTADO` (`kdm1.c10`), serie `c5 = 1`, fecha del documento = día del banco (mediana 0 días), importe = el depósito en **618 de 635** (97.3 %), 0 cancelados | `kepler_ods.kdm1` |
| A qué se aplica | **al corte de caja POS `U-D-23`** (`kdm5` → `D-23-1`) en 635 de 635; a **un solo corte en 587** (92.4 %), a 3 como máximo, 1.09 en promedio; aplicado completo en 618 | `analytics.kepler_kdm5_vigente` |
| ¿El corte ya existe cuando llega el depósito? | **sí en 684 de 690 aplicaciones (99.1 %)**; el corte es del día anterior al depósito (mediana 1 día, p90 3) | `kdm1` del corte (`c9`, `c68`) |
| Quién lo teclea | **7 capturistas de Kepler en las tiendas** (`kdm1.c67`); la Suite, 0 | `kdm1.c67` |
| Con qué atraso | mediana **3 días**, p80 **6**, entre el abono del banco y la captura | `kdm1.c68 − día del banco` |
| El concepto | **texto libre, una forma por tienda** («VENTA DE TARJETA DEL DIA dd/mm/aa …», «DEPOSITO TARJETAS BBVA … VTA dd/mm/aaaa», «VTA DEL dd-mm-aa»…): el día de venta sólo vive ahí | `kdm1.c24` |
| De qué tienda es cada terminal | **ya es un hecho de la Suite**: 10 terminales, cada una con una sola sucursal; 662 de 662 aciertos dejando fuera el caso que se juzga, contra 14.5 % de la terminal de al lado (placebo) | `[CB.62.33]`, `terminalesConocidas` (medido el 2026-12-04) |

**Lo que cuesta hoy.** Siete personas en las tiendas teclean ~630 cobros al mes que la Suite ya puede derivar, y
el corte de caja de la tienda se queda «sin cobro» 3 días en promedio (6 en el peor 20 %). Mientras tanto, la
conciliación del banco, el Cuadre y el motor de comisiones esperan a esa captura: el motor de comisiones, sin el
`U-A-5`, no sabe el día de venta y tiene que escribir el gasto con la fecha del cargo («CARGO» en vez de «VTA»).

---

## 2. Cómo se resuelve, y por qué así

**El principio es el de `[CB.62]` (D1 de Edgar, 2026-12-04): el motor escribe conforme llega; nadie captura; no
hay botón.** Aplicado a este documento:

1. Entra la descarga del banco (el evento `bancos_movimientos` que ya escucha el worker: **sin reloj**, la regla
   de Edgar de «ningún cron»).
2. Por cada depósito de terminal nuevo, la Suite resuelve **la tienda** (por su terminal, `[CB.62.33]`), **el
   corte o cortes** de esa tienda a los que se aplica y **cuánto a cada uno** (§2.2), o un **motivo** visible.
3. Re-lee Kepler: si ya existe un `U-A-5` de ese depósito, **cede** y lo anota (§2.3).
4. Escribe el cobro con el escritor que ya existe (§2.1), verifica el efecto (el saldo del corte bajó exactamente
   el importe) y lo deja en su bitácora.

### 2.1 No se inventa un escritor: se generaliza el del cobro `U-A-7` (`[CC.33]`, ADR-056)

`libs/finance/src/lib/customer-ledger/cobro.armador.ts` + `kepler-cobro-sink.adapter.ts` ya escriben un cobro en el
Kepler de una sucursal: `kdm1` + un abono en `kdue` + una aplicación por documento en `kdm5` + la póliza de ingresos
(`kdc2AAMM`: cargo a `102` bancos, abono a `115` clientes, tipo `I`), con folio reservado, idempotencia por
`kdm1.c11`, interruptor y verificación del efecto. Nació de **escribir un cobro de verdad** (`CC.25`, `CC.33`).

Lo que cambia para la terminal: tipo **5** en vez de 7, cliente **`CONTADO`**, la aplicación va a un **corte
`D-23-1`** en vez de a una factura `U-D-8`, la fecha es **la del depósito** (como ya hace), y el concepto lo pone la
Suite, **uniforme**, con el día del corte que se cobra (un hecho de Kepler, no el texto libre de hoy).

⚠️ **Una diferencia que puede jugar a favor, NO MEDIDA todavía:** el `U-A-7` necesita complemento de pago y la Suite
**no puede timbrar** (`CC.26`: lo hace el programa `FE4Cobro`). El `U-A-5` es «Cobro **PUE**» (pago en una sola
exhibición), y un pago PUE no lleva complemento. Si se confirma (`[CB.101.3]`), este frente no hereda esa obligación
abierta; si no, se decide antes de escribir (DDT4).

### 2.2 Qué corte cobra cada depósito: una regla que se mide contra lo que ya hicieron las personas

El 92.4 % de los depósitos se aplica a un solo corte, del día anterior, que **ya existe** cuando llega el depósito
(99.1 %). La regla candidata: *los cortes `U-D-23` de la tienda con saldo pendiente y fecha entre el día del
banco − 3 y el día del banco, del más viejo al más nuevo, hasta cubrir el importe; si dos repartos distintos caben,
no se escribe y se dice por qué*.

⛔ **No se adopta por parecer razonable: se adopta si reproduce la elección humana.** Criterio de `[CB.101.4]`: sobre
los 635 cobros de noviembre, **≥ 98 % con el mismo corte y el mismo importe** que tecleó la tienda, y la misma regla
con los cortes de **otra** tienda (placebo) muy por debajo. Lo que la regla no resuelva queda **detenido con su
motivo**, nunca escrito contra el corte equivocado: no encontrarlo deja el día visible; escribirlo mal es un error
silencioso (la lección de `[CB.62.45]`).

### 2.3 Los candados: la Suite cede ante un hecho, y después del encendido nadie más escribe

Mientras las tiendas sigan tecleando, puede haber dos cobros del mismo depósito, y el corte quedaría
**sobrecobrado**. Por eso:

- **Antes de escribir**, se busca un `U-A-5` del mismo depósito con la regla que ya está medida en `[CB.62.45]`
  (misma cuenta, importe a ±10 centavos, ±3 días). Si existe, la Suite **no escribe** y anota «ya en Kepler».
- **Un hecho no cede ante la conjetura de otra corrida** (`[CB.62.17]`): lo que la Suite ya escribió no se revisa
  con una heurística posterior.
- **Desde el encendido de cada tienda** (DDT1), un `U-A-5` tecleado a mano sobre un depósito de terminal es una
  anomalía: se lista, no se borra (en Kepler, cancelar es un acto del programa, `CC.26`).

### 2.4 Lo que se gana de paso

- **Comisiones (`[CB.62]`)**: con el `U-A-5` escrito el mismo día, el bloque se resuelve por el depósito («VTA» con el
  día de venta) y deja de depender de la terminal («CARGO» con la fecha del cargo).
- **Cortes/Sucursales y su anexo FB**: el corte pasa a «cobrado» el día que llega el dinero, y la pregunta «¿la
  venta con tarjeta llegó al banco?» se contesta sola.
- **El Cuadre y la conciliación**: dejan de esperar a la captura de la tienda.

---

## 3. Qué NO incluye

- **El depósito en efectivo de la venta de la tienda** (~750 `U-A-5` al mes): necesita casar el depósito con el
  corte por otra vía, y depende del anexo FB de Cortes/Sucursales, que espera la firma de Edgar (ADR-129, D1–D3, D7).
- **El cobro a clientes de crédito** (`U-A-7`, ~835 al mes): el banco casi nunca dice quién pagó (BFU P2); necesita
  una referencia de pago por cliente, que es decisión de negocio.
- **Timbrar** y **cancelar** un cobro: los dos son actos del programa de Kepler (`CC.26`).
- **Cortes de camioneta** (también `U-D-23`, en las rutas): este frente sólo cobra cortes de la sucursal de la
  terminal.
- **Terminales de otros bancos**: en noviembre los 679 depósitos son de 3 cuentas BBVA. Una terminal nueva entra sola
  cuando junta su evidencia (`EVIDENCIA_MINIMA_TERMINAL`, `[CB.62.33]`).

---

## 4. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| CB.101 | El universo, la forma del cobro, a qué se aplica, quién y con qué atraso (§1) | ✅ 2026-12-06 | la descarga contra `kdm1`/`kdm5` vigente, noviembre |
| CB.101.1 | **La huella completa de un `U-A-5` de terminal**: qué tablas deja Kepler al capturarlo (`kdm1`, `kdue`, `kdm5`, póliza, ¿`kdc126`?, ¿saldo de bancos?), clonada de cobros reales, igual que `CC.25`. ⛔ Kepler no tiene disparadores: lo que mueve el programa lo tiene que mover el escritor | ⬜ | un cobro real de terminal, fila por fila, y su diferencia contra el `U-A-7` |
| CB.101.2 | **La caja (`kdm1.c12`) y la cuenta de tesorería (`c45`) de cada terminal**, derivadas del cobro anterior de la misma terminal (como `CC.33`: la caja no se inventa; sin precedente, se niega) | ⬜ | los 635 cobros de noviembre: ¿una sola caja y una sola cuenta por terminal? |
| CB.101.3 | **¿El `U-A-5` lleva CFDI o complemento?** (`kdfe33m1`) — decide si hereda el «no timbra» | ⬜ | los `U-A-5` de terminal de una sucursal en el Kepler de la sucursal |
| CB.101.4 | **La regla del corte** (§2.2) | ⬜ | ≥ 98 % igual a la elección humana en los 635 de noviembre; placebo con otra tienda |

⛔ Sin importer: todo se lee del ODS y de la descarga. Unidad: pesos con impuestos (el depósito es lo que la tienda
cobró con tarjeta; lo que se guarda conserva la base de Kepler).

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| CB.102 | **El detector**, puro: de la descarga, cada depósito de terminal → tienda, corte(s) e importes, o motivo. Reusa `terminalesConocidas` y `HOLGURA_DEPOSITO` de `[CB.62]` (una regla, no una copia) | ⬜ | noviembre completo como control: reproduce `CB.101.4`; mutantes en rojo |
| CB.102.1 | **El armador, generalizado**: `cobro.armador.ts` acepta tipo 5, cliente `CONTADO` y aplicación a `D-23-1`; concepto uniforme con el día del corte. Sin armador nuevo (ADR-056) | ⬜ | las pruebas de `[CC.33]` siguen verdes + las nuevas del tipo 5 |
| CB.102.2 | **Los candados** (§2.3): cede ante el cobro ya capturado; lo escrito no cede ante una conjetura | ⬜ | casos de noviembre con cobro humano: 0 escrituras |

### C2 · API y escritura
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| CB.103 | **El escritor**: el sink de `[CC.33]` generalizado; **interruptor por sucursal que nace apagado**; idempotencia por `kdm1.c11`; verificación del efecto (el saldo del corte baja exactamente el importe) | ⬜ | sí | ⛔ obligatoria: ensayo en `md` con `ROLLBACK` sobre depósitos reales, y canario con `COMMIT` en una tienda cuando Edgar lo encienda (DDT2) |
| CB.103.1 | **La pasada**: oyente de `bancos_movimientos` en el worker (sin reloj, con su `DISABLE_*`); bitácora nueva `finance.bank_terminal_kepler_writes` (`tenant_id` + audit + RLS; llave = el movimiento del banco) con estado, motivo, intentos y `next_at`; lectura para la pantalla | ⬜ | sí | servicio real contra Postgres, como `app_runtime`, en rollback |

### C3 · UI
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| CB.104 | **En Bancos › Contra Kepler**, junto a Comisiones y Traspasos: lo escrito hoy, lo detenido con su motivo y quién lo destraba, y las anomalías (cobro tecleado después del encendido). **Sin botón de escribir.** | ⬜ | se mide al empezar |

⛔ Antes del primer item C3: la skill `diseno` (§0a, los doce pasos) y la sección «Observaciones de diseño UI —
revisión del plan» al final de este documento.

---

## 5. Decisiones

| # | Decisión | Quién | Recomendación | Estado |
|---|---|---|---|---|
| **DDT1** | **Las tiendas dejan de capturar el cobro de la terminal**: la Suite es la única que lo escribe, sin botón, desde el encendido de cada tienda | Edgar (personas y proceso) | **Sí.** Antes del encendido, la Suite cede ante lo que la tienda ya tecleó; después, lo tecleado se lista como anomalía | ⬜ |
| **DDT2** | **Encender la escritura en prod**, tienda por tienda, empezando por un canario | Edgar (escribe en Kepler) | La tienda que `CB.101.4` muestre con más depósitos a un solo corte y cero ambigüedad | ⬜ |
| **DDT3** | **Dueño y fecha de cierre** del frente | Edgar | — | ⬜ |
| DDT4 | Si `CB.101.3` muestra que el `U-A-5` sí lleva complemento: ¿se escribe y se timbra por el camino de Kepler, como `[CC.33]`? | Edgar, sólo si aplica | Se plantea con la medición | ⬜ condicional |
| — | Reusar el escritor de `[CC.33]`, el detector de terminales de `[CB.62.33]` y la tolerancia de `[CB.62.45]`; concepto uniforme; oyente en vez de reloj | Claude (diseño y proceso) | Decidido aquí, por ADR-056 | ✅ |

---

## 6. Riesgos y bloqueos

| Riesgo o bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| **Dos cobros del mismo depósito** (tienda + Suite): el corte queda sobrecobrado | Claude | La tienda sigue tecleando | El candado de §2.3 y DDT1 |
| **Falta una tabla en la huella**: el cobro existe y un saldo de Kepler no se movió | Claude | Kepler no tiene disparadores | `CB.101.1` y la verificación del efecto en `CB.103` |
| **El corte todavía no existe** (6 de 690 en noviembre) | — | La tienda no ha cerrado su corte | Se queda detenido con su motivo y se reintenta con `next_at`; nunca se escribe contra otro corte |
| **Un depósito que cubre varios cortes** (fines de semana, hasta 3) | Claude | La terminal liquida días juntos | La regla medida de `CB.101.4`; si es ambigua, no escribe |
| **El complemento de pago**, si el `U-A-5` lo lleva | Edgar (DDT4) | La Suite no puede timbrar (`CC.26`) | `CB.101.3` |
| **La escritura en prod** | Edgar (DDT2) | Escribe en Kepler | Ensayo con `ROLLBACK` primero; el interruptor lo enciende Edgar |

---

## 7. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida** un mes después del encendido, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. El escritor **ejercido contra una base real** con los depósitos reales (ensayo con `ROLLBACK` + canario)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Ningún primitivo nuevo fuera de `libs/`: el escritor es el de `[CC.33]` y el detector usa el de `[CB.62]`
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod y encendido**, o escrito por qué no y qué falta

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-06 | Análisis «qué más se puede automatizar con los estados de cuenta» (noviembre, sólo lectura): ~2,800 renglones tecleados al mes; el 80 %, cobranza. Edgar abre este frente | Edgar · Claude |
| 2026-12-06 | C0 medido (`CB.101`): 679 depósitos, 635 con `U-A-5` tecleado, uno por depósito, 92.4 % a un solo corte, el corte ya existe en el 99.1 %. Se encuentra el escritor de cobros de `[CC.33]` para reusarlo | Claude |

---

## 9. Cómo se midió (`CB.101`)

Sólo lectura (`SET default_transaction_read_only = on`), `app.tenant_id` del primer tenant, identidad del clúster
verificada por `system_identifier`. Ventana: `movement_date` del 1 al 30 de noviembre de 2026.

```sql
-- 1) El universo: los depósitos de terminal de la descarga y su documento casado.
WITH m AS (
  SELECT bm.id, bm.movement_date, bm.amount_in imp
    FROM finance.bank_movements bm
   WHERE bm.sync_source = 'banco' AND bm.deleted_at IS NULL AND bm.movement_date BETWEEN '2026-11-01' AND '2026-11-30'
     AND bm.amount_in > 0
     AND (upper(bm.concept) LIKE '%TERMINALES%' OR upper(bm.concept) LIKE 'VENTAS TDC%'
          OR upper(bm.concept) LIKE 'VENTAS DEBITO%' OR upper(bm.concept) LIKE 'VENTAS CREDITO%')),
rm AS (SELECT DISTINCT ON (r.bank_movement_id) r.bank_movement_id, r.kepler_sucursal suc, r.kepler_doc_tipo tipo,
              btrim(r.kepler_doc_folio) folio
         FROM finance.bank_recon_matches r JOIN m ON m.id = r.bank_movement_id
        ORDER BY r.bank_movement_id, r.created_at)
SELECT m.*, rm.suc, rm.tipo, rm.folio FROM m LEFT JOIN rm ON rm.bank_movement_id = m.id;

-- 2) La cabecera del U-A-5 (entra a ix_kdm1_abono_doc):
--    kdm1 h ON h.c2 = 'U' AND h.c3 = 'A' AND btrim(h.sucursal) = suc AND btrim(h.c1) = suc
--             AND h.c4::integer = 5 AND btrim(h.c6) = folio            → c9, c10, c24, c43, c67, c68, c16/c42
-- 3) Sus aplicaciones VIGENTES (entra a ix_kdm5_abono):
--    analytics.kepler_kdm5_vigente k ON k.sucursal = suc AND btrim(k.c1) = suc AND k.c2 = 'U' AND btrim(k.c3) = 'A'
--             AND btrim(k.c4::text) = '5' AND btrim(k.c5::text) = <c5 del cobro> AND btrim(k.c6) = folio
--    → cargo = c8-c9-c10 (D-23-1 = corte de caja POS), folio del corte c11, aplicado c13
-- 4) El corte (entra a ix_kdm1_venta_doc):
--    kdm1 h ON h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.sucursal) = suc AND h.c4::integer = 23 AND h.c5::integer = 1
--             AND btrim(h.c6) = <folio del corte>                      → c9 (día del corte), c68 (captura)
```

⚠️ Dos trampas que costaron una vuelta: `btrim()` sobre las columnas de `kdm1` sin el predicado parcial del índice
(`c2 = 'U' AND c3 = 'A'`) barre la tabla entera (la consulta pasó de minutos a segundos al corregirlo), y una
transacción de sólo lectura no deja crear tablas temporales: todo va en CTE.
