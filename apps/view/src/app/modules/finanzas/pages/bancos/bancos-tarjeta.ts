import {
  warehouseName, type CompraTarjetaConEscrituraDto, type ComprasTarjetaDto, type ConfirmarCompraTarjetaBody, type EscrituraCompraDto,
  type FacturaRecibidaDto, type OpcionRepartoDto, type ParteRepartoDto, type PorQueNoSeEscribeSolaDto,
} from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CB.113]` Bancos › Contra Kepler › **Compras con tarjeta**: la lógica de la vista, pura (se prueba sin Angular).
 * Diseño: FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md §4 C3 (los doce pasos de `diseno`).
 *
 * Tipo `bandeja`: «¿qué compras con tarjeta me toca resolver para que se escriban?». Lo que la Suite sabe entero se
 * escribe solo (DTJ5); aquí llega lo que no sabe, lo que no se escribiría solo (el servidor dice por qué, compra por
 * compra) y lo que no se pudo escribir. Lo escrito y lo que captura Finanzas es lo resuelto: a un clic.
 *
 * Los montos dicen «con impuestos»: es el total que cobró el banco, y la gasolina lleva IEPS además del IVA.
 */

/** Quién confirma lo que la Suite escribe sola (el mismo texto que pone el servidor). */
export const QUIEN_AUTOMATICO = 'SUITE (automático)';
/** `[CB.116]` El gasto ya estaba en Kepler y la Suite sólo registró su pago (el mismo texto que pone el servidor). */
export const QUIEN_SOLO_PAGO = 'SUITE (sólo el pago)';
/** Las sucursales que pueden escribir una compra, por su código de Kepler (se muestran por nombre). */
export const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'] as const;
/** Cuántos días se leen: lo pendiente no depende del mes que se mire en Bancos. */
export const DIAS_DE_LA_BANDEJA = 92;

export type VistaTarjeta = 'pendientes' | 'escritas' | 'finanzas';

/** La sucursal por su nombre (nunca «05»): el mismo resolvedor que el resto de la Suite. */
export const sucursal = (codigo: string | null | undefined): string => (codigo ? warehouseName(codigo) : '—');

/** `[CB.118]` Qué tarjeta pagó la compra y quién la traía ese día: «0001 · Ruta 501 · Persona Inventada». Sin confirmar, sólo sus 4 dígitos. */
export function tarjetaDeLaCompra(c: CompraTarjetaConEscrituraDto): string {
  return [c.compra?.tarjeta, c.asignacion?.uso, c.asignacion?.nombre].filter(Boolean).join(' · ') || '—';
}

/** Por qué se encuentra una compra al buscar su tarjeta: los 4 dígitos, qué es y quién la traía. */
const textosDeLaTarjeta = (c: CompraTarjetaConEscrituraDto): (string | null | undefined)[] => [c.compra?.tarjeta, c.asignacion?.uso, c.asignacion?.nombre];

/** El rango que se lee: los últimos `DIAS_DE_LA_BANDEJA` días hasta hoy. */
export function rangoDeLaBandeja(hoy: string): { desde: string; hasta: string } {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - DIAS_DE_LA_BANDEJA);
  return { desde: d.toISOString().slice(0, 10), hasta: hoy };
}

/** Qué le falta a una compra: lo que pide la ventana. `acreedor` no se resuelve aquí. */
export interface Faltantes {
  /** `elegir`: hay varias facturas posibles · `no_llega`: no hay ninguna. */
  factura: 'elegir' | 'no_llega' | null;
  reparto: boolean;
  sucursal: boolean;
  acreedor: boolean;
}

export function faltantes(c: CompraTarjetaConEscrituraDto): Faltantes {
  const p = c.propuesta;
  if (!p) return { factura: 'no_llega', reparto: true, sucursal: true, acreedor: true };
  return {
    factura: p.factura.estado === 'varias' ? 'elegir' : p.factura.estado === 'ninguna' ? 'no_llega' : null,
    reparto: !p.reparto,
    sucursal: !p.sucursal,
    acreedor: !p.acreedor,
  };
}

/** ¿A la compra le falta SÓLO la factura? */
export function soloFaltaLaFactura(c: CompraTarjetaConEscrituraDto): boolean {
  const f = faltantes(c);
  return f.factura === 'no_llega' && !f.reparto && !f.sucursal && !f.acreedor && (c.propuesta?.pendientes.length ?? 0) === 1;
}

/** Cuántos días atrás mira la escritura sola: el mismo `DIAS_AUTOMATICO` del motor (`[CB.112]`). */
export const DIAS_ESCRITURA_SOLA = 60;

/**
 * ¿Se puede prometer que, si llega la factura, la compra se escribe sola? Sólo si le falta nada más la factura, la
 * escritura sola está encendida, ningún dial la deja a Finanzas y su cargo cabe en la ventana de la escritura sola
 * cuando se suba el siguiente estado de cuenta (la factura que llega no despierta a la pasada; la carga, sí).
 */
export function seEscribiraSolaConLaFactura(c: CompraTarjetaConEscrituraDto, d: ComprasTarjetaDto): boolean {
  if (!soloFaltaLaFactura(c) || !d.configuracion.automatico || !lineaDeConfiguracion(d).encendida || c.no_se_escribe_sola) return false;
  const limite = new Date(`${d.hasta}T12:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() - DIAS_ESCRITURA_SOLA + 1);
  return c.fecha_banco >= limite.toISOString().slice(0, 10);
}

/**
 * - `resolver`: le falta algo que se elige aquí (o la escritura sola está apagada, o es vieja: se confirma aquí);
 * - `corregir`: se confirmó y Kepler no la aceptó; nada se escribió todavía, así que se corrige aquí;
 * - `en_duda`: la respuesta de Kepler no volvió: puede estar escrita. No se toca sin buscarla;
 * - `a_medias`: Kepler ya tiene su solicitud o su gasto; la Suite la sigue o lo revisa Sistemas. No se toca;
 * - `fuera`: no se resuelve aquí (el acreedor no se conoce, la factura no sirve, no pasa la revisión o su gasto ya existe).
 */
export type TipoPendiente = 'resolver' | 'corregir' | 'en_duda' | 'a_medias' | 'fuera';

export interface Pendiente {
  compra: CompraTarjetaConEscrituraDto;
  tipo: TipoPendiente;
  /** Qué le falta o qué pasó, en palabras. */
  motivo: string;
  /** `true` = la ventana deja confirmarla (con la llave). */
  seResuelveAqui: boolean;
}

export const BLOQUEO_ACREEDOR = 'No se sabe el acreedor del comercio. Captúrala en Kepler.';

/** Lo que el texto del servidor dice en minúscula, con su primera letra en mayúscula. */
const conMayuscula = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Lo que le falta, dicho con lo que ESTA pantalla permite hacer. El servidor escribe sus motivos para quien lee la
 * propuesta («darlo de alta o elegirlo»); aquí no se elige un acreedor, así que no se promete. Lo que no se reconoce
 * se muestra tal cual, con mayúscula.
 */
export function motivoEnPalabras(pendiente: string): string {
  const m = String(pendiente ?? '').trim();
  const varias = /hay (\d+) facturas posibles/i.exec(m);
  // Con UNA candidata, «varias» quiere decir que esa factura también calza con otra compra del mismo importe (uno a uno).
  if (varias) return varias[1] === '1' ? 'Su factura también calza con otra compra del mismo importe: confírmala' : `Hay ${varias[1]} facturas posibles: elige la de esta compra`;
  if (/factura del comercio no ha llegado/i.test(m)) return 'La factura no ha llegado';
  if (/no tiene un reparto anterior/i.test(m)) return 'La tarjeta no tiene un reparto anterior: elige uno';
  if (/no tiene acreedor en kepler/i.test(m)) return 'No se sabe el acreedor del comercio';
  if (/no tiene historia que diga su sucursal/i.test(m)) return 'No se sabe la sucursal de la tarjeta: elígela';
  return conMayuscula(conSucursalPorNombre(m));
}

/** El servidor nombra los documentos de Kepler con su base («06-0000691»); aquí la sucursal va por su nombre. */
const conSucursalPorNombre = (s: string): string => s.replace(/\b(0\d)-(\d{7})\b/g, (_, suc: string, folio: string) => `${folio} de ${sucursal(suc)}`);

/**
 * `[CB.114]` La factura de la compra ya tiene su gasto en Kepler: cuál y qué falta, o `null`. ⛔ Confirmarla escribiría el
 * gasto dos veces, así que la ventana no la ofrece; lo demás que le falte (reparto, sucursal) ya no importa.
 */
export function gastoQueYaExiste(c: CompraTarjetaConEscrituraDto): string | null {
  const g = c.propuesta?.gasto_previo;
  return g ? conMayuscula(conSucursalPorNombre(g)) : null;
}

/**
 * `[CB.116]` ¿Sólo le falta el pago y la Suite lo registra sola con la siguiente carga? El servidor ya miró los diales
 * (`no_se_escribe_sola`); si algo lo detiene, la compra se queda en la bandeja con su gasto dicho.
 */
export function seLeRegistraElPago(c: CompraTarjetaConEscrituraDto, d: ComprasTarjetaDto): boolean {
  return !c.escritura && c.estado === 'por_confirmar' && !!c.propuesta?.pago_de_gasto && c.no_se_escribe_sola === null && lineaDeConfiguracion(d).encendida;
}

/** Por qué una compra completa no se escribiría sola, en palabras. `finanzas`: la captura Finanzas, no es de la bandeja. */
export function porQueNoSolaEnPalabras(x: PorQueNoSeEscribeSolaDto): { texto: string; donde: 'aqui' | 'fuera' | 'finanzas' } {
  switch (x) {
    case 'apagada': return { texto: 'Lista: falta que alguien la confirme', donde: 'aqui' };
    case 'vieja': return { texto: 'Tiene más de dos meses: no se escribe sola, confírmala', donde: 'aqui' };
    case 'factura_frenada': return { texto: 'Su factura no sirve para el gasto: se decide en Facturas fuera de norma', donde: 'fuera' };
    case 'no_pasa': return { texto: 'No pasa la revisión que hace la Suite antes de escribirla: nada la escribe sola, captúrala en Kepler', donde: 'fuera' };
    case 'sucursal_apagada': return { texto: 'Su sucursal no tiene encendida la escritura en Kepler', donde: 'finanzas' };
    case 'cuenta_de_finanzas': return { texto: 'Su cuenta la sigue capturando Finanzas', donde: 'finanzas' };
    case 'antes_del_cambio': return { texto: 'Es de antes de que la Suite escribiera esta cuenta', donde: 'finanzas' };
    default: return { texto: String(x), donde: 'fuera' };
  }
}

/** Lo que pasó con una escritura que no terminó, en palabras (nunca el mensaje crudo del servidor). */
function escrituraEnPalabras(e: EscrituraCompraDto): Pendiente['tipo'] | null {
  if (e.estado === 'en_duda') return 'en_duda';
  if (e.solicitud || e.gasto) return e.estado === 'reintento' || e.estado === 'declarado' || e.estado === 'rechazado' ? 'a_medias' : null;
  return e.estado === 'rechazado' || e.estado === 'declarado' ? 'corregir' : null;
}

/**
 * ⛔ Sólo lo que el servidor hace de verdad (la segunda auditoría): nadie avisa a Sistemas, la causa vive en la nota de la
 * bitácora y la pasada no tiene reloj —corre cuando se sube un estado de cuenta o alguien confirma—. Un estado que nada
 * retoma se dice así, sin inventarle dueño.
 */
function motivoDeEscritura(tipo: Pendiente['tipo'], e: EscrituraCompraDto): string {
  if (tipo === 'en_duda') return 'Puede estar ya en Kepler: búscala allá; la Suite no la vuelve a intentar';
  if (tipo === 'a_medias') {
    if (e.confirmado_por === QUIEN_SOLO_PAGO) {
      return e.estado === 'reintento' ? `El gasto ${e.gasto} ya estaba en Kepler y no se pudo registrar su pago: se vuelve a intentar con la siguiente carga del estado de cuenta`
        : `El gasto ${e.gasto} ya estaba en Kepler y no se pudo registrar su pago tras varios intentos: regístralo allá`;
    }
    const hay = [e.solicitud ? `solicitud ${e.solicitud}` : null, e.gasto ? `gasto ${e.gasto}` : null].filter(Boolean).join(' y ');
    return e.estado === 'reintento'
      ? `Escrita a medias (${hay}): se retoma con la siguiente carga del estado de cuenta`
      : `Escrita a medias (${hay}): se detuvo tras varios intentos y nada la retoma sola`;
  }
  return e.estado === 'declarado'
    ? 'No se escribió en Kepler tras varios intentos: revisa lo elegido y confírmala otra vez'
    : 'No se escribió en Kepler: revisa lo elegido y confírmala otra vez';
}

/** Lo que el servidor contesta al confirmar, sin nombres de campo ni estados internos (reglas 18 y 20). */
export function motivoDeConfirmacion(m: string): string {
  const s = String(m ?? '').trim();
  if (/\b[a-z]+_[a-z_]+\b|\[CB\.|knex|sql/i.test(s)) {
    if (/ya se empezó a escribir/i.test(s)) return 'Esta compra ya se empezó a escribir en Kepler: ya no se corrige aquí';
    return 'El servidor no aceptó la confirmación: recarga la pantalla e intenta otra vez';
  }
  return conMayuscula(s);
}

/**
 * ¿La compra espera a una persona **por lo que la Suite alcanzó a escribir**? ⛔ Esta condición se escribe UNA vez
 * porque la usan dos listas: la bandeja la toma y la de Finanzas la deja. Escrita dos veces, la misma compra salía en
 * las dos, con un renglón que decía «búscala en Kepler» y otro que decía el folio que ya tenía a la mano.
 * Kepler la tiene y la Suite no alcanzó a escribir ni la solicitud ni el gasto → la capturó Finanzas: no es de nadie aquí.
 */
export function esperaPorSuEscritura(c: CompraTarjetaConEscrituraDto): boolean {
  const e = c.escritura;
  if (!e || e.estado === 'escrito') return false;
  if (c.estado === 'ya_en_kepler' && !e.solicitud && !e.gasto) return false;
  return !!escrituraEnPalabras(e);
}

/**
 * Lo que espera a una persona, la más vieja primero (la más cerca del cierre de su mes). ⛔ Lo que se escribe solo en la
 * siguiente carga NO es pendiente de nadie; lo que no se escribiría solo, sí, con su porqué (lo dice el servidor).
 */
export function pendientes(d: ComprasTarjetaDto): Pendiente[] {
  const out: Pendiente[] = [];
  for (const c of d.compras) {
    if (c.escritura) {
      const e = c.escritura;
      const tipo = esperaPorSuEscritura(c) ? escrituraEnPalabras(e) : null;
      const doble = tipo === 'corregir' ? gastoQueYaExiste(c) : null;
      if (doble) out.push({ compra: c, tipo: 'fuera', motivo: doble, seResuelveAqui: false });
      else if (tipo) out.push({ compra: c, tipo, motivo: motivoDeEscritura(tipo, e), seResuelveAqui: tipo === 'corregir' });
      continue;
    }
    if (c.estado !== 'por_confirmar' || !c.propuesta) continue;
    // Los diales van primero, también en la incompleta: lo que captura Finanzas no se le pide a una persona.
    const p = c.no_se_escribe_sola ? porQueNoSolaEnPalabras(c.no_se_escribe_sola) : null;
    if (p?.donde === 'finanzas') continue;
    if (seLeRegistraElPago(c, d)) continue;
    const doble = gastoQueYaExiste(c);
    if (doble) { out.push({ compra: c, tipo: 'fuera', motivo: doble, seResuelveAqui: false }); continue; }
    const f = faltantes(c);
    if (c.propuesta.pendientes.length) {
      const motivo = c.propuesta.pendientes.map(motivoEnPalabras).join(' · ');
      out.push({ compra: c, tipo: f.acreedor ? 'fuera' : 'resolver', motivo: f.acreedor ? `${motivo}. Captúrala en Kepler` : motivo, seResuelveAqui: !f.acreedor });
      continue;
    }
    if (!p) continue;
    out.push({ compra: c, tipo: p.donde === 'aqui' ? 'resolver' : 'fuera', motivo: p.texto, seResuelveAqui: p.donde === 'aqui' });
  }
  return out.sort((a, b) => (a.compra.fecha_banco < b.compra.fecha_banco ? -1 : a.compra.fecha_banco > b.compra.fecha_banco ? 1 : a.compra.id < b.compra.id ? -1 : 1));
}

/** Las que se escriben en la siguiente carga: completas que el servidor dice que se escriben solas, y las confirmadas. */
export function enCamino(d: ComprasTarjetaDto): number {
  if (!lineaDeConfiguracion(d).encendida) return 0;
  return d.compras.filter((c) => seLeRegistraElPago(c, d) || (!c.escritura && c.estado === 'por_confirmar' && !!c.propuesta && !c.propuesta.pendientes.length && c.no_se_escribe_sola === null)
    || c.escritura?.estado === 'confirmada' || c.escritura?.estado === 'escribiendo').length;
}

export interface Escrita { compra: CompraTarjetaConEscrituraDto; escritura: EscrituraCompraDto; sola: boolean }

/** Lo que la Suite escribió en Kepler, lo más nuevo primero. `sola`: nadie la confirmó (DTJ5). */
export function escritas(d: ComprasTarjetaDto, busqueda = ''): Escrita[] {
  return d.compras
    .flatMap((c) => (c.escritura?.estado === 'escrito' ? [{ compra: c, escritura: c.escritura, sola: c.escritura.confirmado_por === QUIEN_AUTOMATICO }] : []))
    .filter((x) => coincideBusqueda(busqueda, x.compra.compra?.comercio, sucursal(x.escritura.sucursal), x.compra.fecha_banco, dmy(x.compra.fecha_banco),
      x.escritura.gasto, x.escritura.solicitud, ...x.escritura.pagos, ...pesos(x.compra.importe), ...x.escritura.partes.map((p) => textoDelConcepto(p.texto)), ...textosDeLaTarjeta(x.compra)))
    .sort((a, b) => ((a.escritura.escrito_en ?? '') < (b.escritura.escrito_en ?? '') ? 1 : (a.escritura.escrito_en ?? '') > (b.escritura.escrito_en ?? '') ? -1 : 0));
}

/** Cómo llegó a Kepler una compra ya escrita: en la columna y en su detalle. */
export function comoSeEscribio(x: Escrita): { corto: string; largo: string } {
  const quien = x.escritura.confirmado_por;
  if (quien === QUIEN_SOLO_PAGO) return { corto: 'Sólo el pago', largo: 'Sólo su pago: el gasto ya estaba en Kepler' };
  return x.sola ? { corto: 'Sola', largo: 'Sola: la propuesta completa, sin cambios' } : { corto: 'Confirmada', largo: `La confirmó ${quien}` };
}

/** Por qué una compra la captura Finanzas, o `null` si no es de Finanzas. */
export function porQueFinanzas(c: CompraTarjetaConEscrituraDto): string | null {
  // ⛔ Kepler ya la tiene y no la escribió la Suite: la capturó Finanzas. Va PRIMERO porque antes no caía en ninguna
  // lista —ni aquí, ni en pendientes, ni en escritas— y la pantalla sólo la contaba en un subtítulo. *Medido el
  // 2026-12-15: 543 de las 626 compras con tarjeta desde el 1-nov estaban así, y 406 tenían factura que no se veía.*
  if (c.estado === 'ya_en_kepler' && c.escritura?.estado !== 'escrito' && !esperaPorSuEscritura(c)) {
    return c.kepler_pago ? `Ya la capturó Finanzas: ${c.kepler_pago.doc}` : 'Ya la capturó Finanzas';
  }
  if (c.escritura) return null;
  if (c.estado === 'fuera_del_frente') return 'Su reparto anterior no es de gasolina ni casetas';
  if (c.estado === 'detenida') return c.motivo ? `El renglón del banco no se deja leer: ${c.motivo}` : 'El renglón del banco no se deja leer';
  if (c.estado === 'por_confirmar' && c.no_se_escribe_sola) {
    const p = porQueNoSolaEnPalabras(c.no_se_escribe_sola);
    if (p.donde === 'finanzas') return p.texto;
  }
  return null;
}

/** Lo que captura Finanzas —ya capturado o por capturar—, lo más nuevo primero. */
export function deFinanzas(d: ComprasTarjetaDto, busqueda = ''): CompraTarjetaConEscrituraDto[] {
  return d.compras
    .filter((c) => porQueFinanzas(c) !== null)
    .filter((c) => coincideBusqueda(busqueda, c.compra?.comercio, c.fecha_banco, dmy(c.fecha_banco), porQueFinanzas(c),
      ...pesos(c.importe), folioDeFactura(facturaUnica(c)), ...textosDeLaTarjeta(c)))
    .sort((a, b) => (a.fecha_banco < b.fecha_banco ? 1 : a.fecha_banco > b.fecha_banco ? -1 : 0));
}

/**
 * Lo que cada lista busca de verdad. ⛔ Lo que no se busca no se promete: la de Finanzas no tiene sucursal (ofrecerla
 * devolvía cero filas) y sí busca por el folio de la factura, que no se decía.
 */
export function textoDeBusqueda(v: VistaTarjeta): string {
  if (v === 'escritas') return 'Comercio, sucursal, importe o folio';
  if (v === 'finanzas') return 'Comercio, importe o folio de la factura';
  return 'Comercio, sucursal o importe';
}

/**
 * Cuántas de las que captura Finanzas ya están capturadas en Kepler. ⛔ Se cuentan las que están DENTRO de la lista
 * (`porQueFinanzas`), nunca por el estado a secas: una que espera a una persona sale en la bandeja, no aquí, y
 * contarla igual haría que el subtítulo dijera más de lo que la lista muestra.
 */
export function yaCapturadas(d: ComprasTarjetaDto): number {
  return d.compras.filter((c) => c.estado === 'ya_en_kepler' && porQueFinanzas(c) !== null).length;
}

/**
 * La factura que la Suite le encontró a la compra, si es **una sola**. `null` = no llegó, o hay varias posibles (y
 * entonces no se afirma cuál es). `propuesta.factura` es la misma para la compra que la Suite propone; se lee de la
 * fila porque la compra que Kepler ya tiene no lleva propuesta.
 */
export function facturaUnica(c: CompraTarjetaConEscrituraDto): FacturaRecibidaDto | null {
  const f = c.factura ?? c.propuesta?.factura;
  return f?.estado === 'una' ? f.factura : null;
}

/** El folio de una factura («B184191»), o `—` si no hay factura o no trae folio. */
export function folioDeFactura(f: FacturaRecibidaDto | null): string {
  if (!f) return '—';
  return `${f.serie ?? ''}${f.folio ?? ''}`.trim() || 'sin folio';
}

/**
 * La factura en la celda de la lista. ⛔ «—» significa **no hay** (regla 19): con varias candidatas se dice que las
 * hay y que no se puede decir cuál, nunca el mismo guion que cuando no llegó ninguna.
 */
export function facturaEnLaCelda(c: CompraTarjetaConEscrituraDto): string {
  const f = c.factura ?? c.propuesta?.factura;
  if (f?.estado === 'una') return folioDeFactura(f.factura);
  // Una sola candidata «varias» es la factura que también calza con otra compra del mismo importe: no es suya sola.
  if (f?.estado === 'varias') return f.candidatas.length === 1 ? 'compartida' : `${f.candidatas.length} posibles`;
  return '—';
}

/**
 * Lo que hay que decir de la factura cuando NO se puede afirmar cuál es. Vacío = la Suite encontró una sola y se
 * muestra sin nota. ⛔ Con varias no se elige por la persona: se muestran todas y se dice por qué son varias.
 */
export function facturaFaltante(c: CompraTarjetaConEscrituraDto): string {
  const f = c.factura ?? c.propuesta?.factura;
  if (!f || f.estado === 'ninguna') return 'La factura no ha llegado.';
  if (f.estado === 'varias') {
    return f.candidatas.length === 1
      ? 'Esta factura también calza con otra compra del mismo importe: no se puede decir de cuál es.'
      : `${f.candidatas.length} facturas calzan con esta compra: no se puede decir cuál es.`;
  }
  return '';
}

/** La búsqueda de la bandeja: comercio, sucursal, importe, fecha o motivo. */
export function filtrarPendientes(xs: readonly Pendiente[], busqueda: string): Pendiente[] {
  return xs.filter((x) => coincideBusqueda(busqueda, x.compra.compra?.comercio, sucursal(sucursalDe(x.compra)),
    x.compra.fecha_banco, dmy(x.compra.fecha_banco), x.motivo, ...pesos(x.compra.importe), ...textosDeLaTarjeta(x.compra)));
}

/** La sucursal que se muestra de una compra: la escrita, o la propuesta. */
export function sucursalDe(c: CompraTarjetaConEscrituraDto): string | null {
  return c.escritura?.sucursal ?? c.propuesta?.sucursal?.valor ?? null;
}

/** El importe como se busca: «1699.55», «1,699.55» y «1699». */
export function pesos(n: number): string[] {
  const v = Number(n);
  if (!Number.isFinite(v)) return [];
  return [v.toFixed(2), v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), String(Math.trunc(v))];
}

/** La tira de cifras: lo que espera a una persona primero; lo resuelto, a un clic. También es el selector de la lista. */
export function cifras(d: ComprasTarjetaDto): MetricStripItem[] {
  const p = pendientes(d);
  const monto = Math.round(p.reduce((s, x) => s + Number(x.compra.importe), 0) * 100) / 100;
  const e = escritas(d);
  const solas = e.filter((x) => x.sola).length;
  const fin = deFinanzas(d).length;
  // Lo que ya estaba en Kepler sin que la Suite lo escribiera: lo capturó Finanzas. Va DENTRO de la lista, no sólo contado.
  const yaEnKepler = yaCapturadas(d);
  // Pendiente no es «mal» (regla 9): la tira va en neutro; el conteo va también en el rótulo para el lector de pantalla.
  return [
    { label: 'Esperan a una persona', format: 'number', value: p.length, tone: 'default',
      sub: p.length ? `${dinero(monto)} con impuestos` : 'nada pendiente', drill: 'pendientes', drillLabel: `Ver las ${p.length} compras que esperan a una persona` },
    { label: 'Escritas en Kepler', format: 'number', value: e.length, tone: 'muted',
      sub: `${solas} solas, ${e.length - solas} confirmadas`, drill: 'escritas', drillLabel: `Ver las ${e.length} compras que escribió la Suite en Kepler` },
    { label: 'Las captura Finanzas', format: 'number', value: fin, tone: 'muted',
      sub: `${yaEnKepler} ya ${yaEnKepler === 1 ? 'capturada' : 'capturadas'}, ${fin - yaEnKepler} por capturar`,
      drill: 'finanzas', drillLabel: `Ver las ${fin} compras que captura Finanzas` },
  ];
}

/** Lo que la persona elige en la ventana. */
export interface Eleccion {
  /** El UUID de la factura, o `sin` si la compra no tiene factura. `null` = todavía no elige. */
  factura: string | 'sin' | null;
  /** `propuesta` · `escritura` (lo que ya se había confirmado) · un número = esa forma de `opciones_reparto`. */
  reparto: 'propuesta' | 'escritura' | number | null;
  /** El código de la sucursal. */
  sucursal: string | null;
}

/**
 * La sucursal del reparto propuesto: la de la tarjeta o, si los votos de la tarjeta empataron, la del gasto del que salió
 * la propuesta (`reparto.de.sucursal`). Sin esto, la propuesta quedaba elegida sin poder verse (tercera auditoría).
 */
export function sucursalDeLaPropuesta(c: CompraTarjetaConEscrituraDto): string | null {
  return c.propuesta?.sucursal?.valor ?? c.propuesta?.reparto?.de?.sucursal ?? null;
}

/** ¿Se ofrece lo que se había confirmado (al corregir una que Kepler no aceptó) en esa sucursal? */
export function escrituraVisible(c: CompraTarjetaConEscrituraDto, suc: string | null): boolean {
  return !!suc && !!c.escritura?.partes.length && c.escritura.sucursal === suc && !c.escritura.solicitud;
}

/** ¿Se ofrece la propuesta en esa sucursal? No si es la misma forma que lo ya confirmado (sería el mismo renglón dos veces). */
export function propuestaVisible(c: CompraTarjetaConEscrituraDto, suc: string | null): boolean {
  if (!suc || !c.propuesta?.reparto || sucursalDeLaPropuesta(c) !== suc) return false;
  return !(escrituraVisible(c, suc) && mismoReparto(c.escritura!.partes, c.propuesta.reparto.partes));
}

/**
 * Lo que ya se sabe, elegido de entrada (lo que el sistema sabe no se le pregunta a nadie). Para corregir una que Kepler
 * no aceptó, se parte de lo que se había confirmado, no de la propuesta. Sin sucursal, nada de reparto: un reparto es de
 * una sucursal, y elegirlo sin ella dejaba un radio elegido que no se veía.
 */
export function eleccionInicial(c: CompraTarjetaConEscrituraDto): Eleccion {
  const e = c.escritura;
  if (e && (e.estado === 'rechazado' || e.estado === 'declarado') && !e.solicitud) {
    return { factura: e.sin_factura ? 'sin' : e.factura, reparto: e.partes.length ? 'escritura' : null, sucursal: e.sucursal };
  }
  const p = c.propuesta;
  const suc = p?.sucursal?.valor ?? null;
  const unica = opcionesSinRepetir(c, suc);
  return {
    factura: p?.factura.estado === 'una' ? p.factura.factura.uuid : null,
    reparto: propuestaVisible(c, suc) ? 'propuesta' : unica.length === 1 ? unica[0].i : null,
    sucursal: suc,
  };
}

/** Las formas de reparto de una sucursal, con su lugar en `opciones_reparto` (que es lo que se elige). */
export function opcionesDe(c: CompraTarjetaConEscrituraDto, suc: string | null): { i: number; o: OpcionRepartoDto }[] {
  if (!suc) return [];
  return c.opciones_reparto.map((o, i) => ({ i, o })).filter((x) => x.o.sucursal === suc);
}

/**
 * La FORMA de un reparto: qué concepto, proyecto y departamento lleva cada parte, sin importes ni orden. Es la misma firma
 * con que el servidor junta las formas (`formasPorSucursal`): dos repartos de la misma forma con proporciones distintas
 * son el mismo para la persona (tercera auditoría: compararlos al centavo y en orden los dejaba como dos).
 */
export function firmaDeReparto(partes: readonly ParteRepartoDto[]): string {
  return partes.map((p) => `${String(p.concepto).trim()}|${String(p.proyecto).trim()}|${String(p.departamento).trim()}`).sort().join('+');
}

/** ¿Dos repartos son la misma forma? */
export function mismoReparto(a: readonly ParteRepartoDto[] | null | undefined, b: readonly ParteRepartoDto[] | null | undefined): boolean {
  return !!a && !!b && firmaDeReparto(a) === firmaDeReparto(b);
}

/**
 * Las formas de la sucursal que se ofrecen además de la propuesta (o de lo ya confirmado), sin repetirlas: medido en prod
 * el 2026-12-08, 39 de 335 opciones eran idénticas a la propuesta y se veían como dos renglones iguales.
 */
export function opcionesSinRepetir(c: CompraTarjetaConEscrituraDto, suc: string | null): { i: number; o: OpcionRepartoDto }[] {
  const yaVisibles = [
    propuestaVisible(c, suc) ? c.propuesta!.reparto!.partes : null,
    escrituraVisible(c, suc) ? c.escritura!.partes : null,
  ].filter((x): x is ParteRepartoDto[] => !!x);
  return opcionesDe(c, suc).filter((x) => !yaVisibles.some((v) => mismoReparto(v, x.o.partes)));
}

/** La ventana de historia de las formas: `DIAS_DE_HISTORIA` = 120 días en `compras-tarjeta.query.ts`. */
export const MESES_DE_HISTORIA = 4;

/** De dónde sale la propuesta, con su universo verdadero: «con esta tarjeta, 4 de 6 veces». */
export function deDondeSaleLaPropuesta(r: { base: 'tarjeta_y_comercio' | 'tarjeta'; evidencia: number; de_total: number }): string {
  const quien = r.base === 'tarjeta_y_comercio' ? 'con esta tarjeta en este comercio' : 'con esta tarjeta';
  return `${quien}, ${r.evidencia} de ${r.de_total} ${r.de_total === 1 ? 'vez' : 'veces'}`;
}

/** El encabezado de las demás formas: el universo UNA vez (sucursal y periodo), y el tope si lo hay. */
export function encabezadoDeOpciones(sucursalNombre: string, mostradas: number, total: number, hayOtra: boolean): string {
  const base = `${hayOtra ? 'Otras formas usadas' : 'Formas usadas'} en ${sucursalNombre} en los últimos ${MESES_DE_HISTORIA} meses`;
  return total > mostradas ? `${base} · las ${mostradas} más usadas de ${total}` : base;
}

/** Cuántas formas tiene la sucursal en la historia (para decir «las N más usadas de M»); 0 si no se sabe. */
export function formasEnSucursal(c: CompraTarjetaConEscrituraDto, suc: string | null): number {
  return opcionesDe(c, suc)[0]?.o.formas_en_sucursal ?? 0;
}

/**
 * Lo que distingue a un reparto de otro que se LEE igual («Combustibles ventas $200.00»): el campo que de verdad difiere
 * entre los iguales —el proyecto, el departamento o los dos—. Medido en prod: en Morelia, el mismo concepto y departamento
 * con dos proyectos; mostrar sólo el departamento dejaba los dos renglones idénticos. Vacío si su texto no se repite.
 */
export function distintivoDeReparto(partes: readonly ParteRepartoDto[], ofrecidos: readonly (readonly ParteRepartoDto[])[]): string {
  const texto = repartoEnUnaLinea(partes);
  const iguales = ofrecidos.filter((o) => repartoEnUnaLinea(o) === texto && firmaDeReparto(o) !== firmaDeReparto(partes));
  if (!iguales.length) return '';
  const de = (ps: readonly ParteRepartoDto[], k: 'proyecto' | 'departamento') => Array.from(new Set(ps.map((p) => String(p[k]).trim()))).sort().join(', ');
  const out: string[] = [];
  if (iguales.some((o) => de(o, 'proyecto') !== de(partes, 'proyecto'))) out.push(`proyecto ${de(partes, 'proyecto')}`);
  if (iguales.some((o) => de(o, 'departamento') !== de(partes, 'departamento'))) out.push(`departamento ${de(partes, 'departamento')}`);
  return out.join(' · ');
}

/** Al cambiar de sucursal, un reparto de otra sucursal deja de valer (sus proyectos y departamentos son de allá). */
export function alCambiarSucursal(c: CompraTarjetaConEscrituraDto, e: Eleccion, suc: string | null): Eleccion {
  let reparto = e.reparto;
  if (typeof reparto === 'number' && c.opciones_reparto[reparto]?.sucursal !== suc) reparto = null;
  if (reparto === 'propuesta' && !propuestaVisible(c, suc)) reparto = null;
  if (reparto === 'escritura' && !escrituraVisible(c, suc)) reparto = null;
  // De vuelta en su sucursal: lo ya confirmado primero, luego la propuesta; si no, la única forma VISIBLE (nunca una oculta).
  if (reparto === null && escrituraVisible(c, suc)) reparto = 'escritura';
  if (reparto === null && propuestaVisible(c, suc)) reparto = 'propuesta';
  if (reparto === null) { const xs = opcionesSinRepetir(c, suc); if (xs.length === 1) reparto = xs[0].i; }
  return { ...e, sucursal: suc, reparto };
}

/**
 * Al recargar con la ventana abierta, lo elegido se conserva por su FORMA, no por su posición: `opciones_reparto` se
 * ordena por veces y el número podía señalar otra forma (tercera auditoría). Si la forma ya no está, se vuelve a pedir.
 */
export function eleccionTrasRecargar(vieja: CompraTarjetaConEscrituraDto, nueva: CompraTarjetaConEscrituraDto, e: Eleccion): Eleccion {
  if (typeof e.reparto !== 'number') return e;
  const forma = vieja.opciones_reparto[e.reparto];
  const i = forma ? nueva.opciones_reparto.findIndex((o) => o.sucursal === forma.sucursal && mismoReparto(o.partes, forma.partes)) : -1;
  const visible = i >= 0 && opcionesSinRepetir(nueva, e.sucursal).some((x) => x.i === i);
  return { ...e, reparto: visible ? i : null };
}

/** Las partes del reparto elegido. */
export function partesElegidas(c: CompraTarjetaConEscrituraDto, e: Eleccion): ParteRepartoDto[] | null {
  if (e.reparto === 'propuesta') return c.propuesta?.reparto?.partes ?? null;
  if (e.reparto === 'escritura') return c.escritura?.partes ?? null;
  if (typeof e.reparto === 'number') return c.opciones_reparto[e.reparto]?.partes ?? null;
  return null;
}

/** Las facturas que puede elegir: la propuesta, o las candidatas si hay varias. */
export function facturasPosibles(c: CompraTarjetaConEscrituraDto): FacturaRecibidaDto[] {
  const f = c.factura ?? c.propuesta?.factura;
  if (!f) return [];
  if (f.estado === 'una') return [f.factura];
  if (f.estado === 'varias') return f.candidatas;
  return [];
}

/** «La compra no tiene factura» sólo se ofrece si la Suite no encontró UNA factura exacta (poka-yoke). */
export function ofrecerSinFactura(c: CompraTarjetaConEscrituraDto): boolean {
  return c.propuesta?.factura.estado !== 'una' || !!c.escritura?.sin_factura;
}

/** El cuerpo que se manda a confirmar, o lo que falta (en palabras). El servidor vuelve a validar todo. */
export function cuerpo(c: CompraTarjetaConEscrituraDto, e: Eleccion): { ok: true; body: ConfirmarCompraTarjetaBody } | { ok: false; falta: string } {
  const acreedor = c.escritura?.acreedor ?? c.propuesta?.acreedor?.valor;
  if (!acreedor) return { ok: false, falta: BLOQUEO_ACREEDOR };
  if (!e.sucursal) return { ok: false, falta: 'Elige la sucursal' };
  if (!e.factura) return { ok: false, falta: 'Elige la factura' };
  const partes = partesElegidas(c, e);
  if (!partes?.length) return { ok: false, falta: 'Elige el reparto' };
  return {
    ok: true,
    body: {
      statement_line_id: c.id, kepler_branch: e.sucursal, creditor: acreedor, parts: partes,
      invoice_uuid: e.factura === 'sin' ? null : e.factura, without_invoice: e.factura === 'sin',
    },
  };
}

/** ¿Cambió algo de lo elegido de entrada? (para no tirarlo sin preguntar al cerrar la ventana) */
export function eleccionCambio(c: CompraTarjetaConEscrituraDto, e: Eleccion): boolean {
  const i = eleccionInicial(c);
  return i.factura !== e.factura || i.reparto !== e.reparto || i.sucursal !== e.sucursal;
}

/** Un reparto en una línea: «Combustibles ventas $1,000.00 · Combustible traspaso $699.55, con impuestos». */
export function repartoEnUnaLinea(partes: readonly ParteRepartoDto[]): string {
  return `${partes.map((p) => `${textoDelConcepto(p.texto)} ${dinero(p.importe)}`).join(' · ')}, con impuestos`;
}

/** El texto del concepto de Kepler («COMBUSTIBLES VENTAS.») como se lee: «Combustibles ventas». */
export function textoDelConcepto(t: string): string {
  const s = String(t ?? '').trim().replace(/\.+$/, '').toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
}

/**
 * La factura en una línea: serie y folio, día y total con impuestos. La de casetas junta varios cruces: se dice cuál es el
 * de esta compra y se aclara que el total es de la factura entera (si no, parecería que no cuadra).
 */
export function facturaEnUnaLinea(f: FacturaRecibidaDto): string {
  const folio = `${f.serie ?? ''}${f.folio ?? ''}`.trim() || 'sin folio';
  if (f.cruce) return `${folio} · cruce del ${dmy(f.cruce.dia)} por ${dinero(f.cruce.importe)}, de una factura de ${dinero(f.total)} con impuestos`;
  return `${folio} · ${dmy(f.fecha)} · ${dinero(f.total)} con impuestos`;
}

export function dinero(n: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n));
}

/** `2026-11-10` → `10/11/2026`. */
export function dmy(f: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

/** Hasta qué día trae el estado de cuenta (el cargo más reciente que se leyó). `null` = sin compras. */
export function estadoDeCuentaHasta(d: ComprasTarjetaDto): string | null {
  return d.compras.reduce<string | null>((m, c) => (!m || c.fecha_banco > m ? c.fecha_banco : m), null);
}

/** La línea de cómo se escribe, en palabras de quien usa la pantalla. */
export function lineaDeConfiguracion(d: ComprasTarjetaDto): { texto: string; encendida: boolean } {
  const c = d.configuracion;
  if (!c.encendida || !c.cuentas.length || !c.sucursales_encendidas.length) {
    return { texto: 'La escritura en Kepler está apagada: nada se escribe', encendida: false };
  }
  return c.automatico
    ? { texto: 'Lo completo se escribe solo en Kepler cada vez que se sube el estado de cuenta', encendida: true }
    : { texto: 'Cada compra se escribe en Kepler cuando alguien la confirma', encendida: true };
}
