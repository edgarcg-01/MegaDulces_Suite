import { warehouseName } from '@megadulces/contracts';
import type { DepositoClase, DepositoCobro, DepositoCuentaSinDescarga, DepositosRespuesta } from '@megadulces/contracts';

/**
 * `[CAU.8.3]` Lo que la pantalla «Depósitos» calcula sin base: los filtros, los totales y los textos. Vive aparte del componente
 * para probarlo sin montar nada.
 *
 * ⛔ **Un solo universo para toda la pantalla**: los cobros que trae la respuesta, o sea los del periodo (de todas las clases) más
 * los de antes del periodo que siguen sin estar en el banco (D22). La tira, el filtro por sucursal, la lista y su total salen de
 * esa misma lista, y cada cifra que mezcla periodo y «de antes» lo dice en su rótulo (auditoría del 2026-12-21, hallazgo 1).
 */

export type FiltroClase = DepositoClase | 'todos';
/** `[CAU.8.6]` Quién escribió el cobro en Kepler: el filtro de la pantalla. */
export type FiltroKepler = 'todos' | 'suite' | 'mano';

export const ETIQUETA_CLASE: Record<DepositoClase, string> = {
  falta_depositar: 'Falta depositar',
  falta_ligar: 'Falta ligar',
  no_se_sabe: 'Todavía no se sabe',
  en_banco: 'En el banco',
  otro: 'En otra cuenta',
};

/**
 * Un cobro «en el banco» que la conciliación ligó con un pase débil: se dice «probable», como en Cortes, que usa la misma pieza
 * (auditoría del 2026-12-21 v2, hallazgo 1: dos pantallas decían cosas distintas del mismo cobro).
 */
export const esProbable = (c: Pick<DepositoCobro, 'clase' | 'renglones'>): boolean => c.clase === 'en_banco' && c.renglones.some((r) => r.debil);

/** Lo que dice la columna y el panel de un cobro. */
export function etiquetaDe(c: Pick<DepositoCobro, 'clase' | 'renglones'>): string {
  return esProbable(c) ? 'En el banco, probable' : ETIQUETA_CLASE[c.clase];
}

export interface Cifra { cobros: number; monto: number }

const cero = (): { cobros: number; c: number } => ({ cobros: 0, c: 0 });
const centavos = (m: number): number => Math.round(Number(m) * 100);
const deCentavos = (x: { cobros: number; c: number }): Cifra => ({ cobros: x.cobros, monto: x.c / 100 });

/** Suma en centavos: con 1,900 renglones, sumar pesos flotantes deja centavos sueltos. */
export function sumar(cobros: ReadonlyArray<Pick<DepositoCobro, 'monto'>>): Cifra {
  const t = cero();
  for (const c of cobros) { t.cobros += 1; t.c += centavos(c.monto); }
  return deCentavos(t);
}

/** Las clases que pueden traer cobros de antes del periodo: todo lo que no está confirmado en el banco. */
type ClaseConAntes = 'falta_depositar' | 'falta_ligar' | 'no_se_sabe' | 'otro';

export interface Resumen {
  falta_depositar: Cifra;
  falta_ligar: Cifra;
  no_se_sabe: Cifra;
  en_banco: Cifra;
  otro: Cifra;
  total: Cifra;
  /** Lo que no está confirmado en el banco: todas las clases menos «en el banco». */
  sin_confirmar: Cifra;
  /** La parte de cada clase que es de antes del periodo (ya está dentro de la clase). */
  antes: Record<ClaseConAntes, Cifra>;
  /** De «en el banco», cuántos ligó un pase débil (se dicen «probable»). */
  probables: number;
}

export function resumir(cobros: ReadonlyArray<DepositoCobro>): Resumen {
  const by: Record<DepositoClase, { cobros: number; c: number }> = { falta_depositar: cero(), falta_ligar: cero(), no_se_sabe: cero(), en_banco: cero(), otro: cero() };
  const antes: Record<ClaseConAntes, { cobros: number; c: number }> = { falta_depositar: cero(), falta_ligar: cero(), no_se_sabe: cero(), otro: cero() };
  const tot = cero();
  const sin = cero();
  let probables = 0;
  for (const c of cobros) {
    const m = centavos(c.monto);
    by[c.clase].cobros += 1; by[c.clase].c += m;
    tot.cobros += 1; tot.c += m;
    if (c.clase !== 'en_banco') { sin.cobros += 1; sin.c += m; }
    if (esProbable(c)) probables += 1;
    if (c.antes_del_rango && c.clase in antes) { antes[c.clase as ClaseConAntes].cobros += 1; antes[c.clase as ClaseConAntes].c += m; }
  }
  return {
    falta_depositar: deCentavos(by.falta_depositar), falta_ligar: deCentavos(by.falta_ligar), no_se_sabe: deCentavos(by.no_se_sabe),
    en_banco: deCentavos(by.en_banco), otro: deCentavos(by.otro), total: deCentavos(tot), sin_confirmar: deCentavos(sin),
    antes: {
      falta_depositar: deCentavos(antes.falta_depositar), falta_ligar: deCentavos(antes.falta_ligar), no_se_sabe: deCentavos(antes.no_se_sabe),
      otro: deCentavos(antes.otro),
    },
    probables,
  };
}

export interface OpcionSucursal { value: string; label: string; count: number }

/**
 * El filtro por sucursal: «Todas» y cada sucursal con cobros, con cuántos tiene de la tarjeta elegida (por omisión, «Falta
 * depositar»): el número junto a la sucursal es el que la lista da al elegirla (auditoría v2, hallazgo 6). La que más tiene,
 * primero. La sucursal se nombra, nunca se numera.
 */
export function opcionesSucursal(cobros: ReadonlyArray<DepositoCobro>, clase: FiltroClase = 'falta_depositar'): OpcionSucursal[] {
  const falta = new Map<string, number>();
  for (const c of cobros) falta.set(c.sucursal, (falta.get(c.sucursal) ?? 0) + (clase === 'todos' || c.clase === clase ? 1 : 0));
  const total = [...falta.values()].reduce((a, n) => a + n, 0);
  const suc = [...falta.entries()]
    .map(([s, n]) => ({ value: s, label: warehouseName(s), count: n }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return [{ value: '', label: 'Todas', count: total }, ...suc];
}

export interface Filtros {
  clase: FiltroClase;
  sucursal: string | null;
  /** `[CAU.8.6]` Acota, igual que la sucursal, toda la pantalla. Sin él, todos. */
  kepler?: FiltroKepler;
}

export function filtrar(cobros: ReadonlyArray<DepositoCobro>, f: Filtros): DepositoCobro[] {
  return cobros.filter((c) => (f.clase === 'todos' || c.clase === f.clase) && (!f.sucursal || c.sucursal === f.sucursal)
    && (!f.kepler || f.kepler === 'todos' || c.escrito_por === f.kepler));
}

/**
 * `[CAU.8.6]` Las opciones del filtro «Quién lo escribió en Kepler», con cuántos cobros da cada una sobre la lista de la pantalla
 * (la clase y la sucursal elegidas): el número es el que la lista va a mostrar. Un cobro sin dato sólo cuenta en «Todos».
 */
export function opcionesKepler(cobros: ReadonlyArray<DepositoCobro>): Array<{ value: string; label: string; count: number }> {
  const suite = cobros.filter((c) => c.escrito_por === 'suite').length;
  const mano = cobros.filter((c) => c.escrito_por === 'mano').length;
  return [{ value: '', label: 'Todos', count: cobros.length }, { value: 'suite', label: 'La Suite', count: suite }, { value: 'mano', label: 'A mano', count: mano }];
}

/** `[CAU.8.6]` Lo que dice el Excel en «En Kepler». Sin dato no es «a mano». */
export function textoKepler(c: Pick<DepositoCobro, 'escrito_por'>): string {
  return c.escrito_por === 'suite' ? 'Lo escribió la Suite' : c.escrito_por === 'mano' ? 'Capturado a mano' : 'Sin dato';
}

/**
 * `[CAU.8.6]` El aviso de un cobro capturado a mano que podría repetir uno de la Suite. Es un posible: el importe solo no identifica
 * a nadie, así que dice qué revisar y no qué hacer en Kepler.
 */
export function textoDuplicado(c: Pick<DepositoCobro, 'duplica_a'>): string | null {
  return c.duplica_a
    ? `Podría repetir el cobro ${c.duplica_a}, que escribió la Suite: mismo importe y fechas cercanas. Revisa si es el mismo depósito.`
    : null;
}

/** Los campos que encuentra el buscador: cliente (nombre y clave), folio, vendedor, la sucursal por su nombre y su código, y la cuenta. */
export function camposBuscables(c: DepositoCobro): Array<string | null> {
  return [c.cliente_nombre, c.cliente_code, c.folio, c.vendedor_nombre, c.vendedor_code, warehouseName(c.sucursal), c.sucursal,
    c.cuenta_nombre, c.cuenta_bancos];
}

const FECHA = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const FECHA_ANIO = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });

/** `YYYY-MM-DD` → «31 ago» (o «31 ago 2025» si no es de este año). Sin fecha, «—». */
export function fechaCorta(iso: string | null | undefined, hoy?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return '—';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (hoy && hoy.slice(0, 4) !== m[1] ? FECHA_ANIO : FECHA).format(d).replace('.', '');
}

export const plural = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

export function pesos(m: number): string {
  return Number(m).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** El texto bajo una tarjeta que mezcla periodo y «de antes»: el importe y cuántos son de antes. */
export function subDeClase(c: Cifra, antes: Cifra | null, desde: string, hoy: string): string {
  const base = `${pesos(c.monto)} con impuestos`;
  return antes && antes.cobros ? `${base} · ${antes.cobros.toLocaleString('es-MX')} de antes del ${fechaCorta(desde, hoy)}` : base;
}

/**
 * La respuesta en una línea, arriba de todo (Q.1), del universo que se ve (todas las sucursales o la elegida): cuánto NO está
 * confirmado en el banco y de qué se compone. «Todo en el banco» sólo si todos lo están (auditoría v2, hallazgo 4: el titular
 * contaba sólo «Falta depositar» y callaba lo que falta ligar y lo que no se sabe).
 */
export function respuesta(r: Resumen, desde: string, hoy: string): string {
  if (!r.total.cobros) return 'No hay cobros de crédito en estas fechas.';
  if (!r.sin_confirmar.cobros) {
    return r.probables
      ? `Todos los cobros de estas fechas están en el banco; en ${plural(r.probables, 'cobro', 'cobros')} es probable, no seguro.`
      : 'Todos los cobros de estas fechas ya están en el banco.';
  }
  const partes = ([
    ['falta depositar', r.falta_depositar.cobros], ['falta ligar', r.falta_ligar.cobros],
    ['todavía no se sabe', r.no_se_sabe.cobros], ['en otra cuenta', r.otro.cobros],
  ] as const).filter(([, n]) => n).map(([t, n]) => `${t} ${n.toLocaleString('es-MX')}`);
  const a = r.antes.falta_depositar.cobros + r.antes.falta_ligar.cobros + r.antes.no_se_sabe.cobros + r.antes.otro.cobros;
  const antes = a ? ` ${plural(a, 'es', 'son')} de antes del ${fechaCorta(desde, hoy)}.` : '';
  return `${plural(r.sin_confirmar.cobros, 'cobro', 'cobros')} sin confirmar en el banco, ${pesos(r.sin_confirmar.monto)} con impuestos: `
    + `${partes.join(', ')}.${antes}`;
}

/** El universo del número (regla 15 de la hoja): periodo, sucursales y base, y desde cuándo cuenta «lo de antes». */
export function universo(
  resp: Pick<DepositosRespuesta, 'desde' | 'hasta' | 'hoy' | 'conciliacion_desde'>, sucursal: string | null, kepler: FiltroKepler = 'todos',
): string {
  const donde = sucursal ? warehouseName(sucursal) : 'todas las sucursales';
  const quien = kepler === 'suite' ? ' que escribió la Suite en Kepler' : kepler === 'mano' ? ' capturados a mano en Kepler' : '';
  return `Cobros de crédito${quien} del ${fechaCorta(resp.desde, resp.hoy)} al ${fechaCorta(resp.hasta, resp.hoy)}, ${donde}, con impuestos. `
    + `Incluye los de antes (desde el ${fechaCorta(resp.conciliacion_desde, resp.hoy)}) que todavía no están confirmados en el banco.`;
}

/** El título del Excel: dice lo que trae con el filtro y la búsqueda; «lo de antes» sólo si la clase puede traerlo. */
export function tituloExport(
  lista: string, clase: FiltroClase, q: string, resp: Pick<DepositosRespuesta, 'desde' | 'hasta' | 'hoy' | 'conciliacion_desde'>,
): string {
  const antes = clase === 'en_banco' ? '' : ` y los de antes (desde el ${fechaCorta(resp.conciliacion_desde, resp.hoy)}) sin confirmar en el banco`;
  const busca = q.trim() ? ` · búsqueda «${q.trim()}»` : '';
  return `${lista} — pagos del ${fechaCorta(resp.desde, resp.hoy)} al ${fechaCorta(resp.hasta, resp.hoy)}${antes}${busca}; importes con impuestos`;
}

/**
 * Las cuentas cuyo banco no llega, contadas sobre los cobros que se ven (la sucursal elegida): el aviso sigue al filtro y su
 * cifra es la que da «Todavía no se sabe» buscando esa cuenta (auditoría v2, hallazgo 5). Una cuenta sin cobros aquí no avisa.
 */
export function avisosDeCuentas(cuentas: ReadonlyArray<DepositoCuentaSinDescarga>, cobros: ReadonlyArray<DepositoCobro>): DepositoCuentaSinDescarga[] {
  return cuentas.map((cu) => {
    const suyos = cobrosDeCuentaSinBanco(cobros, cu.cuenta_bancos);
    return { ...cu, sucursales: [...new Set(suyos.map((c) => c.sucursal))].sort(), sin_revisar: sumar(suyos) };
  }).filter((cu) => cu.sin_revisar.cobros > 0);
}

/** Los cobros que no se pueden revisar porque el banco de esa cuenta no llega. */
export function cobrosDeCuentaSinBanco(cobros: ReadonlyArray<DepositoCobro>, cuentaBancos: string): DepositoCobro[] {
  return cobros.filter((c) => c.clase === 'no_se_sabe' && c.motivo === 'banco_sin_cargar' && c.cuenta_bancos === cuentaBancos);
}

/** Lo que no se pudo leer, en palabras (la pantalla no lo pinta como dato). */
export function avisosNoMedido(noMedido: ReadonlyArray<string> | null | undefined): string[] {
  const out: string[] = [];
  if (noMedido?.includes('vendedores')) out.push('No se pudo leer el vendedor de cada cliente: la columna dice «Sin dato».');
  if (noMedido?.includes('escritos')) out.push('No se pudo leer qué cobros escribió la Suite en Kepler: la columna «En Kepler» dice «Sin dato».');
  if (noMedido?.includes('posibles')) out.push('No se pudieron buscar depósitos del mismo importe: algunos de «Falta depositar» podrían ser sólo «Falta ligar».');
  return out;
}

/** Lo que dice el panel junto a un abono del banco cuyo importe no es el del cobro (auditoría v2, hallazgo 11). */
export function notaDeAbono(c: Pick<DepositoCobro, 'monto' | 'renglones'>, m: { monto: number; debil: boolean }): string | null {
  const partes: string[] = [];
  if (c.renglones.length === 1 && centavos(m.monto) > centavos(c.monto)) partes.push('El abono es mayor que el cobro: trae también otros cobros.');
  if (m.debil) partes.push('Lo ligó un pase débil de la conciliación: es probable, no seguro.');
  return partes.length ? partes.join(' ') : null;
}

/** Si el servidor subió el inicio del periodo (no hay conciliación antes), se dice. `null` si no lo cambió. */
export function avisoDeInicio(pedido: string | null, resp: Pick<DepositosRespuesta, 'desde' | 'hoy' | 'conciliacion_desde'>): string | null {
  if (!pedido || pedido >= resp.desde) return null;
  return `La conciliación de bancos revisa cobros desde el ${fechaCorta(resp.conciliacion_desde, resp.hoy)}: el periodo empieza ahí.`;
}

/** El nombre de una cuenta como lo dice la columna «Cuenta» (el de Kepler), para que el aviso y la lista digan lo mismo. */
export function nombreDeCuenta(cuentaBancos: string, cobros: ReadonlyArray<DepositoCobro>): string {
  return cobros.find((c) => c.cuenta_bancos === cuentaBancos && c.cuenta_nombre)?.cuenta_nombre ?? cuentaBancos;
}

/** El aviso de una cuenta cuyo banco no llega: qué pasó y qué hacer, en una línea (regla 14). */
export function avisoDeCuenta(c: DepositoCuentaSinDescarga, nombre: string, hoy: string): string {
  const suc = c.sucursales.map((s) => warehouseName(s)).join(' y ');
  return `${nombre} no tiene movimientos del banco desde el ${fechaCorta(c.libro_hasta, hoy)}: `
    + `${plural(c.sin_revisar.cobros, 'cobro', 'cobros')} de ${suc}, ${pesos(c.sin_revisar.monto)} con impuestos, no se pueden revisar. `
    + 'Pide a Tesorería su estado de cuenta.';
}

/** Por qué un cobro está en su clase, para el panel del cobro. Dice qué tiene el banco, no cómo funciona el sistema. */
export function explicacion(c: DepositoCobro, hoy: string): string {
  switch (c.clase) {
    case 'en_banco':
      if (esProbable(c)) return 'La conciliación de bancos lo ligó con un pase débil: es probable que esté, no seguro. Si no es este movimiento, pide a Tesorería que lo revise.';
      return c.renglones.length === 1
        ? 'La conciliación de bancos lo encontró en este movimiento del banco.'
        : 'La conciliación de bancos lo encontró en estos movimientos del banco: el cobro entró repartido.';
    case 'falta_ligar':
      return c.posibles.length === 1
        ? 'La conciliación de bancos no lo ligó, pero este depósito del banco tiene el mismo importe y tampoco está ligado a nada. Si es este, pide a Tesorería que lo ligue.'
        : 'La conciliación de bancos no lo ligó, pero estos depósitos del banco tienen el mismo importe y tampoco están ligados a nada. Si uno es este, pide a Tesorería que lo ligue.';
    case 'falta_depositar':
      return `El estado de cuenta de ${c.cuenta_nombre ?? c.cuenta_bancos ?? 'esa cuenta'} llega hasta el ${fechaCorta(c.libro_hasta, hoy)} y este cobro no aparece.`;
    case 'no_se_sabe':
      if (c.motivo === 'cuenta_sin_bancos') return `Ninguna cuenta de la conciliación de bancos recibe los depósitos de ${c.cuenta_nombre ?? 'esta cuenta de Kepler'}.`;
      if (c.motivo === 'sin_documento') return 'La conciliación de bancos no encuentra este cobro en Kepler.';
      return `El estado de cuenta de ${c.cuenta_nombre ?? c.cuenta_bancos ?? 'esa cuenta'} sólo llega hasta el ${fechaCorta(c.libro_hasta, hoy)}.`;
    default:
      // `otro`: dice a qué clase de cuenta entró, según la pieza de Cortes (auditoría v2, hallazgo 3).
      if (c.estado === 'en_caja_general') return 'Se capturó a una caja y está en Caja General: no entró a un banco por esta cuenta.';
      if (c.estado === 'caja_sin_asiento') return 'Se capturó a una caja y Caja General no lo tiene registrado.';
      if (c.estado === 'puente') return 'Se capturó a una cuenta puente: la conciliación de bancos no lo sigue hasta el banco.';
      if (c.estado === 'sin_cuenta') return 'Su cuenta en Kepler no es de banco ni de caja: la conciliación de bancos no lo sigue.';
      return 'Este cobro no dice a qué cuenta de banco entró.';
  }
}

/** Lo que dice la lista vacía. Si hay cobros que no están claros, no sale como «todo bien». */
export function vacio(clase: FiltroClase, q: string, r: Resumen): { texto: string; bien: boolean } {
  if (q.trim()) return { texto: `Ningún cobro coincide con «${q.trim()}».`, bien: false };
  if (clase !== 'falta_depositar') return { texto: 'No hay cobros con este filtro.', bien: false };
  const dudas = r.no_se_sabe.cobros + r.falta_ligar.cobros + r.otro.cobros;
  return dudas
    ? { texto: `Nada por depositar de lo que se puede revisar; ${plural(dudas, 'cobro todavía no está claro', 'cobros todavía no están claros')}.`, bien: false }
    : { texto: 'Nada por depositar.', bien: true };
}

/** Los filtros en la dirección (T.5): un enlace compartido abre lo mismo. */
export function aParametros(p: { desde: string | null; hasta: string | null; clase: FiltroClase; sucursal: string | null; q: string; kepler?: FiltroKepler }): Record<string, string> {
  const out: Record<string, string> = {};
  if (p.desde) out['desde'] = p.desde;
  if (p.hasta) out['hasta'] = p.hasta;
  if (p.clase !== 'falta_depositar') out['clase'] = p.clase;
  if (p.sucursal) out['sucursal'] = p.sucursal;
  if (p.q.trim()) out['q'] = p.q.trim();
  if (p.kepler && p.kepler !== 'todos') out['kepler'] = p.kepler;
  return out;
}

const CLASES_VALIDAS: readonly FiltroClase[] = ['falta_depositar', 'falta_ligar', 'no_se_sabe', 'en_banco', 'otro', 'todos'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function deParametros(q: { get(k: string): string | null }): { desde: string | null; hasta: string | null; clase: FiltroClase; sucursal: string | null; q: string } {
  const clase = q.get('clase') as FiltroClase | null;
  const desde = q.get('desde');
  const hasta = q.get('hasta');
  return {
    desde: desde && ISO.test(desde) ? desde : null,
    hasta: hasta && ISO.test(hasta) ? hasta : null,
    clase: clase && CLASES_VALIDAS.includes(clase) ? clase : 'falta_depositar',
    sucursal: /^\d{2}$/.test(q.get('sucursal') ?? '') ? q.get('sucursal') : null,
    q: q.get('q') ?? '',
  };
}

/** `[CAU.8.6]` El filtro de Kepler de la dirección; cualquier otro valor, todos. */
export function keplerDeParametros(q: { get(k: string): string | null }): FiltroKepler {
  const k = q.get('kepler');
  return k === 'suite' || k === 'mano' ? k : 'todos';
}

export function isoDeFecha(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fechaDeIso(s: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
