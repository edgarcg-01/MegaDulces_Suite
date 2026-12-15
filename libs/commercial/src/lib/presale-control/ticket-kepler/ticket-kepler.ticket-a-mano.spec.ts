/**
 * `[TK.UI.1]` La compuerta no deja cobrar un pedido que la cajera ya cobró a mano en Kepler: si el cliente tiene un ticket
 * en la caja de la ruta, sin la marca de la Suite y sin ligar a otro pedido, se dice cuál es y no se escribe otro.
 * (Auditoría del 2026-12-07: mientras la cajera siga tecleando, 255 de 265 pedidos revisados estaban en ese caso.)
 */
import { motivoTicketAMano, motivosParaCobrar, type EstadoParaCobrar } from './ticket-kepler.compuerta';

const enOrden = (): EstadoParaCobrar => ({
  pedido: { folio: 'PD-2026-02937', estado: 'confirmed', sucursal: '01', revisadoEn: '2026-12-05T20:32:00Z' },
  ligado: null,
  marcaEnKepler: null,
  clienteKepler: '10551',
  vendedorKepler: '1V001',
  caja: { numero: 4, apertura: 143, abierta: true, abiertaEl: '2026-12-05' },
  hoy: '2026-12-05',
  granelSinPeso: [],
  interruptor: { encendida: true, tope: 1, escritosHoy: 0 },
  configuracion: { encendida: true, motivos: [] },
});
const T1 = { folioDigital: '01UD1004-0004206', fecha: '2026-12-05', total: 82.66 };
const T2 = { folioDigital: '01UD1004-0004199', fecha: '2026-12-04', total: 1250 };

describe('[TK.UI.1] cobrar en Kepler no escribe un segundo ticket a lo cobrado a mano', () => {
  it('⭐ con un ticket a mano del cliente, no se puede cobrar y se dice cuál (folio, día y total)', () => {
    const m = motivosParaCobrar({ ...enOrden(), ticketsAMano: [T1] });
    expect(m).toHaveLength(1);
    expect(m[0]).toContain('Kepler ya tiene un ticket de este cliente en la caja de la ruta, capturado a mano');
    expect(m[0]).toContain('01UD1004-0004206 del 2026-12-05 por $82.66');
    expect(m[0]).toContain('lígalo en Pedidos › Preventa; la Suite no escribe otro');
  });

  it('con dos, los nombra a los dos', () => {
    const m = motivoTicketAMano([T1, T2]) ?? '';
    expect(m).toContain('Kepler ya tiene 2 tickets de este cliente');
    expect(m).toContain('01UD1004-0004206');
    expect(m).toContain('01UD1004-0004199 del 2026-12-04 por $1,250.00');
  });

  it('NEGATIVO: sin tickets a mano (lista vacía o no preguntado) la compuerta sigue abierta', () => {
    expect(motivosParaCobrar({ ...enOrden(), ticketsAMano: [] })).toEqual([]);
    expect(motivosParaCobrar(enOrden())).toEqual([]);
    expect(motivoTicketAMano([])).toBeNull();
  });
});
