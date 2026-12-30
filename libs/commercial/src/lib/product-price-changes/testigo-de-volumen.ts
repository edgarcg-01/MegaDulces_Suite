/**
 * `[CPK.1.7.4]` **El testigo de un precio por volumen: compara la escala completa de cada unidad del plan** (ficha
 * `FASE_CPK` §4.17). Kepler borra los niveles de la unidad y los vuelve a escribir desde 0, así que casilla por casilla
 * no alcanza: un nivel puede faltar o estar de sobra. Funciones puras; el servicio lee y escribe.
 *
 *  · **Capturada**: los mismos niveles, con los mismos rangos y markups; ninguno falta ni sobra. El precio no identifica
 *    la captura (lo calcula Kepler): si salió distinto, cierra «con casillas distintas».
 *  · **A medias**: falta algún nivel aprobado, o una unidad ya quedó y otra no. ⛔ Ni cierra ni vence: se vuelve a guardar
 *    esa unidad en Kepler, o se cancela.
 *  · **De sobra**: está todo lo aprobado y además un nivel viejo. Puede ser el espejo, que se entera tarde de lo que
 *    Kepler borra. Sólo se toma por real con la `Limpieza` como prueba; sin ella queda sin dato.
 *  · **Otra**: otro valor en lo que se teclea. Asentado, vence, como los demás tipos.
 */
import { esEnAdelante, type EstadoDePrecioEnServidor, type TramoKepler } from '@megadulces/platform-core';
import {
  cerrar, ESPERA_MS, mismoValor, NO_SE_VE, ultimoCambioVisto,
  type CasillaDelTestigo, type EstadoDeSucursal, type Observacion, type ResultadoDelTestigo, type Vivo,
} from './testigo-de-kepler';

/**
 * Qué se sabe de la limpieza del espejo. El reconciliador (`cdc_reconcile_chicas`) borra lo que Kepler ya no tiene.
 * ⚠️ Dice «ok» aunque se haya saltado una sucursal que no contestó: por eso se pide además la revisión de cada una.
 */
export interface Limpieza {
  /** Cuándo empezó su última corrida, si terminó bien. */
  empezoAl: Date | string | null;
  /** Última revisión sin error de cada sucursal; `null` si la última falló. */
  revisadaAl: Record<string, Date | string | null>;
}

const n = (v: string | null | undefined): number => Number(v ?? NaN);
export const CAMPO_DE_NIVEL: Record<string, (t: TramoKepler) => string | null | undefined> = {
  c4: (t) => t.desde, c5: (t) => t.hasta, c6: (t) => t.markup, c7: (t) => t.precio,
};
/** El mismo valor. En «hasta», cualquier «en adelante» de Kepler (9999, 999999…) es el mismo. */
export const igualEnNivel = (c: CasillaDelTestigo, a: string | null, b: string | null): boolean =>
  mismoValor(c, a, b) || (c.kepler_table === 'kdpv_prod_util' && c.field === 'c5' && esEnAdelante(a) && esEnAdelante(b));

export type EstadoDeUnidad = EstadoDeSucursal | 'ya_estaba';

/** La limpieza del espejo empezó, y esa sucursal se revisó, después del último cambio visto: lo que sobra es de verdad. */
export function limpiezaPosterior(l: Limpieza, servidor: string, ultimo: Date | null): boolean {
  const despues = (t: Date | string | null | undefined) => t != null && !!ultimo && new Date(t) > ultimo;
  return despues(l.empezoAl) && despues(l.revisadaAl[servidor]);
}

export function estadoDeUnidad(casillas: CasillaDelTestigo[], tramos: TramoKepler[], valor: (c: CasillaDelTestigo) => string | null, sobraDeVerdad: boolean): EstadoDeUnidad {
  const nivel = (c: CasillaDelTestigo) => n(c.row_key.split('|')[1]);
  const quedan = casillas.filter((c) => c.planned_value !== ''), habia = casillas.filter((c) => c.old_value != null);
  const vivos = new Set(tramos.map((t) => n(t.nivel)));
  const mismos = (cs: CasillaDelTestigo[]) => { const x = new Set(cs.map(nivel)); return x.size === vivos.size && [...x].every((v) => vivos.has(v)); };
  const teclea = (c: CasillaDelTestigo) => c.field !== 'c7';
  const comoPlan = quedan.filter(teclea).every((c) => igualEnNivel(c, valor(c), c.planned_value));
  // El precio solo no dice que la tocaron: Kepler lo recalcula en los niveles viejos cuando cambia el costo.
  if (mismos(habia) && habia.filter(teclea).every((c) => igualEnNivel(c, valor(c), c.old_value))) {
    if (!comoPlan || !mismos(quedan)) return 'sin_tocar';
    // Lo tecleado de antes y lo aprobado son iguales: ya era lo aprobado, o lo único que cambia es el precio.
    if (quedan.every((c) => igualEnNivel(c, c.old_value, c.planned_value))) return 'ya_estaba';
    return quedan.every((c) => igualEnNivel(c, valor(c), c.planned_value)) ? 'capturada' : 'sin_tocar';
  }
  if (quedan.some((c) => !vivos.has(nivel(c)))) return 'a_medias';
  if (!comoPlan) return 'otra';
  return mismos(quedan) ? 'capturada' : sobraDeVerdad ? 'otra' : 'de_sobra';
}

export function compararEscalasConKepler(a: {
  casillas: CasillaDelTestigo[];
  estados: EstadoDePrecioEnServidor[];
  ingestaAl: (Date | string | null)[];
  limpieza: Limpieza;
  ahora: Date;
  espera?: number;
}): ResultadoDelTestigo {
  const espera = a.espera ?? ESPERA_MS;
  const servidores = [...new Set(a.casillas.map((c) => c.server))].sort();
  const estadoDe = new Map(a.estados.map((e) => [e.servidor, e]));
  const tramoDe = (c: CasillaDelTestigo): TramoKepler | undefined => {
    const [unidad, nivel] = c.row_key.split('|');
    return estadoDe.get(c.server)?.tramos.find((t) => t.unidad === unidad && n(t.nivel) === n(nivel));
  };
  const vivo = (c: CasillaDelTestigo): Vivo => {
    if (!estadoDe.has(c.server)) return NO_SE_VE;
    const t = tramoDe(c);
    return { visto: true, valor: t ? CAMPO_DE_NIVEL[c.field]?.(t) ?? null : null };
  };

  const clasificar = (sobraDeVerdad: (s: string) => boolean) => {
    const sucursales: Record<string, EstadoDeSucursal> = {};
    let enCurso = false;
    for (const s of servidores) {
      const e = estadoDe.get(s);
      if (!e) { sucursales[s] = 'sin_ver'; continue; }
      const suyas = a.casillas.filter((c) => c.server === s);
      const unidades = [...new Set(suyas.map((c) => c.row_key.split('|')[0]))].map((u) =>
        estadoDeUnidad(suyas.filter((c) => c.row_key.split('|')[0] === u), e.tramos.filter((t) => t.unidad === u), (c) => vivo(c).valor, sobraDeVerdad(s)));
      if (unidades.some((x) => x !== 'sin_tocar' && x !== 'ya_estaba')) enCurso = true;
      sucursales[s] = (['a_medias', 'otra', 'de_sobra'] as const).find((x) => unidades.includes(x))
        ?? (unidades.every((x) => x === 'capturada' || x === 'ya_estaba') ? 'capturada' : unidades.includes('capturada') ? 'a_medias' : 'sin_tocar');
    }
    return { sucursales, enCurso };
  };

  // Lo observado no depende de si la sobra es de verdad: si dependiera, confirmarla contaría como novedad y la espera
  // volvería a empezar en cada corrida.
  const antes = clasificar(() => false);
  const observaciones: Observacion[] = a.casillas.map((c) => {
    const v = vivo(c), estado = antes.sucursales[c.server];
    const mirar = antes.enCurso && estado !== 'sin_tocar';
    const sobra = c.planned_value === '' && v.valor != null;
    const result = !mirar ? 'pending' : !v.visto || sobra ? 'not_seen' : igualEnNivel(c, v.valor, c.planned_value) ? 'equal' : 'different';
    const observed_value = mirar && v.valor != null && v.valor.trim() !== '' ? v.valor.trim() : null;
    return { id: c.id, observed_value, result, cambia: result !== c.result || !mismoValor(c, observed_value, c.observed_value) };
  });

  const ultimo = ultimoCambioVisto(a.casillas, observaciones, a.ahora);
  const { sucursales, enCurso } = clasificar((s) => limpiezaPosterior(a.limpieza, s, ultimo));
  return cerrar({ kind: 'volume', casillas: a.casillas, ingestaAl: a.ingestaAl, ahora: a.ahora, espera, observaciones, sucursales, enCurso });
}
