/** `[TK.UI.2]` Si Kepler no contesta, se dice que no se pudo preguntar; no se afirma que la caja está cerrada. Sigue frenando. */
import { motivosParaCobrar, type EstadoParaCobrar } from './ticket-kepler.compuerta';

const con = (caja: Partial<EstadoParaCobrar['caja']>): EstadoParaCobrar => ({
  pedido: { folio: 'PD-2026-02937', estado: 'confirmed', sucursal: '01', revisadoEn: '2026-12-05T20:32:00Z' },
  ligado: null, marcaEnKepler: null, clienteKepler: '10551', vendedorKepler: '1V001',
  caja: { numero: 4, apertura: null, abierta: false, abiertaEl: null, ...caja },
  hoy: '2026-12-05', granelSinPeso: [],
  interruptor: { encendida: true, tope: 1, escritosHoy: 0 }, configuracion: { encendida: true, motivos: [] },
});

describe('[TK.UI.2] Kepler no contestó por la caja', () => {
  it('un solo motivo, y no dice que la caja está cerrada', () => {
    expect(motivosParaCobrar(con({ sinRespuesta: true }))).toEqual(['No se pudo preguntar a Kepler (01) por la caja 4: intenta de nuevo']);
  });
  it('NEGATIVO: aunque trajera una apertura, sin respuesta no se cobra', () => {
    expect(motivosParaCobrar(con({ sinRespuesta: true, apertura: 143, abierta: true, abiertaEl: '2026-12-05' }))).toHaveLength(1);
  });
  it('si contestó y la caja está cerrada, lo dice como antes', () => {
    expect(motivosParaCobrar(con({ sinRespuesta: false }))).toEqual(['La caja 4 no está abierta en Kepler: ábrela y vuelve a intentar']);
  });
});
