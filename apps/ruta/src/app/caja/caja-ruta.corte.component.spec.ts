import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { CajaRutaComponent } from './caja-ruta.component';
import { mundo, proveedores, type Mundo } from './prueba-caja-ruta';
import { VentaRutaService } from './venta-ruta.service';

const PZA = '7501000000011', CJA = '7501000000012', CHICLE = '7501000000028';
let m: Mundo, f: ComponentFixture<CajaRutaComponent>, el: HTMLElement, v: VentaRutaService;
const quieto = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5)); await f.whenStable(); f.detectChanges(); } };
const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || (b.getAttribute('aria-label') ?? '').startsWith(t)) as HTMLButtonElement;
const tocar = async (t: string) => { const b = boton(t); expect(b, 'botón ' + t).toBeTruthy(); b.click(); await quieto(); };
const leer = async (c: string) => { await v.leer(c); await quieto(); };
beforeEach(async () => {
  localStorage.clear(); m = mundo();
  TestBed.configureTestingModule({ imports: [CajaRutaComponent], providers: proveedores(m) });
  f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement; v = f.debugElement.injector.get(VentaRutaService);
  document.body.appendChild(el); f.detectChanges(); await quieto();
});

describe('[RD.CAJA.3] quitar, devolver y corte con toques', () => {
  it('empezar no pide contar dinero: en ruta no hay fondo', async () => {
    expect(v.vista()).toBe('empezar'); expect(el.querySelector('app-ruta-conteo')).toBeNull(); expect(el.textContent!.toLowerCase()).not.toContain('fondo');
    await tocar('Empezar el día'); expect(v.vista()).toBe('vender'); expect(v.turno()?.fondo).toBe(0); await tocar('Cerrar día'); expect(el.textContent!.toLowerCase()).not.toContain('fondo');
  });
  it('el conteo se puede teclear: 12 billetes sin tocar 12 veces, y el primer número reemplaza', async () => {
    await tocar('Empezar el día'); await tocar('Cerrar día');
    await tocar('0 de $200'); await tocar('1'); await tocar('2'); expect(el.textContent).toContain('$2,400.00');
    await tocar('Listo'); await tocar('12 de $200'); await tocar('3'); expect(v.vista()).toBe('corte'); await tocar('Listo'); expect(el.querySelector('.cr-pie')!.textContent).toContain('$600.00');
  });
  it('quitar: el botón no se prende sin motivo; después el producto queda tachado', async () => {
    await tocar('Empezar el día'); await leer(PZA); await leer(CHICLE); await tocar('Paleta de prueba'); await tocar('Quitar producto');
    expect(el.textContent).toContain('de $15.50 a $5.50'); expect(boton('Quitar producto').disabled).toBe(true);
    await tocar('Se escaneó de más'); await tocar('Quitar producto');
    expect(el.querySelector('.cr-quitado')!.textContent).toContain('Quitado: Se escaneó de más'); expect(el.querySelector('.cr-total')!.textContent).toBe('$5.50');
  });
  it('cancelar pregunta primero, y se puede seguir con la venta', async () => {
    await tocar('Empezar el día'); await leer(PZA); await tocar('Cancelar ticket'); expect(el.querySelector('h1')!.textContent).toBe('Cancelar ticket');
    await tocar('Seguir con la venta'); expect(v.lineas()).toHaveLength(1);
    await tocar('Cancelar ticket'); await tocar('El cliente ya no'); await tocar('Cancelar el ticket'); expect(v.lineas()).toHaveLength(0);
  });
  it('devolver desde los tickets: busca, elige, devuelve y ya no se puede tocar', async () => {
    await tocar('Empezar el día'); await leer(PZA); await v.cobrarEfectivo(20); await quieto(); await tocar('Siguiente venta'); await tocar('Tickets');
    await tocar('Público en general'); await tocar('Devolver este ticket'); expect(el.textContent).toContain('Regresa $10.00 en efectivo'); expect(boton('Devolver ticket').disabled).toBe(true);
    await tocar('El cliente lo regresa'); await tocar('Devolver ticket'); expect(el.querySelector('pre')!.textContent).toContain('Se regresó en efectivo'); await tocar('Volver a los tickets');
    expect(el.querySelector('.cr-quitado')!.textContent).toContain('Devuelto: El cliente lo regresa'); await tocar('Ver comprobante'); expect(v.vista()).toBe('comprobante');
  });
  it('el corte no enseña lo esperado ni la diferencia en ninguna de sus pantallas', async () => {
    await tocar('Empezar el día'); await leer(CJA); await v.cobrarEfectivo(90); await quieto(); await tocar('Siguiente venta');
    const vistas: string[] = []; const ver = () => vistas.push(el.textContent!);
    await tocar('Cerrar día'); ver(); await tocar('Agregar uno de $100'); ver(); await tocar('Revisar corte'); ver(); expect(el.textContent).toContain('$100.00'); await tocar('Entregar corte'); ver(); expect(boton('Recibir corte').disabled).toBe(true); for (const n of '480913') await tocar(n); expect(el.textContent).not.toContain('480913'); await tocar('Recibir corte'); ver(); expect(el.textContent).toContain('Recibió: SUPER1');
    expect(el.textContent).toContain('Corte entregado'); expect(el.textContent).toContain('este corte no entra a Caja General');
    for (const t of vistas) { expect(t).not.toContain('$90.00'); expect(t).not.toContain('$10.00'); }   // esperado y sobrante
  });
  it('«atrás» regresa un paso; entregado el corte, deja salir', async () => {
    await tocar('Empezar el día'); await tocar('Cerrar día'); await tocar('Revisar corte'); await tocar('Volver'); expect(v.vista()).toBe('corte');
    expect(f.componentInstance.puedeSalir()).toBe(false); await quieto(); expect(v.vista()).toBe('vender');
    v.ir('entregar'); await v.entregarCorte(); await quieto(); expect(f.componentInstance.puedeSalir()).toBe(true);
  });
});
