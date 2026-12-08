import { acumuladoPropio, mismaIdentidad, type CapturaPropia } from './conteo-anaquel';

/**
 * ⛔⛔ `[EA.1.7]` **«Lo anotado en este anaquel»: TODO lo del anaquel, por nivel, y dicho.**
 *
 * Edgar, 2026-12-07: *«error gravísimo fue el historial de conteo, porque se perdía lo que contaba y la
 * pantalla no daba para más, no distinguía si era el histórico de nivel o del rack»*.
 *
 * Lo que había, leído en el código:
 *  1. el historial salía de una lista de **todo el folio** cortada en **15** renglones, y DESPUÉS se
 *     filtraba al anaquel: con 15 productos más nuevos en otros anaqueles, los de éste desaparecían;
 *  2. del anaquel se pintaban **los últimos 5**, sin decir que había más ni cuántos;
 *  3. un renglón sumaba el producto de **todos los niveles** del anaquel y no decía el nivel: la persona
 *     no podía saber si miraba el nivel donde estaba o el anaquel entero.
 *
 * Lo que hace ahora: filtra al anaquel ANTES de cualquier corte (no hay corte), parte por nivel, y cada
 * grupo dice su nivel y cuántos productos lleva. El pliegue es el mismo del servidor (`acumuladoPropio`):
 * una corrección deja la identidad sólo con ésa, y lo vivo se reparte por el nivel donde se anotó.
 */

/** Un renglón: un producto en UN nivel. Mismos campos que el renglón del feed (Deshacer/Corregir lo reciben). */
export interface RenglonDelHistorial {
  /** La captura más reciente del producto en este nivel: de ahí sale el nombre. */
  base: CapturaPropia;
  /** `null` = no queda nada vivo (todo deshecho): se tacha, no se pinta 0. */
  total: number | null;
  partes: number[];
  /** La que deshace «Deshacer»: la última viva de ESTE nivel. */
  ultima: CapturaPropia | null;
  slot: string;
  ts: Date;
  corregida: boolean;
  unidad: string | null;
  mezcla: boolean;
  /** El producto tiene también algo vivo en otro nivel del anaquel: «Corregir» reemplazaría los dos. */
  enOtrosNiveles: boolean;
}

export interface NivelDelHistorial {
  /** `null` = anotado sin nivel (el anaquel no tiene niveles, o se anotó antes de leer la etiqueta). */
  bin_id: string | null;
  /** «Nivel 2» · «Sin nivel». */
  rotulo: string;
  /** Es el nivel donde está parada la persona. */
  actual: boolean;
  /** Productos con algo vivo en este nivel. */
  productos: number;
  /** El más reciente arriba. Sin tope. */
  renglones: RenglonDelHistorial[];
}

export interface HistorialDelAnaquel {
  niveles: NivelDelHistorial[];
  /** Productos distintos con algo vivo en el anaquel (uno en dos niveles cuenta una vez). */
  productos: number;
  /** Renglones en total (vivos y deshechos): `0` = no se pinta la sección. */
  renglones: number;
}

type RackDelHistorial = {
  aisle_id: string | null;
  pass: number;
  niveles?: readonly { bin_id: string; nivel: number | null; code: string }[] | null;
} | null | undefined;

function renglonDe(grupo: CapturaPropia[], vivasDelNivel: CapturaPropia[], corregida: boolean, enOtrosNiveles: boolean): RenglonDelHistorial {
  const base = [...grupo].sort((a, b) => b.ts - a.ts)[0];
  const unidades = new Set(vivasDelNivel.map((v) => v.unit ?? ''));
  const partes = vivasDelNivel.map((c) => c.cantidad);
  return {
    base,
    total: vivasDelNivel.length ? +partes.reduce((a, b) => a + b, 0).toFixed(3) : null,
    partes,
    ultima: vivasDelNivel.length ? vivasDelNivel[vivasDelNivel.length - 1] : null,
    slot: base.capture_pass === null ? 'sin_fase' : `count_${base.capture_pass}`,
    ts: new Date(base.ts),
    corregida,
    unidad: vivasDelNivel.length && unidades.size === 1 ? vivasDelNivel[0].unit : null,
    mezcla: unidades.size > 1,
    enOtrosNiveles,
  };
}

/**
 * Lo anotado por esta persona en el anaquel y la vuelta actuales, partido por nivel. Sin anaquel
 * (`rack` nulo), todo lo anotado en el folio, en un solo grupo.
 */
export function historialDelAnaquel(
  capturas: readonly CapturaPropia[],
  rack: RackDelHistorial,
  nivelActual: string | null,
): HistorialDelAnaquel {
  const delAnaquel = rack
    ? capturas.filter((c) => (c.aisle_id ?? null) === (rack.aisle_id ?? null) && c.capture_pass === rack.pass)
    : [...capturas];

  // Una identidad (producto × anaquel × vuelta) a la vez, con el pliegue del servidor.
  const identidades: CapturaPropia[][] = [];
  for (const c of delAnaquel) {
    const g = identidades.find((x) => mismaIdentidad(x[0], c));
    if (g) g.push(c); else identidades.push([c]);
  }

  const porNivel = new Map<string | null, RenglonDelHistorial[]>();
  const meter = (bin: string | null, r: RenglonDelHistorial) => {
    const l = porNivel.get(bin) ?? [];
    l.push(r);
    porNivel.set(bin, l);
  };
  let productos = 0;
  for (const grupo of identidades) {
    const ac = acumuladoPropio(grupo, grupo[0]);
    const corregida = grupo.some((x) => x.tipo === 'replace' && !x.deshecha);
    if (!ac) {
      // Todo deshecho: un renglón tachado, en el nivel de su última captura.
      const ultimaDeTodas = [...grupo].sort((a, b) => b.ts - a.ts)[0];
      meter(ultimaDeTodas.bin_id ?? null, renglonDe(grupo, [], corregida, false));
      continue;
    }
    productos += 1;
    const bins = [...new Set(ac.vivas.map((v) => v.bin_id ?? null))];
    for (const bin of bins) {
      const vivasDelNivel = ac.vivas.filter((v) => (v.bin_id ?? null) === bin);
      const delNivel = grupo.filter((x) => (x.bin_id ?? null) === bin);
      meter(bin, renglonDe(delNivel, vivasDelNivel, corregida, bins.length > 1));
    }
  }

  const orden = (rack?.niveles ?? []).map((n) => n.bin_id);
  const rotulo = (bin: string | null): string => {
    if (bin === null) return 'Sin nivel';
    const i = orden.indexOf(bin);
    const n = i >= 0 ? rack?.niveles?.[i] : null;
    return 'Nivel ' + (n ? n.nivel ?? i + 1 : '?');
  };
  const peso = (bin: string | null): number => {
    if (bin !== null && bin === nivelActual) return -1;
    const i = bin === null ? -1 : orden.indexOf(bin);
    return i >= 0 ? i : orden.length + (bin === null ? 1 : 0);
  };

  const niveles: NivelDelHistorial[] = [...porNivel.entries()]
    .sort(([a], [b]) => peso(a) - peso(b))
    .map(([bin, renglones]) => ({
      bin_id: bin,
      rotulo: rotulo(bin),
      actual: bin !== null && bin === nivelActual,
      productos: renglones.filter((r) => r.total !== null).length,
      renglones: renglones.sort((a, b) => b.ts.getTime() - a.ts.getTime()),
    }));
  return { niveles, productos, renglones: niveles.reduce((s, g) => s + g.renglones.length, 0) };
}

/** «Lo anotado en TC06 · 7 productos» (sin anaquel: «en este folio»). */
export function tituloDelHistorial(codigoAnaquel: string | null | undefined, productos: number): string {
  const donde = codigoAnaquel ? 'en ' + codigoAnaquel : 'en este folio';
  return `Lo anotado ${donde} · ${productos} ${productos === 1 ? 'producto' : 'productos'}`;
}

/** El rótulo del grupo: «Nivel 2 · aquí estás · 3 productos». */
export function rotuloDelGrupo(g: Pick<NivelDelHistorial, 'rotulo' | 'actual' | 'productos'>): string {
  return [g.rotulo, g.actual ? 'aquí estás' : null, `${g.productos} ${g.productos === 1 ? 'producto' : 'productos'}`]
    .filter(Boolean).join(' · ');
}
