import { hojaDeLiquidacion, importeEstricto, MEDIOS_EN_ENTREGA, sumaMedios, validarMediosDeclarados, type RenglonHojaLiquidacion } from './hoja-de-liquidacion';

const TODOS = MEDIOS_EN_ENTREGA;
const r = (x: Partial<RenglonHojaLiquidacion>): RenglonHojaLiquidacion => ({ status: 'entregado', cash_amount: 0, transfer_amount: 0, document_total: 0, total: 0, ...x });

describe('[MCP.79] R2 — importe escrito por una persona', () => {
  it('acepta números y texto con hasta dos decimales', () => {
    expect(importeEstricto(750)).toBe(750);
    expect(importeEstricto('750.5')).toBe(750.5);
    expect(importeEstricto(' 1500.25 ')).toBe(1500.25);
    expect(importeEstricto(0)).toBe(0);
  });
  it('NEGATIVO: rechaza lo que Number() aceptaría sin que nadie lo escribiera', () => {
    for (const raro of [true, [50], '0x32', '5e1', '1,500', '', ' ', '10.123', -1, Number.NaN, Infinity, 10_000_000, null, {}]) {
      expect(importeEstricto(raro)).toBeNull();
    }
  });
});

describe('[MCP.79] R2 — medios que declara la vendedora', () => {
  it('quita los ceros y devuelve sólo lo que tiene importe', () => {
    expect(validarMediosDeclarados({ tarjeta: '750.00', cheques: 0 }, TODOS)).toEqual({ medios: { tarjeta: 750 }, error: null });
    expect(validarMediosDeclarados(undefined, TODOS)).toEqual({ medios: {}, error: null });
  });
  it('NEGATIVO: un medio que no se recibe en la ruta (o que la regla apagó) no entra', () => {
    expect(validarMediosDeclarados({ bitcoin: 10 }, TODOS).error).toMatch(/no es un medio/);
    expect(validarMediosDeclarados({ retiros: 10 }, TODOS).error).toMatch(/no es un medio/);
    expect(validarMediosDeclarados({ transferencia: 10 }, TODOS).error).toMatch(/no es un medio/);
    expect(validarMediosDeclarados({ creditos: 10 }, ['tarjeta', 'cheques']).error).toMatch(/no es un medio/);
  });
  it('NEGATIVO: importes negativos o de otro tipo, y formas que no son lista', () => {
    expect(validarMediosDeclarados({ tarjeta: -5 }, TODOS).error).toMatch(/Revisa el importe de Tarjeta/);
    expect(validarMediosDeclarados({ creditos: true }, TODOS).error).toMatch(/Revisa el importe de Crédito/);
    expect(validarMediosDeclarados([1, 2], TODOS).error).toMatch(/forma/);
    expect(validarMediosDeclarados('tarjeta', TODOS).error).toMatch(/forma/);
  });
  it('suma en centavos', () => {
    expect(sumaMedios({ tarjeta: 0.1, cheques: 0.2 })).toBe(0.3);
    expect(sumaMedios(null)).toBe(0);
  });
});

describe('[MCP.79] R2 — la hoja de la vendedora', () => {
  it('suma por medio lo entregado, cuenta lo que falta y lo que regresa', () => {
    const h = hojaDeLiquidacion([
      r({ cash_amount: 1200.5, document_total: 1200.5 }),
      r({ cash_amount: 0, declared_media: { tarjeta: 750 }, document_total: 750 }),
      r({ cash_amount: 0, declared_media: { creditos: 1500 }, document_total: 1500 }),
      r({ cash_amount: 100, transfer_amount: 200, document_total: 300 }),
      r({ status: 'cargado', cash_amount: null, transfer_amount: null, document_total: 90, total: 90 }),
      r({ status: 'no_entregado', cash_amount: null, transfer_amount: null, document_total: 560, total: 560 }),
      r({ status: 'cargado', order_cancelled: true, cash_amount: null, transfer_amount: null, document_total: null, total: 80 }),
    ]);
    expect(h).toEqual({
      entregados: 4, por_entregar: 1,
      efectivo: 1300.5,
      transferencia: { total: 200, pedidos: 1 },
      medios: { tarjeta: { total: 750, pedidos: 1 }, creditos: { total: 1500, pedidos: 1 }, cheques: { total: 0, pedidos: 0 } },
      cobrado: 3750.5, tickets: 3750.5, tickets_sin_total: 0, diferencia: 0,
      regresa: { pedidos: 2, total: 640 },
    });
  });
  it('cobró de menos: la diferencia sale negativa', () => {
    expect(hojaDeLiquidacion([r({ cash_amount: 90, document_total: 100 })]).diferencia).toBe(-10);
  });
  it('NEGATIVO: con un ticket sin total, la diferencia no se afirma (null, no 0)', () => {
    const h = hojaDeLiquidacion([r({ cash_amount: 100, document_total: 100 }), r({ cash_amount: 50, document_total: null })]);
    expect(h.tickets_sin_total).toBe(1);
    expect(h.diferencia).toBeNull();
  });
  it('sin renglones: todo en cero y la diferencia en cero (no hay nada que no cuadre)', () => {
    expect(hojaDeLiquidacion([])).toMatchObject({ entregados: 0, cobrado: 0, diferencia: 0, regresa: { pedidos: 0, total: 0 } });
  });
});
