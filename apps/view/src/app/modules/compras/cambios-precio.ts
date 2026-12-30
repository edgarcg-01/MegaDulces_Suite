import {
  nombreDeUnidad,
  noCuentaContraKepler,
  warehouseName,
  type ProductPriceChangeKind,
  type ProductPriceChangeMatch,
  type ProductPriceChangeStatus,
  type ProductPriceFieldResult,
  type ProductPriceKeplerTable,
  type ProductPriceServerPlanDto,
  type ProductPriceThree,
  type ProductPriceTierScaleInputDto,
  type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { motivoHttp } from '../almacen/shared/http-motivo';

/**
 * `[CPK.1.4]` — Lo que la pantalla de «Cambios de costo y precio» dice en palabras. Funciones PURAS, probadas sin la
 * pantalla. Plan: `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.14.
 *
 *  · Ninguna casilla se nombra por su columna de Kepler (regla 18 de la hoja): «Precio · caja», no `c92`.
 *  · Lo que no se pudo leer se dice «—», nunca cero (regla 19). El tercer descuento de la lista, que Kepler no da a
 *    leer, se dice «Sin dato» (vocabulario): un «—» ahí parecía un descuento vacío.
 *  · Los porcentajes se leen con dos decimales; Kepler guarda el markup con cuatro y el plan escribe esos cuatro.
 *  · Todo monto dice su base (regla 21): el costo de Kepler va sin impuestos; el precio, con los que marca la ficha.
 *  · `[CPK.1.6]` Lo que la Suite ve en Kepler se dice junto a lo aprobado: igual, distinto (con el valor), sin dato, o
 *    falta, en las sucursales donde todavía no llega.
 */

export const TIPO_TEXTO: Record<ProductPriceChangeKind, string> = {
  supplier_cost: 'Costo del proveedor',
  markup: 'Markup',
  price: 'Precio',
  branch_cost: 'Costo de una sucursal',
  volume: 'Precio por volumen',
  price_sheet: 'Markup y precios',
};

export const ESTADO_TEXTO: Record<ProductPriceChangeStatus, string> = {
  proposed: 'Por aprobar',
  approved: 'Aprobado',
  rejected: 'Rechazado',
  cancelled: 'Cancelado',
  expired: 'Vencido',
  captured: 'Visto en Kepler',
};

/** El orden de las opciones del filtro: lo que espera decisión primero; «Visto en Kepler» lo pone el testigo (`[CPK.1.6]`). */
export const ESTADOS_DEL_FILTRO: ProductPriceChangeStatus[] = ['proposed', 'approved', 'rejected', 'expired', 'cancelled', 'captured'];

/** Lo que sigue después de cada estado, en una línea y con las palabras de quien lo usa (regla 14). */
export function queSigue(status: ProductPriceChangeStatus): string {
  switch (status) {
    case 'proposed': return 'Espera a quien aprueba.';
    case 'approved': return 'Captúralo en el Concentrador de Kepler. Al verlo allá, se cierra solo.';
    case 'rejected': return 'No se captura.';
    case 'cancelled': return 'No se captura.';
    case 'expired': return 'Kepler quedó distinto de lo propuesto. Propónlo de nuevo con lo que hay hoy.';
    case 'captured': return 'Ya está en Kepler.';
  }
}

/** Qué cambia, en palabras: el tipo y, si es de una sucursal, cuál (por nombre, nunca por número). */
export function queCambia(kind: ProductPriceChangeKind, branch: string | null): string {
  return kind === 'branch_cost' && branch ? `Costo de ${warehouseName(branch)}` : TIPO_TEXTO[kind];
}

/** La unidad de Kepler en palabras (`CJA` → «caja»), con la conversión de `contracts` (un solo lugar). Sin rótulo: «—». */
export function unidadTexto(rotulo: string | null | undefined): string {
  return nombreDeUnidad(rotulo) || '—';
}

const num = (v: string | null | undefined): number | null => {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Con qué impuestos guarda la ficha su precio: Kepler marca en negativo el impuesto que ya va incluido (`c18` IVA,
 * `c19` IEPS). «Con impuestos» es IVA e IEPS; «con IVA», sólo IVA (no son sinónimos, vocabulario).
 */
export function impuestosDelPrecio(iva: string | null | undefined, ieps: string | null | undefined): string {
  const conIva = (num(iva) ?? 0) < 0;
  const conIeps = (num(ieps) ?? 0) < 0;
  if (conIva && conIeps) return 'con impuestos';
  if (conIva) return 'con IVA';
  if (conIeps) return 'con IEPS';
  return 'sin impuestos';
}

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Dos decimales: un markup derivado de un precio («45.7476 %») se lee «45.75 %». */
const PCT = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function pesos(v: string | null | undefined): string {
  const n = num(v);
  return n == null ? '—' : PESOS.format(n);
}

export function porcentaje(v: string | null | undefined): string {
  const n = num(v);
  return n == null ? '—' : `${PCT.format(n)} %`;
}

type Clase = 'dinero' | 'porcentaje' | 'texto' | 'cantidad';
interface Casilla { table: ProductPriceKeplerTable; row_key: string; field: string }

const PELDANO: Record<string, number> = { c77: 0, c78: 1, c79: 2, c87: 0, c88: 1, c89: 2, c90: 0, c91: 1, c92: 2 };

/** Qué clase de valor guarda una casilla: decide cómo se escribe. */
export function claseDeCasilla(c: Casilla): Clase {
  if (c.table === 'kdpv_prov_prod') return ['c5', 'c6', 'c7'].includes(c.field) ? 'porcentaje' : 'dinero';
  if (c.table === 'kdii') {
    if (c.field === 'c8') return 'texto';
    return ['c87', 'c88', 'c89'].includes(c.field) ? 'porcentaje' : 'dinero';
  }
  if (c.table === 'kdpv_prod_util') return c.field === 'c6' ? 'porcentaje' : c.field === 'c7' ? 'dinero' : 'cantidad';
  // La bitácora: precio anterior, nuevo y diferencia en pesos; el motivo, texto.
  return c.field === 'c9' ? 'texto' : 'dinero';
}

/** El tercer descuento de la lista del proveedor: Kepler no lo da a leer, así que su «antes» siempre falta. */
const esTercerDescuento = (c: Casilla): boolean => c.table === 'kdpv_prov_prod' && c.field === 'c7';

/** El valor de una casilla escrito para leerse: pesos, porcentaje o texto. `null` = «—»; el tercer descuento, «Sin dato». */
export function valorDeCasilla(c: Casilla, v: string | null, nombres: Record<string, string> = {}): string {
  if (v == null || v === '') return esTercerDescuento(c) ? 'Sin dato' : '—';
  const clase = claseDeCasilla(c);
  if (clase === 'dinero') return pesos(v);
  if (clase === 'porcentaje') return porcentaje(v);
  if (clase === 'cantidad') return num(v) == null ? '—' : String(num(v));
  return c.table === 'kdii' && c.field === 'c8' ? proveedorTexto(v, nombres) : v;
}

/** El proveedor por su nombre del catálogo y su clave; sin nombre, la clave sola. */
export function proveedorTexto(clave: string, nombres: Record<string, string>): string {
  const k = (clave ?? '').trim();
  if (!k) return '—';
  const n = nombres[k];
  return n ? `${n} (${k})` : `Proveedor ${k}`;
}

/**
 * La casilla en palabras: «Precio · caja», «Lista del proveedor · descuento 1», «Tramo 2 · caja · precio».
 * `unidades` son las tres de la ficha; `nombres`, los del catálogo de proveedores.
 */
export function rotuloDeCasilla(c: Casilla, unidades: ProductPriceThree<string | null>, nombres: Record<string, string> = {}): string {
  const u = (i: number) => unidadTexto(unidades[i]);
  if (c.table === 'kdpv_prov_prod') {
    const quien = `Lista de ${proveedorTexto(c.row_key, nombres)}`;
    if (c.field === 'c4') return `${quien} · costo`;
    if (['c5', 'c6', 'c7'].includes(c.field)) return `${quien} · descuento ${Number(c.field.slice(1)) - 4}`;
    if (['c8', 'c9', 'c10'].includes(c.field)) return `${quien} · total por ${u(Number(c.field.slice(1)) - 8)}`;
    return `${quien} · otra casilla`;
  }
  if (c.table === 'kdii') {
    if (c.field === 'c8') return 'Proveedor de la ficha';
    const p = PELDANO[c.field];
    if (p == null) return 'Otra casilla de la ficha';
    if (['c77', 'c78', 'c79'].includes(c.field)) return `Costo · ${u(p)}`;
    if (['c87', 'c88', 'c89'].includes(c.field)) return `Markup · ${u(p)}`;
    return `Precio · ${u(p)}`;
  }
  if (c.table === 'kdpv_prod_util') {
    const [unidad, nivel] = c.row_key.split('|');
    const base = `Tramo ${nivel ?? '—'} · ${unidadTexto(unidad)}`;
    const que: Record<string, string> = { c4: 'desde', c5: 'hasta', c6: 'markup' };
    return `${base} · ${que[c.field] ?? 'precio'}`;
  }
  const deQue: Record<string, string> = { c6: 'precio anterior', c7: 'precio nuevo', c8: 'diferencia', c9: 'motivo' };
  return `Historial de precios · ${unidadTexto(c.row_key)} · ${deQue[c.field] ?? 'otra casilla'}`;
}

/** Un renglón del plan: la misma casilla con el mismo antes, después y lo visto en Kepler, en una o varias sucursales. */
export interface RenglonDelPlan {
  clave: string;
  rotulo: string;
  antes: string;
  despues: string;
  /** `[CPK.1.6]` Lo que hay en Kepler. `null` = el cambio todavía no se compara. */
  kepler: string | null;
  sucursales: string[];
  /** Es un renglón del historial de precios de Kepler: se muestra plegado, debajo de lo que cambia. */
  historial: boolean;
}

/**
 * Junta el plan por casilla: en un producto homogéneo, las nueve sucursales cambian igual y se dice una vez («Las 9»).
 * Conserva el orden de Kepler (lista, ficha, historial, tramos) en que llega del servidor.
 */
export function agruparPlan(
  servers: ProductPriceServerPlanDto[],
  unidades: ProductPriceThree<string | null>,
  nombres: Record<string, string> = {},
  motivoTecleado?: string,
): RenglonDelPlan[] {
  const porClave = new Map<string, RenglonDelPlan>();
  for (const s of servers) {
    for (const f of s.fields) {
      const clave = [f.table, f.row_key, f.field, f.old_value ?? '∅', f.new_value, f.result ?? '', f.observed_value ?? '∅'].join('\u0001');
      const r = porClave.get(clave);
      if (r) { r.sucursales.push(s.server); continue; }
      const historial = f.table === 'kdpv_bitacora_precios';
      // En la vista previa el servidor no recibe el motivo: el historial dice el que se está escribiendo, no un marcador.
      const motivoDelHistorial = historial && f.field === 'c9' && motivoTecleado !== undefined;
      porClave.set(clave, {
        clave,
        rotulo: rotuloDeCasilla(f, unidades, nombres),
        antes: valorDeCasilla(f, f.old_value, nombres),
        despues: motivoDelHistorial ? (motivoTecleado.trim() || '—') : valorDeCasilla(f, f.new_value, nombres),
        kepler: enKeplerTexto(f, nombres),
        sucursales: [s.server],
        historial,
      });
    }
  }
  return [...porClave.values()];
}

/** `[CPK.1.6]` Lo que hay en Kepler en una casilla del plan. `null` = el cambio todavía no se compara. */
export function enKeplerTexto(
  c: Casilla & { result?: ProductPriceFieldResult; observed_value?: string | null },
  nombres: Record<string, string> = {},
): string | null {
  switch (c.result) {
    case 'equal': return 'Igual';
    case 'different': return `Distinto: ${valorDeCasilla(c, c.observed_value ?? null, nombres)}`;
    case 'not_seen': return 'Sin dato';
    case 'pending': return 'Falta';
    default: return null;
  }
}

/** `[CPK.1.6]` ¿Ya se compara contra Kepler? Con una sola casilla vista basta para mostrar la columna. */
export function seComparaConKepler(servers: ProductPriceServerPlanDto[]): boolean {
  return servers.some((s) => s.fields.some((f) => f.result != null && f.result !== 'pending'));
}

/** `[CPK.1.6]` Visto en Kepler: cómo quedó contra lo aprobado, en una línea. */
export function comparacionTexto(match: ProductPriceChangeMatch | null | undefined): string | null {
  switch (match) {
    case 'match': return 'Igual a lo aprobado';
    case 'mismatch': return 'Con casillas distintas de lo aprobado';
    case 'partial': return 'Con casillas sin dato en Kepler';
    default: return null;
  }
}

/**
 * `[CPK.1.6]` Un cambio aprobado que ya empezó a verse en Kepler: dónde está igual, dónde distinto, dónde no se pudo
 * ver y dónde falta, por nombre de sucursal. `null` = todavía no se ve en ninguna.
 */
export function avanceEnKepler(servers: ProductPriceServerPlanDto[]): string | null {
  if (!seComparaConKepler(servers)) return null;
  const igual: string[] = [], distinto: string[] = [], sinDato: string[] = [], falta: string[] = [];
  for (const s of servers) {
    // El tercer descuento y el motivo del historial no dicen si quedó igual: la misma regla que el testigo.
    const r = s.fields.filter((f) => !noCuentaContraKepler(f.table, f.field)).map((f) => f.result ?? 'pending');
    if (r.length && r.every((x) => x === 'equal')) igual.push(s.server);
    else if (r.includes('different')) distinto.push(s.server);
    else if (r.includes('not_seen')) sinDato.push(s.server);
    else falta.push(s.server);
  }
  const total = servers.length;
  const donde = (cs: string[]) => (total > 1 && cs.length === total ? `las ${total}` : cs.map((c) => warehouseName(c)).join(', '));
  const partes = [
    igual.length ? `igual en ${donde(igual)}` : '',
    distinto.length ? `distinto en ${donde(distinto)}` : '',
    sinDato.length ? `sin dato en ${donde(sinDato)}` : '',
    falta.length ? `falta en ${donde(falta)}` : '',
  ].filter(Boolean);
  return `En Kepler: ${partes.join(' · ')}`;
}

/** Lo que cambia de la ficha, en una línea por casilla: «Precio · caja: $10.00 → $11.00 (+10 %)». Arriba del plan. */
export interface LineaDelResumen { rotulo: string; antes: string; despues: string; cambio: string | null }

export function resumenDelPlan(servers: ProductPriceServerPlanDto[], unidades: ProductPriceThree<string | null>): LineaDelResumen[] {
  const vistas = new Map<string, LineaDelResumen>();
  for (const s of servers) {
    for (const f of s.fields) {
      if (f.table !== 'kdii' || PELDANO[f.field] == null || vistas.has(f.field)) continue;
      const a = num(f.old_value), d = num(f.new_value);
      const dinero = claseDeCasilla(f) === 'dinero';
      const cambio = dinero && a != null && d != null && a !== 0 ? `${d >= a ? '+' : '−'}${PCT.format(Math.abs(((d - a) / a) * 100))} %` : null;
      vistas.set(f.field, { rotulo: rotuloDeCasilla(f, unidades), antes: valorDeCasilla(f, f.old_value), despues: valorDeCasilla(f, f.new_value), cambio });
    }
  }
  // Orden de la ficha: costos, markups y precios, de la unidad menor a la mayor.
  return ['c77', 'c78', 'c79', 'c87', 'c88', 'c89', 'c90', 'c91', 'c92'].map((c) => vistas.get(c)).filter((x): x is LineaDelResumen => !!x);
}

/**
 * Lo que dice debajo de cada descuento de la lista: el de hoy. El tercero no se lee de Kepler: se dice «sin dato» y
 * qué pasa si se deja vacío (el plan escribe 0). Sin renglón de lista, los tres son «—».
 */
export function hoyDelDescuento(i: number, valor: string | null | undefined, conRenglon: boolean): string {
  if (i === 2 && conRenglon && num(valor) == null) return 'Hoy: sin dato; si lo dejas vacío, se escribe 0';
  return `Hoy: ${porcentaje(valor)}`;
}

/**
 * La lectura de los precios por volumen del plan, en una línea (regla 15): conservan el markup de su tramo, y cuántos
 * se mueven un centavo por redondeo, para que nadie busque un error donde sólo hay redondeo. Cada tramo cuenta una vez
 * aunque cambie en las nueve sucursales. Sin precios de tramo en el plan: `null`.
 */
export function notaDeTramos(servers: ProductPriceServerPlanDto[]): string | null {
  const tramos = new Map<string, boolean>(); // unidad|nivel → se mueve a lo más un centavo
  for (const s of servers) {
    for (const f of s.fields) {
      if (f.table !== 'kdpv_prod_util' || f.field !== 'c7') continue;
      const a = num(f.old_value), d = num(f.new_value);
      const dif = a != null && d != null ? Math.abs(d - a) : null;
      const centavo = dif != null && dif > 0.000001 && dif <= 0.010001;
      tramos.set(f.row_key, (tramos.get(f.row_key) ?? false) || centavo);
    }
  }
  if (!tramos.size) return null;
  const base = 'Los precios por volumen conservan el markup de su tramo';
  const n = [...tramos.values()].filter(Boolean).length;
  if (!n) return `${base}.`;
  return `${base}; ${n === 1 ? 'uno se mueve' : `${n} se mueven`} un centavo por redondeo.`;
}

/** Los avisos del plan, una vez cada uno, con dónde: «En todas las sucursales: …» o los nombres. */
export function avisosDelPlan(servers: ProductPriceServerPlanDto[]): string[] {
  const donde = new Map<string, string[]>();
  for (const s of servers) for (const n of s.notices) donde.set(n, [...(donde.get(n) ?? []), s.server]);
  return [...donde].map(([n, ss]) => `${servers.length > 1 && ss.length === servers.length ? 'En todas las sucursales' : ss.map((c) => warehouseName(c)).join(', ')}: ${n}`);
}

/**
 * El error de esta pantalla en palabras. Un 403 trae del servidor su porqué («quien propone no aprueba…»): se respeta;
 * sin porqué, se dice que falta la llave. Lo demás, con el traductor compartido.
 */
export function motivoDelCambio(e: unknown, accion: string): string {
  const x = e as { status?: number; error?: { message?: unknown } | null } | null;
  const status = Number(x?.status ?? 0);
  const m = x?.error?.message;
  const texto = Array.isArray(m) ? m.join(' ') : typeof m === 'string' ? m : '';
  // El traductor compartido nació en la bodega: sin respuesta y sin encontrar, aquí se dice con palabras de Compras.
  if (!status) return `No hubo respuesta del servidor al ${accion}. Revisa la conexión y vuelve a intentar.`;
  if (status === 403) {
    if (texto && !/^forbidden/i.test(texto)) return texto;
    return `Tu usuario no tiene la llave para ${accion}. Pídela a quien reparte los permisos.`;
  }
  if (status === 404 && !texto) return 'No se encontró el cambio o el producto. Recarga la lista.';
  return motivoHttp(e as never, accion);
}

/** En qué sucursales: «Las 9» si son todas las del plan; si no, sus nombres. */
export function sucursalesTexto(codigos: string[], total: number): string {
  if (total > 1 && codigos.length === total) return `Las ${total}`;
  return codigos.map((c) => warehouseName(c)).join(', ');
}

/**
 * Postel: liberal al recibir. Acepta «$1,250.50», «12 %», «  3.5 » y devuelve el decimal limpio («1250.50»); lo que no
 * es un número no se adivina: `null`. Hasta 6 decimales, como el servidor.
 */
export function normalizarDecimal(v: string | null | undefined): string | null {
  const s = String(v ?? '').replace(/[\s$%,]/g, '');
  if (!s) return null;
  return /^-?\d{1,9}(\.\d{1,6})?$/.test(s) ? s : null;
}

/** Lo que se teclea en la captura, como texto crudo. */
export interface CapturaDeCambio {
  product_code: string;
  kind: ProductPriceChangeKind;
  supplier_code: string;
  cost: string;
  discounts: [string, string, string];
  markups: [string, string, string];
  prices: [string, string, string];
  /** `volume`: las unidades que se tocaron, con sus niveles ya completos. `null` = falta algo o no se tocó nada. */
  tiers?: ProductPriceTierScaleInputDto[] | null;
  branch: string;
  reason: string;
  evidence_key: string | null;
}

/**
 * La propuesta que se manda al servidor, o `null` si todavía falta algo para pedir el plan. El motivo no se exige para
 * la vista previa (el servidor tampoco): sí para proponer. Un campo de unidad vacío es «esa unidad no cambia».
 */
export function armarPropuesta(c: CapturaDeCambio): ProposeProductPriceChangeDto | null {
  const codigo = c.product_code.trim();
  if (!codigo) return null;
  const base: ProposeProductPriceChangeDto = { product_code: codigo, kind: c.kind, reason: c.reason.trim() };
  if (c.evidence_key) base.evidence_url = c.evidence_key;
  if (c.kind === 'supplier_cost' || c.kind === 'branch_cost') {
    const costo = normalizarDecimal(c.cost);
    if (!costo || !c.supplier_code.trim()) return null;
    const descuentos = c.discounts.map((d) => (d.trim() === '' ? '0' : normalizarDecimal(d)));
    if (descuentos.some((d) => d == null)) return null;
    base.supplier_code = c.supplier_code.trim();
    base.cost = costo;
    base.discounts = descuentos as [string, string, string];
    if (c.kind === 'branch_cost') {
      if (!/^[0-9]{2}$/.test(c.branch)) return null;
      base.branch = c.branch;
    }
    return base;
  }
  if (c.kind === 'volume') return c.tiers?.length ? { ...base, tiers: c.tiers } : null;
  const valores = (c.kind === 'markup' ? c.markups : c.prices).map((v) => (v.trim() === '' ? null : normalizarDecimal(v)));
  // Un campo con texto que no es número frena; los vacíos no cambian esa unidad; tiene que haber al menos uno.
  if ((c.kind === 'markup' ? c.markups : c.prices).some((v, i) => v.trim() !== '' && valores[i] == null)) return null;
  if (valores.every((v) => v == null)) return null;
  if (c.kind === 'markup') base.markups = valores as ProductPriceThree<string | null>;
  else base.prices = valores as ProductPriceThree<string | null>;
  return base;
}

export const MOTIVO_MAXIMO = 80;

/** El motivo para proponer: de 3 a 80 letras (va a la bitácora de precios de Kepler). */
export function motivoValido(m: string): boolean {
  const t = m.trim();
  return t.length >= 3 && t.length <= MOTIVO_MAXIMO;
}

const FECHA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** La fecha y hora en la de México (no la del navegador ni UTC). Sin fecha: «—». */
export function fechaMx(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : FECHA.format(d);
}

/** Hace cuánto, en palabras: «hace 5 min», «hace 3 h», «hace 2 días». Sin fecha: «—». */
export function haceCuanto(iso: string | null | undefined, ahora: number = Date.now()): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const min = Math.max(0, Math.floor((ahora - t) / 60000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}
