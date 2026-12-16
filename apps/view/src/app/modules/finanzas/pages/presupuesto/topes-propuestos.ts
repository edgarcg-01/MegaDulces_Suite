import type { CapacityProposal } from '@megadulces/contracts';

/** `[PU.22]` Qué se va a escribir al confirmar los topes propuestos. Puro y probado aparte. */

export interface RepartoDeTopes {
  /** Los días que se mandan a confirmar, con su importe. */
  escribir: { date: string; amount: number }[];
  /** Los que ya tienen tope: se quedan igual salvo que la persona pida cambiarlos. */
  conTope: number;
  /** Los que ya pasaron a Pagos: ésos no se cambian nunca. */
  enPagos: number;
  total: number;
}

export function repartoDeTopes(p: CapacityProposal | null, cambiarLosQueTienen: boolean): RepartoDeTopes {
  const abiertos = (p?.items ?? []).filter((i) => !i.bloqueado);
  const tiene = (i: { tope_actual?: number | null }) => i.tope_actual !== null && i.tope_actual !== undefined;
  const escribir = abiertos.filter((i) => cambiarLosQueTienen || !tiene(i)).map((i) => ({ date: i.date, amount: i.amount }));
  return {
    escribir,
    conTope: abiertos.filter(tiene).length,
    enPagos: (p?.items.length ?? 0) - abiertos.length,
    total: escribir.reduce((s, i) => s + Math.round(Number(i.amount) * 100), 0) / 100,
  };
}

/** Lo que se lee junto al botón. Aparte para que «1 día» no salga «1 días». */
export function textosDelReparto(r: RepartoDeTopes, cambiarLosQueTienen: boolean): { boton: string; casilla: string | null; nota: string } {
  const dias = (n: number) => (n === 1 ? '1 día' : `${n} días`);
  const nota: string[] = [];
  if (!r.escribir.length) nota.push('No hay días por confirmar en este rango.');
  if (r.conTope && !cambiarLosQueTienen) nota.push(r.conTope === 1 ? '1 día ya tiene tope y no cambia.' : `${r.conTope} días ya tienen tope y no cambian.`);
  if (r.enPagos) nota.push(r.enPagos === 1 ? '1 día ya está en Pagos y no cambia.' : `${r.enPagos} días ya están en Pagos y no cambian.`);
  return {
    boton: r.escribir.length ? `Confirmar topes de ${dias(r.escribir.length)}` : 'Confirmar topes',
    casilla: !r.conTope ? null : r.conTope === 1 ? 'Cambiar también el día que ya tiene tope' : `Cambiar también los ${r.conTope} días que ya tienen tope`,
    nota: nota.join(' '),
  };
}

/** El rango que trae la liga de Ingresos (`?from=…&to=…`). Si falta uno, no es fecha o va al revés, no hay rango. */
export function rangoDeLaUrl(q: { get(k: string): string | null }): { from: string; to: string } | null {
  const [from, to] = [q.get('from') ?? '', q.get('to') ?? ''];
  const esFecha = (f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`));
  return esFecha(from) && esFecha(to) && from <= to ? { from, to } : null;
}
