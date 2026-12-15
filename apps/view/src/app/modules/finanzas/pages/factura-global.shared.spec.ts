import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, GlobalKeplerDto, TicketFacturaGlobalDto } from '@megadulces/contracts';
import {
  atraso, diaLargo, enumera, gruposDelDia, lectura, pasaFiltro, porTimbrar, queSigue, revision, sinNada, sinVenta, ticketsDelGrupo, timbradas, totalGlobales,
  totales, universo,
} from './factura-global.shared';

/** `[CSU.GL.1]` Los renglones, los totales y los textos de la pestaña «Factura global». Cifras inventadas, sumadas a mano. */
const c = (tickets: number, importe: number) => ({ tickets, importe });
const cero = c(0, 0);
const global = (x: Partial<GlobalKeplerDto> = {}): GlobalKeplerDto => ({
  folio: '0000312', fecha: '2026-12-10', total: 1000, capturada: '2026-12-11', hora: '09:12', usuario: '04', uuid: 'AAAA', total_cfdi: 1000, ...x,
});
const dia = (x: Partial<DiaFacturaGlobalDto> = {}): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-10', estado: 'por_timbrar', cortes: { cerrados: 2, total: 2 }, vendidos: c(12, 1200), deben: c(10, 1000), esperan: cero, fuera: c(2, 200),
  partidos: 0, tomados: cero, de_mas: cero, de_menos: cero, difiere: 0, globales: [], ...x,
});
const timbrado = (x: Partial<DiaFacturaGlobalDto> = {}) => dia({ estado: 'cuadra', tomados: c(10, 1000), globales: [global()], ...x });
const ticket = (x: Partial<TicketFacturaGlobalDto> = {}): TicketFacturaGlobalDto => ({
  caja: 1, folio: '0000001', documento: 'UD1001-0000001', total: 100, fuera: null, facturas: [], devoluciones: [], globales: [], cubierto: 0, tomado: 0,
  de_mas: 0, de_menos: 0, ...x,
});
const detalle = (d: DiaFacturaGlobalDto | null, tickets: TicketFacturaGlobalDto[] = [], cajas: DiaFacturaGlobalDetalleDto['cajas'] = []): DiaFacturaGlobalDetalleDto =>
  ({ nombre: 'Yurécuaro', dia: d, cajas, tickets });

describe('[CSU.GL.1] los renglones', () => {
  it('por timbrar: primero lo que ya se puede y, de eso, lo más viejo; lo timbrado y lo vacío no salen', () => {
    const r = porTimbrar([
      dia({ fecha: '2026-12-13', estado: 'falta_corte' }), dia({ fecha: '2026-12-14' }), dia({ fecha: '2026-12-12' }), timbrado(), dia({ estado: 'sin_venta' }),
    ]);
    expect(r.map((x) => [x.fecha, x.dia.estado])).toEqual([['2026-12-12', 'por_timbrar'], ['2026-12-14', 'por_timbrar'], ['2026-12-13', 'falta_corte']]);
    expect(r[0]).toMatchObject({ tickets: 10, total: 1000, fuera: 2, folios: '' });
  });

  it('timbrada con una caja sin cerrar: sale en Timbradas, no en «Por timbrar»', () => {
    const d = timbrado({ estado: 'falta_corte', esperan: c(3, 30) });
    expect([porTimbrar([d]).length, timbradas([d]).length]).toEqual([0, 1]);
    expect(pasaFiltro(timbradas([d])[0], 'revisar')).toBe(true);
    expect(pasaFiltro(porTimbrar([dia({ estado: 'falta_corte' })])[0], 'revisar')).toBe(false);
  });

  it('las sucursales y días de los que no llegó ni un ticket se nombran', () => {
    const ds = [dia({ fecha: '2026-12-09' }), dia(), dia({ sucursal: '05' })];
    const faltan = sinVenta(ds, ['04', '05'], { from: '2026-12-09', to: '2026-12-10' });
    expect(faltan).toHaveLength(1);
    expect(faltan[0]).toMatch(/^[A-ZÁÉÍÓÚ][^0-9]+ el 09\/12\/26$/);
    expect(sinVenta(ds, ['04'], { from: '2026-12-09', to: '2026-12-10' })).toEqual([]);
  });

  it('timbradas: del más nuevo al más viejo, con lo que llevan las globales y el total de la factura', () => {
    const r = timbradas([timbrado({ fecha: '2026-12-09' }), timbrado({ globales: [global({ total: 1003.5 })] }), dia()]);
    expect(r.map((x) => x.fecha)).toEqual(['2026-12-10', '2026-12-09']);
    expect(r[0]).toMatchObject({ folios: '0000312', tickets: 10, total: 1003.5, capturada: '2026-12-11 09:12' });
  });

  it('la sucursal va por nombre, nunca por número', () => {
    const [r] = porTimbrar([dia()]);
    expect(r.nombre).not.toMatch(/^\d+$/);
    expect(r.nombre.length).toBeGreaterThan(3);
  });

  it('lo que no tiene nada que timbrar se cuenta, no se calla', () => {
    expect(sinNada([dia(), dia({ estado: 'sin_venta' }), dia({ estado: 'sin_venta' })])).toBe(2);
  });

  it('un día con algo de más y algo de menos sale en los dos filtros, y no en «Cuadran»', () => {
    const [r] = timbradas([timbrado({ estado: 'de_mas', de_mas: c(1, 5), de_menos: c(2, 7) })]);
    expect([pasaFiltro(r, 'de_mas'), pasaFiltro(r, 'de_menos'), pasaFiltro(r, 'cuadra'), pasaFiltro(r, '')]).toEqual([true, true, false, true]);
    expect(revision(r.dia).map((x) => x.texto)).toEqual(['1 de más', '2 de menos']);
  });
});

describe('[CSU.GL.1] la revisión de una timbrada', () => {
  const dice = (x: Partial<DiaFacturaGlobalDto>) => revision(timbrado(x)).map((r) => r.texto);
  it('si cuadra no dice nada; lo que difiere, espera o no ha llegado se dice', () => {
    expect(dice({})).toEqual([]);
    expect(dice({ estado: 'difiere', difiere: -12.5 })).toEqual(['Difiere $12.50']);
    expect(dice({ estado: 'falta_corte', esperan: c(1, 5) })).toEqual(['Falta un corte']);
    expect(dice({ estado: 'difiere', difiere: 1000, tomados: cero })).toEqual(['Sin renglones']);
    expect(dice({ estado: 'difiere', difiere: null })).toEqual(['Sin total']);
    expect(dice({ globales: [global({ uuid: null })] })).toEqual(['Sin XML']);
  });
});

describe('[CSU.GL.1] los totales', () => {
  it('una global que tomó tickets de dos días se suma una vez', () => {
    const g = global({ total: 1500 });
    const t = totales(timbradas([timbrado({ globales: [g] }), timbrado({ fecha: '2026-12-09', tomados: c(5, 500), globales: [g] })]));
    expect(t).toMatchObject({ tickets: 15, total: 1500 });
  });

  it('el mismo folio en dos sucursales son dos facturas', () => {
    expect(totales(timbradas([timbrado(), timbrado({ sucursal: '05' })])).total).toBe(2000);
  });

  it('si a una global le falta su cabecera, el total es «sin dato», no una suma a medias', () => {
    expect(totalGlobales([global(), global({ folio: '0000313', total: null })])).toBeNull();
    expect(totales(timbradas([timbrado(), timbrado({ fecha: '2026-12-09', globales: [global({ folio: '9', total: null })] })])).total).toBeNull();
  });

  it('suma en centavos', () => {
    expect(totales(porTimbrar([dia({ deben: c(1, 0.1) }), dia({ fecha: '2026-12-11', deben: c(1, 0.2) })])).total).toBe(0.3);
  });
});

describe('[CSU.GL.1] los tickets de un día', () => {
  const partido = ticket({ folio: '2', documento: 'B', total: 100, cubierto: 40, facturas: ['UD0501-1'] });
  const devuelto = ticket({ folio: '3', documento: 'C', total: 50, cubierto: 50, fuera: 'devuelto', facturas: ['UD0501-2'], devoluciones: ['UA2101-7'] });
  const ts = [ticket({ documento: 'A' }), partido, devuelto, ticket({ documento: 'D', fuera: 'sin_corte', total: 30 }), ticket({ documento: 'E', fuera: 'facturado', total: 20, cubierto: 20, facturas: ['UD0501-3'] })];

  it('el ticket partido sale en los dos grupos, con la parte que le toca a cada uno', () => {
    expect(ticketsDelGrupo(ts, 'deben').map((t) => [t.documento, t.importe, t.motivo])).toEqual([['A', 100, ''], ['B', 60, 'El resto ya tiene factura']]);
    expect(ticketsDelGrupo(ts, 'fuera').map((t) => [t.documento, t.importe, t.motivo, t.papeles])).toEqual([
      ['B', 40, 'Una parte ya tiene factura', 'UD0501-1'], ['C', 50, 'Tuvo devolución', 'UD0501-2, UA2101-7'], ['E', 20, 'Ya tiene factura', 'UD0501-3'],
    ]);
    expect(ticketsDelGrupo(ts, 'esperan').map((t) => [t.documento, t.importe])).toEqual([['D', 30]]);
  });

  it('el partido de una caja sin cerrar: su parte facturada en un grupo y el resto esperando', () => {
    const t = [ticket({ fuera: 'sin_corte', total: 100, cubierto: 40, facturas: ['UD0501-1'] })];
    expect([ticketsDelGrupo(t, 'fuera')[0].importe, ticketsDelGrupo(t, 'esperan')[0].importe, ticketsDelGrupo(t, 'deben').length]).toEqual([40, 60, 0]);
  });

  it('lo que entró suma lo que tomaron las globales, también de un ticket a medias', () => {
    const t = [ticket({ documento: 'A', globales: ['1'], tomado: 100 }), ticket({ documento: 'B', globales: ['1'], tomado: 60, cubierto: 40, facturas: ['UD0501-1'] }), ticket({ documento: 'C' })];
    expect(ticketsDelGrupo(t, 'entraron').map((x) => [x.documento, x.importe, x.motivo])).toEqual([['A', 100, ''], ['B', 60, 'Entró una parte']]);
  });

  it('de más y de menos dicen por qué', () => {
    const r = [
      ticket({ documento: 'A', de_mas: 50, devoluciones: ['UA2101-7'], facturas: ['UD0501-2'] }), ticket({ documento: 'B', de_mas: 10, facturas: ['UD0501-9'] }),
      ticket({ documento: 'C', de_mas: 5, globales: ['1', '2'] }), ticket({ documento: 'D', de_menos: 8 }), ticket({ documento: 'E', de_menos: 3, tomado: 5 }),
      ticket({ documento: 'F', de_mas: 5, globales: ['1'] }),
    ];
    expect(ticketsDelGrupo(r, 'mas').map((t) => t.motivo)).toEqual(['Tuvo devolución y ya tenía factura', 'Ya tenía factura', 'Está en dos globales', 'Está repetido en la global']);
    expect(ticketsDelGrupo(r, 'menos').map((t) => t.motivo)).toEqual(['No entró', 'Entró sólo una parte']);
  });

  it('los grupos: primero lo que está mal; los vacíos no salen', () => {
    expect(gruposDelDia(detalle(dia(), ts)).map((g) => [g.titulo, g.n])).toEqual([['Deben entrar', 2], ['Esperan su corte', 1], ['Ya con factura', 3]]);
    const t = [...ts, ticket({ de_mas: 1, globales: ['1'], tomado: 100 })];
    expect(gruposDelDia(detalle(timbrado(), t)).map((g) => [g.titulo, g.n])).toEqual([['De más', 1], ['Entraron', 1], ['Esperan su corte', 1], ['Ya con factura', 3]]);
  });
});

describe('[CSU.GL.1] los textos', () => {
  it('lo de una caja abierta no se da por facturado: espera su corte', () => {
    const d = dia({ estado: 'falta_corte', esperan: c(2, 150), fuera: c(1, 50) });
    expect(lectura(d)).toBe('De $1,200.00 vendidos de contado, $50.00 ya tienen factura y $150.00 esperan su corte.');
    expect(lectura({ ...d, fuera: cero })).toBe('De $1,200.00 vendidos de contado, $150.00 esperan su corte.');
  });

  it('la lectura: qué ya tiene factura antes de timbrar; contra sus tickets después', () => {
    expect(lectura(dia())).toBe('De $1,200.00 vendidos de contado, $200.00 ya tienen factura.');
    expect(lectura(dia({ fuera: cero, vendidos: c(10, 1000) }))).toBe('Es toda la venta de contado del día.');
    expect(lectura(timbrado())).toBe('Es lo que suman sus tickets de este día.');
    expect(lectura(timbrado({ globales: [global({ total: 1000.07 })] }))).toBe('Sus tickets de este día suman $1,000.00; lo demás es el redondeo de impuestos.');
    expect(lectura(timbrado({ estado: 'difiere', difiere: 240, globales: [global({ total: 1240 })] }))).toBe('Sus tickets de este día suman $1,000.00: la factura lleva $240.00 más.');
    expect(lectura(timbrado({ estado: 'difiere', difiere: -5 }))).toMatch(/la factura lleva \$5\.00 menos\.$/);
    expect(lectura(timbrado({ difiere: null, globales: [global({ total: null })] }))).toBe('Sus tickets de este día suman $1,000.00.');
    expect(lectura(timbrado({ difiere: 1000, tomados: cero }))).toMatch(/todavía no se sabe qué tickets lleva/);
  });

  it('qué sigue: las cajas que faltan; o timbrar en Kepler dejando en «N» los devueltos; timbrada, nada', () => {
    const caja = (n: number, cerrada: boolean, apertura = '1') => ({ caja: n, apertura, cerrada, deben: cero, esperan: cero });
    expect(queSigue(detalle(dia({ estado: 'falta_corte' }), [], [caja(1, true), caja(3, false), caja(3, false, '2')]))).toBe('Falta cerrar la caja 3. Después se timbra en Kepler.');
    expect(queSigue(detalle(dia({ estado: 'falta_corte' }), [], [caja(2, false), caja(3, false)]))).toBe('Falta cerrar las cajas 2 y 3. Después se timbra en Kepler.');
    expect(queSigue(detalle(dia()))).toBe('Tímbrala en Kepler con los tickets del 10/12/26.');
    const dev = (n: number) => Array.from({ length: n }, (_, i) => ticket({ fuera: 'devuelto', documento: `T${i + 1}` }));
    expect(queSigue(detalle(dia(), dev(1)))).toMatch(/Deja en «N» T1: tuvo devolución y ya tiene factura\.$/);
    expect(queSigue(detalle(dia(), dev(7)))).toMatch(/Deja en «N» T1, T2, T3, T4, T5 y 2 más: tuvieron devolución y ya tienen factura\.$/);
    expect(queSigue(detalle(timbrado()))).toBeNull();
    expect(queSigue(detalle(timbrado({ estado: 'de_mas', de_mas: c(1, 5) })))).toBeNull();
    expect(queSigue(detalle(timbrado({ estado: 'difiere', difiere: 9 })))).toMatch(/Revisa en Kepler qué lleva la factura/);
    expect(queSigue(detalle(timbrado({ estado: 'difiere', difiere: 1000, tomados: cero })))).toBe('Ya está timbrada: no la timbres otra vez.');
    expect(queSigue(detalle(timbrado({ estado: 'falta_corte', esperan: c(1, 5) }), [], [caja(3, false)]))).toBe('Falta cerrar la caja 3: sus tickets no están en esta factura.');
    expect(queSigue(detalle(null))).toBeNull();
  });

  it('enumera en español y corta lo largo', () => {
    expect([enumera([]), enumera(['A']), enumera(['A', 'B']), enumera(['A', 'B', 'C'], 2)]).toEqual(['', 'A', 'A y B', 'A, B y 1 más']);
  });

  it('el título del Excel dice qué universo trae', () => {
    expect(universo({ suc: '', filtro: '', q: '', visibles: 9, todas: 9 })).toBe('todas tus sucursales');
    expect(universo({ suc: '04', filtro: 'de_mas', q: '0312', visibles: 2, todas: 1240 })).toMatch(/^[^0-9]+, con tickets de más, «0312», 2 de 1,240$/);
  });

  it('el atraso se cuenta desde el día en que tocaba timbrarla: el de ayer no está atrasado', () => {
    expect([atraso('2026-12-14', '2026-12-15'), atraso('2026-12-12', '2026-12-15')]).toEqual(['', 'hace 3 días']);
  });

  it('el día en palabras no se corre por la zona horaria', () => expect(diaLargo('2026-12-14')).toMatch(/^lunes,? 14 de diciembre$/));
});
