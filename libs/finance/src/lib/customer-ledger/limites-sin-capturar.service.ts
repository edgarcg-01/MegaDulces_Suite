import { Injectable } from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import { CustomerLedgerService } from './customer-ledger.service';
import type { ClienteSinLimite, LimitesSinCapturar, ResumenSinLimite } from '@megadulces/contracts';

/**
 * `[GP.A.3.e]` Los clientes de crédito a los que les falta el límite en Kepler, que es la razón #1 por la
 * que el motor automático dice que no.
 *
 * ⛔⛔ **Todo sale por `TenantKnexService`, nunca por el pool crudo.** `kepler_ods` tiene RLS forzado, y
 * una conexión sin `app.tenant_id` devuelve **cero filas y ningún error** — el defecto que el 2026-12-03
 * dejó al carril de autorización midiendo cero sin que nada fallara.
 */
@Injectable()
export class LimitesSinCapturarService {
  constructor(
    private readonly tk: TenantKnexService,
    // ⛔ La frescura sale del MISMO lugar que la de la bandeja. Una medida propia del mismo ERP se
    //   contradice con aquella en cuanto una de las dos se retrasa, y entonces no se sabe cuál creer.
    private readonly cartera: CustomerLedgerService,
  ) {}

  async listar(): Promise<LimitesSinCapturar> {
    return this.tk.run(async (trx) => {
      const fuente = await this.cartera.fuenteCartera(trx);
      const freshness = await this.cartera.freshness(trx, fuente);
      const filas = (await trx.raw(FILAS_SQL)).rows as Array<Record<string, unknown>>;
      const res = ((await trx.raw(RESUMEN_SQL)).rows as Array<Record<string, unknown>>)[0] ?? {};
      return { resumen: aResumen(res), filas: filas.map(aFila), freshness };
    });
  }
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function aFila(r: Record<string, unknown>): ClienteSinLimite {
  const nombre = typeof r['nombre'] === 'string' ? r['nombre'].trim() : '';
  const ultimo = r['ultimo_pedido'];
  return {
    sucursal: String(r['sucursal'] ?? ''),
    cliente: String(r['cliente'] ?? ''),
    nombre: nombre || null,
    plazo_dias: num(r['plazo_dias']),
    pedidos_30d: num(r['pedidos_30d']),
    ultimo_pedido: ultimo == null ? null : String(ultimo),
  };
}

export function aResumen(r: Record<string, unknown>): ResumenSinLimite {
  return {
    clientes: num(r['clientes']),
    pares: num(r['pares']),
    pedidos_frenados: num(r['pedidos_frenados']),
    de_contado_excluidos: num(r['de_contado_excluidos']),
  };
}

/**
 * ⛔ El universo es el MISMO que el de la bandeja: TELEMARK (`c27`), documento `U-D-40`, sin cancelados
 * (`c43 <> 'C'`), de los últimos 30 días. Si este universo se separa del de `leerBandeja`, la pantalla
 * empieza a nombrar clientes que la bandeja no frena, y al revés.
 *
 * ⛔ `btrim(c10)`: las claves de Kepler vienen con relleno. Y se excluye la cuenta literal `CONTADO`
 * (D-A12), que no usa crédito.
 */
const PEDIDOS_CTE = `
  WITH ped AS (
    SELECT m.sucursal, btrim(m.c10) AS cliente, count(*) AS pedidos_30d, max(m.c9::date) AS ultimo
      FROM kepler_ods.kdm1 m
     WHERE m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 40 AND m.c27 = 'TELEMARK'
       AND m.c9::date >= current_date - 30 AND coalesce(m.c43, '') <> 'C'
       AND btrim(m.c10) <> 'CONTADO'
     GROUP BY 1, 2
  )`;

/** Las filas: tiene PLAZO (opera a crédito) y límite 0 (le falta el dato). */
export const FILAS_SQL = `${PEDIDOS_CTE}
  SELECT p.sucursal, p.cliente, u.c3 AS nombre, u.c16 AS plazo_dias,
         p.pedidos_30d, p.ultimo::text AS ultimo_pedido
    FROM ped p
    JOIN kepler_ods.kdud u ON u.sucursal = p.sucursal AND btrim(u.c2) = p.cliente
   WHERE coalesce(u.c15, 0) = 0 AND coalesce(u.c16, 0) > 0
   ORDER BY p.pedidos_30d DESC, u.c3 NULLS LAST, p.sucursal`;

/**
 * El resumen, con el universo declarado: los de contado se CUENTAN aparte para poder decir qué quedó
 * fuera y por qué (ADR-056), en vez de dejar que la lista parezca corta sin explicación.
 */
export const RESUMEN_SQL = `${PEDIDOS_CTE}
  , clasificado AS (
    SELECT p.*, coalesce(u.c15, 0) AS limite, coalesce(u.c16, 0) AS plazo
      FROM ped p
      JOIN kepler_ods.kdud u ON u.sucursal = p.sucursal AND btrim(u.c2) = p.cliente
  )
  SELECT count(DISTINCT cliente) FILTER (WHERE limite = 0 AND plazo > 0) AS clientes,
         count(*)                FILTER (WHERE limite = 0 AND plazo > 0) AS pares,
         coalesce(sum(pedidos_30d) FILTER (WHERE limite = 0 AND plazo > 0), 0) AS pedidos_frenados,
         count(DISTINCT cliente) FILTER (WHERE limite = 0 AND plazo = 0) AS de_contado_excluidos
    FROM clasificado`;
