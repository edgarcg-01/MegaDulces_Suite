import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.PL.26]` R4 — **El Mapa dibuja el plano a escala**, montado de verdad. La lógica tiene sus
 * pruebas (`croquis/plano-mapa.logica.spec.ts`); aquí se mira el DOM, que es donde una cara puede
 * quedar en otro lugar sin que ninguna función pura se entere: un estilo que no se aplica, una clase
 * que no llega, una tecla que no se traduce.
 *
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
  racksDeMas: () => string[];
  encimadasDichas: () => string[];
  croquisPropuesto: () => boolean;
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

const muebles = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.ub-croquis > [role="group"].ub-mueble'));
const porNombre = (el: HTMLElement, aria: string) => muebles(el).find((s) => s.getAttribute('aria-label') === aria) as HTMLElement;
const racksDe = (s: HTMLElement) => Array.from(s.querySelectorAll('.ub-rh')).map((r) => (r.textContent ?? '').trim());
/** «7 / span 3» → [7, 3] */
const pista = (v: string) => {
  const m = /^(\d+)\s*\/\s*span\s+(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2])] : [NaN, NaN];
};
const area = (s: HTMLElement) => ({ fila: pista(s.style.gridRow), columna: pista(s.style.gridColumn) });
const cruza = (a: number[], b: number[]) => a[0] < b[0] + b[1] && b[0] < a[0] + a[1];

describe('[UB.PL.26] R4 · el Mapa dibuja el plano a escala', () => {
  it('el montaje es el que se cree: siete caras puestas, siete muebles en el croquis', () => {
    const { el } = montar(ACOMODADO);
    expect(el.querySelector('.ub-croquis')).not.toBeNull();
    expect(muebles(el)).toHaveLength(7);
    // Cada uno con su lugar en la rejilla: sin esto, todo lo demás mediría el flujo del navegador.
    for (const s of muebles(el)) expect(area(s).fila[0]).toBeGreaterThan(0);
  });

  it('⛔ la cabecera de la columna 30 se dibuja lejos, del otro lado de un hueco cortado, no pegada a la orilla', () => {
    const { el } = montar(ACOMODADO);
    const d = area(porNombre(el, 'Cabecera D, de lado'));
    const tramos = muebles(el).filter((s) => s.getAttribute('aria-label') === 'Anaquel de pasillo A · nones').map(area);
    const finA = Math.max(...tramos.map((a) => a.columna[0] + a.columna[1]));
    expect(d.columna[0]).toBeGreaterThan(finA);
    // El hueco de en medio (más de 3 cuadros) se dibuja corto y con su marca, entre A y D.
    const cortes = Array.from(el.querySelectorAll<HTMLElement>('.ub-croquis > .ub-corte'));
    expect(cortes).toHaveLength(1);
    const linea = pista(cortes[0].style.gridColumn)[0];
    expect(linea).toBeGreaterThanOrEqual(finA);
    expect(linea).toBeLessThan(d.columna[0]);
    expect(cortes[0].getAttribute('aria-hidden')).toBe('true');
  });

  it('⛔ la cara de lado se dibuja de pie y el lector lo oye', () => {
    const { el } = montar(ACOMODADO);
    const d = porNombre(el, 'Cabecera D, de lado');
    expect(d.classList.contains('ub-de-lado')).toBe(true);
    expect(area(d).columna[1]).toBe(1);
    expect(area(d).fila[1]).toBe(4);
  });

  it('⛔ una cabecera de «todos» dibuja todos sus racks, no sólo los nones', () => {
    const { el } = montar(ACOMODADO);
    const d = porNombre(el, 'Cabecera D, de lado');
    expect(racksDe(d)).toEqual(['01', '02']);
    // Y el 02 es el de verdad, con su ubicación dada de alta: no un relleno «sin dar de alta».
    expect(d.querySelectorAll('.ub-cell.ub-c-activa')).toHaveLength(2);
    expect(d.querySelectorAll('.ub-cell.ub-c-vacio')).toHaveLength(0);
  });

  it('⛔ cada tramo de un pasillo partido dibuja SUS racks, no el frente entero', () => {
    const { el } = montar(ACOMODADO);
    const tramos = muebles(el).filter((s) => s.getAttribute('aria-label') === 'Anaquel de pasillo A · nones');
    expect(tramos.map(racksDe)).toEqual([['01'], ['03']]);
    // Con su cuadro de paso entre los dos.
    const [uno, dos] = tramos.map(area);
    expect(dos.columna[0]).toBeGreaterThan(uno.columna[0] + uno.columna[1]);
  });

  it('⭐ espalda con espalda: una junto a la otra, cada una con su tira entera', () => {
    const { el } = montar(ACOMODADO);
    const ap = porNombre(el, 'Anaquel de pasillo A · pares');
    const cp = porNombre(el, 'Anaquel de pasillo C · pares');
    expect(ap.classList.contains('doble') && cp.classList.contains('doble')).toBe(true);
    expect(cruza(area(ap).fila, area(cp).fila)).toBe(false);
    expect(area(ap).fila[0]).toBeLessThan(area(cp).fila[0]);
  });

  it('ningún mueble se encima con otro', () => {
    const { el } = montar(ACOMODADO);
    const a = muebles(el).map(area);
    const encimados = a.filter((x, i) => a.slice(i + 1).some((y) => cruza(x.fila, y.fila) && cruza(x.columna, y.columna)));
    expect(encimados).toEqual([]);
  });

  it('los corredores llevan su letra entre las dos caras que se miran', () => {
    const { el } = montar(ACOMODADO);
    const vias = Array.from(el.querySelectorAll<HTMLElement>('.ub-croquis > .ub-via')).map((v) => (v.textContent ?? '').trim());
    expect(vias).toEqual(['pasillo A', 'pasillo C']);
  });

  it('⛔ un mueble sobre un pasillo sin ubicaciones NO dice «No guarda códigos»: dibuja sus racks sin dar de alta', () => {
    const { el } = montar(ACOMODADO);
    const i = porNombre(el, 'Anaquel de pasillo I · nones');
    expect(i.textContent ?? '').not.toContain('No guarda códigos');
    expect(i.querySelectorAll('.ub-cell.ub-c-vacio')).toHaveLength(1);
  });

  it('⭐ las ubicaciones más allá de su mueble se dibujan y se dicen', () => {
    const { el, c } = montar(ACOMODADO);
    // C dice 2 racks y tiene ubicaciones hasta el 4: sus nones dibujan el 1 y el 3.
    expect(racksDe(porNombre(el, 'Anaquel de pasillo C · nones'))).toEqual(['01', '03']);
    expect(c.racksDeMas()).toEqual(['Anaquel de pasillo C: hay ubicaciones hasta el rack 4 y el mueble tiene 2 racks. Corrígelo en «Acomodar el croquis».']);
  });

  it('⛔ a una cabecera que llega al rack 9 no se le manda a corregir sus racks: lleva hasta 4', () => {
    const { el, c } = montar(ACOMODADO, [...UBICACIONES, ...[3, 4, 5, 6, 7, 8, 9].map((r) => nivel('D', r))], true);
    const dicho = c.racksDeMas().find((d) => d.startsWith('Cabecera D'));
    expect(dicho).toBe('Cabecera D: hay ubicaciones hasta el rack 9 y el mueble tiene 2 racks; cabecera lleva hasta 4. Revisa esas ubicaciones en los pasillos de abajo.');
    // Y se ve: un renglón por mueble, no un párrafo.
    const avisos = Array.from(el.querySelectorAll('.ub-avisos-plano li')).map((l) => (l.textContent ?? '').trim());
    expect(avisos).toHaveLength(2);
    expect(avisos).toContain(dicho);
  });

  it('control: quien no acomoda no ve los avisos del plano', () => {
    const { el, c } = montar(ACOMODADO);
    expect(c.racksDeMas()).toHaveLength(1);
    expect(el.querySelector('.ub-avisos-plano')).toBeNull();
  });

  it('⛔ dos caras que se cruzan a media tira se dicen, en vez de quedar una debajo de la otra', () => {
    // La cabecera, de pie a media tira de los pares de A (que miden 2 racks): se cruzan de verdad.
    const cruzadas = [...ACOMODADO.filter((x) => x.id !== 'D'), cara('D', 'D', 'todos', [2, 2, 'izquierda'])];
    const { el, c } = montar(cruzadas, UBICACIONES, true);
    expect(c.encimadasDichas()).toEqual(['Cabecera D y Anaquel de pasillo A · pares se cruzan en el plano: acomoda una de las dos.']);
    expect(el.querySelector('.ub-avisos-plano li.ub-bad')?.textContent?.trim()).toBe(c.encimadasDichas()[0]);
  });

  it('⛔ un mueble de 0 racks sin ubicaciones no dibuja una tira vacía: dice que no guarda códigos', () => {
    const conJ = [...ACOMODADO, cara('Jn', 'J', 'nones', [9, 1, 'abajo'])];
    const { el } = montar(conJ, UBICACIONES, false, [...PIEZAS, pieza('J', 'anaquel', 'J', 0)]);
    const j = porNombre(el, 'Anaquel de pasillo J · nones');
    expect(j.querySelector('.ub-frente')).toBeNull();
    expect(j.textContent ?? '').toContain('No guarda códigos');
  });

  it('control: el plano bien acomodado no dice que nada se cruce', () => {
    const { c } = montar(ACOMODADO, UBICACIONES, true);
    expect(c.encimadasDichas()).toEqual([]);
  });
});

describe('[UB.PL.26] R4 · el teclado en el croquis a escala', () => {
  const tecla = (el: HTMLElement, key: string) =>
    (el.querySelector('.ub-croquis') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  it('el recorrido empieza por la cara de más arriba, que es la cabecera de lado', () => {
    const { el } = montar(ACOMODADO);
    const primero = el.querySelector('[data-cro="0-0"]');
    expect(primero?.closest('[role="group"]')?.getAttribute('aria-label')).toBe('Cabecera D, de lado');
  });

  it('⛔ en la cara de lado, abajo recorre sus racks y la derecha pasa a la cara siguiente', () => {
    const { el, c, fixture } = montar(ACOMODADO);
    tecla(el, 'ArrowDown');
    fixture.detectChanges();
    expect(c.focoCro()).toEqual({ fi: 0, ci: 1 });
    tecla(el, 'ArrowRight');
    fixture.detectChanges();
    expect(c.focoCro().fi).toBe(1);
  });

  it('control: en una cara acostada, abajo pasa a la cara siguiente como siempre', () => {
    const { el, c, fixture } = montar(ACOMODADO);
    tecla(el, 'ArrowRight'); // de la cabecera (de lado) a la primera cara acostada
    fixture.detectChanges();
    expect(c.focoCro()).toEqual({ fi: 1, ci: 0 });
    tecla(el, 'ArrowDown');
    fixture.detectChanges();
    expect(c.focoCro().fi).toBe(2);
  });
});

describe('[UB.PL.26] R4 · un almacén que nadie acomodó', () => {
  const SIN_LUGAR = [cara('An', 'A', 'nones', null), cara('Ap', 'A', 'pares', null), cara('Cn', 'C', 'nones', null), cara('Cp', 'C', 'pares', null), cara('D', 'D', 'todos', null)];

  it('⛔ la propuesta se dibuja a escala sin encimar ningún mueble', () => {
    const { el, c } = montar(SIN_LUGAR);
    expect(c.croquisPropuesto()).toBe(true);
    const a = muebles(el).map(area);
    expect(a.length).toBe(5);
    const encimados = a.filter((x, i) => a.slice(i + 1).some((y) => cruza(x.fila, y.fila) && cruza(x.columna, y.columna)));
    expect(encimados).toEqual([]);
  });
});
