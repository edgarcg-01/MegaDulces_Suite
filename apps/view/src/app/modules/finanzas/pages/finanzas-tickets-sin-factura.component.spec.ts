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
 * de arriba y el orden de los días. `[CSU.43]` En el día se marcan los tickets, se validan y se convierten: sin
 * `FINANCE_CORTES_CONVERTIR` no hay casillas ni botones; con ella, convertir pide una validación de ESA selección,
 * pregunta antes, manda SÓLO los que pasaron y se apaga en el primer clic.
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
const CORTE = { clave: 'historico:1:2026-04-26:21', fecha: '2026-04-26', caja: 1, apertura: '21', folio: null };
const DIA: DiaTicketsSinFacturaDto = {
  sucursal: '03', nombre: '8 Esquinas', fecha: '2026-04-26', mes_contable: '2026-04', tabla_poliza: 'kdc22604', mes_pasado: true, configuracion: CONF,
  por_encolar: { tickets: 2, importe: 62.13 },
  poliza_del_dia: [{ cuenta: '115', cargo_abono: 'C', importe: 52.13 }, { cuenta: '205-001', cargo_abono: 'A', importe: 7.19 }, { cuenta: '401-001', cargo_abono: 'A', importe: 44.94 }],
  tickets: [
    { caja: 1, folio: '0033112', documento: 'UD1001-0033112', fecha: '2026-04-26', estado: 'A', total: 52.13, iva: 7.19, ieps: 0, saldo: 52.13, renglones: 1,
      en_factura: 0, clase: 'convertible', importe_sin_factura: 52.13, sin_costo: [], conversion: null, corte: CORTE,
      simulacion: { motivo: null, asientos: [{ cuenta: '115', cargo_abono: 'C', importe: 52.13 }, { cuenta: '205-001', cargo_abono: 'A', importe: 7.19 }, { cuenta: '401-001', cargo_abono: 'A', importe: 44.94 }] } },
    { caja: 1, folio: '0033113', documento: 'UD1001-0033113', fecha: '2026-04-26', estado: 'A', total: 10, iva: 1.38, ieps: 0, saldo: 10, renglones: 1,
      en_factura: 0, clase: 'convertible', importe_sin_factura: 10, sin_costo: [], conversion: null, corte: CORTE,
      simulacion: { motivo: null, asientos: [{ cuenta: '115', cargo_abono: 'C', importe: 10 }, { cuenta: '205-001', cargo_abono: 'A', importe: 1.38 }, { cuenta: '401-001', cargo_abono: 'A', importe: 8.62 }] } },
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
    expect(k.map((x) => x.label)).toEqual(['Por convertir', 'Ya facturados', 'Excluidos o por revisar', 'Escritas por la Suite']);
    expect(k[0]).toMatchObject({ value: 1360, sub: '$305,779.30 con impuestos · 2 días' });
    expect(k[1].sub).toMatch(/saldo que Kepler sigue mostrando/);
  });

  // [CSU.47] Del más nuevo al más viejo (antes, del más viejo al más nuevo).
  it('los días: primero lo que se convierte, del más nuevo al más viejo', () => {
    const { c, el } = montar({ FINANCE_CORTES_VER: true });
    expect(c.diasVisibles().map((r) => r.fecha)).toEqual(['2026-04-26', '2026-03-13', '2026-08-15']);
    expect(el.textContent).toMatch(/La Suite todavía no escribe en Kepler de 8 Esquinas/);
  });

  const boton = (el: HTMLElement, re: RegExp) => [...el.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
  const VALIDACION = (tickets: { folio: string; listo: boolean; motivo?: string }[]) => {
    const t = tickets.map((x) => ({ caja: 1, folio: x.folio, documento: `UD1001-${x.folio}`, total: x.folio === '0033112' ? 52.13 : 10, listo: x.listo, reintento: false, motivo: x.motivo ?? null }));
    const listos = t.filter((x) => x.listo);
    return { ok: true, sucursal: '03', fecha: '2026-04-26', validado_en: '2026-12-05T16:42:00.000Z', tabla_poliza: 'kdc22604', mes_pasado: true,
      listos: { tickets: listos.length, importe: Math.round(listos.reduce((a, x) => a + x.total * 100, 0)) / 100 },
      poliza: [{ cuenta: '115', cargo_abono: 'C', importe: 62.13 }], tickets: t };
  };

  it('❌ sin la clave de convertir: el día se ve, sin casillas ni botones, y dice qué falta', () => {
    const { el, abrir } = montar({ FINANCE_CORTES_VER: true });
    abrir('2026-04-26');
    expect(el.textContent).toMatch(/Se pueden convertir 2 tickets por \$62\.13 con impuestos/);
    expect(boton(el, /Validar|Convertir|Confirmar|Marcar/)).toBeUndefined();
    expect(el.querySelectorAll('td.ts-chk').length).toBe(0);
    expect(el.textContent).toMatch(/Marcar y convertir pide el permiso «Convertir tickets sin factura»/);
  });

  it('[CSU.43] con la clave: casilla sólo en lo convertible; convertir apagado hasta validar; «marcar todos» marca los 2', () => {
    const { fixture, el, abrir, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    const celdas = [...el.querySelectorAll('td.ts-chk')];
    expect(celdas.length).toBe(2);
    expect(celdas.filter((td) => td.querySelector('input[type="checkbox"]')).length).toBe(2);
    expect(boton(el, /Validar \(0\)/)!.disabled).toBe(true);
    expect(boton(el, /Convertir a factura contado no fiscal/)!.disabled).toBe(true);
    expect(el.textContent).toMatch(/Marca los tickets que vas a convertir y valídalos/);
    boton(el, /Marcar los 2 que se pueden convertir/)!.click();
    fixture.detectChanges();
    expect(c.seleccion().map((t) => t.documento)).toEqual(['UD1001-0033112', 'UD1001-0033113']);
    expect(c.cuentaMarcados()).toBe('2 marcados · $62.13 con impuestos');
    expect(boton(el, /Quitar las marcas/)).toBeTruthy();
    expect(boton(el, /Validar \(2\)/)!.disabled).toBe(false);
  });

  it('[CSU.43] validar manda los marcados; convertir pregunta, manda SÓLO los que pasaron y se apaga en el primer clic', () => {
    const { fixture, el, abrir, confirm, http, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    c.marcarTodos();
    fixture.detectChanges();
    boton(el, /Validar \(2\)/)!.click();
    const val = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/tickets-sin-factura/validar'));
    expect(val.request.body).toEqual({ sucursal: '03', fecha: '2026-04-26', corte: CORTE.clave, tickets: [{ caja: 1, folio: '0033112' }, { caja: 1, folio: '0033113' }] });
    val.flush(VALIDACION([{ folio: '0033112', listo: true }, { folio: '0033113', listo: false, motivo: 'Ya está en cola para convertirse' }]));
    fixture.detectChanges();
    expect(el.textContent).toMatch(/Validado a las \d{2}:\d{2}: 1 listo para convertir · \$52\.13 con impuestos · 1 no pasa/);
    expect(el.textContent).toMatch(/No pasa\s*Ya está en cola para convertirse/);
    expect(el.textContent).toMatch(/La póliza de 1 ticket validado/);
    const convertir = boton(el, /Convertir a factura contado no fiscal \(1\)/)!;
    expect(convertir.disabled).toBe(false);
    convertir.click();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(String(confirm.mock.calls[0][0].message)).toMatch(/Se ponen en cola 1 ticket .* 1 marcado no pasó la validación y no se manda\./);
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/tickets-sin-factura/confirmar'));
    expect(post.request.body).toEqual({ sucursal: '03', fecha: '2026-04-26', corte: CORTE.clave, tickets: [{ caja: 1, folio: '0033112' }] });
    expect(c.confirmando()).toBe(true);
    c.pedirConversion(c.dia()!);
    expect(confirm).toHaveBeenCalledTimes(1);
    post.flush({ ok: true, encolados: 1, importe: 52.13, ya_estaban: 0, aviso: 'queda en cola', no_encolados: [] });
    expect(c.confirmando()).toBe(false);
    expect(c.validacion()).toBeNull();
    http.match(() => true);
  });

  it('❌ [CSU.43] cambiar una marca después de validar apaga convertir y pide validar otra vez', () => {
    const { fixture, el, abrir, http, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    c.marcarTodos();
    c.validar();
    http.expectOne((r) => r.url.endsWith('/validar')).flush(VALIDACION([{ folio: '0033112', listo: true }, { folio: '0033113', listo: true }]));
    fixture.detectChanges();
    expect(boton(el, /Convertir a factura contado no fiscal \(2\)/)!.disabled).toBe(false);
    c.ponerSeleccion(c.seleccion().slice(0, 1));
    fixture.detectChanges();
    expect(boton(el, /Convertir a factura contado no fiscal/)!.disabled).toBe(true);
    expect(el.textContent).toMatch(/Cambiaste los marcados después de validar: vuelve a validar\./);
    c.pedirConversion(c.dia()!);
    expect(http.match((r) => r.url.endsWith('/confirmar')).length).toBe(0);
  });

  it('[CSU.44] consultar el día completo limpia la selección y deja visible el motivo de exclusión', () => {
    const { fixture, el, abrir, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    c.marcarTodos();
    c.cambiarCorte('');
    fixture.detectChanges();
    expect(c.seleccion()).toEqual([]);
    expect(boton(el, /Convertir a factura contado no fiscal/)).toBeUndefined();
    expect(el.textContent).toMatch(/No cuadra/);
  });

  it('❌ [CSU.43] lo que no entró al convertir lo dice en su renglón; lo que no se puede marcar no entra a la selección', () => {
    const { fixture, el, abrir, http, c } = montar({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true });
    abrir('2026-04-26');
    c.ponerSeleccion(c.dia()!.tickets);
    expect(c.seleccion().map((t) => t.documento)).toEqual(['UD1001-0033112', 'UD1001-0033113']);
    c.validar();
    http.expectOne((r) => r.url.endsWith('/validar')).flush(VALIDACION([{ folio: '0033112', listo: true }, { folio: '0033113', listo: true }]));
    c.pedirConversion(c.dia()!);
    http.expectOne((r) => r.url.endsWith('/confirmar')).flush({
      ok: true, encolados: 1, importe: 52.13, ya_estaban: 0, aviso: 'queda en cola',
      no_encolados: [{ caja: 1, folio: '0033113', documento: 'UD1001-0033113', total: 10, listo: false, reintento: false, motivo: 'Una factura viva ya lo cubre' }],
    });
    fixture.detectChanges();
    expect(el.textContent).toMatch(/No se mandó\s*Una factura viva ya lo cubre/);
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
