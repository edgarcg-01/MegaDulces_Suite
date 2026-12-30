/**
 * `[CAH.1.8]` **La transferencia de una baja y la de un socio en el cierre se confirman en el banco.**
 *
 * Igual que el préstamo (`cah17`, opción A de Edgar, 2026-12-27): Tesorería marca la transferencia al
 * entregar, y cuando llega la descarga del estado de cuenta escoge el movimiento que la atestigua. Hasta
 * hoy la baja y el cierre se marcaban y nunca se confirmaban.
 *
 * Agrega a `hr.savings_withdrawals` y a `hr.savings_closing_lines` las mismas tres columnas del préstamo
 * (`bank_movement_id`, `bank_linked_by`, `bank_linked_at`), su candado y su índice único. Y cambia las
 * guardias de `cah18` y `cah19`, que congelaban la fila entregada ENTERA, para que acepten UN solo cambio:
 * ligar una transferencia sin ligar. Ligar otra vez, cambiar la liga o quitarla sigue sin poderse.
 *
 * ⛔ Un movimiento tampoco puede ser a la vez la entrega de un préstamo, de una baja o de un cierre, ni el
 * envío al fondo: cada tabla lo frena con su índice, y entre tablas lo frena la API con un candado por
 * movimiento (`caja-de-ahorro-liga.lecturas.ts`). Sin FK a `finance.bank_movements` (ley 7), como el préstamo.
 *
 * ⛔ Sin cifras del negocio: el repo es público.
 */
const TAG = '[cah22_liga_de_baja_y_cierre_al_banco]';
const W = 'savings_withdrawals';
const R = 'savings_closing_lines';
const TABLAS = [W, R];

const COLUMNAS = [
  ['bank_movement_id', 'uuid', 'El movimiento del estado de cuenta que atestigua la transferencia (finance.bank_movements.id). Se liga después de entregar, cuando llega la descarga; mientras no se liga, la entrega está marcada pero sin confirmar en el banco.'],
  ['bank_linked_by', 'uuid', 'Quién escogió el movimiento del banco.'],
  ['bank_linked_at', 'timestamptz', 'Cuándo se ligó con el banco.'],
];

const LIGA_CK = `(bank_movement_id IS NULL AND bank_linked_by IS NULL AND bank_linked_at IS NULL)
      OR (bank_movement_id IS NOT NULL AND bank_linked_by IS NOT NULL AND bank_linked_at IS NOT NULL
          AND coalesce(status = 'entregado' AND delivery_method = 'transferencia' AND bank_linked_at >= delivered_at, false))`;

/** Lo único que cambia en una fila entregada: la liga de una transferencia sin ligar, con quién y cuándo. */
const permitirLaLiga = (tipo) => `
        IF OLD.status = 'entregado' AND OLD.delivery_method = 'transferencia'
           AND OLD.bank_movement_id IS NULL AND NEW.bank_movement_id IS NOT NULL THEN
          v := NEW;
          v.bank_movement_id := NULL; v.bank_linked_by := NULL; v.bank_linked_at := NULL;
          v.updated_at := OLD.updated_at; v.updated_by := OLD.updated_by;
          IF ROW(v.*) IS NOT DISTINCT FROM ROW(OLD.*) THEN
            NEW.updated_at := now();
            RETURN NEW;
          END IF;
        END IF;`;

/** Fuera de ese caso, la liga no se toca: ni en lo por entregar ni al entregar. */
const sinOtraLiga = (quien, valor) => `
      IF OLD.bank_movement_id IS NOT NULL OR NEW.bank_movement_id IS NOT NULL THEN
        RAISE EXCEPTION 'cah22: la liga con el banco de ${quien} sólo se pone una vez, en lo ya entregado por transferencia', ${valor};
      END IF;`;

/** La guardia de la baja: la de `cah18`, y con `conLiga` acepta ligar su transferencia. */
const guardiaDeLaBaja = (conLiga) => `
    CREATE OR REPLACE FUNCTION hr.savings_withdrawals_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    ${conLiga ? 'DECLARE v hr.savings_withdrawals%ROWTYPE;' : ''}
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah18: una liquidación no se borra, se cancela (folio %)', OLD.folio;
      END IF;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_entregar' THEN
          RAISE EXCEPTION 'cah18: una liquidación nace por entregar (folio %)', NEW.folio;
        END IF;
        RETURN NEW;
      END IF;
      IF OLD.status IN ('entregado', 'cancelado') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN${conLiga ? permitirLaLiga('baja') : ''}
        RAISE EXCEPTION 'cah18: la liquidación % está «%» y ya no cambia', OLD.folio, OLD.status;
      END IF;
      IF (NEW.tenant_id, NEW.folio, NEW.member_id, NEW.employee_code, NEW.left_on, NEW.created_at, NEW.created_by)
           IS DISTINCT FROM (OLD.tenant_id, OLD.folio, OLD.member_id, OLD.employee_code, OLD.left_on, OLD.created_at, OLD.created_by) THEN
        RAISE EXCEPTION 'cah18: de quién es la liquidación % no se edita', OLD.folio;
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status
         AND (OLD.status, NEW.status) NOT IN (('por_entregar', 'entregado'), ('por_entregar', 'cancelado')) THEN
        RAISE EXCEPTION 'cah18: la liquidación % no pasa de «%» a «%»', OLD.folio, OLD.status, NEW.status;
      END IF;${conLiga ? sinOtraLiga('la liquidación %', 'OLD.folio') : ''}
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`;

/** La guardia de lo de un socio en el cierre: la de `cah19`, y con `conLiga` acepta ligar su transferencia. */
const guardiaDelRenglon = (conLiga) => `
    CREATE OR REPLACE FUNCTION hr.savings_closing_lines_guardia() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    DECLARE v_estado text;${conLiga ? ' v hr.savings_closing_lines%ROWTYPE;' : ''}
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'cah19: lo de un socio en el cierre no se borra (%)', OLD.employee_code;
      END IF;
      SELECT status INTO v_estado FROM hr.savings_closings WHERE id = NEW.closing_id;
      IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'por_entregar' THEN
          RAISE EXCEPTION 'cah19: lo de un socio nace por entregar (%)', NEW.employee_code;
        END IF;
        IF v_estado IS DISTINCT FROM 'por_autorizar' THEN
          RAISE EXCEPTION 'cah19: el reparto se fija sólo al autorizar (el cierre está «%»)', v_estado;
        END IF;
        RETURN NEW;
      END IF;
      IF OLD.status = 'entregado' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN${conLiga ? permitirLaLiga('renglon') : ''}
        RAISE EXCEPTION 'cah19: lo de % ya se entregó y no cambia', OLD.employee_code;
      END IF;
      IF (NEW.tenant_id, NEW.closing_id, NEW.member_id, NEW.employee_code, NEW.savings_minor, NEW.share_minor, NEW.loan_id,
          NEW.loan_pending_minor, NEW.offset_minor, NEW.payout_minor, NEW.shortfall_minor, NEW.created_at, NEW.created_by)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.closing_id, OLD.member_id, OLD.employee_code, OLD.savings_minor, OLD.share_minor, OLD.loan_id,
          OLD.loan_pending_minor, OLD.offset_minor, OLD.payout_minor, OLD.shortfall_minor, OLD.created_at, OLD.created_by) THEN
        RAISE EXCEPTION 'cah19: lo que le toca a % en el cierre no se edita', OLD.employee_code;
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF (OLD.status, NEW.status) <> ('por_entregar', 'entregado') THEN
          RAISE EXCEPTION 'cah19: lo de % no pasa de «%» a «%»', OLD.employee_code, OLD.status, NEW.status;
        END IF;
        IF v_estado IS DISTINCT FROM 'regresado' THEN
          RAISE EXCEPTION 'cah19: se entrega cuando el fondo ya regresó el dinero (el cierre está «%»)', v_estado;
        END IF;
      END IF;${conLiga ? sinOtraLiga('%', 'OLD.employee_code') : ''}
      NEW.updated_at := now();
      RETURN NEW;
    END
    $fn$`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const t of TABLAS) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) throw new Error(`${TAG} falta hr.${t}: aplica antes cah18, cah19 y cah21`);
    for (const [col, tipo, comentario] of COLUMNAS) {
      if (!(await knex.schema.withSchema('hr').hasColumn(t, col))) {
        await knex.raw(`ALTER TABLE hr.${t} ADD COLUMN ${col} ${tipo}`);
      }
      // COMMENT no acepta parámetros: el texto va como literal, con sus comillas duplicadas.
      await knex.raw(`COMMENT ON COLUMN hr.${t}.${col} IS '${comentario.replace(/'/g, "''")}'`);
    }
    await knex.raw(`ALTER TABLE hr.${t} DROP CONSTRAINT IF EXISTS ${t}_liga_ck`);
    await knex.raw(`ALTER TABLE hr.${t} ADD CONSTRAINT ${t}_liga_ck CHECK (${LIGA_CK})`);
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_movimiento ON hr.${t} (tenant_id, bank_movement_id)
                      WHERE bank_movement_id IS NOT NULL`);
  }
  await knex.raw(guardiaDeLaBaja(true));
  await knex.raw(guardiaDelRenglon(true));
  console.log(`${TAG} la baja y lo de cada socio en el cierre se pueden ligar, una vez, al movimiento del banco`);
};

exports.down = async function down(knex) {
  for (const t of TABLAS) {
    if (!(await knex.schema.withSchema('hr').hasColumn(t, 'bank_movement_id'))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t} WHERE bank_movement_id IS NOT NULL`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} transferencia(s) ligadas al banco: no se deshace`);
  }
  // Las guardias vuelven a ser las de cah18 y cah19 antes de quitar las columnas que nombran.
  await knex.raw(guardiaDeLaBaja(false));
  await knex.raw(guardiaDelRenglon(false));
  for (const t of TABLAS) {
    await knex.raw(`DROP INDEX IF EXISTS hr.ux_${t}_movimiento`);
    await knex.raw(`ALTER TABLE hr.${t} DROP CONSTRAINT IF EXISTS ${t}_liga_ck`);
    for (const [col] of COLUMNAS) await knex.raw(`ALTER TABLE hr.${t} DROP COLUMN IF EXISTS ${col}`);
  }
};
