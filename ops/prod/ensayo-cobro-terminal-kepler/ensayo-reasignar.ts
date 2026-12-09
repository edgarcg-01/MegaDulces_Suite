/**
 * `[CB.103.7]` **Ensayo del reasignador del corte cobrado de más contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre `reasignarCorteDeMas` del `KeplerCobroSinkAdapter` REAL —no una copia de su SQL— sobre un cobro real de la tienda:
 * lo relee con candado, comprueba que sus dos aplicaciones y su póliza son las del plan, mueve el importe entre las dos
 * aplicaciones (`kdm5`) y entre sus dos abonos `115`, y comprueba el efecto en los dos cortes. Cambia una cosa, y se
 * declara en la salida: `cerrar`, que en vez de `COMMIT` lee las dos aplicaciones y los dos abonos DENTRO de la
 * transacción (tienen que verse movidos) y hace `ROLLBACK`.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor de la sucursal
 *   2. JSON: un arreglo de `ReasignacionCorte` + `esperado: 'reasignado' | 'rechazado'`, todos de esa sucursal. Cada uno
 *      en su propia transacción, contra el Kepler como está (los planes NO se encadenan: el segundo del mismo día parte de
 *      lo que hay en Kepler, no de lo que habría movido el primero).
 *
 * El control, con otra conexión: las aplicaciones y la póliza del cobro quedan, después del ROLLBACK, exactamente como
 * estaban antes.
 */
import * as readline from 'node:readline';
import type { Client as PgClient, PoolClient } from 'pg';

import { KeplerCobroSinkAdapter } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';
import type { ReasignacionCorte } from '../../../libs/finance/src/lib/bank/depositos-terminal/reasignar-corte-de-mas';

type Env = Readonly<Record<string, string | undefined>>;
type Entrada = ReasignacionCorte & { esperado: 'reasignado' | 'rechazado' };

const POR_FOLIO = `c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = 5 AND c5 = 1 AND btrim(c6) = $2`;

async function aplicaciones(k: { query: PgClient['query'] }, e: Entrada) {
  return (await k.query(`SELECT c7::int AS renglon, btrim(c11) AS corte, round(c12::numeric,2)::float AS c12, round(c13::numeric,2)::float AS c13
                           FROM md.kdm5 WHERE ${POR_FOLIO} ORDER BY c7`, [e.sucursal, e.folioTienda])).rows;
}

class AdaptadorEnsayo extends KeplerCobroSinkAdapter {
  public actual: Entrada | null = null;
  public dentro: unknown = null;
  public deshecho = false;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  reiniciar(e: Entrada): void { this.actual = e; this.dentro = null; this.deshecho = false; }

  /** ⛔⛔ Nunca confirma: lee lo que quedó DENTRO de la transacción y la deshace. */
  protected override async cerrar(c: PoolClient): Promise<void> {
    try {
      this.dentro = { kdm5: await aplicaciones(c, this.actual as Entrada) };
    } finally {
      await c.query('ROLLBACK');
      this.deshecho = true;
    }
  }
}

/** Las aplicaciones del cobro y su póliza, leídas con otra conexión (sin candado). */
async function foto(k: PgClient, e: Entrada): Promise<Record<string, unknown>> {
  const kdm5 = await aplicaciones(k, e);
  const tablas = (await k.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                  WHERE n.nspname = 'md' AND c.relname ~ '^kdc2[0-9]{4}$' AND c.relname >= 'kdc22601'
                                    AND has_table_privilege(c.oid, 'SELECT') ORDER BY 1`)).rows.map((r) => String(r.relname));
  const poliza: Record<string, unknown[]> = {};
  for (const t of tablas) {
    const r = (await k.query(`SELECT c1::int AS poliza, c10::int AS renglon, btrim(c3) AS cuenta, btrim(c4) AS ca, round(c5::numeric,2)::float AS c5,
                                     round(c9::numeric,4)::float AS c9 FROM md.${t}
                               WHERE c8 = 'I' AND btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = '5' AND btrim(c19) = $1 ORDER BY c10`,
    [e.folioTienda])).rows;
    if (r.length) poliza[t] = r;
  }
  return { kdm5, poliza };
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const entradas = JSON.parse(json) as Entrada[];
  const sucursales = [...new Set(entradas.map((e) => e.sucursal))];
  if (sucursales.length !== 1) throw new Error(`Las entradas son de ${sucursales.length} sucursales: una URL es de un servidor`);
  const s = sucursales[0];
  const ad = new AdaptadorEnsayo({ [`KEPLER_COBRO_TERMINAL_REASIGNAR_${s}`]: 'encendida', [`KEPLER_PUSH_URL_${s}`]: url });

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  let cambiados = 0;
  let malos = 0;
  for (const e of entradas) {
    ad.reiniciar(e);
    const antes = await foto(k, e);
    const r = await ad.reasignarCorteDeMas(e);
    const despues = await foto(k, e);
    const igual = JSON.stringify(antes) === JSON.stringify(despues);
    if (!igual) cambiados += 1;
    const dentro = (ad.dentro as { kdm5?: { corte: string; c12: number }[] } | null)?.kdm5 ?? [];
    const de = dentro.find((x) => x.corte === e.desde.corte)?.c12;
    const ha = dentro.find((x) => x.corte === e.hacia.corte)?.c12;
    const movido = r.estado === 'reasignado' && ad.deshecho
      && Math.round(((de ?? NaN) - (e.desde.aplicado - e.monto)) * 100) === 0 && Math.round(((ha ?? NaN) - (e.hacia.aplicado + e.monto)) * 100) === 0;
    const verde = e.esperado === 'reasignado' ? movido : r.estado === 'rechazado';
    if (!verde) malos += 1;
    console.log(JSON.stringify({
      cobro: `${s}/U-A-5/${e.folioTienda}`, corte_de_mas: e.desde.corte, caja_destino: e.hacia.corte, monto: e.monto, esperado: e.esperado, verde, resultado: r,
      deshecho: ad.deshecho, dentro_de_la_transaccion: ad.dentro, antes, despues_del_rollback_igual: igual,
    }, null, 1));
  }
  await k.end();
  await ad.onModuleDestroy();
  console.log(`CONTROL: cobros que cambiaron después del ROLLBACK = ${cambiados} · entradas no verdes = ${malos} de ${entradas.length}`);
  if (cambiados) process.exitCode = 2;
  else if (malos) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
