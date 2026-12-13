/* eslint-disable no-console */
/**
 * `[PQ.189]` **Ensayo del descuento de un embarque `U-D-41` contra el Kepler vivo del ORIGEN, desde `md`, con ROLLBACK.**
 *
 * Corre las piezas REALES —no una copia de su SQL—, en una sola transacción: `leerFoto` (el pendiente vivo, DT13),
 * `aplicarDescuento` contra esa foto (bloquea el embarque, comprueba que siga abierto y que vaya al destino, y escribe
 * cada `c24` y el estado con sus guardas) y **`aplicarDescuento` OTRA VEZ con la misma foto**, que tiene que contestar
 * «ya aplicado» sin un solo UPDATE: repetir no descuenta dos veces. Después, `ROLLBACK`. Así se prueban el permiso, los
 * tipos de las columnas, la llave, los `rowCount` y la repetición sin escribir nada. Mismo empaquetado que
 * `ops/prod/ensayo-autorizacion-kepler`.
 *
 * Entrada por stdin, una línea cada una (la conexión nunca va en la línea de comandos):
 *   1. la URL de `kepler_push` del servidor ORIGEN
 *   2. JSON: { origen, serie, folio, destino, recibidos }
 *      `recibidos`: [{ renglon, recibidoBase }] (unidad base), o "todo" = todo lo pendiente de cada renglón.
 */
import * as readline from 'node:readline';

import { aplicarDescuento, leerFoto, LLAVE_EMBARQUE_SQL, type RecibidoDelRenglon } from '../../../libs/commercial/src/lib/commercial-receiving/kepler-descuento-embarque';

interface Entrada { origen: string; serie: number; folio: string; destino: string; recibidos: RecibidoDelRenglon[] | 'todo' }

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin });
  const lineas: string[] = [];
  for await (const l of rl) lineas.push(l);
  const [url, json] = lineas;
  if (!url || !json) throw new Error('Faltan las dos líneas de entrada (URL y JSON)');
  const p = JSON.parse(json) as Entrada;
  const llave = [p.origen, p.serie, p.folio];

  const { Client } = await import('pg');
  const leer = async () => {
    const k = new Client({ connectionString: url });
    await k.connect();
    const h = (await k.query(`SELECT btrim(c43) AS c43, c42::text AS c42, btrim(c10) AS c10 FROM md.kdm1 WHERE ${LLAVE_EMBARQUE_SQL}`, llave)).rows[0] ?? null;
    const r = (await k.query(`SELECT c7::int AS renglon, c24::text AS pendiente FROM md.kdm2 WHERE ${LLAVE_EMBARQUE_SQL} ORDER BY c7`, llave)).rows;
    const permisos = (await k.query(`SELECT has_column_privilege('md.kdm2', 'c24', 'UPDATE') AS c24,
        has_column_privilege('md.kdm1', 'c42', 'UPDATE') AS c42, has_column_privilege('md.kdm1', 'c43', 'UPDATE') AS c43,
        has_table_privilege('md.pv_suc_ip', 'SELECT') AS pv_suc_ip`)).rows[0];
    await k.end();
    return { encabezado: h, renglones: r, permisos };
  };

  const antes = await leer();
  console.log(`ANTES: ${JSON.stringify(antes)}`);
  const recibidos = p.recibidos === 'todo'
    ? antes.renglones.filter((x) => Number(x.pendiente) > 0).map((x) => ({ renglon: Number(x.renglon), recibidoBase: String(x.pendiente) }))
    : p.recibidos;

  const c = new Client({ connectionString: url });
  await c.connect();
  const sentencias: string[] = [];
  const anotado = {
    query: async (text: string, params?: unknown[]) => {
      const r = await c.query(text, params);
      sentencias.push(`${text.replace(/\s+/g, ' ').trim().slice(0, 100)} → ${r.rowCount ?? 0}`);
      return { rows: r.rows as Array<Record<string, unknown>>, rowCount: r.rowCount };
    },
  };
  const embarque = { origen: p.origen, serie: p.serie, folio: p.folio };
  const updates = () => sentencias.filter((x) => /UPDATE md\./.test(x)).length;
  let foto: unknown;
  let resultado: unknown;
  let repetir: unknown;
  let repetirBien: boolean | null = null;
  await c.query('BEGIN');
  try {
    const f = await leerFoto(anotado, { embarque, destino: p.destino, recibidos });
    foto = f;
    if (f.ok) {
      const r = await aplicarDescuento(anotado, { embarque, destino: p.destino, recibidos: f.valor });
      resultado = r;
      if (r.ok && !r.valor.yaAplicado) {
        // La misma foto otra vez, como si el COMMIT hubiera salido y la respuesta no: ni un UPDATE más.
        const antesDeRepetir = updates();
        const otra = await aplicarDescuento(anotado, { embarque, destino: p.destino, recibidos: f.valor });
        repetir = otra;
        repetirBien = otra.ok && otra.valor.yaAplicado && updates() === antesDeRepetir;
      }
    }
  } catch (e) {
    resultado = { lanzo: (e as Error).message };
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }
  console.log(JSON.stringify({ recibidos, foto, resultado, repetir, deshecho: true, sentencias }, null, 1));
  if (repetirBien !== null) console.log(`REPETIR: ${repetirBien ? 'ya aplicado, 0 UPDATE (no descuenta dos veces)' : '⛔ VOLVIÓ A ESCRIBIR o no lo reconoció'}`);

  // El control, con su propia conexión: después del ROLLBACK el embarque está IGUAL que antes.
  const despues = await leer();
  const igual = JSON.stringify(antes.encabezado) === JSON.stringify(despues.encabezado)
    && JSON.stringify(antes.renglones) === JSON.stringify(despues.renglones);
  console.log(`CONTROL: embarque antes = después · ${igual ? 'IGUAL (no se escribió nada)' : '⛔ CAMBIÓ'}`);
  if (!igual) process.exit(2);
  if (repetirBien === false) process.exit(3);
}

main().catch((err) => { console.error(`ERROR: ${(err as Error).message}`); process.exit(1); });
