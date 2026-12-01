import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { By } from '@angular/platform-browser';
import { Dialog } from 'primeng/dialog';
import { Subject, of } from 'rxjs';
import { afterEach, vi } from 'vitest';
import type { AlcanceRenglon, AutoabastoManoProducto, AutoabastoManoRenglon } from '@megadulces/contracts';
import { AutoabastoAManoComponent } from './autoabasto-a-mano.component';
import { AutoabastoService } from '../autoabasto.service';

/**
 * `[AB.PM.4]` La captura del pedido a mano. Los números los pone el servidor (`AB.PM.3`); aquí se prueba
 * lo que la PANTALLA decide: a quién va lo que se agrega, con qué cantidad, qué sale y qué se queda, que
 * nada se mande con un cambio sin guardar, y que la mesa sepa al volver si algo cambió (R1).
 * Datos de la maqueta: Morelia Madero (07) le pide a Morelia Abastos (08).
 */
class ResizeObserverStub { observe(): void { /* */ } unobserve(): void { /* */ } disconnect(): void { /* */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

const alc = (p: Partial<AlcanceRenglon> = {}): AlcanceRenglon =>
  ({ estado: 'medible', hoy: 0, con_pedido: 27, pasa_tope: false, tope: 45, objetivo: 21, ...p });
const UNIDADES = [{ unidad: 'CJA', factor: 30 }, { unidad: 'PAQ', factor: 1 }];
const producto = (p: Partial<AutoabastoManoProducto> = {}): AutoabastoManoProducto => ({
  product_id: 'p-28022', sku: '28022', nombre: 'VASO BOLO (68.5GR) / DELICIAS', unidad_base: 'PAQ', unidades: UNIDADES,
  existencia: 0, existencia_origen: 729, viene: 0, venta_30d: 68, alcance: alc(),
  propuesta: { cantidad: 2, unidad: 'CJA', cantidad_base: 60 }, kepler: null, ...p,
});
const renglon = (p: Partial<AutoabastoManoRenglon> = {}): AutoabastoManoRenglon => ({
  product_id: 'p-28022', sku: '28022', nombre: 'VASO BOLO (68.5GR) / DELICIAS', destino: { tipo: 'sucursal', code: '08' },
  origen_nombre: 'Morelia Abastos', cantidad: 2, unidad: 'CJA', cantidad_base: 60, unidad_base: 'PAQ', unidades: UNIDADES,
  existencia: 0, existencia_origen: 729, viene: 0, venta_30d: 68, alcance: alc(), alcance_con_pedido: alc(), kepler: null,
  capturado_por: 'u1', capturado_at: '2026-11-26T18:00:00.000Z', ...p,
});

interface Guardado { product_id: string; cantidad: number; unidad: string; origen_code: string | null }

const respuestaGuardar = (req: Guardado) => ({ pedido_id: 'b-1', renglon: renglon({
  product_id: req.product_id, cantidad: req.cantidad, unidad: req.unidad,
  destino: req.origen_code ? { tipo: 'sucursal', code: req.origen_code } : { tipo: 'compras' } }) });

/**
 * `manual`: el servidor no contesta solo — cada guardado y cada quitar queda «en camino» en `ll.vuelos` hasta
 * que la prueba lo resuelva (`ok()` o `falla()`), para probar lo que pasa mientras viaja.
 */
function montar(o: { renglones?: AutoabastoManoRenglon[]; productos?: AutoabastoManoProducto[]; puede?: boolean;
  manual?: boolean; vieneMedido?: boolean; buscarDevuelve?: (q: string) => AutoabastoManoProducto[] } = {}) {
  const ll = { guardar: [] as Guardado[], buscar: [] as Array<[string, string, string | null]>, enviar: [] as unknown[], mano: 0,
    quitar: [] as string[], vuelos: [] as Array<{ que: 'guardar' | 'quitar'; ok: () => void; falla: (m: string) => void }> };
  const enVuelo = <T>(que: 'guardar' | 'quitar', valor: T) => {
    const s = new Subject<T>();
    ll.vuelos.push({ que, ok: () => { s.next(valor); s.complete(); }, falla: (m) => s.error({ error: { message: m } }) });
    return s.asObservable();
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AutoabastoAManoComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AutoabastoService, useValue: {
        mano: () => { ll.mano++; return of({ pedido_id: 'b-1', renglones: o.renglones ?? [], grupos: [], viene_medido: o.vieneMedido ?? true }); },
        manoOrigenes: () => of({ origenes: [{ code: '08', name: 'Morelia Abastos' }, { code: '01', name: 'Padre Hidalgo' }] }),
        manoBuscar: (w: string, q: string, origen: string | null) => {
          ll.buscar.push([w, q, origen]);
          return of({ origen: null, productos: o.buscarDevuelve ? o.buscarDevuelve(q) : o.productos ?? [], viene_medido: true });
        },
        manoGuardar: (req: Guardado) => {
          ll.guardar.push(req);
          return o.manual ? enVuelo('guardar', respuestaGuardar(req)) : of(respuestaGuardar(req));
        },
        manoQuitar: (req: { product_id: string }) => {
          ll.quitar.push(req.product_id);
          const res = { pedido_id: 'b-1', product_id: req.product_id };
          return o.manual ? enVuelo('quitar', res) : of(res);
        },
        manoEnviar: (req: unknown) => {
          ll.enviar.push(req);
          return of({ pendientes: [], requisiciones: [{ id: 'r-1', folio: 'RQ-2026-00001', renglones: 1, total_cajas: 2,
            surte: { tipo: 'matriz', clave: '08', nombre: 'Morelia Abastos' },
            kepler: { estado: 'entregada', sucursal: '08', folio: '0001702' } }] });
        },
      } },
    ],
  });
  const f = TestBed.createComponent(AutoabastoAManoComponent);
  f.componentRef.setInput('almacen', { id: 'w-07', code: '07', name: 'Morelia Madero' });
  f.componentRef.setInput('matriz', '08');
  f.componentRef.setInput('puedeAjustar', o.puede ?? true);
  f.componentRef.setInput('enSugerido', { 'p-28022': { cantidad: 20, unidad: 'PAQ' } });
  f.detectChanges();
  return { f, c: f.componentInstance, ll };
}
const texto = (f: ReturnType<typeof montar>['f']) => ((f.nativeElement as HTMLElement).textContent || '').replace(/\s+/g, ' ');

afterEach(() => vi.useRealTimers());

describe('[AB.PM.4] a quién se le pide', () => {
  it('arranca pidiéndole a la matriz que propone el motor, y busca contra ella', () => {
    const { c, ll } = montar();
    expect(c.origen()).toBe('08');
    expect(ll.buscar.at(-1)).toEqual(['w-07', '', '08']);
  });

  it('cambiar de sucursal vuelve a buscar: la existencia de allá y lo que Kepler rechazaría dependen de ella', () => {
    const { c, ll } = montar();
    c.elegirOrigen('01');
    expect(ll.buscar.at(-1)?.[2]).toBe('01');
  });

  it('la lista nombra a la matriz y ofrece Compras al final', () => {
    const { c } = montar();
    const opts = c.destinoOpts();
    expect(opts[0].label).toBe('Morelia Abastos · tu matriz');
    expect(opts.at(-1)?.label).toBe('Compras · ruta por confirmar');
  });
});

/** `[AB.PM.8]` Elegir abre la franja; «Agregar» guarda lo que la franja dice. */
const elegirYAgregar = (c: AutoabastoAManoComponent, p: AutoabastoManoProducto) => { c.elegir(p); c.agregarElegido(); };

describe('[AB.PM.4] el buscador y agregar', () => {
  it('dice lo que ya va en el sugerido (R1) y lo que tiene la sucursal elegida, en la lista y en la franja', () => {
    const { f, c } = montar({ productos: [producto()] });
    c.abierto.set(true);
    f.detectChanges();
    let t = texto(f);
    expect(t).toContain('en el sugerido · 20 PAQ');
    // [AB.PM.6] en la caja (en la que se pide entre sucursales) y, entre paréntesis, la cifra exacta en unidad base
    expect(t).toContain('allá 24.3 CJA (729 PAQ)');
    c.elegir(producto());
    f.detectChanges();
    t = texto(f);
    expect(t).toContain('ya va en tu pedido sugerido · 20 PAQ');
    expect(t).toContain('Morelia Abastos tiene 24.3 CJA (729 PAQ)');
    expect(t).toContain('CJA de 30');
  });

  it('⭐ pasarlo del sugerido CONSERVA su cantidad y unidad (no la recalcula: el sugerido trae la temporada)', () => {
    const { c, ll } = montar({ productos: [producto()] });
    c.elegir(producto());
    expect([c.cantidadElegida(), c.unidadElegida()]).toEqual([20, 'PAQ']);
    c.agregarElegido();
    expect(ll.guardar[0]).toMatchObject({ cantidad: 20, unidad: 'PAQ' });
  });

  it('lo que NO va en el sugerido entra con la propuesta de media caja, a la sucursal elegida', () => {
    const { c, ll } = montar();
    elegirYAgregar(c, producto({ product_id: 'p-otro' }));
    expect(ll.guardar).toEqual([expect.objectContaining({ product_id: 'p-otro', origen_code: '08', cantidad: 2, unidad: 'CJA' })]);
    expect(c.renglones()).toHaveLength(1);
  });

  it('sin propuesta entra UNO de la unidad más chica (nunca una caja que nadie pidió)', () => {
    const { c, ll } = montar();
    elegirYAgregar(c, producto({ product_id: 'p-otro', propuesta: null }));
    expect(ll.guardar[0]).toMatchObject({ cantidad: 1, unidad: 'PAQ' });
  });

  it('a Compras se guarda sin sucursal (R7)', () => {
    const { c, ll } = montar();
    c.elegirOrigen('__compras__');
    elegirYAgregar(c, producto({ product_id: 'p-otro' }));
    expect(ll.guardar[0].origen_code).toBeNull();
  });

  it('⛔ sin escalera de Kepler no se agrega, y se dice', () => {
    const { c, ll } = montar();
    elegirYAgregar(c, producto({ unidades: [] }));
    expect(ll.guardar).toHaveLength(0);
    expect(c.errorFranja()).toContain('Sin escalera');
  });
});

describe('[AB.PM.4] lo que sale y lo que se queda', () => {
  const tres = () => [
    renglon(),
    renglon({ product_id: 'p-99948', sku: '99948', nombre: 'LITTLE BABY', kepler: 'factor_distinto' }),
    renglon({ product_id: 'p-28002', sku: '28002', nombre: 'MINI GUMMY', destino: { tipo: 'compras' }, origen_nombre: null }),
  ];

  it('sale sólo lo que Kepler acepta y no va a Compras; el botón NOMBRA la sucursal', () => {
    const { c } = montar({ renglones: tres() });
    expect(c.sale()).toEqual({ sucursales: 1, renglones: 1 });
    expect(c.etiquetaPedir()).toBe('Pedir a Morelia Abastos');
    expect(c.seQuedan().map((r) => r.sku)).toEqual(['99948', '28002']);
  });

  it('el renglón que Kepler rechazaría lo dice con su palabra, no sólo con un color', () => {
    const { f } = montar({ renglones: tres() });
    f.detectChanges();
    expect(texto(f)).toContain('Kepler lo rechazaría: la caja de la Suite no es la de la ficha de la sucursal que surte. Se queda fuera del envío.');
  });

  it('⭐ los grupos salen en el orden de partirCaptura: la sucursal antes que Compras', () => {
    const { c } = montar({ renglones: tres() });
    const bandas = [...new Set(c.filas().map((x) => x.banda))];
    expect(bandas).toEqual(['Morelia Abastos · tu matriz', 'Compras']);
    // La llave por la que agrupa la tabla ordena igual (sin el número, «compras» < «s:08»).
    const llaves = [...new Set(c.filas().map((x) => x.grupo))];
    expect([...llaves].sort()).toEqual(llaves);
  });

  it('⛔ el resultado sólo es verde si TODO quedó en Kepler; guardado sin salir es aviso', () => {
    const { c } = montar();
    const q = (estado: 'entregada' | 'no_salio') => ({ id: 'r', folio: 'RQ', renglones: 1, total_cajas: 1,
      surte: { tipo: 'matriz' as const, clave: '08', nombre: 'Morelia Abastos' },
      kepler: estado === 'entregada' ? { estado, sucursal: '08', folio: '1' } : { estado, motivo: 'apagado' } });
    expect(c.todoEnKepler({ requisiciones: [q('entregada')], pendientes: [] })).toBe(true);
    expect(c.todoEnKepler({ requisiciones: [q('entregada'), q('no_salio')], pendientes: [] })).toBe(false);
    expect(c.todoEnKepler({ requisiciones: [], pendientes: [] })).toBe(false);
  });

  it('⛔ un cambio sin guardar frena el envío; al guardarse, se libera', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()] });
    c.cambiar(c.renglones()[0], { cantidad: 3 });
    expect(c.sinGuardar()).toBe(1);
    expect(c.porQueNoSale()).toContain('Espera');
    vi.advanceTimersByTime(700);
    expect(ll.guardar.at(-1)).toMatchObject({ cantidad: 3, unidad: 'CJA', origen_code: '08' });
    expect(c.sinGuardar()).toBe(0);
  });

  it('mandar lleva la nota, dice el folio de Kepler y vuelve a leer el pedido', () => {
    const { f, c, ll } = montar({ renglones: [renglon()] });
    const antes = ll.mano;
    c.nota.set('para el viernes');
    c.enviar();
    f.detectChanges();
    expect(ll.enviar).toEqual([{ warehouse_id: 'w-07', nota: 'para el viernes' }]);
    expect(ll.mano).toBe(antes + 1);
    expect(texto(f)).toContain('quedó en su Kepler como pedido 0001702');
  });
});

describe('[AB.PM.4] permiso y vuelta a la mesa', () => {
  it('sin permiso se ve lo pedido, pero no se busca ni se manda', () => {
    const { f } = montar({ puede: false, renglones: [renglon()] });
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('te falta el permiso');
    expect((f.nativeElement as HTMLElement).querySelector('input[type=search]')).toBeNull();
    expect(t).toContain('VASO BOLO');
  });

  it('al volver dice si algo cambió: así la mesa sabe si rearmarse (R1)', () => {
    const { c } = montar();
    const salio: boolean[] = [];
    c.cerrar.subscribe((v) => salio.push(v));
    c.salir();
    elegirYAgregar(c, producto());
    c.salir();
    expect(salio).toEqual([false, true]);
  });
});

/**
 * Revisión del PR (2026-11-27): el guardado con pausa podía perder lo tecleado — «Volver» tiraba lo que
 * esperaba su pausa, un error volvía a la cantidad vieja y dos guardados del mismo renglón viajaban a la vez.
 */
describe('[AB.PM.4] nada de lo tecleado se pierde', () => {
  it('⛔ «Volver» con un cambio en su pausa lo GUARDA antes de salir (antes lo tiraba)', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()] });
    const salio: boolean[] = [];
    c.cerrar.subscribe((v) => salio.push(v));
    c.cambiar(c.renglones()[0], { cantidad: 4 });
    c.salir();
    expect(ll.guardar.at(-1)).toMatchObject({ cantidad: 4 });
    expect(salio).toEqual([true]);
  });

  it('⛔ «Volver» espera al guardado que viaja; si falla, NO sale, lo dice, y un segundo «Volver» lo descarta', () => {
    vi.useFakeTimers();
    const { f, c, ll } = montar({ renglones: [renglon()], manual: true });
    const salio: boolean[] = [];
    c.cerrar.subscribe((v) => salio.push(v));
    c.cambiar(c.renglones()[0], { cantidad: 4 });
    c.salir();
    expect(c.saliendo()).toBe(true);
    expect(salio).toEqual([]);
    ll.vuelos[0].falla('sin red');
    f.detectChanges();
    expect(salio).toEqual([]);
    expect(c.sinGuardarAlSalir()).toBe(1);
    expect(texto(f)).toContain('Un cambio no se pudo guardar');
    c.salir();
    expect(salio).toEqual([false]);
  });

  it('⛔ dos guardados del mismo renglón no viajan a la vez; un error NO pisa lo tecleado después', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    const r = c.renglones()[0];
    c.cambiar(r, { cantidad: 5 });
    vi.advanceTimersByTime(700);
    expect(ll.guardar.map((g) => g.cantidad)).toEqual([5]);
    c.cambiar(r, { cantidad: 7 });
    vi.advanceTimersByTime(700);
    expect(ll.guardar.map((g) => g.cantidad)).toEqual([5]);   // espera a que vuelva el primero
    ll.vuelos[0].falla('se cayó');
    expect(c.cantidadDe(r)).toBe(7);                          // antes volvía a 5
    expect(ll.guardar.map((g) => g.cantidad)).toEqual([5, 7]); // y manda lo más nuevo
    ll.vuelos[1].ok();
    expect(c.sinGuardar()).toBe(0);
  });

  it('⛔ quitar con un guardado en camino espera a que vuelva: el guardado tardío no revive el renglón', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    const r = c.renglones()[0];
    c.cambiar(r, { cantidad: 5 });
    vi.advanceTimersByTime(700);
    c.quitar(r);
    expect(ll.quitar).toEqual([]);
    ll.vuelos[0].ok();
    expect(ll.quitar).toEqual(['p-28022']);
    ll.vuelos[1].ok();
    expect(c.renglones()).toHaveLength(0);
  });
});

describe('[AB.PM.4] lo que no se midió se dice', () => {
  it('«ya viene» sin medir: el aviso arriba y la cuenta del alcance dicen que cuenta cero', () => {
    const { f, c } = montar({ renglones: [renglon({ viene: null })], vieneMedido: false });
    f.detectChanges();
    expect(texto(f)).toContain('«Ya viene» no se pudo medir para tu sucursal');
    expect(c.cuentaAlcance(c.renglones()[0])).toContain('lo que ya viene (sin medir: cuenta 0)');
    expect(c.cuentaAlcance(renglon({ viene: 12 }))).toContain('12 que ya viene');
  });

  it('la ✕ del diálogo llega a --tap-min por el pt de PrimeNG (sin ::ng-deep)', () => {
    const { f, c } = montar({ renglones: [renglon()] });
    c.confirmar.set(true);
    f.detectChanges();
    const x = document.querySelector<HTMLElement>('.p-dialog-close-button');
    expect(x).not.toBeNull();
    expect(x?.getAttribute('style') ?? '').toContain('min-height: var(--tap-min)');
  });
});

/**
 * `[AB.PM.6]` La prueba de la promotora (2026-11-29): 698 teclas para 10 productos, el cursor perdido en cada
 * guardado, la letra de la unidad a 3-8 teclas en un selector y «Hay allá» sin unidad. Esto es lo que la arregla.
 */
describe('[AB.PM.6] de corrido, con teclado', () => {
  const tecla = (key: string, o: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o });
  const raiz = (f: ReturnType<typeof montar>['f']) => f.nativeElement as HTMLElement;
  const buscador = (f: ReturnType<typeof montar>['f']) => raiz(f).querySelector<HTMLInputElement>('input[type=search]') as HTMLInputElement;
  const cantidad = (f: ReturnType<typeof montar>['f'], id: string) =>
    raiz(f).querySelector<HTMLInputElement>(`#am-r-${id} input.am-qty`) as HTMLInputElement;

  it('abre con el cursor en el buscador (antes en ningún lado: 34 Tab para llegar)', async () => {
    const { f } = montar();
    await f.whenStable();
    f.detectChanges();
    expect(document.activeElement).toBe(buscador(f));
  });

  it('⛔ guardar un renglón NO rehace su fila: el cursor se queda en su cantidad (rowTrackBy)', () => {
    vi.useFakeTimers();
    const { f, c } = montar({ renglones: [renglon()] });
    f.detectChanges();
    const inp = cantidad(f, 'p-28022');
    inp.focus();
    c.cambiar(c.renglones()[0], { cantidad: 3 });
    vi.advanceTimersByTime(700);              // se guarda: el servidor devuelve el renglón nuevo
    f.detectChanges();
    expect(cantidad(f, 'p-28022')).toBe(inp);  // la MISMA fila, no una nueva
    expect(document.activeElement).toBe(inp);
  });

  it('⭐ Enter en una sugerencia la ELIGE y lleva a la cantidad de la franja; «30c» Enter la agrega y regresa al buscador', async () => {
    const { f, c, ll } = montar({ productos: [producto({ product_id: 'p-70137', sku: '70137', propuesta: null })] });
    f.detectChanges();
    c.teclaBusqueda(tecla('Enter'));
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(ll.guardar).toHaveLength(0);                                  // [AB.PM.8] elegir no agrega
    const inp = raiz(f).querySelector<HTMLInputElement>('input.am-fqty') as HTMLInputElement;
    expect(document.activeElement).toBe(inp);
    inp.value = '30';
    inp.dispatchEvent(new Event('input'));
    inp.dispatchEvent(tecla('c'));                                       // 1 PAQ (sin propuesta) → CJA
    inp.dispatchEvent(tecla('Enter'));
    expect(ll.guardar).toEqual([expect.objectContaining({ product_id: 'p-70137', cantidad: 30, unidad: 'CJA' })]);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(document.activeElement).toBe(buscador(f));
  });

  it('⭐ en la parrilla, Enter en una cantidad la guarda YA (sin esperar la pausa) y regresa al buscador', () => {
    vi.useFakeTimers();
    const { f, ll } = montar({ renglones: [renglon()] });
    f.detectChanges();
    const inp = cantidad(f, 'p-28022');
    inp.focus();
    inp.value = '7';
    inp.dispatchEvent(new Event('input'));
    inp.dispatchEvent(tecla('Enter'));
    expect(ll.guardar.at(-1)).toMatchObject({ product_id: 'p-28022', cantidad: 7 });   // sin avanzar los 700 ms
    expect(document.activeElement).toBe(buscador(f));
  });

  it('⭐ la letra cambia la unidad («30c» = 30 CJA); una letra sin presentación no escribe nada', () => {
    vi.useFakeTimers();
    const { f, c } = montar({ renglones: [renglon({ cantidad: 1, unidad: 'PAQ', cantidad_base: 1 })] });
    f.detectChanges();
    const inp = cantidad(f, 'p-28022');
    const conC = tecla('c');
    inp.dispatchEvent(conC);
    expect(conC.defaultPrevented).toBe(true);
    expect(c.unidadDe(c.renglones()[0])).toBe('CJA');
    const conK = tecla('k');
    inp.dispatchEvent(conK);
    expect(conK.defaultPrevented).toBe(true);
    expect(c.unidadDe(c.renglones()[0])).toBe('CJA');
  });

  it('«/» fuera de un campo regresa al buscador', () => {
    const { f } = montar();
    f.detectChanges();
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.body.dispatchEvent(tecla('/'));
    expect(document.activeElement).toBe(buscador(f));
  });

  it('⭐ Ctrl+Enter guarda lo que esperaba su pausa y abre la confirmación al volver; con ella abierta, manda', () => {
    vi.useFakeTimers();
    const { f, c, ll } = montar({ renglones: [renglon()], manual: true });
    f.detectChanges();
    c.cambiar(c.renglones()[0], { cantidad: 30 });
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    expect(ll.guardar.at(-1)).toMatchObject({ cantidad: 30 });   // no esperó los 700 ms
    expect(c.confirmar()).toBe(false);                            // todavía viaja
    ll.vuelos[0].ok();
    expect(c.confirmar()).toBe(true);
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    expect(ll.enviar).toHaveLength(1);
  });

  it('⛔ Ctrl+Enter con un guardado que falló NO abre la confirmación: no se manda lo que no se ve', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    c.cambiar(c.renglones()[0], { cantidad: 30 });
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    ll.vuelos[0].falla('sin red');
    expect(c.confirmar()).toBe(false);
  });

  it('⭐ las existencias van en la unidad del renglón, y «más de lo que hay allá» se dice en el renglón y al confirmar', () => {
    // 30 CJA de 30 = 900 PAQ contra 729 que hay allá; el otro (1 CJA = 30 PAQ) cabe.
    const pide = renglon({ cantidad: 30, unidad: 'CJA', cantidad_base: 900, existencia: 246, existencia_origen: 729 });
    const cabe = renglon({ product_id: 'p-70056', sku: '70056', cantidad: 1, cantidad_base: 30 });
    const { f, c } = montar({ renglones: [pide, cabe] });
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('8.2 CJA');                                   // tienes: 246 PAQ ÷ 30
    expect(t).toContain('más de lo que hay allá (24.3 CJA)');         // allá: 729 PAQ ÷ 30
    expect(c.excedenOrigen().map((x) => x.sku)).toEqual(['28022']);
    c.confirmar.set(true);
    f.detectChanges();
    expect((document.body.textContent || '').replace(/\s+/g, ' ')).toContain('1 renglón pide más de lo que hay allá hoy (28022)');
  });

  it('⛔ al cerrarse la confirmación (mandó, falló o se canceló) el cursor regresa al buscador, no a <body>', () => {
    const { f, c } = montar({ renglones: [renglon()] });
    f.detectChanges();
    c.confirmar.set(true);
    f.detectChanges();
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect(document.activeElement).not.toBe(buscador(f));
    c.enviar();
    f.detectChanges();
    f.debugElement.query(By.directive(Dialog)).componentInstance.onHide.emit({});   // PrimeNG lo emite al terminar de cerrarse
    expect(document.activeElement).toBe(buscador(f));
  });

  it('la nota se escribe en la confirmación, donde se decide qué sale', () => {
    const { f, c } = montar({ renglones: [renglon()] });
    f.detectChanges();
    expect(raiz(f).querySelector('#am-nota')).toBeNull();
    c.confirmar.set(true);
    f.detectChanges();
    expect(document.querySelector('#am-nota')).not.toBeNull();
  });
});

/**
 * `[AB.PM.8]` La forma de Cotizaciones (Francisco, 2026-11-30): elegir abre la franja con la unidad de menor a
 * mayor y la cantidad; «Agregar» manda a la parrilla lo que la persona decidió, en UN guardado.
 */
describe('[AB.PM.8] la franja del artículo, como Cotizaciones', () => {
  const tecla = (key: string, o: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o });
  const raiz = (f: ReturnType<typeof montar>['f']) => f.nativeElement as HTMLElement;
  const franja = (f: ReturnType<typeof montar>['f']) => raiz(f).querySelector<HTMLInputElement>('input.am-fqty') as HTMLInputElement;
  const p70137 = () => producto({ product_id: 'p-70137', sku: '70137', nombre: 'LA ROSA JAPONES', propuesta: null });

  it('⭐ elegir NO guarda: abre la franja con las unidades de MENOR a MAYOR', () => {
    const { f, c, ll } = montar();
    c.elegir(p70137());
    f.detectChanges();
    expect(ll.guardar).toHaveLength(0);
    expect(c.unidadesElegido().map((u) => u.unidad)).toEqual(['PAQ', 'CJA']);
    expect(franja(f)).not.toBeNull();
    expect(texto(f)).toContain('LA ROSA JAPONES');
  });

  it('⭐ un solo guardado por producto, con la cantidad y la unidad de la franja', () => {
    const { c, ll } = montar();
    c.elegir(p70137());
    c.cantidadElegida.set(30);
    c.unidadElegida.set('CJA');
    c.agregarElegido();
    expect(ll.guardar).toEqual([expect.objectContaining({ product_id: 'p-70137', cantidad: 30, unidad: 'CJA', origen_code: '08' })]);
    expect(c.elegido()).toBeNull();
  });

  it('⭐ lo agregado se dice debajo del buscador y se MARCA en la parrilla, arriba', () => {
    const { f, c } = montar({ renglones: [renglon()] });
    c.elegir(p70137());
    c.cantidadElegida.set(30);
    c.unidadElegida.set('CJA');
    c.agregarElegido();
    f.detectChanges();
    expect(c.renglones()[0].product_id).toBe('p-70137');
    expect(c.marcado()).toBe('p-70137');
    expect(raiz(f).querySelector('#am-r-p-70137')?.classList.contains('am-r-on')).toBe(true);
    expect(texto(f)).toContain('Agregado: 70137 LA ROSA JAPONES · 30 CJA a Morelia Abastos');
  });

  it('⛔ Enter antes de que llegue la búsqueda de lo escrito elige de ESA respuesta, no de la lista anterior', () => {
    const otro = producto({ product_id: 'p-otro', sku: '70001', propuesta: null });
    const { c, ll } = montar({ buscarDevuelve: (q) => (q === '70137' ? [otro, p70137()] : [otro]) });
    c.teclearBusqueda('70137');                     // la búsqueda espera su pausa: la lista sigue siendo la de ''
    c.teclaBusqueda(tecla('Enter'));
    expect(ll.buscar.at(-1)?.[1]).toBe('70137');    // se buscó YA
    expect(c.elegido()?.sku).toBe('70137');         // el código exacto, aunque no sea el primero
  });

  it('la lista se abre al teclear o con ↓; Esc la cierra sin borrar lo escrito (y otra Esc lo borra); elegir la cierra', () => {
    const { c } = montar({ productos: [p70137()] });
    expect(c.abierto()).toBe(false);
    c.teclaBusqueda(tecla('ArrowDown'));
    expect(c.abierto()).toBe(true);
    c.teclaBusqueda(tecla('Escape'));
    expect(c.abierto()).toBe(false);
    c.teclearBusqueda('rosa');
    expect(c.abierto()).toBe(true);
    c.teclaBusqueda(tecla('Escape'));
    expect([c.abierto(), c.term()]).toEqual([false, 'rosa']);
    c.teclaBusqueda(tecla('Escape'));
    expect(c.term()).toBe('');
    c.teclearBusqueda('rosa');
    c.elegir(p70137());
    expect(c.abierto()).toBe(false);
  });

  it('en la franja: la letra y Alt+1/2/3 eligen la unidad; Esc cambia de artículo y regresa al buscador', () => {
    const { f, c } = montar();
    c.elegir(p70137());
    f.detectChanges();
    const inp = franja(f);
    inp.dispatchEvent(tecla('c'));
    expect(c.unidadElegida()).toBe('CJA');
    inp.dispatchEvent(tecla('1', { altKey: true, code: 'Digit1' }));   // atajoDeTecla lee `code`: con Alt, `key` varía
    expect(c.unidadElegida()).toBe('PAQ');          // Alt+1 = la más chica, como los botones
    inp.dispatchEvent(tecla('Escape'));
    expect(c.elegido()).toBeNull();
    expect(document.activeElement).toBe(raiz(f).querySelector('input[type=search]'));
  });

  it('⛔ una cantidad que no es entera de 1 en adelante no se agrega, y se dice', () => {
    const { f, c, ll } = montar();
    c.elegir(p70137());
    f.detectChanges();
    const inp = franja(f);
    inp.value = '0';
    inp.dispatchEvent(new Event('input'));
    inp.dispatchEvent(tecla('Enter'));
    expect(ll.guardar).toHaveLength(0);
    expect(c.errorFranja()).toContain('cantidad entera');
  });

  it('⭐ elegir algo que YA está en el pedido abre con SU cantidad y lo CAMBIA (conserva a quién se le pide)', () => {
    vi.useFakeTimers();
    const ya = renglon({ destino: { tipo: 'sucursal', code: '01' }, origen_nombre: 'Padre Hidalgo' });
    const { f, c, ll } = montar({ renglones: [ya] });
    c.elegir(producto());
    f.detectChanges();
    expect([c.cantidadElegida(), c.unidadElegida()]).toEqual([2, 'CJA']);
    expect(raiz(f).querySelector('.am-fr-config button .p-button-label')?.textContent?.trim()).toBe('Cambiar');
    c.cantidadElegida.set(5);
    c.agregarElegido();
    expect(ll.guardar.at(-1)).toMatchObject({ product_id: 'p-28022', cantidad: 5, unidad: 'CJA', origen_code: '01' });
    expect(c.ultimo()?.detalle).toContain('antes 2 CJA');
  });

  it('la previa dice el alcance con lo que pides y «más de lo que hay allá», antes de agregar', () => {
    const { c } = montar();
    c.elegir(producto({ product_id: 'p-otro' }));
    c.cantidadElegida.set(30);
    c.unidadElegida.set('CJA');                     // 900 PAQ contra 729 allá
    expect(c.previaElegido()).toContain('con esto:');
    expect(c.previaElegido()).toContain('más de lo que hay allá (24.3 CJA (729 PAQ))');
    c.cantidadElegida.set(2);
    expect(c.previaElegido()).not.toContain('más de lo que hay allá');
  });

  it('⭐ Ctrl+Enter con un artículo en la franja lo agrega primero y abre la confirmación cuando vuelve', () => {
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    c.elegir(p70137());
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    expect(ll.guardar.at(-1)).toMatchObject({ product_id: 'p-70137' });
    expect(c.confirmar()).toBe(false);              // todavía viaja
    ll.vuelos[0].ok();
    expect(c.confirmar()).toBe(true);
  });

  it('⛔ Ctrl+Enter con una cantidad mala en la franja NO abre la confirmación (lo tecleado no se pierde)', () => {
    const { c, ll } = montar({ renglones: [renglon()] });
    c.elegir(p70137());
    c.cantidadElegida.set(null);
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    expect(ll.guardar).toHaveLength(0);
    expect(c.confirmar()).toBe(false);
    expect(c.elegido()?.sku).toBe('70137');
  });

  it('⛔ …y no deja «pedir» pendiente: con un guardado de la parrilla en camino, corregir y agregar no abre la confirmación', () => {
    vi.useFakeTimers();
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    c.cambiar(c.renglones()[0], { cantidad: 3 });   // un cambio de la parrilla esperando su pausa
    c.elegir(p70137());
    c.cantidadElegida.set(null);
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    c.cantidadElegida.set(3);
    c.agregarElegido();                             // Enter: agregar NO es pedir
    vi.advanceTimersByTime(700);
    for (let i = 0; i < 3; i++) for (const v of [...ll.vuelos]) v.ok();
    expect(c.renglones().map((r) => r.product_id)).toContain('p-70137');
    expect(c.confirmar()).toBe(false);
  });

  it('⛔ si el servidor no agrega lo de la franja, Ctrl+Enter no abre la confirmación: se queda arriba con su aviso', () => {
    const { c, ll } = montar({ renglones: [renglon()], manual: true });
    c.elegir(p70137());
    document.body.dispatchEvent(tecla('Enter', { ctrlKey: true }));
    ll.vuelos[0].falla('sin red');
    expect(c.confirmar()).toBe(false);
    expect(c.elegido()?.sku).toBe('70137');
    expect(c.errorFranja()).toBe('sin red');
  });

  it('⛔ «Volver» con un artículo sin agregar lo avisa; el segundo «Volver» lo deja fuera', () => {
    const { f, c } = montar();
    const salio: boolean[] = [];
    c.cerrar.subscribe((v) => salio.push(v));
    c.elegir(p70137());
    c.salir();
    f.detectChanges();
    expect(salio).toEqual([]);
    expect(texto(f)).toContain('está arriba sin agregar');
    c.salir();
    expect(salio).toEqual([false]);
  });

  it('la confirmación avisa del artículo que quedó arriba sin agregar', () => {
    const { f, c } = montar({ renglones: [renglon()] });
    c.elegir(p70137());
    c.confirmar.set(true);
    f.detectChanges();
    expect((document.body.textContent || '').replace(/\s+/g, ' ')).toContain('70137 está arriba sin agregar');
  });
});
