import type { CajaDeEfectivoHttp, PrestamoHttp } from '@megadulces/contracts';
import {
  centavosDePiezas, cifraDeLaCaja, cuadre, estadoDeLaCaja, veredictoDelConteo, faltaParaDevolver, faltaParaElCheque, faltaParaEntregarEnEfectivo, movimientoEnPalabras,
  sinEfectivo, tieneEfectivo,
} from './caja-de-ahorro-efectivo-formato';

const V = { '1000': 100000, '500': 50000, '200': 20000, '100': 10000, '20m': 2000, '0.5': 50 };
const CAJA: CajaDeEfectivoHttp = {
  saldo: '0', valores: V, ultimoMovimientoEl: null, ultimoArqueo: null, loQueFalta: null, conEfectivo: [], hoy: [], testigos: [],
};
const P = (folio: string, importeMinor = '400000') => ({ folio, importeMinor }) as PrestamoHttp;
const FIRMA = 'data:image/png;base64,AAAA';

describe('[CAH.1.4e] la caja de efectivo, sin red', () => {
  it('cuenta en centavos con los valores del libro; la pieza que el libro no conoce no suma', () => {
    expect(centavosDePiezas({ '500': 3, '20m': 2, '0.5': 1, 'x': 9 }, V)).toBe(154050);
    expect(cuadre(400000, 400000)).toBeNull();
    expect(cuadre(450000, 400000)).toBe('Contaste $4,500.00 y tienen que ser $4,000.00: sobran $500.00.');
    expect(cuadre(350000, 400000)).toContain('faltan $500.00');
  });

  it('un cheque cubre sólo lo que todavía no tiene su efectivo adentro', () => {
    const caja = { ...CAJA, conEfectivo: [{ folio: 'CAH-PR-000002', importeMinor: '400000' }] };
    expect(sinEfectivo([P('CAH-PR-000001'), P('CAH-PR-000002')], caja).map((p) => p.folio)).toEqual(['CAH-PR-000001']);
    expect(tieneEfectivo('CAH-PR-000002', caja)).toBe(true);
    expect(tieneEfectivo('CAH-PR-000001', caja)).toBe(false);
    expect(tieneEfectivo('CAH-PR-000001', null)).toBe(false);
  });

  it('⛔ el cheque: primero lo que le falta a la caja, luego préstamos, cuenta, número y el conteo exacto', () => {
    const ok = { caja: CAJA, folios: ['CAH-PR-000001'], importes: [P('CAH-PR-000001')], cuenta: 'c1', referencia: 'ch 1', contado: 400000 };
    expect(faltaParaElCheque(ok)).toBeNull();
    expect(faltaParaElCheque({ ...ok, caja: { ...CAJA, loQueFalta: 'Arquea la caja de ayer.' } })).toBe('Arquea la caja de ayer.');
    expect(faltaParaElCheque({ ...ok, folios: [], importes: [] })).toBe('Escoge los préstamos que cubre el cheque.');
    expect(faltaParaElCheque({ ...ok, cuenta: null })).toBe('Escoge la cuenta de la empresa del cheque.');
    expect(faltaParaElCheque({ ...ok, referencia: ' 1 ' })).toBe('Escribe el número del cheque.');
    expect(faltaParaElCheque({ ...ok, referencia: 'x'.repeat(41) })).toContain('41 caracteres');
    expect(faltaParaElCheque({ ...ok, contado: 0 })).toBe('Cuenta el efectivo que te dieron por el cheque.');
    expect(faltaParaElCheque({ ...ok, contado: 350000 })).toContain('faltan $500.00');
  });

  it('⛔ en efectivo: motivo, el conteo exacto del préstamo, la firma de quien recibe y la del testigo', () => {
    const ok = {
      motivo: 'No tiene cuenta de nómina', contado: 400000, importeMinor: '400000', firmaDeQuienRecibe: FIRMA, testigo: 'u-sp', firmaDelTestigo: FIRMA,
    };
    expect(faltaParaEntregarEnEfectivo(ok)).toBeNull();
    expect(faltaParaEntregarEnEfectivo({ ...ok, motivo: '  corto  ' })).toBe('Escribe por qué se entrega en efectivo y no por transferencia.');
    expect(faltaParaEntregarEnEfectivo({ ...ok, motivo: 'x'.repeat(301) })).toContain('caben 300');
    expect(faltaParaEntregarEnEfectivo({ ...ok, contado: 0 })).toBe('Cuenta el efectivo que entregas.');
    expect(faltaParaEntregarEnEfectivo({ ...ok, contado: 450000 })).toContain('sobran $500.00');
    expect(faltaParaEntregarEnEfectivo({ ...ok, firmaDeQuienRecibe: null })).toBe('Falta la firma de quien recibe.');
    expect(faltaParaEntregarEnEfectivo({ ...ok, testigo: null })).toBe('Escoge al testigo.');
    expect(faltaParaEntregarEnEfectivo({ ...ok, firmaDelTestigo: null })).toBe('Falta la firma del testigo.');
  });

  it('⛔ lo que regresa al banco dice de qué préstamos es y se cuenta exacto, con la ficha', () => {
    const ok = { folios: ['CAH-PR-000002'], importes: [P('CAH-PR-000002')], cuenta: 'c1', ficha: 'F 77', contado: 400000 };
    expect(faltaParaDevolver(ok)).toBeNull();
    expect(faltaParaDevolver({ ...ok, folios: [], importes: [] })).toBe('Escoge de qué préstamos es el efectivo que regresa.');
    expect(faltaParaDevolver({ ...ok, contado: 0 })).toBe('Cuenta el efectivo que regresa al banco.');
    expect(faltaParaDevolver({ ...ok, contado: 300000 })).toContain('faltan $1,000.00');
    expect(faltaParaDevolver({ ...ok, cuenta: null })).toBe('Escoge la cuenta de la empresa donde se depositó.');
    expect(faltaParaDevolver({ ...ok, ficha: '' })).toBe('Escribe el número de la ficha del depósito.');
  });

  it('cada movimiento de hoy se dice en palabras', () => {
    const m = { el: '2026-12-28T17:00:00.000Z', por: 'tes' };
    expect(movimientoEnPalabras({ ...m, que: 'cheque', referencia: 'CH 1' })).toBe('Entró con el cheque CH 1');
    expect(movimientoEnPalabras({ ...m, que: 'devolucion', referencia: 'F 77' })).toBe('Regresó al banco con la ficha F 77');
    expect(movimientoEnPalabras({ ...m, que: 'entrega', referencia: 'CAH-PR-000001' })).toBe('Se entregó el préstamo CAH-PR-000001');
  });

  it('el estado de la caja: lo que falta primero; luego el efectivo por entregar; en cero, si falta arquearla', () => {
    expect(estadoDeLaCaja({ ...CAJA, loQueFalta: 'Arquea la caja de ayer.' })).toEqual({ texto: 'Arquea la caja de ayer.', tono: 'alarma' });
    expect(estadoDeLaCaja({ ...CAJA, saldo: '800000', conEfectivo: [{ folio: 'a', importeMinor: '400000' }, { folio: 'b', importeMinor: '400000' }] }))
      .toEqual({ texto: 'Hay efectivo de 2 préstamos por entregar: lo que no se entregue hoy regresa al banco.', tono: 'accion' });
    expect(estadoDeLaCaja({ ...CAJA, saldo: '10000' }).tono).toBe('alarma');
    // Recién estrenada: nada que arquear.
    expect(estadoDeLaCaja(CAJA)).toEqual({ texto: 'La caja está en cero.', tono: 'ok' });
    const arq = { el: '2026-12-28T18:00:00.000Z', contado: '0', diferencia: '0', por: 'a', testigo: 'b' };
    expect(estadoDeLaCaja({ ...CAJA, ultimoMovimientoEl: '2026-12-28T17:00:00.000Z', ultimoArqueo: arq }).tono).toBe('ok');
    expect(estadoDeLaCaja({ ...CAJA, ultimoMovimientoEl: '2026-12-28T19:00:00.000Z', ultimoArqueo: arq }).tono).toBe('accion');
    expect(estadoDeLaCaja({ ...CAJA, ultimoMovimientoEl: '2026-12-28T19:00:00.000Z' })).toEqual({ texto: 'La caja está en cero: arquéala para cerrar el día.', tono: 'accion' });
  });

  it('⛔ ningún estado dice cuánto hay adentro (el arqueo es a ciegas), y un arqueo que no cuadró no se pinta en verde', () => {
    const conEf = { ...CAJA, saldo: '400000', conEfectivo: [{ folio: 'a', importeMinor: '400000' }] };
    for (const c of [conEf, { ...CAJA, saldo: '10000' }]) expect(estadoDeLaCaja(c).texto).not.toMatch(/\$/);
    const mal = { el: '2026-12-28T18:00:00.000Z', contado: '10000', diferencia: '-5000', por: 'a', testigo: 'b' };
    expect(estadoDeLaCaja({ ...CAJA, ultimoMovimientoEl: '2026-12-28T17:00:00.000Z', ultimoArqueo: mal }))
      .toEqual({ texto: 'El último arqueo dio faltante de $50.00: quedó abierto un hallazgo en el libro de Finanzas para aclararlo.', tono: 'alarma' });
  });

  it('la tira de cifras sólo lleva la caja cuando pide algo', () => {
    expect(cifraDeLaCaja(null)).toEqual([]);
    expect(cifraDeLaCaja(CAJA)).toEqual([]);
    expect(cifraDeLaCaja({ ...CAJA, saldo: '400000', conEfectivo: [{ folio: 'a', importeMinor: '400000' }] }))
      .toEqual([{ label: 'Caja de efectivo', value: 1, format: 'number', tone: 'warn', sub: 'préstamo con su efectivo adentro' }]);
    expect(cifraDeLaCaja({ ...CAJA, loQueFalta: 'x' })[0].tone).toBe('bad');
  });

  it('el veredicto del conteo va arriba: lo que tiene que ser, si cuadra o cuánto falta', () => {
    expect(veredictoDelConteo(0, 400000)).toEqual({ texto: 'Tienen que ser $4,000.00: cuenta las piezas.', ok: false });
    expect(veredictoDelConteo(400000, 400000)).toEqual({ texto: 'Cuadra: contaste $4,000.00.', ok: true });
    expect(veredictoDelConteo(350000, 400000).ok).toBe(false);
  });
});
