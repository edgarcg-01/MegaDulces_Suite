import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AlmacenUbicacionesMapaComponent, estadoDeRack, type Celda } from './almacen-ubicaciones-mapa.component';
import type { CroquisResponse, WarehouseLocationRow } from '@megadulces/contracts';

/**
 * `[UB.VN.10]` **El botón de dar de baja un rack no tenía dónde abrir.**
 *
 * ⛔ La cifra: `[UB.VN.9]` puso el botón «Dar de baja el rack» en el panel del rack abierto —que vive
 * en la rama normal del mapa— y montó `<app-ubicaciones-baja>` **dentro de `@else if (enRevision())`**.
 * Las dos ramas de ese `@if` son excluyentes, así que el diálogo NUNCA podía estar presente cuando
 * el botón sí lo estaba: tocarlo ponía la señal y no pasaba nada en pantalla. Llegó así a producción
 * el 2026-12-14 y ninguna compuerta lo vio — `check:pantalla` mide que las piezas EXISTAN en el
 * archivo, no que estén en la misma rama del template.
 *
 * ⭐ La lección, que es la que hay que recordar: en un template con `@if/@else if`, **que dos piezas
 * estén en el mismo archivo no significa que puedan estar vivas a la vez**. Una prueba que sólo lea
 * el componente —o que llame al método— habría pasado en verde: la señal SÍ se pone. Esta prueba
 * monta el componente y mira el DOM, que es el único lugar donde el defecto existe.
 */

const nivel = (p: Partial<WarehouseLocationRow>): WarehouseLocationRow =>
  ({
    id: 'x', warehouse_id: 'w', warehouse_code: '02', code: 'TA011', label: null, familia: 'ubicacion',
    zona: 'T', pasillo: 'A', rack: 1, nivel: 1, tipo: null, estado: 'activa', motivo_estado: null,
    pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0,
    updated_at: '2026-12-08T00:00:00.000Z', ...p,
  }) as WarehouseLocationRow;

const UBICACIONES = [1, 2, 3].map((nv) => nivel({ code: `TA01${nv}`, nivel: nv, id: `u${nv}` }));

const WAREHOUSE = { id: 'w', code: '02', name: 'La Piedad Abastos' };
const CROQUIS = {
  warehouse: WAREHOUSE, zona: 'T', piezas: [], caras: [], sin_pieza: 0, sin_pieza_letras: [],
} as unknown as CroquisResponse;

const CELDA: Celda = {
  rack: 1,
  estado: 'activa' as Celda['estado'],
  niveles: UBICACIONES,
  productos: 0,
  aria: 'rack TA01',
};

function montar() {
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesMapaComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(AlmacenUbicacionesMapaComponent);
  const c = fixture.componentInstance as unknown as {
    data: { set: (v: unknown) => void };
    croquis: { set: (v: unknown) => void };
    zona: { set: (v: 'T' | 'B') => void };
    sel: { set: (v: unknown) => void };
    bajaAlcance: { (): unknown };
    pedirBajaRack: (pasillo: string, celda: Celda) => void;
  };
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
  c.croquis.set(CROQUIS);
  fixture.detectChanges();
  return { fixture, c };
}

const dialogo = (fixture: ReturnType<typeof montar>['fixture']) =>
  (fixture.nativeElement as HTMLElement).querySelector('app-ubicaciones-baja');

describe('[UB.VN.10] el diálogo de la baja vive donde está su botón', () => {
  it('⛔ EL DEFECTO: pedir la baja de un rack en el mapa normal MONTA el diálogo', () => {
    const { fixture, c } = montar();
    // El mapa normal: no es captura, no es revisión, no es carretas.
    // La pieza está montada desde el principio -- tiene que estarlo, para que el botón la encuentre --
    // pero no pinta nada hasta que hay alcance: el p-dialog va ligado a alcance().
    expect(dialogo(fixture)).not.toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent ?? '').not.toContain('Dar de baja TA01');

    c.sel.set({ pasillo: 'A', celda: CELDA });
    c.pedirBajaRack('A', CELDA);
    fixture.detectChanges();

    // La señal se pone — eso una prueba de función pura ya lo veía.
    expect(c.bajaAlcance()).toEqual({ tipo: 'rack', rack: 'TA01' });
    // ⭐ Y ESTO es lo que el defecto rompía: el diálogo tiene que ESTAR en el DOM.
    expect(dialogo(fixture)).not.toBeNull();
  });

  it('el diálogo lleva el alcance y los niveles del rack que se pidió', () => {
    const { fixture, c } = montar();
    c.sel.set({ pasillo: 'A', celda: CELDA });
    c.pedirBajaRack('A', CELDA);
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('TA01');
    expect(texto).toMatch(/3 ubicaciones|tres ubicaciones/i);
  });

  it('sin pedir la baja, el diálogo no pinta nada (no estorba el mapa)', () => {
    const { fixture } = montar();
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).not.toContain('Dar de baja TA01');
  });
});

/**
 * `[UB.VN.12]` **La salida del estado «baja».** El panel de un rack dado de baja no ofrecía nada:
 * ni volver, ni imprimir. La única vuelta vivía en la barra de deshacer, que dura lo que dura la
 * pantalla, así que una baja de otro día —o de otra persona— sólo se revertía por SQL.
 *
 * ⛔ Lo que estas pruebas cuidan es la decisión que NO se ve en el DOM: **el botón del rack entero
 * no puede aparecer en un rack mezclado**. Medido en prod el 2026-12-18: de los 11 racks con alguna
 * baja, **6 tienen niveles mezclados** (TF16 de La Piedad: 1 de 5). Un botón de rack ahí daría de
 * alta cuatro niveles que nadie pidió, y sería peor que no tener botón.
 */
describe('[UB.VN.12] dar de alta lo que está de baja', () => {
  it('⛔ un rack MEZCLADO no se lee como «baja»: su alta va por nivel, no por rack', () => {
    const mezclado = [
      nivel({ code: 'TF161', nivel: 1, id: 'm1', estado: 'baja', motivo_estado: 'no existe' }),
      nivel({ code: 'TF162', nivel: 2, id: 'm2', estado: 'activa' }),
    ];
    expect(estadoDeRack(mezclado)).toBe('activa');
  });

  it('un rack con TODOS sus niveles de baja sí se lee «baja»: ahí el botón del rack es el correcto', () => {
    const todos = [
      nivel({ code: 'TH011', nivel: 1, id: 'h1', estado: 'baja', motivo_estado: 'MAL UBICADO' }),
      nivel({ code: 'TH012', nivel: 2, id: 'h2', estado: 'baja', motivo_estado: 'MAL UBICADO' }),
    ];
    expect(estadoDeRack(todos)).toBe('baja');
  });

  it('pedir el alta de un rack lleva el acto, el alcance y los motivos que se van a borrar', () => {
    const { fixture } = montar();
    const c = fixture.componentInstance;
    c.pedirAltaRack('H', {
      rack: 1, estado: 'baja' as Celda['estado'], productos: 0, aria: 'rack TH01',
      niveles: [nivel({ code: 'TH011', nivel: 1, id: 'h1', estado: 'baja', motivo_estado: 'MAL UBICADO' })],
    });
    expect(c.bajaAccion()).toBe('alta');
    expect(c.bajaAlcance()).toEqual({ tipo: 'rack', rack: 'TH01' });
    expect(c.bajaUbis()[0].motivo_estado).toBe('MAL UBICADO');
  });

  it('⛔ pedir el alta de UN nivel va por su id, para no tocar a sus hermanos del mismo rack', () => {
    const { fixture } = montar();
    const c = fixture.componentInstance;
    c.pedirAltaNivel({ id: 'm1', code: 'TF161', estado: 'baja', motivo_estado: 'no existe' });
    expect(c.bajaAccion()).toBe('alta');
    expect(c.bajaAlcance()).toEqual({ tipo: 'niveles', binIds: ['m1'], codes: ['TF161'] });
  });

  it('⛔ y pedir la BAJA deja el acto en baja: el modo no se queda pegado del alta anterior', () => {
    const { fixture } = montar();
    const c = fixture.componentInstance;
    c.pedirAltaNivel({ id: 'm1', code: 'TF161', estado: 'baja' });
    c.pedirBajaRack('A', CELDA);
    expect(c.bajaAccion()).toBe('baja');
  });
});
