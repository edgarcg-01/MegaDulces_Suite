/**
 * `[ICR.13+13.O6.C1]` La repetición: el folio 13+13 reconstruido con lo que YA pasó.
 *
 * ⭐ El modelo es el motor y la base es su bitácora. Cada acción del piso que importa al 13+13 (cerrar un
 * anaquel, terminar un contador, tomar o hacer un recuento) reconstruye el folio desde cero con estas
 * entradas, y lo que el modelo pide —tareas vivas, la pausa— se compara contra lo que la base tiene
 * (`reconciliador.ts`). Así hay UNA sola implementación de las reglas (ADR-056): la del modelo.
 *
 * Dos clases de entrada, a propósito:
 *  · HECHOS del conteo (captura, vacío, cierre, término): se aplican sin volver a vigilarlos —eso lo hizo
 *    el servicio del conteo y lo revisan las 8 reglas sobre la base (O8)—.
 *  · ACCIONES de recuento (tomar, recontar, buscar, barrer, ver el teórico): pasan por los comandos del
 *    modelo, que son la compuerta. Cada una nombra su tarea por la llave de contenido (`llaveDeTarea`),
 *    porque los ids del modelo (T1, T2…) y los de la base (uuid) no son los mismos.
 *
 * ⛔ Nada se calla: lo que el modelo no acepta queda en `inconsistencias`, con el motivo y la entrada.
 * Una entrada inconsistente NO se aplica (el modelo sigue en un estado que la especificación permite).
 *
 * Puro: sin base. Se prueba repitiendo la bitácora del simulador y exigiendo el mismo folio.
 */
import { Folio1313, Rechazo, llaveDeTarea, type ConfiguracionFolio, type Evento, type Persona, type Sku, type Tarea } from './modelo';

export type Entrada =
  | { k: 'captura'; en: number; envio: string; por: Persona; anaquel: string; nivel: string; sku: Sku; cantidad: number }
  | { k: 'vacio'; en: number; por: Persona; anaquel: string; nivel: string }
  | { k: 'cierre'; en: number; por: Persona; anaquel: string }
  | { k: 'termino'; en: number; persona: Persona }
  | { k: 'ver_teorico'; en: number; por: Persona; sku: Sku }
  /** `ref` = el id de la tarea afuera (en la base, su uuid). La llave dice CUÁL tarea del modelo es. */
  | { k: 'tomar'; en: number; ref: string; llave: string; por: Persona }
  | { k: 'recuento'; en: number; ref: string; por: Persona; cantidad: number }
  /** `[ICR.RD13]` Un reconteo de diferencias en una unidad sin equivalencia: sin número, el producto pasa a Prevención. */
  | { k: 'recuento_sin_equivalencia'; en: number; ref: string; por: Persona; unidad: string }
  | { k: 'busqueda'; en: number; ref: string; por: Persona; encontrado: number }
  | { k: 'barrido'; en: number; ref: string; por: Persona; vistos: { nivel: string; sku: Sku; cantidad: number }[] }
  /** `[ICR.13+13.RC]` El supervisor `por` ordenó recontar todo lo de `persona` (contó poco). Pasa por el comando: el modelo es la compuerta. */
  | { k: 'ordenar_recuento'; en: number; persona: Persona; por: Persona }
  /**
   * ⭐ `[ICR.13+13.E14]` El supervisor (o el capitán) `por` levantó la regla 5 de la tarea `ref` para `persona`. Entra como
   * HECHO (`hechoExcepcion`): si había alguien más lo midió el servidor al autorizarla, con los papeles de ese momento.
   */
  | { k: 'excepcion'; en: number; ref: string; llave: string; persona: Persona; por: Persona; motivo: string }
  /** `[ICR.RD1]` (D33) El supervisor (o el capitán) `por` cortó el reconteo de diferencias. Entra como HECHO. */
  | { k: 'corte'; en: number; por: Persona };

export interface Inconsistencia {
  entrada: Entrada;
  codigo: string;
  motivo: string;
}

export interface Repeticion {
  folio: Folio1313;
  inconsistencias: Inconsistencia[];
  /** ref de afuera → id de la tarea en el modelo. */
  tareaDe: Map<string, string>;
}

/** Repite las entradas EN ORDEN sobre un folio nuevo. */
export function repetir(cfg: ConfiguracionFolio, entradas: readonly Entrada[]): Repeticion {
  const folio = new Folio1313(cfg);
  const inconsistencias: Inconsistencia[] = [];
  const tareaDe = new Map<string, string>();
  const delModelo = (e: { ref: string }): string => {
    const id = tareaDe.get(e.ref);
    if (!id) throw new Rechazo('TAREA_SIN_TOMAR', `${e.ref}: no se repitió su «tomar» (o fue inconsistente)`);
    return id;
  };
  for (const e of entradas) {
    try {
      switch (e.k) {
        case 'captura':
          folio.hechoCaptura(e.envio, e.por, { anaquel: e.anaquel, nivel: e.nivel, sku: e.sku, cantidad: e.cantidad });
          break;
        case 'vacio':
          folio.hechoVacio(e.por, e.anaquel, e.nivel);
          break;
        case 'cierre':
          folio.hechoCierre(e.por, e.anaquel, e.en);
          break;
        case 'termino':
          folio.hechoTermino(e.persona, e.en);
          break;
        case 'ver_teorico':
          folio.verTeorico(e.por, e.sku);
          break;
        case 'tomar': {
          const t = folio.tareaVivaPorLlave(e.llave);
          if (!t) throw new Rechazo('TAREA_QUE_EL_MODELO_NO_PIDE', `${e.ref} (${e.llave}): el modelo no tiene esa tarea viva`);
          folio.tomar(e.por, t.id);
          tareaDe.set(e.ref, t.id);
          break;
        }
        case 'recuento':
          folio.recontar(e.por, delModelo(e), e.cantidad, e.en);
          break;
        case 'recuento_sin_equivalencia':
          folio.recontarSinEquivalencia(e.por, delModelo(e), e.unidad, e.en);
          break;
        case 'busqueda':
          folio.buscar(e.por, delModelo(e), e.encontrado);
          break;
        case 'barrido':
          folio.barrer(e.por, delModelo(e), e.vistos);
          break;
        case 'ordenar_recuento':
          folio.ordenarRecuentoCompleto(e.persona, e.por, e.en);
          break;
        case 'excepcion': {
          const t = folio.tareaVivaPorLlave(e.llave);
          if (!t) throw new Rechazo('TAREA_QUE_EL_MODELO_NO_PIDE', `${e.ref} (${e.llave}): el modelo no tiene esa tarea viva para su excepción`);
          folio.hechoExcepcion(t.id, e.persona, e.por, e.motivo, e.en);
          break;
        }
        case 'corte':
          folio.hechoCorte(e.por, e.en);
          break;
      }
    } catch (err) {
      if (!(err instanceof Rechazo)) throw err;
      inconsistencias.push({ entrada: e, codigo: err.codigo, motivo: err.message });
    }
  }
  return { folio, inconsistencias, tareaDe };
}

/**
 * Las entradas que produjo un folio del PISO (el simulador): su bitácora, sin lo que el modelo deriva solo
 * (tareas, veredictos, cancelaciones, alto temprano) ni la propiedad de anaqueles y niveles (la repetición no
 * la vigila). `ref` = el id de la tarea en ESE folio. Para probar que repetir da el mismo folio.
 */
export function entradasDeLaBitacora(bitacora: readonly Evento[]): Entrada[] {
  const enviados = new Map<string, Extract<Evento, { e: 'enviar' }>>();
  const llaves = new Map<string, string>();
  const out: Entrada[] = [];
  let en = 0;
  for (const ev of bitacora) {
    switch (ev.e) {
      case 'asignar_anaquel':
      case 'ceder_nivel':
      case 'cerrar_anaquel':
        en = ev.en;
        if (ev.e === 'cerrar_anaquel') out.push({ k: 'cierre', en, por: ev.por, anaquel: ev.anaquel });
        break;
      case 'enviar':
        enviados.set(ev.envio, ev);
        break;
      case 'aceptar': {
        const s = enviados.get(ev.envio)!;
        out.push({ k: 'captura', en, envio: ev.envio, por: s.por, anaquel: s.anaquel, nivel: s.nivel, sku: s.sku, cantidad: s.cantidad });
        break;
      }
      case 'declarar_vacio':
        out.push({ k: 'vacio', en, por: ev.por, anaquel: ev.anaquel, nivel: ev.nivel });
        break;
      case 'terminar_trabajo':
        en = ev.en;
        out.push({ k: 'termino', en, persona: ev.persona });
        break;
      case 'ver_teorico':
        out.push({ k: 'ver_teorico', en, por: ev.por, sku: ev.sku });
        break;
      case 'tarea':
        llaves.set(ev.tarea.id, llaveDeTarea(ev.tarea));
        break;
      case 'tomar':
        out.push({ k: 'tomar', en, ref: ev.tarea, llave: llaves.get(ev.tarea)!, por: ev.por });
        break;
      case 'recuento':
        out.push({ k: 'recuento', en, ref: ev.tarea, por: ev.por, cantidad: ev.cantidad });
        break;
      case 'recuento_sin_equivalencia':
        out.push({ k: 'recuento_sin_equivalencia', en: ev.en, ref: ev.tarea, por: ev.por, unidad: ev.unidad });
        break;
      case 'busqueda':
        out.push({ k: 'busqueda', en, ref: ev.tarea, por: ev.por, encontrado: ev.encontrado });
        break;
      case 'barrido':
        out.push({ k: 'barrido', en, ref: ev.tarea, por: ev.por, vistos: ev.vistos.map((v) => ({ ...v })) });
        break;
      case 'ordenar_recuento_completo':
        out.push({ k: 'ordenar_recuento', en: ev.en, persona: ev.persona, por: ev.por });
        break;
      case 'excepcion_regla5':
        out.push({ k: 'excepcion', en: ev.en, ref: ev.tarea, llave: llaves.get(ev.tarea)!, persona: ev.persona, por: ev.por, motivo: ev.motivo });
        break;
      case 'cortar_reconteo':
        out.push({ k: 'corte', en: ev.en, por: ev.por });
        break;
      default:
        break;
    }
  }
  return out;
}

/** El estado de cada tarea por su llave (el modelo puede tener varias con la misma llave a lo largo del folio). */
export function tareasPorLlave(tareas: readonly Tarea[]): string[] {
  return tareas
    .map((t) => `${llaveDeTarea(t)}|${t.estado}|${t.ronda ?? ''}|${t.de ?? ''}|${[...t.excluidos].sort().join('+')}${t.autorizados?.length ? `|autorizados:${[...t.autorizados].sort().join('+')}` : ''}`)
    .sort();
}
