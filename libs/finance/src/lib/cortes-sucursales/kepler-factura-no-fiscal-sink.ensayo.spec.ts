import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { PoolClient } from 'pg';
import type { Env } from '@megadulces/platform-core';

import { KeplerFacturaNoFiscalSinkAdapter, type EscrituraFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.adapter';
import { revisarEscrituraFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.revision';

/**
 * `[CSU.39]` ENSAYO contra el Kepler REAL: corre `convertir()` completo —el ticket bloqueado y leído de Kepler, las
 * facturas vivas que lo apunten, el catálogo, el cliente, el costo, el folio del contador, el plan, el clon y la póliza en
 * tablas temporales— y en vez de escribir revisa lo armado y hace ROLLBACK. Nada queda escrito. Como el ensayo del pago.
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1`, el maestro de `ops/prod/kepler-push-secretos.js` y desde una máquina que
 * `pg_hba.conf` de Kepler acepte (hoy: el servidor `md`). Sin eso se salta: NO MEDIDO, no verde. En CI no hay ERP.
 * El ticket se elige con `KEPLER_ENSAYO_TICKET` (`03|1|0020447`: un convertible de CSU.35).
 *
 *   KEPLER_ENSAYO=1 KEPLER_ENSAYO_TICKET='03|1|0020447' npx vitest run --config vitest.config.ts \
 *     src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.ensayo.spec.ts
 *
 * La parte que este ensayo NO ejerce (los INSERT/UPDATE sobre `md`) la ejerció el ensayo local contra una base real con
 * los tipos del ODS (`database/scripts/csu39-ensayo-local.js`, igual a la `UD1201-0000437` de Kepler), y la ejerce el
 * canario (CSU.40).
 */
const DIR = process.env.KEPLER_PUSH_SECRETOS || path.join(os.homedir(), 'kepler-push-secretos');
const MAESTRO = path.join(DIR, 'kepler-push.env');
const ACTIVO = process.env.KEPLER_ENSAYO === '1' && fs.existsSync(MAESTRO);
const [SUC, CAJA, FOLIO] = (process.env.KEPLER_ENSAYO_TICKET || '03|1|0020447').split('|');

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
  public revisado = false;
  protected override get env(): Env { return envDeEnsayo(); }
  protected override async confirmar(c: PoolClient, w: EscrituraFacturaNoFiscal): Promise<void> {
    this.fallas = await revisarEscrituraFacturaNoFiscal(c, w);
    this.revisado = true;
    await c.query('ROLLBACK');
  }
}

describe.skipIf(!ACTIVO)('[CSU.39] ensayo de la factura no fiscal contra el Kepler real (ROLLBACK)', () => {
  it(`arma la UD1201 del ticket ${CAJA}-${FOLIO} de ${SUC} sin escribir nada`, async () => {
    const w = new EscritorEnsayo();
    try {
      const r = await w.convertir({ sucursal: SUC, caja: Number(CAJA), folio: FOLIO });
      expect(w.revisado).toBe(true);
      expect(w.fallas).toEqual([]);
      expect(r.estado).toBe('escrito');
    } finally {
      await w.onModuleDestroy();
    }
  }, 60_000);
});
