import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.PL.24]` El panel del rack dice qué tiene enfrente LEYÉNDOLO DEL PLANO. Antes lo deducía del
 * número («Frente de nones, enfrente del D02») y lo afirmaba de las 26 racks de cabecera de prod, que
 * tienen una sola cara, y de racks que no están en el plano. La regla tiene sus pruebas en contracts
 * (`warehouse-plano.enfrente.spec.ts`); aquí se mira lo que lee la persona.
 *
 * La tienda es la de `almacen-ubicaciones-mapa.plano.spec.ts`, copiada para no tocar esa prueba.
 * ⛔ No levanta ningún backend (regla 3): las señales se ponen a mano.
 */

const nivel = (pasillo: string, rack: number): WarehouseLocationRow =>
  ({
    id: `${pasillo}${rack}`, warehouse_id: 'w', warehouse_code: '01', code: `T${pasillo}0${rack}1`, label: null, familia: 'ubicacion',
    zona: 'T', pasillo, rack, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
    pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0,
    updated_at: '2026-12-17T00:00:00.000Z',
  }) as WarehouseLocationRow;

/** A con 4 racks; C con ubicaciones hasta el 4 aunque su mueble diga 2; D, cabecera de 2; I, sin una sola ubicación. */
const UBICACIONES = [
  ...[1, 2, 3, 4].map((r) => nivel('A', r)),
  ...[1, 2, 3, 4].map((r) => nivel('C', r)),
  ...[1, 2].map((r) => nivel('D', r)),
];

const WAREHOUSE = { id: 'w', code: '01', name: 'La Piedad Padre Hidalgo' };
const pieza = (id: string, tipo: string, pasillo: string, racks: number) =>
  ({ id, warehouse_id: 'w', zona: 'T', tipo, pasillo, racks, niveles: 1, fila: null, columna: null, orden: 0, label: null });
const cara = (
  id: string, fixture_id: string, racks_modo: string, lugar: [number, number, string] | null,
  tramo: [number | null, number | null] = [null, null],
) => ({
  id, fixture_id, slot: 1, racks_modo, rack_desde: tramo[0], rack_hasta: tramo[1], label: null,
  fila: lugar?.[0] ?? null, columna: lugar?.[1] ?? null, mira: lugar?.[2] ?? null,
});

const PIEZAS = [pieza('A', 'anaquel', 'A', 4), pieza('C', 'anaquel', 'C', 2), pieza('D', 'cabecera', 'D', 2), pieza('I', 'anaquel', 'I', 2)];

/**
 * La tienda de la prueba:
 *  - el pasillo A partido: nones del 1 al 1 en (1,1) y del 3 en adelante en (1,3), con un cuadro de paso;
 *  - sus pares en (3,1) mirando arriba, y espalda con espalda los pares de C mirando abajo;
 *  - los nones de C en (5,1) mirando arriba: entre ellos, el corredor de C;
 *  - la cabecera D en la columna 30, DE LADO;
 *  - los nones de I en (7,1), sin una sola ubicación dada de alta.
 */
const ACOMODADO = [
  cara('An1', 'A', 'nones', [1, 1, 'abajo'], [null, 1]),
  cara('An2', 'A', 'nones', [1, 3, 'abajo'], [3, null]),
  cara('Ap', 'A', 'pares', [3, 1, 'arriba']),
  cara('Cp', 'C', 'pares', [3, 1, 'abajo']),
  cara('Cn', 'C', 'nones', [5, 1, 'arriba']),
  cara('D', 'D', 'todos', [1, 30, 'izquierda']),
  cara('In', 'I', 'nones', [7, 1, 'abajo']),
];

type Mapa = {
  data: { set: (v: unknown) => void };
  croquis: { set: (v: unknown) => void };
  zona: { set: (v: 'T' | 'B') => void };
  focoCro: () => { fi: number; ci: number };
  croquisPropuesto: () => boolean;
  sel: { set: (v: unknown) => void };
};

function montar(caras: unknown[], ubicaciones: WarehouseLocationRow[] = UBICACIONES, gestiona = false, piezas: unknown[] = PIEZAS) {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as Mapa;
  // Quien acomoda ve los avisos del plano; la prueba no levanta sesión, así que se dice aquí.
  if (gestiona) (c as unknown as { puedeGestionar: () => boolean }).puedeGestionar = () => true;
  c.zona.set('T');
  c.data.set({
    alcance: { todas: false, almacenes: [{ ...WAREHOUSE, ubicaciones: ubicaciones.length, productos: 0 }] },
    warehouse: WAREHOUSE,
    resumen: {
      total: ubicaciones.length, activas: ubicaciones.length, bloqueadas: 0, bajas: 0,
      con_formato: ubicaciones.length, legado: 0, con_contenido: 0, acomodo_medido: true,
    },
    ubicaciones,
  });
  c.croquis.set({ warehouse: WAREHOUSE, zona: 'T', piezas, caras, sin_pieza: 0, sin_pieza_letras: [] } as unknown as CroquisResponse);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, c, el };
}

const SIN_LUGAR = [cara('An', 'A', 'nones', null), cara('Ap', 'A', 'pares', null), cara('Cn', 'C', 'nones', null), cara('Cp', 'C', 'pares', null), cara('D', 'D', 'todos', null)];

/** Toca el rack (pasillo, número) y devuelve lo que dice el panel debajo de su título. */
function panel(caras: unknown[], pasillo: string, rack: number): { el: HTMLElement; dice: string } {
  const { fixture, c, el } = montar(caras);
  c.sel.set({ pasillo, celda: { rack, estado: 'activa', niveles: [], productos: 0, aria: '' } });
  fixture.detectChanges();
  const p = el.querySelector('aside.ub-side p.ub-sub');
  return { el, dice: (p?.textContent ?? '').replace(/\s+/g, ' ').trim() };
}

describe('[UB.PL.24] el panel del rack dice qué tiene enfrente, leído del plano', () => {
  it('el A01 tiene enfrente al A02, cruzando su corredor', () => {
    expect(panel(ACOMODADO, 'A', 1).dice).toBe('Anaquel de pasillo A · nones. Enfrente: A02.');
  });

  it('el C01 tiene enfrente al C02, aunque su espalda sea la de los pares de A', () => {
    expect(panel(ACOMODADO, 'C', 1).dice).toBe('Anaquel de pasillo C · nones. Enfrente: C02.');
  });

  it('⛔ una cabecera no dice «nones» ni «enfrente del D02»: tiene una sola cara y nada enfrente', () => {
    const { dice } = panel(ACOMODADO, 'D', 1);
    expect(dice).toBe('Cabecera D. Enfrente no hay otro frente.');
    expect(dice).not.toContain('D02');
  });

  it('⛔ un tramo de un pasillo partido sin nada enfrente lo dice, en vez de inventar el A04', () => {
    expect(panel(ACOMODADO, 'A', 3).dice).toBe('Anaquel de pasillo A · nones. Enfrente no hay otro frente.');
  });

  it('un rack más allá de su mueble dice que lo de enfrente no se sabe', () => {
    expect(panel(ACOMODADO, 'C', 3).dice).toBe('Anaquel de pasillo C. Su mueble tiene 2 racks: lo de enfrente no se sabe.');
  });

  it('⛔ un rack sin mueble no afirma nada de lo que tiene enfrente', () => {
    expect(panel(ACOMODADO, 'J', 1).dice).toBe('Todavía no está en el croquis.');
  });

  it('⛔ en un almacén que nadie acomodó, la propuesta no cuenta como plano', () => {
    expect(panel(SIN_LUGAR, 'A', 1).dice).toBe('Anaquel de pasillo A · nones. Todavía no está en el croquis.');
  });

  it('el pie ya no afirma que el 01 queda enfrente del 02', () => {
    const { el } = panel(ACOMODADO, 'A', 1);
    expect(el.textContent ?? '').not.toContain('queda enfrente');
    // Control: la explicación del número del cuadro se queda.
    expect(el.textContent ?? '').toContain('lugares de producto');
  });
});
