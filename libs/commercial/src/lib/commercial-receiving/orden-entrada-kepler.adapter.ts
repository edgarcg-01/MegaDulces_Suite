import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { urlDeServidor, type Env } from '@megadulces/platform-core';

import { escribirOrdenEntrada, renglonesDelVale, valesDeLaOc, type OpcionesDeLaOrden } from './kepler-orden-entrada';
import { cuadrarConElVale, valeParaEscribir, type IntentoDeOrden, type RecibidoDelProducto, type ValeDeLaOc } from './orden-entrada-kepler.pasada';

/**
 * `[PQ.112.6]` E4d — **Escribe la orden de entrada `X-A-40` de una OC en el Kepler vivo de su sucursal, todo o nada.**
 *
 * Una transacción contra `KEPLER_PUSH_URL_NN` (patrón de `KeplerPedidoEstatusBase`, GP.12): busca el vale de la OC
 * (`valesDeLaOc` y `valeParaEscribir`), pone lo recibido en sus renglones (`cuadrarConElVale`, DR31) y llama al escritor
 * (`escribirOrdenEntrada`), que relee todo con el vale bloqueado. Sólo hace COMMIT si el escritor escribió una orden
 * nueva; en cualquier otro caso, ROLLBACK (el folio reservado vuelve al contador). Nunca deja una transacción abierta.
 *
 * ⛔ Nunca se prueba contra el Kepler vivo desde una laptop: el ensayo es `ops/prod/ensayo-orden-entrada-kepler/`, que
 * corre el mismo escritor desde el pod y hace ROLLBACK.
 */
@Injectable()
export class KeplerOrdenEntradaAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerOrdenEntradaAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** La prueba lo reemplaza para no depender de `process.env`. */
  protected get env(): Env { return process.env; }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  async escribir(sucursal: string, ocFolio: string, recibido: readonly RecibidoDelProducto[], opciones: OpcionesDeLaOrden = { frenoPorMes: true }): Promise<IntentoDeOrden> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) return { tipo: 'no_conecta', motivo: srv.motivo, reintentable: false };

    let c: PoolClient;
    try { c = await this.poolDe(srv.valor).connect(); }
    catch (err) { return { tipo: 'no_conecta', motivo: `Kepler (sucursal ${sucursal}) no responde: ${(err as Error).message}`, reintentable: true }; }

    let abierta = false;
    let vale: ValeDeLaOc | null = null;
    try {
      await c.query('BEGIN');
      abierta = true;
      const elegido = valeParaEscribir(await valesDeLaOc(c, sucursal, ocFolio));
      if (elegido.estado !== 'vale') return { tipo: 'sin_vale', caso: elegido.estado, motivo: elegido.motivo };
      vale = elegido.vale;
      const v = { sucursal, serie: vale.serie, folio: vale.folio };
      const delVale = await renglonesDelVale(c, v);
      const cuadre = cuadrarConElVale(delVale, recibido);
      if (!cuadre.ok) {
        return { tipo: 'vale', vale, noCuadra: delVale, res: { ok: false, motivo: `Lo recibido no cuadra con el vale ${vale.folio} (se captura a mano): ${cuadre.diferencias.join('; ')}`, reintentable: false } };
      }
      const res = await escribirOrdenEntrada(c, v, cuadre.valor, opciones);
      if (res.ok && !res.yaExistia) {
        await c.query('COMMIT');
        abierta = false;
        this.logger.log(`[PQ.112.6] ${sucursal} OC ${ocFolio}: orden de entrada XA40-${res.folio} contra el vale ${vale.folio}`);
      }
      return { tipo: 'vale', vale, res };
    } catch (err) {
      // Lanzó (algo cambió entre leer y escribir, un candado, o se perdió la respuesta del COMMIT): con vale, en duda
      // (la siguiente pasada lo reconoce por el vale); sin vale todavía, Kepler no contestó.
      const m = (err as Error)?.message ?? String(err);
      if (vale) return { tipo: 'vale', vale, res: { lanzo: m } };
      return { tipo: 'no_conecta', motivo: `Kepler (sucursal ${sucursal}): ${m}`, reintentable: true };
    } finally {
      if (abierta) await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
  }
}
