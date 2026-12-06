import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Env } from '@megadulces/platform-core';

import type { EntregaTicket } from './kepler-ticket-preventa-sink.adapter';
import { KeplerTicketPreventaEnsayo, PEDIDO_PRUEBA_EN_VIVO } from './kepler-ticket-preventa-sink.ensayo';

/**
 * `[MCP.40.2.3]` ENSAYO del ticket de la preventa contra el Kepler REAL: corre `escribir()` completo y en vez de escribir
 * revisa lo armado y hace ROLLBACK (`KeplerTicketPreventaEnsayo`). Nada queda escrito.
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1`, el maestro de `ops/prod/kepler-push-secretos.js` y desde una máquina que
 * `pg_hba.conf` de Kepler acepte (hoy: el servidor `md`). Sin eso se salta: NO MEDIDO, no verde. En CI no hay ERP. En `md`
 * no hay repo: allá se corre el paquete de `ops/prod/ensayo-ticket-preventa/` (mismo escritor, misma revisión).
 *
 *   KEPLER_ENSAYO=1 [KEPLER_ENSAYO_APERTURA=ultima] [KEPLER_ENSAYO_PEDIDO='<json EntregaTicket>'] npx vitest run \
 *     src/lib/presale-control/ticket-kepler/kepler-ticket-preventa-sink.ensayo.spec.ts
 *
 * El pedido por omisión es el de la prueba en vivo del 2026-12-05 (cliente 10449, ruta 1V001, caja 4 de la 01) con una
 * marca que no existe en Kepler.
 */
const DIR = process.env.KEPLER_PUSH_SECRETOS || path.join(os.homedir(), 'kepler-push-secretos');
const MAESTRO = path.join(DIR, 'kepler-push.env');
const ACTIVO = process.env.KEPLER_ENSAYO === '1' && fs.existsSync(MAESTRO);

function envDeEnsayo(): Env {
  const env: Record<string, string | undefined> = {};
  for (const line of fs.readFileSync(MAESTRO, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^#?\s*(KEPLER_PUSH_URL_\d{2})=(\S+)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

describe.skipIf(!ACTIVO)('[MCP.40.2.3] ensayo del ticket de la preventa contra el Kepler real (ROLLBACK)', () => {
  it('arma el ticket, la factura y la póliza sin escribir nada, y la revisión sale limpia', async () => {
    const e: EntregaTicket = process.env.KEPLER_ENSAYO_PEDIDO ? JSON.parse(process.env.KEPLER_ENSAYO_PEDIDO) : PEDIDO_PRUEBA_EN_VIVO;
    const w = new KeplerTicketPreventaEnsayo({ env: envDeEnsayo(), apertura: process.env.KEPLER_ENSAYO_APERTURA === 'ultima' ? 'ultima' : 'abierta-hoy' });
    try {
      const r = await w.escribir(e);
      expect(r.estado).toBe('escrito');
      expect(w.revision?.fallas).toEqual([]);
      if (w.revision?.avisos.length) console.warn(`avisos del ensayo:\n- ${w.revision.avisos.join('\n- ')}`);
    } finally {
      await w.onModuleDestroy();
    }
  }, 60_000);
});
