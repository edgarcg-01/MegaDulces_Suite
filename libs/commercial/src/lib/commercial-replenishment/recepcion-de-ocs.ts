import type { Knex } from 'knex';
import type { RecepcionDeLaOc } from '@megadulces/contracts';

/** Una OC de Kepler por la llave con que la guarda la requisición (`oc_sucursal`, `oc_folio`). */
export interface OcDeRequisicion {
  sucursal: string;
  folio: string;
}

export const claveOc = (o: OcDeRequisicion): string => `${String(o.sucursal).trim()}|${String(o.folio).trim()}`;

/**
 * `[PQ.112.4]` V0 — Cuántos renglones de cada OC faltan por llegar, leído de la réplica de Kepler (`kdm2.c24`, el
 * pendiente del renglón; anexo R §3g). Sólo lee. Toda OC pedida vuelve en el mapa: la que no está en la réplica, o
 * una base sin réplica, vuelve con `sin_dato: true`, que la pantalla dice y nunca pinta como completa (ley 12).
 *
 * El pendiente negativo (OC vieja en cajas, `[PQ.112.16]`, o una entrega de más) cuenta como llegado.
 */
export async function recepcionDeOcs(trx: Knex | Knex.Transaction, ocs: readonly OcDeRequisicion[]): Promise<Map<string, RecepcionDeLaOc>> {
  const unicas = [...new Map(ocs.filter((o) => o.sucursal && o.folio).map((o) => [claveOc(o), { s: String(o.sucursal).trim(), f: String(o.folio).trim() }])).values()];
  if (!unicas.length) return new Map();
  const sinDato = (): Map<string, RecepcionDeLaOc> =>
    new Map(unicas.map((u) => [claveOc({ sucursal: u.s, folio: u.f }), { renglones: 0, sin_llegar: 0, oc: u.f, sin_dato: true }]));
  if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdm2') AS t`)).rows[0]?.t) return sinDato();
  // OC por OC (LATERAL), por índice. Medido el 2026-12-17 con las 444 OC de todas las recibidas: la junta plana
  // daba el mismo resultado en ~2.2 s (el planificador estima 100 filas y recorre la réplica); así, ~230 ms.
  const { rows } = await trx.raw(
    `SELECT x.s AS sucursal, x.f AS folio, l.renglones, l.sin_llegar
       FROM jsonb_to_recordset(?::jsonb) AS x(s text, f text)
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS renglones, count(*) FILTER (WHERE k.c24 > 0.0001)::int AS sin_llegar
           FROM kepler_ods.kdm1 h
           JOIN kepler_ods.kdm2 k ON k.sucursal = h.sucursal AND k.c1 = h.c1 AND k.c2 = 'X' AND k.c3 = 'A' AND k.c4 = 35
                                 AND k.c5 = h.c5 AND k.c6 = h.c6
          WHERE h.sucursal = x.s AND btrim(h.c1) = h.sucursal AND h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = 35
            AND btrim(h.c6) = x.f AND COALESCE(NULLIF(btrim(h.c43), ''), 'N') <> 'C') l
      WHERE l.renglones > 0`,
    [JSON.stringify(unicas)],
  );
  const out = sinDato();
  for (const r of rows as Array<{ sucursal: string; folio: string; renglones: number; sin_llegar: number }>)
    out.set(claveOc({ sucursal: r.sucursal, folio: r.folio }), { renglones: Number(r.renglones), sin_llegar: Number(r.sin_llegar), oc: String(r.folio).trim() });
  return out;
}
