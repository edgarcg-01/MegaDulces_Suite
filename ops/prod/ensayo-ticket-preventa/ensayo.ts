/**
 * `[MCP.40.2.3]` **Ensayo del ticket de la preventa contra el Kepler vivo, desde `md`, con ROLLBACK.**
 *
 * Corre el escritor REAL (`KeplerTicketPreventaSinkAdapter.escribir`, por `KeplerTicketPreventaEnsayo`) —no una copia de su
 * SQL— con el único paso que escribe cambiado por revisar las tablas temporales y deshacer. Existe aparte del spec
 * (`kepler-ticket-preventa-sink.ensayo.spec.ts`) porque `pg_hba.conf` de Kepler sólo acepta a `kepler_push` desde `md`, y en
 * `md` no hay node ni el repo: esto se empaqueta en UN archivo y corre en un contenedor que se borra al terminar. Ver
 * `README.md` de esta carpeta.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor de la sucursal (la 01)
 *   2. (opcional) JSON: { "apertura": "ultima", "pedido": <EntregaTicket> }. Sin pedido, el de la prueba en vivo del
 *      2026-12-05 con la marca `PD-2026-99999`. Con `"apertura": "ultima"` corre aunque la caja no esté abierta hoy, y lo dice.
 *
 * Sale con 0 si la revisión no tiene fallas, 1 si las tiene (o no se llegó a revisar), y 2 si después del ensayo Kepler tiene
 * un ticket con la marca: eso no debe pasar nunca, y hay que avisar a quien administra Kepler.
 */
import * as readline from 'node:readline';
import { Client } from 'pg';

import type { EntregaTicket } from '../../../libs/commercial/src/lib/presale-control/ticket-kepler/kepler-ticket-preventa-sink.adapter';
import { KeplerTicketPreventaEnsayo, PEDIDO_PRUEBA_EN_VIVO } from '../../../libs/commercial/src/lib/presale-control/ticket-kepler/kepler-ticket-preventa-sink.ensayo';

export interface PeticionEnsayo { apertura?: 'ultima' | 'abierta-hoy'; pedido?: EntregaTicket }

const dos = (n: number): string => String(n).padStart(2, '0');

/** Lo que se lee antes y después, con su propia conexión: la caja, los dos contadores y los tickets con la marca. */
async function foto(url: string, e: EntregaTicket): Promise<Record<string, unknown>> {
  const k = new Client({ connectionString: url, application_name: 'mcp40-ensayo' });
  await k.connect();
  try {
    return {
      aperturas: (await k.query(
        `SELECT c3::int apertura, btrim(c4::text) abierta, to_char(c5::date, 'YYYY-MM-DD') del, c49::text venta FROM md.kdpv_folio_caja
          WHERE btrim(c1) = $1 AND btrim(c2::text) = $2 ORDER BY c3 DESC LIMIT 2`, [e.sucursal, String(e.caja)])).rows,
      contadores: Object.fromEntries((await k.query(
        `SELECT btrim(c1) llave, btrim(c4::text) c4 FROM md.sqliov WHERE c1 = ANY($1::text[]) AND c2 = 0 AND c3 = 0 ORDER BY 1`,
        [[`KFUD10${dos(e.caja)}.${e.sucursal}`, `KFUD1201.${e.sucursal}`]])).rows.map((r) => [r.llave, r.c4])),
      tickets_con_la_marca: (await k.query(
        `SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND btrim(coalesce(c24, '')) = $2`, [e.sucursal, e.marca])).rows[0].n,
    };
  } finally {
    await k.end();
  }
}

/** El ensayo entero. Devuelve el código de salida (0 verde, 1 fallas, 2 quedó algo escrito). Lo usa también la prueba local. */
export async function ensayar(url: string, p: PeticionEnsayo = {}): Promise<number> {
  const e = p.pedido ?? PEDIDO_PRUEBA_EN_VIVO;
  const antes = await foto(url, e);
  console.log(JSON.stringify({ antes }, null, 1));

  const w = new KeplerTicketPreventaEnsayo({ env: { [`KEPLER_PUSH_URL_${e.sucursal}`]: url }, apertura: p.apertura ?? 'abierta-hoy' });
  let resultado: unknown;
  try {
    resultado = await w.escribir(e);
  } finally {
    await w.onModuleDestroy();
  }
  console.log(JSON.stringify({ resultado, apertura_usada: w.aperturaUsada, revision: w.revision }, null, 1));

  const despues = await foto(url, e);
  console.log(JSON.stringify({ despues }, null, 1));
  if (JSON.stringify(antes['contadores']) !== JSON.stringify(despues['contadores'])) {
    console.log('AVISO: un contador cambió durante el ensayo. El ensayo no deja nada (la marca da 0): lo más probable es que la caja haya guardado un documento en ese momento; cruzarlo con kdm1.');
  }
  const n = Number(despues['tickets_con_la_marca']);
  console.log(`CONTROL: tickets con la marca ${e.marca} en Kepler después del ensayo = ${n}`);
  if (n !== 0) return 2;
  const verde = !!w.revision && w.revision.fallas.length === 0 && (resultado as { estado?: string })?.estado === 'escrito';
  console.log(verde ? 'VERDE: la revisión no tiene fallas.' : 'ROJO: ver resultado y revision.fallas.');
  return verde ? 0 : 1;
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) if (l.trim()) lineas.push(l.trim());
  const [url, json] = lineas;
  if (!url) throw new Error('Falta la primera línea de entrada: la URL de kepler_push del servidor');
  process.exitCode = await ensayar(url, json ? (JSON.parse(json) as PeticionEnsayo) : {});
}

if (require.main === module) main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
