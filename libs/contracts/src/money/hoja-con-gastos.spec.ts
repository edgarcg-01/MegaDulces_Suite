import { hojaConGastos } from './hoja-de-liquidacion';
import { cuadreContraKepler } from './liquidacion-cuadre';

describe('[MCP.83] hoja con gastos de ruta', () => {
  const entregado = { status: 'entregado' as const, cash_amount: 1000, transfer_amount: 0, document_total: 1000, total: 1000 };

  it('el gasto baja el efectivo que entrega, no lo que cobró; centavos exactos', () => {
    const h = hojaConGastos([entregado], [{ amount: 0.1 }, { amount: 0.2 }]);
    expect(h).toMatchObject({ cobrado: 1000, diferencia: 0, gastos: { total: 0.3, cuantos: 2 }, efectivo_a_entregar: 999.7 });
  });

  it('gastó más de lo que cobró en efectivo: sale negativo, no en cero', () => {
    expect(hojaConGastos([{ ...entregado, cash_amount: 100 }], [{ amount: 150 }]).efectivo_a_entregar).toBe(-50);
  });

  it('sin gastos (o servidor anterior) la hoja es la de siempre', () => {
    expect(hojaConGastos([entregado], undefined)).toMatchObject({ gastos: { total: 0, cuantos: 0 }, efectivo_a_entregar: 1000 });
  });

  it('en la caja: contar el efectivo que quedó más el gasto en «Retiros» cuadra; sin contarlo, falta', () => {
    const h = hojaConGastos([entregado], [{ amount: 350.5 }]);
    const cuadre = (otros: Record<string, number>) => cuadreContraKepler(
      { documents_total: h.tickets, documentos_sin_total: 0, efectivo_contado: h.efectivo_a_entregar, otros, declarado_total: h.cobrado }, { tolerancia: 0, tope_autorizacion: 100 });
    expect(cuadre({ retiros: 350.5 })).toMatchObject({ cuadra: true, diferencia: 0 });
    expect(cuadre({})).toMatchObject({ cuadra: false, diferencia: -350.5 });
  });
});
