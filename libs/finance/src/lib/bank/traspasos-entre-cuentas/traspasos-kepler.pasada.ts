import type { EstadoEscrituraTraspaso, TraspasoDetectado } from '@megadulces/contracts';

import type { ResultadoTraspasoKepler } from './kepler-traspaso-sink.adapter';

/**
 * `[CB.96]` — **Las reglas de la pasada automática, puras.** Qué traspasos escribe una pasada, en qué orden, con qué
 * folios conocidos, y qué estado deja cada resultado en la bitácora (`finance.bank_transfer_kepler_writes`). El servicio
 * (`traspasos-kepler.service.ts`) sólo lee, llama al escritor y guarda lo que esto decide.
 *
 * ── Qué se escribe (DTR1, Francisco 2026-12-01: «se escriba sola») ─────────────────────────────────────────────
 *  · `falta_en_kepler` — la evidencia alcanza (`alcanzaParaEscribir`): se escribe sin que nadie lo apriete;
 *  · `por_confirmar` con la confirmación de una persona en la bitácora (`confirmado`, `confirmed_by`).
 * Nunca: `en_kepler`, `kepler_con_otra_cuenta` (se corrige en Kepler), `cuenta_sin_kepler`.
 *
 * ── Qué se reintenta ─────────────────────────────────────────────────────────────────────────────────────────
 *  · `rechazado` hasta `MAX_INTENTOS`: lo que rechazó Kepler pudo ser pasajero (sin conexión, la tabla del mes);
 *  · `en_duda` y `apagado` siempre: el escritor busca la marca antes de escribir, así que reintentar es seguro;
 *  · `escribiendo` que lleva más de `MINUTOS_ESCRIBIENDO` sin cambiar: el proceso murió a media escritura → como `en_duda`.
 * `escrito` y `ligado` no se tocan más.
 */

export const MAX_INTENTOS = 5;
export const MINUTOS_ESCRIBIENDO = 10;
/** La versión del detector que queda congelada con la evidencia: si cambia la regla, se sabe con cuál se escribió. */
export const VERSION_DETECTOR = 'CB.99';

/** Lo que la pasada necesita de un renglón de la bitácora. */
export interface FilaBitacoraTraspaso {
  pair_key: string;
  status: EstadoEscrituraTraspaso;
  confirmed_by: string | null;
  /** Quién confirmó, por su nombre de usuario (puede no traer id). */
  confirmed_by_name: string | null;
  /** ISO. Una persona confirmó: con esto basta (no con el id, que un usuario de sistema no trae). */
  confirmed_at: string | null;
  attempts: number;
  kepler_folio: string | null;
  /** ISO. */
  updated_at: string;
}

export interface CandidatoDePasada {
  traspaso: TraspasoDetectado;
  confirmadoPor: string | null;
}

const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;

/** ¿Este renglón de la bitácora se puede (re)intentar ahora? */
export function retomable(b: FilaBitacoraTraspaso | undefined, ahora: string): boolean {
  if (!b) return true;
  switch (b.status) {
    case 'escrito': case 'ligado': return false;
    case 'escribiendo': return minutosEntre(b.updated_at, ahora) > MINUTOS_ESCRIBIENDO;
    case 'rechazado': return b.attempts < MAX_INTENTOS;
    default: return true; // confirmado, en_duda, apagado
  }
}

/** Los traspasos que esta pasada intenta escribir, del más viejo al más nuevo. */
export function candidatosDeLaPasada(traspasos: readonly TraspasoDetectado[], bitacora: ReadonlyMap<string, FilaBitacoraTraspaso>,
  ahora: string): CandidatoDePasada[] {
  const out: CandidatoDePasada[] = [];
  for (const t of [...traspasos].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0) || (a.clave < b.clave ? -1 : 1))) {
    const b = bitacora.get(t.clave);
    if (!retomable(b, ahora)) continue;
    const quien = b?.confirmed_at ? (b.confirmed_by_name || b.confirmed_by || 'confirmado') : null;
    if (t.estado === 'falta_en_kepler') out.push({ traspaso: t, confirmadoPor: quien });
    else if (t.estado === 'por_confirmar' && quien) out.push({ traspaso: t, confirmadoPor: quien });
  }
  return out;
}

/**
 * Los folios de `N-A-26` que ya tienen dueño: los que el detector ligó y los que la bitácora tiene escritos o ligados.
 * El escritor no los toma como «lo tecleó alguien» para otro traspaso.
 */
export function foliosConocidos(traspasos: readonly TraspasoDetectado[], bitacora: Iterable<FilaBitacoraTraspaso>): Set<string> {
  const s = new Set<string>();
  for (const t of traspasos) if (t.kepler?.folio) s.add(t.kepler.folio);
  for (const b of bitacora) if ((b.status === 'escrito' || b.status === 'ligado') && b.kepler_folio) s.add(b.kepler_folio);
  return s;
}

/** Lo que cambia en la bitácora con el resultado del escritor. `previo` = el estado con el que se reclamó. */
export function camposDelResultado(r: ResultadoTraspasoKepler, previo: EstadoEscrituraTraspaso | null, ahora: string): Record<string, unknown> {
  switch (r.estado) {
    case 'escrito':
      return { status: 'escrito', kepler_folio: r.folio, kepler_poliza: r.poliza, kepler_poliza_table: r.tablaPoliza,
        kepler_marker: r.marca, written_at: ahora, note: null };
    case 'ya_estaba':
      return r.como === 'marca'
        ? { status: 'escrito', kepler_folio: r.folio, note: 'Ya lo había escrito la Suite (se encontró su marca en Kepler)' }
        : { status: 'ligado', kepler_folio: r.folio, note: `Kepler ya lo tenía (folio ${r.folio}): se ligó, no se escribió` };
    case 'apagado':
      // Una confirmación no se pierde porque la escritura esté apagada.
      return { status: previo === 'confirmado' ? 'confirmado' : 'apagado', note: `Escritura apagada: ${r.motivo}` };
    case 'en_duda':
      return { status: 'en_duda', note: r.motivo };
    case 'rechazado':
      return { status: 'rechazado', note: r.motivo };
  }
}

/** La evidencia congelada: lo que dice el PDF de soporte, siempre igual aunque el banco o el detector cambien después. */
export function evidenciaCongelada(t: TraspasoDetectado, ahora: string): Record<string, unknown> {
  return {
    version: VERSION_DETECTOR,
    detectado_en: ahora,
    clave: t.clave,
    fecha: t.fecha,
    importe: t.importe,
    dias: t.dias,
    evidencia: t.evidencia,
    evidencias: t.evidencias,
    llave: t.llave,
    fuente: t.fuente,
    estado_al_detectar: t.estado,
    origen: t.origen,
    destino: t.destino,
  };
}
