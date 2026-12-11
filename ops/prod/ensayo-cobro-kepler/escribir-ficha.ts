/* eslint-disable no-console */
/**
 * `[CC.38]` R0 — ⛔⛔ **ESCRIBE DE VERDAD UN COBRO `U-A-7` CON SU FICHA DE CFDI EN KEPLER. CONFIRMA. NO DESHACE.**
 *
 * Hermano de `ensayo-ficha.ts`, que corre **el mismo adaptador de producción** (`KeplerCobroSinkAdapter`) y deshace.
 * Éste no cambia nada del adaptador: confirma como confirmaría la pantalla. Existe aparte, y se llama como lo que
 * hace, para que el ensayo nunca tenga un camino que confirme.
 *
 * **Para qué existe:** contestar si Kepler TIMBRA un cobro que escribió la Suite cuando la Suite escribe también la
 * ficha del CFDI (`md.kdfe33m1`, «creada, sin timbrar»), que es lo que faltó en `CC.34`. Edgar firmó D1 y autorizó
 * escribirlo el 2026-12-10 (*«si, empuja y escríbelo»*), con un depósito real y legítimo: el dinero está en el
 * banco, el cliente puso su código en la referencia y la factura cuadra al centavo.
 *
 * ── Lo que hay que saber antes de correrlo ──────────────────────────────────────────────────────────────────────
 *  · ⛔ **Puede quedar un cobro SIN complemento de pago** si Kepler no lo timbra. Entonces se borra con el
 *    procedimiento de `CC.34` (`ops/prod/kepler-grants/cc34_borrar_cobro_suite_0000900.sql` como modelo) y la
 *    persona lo captura a mano.
 *  · La **referencia** (`kdm1.c11`) es la llave: correrlo dos veces encuentra el cobro ya escrito y no escribe otro.
 *  · La **fecha** es la del depósito, no la de hoy: el complemento declara cuándo se pagó.
 *
 * Entrada por stdin, una línea cada una:
 *   1. la URL de `kepler_push` del servidor
 *   2. JSON: { "sucursal":"08", "cliente":"C2023", "fecha":"2026-12-08", "referencia":"…",
 *              "facturas":[{ "tipo":8, "serie":1, "folio":"0001049", "monto":5594.63 }] }
 * Y **el argumento `--escribir-de-verdad`**: sin él, no escribe nada y lo dice.
 */
import * as readline from 'node:readline';

import { KeplerCobroSinkAdapter, type EntregaCobro } from '../../../libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter';

/** El adaptador de producción, con la bandera encendida sólo para este proceso y la URL de la sucursal pedida. */
class EscrituraCobro extends KeplerCobroSinkAdapter {
  constructor(private readonly url: string, private readonly sucursal: string) { super(); }
  protected override get env(): NodeJS.ProcessEnv {
    return { ...process.env, KEPLER_COBRO_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${this.sucursal}`]: this.url } as NodeJS.ProcessEnv;
  }
}

async function main(): Promise<void> {
  if (!process.argv.includes('--escribir-de-verdad')) {
    console.log('Sin --escribir-de-verdad no se escribe nada. Para ensayar sin dejar nada, usa ensayo-ficha.ts.');
    return;
  }
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const e = JSON.parse(json) as EntregaCobro;
  if (!e.sucursal || !e.cliente || !e.fecha || !e.referencia || !e.facturas?.length) {
    throw new Error('El JSON pide sucursal, cliente, fecha, referencia y al menos una factura');
  }

  const sink = new EscrituraCobro(url, e.sucursal);
  const r = await sink.entregar(e);
  console.log(JSON.stringify({ resultado: r }, null, 1));

  // El testigo, con una conexión NUEVA: lo confirmado tiene que estar, una vez, con su ficha sin timbrar.
  if (r.estado === 'escrito') {
    const { Client } = await import('pg');
    const k = new Client({ connectionString: url });
    await k.connect();
    try {
      const q = await k.query(
        `SELECT (SELECT count(*) FROM md.kdm1 WHERE c1=$1 AND c2='U' AND c3='A' AND c4=7 AND btrim(c11)=$2) AS kdm1,
                (SELECT count(*) FROM md.kdfe33m1 WHERE c1=$1 AND btrim(c13)=$3
                    AND btrim(c9)='U' AND btrim(c10)='A' AND btrim(c11::text)='7') AS ficha`,
        [e.sucursal, e.referencia, r.kepler.folio]);
      console.log(`TESTIGO tras confirmar: kdm1=${q.rows[0].kdm1} ficha=${q.rows[0].ficha} (los dos deben ser 1)`);
      if (Number(q.rows[0].kdm1) !== 1 || Number(q.rows[0].ficha) !== 1) throw new Error('⛔ Lo confirmado no está como debía');
    } finally {
      await k.end();
    }
  }
  await sink.onModuleDestroy();
}

main().catch((err) => { console.error(`ERROR: ${(err as Error).message}`); process.exit(1); });
