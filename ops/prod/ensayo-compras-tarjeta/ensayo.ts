/* eslint-disable no-console */
/**
 * `[CB.112]` **Ensayo de las compras con tarjeta contra el Kepler vivo, desde `md`, con `ROLLBACK`.** No escribe.
 *
 * ⛔ La cadena entera (solicitud → gasto → pago) NO se puede ensayar con `ROLLBACK`: cada escritor abre y cierra su
 * transacción, y el gasto clona una solicitud que tiene que EXISTIR viva (ver `../ensayo-comisiones-kepler/README.md`).
 * Fingirlo sería un instrumento que afirma lo que no probó. Lo que sí se ensaya, cada pieza con su escritor REAL y el
 * único paso que escribe (`confirmar`) cambiado por su revisión + `ROLLBACK`:
 *
 *   A. **La solicitud `X-A-15` de una compra real**, tal como la arma la Suite (`entregasDeLaCompra`): el acreedor del
 *      comercio, los conceptos de combustible o casetas, el proyecto y el departamento del reparto, la forma de pago
 *      tarjeta y la factura del comercio. Es lo nuevo de CB.112: nada de eso lo escribían comisiones ni PGP.
 *   B. **El pago `X-D-26` «TARJETA» desde la cuenta de la tarjeta**, contra una cuenta por pagar que YA está abierta en
 *      ese Kepler (de ese acreedor si tiene una; si no, la más reciente de un acreedor de gasto). Prueba que la cuenta
 *      de la tarjeta resuelve a UNA cuenta de tesorería en `kdb1`, la plantilla, la póliza E del mes y los acumulados.
 *   C. **Los permisos** de `kepler_push` sobre las tablas que toca el gasto `X-A-10` (las del GRANT de comisiones):
 *      el gasto mismo no se ensaya, lo prueba el canario.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON de la Suite: { sucursal, solicitud: DatosSolicitudKepler, pago: { fecha, importe, referencia, cuenta, banco } }
 *   3. JSON de las plantillas: { solicitud: "<folio X-A-15>", pago: "<folio X-D-26>" }
 *
 * Salida: lo que pasó en A y B (con su revisión), los permisos de C y los CONTROLES (nada con la marca ni con la
 * referencia del ensayo, y el contador de solicitudes como estaba). Código 1 = fallas; 2 = un control falló.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import {
  KeplerSolicitudGastoSinkAdapter, type EscrituraSolicitudKepler,
} from '../../../libs/finance/src/lib/expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.adapter';
import { revisarEscrituraSolicitud } from '../../../libs/finance/src/lib/expense-proofs/solicitud-kepler/kepler-solicitud-gasto-sink.revision';
import type { DatosSolicitudKepler } from '../../../libs/finance/src/lib/expense-proofs/solicitud-kepler/solicitud-kepler.armador';
import { KeplerPagoSinkAdapter, type EscrituraPagoKepler } from '../../../libs/finance/src/lib/payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { revisarEscrituraPago } from '../../../libs/finance/src/lib/payment-calendar/kepler-pago/kepler-pago-sink.revision';

type Env = Readonly<Record<string, string | undefined>>;
/** La marca y la referencia del ensayo: el control busca éstas, no las de una compra real. */
const MARCA = 'SUITE SG-0E0E0E12';
const REFERENCIA = 'ENSAYO-CB112';

class SolicitudEnsayo extends KeplerSolicitudGastoSinkAdapter {
  public revision: Awaited<ReturnType<typeof revisarEscrituraSolicitud>> | null = null;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async confirmar(c: PoolClient, w: EscrituraSolicitudKepler): Promise<void> {
    this.revision = await revisarEscrituraSolicitud(c, w);
    await c.query('ROLLBACK');
  }
}

class PagoEnsayo extends KeplerPagoSinkAdapter {
  public fallas: string[] = [];
  public revisado: Record<string, unknown> | null = null;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async confirmar(c: PoolClient, w: EscrituraPagoKepler): Promise<void> {
    const r = await revisarEscrituraPago(c, w);
    this.fallas = r.fallas;
    this.revisado = r.revisado;
    await c.query('ROLLBACK');
  }
}

/** Las tablas que toca el gasto `X-A-10` (las del GRANT de comisiones, `kepler-grants/cb62_comisiones_terminal.sql`). */
const PERMISOS_DEL_GASTO: [string, string][] = [
  ['kdm1', 'INSERT'], ['kdm6', 'INSERT'], ['kdm5', 'INSERT'], ['kdxe', 'INSERT'], ['kdxf', 'INSERT'],
  ['kdxg', 'UPDATE'], ['kdc126', 'UPDATE'], ['kdcn26', 'INSERT'], ['sqliov', 'SELECT'],
  ['kdxd', 'SELECT'], ['kdmm', 'SELECT'], ['kdxv', 'SELECT'], ['kdb1', 'SELECT'], ['kdco', 'SELECT'], ['kdc3', 'SELECT'], ['kdcp', 'SELECT'],
];

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) if (l.trim()) lineas.push(l);
  const [url, json, jplantillas] = lineas;
  if (!url || !json || !jplantillas) throw new Error('Faltan las tres líneas de entrada (URL, JSON de la Suite y plantillas)');
  const e = JSON.parse(json) as { sucursal: string; solicitud: DatosSolicitudKepler; pago: { fecha: string; importe: number; cuenta: string; banco: string } };
  const pl = JSON.parse(jplantillas) as { solicitud: string; pago: string };
  const s = e.sucursal;
  if (!/^\d{2}$/.test(s) || e.solicitud.sucursal !== s) throw new Error('La sucursal no cuadra entre la entrada y la solicitud');
  const env: Env = {
    KEPLER_GASTO_SOLICITUD: 'encendida', KEPLER_PAGO_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${s}`]: url,
    [`KEPLER_SOLGASTO_TEMPLATE_FOLIO_${s}`]: pl.solicitud, [`KEPLER_PAGO_TEMPLATE_FOLIO_${s}`]: pl.pago,
  };

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  const contador = async (): Promise<string | null> => (await k.query(`SELECT c4::text c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1501.${s}`])).rows[0]?.c4 ?? null;
  const conMarca = async (): Promise<number> => (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND btrim(c26) = ANY($2)`, [s, [MARCA, e.solicitud.marca]])).rows[0].n;
  const conReferencia = async (): Promise<number> => (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND btrim(c11) = $2`, [s, REFERENCIA])).rows[0].n;
  const antes = { contador: await contador(), marca: await conMarca(), referencia: await conReferencia() };

  // ── A. La solicitud de la compra real, con la marca del ensayo ──────────────────────────────────────────────────
  const sol = new SolicitudEnsayo(env);
  const ra = await sol.entregar({ ...e.solicitud, marca: MARCA, tope_dia: null });
  await sol.onModuleDestroy();

  // ── B. El pago «TARJETA» desde la cuenta de la tarjeta, contra una CxP que ya está abierta en este Kepler ───────────
  const cxp = (await k.query(
    `SELECT btrim(c2) acreedor, btrim(c6) folio, c20::float8 saldo
       FROM md.kdxe
      WHERE btrim(c1) = $1 AND c3 = 'A' AND btrim(c4::text) = '10' AND btrim(c5::text) = '1' AND c20 > 0
        AND btrim(c2) LIKE 'G%' AND btrim(c2) NOT LIKE 'GB%'
      ORDER BY (btrim(c2) = $2) DESC, c6 DESC LIMIT 1`, [s, e.solicitud.acreedor])).rows[0] as { acreedor: string; folio: string; saldo: number } | undefined;
  let rb: unknown = { estado: 'no_corrio', motivo: `No hay una cuenta por pagar abierta de un acreedor de gasto en ${s}` };
  const pago = new PagoEnsayo(env);
  if (cxp) {
    const aplicado = Math.round(Math.min(cxp.saldo, e.pago.importe) * 100) / 100;
    rb = await pago.entregar({
      sucursal: s, fecha: e.pago.fecha, hora: '00:00', referencia: REFERENCIA, acreedor: cxp.acreedor, importe: aplicado,
      origen: { bank: e.pago.banco, account_label: e.pago.cuenta }, destino: null,
      facturas: [{ tipo: 10, subtipo: 1, folio: cxp.folio, aplicado }],
    });
  }
  await pago.onModuleDestroy();

  // ── C. Los permisos del gasto ───────────────────────────────────────────────────────────────────────────────────
  const permisos: Record<string, boolean | string> = {};
  for (const [t, priv] of PERMISOS_DEL_GASTO) {
    permisos[`${t}:${priv}`] = (await k.query(`SELECT has_table_privilege(current_user, $1, $2) ok`, [`md.${t}`, priv]).catch((x: Error) => ({ rows: [{ ok: x.message }] }))).rows[0].ok;
  }
  for (const f of [e.solicitud.fechaSolicitud, e.pago.fecha]) {
    const t = `kdc2${f.slice(2, 4)}${f.slice(5, 7)}`;
    permisos[`${t}:INSERT`] = (await k.query(`SELECT to_regclass($1) IS NOT NULL AND has_table_privilege(current_user, $1, 'INSERT') ok`, [`md.${t}`])).rows[0].ok;
  }

  const despues = { contador: await contador(), marca: await conMarca(), referencia: await conReferencia() };
  await k.end();
  const intacto = antes.contador === despues.contador && despues.marca === 0 && despues.referencia === 0;
  const fallas = [
    ...(sol.revision ? sol.revision.fallas.map((x) => `A: ${x}`) : ['A: la revisión no corrió: el escritor se detuvo antes (ver resultado)']),
    ...(cxp ? (pago.revisado ? pago.fallas.map((x) => `B: ${x}`) : ['B: la revisión no corrió: el escritor se detuvo antes (ver resultado)']) : ['B: sin cuenta por pagar abierta para ensayar']),
    ...Object.entries(permisos).filter(([, v]) => v !== true).map(([p]) => `C: kepler_push no tiene ${p}`),
  ];
  console.log(JSON.stringify({
    sucursal: s, plantillas: pl,
    A_solicitud: { resultado: ra, revisado: sol.revision?.revisado ?? null, avisos: sol.revision?.avisos ?? [] },
    B_pago: { contra: cxp ?? null, resultado: rb, revisado: pago.revisado },
    C_permisos_del_gasto: permisos,
    fallas, control: { antes, despues, intacto },
  }, null, 1));
  if (!intacto) { console.error('⛔ EL CONTROL FALLÓ: avisar a quien administra Kepler'); process.exitCode = 2; return; }
  if (fallas.length) process.exitCode = 1;
}

main().catch((x) => { console.error('ERROR', (x as Error).message); process.exit(1); });
