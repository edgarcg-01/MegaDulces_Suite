import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import type { PorCompletarDelPadron } from '@megadulces/contracts';

import { AdminService } from '../admin.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { PersonasPorCompletarComponent } from './personas-por-completar.component';

/**
 * `[AU.46]` `[AU.49]` `[AU.50]` «Completar usuarios» en Personas.
 *
 * Lo que se prueba es lo que, si falla, deja a alguien sin poder entrar o le esconde por qué:
 *   · la lista PINTA sus filas (PrimeNG 22 no pinta `pTemplate`: así salió vacía una vez) y dice cómo llegó cada uno;
 *   · el buscador encuentra sin acentos y en cualquier orden;
 *   · «Darle usuario» sólo abre el formulario a quien el servidor se lo va a aceptar (USUARIOS_PASSWORDS);
 *   · el orden de los dos pasos (usuario → perfil + contraseña) y qué dice cuando uno falla.
 */
const datos = (): PorCompletarDelPadron => ({
  medido_at: '2026-12-04T18:00:00Z',
  truncado: false,
  filas: [
    {
      id: 'u-pedro', nombre: 'Pedro Sánchez López', username: 'rh.prueba.503', warehouse_code: '03', position_code: 'cajera',
      position_name: 'Cajero(a)', registrado_por: 'encargada.03', desde: '2026-12-04T15:00:00Z', con_checador: true,
      ultima_checada: '2026-12-04T14:00:00Z', perfil_propuesto: 'cajero',
    },
    {
      id: 'u-rosa', nombre: 'Rosa Demo Vega', username: 'rh.demo.103', warehouse_code: '01', position_code: null,
      position_name: null, registrado_por: null, desde: null, con_checador: true, ultima_checada: null, perfil_propuesto: null,
    },
  ],
});

let llamadas: string[] = [];
let renombre: () => Observable<unknown> = () => of({});
let edicion: () => Observable<unknown> = () => of({});
let cuerpo: Record<string, unknown> | null = null;

const montar = async (opts: { claves?: boolean } = {}): Promise<ComponentFixture<PersonasPorCompletarComponent>> => {
  llamadas = []; cuerpo = null;
  const api = {
    porCompletar: () => of(datos()),
    roles: () => of([{ role_name: 'cajero' }, { role_name: 'sin_acceso' }, { role_name: 'supervisor_ventas' }]),
    renombrarPersona: (id: string, u: string) => { llamadas.push(`rename ${id} ${u}`); return renombre(); },
    editarPersona: (id: string, b: Record<string, unknown>) => { llamadas.push(`put ${id}`); cuerpo = b; return edicion(); },
  };
  await TestBed.configureTestingModule({
    imports: [PersonasPorCompletarComponent],
    providers: [
      { provide: AdminService, useValue: api },
      { provide: PermissionsService, useValue: { has$: () => () => opts.claves ?? true } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(PersonasPorCompletarComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return fix;
};

const texto = (fix: ComponentFixture<unknown>) => (fix.nativeElement as HTMLElement).textContent ?? '';
const filas = (fix: ComponentFixture<unknown>) => (fix.nativeElement as HTMLElement).querySelectorAll('tbody tr');

describe('[AU.50] la lista', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('pinta una fila por persona y dice cómo llegó', async () => {
    const fix = await montar();
    expect(filas(fix).length).toBe(2);
    expect(texto(fix)).toContain('la registró encargada.03');
    expect(texto(fix)).toContain('está en el checador');
    expect(texto(fix)).toContain('nunca checó');
  });

  it('busca sin acentos y en cualquier orden', async () => {
    const fix = await montar();
    fix.componentInstance.busqueda.set('lopez pedro');
    fix.detectChanges();
    expect(fix.componentInstance.filtradas().map((f) => f.id)).toEqual(['u-pedro']);
    fix.componentInstance.busqueda.set('cajero 03');
    expect(fix.componentInstance.filtradas().map((f) => f.id)).toEqual(['u-pedro']);
  });

  // [AU.51] 2026-12-07: se buscó a alguien que ya tenía usuario, no salía aquí y la pantalla decía «Nadie coincide»,
  // que se leyó como «el buscador está descompuesto». Aquí sólo está quien NO tiene usuario: se dice, y se ofrece la lista.
  it('⛔ quien no espera usuario: dice el alcance y manda el texto a la lista de Personas', async () => {
    const fix = await montar();
    const pedidos: string[] = [];
    fix.componentInstance.buscarEnPersonas.subscribe((q) => pedidos.push(q));
    fix.componentInstance.busqueda.set('persona demo ');
    fix.detectChanges();
    expect(texto(fix)).toContain('Nadie de quienes esperan usuario coincide con «persona demo»');
    expect(texto(fix)).toContain('Si ya tiene usuario, está en la lista de Personas');
    const boton = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Buscar en todas las personas'));
    expect(boton).toBeTruthy();
    boton!.click();
    expect(pedidos).toEqual(['persona demo']);
  });
});

describe('[AU.49] Darle usuario — quién y con qué', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('abre con el perfil del puesto ya elegido, usuario sugerido y una contraseña', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[0]);
    expect(c.form().perfil).toBe('cajero');
    expect(c.propuesto()).toBe('cajero');
    expect(c.form().usuario).toBe('pedro.sanchez');
    expect(c.form().clave).toMatch(/^[a-z]{4}[2-9]{4}$/);
  });

  it('sin puesto: no inventa perfil', async () => {
    const fix = await montar();
    fix.componentInstance.darUsuario(datos().filas[1]);
    expect(fix.componentInstance.form().perfil).toBeNull();
  });

  it('⛔ sin la llave de contraseñas no abre el formulario: abre la ficha', async () => {
    const fix = await montar({ claves: false });
    const abiertos: string[] = [];
    fix.componentInstance.abrir.subscribe((id) => abiertos.push(id));
    fix.componentInstance.darUsuario(datos().filas[0]);
    expect(abiertos).toEqual(['u-pedro']);
    expect(fix.componentInstance.sel()).toBeNull();
  });
});

describe('[AU.49] Darle usuario — guardar', () => {
  beforeEach(() => { TestBed.resetTestingModule(); renombre = () => of({}); edicion = () => of({}); });

  it('primero el usuario, luego perfil + contraseña; avisa y sale del formulario', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    const avisos: string[] = [];
    c.listo.subscribe((m) => avisos.push(m));
    c.darUsuario(datos().filas[0]);
    await c.guardar();
    expect(llamadas).toEqual(['rename u-pedro pedro.sanchez', 'put u-pedro']);
    expect(cuerpo).toEqual({ role_name: 'cajero', password: c.form().clave });
    expect(avisos[0]).toContain('ya puede entrar como pedro.sanchez');
    expect(c.sel()).toBeNull();
  });

  it('si conserva su usuario, no lo renombra', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[0]);
    c.poner('usuario', 'rh.prueba.503');
    await c.guardar();
    expect(llamadas).toEqual(['put u-pedro']);
  });

  it('⛔ falta el perfil: no manda nada y lo dice', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[1]);
    await c.guardar();
    expect(llamadas).toEqual([]);
    expect(c.problema()).toMatch(/perfil/);
  });

  it('apartarse del perfil del puesto pide motivo y lo manda', async () => {
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[0]);
    c.poner('perfil', 'supervisor_ventas');
    await c.guardar();
    expect(llamadas).toEqual([]);
    c.poner('motivo', 'cubre la caja y la ruta');
    await c.guardar();
    expect(cuerpo?.['motivo_desvio']).toBe('cubre la caja y la ruta');
  });

  it('⛔ si el usuario no pasa, NO le da perfil y dice el motivo del servidor', async () => {
    renombre = () => throwError(() => ({ status: 409, error: { message: '"pedro.sanchez" ya se usa como llave' } }));
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[0]);
    await c.guardar();
    expect(llamadas).toEqual(['rename u-pedro pedro.sanchez']);
    expect(c.problema()).toContain('ya se usa como llave');
    expect(c.sel()).not.toBeNull();
  });

  it('⛔ si el usuario pasó y el perfil no, dice que el usuario YA quedó (y el reintento no lo repite)', async () => {
    edicion = () => throwError(() => ({ status: 400, error: { message: 'Perfil no permitido' } }));
    const fix = await montar();
    const c = fix.componentInstance;
    c.darUsuario(datos().filas[0]);
    await c.guardar();
    expect(c.problema()).toMatch(/Ya quedó su usuario pedro\.sanchez, pero no se le pudo dar el perfil: Perfil no permitido/);
    edicion = () => of({});
    llamadas = [];
    await c.guardar();
    expect(llamadas).toEqual(['put u-pedro']);
  });
});
