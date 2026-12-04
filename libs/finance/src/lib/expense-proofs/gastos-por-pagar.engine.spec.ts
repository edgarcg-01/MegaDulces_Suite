/**
 * `[PGP.251]` Pruebas del motor de la cola «gasto aplicado, sin pago».
 *
 * Cada regla con su **control negativo**: una compuerta sin prueba negativa es una intención.
 */
import { armarCola, diasEntre, mediana, pagable, type EntradaCola, type GastoCrudo } from './gastos-por-pagar.engine';

const GASTO = (p: Partial<GastoCrudo> = {}): GastoCrudo => ({
  sucursal: '04', folio: '0000139', fecha: '2026-12-01', importe: 220, iva: 0,
  acreedor_clave: 'GG004', acreedor: 'GASTOS GENERALES CAJA CHICA', solicitud_folio: '0000167', ...p,
});

const ENTRADA = (p: Partial<EntradaCola> = {}): EntradaCola => ({
  dias: 90, desde: '2026-09-05', hasta: '2026-12-04', hoy: '2026-12-04',
  gastos: [GASTO()], saldados: [], historial: [], escrituraEncendida: [], sucursalesConocidas: ['04', '05'], ...p,
});

describe('[PGP.251] la cola de gastos sin pago', () => {
  it('un gasto sin saldador entra; uno saldado NO entra (control negativo)', () => {
    expect(armarCola(ENTRADA()).gastos).toHaveLength(1);
    const saldado = armarCola(ENTRADA({ saldados: [{ sucursal: '04', folio: '0000139', fecha_pago: '2026-12-03' }] }));
    expect(saldado.gastos).toHaveLength(0);
    expect(saldado.total).toBe(0);
  });

  it('el saldador de OTRA sucursal con el mismo folio no lo saca: la llave es sucursal + folio', () => {
    const r = armarCola(ENTRADA({ saldados: [{ sucursal: '05', folio: '0000139', fecha_pago: '2026-12-03' }] }));
    expect(r.gastos).toHaveLength(1);
  });

  it('lo más viejo va primero', () => {
    const r = armarCola(ENTRADA({
      gastos: [GASTO({ folio: 'B', fecha: '2026-12-02' }), GASTO({ folio: 'A', fecha: '2026-10-01' })],
    }));
    expect(r.gastos.map((g) => g.folio)).toEqual(['A', 'B']);
    expect(r.gastos[0].dias).toBe(64);
  });

  it('el total del encabezado es la suma de sus renglones, al centavo', () => {
    const r = armarCola(ENTRADA({
      gastos: [GASTO({ folio: 'A', importe: 30.55 }), GASTO({ folio: 'B', importe: 220.1 }), GASTO({ folio: 'C', importe: 0.01 })],
    }));
    expect(r.total).toBe(250.66);
    expect(r.gastos.reduce((a, g) => a + g.importe, 0)).toBeCloseTo(r.total, 2);
  });

  it('el origen distingue el vale de la Suite del gasto tecleado sólo en Kepler', () => {
    expect(armarCola(ENTRADA()).gastos[0].origen).toBe('vale_de_la_suite');
    expect(armarCola(ENTRADA({ gastos: [GASTO({ solicitud_folio: null })] })).gastos[0].origen).toBe('solo_kepler');
  });

  describe('¿la Suite puede escribir el pago? — nunca por el nombre, siempre por el historial', () => {
    it('acreedor 100 % de efectivo y dial encendido → sí', () => {
      expect(pagable({ pagos: 11, efectivo: 11 }, '04', ['04'])).toBe('si');
    });

    it('el MISMO acreedor con el dial apagado → apagada (control negativo del dial)', () => {
      expect(pagable({ pagos: 11, efectivo: 11 }, '04', [])).toBe('apagada');
      expect(pagable({ pagos: 11, efectivo: 11 }, '04', ['05'])).toBe('apagada');
    });

    it('un solo pago por banco lo descalifica: mezclar no es «de efectivo»', () => {
      expect(pagable({ pagos: 11, efectivo: 10 }, '04', ['04'])).toBe('no_es_de_efectivo');
    });

    it('con menos de 5 pagos se DECLARA sin historial, no se adivina', () => {
      expect(pagable({ pagos: 4, efectivo: 4 }, '04', ['04'])).toBe('sin_historial');
      expect(pagable(undefined, '04', ['04'])).toBe('sin_historial');
    });

    it('el historial de otra sucursal no sirve: la llave lleva la sucursal', () => {
      const r = armarCola(ENTRADA({
        historial: [{ sucursal: '05', acreedor_clave: 'GG004', pagos: 20, efectivo: 20 }], escrituraEncendida: ['04'],
      }));
      expect(r.gastos[0].pagable).toBe('sin_historial');
    });
  });

  describe('«tarde» se mide contra la propia sucursal', () => {
    const PAGADOS = [
      { sucursal: '04', folio: 'P1', fecha_pago: '2026-11-04' },
      { sucursal: '04', folio: 'P2', fecha_pago: '2026-11-05' },
      { sucursal: '04', folio: 'P3', fecha_pago: '2026-11-07' },
    ];
    const GASTOS_PAGADOS = [
      GASTO({ folio: 'P1', fecha: '2026-11-01' }), // 3 días
      GASTO({ folio: 'P2', fecha: '2026-11-01' }), // 4
      GASTO({ folio: 'P3', fecha: '2026-11-01' }), // 6
    ];

    it('la mediana sale de los pagos de esa sucursal y marca lo que la rebasa', () => {
      const r = armarCola(ENTRADA({
        gastos: [...GASTOS_PAGADOS, GASTO({ folio: 'X', fecha: '2026-11-28' })], saldados: PAGADOS,
      }));
      expect(r.ritmo.find((x) => x.sucursal === '04')?.mediana_dias).toBe(4);
      expect(r.gastos.find((g) => g.folio === 'X')?.tarde).toBe(true);
    });

    it('control negativo: un gasto más joven que la mediana NO va tarde', () => {
      const r = armarCola(ENTRADA({
        gastos: [...GASTOS_PAGADOS, GASTO({ folio: 'Y', fecha: '2026-12-03' })], saldados: PAGADOS, hoy: '2026-12-04',
      }));
      expect(r.gastos.find((g) => g.folio === 'Y')?.tarde).toBe(false);
    });

    it('sin pagos medibles no hay rasero: mediana null y nada va «tarde»', () => {
      const r = armarCola(ENTRADA({ gastos: [GASTO({ fecha: '2026-09-10' })] }));
      expect(r.ritmo[0].mediana_dias).toBeNull();
      expect(r.ritmo[0].pagados).toBe(0);
      expect(r.gastos[0].tarde).toBe(false);
    });

    it('un pago fechado ANTES de su gasto no cuenta como demora cero', () => {
      const r = armarCola(ENTRADA({
        gastos: [GASTO({ folio: 'P1', fecha: '2026-11-10' })],
        saldados: [{ sucursal: '04', folio: 'P1', fecha_pago: '2026-11-01' }],
      }));
      expect(r.ritmo[0].pagados).toBe(0);
      expect(r.ritmo[0].mediana_dias).toBeNull();
    });
  });

  it('el universo declara lo que se miró y lo que no tuvo gastos', () => {
    const r = armarCola(ENTRADA({ sucursalesConocidas: ['04', '05', '06'] }));
    expect(r.universo.gastos_vivos).toBe(1);
    expect(r.universo.sucursales).toEqual(['04']);
    expect(r.universo.sin_gastos).toEqual(['05', '06']);
  });

  it('el ritmo suma el monto pendiente de cada sucursal', () => {
    const r = armarCola(ENTRADA({
      gastos: [GASTO({ importe: 100 }), GASTO({ folio: 'Z', sucursal: '05', importe: 50 })],
      sucursalesConocidas: ['04', '05'],
    }));
    expect(r.ritmo.find((x) => x.sucursal === '04')?.monto_pendiente).toBe(100);
    expect(r.ritmo.find((x) => x.sucursal === '05')?.monto_pendiente).toBe(50);
  });

  describe('auxiliares', () => {
    it('diasEntre cuenta días calendario', () => {
      expect(diasEntre('2026-12-01', '2026-12-04')).toBe(3);
      expect(diasEntre('2026-12-04', '2026-12-01')).toBe(-3);
      expect(diasEntre('2026-02-28', '2026-03-01')).toBe(1); // 2026 no es bisiesto
    });

    it('mediana: null con lista vacía, promedio de los dos de en medio si son pares', () => {
      expect(mediana([])).toBeNull();
      expect(mediana([5])).toBe(5);
      expect(mediana([3, 4, 6])).toBe(4);
      expect(mediana([3, 4, 5, 6])).toBe(5); // (4+5)/2 = 4.5 → 5
    });
  });
});
