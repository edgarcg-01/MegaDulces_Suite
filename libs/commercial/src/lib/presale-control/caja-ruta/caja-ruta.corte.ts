/**
 * `[MCP.71] F2b` — **El corte del turno de la caja de la ruta, antes de hacerlo.** Capa C1, puro. Anexo TK §22.
 *
 * Lo esperado se arma como lo arma el programa de corte de Kepler (copia de `PV_corte_caja.kpl`, nov-2025, §22.1):
 *  · suma los tickets `U-D-10` del turno (`kdm1.c80` = la apertura) por forma de pago: `c83` efectivo, `c84` tarjeta de
 *    crédito, `c85` tarjeta de débito, `c86` cheque, `c87` transferencia, `c88` nota de crédito;
 *  · al efectivo le suma el monto inicial (`c9`, hoy siempre 0) y NO le resta los retiros: lo real es lo retirado más lo
 *    que quedó en el cajón.
 * Lo contado es el conteo ciego de la cajera en Arqueo, que no distingue crédito de débito: la tarjeta se compara junta.
 * El cuadre del efectivo es el del Arqueo (`cuadreTurno`): copiarlo es como nacieron sus tres versiones (SM.35).
 *
 * El fondo va aparte (D-71.7): Kepler no lo espera y la cajera lo aparta antes de contar.
 * Lo que quedaría en el `U-D-23` es lo contado menos las notas de crédito del turno (363 de 363, §19.1).
 */
import { cuadreTurno } from '@megadulces/platform-core';
import type { PresaleRegisterCut, PresaleRegisterCutLine } from '@megadulces/contracts';

/** Lo que dice Kepler del turno, en vivo. */
export interface TurnoParaCorte {
  /** `c9`. */
  montoInicial: number;
  /** `c48`: lo que se retiró del cajón durante el turno. */
  retirado: number;
  tickets: {
    n: number;
    total: number;
    /** Tickets cuyas formas de pago no suman su total: Kepler los suma igual por forma. */
    sinForma: number;
    /** Cancelados con importe: el programa de corte (copia de nov-2025) no los descarta. */
    cancelados: number;
    efectivo: number;
    credito: number;
    debito: number;
    cheque: number;
    transferencia: number;
    nota: number;
  };
  notas: { n: number; total: number };
}

/** El conteo de cierre de la cajera en Arqueo, y lo que contó de sus retiros. */
export interface ConteoDeCierre {
  capturado: string;
  quien: string | null;
  /** Lo contado en el cajón, por denominación. */
  cajon: number;
  /** La suma de los conteos de retiro del turno. */
  retiros: number;
  /** Lo que declaró por medio. Ausente = no lo declaró. */
  medios: { tarjeta?: number | null; transferencia?: number | null; cheques?: number | null };
}

export type CorteCalculado = Pick<
  PresaleRegisterCut, 'tickets' | 'lines' | 'withdrawals' | 'credit_notes' | 'count' | 'verdict' | 'kepler_cut_amount'
>;

/** A dos decimales, y sin «-0»: un cuadre exacto se leería «-$0.00». */
const r2 = (n: number): number => Math.round(n * 100) / 100 || 0;
const declarado = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(Number(v)) ? null : r2(Number(v)));

function renglon(form: PresaleRegisterCutLine['form'], esperado: number, contado: number | null): PresaleRegisterCutLine {
  const expected = r2(esperado);
  return { form, expected, counted: contado, difference: contado == null ? null : r2(contado - expected) };
}

export const SIN_CONTEO = 'Pide a la cajera que cuente su caja en Arqueo';
export const SIN_TICKETS = 'Kepler no contestó por los tickets del turno: vuelve a preguntar';

/** El corte, armado. `kepler` null = Kepler no contestó: no se inventa ningún esperado. */
export function corteDelTurno(kepler: TurnoParaCorte | null, conteo: ConteoDeCierre | null): CorteCalculado {
  const count = conteo ? { captured_at: conteo.capturado, captured_by: conteo.quien, drawer: r2(conteo.cajon) } : null;
  if (!kepler) {
    return {
      tickets: null, lines: [], withdrawals: null, credit_notes: null, count, kepler_cut_amount: null,
      verdict: { measured: false, difference: null, reason: SIN_TICKETS },
    };
  }
  const t = kepler.tickets;
  const efectivoEsperado = r2(kepler.montoInicial + t.efectivo);
  // El mismo cuadre que el Arqueo: retiros contados, los que salieron sin contarse (palabra de Kepler) y el cajón.
  const c = cuadreTurno(
    { efectivo_esperado: efectivoEsperado, efectivo_retirado: kepler.retirado },
    { cajonContado: conteo ? conteo.cajon : null, retirosContados: conteo?.retiros ?? 0 },
  );
  const m = conteo?.medios ?? {};
  const lines: PresaleRegisterCutLine[] = [renglon('cash', efectivoEsperado, c.contado_total)];
  const otra = (form: PresaleRegisterCutLine['form'], esperado: number, dicho: number | null): void => {
    if (r2(esperado) !== 0 || dicho != null) lines.push(renglon(form, esperado, conteo ? dicho : null));
  };
  otra('card', t.credito + t.debito, declarado(m.tarjeta));
  otra('transfer', t.transferencia, declarado(m.transferencia));
  otra('check', t.cheque, declarado(m.cheques));
  // La nota de crédito dentro del ticket no se cuenta: se compara contra sí misma para que se vea, sin diferencia.
  if (r2(t.nota) !== 0) lines.push({ form: 'credit_note', expected: r2(t.nota), counted: null, difference: null });

  const sinEsperado = efectivoEsperado <= 0;
  const reason = !conteo ? SIN_CONTEO : sinEsperado ? 'El turno no tiene efectivo esperado: no hay contra qué comparar' : null;
  // `cuadreTurno.diff` es esperado − contado (positivo = falta); aquí se dice como lo ve la encargada: contado − esperado.
  const difference = reason || c.diff == null ? null : r2(-c.diff);
  // Lo que Kepler pondría en el U-D-23: lo contado por forma menos las notas del turno. Sin conteo no hay contado.
  const contados = lines.filter((l) => l.form !== 'credit_note').map((l) => l.counted);
  const kepler_cut_amount = !conteo || contados.some((x) => x == null)
    ? null
    : r2((contados as number[]).reduce((a, b) => a + b, 0) - kepler.notas.total);
  return {
    tickets: { count: t.n, total: r2(t.total), without_form: t.sinForma, cancelled: t.cancelados },
    lines,
    withdrawals: { kepler: r2(kepler.retirado), counted: r2(conteo?.retiros ?? 0), unverified: c.retiros_sin_verificar },
    credit_notes: { count: kepler.notas.n, total: r2(kepler.notas.total) },
    count,
    verdict: { measured: difference != null, difference, reason },
    kepler_cut_amount,
  };
}

/** Qué hacer para cortar. El corte se escribe en Kepler (D-71.10): se dice qué hacer, no lo que la Suite no hace. */
export function motivosParaCortar(corte: CorteCalculado): string[] {
  const m = ['Haz el corte en Kepler'];
  if (!corte.count && corte.tickets) m.push(SIN_CONTEO);
  if (corte.tickets?.cancelled) m.push(`${corte.tickets.cancelled} ticket(s) cancelados del turno conservan su importe: revisa en Kepler si el corte los suma`);
  if (corte.tickets?.without_form) m.push(`${corte.tickets.without_form} ticket(s) del turno no dicen con qué se pagó todo su importe: corrígelos en Kepler antes de cortar`);
  return m;
}
