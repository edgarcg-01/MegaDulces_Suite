/**
 * `[ICR.13+13.O2]` Las 8 reglas que nunca se rompen (§4 de la especificación), revisadas sobre la BITÁCORA.
 *
 * ⭐ Leen sólo eventos: no usan el estado interno del modelo. Así sirven igual para el modelo, para lo que
 * registre el sistema real (O4, simulador) y para los scripts de plan B del día 8 (O8), que arman la
 * bitácora con las capturas de la base.
 *
 * ⭐⭐ Regla 7 («se calcula dos veces»): `reconstruir()` vuelve a calcular el número final de cada producto y
 * la exactitud del folio por un camino PROPIO —ni importa `reglas.ts` ni el motor—. Si el modelo (o el
 * sistema) y esta reconstrucción no dan lo mismo, uno de los dos está mal, y el acta no se firma con eso.
 */
import { intervaloWilson } from '@megadulces/platform-core';
import type { Evento, Persona, Sku } from './modelo';

export interface Violacion {
  regla: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  detalle: string;
}

/** D-F2, reescrita aquí a propósito (no se importa de `reglas.ts`): la regla 7 exige otro camino. */
const TOL_PCT = 0.02;
const TOL_MIN = 1;
const META = 0.95;
const igual = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.max(Math.abs(a), Math.abs(b)) * TOL_PCT, TOL_MIN);
const VACIO = '∅';

type TipoTarea = Extract<Evento, { e: 'tarea' }>['tarea']['tipo'];

interface TareaR {
  id: string;
  tipo: TipoTarea;
  sku?: Sku;
  renglon?: string;
  anaquel?: string;
  de?: Persona;
  estado: 'pendiente' | 'tomada' | 'hecha' | 'cancelada';
  dueno?: Persona;
}

interface RenglonR {
  anaquel: string;
  nivel: string;
  sku: Sku;
  capturado: number;
  contadores: Set<Persona>;
  revisado: number | null;
  barrido: boolean;
}

export interface Reconstruccion {
  kepler: Record<Sku, number>;
  anaqueles: Map<string, { niveles: string[]; cerrado: boolean }>;
  renglones: Map<string, RenglonR>;
  tareas: Map<string, TareaR>;
  resueltos: Map<Sku, number>;
  veredictos: Map<Persona, string>;
  finales: Record<Sku, number>;
  exactitud: { medida: boolean; inferior: number | null; universo: number; verificados: number; aciertos: number; revisados: number };
  /** `[ICR.RD1]` Sólo en el flujo de conteo y reconteo de diferencias: los productos que pasaron a Prevención. */
  prevencion?: Sku[];
}

/** Reconstruye el folio desde la bitácora (hasta el evento `hasta`, sin incluirlo). */
export function reconstruir(bitacora: readonly Evento[], hasta = bitacora.length): Reconstruccion {
  const R: Reconstruccion = {
    kepler: {},
    anaqueles: new Map(),
    renglones: new Map(),
    tareas: new Map(),
    resueltos: new Map(),
    veredictos: new Map(),
    finales: {},
    exactitud: { medida: false, inferior: null, universo: 0, verificados: 0, aciertos: 0, revisados: 0 },
  };
  const envios = new Map<string, Extract<Evento, { e: 'enviar' }>>();
  const dirigidoX = new Map<Sku, { x: number; z: number }>();
  /**
   * `[ICR.RD1]` El flujo de conteo y reconteo de diferencias, recalculado aquí por su cuenta: lo que pasó a Prevención
   * vale lo de Kepler (no se mueve) y no cuenta como verificado.
   */
  let flujo = false;
  let cortado = false;
  const enPrevencion = new Set<Sku>();
  /** `[ICR.RD13]` Recontados en una unidad sin equivalencia: se quedan en Prevención aunque llegue otra captura. */
  const sinEquivalencia = new Set<Sku>();
  const sumaDe = (sku: Sku, revisado: boolean) => {
    let t = 0;
    for (const r of R.renglones.values()) if (r.sku === sku) t += revisado ? (r.revisado ?? r.capturado) : r.capturado;
    return t;
  };
  const vivaDiferencia = (sku: Sku) => [...R.tareas.values()].some((t) => t.tipo === 'diferencia' && t.sku === sku && (t.estado === 'pendiente' || t.estado === 'tomada'));
  const aPrevencion = (sku: Sku) => {
    enPrevencion.add(sku);
    R.resueltos.set(sku, R.kepler[sku] ?? 0);
  };
  /** Contado (x), recontado (z) y Kepler (y), sin tercer conteo: si ninguno coincide, a Prevención. */
  const decidirDiferencia = (sku: Sku) => {
    if (sinEquivalencia.has(sku)) return aPrevencion(sku);
    const x = sumaDe(sku, false);
    const z = sumaDe(sku, true);
    const y = R.kepler[sku] ?? 0;
    if (igual(z, x)) R.resueltos.set(sku, x);
    else if (igual(z, y)) R.resueltos.set(sku, y < 0 ? 0 : y);
    else aPrevencion(sku);
  };
  const contadoDe = (sku: Sku) => {
    let t = 0;
    for (const r of R.renglones.values()) if (r.sku === sku) t += r.revisado ?? r.capturado;
    return t;
  };
  for (let i = 0; i < hasta; i++) {
    const ev = bitacora[i];
    switch (ev.e) {
      case 'abrir':
        R.kepler = { ...ev.kepler };
        flujo = ev.flujo_diferencias === 1;
        for (const a of ev.anaqueles) R.anaqueles.set(a.id, { niveles: [...a.niveles], cerrado: false });
        break;
      case 'enviar':
        envios.set(ev.envio, ev);
        break;
      case 'aceptar': {
        const s = envios.get(ev.envio);
        if (!s) break;
        const k = `${s.anaquel}|${s.nivel}|${s.sku}`;
        const r = R.renglones.get(k) ?? { anaquel: s.anaquel, nivel: s.nivel, sku: s.sku, capturado: 0, contadores: new Set<Persona>(), revisado: null, barrido: false };
        r.capturado += s.cantidad;
        r.contadores.add(s.por);
        R.renglones.set(k, r);
        R.resueltos.delete(s.sku);
        dirigidoX.delete(s.sku);
        enPrevencion.delete(s.sku);
        if (sinEquivalencia.has(s.sku)) aPrevencion(s.sku);
        break;
      }
      case 'declarar_vacio':
        R.renglones.set(`${ev.anaquel}|${ev.nivel}|${VACIO}`, { anaquel: ev.anaquel, nivel: ev.nivel, sku: VACIO, capturado: 0, contadores: new Set([ev.por]), revisado: null, barrido: false });
        break;
      case 'cerrar_anaquel': {
        const a = R.anaqueles.get(ev.anaquel);
        if (a) a.cerrado = true;
        break;
      }
      case 'tarea':
        R.tareas.set(ev.tarea.id, { id: ev.tarea.id, tipo: ev.tarea.tipo, sku: ev.tarea.sku, renglon: ev.tarea.renglon, anaquel: ev.tarea.anaquel, de: ev.tarea.de, estado: 'pendiente' });
        break;
      case 'tomar': {
        const t = R.tareas.get(ev.tarea);
        if (t) {
          t.estado = 'tomada';
          t.dueno = ev.por;
        }
        break;
      }
      case 'cancelar_tarea': {
        const t = R.tareas.get(ev.tarea);
        if (t) t.estado = 'cancelada';
        if (t && cortado && t.tipo === 'diferencia' && t.sku) aPrevencion(t.sku);
        break;
      }
      case 'cortar_reconteo':
        cortado = true;
        break;
      case 'recuento': {
        const t = R.tareas.get(ev.tarea);
        if (!t) break;
        t.estado = 'hecha';
        if (t.tipo === 'dirigido' && t.sku) {
          const x = contadoDe(t.sku);
          const y = R.kepler[t.sku] ?? 0;
          dirigidoX.set(t.sku, { x, z: ev.cantidad });
          if (igual(ev.cantidad, x)) R.resueltos.set(t.sku, x);
          else if (igual(ev.cantidad, y)) R.resueltos.set(t.sku, y < 0 ? 0 : y);
        } else if (t.tipo === 'tercer_conteo' && t.sku) {
          const p = dirigidoX.get(t.sku);
          const y = R.kepler[t.sku] ?? 0;
          const c = ev.cantidad;
          if (p && igual(c, p.x)) R.resueltos.set(t.sku, p.x);
          else if (igual(c, y)) R.resueltos.set(t.sku, y < 0 ? 0 : y);
          else if (p && igual(c, p.z)) R.resueltos.set(t.sku, p.z);
          else R.resueltos.set(t.sku, c);
        } else if (t.tipo === 'diferencia' && t.renglon) {
          const r = R.renglones.get(t.renglon);
          if (r) {
            R.exactitud.revisados++;
            if (igual(r.capturado, ev.cantidad)) R.exactitud.aciertos++;
            r.revisado = ev.cantidad;
          }
          if (t.sku && !vivaDiferencia(t.sku)) decidirDiferencia(t.sku);
        } else if (t.renglon) {
          const r = R.renglones.get(t.renglon);
          if (r) r.revisado = ev.cantidad;
          if (t.tipo === 'muestra' && r) {
            R.exactitud.revisados++;
            if (igual(r.capturado, ev.cantidad)) R.exactitud.aciertos++;
          }
        }
        break;
      }
      case 'recuento_sin_equivalencia': {
        // `[ICR.RD13]` Sin número: el producto pasa a Prevención con lo de Kepler y no cuenta para la exactitud.
        const t = R.tareas.get(ev.tarea);
        if (!t) break;
        t.estado = 'hecha';
        if (t.sku) {
          sinEquivalencia.add(t.sku);
          aPrevencion(t.sku);
        }
        break;
      }
      case 'busqueda': {
        const t = R.tareas.get(ev.tarea);
        if (!t) break;
        t.estado = 'hecha';
        if (t.sku) R.resueltos.set(t.sku, ev.encontrado);
        break;
      }
      case 'barrido': {
        const t = R.tareas.get(ev.tarea);
        if (!t || !t.anaquel) break;
        t.estado = 'hecha';
        const anotados = new Set([...R.renglones.values()].filter((r) => r.anaquel === t.anaquel && r.sku !== VACIO).map((r) => r.sku));
        for (const v of ev.vistos) {
          if (anotados.has(v.sku)) continue;
          const k = `${t.anaquel}|${v.nivel}|${v.sku}`;
          const r = R.renglones.get(k) ?? { anaquel: t.anaquel, nivel: v.nivel, sku: v.sku, capturado: 0, contadores: new Set<Persona>(), revisado: null, barrido: true };
          r.revisado = (r.revisado ?? 0) + v.cantidad;
          R.renglones.set(k, r);
          R.resueltos.delete(v.sku);
          dirigidoX.delete(v.sku);
          // `[ICR.13+13.O6.C2]` Sin `anotados.add`: el mismo producto en dos niveles del barrido cuenta en los dos.
        }
        break;
      }
      case 'veredicto':
        R.veredictos.set(ev.persona, ev.veredicto);
        break;
      default:
        break;
    }
  }
  const skus = new Set<Sku>(Object.keys(R.kepler));
  for (const r of R.renglones.values()) if (r.sku !== VACIO) skus.add(r.sku);
  if (flujo) return cerrarFlujo(R, [...skus].sort(), { enPrevencion, sumaDe, vivaDiferencia, aPrevencion });
  let universo = 0;
  let verificados = 0;
  for (const sku of [...skus].sort()) {
    R.finales[sku] = R.resueltos.has(sku) ? R.resueltos.get(sku)! : contadoDe(sku);
    const suyos = [...R.renglones.values()].filter((r) => r.sku === sku);
    if ((R.kepler[sku] ?? 0) <= 0 && contadoDe(sku) === 0 && !R.resueltos.has(sku)) continue;
    universo++;
    if (R.resueltos.has(sku) || (suyos.length > 0 && suyos.every((r) => r.revisado !== null))) verificados++;
  }
  R.exactitud.universo = universo;
  R.exactitud.verificados = verificados;
  const sinVerificar = universo - verificados;
  if (universo > 0 && sinVerificar === 0) {
    R.exactitud.medida = true;
    R.exactitud.inferior = 1;
  } else if (universo > 0) {
    const w = intervaloWilson(R.exactitud.aciertos, R.exactitud.revisados);
    if (w.medido) {
      R.exactitud.medida = true;
      R.exactitud.inferior = (verificados + sinVerificar * w.inferior) / universo;
    }
  }
  return R;
}

/**
 * `[ICR.RD1]` El cierre de la reconstrucción en el flujo de diferencias: lo no encontrado y lo sobrante van a Prevención;
 * lo verificado es lo decidido por dos testigos que coinciden (conteo = Kepler, o el reconteo con uno de los dos). La
 * exactitud se MIDE sin muestra en cuanto todo está contado.
 */
function cerrarFlujo(
  R: Reconstruccion,
  skus: Sku[],
  f: { enPrevencion: Set<Sku>; sumaDe: (sku: Sku, revisado: boolean) => number; vivaDiferencia: (sku: Sku) => boolean; aPrevencion: (sku: Sku) => void },
): Reconstruccion {
  const cerrado = [...R.anaqueles.values()].every((a) => a.cerrado);
  let universo = 0;
  let verificados = 0;
  for (const sku of skus) {
    const y = R.kepler[sku] ?? 0;
    const contado = f.sumaDe(sku, true);
    if (!R.resueltos.has(sku)) {
      if (y <= 0 && contado > 0) f.aPrevencion(sku); // sobrante
      else if (cerrado && y > 0 && contado === 0) f.aPrevencion(sku); // no se encontró
    }
    R.finales[sku] = R.resueltos.has(sku) ? R.resueltos.get(sku)! : contado;
    if (y <= 0 && contado === 0 && !R.resueltos.has(sku)) continue;
    universo++;
    if (f.enPrevencion.has(sku) || f.vivaDiferencia(sku)) continue;
    if (R.resueltos.has(sku) || (contado > 0 && igual(contado, y))) verificados++;
  }
  R.exactitud.universo = universo;
  R.exactitud.verificados = verificados;
  R.exactitud.medida = R.anaqueles.size > 0 && universo > 0 && cerrado;
  R.exactitud.inferior = R.exactitud.medida ? verificados / universo : null;
  R.prevencion = [...f.enPrevencion].sort();
  return R;
}

/**
 * Las 8 reglas. `declarado` es lo que el modelo o el sistema dicen del número final y la exactitud: la regla 7
 * los compara con la reconstrucción.
 */
export function verificarReglas(
  bitacora: readonly Evento[],
  declarado?: { finales?: Record<Sku, number>; exactitud_inferior?: number | null },
): Violacion[] {
  const v: Violacion[] = [];
  const add = (regla: Violacion['regla'], detalle: string) => v.push({ regla, detalle });

  // Estado mínimo para recorrer en orden (dueños, capturas, quién contó, quién vio).
  const enviados = new Map<string, Extract<Evento, { e: 'enviar' }>>();
  const resueltoEnvio = new Map<string, number>();
  const duenoNivel = new Map<string, Persona>();
  const anaquelDe = new Map<string, Persona>();
  const anaquelCerrado = new Set<string>();
  const nivelesDe = new Map<string, string[]>();
  const capturasNivel = new Map<string, number>();
  const nivelCerrado = new Set<string>();
  const contaronSku = new Map<Sku, Set<Persona>>();
  const contaronRenglon = new Map<string, Set<Persona>>();
  const contaronAnaquel = new Map<string, Set<Persona>>();
  const vio = new Set<string>();
  const tareas = new Map<string, Extract<Evento, { e: 'tarea' }>['tarea']>();
  /** `[ICR.13+13.E14]` `tarea|persona` a quien el supervisor (o el capitán) le levantó la regla 5, ANTES de que la hiciera. */
  const autorizadas = new Set<string>();
  const agrega = <K>(m: Map<K, Set<Persona>>, k: K, p: Persona) => {
    const s = m.get(k) ?? new Set<Persona>();
    s.add(p);
    m.set(k, s);
  };

  const revisarQuien = (i: number, por: Persona, tareaId: string, accion: string) => {
    const t = tareas.get(tareaId);
    if (!t) return add(5, `#${i} ${accion} de una tarea que no existe: ${tareaId}`);
    const contaron = t.renglon ? contaronRenglon.get(t.renglon) : t.tipo === 'barrido' ? contaronAnaquel.get(t.anaquel ?? '') : t.sku ? contaronSku.get(t.sku) : undefined;
    // ⭐ `[ICR.13+13.E14]` La regla 5 acepta UNA cosa: la excepción autorizada para esa tarea y esa persona, registrada antes.
    if (contaron?.has(por) && !autorizadas.has(`${tareaId}|${por}`)) add(5, `#${i} ${por} ${accion} ${t.renglon ?? t.sku ?? t.anaquel}, que contó él (${t.tipo})`);
    if (t.sku && t.sku !== VACIO && vio.has(`${por}|${t.sku}`)) add(6, `#${i} ${por} ${accion} ${t.sku} después de ver el teórico (${t.tipo})`);
  };

  bitacora.forEach((ev, i) => {
    switch (ev.e) {
      case 'abrir':
        for (const a of ev.anaqueles) nivelesDe.set(a.id, [...a.niveles]);
        break;
      case 'asignar_anaquel': {
        const actual = anaquelDe.get(ev.anaquel);
        if (anaquelCerrado.has(ev.anaquel)) add(4, `#${i} ${ev.anaquel} se asignó cerrado`);
        else if (actual && actual !== ev.a) add(4, `#${i} ${ev.anaquel} se asignó a ${ev.a} y ya era de ${actual}`);
        anaquelDe.set(ev.anaquel, ev.a);
        for (const n of nivelesDe.get(ev.anaquel) ?? []) {
          const k = `${ev.anaquel}|${n}`;
          const d = duenoNivel.get(k);
          if (d && d !== ev.a && !nivelCerrado.has(k)) add(4, `#${i} el nivel ${k} pasó a ${ev.a} sin que ${d} lo cediera`);
          duenoNivel.set(k, ev.a);
        }
        break;
      }
      case 'ceder_nivel': {
        const k = `${ev.anaquel}|${ev.nivel}`;
        if (duenoNivel.get(k) !== ev.de) add(4, `#${i} ${ev.de} cedió ${k} y no era suyo (era de ${duenoNivel.get(k) ?? 'nadie'})`);
        if (nivelCerrado.has(k)) add(4, `#${i} se cedió ${k} ya cerrado`);
        duenoNivel.set(k, ev.a);
        break;
      }
      case 'enviar':
        enviados.set(ev.envio, ev);
        break;
      case 'aceptar':
      case 'rechazar': {
        const s = enviados.get(ev.envio);
        if (!s) {
          add(1, `#${i} se ${ev.e === 'aceptar' ? 'aceptó' : 'rechazó'} ${ev.envio}, que ningún teléfono mandó`);
          break;
        }
        resueltoEnvio.set(ev.envio, (resueltoEnvio.get(ev.envio) ?? 0) + 1);
        if ((resueltoEnvio.get(ev.envio) ?? 0) > 1) add(1, `#${i} ${ev.envio} se resolvió dos veces`);
        if (ev.e === 'rechazar' && !String(ev.motivo ?? '').trim()) add(1, `#${i} ${ev.envio} se rechazó SIN motivo`);
        if (ev.e === 'aceptar') {
          const k = `${s.anaquel}|${s.nivel}`;
          if (duenoNivel.get(k) !== s.por) add(4, `#${i} se aceptó una captura de ${s.por} en ${k}, que es de ${duenoNivel.get(k) ?? 'nadie'}`);
          if (nivelCerrado.has(k)) add(3, `#${i} se aceptó una captura en ${k}, ya cerrado`);
          capturasNivel.set(k, (capturasNivel.get(k) ?? 0) + 1);
          agrega(contaronSku, s.sku, s.por);
          agrega(contaronRenglon, `${s.anaquel}|${s.nivel}|${s.sku}`, s.por);
          agrega(contaronAnaquel, s.anaquel, s.por);
        }
        break;
      }
      case 'terminar_nivel': {
        const k = `${ev.anaquel}|${ev.nivel}`;
        if (!(capturasNivel.get(k) ?? 0)) add(3, `#${i} ${k} se cerró como contado sin ninguna captura`);
        if (duenoNivel.get(k) !== ev.por) add(4, `#${i} ${ev.por} cerró ${k}, que es de ${duenoNivel.get(k) ?? 'nadie'}`);
        nivelCerrado.add(k);
        break;
      }
      case 'declarar_vacio': {
        const k = `${ev.anaquel}|${ev.nivel}`;
        if (!ev.por || ev.confirmado !== true) add(3, `#${i} ${k} vacío sin persona o sin confirmar`);
        if (capturasNivel.get(k)) add(3, `#${i} ${k} se declaró vacío con ${capturasNivel.get(k)} capturas`);
        if (duenoNivel.get(k) !== ev.por) add(4, `#${i} ${ev.por} declaró vacío ${k}, que es de ${duenoNivel.get(k) ?? 'nadie'}`);
        nivelCerrado.add(k);
        agrega(contaronRenglon, `${ev.anaquel}|${ev.nivel}|${VACIO}`, ev.por);
        agrega(contaronAnaquel, ev.anaquel, ev.por);
        break;
      }
      case 'cerrar_anaquel': {
        const abiertos = (nivelesDe.get(ev.anaquel) ?? []).filter((n) => !nivelCerrado.has(`${ev.anaquel}|${n}`));
        if (abiertos.length) add(3, `#${i} ${ev.anaquel} cerró con niveles sin captura ni vacío: ${abiertos.join(', ')}`);
        const enVuelo = [...enviados.values()].filter((s) => s.anaquel === ev.anaquel && !resueltoEnvio.has(s.envio));
        if (enVuelo.length) add(1, `#${i} ${ev.anaquel} cerró con ${enVuelo.length} capturas enviadas sin respuesta`);
        if (ev.por_subir !== 0) add(1, `#${i} ${ev.anaquel} cerró con ${ev.por_subir} capturas por subir en el teléfono`);
        anaquelCerrado.add(ev.anaquel);
        break;
      }
      case 'cortar_reconteo': {
        // `[ICR.RD3b]` (D33) La hora de corte es DESPUÉS de contar todo: sin anaqueles en el croquis no hay «todo».
        const sinCerrar = [...nivelesDe.keys()].filter((a) => !anaquelCerrado.has(a));
        if (!nivelesDe.size || sinCerrar.length) add(3, `#${i} hora de corte con ${nivelesDe.size ? `anaqueles abiertos: ${sinCerrar.join(', ')}` : 'el croquis vacío'}`);
        break;
      }
      case 'ver_teorico':
        vio.add(`${ev.por}|${ev.sku}`);
        break;
      case 'tarea':
        tareas.set(ev.tarea.id, ev.tarea);
        break;
      case 'excepcion_regla5': {
        // `[ICR.13+13.E14]` Una excepción vale si nombra una tarea que existe, tiene motivo y no se la dio uno a sí mismo.
        if (!tareas.has(ev.tarea)) add(5, `#${i} excepción para una tarea que no existe: ${ev.tarea}`);
        else if (!String(ev.motivo ?? '').trim()) add(5, `#${i} excepción SIN motivo para ${ev.persona} en ${ev.tarea}`);
        else if (ev.por === ev.persona) add(5, `#${i} ${ev.por} se autorizó a sí mismo la excepción de ${ev.tarea}`);
        else autorizadas.add(`${ev.tarea}|${ev.persona}`);
        break;
      }
      case 'tomar':
        revisarQuien(i, ev.por, ev.tarea, 'tomó');
        break;
      case 'recuento':
      case 'recuento_sin_equivalencia':
        revisarQuien(i, ev.por, ev.tarea, 'recontó');
        break;
      case 'busqueda':
        revisarQuien(i, ev.por, ev.tarea, 'buscó');
        break;
      case 'barrido': {
        revisarQuien(i, ev.por, ev.tarea, 'barrió');
        const t = tareas.get(ev.tarea);
        for (const x of ev.vistos) if (vio.has(`${ev.por}|${x.sku}`)) add(6, `#${i} ${ev.por} barrió ${t?.anaquel} y había visto el teórico de ${x.sku}`);
        break;
      }
      case 'firmar':
        revisarFirma(bitacora, i, ev, add);
        break;
      default:
        break;
    }
  });

  // Regla 1 al final: lo enviado de un anaquel CERRADO tiene que estar resuelto.
  for (const s of enviados.values()) {
    if (!resueltoEnvio.has(s.envio) && anaquelCerrado.has(s.anaquel)) add(1, `${s.envio} (${s.por}, ${s.anaquel}) quedó sin aceptar ni rechazar`);
  }

  // Regla 7: dos cálculos, el mismo número.
  if (declarado) {
    const R = reconstruir(bitacora);
    if (declarado.finales) {
      const todos = new Set([...Object.keys(R.finales), ...Object.keys(declarado.finales)]);
      for (const sku of [...todos].sort()) {
        const a = declarado.finales[sku];
        const b = R.finales[sku];
        if (a !== b) add(7, `${sku}: el sistema dice ${a ?? '—'} y el recálculo independiente ${b ?? '—'}`);
      }
    }
    if (declarado.exactitud_inferior !== undefined) {
      const a = declarado.exactitud_inferior;
      const b = R.exactitud.inferior;
      if ((a === null) !== (b === null) || (a !== null && b !== null && Math.abs(a - b) > 1e-9)) add(7, `exactitud: el sistema dice ${a} y el recálculo ${b}`);
    }
  }
  return v;
}

/**
 * ⭐ `[ICR.13+13.E14]` Las excepciones a la regla 5 que registra la bitácora, en orden: quién autorizó, a quién, qué tarea,
 * cuándo y por qué. Es lo que el acta tiene que decir; se lee de los eventos, igual que las reglas.
 */
export function excepcionesDeLaBitacora(bitacora: readonly Evento[]): Extract<Evento, { e: 'excepcion_regla5' }>[] {
  return bitacora.filter((ev): ev is Extract<Evento, { e: 'excepcion_regla5' }> => ev.e === 'excepcion_regla5').map((ev) => ({ ...ev }));
}

/** Regla 8 (y la 2 al firmar): la firma «cumple» sólo con las cinco condiciones medidas y cumplidas. */
function revisarFirma(bitacora: readonly Evento[], i: number, ev: Extract<Evento, { e: 'firmar' }>, add: (r: Violacion['regla'], d: string) => void) {
  const R = reconstruir(bitacora, i);
  if (R.prevencion) return revisarFirmaDelFlujo(R, i, ev, add);
  const vivas = (tipos: string[]) => [...R.tareas.values()].filter((t) => tipos.includes(t.tipo) && (t.estado === 'pendiente' || t.estado === 'tomada'));
  const abiertos = [...R.anaqueles].filter(([, a]) => !a.cerrado).map(([id]) => id);
  const sinDecidir = Object.keys(R.finales).filter((sku) => {
    if (R.resueltos.has(sku)) return false;
    const y = R.kepler[sku] ?? 0;
    const x = R.finales[sku];
    return y <= 0 ? x > 0 : !igual(x, y);
  });
  const contadores = new Set<Persona>();
  for (const r of R.renglones.values()) if (!r.barrido) for (const c of r.contadores) contadores.add(c);
  const sinVeredicto = [...contadores].filter((c) => !R.veredictos.has(c));
  const barridos = [...R.tareas.values()].filter((t) => t.tipo === 'barrido');
  const fallas: string[] = [];
  if (abiertos.length) fallas.push(`1: ${abiertos.length} anaqueles abiertos`);
  if (vivas(['dirigido', 'tercer_conteo', 'busqueda']).length || sinDecidir.length) fallas.push(`2: ${vivas(['dirigido', 'tercer_conteo', 'busqueda']).length} tareas vivas, ${sinDecidir.length} productos sin decidir`);
  if (!R.exactitud.medida) fallas.push('3: exactitud no medida');
  else if ((R.exactitud.inferior ?? 0) < META) fallas.push(`3: exactitud ${(R.exactitud.inferior! * 100).toFixed(1)} % < meta`);
  if (sinVeredicto.length || vivas(['escalamiento', 'recuento_completo', 'anaquel']).length) fallas.push(`4: ${sinVeredicto.length} sin veredicto, ${vivas(['escalamiento', 'recuento_completo', 'anaquel']).length} recuentos de escalados vivos`);
  if (!barridos.length || barridos.some((t) => t.estado !== 'hecha')) fallas.push(`5: barrido ${barridos.filter((t) => t.estado === 'hecha').length} de ${barridos.length}`);
  if (ev.cumple && fallas.length) {
    // ⛔ «Cumple» con algo sin medir o sin cumplir: la regla 8.
    v8(add, i, fallas);
  }
  if (!ev.cumple && !String(ev.forzada_motivo ?? '').trim()) add(8, `#${i} firma forzada SIN motivo`);
  // Regla 2: lo que pasa a cero con Kepler en positivo lo tuvo que buscar o recontar alguien.
  for (const [sku, x] of Object.entries(R.finales)) {
    if ((R.kepler[sku] ?? 0) <= 0 || x !== 0) continue;
    const buscado = [...R.tareas.values()].some((t) => t.sku === sku && t.estado === 'hecha' && (t.tipo === 'busqueda' || t.tipo === 'dirigido' || t.tipo === 'tercer_conteo'));
    if (!buscado) add(2, `#${i} ${sku} pasa a cero (Kepler ${R.kepler[sku]}) sin que nadie lo buscara`);
  }
}

/**
 * `[ICR.RD1]` La firma del flujo de diferencias, recalculada. Lo de Prevención cuenta como decidido (queda con lo de
 * Kepler) y no como verificado. `[ICR.RD14]` La exactitud tiene que estar medida, pero no se le exige ninguna meta.
 */
function revisarFirmaDelFlujo(R: Reconstruccion, i: number, ev: Extract<Evento, { e: 'firmar' }>, add: (r: Violacion['regla'], d: string) => void) {
  const prev = new Set(R.prevencion);
  const vivas = [...R.tareas.values()].filter((t) => t.tipo === 'diferencia' && (t.estado === 'pendiente' || t.estado === 'tomada'));
  const abiertos = [...R.anaqueles].filter(([, a]) => !a.cerrado).map(([id]) => id);
  const sinDecidir = Object.keys(R.finales).filter((sku) => {
    if (R.resueltos.has(sku) || prev.has(sku)) return false;
    const y = R.kepler[sku] ?? 0;
    const x = R.finales[sku];
    return y <= 0 ? x > 0 : x === 0 || !igual(x, y);
  });
  const fallas: string[] = [];
  if (!R.anaqueles.size) fallas.push('1: nadie ha contado');
  if (abiertos.length) fallas.push(`1: ${abiertos.length} anaqueles abiertos`);
  if (vivas.length || sinDecidir.length) fallas.push(`2: ${vivas.length} ubicaciones por recontar, ${sinDecidir.length} productos sin decidir`);
  if (!R.exactitud.medida) fallas.push('3: exactitud no medida');
  if (ev.cumple && fallas.length) v8(add, i, fallas);
  if (!ev.cumple && !String(ev.forzada_motivo ?? '').trim()) add(8, `#${i} firma forzada SIN motivo`);
  // Regla 2: nada con Kepler en positivo pasa a cero sin un reconteo hecho (lo no encontrado va a Prevención con lo de Kepler).
  for (const [sku, x] of Object.entries(R.finales)) {
    if ((R.kepler[sku] ?? 0) <= 0 || x !== 0) continue;
    const recontado = [...R.tareas.values()].some((t) => t.sku === sku && t.estado === 'hecha' && t.tipo === 'diferencia');
    if (!recontado) add(2, `#${i} ${sku} pasa a cero (Kepler ${R.kepler[sku]}) sin que nadie lo recontara`);
  }
}

function v8(add: (r: Violacion['regla'], d: string) => void, i: number, fallas: string[]) {
  add(8, `#${i} el acta dice «cumple» y no: ${fallas.join('; ')}`);
}
