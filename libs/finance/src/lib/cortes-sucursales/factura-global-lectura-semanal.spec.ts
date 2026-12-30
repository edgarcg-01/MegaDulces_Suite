import {
  armarCajas, armarDias, diasDeLaSemana, lecturasPorPeriodo, periodicidadEn, periodoDelDia, ticketFacturaGlobal, tocaElRango,
  type GlobalCruda, type HechosFacturaGlobal, type HechosTicketFacturaGlobal, type PorPeriodo, type VigenciaPeriodicidad,
} from './factura-global';

/**
 * `[CSU.GL.6.3]` R6c — **La pestaña lee por periodo** (anexo TF §8i). En una sucursal semanal, la semana va en un solo renglón:
 * leída completa, con su global contra todos sus tickets, y «semana abierta» mientras no cierra. Las diarias, como siempre.
 * Cifras inventadas; las fechas son las del piloto de D20 (Yurécuaro, semanal desde el lunes 4 de enero de 2027).
 */
const PILOTO: VigenciaPeriodicidad[] = [{ sucursal: '04', valid_from: '2027-01-04', periodicity: 'semanal' }];
const corte = (fecha: string): string => JSON.stringify([{ fecha, apertura: '25', folios: 1, folio: '0000098' }]);
const h = (fecha: string, p: Partial<HechosFacturaGlobal> = {}): HechosFacturaGlobal => ({
  sucursal: '04', fecha, caja: 1, apertura: '25', facturado: false, devuelto: false, globales: [], tickets: 1, total: '100.00',
  cubierto: '0', tomado: '0', exceso: '0', falta: '100.00', cierres: corte(fecha), ...p,
});
const tomado = (fecha: string, p: Partial<HechosFacturaGlobal> = {}) => h(fecha, { globales: ['0000400'], tomado: p.total ?? '100.00', falta: '0', ...p });
const global = (fecha: string, total: string, p: Partial<GlobalCruda> = {}): GlobalCruda => ({
  sucursal: '04', folio: '0000400', fecha, total, capturada: '2027-01-11', hora: '09:10', usuario: '07', uuid: 'U-4', total_cfdi: null, con_tickets: true, ...p,
});
const por = (hoy: string, v = PILOTO): PorPeriodo => ({ periodo: (s, f) => periodoDelDia(v, s, f), hoy });
const SEMANA = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];

describe('[CSU.GL.6.3] la periodicidad de cada día, con su vigencia', () => {
  it('sin renglón es diaria; con renglón, desde el lunes de su vigencia, y hasta que otro la cambie', () => {
    expect(periodicidadEn([], '04', '2027-01-06')).toBe('diaria');
    expect(periodicidadEn(PILOTO, '04', '2027-01-03')).toBe('diaria');
    expect(periodicidadEn(PILOTO, '04', '2027-01-04')).toBe('semanal');
    expect(periodicidadEn(PILOTO, '01', '2027-01-06')).toBe('diaria');
    const regresa = [...PILOTO, { sucursal: '04', valid_from: '2027-02-01', periodicity: 'diaria' }];
    expect(periodicidadEn(regresa, '04', '2027-01-31')).toBe('semanal');
    expect(periodicidadEn(regresa, '04', '2027-02-03')).toBe('diaria');
  });
  it('el periodo de un día semanal es su semana cortada al fin de mes; el de uno diario, el día', () => {
    expect(periodoDelDia(PILOTO, '04', '2027-01-06')).toEqual({ desde: '2027-01-04', hasta: '2027-01-10', periodicidad: 'semanal' });
    expect(periodoDelDia(PILOTO, '04', '2027-03-30')).toEqual({ desde: '2027-03-29', hasta: '2027-03-31', periodicidad: 'semanal' });
    expect(periodoDelDia(PILOTO, '04', '2027-04-02')).toEqual({ desde: '2027-04-01', hasta: '2027-04-04', periodicidad: 'semanal' });
    expect(periodoDelDia(PILOTO, '01', '2027-01-06')).toEqual({ desde: '2027-01-06', hasta: '2027-01-06', periodicidad: 'diaria' });
  });
});

describe('[CSU.GL.6.3] qué se lee para un rango', () => {
  it('la semanal, cada semana que toca el rango completa hasta ayer; las diarias, el rango, juntas', () => {
    expect(lecturasPorPeriodo(['01', '04', '05'], '2027-01-06', '2027-01-12', PILOTO, '2027-01-14')).toEqual([
      { sucursales: ['01', '05'], desde: '2027-01-06', hasta: '2027-01-12' },
      { sucursales: ['04'], desde: '2027-01-04', hasta: '2027-01-14' },
    ]);
  });
  it('la semana que no ha cerrado se lee hasta ayer, nunca más allá', () => {
    expect(lecturasPorPeriodo(['04'], '2027-01-04', '2027-01-07', PILOTO, '2027-01-07')).toEqual([{ sucursales: ['04'], desde: '2027-01-04', hasta: '2027-01-07' }]);
  });
  it('el cambio a semanal: los días de antes siguen siendo días, y la semana nueva se lee completa', () => {
    expect(lecturasPorPeriodo(['04'], '2027-01-01', '2027-01-05', PILOTO, '2027-01-12')).toEqual([{ sucursales: ['04'], desde: '2027-01-01', hasta: '2027-01-10' }]);
  });
  it('sin ninguna sucursal semanal, una sola lectura, como antes', () => {
    expect(lecturasPorPeriodo(['01', '04'], '2027-01-06', '2027-01-12', [], '2027-01-14')).toEqual([{ sucursales: ['01', '04'], desde: '2027-01-06', hasta: '2027-01-12' }]);
  });
  it('un renglón de semana toca el rango si alguno de sus días cae en él', () => {
    const semana = { fecha: '2027-01-10', semana: { desde: '2027-01-04', hasta: '2027-01-10' } };
    expect(tocaElRango(semana, '2027-01-10', '2027-01-12')).toBe(true);
    expect(tocaElRango(semana, '2027-01-11', '2027-01-12')).toBe(false);
    expect(tocaElRango({ fecha: '2027-01-03' }, '2027-01-04', '2027-01-12')).toBe(false);
  });
});

describe('[CSU.GL.6.3] un renglón por semana', () => {
  it('la semana cerrada y sin global: sus días juntos, con la fecha de su último día, lista para timbrar', () => {
    const ds = armarDias(SEMANA.map((f) => h(f)), [], por('2027-01-11'));
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({
      sucursal: '04', fecha: '2027-01-10', semana: { desde: '2027-01-04', hasta: '2027-01-10' }, estado: 'por_timbrar',
      vendidos: { tickets: 7, importe: 700 }, deben: { tickets: 7, importe: 700 }, cortes: { cerrados: 7, total: 7 },
    });
  });
  it('un domingo sin venta no cambia la fecha: el pedido va con el último día de la semana', () => {
    expect(armarDias(SEMANA.slice(0, 6).map((f) => h(f)), [], por('2027-01-11'))[0]).toMatchObject({ fecha: '2027-01-10', estado: 'por_timbrar' });
  });
  it('la semana que no ha cerrado dice «semana abierta», con la fecha de ayer, aunque sus cortes estén cerrados', () => {
    const [d] = armarDias(SEMANA.slice(0, 4).map((f) => h(f)), [], por('2027-01-08'));
    expect(d).toMatchObject({ fecha: '2027-01-07', semana: { desde: '2027-01-04', hasta: '2027-01-10' }, estado: 'semana_abierta', deben: { tickets: 4, importe: 400 } });
  });
  it('el domingo mismo la semana sigue abierta: se timbra a partir del lunes', () => {
    expect(armarDias(SEMANA.map((f) => h(f)), [], por('2027-01-10'))[0].estado).toBe('semana_abierta');
  });
  it('la global de la semana se compara con todos sus tickets: cuadra (por día, cada día «difería»)', () => {
    const grupos = SEMANA.map((f) => tomado(f));
    const g = [global('2027-01-10', '700.00')];
    const [semana] = armarDias(grupos, g, por('2027-01-11'));
    expect(semana).toMatchObject({ estado: 'cuadra', difiere: 0, tomados: { tickets: 7, importe: 700 } });
    // El control: sin leer por periodo, la misma global contra cada día sale «difiere».
    expect(armarDias(grupos, g).every((d) => d.estado === 'difiere')).toBe(true);
  });
  it('una global ya en la semana (D21) manda sobre «semana abierta»: lo que no tomó sale de menos', () => {
    const [d] = armarDias([tomado('2027-01-04'), h('2027-01-05')], [global('2027-01-04', '100.00')], por('2027-01-07'));
    expect(d).toMatchObject({ estado: 'de_menos', de_menos: { tickets: 1, importe: 100 } });
  });
  it('una global cuyos renglones no han llegado se pone en su semana', () => {
    const [d] = armarDias([h('2027-01-05')], [global('2027-01-10', '100.00', { con_tickets: false })], por('2027-01-11'));
    expect(d.globales.map((g) => g.folio)).toEqual(['0000400']);
  });
  it('una sucursal diaria sale igual que antes, día por día, y sin semana', () => {
    const grupos = ['2027-01-04', '2027-01-05'].map((f) => h(f, { sucursal: '01' }));
    expect(armarDias(grupos, [], por('2027-01-11'))).toEqual(armarDias(grupos, []));
    expect(armarDias(grupos, [], por('2027-01-11'))[0]).not.toHaveProperty('semana');
  });
  it('el cambio a semanal: el domingo de antes es su día, y la semana nueva va aparte', () => {
    const ds = armarDias([h('2027-01-03'), h('2027-01-04'), h('2027-01-05')], [], por('2027-01-11'));
    expect(ds.map((d) => [d.fecha, d.semana?.desde ?? null, d.deben.tickets])).toEqual([['2027-01-10', '2027-01-04', 2], ['2027-01-03', null, 1]]);
  });
});

describe('[CSU.GL.6.3] el detalle de la semana', () => {
  const t = (fecha: string, p: Partial<HechosTicketFacturaGlobal> = {}): HechosTicketFacturaGlobal => ({ ...h(fecha), folio: '0000501', facturas: null, notas: null, ...p });

  it('sus días hasta ayer, y un día sin venta sale en cero', () => {
    const dias = diasDeLaSemana([t('2027-01-04'), t('2027-01-06', { total: '50.00', falta: '50.00' })], { desde: '2027-01-04', hasta: '2027-01-10' }, '2027-01-06');
    expect(dias.map((d) => [d.fecha, d.deben.tickets, d.deben.importe, d.cortes.total])).toEqual([
      ['2027-01-04', 1, 100, 1], ['2027-01-05', 0, 0, 0], ['2027-01-06', 1, 50, 1],
    ]);
  });
  it('cada ticket y cada turno de caja dicen su día; sin la semana, como antes', () => {
    expect(ticketFacturaGlobal(t('2027-01-05'), false, true).fecha).toBe('2027-01-05');
    expect(ticketFacturaGlobal(t('2027-01-05'), false)).not.toHaveProperty('fecha');
    const cajas = armarCajas([t('2027-01-05', { apertura: '26', cierres: corte('2027-01-05').replace('"25"', '"26"') }), t('2027-01-04')], true);
    expect(cajas.map((c) => [c.fecha, c.apertura])).toEqual([['2027-01-04', '25'], ['2027-01-05', '26']]);
    expect(armarCajas([t('2027-01-04')])[0]).not.toHaveProperty('fecha');
  });
});
