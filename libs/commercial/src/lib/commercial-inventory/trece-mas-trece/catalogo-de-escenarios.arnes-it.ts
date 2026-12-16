/**
 * ⭐⭐ `[ICR.13+13.O7]` **El catálogo de escenarios del 13+13.**
 *
 * Qué hace el 13+13 cuando el piso no se porta como en los escenarios de O4. Cada entrada tiene su ID estable,
 * su semilla, lo que SIEMBRA y cómo se arma; armar es una función pura, sin base (E1). El catálogo se puede
 * listar sin correr nada, y lo que se lista es lo que corre.
 *
 * Familias (especificación del 13+13, §10 «O7 · diseño»):
 *   N  variantes del camino normal: tamaño × estado del piso × gente × semilla. Nadie hace nada raro.
 *   F  fallas simples: un piso chico y sano con UNA falla sembrada, y su respuesta esperada.
 *   C  fallas combinadas al azar: de dos a cuatro fallas, escogidas por la semilla.
 *   Y  la repetición de Yurécuaro: un piso con sus fallas a las tasas que se midieron, y verdad conocida.
 *
 * `[ICR.R6b]` Aparte, en `escenariosDeEscala()` (no entran a `catalogo()`, que tiene sus cuentas fijadas):
 *   R  los cuatro casos reales de Yurécuaro, con el número de productos que se midió.
 *   L  la escala de La Piedad (8-dic-2026): 92 anaqueles, unos 3,300 renglones, 37 personas.
 *
 * ⛔ El ID no se renumera: un escenario que se retira deja su hueco (E2). O9 cita estos IDs como evidencia.
 * ⛔ No es código de producción: sólo lo importan specs.
 */
import { createHash } from 'node:crypto';
import { generadorConSemilla } from '@megadulces/platform-core';
import { generarAlmacen, type Almacen, type Conducta, type ConductaDeRecuento, type OpcionesAlmacen } from './piso';
import type { Escenario, Fallas } from './simulador-de-piso.arnes-it';

export type Familia = 'N' | 'F' | 'C' | 'Y' | 'R' | 'L';
/** Cuándo corre: con las demás pruebas del inventario, sólo con el catálogo completo, o sólo si se pide (tarda). */
/** `[ICR.R6b]` `escala`: la escala de La Piedad y los casos reales de Yurécuaro, que el CI corre cuando un commit toca el inventario (D47). */
export type Corrida = 'siempre' | 'completo' | 'pesado' | 'escala';
/**
 * Por qué un producto puede NO terminar en su verdad. Las cuatro primeras son límites declarados del método;
 * las otras sólo se admiten si el escenario sembró la falla que las produce. Cualquier otra cosa es un defecto.
 */
export type Causa =
  | 'dentro_de_tolerancia' // D-F2: ±2 % o 1 pieza
  | 'lugar_sin_anotar' // O4-5: está en un lugar que nadie anotó NI VIO, y lo anotado en otro lugar se dio por bueno
  // O7-10 (arreglado en O5; queda como ALARMA y ningún escenario la admite): un barrido SÍ vio el lugar que nadie
  // anotó, y aun así el número final no llega a lo que hay en los lugares anotados o vistos.
  | 'el_barrido_lo_vio_y_se_perdio'
  | 'anotado_mal_y_coincidio_con_kepler' // se tecleó mal y el número malo cuadró con Kepler: nadie lo recontó
  | 'nadie_lo_anoto_y_kepler_no_lo_tiene' // se resuelve solo; sólo lo atrapa el barrido
  | 'sin_renglon' // alguien lo anotó o Kepler lo tiene, y no es renglón del folio: NINGÚN escenario lo admite
  | 'testigo_equivocado' // quien recontó, buscó o hizo el tercer conteo contestó mal
  | 'capturado_donde_no_esta'; // se capturó en un lugar donde el producto no está (anaquel equivocado)

export const LIMITES_DEL_METODO: readonly Causa[] = ['dentro_de_tolerancia', 'lugar_sin_anotar', 'anotado_mal_y_coincidio_con_kepler', 'nadie_lo_anoto_y_kepler_no_lo_tiene'];

export interface Entrada {
  id: string;
  familia: Familia;
  semilla: string;
  titulo: string;
  corrida: Corrida;
  /** Lo que se siembra, con nombres (para el listado y el reporte). Vacío = nadie hace nada raro. */
  siembra: string[];
  /** De dónde sale la falla: el hallazgo medido o la decisión que la nombra. */
  origen?: string;
  /** Causas de desvío que este escenario admite. */
  admite: Causa[];
  /** El piso NO termina, y eso es lo que se mide (alguien se fue y nadie lo cubrió, no hay recontadores). */
  incompleto?: boolean;
  armar(): Escenario;
}

/** La marca del escenario en la base: el arnés la usa para el código del almacén y de Kepler. No debe repetirse. */
export function marcaDe(id: string, semilla: string): string {
  return createHash('md5').update(`${id}|${semilla}`).digest('hex').slice(0, 6).toUpperCase();
}

// ── Utilidades puras sobre un almacén ───────────────────────────────────────────────────────────────────────────

export interface Lugar {
  lugar: string;
  anaquel: string;
  nivel: string;
  sku: string;
  piezas: number;
}
export function lugaresDe(a: Almacen): Lugar[] {
  const out: Lugar[] = [];
  for (const an of a.anaqueles) for (const n of an.niveles) for (const [sku, piezas] of Object.entries(n.productos).sort()) out.push({ lugar: `${an.id}|${n.nivel}|${sku}`, anaquel: an.id, nivel: n.nivel, sku, piezas });
  return out;
}
const nombreDeAnaquel = (i: number) => `A${String(i + 1).padStart(3, '0')}`;
const nombreDeProducto = (i: number) => `P${String(i).padStart(5, '0')}`;

// ── El piso base de las fallas simples: hecho a mano, sin azar, con Kepler igual a la verdad ───────────────────�

/**
 * `anaqueles` × 3 niveles × `porNivel` productos, numerados en orden. El último nivel del último anaquel está
 * VACÍO. Dos productos están en dos lugares: el 3 (también en el nivel 1 del último anaquel) y el 8 (también en
 * su nivel 2). Kepler dice exactamente lo que hay. Cada lugar tiene 12 piezas o más.
 */
export function pisoBase(anaqueles: number, porNivel: number): Almacen {
  const a: Almacen = { anaqueles: [], kepler: {} };
  let i = 0;
  for (let x = 0; x < anaqueles; x++) {
    const niveles: Almacen['anaqueles'][number]['niveles'] = [];
    for (let n = 1; n <= 3; n++) {
      const productos: Record<string, number> = {};
      if (!(x === anaqueles - 1 && n === 3)) for (let k = 0; k < porNivel; k++) productos[nombreDeProducto(++i)] = 12 + ((i * 7) % 37);
      niveles.push({ nivel: String(n), productos });
    }
    a.anaqueles.push({ id: nombreDeAnaquel(x), niveles });
  }
  const ultimo = a.anaqueles[anaqueles - 1];
  ultimo.niveles[0].productos[nombreDeProducto(3)] = 13;
  ultimo.niveles[1].productos[nombreDeProducto(8)] = 18;
  for (const l of lugaresDe(a)) a.kepler[l.sku] = (a.kepler[l.sku] ?? 0) + l.piezas;
  return a;
}
/** B1: un contador con 32 renglones (más de 26: se le sortea la muestra), dos recontadores y un supervisor. */
const B1 = { anaqueles: 2, porNivel: 6, contadores: 1, recontadores: 2 } as const;
/** B2: dos contadores con más de 26 renglones cada uno. Para las fallas que necesitan a dos personas contando. */
const B2 = { anaqueles: 4, porNivel: 6, contadores: 2, recontadores: 2 } as const;

interface Siembra {
  fijo?: Record<string, number | null>;
  fallas?: Fallas;
  recuento?: ConductaDeRecuento;
  /** Cambios a Kepler: `null` = Kepler no conoce el producto. */
  kepler?: Record<string, number | null>;
  recontadores?: number;
}

function falla(
  n: string,
  titulo: string,
  origen: string,
  base: typeof B1 | typeof B2,
  siembra: string[],
  admite: Causa[],
  s: (piezas: (lugar: string) => number, a: Almacen) => Siembra,
  extra: Partial<Pick<Entrada, 'incompleto'>> = {},
): Entrada {
  const id = `F-${n}`;
  const semilla = `cat13|F|${n}`;
  return {
    id, familia: 'F', semilla, titulo, origen, corrida: 'siempre', siembra, admite, ...extra,
    armar() {
      const almacen = pisoBase(base.anaqueles, base.porNivel);
      const de = new Map(lugaresDe(almacen).map((l) => [l.lugar, l.piezas]));
      const piezas = (lugar: string) => {
        const q = de.get(lugar);
        if (q === undefined) throw new Error(`${id}: el piso base no tiene ${lugar}`);
        return q;
      };
      const x = s(piezas, almacen);
      for (const [sku, q] of Object.entries(x.kepler ?? {})) {
        if (q === null) delete almacen.kepler[sku];
        else almacen.kepler[sku] = q;
      }
      return {
        id, semilla, almacen, contadores: base.contadores, recontadores: x.recontadores ?? base.recontadores,
        conducta: { fijo: x.fijo ?? {} }, recuento: x.recuento, fallas: x.fallas, maxTurnos: 400,
      };
    },
  };
}

/** Las fallas simples. La columna «se espera» de la especificación es la hipótesis; lo medido se fija en el spec. */
function fallasSimples(): Entrada[] {
  const X1 = 'A001|1|P00001';
  return [
    falla('00', 'Control: el piso base de un contador, sin ninguna falla', 'control', B1, [], [], () => ({})),
    falla('00b', 'Control: el piso base de dos contadores, sin ninguna falla', 'control', B2, [], [], () => ({})),
    falla('01', 'Anota mal una cantidad, fuera de la tolerancia', 'K2', B1, ['anota_mal'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 } })),
    falla('02', 'Anota mal por una pieza (cabe en la tolerancia)', 'D-F2', B1, ['anota_mal_por_una'], ['dentro_de_tolerancia'], (q) => ({ fijo: { 'A001|1|P00002': q('A001|1|P00002') + 1 } })),
    falla('03', 'Se brinca un producto que Kepler sí tiene', 'Yurécuaro, causa 3', B1, ['se_brinca'], [], () => ({ fijo: { 'A001|2|P00007': null } })),
    // F-04, F-05 y F-22 siembran la misma falla en LOS DOS anaqueles: el barrido cae en uno solo (1 de cada 10, y
    // aquí hay dos), así que el mismo escenario mide la falla con barrido y sin él, salga el sorteo como salga.
    falla('04', 'Se brinca un producto que Kepler tiene en cero (uno en cada anaquel)', 'reparto: «se resuelve solo»', B1, ['se_brinca', 'kepler_en_cero'], ['nadie_lo_anoto_y_kepler_no_lo_tiene'], () => ({
      fijo: { 'A001|2|P00009': null, 'A002|2|P00027': null }, kepler: { P00009: 0, P00027: 0 },
    })),
    falla('05', 'Producto en dos lugares, y se brinca uno (uno en cada anaquel)', 'O4-5', B1, ['se_brinca_un_lugar'], ['lugar_sin_anotar'], () => ({ fijo: { 'A002|1|P00003': null, 'A001|2|P00008': null } })),
    falla('06', 'Cuenta el anaquel equivocado: teclea en el suyo lo que hay en otro', 'Yurécuaro F1', B1, ['anaquel_equivocado'], ['capturado_donde_no_esta'], () => ({ fallas: { anaquelEquivocado: { A001: 'A002' } } })),
    falla('07', 'Cuenta cajas donde iban piezas', 'Yurécuaro F4', B1, ['cajas_por_piezas'], [], (q) => ({ fijo: { 'A001|1|P00004': Math.round(q('A001|1|P00004') / 12) } })),
    falla('08', 'Captura dos veces el mismo producto', 'Yurécuaro F2, F3', B1, ['captura_doble'], [], () => ({ fallas: { repetidas: { 'A001|1|P00005': 1 } } })),
    falla('09', 'El teléfono reenvía la misma captura', 'V2', B1, ['reenvio_de_captura'], [], () => ({ fallas: { reenviadas: { 'A001|1|P00006': 2 } } })),
    falla('10', 'Teclea cero en un producto que sí está', 'Yurécuaro F16', B1, ['cero_tecleado'], [], () => ({ fijo: { 'A001|2|P00010': 0 } })),
    falla('11', 'Declara vacío un nivel que tiene producto', 'Yurécuaro, causa 3', B1, ['vacio_falso'], [], () => ({
      fijo: Object.fromEntries([13, 14, 15, 16, 17, 18].map((k) => [`A001|3|${nombreDeProducto(k)}`, null])),
    })),
    falla('12', 'Una captura sube después de cerrar el anaquel', 'Yurécuaro F7, G7', B1, ['captura_tardia'], [], () => ({ fallas: { tardias: ['A001|2|P00011'] } })),
    falla('12b', 'Una captura sube después de cerrar el ÚLTIMO anaquel, con todo el piso ya cerrado', 'Yurécuaro F7, G7', B1, ['captura_tardia'], [], () => ({ fallas: { tardias: ['A002|2|P00026'] } })),
    falla('13', 'Captura en un anaquel que tiene otra persona', 'Yurécuaro F5', B2, ['se_mete_en_otro'], [], () => ({ fallas: { seMeteEnOtro: ['c1'] } })),
    falla('14', 'Quiere cerrar con un nivel sin contar y sin declarar vacío', 'Yurécuaro, causa 3', B1, ['cierre_con_hueco'], [], () => ({ fallas: { cierraConHueco: ['A002'] } })),
    falla('15', 'Deja el anaquel a medias y se va; el supervisor lo suelta', 'operación', B2, ['se_va', 'supervisor_suelta_anaquel'], [], () => ({ fallas: { seVa: { c2: 1 }, supervisorSueltaAnaquelTras: 3 } })),
    falla('16', 'Deja el anaquel a medias y nadie lo suelta', 'operación', B2, ['se_va'], [], () => ({ fallas: { seVa: { c2: 1 } } }), { incompleto: true }),
    falla('17', 'Retoma un anaquel que otro dejó a medias y recuenta lo que ya estaba contado', 'Yurécuaro F2, F3', B2, ['se_va', 'supervisor_suelta_anaquel', 'recuenta_lo_ya_contado'], [], () => ({
      fallas: { seVa: { c2: 1 }, supervisorSueltaAnaquelTras: 3, recuentaLoYaContado: true },
    })),
    falla('20', 'Quien recuenta se equivoca en un recuento dirigido', 'paso 3', B1, ['anota_mal', 'recontador_se_equivoca'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 }, recuento: { miente: { 'dirigido|P00001': q(X1) + 3 } } })),
    falla('21', 'Quien recuenta se equivoca en la muestra de un buen contador', 'paso 4', B1, ['recontador_se_equivoca_en_la_muestra'], ['testigo_equivocado'], (q) => ({
      // No se sabe qué renglones caen en el sorteo: se equivoca en todo el nivel 1 del primer anaquel, si le toca.
      recuento: { miente: Object.fromEntries([1, 2, 3, 4, 5, 6].map((k) => [`muestra|A001|1|${nombreDeProducto(k)}`, q(`A001|1|${nombreDeProducto(k)}`) + 5])) },
    })),
    falla('22', 'Quien busca dice «no está» y sí está (uno en cada anaquel)', 'G4', B1, ['se_brinca', 'busqueda_equivocada'], ['testigo_equivocado'], () => ({
      fijo: { 'A001|2|P00007': null, 'A002|1|P00020': null }, recuento: { miente: { 'busqueda|P00007': 0, 'busqueda|P00020': 0 } },
    })),
    falla('23', 'El supervisor se equivoca en el tercer conteo', 'paso 3', B1, ['anota_mal', 'recontador_se_equivoca', 'supervisor_se_equivoca'], ['testigo_equivocado'], (q) => ({
      fijo: { [X1]: q(X1) + 7 },
      recuento: { miente: { 'dirigido|P00001': q(X1) + 3, 'tercer_conteo|P00001': Math.max(0, q(X1) - 4) } },
    })),
    falla('24', 'Toma una tarea y se va; el supervisor la suelta', 'operación', B1, ['recontador_se_va', 'supervisor_suelta_tarea'], [], () => ({ fallas: { recontadorSeVa: { r1: 1 }, supervisorSueltaTareaTras: 3 } })),
    falla('25', 'Toma una tarea y se va, y nadie la suelta', 'operación', B1, ['recontador_se_va'], [], () => ({ fallas: { recontadorSeVa: { r1: 1 } } }), { incompleto: true }),
    falla('26', 'No hay recontadores de fuera', '§8', B1, ['sin_recontadores'], [], () => ({ recontadores: 0 }), { incompleto: true }),
    falla('27', 'La misma persona como contador y recontador', 'regla 5', B1, ['contador_como_recontador'], [], () => ({ fallas: { contadorComoRecontador: ['c1'] } })),
    falla('28', 'Otra persona quiere hacer una tarea que no tomó', 'O4-2', B1, ['anota_mal', 'otro_intenta'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 }, fallas: { otroIntenta: ['dirigido|P00001'] } })),
    falla('29', 'El teléfono manda dos veces el mismo recuento', 'V2', B1, ['anota_mal', 'reenvio_de_recuento'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 }, fallas: { recuentoReenviado: ['dirigido|P00001'] } })),
    falla('30', 'El motor falla una vez y después hay más acciones', 'C1', B1, ['anota_mal', 'motor_falla'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 }, fallas: { motorFalla: 'primera_tanda' } })),
    falla('31', 'El motor falla en la tanda que sale al cerrar el último anaquel', 'C1', B1, ['anota_mal', 'motor_falla'], [], (q) => ({ fijo: { [X1]: q(X1) + 7 }, fallas: { motorFalla: 'ultimo_cierre' } })),
    falla('32', 'Kepler en negativo: un producto que está en el piso y uno que no', 'Yurécuaro F9', B1, ['kepler_negativo'], [], () => ({ kepler: { P00014: -5, F00001: -3 } })),
    falla('33', 'Un producto que está en el piso y Kepler no conoce', 'sobrantes', B1, ['sin_kepler'], [], () => ({ kepler: { P00015: null } })),
    // `O7-10` · El caso de F-05 con Kepler DISTINTO de la verdad. En F-05, cuando el barrido ve el lugar brincado la suma
    // cuadra con Kepler y ahí termina. Aquí no cuadra y sale otro recuento dirigido. Antes de O5 ese recuento sólo
    // mandaba a donde se anotó en el primer conteo y lo que el barrido vio se volvía a perder (lo destapó la repetición
    // de Yurécuaro). Desde O5 la tarea dice también dónde lo vio el barrido, y el producto termina en su verdad.
    falla('34', 'Producto en dos lugares, se brinca uno, y Kepler no coincide con lo que hay (uno en cada anaquel)', 'O7-10', B1, ['se_brinca_un_lugar', 'kepler_difiere'], ['lugar_sin_anotar'], (q) => ({
      fijo: { 'A002|1|P00003': null, 'A001|2|P00008': null },
      kepler: { P00003: q('A001|1|P00003') + q('A002|1|P00003') + 10, P00008: q('A001|2|P00008') + q('A002|2|P00008') + 10 },
    })),
    // `[ICR.R2d]` (D16) «No hay» se dice con un botón y queda marcado. Los dos primeros son F-10 y F-22 con el teléfono
    // nuevo: el método tiene que dar lo mismo, y la marca tiene que quedar. El tercero es el «no hay» verdadero.
    falla('35', 'Toca «No hay» en un producto que sí está', 'D16 (R2d), F-10 con el botón', B1, ['no_hay_con_el_boton', 'cero_tecleado'], [], () => ({
      fijo: { 'A001|2|P00010': 0 }, fallas: { noHayConBoton: true },
    })),
    falla('36', 'Quien busca toca «No hay» y sí está (uno en cada anaquel)', 'D16 (R2d), F-22 con el botón', B1, ['no_hay_con_el_boton', 'se_brinca', 'busqueda_equivocada'], ['testigo_equivocado'], () => ({
      fijo: { 'A001|2|P00007': null, 'A002|1|P00020': null }, recuento: { miente: { 'busqueda|P00007': 0, 'busqueda|P00020': 0 } }, fallas: { noHayConBoton: true },
    })),
    falla('37', '«No hay» de verdad: Kepler tiene un producto que no está en el piso', 'D16 (R2d)', B1, ['no_hay_con_el_boton', 'kepler_sin_piso'], [], () => ({
      kepler: { F00002: 6 }, fallas: { noHayConBoton: true },
    })),
  ];
}

// ── N · Variantes del camino normal ─────────────────────────────────────────────────────────────────────────────�

interface Tamano {
  anaqueles: number;
  niveles: number;
  productos: number;
  contadores: number;
  recontadores: number;
  supervisores?: number;
  /** Cuántas semillas distintas de este tamaño. */
  semillas: number;
}
export const TAMANOS: Record<string, Tamano> = {
  T1: { anaqueles: 2, niveles: 2, productos: 10, contadores: 1, recontadores: 1, semillas: 4 },
  T2: { anaqueles: 4, niveles: 3, productos: 40, contadores: 2, recontadores: 1, semillas: 4 },
  T3: { anaqueles: 6, niveles: 4, productos: 90, contadores: 3, recontadores: 2, semillas: 4 },
  T4: { anaqueles: 10, niveles: 4, productos: 160, contadores: 5, recontadores: 2, semillas: 1 },
  T5: { anaqueles: 12, niveles: 5, productos: 220, contadores: 6, recontadores: 3, semillas: 1 },
};
/** El tamaño grande sólo en la diagonal (piso y gente del mismo grado): 4 escenarios. */
const T6: Tamano = { anaqueles: 20, niveles: 5, productos: 400, contadores: 8, recontadores: 3, supervisores: 2, semillas: 1 };
export const PISOS: Record<string, { titulo: string; o: Partial<OpcionesAlmacen> }> = {
  P0: { titulo: 'piso perfecto', o: { vacios: 0, enDos: 0, keplerDifiere: 0, fantasmas: 0 } },
  P1: { titulo: 'niveles vacíos y productos en dos lugares', o: { vacios: 0.15, enDos: 0.3, keplerDifiere: 0, fantasmas: 0 } },
  P2: { titulo: 'Kepler difiere en 1 de cada 10 y tiene 3 % que no están', o: { vacios: 0.05, enDos: 0.2, keplerDifiere: 0.1, fantasmas: 0.03 } },
  P3: { titulo: 'Kepler difiere en 3 de cada 10 y tiene 15 % que no están', o: { vacios: 0.1, enDos: 0.2, keplerDifiere: 0.3, fantasmas: 0.15 } },
};
export const GENTES: Record<string, { titulo: string; conducta: Conducta; lentos?: Record<string, number>; seEquivocan: boolean }> = {
  G0: { titulo: 'nadie se equivoca', conducta: {}, seEquivocan: false },
  G1: { titulo: 'todos se equivocan en 3 de cada 100 y se brincan 1 de cada 100', conducta: { errorBase: 0.03, omision: 0.01 }, seEquivocan: true },
  G2: { titulo: 'uno se equivoca en 3 de cada 10', conducta: { errorPorContador: { c1: 0.3 } }, seEquivocan: true },
  G3: { titulo: 'se equivocan en 2 de cada 100 y uno va tres veces más despacio', conducta: { errorBase: 0.02 }, lentos: { c1: 3 }, seEquivocan: true },
};

function variantesNormales(): Entrada[] {
  const out: Entrada[] = [];
  let n = 0;
  const una = (t: string, T: Tamano, p: string, g: string, k: number, corrida: Corrida) => {
    const id = `N-${String(++n).padStart(3, '0')}`;
    const semilla = `cat13|N|${t}${p}${g}|${k}`;
    const P = PISOS[p];
    const G = GENTES[g];
    out.push({
      id, familia: 'N', semilla, corrida, siembra: [],
      titulo: `${t} (${T.anaqueles} anaqueles, ${T.productos} productos, ${T.contadores} contadores) · ${P.titulo} · ${G.titulo}`,
      admite: G.seEquivocan ? [...LIMITES_DEL_METODO] : [],
      armar: () => ({
        id, semilla, almacen: generarAlmacen(semilla, { anaqueles: T.anaqueles, niveles: T.niveles, productos: T.productos, minimo: 10, ...P.o }),
        contadores: T.contadores, recontadores: T.recontadores, supervisores: T.supervisores, conducta: G.conducta, lentos: G.lentos, maxTurnos: 3000,
      }),
    });
  };
  for (const [t, T] of Object.entries(TAMANOS))
    for (const p of Object.keys(PISOS))
      for (const g of Object.keys(GENTES))
        for (let k = 1; k <= T.semillas; k++) {
          // «Siempre»: el tamaño más chico entero (una semilla) y la diagonal del siguiente.
          const siempre = k === 1 && (t === 'T1' || (t === 'T2' && p.slice(1) === g.slice(1)));
          una(t, T, p, g, k, siempre ? 'siempre' : 'completo');
        }
  for (const d of ['0', '1', '2', '3']) una('T6', T6, `P${d}`, `G${d}`, 1, 'completo');
  return out;
}

// ── C · Fallas combinadas al azar ───────────────────────────────────────────────────────────────────────────────�

/** Las fallas que se pueden combinar: ninguna detiene el piso (lo que se va, el supervisor lo suelta). */
export const COMBINABLES = [
  'anaquel_equivocado', 'cajas_por_piezas', 'captura_doble', 'reenvio_de_captura', 'cero_tecleado', 'vacio_falso', 'captura_tardia', 'se_mete_en_otro',
  'recontador_se_equivoca', 'supervisor_se_equivoca', 'se_va_y_lo_sueltan', 'recontador_se_va_y_lo_sueltan', 'reenvio_de_recuento', 'otro_intenta', 'motor_falla',
] as const;
export type Combinable = (typeof COMBINABLES)[number];
const CUANTAS_COMBINADAS = 120;

/** Siembra una falla combinable sobre un almacén, escogiendo los lugares con `rnd`. Devuelve `false` si no cabe. */
function sembrar(c: Combinable, a: Almacen, rnd: () => number, x: { fijo: Record<string, number | null>; fallas: Fallas; recuento: ConductaDeRecuento; usados: Set<string>; contadores: number }): boolean {
  const libres = () => lugaresDe(a).filter((l) => !x.usados.has(l.lugar));
  const toma = (cuantos: number, filtro: (l: Lugar) => boolean = () => true): Lugar[] => {
    const pool = libres().filter(filtro);
    const out: Lugar[] = [];
    while (out.length < cuantos && pool.length) out.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
    for (const l of out) x.usados.add(l.lugar);
    return out;
  };
  switch (c) {
    case 'anaquel_equivocado': {
      const i = Math.floor(rnd() * a.anaqueles.length);
      const j = (i + 1 + Math.floor(rnd() * (a.anaqueles.length - 1))) % a.anaqueles.length;
      // Todo lo de los dos anaqueles queda fuera de las demás siembras: aquí la falla es el anaquel entero.
      for (const l of lugaresDe(a)) if (l.anaquel === a.anaqueles[i].id || l.anaquel === a.anaqueles[j].id) x.usados.add(l.lugar);
      x.fallas.anaquelEquivocado = { [a.anaqueles[i].id]: a.anaqueles[j].id };
      return true;
    }
    case 'cajas_por_piezas':
      for (const l of toma(3, (l) => l.piezas >= 24)) x.fijo[l.lugar] = Math.round(l.piezas / 12);
      return true;
    case 'captura_doble':
      x.fallas.repetidas = Object.fromEntries(toma(3).map((l) => ((x.fijo[l.lugar] = l.piezas), [l.lugar, 1])));
      return true;
    case 'reenvio_de_captura':
      x.fallas.reenviadas = Object.fromEntries(toma(3).map((l) => ((x.fijo[l.lugar] = l.piezas), [l.lugar, 1 + Math.floor(rnd() * 2)])));
      return true;
    case 'cero_tecleado':
      for (const l of toma(2)) x.fijo[l.lugar] = 0;
      return true;
    case 'vacio_falso': {
      const niveles = a.anaqueles.flatMap((an) => an.niveles.map((n) => ({ an: an.id, n }))).filter(({ an, n }) => Object.keys(n.productos).length > 0 && Object.keys(n.productos).every((s) => !x.usados.has(`${an}|${n.nivel}|${s}`)));
      if (!niveles.length) return false;
      const { an, n } = niveles[Math.floor(rnd() * niveles.length)];
      for (const s of Object.keys(n.productos)) {
        x.fijo[`${an}|${n.nivel}|${s}`] = null;
        x.usados.add(`${an}|${n.nivel}|${s}`);
      }
      return true;
    }
    case 'captura_tardia': {
      // Sólo en niveles con otro producto que sí sube a tiempo: un nivel sin ninguna captura se declararía vacío.
      const porNivel = new Map<string, number>();
      for (const l of lugaresDe(a)) porNivel.set(`${l.anaquel}|${l.nivel}`, (porNivel.get(`${l.anaquel}|${l.nivel}`) ?? 0) + 1);
      const elegidos: Lugar[] = [];
      for (const l of toma(2, (l) => (porNivel.get(`${l.anaquel}|${l.nivel}`) ?? 0) >= 3)) {
        if (elegidos.some((e) => e.anaquel === l.anaquel && e.nivel === l.nivel)) continue;
        elegidos.push(l);
        x.fijo[l.lugar] = l.piezas;
      }
      if (!elegidos.length) return false;
      x.fallas.tardias = elegidos.map((l) => l.lugar);
      return true;
    }
    case 'se_mete_en_otro':
      if (x.contadores < 2) return false;
      x.fallas.seMeteEnOtro = ['c1'];
      return true;
    case 'recontador_se_equivoca':
      x.recuento.error = 0.1;
      return true;
    case 'supervisor_se_equivoca':
      x.recuento.errorDelSupervisor = 0.25;
      return true;
    case 'se_va_y_lo_sueltan':
      if (x.contadores < 2) return false;
      x.fallas.seVa = { [`c${x.contadores}`]: 1 };
      x.fallas.supervisorSueltaAnaquelTras = 2;
      return true;
    case 'recontador_se_va_y_lo_sueltan':
      x.fallas.recontadorSeVa = { r1: 2 };
      x.fallas.supervisorSueltaTareaTras = 2;
      return true;
    case 'reenvio_de_recuento':
      x.fallas.recuentoReenviado = ['*'];
      return true;
    case 'otro_intenta':
      x.fallas.otroIntenta = ['*'];
      return true;
    case 'motor_falla':
      x.fallas.motorFalla = 'primera_tanda';
      return true;
  }
}

/** Qué causas de desvío admite un escenario según lo que sembró. */
export function causasQueAdmite(siembra: readonly string[]): Causa[] {
  const c = new Set<Causa>(LIMITES_DEL_METODO);
  if (siembra.includes('anaquel_equivocado') || siembra.includes('se_mete_en_otro')) c.add('capturado_donde_no_esta');
  if (siembra.includes('recontador_se_equivoca') || siembra.includes('supervisor_se_equivoca')) c.add('testigo_equivocado');
  return [...c];
}

function combinadas(): Entrada[] {
  const out: Entrada[] = [];
  for (let n = 1; n <= CUANTAS_COMBINADAS; n++) {
    const id = `C-${String(n).padStart(3, '0')}`;
    const semilla = `cat13|C|${n}`;
    const plan = () => {
      const rnd = generadorConSemilla(`${semilla}|plan`);
      const grande = rnd() < 0.35;
      const T = grande ? { anaqueles: 6, niveles: 4, productos: 90, contadores: 3, recontadores: 2 } : { anaqueles: 4, niveles: 3, productos: 50, contadores: 2, recontadores: 2 };
      const piso = rnd() < 0.5 ? PISOS.P1 : PISOS.P2;
      const cuantas = 2 + Math.floor(rnd() * 3);
      const pool = [...COMBINABLES];
      const elegidas: Combinable[] = [];
      while (elegidas.length < cuantas && pool.length) elegidas.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
      return { rnd, T, piso, elegidas: elegidas.sort((a, b) => COMBINABLES.indexOf(a) - COMBINABLES.indexOf(b)) };
    };
    const { T, piso, elegidas } = plan();
    out.push({
      id, familia: 'C', semilla, corrida: n <= 10 ? 'siempre' : 'completo', siembra: elegidas,
      titulo: `${T.anaqueles} anaqueles, ${T.productos} productos, ${T.contadores} contadores · ${piso.titulo} · ${elegidas.join(' + ')}`,
      admite: causasQueAdmite(elegidas),
      armar() {
        const p = plan();
        const almacen = generarAlmacen(semilla, { anaqueles: p.T.anaqueles, niveles: p.T.niveles, productos: p.T.productos, minimo: 10, ...p.piso.o });
        const x = { fijo: {} as Record<string, number | null>, fallas: {} as Fallas, recuento: {} as ConductaDeRecuento, usados: new Set<string>(), contadores: p.T.contadores };
        for (const c of p.elegidas) sembrar(c, almacen, p.rnd, x);
        return {
          id, semilla, almacen, contadores: p.T.contadores, recontadores: p.T.recontadores,
          conducta: { errorBase: 0.03, omision: 0.01, fijo: x.fijo }, recuento: x.recuento, fallas: x.fallas, maxTurnos: 3000,
        };
      },
    });
  }
  return out;
}

// ── Y · La repetición de Yurécuaro ──────────────────────────────────────────────────────────────────────────────�

/**
 * Las tasas de Yurécuaro (folio del 2-dic-2026), cada una con su medición. Fuentes: los anexos «Todo en lo que
 * fallamos» (§1, hallazgos F) y «Por qué falló» (§1.2). Lo que no se midió allá va marcado SUPUESTO.
 */
export const TASAS_DE_YURECUARO = {
  /** 257 productos-anaquel sin contar en la 1.ª vuelta, sobre unos 2,500 capturados. */
  se_brinca: 0.1,
  /** F4 «otras»: 107 de 1,449 renglones contados dos veces. */
  anota_mal: 0.074,
  /** F4 «difieren en 1»: 66 de 1,449. */
  anota_mal_por_una: 0.046,
  /** F4 «unidad distinta»: 66 de 1,449. */
  cajas_por_piezas: 0.046,
  /** F2: 23 recapturas y 7 capturas ya al doble, de 1,449. */
  captura_doble: 0.02,
  /** F16: 31 ceros tecleados en 4,495 capturas. */
  cero_tecleado: 0.007,
  /** F7: 36 capturas llegaron después de cerrar su anaquel, de 4,495. */
  captura_tardia: 0.008,
  /** F1: 2 anaqueles de 56 se contaron mirando otro. */
  anaquel_equivocado: 2 / 56,
  /** F10: 276 de 968 renglones con las dos vueltas iguales no cuadraban con Kepler. */
  kepler_difiere: 0.285,
  /** F9: 415 de 2,319 renglones los tenía Kepler y nadie los contó. */
  kepler_tiene_y_no_esta: 0.18,
  /** F9: 191 de 2,319 renglones con Kepler en negativo. */
  kepler_negativo: 0.08,
  /** SUPUESTO: no se midió en Yurécuaro (en PH, 53 % de los productos estaba en más de una hoja). */
  en_dos_lugares: 0.2,
  /** SUPUESTO. */
  niveles_vacios: 0.05,
} as const;

function yurecuaro(n: string, corrida: Corrida, T: { anaqueles: number; niveles: number; productos: number; contadores: number; recontadores: number; supervisores: number }): Entrada {
  const id = `Y-${n}`;
  const semilla = `cat13|Y|${n}`;
  const R = TASAS_DE_YURECUARO;
  const siembra = ['se_brinca', 'anota_mal', 'anota_mal_por_una', 'cajas_por_piezas', 'captura_doble', 'cero_tecleado', 'captura_tardia', 'anaquel_equivocado', 'kepler_negativo'];
  return {
    id, familia: 'Y', semilla, corrida, siembra, origen: 'Yurécuaro, 2-dic-2026',
    titulo: `La repetición de Yurécuaro: ${T.anaqueles} anaqueles, ${T.productos} productos, ${T.contadores} contadores, ${T.recontadores} recontadores`,
    admite: causasQueAdmite(siembra),
    armar() {
      const almacen = generarAlmacen(semilla, {
        anaqueles: T.anaqueles, niveles: T.niveles, productos: T.productos, minimo: 10,
        vacios: R.niveles_vacios, enDos: R.en_dos_lugares, keplerDifiere: R.kepler_difiere, fantasmas: R.kepler_tiene_y_no_esta,
      });
      const rnd = generadorConSemilla(`${semilla}|fallas`);
      const negativos = Math.round(T.productos * R.kepler_negativo);
      for (let k = 1; k <= negativos; k++) almacen.kepler[`G${String(k).padStart(5, '0')}`] = -(1 + Math.floor(rnd() * 10));
      // Los anaqueles equivocados: quien cuenta el primero de cada par mira el segundo.
      const pares = Math.max(1, Math.round(T.anaqueles * R.anaquel_equivocado));
      const anaquelEquivocado: Record<string, string> = {};
      const tocados = new Set<string>();
      for (let k = 0; k < pares; k++) {
        const i = Math.floor(rnd() * (T.anaqueles - 1));
        const a = almacen.anaqueles[i].id;
        const b = almacen.anaqueles[i + 1].id;
        if (tocados.has(a) || tocados.has(b)) continue;
        tocados.add(a).add(b);
        anaquelEquivocado[a] = b;
      }
      const porNivel = new Map<string, number>();
      for (const l of lugaresDe(almacen)) porNivel.set(`${l.anaquel}|${l.nivel}`, (porNivel.get(`${l.anaquel}|${l.nivel}`) ?? 0) + 1);
      const fijo: Record<string, number | null> = {};
      const repetidas: Record<string, number> = {};
      const tardias: string[] = [];
      const nivelConTardia = new Set<string>();
      for (const l of lugaresDe(almacen)) {
        if (tocados.has(l.anaquel)) continue;
        const u = rnd();
        let c = R.se_brinca;
        if (u < c) fijo[l.lugar] = null;
        else if (u < (c += R.anota_mal)) fijo[l.lugar] = Math.max(0, l.piezas + (rnd() < 0.5 ? -1 : 1) * (2 + Math.floor(rnd() * 8)));
        else if (u < (c += R.anota_mal_por_una)) fijo[l.lugar] = l.piezas + (rnd() < 0.5 ? -1 : 1);
        else if (u < (c += R.cajas_por_piezas)) fijo[l.lugar] = Math.round(l.piezas / 12);
        else if (u < (c += R.cero_tecleado)) fijo[l.lugar] = 0;
        else if (u < (c += R.captura_doble)) {
          fijo[l.lugar] = l.piezas;
          repetidas[l.lugar] = 1;
        } else if (u < (c += R.captura_tardia) && (porNivel.get(`${l.anaquel}|${l.nivel}`) ?? 0) >= 3 && !nivelConTardia.has(`${l.anaquel}|${l.nivel}`)) {
          fijo[l.lugar] = l.piezas;
          tardias.push(l.lugar);
          nivelConTardia.add(`${l.anaquel}|${l.nivel}`);
        } else fijo[l.lugar] = l.piezas;
      }
      return {
        id, semilla, almacen, contadores: T.contadores, recontadores: T.recontadores, supervisores: T.supervisores,
        conducta: { fijo }, fallas: { anaquelEquivocado, repetidas, tardias }, maxTurnos: 20_000,
      };
    },
  };
}

// ── `[ICR.R6b]` La escala de La Piedad y los casos reales de Yurécuaro ─────────────────────────────────────────────

/**
 * `[ICR.R6b]` **El testigo de L-001**: el 13+13 de La Piedad del 8-dic-2026 (anexo «Prueba 13+13 de Abastos»), medido
 * en su folio. 92 anaqueles, 3,287 renglones (producto × lugar) sobre unos 2,122 productos, 37 personas y 188 renglones
 * capturados en una unidad distinta de la pieza. La prueba pura compara el piso que se arma contra estas cifras.
 */
export const ESCALA_DE_LA_PIEDAD = { anaqueles: 92, renglones: 3287, productos: 2122, personas: 37, enOtraUnidad: 188 } as const;
/**
 * Cómo se reparten las 37 personas y cuántos niveles tiene cada anaquel: SUPUESTO, no se midió. 3,287 renglones en 2,122
 * productos dan 0.55 renglones de más por producto: de ahí `enDos` (en PH se midió 53 % en más de un lugar).
 */
const PIEDAD = { niveles: 5, contadores: 30, recontadores: 5, supervisores: 2, enDos: 0.55 } as const;
/** Las piezas por caja que se prueban, de la más común a la menos: la primera que divide al renglón. */
const CAJAS = [12, 10, 8, 6, 5, 4, 3, 2] as const;
const cajaQueDivide = (piezas: number): number | null => CAJAS.find((c) => piezas % c === 0 && piezas / c >= 1) ?? null;

/** Toma `n` elementos al azar (con la semilla), sin repetir. */
function tomar<T>(pool: T[], n: number, rnd: () => number): T[] {
  const p = [...pool];
  const out: T[] = [];
  while (out.length < n && p.length) out.push(...p.splice(Math.floor(rnd() * p.length), 1));
  return out;
}
/** Un lugar por producto: el primero de cada SKU en el orden del piso. */
const unLugarPorProducto = (a: Almacen): Lugar[] => {
  const vistos = new Set<string>();
  return lugaresDe(a).filter((l) => !vistos.has(l.sku) && vistos.add(l.sku));
};

function laPiedad(): Entrada {
  const id = 'L-001';
  const semilla = 'cat13|L|piedad|8dic';
  const T = ESCALA_DE_LA_PIEDAD;
  const P = PISOS.P2;
  const G = GENTES.G1;
  return {
    id, familia: 'L', semilla, corrida: 'escala', siembra: ['en_cajas'], origen: 'La Piedad, 8-dic-2026',
    titulo: `La escala de La Piedad: ${T.anaqueles} anaqueles, unos ${T.renglones.toLocaleString('en-US')} renglones, ${T.personas} personas, ${T.enOtraUnidad} renglones en cajas · ${P.titulo} · ${G.titulo}`,
    admite: [...LIMITES_DEL_METODO],
    armar() {
      const almacen = generarAlmacen(semilla, { anaqueles: T.anaqueles, niveles: PIEDAD.niveles, productos: T.productos, minimo: 10, ...P.o, enDos: PIEDAD.enDos });
      // Los 188 renglones en cajas: quien cuenta ahí teclea bien, en cajas, declarando las piezas por caja.
      const rnd = generadorConSemilla(`${semilla}|cajas`);
      const enCajasEn: Record<string, number> = {};
      const fijo: Record<string, number | null> = {};
      for (const l of tomar(lugaresDe(almacen).filter((x) => cajaQueDivide(x.piezas) !== null), T.enOtraUnidad, rnd)) {
        enCajasEn[l.lugar] = cajaQueDivide(l.piezas)!;
        fijo[l.lugar] = l.piezas;
      }
      return {
        id, semilla, almacen, contadores: PIEDAD.contadores, recontadores: PIEDAD.recontadores, supervisores: PIEDAD.supervisores,
        conducta: { ...G.conducta, fijo }, enCajasEn, maxTurnos: 20_000,
      };
    },
  };
}

/** El piso de los cuatro casos reales: mediano, sano y con Kepler igual a la verdad, para que se vea el caso y nada más. */
const PISO_DE_LOS_CASOS = { anaqueles: 16, niveles: 5, productos: 600, contadores: 8, recontadores: 3, supervisores: 1 } as const;
/** `[ICR.R6b]` Los cuatro casos reales, con el número de productos que se midió en Yurécuaro (anexo de errores, §2). */
export const CASOS_REALES_DE_YURECUARO = { caja_contra_paquete: 38, anaquel_a_medias: 112, en_dos_anaqueles: 84, capturado_dos_veces: 77 } as const;
/** Milky Way: 19 paquetes anotados como cajas, unas 3,600 piezas de más. Una caja trae 20 paquetes. */
const PAQUETES_POR_CAJA = 20;

interface CasoSembrado {
  fijo?: Record<string, number | null>;
  fallas?: Fallas;
  enCajasEn?: Record<string, number>;
}
function casoReal(n: string, titulo: string, siembra: string[], s: (a: Almacen, rnd: () => number) => CasoSembrado): Entrada {
  const id = `R-${n}`;
  const semilla = `cat13|R|${n}|yurecuaro`;
  const T = PISO_DE_LOS_CASOS;
  return {
    id, familia: 'R', semilla, corrida: 'escala', siembra, origen: 'Yurécuaro, 2-dic-2026 (anexo de errores, §2)',
    titulo: `${titulo} · ${T.anaqueles} anaqueles, ${T.productos} productos, ${T.contadores} contadores`,
    admite: causasQueAdmite(siembra),
    armar() {
      const almacen = generarAlmacen(semilla, { anaqueles: T.anaqueles, niveles: T.niveles, productos: T.productos, minimo: 10, ...PISOS.P1.o });
      const x = s(almacen, generadorConSemilla(`${semilla}|caso`));
      return {
        id, semilla, almacen, contadores: T.contadores, recontadores: T.recontadores, supervisores: T.supervisores,
        conducta: { fijo: x.fijo ?? {} }, fallas: x.fallas, enCajasEn: x.enCajasEn, maxTurnos: 6_000,
      };
    },
  };
}

function casosReales(): Entrada[] {
  const C = CASOS_REALES_DE_YURECUARO;
  return [
    casoReal('1', `Unidad equivocada: ${C.caja_contra_paquete} productos con paquetes anotados como cajas`, ['caja_contra_paquete'], (a, rnd) => {
      const fijo: Record<string, number | null> = {};
      const enCajasEn: Record<string, number> = {};
      const cajaContraPaquete: string[] = [];
      for (const l of tomar(unLugarPorProducto(a).filter((x) => cajaQueDivide(x.piezas) !== null), C.caja_contra_paquete, rnd)) {
        const porPaquete = cajaQueDivide(l.piezas)!;
        const porCaja = porPaquete * PAQUETES_POR_CAJA;
        // Cuenta bien los paquetes (piezas / porPaquete) y los declara como cajas de `porCaja` piezas.
        fijo[l.lugar] = (l.piezas / porPaquete) * porCaja;
        enCajasEn[l.lugar] = porCaja;
        cajaContraPaquete.push(l.lugar);
      }
      return { fijo, enCajasEn, fallas: { cajaContraPaquete } };
    }),
    casoReal('2', `Una vuelta da un anaquel por terminado a la mitad: ${C.anaquel_a_medias} productos sin contar`, ['anaquel_a_medias'], (a) => {
      // Desde el último anaquel (la bodega) hacia atrás: los niveles de arriba de la mitad se dejan sin contar, enteros,
      // hasta pasar los 112 productos. Quien cuenta los declara vacíos al cerrar.
      const fijo: Record<string, number | null> = {};
      const skus = new Set<string>();
      for (const an of [...a.anaqueles].reverse()) {
        if (skus.size >= C.anaquel_a_medias) break;
        for (const nv of an.niveles.slice(Math.ceil(an.niveles.length / 2))) {
          if (skus.size >= C.anaquel_a_medias) break;
          for (const sku of Object.keys(nv.productos)) {
            fijo[`${an.id}|${nv.nivel}|${sku}`] = null;
            skus.add(sku);
          }
        }
      }
      return { fijo };
    }),
    casoReal('3', `El mismo producto anotado en dos anaqueles: ${C.en_dos_anaqueles} productos`, ['anotado_en_dos_anaqueles'], (a, rnd) => {
      // Lo anota bien en su lugar y otra vez, con la misma cantidad, en un nivel de OTRO anaquel que tiene producto.
      const niveles = a.anaqueles.flatMap((an) => an.niveles.filter((nv) => Object.keys(nv.productos).length).map((nv) => ({ an: an.id, nv })));
      const tambienEn: Record<string, { sku: string; cantidad: number }[]> = {};
      for (const l of tomar(unLugarPorProducto(a), C.en_dos_anaqueles, rnd)) {
        const otros = niveles.filter((x) => x.an !== l.anaquel && !(l.sku in x.nv.productos));
        const d = otros[Math.floor(rnd() * otros.length)];
        (tambienEn[`${d.an}|${d.nv.nivel}`] ??= []).push({ sku: l.sku, cantidad: l.piezas });
      }
      return { fallas: { tambienEn } };
    }),
    casoReal('4', `Capturado dos veces tras recargar la aplicación: ${C.capturado_dos_veces} productos`, ['captura_doble'], (a, rnd) => ({
      fallas: { repetidas: Object.fromEntries(tomar(unLugarPorProducto(a), C.capturado_dos_veces, rnd).map((l) => [l.lugar, 1])) },
    })),
  ];
}

// ── El catálogo ─────────────────────────────────────────────────────────────────────────────────────────────────�

let memo: Entrada[] | null = null;
export function catalogo(): Entrada[] {
  memo ??= [
    ...fallasSimples(),
    ...variantesNormales(),
    ...combinadas(),
    yurecuaro('1', 'siempre', { anaqueles: 8, niveles: 4, productos: 150, contadores: 4, recontadores: 2, supervisores: 1 }),
    // El tamaño de Yurécuaro: 56 anaqueles y 28 contadores (medidos); 2,300 productos (2,319 renglones).
    yurecuaro('2', 'pesado', { anaqueles: 56, niveles: 5, productos: 2300, contadores: 28, recontadores: 6, supervisores: 4 }),
  ];
  return memo;
}

/**
 * `[ICR.R6b]` La escala: los cuatro casos reales de Yurécuaro (R-1 a R-4) y la escala de La Piedad (L-001). Va
 * aparte de `catalogo()` y la corre `escala-del-inventario.it.spec.ts`, que el CI lanza cuando un commit toca el
 * inventario (D47). ⛔ El ID tampoco se renumera aquí.
 */
let memoEscala: Entrada[] | null = null;
export function escenariosDeEscala(): Entrada[] {
  memoEscala ??= [...casosReales(), laPiedad()];
  return memoEscala;
}

/** Qué entradas corren, según lo que se pidió. `solo`: IDs o prefijos separados por coma (`F-`, `N-001,C-017`). */
export function seleccionar(entradas: Entrada[], o: { completo?: boolean; pesado?: boolean; solo?: string; parte?: string }): Entrada[] {
  let e = entradas;
  if (o.solo) {
    const filtros = o.solo.split(',').map((s) => s.trim()).filter(Boolean);
    e = e.filter((x) => filtros.some((f) => x.id === f || (f.endsWith('-') && x.id.startsWith(f))));
  } else e = e.filter((x) => x.corrida === 'siempre' || (o.completo && x.corrida === 'completo') || (o.pesado && x.corrida === 'pesado'));
  if (o.parte) {
    const [i, n] = o.parte.split('/').map(Number);
    if (!(n >= 1 && i >= 1 && i <= n)) throw new Error(`SIM13_PARTE inválida: «${o.parte}» (se espera i/n)`);
    // La familia F no se parte: sus controles del instrumento la piden entera. Va toda en la parte 1.
    const resto = e.filter((x) => x.familia !== 'F').filter((x, k) => k % n === i - 1);
    e = i === 1 ? [...e.filter((x) => x.familia === 'F'), ...resto] : resto;
  }
  return e;
}
