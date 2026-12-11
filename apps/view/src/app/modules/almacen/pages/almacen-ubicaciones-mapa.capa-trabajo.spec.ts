import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent } from './almacen-ubicaciones-mapa.component';
import type { ActividadResponse, CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.CR.4.8]` **La capa del piso, renderizada de verdad.** Las otras pruebas ejercen funciones
 * puras; ésta monta el componente y mira el DOM, que es donde viven los defectos que una función
 * pura no puede tener: una clase que no se aplica, un cuadro que pinta un color sobre algo que no
 * se midió, una leyenda que cuenta mal.
 *
 * ⛔ No levanta ningún backend (regla 3): el `HttpClient` es el de pruebas y nadie llama a nadie.
 * Las señales se ponen a mano, que es exactamente lo que haría la respuesta del servidor.
 */

const nivel = (p: Partial<WarehouseLocationRow>): WarehouseLocationRow =>
  ({
    id: 'x', warehouse_id: 'w', warehouse_code: '02', code: 'TA011', label: null, familia: 'ubicacion',
    zona: 'T', pasillo: 'A', rack: 1, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
    pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0,
    updated_at: '2026-12-08T00:00:00.000Z', ...p,
  }) as WarehouseLocationRow;

/** Un pasillo T·A con cuatro racks: dos por frente, que es como se dibuja (`[UB.RF.18]`). */
const UBICACIONES = [1, 2, 3, 4, 5].map((rack) =>
  nivel({ code: `TA0${rack}1`, rack, id: `u${rack}` }),
);

const PIEZA = {
  id: 'f1', warehouse_id: 'w', zona: 'T', tipo: 'anaquel', pasillo: 'A',
  racks: 5, niveles: 1, fila: null, columna: null, orden: 0, label: null,
};

/** Las dos caras del anaquel, ya acomodadas: nones arriba, pares abajo (`[UB.RF.18]`). */
const CARAS = [
  { id: 'c1', fixture_id: 'f1', warehouse_id: 'w', zona: 'T', cara: 'a', slot: 1, racks_modo: 'nones',
    rack_desde: null, rack_hasta: null, label: null, fila: 1, columna: 1, mira: 'abajo' },
  { id: 'c2', fixture_id: 'f1', warehouse_id: 'w', zona: 'T', cara: 'b', slot: 2, racks_modo: 'pares',
    rack_desde: null, rack_hasta: null, label: null, fila: 1, columna: 1, mira: 'arriba' },
];

const CROQUIS = {
  warehouse: { id: 'w', code: '02', name: 'La Piedad Abastos' },
  zona: 'T',
  piezas: [PIEZA],
  caras: CARAS,
  sin_pieza: 0,
  sin_pieza_letras: [],
} as unknown as CroquisResponse;

const mueble = (rack: number, visitas: number, productos: number) => ({
  mueble: `TA0${rack}`, zona: 'T' as const, pasillo: 'A', rack,
  productos, productos_compartidos: 0, productos_sin_venta_90d: 0,
  visitas_90d: visitas, dias_con_venta_90d: 60, ultima_venta: '2026-12-07',
});

/**
 * Cuatro racks a propósito distintos:
 *  · rack 1 — 45 al día  → el tramo de arriba
 *  · rack 2 — 10 al día  → el de en medio
 *  · rack 3 — medido y SIN una sola venta → dice 0, y eso SÍ es un tramo
 *  · rack 4 — sin productos ubicados → NO se midió: «—» y sin color
 */
const ACTIVIDAD = {
  warehouse: { id: 'w', code: '02', name: 'La Piedad Abastos' },
  zona: 'T',
  dias: 90,
  // Cinco racks a propósito distintos, para recorrer las DOS puertas de «no se midió»:
  //  rack 3 -- medido y con cero ventas: ESO sí es un tramo
  //  rack 4 -- AUSENTE de la lista (el caso que manda el servidor)
  //  rack 5 -- presente pero con cero productos ubicados (la guarda defensiva)
  muebles: [mueble(1, 45 * 90, 20), mueble(2, 10 * 90, 12), mueble(3, 0, 8), mueble(5, 0, 0)],
  sin_medir: 2,
} as unknown as ActividadResponse;

function montar() {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as {
    data: { set: (v: unknown) => void };
    croquis: { set: (v: unknown) => void };
    actividad: { set: (v: unknown) => void };
    capa: { set: (v: 'estado' | 'trabajo') => void };
    zona: { set: (v: 'T' | 'B') => void };
  };
  c.zona.set('T');
  c.data.set({
    alcance: { todas: false, almacenes: [{ ...CROQUIS.warehouse, ubicaciones: UBICACIONES.length, productos: 40 }] },
    warehouse: CROQUIS.warehouse,
    resumen: {
      total: UBICACIONES.length, activas: UBICACIONES.length, bloqueadas: 0, bajas: 0,
      con_formato: UBICACIONES.length, legado: 0, con_contenido: 0, acomodo_medido: true,
    },
    ubicaciones: UBICACIONES,
  });
  c.croquis.set(CROQUIS);
  c.actividad.set(ACTIVIDAD);
  fixture.detectChanges();
  return { fixture, c };
}

const cuadros = (fixture: ReturnType<typeof montar>['fixture']): HTMLElement[] =>
  Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.ub-croquis .ub-cell'));

describe('[UB.CR.4.8] el piso pintado por trabajo, renderizado', () => {
  it('el montaje es el que se cree: el croquis se dibuja y los cuadros que se miden son los suyos', () => {
    const { fixture } = montar();
    const el = fixture.nativeElement as HTMLElement;
    // ⛔ El control del instrumento. Sin esto, una prueba que no encuentra cuadros pasaría por
    // «no hay color de trabajo» cuando lo que pasa es que no hay croquis.
    expect(el.querySelector('.ub-croquis')).not.toBeNull();
    // 6 y no 5: el frente de los pares dibuja hasta el rack 6, que no esta dado de alta. Un rack
    // que ni existe tampoco esta medido, y por eso tambien sale con «--».
    expect(cuadros(fixture).length).toBe(6);
  });

  it('⛔ NEGATIVA — con la capa en «Estado» NINGÚN cuadro lleva color de trabajo', () => {
    const { fixture } = montar();
    const cs = cuadros(fixture);
    expect(cs.length).toBeGreaterThan(0);
    expect(cs.some((e) => e.className.includes('ub-trab'))).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.ub-leyenda-trabajo')).toBeNull();
  });

  it('⭐ con la capa en «Cuánto se trabaja», cada cuadro lleva su número además del color', () => {
    const { fixture, c } = montar();
    c.capa.set('trabajo');
    fixture.detectChanges();
    const cs = cuadros(fixture);
    const textos = cs.map((e) => (e.textContent ?? '').trim());
    // El número está en el cuadro: es lo que sobrevive cuando el color no.
    expect(textos).toContain('45');
    expect(textos).toContain('10');
    expect(cs.every((e) => e.className.includes('ub-trab'))).toBe(true);
  });

  it('⛔ NEGATIVA — el rack SIN productos ubicados NO se pinta de la rampa: va «—» y sin tramo', () => {
    const { fixture, c } = montar();
    c.capa.set('trabajo');
    fixture.detectChanges();
    const cs = cuadros(fixture);
    const sinMedir = cs.filter((e) => (e.textContent ?? '').trim() === '—');
    expect(sinMedir.length).toBe(3); // el 4 (ausente), el 5 (sin productos) y el 6 (sin dar de alta)
    // `ub-t-1` es «no se midió»: ni el tramo de abajo (`ub-t5`) ni ningún otro de la rampa.
    // TODOS, no el primero: hay DOS puertas de «no se midió» -- el rack ausente de la lista
    // y el presente con cero productos ubicados -- y mirar sólo uno deja la otra sin control.
    for (const e of sinMedir) {
      expect(e.className).toContain('ub-t-1');
      expect(e.className).not.toContain('ub-t5');
      expect(e.querySelector('.sin')).not.toBeNull();
    }
  });

  it('⭐ un rack medido CON cero ventas dice 0 y sí lleva tramo: eso se midió', () => {
    const { fixture, c } = montar();
    c.capa.set('trabajo');
    fixture.detectChanges();
    const cero = cuadros(fixture).find((e) => (e.textContent ?? '').trim() === '0');
    expect(cero).toBeDefined();
    expect(cero?.className).toContain('ub-t5');
    expect(cero?.className).not.toContain('ub-t-1');
  });

  it('la leyenda dice el periodo y cuántos racks cayeron en cada tramo, y declara lo no medido', () => {
    const { fixture, c } = montar();
    c.capa.set('trabajo');
    fixture.detectChanges();
    const ley = (fixture.nativeElement as HTMLElement).querySelector('.ub-leyenda-trabajo');
    expect(ley).not.toBeNull();
    const texto = (ley?.textContent ?? '').replace(/\s+/g, ' ');
    expect(texto).toContain('Ventas al día, últimos 90 días');
    expect(texto).toContain('30 o más al día');
    expect(texto).toContain('no se midió');
  });

  it('⭐ lo que el lector anuncia incluye las ventas al día, SIN perder lo que el rack ya decía', () => {
    const { fixture, c } = montar();
    const antes = cuadros(fixture)[0].getAttribute('aria-label') ?? '';
    c.capa.set('trabajo');
    fixture.detectChanges();
    const despues = cuadros(fixture)[0].getAttribute('aria-label') ?? '';
    expect(antes.length).toBeGreaterThan(0);
    expect(despues).toContain(antes);
    expect(despues).toContain('en 90 días');
  });
});

/**
 * `[UB.RF.42]` **Un 409 significa que ESTE mapa está viejo, no que el dato esté mal.**
 *
 * El caso, medido en prod el 2026-12-11: `TB183` de Padre Hidalgo existía activa desde las 15:53;
 * un mapa abierto desde antes la pintaba como «sin dar de alta». El alta devolvía «Ya existe la
 * ubicación TB183 en ese almacén.», la pantalla NO volvía a pedir nada, y la celda seguía viéndose
 * vacía — o sea que el error invitaba a repetir exactamente el mismo intento. Ya había costado
 * cinco en la misma pantalla.
 *
 * Se monta el componente de verdad: el defecto vivía en el `error:` del componente, no en ninguna
 * función pura, así que una prueba de función pura lo habría absuelto.
 */
describe('[UB.RF.42] el alta que choca con un 409 vuelve a pedir el mapa', () => {
  function montarParaCrear() {
    const { fixture, c } = montar();
    const http = TestBed.inject(HttpTestingController);
    http.match(() => true).forEach((r) => r.flush({}));            // lo que haya disparado el montaje
    const cc = c as unknown as {
      warehouseId: { set: (v: string) => void };
      codigo: { set: (v: string) => void };
      crearErr: () => string | null;
      creando: () => boolean;
      crear: () => void;
    };
    cc.warehouseId.set('w');
    cc.codigo.set('TB183');
    return { fixture, cc, http };
  }

  it('⭐ el caso de prod: con 409 vuelve a pedir las ubicaciones y lo dice', () => {
    const { cc, http } = montarParaCrear();
    cc.crear();
    const alta = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/warehouse/locations'));
    alta.flush({ message: 'Ya existe la ubicación TB183 en ese almacén.' }, { status: 409, statusText: 'Conflict' });

    const recargas = http.match((r) => r.method === 'GET' && r.url.endsWith('/warehouse/locations'));
    expect(recargas.length).toBeGreaterThan(0);                     // ⬅ el defecto: antes era 0
    expect(cc.crearErr()).toContain('Ya existe la ubicación TB183');
    expect(cc.crearErr()).toContain('Se volvió a pedir el mapa.');
    expect(cc.creando()).toBe(false);
    http.match(() => true).forEach((r) => r.flush({}));
  });

  it('⛔ NEGATIVA: un error que NO es 409 no recarga nada ni inventa la frase', () => {
    const { cc, http } = montarParaCrear();
    cc.crear();
    const alta = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/warehouse/locations'));
    alta.flush({ message: 'El código BA0 está incompleto.' }, { status: 400, statusText: 'Bad Request' });

    expect(http.match((r) => r.method === 'GET' && r.url.endsWith('/warehouse/locations')).length).toBe(0);
    expect(cc.crearErr()).toBe('El código BA0 está incompleto.');
    http.match(() => true).forEach((r) => r.flush({}));
  });

  it('⛔ NEGATIVA: sin mensaje del servidor no se inventa uno, y el 409 igual recarga', () => {
    const { cc, http } = montarParaCrear();
    cc.crear();
    const alta = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/warehouse/locations'));
    alta.flush(null, { status: 409, statusText: 'Conflict' });

    expect(cc.crearErr()).toContain('No se pudo dar de alta la ubicación.');
    expect(http.match((r) => r.method === 'GET' && r.url.endsWith('/warehouse/locations')).length).toBeGreaterThan(0);
    http.match(() => true).forEach((r) => r.flush({}));
  });
});
