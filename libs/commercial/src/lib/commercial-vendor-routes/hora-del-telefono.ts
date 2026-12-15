import { BadRequestException } from '@nestjs/common';

/**
 * `[VTK.31]` La hora REAL de una visita que el teléfono guardó sin señal y sube después.
 *
 * Hasta el 2026-11-23 la llegada (`check-in`) y el cierre (`visits/finish`) se fechaban con `now()` del
 * servidor. Una visita de las 10:00 subida a las 15:00 quedaba a las 15:00, y subida al día siguiente
 * caía en OTRO día: el monitoreo del supervisor, Horus y el motor vecinal leen el día de `visited_at`, así
 * que el día real quedaba como «no pasó» — una falta falsa contra el vendedor.
 *
 * Reglas:
 *  - Sin hora del teléfono → `null`: el servidor usa `now()`, exactamente como antes (apps viejas).
 *  - Una hora que no se entiende, del futuro (más de `ADELANTO_MAX_MS`, por relojes desfasados) o de
 *    hace más de `ATRASO_MAX_MS` → 400. Un teléfono que guarda una visita tres días no la sube como de hoy.
 *  - La MISMA hora exacta en un reintento identifica a la misma visita: reintentar no duplica (sin
 *    columna nueva ni migración).
 */
export const ATRASO_MAX_MS = 72 * 60 * 60_000;
export const ADELANTO_MAX_MS = 2 * 60_000;

export function horaDelTelefono(valor: unknown, ahora: Date, campo = 'visited_at'): Date | null {
  if (valor == null || valor === '') return null;
  const d = new Date(String(valor));
  if (!Number.isFinite(d.getTime())) throw new BadRequestException(`${campo} inválido`);
  if (d.getTime() > ahora.getTime() + ADELANTO_MAX_MS) throw new BadRequestException(`${campo} está en el futuro`);
  if (d.getTime() < ahora.getTime() - ATRASO_MAX_MS) throw new BadRequestException(`${campo} tiene más de 72 h`);
  return d;
}

/** El día MX de una hora dada (o de `now()` si no hay), en SQL con su binding. */
export function diaMxSql(columna: string, hora: Date | null): { sql: string; bindings: string[] } {
  return hora
    ? {
        sql: `(${columna} AT TIME ZONE 'America/Mexico_City')::date = (?::timestamptz AT TIME ZONE 'America/Mexico_City')::date`,
        bindings: [hora.toISOString()],
      }
    : {
        sql: `(${columna} AT TIME ZONE 'America/Mexico_City')::date = (now() AT TIME ZONE 'America/Mexico_City')::date`,
        bindings: [],
      };
}
