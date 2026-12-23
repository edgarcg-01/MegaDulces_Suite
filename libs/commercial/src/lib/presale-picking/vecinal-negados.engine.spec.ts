import type { PresalePickReport, PresalePickReportLine, PresaleReviewResult } from '@megadulces/contracts';
import {
  MOTIVO_NO_NEGADO,
  avisadoAlAgendar,
  factorDe,
  importeNegado,
  productosNegados,
  type AvisosAlAgendar,
  type FuentesNegados,
  type PickParaNegados,
  type RenglonVivoNegado,
} from './vecinal-negados.engine';

/**
 * `[MV.5]` Productos negados de la preventa vecinal, sin base. Lo que se prueba es lo que cambiaría la
 * cifra sin que la pantalla cambie de aspecto: qué cuenta como negado, lo que la caja completó, el
 * importe con su factor e IVA, lo que no tiene precio y el «¿se veía agotado al agendar?».
 */

const P_GOMA = '11111111-1111-4111-8111-111111111111';
const P_CHOCO = '22222222-2222-4222-8222-222222222222';
const P_OTRO = '33333333-3333-4333-8333-333333333333';

/** Un `removed` con su copia (como los reportes desde `[MCP.10]`). Cantidad de la copia en BASE. */
function borrado(o: Partial<PresalePickReportLine> & { product_id?: string; unit_price?: number; qty_factor?: number | null; qty_unit?: string | null; tax_rate?: number } = {}): PresalePickReportLine {
  const { product_id = P_GOMA, unit_price = 42.79, qty_factor = 1, qty_unit = 'PAQ', tax_rate = 0, ...linea } = o;
  const ordered = linea.ordered ?? 3;
  return {
    product_name: 'VIT GOMA OJOS 330GR', unit: 'PAQ', ordered, picked: 0, line_id: 'l-goma', reason: 'sin_existencia',
    restore: {
      product_id, quantity: ordered * (qty_factor ?? 1), qty_unit, qty_factor, qty_factor_source: 'captura_directa',
      discount_percent: 0, unit_price, tax_rate, source_warehouse_id: null, line_number: 1, notes: null,
    },
    ...linea,
  };
}

function pick(o: Partial<PickParaNegados> & { report?: PresalePickReport | null } = {}): PickParaNegados {
  return {
    order_id: 'o-1', code: 'PD-1', customer_id: 'c-1', customer_name: 'Abarrotes Uno', seller_name: 'Vendedor A',
    finished_at: '2026-11-17T16:00:00.000Z', report: null, review: null, ...o,
  };
}

const reporte = (removed: PresalePickReportLine[] = [], adjusted: PresalePickReportLine[] = [], extra: Partial<PresalePickReport> = {}): PresalePickReport =>
  ({ removed, adjusted, total_before: 0, total_after: 0, ...extra });

function fuentes(vivos: Record<string, RenglonVivoNegado> = {}, avisos: AvisosAlAgendar = new Map(), skus: Record<string, string> = {}): FuentesNegados {
  return { vivo: (id) => vivos[id], skuDe: (id) => skus[id] ?? null, avisos };
}

describe('factorDe · cuántas piezas base trae la presentación del reporte', () => {
  it('la presentación del renglón con su factor', () => expect(factorDe('CJA', 'CJA', 12)).toBe(12));
  it('ignora mayúsculas y espacios', () => expect(factorDe('cja ', 'CJA', 12)).toBe(12));
  it('PZA es la base aunque el renglón tenga presentación (no dividía exacto)', () => expect(factorDe('PZA', 'CJA', 12)).toBe(1));
  it('con unidad y sin factor (KG), la cantidad ya es la base', () => expect(factorDe('KG', 'KG', null)).toBe(1));
  it('si la unidad del reporte no es la del renglón ni la base, NO se adivina', () => expect(factorDe('PAQ', 'CJA', 12)).toBeNull());
});

describe('importeNegado · con factor, descuento e IVA (la fórmula que cuadró 3,453 de 3,453 en prod)', () => {
  it('3 PAQ de factor 1 a $42.79 sin IVA', () => {
    expect(importeNegado(3, 'PAQ', { unit_price: 42.79, discount_percent: 0, tax_rate: 0, qty_unit: 'PAQ', qty_factor: 1 })).toBe(128.37);
  });
  it('2 CJA de 15 piezas a $14.2586 con IVA 16 % (el renglón real: 15 → $248.10)', () => {
    expect(importeNegado(1, 'CJA', { unit_price: 14.2586, discount_percent: 0, tax_rate: 0.16, qty_unit: 'CJA', qty_factor: 15 })).toBe(248.1);
    expect(importeNegado(2, 'CJA', { unit_price: 14.2586, discount_percent: 0, tax_rate: 0.16, qty_unit: 'CJA', qty_factor: 15 })).toBe(496.2);
  });
  it('aplica el descuento en porcentaje', () => {
    expect(importeNegado(1, 'PAQ', { unit_price: 100, discount_percent: 10, tax_rate: 0, qty_unit: 'PAQ', qty_factor: 1 })).toBe(90);
  });
  it('sin precio es null, no cero', () => {
    expect(importeNegado(3, 'PAQ', null)).toBeNull();
    expect(importeNegado(3, 'PAQ', undefined)).toBeNull();
  });
  it('con una unidad que no cuadra es null, no un importe inventado', () => {
    expect(importeNegado(3, 'PAQ', { unit_price: 10, discount_percent: 0, tax_rate: 0, qty_unit: 'CJA', qty_factor: 12 })).toBeNull();
  });
});

describe('avisadoAlAgendar · ¿se veía agotado cuando el vendedor agendó?', () => {
  const avisos: AvisosAlAgendar = new Map([['o-1', new Map([[P_GOMA, 'agotado'], [P_CHOCO, 'con_existencia'], [P_OTRO, 'sin_dato']])]]);
  it('agotado → sí', () => expect(avisadoAlAgendar(avisos, 'o-1', P_GOMA)).toBe(true));
  it('«no se maneja» también es sí', () => {
    expect(avisadoAlAgendar(new Map([['o-1', new Map([[P_GOMA, 'no_se_maneja']])]]), 'o-1', P_GOMA)).toBe(true);
  });
  it('con existencia → no', () => expect(avisadoAlAgendar(avisos, 'o-1', P_CHOCO)).toBe(false));
  it('«sin dato» al agendar no se convierte en «no»', () => expect(avisadoAlAgendar(avisos, 'o-1', P_OTRO)).toBeNull());
  it('un pedido sin registro (antes del 2026-11-09) es «sin dato», no «no»', () => expect(avisadoAlAgendar(avisos, 'o-viejo', P_GOMA)).toBeNull());
  it('sin producto (reporte viejo) es «sin dato»', () => expect(avisadoAlAgendar(avisos, 'o-1', null)).toBeNull());
});

describe('productosNegados · qué cuenta como negado', () => {
  it('un renglón que no hubo: negado = lo pedido, con su importe', () => {
    const { rows, totals } = productosNegados([pick({ report: reporte([borrado()]) })], fuentes({}, new Map(), { [P_GOMA]: '75010' }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: P_GOMA, sku: '75010', orders: 1, customers: 1, amount: 128.37, lines_without_price: 0 });
    expect(rows[0].quantities).toEqual([{ unit: 'PAQ', ordered: 3, denied: 3 }]);
    expect(rows[0].detail[0]).toMatchObject({ code: 'PD-1', denied: 3, completed_by_cashier: 0, reason: 'sin_existencia', predicted: null });
    expect(totals).toMatchObject({ orders_finished: 1, orders_with_denied: 1, lines: 1, amount: 128.37 });
  });

  it('un renglón recortado: el precio sale del renglón VIVO (factor e IVA)', () => {
    const ajustado: PresalePickReportLine = { product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, line_id: 'l-choco', reason: 'sin_existencia' };
    const vivo: RenglonVivoNegado = { product_id: P_CHOCO, sku: '88060', unit_price: 10, discount_percent: 0, tax_rate: 0.16, qty_unit: 'CJA', qty_factor: 12 };
    const { rows } = productosNegados([pick({ report: reporte([], [ajustado]) })], fuentes({ 'l-choco': vivo }));
    expect(rows[0]).toMatchObject({ key: P_CHOCO, sku: '88060', amount: 278.4 });
    expect(rows[0].quantities).toEqual([{ unit: 'CJA', ordered: 5, denied: 2 }]);
  });

  it(`«${MOTIVO_NO_NEGADO}» NO es negado, pero se cuenta aparte`, () => {
    const { rows, totals } = productosNegados([pick({ report: reporte([borrado({ reason: MOTIVO_NO_NEGADO })]) })], fuentes());
    expect(rows).toEqual([]);
    expect(totals).toMatchObject({ lines: 0, orders_with_denied: 0, excluded_requested_removal: 1 });
  });

  it('sin motivo registrado (reportes anteriores) SÍ es negado, como «sin_motivo»', () => {
    const { rows } = productosNegados([pick({ report: reporte([borrado({ reason: undefined })]) })], fuentes());
    expect(rows[0].reasons).toEqual({ sin_motivo: 1 });
    expect(rows[0].detail[0].reason).toBeNull();
  });

  it('si la caja completó TODO lo que faltó, no hay negado (pero se dice que la caja lo cubrió)', () => {
    const review: PresaleReviewResult = { lines: [{ key: 'borrado:0', product_name: 'VIT GOMA', unit: 'PAQ', ordered: 3, picked: 0, final: 3, returned: 0, resolution: 'completo' }], total_before: 0, total_after: 0 };
    const { rows, totals } = productosNegados([pick({ report: reporte([borrado()]), review })], fuentes());
    expect(rows).toEqual([]);
    expect(totals).toMatchObject({ lines: 0, covered_by_cashier: 1, orders_with_denied: 0 });
  });

  it('si la caja completó una parte, el negado es lo que siguió faltando', () => {
    const review: PresaleReviewResult = { lines: [{ key: 'borrado:0', product_name: 'VIT GOMA', unit: 'PAQ', ordered: 3, picked: 0, final: 1, returned: 0, resolution: 'completo' }], total_before: 0, total_after: 0 };
    const { rows, totals } = productosNegados([pick({ report: reporte([borrado()]), review })], fuentes());
    expect(rows[0].detail[0]).toMatchObject({ denied: 2, completed_by_cashier: 1, amount: 85.58 });
    expect(totals.covered_by_cashier).toBe(1);
  });

  it('la revisión de un recortado se busca por su renglón, no por índice', () => {
    const ajustado: PresalePickReportLine = { product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, line_id: 'l-choco' };
    const review: PresaleReviewResult = { lines: [{ key: 'l-choco', product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, final: 4, returned: 0, resolution: 'completo' }], total_before: 0, total_after: 0 };
    const { rows } = productosNegados([pick({ report: reporte([], [ajustado]), review })], fuentes());
    expect(rows[0].detail[0]).toMatchObject({ denied: 1, completed_by_cashier: 1 });
  });

  it('si la caja dejó MENOS de lo surtido, eso no se suma al negado (es de la vista de Cajeras)', () => {
    const ajustado: PresalePickReportLine = { product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, line_id: 'l-choco' };
    const review: PresaleReviewResult = { lines: [{ key: 'l-choco', product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, final: 1, returned: 0, resolution: 'no_hubo' }], total_before: 0, total_after: 0 };
    const { rows } = productosNegados([pick({ report: reporte([], [ajustado]), review })], fuentes());
    expect(rows[0].detail[0]).toMatchObject({ denied: 2, completed_by_cashier: 0 });
  });

  it('un cambio por otro producto sigue siendo negado, y se dice por qué se cambió', () => {
    const rep = reporte([borrado()], [], {
      substituted: [{ line_id: 'l-nuevo', for_line_id: 'l-goma', for_product_name: 'VIT GOMA', for_sku: null, product_id: P_OTRO, product_name: 'GOMITA Y', sku: null, quantity: 2, unit: 'PAQ', line_total: 80 }],
    });
    const { rows } = productosNegados([pick({ report: rep })], fuentes());
    expect(rows[0]).toMatchObject({ substituted: 1 });
    expect(rows[0].detail[0].substitute).toBe('2 PAQ GOMITA Y');
  });
});

describe('productosNegados · lo que no se puede medir se declara', () => {
  it('un reporte viejo sin renglón ni copia: sin precio (null, no $0) y agrupado por nombre', () => {
    const viejo: PresalePickReportLine = { product_name: 'Producto Viejo ', unit: 'PAQ', ordered: 2, picked: 0 };
    const { rows, totals } = productosNegados([pick({ report: reporte([viejo]) })], fuentes());
    expect(rows[0]).toMatchObject({ key: 'nombre:PRODUCTO VIEJO', product_id: null, sku: null, amount: null, lines_without_price: 1 });
    expect(totals).toMatchObject({ lines: 1, amount: 0, lines_without_price: 1 });
  });

  it('con renglones con y sin precio, la suma es de los que tienen, y dice cuántos faltan', () => {
    const conPrecio = pick({ order_id: 'o-1', report: reporte([borrado()]) });
    const sinPrecio = pick({ order_id: 'o-2', code: 'PD-2', report: reporte([borrado({ restore: undefined })]) });
    const { rows } = productosNegados([conPrecio, sinPrecio], fuentes());
    // Sin copia no hay product_id: quedan como dos productos (uno por id, otro por nombre).
    const porId = rows.find((r) => r.key === P_GOMA)!;
    const porNombre = rows.find((r) => r.key.startsWith('nombre:'))!;
    expect(porId).toMatchObject({ amount: 128.37, lines_without_price: 0 });
    expect(porNombre).toMatchObject({ amount: null, lines_without_price: 1 });
  });

  it('un recortado cuyo renglón ya no existe: sin precio', () => {
    const ajustado: PresalePickReportLine = { product_name: 'CHOCOLATE X', unit: 'CJA', ordered: 5, picked: 3, line_id: 'l-borrado' };
    const { rows } = productosNegados([pick({ report: reporte([], [ajustado]) })], fuentes());
    expect(rows[0]).toMatchObject({ amount: null, lines_without_price: 1, product_id: null });
  });

  it('el «se veía agotado» cuenta sólo los pedidos con registro', () => {
    const avisos: AvisosAlAgendar = new Map([['o-1', new Map([[P_GOMA, 'agotado']])], ['o-2', new Map([[P_GOMA, 'con_existencia']])]]);
    const picks = [
      pick({ order_id: 'o-1', report: reporte([borrado()]) }),
      pick({ order_id: 'o-2', code: 'PD-2', report: reporte([borrado()]) }),
      pick({ order_id: 'o-3', code: 'PD-3', report: reporte([borrado()]) }),
    ];
    const { rows, totals } = productosNegados(picks, fuentes({}, avisos));
    expect(rows[0]).toMatchObject({ predicted: 1, predicted_known: 2, orders: 3 });
    expect(totals).toMatchObject({ predicted: 1, predicted_known: 2 });
  });
});

describe('productosNegados · agrupar y ordenar', () => {
  it('el universo cuenta también los surtidos completos', () => {
    const { totals } = productosNegados([pick({ report: null }), pick({ order_id: 'o-2', report: reporte([borrado()]) })], fuentes());
    expect(totals).toMatchObject({ orders_finished: 2, orders_with_denied: 1 });
  });

  it('el mismo producto en dos pedidos y dos presentaciones: una fila, cantidades por unidad', () => {
    const enCaja = borrado({ unit: 'CJA', ordered: 1, qty_unit: 'CJA', qty_factor: 12, unit_price: 3 });
    const picks = [
      pick({ order_id: 'o-1', customer_id: 'c-1', report: reporte([borrado()]) }),
      pick({ order_id: 'o-2', code: 'PD-2', customer_id: 'c-1', report: reporte([borrado({ ordered: 2 })]) }),
      pick({ order_id: 'o-3', code: 'PD-3', customer_id: 'c-2', finished_at: '2026-11-18T16:00:00.000Z', report: reporte([enCaja]) }),
    ];
    const { rows } = productosNegados(picks, fuentes());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ orders: 3, customers: 2, amount: 249.95 });
    expect(rows[0].quantities).toEqual([{ unit: 'PAQ', ordered: 5, denied: 5 }, { unit: 'CJA', ordered: 1, denied: 1 }]);
    // El detalle, del más reciente al más viejo.
    expect(rows[0].detail.map((d) => d.code)).toEqual(['PD-3', 'PD-1', 'PD-2']);
  });

  it('primero el de más importe; los sin importe al final', () => {
    const viejo: PresalePickReportLine = { product_name: 'Sin precio', unit: 'PAQ', ordered: 9, picked: 0 };
    const caro = borrado({ product_id: P_CHOCO, product_name: 'CARO', unit_price: 500, line_id: 'l-caro' });
    const picks = [pick({ report: reporte([viejo, borrado(), caro]) })];
    const { rows, totals } = productosNegados(picks, fuentes());
    expect(rows.map((r) => r.product_name)).toEqual(['CARO', 'VIT GOMA OJOS 330GR', 'Sin precio']);
    expect(totals).toMatchObject({ orders_with_denied: 1, lines: 3, lines_without_price: 1, amount: 1628.37 });
  });

  it('sin surtidos no hay filas y el universo es cero', () => {
    expect(productosNegados([], fuentes())).toEqual({
      rows: [],
      totals: { orders_finished: 0, orders_with_denied: 0, lines: 0, amount: 0, lines_without_price: 0, excluded_requested_removal: 0, covered_by_cashier: 0, predicted: 0, predicted_known: 0 },
    });
  });
});
