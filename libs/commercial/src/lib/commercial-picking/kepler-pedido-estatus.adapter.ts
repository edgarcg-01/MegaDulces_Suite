import { Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { urlDeServidor, type Env } from '@megadulces/platform-core';

import type { ResultadoEscritura, Sentencia } from './kepler-pedido-checado';

/** Errores que pasan solos: Kepler no contesta o alguien tiene el pedido abierto. */
const PASAJERO = /no responde|ECONNREFUSED|ETIMEDOUT|timeout|could not obtain lock|lock_not_available|55P03/i;

/** Lo que cada transición pone: cómo lee, cómo decide y cómo se llama. */
export interface PasosDeEstatus<L> {
  sucursal: string;
  /** Para el log: `01 UD4001-0002781`. */
  pedido: string;
  /** `CHECADO`, `EMBARCADO`. */
  estatus: string;
  leer: (c: PoolClient) => Promise<L>;
  decidir: (leido: L) => { ok: true } | { ok: false; ya_estaba: boolean; motivo: string };
  confirmar: (c: PoolClient, leido: L) => Promise<string | null>;
}

/**
 * `[GP.12.4]` `[GP.12.5]` — **La parte común de pasar de estatus un `U-D-40` en Kepler, todo o nada** (ADR-117,
 * patrón de `KeplerOcCancelAdapter`): un pool por servidor de sucursal (`KEPLER_PUSH_URL_NN`), una transacción,
 * los permisos preguntados antes de escribir y cada sentencia con las filas que DEBE afectar. Cada transición
 * (`KeplerPedidoChecadoAdapter`, `KeplerPedidoEmbarcadoAdapter`) pone su lectura, su regla y sus sentencias.
 */
export abstract class KeplerPedidoEstatusBase implements OnModuleDestroy {
  protected abstract readonly logger: Logger;
  private readonly pools = new Map<string, Pool>();

  /** El ensayo lo reemplaza para no depender de `process.env`. */
  protected get env(): Env { return process.env; }

  protected poolDe(url: string): Pool {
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

  /** Pregunta los permisos y corre las sentencias, todo o nada. `null` = confirmado (COMMIT). */
  protected async ejecutar(c: PoolClient, sucursal: string, accion: string, permisos: string[], sentencias: Sentencia[]): Promise<string | null> {
    const faltan: string[] = [];
    for (const expr of permisos) {
      if ((await c.query(`SELECT (${expr}) ok`)).rows[0]?.ok !== true) faltan.push(expr.replace(/^has_\w+\(current_user, /, '').replace(/\)$/, ''));
    }
    if (faltan.length) {
      await c.query('ROLLBACK');
      return `Kepler (sucursal ${sucursal}) todavía no le da a la Suite el permiso para ${accion} (${faltan.join('; ')}); no se escribió nada`;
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

  /** Conecta, abre la transacción, lee, decide y confirma. Nunca deja una transacción abierta. */
  protected async escribirEstatus<L>(p: PasosDeEstatus<L>): Promise<ResultadoEscritura> {
    const srv = urlDeServidor(p.sucursal, this.env);
    if (!srv.ok) return { estado: 'rechazado', motivo: srv.motivo, reintentable: false };

    let c: PoolClient;
    try { c = await this.poolDe(srv.valor).connect(); }
    catch (err) { return { estado: 'rechazado', motivo: `Kepler (sucursal ${p.sucursal}) no responde: ${(err as Error).message}`, reintentable: true }; }

    let abierta = false;
    try {
      await c.query('BEGIN');
      abierta = true;
      const leido = await p.leer(c);
      const d = p.decidir(leido);
      if (!d.ok) {
        await c.query('ROLLBACK');
        abierta = false;
        return { estado: 'rechazado', motivo: d.motivo, reintentable: false, ya_estaba: d.ya_estaba };
      }
      const motivo = await p.confirmar(c, leido);
      abierta = false;
      if (motivo) return { estado: 'rechazado', motivo, reintentable: /cambió mientras/.test(motivo) };
      this.logger.log(`${p.pedido} → ${p.estatus} en Kepler`);
      return { estado: 'escrito' };
    } catch (err) {
      const m = (err as Error).message;
      return { estado: 'rechazado', motivo: `Kepler (sucursal ${p.sucursal}): ${m}`, reintentable: PASAJERO.test(m) || PASAJERO.test(String((err as { code?: string }).code ?? '')) };
    } finally {
      if (abierta) await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
  }
}
