/**
 * `[CB.103.5]` **Ensayo del cancelador del duplicado de la tienda contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre `cancelarDuplicadoDeTienda` del `KeplerCobroSinkAdapter` REAL —no una copia de su SQL— sobre un `U-A-5` real que
 * tecleó la tienda: lo relee con candado, arma el plan, borra su aplicación a los cortes (`kdm5`) y su póliza, resta
 * `kdc126` en los dos juegos, deja el documento en `C` y la cartera en cero, y comprueba que cada corte recuperó lo
 * aplicado. Cambian dos cosas, y las dos se declaran en la salida:
 *   - `cerrar`: en vez de `COMMIT` lee el documento DENTRO de la transacción (tiene que verse cancelado) y hace `ROLLBACK`;
 *   - `verificarCobroDeLaSuite`: un cobro real de la tienda no tiene pareja de la Suite (si la tuviera, sería un duplicado
 *     vivo y no se ensayaría: se cancelaría). Con `"suiteReal": true` el elemento corre la verificación verdadera, que
 *     tiene que rechazar.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor de la sucursal
 *   2. JSON: un arreglo de { sucursal, folioTienda, importeDeposito, cortesDelDia: [folio], folioSuite?, suiteReal?,
 *      esperado: 'cancelado' | 'rechazado' }, todos de esa sucursal. Cada uno en su propia transacción.
 *
 * El control, con otra conexión: el documento, su cartera, su aplicación y su póliza quedan, después del ROLLBACK,
 * exactamente como estaban antes. `kdc126` no se compara: la tienda captura a la vez y lo mueve.
 */
import * as readline from 'node:readline';
import type { Client as PgClient, PoolClient } from 'pg';

import {
  KeplerCobroSinkAdapter, type CancelacionDuplicado,
} from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';

type Env = Readonly<Record<string, string | undefined>>;
type Entrada = CancelacionDuplicado & { suiteReal?: boolean; esperado: 'cancelado' | 'rechazado' };

const POR_FOLIO = `c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = 5 AND c5 = 1 AND btrim(c6) = $2`;

class AdaptadorEnsayo extends KeplerCobroSinkAdapter {
  public actual: Entrada | null = null;
  public dentro: Record<string, unknown> | null = null;
  public deshecho = false;
  public suiteOmitida = false;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  reiniciar(e: Entrada): void { this.actual = e; this.dentro = null; this.deshecho = false; this.suiteOmitida = false; }

  protected override async verificarCobroDeLaSuite(c: PoolClient, e: CancelacionDuplicado): Promise<string | null> {
    if (this.actual?.suiteReal) return super.verificarCobroDeLaSuite(c, e);
    this.suiteOmitida = true;
    return null;
  }

  /** ⛔⛔ Nunca confirma: lee lo que quedó DENTRO de la transacción y la deshace. */
  protected override async cerrar(c: PoolClient): Promise<void> {
    try {
      const e = this.actual as Entrada;
      const d = (await c.query(`SELECT btrim(coalesce(c43,'')) AS c43, round(c16::numeric,2)::float AS c16, round(c42::numeric,2)::float AS c42,
                                       btrim(coalesce(c11,'')) AS c11, btrim(coalesce(c67,'')) AS c67 FROM md.kdm1 WHERE ${POR_FOLIO}`,
      [e.sucursal, e.folioTienda])).rows[0];
      const kdm5 = Number((await c.query(`SELECT count(*)::int n FROM md.kdm5 WHERE ${POR_FOLIO}`, [e.sucursal, e.folioTienda])).rows[0].n);
      const kdue = (await c.query(`SELECT round(c11::numeric,2)::float AS c11, round(c17::numeric,2)::float AS c17, btrim(coalesce(c16,'')) AS c16
                                     FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = 5 AND c5 = 1 AND btrim(c6) = $2`, [e.sucursal, e.folioTienda])).rows[0];
      this.dentro = { kdm1: d, kdm5, kdue };
    } finally {
      await c.query('ROLLBACK');
      this.deshecho = true;
    }
  }
}

/** Lo que tiene el documento de la tienda en Kepler, leído con otra conexión (sin candado). */
async function foto(k: PgClient, e: Entrada): Promise<Record<string, unknown>> {
  const p = [e.sucursal, e.folioTienda];
  const kdm1 = (await k.query(`SELECT btrim(coalesce(c43,'')) AS c43, round(c16::numeric,2)::float AS c16, round(c42::numeric,2)::float AS c42,
                                      btrim(coalesce(c11,'')) AS c11, btrim(coalesce(c67,'')) AS c67, to_char(c68,'YYYY-MM-DD') AS c68, c69
                                 FROM md.kdm1 WHERE ${POR_FOLIO}`, p)).rows[0] ?? null;
  const kdm5 = (await k.query(`SELECT count(*)::int n, coalesce(round(sum(c12)::numeric,2),0)::float s FROM md.kdm5 WHERE ${POR_FOLIO}`, p)).rows[0];
  const kdue = (await k.query(`SELECT round(c11::numeric,2)::float AS c11, round(c17::numeric,2)::float AS c17, btrim(coalesce(c16,'')) AS c16
                                 FROM md.kdue WHERE c1 = $1 AND c3 = 'A' AND c4 = 5 AND c5 = 1 AND btrim(c6) = $2`, p)).rows[0] ?? null;
  const tablas = (await k.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                  WHERE n.nspname = 'md' AND c.relname ~ '^kdc2[0-9]{4}$' AND c.relname >= 'kdc22601'
                                    AND has_table_privilege(c.oid, 'SELECT') ORDER BY 1`)).rows.map((r) => String(r.relname));
  const poliza: Record<string, number> = {};
  for (const t of tablas) {
    const n = Number((await k.query(`SELECT count(*)::int n FROM md.${t} WHERE c8 = 'I' AND btrim(c15) = 'U' AND btrim(c16) = 'A'
                                        AND btrim(c17::text) = '5' AND btrim(c19) = $1`, [e.folioTienda])).rows[0].n);
    if (n) poliza[t] = n;
  }
  return { kdm1, kdm5, kdue, poliza };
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
  const ad = new AdaptadorEnsayo({ [`KEPLER_COBRO_TERMINAL_CANCELAR_${s}`]: 'encendida', [`KEPLER_PUSH_URL_${s}`]: url });

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  let cambiados = 0;
  let malos = 0;
  for (const e0 of entradas) {
    const e: Entrada = { ...e0, folioSuite: e0.folioSuite ?? '0000000' };
    ad.reiniciar(e);
    const antes = await foto(k, e);
    const r = await ad.cancelarDuplicadoDeTienda(e);
    const despues = await foto(k, e);
    const igual = JSON.stringify(antes) === JSON.stringify(despues);
    if (!igual) cambiados += 1;
    const dentro = ad.dentro as { kdm1?: { c43?: string }; kdm5?: number; kdue?: { c11?: number } } | null;
    const cancelado = r.estado === 'cancelado' && ad.deshecho && dentro?.kdm1?.c43 === 'C' && dentro?.kdm5 === 0 && dentro?.kdue?.c11 === 0;
    const verde = e.esperado === 'cancelado' ? cancelado : r.estado === 'rechazado';
    if (!verde) malos += 1;
    console.log(JSON.stringify({
      folio: `${s}/U-A-5/${e.folioTienda}`, esperado: e.esperado, verde, resultado: r,
      verificacion_de_la_suite: ad.suiteOmitida ? 'OMITIDA (ensayo: el cobro de la tienda no tiene pareja de la Suite)' : 'real',
      deshecho: ad.deshecho, dentro_de_la_transaccion: ad.dentro, antes, despues_del_rollback_igual: igual,
    }, null, 1));
  }
  await k.end();
  await ad.onModuleDestroy();
  console.log(`CONTROL: documentos que cambiaron después del ROLLBACK = ${cambiados} · entradas no verdes = ${malos} de ${entradas.length}`);
  if (cambiados) process.exitCode = 2;
  else if (malos) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
