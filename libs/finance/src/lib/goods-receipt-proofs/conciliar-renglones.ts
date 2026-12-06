import type { RemisionLine } from '@megadulces/platform-core';

/**
 * `[RE.53]` Conciliación por renglón: remisión del proveedor ↔ renglones de Kepler de la entrada.
 * Motor PURO (sin base): el servicio carga los datos y llama a `conciliarRenglones`; la regla de
 * qué se aprende solo (`aprendibles`) vive aquí también, junto a la que empareja.
 *
 * Tres cosas que el motor de RE.11 hacía mal, medidas en la entrada 0001088 de 8 Esquinas (AGA):
 *  1. **Comparaba el precio de la remisión CON IVA contra el costo de Kepler SIN IVA** con 5 % de
 *     tolerancia: los 14 renglones salían «Difiere precio» con la factura cuadrando a 5 centavos.
 *     En 8 de ellos el importe de la remisión entre el de Kepler da exactamente 1.16. Ahora la base
 *     se decide UNA vez por documento (con o sin IVA), por mayoría de los pares que ya cuadran en
 *     cantidad. ⛔ No se supone: en una muestra de 50 entradas la base normal es sin IVA (52
 *     renglones a 1.00 contra 9 a 1.16).
 *  2. **Emparejaba en el orden de la remisión** (el primero se llevaba el mejor nombre libre):
 *     «RED COLA 24/400» se quedó con «RED COLA 600 ML» y la 24/600 con «400ML». Ahora el
 *     emparejamiento es global y suma la cantidad y el importe como evidencia, no sólo el nombre.
 *  3. **Aprender era un botón por renglón** que nadie usó (la tabla de equivalencias tiene 0
 *     filas). Ahora se aprende solo al dar por buena la factura, con el umbral de `aprendibles`.
 */

export const QTY_TOL = 0.02;   // 2 % en cantidad (normalizada a piezas)
export const PRICE_TOL = 0.05; // 5 % en importe del renglón, en la misma base de IVA
export const IVA = 0.16;
/** Similitud mínima de nombre para considerar un par (la de RE.11). */
export const SIM_MIN = 0.34;
/**
 * `[RE.53]` UMBRAL DE APRENDIZAJE (decisión de diseño, 2026-10-29). Un par se aprende solo cuando
 * la factura se da por buena y además, en ese renglón:
 *   · la cantidad cuadra Y el importe cuadra (en la base de IVA del documento): dos evidencias que
 *     no dependen del nombre — un par cruzado las rompe (RED COLA 400↔600 da 1.58 y 0.63);
 *   · el nombre se parece al menos `SIM_APRENDER` (o vino por código de barras, que es exacto);
 *   · ningún otro renglón de la misma remisión resolvió al mismo SKU (si hay duda, no se aprende).
 */
export const SIM_APRENDER = 0.5;

/**
 * `[PQ.148]` Largo mínimo para que el código del proveedor (`NoIdentificacion` del CFDI) se tome como
 * llave. Medido en prod (2026-11-24, 60 días, sin CL005): los códigos de 1–2 caracteres son número de
 * RENGLÓN, no de producto — «1» aparece en 8 proveedores distintos, «2», «3», «4», «18», «19», «20» y
 * «27» en 4 o 5. Aprenderlos ligaría al primer renglón de cada factura con un producto cualquiera.
 */
export const CODIGO_MIN_LEN = 3;

/**
 * `[PQ.148]` El código del proveedor como llave: mayúsculas y espacios colapsados, **sin tocar los
 * ceros** (`0012` no es `12`, ver `CfdiParserService`). `null` si viene vacío o es más corto que
 * `CODIGO_MIN_LEN`.
 */
export function normCodigo(s: string | null | undefined): string | null {
  const t = String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  return t.length >= CODIGO_MIN_LEN ? t : null;
}

export interface RenglonKepler {
  linea: string; sku: string | null; nombre: string | null; unidad: string | null;
  cantidad: number; costo_unitario: number; importe: number;
  presentacion?: { cantidad: number | null; unidad: string; factor: number | null } | null;
}
export interface AliasAprendido { sku: string; nombre_interno: string | null; box_factor: number | null }

export interface EntradaConciliar {
  remision: RemisionLine[];
  kepler: RenglonKepler[];
  /** descripción normalizada (`normStr`) → alias aprendido para ESTE proveedor */
  aliases: Map<string, AliasAprendido>;
  /**
   * `[PQ.148]` código del proveedor (`normCodigo`) → alias aprendido para ESTE proveedor. Se consulta
   * ANTES que la descripción. Opcional: sin él, el motor se comporta exactamente como antes.
   */
  aliasesPorCodigo?: Map<string, AliasAprendido>;
  /**
   * `[PQ.148]` código del proveedor (`normCodigo`) → SKU que enseña la HISTORIA
   * (`commercial.v_supplier_item_code_history`, sólo las `estable`). Se consulta DESPUÉS de lo que una
   * persona confirmó (alias) y del código de barras: es una inferencia —acertó 1,054 de 1,058 con
   * datos que no vio, contra 0 de 1,025 del placebo— no una confirmación. Opcional.
   */
  historiaPorCodigo?: Map<string, AliasAprendido>;
  /** código de barras → sku */
  barcodes: Map<string, string>;
  /** sku → piezas por caja */
  boxFactor: Map<string, number>;
}

export type BasePrecio = 'sin_iva' | 'con_iva' | 'sin_medir';

export interface ReconciledLine {
  idx: number;
  remision: RemisionLine;
  kepler: RenglonKepler | null;
  resolved_sku: string | null;
  resolved_nombre: string | null;
  /**
   * `[RE.56]` `numeros` = el nombre no alcanzaba, pero la cantidad y el importe cuadran exactos.
   * `[PQ.148]` `historia` = el código del proveedor ya cayó siempre en ese SKU en facturas aplicadas.
   */
  method: 'alias' | 'barcode' | 'historia' | 'descripcion' | 'numeros' | 'sin_match';
  score: number;
  /** `[RE.72]` Factor de caja MEDIDO; `null` si no hay (antes se suponía 1). */
  box_factor: number | null;
  /** La cantidad de la remisión en la unidad BASE de Kepler (`kepler.unidad`), no necesariamente piezas. */
  qty_remision_pz: number | null;
  qty_kepler: number | null;
  qty_match: boolean | null;
  estado_unidad?: 'equivalencia' | 'por_confirmar';
  price_match: boolean | null;
  /** `[RE.56]` `agrupado` = junto con otros renglones de la remisión forma UN renglón de Kepler. */
  status: 'cuadra' | 'difiere_cantidad' | 'difiere_precio' | 'revisar' | 'agrupado' | 'sin_match';
  alias_hit: boolean;
  /** `[RE.56]` Si es parte de un grupo: la línea de Kepler y cuántos renglones lo forman. */
  grupo?: { linea: string; renglones: number } | null;
}

export interface Conciliacion {
  lines: ReconciledLine[];
  kepler_orphans: RenglonKepler[];
  base_precio: BasePrecio;
  /**
   * `[RE.60]` Lo que se leyó como renglón y no trae ni cantidad ni importe: una nota a mano, el
   * sello, la plaza («Abastos LP» en 06/0001220). Conciliarlo pintaba un «sin match» sobre algo que
   * no es producto. No se tira en silencio: se devuelve para que la pantalla lo diga.
   */
  no_producto: RemisionLine[];
}

/** `[RE.60]` Sin cantidad (o cantidad 0) y sin importe: no es un renglón de producto. */
export function esRenglonDeProducto(r: RemisionLine): boolean {
  const q = Number(r.cantidad);
  const conCantidad = r.cantidad != null && Number.isFinite(q) && q !== 0;
  return conCantidad || importeRemision(r) != null;
}

/** Normaliza texto para comparar: minúsculas, sin acentos, puntuación → espacio. */
export function normStr(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['de', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'o', 'con', 'sin', 'para',
  'pz', 'pza', 'pzs', 'pzas', 'gr', 'grs', 'kg', 'ml', 'lt', 'cja', 'caja', 'paq', 'c', 'pieza', 'piezas']);

/** Tokeniza: descarta tokens de 1 carácter, palabras vacías y unidades sueltas. */
export function tokenize(s: string): string[] {
  return normStr(s).split(/\s+/).filter((t) => t.length >= 2 && !STOP.has(t));
}

/**
 * Similitud nombre del proveedor ↔ nombre Kepler: cobertura de tokens con Jaccard suave y un
 * bono por el primer token (la marca). 0..1. Es la de RE.11, sin cambios.
 */
export function lineSimilarity(remTokens: string[], kepTokens: string[]): number {
  if (!remTokens.length || !kepTokens.length) return 0;
  const enKep = (t: string) => kepTokens.some((k) => k === t || casiIgual(t, k));
  const matched = remTokens.filter(enKep).length;
  const coverage = matched / remTokens.length;
  const union = new Set([...remTokens, ...kepTokens]).size;
  const jaccard = matched / union;
  let score = 0.7 * coverage + 0.3 * jaccard;
  if (remTokens[0] && enKep(remTokens[0])) score = Math.min(1, score + 0.1);
  return score;
}

/**
 * `[RE.56]` Una falta de ortografía del proveedor: «OJUELA» por «HOJUELA» (0000276 de Canindo).
 * Distancia de edición 1, sólo entre palabras de 5+ LETRAS: «400» y «600» siguen siendo distintos
 * (es el cruce RED COLA 400↔600 de RE.53), y una palabra corta cambia de sentido con una letra.
 */
export function casiIgual(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  if (!/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b)) return false;
  // Levenshtein acotado a 1: se recorre una vez y se permite un solo tropiezo.
  let i = 0, j = 0, tropiezos = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++tropiezos > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return tropiezos + (a.length - i) + (b.length - j) <= 1;
}

const esCaja = (unidad: string | null | undefined) => /(CJA|CAJA|CJ|BULTO|PAQ|DISPLAY|MASTER)/.test((unidad || '').toUpperCase());

/** Importe del renglón de la remisión: el impreso, o cantidad × precio si no vino. */
function importeRemision(r: RemisionLine): number | null {
  const imp = Number(r.importe);
  if (r.importe != null && Number.isFinite(imp) && imp > 0) return imp;
  const q = Number(r.cantidad), p = Number(r.precio_unitario);
  return r.cantidad != null && r.precio_unitario != null && q > 0 && p > 0 ? q * p : null;
}

/** `[RE.72]` Kilos y gramos: no se convierten a piezas ni a cajas (no hay factor de peso). */
export const esPeso = (unidad: string | null | undefined) =>
  /^(KG|KGM|KGS|KILO|KILOS|KILOGRAMOS?|GR|GRS|GRM|GRAMOS?)$/.test((unidad || '').toUpperCase().replace(/[^A-Z]/g, ''));

/**
 * La cantidad de la remisión llevada a la unidad BASE de Kepler (`kdm2.c9`, rotulada en `c11`). Una
 * caja sin factor medido no se puede llevar: `null`, nunca «el factor es 1».
 */
function cantidadPiezas(r: RemisionLine, bf: number | null): number | null {
  if (r.cantidad == null || !Number.isFinite(Number(r.cantidad))) return null;
  if (!esCaja(r.unidad)) return Number(r.cantidad);
  return bf ? Number(r.cantidad) * bf : null;
}

const casaQty = (q: number, k: number) => Math.abs(q - k) / Math.max(Math.abs(k), 1) <= QTY_TOL;

function presentacionCaja(k: RenglonKepler) {
  return k.presentacion && esCaja(k.presentacion.unidad) && !esPeso(k.unidad) ? k.presentacion : null;
}

/** [RE.100] El factor histórico sólo vale si reconstruye la cantidad base del renglón. */
function factorCapturado(k: RenglonKepler): number | null {
  const p = presentacionCaja(k);
  if (!p || p.cantidad == null || p.cantidad <= 0 || p.factor == null || p.factor <= 1) return null;
  return Math.abs(p.cantidad * p.factor - k.cantidad) <= 0.0001 ? p.factor : null;
}

/**
 * `[RE.72]` ¿La cantidad de la remisión casa con la de Kepler? Y en qué cantidad se leyó.
 *
 * La cantidad de Kepler está en su unidad BASE (`kdm2.c9`; `c11` es su rótulo: PAQ, PZA, KG…) y
 * el rótulo de la remisión NO es confiable: medido en prod (2026-11-14, 1,806 evidencias de 75 días),
 * 1,277 renglones salían «Difiere cantidad» con el importe cuadrando. El proveedor pone «H87»
 * (pieza) a lo que son cajas (CERIZE 75 GRS: 15 «H87» → 450 PAQ, factor 30), o factura en kilos lo
 * que Kepler recibe en piezas (ROLLO DE GUAYABA: 109.8 KGM → 224 PZA). Árbitro: en los pares cuyo
 * importe cuadra, la cantidad casa cruda o como `remisión × factor` y NUNCA como `Kepler × factor`.
 *
 * Por eso se prueban las dos lecturas, cruda y por el factor medido. Si ninguna casa: es diferencia
 * si las dos unidades son comparables; si una es de peso y la otra no, o es una caja sin factor
 * medido, `null`: no se puede afirmar ni que cuadra ni que difiere.
 *
 * `paraEmparejar`: al ELEGIR pareja, lo que el papel rotula caja se lee sólo con su factor. Leerlo
 * crudo también desacomodaba los pares («1 CJA» se iba con el renglón de Kepler que trae 1, en
 * 08/0000543); crudo sólo vale para el veredicto de un par ya formado (122 de 2,403 pares caja→caja
 * con importe que cuadra casan así).
 */
export function cantidadCasa(r: RemisionLine, k: RenglonKepler, bf: number | null, paraEmparejar = false): { qty: number | null; casa: boolean | null } {
  if (r.cantidad == null || !Number.isFinite(Number(r.cantidad))) return { qty: null, casa: null };
  const q = Number(r.cantidad);
  const empaque = presentacionCaja(k);
  const conFactor = bf && bf > 1 && !(empaque && esPeso(r.unidad)) ? q * bf : null;
  const caja = esCaja(r.unidad);
  // Una caja SIN factor medido sólo puede casar cruda (es lo único que se sabe de ella).
  const cajaEnOtraUnidad = empaque && caja && normStr(r.unidad || '') !== normStr(k.unidad || '');
  const lecturas = cajaEnOtraUnidad ? [conFactor]
    : caja && paraEmparejar ? [conFactor ?? q]
    : caja ? [conFactor, q] : [q, conFactor];
  for (const x of lecturas) if (x != null && casaQty(x, k.cantidad)) return { qty: x, casa: true };
  const qty = cantidadPiezas(r, bf);
  if (qty == null || esPeso(r.unidad) !== esPeso(k.unidad)) return { qty, casa: null };
  return { qty, casa: false };
}

/** Para emparejar (base de IVA, pares por números, puntaje). El veredicto usa `cantidadCasa`. */
function cuadraCantidad(r: RemisionLine, k: RenglonKepler, bf: number | null): boolean | null {
  return cantidadCasa(r, k, bf, true).casa;
}

/** El importe de la remisión, llevado a la base de Kepler (sin IVA), contra el de Kepler. */
function cuadraImporte(r: RemisionLine, k: RenglonKepler, base: BasePrecio): boolean | null {
  const ri = importeRemision(r);
  if (ri == null || !(k.importe > 0)) return null;
  const dentro = (x: number) => Math.abs(x - k.importe) / k.importe <= PRICE_TOL;
  // Con IVA: el renglón exento (tasa 0) llega sin IVA aunque el resto lo traiga.
  return base === 'con_iva' ? dentro(ri / (1 + IVA)) || dentro(ri) : dentro(ri);
}

interface Par { i: number; j: number; sim: number; metodo: ReconciledLine['method']; bf: number | null }

/**
 * Concilia la remisión contra los renglones de Kepler. Puro y determinista: mismo insumo, mismo
 * resultado (los empates se rompen por orden de remisión y luego de Kepler).
 */
export function conciliarRenglones(e: EntradaConciliar): Conciliacion {
  const leidos = e.remision.filter((l) => l && l.descripcion);
  const rem = leidos.filter(esRenglonDeProducto);
  const noProducto = leidos.filter((l) => !esRenglonDeProducto(l));
  const kep = e.kepler;
  const kepTokens = kep.map((k) => tokenize(k.nombre || ''));
  // `[RE.72]` Sin factor medido es `null`, no 1: con 1, una caja se comparaba como pieza.
  const bfDe = (sku: string | null, alias?: AliasAprendido | null): number | null =>
    (sku && e.boxFactor.get(sku)) || alias?.box_factor || null;
  const bfDeRenglon = (k: RenglonKepler, alias?: AliasAprendido | null): number | null =>
    presentacionCaja(k) ? factorCapturado(k) : bfDe(k.sku, alias);

  // 1) Lo determinista primero: alias aprendido y código de barras fijan el SKU.
  const fijo = new Map<number, { sku: string; nombre: string | null; metodo: 'alias' | 'barcode' | 'historia'; alias: AliasAprendido | null }>();
  const skusEntrada = new Set(kep.map((k) => k.sku).filter((s): s is string => !!s));
  rem.forEach((r, i) => {
    // `[PQ.148]` El código del proveedor manda sobre la descripción, pero SÓLO si su producto viene en
    // esta entrada: un código que el proveedor reusó para otra presentación no debe fijar un SKU
    // ausente y pintar «sin match» sobre algo que sí llegó. Entonces se sigue como antes.
    const cod = normCodigo(r.sku_proveedor);
    const porCodigo = cod ? e.aliasesPorCodigo?.get(cod) : undefined;
    if (porCodigo && skusEntrada.has(porCodigo.sku)) {
      fijo.set(i, { sku: porCodigo.sku, nombre: porCodigo.nombre_interno, metodo: 'alias', alias: porCodigo });
      return;
    }
    const alias = e.aliases.get(normStr(r.descripcion || ''));
    if (alias) { fijo.set(i, { sku: alias.sku, nombre: alias.nombre_interno, metodo: 'alias', alias }); return; }
    const bc = (r.codigo_barras || '').trim();
    const sku = bc.length >= 8 ? e.barcodes.get(bc) : undefined;
    if (sku) { fijo.set(i, { sku, nombre: null, metodo: 'barcode', alias: null }); return; }
    // `[PQ.148]` Lo que enseña la historia, al último y con la misma condición que el código confirmado:
    // su producto tiene que venir en esta entrada. Sin alias: su factor no es una caja medida.
    const porHistoria = cod ? e.historiaPorCodigo?.get(cod) : undefined;
    if (porHistoria && skusEntrada.has(porHistoria.sku)) {
      fijo.set(i, { sku: porHistoria.sku, nombre: porHistoria.nombre_interno, metodo: 'historia', alias: null });
    }
  });

  // 2) Candidatos: el SKU fijo contra su renglón de Kepler; el resto, por nombre contra todos.
  const cands: Par[] = [];
  rem.forEach((r, i) => {
    const f = fijo.get(i);
    if (f) {
      kep.forEach((k, j) => { if (k.sku === f.sku) cands.push({ i, j, sim: f.metodo === 'alias' ? 1 : 0.95, metodo: f.metodo, bf: bfDeRenglon(k, f.alias) }); });
      return;
    }
    const t = tokenize(r.descripcion || '');
    kep.forEach((k, j) => {
      const sim = lineSimilarity(t, kepTokens[j]);
      if (sim >= SIM_MIN) cands.push({ i, j, sim, metodo: 'descripcion', bf: bfDeRenglon(k) });
    });
  });

  // 3) La base de IVA del DOCUMENTO: entre los pares que cuadran en cantidad, ¿el importe de la
  //    remisión es el de Kepler (sin IVA) o el de Kepler × 1.16? Gana la mayoría; sin pares, no se
  //    sabe y se declara.
  let a1 = 0, aIva = 0;
  for (const p of cands) {
    const r = rem[p.i], k = kep[p.j];
    if (cuadraCantidad(r, k, p.bf) !== true) continue;
    const ri = importeRemision(r);
    if (ri == null || !(k.importe > 0)) continue;
    const q = ri / k.importe;
    if (Math.abs(q - 1) <= PRICE_TOL) a1++;
    else if (Math.abs(q / (1 + IVA) - 1) <= PRICE_TOL) aIva++;
  }
  // `[RE.76]` Documento MIXTO: renglones exentos (×1.00) y gravados (×1.16) en la misma factura. Con
  // mayoría simple, la base `sin_iva` pintaba «Difiere precio» en todos los gravados (08/0000543:
  // caramelos a ×1.04 y chocolates a ×1.16). `con_iva` ya acepta los dos (el exento llega sin IVA).
  // ⛔ Los votos salen de los CANDIDATOS, y un par equivocado vota ×1.16 por casualidad (RED COLA 12/1.5
  // contra 8/3.0 da ×1.15): en facturas sin IVA eso llega al 12–25 % de los votos. Medido en prod
  // (2026-11-14, 1,792 evidencias): las facturas mixtas reales tienen ×1.16 en el 40–50 % de los votos.
  // Por eso: con_iva si gana, o si tiene al menos 2 votos y un TERCIO del total. Un voto solo nunca
  // basta (un renglón cobrado 16 % de más en una factura sin IVA, la negativa de RE.53).
  const mixto = aIva >= 2 && aIva * 3 >= a1 + aIva;
  const base: BasePrecio = a1 + aIva === 0 ? 'sin_medir' : aIva > a1 || mixto ? 'con_iva' : 'sin_iva';

  // 3b) `[RE.56]` Pares por NÚMEROS: el nombre no llegó al mínimo, pero la cantidad cuadra y el
  //     importe también (o no se puede medir y esa cantidad es única en la entrada). En 0000276
  //     «FRANCESA SABOR PAPA ADOBADA 10» sólo tenía por nombre a «HOJUELA PAPA ADOBADA 20»; el
  //     suyo, «FRITURA ADOBADA 10», se parecía 0.22 y nunca entraba a competir.
  const yaEs = new Set(cands.map((p) => `${p.i}|${p.j}`));
  rem.forEach((r, i) => {
    if (fijo.has(i)) return;
    const t = tokenize(r.descripcion || '');
    kep.forEach((k, j) => {
      if (yaEs.has(`${i}|${j}`)) return;
      const bf = bfDeRenglon(k);
      if (cuadraCantidad(r, k, bf) !== true) return;
      const imp = cuadraImporte(r, k, base);
      if (imp === false) return;
      if (imp === null && kep.filter((o) => Math.abs(o.cantidad - k.cantidad) / Math.max(Math.abs(k.cantidad), 1) <= QTY_TOL).length > 1) return;
      cands.push({ i, j, sim: lineSimilarity(t, kepTokens[j]), metodo: 'numeros', bf });
    });
  });

  // 4) Emparejamiento GLOBAL: nombre + cantidad + importe. Un par fijo (alias/barras) va primero.
  const puntaje = (p: Par) => {
    const r = rem[p.i], k = kep[p.j];
    const q = cuadraCantidad(r, k, p.bf) === true ? 0.5 : 0;
    const m = cuadraImporte(r, k, base) === true ? 0.5 : 0;
    return (p.metodo === 'descripcion' || p.metodo === 'numeros' ? 0 : 10) + p.sim + q + m;
  };
  const orden = cands.map((p) => ({ p, s: puntaje(p) }))
    .sort((a, b) => b.s - a.s || a.p.i - b.p.i || a.p.j - b.p.j);
  const remUsado = new Map<number, Par>();
  const kepUsado = new Set<number>();
  for (const { p } of orden) {
    if (remUsado.has(p.i) || kepUsado.has(p.j)) continue;
    remUsado.set(p.i, p); kepUsado.add(p.j);
  }

  // 4b) `[RE.84]` Un par 1:1 que DIFIERE en cantidad cede ante un grupo EXACTO que lo incluye. El
  //     proveedor facturó el mismo producto en dos renglones (CEDIS 0010301, PAF GDL/329: 15 cajas a
  //     $1,323 con 6 % de descuento + 1 caja de regalo a $0.01) y Kepler lo recibió en uno (192 pz =
  //     16 cajas). El 1:1 se quedaba con las 15 cajas («Difiere cantidad», 180 ≠ 192) y dejaba la de
  //     regalo «Sin match», con el total cuadrando al centavo. El paso 5 no lo veía: sólo agrupa
  //     renglones de Kepler SIN pareja.
  const regrupados = reagruparParesQueDifieren(rem, kep, remUsado, fijo, bfDeRenglon, base);

  // 5) `[RE.56]` N:1 — Kepler capturó varias figuras del proveedor con UN código (0000276:
  //    MINIRRUEDA 40 + ENFRUTA DE HARINA 30 + ANILLO 30 = «FRITURA DE HARINA» 100). Para cada
  //    renglón de Kepler sin pareja, se busca el subconjunto de renglones sueltos que suma su
  //    cantidad y su importe. ⛔ Sólo si es ÚNICO: con dos combinaciones posibles no se elige.
  const grupos = agruparHuerfanos(rem, kep, remUsado, kepUsado, fijo, bfDeRenglon, base, regrupados);

  const lines: ReconciledLine[] = rem.map((r, i) => {
    const p = remUsado.get(i);
    const f = fijo.get(i);
    const g = grupos.get(i) ?? regrupados.get(i);
    if (!p && g) {
      const k = kep[g.j];
      return {
        idx: i, remision: r, kepler: k, resolved_sku: k.sku, resolved_nombre: k.nombre,
        method: 'numeros', score: 0, box_factor: bfDeRenglon(k),
        qty_remision_pz: cantidadPiezas(r, bfDeRenglon(k)), qty_kepler: k.cantidad,
        qty_match: null, price_match: null, status: 'agrupado', alias_hit: false,
        grupo: { linea: k.linea, renglones: g.n },
      };
    }
    if (!p) {
      // Un SKU fijo cuyo renglón de Kepler no está en esta entrada sigue resuelto, sin par.
      return {
        idx: i, remision: r, kepler: null,
        resolved_sku: f?.sku ?? null, resolved_nombre: f?.nombre ?? null,
        method: f ? f.metodo : 'sin_match', score: f ? (f.metodo === 'alias' ? 1 : 0.95) : 0,
        box_factor: bfDe(f?.sku ?? null, f?.alias), qty_remision_pz: cantidadPiezas(r, bfDe(f?.sku ?? null, f?.alias)),
        qty_kepler: null, qty_match: null, price_match: null, status: 'sin_match', alias_hit: f?.metodo === 'alias',
      };
    }
    const k = kep[p.j];
    const { qty: qtyPz, casa } = cantidadCasa(r, k, p.bf);
    const price_match = cuadraImporte(r, k, base);
    const presentacion = presentacionCaja(k);
    const factor = factorCapturado(k);
    const requiereConfirmar = casa !== true && price_match === true && presentacion
      && !esPeso(r.unidad) && factor == null
      && (esCaja(r.unidad) || (r.cantidad != null && presentacion.cantidad != null
        && casaQty(r.cantidad, presentacion.cantidad)));
    const qty_match = requiereConfirmar ? null : casa;
    const estado_unidad = requiereConfirmar ? 'por_confirmar'
      : qty_match === true && price_match === true && qtyPz !== r.cantidad && factor != null
        ? 'equivalencia' : undefined;
    // `[RE.73]` «Cuadra» sólo si casan la cantidad Y el importe. Con el importe sin medir (sin importe
    // en el papel, o sin base de IVA) era «cuadra» por la cantidad sola: 91 renglones en 32 entradas.
    const status: ReconciledLine['status'] =
      qty_match === false ? 'difiere_cantidad'
      : price_match === false ? 'difiere_precio'
      : qty_match === true && price_match === true ? 'cuadra' : 'revisar';
    return {
      idx: i, remision: r, kepler: k,
      resolved_sku: k.sku, resolved_nombre: f?.nombre || k.nombre,
      method: p.metodo, score: Number(p.sim.toFixed(3)), box_factor: p.bf,
      qty_remision_pz: qtyPz, qty_kepler: k.cantidad, qty_match, price_match, status, estado_unidad,
      alias_hit: p.metodo === 'alias',
    };
  });

  const agrupados = new Set([...grupos.values(), ...regrupados.values()].map((g) => g.j));
  return { lines, kepler_orphans: kep.filter((_, j) => !kepUsado.has(j) && !agrupados.has(j)), base_precio: base, no_producto: noProducto };
}

/**
 * `[RE.84]` Para cada par 1:1 cuya cantidad DIFIERE (`casa === false`, no `null`): ¿hay UN solo
 * subconjunto de {ese renglón + renglones sueltos de la remisión} que sume la cantidad Y el importe del
 * renglón de Kepler? Si lo hay, el par se deshace y esos renglones quedan como grupo de ese renglón de
 * Kepler (que sigue usado). Más estricto que `agruparHuerfanos` porque deshace algo: el importe tiene
 * que poder medirse en TODOS los renglones (la cantidad sola no basta), y con dos combinaciones
 * posibles el par se queda como estaba. Un suelto con SKU fijo sólo entra al grupo de SU SKU.
 */
function reagruparParesQueDifieren(
  rem: RemisionLine[], kep: RenglonKepler[], remUsado: Map<number, Par>,
  fijo: Map<number, { sku: string }>, bfDeRenglon: (k: RenglonKepler) => number | null, base: BasePrecio,
): Map<number, { j: number; n: number }> {
  const out = new Map<number, { j: number; n: number }>();
  for (const [i, p] of [...remUsado.entries()]) {
    const k = kep[p.j];
    if (!(k.importe > 0) || cantidadCasa(rem[i], k, p.bf).casa !== false) continue;
    const bf = bfDeRenglon(k);
    const sueltos = rem.map((_, x) => x)
      .filter((x) => x !== i && !remUsado.has(x) && !out.has(x) && (!fijo.has(x) || fijo.get(x)!.sku === k.sku))
      .slice(0, GRUPO_MAX_SUELTOS - 1);
    const miembros = [i, ...sueltos];
    const qty = miembros.map((x) => cantidadPiezas(rem[x], bf));
    const imp = miembros.map((x) => importeRemision(rem[x]));
    const hallados: number[][] = [];
    const elegir = (desde: number, tomados: number[]) => {
      if (hallados.length > 1) return; // ya es ambiguo
      if (tomados.length >= 2) {
        const q = tomados.reduce((s, x) => s + (qty[x] as number), 0);
        const im = tomados.reduce((s, x) => s + (imp[x] as number), 0);
        if (casaQty(q, k.cantidad) && importeCuadra(im, k.importe, base)) hallados.push([...tomados]);
      }
      if (tomados.length === GRUPO_MAX) return;
      for (let x = desde; x < miembros.length; x++) if (qty[x] != null && imp[x] != null) elegir(x + 1, [...tomados, x]);
    };
    if (qty[0] == null || imp[0] == null) continue;
    elegir(1, [0]); // el renglón del par va SIEMPRE: el grupo lo explica a él
    if (hallados.length !== 1) continue;
    for (const x of hallados[0]) out.set(miembros[x], { j: p.j, n: hallados[0].length });
    remUsado.delete(i);
  }
  return out;
}

/** `[RE.56]` Cuántos renglones sueltos se prueban como máximo, y de qué tamaño puede ser un grupo. */
export const GRUPO_MAX_SUELTOS = 14;
export const GRUPO_MAX = 5;

/**
 * `[RE.56]` renglón de la remisión → el renglón de Kepler que forma con otros. Un suelto con SKU fijo
 * (alias o barras) sólo entra al grupo de SU SKU. Sin importes medibles en todo el subconjunto,
 * decide la cantidad sola, y la regla de unicidad es la que evita adivinar.
 */
function agruparHuerfanos(
  rem: RemisionLine[], kep: RenglonKepler[], remUsado: Map<number, Par>, kepUsado: Set<number>,
  fijo: Map<number, { sku: string }>, bfDeRenglon: (k: RenglonKepler) => number | null, base: BasePrecio,
  /** `[RE.84]` Renglones que ya forman grupo con el renglón de Kepler de un par que cedió. */
  yaAgrupados: Map<number, unknown> = new Map(),
): Map<number, { j: number; n: number }> {
  const out = new Map<number, { j: number; n: number }>();
  kep.forEach((k, j) => {
    if (kepUsado.has(j)) return;
    const sueltos = rem.map((_, i) => i)
      .filter((i) => !remUsado.has(i) && !out.has(i) && !yaAgrupados.has(i) && (!fijo.has(i) || fijo.get(i)!.sku === k.sku))
      .slice(0, GRUPO_MAX_SUELTOS);
    if (sueltos.length < 2) return;
    const bf = bfDeRenglon(k);
    const qty = sueltos.map((i) => cantidadPiezas(rem[i], bf));
    const imp = sueltos.map((i) => importeRemision(rem[i]));
    const hallados: number[][] = [];
    const elegir = (desde: number, tomados: number[]) => {
      if (hallados.length > 1) return; // ya es ambiguo
      if (tomados.length >= 2) {
        const q = tomados.reduce((s, x) => s + (qty[x] ?? NaN), 0);
        if (Math.abs(q - k.cantidad) / Math.max(Math.abs(k.cantidad), 1) <= QTY_TOL) {
          const is = tomados.map((x) => imp[x]);
          const ok = is.every((x) => x != null) && k.importe > 0
            ? importeCuadra(is.reduce((s: number, x) => s + (x as number), 0), k.importe, base)
            : true;
          if (ok) hallados.push([...tomados]);
        }
      }
      if (tomados.length === GRUPO_MAX) return;
      for (let x = desde; x < sueltos.length; x++) if (qty[x] != null) elegir(x + 1, [...tomados, x]);
    };
    elegir(0, []);
    if (hallados.length !== 1) return;
    for (const x of hallados[0]) out.set(sueltos[x], { j, n: hallados[0].length });
  });
  return out;
}

/** El importe de la remisión (en la base del documento) contra el de Kepler, ±`PRICE_TOL`. */
function importeCuadra(ri: number, kImporte: number, base: BasePrecio): boolean {
  const dentro = (x: number) => Math.abs(x - kImporte) / kImporte <= PRICE_TOL;
  return base === 'con_iva' ? dentro(ri / (1 + IVA)) || dentro(ri) : dentro(ri);
}

export interface Aprendible {
  descripcion: string; sku: string; nombre_interno: string | null;
  unidad_proveedor: string | null; box_factor: number | null; refuerza: boolean;
  /**
   * `[PQ.148]` El código del proveedor (`normCodigo`) cuando sirve de llave: `null` si no vino, si es
   * más corto que `CODIGO_MIN_LEN` o si la misma factura lo repite en otro renglón (27 de 2,274
   * facturas en 60 días lo hacen: ahí el código no distingue productos).
   */
  codigo_proveedor: string | null;
}

/**
 * `[RE.53]` Qué se aprende solo al dar por buena la factura (umbral en `SIM_APRENDER`). Un alias que
 * ya existía y volvió a cuadrar se REFUERZA (sube su confianza); uno que no cuadró no se toca.
 */
export function aprendibles(c: Conciliacion): Aprendible[] {
  const porSku = new Map<string, number>();
  for (const l of c.lines) if (l.resolved_sku) porSku.set(l.resolved_sku, (porSku.get(l.resolved_sku) ?? 0) + 1);
  // `[PQ.148]` Un código que la factura repite en dos renglones no identifica a ninguno de los dos.
  const porCodigo = new Map<string, number>();
  for (const l of c.lines) { const k = normCodigo(l.remision.sku_proveedor); if (k) porCodigo.set(k, (porCodigo.get(k) ?? 0) + 1); }
  const codigoDe = (l: ReconciledLine): string | null => {
    const k = normCodigo(l.remision.sku_proveedor);
    return k && porCodigo.get(k) === 1 ? k : null;
  };
  return c.lines
    .filter((l) => l.kepler && l.resolved_sku && l.remision.descripcion
      && l.qty_match === true && l.price_match === true
      && porSku.get(l.resolved_sku) === 1
      // `[PQ.148]` Lo que propuso la historia y cuadró se vuelve confirmado al dar por buena la factura.
      && (l.method === 'alias' || l.method === 'barcode' || l.method === 'historia'
        || (l.method === 'descripcion' && l.score >= SIM_APRENDER)))
    .map((l) => ({
      descripcion: l.remision.descripcion as string,
      sku: l.resolved_sku as string,
      nombre_interno: l.resolved_nombre,
      unidad_proveedor: (l.remision.unidad || '').toUpperCase() || null,
      box_factor: l.estado_unidad !== 'equivalencia' && esCaja(l.remision.unidad) ? l.box_factor : null,
      refuerza: l.method === 'alias',
      codigo_proveedor: codigoDe(l),
    }));
}
