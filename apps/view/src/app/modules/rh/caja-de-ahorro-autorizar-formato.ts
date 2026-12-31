import type { BandejaDePrestamosHttp, FondoParaPrestarHttp, PrestamoHttp } from '@megadulces/contracts';
import { diaMesHoraMx, diaMxDe } from '../../core/utils/mx-date';
import { pesos } from './caja-de-ahorro-formato';
import { fechaLarga } from './caja-de-ahorro-reglas-formato';
import type { MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAH.1.4a]` Lo que la pantalla «Préstamos por autorizar» calcula sin red: por qué un préstamo no se
 * puede autorizar desde aquí, cómo se dice el fondo y cuánto falta para que venza una autorización.
 * El servidor revisa todo otra vez: aquí se previene el clic inútil, no se decide.
 */

/**
 * Por qué no se puede autorizar este préstamo, o `null` si se puede. El orden es el del servidor:
 * primero quién, luego el calendario, al final el dinero.
 */
export function porQueNoSeAutoriza(p: PrestamoHttp, fondo: FondoParaPrestarHttp, hoy: string): string | null {
  if (p.pedidoPorMi) return 'Lo pediste tú: lo autoriza otra persona.';
  if (p.primerAbono <= hoy) return 'El primer abono ya pasó y el dinero no ha salido: hay que no autorizarlo y pedir otro.';
  let importe: bigint;
  let hay: bigint;
  try {
    importe = BigInt(p.importeMinor);
    hay = BigInt(fondo.disponibleMinor);
  } catch {
    return 'No se pudo leer el importe o el fondo: recarga la pantalla.';
  }
  if (importe > hay) return hay > 0n ? `No cabe en el fondo: hay ${pesos(fondo.disponibleMinor)}.` : 'No cabe: el fondo no tiene dinero disponible.';
  return null;
}

/** La cuenta del fondo en una frase, con de dónde sale. */
export function fondoEnUnaFrase(f: FondoParaPrestarHttp): string {
  const desde = f.desde ? ` desde el ${fechaLarga(f.desde)}` : '';
  return `Ahorrado ${pesos(f.ahorradoMinor)}, más lo abonado a préstamos${desde} ${pesos(f.abonadoMinor)}, ` +
    `menos lo prestado o autorizado ${pesos(f.prestadoMinor)}. Sale del libro de la Suite, no del estado de cuenta del banco.`;
}

/** Hace cuánto se pidió, en días de México: «hoy», «ayer», «hace 3 días». */
export function esperaEnPalabras(pedidoEl: string, hoy: string): string {
  const dia = diaMxDe(pedidoEl);
  if (!dia) return '—';
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86_400_000);
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  return `hace ${dias} días`;
}

/** Hasta cuándo vale una autorización: la hora exacta, y si ya venció lo dice. */
export function venceEnPalabras(vence: string | null, ahora: Date = new Date()): string {
  if (!vence) return '—';
  const t = Date.parse(vence);
  if (isNaN(t)) return '—';
  return t <= ahora.getTime() ? `Venció el ${diaMesHoraMx(vence)}` : `Vence el ${diaMesHoraMx(vence)}`;
}

/** La suma de los importes, en centavos. Un importe ilegible no se suma: se cuenta aparte. */
export function sumaDeImportes(lista: readonly Pick<PrestamoHttp, 'importeMinor'>[]): { minor: string; ilegibles: number } {
  let suma = 0n;
  let ilegibles = 0;
  for (const p of lista) {
    try { suma += BigInt(p.importeMinor); } catch { ilegibles += 1; }
  }
  return { minor: suma.toString(), ilegibles };
}

/** La tira de arriba: cuántos esperan, desde cuándo el más viejo, y cuánto hay para prestar. */
export function cifrasDeLaBandeja(b: BandejaDePrestamosHttp | null): MetricStripItem[] {
  if (!b) return [];
  const n = b.porAutorizar.length;
  const viejo = b.porAutorizar[0];
  const hay = b.fondo.disponibleMinor;
  let negativo = false;
  try { negativo = BigInt(hay) <= 0n; } catch { negativo = true; }
  return [
    { label: 'Por autorizar', value: n, format: 'number',
      sub: viejo ? `el más viejo, pedido ${esperaEnPalabras(viejo.pedidoEl, b.hoy)}` : 'nada pendiente' },
    { label: 'Autorizados sin entregar', value: b.autorizados.length, format: 'number', sub: `valen ${b.vigenciaDias} días` },
    { label: 'Hay para prestar', value: pesos(hay), tone: negativo ? 'bad' : 'default', sub: 'según el libro de la Suite' },
  ];
}

/** Socio o no, en palabras. */
export function condicionEnPalabras(p: PrestamoHttp): string {
  return p.condicion === 'socio' ? 'Socio' : 'No socio';
}
