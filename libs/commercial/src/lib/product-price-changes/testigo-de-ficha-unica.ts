/**
 * `[CPK.1.8.4]` **El testigo de la ficha única: markup, precio y volumen se capturan en dos pantallas de Kepler y llevan
 * UN veredicto** (ficha `FASE_CPK` §4.18). No se suman los dos testigos de antes: uno vencería lo que el otro ve a medias.
 * Funciones puras; el servicio lee y escribe.
 *
 * Las partes de una sucursal son la ficha y cada unidad con niveles por capturar. Sólo cuentan las que cambian algo que se
 * teclea: lo que Kepler recalcula solo (los niveles de otra unidad, o los de antes con su mismo markup) ni identifica la
 * captura ni se espera.
 *
 *  · **Capturada**: todas sus partes quedaron como se aprobó. El precio calculado puede diferir: cierra «con casillas distintas».
 *  · **A medias**: una parte sí y otra como antes, o una unidad incompleta. ⛔ Ni cierra ni vence, aunque otra sucursal
 *    tenga otro valor: una persona la completa o cancela.
 *  · **Otra**: otro valor en lo que se teclea y ninguna parte pendiente. Asentado, vence.
 */
import type { EstadoDePrecioEnServidor, TramoKepler } from '@megadulces/platform-core';
import type { ProductPriceCaptureDto, ProductPriceCaptureState } from '@megadulces/contracts';
import {
  casillasQueIdentifican, cerrar, ESPERA_MS, mismoValor, NO_SE_VE, ultimoCambioVisto, valorVivo,
  type CasillaDelTestigo, type EstadoDeSucursal, type Observacion, type RenglonDeHistorial, type ResultadoDelTestigo, type Vivo,
} from './testigo-de-kepler';
import { CAMPO_DE_NIVEL, estadoDeUnidad, igualEnNivel, limpiezaPosterior, type EstadoDeUnidad, type Limpieza } from './testigo-de-volumen';

const n = (v: string | null | undefined): number => Number(v ?? NaN);
const SE_TECLEAN = ['c4', 'c5', 'c6'];
const unidadDe = (c: CasillaDelTestigo): string => c.row_key.split('|')[0];
const deNiveles = (c: CasillaDelTestigo): boolean => c.kepler_table === 'kdpv_prod_util';

/** `unidad` nula = la ficha. */
interface Parte { unidad: string | null; casillas: CasillaDelTestigo[] }

/** Las unidades cuyos niveles se vuelven a capturar: traen su cantidad. Las que Kepler sólo recalcula traen el precio. */
const unidadesPorCapturar = (cs: CasillaDelTestigo[]): string[] => [...new Set(cs.filter((c) => deNiveles(c) && c.field === 'c4').map(unidadDe))];

/** ¿Lo único que cambia es el precio? Mismos niveles, con las mismas cantidades y markups. */
const soloElPrecio = (cs: CasillaDelTestigo[]): boolean =>
  cs.every((c) => c.old_value != null && c.planned_value !== '' && (!SE_TECLEAN.includes(c.field) || igualEnNivel(c, c.old_value, c.planned_value)));

/** Lo que se espera ver en una sucursal. Vacío = ahí sólo se mueve lo que Kepler recalcula: no se espera, y se compara al cerrar. */
function partesDe(cs: CasillaDelTestigo[]): Parte[] {
  const ficha = casillasQueIdentifican('price_sheet', cs.filter((c) => c.kepler_table === 'kdii'));
  const niveles = unidadesPorCapturar(cs).map((unidad): Parte => ({ unidad, casillas: cs.filter((c) => deNiveles(c) && unidadDe(c) === unidad) }));
  // Guardar la ficha ya recalcula ese precio: no hay otra captura que esperar.
  return ficha.length ? [{ unidad: null, casillas: ficha }, ...niveles.filter((p) => !soloElPrecio(p.casillas))] : niveles;
}

function estadoDeParte(p: Parte, valor: (c: CasillaDelTestigo) => string | null, tramos: (unidad: string) => TramoKepler[], sobraDeVerdad: boolean): EstadoDeUnidad {
  if (p.unidad != null) return estadoDeUnidad(p.casillas, tramos(p.unidad), valor, sobraDeVerdad);
  if (p.casillas.every((c) => mismoValor(c, c.old_value, c.planned_value))) return 'ya_estaba';
  if (p.casillas.every((c) => mismoValor(c, valor(c), c.planned_value))) return 'capturada';
  return p.casillas.some((c) => !mismoValor(c, valor(c), c.old_value)) ? 'otra' : 'sin_tocar';
}

/** Un estado por sucursal. «A medias» manda sobre otro valor: primero hay que terminar lo que se empezó. */
function juntar(partes: EstadoDeUnidad[]): EstadoDeSucursal {
  if (partes.includes('a_medias') || (partes.includes('capturada') && partes.includes('sin_tocar'))) return 'a_medias';
  if (partes.includes('otra')) return 'otra';
  if (partes.includes('de_sobra')) return 'de_sobra';
  return partes.includes('sin_tocar') ? 'sin_tocar' : 'capturada';
}

export function compararFichaUnicaConKepler(a: {
  casillas: CasillaDelTestigo[];
  estados: EstadoDePrecioEnServidor[];
  historial: RenglonDeHistorial[];
  ingestaAl: (Date | string | null)[];
  limpieza: Limpieza;
  ahora: Date;
  espera?: number;
}): ResultadoDelTestigo {
  const espera = a.espera ?? ESPERA_MS;
  const servidores = [...new Set(a.casillas.map((c) => c.server))].sort();
  const estadoDe = new Map(a.estados.map((e) => [e.servidor, e]));
  const suyas = new Map(servidores.map((s) => [s, a.casillas.filter((c) => c.server === s)]));
  const porCapturar = new Map(servidores.map((s) => [s, new Set(unidadesPorCapturar(suyas.get(s) ?? []))]));

  const vivos = new Map<string, Vivo>();
  for (const c of a.casillas) {
    const e = estadoDe.get(c.server);
    if (!e) vivos.set(c.id, NO_SE_VE);
    else if (deNiveles(c) && porCapturar.get(c.server)?.has(unidadDe(c))) {
      // De una escala que se vuelve a escribir, un nivel que no está es un dato: falta.
      const t = e.tramos.find((x) => x.unidad === unidadDe(c) && n(x.nivel) === n(c.row_key.split('|')[1]));
      vivos.set(c.id, { visto: true, valor: t ? CAMPO_DE_NIVEL[c.field]?.(t) ?? null : null });
    } else vivos.set(c.id, valorVivo(e, c, a.historial));
  }
  const valor = (c: CasillaDelTestigo): string | null => vivos.get(c.id)?.valor ?? null;

  const clasificar = (sobraDeVerdad: (s: string) => boolean) => {
    const sucursales: Record<string, EstadoDeSucursal> = {};
    let enCurso = false;
    for (const s of servidores) {
      const e = estadoDe.get(s), partes = partesDe(suyas.get(s) ?? []);
      if (!e || partes.some((p) => p.casillas.some((c) => !vivos.get(c.id)?.visto))) { sucursales[s] = 'sin_ver'; continue; }
      const estados = partes.map((p) => estadoDeParte(p, valor, (u) => e.tramos.filter((t) => t.unidad === u), sobraDeVerdad(s)));
      if (estados.some((x) => x !== 'sin_tocar' && x !== 'ya_estaba')) enCurso = true;
      sucursales[s] = juntar(estados);
    }
    return { sucursales, enCurso };
  };

  // Como en el de volumen: lo observado no depende de si la sobra es de verdad, o la espera volvería a empezar.
  const antes = clasificar(() => false);
  const observaciones: Observacion[] = a.casillas.map((c) => {
    const v = vivos.get(c.id) as Vivo;
    const mirar = antes.enCurso && antes.sucursales[c.server] !== 'sin_tocar';
    const observed_value = mirar && v.visto && v.valor != null && v.valor.trim() !== '' ? v.valor.trim() : null;
    const sobra = deNiveles(c) && c.planned_value === '' && observed_value != null;
    const result = !mirar ? 'pending' : !v.visto || sobra ? 'not_seen' : igualEnNivel(c, v.valor, c.planned_value) ? 'equal' : 'different';
    return { id: c.id, observed_value, result, cambia: result !== c.result || !mismoValor(c, observed_value, c.observed_value) };
  });

  const ultimo = ultimoCambioVisto(a.casillas, observaciones, a.ahora);
  const { sucursales, enCurso } = clasificar((s) => limpiezaPosterior(a.limpieza, s, ultimo));
  return cerrar({ kind: 'price_sheet', casillas: a.casillas, ingestaAl: a.ingestaAl, ahora: a.ahora, espera, observaciones, sucursales, enCurso });
}

// ── Lo que lleva capturado, para la pantalla ─────────────────────────────────────────────────

const EN_PANTALLA: Record<EstadoDeUnidad, ProductPriceCaptureState> = {
  capturada: 'seen', ya_estaba: 'seen', sin_tocar: 'missing', a_medias: 'incomplete', otra: 'other', de_sobra: 'no_data', sin_ver: 'no_data',
};

/**
 * Qué parte se vio y cuál falta en cada sucursal, y dónde quedó un nivel más caro que el precio normal mientras tanto.
 * Sale de lo que el testigo GUARDÓ, no de una lectura nueva: por eso sigue ahí si el cambio se cancela a la mitad.
 */
export function avanceDeLaCaptura(casillas: CasillaDelTestigo[], fichas: { servidor: string; unidades: (string | null)[]; precios: (string | null)[] }[]): ProductPriceCaptureDto {
  const pasos = new Map<string, ProductPriceCaptureDto['steps'][number]>();
  const dearer: ProductPriceCaptureDto['dearer'] = [];
  for (const s of [...new Set(casillas.map((c) => c.server))].sort()) {
    const suyas = casillas.filter((c) => c.server === s);
    const sinEmpezar = suyas.every((c) => c.result === 'pending'), sinVer = suyas.every((c) => c.result === 'not_seen' && c.observed_value == null);
    const visto = (c: CasillaDelTestigo | undefined): string | null => c?.observed_value ?? null;
    const tramos = (unidad: string): TramoKepler[] => {
      const por = new Map<string, TramoKepler>();
      for (const c of suyas) {
        if (!deNiveles(c) || unidadDe(c) !== unidad || visto(c) == null) continue;
        const nivel = c.row_key.split('|')[1], t = por.get(nivel) ?? { unidad, nivel, desde: null, hasta: null, markup: null, precio: null };
        if (c.field === 'c4') t.desde = visto(c); else if (c.field === 'c5') t.hasta = visto(c); else if (c.field === 'c6') t.markup = visto(c); else if (c.field === 'c7') t.precio = visto(c);
        por.set(nivel, t);
      }
      return [...por.values()].sort((x, y) => n(x.desde) - n(y.desde));
    };
    const partes = partesDe(suyas).map((p) => ({ p, estado: (sinEmpezar ? 'missing' : sinVer ? 'no_data' : EN_PANTALLA[estadoDeParte(p, visto, tramos, false)]) as ProductPriceCaptureState }));
    for (const { p, estado } of partes) {
      const llave = p.unidad ?? '', paso = pasos.get(llave) ?? { what: p.unidad == null ? 'sheet' as const : 'levels' as const, unit: p.unidad, servers: [] };
      paso.servers.push({ server: s, state: estado });
      pasos.set(llave, paso);
    }
    if (sinEmpezar || sinVer || partes.every((x) => x.estado === 'seen')) continue;
    const ficha = fichas.find((f) => f.servidor === s);
    for (const unidad of unidadesPorCapturar(suyas)) {
      const p = ficha?.unidades.indexOf(unidad) ?? -1;
      if (p < 0) continue;
      const normal = visto(suyas.find((c) => c.kepler_table === 'kdii' && c.field === ['c90', 'c91', 'c92'][p])) ?? ficha?.precios[p] ?? null;
      for (const t of tramos(unidad)) if (normal != null && n(t.precio) > n(normal))
        dearer.push({ server: s, unit: unidad, from: t.desde ?? '', level_price: t.precio as string, normal_price: normal });
    }
  }
  return { steps: [...pasos.values()], dearer };
}
