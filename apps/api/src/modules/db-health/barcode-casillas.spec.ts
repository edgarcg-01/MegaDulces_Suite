/**
 * `[GP.4.1]` Las casillas de código de `kdii` que leen el cálculo del catálogo (`barcode-compute.js`) y su sensor
 * (`ARBITRO_CODIGOS_SQL`) son las mismas que lee el verificador (`KDII_CASILLAS_POR_PRESENTACION`, ERP_KEPLER §3.y.4).
 * Hasta el 2026-12-14 los dos primeros se quedaron sin `c102` (base) ni `c96` (unidad dos): un producto con su código
 * sólo en esas casillas no aparecía en `catalog.product_barcodes`.
 */
import { describe, expect, it } from 'vitest';
import { KDII_CASILLAS_POR_PRESENTACION } from '@megadulces/platform-core';
import { ARBITRO_CODIGOS_SQL } from './db-health-arbitro-catalogo';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const bc = require('../../../../../services/feeds-ingest/barcode-compute.js');

/** Un cliente falso que devuelve una sola fila de kdii ya con los alias del SELECT. */
function clienteCon(fila: Record<string, unknown>) {
  return { query: async () => ({ rows: [fila] }) };
}

const BASE = {
  sku: '06001', base_u: 'PZA', u2_u: 'PAQ', u3_u: 'CJA', u2_factor: 6, u3_factor: 144,
  base_bc1: '06001', base_bc2: 'CB1206001', base_bc3: null,
  u2_bc1: null, u2_bc2: 'CB2206001', u2_bc3: null, u3_bc1: 'C06001',
};

describe('[GP.4.1] casillas de código del catálogo', () => {
  it('el SELECT del cálculo lee cada casilla de base y dos que lee el verificador', () => {
    const sql: string = bc.kdiiBarcodeSql('kepler_ods', false);
    for (const c of [...KDII_CASILLAS_POR_PRESENTACION.base, ...KDII_CASILLAS_POR_PRESENTACION.dos, ...KDII_CASILLAS_POR_PRESENTACION.tres]) {
      expect(sql, c).toMatch(new RegExp(`btrim\\(${c}::text\\)`));
    }
  });

  it('el sensor del árbitro lee las mismas casillas', () => {
    for (const c of [...KDII_CASILLAS_POR_PRESENTACION.base, ...KDII_CASILLAS_POR_PRESENTACION.dos, ...KDII_CASILLAS_POR_PRESENTACION.tres]) {
      expect(ARBITRO_CODIGOS_SQL, c).toMatch(new RegExp(`\\(k\\.${c},`));
    }
  });

  it('un código sólo en c102 sale como código de la unidad base', async () => {
    const r = await bc.computeBarcodes(clienteCon({ ...BASE, base_bc3: '7501055377213' }), { schema: 'kepler_ods' });
    expect(r).toEqual([expect.objectContaining({ barcode: '7501055377213', unit: 'PZA', factor: 1, source: 'kepler_base' })]);
  });

  it('un código sólo en c96 sale como código de la unidad dos, con su factor', async () => {
    const r = await bc.computeBarcodes(clienteCon({ ...BASE, u2_bc3: '7502271917412' }), { schema: 'kepler_ods' });
    expect(r).toEqual([expect.objectContaining({ barcode: '7502271917412', unit: 'PAQ', factor: 6, source: 'kepler_u2' })]);
  });

  it('los rellenos CB… y el «C+clave» de la caja no son códigos', async () => {
    const r = await bc.computeBarcodes(clienteCon({ ...BASE, base_bc3: 'CB1306001', u2_bc3: 'CB2306001' }), { schema: 'kepler_ods' });
    expect(r).toEqual([]);
  });
});
