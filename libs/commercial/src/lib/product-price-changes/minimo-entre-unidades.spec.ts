import { cruzadosEntreUnidades, type EstadoDePrecioEnServidor } from '@megadulces/platform-core';
import { filasAPlanes, huellaDeFichaUnica } from './estado-de-precio';
import { conElPlan } from './precio-publicado';

// `[CPK.1.9.3]` La parte pura del freno en el servidor: qué entra a la huella y cómo se revisa lo guardado.

const estado = (nivel = '45.00', servidor = '01', caja = '440.00'): EstadoDePrecioEnServidor => ({
  servidor,
  ficha: { clave: 'X1', descripcion: '', proveedor: '00010', unidades: ['PZA', 'CJA', null], factores: ['1', '10', '0'], costos: ['40.00', '400.00', '0'], markups: ['20', '10', '0'], precios: ['48.00', caja, '0'], iva: '0', ieps: '0' },
  lista: [], tramos: [{ unidad: 'PZA', nivel: '0', desde: '3', hasta: '999999', markup: '12.5', precio: nivel }],
});

describe('el mínimo entre unidades en el servidor [CPK.1.9.3]', () => {
  it('apagado da la huella de siempre, y encendido o cambiado da otra', () => {
    const R = { modo: '50_arriba' as const, topePct: '2.000' };
    const antes = huellaDeFichaUnica([estado()], R);
    // Sacada con el código de antes de esta regla: instalarla no vence lo que está por aprobar.
    expect(antes).toBe('55399accff1a0ba6fdee35e7c48bc660134904bb7c132da0eaf4f26c25ddc8b2');
    expect(huellaDeFichaUnica([estado()], R, null)).toBe(antes);
    const medio = huellaDeFichaUnica([estado()], R, '0.500');
    expect(medio).not.toBe(antes);
    expect(huellaDeFichaUnica([estado()], R, '0.5')).toBe(medio);
    expect(huellaDeFichaUnica([estado()], R, '1')).not.toBe(medio);
  });

  it('revisa lo guardado: dice qué queda abajo, dónde y cuánto debe costar', () => {
    // Por caja sale a $44.00: el mínimo es $44.22.
    const fila = (planned_value: string) => ({ server: '01', kepler_table: 'kdpv_prod_util' as const, row_key: 'PZA|0', field: 'c7', old_value: '45.00', planned_value });
    const con = (precio: string, minimo: string | null = '0.5') => cruzadosEntreUnidades(conElPlan([estado()], filasAPlanes([fila(precio)])), minimo);
    expect(con('44.21')).toEqual([{ servidor: '01', unidad: 'PZA', texto: 'pieza desde 3 queda en $44.21, y por caja sale a $44.00 por pieza: debe costar al menos $44.22' }]);
    expect(con('44.22')).toEqual([]);
    expect(con('10', null)).toEqual([]);
  });

  it('entre sucursales manda la que trae la caja más cara', () => {
    expect(cruzadosEntreUnidades([estado('44.50')], '0.5')).toEqual([]);
    expect(cruzadosEntreUnidades([estado('44.50'), estado('45.00', '03', '444.00')], '0.5').map((x) => x.servidor)).toEqual(['01']);
  });
});
