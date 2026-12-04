import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import type { DiaTicketsSinFacturaDto, TicketsSinFacturaDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasTicketsSinFacturaComponent } from './finanzas-tickets-sin-factura.component';

/**
 * `[CSU.42]` La pestaña «Tickets sin factura» contra la API simulada con la forma del contrato de CSU.41: la respuesta
 * de arriba, el orden de los días, y el único botón (confirmar) — que sin `FINANCE_CORTES_CONVERTIR` no aparece, y con ella
 * pregunta antes, manda SÓLO `{sucursal, fecha}` y se apaga en el primer clic.
 */
const CONF = { encendida: false, motivos: ['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»'], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03'] };
const ESTADO: TicketsSinFacturaDto = {
  sucursal: '03', nombre: '8 Esquinas', alcance: { todas: true, sucursales: [] }, hoy: '2026-12-01', dias_de_gracia: 3, configuracion: CONF,
  por_clase: { convertible: { tickets: 1360, importe: 305779.30 }, ya_facturado: { tickets: 657, importe: 125319.88 }, no_cuadra: { tickets: 1, importe: 615.53 } },
  dias: [
    { fecha: '2026-08-15', por_clase: { ya_facturado: { tickets: 657, importe: 125319.88 } }, conversion: {} },
    { fecha: '2026-04-26', por_clase: { convertible: { tickets: 595, importe: 141895.37 }, no_cuadra: { tickets: 1, importe: 615.53 } }, conversion: {} },
    { fecha: '2026-03-13', por_clase: { convertible: { tickets: 765, importe: 163883.93 } }, conversion: {} },
  ],
};
const DIA: DiaTicketsSinFacturaDto = {
  sucursal: '03', nombre: '8 Esquinas', fecha: '2026-04-26', mes_contable: '2026-04', tabla_poliza: 'kdc22604', mes_pasado: true, configuracion: CONF,
  por_encolar: { tickets: 1, importe: 52.13 },
  poliza_del_dia: [{ cuenta: '115', cargo_abono: 'C', importe: 52.13 }, { cuenta: '205-001', cargo_abono: 'A', importe: 7.19 }, { cuenta: '401-001', cargo_abono: 'A', importe: 44.94 }],
  tickets: [
    { caja: 1, folio: '0033112', documento: 'UD1001-0033112', fecha: '2026-04-26', estado: 'A', total: 52.13, iva: 7.19, ieps: 0, saldo: 52.13, renglones: 1,
      en_factura: 0, clase: 'convertible', importe_sin_factura: 52.13, sin_costo: [], conversion: null,
      simulacion: { motivo: null, asientos: [{ cuenta: '115', cargo_abono: 'C', importe: 52.13 }, { cuenta: '205-001', cargo_abono: 'A', importe: 7.19 }, { cuenta: '401-001', cargo_abono: 'A', importe: 44.94 }] } },
    { caja: 2, folio: '0021459', documento: 'UD1002-0021459', fecha: '2026-04-26', estado: 'A', total: 615.53, iva: 0, ieps: 0, saldo: 615.53, renglones: 3,
      en_factura: 0, clase: 'no_cuadra', importe_sin_factura: 615.53, sin_costo: [], conversion: null, simulacion: null },
  ],
  ya_convertidos: [],
};

function montar(permisos: Record<string, boolean>) {
  // El servicio REAL (el diálogo local se suscribe a él), con la confirmación interceptada: acepta en el acto.
  const servicio = new ConfirmationService();
  const confirm = vi.spyOn(servicio, 'confirm').mockImplementation((c) => { c.accept?.(); return servicio; });
  TestBed.configureTestingModule({
    imports: [FinanzasTicketsSinFacturaComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      { provide: ConfirmationService, useValue: servicio }],
  });
  TestBed.inject(PermissionsService).load(permisos, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasTicketsSinFacturaComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const req = http.expectOne((r) => r.url.endsWith('/finance/cortes-sucursales/tickets-sin-factura'));
  req.flush(ESTADO);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const abrir = (fecha: string) => {
    fixture.componentInstance.abrirDia(fecha);
    http.expectOne((r) => r.url.includes(`/tickets-sin-factura/dia?fecha=${fecha}&sucursal=03`)).flush(DIA);
    fixture.detectChanges();
  };
  return { fixture, http, el, c: fixture.componentInstance, confirm, abrir };
}

describe('[CSU.42] la pestaña Tickets sin factura', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('la primera consulta no manda sucursal: la API abre la de la v1 en el alcance', () => {
    const { c } = montar({ FINANCE_CORTES_VER: true });
    expect(c.data()?.sucursal).toBe('03');
  });

  it('arriba, la respuesta: por convertir con impuestos y en cuántos días; ya facturados; para revisar; escritas', () => {
    const { c } = montar({ FINANCE_CORTES_VER: true });
    const k = c.kpis();
    expect(k.map((x) => x.label)).toEqual(['Por convertir', 'Ya facturados', 'Para revisar en Kepler', 'Escritas por la Suite']);
    expect(k[0]).toMatchObject({ value: 1360, sub: '$305,779.30 con impuestos · 2 días' });
    expect(k[1].sub).toMatch(/saldo que Kepler sigue mostrando/);
  });

  it('los días: primero lo que se convierte, del más viejo al más nuevo', () => {
    const { c, el } = montar({ FINANCE_CORTES_VER: true });
    expect(c.diasVisibles().map((r) => r.fecha)).toEqual(['2026-03-13', '2026-04-26', '2026-08-15']);
    expect(el.textContent).toMatch(/La Suite todavía no escribe en Kepler de 8 Esquinas/);
  });

  it('❌ sin la clave de convertir: el día se ve, el botón no, y dice qué falta', () => {
    const { el, abrir } = montar({ FINANCE_CORTES_VER: true });
    abrir('2026-04-26');
    expect(el.textContent).toMatch(/Se pueden convertir 1 ticket por \$52\.13 con impuestos/);
    expect([...el.querySelectorAll('button')].some((b) => /Confirmar/.test(b.textContent ?? ''))).toBe(false);
    expect(el.textContent).toMatch(/pide el permiso «Convertir tickets sin factura»/);
  });

  it('con la clave: pregunta antes, manda sólo {sucursal, fecha} y el botón se apaga en el primer clic', () => {
    const { el, abrir, confirm, http, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    const boton = [...el.querySelectorAll('button')].find((b) => /Confirmar 1 ticket/.test(b.textContent ?? ''));
    expect(boton).toBeTruthy();
    boton!.click();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0].key).toBe('tickets-sin-factura');
    expect(String(confirm.mock.calls[0][0].message)).toMatch(/abril de 2026 \(kdc22604\), un mes que ya pasó/);
    const post = http.expectOne((r) => r.method === 'POST');
    expect(post.request.body).toEqual({ sucursal: '03', fecha: '2026-04-26' });
    expect(c.confirmando()).toBe(true);
    c.pedirConfirmacion(c.dia()!);
    expect(confirm).toHaveBeenCalledTimes(1);
    post.flush({ ok: true, encolados: 1, importe: 52.13, ya_estaban: 0, aviso: 'queda en cola' });
    expect(c.confirmando()).toBe(false);
    http.match(() => true);
  });

  it('la póliza del día dice la base de cada importe, y cada ticket que no se convierte dice por qué', () => {
    const { el, abrir } = montar({ FINANCE_CORTES_VER: true });
    abrir('2026-04-26');
    expect(el.textContent).toMatch(/El total de los tickets, con impuestos/);
    expect(el.textContent).toMatch(/La venta, sin impuestos/);
    expect(el.textContent).toMatch(/No cuadra/);
    expect(el.textContent).toMatch(/se revisa en Kepler/);
  });
});
