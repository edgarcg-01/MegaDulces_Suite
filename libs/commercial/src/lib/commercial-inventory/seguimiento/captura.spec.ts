/**
 * `[ICR.SEG.13]` La captura del seguimiento con varias unidades. Los valores esperados salen de la ficha del producto
 * de la foto de Edgar (2026-12-18): CHOC OSCURO PREMIUM /16 LA ROSA, pieza 1, paquete de 16, caja de 320. A mano:
 * 1 caja + 2 paquetes = 320 + 32 = 352 piezas.
 */
import { capturaEnBase, leerCaptura, leerOtrasUbicaciones, MAXIMO_DE_PARTES, MAXIMO_DE_UBICACIONES, type UnidadDeLaFicha } from './captura';

const FICHA: UnidadDeLaFicha[] = [
  { unit: 'PZA', factor: 1, native: true },
  { unit: 'PAQ', factor: 16, native: false },
  { unit: 'CJA', factor: 320, native: false },
];

const partesDe = (dto: Parameters<typeof leerCaptura>[0]) => {
  const r = leerCaptura(dto);
  if ('error' in r) throw new Error(r.error);
  return r.partes;
};

describe('[ICR.SEG.13] leerCaptura: la forma de lo que manda el teléfono', () => {
  it('una sola unidad, como antes: la unidad en mayúsculas y, sin ella, la base', () => {
    expect(partesDe({ quantity: 7, unit: 'cja' })).toEqual([{ unidad: 'CJA', cantidad: 7 }]);
    expect(partesDe({ quantity: 0 })).toEqual([{ unidad: null, cantidad: 0 }]);
  });

  it('varias unidades', () => {
    expect(partesDe({ parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'paq', quantity: 2 }] })).toEqual([
      { unidad: 'CJA', cantidad: 1 },
      { unidad: 'PAQ', cantidad: 2 },
    ]);
  });

  it('⛔ lo que no se entiende se rechaza, no se adivina', () => {
    expect(leerCaptura({})).toEqual({ error: 'quantity: un número de 0 en adelante' });
    expect(leerCaptura({ quantity: -1 })).toHaveProperty('error');
    expect(leerCaptura({ quantity: '' })).toHaveProperty('error');
    expect(leerCaptura({ parts: [] })).toHaveProperty('error');
    expect(leerCaptura({ parts: 'CJA' })).toHaveProperty('error');
    expect(leerCaptura({ parts: [{ unit: 'CJA', quantity: 0 }] })).toEqual({ error: 'parts: cada parte lleva una cantidad mayor que cero' });
    expect(leerCaptura({ parts: [{ unit: '', quantity: 1 }] })).toEqual({ error: 'parts: cada parte lleva su unidad' });
    expect(leerCaptura({ parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'cja', quantity: 2 }] })).toEqual({ error: 'parts: la unidad CJA viene dos veces' });
    const demasiadas = Array.from({ length: MAXIMO_DE_PARTES + 1 }, (_, i) => ({ unit: `U${i}`, quantity: 1 }));
    expect(leerCaptura({ parts: demasiadas })).toHaveProperty('error');
  });
});

describe('[ICR.SEG.13] capturaEnBase: la suma con el factor de la ficha', () => {
  it('⭐ 1 caja + 2 paquetes = 352 piezas, guardada en piezas y con lo tecleado para la nota', () => {
    expect(capturaEnBase([{ unidad: 'CJA', cantidad: 1 }, { unidad: 'PAQ', cantidad: 2 }], 'PZA', FICHA)).toEqual({
      cantidad: 352,
      unidad: 'PZA',
      factor: 1,
      fuente: 'erp_resuelto',
      tecleado: '1 CJA + 2 PAQ',
    });
  });

  it('una sola unidad conserva su unidad y su factor (lo que Prevención ya lee)', () => {
    expect(capturaEnBase([{ unidad: 'CJA', cantidad: 2 }], 'PZA', FICHA)).toEqual({ cantidad: 640, unidad: 'CJA', factor: 320, fuente: 'erp_resuelto', tecleado: '2 CJA' });
    expect(capturaEnBase([{ unidad: null, cantidad: 0 }], 'PZA', FICHA)).toEqual({ cantidad: 0, unidad: 'PZA', factor: 1, fuente: 'nativa', tecleado: '0 PZA' });
  });

  it('el kilo admite decimales: 2 bultos de 25 + 3.5 kg = 53.5 kg', () => {
    const kilos: UnidadDeLaFicha[] = [{ unit: 'KG', factor: 1, native: true }, { unit: 'BTO', factor: 25 }];
    expect(capturaEnBase([{ unidad: 'BTO', cantidad: 2 }, { unidad: 'KG', cantidad: 3.5 }], 'KG', kilos)).toMatchObject({ cantidad: 53.5, unidad: 'KG', factor: 1 });
  });

  it('⛔ una unidad que la ficha no tiene no se convierte: se dice en cuáles sí', () => {
    expect(capturaEnBase([{ unidad: 'CJA', cantidad: 1 }, { unidad: 'BOLSA', cantidad: 2 }], 'PZA', FICHA)).toEqual({
      sinEquivalencia: 'No sé cuántas PZA trae una BOLSA: cuenta en PZA o PAQ o CJA.',
    });
  });
});

describe('[ICR.SEG.31] leerOtrasUbicaciones: las otras ubicaciones del mismo producto', () => {
  it('sin nada, ninguna (el teléfono de antes no la manda)', () => {
    expect(leerOtrasUbicaciones(undefined)).toEqual({ lugares: [] });
    expect(leerOtrasUbicaciones(null)).toEqual({ lugares: [] });
    expect(leerOtrasUbicaciones([])).toEqual({ lugares: [] });
  });

  it('cada una con su código y lo que hay ahí, en una o varias unidades', () => {
    expect(leerOtrasUbicaciones([{ bin_code: ' BF031 ', quantity: 40, unit: 'pza' }, { bin_code: 'TA050', parts: [{ unit: 'CJA', quantity: 1 }, { unit: 'PAQ', quantity: 2 }] }])).toEqual({
      lugares: [
        { codigo: 'BF031', partes: [{ unidad: 'PZA', cantidad: 40 }] },
        { codigo: 'TA050', partes: [{ unidad: 'CJA', cantidad: 1 }, { unidad: 'PAQ', cantidad: 2 }] },
      ],
    });
  });

  it('⛔ sin código, en cero, sin cantidad, de más o que no es lista: se rechaza y dice cuál', () => {
    const error = (x: unknown) => (leerOtrasUbicaciones(x) as { error?: string }).error ?? 'LA ACEPTÓ';
    expect(error([{ quantity: 3 }])).toMatch(/código/);
    expect(error([null])).toMatch(/código/);
    expect(error([{ bin_code: 'BF031', quantity: 0 }])).toMatch(/BF031.*mayor que cero/);
    expect(error([{ bin_code: 'BF031' }])).toMatch(/BF031/);
    expect(error({ bin_code: 'BF031', quantity: 1 })).toMatch(/lista/);
    expect(error(Array.from({ length: MAXIMO_DE_UBICACIONES + 1 }, (_x, i) => ({ bin_code: `B${i}`, quantity: 1 })))).toMatch(/a lo más/);
  });
});
