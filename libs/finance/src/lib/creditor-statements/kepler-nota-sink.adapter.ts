import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { normalizarSucursal, reservarFolioKepler, urlDeServidor, valorDeEnv, type Env, type FolioReservado, type Resolucion } from '@megadulces/platform-core';

import type { ProveedorKepler } from '../payment-calendar/kepler-pago/pago-kepler.armador';
import { columnasKdc126, periodoSinAbrir, tablaCuentasDe, tablaPolizaDelMes } from '../shared/kepler-contable';
import { clonarFila, insertarCompleta, sumarAcumuladoAcreedor } from '../shared/kepler-filas';
import { FORMA_NOTA, TIPO_NOTA, armarNotaKepler, fechaDeLaNota, type FacturaANotar, type NotaDelSat, type PlanNotaKepler } from './nota-kepler.armador';

/**
 * `[ECA.11]` R0 — **Escribe en Kepler la nota de crédito del SAT como `X-D-55`, con su póliza y sus acumulados.**
 * Plan: `FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md` §8.7 y §8.15.
 *
 * ⛔ **Nace para el ensayo de R0, apagado y sin quién lo llame**: ningún módulo lo registra y ningún endpoint lo usa.
 * Edgar condicionó R1 («Aplicar en Kepler») a ver primero este ensayo (2026-12-10); hasta entonces sólo lo corren el
 * ensayo en una copia de la base (`database/scripts/eca11-ensayo-local.js`) y el de `md` con ROLLBACK
 * (`ops/prod/ensayo-nota-kepler/`).
 *
 * Las escrituras, en UNA transacción, como las hace Kepler (medido en la `00`, §8.7 y §8.15):
 *   `kdm1` (clon de una `X-D-55` capturada por una persona) · `kdxe` (su renglón `D`, clon) · `kdxf` y `kdm5` (una por
 *   factura) · `kdxe.c20` de cada factura (baja su saldo) · el contador `KFXD5501.NN` · la póliza D en `kdc2AAMM`
 *   (forma A, clon de un renglón de nota) · `kdc126` (cuenta y mayor) · `kdxg` (el abono del acreedor; sube `c4` y `c6`).
 *
 * ── Cuatro candados, y los cuatro tienen que estar abiertos ───────────────────────────────────────────────────────
 *   1. `KEPLER_NOTA_ESCRITURA=encendida` (apagado por default)  2. `KEPLER_PUSH_URL_NN`
 *   3. `KEPLER_NOTA_TEMPLATE_FOLIO_NN`: la `X-D-55` plantilla, elegida leyéndola entera (sin default en ningún servidor)
 *   4. los `GRANT` en Kepler (`ops/prod/kepler-grants/eca11_nota_sat.sql`). Sin ellos: `apagado`.
 *
 * ⛔ **Idempotente por el UUID del SAT** (D4): la nota lleva `UUID <uuid>` en las observaciones (`c24`). Antes de
 * escribir, y otra vez con el candado del contador tomado, se busca una `X-D-55` viva con ese UUID; si existe, no se
 * escribe otra. Una nota capturada a mano SIN el UUID no se ve así: ésa la cubre D3 (la persona la da de baja antes).
 *
 * Nunca lanza: lo que pase en Kepler se devuelve para guardarlo.
 */

export function escrituraDeNotaEncendida(env: Env): boolean {
  return valorDeEnv(env, 'KEPLER_NOTA_ESCRITURA') === 'encendida';
}

/** La `X-D-55` plantilla de ese servidor: `KEPLER_NOTA_TEMPLATE_FOLIO_<NN>` (y `_SERIE_<NN>`, default `1`). Sin default. */
export function plantillaNotaDe(sucursal: string, env: Env): Resolucion<{ serie: string; folio: string }> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const folio = valorDeEnv(env, `KEPLER_NOTA_TEMPLATE_FOLIO_${n.valor}`);
  const serie = valorDeEnv(env, `KEPLER_NOTA_TEMPLATE_SERIE_${n.valor}`) || '1';
  if (!/^\d{7}$/.test(folio)) return { ok: false, motivo: `Falta KEPLER_NOTA_TEMPLATE_FOLIO_${n.valor}: no hay nota plantilla elegida en el servidor ${n.valor}` };
  if (!/^\d{1,2}$/.test(serie)) return { ok: false, motivo: `KEPLER_NOTA_TEMPLATE_SERIE_${n.valor} inválida «${serie}»` };
  return { ok: true, valor: { serie, folio } };
}

export interface EntregaNotaKepler {
  /** El servidor y almacén de las facturas (una sola sucursal por nota). */
  sucursal: string;
  /** La clave del acreedor en Kepler (`kdxd.c2`). */
  acreedor: string;
  /** La nota como la timbró el proveedor (`fiscal.cfdis` + su XML). */
  nota: NotaDelSat;
  /** `YYYY-MM-DD`: la fecha del timbrado (D4 decide con ella la fecha del documento). */
  timbrado: string;
  /** Cuándo la escribe la Suite, hora de México. */
  capturadoEn: { fecha: string; hora: string };
  /** `kdm1.c12`: lo elige la persona que aprueba (D1). */
  concepto: string;
  /** Las facturas, en orden (la que la nota relaciona primero, D5), con lo que se le aplica a cada una. */
  facturas: { tipo: number; subtipo: number; folio: string; aplicado: number }[];
  /** D5: el folio de Kepler de la factura original, si la nota se aplica a otra. */
  facturaOriginal?: string | null;
  /** Quién aprobó «Aplicar en Kepler»: sólo para la bitácora. */
  aprobadoPor: string;
}

/** Lo que `confirmar` pasa de las temporales a Kepler. */
export interface EscrituraNotaKepler {
  sucursal: string;
  serie: string;
  folio: string;
  /** `kdc2AAMM` del mes de la captura (validada: `^kdc2\d{4}$`). */
  tablaPoliza: string;
  /** El número de la póliza D (`c1`): MAX+1 de la tabla del mes, como el gasto (`[PGP.123]` G.1). */
  poliza: number;
  plan: PlanNotaKepler;
  contador: FolioReservado;
  /** Lo marca `confirmar` justo antes del COMMIT: un error después de esto deja la escritura EN DUDA. */
  commitEnviado?: boolean;
}

export type ResultadoNotaKepler =
  | { estado: 'escrito'; sucursal: string; folio: string; poliza: number; tablaPoliza: string; total: number;
    contador: { llave: string; antes: string; nuevo: string; atrasado: boolean } }
  /** Kepler ya tiene una `X-D-55` viva con ese UUID: no se escribió otra. */
  | { estado: 'ya_estaba'; sucursal: string; folio: string; capturo: string }
  /** No se intentó: un candado está cerrado. */
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string; reintentable: boolean }
  /** El COMMIT salió y la respuesta no volvió: no se sabe. NO se reintenta sin buscar la nota por su UUID. */
  | { estado: 'en_duda'; motivo: string };

export type NotaEnKepler = { ok: true; encontrada: { folio: string; capturo: string } | null } | { ok: false; motivo: string };

/** Errores que se arreglan solos esperando (los del escritor del gasto). */
export function esReintentableNota(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  if (['55P03', '23505', '57014', '57P01', '57P03', '40P01', '40001', '08000', '08003', '08006', '08001', '08004'].includes(String(e?.code ?? ''))) return true;
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'EPIPE'].includes(String(e?.code ?? ''))) return true;
  return /Connection terminated|timeout exceeded when trying to connect|connect ETIMEDOUT/i.test(String(e?.message ?? ''));
}

const LLAVE_XD55 = `c2 = 'X' AND c3 = 'D' AND c4 = ${TIPO_NOTA}`;
/** Una `X-D-55` viva de la sucursal `$1` con el UUID `$2` en sus observaciones. */
const NOTA_CON_UUID = `SELECT btrim(c6) AS folio, btrim(c67) AS capturo FROM md.kdm1
  WHERE c1 = $1 AND ${LLAVE_XD55} AND btrim(c43) <> 'C' AND upper(c24) LIKE '%UUID ' || upper($2) || '%' ORDER BY c6`;
const TABLA_POLIZA = /^kdc2\d{4}$/;
const UUID_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

/** `YYYY-MM-DD` del día 15 del mes anterior: para buscar la fila base de la póliza si el mes no tiene notas todavía. */
function mesAnterior(fecha: string): string {
  const a = Number(fecha.slice(0, 4)), m = Number(fecha.slice(5, 7));
  return m === 1 ? `${a - 1}-12-15` : `${a}-${String(m - 1).padStart(2, '0')}-15`;
}

@Injectable()
export class KeplerNotaSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerNotaSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno, en un getter y no en el constructor (#414). El ensayo y la prueba lo reemplazan. */
  protected get env(): Env { return process.env; }

  private poolDe(url: string): Pool {
    let p = this.pools.get(url);
    if (!p) {
      // Los tiempos del escritor del gasto: si la red se cae a media transacción, Kepler suelta el candado del contador en 15 s.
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

  encendida(): boolean { return escrituraDeNotaEncendida(this.env); }

  /** Costura para las pruebas: corre justo ANTES del candado del contador (ahí una prueba mete «otra» nota con el mismo UUID). */
  protected async antesDelCandado(_e: EntregaNotaKepler): Promise<void> {
    return undefined;
  }

  /**
   * El único paso que ESCRIBE en el ERP. Aparte para que el ensayo de `md` corra todo el SQL real y termine en ROLLBACK
   * aquí, con la revisión (`kepler-nota-sink.revision.ts`) en su lugar.
   */
  protected async confirmar(c: PoolClient, w: EscrituraNotaKepler): Promise<void> {
    if (!TABLA_POLIZA.test(w.tablaPoliza)) throw new Error(`Tabla de pólizas inválida: ${w.tablaPoliza}`);
    const plan = w.plan;
    const pasa = async (sql: string, esperadas: number, que: string) => {
      const x = await c.query(sql);
      if (x.rowCount !== esperadas) throw new Error(`${que} pasó ${x.rowCount} filas a Kepler: se esperaban ${esperadas}`);
    };
    await pasa('INSERT INTO md.kdm1 SELECT * FROM _h', 1, 'La nota (kdm1)');
    await pasa('INSERT INTO md.kdm5 SELECT * FROM _m5', plan.kdm5.length, 'Los renglones (kdm5)');
    await pasa('INSERT INTO md.kdxe SELECT * FROM _e', 1, 'La cuenta por pagar (kdxe)');
    await pasa('INSERT INTO md.kdxf SELECT * FROM _f', plan.kdxf.length, 'Las aplicaciones (kdxf)');
    await pasa(`INSERT INTO md.${w.tablaPoliza} SELECT * FROM _p`, plan.poliza.renglones.length, `La póliza (${w.tablaPoliza})`);

    // El saldo de cada factura, exigiendo que todavía alcance (D6: nunca se sobreaplica).
    for (const s of plan.saldos) {
      const r = await c.query(
        `UPDATE md.kdxe SET c20 = c20 - $1
          WHERE btrim(c1) = $2 AND btrim(c2) = $3 AND c3 = 'A' AND btrim(c4::text) = $4 AND btrim(c5::text) = $5 AND c6 = $6
            AND c20 >= $1 - 0.005`,
        [s.menos, s.almacen, s.acreedor, String(s.tipo), String(s.subtipo), s.folio]);
      if (r.rowCount !== 1) throw new Error(`La factura ${s.tipo}-${s.subtipo}-${s.folio} de ${w.sucursal} ya no debe ${s.menos.toFixed(2)}: otro documento se adelantó`);
    }

    // El número de la póliza se leyó como MAX+1: si otro documento lo tomó mientras tanto, no se escribe.
    const ajenas = (await c.query(
      `SELECT count(*)::int n FROM md.${w.tablaPoliza}
        WHERE c8 = 'D' AND c1 = $1 AND NOT (btrim(c15) = 'X' AND btrim(c16) = 'D' AND c17 = ${TIPO_NOTA} AND btrim(c19) = $2)`,
      [w.poliza, w.folio])).rows[0].n;
    if (ajenas) throw Object.assign(new Error(`Otro documento tomó el número de póliza D ${w.poliza} en ${w.tablaPoliza}`), { code: '23505' });

    // Los acumulados (§8.15): kdc126 por cuenta y mayor, en el mes de la póliza; kdxg en el mes del documento.
    const a = plan.acumulados;
    const tablaCuentas = tablaCuentasDe(w.tablaPoliza);
    const k = columnasKdc126(a.mes);
    for (const m of a.cuentas) {
      const x = await c.query(
        `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} + $1, ${k.cargo[1]} = ${k.cargo[1]} + $1,
                              ${k.abono[0]} = ${k.abono[0]} + $2, ${k.abono[1]} = ${k.abono[1]} + $2
          WHERE btrim(c1) = $3`, [m.cargo, m.abono, m.cuenta]);
      if (x.rowCount !== 1) throw new Error(`La cuenta ${m.cuenta} (${tablaCuentas}) trae ${x.rowCount} filas en ${w.sucursal}: se esperaba una`);
    }
    await sumarAcumuladoAcreedor(c, {
      sucursal: w.sucursal, acreedor: a.acreedor, columna: a.kdxg.columna, importe: a.abonoAcreedor, fecha: a.kdxg.fecha, fechas: a.kdxg.fechas,
    });

    w.commitEnviado = true;
    await c.query('COMMIT');
  }

  /** **¿Kepler ya tiene una `X-D-55` viva con este UUID?** Sólo lectura. Si no se puede preguntar, `ok: false`: no se reintenta. */
  async buscarNota(sucursal: string, uuid: string): Promise<NotaEnKepler> {
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) return { ok: false, motivo: srv.motivo };
    let c: PoolClient | null = null;
    try {
      c = await this.poolDe(srv.valor).connect();
      return { ok: true, encontrada: (await c.query(NOTA_CON_UUID, [sucursal, uuid.trim()])).rows[0] ?? null };
    } catch (err) {
      return { ok: false, motivo: `No se pudo preguntar a Kepler ${sucursal} por la nota ${uuid}: ${(err as Error).message}` };
    } finally {
      c?.release();
    }
  }

  async entregar(e: EntregaNotaKepler): Promise<ResultadoNotaKepler> {
    if (!escrituraDeNotaEncendida(this.env)) return { estado: 'apagado', motivo: 'La escritura de notas a Kepler está apagada (KEPLER_NOTA_ESCRITURA)' };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    const pl = plantillaNotaDe(e.sucursal, this.env);
    if (!pl.ok) return { estado: 'apagado', motivo: pl.motivo };
    const { serie, folio: folioPlantilla } = pl.valor;
    const uuid = String(e.nota?.uuid ?? '').trim();
    if (!UUID_RE.test(uuid)) return { estado: 'rechazado', motivo: `UUID de la nota inválido «${uuid}»: sin él no hay idempotencia`, reintentable: false };
    const hoy = e.capturadoEn.fecha;
    const tablaPoliza = tablaPolizaDelMes(hoy);
    if (!tablaPoliza) return { estado: 'rechazado', motivo: `Fecha de captura inválida «${hoy}»`, reintentable: false };
    // D4: la fecha del timbrado si cae en el mes en curso (el único abierto para la forma A); si no, la de hoy.
    const fecha = fechaDeLaNota(e.timbrado, hoy, `${hoy.slice(0, 8)}01`);

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `Kepler ${e.sucursal} no responde: ${(err as Error).message}`, reintentable: true };
    }
    const w: Partial<EscrituraNotaKepler> = {};
    try {
      // ── Antes de nada: ¿ya está? (el UUID vuelve idempotente el reintento y el doble clic) ─────────────────────────
      const ya = (await c.query(NOTA_CON_UUID, [e.sucursal, uuid])).rows[0];
      if (ya) return { estado: 'ya_estaba', sucursal: e.sucursal, folio: ya.folio, capturo: ya.capturo };
      // [PGP.267] Apagado y no rechazado: se resuelve cuando Kepler abre el periodo o se corre el permiso, y no gasta intentos.
      const sinAbrir = await periodoSinAbrir(c, e.sucursal, tablaPoliza);
      if (sinAbrir) return { estado: 'apagado', motivo: sinAbrir };

      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);
      const rechazar = async (motivo: string, reintentable = false): Promise<ResultadoNotaKepler> => {
        await c.query('ROLLBACK');
        return { estado: 'rechazado', motivo, reintentable };
      };

      // ── El acreedor: el catálogo de ESTE servidor; el domicilio, del último documento suyo ──────────────────────
      // El NOMBRE es el del catálogo (`kdxd.c3`): Kepler copia el que el catálogo tiene al capturar (medido en las 385
      // X-D-55 de la 00 desde agosto, 2026-12-13: las 9 que no casan con el catálogo de hoy llevan el mismo nombre que el
      // documento siguiente del acreedor, o sea que el catálogo cambió después; y la 0001570 se capturó justo después de
      // un cambio de nombre, que el «último documento» no ve). El domicilio sí es el del último documento: 381 de 381.
      const d = (await c.query(
        `SELECT btrim(c2) c2, btrim(c3) c3, btrim(coalesce(c10,'')) rfc, btrim(coalesce(c4,'')) dom, c16::text dias FROM md.kdxd WHERE btrim(c2) = $1 LIMIT 1`,
        [e.acreedor])).rows[0];
      if (!d) return await rechazar(`Kepler (${e.sucursal}) no tiene al acreedor ${e.acreedor} en su catálogo (kdxd)`);
      const prev = (await c.query(
        `SELECT coalesce(c22,'') c22, coalesce(c32,'') c32, coalesce(c33,'') c33, coalesce(c34,'') c34, coalesce(c35,'') c35
           FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 IN (25, 26, ${TIPO_NOTA}) AND btrim(c10) = $2 AND btrim(c43) <> 'C'
          ORDER BY c9 DESC, c6 DESC LIMIT 1`, [e.sucursal, e.acreedor])).rows[0];
      const dias = Number(d.dias);
      const proveedor: ProveedorKepler = {
        codigo: d.c2,
        // El RFC del catálogo (R6.0 lo completa) y, si falta, el del último documento: contra él se compara el del SAT.
        rfc: d.rfc || String(prev?.c22 ?? '').trim(),
        nombre: d.c3 || String(prev?.c32 ?? '').trim(),
        domicilio: prev ? [prev.c33, prev.c34, prev.c35] : [d.dom, '', ''],
        dias: Number.isFinite(dias) ? dias : null,
      };

      // ── Las facturas, con su saldo de HOY en Kepler ─────────────────────────────────────────────────────────────
      const facturas: FacturaANotar[] = [];
      for (const f of e.facturas) {
        const k = (await c.query(
          `SELECT btrim(c1) almacen, btrim(coalesce(c16,'')) referencia, c20::float8 saldo, to_char(c7, 'YYYY-MM-DD') fecha FROM md.kdxe
            WHERE btrim(c2) = $1 AND c3 = 'A' AND btrim(c4::text) = $2 AND btrim(c5::text) = $3 AND c6 = $4`,
          [e.acreedor, String(f.tipo), String(f.subtipo), f.folio])).rows;
        if (k.length !== 1) return await rechazar(`La factura ${f.tipo}-${f.subtipo}-${f.folio} de ${e.acreedor} aparece ${k.length} veces en Kepler (${e.sucursal})`);
        facturas.push({ almacen: k[0].almacen, tipo: f.tipo, subtipo: f.subtipo, folio: f.folio, saldo: k[0].saldo, referencia: k[0].referencia, aplicado: f.aplicado, fecha: k[0].fecha });
      }

      const armado = armarNotaKepler({
        sucursal: e.sucursal, fecha, capturado: hoy, hora: e.capturadoEn.hora, concepto: e.concepto,
        nota: e.nota, proveedor, facturas, facturaOriginal: e.facturaOriginal ?? null,
      });
      if (!armado.ok) return await rechazar(armado.motivos.join(' · '));
      const plan = armado.plan;

      // ── Lo que Kepler CREARÍA si faltara, la Suite no lo crea: la fila de cada cuenta (y su mayor) en kdc126 ─────
      const cuentas = plan.acumulados.cuentas.map((m) => m.cuenta);
      const hay = (await c.query(`SELECT btrim(c1) AS c1, count(*)::int AS n FROM md.${tablaCuentasDe(tablaPoliza)} WHERE btrim(c1) = ANY($1::text[]) GROUP BY 1`, [cuentas])).rows as { c1: string; n: number }[];
      const faltan = cuentas.filter((x) => !hay.some((h) => h.c1 === x && h.n === 1));
      if (faltan.length) return await rechazar(`Kepler (${e.sucursal}) no tiene exactamente una fila de ${faltan.join(', ')} en ${tablaCuentasDe(tablaPoliza)}: se captura a mano`);

      // ── Las filas base: la nota plantilla (capturada por una persona), su renglón D y un renglón de póliza de nota ─
      const h = await c.query(
        `CREATE TEMP TABLE _h0 ON COMMIT DROP AS SELECT * FROM md.kdm1
          WHERE c1 = $1 AND ${LLAVE_XD55} AND c5 = $2::numeric AND c6 = $3 AND btrim(c43) <> 'C' AND btrim(c31) = '${FORMA_NOTA}'`,
        [e.sucursal, serie, folioPlantilla]);
      const ex = await c.query(
        `CREATE TEMP TABLE _e0 ON COMMIT DROP AS SELECT * FROM md.kdxe
          WHERE btrim(c1) = $1 AND c3 = 'D' AND btrim(c4::text) = '${TIPO_NOTA}' AND btrim(c5::text) = $2 AND c6 = $3`,
        [e.sucursal, serie, folioPlantilla]);
      if (h.rowCount !== 1 || ex.rowCount !== 1) {
        return await rechazar(`No existe la nota plantilla X-D-55 ${e.sucursal}/${serie}/${folioPlantilla} viva en Kepler (kdm1 ${h.rowCount} · kdxe ${ex.rowCount})`);
      }
      // El renglón base de la póliza: el más reciente de una nota de FORMA A (c23 vacío, c9 = 0) en la tabla del mes o del
      // anterior. Se clona para heredar lo que esa forma trae en las columnas que el armador no decide.
      let tablaBase = '';
      for (const t of [tablaPoliza, tablaPolizaDelMes(mesAnterior(hoy))]) {
        if (!t) continue;
        const ok = (await c.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`md.${t}`])).rows[0].ok;
        if (!ok) continue;
        const p0 = await c.query(
          `CREATE TEMP TABLE _p0 ON COMMIT DROP AS SELECT * FROM md.${t}
            WHERE c8 = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'D' AND c17 = ${TIPO_NOTA} AND btrim(coalesce(c23, '')) = '' AND c9 = 0
            ORDER BY c1 DESC, c10 LIMIT 1`);
        if (p0.rowCount === 1) { tablaBase = t; break; }
        await c.query('DROP TABLE _p0');
      }
      if (!tablaBase) return await rechazar(`Kepler (${e.sucursal}) no tiene una póliza de nota de forma A en ${tablaPoliza} ni en el mes anterior para tomarla de base`);

      await c.query('CREATE TEMP TABLE _h (LIKE md.kdm1) ON COMMIT DROP');
      await c.query('CREATE TEMP TABLE _e (LIKE md.kdxe) ON COMMIT DROP');
      await c.query('CREATE TEMP TABLE _f (LIKE md.kdxf) ON COMMIT DROP');
      await c.query('CREATE TEMP TABLE _m5 (LIKE md.kdm5) ON COMMIT DROP');
      await c.query(`CREATE TEMP TABLE _p (LIKE md.${tablaPoliza}) ON COMMIT DROP`);

      // ── El folio, AL FINAL: candado del contador, greatest(c4, MAX+1), contador avanzado ─────────────────────────
      await this.antesDelCandado(e);
      const f = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'X', naturaleza: 'D', tipo: TIPO_NOTA, serie: Number(serie) });
      if (!f.ok) return await rechazar(`Folio Kepler X-D-55 (${e.sucursal}): ${f.motivo}`);
      const folio = f.valor.folio;
      // Con el candado tomado, otra escritura de la Suite va en fila detrás: se vuelve a buscar el UUID.
      const yaDentro = (await c.query(NOTA_CON_UUID, [e.sucursal, uuid])).rows[0];
      if (yaDentro) {
        await c.query('ROLLBACK');
        return { estado: 'ya_estaba', sucursal: e.sucursal, folio: yaDentro.folio, capturo: yaDentro.capturo };
      }
      const ocupado = await c.query(`SELECT 1 FROM md.kdm1 WHERE c1 = $1 AND ${LLAVE_XD55} AND c5 = $2::numeric AND c6 = $3`, [e.sucursal, serie, folio]);
      if (ocupado.rowCount) throw Object.assign(new Error(`El folio ${folio} ya existe en Kepler ${e.sucursal}`), { code: '23505' });
      const poliza = Number((await c.query(`SELECT coalesce(max(c1), 0)::int AS m FROM md.${tablaPoliza} WHERE c8 = 'D'`)).rows[0].m) + 1;

      await clonarFila(c, '_h0', '_h', { ...plan.kdm1, c6: folio });
      await clonarFila(c, '_e0', '_e', { ...plan.kdxe, c6: folio });
      for (const x of plan.kdxf) await insertarCompleta(c, '_f', { ...x, c6: folio });
      for (const x of plan.kdm5) await insertarCompleta(c, '_m5', { ...x, c5: Number(serie), c6: folio });
      for (const r of plan.poliza.renglones) {
        await clonarFila(c, '_p0', '_p', { ...r, c1: poliza, c2: plan.poliza.fecha, c8: plan.poliza.tipo, c15: 'X', c16: 'D', c17: TIPO_NOTA, c18: Number(serie), c19: folio });
      }

      Object.assign(w, { sucursal: e.sucursal, serie, folio, tablaPoliza, poliza, plan, contador: f.valor });
      await this.confirmar(c, w as EscrituraNotaKepler);
      this.logger.log(`Nota ${uuid} → Kepler ${e.sucursal}/X-D-55/${folio} (${plan.kdxf.length} facturas, $${plan.acumulados.abonoAcreedor.toFixed(2)}; póliza ${tablaPoliza} D ${poliza}; contador ${f.valor.llave} ${f.valor.contadorAntes} → ${f.valor.contadorNuevo}${f.valor.contadorAtrasado ? ', VENÍA ATRASADO' : ''}; aprobó ${e.aprobadoPor})`);
      return {
        estado: 'escrito', sucursal: e.sucursal, folio, poliza, tablaPoliza, total: plan.acumulados.abonoAcreedor,
        contador: { llave: f.valor.llave, antes: f.valor.contadorAntes, nuevo: f.valor.contadorNuevo, atrasado: f.valor.contadorAtrasado },
      };
    } catch (err) {
      const motivo = (err as Error).message;
      if (w.commitEnviado) {
        this.logger.error(`Nota ${uuid}: el COMMIT salió hacia Kepler ${e.sucursal} y no hubo respuesta (${motivo}). EN DUDA: se busca por el UUID antes de reintentar`);
        return { estado: 'en_duda', motivo };
      }
      await c.query('ROLLBACK').catch(() => undefined);
      if (String((err as { code?: string }).code ?? '') === '42501') {
        this.logger.error(`Kepler ${e.sucursal}: sin permiso para escribir la nota (${motivo}); faltan los GRANT de eca11_nota_sat.sql`);
        return { estado: 'apagado', motivo: `Kepler ${e.sucursal} no le da permiso a la Suite (${motivo}): Sistemas aplica ops/prod/kepler-grants/eca11_nota_sat.sql` };
      }
      const reintentable = esReintentableNota(err);
      this.logger.error(`Nota ${uuid} rechazada por Kepler ${e.sucursal}${reintentable ? ' (se reintenta)' : ''}: ${motivo}`);
      return { estado: 'rechazado', motivo, reintentable };
    } finally {
      c.release();
    }
  }
}
