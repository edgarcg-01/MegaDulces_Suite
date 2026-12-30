import type { CajaDeEfectivoHttp, MovimientoDeLaCajaHttp, PrestamoHttp } from '@megadulces/contracts';
import type { MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';
import { pesos } from './caja-de-ahorro-formato';

/**
 * `[CAH.1.4e]` Lo que la caja de efectivo de la caja de ahorro calcula sin red: qué le falta a cada
 * acto antes de poder mandarlo y cómo se dice cada movimiento. El servidor revisa todo otra vez
 * (`revisarCheque`, `revisarEntregaEnEfectivo`, `revisarDevolucion`, `revisarArqueo` en `@megadulces/hr`)
 * y la base lo vuelve a frenar: aquí se previene el clic inútil, no se decide.
 */

/** El largo del motivo de una entrega en efectivo, el mismo que revisa el servidor. */
export const MOTIVO_MINIMO = 10;
export const MOTIVO_MAXIMO = 300;
/** El largo del número de cheque o de la ficha del depósito, el mismo que revisa el servidor. */
export const REFERENCIA_DE_CAJA_MINIMA = 3;
export const REFERENCIA_DE_CAJA_MAXIMA = 40;

/** Lo contado, en centavos, con los valores del libro (denominación → centavos). */
export function centavosDePiezas(piezas: Readonly<Record<string, number>>, valores: Readonly<Record<string, number>>): number {
  return Object.entries(piezas).reduce((s, [k, n]) => s + (Number(n) || 0) * (valores[k] ?? 0), 0);
}

/** Lo que suman los importes de esos préstamos, en centavos. */
export function sumaDe(importes: readonly { importeMinor: string }[]): number {
  return importes.reduce((s, p) => s + Number(p.importeMinor), 0);
}

/** Lo contado contra lo que tiene que ser, en una frase. `null` = cuadra. */
export function cuadre(contado: number, debe: number): string | null {
  if (contado === debe) return null;
  const dif = contado - debe;
  return `Contaste ${pesos(String(contado))} y tienen que ser ${pesos(String(debe))}: ${dif > 0 ? 'sobran' : 'faltan'} ${pesos(String(Math.abs(dif)))}.`;
}

function faltaEnLaReferencia(x: string, que: string): string | null {
  const r = x.trim().replace(/\s+/g, ' ');
  if (r.length < REFERENCIA_DE_CAJA_MINIMA) return `Escribe ${que}.`;
  if (r.length > REFERENCIA_DE_CAJA_MAXIMA) return `Tiene ${r.length} caracteres; revisa que no se haya pegado otro texto.`;
  return null;
}

/** Los préstamos por entregar que todavía no tienen su efectivo en la caja: los que puede cubrir un cheque. */
export function sinEfectivo(porEntregar: readonly PrestamoHttp[], caja: CajaDeEfectivoHttp): PrestamoHttp[] {
  const adentro = new Set(caja.conEfectivo.map((c) => c.folio));
  return porEntregar.filter((p) => !adentro.has(p.folio));
}

/** ¿Tiene ya su efectivo en la caja este préstamo? */
export function tieneEfectivo(folio: string, caja: CajaDeEfectivoHttp | null | undefined): boolean {
  return !!caja?.conEfectivo.some((c) => c.folio === folio);
}

/** Qué le falta al cheque antes de poder registrarlo, o `null`. El orden es el del servidor. */
export function faltaParaElCheque(x: {
  caja: CajaDeEfectivoHttp; folios: readonly string[]; importes: readonly { importeMinor: string }[];
  cuenta: string | null; referencia: string; contado: number;
}): string | null {
  if (x.caja.loQueFalta) return x.caja.loQueFalta;
  if (!x.folios.length) return 'Escoge los préstamos que cubre el cheque.';
  if (!x.cuenta) return 'Escoge la cuenta de la empresa del cheque.';
  const ref = faltaEnLaReferencia(x.referencia, 'el número del cheque');
  if (ref) return ref;
  if (!x.contado) return 'Cuenta el efectivo que te dieron por el cheque.';
  return cuadre(x.contado, sumaDe(x.importes));
}

/** Qué le falta a la entrega en efectivo antes de poder registrarla, o `null`. */
export function faltaParaEntregarEnEfectivo(x: {
  motivo: string; contado: number; importeMinor: string; firmaDeQuienRecibe: string | null;
  testigo: string | null; firmaDelTestigo: string | null;
}): string | null {
  const m = x.motivo.trim();
  if (m.length < MOTIVO_MINIMO) return 'Escribe por qué se entrega en efectivo y no por transferencia.';
  if (m.length > MOTIVO_MAXIMO) return `El motivo tiene ${m.length} caracteres; caben ${MOTIVO_MAXIMO}.`;
  if (!x.contado) return 'Cuenta el efectivo que entregas.';
  const c = cuadre(x.contado, Number(x.importeMinor));
  if (c) return c;
  if (!x.firmaDeQuienRecibe) return 'Falta la firma de quien recibe.';
  if (!x.testigo) return 'Escoge al testigo.';
  if (!x.firmaDelTestigo) return 'Falta la firma del testigo.';
  return null;
}

/** Qué le falta a la devolución al banco antes de poder registrarla, o `null`. */
export function faltaParaDevolver(x: {
  folios: readonly string[]; importes: readonly { importeMinor: string }[]; cuenta: string | null; ficha: string; contado: number;
}): string | null {
  if (!x.folios.length) return 'Escoge de qué préstamos es el efectivo que regresa.';
  if (!x.contado) return 'Cuenta el efectivo que regresa al banco.';
  const c = cuadre(x.contado, sumaDe(x.importes));
  if (c) return c;
  if (!x.cuenta) return 'Escoge la cuenta de la empresa donde se depositó.';
  return faltaEnLaReferencia(x.ficha, 'el número de la ficha del depósito');
}

/** Un movimiento de hoy, en palabras. */
export function movimientoEnPalabras(m: MovimientoDeLaCajaHttp): string {
  switch (m.que) {
    case 'cheque': return `Entró con el cheque ${m.referencia}`;
    case 'devolucion': return `Regresó al banco con la ficha ${m.referencia}`;
    case 'baja': return `Se entregó la liquidación de la baja ${m.referencia}`;
    case 'cierre': return `Se entregó lo del cierre ${m.referencia}${m.empleado ? ` al empleado ${m.empleado}` : ''}`;
    default: return `Se entregó el préstamo ${m.referencia}`;
  }
}

/**
 * `[CAH.1.7]` Cómo se nombra lo que tiene su efectivo en la caja: «un préstamo» mientras todo es de préstamos;
 * con una baja o un cierre adentro, «una entrega».
 */
function loDeAdentro(caja: CajaDeEfectivoHttp): { uno: string; varios: (n: number) => string } {
  const soloPrestamos = caja.conEfectivo.every((c) => (c.tipo ?? 'prestamo') === 'prestamo');
  return soloPrestamos
    ? { uno: 'préstamo', varios: (n) => `${n} préstamos` }
    : { uno: 'entrega', varios: (n) => `${n} entregas` };
}

export type TonoDeLaCaja = 'ok' | 'accion' | 'alarma';

/**
 * Cómo está la caja, en una frase, con su tono: lo primero que lee Tesorería de la caja.
 * ⛔ Sin importes de lo que hay adentro: se pinta junto a «Arquear», y el arqueo es a ciegas.
 */
export function estadoDeLaCaja(caja: CajaDeEfectivoHttp): { texto: string; tono: TonoDeLaCaja } {
  if (caja.loQueFalta) return { texto: caja.loQueFalta, tono: 'alarma' };
  const n = caja.conEfectivo.length;
  if (n) {
    const d = loDeAdentro(caja);
    const de = n === 1 ? (d.uno === 'préstamo' ? 'un préstamo' : 'una entrega') : d.varios(n);
    return { texto: `Hay efectivo de ${de} por entregar: lo que no se entregue hoy regresa al banco.`, tono: 'accion' };
  }
  if (Number(caja.saldo) !== 0) return { texto: 'La caja tiene efectivo que no es de ningún préstamo: arquéala con testigo.', tono: 'alarma' };
  const a = caja.ultimoArqueo;
  const dif = a ? Number(a.diferencia) : 0;
  if (dif !== 0) {
    return {
      texto: `El último arqueo dio ${dif > 0 ? 'sobrante' : 'faltante'} de ${pesos(String(Math.abs(dif)))}: quedó abierto un hallazgo en el libro de Finanzas para aclararlo.`,
      tono: 'alarma',
    };
  }
  if (!caja.ultimoMovimientoEl) return { texto: 'La caja está en cero.', tono: 'ok' };
  return a && a.el >= caja.ultimoMovimientoEl
    ? { texto: 'La caja está en cero y arqueada.', tono: 'ok' }
    : { texto: 'La caja está en cero: arquéala para cerrar el día.', tono: 'accion' };
}

/** La cifra de la caja para la tira de la bandeja: sólo cuando la caja pide algo. */
export function cifraDeLaCaja(caja: CajaDeEfectivoHttp | null | undefined): MetricStripItem[] {
  if (!caja) return [];
  const e = estadoDeLaCaja(caja);
  if (e.tono === 'ok') return [];
  const n = caja.conEfectivo.length;
  return [{
    label: 'Caja de efectivo', value: n, format: 'number', tone: e.tono === 'alarma' ? 'bad' : 'warn',
    sub: e.tono === 'alarma' ? 'pide atención: abajo dice qué'
      : n ? `${n === 1 ? loDeAdentro(caja).uno : (loDeAdentro(caja).uno === 'préstamo' ? 'préstamos' : 'entregas')} con su efectivo adentro` : 'falta arquearla',
  }];
}

/** Lo contado contra lo que tiene que ser, para pintarlo arriba del conteo. */
export function veredictoDelConteo(contado: number, debe: number): { texto: string; ok: boolean } {
  if (!contado) return { texto: `Tienen que ser ${pesos(String(debe))}: cuenta las piezas.`, ok: false };
  const c = cuadre(contado, debe);
  return c ? { texto: c, ok: false } : { texto: `Cuadra: contaste ${pesos(String(contado))}.`, ok: true };
}
