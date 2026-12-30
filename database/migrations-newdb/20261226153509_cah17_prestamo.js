'use strict';
/**
 * `[CAH.1.4]` C0 — **El préstamo de la caja de ahorro pasa a ser un documento.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.md` (préstamo) y el cálculo ya en
 * `main`: `libs/hr/src/lib/caja-de-ahorro/prestamo.ts` (`[CAH.1.4]` C1, commit 649c0b2d6).
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * Hoy el préstamo vive en una hoja de Excel sin validaciones ni candados. Lo que se otorga, a
 * quién, con qué tasa y quién lo autorizó no queda en ningún lado que se pueda auditar. Edgar
 * (2026-12-24): *«para dar dinero se tiene que llevar un control igual o más estricto que en
 * Caja General»*. Esta migración pone ese control **en la base**, no en la memoria de quien opera.
 *
 * ── Las decisiones que la forman (Edgar, 2026-12-24 y 2026-12-26) ───────────────────────────
 *  · Tres personas distintas antes de que salga el dinero: quien pide, quien autoriza y quien
 *    entrega. La autorización va ANTES de entregar y vence.
 *  · Se entrega por **transferencia a la cuenta de nómina**, desde la **cuenta de la empresa**;
 *    en efectivo sólo con motivo escrito, contado por billete y moneda, y firmado por quien recibe y
 *    por un testigo de Servicios al Personal.
 *  · ⭐ **El efectivo sale de la caja de la caja de ahorro, NO de Caja General** (Edgar, 2026-12-28:
 *    «deben ser cajas diferentes»). La guarda Tesorería; se surte cobrando un cheque de la cuenta de la
 *    empresa sólo por préstamos autorizados, y cierra el día en cero, arqueada con testigo. Vive en el
 *    libro de efectivo (`cashbook`, cuenta `CAJA_AHORRO_MXN`, por pieza): la salida es un asiento de
 *    ese libro y el préstamo lo nombra por su id.
 *  · ⭐ **Tesorería marca la transferencia al hacerla** (Edgar, 2026-12-27, opción A): dice de qué
 *    cuenta de la empresa salió y con qué referencia del banco. El movimiento del estado de cuenta se
 *    liga DESPUÉS, cuando llega la descarga (va de 2 a 15 días atrás según la cuenta), y queda como
 *    testigo. Esperar a la descarga para dar por entregado dejaba vencer la autorización con el dinero
 *    ya fuera, y el fondo lo volvía a dar por disponible.
 *  · Tasas y plazos **arrancan con los del Excel pero son variables** (dato con vigencia).
 *  · El **tope por persona lo fija Dirección**, variable con vigencia.
 *  · **Todo préstamo lleva aval**: empleado activo, por su número de empleado, distinto del
 *    deudor, que firma al otorgarse. Si el deudor se va debiendo y su finiquito no alcanza, la
 *    diferencia se le descuenta al aval.
 *
 * ── Lo medido antes, en prod, sólo lectura (system_identifier 7688376744939610156, 2026-12-26) ──
 *  · `hr.savings_loan_terms` tiene **0** filas: agregarle la condición del solicitante no toca a nadie.
 *  · La firma en Caja General es `finance.cash_ledger.firma_png` = `data:image/png;base64,…`
 *    (13–29 KB): la del aval se guarda igual, para no abrir otra convención.
 *  · El banco de la empresa vive en `finance.bank_movements` (id uuid); el efectivo, en el libro de
 *    efectivo (`cashbook.entries`, id uuid), que guarda el conteo por pieza de cada asiento. El
 *    préstamo los nombra por id, sin llave foránea: son de otro módulo y se leen por lo que ese
 *    módulo publica (ley 7).
 *  · `cashbook.counts` (el arqueo con testigo) tiene 0 filas en prod el 2026-12-28: la caja de la
 *    caja de ahorro es la primera que lo usa.
 *
 * ── Lo que crea ─────────────────────────────────────────────────────────────────────────────
 *  1. `hr.savings_loan_terms.applicant_kind` (`socio` | `no_socio`): la tasa depende de quién pide.
 *     El candado de solape pasa a ser por (plazo, condición). Prestar a quien no es socio es
 *     posible sólo si Dirección da de alta su tasa: sin fila, no hay préstamo.
 *  2. `hr.savings_loan_limits`: el tope por persona, con vigencia y dueño. Nace vacía: sin tope
 *     vigente **no se presta** (el disparador lo exige).
 *  2b. `hr.savings_cycles`: el último sábado con descuento de cada ciclo (V16, lo fija Finanzas al
 *     abrir el ciclo; el formato de 2026 llega a la SEMANA 50). Un préstamo no termina después.
 *     Se corrige mientras ningún préstamo lo use; después queda fijo. Nace vacía: sin cierre no se presta.
 *  3. `hr.savings_loans`: el préstamo, una máquina de estados:
 *         por_autorizar → autorizado → entregado → saldado
 *              ↓              ↓    ↘ vencido (la autorización caducó sin entregar)
 *          cancelado      cancelado
 *     Lo asentado no se edita: importe, tasa, plazo, deudor, aval y quién pidió quedan fijos.
 *  4. `hr.savings_loan_events`: cada cambio de estado, con quién y cuándo. La escribe un
 *     disparador, así que ningún camino que escriba puede saltársela (ley 3).
 *
 * ── Los candados, todos probados en rojo acá mismo ─────────────────────────────────────────
 *  En la tabla (CHECK): el aval no es el deudor y firmó · el total es importe + interés + cargo y
 *  el interés sale de la tasa con el mismo redondeo que `prestamo.ts` · el último abono es el
 *  primero + (plazo − 1) semanas y no pasa del cierre · tres personas distintas · entregado exige
 *  autorización vigente y su constancia (banco; o efectivo con motivo, asiento del libro, firma de
 *  quien recibe y testigo distinto de quien entrega, que también firma) ·
 *  cancelado exige motivo.
 *  En el disparador: nace `por_autorizar` · la tasa es la vigente del plazo y la condición el día
 *  que se pide · el importe no pasa del tope vigente · el cierre es el del ciclo y el primer abono
 *  cae en sábado · sólo las transiciones del dibujo · lo asentado no cambia · no se borra.
 *  Además se corre el camino feliz **con el rol de la app** (`app_runtime`), con RLS de verdad.
 *
 * ⚠️ Deuda con nombre, declarada y NO frenada por la base (la cubre el acto, C1/C2):
 *  · No prestar más de lo que hay en el fondo (R7) ni si la semana anterior no está registrada (R9).
 *  · Que quien recibe no sea ninguna de las tres personas: el deudor es un número de empleado y
 *    quien opera es un usuario; la liga entre los dos la resuelve el acto.
 *  · Que el aval esté ACTIVO en nómina: la lista vive en `contpaqi_ods`, fuera de este esquema.
 *  · Que el asiento del efectivo sea del MISMO préstamo y por su importe: lo hace el acto en la misma
 *    transacción (el `event_ref` del libro es `cah:prestamo:<folio>`, uno por préstamo).
 *  · Que el testigo tenga la llave de testigo: los permisos viven en `identity`, no aquí.
 *  · Cuántos préstamos a la vez por persona (V7) y si se descuenta interés al saldar antes (V9):
 *    Dirección no lo ha decidido; cuando decida, es una regla con vigencia, no un cambio de aquí.
 *  · Los abonos no se guardan aquí: el recibo de nómina es la prueba (R14) y el estado se deriva
 *    (`estadoDelPrestamo`). El saldo anticipado y el descuento al aval son actos de su propia rebanada.
 *
 * Nacen vacías. Idempotente. No escribe en Kepler ni en ContPAQi. No reparte ninguna llave:
 * desde el 2026-12-24 sólo superadmin escribe en caja de ahorro, hasta que el módulo esté completo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[cah17_prestamo]';
const T_TERMS = 'savings_loan_terms';
const T_LIM = 'savings_loan_limits';
const T_CYC = 'savings_cycles';
const T_LOAN = 'savings_loans';
const T_EV = 'savings_loan_events';
const CONDICIONES = ['socio', 'no_socio'];
const ESTADOS = ['por_autorizar', 'autorizado', 'entregado', 'saldado', 'cancelado', 'vencido'];
const MEDIOS = ['transferencia', 'efectivo'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');
const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** Las seis columnas de auditoría que lleva toda tabla de esta base (ley 8). */
const auditoria = (t, knex) => {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by');
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by');
  t.timestamp('deleted_at', { useTz: true });
  t.uuid('deleted_by');
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  const ck = async (tabla, nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_${nombre} CHECK (${def})`);
  };
  const noVacio = (col) => `${col} IS NOT NULL AND btrim(${col}) <> ''`;

  // ── 1. La tasa depende de quién pide ────────────────────────────────────────────────────
  {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${T_TERMS}`);
    if (c.n !== 0 && !(await knex.schema.withSchema('hr').hasColumn(T_TERMS, 'applicant_kind'))) {
      throw new Error(`${TAG} hr.${T_TERMS} tiene ${c.n} fila(s) sin condición: no se les asigna «socio» a ciegas`);
    }
  }
  if (!(await knex.schema.withSchema('hr').hasColumn(T_TERMS, 'applicant_kind'))) {
    await knex.raw(`ALTER TABLE hr.${T_TERMS} ADD COLUMN applicant_kind text NOT NULL DEFAULT 'socio'`);
  }
  await ck(T_TERMS, 'applicant_kind_ck', `applicant_kind IN (${lista(CONDICIONES)})`);
  await knex.raw(`COMMENT ON COLUMN hr.${T_TERMS}.applicant_kind IS
    'A quién aplica la tasa: socio | no_socio. Sin una fila vigente para no_socio, no se le presta a quien no es socio.'`);
  await knex.raw(`ALTER TABLE hr.${T_TERMS} DROP CONSTRAINT IF EXISTS ${T_TERMS}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${T_TERMS} ADD CONSTRAINT ${T_TERMS}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        applicant_kind WITH =,
        weeks WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);

  // ── 2. El tope por persona, con vigencia ────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(T_LIM))) {
    await knex.schema.withSchema('hr').createTable(T_LIM, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.bigInteger('max_amount_minor').notNullable();
      t.specificType('currency', 'char(3)').notNullable().defaultTo('MXN');
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('authority').notNullable();
      t.text('decision_ref');
      t.text('notes');
      auditoria(t, knex);
    });
  }
  await ck(T_LIM, 'monto_ck', 'max_amount_minor > 0');
  await ck(T_LIM, 'moneda_ck', "currency = 'MXN'");
  await ck(T_LIM, 'vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await knex.raw(`COMMENT ON COLUMN hr.${T_LIM}.max_amount_minor IS
    'Lo más que se le presta a una persona, en centavos de MXN, sin intereses ni cargos (es el importe que se entrega). Lo fija Dirección.'`);
  await knex.raw(`ALTER TABLE hr.${T_LIM} DROP CONSTRAINT IF EXISTS ${T_LIM}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${T_LIM} ADD CONSTRAINT ${T_LIM}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);

  // ── 2b. El cierre de cada ciclo ─────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(T_CYC))) {
    await knex.schema.withSchema('hr').createTable(T_CYC, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.integer('year').notNullable();
      t.date('last_deduction_on').notNullable();
      t.text('authority').notNullable();
      t.text('decision_ref');
      t.text('notes');
      auditoria(t, knex);
    });
  }
  await ck(T_CYC, 'cierre_ck', `extract(isodow FROM last_deduction_on) = 6
      AND extract(year FROM last_deduction_on) = year AND ${noVacio('authority')}`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${T_CYC}_anio ON hr.${T_CYC} (tenant_id, year) WHERE deleted_at IS NULL`);
  await knex.raw(`COMMENT ON COLUMN hr.${T_CYC}.last_deduction_on IS
    'El sábado de la última semana con descuento del ciclo. Ningún préstamo termina después: en diciembre el fondo se reparte entero. Lo fija Finanzas.'`);

  // ── 3. El préstamo ──────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(T_LOAN))) {
    await knex.schema.withSchema('hr').createTable(T_LOAN, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('folio').notNullable();
      t.uuid('client_uuid').notNullable();               // idempotencia: repetir no duplica
      // Quién lo pide
      t.text('employee_code').notNullable();
      t.text('employee_name').notNullable();             // como se llamaba al pedir
      t.text('applicant_kind').notNullable();            // socio | no_socio
      t.uuid('member_id').references('id').inTable('hr.savings_members');
      // El aval
      t.text('guarantor_employee_code').notNullable();
      t.text('guarantor_name').notNullable();
      t.text('guarantor_signature_png').notNullable();   // data:image/png;base64, como Caja General
      t.timestamp('guarantor_signed_at', { useTz: true }).notNullable();
      // Las condiciones, fijadas al pedir
      t.uuid('term_id').notNullable().references('id').inTable('hr.savings_loan_terms');
      t.uuid('limit_id').notNullable().references('id').inTable('hr.savings_loan_limits');
      t.uuid('cycle_id').notNullable().references('id').inTable('hr.savings_cycles');
      t.integer('weeks').notNullable();
      t.bigInteger('term_rate_ppm').notNullable();       // la tasa de TODO el plazo, en ppm
      t.bigInteger('principal_minor').notNullable();
      t.bigInteger('interest_minor').notNullable();
      t.bigInteger('fee_minor').notNullable().defaultTo(0);
      t.bigInteger('total_minor').notNullable();
      t.specificType('currency', 'char(3)').notNullable().defaultTo('MXN');
      t.date('first_payment_on').notNullable();
      t.date('last_payment_on').notNullable();
      t.date('cycle_close_on').notNullable();
      // El estado
      t.text('status').notNullable().defaultTo('por_autorizar');
      t.uuid('requested_by').notNullable();
      t.timestamp('requested_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('authorized_by');
      t.timestamp('authorized_at', { useTz: true });
      t.timestamp('authorization_expires_at', { useTz: true });
      t.uuid('delivered_by');
      t.timestamp('delivered_at', { useTz: true });
      t.text('delivery_method');                          // transferencia | efectivo
      t.text('cash_reason');                              // obligatorio si es efectivo
      t.uuid('transfer_account_id');                      // finance.bank_accounts.id de la empresa (ley 7: sin FK)
      t.text('transfer_reference');                       // la referencia que da el banco al transferir
      t.uuid('bank_movement_id');                         // finance.bank_movements.id, se liga después (ley 7: sin FK)
      t.uuid('bank_linked_by');
      t.timestamp('bank_linked_at', { useTz: true });
      t.uuid('cash_entry_id');                            // cashbook.entries.id de la salida de efectivo (ley 7: sin FK)
      t.text('cash_recipient_signature_png');             // la firma de quien recibe el efectivo
      t.uuid('cash_witness_user_id');                     // el testigo de Servicios al Personal
      t.text('cash_witness_signature_png');               // y su firma
      t.uuid('settled_by');
      t.timestamp('settled_at', { useTz: true });
      t.date('settled_week');                            // [CAH.1.4d] el sábado del recibo con el que lo cobrado alcanzó el total
      t.uuid('cancelled_by');
      t.timestamp('cancelled_at', { useTz: true });
      t.text('cancel_reason');
      t.text('notes');
      auditoria(t, knex);
    });
  }

  const L = T_LOAN;
  await ck(L, 'folio_ck', noVacio('folio'));
  await ck(L, 'persona_ck', `${noVacio('employee_code')} AND ${noVacio('employee_name')}`);
  await ck(L, 'condicion_ck', `applicant_kind IN (${lista(CONDICIONES)}) AND ((applicant_kind = 'socio') = (member_id IS NOT NULL))`);
  await ck(L, 'aval_ck', `${noVacio('guarantor_employee_code')} AND ${noVacio('guarantor_name')}
      AND btrim(guarantor_employee_code) <> btrim(employee_code)
      AND guarantor_signature_png LIKE 'data:image/png;base64,%' AND length(guarantor_signature_png) > 100`);
  await ck(L, 'importes_ck', `principal_minor > 0 AND interest_minor >= 0 AND fee_minor >= 0 AND term_rate_ppm >= 0
      AND total_minor = principal_minor + interest_minor + fee_minor AND currency = 'MXN'`);
  // El mismo redondeo que `porPpm()` de prestamo.ts: al centavo, mitad hacia arriba.
  await ck(L, 'interes_ck', 'interest_minor = (principal_minor * term_rate_ppm + 500000) / 1000000');
  await ck(L, 'calendario_ck', `weeks > 0 AND last_payment_on = first_payment_on + 7 * (weeks - 1)
      AND last_payment_on <= cycle_close_on AND extract(isodow FROM first_payment_on) = 6`);
  await ck(L, 'estado_ck', `status IN (${lista(ESTADOS)})`);
  await ck(L, 'medio_ck', `delivery_method IS NULL OR delivery_method IN (${lista(MEDIOS)})`);
  // R2: tres personas distintas antes de que salga el dinero.
  await ck(L, 'tres_personas_ck', `(authorized_by IS NULL OR authorized_by <> requested_by)
      AND (delivered_by IS NULL OR (delivered_by <> requested_by AND delivered_by <> authorized_by))`);
  // R3: autorizado antes, con vencimiento.
  await ck(L, 'autorizacion_ck', `status IN ('por_autorizar', 'cancelado')
      OR (authorized_by IS NOT NULL AND authorized_at IS NOT NULL AND authorization_expires_at > authorized_at
          AND authorized_at >= requested_at)`);
  // R4–R5: entregado exige su constancia, y dentro de la vigencia de la autorización.
  await ck(L, 'entrega_ck', `status NOT IN ('entregado', 'saldado')
      OR (delivered_by IS NOT NULL AND delivered_at IS NOT NULL
          AND delivered_at >= authorized_at AND delivered_at <= authorization_expires_at
          AND ((delivery_method = 'transferencia' AND transfer_account_id IS NOT NULL AND ${noVacio('transfer_reference')})
            OR (delivery_method = 'efectivo' AND ${noVacio('cash_reason')} AND cash_entry_id IS NOT NULL
                -- IS NOT NULL primero: «NULL LIKE …» no da falso y el CHECK lo dejaba pasar (probado en rojo, 21b).
                AND cash_recipient_signature_png IS NOT NULL AND cash_recipient_signature_png LIKE 'data:image/png;base64,%' AND length(cash_recipient_signature_png) > 100
                AND cash_witness_user_id IS NOT NULL AND cash_witness_user_id <> delivered_by
                AND cash_witness_signature_png IS NOT NULL AND cash_witness_signature_png LIKE 'data:image/png;base64,%' AND length(cash_witness_signature_png) > 100)))`);
  // La cuenta y la referencia son de una transferencia; el efectivo no las lleva.
  await ck(L, 'medio_datos_ck', `(delivery_method IS NOT DISTINCT FROM 'transferencia' OR (transfer_account_id IS NULL AND transfer_reference IS NULL))
      AND (delivery_method IS NOT DISTINCT FROM 'efectivo' OR (cash_reason IS NULL AND cash_entry_id IS NULL
           AND cash_recipient_signature_png IS NULL AND cash_witness_user_id IS NULL AND cash_witness_signature_png IS NULL))`);
  // Una salida de efectivo del libro es la entrega de UN préstamo.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${L}_efectivo ON hr.${L} (tenant_id, cash_entry_id) WHERE cash_entry_id IS NOT NULL`);
  // La liga con el estado de cuenta: completa (qué movimiento, quién y cuándo) o nada, sólo de una
  // transferencia y nunca antes de que se marcara.
  await ck(L, 'liga_ck', `(bank_movement_id IS NULL AND bank_linked_by IS NULL AND bank_linked_at IS NULL)
      OR (bank_movement_id IS NOT NULL AND bank_linked_by IS NOT NULL AND bank_linked_at IS NOT NULL
          AND coalesce(delivery_method = 'transferencia' AND bank_linked_at >= delivered_at, false))`);
  // `[CAH.1.4d]` Saldado dice quién, cuándo y con qué semana del recibo (un sábado, nunca antes del
  // primer abono); y esa semana sólo existe en un préstamo saldado.
  await ck(L, 'saldado_ck', `status <> 'saldado' OR (settled_by IS NOT NULL AND settled_at IS NOT NULL
      AND settled_week IS NOT NULL AND extract(isodow FROM settled_week) = 6 AND settled_week >= first_payment_on)`);
  await ck(L, 'semana_saldada_ck', `settled_week IS NULL OR status = 'saldado'`);
  await ck(L, 'cancelado_ck', `status <> 'cancelado'
      OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND ${noVacio('cancel_reason')})`);

  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${L}_folio ON hr.${L} (tenant_id, folio)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${L}_client_uuid ON hr.${L} (tenant_id, client_uuid)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${L}_persona ON hr.${L} (tenant_id, employee_code)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${L}_aval ON hr.${L} (tenant_id, guarantor_employee_code)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${L}_estado ON hr.${L} (tenant_id, status)`);
  // Un movimiento del banco es la entrega de UN préstamo, nunca de dos.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${L}_movimiento ON hr.${L} (tenant_id, bank_movement_id)
                    WHERE bank_movement_id IS NOT NULL`);

  for (const [col, txt] of [
    ['principal_minor', 'Importe que se le entrega a la persona, en centavos de MXN. No lleva impuestos ni los causa.'],
    ['interest_minor', 'Interés de todo el plazo, en centavos de MXN: principal × term_rate_ppm / 1e6, al centavo, mitad hacia arriba. Va al fondo y se reparte al cierre.'],
    ['fee_minor', 'Cargo por préstamo, en centavos de MXN (el formato cobraba el cheque). Su regla la decide Tesorería.'],
    ['total_minor', 'Lo que la persona paga en abonos semanales por nómina: principal + interés + cargo, en centavos de MXN.'],
    ['term_rate_ppm', 'Tasa de TODO el plazo, en partes por millón (10,000 ppm = 1 %), copiada del término vigente al pedir.'],
    ['guarantor_employee_code', 'Número de empleado del aval. Si el deudor se va debiendo y su finiquito no alcanza, la diferencia se le descuenta al aval (decisión de Edgar, 2026-12-26).'],
    ['transfer_account_id', 'La cuenta de la empresa de la que salió la transferencia (finance.bank_accounts.id). La marca Tesorería al transferir.'],
    ['transfer_reference', 'La referencia que dio el banco al transferir, como la tecleó Tesorería. Con ella se busca el movimiento cuando llega el estado de cuenta.'],
    ['bank_movement_id', 'El movimiento del estado de cuenta que atestigua la transferencia (finance.bank_movements.id). Se liga después de entregar, cuando llega la descarga; mientras no se liga, la entrega está marcada pero sin confirmar en el banco.'],
    ['cash_entry_id', 'La salida de efectivo de la caja de la caja de ahorro (cashbook.entries.id, cuenta CAJA_AHORRO_MXN), con su conteo por billete y moneda. No pasa por Caja General (Edgar, 2026-12-28).'],
    ['cash_witness_user_id', 'El testigo de la entrega en efectivo: una persona de Servicios al Personal, distinta de quien entrega (Edgar, 2026-12-28).'],
  ]) {
    await knex.raw(`COMMENT ON COLUMN hr.${L}.${col} IS '${txt.replace(/'/g, "''")}'`);
  }

  // ── 4. La bitácora de estados ───────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(T_EV))) {
    await knex.schema.withSchema('hr').createTable(T_EV, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('loan_id').notNullable().references('id').inTable('hr.savings_loans');
      t.text('from_status');
      t.text('to_status').notNullable();
      t.uuid('actor').notNullable();
      t.timestamp('at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('reason');
    });
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T_EV}_prestamo ON hr.${T_EV} (tenant_id, loan_id, at)`);

  // ── 5. El guardia: lo que un CHECK no puede ver ─────────────────────────────────────────
  // SECURITY INVOKER (el default): lee el término y el tope con el tenant y el rol de quien escribe.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_loans_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    DECLARE
      v_dia   date;
      v_term  hr.savings_loan_terms%ROWTYPE;
      v_lim   hr.savings_loan_limits%ROWTYPE;
      v_cyc   hr.savings_cycles%ROWTYPE;
      v_ppm   bigint;
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah17: un préstamo no se borra; se cancela con su motivo (folio %)', OLD.folio;
      END IF;

      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_autorizar' THEN
          RAISE EXCEPTION 'cah17: un préstamo nace por autorizar, no «%»', NEW.status;
        END IF;
        v_dia := (NEW.requested_at AT TIME ZONE 'America/Mexico_City')::date;

        SELECT * INTO v_term FROM hr.savings_loan_terms WHERE id = NEW.term_id AND deleted_at IS NULL;
        IF NOT FOUND OR v_term.tenant_id <> NEW.tenant_id OR v_term.weeks <> NEW.weeks
           OR v_term.applicant_kind <> NEW.applicant_kind
           OR v_dia < v_term.valid_from OR (v_term.valid_to IS NOT NULL AND v_dia > v_term.valid_to) THEN
          RAISE EXCEPTION 'cah17: la tasa no es la vigente el % para % semanas y «%»', v_dia, NEW.weeks, NEW.applicant_kind;
        END IF;
        v_ppm := CASE v_term.rate_basis
                   WHEN 'del_plazo' THEN round(v_term.rate_pct * 10000)::bigint
                   WHEN 'semanal'   THEN round(v_term.rate_pct * 10000)::bigint * v_term.weeks
                 END;
        IF v_ppm IS NULL OR v_ppm <> NEW.term_rate_ppm THEN
          RAISE EXCEPTION 'cah17: la tasa del préstamo (% ppm) no es la del término (% ppm, base %)', NEW.term_rate_ppm, v_ppm, v_term.rate_basis;
        END IF;

        SELECT * INTO v_lim FROM hr.savings_loan_limits WHERE id = NEW.limit_id AND deleted_at IS NULL;
        IF NOT FOUND OR v_lim.tenant_id <> NEW.tenant_id
           OR v_dia < v_lim.valid_from OR (v_lim.valid_to IS NOT NULL AND v_dia > v_lim.valid_to) THEN
          RAISE EXCEPTION 'cah17: no hay un tope vigente el %: sin tope no se presta', v_dia;
        END IF;
        IF NEW.principal_minor > v_lim.max_amount_minor THEN
          RAISE EXCEPTION 'cah17: el importe pasa del tope por persona';
        END IF;

        SELECT * INTO v_cyc FROM hr.savings_cycles WHERE id = NEW.cycle_id AND deleted_at IS NULL;
        IF NOT FOUND OR v_cyc.tenant_id <> NEW.tenant_id OR v_cyc.last_deduction_on <> NEW.cycle_close_on
           OR v_dia > v_cyc.last_deduction_on THEN
          RAISE EXCEPTION 'cah17: el cierre del préstamo no es el del ciclo vigente el %', v_dia;
        END IF;
        RETURN NEW;
      END IF;

      -- UPDATE: lo asentado no cambia.
      IF (NEW.tenant_id, NEW.folio, NEW.client_uuid, NEW.employee_code, NEW.employee_name, NEW.applicant_kind,
          NEW.member_id, NEW.guarantor_employee_code, NEW.guarantor_name, NEW.guarantor_signature_png,
          NEW.guarantor_signed_at, NEW.term_id, NEW.limit_id, NEW.cycle_id, NEW.weeks, NEW.term_rate_ppm, NEW.principal_minor,
          NEW.interest_minor, NEW.fee_minor, NEW.total_minor, NEW.currency, NEW.first_payment_on,
          NEW.last_payment_on, NEW.cycle_close_on, NEW.requested_by, NEW.requested_at, NEW.created_at,
          NEW.created_by, NEW.deleted_at, NEW.deleted_by)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.folio, OLD.client_uuid, OLD.employee_code, OLD.employee_name, OLD.applicant_kind,
          OLD.member_id, OLD.guarantor_employee_code, OLD.guarantor_name, OLD.guarantor_signature_png,
          OLD.guarantor_signed_at, OLD.term_id, OLD.limit_id, OLD.cycle_id, OLD.weeks, OLD.term_rate_ppm, OLD.principal_minor,
          OLD.interest_minor, OLD.fee_minor, OLD.total_minor, OLD.currency, OLD.first_payment_on,
          OLD.last_payment_on, OLD.cycle_close_on, OLD.requested_by, OLD.requested_at, OLD.created_at,
          OLD.created_by, OLD.deleted_at, OLD.deleted_by) THEN
        RAISE EXCEPTION 'cah17: lo asentado del préstamo % no se edita; se cancela y se pide otro', OLD.folio;
      END IF;
      -- Lo que ya pasó tampoco: quien autorizó, quien entregó, con qué y quién saldó.
      IF OLD.authorized_by IS NOT NULL AND (NEW.authorized_by, NEW.authorized_at, NEW.authorization_expires_at)
           IS DISTINCT FROM (OLD.authorized_by, OLD.authorized_at, OLD.authorization_expires_at) THEN
        RAISE EXCEPTION 'cah17: la autorización del préstamo % ya está asentada', OLD.folio;
      END IF;
      IF OLD.delivered_by IS NOT NULL AND (NEW.delivered_by, NEW.delivered_at, NEW.delivery_method, NEW.cash_reason,
           NEW.transfer_account_id, NEW.transfer_reference, NEW.cash_entry_id, NEW.cash_recipient_signature_png,
           NEW.cash_witness_user_id, NEW.cash_witness_signature_png)
           IS DISTINCT FROM (OLD.delivered_by, OLD.delivered_at, OLD.delivery_method, OLD.cash_reason,
           OLD.transfer_account_id, OLD.transfer_reference, OLD.cash_entry_id, OLD.cash_recipient_signature_png,
           OLD.cash_witness_user_id, OLD.cash_witness_signature_png) THEN
        RAISE EXCEPTION 'cah17: la entrega del préstamo % ya está asentada', OLD.folio;
      END IF;
      -- La liga con el banco se pone UNA vez, sobre un préstamo entregado, y después no cambia.
      IF OLD.bank_movement_id IS NOT NULL AND (NEW.bank_movement_id, NEW.bank_linked_by, NEW.bank_linked_at)
           IS DISTINCT FROM (OLD.bank_movement_id, OLD.bank_linked_by, OLD.bank_linked_at) THEN
        RAISE EXCEPTION 'cah17: la liga con el banco del préstamo % ya está asentada', OLD.folio;
      END IF;
      IF OLD.bank_movement_id IS NULL AND NEW.bank_movement_id IS NOT NULL AND OLD.status <> 'entregado' THEN
        RAISE EXCEPTION 'cah17: sólo se liga con el banco un préstamo ya entregado (folio %)', OLD.folio;
      END IF;
      IF OLD.status IN ('saldado', 'cancelado', 'vencido') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
        RAISE EXCEPTION 'cah17: el préstamo % está «%» y ya no cambia', OLD.folio, OLD.status;
      END IF;

      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF (OLD.status, NEW.status) NOT IN (
             ('por_autorizar', 'autorizado'), ('por_autorizar', 'cancelado'),
             ('autorizado', 'entregado'), ('autorizado', 'cancelado'), ('autorizado', 'vencido'),
             ('entregado', 'saldado')) THEN
          RAISE EXCEPTION 'cah17: el préstamo % no pasa de «%» a «%»', OLD.folio, OLD.status, NEW.status;
        END IF;
        IF NEW.status = 'vencido' AND (NEW.updated_by IS NULL OR NEW.updated_by IS NOT DISTINCT FROM OLD.updated_by) THEN
          RAISE EXCEPTION 'cah17: marcar vencido dice quién lo hizo (updated_by)';
        END IF;
        IF NEW.status = 'vencido' AND now() <= OLD.authorization_expires_at THEN
          RAISE EXCEPTION 'cah17: la autorización del préstamo % todavía no vence', OLD.folio;
        END IF;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${L}_guardia ON hr.${L}`);
  await knex.raw(`CREATE TRIGGER ${L}_guardia BEFORE INSERT OR UPDATE OR DELETE ON hr.${L}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_loans_guardia()`);

  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_loans_bitacora() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'INSERT' THEN
        INSERT INTO hr.savings_loan_events (tenant_id, loan_id, from_status, to_status, actor, reason)
        VALUES (NEW.tenant_id, NEW.id, NULL, NEW.status, NEW.requested_by, NULL);
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        INSERT INTO hr.savings_loan_events (tenant_id, loan_id, from_status, to_status, actor, reason)
        VALUES (NEW.tenant_id, NEW.id, OLD.status, NEW.status,
                CASE NEW.status WHEN 'autorizado' THEN NEW.authorized_by WHEN 'entregado' THEN NEW.delivered_by
                                WHEN 'saldado' THEN NEW.settled_by WHEN 'cancelado' THEN NEW.cancelled_by
                                ELSE NEW.updated_by END,
                CASE WHEN NEW.status = 'cancelado' THEN NEW.cancel_reason END);
      ELSIF OLD.bank_movement_id IS NULL AND NEW.bank_movement_id IS NOT NULL THEN
        -- La liga con el banco no cambia el estado, pero dice quién la puso y cuándo (ley 3).
        INSERT INTO hr.savings_loan_events (tenant_id, loan_id, from_status, to_status, actor, reason)
        VALUES (NEW.tenant_id, NEW.id, NEW.status, NEW.status, NEW.bank_linked_by, 'ligado al movimiento del banco');
      END IF;
      RETURN NULL;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${L}_bitacora ON hr.${L}`);
  await knex.raw(`CREATE TRIGGER ${L}_bitacora AFTER INSERT OR UPDATE ON hr.${L}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_loans_bitacora()`);

  // La bitácora no se edita ni se borra, por ningún camino.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_loan_events_inmutable() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      RAISE EXCEPTION 'cah17: la bitácora del préstamo no se edita ni se borra';
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${T_EV}_inmutable ON hr.${T_EV}`);
  await knex.raw(`CREATE TRIGGER ${T_EV}_inmutable BEFORE UPDATE OR DELETE ON hr.${T_EV}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_loan_events_inmutable()`);

  // ── 6. Nacen vacías (corre como postgres, que salta RLS: cuenta TODOS los tenants) ───────
  for (const t of [T_LIM, T_CYC, L, T_EV]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} hr.${t} nace con ${c.n} fila(s) y se esperaban 0`);
  }

  // ── 7. Aislamiento por tenant y permisos (ley 8) ────────────────────────────────────────
  for (const t of [T_LIM, T_CYC, L, T_EV]) {
    await knex.raw(`ALTER TABLE hr.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE hr.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${t}_tenant ON hr.${t}`);
    await knex.raw(`CREATE POLICY ${t}_tenant ON hr.${t}
                      USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
    await knex.raw(`REVOKE ALL ON hr.${t} FROM app_runtime`);
    await knex.raw(`GRANT SELECT ON hr.${t} TO dev_ro`);
  }
  // `[CAH.1.4r]` Las tasas y el tope se fijan desde la Suite: la app da de alta una regla y cierra
  // la vigente (pone su `valid_to`). ⛔ Nunca DELETE: una regla que rigió es historia.
  for (const t of [T_TERMS, T_LIM, T_CYC]) {
    await knex.raw(`REVOKE ALL ON hr.${t} FROM app_runtime`);
    await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${t} TO app_runtime`);
  }
  // Y lo único que se le cambia a una regla es su cierre, una sola vez: ni la tasa, ni el tope, ni
  // desde cuándo rigió. Lo frena la base, por cualquier camino.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_loan_rules_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah17: una regla del préstamo no se borra; se cierra con su último día';
      END IF;
      IF (to_jsonb(NEW) - 'valid_to' - 'updated_at' - 'updated_by')
         IS DISTINCT FROM (to_jsonb(OLD) - 'valid_to' - 'updated_at' - 'updated_by') THEN
        RAISE EXCEPTION 'cah17: una regla del préstamo no se edita; se cierra y se fija otra desde una fecha';
      END IF;
      IF OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to THEN
        RAISE EXCEPTION 'cah17: esta regla ya se cerró el %; no se reabre ni se mueve', OLD.valid_to;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  for (const t of [T_TERMS, T_LIM]) {
    await knex.raw(`DROP TRIGGER IF EXISTS ${t}_guardia ON hr.${t}`);
    await knex.raw(`CREATE TRIGGER ${t}_guardia BEFORE UPDATE OR DELETE ON hr.${t}
                      FOR EACH ROW EXECUTE FUNCTION hr.savings_loan_rules_guardia()`);
  }
  // El cierre del ciclo se corrige mientras ningún préstamo lo use; después queda fijo. No se borra.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.savings_cycles_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah17: el cierre de un ciclo no se borra';
      END IF;
      IF (NEW.tenant_id, NEW.year) IS DISTINCT FROM (OLD.tenant_id, OLD.year) THEN
        RAISE EXCEPTION 'cah17: el cierre del ciclo % no cambia de año', OLD.year;
      END IF;
      IF NEW.last_deduction_on IS DISTINCT FROM OLD.last_deduction_on
         AND EXISTS (SELECT 1 FROM hr.savings_loans l WHERE l.cycle_id = OLD.id) THEN
        RAISE EXCEPTION 'cah17: el cierre del ciclo % ya lo usa un préstamo; no se mueve', OLD.year;
      END IF;
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${T_CYC}_guardia ON hr.${T_CYC}`);
  await knex.raw(`CREATE TRIGGER ${T_CYC}_guardia BEFORE UPDATE OR DELETE ON hr.${T_CYC}
                    FOR EACH ROW EXECUTE FUNCTION hr.savings_cycles_guardia()`);
  // El esquema, como las otras migraciones de `hr` (asistencia, relojes, horarios): en prod ya lo tiene
  // (medido el 2026-12-16) y repetirlo no cambia nada; en una base nueva, sin esto la prueba de abajo
  // —que corre como `app_runtime`— ni siquiera llega a la tabla.
  await knex.raw(`GRANT USAGE ON SCHEMA hr TO app_runtime`);
  // El préstamo: se pide (INSERT) y avanza de estado (UPDATE). ⛔ Nunca DELETE.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${L} TO app_runtime`);
  // La bitácora la escribe el disparador con el rol de quien escribe: INSERT sí, lo demás no.
  await knex.raw(`GRANT SELECT, INSERT ON hr.${T_EV} TO app_runtime`);

  // ── 8. LAS PRUEBAS, contra esta misma base ──────────────────────────────────────────────
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex.raw('SAVEPOINT pruebas_del_prestamo');

  const debeRechazar = async (fn) => {
    await knex.raw('SAVEPOINT intento');
    try {
      await fn();
      await knex.raw('ROLLBACK TO SAVEPOINT intento');
      return null;
    } catch (e) {
      await knex.raw('ROLLBACK TO SAVEPOINT intento');
      return e;
    }
  };
  const fallas = [];
  let pasaron = 0;
  /** Se lee el rechazo por su DATO (`code`, `constraint`), no por la prosa (ver cah10). */
  const probar = async (nombre, esperado, fn) => {
    const e = await debeRechazar(fn);
    if (!e) { fallas.push(`${nombre}: la base lo ACEPTÓ`); return; }
    const detalle = `code=${e.code ?? null} constraint=${e.constraint ?? null}`;
    if (e.code !== esperado.code) {
      fallas.push(`${nombre}: se esperaba ${esperado.code} y vino ${detalle} — ${String(e.message).replace(/\s+/g, ' ').trim().slice(-160)}`);
      return;
    }
    if (esperado.candado) {
      const nombra = e.constraint === esperado.candado
        || (e.constraint == null && new RegExp(`\\b${esperado.candado}\\b`).test(String(e.message)));
      if (!nombra) { fallas.push(`${nombre}: lo rechazó OTRO candado — se esperaba ${esperado.candado} y vino ${detalle}`); return; }
    }
    if (esperado.texto && !String(e.message).includes(esperado.texto)) {
      fallas.push(`${nombre}: lo rechazó otra regla — se esperaba «${esperado.texto}» y vino: ${String(e.message).replace(/\s+/g, ' ').trim().slice(-160)}`);
      return;
    }
    pasaron += 1;
    console.log(`${TAG}   ✓ ${nombre} — ${detalle}`);
  };

  // Lo que se arma como postgres: las reglas (la app sólo las lee) y un socio.
  const { rows: [term] } = await knex.raw(
    `INSERT INTO hr.${T_TERMS} (tenant_id, applicant_kind, weeks, rate_pct, rate_basis, valid_from, authority, decision_ref)
     VALUES (?, 'socio', 10, 0.4, 'semanal', '2025-01-01', 'prueba de la migración', 'CAH.1.4') RETURNING id`, [TENANT]);
  // La misma semana para quien no es socio NO choca: el candado ahora es por condición.
  await knex.raw(
    `INSERT INTO hr.${T_TERMS} (tenant_id, applicant_kind, weeks, rate_pct, rate_basis, valid_from, authority, decision_ref)
     VALUES (?, 'no_socio', 10, 0.8, 'semanal', '2025-01-01', 'prueba de la migración', 'CAH.1.4')`, [TENANT]);
  await probar('1. dos tasas vigentes para el mismo plazo y condición', { code: '23P01', candado: `${T_TERMS}_sin_solape` },
    () => knex.raw(`INSERT INTO hr.${T_TERMS} (tenant_id, applicant_kind, weeks, rate_pct, rate_basis, valid_from, authority)
                    VALUES (?, 'socio', 10, 0.5, 'semanal', '2026-06-01', 'prueba')`, [TENANT]));
  const { rows: [lim] } = await knex.raw(
    `INSERT INTO hr.${T_LIM} (tenant_id, max_amount_minor, valid_from, authority, decision_ref)
     VALUES (?, 1000000, '2026-01-01', 'prueba de la migración', 'CAH.1.4') RETURNING id`, [TENANT]);
  await probar('2. dos topes vigentes a la vez', { code: '23P01', candado: `${T_LIM}_sin_solape` },
    () => knex.raw(`INSERT INTO hr.${T_LIM} (tenant_id, max_amount_minor, valid_from, authority)
                    VALUES (?, 2000000, '2026-06-01', 'prueba')`, [TENANT]));
  const { rows: [socio] } = await knex.raw(
    `INSERT INTO hr.savings_members (tenant_id, employee_code, member_no, joined_on, authority)
     VALUES (?, 'PRUEBA-CAH17-D', 999171, '2026-01-03', 'prueba de la migración') RETURNING id`, [TENANT]);

  // Lo que sigue corre COMO LA APP: con su rol y con RLS de verdad (ley 6 y 8).
  await knex.raw('SET LOCAL ROLE app_runtime');

  // El cierre del ciclo, como la app.
  await probar('C1. el cierre del ciclo no cae en sábado', { code: '23514', candado: `${T_CYC}_cierre_ck` },
    () => knex.raw(`INSERT INTO hr.${T_CYC} (tenant_id, year, last_deduction_on, authority)
                    VALUES (current_tenant_id(), 2027, '2027-12-10', 'prueba')`));
  await probar('C2. el cierre es de otro año', { code: '23514', candado: `${T_CYC}_cierre_ck` },
    () => knex.raw(`INSERT INTO hr.${T_CYC} (tenant_id, year, last_deduction_on, authority)
                    VALUES (current_tenant_id(), 2028, '2027-12-11', 'prueba')`));
  const { rows: [ciclo] } = await knex.raw(
    `INSERT INTO hr.${T_CYC} (tenant_id, year, last_deduction_on, authority)
     VALUES (current_tenant_id(), 2027, '2027-12-04', 'prueba de la migración') RETURNING id`);
  await probar('C3. dos cierres para el mismo año', { code: '23505', candado: `ux_${T_CYC}_anio` },
    () => knex.raw(`INSERT INTO hr.${T_CYC} (tenant_id, year, last_deduction_on, authority)
                    VALUES (current_tenant_id(), 2027, '2027-12-18', 'prueba')`));
  // Mientras ningún préstamo lo use, se corrige.
  await knex.raw(`UPDATE hr.${T_CYC} SET last_deduction_on = '2027-12-11' WHERE id = ?`, [ciclo.id]);

  // Las reglas, como la app: se dan de alta y se cierran; no se editan ni se borran.
  const { rows: [t15] } = await knex.raw(
    `INSERT INTO hr.${T_TERMS} (tenant_id, applicant_kind, weeks, rate_pct, rate_basis, valid_from, authority)
     VALUES (current_tenant_id(), 'socio', 15, 0.4, 'semanal', '2026-12-29', 'prueba de la migración') RETURNING id`);
  await probar('R1. la app cambia la tasa de una regla', { code: 'P0001', texto: 'no se edita' },
    () => knex.raw(`UPDATE hr.${T_TERMS} SET rate_pct = 0.5 WHERE id = ?`, [t15.id]));
  await probar('R2. la app mueve desde cuándo rige', { code: 'P0001', texto: 'no se edita' },
    () => knex.raw(`UPDATE hr.${T_TERMS} SET valid_from = '2026-12-30' WHERE id = ?`, [t15.id]));
  await knex.raw(`UPDATE hr.${T_TERMS} SET valid_to = '2027-01-31' WHERE id = ?`, [t15.id]);
  await probar('R3. la app reabre una regla cerrada', { code: 'P0001', texto: 'ya se cerró' },
    () => knex.raw(`UPDATE hr.${T_TERMS} SET valid_to = NULL WHERE id = ?`, [t15.id]));
  await probar('R4. la app borra una regla', { code: '42501' },
    () => knex.raw(`DELETE FROM hr.${T_TERMS} WHERE id = ?`, [t15.id]));
  await probar('R5. la app cambia el monto del tope', { code: 'P0001', texto: 'no se edita' },
    () => knex.raw(`UPDATE hr.${T_LIM} SET max_amount_minor = 1 WHERE id = ?`, [lim.id]));

  const FIRMA = 'data:image/png;base64,' + 'A'.repeat(120);
  const U1 = '00000000-0000-0000-0000-0000000c1701';
  const U2 = '00000000-0000-0000-0000-0000000c1702';
  const U3 = '00000000-0000-0000-0000-0000000c1703';
  const U4 = '00000000-0000-0000-0000-0000000c1704';   // el testigo del efectivo
  // 5,000.00 a 10 semanas al 0.4 % semanal = 4 % del plazo = 40,000 ppm → interés 200.00.
  const base = {
    tenant_id: TENANT, folio: 'PRUEBA-CAH17-1', client_uuid: '00000000-0000-0000-0000-0000000c17a1',
    employee_code: 'PRUEBA-CAH17-D', employee_name: 'Deudor de prueba', applicant_kind: 'socio', member_id: socio.id,
    guarantor_employee_code: 'PRUEBA-CAH17-A', guarantor_name: 'Aval de prueba',
    guarantor_signature_png: FIRMA, guarantor_signed_at: '2026-12-26T10:00:00-06:00',
    term_id: term.id, limit_id: lim.id, cycle_id: ciclo.id, weeks: 10, term_rate_ppm: 40000,
    principal_minor: 500000, interest_minor: 20000, fee_minor: 0, total_minor: 520000,
    first_payment_on: '2027-02-06', last_payment_on: '2027-04-10', cycle_close_on: '2027-12-11',
    requested_by: U1, requested_at: '2026-12-26T10:00:00-06:00',
  };
  const pedir = (cambios = {}) => knex.withSchema('hr').table(L).insert({ ...base, ...cambios }).returning('id');

  await probar('3. el aval es el mismo deudor', { code: '23514', candado: `${L}_aval_ck` },
    () => pedir({ guarantor_employee_code: 'PRUEBA-CAH17-D' }));
  await probar('4. el aval no firmó', { code: '23514', candado: `${L}_aval_ck` },
    () => pedir({ guarantor_signature_png: 'sin firma' }));
  await probar('5. el total no es importe + interés + cargo', { code: '23514', candado: `${L}_importes_ck` },
    () => pedir({ total_minor: 510000 }));
  await probar('6. el interés no sale de la tasa', { code: '23514', candado: `${L}_interes_ck` },
    () => pedir({ interest_minor: 10000, total_minor: 510000 }));
  await probar('7. el último abono pasa del cierre', { code: '23514', candado: `${L}_calendario_ck` },
    () => pedir({ first_payment_on: '2027-11-27', last_payment_on: '2028-01-29' }));
  await probar('7b. el cierre del préstamo no es el del ciclo', { code: 'P0001', texto: 'no es el del ciclo' },
    () => pedir({ cycle_close_on: '2027-12-18' }));
  await probar('7c. el primer abono no cae en sábado', { code: '23514', candado: `${L}_calendario_ck` },
    () => pedir({ first_payment_on: '2027-02-05', last_payment_on: '2027-04-09' }));
  await probar('8. socio sin estar en el padrón', { code: '23514', candado: `${L}_condicion_ck` },
    () => pedir({ member_id: null }));
  await probar('9. nace ya autorizado', { code: 'P0001', texto: 'nace por autorizar' },
    () => pedir({ status: 'autorizado', authorized_by: U2, authorized_at: '2026-12-26T11:00:00-06:00',
                  authorization_expires_at: '2026-12-29T11:00:00-06:00' }));
  await probar('10. la tasa es de otra condición', { code: 'P0001', texto: 'no es la vigente' },
    () => pedir({ applicant_kind: 'no_socio', member_id: null }));
  await probar('11. la tasa no es la del término', { code: 'P0001', texto: 'no es la del término' },
    () => pedir({ term_rate_ppm: 30000, interest_minor: 15000, total_minor: 515000 }));
  await probar('12. el importe pasa del tope', { code: 'P0001', texto: 'pasa del tope' },
    () => pedir({ principal_minor: 1500000, interest_minor: 60000, total_minor: 1560000 }));
  await probar('13. se pide antes de que valga el tope', { code: 'P0001', texto: 'sin tope no se presta' },
    () => pedir({ requested_at: '2025-12-26T10:00:00-06:00', guarantor_signed_at: '2025-12-26T10:00:00-06:00' }));

  // El camino feliz, como la app.
  const [{ id }] = await pedir();
  await probar('14. el mismo folio otra vez', { code: '23505', candado: `ux_${L}_folio` },
    () => pedir({ client_uuid: '00000000-0000-0000-0000-0000000c17a2' }));
  await probar('15. la misma petición repetida (idempotencia)', { code: '23505', candado: `ux_${L}_client_uuid` },
    () => pedir({ folio: 'PRUEBA-CAH17-2' }));
  await probar('C4. mover un cierre que ya usa un préstamo', { code: 'P0001', texto: 'ya lo usa un préstamo' },
    () => knex.raw(`UPDATE hr.${T_CYC} SET last_deduction_on = '2027-12-18' WHERE id = ?`, [ciclo.id]));
  await probar('C5. la app borra el cierre del ciclo', { code: '42501' },
    () => knex.raw(`DELETE FROM hr.${T_CYC} WHERE id = ?`, [ciclo.id]));

  const mover = (cambios) => knex.withSchema('hr').table(L).where({ id }).update(cambios);
  await probar('16. lo autoriza quien lo pidió', { code: '23514', candado: `${L}_tres_personas_ck` },
    () => mover({ status: 'autorizado', authorized_by: U1, authorized_at: '2026-12-26T11:00:00-06:00',
                  authorization_expires_at: '2026-12-29T11:00:00-06:00', updated_by: U1 }));
  await probar('17. salta de por autorizar a entregado', { code: 'P0001', texto: 'no pasa de' },
    () => mover({ status: 'entregado', updated_by: U3 }));
  await probar('18. cambiar el importe después de pedir', { code: 'P0001', texto: 'no se edita' },
    () => mover({ principal_minor: 400000, interest_minor: 16000, total_minor: 416000 }));
  await probar('19. la app lo borra', { code: '42501' },
    () => knex.raw(`DELETE FROM hr.${L} WHERE id = ?`, [id]));

  await mover({ status: 'autorizado', authorized_by: U2, authorized_at: '2026-12-26T11:00:00-06:00',
                authorization_expires_at: '2026-12-29T11:00:00-06:00', updated_by: U2 });

  const CTA = '00000000-0000-0000-0000-0000000c17c1';
  const MOV = '00000000-0000-0000-0000-0000000c17b2';
  const transferir = { delivery_method: 'transferencia', transfer_account_id: CTA, transfer_reference: 'SPEI 0123456' };
  const efectivo = { delivery_method: 'efectivo', cash_reason: 'no tiene cuenta de nómina', cash_entry_id: '00000000-0000-0000-0000-0000000c17b1',
                     cash_recipient_signature_png: FIRMA, cash_witness_user_id: U4, cash_witness_signature_png: FIRMA };
  await probar('20. entregar por transferencia sin la referencia del banco', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  delivery_method: 'transferencia', transfer_account_id: CTA, updated_by: U3 }));
  await probar('20b. entregar por transferencia sin decir de qué cuenta salió', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  delivery_method: 'transferencia', transfer_reference: 'SPEI 0123456', updated_by: U3 }));
  await probar('20c. entregar en efectivo con datos de transferencia', { code: '23514', candado: `${L}_medio_datos_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, transfer_account_id: CTA, updated_by: U3 }));
  await probar('20d. una transferencia con datos de efectivo', { code: '23514', candado: `${L}_medio_datos_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...transferir, cash_witness_user_id: U4, updated_by: U3 }));
  await probar('21. entregar en efectivo sin motivo', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_reason: '  ', updated_by: U3 }));
  await probar('21b. entregar en efectivo sin la firma de quien recibe', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_recipient_signature_png: null, updated_by: U3 }));
  await probar('21c. el testigo es quien entrega', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_witness_user_id: U3, updated_by: U3 }));
  await probar('21d. el testigo no firmó', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_witness_signature_png: 'sin firma', updated_by: U3 }));
  await probar('21f. la firma del testigo viene vacía', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_witness_signature_png: null, updated_by: U3 }));
  await probar('21e. entregar en efectivo sin el asiento del libro', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00',
                  ...efectivo, cash_entry_id: null, updated_by: U3 }));
  await probar('22. entregar después de que venció la autorización', { code: '23514', candado: `${L}_entrega_ck` },
    () => mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-30T10:00:00-06:00', ...transferir, updated_by: U3 }));
  await probar('23. entrega quien autorizó', { code: '23514', candado: `${L}_tres_personas_ck` },
    () => mover({ status: 'entregado', delivered_by: U2, delivered_at: '2026-12-27T10:00:00-06:00', ...transferir, updated_by: U2 }));
  await probar('L0. ligar con el banco antes de entregar', { code: 'P0001', texto: 'ya entregado' },
    () => mover({ bank_movement_id: MOV, bank_linked_by: U3, bank_linked_at: '2026-12-27T09:00:00-06:00' }));
  await probar('24. cancelar sin motivo', { code: '23514', candado: `${L}_cancelado_ck` },
    () => mover({ status: 'cancelado', cancelled_by: U2, cancelled_at: '2026-12-26T12:00:00-06:00' }));

  // Tesorería marca la transferencia: sin el movimiento del banco todavía (opción A).
  await mover({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00', ...transferir, updated_by: U3 });
  await probar('25. cambiar la referencia de una entrega ya asentada', { code: 'P0001', texto: 'ya está asentada' },
    () => mover({ transfer_reference: 'OTRA' }));
  await probar('L1. ligar con el banco sin decir quién', { code: '23514', candado: `${L}_liga_ck` },
    () => mover({ bank_movement_id: MOV }));
  await probar('L2. la liga dice que fue antes de entregar', { code: '23514', candado: `${L}_liga_ck` },
    () => mover({ bank_movement_id: MOV, bank_linked_by: U2, bank_linked_at: '2026-12-27T09:00:00-06:00' }));
  // Llega el estado de cuenta: se liga el movimiento.
  await mover({ bank_movement_id: MOV, bank_linked_by: U2, bank_linked_at: '2027-01-05T10:00:00-06:00' });
  await probar('L3. cambiar el movimiento ya ligado', { code: 'P0001', texto: 'liga con el banco' },
    () => mover({ bank_movement_id: '00000000-0000-0000-0000-0000000c17b3' }));
  // Un segundo préstamo no se puede quedar con el mismo movimiento.
  const [{ id: id2 }] = await pedir({ folio: 'PRUEBA-CAH17-3', client_uuid: '00000000-0000-0000-0000-0000000c17a3' });
  const mover2 = (cambios) => knex.withSchema('hr').table(L).where({ id: id2 }).update(cambios);
  await mover2({ status: 'autorizado', authorized_by: U2, authorized_at: '2026-12-26T11:00:00-06:00',
                 authorization_expires_at: '2026-12-29T11:00:00-06:00', updated_by: U2 });
  await mover2({ status: 'entregado', delivered_by: U3, delivered_at: '2026-12-27T10:00:00-06:00', ...transferir, updated_by: U3 });
  await probar('L4. el mismo movimiento del banco para dos préstamos', { code: '23505', candado: `ux_${L}_movimiento` },
    () => mover2({ bank_movement_id: MOV, bank_linked_by: U2, bank_linked_at: '2027-01-05T10:00:00-06:00' }));
  await probar('S1. saldar sin decir con qué semana del recibo', { code: '23514', candado: `${L}_saldado_ck` },
    () => mover({ status: 'saldado', settled_by: U2, settled_at: '2027-04-10T12:00:00-06:00', updated_by: U2 }));
  await probar('S2. saldar con una semana que no es sábado', { code: '23514', candado: `${L}_saldado_ck` },
    () => mover({ status: 'saldado', settled_by: U2, settled_at: '2027-04-10T12:00:00-06:00', settled_week: '2027-04-07', updated_by: U2 }));
  await probar('S3. una semana de saldado en un préstamo que no está saldado', { code: '23514', candado: `${L}_semana_saldada_ck` },
    () => mover({ settled_week: '2027-04-10' }));
  await mover({ status: 'saldado', settled_by: U2, settled_at: '2027-04-10T12:00:00-06:00', settled_week: '2027-04-10', updated_by: U2 });
  await probar('26. tocar un préstamo saldado', { code: 'P0001', texto: 'ya no cambia' },
    () => mover({ notes: 'después' }));

  const { rows: ev } = await knex.raw(
    `SELECT from_status, to_status, actor FROM hr.${T_EV} WHERE loan_id = ? ORDER BY at, to_status`, [id]);
  const quien = Object.fromEntries(ev.filter((r) => r.from_status !== r.to_status).map((r) => [r.to_status, r.actor]));
  const quienEsperado = { por_autorizar: U1, autorizado: U2, entregado: U3, saldado: U2 };
  const malQuien = Object.entries(quienEsperado).filter(([st, u]) => quien[st] !== u).map(([st]) => st);
  const liga = ev.filter((r) => r.from_status === 'entregado' && r.to_status === 'entregado');
  if (liga.length !== 1 || liga[0].actor !== U2) fallas.push(`27c. la bitácora no registró la liga con el banco y quién la puso (${liga.length} renglones)`);
  if (malQuien.length) fallas.push(`27b. la bitácora apunta a otra persona en: ${malQuien.join(", ")}`);
  const recorrido = ev.map((r) => `${r.from_status ?? '∅'}→${r.to_status}`).join(' ');
  const esperado = '∅→por_autorizar por_autorizar→autorizado autorizado→entregado entregado→entregado entregado→saldado';
  // `now()` es el mismo en toda la transacción: el orden por `at` empata y se desempata por nombre.
  const ordenados = ev.map((r) => `${r.from_status ?? '∅'}→${r.to_status}`).sort().join(' ');
  if (ordenados !== esperado.split(' ').sort().join(' ')) {
    fallas.push(`27. la bitácora no registró el recorrido: vino «${recorrido}»`);
  } else {
    pasaron += 1;
    console.log(`${TAG}   ✓ 27. la bitácora registró los 4 pasos y la liga con el banco, cada uno con quién`);
  }
  await probar('28. la app edita la bitácora', { code: '42501' },
    () => knex.raw(`UPDATE hr.${T_EV} SET reason = 'x' WHERE loan_id = ?`, [id]));

  await knex.raw('RESET ROLE');
  // Y aunque alguien tuviera el permiso, el disparador frena: se prueba como superusuario.
  await probar('29. un superusuario borra el préstamo', { code: 'P0001', texto: 'no se borra' },
    () => knex.raw(`DELETE FROM hr.${L} WHERE id = ?`, [id]));
  await probar('30. un superusuario edita la bitácora', { code: 'P0001', texto: 'no se edita ni se borra' },
    () => knex.raw(`UPDATE hr.${T_EV} SET reason = 'x' WHERE loan_id = ?`, [id]));
  await probar('R6. un superusuario borra una regla', { code: 'P0001', texto: 'no se borra' },
    () => knex.raw(`DELETE FROM hr.${T_TERMS} WHERE id = ?`, [t15.id]));
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_del_prestamo');

  if (fallas.length) throw new Error(`${TAG} ⛔ ${fallas.length} prueba(s) no pasaron:\n  · ${fallas.join('\n  · ')}`);

  for (const t of [T_TERMS, T_LIM, T_CYC, L, T_EV, 'savings_members']) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} la prueba dejó ${c.n} fila(s) en hr.${t}: el rollback no limpió`);
  }

  console.log(`${TAG} préstamo, tope, cierre del ciclo y bitácora creados vacíos · tasa por condición · ${pasaron} pruebas pasaron, y las reglas sólo se dan de alta y se cierran, el camino feliz como app_runtime · sin llaves repartidas`);
};

exports.down = async function down(knex) {
  // Corre como `postgres`, que salta RLS: el conteo ve TODOS los tenants.
  for (const t of [T_EV, T_LOAN, T_CYC, T_LIM]) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} fila(s): un préstamo no se borra, se cancela`);
  }
  await knex.raw(`DROP TABLE IF EXISTS hr.${T_EV}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${T_LOAN}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${T_CYC}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${T_LIM}`);
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_loans_guardia()');
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_loans_bitacora()');
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_loan_events_inmutable()');
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_cycles_guardia()');
  for (const t of [T_TERMS, T_LIM]) {
    if (await knex.schema.withSchema('hr').hasTable(t)) await knex.raw(`DROP TRIGGER IF EXISTS ${t}_guardia ON hr.${t}`);
  }
  await knex.raw('DROP FUNCTION IF EXISTS hr.savings_loan_rules_guardia()');
  // Las tasas vuelven a ser de sólo lectura para la app, como las dejó cah04.
  await knex.raw(`REVOKE INSERT, UPDATE ON hr.${T_TERMS} FROM app_runtime`);

  if (await knex.schema.withSchema('hr').hasColumn(T_TERMS, 'applicant_kind')) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${T_TERMS} WHERE applicant_kind <> 'socio'`);
    if (c.n > 0) throw new Error(`${TAG} hay ${c.n} tasa(s) para no socios: quitar la condición las mezclaría con las de socio`);
    await knex.raw(`ALTER TABLE hr.${T_TERMS} DROP CONSTRAINT IF EXISTS ${T_TERMS}_sin_solape`);
    await knex.raw(`ALTER TABLE hr.${T_TERMS} DROP CONSTRAINT IF EXISTS ${T_TERMS}_applicant_kind_ck`);
    await knex.raw(`ALTER TABLE hr.${T_TERMS} DROP COLUMN applicant_kind`);
    await knex.raw(`
      ALTER TABLE hr.${T_TERMS} ADD CONSTRAINT ${T_TERMS}_sin_solape
        EXCLUDE USING gist (
          tenant_id WITH =,
          weeks WITH =,
          daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
        ) WHERE (deleted_at IS NULL)`);
  }
};
