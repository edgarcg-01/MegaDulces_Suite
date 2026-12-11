/* eslint-disable no-console */
/**
 * `[CC.38]` Ensayo de `cancelarCobroSinTimbre`: corre **el método de producción** contra el Kepler vivo y termina en
 * `ROLLBACK`. ⛔ No hay ningún camino que confirme: para eso está `cancelar-sin-timbre.ts`.
 *
 * Entrada por stdin, una línea cada una:
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { "sucursal":"08", "folio":"0000667", "referencia":"SUITE-R0-C2023-1049" }
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import { KeplerCobroSinkAdapter, type CancelacionSinTimbre } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';
import { estadoDelCobro } from './cancelar-sin-timbre.estado';

class EnsayoCancelacion extends KeplerCobroSinkAdapter {
  constructor(private readonly url: string, private readonly sucursal: string) { super(); }
  protected override get env(): NodeJS.ProcessEnv {
    return { ...process.env, [`KEPLER_COBRO_CANCELAR_SIN_TIMBRE_${this.sucursal}`]: 'encendida', [`KEPLER_PUSH_URL_${this.sucursal}`]: this.url } as NodeJS.ProcessEnv;
  }
  /** ⛔ Incondicional: no hay ningún camino que confirme. */
  protected override async cerrar(c: PoolClient): Promise<void> {
    await c.query('ROLLBACK');
    console.log('— ROLLBACK: nada quedó escrito —');
  }
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const e = JSON.parse(json) as CancelacionSinTimbre;
  if (!e.sucursal || !e.folio || !e.referencia) throw new Error('El JSON pide sucursal, folio y referencia');

  const antes = await estadoDelCobro(url, e);
  console.log('ANTES', JSON.stringify(antes));
  const sink = new EnsayoCancelacion(url, e.sucursal);
  const r = await sink.cancelarCobroSinTimbre(e);
  console.log(JSON.stringify({ resultado: r }, null, 1));
  const despues = await estadoDelCobro(url, e);
  console.log('DESPUÉS DEL ROLLBACK', JSON.stringify(despues));
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('⛔ QUEDÓ ALGO CAMBIADO: el ensayo no deshizo');
  console.log('CONTROL: igual que antes');
  await sink.onModuleDestroy();
}

main().catch((err) => { console.error(`ERROR: ${(err as Error).message}`); process.exit(1); });
