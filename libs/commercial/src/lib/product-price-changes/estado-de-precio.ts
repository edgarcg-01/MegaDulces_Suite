/**
 * `[CPK.1.3]` La parte pura de la API del cambio de costo o precio: de las filas del ODS al estado que entiende el
 * armador (`@megadulces/platform-core`, `[CPK.1.2]`), la validación de lo que captura quien propone, cuándo una
 * propuesta se puede guardar y cuándo se aplica sin segunda firma (D4). Se prueba sin base
 * (`estado-de-precio.spec.ts`); el servicio sólo lee, llama aquí y guarda.
 */
import { createHash } from 'node:crypto';
import {
  normalizarFichaUnica, normalizarVolumen, VERSION_DE_LA_FICHA_UNICA,
  type EstadoDePrecioEnServidor, type PlanDeFichaUnica, type PlanDePrecioEnServidor, type PrecioResuelto, type PropuestaDePrecio, type PropuestaDeVolumen,
  type ReglaDeRedondeo, type UnidadDeFicha,
} from '@megadulces/platform-core';
import { warehouseName } from '@megadulces/contracts';
import type {
  ProductPriceChangeKind,
  ProductPriceFieldPlanDto,
  ProductPriceFieldResult,
  ProductPriceKeplerTable,
  ProductPriceServerPlanDto,
  ProductPriceServerStateDto,
  ProductPriceSheetDto,
  ProductPriceSheetPriceDto,
  ProductPriceThree,
  ProposeProductPriceChangeDto,
} from '@megadulces/contracts';

type Texto = string | null;

export interface FilaFicha {
  s: string; k: string; descripcion: string; prov: string;
  u1: Texto; u2: Texto; u3: Texto; f2: Texto; f3: Texto;
  k1: Texto; k2: Texto; k3: Texto; m1: Texto; m2: Texto; m3: Texto;
  p1: Texto; p2: Texto; p3: Texto; iva: Texto; ieps: Texto;
}
export interface FilaLista { s: string; prov: string; costo: Texto; d1: Texto; d2: Texto; t1: Texto; t2: Texto; t3: Texto }
export interface FilaTramo { s: string; u: string; n: string; desde: Texto; hasta: Texto; m: Texto; p: Texto }

export const TIPOS_DE_CAMBIO: readonly ProductPriceChangeKind[] = ['supplier_cost', 'markup', 'price', 'branch_cost', 'volume', 'price_sheet'];
/** El motivo va a la bitácora de Kepler (`kdpv_bitacora_precios.c9`). ⚠️ Su longitud en la base NO está medida
 *  (`[CPK.0.2]`, desde `md`): el tope de 80 es prudente, no medido. */
export const MOTIVO_MAXIMO = 80;
/** Lo que pone la vista previa en la bitácora mientras no hay motivo. No se guarda: proponer exige uno. */
export const MOTIVO_DE_VISTA_PREVIA = '(motivo por capturar)';

const vacio = (x: unknown): Texto => (x == null || String(x).trim() === '' ? null : String(x).trim());

// ── Del ODS al armador ───────────────────────────────────────────────────────────────────────

/** Una base por ficha. Una base sin ficha no aparece: la nombra `faltantes()`. */
export function armarEstados(fichas: FilaFicha[], lista: FilaLista[], tramos: FilaTramo[]): EstadoDePrecioEnServidor[] {
  return fichas.map((f) => ({
    servidor: f.s,
    ficha: {
      clave: f.k,
      descripcion: f.descripcion ?? '',
      proveedor: f.prov ?? '',
      unidades: [vacio(f.u1), vacio(f.u2), vacio(f.u3)],
      factores: ['1', vacio(f.f2), vacio(f.f3)],
      costos: [vacio(f.k1), vacio(f.k2), vacio(f.k3)],
      markups: [vacio(f.m1), vacio(f.m2), vacio(f.m3)],
      precios: [vacio(f.p1), vacio(f.p2), vacio(f.p3)],
      iva: vacio(f.iva),
      ieps: vacio(f.ieps),
    },
    lista: lista
      .filter((r) => r.s === f.s)
      .map((r) => ({
        proveedor: r.prov,
        costo: vacio(r.costo),
        // El tercer descuento (c7) no está en el ODS: viaja null y el armador lo declara al escribir.
        descuentos: [vacio(r.d1), vacio(r.d2), null] as [Texto, Texto, Texto],
        totales: [vacio(r.t1), vacio(r.t2), vacio(r.t3)] as [Texto, Texto, Texto],
      })),
    tramos: tramos.filter((t) => t.s === f.s).map((t) => ({ unidad: t.u, nivel: t.n, desde: vacio(t.desde), hasta: vacio(t.hasta), markup: vacio(t.m), precio: vacio(t.p) })),
  }));
}

export function faltantes(esperados: string[], estados: EstadoDePrecioEnServidor[]): string[] {
  const hay = new Set(estados.map((e) => e.servidor));
  return esperados.filter((s) => !hay.has(s));
}

export function estadoADto(e: EstadoDePrecioEnServidor, tramos: FilaTramo[]): ProductPriceServerStateDto {
  const rango = new Map(tramos.filter((t) => t.s === e.servidor).map((t) => [`${t.u}|${t.n}`, t]));
  return {
    server: e.servidor,
    description: e.ficha.descripcion,
    supplier_code: e.ficha.proveedor,
    units: e.ficha.unidades,
    factors: e.ficha.factores,
    costs: e.ficha.costos,
    markups: e.ficha.markups,
    prices: e.ficha.precios,
    iva: e.ficha.iva,
    ieps: e.ficha.ieps,
    supplier_rows: e.lista.map((r) => ({ supplier_code: r.proveedor, cost: r.costo, discounts: r.descuentos, totals: r.totales })),
    tiers: e.tramos.map((t) => {
      const r = rango.get(`${t.unidad}|${t.nivel}`);
      return { unit: t.unidad, level: t.nivel, from: vacio(r?.desde), to: vacio(r?.hasta), markup: t.markup, price: t.precio };
    }),
  };
}

/**
 * La huella de lo leído: si al aprobar no es la misma, lo vivo cambió desde que se propuso y la propuesta se vence
 * (§4.8). Mira sólo lo que entra al cálculo (no la descripción) y compara números como números, para que «10.000000» y
 * «10» no venzan nada. De un nivel de volumen mira también «desde» y «hasta» (`[CPK.1.7.2]`).
 */
export function huellaDeEstados(estados: EstadoDePrecioEnServidor[]): string {
  const num = (v: Texto) => (v == null ? '' : Number.isFinite(Number(v)) ? String(Number(v)) : v.trim());
  const canon = [...estados]
    .sort((a, b) => a.servidor.localeCompare(b.servidor))
    .map((e) => ({
      s: e.servidor,
      f: [e.ficha.proveedor, ...e.ficha.unidades.map((u) => u ?? ''), ...e.ficha.factores.map(num), ...e.ficha.costos.map(num),
        ...e.ficha.markups.map(num), ...e.ficha.precios.map(num), num(e.ficha.iva), num(e.ficha.ieps)],
      l: [...e.lista].sort((a, b) => a.proveedor.localeCompare(b.proveedor))
        .map((r) => [r.proveedor, num(r.costo), ...r.descuentos.map(num), ...r.totales.map(num)]),
      t: [...e.tramos].sort((a, b) => `${a.unidad}|${a.nivel}`.localeCompare(`${b.unidad}|${b.nivel}`))
        .map((t) => [t.unidad, num(t.nivel), num(t.desde ?? null), num(t.hasta ?? null), num(t.markup), num(t.precio)]),
    }));
  return createHash('sha256').update(JSON.stringify(canon)).digest('hex');
}

/**
 * `[CPK.1.8.3]` La huella de la ficha única: además de Kepler, la regla de redondeo y la versión del cálculo. La entrega la
 * vista previa, proponer la exige y aprobar la vuelve a sacar: si algo cambió, los precios ya no son los que se vieron.
 * `[CPK.1.9.3]` También el mínimo entre unidades, sólo encendido: apagado da la huella de siempre y nada por aprobar vence.
 */
export function huellaDeFichaUnica(estados: EstadoDePrecioEnServidor[], regla: ReglaDeRedondeo, minimo: string | null = null): string {
  return createHash('sha256')
    .update(JSON.stringify([huellaDeEstados(estados), regla ? [regla.modo, Number(regla.topePct)] : null, VERSION_DE_LA_FICHA_UNICA, ...(minimo == null ? [] : [Number(minimo)])]))
    .digest('hex');
}

const ORIGEN = { sugerido: 'suggested', a_mano: 'manual', igual: 'same' } as const;
const SIN_REDONDEAR = { tope: 'cap', empate: 'tie', sin_markup: 'no_markup' } as const;
const precioADto = (p: PrecioResuelto): ProductPriceSheetPriceDto => ({
  origin: ORIGEN[p.origen], base_markup: p.markupBase, exact_price: p.exacto, markup: p.markup, price: p.precio,
  not_rounded: p.sinRedondear ? SIN_REDONDEAR[p.sinRedondear] : null, suggested_price: p.sugerido,
  ...(p.corregido ? { raised: { before: p.corregido.antes, minimum: p.corregido.minimo } } : {}),
});
/** `[CPK.1.8.3]` Lo sugerido y lo puesto a mano, para la vista previa y para guardarlo con la propuesta. */
export function fichaUnicaADto(p: PlanDeFichaUnica, regla: ReglaDeRedondeo, minimo: string | null = null): ProductPriceSheetDto {
  return {
    rule: regla && { mode: regla.modo, cap_pct: regla.topePct },
    units: p.unidades.map((u) => ({
      unit: u.unidad, today: { markup: u.hoy.markup, price: u.hoy.precio }, normal: precioADto(u.normal),
      levels: u.niveles.map((v) => ({ ...precioADto(v), from: v.desde, to: v.hasta, today: v.hoy && { markup: v.hoy.markup, price: v.hoy.precio } })),
    })),
    also_changes: p.dePaso.map((d) => ({ unit: d.unidad, range: d.rango, before: d.antes, after: d.despues })),
    capture_order: p.captura.map((c) => (c.que === 'ficha' ? { what: 'sheet' as const, unit: null } : { what: 'levels' as const, unit: c.unidad })),
    ...(minimo == null ? {} : { min_unit_gap_pct: minimo }),
    ...(p.entreUnidades ? { unit_gap_brakes: p.entreUnidades.map((f) => ({
      unit: f.unidad, from: f.desde, price: f.precio, minimum: f.minimo, suggested_price: f.sugerido, larger_unit: f.mayor, price_by_larger: f.porMayor, server: f.servidor })) } : {}),
  };
}

// ── Lo que captura quien propone ─────────────────────────────────────────────────────────────

const DECIMAL = /^-?\d{1,9}(\.\d{1,6})?$/;
const SUCURSAL = /^[0-9]{2}$/;
const CLAVE = /^\S{1,30}$/;

/** `[CPK.1.8.3]` La captura de la ficha única, ya en su forma única. */
export interface PropuestaDeFichaUnica { kind: 'price_sheet'; unidades: UnidadDeFicha[] }

export interface PropuestaValidada {
  codigo: string;
  kind: ProductPriceChangeKind;
  propuesta: PropuestaDePrecio | PropuestaDeVolumen | PropuestaDeFichaUnica;
  /** `[CPK.1.8.3]` La huella que traía la vista previa; sólo la usa `price_sheet`. */
  huella: string | null;
  /** Lo que se guarda en `proposed`: la captura normalizada, con su base de dinero (ley 2). */
  guardada: Record<string, unknown>;
  motivo: string | null;
  evidencia: string | null;
  sucursal: string | null;
}

/** Valida la captura y la traduce a la propuesta del armador. `errores` vacío = buena. */
export function validarPropuesta(dto: Partial<ProposeProductPriceChangeDto> | undefined, o: { exigirMotivo: boolean }):
  { ok: true; valor: PropuestaValidada } | { ok: false; errores: string[] } {
  const e: string[] = [];
  const d = dto ?? {};
  const codigo = String(d.product_code ?? '').trim();
  if (!CLAVE.test(codigo)) e.push('la clave del producto es obligatoria, sin espacios y de hasta 30 caracteres');
  const kind = d.kind as ProductPriceChangeKind;
  if (!TIPOS_DE_CAMBIO.includes(kind)) e.push(`el tipo de cambio debe ser uno de ${TIPOS_DE_CAMBIO.join(', ')}`);

  const motivo = vacio(d.reason);
  if (o.exigirMotivo && (!motivo || motivo.length < 3)) e.push(`el motivo es obligatorio (mínimo 3 letras)${kind === 'volume' ? '' : ': va a la bitácora de Kepler'}`);
  if (motivo && motivo.length > MOTIVO_MAXIMO) e.push(`el motivo cabe en ${MOTIVO_MAXIMO} caracteres`);
  const evidencia = vacio(d.evidence_url);
  if (evidencia && evidencia.length > 1000) e.push('la liga de la evidencia es demasiado larga');

  const decimal = (v: unknown, que: string, rango: (x: number) => boolean, regla: string): string | null => {
    const s = vacio(v);
    if (s == null) { e.push(`falta ${que}`); return null; }
    if (!DECIMAL.test(s) || !rango(Number(s))) { e.push(`${que} debe ser un número ${regla} (se recibió «${s}»)`); return null; }
    return s;
  };
  const tres = (v: unknown, que: string, rango: (x: number) => boolean, regla: string): ProductPriceThree<string | null> | null => {
    if (!Array.isArray(v) || v.length !== 3) { e.push(`${que} lleva las tres unidades (null = no cambia)`); return null; }
    const r = v.map((x, i) => (vacio(x) == null ? null : decimal(x, `${que} de la unidad ${i + 1}`, rango, regla))) as ProductPriceThree<string | null>;
    if (r.every((x) => x == null)) e.push(`${que}: al menos una unidad tiene que cambiar`);
    return r;
  };
  const sobra = (campos: (keyof ProposeProductPriceChangeDto)[]) => {
    for (const c of campos) if (d[c] != null) e.push(`«${c}» no va en un cambio de tipo ${kind}`);
  };

  if (kind !== 'volume') sobra(['tiers']);
  if (kind !== 'price_sheet') sobra(['sheet', 'fingerprint']);

  let propuesta: PropuestaDePrecio | PropuestaDeVolumen | PropuestaDeFichaUnica | null = null;
  let guardada: Record<string, unknown> = {};
  let sucursal: string | null = null;
  if (kind === 'supplier_cost' || kind === 'branch_cost') {
    const proveedor = vacio(d.supplier_code);
    if (!proveedor || !CLAVE.test(proveedor)) e.push('falta el proveedor del renglón de la lista');
    const costo = decimal(d.cost, 'el costo de la unidad mayor', (x) => x > 0, 'mayor que cero');
    const ds = Array.isArray(d.discounts) && d.discounts.length === 3
      ? d.discounts.map((x, i) => decimal(vacio(x) ?? '0', `el descuento ${i + 1}`, (y) => y >= 0 && y < 100, 'entre 0 y 99.99'))
      : (e.push('los descuentos llevan tres valores (0 si no hay)'), [null, null, null]);
    sobra(['markups', 'prices']);
    if (kind === 'branch_cost') {
      sucursal = vacio(d.branch);
      if (!sucursal || !SUCURSAL.test(sucursal)) e.push('falta la sucursal (dos dígitos)');
      if (!evidencia) e.push('un costo de una sola sucursal lleva la lista o el acuerdo que lo justifica');
    } else sobra(['branch']);
    if (proveedor && costo && ds.every((x) => x != null)) {
      const descuentos = ds as [string, string, string];
      propuesta = kind === 'branch_cost'
        ? { kind, servidor: sucursal ?? '', proveedor, costo, descuentos }
        : { kind, proveedor, costo, descuentos };
      guardada = { kind, supplier_code: proveedor, cost: costo, discounts: descuentos, ...(sucursal ? { branch: sucursal } : {}) };
    }
  } else if (kind === 'markup') {
    sobra(['supplier_code', 'cost', 'discounts', 'prices', 'branch']);
    const markups = tres(d.markups, 'el markup', (x) => x > -100 && x < 10000, 'mayor que −100');
    if (markups) { propuesta = { kind, markups }; guardada = { kind, markups }; }
  } else if (kind === 'price') {
    sobra(['supplier_code', 'cost', 'discounts', 'markups', 'branch']);
    const precios = tres(d.prices, 'el precio', (x) => x > 0, 'mayor que cero');
    if (precios) { propuesta = { kind, precios }; guardada = { kind, prices: precios }; }
  } else if (kind === 'volume') {
    // `[CPK.1.7.3]` La captura llega en el inglés del contrato; las reglas viven en el armador (`normalizarVolumen`).
    sobra(['supplier_code', 'cost', 'discounts', 'markups', 'prices', 'branch']);
    const v = normalizarVolumen(Array.isArray(d.tiers)
      ? d.tiers.map((x) => ({
        unidad: x?.unit,
        niveles: Array.isArray(x?.levels) ? x.levels.map((y) => ({ desde: y?.from, hasta: y?.to ?? null, markup: y?.markup ?? null, precio: y?.price ?? null })) : [],
      }))
      : null);
    e.push(...v.errores);
    if (!v.errores.length) {
      propuesta = v.propuesta;
      guardada = { kind, tiers: v.propuesta.unidades.map((u) => ({ unit: u.unidad, levels: u.niveles.map((y) => ({ from: y.desde, to: y.hasta, markup: y.markup, price: y.precio })) })) };
    }
  }

  if (kind === 'price_sheet') {
    sobra(['supplier_code', 'cost', 'discounts', 'markups', 'prices', 'branch']);
    const v = normalizarFichaUnica(Array.isArray(d.sheet)
      ? d.sheet.map((x) => ({
        unidad: x?.unit, markup: x?.markup ?? null, precio: x?.price ?? null, redondear: x?.round === true,
        niveles: Array.isArray(x?.levels)
          ? x.levels.map((y) => ({ desde: y?.from, hasta: y?.to ?? null, markup: y?.markup ?? null, precio: y?.price ?? null, desdeHoy: y?.from_today ?? null }))
          : null,
      }))
      : null);
    e.push(...v.errores);
    if (!v.errores.length) {
      propuesta = { kind, unidades: v.unidades };
      guardada = { kind, sheet: v.unidades.map((u) => ({
        unit: u.unidad, markup: u.markup, price: u.precio, round: u.redondear,
        levels: u.niveles?.map((y) => ({ from: y.desde, to: y.hasta, markup: y.markup, price: y.precio, from_today: y.desdeHoy })) ?? null,
      })) };
    }
  }

  if (e.length || !propuesta) return { ok: false, errores: e.length ? e : ['la propuesta no está completa'] };
  return {
    ok: true,
    valor: { codigo, kind, propuesta, huella: vacio(d.fingerprint), guardada: { ...guardada, money: { currency: 'MXN', cost_taxes: 'excluded', price_taxes: 'as_in_ficha' } }, motivo, evidencia, sucursal },
  };
}

/**
 * D4 (validada por Edgar el 2026-12-20): **un cambio de costo de la lista con la lista o la factura del proveedor
 * adjunta, que conserva el markup, lo aplica Compras sin segunda firma.** El costo de la lista conserva el markup por
 * construcción (el armador recalcula el precio con el markup de la ficha). Un markup o un precio lo aprueba otra
 * persona, uno de los cuatro. El costo de una sola sucursal conserva el PRECIO y mueve el markup: cambia el margen, así
 * que también lleva segunda firma.
 */
export function seAplicaSinSegundaFirma(v: Pick<PropuestaValidada, 'kind' | 'evidencia'>): boolean {
  return v.kind === 'supplier_cost' && !!v.evidencia;
}

// ── Cuándo se puede guardar ──────────────────────────────────────────────────────────────────

export interface Veredicto { puede: boolean; porQueNo: string[]; casillas: number }

/**
 * R1 sólo acepta productos **homogéneos** (§4.11): la misma ficha en las nueve, ninguna base frenada por el armador y
 * algo que escribir. Un costo de una sola sucursal sólo mira la suya.
 */
/** `[CPK.1.4]` El motivo que falta: la pantalla lo pide en su propio campo, así que lo reconoce por este texto. */
export const FALTA_EL_MOTIVO = 'falta el motivo';
const CAMPO_DE_FICHA: Record<string, string> = {
  proveedor: 'proveedor', unidades: 'unidades', factores: 'factores', costos: 'costos', markups: 'markups', precios: 'precios', iva: 'IVA', ieps: 'IEPS',
};
/** El estado de un cambio abierto, en las palabras de la pantalla (nunca el valor en inglés de la base). */
export const ESTADO_ACTIVO: Record<string, string> = { proposed: 'por aprobar', approved: 'aprobado' };

/**
 * `[CPK.1.6]` Por qué no se propone otro mientras hay uno abierto, y qué lo libera: el aprobado se libera solo cuando
 * el testigo lo ve en Kepler (o se vence si allá quedó otro valor); el que espera aprobación, cuando se decide.
 */
export function porQueNoOtro(folio: string, status: string): string {
  return status === 'approved'
    ? `el producto ya tiene el cambio ${folio} aprobado: se libera solo cuando se vea en Kepler, o si se cancela`
    : `el producto ya tiene el cambio ${folio} ${ESTADO_ACTIVO[status] ?? 'abierto'}: decídelo o cancélalo antes de proponer otro`;
}

export function sePuedeProponer(a: {
  kind: ProductPriceChangeKind;
  sucursal: string | null;
  estados: EstadoDePrecioEnServidor[];
  planes: PlanDePrecioEnServidor[];
  faltantes: string[];
  distintos: string[];
  motivo: string | null;
  activo: { folio: string; status: string } | null;
}): Veredicto {
  // `[CPK.1.4]` Estos textos se pintan tal cual en la pantalla (regla 20 de la hoja): la sucursal por su nombre, nunca
  // por su número, y sin palabras de ingeniería ni de proyecto.
  const porQueNo: string[] = [];
  const nombres = (cs: string[]) => cs.map((c) => warehouseName(c)).join(', ');
  if (!a.estados.length) porQueNo.push('el producto no está en Kepler');
  if (a.kind === 'branch_cost') {
    if (a.sucursal && !a.estados.some((e) => e.servidor === a.sucursal)) porQueNo.push(`${warehouseName(a.sucursal)} no tiene la ficha del producto`);
  } else {
    if (a.faltantes.length) porQueNo.push(`falta la ficha en ${nombres(a.faltantes)}: sólo se proponen productos que están en todas las sucursales`);
    if (a.distintos.length) porQueNo.push(`sólo se proponen productos homogéneos, y la ficha no es igual en todas las sucursales (${a.distintos.map((d) => CAMPO_DE_FICHA[d] ?? d).join(', ')})`);
  }
  // El mismo freno en varias sucursales se dice una vez, con dónde: «En todas las sucursales: …» o sus nombres.
  const dondeFrena = new Map<string, string[]>();
  for (const p of a.planes) for (const m of p.motivos) dondeFrena.set(m, [...(dondeFrena.get(m) ?? []), p.servidor]);
  for (const [m, servidores] of dondeFrena) {
    const todas = a.estados.length > 1 && servidores.length === a.estados.length;
    porQueNo.push(`${todas ? 'En todas las sucursales' : nombres(servidores)}: ${m}`);
  }
  const casillas = a.planes.reduce((n, p) => n + p.casillas.length, 0);
  if (a.estados.length && !a.planes.some((p) => p.motivos.length) && casillas === 0) {
    porQueNo.push(a.kind === 'volume' ? 'los precios por volumen ya están así: no hay nada que cambiar'
      : a.kind === 'price_sheet' ? 'los precios ya están así: no hay nada que cambiar' : 'la propuesta no cambia la lista, el markup, el costo ni el precio');
  }
  if (!a.motivo || a.motivo.length < 3) porQueNo.push(FALTA_EL_MOTIVO);
  if (a.activo) porQueNo.push(porQueNoOtro(a.activo.folio, a.activo.status));
  return { puede: porQueNo.length === 0, porQueNo, casillas };
}

// ── El plan, de ida y de vuelta ──────────────────────────────────────────────────────────────

export function planADto(planes: PlanDePrecioEnServidor[]): ProductPriceServerPlanDto[] {
  return planes.map((p) => ({
    server: p.servidor,
    fields: p.casillas.map((c) => ({ server: c.servidor, table: c.tabla, row_key: c.renglon, field: c.campo, old_value: c.anterior, new_value: c.nuevo })),
    blockers: p.motivos,
    notices: p.avisos,
  }));
}

export interface FilaCasilla {
  server: string;
  kepler_table: ProductPriceKeplerTable;
  row_key: string;
  field: string;
  old_value: string | null;
  planned_value: string;
  /** `[CPK.1.6]` Lo que el testigo vio en Kepler. Sólo al leer del registro; al proponer no van. */
  observed_value?: string | null;
  result?: ProductPriceFieldResult;
}

export function casillasAFilas(planes: PlanDePrecioEnServidor[]): FilaCasilla[] {
  return planes.flatMap((p) => p.casillas.map((c) => ({
    server: c.servidor, kepler_table: c.tabla, row_key: c.renglon, field: c.campo, old_value: c.anterior, planned_value: c.nuevo,
  })));
}

/** `[CPK.1.9.3]` Lo guardado, de vuelta a planes: para ver cómo quedarían los precios que se están aprobando. */
export function filasAPlanes(filas: FilaCasilla[]): PlanDePrecioEnServidor[] {
  return [...new Set(filas.map((f) => f.server))].map((servidor) => ({
    servidor, motivos: [], avisos: [],
    casillas: filas.filter((f) => f.server === servidor).map((f) => ({ servidor, tabla: f.kepler_table, renglon: f.row_key, campo: f.field, anterior: f.old_value, nuevo: f.planned_value })),
  }));
}

/** El registro guardado, agrupado por base, en el orden en que se guardó. */
export function filasAPlan(filas: FilaCasilla[]): ProductPriceServerPlanDto[] {
  const por = new Map<string, ProductPriceFieldPlanDto[]>();
  for (const f of filas) {
    const lista = por.get(f.server) ?? [];
    lista.push({
      server: f.server, table: f.kepler_table, row_key: f.row_key, field: f.field, old_value: f.old_value, new_value: f.planned_value,
      ...(f.result ? { observed_value: f.observed_value ?? null, result: f.result } : {}),
    });
    por.set(f.server, lista);
  }
  return [...por.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([server, fields]) => ({ server, fields, blockers: [], notices: [] }));
}

export const folioDe = (numero: number | string): string => `CPK-${numero}`;

/** Dos capturas son la misma aunque Postgres reordene las llaves del JSON (jsonb las ordena a su modo). */
export function mismaCaptura(a: unknown, b: unknown): boolean {
  const canon = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(canon)
      : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])]))
        : x;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}
