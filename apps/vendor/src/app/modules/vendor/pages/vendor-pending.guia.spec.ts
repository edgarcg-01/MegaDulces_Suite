import { TestBed } from '@angular/core/testing';
import { ConfirmationService, MessageService } from 'primeng/api';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../../core/services/auth.service';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
import { VendorPendingComponent } from './vendor-pending.component';
import { VendorService, type VendorOrder } from '../vendor.service';

/**
 * `[MCP.40.4.4]` «Por entregar»: lo que va cargado en una guía de carga se entrega en «Llevar pedidos», no con
 * «Marcar entregado». En el canario del 2026-12-11 la vendedora lo marcó entregado desde aquí y la guía ya no pudo
 * registrar su entrega. El servidor ya lo niega (#747); la pantalla deja de ofrecerlo, dice en qué guía va y quién
 * registra su entrega: sólo a quien reparte la guía, y ya impresa, se le manda a «Llevar pedidos».
 * Lo ya entregado en su guía no llega a la pantalla: lo deja fuera el servidor (`pending_delivery`).
 */
describe('[MCP.40.4.4] «Por entregar»: lo que va en una guía no se marca entregado aquí', () => {
  afterEach(() => TestBed.resetTestingModule());
  const orden = (id: string, customer_name: string, extra: Partial<VendorOrder> = {}) => ({
    id, code: id, folio: `PD-2026-${id}`, customer_id: 'c1', customer_name, status: 'confirmed', total: 100,
    created_at: '2026-12-11T15:00:00.000Z', is_preventa: false, ...extra,
  });

  async function montar(data: unknown[], fulfill: () => unknown = () => of({})) {
    const api = {
      pendingDeliveriesPage: vi.fn(() => of({ data, total: data.length })),
      orderById: vi.fn(() => of({ lines: [] })),
      fulfill: vi.fn(fulfill),
    };
    const toast = { add: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [VendorPendingComponent],
      providers: [provideRouter([]), { provide: VendorService, useValue: api }, { provide: MessageService, useValue: toast }],
    }).compileComponents();
    const fix = TestBed.createComponent(VendorPendingComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const texto = (n: Element | null = el) => n?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const seccion = (titulo: string) =>
      [...el.querySelectorAll('.section')].find((s) => texto(s.querySelector('.section-title')) === titulo) ?? null;
    const tarjeta = (cliente: string) => [...el.querySelectorAll('.order-list > p-card')].find((c) => texto(c).includes(cliente)) ?? null;
    const botones = (n: Element | null) => [...(n?.querySelectorAll('button') ?? [])].map((b) => texto(b)).filter(Boolean);
    const enlaces = (n: Element | null) => [...(n?.querySelectorAll('a') ?? [])].map((a) => [texto(a), a.getAttribute('href')]);
    // La confirmación se acepta sola: lo que se prueba es qué pasa con la respuesta del servidor.
    const conf = fix.debugElement.injector.get(ConfirmationService);
    vi.spyOn(conf, 'confirm').mockImplementation((c) => { c.accept?.(); return conf; });
    const tocar = (n: Element | null, rotulo: string) => {
      [...(n?.querySelectorAll('button') ?? [])].find((b) => texto(b) === rotulo)?.click();
      fix.detectChanges();
    };
    return { el, texto, seccion, tarjeta, botones, enlaces, tocar, api, toast };
  }

  it('el pedido cargado en la guía de otra persona va en «Van en una guía»: dice quién registra la entrega, sin botones', async () => {
    const t = await montar([
      orden('03546', 'ABARROTES EN GUIA', {
        load_guide_folio: 'GDC-2026-00011', load_guide_status: 'impresa', load_guide_rider_name: 'REPARTIDORA DE PRUEBA', load_guide_is_mine: false,
      }),
      orden('03550', 'ABARROTES SIN GUIA'),
    ]);
    const enGuia = t.seccion('Van en una guía');
    expect(enGuia).not.toBeNull();
    const card = t.tarjeta('ABARROTES EN GUIA');
    expect(t.texto(card)).toContain('Va en la guía GDC-2026-00011 de REPARTIDORA DE PRUEBA. REPARTIDORA DE PRUEBA registra la entrega.');
    // Ni «Marcar entregado» ni «Corregir»: la entrega y el regreso los registra la guía. Tampoco la manda a una
    // pantalla donde no lo va a encontrar, ni la etiqueta de origen, que ahí no distingue nada.
    expect(t.botones(card)).toEqual([]);
    expect(t.enlaces(card)).toEqual([]);
    expect(card?.querySelector('p-tag')).toBeNull();
    expect(t.texto(card)).not.toContain('Campo');
    expect(t.texto(t.seccion('Listos para entregar'))).not.toContain('ABARROTES EN GUIA');
  });

  it('en la guía impresa de quien la ve, la manda a «Llevar pedidos»', async () => {
    const t = await montar([
      orden('03546', 'ABARROTES MI GUIA', { load_guide_folio: 'GDC-2026-00011', load_guide_status: 'impresa', load_guide_is_mine: true }),
    ]);
    const card = t.tarjeta('ABARROTES MI GUIA');
    expect(t.texto(card)).toContain('Va en tu guía GDC-2026-00011.');
    expect(t.enlaces(card)).toEqual([['Registrar la entrega en «Llevar pedidos»', '/vendor/llevar']]);
    expect(t.botones(card)).toEqual([]);
  });

  it('el pedido sin guía sigue en «Listos para entregar» con «Marcar entregado»', async () => {
    const t = await montar([
      orden('03546', 'ABARROTES EN GUIA', { load_guide_folio: 'GDC-2026-00011', load_guide_status: 'impresa' }),
      orden('03550', 'ABARROTES SIN GUIA'),
    ]);
    expect(t.texto(t.seccion('Listos para entregar'))).toContain('ABARROTES SIN GUIA');
    expect(t.botones(t.tarjeta('ABARROTES SIN GUIA'))).toEqual(['Corregir', 'Marcar entregado']);
    expect(t.texto(t.el.querySelector('.subtitle'))).toBe('0 por aprobar · 1 por entregar · 1 en una guía');
  });

  it('en una guía por imprimir lo dice, y no manda a «Llevar pedidos», donde todavía no se puede entregar', async () => {
    const t = await montar([
      orden('03547', 'DULCERIA MIA', { load_guide_folio: 'GDC-2026-00012', load_guide_status: 'abierta', load_guide_is_mine: true }),
      orden('03548', 'DULCERIA AJENA', { load_guide_folio: 'GDC-2026-00013', load_guide_status: 'abierta', load_guide_rider_name: null }),
    ]);
    expect(t.texto(t.tarjeta('DULCERIA MIA'))).toContain('Va en tu guía GDC-2026-00012, por imprimir: pide en caja que la impriman.');
    expect(t.enlaces(t.tarjeta('DULCERIA MIA'))).toEqual([]);
    expect(t.texto(t.tarjeta('DULCERIA AJENA'))).toContain('Va en la guía GDC-2026-00013, por imprimir. Quien la reparte registra la entrega.');
  });

  it('si sólo hay pedidos en una guía, dice que no hay nada por aprobar ni por entregar', async () => {
    const t = await montar([orden('03547', 'DULCERIA MIA', { load_guide_folio: 'GDC-2026-00012', load_guide_status: 'impresa' })]);
    expect(t.texto(t.el)).toContain('Nada por aprobar ni por entregar.');
    expect(t.texto(t.el.querySelector('.subtitle'))).toBe('0 por aprobar · 0 por entregar · 1 en una guía');
  });

  it('si «Marcar entregado» rebota porque el pedido cambió (409), vuelve a leer la lista y el aviso dura', async () => {
    const t = await montar([orden('03550', 'ABARROTES SIN GUIA')], () =>
      throwError(() => ({ status: 409, error: { message: 'Este pedido va en la guía GDC-2026-00011' } })),
    );
    expect(t.api.pendingDeliveriesPage).toHaveBeenCalledTimes(1);
    t.tocar(t.tarjeta('ABARROTES SIN GUIA'), 'Marcar entregado');
    expect(t.api.fulfill).toHaveBeenCalledTimes(1);
    expect(t.api.pendingDeliveriesPage).toHaveBeenCalledTimes(2);
    expect(t.toast.add).toHaveBeenCalledWith(expect.objectContaining({ detail: 'Este pedido va en la guía GDC-2026-00011', life: 12000 }));
  });

  it('NEGATIVA: si rebota por otra cosa (500), no vuelve a leer la lista', async () => {
    const t = await montar([orden('03550', 'ABARROTES SIN GUIA')], () => throwError(() => ({ status: 500 })));
    t.tocar(t.tarjeta('ABARROTES SIN GUIA'), 'Marcar entregado');
    expect(t.api.fulfill).toHaveBeenCalledTimes(1);
    expect(t.api.pendingDeliveriesPage).toHaveBeenCalledTimes(1);
  });

  it('NEGATIVA: sin pedidos en guía no aparece la sección ni la cuenta, y todos se pueden marcar entregados', async () => {
    const t = await montar([orden('03550', 'ABARROTES SIN GUIA'), orden('03551', 'TIENDA DOS')]);
    expect(t.seccion('Van en una guía')).toBeNull();
    expect(t.texto(t.el.querySelector('.subtitle'))).toBe('0 por aprobar · 2 por entregar');
    expect(t.botones(t.seccion('Listos para entregar')).filter((b) => b === 'Marcar entregado')).toHaveLength(2);
    expect(t.texto(t.el)).not.toContain('Nada por aprobar ni por entregar.');
  });
});

describe('[MCP.40.4.4] «Por entregar» pide al servidor que deje fuera lo entregado en una guía', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('la lista y la búsqueda mandan pending_delivery=true', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => ({ sub: 'u1' }) } },
        { provide: OfflineDatabaseService, useValue: {} },
      ],
    });
    const svc = TestBed.inject(VendorService);
    const http = TestBed.inject(HttpTestingController);
    svc.pendingDeliveriesPage().subscribe();
    svc.pendingDeliveriesPage('lupita').subscribe();
    const pedidas = http.match((r) => r.url.endsWith('/commercial/orders'));
    expect(pedidas).toHaveLength(2);
    for (const p of pedidas) {
      expect(p.request.params.get('pending_delivery')).toBe('true');
      expect(p.request.params.get('statuses')).toBe('pending_approval,confirmed');
      p.flush({ data: [], total: 0 });
    }
    expect(pedidas[1].request.params.get('q')).toBe('lupita');
    http.verify();
  });
});
