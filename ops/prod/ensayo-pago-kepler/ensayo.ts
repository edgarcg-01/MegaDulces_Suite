/* eslint-disable no-console */
/**
 * `[PGP.71]` **Ensayo del pago `X-D-26` contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre el `KeplerPagoSinkAdapter` REAL —no una copia de su SQL— con el único paso que escribe
 * (`confirmar`) cambiado por revisar las tablas temporales y deshacer. Existe aparte del spec
 * (`kepler-pago-sink.ensayo.spec.ts`) porque `pg_hba.conf` de Kepler sólo acepta a `kepler_push`
 * desde `md`, y en `md` no hay node ni el repo: esto se empaqueta en UN archivo y corre en un
 * contenedor que se borra al terminar. Ver `README.md` de esta carpeta.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { sucursal, plantilla, acreedor, factura: { tipo, subtipo, folio }, aplicado, origen: { bank, account_label } }
 *      `[PGP.171]` con `cheque` (número) es el `X-D-25`: `plantilla` es entonces el folio de un cheque (`X-D-25`).
 *      ⭐ `[PGP.254]` con `"efectivo": true` el pago sale de la caja de la sucursal (`c45 = '0011'`): `origen` ya
 *      no se usa, y el dial `KEPLER_PAGO_EFECTIVO_SUCURSALES` se enciende SÓLO para esa sucursal y SÓLO acá
 *      dentro (el ensayo termina en `ROLLBACK`). Con `"fecha"` se usa esa fecha y no la de hoy: el pago de un
 *      gasto lleva **el día del gasto** (GP5).
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import { KeplerPagoSinkAdapter, type EscrituraPagoKepler } from '../../../libs/finance/src/lib/payment-calendar/kepler-pago/kepler-pago-sink.adapter';
import { revisarEscrituraPago } from '../../../libs/finance/src/lib/payment-calendar/kepler-pago/kepler-pago-sink.revision';

type Env = Readonly<Record<string, string | undefined>>;
/** La referencia dice QUÉ ensayo la escribió: el control de cada uno busca la suya. */
const referenciaDe = (efectivo: boolean): string => (efectivo ? 'ENSAYO-PGP254' : 'ENSAYO-PGP71');

class AdaptadorEnsayo extends KeplerPagoSinkAdapter {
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

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as {
    sucursal: string; plantilla: string; acreedor: string; aplicado: number;
    factura: { tipo: number; subtipo: number; folio: string }; origen: { bank: string; account_label: string };
    cheque?: string; efectivo?: boolean; fecha?: string; dial?: boolean;
  };
  const efectivo = p.efectivo === true;
  // `[PGP.254]` `"dial": false` es la PRUEBA NEGATIVA: el mismo pago en efectivo con el dial apagado.
  // Sin ella, «el dial funciona» es una intención (regla 12).
  const dial = efectivo && p.dial !== false;
  const REFERENCIA = referenciaDe(efectivo);
  const env: Env = {
    KEPLER_PAGO_ESCRITURA: 'encendida',
    [`KEPLER_PUSH_URL_${p.sucursal}`]: url,
    [`${p.cheque ? 'KEPLER_CHEQUE_TEMPLATE' : 'KEPLER_PAGO_TEMPLATE'}_FOLIO_${p.sucursal}`]: p.plantilla,
    // `[PGP.254]` El dial, SÓLO para esta sucursal y sólo dentro del ensayo, que termina en ROLLBACK.
    // Si el JSON no pide efectivo no se pone: así el adapter rechaza el efectivo igual que en producción.
    ...(dial ? { KEPLER_PAGO_EFECTIVO_SUCURSALES: p.sucursal } : {}),
  };
  // ⭐ La FOTO del documento a pagar, leída del Kepler VIVO antes de intentar nada: el ODS puede ir
  // atrás (replica cada tanto) y un «debe 0.00» sin explicación manda a buscar el defecto donde no está.
  // Sale siempre, verde o rojo, porque es lo que convierte un rechazo en un hecho.
  const { Client: ClienteFoto } = await import('pg');
  const kf = new ClienteFoto({ connectionString: url });
  await kf.connect();
  const foto = {
    factura: (await kf.query(
      `SELECT btrim(c1) almacen, c20::text saldo, btrim(coalesce(c16,'')) referencia, btrim(coalesce(c18,'')) concepto
         FROM md.kdxe WHERE btrim(c2)=$1 AND c3='A' AND btrim(c4::text)=$2 AND btrim(c5::text)=$3 AND c6=$4`,
      [p.acreedor, String(p.factura.tipo), String(p.factura.subtipo), p.factura.folio])).rows,
    /** Quién la salda ya en Kepler: si la factura debe cero, esto dice quién la pagó y cuándo. */
    saldadores: (await kf.query(
      `SELECT btrim(c4::text) tipo_pago, btrim(c6) folio_pago, c3::text fecha, c10::text aplicado
         FROM md.kdxf WHERE btrim(c2)=$1 AND btrim(c7::text)=$2 AND btrim(c8::text)=$3 AND btrim(c9)=$4 ORDER BY c3`,
      [p.acreedor, String(p.factura.tipo), String(p.factura.subtipo), p.factura.folio])).rows,
    /** Otras facturas VIVAS del mismo acreedor: candidatas si la pedida ya no debe nada. */
    otras_vivas: (await kf.query(
      `SELECT btrim(c4::text) tipo, btrim(c5::text) subtipo, btrim(c6) folio, c20::text saldo
         FROM md.kdxe WHERE btrim(c2)=$1 AND c3='A' AND c20 > 0 ORDER BY c6 DESC LIMIT 8`, [p.acreedor])).rows,
  };
  await kf.end();
  console.log(JSON.stringify({ foto }, null, 1));

  const ad = new AdaptadorEnsayo(env);
  const r = await ad.entregar({
    sucursal: p.sucursal, fecha: p.fecha || new Date().toISOString().slice(0, 10), hora: '00:00', referencia: REFERENCIA,
    acreedor: p.acreedor, importe: p.aplicado, origen: p.origen, destino: null, efectivo,
    facturas: [{ ...p.factura, aplicado: p.aplicado }], cheque: p.cheque ?? null,
  });
  console.log(JSON.stringify({ resultado: r, revisado: ad.revisado, fallas: ad.fallas }, null, 1));
  await ad.onModuleDestroy();
  // El control, con su propia conexión: después del ROLLBACK no quedó NINGÚN documento del ensayo.
  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  const n = (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1=$1 AND btrim(c11)=$2`, [p.sucursal, REFERENCIA])).rows[0].n;
  await k.end();
  console.log(`CONTROL: documentos con la referencia ${REFERENCIA} en Kepler después del ensayo = ${n}`);
  if (n !== 0) process.exitCode = 2;
  else if (!ad.revisado || ad.fallas.length) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
