import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Type, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DefaultUrlSerializer, Router, UrlTree, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CajaDelPanel, DetalleTicket, DetalleTurno, PanelBase, PanelResumen, PanelTickets, PanelTurnos, PanelVentas, TicketDelPanel, TurnoDelPanel } from '@megadulces/contracts/pos/panel-caja';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { PvCajerasComponent } from './pv-cajeras.component';
import { PvDetalleComponent } from './pv-detalle.component';
import { PuntoDeVentaEstado } from './pv-estado.service';
import { PvResumenComponent } from './pv-resumen.component';
import { fechaMx, contraAntes, diferencia, enPeriodo, porRevisar, quienAutorizo, turnoDeCaja } from './pv-textos';
import { PuntoDeVentaComponent } from './pv-shell.component';
import { PvTicketsComponent } from './pv-tickets.component';
import { PvTurnosComponent } from './pv-turnos.component';
import { PvVentasComponent } from './pv-ventas.component';

/** `[PDV.PV]` DM — «Punto de venta» en pantalla. Los importes esperados están escritos a mano, no calculados con el código. */
const DIA = '2027-01-05', A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'aaaaaaaa-0000-4000-8000-000000000002';
const base: PanelBase = { desde: DIA, hasta: DIA, practica: true, generated_at: '', freshness: { data_as_of: null, status: 'unknown' } as unknown as PanelBase['freshness'], sucursales: ['01', '08'] };
const caja = (o: Partial<CajaDelPanel> = {}): CajaDelPanel => ({
  device_id: A, warehouse_code: '01', nombre: 'Caja 1', tickets: 3, vendido: 300, en_gaveta: 1200, propio: false,
  turno: { seq: 1, cajera: 'ANA', cajera_nombre: 'Ana Ruiz', abierto_at: DIA + 'T15:00:00.000Z', cerrado_at: null }, ...o,
});
const turno = (o: Partial<TurnoDelPanel> = {}): TurnoDelPanel => ({
  seq: 1, cajera: 'ANA', cajera_nombre: 'Ana Ruiz', abierto_at: DIA + 'T15:00:00.000Z', cerrado_at: DIA + 'T21:00:00.000Z', device_id: A, warehouse_code: '01', caja: 'Caja 1', propio: false,
  fondo: 500, cobrado: 1000, devuelto: 100, retirado: 400, esperado: 1000, sin_corte: false, contado: 950, diferencia: -50, esperado_en_el_corte: 1000, ...o,
});
const resumen = (o: Partial<PanelResumen> = {}): PanelResumen => ({
  ...base, tickets: 3, vendido: 300, vendido_antes: 250, cancelados: { tickets: 1, importe: 40 }, devueltos: { tickets: 1, importe: 20 }, cajas: [caja()],
  cortes: { total: 2, con_diferencia: 1, faltante: 50, sobrante: 0 }, actos: [], actos_completos: true, cortes_por_revisar: [], ...o,
});
const acto = (seq: number, o: object = {}) => ({
  device_id: A, seq, ticket_id: 't' + seq, nombre: 'PALETA', kind: 'renglon_quitado', warehouse_code: '01', actor: 'ANA', occurred_at: `${DIA}T18:${String(seq).padStart(2, '0')}:00.000Z`,
  importe_con_impuestos: 10, folio: null, autorizacion_comprobada: 'central', ...o,
}) as unknown as PanelResumen['actos'][number];
const ticket = (id: string, o: Partial<TicketDelPanel> = {}): TicketDelPanel => ({
  device_id: A, ticket_id: id, folio: 'C1-' + id, at: DIA + 'T18:00:00.000Z', warehouse_code: '01', caja: 'Caja 1', cajera: 'ANA', cajera_nombre: 'Ana Ruiz', productos: 2, formas: ['efectivo'], total: 100, estado: 'cobrado', ...o,
});

type Contesta = (ruta: string, p: HttpParams) => Observable<unknown>;
let contesta: Contesta, pedidas: { ruta: string; p: HttpParams }[], navego: string[], enUrl: string, fx: ComponentFixture<unknown>, est: PuntoDeVentaEstado;
const texto = () => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
const boton = (t: string) => [...fx.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as HTMLButtonElement;
async function pinta(n = 4) { for (let i = 0; i < n; i++) { fx.detectChanges(); await new Promise((r) => setTimeout(r)); } }
async function abrir<T>(c: Type<T>, antes?: () => void): Promise<T> {
  TestBed.configureTestingModule({ imports: [c], providers: [
    PuntoDeVentaEstado, { provide: Router, useValue: { get url() { return enUrl; }, parseUrl: (u: string) => new DefaultUrlSerializer().parse(u), navigateByUrl: async (u: UrlTree) => { navego.push(u.toString()); return true; } } },
    { provide: HttpClient, useValue: { get: (u: string, o?: { params?: HttpParams }) => { const ruta = u.split('/commercial/pos/')[1] ?? u; pedidas.push({ ruta, p: o?.params ?? new HttpParams() }); return contesta(ruta, o?.params ?? new HttpParams()); } } },
  ] });
  est = TestBed.inject(PuntoDeVentaEstado); antes?.();
  const f = TestBed.createComponent(c); fx = f; await pinta();
  return f.componentInstance;
}
const caido = () => throwError(() => new HttpErrorResponse({ status: 500 }));
// jsdom no lo trae y la barra de secciones lo llama.
Element.prototype.scrollIntoView ??= () => undefined;
beforeEach(() => { pedidas = []; navego = []; enUrl = '/tienda/punto-de-venta'; });
afterEach(() => { fx?.destroy(); TestBed.resetTestingModule(); });

describe('[PDV.PV] los textos', () => {
  it('el periodo y la comparación dicen contra qué se compara', () => {
    expect([enPeriodo({ desde: DIA, hasta: DIA }), enPeriodo({ desde: '2026-12-30', hasta: DIA })]).toEqual(['hoy', 'en 7 días']);
    expect(contraAntes({ desde: DIA, hasta: DIA, vendido_antes: 1234.5 })).toBe('ayer a esta hora, $1,234.50');
    expect(contraAntes({ desde: '2026-12-30', hasta: DIA, vendido_antes: 0 })).toBe('los 7 días anteriores, $0.00');
  });

  it('un nombre que nadie comprobó no se lee como un hecho', () => {
    expect(quienAutorizo({ autorizo: 'Ivette', comprobada: 'central', a_distancia: false })).toBe('Autorizó Ivette');
    expect(quienAutorizo({ autorizo: 'Ivette', comprobada: 'central', a_distancia: true })).toBe('Autorizó a distancia Ivette');
    expect(quienAutorizo({ autorizo: 'Ivette', comprobada: 'caja', a_distancia: false })).toContain('sin conexión');
    for (const a of [null, {}, { autorizo: 'Ivette', comprobada: 'nadie', a_distancia: false } as const, { autorizo: 'Ivette', comprobada: 'nadie', a_distancia: true } as const]) expect(quienAutorizo(a)).not.toContain('Ivette');
  });

  it('la diferencia: cuadró, faltó, sin contar y cerrado sin contar son cuatro cosas', () => {
    expect([turno({ diferencia: 0 }), turno(), turno({ diferencia: null, cerrado_at: null }), turno({ diferencia: null, sin_corte: true })].map(diferencia)).toEqual(['Cuadró', '−$50.00', 'Sin contar', 'Se cerró sin contar']);
  });

  it('el turno de una caja, contra el día de México', () => {
    const t = caja().turno!;
    expect(turnoDeCaja(null, DIA).que).toBe('Nunca ha abierto turno');
    expect(turnoDeCaja(t, DIA)).toEqual({ que: 'Abierto desde las 09:00', detalle: 'Ana Ruiz' });
    // 03:00 UTC del 6 es 21:00 del 5 en México.
    expect(turnoDeCaja({ ...t, cerrado_at: '2027-01-06T03:00:00.000Z' }, DIA).que).toBe('Cerrado a las 21:00');
    expect(turnoDeCaja({ ...t, cerrado_at: '2027-01-04T21:00:00.000Z' }, DIA).que).toBe('Sin turno hoy');
  });

  it('«Para revisar» mezcla actos y cortes por hora, con su destino', () => {
    const l = porRevisar({ cajas: [caja()], actos: [acto(1), acto(3, { kind: 'gaveta_abierta', motivo: 'manual' }), acto(4, { kind: 'ticket_en_espera' })], cortes_por_revisar: [turno({ cerrado_at: DIA + 'T18:02:00.000Z' })] });
    expect(l.map((x) => [x.que, x.ticket])).toEqual([['Ticket en espera sin cobrar', null], ['Gaveta abierta sin venta', null], ['Faltó efectivo en el corte', null], ['Producto quitado del ticket', 't1']]);
    expect(l[2].monto).toBe('$50.00');
    expect(l[0].donde).not.toMatch(/\b01\b/); // la sucursal, por su nombre
  });
});

describe('[PDV.PV] Resumen', () => {
  it('abre con lo vendido hoy y cada cifra lleva a su lista', async () => {
    contesta = () => of(resumen());
    const c = await abrir(PvResumenComponent);
    for (const t of ['$300.00', '3 tickets', 'ayer a esta hora, $250.00', '1 de 1 caja', '$1,200.00 en gavetas', '1 de 2', 'faltaron $50.00', '$60.00, no suman a lo vendido']) expect(texto()).toContain(t);
    c.abrirCifra('ventas'); c.abrirCifra('aparte'); expect(est.filtro().estado).toBe('no_vendido');
    c.abrirCifra('cortes'); expect(est.soloDiferencia()).toBe(true);
    c.abrirCifra('turnos'); expect(est.soloDiferencia()).toBe(false);
    expect(navego.map((u) => u.split('/').pop())).toEqual(['ventas', 'tickets', 'turnos', 'turnos']);
    // Con la pantalla partida, abrir una cifra no cierra lo que está al lado.
    enUrl = '/tienda/punto-de-venta(panel:tienda/arqueo)'; c.abrirCifra('ventas');
    expect(navego.at(-1)).toBe('/tienda/punto-de-venta/ventas(panel:tienda/arqueo)');
  });

  it('corte ciego: el turno propio no enseña cuánto debe haber, ni en la caja ni en la suma', async () => {
    contesta = () => of(resumen({ cajas: [caja({ propio: true, en_gaveta: null }), caja({ device_id: B, nombre: 'Caja 2', en_gaveta: 700 })] }));
    await abrir(PvResumenComponent);
    expect(texto()).toContain('Es tu turno: se ve al cortar'); expect(texto()).toContain('$700.00 en gavetas, sin contar la tuya');
  });

  it('seis a la vista y el resto a un clic, con su conteo; un renglón abre su ticket', async () => {
    contesta = () => of(resumen({ actos: Array.from({ length: 8 }, (_, i) => acto(i + 1)) }));
    await abrir(PvResumenComponent);
    const filas = () => fx.nativeElement.querySelectorAll('.pv-fila').length;
    expect(filas()).toBe(6); boton('Ver los 8').click(); await pinta(); expect(filas()).toBe(8);
    fx.nativeElement.querySelector('.pv-fila').click();
    expect(est.detalle()).toEqual({ k: 'ticket', device: A, ticket: 't8', seq: 8 });
  });

  it('un tope alcanzado se dice; sin caja no hay ceros; una falla se ve como falla', async () => {
    contesta = () => of(resumen({ actos: [acto(1)], actos_completos: false })); await abrir(PvResumenComponent);
    expect(texto()).toContain('más movimientos de los que caben');
    fx.destroy(); TestBed.resetTestingModule(); contesta = () => of(resumen({ cajas: [] })); await abrir(PvResumenComponent);
    expect(texto()).toContain('Ninguna caja registrada'); expect(texto()).not.toContain('$0.00');
    fx.destroy(); TestBed.resetTestingModule(); contesta = caido; await abrir(PvResumenComponent);
    expect(texto()).not.toContain('$'); contesta = () => of(resumen()); boton('Reintentar').click(); await pinta(); expect(texto()).toContain('$300.00');
  });

  it('cambiar de periodo suelta la respuesta vieja: «Hoy» no pinta los 30 días que llegaron tarde', async () => {
    const lenta = new Subject<unknown>();
    contesta = () => lenta; await abrir(PvResumenComponent, () => est.dias.set('30'));
    contesta = () => of(resumen({ vendido: 11 })); est.dias.set('1'); await pinta();
    lenta.next(resumen({ vendido: 99999 })); await pinta();
    expect(texto()).toContain('$11.00'); expect(texto()).not.toContain('99,999');
    const [a, b] = [pedidas[0].p, pedidas.at(-1)!.p];
    expect(b.get('from')).toBe(b.get('to')); expect(b.get('to')).toBe(fechaMx(new Date()));
    expect((Date.parse(a.get('to')!) - Date.parse(a.get('from')!)) / 86_400_000).toBe(29);
  });
});

describe('[PDV.PV] Tickets', () => {
  const pagina = (tickets: TicketDelPanel[], o: Partial<PanelTickets> = {}): PanelTickets => ({ ...base, total: tickets.length, vendido: 100, offset: 0, tickets, ...o });

  it('los filtros van al servidor, con los de otra sección puestos, y se quitan uno por uno', async () => {
    contesta = () => of(pagina([ticket('1')]));
    await abrir(PvTicketsComponent, () => { est.sucursal.set('08'); est.filtro.set({ q: 'pal', forma: 'efectivo', estado: 'cobrado', hora: 14, producto: { codigo: 'P1', nombre: 'PALETA' } }); });
    const p = pedidas[0].p;
    expect(['warehouse', 'q', 'method', 'status', 'hour', 'product'].map((k) => p.get(k))).toEqual(['08', 'pal', 'efectivo', 'cobrado', '14', 'P1']);
    boton('De 14 a 15 h').click(); await pinta(); expect(pedidas.at(-1)!.p.get('hour')).toBeNull(); expect(pedidas.at(-1)!.p.get('product')).toBe('P1');
  });

  it('las 0 horas también son un filtro', async () => {
    contesta = () => of(pagina([])); await abrir(PvTicketsComponent, () => est.filtro.update((f) => ({ ...f, hora: 0 })));
    expect(pedidas[0].p.get('hour')).toBe('0'); boton('Quitar los filtros').click(); await pinta(); expect(pedidas.at(-1)!.p.get('hour')).toBeNull();
    expect(texto()).toContain('Sin tickets en este periodo');
  });

  it('«Ver más» sigue donde se quedó el servidor, no repite tickets y termina', async () => {
    contesta = (_r, p) => of(p.get('offset') === '2' ? pagina([ticket('2'), ticket('3')], { total: 5, offset: 2 }) : p.get('offset') === '4' ? pagina([], { total: 5, offset: 4 }) : pagina([ticket('1'), ticket('2')], { total: 5 }));
    await abrir(PvTicketsComponent);
    const folios = () => [...fx.nativeElement.querySelectorAll('.pv-abre')].map((b: HTMLElement) => b.textContent);
    expect(texto()).toContain('Se ven 2 de 5'); boton('Ver más').click(); await pinta(); expect(folios()).toEqual(['C1-1', 'C1-2', 'C1-3']);
    boton('Ver más').click(); await pinta(); expect(boton('Ver más')).toBeUndefined();
  });

  it('buscar espera a que se deje de teclear y manda una sola consulta', async () => {
    contesta = () => of(pagina([ticket('1')])); const c = await abrir(PvTicketsComponent); const n = pedidas.length;
    for (const t of ['p', 'pa', 'pal ']) c.teclea(t);
    await vi.waitFor(async () => { await pinta(1); expect(pedidas.length).toBe(n + 1); }); expect(pedidas.at(-1)!.p.get('q')).toBe('pal');
  });
});

describe('[PDV.PV] Turnos y efectivo', () => {
  const pagina = (turnos: TurnoDelPanel[], total = turnos.length): PanelTurnos => ({ ...base, total, offset: 0, turnos });

  it('la cuenta completa por turno; en el propio no viaja ni se inventa el esperado', async () => {
    contesta = () => of(pagina([turno(), turno({ seq: 9, propio: true, cerrado_at: null, cobrado: null, devuelto: null, esperado: null, contado: null, diferencia: null })]));
    await abrir(PvTurnosComponent);
    const [a, b] = [...fx.nativeElement.querySelectorAll('tbody tr')].map((f: HTMLElement) => [...f.querySelectorAll('td')].map((d) => (d.textContent ?? '').trim()));
    expect(a.slice(2)).toEqual(['$500.00', '$1,000.00', '$100.00', '$400.00', '$1,000.00', '$950.00', '−$50.00']);
    expect(b.slice(2)).toEqual(['$500.00', 'Es tu turno', 'Es tu turno', '$400.00', 'Se ve al cortar', 'Sin contar', 'Sin contar']);
  });

  it('«Sólo cortes con diferencia» lo resuelve el servidor y el vacío ofrece salida', async () => {
    contesta = (_r, p) => of(pagina(p.get('only_diff') ? [] : [turno()])); await abrir(PvTurnosComponent, () => est.soloDiferencia.set(true));
    expect(pedidas[0].p.get('only_diff')).toBe('true'); boton('Ver todos los turnos').click(); await pinta(); expect(texto()).toContain('Se ven 1 de 1 turno');
  });
});

describe('[PDV.PV] Ventas', () => {
  const ventas = (o: Partial<PanelVentas> = {}): PanelVentas => ({
    ...base, vendido: 300, tickets: 3, por_hora: [{ hora: 0, tickets: 1, vendido: 100 }, { hora: 14, tickets: 2, vendido: 200 }],
    por_producto: [{ codigo: 'P1', nombre: 'PALETA', tickets: 3, vendido: 300 }], por_forma: [{ forma: 'efectivo', tickets: 3, vendido: 300 }], ...o,
  });

  it('cada barra abre sus tickets cobrados', async () => {
    contesta = () => of(ventas()); await abrir(PvVentasComponent); expect(texto()).toContain('Los tres cuadros suman lo mismo.');
    boton('0 a 1 h').click(); expect(est.filtro()).toMatchObject({ hora: 0, estado: 'cobrado', producto: null });
    boton('PALETA').click(); expect(est.filtro()).toMatchObject({ hora: null, producto: { codigo: 'P1', nombre: 'PALETA' }, estado: 'cobrado' });
    boton('Efectivo').click(); expect(est.filtro()).toMatchObject({ forma: 'efectivo', producto: null }); expect(navego.length).toBe(3);
  });

  it('NEGATIVA: si un cuadro no suma el total, lo dice', async () => {
    contesta = () => of(ventas({ por_forma: [{ forma: 'efectivo', tickets: 2, vendido: 250 }] })); await abrir(PvVentasComponent);
    expect(texto()).toContain('«Por forma de pago» suma $250.00'); expect(texto()).not.toContain('suman lo mismo');
  });
});

describe('[PDV.PV] el detalle', () => {
  const T: DetalleTicket = { ...ticket('1', { estado: 'devuelto' }), cliente: 'PÚBLICO', renglones: [{ codigo: 'P1', nombre: 'PALETA', unidad: 'PZA', cantidad: 2, precio: 50, importe: 100 }],
    pagos: [{ forma: 'efectivo', recibido: 200, aplicado: 100, cambio: 100, referencia: null }], cierre: { at: DIA + 'T19:00:00.000Z', motivo: 'Producto dañado', autorizo: 'Ivette', comprobada: 'central', a_distancia: false },
    quitados: [{ at: DIA + 'T18:00:00.000Z', nombre: 'CHICLE', importe: 8, motivo: null, una_pieza: false, corregido: true }], copias: 1, estuvo_en_espera: true, seq: 7 };
  const U: DetalleTurno = { ...turno(), tickets: 3, contado_por: 'Ana Ruiz', apertura: null, corte: { autorizo: 'Ivette', comprobada: 'central', a_distancia: false }, retiros: [{ folio: 'R-1', monto: 400, at: DIA + 'T20:00:00.000Z', autorizo: 'Ivette', comprobada: 'central', a_distancia: false }] };
  beforeEach(() => { contesta = (r) => (r.includes('/tickets/') ? of(T) : of(U)); });

  it('el ticket enseña productos, pago, cambio, quién lo autorizó y lleva a su turno', async () => {
    await abrir(PvDetalleComponent, () => est.detalle.set({ k: 'ticket', device: A, ticket: '1', seq: 0 })); await pinta();
    const t = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
    for (const x of ['Devuelto: Producto dañado.', 'Autorizó Ivette', '2 PZA × $50.00', 'Recibió $200.00, cambio $100.00', 'Corrección en 15 s, sin supervisor', 'PÚBLICO', 'Estuvo en espera']) expect(t()).toContain(x);
    ([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Ver el turno de Ana Ruiz')) as HTMLButtonElement).click(); await pinta();
    expect(est.detalle()).toEqual({ k: 'turno', device: A, seq: 7 }); expect(pedidas.at(-1)!.ruta).toBe(`panel/shifts/${A}/7`);
    for (const x of ['Faltaron $50.00 en el corte.', 'R-1', '$400.00', 'No quedó registrado quién autorizó']) expect(t()).toContain(x);
    expect(t()).not.toContain('Avisa a Sistemas');
  });

  it('si la caja anotó otro esperado en su corte, se dice', async () => {
    contesta = () => of({ ...U, esperado_en_el_corte: 980 }); await abrir(PvDetalleComponent, () => est.detalle.set({ k: 'turno', device: A, seq: 1 })); await pinta();
    expect(document.body.textContent).toContain('$980.00'); expect(document.body.textContent).toContain('Avisa a Sistemas');
  });

  it('un producto quitado de un ticket sin cobrar no es un error: se ofrece su turno', async () => {
    contesta = () => throwError(() => new HttpErrorResponse({ status: 404 })); await abrir(PvDetalleComponent, () => est.detalle.set({ k: 'ticket', device: A, ticket: '1', seq: 5 })); await pinta();
    expect(document.body.textContent).toContain('Ese ticket no se ha cobrado');
  });
});

describe('[PDV.PV] Por cajera', () => {
  it('usa el periodo y la sucursal de la pantalla, y trae las sucursales si se entró directo', async () => {
    contesta = (r) => (r.startsWith('panel/') ? of(resumen()) : new Subject()); await abrir(PvCajerasComponent, () => { est.sucursal.set('08'); est.dias.set('7'); });
    expect(est.base()?.sucursales).toEqual(['01', '08']);
    const otras = pedidas.filter((x) => !x.ruta.startsWith('panel/')); expect(otras.length).toBeGreaterThanOrEqual(3);
    for (const x of otras) expect([x.ruta, x.p.get('warehouse')]).toEqual([x.ruta, '08']);
  });
});

describe('[PDV.PV] la pantalla entera, con su enrutador', () => {
  async function entrar(url: string, permisos: string[]) {
    const puede = (p: string) => permisos.includes(p);
    const user = signal({ username: 'ivette', permissions: Object.fromEntries(permisos.map((p) => [p, true])) });
    TestBed.configureTestingModule({ providers: [
      { provide: AuthService, useValue: { user } },
      { provide: PermissionsService, useValue: { has: puede, hasExplicit: puede, hasAny: (l: string[]) => l.some(puede), isAdmin: () => false } },
      { provide: HttpClient, useValue: { get: (u: string, o?: { params?: HttpParams }) => { const ruta = u.split('/commercial/pos/')[1] ?? u; pedidas.push({ ruta, p: o?.params ?? new HttpParams() }); return contesta(ruta, o?.params ?? new HttpParams()); } } },
      provideRouter([{ path: 'tienda/punto-de-venta', component: PuntoDeVentaComponent, children: [
        { path: '', component: PvResumenComponent }, { path: 'tickets', component: PvTicketsComponent }, { path: 'turnos', component: PvTurnosComponent }, { path: 'ventas', component: PvVentasComponent },
      ] }]),
    ] });
    const h = await RouterTestingHarness.create(url); fx = h.fixture as ComponentFixture<unknown>; await pinta();
  }
  const responde: Contesta = (r) => of(r.startsWith('panel/tickets') ? { ...base, total: 1, vendido: 100, offset: 0, tickets: [ticket('1')] } : r.startsWith('panel/shifts') ? { ...base, total: 1, offset: 0, turnos: [turno()] } : resumen());

  it('el periodo y la sucursal elegidos siguen puestos al cambiar de sección', async () => {
    contesta = responde; await entrar('/tienda/punto-de-venta', ['STORE_POS_PANEL_VER']);
    expect(texto()).toContain('Simulación: no cuenta como venta real'); expect(fx.nativeElement.querySelector('.pv-suc')).toBeTruthy();
    boton('7 días').click(); await pinta(); const p = pedidas.at(-1)!.p;
    await TestBed.inject(Router).navigateByUrl('/tienda/punto-de-venta/tickets'); await pinta();
    expect(texto()).toContain('C1-1'); expect(pedidas.at(-1)!.ruta).toBe('panel/tickets'); expect(pedidas.at(-1)!.p.get('from')).toBe(p.get('from'));
  });

  it('«Por cajera» sólo sale con su llave; con una sola sucursal no hay nada que elegir', async () => {
    contesta = () => of({ ...resumen(), sucursales: ['08'], practica: false }); await entrar('/tienda/punto-de-venta', ['STORE_POS_PANEL_VER']);
    expect(texto()).toContain('Turnos y efectivo'); expect(texto()).not.toContain('Por cajera');
    expect(fx.nativeElement.querySelector('.pv-suc')).toBeNull(); expect(texto()).not.toContain('Simulación');
  });
});
