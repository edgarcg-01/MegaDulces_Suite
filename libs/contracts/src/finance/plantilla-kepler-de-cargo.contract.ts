/**
 * `[PGP.216.1]` **La plantilla de Kepler de un renglón de contrato** (anexo CR §3.9). Pedido de Francisco, 2026-12-09:
 * *«revisar en Kepler cómo están capturados para dejar prellenado el departamento, concepto, proyecto y proveedor, para que
 * se case en automático el gasto y se genere desde que se refleja en el estado de cuenta»*.
 *
 * La plantilla dice CÓMO se escribe en Kepler cada cargo de un renglón: a qué acreedor, en qué sucursal, con qué concepto,
 * proyecto y departamento, y de qué forma (un gasto con su pago, el IVA de un gasto, o un pago a un documento que ya existe).
 * Se DERIVA de la historia —cómo capturó Finanzas los cargos de ese renglón— y sólo se guarda cuando Tesorería la confirma
 * (dato propio, HITL). Aquí viven las reglas puras; la lectura de Kepler y la escritura viven en `libs/finance`.
 *
 * *Cifra (prod, 2026-12-09, 446 cargos de 2026 de 45 contratos): 210 llegan a un renglón de gasto legible; de 51 renglones,
 * 24 tienen una forma firme (≥ 75 %), 11 probable, 8 ambigua, 4 de una sola vez y 4 sin historia.*
 */
import type { TipoContratoCargo } from './contratos-de-cargo.contract';
import { TASA_IVA } from './solicitud-gasto.contract';

/**
 * Cómo se escribe en Kepler el cargo de un renglón:
 * - `gasto`: el cargo es un renglón de un gasto `X-A-10` (el suyo o el del mes del contrato) y se paga con un `X-D-26`;
 * - `iva`: el cargo es el IVA de un renglón de gasto: otro pago al MISMO gasto (la forma de `[CB.62]`);
 * - `abono`: el cargo es un pago a un documento que ya está en Kepler (el arrendamiento de la camioneta: un solo gasto del
 *   activo y cada mes un pago a él). No hay gasto nuevo.
 */
export type ModoKeplerCargo = 'gasto' | 'iva' | 'abono';
export const MODOS_KEPLER_CARGO: readonly ModoKeplerCargo[] = ['gasto', 'iva', 'abono'];
export const TEXTO_MODO_KEPLER: Record<ModoKeplerCargo, string> = {
  gasto: 'Gasto con su pago',
  iva: 'IVA de un gasto (otro pago al mismo gasto)',
  abono: 'Pago a un documento que ya está en Kepler',
};

/** Qué tan firme es la plantilla que sale de la historia. */
export type CalidadPlantilla = 'firme' | 'probable' | 'ambigua' | 'una_vez' | 'sin_historia';
export const TEXTO_CALIDAD_PLANTILLA: Record<CalidadPlantilla, string> = {
  firme: 'Firme',
  probable: 'Probable',
  ambigua: 'Ambigua: elige',
  una_vez: 'Una sola vez',
  sin_historia: 'Sin historia en Kepler',
};
/** Firme: la forma más usada en ≥ 75 % de los cargos legibles, al menos 2 veces. Probable: ≥ 50 %, al menos 2 veces. */
export const UMBRAL_FIRME = 0.75;
export const UMBRAL_PROBABLE = 0.5;
/** La calidad con la que la pantalla prellena sola; la ambigua y la sin historia se eligen. */
export const CALIDADES_QUE_PRELLENAN: readonly CalidadPlantilla[] = ['firme', 'probable', 'una_vez'];

/** Tolerancias al casar el importe del cargo con un renglón del gasto (al centavo; el IVA redondea por su lado). */
export const TOLERANCIA_IMPORTE_CARGO = 0.05;
export const TOLERANCIA_IVA_CARGO = 0.1;

/** Un renglón del gasto en Kepler (`kdm6`). */
export interface ParteDeGastoKepler {
  concepto: string;
  cuenta: string;
  proyecto: string;
  departamento: string;
  importe: number;
}

/** El gasto `X-A-10` al que se aplicó el pago de un cargo: cabecera (`kdm1`) y renglones (`kdm6`). */
export interface GastoKeplerDelCargo {
  sucursal: string;
  folio: string;
  acreedor: string;
  fecha: string;
  /** El total del gasto, con IVA (`kdm1.c16`). */
  total: number;
  partes: ParteDeGastoKepler[];
}

/**
 * Un cargo del banco de un renglón y lo que Kepler tiene de él. `gasto` = el gasto al que se aplicó su pago; `null` sin
 * documento, o con un documento que no se deja leer: entonces `ilegible` dice por qué (pago de otro importe, pago aplicado a
 * varios gastos, pago sin gasto…).
 */
export interface CargoConSuGasto {
  fecha: string;
  importe: number;
  gasto: GastoKeplerDelCargo | null;
  ilegible?: string | null;
}

/** La forma en que se escribe un cargo en Kepler. Los códigos son los de Kepler; los nombres los pone quien lee. */
export interface FormaKepler {
  acreedor: string;
  sucursal: string;
  modo: ModoKeplerCargo;
  /** En `abono`, los del renglón del documento (informativos: no se escribe gasto). */
  concepto: string;
  cuenta: string;
  proyecto: string;
  departamento: string;
  /** Sólo en `abono`: el folio del `X-A-10` al que se paga. */
  documento: string | null;
}

export interface FormaUsada {
  forma: FormaKepler;
  /** En cuántos cargos legibles se usó. */
  veces: number;
  /** La fecha del cargo más reciente con esta forma. */
  ultima: string;
  /** El gasto `X-A-10` de ese cargo más reciente: el documento fuente, para ubicarlo en Kepler por su folio. */
  gasto: { sucursal: string; folio: string };
}

export interface PlantillaKeplerPropuesta {
  calidad: CalidadPlantilla;
  /** Los cargos del renglón que se leyeron. */
  cargos: number;
  /** Los que llegan a un renglón de gasto (o a un documento) legible. */
  legibles: number;
  /** Sin ningún documento en Kepler. */
  sin_documento: number;
  /** Con documento que no se deja leer, agrupados por motivo. */
  ilegibles: { motivo: string; cargos: number }[];
  /** Las formas usadas, la más usada primero (empate: la más reciente). */
  formas: FormaUsada[];
  /** La forma con la que se prellena; `null` si es ambigua o no hay historia (se elige). */
  propuesta: FormaKepler | null;
}

const t = (v: unknown): string => String(v ?? '').trim();
const cerca = (a: number, b: number, tol: number): boolean => Math.abs(Number(a) - Number(b)) <= tol + 1e-9;

/**
 * El renglón del gasto que corresponde a UN cargo, y de qué forma. Por orden:
 *  1. el renglón cuyo importe es el del cargo, o el del cargo sin IVA (el banco cobra con IVA; Kepler guarda la base);
 *  2. un gasto de un solo renglón cuyo TOTAL es el del cargo;
 *  3. el renglón del que el cargo es el IVA (`iva`).
 * Si hay dos renglones igual de buenos, no se adivina: `null`.
 */
export function renglonDelCargo(importe: number, gasto: GastoKeplerDelCargo): { parte: ParteDeGastoKepler; modo: 'gasto' | 'iva' } | null {
  const partes = gasto.partes ?? [];
  if (!partes.length) return null;
  const porImporte = partes.filter((p) => cerca(p.importe, importe, TOLERANCIA_IMPORTE_CARGO) || cerca(p.importe * (1 + TASA_IVA), importe, TOLERANCIA_IVA_CARGO));
  if (porImporte.length === 1) return { parte: porImporte[0], modo: 'gasto' };
  if (porImporte.length > 1) return null;
  if (partes.length === 1 && cerca(gasto.total, importe, TOLERANCIA_IMPORTE_CARGO)) return { parte: partes[0], modo: 'gasto' };
  const deIva = partes.filter((p) => cerca(p.importe * TASA_IVA, importe, TOLERANCIA_IVA_CARGO));
  if (deIva.length === 1) return { parte: deIva[0], modo: 'iva' };
  return null;
}

/** La llave de una forma: dos cargos con la misma llave se capturaron igual. */
export const llaveDeForma = (f: FormaKepler): string =>
  [f.acreedor, f.sucursal, f.modo, f.concepto, f.proyecto, f.departamento, f.documento ?? ''].map(t).join('|');

/**
 * `[PGP.216.1]` **La plantilla de un renglón, derivada de cómo capturó Finanzas sus cargos.**
 *
 * Cada cargo legible vota por su forma. Un cargo cuyo pago fue a un gasto que no se deja leer por importe, pero cuyo MISMO
 * gasto recibe pagos de cargos de al menos dos meses distintos, es un `abono` a ese documento (la camioneta). La forma más
 * usada se propone sólo si es firme, probable o la única que hay; si no, la plantilla es ambigua y se elige.
 *
 * ⛔ No inventa: un renglón sin cargos legibles no tiene propuesta, y la pantalla lo dice («sin historia»).
 */
export function plantillaDelRenglon(cargos: readonly CargoConSuGasto[]): PlantillaKeplerPropuesta {
  const votos = new Map<string, FormaUsada>();
  const ilegibles = new Map<string, number>();
  let sinDocumento = 0;
  let legibles = 0;
  const votar = (f: FormaKepler, fecha: string, g: GastoKeplerDelCargo): void => {
    legibles++;
    const k = llaveDeForma(f);
    const e = votos.get(k);
    const gasto = { sucursal: t(g.sucursal), folio: t(g.folio) };
    if (!e) votos.set(k, { forma: f, veces: 1, ultima: fecha, gasto });
    else { e.veces++; if (fecha > e.ultima) { e.ultima = fecha; e.gasto = gasto; } }
  };
  const ilegible = (motivo: string): void => { ilegibles.set(motivo, (ilegibles.get(motivo) ?? 0) + 1); };

  // Los meses en que cada gasto recibió el pago de un cargo de este renglón: dos meses o más = un documento que se abona.
  const mesesDelGasto = new Map<string, Set<string>>();
  for (const c of cargos) {
    if (!c.gasto) continue;
    const k = `${c.gasto.sucursal}|${c.gasto.folio}`;
    (mesesDelGasto.get(k) ?? mesesDelGasto.set(k, new Set()).get(k)!).add(t(c.fecha).slice(0, 7));
  }

  for (const c of cargos) {
    const g = c.gasto;
    if (!g) {
      if (c.ilegible) ilegible(c.ilegible);
      else sinDocumento++;
      continue;
    }
    const base = { acreedor: t(g.acreedor), sucursal: t(g.sucursal) };
    const r = renglonDelCargo(c.importe, g);
    if (r) {
      votar({ ...base, modo: r.modo, concepto: t(r.parte.concepto), cuenta: t(r.parte.cuenta), proyecto: t(r.parte.proyecto), departamento: t(r.parte.departamento), documento: null }, c.fecha, g);
      continue;
    }
    const meses = mesesDelGasto.get(`${g.sucursal}|${g.folio}`)?.size ?? 0;
    if (meses >= 2 && g.partes.length === 1 && Number(g.total) > Number(c.importe)) {
      const p = g.partes[0];
      votar({ ...base, modo: 'abono', concepto: t(p.concepto), cuenta: t(p.cuenta), proyecto: t(p.proyecto), departamento: t(p.departamento), documento: t(g.folio) }, c.fecha, g);
      continue;
    }
    ilegible(g.partes.length > 1 ? 'el gasto junta varios renglones y ninguno es el importe del cargo' : 'el gasto es por otro importe');
  }

  const formas = [...votos.values()].sort((a, b) => b.veces - a.veces || (a.ultima < b.ultima ? 1 : a.ultima > b.ultima ? -1 : 0));
  const dom = formas[0];
  let calidad: CalidadPlantilla;
  if (!legibles) calidad = 'sin_historia';
  else if (legibles === 1) calidad = 'una_vez';
  else if (dom.veces >= 2 && dom.veces / legibles >= UMBRAL_FIRME) calidad = 'firme';
  else if (dom.veces >= 2 && dom.veces / legibles >= UMBRAL_PROBABLE) calidad = 'probable';
  else calidad = 'ambigua';
  return {
    calidad, cargos: cargos.length, legibles, sin_documento: sinDocumento,
    ilegibles: [...ilegibles].map(([motivo, n]) => ({ motivo, cargos: n })).sort((a, b) => b.cargos - a.cargos),
    formas,
    propuesta: dom && CALIDADES_QUE_PRELLENAN.includes(calidad) ? dom.forma : null,
  };
}

/**
 * **Qué es el contrato según Kepler**: la cuenta contable del renglón dice el tipo. Sólo para prellenar «Qué es» en una
 * propuesta POR CLASIFICAR, y sólo con reglas explícitas (medidas el 2026-12-09): fuera de la lista, `null` (no se adivina).
 */
const TIPO_POR_CUENTA: readonly { cuenta: string; tipo: TipoContratoCargo; porque: string }[] = [
  { cuenta: '602-001', tipo: 'arrendamiento', porque: 'arrendamiento vehicular, cuenta 602-001' },
  { cuenta: '603-003', tipo: 'arrendamiento', porque: 'arrendamiento, cuenta 603-003' },
  { cuenta: '602-014', tipo: 'seguro', porque: 'seguro de vehículos, cuenta 602-014' },
  { cuenta: '702-001', tipo: 'credito', porque: 'intereses bancarios, cuenta 702-001' },
  { cuenta: '210-001', tipo: 'credito', porque: 'pago a capital de un crédito, cuenta 210-001' },
  { cuenta: '702-002', tipo: 'cuota_comision', porque: 'comisión bancaria, cuenta 702-002' },
  { cuenta: '611-003', tipo: 'cuota_comision', porque: 'comisión bancaria por venta, cuenta 611-003' },
];

export function tipoSugeridoPorKepler(plantillas: readonly PlantillaKeplerPropuesta[]): { tipo: TipoContratoCargo; porque: string } | null {
  const tipos = plantillas
    .filter((p) => p.propuesta && (p.calidad === 'firme' || p.calidad === 'probable'))
    .map((p) => TIPO_POR_CUENTA.find((x) => x.cuenta === t(p.propuesta!.cuenta)) ?? null);
  if (!tipos.length || tipos.some((x) => !x)) return null;
  const distintos = new Set(tipos.map((x) => x!.tipo));
  return distintos.size === 1 ? { tipo: tipos[0]!.tipo, porque: tipos[0]!.porque } : null;
}

/** La plantilla que Tesorería confirma para un renglón (lo que se guarda). */
export interface PlantillaKeplerBody {
  acreedor: string;
  /** La sucursal (el servidor de Kepler) donde se escribe: dos dígitos. La del contrato no sirve (44 de 45 no la tienen). */
  sucursal: string;
  modo: ModoKeplerCargo;
  concepto?: string | null;
  proyecto?: string | null;
  departamento?: string | null;
  documento?: string | null;
}

const CODIGO = /^[^'"\\\s][^'"\\]{0,9}$/;

/**
 * Lo que le falta a una plantilla para guardarse, en llano (vacío = se puede). La forma; que los códigos EXISTAN en el
 * catálogo de Kepler de esa sucursal lo revisa el servidor contra el ODS.
 */
export function problemasDePlantilla(p: Partial<PlantillaKeplerBody> | null | undefined): string[] {
  const out: string[] = [];
  if (!p || typeof p !== 'object') return ['Falta la plantilla.'];
  if (!CODIGO.test(t(p.acreedor))) out.push('Falta el acreedor del gasto en Kepler.');
  if (!/^\d{2}$/.test(t(p.sucursal))) out.push('Elige la sucursal de Kepler.');
  if (!MODOS_KEPLER_CARGO.includes(p.modo as ModoKeplerCargo)) out.push('Di cómo se escribe: gasto, IVA de un gasto o pago a un documento.');
  if (p.modo === 'abono') {
    if (!/^\d{1,10}$/.test(t(p.documento))) out.push('Falta el folio del documento de Kepler al que se paga.');
  } else if (p.modo === 'gasto' || p.modo === 'iva') {
    if (!CODIGO.test(t(p.concepto))) out.push('Falta el concepto de Kepler.');
    if (!CODIGO.test(t(p.proyecto))) out.push('Falta el proyecto de Kepler.');
    if (!CODIGO.test(t(p.departamento))) out.push('Falta el departamento de Kepler.');
  }
  return out;
}
