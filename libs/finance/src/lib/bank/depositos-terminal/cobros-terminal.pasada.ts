import type { ResultadoCobroTerminalKepler } from '../../customer-ledger/kepler-cobro-sink.adapter';
import type { CobroProbado } from './detector';

/**
 * `[CB.103.1]` — **Las reglas de la pasada que escribe los cobros de terminal, puras.** Qué depósitos intenta una
 * pasada, cuáles retoma, y qué deja cada resultado del escritor en la bitácora (`finance.bank_terminal_kepler_writes`).
 * El servicio (`cobros-terminal-kepler.service.ts`) lee, llama al escritor y guarda lo que esto decide. Hermano de
 * `traspasos-kepler.pasada.ts` (`[CB.96]`), con la misma forma.
 *
 * ── Qué se intenta ───────────────────────────────────────────────────────────────────────────────────────────
 * Un depósito cuyo día de venta probaron juntos el banco y el arqueo (`[CB.102]`, `CobroProbado`), de una sucursal con
 * la escritura ENCENDIDA, con día de venta dentro del rango de la pasada, y que la bitácora deja retomar.
 *
 * ── Qué se retoma ────────────────────────────────────────────────────────────────────────────────────────────
 *  · `escrito` y `cedido` nunca: Kepler ya tiene el cobro (el de la Suite, o el de la tienda);
 *  · `rechazado` reintentable hasta `MAX_INTENTOS`, cuando llega su `next_at` (espera creciente: lo que rechazó Kepler
 *    pudo ser pasajero); un rechazo NO reintentable (el corte cancelado, otra referencia) no se retoma solo;
 *  · `en_duda` y `apagado` siempre: el escritor busca la referencia del depósito antes de escribir;
 *  · `escribiendo` que lleva más de `MINUTOS_ESCRIBIENDO` sin cambiar: el proceso murió a media escritura → como `en_duda`.
 */

export const MAX_INTENTOS = 5;
export const MINUTOS_ESCRIBIENDO = 10;
/** Primera espera tras un rechazo reintentable; se duplica en cada intento, hasta `ESPERA_MAXIMA_MIN`. */
export const ESPERA_INICIAL_MIN = 15;
export const ESPERA_MAXIMA_MIN = 6 * 60;
/** La versión del detector que queda congelada con la evidencia. */
export const VERSION_DETECTOR = 'CB.102';

export type EstadoCobroTerminal = 'escribiendo' | 'escrito' | 'cedido' | 'rechazado' | 'en_duda' | 'apagado';
export const ESTADOS_COBRO_TERMINAL: readonly EstadoCobroTerminal[] = ['escribiendo', 'escrito', 'cedido', 'rechazado', 'en_duda', 'apagado'];

/** Lo que la pasada necesita de un renglón de la bitácora. */
export interface FilaBitacoraCobroTerminal {
  statement_line_id: string;
  status: EstadoCobroTerminal;
  attempts: number;
  kepler_branch: string;
  kepler_folio: string | null;
  /** ISO, o `null` si no se retoma solo. */
  next_at: string | null;
  /** ISO. */
  updated_at: string;
}

const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;

/** ¿Este renglón de la bitácora se puede (re)intentar ahora? Sin renglón: sí. */
export function retomable(b: FilaBitacoraCobroTerminal | undefined, ahora: string): boolean {
  if (!b) return true;
  switch (b.status) {
    case 'escrito': case 'cedido': return false;
    case 'escribiendo': return minutosEntre(b.updated_at, ahora) > MINUTOS_ESCRIBIENDO;
    case 'rechazado': return b.attempts < MAX_INTENTOS && b.next_at !== null && Date.parse(b.next_at) <= Date.parse(ahora);
    default: return true; // en_duda, apagado
  }
}

/**
 * Los cobros que esta pasada intenta, del depósito más viejo al más nuevo. `encendidas` = las sucursales con la
 * escritura encendida y configurada (el escritor lo vuelve a revisar). `desde` = el primer día de venta que se escribe.
 */
export function candidatosDeLaPasada(
  cobros: readonly CobroProbado[], bitacora: ReadonlyMap<string, FilaBitacoraCobroTerminal>, encendidas: ReadonlySet<string>,
  desde: string, ahora: string,
): CobroProbado[] {
  return cobros
    .filter((c) => c.diaVenta >= desde && encendidas.has(c.sucursal) && retomable(bitacora.get(c.deposito.id), ahora))
    .sort((a, b) => (a.deposito.fecha < b.deposito.fecha ? -1 : a.deposito.fecha > b.deposito.fecha ? 1 : 0) || (a.deposito.id < b.deposito.id ? -1 : 1));
}

/** Los `U-A-5` que la bitácora dice que escribió la Suite, como `sucursal|folio` (para `entradaDelDetector`). */
export function foliosDeLaSuite(bitacora: Iterable<FilaBitacoraCobroTerminal>): Set<string> {
  const s = new Set<string>();
  for (const b of bitacora) if (b.status === 'escrito' && b.kepler_folio) s.add(`${b.kepler_branch}|${b.kepler_folio}`);
  return s;
}

/** La espera antes del siguiente intento de un rechazo reintentable. `intentos` = los ya hechos (≥ 1). */
export function siguienteIntento(ahora: string, intentos: number): string {
  const min = Math.min(ESPERA_INICIAL_MIN * 2 ** Math.max(0, intentos - 1), ESPERA_MAXIMA_MIN);
  return new Date(Date.parse(ahora) + min * 60_000).toISOString();
}

/**
 * Lo que cambia en la bitácora con el resultado del escritor. `intentos` = los hechos, contando éste.
 * ⛔ Un `COMMIT` que falló es `en_duda`, no `rechazado`: Kepler pudo haberlo guardado, y sólo releer la referencia lo dice.
 */
export function camposDelResultado(r: ResultadoCobroTerminalKepler, ahora: string, intentos: number): Record<string, unknown> {
  switch (r.estado) {
    case 'escrito':
      return { status: 'escrito', kepler_folio: r.kepler.folio, kepler_poliza: r.kepler.poliza, kepler_poliza_table: r.kepler.tablaPoliza,
        written_at: ahora, next_at: null, note: null };
    case 'ya_estaba':
      return { status: 'escrito', kepler_folio: r.folio, next_at: null,
        note: 'Ya lo había escrito la Suite: se encontró su referencia en Kepler' };
    case 'cede':
      return { status: 'cedido', kepler_folio: r.folio, next_at: null, note: r.motivo };
    case 'apagado':
      return { status: 'apagado', next_at: null, note: `Escritura apagada: ${r.motivo}` };
    case 'rechazado':
      if (/COMMIT en duda/i.test(r.motivo)) return { status: 'en_duda', next_at: null, note: r.motivo };
      return { status: 'rechazado', note: r.motivo,
        next_at: r.reintentable && intentos < MAX_INTENTOS ? siguienteIntento(ahora, intentos) : null };
  }
}

/** La evidencia congelada: con qué se decidió escribir, igual aunque el banco o el detector cambien después. */
export function evidenciaCongelada(c: CobroProbado, claveKepler: string, ahora: string): Record<string, unknown> {
  return {
    version: VERSION_DETECTOR,
    detectado_en: ahora,
    sucursal: c.sucursal,
    dia_venta: c.diaVenta,
    deposito: { id: c.deposito.id, cuenta: c.deposito.cuenta, clave_kepler: claveKepler, fecha: c.deposito.fecha,
      importe: c.deposito.importe, terminal: c.deposito.terminal, clase: c.deposito.clase },
    aplicaciones: c.aplicaciones.map((a) => ({ corte: a.corte, referencia: a.referencia, importe: a.importe })),
    // [CB.102.3] Sin la llave, el día lo probó la combinación banco–POS (como todo lo escrito antes de esta regla).
    ...(c.prueba === 'calendario' ? { prueba: 'calendario' } : {}),
  };
}
