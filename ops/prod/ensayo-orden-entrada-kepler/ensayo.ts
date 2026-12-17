/* eslint-disable no-console */
/**
 * `[PQ.112.6]` **Ensayo del escritor REAL de la orden de entrada contra el Kepler vivo, con ROLLBACK** (E4a, anexo R §9b).
 *
 * `ensayo.sql` probó la huella en SQL; esto corre la pieza que va a usar el worker (`escribirOrdenEntrada`, de
 * `libs/commercial/src/lib/commercial-receiving/kepler-orden-entrada.ts`), no una copia, en una sola transacción:
 *   1. la escribe con lo del vale (o lo que se le pase), y lee existencia, costo y folio;
 *   2. la llama OTRA VEZ en la misma transacción: tiene que contestar «ya existía, la capturó SUITE» sin escribir;
 *   3. controles negativos: `kdik.c15` y `kdil.c4` tienen que rebotar por permiso;
 *   4. ROLLBACK, y una foto con OTRA conexión antes y después: tiene que salir idéntica.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` de la sucursal
 *   2. JSON: { sucursal, serie, folio, recibidos }   `recibidos`: "todo" (lo del vale) o [{ renglon, cantidad }]
 * Sale con 0 si todo fue como se esperaba, 2 si la foto cambió (avisar a quien administra Kepler), 3 si algo falló.
 */
import * as readline from 'node:readline';

import { escribirOrdenEntrada, LLAVE_VALE_SQL, ordenDelVale, type RecibidoDelVale } from '../../../libs/commercial/src/lib/commercial-receiving/kepler-orden-entrada';

interface Entrada { sucursal: string; serie: number; folio: string; recibidos: RecibidoDelVale[] | 'todo' }

async function main(): Promise<number> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as Entrada;
  const llave = [p.sucursal, p.serie, p.folio];
  const { Client } = await import('pg');

  /** La foto, con su propia conexión: contador, vale, órdenes ligadas, kardex del folio y existencia/costo de sus productos. */
  const foto = async (): Promise<string> => {
    const k = new Client({ connectionString: url });
    await k.connect();
    try {
      const contador = (await k.query(`SELECT c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA4001.${p.sucursal}`])).rows;
      const vale = (await k.query(`SELECT btrim(c43) c43, c42::text c42 FROM md.kdm1 WHERE ${LLAVE_VALE_SQL}`, llave)).rows;
      const ren = (await k.query(`SELECT c7::int r, btrim(c8) sku, c9::text c9, c24::text c24, btrim(c29::text) alm FROM md.kdm2 WHERE ${LLAVE_VALE_SQL} ORDER BY c7`, llave)).rows;
      const skus = ren.map((x) => String(x['sku']));
      const il = (await k.query(`SELECT c1::text, c2::text, c3, c4::text, c6::text, c8::text, c9::text FROM md.kdil WHERE c3 = ANY($1) ORDER BY 1,2,3`, [skus])).rows;
      const ik = (await k.query(`SELECT c1::text, c2, c5::text, c8::text, c14::text, c16::text FROM md.kdik WHERE c2 = ANY($1) ORDER BY 1,2`, [skus])).rows;
      const ordenes = (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 40 AND c37 = 37 AND c38 = $2 AND c39 = $3`, llave)).rows;
      return JSON.stringify({ contador, vale, ren, il, ik, ordenes });
    } finally { await k.end(); }
  };

  const antes = await foto();
  console.log(`ANTES: ${antes}`);
  const parsed = JSON.parse(antes) as { ren: Array<{ r: number; c9: string }> };
  const recibidos: RecibidoDelVale[] = p.recibidos === 'todo'
    ? parsed.ren.map((x) => ({ renglon: Number(x.r), cantidad: Number(x.c9) }))
    : p.recibidos;
  console.log(`RECIBIDOS: ${JSON.stringify(recibidos)}`);

  const c = new Client({ connectionString: url });
  await c.connect();
  const sentencias: string[] = [];
  const anotado = {
    query: async (text: string, params?: unknown[]) => {
      const r = await c.query(text, params);
      sentencias.push(`${text.replace(/\s+/g, ' ').trim().slice(0, 90)} → ${r.rowCount ?? 0}`);
      return { rows: r.rows as Array<Record<string, unknown>>, rowCount: r.rowCount };
    },
  };
  let codigo = 0;
  try {
    await c.query('BEGIN');
    await c.query(`SET LOCAL lock_timeout = '3s'`);
    await c.query(`SET LOCAL statement_timeout = '30s'`);
    const res = await escribirOrdenEntrada(anotado, { sucursal: p.sucursal, serie: p.serie, folio: p.folio }, recibidos);
    console.log(`RESULTADO: ${JSON.stringify(res)}`);
    if (res.ok && !res.yaExistia) {
      const otra = await escribirOrdenEntrada(anotado, { sucursal: p.sucursal, serie: p.serie, folio: p.folio }, recibidos);
      const bien = otra.ok && otra.yaExistia && otra.folio === res.folio && otra.capturo === 'SUITE';
      console.log(`REPETIR: ${bien ? 'ya existía, la capturó SUITE: no escribió otra' : `⛔ ${JSON.stringify(otra)}`}`);
      if (!bien) codigo = 3;
      const leida = await ordenDelVale(anotado, { sucursal: p.sucursal, serie: p.serie, folio: p.folio });
      console.log(`LEIDA: ${JSON.stringify(leida)}`);
    } else if (!res.ok) {
      codigo = 3;
    }
    for (const [tabla, col] of [['kdik', 'c15'], ['kdil', 'c4']] as const) {
      await c.query('SAVEPOINT neg');
      try {
        await c.query(`UPDATE md.${tabla} SET ${col} = ${col} WHERE false`);
        console.log(`CONTROL NEGATIVO ${tabla}.${col}: ⛔ PASÓ (el permiso SÍ existe)`);
        codigo = 3;
      } catch (e) {
        // Kepler contesta en español («permiso denegado a la tabla kdik»): medido el 2026-12-16 con el vale 0001210.
        const porPermiso = /permission denied|permiso denegado/i.test(String((e as Error).message));
        console.log(`CONTROL NEGATIVO ${tabla}.${col}: ${porPermiso ? 'rebotó por permiso (esperado)' : `⛔ ${(e as Error).message}`}`);
        if (!porPermiso) codigo = 3;
      }
      await c.query('ROLLBACK TO SAVEPOINT neg');
    }
  } catch (e) {
    console.log(`LANZO: ${(e as Error).message}`);
    codigo = 3;
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  console.log(`SENTENCIAS:\n  ${sentencias.join('\n  ')}`);
  const despues = await foto();
  const igual = despues === antes;
  console.log(`CONTROL (otra conexión, después del ROLLBACK): ${igual ? 'igual que antes' : `⛔ CAMBIÓ: ${despues}`}`);
  return igual ? codigo : 2;
}

main().then((c) => process.exit(c), (e) => { console.error(`FALLÓ: ${(e as Error).message}`); process.exit(3); });
