/**
 * `[MCP.68]` D-68.1 y D-68.2 (anexo TK §20.1): un producto que en Kepler está en 0 sale como lo saca Kepler.
 *
 * Testigo, medido en prod (sólo lectura) el 2026-12-17 sobre 7 días y 8 sucursales: de 736 ventas hechas en Kepler con
 * existencia 0, donde el costo de la última entrada (`kdik.c16`) y el estándar difieren (133), Kepler usó el de la última
 * entrada en 105 y el estándar en 17; las 80 con la última entrada en 0 salieron a costo 0. Antes la Suite rechazaba el
 * ticket entero.
 */
import { armarTicket, costoDeSalida, motivoDelCosto, type CapturaTicket, type ClienteTicket, type FichaTicket, type LineaPedidoTicket } from './ticket-kepler.armador';

const ficha = (p: Partial<FichaTicket>): FichaTicket => ({
  nombre: 'PRODUCTO', unidadBase: 'PZA', iva: 0, ieps: 0, costoEstandar: 2.4, costoPresentacion: 2.4, factorPresentacion: 1,
  precioLista: 3.01, costoPromedio: 2.4, existencia: 631, ...p,
});
const cliente: ClienteTicket = {
  clave: 'C1', nombre: 'CLIENTE C1', rfc: 'XAXX010101000', c33: 'CALLE C1', c34: 'CENTRO', c35: 'MICHOACAN 59300',
  condicion: 'Pago de contado', diasCredito: 0, c19: '0',
};
const captura: CapturaTicket = { caja: 4, apertura: 1, folio: '0004012', fecha: '2026-12-05', hora: '10:00', usuario: '61', vendedor: '1V001', marca: 'PD-2026-02937' };
const una: LineaPedidoTicket[] = [{ sku: '91100', cantidad: 2, presentacion: 'PZA', factor: 1, importe: 6.02 }];
const armar = (f: Partial<FichaTicket>, lineas = una) => armarTicket({ lineas, descuentoCanasta: 0 }, new Map([['91100', ficha(f)]]), cliente, captura);
const enCero = { costoPromedio: null, existencia: 0 };

describe('[MCP.68] existencia 0 en Kepler: sale al costo de la última entrada', () => {
  it('⭐ D-68.1: con última entrada en $2.75, el renglón, el kárdex y el total salen a ese costo y queda dicho', () => {
    const r = armar({ ...enCero, costoUltimaEntrada: 2.75 });
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.renglones[0].columnas['c26']).toBe(5.5);
    expect(r.plan.kardex[0].columnas['c13']).toBe(5.5);
    expect(r.plan.kardex[0].columnas['c17']).toBe(0);
    expect(r.plan.totales.costo).toBe(5.5);
    expect(r.plan.avisos).toEqual(['91100: en Kepler estaba en 0; salió al costo de su última entrada ($2.75 por PZA)']);
  });

  it('⭐ D-68.2: con la última entrada en 0 sale a costo 0, como Kepler, y queda dicho', () => {
    const r = armar({ ...enCero, costoUltimaEntrada: 0 });
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.kardex[0].columnas['c13']).toBe(0);
    expect(r.plan.totales.costo).toBe(0);
    expect(r.plan.avisos?.[0]).toMatch(/91100: .*última entrada vale 0; salió a costo 0/);
  });

  it('dos renglones del mismo producto en 0: los dos a la última entrada, y el segundo parte de −2', () => {
    const r = armar({ ...enCero, costoUltimaEntrada: 2.75 }, [...una, { ...una[0] }]);
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.kardex.map((k) => [k.columnas['c13'], k.columnas['c17']])).toEqual([[5.5, 0], [5.5, -2]]);
    expect(r.plan.avisos).toHaveLength(2);
  });

  it('NEGATIVO: sin la última entrada (no se leyó) se sigue frenando con el mismo motivo', () => {
    for (const ultima of [undefined, null, Number.NaN, -1]) {
      const r = armar({ ...enCero, costoUltimaEntrada: ultima });
      expect(r.ok ? [] : r.motivos).toEqual(['91100: sin existencia en Kepler (0) no se sabe a qué costo sale']);
    }
  });

  it('NEGATIVO: con existencia, manda el promedio aunque haya última entrada, y no agrega avisos', () => {
    const r = armar({ costoPromedio: 2.4, costoUltimaEntrada: 9 });
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.totales.costo).toBe(4.8);
    expect('avisos' in r.plan).toBe(false);
  });

  it('NEGATIVO: un promedio imposible sigue frenando; la última entrada no lo tapa', () => {
    expect(costoDeSalida(-5, 3)).toBeNull();
    expect(motivoDelCosto('91100', -5, 3)).toMatch(/costo promedio de Kepler es «-5»/);
  });

  it('la regla, sola', () => {
    expect(costoDeSalida(2.4, 9)).toEqual({ costo: 2.4, origen: 'promedio' });
    expect(costoDeSalida(null, 2.75)).toEqual({ costo: 2.75, origen: 'ultima_entrada' });
    expect(costoDeSalida(null, 0)).toEqual({ costo: 0, origen: 'ultima_entrada' });
    expect(costoDeSalida(null, null)).toBeNull();
    expect(motivoDelCosto('91100', null, 2.75)).toBeNull();
  });
});
