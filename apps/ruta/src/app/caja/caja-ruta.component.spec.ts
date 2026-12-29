import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AtrasService } from '../atras.service';
import { CajaRutaComponent } from './caja-ruta.component';
import { mundo, proveedores, type Mundo } from './prueba-caja-ruta';

const PZA = '7501000000011', CHICLE = '7501000000028';
let m: Mundo, f: ComponentFixture<CajaRutaComponent>, el: HTMLElement;
const quieto = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5)); await f.whenStable(); f.detectChanges(); } };
const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || b.getAttribute('aria-label') === t) as HTMLButtonElement;
const tocar = async (t: string) => { const b = boton(t); expect(b, 'botón ' + t).toBeTruthy(); b.click(); await quieto(); };
/** El lector: teclas pegadas y Enter, sobre lo que tenga el foco. Devuelve si el Enter quedó frenado. */
const escanear = async (codigo: string, sobre: Element = document.activeElement ?? document.body) => {
  for (const k of codigo) {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    const foco = document.activeElement as HTMLInputElement | null;
    if ((foco ?? sobre).dispatchEvent(e) && foco?.tagName === 'INPUT') foco.value += k;
  }
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  const libre = (document.activeElement ?? sobre).dispatchEvent(enter);
  await quieto();
  return !libre;
};
beforeEach(async () => {
  localStorage.clear(); m = mundo();
  TestBed.configureTestingModule({ imports: [CajaRutaComponent], providers: proveedores(m) });
  f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement; document.body.appendChild(el); f.detectChanges(); await quieto();
  await tocar('Empezar sin fondo');
});

describe('[RD.CAJA.2] la caja de ruta en pantalla', () => {
  it('siempre dice que es práctica', () => expect(el.querySelector('header')!.textContent).toContain('Práctica'));
  it('el lector cae en el ticket aunque el foco esté en un botón, y no lo aprieta', async () => {
    await escanear(PZA); boton('Buscar').focus();
    expect(await escanear(CHICLE)).toBe(true);
    expect(el.textContent).toContain('Paleta de prueba'); expect(el.textContent).toContain('Chicle de prueba'); expect(el.querySelector('app-ruta-vender')).toBeTruthy();
  });
  it('el segundo código no se pega al primero', async () => { await escanear(PZA); await escanear(PZA); expect(el.querySelector('.cr-cant')!.textContent).toContain('2 piezas'); });
  it('vende y cobra con toques: teclado, cambio y siguiente venta', async () => {
    await escanear(PZA); await tocar('Cobrar'); await tocar('2'); await tocar('0');
    expect(el.querySelector('.cr-pie')!.textContent).toContain('$10.00');
    await tocar('Cobrar efectivo'); expect(el.querySelector('.cr-cambio')!.textContent).toBe('$10.00'); expect(el.textContent).toContain('no se mandó ni se imprimió nada');
    await escanear(CHICLE); expect(el.querySelector('app-ruta-vender')).toBeTruthy(); expect(el.textContent).toContain('Chicle de prueba');
  });
  it('un escaneo en «Cobrar» no aprieta el botón ni entra callado', async () => {
    await escanear(PZA); await tocar('Cobrar'); await tocar('Exacto'); boton('Cobrar efectivo').focus();
    expect(await escanear(CHICLE)).toBe(true);
    expect(el.querySelector('app-ruta-cobrar')).toBeTruthy(); expect(el.querySelector('.cr-aviso')!.textContent).toContain('no entró');
  });
  it('sin señal enseña el ticket impreso', async () => { m.offline.set(true); await escanear(PZA); await tocar('Cobrar'); await tocar('Exacto'); await tocar('Cobrar efectivo'); expect(el.querySelector('.cr-papel')!.textContent).toContain('SIN VALOR'); expect(el.textContent).toContain('Sin señal'); });
  it('«atrás» regresa a la venta antes de salir', async () => { await escanear(PZA); await tocar('Cobrar'); expect(f.componentInstance.puedeSalir()).toBe(false); await quieto(); expect(el.querySelector('app-ruta-vender')).toBeTruthy(); expect(f.componentInstance.puedeSalir()).toBe(true); });
  it('pregunta el permiso de WhatsApp una vez, sin enseñar el número completo', async () => {
    await tocar('Público en general'); await tocar('Abarrotes Uno'); expect(el.textContent).toContain('termina en 4567'); expect(el.textContent).not.toContain('4431234567');
    await tocar('Sí quiere'); expect(el.querySelector('.cr-cliente')!.textContent).toContain('Ticket por WhatsApp');
  });
});

describe('[RD.CAJA.9] la caja en su propia app', () => {
  const atras = () => TestBed.inject(AtrasService).pantalla!();
  it('«atrás» a medio cobro regresa a la venta con el ticket; en la venta lo deja pasar, y al salir se suelta', async () => {
    await escanear(PZA); await tocar('Cobrar'); expect(atras()).toBe(true); await quieto();
    expect(el.querySelector('app-ruta-vender')).toBeTruthy(); expect(el.textContent).toContain('Paleta de prueba'); expect(atras()).toBe(false);
    f.destroy(); expect(TestBed.inject(AtrasService).pantalla).toBeNull();
  });
  it('con el día de otra persona abierto, lo principal es entrar con ese usuario y no «Reintentar»', async () => {
    m.usuario = 'otra'; f.destroy(); TestBed.resetTestingModule(); TestBed.configureTestingModule({ providers: proveedores(m) });
    f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement; document.body.appendChild(el); await quieto();
    expect(el.textContent).toContain('tiene abierto el día de'); expect(el.textContent).not.toContain('Reintentar');
    expect(el.querySelector('a.cr-cta')?.getAttribute('href')).toBe('/entrar');
  });
  it('ya no manda a la app del vendedor', () => expect([...el.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/cuenta']));
});
