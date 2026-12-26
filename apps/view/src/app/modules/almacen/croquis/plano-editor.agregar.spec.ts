/**
 * `[UB.PL.20]` R6b — El editor con «Agregar mueble». Lo que se mira:
 *  - el botón está en la bandeja, junto a lo que está fuera del plano;
 *  - al nacer un mueble, el editor avisa (para que quien lo hospeda pida el croquis) y, cuando llegan sus
 *    caras, la primera queda EN LA MANO y con el foco: lo siguiente es ponerla en su lugar (regla 7).
 *  - ⛔ si sus caras todavía no llegan, no toma ninguna otra, y no deja agregar otro mientras;
 *  - dice, dentro de la ventana, qué se agregó y con cuántas ubicaciones.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import type { AltaDePiezaResult, FixtureFace, WarehouseFixture } from '@megadulces/contracts';

import { PlanoEditorComponent } from './plano-editor.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

const pieza = (id: string, pasillo: string, tipo: WarehouseFixture['tipo'], racks: number): WarehouseFixture =>
  ({ id, warehouse_id: 'w1', zona: 'T', tipo, pasillo, racks, niveles: 3, label: null, fila: null, columna: null, orden: null });
const cara = (id: string, fixture_id: string, l: [number, number, FixtureFace['mira']] | null): FixtureFace =>
  ({ id, fixture_id, slot: 1, racks_modo: 'todos', rack_desde: null, rack_hasta: null, label: null, fila: l ? l[0] : null, columna: l ? l[1] : null, mira: l ? l[2] : null }) as FixtureFace;

function montar() {
  TestBed.configureTestingModule({
    imports: [PlanoEditorComponent],
    providers: [provideZonelessChangeDetection(), { provide: AlmacenUbicacionesCatalogoService, useValue: {} }],
  });
  const fx = TestBed.createComponent(PlanoEditorComponent);
  fx.componentRef.setInput('warehouseId', 'w1');
  fx.componentRef.setInput('zona', 'T');
  fx.componentRef.setInput('piezas', [pieza('A', 'A', 'anaquel', 4)]);
  fx.componentRef.setInput('caras', [cara('An', 'A', [1, 1, 'abajo'])]);
  const avisos: string[] = [];
  fx.componentInstance.muebleAgregado.subscribe((r) => avisos.push(r.id));
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  return { fx, c: fx.componentInstance, avisos };
}
const alta = (id: string): AltaDePiezaResult =>
  ({ id, warehouse_id: 'w1', zona: 'T', tipo: 'cabecera', pasillo: 'F', racks: 2, niveles: 3, fila: null, columna: null, orden: null, label: null, ubicaciones_nuevas: 6, ubicaciones_que_ya_existian: 0, repetida: false });

describe('[UB.PL.20] el editor con «Agregar mueble»', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('el botón está en la bandeja de lo que está fuera del plano', () => {
    const { fx } = montar();
    const bandeja = (fx.nativeElement as HTMLElement).querySelector('.pe-bandeja');
    expect(bandeja?.querySelector('app-agregar-mueble button')?.textContent?.trim()).toBe('Agregar mueble');
  });

  it('al nacer un mueble avisa, y cuando llegan sus caras la primera queda en la mano y con el foco', async () => {
    const { fx, c, avisos } = montar();
    c.alAgregar(alta('F'));
    fx.detectChanges();
    expect(avisos).toEqual(['F']);
    // ⛔ Sus caras todavía no llegan: no toma ninguna otra, ni deja agregar otro mientras.
    expect(c.tomada()).toBeNull();
    expect(((fx.nativeElement as HTMLElement).querySelector(".am-abrir") as HTMLButtonElement).disabled).toBe(true);
    expect((fx.nativeElement as HTMLElement).textContent).toContain("Cabecera F se agregó con 6 ubicaciones nuevas. Ya está en la mano: ponlo en el plano.");

    fx.componentRef.setInput('piezas', [pieza('A', 'A', 'anaquel', 4), pieza('F', 'F', 'cabecera', 2)]);
    fx.componentRef.setInput('caras', [cara('An', 'A', [1, 1, 'abajo']), cara('Fn', 'F', null)]);
    fx.detectChanges();
    await fx.whenStable();
    await Promise.resolve();
    expect(c.tomada()).toBe('Fn');
    expect((document.activeElement as HTMLElement | null)?.getAttribute('data-pe')).toBe('Fn');
    expect((fx.nativeElement as HTMLElement).querySelector('.pe-linea')?.textContent).toContain('Cabecera F');
    expect(((fx.nativeElement as HTMLElement).querySelector(".am-abrir") as HTMLButtonElement).disabled).toBe(false);
  });
});
