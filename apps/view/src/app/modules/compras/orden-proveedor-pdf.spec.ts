import { hayParciales, nombreArchivo, textoDestinos, textoEntregas, textoPorCajaProveedor } from './orden-proveedor-pdf';

/**
 * `[OC.3]` Lo puro del pedido consolidado a proveedor. No se prueba el dibujo del PDF —eso
 * necesita jsPDF y no diría nada— sino las decisiones que cambian lo que el proveedor LEE.
 */
describe('[OC.3] pedido consolidado a proveedor', () => {
  describe('la columna «Falta» sólo aparece si hay algo a medias', () => {
    const f = (cantidad: number, pendiente: number) =>
      ({ sku: 'A', nombre: 'x', cantidad, pendiente, unit_cost: 1, importe: 1, costo_varia: false, destinos: [] });

    it('órdenes abiertas sin recibir: pedido y pendiente son lo mismo → no se duplica la columna', () => {
      expect(hayParciales([f(10, 10), f(4, 4)])).toBe(false);
    });

    it('⭐ con una recibida a medias SÍ aparece: es la única forma de ver qué falta', () => {
      expect(hayParciales([f(10, 10), f(8, 3)])).toBe(true);
    });

    it('acepta el numeric como TEXTO, que es como llega de node-pg', () => {
      // Sin la conversión, '10' !== 10 marcaría parcial SIEMPRE y el papel llevaría una columna
      // de más en todos los pedidos.
      expect(hayParciales([{ ...f(0, 0), cantidad: '10.000', pendiente: '10.000' }])).toBe(false);
      expect(hayParciales([{ ...f(0, 0), cantidad: '10.000', pendiente: '3.000' }])).toBe(true);
    });

    it('no revienta con entrada vacía', () => {
      expect(hayParciales([])).toBe(false);
      expect(hayParciales(undefined as never)).toBe(false);
    });
  });

  describe('destinos', () => {
    it('une los almacenes del renglón', () => {
      expect(textoDestinos(['00', '01'])).toBe('00, 01');
    });

    it('⭐ sin destino dice «—», no una celda en blanco que parezca un olvido', () => {
      expect(textoDestinos([])).toBe('—');
      expect(textoDestinos(null)).toBe('—');
      expect(textoDestinos(['', '  '])).toBe('—');
    });
  });

  describe('entregas esperadas', () => {
    it('lista fecha y almacén, sin repetir', () => {
      expect(textoEntregas([
        { warehouse_code: '00', expected_date: '2026-10-24' },
        { warehouse_code: '01', expected_date: '2026-10-25' },
        { warehouse_code: '00', expected_date: '2026-10-24' },
      ])).toBe('24/10 (00), 25/10 (01)');
    });

    it('⭐ ninguna con fecha lo DICE, no se queda vacío', () => {
      expect(textoEntregas([{ warehouse_code: '00', expected_date: null }])).toBe('sin fecha comprometida');
      expect(textoEntregas([])).toBe('sin fecha comprometida');
    });

    it('ignora las que no tienen fecha pero conserva las que sí', () => {
      expect(textoEntregas([
        { warehouse_code: '00', expected_date: null },
        { warehouse_code: '01', expected_date: '2026-11-03' },
      ])).toBe('03/11 (01)');
    });
  });

  describe('nombre del archivo', () => {
    it('lleva proveedor y fecha, sin acentos', () => {
      const f = nombreArchivo('DULCES MONTAÑÉS', new Date(2026, 9, 19, 14, 30));
      expect(f).toMatch(/^pedido-/);
      expect(f).toMatch(/\.pdf$/);
      expect(f).not.toMatch(/[ÑÉñé]/);
    });
  });
});

describe('[PQ.196.2] textoPorCajaProveedor — la hoja con la que se cuenta al recibir', () => {
  it('el factor con su unidad, cuando las sucursales del pedido coinciden', () => {
    expect(textoPorCajaProveedor({ uxc: 50, uxc_unidad: 'PZA', uxc_varia: false })).toBe('50 pza');
    expect(textoPorCajaProveedor({ uxc: 14, uxc_unidad: 'PAQ', uxc_varia: false })).toBe('14 paq');
    expect(textoPorCajaProveedor({ uxc: 1850, uxc_unidad: 'PZA', uxc_varia: false })).toBe('1,850 pza');
  });

  it('⛔ si las sucursales no dicen lo mismo, «varía»: no se elige una ni se promedia', () => {
    expect(textoPorCajaProveedor({ uxc: null, uxc_unidad: null, uxc_varia: true })).toBe('varía');
    // Gana sobre cualquier factor que viniera: la bandera es la que manda.
    expect(textoPorCajaProveedor({ uxc: 50, uxc_unidad: 'PZA', uxc_varia: true })).toBe('varía');
  });

  it('⛔ lo que no se sabe dice «sin dato», nunca «1» ni una celda en blanco', () => {
    expect(textoPorCajaProveedor({ uxc: null, uxc_unidad: null, uxc_varia: false })).toBe('sin dato');
    expect(textoPorCajaProveedor({ uxc: undefined, uxc_unidad: undefined, uxc_varia: undefined })).toBe('sin dato');
    // Un factor de 1 en Kepler no es una caja de una pieza: es que nadie capturó la caja.
    expect(textoPorCajaProveedor({ uxc: 1, uxc_unidad: 'PZA', uxc_varia: false })).toBe('sin dato');
    expect(textoPorCajaProveedor({ uxc: 0, uxc_unidad: 'PZA', uxc_varia: false })).toBe('sin dato');
    // ⛔ Negativa: ninguna de esas respuestas es la celda vacía, que se leería como un olvido.
    for (const v of [null, undefined, 1, 0]) {
      expect(textoPorCajaProveedor({ uxc: v as never, uxc_unidad: 'PZA', uxc_varia: false })).not.toBe('');
    }
  });

  it('sin unidad en la ficha va el número solo, no «50 undefined»', () => {
    expect(textoPorCajaProveedor({ uxc: 50, uxc_unidad: null, uxc_varia: false })).toBe('50');
  });
});
