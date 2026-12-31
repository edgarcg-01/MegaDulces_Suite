import {
  warehouseName,
  type ProductPriceCaptureDto,
  type ProductPriceChangePlanDto,
  type ProductPriceServerPlanDto,
  type ProductPriceServerStateDto,
  type ProductPriceSheetDto,
  type ProductPriceSheetLevelInputDto,
  type ProductPriceSheetPriceDto,
  type ProductPriceSheetUnitDto,
  type ProductPriceSheetUnitInputDto,
  type ProductPriceThree,
  type ProductPriceVolumeDto,
} from '@megadulces/contracts';
import { agruparPlan, normalizarDecimal, pesos, porcentaje, unidadTexto, type RenglonDelPlan } from './cambios-precio';
import { agruparNiveles, cantidad, rangoTexto } from './precio-por-volumen';

/**
 * `[CPK.1.8.5]` — La ficha única (markup, precio y niveles por volumen) en la pantalla: lo que se teclea, cómo se lee y
 * cómo se captura. Funciones PURAS. Ficha: `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.18.
 *
 *  · La pantalla no calcula precios: todos salen de la vista previa del servidor. Lo único que divide es el precio por
 *    pieza de una unidad mayor.
 *  · Se manda sólo la unidad que se tocó, y sus niveles sólo si se tocó alguno (la API pone los de hoy).
 *  · El número de nivel es interno de Kepler y no se dice: un nivel se nombra por su unidad y su rango.
 */

export type CampoDePrecio = 'markup' | 'precio';
/** Lo que la persona escribió en un renglón: uno de los dos. `null` = nada, o «lo que sugiera la Suite». */
export type Tecleado = { campo: CampoDePrecio; valor: string } | null;

export interface NivelDeFicha {
  /** Identidad del renglón mientras se captura: no es el número de nivel de Kepler. */
  clave: number;
  desde: string;
  tecleado: Tecleado;
  /** Cómo está hoy en Kepler. `null` = nivel nuevo. */
  hoy: { desde: string; markup: string; precio: string } | null;
}
export interface UnidadDeFicha {
  unidad: string;
  /** Cuántas unidades base trae. `null` = es la base, o Kepler no lo dice. */
  factor: number | null;
  costo: string | null;
  hoy: { markup: string | null; precio: string | null };
  normal: Tecleado;
  /** Se pidió «Redondear precios»: se sugiere desde el markup de hoy. */
  redondear: boolean;
  niveles: NivelDeFicha[];
}

const num = (v: string | null | undefined): number => (v == null || String(v).trim() === '' ? NaN : Number(v));
const sinCeros = (v: string | null | undefined): string => (Number.isFinite(num(v)) ? String(num(v)) : (v ?? '').trim());
const dosDecimales = (v: string | null | undefined): string => (Number.isFinite(num(v)) ? num(v).toFixed(2) : '');
const mayuscula = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const escrito = (t: Tecleado): boolean => !!t && t.valor.trim() !== '';

const huellaDeEscala = (s: ProductPriceServerStateDto, u: string): string =>
  s.tiers.filter((t) => t.unit === u).sort((a, b) => num(a.from) - num(b.from)).map((t) => `${num(t.from)}:${num(t.markup)}`).join('|');

/** La sucursal cuya escala tienen más (empate: la primera): la misma de la que el servidor saca las distancias. */
function deReferencia(servers: ProductPriceServerStateDto[], u: string): ProductPriceServerStateDto {
  const veces = new Map<string, number>();
  for (const s of servers) veces.set(huellaDeEscala(s, u), (veces.get(huellaDeEscala(s, u)) ?? 0) + 1);
  const mas = Math.max(...veces.values());
  return servers.find((s) => veces.get(huellaDeEscala(s, u)) === mas) as ProductPriceServerStateDto;
}

/** El producto como está hoy, listo para teclear. Una unidad repetida en la ficha sale una vez. */
export function unidadesDeHoy(servers: ProductPriceServerStateDto[]): UnidadDeFicha[] {
  if (!servers.length) return [];
  const f = servers[0];
  let clave = 0;
  return [...new Set(f.units.map((u) => (u ?? '').trim()).filter(Boolean))].map((unidad) => {
    const i = f.units.findIndex((u) => (u ?? '').trim() === unidad);
    return {
      unidad, factor: i > 0 && num(f.factors[i]) > 0 ? num(f.factors[i]) : null, costo: f.costs[i],
      hoy: { markup: f.markups[i], precio: f.prices[i] }, normal: null, redondear: false,
      niveles: deReferencia(servers, unidad).tiers.filter((t) => t.unit === unidad).sort((a, b) => num(a.from) - num(b.from)).map((t) => ({
        clave: clave++, desde: sinCeros(t.from), tecleado: null,
        hoy: { desde: sinCeros(t.from), markup: t.markup ?? '', precio: t.price ?? '' },
      })),
    };
  });
}

/** Alguien tocó los niveles: escribió uno, le cambió la cantidad, agregó o quitó. */
export const tocoNiveles = (u: UnidadDeFicha, deHoy: UnidadDeFicha | undefined): boolean =>
  u.niveles.length !== (deHoy?.niveles.length ?? 0) || u.niveles.some((x) => !x.hoy || escrito(x.tecleado) || x.desde.trim() !== x.hoy.desde);
export const tocada = (u: UnidadDeFicha, deHoy: UnidadDeFicha | undefined): boolean => escrito(u.normal) || u.redondear || tocoNiveles(u, deHoy);

/**
 * `[CPK.1.8.6]` Kepler cambió mientras se capturaba: «Hoy» pasa a lo recién leído y lo tecleado se queda. Un nivel que ya
 * no está en Kepler queda como nuevo: si no trae markup ni precio, la pantalla lo pide.
 */
export function ponerAlDia(hojas: UnidadDeFicha[], antes: UnidadDeFicha[], ahora: UnidadDeFicha[]): UnidadDeFicha[] {
  let libre = 1 + Math.max(-1, ...[...hojas, ...ahora].flatMap((u) => u.niveles.map((x) => x.clave)));
  return ahora.map((nueva) => {
    const u = hojas.find((x) => x.unidad === nueva.unidad), previa = antes.find((x) => x.unidad === nueva.unidad);
    if (!u || !tocada(u, previa)) return nueva;
    const niveles = !tocoNiveles(u, previa) ? nueva.niveles : u.niveles.map((x) => {
      const suyo = x.hoy && nueva.niveles.find((y) => y.hoy?.desde === x.hoy?.desde);
      return suyo ? { ...x, clave: suyo.clave, hoy: suyo.hoy } : { ...x, clave: libre++, hoy: null };
    });
    return { ...nueva, normal: u.normal, redondear: u.redondear, niveles };
  });
}

/** Hasta dónde llega un nivel: uno menos que el siguiente «desde». `null` = es el último. */
export function hastaDelNivel(niveles: NivelDeFicha[], x: NivelDeFicha): number | null {
  const d = cantidad(x.desde);
  if (d == null) return null;
  const mayores = niveles.map((v) => cantidad(v.desde)).filter((v): v is number => v != null && v > d);
  return mayores.length ? Math.min(...mayores) - 1 : null;
}

const alServidor = (t: Tecleado): { markup?: string; price?: string } | null => {
  if (!t || !escrito(t)) return {};
  const v = normalizarDecimal(t.valor);
  return v == null ? null : t.campo === 'markup' ? { markup: v } : { price: v };
};

/** Lo que se manda al servidor: sólo lo tocado. `falta` dice qué impide pedir los precios. */
export function fichaPorProponer(unidades: UnidadDeFicha[], deHoy: UnidadDeFicha[]): { sheet: ProductPriceSheetUnitInputDto[] | null; falta: string | null } {
  const sheet: ProductPriceSheetUnitInputDto[] = [];
  for (const u of unidades) {
    const hoy = deHoy.find((x) => x.unidad === u.unidad);
    if (!tocada(u, hoy)) continue;
    const nombre = unidadTexto(u.unidad), normal = alServidor(u.normal);
    if (!normal) return { sheet: null, falta: `Revisa el precio normal de ${nombre}: no es un número.` };
    const x: ProductPriceSheetUnitInputDto = { unit: u.unidad, ...normal };
    if (!escrito(u.normal) && u.redondear) x.round = true;
    if (tocoNiveles(u, hoy)) {
      const levels: ProductPriceSheetLevelInputDto[] = [];
      for (const n of u.niveles) {
        const v = alServidor(n.tecleado), desde = cantidad(n.desde), hasta = hastaDelNivel(u.niveles, n);
        if (desde == null || !v || (!n.hoy && !escrito(n.tecleado))) return { sheet: null, falta: `Falta completar un nivel de ${nombre}.` };
        levels.push({ from: String(desde), to: hasta == null ? null : String(hasta), ...v, ...(n.hoy && n.hoy.desde !== String(desde) ? { from_today: n.hoy.desde } : {}) });
      }
      x.levels = levels;
    }
    sheet.push(x);
  }
  return { sheet: sheet.length ? sheet : null, falta: null };
}

// ── La tabla: la misma para quien propone y para quien aprueba ───────────────────────────────

export type MarcaDelPrecio = 'sugerido' | 'a_mano' | 'igual' | 'por_calcular' | 'falta';
export interface RenglonDeFicha {
  clave: string;
  /** El nivel que se captura en este renglón. `null` = el precio normal, o la tabla de quien aprueba. */
  nivel: NivelDeFicha | null;
  /** «Normal», «3 a 9», «10 en adelante». */
  rotulo: string;
  /** Lo que va después de la cantidad que se teclea: «a 9», «en adelante». */
  hasta: string;
  hoyPrecio: string;
  hoyMarkup: string;
  /** Lo que se lee en cada campo cuando no se está escribiendo en él. */
  markup: string;
  precio: string;
  marca: MarcaDelPrecio;
  /** Por qué no terminó en .00 o .50, o cuánto sugería la Suite. */
  nota: string | null;
  porPieza: string | null;
  /** `[CPK.1.9.4]` Sale más barato que por la unidad mayor: cuánto debe costar y, si cabe, el precio que lo arregla. */
  freno: { texto: string; poner: string | null } | null;
}
export interface BloqueDeFicha {
  unidad: string;
  titulo: string;
  costo: string | null;
  renglones: RenglonDeFicha[];
  /** «Tecleaste 18 %. Con el precio en $47.50 queda en 18.75 %.» */
  lineaDelMarkup: string | null;
  /** Niveles de hoy que ya no quedan. */
  seQuitan: number;
  tocada: boolean;
}

const PCT4 = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 4 });
/** El markup en su campo: sin ceros de relleno y con los decimales que lleva. */
export const markupTexto = (v: string | null | undefined): string => (Number.isFinite(num(v)) ? String(Number(num(v).toFixed(4))) : '');

/** `[CPK.1.9.4]` Lo que subió la Suite para que comprar por la unidad mayor convenga, con lo de siempre si además no se redondeó. */
function notaDe(p: ProductPriceSheetPriceDto, tope: string | null, mayor: string | null): string | null {
  const otra = notaDelRedondeo(p, tope);
  return p.raised ? `Iba a quedar en ${pesos(p.raised.before)}: subió para que convenga comprar por ${mayor ? unidadTexto(mayor) : 'la unidad mayor'}${otra ? `. ${otra}` : ''}` : otra;
}
/** Un nivel se busca por su «desde»; el precio normal, sin él. Sin precio que quepa, las salidas van completas al pie. */
function frenoDe(sheet: ProductPriceSheetDto | null, unidad: string, desde: string | null): RenglonDeFicha['freno'] {
  const f = (sheet?.unit_gap_brakes ?? []).find((x) => x.unit === unidad && (desde == null ? x.from == null : x.from != null && num(x.from) === cantidad(desde)));
  if (!f) return null;
  // El mínimo no es el precio por la mayor: sin decir de dónde sale, $44.89 contra $44.67 parece error.
  const mas = num(sheet?.min_unit_gap_pct) > 0 ? `, más ${sinCeros(sheet?.min_unit_gap_pct)} %` : '';
  const donde = f.server && f.suggested_price ? ` en ${warehouseName(f.server)}` : '';
  return { texto: `Debe costar al menos ${pesos(f.minimum)}: por ${unidadTexto(f.larger_unit)} sale a ${pesos(f.price_by_larger)} por ${unidadTexto(f.unit)}${donde}${mas}`, poner: f.suggested_price };
}
/** Todo lo que frena se arregla con un botón en su renglón: abajo no se repite. */
export const frenosEnLaTabla = (sheet: ProductPriceSheetDto | null | undefined, frenos: number): number => {
  const suyos = sheet?.unit_gap_brakes ?? [];
  return suyos.length === frenos && suyos.every((f) => f.suggested_price != null) ? suyos.length : 0;
};

function notaDelRedondeo(p: ProductPriceSheetPriceDto, tope: string | null): string | null {
  if (p.not_rounded === 'cap') return `Sin redondear: subiría más de ${tope ? porcentaje(tope) : 'lo permitido'}`;
  if (p.not_rounded === 'tie') return 'Sin redondear: costaría lo mismo que el renglón de arriba';
  if (p.not_rounded === 'no_markup') return 'Sin redondear: ningún markup da ese precio exacto';
  if (p.origin === 'manual' && p.suggested_price != null && num(p.suggested_price) !== num(p.price)) return `La Suite sugería ${pesos(p.suggested_price)}`;
  return null;
}
/** Una sugerencia que deja el precio y el markup de hoy no cambia nada: se dice «Como hoy». */
const marcaDe = (p: ProductPriceSheetPriceDto, h: { markup: string | null; precio: string | null } | null): MarcaDelPrecio =>
  p.origin === 'manual' ? 'a_mano' : p.origin !== 'suggested' || (h && num(h.precio) === num(p.price) && num(h.markup) === num(p.markup)) ? 'igual' : 'sugerido';

/** El precio de la unidad repartido entre las que trae: «$42.10 por pieza». */
export function porPieza(precio: string | null | undefined, factor: number | null, base: string): string | null {
  if (factor == null || factor === 1 || !Number.isFinite(num(precio))) return null;
  return `${pesos((num(precio) / factor).toFixed(2))} por ${unidadTexto(base)}`;
}

function lineaDelMarkup(u: ProductPriceSheetUnitDto, redondear: boolean, tercera: boolean): string | null {
  const p = u.normal;
  if (p.origin !== 'suggested' || num(p.base_markup) === num(p.markup)) return null;
  const parte = redondear ? `El markup de hoy es ${PCT4.format(num(p.base_markup))} %` : `${tercera ? 'Se tecleó' : 'Tecleaste'} ${PCT4.format(num(p.base_markup))} %`;
  return `${parte}. Con el precio en ${pesos(p.price)} queda en ${PCT4.format(num(p.markup))} %.`;
}

const tituloDe = (unidad: string, factor: number | null): string => mayuscula(unidadTexto(unidad)) + (factor != null && factor !== 1 ? ` de ${sinCeros(String(factor))}` : '');

/** La tabla de quien propone: lo tecleado, con lo que calculó el servidor (`sheet`; `null` = todavía nada). */
export function bloquesDeLaCaptura(unidades: UnidadDeFicha[], deHoy: UnidadDeFicha[], sheet: ProductPriceSheetDto | null): BloqueDeFicha[] {
  const base = unidades[0]?.unidad ?? '', tope = sheet?.rule?.cap_pct ?? null;
  return unidades.map((u, lugar) => {
    const hoy = deHoy.find((x) => x.unidad === u.unidad), esTocada = tocada(u, hoy);
    // `[CPK.1.9.4]` También la que nadie tocó, si el servidor la trae: la corrigió para que convenga la unidad mayor.
    const c = sheet?.units.find((x) => x.unit === u.unidad) ?? null, mayor = unidades[lugar + 1]?.unidad ?? null;
    const renglon = (clave: string, nivel: NivelDeFicha | null, t: Tecleado, h: { markup: string | null; precio: string | null } | null, p: ProductPriceSheetPriceDto | null): RenglonDeFicha => {
      const hasta = nivel && hastaDelNivel(u.niveles, nivel), d = nivel ? cantidad(nivel.desde) : null;
      // Sin cálculo, sólo es cierto lo de hoy (si no se tocó) o lo que se está tecleando.
      const quieto = !esTocada;
      const lee = (campo: CampoDePrecio): string => p ? (campo === 'markup' ? markupTexto(p.markup) : dosDecimales(p.price))
        : escrito(t) ? (t?.campo === campo ? t.valor : '') : quieto ? (campo === 'markup' ? markupTexto(h?.markup) : dosDecimales(h?.precio)) : '';
      const precio = lee('precio');
      // Sólo el renglón que está incompleto lo dice; los demás esperan a que se complete ése.
      const falta = alServidor(t) == null || (!!nivel && (d == null || (!nivel.hoy && !escrito(t))));
      return {
        clave, nivel, rotulo: nivel ? rangoTexto(nivel.desde, hasta == null ? null : String(hasta)) : 'Normal',
        hasta: !nivel || d == null ? '' : hasta == null ? 'en adelante' : `a ${hasta}`,
        hoyPrecio: h ? pesos(h.precio) : '—', hoyMarkup: h ? porcentaje(h.markup) : '', markup: lee('markup'), precio,
        marca: p ? marcaDe(p, h) : quieto ? 'igual' : falta ? 'falta' : 'por_calcular', nota: p ? notaDe(p, tope, mayor) : null,
        porPieza: nivel ? null : porPieza(normalizarDecimal(precio), u.factor, base),
        freno: p ? frenoDe(sheet, u.unidad, nivel ? nivel.desde : null) : null,
      };
    };
    return {
      unidad: u.unidad, titulo: tituloDe(u.unidad, u.factor), costo: u.costo, tocada: esTocada,
      renglones: [
        renglon('normal', null, u.normal, u.hoy, c?.normal ?? null),
        ...u.niveles.map((x) => renglon(`n${x.clave}`, x, x.tecleado, x.hoy, c?.levels.find((l) => num(l.from) === cantidad(x.desde)) ?? null)),
      ],
      lineaDelMarkup: c ? lineaDelMarkup(c, u.redondear && !escrito(u.normal), false) : null,
      seQuitan: (hoy?.niveles ?? []).filter((x) => !u.niveles.some((y) => y.clave === x.clave)).length,
    };
  });
}

/** La base primero, como en la ficha de Kepler y en la captura. Una unidad que la ficha no trae va al final. */
function enOrdenDeFicha<T extends { unit: string }>(xs: T[], unidades: readonly (string | null)[]): T[] {
  const lugar = (x: T) => { const i = unidades.findIndex((u) => (u ?? '').trim() === x.unit); return i < 0 ? unidades.length : i; };
  return [...xs].sort((a, b) => lugar(a) - lugar(b));
}

/** La tabla de quien aprueba: la misma, ya resuelta. */
export function bloquesDelCambio(sheet: ProductPriceSheetDto, volume: ProductPriceVolumeDto | null | undefined, unidades: readonly (string | null)[]): BloqueDeFicha[] {
  const tope = sheet.rule?.cap_pct ?? null, suyas = [...new Set(unidades.map((u) => (u ?? '').trim()).filter(Boolean))];
  return enOrdenDeFicha(sheet.units, unidades).map((u) => {
    const mayor = suyas[suyas.indexOf(u.unit) + 1] ?? null;
    const renglon = (clave: string, rotulo: string, h: { markup: string | null; price: string | null } | null, p: ProductPriceSheetPriceDto): RenglonDeFicha => ({
      clave, nivel: null, rotulo, hasta: '', hoyPrecio: h ? pesos(h.price) : 'Sin nivel', hoyMarkup: h ? porcentaje(h.markup) : '',
      markup: `${PCT4.format(num(p.markup))} %`, precio: pesos(p.price), marca: marcaDe(p, h && { markup: h.markup, precio: h.price }), nota: notaDe(p, tope, mayor), porPieza: null, freno: null,
    });
    return {
      unidad: u.unit, titulo: tituloDe(u.unit, null), costo: null, tocada: true,
      renglones: [renglon('normal', 'Normal', u.today, u.normal), ...u.levels.map((l) => renglon(`n${l.from}`, rangoTexto(l.from, l.to), l.today, l))],
      lineaDelMarkup: lineaDelMarkup(u, num(u.normal.base_markup) === num(u.today.markup), true),
      seQuitan: volume?.scales.find((s) => s.unit === u.unit)?.removed ?? 0,
    };
  });
}

/** Lo que Kepler mueve de paso en otra unidad al guardar la ficha: se firma con lo demás. */
export const tambienCambia = (sheet: ProductPriceSheetDto | null | undefined): { clave: string; que: string; antes: string; despues: string }[] =>
  (sheet?.also_changes ?? []).map((a) => ({
    clave: `${a.unit}|${a.range ?? ''}`, que: `${mayuscula(unidadTexto(a.unit))}${a.range ? `, ${a.range}` : ', precio normal'}`, antes: pesos(a.before), despues: pesos(a.after),
  }));

/** El detalle casilla por casilla, a un clic: los niveles completos se leen juntos; lo que sólo se recalcula, por casilla. */
export function detalleDelPlan(servers: ProductPriceServerPlanDto[], unidades: ProductPriceThree<string | null>, nombres: Record<string, string>, motivo?: string): RenglonDelPlan[] {
  const conEscala = new Set(servers.flatMap((s) => s.fields.filter((f) => f.table === 'kdpv_prod_util' && f.field === 'c4').map((f) => f.row_key.split('|')[0])));
  const esDeEscala = (f: ProductPriceServerPlanDto['fields'][number]) => f.table === 'kdpv_prod_util' && conEscala.has(f.row_key.split('|')[0]);
  const parte = (si: boolean) => servers.map((s) => ({ ...s, fields: s.fields.filter((f) => esDeEscala(f) === si) }));
  return [...agruparPlan(parte(false), unidades, nombres, motivo), ...agruparNiveles(parte(true))];
}

// ── La captura en Kepler, por pasos ──────────────────────────────────────────────────────────

export interface PasoDeCaptura {
  clave: string;
  titulo: string;
  /** Lo que se teclea: por renglón, la cantidad (en niveles), el porcentaje con sus 4 decimales y el precio que debe salir. */
  teclas: { clave: string; que: string; desde: string | null; hasta: string | null; porcentaje: string; precio: string }[];
  seQuitan: number;
  /** «Visto en las 9», «Visto en 7 de 9: falta en Zamora Centro». `null` = todavía no se ve en ninguna. */
  avance: string | null;
  completo: boolean;
  /** Hay otro paso después y éste no está en todas: se pide esperar. */
  espera: boolean;
}

const EN_PALABRAS: Record<ProductPriceCaptureDto['steps'][number]['servers'][number]['state'], string> = {
  seen: '', missing: 'falta en', incomplete: 'incompleto en', other: 'con otro valor en', no_data: 'sin dato en',
};
function avanceDelPaso(servers: ProductPriceCaptureDto['steps'][number]['servers']): string | null {
  const vistas = servers.filter((s) => s.state === 'seen').length;
  if (servers.length && vistas === servers.length) return vistas === 1 ? 'Visto' : `Visto en las ${vistas}`;
  if (servers.every((s) => s.state === 'missing' || s.state === 'no_data')) return null;
  const partes = (['missing', 'incomplete', 'other', 'no_data'] as const).map((k) => {
    const de = servers.filter((s) => s.state === k);
    return de.length ? `${EN_PALABRAS[k]} ${de.map((s) => warehouseName(s.server)).join(', ')}` : '';
  }).filter(Boolean);
  return `Visto en ${vistas} de ${servers.length}: ${partes.join(' · ')}`;
}

/** Los pasos en el orden en que se capturan, con lo que se teclea en cada uno y cuánto se ha visto. */
export function pasosDeCaptura(sheet: ProductPriceSheetDto | null | undefined, volume: ProductPriceVolumeDto | null | undefined, capture: ProductPriceCaptureDto | null | undefined, unidades: readonly (string | null)[]): PasoDeCaptura[] {
  const orden = sheet?.capture_order ?? [];
  const pasos = orden.map((p): PasoDeCaptura => {
    const servers = capture?.steps.find((s) => s.what === p.what && (s.unit ?? null) === (p.unit ?? null))?.servers ?? [];
    const completo = servers.length > 0 && servers.every((s) => s.state === 'seen');
    const comun = { clave: `${p.what}|${p.unit ?? ''}`, avance: avanceDelPaso(servers), completo, espera: false };
    if (p.what === 'sheet') return {
      ...comun, titulo: 'Ficha del producto', seQuitan: 0,
      teclas: enOrdenDeFicha(sheet?.units ?? [], unidades).filter((u) => u.normal.origin !== 'same').map((u) => ({
        clave: u.unit, que: mayuscula(unidadTexto(u.unit)), desde: null, hasta: null, porcentaje: num(u.normal.markup).toFixed(4), precio: pesos(u.normal.price) })),
    };
    const escala = volume?.scales.find((s) => s.unit === p.unit);
    return {
      ...comun, titulo: `Precio por volumen · ${unidadTexto(p.unit)}`, seQuitan: escala?.removed ?? 0,
      teclas: (escala?.levels ?? []).map((l) => ({ clave: l.from, que: '', desde: l.from, hasta: l.to, porcentaje: num(l.markup).toFixed(4), precio: pesos(l.price) })),
    };
  });
  return pasos.map((p, i) => ({ ...p, espera: !p.completo && i < pasos.length - 1 }));
}

/** Dónde quedó un nivel más caro que el normal porque falta una captura. Lo mismo en varias sucursales se dice una vez. */
export function masCaros(capture: ProductPriceCaptureDto | null | undefined): string[] {
  const donde = new Map<string, Set<string>>();
  for (const d of capture?.dearer ?? []) {
    const que = `${unidadTexto(d.unit)} desde ${sinCeros(d.from)} cuesta ${pesos(d.level_price)}, más que el precio normal de ${pesos(d.normal_price)}. Captura ahí lo que falta.`;
    donde.set(que, (donde.get(que) ?? new Set()).add(d.server));
  }
  const todas = new Set((capture?.steps ?? []).flatMap((p) => p.servers.map((s) => s.server))).size;
  return [...donde].map(([que, en]) => `${en.size > 1 && en.size === todas ? `En las ${todas} sucursales` : [...en].map(warehouseName).join(', ')}: ${que}`);
}

/** Lo que lleva más de un día capturado a medias. `null` = nada, o es de hoy. */
export function aMediasTexto(desde: string | null | undefined, ahora: number = Date.now()): string | null {
  const t = desde ? new Date(desde).getTime() : NaN;
  if (Number.isNaN(t) || ahora - t <= 86_400_000) return null;
  const dias = Math.floor((ahora - t) / 86_400_000);
  return `A medias en Kepler desde hace ${dias === 1 ? 'un día' : `${dias} días`}`;
}

/** La regla está apagada y alguien pidió redondear: no va a pasar nada, y se dice. */
export const redondeoApagado = (unidades: UnidadDeFicha[], plan: ProductPriceChangePlanDto | null): boolean =>
  !!plan?.sheet && plan.sheet.rule == null && unidades.some((u) => u.redondear);
