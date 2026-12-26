import { ConflictException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService } from '@megadulces/platform-core';

import { partesFolio } from '../presale-control.engine';
import type { NotaDeKepler } from './devoluciones.reglas';

/** El ODS de Kepler es de este tenant y sus tablas no tienen RLS (ver la migración 20261010042824). */
const TENANT_DEL_ODS = '00000000-0000-0000-0000-00000000d01c';

/**
 * `[MCP.72]` Lo que la devolución LEE de Kepler, por el ODS: notas y factura de un ticket. Cada lectura va en un savepoint: si falla no
 * rompe la transacción, y contesta `null` = no se midió. Nunca «sin notas» cuando no se pudo mirar.
 */
@Injectable()
export class DevolucionesKepler {
  private readonly logger = new Logger(DevolucionesKepler.name);

  constructor(private readonly tenantCtx: TenantContextService) {}

  private get ajeno(): boolean { return this.tenantCtx.requireTenantId() !== TENANT_DEL_ODS; }

  private async leer<T>(trx: Knex.Transaction, que: string, fn: (sp: Knex.Transaction) => Promise<T>): Promise<T | null> {
    try {
      return await trx.transaction(fn);
    } catch (e) {
      this.logger.warn(`[MCP.72] no se pudo leer ${que} en Kepler: ${(e as Error).message}`);
      return null;
    }
  }

  async delTicket(trx: Knex.Transaction, folios: string[]): Promise<Map<string, { notas: NotaDeKepler[]; factura: string | null }> | null> {
    const out = new Map<string, { notas: NotaDeKepler[]; factura: string | null }>();
    const llave = new Map<string, string>();
    const lote: [string[], number[], string[]] = [[], [], []];
    for (const f of folios) {
      const p = partesFolio(f);
      if (!p) continue;
      const caja = Number(p.doc_prefix.slice(4));
      llave.set(`${p.sucursal}|${caja}|${p.folio}`, f);
      out.set(f, { notas: [], factura: null });
      lote[0].push(p.sucursal);
      lote[1].push(caja);
      lote[2].push(p.folio);
    }
    if (!out.size) return out;
    if (this.ajeno) return null;
    const de = (r: { sucursal: string; caja: number; folio: string }) => out.get(llave.get(`${r.sucursal}|${r.caja}|${r.folio}`) ?? '');
    return this.leer(trx, 'las notas y facturas', async (sp) => {
      const notas = await sp.raw(
        `SELECT sucursal, ticket_caja AS caja, ticket_folio AS folio, nota_folio, to_char(fecha, 'YYYY-MM-DD') AS fecha, importe::float8 AS importe
           FROM analytics.erp_ticket_credit_notes(?::text[], ?::int[], ?::text[]) WHERE tenant_id = ?`, [...lote, TENANT_DEL_ODS]);
      for (const r of notas.rows) de(r)?.notas.push({ folio: r.nota_folio, fecha: r.fecha, importe: Number(r.importe) });
      // La factura se busca aparte: la función sólo la trae cuando YA hay nota.
      const facturas = await sp.raw(
        `SELECT k.suc AS sucursal, k.caja, k.folio, 'UD' || lpad(f.c4::int::text, 2, '0') || lpad(f.c5::int::text, 2, '0') || '-' || btrim(f.c6) AS factura
           FROM unnest(?::text[], ?::int[], ?::text[]) AS k(suc, caja, folio)
           JOIN kepler_ods.kdm1 f ON f.sucursal = k.suc AND f.c1 = k.suc AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 IN (5, 12)
            AND btrim(f.c36) = 'D' AND f.c37 = 10 AND f.c38 = k.caja AND btrim(f.c39) = k.folio AND btrim(coalesce(f.c43, '')) <> 'C'`, lote);
      for (const r of facturas.rows) {
        const x = de(r);
        if (x) x.factura = r.factura;
      }
      return out;
    });
  }

  /** De las notas con que se cerró, cuáles siguen vivas: `sucursal|folio`. */
  async vivas(trx: Knex.Transaction, notas: Array<[string, string]>): Promise<Set<string> | null> {
    if (!notas.length) return new Set();
    if (this.ajeno) return null;
    return this.leer(trx, 'las notas cerradas', async (sp) => new Set((await sp.raw(
      `SELECT k.suc || '|' || k.folio AS llave FROM unnest(?::text[], ?::text[]) AS k(suc, folio)
         JOIN kepler_ods.kdm1 a ON a.sucursal = k.suc AND a.c1 = k.suc AND a.c2 = 'U' AND a.c3 = 'A'
          AND a.c4 = substr(k.folio, 3, 2)::int AND a.c5 = substr(k.folio, 5, 2)::int AND a.c6 = split_part(k.folio, '-', 2)
          AND btrim(coalesce(a.c43, '')) <> 'C'`,
      [notas.map((n) => n[0]), notas.map((n) => n[1])])).rows.map((r: { llave: string }) => r.llave)));
  }

  /** Una nota capturada a mano: existe en Kepler, no está cancelada y no es de la factura de otro ticket. */
  async notaSinOrigen(trx: Knex.Transaction, sucursal: string, folio: string): Promise<NotaDeKepler> {
    if (this.ajeno) throw new ConflictException('No hay Kepler para esta empresa');
    const a = await this.leer(trx, 'la nota', async (sp) => (await sp.raw(
      `SELECT to_char(c9::date, 'YYYY-MM-DD') AS fecha, c16::float8 AS importe, btrim(coalesce(c43, '')) = 'C' AS cancelada, btrim(coalesce(c36, '')) = 'D' AS con_origen
         FROM kepler_ods.kdm1 WHERE sucursal = ? AND c1 = ? AND c2 = 'U' AND c3 = 'A' AND c4 = ? AND c5 = ? AND c6 = ?`,
      [sucursal, sucursal, Number(folio.slice(2, 4)), Number(folio.slice(4, 6)), folio.split('-')[1]]))
      .rows as Array<{ fecha: string; importe: number; cancelada: boolean; con_origen: boolean }>);
    if (!a) throw new ConflictException('No se pudo leer la nota en Kepler: vuelve a intentar en un minuto');
    if (!a[0]) throw new ConflictException(`La nota ${folio} no está en Kepler todavía: revisa el folio o espera unos minutos`);
    if (a[0].cancelada) throw new ConflictException(`La nota ${folio} está cancelada en Kepler`);
    if (a[0].con_origen) throw new ConflictException(`La nota ${folio} es de la factura de otro ticket`);
    return { folio, fecha: a[0].fecha, importe: Number(a[0].importe) };
  }
}
