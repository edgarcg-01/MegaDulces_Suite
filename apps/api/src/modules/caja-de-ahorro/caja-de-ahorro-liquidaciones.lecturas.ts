/**
 * `[CAH.1.7]` C2 — **Las bajas y lo de cada socio en un cierre que se pueden entregar en efectivo.** No escribe.
 *
 * Edgar (2026-12-29): a quien no cobra su nómina por banco se le entrega en efectivo desde la caja de la
 * caja de ahorro, la MISMA que entrega préstamos (aparte de Caja General). La caja necesita saber qué se
 * puede cubrir con un cheque y qué ya tiene su efectivo adentro; esto lo dice, con la frase de por qué
 * no se puede todavía. Las reglas de quién y cuándo son las de cada acto: la baja (`liquidacionEnVivo`)
 * y el renglón del cierre (`porQueNoSeEntregaElRenglon`, que también usa el cierre al entregar).
 */
import type { Knex } from 'knex';
import type { LiquidacionParaLaCajaHttp } from '@megadulces/contracts';
import { claveDeBaja, claveDeCierre } from '@megadulces/hr';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { NO_ENTREGA_QUIEN_REGISTRO_LA_BAJA, SELECT_BAJA, liquidacionEnVivo, type FilaBaja } from './caja-de-ahorro-baja.en-vivo';
import type { ConEfectivo } from './caja-de-ahorro-prestamo-efectivo.lecturas';

const pesos = (c: bigint): string => {
  const n = c < 0n ? -c : c;
  return `${c < 0n ? '-' : ''}$${(n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(n % 100n).toString().padStart(2, '0')}`;
};

/** Por qué no se entrega todavía lo de un socio en un cierre: el código para el acto y la frase. */
export function porQueNoSeEntregaElRenglon(x: {
  estadoDelCierre: string; autorizadoPor: string | null; quien: string | null;
  prestamo: { folio: string; pendienteMinor: bigint; compensadoMinor: bigint } | null;
}): { codigo: 'sin_regreso' | 'misma_persona' | 'prestamo_cambio'; mensaje: string } | null {
  if (x.estadoDelCierre !== 'regresado') {
    return { codigo: 'sin_regreso', mensaje: 'Primero se registra el regreso del fondo: sin él la empresa no tiene el dinero que se entrega.' };
  }
  if (x.autorizadoPor && x.autorizadoPor === x.quien) {
    return { codigo: 'misma_persona', mensaje: 'Tú autorizaste este cierre: la entrega la hace otra persona de Tesorería.' };
  }
  // Si su préstamo recibió abonos después de autorizar, cobrarle lo fijado sería cobrarle de más.
  if (x.prestamo && x.prestamo.compensadoMinor > 0n && x.prestamo.pendienteMinor < x.prestamo.compensadoMinor) {
    return {
      codigo: 'prestamo_cambio',
      mensaje: `El préstamo ${x.prestamo.folio} hoy debe ${pesos(x.prestamo.pendienteMinor)} y el cierre le cobraría ${pesos(x.prestamo.compensadoMinor)}: `
        + 'recibió abonos después de autorizar. Avisa a Sistemas antes de entregar.',
    };
  }
  return null;
}

/** Si su efectivo está en la caja por otro importe, no se entrega con ese efectivo: se regresa y se cobra otro cheque. */
function importeDistinto(adentro: ConEfectivo | undefined, hoy: bigint): string | null {
  if (!adentro || adentro.principalMinor === hoy) return null;
  return `El cheque cubrió ${pesos(adentro.principalMinor)} y hoy se entregan ${pesos(hoy)}: regresa ese efectivo al banco y cobra otro cheque por lo que es.`;
}

/**
 * Las bajas por entregar con dinero que entregar, y lo de cada socio en un cierre autorizado: lo que la caja
 * puede cubrir con un cheque (si no tiene ya su efectivo) o entregar (si lo tiene).
 */
export async function liquidacionesParaLaCaja(
  trx: Knex.Transaction, abonos: CajaDeAhorroPrestamoAbonosService, quien: string | null, conEf: readonly ConEfectivo[],
): Promise<LiquidacionParaLaCajaHttp[]> {
  const adentro = new Map(conEf.map((c) => [c.folio, c]));
  const fuera: LiquidacionParaLaCajaHttp[] = [];

  const { rows: bajas } = await trx.raw(`${SELECT_BAJA} WHERE w.status = 'por_entregar' ORDER BY w.left_on, w.folio`);
  for (const f of bajas as FilaBaja[]) {
    const v = await liquidacionEnVivo(trx, abonos, f, false);
    const importe = v.liquidacion?.aEntregarMinor ?? null;
    if (importe === 0n) continue;   // no se le entrega dinero: no pasa por la caja
    const clave = claveDeBaja(f.folio);
    const razon = v.bloqueo?.razon
      ?? (importe === null ? 'No se puede calcular su liquidación todavía: revísala en Bajas.' : null)
      ?? (f.created_by && f.created_by === quien ? NO_ENTREGA_QUIEN_REGISTRO_LA_BAJA : null)
      ?? importeDistinto(adentro.get(clave), importe as bigint);
    fuera.push({
      clave, tipo: 'baja', folio: f.folio, employeeCode: f.employee_code, nombre: f.employee_name,
      importeMinor: (importe ?? 0n).toString(), razon, conEfectivo: adentro.has(clave),
    });
  }

  const { rows: renglones } = await trx.raw(
    `SELECT c.folio, c.status AS estado_del_cierre, c.authorized_by::text AS autorizado_por,
            r.employee_code, r.employee_name, r.payout_minor::text AS payout, r.offset_minor::text AS offset_minor, l.folio AS loan_folio
       FROM hr.savings_closing_lines r
       JOIN hr.savings_closings c ON c.id = r.closing_id
       LEFT JOIN hr.savings_loans l ON l.id = r.loan_id
      WHERE c.status IN ('autorizado', 'regresado') AND r.status = 'por_entregar' AND r.payout_minor > 0
      ORDER BY c.folio, r.employee_name`);
  for (const r of renglones as {
    folio: string; estado_del_cierre: string; autorizado_por: string | null; employee_code: string; employee_name: string;
    payout: string; offset_minor: string; loan_folio: string | null;
  }[]) {
    const compensado = BigInt(r.offset_minor);
    let prestamo: { folio: string; pendienteMinor: bigint; compensadoMinor: bigint } | null = null;
    if (r.loan_folio && compensado > 0n) {
      const cobro = (await abonos.cobrosDe(trx, r.employee_code)).find((x) => x.f.folio === r.loan_folio);
      prestamo = { folio: r.loan_folio, pendienteMinor: cobro ? cobro.c.estado.pendienteMinor : 0n, compensadoMinor: compensado };
    }
    const clave = claveDeCierre(r.folio, r.employee_code);
    const importe = BigInt(r.payout);
    const razon = porQueNoSeEntregaElRenglon({ estadoDelCierre: r.estado_del_cierre, autorizadoPor: r.autorizado_por, quien, prestamo })?.mensaje
      ?? importeDistinto(adentro.get(clave), importe);
    fuera.push({
      clave, tipo: 'cierre', folio: r.folio, employeeCode: r.employee_code, nombre: r.employee_name,
      importeMinor: importe.toString(), razon, conEfectivo: adentro.has(clave),
    });
  }
  return fuera;
}
