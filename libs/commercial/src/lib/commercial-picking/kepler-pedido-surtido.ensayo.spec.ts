import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client, type PoolClient } from 'pg';

import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';
import { num, permisosSurtido, sentenciasSurtido, type ClaveSurtida, type ModoSurtido, type PlanSurtido } from './kepler-pedido-surtido';
import type { Tablas } from './kepler-pedido-checado';

/**
 * `[GP.12.1]` ENSAYO de R1 contra un Kepler de PRUEBAS (D-K2): lee un pedido AUTORIZADO abierto, decide con la regla y
 * corre las MISMAS sentencias sobre copias temporales de su cabecera y sus renglones (`_h`/`_l`), con los permisos de
 * `kepler_push` preguntados a las tablas reales. No escribe nada en `md.*`. Mismo esqueleto que
 * `kepler-pedido-checado.ensayo.spec.ts`.
 *
 * Lo que prueba que ningún doble ve: los tipos reales de `c11`, `c69`, `c52`/`c56`, que la llave encuentra el pedido y
 * que los GRANT de GP.12.0e están (o no) aplicados. R2 (borrar y renumerar) NO se ensaya aquí: sin la foto antes/después
 * de un SURTIDO con faltante no hay contra qué comparar (NO MEDIDO).
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1` y el maestro de `ops/prod/kepler-push-secretos.js`. Sin eso se salta: NO MEDIDO,
 * no verde. En CI no hay ERP.
 *
 *   KEPLER_ENSAYO=1 npx vitest run --config vitest.config.ts src/lib/commercial-picking/kepler-pedido-surtido.ensayo.spec.ts
 */
const DIR = process.env.KEPLER_PUSH_SECRETOS || path.join(os.homedir(), 'kepler-push-secretos');
const MAESTRO = path.join(DIR, 'kepler-push.env');
const ACTIVO = process.env.KEPLER_ENSAYO === '1' && fs.existsSync(MAESTRO);

function cargarMaestro(): string[] {
  const servidores: string[] = [];
  for (const line of fs.readFileSync(MAESTRO, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^#?\s*(KEPLER_[A-Z_]+_(\d{2}))=(\S+)\s*$/);
    if (!m) continue;
    process.env[m[1]] = m[3];
    if (m[1].startsWith('KEPLER_PUSH_URL_')) servidores.push(m[2]);
  }
  return servidores;
}

/** El adaptador real con el paso que escribe apuntado a las copias temporales. */
class AdaptadorEnsayo extends KeplerPedidoSurtidoAdapter {
  public tras: { c11: string; c69: string; iguales: number; renglones: number } | null = null;
  protected override async confirmar(c: PoolClient, plan: PlanSurtido, modo: ModoSurtido): Promise<string | null> {
    const llave = [plan.sucursal, String(plan.serie), plan.folio];
    const donde = `btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $2 AND btrim(c6) = $3`;
    await c.query(`CREATE TEMP TABLE _h ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE ${donde}`, llave);
    await c.query(`CREATE TEMP TABLE _l ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE ${donde}`, llave);
    const tablas: Tablas = { kdm1: '_h', kdm2: '_l' };
    const faltan: string[] = [];
    for (const expr of permisosSurtido(modo)) if ((await c.query(`SELECT (${expr}) ok`)).rows[0]?.ok !== true) faltan.push(expr);
    for (const s of sentenciasSurtido(plan, tablas)) {
      const r = await c.query(s.sql, s.params);
      if (r.rowCount !== s.esperadas) { await c.query('ROLLBACK'); return `${s.que}: ${r.rowCount} ≠ ${s.esperadas}`; }
    }
    const h = (await c.query(`SELECT upper(btrim(c11::text)) c11, btrim(c69::text) c69 FROM _h`)).rows[0];
    const l = (await c.query(`SELECT count(*)::int n, count(*) FILTER (WHERE c52::text = c56::text)::int iguales FROM _l`)).rows[0];
    this.tras = { c11: h.c11, c69: h.c69, iguales: l.iguales, renglones: l.n };
    await c.query('ROLLBACK');
    return faltan.length ? `faltan permisos: ${faltan.join('; ')}` : null;
  }
}

describe.skipIf(!ACTIVO)('[GP.12.1] ENSAYO: SURTIDO completo sobre copias de un pedido real', () => {
  const servidores = ACTIVO ? cargarMaestro() : [];
  it.each(servidores)('sucursal %s', async (suc) => {
    const c = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${suc}`]!, statement_timeout: 30000 });
    await c.connect();
    let pedido: { serie: string; folio: string } | undefined;
    let esperado: ClaveSurtida[] = [];
    try {
      pedido = (await c.query(
        `SELECT btrim(h.c5::text) serie, btrim(h.c6) folio FROM md.kdm1 h
          WHERE btrim(h.c1) = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.c4::text) = '40'
            AND upper(btrim(h.c11::text)) = 'AUTORIZADO' AND btrim(h.c43) = 'N'
          ORDER BY h.c9 DESC LIMIT 1`, [suc])).rows[0];
      if (pedido) {
        const r = await c.query(
          `SELECT btrim(c8::text) sku, btrim(c9::text) c9 FROM md.kdm2
            WHERE btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $2 AND btrim(c6) = $3`,
          [suc, pedido.serie, pedido.folio]);
        const por = new Map<string, number>();
        for (const x of r.rows as Array<{ sku: string; c9: string }>) por.set(x.sku, (por.get(x.sku) ?? 0) + (num(x.c9) ?? 0));
        esperado = [...por].map(([sku, n]) => ({ sku, pedido: n, surtido: n }));
      }
    } finally { await c.end(); }
    if (!pedido) { console.log(`  ${suc}: sin pedidos AUTORIZADO abiertos — NO MEDIDO`); return; }

    const a = new AdaptadorEnsayo();
    const r = await a.escribir({ sucursal: suc, serie: Number(pedido.serie), folio: pedido.folio, modo: 'completo', esperado, hora: '00:00' });
    console.log(`  ${suc} UD40${pedido.serie}-${pedido.folio}: ${JSON.stringify(r)} · tras: ${JSON.stringify(a.tras)}`);
    expect(a.tras).toMatchObject({ c11: 'SURTIDO', c69: '00:00' });
    expect(a.tras!.iguales).toBe(a.tras!.renglones);
    await a.onModuleDestroy();
  }, 60000);
});

describe.skipIf(ACTIVO)('[GP.12.1] ENSAYO', () => {
  it.skip('NO MEDIDO: falta KEPLER_ENSAYO=1 y el maestro de secretos (en CI no hay ERP)', () => undefined);
});
