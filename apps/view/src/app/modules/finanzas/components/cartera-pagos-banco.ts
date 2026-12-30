import { cobroYaEnKepler, type CobroClienteDto, type CobrosDeClienteDto, type PagoPendienteDeClienteDto } from '@megadulces/contracts';

import { MOTIVO, bloqueoEnPalabras, testigoEnPalabras, type Tono } from '../pages/bancos/bancos-cobros-clientes';

/**
 * `[CAU.1.7]` Crédito › detalle del cliente › **Pagos del banco**: la lógica, pura (se prueba sin Angular).
 *
 * Crédito trabaja en el detalle del cliente y nunca abrió Bancos (medido en `ui_usage`: 1,300 aperturas del detalle en
 * 26 días, cero de Bancos › Cobros de clientes). Por eso los depósitos del banco de ESTE cliente se ven aquí, con el
 * mismo botón de registrar que en Bancos: una sola pantalla para el acto (decisión de Edgar, 2026-12-16).
 */

/** Qué toca con un depósito: revisarlo (Kepler dice otra cosa, o un intento quedó a medias), registrarlo, o sólo leerlo. */
export type Toca = 'revisar' | 'registrar' | 'repartir' | 'a_mano';

/** Un depósito, como lo lee Crédito. */
export interface PagoDelBanco {
  x: CobroClienteDto;
  toca: Toca;
  /** Lo que pasa con él, en una línea. */
  texto: string;
  tono: Tono;
}

export interface PagosDelBanco {
  /** Primero lo que hay que revisar, luego lo que falta registrar, luego lo que va a mano; lo ya en Kepler sólo se cuenta. */
  pagos: PagoDelBanco[];
  /** Ya están en Kepler (tecleados igual o registrados por la Suite). */
  enKepler: number;
}

/** Ya está en Kepler: lo tecleó la persona igual, o lo registró la Suite. Lo que Kepler dice DISTINTO no cuenta aquí. */
export const yaEnKepler = (x: CobroClienteDto): boolean => cobroYaEnKepler(x);

/**
 * Un depósito en palabras de Crédito. `puede` = la persona tiene la llave de registrar. Un depósito «a mano» no tiene
 * testigo de Kepler (la Suite no sabe a qué factura iba), así que sólo se dice por qué va a mano.
 */
export function pagoEnPalabras(x: CobroClienteDto, puede: boolean): PagoDelBanco {
  // `[CAU.4.5]` No cuadra con una sola factura, pero el cliente está claro y Kepler no lo tiene: lo reparte la persona.
  if (x.estado === 'a_mano' && x.splittable) {
    return { x, toca: 'repartir', tono: 'muted',
      texto: puede ? 'No cuadra con una sola factura: repártelo entre sus facturas' : 'No cuadra con una sola factura; lo reparte quien tiene la llave de registrar cobros de clientes' };
  }
  if (x.estado === 'a_mano') return { x, toca: 'a_mano', texto: `A mano: ${x.motivo ? MOTIVO[x.motivo] : 'no se pudo leer'}`, tono: 'muted' };
  const t = testigoEnPalabras(x);
  if (t.tono === 'bad') return { x, toca: 'revisar', texto: t.texto, tono: 'bad' };
  if (x.registrable) {
    return { x, toca: 'registrar', tono: 'muted',
      texto: puede ? 'Listo para registrar en Kepler' : 'Listo para registrar; lo hace quien tiene la llave de registrar cobros de clientes' };
  }
  const b = bloqueoEnPalabras(x);
  return { x, toca: 'registrar', texto: b ? `${t.texto}. ${b}` : t.texto, tono: t.tono };
}

const ORDEN: Record<Toca, number> = { revisar: 0, registrar: 1, repartir: 2, a_mano: 3 };

/** Los depósitos del cliente en el orden de Crédito; dentro de cada grupo, lo más nuevo arriba. */
export function pagosDelBanco(renglones: readonly CobroClienteDto[], puede: boolean): PagosDelBanco {
  const pagos = renglones
    .filter((x) => !yaEnKepler(x))
    .map((x) => pagoEnPalabras(x, puede))
    .sort((a, b) => ORDEN[a.toca] - ORDEN[b.toca] || b.x.fecha_banco.localeCompare(a.x.fecha_banco) || b.x.importe - a.x.importe);
  return { pagos, enKepler: renglones.filter(yaEnKepler).length };
}

/**
 * `[CAU.8.6]` Los depósitos del cliente que ya están en Kepler, lo más nuevo arriba. Antes sólo se contaban; con la
 * versión 5 se ven con su marca («lo escribió la Suite» o «capturado a mano») para que nadie capture otra vez uno que la
 * Suite ya registró (Crédito duplicaba cobros por no verlo, Edgar 2026-12-24).
 */
export function enKeplerDelCliente(renglones: readonly CobroClienteDto[]): CobroClienteDto[] {
  return renglones.filter(yaEnKepler).sort((a, b) => b.fecha_banco.localeCompare(a.fecha_banco) || b.importe - a.importe);
}

/** La línea de arriba, en conteos. Vacía = no hay nada que decir (y la pieza no se muestra). */
export function resumenEnPalabras(d: CobrosDeClienteDto, p: PagosDelBanco): string {
  const n = (t: Toca): number => p.pagos.filter((x) => x.toca === t).length;
  return [
    n('revisar') ? `${n('revisar')} por revisar` : '',
    n('registrar') ? `${n('registrar')} por registrar` : '',
    n('repartir') ? `${n('repartir')} por repartir` : '',
    n('a_mano') ? `${n('a_mano')} a mano` : '',
    p.enKepler ? `${p.enKepler} ya en Kepler` : '',
    d.sin_timbre.length ? `${d.sin_timbre.length} sin timbre` : '',
  ].filter(Boolean).join(' · ');
}

/**
 * `[CAU.1.7]` Un cliente de la línea de pendientes, en palabras: cuántos depósitos y si hay algo que revisar. La
 * sucursal y el importe van aparte (los pinta la pieza).
 */
export function pendienteEnPalabras(p: PagoPendienteDeClienteDto): string {
  const n = p.depositos === 1 ? '1 depósito' : `${p.depositos} depósitos`;
  const r = p.por_repartir ?? 0;
  // `[CAU.4.5]` Los que no cuadran con una sola factura: Crédito los reparte en el detalle del cliente.
  const repartir = r ? (r === p.depositos ? 'por repartir' : `${r} por repartir`) : '';
  const revisar = p.revisar ? (p.revisar === p.depositos ? 'Kepler dice otra cosa' : `en ${p.revisar} Kepler dice otra cosa`) : '';
  return [n, revisar, repartir].filter(Boolean).join(', ');
}

/** Cuántos clientes se ven antes de «Ver todos»: la línea no puede empujar la lista fuera de la pantalla. */
export const PENDIENTES_A_LA_VISTA = 6;
