import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { CajaRutaComponent } from './caja-ruta.component';
import { mundo, proveedores, registrado, type Mundo } from './prueba-caja-ruta';
import { VentaRutaService } from './venta-ruta.service';

let m: Mundo, f: ComponentFixture<CajaRutaComponent>, el: HTMLElement, v: VentaRutaService;
const quieto = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5)); await f.whenStable(); f.detectChanges(); } };
const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || (b.getAttribute('aria-label') ?? '').startsWith(t)) as HTMLButtonElement;
const tocar = async (t: string) => { const b = boton(t); expect(b, 'botón ' + t).toBeTruthy(); b.click(); await quieto(); };
const abrir = async (registrar: boolean) => {
  localStorage.clear(); m = mundo();
  m.central.embarques = [{ serie: 'E', folio: '900', fecha: '2026-12-28', renglones: [{ sku: 'A1', producto: 'Paleta de prueba', unidad: 'CJA', cantidad: 37 }, { sku: 'B2', producto: 'Chicle de prueba', unidad: 'PZA', cantidad: 20 }] }];
  if (registrar) await registrado(m);
  TestBed.resetTestingModule(); TestBed.configureTestingModule({ imports: [CajaRutaComponent], providers: proveedores(m) });
  f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement; v = f.debugElement.injector.get(VentaRutaService);
  document.body.appendChild(el); f.detectChanges(); await quieto(); await tocar('Empezar el día');
};
beforeEach(() => { document.body.innerHTML = ''; });

describe('[RD.CAJA.6] el camión con toques', () => {
  it('dice hasta cuándo está leído Kepler', async () => { await abrir(true); await tocar('Camión'); expect(el.textContent).toMatch(/Traspasos de Kepler hasta hoy \d/); });
  it('sin ruta registrada no hay «Camión»', async () => { await abrir(false); expect(boton('Camión')).toBeUndefined(); });
  it('contar no enseña la cantidad del embarque; al firmar sí, sólo lo que no coincide', async () => {
    await abrir(true); await tocar('Camión'); await tocar('Traspaso 900'); expect(el.textContent).toContain('Paleta de prueba'); expect(el.textContent).not.toContain('37');
    await tocar('3'); await tocar('Guardar conteo'); expect(el.textContent).toContain('otra vez'); expect(el.textContent).not.toContain('37');
    await tocar('3'); await tocar('Guardar conteo'); await tocar('2'); await tocar('0'); await tocar('Guardar conteo');
    expect(el.textContent).toContain('1 producto no coincide'); expect(el.textContent).toContain('Traspaso 37, subieron 3');
    await tocar('Salir sin quien firme'); await tocar('Sí, salir sin firma'); expect(v.vista()).toBe('camion'); expect(el.textContent).toContain('No hay traspasos por recibir');
  });
  it('regresar: se busca, se elige, se dice cuántos y por qué', async () => {
    await abrir(true); await tocar('Camión'); await tocar('Regresar mercancía');
    const i = el.querySelector('input') as HTMLInputElement; i.value = 'chicle'; i.dispatchEvent(new Event('input')); await quieto();
    await tocar('Chicle de prueba'); await tocar('4'); expect(boton('Agregar al regreso').disabled).toBe(true);
    await tocar('Dañado'); await tocar('Agregar al regreso'); expect(el.textContent).toContain('4 piezas · Dañado');
    await tocar('Entregar 1 producto'); await tocar('Guardar sin quien reciba'); await tocar('Sí, guardar sin firma'); expect(v.vista()).toBe('camion');
  });
});
