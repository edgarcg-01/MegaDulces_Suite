import { TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { CapacityProposal } from '@megadulces/contracts';
import { FinanzasPresupuestoComponent } from './finanzas-presupuesto.component';

/**
 * `[PU.22]` **Confirmar los topes propuestos no pisa los que ya estaban.** Antes el botón mandaba todos los días del rango: un
 * tope puesto a mano se perdía al volver a proponer el mes. Montos inventados.
 */
const item = (date: string, o: object = {}) => ({ date, amount: 100, week: date, cobros_week: null, ingreso_dia: 100, arrastre: 0, arrastre_de: [], origen: 'estimado', parte_baja: true, bloqueado: null, tope_actual: null, ...o });
const PROPUESTA = {
  available: true, from: '2027-01-04', to: '2027-01-06', basis: 'ingreso_estimado', note: 'x', version: 'V', real_hasta: null, sin_estimado: [],
  items: [item('2027-01-04'), item('2027-01-05', { tope_actual: 777 }), item('2027-01-06', { bloqueado: 'released', tope_actual: 50 })],
} as unknown as CapacityProposal;

describe('[PU.22] los topes propuestos en /presupuesto?view=capacidad', () => {
  beforeAll(() => registerLocaleData(localeEsMx));
  afterEach(() => TestBed.resetTestingModule());

  function monta(q: Record<string, string>) {
    TestBed.configureTestingModule({
      imports: [FinanzasPresupuestoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: LOCALE_ID, useValue: 'es-MX' },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(q) } } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fix = TestBed.createComponent(FinanzasPresupuestoComponent);
    fix.detectChanges();
    const propuestas = () => http.match((r) => r.url.endsWith('/capacity/propose') && r.params.get('from') !== r.params.get('to'));
    const texto = () => (fix.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
    return { fix, cmp: fix.componentInstance, http, propuestas, texto };
  }

  it('⭐ la liga de Ingresos trae el rango, y eso es lo que se propone', () => {
    const { propuestas } = monta({ view: 'capacidad', from: '2027-01-04', to: '2027-04-30' });
    const p = propuestas();
    expect(p.map((x) => [x.request.params.get('from'), x.request.params.get('to')])).toEqual([['2027-01-04', '2027-04-30']]);
  });

  it('⛔ por omisión sólo escribe los que faltan, y dice cuántos no cambian', () => {
    const { fix, cmp, http, propuestas, texto } = monta({ view: 'capacidad', from: '2027-01-04', to: '2027-01-06' });
    propuestas()[0].flush(PROPUESTA);
    fix.detectChanges();
    expect(texto()).toContain('Confirmar topes de 1 día Suman $100.00. 1 día ya tiene tope y no cambia. 1 día ya está en Pagos y no cambia.');
    expect(texto()).toContain('Parte baja del estimado');
    cmp.confirmCapacity();
    cmp.confirmCapacity(); // el segundo clic no manda otra
    const c = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/capacity/confirm'));
    expect(c.request.body).toMatchObject({ items: [{ date: '2027-01-04', amount: 100 }], only_missing: true });
    c.flush({ written: 1, omitidos: [], ya_tenian: [] });
  });

  it('con la casilla marcada también cambia los que ya tenían; los de Pagos, no', () => {
    const { fix, cmp, http, propuestas, texto } = monta({ view: 'capacidad', from: '2027-01-04', to: '2027-01-06' });
    propuestas()[0].flush(PROPUESTA);
    cmp.capCambiar.set(true);
    fix.detectChanges();
    expect(texto()).toContain('Confirmar topes de 2 días');
    cmp.confirmCapacity();
    const c = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/capacity/confirm'));
    expect(c.request.body).toMatchObject({ items: [{ date: '2027-01-04' }, { date: '2027-01-05' }], only_missing: false });
    c.flush({ written: 2, omitidos: [], ya_tenian: [] });
  });
});
