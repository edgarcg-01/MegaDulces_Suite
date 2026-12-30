import {
  warehouseName, type CobroClienteDto, type CobroSinTimbreDto, type CobrosClientesDto, type MotivoCobroAManoDto, type RegistroCobroClienteDto,
} from '@megadulces/contracts';
import { DIAS_DEL_CONTROL } from '../../components/cartera-escritas-suite';
import { coincideBusqueda } from '@megadulces/ui-web';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAU.1.4]` Bancos › Contra Kepler › **Cobros de clientes**: la lógica de la vista, pura (se prueba sin Angular).
 * Ficha: FASE_CC_COMPROBANTES_COBRANZA.md «CC.38 · La pantalla» y FASE_CAU_COBRANZA_AUTOMATICA.md R1. En R1 es la
 * semana EN SOMBRA: la Suite dice qué registraría y, al lado, lo que la persona ya tecleó en Kepler. No escribe.
 */

export type VistaCobros = 'lista' | 'a_mano';
export type Tono = 'ok' | 'bad' | 'muted';

/**
 * `[CAU.8.6]` Quién escribió en Kepler el cobro de este depósito, para la marca de la columna «En Kepler»:
 * la Suite (su registro quedó `escrito`), a mano (Kepler tiene un cobro que la Suite no escribió, o la Suite cedió
 * porque ya estaba) o falta. El detalle de un cobro distinto (otra factura, otro cliente) lo sigue diciendo
 * {@link testigoEnPalabras}.
 */
export function quienEnKepler(x: CobroClienteDto): { quien: 'suite' | 'mano' | 'falta'; folio: string | null } {
  const r = x.registro;
  if (r?.estado === 'escrito') return { quien: 'suite', folio: r.folio ?? null };
  if (x.cobro_kepler) return { quien: 'mano', folio: x.cobro_kepler.folio };
  if (r?.estado === 'cedido') return { quien: 'mano', folio: r.folio ?? null };
  return { quien: 'falta', folio: null };
}

/** La sucursal por su nombre (nunca «06»). */
export const sucursal = (codigo: string): string => warehouseName(codigo);

const dinero = (n: number): string => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `2026-12-11` → `11 dic`. */
export const diaCorto = (f: string): string => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ''}`;
const pesos = (n: number): string[] => [n.toFixed(2), String(Math.round(n))];

/** El cliente por su nombre; sin nombre en la ficha, su clave (es lo único que hay, y se dice que es una clave). */
export function clienteEnPalabras(x: { cliente: string | null; cliente_nombre: string | null }): string {
  if (x.cliente_nombre) return x.cliente_nombre;
  return x.cliente ? `Cliente ${x.cliente} (sin nombre en Kepler)` : 'Sin cliente';
}

/** Cómo se reconoció al cliente, en palabras. */
export function porEnPalabras(x: CobroClienteDto): string {
  if (x.por === 'codigo') return 'por la referencia del depósito';
  if (x.por === 'rfc') return 'por el RFC de quien transfirió';
  return '';
}

export function formaDePago(f: string | null): string {
  return f === '01' ? 'Efectivo' : f === '03' ? 'Transferencia' : '—';
}

/** Por qué un depósito va a mano: la pregunta que contesta la persona. */
export const MOTIVO: Record<MotivoCobroAManoDto, string> = {
  sin_referencia: 'No trae clave ni RFC',
  varios_codigos: 'Trae claves de varios clientes',
  codigo_desconocido: 'La clave no es de ningún cliente',
  rfc_no_identifica: 'El RFC no es de ningún cliente',
  sin_factura_exacta: 'Ninguna factura debe ese importe exacto',
  varias_facturas_exactas: 'Varias facturas deben ese importe',
  varias_cuentas: 'El RFC es de varias cuentas',
  forma_de_pago_desconocida: 'El banco no dice si fue efectivo o transferencia',
  factura_no_fiscal: 'La factura no es fiscal: su cobro no lleva CFDI',
  importe_invalido: 'Importe que no se puede leer',
};

/**
 * Lo que dice Kepler de una propuesta, en palabras. `[CAU.1.3]` Lo que Kepler dice DISTINTO gana siempre (puede ser un
 * cobro duplicado). Luego lo que registró la Suite: el ODS tarda en ver el cobro, y la persona tiene que saber que ya
 * se hizo. Un intento que quedó a medias (`escribiendo` sin fecha en el dato, o `en_duda`) se dice sin confirmar.
 */
export function testigoEnPalabras(x: CobroClienteDto): { texto: string; tono: Tono } {
  const r = x.registro;
  const distinto = esDistinto(x);
  if (r && !distinto) {
    if (r.estado === 'escrito') return { texto: `Registrado por la Suite${r.folio ? ` (${r.folio})` : ''}`, tono: 'ok' };
    if (x.testigo !== 'coincide') {
      if (r.estado === 'cedido') return { texto: `Ya lo tenía Kepler${r.folio ? ` (${r.folio})` : ''}`, tono: 'ok' };
      if (sinConfirmar(x)) return { texto: 'Sin confirmar en Kepler', tono: 'bad' };
      if (r.estado === 'rechazado') return { texto: 'Kepler no lo registró', tono: 'bad' };
    }
  }
  const k = x.cobro_kepler;
  if (x.estado === 'a_mano' && x.testigo === 'coincide') return { texto: `Ya está en Kepler${k ? ` (${k.folio})` : ''}`, tono: 'ok' };
  switch (x.testigo) {
    case 'coincide': return { texto: `Ya registrado igual en Kepler${k ? ` (${k.folio})` : ''}`, tono: 'ok' };
    case 'otra_factura': return { texto: `Kepler lo aplicó a otra factura${k?.facturas.length ? ` (${k.facturas.join(', ')})` : ''}`, tono: 'bad' };
    case 'otro_cliente': return { texto: `Kepler lo registró a otro cliente${k ? ` (${k.cliente})` : ''}`, tono: 'bad' };
    case 'otra_forma_de_pago': return { texto: `Kepler lo registró como ${formaDePago(k?.forma_pago?.trim() ?? null).toLowerCase()}${k ? ` (${k.folio})` : ''}; el banco dice ${formaDePago(x.forma_pago).toLowerCase()}`, tono: 'bad' };
    case 'sin_cobro': return { texto: 'Nadie lo ha registrado en Kepler', tono: 'muted' };
    default: return { texto: '—', tono: 'muted' };
  }
}

/** Kepler dice otra cosa que la propuesta: otra factura, otro cliente u otra forma de pago. */
const esDistinto = (x: CobroClienteDto): boolean =>
  x.testigo === 'otra_factura' || x.testigo === 'otro_cliente' || x.testigo === 'otra_forma_de_pago';

/** Los listos cuya propuesta NO es lo que tecleó la persona: el dato de la semana en sombra, va arriba. */
export function noCoinciden(d: CobrosClientesDto): CobroClienteDto[] {
  return d.renglones.filter((x) => x.estado === 'lista' && esDistinto(x));
}

const sinReferencia = (d: CobrosClientesDto): number => d.resumen.a_mano.sin_referencia ?? 0;
const aManoVisibles = (d: CobrosClientesDto): number => d.renglones.filter((x) => x.estado === 'a_mano').length;
/** `[CAU.4.1]` Los a mano que Crédito ya tecleó en Kepler: se ven al final, pero ya no esperan a nadie. */
const aManoEnKepler = (d: CobrosClientesDto): number => d.renglones.filter((x) => x.estado === 'a_mano' && x.testigo === 'coincide').length;

export function vistaPorDefecto(d: CobrosClientesDto): VistaCobros {
  return d.resumen.listas ? 'lista' : 'a_mano';
}

/** `[CAU.1.3]` Un intento anterior de la Suite que no se sabe si quedó en Kepler. */
export const sinConfirmar = (x: CobroClienteDto): boolean => x.registro?.estado === 'en_duda' || x.registro?.estado === 'escribiendo';

/** Los listos que ya están en Kepler: tecleados igual por la persona o registrados por la Suite (se mueve al registrar). */
const yaEnKepler = (d: CobrosClientesDto): number => d.renglones.filter((x) => x.estado === 'lista'
  && (x.testigo === 'coincide' || x.registro?.estado === 'escrito' || x.registro?.estado === 'cedido')).length;

export function cifras(d: CobrosClientesDto): MetricStripItem[] {
  return [
    { label: 'Se registrarían solos', format: 'number', value: d.resumen.listas,
      sub: `${yaEnKepler(d)} ya están en Kepler`, drill: 'lista', drillLabel: 'Ver los que se registrarían solos' },
    { label: 'A mano, falta decidir', format: 'number', value: aManoVisibles(d) - aManoEnKepler(d), tone: 'muted',
      sub: aManoEnKepler(d) ? `traen clave o RFC · ${aManoEnKepler(d)} más ya están en Kepler` : 'traen clave o RFC',
      drill: 'a_mano', drillLabel: 'Ver los depósitos que van a mano' },
  ];
}

/** El orden: lo que no coincide con Kepler, luego lo que nadie ha registrado (en «a mano», sin testigo), luego lo ya igual. */
const PESO: Record<string, number> = { otra_factura: 0, otro_cliente: 0, otra_forma_de_pago: 0, sin_cobro: 1, coincide: 2 };

/** La lista: vista + búsqueda (cliente, clave, importe, fecha, factura, folio de Kepler, texto del banco). */
export function filas(d: CobrosClientesDto, v: VistaCobros, busqueda: string): CobroClienteDto[] {
  return d.renglones
    .filter((x) => x.estado === v)
    .filter((x) => coincideBusqueda(busqueda, x.fecha_banco, x.evidencia, ...pesos(x.importe), x.factura?.folio, x.cobro_kepler?.folio, x.registro?.folio,
      ...x.cuentas.flatMap((c) => [c.cliente, c.nombre, sucursal(c.sucursal)])))
    .sort((a, b) => (PESO[a.testigo ?? 'sin_cobro'] ?? 3) - (PESO[b.testigo ?? 'sin_cobro'] ?? 3)
      || b.fecha_banco.localeCompare(a.fecha_banco) || b.importe - a.importe);
}

/** La lectura de arriba: de los depósitos del periodo, cuántos saldría registrar solos y si Kepler dice lo mismo. */
export function respuesta(d: CobrosClientesDto): string {
  if (!d.depositos) return 'El banco no muestra depósitos en este periodo';
  const l = d.resumen.listas;
  if (!l) return `Ninguno de los ${d.depositos} depósitos se registraría solo`;
  const mal = noCoinciden(d).length;
  const base = `${l} de ${d.depositos} depósitos se registrarían solos`;
  return mal ? `${base}; en ${mal} Kepler dice otra cosa` : `${base}, y Kepler no dice otra cosa en ninguno`;
}

/** Lo que no se muestra, dicho: los depósitos sin clave ni RFC (la mayoría) no tienen nada que leer aquí. */
export function sinReferenciaEnPalabras(d: CobrosClientesDto): string {
  const n = sinReferencia(d);
  return n ? `${n} depósitos no traen clave ni RFC: no se muestran aquí (están en Ingresos y egresos)` : '';
}

/** `[CAU.1.3]` Dónde registra la Suite desde aquí, en una línea (las sucursales por su nombre). */
export function alcanceEnPalabras(d: CobrosClientesDto): string {
  const activas = d.registro_activo ?? [];
  if (!activas.length) return 'Hoy se registran a mano en Kepler, en todas las sucursales.';
  const n = d.renglones.filter((x) => x.registrable).length;
  const donde = activas.map(sucursal).join(', ');
  return n
    ? `${n} por registrar desde aquí (${donde}); en las demás sucursales, a mano en Kepler.`
    : `Se registran desde aquí en ${donde}; en las demás sucursales, a mano en Kepler.`;
}

/** `[CAU.1.3]` Por qué un depósito listo no se puede registrar desde aquí, en una línea (null = sí se puede, o no aplica). */
export function bloqueoEnPalabras(x: CobroClienteDto): string | null {
  if (x.bloqueo === 'forma_de_pago') return 'Las transferencias se registran a mano en Kepler.';
  if (x.bloqueo === 'sucursal_inactiva') return `En ${x.sucursal ? sucursal(x.sucursal) : 'esta sucursal'} se registra a mano en Kepler.`;
  return null;
}

/**
 * `[CAU.1.3]` La confirmación, en una línea: qué timbra y que no se deshace. Si un intento anterior quedó sin confirmar,
 * lo dice primero (el servidor busca en Kepler antes de repetir, pero la persona puede verlo antes).
 */
export function confirmacionEnPalabras(x: CobroClienteDto): string {
  const suc = x.sucursal ? ` (${sucursal(x.sucursal)})` : '';
  const base = `Kepler timbra el cobro de ${clienteEnPalabras(x)}${suc} por ${dinero(x.importe)} con impuestos a la factura ${x.factura?.folio ?? ''}; no se deshace desde aquí.`;
  return sinConfirmar(x) ? `La vez anterior quedó sin confirmar: búscalo en Kepler antes de registrar otra vez. ${base}` : base;
}

/**
 * `[CAU.1.3]` Lo que contestó el alta, en una línea y con texto propio por estado: el `motivo` del servidor lleva nombres
 * internos y errores de Kepler, no se pinta. `mal` cuando la persona tiene algo que hacer.
 */
export function resultadoEnPalabras(r: RegistroCobroClienteDto): { texto: string; mal: boolean } {
  switch (r.estado) {
    case 'escrito': return { texto: `Registrado en Kepler: cobro ${r.folio}.`, mal: false };
    case 'cedido':
    case 'ya_estaba': return { texto: `Kepler ya lo tenía: cobro ${r.folio}. No se registró otra vez.`, mal: false };
    case 'ocupado': return { texto: 'Ya se está registrando. Espera unos minutos y vuelve a abrirlo.', mal: true };
    case 'en_duda': return { texto: 'No se supo si Kepler lo registró. Búscalo en Kepler antes de repetir.', mal: true };
    case 'rechazado': return { texto: 'Kepler no lo registró. Revisa la factura y los cobros del cliente en Kepler.', mal: true };
    case 'apagado': return { texto: 'En esta sucursal se registra a mano en Kepler.', mal: true };
    case 'no_listo': return { texto: 'Este depósito ya no está listo para registrarse. Vuelve a cargar.', mal: true };
    case 'ensayado': return { texto: 'Ensayo hecho: no se registró nada.', mal: false };
    default: return { texto: 'No se supo si Kepler lo registró. Búscalo en Kepler antes de repetir.', mal: true };
  }
}

/** `[CAU.1.3]` Un error de la petición: 403 es la llave; cualquier otro puede haber timbrado, y así se dice. */
export function errorDeRegistro(status: number | undefined): string {
  return status === 403
    ? 'No tienes la llave de registrar cobros de clientes.'
    : 'No se supo si Kepler lo registró. Vuelve a cargar y búscalo en Kepler antes de repetir.';
}

/**
 * `[CAU.1.3]` La bandeja con la respuesta del alta ya puesta en su renglón, sin volver a leer: lo escrito deja de
 * ofrecerse; lo rechazado o en duda se puede intentar otra vez (el servidor revisa Kepler antes de repetir).
 */
export function conResultado(d: CobrosClientesDto, renglon: string, r: RegistroCobroClienteDto): CobrosClientesDto {
  const renglones = renglonesConResultado(d.renglones, renglon, r);
  return renglones === d.renglones ? d : { ...d, renglones };
}

/** `[CAU.1.7]` Lo mismo sobre una lista de renglones (la de un cliente, en Crédito). Sin nada que poner, la misma lista. */
export function renglonesConResultado(renglones: CobroClienteDto[], renglon: string, r: RegistroCobroClienteDto): CobroClienteDto[] {
  const estado = r.estado === 'ya_estaba' ? 'escrito' : r.estado;
  if (estado !== 'escrito' && estado !== 'cedido' && estado !== 'rechazado' && estado !== 'en_duda') return renglones;
  const hecho = estado === 'escrito' || estado === 'cedido';
  return renglones.map((x) => x.renglon_banco !== renglon ? x : {
    ...x,
    registro: r.estado === 'ya_estaba' && x.registro ? x.registro : { estado, folio: r.folio, nota: r.motivo },
    registrable: hecho ? false : x.registrable,
  });
}

export function importeConImpuestos(n: number): string {
  return `${dinero(n)} con impuestos`;
}

/**
 * `[CAU.1.6]` Un cobro que la Suite registró y que Kepler no timbró, en una línea: cuándo se registró y hace cuánto.
 * Las horas las cuenta el servidor (`horas`); aquí sólo se dicen en días cuando pasan de un día.
 */
export function sinTimbreEnPalabras(x: CobroSinTimbreDto): string {
  const dias = Math.floor(x.horas / 24);
  const hace = dias >= 2 ? `hace ${dias} días` : `hace ${x.horas} horas`;
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(x.registrado_en));
  return `Registrado el ${diaCorto(dia)}, ${hace}, y Kepler no lo timbró`;
}

/** Lo que se hace con un cobro sin timbre. Kepler no vuelve a timbrar uno ya escrito. */
/**
 * Los sin timbre que el control ya no muestra. El control cuenta desde las 00:00 de hace `dias - 1` días, así que se
 * corta en `(dias - 1) × 24` horas: en la orilla uno puede salir en los dos lugares, pero ninguno se queda sin lugar.
 */
export function sinTimbreFueraDelControl(lista: CobroSinTimbreDto[], dias = DIAS_DEL_CONTROL): CobroSinTimbreDto[] {
  return lista.filter((s) => s.horas >= (dias - 1) * 24);
}

export const SIN_TIMBRE_QUE_HACER = 'Kepler no lo vuelve a timbrar: cancélalo en Kepler y regístralo a mano.';
