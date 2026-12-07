/**
 * `[ICR.PB.2]` — **La bodega (o cualquier tipo de ubicación) reservada a personas con nombre.**
 * Anexo: `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3b, pieza A.
 *
 * El capitán le reserva a un contador uno o más tipos de ubicación para el inventario
 * (`warehouse_bins.inventory_class`: `bodega`, `anden`, `danado`…), guardados en su fila de
 * `inventory_count_assignments.reserved_classes`. Desde ahí:
 *
 *  - un anaquel con **algún nivel activo** de un tipo reservado sólo se le entrega a quien lo tiene
 *    reservado (`condicionDeReserva`), en la cola y en la ayuda por niveles;
 *  - a quien tiene una reserva se le entregan **primero** los anaqueles de su reserva (`primeroLoReservado`).
 *
 * ⛔ Un anaquel cuenta como reservado si **cualquiera** de sus niveles activos es de un tipo reservado: un anaquel
 * mixto (piso abajo, bodega arriba) lo cuenta la gente de la bodega. Así nunca cae en quien no está capacitado.
 *
 * ⭐ Sin reservas en el folio la cola no cambia en nada: las dos funciones devuelven `true` / `0` sin bindings.
 * Sin la columna (migración `20261207103703` sin aplicar) o sin `inventory_class`, tampoco: `medida: false`.
 */
import type { Knex } from 'knex';

export interface ReservaDelFolio {
  /** `false` = la base no tiene `reserved_classes` o `inventory_class`: la reserva no existe y no se aplica. */
  medida: boolean;
  /** Los tipos reservados a alguien en este folio. */
  reservadas: string[];
  /** Los tipos reservados a ESTA persona. */
  mias: string[];
}

const SIN_RESERVA: ReservaDelFolio = { medida: false, reservadas: [], mias: [] };

async function existeColumna(t: Knex | Knex.Transaction, rel: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
    [rel, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** ¿La base ya puede guardar y aplicar reservas? */
export async function reservaExiste(t: Knex | Knex.Transaction): Promise<boolean> {
  return (
    (await existeColumna(t, 'commercial.inventory_count_assignments', 'reserved_classes')) &&
    (await existeColumna(t, 'commercial.warehouse_bins', 'inventory_class'))
  );
}

/** Las reservas del folio, y las de esta persona. */
export async function leerReserva(t: Knex | Knex.Transaction, countId: string, uid: string): Promise<ReservaDelFolio> {
  if (!(await reservaExiste(t))) return SIN_RESERVA;
  const { rows } = (await t.raw(
    `SELECT user_id, reserved_classes
       FROM commercial.inventory_count_assignments
      WHERE count_id = ? AND assignment_role = 'counter' AND reserved_classes IS NOT NULL`,
    [countId],
  )) as { rows: { user_id: string; reserved_classes: string[] }[] };
  const reservadas = [...new Set(rows.flatMap((r) => r.reserved_classes))].sort();
  const mias = [...new Set(rows.filter((r) => r.user_id === uid).flatMap((r) => r.reserved_classes))].sort();
  return { medida: true, reservadas, mias };
}

/** Los tipos que esta persona NO puede tomar: los reservados a otros y no a ella. */
export function prohibidasPara(r: ReservaDelFolio): string[] {
  return r.reservadas.filter((c) => !r.mias.includes(c));
}

/** Algún nivel activo del anaquel `rack` (alias de un `warehouse_bins` que es el rack) es de un tipo de `?`. */
const NIVEL_DEL_TIPO = (rack: string): string => `EXISTS (
         SELECT 1 FROM commercial.warehouse_bins rv
          WHERE rv.warehouse_id = ${rack}.warehouse_id
            AND rv.zona IS NOT DISTINCT FROM ${rack}.zona
            AND rv.pasillo IS NOT DISTINCT FROM ${rack}.pasillo
            AND rv.rack = ${rack}.rack
            AND rv.active = true AND COALESCE(rv.estado, 'activa') <> 'baja'
            AND rv.inventory_class = ANY(?::text[]))`;

/**
 * Condición para el `WHERE`: el anaquel no tiene un nivel reservado a otra persona. `rack` es el alias del
 * `warehouse_bins` del anaquel (nulo en el montón «sin rack»: el montón nunca está reservado).
 */
export function condicionDeReserva(rack: string, r: ReservaDelFolio): { sql: string; bindings: string[][] } {
  const prohibidas = prohibidasPara(r);
  if (!r.medida || !prohibidas.length) return { sql: 'true', bindings: [] };
  return { sql: `(${rack}.id IS NULL OR NOT ${NIVEL_DEL_TIPO(rack)})`, bindings: [prohibidas] };
}

/** Criterio para el `ORDER BY` (ascendente): 0 = un anaquel de mi reserva, 1 = lo demás. */
export function primeroLoReservado(rack: string, r: ReservaDelFolio): { sql: string; bindings: string[][] } {
  // ⛔ Una constante sola en ORDER BY es un número de COLUMNA (`ORDER BY 0` truena): va con cast.
  if (!r.medida || !r.mias.length) return { sql: '0::int', bindings: [] };
  return { sql: `(CASE WHEN ${rack}.id IS NOT NULL AND ${NIVEL_DEL_TIPO(rack)} THEN 0 ELSE 1 END)`, bindings: [r.mias] };
}
