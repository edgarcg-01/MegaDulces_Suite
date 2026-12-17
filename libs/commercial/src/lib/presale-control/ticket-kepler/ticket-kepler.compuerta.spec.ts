/**
 * `[MCP.40.1.4]` La compuerta antes de escribir el ticket. Un estado en orden deja cobrar; cada candado, roto solo,
 * tiene que dar SU motivo (cada uno visto en rojo), y rotos varios, todos a la vez.
 */
import { motivosParaCobrar, type EstadoParaCobrar } from './ticket-kepler.compuerta';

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

type Cambio = (e: EstadoParaCobrar) => void;
const con = (c: Cambio): EstadoParaCobrar => { const e = enOrden(); c(e); return e; };

describe('[MCP.40.1.4] motivosParaCobrar', () => {
  it('con todo en orden, se puede cobrar', () => {
    expect(motivosParaCobrar(enOrden())).toEqual([]);
  });

  const CANDADOS: [string, Cambio, RegExp][] = [
    ['no es preventa', (e) => { e.pedido.folio = 'TK-2026-00001'; }, /no es un pedido de preventa/],
    ['borrador', (e) => { e.pedido.estado = 'draft'; }, /sólo un pedido confirmado se cobra/],
    ['cancelado', (e) => { e.pedido.estado = 'cancelled'; }, /«cancelled»/],
    ['[MCP.64] otra sucursal que nadie abrió', (e) => { e.pedido.sucursal = '04'; e.caja.numero = null; e.interruptor = null; }, /está apagada en la 04: cobra en Kepler como siempre/],
    ['sin revisión terminada', (e) => { e.pedido.revisadoEn = null; }, /revisión del pedido no está terminada/],
    ['ya tiene documento ligado', (e) => { e.ligado = '01UD1004-0004011'; }, /ya tiene el documento de Kepler 01UD1004-0004011 ligado/],
    ['Kepler ya tiene su ticket (marca)', (e) => { e.marcaEnKepler = '01UD1004-0004013'; }, /se liga, no se escribe otro/],
    ['cliente sin clave de Kepler', (e) => { e.clienteKepler = null; }, /esperando alta/],
    ['ruta sin vendedor de Kepler', (e) => { e.vendedorKepler = null; }, /no tiene vendedor de Kepler/],
    ['vendedor que no es de ruta', (e) => { e.vendedorKepler = '00026'; }, /no tiene vendedor de Kepler/],
    ['[MCP.64] encendida sin su caja registrada', (e) => { e.caja.numero = null; }, /La 01 no tiene registrada la caja de su ruta vecinal/],
    ['caja cerrada', (e) => { e.caja.abierta = false; }, /no está abierta en Kepler: ábrela/],
    ['apertura de otro día (755 de 755 tickets caen en la del mismo día)', (e) => { e.caja.abiertaEl = '2026-12-04'; }, /apertura 143 del 2026-12-04: haz su corte y abre la de hoy/],
    ['granel sin peso real', (e) => { e.granelSinPeso = ['17067']; }, /Falta el peso real de 17067/],
    ['interruptor apagado', (e) => { e.interruptor = { encendida: false, tope: 1, escritosHoy: 0 }; }, /está apagada en la 01/],
    ['sin renglón de interruptor', (e) => { e.interruptor = null; }, /está apagada en la 01/],
    ['tope del día alcanzado', (e) => { e.interruptor = { encendida: true, tope: 1, escritosHoy: 1 }; }, /es el tope del día/],
    ['proceso apagado (variable o conexión)', (e) => { e.configuracion = { encendida: false, motivos: ['KEPLER_TICKET_PREVENTA_ESCRITURA no está «encendida»'] }; }, /KEPLER_TICKET_PREVENTA_ESCRITURA/],
  ];

  it.each(CANDADOS)('candado: %s', (_n, cambio, motivo) => {
    const m = motivosParaCobrar(con(cambio));
    expect(m.join(' | ')).toMatch(motivo);
  });

  it('sin tope (null) no limita los tickets del día', () => {
    expect(motivosParaCobrar(con((e) => { e.interruptor = { encendida: true, tope: null, escritosHoy: 40 }; }))).toEqual([]);
  });

  it('rotos varios, los dice todos', () => {
    const m = motivosParaCobrar(con((e) => { e.pedido.revisadoEn = null; e.caja.abierta = false; e.granelSinPeso = ['17067']; }));
    expect(m).toHaveLength(3);
  });
});
