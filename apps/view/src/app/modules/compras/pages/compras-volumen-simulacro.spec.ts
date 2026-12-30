import type { ProductPriceFieldPlanDto, ProductPriceServerPlanDto } from '@megadulces/contracts';
import { precioQueQuedo } from '../precio-por-volumen';

/** `[CPK.1.7.7]` Lo que encontró el simulacro del precio por volumen. Datos inventados (repo público). «Teclear rápido» se prueba en `compras-ficha-unica.component.spec.ts`. */
describe('[CPK.1.7.7] el precio que quedó en Kepler', () => {
  const sucursal = (server: string, visto: Partial<Record<string, string>> = {}): ProductPriceServerPlanDto => ({ server, blockers: [], notices: [],
    fields: ([['c4', '5'], ['c5', '999999'], ['c6', '30.0000'], ['c7', '52.00']] as const).map(([field, new_value]) => ({
      server, table: 'kdpv_prod_util', row_key: 'PAQ|0', field, old_value: '1', new_value, observed_value: visto[field] ?? new_value, result: visto[field] ? 'different' : 'equal' }) as ProductPriceFieldPlanDto) });

  it('sin volver a teclear el porcentaje: dice qué precio quedó y qué hacer, una vez aunque sean varias sucursales', () => {
    expect(precioQueQuedo([sucursal('00', { c7: '0' }), sucursal('01', { c7: '0' })]))
      .toBe('En Kepler quedó otro precio: paquete, $0.00 en lugar de $52.00. Vuelve a teclear ahí el porcentaje de cada renglón.');
  });
  it('[control] igual a lo aprobado, o con otro porcentaje, no lo dice', () => {
    expect(precioQueQuedo([sucursal('00')])).toBeNull();
    expect(precioQueQuedo([sucursal('00', { c6: '20', c7: '48.00' })])).toBeNull();
  });
});
