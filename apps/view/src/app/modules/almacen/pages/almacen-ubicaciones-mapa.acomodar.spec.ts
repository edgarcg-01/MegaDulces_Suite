import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';
import { By } from '@angular/platform-browser';
import { Dialog } from 'primeng/dialog';
import { DevolverFocoDirective } from '../../../shared/directives/devolver-foco.directive';

/**
 * `[UB.PL.26]` Al cerrar «Acomodar el croquis», el teclado vuelve al botón que la abrió.
 *
 * Medido en prod el 2026-12-18: al cerrar la ventana el foco caía en el `<body>`, así que quien
 * trabaja con teclado o lector perdía su lugar en la pantalla, y la equis no tenía nombre que leer.
 * La ventana usa la pieza compartida `appDevolverFoco` (`[LE.6.11]`), que ya tiene su prueba; aquí se
 * mira que esta ventana la lleve y que el foco regrese de verdad.
 *
 * El montaje es el de `almacen-ubicaciones-mapa.enfrente.spec.ts`, recortado. ⛔ No levanta ningún
 * backend (regla 3): las señales se ponen a mano.
 */

const nivel = (pasillo: string, rack: number): WarehouseLocationRow =>
  ({
    id: `${pasillo}${rack}`, warehouse_id: 'w', warehouse_code: '01', code: `T${pasillo}0${rack}1`, label: null, familia: 'ubicacion',
    zona: 'T', pasillo, rack, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
    pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0,
    updated_at: '2026-12-17T00:00:00.000Z',
  }) as WarehouseLocationRow;

const UBICACIONES = [1, 2, 3, 4].map((r) => nivel('A', r));
const WAREHOUSE = { id: 'w', code: '01', name: 'La Piedad Padre Hidalgo' };
const PIEZAS = [{ id: 'A', warehouse_id: 'w', zona: 'T', tipo: 'anaquel', pasillo: 'A', racks: 4, niveles: 1, fila: null, columna: null, orden: 0, label: null }];
const CARAS = [
  { id: 'An', fixture_id: 'A', slot: 1, racks_modo: 'nones', rack_desde: null, rack_hasta: null, label: null, fila: 1, columna: 1, mira: 'abajo' },
  { id: 'Ap', fixture_id: 'A', slot: 2, racks_modo: 'pares', rack_desde: null, rack_hasta: null, label: null, fila: 3, columna: 1, mira: 'arriba' },
];

function montar() {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as {
    data: { set: (v: unknown) => void }; croquis: { set: (v: unknown) => void }; zona: { set: (v: 'T' | 'B') => void };
    puedeGestionar: () => boolean;
  };
  c.puedeGestionar = () => true;
  c.zona.set('T');
  c.data.set({
    alcance: { todas: false, almacenes: [{ ...WAREHOUSE, ubicaciones: UBICACIONES.length, productos: 0 }] },
    warehouse: WAREHOUSE,
    resumen: { total: 4, activas: 4, bloqueadas: 0, bajas: 0, con_formato: 4, legado: 0, con_contenido: 0, acomodo_medido: true },
    ubicaciones: UBICACIONES,
  });
  c.croquis.set({ warehouse: WAREHOUSE, zona: 'T', piezas: PIEZAS, caras: CARAS, sin_pieza: 0, sin_pieza_letras: [] } as unknown as CroquisResponse);
  fixture.detectChanges();
  const ventana = fixture.debugElement.queryAll(By.directive(Dialog)).find((d) => { const h = (d.componentInstance as { header: unknown }).header; return (typeof h === 'function' ? h() : h) === 'Acomodar el croquis'; });
  return { fixture, el: fixture.nativeElement as HTMLElement, ventana };
}

describe('[UB.PL.26] cerrar «Acomodar el croquis» devuelve el teclado a su botón', () => {
  it('la ventana lleva la pieza que devuelve el foco, y su equis se llama «Cerrar»', () => {
    const { ventana } = montar();
    expect(ventana).toBeTruthy();
    expect(ventana!.injector.get(DevolverFocoDirective, null)).not.toBeNull();
    expect((ventana!.componentInstance as Dialog).closeAriaLabel()).toBe('Cerrar');
  });

  it('con el botón enfocado, al ocultarse la ventana el foco regresa a él y no al body', async () => {
    const { el, ventana } = montar();
    const boton = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Acomodar el croquis');
    expect(boton).toBeTruthy();
    boton!.focus();
    expect(document.activeElement).toBe(boton);
    // Lo que pasa al abrir: el foco entra a la ventana.
    const dentro = document.createElement('button');
    dentro.className = 'p-dialog';
    document.body.appendChild(dentro);
    dentro.focus();
    expect(document.activeElement).toBe(dentro);
    (ventana!.componentInstance as Dialog).onHide.emit({});
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(boton);
    dentro.remove();
  });
});
