/**
 * `[ICR.SEG.13]` La captura del seguimiento con varias unidades. Los valores esperados salen de la ficha del producto
 * de la foto de Edgar (2026-12-18): CHOC OSCURO PREMIUM /16 LA ROSA, pieza 1, paquete de 16, caja de 320. A mano:
 * 1 caja + 2 paquetes = 320 + 32 = 352 piezas.
 */
import {
  capturaEnBase, conLaEquivalencia, leerCaptura, leerOtrasUbicaciones, MAXIMO_DE_PARTES, MAXIMO_DE_UBICACIONES, mismaCaptura, sumaDeLasPartes, type CapturaEnBase, type UnidadDeLaFicha,
} from './captura';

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

describe('[ICR.SEG.32] una unidad que se ofrece y la ficha no tiene se guarda como se encontró', () => {
  const POR_PAQUETE: UnidadDeLaFicha[] = [{ unit: 'PAQ', factor: 1, native: true }];
  const captura = (...a: Parameters<typeof capturaEnBase>) => capturaEnBase(...a) as CapturaEnBase;

  it('3 paquetes + 6 piezas sin equivalencia: la cantidad queda vacía, nunca en 3 ni en 9', () => {
    expect(captura([{ unidad: 'PAQ', cantidad: 3 }, { unidad: 'PZA', cantidad: 6, trae: 12 }], 'PAQ', POR_PAQUETE)).toEqual({
      cantidad: null, unidad: 'PAQ', factor: null, fuente: 'sin_equivalencia', tecleado: '3 PAQ + 6 PZA',
      partes: [{ unit: 'PAQ', quantity: 3, factor: 1, holds: null }, { unit: 'PZA', quantity: 6, factor: null, holds: 12 }],
    });
  });

  it('lo que dijo la persona nunca convierte solo; una respuesta que no puede ser se guarda como «no supo»', () => {
    const c = captura([{ unidad: 'PZA', cantidad: 6, trae: 1.5 }], 'PAQ', POR_PAQUETE);
    expect([c.cantidad, c.partes?.[0].holds]).toEqual([null, null]);
  });

  it('Prevención dice 12: 3 + 6/12 = 3.5 paquetes, y lo tecleado no cambia', () => {
    const antes = captura([{ unidad: 'PAQ', cantidad: 3 }, { unidad: 'PZA', cantidad: 6 }], 'PAQ', POR_PAQUETE).partes!;
    const partes = conLaEquivalencia(antes, 'PAQ', 'pza', 12, 'u-prev', '2026-12-31T19:00:00Z')!;
    expect(sumaDeLasPartes(antes)).toBeNull();
    expect(sumaDeLasPartes(partes)).toBe(3.5);
    expect(partes.map((p) => [p.unit, p.quantity])).toEqual([['PAQ', 3], ['PZA', 6]]);
    expect(partes[1]).toMatchObject({ holds: 12, confirmed_by: 'u-prev' });
    expect(conLaEquivalencia(antes, 'PAQ', 'PZA', 0, 'u-prev', '')).toBeNull();
    // El siguiente lugar del mismo producto ya no pregunta: 12 piezas más son 1 paquete.
    expect(captura([{ unidad: 'PZA', cantidad: 12 }], 'PAQ', POR_PAQUETE, new Map([['PZA', partes[1]]]))).toMatchObject({ cantidad: 1, fuente: 'prevencion' });
  });

  it('cero de lo que sea es cero: «no hay» no espera a nadie', () => {
    expect(captura([{ unidad: 'BTO', cantidad: 0 }], 'PAQ', POR_PAQUETE)).toMatchObject({ cantidad: 0, factor: 1 });
  });

  it('el doble clic se reconoce por lo tecleado, aunque Prevención ya haya puesto la suma', () => {
    const c = captura([{ unidad: 'PZA', cantidad: 6 }], 'PAQ', POR_PAQUETE);
    const guardada = conLaEquivalencia(c.partes!, 'PAQ', 'PZA', 12, 'u', '')!;
    expect(mismaCaptura({ quantity: 0.5, qty_parts: guardada }, c)).toBe(true);
    expect(mismaCaptura({ quantity: 0.5, qty_parts: guardada }, captura([{ unidad: 'PZA', cantidad: 7 }], 'PAQ', POR_PAQUETE))).toBe(false);
    // Vacío contra vacío no es «lo mismo»: 6 piezas y 6 bultos se quedan los dos sin cantidad.
    expect(mismaCaptura({ quantity: null, qty_parts: c.partes! }, captura([{ unidad: 'BTO', cantidad: 6 }], 'PAQ', POR_PAQUETE))).toBe(false);
  });

  it('`holds` vacío = no sabe; un texto o un cero se rechazan, no se guardan como si lo hubiera dicho', () => {
    expect(partesDe({ quantity: 6, unit: 'pza', holds: 12 })).toEqual([{ unidad: 'PZA', cantidad: 6, trae: 12 }]);
    for (const holds of [undefined, null, '']) expect(partesDe({ quantity: 6, unit: 'pza', holds })).toEqual([{ unidad: 'PZA', cantidad: 6 }]);
    for (const holds of [0, -2, 'doce']) expect(leerCaptura({ quantity: 6, unit: 'pza', holds })).toHaveProperty('error');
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
