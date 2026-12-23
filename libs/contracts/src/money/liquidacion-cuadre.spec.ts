/**
 * `[MCP.7.M]` Cuadre de la liquidación contra los tickets de Kepler.
 *
 * Los casos 1, 2, 3 y 5 son los de la maqueta `docs/maquetas/MCP7-liquidacion-en-accion.html`; el 3
 * reproduce, con cifras inventadas, la forma de una liquidación medida en prod el 2026-12-22. El caso 4 de la maqueta
 * (pedido en camino) lo frena `armarPreview`, no esta función: aquí va su equivalente, un entregado
 * sin total en el ODS. Cada regla lleva su caso rojo.
 */
import { cuadreContraKepler, motivosParaLiquidar, type EntradaCuadre } from './liquidacion-cuadre';

const REGLAS = { tolerancia: 1, tope_autorizacion: 100 };
const e = (x: Partial<EntradaCuadre>): EntradaCuadre =>
  ({ documents_total: 0, documentos_sin_total: 0, efectivo_contado: 0, otros: {}, declarado_total: 0, ...x });

describe('[MCP.7.M] cuadre contra Kepler', () => {
  it('caso 1: efectivo + transferencia = tickets → cuadra sin incidencia', () => {
    const c = cuadreContraKepler(e({ documents_total: 7524, efectivo_contado: 6664, otros: { transferencia: 860 }, declarado_total: 7524 }), REGLAS);
    expect(c).toMatchObject({ entregado: 7524, otros_total: 860, diferencia: 0, medido: true, cuadra: true, requiere_incidencia: false, requiere_autorizacion: false });
  });

  it('caso 2: faltan $30 → pide incidencia, no autorización', () => {
    const c = cuadreContraKepler(e({ documents_total: 7524, efectivo_contado: 6634, otros: { transferencia: 860 }, declarado_total: 7524 }), REGLAS);
    expect(c.diferencia).toBe(-30);
    expect(c.cuadra).toBe(false);
    expect(c.requiere_incidencia).toBe(true);
    expect(c.requiere_autorizacion).toBe(false);
  });

  it('caso 3: el dinero estaba completo; el error del vendedor queda como aviso', () => {
    const c = cuadreContraKepler(e({ documents_total: 1500.79, efectivo_contado: 1501, declarado_total: 7500.79 }), REGLAS);
    expect(c.diferencia).toBe(0.21);
    expect(c.cuadra).toBe(true);
    expect(c.diferencia_declarada).toBe(6000);
  });

  it('caso 3 con tolerancia 0: los mismos $0.21 SÍ piden incidencia', () => {
    expect(cuadreContraKepler(e({ documents_total: 1500.79, efectivo_contado: 1501 }), { tolerancia: 0, tope_autorizacion: 100 }).cuadra).toBe(false);
  });

  it('caso 5: venta a crédito → cuadra sólo cuando la cajera escribe el crédito', () => {
    const sin = cuadreContraKepler(e({ documents_total: 3740, efectivo_contado: 2240 }), REGLAS);
    expect(sin.diferencia).toBe(-1500);
    expect(sin.requiere_autorizacion).toBe(true);
    const con = cuadreContraKepler(e({ documents_total: 3740, efectivo_contado: 2240, otros: { creditos: 1500 } }), REGLAS);
    expect(con.cuadra).toBe(true);
  });

  it('todos los medios suman, retiros incluidos', () => {
    const c = cuadreContraKepler(e({
      documents_total: 16900, efectivo_contado: 12700,
      otros: { transferencia: 1700, tarjeta: 750, creditos: 1500, retiros: 250, cheques: 0 },
    }), REGLAS);
    expect(c.otros_total).toBe(4200);
    expect(c.cuadra).toBe(true);
  });

  it('un entregado sin total en el ODS: no se afirma que cuadra (NO MEDIDO)', () => {
    const c = cuadreContraKepler(e({ documents_total: 100, documentos_sin_total: 1, efectivo_contado: 100 }), REGLAS);
    expect(c.medido).toBe(false);
    expect(c.cuadra).toBe(false);
    expect(c.requiere_incidencia).toBe(true);
  });

  it('suma centavos sin arrastrar error de punto flotante', () => {
    const c = cuadreContraKepler(e({ documents_total: 0.3, efectivo_contado: 0.1, otros: { tarjeta: 0.2 } }), { tolerancia: 0, tope_autorizacion: 0 });
    expect(c.diferencia).toBe(0);
    expect(c.cuadra).toBe(true);
  });

  describe('entradas inválidas', () => {
    it.each([
      ['negativo', e({ efectivo_contado: -1 }), /negativo/],
      ['no numérico', e({ efectivo_contado: Number.NaN }), /número/],
      ['medio desconocido', e({ otros: { vales: 5 } as never }), /medio desconocido/],
    ])('%s → error', (_n, entrada, msg) => {
      expect(() => cuadreContraKepler(entrada, REGLAS)).toThrow(msg);
    });

    it('reglas imposibles (tope < tolerancia) → error', () => {
      expect(() => cuadreContraKepler(e({}), { tolerancia: 5, tope_autorizacion: 1 })).toThrow(/reglas/);
    });
  });
});

describe('[MCP.7.M] qué frena la liquidación', () => {
  const noCuadra = cuadreContraKepler(e({ documents_total: 100, efectivo_contado: 70 }), REGLAS);
  const grande = cuadreContraKepler(e({ documents_total: 1000, efectivo_contado: 500 }), REGLAS);
  const ok = cuadreContraKepler(e({ documents_total: 100, efectivo_contado: 100 }), REGLAS);

  it('si cuadra, nada frena', () => {
    expect(motivosParaLiquidar(ok, { incidencia: null, nota: null, autorizo: null })).toEqual([]);
  });
  it('si no cuadra: incidencia y nota, las dos', () => {
    expect(motivosParaLiquidar(noCuadra, { incidencia: null, nota: '', autorizo: null }))
      .toEqual(['Escoge la incidencia', 'Escribe por qué no cuadra']);
    expect(motivosParaLiquidar(noCuadra, { incidencia: 'faltante_justificado', nota: 'los repone mañana', autorizo: null })).toEqual([]);
  });
  it('una incidencia que no está en la lista no cuenta', () => {
    expect(motivosParaLiquidar(noCuadra, { incidencia: 'ninguna', nota: 'los repone mañana', autorizo: null }))
      .toEqual(['Escoge la incidencia']);
  });
  it('arriba del tope, además la autoriza alguien', () => {
    expect(motivosParaLiquidar(grande, { incidencia: 'otro', nota: 'se fue a crédito', autorizo: '' }))
      .toEqual(['Esta diferencia la autoriza la encargada']);
    expect(motivosParaLiquidar(grande, { incidencia: 'otro', nota: 'se fue a crédito', autorizo: 'u-encargada' })).toEqual([]);
  });
});
