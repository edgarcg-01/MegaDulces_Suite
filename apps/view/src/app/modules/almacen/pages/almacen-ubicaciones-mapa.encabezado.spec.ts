import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.IU.1]` **La red del encabezado.** En un teléfono los accesos a los otros modos se agrupan y la
 * tira de cifras se dice en una línea; con ancho, todo sigue a la vista. Esta prueba existe porque al
 * romper `esTelefono()` a propósito **no se cayó una sola prueba**: el encabezado no tenía quién lo
 * protegiera, así que un error de umbral habría dejado a la pantalla de escritorio sin sus cuatro
 * botones sin que nadie se enterara.
 *
 * ⚠️ En jsdom un elemento mide **0 px**, así que el componente nace con «todavía no se midió»: ése es
 * justamente el caso que tiene que dar el camino de ancho, y es lo que se verifica acá.
 *
 * ⛔ No levanta ningún backend (regla 3): las señales se ponen a mano.
 */

const WAREHOUSE = { id: 'w1', code: '01', name: 'CEDIS' };

const nivel = (rack: number): WarehouseLocationRow =>
  ({
    id: 'A' + rack, warehouse_id: 'w1', warehouse_code: '01', code: 'TA0' + rack + '1', label: null,
    familia: 'ubicacion', zona: 'T', pasillo: 'A', rack, nivel: 1, tipo: null, estado: 'activa',
    motivo_estado: null, pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0,
    productos_asignados: 0, updated_at: '2026-12-23T00:00:00.000Z',
  }) as WarehouseLocationRow;

const UBICACIONES = [1, 2, 3, 4].map(nivel);

type Mapa = {
  data: { set: (v: unknown) => void };
  zona: { set: (v: 'T' | 'B') => void };
  anchoDelContenedor: { set: (v: number) => void };
  enTelefono: () => boolean;
  angosto: () => boolean;
  otrosModos: () => Array<{ label?: string }>;
  resumenCorto: () => string;
};

function montar(ancho: number | null) {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as Mapa;
  (c as unknown as { puedeGestionar: () => boolean }).puedeGestionar = () => true;
  (c as unknown as { puedeRevisar: () => boolean }).puedeRevisar = () => true;
  c.zona.set('T');
  c.data.set({
    alcance: { todas: false, almacenes: [{ ...WAREHOUSE, ubicaciones: UBICACIONES.length, productos: 0 }] },
    warehouse: WAREHOUSE,
    resumen: {
      total: UBICACIONES.length, activas: UBICACIONES.length, bloqueadas: 0, bajas: 0,
      con_formato: UBICACIONES.length, legado: 0, con_contenido: 0, acomodo_medido: true,
    },
    ubicaciones: UBICACIONES,
  });
  // ⚠️ El ancho se pone DESPUÉS del primer dibujo: `ngOnInit` mide el elemento, y en jsdom eso da 0,
  // así que un valor puesto antes lo pisaría la medición real y la prueba estaría midiendo otra cosa.
  fixture.detectChanges();
  if (ancho !== null) {
    c.anchoDelContenedor.set(ancho);
    fixture.detectChanges();
  }
  return { fixture, c, el: fixture.nativeElement as HTMLElement };
}

/** Los rótulos de los botones del encabezado, en el orden en que se leen. */
const botonesDelEncabezado = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('.ub-actions button .p-button-label')]
    .map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

describe('[UB.IU.1] encabezado · con ancho, los cuatro accesos siguen a la vista', () => {
  it('⛔ con el ancho sin medir (jsdom da 0) NO se comporta como teléfono', () => {
    const { c } = montar(null);
    expect(c.enTelefono()).toBe(false);
    expect(c.angosto()).toBe(false);
  });

  it('⛔ los cuatro botones están, uno por uno, y ninguno dice «Más»', () => {
    const { el } = montar(1200);
    const b = botonesDelEncabezado(el);
    expect(b).toContain('Imprimir etiquetas');
    expect(b).toContain('Captura masiva');
    expect(b).toContain('Revisar el mapa');
    expect(b).toContain('Carretas');
    expect(b.some((x) => x.startsWith('Más'))).toBe(false);
  });

  it('la tira de cifras se pinta entera, no en una línea', () => {
    const { el } = montar(1200);
    expect(el.querySelector('app-metric-strip')).not.toBeNull();
    expect(el.querySelector('.ub-kpis-linea')).toBeNull();
  });
});

describe('[UB.IU.1] encabezado · en un teléfono, el marco deja de empujar el mapa', () => {
  it('los cuatro accesos se juntan detrás de un botón que dice qué son', () => {
    const { el } = montar(358); // el ancho real del contenedor a 390 px, medido en prod
    const b = botonesDelEncabezado(el);
    expect(b.some((x) => x.startsWith('Más'))).toBe(true);
    for (const ido of ['Imprimir etiquetas', 'Captura masiva', 'Revisar el mapa', 'Carretas']) {
      expect(b).not.toContain(ido);
    }
  });

  it('⭐ y siguen alcanzables: el menú los lleva a los cuatro, con su rótulo completo', () => {
    const { c } = montar(358);
    expect(c.otrosModos().map((m) => m.label)).toEqual([
      'Imprimir etiquetas', 'Captura masiva', 'Revisar el mapa', 'Carretas', 'Actualizar',
    ]);
  });

  it('⛔ quien no puede gestionar ni revisar NO ve esos dos en el menú: el permiso manda igual que en el botón', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AlmacenUbicacionesMapaComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
    const c = fixture.componentInstance as unknown as Mapa;
    (c as unknown as { puedeGestionar: () => boolean }).puedeGestionar = () => false;
    (c as unknown as { puedeRevisar: () => boolean }).puedeRevisar = () => false;
    c.zona.set('T');
    c.data.set({
      alcance: { todas: false, almacenes: [{ ...WAREHOUSE, ubicaciones: 4, productos: 0 }] },
      warehouse: WAREHOUSE,
      resumen: { total: 4, activas: 4, bloqueadas: 0, bajas: 0, con_formato: 4, legado: 0, con_contenido: 0, acomodo_medido: true },
      ubicaciones: UBICACIONES,
    });
    fixture.detectChanges();
    c.anchoDelContenedor.set(358);
    fixture.detectChanges();
    expect(c.otrosModos().map((m) => m.label)).toEqual(['Imprimir etiquetas', 'Carretas', 'Actualizar']);
  });

  it('⛔ sin almacén el menú está vacío: no ofrece modos de un almacén que no hay', () => {
    const { c } = montar(358);
    (c.data as { set: (v: unknown) => void }).set({ alcance: { todas: false, almacenes: [] }, warehouse: null, resumen: null, ubicaciones: [] });
    expect(c.otrosModos()).toHaveLength(0);
  });

  it('la tira se dice en una línea, con sus cifras, y la tira larga no se pinta', () => {
    const { el, c } = montar(358);
    expect(el.querySelector('app-metric-strip')).toBeNull();
    const linea = el.querySelector('.ub-kpis-linea');
    expect(linea).not.toBeNull();
    expect((linea?.textContent ?? '').trim()).toBe(c.resumenCorto());
    expect(c.resumenCorto()).toContain('ubicaciones en tienda 4');
  });
});

/**
 * `[UB.IU.1]` **Recargar.** Suelto en el encabezado era un icono sin rótulo que en un teléfono se
 * llevaba un renglón entero de ~90 px — y esos 90 px eran la diferencia entre ver el primer rack del
 * mapa y no verlo (medido en prod: 867 px contra una pantalla de 846). Va al menú, con su palabra.
 * ⛔ Pero una pantalla no se queda sin forma de recargar: sin menú que lo lleve, el botón vuelve.
 */
describe('[UB.IU.1] encabezado · recargar nunca desaparece', () => {
  const botonRecargar = (el: HTMLElement): Element | null =>
    el.querySelector('.ub-actions button[aria-label="Actualizar"]');

  it('con ancho, el botón está suelto en el encabezado', () => {
    const { el } = montar(1200);
    expect(botonRecargar(el)).not.toBeNull();
  });

  it('en teléfono el botón se va, y el menú lo lleva con su rótulo', () => {
    const { el, c } = montar(358);
    expect(botonRecargar(el)).toBeNull();
    expect(c.otrosModos().map((m) => m.label)).toContain('Actualizar');
  });

  it('⛔ en teléfono SIN menú (sin almacén) el botón vuelve: nadie se queda sin recargar', () => {
    const { fixture, el, c } = montar(358);
    (c.data as { set: (v: unknown) => void }).set({ alcance: { todas: false, almacenes: [] }, warehouse: null, resumen: null, ubicaciones: [] });
    fixture.detectChanges();
    expect(c.otrosModos()).toHaveLength(0);
    expect(botonRecargar(el)).not.toBeNull();
  });
});
