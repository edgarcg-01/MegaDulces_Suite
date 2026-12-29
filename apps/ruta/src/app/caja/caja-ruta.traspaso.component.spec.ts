import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EmbarqueDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import { CajaRutaComponent } from './caja-ruta.component';
import { CamionRutaService } from './camion-ruta.service';
import { mundo, proveedores, registrado, type Mundo } from './prueba-caja-ruta';
import { VentaRutaService } from './venta-ruta.service';

/** `[RD.CAJA.12]` El traspaso de la sucursal: separar los ajustes de inventario y contar con el día cerrado. */
let m: Mundo, f: ComponentFixture<CajaRutaComponent>, el: HTMLElement, v: VentaRutaService, c: CamionRutaService;
const quieto = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 5)); await f.whenStable(); f.detectChanges(); } };
const boton = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || (b.getAttribute('aria-label') ?? '').startsWith(t)) as HTMLButtonElement;
const tocar = async (t: string) => { const b = boton(t); expect(b, 'botón ' + t).toBeTruthy(); b.click(); await quieto(); };
const traspaso = (folio: string, mas: Partial<EmbarqueDeRuta> = {}): EmbarqueDeRuta => ({ serie: '2', folio, fecha: '2026-12-28', renglones: [{ sku: 'A1', producto: 'Paleta de prueba', unidad: 'CJA', cantidad: 6 }], ...mas });
const montar = async () => {
  TestBed.resetTestingModule(); TestBed.configureTestingModule({ imports: [CajaRutaComponent], providers: proveedores(m) });
  document.body.innerHTML = ''; f = TestBed.createComponent(CajaRutaComponent); el = f.nativeElement;
  v = f.debugElement.injector.get(VentaRutaService); c = f.debugElement.injector.get(CamionRutaService);
  document.body.appendChild(el); f.detectChanges(); await quieto();
};
const cargas = async () => (await m.almacen.desdeElUltimo([])).filter((e) => e.kind === 'carga_recibida');
beforeEach(async () => {
  localStorage.clear(); m = mundo(); await registrado(m);
  m.central.embarques = [traspaso('900', { nota: 'TRASPASO DE SUC. CANINDO A RD 21', ajuste: false }), traspaso('901', { nota: 'SOBRANTE DE INVENTARIO RD 21', ajuste: true }), traspaso('902', { nota: 'SE CAMBIO EL COD 1 POR EL 2', ajuste: false })];
  await montar();
});

describe('[RD.CAJA.12] ajustes de inventario', () => {
  it('no se ofrecen como carga: van aparte con su nota, y sólo se cuentan si alguien dice que sí subió', async () => {
    await tocar('Empezar el día'); await tocar('Camión');
    expect(c.cargas().map((e) => e.folio)).toEqual(['900', '902']); expect(boton('Traspaso 901')).toBeUndefined();
    expect(el.textContent).toContain('Ajustes de inventario'); expect(el.textContent).toContain('SOBRANTE DE INVENTARIO RD 21');
    expect(el.textContent).toContain('SE CAMBIO EL COD 1 POR EL 2'); expect(el.textContent).not.toContain('TRASPASO DE SUC');
    await tocar('Sí subió el traspaso 901'); expect(v.vista()).toBe('carga'); expect(c.carga()?.embarque.folio).toBe('901');
  });
  it('con puros ajustes dice que no hay nada por recibir', async () => {
    m.central.embarques = [traspaso('901', { nota: 'FALTANTE DE INVENTARIO', ajuste: true })];
    await tocar('Empezar el día'); await tocar('Camión'); expect(el.textContent).toContain('No hay traspasos por recibir.');
  });
  it('un equipo que bajó el traspaso con la versión anterior, sin nota, lo sigue ofreciendo', async () => {
    m.central.embarques = [traspaso('903')]; await tocar('Empezar el día'); await tocar('Camión'); expect(boton('Traspaso 903')).toBeTruthy();
  });
});

describe('[RD.CAJA.12] contar con el día cerrado', () => {
  it('desde «Empieza tu día»: se cuenta y se firma sin abrir la venta, y «Volver» nunca cae en ella', async () => {
    await tocar('Ir al camión'); expect(v.vista()).toBe('camion'); expect(el.querySelector('nav')).toBeNull(); expect(el.querySelector('h1')!.textContent).toBe('Camión');
    await tocar('Volver'); expect(v.vista()).toBe('empezar'); await tocar('Ir al camión');
    await tocar('Traspaso 900'); await tocar('6'); await tocar('Guardar conteo'); for (const n of '480913') await tocar(n); await tocar('Firmar carga');
    expect(v.vista()).toBe('camion'); expect(v.turno()).toBeNull(); expect(await cargas()).toHaveLength(1); expect(f.componentInstance.puedeSalir()).toBe(false); expect(v.vista()).toBe('empezar');
  });
  it('después del corte lleva al camión, y lo contado ahí no se vuelve a ofrecer al abrir el día siguiente sin haber subido', async () => {
    m.offline.set(true); await tocar('Empezar el día'); await v.entregarCorte(); await quieto(); m.offline.set(false); m.central.falla = 503;
    await tocar('Ir al camión'); await tocar('Traspaso 900'); await tocar('6'); await tocar('Guardar conteo'); await tocar('Salir sin quien firme'); await tocar('Sí, salir sin firma');
    await tocar('Volver'); await tocar('Empezar el día'); await montar(); await tocar('Camión');
    expect(await cargas()).toHaveLength(1); expect(c.cargas().map((e) => e.folio)).toEqual(['902']);
  });
  it('el equipo sin ruta no ofrece el camión', async () => { m = mundo(); localStorage.clear(); await montar(); expect(v.vista()).toBe('empezar'); expect(boton('Ir al camión')).toBeUndefined(); });
});
