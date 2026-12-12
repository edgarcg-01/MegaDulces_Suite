import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { PoolClient } from 'pg';
import type { Env } from '@megadulces/platform-core';

import { KeplerFacturaNoFiscalSinkAdapter, type EscrituraFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.adapter';
import { revisarEscrituraFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.revision';

/**
 * `[CSU.46]` C2 — ENSAYO contra el Kepler REAL de la factura no fiscal de un ticket de un CLIENTE CON NOMBRE (anexo TF
 * §8f). Es el ensayo de CSU.39 (`kepler-factura-no-fiscal-sink.ensayo.spec.ts`) con el cliente que la cola le manda al
 * escritor: corre `convertir()` completo —el ticket bloqueado, las facturas vivas, el catálogo, la ficha del cliente y la
 * cuenta de su grupo (`kdud`, `kduj`), el costo, el folio, el plan, el clon y la póliza en tablas temporales— y en vez de
 * escribir revisa lo armado y hace ROLLBACK. Nada queda escrito.
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1`, el maestro de `ops/prod/kepler-push-secretos.js`, desde una máquina que `pg_hba.conf`
 * de Kepler acepte (hoy: el servidor `md`) y con el ticket y su cliente. Sin eso se salta: NO MEDIDO, no verde. En CI no
 * hay ERP. Sin el GRANT de `ops/prod/kepler-grants/csu46_tickets_con_nombre.sql`, falla al leer `kduj`.
 *
 *   KEPLER_ENSAYO=1 KEPLER_ENSAYO_TICKET='08|<caja>|<folio>' KEPLER_ENSAYO_CLIENTE='<clave del ticket>' \
 *     npx vitest run --config vitest.config.ts src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.con-nombre.ensayo.spec.ts
 *
 * El ticket: uno convertible de la pestaña con nombre (`csu46-tickets-con-nombre-prod.js`), de la 08 (el canario, D3).
 */
const DIR = process.env.KEPLER_PUSH_SECRETOS || path.join(os.homedir(), 'kepler-push-secretos');
const MAESTRO = path.join(DIR, 'kepler-push.env');
const [SUC, CAJA, FOLIO] = (process.env.KEPLER_ENSAYO_TICKET || '').split('|');
const CLIENTE = (process.env.KEPLER_ENSAYO_CLIENTE ?? '').trim();
const ACTIVO = process.env.KEPLER_ENSAYO === '1' && fs.existsSync(MAESTRO) && !!FOLIO && !!CLIENTE;

function envDeEnsayo(): Env {
  const env: Record<string, string | undefined> = { ...process.env, KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida' };
  for (const line of fs.readFileSync(MAESTRO, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^#?\s*(KEPLER_PUSH_URL_\d{2})=(\S+)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

/** El escritor real con el único paso que escribe cambiado por revisar las temporales y ROLLBACK. */
class EscritorEnsayo extends KeplerFacturaNoFiscalSinkAdapter {
  public fallas: string[] = [];
  public armado: EscrituraFacturaNoFiscal | null = null;
  protected override get env(): Env { return envDeEnsayo(); }
  protected override async confirmar(c: PoolClient, w: EscrituraFacturaNoFiscal): Promise<void> {
    this.fallas = await revisarEscrituraFacturaNoFiscal(c, w);
    this.armado = w;
    await c.query('ROLLBACK');
  }
}

describe.skipIf(!ACTIVO)('[CSU.46] ensayo de la factura no fiscal de un ticket con nombre contra el Kepler real (ROLLBACK)', () => {
  it(`arma la UD1201 del ticket ${CAJA}-${FOLIO} de ${SUC}, cliente ${CLIENTE}, sin escribir nada`, async () => {
    const w = new EscritorEnsayo();
    try {
      const r = await w.convertir({ sucursal: SUC, caja: Number(CAJA), folio: FOLIO, cliente: CLIENTE });
      expect(r).toMatchObject({ estado: 'escrito' });
      expect(w.fallas).toEqual([]);
      // Lo que C2 agrega, a la vista de quien ensaya: el nombre, la dirección y la cuenta de ventas que se escribirían.
      const cab = w.armado?.plan.cabecera ?? {};
      const ventas = w.armado?.plan.poliza.renglones.find((x) => String(x['c3']).startsWith('401'))?.['c3'];
      console.log(`ensayo CSU.46: c32=${String(cab['c32'] ?? '(el del ticket)')} · c33=${String(cab['c33'])} · ventas=${String(ventas)}`);
    } finally {
      await w.onModuleDestroy();
    }
  }, 60_000);
});
