/**
 * `[CPK.1.8.2]` **La ficha única: se teclea un markup y la Suite sugiere el precio normal y los niveles por volumen, y
 * arma un solo plan.** Fase CPK (`docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.18). Capa C1:
 * funciones puras, no tocan ninguna base. Edgar validó D22–D27 el 2026-12-30. **En R1 no se escribe en Kepler.**
 *
 * ── Qué se sugiere (por unidad) ──────────────────────────────────────────────────────────────
 *  1. El precio exacto: total de la lista × (1 + markup) × impuestos, como Kepler, al centavo.
 *  2. Cada nivel conserva su distancia, en puntos, contra el markup normal TECLEADO (D23), no contra el que sale de redondear.
 *  3. Cada precio sube al siguiente .00 o .50. Si sube más que el tope, se queda el exacto (D24).
 *  4. Si por redondear un nivel no queda más barato que el anterior, se queda el exacto (D26).
 *  5. El markup que se captura es el de 4 decimales que da ese precio. Si ninguno lo da, se queda el exacto.
 *  Lo tecleado a mano no se redondea ni se recalcula. Sin regla de redondeo se calculan los niveles y nada se redondea.
 *
 * ── Que comprar suelto no salga más barato que por la unidad mayor (`[CPK.1.9.2]`, §4.19; D37–D40, 2026-12-31) ──
 *  Con el mínimo encendido, el mejor precio de la unidad menor queda al menos ese porcentaje arriba del precio normal de la
 *  mayor llevado a la menor. Lo sugerido se corrige hacia arriba, y si son varios niveles, todos, cada uno más caro que el que
 *  le sigue (`[CPK.1.9.7]`, D41); lo tecleado a mano, o lo que no cabe, frena y dice cómo salir. La mayor no baja. Vacío = apagado: avisa sin frenar, como en D20.
 *
 * ── El plan ──────────────────────────────────────────────────────────────────────────────────
 *  Los dos armadores que ya existen, sin repetir un campo: la escala completa de las unidades que se editan la arma el de
 *  volumen, y la ficha, su bitácora y los niveles de las demás unidades, el de precio. Si el precio normal no cambia, la
 *  ficha no se guarda en Kepler y su parte no entra. Lo que Kepler mueve de paso en otra unidad sale aparte (`dePaso`).
 */
import { nombreDeUnidad, warehouseName } from '@megadulces/contracts';
import { mismo, n } from './precio-kepler.interno';
import { costoDe, lugaresDe, nivelesDe } from './precio-escala.interno';
import { armarPlanDeVolumen, esEnAdelante, normalizarVolumen, rangoEnPalabras } from './precio-por-volumen.armador';
import {
  armarPlanDePrecioEnServidor, despejarMarkup, type EstadoDePrecioEnServidor, frenosDeLaFicha, frenoSinCosto, peldanos, type PlanDePrecioEnServidor,
  precioKepler, primerRenglonDeLista, redondearDecimal, type TramoKepler,
} from './precio-producto.armador';

/** Sube cada vez que esta regla dé otro precio con los mismos datos: una vista previa vieja no se propone.
 *  `[CPK.1.9.7]` no la sube: sólo cambia con el mínimo encendido, y todavía no se enciende en ningún lado. */
export const VERSION_DE_LA_FICHA_UNICA = 1;

// ── La regla de redondeo (`commercial.pricing_settings`) ─────────────────────────────────────

/** Sube al siguiente .00 o .50. `topePct` en porcentaje («2.000» = 2 %). `null` = no se redondea. */
export type ReglaDeRedondeo = { modo: '50_arriba'; topePct: string } | null;

/** La regla como está guardada. ⛔ Otro modo no se ignora: sugeriría precios sin la regla que alguien puso. */
export function leerReglaDeRedondeo(modo: string | null | undefined, topePct: string | null | undefined): ReglaDeRedondeo {
  if (modo == null || modo === '') return null;
  if (modo !== '50_arriba') throw new Error(`la regla de redondeo «${modo}» no se usa en la ficha de precios: sólo «50_arriba»`);
  if (!(n(topePct) > 0)) throw new Error('la regla de redondeo no trae su tope');
  return { modo, topePct: String(topePct) };
}

const centavos = (v: string): number => Math.round(n(v) * 100);
const enPesos = (c: number): string => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;
export const terminaEnMedioPeso = (precio: string): boolean => centavos(precio) % 50 === 0;

/** El precio que se sugiere, en centavos enteros: `tope` = redondear lo subiría más de lo permitido y se queda el exacto. */
export function redondearPrecio(exacto: string, regla: ReglaDeRedondeo): { precio: string; tope: boolean } {
  const c = centavos(exacto), arriba = Math.ceil(c / 50) * 50;
  if (!regla || arriba === c) return { precio: enPesos(c), tope: false };
  // (arriba − c) / c > tope / 100, sin dividir. El tope justo sí redondea.
  const pasa = (arriba - c) * 100_000 > Math.round(n(regla.topePct) * 1000) * c;
  return { precio: enPesos(pasa ? c : arriba), tope: pasa };
}

/** El mínimo entre unidades como está guardado (`min_unit_gap_pct`): «0.500» = 0.5 %. Vacío = apagado. */
export function leerMinimoEntreUnidades(pct: string | null | undefined): string | null {
  if (pct == null || String(pct).trim() === '') return null;
  if (!(n(pct) > 0 && n(pct) <= 100)) throw new Error(`el mínimo entre unidades «${pct}» no sirve: va de más de 0 a 100`);
  return String(pct);
}

// ── Lo que se teclea ─────────────────────────────────────────────────────────────────────────

export interface NivelDeFicha {
  desde: string;
  /** `null` = «en adelante»; sólo en el último. */
  hasta: string | null;
  /** A mano: uno de los dos. Los dos vacíos = que lo sugiera la Suite. */
  markup: string | null;
  precio: string | null;
  /** El «desde» que tiene hoy ese nivel, si se le cambió la cantidad: de ahí sale su distancia. */
  desdeHoy: string | null;
}
export interface UnidadDeFicha {
  unidad: string;
  /** El markup normal tecleado: la Suite redondea su precio. */
  markup: string | null;
  /** El precio normal a mano: no se redondea. */
  precio: string | null;
  /** Sugerir desde el markup de hoy, sin teclear otro («Redondear precios»). */
  redondear: boolean;
  /** `null` = los niveles de hoy. */
  niveles: NivelDeFicha[] | null;
}

const DECIMAL = /^-?\d{1,9}(\.\d{1,6})?$/;
const texto = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());
const enPalabras = (unidad: string): string => nombreDeUnidad(unidad) || unidad;

/** La captura en su forma única, y lo que le impide serlo. La misma en otro orden da lo mismo (ley 6). No mira Kepler. */
export function normalizarFichaUnica(entrada: unknown): { unidades: UnidadDeFicha[]; errores: string[] } {
  const errores: string[] = [], unidades: UnidadDeFicha[] = [];
  const lista = (Array.isArray(entrada) ? entrada : []) as Array<Partial<UnidadDeFicha> | null>;
  if (!lista.length) errores.push('falta la unidad que cambia');
  for (const x of lista) {
    const unidad = texto(x?.unidad)?.toUpperCase() ?? null;
    if (!unidad) { errores.push('una unidad no dice cuál es'); continue; }
    const u = enPalabras(unidad);
    if (unidades.some((y) => y.unidad === unidad)) { errores.push(`${u} viene dos veces`); continue; }
    const markup = texto(x?.markup), precio = texto(x?.precio), redondear = x?.redondear === true;
    if ([markup != null, precio != null, redondear].filter(Boolean).length > 1) errores.push(`${u}: el precio normal lleva markup, precio o «redondear», uno solo`);
    if (markup != null && !(DECIMAL.test(markup) && n(markup) > -100 && n(markup) < 10000)) errores.push(`${u}: el markup debe ser un número mayor que −100`);
    if (precio != null && !(DECIMAL.test(precio) && n(redondearDecimal(precio, 2)) > 0)) errores.push(`${u}: el precio debe ser mayor que cero`);
    if (markup == null && precio == null && !redondear && !Array.isArray(x?.niveles)) continue; // nada tecleado: no cambia nada
    let niveles: NivelDeFicha[] | null = null;
    const crudos = Array.isArray(x?.niveles) ? (x.niveles as Array<Partial<NivelDeFicha> | null>) : null;
    if (crudos?.length) {
      // Los rangos los revisa el de volumen. Al que espera sugerencia se le presta un markup y se le quita después.
      const sugerido = (c: Partial<NivelDeFicha> | null) => texto(c?.markup) == null && texto(c?.precio) == null;
      const r = normalizarVolumen([{ unidad, niveles: crudos.map((c) => (sugerido(c) ? { ...c, markup: '0', precio: null } : c)) }]);
      errores.push(...r.errores);
      niveles = (r.propuesta.unidades[0]?.niveles ?? []).map((v) => {
        const c = crudos.find((y) => n(y?.desde) === n(v.desde)) ?? null;
        const hoy = texto(c?.desdeHoy);
        return { ...v, markup: sugerido(c) ? null : v.markup, desdeHoy: hoy == null || n(hoy) === n(v.desde) ? null : String(n(hoy)) };
      });
    } else if (crudos) niveles = [];
    unidades.push({ unidad, markup: markup == null ? null : redondearSiSePuede(markup, 4), precio: precio == null ? null : redondearSiSePuede(precio, 2), redondear, niveles });
  }
  if (!unidades.length && !errores.length) errores.push('no hay ningún cambio: teclea un markup o un precio');
  unidades.sort((a, b) => (a.unidad < b.unidad ? -1 : 1));
  return { unidades, errores };
}
const redondearSiSePuede = (v: string, escala: number): string => (DECIMAL.test(v) ? redondearDecimal(v, escala) : v);

// ── Lo que queda ─────────────────────────────────────────────────────────────────────────────

/** `igual` = como está hoy. */
export type OrigenDelPrecio = 'sugerido' | 'a_mano' | 'igual';
/** Por qué un precio sugerido no termina en .00 ni .50. */
export type SinRedondear = 'tope' | 'empate' | 'sin_markup';

export interface PrecioResuelto {
  origen: OrigenDelPrecio;
  /** El markup con que se calculó, antes de redondear. */
  markupBase: string;
  exacto: string;
  /** Lo que se captura en Kepler y el precio que da. */
  markup: string;
  precio: string;
  sinRedondear: SinRedondear | null;
  /** En un nivel a mano, el precio que la Suite sugería. `null` = no había sugerencia. */
  sugerido: string | null;
  /** Se subió para que la unidad mayor convenga. Sólo viene cuando pasó. */
  corregido?: { antes: string; minimo: string };
}
export interface NivelResuelto extends PrecioResuelto { desde: string; hasta: string | null; hoy: { markup: string | null; precio: string | null } | null }
export interface UnidadResuelta {
  unidad: string;
  hoy: { markup: string; precio: string };
  normal: PrecioResuelto;
  niveles: NivelResuelto[];
  /** Cambiaron las cantidades o cuántos niveles hay. */
  rangosNuevos: boolean;
  /** La ficha repite la unidad con dos markups: las distancias salen del primero. */
  dosMarkups: boolean;
}

/** Un precio de otra unidad que Kepler mueve al guardar la ficha, aunque no se haya tocado. */
export interface CambioDePaso { unidad: string; rango: string | null; antes: string | null; despues: string }
export type PasoDeCaptura = { que: 'ficha' } | { que: 'niveles'; unidad: string };

/** Un precio que no puede quedar debajo del mínimo contra la unidad mayor, y con qué se arregla. */
export interface FrenoEntreUnidades {
  unidad: string;
  /** El nivel que frena. `null` = el precio normal. */
  desde: string | null;
  precio: string;
  minimo: string;
  /** El precio que lo arregla, listo para ponerse. `null` = no cabe: hay que mover otra cosa. */
  sugerido: string | null;
  mayor: string;
  /** Lo que sale la unidad menor comprando por la mayor. */
  porMayor: string;
  /** La sucursal que pone el mínimo. `null` = todas igual. */
  servidor: string | null;
}

export interface PlanDeFichaUnica {
  unidades: UnidadResuelta[];
  planes: PlanDePrecioEnServidor[];
  dePaso: CambioDePaso[];
  /** En qué orden se captura, para que a la mitad un nivel no quede más caro que el normal. */
  captura: PasoDeCaptura[];
  /** Sólo viene con el mínimo encendido y algo que frena. */
  entreUnidades?: FrenoEntreUnidades[];
}

/** La escala de una unidad para compararla entre bases. */
const huellaDeEscala = (e: EstadoDePrecioEnServidor, unidad: string): string =>
  nivelesDe(e, unidad).map((t) => `${n(t.desde)}:${n(t.markup)}`).join('|');

/** La base cuya escala tienen más sucursales (empate: la primera). De ella salen las distancias. */
function baseDeReferencia(estados: EstadoDePrecioEnServidor[], unidad: string): EstadoDePrecioEnServidor {
  const veces = new Map<string, number>();
  for (const e of estados) veces.set(huellaDeEscala(e, unidad), (veces.get(huellaDeEscala(e, unidad)) ?? 0) + 1);
  const mas = Math.max(...veces.values());
  return estados.find((e) => veces.get(huellaDeEscala(e, unidad)) === mas) as EstadoDePrecioEnServidor;
}

/** Suma de markups en diezmilésimas de punto, exacta. */
const sumar = (a: string, b: string, c: string): string => {
  const e = (v: string) => Math.round(n(v) * 10_000);
  return redondearDecimal(((e(a) + e(b) - e(c)) / 10_000).toFixed(4), 4);
};

/** ¿La persona movió los niveles? Con el markup normal igual, uno sin tocar no se vuelve a escribir. */
const mueveNiveles = (x: UnidadResuelta): boolean => x.normal.origen !== 'igual' || x.niveles.some((v) => v.origen === 'a_mano' || v.corregido) || x.rangosNuevos;

interface Cuenta { costo: string; iva: string | null; ieps: string | null; regla: ReglaDeRedondeo }
const precioDe = (k: Cuenta, markup: string): string => precioKepler(k.costo, markup, k.iva, k.ieps).guardado;

/** Un precio sugerido desde su markup. `anterior` = el precio final del nivel de menos cantidad (o el normal). */
function sugerir(k: Cuenta, markupBase: string, anterior: string | null): PrecioResuelto {
  const exacto = precioDe(k, markupBase);
  const tal = (sinRedondear: SinRedondear | null): PrecioResuelto => ({ origen: 'sugerido', markupBase, exacto, markup: markupBase, precio: exacto, sinRedondear, sugerido: null });
  const { precio, tope } = redondearPrecio(exacto, k.regla);
  if (tope) return tal('tope');
  if (centavos(precio) === centavos(exacto)) return tal(null);
  if (anterior != null && centavos(precio) >= centavos(anterior)) return tal('empate');
  const markup = despejarMarkup(precio, k.costo, k.iva, k.ieps);
  return markup == null ? tal('sin_markup') : { ...tal(null), markup, precio };
}
const aMano = (k: Cuenta, markup: string): PrecioResuelto => {
  const precio = precioDe(k, markup);
  return { origen: 'a_mano', markupBase: markup, exacto: precio, markup, precio, sinRedondear: null, sugerido: null };
};

/** El mínimo de una unidad contra su mayor, en centavos. */
interface Piso { centavos: number; mayor: string; porMayor: string; servidor: string | null }

interface PrecioPuesto { markup: string; precio: string; sinRedondear: SinRedondear | null }

/**
 * El primer precio que se puede capturar desde `suelo` y debajo de `tope`, en centavos: redondeado, o `exacto`. Si ningún markup de
 * 4 decimales lo da, el primero hacia arriba que sí. `null` = no cabe.
 */
function ponerDesde(k: Cuenta, suelo: number, tope: number, exacto: boolean): PrecioPuesto | null {
  const r = redondearPrecio(enPesos(suelo), k.regla), redondo = centavos(r.precio);
  if (!exacto) {
    if (redondo >= tope) return null;
    const m = despejarMarkup(r.precio, k.costo, k.iva, k.ieps);
    if (m != null) return { markup: m, precio: r.precio, sinRedondear: r.tope ? 'tope' : null };
  }
  const porque: SinRedondear | null = !k.regla ? null : r.tope ? 'tope' : exacto ? 'empate' : 'sin_markup';
  // Un markup de 4 decimales mueve el precio un millonésimo del costo: dentro de estos pasos siempre hay uno, si cabe.
  const pasos = Math.ceil(n(k.costo) / 5_000) + 2;
  for (let c = suelo; c <= suelo + pasos && c < tope; c++) {
    const markup = despejarMarkup(enPesos(c), k.costo, k.iva, k.ieps);
    if (markup != null) return { markup, precio: enPesos(c), sinRedondear: redondo === c && !r.tope ? null : porque };
  }
  return null;
}

/**
 * `[CPK.1.9.7]` (D41) Los precios de `cuantos` niveles seguidos que quedaron debajo del mínimo, del de menos cantidad al de más. El de
 * más cantidad va en el mínimo y cada uno arriba del que le sigue, todos debajo de `anterior`. Se redondean todos; si no caben, queda
 * exacto el de más cantidad (D26), luego también el que sigue, y así. `null` = ni exactos caben.
 */
function alMinimo(k: Cuenta, suelo: number, anterior: string, cuantos = 1): PrecioPuesto[] | null {
  for (let exactos = 0; exactos <= cuantos; exactos++) {
    const puestos: PrecioPuesto[] = [];
    for (let i = 0, desde = suelo; i < cuantos; i++) {
      const q = ponerDesde(k, desde, centavos(anterior), i < exactos);
      if (!q) break;
      puestos.unshift(q);
      desde = centavos(q.precio) + 1;
    }
    if (puestos.length === cuantos) return puestos;
  }
  return null;
}

/** Aplica el mínimo a una unidad ya resuelta. Lo que no puede arreglar solo sale en `motivos` y en `frenos`. */
function conMinimo(k: Cuenta, x: UnidadResuelta, piso: Piso): { motivos: string[]; frenos: FrenoEntreUnidades[] } {
  const u = enPalabras(x.unidad), mayor = enPalabras(piso.mayor), motivos: string[] = [], frenos: FrenoEntreUnidades[] = [];
  const minimo = enPesos(piso.centavos), bajo = (p: PrecioResuelto) => centavos(p.precio) < piso.centavos;
  const porque = `por ${mayor} sale a $${piso.porMayor} por ${u}${piso.servidor ? ` en ${warehouseName(piso.servidor)}` : ''}`;
  const frena = (desde: string | null, p: PrecioResuelto, sugerido: string | null, motivo: string) => {
    motivos.push(motivo);
    frenos.push({ unidad: x.unidad, desde, precio: p.precio, minimo, sugerido, mayor: piso.mayor, porMayor: piso.porMayor, servidor: piso.servidor });
  };
  const corregir = (p: PrecioResuelto, q: PrecioPuesto) =>
    Object.assign(p, { origen: 'sugerido', markup: q.markup, precio: q.precio, sinRedondear: q.sinRedondear, corregido: { antes: p.precio, minimo } } satisfies Partial<PrecioResuelto>);

  if (bajo(x.normal)) {
    const q = ponerDesde(k, piso.centavos, Infinity, false);
    // Con niveles, subir el normal al mínimo no les deja lugar: lo decide la persona.
    if (x.normal.origen !== 'a_mano' && !x.niveles.length && q) { corregir(x.normal, q); return { motivos, frenos }; }
    frena(null, x.normal, x.niveles.length ? null : q?.precio ?? null,
      `${u}: el precio normal de $${x.normal.precio} debe ser de al menos $${minimo}, porque ${porque}: súbelo${x.niveles.length ? ', con lugar para su precio por volumen,' : ''} o baja el precio de ${mayor}`);
    return { motivos, frenos };
  }
  let previo = { precio: x.normal.precio, rango: 'del precio normal' };
  for (let i = 0; i < x.niveles.length;) {
    const v = x.niveles[i];
    let juntos = 0;
    while (i + juntos < x.niveles.length && bajo(x.niveles[i + juntos])) juntos++;
    if (!juntos) {
      if (v.sugerido != null && centavos(v.sugerido) < piso.centavos) v.sugerido = alMinimo(k, piso.centavos, previo.precio)?.[0].precio ?? null;
      previo = { precio: v.precio, rango: `del nivel de ${rangoEnPalabras(v.desde, v.hasta)}` };
      i++;
      continue;
    }
    // Arriba también del que sigue, si lo tecleó la persona; si ahí no caben, basta con el mínimo.
    const sigue = x.niveles[i + juntos], deSigue = sigue?.origen === 'a_mano' ? centavos(sigue.precio) + 1 : 0;
    const puestos = (deSigue > piso.centavos ? alMinimo(k, deSigue, previo.precio, juntos) : null) ?? alMinimo(k, piso.centavos, previo.precio, juntos);
    x.niveles.slice(i, i + juntos).forEach((w, j) => {
      const q = puestos?.[j], debe = `${u}, ${rangoEnPalabras(w.desde, w.hasta)}: el precio de $${w.precio} debe ser de al menos $${minimo}, porque ${porque}`;
      if (w.sugerido != null && centavos(w.sugerido) < piso.centavos) w.sugerido = q?.precio ?? null;
      if (!q) frena(w.desde, w, null, `${debe}. ${juntos > 1 ? `No caben los ${juntos} niveles que están abajo` : 'No cabe'} debajo ${previo.rango}, de $${previo.precio}: ${x.niveles.length > 1 ? 'quita ese nivel, ' : ''}sube el precio normal o baja el precio de ${mayor}`);
      else if (w.origen === 'a_mano') frena(w.desde, w, q.precio, debe);
      else corregir(w, q);
    });
    i += juntos;
    const ultimo = x.niveles[i - 1];
    previo = { precio: ultimo.precio, rango: `del nivel de ${rangoEnPalabras(ultimo.desde, ultimo.hasta)}` };
  }
  return { motivos, frenos };
}

/** Una unidad resuelta contra la base de referencia, o por qué no se puede. */
function resolver(estados: EstadoDePrecioEnServidor[], x: UnidadDeFicha, regla: ReglaDeRedondeo, piso: Piso | null): { unidad: UnidadResuelta | null; motivos: string[]; frenos?: FrenoEntreUnidades[] } {
  const u = enPalabras(x.unidad), motivos: string[] = [];
  const e = baseDeReferencia(estados, x.unidad), f = e.ficha;
  const lugares = lugaresDe(e, x.unidad);
  if (!lugares.length) return { unidad: null, motivos: [`la ficha no tiene ${u}`] };
  const costo = costoDe(e, x.unidad);
  if (!costo) return { unidad: null, motivos: [`la ficha repite ${u} con costos distintos: no se sabe con cuál calcula Kepler`] };
  // Con dos markups de hoy no hay de cuál partir para redondear. Tecleado sí: queda el mismo en los dos lugares.
  const dosMarkups = new Set(lugares.map((p) => n(f.markups[p]))).size > 1;
  if (dosMarkups && x.redondear) return { unidad: null, motivos: [`la ficha repite ${u} con markups distintos: teclea el que debe quedar`] };
  const k: Cuenta = { costo, iva: f.iva, ieps: f.ieps, regla };
  const hoy = { markup: redondearDecimal(f.markups[lugares[0]] ?? '0', 4), precio: f.precios[lugares[0]] ?? '0' };

  let normal: PrecioResuelto;
  if (x.precio != null) {
    const m = mismo(precioDe(k, hoy.markup), x.precio) ? hoy.markup : despejarMarkup(x.precio, costo, f.iva, f.ieps);
    if (m == null) return { unidad: null, motivos: [`ningún markup da exactamente $${x.precio} por ${u}: prueba con otro precio`] };
    normal = aMano(k, m);
  } else if (x.markup != null || x.redondear) normal = sugerir(k, x.markup ?? hoy.markup, null);
  else normal = { origen: 'igual', markupBase: hoy.markup, exacto: hoy.precio, markup: hoy.markup, precio: hoy.precio, sinRedondear: null, sugerido: null };

  const deHoy = nivelesDe(e, x.unidad);
  if (x.niveles?.length === 0 && deHoy.length) motivos.push(`${u}: quitar todos los precios por volumen de una unidad no se hace desde aquí`);
  const pedidos: NivelDeFicha[] = x.niveles ?? deHoy.map((t, i) => ({
    desde: String(n(t.desde)), hasta: i === deHoy.length - 1 && esEnAdelante(t.hasta) ? null : String(n(t.hasta)), markup: null, precio: null, desdeHoy: null }));
  const niveles: NivelResuelto[] = [];
  let anterior = normal.precio;
  for (const v of pedidos) {
    const r = rangoEnPalabras(v.desde, v.hasta);
    const t = deHoy.find((y) => n(y.desde) === n(v.desdeHoy ?? v.desde)) ?? null;
    const antes = t ? { markup: t.markup, precio: t.precio } : null;
    let q: PrecioResuelto;
    if (v.markup != null) q = aMano(k, v.markup);
    else if (v.precio != null) {
      const suyo = t?.markup != null ? redondearDecimal(t.markup, 4) : null;
      const m = suyo != null && mismo(precioDe(k, suyo), v.precio) ? suyo : despejarMarkup(v.precio, costo, f.iva, f.ieps);
      if (m == null) { motivos.push(`ningún markup da exactamente $${v.precio} por ${u}, ${r}: prueba con otro precio`); continue; }
      q = aMano(k, m);
    } else if (t?.markup == null) { motivos.push(`${u}, ${r}: es un nivel nuevo, teclea su markup o su precio`); continue; }
    else if (normal.origen === 'igual') { const m = redondearDecimal(t.markup, 4); q = { ...aMano(k, m), origen: 'igual' }; }
    else {
      const m = sumar(t.markup, normal.markupBase, hoy.markup);
      if (!(n(m) > -100)) { motivos.push(`${u}, ${r}: con ese markup el nivel queda en −100 % o menos`); continue; }
      q = sugerir(k, m, anterior);
    }
    if (q.origen === 'a_mano' && normal.origen !== 'igual' && t?.markup != null) {
      const m = sumar(t.markup, normal.markupBase, hoy.markup);
      if (n(m) > -100) q = { ...q, sugerido: sugerir(k, m, anterior).precio };
    }
    niveles.push({ ...q, desde: v.desde, hasta: v.hasta, hoy: antes });
    anterior = q.precio;
  }
  // La escala de hoy también se revisa: puede traer huecos o rangos encimados de Kepler, y se va a volver a escribir.
  if (!motivos.length && niveles.length) motivos.push(...normalizarVolumen([{ unidad: x.unidad, niveles: niveles.map((v) => ({ desde: v.desde, hasta: v.hasta, markup: v.markup, precio: null })) }]).errores);
  const rangos = (l: Array<{ desde?: string | null; hasta?: string | null }>) => l.map((v) => rangoEnPalabras(v.desde, v.hasta)).join('|');
  const unidad: UnidadResuelta = { unidad: x.unidad, hoy, normal, niveles, rangosNuevos: rangos(niveles) !== rangos(deHoy), dosMarkups };
  if (motivos.length || !piso) return { unidad, motivos };
  const m = conMinimo(k, unidad, piso);
  return { unidad, motivos: m.motivos, frenos: m.frenos };
}

// ── Los avisos (D20: avisan, no frenan) ──────────────────────────────────────────────────────

function avisosDeUnidad(x: UnidadResuelta): string[] {
  const u = enPalabras(x.unidad), avisos: string[] = [];
  const sube = centavos(x.normal.precio) - centavos(x.hoy.precio), markup = n(x.normal.markupBase) - n(x.hoy.markup);
  if (x.normal.origen !== 'igual') {
    if (x.dosMarkups) avisos.push(`${u}: la ficha la repite con markups distintos, y queda uno solo; los niveles guardan su distancia contra el primero`);
    if (n(x.normal.markup) < 0) avisos.push(`${u}: el precio normal queda bajo el costo`);
    if (markup < 0 && sube > 0) avisos.push(`${u}: el markup baja y aun así el precio sube, de $${enPesos(centavos(x.hoy.precio))} a $${x.normal.precio}`);
    if (markup > 0 && sube < 0) avisos.push(`${u}: el markup sube y aun así el precio baja, de $${enPesos(centavos(x.hoy.precio))} a $${x.normal.precio}`);
  }
  let previo = { precio: x.normal.precio, rango: 'el precio normal' };
  for (const v of x.niveles) {
    const r = rangoEnPalabras(v.desde, v.hasta);
    // Los mismos avisos del armador de volumen, con sus palabras: aquél calla si los niveles no se mueven, y el normal sí pudo bajar.
    if (centavos(v.precio) === centavos(previo.precio)) avisos.push(`${u}, ${r}: cuesta lo mismo que ${previo.rango}`);
    else if (previo.rango !== 'el precio normal' && centavos(v.precio) > centavos(previo.precio)) avisos.push(`${u}, ${r}: cuesta más que ${previo.rango}, con más cantidad`);
    if (centavos(v.precio) > centavos(x.normal.precio)) avisos.push(`${u}, ${r}: el precio queda más caro que el precio normal`);
    if (n(v.markup) < 0) avisos.push(`${u}, ${r}: el precio queda bajo el costo`);
    previo = { precio: v.precio, rango: r };
  }
  return avisos;
}

/** Las unidades de una base, de la menor a la mayor. La que se repite cuenta una vez, en su primer lugar. */
function escalera(e: EstadoDePrecioEnServidor): { lugares: number[]; factor: (p: number) => number } {
  const { activos } = peldanos(e.ficha);
  return {
    lugares: [0, 1, 2].filter((p) => activos[p] && e.ficha.unidades.indexOf(e.ficha.unidades[p]) === p),
    factor: (p) => (p === 0 ? 1 : n(e.ficha.factores[p])),
  };
}

/**
 * Una unidad mayor que, por pieza, no sale más barata que la menor con su mejor nivel. Mira cómo queda y cómo está hoy:
 * si ya era así, lo dice. Sólo avisa de los pares en que algo se mueve.
 */
function avisosEntreUnidades(e: EstadoDePrecioEnServidor, final: EstadoDePrecioEnServidor, tocadas: Set<string>): string[] {
  const { lugares, factor } = escalera(e), avisos: string[] = [];
  const mejor = (s: EstadoDePrecioEnServidor, p: number) => {
    const opciones = [{ precio: n(s.ficha.precios[p]), desde: 1 }, ...nivelesDe(s, s.ficha.unidades[p] as string).map((t) => ({ precio: n(t.precio), desde: n(t.desde) }))];
    return opciones.filter((o) => o.precio > 0).reduce((a, b) => (b.precio < a.precio ? b : a), { precio: Infinity, desde: 1 });
  };
  for (let i = 1; i < lugares.length; i++) {
    const p = lugares[i - 1], q = lugares[i], chica = e.ficha.unidades[p] as string, grande = e.ficha.unidades[q] as string;
    if (!tocadas.has(chica) && !tocadas.has(grande)) continue;
    const noConviene = (s: EstadoDePrecioEnServidor) => n(s.ficha.precios[q]) / factor(q) >= mejor(s, p).precio / factor(p) - 1e-9;
    if (!noConviene(final)) continue;
    const m = mejor(final, p), porChica = (n(final.ficha.precios[q]) / factor(q)) * factor(p);
    const suelta = `${enPalabras(chica)}${m.desde > 1 ? ` desde ${m.desde}` : ''}`;
    avisos.push(`${enPalabras(grande)}: sale a $${porChica.toFixed(2)} por ${enPalabras(chica)}, y ${suelta} cuesta $${m.precio.toFixed(2)}: ${noConviene(e) ? `hoy tampoco conviene comprar por ${enPalabras(grande)}` : `comprar por ${enPalabras(grande)} deja de convenir`}`);
  }
  return avisos;
}

/** Cómo quedaría una base con el plan puesto. */
function conElPlan(e: EstadoDePrecioEnServidor, p: PlanDePrecioEnServidor): EstadoDePrecioEnServidor {
  const de = (campo: string, hoy: string | null) => p.casillas.find((c) => c.tabla === 'kdii' && c.campo === campo)?.nuevo ?? hoy;
  const precios = (['c90', 'c91', 'c92'] as const).map((c, i) => de(c, e.ficha.precios[i])) as [string | null, string | null, string | null];
  const renglones = new Map<string, TramoKepler>(e.tramos.map((t) => [`${t.unidad}|${n(t.nivel)}`, { ...t }]));
  for (const c of p.casillas.filter((y) => y.tabla === 'kdpv_prod_util')) {
    const [unidad, nivel] = c.renglon.split('|'), llave = `${unidad}|${n(nivel)}`;
    const t = renglones.get(llave) ?? { unidad, nivel, desde: null, hasta: null, markup: null, precio: null };
    if (c.campo === 'c4') t.desde = c.nuevo; else if (c.campo === 'c5') t.hasta = c.nuevo; else if (c.campo === 'c6') t.markup = c.nuevo; else if (c.campo === 'c7') t.precio = c.nuevo;
    renglones.set(llave, t);
  }
  return { ...e, ficha: { ...e.ficha, precios }, tramos: [...renglones.values()].filter((t) => t.desde !== '') };
}

// ── El plan de la red ────────────────────────────────────────────────────────────────────────

/**
 * El mínimo de cada unidad contra la que le sigue, con los precios como quedarían: el más alto de las sucursales. En enteros,
 * y el porcentaje antes de redondear: $101 entre 3 más 0.5 % es $33.84, no $33.83 más medio punto.
 */
function pisosDe(finales: EstadoDePrecioEnServidor[], minimoPct: string): Map<string, Piso> {
  const pisos = new Map<string, Piso>(), distintos = new Set<string>();
  const mil = (v: number) => BigInt(Math.round(v * 1000)), pct = BigInt(Math.round(n(minimoPct) * 1000));
  for (const e of finales) {
    const { lugares, factor } = escalera(e);
    for (let i = 1; i < lugares.length; i++) {
      const p = lugares[i - 1], q = lugares[i], precio = centavos(e.ficha.precios[q] ?? '0');
      if (!(precio > 0)) continue;
      const arriba = BigInt(precio) * mil(factor(p)) * (100_000n + pct), abajo = mil(factor(q)) * 100_000n;
      const minimo = Number((arriba + abajo - 1n) / abajo), chica = e.ficha.unidades[p] as string, ya = pisos.get(chica);
      if (ya && ya.centavos !== minimo) distintos.add(chica);
      if (!ya || minimo > ya.centavos)
        pisos.set(chica, { centavos: minimo, mayor: e.ficha.unidades[q] as string, porMayor: enPesos(Number((2n * BigInt(precio) * mil(factor(p)) + mil(factor(q))) / (2n * mil(factor(q))))), servidor: e.servidor });
    }
  }
  for (const [u, p] of pisos) if (!distintos.has(u)) p.servidor = null;
  return pisos;
}

/** Los precios de una unidad que, en alguna base, quedarían debajo de su mínimo. Un precio en $0 es un dato que falta: no cuenta. */
function debajoDelPiso(finales: EstadoDePrecioEnServidor[], pisos: Map<string, Piso>): Array<{ servidor: string; unidad: string; desde: string | null; precio: string }> {
  return finales.flatMap((e) => escalera(e).lugares.flatMap((p) => {
    const unidad = e.ficha.unidades[p] as string, piso = pisos.get(unidad);
    if (!piso) return [];
    return [{ desde: null as string | null, precio: e.ficha.precios[p] ?? '0' }, ...nivelesDe(e, unidad).map((t) => ({ desde: String(n(t.desde)) as string | null, precio: t.precio ?? '0' }))]
      .filter((o) => centavos(o.precio) > 0 && centavos(o.precio) < piso.centavos).map((o) => ({ servidor: e.servidor, unidad, desde: o.desde, precio: enPesos(centavos(o.precio)) }));
  }));
}

/**
 * La sugerencia y el plan, juntos: la vista previa y la propuesta llaman a esta misma función. Recibe la captura ya
 * normalizada, sin errores. Si una base no puede, el plan de todas sale vacío, con el motivo en la suya.
 *
 * Con `minimoPct`, además, ninguna unidad menor queda más barata que la mayor. Corregir una puede mover el mínimo de la que
 * sigue, o guardar la ficha y recalcular otra: se repite hasta que nada se mueva, y se revisa cómo quedarían las nueve.
 */
export function armarPlanDeFichaUnica(estados: EstadoDePrecioEnServidor[], captura: UnidadDeFicha[], regla: ReglaDeRedondeo, motivo: string, minimoPct: string | null = null): PlanDeFichaUnica {
  const minimo = leerMinimoEntreUnidades(minimoPct);
  let plan = armarConPisos(estados, captura, regla, motivo, new Map());
  if (minimo == null || plan.planes.some((p) => p.motivos.length)) return plan;
  let unidades = captura, pisos = new Map<string, Piso>();
  for (let vuelta = 0; vuelta < 8; vuelta++) {
    const finales = estados.map((e, i) => conElPlan(e, plan.planes[i])), nuevos = pisosDe(finales, minimo), malos = debajoDelPiso(finales, nuevos);
    const huella = (m: Map<string, Piso>) => [...m].map(([u, p]) => `${u}:${p.centavos}`).sort().join('|');
    // Lo tecleado puede cumplir y lo que la Suite sugería en su lugar no: también se corrige, para no ofrecer un precio que frena.
    const ofreceBajo = plan.unidades.some((u) => u.niveles.some((v) => v.sugerido != null && centavos(v.sugerido) < (nuevos.get(u.unidad)?.centavos ?? 0)));
    if (!malos.length && !(ofreceBajo && huella(nuevos) !== huella(pisos))) return conAvisoDeCeros(plan, finales);
    const faltan = [...new Set(malos.map((x) => x.unidad))].filter((u) => !unidades.some((y) => y.unidad === u));
    if (!faltan.length && huella(nuevos) === huella(pisos)) {
      // Ya se corrigió lo que se podía y una sucursal sigue abajo: trae otros precios por volumen que la mayoría.
      const x = malos[0], piso = nuevos.get(x.unidad) as Piso;
      const texto = `${enPalabras(x.unidad)}${x.desde ? ` desde ${x.desde}` : ''} cuesta $${x.precio} en ${warehouseName(x.servidor)} y debe costar al menos $${enPesos(piso.centavos)}: teclea su precio para dejarlo igual en todas`;
      return { unidades: plan.unidades, dePaso: [], captura: [], planes: plan.planes.map((p) => ({ ...p, casillas: [], avisos: [], motivos: [texto] })),
        entreUnidades: [{ unidad: x.unidad, desde: x.desde, precio: x.precio, minimo: enPesos(piso.centavos), sugerido: null, mayor: piso.mayor, porMayor: piso.porMayor, servidor: x.servidor }] };
    }
    unidades = [...unidades, ...faltan.map((unidad): UnidadDeFicha => ({ unidad, markup: null, precio: null, redondear: false, niveles: null }))].sort((a, b) => (a.unidad < b.unidad ? -1 : 1));
    pisos = nuevos;
    plan = armarConPisos(estados, unidades, regla, motivo, pisos);
    if (plan.planes.some((p) => p.motivos.length)) return plan;
  }
  throw new Error('armarPlanDeFichaUnica: el mínimo entre unidades no se estabiliza');
}

/**
 * Lo que quedaría más barato que por la unidad mayor en unas bases ya con su cambio puesto (`[CPK.1.9.3]`). Para revisar otra vez al
 * aprobar, y para avisar en un cambio de costo. Vacío = todo cumple, o la regla está apagada.
 */
export function cruzadosEntreUnidades(finales: EstadoDePrecioEnServidor[], minimoPct: string | null): Array<{ servidor: string; unidad: string; texto: string }> {
  const minimo = leerMinimoEntreUnidades(minimoPct);
  if (minimo == null) return [];
  const pisos = pisosDe(finales, minimo);
  return debajoDelPiso(finales, pisos).map((x) => {
    const piso = pisos.get(x.unidad) as Piso, u = enPalabras(x.unidad);
    return { servidor: x.servidor, unidad: x.unidad,
      texto: `${u}${x.desde ? ` desde ${x.desde}` : ''} queda en $${x.precio}, y por ${enPalabras(piso.mayor)} sale a $${piso.porMayor} por ${u}: debe costar al menos $${enPesos(piso.centavos)}` };
  });
}

/** Un nivel en $0 no se compara, y eso se dice. El precio normal en $0 ya lo frena `frenosDeLaFicha`. */
function conAvisoDeCeros(plan: PlanDeFichaUnica, finales: EstadoDePrecioEnServidor[]): PlanDeFichaUnica {
  plan.planes.forEach((p, i) => {
    const e = finales[i], ceros = escalera(e).lugares.flatMap((q) => nivelesDe(e, e.ficha.unidades[q] as string)).filter((t) => !(centavos(t.precio ?? '0') > 0));
    p.avisos = [...new Set([...p.avisos, ...ceros.map((t) => `${enPalabras(t.unidad)}, ${rangoEnPalabras(t.desde, t.hasta)}: está en $0.00 en Kepler y no se comparó con la otra unidad`)])];
  });
  return plan;
}

/** Con lo que termina el freno de un nivel que no sale de su costo (`armarPlanDePrecioEnServidor`). */
const SIN_SALIDA = 'este producto todavía no se cambia desde aquí';
/**
 * `[CPK.1.9.5]` Ese nivel puede ser de una unidad que no se tocó (en $0.00 en Kepler, p. ej.): al tocarla se vuelve a escribir y ya no
 * frena. Se dice sólo si de veras lo arregla, y por eso se prueba. `null` = no hay salida desde aquí.
 */
function salidaDelNivel(estados: EstadoDePrecioEnServidor[], captura: UnidadDeFicha[], regla: ReglaDeRedondeo, motivo: string, pisos: Map<string, Piso>, motivos: string[]): string | null {
  if (!motivos.some((t) => t.includes(SIN_SALIDA))) return null;
  const faltan = [...new Set(estados.flatMap((e) => e.tramos.map((t) => t.unidad)))].filter((u) => estados[0].ficha.unidades.includes(u) && !captura.some((x) => x.unidad === u));
  for (const unidad of faltan) {
    const otra = armarConPisos(estados, [...captura, { unidad, markup: null, precio: null, redondear: true, niveles: null }], regla, motivo, pisos);
    if (!otra.planes.some((p) => p.motivos.length)) return `redondea o teclea también el precio de ${enPalabras(unidad)}`;
  }
  return null;
}

function armarConPisos(estados: EstadoDePrecioEnServidor[], captura: UnidadDeFicha[], regla: ReglaDeRedondeo, motivo: string, pisos: Map<string, Piso>): PlanDeFichaUnica {
  if (!estados.length) throw new Error('armarPlanDeFichaUnica: no hay ninguna base');
  const frenado = (motivos: (e: EstadoDePrecioEnServidor) => string[], unidades: UnidadResuelta[] = []): PlanDeFichaUnica => ({
    unidades, dePaso: [], captura: [],
    planes: estados.map((e) => ({ servidor: e.servidor, casillas: [], motivos: [...new Set(motivos(e))], avisos: [] })),
  });
  // Los frenos de siempre van antes de calcular: con una ficha que no sale de su fórmula, cualquier sugerencia miente.
  const deLaFicha = (e: EstadoDePrecioEnServidor): string[] => {
    const primero = primerRenglonDeLista(e.lista);
    const sinCosto = primero ? frenoSinCosto(e.ficha, primero.totales) : 'el producto no tiene proveedor en la lista de proveedores';
    return [...frenosDeLaFicha(e.ficha), ...(sinCosto ? [sinCosto] : [])];
  };
  if (estados.some((e) => deLaFicha(e).length)) return frenado(deLaFicha);

  const resueltas = captura.map((x) => resolver(estados, x, regla, pisos.get(x.unidad) ?? null));
  const unidades = resueltas.flatMap((r) => (r.unidad ? [r.unidad] : []));
  const motivos = resueltas.flatMap((r) => r.motivos), entreUnidades = resueltas.flatMap((r) => r.frenos ?? []);
  if (motivos.length) return { ...frenado(() => motivos, unidades), ...(entreUnidades.length ? { entreUnidades } : {}) };

  // Con el mismo markup, otro costo u otro impuesto en una sucursal daría otro precio: ya no sería uno para la red (D3).
  for (const x of unidades) {
    const precios = estados.map((e) => { const c = costoDe(e, x.unidad); return c ? precioKepler(c, x.normal.markup, e.ficha.iva, e.ficha.ieps).guardado : null; });
    if (new Set(precios).size > 1) motivos.push(`el costo o los impuestos de ${enPalabras(x.unidad)} son distintos entre sucursales: el precio no quedaría igual en todas`);
  }
  if (motivos.length) return frenado(() => motivos, unidades);

  // También cambia si el markup es el mismo y el precio no: la ficha tenía otro costo que la lista. Un centavo no cuenta.
  const cambiaNormal = (x: UnidadResuelta) => x.normal.origen !== 'igual' && estados.some((e) => lugaresDe(e, x.unidad).some((p) =>
    !mismo(e.ficha.markups[p], x.normal.markup) || Math.abs(centavos(e.ficha.precios[p] ?? '0') - centavos(x.normal.precio)) > 1));
  const tocaFicha = unidades.some(cambiaNormal);
  // Si la ficha se guarda por otra unidad, el normal que «queda igual» también se recalcula con el costo de la lista.
  if (tocaFicha) for (const x of unidades) if (x.normal.origen === 'igual') {
    x.normal.precio = precioKepler(costoDe(estados[0], x.unidad) as string, x.normal.markup, estados[0].ficha.iva, estados[0].ficha.ieps).guardado;
  }

  const conNiveles = unidades.filter((x) => x.niveles.length && mueveNiveles(x));
  const deVolumen = conNiveles.length
    // Con la ficha guardada, de los niveles de las otras unidades responde el armador de precio.
    ? armarPlanDeVolumen(tocaFicha ? estados.map((e) => ({ ...e, tramos: e.tramos.filter((t) => conNiveles.some((x) => x.unidad === t.unidad)) })) : estados, { kind: 'volume', unidades: conNiveles.map((x) => ({ unidad: x.unidad, niveles: x.niveles.map((v) => ({ desde: v.desde, hasta: v.hasta, markup: v.markup, precio: null })) })) },
      Object.fromEntries(unidades.map((x) => [x.unidad, x.normal.precio])))
    : null;
  if (deVolumen?.some((p) => p.motivos.length)) return frenado((e) => deVolumen.find((p) => p.servidor === e.servidor)?.motivos ?? [], unidades);
  const vivas = new Set((deVolumen ?? []).flatMap((p) => p.casillas.map((c) => c.renglon.split('|')[0])));

  const deUnidades = unidades.flatMap(avisosDeUnidad);
  const planes = estados.map((e, i): PlanDePrecioEnServidor => {
    const v = vivas.size ? (deVolumen as PlanDePrecioEnServidor[])[i] : null;
    // Los niveles que se vuelven a escribir los arma el de volumen: aquí se le quitan al de precio, para no llevar un
    // campo con dos valores y para que un nivel mal puesto en la unidad que se edita no frene su propia corrección.
    const f = tocaFicha
      ? armarPlanDePrecioEnServidor({ ...e, tramos: e.tramos.filter((t) => !vivas.has(t.unidad)) },
        { kind: 'markup', markups: [0, 1, 2].map((p) => unidades.find((x) => x.unidad === e.ficha.unidades[p] && cambiaNormal(x))?.normal.markup ?? null) as [string | null, string | null, string | null] }, motivo)
      : null;
    return { servidor: e.servidor, casillas: [...(f?.casillas ?? []), ...(v?.casillas ?? [])], motivos: f?.motivos ?? [], avisos: [...deUnidades, ...(f?.casillas.length || !v ? f?.avisos ?? [] : []), ...(v?.avisos ?? [])] };
  });
  if (planes.some((p) => p.motivos.length)) {
    const salida = salidaDelNivel(estados, captura, regla, motivo, pisos, planes.flatMap((p) => p.motivos));
    return { ...frenado(() => [], unidades), planes: planes.map((p) => ({ ...p, casillas: [], avisos: [], motivos: p.motivos.map((t) => (salida ? t.replace(SIN_SALIDA, salida) : t)) })) };
  }
  if (!planes.some((p) => p.casillas.length)) return { unidades, dePaso: [], captura: [], planes: planes.map((p) => ({ ...p, avisos: ['los precios ya están así: no hay nada que cambiar'] })) };

  const editadas = new Set(unidades.map((x) => x.unidad)), dePaso = new Map<string, CambioDePaso>();
  planes.forEach((p, i) => {
    const e = estados[i], final = conElPlan(e, p), tocadas = new Set(editadas);
    e.ficha.unidades.forEach((u, q) => {
      if (!u || editadas.has(u) || mismo(e.ficha.precios[q], final.ficha.precios[q])) return;
      tocadas.add(u); dePaso.set(`${u}|`, dePaso.get(`${u}|`) ?? { unidad: u, rango: null, antes: e.ficha.precios[q], despues: final.ficha.precios[q] as string });
    });
    for (const c of p.casillas) {
      const u = c.renglon.split('|')[0];
      if (c.tabla !== 'kdpv_prod_util' || editadas.has(u)) continue;
      const t = e.tramos.find((y) => `${y.unidad}|${y.nivel}` === c.renglon);
      tocadas.add(u); dePaso.set(c.renglon, dePaso.get(c.renglon) ?? { unidad: u, rango: rangoEnPalabras(t?.desde, t?.hasta), antes: c.anterior, despues: c.nuevo });
    }
    p.avisos = [...new Set([...p.avisos, ...avisosEntreUnidades(e, final, tocadas)])];
  });

  const niveles = unidades.filter((x) => vivas.has(x.unidad));
  const paso = (x: UnidadResuelta): PasoDeCaptura => ({ que: 'niveles', unidad: x.unidad });
  const sube = (x: UnidadResuelta) => centavos(x.normal.precio) > centavos(x.hoy.precio);
  return {
    unidades, planes, dePaso: [...dePaso.values()],
    captura: [...niveles.filter((x) => !sube(x)).map(paso), ...(tocaFicha ? [{ que: 'ficha' as const }] : []), ...niveles.filter(sube).map(paso)],
  };
}
