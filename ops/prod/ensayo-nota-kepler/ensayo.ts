/* eslint-disable no-console */
/**
 * `[ECA.11]` R0 — **Ensayo de «escribir la nota del SAT (X-D-55)» contra el Kepler vivo, desde `md`, sin escribir.**
 *
 * Corre el `KeplerNotaSinkAdapter` REAL —el acreedor (`kdxd`), su último documento, las facturas con su saldo de hoy
 * (`kdxe`), la nota plantilla, el renglón base de la póliza, las cuentas de `kdc126`, el contador `KFXD55SS.NN` con su
 * candado y el número de póliza D— y cambia el único paso que escribe (`confirmar`) por la revisión
 * (`revisarEscrituraNota`) + `ROLLBACK`. Lo único que toca el Kepler real son los candados de la transacción
 * (milisegundos) y lo que el ROLLBACK deshace.
 *
 * Entrada por stdin (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { "sucursal": "00", "plantilla": "<folio de una X-D-55 capturada por una persona>", "serie": "1",
 *              "acreedor": "C…", "timbrado": "YYYY-MM-DD", "concepto": "C-…",
 *              "nota": { "uuid", "rfcEmisor", "serie", "folio", "tipoRelacion": "01", "vigente": true, "moneda": "MXN",
 *                        "total", "iva", "ieps" },
 *              "facturas": [ { "tipo": 20, "subtipo": 1, "folio": "…", "aplicado": … } ] }
 *
 * La captura es AHORA (hora de México): la póliza cae en la tabla del mes en curso, como la escribiría R1.
 *
 * Salida: el resultado, las fallas (el verde exige cero), los avisos, lo revisado y el CONTROL (contador, notas con el
 * UUID, notas de la Suite, máximo y filas de la póliza D del mes, saldos de las facturas, `kdxg` del acreedor y las
 * cuentas de `kdc126`: como estaban). Código 1 = fallas o no llegó a revisar; 2 = el control falló.
 */
import * as readline from 'node:readline';
import type { PoolClient } from 'pg';

import { KeplerNotaSinkAdapter, type EscrituraNotaKepler, type EntregaNotaKepler } from '../../../libs/finance/src/lib/creditor-statements/kepler-nota-sink.adapter';
import { revisarEscrituraNota } from '../../../libs/finance/src/lib/creditor-statements/kepler-nota-sink.revision';

type Env = Readonly<Record<string, string | undefined>>;

class AdaptadorEnsayo extends KeplerNotaSinkAdapter {
  public revision: Awaited<ReturnType<typeof revisarEscrituraNota>> | null = null;
  public escritura: Omit<EscrituraNotaKepler, 'plan'> | null = null;
  constructor(private readonly envEnsayo: Env) { super(); }
  protected override get env(): Env { return this.envEnsayo; }
  protected override async confirmar(c: PoolClient, w: EscrituraNotaKepler): Promise<void> {
    this.revision = await revisarEscrituraNota(c, w);
    const { plan: _plan, ...resto } = w;
    this.escritura = resto;
    await c.query('ROLLBACK');
  }
}

const hoyMx = (): { fecha: string; hora: string } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
};

interface Entrada {
  sucursal: string; plantilla: string; serie?: string; acreedor: string; timbrado: string; concepto: string;
  nota: EntregaNotaKepler['nota']; facturas: EntregaNotaKepler['facturas'];
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as Entrada;
  const serie = String(p.serie ?? '1');
  if (!/^\d{2}$/.test(p.sucursal) || !/^\d{7}$/.test(p.plantilla) || !/^\d{1,2}$/.test(serie)) throw new Error('sucursal (2 dígitos), plantilla (7 dígitos) y serie');
  if (!p.acreedor || !p.nota?.uuid || !Array.isArray(p.facturas) || !p.facturas.length) throw new Error('acreedor, nota.uuid y al menos una factura');
  const env: Env = {
    KEPLER_NOTA_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${p.sucursal}`]: url,
    [`KEPLER_NOTA_TEMPLATE_FOLIO_${p.sucursal}`]: p.plantilla, [`KEPLER_NOTA_TEMPLATE_SERIE_${p.sucursal}`]: serie,
  };

  const hoy = hoyMx();
  const tabla = `kdc2${hoy.fecha.slice(2, 4)}${hoy.fecha.slice(5, 7)}`;
  const { Client } = await import('pg');
  const k = new Client({ connectionString: url, statement_timeout: 20000 });
  await k.connect();
  const llave = `KFXD55${serie.padStart(2, '0')}.${p.sucursal}`;
  const folios = p.facturas.map((f) => `${f.tipo}|${f.subtipo}|${f.folio}`);
  const foto = async (): Promise<string> => JSON.stringify((await k.query(
    `SELECT (SELECT btrim(c4) FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0) AS contador,
            (SELECT count(*) FROM md.kdm1 WHERE c1 = $2 AND c2 = 'X' AND c3 = 'D' AND c4 = 55 AND upper(c24) LIKE '%UUID ' || upper($3) || '%') AS con_uuid,
            (SELECT count(*) FROM md.kdm1 WHERE c1 = $2 AND c2 = 'X' AND c3 = 'D' AND c4 = 55 AND btrim(c67) = 'SUITE') AS de_la_suite,
            (SELECT count(*) FROM md.kdm1 WHERE c1 = $2 AND c2 = 'X' AND c3 = 'D' AND c4 = 55) AS notas,
            (SELECT max(c1) FROM md.${tabla} WHERE c8 = 'D') AS poliza_max,
            (SELECT count(*) FROM md.${tabla}) AS poliza_filas,
            (SELECT count(*) FROM md.kdxf) AS kdxf_filas,
            (SELECT string_agg(btrim(c4::text) || '-' || btrim(c5::text) || '-' || btrim(c6) || '=' || c20::text, ' ' ORDER BY c6) FROM md.kdxe
              WHERE btrim(c2) = $4 AND c3 = 'A' AND (btrim(c4::text) || '|' || btrim(c5::text) || '|' || btrim(c6)) = ANY($5::text[])) AS saldos,
            (SELECT string_agg(row_to_json(g)::text, ' ') FROM md.kdxg g WHERE btrim(c1) = 'PESOS' AND btrim(c2) = $2 AND btrim(c3) = $4) AS kdxg,
            (SELECT string_agg(row_to_json(x)::text, ' ' ORDER BY btrim(x.c1)) FROM md.kdc1${tabla.slice(4, 6)} x WHERE btrim(x.c1) IN ('201', '513', '122', '122-001', '122-002')) AS kdc126`,
    [llave, p.sucursal, p.nota.uuid, p.acreedor, folios])).rows[0]);
  const antes = await foto();

  const ad = new AdaptadorEnsayo(env);
  let resultado: unknown;
  try {
    const r = await ad.entregar({
      sucursal: p.sucursal, acreedor: p.acreedor, nota: p.nota, timbrado: p.timbrado, capturadoEn: hoy,
      concepto: p.concepto, facturas: p.facturas, facturaOriginal: null, aprobadoPor: 'ensayo-r0',
    });
    // Con la revisión en su lugar, «escrito» quiere decir que llegó a confirmar: el ROLLBACK lo deshizo.
    resultado = ad.revision && r.estado === 'escrito' ? { ...r, estado: 'ensayado_con_rollback' } : r;
  } finally {
    await ad.onModuleDestroy();
  }
  const despues = await foto();
  await k.end();

  console.log(JSON.stringify({
    sucursal: p.sucursal, uuid: p.nota.uuid, capturadoEn: hoy, resultado,
    escritura: ad.escritura, fallas: ad.revision?.fallas ?? null, avisos: ad.revision?.avisos ?? null,
    revisado: ad.revision?.revisado ?? null, control: { antes: JSON.parse(antes), despues: JSON.parse(despues), igual: antes === despues },
  }, null, 2));
  console.log(`notas con el UUID ${p.nota.uuid} en Kepler después del ensayo = ${JSON.parse(despues).con_uuid}`);
  if (antes !== despues) process.exit(2);
  if (!ad.revision || ad.revision.fallas.length) process.exit(1);
  console.log('VERDE');
}

main().catch((e) => { console.error(`ERROR ${(e as Error).message}`); process.exit(1); });
