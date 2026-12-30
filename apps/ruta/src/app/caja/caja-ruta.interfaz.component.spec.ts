import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CajaRutaComponent } from './caja-ruta.component';
import { mundo, proveedores, type Mundo } from './prueba-caja-ruta';
import { RespaldoRutaService, queHacer } from './respaldo-ruta.service';
import { VentaRutaService } from './venta-ruta.service';

/** `[RD.CAJA.12]` Lo que la revisión de la interfaz encontró en el N60 (Edgar, 2026-12-29). */
const PZA = '7501000000011', CHICLE = '7501000000028';
let m: Mundo, f: ComponentFixture<CajaRutaComponent>, el: HTMLElement, v: VentaRutaService;
const quieto = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5)); await f.whenStable(); f.detectChanges(); } };
const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || (b.getAttribute('aria-label') ?? '').startsWith(t)) as HTMLButtonElement;
const tocar = async (t: string) => { const b = boton(t); expect(b, 'botón ' + t).toBeTruthy(); b.click(); await quieto(); };
const leer = async (c: string) => { await v.leer(c); await quieto(); };
const botonesDelPie = () => [...el.querySelectorAll('.cr-pie button')].map((b) => b.textContent!.trim());
beforeEach(async () => {
  localStorage.clear(); document.body.innerHTML = ''; m = mundo();
  TestBed.configureTestingModule({ imports: [CajaRutaComponent], providers: proveedores(m) });
  f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement; v = f.debugElement.injector.get(VentaRutaService);
  document.body.appendChild(el); f.detectChanges(); await quieto();
});

describe('[RD.CAJA.12] cerrar sin quien reciba', () => {
  it('pregunta antes, y un doble toque cae en «No, regresar»: el día sigue abierto', async () => {
    await tocar('Empezar el día'); v.ir('recibir'); await quieto(); const lugar = botonesDelPie().indexOf('Cerrar sin quien reciba');
    await tocar('Cerrar sin quien reciba'); expect(v.turno()).not.toBeNull(); expect(el.textContent).toContain('No se puede deshacer');
    expect(botonesDelPie()[lugar]).toBe('No, regresar'); await tocar('No, regresar'); expect(botonesDelPie()[lugar]).toBe('Cerrar sin quien reciba'); expect(v.turno()).not.toBeNull();
    await tocar('Cerrar sin quien reciba'); await tocar('Sí, cerrar el día'); expect(v.vista()).toBe('entregado');
  });
  it('si llega quien firma, escribir su PIN quita la pregunta', async () => {
    await tocar('Empezar el día'); v.ir('recibir'); await quieto(); await tocar('Cerrar sin quien reciba'); await tocar('4'); expect(boton('Sí, cerrar el día')).toBeUndefined(); expect(boton('Recibir corte')).toBeTruthy();
  });
});

describe('[RD.CAJA.12] lo que se ve al vender y cobrar', () => {
  it('dice cuántos productos lleva el ticket, sin contar los quitados', async () => {
    await tocar('Empezar el día'); const pie = () => el.querySelector('.cr-pie small')!.textContent; expect(pie()).toBe('Total, con impuestos');
    await leer(PZA); await leer(PZA); expect(pie()).toBe('Total de 1 producto, con impuestos'); await leer(CHICLE); expect(pie()).toBe('Total de 2 productos, con impuestos');
    v.pedirQuitar(0); await v.quitar('Se escaneó de más'); await quieto(); expect(pie()).toBe('Total de 1 producto, con impuestos');
  });
  it('los avisos fijos van debajo del producto actual', async () => {
    await tocar('Empezar el día'); await leer(PZA); const fijos = el.querySelector('.cr-fijos')!, actual = el.querySelector('.cr-actual')!;
    expect(actual.compareDocumentPosition(fijos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('«Cobrar» se prende cuando ya hay con qué; si no alcanza, sigue vivo y dice cuánto falta', async () => {
    await tocar('Empezar el día'); await leer(PZA); await tocar('Cobrar'); expect(boton('Cobrar efectivo').disabled).toBe(true);
    await tocar('5'); expect(boton('Cobrar efectivo').disabled).toBe(false); await tocar('Cobrar efectivo'); expect(v.aviso()?.texto).toContain('Faltan $5.00');
    await tocar('Paga con transferencia'); expect(boton('Cobrar transferencia').disabled).toBe(true);
  });
});

describe('[RD.CAJA.12] un ticket ya cobrado', () => {
  it('se abre, se da otra copia que dice COPIA y no inventa el cambio, y desde ahí se devuelve', async () => {
    await tocar('Empezar el día'); await leer(PZA); await v.cobrarEfectivo(20); await quieto(); await tocar('Siguiente venta'); await tocar('Tickets'); expect(el.textContent).toContain('Toca uno para verlo');
    await tocar('Público en general'); expect(v.vista()).toBe('ticket'); const papel = el.querySelector('pre')!.textContent!;
    expect(papel).toContain('COPIA'); expect(papel).toMatch(/Total con impuestos +\$10\.00/); expect(papel).not.toContain('Cambio'); expect(el.textContent).not.toContain('no se mandó');
    await tocar('Dar otra copia'); expect(el.textContent).toContain('El cliente escanea su ticket'); expect(el.textContent).toContain('Práctica: no se mandó ni se imprimió nada'); expect(boton('Dar otra copia')).toBeUndefined();
    await tocar('Devolver este ticket'); expect(v.vista()).toBe('devolver'); await tocar('Volver'); expect(v.vista()).toBe('ticket'); await tocar('Volver'); expect(v.vista()).toBe('tickets');
  });
  it('al cliente con permiso, la copia va a su WhatsApp', async () => {
    await tocar('Empezar el día'); v.responderPermiso(v.clientes().find((x) => x.id === 'c1')!, true); await leer(PZA); await v.cobrarEfectivo(10); await quieto(); await tocar('Siguiente venta'); await tocar('Tickets');
    await tocar('Abarrotes Uno'); await tocar('Dar otra copia'); expect(el.textContent).toContain('termina en 4567');
  });
});

describe('[RD.CAJA.12] el aviso dice la causa', () => {
  it('sólo culpa a la señal cuando no hubo señal', () => {
    expect(queHacer({ status: 0 })).toContain('señal'); for (const s of [404, 500, 403, 401]) expect(queHacer({ status: s }), String(s)).not.toContain('señal');
    expect(queHacer({ status: 401 })).toContain('sesión'); expect(queHacer({ status: 403 })).toContain('permiso');
  });
  it('al registrar, el texto de la central sólo se enseña si es para personas', async () => {
    const r = f.debugElement.injector.get(RespaldoRutaService), falla = vi.spyOn(r, 'registrar');
    falla.mockRejectedValueOnce({ status: 404, error: { message: 'Cannot POST /api/commercial/pos/devices' } }); await v.registrarEquipo('01', '21'); expect(v.aviso()?.texto).toBe('No se registró el equipo. El sistema no contestó bien. Intenta otra vez; si sigue, avisa a Sistemas.');
    falla.mockRejectedValueOnce({ status: 409, error: { message: 'Ese equipo ya es de otra sucursal.' } }); await v.registrarEquipo('01', '21'); expect(v.aviso()?.texto).toBe('No se registró: Ese equipo ya es de otra sucursal.');
  });
});
