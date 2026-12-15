import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.CR.5]` **El croquis en volumen**, montando el Mapa de verdad.
 *
 * ⭐ Monta el componente y mira el DOM a propósito. La lógica pura ya está probada aparte
 * (`croquis/volumen.logica.spec.ts`, 21 pruebas); lo que acá se ejerce es lo que una prueba de
 * función no puede ver: que el botón **aparezca sólo donde hay de dónde derivar la altura**, que la
 * pared se dibuje con el alto que corresponde y que lo no medido **se diga en pantalla**.
 *
 * ⛔ Es la lección de `[UB.VN.10]`, medida dos días antes: en un template con `@if/@else`, que una
 * pieza exista en el archivo no significa que esté viva.
 */

const nivel = (p: Partial<WarehouseLocationRow>): WarehouseLocationRow =>
  ({
    id: 'x', warehouse_id: 'w', warehouse_code: '01', code: 'TA011', label: null, familia: 'ubicacion',
    zona: 'T', pasillo: 'A', rack: 1, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
    pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0,
    updated_at: '2026-12-08T00:00:00.000Z', ...p,
  }) as WarehouseLocationRow;

/** El pasillo A con el rack 1 de 3 niveles y el rack 2 de 5: un mueble desparejo, como en prod. */
const UBIS_A = [
  ...[1, 2, 3].map((nv) => nivel({ id: 'a1' + nv, code: `TA01${nv}`, pasillo: 'A', rack: 1, nivel: nv })),
  ...[1, 2, 3, 4, 5].map((nv) => nivel({ id: 'a2' + nv, code: `TA02${nv}`, pasillo: 'A', rack: 2, nivel: nv })),
];
/** El pasillo B: dibujado en el croquis y SIN una sola ubicación, como H, I, J y K de Padre Hidalgo. */
const WAREHOUSE = { id: 'w', code: '01', name: 'La Piedad Padre Hidalgo' };

const pieza = (id: string, pasillo: string, racks: number, fila: number, columna: number) => ({
  id, warehouse_id: 'w', zona: 'T', tipo: 'anaquel', pasillo, racks, niveles: 6,
  fila, columna, orden: 1, label: null,
});
const cara = (id: string, fixture_id: string, modo = "nones", mira: string | null = null) => ({
  id, fixture_id, slot: modo === "nones" ? 1 : 2, racks_modo: modo, rack_desde: null, rack_hasta: null,
  label: null, fila: mira ? 1 : null, columna: mira ? 1 : null, mira,
});

/**
 * El croquis como esta en prod HOY: 21 de 22 piezas sin lugar, asi que el acomodo entero es
 * PROPUESTO -- que es el camino por el que el croquis plano ya se dibuja en las tres sucursales.
 * Con `conMira` se simula el otro extremo: alguien ya acomodo y guardo a donde mira cada cara.
 */
function croquisCon(conPasilloB: boolean, conMira = false): CroquisResponse {
  const piezas = [pieza("p1", "A", 2, 1, 1), ...(conPasilloB ? [pieza("p2", "B", 2, 2, 1)] : [])];
  const m = (a: string, b: string) => (conMira ? [a, b] : [null, null]);
  const [m1, m2] = m("arriba", "abajo");
  const caras = [
    cara("c1", "p1", "nones", m1),
    cara("c1p", "p1", "pares", m2),
    ...(conPasilloB ? [cara("c2", "p2", "nones", m1)] : []),
  ];
  return { warehouse: WAREHOUSE, zona: "T", piezas, caras, sin_pieza: 0, sin_pieza_letras: [] } as unknown as CroquisResponse;
}

function montar(ubicaciones: WarehouseLocationRow[], conPasilloB = true, conMira = false) {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as {
    data: { set: (v: unknown) => void };
    croquis: { set: (v: unknown) => void };
    zona: { set: (v: 'T' | 'B') => void };
    hayVolumen: () => boolean;
    techoVolumen: () => number;
    avisoVolumen: () => { medidas: number; sinMedir: number; desparejas: number; frase: string };
    avisoMira: () => string | null;
    verCapa: (c: 'estado' | 'trabajo' | 'volumen') => void;
  };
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
  c.croquis.set(croquisCon(conPasilloB, conMira));
  fixture.detectChanges();
  return { fixture, c, el: fixture.nativeElement as HTMLElement };
}

describe('[UB.CR.5.2] la tercera opción del interruptor', () => {
  it('se ofrece cuando hay racks de dónde derivar la altura', () => {
    const { el, c } = montar(UBIS_A);
    expect(c.hayVolumen()).toBe(true);
    expect(c.techoVolumen()).toBe(5);
    expect(el.textContent ?? '').toContain('En volumen');
  });

  it('⛔ [UB.CR.5.6] una sucursal SIN una sola ubicación no ofrece un volumen inventado', () => {
    const { el, c } = montar([]);
    expect(c.techoVolumen()).toBe(0);
    expect(c.hayVolumen()).toBe(false);
    expect(el.textContent ?? '').not.toContain('En volumen');
    expect(el.querySelector('.ub-croquis.volumen')).toBeNull();
  });

  it('el croquis sólo entra en volumen cuando se elige esa capa', () => {
    const { fixture, el, c } = montar(UBIS_A);
    expect(el.querySelector('.ub-croquis.volumen')).toBeNull();
    c.verCapa('volumen');
    fixture.detectChanges();
    expect(el.querySelector('.ub-croquis.volumen')).not.toBeNull();
  });
});

describe('[UB.CR.5.1] el volumen declara lo que no pudo medir', () => {
  it('⛔ un mueble dibujado sobre un pasillo vacío NO se dibuja alto, y la pantalla lo dice', () => {
    const { fixture, el, c } = montar(UBIS_A, true);
    c.verCapa('volumen');
    fixture.detectChanges();

    expect(c.avisoVolumen().sinMedir).toBeGreaterThan(0);
    const texto = el.textContent ?? '';
    expect(texto).toContain('no se dibuja');
    expect(texto).toContain('ubicaciones de dónde sacar su altura');
    // Y la cara sin medir queda marcada, no dibujada rasa en silencio.
    expect(el.querySelector('.ub-sin-alto')).not.toBeNull();
  });

  it('con todos los muebles medidos no inventa un aviso de que falta algo', () => {
    const { fixture, el, c } = montar(UBIS_A, false);
    c.verCapa('volumen');
    fixture.detectChanges();
    expect(c.avisoVolumen().sinMedir).toBe(0);
    expect(el.querySelector('.ub-sin-alto')).toBeNull();
  });

  it('dice cuál es el rack más alto contra el que se normaliza todo', () => {
    const { fixture, el, c } = montar(UBIS_A);
    c.verCapa('volumen');
    fixture.detectChanges();
    expect(el.textContent ?? '').toContain('el más alto son ' + c.techoVolumen());
  });
});

describe('[UB.CR.5.3] la orientación se ve propuesta, no medida', () => {
  it('con caras sin mira, avisa en pantalla que es una propuesta', () => {
    const { fixture, el, c } = montar(UBIS_A);
    c.verCapa('volumen');
    fixture.detectChanges();
    expect(c.avisoMira()).not.toBeNull();
    expect(el.textContent ?? '').toContain('propuesta, no una medición');
  });

  it('⛔ el aviso de la orientación NO se pinta fuera del volumen', () => {
    const { el } = montar(UBIS_A);
    expect(el.textContent ?? '').not.toContain('propuesta, no una medición');
  });
});
