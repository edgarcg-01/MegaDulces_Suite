/**
 * `[CB.95]` **Ensayo del traspaso `N-A-26` contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre el `KeplerTraspasoSinkAdapter` REAL —no una copia de su SQL— con el único paso que escribe (`confirmar`)
 * cambiado por revisar las tablas temporales y deshacer. Ver `README.md` de esta carpeta.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor 00
 *   2. JSON: { plantilla, origen, destino, importe, fecha? }  — `origen`/`destino` son claves de tesorería (`kdb1.c1`,
 *      p. ej. «1604», «2169»); `fecha` (YYYY-MM-DD, default hoy) puede ser de un mes pasado para probar el permiso de
 *      esa tabla de pólizas; `importe` conviene raro (0.01) para no toparse con un traspaso real.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import {
  KeplerTraspasoSinkAdapter, type EntregaTraspasoKepler, type EscrituraTraspasoKepler,
} from '../../../libs/finance/src/lib/bank/traspasos-entre-cuentas/kepler-traspaso-sink.adapter';
import { revisarEscrituraTraspaso } from '../../../libs/finance/src/lib/bank/traspasos-entre-cuentas/kepler-traspaso-sink.revision';
import { marcaDeTraspaso } from '../../../libs/finance/src/lib/bank/traspasos-entre-cuentas/traspaso-kepler.armador';

type Env = Readonly<Record<string, string | undefined>>;

class AdaptadorEnsayo extends KeplerTraspasoSinkAdapter {
  public fallas: string[] = [];
  public revisado: Record<string, unknown> | null = null;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async confirmar(c: PoolClient, w: EscrituraTraspasoKepler): Promise<void> {
    const r = await revisarEscrituraTraspaso(c, w);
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
  const p = JSON.parse(json) as { plantilla: string; origen: string; destino: string; importe: number; fecha?: string };
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const env: Env = { KEPLER_TRASPASO_ESCRITURA: 'encendida', KEPLER_PUSH_URL_00: url, KEPLER_TRASPASO_TEMPLATE_FOLIO_00: p.plantilla };
  const clave = `ENSAYO-CB95|${Date.now()}`;
  const traspaso: EntregaTraspasoKepler['traspaso'] = {
    clave, fecha: p.fecha ?? hoy, importe: p.importe, estado: 'falta_en_kepler', evidencias: ['llave_compartida'],
    origen: { cuenta_id: 'ensayo-o', etiqueta: p.origen, clave_kepler: p.origen, renglon_id: 'ensayo-o', concepto: null, hora: null },
    destino: { cuenta_id: 'ensayo-d', etiqueta: p.destino, clave_kepler: p.destino, renglon_id: 'ensayo-d', concepto: null, hora: null },
  };
  const ad = new AdaptadorEnsayo(env);
  const r = await ad.entregar({ sucursal: '00', traspaso, capturadaEn: { fecha: hoy, hora: '00:00' }, foliosConocidos: [] });
  console.log(JSON.stringify({ resultado: r, revisado: ad.revisado, fallas: ad.fallas }, null, 1));
  await ad.onModuleDestroy();
  // El control, con su propia conexión: después del ROLLBACK no quedó NINGÚN documento con la marca del ensayo.
  const { Client } = await import('pg');
  const k = new Client({ connectionString: url });
  await k.connect();
  const marca = marcaDeTraspaso(clave);
  const n = (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1='00' AND c2='N' AND btrim(c26)=$1`, [marca])).rows[0].n;
  await k.end();
  console.log(`CONTROL: documentos con la marca ${marca} en Kepler después del ensayo = ${n}`);
  if (n !== 0) process.exitCode = 2;
  else if (!ad.revisado || ad.fallas.length) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
