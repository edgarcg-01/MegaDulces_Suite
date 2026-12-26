/**
 * `[MCP.78]` La caja cambia un producto duplicado por su versión activa: la regla que valida lo que manda la pantalla.
 */
import { CambioInvalido, validarCambios, type RenglonParaCambiar } from './version-activa';

const renglones: RenglonParaCambiar[] = [
  { key: 'l1', line_id: 'l1', product_id: 'fantasma', product_name: 'GOMITA (vieja)' },
  { key: 'l2', line_id: 'l2', product_id: 'bueno', product_name: 'PALETA' },
  { key: 'borrado:1', line_id: null, product_id: 'fantasma2', product_name: 'CHICLE (viejo)' },
];
const versiones = new Map([
  ['fantasma', { product_id: 'activo', sku: '06001', product_name: 'GOMITA' }],
  ['fantasma2', { product_id: 'activo2', sku: '06002', product_name: 'CHICLE' }],
]);

describe('[MCP.78] validarCambios', () => {
  it('sin cambios no hay nada que validar', () => {
    expect(validarCambios(undefined, renglones, versiones)).toEqual([]);
    expect(validarCambios([], renglones, versiones)).toEqual([]);
  });

  it('el renglón duplicado pasa a su versión activa, con su renglón', () => {
    expect(validarCambios([{ key: 'l1', product_id: 'activo' }], renglones, versiones)).toEqual([
      { key: 'l1', line_id: 'l1', from_product_id: 'fantasma', from_product_name: 'GOMITA (vieja)', to: versiones.get('fantasma') },
    ]);
  });

  it('el mismo cambio mandado dos veces cuenta una sola vez', () => {
    expect(validarCambios([{ key: 'l1', product_id: 'activo' }, { key: 'l1', product_id: 'activo' }], renglones, versiones)).toHaveLength(1);
  });

  it('otro producto que no es su versión activa se rechaza', () => {
    expect(() => validarCambios([{ key: 'l1', product_id: 'bueno' }], renglones, versiones)).toThrow(/versión activa de «GOMITA \(vieja\)» es «GOMITA»/);
  });

  it('un producto sin versión activa no se cambia', () => {
    expect(() => validarCambios([{ key: 'l2', product_id: 'activo' }], renglones, versiones)).toThrow(/no tiene una versión activa/);
  });

  it('un renglón que el surtido borró o que no existe no se cambia', () => {
    expect(() => validarCambios([{ key: 'borrado:1', product_id: 'activo2' }], renglones, versiones)).toThrow(/ya no está en el pedido/);
    expect(() => validarCambios([{ key: 'nada', product_id: 'activo' }], renglones, versiones)).toThrow(CambioInvalido);
  });

  it('una forma que no es lista se rechaza', () => {
    expect(() => validarCambios({ key: 'l1' }, renglones, versiones)).toThrow(/forma esperada/);
  });
});
