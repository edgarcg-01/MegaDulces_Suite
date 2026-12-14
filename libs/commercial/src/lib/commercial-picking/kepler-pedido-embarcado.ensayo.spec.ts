import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client, type PoolClient } from 'pg';

import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import type { Tablas } from './kepler-pedido-checado';
import { decidirEmbarcado, type PlanEmbarcado } from './kepler-pedido-embarcado';

/**
 * `[GP.12.5]` ENSAYO contra un Kepler de PRUEBAS (o el real, en sólo lectura efectiva): lee un pedido CHECADO abierto,
 * decide con la regla y corre las MISMAS sentencias sobre copias temporales de su cabecera y sus renglones (`_h`/`_l`),
 * con los permisos de `kepler_push` preguntados a las tablas reales. No escribe nada en `md.*`.
 *
 * Lo que prueba que ningún doble ve: los tipos reales de `c11`, `c69` (varchar(5)), `c43`, `c53`/`c54`, que la llave encuentra
 * el pedido y que los GRANT de GP.12.0e están (o no) aplicados.
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1` y el maestro de `ops/prod/kepler-push-secretos.js`. Sin eso se salta: NO MEDIDO,
 * no verde. En CI no hay ERP. Plan §5: «prueba contra un Kepler de pruebas, nunca contra el vivo desde la laptop».
 *
 *   KEPLER_ENSAYO=1 npx vitest run --config vitest.config.ts src/lib/commercial-picking/kepler-pedido-embarcado.ensayo.spec.ts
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
class AdaptadorEnsayo extends KeplerPedidoEmbarcadoAdapter {
  public plan: PlanEmbarcado | null = null;
  public tras: { c11: string; c69: string; c43: string; iguales: number; renglones: number } | null = null;
  protected override async confirmar(c: PoolClient, plan: PlanEmbarcado): Promise<string | null> {
    this.plan = plan;
    const llave = [plan.sucursal, String(plan.serie), plan.folio];
    await c.query(`CREATE TEMP TABLE _h ON COMMIT DROP AS SELECT * FROM md.kdm1 WHERE btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $2 AND btrim(c6) = $3`, llave);
    await c.query(`CREATE TEMP TABLE _l ON COMMIT DROP AS SELECT * FROM md.kdm2 WHERE btrim(c1) = $1 AND c2 = 'U' AND c3 = 'D' AND btrim(c4::text) = '40' AND btrim(c5::text) = $2 AND btrim(c6) = $3`, llave);
    const tablas: Tablas = { kdm1: '_h', kdm2: '_l' };
    // Las sentencias reales sobre las copias; `ejecutar` haría COMMIT: aquí se corren a mano y se deshace todo.
    const { sentenciasEmbarcado, permisosEmbarcado } = await import('./kepler-pedido-embarcado');
    const faltan: string[] = [];
    for (const expr of permisosEmbarcado()) if ((await c.query(`SELECT (${expr}) ok`)).rows[0]?.ok !== true) faltan.push(expr);
    for (const s of sentenciasEmbarcado(plan, tablas)) {
      const r = await c.query(s.sql, s.params);
      if (r.rowCount !== s.esperadas) { await c.query('ROLLBACK'); return `${s.que}: ${r.rowCount} ≠ ${s.esperadas}`; }
    }
    const h = (await c.query(`SELECT upper(btrim(c11::text)) c11, btrim(c69::text) c69, btrim(c43) c43 FROM _h`)).rows[0];
    const l = (await c.query(`SELECT count(*)::int n, count(*) FILTER (WHERE c54::text = c53::text)::int iguales FROM _l`)).rows[0];
    this.tras = { c11: h.c11, c69: h.c69, c43: h.c43, iguales: l.iguales, renglones: l.n };
    await c.query('ROLLBACK');
    return faltan.length ? `faltan permisos: ${faltan.join('; ')}` : null;
  }
}

describe.skipIf(!ACTIVO)('[GP.12.5] ENSAYO: EMBARCADO sobre copias de un pedido real', () => {
  const servidores = ACTIVO ? cargarMaestro() : [];
  it.each(servidores)('sucursal %s', async (suc) => {
    const url = process.env[`KEPLER_PUSH_URL_${suc}`]!;
    const c = new Client({ connectionString: url, statement_timeout: 30000 });
    await c.connect();
    let pedido: { serie: string; folio: string; n: number } | undefined;
    try {
      pedido = (await c.query(
        `SELECT btrim(h.c5::text) serie, btrim(h.c6) folio, (SELECT count(*)::int FROM md.kdm2 l
            WHERE btrim(l.c1) = btrim(h.c1) AND l.c2 = 'U' AND l.c3 = 'D' AND btrim(l.c4::text) = '40'
              AND btrim(l.c5::text) = btrim(h.c5::text) AND btrim(l.c6) = btrim(h.c6)) n
           FROM md.kdm1 h
          WHERE btrim(h.c1) = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.c4::text) = '40'
            AND upper(btrim(h.c11::text)) = 'CHECADO' AND btrim(h.c43) = 'N'
          ORDER BY h.c9 DESC LIMIT 1`, [suc])).rows[0];
    } finally { await c.end(); }
    if (!pedido) { console.log(`  ${suc}: sin pedidos CHECADO abiertos — NO MEDIDO`); return; }

    const a = new AdaptadorEnsayo();
    const r = await a.escribir({ sucursal: suc, serie: Number(pedido.serie), folio: pedido.folio, renglones: pedido.n, hora: '00:00' });
    console.log(`  ${suc} UD40${pedido.serie}-${pedido.folio}: ${JSON.stringify(r)} · tras: ${JSON.stringify(a.tras)}`);
    expect(decidirEmbarcado({ pedido: { estatus: 'CHECADO', estado: 'N', renglones: pedido.n, sin_checada: 0 }, coincidencias: 1, renglones_suite: pedido.n }).ok).toBe(true);
    expect(a.tras).toMatchObject({ c11: 'EMBARCADO', c69: '00:00', c43: 'A' });
    expect(a.tras!.iguales).toBe(a.tras!.renglones);
  }, 60000);
});

describe.skipIf(ACTIVO)('[GP.12.5] ENSAYO', () => {
  it.skip('NO MEDIDO: falta KEPLER_ENSAYO=1 y el maestro de secretos (en CI no hay ERP)', () => undefined);
});
