import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import type { CajaChica, GastoPorEntrar } from '@megadulces/contracts';
import { FinanzasCajasChicasComponent } from './finanzas-cajas-chicas.component';

/**
 * `[LE.E2]` Candado de **Cajas chicas**. Lo que cuida, en orden de lo que costaría si se rompe:
 *
 *  1. ⛔⛔ **Una caja sin abrir NO dice cero**: dice «—». El libro marca cero porque nunca la miró,
 *     y pintar ese cero es afirmar que la tienda no tiene efectivo.
 *  2. ⛔ **El fondo que nadie declaró dice «Sin dato»**, no cero (regla 19 de la hoja corta).
 *  3. El total se **deriva de las piezas**: nadie teclea un importe y nadie cuadra dos números.
 *  4. Las cajas que piden trabajo van **primero**, sin que haya que reordenar.
 *  5. El veredicto dice la consecuencia, no sólo el conteo.
 */
const CAJA = (o: Partial<CajaChica> = {}): CajaChica => ({
  code: 'CAJA_CHICA:04', name: 'Caja chica · Sucursal Yurecuaro', sucursal: '04',
  saldo_minor: '0', abierta_el: null, fondo_minor: null, ultimo_arqueo: null, ...o,
});

const PEND = (o: Partial<GastoPorEntrar> = {}): GastoPorEntrar => ({
  sucursal: '04', salidas: 33, monto_minor: '4794654', a_suspenso: 0, futuras: 0, ...o,
});

describe('FinanzasCajasChicasComponent', () => {
  let fix: ComponentFixture<FinanzasCajasChicasComponent>;
  let c: FinanzasCajasChicasComponent;
  let http: HttpTestingController;

  /** Las dos lecturas de la pantalla. `gastos: null` simula que esa segunda lectura falló. */
  const responder = (cajas: CajaChica[], gastos: GastoPorEntrar[] | null = []) => {
    http.expectOne((r) => r.url.endsWith('/cajas-chicas') && r.method === 'GET').flush(cajas);
    const g = http.expectOne((r) => r.url.endsWith('/cajas-chicas/gastos-por-entrar') && r.method === 'GET');
    if (gastos) g.flush(gastos); else g.flush('no', { status: 500, statusText: 'x' });
    fix.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanzasCajasChicasComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    fix = TestBed.createComponent(FinanzasCajasChicasComponent);
    c = fix.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fix.detectChanges();
  });
  afterEach(() => http.verify());

  /** La celda exacta, no el documento entero: «no contiene $0.00» pasaba aunque la celda lo pintara. */
  /** Lo último que la pantalla le DIJO a la persona (resumen + detalle del toast). */
  const aviso = () => {
    const dichos: string[] = [];
    const svc = fix.debugElement.injector.get(MessageService);
    const antes = svc.add.bind(svc);
    svc.add = (m) => { dichos.push(`${m.summary ?? ''} ${m.detail ?? ''}`); antes(m); };
    return () => dichos.join(' | ');
  };

  const celda = (etiqueta: string): string =>
    ((fix.nativeElement as HTMLElement).querySelector(`td[data-label="${etiqueta}"]`)?.textContent ?? '').trim();

  it('⛔ una caja sin abrir no publica un cero: su efectivo dice «—»', () => {
    responder([CAJA()]);
    expect(celda('Estado')).toContain('Sin abrir');
    expect(celda('Efectivo')).toBe('—');
    expect(celda('Efectivo')).not.toContain('0');
  });

  it('el fondo que nadie declaró dice «Sin dato», nunca cero', () => {
    responder([CAJA({ abierta_el: '2026-12-08', saldo_minor: '845050' })]);
    expect(celda('Fondo')).toBe('Sin dato');
    expect(celda('Efectivo')).toBe('$8,450.50');
    expect(celda('Último conteo')).toBe('—');
  });

  it('el total se deriva de las piezas; nadie teclea un importe', () => {
    responder([CAJA()]);
    c.abrir(CAJA());
    c.poner('500', 16);
    c.poner('200', 2);
    c.poner('50', 1);
    c.poner('0.5', 1);
    expect(c.contadoMinor()).toBe(845050n);
    // Borrar una denominación la deja en cero y no rompe el total.
    c.poner('200', null);
    expect(c.contadoMinor()).toBe(805050n);
  });

  it('una pieza inválida no inventa un total: devuelve cero', () => {
    responder([CAJA()]);
    c.abrir(CAJA());
    // Se escribe DIRECTO al signal: `poner()` ya sanea, y lo que se prueba acá es que el total
    // aguante igual — `valorDePiezas` revienta con una pieza que no es entera.
    c.piezas.set({ '1000': 1.5 });
    expect(c.contadoMinor()).toBe(0n);
    c.piezas.set({ '1000': 2, 'no-existe': 1 });
    expect(c.contadoMinor()).toBe(0n);
  });

  it('las que piden trabajo van primero, sin reordenar', () => {
    responder([
      CAJA({ sucursal: '06', code: 'CAJA_CHICA:06', abierta_el: '2026-12-01' }),
      CAJA({ sucursal: '08', code: 'CAJA_CHICA:08' }),
      CAJA({ sucursal: '01', code: 'CAJA_CHICA:01', abierta_el: '2026-12-02' }),
    ]);
    expect(c.filas().map((f) => f.sucursal)).toEqual(['08', '01', '06']);
  });

  it('el veredicto dice la consecuencia, no sólo el conteo', () => {
    responder([CAJA({ sucursal: '01', code: 'CAJA_CHICA:01' }), CAJA({ sucursal: '06', code: 'CAJA_CHICA:06', abierta_el: '2026-12-01' })]);
    expect(c.veredicto()).toContain('1 de 2 cajas sin abrir');
    expect(c.veredicto()).toMatch(/no entra/);
  });

  it('con todas abiertas el veredicto no asusta a nadie', () => {
    responder([CAJA({ sucursal: '01', code: 'CAJA_CHICA:01', abierta_el: '2026-12-01' })]);
    expect(c.veredicto()).toBe('Las 1 cajas están abiertas.');
  });

  it('abrir manda las piezas vivas y el total derivado, y avisa que falta la firma', () => {
    responder([CAJA()]);
    const caja = CAJA();
    c.abrir(caja);
    c.poner('500', 2);
    c.poner('100', 0);
    c.confirmar(caja);
    const req = http.expectOne((r) => r.url.endsWith('/cajas-chicas/abrir') && r.method === 'POST');
    expect(req.request.body.contado_en_pesos).toBe('1000.00');
    expect(req.request.body.piezas).toEqual({ '500': 2 });     // el cero NO viaja
    expect(req.request.body.sucursal).toBe('04');
    expect(req.request.body.nombre_sucursal).toBe('Sucursal Yurecuaro');
    expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
    req.flush({ estado: 'por_autorizar', request_id: 'r1', contado_minor: '100000', motivo: 'x' });
    http.expectOne((r) => r.url.endsWith('/cajas-chicas') && r.method === 'GET').flush([]);
    http.expectOne((r) => r.url.endsWith('/cajas-chicas/gastos-por-entrar')).flush([]);
  });

  it('⛔ el gasto por entrar que no se pudo leer dice «Sin dato», no «—»', () => {
    // «—» significa «no hay nada por entrar»; «Sin dato» significa «no lo sé». No son lo mismo.
    responder([CAJA({ abierta_el: '2026-12-08' })], null);
    expect(celda('Gasto por entrar')).toBe('Sin dato');
  });

  it('sin nada por entrar dice «—», y entonces no ofrece asentar', () => {
    responder([CAJA({ abierta_el: '2026-12-08' })], []);
    expect(celda('Gasto por entrar')).toBe('—');
    expect(celda('Acción')).toBe('');
  });

  it('una fila en CERO salidas no es trabajo: dice «—» y no ofrece asentar', () => {
    // El endpoint puede devolver la sucursal con cero; cero no es un gasto por entrar.
    responder([CAJA({ abierta_el: '2026-12-08' })], [PEND({ salidas: 0, monto_minor: '0' })]);
    expect(celda('Gasto por entrar')).toBe('—');
    expect(celda('Acción')).toBe('');
  });

  it('lo que espera entrar se ve con su monto y su conteo, y se puede asentar', () => {
    responder([CAJA({ abierta_el: '2026-12-08' })], [PEND()]);
    expect(celda('Gasto por entrar')).toContain('$47,946.54');
    expect(celda('Gasto por entrar')).toContain('33 salidas');
    expect(celda('Acción')).toContain('Asentar gastos');
  });

  it('una caja sin abrir no ofrece asentar: ofrece abrirla', () => {
    responder([CAJA()], [PEND()]);
    expect(celda('Acción')).toContain('Abrir caja');
    expect(celda('Acción')).not.toContain('Asentar');
  });

  it('⛔ asentar dice los TRES destinos, no sólo los que entraron', () => {
    // Lo que no entró no se calla: 31 entraron, 1 con fecha futura no, 1 espera revisión.
    responder([CAJA({ abierta_el: '2026-12-08' })], [PEND()]);
    const dicho = aviso();
    c.asentar(CAJA({ abierta_el: '2026-12-08' }));
    expect(c.asentando()).toBe('04');   // deshabilitado desde el primer clic
    http.expectOne((r) => r.url.endsWith('/cajas-chicas/04/asentar-gastos') && r.method === 'POST')
      .flush({ asentados: 31, monto_minor: '4700000', a_la_cola: 1, ya_estaban: 0,
               sin_regla: [{ event_ref: '04|X-D-26|1|0011', motivo: 'fecha futura' }] });
    expect(c.asentando()).toBeNull();
    expect(dicho()).toContain('31 gastos entraron por $47,000.00');
    expect(dicho()).toContain('1 con fecha posterior a hoy no entraron');
    expect(dicho()).toContain('1 esperan revisión');
    responder([], []);                  // la pantalla se vuelve a leer sola
  });

  it('un gasto que no entró se dice aunque no haya entrado ninguno', () => {
    responder([CAJA({ abierta_el: '2026-12-08' })], [PEND()]);
    const dicho = aviso();
    c.asentar(CAJA({ abierta_el: '2026-12-08' }));
    http.expectOne((r) => r.url.endsWith('/cajas-chicas/04/asentar-gastos'))
      .flush({ asentados: 0, monto_minor: '0', a_la_cola: 0, ya_estaban: 0,
               sin_regla: [{ event_ref: '04|X-D-26|9|0011', motivo: 'fecha futura' }] });
    expect(dicho()).toContain('1 con fecha posterior a hoy no entraron');
    responder([], []);
  });

  it('si asentar falla, la pantalla lo dice y el botón vuelve', () => {
    responder([CAJA({ abierta_el: '2026-12-08' })], [PEND()]);
    const dicho = aviso();
    c.asentar(CAJA({ abierta_el: '2026-12-08' }));
    http.expectOne((r) => r.url.endsWith('/cajas-chicas/04/asentar-gastos')).flush('no', { status: 500, statusText: 'x' });
    expect(c.asentando()).toBeNull();
    expect(dicho()).not.toBe('');
  });

  it('un error del servidor no se publica como «no hay cajas»', () => {
    // ⭐ Si la primera lectura falla, la segunda NI SE PIDE: no hay cajas a las que atribuirle gasto.
    http.expectOne((r) => r.url.endsWith('/cajas-chicas') && r.method === 'GET').flush('no', { status: 500, statusText: 'x' });
    fix.detectChanges();
    expect(c.error()).toBeTruthy();
    expect((fix.nativeElement as HTMLElement).textContent ?? '').not.toContain('Sin cajas');
  });
});
