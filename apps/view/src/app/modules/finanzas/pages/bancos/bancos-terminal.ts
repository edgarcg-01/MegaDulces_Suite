import {
  warehouseName, type CobroDobleTerminalDto, type CobrosTerminalKeplerDto, type CorteCobradoDeMasDto, type DiaDetenidoDto, type EscrituraCobroTerminalDto,
  type MotivoDiaDetenidoDto,
} from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CB.104]` Bancos › Contra Kepler › **Cobros de tarjeta**: la lógica de la vista, pura (se prueba sin Angular).
 * Diseño: FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md §4 C3 (los doce pasos de `diseno`).
 */

export type VistaTerminal = 'escritos' | 'cedidos' | 'otros' | 'detenidos';
export type Tono = 'ok' | 'warn' | 'bad' | 'muted';

/** La sucursal por su nombre (nunca «05»): el mismo resolvedor que el resto de la Suite. */
export const sucursal = (codigo: string): string => warehouseName(codigo);

/**
 * Qué detuvo un día, en palabras, y quién lo destraba. `arreglo` ordena lo que pide a una persona:
 *  - `persona`: alguien tiene que hacer algo (la tienda cierra su corte, alguien revisa los cortes);
 *  - `solo`: se destraba sin nadie (llega la descarga, se cierran las cajas);
 *  - `nadie`: hoy no tiene arreglo (el POS registró la tarjeta distinta del banco): espera el detalle del banco;
 *  - `nada`: no falta nada (la tienda ya lo tecleó).
 */
export function motivoEnPalabras(m: MotivoDiaDetenidoDto): { texto: string; quien: string; arreglo: 'persona' | 'solo' | 'nadie' | 'nada' } {
  switch (m) {
    case 'la_tienda_ya_lo_tecleo': return { texto: 'La tienda ya lo tecleó en Kepler', quien: 'Nada que hacer', arreglo: 'nada' };
    case 'descarga_incompleta': return { texto: 'Falta la descarga del banco de los días siguientes', quien: 'Se destraba solo cuando llega', arreglo: 'solo' };
    case 'cajas_abiertas': return { texto: 'Hay cajas del POS sin cerrar ese día', quien: 'Se destraba solo cuando la tienda las cierra', arreglo: 'solo' };
    case 'corte_no_existe': return { texto: 'El corte de una caja no está en Kepler', quien: 'La tienda cierra su corte en Kepler; la Suite lo reintenta sola', arreglo: 'persona' };
    case 'corte_debe_menos': return { texto: 'Los cortes del día deben menos que la tarjeta', quien: 'Revisar los cortes del día en Cortes de sucursales', arreglo: 'persona' };
    case 'sin_combinacion': return { texto: 'Ningún grupo de depósitos iguala la tarjeta que registró el POS', quien: 'Nadie hoy: espera el detalle del banco; mientras, la tienda lo teclea', arreglo: 'nadie' };
    case 'varias_combinaciones': return { texto: 'Más de un grupo de depósitos iguala la tarjeta del día', quien: 'Nadie hoy: espera el detalle del banco; mientras, la tienda lo teclea', arreglo: 'nadie' };
    case 'demasiadas_combinaciones': return { texto: 'Demasiados depósitos para probar todas las combinaciones', quien: 'Nadie hoy: espera el detalle del banco; mientras, la tienda lo teclea', arreglo: 'nadie' };
    case 'deposito_en_dos_dias': return { texto: 'Un depósito cuadra con dos días', quien: 'Nadie hoy: espera el detalle del banco; mientras, la tienda lo teclea', arreglo: 'nadie' };
    default: return { texto: String(m), quien: '—', arreglo: 'nadie' };
  }
}

const hora = (iso: string): string => new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Lo que pasó con un depósito, en palabras: la columna «Estado» y el encabezado del panel. */
export function estadoEnPalabras(e: EscrituraCobroTerminalDto): { texto: string; tono: Tono } {
  switch (e.estado) {
    case 'escrito': return { texto: `Escrito por la Suite · ${e.folio ?? '—'}`, tono: 'ok' };
    case 'cedido': return { texto: `La tienda ya lo tenía · ${e.folio ?? '—'}`, tono: 'muted' };
    case 'rechazado': return e.siguiente_intento
      ? { texto: `Kepler lo rechazó; se reintenta a las ${hora(e.siguiente_intento)}`, tono: 'warn' }
      : { texto: `Kepler lo rechazó y ya no se reintenta: ${e.nota ?? 'sin motivo'}`, tono: 'bad' };
    case 'en_duda': return { texto: 'En duda: la siguiente pasada lo busca en Kepler antes de escribir', tono: 'warn' };
    case 'escribiendo': return { texto: 'Escribiéndose', tono: 'muted' };
    case 'apagado': return { texto: 'No se escribió: la sucursal estaba apagada', tono: 'muted' };
    default: return { texto: String(e.estado), tono: 'muted' };
  }
}

const masNuevoPrimero = <T>(f: (x: T) => string) => (a: T, b: T): number => (f(a) < f(b) ? 1 : f(a) > f(b) ? -1 : 0);

/** Lo que pide a una persona: un rechazo sin más reintentos, un depósito en duda, un día cuyo arreglo es de alguien. */
export function paraAtender(d: CobrosTerminalKeplerDto): { rechazos: EscrituraCobroTerminalDto[]; enDuda: EscrituraCobroTerminalDto[]; dias: DiaDetenidoDto[] } {
  return {
    rechazos: d.escrituras.filter((e) => e.estado === 'rechazado' && !e.siguiente_intento).sort(masNuevoPrimero((e) => e.fecha_banco)),
    enDuda: d.escrituras.filter((e) => e.estado === 'en_duda').sort(masNuevoPrimero((e) => e.fecha_banco)),
    dias: d.detenidos.filter((x) => motivoEnPalabras(x.motivo).arreglo === 'persona').sort(masNuevoPrimero((x) => x.dia)),
  };
}

/** Los cobros dobles, lo más nuevo primero. `null` = sin bitácora: no se sabe (nunca «ninguno»). */
export function cobrosDobles(d: CobrosTerminalKeplerDto): CobroDobleTerminalDto[] | null {
  const c = d.vigia?.cobros_dobles;
  return c ? [...c].sort(masNuevoPrimero((x) => x.fecha_banco)) : null;
}

/**
 * `[CB.103.6]` Los cortes que quedaron cobrados de más (la tienda aplicó su efectivo encima de la tarjeta de la Suite),
 * lo más nuevo primero y, el mismo día, el más grande primero. `null` = sin bitácora: no se sabe (nunca «ninguno»).
 */
export function cortesDeMas(d: CobrosTerminalKeplerDto): CorteCobradoDeMasDto[] | null {
  const c = d.vigia?.cortes_cobrados_de_mas;
  if (c === null) return null;
  return [...(c ?? [])].sort((a, b) => masNuevoPrimero<CorteCobradoDeMasDto>((x) => x.dia_venta ?? '')(a, b)
    || b.de_mas_con_impuestos - a.de_mas_con_impuestos || a.corte.localeCompare(b.corte));
}

/**
 * `[CB.103.7]` Los cortes de más que pide a una PERSONA (la tienda): los que la Suite no corrige sola. Los que sí corrige
 * no van en «Para atender» ni en el número de la pestaña. `null` = sin bitácora.
 */
export function cortesDeMasParaLaTienda(d: CobrosTerminalKeplerDto): CorteCobradoDeMasDto[] | null {
  const c = cortesDeMas(d);
  return c === null ? null : c.filter((x) => x.correccion?.por !== 'suite');
}

/** `[CB.103.7]` Cuántos cortes de más corrige la Suite sola con la siguiente carga del banco. */
export function cortesQueCorrigeLaSuite(d: CobrosTerminalKeplerDto): number {
  return (cortesDeMas(d) ?? []).filter((x) => x.correccion?.por === 'suite').length;
}

/** Lo que aplicó la tienda a un corte, en una línea: «U-A-5 0000901 por $1,000.00, …». */
export function cobrosDeLaTiendaEnPalabras(x: CorteCobradoDeMasDto): string {
  const f = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  return x.cobros_de_la_tienda.map((a) => `${a.documento} ${a.folio} por ${f.format(a.aplicado_con_impuestos)}`).join(', ') || '—';
}

/**
 * La respuesta (Q.1): cuántos escribió la Suite, y de cuántos depósitos probó el día. `null` = no se sabe.
 *
 * ⛔ «Probó el día» cuenta también los días que se detuvieron DESPUÉS de probarse (la tienda ya lo tecleó, falta o sobra
 * el corte): sus depósitos son del día (`renglones_son === 'del_dia'`). Medido en vivo el 2026-12-07: contando sólo lo
 * que está por escribir, la pantalla decía «probó el día de 0 de 743» mientras la tienda tecleaba 138 que la Suite sí
 * había probado. Los candidatos de un día sin combinación NO cuentan: no son de ningún día.
 */
export function respuesta(d: CobrosTerminalKeplerDto): { escritos: number | null; probados: number; depositos: number; yaTecleados: number } {
  const delDia = d.detenidos.filter((x) => x.renglones_son === 'del_dia');
  return {
    escritos: d.resumen.escritos_por_la_suite,
    probados: d.resumen.con_dia_probado + delDia.reduce((s, x) => s + x.depositos, 0),
    depositos: d.resumen.depositos,
    yaTecleados: delDia.filter((x) => x.motivo === 'la_tienda_ya_lo_tecleo').reduce((s, x) => s + x.depositos, 0),
  };
}

/** Los depósitos de un día detenido, en palabras: del día con su importe, candidatos, o ninguno. */
export function depositosEnPalabras(x: DiaDetenidoDto): string {
  if (x.renglones_son === 'candidatos') return `${x.depositos} candidato${x.depositos === 1 ? '' : 's'}`;
  if (x.renglones_son === 'ninguno' || !x.depositos) return '—';
  return String(x.depositos);
}

/** La línea que dice dónde escribe la Suite: lo que el servidor sabe, sin suponer, y por nombre. */
export function lineaDeConfiguracion(d: CobrosTerminalKeplerDto): { texto: string; encendida: boolean } {
  const on = d.configuracion.filter((c) => c.encendida).map((c) => sucursal(c.sucursal));
  const total = d.configuracion.length;
  if (!total) return { texto: 'Ninguna sucursal tiene terminal en este periodo.', encendida: false };
  if (!on.length) {
    return { texto: `La escritura en Kepler está apagada en las ${total} sucursales con terminal: se enciende tienda por tienda (la decide Edgar). Mientras, aquí se ve lo que la Suite haría.`, encendida: false };
  }
  const lista = on.length === 1 ? on[0] : `${on.slice(0, -1).join(', ')} y ${on[on.length - 1]}`;
  const resto = total - on.length;
  const apagadas = resto === 1 ? '; apagada en la otra' : resto ? `; apagada en las otras ${resto}` : '';
  return { texto: `La Suite escribe sola en ${lista}${apagadas}, con cada carga del banco.`, encendida: true };
}

/** `[CB.136.1]` Cuántos días antes de que termine el calendario del banco se avisa. */
export const AVISO_CALENDARIO_DIAS = 21;

const fechaCorta = (f: string): string => { const [a, m, d] = f.split('-'); return `${d}/${m}/${a.slice(2)}`; };
const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000);
const enLista = (xs: string[]): string => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/**
 * `[CB.136.1]` La línea del calendario del banco: con qué se prueba el día de venta, hasta cuándo, y el aviso antes de que
 * se acabe. ⛔ Fuera del calendario declarado la Suite prueba cada día sólo con el banco y el POS, y eso no avisaba nada:
 * medido el 2026-12-14, el calendario probaba la mayoría de lo escrito en diciembre y llegaba al 31/12. `null` = el
 * servidor no mandó el calendario (no se dice nada que no se sabe).
 */
export function lineaDelCalendario(d: CobrosTerminalKeplerDto, hoy: string): { texto: string; aviso: boolean } | null {
  const cal = d.calendario;
  if (!cal) return null;
  if (!cal.sucursales.length) return { texto: 'El calendario del banco no está encendido en ninguna sucursal.', aviso: false };
  if (!cal.hasta) {
    return { texto: `Sin días inhábiles del banco: cada día se prueba sólo con el banco y el POS. Pasa a Sistemas los de ${hoy.slice(0, 4)}.`, aviso: true };
  }
  const siguiente = Number(cal.hasta.slice(0, 4)) + 1;
  if (hoy > cal.hasta) {
    return { texto: `El calendario del banco terminó el ${fechaCorta(cal.hasta)}: cada día se prueba sólo con el banco y el POS. Pasa a Sistemas los días inhábiles de ${siguiente}.`, aviso: true };
  }
  const escritos = d.escrituras.filter((e) => e.estado === 'escrito' && e.prueba);
  const porCalendario = escritos.filter((e) => e.prueba === 'calendario').length;
  const cuantos = escritos.length ? `prueba ${porCalendario} de ${escritos.length} cobros escritos del mes` : '';
  if (diasEntre(hoy, cal.hasta) <= AVISO_CALENDARIO_DIAS) {
    return { texto: `El calendario del banco llega al ${fechaCorta(cal.hasta)}${cuantos ? ' y ' + cuantos : ''}: pasa a Sistemas los días inhábiles de ${siguiente}.`, aviso: true };
  }
  return { texto: `Calendario del banco hasta el ${fechaCorta(cal.hasta)} en ${enLista(cal.sucursales.map(sucursal))}${cuantos ? ' · ' + cuantos : ''}.`, aviso: false };
}

/** `[CB.136.1]` Con qué se probó el día de venta de un cobro, en palabras; `null` si el servidor no lo dijo. */
export function pruebaEnPalabras(e: EscrituraCobroTerminalDto): string | null {
  if (e.prueba === 'calendario') return 'el calendario del banco';
  if (e.prueba === 'combinacion') return 'el banco y el POS al centavo';
  return null;
}

/** La franja de cifras: cada una lleva a su lista (drill = la vista). Lo que no se midió va como «no medido». */
export function cifras(d: CobrosTerminalKeplerDto): MetricStripItem[] {
  const noMedido = { state: 'no_medido' as const, stateNote: 'la bitácora no existe en esta base' };
  const n = (v: number | null) => (v == null ? { value: '—', ...noMedido } : { value: v });
  const dobles = d.vigia?.cobros_dobles;
  return [
    { label: 'Escritos por la Suite', format: 'number', ...n(d.resumen.escritos_por_la_suite), sub: 'su U-A-5 en Kepler', drill: 'escritos', drillLabel: 'Ver los cobros que escribió la Suite' },
    { label: 'Cedidos a la tienda', format: 'number', tone: 'muted', ...n(d.resumen.cedidos_a_la_tienda), sub: 'la tienda lo tecleó antes', drill: 'cedidos', drillLabel: 'Ver los que la tienda ya tenía' },
    { label: 'Días detenidos', format: 'number', tone: 'muted', value: d.detenidos.length, sub: 'con su motivo', drill: 'detenidos', drillLabel: 'Ver los días que no se probaron' },
    { label: 'Cobros dobles', format: 'number', tone: dobles?.length ? 'bad' : 'muted', ...n(dobles ? dobles.length : null), sub: 'la tienda volvió a teclearlo', drill: 'dobles', drillLabel: 'Ir a los cobros dobles' },
  ];
}

/** La vista por defecto: lo que la persona viene a ver. Sin nada escrito, los días detenidos son lo único con contenido. */
export function vistaPorDefecto(d: CobrosTerminalKeplerDto): VistaTerminal {
  return d.escrituras.some((e) => e.estado === 'escrito') ? 'escritos' : 'detenidos';
}

const enVista = (v: VistaTerminal, e: EscrituraCobroTerminalDto): boolean =>
  (v === 'escritos' && e.estado === 'escrito') || (v === 'cedidos' && e.estado === 'cedido')
  || (v === 'otros' && e.estado !== 'escrito' && e.estado !== 'cedido');

const pesos = (n: number): string[] => [n.toFixed(2), String(Math.round(n))];

/** La lista de lo que hizo la Suite: vista + búsqueda (sucursal, folio, importe, fecha), lo más nuevo primero. */
export function filasEscrituras(d: CobrosTerminalKeplerDto, v: VistaTerminal, busqueda: string): EscrituraCobroTerminalDto[] {
  return d.escrituras
    .filter((e) => enVista(v, e))
    .filter((e) => coincideBusqueda(busqueda, sucursal(e.sucursal), e.folio, e.referencia, e.fecha_banco, e.dia_venta, ...pesos(e.importe_con_impuestos), e.nota))
    .sort((a, b) => masNuevoPrimero<EscrituraCobroTerminalDto>((x) => x.fecha_banco)(a, b) || (a.renglon_banco < b.renglon_banco ? -1 : 1));
}

/** La lista de días detenidos: búsqueda (sucursal, motivo, importe, día), lo más nuevo primero. */
export function filasDetenidos(d: CobrosTerminalKeplerDto, busqueda: string): DiaDetenidoDto[] {
  return d.detenidos
    .filter((x) => coincideBusqueda(busqueda, sucursal(x.sucursal), motivoEnPalabras(x.motivo).texto, x.detalle, x.dia,
      ...(x.tarjeta_del_dia_con_impuestos != null ? pesos(x.tarjeta_del_dia_con_impuestos) : []),
      ...(x.importe_con_impuestos != null ? pesos(x.importe_con_impuestos) : [])))
    .sort((a, b) => masNuevoPrimero<DiaDetenidoDto>((x) => x.dia)(a, b) || sucursal(a.sucursal).localeCompare(sucursal(b.sucursal)));
}

/**
 * El rango de días de venta de un periodo `YYYY-MM`: del 1 al último día del mes, o a hoy si el mes no ha terminado.
 * Lo usan la pestaña y el número de la barra de Bancos (una sola regla). `null` = periodo inválido.
 */
export function rangoDelPeriodo(periodo: string, hoy: string): { desde: string; hasta: string } | null {
  if (!/^\d{4}-\d{2}$/.test(periodo)) return null;
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return { desde: `${periodo}-01`, hasta: ultimo < hoy ? ultimo : hoy };
}

/**
 * El trabajo de la pestaña, para su número en la barra de Bancos: los cobros dobles y lo que pide a una persona
 * (`[CB.103.6]`: un corte cobrado de más también: lo corrige la tienda en Kepler).
 * `null` = el vigía no pudo medir (sin bitácora): la pestaña no lleva número, nunca un 0.
 */
export function trabajoDeLaPestana(d: CobrosTerminalKeplerDto): { dobles: number; atender: number } | null {
  const dobles = cobrosDobles(d);
  if (dobles === null) return null;
  const a = paraAtender(d);
  return { dobles: dobles.length, atender: (cortesDeMasParaLaTienda(d)?.length ?? 0) + a.rechazos.length + a.enDuda.length + a.dias.length };
}

/** Cuántas filas tiene cada vista (los conteos del control segmentado). */
export function conteos(d: CobrosTerminalKeplerDto): Record<VistaTerminal, number> {
  return {
    escritos: d.escrituras.filter((e) => enVista('escritos', e)).length,
    cedidos: d.escrituras.filter((e) => enVista('cedidos', e)).length,
    otros: d.escrituras.filter((e) => enVista('otros', e)).length,
    detenidos: d.detenidos.length,
  };
}
