import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import type { IncomeForecastDraft, IncomeForecastVersionRow, IncomeForecastVersionsResponse } from '@megadulces/contracts';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { IngresosBorradorComponent } from './ingresos-borrador.component';

/**
 * `[PU.22]` La revisión del estimado. Cuida quién ve qué botón, que lo que se confirma diga la parte baja y que un rechazo
 * no se lea como hecho. Montos inventados (el repo es público).
 */
const fila = (o: Partial<IncomeForecastVersionRow> = {}): IncomeForecastVersionRow => ({
  id: 'v1', nombre: 'Estimado nov–dic 2026 (versión 1)', status: 'active', desde: '2026-11-01', hasta: '2026-12-31', archivo: null,
  total: 500, total_tope: 500, created_by: 'migracion', created_at: '2026-11-01T18:00:00.000Z', ultimo_cambio: null, ...o,
});
const resp = (b: IncomeForecastDraft | null, o: Partial<IncomeForecastVersionsResponse> = {}): IncomeForecastVersionsResponse =>
  ({ borrador: b, versiones: [fila()], ultimo_descarte: null, sin_tope: null, ...o });
const borrador = (o: Partial<IncomeForecastDraft> = {}): IncomeForecastDraft => ({
  ...fila({ id: 'b1', nombre: 'Estimado ene–feb 2027 (versión 2)', status: 'draft', hasta: '2027-02-01',
    archivo: { nombre: 'estimado.xlsx', desde: '2027-01-31', hasta: '2027-02-01' }, created_by: 'finanzas_1' }),
  metodo: 'x', avisos: [], bloqueado_porque: null, lo_subiste_tu: false,
  conserva: { version: 'v1', dias: 91, tramos: [{ desde: '2026-11-01', hasta: '2027-01-30' }] }, total: 1500, total_tope: 1250,
  ultimo_cambio: { by: 'finanzas_1', at: '2026-12-16T18:00:00.000Z', note: 'Sale del 1er tercio de 2026' },
  dias: [
    { fecha: '2027-01-31', inhabil: false, estimado: { bancos: 1000, caja_general: 200 }, tope: { bancos: 900, caja_general: 100 } },
    { fecha: '2027-02-01', inhabil: true, estimado: { bancos: 0, caja_general: 300 }, tope: { bancos: 0, caja_general: 250 } },
  ], ...o,
});

describe('[PU.22] IngresosBorradorComponent', () => {
  let fixture: ComponentFixture<IngresosBorradorComponent>;
  let c: IngresosBorradorComponent;
  let http: HttpTestingController;
  const lista = () => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/income-forecast/versions'));
  const abre = (b: IncomeForecastDraft | null, permisos: Permission[], o: Partial<IncomeForecastVersionsResponse> = {}) => {
    const permissions = Object.fromEntries(permisos.map((p) => [p, true]));
    TestBed.configureTestingModule({
      imports: [IngresosBorradorComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: AuthService, useValue: { user: signal({ permissions }) } }],
    });
    fixture = TestBed.createComponent(IngresosBorradorComponent);
    c = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    lista().flush(resp(b, o));
    fixture.detectChanges();
  };
  const texto = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.replace(/\s+/g, ' ').trim() === t);
  afterEach(() => { http.verify(); fixture.destroy(); });

  const DIRECCION = [Permission.PRESUPUESTOS_VER, Permission.PRESUPUESTOS_APROBAR, Permission.PRESUPUESTOS_GESTIONAR];
  const FINANZAS = [Permission.PRESUPUESTOS_VER, Permission.PRESUPUESTOS_INGRESOS_SUBIR];

  it('sin borrador no pinta nada, y Finanzas puede subir', () => {
    abre(null, FINANZAS);
    expect(texto()).not.toContain('Por revisar');
    expect(c.puedeSubir()).toBe(true);
    expect(c.hastaVigente()).toBe('2026-12-31');
  });

  it('⭐ Dirección ve cada mes con su parte baja, abre sus días y lo pone vigente', () => {
    abre(borrador(), DIRECCION);
    expect(texto()).toContain('Por revisar: 31-ene-2027 al 1-feb-2027');
    expect(texto()).toContain('Del 1-nov-2026 al 30-ene-2027 no cambia nada.');
    expect(texto()).toContain('Cómo se calculó: Sale del 1er tercio de 2026');
    expect(c.meses().map((m) => [m.etiqueta, m.total, m.tope])).toEqual([['enero 2027', 1200, 1000], ['febrero 2027', 300, 250]]);
    boton('febrero 2027')?.click();
    fixture.detectChanges();
    expect(texto()).toContain('el banco no abre');

    let avisos = 0;
    c.vigenteCambio.subscribe(() => avisos++);
    boton('Poner vigente')?.click();
    fixture.detectChanges();
    expect(texto()).toContain('El tope de pago se propondrá con $1,250, la parte baja de $1,500.');
    c.confirmar();
    c.confirmar(); // el segundo clic no manda otra petición
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/income-forecast/b1/activate')).flush({});
    lista().flush(resp(null, { versiones: [fila({ id: 'b1', status: 'active' }), fila({ status: 'replaced' })], sin_tope: { dias: 2, desde: '2027-02-02', hasta: '2027-02-03' } }));
    fixture.detectChanges();
    expect(avisos).toBe(1);
    expect(texto()).toContain('ya es el vigente.');
    expect(texto()).toContain('Faltan los topes de pago de 2 días hábiles, del 2-feb-2027 al 3-feb-2027.');
    // La liga lleva el rango que falta: sin él, la propuesta sale de hoy a 30 días y no llega.
    expect([...document.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/presupuesto?view=capacidad&from=2027-02-02&to=2027-02-03']);
  });

  it('los topes que faltan se dicen al entrar, sólo a quien los confirma', () => {
    const sin_tope = { dias: 1, desde: '2027-02-02', hasta: '2027-02-02' };
    abre(null, FINANZAS, { sin_tope });
    expect(texto()).not.toContain('Falta el tope');
    fixture.destroy();
    TestBed.resetTestingModule();
    abre(null, DIRECCION, { sin_tope });
    expect(texto()).toContain('Falta el tope de pago de 1 día hábil');
  });

  it('⭐ quien lo subió lee por qué se descartó', () => {
    const ultimo_descarte = { archivo: 'estimado.xlsx', by: 'direccion_1', at: '2026-12-17T18:00:00.000Z', note: 'Febrero viene corto' };
    abre(null, FINANZAS, { ultimo_descarte });
    expect(texto()).toMatch(/direccion_1 descartó «estimado\.xlsx» el .*: Febrero viene corto/);
    expect(c.puedeSubir()).toBe(true);
  });

  it('⛔ NEGATIVA: si el borrador desaparece con el diálogo abierto, no pasa a decir «$0»', () => {
    abre(borrador(), DIRECCION);
    c.pedir('activar', borrador());
    c.cargar();
    lista().flush(resp(null));
    fixture.detectChanges();
    expect(texto()).toContain('El tope de pago se propondrá con $1,250, la parte baja de $1,500.');
  });

  it('regresar a otra versión avisa que el borrador abierto ya no servirá', () => {
    abre(borrador(), DIRECCION);
    c.pedir('regresar', fila({ status: 'replaced' }));
    fixture.detectChanges();
    expect(texto()).toContain('ya no se podrá poner vigente: habrá que descartarlo y volver a subir el archivo.');
    c.cargar();
    lista().flush(resp(null));
    c.pedir('regresar', fila({ status: 'replaced' }));
    fixture.detectChanges();
    expect(texto()).not.toContain('ya no se podrá poner vigente');
  });

  it('⛔ NEGATIVA: Finanzas no ve «Poner vigente», y con un borrador abierto no sube otro', () => {
    abre(borrador({ lo_subiste_tu: true }), FINANZAS);
    expect(boton('Poner vigente')).toBeUndefined();
    expect(texto()).toContain('Falta que Dirección lo ponga vigente.');
    expect(boton('Descartar borrador')).toBeDefined();
    expect(c.puedeSubir()).toBe(false);
  });

  it('⛔ NEGATIVA: quien lo subió no lo pone vigente aunque pueda aprobar, y un borrador bloqueado tampoco', () => {
    abre(borrador({ lo_subiste_tu: true }), [...DIRECCION, Permission.PRESUPUESTOS_INGRESOS_SUBIR]);
    expect(boton('Poner vigente')).toBeUndefined();
    expect(texto()).toContain('Lo subiste tú: lo pone vigente otra persona de Dirección.');
    c.cargar();
    lista().flush(resp(borrador({ bloqueado_porque: 'El estimado vigente cambió' })));
    fixture.detectChanges();
    expect(c.puedeActivar()).toBe(false);
    expect(texto()).toContain('El estimado vigente cambió.');
  });

  it('⛔ NEGATIVA: quien sólo ve, no ve ningún botón', () => {
    abre(borrador(), [Permission.PRESUPUESTOS_VER]);
    expect(boton('Poner vigente')).toBeUndefined();
    expect(boton('Descartar borrador')).toBeUndefined();
    expect(c.puedeSubir()).toBe(false);
  });

  it('descartar pide el porqué, y un rechazo se dice sin cerrar', () => {
    abre(borrador(), DIRECCION);
    c.pedir('descartar', borrador());
    c.confirmar();
    http.expectNone((r) => r.method === 'POST');
    c.motivo.set('  venía mal  ');
    c.confirmar();
    const p = http.expectOne((r) => r.url.endsWith('/income-forecast/b1/discard'));
    expect(p.request.body).toEqual({ reason: 'venía mal' });
    p.flush({ message: 'Sólo se descarta un borrador' }, { status: 409, statusText: 'Conflict' });
    lista().flush(resp(borrador()));
    expect(c.fallaActo()).toBe('Sólo se descarta un borrador');
    expect(c.acto()).not.toBeNull();
    expect(c.listo()).toBeNull();
  });

  it('si no se puede leer, lo dice y no pinta un borrador vacío', () => {
    abre(null, FINANZAS);
    c.cargar();
    lista().flush('', { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(texto()).toContain('El servidor falló al revisar si hay un estimado nuevo');
  });
});
