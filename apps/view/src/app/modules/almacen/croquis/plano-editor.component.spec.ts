/**
 * `[UB.PL.26]` R3 — El editor del plano, MONTADO. La lógica pura ya se prueba aparte
 * (`plano-editor.logica.spec.ts`); aquí va lo que viaja al servidor cuando la persona actúa, que es
 * lo que la API recibe en prod (regla 13: un endpoint se prueba con lo que manda la pantalla):
 *
 *  - una flecha con una cara en la mano manda UN gesto, de un cuadro;
 *  - un choque no sale a la red y dice por qué;
 *  - deshacer es otra petición que regresa la cara a su lugar exacto;
 *  - partir y unir mandan lo que el servidor espera, y se deshacen al revés;
 *  - un segundo toque mientras se guarda no manda la escritura dos veces;
 *  - si el servidor rechaza, la línea dice su motivo en palabras y nada cambia.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import type { AcomodoPlanoBody, FixtureFace, PartirCaraBody, PlanoResponse, UnirCarasBody, WarehouseFixture } from '@megadulces/contracts';

import { PlanoEditorComponent } from './plano-editor.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

const pieza = (id: string, pasillo: string, racks: number): WarehouseFixture =>
  ({ id, warehouse_id: 'w1', zona: 'T', tipo: 'anaquel', pasillo, racks, niveles: 4, label: null, fila: null, columna: null }) as unknown as WarehouseFixture;
const cara = (id: string, fixture_id: string, racks_modo: FixtureFace['racks_modo'], l: [number, number, FixtureFace['mira']] | null, desde: number | null = null, hasta: number | null = null): FixtureFace =>
  ({ id, fixture_id, slot: 1, racks_modo, rack_desde: desde, rack_hasta: hasta, label: null, fila: l ? l[0] : null, columna: l ? l[1] : null, mira: l ? l[2] : null }) as FixtureFace;

const PIEZAS = [pieza('A', 'A', 22), pieza('B', 'B', 22)];
const CARAS = [cara('An', 'A', 'nones', [1, 1, 'abajo']), cara('Ap', 'A', 'pares', [3, 1, 'arriba']), cara('Bn', 'B', 'nones', [5, 1, 'abajo'])];

type Llamada = { tipo: 'acomodo'; body: AcomodoPlanoBody } | { tipo: 'partir'; id: string; body: PartirCaraBody } | { tipo: 'unir'; body: UnirCarasBody };

function montar(resp: (l: Llamada) => Observable<PlanoResponse>, caras: FixtureFace[] = CARAS) {
  const llamadas: Llamada[] = [];
  const svc = {
    acomodarPlano: (body: AcomodoPlanoBody) => { const l: Llamada = { tipo: 'acomodo', body }; llamadas.push(l); return resp(l); },
    partirCara: (id: string, body: PartirCaraBody) => { const l: Llamada = { tipo: 'partir', id, body }; llamadas.push(l); return resp(l); },
    unirCaras: (body: UnirCarasBody) => { const l: Llamada = { tipo: 'unir', body }; llamadas.push(l); return resp(l); },
  };
  TestBed.configureTestingModule({
    imports: [PlanoEditorComponent],
    providers: [provideZonelessChangeDetection(), { provide: AlmacenUbicacionesCatalogoService, useValue: svc }],
  });
  const fx = TestBed.createComponent(PlanoEditorComponent);
  fx.componentRef.setInput('warehouseId', 'w1');
  fx.componentRef.setInput('zona', 'T');
  fx.componentRef.setInput('piezas', PIEZAS);
  fx.componentRef.setInput('caras', caras);
  const emitidas: FixtureFace[][] = [];
  fx.componentInstance.carasCambiaron.subscribe((c) => {
    emitidas.push(c);
    fx.componentRef.setInput('caras', c);
  });
  fx.detectChanges();
  return { fx, c: fx.componentInstance, llamadas, emitidas };
}

const tecla = (key: string, extra: Partial<KeyboardEventInit> = {}) => new KeyboardEvent('keydown', { key, bubbles: true, ...extra });
/** El servidor acepta y contesta con las caras como quedaron. */
const acepta = (base: FixtureFace[]) => (l: Llamada): Observable<PlanoResponse> => {
  if (l.tipo !== 'acomodo') return of({ movidas: 0, caras: base });
  const caras = base.map((c) => {
    const g = l.body.gestos.find((x) => x.id === c.id);
    return g ? { ...c, fila: g.fila, columna: g.columna, mira: g.mira } : c;
  });
  base.splice(0, base.length, ...caras);
  return of({ movidas: l.body.gestos.length, caras });
};

describe('[UB.PL.26] el editor del plano, montado', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('dibuja cada cara colocada y la de la bandeja aparte', () => {
    const { fx } = montar(() => of({ movidas: 0, caras: CARAS }), [...CARAS, cara('Bp', 'B', 'pares', null)]);
    const el: HTMLElement = fx.nativeElement;
    expect(el.querySelectorAll('.pe-plano [data-pe]').length).toBe(3);
    expect(el.querySelector('.pe-bandeja')?.textContent).toContain('Anaquel de pasillo B · pares');
  });

  it('una flecha con la cara en la mano manda UN gesto de un cuadro, con su almacén y zona', () => {
    const base = CARAS.map((c) => ({ ...c }));
    const { c, llamadas } = montar(acepta(base), base);
    c.clicEnCara('Bn');
    c.onKey(tecla('ArrowDown'));
    expect(llamadas).toEqual([{ tipo: 'acomodo', body: { warehouse_id: 'w1', zona: 'T', gestos: [{ id: 'Bn', fila: 6, columna: 1, mira: 'abajo' }] } }]);
  });

  it('⛔ un choque no sale a la red, y la línea dice por qué', () => {
    const { c, llamadas, fx } = montar(() => of({ movidas: 0, caras: CARAS }));
    c.clicEnCara('Bn');
    // Subir cuatro renglones a Bn la pondría sobre An, que también mira abajo.
    c.onKey(tecla('ArrowUp'));
    expect(llamadas).toHaveLength(1);
    const base = CARAS.map((x) => (x.id === 'Bn' ? { ...x, fila: 2 } : x));
    fx.componentRef.setInput('caras', base);
    c.onKey(tecla('ArrowUp'));
    expect(llamadas).toHaveLength(1);
    expect(c.error()).toMatch(/mirando para ese lado/);
  });

  it('deshacer manda otra petición que regresa la cara a su lugar exacto', () => {
    const base = CARAS.map((x) => ({ ...x }));
    const { c, llamadas } = montar(acepta(base), base);
    c.clicEnCara('Ap');
    c.onKey(tecla('r'));
    expect(llamadas[0]).toEqual({ tipo: 'acomodo', body: { warehouse_id: 'w1', zona: 'T', gestos: [{ id: 'Ap', fila: 3, columna: 1, mira: 'derecha' }] } });
    c.onKey(tecla('z', { ctrlKey: true }));
    expect(llamadas[1]).toEqual({ tipo: 'acomodo', body: { warehouse_id: 'w1', zona: 'T', gestos: [{ id: 'Ap', fila: 3, columna: 1, mira: 'arriba' }] } });
    expect(c.historia()).toEqual([]);
  });

  it('partir manda el rack, y deshacerlo une los dos tramos', () => {
    const despues = [...CARAS.map((x) => (x.id === 'Bn' ? { ...x, rack_desde: 1, rack_hasta: 11 } : x)), cara('Bn2', 'B', 'nones', [5, 7, 'abajo'], 13, 21)];
    const { c, llamadas } = montar((l) => of({ movidas: 2, caras: l.tipo === 'partir' ? despues : CARAS }));
    c.clicEnCara('Bn');
    expect(c.racksParaPartir()[0]).toEqual({ label: 'Rack 03', value: 3 });
    c.enRack.set(13);
    c.partir();
    expect(llamadas[0]).toEqual({ tipo: 'partir', id: 'Bn', body: { en_rack: 13 } });
    c.deshacer();
    expect(llamadas[1]).toEqual({ tipo: 'unir', body: { cara_a: 'Bn', cara_b: 'Bn2' } });
  });

  it('unir se ofrece sólo con dos tramos pegados, y deshacerlo vuelve a partir en el mismo rack', () => {
    const partido = [...CARAS.filter((x) => x.id !== 'Bn'), cara('Bn', 'B', 'nones', [5, 1, 'abajo'], 1, 11), cara('Bn2', 'B', 'nones', [5, 7, 'abajo'], 13, 21)];
    const { c, llamadas } = montar(() => of({ movidas: 2, caras: CARAS }), partido);
    c.clicEnCara('Bn2');
    expect(c.unibles()).toEqual([{ a: 'Bn', b: 'Bn2' }]);
    c.unir('Bn', 'Bn2');
    expect(llamadas[0]).toEqual({ tipo: 'unir', body: { cara_a: 'Bn', cara_b: 'Bn2' } });
    c.deshacer();
    expect(llamadas[1]).toEqual({ tipo: 'partir', id: 'Bn', body: { en_rack: 13 } });
  });

  it('⛔ un segundo gesto mientras se guarda no sale', () => {
    const pendiente = new Subject<PlanoResponse>();
    const { c, llamadas } = montar(() => pendiente.asObservable());
    c.clicEnCara('Bn');
    c.onKey(tecla('ArrowDown'));
    c.onKey(tecla('ArrowDown'));
    c.girar(false);
    expect(llamadas).toHaveLength(1);
    expect(c.guardando()).toBe(true);
  });

  it('si el servidor rechaza, dice su motivo en palabras, nada cambia y no queda qué deshacer', () => {
    const rechazo = new HttpErrorResponse({ status: 409, error: { message: 'Ahí ya hay una cara mirando para ese lado: un mueble tiene un frente por lado.' } });
    const { c, emitidas } = montar(() => throwError(() => rechazo));
    c.clicEnCara('Bn');
    c.onKey(tecla('ArrowDown'));
    expect(c.error()).toContain('Ahí ya hay una cara mirando para ese lado');
    expect(emitidas).toEqual([]);
    expect(c.historia()).toEqual([]);
    expect(c.guardando()).toBe(false);
  });

  it('Esc suelta la cara de la mano sin mover nada', () => {
    const { c, llamadas } = montar(() => of({ movidas: 0, caras: CARAS }));
    c.clicEnCara('Bn');
    c.onKey(tecla('Escape'));
    expect(c.tomada()).toBeNull();
    expect(llamadas).toEqual([]);
  });
  it('con el teclado, una cara de la bandeja se pone en el primer cuadro libre', () => {
    const base = [...CARAS.map((x) => ({ ...x })), cara('Bp', 'B', 'pares', null)];
    const { c, llamadas } = montar(acepta(base), base);
    c.clicEnCara('Bp');
    c.onKey(tecla('ArrowRight'));
    // A nones ocupa la fila 1, columnas 1 a 11, mirando abajo: Bp cabe en la columna 12.
    expect(llamadas).toEqual([{ tipo: 'acomodo', body: { warehouse_id: 'w1', zona: 'T', gestos: [{ id: 'Bp', fila: 1, columna: 12, mira: 'abajo' }] } }]);
  });

  it('Ctrl + R no gira la cara: es del navegador', () => {
    const { c, llamadas } = montar(() => of({ movidas: 0, caras: CARAS }));
    c.clicEnCara('Bn');
    c.onKey(tecla('r', { ctrlKey: true }));
    expect(llamadas).toEqual([]);
  });

  it('⛔ el clic que el navegador manda al terminar un arrastre no es un segundo gesto', () => {
    const { c, llamadas } = montar(() => of({ movidas: 0, caras: CARAS }));
    // La fila 10 está libre (cuadros de 32 px): el mismo clic, sin arrastre de por medio, sí suelta ahí.
    const libre = () => new MouseEvent('click', { clientX: 5, clientY: 9 * 32 + 5 });
    c.clicEnCara('Bn');
    (c as unknown as { arrastreTermino: boolean }).arrastreTermino = true;
    c.clicEnPlano(libre());
    expect(llamadas).toEqual([]);
    c.clicEnPlano(libre());
    expect(llamadas).toEqual([{ tipo: 'acomodo', body: { warehouse_id: 'w1', zona: 'T', gestos: [{ id: 'Bn', fila: 10, columna: 1, mira: 'abajo' }] } }]);
  });

  it('avisa que está ocupado mientras la petición va en camino, para que no se cierre la ventana', () => {
    const pendiente = new Subject<PlanoResponse>();
    const { c } = montar(() => pendiente.asObservable());
    const avisos: boolean[] = [];
    c.ocupado.subscribe((v) => avisos.push(v));
    c.clicEnCara('Bn');
    c.onKey(tecla('ArrowDown'));
    expect(avisos).toEqual([true]);
    pendiente.next({ movidas: 1, caras: CARAS });
    expect(avisos).toEqual([true, false]);
  });
});
