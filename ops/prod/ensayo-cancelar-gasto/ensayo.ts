/**
 * `[PGP.265]` R1 C2 — **Ensayo de «cancelar el gasto (X-A-10) que escribió la Suite» contra el Kepler vivo, desde `md`,
 * sin escribir.**
 *
 * Corre el `KeplerGastoCancelacionAdapter` REAL: el gasto, su solicitud, su cargo, su póliza y el acumulado del acreedor
 * con candado, los permisos de `pgp265_cancelar_gasto.sql`, la regla del C1 y las sentencias DE VERDAD dentro de la
 * transacción. Antes de la primera toma la foto de los acumulados (`fotoDeAcumulados`); en el lugar del COMMIT revisa lo
 * que quedó contra R0 (`revisarCancelacionGasto`) y hace `ROLLBACK`. Lo único que toca el Kepler real son los candados de
 * la transacción (milisegundos) y lo que el ROLLBACK deshace.
 *
 * Entrada por stdin (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { "sucursal": "05", "gasto": "0000123" }   (un X-A-10 que escribió la Suite, vivo, del mes en curso)
 *
 * Lo que el vale guardaría (la solicitud, la tabla y el número de la póliza, la marca) se lee del mismo Kepler.
 *
 * Salida: el resultado, las fallas (el verde exige cero), los avisos, lo revisado y el CONTROL (el gasto, la solicitud,
 * sus renglones, la cuenta por pagar, la póliza, el acumulado del acreedor y el contador: como estaban). Código 1 =
 * fallas o no llegó a revisar; 2 = el control falló.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import { tablaPolizaDelMes } from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
import {
  KeplerGastoCancelacionAdapter, type EscrituraCancelacionGasto,
} from '../../../libs/finance/src/lib/expense-proofs/comprobacion-kepler/kepler-gasto-cancelacion.adapter';
import {
  fotoDeAcumulados, revisarCancelacionGasto, type FotoDeAcumulados,
} from '../../../libs/finance/src/lib/expense-proofs/comprobacion-kepler/kepler-gasto-cancelacion.revision';

type Env = Readonly<Record<string, string | undefined>>;

class AdaptadorEnsayo extends KeplerGastoCancelacionAdapter {
  public revision: Awaited<ReturnType<typeof revisarCancelacionGasto>> | null = null;
  public foto: FotoDeAcumulados | null = null;
  public sentencias: string[] = [];
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async antesDeEscribir(c: PoolClient, w: EscrituraCancelacionGasto): Promise<void> {
    this.foto = await fotoDeAcumulados(c, w);
    this.sentencias = w.sentencias.map((s) => `${s.que} (${s.esperadas})`);
  }
  protected override async confirmar(c: PoolClient, w: EscrituraCancelacionGasto): Promise<void> {
    this.revision = await revisarCancelacionGasto(c, w, this.foto as FotoDeAcumulados);
    await c.query('ROLLBACK');
  }
}

const ahoraMx = (): { fecha: string; hora: string } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
};

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as { sucursal: string; gasto: string };
  if (!/^\d{2}$/.test(p.sucursal) || !/^\d{7}$/.test(p.gasto)) throw new Error('sucursal (2 dígitos) y gasto (7 dígitos)');
  const env: Env = { KEPLER_GASTO_CANCELACION: 'encendida', [`KEPLER_PUSH_URL_${p.sucursal}`]: url };

  const { Client } = await import('pg');
  const k = new Client({ connectionString: url, statement_timeout: 20000 });
  await k.connect();
  const g = (await k.query(
    `SELECT btrim(g.c39) AS solicitud, to_char(g.c9, 'YYYY-MM-DD') AS fecha, btrim(g.c10) AS acreedor, btrim(g.c67) AS capturista, btrim(s.c26) AS marca
       FROM md.kdm1 g
       LEFT JOIN md.kdm1 s ON s.c1 = g.c1 AND s.c2 = 'X' AND s.c3 = 'A' AND s.c4 = 15 AND s.c5 = 1 AND btrim(s.c6) = btrim(g.c39)
      WHERE g.c1 = $1 AND g.c2 = 'X' AND g.c3 = 'A' AND g.c4 = 10 AND g.c5 = 1 AND btrim(g.c6) = $2`, [p.sucursal, p.gasto])).rows[0];
  if (!g) throw new Error(`No existe el gasto ${p.gasto} en ${p.sucursal}`);
  const tabla = tablaPolizaDelMes(g.fecha);
  if (!tabla) throw new Error(`El gasto ${p.gasto} no tiene fecha (${g.fecha})`);
  const polizas = (await k.query(
    `SELECT DISTINCT c1::int AS n FROM md.${tabla}
      WHERE btrim(c8) = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND c18 = 1 AND btrim(c19) = $1`, [p.gasto])).rows as Array<{ n: number }>;
  if (polizas.length !== 1) throw new Error(`El gasto ${p.gasto} tiene ${polizas.length} pólizas D en ${tabla}: se esperaba una`);
  const poliza = polizas[0].n;
  const foto = async (): Promise<string> => JSON.stringify((await k.query(
    `SELECT (SELECT btrim(c43) || ' ' || c16::text || ' ' || c42::text FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2) AS gasto,
            (SELECT btrim(c43) || ' ' || c16::text || ' ' || c42::text FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1 AND btrim(c6) = $3) AS solicitud,
            (SELECT count(*) FROM md.kdm6 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 IN (10, 15) AND c5 = 1 AND btrim(c6) IN ($2, $3)) AS renglones,
            (SELECT string_agg(c11::text || '/' || c17::text || '/' || c20::text, ',') FROM md.kdxe WHERE btrim(c1) = $1 AND btrim(c2) = $4 AND btrim(c3) = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2) AS cargo,
            (SELECT string_agg(btrim(c6) || ':' || c5::text || ':' || btrim(c19), ',' ORDER BY c10) FROM md.${tabla} WHERE btrim(c8) = 'D' AND c1 = $5) AS poliza,
            (SELECT row_to_json(x)::text FROM md.kdxg x WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $4) AS acreedor,
            (SELECT btrim(c4) FROM md.sqliov WHERE c1 = $6 AND c2 = 0 AND c3 = 0) AS contador`,
    [p.sucursal, p.gasto, g.solicitud, g.acreedor, poliza, `KFXA1001.${p.sucursal}`])).rows[0]);
  const antes = await foto();

  const ahora = ahoraMx();
  const ad = new AdaptadorEnsayo(env);
  let resultado: unknown;
  try {
    resultado = await ad.cancelar({
      sucursal: p.sucursal,
      vale: { folio: p.gasto, solicitud: g.solicitud, tablaPoliza: tabla, poliza, marca: g.marca, dueno: 'ensayo-dueno' },
      autoriza: 'ensayo-autoriza', hoy: ahora.fecha, hora: ahora.hora, pagosEnLaSuite: [], sinIva: null,
    });
  } finally {
    await ad.onModuleDestroy();
  }
  const despues = await foto();
  await k.end();

  // El resultado trae la foto de lo que se borraría (renglones con textos): para el registro basta su forma.
  const r = resultado as { estado?: string; motivo?: string } | undefined;
  console.log(JSON.stringify({
    sucursal: p.sucursal, gasto: p.gasto, solicitud: g.solicitud, capturista: g.capturista, poliza: `${tabla}/D/${poliza}`,
    resultado: { estado: r?.estado, motivo: r?.motivo }, sentencias: ad.sentencias,
    fallas: ad.revision?.fallas ?? null, avisos: ad.revision?.avisos ?? null, revisado: ad.revision?.revisado ?? null,
    control: { igual: antes === despues, ...(antes === despues ? {} : { antes: JSON.parse(antes), despues: JSON.parse(despues) }) },
  }, null, 2));
  if (antes !== despues) process.exit(2);
  if (!ad.revision || ad.revision.fallas.length) process.exit(1);
}

main().catch((e) => { console.error(`ERROR ${(e as Error).message}`); process.exit(1); });
