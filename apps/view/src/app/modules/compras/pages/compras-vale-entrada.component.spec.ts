import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { BandejaValeEntrada, DestinoDelVale, FacturaPorRegistrar } from '@megadulces/contracts/http/supplier-delivery-notice';
import { ComprasValeEntradaComponent, diasDesde, filasPorRegistrar } from './compras-vale-entrada.component';

/**
 * `[PQ.112.5]` N2.2 — el apartado «Vale de entrada»: Por registrar y Confirmadas. Monta la pantalla entera (compila la
 * plantilla). Vectores SINTÉTICOS (el repo es público).
 */
const d = (sucursal: string, o: Partial<DestinoDelVale> = {}): DestinoDelVale =>
  ({ sucursal, supplier_code: 'PRV01', supplier_name: 'PROVEEDOR UNO', open_oc: 2, can_confirm: true, ...o });
const fac = (n: number, destinations: DestinoDelVale[], o: Partial<FacturaPorRegistrar> = {}): FacturaPorRegistrar => ({
  uuid: `22222222-2222-4222-8222-22222222200${n}`, serie: 'A', folio: String(1000 + n), invoice_date: `2026-12-1${n}`,
  issuer_rfc: 'AAA010101AAA', issuer_name: `PROVEEDOR ${n}`,
  subtotal_before_tax: 90 * n, discount_before_tax: 0, taxes: 10 * n, total_with_tax: 100 * n, sat_status: 'vigente', concept_count: 3,
  destinations, ...o,
});
const BANDEJA = (o: Partial<BandejaValeEntrada> = {}): BandejaValeEntrada => ({
  window_days: 15, confirmed_window_days: 30, visible_sucursales: null,
  pending: [
    fac(1, [d('01'), d('08')]),
    fac(2, [d('01', { can_confirm: false })]),
    fac(3, [d('03'), d('03', { supplier_code: 'PRV02' })]),
  ],
  pending_truncated: false,
  confirmed: [{
    id: 'aviso-1', sucursal: '01', supplier_code: 'PRV01', uuid: '22222222-2222-4222-8222-222222222009', serie: 'B', folio: '77',
    invoice_date: '2026-12-10', issuer_name: 'PROVEEDOR UNO',
    subtotal_before_tax: 450, discount_before_tax: 0, taxes: 50, total_with_tax: 500, lines: 4, linked_lines: 3,
    created_by: 'compras1', created_at: '2026-12-11T17:00:00.000Z', applied: null,
  }],
  confirmed_truncated: false, applied_measured: true, notes: [], ...o,
});

function montar(vista: 'pendientes' | 'confirmadas', q: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [ComprasValeEntradaComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: { vista }, queryParamMap: convertToParamMap(q) } } }],
  });
  const fixture = TestBed.createComponent(ComprasValeEntradaComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const ver = () => { fixture.detectChanges(); return (el.textContent ?? '').replace(/\s+/g, ' '); };
  const responder = (b: BandejaValeEntrada) => { http.expectOne((r) => r.url.endsWith('/compras/avisos-entrega/bandeja')).flush(b); fixture.detectChanges(); };
  return { fixture, c: fixture.componentInstance, el, http, ver, responder };
}

describe('[PQ.112.5] N2.2 — las facturas por registrar, como filas', () => {
  it('con sucursal: sólo las que pueden ir ahí, con sus OC y a dónde empareja', () => {
    const f = filasPorRegistrar(BANDEJA().pending, '01');
    expect(f.map((x) => x.factura)).toEqual(['A-1001', 'A-1002']);
    expect(f[0]).toMatchObject({ oc: 2, destino: { sucursal: '01', proveedor: 'PRV01', puede: true } });
    // Sin alcance de escritura en esa sucursal no se ofrece «Emparejar».
    expect(f[1].destino?.puede).toBe(false);
  });

  it('dos proveedores en la misma sucursal: no se elige uno a ciegas (la propuesta lo pregunta)', () => {
    const [f] = filasPorRegistrar(BANDEJA().pending, '03');
    expect(f.destino).toEqual({ sucursal: '03', proveedor: null, puede: true });
    expect(f.oc).toBe(4);
  });

  it('toda la red: cada factura una vez, sin sucursal elegida', () => {
    const f = filasPorRegistrar(BANDEJA().pending, '');
    expect(f).toHaveLength(3);
    expect(f.every((x) => x.destino === null && x.oc === null)).toBe(true);
  });

  it('los días se cuentan por día de México, no por hora', () => {
    expect(diasDesde('2026-12-03', '2026-12-18')).toBe(15);
    expect(diasDesde('2026-12-18', '2026-12-18')).toBe(0);
  });
});

describe('[PQ.112.5] N2.2 — la pantalla', () => {
  it('abre en Padre Hidalgo (la piloto) y cuenta sólo lo que espera ahí', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA());
    const t = m.ver();
    expect(t).toContain('Vale de entrada · Por registrar');
    expect(m.c.sucursal()).toBe('01');
    expect(m.c.filas()).toHaveLength(2);
    expect(t).toContain('A-1001');
    expect(t).not.toContain('A-1003');
    // El botón dice lo que la persona puede hacer en esa sucursal.
    const botones = [...m.el.querySelectorAll('a.p-button')].map((a) => a.textContent?.trim());
    expect(botones).toEqual(['Emparejar', 'Revisar']);   // la que más espera primero (11-dic antes que 12-dic)
    expect(t).toContain('$300.00');   // el pie: 100 + 200, lo visible
    // La factura no dice su sucursal: el universo de la tira es «pueden ir a», no «es de».
    expect(t).toContain('pueden ir a Padre Hidalgo');
    expect(t).not.toContain('hay más');
    expect(t).not.toContain('puede incluir ya aplicadas');
  });

  it('«Toda la red» cuenta facturas, no la suma de las sucursales (una cae en varias)', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA());
    const ops = m.c.opcionesSucursal();
    expect(ops[0]).toEqual({ label: 'Toda la red (3)', value: '' });
    const suma = ops.slice(1).reduce((s, o) => s + Number(/\((\d+)\)/.exec(o.label)![1]), 0);
    expect(suma).toBe(4);   // 01: 2 · 03: 1 · 08: 1 — por eso la red NO es la suma
    m.c.sucursal.set('');
    const t = m.ver();
    expect(t).toContain('Emparejar en');
    expect(t).toContain('Padre Hidalgo');
  });

  it('si la persona no ve la piloto, abre en toda la red', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA({ visible_sucursales: ['03'] }));
    expect(m.c.sucursal()).toBe('');
  });

  it('el tope del servidor y la liga sin medir se dicen en la tira, no se pintan como completos', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA({ pending_truncated: true, applied_measured: false }));
    const t = m.ver();
    expect(t).toContain('hay más, se ven las más nuevas');
    expect(t).toContain('puede incluir ya aplicadas');
  });

  it('una factura sin total no se suma como cero: el pie la dice', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA({ pending: [fac(1, [d('01')]), fac(2, [d('01')], { total_with_tax: null })] }));
    const t = m.ver();
    expect(t).toContain('$100.00');
    expect(t).toContain('1 sin desglose, no suman');
  });

  it('toda la red: la sucursal donde la persona no puede confirmar se marca «sólo ver»', () => {
    const m = montar('pendientes', { sucursal: '' });
    m.responder(BANDEJA());
    const ligas = [...m.el.querySelectorAll('a.ve-destino')].map((a) => a.getAttribute('aria-label'));
    expect(ligas).toContain('Revisar la factura A-1002 en Padre Hidalgo');
    expect(ligas).toContain('Emparejar la factura A-1001 en Padre Hidalgo');
    expect(m.ver()).toContain('(sólo ver)');
  });

  it('el día de lo confirmado es el de México: 23:30 del 11 en México viaja como 12 en UTC', () => {
    const m = montar('confirmadas');
    m.responder(BANDEJA());
    expect(m.c.diaMx('2026-12-12T05:30:00.000Z')).toBe('2026-12-11');
    expect(m.c.diaMx('2026-12-11T17:00:00.000Z')).toBe('2026-12-11');
  });

  it('buscar dice cuántas de cuántas', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA());
    m.c.busqueda.set('1002');
    expect(m.ver()).toContain('1 de 2');
  });

  it('confirmadas: nunca dice «registrado en Kepler» de lo que Kepler no aplicó', () => {
    const m = montar('confirmadas');
    m.responder(BANDEJA());
    const t = m.ver();
    expect(t).toContain('Vale de entrada · Confirmadas');
    expect(t).toContain('3 de 4');
    expect(t).toContain('Sin aplicar');
    expect(t).not.toMatch(/registrad[oa] en Kepler/i);
  });

  it('sin la liga medida, «Sin dato», no «Sin aplicar»', () => {
    const m = montar('confirmadas');
    m.responder(BANDEJA({ applied_measured: false }));
    const t = m.ver();
    expect(t).toContain('Sin dato');
    expect(t).not.toContain('Sin aplicar en Kepler 1');
  });

  it('si falla, lo dice y deja reintentar', () => {
    const m = montar('pendientes');
    m.http.expectOne((r) => r.url.endsWith('/compras/avisos-entrega/bandeja')).flush({ message: 'x' }, { status: 500, statusText: 'x' });
    expect(m.ver()).toContain('No se pudieron cargar las facturas');
  });
});

describe('[PQ.112.5] N2.3 — Emparejar y el aviso saben a qué lista volver', () => {
  it('«Emparejar» lleva la lista y la sucursal filtrada; el aviso confirmado, que viene de Confirmadas', () => {
    const m = montar('pendientes', { sucursal: '01' });
    m.responder(BANDEJA());
    const emparejar = [...m.el.querySelectorAll('a')].find((a) => a.getAttribute('aria-label') === 'Emparejar la factura A-1001 en Padre Hidalgo')!;
    const qs = new URLSearchParams(emparejar.getAttribute('href')!.split('?')[1]);
    expect([qs.get('uuid') !== null, qs.get('sucursal'), qs.get('from'), qs.get('from_branch')]).toEqual([true, '01', 'vale-entrada', '01']);
    expect(m.c.paramsVolver('vale-confirmadas')).toEqual({ from: 'vale-confirmadas', from_branch: '01' });
  });
});

describe('[PQ.112.5] N2.3 — los filtros: rango, importe, UUID y «En Kepler»', () => {
  const aplicado = {
    id: 'aviso-2', sucursal: '01', supplier_code: 'PRV01', uuid: '22222222-2222-4222-8222-222222222010', serie: 'B', folio: '78',
    invoice_date: '2026-12-12', issuer_name: 'PROVEEDOR UNO',
    subtotal_before_tax: 700, discount_before_tax: 0, taxes: 50, total_with_tax: 750, lines: 2, linked_lines: 2,
    created_by: 'compras2', created_at: '2026-12-13T17:00:00.000Z', applied: { folio: '0009001' },
  } as BandejaValeEntrada['confirmed'][number];

  it('el rango de la dirección recorta la tira, la tabla y el total por igual, y vuelve a la dirección', () => {
    const m = montar('pendientes', { sucursal: '01', desde: '2026-12-12', hasta: '2026-12-12' });
    const url = vi.spyOn(TestBed.inject(Location), 'replaceState');
    m.responder(BANDEJA());
    const t = m.ver();
    expect(m.c.filas().map((f) => f.factura)).toEqual(['A-1002']);
    expect(m.c.cifras()[0].value).toBe(1);
    expect(t).toContain('del 12/12/26');
    expect(m.c.ticketFilas().total).toBe(200);
    m.c.busqueda.set('1002');
    m.fixture.detectChanges();
    const qs = new URLSearchParams(url.mock.calls.at(-1)![1]);
    expect([qs.get('desde'), qs.get('hasta'), qs.get('q')]).toEqual(['2026-12-12', '2026-12-12', '1002']);
  });

  it('un rango sin facturas dice «Quita los filtros», no «Nada por registrar»', () => {
    const m = montar('pendientes', { sucursal: '01', desde: '2026-11-01', hasta: '2026-11-30' });
    m.responder(BANDEJA());
    const t = m.ver();
    expect(t).toContain('Ninguna factura coincide');
    expect(t).toContain('Quita los filtros');
    m.c.quitarFiltros();
    expect(m.c.filas().length).toBe(2);
  });

  it('se busca por el importe como se ve, como se dicta y por el UUID', () => {
    const m = montar('pendientes', { sucursal: '01' });
    m.responder(BANDEJA());
    for (const q of ['$200.00', '200.00', '22222222-2222-4222-8222-222222222002']) {
      m.c.busqueda.set(q);
      expect(m.c.filas().map((f) => f.factura)).toEqual(['A-1002']);
    }
    m.c.busqueda.set('$555,555.55');
    expect(m.c.filas()).toEqual([]);
  });

  it('confirmadas: «Aplicadas» deja sólo lo que Kepler aplicó, se busca por su folio y dice cuántas de cuántas', () => {
    const m = montar('confirmadas', { sucursal: '01', kepler: 'aplicadas' });
    m.responder(BANDEJA({ confirmed: [...BANDEJA().confirmed, aplicado] }));
    expect(m.c.confirmadas().map((a) => a.id)).toEqual(['aviso-2']);
    expect(m.ver()).toContain('1 de 2');
    m.c.enKepler.set('sin-aplicar');
    expect(m.c.confirmadas().map((a) => a.id)).toEqual(['aviso-1']);
    m.c.enKepler.set('todas');
    m.c.busqueda.set('0009001');
    expect(m.c.confirmadas().map((a) => a.id)).toEqual(['aviso-2']);
  });

  it('sin la aplicación medida, «En Kepler» no recorta ni se ofrece aunque la dirección lo pida', () => {
    const m = montar('confirmadas', { sucursal: '01', kepler: 'sin-aplicar' });
    m.responder(BANDEJA({ applied_measured: false, confirmed: [...BANDEJA().confirmed, aplicado] }));
    expect(m.c.confirmadas().length).toBe(2);
    expect(m.el.querySelector('app-segmented')).toBeNull();
    expect(m.c.hayFiltros()).toBe(false);
  });
});

describe('[PQ.112.5] el monto se lee como ticket: Subtotal, Descuento, Impuestos y Total (Edgar, 2026-12-20)', () => {
  it('cada fila y el pie llevan Subtotal, Impuestos y Total con centavos; el Descuento sólo si alguna lo trae', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA());
    const enc = () => [...m.el.querySelectorAll('th')].map((th) => th.textContent?.trim());
    expect(enc()).toEqual(expect.arrayContaining(['Subtotal sin impuestos', 'Impuestos', 'Total con impuestos']));
    expect(enc()).not.toContain('Descuento');
    const t = m.ver();
    expect(t).toContain('$270.00');   // pie: subtotal 90 + 180
    expect(t).toContain('$30.00');    // pie: impuestos 10 + 20
    expect(t).toContain('$300.00');   // pie: total 100 + 200
  });

  it('con descuento aparece su columna, y el descuento del 100 % da total $0.00 sin marcarse como error', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA({ pending: [fac(1, [d('01')], { subtotal_before_tax: 500, discount_before_tax: 500, taxes: 0, total_with_tax: 0 }), fac(2, [d('01')])] }));
    expect([...m.el.querySelectorAll('th')].map((th) => th.textContent?.trim())).toContain('Descuento');
    const t = m.ver();
    expect(t).toContain('$500.00');
    expect(t).not.toContain('no cuadra');
  });

  it('CONTROL: la factura cuyo desglose no da el total lo dice con la diferencia', () => {
    const m = montar('pendientes');
    m.responder(BANDEJA({ pending: [fac(1, [d('01')], { total_with_tax: 114.87 })] }));
    expect(m.ver()).toContain('no cuadra por $14.87');
  });

  it('confirmadas lleva el mismo ticket', () => {
    const m = montar('confirmadas');
    m.responder(BANDEJA());
    m.c.sucursal.set('');
    const t = m.ver();
    expect(t).toContain('$450.00');
    expect(t).toContain('$50.00');
    expect(t).toContain('$500.00');
  });
});
