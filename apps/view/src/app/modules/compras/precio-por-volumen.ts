import type {
  ProductPriceFieldPlanDto,
  ProductPricePublishedChangeDto,
  ProductPriceServerPlanDto,
  ProductPriceThree,
  ProductPriceTierDto,
  ProductPriceTierScaleDto,
  ProductPriceTierScaleInputDto,
} from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { normalizarDecimal, pesos, unidadTexto, type RenglonDelPlan } from './cambios-precio';

/**
 * `[CPK.1.7.5]` — El precio por volumen en la pantalla: lo que se teclea y cómo se lee. Funciones PURAS. Ficha:
 * `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.17.
 *
 *  · «Hasta» no se teclea: los niveles no pueden encimarse ni dejar hueco y el último es «en adelante», así que sale del
 *    siguiente «Desde» (regla 7 de la hoja: lo que el sistema ya sabe no se pregunta).
 *  · Se teclea el markup o el precio; el otro lo calcula el servidor. La pantalla no calcula precios.
 *  · El número de nivel es interno de Kepler y no se dice: un nivel se nombra por su unidad y su rango.
 */

const EN_ADELANTE = 9999;
/** Kepler acepta más, pero la Suite propone hasta cuatro (el mismo tope que el servidor). */
export const NIVELES_MAXIMOS = 4;

export interface NivelTecleado {
  /** Identidad del renglón mientras se captura: no es el número de nivel de Kepler. */
  clave: number;
  desde: string;
  /** Cuál de los dos se tecleó: el otro lo calcula el servidor. */
  campo: 'markup' | 'precio';
  valor: string;
  /** Cómo está hoy en Kepler. `null` = nivel nuevo. */
  hoy: { rango: string; markup: string; precio: string } | null;
}
export interface EscalaTecleada {
  unidad: string;
  niveles: NivelTecleado[];
  /** Alguien la movió. Lo que no se tocó no se propone. */
  tocada: boolean;
}

const num = (v: string | null | undefined): number => (v == null || String(v).trim() === '' ? NaN : Number(v));
/** «5.0000» → «5»; lo que no es número se queda como vino. */
const sinCeros = (v: string | null | undefined): string => (Number.isFinite(num(v)) ? String(num(v)) : (v ?? '').trim());
const PCT4 = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 4 });
const porcentaje4 = (v: string | null | undefined): string => (Number.isFinite(num(v)) ? `${PCT4.format(num(v))} %` : '—');
const mayuscula = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** «3 a 5» o «10 en adelante». */
export function rangoTexto(desde: string | null | undefined, hasta: string | null | undefined): string {
  const d = sinCeros(desde) || '—';
  if (hasta == null || num(hasta) >= EN_ADELANTE) return `${d} en adelante`;
  return `${d} a ${sinCeros(hasta) || '—'}`;
}

/** La cantidad tecleada: entera, con comas o espacios si los trae. `null` = no es una cantidad. */
export function cantidad(v: string): number | null {
  const s = v.replace(/[\s,]/g, '');
  return /^\d{1,6}$/.test(s) ? Number(s) : null;
}

/** La escala de hoy de cada unidad de la ficha, puesta en los campos. Una unidad repetida en la ficha sale una vez. */
export function escalasDeHoy(tramos: ProductPriceTierDto[], unidades: ProductPriceThree<string | null>): EscalaTecleada[] {
  const activas = [...new Set(unidades.map((u) => (u ?? '').trim()).filter(Boolean))];
  let clave = 0;
  return activas.map((unidad) => ({
    unidad,
    tocada: false,
    niveles: tramos.filter((t) => t.unit === unidad).sort((a, b) => num(a.from) - num(b.from)).map((t) => ({
      clave: clave++, desde: sinCeros(t.from), campo: 'markup' as const, valor: sinCeros(t.markup),
      hoy: { rango: rangoTexto(t.from, t.to), markup: sinCeros(t.markup), precio: Number.isFinite(num(t.price)) ? num(t.price).toFixed(2) : '' },
    })),
  }));
}

/** Hasta dónde llega un nivel: uno menos que el siguiente «Desde». `null` = es el último, «en adelante». */
export function hastaDe(niveles: NivelTecleado[], x: NivelTecleado): number | null {
  const d = cantidad(x.desde);
  if (d == null) return null;
  const mayores = niveles.map((v) => cantidad(v.desde)).filter((v): v is number => v != null && v > d);
  return mayores.length ? Math.min(...mayores) - 1 : null;
}

/** Lo que se manda al servidor: sólo las unidades que se tocaron, completas. `falta` dice qué impide pedir el plan. */
export function escalasPorProponer(escalas: EscalaTecleada[]): { tiers: ProductPriceTierScaleInputDto[] | null; falta: string | null } {
  const tocadas = escalas.filter((e) => e.tocada);
  if (!tocadas.length) return { tiers: null, falta: null };
  for (const e of tocadas) {
    if (e.niveles.some((v) => cantidad(v.desde) == null || normalizarDecimal(v.valor) == null)) {
      return { tiers: null, falta: `Falta completar un nivel de ${unidadTexto(e.unidad)}.` };
    }
  }
  return {
    falta: null,
    tiers: tocadas.map((e) => ({
      unit: e.unidad,
      levels: e.niveles.map((v) => {
        const hasta = hastaDe(e.niveles, v);
        const valor = normalizarDecimal(v.valor);
        return { from: String(cantidad(v.desde)), to: hasta == null ? null : String(hasta), ...(v.campo === 'markup' ? { markup: valor } : { price: valor }) };
      }),
    })),
  };
}

/** Lo que se lee en el campo de markup o de precio: lo tecleado, o lo que calculó el servidor para ese nivel. */
export function valorDelCampo(unidad: string, x: NivelTecleado, campo: 'markup' | 'precio', calculadas: ProductPriceTierScaleDto[] | null): string {
  if (x.campo === campo) return x.valor;
  const d = cantidad(x.desde);
  const c = calculadas?.find((s) => s.unit === unidad)?.levels.find((l) => num(l.from) === d);
  if (c) return campo === 'markup' ? sinCeros(c.markup) : num(c.price).toFixed(2);
  return x.campo === 'markup' && x.hoy && x.valor === x.hoy.markup ? x.hoy.precio : '';
}

// ── Cómo se lee el plan ──────────────────────────────────────────────────────────────────────────────

type Casillas = Partial<Record<'c4' | 'c5' | 'c6' | 'c7', ProductPriceFieldPlanDto>>;
const nivelTexto = (desde?: string | null, hasta?: string | null, markup?: string | null, precio?: string | null): string =>
  `${rangoTexto(desde, hasta ?? '')} · ${porcentaje4(markup)} · ${pesos(precio)}`;

/** Las cuatro casillas de cada nivel de una sucursal, juntas. */
function nivelesDelPlan(s: ProductPriceServerPlanDto): { unidad: string; casillas: Casillas }[] {
  const m = new Map<string, { unidad: string; casillas: Casillas }>();
  for (const f of s.fields) {
    if (f.table !== 'kdpv_prod_util') continue;
    const x = m.get(f.row_key) ?? { unidad: f.row_key.split('|')[0], casillas: {} };
    x.casillas[f.field as keyof Casillas] = f;
    m.set(f.row_key, x);
  }
  return [...m.values()];
}

type EstadoDelNivel = 'igual' | 'distinto' | 'no_esta' | 'sobra' | 'sin_dato' | 'falta';
/** Cómo está un nivel en Kepler contra lo aprobado. `null` = el cambio todavía no se compara. */
function estadoDelNivel(c: Casillas): EstadoDelNivel | null {
  const fs = Object.values(c);
  if (!fs.length || fs.some((f) => f.result == null)) return null;
  if (fs.every((f) => f.result === 'equal')) return 'igual';
  if (fs.some((f) => f.result === 'pending')) return 'falta';
  if (c.c4?.new_value === '') return c.c4.observed_value != null ? 'sobra' : 'sin_dato';
  if (fs.some((f) => f.result === 'not_seen')) return 'sin_dato';
  return c.c4?.observed_value == null ? 'no_esta' : 'distinto';
}

function enKeplerElNivel(c: Casillas): string | null {
  switch (estadoDelNivel(c)) {
    case 'igual': return 'Igual';
    case 'falta': return 'Falta';
    case 'no_esta': return 'No está';
    case 'sobra': return 'Todavía aparece';
    case 'sin_dato': return 'Sin dato';
    case 'distinto': return `Distinto: ${nivelTexto(c.c4?.observed_value, c.c5?.observed_value, c.c6?.observed_value, c.c7?.observed_value)}`;
    default: return null;
  }
}

interface NivelPareado { unidad: string; antes: Casillas | null; despues: Casillas | null; estado: Casillas; seMueve: boolean }
/**
 * Los niveles de hoy contra los que quedan, por orden de cantidad y no por el número de Kepler: al guardar, Kepler
 * renumera desde 0, y por número «3 a 5» saldría contra «10 en adelante».
 */
function nivelesPareados(s: ProductPriceServerPlanDto): NivelPareado[] {
  const porUnidad = new Map<string, Casillas[]>();
  for (const x of nivelesDelPlan(s)) porUnidad.set(x.unidad, [...(porUnidad.get(x.unidad) ?? []), x.casillas]);
  return [...porUnidad].flatMap(([unidad, cs]) => {
    const por = (v: 'old_value' | 'new_value') => cs.filter((c) => c.c4?.[v]).sort((a, b) => num(a.c4?.[v]) - num(b.c4?.[v]));
    const hoy = por('old_value'), quedan = por('new_value');
    const seQuitan = hoy.filter((c) => !c.c4?.new_value);
    return Array.from({ length: Math.max(hoy.length, quedan.length) }, (_, i): NivelPareado => {
      const antes = hoy[i] ?? null, despues = quedan[i] ?? null;
      const estado = despues ?? seQuitan[seQuitan.length - (hoy.length - i)] ?? hoy[i];
      return { unidad, antes, despues, estado, seMueve: !!antes && !!despues && antes !== despues };
    });
  });
}

/**
 * El plan de un precio por volumen, un renglón por nivel (sus cuatro casillas juntas). El plan trae la escala completa:
 * mientras no se compara con Kepler, lo que queda igual que hoy no se repite.
 */
export function agruparNiveles(servers: ProductPriceServerPlanDto[]): RenglonDelPlan[] {
  const porClave = new Map<string, RenglonDelPlan>();
  for (const s of servers) {
    for (const { unidad, antes: a, despues: d, estado, seMueve } of nivelesPareados(s)) {
      const antes = a ? nivelTexto(a.c4?.old_value, a.c5?.old_value, a.c6?.old_value, a.c7?.old_value) : 'Sin nivel';
      const queda = d ? nivelTexto(d.c4?.new_value, d.c5?.new_value, d.c6?.new_value, d.c7?.new_value) : 'Se quita';
      const kepler = enKeplerElNivel(estado);
      if (kepler == null && antes === queda && !seMueve) continue;
      const despues = kepler == null && antes === queda ? 'Igual; Kepler lo renumera' : queda;
      const clave = [unidad, antes, despues, kepler ?? ''].join('\u0001');
      const r = porClave.get(clave);
      if (r) r.sucursales.push(s.server);
      else porClave.set(clave, { clave, rotulo: mayuscula(unidadTexto(unidad)), antes, despues, kepler, sucursales: [s.server], historial: false });
    }
  }
  return [...porClave.values()];
}

/** Todas las unidades de la sucursal van igual: se nombra una vez, sin unidad. */
const TODAS = '';

/** `[CPK.1.7.7]` Lo tecleado quedó igual a lo aprobado y el precio no: Kepler sólo lo recalcula al teclear el porcentaje. */
export function precioQueQuedo(servers: ProductPriceServerPlanDto[]): string | null {
  const dichos = new Set<string>();
  for (const s of servers) for (const x of nivelesDelPlan(s)) {
    const { c4, c5, c6, c7 } = x.casillas;
    if (c7?.result !== 'different' || c7.observed_value == null || ![c4, c5, c6].every((f) => f?.result === 'equal')) continue;
    dichos.add(`${unidadTexto(x.unidad)}, ${pesos(c7.observed_value)} en lugar de ${pesos(c7.new_value)}`);
  }
  return dichos.size ? `En Kepler quedó otro precio: ${[...dichos].join('; ')}. Vuelve a teclear ahí el porcentaje de cada renglón.` : null;
}

/**
 * Un precio por volumen aprobado que ya empezó a verse en Kepler, por sucursal y, si el cambio trae varias, por unidad.
 * Una escala incompleta no se cierra ni se vence sola: se dice qué hacer. `null` = todavía no se ve en ninguna.
 */
export function avanceDeVolumen(servers: ProductPriceServerPlanDto[]): string | null {
  const varias = new Set(servers.flatMap((s) => nivelesDelPlan(s).map((x) => x.unidad))).size > 1;
  const grupos: Record<EstadoDelNivel, Map<string, Set<string>>> = {
    igual: new Map(), no_esta: new Map(), distinto: new Map(), sobra: new Map(), sin_dato: new Map(), falta: new Map(),
  };
  let visto = false;
  for (const s of servers) {
    const porUnidad = new Map<string, (EstadoDelNivel | null)[]>();
    for (const x of nivelesDelPlan(s)) porUnidad.set(x.unidad, [...(porUnidad.get(x.unidad) ?? []), estadoDelNivel(x.casillas)]);
    const de = [...porUnidad].map(([u, es]): [string, EstadoDelNivel] => [u, (['no_esta', 'distinto', 'sobra', 'sin_dato', 'falta'] as const).find((k) => es.includes(k)) ?? (es.every((x) => x === 'igual') ? 'igual' : 'falta')]);
    const parejas = de.length > 1 && de.every(([, e]) => e === de[0][1]);
    for (const [u, e] of parejas ? [[TODAS, de[0][1]] as const] : de) {
      if (e !== 'falta') visto = true;
      grupos[e].set(u, (grupos[e].get(u) ?? new Set()).add(s.server));
    }
  }
  if (!visto) return null;
  const donde = (e: EstadoDelNivel): string => [...grupos[e]].map(([u, ss]) =>
    `${ss.size > 1 && ss.size === servers.length ? `las ${ss.size}` : [...ss].map((c) => warehouseName(c)).join(', ')}${varias && u !== TODAS ? ` (${unidadTexto(u)})` : ''}`).join(', ');
  const parte = (e: EstadoDelNivel, dice: string) => (grupos[e].size ? `${dice} ${donde(e)}` : '');
  const partes = [
    parte('igual', 'igual en'), parte('distinto', 'distinto en'), parte('no_esta', 'incompleto en'),
    parte('sobra', 'con un nivel de más en'), parte('sin_dato', 'sin dato en'), parte('falta', 'falta en'),
  ].filter(Boolean);
  return `En Kepler: ${partes.join(' · ')}.${grupos.no_esta.size ? ' Donde está incompleto, vuelve a guardar todos los niveles de esa unidad.' : ''}`;
}

/** El porcentaje como se teclea en Kepler, con sus cuatro decimales. */
export const markupPorTeclear = (v: string): string => (Number.isFinite(num(v)) ? num(v).toFixed(4) : v);

const plural = (u: string): string => (/[aeiou]$/i.test(u) ? `${u}s` : `${u}es`);

/** Qué precio por volumen se ve en el catálogo y los pedidos después del cambio, y qué se veía antes. */
export function publicadoTexto(p: ProductPricePublishedChangeDto): string {
  const base = unidadTexto(p.base_unit ?? p.unit);
  const dice = (x: { min_qty: number; price: string }) => `${pesos(x.price)} por ${base} desde ${x.min_qty} ${plural(base)}`;
  const u = mayuscula(unidadTexto(p.unit));
  const porQue = p.why_not_after ? `: ${p.why_not_after}` : '';
  if (p.after && p.before) return dice(p.after) === dice(p.before) ? `${u}: sigue en ${dice(p.after)}` : `${u}: ${dice(p.after)} (antes, ${dice(p.before)})`;
  if (p.after) return `${u}: ${dice(p.after)} (antes no aparecía)`;
  return p.before ? `${u}: deja de aparecer${porQue} (antes, ${dice(p.before)})` : `${u}: no aparece${porQue}`;
}
