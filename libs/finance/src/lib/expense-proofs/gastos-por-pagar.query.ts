/**
 * `[PGP.252]` **Lo que la cola «gasto aplicado, sin pago» lee de la base.** Sólo lectura, todo
 * derivado del ODS (regla 1): ni una tabla nueva, ni un importer.
 *
 * ⭐ **Tres viajes, no uno, y es por medición.** Contra prod el 2026-12-04, preguntarle a Postgres
 * «¿cuáles de estos 3,700 gastos no tienen saldador?» en una sola consulta tarda **6.9–24.9 s**: el
 * planificador estima 1 fila donde hay 10,706 y elige un nested loop de 33.5 millones de
 * comparaciones (da igual `NOT EXISTS`, `LEFT JOIN` o CTE `MATERIALIZED`). Partido en tres —gastos
 * ligeros desde `kdm1`, saldadores acotados a esos folios, y el detalle sólo de los que quedan— la
 * cola entera se arma en **392–422 ms**.
 *
 * ⛔ El predicado de los gastos es el MISMO que el de la vista `analytics.expense_documents`
 * (incluido `c43 <> 'C'`, que deja fuera los cancelados). Si la vista cambia, cambia aquí.
 */
import type { Knex } from 'knex';

/** Lo que el paso 1 necesita de cada gasto: lo mínimo para restar, sin pagar el join contable. */
export interface GastoLigeroCrudo {
  sucursal: string;
  folio: string;
  fecha: string;
  acreedor_clave: string | null;
}

export const consultasGastosPorPagar = {
  /** Paso 1 — los gastos `XA1001` VIVOS de la ventana, leídos directo de `kdm1` (20 ms medidos). */
  gastosVivos(k: Knex, dias: number): Knex.QueryBuilder {
    return k('kepler_ods.kdm1 as d')
      .where('d.c2', 'X').where('d.c3', 'A')
      .whereRaw(`btrim(d.c4::text) = '10'`).whereRaw(`btrim(d.c5::text) = '1'`)
      .whereRaw('btrim(d.c1) = d.sucursal')
      .whereRaw(`btrim(coalesce(d.c43, '')) <> 'C'`)
      .whereRaw(`btrim(d.c6) <> ''`)
      .whereRaw('d.c9::date >= current_date - ?::int', [dias])
      .select(
        'd.sucursal',
        k.raw('btrim(d.c6) AS folio'),
        k.raw(`to_char(d.c9::date, 'YYYY-MM-DD') AS fecha`),
        k.raw(`nullif(btrim(d.c10), '') AS acreedor_clave`),
      );
  },

  /**
   * Paso 2 — qué documento salda cada uno de esos folios, **con qué fecha** (para el ritmo) y **cuál
   * es su folio de pago** (para saber de qué cuenta salió). `c7 = '10'`, `c8 = '1'`: lo PAGADO es un
   * gasto `XA1001` (mapa de `kdxf`, 2026-12-01).
   */
  saldadores(k: Knex, folios: string[]): Knex.QueryBuilder {
    return k('kepler_ods.kdxf as x')
      .whereRaw(`btrim(x.c7::text) = '10'`).whereRaw(`btrim(x.c8::text) = '1'`)
      .whereRaw('btrim(x.c9::text) = ANY(?::text[])', [folios])
      .groupBy('x.sucursal')
      .groupByRaw('btrim(x.c9::text)')
      .select(
        'x.sucursal',
        k.raw('btrim(x.c9::text) AS folio'),
        k.raw(`to_char(min(x.c3)::date, 'YYYY-MM-DD') AS fecha_pago`),
        k.raw(`min(btrim(x.c6::text)) filter (where btrim(x.c4::text) = '26') AS pago`),
      );
  },

  /** Paso 3 — el detalle SÓLO de los que siguen esperando: ahí sí se paga el importe contable. */
  detalle(k: Knex, tenantId: string, dias: number, folios: string[]): Knex.QueryBuilder {
    return k('analytics.expense_documents as d')
      .where('d.tenant_id', tenantId).where('d.doc_tipo', 'XA1001')
      .whereRaw('d.fecha >= current_date - ?::int', [dias])
      .whereRaw('d.doc_folio = ANY(?::text[])', [folios])
      .select('d.sucursal', k.raw('d.doc_folio AS folio'),
        k.raw(`to_char(d.fecha, 'YYYY-MM-DD') AS fecha`),
        'd.importe', 'd.iva', k.raw('d.beneficiario AS acreedor'), 'd.solicitud_folio');
  },

  /**
   * Paso 4a — los gastos de los acreedores en juego en una ventana más larga (el historial necesita
   * casos). Ligero, como el paso 1.
   *
   * ⛔ También va partido: la misma consulta con sus joins adentro se pasó del `statement_timeout`
   * contra prod el 2026-12-04, por la misma razón que el paso 2 (el planificador estima 1 fila).
   */
  gastosDeAcreedores(k: Knex, dias: number, claves: string[]): Knex.QueryBuilder {
    return k('kepler_ods.kdm1 as d')
      .where('d.c2', 'X').where('d.c3', 'A')
      .whereRaw(`btrim(d.c4::text) = '10'`).whereRaw(`btrim(d.c5::text) = '1'`)
      .whereRaw('btrim(d.c1) = d.sucursal')
      .whereRaw(`btrim(coalesce(d.c43, '')) <> 'C'`)
      .whereRaw('d.c9::date >= current_date - ?::int', [dias])
      .whereRaw('btrim(d.c10) = ANY(?::text[])', [claves])
      .select('d.sucursal', k.raw('btrim(d.c6) AS folio'), k.raw('btrim(d.c10) AS acreedor_clave'));
  },

  /** Paso 4b — de qué cuenta de tesorería salió cada pago: `'0011'` es el efectivo de la sucursal. */
  cuentasDePagos(k: Knex, tenantId: string, pagos: string[]): Knex.QueryBuilder {
    return k('analytics.bank_movement_legs as l')
      .where('l.tenant_id', tenantId).where('l.doc_tipo', 'X-D-26')
      .whereRaw('l.folio = ANY(?::text[])', [pagos])
      .groupBy('l.sucursal', 'l.folio')
      .select('l.sucursal', 'l.folio', k.raw('min(l.clave_banco) AS clave_banco'));
  },
};
