import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectivityService, PermissionsService } from '@megadulces/ui-web/campo';
import { AlmacenEnMemoria } from '@megadulces/ui-web/caja';
import { ALMACEN_DE_LA_CAJA } from '../caja/almacen-de-la-caja';
import { CuentaComponent } from './cuenta.component';
import { EntrarComponent } from './entrar.component';
import { SesionService } from './sesion.service';

let offline: ReturnType<typeof signal<boolean>>, almacen: AlmacenEnMemoria, sesion: any, permiso: boolean;
const quieto = async (f: any) => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 2)); f.detectChanges(); } };
const abrir = async (c: any) => {
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ConnectivityService, useValue: { offline } }, { provide: SesionService, useValue: sesion }, { provide: ALMACEN_DE_LA_CAJA, useValue: almacen }, { provide: PermissionsService, useValue: { has: () => permiso } }] });
  vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const f = TestBed.createComponent(c); await quieto(f);
  return { f, el: f.nativeElement as HTMLElement };
};
const boton = (el: HTMLElement, t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === t) as HTMLButtonElement;
beforeEach(() => {
  offline = signal(false); almacen = new AlmacenEnMemoria(); permiso = true;
  sesion = { token: signal('t'), user: signal({ username: 'vende21' }), vence: signal(new Date(Date.now() + 3_600_000)), entrar: vi.fn(async () => undefined), salir: vi.fn() };
});

describe('[RD.CAJA.9] entrar', () => {
  const escribir = (el: HTMLElement, u: string, p: string) => { (el.querySelector('#usuario') as HTMLInputElement).value = u; (el.querySelector('#clave') as HTMLInputElement).value = p; el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); };
  it('entra y va a la caja', async () => {
    const { f, el } = await abrir(EntrarComponent); escribir(el, ' vende21 ', 'secreta'); await quieto(f);
    expect(sesion.entrar).toHaveBeenCalledWith('vende21', 'secreta'); expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/');
  });
  it.each([[{ status: 401 }, 'no coinciden'], [{ status: 0 }, 'No hay conexión'], [{ name: 'TimeoutError' }, 'No hay conexión'], [{ status: 429 }, 'Espera un minuto'], [{ status: 500 }, 'avisa a Sistemas']])('con %o dice «%s» y no navega', async (e, dice) => {
    sesion.entrar = vi.fn(async () => { throw e; });
    const { f, el } = await abrir(EntrarComponent); escribir(el, 'vende21', 'x'); await quieto(f);
    expect(el.querySelector('[role=alert]')!.textContent).toContain(dice); expect(TestBed.inject(Router).navigateByUrl).not.toHaveBeenCalled();
  });
  it('dos toques seguidos no entran dos veces', async () => {
    let listo = () => undefined as void; sesion.entrar = vi.fn(() => new Promise<void>((r) => { listo = r; }));
    const { f, el } = await abrir(EntrarComponent); escribir(el, 'a', 'b'); escribir(el, 'a', 'b'); expect(sesion.entrar).toHaveBeenCalledTimes(1); listo(); await quieto(f);
  });
  it('sin señal lo dice antes de intentar', async () => { offline.set(true); expect((await abrir(EntrarComponent)).el.textContent).toContain('Sin señal'); });
});

describe('[RD.CAJA.9] tu cuenta', () => {
  const equipo = (registrada: boolean, faltan: number) => {
    almacen.identidad = async () => ({ device_id: 'd', warehouse_code: '01', label: 'Ruta 21', registrada });
    almacen.conteo = async () => ({ pendiente: faltan, confirmado: 9 });
  };
  it('todo respaldado y con señal: se puede cerrar la sesión', async () => {
    equipo(true, 0); const { f, el } = await abrir(CuentaComponent); boton(el, 'Cerrar sesión').click(); await quieto(f);
    expect(sesion.salir).toHaveBeenCalled(); expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/entrar');
  });
  it('con ventas sin subir no deja, y dice cuántas', async () => { equipo(true, 2); const { el } = await abrir(CuentaComponent); expect(boton(el, 'Cerrar sesión').disabled).toBe(true); expect(el.textContent).toContain('Faltan 2 movimientos'); });
  it('un equipo sin registrar no espera un respaldo que nunca llega', async () => { equipo(false, 5); expect(boton((await abrir(CuentaComponent)).el, 'Cerrar sesión').disabled).toBe(false); });
  it('sin señal no deja', async () => { equipo(true, 0); offline.set(true); const { el } = await abrir(CuentaComponent); expect(boton(el, 'Cerrar sesión').disabled).toBe(true); expect(el.textContent).toContain('no podrías volver a entrar'); });
  it('si no se puede leer el libro, tampoco', async () => { almacen.conteo = async () => { throw new Error('x'); }; const { el } = await abrir(CuentaComponent); expect(boton(el, 'Cerrar sesión').disabled).toBe(true); expect(el.textContent).toContain('avisa a Sistemas'); });
  it('sin el permiso dice qué falta y no ofrece volver a la caja', async () => { permiso = false; equipo(true, 0); const { el } = await abrir(CuentaComponent); expect(el.textContent).toContain('todavía no puede usar la caja'); expect(el.querySelector('[aria-label="Volver a la caja"]')).toBeNull(); });
  it('sin el permiso y con ventas sin subir no lo manda a una caja que no puede abrir', async () => { permiso = false; equipo(true, 3); const { el } = await abrir(CuentaComponent); expect(el.textContent).toContain('suben cuando tengas el permiso'); expect(el.textContent).not.toContain('abre la caja con señal y espera'); });
});
