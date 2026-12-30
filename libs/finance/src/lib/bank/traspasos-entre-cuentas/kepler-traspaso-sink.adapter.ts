import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { normalizarSucursal, reservarFolioKepler, urlDeServidor, valorDeEnv, type Env, type Resolucion } from '@megadulces/platform-core';

import { columnasKdc126, periodoSinAbrir, tablaCuentasDe, tablaPolizaDelMes } from '../../shared/kepler-contable';
import { TABLA_POLIZA, clonarFila } from '../../payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import {
  CUENTA_BANCOS, LARGO_COMENTARIO, armarTraspasoKepler, escrituraDeTraspasoEncendida, marcaDeTraspaso,
  type DatosTraspasoKepler, type PlanTraspasoKepler,
} from './traspaso-kepler.armador';

/**
 * `[CB.95]` — **Escribe el traspaso `N-A-26` en Kepler, con su póliza y su acumulado.**
 *
 * Plan: [`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md) §3 C2.
 * Hermano de `KeplerPagoSinkAdapter` (`[PGP.106]`, ADR-092): CLONA un `N-A-26` que Kepler ya aceptó y le pisa sólo lo
 * que decidió el armador (`[CB.94]`); las 200 columnas de `kdm1` son `NOT NULL`. Las tres escrituras, en UNA transacción:
 *   `kdm1` (el documento) · `kdc2AAMM` × 2 (la póliza E: abono y cargo a la `102`) · `kdc126` fila `102` (cargo y abono
 *   del mes, los dos juegos). Medido sin captura: es todo lo que deja un `N-A-26` (anexo TR §1).
 *
 * ── Antes de escribir, contra el Kepler VIVO (el ODS viene con minutos de atraso) ──────────────────────────────
 *   1. **La marca** (`c26 = SUITE TR-<hash>`): si ya está, lo escribió la Suite (un COMMIT cuya respuesta se perdió) →
 *      `ya_estaba`, no se escribe dos veces.
 *   2. **Las mismas cuentas, el mismo importe, ±3 días**: un `N-A-26` vivo que el detector no conocía (lo tecleó
 *      alguien después de la réplica) → `ya_estaba`, se liga. Los que el detector ya ligó a OTROS traspasos llegan en
 *      `foliosConocidos` y no cuentan.
 *
 * ── Candados, y todos tienen que estar abiertos ─────────────────────────────────────────────────────────────
 *   1. `KEPLER_TRASPASO_ESCRITURA=encendida` (apagado por default) · 2. `KEPLER_PUSH_URL_00`
 *   3. `KEPLER_TRASPASO_TEMPLATE_FOLIO_00` (un `N-A-26` real, vivo) · 4. los `GRANT`
 *   (`ops/prod/kepler-grants/cb95_traspasos.sql`: `kdm1`, `kdc126`, el contador `sqliov` y las pólizas de los meses).
 *
 * Sin `LOCK TABLE`: el folio sale del contador de Kepler (`reservarFolioKepler`, candado de su fila); el número de
 * póliza es `MAX+1` del mes y `confirmar` revisa antes del COMMIT que nadie lo haya tomado; el acumulado exige
 * exactamente una fila. Si algo no cuadra, se deshace TODO.
 * ⚠️ `kdc126` es el acumulado del AÑO en curso: un traspaso de otro año lo rechaza el armador.
 * ⚠️ Si el COMMIT falla, no se sabe si llegó: `en_duda`. La siguiente pasada lo resuelve sola buscando la marca.
 */

export interface EntregaTraspasoKepler {
  sucursal: string;
  traspaso: DatosTraspasoKepler['traspaso'];
  confirmadoPor?: string | null;
  capturadaEn: { fecha: string; hora: string };
  /** Folios de `N-A-26` que el detector ya ligó a otros traspasos: no son «lo tecleó alguien». */
  foliosConocidos: readonly string[];
}

export type ResultadoTraspasoKepler =
  | { estado: 'escrito'; folio: string; poliza: number; tablaPoliza: string; marca: string }
  | { estado: 'ya_estaba'; folio: string; como: 'marca' | 'mismas_cuentas' }
  | { estado: 'apagado'; motivo: string }
  | { estado: 'rechazado'; motivo: string }
  | { estado: 'en_duda'; motivo: string };

/** Lo que `confirmar` pasa de las temporales a Kepler. */
export interface EscrituraTraspasoKepler {
  sucursal: string;
  /** `kdc2AAMM` del mes del traspaso (validada: `^kdc2\d{4}$`). */
  tablaPoliza: string;
  folio: string;
  poliza: number;
  plan: PlanTraspasoKepler;
}

/** Un fallo DEL COMMIT: no se sabe si la escritura llegó. */
export class CommitEnDuda extends Error {}

/**
 * `KEPLER_TRASPASO_TEMPLATE_FOLIO_<NN>`: el `N-A-26` vivo que se clona. ⛔ Sin default: sin la variable, la escritura en
 * ese servidor queda apagada. Se elige leyéndolo entero en el Kepler vivo (no cancelado, de serie 1).
 */
export function plantillaTraspasoDe(sucursal: string, env: Env): Resolucion<{ serie: string; folio: string }> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const folio = valorDeEnv(env, `KEPLER_TRASPASO_TEMPLATE_FOLIO_${n.valor}`);
  if (!/^\d{7}$/.test(folio)) {
    return { ok: false, motivo: `Falta KEPLER_TRASPASO_TEMPLATE_FOLIO_${n.valor}: no hay un traspaso plantilla elegido en el servidor ${n.valor}` };
  }
  return { ok: true, valor: { serie: '1', folio } };
}

const mesesAtras = (fecha: string, n: number): string => {
  const d = new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1 - n, 15));
  return d.toISOString().slice(0, 10);
};

@Injectable()
export class KeplerTraspasoSinkAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(KeplerTraspasoSinkAdapter.name);
  private readonly pools = new Map<string, Pool>();

  /** Las variables de entorno en un método, no en el constructor (un parámetro sin token tiró la API en #414). */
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

  /** ¿Está encendida la escritura y configurado el servidor? Para que la pantalla lo diga sin intentar escribir. */
  configuracion(sucursal = '00'): { encendida: boolean; motivos: string[] } {
    const motivos: string[] = [];
    if (!escrituraDeTraspasoEncendida(this.env)) motivos.push('KEPLER_TRASPASO_ESCRITURA no está «encendida»');
    const srv = urlDeServidor(sucursal, this.env);
    if (!srv.ok) motivos.push(srv.motivo);
    const pl = plantillaTraspasoDe(sucursal, this.env);
    if (!pl.ok) motivos.push(pl.motivo);
    return { encendida: !motivos.length, motivos };
  }

  /**
   * El único paso que ESCRIBE en el ERP. Aparte para que el ensayo (`ops/prod/ensayo-traspaso-kepler/ensayo.ts`) corra
   * todo el SQL real y termine en ROLLBACK aquí.
   */
  protected async confirmar(c: PoolClient, w: EscrituraTraspasoKepler): Promise<void> {
    if (!TABLA_POLIZA.test(w.tablaPoliza)) throw new Error(`Tabla de pólizas inválida: ${w.tablaPoliza}`);
    await c.query('INSERT INTO md.kdm1 SELECT * FROM _h');
    await c.query(`INSERT INTO md.${w.tablaPoliza} SELECT * FROM _p`);

    // El número de póliza se leyó como MAX+1: si otro documento lo tomó mientras tanto, no se escribe.
    const ajenas = (await c.query(
      `SELECT count(*)::int n FROM md.${w.tablaPoliza}
        WHERE c8='E' AND c1 = $1
          AND NOT (btrim(c15)='N' AND btrim(c16)='A' AND btrim(c17::text)='26' AND btrim(c19) = $2)`,
      [w.poliza, w.folio])).rows[0].n;
    if (ajenas) throw new Error(`Otro documento tomó el número de póliza ${w.poliza} en ${w.tablaPoliza}`);

    const tablaCuentas = tablaCuentasDe(w.tablaPoliza);
    const k = columnasKdc126(w.plan.acumulados.mes);
    for (const m of w.plan.acumulados.cuentas) {
      const r = await c.query(
        `UPDATE md.${tablaCuentas} SET ${k.cargo[0]} = ${k.cargo[0]} + $1, ${k.cargo[1]} = ${k.cargo[1]} + $1,
                              ${k.abono[0]} = ${k.abono[0]} + $2, ${k.abono[1]} = ${k.abono[1]} + $2
          WHERE btrim(c1)=$3`, [m.cargo, m.abono, m.cuenta]);
      if (r.rowCount !== 1) throw new Error(`El acumulado de la cuenta ${m.cuenta} (${tablaCuentas}) trae ${r.rowCount} filas en ${w.sucursal}: se esperaba una`);
    }
    try {
      await c.query('COMMIT');
    } catch (err) {
      throw new CommitEnDuda((err as Error).message);
    }
  }

  /**
   * Lo que ya hay en el Kepler VIVO para este traspaso: por su marca, o un `N-A-26` de las mismas cuentas, importe y
   * ±3 días que el detector no conocía. Sólo lectura.
   */
  protected async yaEsta(c: PoolClient, sucursal: string, marca: string, t: EntregaTraspasoKepler['traspaso'],
    conocidos: readonly string[]): Promise<{ folio: string; como: 'marca' | 'mismas_cuentas' } | null> {
    const porMarca = (await c.query(
      `SELECT btrim(c6) folio FROM md.kdm1
        WHERE c1=$1 AND c2='N' AND c3='A' AND btrim(c4::text)='26' AND btrim(c26)=$2 AND btrim(coalesce(c43,''))<>'C'
        ORDER BY c6 LIMIT 1`, [sucursal, marca])).rows[0];
    if (porMarca) return { folio: porMarca.folio, como: 'marca' };
    const vivos = (await c.query(
      `SELECT btrim(c6) folio FROM md.kdm1
        WHERE c1=$1 AND c2='N' AND c3='A' AND btrim(c4::text)='26' AND btrim(coalesce(c43,''))<>'C'
          AND btrim(c45)=$2 AND btrim(c47)=$3 AND round(c16::numeric, 2) = round($4::numeric, 2)
          AND c9::date BETWEEN $5::date - 3 AND $5::date + 3
        ORDER BY abs(c9::date - $5::date), c6`,
      [sucursal, t.origen.clave_kepler, t.destino.clave_kepler, t.importe, t.fecha])).rows as { folio: string }[];
    const nuevo = vivos.find((v) => !conocidos.includes(v.folio));
    return nuevo ? { folio: nuevo.folio, como: 'mismas_cuentas' } : null;
  }

  async entregar(e: EntregaTraspasoKepler): Promise<ResultadoTraspasoKepler> {
    const conf = this.configuracion(e.sucursal);
    if (!conf.encendida) return { estado: 'apagado', motivo: conf.motivos.join(' · ') };
    const srv = urlDeServidor(e.sucursal, this.env);
    if (!srv.ok) return { estado: 'apagado', motivo: srv.motivo };
    const pl = plantillaTraspasoDe(e.sucursal, this.env);
    if (!pl.ok) return { estado: 'apagado', motivo: pl.motivo };
    const tablaPoliza = tablaPolizaDelMes(e.traspaso.fecha);
    if (!tablaPoliza) return { estado: 'rechazado', motivo: `Fecha inválida «${e.traspaso.fecha}»` };
    const marca = marcaDeTraspaso(e.traspaso.clave);

    let c: PoolClient;
    try {
      c = await this.poolDe(srv.valor).connect();
    } catch (err) {
      return { estado: 'rechazado', motivo: `No se pudo conectar a Kepler ${e.sucursal}: ${(err as Error).message}` };
    }
    try {
      // ── Lo que ya está en Kepler vivo: no se escribe dos veces ─────────────────────────────────────────
      const ya = await this.yaEsta(c, e.sucursal, marca, e.traspaso, e.foliosConocidos);
      if (ya) return { estado: 'ya_estaba', ...ya };

      // ── La plantilla: un N-A-26 vivo, de serie 1, no cancelado. De ella sale el beneficiario (como hoy). ──
      const plantilla = (await c.query(
        `SELECT btrim(c32) beneficiario, to_char(c9, 'YYYY-MM-DD') fecha FROM md.kdm1
          WHERE c1=$1 AND c2='N' AND c3='A' AND btrim(c4::text)='26' AND btrim(c5::text)=$2 AND c6=$3 AND btrim(coalesce(c43,''))<>'C'`,
        [e.sucursal, pl.valor.serie, pl.valor.folio])).rows;
      if (plantilla.length !== 1) {
        return { estado: 'rechazado', motivo: `No existe el traspaso plantilla N-A-26 ${e.sucursal}/${pl.valor.serie}/${pl.valor.folio} vivo en Kepler (${plantilla.length} filas)` };
      }
      const ancho = (await c.query(
        `SELECT character_maximum_length n FROM information_schema.columns WHERE table_schema='md' AND table_name='kdm1' AND column_name='c24'`)).rows[0]?.n;
      const armado = armarTraspasoKepler({
        sucursal: e.sucursal, traspaso: e.traspaso, confirmadoPor: e.confirmadoPor ?? null, capturadaEn: e.capturadaEn,
        plantilla: { beneficiario: plantilla[0].beneficiario }, largoComentario: Number(ancho) > 0 ? Number(ancho) : LARGO_COMENTARIO,
      });
      if (!armado.ok) return { estado: 'rechazado', motivo: armado.motivos.join(' · ') };
      const plan = armado.plan;

      // [PGP.267] Apagado y no rechazado: se resuelve cuando Kepler abre el periodo o se corre el permiso, y no gasta intentos.
      const sinAbrir = await periodoSinAbrir(c, e.sucursal, tablaPoliza);
      if (sinAbrir) return { estado: 'apagado', motivo: sinAbrir };

      await c.query('BEGIN');
      await c.query(`SET LOCAL lock_timeout = '5s'`);
      const h = await c.query(
        `CREATE TEMP TABLE _h0 ON COMMIT DROP AS SELECT * FROM md.kdm1
          WHERE c1=$1 AND c2='N' AND c3='A' AND btrim(c4::text)='26' AND btrim(c5::text)=$2 AND c6=$3`,
        [e.sucursal, pl.valor.serie, pl.valor.folio]);
      if (h.rowCount !== 1) {
        await c.query('ROLLBACK');
        return { estado: 'rechazado', motivo: `La plantilla N-A-26 ${pl.valor.folio} trae ${h.rowCount} filas en kdm1` };
      }
      // El renglón base de la póliza: uno de un N-A-26 en el mes del traspaso; si ese mes no tiene (mayo: 0 en Kepler),
      // el del mes en curso o el de la plantilla. Las tablas de póliza tienen las mismas 51 columnas.
      let tablaBase = '';
      const candidatas = [tablaPoliza, tablaPolizaDelMes(e.capturadaEn.fecha), tablaPolizaDelMes(mesesAtras(e.capturadaEn.fecha, 1)), tablaPolizaDelMes(plantilla[0].fecha)];
      for (const t of [...new Set(candidatas)]) {
        if (!t || !TABLA_POLIZA.test(t)) continue;
        const hay = (await c.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`md.${t}`])).rows[0].ok;
        if (!hay) continue;
        const p0 = await c.query(
          `CREATE TEMP TABLE _p0 ON COMMIT DROP AS SELECT * FROM md.${t}
            WHERE c8='E' AND btrim(c15)='N' AND btrim(c16)='A' AND btrim(c17::text)='26' AND btrim(c3)=$1
            ORDER BY c1 DESC LIMIT 1`, [CUENTA_BANCOS]);
        if (p0.rowCount === 1) { tablaBase = t; break; }
        await c.query('DROP TABLE _p0');
      }
      if (!tablaBase) {
        await c.query('ROLLBACK');
        return { estado: 'rechazado', motivo: `Kepler (${e.sucursal}) no tiene ninguna póliza de traspaso para tomarla de base` };
      }

      await c.query('CREATE TEMP TABLE _h (LIKE md.kdm1) ON COMMIT DROP');
      await c.query(`CREATE TEMP TABLE _p (LIKE md.${tablaPoliza}) ON COMMIT DROP`);

      const maxPoliza = Number((await c.query(`SELECT coalesce(max(c1), 0)::int m FROM md.${tablaPoliza} WHERE c8='E'`)).rows[0].m);
      const poliza = maxPoliza + 1;
      const reserva = await reservarFolioKepler(c, { sucursal: e.sucursal, grupo: 'N', naturaleza: 'A', tipo: 26, serie: Number(pl.valor.serie) });
      if (!reserva.ok) { await c.query('ROLLBACK'); return { estado: 'rechazado', motivo: `Folio Kepler N-A-26 (${e.sucursal}): ${reserva.motivo}` }; }
      const folio = reserva.valor.folio;

      await clonarFila(c, '_h0', '_h', { ...plan.kdm1, c6: folio });
      for (const r of plan.poliza.renglones) {
        await clonarFila(c, '_p0', '_p', { ...r, c1: poliza, c2: plan.poliza.fecha, c8: plan.poliza.tipo, c15: 'N', c16: 'A', c17: 26, c18: Number(pl.valor.serie), c19: folio });
      }

      await this.confirmar(c, { sucursal: e.sucursal, tablaPoliza, folio, poliza, plan });
      this.logger.log(`Traspaso ${e.traspaso.origen.clave_kepler}→${e.traspaso.destino.clave_kepler} ${e.traspaso.importe} del ${e.traspaso.fecha} → Kepler ${e.sucursal}/N-A-26/${folio} (póliza ${tablaPoliza} E ${poliza}; contador ${reserva.valor.llave} ${reserva.valor.contadorAntes} → ${reserva.valor.contadorNuevo}${reserva.valor.contadorAtrasado ? ', VENÍA ATRASADO' : ''})`);
      return { estado: 'escrito', folio, poliza, tablaPoliza, marca };
    } catch (err) {
      if (err instanceof CommitEnDuda) {
        this.logger.error(`Traspaso ${marca}: el COMMIT falló y no se sabe si llegó: ${err.message}`);
        return { estado: 'en_duda', motivo: `El COMMIT falló (${err.message}); la siguiente pasada lo busca por su marca ${marca}` };
      }
      await c.query('ROLLBACK').catch(() => undefined);
      const motivo = (err as Error).message;
      this.logger.error(`Traspaso ${marca} rechazado por Kepler: ${motivo}`);
      return { estado: 'rechazado', motivo };
    } finally {
      c.release();
    }
  }
}
