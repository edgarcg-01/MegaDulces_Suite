# Cómo funciona la ventanilla de un banco — recepción y entrega de efectivo

> **Pedido de Edgar, 2026-12-06:** *«analiza cómo funciona un sistema bancario, específicamente en
> apartado de recepción y entrega de dinero en ventanilla; basate únicamente en investigar sistemas
> bancarios»*. Y después: *«documenta esta investigación, y dime qué ingeniería hay de por medio en
> cuanto a código y estructura»*.
>
> **Qué es este documento.** La **lente** bancaria, documentada con sus fuentes. Es el complemento de
> [`AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md`](AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md), que
> **juzga** nuestra Caja General con esta lente: aquel dice *qué rechazaría un banco*; éste dice
> **cómo lo hace el banco y por qué**. Nada de este archivo mide nuestro sistema.
>
> **Aplicada a nuestro sistema:** [INGENIERIA_INVERSA_CAJA_GENERAL_2026-12-06](INGENIERIA_INVERSA_CAJA_GENERAL_2026-12-06.md)
> mide `/finanzas/caja-general` con esta lente, y el
> [registro de irregularidades](IMPLEMENTACION/FASES/FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md)
> es el plan que sale de ahí.
>
> **Nivel de evidencia: D (fuente externa).** Todo sale de documentación de producto de core banking
> (Oracle Banking Branch / FLEXCUBE, Mifos X / Apache Fineract, CU*BASE) y de manuales de
> examinadores (FDIC, NCUA, OCC, FFIEC/FinCEN). **No se midió ningún banco real.** Lo que una fuente
> no dijo se declara como no verificado (§13), no se completa de memoria. Las citas van **en inglés,
> textuales**, porque el vocabulario exacto del producto es parte de lo aprendido.

---

## Índice

| § | Línea | Sección |
|---|---:|---|
| 1 | 49 | El principio que gobierna todo: el efectivo siempre tiene dueño |
| 2 | 74 | El día no es una fecha: son lotes anidados |
| 3 | 103 | Recepción de dinero (depósito) |
| 4 | 135 | Entrega de dinero (retiro) |
| 5 | 168 | Transferencias internas: nadie «mueve» efectivo, se compra y se vende |
| 6 | 201 | Límites y autorización |
| 7 | 217 | El cierre: conteo físico contra sistema, y el descuadre es un asiento |
| 8 | 254 | Reversas: no se borra, se contra-asienta |
| 9 | 276 | La bitácora es un producto, no un log |
| 10 | 293 | Los controles que el regulador verifica |
| 11 | 320 | La capa de reporte obligatorio |
| 12 | 335 | Automatización física (TCR) |
| **13** | **348** | **⭐ La ingeniería: código y estructura** (13.1 libro · 13.2 custodia · 13.3 lote · 13.4 concurrencia · 13.5 estados · 13.6 `function_code` · 13.7 denominaciones · 13.8 cierre · 13.9 resumen) |
| 14 | 645 | Los siete patrones que se repiten |
| 15 | 664 | Lo que NO se pudo verificar |
| 16 | 688 | Fuentes |

---

## 1. El principio que gobierna todo: el efectivo siempre tiene dueño

En un core bancario **no existe «el efectivo de la sucursal»** como saldo único. Existe una cadena de
custodias, cada una con su propia cuenta contable (GL) y su responsable con nombre:

```
Banco Central / Currency Chest
        ↓  Buy Cash from Currency Chest
    Bóveda (Vault ID — Vault Teller)
        ↓  Buy Cash from Vault  /  Sell Cash to Vault
    Caja (Till / Teller ID — un cajero)
        ↓  Cash Deposit  /  Cash Withdrawal
            Cliente
```

Cada nivel es una **cuenta de mayor distinta** (`Teller Cash GL`, `Vault Cash GL`). Mover un billete
entre niveles no es un movimiento logístico: es un **asiento de partida doble**. Oracle documenta el
asiento textualmente: `Dr Teller Cash GL & Cr Vault Cash GL` al comprar efectivo a la bóveda, y el
espejo exacto al venderlo.

Consecuencia de diseño: **nunca hay efectivo sin dueño**. Si el billete existe, está cargado a la GL
de alguien identificable. No hay «en tránsito» como limbo — el tránsito es un GL más.

---

## 2. El día no es una fecha: son lotes anidados

La unidad de trabajo no es el día calendario sino la **posting date** y tres lotes que se abren y
cierran en orden:

| Lote | Quién lo abre | Qué habilita |
|---|---|---|
| **Branch Batch** | Supervisor / Branch Manager | Que la sucursal opere ese día |
| **Vault Batch** | Vault Teller | Que la bóveda entregue o reciba |
| **Teller Batch** | Cajero | Que esa caja registre transacciones |

Reglas duras que documenta el producto:

- **«The teller batch can be opened and closed only once for the posting date.»** No hay reapertura:
  un día cerrado está cerrado.
- Para transferir efectivo a la bóveda, **el lote del cajero y el de la bóveda deben estar ambos
  abiertos** en esa fecha. Si la contraparte no abrió su día, la operación no existe.
- En FLEXCUBE, antes de cualquier operación con efectivo el sistema **verifica que haya una caja
  abierta** (`Open Teller Till`, DEDTILOP).
- **«A till that you have opened cannot be used by any other user during the day, unless it is
  balanced and reassigned to another user.»** La caja es de una persona a la vez, y el relevo exige
  cuadre previo.

El cierre de sucursal se hace **«after confirming that all the branch transactions have been
accounted for in the account books»** — la sucursal no cierra por hora, cierra por contabilidad
completa.

---

## 3. Recepción de dinero (depósito)

Dos modalidades, y la distinción es el corazón del control.

**Un paso (single step):** el cajero recibe el efectivo y pasa los asientos en la misma pantalla.

**Dos pasos (two step):** separa a quien *captura* de quien *recibe el billete*.

- **Paso 1 — Teller:** captura cuenta, monto, moneda. Textual: *«The accounting entries are not
  passed at this stage.»* Se genera un **Token Number**.
- **Paso 2 — Cashier (función CHDP):** toma la transacción pendiente, **llama al cliente por su
  token**, recibe el efectivo físico, verifica denominaciones y guarda. Ahí se actualiza su caja y se
  pasan los asientos:

```
Dr  Cash GL                           (monto)
Cr  Customer A/c                      (monto − cargos)
Cr  Income GL                         (cargos)
Dr  Income GL  / Cr Tax payable GL    (impuesto sobre el cargo)
```

Detalles que importan:

- **`Pickup` es obligatorio antes de guardar** — error literal: *«Please click on pickup before
  save»*. Cualquier cambio de cuenta, moneda, monto o tipo de cambio **obliga a repetir el pickup**.
  No se puede editar el monto después de que el sistema valuó la operación.
- Las **denominaciones deben cuadrar con el monto** antes de guardar.
- *«If a token is in use... the system displays an error message.»* Un token no se atiende dos veces.
- Una transacción cuyo paso 1 ya se completó **no se puede borrar**.

---

## 4. Entrega de dinero (retiro)

Mismo esquema de uno o dos pasos, pero la contabilidad revela la lógica: el dinero sale de la cuenta
del cliente **antes** de que el billete salga de la caja, y queda estacionado en una GL puente.

- **Paso 1 — Teller (CHWL):** captura, `Pickup`, genera el aviso. **No actualiza la caja**, esté
  abierta o no. Pero sí asienta:

```
Dr  Customer A/C         (monto + cargos)
Cr  Misc-credit GL       (monto)     ← el dinero vive aquí mientras no se entrega
Cr  Intermediary GL      (cargos)
```

- **Paso 2 — Cashier (CHW2):** toma la transacción de su cola, llama por token, **verifica las
  denominaciones contra el efectivo físico**, corrige si hace falta y guarda:

```
Dr  Misc-Credit GL   / Cr  Cash GL         (monto)
Dr  Intermediary GL  / Cr  Income GL       (cargos)
Dr  Income GL        / Cr  Tax payable GL
```

⭐ **La GL puente es el instrumento clave**: su saldo distinto de cero dice exactamente *«dinero
cargado al cliente que todavía no salió por la ventanilla»*. Es una lista de pendientes que **se mide
sola**, no un reporte que alguien arma.

Denominaciones en la entrega: existe **`Preferred Denomination`**; si no se captura, el sistema toma
la denominación más alta disponible. El botón **`Populate`** reparte el monto *«into the bigger
denominations first»*. Si no alcanza: **«Denomination not available»**.

---

## 5. Transferencias internas: nadie «mueve» efectivo, se compra y se vende

Las nueve operaciones Till-Vault documentadas:

| Operación | Qué hace |
|---|---|
| **Buy Cash from Vault** | El cajero toma efectivo de la bóveda |
| **Sell Cash to Vault** | El cajero devuelve excedente — *solo* cuando supera el límite de su template |
| **Buy Cash from Till** | Un cajero toma efectivo de **otro cajero** |
| **Sell Cash to Till** | Un cajero pasa excedente a otro cajero |
| **Buy Cash from Currency Chest** | El Vault Teller surte la bóveda desde el Banco Central |
| **Sell Cash to Currency Chest** | Devuelve al Banco Central, **después de que todos los cajeros vendieron su excedente** |
| **Denomination Exchange** | Cambio de denominaciones del cajero |
| **Vault Denomination Exchange** | Lo mismo en bóveda |
| **Inter Branch Transactions** | Solicitud al depósito central de efectivo |

Observaciones:

- El vocabulario es **comprar/vender**, no transferir. Cada traspaso tiene dos partes con interés
  contrapuesto y un asiento que no admite medias tintas.
- **Validación de fondo:** *«If the cash position of the Vault Teller is less than the total cash
  requested by the Teller, the system displays an error message.»* No se entrega lo que no se tiene.
- **Dirección obligada:** vender a la bóveda **solo** procede si se excede el límite. No es voluntad
  del cajero.
- En las páginas leídas, estas transferencias son de **un solo paso** (un Submit), salvo que un
  warning las mande a autorización. Oracle sí menciona que *Buy Cash from Till* puede exigir
  **consentimiento del cajero receptor cuando esa característica está habilitada** — la confirmación
  de la contraparte es **configurable, no universal**.
- La pantalla **Branch Breach Limits** muestra en vivo qué cajas o bóvedas **exceden su límite de
  moneda**. El exceso no se descubre al cierre: se exhibe mientras ocurre.

---

## 6. Límites y autorización

- Existen **límites por usuario y por moneda** (`Branch User Limits`, `User limits`): mínimo, máximo
  y tope por transacción. La pantalla `Till Position` muestra `Current balance`, `Minimum Balance`,
  `Maximum Balance` lado a lado.
- Si el monto supera el límite del usuario, la transacción **no se bloquea: escala**. Flujo
  documentado: `Initiation → Pending Approval → Approved (Sent Back) → Completed`. Popup: *«Amount
  exceeds limit for this transaction»*. El modo de asignación es Manual o Auto (un supervisor
  específico, o el autorizador por defecto).
- **El rechazo exige comentario del aprobador.** No se puede rechazar en silencio.
- En FLEXCUBE el equivalente es **Dual-control**, con autorización **Local** (el supervisor teclea
  `User Id`, `Password`, `Remarks` ahí mismo) o **Remote** (se asigna a un usuario o rol). Al
  rechazar, la transacción vuelve al maker.

---

## 7. El cierre: conteo físico contra sistema, y el descuadre es un asiento

Al cerrar, el cajero declara su **conteo físico por denominación** y el sistema enfrenta:

| Campo | Significado |
|---|---|
| `Total Cash` | Efectivo físico contado |
| `Cash Available` | Lo que el sistema calculó a partir de las transacciones |
| `Shortage/Overage Amount` | La diferencia |
| `System Units` vs `Total Units` | Lo mismo, **por denominación** |

El sistema **no deja cerrar** mientras:

1. Haya transacciones pendientes — *«the system prompts to either complete or reject the
   transaction»*. Nada queda a medias.
2. Exista una diferencia sin registrar — *«You need to book the overage or shortage accordingly, and
   then each Teller can close the teller batch for that day.»*
3. El efectivo no respete el saldo mínimo por moneda.

⭐⭐ Y aquí lo central: **el descuadre no se corrige editando el saldo. Se asienta.** Pantalla
`Book Shortage`: *«the system lowers the cash balance to bring it in sync with the physical cash
balance of the Teller by sending the difference to a cash shortage GL.»* El faltante **se va a una
cuenta de faltantes** (en banca estadounidense, la clásica *Cash Over & Short*, que la NCUA describe
como cuenta de gasto). Hay cuatro variantes: `Book Shortage`, `Book Overage`, `Book Vault Shortage`,
`Book Vault Overage`.

El efecto práctico: **el faltante tiene saldo propio y acumulable por persona y por fecha**. No se
diluye, no se «ajusta», no desaparece. Un cajero que descuadra sistemáticamente es visible como
**saldo**, no como anécdota.

El regulador refuerza: la NCUA espera **«a written reconciliation between the individual teller cash
balancing sheets and the GL balance»** *diaria*, y un **log maestro** de saldos de cierre en manos
del jefe de cajeros. La FDIC examina si **«teller differences are cleared daily or appropriately
documented»** — cuadradas o documentadas, nunca pendientes sin explicación.

---

## 8. Reversas: no se borra, se contra-asienta

- Solo se reversa desde el **Journal Log**, manualmente, una transacción **ya autorizada y
  completada**. Estado final: `Reversed`. Los asientos se revierten y el saldo de caja se actualiza;
  **el original queda**. Un core de cooperativas lo dice sin rodeos: *«a reversal doesn't actually do
  anything to the original transaction. That's why you'll still see the original transaction in
  account history.»*
- **La reversa puede exigir aprobador:** `Completed → Pending Approval → Approved (Sent Back) →
  Completed → Reversed`. Popup: *«Authorization required for Reversal»*.
- **Validaciones para efectivo:** la caja debe ser **la misma de la transacción original**, las
  denominaciones deben capturarse, y debe haber **batch abierto**. No se reversa efectivo desde otra
  caja ni con el día cerrado.
- **Límite temporal:** se puede reversar del día actual y del anterior, dentro de los *purge days*
  configurados, y solo si el flag *reversal allowed* está activo **para ese function code**. Las
  versiones nuevas calculan una **`Max Reversal Date` por transacción**.
- **La fecha de la reversa es la fecha en que se inicia**, no la del original. El efectivo se afecta
  hoy, aunque el error sea de ayer.
- Si el aprobador rechaza la reversa, la transacción queda **marcada como rechazada** y el cajero
  debe descartarla explícitamente.

---

## 9. La bitácora es un producto, no un log

`Electronic Journal` y `Servicing Journal`: un cajero **ve solo lo suyo**; un supervisor ve lo suyo y
lo de los demás. Rastrean la transacción en **Initiation, Approval, Completion y Reversal**, con
`Teller Sequence Number`, `Transaction Reference Number`, `Teller ID` y `Teller Remarks`. Oracle lo
justifica como *«supporting compliance monitoring and internal/external audit needs»*.

Cada transacción genera un **Teller Sequence Number único**, presente en completion, autorización,
reenvío, reversa y rechazo. **El identificador sobrevive a todo el ciclo de vida.**

Operaciones de la pantalla: `View Status`, `Reverse Completed Transactions`, `Re-submit Incomplete
Transactions`, `Reject Incomplete Transactions`, `View Approval History`, `Approve or Reject
Transactions`, `Discard of Reversal Transactions`. Los registros fallidos se guardan en una tabla
propia (`SRV_TB_BC_EJ_LOG`).

---

## 10. Los controles que el regulador verifica

Checklist de examinadores (FDIC §22.1, NCUA *Cash Operations*).

> ⚠️ **Procedencia floja, dicho de frente:** esto proviene de **extractos de búsqueda con cita
> textual**, no de la fuente primaria. FFIEC devolvió **HTTP 403**, el PDF de FDIC venía comprimido
> (FlateDecode, ilegible) y el sitio de NCUA **rechazó la conexión**. No se verificó contra el
> documento completo.

- **Cajón separado por cajero**, con **límite en dinero por cajón**, y **conteos sorpresa**.
- **Doble control / custodia conjunta** para bóveda, buzón nocturno y ATM.
- **Apertura y cierre de bóveda bajo control dual.** Los embarques de efectivo se preparan, envían,
  reciben y cuentan **bajo control dual**.
- **Llaves duplicadas y combinaciones bajo control dual.** La llave maestra de la máquina del cajero
  la controla **alguien fuera de la función de cajero**.
- **Conteo sorpresa de la bóveda**, incluida la **verificación de los paquetes fajillados** — no
  basta contar fajillas, se abren.
- El efectivo del cajero se compara **diariamente contra un control independiente** del área de
  *proof* o contabilidad.
- **Separación y rotación de funciones**, y revisiones regulares **y no programadas**.

El marco general del OCC resume lo que persiguen esos controles: **limitar autoridades, resguardar el
acceso a registros y activos, separar y rotar funciones, y asegurar revisiones regulares y no
programadas, incluidas pruebas.**

---

## 11. La capa de reporte obligatorio

- **Umbral:** transacciones en efectivo **sobre USD 10,000** generan un CTR (31 CFR 1010.311).
- **Plazo:** **15 días**; presentación obligatoria por el BSA E-Filing System; conservación 5 años.
- **Agregación:** el banco debe **agregar la actividad en efectivo a lo largo de toda la
  institución**, incluidas todas sus sucursales domésticas. No se evalúa transacción por transacción:
  se evalúa **por persona, a lo largo del día y de la red**.
- **Estructuración:** fraccionar para evadir el reporte está prohibido (31 CFR 1010.314). FinCEN ha
  dictaminado que **puede haber estructuración aunque ningún CTR fuera exigible**, incluso con
  depósitos en **días distintos**. Se espera que los empleados **estén alertas a esos esquemas**.
- Práctica supervisada: un **reporte diario de efectivo grande** que revisa personal supervisor para
  confirmar que se prepararon los reportes debidos.

---

## 12. Automatización física (TCR)

Los recicladores de efectivo de ventanilla cierran el lazo: el cajero no cuenta, **la máquina
custodia**. Los sistemas recogen **datos a nivel denominación por cassette**, los alimentan a
software de pronóstico, y **generan automáticamente la solicitud de transporte** cuando el saldo
cruza un umbral. El pronóstico integra ATMs, cajones, recicladores y bóvedas como un solo inventario,
coordinado con la empresa de traslado de valores.

*(Material de proveedores. Las cifras de ahorro que publican — «up to 30% cost reduction» — son
afirmaciones comerciales sin contraste independiente: no tomarlas por medidas.)*

---

## 13. ⭐ La ingeniería: código y estructura

> **Advertencia de procedencia.** Las fuentes documentan **pantallas, campos, asientos y reglas de
> negocio** — son manuales de usuario, no de arquitectura. El esquema físico de Oracle o Fineract
> **no se leyó** (salvo detalles sueltos que la doc filtra, como la tabla de errores
> `SRV_TB_BC_EJ_LOG`). Lo que sigue es **la estructura que esas reglas obligan**: derivación de
> ingeniería, no copia de un producto. Se marca ⟦obs⟧ lo observado en la fuente y ⟦der⟧ lo derivado.

### 13.1 La decisión de fondo: el saldo es derivado, no almacenado

La tentación es una columna `saldo` en la caja y un `UPDATE` por movimiento. **Eso destruye el
sistema**, porque un `UPDATE` pisa y no deja rastro, y porque el saldo deja de ser demostrable.

El modelo bancario es el opuesto: **un libro de asientos append-only, y el saldo es un agregado**.
⟦obs⟧ Se ve en que cada operación de la doc se describe por su **asiento** (`Dr … Cr …`), nunca por
el saldo que deja, y en que `Cash Available` es *«calculated by the system… depends on the cash
transactions till the last posting date»* — **calculado**, no guardado.

De ahí salen las dos tablas que mandan:

```sql
-- ⟦der⟧ Cabecera: el HECHO económico
CREATE TABLE teller_entry (
  entry_id        bigserial PRIMARY KEY,
  tenant_id       uuid        NOT NULL,
  branch_id       int         NOT NULL,
  posting_date    date        NOT NULL,          -- fecha CONTABLE, no la del reloj
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  function_code   text        NOT NULL,          -- ⟦obs⟧ 'CHDP','CHWL','BUY_VAULT'...
  teller_seq      text        NOT NULL,          -- ⟦obs⟧ Teller Sequence Number
  batch_id        bigint      NOT NULL REFERENCES teller_batch(batch_id),
  status          text        NOT NULL,
  reverses_entry  bigint      REFERENCES teller_entry(entry_id),   -- la reversa APUNTA
  created_by      uuid        NOT NULL,
  UNIQUE (tenant_id, teller_seq)
);

-- ⟦der⟧ Renglones: SIEMPRE al menos dos, y suman cero
CREATE TABLE teller_entry_line (
  line_id     bigserial PRIMARY KEY,
  entry_id    bigint  NOT NULL REFERENCES teller_entry(entry_id),
  gl_account  text    NOT NULL,
  custody_id  bigint  REFERENCES custody(custody_id),  -- NULL si la GL no es una custodia
  currency    char(3) NOT NULL,
  amount      numeric(18,2) NOT NULL,   -- + cargo (Dr), − abono (Cr). NUNCA cero
  CHECK (amount <> 0)
);
```

**El invariante que lo sostiene todo:**

```sql
-- ⟦der⟧ Debe = Haber, por asiento y por moneda. DEFERRABLE: se valida al COMMIT,
-- porque los renglones se insertan de uno en uno.
CREATE CONSTRAINT TRIGGER teller_entry_cuadra
  AFTER INSERT OR UPDATE OR DELETE ON teller_entry_line
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_entry_balanced();
```

⭐ **Sin ese trigger, «partida doble» es una palabra en un ADR.** Es exactamente el hallazgo de la
auditoría del 2026-12-04 sobre Caja General: el ADR-112 la declara de partida doble y lo medido fue
*«1,812 montos positivos, 0 negativos, 0 en cero»*, sin columna de contrapartida. **La partida doble
no es un estilo de registro: es un constraint que se puede romper a propósito y verificar en rojo.**

### 13.2 La custodia como entidad de primera clase

⟦obs⟧ `Teller ID`, `Vault ID`, `Currency Chest` no son roles de usuario: son **recipientes de
efectivo con saldo propio**. Cada uno tiene su GL. La estructura mínima:

```sql
-- ⟦der⟧
CREATE TABLE custody (
  custody_id  bigserial PRIMARY KEY,
  branch_id   int  NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('till','vault','chest','atm')),
  gl_account  text NOT NULL,            -- la GL que representa su efectivo
  code        text NOT NULL,            -- 'TILL-03', 'VAULT-PH'
  UNIQUE (branch_id, code)
);
```

Y la asignación persona↔caja **con vigencia**, porque ⟦obs⟧ Fineract pide *«the dates within which
the cashier is assigned to the teller»* y Oracle exige que *«a till… cannot be used by any other user
during the day»*:

```sql
-- ⟦der⟧ Dos personas NO pueden tener la misma caja al mismo tiempo.
-- Esto no se valida en el service: lo impone la base.
CREATE TABLE custody_assignment (
  assignment_id bigserial PRIMARY KEY,
  custody_id    bigint NOT NULL REFERENCES custody(custody_id),
  user_id       uuid   NOT NULL,
  valid         tstzrange NOT NULL,
  EXCLUDE USING gist (custody_id WITH =, valid WITH &&)
);
```

⭐ Ese `EXCLUDE … WITH &&` es la traducción literal de la regla bancaria. Un `if` en el service se
pierde la carrera entre dos peticiones simultáneas; el índice GiST no.

### 13.3 El lote como período contable sellado

⟦obs⟧ *«The teller batch can be opened and closed only once for the posting date.»* Eso es una
restricción de unicidad **y** un sello:

```sql
-- ⟦der⟧
CREATE TABLE teller_batch (
  batch_id     bigserial PRIMARY KEY,
  custody_id   bigint NOT NULL REFERENCES custody(custody_id),
  posting_date date   NOT NULL,
  status       text   NOT NULL CHECK (status IN ('open','closed')),
  opened_by    uuid   NOT NULL,
  closed_by    uuid,
  UNIQUE (custody_id, posting_date)      -- ⟦obs⟧ "only once for the posting date"
);
```

Y el sello, que es lo que la mayoría de los sistemas olvida:

```sql
-- ⟦der⟧ Un asiento NO puede nacer, cambiar ni morir dentro de un lote cerrado.
CREATE TRIGGER lote_cerrado_no_admite_nada
  BEFORE INSERT OR UPDATE OR DELETE ON teller_entry
  FOR EACH ROW EXECUTE FUNCTION assert_batch_open();
```

Esto convierte «cerrar el día» en **un hecho con consecuencias físicas**, no en un cambio de estatus
decorativo. Y hace que la pregunta *«¿tocaron el dinero después de cerrar?»* — la pregunta 3 de la
auditoría del 2026-12-04 — tenga **respuesta estructural en vez de estadística**.

### 13.4 Concurrencia: el punto donde esto se rompe de verdad

Si el saldo es un agregado, entonces **«¿tiene fondos la bóveda?»** es una lectura, y actuar sobre
ella es un **TOCTOU** clásico: dos cajeros preguntan a la vez, los dos reciben «sí», los dos cobran,
y la bóveda queda en negativo. ⟦obs⟧ La regla que hay que hacer cumplir es
*«If the cash position of the Vault Teller is less than the total cash requested…»*.

⟦der⟧ Tres formas de resolverlo, en orden de preferencia:

| Técnica | Cuándo | Costo |
|---|---|---|
| **Fila de posición + `SELECT … FOR UPDATE`** | Default. Una fila `(custody_id, currency)` que se bloquea antes de validar y se actualiza en la misma transacción | Serializa **por caja**. La contención real es baja: una caja es una persona |
| **`pg_advisory_xact_lock(custody_id)`** | Cuando no hay fila de posición que bloquear, o el lock abarca varios pasos | Mismo efecto, se suelta solo al terminar la transacción |
| **`SERIALIZABLE` + reintento** | Si no se quiere lock explícito | Hay que escribir el reintento; bajo carga, `40001` constante |

⚠️ **La trampa específica de la ventanilla: toda transferencia toca DOS custodias.** `Buy Cash from
Vault` bloquea la caja y la bóveda. Si un hilo las toma en orden (caja, bóveda) y otro al revés,
**deadlock**. La regla es simple y no negociable: **ordenar siempre los locks por `custody_id`
ascendente**, en todos los caminos, sin excepción.

```js
// ⟦der⟧ el orden NO es estético: es lo que evita el deadlock
const ids = [origenId, destinoId].sort((a, b) => a - b);
for (const id of ids) await trx.raw('SELECT pg_advisory_xact_lock(?)', [id]);
```

**Sobre el folio:** ⟦obs⟧ el `Teller Sequence Number` es único y acompaña toda la vida de la
transacción. ⚠️ `nextval()` **no sirve** si la serie no puede tener huecos: no es transaccional, y un
rollback se come el número para siempre. El patrón correcto es el que Caja General ya usa —
`INSERT … ON CONFLICT DO UPDATE … RETURNING` sobre una tabla de contadores, dentro de la misma
transacción. Que no haya huecos es, además, **lo que el regulador audita**: una serie íntegra es la
prueba de que nada se borró.

### 13.5 La máquina de estados, como tabla y no como `if`

⟦obs⟧ Los estados documentados: `Initiation → Pending Approval → Approved (Sent Back) → Completed`,
más `Reversed`, `Rejected` y `Discarded`. La reversa tiene su propio recorrido:
`Completed → Pending Approval → Approved (Sent Back) → Completed → Reversed`.

⟦der⟧ Esparcir eso en condicionales a lo largo de varios services es cómo se llega a un estado
imposible. Se codifica **una vez**, como dato:

```js
// ⟦der⟧ una sola fuente de verdad para las transiciones
const TRANSICIONES = {
  initiated:        ['pending_approval', 'completed', 'rejected'],
  pending_approval: ['approved', 'rejected'],
  approved:         ['completed'],
  completed:        ['reversal_pending', 'reversed'],
  reversal_pending: ['reversed', 'rejected'],
  reversed:         [],          // terminal
  rejected:         ['discarded'],
  discarded:        [],          // terminal
};
```

Dos cosas que la doc deja ver y que conviene copiar:

- ⟦obs⟧ **`Rejected` no es terminal: `Discarded` sí.** Una reversa rechazada deja la transacción
  marcada y **obliga al cajero a descartarla explícitamente**. Es decir: **el sistema no limpia solo
  lo que una persona debe reconocer.**
- ⟦obs⟧ **El rechazo exige comentario.** `remarks NOT NULL` cuando el estado destino es rechazo —
  un `CHECK` condicional, no una validación de formulario.

### 13.6 Lo que es catálogo y no código: el `function code`

⭐⭐ **La lección de arquitectura más fuerte de todo lo investigado.** ⟦obs⟧ En Oracle, el *function
code* (`CHDP`, `CHWL`, `1401`, `1001`…) no es un `enum` en el código: es **una fila de configuración**
que decide:

- qué asiento genera la operación — *«based on the settlement definition maintained for the function
  code»*;
- si **admite reversa** (flag *reversal allowed* **por function code**);
- **cuántos días** admite reversa (*purge days* → `Max Reversal Date`);
- si **genera aviso** (`Function Code Definition Maintenance`);
- si **exige autorización** y con qué modo de asignación;
- si puede invocarse desde un **sistema externo**.

⟦der⟧ Traducido: **el motor de ventanilla es genérico y el catálogo de operaciones es dato.** Agregar
«pago a proveedor en efectivo» no debería ser un service nuevo con su propio asiento cableado, sino
**una fila** con su plantilla de asiento y sus banderas. Es exactamente lo que el ADR-056 de este
repo llama *primitivo que vive en `libs/`*: aquí el primitivo es el **asentador**, y cada operación
de negocio es una **configuración** suya.

Esquema mínimo del catálogo:

```sql
-- ⟦der⟧
CREATE TABLE function_code (
  code              text PRIMARY KEY,
  label             text    NOT NULL,
  reversal_allowed  boolean NOT NULL DEFAULT false,
  reversal_days     int     NOT NULL DEFAULT 0,
  needs_approval    boolean NOT NULL DEFAULT false,
  approval_mode     text    CHECK (approval_mode IN ('manual','auto')),
  requires_denoms   boolean NOT NULL DEFAULT true,
  advice_template   text
);
-- y la plantilla del asiento, en renglones:
CREATE TABLE function_code_posting (
  code      text    NOT NULL REFERENCES function_code(code),
  seq       int     NOT NULL,
  side      text    NOT NULL CHECK (side IN ('Dr','Cr')),
  gl_role   text    NOT NULL,   -- 'CASH','CUSTOMER','INCOME','TAX','BRIDGE'
  amount_of text    NOT NULL,   -- 'net','charges','tax','gross'
  PRIMARY KEY (code, seq)
);
```

### 13.7 Las denominaciones: tabla hija con invariante de suma

⟦obs⟧ Las denominaciones no son un adorno del recibo: el sistema valida *«the denominations with the
cash amount»*, las exige para reversar efectivo, las compara contra el sistema al cierre
(`System Units` vs `Total Units`) y las usa para repartir un retiro (`Populate`, *«bigger
denominations first»*).

```sql
-- ⟦der⟧
CREATE TABLE entry_denomination (
  entry_id   bigint NOT NULL REFERENCES teller_entry(entry_id),
  currency   char(3) NOT NULL,
  denom_value numeric(18,2) NOT NULL,
  denom_type text   NOT NULL CHECK (denom_type IN ('note','coin')),  -- ⟦obs⟧ "Note or Coin"
  units      int    NOT NULL,
  PRIMARY KEY (entry_id, currency, denom_value, denom_type)
);
-- invariante: SUM(denom_value * units) == el monto en efectivo del asiento
```

⚠️ **La consecuencia escondida:** si se guardan denominaciones, entonces la posición de la caja es un
**vector por denominación**, no un escalar. «Tengo $5,000» y «puedo pagar $5,000» son preguntas
distintas: el `Populate` falla con *«Denomination not available»* aun con saldo suficiente. Un sistema
que solo guarda el total **no puede contestar la segunda pregunta**, y por eso no puede surtir.

### 13.8 El cierre como materialización, no como bandera

⟦der⟧ Calcular el saldo agregando el libro entero cada vez es correcto y, con volumen, lento. El
patrón del producto resuelve ambas cosas de un golpe:

1. `Cash Available` se calcula **sobre el lote del día** (⟦obs⟧ *«till the last posting date»*).
2. Al cerrar, el conteo físico queda **materializado** como saldo de cierre de esa fecha.
3. El día siguiente **arranca de ahí**.

O sea: **el cierre es el snapshot**, y el libro solo se recorre dentro de la ventana abierta. No hace
falta una materialización aparte — ni, por lo tanto, un *job* que la refresque.

Y el descuadre, al ser ⟦obs⟧ *«sent to a cash shortage GL»*, es **un asiento más**. Eso significa que
**el libro siempre cuadra con el efectivo físico declarado**, porque la diferencia tiene su propia
cuenta. No hay «saldo teórico» divergiendo en silencio.

### 13.9 El resumen de ingeniería, en ocho renglones

| Decisión | Alternativa tentadora | Por qué pierde |
|---|---|---|
| Libro append-only con asientos | Columna `saldo` con `UPDATE` | Pisa el rastro y el saldo deja de ser demostrable |
| Renglones Dr/Cr que suman cero (constraint DEFERRABLE) | Campo de texto `tipo` + monto positivo | Sin contrapartida **no existe el descuadre**, que es lo que delata el error solo |
| Custodia como tabla con GL propia | Un saldo global por sucursal | Sin dueño no hay a quién atribuir el faltante |
| Asignación con `EXCLUDE USING gist` | Validar en el service | El `if` pierde la carrera; el índice no |
| Lote con `UNIQUE(custody, fecha)` + trigger de sello | Bandera `cerrado` que la app respeta | Una bandera que solo la app mira, la app la salta |
| Locks ordenados por id | Bloquear en el orden del flujo | Deadlock entre `buy` y `sell` simultáneos |
| `function_code` como catálogo con plantilla de asiento | `switch` por tipo de operación | Cada operación nueva toca el motor |
| Reversa = asiento nuevo que apunta al original | `UPDATE … SET anulado = true` | Destruye la historia que el auditor viene a ver |

---

## 14. Los siete patrones que se repiten en todos los sistemas revisados

1. **Custodia nominativa.** Todo peso está cargado a una GL con un responsable. No existe efectivo
   «de la sucursal».
2. **El traspaso es un asiento de doble entrada**, no un movimiento. Y se llama **comprar/vender**
   porque tiene dos partes con interés contrapuesto.
3. **El día se abre y se cierra una sola vez**, en lotes anidados, y nada opera fuera de un lote
   abierto.
4. **El dinero prometido y el dinero entregado son estados distintos**, separados por una GL puente
   que hace visible el pendiente **sin que nadie lo reporte**.
5. **El descuadre es un asiento contra una cuenta de faltantes**, nunca una corrección del saldo. Por
   eso se acumula y se puede atribuir.
6. **Nada se borra.** Se contra-asienta: con aprobador, con ventana de días, desde la misma caja, y
   conservando el identificador original.
7. **La separación de funciones es física**, no un permiso: cajón propio, llave maestra en otras
   manos, bóveda a dos personas, conteo sorpresa por alguien ajeno.

---

## 15. Lo que NO se pudo verificar

Se declara, no se estima (regla 11 del repo).

- **El texto íntegro del FFIEC BSA/AML**: HTTP 403. El §10 y los umbrales del §11 salen de extractos
  citados por el buscador, **no de la fuente completa**.
- **El PDF §22.1 de la FDIC**: descargado, pero con el texto comprimido (FlateDecode) e ilegible por
  la herramienta. El §4.2 *Internal Routine and Controls* **no se abrió**; solo se vio su índice.
- **El manual de NCUA**: `ECONNREFUSED`. Mismo caso.
- **Límites estándar de cajón: no existen.** Tanto FDIC como NCUA los dejan explícitamente a la
  **política escrita de cada institución**. Cualquier cifra que se cite como «lo normal» sería
  inventada.
- **Pantallas no leídas:** `Sell Cash to Till`, `Sell Cash to Currency Chest`, `Denomination
  Exchange`, `Vault Denomination Exchange`, `Inter Branch Transactions`, `Book Overage`,
  `Book Vault Shortage/Overage`, `Open Teller Batch`, `Close Vault Batch`, `Close Branch Batch`.
- **Normativa mexicana: sin resolver.** La búsqueda devolvió LFPIORPI para *actividades vulnerables*
  (umbrales en UMA, aviso al día 17 del mes siguiente), **no** las disposiciones de CNBV/Banxico para
  bancos. Los umbrales de §11 son **de EE. UU.** y no aplican en México sin verificación aparte.
- **El esquema físico de los productos no se leyó.** Todo el §13 marcado ⟦der⟧ es **derivación de
  ingeniería a partir de las reglas documentadas**, no el modelo de datos de Oracle ni de Fineract.
- **Ningún banco real se midió.** Nivel de evidencia D en todo el documento.

---

## 16. Fuentes

**Core banking — Oracle Banking Branch (Teller User Guide)**
- [Till-Vault Operations](https://docs.oracle.com/en/industries/financial-services/banking-branch-cloud-service/14.8.1.0.0/telug/till-vault-operations-cloud.html)
- [Buy Cash from Vault](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.3.0.0/teusg/buy-cash-vault.html) · [Sell Cash to Vault](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.3.0.0/teusg/sell-cash-vault.html) · [Buy Cash from Till](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.0.0.0/teusg/buy-cash-till.html) · [Buy Cash from Currency Chest](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.0.0.0/teusg/buy-cash-currency-chest.html)
- [Branch Operations](https://docs.oracle.com/en/industries/financial-services/banking-branch-cloud-service/14.8.1.0.0/telug/branch-operations-cloud.html) · [Close Teller Batch](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.5.0.0/teusg/close-teller-batch.html) · [Book Shortage](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.1.0.0/teusg/book-shortage.html)
- [Electronic and Servicing Journals](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.3.0.0/teusg/electronic-and-servicing-journals.html) · [Journal Log](https://docs.oracle.com/en/industries/financial-services/banking-branch-cloud-service/14.8.1.0.0/relno/journal-log.html) · [Salient Features](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.8.1.0.0/teusg/salient-features.html) · [Enhancements in Teller](https://docs.oracle.com/en/industries/financial-services/banking-branch/14.7.5.0.0/relno/enhancements-in-teller.html)

**Core banking — Oracle FLEXCUBE**
- [Beginning and End-of-Day Operations (DE04)](https://docs.oracle.com/cd/E64763_01/html/DE/DE04_B_EOD.htm) · [Cash Transactions (SAV07)](https://docs.oracle.com/cd/E94300_01/html/Savings/SAV07_Cash_Transactions.htm)

**Core banking — otros**
- [Mifos X / Apache Fineract — Teller/Cashier Management](https://docs.mifos.org/mifosx/user-manual/for-administrators-mifos-x-platform/administration/organization/teller-cashier-management)
- [CU*BASE — reversas de ventanilla](https://kb.cuanswers.com/cuanswers/ext/kbdetail.aspx?kbid=5063)

**Reguladores**
- [FDIC — Examination Policies Manual §22.1](https://www.fdic.gov/resources/supervision-and-examinations/examination-policies-manual/section22-1/px-o-a-l.pdf) · [FDIC §4.2 Internal Routine and Controls](https://www.fdic.gov/resources/supervision-and-examinations/examination-policies-manual/section4-2.pdf)
- [NCUA — Cash Operations Exam Procedures](https://publishedguides.ncua.gov/examiner/Content/ExaminersGuide/CashOperations/Exam%20Procedures.htm)
- [OCC — Comptroller's Handbook, Cash Accounts](https://occ.gov/publications-and-resources/publications/comptrollers-handbook/files/cash-accounts/index-cash-accounts.html)
- [FFIEC BSA/AML — Currency Transaction Reporting](https://bsaaml.ffiec.gov/manual/AssessingComplianceWithBSARegulatoryRequirements/05) · [FinCEN — CTR FAQ](https://www.fincen.gov/resources/frequently-asked-questions-regarding-fincen-currency-transaction-report-ctr/) · [FinCEN — estructuración](https://www.fincen.gov/resources/statutes-regulations/administrative-rulings/suspicious-activity-reporting-structuring) · [eCFR 31 CFR 1010.311](https://www.ecfr.gov/current/title-31/subtitle-B/chapter-X/part-1010/subpart-C/section-1010.311)

**Automatización de efectivo (material de proveedores)**
- [Diebold Nixdorf — TCR Cash Optimization](https://www.dieboldnixdorf.com/-/media/diebold/files/banking/dn_solutioncard_bas-tcr-cash-optimization_2025.pdf) · [Loomis — Cash Forecasting](https://loomis.us/services/cash-forecasting) · [Glory — Teller Automation](https://www.glory-global.com/media/gloryglobal/downloads/en_gb/brochures_en_gb/glory-teller-automation-brochure-en-v2-1.pdf)

---

*Investigado y escrito el 2026-12-06. Nivel de evidencia D (fuente externa): ningún banco ni sistema
propio se midió para este documento.*
