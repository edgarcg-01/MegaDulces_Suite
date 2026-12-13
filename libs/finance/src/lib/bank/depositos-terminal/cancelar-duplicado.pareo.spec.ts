import { duplicadosQueSeCancelan } from './cancelar-duplicado';
import type { CobroDobleTerminal, CorteLeido, DepositoLeido } from './depositos-terminal.query';
import type { TurnoArqueo } from './detector';

/**
 * `[CB.103.8]` El pareo al centavo de los cobros rotulados. Puras; importes inventados con la FORMA medida en la 05 el
 * 2026-12-12: dos depósitos de la Suite, dos cobros de la tienda rotulados «tarjeta» en el mismo día, y cada doble del
 * vigía lista los dos.
 */

const dep = (id: string, importe: number): DepositoLeido => ({ id, cuenta: 'BBVA 9001', fecha: '2026-12-01', importe, clase: 'DEBITO', terminal: 'T1', movimiento: null } as unknown as DepositoLeido);
const turnos: TurnoArqueo[] = [{ sucursal: '05', dia: '2026-11-29', caja: '1', folio: '10', tarjeta: 0, cerrado: true }];
const cortes: CorteLeido[] = [{ sucursal: '05', folio: '0000300', referencia: 'Caja 1-10', importe: 1, estatus: 'N', aplicaciones: [] }];
const h = { turnos, cortes };
const T = (folio: string, importe: number, sucursal = '05') => ({ sucursal, folio, importe });
const doble = (folioSuite: string, importe: number, cobrosTienda: ReturnType<typeof T>[], regla: CobroDobleTerminal['regla'] = 'rotulo_en_el_corte'): CobroDobleTerminal =>
  ({ deposito: dep(`L${folioSuite}`, importe), sucursal: '05', diaVenta: '2026-11-29', folioSuite, cobrosTienda, regla });

const ambos = [T('0000411', 111.11), T('0000412', 222.22)];

describe('[CB.103.8] duplicadosQueSeCancelan: el pareo al centavo de los rotulados', () => {
  it('CONTROL: dos depósitos de la Suite y dos cobros de la tienda, cada uno al centavo de uno → se cancelan los dos', () => {
    const r = duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.11, ambos), doble('0000373', 222.22, ambos)] }, h);
    expect(r.aMano).toEqual([]);
    expect(r.cancelar.map((c) => [c.folioSuite, c.folioTienda])).toEqual([['0000371', '0000411'], ['0000373', '0000412']]);
    expect(r.cancelar[0]).toMatchObject({ sucursal: '05', diaVenta: '2026-11-29', cortesDelDia: ['0000300'], deposito: { id: 'L0000371', importe: 111.11 } });
  });

  it('⛔ un centavo de diferencia no parea → a una persona', () => {
    const r = duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.12, ambos), doble('0000373', 222.22, ambos)] }, h);
    expect(r.cancelar.map((c) => c.folioTienda)).toEqual(['0000412']);
    expect(r.aMano.map((x) => x.folioSuite)).toEqual(['0000371']);
  });

  it('⛔ dos depósitos de la Suite por lo mismo: el cobro de la tienda parea con los dos → ninguno se cancela', () => {
    const r = duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.11, ambos), doble('0000372', 111.11, ambos)] }, h);
    expect(r.cancelar).toEqual([]);
    expect(r.aMano).toHaveLength(2);
  });

  it('⛔ dos cobros de la tienda por lo mismo que un depósito → no se sabe cuál, a una persona', () => {
    const r = duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.11, [T('0000411', 111.11), T('0000413', 111.11)])] }, h);
    expect(r.cancelar).toEqual([]);
  });

  it('⛔ un cobro de otra sucursal, o la regla sumado, no se parea', () => {
    expect(duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.11, [T('0000411', 111.11, '02')])] }, h).cancelar).toEqual([]);
    expect(duplicadosQueSeCancelan({ dobles: [doble('0000371', 111.11, [T('0000411', 111.11)], 'sumado')] }, h).cancelar).toEqual([]);
  });

  it('el caso de la 02: un cobro de la tienda contra tres depósitos de la Suite, ninguno al centavo → a una persona', () => {
    const tres = [T('0000461', 600)];
    const r = duplicadosQueSeCancelan({ dobles: [doble('0000448', 100, tres), doble('0000449', 200, tres), doble('0000450', 300, tres)] }, h);
    expect(r.cancelar).toEqual([]);
    expect(r.aMano).toHaveLength(3);
  });
});
