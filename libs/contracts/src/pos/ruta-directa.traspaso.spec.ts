import { diaDeRuta, esAjusteDeInventario, type EventoDeRuta } from './ruta-directa';

/** `[RD.CAJA.12]` El traspaso de la sucursal: cuándo es carga, cuándo ajuste de inventario, y con cuál salió la ruta. */
let seq = 0;
const ev = (kind: EventoDeRuta['kind'], payload: Record<string, unknown>): EventoDeRuta =>
  ({ device_id: 'd', seq: ++seq, kind, occurred_at: '2026-12-30T10:00:00-06:00', warehouse_code: '01', actor: 'VENDE21', authorized_by: 'SUPER1', payload: { practica: true, ...payload } });
const carga = () => ev('carga_recibida', { folio: '9', serie: '2', renglones: [{ sku: 'A', producto: 'P A', unidad: 'CJA', embarque: 1, subio: 1 }] });
const venta = () => ev('ticket_cerrado', { ticket_id: 't' + seq, total_con_impuestos: 10, renglones: [] });
const PREVIA = { at: '2026-12-29T17:40:00-06:00', folio: '8', renglones: 70 };
beforeEach(() => { seq = 0; });

describe('[RD.CAJA.12] ¿carga o ajuste de inventario?', () => {
  it('lo dice la nota, con las formas en que se escribió en diciembre de 2026', () => {
    for (const n of ['SOBRANTE DE INVENTARIO RD 502 16-12-2026', 'FALTANTE DE INVENTARIO 502 01/12/2026', 'SOBRANTE DE INVEMTARIO 503', 'sobrante de inventario', 'DIF DEL EMB 5265 SE COBRO 3 PZAS EN LUGAR DE CAJAS']) expect(esAjusteDeInventario(n), n).toBe(true);
  });
  it('una carga normal, un cambio de código o un faltante de pedido no son ajuste; sin nota, tampoco', () => {
    for (const n of ['TRASPASO DE SUC. CANINDO A RD 502', 'TRASPASO SUC A RD 502', 'SE CAMBIO EL COD 17322 POR EL 17233', 'FALTANTE DEL PEDIDO', 'INVENTARIO', '', null, undefined]) expect(esAjusteDeInventario(n), String(n)).toBe(false);
  });
});

describe('[RD.CAJA.12] con qué carga salió', () => {
  it('la que se contó la tarde anterior vale: no se señala, y viaja para enseñarla', () => {
    const d = diaDeRuta([venta()], 'Ruta 21', PREVIA);
    expect(d.por_revisar).toEqual([]); expect(d.carga_previa).toEqual(PREVIA); expect(d.cargas).toEqual([]);
  });
  it('sin ninguna, se señala', () => { expect(diaDeRuta([venta()], 'Ruta 21').por_revisar).toEqual(['Vendió sin recibir carga']); });
  it('la que se cuenta ya de regreso es de mañana: no tapa que hoy salió sin carga', () => {
    expect(diaDeRuta([venta(), carga()], 'Ruta 21').por_revisar).toEqual(['Vendió antes de recibir carga']);
    expect(diaDeRuta([venta(), carga()], 'Ruta 21', PREVIA).por_revisar).toEqual([]);
  });
  it('si carga a media jornada y sigue vendiendo, no se señala', () => { expect(diaDeRuta([venta(), carga(), venta()], 'Ruta 21').por_revisar).toEqual([]); });
  it('un día sin ventas no dice nada de la carga', () => { expect(diaDeRuta([ev('turno_abierto', {})], 'Ruta 21').por_revisar).toEqual([]); });
});
