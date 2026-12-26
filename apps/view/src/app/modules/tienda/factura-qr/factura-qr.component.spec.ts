import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import type { FacturaPorQrTicket } from '@megadulces/contracts/pos/protocolo-caja';
import { FacturaQrComponent } from './factura-qr.component';
import { LLAVE_RECORDAR } from './factura-qr.logica';

/**
 * `[PDV.VAL]` R1d — La página pública de la factura por QR, con la API simulada: lo que ve el cliente en cada caso y lo
 * que se manda. La seguridad del servidor (S1–S12) la prueban `pos-factura-publica.*.spec.ts`.
 */
const CODIGO = 'AbCdEfGhIjKlMnOpQrStUv';
const URL = `/api/commercial/factura/${CODIGO}`;
const MORAL = 'AAA010101AA1';

const ticket = (o: Partial<FacturaPorQrTicket> = {}): FacturaPorQrTicket => ({
  sucursal: 'Yurécuaro', fecha: '2026-12-18', total_con_impuestos: 147.5, estado: 'por_confirmar', solicitud: 'disponible', cliente_en_ticket: false, ...o,
});

let fx: ComponentFixture<FacturaQrComponent>;
let http: HttpTestingController;
const texto = () => (fx.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
const el = <T extends Element>(sel: string) => (fx.nativeElement as HTMLElement).querySelector<T>(sel);
const boton = (t: string) => [...(fx.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;
async function pinta() { fx.detectChanges(); await fx.whenStable(); fx.detectChanges(); }
async function escribir(sel: string, v: string) { const i = el<HTMLInputElement>(sel)!; i.value = v; i.dispatchEvent(new Event('input')); await pinta(); }
async function marcar(sel: string) { el<HTMLInputElement>(sel)!.click(); await pinta(); }

async function abrir(t: FacturaPorQrTicket | null, status = 404) {
  TestBed.configureTestingModule({
    imports: [FacturaQrComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: CODIGO }) } } }],
  });
  http = TestBed.inject(HttpTestingController);
  fx = TestBed.createComponent(FacturaQrComponent);
  fx.detectChanges();
  const r = http.expectOne(URL);
  if (t) r.flush(t); else r.flush({ message: 'No encontramos ese ticket. Si lo acabas de pagar, intenta en unos minutos; si no, pide tu factura en la sucursal.' }, { status, statusText: 'x' });
  await pinta();
}

beforeEach(() => localStorage.clear());
afterEach(() => { http?.verify(); TestBed.resetTestingModule(); });

describe('[PDV.VAL] R1d la página de la factura por QR', () => {
  it('muestra sólo lo que trae el papel, y no se indexa ni manda la liga a otro sitio (S4, S12)', async () => {
    await abrir(ticket());
    expect(texto()).toContain('$147.50 con impuestos');
    expect(texto()).toContain('Yurécuaro · 18 de diciembre de 2026');
    expect(texto()).not.toContain(CODIGO);
    const meta = TestBed.inject(Meta);
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(meta.getTag('name="referrer"')?.content).toBe('no-referrer');
    expect(document.title).not.toContain(CODIGO);
  });

  it('sin ticket: el mismo mensaje del servidor, sin formulario', async () => {
    await abrir(null);
    expect(texto()).toContain('No encontramos ese ticket');
    expect(el('form')).toBeNull();
  });

  it('con el cliente en el ticket: un solo botón, y manda sólo el aviso', async () => {
    await abrir(ticket({ cliente_en_ticket: true }));
    expect(texto()).toContain('Sale a nombre del cliente registrado en tu compra.');
    expect(el('input[name=rfc]')).toBeNull();
    expect(boton('Pedir mi factura')!.disabled).toBe(true); // sin aceptar el aviso, no (S9)
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    await pinta();
    const r = http.expectOne((q) => q.url === URL && q.method === 'POST');
    expect(r.request.body).toEqual({ aviso_aceptado: true });
    r.flush({ estado: 'recibido', a_nombre_de: 'cliente_del_ticket', practica: false });
    await pinta();
    expect(texto()).toContain('Recibimos tu solicitud, a nombre del cliente registrado en tu compra. La sucursal Yurécuaro hará tu factura.');
  });

  it('el doble clic no manda dos pedidos', async () => {
    await abrir(ticket({ cliente_en_ticket: true }));
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    boton('Enviando…')?.click();
    (fx.componentInstance as FacturaQrComponent).enviar();
    expect(http.match((q) => q.method === 'POST')).toHaveLength(1);
  });

  it('RFC que no ha facturado: pide los cinco datos con los catálogos, propone el uso y los manda; recuerda si se pidió', async () => {
    await abrir(ticket());
    await escribir('input[name=rfc]', 'aaa010101aa1');
    await marcar('input[name=aviso]');
    await marcar('input[name=recordar]');
    // R1d: guardar los datos pide el celular; sin él, el botón se apaga y dice qué falta.
    expect(boton('Pedir mi factura')!.disabled).toBe(true);
    expect(texto()).toContain('Escribe tu celular a 10 números para guardar tus datos.');
    await escribir('input[name=celular]', '353 123 4567');
    boton('Pedir mi factura')!.click();
    await pinta();
    http.expectOne((q) => q.method === 'POST').flush({ estado: 'faltan_datos' });
    await pinta();
    http.expectOne(`${URL}/catalogos`).flush({
      regimenes: [
        { clave: '601', descripcion: 'General de Ley Personas Morales', persona_fisica: false, persona_moral: true },
        { clave: '612', descripcion: 'Personas Físicas con Actividades Empresariales', persona_fisica: true, persona_moral: false },
      ],
      usos_cfdi: [{ clave: 'G03', descripcion: 'Gastos en general', regimenes: ['601', '612'] }],
    });
    await pinta();
    expect(texto()).toContain('Escribe tus datos como vienen en tu constancia');
    const regs = [...el<HTMLSelectElement>('select[name=regimen]')!.options].map((o) => o.value);
    expect(regs).toEqual(['', '601']); // persona moral: el régimen de persona física no se ofrece
    await escribir('input[name=razon]', 'Abarrotes de Prueba');
    await escribir('input[name=cp]', '59000');
    const sel = el<HTMLSelectElement>('select[name=regimen]')!;
    sel.value = '601'; sel.dispatchEvent(new Event('change'));
    await pinta();
    expect(el<HTMLSelectElement>('select[name=uso]')!.value).toBe('G03'); // propuesto
    boton('Pedir mi factura')!.click();
    await pinta();
    const r = http.expectOne((q) => q.method === 'POST');
    expect(r.request.body).toEqual({ aviso_aceptado: true, registrar: true, celular: '3531234567', rfc: MORAL, razon_social: 'Abarrotes de Prueba', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' });
    r.flush({ estado: 'recibido', a_nombre_de: 'datos_escritos', practica: true });
    await pinta();
    expect(texto()).toContain('Solicitud de simulación recibida');
    expect(JSON.parse(localStorage.getItem(LLAVE_RECORDAR)!).rfc).toBe(MORAL);
    expect(texto()).toContain('La sucursal confirmará tu registro para tus próximas compras.');
  });

  it('ya tiene solicitud, venció, o lo dice el servidor al enviar: la página cambia entera', async () => {
    await abrir(ticket({ solicitud: 'ya_tiene' }));
    expect(texto()).toContain('Este ticket ya tiene una solicitud de factura');
    expect(el('form')).toBeNull();
    TestBed.resetTestingModule();
    await abrir(ticket({ solicitud: 'vencida' }));
    expect(texto()).toContain('Ya pasó el plazo para pedirla aquí');
    TestBed.resetTestingModule();
    await abrir(ticket({ cliente_en_ticket: true }));
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    await pinta();
    http.expectOne((q) => q.method === 'POST').flush({ message: 'Este ticket ya tiene una solicitud de factura.' }, { status: 409, statusText: 'x' });
    await pinta();
    expect(texto()).toContain('Este ticket ya tiene una solicitud de factura');
    expect(el('form')).toBeNull();
  });

  it('sin red, el título NO dice que el ticket no existe (auditoría: rótulo falso)', async () => {
    TestBed.configureTestingModule({
      imports: [FacturaQrComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: CODIGO }) } } }],
    });
    http = TestBed.inject(HttpTestingController);
    fx = TestBed.createComponent(FacturaQrComponent);
    fx.detectChanges();
    http.expectOne(URL).error(new ProgressEvent('error'), { status: 0 });
    await pinta();
    expect(texto()).toContain('No pudimos abrir tu ticket');
    expect(texto()).not.toContain('No encontramos ese ticket');
    expect(texto()).toContain('Revisa tu internet');
  });

  it('quien guardó sus datos en el teléfono ve un botón con su nombre, y se mandan los cinco datos', async () => {
    localStorage.setItem(LLAVE_RECORDAR, JSON.stringify({ rfc: MORAL, razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000', correo: '', celular: '3531234567' }));
    await abrir(ticket());
    expect(texto()).toContain('A nombre de ABARROTES DE PRUEBA · RFC ' + MORAL);
    expect(el('input[name=razon]')).toBeNull();
    expect(texto()).toContain('Acepta el aviso de privacidad.'); // el botón apagado dice qué falta
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    await pinta();
    const r = http.expectOne((q) => q.method === 'POST');
    expect(r.request.body).toEqual({ aviso_aceptado: true, registrar: true, celular: '3531234567', rfc: MORAL, razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' });
    r.flush({ estado: 'recibido', a_nombre_de: 'datos_escritos', practica: false });
    await pinta();
  });

  it('si no carga la lista de regímenes se dice, y «Reintentar» la vuelve a pedir sin perder lo escrito', async () => {
    await abrir(ticket());
    await escribir('input[name=rfc]', MORAL);
    boton('Cambiar mis datos')!.click();
    await pinta();
    http.expectOne(URL + '/catalogos').flush({ message: 'x' }, { status: 500, statusText: 'x' });
    await pinta();
    await escribir('input[name=razon]', 'Abarrotes');
    expect(texto()).toContain('No se cargó la lista de regímenes.');
    boton('Reintentar')!.click();
    await pinta();
    http.expectOne(URL + '/catalogos').flush({ regimenes: [{ clave: '601', descripcion: 'General', persona_fisica: false, persona_moral: true }], usos_cfdi: [] });
    await pinta();
    expect(texto()).not.toContain('No se cargó la lista');
    expect(el<HTMLInputElement>('input[name=razon]')!.value).toBe('Abarrotes');
  });

  it('NEGATIVA: sin «guardar mis datos» no se pide ni se manda el celular; con el cliente del ticket ni se ofrece', async () => {
    await abrir(ticket({ cliente_en_ticket: true }));
    expect(el('input[name=recordar]')).toBeNull(); // el cliente del ticket ya está registrado
    TestBed.resetTestingModule();
    await abrir(ticket());
    await escribir('input[name=rfc]', MORAL);
    expect(el('input[name=celular]')).toBeNull();
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    await pinta();
    const r = http.expectOne((q) => q.method === 'POST');
    expect(r.request.body).toEqual({ aviso_aceptado: true, rfc: MORAL });
    r.flush({ estado: 'recibido', a_nombre_de: 'rfc_conocido', practica: false });
    await pinta();
    expect(texto()).not.toContain('confirmará tu registro');
  });

  it('un dato que el servidor rechaza se dice en una línea y el formulario sigue', async () => {
    await abrir(ticket());
    await escribir('input[name=rfc]', MORAL);
    await marcar('input[name=aviso]');
    boton('Pedir mi factura')!.click();
    await pinta();
    http.expectOne((q) => q.method === 'POST').flush({ message: 'Ese es el RFC de público en general: escribe el RFC al que va la factura.' }, { status: 400, statusText: 'x' });
    await pinta();
    expect(el('.fq-accion [role=alert]')?.textContent).toContain('público en general'); // junto al botón, siempre a la vista
    expect(el('form')).not.toBeNull();
  });
});
