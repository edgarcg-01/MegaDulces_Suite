import { textoSurte } from './surte-en';

describe('[MCP.47] «Mis pedidos» dice de qué sucursal se surte', () => {
  it('un pedido suelto: su sucursal, por nombre', () => {
    expect(textoSurte({ code: 'PD-1', warehouse_name: 'Padre Hidalgo' })).toBe('Se surte en Padre Hidalgo');
  });
  it('el principal de un agrupado dice en qué OTRAS sucursales se surten sus partes, nombradas (no «02»)', () => {
    expect(textoSurte({ code: 'PD-1', warehouse_name: 'Padre Hidalgo', group_code: 'PD-1', group_main_branch: '01', group_branches: ['01', '02'] }))
      .toBe('Se surte en Padre Hidalgo · también se surte en La Piedad Abastos');
  });
  it('una parte dice de qué pedido es y que la recoge el vendedor', () => {
    expect(textoSurte({ code: 'PD-2', warehouse_name: 'La Piedad Abastos', group_code: 'PD-1', group_main_branch: '01', group_branches: ['01', '02'] }))
      .toBe('Se surte en La Piedad Abastos · parte de PD-1 · la recoges tú');
  });
  it('sin sucursal (servidor anterior) no inventa una', () => {
    expect(textoSurte({ code: 'PD-1' })).toBe('Se surte en tu sucursal');
  });
});
