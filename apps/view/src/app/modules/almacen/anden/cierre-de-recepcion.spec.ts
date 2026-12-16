import type { CierreDeLaOcResponse, CierreHecho } from '@megadulces/contracts';
import { cantidadConUnidad, nombreDelRenglon, planDelCierre, textoDelCierre, textoDelVale } from './cierre-de-recepcion';

const cierre = (c: Partial<CierreHecho>): CierreHecho => ({
  estado: 'a_mano', nota: null, cerrada_por: 'ana', cerrada_at: '2026-12-16T18:00:00.000Z', vale_folio: null, orden_folio: null, ...c,
});

const vista = (v: Partial<CierreDeLaOcResponse>): CierreDeLaOcResponse => ({
  sucursal: '01', folio: '700', cierre: null, escribe_la_suite: false, vale: { folio: '900', estado: 'N' }, vales: 1,
  renglones: [{ sku: 'A1', nombre: 'Paleta', recibido: 30, unidad_base: 'PZA', en_vale: 30, unidad_vale: 'PZA', cuadra: true }],
  diferencias: [], caducidad_mas_proxima: null, ...v,
});

describe('[PQ.112.6] La pantalla del cierre de la recepción', () => {
  it('cada estado del cierre dice qué pasa con la orden de entrada', () => {
    expect(textoDelCierre(cierre({ estado: 'escrito', orden_folio: '0001234' }))).toBe('Orden de entrada 0001234 en Kepler.');
    expect(textoDelCierre(cierre({ estado: 'pendiente' }))).toBe('La orden de entrada se escribe sola en Kepler.');
    expect(textoDelCierre(cierre({ estado: 'en_duda' }))).toBe('Se revisa si la orden de entrada quedó en Kepler.');
    for (const estado of ['a_mano', 'apagado', 'rechazado'] as const) {
      expect(textoDelCierre(cierre({ estado }))).toBe('Recepción captura la orden de entrada en Kepler.');
    }
  });

  it('con la escritura apagada, Recepción captura; encendida y cuadrando, se escribe sola', () => {
    expect(planDelCierre(vista({}))).toEqual({ consecuencia: 'Recepción captura la orden de entrada en Kepler.', boton: 'Cerrar recepción', conDiferencias: false, sePuede: true });
    expect(planDelCierre(vista({ escribe_la_suite: true })).consecuencia).toBe('La orden de entrada se escribe sola en Kepler.');
  });

  it('con diferencias contra el vale, el botón lo dice y la Suite no escribe', () => {
    const p = planDelCierre(vista({ escribe_la_suite: true, diferencias: ['A1: el vale trae 31 PZA y se recibieron 30'] }));
    expect(p.boton).toBe('Cerrar con diferencias');
    expect(p.conDiferencias).toBe(true);
    expect(p.consecuencia).toBe('Recepción captura la orden de entrada en Kepler.');
  });

  it('sin vale todavía, encendida, se cierra y la orden se escribe sola cuando llegue el vale', () => {
    expect(planDelCierre(vista({ escribe_la_suite: true, vale: null, vales: 0 })).consecuencia).toBe('La orden de entrada se escribe sola en Kepler.');
  });

  it('con dos vales abiertos (ninguno elegido) tampoco escribe la Suite', () => {
    const p = planDelCierre(vista({ escribe_la_suite: true, vale: null, vales: 2, diferencias: ['La OC tiene 2 vales abiertos (900, 901): la Suite no elige, se captura a mano'] }));
    expect([p.boton, p.consecuencia]).toEqual(['Cerrar con diferencias', 'Recepción captura la orden de entrada en Kepler.']);
  });

  it('sin nada recibido no se puede cerrar (sólo renglones del vale en cero)', () => {
    expect(planDelCierre(vista({ renglones: [{ sku: 'A1', nombre: null, recibido: 0, unidad_base: 'PZA', en_vale: 5, unidad_vale: 'PZA', cuadra: false }] })).sePuede).toBe(false);
  });

  it('las cantidades llevan su unidad, y el vale dice si no trae el producto', () => {
    expect(cantidadConUnidad(30, 'PZA')).toBe('30 piezas');
    expect(cantidadConUnidad(1, 'pza')).toBe('1 pieza');
    expect(cantidadConUnidad(12.5, 'KG')).toBe('12.5 kg');
    expect(cantidadConUnidad(1250, 'PZA')).toBe('1,250 piezas');
    const r = { sku: 'A1', nombre: null, recibido: 3, unidad_base: 'PZA', en_vale: null, unidad_vale: null, cuadra: false };
    expect(textoDelVale(r, true)).toBe('No viene en el vale');
    expect(textoDelVale(r, false)).toBe('Sin vale');
    expect(textoDelVale({ ...r, en_vale: 31, unidad_vale: 'PZA' }, true)).toBe('Vale: 31 piezas');
  });

  it('un renglón del vale sin nombre toma el de la OC, y el SKU sólo si tampoco está ahí', () => {
    const productos = [{ sku: ' a1 ', nombre: 'CHICHARRON 190GR' }, { sku: 'B2', nombre: null }];
    expect(nombreDelRenglon({ sku: 'A1', nombre: null }, productos)).toBe('CHICHARRON 190GR');
    expect(nombreDelRenglon({ sku: 'A1', nombre: 'DEL SERVIDOR' }, productos)).toBe('DEL SERVIDOR');
    expect(nombreDelRenglon({ sku: 'B2', nombre: null }, productos)).toBe('B2');
    expect(nombreDelRenglon({ sku: 'Z9', nombre: null }, productos)).toBe('Z9');
  });
});
