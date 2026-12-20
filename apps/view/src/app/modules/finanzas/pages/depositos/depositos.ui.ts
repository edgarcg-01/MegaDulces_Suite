import { MOTIVOS_NO_ES_VENTA, compareWarehouseCodes, warehouseName } from '@megadulces/contracts';
import type {
  ColaDeDeposito, CuentaAtrasadaDto, DepositoDelBancoDto, DepositoIdentificadoDto, DepositoNoGuardadoDto, DepositoPorIdentificarDto, DestinoDelDeposito, EstadoEnKepler, FuenteDeIdentificacion,
  HuecoDelEstadoDeCuentaDto, ParteDeTienda,
} from '@megadulces/contracts';

import { money } from '../../../../shared/util';
import { motivoHttp, type ErrorHttpLike } from '../../../almacen/shared/http-motivo';

/**
 * `[CSU.51]` R1 — **Lo que dicen «Depósitos por identificar» y «Depósitos identificados», puro**: días, cuentas, sumas al
 * centavo y frases. Los componentes sólo pintan lo que esto decide.
 */

// ── Listas ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Cómo se llama cada lista en la pantalla, y a quién se le pasa un depósito. */
export const LISTA: Readonly<Record<ColaDeDeposito, { nombre: string; de: string; pasar: string; pasado: string }>> = {
  tiendas: { nombre: 'Sucursales', de: 'de las sucursales', pasar: 'Pasar a sucursales', pasado: 'Pasado a sucursales' },
  telemarketing: { nombre: 'Clientes', de: 'de clientes', pasar: 'Pasar a telemarketing', pasado: 'Pasado a telemarketing' },
  tesoreria: { nombre: 'Lo demás', de: 'de Tesorería', pasar: 'Pasar a Tesorería', pasado: 'Pasado a Tesorería' },
};

export type TipoDeRespuesta = DestinoDelDeposito['tipo'];
/** La respuesta natural de cada lista: con la que abre el panel. */
export const RESPUESTA_DE: Readonly<Record<ColaDeDeposito, TipoDeRespuesta>> = { tiendas: 'tienda', telemarketing: 'cliente', tesoreria: 'no_es_venta' };
export const LISTA_DE: Readonly<Record<TipoDeRespuesta, ColaDeDeposito>> = { tienda: 'tiendas', cliente: 'telemarketing', no_es_venta: 'tesoreria' };

// ── Días (siempre `YYYY-MM-DD`: es el día del banco o de la venta, no un instante) ────────────────────────────────

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const leer = (iso: string): { dia: string; n: number; mes: string } => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return { dia: DIAS[d.getUTCDay()], n: d.getUTCDate(), mes: MESES[d.getUTCMonth()] };
};
const mayus = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** «jue 19» */
export const diaChico = (iso: string): string => { const x = leer(iso); return `${x.dia.slice(0, 3)} ${x.n}`; };
/** «Jue 19» */
export const diaChip = (iso: string): string => mayus(diaChico(iso));
/** «Vie 20 nov» */
export const diaCorto = (iso: string): string => `${diaChip(iso)} ${leer(iso).mes.slice(0, 3)}`;
/** «jueves 19» */
export const diaMedio = (iso: string): string => { const x = leer(iso); return `${x.dia} ${x.n}`; };
export const masDias = (iso: string, n: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** «el viernes 20 de noviembre» · «del 1 al 14 de diciembre» · «del 16 de noviembre al 14 de diciembre» */
export function periodo(desde: string, hasta: string): string {
  const a = leer(desde), b = leer(hasta);
  if (desde === hasta) return `el ${a.dia} ${a.n} de ${a.mes}`;
  return `del ${a.n}${a.mes === b.mes && desde.slice(0, 4) === hasta.slice(0, 4) ? '' : ` de ${a.mes}`} al ${b.n} de ${b.mes}`;
}

/** Lo mismo después de «de»: «del viernes 20 de noviembre», «del 1 al 14 de diciembre». */
export const dePeriodo = (desde: string, hasta: string): string => periodo(desde, hasta).replace(/^el /, 'del ');

/** Con calendarios: el `Date` local del día, y de regreso. */
export const aFecha = (iso: string): Date => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
export const deFecha = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const HORA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
/** «23 nov 9:12», en la hora de México. */
export function cuando(instante: string): string {
  const p = Object.fromEntries(HORA.formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
  return `${p['day']} ${p['month'].replace('.', '').slice(0, 3)} ${Number(p['hour'])}:${p['minute']}`;
}

/** «hace 2 min» si fue hace menos de una hora; si no, la fecha. */
export function haceCuanto(instante: string, ahora: number): string {
  const min = Math.floor((ahora - Date.parse(instante)) / 60_000);
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : cuando(instante);
}

// ── Cuentas e importes ────────────────────────────────────────────────────────────────────────────────────────────

export const centavos = (n: number): number => Math.round(Number(n) * 100);
export const sumar = (xs: readonly { importe: number }[]): number => xs.reduce((s, x) => s + centavos(x.importe), 0) / 100;
export const plural = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

/** «BanBajío 0222»: el banco y los últimos cuatro, como los dice la ficha. */
export const cuentaDe = (d: Pick<DepositoDelBancoDto, 'banco' | 'cuenta'>): string => `${d.banco} ${/^\d{1,3}$/.test(d.cuenta) ? d.cuenta.padStart(4, '0') : d.cuenta}`.trim();

/**
 * Las cuentas a las que les falta el estado de cuenta más nuevo: sus depósitos de después no están en la lista. Nombra las dos
 * más atrasadas. «El estado de cuenta de BBVA 1111 llega al 30 de noviembre y el de BanBajío 0222, al 2 de diciembre.»
 */
export function cuentasAtrasadas(xs: readonly CuentaAtrasadaDto[]): string {
  if (!xs.length) return '';
  const [a, b] = xs, dia = (x: CuentaAtrasadaDto): string => { const d = leer(x.hasta ?? ''); return `al ${d.n} de ${d.mes}`; };
  const uno = a.hasta ? `El estado de cuenta de ${cuentaDe(a)} llega ${dia(a)}` : `No se ha subido el estado de cuenta de ${cuentaDe(a)}`;
  if (!b) return `${uno}.`;
  const dos = b.hasta ? `el de ${cuentaDe(b)}${a.hasta ? ',' : ' llega'} ${dia(b)}` : `tampoco el de ${cuentaDe(b)}`, mas = xs.length - 2;
  return mas ? `${uno}, ${dos}, y ${mas === 1 ? 'otra cuenta va atrasada' : `otras ${mas} cuentas van atrasadas`}.` : `${uno} y ${dos}.`;
}

/**
 * `[CSU.51]` R1.1 — Los días en medio que le faltan al estado de cuenta: sus depósitos de esos días no están en la lista.
 * «Al estado de cuenta de Banamex 9999 le faltan movimientos del martes 8 de diciembre.» Nombra los dos primeros; del resto,
 * cuántos días son.
 */
export function cuentasConHueco(xs: readonly HuecoDelEstadoDeCuentaDto[] = []): string {
  if (!xs.length) return '';
  const [a, b] = xs, resto = xs.slice(2).reduce((n, x) => n + Math.round((Date.parse(x.hasta) - Date.parse(x.desde)) / 86_400_000) + 1, 0);
  const uno = `Al estado de cuenta de ${cuentaDe(a)} le faltan movimientos ${dePeriodo(a.desde, a.hasta)}`;
  if (!b) return `${uno}.`;
  const dos = cuentaDe(b) === cuentaDe(a) ? dePeriodo(b.desde, b.hasta) : `al de ${cuentaDe(b)}, ${dePeriodo(b.desde, b.hasta)}`;
  return resto ? `${uno}, ${dos}, y faltan movimientos de ${resto === 1 ? 'otro día' : `otros ${resto} días`}.` : `${uno} y ${dos}.`;
}

/** Las cuentas de una lista, con cuántos depósitos tiene cada una. */
export function porCuenta(depositos: readonly DepositoDelBancoDto[]): { cuenta: string; n: number }[] {
  const n = new Map<string, number>();
  for (const d of depositos) n.set(cuentaDe(d), (n.get(cuentaDe(d)) ?? 0) + 1);
  return [...n].map(([cuenta, k]) => ({ cuenta, n: k })).sort((a, b) => a.cuenta.localeCompare(b.cuenta, 'es'));
}

/**
 * Lo más viejo primero, y dentro de un día por cuenta y folio: las fichas de una misma vuelta al banco salen juntas. En la
 * lista de clientes, antes va lo que trae algo escrito: es lo que se puede resolver mirando.
 */
export function ordenar<T extends DepositoPorIdentificarDto>(depositos: readonly T[], cola: ColaDeDeposito): T[] {
  const pistas = (d: T): number => (cola !== 'telemarketing' ? 0 : d.pasado ? 0 : d.pista ? 1 : d.dice ? 2 : 3);
  const folio = (d: T): string => (d.referencia ?? '').padStart(20, '0');
  return [...depositos].sort((a, b) => pistas(a) - pistas(b) || a.fecha.localeCompare(b.fecha) || cuentaDe(a).localeCompare(cuentaDe(b), 'es') || folio(a).localeCompare(folio(b)));
}

/** Lo que se puede teclear para encontrarlo: el importe con o sin comas, el folio, lo escrito y el texto del banco. */
export const buscables = (d: DepositoDelBancoDto): string[] => [
  d.importe.toFixed(2), d.importe.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), d.referencia ?? '', d.dice ?? '', d.como_entro, cuentaDe(d), d.texto,
];

/** «$30,047.00», «30047» o «30,047.5» → 30047.5. `null` si no es un importe. */
export function leerImporte(texto: string): number | null {
  const s = texto.replace(/[$\s]/g, '');
  if (!/^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ''));
  return n > 0 ? n : null;
}

// ── Contestar ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Los días que puede ser la venta de estos depósitos: de un mes atrás al primero de ellos. Los tres de antes, a la mano. */
export function diasDeVenta(depositos: readonly { fecha: string }[]): { min: string; max: string; aLaMano: string[] } | null {
  if (!depositos.length) return null;
  const fechas = depositos.map((d) => d.fecha).sort();
  const max = fechas[0], ultima = fechas[fechas.length - 1];
  return { min: masDias(ultima, -31), max, aLaMano: [1, 2, 3].map((n) => masDias(max, -n)) };
}

export interface RenglonDeDia { dia: string | null; importe: string; /** Lo escribió la persona: no se vuelve a calcular. */ tocado: boolean }

/** Lo que falta (o sobra, en negativo) para completar el depósito. `null` si algún importe no se entiende. */
export function faltaPorRepartir(total: number, renglones: readonly RenglonDeDia[]): number | null {
  let c = centavos(total);
  for (const r of renglones) {
    if (!r.importe.trim()) continue;
    const n = leerImporte(r.importe);
    if (n === null) return null;
    c -= centavos(n);
  }
  return c / 100;
}

/** El único renglón que nadie ha escrito lleva lo que falta: ese número no se le pide a nadie. */
export function completarReparto(total: number, renglones: readonly RenglonDeDia[]): RenglonDeDia[] {
  const libres = renglones.filter((r) => !r.tocado);
  if (libres.length !== 1) return [...renglones];
  const falta = faltaPorRepartir(total, renglones.filter((r) => r.tocado));
  return renglones.map((r) => (r.tocado ? r : { ...r, importe: falta !== null && falta > 0 ? conComas(falta) : '' }));
}
export const conComas = (n: number): string => n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ── De quién es ───────────────────────────────────────────────────────────────────────────────────────────────────

export const motivoDe = (categoria: string): string => (MOTIVOS_NO_ES_VENTA as Record<string, string>)[categoria] ?? 'No es venta';
const unicas = (partes: readonly ParteDeTienda[]): string[] => [...new Set(partes.map((p) => p.sucursal))].sort(compareWarehouseCodes);
const juntar = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/** Los días de la venta, del más nuevo al más viejo; o entre cuáles está, si el banco junta el fin de semana. */
function diasDe(d: DestinoDelDeposito & { tipo: 'tienda' }): { dias: string[]; posibles: boolean } {
  const dias = [...new Set(d.partes.flatMap((p) => (p.dia_venta ? [p.dia_venta] : [])))].sort().reverse();
  return dias.length ? { dias, posibles: false } : { dias: [...d.dias_posibles].sort(), posibles: true };
}

/** «Padre Hidalgo» · el nombre del cliente · «Traspaso entre cuentas». */
export function deQuienEs(d: DestinoDelDeposito | null, cliente: string | null): { quien: string; detalle: string | null } {
  if (!d) return { quien: 'Sin dato', detalle: null };
  if (d.tipo === 'no_es_venta') return { quien: motivoDe(d.categoria), detalle: null };
  if (d.tipo === 'cliente') return { quien: cliente ?? `Cliente ${d.cliente}`, detalle: `${warehouseName(d.sucursal)}, ${d.cliente}` };
  return { quien: juntar(unicas(d.partes).map((s) => warehouseName(s))), detalle: null };
}

/** «Jue 19 nov» · «Vie 20 a dom 22» · «Jue 19 y mié 18» · `null` si no es venta de una sucursal. */
export function diaDeLaVenta(d: DestinoDelDeposito | null): string | null {
  if (d?.tipo !== 'tienda') return null;
  const { dias, posibles } = diasDe(d);
  if (!dias.length) return null;
  if (dias.length === 1) return diaCorto(dias[0]);
  return posibles ? `${diaChip(dias[0])} a ${diaChico(dias[dias.length - 1])}` : mayus(juntar(dias.map(diaChico)));
}

/** En una línea: «Padre Hidalgo, jue 19». */
export function enUnaLinea(d: DestinoDelDeposito | null, cliente: string | null): string {
  const { quien } = deQuienEs(d, cliente);
  if (d?.tipo !== 'tienda') return quien;
  const { dias, posibles } = diasDe(d);
  if (!dias.length) return quien;
  return `${quien}, ${posibles && dias.length > 1 ? `${diaChico(dias[0])} a ${diaChico(dias[dias.length - 1])}` : juntar(dias.map(diaChico))}`;
}

const FUENTE: Readonly<Record<Exclude<FuenteDeIdentificacion, 'persona'>, string>> = {
  terminal: 'Terminal de tarjeta', referencia: 'Referencia del depósito', banco: 'Texto del banco', kepler: 'Capturado en Kepler',
};
/** Las formas de saberlo, para el filtro. */
export const FUENTES: readonly { value: FuenteDeIdentificacion; label: string }[] = [
  { value: 'persona', label: 'Alguien lo dijo' }, { value: 'terminal', label: FUENTE.terminal }, { value: 'referencia', label: FUENTE.referencia },
  { value: 'banco', label: FUENTE.banco }, { value: 'kepler', label: FUENTE.kepler },
];
/** «Laura, 23 nov 9:12» · «Terminal de tarjeta». */
export const comoSeSupo = (d: Pick<DepositoIdentificadoDto, 'fuente' | 'persona'>): string => (d.persona ? `${d.persona.por}, ${cuando(d.persona.en)}` : d.fuente === 'persona' ? 'Alguien lo dijo' : FUENTE[d.fuente]);

// ── Contra Kepler ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Pide mirarlo: dicen cosas distintas, o Kepler le puso una venta posterior al depósito. */
export const noCoincide = (d: Pick<DepositoIdentificadoDto, 'en_kepler' | 'dia_imposible'>): boolean => d.en_kepler === 'distinto' || d.dia_imposible;

export const EN_KEPLER: Readonly<Record<EstadoEnKepler, string>> = { coincide: 'Coincide', distinto: 'No coincide', falta: 'Falta capturar', capturado: 'Sólo en Kepler', sin_dato: 'Sin dato' };

const mismaTienda = (a: DestinoDelDeposito | null, b: DestinoDelDeposito | null): boolean =>
  a?.tipo === 'tienda' && b?.tipo === 'tienda' && unicas(a.partes).join() === unicas(b.partes).join();

/** Lo que dice Kepler, dicho corto: si coincide o falta, eso; si no coincide, sólo lo que tiene distinto. */
export function loDeKepler(d: DepositoIdentificadoDto): string {
  if (!noCoincide(d) || !d.kepler) return EN_KEPLER[d.en_kepler];
  if (d.dia_imposible) return `${diaDeLaVenta(d.kepler.destino) ?? 'Otro día'}, posterior al depósito`;
  if (mismaTienda(d.destino, d.kepler.destino)) return diaDeLaVenta(d.kepler.destino) ?? 'Otro día';
  return enUnaLinea(d.kepler.destino, d.kepler.cliente_nombre);
}

/** «8 Esquinas, $13,759.50: aquí es la venta del jueves 19 y en Kepler, la del miércoles 18.» */
export function lecturaDelPrimero(d: DepositoIdentificadoDto): string {
  const { quien } = deQuienEs(d.destino, d.cliente_nombre);
  const base = `${quien}, ${money(d.importe)}`;
  const k = d.kepler?.destino ?? null;
  if (d.dia_imposible) return `${base}: llegó el ${diaMedio(d.fecha)} y Kepler lo tiene en una venta posterior.`;
  if (mismaTienda(d.destino, k) && d.destino?.tipo === 'tienda' && k?.tipo === 'tienda') {
    const [a, b] = [diasDe(d.destino), diasDe(k)];
    if (a.dias.length === 1 && b.dias.length === 1) return `${base}: aquí es la venta del ${diaMedio(a.dias[0])} y en Kepler, la del ${diaMedio(b.dias[0])}.`;
    return `${base}: los días de la venta no son los mismos en Kepler.`;
  }
  return `${base}: en Kepler está como ${enUnaLinea(k, d.kepler?.cliente_nombre ?? null)}.`;
}

// ── Lo que no se guardó ───────────────────────────────────────────────────────────────────────────────────────────

/** «Laura lo puso en Canindo, jue 19, hace 2 min.» · «Tere lo puso a nombre de…» · «Tomás lo puso como préstamo…» */
export function quienGano(a: NonNullable<DepositoNoGuardadoDto['actual']>, ahora: number): string {
  const que = enUnaLinea(a.destino, a.cliente_nombre), siglas = /^[A-ZÁÉÍÓÚÑ]{2}/.test(que);
  const como = a.destino.tipo === 'tienda' ? `en ${que}` : a.destino.tipo === 'cliente' ? `a nombre de ${que}` : `como ${siglas ? que : que.charAt(0).toLowerCase() + que.slice(1)}`;
  return `${a.por} lo puso ${como}, ${haceCuanto(a.en, ahora)}.`;
}

/** Por qué falló. ⛔ `motivoHttp` habla de la bodega y del permiso de inventario: aquí se dice lo de esta pantalla. */
export function porQue(e: ErrorHttpLike | null | undefined, accion: string): string {
  const estado = Number(e?.status ?? 0);
  if (!estado) return `No hubo respuesta del servidor al ${accion}. Revisa tu conexión y vuelve a intentar.`;
  if (estado === 403) return `Tu usuario no tiene permiso para ${accion}. Pídelo a quien administra los permisos.`;
  if (estado >= 500) return `El servidor falló al ${accion} (error ${estado}). Vuelve a intentar; si sigue igual, avisa a sistemas.`;
  return motivoHttp(e, accion);
}
