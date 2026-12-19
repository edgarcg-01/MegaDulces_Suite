import { textoRecoge } from './ruta-surtido.util';

describe('[MCP.47] al surtidor: quién pasa a recoger la parte de otra sucursal', () => {
  const parte = { code: 'PD-2', group_code: 'PD-1', group_main_warehouse: 'Padre Hidalgo', seller_name: 'Vendedor Uno' };
  it('⭐ una parte que se surte aquí: la recoge el vendedor del principal, de su sucursal', () => {
    expect(textoRecoge(parte)).toBe('Lo recoge Vendedor Uno, de Padre Hidalgo');
  });
  it('sin nombre de vendedor no lo inventa', () => {
    expect(textoRecoge({ ...parte, seller_name: null })).toBe('Lo recoge el vendedor, de Padre Hidalgo');
  });
  it('NEGATIVO: el principal o un pedido suelto no dicen nada (ahí no pasa nadie a recoger)', () => {
    expect(textoRecoge({ ...parte, code: 'PD-1' })).toBeNull();
    expect(textoRecoge({ code: 'PD-3', group_code: null, seller_name: 'Vendedor Uno' })).toBeNull();
    expect(textoRecoge({ ...parte, group_main_warehouse: null })).toBeNull();
  });
});
