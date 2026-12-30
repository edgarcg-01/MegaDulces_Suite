import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { CAPTURISTA_SUITE, tablaCentrosDe, tablaCuentasDe, urlDeServidor, valorDeEnv, type Env } from '@megadulces/platform-core';

import {
  decidirCancelacionGasto, sentenciasCancelacionGasto, type EntradaCancelacionGasto, type PlanCancelacionGasto, type RenglonPolizaLeido,
} from './gasto-kepler.cancelacion';
import { esReintentableGasto } from './kepler-gasto-sink.adapter';
import {
  decidirCancelacionSolicitud, esMarcaDeLaSuite, sentenciasCancelacionSolicitud, type SentenciaKepler,
} from '../solicitud-kepler/solicitud-kepler.cancelacion';

/**
 * `[PGP.265]` R1 C2 — **Cancela en el Kepler vivo el gasto `X-A-10` que escribió la Suite, y después su solicitud, en
 * UNA transacción y en UNA conexión.** La regla y las sentencias son las del C1 (`gasto-kepler.cancelacion.ts`); aquí se
 * lee lo vivo con candado, se decide, se escribe y se comprueba cada sentencia. Plan: anexo de cancelación de gasto §5,
 * «El plan de R1» (`docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md`).
 *
 * ── Cuatro candados, y los cuatro tienen que estar abiertos ───────────────────────────────────────────────────────
 *   1. `KEPLER_GASTO_CANCELACION=encendida` (apagado por default)  2. `KEPLER_PUSH_URL_NN`
 *   3. el renglón `cancelacion_gasto` de `commercial.kepler_push_switch` (lo lee el servicio, en el C2 de la Suite)
 *   4. los permisos en Kepler (`ops/prod/kepler-grants/pgp265_cancelar_gasto.sql`): se preguntan ANTES de leer con
 *      candado, y si falta uno el resultado es `apagado` y dice cuáles. Sin ellos no se toma ninguna fila.
 *
 * ── Lo que lee, con candado (`FOR UPDATE`), antes de decidir ───────────────────────────────────────────────────────
 * El gasto, su solicitud, su cuenta por pagar, los renglones de su póliza y la fila del acreedor en `kdxg`. Sin candado:
 * cuántos renglones tienen el gasto y la solicitud en `kdm6` (el `DELETE` tiene que tocar exactamente ésos), las
 * aplicaciones en `kdxf`, los otros gastos vivos de la solicitud y los departamentos de `kdc3`. Los escritores de pagos
 * corren a la vez (crítica de Codex, punto 3): por eso el cargo se vuelve a leer y se bloquea DENTRO de la transacción, y
 * cada sentencia repite en su `WHERE` lo que se leyó.
 *
 * ── Volver a llamarlo no repite nada ───────────────────────────────────────────────────────────────────────────────
 * Cada llamada lee el Kepler vivo antes de escribir. Si el gasto ya está cancelado (lo canceló esta misma petición y el
 * `COMMIT` no contestó, o lo canceló una persona y el ODS va atrasado):
 *  · y la solicitud también → `ya_estaba`, sin escribir;
 *  · y la solicitud está viva (Kepler la revivió al cancelar el gasto a mano, GOTCHAS §94.2) → se cancela sólo la
 *    solicitud, con la F3 tal cual (`solo_solicitud`). Es lo que la petición pedía.
 * Por eso «en duda» se resuelve volviendo a llamarlo: no hay una segunda ruta que decida a ciegas.
 *
 * Nunca lanza: lo que pase en Kepler se devuelve para guardarlo en la petición.
 */

export function cancelacionDeGastoEncendida(env: Env): boolean {
  return valorDeEnv(env, 'KEPLER_GASTO_CANCELACION') === 'encendida';
}

export const ARCHIVO_DE_PERMISOS = 'ops/prod/kepler-grants/pgp265_cancelar_gasto.sql';

/** Lo que el servicio sabe del vale y de quién cancela. Nada de esto sale de Kepler. */
export interface EntregaCancelacionGasto {
  sucursal: string;
  vale: EntradaCancelacionGasto['vale'];
  /** Quién autoriza (D2): nunca el dueño del vale. */
  autoriza: string;
  /** Hoy y la hora, hora de México (`YYYY-MM-DD`, `HH:MM`): D3 y lo que queda en `c68`/`c69`. */
  hoy: string;
  hora: string;
  /** D4: lo que la Suite encontró pagado o reservado contra el gasto (Caja General, Calendario, anticipo). */
  pagosEnLaSuite: readonly string[];
  /** D8: lo que este gasto sumó a los cargos sin IVA del acreedor; `null` si no los sumó. */
  sinIva: number | null;
}

/** La foto de Kepler ANTES de cancelar: lo único que queda de los renglones que Kepler borra, para la bitácora. */
export interface OriginalDelGasto {
  gasto: { estado: string; total: string; saldo: string; iva: string; capturista: string; fecha: string | null; hora: string } | null;
  renglones: Array<Record<string, unknown>>;
  cargo: { c11: string; c13: string; c17: string; c20: string } | null;
  poliza: { tabla: string; numero: number; renglones: RenglonPolizaLeido[] } | null;
  solicitud: {
    estado: string; total: string; saldo: string; iva: string; marca: string; capturista: string; fecha: string | null; hora: string;
    renglones: Array<Record<string, unknown>>;
  } | null;
}

/** Lo que pasa a `confirmar`, el único paso que confirma en Kepler: el ensayo lo cambia por revisar y ROLLBACK. */
export type EscrituraCancelacionGasto =
  | { tipo: 'gasto'; sucursal: string; plan: PlanCancelacionGasto; sentencias: SentenciaKepler[]; original: OriginalDelGasto; commitEnviado?: boolean }
  | { tipo: 'solicitud'; sucursal: string; folio: string; solicitud: string; sentencias: SentenciaKepler[]; original: OriginalDelGasto; commitEnviado?: boolean };

export type ResultadoCancelacionGasto =
  /** Se cancelaron el gasto y su solicitud, en una transacción. */
  | { estado: 'cancelado'; folio: string; solicitud: string; original: OriginalDelGasto }
  /** El gasto ya estaba cancelado en Kepler; se canceló su solicitud (que Kepler había revivido). */
  | { estado: 'solo_solicitud'; folio: string; solicitud: string; original: OriginalDelGasto }
  /** El gasto y la solicitud ya estaban cancelados: no se escribió nada. */
  | { estado: 'ya_estaba'; folio: string; solicitud: string }
  /** No se intentó: un candado está cerrado. */
  | { estado: 'apagado'; motivo: string }
  /** No se escribió nada. `reintentable` = vale la pena intentar otra vez sin que nadie cambie nada. */
  | { estado: 'rechazado'; motivo: string; reintentable: boolean }
  /**
   * El COMMIT salió y la respuesta no volvió: no se sabe. Volver a llamar lee Kepler y no repite. `original` es la foto de
   * antes de escribir: si el COMMIT sí llegó, es la única que queda de los renglones que Kepler borró (C2b la guarda).
   */
  | { estado: 'en_duda'; motivo: string; original?: OriginalDelGasto };

const LLAVE_XA10 = `c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1`;
const LLAVE_XA15 = `c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1`;
const FOLIO = /^\d{7}$/;
const SUCURSAL = /^\d{2}$/;
const TABLA_POLIZA = /^kdc2\d{4}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

/**
 * Los permisos que la cancelación usa, uno por renglón: tabla (y columnas) y acto. Son los de
 * `pgp265_cancelar_gasto.sql`; la prueba contra Postgres real corre ese archivo y nada más.
 */
export function permisosDeLaCancelacion(tablaPoliza: string): ReadonlyArray<{ que: string; expr: string }> {
  if (!TABLA_POLIZA.test(tablaPoliza)) throw new Error(`Tabla de pólizas inválida: ${tablaPoliza}`);
  const t = `md.${tablaPoliza}`;
  const tc = `md.${tablaCuentasDe(tablaPoliza)}`;
  const tn = `md.${tablaCentrosDe(tablaPoliza)}`;
  const tabla = (rel: string, acto: string) => `has_table_privilege(current_user, '${rel}', '${acto}')`;
  const cols = (rel: string, cs: string[], acto: string) => cs.map((x) => `has_column_privilege(current_user, '${rel}', '${x}', '${acto}')`).join(' AND ');
  return [
    { que: 'SELECT md.kdm1', expr: tabla('md.kdm1', 'SELECT') },
    { que: 'UPDATE (c14, c16, c42, c43, c67, c68, c69) md.kdm1', expr: cols('md.kdm1', ['c14', 'c16', 'c42', 'c43', 'c67', 'c68', 'c69'], 'UPDATE') },
    { que: 'SELECT, DELETE md.kdm6', expr: `${tabla('md.kdm6', 'SELECT')} AND ${tabla('md.kdm6', 'DELETE')}` },
    { que: 'SELECT md.kdxe', expr: tabla('md.kdxe', 'SELECT') },
    { que: 'UPDATE (c11, c17, c20) md.kdxe', expr: cols('md.kdxe', ['c11', 'c17', 'c20'], 'UPDATE') },
    { que: 'SELECT md.kdxf', expr: tabla('md.kdxf', 'SELECT') },
    { que: `SELECT ${t}`, expr: tabla(t, 'SELECT') },
    { que: `UPDATE (c5, c6, c9, c19) ${t}`, expr: cols(t, ['c5', 'c6', 'c9', 'c19'], 'UPDATE') },
    { que: `SELECT, UPDATE ${tc}`, expr: `${tabla(tc, 'SELECT')} AND ${tabla(tc, 'UPDATE')}` },
    { que: `SELECT, UPDATE ${tn}`, expr: `${tabla(tn, 'SELECT')} AND ${tabla(tn, 'UPDATE')}` },
    { que: 'SELECT, UPDATE md.kdxg', expr: `${tabla('md.kdxg', 'SELECT')} AND ${tabla('md.kdxg', 'UPDATE')}` },
    { que: 'SELECT md.kdc3', expr: tabla('md.kdc3', 'SELECT') },
  ];
}

/** Los permisos que faltan, en una sola consulta. Vacío = están todos. */
export async function permisosQueFaltan(c: PoolClient, tablaPoliza: string): Promise<string[]> {
  const ps = permisosDeLaCancelacion(tablaPoliza);
  const r = (await c.query(`SELECT ${ps.map((p, i) => `(${p.expr}) AS p${i}`).join(', ')}`)).rows[0] as Record<string, boolean>;
  return ps.filter((_, i) => r[`p${i}`] !== true).map((p) => p.que);
}

interface FilaGasto {
  folio: string; estado: string; capturista: string; origen: string; solicitud: string; acreedor: string;
  total: string; saldo: string; iva: string; fecha: string; c68: string | null; c69: string;
}
interface FilaSolicitud { folio: string; estado: string; total: string; saldo: string; iva: string; marca: string; capturista: string; c68: string | null; c69: string }

@Injectable()
export class KeplerGastoCancelacionAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerGastoCancelacionAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno, en un getter y no en el constructor (#414). El ensayo y la prueba lo reemplazan. */
  protected get env(): Env { return process.env; }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      // Los mismos tiempos que el escritor del gasto: si la red se cae a media transacción, Kepler suelta los candados
      // del gasto, del cargo y de los acumulados en 15 s.
      p = new Pool({
        connectionString: url, max: 2, connectionTimeoutMillis: 8000, statement_timeout: 30000, query_timeout: 45000,
        idle_in_transaction_session_timeout: 15000, keepAlive: true,
      });
      this.pools.set(url, p);
    }
    return p;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.pools.values()].map((p) => p.end().catch(() => undefined)));
  }

  /** ¿El candado 1 está abierto? Sin esto quien llama ni lo intenta. */
  encendida(): boolean { return cancelacionDeGastoEncendida(this.env); }

  /** Los candados 1 y 2 de una sucursal (la bandera y la conexión), sin conectarse: lo que la Suite revisa antes de reclamar. */
  disponible(sucursal: string): { ok: true } | { ok: false; motivo: string } {
    if (!this.encendida()) return { ok: false, motivo: 'Cancelar gastos en Kepler desde la Suite está apagado en este servidor (KEPLER_GASTO_CANCELACION)' };
    const srv = urlDeServidor(sucursal, this.env);
    return srv.ok ? { ok: true } : { ok: false, motivo: srv.motivo };
  }

  /**
   * Costura para el ensayo: corre con todo leído y decidido, justo ANTES de la primera sentencia. Ahí el ensayo toma la
   * foto de los acumulados que la revisión compara después. En producción no hace nada.
   */
  protected async antesDeEscribir(_c: PoolClient, _w: EscrituraCancelacionGasto): Promise<void> {
    return undefined;
  }

  /**
   * El único paso que CONFIRMA en el ERP (las sentencias ya corrieron dentro de la transacción). Aparte para que el
   * ensayo revise lo que quedó y termine en ROLLBACK aquí.
   */
  protected async confirmar(c: PoolClient, w: EscrituraCancelacionGasto): Promise<void> {
    w.commitEnviado = true;
    await c.query('COMMIT');
  }

  async cancelar(e: EntregaCancelacionGasto): Promise<ResultadoCancelacionGasto> {
    if (!cancelacionDeGastoEncendida(this.env)) return { estado: 'apagado', motivo: 'Cancelar gastos en Kepler desde la Suite está apagado (KEPLER_GASTO_CANCELACION)' };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    // Lo que va a parar a un nombre de tabla o a un candado se valida ANTES de conectarse.
    const folio = String(e.vale?.folio ?? '').trim();
    const solicitud = String(e.vale?.solicitud ?? '').trim();
    const tabla = String(e.vale?.tablaPoliza ?? '').trim();
    const no = (motivo: string): ResultadoCancelacionGasto => ({ estado: 'rechazado', motivo, reintentable: false });
    if (!SUCURSAL.test(e.sucursal)) return no(`Sucursal inválida «${e.sucursal}»`);
    if (!FOLIO.test(folio)) return no('El vale no guarda el folio de un gasto escrito por la Suite: ese gasto se cancela en Kepler');
    if (!FOLIO.test(solicitud)) return no('El vale no guarda el folio de su solicitud');
    if (!TABLA_POLIZA.test(tabla)) return no('El vale no guarda la póliza del gasto');
    if (!FECHA.test(String(e.hoy ?? '')) || !HORA.test(String(e.hora ?? ''))) return no('Falta la fecha o la hora de la cancelación');
    if (!String(e.autoriza ?? '').trim()) return no('No se sabe quién autoriza: no se cancela a ciegas');

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `Kepler ${e.sucursal} no responde: ${(err as Error).message}`, reintentable: true };
    }
    let w: EscrituraCancelacionGasto | null = null;
    try {
      const existe = (await c.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`md.${tabla}`])).rows[0].ok;
      if (!existe) return no(`Kepler (${e.sucursal}) no tiene la tabla de pólizas ${tabla}`);
      // ── Los permisos, ANTES de tomar una sola fila: sin ellos, apagado y cuáles faltan ─────────────────────────────
      const faltan = await permisosQueFaltan(c, tabla);
      if (faltan.length) {
        this.logger.error(`Kepler ${e.sucursal}: faltan permisos para cancelar gastos (${faltan.join(' · ')}); aplicar ${ARCHIVO_DE_PERMISOS}`);
        return { estado: 'apagado', motivo: `Kepler ${e.sucursal} no le da a la Suite los permisos para cancelar gastos (${faltan.join(' · ')}): Sistemas aplica ${ARCHIVO_DE_PERMISOS}` };
      }

      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);

      // ── El gasto, con candado ─────────────────────────────────────────────────────────────────────────────────────
      const gastos = (await c.query(
        `SELECT btrim(c6) AS folio, btrim(c43) AS estado, btrim(c67) AS capturista,
                btrim(c36) || '-' || (c37)::int::text || '-' || (c38)::int::text AS origen, btrim(c39) AS solicitud,
                btrim(c10) AS acreedor, c16::text AS total, c42::text AS saldo, c14::text AS iva,
                to_char(c9, 'YYYY-MM-DD') AS fecha, to_char(c68, 'YYYY-MM-DD') AS c68, btrim(c69) AS c69
           FROM md.kdm1 WHERE c1 = $1 AND ${LLAVE_XA10} AND btrim(c6) = $2 FOR UPDATE`, [e.sucursal, folio])).rows as FilaGasto[];
      const g = gastos[0] ?? null;

      // ── La solicitud, con candado ─────────────────────────────────────────────────────────────────────────────────
      const solicitudes = (await c.query(
        `SELECT btrim(c6) AS folio, btrim(c43) AS estado, c16::text AS total, c42::text AS saldo, c14::text AS iva, btrim(c26) AS marca,
                btrim(c67) AS capturista, to_char(c68, 'YYYY-MM-DD') AS c68, btrim(c69) AS c69
           FROM md.kdm1 WHERE c1 = $1 AND ${LLAVE_XA15} AND btrim(c6) = $2 FOR UPDATE`, [e.sucursal, solicitud])).rows as FilaSolicitud[];
      const s = solicitudes[0] ?? null;
      const renglonesSolicitud = await this.renglones(c, e.sucursal, 15, solicitud);
      const otrosVivos = (await c.query(
        `SELECT btrim(c6) AS folio FROM md.kdm1
          WHERE c1 = $1 AND ${LLAVE_XA10} AND btrim(c36) = 'A' AND c37 = 15 AND c38 = 1 AND btrim(c39) = $2
            AND btrim(c43) <> 'C' AND btrim(c6) <> $3 ORDER BY 1`, [e.sucursal, solicitud, folio])).rows.map((x: { folio: string }) => x.folio);

      const fotoSolicitud = s ? {
        estado: s.estado, total: s.total, saldo: s.saldo, iva: s.iva, marca: s.marca, capturista: s.capturista, fecha: s.c68, hora: s.c69,
        renglones: renglonesSolicitud,
      } : null;

      // ── El gasto ya cancelado: se averigua la solicitud y no se repite nada ──────────────────────────────────────
      if (g && g.estado === 'C') {
        return await this.conElGastoYaCancelado(c, e, g, s, fotoSolicitud, otrosVivos, (x) => { w = x; });
      }

      const renglonesGasto = await this.renglones(c, e.sucursal, 10, folio);
      const acreedor = g?.acreedor ?? '';
      const cargos = (await c.query(
        `SELECT c11::text AS c11, c13::text AS c13, c17::text AS c17, c20::text AS c20 FROM md.kdxe
          WHERE btrim(c1) = $1 AND btrim(c2) = $3 AND btrim(c3) = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2 FOR UPDATE`,
        [e.sucursal, folio, acreedor])).rows as Array<{ c11: string; c13: string; c17: string; c20: string }>;
      const aplicaciones = Number((await c.query(
        `SELECT count(*)::int AS n FROM md.kdxf f
          WHERE btrim(f.c1) = $1 AND btrim(f.c2) = $3 AND f.c7 = 10 AND f.c8 = 1 AND ltrim(btrim(f.c9), '0') = ltrim($2, '0')`,
        [e.sucursal, folio, acreedor])).rows[0].n);
      const poliza = Number.isInteger(e.vale.poliza) && Number(e.vale.poliza) > 0
        ? (await c.query(
          `SELECT to_char(c2, 'YYYY-MM-DD') AS c2, btrim(c3) AS c3, btrim(c4) AS c4, c5::text AS c5,
                  btrim(c13) AS c13, btrim(c20) AS c20, btrim(c21) AS c21
             FROM md.${tabla}
            WHERE btrim(c8) = 'D' AND c1 = $1 AND btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND c18 = 1 AND btrim(c19) = $2
            ORDER BY c10 FOR UPDATE`, [e.vale.poliza, folio])).rows as RenglonPolizaLeido[]
        : [];
      const filasAcreedor = (await c.query(
        `SELECT 1 FROM md.kdxg WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2 FOR UPDATE`, [e.sucursal, acreedor])).rowCount ?? 0;
      const departamentos = new Set((await c.query('SELECT DISTINCT btrim(c1) AS c1 FROM md.kdc3')).rows.map((x: { c1: string }) => x.c1));

      const entrada: EntradaCancelacionGasto = {
        sucursal: e.sucursal, hoy: e.hoy, vale: e.vale, autoriza: e.autoriza, coincidencias: gastos.length,
        gasto: g ? {
          folio: g.folio, estado: g.estado, capturista: g.capturista, origen: g.origen, solicitud: g.solicitud, acreedor: g.acreedor,
          total: g.total, saldo: g.saldo, fecha: g.fecha, renglones: renglonesGasto.length,
        } : null,
        cargos, aplicaciones, pagosEnLaSuite: e.pagosEnLaSuite ?? [], poliza,
        solicitud: s ? { folio: s.folio, estado: s.estado, total: s.total, saldo: s.saldo, marca: s.marca } : null,
        otrosGastosVivos: otrosVivos, filasAcreedor, sinIva: e.sinIva ?? null,
      };
      const d = decidirCancelacionGasto(entrada);
      if (!d.ok) {
        await c.query('ROLLBACK');
        return no(d.motivo);
      }
      // `d.ok` garantiza gasto y solicitud.
      const gg = g as FilaGasto;
      const ss = s as FilaSolicitud;
      const plan: PlanCancelacionGasto = {
        sucursal: e.sucursal, folio, solicitud, acreedor, total: gg.total, saldo: gg.saldo, renglones: renglonesGasto.length,
        tablaPoliza: tabla, poliza: Number(e.vale.poliza), polizaLeida: poliza, departamentos, sinIva: e.sinIva ?? null,
        solicitudCancelacion: { marca: esMarcaDeLaSuite(ss.marca) ? ss.marca : null, renglones: renglonesSolicitud.length },
        capturista: CAPTURISTA_SUITE, fecha: e.hoy, hora: e.hora,
      };
      const original: OriginalDelGasto = {
        gasto: { estado: gg.estado, total: gg.total, saldo: gg.saldo, iva: gg.iva, capturista: gg.capturista, fecha: gg.c68, hora: gg.c69 },
        renglones: renglonesGasto, cargo: cargos[0], poliza: { tabla, numero: Number(e.vale.poliza), renglones: poliza },
        solicitud: fotoSolicitud,
      };
      w = { tipo: 'gasto', sucursal: e.sucursal, plan, sentencias: sentenciasCancelacionGasto(plan), original };
      const fallo = await this.escribir(c, w);
      if (fallo) return fallo;
      await this.confirmar(c, w);
      this.logger.log(`Gasto ${e.sucursal}/X-A-10/${folio} y su solicitud ${solicitud} cancelados en Kepler desde la Suite (autorizó ${e.autoriza}; póliza ${tabla} D ${e.vale.poliza} en BAJA)`);
      return { estado: 'cancelado', folio, solicitud, original };
    } catch (err) {
      const motivo = (err as Error).message;
      if (w?.commitEnviado) {
        this.logger.error(`Cancelación del gasto ${e.sucursal}/${folio}: el COMMIT salió hacia Kepler y no hubo respuesta (${motivo}). EN DUDA: volver a intentarlo lee Kepler y no repite`);
        return { estado: 'en_duda', motivo, original: w.original };
      }
      await c.query('ROLLBACK').catch(() => undefined);
      if (String((err as { code?: string }).code ?? '') === '42501') {
        return { estado: 'apagado', motivo: `Kepler ${e.sucursal} no le da permiso a la Suite (${motivo}): Sistemas aplica ${ARCHIVO_DE_PERMISOS}` };
      }
      const reintentable = esReintentableGasto(err);
      this.logger.error(`Cancelación del gasto ${e.sucursal}/${folio} rechazada por Kepler${reintentable ? ' (se puede reintentar)' : ''}: ${motivo}`);
      return { estado: 'rechazado', motivo: `Kepler ${e.sucursal} no canceló el gasto: ${motivo}`, reintentable };
    } finally {
      c.release();
    }
  }

  /** Los renglones (`kdm6`) de un documento, como fotos. Sin `FOR UPDATE`: pediría UPDATE sobre `kdm6`. */
  private async renglones(c: PoolClient, sucursal: string, tipo: 10 | 15, folio: string): Promise<Array<Record<string, unknown>>> {
    return (await c.query(
      `SELECT row_to_json(l) AS r FROM md.kdm6 l WHERE l.c1 = $1 AND l.c2 = 'X' AND l.c3 = 'A' AND l.c4 = $2 AND l.c5 = 1 AND btrim(l.c6) = $3 ORDER BY l.c7`,
      [sucursal, tipo, folio])).rows.map((x: { r: Record<string, unknown> }) => x.r);
  }

  /** Corre las sentencias en orden; la primera que no toca sus filas deshace todo. `null` = todas tocaron lo suyo. */
  private async escribir(c: PoolClient, w: EscrituraCancelacionGasto): Promise<ResultadoCancelacionGasto | null> {
    await this.antesDeEscribir(c, w);
    for (const x of w.sentencias) {
      const r = await c.query(x.sql, x.params);
      if (r.rowCount !== x.esperadas) {
        await c.query('ROLLBACK');
        return {
          estado: 'rechazado', reintentable: true,
          motivo: `Al cancelar, ${x.que} tocó ${r.rowCount} filas en lugar de ${x.esperadas}: alguien lo cambió en Kepler a la vez; no se escribió nada`,
        };
      }
    }
    return null;
  }

  /**
   * El gasto ya está cancelado en Kepler. Sólo se toca la solicitud, y sólo si sigue viva y no tiene otro gasto: si la
   * sucursal ya rehízo el gasto, la petición vieja no toca el nuevo.
   */
  private async conElGastoYaCancelado(
    c: PoolClient, e: EntregaCancelacionGasto, g: FilaGasto, s: FilaSolicitud | null, fotoSolicitud: OriginalDelGasto['solicitud'],
    otrosVivos: readonly string[], guardar: (w: EscrituraCancelacionGasto) => void,
  ): Promise<ResultadoCancelacionGasto> {
    const folio = String(e.vale.folio);
    const solicitud = String(e.vale.solicitud);
    const no = async (motivo: string): Promise<ResultadoCancelacionGasto> => {
      await c.query('ROLLBACK');
      return { estado: 'rechazado', motivo, reintentable: false };
    };
    // Que sea el gasto de ESTE vale (quien lo cancela en Kepler reescribe `c67`: aquí no se exige `SUITE`).
    if (g.solicitud !== solicitud || g.origen !== 'A-15-1') return no(`El gasto ${folio} no viene de la solicitud ${solicitud} del vale: no se toca un documento ajeno`);
    if (!s) return no(`Kepler no tiene la solicitud ${solicitud} del gasto`);
    if (s.estado === 'C') {
      await c.query('ROLLBACK');
      return { estado: 'ya_estaba', folio, solicitud };
    }
    const autoriza = String(e.autoriza ?? '').trim();
    const dueno = String(e.vale.dueno ?? '').trim();
    if (!dueno || autoriza === dueno) return no('Nadie autoriza la cancelación de su propio gasto: la autoriza otra persona con el permiso (D2)');
    if (otrosVivos.length) return no(`El gasto ${folio} ya estaba cancelado y la solicitud ${solicitud} tiene otro gasto vivo (${otrosVivos.slice(0, 3).join(', ')}): la sucursal lo rehízo; no se toca`);
    // La regla de la F3, tal cual: la marca del vale tiene que ser la de la solicitud, y en A o N.
    const d = decidirCancelacionSolicitud({ coincidencias: 1, solicitud: { folio: s.folio, estado: s.estado, marca: s.marca }, marcaDelVale: e.vale.marca, gastosVivos: [] });
    if (!d.ok) return no(d.motivo);
    const marca = esMarcaDeLaSuite(s.marca) ? s.marca : null;
    const renglones = fotoSolicitud?.renglones.length ?? 0;
    const w: EscrituraCancelacionGasto = {
      tipo: 'solicitud', sucursal: e.sucursal, folio, solicitud,
      sentencias: sentenciasCancelacionSolicitud({
        sucursal: e.sucursal, folio: solicitud, estado: s.estado, marca, total: marca === null ? s.total : null, renglones,
        capturista: CAPTURISTA_SUITE, fecha: e.hoy, hora: e.hora,
      }),
      original: { gasto: null, renglones: [], cargo: null, poliza: null, solicitud: fotoSolicitud },
    };
    guardar(w);
    const fallo = await this.escribir(c, w);
    if (fallo) return fallo;
    await this.confirmar(c, w);
    this.logger.log(`Gasto ${e.sucursal}/X-A-10/${folio} ya estaba cancelado en Kepler; su solicitud ${solicitud} cancelada desde la Suite (autorizó ${e.autoriza})`);
    return { estado: 'solo_solicitud', folio, solicitud, original: w.original };
  }
}
