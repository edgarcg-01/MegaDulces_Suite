import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, GlobalKeplerDto, PedidoFacturaGlobalDto, PedidosFacturaGlobalDto } from '@megadulces/contracts';
import { accionDe, capturaDe, etapaDe, notaDelPedido, pedidaDesdeAqui, sePuedeCancelar } from './factura-global-pedidos.shared';
import { estadoEnPalabras, pasaFiltro, porTimbrar, queSigue, sinNada, timbradas, totales } from './factura-global.shared';

/** `[CSU.GL.4]` En qué va un pedido, qué ofrece el panel y en qué lista queda el día. Cifras inventadas. */
const c = (tickets: number, importe: number) => ({ tickets, importe });
const GLOBAL: GlobalKeplerDto = { folio: '0000313', fecha: '2026-12-14', total: 1000, capturada: '2026-12-15', hora: '10:43', usuario: 'S', uuid: 'U', total_cfdi: 1000 };
const dia = (x: Partial<DiaFacturaGlobalDto> = {}): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-14', estado: 'por_timbrar', cortes: { cerrados: 2, total: 2 }, vendidos: c(12, 1200), deben: c(10, 1000), esperan: c(0, 0), fuera: c(2, 200),
  partidos: 0, tomados: c(0, 0), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 0, globales: [], ...x,
});
const AHORA = Date.parse('2026-12-15T16:45:00Z');
const hace = (min: number): string => new Date(AHORA - min * 60_000).toISOString();
const pedido = (x: Partial<PedidoFacturaGlobalDto> = {}): PedidoFacturaGlobalDto => ({
  id: 'p', sucursal: '04', fecha: '2026-12-14', estado: 'pendiente', tickets: 10, importe: 1000, folio: null, uuid: null, poliza: null, total: null, nota: 'La pidió ana', pidio: 'ana',
  pedida: hace(1), cambio: hace(1), ...x,
});
const hecho = (x: Partial<PedidoFacturaGlobalDto> = {}) => pedido({ estado: 'escrito', folio: '0000313', uuid: 'U', poliza: '197', total: 1000.5, nota: 'Quedó en Kepler con el folio 0000313', ...x });
const ENCENDIDA: PedidosFacturaGlobalDto = { sucursales: [{ codigo: '04', puede: true, tope_lleno: false }], desde: '2026-12-13', pedidos: [] };
const accion = (o: { d?: DiaFacturaGlobalDto; p?: PedidoFacturaGlobalDto; ps?: PedidosFacturaGlobalDto | null; permiso?: boolean } = {}) =>
  accionDe({ dia: o.d ?? dia(), pedido: o.p, pedidos: o.ps === undefined ? ENCENDIDA : o.ps, permiso: o.permiso ?? true, ahora: AHORA });
const mapa = (p: PedidoFacturaGlobalDto) => new Map([[`${p.sucursal}|${p.fecha}`, p]]);

describe('[CSU.GL.4] en qué va el pedido de un día', () => {
  it('pendiente o haciéndose: timbrando; en duda: por confirmar, aunque ya haya una factura ese día', () => {
    expect([etapaDe(dia(), pedido(), AHORA), etapaDe(dia(), pedido({ estado: 'escribiendo' }), AHORA)]).toEqual(['timbrando', 'timbrando']);
    expect([etapaDe(dia(), pedido({ estado: 'en_duda' }), AHORA), etapaDe(dia({ globales: [GLOBAL] }), pedido({ estado: 'en_duda' }), AHORA)]).toEqual(['por_confirmar', 'por_confirmar']);
  });
  it('⛔ recién hecha, el día no se ofrece otra vez aunque su factura no haya llegado; pasada una hora, sí se dice', () => {
    expect(etapaDe(dia(), hecho({ cambio: hace(59) }), AHORA)).toBe('recien');
    expect(etapaDe(dia(), hecho({ cambio: hace(61) }), AHORA)).toBeNull();
    expect(etapaDe(dia({ globales: [GLOBAL] }), hecho(), AHORA)).toBeNull();
  });
  it('lo que terminó sin factura, o un día sin pedido, sigue como antes', () => {
    for (const estado of ['rechazado', 'descartado', 'de_baja'] as const) expect(etapaDe(dia(), pedido({ estado }), AHORA)).toBeNull();
    expect(etapaDe(dia(), undefined, AHORA)).toBeNull();
  });
});

describe('[CSU.GL.4] qué ofrece el panel', () => {
  it('⛔ el botón sólo sale con la sucursal encendida, el permiso, el alcance, el día a tiempo, los cortes cerrados y lugar en el tope', () => {
    expect(accion()).toBe('timbrar');
    expect(accion({ ps: { ...ENCENDIDA, sucursales: [] } })).toBe('kepler');
    expect(accion({ permiso: false })).toBe('contabilidad');
    expect(accion({ ps: { ...ENCENDIDA, sucursales: [{ codigo: '04', puede: false, tope_lleno: false }] } })).toBe('contabilidad');
    expect(accion({ ps: { ...ENCENDIDA, desde: '2026-12-15' } })).toBe('tarde');
    expect(accion({ ps: { ...ENCENDIDA, sucursales: [{ codigo: '04', puede: true, tope_lleno: true }] } })).toBe('tope');
    expect(accion({ d: dia({ estado: 'falta_corte' }) })).toBeNull();
    expect(accion({ d: dia({ globales: [GLOBAL], estado: 'cuadra' }) })).toBeNull();
    expect(accion({ p: pedido() })).toBe('timbrando');
    expect(accion({ p: pedido({ estado: 'rechazado' }) })).toBe('timbrar');
  });
  it('sin saber todavía dónde se timbra, no ofrece nada ni manda a Kepler', () => {
    expect(accion({ ps: null })).toBeNull();
    const det = { nombre: 'X', dia: dia(), cajas: [], tickets: [] } as DiaFacturaGlobalDetalleDto;
    expect(queSigue(det, null)).toBeNull();
  });
  it('lo que se dice según quién la timbra', () => {
    const det = { nombre: 'X', dia: dia(), cajas: [], tickets: [] } as DiaFacturaGlobalDetalleDto;
    expect(queSigue(det, 'kepler')).toBe('Tímbrala en Kepler con los tickets del 14/12/26.');
    expect(queSigue(det, 'timbrar')).toBeNull();
    expect(queSigue(det, 'contabilidad')).toBe('La timbra Contabilidad desde aquí.');
    expect(queSigue(det, 'tarde')).toMatch(/^Esta venta ya no se puede timbrar desde aquí\. Tímbrala en Kepler/);
    expect(queSigue(det, 'tope')).toMatch(/Tímbrala en Kepler/);
    for (const a of ['timbrando', 'por_confirmar', 'recien'] as const) expect(queSigue(det, a)).toBeNull();
    const falta = { ...det, dia: dia({ estado: 'falta_corte' }), cajas: [{ caja: 4, apertura: '1', cerrada: false, deben: c(0, 0), esperan: c(1, 1) }] } as DiaFacturaGlobalDetalleDto;
    expect([queSigue(falta, 'kepler'), queSigue(falta, null)]).toEqual(['Falta cerrar la caja 4. Después se timbra en Kepler.', 'Falta cerrar la caja 4. Después se timbra.']);
  });
});

describe('[CSU.GL.4] lo que se dice del pedido', () => {
  it('quién la pidió y a qué hora de México; si no sale en dos minutos, se puede cancelar', () => {
    expect(notaDelPedido(pedido(), 'timbrando', AHORA)).toBe('La pidió ana a las 10:44. Kepler la está haciendo: puedes cerrar, sigue sola.');
    expect(notaDelPedido(pedido({ pedida: hace(3) }), 'timbrando', AHORA)).toBe('La pidió ana a las 10:42. Sigue en espera.');
    expect([sePuedeCancelar(pedido({ pedida: hace(3) }), AHORA), sePuedeCancelar(pedido({ estado: 'escribiendo', pedida: hace(9) }), AHORA)]).toEqual([true, false]);
  });
  it('por confirmar: no se pide otra ni se timbra en Kepler; rechazada: por qué', () => {
    expect(notaDelPedido(pedido({ estado: 'en_duda', nota: 'Kepler no contestó' }), 'por_confirmar', AHORA)).toBe('Kepler no contestó. No pidas otra ni la timbres en Kepler hasta confirmarla.');
    expect(notaDelPedido(pedido({ estado: 'rechazado', nota: 'Kepler no la hizo: sin timbres' }), 'timbrar', AHORA)).toBe('Kepler no la hizo: sin timbres.');
    expect(notaDelPedido(pedido({ estado: 'descartado' }), 'timbrar', AHORA)).toBeNull();
    expect(notaDelPedido(undefined, 'timbrar', AHORA)).toBeNull();
  });
  it('se hizo desde aquí y ya no está: se dice antes de ofrecer otra', () => {
    expect(notaDelPedido(hecho({ cambio: hace(90) }), 'timbrar', AHORA)).toMatch(/0000313 que se timbró desde aquí ya no está en Kepler/);
    expect(notaDelPedido(hecho({ cambio: hace(90) }), null, AHORA)).toBeNull();
  });
  it('con la factura en la lista: quién la pidió, y lo que hubo que revisar', () => {
    expect(pedidaDesdeAqui(hecho(), '0000313')).toBe('por ana');
    expect(pedidaDesdeAqui(hecho({ nota: 'Quedó en Kepler con el folio 0000313, pero hay que revisarla: sin póliza' }), '0000313')).toMatch(/^por ana\. .*sin póliza\.$/);
    expect([pedidaDesdeAqui(hecho(), '0000400'), pedidaDesdeAqui(pedido(), '0000313')]).toEqual([null, null]);
  });
});

describe('[CSU.GL.4] en qué lista queda el día', () => {
  it('por confirmar arriba, luego timbrando, luego lo que ya se puede; ninguna de las dos cuenta como lista', () => {
    const ds = [dia({ fecha: '2026-12-11', estado: 'falta_corte' }), dia({ fecha: '2026-12-12' }), dia({ fecha: '2026-12-13' }), dia()];
    const ps = new Map([['04|2026-12-13', pedido({ fecha: '2026-12-13' })], ['04|2026-12-14', pedido({ estado: 'en_duda' })]]);
    const r = porTimbrar(ds, ps, AHORA);
    expect(r.map((x) => [x.fecha.slice(-2), estadoEnPalabras(x)])).toEqual([['14', 'Por confirmar'], ['13', 'Timbrando'], ['12', 'Lista para timbrar'], ['11', 'Falta un corte']]);
    expect(r.filter((x) => pasaFiltro(x, 'por_timbrar')).length).toBe(1);
    expect(r.filter((x) => pasaFiltro(x, 'por_confirmar')).length).toBe(1);
  });
  it('recién timbrada pasa a Timbradas con lo que contestó Kepler, y su total suma', () => {
    const ds = [dia(), dia({ fecha: '2026-12-13', estado: 'cuadra', tomados: c(5, 500), globales: [{ ...GLOBAL, folio: '0000312', total: 500 }] })];
    const ps = mapa(hecho());
    expect(porTimbrar(ds, ps, AHORA)).toEqual([]);
    const r = timbradas(ds, ps, AHORA);
    expect(r[0]).toMatchObject({ etapa: 'recien', folios: '0000313', total: 1000.5, tickets: 10, capturada: '2026-12-15 10:44' });
    expect(capturaDe(hecho())).toBe('2026-12-15 10:44');
    expect(totales(r)).toMatchObject({ tickets: 15, total: 1500.5 });
    expect(totales(r.slice(0, 1)).total).toBe(1000.5);
  });
  it('si sus tickets ya llegaron como facturados y su factura no, el día no se pierde', () => {
    const d = dia({ estado: 'sin_venta', deben: c(0, 0) });
    expect([porTimbrar([d], mapa(pedido()), AHORA).length, timbradas([d], mapa(hecho()), AHORA).length, sinNada([d], mapa(hecho()), AHORA), sinNada([d])]).toEqual([1, 1, 0, 1]);
  });
  it('una por confirmar con otra factura ese día cuenta en «otras por revisar»', () => {
    const [r] = timbradas([dia({ estado: 'cuadra', tomados: c(10, 1000), globales: [GLOBAL] })], mapa(pedido({ estado: 'en_duda' })), AHORA);
    expect([pasaFiltro(r, 'revisar'), pasaFiltro(r, 'cuadra'), r.orden]).toEqual([true, false, -1]);
  });
});
