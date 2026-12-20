import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { PresaleRegisterCut, PresaleRegisterStatus } from '@megadulces/contracts';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { CajaDeRutaComponent } from './caja-de-ruta.component';
import { CorteDeRutaComponent } from './corte-de-ruta.component';
import { diferencia, totalDe, veredictoDe } from './corte-de-ruta.logica';

/** Los números son los de la prueba del servidor: $1,000 en efectivo, $500 en tarjeta, $600 retirados, $400 en el cajón. */
const contado: PresaleRegisterCut = {
  branch: '01', branches: ['01'], register: 4, state: 'abierta_hoy',
  opening: { number: 153, opened_on: '2026-12-17', opened_at: '07:01:09', cashier_code: 'CAJ1', cashier_name: 'CAJERA UNO', shift: '01' },
  tickets: { count: 3, total: 1500, without_form: 0, cancelled: 0 },
  lines: [
    { form: 'cash', expected: 1000, counted: 1000, difference: 0 },
    { form: 'card', expected: 500, counted: 500, difference: 0 },
  ],
  withdrawals: { kepler: 600, counted: 600, unverified: 0 },
  credit_notes: { count: 1, total: 50 },
  fund: { amount: 500, source: 'opening' },
  count: { captured_at: '2026-12-17T20:01:00Z', captured_by: 'caj1', drawer: 400 },
  verdict: { measured: true, difference: 0, reason: null },
  kepler_cut_amount: 1450,
  reasons: ['Haz el corte en Kepler'],
};
const faltan: PresaleRegisterCut = {
  ...contado,
  lines: [{ form: 'cash', expected: 1000, counted: 980, difference: -20 }, { form: 'card', expected: 500, counted: 500, difference: 0 }],
  count: { ...contado.count!, drawer: 380 },
  verdict: { measured: true, difference: -20, reason: null },
};
const sinConteo: PresaleRegisterCut = {
  ...contado,
  lines: [{ form: 'cash', expected: 1000, counted: null, difference: null }, { form: 'card', expected: 500, counted: null, difference: null }],
  withdrawals: { kepler: 600, counted: 0, unverified: 600 },
  count: null, kepler_cut_amount: null, fund: { amount: 500, source: 'branch' },
  verdict: { measured: false, difference: null, reason: 'Pide a la cajera que cuente su caja en Arqueo' },
  reasons: ['Haz el corte en Kepler', 'Pide a la cajera que cuente su caja en Arqueo'],
};

describe('[MCP.71] F2b la lectura del corte', () => {
  it('el veredicto dice cuánto falta, con palabra y no sólo con color', () => {
    expect(veredictoDe(contado)).toMatchObject({ tono: 'ok', titulo: 'Cuadra el efectivo' });
    expect(veredictoDe(faltan)).toEqual({ tono: 'mal', titulo: 'Faltan $20.00 en efectivo', lectura: 'La cajera contó $980.00 de $1,000.00 esperados en efectivo.' });
    expect(veredictoDe({ ...faltan, verdict: { measured: true, difference: 15.5, reason: null } }).titulo).toBe('Sobran $15.50 en efectivo');
    expect(veredictoDe(sinConteo)).toEqual({ tono: 'nota', titulo: 'Sin comparar', lectura: 'Pide a la cajera que cuente su caja en Arqueo' });
  });

  it('la diferencia lleva su signo; lo que no se sabe es «—», nunca $0.00', () => {
    expect([diferencia(-20), diferencia(15.5), diferencia(0), diferencia(-0.004), diferencia(null)]).toEqual(['−$20.00', '+$15.50', '$0.00', '$0.00', '—']);
  });

  it('el total suma en centavos y, si un renglón no tiene contado, no inventa el total contado', () => {
    expect(totalDe([{ form: 'cash', expected: 0.1, counted: 0.1, difference: 0 }, { form: 'card', expected: 0.2, counted: 0.25, difference: 0.05 }]))
      .toEqual({ expected: 0.3, counted: 0.35, difference: 0.05 });
    expect(totalDe(sinConteo.lines)).toEqual({ expected: 1500, counted: null, difference: null });
  });
});

describe('[MCP.71] F2b Corte del turno', () => {
  let respuestas: (PresaleRegisterCut | Error)[];
  const pedidas: (string | null)[] = [];
  const servicio = {
    registerCut: (b: string | null) => {
      pedidas.push(b);
      const r = respuestas.length > 1 ? respuestas.shift()! : respuestas[0];
      return r instanceof Error ? throwError(() => ({ status: 500, error: { message: 'x' } })) : of(r);
    },
    registerStatus: () => of(abierta),
    registerOpen: () => of(),
  };
  const abierta: PresaleRegisterStatus = {
    branch: '01', branches: ['01'], register: 4, state: 'abierta_hoy', can_open: false, reasons: ['ya abierta'], proposal: null,
    opening: { number: 153, opened_on: '2026-12-17', opened_at: '07:01:09', cashier_code: 'CAJ1', cashier_name: 'CAJERA UNO' },
  };

  function montarCorte(...r: (PresaleRegisterCut | Error)[]) {
    respuestas = r;
    pedidas.length = 0;
    TestBed.configureTestingModule({ imports: [CorteDeRutaComponent], providers: [{ provide: AlmacenPreventaService, useValue: servicio }] });
    const f = TestBed.createComponent(CorteDeRutaComponent);
    f.componentRef.setInput('branch', '01');
    f.componentRef.setInput('apertura', 153);
    f.detectChanges();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return { f, el, texto: () => (el.textContent ?? '').replace(/\s+/g, ' ') };
  }
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ cuadra: arriba la respuesta, abajo esperado contra contado por forma de pago, y de dónde sale lo contado', () => {
    const v = montarCorte(contado);
    expect(pedidas).toEqual(['01']);
    expect(v.texto()).toContain('Cuadra el efectivo');
    const filas = [...v.el.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()));
    expect(filas).toEqual([['Efectivo', '$1,000.00', '$1,000.00', '$0.00'], ['Tarjeta', '$500.00', '$500.00', '$0.00']]);
    expect([...v.el.querySelectorAll('tfoot td')].map((td) => td.textContent?.trim())).toEqual(['Total', '$1,500.00', '$1,500.00', '$0.00']);
    expect(v.texto()).toContain('Efectivo contado: $400.00 en el cajón + $600.00 de retiros');
    expect(v.texto()).toContain('contó a las 14:01');
    expect(v.texto()).toContain('Fondo que entregaste al abrir, aparte: $500.00');
    expect(v.texto()).toContain('Haz el corte en Kepler');
    expect(v.texto()).not.toContain('Retiros sin contar');
  });

  it('faltan $20: lo dice arriba y marca el renglón', () => {
    const v = montarCorte(faltan);
    expect(v.texto()).toContain('Faltan $20.00 en efectivo');
    const dif = v.el.querySelector('tbody tr td:last-child') as HTMLElement;
    expect(dif.textContent?.trim()).toBe('−$20.00');
    expect(dif.classList.contains('cc-mal')).toBe(true);
  });

  it('sin conteo: no pinta ceros, dice qué hacer una sola vez y avisa de los retiros sin contar', () => {
    const v = montarCorte(sinConteo);
    expect(v.texto()).toContain('Sin comparar');
    expect(v.texto().split('Pide a la cajera que cuente su caja en Arqueo')).toHaveLength(2);
    expect([...v.el.querySelectorAll('tbody td:nth-child(3)')].map((td) => td.textContent?.trim())).toEqual(['—', '—']);
    expect(v.texto()).not.toContain('$0.00');
    expect(v.texto()).toContain('Retiros sin contar en Arqueo: $600.00 de $600.00');
    expect(v.texto()).toContain('Fondo de la sucursal, aparte: $500.00');
  });

  it('si no se pudo calcular lo dice, y «Actualizar corte» vuelve a pedirlo', () => {
    const v = montarCorte(new Error('caída'), contado);
    expect(v.texto()).toContain('No se pudo calcular el corte');
    const reintentar = [...v.el.querySelectorAll('button')].find((b) => /Reintentar/i.test(b.textContent ?? ''));
    reintentar?.click();
    v.f.detectChanges();
    expect(v.texto()).toContain('Cuadra el efectivo');
    expect(pedidas).toEqual(['01', '01']);
  });

  it('⭐ en la caja abierta el corte se revisa a pedido: no se pide a Kepler hasta que la encargada lo abre', async () => {
    respuestas = [contado];
    pedidas.length = 0;
    TestBed.configureTestingModule({ imports: [CajaDeRutaComponent], providers: [{ provide: AlmacenPreventaService, useValue: servicio }] });
    const f = TestBed.createComponent(CajaDeRutaComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const boton = el.querySelector<HTMLButtonElement>('.cr-btn-corte')!;
    expect(boton.textContent).toContain('Revisar corte');
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('app-corte-de-ruta')).toBeNull();
    expect(pedidas).toEqual([]);
    boton.click();
    f.detectChanges();
    f.detectChanges();
    expect(boton.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Cuadra el efectivo');
    expect(pedidas).toEqual(['01']);
    boton.click();
    f.detectChanges();
    expect(el.querySelector('app-corte-de-ruta')).toBeNull();
  });
});
