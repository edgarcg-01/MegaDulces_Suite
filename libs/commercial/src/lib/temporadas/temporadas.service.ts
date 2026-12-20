import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  CandidatosTemporada, ConfirmarFechasTemporadaDto, ConfirmarFechasTemporadaRespuesta, DecisionesTemporadaDto,
  DecisionesTemporadaRespuesta, ProponerAnioTemporadasDto, ProponerAnioTemporadasRespuesta, TemporadasVista,
} from '@megadulces/contracts';
import { selloDeRefresco, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  calcularFilas, calcularVentas, confirmarFechas, guardarDecisiones, leerCabecera, leerTemporadas, TemporadasError, unirDecisiones,
  proponerAnio, type FilasCalculadas, type Quien,
} from './temporadas.repo';

/**
 * `[PQ.94]` Los candidatos tardan ~0.4-1.6 s por temporada-año (vista sobre el sell-out canónico, plan §19.11): más de
 * los 500 ms de la regla. Se guarda SÓLO lo que propone la venta; la cabecera (fechas, estado) y las decisiones se
 * leen frescas en cada consulta.
 *
 * ⭐ La llave lleva las FECHAS de la ventana. Prod corre 2 réplicas de la API (`ops/k3s/41-redis-worker-api.yaml`):
 *    con la llave sólo por id, corregir las fechas en una réplica dejaba a la otra sirviendo la ventana vieja hasta
 *    6 h, y un GET que empezó antes de la corrección volvía a guardar el cálculo viejo (revisión independiente,
 *    hallazgo 1). Con las fechas en la llave, un cálculo viejo no vuelve a coincidir con nadie.
 * Una ventana cuyo mes siguiente ya cerró no cambia: se guarda 6 h. Una en curso, 10 min.
 *
 * `[PQ.99.1]` La llave lleva también el SELLO del último refresco de la venta (`mv_refresh_stamps`), leído ANTES de
 *    calcular y guardado con las filas: la pantalla dice de cuándo es la venta, y un refresco nuevo no puede quedar
 *    pegado a filas viejas ni al revés. Si el refresco cae a media consulta, el sello dice «un poco más vieja»,
 *    nunca «más nueva». Al guardar se borra lo viejo de la misma temporada-año (otras fechas, otro sello).
 */
export const CACHE_CERRADA_MS = 6 * 60 * 60 * 1000;
export const CACHE_ABIERTA_MS = 10 * 60 * 1000;
const CACHE_MAX = 64;
/** La venta que leen las vistas de temporadas: su sello dice de cuándo es lo calculado. */
const VENTA_MV = 'analytics.mv_sellout_monthly';

interface Guardado {
  readonly filas: FilasCalculadas;
  readonly cerrada: boolean;
  readonly at: number;
  /** [PQ.99.1] El sello de la venta con que se calculó (`null` = no medido). */
  readonly ventaAl: string | null;
}

/** ¿Sigue vigente lo guardado? Pura, para probarla sin reloj. */
export function vigente(g: { cerrada: boolean; at: number } | undefined, ahora: number): boolean {
  if (!g) return false;
  return ahora - g.at < (g.cerrada ? CACHE_CERRADA_MS : CACHE_ABIERTA_MS);
}

/** La llave de lo guardado: tenant, temporada-año, su ventana y (PQ.99.1) el sello de la venta. Pura. */
export function llaveCandidatos(
  tenant: string, c: { season_date_id: string; sale_from: string; sale_to: string }, ventaAl?: string | null,
): string {
  const base = `${tenant}:${c.season_date_id}:${c.sale_from}:${c.sale_to}`;
  return ventaAl === undefined ? base : `${base}:${ventaAl ?? 'sin-sello'}`;
}

function traducir(e: unknown): never {
  if (e instanceof TemporadasError) {
    throw e.tipo === 'no_encontrada' ? new NotFoundException(e.message) : new BadRequestException(e.message);
  }
  throw e;
}

@Injectable()
export class TemporadasService {
  private readonly logger = new Logger(TemporadasService.name);
  private readonly cache = new Map<string, Guardado>();
  /** Para avisar UNA vez, y no en cada consulta, que falta la vista de PQ.99.1. */
  private avisado = false;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  temporadas(): Promise<TemporadasVista> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => leerTemporadas(trx, tenant));
  }

  async candidatos(seasonDateId: string): Promise<CandidatosTemporada> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      let cab = await leerCabecera(trx, tenant, seasonDateId);
      if (!cab) throw new NotFoundException('No encontramos esa temporada.');
      // El sello ANTES de calcular (PQ.99.1): si el refresco cae en medio, el sello queda más viejo que las filas.
      const ventaAl = await selloDeRefresco(trx, VENTA_MV);
      const llave = llaveCandidatos(tenant, cab, ventaAl);
      let g = this.cache.get(llave);
      if (!vigente(g, Date.now())) {
        let filas = await this.calcular(trx, tenant, seasonDateId);
        // ¿Corrigieron las fechas mientras se calculaba? (READ COMMITTED, 2 réplicas). Entonces lo calculado puede
        // ser de cualquiera de las dos ventanas: no se guarda bajo esta llave y se calcula otra vez con la nueva.
        const despues = await leerCabecera(trx, tenant, seasonDateId);
        if (!despues) throw new NotFoundException('No encontramos esa temporada.');
        const seMovio = llaveCandidatos(tenant, despues, ventaAl) !== llave;
        if (seMovio) {
          cab = despues;
          filas = await this.calcular(trx, tenant, seasonDateId);
        }
        g = { filas, cerrada: cab.ventana_cerrada, at: Date.now(), ventaAl };
        if (!seMovio) this.guardar(tenant, seasonDateId, llave, g);
      }
      const guardado = g as Guardado;
      return unirDecisiones(trx, tenant, cab, guardado.filas, new Date(guardado.at).toISOString(), guardado.ventaAl);
    });
  }

  /**
   * Lo caro: la venta de cada producto con su motivo (PQ.99.1). Si la vista nueva todavía no existe en esa base
   * (42P01: el código llegó antes que su migración), cae a la propuesta sola y la venta de lo decidido fuera de
   * ella sale «no medida», nunca en cero. En un SAVEPOINT para que el error no tumbe la transacción.
   */
  private async calcular(trx: Knex.Transaction, tenant: string, seasonDateId: string): Promise<FilasCalculadas> {
    try {
      await trx.raw('SAVEPOINT temporadas_ventas');
      try {
        const filas = await calcularVentas(trx, tenant, seasonDateId);
        await trx.raw('RELEASE SAVEPOINT temporadas_ventas');
        return filas;
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT temporadas_ventas');
        if ((e as { code?: string })?.code !== '42P01') throw e;
        if (!this.avisado) {
          this.avisado = true;
          this.logger.warn('catalog.v_season_product_sales no existe: se calcula sólo la propuesta y la venta de lo decidido fuera de ella sale sin medir. Falta aplicar su migración (PQ.99.1).');
        }
        return await calcularFilas(trx, tenant, seasonDateId);
      }
    } catch (e) {
      // 55000 = la vista materializada de la venta no está poblada (pasa en bases de prueba). Se DICE,
      // no se devuelve como un vacío que parezca «sin candidatos» ni como un 500 sin explicación.
      if ((e as { code?: string })?.code === '55000') {
        throw new ServiceUnavailableException('La venta oficial no está cargada en esta base: no se pueden calcular los productos que propone. En producción sí lo está.');
      }
      throw e;
    }
  }

  /** Guarda lo calculado y borra lo viejo de la misma temporada-año (otras fechas u otro sello): no crece sin tope. */
  private guardar(tenant: string, seasonDateId: string, llave: string, g: Guardado): void {
    const prefijo = `${tenant}:${seasonDateId}:`;
    for (const k of [...this.cache.keys()]) if (k !== llave && k.startsWith(prefijo)) this.cache.delete(k);
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(llave, g);
  }

  decidir(quien: Quien, seasonId: string, dto: DecisionesTemporadaDto): Promise<DecisionesTemporadaRespuesta> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => guardarDecisiones(trx, tenant, quien, seasonId, dto)).catch(traducir);
  }

  proponerAnio(quien: Quien, dto: ProponerAnioTemporadasDto): Promise<ProponerAnioTemporadasRespuesta> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run((trx: Knex.Transaction) => proponerAnio(trx, tenant, quien, dto)).catch(traducir);
  }

  confirmarFechas(quien: Quien, seasonDateId: string, dto: ConfirmarFechasTemporadaDto): Promise<ConfirmarFechasTemporadaRespuesta> {
    const tenant = this.tenantCtx.requireTenantId();
    // No hace falta borrar la caché: si cambian las fechas, cambia la llave (y en la otra réplica también).
    return this.tk.run((trx: Knex.Transaction) => confirmarFechas(trx, tenant, quien, seasonDateId, dto)).catch(traducir);
  }
}
