/**
 * `[MCP.40.3.1b]` El peso real del granel (D10).
 *
 * Control con un hecho de Kepler: el ticket `0004003` cobró el 17067 por **20.86 kg = $1,221.77** con impuestos, o sea
 * $58.57 por kg. El pedido decía 22 kg ($1,288.54 a ese precio). Con el peso capturado, el renglón tiene que quedar
 * exactamente como lo cobró Kepler — y el armador tiene que aceptarlo.
 */
import { armarTicket, type CapturaTicket, type ClienteTicket, type FichaTicket } from './ticket-kepler.armador';
import { aplicarPesos, esGranel, leerPesos, type LineaConPeso } from './ticket-kepler.peso';

const GRANEL: LineaConPeso = { id: 'l-granel', sku: '17067', cantidad: 22, presentacion: 'KG', factor: 1, importe: 1288.54 };
const BULTO: LineaConPeso = { id: 'l-bulto', sku: '17070', cantidad: 15, presentacion: 'BTO', factor: 15, importe: 508.2 };
const PIEZA: LineaConPeso = { id: 'l-pieza', sku: '10449', cantidad: 3, presentacion: null, factor: null, importe: 21.64 };

describe('[MCP.40.3.1b] el peso real del granel', () => {
  it('granel es kg suelto: un bulto de 15 kg y una pieza no lo son', () => {
    expect(esGranel(GRANEL)).toBe(true);
    expect(esGranel({ presentacion: ' kg ', factor: null })).toBe(true);
    expect(esGranel(BULTO)).toBe(false);
    expect(esGranel({ presentacion: 'KG', factor: 25 })).toBe(false);
    expect(esGranel(PIEZA)).toBe(false);
  });

  it('CONTROL 0004003: 22 kg pedidos, 20.86 pesados → $1,221.77 con impuestos, al mismo precio por kg', () => {
    const r = aplicarPesos([GRANEL, BULTO, PIEZA], [{ line_id: 'l-granel', kg: 20.86 }]);
    expect(r.motivos).toEqual([]);
    expect(r.lineas[0]).toMatchObject({ cantidad: 20.86, importe: 1221.77, pesoConfirmado: true, cantidadPedida: 22 });
    // Lo que no es granel no se toca, ni siquiera de identidad.
    expect(r.lineas[1]).toBe(BULTO);
    expect(r.lineas[2]).toBe(PIEZA);
    // No cambia lo que recibe.
    expect(GRANEL).toEqual({ id: 'l-granel', sku: '17067', cantidad: 22, presentacion: 'KG', factor: 1, importe: 1288.54 });
  });

  it('el renglón pesado pasa el armador y sale como lo cobró Kepler (0004003); sin el peso, el armador lo frena', () => {
    // La ficha, el cliente y la captura del caso 0004003 de ticket-kepler.armador.spec.ts.
    const fichas = new Map<string, FichaTicket>([['17067', {
      nombre: 'PRODUCTO', iva: -16, ieps: 0, unidadBase: 'KG', costoEstandar: 43.53, costoPresentacion: 43.53, factorPresentacion: 1,
      precioLista: 63.62, costoPromedio: 908.77 / 20.86, existencia: 12.3,
    }]]);
    const cliente: ClienteTicket = {
      clave: '10435', nombre: 'CLIENTE 10435', rfc: 'XAXX010101000', c33: 'CALLE', c34: 'CENTRO, LA PIEDAD', c35: 'MICHOACAN 59300',
      condicion: 'Pago de contado', diasCredito: 0, c19: '0',
    };
    const captura: CapturaTicket = { caja: 4, apertura: 142, folio: '0004003', fecha: '2026-12-05', hora: '11:44', usuario: '10C04', vendedor: '1V001', marca: 'PD-2026-02927' };
    const armar = (lineas: LineaConPeso[]) => armarTicket({ lineas, descuentoCanasta: 0 } as Parameters<typeof armarTicket>[0], fichas, cliente, captura);

    const sinPeso = armar([GRANEL]);
    expect(sinPeso.ok).toBe(false);
    expect(sinPeso.ok === false ? sinPeso.motivos.join(' ') : '').toContain('17067: producto a granel (kg): falta confirmar el peso real');

    const conPeso = armar(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg: 20.86 }]).lineas);
    expect(conPeso.ok === false ? conPeso.motivos : []).toEqual([]);
    expect(conPeso.ok).toBe(true);
    expect(JSON.stringify(conPeso)).toContain('1221.77');
  });

  it('un peso para lo que no es granel, o de otro pedido, es un motivo: no se ignora', () => {
    const r = aplicarPesos([GRANEL, BULTO], [{ line_id: 'l-bulto', kg: 14 }, { line_id: 'ajeno', kg: 3 }]);
    expect(r.motivos).toEqual(['17070: no se vende suelto en kg, no lleva peso', 'Un peso es de un renglón que no está en este pedido']);
    expect(r.lineas).toEqual([GRANEL, BULTO]);
  });

  it('fuera de la mitad y el doble de lo pedido se rechaza: un punto mal puesto cobra diez veces o la décima parte', () => {
    for (const kg of [208.6, 2.086, 44.001, 10.999]) {
      const r = aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg }]);
      expect(r.motivos.join(' ')).toMatch(/17067: .* queda fuera de la mitad y el doble de lo pedido \(22 kg\)/);
      expect(r.lineas[0].pesoConfirmado).toBeUndefined();
    }
    for (const kg of [44, 11, 22, 20.86]) expect(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg }]).motivos).toEqual([]);
  });

  it('cero, negativo, no finito o con más de 3 decimales no se aplican', () => {
    expect(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg: 0 }]).motivos[0]).toMatch(/mayor que cero/);
    expect(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg: -20 }]).motivos[0]).toMatch(/mayor que cero/);
    expect(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg: Number.NaN }]).motivos[0]).toMatch(/mayor que cero/);
    expect(aplicarPesos([GRANEL], [{ line_id: 'l-granel', kg: 20.8601 }]).motivos[0]).toMatch(/3 decimales/);
  });

  it('lee los pesos del cuerpo y del parámetro de la vista previa; lo que no entiende lo DICE', () => {
    expect(leerPesos(undefined)).toEqual({ pesos: [], motivos: [] });
    expect(leerPesos('')).toEqual({ pesos: [], motivos: [] });
    expect(leerPesos([{ line_id: 'a', kg: 20.86 }, { line_id: 'b', kg: '5' }]).pesos).toEqual([{ line_id: 'a', kg: 20.86 }, { line_id: 'b', kg: 5 }]);
    expect(leerPesos('a:20.86, b:5').pesos).toEqual([{ line_id: 'a', kg: 20.86 }, { line_id: 'b', kg: 5 }]);
    // «20,86» no se adivina: en el parámetro la coma separa renglones y el resto queda sin renglón.
    expect(leerPesos([{ line_id: 'a', kg: '20,86' }]).motivos[0]).toMatch(/Peso ilegible: «20,86»/);
    expect(leerPesos([{ line_id: 'a', kg: '1e3' }]).motivos[0]).toMatch(/Peso ilegible/);
    expect(leerPesos([{ line_id: 'a', kg: -2 }]).motivos[0]).toMatch(/Peso ilegible/);
    expect(leerPesos([{ kg: 3 }]).motivos[0]).toMatch(/sin su renglón/);
    expect(leerPesos([{ line_id: 'a', kg: 1 }, { line_id: 'a', kg: 2 }]).motivos).toEqual(['Un renglón trae dos pesos']);
    expect(leerPesos({ a: 1 }).motivos).toEqual(['Los pesos no vienen en una forma que se entienda']);
  });
});
