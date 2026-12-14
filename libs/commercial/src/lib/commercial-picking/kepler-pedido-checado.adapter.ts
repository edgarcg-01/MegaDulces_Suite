import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { urlDeServidor, type Env } from '@megadulces/platform-core';

import {
  decidirChecado, llavePedido, permisosChecado, sentenciasChecado, TABLAS_KEPLER,
  type PlanChecado, type PedidoEnKepler, type ResultadoEscritura, type Sentencia, type Tablas,
} from './kepler-pedido-checado';

/** Lo que la bandeja manda escribir. */
export interface ChecadoAKepler {
  sucursal: string;
  serie: number;
  folio: string;
  /** Renglones que tenía el checado en la Suite. */
  renglones: number;
  hora: string;
}

/** Errores que pasan solos: Kepler no contesta o alguien tiene el pedido abierto. */
const PASAJERO = /no responde|ECONNREFUSED|ETIMEDOUT|timeout|could not obtain lock|lock_not_available|55P03/i;

/**
 * `[GP.12.4]` — **Pasa a CHECADO un `U-D-40` en Kepler, todo o nada** (ADR-117, patrón de `KeplerOcCancelAdapter`).
 *
 * La regla vive en `kepler-pedido-checado.ts`; aquí se lee, se decide y se escribe en UNA transacción contra el
 * servidor de la sucursal (`KEPLER_PUSH_URL_NN`). La cabecera se lee con `FOR UPDATE NOWAIT`: si alguien tiene el
 * pedido abierto en Kepler, se rechaza al instante (y se reintenta en la siguiente pasada).
 *
 * ⛔ Nunca se prueba contra el Kepler vivo desde una laptop: el ensayo (`kepler-pedido-checado.ensayo.spec.ts`) corre
 * las MISMAS sentencias sobre copias temporales y hace ROLLBACK, y sólo con `KEPLER_ENSAYO=1`.
 */
@Injectable()
export class KeplerPedidoChecadoAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerPedidoChecadoAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** El ensayo lo reemplaza para no depender de `process.env`. */
  protected get env(): Env { return process.env; }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy() {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  /** El único paso que ESCRIBE. Aparte para que el ensayo corra las mismas sentencias sobre copias. */
  protected async confirmar(c: PoolClient, plan: PlanChecado, tablas: Tablas = TABLAS_KEPLER): Promise<string | null> {
    return this.ejecutar(c, plan.sucursal, permisosChecado(), sentenciasChecado(plan, tablas));
  }

  /** Pregunta los permisos y corre las sentencias, todo o nada. `null` = confirmado (COMMIT). */
  private async ejecutar(c: PoolClient, sucursal: string, permisos: string[], sentencias: Sentencia[]): Promise<string | null> {
    const faltan: string[] = [];
    for (const expr of permisos) {
      if ((await c.query(`SELECT (${expr}) ok`)).rows[0]?.ok !== true) faltan.push(expr.replace(/^has_\w+\(current_user, /, '').replace(/\)$/, ''));
    }
    if (faltan.length) {
      await c.query('ROLLBACK');
      return `Kepler (sucursal ${sucursal}) todavía no le da a la Suite el permiso para pasar a CHECADO (${faltan.join('; ')}); no se escribió nada`;
    }
    for (const s of sentencias) {
      const r = await c.query(s.sql, s.params);
      if (r.rowCount !== s.esperadas) {
        await c.query('ROLLBACK');
        return `Kepler cambió mientras se escribía (${s.que}: ${r.rowCount ?? 0} filas, se esperaban ${s.esperadas}); no se escribió nada`;
      }
    }
    await c.query('COMMIT');
    return null;
  }

  /** Lee el pedido bloqueado. Público para el ensayo, que lo usa contra el Kepler de pruebas. */
  async leer(c: PoolClient, e: ChecadoAKepler): Promise<{ pedido: PedidoEnKepler | null; coincidencias: number }> {
    const h = await c.query(
      `SELECT upper(btrim(c11::text)) estatus, btrim(c43) estado FROM md.kdm1 WHERE ${llavePedido(1)} FOR UPDATE NOWAIT`,
      [e.sucursal, String(e.serie), e.folio]);
    if (h.rowCount !== 1) return { pedido: null, coincidencias: h.rowCount ?? 0 };
    const r = await c.query(
      `SELECT count(*)::int n,
              count(*) FILTER (WHERE NOT (coalesce(btrim(c52::text), '') ~ '^[0-9]+(\\.[0-9]+)?$'))::int sin_surtida
         FROM md.kdm2 WHERE ${llavePedido(1)}`,
      [e.sucursal, String(e.serie), e.folio]);
    return {
      coincidencias: 1,
      pedido: { estatus: h.rows[0].estatus ?? '', estado: h.rows[0].estado ?? '', renglones: r.rows[0].n, sin_surtida: r.rows[0].sin_surtida },
    };
  }

  async escribir(e: ChecadoAKepler): Promise<ResultadoEscritura> {
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'rechazado', motivo: srv.motivo, reintentable: false };

    let c: PoolClient;
    try { c = await this.poolDe(srv.valor).connect(); }
    catch (err) { return { estado: 'rechazado', motivo: `Kepler (sucursal ${e.sucursal}) no responde: ${(err as Error).message}`, reintentable: true }; }

    let abierta = false;
    try {
      await c.query('BEGIN');
      abierta = true;
      const leido = await this.leer(c, e);
      const d = decidirChecado({ ...leido, renglones_suite: e.renglones });
      if (!d.ok) {
        await c.query('ROLLBACK');
        abierta = false;
        return { estado: 'rechazado', motivo: d.motivo, reintentable: false, ya_estaba: d.ya_estaba };
      }
      const motivo = await this.confirmar(c, { sucursal: e.sucursal, serie: e.serie, folio: e.folio, renglones: leido.pedido!.renglones, hora: e.hora });
      abierta = false;
      if (motivo) return { estado: 'rechazado', motivo, reintentable: /cambió mientras/.test(motivo) };
      this.logger.log(`[GP.12.4] ${e.sucursal} UD40${String(e.serie).padStart(2, '0')}-${e.folio} → CHECADO en Kepler`);
      return { estado: 'escrito' };
    } catch (err) {
      const m = (err as Error).message;
      return { estado: 'rechazado', motivo: `Kepler (sucursal ${e.sucursal}): ${m}`, reintentable: PASAJERO.test(m) || PASAJERO.test(String((err as { code?: string }).code ?? '')) };
    } finally {
      if (abierta) await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
  }
}
