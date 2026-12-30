/**
 * `[CSU.40]` **Ensayo de la factura no fiscal `UD1201` contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre el `KeplerFacturaNoFiscalSinkAdapter` REAL —no una copia de su SQL— con el único paso que escribe
 * (`confirmar`) cambiado por revisar las tablas temporales, probar los permisos que pide escribir y deshacer.
 * Ver `README.md` de esta carpeta.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor de la sucursal
 *   2. JSON: { sucursal, caja, folio, cutKey, cliente? }  — `cliente` sólo para un ticket con nombre (`[CSU.46]`); `cutKey` es la clave del corte que muestra la pantalla (la que el
 *      worker manda siempre desde CSU.44). Se toma del ODS, no de este mismo Kepler: si el ensayo la calculara con la
 *      función del escritor, la comparación no podría fallar. Sin `cutKey` el ensayo se niega: ese camino ya no lo
 *      recorre nadie en producción.
 */
import * as readline from 'node:readline';
import { Client, type PoolClient } from 'pg';

import {
  KeplerFacturaNoFiscalSinkAdapter, type EscrituraFacturaNoFiscal,
} from '../../../libs/finance/src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.adapter';
import { revisarEscrituraFacturaNoFiscal } from '../../../libs/finance/src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.revision';

type Env = Readonly<Record<string, string | undefined>>;

/** Lo que el `confirmar` real necesita poder hacer, preguntado a Kepler con el usuario de la conexión. */
async function permisosQueFaltan(c: PoolClient, tablaPoliza: string): Promise<string[]> {
  const r = (await c.query(
    `SELECT x.que FROM (VALUES
        ('INSERT en md.kdm1', has_table_privilege(current_user, 'md.kdm1', 'INSERT')),
        ('INSERT en md.kdm2', has_table_privilege(current_user, 'md.kdm2', 'INSERT')),
        ('UPDATE de md.kdm1.c42', has_column_privilege(current_user, 'md.kdm1', 'c42', 'UPDATE')),
        ('UPDATE de md.kdm1.c43', has_column_privilege(current_user, 'md.kdm1', 'c43', 'UPDATE')),
        ('UPDATE de md.kdm2.c24', has_column_privilege(current_user, 'md.kdm2', 'c24', 'UPDATE')),
        ('UPDATE en md.kdc1' || substr($1, 5, 2), has_table_privilege(current_user, 'md.kdc1' || substr($1, 5, 2), 'UPDATE')),
        ('INSERT en md.' || $1, has_table_privilege(current_user, 'md.' || $1, 'INSERT')),
        ('SELECT en md.' || $1, has_table_privilege(current_user, 'md.' || $1, 'SELECT'))
      ) x(que, ok) WHERE x.ok IS NOT TRUE`, [tablaPoliza])).rows as Array<{ que: string }>;
  return r.map((x) => `falta el permiso: ${x.que}`);
}

class AdaptadorEnsayo extends KeplerFacturaNoFiscalSinkAdapter {
  public fallas: string[] = [];
  public revisado: Record<string, unknown> | null = null;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async confirmar(c: PoolClient, w: EscrituraFacturaNoFiscal): Promise<void> {
    this.fallas = [
      ...(await revisarEscrituraFacturaNoFiscal(c, w)),
      ...(await permisosQueFaltan(c, w.plan.tablaPoliza)),
    ];
    const h = (await c.query(`SELECT btrim(c6) folio, to_char(c9::date, 'YYYY-MM-DD') fecha, c16::float8 total FROM _h`)).rows[0];
    const l = (await c.query(`SELECT count(*)::int n FROM _l`)).rows[0];
    const p = (await c.query(
      `SELECT btrim(c3) cuenta, btrim(c4) tipo, round(sum(c5)::numeric, 2)::float8 importe FROM _p GROUP BY 1, 2 ORDER BY 2 DESC, 1`)).rows;
    this.revisado = { factura: h, renglones: l.n, tabla_poliza: w.plan.tablaPoliza, poliza: w.poliza, movimientos: p, kdc126: w.plan.kdc126 };
    await c.query('ROLLBACK');
  }
}

interface Foto { ticket: unknown; contador: unknown; facturas_suite: number }

/** Lo que el ensayo NO debe mover: el ticket, el contador de la `UD1201` y las facturas de la Suite sobre ese ticket. */
async function foto(url: string, sucursal: string, caja: number, folio: string): Promise<Foto> {
  const k = new Client({ connectionString: url, connectionTimeoutMillis: 8000, statement_timeout: 20000 });
  await k.connect();
  try {
    const ticket = (await k.query(
      `SELECT btrim(c43) estado, c42::float8 saldo, (SELECT round(sum(l.c24)::numeric, 4)::float8 FROM md.kdm2 l
                WHERE l.c1 = k.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10::numeric AND l.c5 = k.c5 AND l.c6 = k.c6) pendiente
         FROM md.kdm1 k WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c6 = $3`,
      [sucursal, caja, folio])).rows[0] ?? null;
    const contador = (await k.query(
      `SELECT btrim(max(c6)) ultimo, count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12::numeric AND c5 = 1::numeric`,
      [sucursal])).rows[0];
    const fs = (await k.query(
      `SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12::numeric
          AND btrim(c36) = 'D' AND c37 = 10::numeric AND c38 = $2::numeric AND btrim(c39) = $3 AND btrim(c67) = 'SUITE'`,
      [sucursal, caja, folio])).rows[0].n as number;
    return { ticket, contador, facturas_suite: fs };
  } finally {
    await k.end();
  }
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  // `[CSU.46]` `cliente` = la clave del cliente del ticket con nombre (`kdm1.c10`), la que la cola guarda en
  // `customer_code`. Sin ella el escritor sólo acepta un ticket de CONTADO; con ella, sólo uno de ese cliente.
  const p = JSON.parse(json) as { sucursal: string; caja: number; folio: string; cutKey?: string; cliente?: string };
  if (!p.cutKey) throw new Error('Falta cutKey: el worker la manda siempre (CSU.44) y el ensayo recorre ese camino');
  const env: Env = { KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${p.sucursal}`]: url };

  const antes = await foto(url, p.sucursal, p.caja, p.folio);
  const ad = new AdaptadorEnsayo(env);
  const r = await ad.convertir({ sucursal: p.sucursal, caja: p.caja, folio: p.folio, cutKey: p.cutKey, ...(p.cliente ? { cliente: p.cliente } : {}) });
  await ad.onModuleDestroy();
  const despues = await foto(url, p.sucursal, p.caja, p.folio);

  console.log(JSON.stringify({ resultado: r, revisado: ad.revisado, fallas: ad.fallas, antes, despues }, null, 1));
  const intacto = JSON.stringify(antes) === JSON.stringify(despues);
  console.log(`CONTROL: el ticket, el último folio UD1201 y las facturas de la Suite quedaron ${intacto ? 'IGUAL' : 'DISTINTOS'} después del ensayo`);
  if (!intacto) process.exitCode = 2;
  else if (r.estado !== 'escrito' || !ad.revisado || ad.fallas.length) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
