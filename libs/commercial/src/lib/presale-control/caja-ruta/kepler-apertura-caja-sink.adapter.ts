import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { insertarFila, urlDeServidor, type Env } from '@megadulces/platform-core';

import { filaDeApertura, loEscribio, sinCorte, sinHistoria, sucursalDe, type CajaEnKepler, type TurnoKepler } from './caja-ruta.compuerta';
import type { TurnoParaCorte } from './caja-ruta.corte';

/**
 * `[MCP.71]` — **Abre en Kepler la caja de la ruta: UN renglón en `md.kdpv_folio_caja`.** Anexo TK §19. Capa C2.
 *
 * El estado se lee en el Kepler de la SUCURSAL, nunca en el ODS: la réplica conserva abiertos turnos de septiembre que allá
 * ya no lo están (medido el 2026-12-16).
 *
 * ── Candados, todos abiertos para escribir ──
 *   1. `KEPLER_APERTURA_CAJA_ESCRITURA=encendida`, propia, distinta de la del ticket · 2. `KEPLER_PUSH_URL_NN` · 3. el renglón
 *   `apertura_caja_ruta` de `commercial.kepler_push_switch` (lo revisa el servicio) · 4. la clave de permiso, sin god-mode ·
 *   5. el `GRANT INSERT` (`ops/prod/kepler-grants/mcp71_apertura_caja.sql`).
 *
 * Si Kepler abre la misma caja a la vez y toma el mismo número, la llave primaria rechaza al segundo.
 */
export interface EntregaApertura {
  sucursal: string;
  caja: number;
  abre: string;
  cajera: string;
  turno: string;
  aviso: number;
  maximo: number;
  /** El instante de ESTA apertura, fijado y anotado antes de escribir: con él se reconoce después. */
  dia: string;
  hora: string;
}

export type ResultadoApertura =
  | { estado: 'abierta' | 'ya_estaba'; turno: TurnoKepler }
  /** El COMMIT falló y Kepler no contestó al preguntarle: no se sabe. Nunca se dice «no se abrió». */
  | { estado: 'en_duda'; numero: number; motivo: string }
  | { estado: 'rechazada'; motivo: string };

export function aperturaDeCajaEncendida(env: Env): boolean {
  return (env['KEPLER_APERTURA_CAJA_ESCRITURA'] ?? '').trim() === 'encendida';
}

const CAJA = 'btrim(c1) = $1 AND btrim(c2::text) = $2';
/** Un importe de `md`, venga como número o como texto; vacío es 0. */
const N = (col: string): string => `coalesce(nullif(btrim(${col}::text), '')::numeric, 0)::float8`;
/** Una columna numérica de `md` fuera de la llave (apertura, caja de la nota), venga como `4`, `4.00` o con espacios; lo que no es número no empata y no truena. */
const ENTERO = (col: string): string => `(CASE WHEN btrim(${col}::text) ~ '^[0-9]+(\\.0*)?$' THEN btrim(${col}::text)::numeric END)`;
const COLUMNAS = `c3::int AS numero, (c4::numeric = 1) AS abierto, to_char(c5, 'YYYY-MM-DD') AS dia, btrim(c6) AS hora, btrim(c7) AS abrio,
  btrim(c8) AS cajera, btrim(c13) AS turno, c46::float8 AS aviso, c47::float8 AS maximo`;

@Injectable()
export class KeplerAperturaCajaSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerAperturaCajaSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  protected get env(): Env { return process.env; }

  /** `YYYY-MM-DD` y `HH:MM:SS` en México, del mismo instante. */
  get ahora(): { dia: string; hora: string } {
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
    return { dia: f.slice(0, 10), hora: f.slice(11, 19) };
  }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      p = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 15000, query_timeout: 20000, keepAlive: true });
      // Una conexión ociosa que se cae emite 'error' en el pool; sin quien lo oiga, tira el proceso.
      p.on('error', (e) => this.logger.warn(`Conexión ociosa a Kepler perdida: ${e.message}`));
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  configuracion(sucursal: string): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    if (!aperturaDeCajaEncendida(this.env)) motivos.push('Abrir la caja desde aquí está apagado en el servidor: ábrela en Kepler');
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /** Cómo está la caja, en vivo. `null` = no se pudo preguntar. No escribe. */
  async estado(sucursal: string, caja: number): Promise<CajaEnKepler | null> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) return null;
    let rota: Error | undefined;
    try {
      const c = await this.poolDe(srv.valor).connect();
      try {
        const ultimos = (await c.query(
          `SELECT ${COLUMNAS} FROM md.kdpv_folio_caja WHERE ${CAJA} ORDER BY c3 DESC LIMIT 30`, [sucursal, String(caja)])).rows as TurnoKepler[];
        return {
          ultimo: ultimos[0] ?? null,
          abiertos: await this.abiertos(c, sucursal, caja),
          recientes: [...new Set(ultimos.map((t) => t.cajera).filter(Boolean))],
        };
      } catch (err) {
        // Una conexión que se quedó sin respuesta no vuelve al pool: la siguiente pregunta se colgaría igual.
        rota = err as Error;
        throw err;
      } finally {
        c.release(rota);
      }
    } catch (err) {
      this.logger.error(`No se pudo preguntar a Kepler ${sucursal} por la caja ${caja}: ${(err as Error).message}`);
      return null;
    }
  }

  private async abiertos(c: PoolClient, sucursal: string, caja: number): Promise<TurnoKepler[]> {
    return (await c.query(
      `SELECT ${COLUMNAS} FROM md.kdpv_folio_caja WHERE ${CAJA} AND c4::numeric = 1 ORDER BY c3 DESC`, [sucursal, String(caja)])).rows as TurnoKepler[];
  }

  /** El turno `numero`, si existe. Lanza si Kepler no contesta: «no está» y «no sé» son cosas distintas. */
  async turno(sucursal: string, caja: number, numero: number): Promise<TurnoKepler | null> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) throw new Error(srv.motivo);
    const c = await this.poolDe(srv.valor).connect();
    try {
      await c.query('BEGIN READ ONLY');
      await c.query(`SET LOCAL lock_timeout = '5s'`);
      // El mismo candado de `abrir`: si la transacción anterior sigue viva allá, se espera a que termine.
      await this.candado(c, sucursal, caja);
      const f = (await c.query(
        `SELECT ${COLUMNAS} FROM md.kdpv_folio_caja WHERE ${CAJA} AND c3 = $3`, [sucursal, String(caja), numero])).rows[0] as TurnoKepler | undefined;
      return f ?? null;
    } finally {
      let rota: Error | undefined;
      await c.query('ROLLBACK').catch((x: Error) => { rota = x; });
      c.release(rota);
    }
  }

  /**
   * `[MCP.71] F2b` Lo que el corte de Kepler sumaría del turno `numero` (anexo TK §22.1), en vivo y sin escribir. Lanza si
   * Kepler no contesta: «no hay tickets» y «no sé» son cosas distintas.
   *
   * Tickets: `U-D-10` del punto de venta (`c1`), de la caja (`c5`) y de la apertura (`c80`), con importe (`c16` > 0), como
   * los toma su programa: los cancelados (`c43` = C) no se descartan, sólo se cuentan aparte. Notas: `U-A-21` y `U-A-25` serie 1, de la caja (`c81`) y la apertura (`c80`), sin las canceladas:
   * con ellas el corte da lo contado menos las notas en 363 de 363 (§19.1). Los importes y la apertura se leen como
   * texto, porque los tipos de `md` no son los del ODS.
   *
   * La llave (`c1`…`c5`) se compara con sus tipos, como el escritor del ticket (`kepler-ticket-preventa-sink.adapter.ts`), para
   * que Kepler use su índice: es el Kepler vivo de la sucursal. Después se filtra por la apertura, como su programa de corte.
   */
  async paraElCorte(sucursal: string, caja: number, numero: number): Promise<TurnoParaCorte | null> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) throw new Error(srv.motivo);
    const c = await this.poolDe(srv.valor).connect();
    let rota: Error | undefined;
    try {
      await c.query('BEGIN READ ONLY');
      const ap = (await c.query(
        `SELECT ${N('c9')} AS monto_inicial, ${N('c48')} AS retirado FROM md.kdpv_folio_caja WHERE ${CAJA} AND c3 = $3`,
        [sucursal, String(caja), numero])).rows[0] as { monto_inicial: number; retirado: number } | undefined;
      if (!ap) return null;
      const formas = ['c83', 'c84', 'c85', 'c86', 'c87', 'c88'];
      const t = (await c.query(
        `WITH t AS (
           SELECT ${N('c16')} AS total, btrim(coalesce(c43::text, '')) AS estado, ${formas.map((f) => `${N(f)} AS ${f}`).join(', ')}
             FROM md.kdm1
            WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND ${ENTERO('c80')} = $3::numeric)
         SELECT count(*) FILTER (WHERE total > 0)::int AS n, coalesce(sum(total) FILTER (WHERE total > 0), 0)::float8 AS total,
                count(*) FILTER (WHERE total > 0 AND abs(total - (${formas.join(' + ')})) >= 0.01)::int AS sin_forma,
                count(*) FILTER (WHERE total > 0 AND estado = 'C')::int AS cancelados,
                ${formas.map((f) => `coalesce(sum(${f}) FILTER (WHERE total > 0), 0)::float8 AS ${f}`).join(', ')}
           FROM t`, [sucursal, String(caja), String(numero)])).rows[0] as Record<string, number>;
      const notas = (await c.query(
        `SELECT count(*)::int AS n, coalesce(sum(${N('c16')}), 0)::float8 AS total FROM md.kdm1
          WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 IN (21::numeric, 25::numeric) AND c5 = 1::numeric
            AND ${ENTERO('c81')} = $2::numeric AND ${ENTERO('c80')} = $3::numeric AND btrim(coalesce(c43::text, '')) <> 'C'`,
        [sucursal, String(caja), String(numero)])).rows[0] as { n: number; total: number };
      return {
        montoInicial: Number(ap.monto_inicial), retirado: Number(ap.retirado),
        tickets: {
          n: t.n, total: t.total, sinForma: t.sin_forma, cancelados: t.cancelados,
          efectivo: t.c83, credito: t.c84, debito: t.c85, cheque: t.c86, transferencia: t.c87, nota: t.c88,
        },
        notas: { n: notas.n, total: notas.total },
      };
    } catch (err) {
      rota = err as Error;
      throw err;
    } finally {
      await c.query('ROLLBACK').catch((x: Error) => { rota = rota ?? x; });
      c.release(rota);
    }
  }

  private async candado(c: PoolClient, sucursal: string, caja: number): Promise<void> {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`suite:apertura:${sucursal}:${caja}`]);
  }

  /** El paso que deja escrito. Aparte para que el ensayo corra todo lo demás y termine en ROLLBACK. */
  protected async confirmar(c: PoolClient): Promise<void> {
    await c.query('COMMIT');
  }

  async abrir(e: EntregaApertura): Promise<ResultadoApertura> {
    const conf = this.configuracion(e.sucursal);
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!conf.encendida || !srv.ok) return { estado: 'rechazada', motivo: conf.motivos.join('. ') };
    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      this.logger.error(`[MCP.71] sin conexión a Kepler ${e.sucursal}: ${(err as Error).message}`);
      return { estado: 'rechazada', motivo: `Kepler de ${sucursalDe(e.sucursal)} no contestó y la caja no se abrió: vuelve a intentar` };
    }
    let numero = 0;
    let confirmando = false;
    let rota: Error | undefined;
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '3s'`);
      // Si la red se cae a media apertura, Kepler la deshace solo: sin esto la caja quedaría tomada hasta que muera la conexión.
      await c.query(`SET LOCAL idle_in_transaction_session_timeout = '15s'`);
      await this.candado(c, e.sucursal, e.caja);
      // La última de la caja, bloqueada: un corte en curso en Kepler termina antes de decidir.
      const ultimo = (await c.query(
        `SELECT ${COLUMNAS} FROM md.kdpv_folio_caja WHERE ${CAJA} ORDER BY c3 DESC LIMIT 1 FOR UPDATE`, [e.sucursal, String(e.caja)])).rows[0] as TurnoKepler | undefined;
      const abiertos = await this.abiertos(c, e.sucursal, e.caja);
      if (abiertos.length) {
        await c.query('ROLLBACK');
        const vieja = abiertos.find((t) => t.dia !== e.dia);
        return vieja ? { estado: 'rechazada', motivo: sinCorte(e.caja, vieja) } : { estado: 'ya_estaba', turno: abiertos[0] };
      }
      if (!ultimo) {
        await c.query('ROLLBACK');
        return { estado: 'rechazada', motivo: sinHistoria(e.sucursal, e.caja) };
      }
      numero = ultimo.numero + 1;
      await insertarFila(c, 'md.kdpv_folio_caja', filaDeApertura({ ...e, numero }));
      const quedan = await this.abiertos(c, e.sucursal, e.caja);
      if (quedan.length !== 1 || quedan[0].numero !== numero) throw new Error(`Quedaron ${quedan.length} turnos abiertos en la caja ${e.caja}; se esperaba uno`);
      confirmando = true;
      await this.confirmar(c);
      this.logger.log(`[MCP.71] caja ${e.caja} de la ${e.sucursal}: turno ${numero} abierto`);
      return { estado: 'abierta', turno: quedan[0] };
    } catch (err) {
      const motivo = (err as Error).message;
      this.logger.error(`[MCP.71] abrir la caja ${e.caja} de la ${e.sucursal} falló: ${motivo}`);
      await c.query('ROLLBACK').catch((x: Error) => { rota = x; });
      if (confirmando) return await this.trasUnCommitDudoso(e, numero);
      // Kepler tomó el mismo número en ese instante: se dice lo que quedó, no un error de base.
      if ((err as { code?: string }).code === '23505') {
        const abierto = (await this.estado(e.sucursal, e.caja))?.abiertos[0];
        if (abierto) return { estado: 'ya_estaba', turno: abierto };
      }
      // El texto de la base va al registro; a la pantalla, qué pasó y qué hacer.
      return {
        estado: 'rechazada',
        motivo: (err as { code?: string }).code === '55P03'
          ? 'La caja se está usando en Kepler en este momento y no se abrió: espera un minuto y vuelve a intentar'
          : `Kepler de ${sucursalDe(e.sucursal)} no dejó abrir la caja y no se abrió: avisa a Sistemas`,
      };
    } finally {
      c.release(rota);
    }
  }

  private async trasUnCommitDudoso(e: EntregaApertura, numero: number): Promise<ResultadoApertura> {
    try {
      const t = await this.turno(e.sucursal, e.caja, numero);
      if (!t) return { estado: 'rechazada', motivo: `Kepler de ${sucursalDe(e.sucursal)} no guardó la apertura: se le volvió a preguntar y la caja sigue cerrada. Vuelve a intentar` };
      return { estado: loEscribio(t, e) ? 'abierta' : 'ya_estaba', turno: t };
    } catch (err) {
      return { estado: 'en_duda', numero, motivo: (err as Error).message };
    }
  }
}
