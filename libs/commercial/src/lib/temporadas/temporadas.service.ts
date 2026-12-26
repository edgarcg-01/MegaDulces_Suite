import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Knex } from 'knex';
import { createHash } from 'node:crypto';
import type {
  CandidatosTemporada, ConfirmarFechasTemporadaDto, ConfirmarFechasTemporadaRespuesta, DecisionesTemporadaDto,
  DecisionesTemporadaRespuesta, EnCursoTemporada, ProponerAnioTemporadasDto, ProponerAnioTemporadasRespuesta, TemporadasVista,
} from '@megadulces/contracts';
import { selloDeRefresco, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  calcularFilas, calcularVentas, confirmarFechas, guardarDecisiones, leerCabecera, leerTemporadas, TemporadasError, unirDecisiones,
  proponerAnio, type FilasCalculadas, type Quien,
} from './temporadas.repo';
import type { FilaImpuesto } from './en-curso';
import { GuardaConCaducidad } from './en-curso.guarda';
import {
  leerCabeceraEnCurso, leerEnCurso, leerHuellaTemporadas, leerImpuestos, leerNombres, leerTemporadasPorId,
} from './en-curso.repo';
import { grupoEnCurso, llaveEnCurso, porNombrar, vistaEnCurso } from './en-curso.vista';
import type { Ventana } from './luces';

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

/**
 * `[PQ.97]` «En curso» (D10). Medido en producción el 23-dic: 19 s la primera vez y 8 s la segunda, contra el medio
 * segundo de la regla. Se guarda 10 minutos (la existencia y la venta del día se mueven) bajo una llave con las fechas y
 * la huella de las decisiones (`llaveEnCurso`), así que decidir un producto o corregir una fecha se ve al instante.
 * La lectura más lenta (11 s) son los impuestos de Wincaja del año anterior: Wincaja dejó de alimentarse en sep-2026,
 * así que esa historia no cambia y se guarda 6 horas, aparte.
 */
export const EN_CURSO_MS = 10 * 60 * 1000;
export const IMPUESTOS_WINCAJA_MS = 6 * 60 * 60 * 1000;

/** La llave de los impuestos de Wincaja: la empresa, las fechas y los productos (en huella: son cientos). Pura. */
export function llaveImpuestos(tenant: string, skus: readonly string[], rangos: readonly Ventana[]): string {
  const h = createHash('sha1').update([...skus].sort().join(',')).digest('hex');
  return `${tenant}:${rangos.map((r) => `${r.desde}..${r.hasta}`).join('|')}:${h}`;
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
  private readonly enCursoGuardado = new GuardaConCaducidad<EnCursoTemporada>(EN_CURSO_MS, 32);
  private readonly impuestosGuardados = new GuardaConCaducidad<FilaImpuesto[]>(IMPUESTOS_WINCAJA_MS, 32);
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

  /**
   * `[PQ.97]` Las luces de la temporada-año que se está vendiendo. Lo guardado vale si la llave (fechas, día y huella
   * de decisiones) sigue igual. Si las fechas o las decisiones cambian MIENTRAS se calcula (2 réplicas, READ
   * COMMITTED), lo calculado se contesta pero no se guarda: puede ser de cualquiera de los dos estados.
   */
  async enCurso(seasonDateId: string): Promise<EnCursoTemporada> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      const cab = await leerCabeceraEnCurso(trx, tenant, seasonDateId);
      if (!cab) throw new NotFoundException('No encontramos esa temporada.');
      const llave = llaveEnCurso(tenant, cab, await leerHuellaTemporadas(trx, tenant));
      const { valor } = await this.enCursoGuardado.obtener(llave, async () => {
        const t0 = Date.now();
        const r = await this.leerLuces(trx, tenant, seasonDateId);
        if (r.estado === 'no_encontrada') throw new NotFoundException('No encontramos esa temporada.');
        const falta = porNombrar(r);
        const [nombres, temporadas] = await Promise.all([
          leerNombres(trx, tenant, falta.skus), leerTemporadasPorId(trx, tenant, falta.temporadas),
        ]);
        const despues = await leerCabeceraEnCurso(trx, tenant, seasonDateId);
        const guardar = !!despues && llaveEnCurso(tenant, despues, await leerHuellaTemporadas(trx, tenant)) === llave;
        if (!guardar) this.logger.warn(`En curso ${seasonDateId}: las fechas o las decisiones cambiaron durante el cálculo; se contesta sin guardar.`);
        const vista = vistaEnCurso(r, { nombres, temporadas, calculadoAt: new Date().toISOString(), calculoMs: Date.now() - t0 });
        return { valor: vista, guardar };
      }, grupoEnCurso(tenant, seasonDateId));
      return valor;
    });
  }

  /**
   * El cálculo, con los impuestos de Wincaja guardados aparte. Una fuente sin poblar (55000) o que todavía no existe
   * en esa base (42P01) se DICE: no se contesta un vacío que parezca «nada que remate».
   */
  private async leerLuces(trx: Knex.Transaction, tenant: string, seasonDateId: string) {
    const leerImpuestosGuardados = async (skus: readonly string[], rangos: readonly Ventana[]): Promise<FilaImpuesto[]> =>
      (await this.impuestosGuardados.obtener(llaveImpuestos(tenant, skus, rangos), async () => ({
        valor: await leerImpuestos(trx, tenant, skus, rangos), guardar: true,
      }))).valor;
    try {
      return await leerEnCurso(trx, tenant, seasonDateId, {}, { leerImpuestos: leerImpuestosGuardados });
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === '55000' || code === '42P01') {
        throw new ServiceUnavailableException('Una fuente de «En curso» (venta, existencia o costo) no está cargada en esta base: no se pueden calcular las luces. En producción sí lo está.');
      }
      throw e;
    }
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
