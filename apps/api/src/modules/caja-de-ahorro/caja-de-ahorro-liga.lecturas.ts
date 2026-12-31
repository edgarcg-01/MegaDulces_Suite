/**
 * `[CAH.1.8]` C2 — **Confirmar en el banco las transferencias de bajas y cierres**, y que un movimiento del
 * estado de cuenta atestigüe UNA sola cosa.
 *
 * El préstamo ya se confirmaba (`[CAH.1.4b]`, opción A de Edgar): se marca al transferir y se liga cuando
 * llega la descarga. La baja y lo de cada socio en el cierre se marcaban y nunca se confirmaban; aquí se
 * confirman con la MISMA regla (`revisarLigaDeTransferencia`) y en la MISMA bandeja de Entregar préstamos.
 *
 * ⛔ Lo que se cuida entre tablas: un movimiento del banco es la entrega de un préstamo, la transferencia
 * de una baja, la de un socio en el cierre, o el envío al fondo de una semana; nunca dos. Cada tabla lo
 * frena con su índice único; entre tablas, `movimientosUsados` lo dice y `formarseConElMovimiento` pone en
 * fila a quienes liguen el mismo movimiento (es el mismo candado que ya usaba el préstamo).
 *
 * El banco se lee de lo que Finanzas publica (`finance.bank_movements`), sin escribir en él.
 */
import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { CuentaDeLaEmpresaHttp, MovimientoDelBancoHttp, TransferenciaDeLiquidacionHttp } from '@megadulces/contracts';
import {
  esClaveDeLiquidacion, estadoDeLaLiga, revisarLigaDeTransferencia, ventanaDeLaTransferencia,
} from '@megadulces/hr';

/** El candado de un movimiento del banco: el préstamo, la baja, el cierre y el envío se forman en la misma fila. */
export const candadoDelMovimiento = (movimientoId: string): string => `cah:prestamo:movimiento:${movimientoId}`;

export async function formarseConElMovimiento(trx: Knex.Transaction, movimientoId: string): Promise<void> {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [candadoDelMovimiento(movimientoId)]);
}

/** Qué atestigua ya un movimiento: su clave (folio, `baja:…`, `cierre:…|…`, `envio:<sábado>`) y la frase. */
export interface UsoDelMovimiento { readonly clave: string; readonly enPalabras: string }

/** Cada movimiento del banco que ya atestigua algo de la caja de ahorro. No escribe. */
export async function movimientosUsados(trx: Knex.Transaction): Promise<Map<string, UsoDelMovimiento>> {
  const usados = new Map<string, UsoDelMovimiento>();
  const { rows } = await trx.raw(
    `SELECT l.bank_movement_id::text AS mov, l.folio AS clave, 'la entrega del préstamo ' || l.folio AS frase
       FROM hr.savings_loans l WHERE l.bank_movement_id IS NOT NULL
     UNION ALL
     SELECT w.bank_movement_id::text, 'baja:' || w.folio, 'la transferencia de la baja ' || w.folio
       FROM hr.savings_withdrawals w WHERE w.bank_movement_id IS NOT NULL
     UNION ALL
     SELECT r.bank_movement_id::text, 'cierre:' || c.folio || '|' || r.employee_code,
            'la transferencia de lo de ' || r.employee_name || ' en el cierre ' || c.folio
       FROM hr.savings_closing_lines r JOIN hr.savings_closings c ON c.id = r.closing_id
      WHERE r.bank_movement_id IS NOT NULL
     UNION ALL
     SELECT e.meta->>'movimiento', 'envio:' || split_part(e.event_ref, ':', 3),
            'el envío al fondo de la semana del ' || split_part(e.event_ref, ':', 3)
       FROM cashbook.entries e
      WHERE e.event_kind = 'envio_fondo_ahorro' AND e.reverses_entry_id IS NULL AND coalesce(e.meta->>'movimiento', '') <> ''
        AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)`);
  for (const r of rows as { mov: string; clave: string; frase: string }[]) usados.set(r.mov, { clave: r.clave, enPalabras: r.frase });
  return usados;
}

/** Lo que dice si un movimiento ya atestigua algo que NO es el envío al fondo (el envío lo cuida su propio acto). */
export function usoQueNoEsEnvio(uso: UsoDelMovimiento | undefined): UsoDelMovimiento | null {
  return uso && !uso.clave.startsWith('envio:') ? uso : null;
}

const SELECT_MOVIMIENTO = `
  SELECT m.id::text AS id, m.bank_account_id::text AS cuenta_id, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha,
         coalesce(m.concept, '') AS concepto,
         round(coalesce(m.amount_out, 0) * 100)::bigint::text AS salida,
         round(coalesce(m.amount_in, 0) * 100)::bigint::text AS entrada
    FROM finance.bank_movements m
   WHERE m.deleted_at IS NULL AND m.tenant_id = current_setting('app.tenant_id', true)::uuid`;

interface FilaMovimiento { id: string; cuenta_id: string; fecha: string; concepto: string; salida: string; entrada: string }
const aMovimiento = (m: FilaMovimiento): MovimientoDelBancoHttp =>
  ({ movimientoId: m.id, fecha: m.fecha, concepto: m.concepto, centavos: m.salida });

const NOMBRE = (u: string) => `coalesce(nullif(btrim(${u}.nombre), ''), ${u}.username)`;

/** Una baja o lo de un socio en el cierre, entregado por transferencia, con lo que hace falta para ligarlo. */
interface FilaTransferencia {
  clave: string; tipo: 'baja' | 'cierre'; folio: string; employee_code: string; employee_name: string; importe: string;
  status: string; delivery_method: string | null; transfer_account_id: string | null; transfer_account_name: string | null;
  transfer_reference: string | null; delivered_at: Date | string | null; delivered_by_name: string | null;
  desde_el: Date | string | null; bank_movement_id: string | null; bank_linked_by_name: string | null; bank_linked_at: Date | string | null;
}

/** Desde cuándo pudo salir el dinero: la baja, desde que se registró; el cierre, desde que el fondo regresó el dinero. */
const SELECT_TRANSFERENCIAS = `
  SELECT 'baja:' || w.folio AS clave, 'baja' AS tipo, w.folio, w.employee_code, w.employee_name, w.payout_minor::text AS importe,
         w.status, w.delivery_method, w.transfer_account_id::text AS transfer_account_id,
         coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS transfer_account_name, w.transfer_reference,
         w.delivered_at, ${NOMBRE('ud')} AS delivered_by_name, w.created_at AS desde_el,
         w.bank_movement_id::text AS bank_movement_id, ${NOMBRE('ul')} AS bank_linked_by_name, w.bank_linked_at
    FROM hr.savings_withdrawals w
    LEFT JOIN finance.bank_accounts ba ON ba.id = w.transfer_account_id
    LEFT JOIN identity.users ud ON ud.id = w.delivered_by
    LEFT JOIN identity.users ul ON ul.id = w.bank_linked_by
   WHERE w.delivery_method = 'transferencia' AND w.status = 'entregado'
  UNION ALL
  SELECT 'cierre:' || c.folio || '|' || r.employee_code, 'cierre', c.folio, r.employee_code, r.employee_name, r.payout_minor::text,
         r.status, r.delivery_method, r.transfer_account_id::text,
         coalesce(ba.alias, ba.bank || ' ' || ba.account_label), r.transfer_reference,
         r.delivered_at, ${NOMBRE('ud')}, c.returned_at,
         r.bank_movement_id::text, ${NOMBRE('ul')}, r.bank_linked_at
    FROM hr.savings_closing_lines r
    JOIN hr.savings_closings c ON c.id = r.closing_id
    LEFT JOIN finance.bank_accounts ba ON ba.id = r.transfer_account_id
    LEFT JOIN identity.users ud ON ud.id = r.delivered_by
    LEFT JOIN identity.users ul ON ul.id = r.bank_linked_by
   WHERE r.delivery_method = 'transferencia' AND r.status = 'entregado'`;

const iso = (x: Date | string | null): string | null => (x === null ? null : new Date(x).toISOString());

/** La frase de qué es: «la baja BCA-1» o «lo de Ana Ruiz en el cierre CCA-1». */
const enPalabras = (f: Pick<FilaTransferencia, 'tipo' | 'folio' | 'employee_name'>): string =>
  f.tipo === 'baja' ? `la baja ${f.folio}` : `lo de ${f.employee_name} en el cierre ${f.folio}`;

/**
 * Las transferencias de bajas y cierres sin confirmar (de la más vieja a la más nueva) y las confirmadas en
 * los últimos `dias` días (de la más nueva a la más vieja), cada una con su liga o los movimientos que la
 * pueden ser. No escribe.
 */
export async function transferenciasDeLiquidaciones(
  trx: Knex.Transaction, cuentas: readonly CuentaDeLaEmpresaHttp[], dias: number,
): Promise<{ sinConfirmar: TransferenciaDeLiquidacionHttp[]; confirmadas: TransferenciaDeLiquidacionHttp[] }> {
  const { rows } = await trx.raw(
    `SELECT * FROM (${SELECT_TRANSFERENCIAS}) t
      WHERE t.bank_movement_id IS NULL OR t.delivered_at > now() - make_interval(days => ?)
      ORDER BY t.delivered_at, t.clave`, [dias]);
  const filas = rows as FilaTransferencia[];
  const usados = await movimientosUsados(trx);
  const ligados = filas.map((f) => f.bank_movement_id).filter((x): x is string => !!x);
  const porId = new Map<string, FilaMovimiento>();
  if (ligados.length) {
    const { rows: ms } = await trx.raw(`${SELECT_MOVIMIENTO} AND m.id::text = ANY(?::text[])`, [ligados]);
    for (const m of ms as FilaMovimiento[]) porId.set(m.id, m);
  }
  const out: TransferenciaDeLiquidacionHttp[] = [];
  for (const f of filas) {
    const desdeEl = new Date((f.desde_el ?? f.delivered_at) as Date | string);
    const entregadoEl = new Date(f.delivered_at as Date | string);
    const ventana = ventanaDeLaTransferencia({ autorizadoEl: desdeEl, entregadoEl });
    const hasta = cuentas.find((c) => c.id === f.transfer_account_id)?.estadoDeCuentaHasta ?? null;
    let candidatos: MovimientoDelBancoHttp[] = [];
    if (!f.bank_movement_id && f.transfer_account_id) {
      const { rows: ms } = await trx.raw(
        `${SELECT_MOVIMIENTO} AND m.bank_account_id = ?::uuid
            AND round(coalesce(m.amount_out, 0) * 100)::bigint = ?::bigint AND coalesce(m.amount_in, 0) = 0
            AND m.movement_date BETWEEN ?::date AND ?::date
          ORDER BY m.movement_date, m.id`,
        [f.transfer_account_id, f.importe, ventana.desde, ventana.hasta]);
      candidatos = (ms as FilaMovimiento[]).filter((m) => !usados.has(m.id)).map(aMovimiento);
    }
    const ligado = f.bank_movement_id ? porId.get(f.bank_movement_id) : undefined;
    out.push({
      clave: f.clave, tipo: f.tipo, folio: f.folio, employeeCode: f.employee_code, nombre: f.employee_name,
      importeMinor: f.importe, entregadoEl: entregadoEl.toISOString(), entregadoPor: f.delivered_by_name ?? null,
      cuentaId: f.transfer_account_id, cuentaNombre: f.transfer_account_name ?? null, referencia: f.transfer_reference,
      liga: estadoDeLaLiga({ ligado: !!f.bank_movement_id, autorizadoEl: desdeEl, entregadoEl, estadoDeCuentaHasta: hasta, candidatos: candidatos.length }),
      ventana, estadoDeCuentaHasta: hasta,
      movimiento: ligado ? aMovimiento(ligado) : null,
      ligadoPor: f.bank_linked_by_name ?? null, ligadoEl: iso(f.bank_linked_at),
      candidatos,
    });
  }
  return {
    sinConfirmar: out.filter((x) => x.liga !== 'ligada'),
    confirmadas: out.filter((x) => x.liga === 'ligada').reverse(),
  };
}

/**
 * Liga la transferencia de una baja o de un socio en el cierre con el movimiento que escogió Tesorería.
 * Toma el candado del movimiento, revisa con la regla común y escribe sólo la liga (la guardia `cah22`
 * no deja cambiar nada más de lo entregado). Devuelve la frase de lo hecho.
 */
export async function ligarTransferenciaDeLiquidacion(
  trx: Knex.Transaction, clave: string, movimientoId: string, quien: string,
): Promise<string> {
  if (!esClaveDeLiquidacion(clave)) {
    throw new UnprocessableEntityException({ codigo: 'clave_invalida', mensaje: 'Eso no es una baja ni lo de un socio en un cierre.' });
  }
  await formarseConElMovimiento(trx, movimientoId);
  const esBaja = clave.startsWith('baja:');
  const folio = esBaja ? clave.slice(5) : clave.slice(7, clave.indexOf('|'));
  const empleado = esBaja ? null : clave.slice(clave.indexOf('|') + 1);
  // La fila, bloqueada: dos personas que liguen la misma transferencia se forman en fila.
  const { rows: base } = esBaja
    ? await trx.raw(`SELECT status, delivery_method, employee_name FROM hr.savings_withdrawals WHERE folio = ? FOR UPDATE`, [folio])
    : await trx.raw(
      `SELECT r.status, r.delivery_method, r.employee_name FROM hr.savings_closing_lines r JOIN hr.savings_closings c ON c.id = r.closing_id
        WHERE c.folio = ? AND r.employee_code = ? FOR UPDATE OF r`, [folio, empleado]);
  const b = base[0] as { status: string; delivery_method: string | null; employee_name: string } | undefined;
  if (!b) {
    throw new NotFoundException(esBaja
      ? { codigo: 'sin_baja', mensaje: `No hay una baja ${folio}.` }
      : { codigo: 'sin_cierre', mensaje: `No hay nada del empleado ${empleado} en el cierre ${folio}.` });
  }
  const { rows: ts } = await trx.raw(`SELECT * FROM (${SELECT_TRANSFERENCIAS}) t WHERE t.clave = ?`, [clave]);
  const t = ts[0] as FilaTransferencia | undefined;
  const { rows: ms } = await trx.raw(`${SELECT_MOVIMIENTO} AND m.id = ?::uuid`, [movimientoId]);
  const m = ms[0] as FilaMovimiento | undefined;
  if (!m) throw new UnprocessableEntityException({ codigo: 'movimiento_no_existe', mensaje: 'Ese movimiento no está en el estado de cuenta.' });
  const uso = (await movimientosUsados(trx)).get(m.id) ?? null;
  const nombre = enPalabras({ tipo: esBaja ? 'baja' : 'cierre', folio, employee_name: b.employee_name });
  const r = revisarLigaDeTransferencia(
    {
      clave, enPalabras: nombre, entregada: b.status === 'entregado', medio: b.delivery_method,
      cuentaId: t?.transfer_account_id ?? null, importeMinor: BigInt(t?.importe ?? '0'),
      desdeEl: t ? new Date((t.desde_el ?? t.delivered_at) as Date | string) : null,
      entregadoEl: t?.delivered_at ? new Date(t.delivered_at) : null, movimientoLigado: t?.bank_movement_id ?? null,
    },
    { id: m.id, cuentaId: m.cuenta_id, fecha: m.fecha, salidaMinor: BigInt(m.salida), entradaMinor: BigInt(m.entrada), usadoPor: uso },
  );
  if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
  if (esBaja) {
    await trx.raw(
      `UPDATE hr.savings_withdrawals SET bank_movement_id = ?::uuid, bank_linked_by = ?, bank_linked_at = now(), updated_by = ?
        WHERE folio = ? AND status = 'entregado' AND bank_movement_id IS NULL`, [m.id, quien, quien, folio]);
  } else {
    await trx.raw(
      `UPDATE hr.savings_closing_lines r SET bank_movement_id = ?::uuid, bank_linked_by = ?, bank_linked_at = now(), updated_by = ?
         FROM hr.savings_closings c
        WHERE c.id = r.closing_id AND c.folio = ? AND r.employee_code = ? AND r.status = 'entregado' AND r.bank_movement_id IS NULL`,
      [m.id, quien, quien, folio, empleado]);
  }
  return `La transferencia de ${nombre} quedó confirmada con el movimiento del ${m.fecha}.`;
}
