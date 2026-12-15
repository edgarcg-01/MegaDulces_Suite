import { doblesQueSiguenAbiertos } from './cancelar-duplicado';
import type { CobroDobleTerminal, DepositoLeido } from './depositos-terminal.query';

/**
 * `[CB.103.9]` El aviso de cobros dobles no repite lo que la misma pasada acaba de cancelar. Pura; importes de
 * mentira con la FORMA medida en la 05 el 2026-12-12 (cada doble del pareo lista los dos cobros rotulados del día).
 */
const dep = (id: string, importe: number): DepositoLeido => ({ id, cuenta: 'BBVA 9001', fecha: '2026-12-01', importe } as unknown as DepositoLeido);
const T = (folio: string, importe: number, sucursal = '05') => ({ sucursal, folio, importe });
const doble = (folioSuite: string, importe: number, cobrosTienda: ReturnType<typeof T>[], sucursal = '05'): CobroDobleTerminal =>
  ({ deposito: dep(`L${folioSuite}`, importe), sucursal, diaVenta: '2026-11-29', folioSuite, cobrosTienda, regla: 'rotulo_en_el_corte' });
const ambos = [T('0000411', 111.11), T('0000412', 222.22)];

describe('[CB.103.9] doblesQueSiguenAbiertos', () => {
  it('CONTROL: los dos dobles del pareo se cancelaron → ninguno sigue abierto, aunque cada uno liste dos cobros', () => {
    const dobles = [doble('0000371', 111.11, ambos), doble('0000373', 222.22, ambos)];
    const resueltos = [{ sucursal: '05', folioSuite: '0000371', folioTienda: '0000411' }, { sucursal: '05', folioSuite: '0000373', folioTienda: '0000412' }];
    expect(doblesQueSiguenAbiertos(dobles, resueltos)).toEqual([]);
  });

  it('⛔ sin nada resuelto, todos siguen abiertos', () => {
    const dobles = [doble('0000371', 111.11, ambos), doble('0000373', 222.22, ambos)];
    expect(doblesQueSiguenAbiertos(dobles, [])).toHaveLength(2);
  });

  it('⛔ sólo se quita el doble resuelto: el otro, que fue a una persona, sigue', () => {
    const dobles = [doble('0000371', 111.11, ambos), doble('0000373', 222.25, ambos)];
    const r = doblesQueSiguenAbiertos(dobles, [{ sucursal: '05', folioSuite: '0000371', folioTienda: '0000411' }]);
    expect(r.map((x) => x.folioSuite)).toEqual(['0000373']);
  });

  it('⛔ el mismo folio de la Suite en OTRA sucursal no cuenta como resuelto', () => {
    const r = doblesQueSiguenAbiertos([doble('0000371', 111.11, [T('0000411', 111.11, '02')], '02')], [{ sucursal: '05', folioSuite: '0000371', folioTienda: '0000411' }]);
    expect(r).toHaveLength(1);
  });

  it('el caso de siempre: un doble con un solo cobro de la tienda, cancelado por ese cobro, se quita', () => {
    const r = doblesQueSiguenAbiertos([doble('0000900', 1000, [T('0000700', 1000)])], [{ sucursal: '05', folioSuite: '0000900', folioTienda: '0000700' }]);
    expect(r).toEqual([]);
  });
});
