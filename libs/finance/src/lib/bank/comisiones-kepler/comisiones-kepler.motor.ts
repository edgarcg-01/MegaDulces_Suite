/**
 * `[CB.62.41]` **El latido del motor que escribe las comisiones solo.**
 *
 * ⛔⛔ **Por qué existe esta pieza.** Hasta hoy la pantalla de Comisiones ofrecía un botón
 * «Generar en Kepler», y ese botón corría el MISMO `generar()` que el oyente de la conciliación
 * ya corre con cada descarga del banco. Apretarlo no agregaba nada: era una promesa falsa.
 * Al retirarlo (D6, Edgar 2026-12-07: *«que todo sea 100 % automático»*) la pantalla se queda
 * sin decir **quién hace el trabajo**, y una pantalla que no dice eso se lee como abandonada.
 * Lo que la reemplaza es esto: cuándo corrió el motor por última vez y qué publicó.
 *
 * ⭐ **Y hace falta la NOTA, no sólo el estado.** `latirCron` marca `status='ok'` cuando el job
 * pasa `ceroEsOk`, así que un `ok` con `rows_affected = 0` **no distingue** «no había nada que
 * escribir» de «había 13 y ninguno se pudo». Medido en prod el 2026-12-07 10:01: los dos
 * trabajos dicen `ok` con 0 filas, y lo único que separa los dos casos es la nota
 * (`0/13 escritos · apagado: …` contra un cero limpio). Publicar el estado sin la nota sería
 * justo el rótulo que miente que la Ley 0 prohíbe.
 *
 * ⬜ **Deuda con nombre (ADR-056):** `leerLatido` es genérico —cualquier pantalla que quiera
 * mostrar el latido de su carril lo necesita igual— y su casa natural es
 * `libs/platform-core/src/lib/provenance/freshness.ts`, al lado de `laneAt`, que hoy sólo
 * devuelve la fecha. No sube ahí todavía **a propósito**: eso toca el barril compartido de
 * platform-core, y un commit con pathspec sobre un barril se lleva exports de otras sesiones.
 * Sube cuando haya un segundo consumidor que lo pida.
 */

/** Los dos trabajos del motor, tal como los escribe `bank-recon-aviso.service.ts`. */
export const JOB_ESCRIBIR = 'comisiones_kepler_auto';
export const JOB_TERMINAR = 'comisiones_terminar_finanzas_auto';

/** Lo que se sabe de la última corrida de UN trabajo del motor. */
export interface LatidoDelMotor {
  /**
   * ⛔ `false` significa **nunca corrió** (o no se pudo leer el latido), que NO es lo mismo que
   * «corrió y no escribió». Quien lo pinte tiene que decir las dos cosas distinto.
   */
  medido: boolean;
  /** Cuándo arrancó la última corrida, en ISO. `null` si no se midió. */
  ultima: string | null;
  /** `false` si esa corrida terminó mal. */
  ok: boolean;
  /** Cuántas filas escribió. Cero es un resultado legítimo: lo explica la nota. */
  escritos: number;
  /** Lo que el motor publicó de esa corrida. `null` si no dejó nota. */
  nota: string | null;
  /** El error de esa corrida, si lo hubo. */
  error: string | null;
}

/** El latido de los dos trabajos: el que escribe los días y el que termina los gastos de Finanzas. */
export interface MotorDeComisiones {
  escribir: LatidoDelMotor;
  terminar: LatidoDelMotor;
}

/** El renglón de `analytics.cron_runs`, con lo poco que esta pieza necesita. */
export interface FilaDeLatido {
  last_start?: string | Date | null;
  status?: string | null;
  rows_affected?: number | string | null;
  note?: string | null;
  error?: string | null;
}

/** Lo que se devuelve cuando no hay latido: NO MEDIDO, nunca un cero que parezca una corrida. */
export const SIN_LATIDO: LatidoDelMotor = { medido: false, ultima: null, ok: false, escritos: 0, nota: null, error: null };

/**
 * La pieza pura: un renglón de `cron_runs` se vuelve el latido que lee la pantalla.
 *
 * ⛔ Sin renglón NO se inventa una corrida en cero: se devuelve `medido: false`.
 */
export function latidoDeFila(f: FilaDeLatido | null | undefined): LatidoDelMotor {
  if (!f) return SIN_LATIDO;
  const ultima = f.last_start instanceof Date ? f.last_start.toISOString() : (f.last_start ?? null);
  if (!ultima) return SIN_LATIDO;
  const n = Number(f.rows_affected ?? 0);
  return {
    medido: true,
    ultima: String(ultima),
    ok: String(f.status ?? '').trim() === 'ok',
    escritos: Number.isFinite(n) ? n : 0,
    nota: f.note ?? null,
    error: f.error ?? null,
  };
}

/**
 * Lee el latido de los dos trabajos.
 *
 * ⛔ **No puede tumbar la propuesta.** Es procedencia: si la tabla no está, falta un `GRANT` o la
 * consulta revienta, se devuelve NO MEDIDO y la pantalla lo dice. Una consulta que viene a
 * describir no puede matar al reporte que describe.
 */
export async function leerMotor(trx: unknown, tenantId: string): Promise<MotorDeComisiones> {
  try {
    const q = trx as { raw: (sql: string, b: unknown[]) => Promise<{ rows?: FilaDeLatido[] }> };
    const r = await q.raw(
      `SELECT job_key, last_start, status, rows_affected, note, error
         FROM analytics.cron_runs
        WHERE tenant_id = ? AND job_key = ANY(?)`,
      [tenantId, [JOB_ESCRIBIR, JOB_TERMINAR]],
    );
    const filas = (r?.rows ?? []) as (FilaDeLatido & { job_key?: string })[];
    const de = (k: string) => latidoDeFila(filas.find((x) => String(x.job_key ?? '').trim() === k));
    return { escribir: de(JOB_ESCRIBIR), terminar: de(JOB_TERMINAR) };
  } catch {
    return { escribir: SIN_LATIDO, terminar: SIN_LATIDO };
  }
}
