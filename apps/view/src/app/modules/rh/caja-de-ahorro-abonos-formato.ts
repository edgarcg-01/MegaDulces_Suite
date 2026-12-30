import type { BandejaDeAbonosHttp, DescuentoDeLaSemanaHttp, PrestamoEnCobroHttp, SemanaDeAbonoHttp } from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';
import type { MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAH.1.4d]` Lo que la pantalla «Cobro de préstamos» calcula sin red: en qué va cada préstamo, qué
 * dice cada semana del recibo, la tira de cifras y las semanas vecinas. El servidor revisa todo otra
 * vez al saldar: aquí se previene el clic inútil, no se decide.
 */

/** El sábado `n` semanas antes o después de otro, sin pasar por la zona del navegador. */
export function semanaMas(sabado: string, n: number): string {
  const [a, m, d] = sabado.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + 7 * n)).toISOString().slice(0, 10);
}

export type TonoDelCobro = 'saldar' | 'atraso' | 'conflicto' | 'al_corriente';

/** En qué va un préstamo, en una frase, con su tono y si ya se puede dar por saldado. */
export function cobroEnPalabras(p: PrestamoEnCobroHttp): { texto: string; tono: TonoDelCobro; puedeSaldar: boolean } {
  if (p.saldadoEnLaSemana) {
    const demas = BigInt(p.sobrepagoMinor) > 0n ? ` Cobró ${pesos(p.sobrepagoMinor)} de más: avisa a Nóminas que deje de descontar.` : '';
    return { texto: `El recibo de la semana del ${fechaLarga(p.saldadoEnLaSemana)} completó el total.${demas}`, tono: 'saldar', puedeSaldar: true };
  }
  if (p.semanasConConflicto > 0) {
    const n = p.semanasConConflicto;
    return { texto: `${n === 1 ? 'Una semana del recibo trae' : `${n} semanas del recibo traen`} dos importes distintos: no se cuenta hasta que Nóminas lo aclare.`, tono: 'conflicto', puedeSaldar: false };
  }
  if (BigInt(p.atrasoMinor) > 0n) {
    return { texto: `El recibo dejó de cobrar ${pesos(p.atrasoMinor)} de lo que el calendario esperaba. Revísalo con Nóminas.`, tono: 'atraso', puedeSaldar: false };
  }
  return {
    texto: p.proximoAbono ? `Al corriente. Sigue el abono ${p.proximoAbono.n} de ${p.semanas}, la semana del ${fechaLarga(p.proximoAbono.sabado)}.` : 'Al corriente.',
    tono: 'al_corriente', puedeSaldar: false,
  };
}

/** Lo que dice una semana del recibo contra el calendario. */
export function semanaEnPalabras(s: SemanaDeAbonoHttp): string {
  switch (s.senal) {
    case 'completo': return 'Cobrado completo';
    case 'no_cobrado': return 'El recibo no lo cobró';
    case 'de_menos': return `Cobró ${pesos(s.cobradoMinor)} de ${pesos(s.esperadoMinor)}`;
    case 'de_mas': return `Cobró ${pesos(s.cobradoMinor)}, más de los ${pesos(s.esperadoMinor)} del calendario`;
    case 'fuera_de_calendario': return `Cobró ${pesos(s.cobradoMinor)} en una semana sin abono`;
    case 'conflicto': return `El recibo trae dos importes: ${s.conflicto ?? 'sin detalle'}`;
    case 'sin_dato': return 'El recibo todavía no llega';
  }
}

/** Lo que se captura en la nómina de la semana, sumado en centavos. */
export function sumaDeDescuentos(lista: readonly DescuentoDeLaSemanaHttp[]): string {
  return lista.reduce((s, d) => s + BigInt(d.importeMinor), 0n).toString();
}

/** Suma en centavos de un campo de los préstamos que se cobran. */
export function sumaDe(lista: readonly PrestamoEnCobroHttp[], campo: 'totalMinor' | 'abonadoMinor' | 'pendienteMinor' | 'atrasoMinor'): string {
  return lista.reduce((s, p) => s + BigInt(p[campo]), 0n).toString();
}

/**
 * La tira de arriba, con el MISMO criterio que la frase de cada fila (`cobroEnPalabras`): lo que ya se
 * puede saldar, lo atrasado, lo que trae dos importes en el recibo (no es atraso: está por aclarar) y lo
 * cobrado de más, también en lo ya saldado. Todo de hoy: la semana de las flechas no cambia la tira.
 */
export function cifrasDeAbonos(b: BandejaDeAbonosHttp | null): MetricStripItem[] {
  if (!b) return [];
  const tono = (p: PrestamoEnCobroHttp) => cobroEnPalabras(p).tono;
  const saldables = b.enCobro.filter((p) => tono(p) === 'saldar').length;
  const atrasados = b.enCobro.filter((p) => tono(p) === 'atraso');
  const porAclarar = b.enCobro.filter((p) => tono(p) === 'conflicto').length;
  const demas = [...b.enCobro, ...b.saldados].filter((p) => BigInt(p.sobrepagoMinor) > 0n);
  return [
    { label: 'Se pueden dar por saldados', value: saldables, format: 'number',
      sub: saldables ? 'el recibo ya cubrió su total' : 'ninguno todavía' },
    { label: 'Atrasados', value: atrasados.length, format: 'number', tone: atrasados.length ? 'bad' : 'default',
      sub: atrasados.length ? `${pesos(sumaDe(atrasados, 'atrasoMinor'))} sin cobrar` : 'todos al corriente' },
    { label: 'Por aclarar con Nóminas', value: porAclarar, format: 'number', tone: porAclarar ? 'warn' : 'default',
      sub: porAclarar ? 'el recibo trae dos importes' : 'ninguno' },
    { label: 'Cobrado de más', value: demas.length, format: 'number', tone: demas.length ? 'warn' : 'default',
      sub: demas.length ? `${pesos(demas.reduce((s, p) => s + BigInt(p.sobrepagoMinor), 0n).toString())} cobrados de más` : 'ninguno' },
  ];
}

/** Hasta dónde llega el recibo, en una frase: lo que pasa después se lee «el recibo todavía no llega». */
export function hastaDondeLlegaElRecibo(b: BandejaDeAbonosHttp): string {
  return b.ultimaSemanaConDato
    ? `El recibo de nómina llega hasta la semana del ${fechaLarga(b.ultimaSemanaConDato)}.`
    : 'Todavía no llega ningún recibo de nómina con caja de ahorro.';
}
