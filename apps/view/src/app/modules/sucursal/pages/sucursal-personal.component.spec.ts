import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import type { HrPreregistroBody, HrPreregistroCorregirBody, HrPreregistroResponse } from '@megadulces/contracts';

import { SucursalPersonalService } from '../sucursal-personal.service';
import { SucursalPersonalComponent } from './sucursal-personal.component';

/**
 * `[AU.46]` `[AU.48]` Sucursal › Personal, como la ve la encargada.
 *
 *   · Las tres listas PINTAN sus filas y el botón principal tiene texto (PrimeNG 22 no pinta `pTemplate` ni
 *     `pButton label=`: así se entregó una vez con todo vacío y ninguna compuerta lo vio).
 *   · «Completar» propone a quien ya existe antes que crear a otra persona.
 *   · Lo que se manda es el payload de la pantalla, y un rechazo del servidor se dice tal cual.
 */
const resp = (): HrPreregistroResponse => ({
  sucursal: '03',
  motivo: null,
  total: 2,
  secciones: { 'plaza-03': ['PISO DE VENTA'] },
  puestos: [{ code: 'cajera', nombre: 'Cajero(a)', department_code: 'cajas' }],
  filas: [
    { enrollment_id: 'e-501', site_code: 'plaza-03', site_name: 'Plaza 03', codigo: '501', nombre_reloj: 'JUAN P',
      ultima_checada: '2026-12-04T14:00:00Z', checadas_14d: 1, candidatos: [] },
    { enrollment_id: 'e-504', site_code: 'plaza-03', site_name: 'Plaza 03', codigo: '504', nombre_reloj: 'ANA LEDESMA',
      ultima_checada: '2026-12-04T14:00:00Z', checadas_14d: 3,
      candidatos: [{ user_id: 'u-ana', nombre: 'Ana Ledesma Quiroz', status: 'active', motivo: 'mismo_nombre', sugerido: true }] as never },
  ],
  sin_checador: [{ user_id: 'u-carmen', nombre: 'Carmen Ríos Vega', puesto: 'Cajero(a)', desde: '2026-12-04T15:00:00Z' }],
  personal: [
    { user_id: 'u-ana', nombre: 'Ana Ledesma Quiroz', puesto: 'Cajero(a)', puesto_code: 'cajera', tiene_usuario: true, con_checador: true, ultima_checada: '2026-12-04T14:00:00Z' },
    { user_id: 'u-luis', nombre: 'Luis Pérez Gómez', puesto: null, puesto_code: null, tiene_usuario: false, con_checador: false, ultima_checada: null },
    // [AU.51] El apodo del reloj, sin puesto: lo que dejó la carga de RH.
    { user_id: 'u-zoraida', nombre: 'Zoraida', puesto: null, puesto_code: null, tiene_usuario: false, con_checador: true, ultima_checada: '2026-12-06T14:00:00Z' },
    // [AU.51] Completo y con puesto, sin usuario: no le falta nada (no se marca), pero se puede corregir.
    { user_id: 'u-rosa', nombre: 'Rosa Ibarra Soto', puesto: 'Cajero(a)', puesto_code: 'cajera', tiene_usuario: false, con_checador: true, ultima_checada: '2026-12-06T14:00:00Z' },
  ],
});

let enviados: Array<{ id: string; body: HrPreregistroBody }> = [];
let corregidos: Array<{ id: string; body: HrPreregistroCorregirBody }> = [];
let respuestaCorr: () => Observable<unknown> = () => of({ user_id: 'u-zoraida', nombre: 'Zoraida Quintanar Ruelas', enrolamientos: 0, nueva: false });
let respuesta: () => Observable<unknown> = () => of({ user_id: 'x', nombre: 'Juan Pérez', enrolamientos: 1, nueva: true });

const montar = async (): Promise<ComponentFixture<SucursalPersonalComponent>> => {
  enviados = [];
  corregidos = [];
  const api = {
    pendientes: () => of(resp()),
    completar: (id: string, body: HrPreregistroBody) => { enviados.push({ id, body }); return respuesta(); },
    nueva: () => of({}),
    corregir: (id: string, body: HrPreregistroCorregirBody) => { corregidos.push({ id, body }); return respuestaCorr(); },
  };
  await TestBed.configureTestingModule({
    imports: [SucursalPersonalComponent],
    providers: [{ provide: SucursalPersonalService, useValue: api }],
  }).compileComponents();
  const fix = TestBed.createComponent(SucursalPersonalComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return fix;
};

const el = (fix: ComponentFixture<unknown>) => fix.nativeElement as HTMLElement;
const texto = (fix: ComponentFixture<unknown>) => el(fix).textContent ?? '';

describe('[AU.46][AU.48] lo que ve la encargada', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('pinta las filas de «checan sin registro» y de «tu personal», cada una con su dato', async () => {
    const fix = await montar();
    const tablas = el(fix).querySelectorAll('p-table');
    expect(tablas.length).toBe(2);
    expect(tablas[0].querySelectorAll('tbody tr').length).toBe(2);
    // [AU.51] Abre con quien le faltan datos (Luis sin puesto, Zoraida con el apodo del reloj); Ana y Rosa quedan a un clic.
    expect(tablas[1].querySelectorAll('tbody tr').length).toBe(2);
    expect(texto(fix)).toContain('falta nombre completo y puesto');
    expect(texto(fix)).toContain('falta puesto');
    expect(texto(fix)).toContain('JUAN P');
    expect(texto(fix)).toContain('1 checada en 14 días');
    expect(texto(fix)).toContain('Carmen Ríos Vega');
    expect(texto(fix)).toContain('sin checador');
    expect(texto(fix)).toContain('todavía no');
  });

  it('los botones dicen lo que hacen (no son pastillas vacías)', async () => {
    const fix = await montar();
    const rotulos = Array.from(el(fix).querySelectorAll('button')).map((b) => (b.textContent ?? '').trim()).filter(Boolean);
    expect(rotulos).toContain('Dar de alta a alguien nuevo');
    expect(rotulos.filter((r) => r === 'Completar').length).toBe(2);
    expect(rotulos.filter((r) => r === 'Corregir').length).toBe(2);
  });

  it('el resumen cuenta lo que falta', async () => {
    const fix = await montar();
    expect(fix.componentInstance.veredicto()).toBe('2 personas checan sin registro · 1 sin checador todavía · a 2 les falta nombre completo o puesto');
    expect(fix.componentInstance.sinUsuario()).toBe(3);
  });

  it('busca en su personal sin acentos', async () => {
    const fix = await montar();
    fix.componentInstance.busqueda.set('perez luis');
    expect(fix.componentInstance.personalFiltrado().map((p) => p.user_id)).toEqual(['u-luis']);
  });
});

describe('[AU.46] Completar', () => {
  beforeEach(() => { TestBed.resetTestingModule(); respuesta = () => of({ user_id: 'x', nombre: 'Juan Pérez', enrolamientos: 1, nueva: true }); });

  it('si ya existe alguien parecido, lo propone primero y la lista ofrece a los que dio de alta a mano', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCompletar(resp().filas[1]);
    expect(c.form().quien).toBe('u-ana');
    expect(c.opcionesQuien().map((o) => o.value)).toEqual(['u-ana', 'u-carmen', 'nueva']);
  });

  it('alguien nuevo: manda nombre, puesto, sección y horario (el payload de la pantalla)', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCompletar(resp().filas[0]);
    expect(c.form().nombre).toBe('JUAN P');
    c.poner('nombre', 'Juan Pérez Ruiz');
    c.poner('puesto', 'cajera');
    c.poner('seccion', 'PISO DE VENTA');
    c.poner('entrada', '08:00');
    c.poner('salida', '17:00');
    c.guardar();
    expect(enviados).toEqual([{ id: 'e-501', body: {
      nombre: 'Juan Pérez Ruiz', puesto_code: 'cajera', seccion: 'PISO DE VENTA',
      horario: { starts_at: '08:00', ends_at: '17:00', lunch_minutes: 60, works_saturday: false },
    } }]);
    expect(c.fila()).toBeNull();
  });

  it('⛔ incompleto: no manda nada', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCompletar(resp().filas[0]);
    c.guardar();
    expect(enviados).toEqual([]);
    expect(c.problema()).toBeTruthy();
  });

  it('⛔ un rechazo del servidor se dice tal cual y el formulario sigue abierto', async () => {
    respuesta = () => throwError(() => ({ status: 409, error: { message: 'Ese código ya tiene persona: alguien lo registró antes que tú.' } }));
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCompletar(resp().filas[1]);
    c.poner('seccion', 'PISO DE VENTA');
    c.poner('entrada', '08:00');
    c.poner('salida', '17:00');
    c.guardar();
    expect(c.problema()).toBe('Ese código ya tiene persona: alguien lo registró antes que tú.');
    expect(c.fila()).not.toBeNull();
  });
});

describe('[AU.51] Corregir nombre completo y puesto', () => {
  beforeEach(() => { TestBed.resetTestingModule(); respuestaCorr = () => of({ user_id: 'u-zoraida', nombre: 'Zoraida Quintanar Ruelas', enrolamientos: 0, nueva: false }); });

  it('sin la casilla se ve a todos; con usuario no se ofrece «Corregir» (eso es de Administración)', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.soloFaltan.set(false);
    fix.detectChanges();
    expect(c.personalFiltrado().map((p) => p.user_id)).toEqual(['u-ana', 'u-luis', 'u-zoraida', 'u-rosa']);
    const filas = Array.from(el(fix).querySelectorAll('p-table')[1].querySelectorAll('tbody tr'));
    const conBoton = filas.filter((tr) => Array.from(tr.querySelectorAll('button')).some((b) => (b.textContent ?? '').includes('Corregir')));
    expect(conBoton.length).toBe(3);
    expect(filas[0].textContent).toContain('Ana Ledesma Quiroz');
    expect(filas[0].querySelector('button')).toBeNull();
  });

  it('parte del nombre de hoy y de su puesto; manda el payload de la pantalla', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCorregir(resp().personal[2]);
    expect([c.cNombre(), c.cPuesto()]).toEqual(['Zoraida', null]);
    c.cNombre.set('  Zoraida   Quintanar Ruelas ');
    c.cPuesto.set('cajera');
    c.guardarCorreccion();
    expect(corregidos).toEqual([{ id: 'u-zoraida', body: { nombre: 'Zoraida Quintanar Ruelas', puesto_code: 'cajera' } }]);
    expect(c.corr()).toBeNull();
  });

  it('⛔ con el apodo o sin puesto no manda nada', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCorregir(resp().personal[2]);
    c.cPuesto.set('cajera');
    c.guardarCorreccion();
    expect(corregidos).toEqual([]);
    expect(c.problema()).toContain('nombre completo');
    c.cNombre.set('Zoraida Quintanar Ruelas');
    c.cPuesto.set(null);
    c.guardarCorreccion();
    expect(corregidos).toEqual([]);
    expect(c.problema()).toBe('Elige su puesto.');
  });

  it('⛔ si el nombre ya es de otra persona, el servidor lo dice tal cual y el formulario sigue abierto', async () => {
    respuestaCorr = () => throwError(() => ({ status: 409, error: { message: 'Ya hay otra persona registrada como Ana Ledesma Quiroz (sucursal 03).' } }));
    const fix = await montar();
    const c = fix.componentInstance;
    c.abrirCorregir(resp().personal[2]);
    c.cNombre.set('Ana Ledesma Quiroz');
    c.cPuesto.set('cajera');
    c.guardarCorreccion();
    expect(c.problema()).toBe('Ya hay otra persona registrada como Ana Ledesma Quiroz (sucursal 03).');
    expect(c.corr()).not.toBeNull();
  });
});
