import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FRESHNESS_UNKNOWN, TenantContextService, TenantKnexService, composeFreshness, evalInput, todayMx } from '@megadulces/platform-core';
import type { DepositoPosible, DepositosRespuesta, Freshness } from '@megadulces/contracts';
import { SQL_LLEGADA, parametrosLlegada, type EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import {
  RangoInvalido, armarDepositos, busquedaDePosibles, claseDe, clasificarCobros, cobrosParaMedir, llaveCliente, llaveCobro, llavesParaLeer, rangoDe,
  type CobroCrudo, type LlaveCruda, type Vendedor,
} from './depositos.armado';
import { SQL_COBROS, SQL_ESCRITOS, SQL_LLAVES, SQL_POSIBLES, SQL_VENDEDORES } from './depositos.query';

/**
 * `[CAU.8.3]` R-D1 — **Depósitos**: qué cobro de crédito todavía no está en el banco. Sólo lee.
 *
 * Tres tandas: las llaves de `kdm1`; luego, a la vez, los cobros de la vista y su llegada al banco con la pieza de Cortes
 * (`SQL_LLEGADA`); luego, a la vez, el vendedor de cada cliente y los depósitos sin ligar. La edad del dato corre desde el
 * principio. Medido en prod el 2026-12-21 como app_runtime y sin JIT, en serie: llaves 90, cobros 280, llegada 410,
 * vendedores 40 y sin ligar 45 ms.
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

    // La edad del dato no depende de nada: se pide desde ya.
    const edad = this.edadDeLosCobros(tenantId);
    // Los cobros y su llegada al banco, a la vez: la llegada se pide con las mismas llaves que la vista (es por renglón, así
    // que da lo mismo que pedirla con los cobros ya leídos; paridad medida en prod el 2026-12-21: 1,919 de 1,919 iguales).
    const [leidos, evLlaves] = await Promise.all([
      leer.length
        ? this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_COBROS, [
          tenantId, [...new Set(leer.map((k) => k.sucursal))], [...new Set(leer.map((k) => k.folio))], rango.piso, rango.hasta,
        ])).rows as CobroCrudo[])
        : Promise.resolve([] as CobroCrudo[]),
      this.evidencia(tenantId, leer),
    ]);
    const cobros = cobrosParaMedir(leidos, llaves, rango.desde);
    // La vista cruza sucursales × folios: un cobro que no era llave candidata no trae evidencia todavía; se pide aparte.
    const pedidas = new Set(leer.map((k) => llaveCobro(k.sucursal, k.folio)));
    const sueltos = cobros.filter((c) => !pedidas.has(llaveCobro(c.sucursal, c.folio)));
    const evidencias = sueltos.length ? [...evLlaves, ...await this.evidencia(tenantId, sueltos)] : evLlaves;
    const llegadas = clasificarCobros(cobros, evidencias);
    const t2 = Date.now();

    // Lo que Bancos no ligó: ¿hay en el banco un depósito sin ligar del mismo importe y cerca de la fecha? (falta ligar)
    const sinLigar = cobros.filter((c) => { const l = llegadas.get(llaveCobro(c.sucursal, c.folio)); return !!l && claseDe(l).clase === 'falta_depositar'; });
    const noMedido: Array<'vendedores' | 'posibles' | 'escritos'> = [];
    const [vendedores, posibles, freshness, escritos] = await Promise.all([
      this.vendedores(tenantId, cobros, noMedido), this.posibles(tenantId, sinLigar, noMedido), edad, this.escritos(tenantId, cobros, rango.piso, noMedido),
    ]);
    const t3 = Date.now();

    const resp = armarDepositos({ rango, calculado_en: new Date().toISOString(), freshness, posibles, cobros, llegadas, vendedores, no_medido: noMedido, escritos });
    this.logger.log(`[CAU.8.3] depósitos ${rango.desde}..${rango.hasta}: ${llaves.length} llaves, ${leidos.length} cobros leídos, ${cobros.length} medidos; `
      + `llaves ${t1 - t0} ms, cobros y llegada ${t2 - t1} ms, vendedores y sin ligar ${t3 - t2} ms, total ${Date.now() - t0} ms`);
    return resp;
  }

  /** La evidencia de llegada al banco (la pieza de Cortes) de esas llaves de U-A-7. */
  private async evidencia(tenantId: string, llaves: ReadonlyArray<{ sucursal: string; folio: string }>): Promise<EvidenciaCruda[]> {
    if (!llaves.length) return [];
    const deps = llaves.map((c) => ({ sucursal: c.sucursal, doc_prefix: 'UA0701', folio: c.folio }));
    return this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_LLEGADA, parametrosLlegada(deps, tenantId))).rows as EvidenciaCruda[]);
  }

  /** Los depósitos sin ligar de los importes de `cobros`, en sus fechas. Si la lectura falla, ninguno, y la respuesta lo dice. */
  private async posibles(tenantId: string, cobros: ReadonlyArray<CobroCrudo>, noMedido: string[]): Promise<DepositoPosible[]> {
    const b = busquedaDePosibles(cobros);
    if (!b) return [];
    try {
      return await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_POSIBLES, [tenantId, b.importes, b.desde, b.hasta])).rows as DepositoPosible[]);
    } catch (e) {
      this.logger.warn(`[CAU.8.3] depósitos sin ligar NO medidos: ${(e as Error)?.message}`);
      noMedido.push('posibles');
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

  /**
   * `[CAU.8.6]` Los cobros que la Suite escribió en Kepler (y el posible duplicado de cada uno) en las sucursales de `cobros`.
   * Si la lectura falla, `null` y la respuesta lo dice: la pantalla no pinta «a mano» lo que no se pudo leer.
   */
  private async escritos(tenantId: string, cobros: ReadonlyArray<CobroCrudo>, piso: string, noMedido: string[]): Promise<Map<string, string[]> | null> {
    const out = new Map<string, string[]>();
    const sucursales = [...new Set(cobros.map((c) => c.sucursal))];
    if (!sucursales.length) return out;
    try {
      const rows = await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_ESCRITOS, [tenantId, sucursales, piso])).rows as
        Array<{ sucursal: string; folio: string; duplicados: Array<{ folio: string }> | null }>);
      for (const r of rows) out.set(llaveCobro(r.sucursal, r.folio), (r.duplicados ?? []).map((d) => d.folio));
      return out;
    } catch (e) {
      this.logger.warn(`[CAU.8.6] cobros escritos por la Suite NO medidos: ${(e as Error)?.message}`);
      noMedido.push('escritos');
      return null;
    }
  }

  /** El vendedor de cada cliente. Si la lectura falla, la respuesta lo dice (la pantalla no pinta «sin vendedor»). */
  private async vendedores(tenantId: string, cobros: ReadonlyArray<CobroCrudo>, noMedido: string[]): Promise<Map<string, Vendedor>> {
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
      noMedido.push('vendedores');
    }
    return out;
  }
}
