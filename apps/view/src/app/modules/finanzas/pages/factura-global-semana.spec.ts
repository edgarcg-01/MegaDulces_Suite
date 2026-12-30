import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type {
  DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, FacturaGlobalDto, PedidoFacturaGlobalDto, PedidosFacturaGlobalDto, TicketFacturaGlobalDto,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { accionDe } from './factura-global-pedidos.shared';
import {
  FILTROS, camposDelTicket, cubre, diasDeVenta, lectura, pasaFiltro, porTimbrar, queSigue, seTimbraDesde, sinVenta, ticketsDelGrupo, ventaDe,
} from './factura-global.shared';
import { FinanzasFacturaGlobalComponent } from './finanzas-factura-global.component';

/**
 * `[CSU.GL.6.3]` La pestaña «Factura global» con una sucursal que timbra por semana (anexo TF §8i, R6c). La semana va de lunes a
 * domingo y se corta al fin de mes (D16); se timbra desde el lunes siguiente (D18) y, mientras no cierra, es «Semana abierta». Los
 * valores esperados salen de la ficha y del calendario, no del código. Cifras inventadas.
 */
const c = (tickets: number, importe: number) => ({ tickets, importe });
const cero = c(0, 0);
const dia = (x: Partial<DiaFacturaGlobalDto> = {}): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-10', estado: 'por_timbrar', cortes: { cerrados: 2, total: 2 }, vendidos: c(12, 1200), deben: c(10, 1000), esperan: cero, fuera: c(2, 200),
  partidos: 0, tomados: cero, de_mas: cero, de_menos: cero, difiere: 0, globales: [], ...x,
});
/** La semana del lunes 14 al domingo 20 de diciembre de 2026, ya cerrada: su renglón lleva la fecha del domingo. */
const CERRADA = dia({ fecha: '2026-12-20', semana: { desde: '2026-12-14', hasta: '2026-12-20' }, cortes: { cerrados: 14, total: 14 }, deben: c(70, 7000), vendidos: c(84, 8400), fuera: c(14, 1400) });
/** La del lunes 4 al domingo 10 de enero de 2027, leída hasta el miércoles 6 (ayer). */
const ABIERTA = dia({ fecha: '2027-01-06', estado: 'semana_abierta', semana: { desde: '2027-01-04', hasta: '2027-01-10' }, deben: c(30, 3000), vendidos: c(36, 3600), fuera: c(6, 600) });
const ticket = (x: Partial<TicketFacturaGlobalDto> = {}): TicketFacturaGlobalDto => ({
  caja: 1, folio: '0000001', documento: 'UD1001-0000001', total: 100, fuera: null, facturas: [], devoluciones: [], globales: [], cubierto: 0, tomado: 0,
  de_mas: 0, de_menos: 0, ...x,
});
const detalle = (d: DiaFacturaGlobalDto, x: Partial<DiaFacturaGlobalDetalleDto> = {}): DiaFacturaGlobalDetalleDto => ({ nombre: 'Yurécuaro', dia: d, cajas: [], tickets: [], ...x });

describe('[CSU.GL.6.3] el renglón de la semana', () => {
  it('dice de qué día a qué día; el de un día, sólo su día', () => {
    expect(diasDeVenta(CERRADA)).toBe('14/12/26 al 20/12/26');
    expect(diasDeVenta(dia())).toBe('10/12/26');
  });

  it('por timbrar: primero lo que ya se puede, luego lo que espera un corte y, al final, la semana que no ha cerrado', () => {
    // El corte que falta es del mismo día que la semana abierta y de una sucursal que va después en el nombre: sólo el estado los ordena.
    const r = porTimbrar([ABIERTA, dia({ sucursal: '05', fecha: '2027-01-06', estado: 'falta_corte' }), CERRADA]);
    expect(r.map((x) => x.dia.estado)).toEqual(['por_timbrar', 'falta_corte', 'semana_abierta']);
    expect(r[2]).toMatchObject({ tickets: 30, total: 3000 });
  });

  it('«Semana abierta» es un filtro propio, y sólo la semana abierta pasa por él', () => {
    expect(FILTROS.pend).toContain('semana_abierta');
    const [cerrada, abierta] = porTimbrar([CERRADA, ABIERTA]);
    expect([pasaFiltro(cerrada, 'semana_abierta'), pasaFiltro(abierta, 'semana_abierta'), pasaFiltro(abierta, 'por_timbrar'), pasaFiltro(abierta, 'falta_corte')])
      .toEqual([false, true, false, false]);
  });

  it('se timbra desde el día siguiente a su cierre, también al cortarse en fin de mes', () => {
    expect(seTimbraDesde({ hasta: '2027-01-10' })).toBe('2027-01-11');
    // Lunes 29 a miércoles 31 de marzo de 2027: se corta en el mes, y se timbra el jueves 1 de abril.
    expect(seTimbraDesde({ hasta: '2027-03-31' })).toBe('2027-04-01');
  });

  it('un día a media semana es de su semana (una liga lo abre), y el de otra sucursal no', () => {
    expect([cubre(CERRADA, { sucursal: '04', fecha: '2026-12-16' }), cubre(CERRADA, { sucursal: '04', fecha: '2026-12-14' }), cubre(CERRADA, { sucursal: '04', fecha: '2026-12-21' })])
      .toEqual([true, true, false]);
    expect(cubre(CERRADA, { sucursal: '05', fecha: '2026-12-16' })).toBe(false);
    expect([cubre(dia(), { sucursal: '04', fecha: '2026-12-10' }), cubre(dia(), { sucursal: '04', fecha: '2026-12-11' })]).toEqual([true, false]);
  });

  it('«sin venta» no nombra los días que la semana cubre; sí el día que le falta a una sucursal diaria', () => {
    const faltan = sinVenta([ABIERTA], ['04', '05'], { from: '2027-01-04', to: '2027-01-06' });
    expect(faltan).toHaveLength(3);
    expect(faltan.every((f) => !/^Yur/.test(f))).toBe(true);
  });
});

describe('[CSU.GL.6.3] lo que dice el panel de una semana', () => {
  it('abierta: cuándo cierra y desde cuándo se timbra, con sus días', () => {
    const s = queSigue(detalle(ABIERTA), 'kepler') ?? '';
    expect(s).toContain('domingo, 10 de enero');
    expect(s).toContain('lunes, 11 de enero');
    expect(queSigue(detalle(ABIERTA), null)).toBe(s);
  });

  it('cerrada y fuera de la Suite: se timbra en Kepler como semanal, del lunes al domingo', () => {
    expect(queSigue(detalle(CERRADA), 'kepler')).toBe('Tímbrala en Kepler como semanal, con los tickets del 14/12/26 al 20/12/26.');
  });

  it('con un corte sin cerrar, la caja dice de qué día es su turno', () => {
    const d = detalle({ ...CERRADA, estado: 'falta_corte' }, { cajas: [
      { caja: 2, apertura: '7', cerrada: false, fecha: '2026-12-15', deben: cero, esperan: c(3, 300) },
      { caja: 1, apertura: '9', cerrada: true, fecha: '2026-12-15', deben: c(5, 500), esperan: cero },
    ] });
    expect(queSigue(d, 'kepler')).toBe('Falta cerrar la caja 2 del 15/12/26. Después se timbra en Kepler.');
  });

  it('la lectura de la cifra dice que la semana abierta va hasta ayer', () => {
    expect(lectura({ ...ABIERTA, fuera: cero })).toBe('Es toda la venta de contado de la semana, hasta ayer.');
    expect(lectura(ABIERTA)).toMatch(/vendidos de contado, hasta ayer, .* ya tienen factura\.$/);
    expect(lectura({ ...CERRADA, fuera: cero })).toBe('Es toda la venta de contado de la semana.');
    expect(lectura(dia({ fuera: cero }))).toBe('Es toda la venta de contado del día.');
  });

  it('un pedido de semana se nombra de lunes a domingo; el de un día, por su día', () => {
    expect(ventaDe({ fecha: '2026-12-20', desde: '2026-12-14' })).toBe('semana del lunes, 14 de diciembre al domingo, 20 de diciembre');
    expect(ventaDe(CERRADA)).toBe('semana del lunes, 14 de diciembre al domingo, 20 de diciembre');
    expect(ventaDe({ fecha: '2026-12-10' })).toBe('venta del jueves, 10 de diciembre');
  });

  it('cada ticket de la semana lleva su día, y se puede buscar por él', () => {
    const [t] = ticketsDelGrupo([ticket({ fecha: '2026-12-15' })], 'deben');
    expect(t.fecha).toBe('2026-12-15');
    expect(camposDelTicket(t)).toContain('15/12/26');
    const [d] = ticketsDelGrupo([ticket()], 'deben');
    expect(d.fecha).toBeUndefined();
    expect(camposDelTicket(d)).toHaveLength(6);
  });
});

describe('[CSU.GL.6.3] hasta cuándo se pide la semana desde aquí', () => {
  const ENCENDIDA: PedidosFacturaGlobalDto = { sucursales: [{ codigo: '04', puede: true, tope_lleno: false }], desde: '2026-12-21', desde_semana: '2026-12-20', pedidos: [] };
  const accion = (d: DiaFacturaGlobalDto, ps: PedidosFacturaGlobalDto = ENCENDIDA) => accionDe({ dia: d, pedido: undefined, pedidos: ps, permiso: true, ahora: 0 });

  it('la semana se mide con su propio límite: la que cerró ese día todavía se pide; un día de la misma fecha, ya no', () => {
    expect(accion(CERRADA)).toBe('timbrar');
    expect(accion(dia({ fecha: '2026-12-20' }))).toBe('tarde');
    expect(accion(CERRADA, { ...ENCENDIDA, desde_semana: '2026-12-21' })).toBe('tarde');
  });

  it('sin su límite (un servidor anterior), la semana usa el de los días', () => {
    expect(accion(CERRADA, { ...ENCENDIDA, desde_semana: undefined })).toBe('tarde');
  });

  it('la semana abierta no ofrece nada', () => {
    expect(accion(ABIERTA)).toBeNull();
  });
});

const RUTA = '/finance/cortes-sucursales/factura-global';
const LISTA: FacturaGlobalDto = {
  alcance: { todas: true, sucursales: [] }, periodo: { from: '2026-12-14', to: '2026-12-20' },
  dias: [CERRADA, { ...ABIERTA, sucursal: '05' }, dia({ sucursal: '01', fecha: '2026-12-20' })],
};
const SEMANA: DiaFacturaGlobalDetalleDto = detalle(CERRADA, {
  tickets: [ticket({ fecha: '2026-12-15' }), ticket({ documento: 'UD1002-0000004', caja: 2, fecha: '2026-12-17' })],
  cajas: [{ caja: 1, apertura: '9', cerrada: true, fecha: '2026-12-15', deben: c(1, 100), esperan: cero }],
  dias: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].map((fecha) => ({
    fecha, cortes: fecha === '2026-12-14' ? { cerrados: 0, total: 0 } : { cerrados: 2, total: 2 }, vendidos: cero, deben: fecha === '2026-12-14' ? cero : c(10, 1000), esperan: cero, fuera: cero,
  })),
});
const PEDIDO: PedidoFacturaGlobalDto = {
  id: 'p1', sucursal: '04', fecha: '2026-12-20', desde: '2026-12-14', periodicidad: 'semanal', estado: 'rechazado', tickets: 70, importe: 7000, folio: null, uuid: null,
  poliza: null, total: null, nota: 'Kepler no la hizo', pidio: null, pedida: '2026-12-21T16:00:00Z', cambio: '2026-12-21T16:01:00Z',
};

function montar(query: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [FinanzasFacturaGlobalComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load({ FINANCE_CORTES_VER: true }, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasFacturaGlobalComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne((r) => r.url.endsWith(`${RUTA}/pedidos`)).flush({ sucursales: [], desde: '2026-12-21', desde_semana: '2026-12-20', pedidos: [PEDIDO] });
  http.expectOne((r) => r.url.endsWith(RUTA)).flush(LISTA);
  fixture.detectChanges();
  return { fixture, http, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

describe('[CSU.GL.6.3] la pestaña con una sucursal semanal', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('la semana es un renglón con sus días; la abierta dice desde cuándo se timbra y su total es «hasta ahora»', () => {
    const { c, el } = montar();
    expect(c.visibles().map((r) => [r.sucursal, r.dia.estado])).toEqual([['01', 'por_timbrar'], ['04', 'por_timbrar'], ['05', 'semana_abierta']]);
    const celdas = (etiqueta: string) => [...el.querySelectorAll(`td[data-label="${etiqueta}"]`)].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim());
    // Cuánto lleva esperando depende de hoy: se lee sólo el periodo y la marca de semanal.
    const periodos = [...el.querySelectorAll('td[data-label="Día de venta"] .num')].map((x) => x.textContent?.trim());
    expect(periodos).toEqual(['20/12/26', '14/12/26 al 20/12/26', '04/01/27 al 10/01/27']);
    expect(celdas('Día de venta').map((x) => x.includes('Semanal'))).toEqual([false, true, true]);
    expect([...el.querySelectorAll('td[data-label="Estado"]')][2]?.querySelector('.fg-ico')?.textContent?.trim()).toBe('Semana abierta');
    expect([...el.querySelectorAll('td[data-label="Estado"] .fg-sub')].map((x) => x.textContent?.trim())[2]).toBe('se timbra desde el 11/01/27');
    expect(celdas('Total con impuestos')[2]).toMatch(/hasta ahora$/);
    expect(c.hastaAhora()).toBe(true);
    expect(c.kpis().map((k) => k.label)).toEqual(['Listas para timbrar', 'Falta un corte', 'Semana abierta']);
    expect(c.faltaVenta().some((f) => /^Yur/.test(f))).toBe(false);
  });

  it('el panel de la semana: «Por día» en lugar de «Por caja», cada ticket con su día, y el pedido de la semana', () => {
    const { c, http, fixture, el } = montar();
    c.abrir(c.visibles().find((r) => r.sucursal === '04'));
    const d = http.expectOne((r) => r.url.endsWith(`${RUTA}/dia`));
    expect([d.request.params.get('sucursal'), d.request.params.get('fecha')]).toEqual(['04', '2026-12-20']);
    d.flush(SEMANA);
    fixture.detectChanges();
    expect(c.subtituloPanel()).toBe('Semana del lunes, 14 de diciembre al domingo, 20 de diciembre');
    const titulos = [...document.querySelectorAll('h3')].map((h) => (h.textContent ?? '').trim());
    expect(titulos).toContain('Por día');
    expect(titulos).not.toContain('Por caja');
    const cortes = [...document.querySelectorAll('td[data-label="Cortes"]')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(cortes).toEqual(['Sin venta de contado', ...Array(6).fill('2 cortes cerrados')]);
    expect(c.semanal()).toBe(true);
    expect(c.ticketsVisibles().map((t) => t.fecha)).toEqual(['2026-12-15', '2026-12-17']);
    expect(c.pedido()?.id).toBe('p1');
    expect(el.querySelector('[aria-label="Total de los días"]')).not.toBeNull();
  });

  it('una liga con un día a media semana abre su semana, y lo marca en la lista', () => {
    const { c, http, fixture } = montar({ abre: '04', fecha: '2026-12-16' });
    const d = http.expectOne((r) => r.url.endsWith(`${RUTA}/dia`));
    expect(d.request.params.get('fecha')).toBe('2026-12-16');
    d.flush(SEMANA);
    fixture.detectChanges();
    expect(c.abierto()?.id).toBe('04|2026-12-20');
    expect(c.pedido()?.id).toBe('p1');
  });
});
