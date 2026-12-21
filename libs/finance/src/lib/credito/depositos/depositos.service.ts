import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FRESHNESS_UNKNOWN, TenantContextService, TenantKnexService, composeFreshness, evalInput, todayMx } from '@megadulces/platform-core';
import type { CobroLlegada, DepositoPosible, DepositosRespuesta, Freshness } from '@megadulces/contracts';
import { SQL_LLEGADA, parametrosLlegada, type EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import {
  RangoInvalido, armarDepositos, busquedaDePosibles, claseDe, clasificarCobros, cobrosParaMedir, llaveCliente, llaveCobro, llavesParaLeer, rangoDe,
  type CobroCrudo, type LlaveCruda, type Vendedor,
} from './depositos.armado';
import { SQL_COBROS, SQL_LLAVES, SQL_POSIBLES, SQL_VENDEDORES } from './depositos.query';

/**
 * `[CAU.8.3]` R-D1 — **Depósitos**: qué cobro de crédito todavía no está en el banco. Sólo lee.
 *
 * Cuatro lecturas, en este orden: las llaves de `kdm1` (20 ms), los cobros de la vista por esas llaves (165 ms), y en paralelo la
 * llegada al banco con la pieza de Cortes (`SQL_LLEGADA`) y el vendedor de cada cliente. Medido en prod el 2026-12-21, sin JIT
 * (el rol de la app lo tiene apagado): unos 0.45 s con 3,174 cobros.
 *
 * Alcance: todas las sucursales. Las cuatro llaves que ven la pantalla (D23) son de puestos centrales; no hay encargado de
 * tienda que la vea, así que no pasa por `ScopeService`.
 */
@Injectable()
export class CreditoDepositosService {
  private readonly logger = new Logger(CreditoDepositosService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async depositos(q: { desde?: string; hasta?: string }): Promise<DepositosRespuesta> {
    let rango;
    try {
      rango = rangoDe(q, todayMx());
    } catch (e) {
      if (e instanceof RangoInvalido) throw new BadRequestException(e.message);
      throw e;
    }
    const tenantId = this.tenantCtx.requireTenantId();
    const t0 = Date.now();

    const llaves = await this.tk.run(tenantId, async (trx) =>
      (await trx.raw(SQL_LLAVES, [rango.desde_documento, rango.piso_documento, tenantId])).rows as LlaveCruda[]);
    const leer = llavesParaLeer(llaves);
    const t1 = Date.now();

    const leidos: CobroCrudo[] = leer.length
      ? await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_COBROS, [
        tenantId, [...new Set(leer.map((k) => k.sucursal))], [...new Set(leer.map((k) => k.folio))], rango.piso, rango.hasta,
      ])).rows as CobroCrudo[])
      : [];
    const cobros = cobrosParaMedir(leidos, llaves, rango.desde);
    const t2 = Date.now();

    const [llegadas, vendedores, freshness] = await Promise.all([
      this.llegadas(tenantId, cobros), this.vendedores(tenantId, cobros), this.edadDeLosCobros(tenantId),
    ]);
    // Lo que Bancos no ligó: ¿hay en el banco un depósito sin ligar del mismo importe y cerca de la fecha? (falta ligar)
    const sinLigar = cobros.filter((c) => { const l = llegadas.get(llaveCobro(c.sucursal, c.folio)); return !!l && claseDe(l).clase === 'falta_depositar'; });
    const posibles = await this.posibles(tenantId, sinLigar);
    const t3 = Date.now();

    const resp = armarDepositos({ rango, calculado_en: new Date().toISOString(), freshness, posibles, cobros, llegadas, vendedores });
    this.logger.log(`[CAU.8.3] depósitos ${rango.desde}..${rango.hasta}: ${llaves.length} llaves, ${leidos.length} cobros leídos, ${cobros.length} medidos; `
      + `llaves ${t1 - t0} ms, cobros ${t2 - t1} ms, llegada y vendedores ${t3 - t2} ms, total ${Date.now() - t0} ms`);
    return resp;
  }

  /** La llegada de cada cobro con la pieza de Cortes, por `sucursal|folio`. */
  private async llegadas(tenantId: string, cobros: ReadonlyArray<CobroCrudo>): Promise<Map<string, CobroLlegada & { fecha_documento: string | null }>> {
    if (!cobros.length) return new Map();
    const deps = cobros.map((c) => ({ sucursal: c.sucursal, doc_prefix: 'UA0701', folio: c.folio }));
    const ev = await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_LLEGADA, parametrosLlegada(deps, tenantId))).rows as EvidenciaCruda[]);
    return clasificarCobros(cobros, ev);
  }

  /** Los depósitos sin ligar de los importes de `cobros`, en sus fechas. Si la lectura falla, ninguno (el cobro queda en «falta»). */
  private async posibles(tenantId: string, cobros: ReadonlyArray<CobroCrudo>): Promise<DepositoPosible[]> {
    const b = busquedaDePosibles(cobros);
    if (!b) return [];
    try {
      return await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_POSIBLES, [tenantId, b.importes, b.desde, b.hasta])).rows as DepositoPosible[]);
    } catch (e) {
      this.logger.warn(`[CAU.8.3] depósitos sin ligar NO medidos: ${(e as Error)?.message}`);
      return [];
    }
  }

  /**
   * Qué tan al día están los cobros de Kepler en la Suite: la marca de la tabla del documento en el resolvedor de edades. Más
   * de 6 h es viejo. Si no se puede leer, `unknown` (la pantalla dice «Sin dato», nunca «al día»).
   */
  private async edadDeLosCobros(tenantId: string): Promise<Freshness> {
    try {
      const at = await this.tk.run(tenantId, async (trx) => (await trx.raw(
        `SELECT dato_al FROM analytics.v_feed_freshness WHERE origen = 'ods_table' AND feed = 'kdm1'`)).rows[0]?.dato_al ?? null);
      return composeFreshness([evalInput('kdm1', 'Cobros de Kepler', at, 6)]);
    } catch (e) {
      this.logger.warn(`[CAU.8.3] edad de los cobros NO medida: ${(e as Error)?.message}`);
      return FRESHNESS_UNKNOWN;
    }
  }

  /** El vendedor de cada cliente. Si la lectura falla, la pantalla sigue sin vendedor (y no inventa uno). */
  private async vendedores(tenantId: string, cobros: ReadonlyArray<CobroCrudo>): Promise<Map<string, Vendedor>> {
    const out = new Map<string, Vendedor>();
    const pares = cobros.filter((c) => c.cliente_code);
    if (!pares.length) return out;
    try {
      const rows = await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_VENDEDORES, [
        pares.map((c) => c.sucursal), pares.map((c) => c.cliente_code as string),
      ])).rows as Array<{ sucursal: string; cliente: string; vendedor: string | null; vendedor_nombre: string | null }>);
      for (const r of rows) out.set(llaveCliente(r.sucursal, r.cliente), { code: r.vendedor, nombre: r.vendedor_nombre });
    } catch (e) {
      this.logger.warn(`[CAU.8.3] vendedor NO medido: ${(e as Error)?.message}`);
    }
    return out;
  }
}
