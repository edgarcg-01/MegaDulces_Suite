import {
  folioDelPago, gastosDelRenglon, llaveGasto, llavePago, porGasto, porPago, totalAplicado,
  type AplicacionPagoGasto,
} from './pago-salda-gasto';

/**
 * `[CG.146]` — La liga entre el libro de Caja General y el gasto. Los casos vienen de prod
 * (2026-12-04): `CG-2026-01230` por $1,292.63 salda TRES gastos, y los pagos de mercancía no
 * saldan ninguno.
 */
const ap = (pago: string, gasto: string, aplicado: number, sucursal = '00', fecha = '2026-12-02'): AplicacionPagoGasto =>
  ({ sucursal, pago_folio: pago, gasto_folio: gasto, aplicado, fecha_aplicacion: fecha });

describe('pago-salda-gasto', () => {
  describe('folioDelPago', () => {
    it('saca el folio de la llave completa de un pago', () => {
      expect(folioDelPago('00|X-D-26|0024870|0011')).toBe('0024870');
      expect(folioDelPago('03|X-D-26|0000577|4166')).toBe('0000577');
      expect(folioDelPago('  00|X-D-26|0001298|0011  ')).toBe('0001298');
    });

    /**
     * ⛔ La prueba NEGATIVA, que es la que da valor a la positiva: el libro guarda otras llaves
     * con la misma pinta. Si cualquiera de éstas devolviera «la tercera parte», saldría un folio
     * que no es de un pago, no casaría con nada, y la pantalla diría «no se pagó» sobre un gasto
     * que sí se pagó.
     */
    it('⛔ devuelve null para lo que NO es un pago', () => {
      expect(folioDelPago('00|XA1001|0009870')).toBeNull();        // la cola [CG.145]
      expect(folioDelPago('01|U-A-5|0000123|0011')).toBeNull();    // un cobro
      expect(folioDelPago('00|X-D-60|0000009|0011')).toBeNull();   // otro egreso
      expect(folioDelPago('00|X-D-26|0024870')).toBeNull();        // sin la cuenta: forma incompleta
      expect(folioDelPago('X-D-26|0024870|0011')).toBeNull();      // sin la sucursal
      expect(folioDelPago('')).toBeNull();
      expect(folioDelPago(null)).toBeNull();
      expect(folioDelPago(undefined)).toBeNull();
    });
  });

  it('⭐ porPago agrupa y ordena del que más explica el renglón al que menos', () => {
    // El caso real: CG-2026-01230, $1,292.63, tres gastos.
    const i = porPago([ap('0001230', '0000299', 20), ap('0001230', '0000312', 201), ap('0001230', '0000313', 1071.63)]);
    const g = i.get(llavePago('00', '0001230'));
    expect(g?.map((x) => x.gasto_folio)).toEqual(['0000313', '0000312', '0000299']);
    // ⭐ Y la suma cuadra con el renglón del libro, al centavo.
    expect(totalAplicado(g ?? [])).toBe(1292.63);
  });

  it('porGasto agrupa al revés y ordena por fecha (un gasto puede pagarse a plazos)', () => {
    const i = porGasto([
      ap('0002000', '0010043', 100000, '00', '2026-12-03'),
      ap('0001900', '0010043', 51892, '00', '2026-12-01'),
    ]);
    const g = i.get(llaveGasto('00', '0010043'));
    expect(g?.map((x) => x.pago_folio)).toEqual(['0001900', '0002000']);
    expect(totalAplicado(g ?? [])).toBe(151892);
  });

  it('la llave separa sucursales: el mismo folio en dos plazas no se mezcla', () => {
    const i = porPago([ap('0000100', '0000001', 500, '06'), ap('0000100', '0000002', 700, '08')]);
    expect(i.get(llavePago('06', '0000100'))?.[0].gasto_folio).toBe('0000001');
    expect(i.get(llavePago('08', '0000100'))?.[0].gasto_folio).toBe('0000002');
  });

  describe('gastosDelRenglon', () => {
    const indice = porPago([ap('0024870', '0009870', 13750)]);

    it('un pago con su gasto devuelve la lista', () => {
      const r = gastosDelRenglon({ sucursal: '00', origen_ref: '00|X-D-26|0024870|0011' }, indice);
      expect(r?.map((x) => x.gasto_folio)).toEqual(['0009870']);
    });

    /**
     * ⛔ Las DOS respuestas vacías son distintas y no se pueden pintar igual: una dice «este pago
     * no saldó ningún gasto» (es un pago a proveedor de mercancía: PAPAS JOAQUIN) y la otra dice
     * «esto ni siquiera es un pago» (un cobro, un depósito).
     */
    it('⛔ lista vacía = pago sin gasto · null = no es un pago', () => {
      expect(gastosDelRenglon({ sucursal: '00', origen_ref: '00|X-D-26|0099999|0011' }, indice)).toEqual([]);
      expect(gastosDelRenglon({ sucursal: '00', origen_ref: '00|U-A-5|0000123|0011' }, indice)).toBeNull();
      expect(gastosDelRenglon({ sucursal: '00', origen_ref: null }, indice)).toBeNull();
    });
  });

  it('totalAplicado redondea a centavos y aguanta lo que viene vacío', () => {
    expect(totalAplicado([])).toBe(0);
    expect(totalAplicado([ap('1', 'a', 0.1), ap('1', 'b', 0.2)])).toBe(0.3);
  });
});
