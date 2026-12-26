/**
 * `[UB.PL.20]` R6b — «Agregar mueble», MONTADO. La lógica pura se prueba aparte
 * (`agregar-mueble.logica.spec.ts`); aquí va lo que viaja al servidor cuando la persona actúa (ley 6: un
 * endpoint se prueba con lo que manda la pantalla):
 *
 *  - al abrir propone la primera letra libre y pide la cuenta de códigos con ESE mueble;
 *  - ⛔ una letra repetida se dice al escribirla, no se cuenta y no se puede mandar;
 *  - el alta lleva la MISMA llave que la cuenta, y un segundo clic no sale a la red;
 *  - ⛔ si el servidor se niega, lo dice en palabras, la ventana sigue abierta y el reintento lleva la
 *    misma llave (si la primera sí hubiera llegado, el servidor no duplica);
 *  - una caja no pide letra ni racks, no le pregunta nada al servidor y va con su nombre;
 *  - otra vez abierta, la llave es otra: es otro mueble;
 *  - ⛔ cerrada con Esc a la mitad del guardado, un rechazo la vuelve a mostrar con el motivo;
 *  - ⛔ tras un rechazo vuelve a contar, y si contar falla ofrece «Reintentar»;
 *  - las letras con ubicaciones sueltas no se proponen: se ofrecen, y tocarlas las escribe;
 *  - cerrar sin agregar devuelve el foco a «Agregar mueble»; cambiar de tipo no tira la letra escrita.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Subject, type Observable } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import type { AltaDePiezaResult, CrearPiezaBody, SimularAltaResult, WarehouseFixture } from '@megadulces/contracts';

import { AgregarMuebleComponent } from './agregar-mueble.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

const pieza = (pasillo: string | null, tipo: WarehouseFixture['tipo'], racks: number, niveles: number): WarehouseFixture =>
  ({ id: `p${pasillo ?? tipo}`, warehouse_id: 'w1', zona: 'T', tipo, pasillo, racks, niveles, fila: null, columna: null, orden: null, label: null });
const PIEZAS = [pieza('A', 'anaquel', 22, 4), pieza('B', 'anaquel', 22, 4), pieza('C', 'anaquel', 18, 4), pieza('D', 'cabecera', 2, 3), pieza('E', 'cabecera', 2, 3)];

function montar(letrasSinMueble: string[] = []) {
  const simulaciones: { body: CrearPiezaBody; r: Subject<SimularAltaResult> }[] = [];
  const altas: { body: CrearPiezaBody; r: Subject<AltaDePiezaResult> }[] = [];
  const svc = {
    simularPieza: (body: CrearPiezaBody): Observable<SimularAltaResult> => { const r = new Subject<SimularAltaResult>(); simulaciones.push({ body, r }); return r; },
    crearPieza: (body: CrearPiezaBody): Observable<AltaDePiezaResult> => { const r = new Subject<AltaDePiezaResult>(); altas.push({ body, r }); return r; },
  };
  TestBed.configureTestingModule({
    imports: [AgregarMuebleComponent],
    providers: [provideZonelessChangeDetection(), { provide: AlmacenUbicacionesCatalogoService, useValue: svc }],
  });
  const fx = TestBed.createComponent(AgregarMuebleComponent);
  fx.componentRef.setInput('warehouseId', 'w1');
  fx.componentRef.setInput('zona', 'T');
  fx.componentRef.setInput('piezas', PIEZAS);
  fx.componentRef.setInput('letrasSinMueble', letrasSinMueble);
  const agregados: AltaDePiezaResult[] = [];
  fx.componentInstance.agregado.subscribe((r) => agregados.push(r));
  fx.detectChanges();
  return { fx, c: fx.componentInstance, simulaciones, altas, agregados };
}

/** La ventana va al `body` (appendTo): se busca ahí. */
const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
const enviar = () => q<HTMLButtonElement>('.am-pie button[type="submit"]');
async function pintar(fx: ReturnType<typeof montar>['fx']) {
  fx.detectChanges();
  await fx.whenStable();
  fx.detectChanges();
}
async function abrir(m: ReturnType<typeof montar>) {
  (m.fx.nativeElement.querySelector('.am-abrir') as HTMLButtonElement).click();
  await pintar(m.fx);
}
async function contar(m: ReturnType<typeof montar>) {
  vi.advanceTimersByTime(300);
  await pintar(m.fx);
}
async function teclear(m: ReturnType<typeof montar>, sel: string, valor: string) {
  const i = q<HTMLInputElement>(sel) as HTMLInputElement;
  i.value = valor;
  i.dispatchEvent(new Event('input'));
  await pintar(m.fx);
}
const cuenta = (nuevas: number, ya: number): SimularAltaResult => ({ ok: true, motivo: null, total: nuevas + ya, nuevas, ya_existian: ya, de_baja: 0, quedan_fuera: 0 });
const fixture = (over: Partial<AltaDePiezaResult>): AltaDePiezaResult =>
  ({ id: 'x', warehouse_id: 'w1', zona: 'T', tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3, fila: null, columna: null, orden: null, label: null, ubicaciones_nuevas: 6, ubicaciones_que_ya_existian: 0, repetida: false, ...over });

describe('[UB.PL.20] «Agregar mueble», montado', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    document.body.querySelectorAll('.p-dialog-mask, p-dialog').forEach((n) => n.remove());
  });

  it('al abrir propone la primera letra libre y pide la cuenta con ese mueble; la línea dice qué va a pasar', async () => {
    const m = montar();
    await abrir(m);
    expect(q<HTMLInputElement>('#am-letra')?.value).toBe('F');
    expect(q('.am-pasa')?.textContent?.trim()).toBe('Contando ubicaciones…');
    await contar(m);
    expect(m.simulaciones.length).toBe(1);
    expect(m.simulaciones[0].body).toEqual(expect.objectContaining({ warehouse_id: 'w1', zona: 'T', tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3 }));
    expect(enviar()?.disabled).toBe(true);
    m.simulaciones[0].r.next(cuenta(4, 2));
    await pintar(m.fx);
    expect(q('.am-pasa')?.textContent?.trim()).toBe('Se crean 4 ubicaciones nuevas; 2 ya existían y se suman a este mueble.');
    expect(enviar()?.disabled).toBe(false);
  });

  it('⛔ una letra repetida se dice al escribirla, no se cuenta y no se puede mandar', async () => {
    const m = montar();
    await abrir(m);
    await teclear(m, '#am-letra', 'e');
    await contar(m);
    expect(q('#am-letra-mal')?.textContent).toContain('La letra E ya es de Cabecera E');
    expect(q<HTMLInputElement>('#am-letra')?.getAttribute('aria-invalid')).toBe('true');
    expect(m.simulaciones.length).toBe(0);
    expect(enviar()?.disabled).toBe(true);
  });

  it('el alta lleva la MISMA llave que la cuenta, y el segundo clic no sale a la red', async () => {
    const m = montar();
    await abrir(m);
    await contar(m);
    m.simulaciones[0].r.next(cuenta(6, 0));
    await pintar(m.fx);
    enviar()?.click();
    await pintar(m.fx);
    enviar()?.click();
    m.c.guardar();
    await pintar(m.fx);
    expect(m.altas.length).toBe(1);
    expect(m.altas[0].body).toEqual({ id: m.simulaciones[0].body.id, warehouse_id: 'w1', zona: 'T', tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3, label: null });
    expect(m.altas[0].body.id).toMatch(/^[0-9a-f-]{36}$/);

    m.altas[0].r.next(fixture({ id: String(m.altas[0].body.id) }));
    await pintar(m.fx);
    expect(m.agregados.map((r) => r.id)).toEqual([m.altas[0].body.id]);
    expect(m.c.abierta()).toBe(false);
  });

  it('⛔ si el servidor se niega, lo dice en palabras, sigue abierta, y el reintento lleva la misma llave', async () => {
    const m = montar();
    await abrir(m);
    await contar(m);
    m.simulaciones[0].r.next(cuenta(6, 0));
    await pintar(m.fx);
    enviar()?.click();
    await pintar(m.fx);
    m.altas[0].r.error(new HttpErrorResponse({ status: 409, error: { message: 'La letra F ya es de Isla F: dos piezas con la misma letra producen los mismos códigos.' } }));
    await pintar(m.fx);
    expect([...document.body.querySelectorAll('.am-mal')].map((n) => n.textContent?.trim())).toContain('La letra F ya es de Isla F: dos piezas con la misma letra producen los mismos códigos.');
    expect(m.c.abierta()).toBe(true);
    expect(m.agregados.length).toBe(0);
    // La cuenta de antes del rechazo ya no vale: se vuelve a pedir, y hasta que llega no se manda.
    expect(enviar()?.disabled).toBe(true);
    await contar(m);
    expect(m.simulaciones.length).toBe(2);
    expect(m.simulaciones[1].body.id).toBe(m.altas[0].body.id);
    m.simulaciones[1].r.next(cuenta(6, 0));
    await pintar(m.fx);
    enviar()?.click();
    await pintar(m.fx);
    expect(m.altas.length).toBe(2);
    expect(m.altas[1].body.id).toBe(m.altas[0].body.id);
  });

  it('⛔ cerrada con Esc a la mitad del guardado, un rechazo la vuelve a mostrar con el motivo', async () => {
    const m = montar();
    await abrir(m);
    await contar(m);
    m.simulaciones[0].r.next(cuenta(6, 0));
    await pintar(m.fx);
    enviar()?.click();
    await pintar(m.fx);
    m.c.cerrar(false);
    expect(m.c.abierta()).toBe(false);
    m.altas[0].r.error(new HttpErrorResponse({ status: 409, error: { message: 'Ese mueble ya se agregó como Cabecera F. Cierra la ventana y vuelve a abrirla para agregar otro.' } }));
    await pintar(m.fx);
    expect(m.c.abierta()).toBe(true);
    expect(m.c.error()).toMatch(/Ese mueble ya se agregó como Cabecera F/);
  });

  it('⛔ si contar falla, lo dice y «Reintentar» vuelve a pedir la cuenta', async () => {
    const m = montar();
    await abrir(m);
    await contar(m);
    m.simulaciones[0].r.error(new HttpErrorResponse({ status: 0 }));
    await pintar(m.fx);
    expect(enviar()?.disabled).toBe(true);
    const otra = [...document.body.querySelectorAll<HTMLButtonElement>('.am-pasa button')].find((b) => b.textContent?.includes('Reintentar'));
    expect(otra).toBeTruthy();
    otra?.click();
    await contar(m);
    expect(m.simulaciones.length).toBe(2);
  });

  it('las letras con ubicaciones sueltas no se proponen: se ofrecen, y tocar una la escribe', async () => {
    const m = montar(['F', 'G']);
    await abrir(m);
    expect(q<HTMLInputElement>('#am-letra')?.value).toBe('H');
    const f = [...document.body.querySelectorAll<HTMLButtonElement>('.am-suelta')].find((b) => b.textContent === 'F');
    f?.click();
    await pintar(m.fx);
    expect(q<HTMLInputElement>('#am-letra')?.value).toBe('F');
  });

  it('cambiar de tipo no tira la letra que ya se escribió', async () => {
    const m = montar();
    await abrir(m);
    await teclear(m, '#am-letra', 'k');
    m.c.cambiarTipo('isla');
    await pintar(m.fx);
    expect(m.c.b().pasillo).toBe('K');
    expect(m.c.b().tipo).toBe('isla');
  });

  it('cerrar sin agregar devuelve el foco a «Agregar mueble»; después de agregar, no', async () => {
    const m = montar();
    await abrir(m);
    const boton = m.fx.nativeElement.querySelector('.am-abrir') as HTMLButtonElement;
    m.c.cerrar(false);
    m.c.alOcultar();
    await Promise.resolve();
    expect(document.activeElement).toBe(boton);
    boton.blur();
    await abrir(m);
    await contar(m);
    m.simulaciones.at(-1)?.r.next(cuenta(6, 0));
    await pintar(m.fx);
    enviar()?.click();
    await pintar(m.fx);
    m.altas[0].r.next(fixture({ id: String(m.altas[0].body.id) }));
    await pintar(m.fx);
    m.c.alOcultar();
    await Promise.resolve();
    expect(document.activeElement).not.toBe(boton);
  });

  it('una caja no pide letra ni racks, no pregunta al servidor y va con su nombre', async () => {
    const m = montar();
    await abrir(m);
    m.c.cambiarTipo('caja');
    await contar(m);
    expect(q('#am-letra')).toBeNull();
    expect(q<HTMLInputElement>('#am-nombre')?.value).toBe('Caja 1');
    expect(q('.am-pasa')?.textContent?.trim()).toBe('No lleva ubicaciones: no guarda mercancía con código.');
    expect(m.simulaciones.length).toBe(0);
    enviar()?.click();
    await pintar(m.fx);
    expect(m.altas[0].body).toEqual(expect.objectContaining({ tipo: 'caja', pasillo: null, racks: 1, niveles: 1, label: 'Caja 1' }));
  });

  it('otra vez abierta, la llave es otra: es otro mueble', async () => {
    const m = montar();
    await abrir(m);
    await contar(m);
    const primera = m.simulaciones[0].body.id;
    m.c.cerrar(false);
    await abrir(m);
    await contar(m);
    expect(m.simulaciones.at(-1)?.body.id).not.toBe(primera);
  });
});
