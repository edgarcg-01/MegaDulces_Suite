import { describe, expect, it } from 'vitest';
import type { ReconcileResult, ReconciledLine } from './entradas.service';
import { accionesDeRenglon, candidatosKepler, codigoUnico, payloadLigar } from './ligar-renglon';

/** `[RE.92]` Ligar a mano un renglón de la factura con su producto de Kepler. */
const kep = (linea: string, sku: string | null, nombre: string, cantidad = 1, unidad = 'PZA') =>
  ({ linea, sku, nombre, unidad, cantidad, costo_unitario: 1, importe: cantidad });

const renglon = (o: Partial<ReconciledLine> & { idx: number }): ReconciledLine => ({
  remision: { descripcion: `Producto ${o.idx}`, cantidad: 1, unidad: 'PZ', sku_proveedor: null, codigo_barras: null, precio_unitario: 1, importe: 1 },
  kepler: null, resolved_sku: null, resolved_nombre: null, method: 'sin_match', score: 0, box_factor: null,
  qty_remision_pz: null, qty_kepler: null, qty_match: null, price_match: null, status: 'sin_match', alias_hit: false,
  ...o,
});

// El caso de la imagen 4 de Francisco (2026-12-01): «Revisar» por descripción al 40 %, KG contra PAQ. RFC sintético.
const greenpack = renglon({
  idx: 7, status: 'revisar', method: 'descripcion', score: 0.4, resolved_sku: '17210',
  remision: { descripcion: 'Bolsa Rollo Alta 60X90 C150 PZ Green Pack', cantidad: 875, unidad: 'KG', sku_proveedor: 'GP-6090', codigo_barras: null, precio_unitario: 40, importe: 35000 },
  kepler: kep('12', '17210', 'GREENPACK ROLLO ALTA 60X90 C 150', 1000, 'PAQ'),
});

describe('[RE.92] accionesDeRenglon', () => {
  it('«Revisar» propuesto por el motor: ✓ confirmar o ✗ cambiar', () => {
    expect(accionesDeRenglon(greenpack)).toEqual(['confirmar', 'cambiar']);
  });
  it('«Sin match»: elegir de Kepler (también si un alias apunta a un SKU que la entrada no trae)', () => {
    expect(accionesDeRenglon(renglon({ idx: 1 }))).toEqual(['elegir']);
    expect(accionesDeRenglon(renglon({ idx: 1, status: 'sin_match', alias_hit: true, resolved_sku: 'X1' }))).toEqual(['elegir']);
  });
  it('CONTROL: lo que cuadra o se agrupa no lleva botón (la lección de RE.52)', () => {
    expect(accionesDeRenglon({ ...greenpack, status: 'cuadra' })).toEqual([]);
    expect(accionesDeRenglon({ ...greenpack, status: 'agrupado' })).toEqual([]);
  });
  it('lo ya aprendido no se re-confirma, pero se puede corregir', () => {
    expect(accionesDeRenglon({ ...greenpack, alias_hit: true, method: 'alias' })).toEqual(['cambiar']);
    expect(accionesDeRenglon({ ...greenpack, alias_hit: true, method: 'alias', status: 'difiere_cantidad' })).toEqual(['cambiar']);
  });
  it('«Difiere» con un par del motor no siembra botones', () => {
    expect(accionesDeRenglon({ ...greenpack, status: 'difiere_precio' })).toEqual([]);
  });
});

describe('[RE.92] candidatosKepler', () => {
  const r: Pick<ReconcileResult, 'lines' | 'kepler_orphans'> = {
    lines: [
      greenpack,
      renglon({ idx: 8, status: 'cuadra', kepler: kep('3', '17024', 'ALTOS BAJA CORT 25X35'), remision: { ...greenpack.remision, descripcion: 'Bolsa Plana 25X35' } }),
      // Dos renglones de la factura forman UNA línea de Kepler (`[RE.56]`): se dice con los dos.
      renglon({ idx: 9, status: 'agrupado', kepler: kep('5', '17066', 'ALTOS ROLLO ALTA 25X35'), remision: { ...greenpack.remision, descripcion: 'Rollo 1Kg' } }),
      renglon({ idx: 10, status: 'agrupado', kepler: kep('5', '17066', 'ALTOS ROLLO ALTA 25X35'), remision: { ...greenpack.remision, descripcion: 'Rollo 2Kg' } }),
    ],
    kepler_orphans: [kep('20', '17163', 'GREENPACK NEGRA 80X120'), kep('14', '17116', 'GREENPACK NEGRA 90X120'), kep('30', null, 'SIN SKU')],
  };

  it('primero los libres (ordenados por renglón), sin el que no tiene producto', () => {
    expect(candidatosKepler(r, greenpack).libres.map((c) => c.sku)).toEqual(['17116', '17163']);
  });
  it('después los ya ligados, diciendo con cuál; nunca el renglón propio que se rechazó', () => {
    const { ligados } = candidatosKepler(r, greenpack);
    expect(ligados.map((c) => c.linea)).toEqual(['3', '5']);
    expect(ligados.find((c) => c.linea === '5')?.ligadoA).toBe('Rollo 1Kg · Rollo 2Kg');
    expect(ligados.some((c) => c.linea === '12')).toBe(false);
  });
});

describe('[RE.92] payloadLigar', () => {
  const r = { lines: [greenpack], proveedor_rfc: 'PRB010101AAA' };

  it('✓ manda lo que la API aprende: RFC, descripción, SKU, unidad del proveedor y su código', () => {
    expect(payloadLigar(r, greenpack, { sku: '17210', nombre: 'GREENPACK ROLLO ALTA 60X90 C 150' })).toEqual({
      dto: { proveedor_rfc: 'PRB010101AAA', descripcion: 'Bolsa Rollo Alta 60X90 C150 PZ Green Pack', sku: '17210',
        nombre_interno: 'GREENPACK ROLLO ALTA 60X90 C 150', unidad_proveedor: 'KG', codigo_proveedor: 'GP-6090' },
    });
  });
  it('sin RFC no hay bajo qué guardar: se dice, no se manda', () => {
    const p = payloadLigar({ ...r, proveedor_rfc: null }, greenpack, { sku: '17210', nombre: null });
    expect(p.dto).toBeUndefined();
    expect(p.motivo).toMatch(/RFC/);
  });
  it('sin descripción o sin SKU destino, tampoco', () => {
    expect(payloadLigar(r, { remision: { ...greenpack.remision, descripcion: '  ' } }, { sku: '1', nombre: null }).motivo).toMatch(/descripción/);
    expect(payloadLigar(r, greenpack, { sku: ' ', nombre: null }).motivo).toMatch(/producto/);
  });
  it('codigoUnico: un código repetido en la factura no identifica (guarda de PQ.148)', () => {
    const otro = renglon({ idx: 2, remision: { ...greenpack.remision, sku_proveedor: ' gp-6090 ' } });
    expect(codigoUnico({ lines: [greenpack, otro] }, greenpack)).toBeNull();
    expect(codigoUnico({ lines: [greenpack] }, greenpack)).toBe('GP-6090');
    expect(codigoUnico({ lines: [greenpack] }, { remision: { ...greenpack.remision, sku_proveedor: 'AB' } })).toBeNull();
  });
});
