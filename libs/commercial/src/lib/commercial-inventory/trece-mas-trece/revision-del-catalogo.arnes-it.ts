/**
 * `[ICR.13+13.O7]` **La revisión general del catálogo de escenarios** (E6, E7).
 *
 * Es la misma para todos los escenarios, y es lo que permite correr cientos sin escribir cientos de resultados a
 * mano. Dice por qué un escenario NO pasa; vacío = pasa:
 *   · el piso terminó, las 8 reglas están intactas y el motor quedó al día (lo que ya revisa el simulador);
 *   · no hubo tropiezos fuera de lo que el escenario sembró a propósito;
 *   · cada falla sembrada que deja un intento, lo dejó (si no, la falla no se sembró);
 *   · ⭐ cada producto que no termina en su verdad tiene una CAUSA, y el escenario la admite.
 *
 * ⛔ La causa se calcula por un camino propio: la verdad física lugar por lugar, lo que se tecleó, Kepler y quién
 * contestó mal según el ESCENARIO. Nunca con el modelo (S8 de O4): un esperado que sale del modelo sólo prueba
 * que el modelo se parece a sí mismo.
 * ⛔ No es código de producción: sólo lo importan specs.
 */
import { generadorConSemilla } from '@megadulces/platform-core';
import { lugaresDe, type Causa, type Entrada } from './catalogo-de-escenarios.arnes-it';
import { VACIO } from './modelo';
import { contraLaVerdad, porQueNoEstaSano, type Escenario, type ResultadoDelPiso, type TareaLeida } from './simulador-de-piso.arnes-it';

/** D-F2, reescrita aquí a propósito: dos cantidades coinciden si difieren en ±2 % de la mayor, o en 1 pieza. */
export const coincidenPorTolerancia = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(Math.max(Math.abs(a), Math.abs(b)) * 0.02, 1);

/**
 * ⭐ Defectos del SERVIDOR que el catálogo encontró y que están declarados: cada uno tiene su hallazgo en la
 * especificación, su prueba «debe» en rojo declarado (falla simple) y quién lo arregla.
 *
 * La revisión general los CUENTA y no pone el escenario en rojo por ellos. Sin esto, un defecto conocido pondría
 * en rojo a todos los escenarios que siembran esa falla, y con decenas de rojos por la misma causa ya no se ve el
 * siguiente. ⛔ Sólo se perdona la violación exacta que produce la falla sembrada (la persona y el nivel); una
 * regla 3 o 4 rota en otro lugar sigue siendo un rojo.
 */
export const DEFECTOS_CONOCIDOS = {
  'O7-1': { que: 'el servidor acepta una captura que llega con el anaquel ya cerrado (regla 3)', falla: 'F-12', arregla: 'O5' },
  'O7-2': { que: 'el servidor acepta, y suma, la recaptura de un nivel que ya contó quien tuvo el anaquel antes (regla 4)', falla: 'F-17', arregla: 'O5' },
} as const;
export type DefectoConocido = keyof typeof DEFECTOS_CONOCIDOS;

export interface Desvio {
  sku: string;
  final: number | null;
  verdad: number;
  kepler: number | null;
  causa: Causa | 'SIN_CAUSA';
}

/** El producto de una tarea, por su llave con nombres. */
export function skuDeLaTarea(t: Pick<TareaLeida, 'llave'>): string | null {
  const p = t.llave.split('|');
  if (p[0] === 'dirigido' || p[0] === 'tercer_conteo' || p[0] === 'busqueda') return p[1] ?? null;
  if (p[0] === 'barrido') return null;
  return p[3] && p[3] !== VACIO ? p[3] : null;
}

/** ¿Quien hizo esta tarea contestó mal, según lo que el ESCENARIO sembró? (no según lo que quedó en la base) */
export function contestoMal(esc: Escenario, t: TareaLeida): boolean {
  if (t.estado !== 'hecha') return false;
  if (esc.recuento?.miente && t.llave in esc.recuento.miente) return true;
  const tasa = t.tipo === 'tercer_conteo' ? esc.recuento?.errorDelSupervisor : t.tipo === 'busqueda' || t.tipo === 'barrido' ? undefined : esc.recuento?.error;
  if (!tasa) return false;
  return generadorConSemilla(`${esc.semilla}|recuento|${t.llave}`)() < tasa;
}

/** E7 · Cada producto cuyo número final no es la verdad, con su causa. */
export function explicar(esc: Escenario, r: Pick<ResultadoDelPiso, 'finales' | 'verdad' | 'kepler' | 'tareas' | 'contexto'>): Desvio[] {
  const fisico = new Map<string, number>();
  const dondeEsta = new Map<string, string[]>();
  for (const l of lugaresDe(esc.almacen)) {
    fisico.set(l.lugar, l.piezas);
    dondeEsta.set(l.sku, [...(dondeEsta.get(l.sku) ?? []), l.lugar]);
  }
  // Lo que el servidor ACEPTÓ, por lugar (una captura repetida suma).
  const aceptado = new Map<string, number>();
  const dondeSeAnoto = new Map<string, Set<string>>();
  for (const e of r.contexto.envios) {
    if (e.rechazo) continue;
    const lugar = `${e.anaquel}|${e.nivel}|${e.sku}`;
    aceptado.set(lugar, (aceptado.get(lugar) ?? 0) + e.cantidad);
    dondeSeAnoto.set(e.sku, (dondeSeAnoto.get(e.sku) ?? new Set<string>()).add(lugar));
  }
  const conTestigoMalo = new Set<string>();
  for (const t of r.tareas) {
    const s = skuDeLaTarea(t);
    if (s && contestoMal(esc, t)) conTestigoMalo.add(s);
  }
  // Lo que un barrido VIO, por lugar (`barrido_hallazgo|anaquel|nivel|producto`).
  const vistoPorBarrido = new Set<string>();
  for (const t of r.tareas) if (t.tipo === 'barrido_hallazgo' && t.estado === 'hecha') vistoPorBarrido.add(t.llave.slice('barrido_hallazgo|'.length));
  return contraLaVerdad(r).map((d): Desvio => {
    const fisicos = dondeEsta.get(d.sku) ?? [];
    const anotados = dondeSeAnoto.get(d.sku) ?? new Set<string>();
    let causa: Desvio['causa'] = 'SIN_CAUSA';
    if (conTestigoMalo.has(d.sku)) causa = 'testigo_equivocado';
    // Nadie lo anotó y Kepler no lo tiene (o no lo conoce): no hay con qué abrirle una tarea, tenga renglón o no.
    else if (!anotados.size && (d.kepler ?? 0) <= 0) causa = 'nadie_lo_anoto_y_kepler_no_lo_tiene';
    // Alguien lo anotó o Kepler lo tiene, y no es renglón del folio: eso no lo explica ninguna falla sembrada.
    else if (d.final === null) causa = 'sin_renglon';
    else if (coincidenPorTolerancia(d.final, d.verdad)) causa = 'dentro_de_tolerancia';
    else if ([...anotados].some((l) => !fisico.has(l))) causa = 'capturado_donde_no_esta';
    // ⛔ `O7-10` Antes las dos eran «lugar sin anotar», y esa causa perdonaba de más: en la repetición de Yurécuaro tapó
    // 108 productos que un barrido SÍ había visto. Que nadie lo viera es un límite del método (D-O4-2); que el
    // barrido lo viera y se perdiera otra vez era un defecto, arreglado en O5 (la tarea de recuento ya dice dónde lo
    // vio el barrido). La causa queda como ALARMA: ningún escenario la admite. «Se perdió» = el número final no llega
    // ni a lo que hay en los lugares anotados o vistos; si llega, lo que falta está en un lugar que nadie vio.
    else if (fisicos.some((l) => !anotados.has(l)) && d.final < d.verdad) {
      const alAlcance = fisicos.filter((l) => anotados.has(l) || vistoPorBarrido.has(l)).reduce((s, l) => s + (fisico.get(l) ?? 0), 0);
      causa = fisicos.some((l) => !anotados.has(l) && vistoPorBarrido.has(l)) && d.final < alAlcance ? 'el_barrido_lo_vio_y_se_perdio' : 'lugar_sin_anotar';
    }
    else if ([...anotados].some((l) => aceptado.get(l) !== fisico.get(l)) && d.kepler !== null && coincidenPorTolerancia(d.final, d.kepler)) causa = 'anotado_mal_y_coincidio_con_kepler';
    return { ...d, causa };
  });
}

/** Qué intento deja cada falla sembrada: si la falla está y el intento no llega, la falla no se sembró. */
export function intentosQueSeEsperan(esc: Escenario): string[] {
  const f = esc.fallas ?? {};
  const out: string[] = [];
  if (Object.keys(f.repetidas ?? {}).length) out.push('captura repetida|');
  if (Object.keys(f.reenviadas ?? {}).length) out.push('reenvío de la misma captura|');
  if (f.tardias?.length) out.push('captura tardía|');
  if (f.cierraConHueco?.length) out.push('cerrar con hueco|');
  if (f.seMeteEnOtro?.length) out.push('captura en el anaquel de ');
  if (f.otroIntenta?.length) out.push('hacer la tarea de ');
  if (f.recuentoReenviado?.length) out.push('reenvío del recuento|');
  if (f.contadorComoRecontador?.length) out.push('equipo: ');
  if (f.recuentaLoYaContado) out.push('recaptura de lo ya contado|');
  // `[ICR.R6b]` La escala de La Piedad y los casos reales de Yurécuaro.
  if (Object.keys(esc.enCajasEn ?? {}).length) out.push('en cajas|');
  if (f.cajaContraPaquete?.length) out.push('caja contra paquete|');
  if (Object.keys(f.tambienEn ?? {}).length) out.push('anotado también en|');
  return out;
}

export interface Revision {
  /** Por qué el escenario NO pasa. Vacío = pasa. */
  problemas: string[];
  /** Defectos declarados que este escenario volvió a encontrar, y cuántas veces. */
  conocidos: Partial<Record<DefectoConocido, number>>;
}

/** La revisión general de un escenario del catálogo. */
export function revisar(e: Pick<Entrada, 'admite' | 'incompleto'>, esc: Escenario, r: ResultadoDelPiso): Revision {
  const problemas: string[] = [];
  const conocidos: Revision['conocidos'] = {};
  const f = esc.fallas ?? {};
  let salud = porQueNoEstaSano(r);

  // El motor que falla a propósito deja UN error registrado, y nada más.
  if (f.motorFalla) {
    const delMotor = salud.filter((x) => x.startsWith('error del sistema: ') && x.includes('NO MEDIDO: el motor falló'));
    if (delMotor.length !== 1) problemas.push(`se sembró UNA falla del motor y el sistema registró ${delMotor.length}`);
    salud = salud.filter((x) => !delMotor.includes(x));
  }
  // Quien se fue a media cuenta nunca dijo «terminé»: eso es la falla, no un defecto.
  const seFueron = new Set(r.idos.filter((x) => x.con.startsWith('anaquel ')).map((x) => x.persona));
  salud = salud.filter((x) => !(x.startsWith('contador sin terminar: ') && seFueron.has(x.slice('contador sin terminar: '.length))));
  // Un piso que a propósito no termina deja trabajo vivo: lo que se le exige está en su revisión particular.
  if (e.incompleto) salud = salud.filter((x) => !x.startsWith('tarea viva al terminar: ') && !x.startsWith('contador sin terminar: '));

  // Los defectos declarados: se quita la violación EXACTA que produce cada intento aceptado, y se cuenta.
  const perdonar = (defecto: DefectoConocido, lineas: Set<string>) => {
    const antes = salud.length;
    salud = salud.filter((x) => !lineas.has(x));
    if (antes > salud.length) conocidos[defecto] = (conocidos[defecto] ?? 0) + (antes - salud.length);
  };
  // O7-1 · `captura tardía|A001|2|P00011`, aceptada → «captura de c1 en A001|2 después de que cerró su anaquel».
  perdonar('O7-1', new Set(r.intentos.filter((i) => i.que.startsWith('captura tardía|') && i.codigo === null).map((i) => `regla 3 (en la base): captura de ${i.por} en ${i.que.split('|').slice(1, 3).join('|')} después de que cerró su anaquel`)));
  // O7-2 · `recaptura de lo ya contado|A002|1|P00019`, aceptada → «A002|1 lo contaron c1 y c2».
  const recapturados = new Set(r.intentos.filter((i) => i.que.startsWith('recaptura de lo ya contado|') && i.codigo === null).map((i) => i.que.split('|').slice(1, 3).join('|')));
  perdonar('O7-2', new Set(salud.filter((x) => x.startsWith('regla 4 (en la base): ') && recapturados.has(x.slice('regla 4 (en la base): '.length).split(' lo contaron ')[0]) && x.includes(' lo contaron '))));
  problemas.push(...salud);

  for (const prefijo of intentosQueSeEsperan(esc)) if (!r.intentos.some((i) => i.que.startsWith(prefijo))) problemas.push(`se sembró «${prefijo.replace(/[| ]+$/, '')}» y nadie lo intentó: la falla no llegó al piso`);
  for (const x of r.idos) if (x.soltado_en === null && !e.incompleto) problemas.push(`${x.persona} se fue con ${x.con} y nadie se lo soltó`);
  if ((Object.keys(f.seVa ?? {}).length || Object.keys(f.recontadorSeVa ?? {}).length) && !r.idos.length) problemas.push('se sembró que alguien se iba y nadie se fue');

  if (!e.incompleto)
    for (const d of explicar(esc, r)) {
      if (!e.admite.includes(d.causa as Causa))
        problemas.push(`${d.sku}: terminó en ${String(d.final)}, la verdad es ${d.verdad} y Kepler dice ${String(d.kepler)} · causa «${d.causa}», que este escenario no admite`);
    }
  return { problemas, conocidos };
}

/** Por qué un escenario del catálogo NO pasa la revisión general. Vacío = pasa. */
export function revisionGeneral(e: Pick<Entrada, 'admite' | 'incompleto'>, esc: Escenario, r: ResultadoDelPiso): string[] {
  return revisar(e, esc, r).problemas;
}

/** Un renglón por escenario, para el archivo de resultados y el resumen por familia. */
export interface Renglon {
  id: string;
  familia: string;
  semilla: string;
  titulo: string;
  siembra: string[];
  pasa: boolean;
  problemas: string[];
  conocidos: Partial<Record<DefectoConocido, number>>;
  productos: number;
  en_su_verdad: number;
  desvios: Record<string, number>;
  acta_cumple: boolean;
  exactitud_inferior: number | null;
  escalados: number;
  contadores: number;
  tareas: Record<string, number>;
  intentos: Record<string, number>;
  alto_temprano: boolean;
  fuera_del_folio: number;
  /** Recuentos dirigidos o terceros conteos cuya tarea no traía ningún lugar: la persona buscó en toda la sucursal. */
  sin_lugar: number;
  turnos: number;
  llamadas: number;
  ms: number;
  /** Sólo en las fallas simples: la respuesta medida (frena, corrige, avisa, no_cubre) y por dónde. */
  respuesta?: string;
  por?: string;
  /** Sólo en las fallas simples: cada tarea y cada desvío con su nombre (son pisos chicos). */
  detalle?: { tareas: string[]; desvios: string[]; veredictos: string[]; intentos: string[] };
}

export function renglonDe(e: Entrada, esc: Escenario, r: ResultadoDelPiso, rev: Revision): Renglon {
  const desvios: Record<string, number> = {};
  const lista = explicar(esc, r);
  for (const d of lista) desvios[d.causa] = (desvios[d.causa] ?? 0) + 1;
  const tareas: Record<string, number> = {};
  for (const t of r.tareas) tareas[`${t.tipo}:${String(t.estado)}`] = (tareas[`${t.tipo}:${String(t.estado)}`] ?? 0) + 1;
  const intentos: Record<string, number> = {};
  for (const i of r.intentos) {
    const k = `${i.que.split('|')[0].replace(/ de [a-z]+\d+$/, '')} → ${i.codigo ?? 'aceptado'}`;
    intentos[k] = (intentos[k] ?? 0) + 1;
  }
  const productos = new Set([...Object.keys(r.verdad), ...Object.keys(r.kepler)]).size;
  return {
    id: e.id, familia: e.familia, semilla: e.semilla, titulo: e.titulo, siembra: e.siembra, pasa: rev.problemas.length === 0, problemas: rev.problemas, conocidos: rev.conocidos,
    productos, en_su_verdad: productos - lista.length, desvios,
    acta_cumple: r.acta.cumple, exactitud_inferior: r.acta.exactitud?.inferior ?? null,
    escalados: Object.values(r.veredictos).filter((v) => v.veredicto === 'escalado').length, contadores: esc.contadores,
    tareas, intentos, alto_temprano: r.alto !== null, fuera_del_folio: r.fuera_del_folio.length, sin_lugar: r.recuentos_sin_lugar.length, turnos: r.turnos, llamadas: r.llamadas, ms: r.ms,
    ...(e.familia === 'F'
      ? {
          detalle: {
            tareas: r.tareas.map((t) => `${t.llave} · ${String(t.estado)} · ${t.por ?? '—'} · ${t.cantidad ?? '—'}${t.ronda && t.ronda > 1 ? ` · ronda ${t.ronda}` : ''}`).sort(),
            desvios: lista.map((d) => `${d.sku}: ${String(d.final)} ≠ ${d.verdad} (Kepler ${String(d.kepler)}) · ${d.causa}`),
            veredictos: Object.entries(r.veredictos).map(([p, v]) => `${p}: ronda ${v.ronda}, ${v.errores} error(es), ${v.veredicto}`),
            intentos: r.intentos.map((i) => `${i.por} · ${i.que} → ${i.status ?? ''} ${i.codigo ?? 'aceptado'}${i.detalle ? ` (${i.detalle})` : ''}`),
          },
        }
      : {}),
  };
}
