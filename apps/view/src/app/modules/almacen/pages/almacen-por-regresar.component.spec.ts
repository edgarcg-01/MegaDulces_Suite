import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import type { Devolucion, DevolucionCerrarResponse, DevolucionPorRegresar, DevolucionPorRegresarResponse, DevolucionRenglon } from '@megadulces/contracts';
import { AlmacenPorRegresarComponent } from './almacen-por-regresar.component';
import { DevolucionService } from '../devolucion.service';
import {
  cuando,
  notaValida,
  ordenarPorRegresar,
  piezasEnPiso,
  textoAvance,
  textoCantidad,
  textoCierre,
  textoLugar,
} from './almacen-por-regresar.util';

/**
 * `[GP.16]` «Por regresar»: los textos que arma la pantalla y su comportamiento — los cinco estados, abrir una
 * devolución, resolver renglón por renglón (el faltante pide nota), confirmar etiquetas y cierre, y que el botón
 * de cerrar obedezca a `puede_cerrar` del servidor (la pantalla no decide).
 */

const SIN_PISO = { ola: null, carretas: [], checado: null, posiciones: [], unidad: null };

function pend(over: Partial<DevolucionPorRegresar> = {}): DevolucionPorRegresar {
  return {
    order_id: 'o1', order_code: 'UD4001-0000101', kepler_sucursal: '01', kepler_serie: 4001, kepler_folio: '0000101',
    destino: 'Abarrotes de prueba', desde: '2026-12-14T15:00:00.000Z',
    en_piso: { ...SIN_PISO, ola: { id: 'w1', code: 'OL-7', status: 'surtida' }, carretas: ['C08'], checado: { id: 'k1', status: 'checado', bultos: 2, por: 'Checador' }, posiciones: ['E05'] },
    bloqueo: null, bloqueo_texto: null, ...over,
  };
}

function ren(over: Partial<DevolucionRenglon> = {}): DevolucionRenglon {
  return {
    id: 'l1', product_id: 'p1', sku: 'GPA', producto: 'Paleta de prueba', cantidad: 24, unidad: 'PZA', lugar: 'BA01',
    origen: 'checado', resultado: null, nota: null, resuelto_por: null, resuelto_at: null, ...over,
  };
}

function dev(over: Partial<Devolucion> = {}): Devolucion {
  return {
    id: 'd1', warehouse_id: 'w-01', order_id: 'o1', order_code: 'UD4001-0000101', destino: 'Abarrotes de prueba', status: 'abierta',
    abierta_por: 'Embarques', abierta_at: '2026-12-14T16:00:00.000Z', en_piso: pend().en_piso,
    renglones: [ren(), ren({ id: 'l2', product_id: 'p2', sku: 'GPB', producto: 'Chicle de prueba', cantidad: 6, lugar: 'BB02' })],
    etiquetas: [{ etiqueta: '1/2', codigo: 'c1', posicion: 'E05' }, { etiqueta: '2/2', codigo: 'c2', posicion: null }],
    etiquetas_retiradas_por: null, etiquetas_retiradas_at: null, cerrada_por: null, cerrada_at: null,
    puede_cerrar: false, faltan: ['Faltan regresar 2 productos: GPA, GPB', 'Falta retirar las 2 etiquetas de los bultos.'], ...over,
  };
}

function resp(over: Partial<DevolucionPorRegresarResponse> = {}): DevolucionPorRegresarResponse {
  return {
    warehouse: { id: 'w-01', code: '01', nombre: 'Sucursal de prueba' }, dias: 14, kepler_al: new Date().toISOString(),
    pendientes: [pend()], abiertas: [], cerradas_hoy: [], ...over,
  };
}

describe('[GP.16] lo que la pantalla pone en palabras', () => {
  it('lo que hay en el piso, pieza por pieza', () => {
    expect(piezasEnPiso(pend().en_piso)).toEqual(['Ola OL-7 · surtida', 'Carreta C08', 'Checado · 2 bultos', 'Posición E05']);
    expect(piezasEnPiso({ ...SIN_PISO, unidad: { load_id: 'L', etiqueta: '12 · ABC', arriba: 1 } })).toEqual(['En la unidad 12 · ABC · 1 bulto arriba']);
    expect(piezasEnPiso({ ...SIN_PISO, unidad: { load_id: 'L', etiqueta: '12 · ABC', arriba: 0 } })).toEqual(['Asignado a la unidad 12 · ABC']);
    expect(piezasEnPiso(SIN_PISO)).toEqual([]);
  });

  it('el más viejo arriba; sin fecha, al final', () => {
    const l = [pend({ order_code: 'B', desde: '2026-12-14T10:00:00Z' }), pend({ order_code: 'C', desde: null }), pend({ order_code: 'A', desde: '2026-12-13T10:00:00Z' })];
    expect(ordenarPorRegresar(l).map((p) => p.order_code)).toEqual(['A', 'B', 'C']);
  });

  it('⭐ la cantidad que no se sabe dice «Sin dato», nunca 0', () => {
    expect(textoCantidad({ cantidad: null, unidad: 'PZA' })).toBe('Sin dato');
    expect(textoCantidad({ cantidad: 0, unidad: 'PZA' })).toBe('0 PZA');
    expect(textoCantidad({ cantidad: 1234.5, unidad: 'CJ' })).toBe('1,234.5 CJ');
    expect(textoLugar({ lugar: null })).toContain('Sin lugar registrado');
  });

  it('avance, nota y cierre', () => {
    expect(textoAvance(dev())).toBe('Faltan 2 de 2 productos');
    expect(textoAvance(dev({ renglones: [ren({ resultado: 'regresado' }), ren({ id: 'l2' })] }))).toBe('Falta 1 de 2 productos');
    expect(textoAvance(dev({ renglones: [ren({ resultado: 'faltante' })] }))).toBe('El producto está resuelto');
    expect(textoAvance(dev({ renglones: [] }))).toBe('No hay productos que regresar');
    expect(notaValida('  ab ')).toBe(false);
    expect(notaValida('roto')).toBe(true);
    expect(notaValida(null)).toBe(false);
    expect(textoCierre({ devolucion: dev(), carretas_liberadas: ['C08'], posiciones_liberadas: 1, bajado_de: '12 · ABC' }))
      .toBe('UD4001-0000101 quedó regresado. Quedaron libres la carreta C08 y 1 lugar en posición. Se bajó de la unidad 12 · ABC.');
    expect(textoCierre({ devolucion: dev(), carretas_liberadas: [], posiciones_liberadas: 0, bajado_de: null })).toBe('UD4001-0000101 quedó regresado.');
  });

  it('la hora es de México: de hoy sólo la hora, de otro día con fecha; sin fecha dice «Sin dato»', () => {
    expect(cuando('2026-12-14T16:05:00.000Z', '2026-12-14')).toBe('10:05');
    expect(cuando('2026-12-12T16:05:00.000Z', '2026-12-14')).toMatch(/^12 dic 10:05$/);
    expect(cuando(null, '2026-12-14')).toBe('Sin dato');
  });
});

describe('[GP.16] la pantalla', () => {
  let fix: ComponentFixture<AlmacenPorRegresarComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = (): string => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();
  const boton = (label: string): HTMLButtonElement | undefined =>
    [...document.body.querySelectorAll('button')].find((b) => b.textContent?.replace(/\s+/g, ' ').trim() === label) as HTMLButtonElement | undefined;

  async function montar(over: Record<string, ReturnType<typeof vi.fn>> = {}): Promise<void> {
    api = {
      almacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Sucursal de prueba' }])),
      porRegresar: vi.fn(() => of(resp())),
      abrir: vi.fn(() => of(dev())),
      detalle: vi.fn(() => of(dev())),
      resolver: vi.fn((_id: string, lineId: string, b: { resultado: 'regresado' | 'faltante'; nota?: string }) =>
        of(dev({ renglones: [ren({ resultado: lineId === 'l1' ? b.resultado : null, nota: b.nota ?? null, resuelto_por: 'Embarques' }), ren({ id: 'l2', sku: 'GPB' })] }))),
      deshacer: vi.fn(() => of(dev())),
      todoRegresado: vi.fn(() => of(dev({ renglones: [ren({ resultado: 'regresado' }), ren({ id: 'l2', resultado: 'regresado' })] }))),
      etiquetasRetiradas: vi.fn(() => of(dev({ etiquetas_retiradas_at: '2026-12-14T16:10:00.000Z', etiquetas_retiradas_por: 'Embarques' }))),
      cerrar: vi.fn(() => of({ devolucion: dev({ status: 'cerrada' }), carretas_liberadas: ['C08'], posiciones_liberadas: 1, bajado_de: null })),
      ...over,
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenPorRegresarComponent],
      providers: [{ provide: DevolucionService, useValue: api }],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenPorRegresarComponent);
    render();
    await fix.whenStable();
    render();
  }

  afterEach(() => { fix?.destroy(); TestBed.resetTestingModule(); });

  it('con una sucursal, pide la lista y muestra el pedido con lo que tiene en el piso y su botón', async () => {
    await montar();
    expect(api['porRegresar']).toHaveBeenCalledWith('w-01');
    expect(texto()).toContain('UD4001-0000101');
    expect(texto()).toContain('Carreta C08');
    expect(texto()).toContain('Checado · 2 bultos');
    expect(boton('Regresar UD4001-0000101')).toBeTruthy();
  });

  it('un pedido bloqueado dice por qué y no ofrece el botón', async () => {
    await montar({ porRegresar: vi.fn(() => of(resp({ pendientes: [pend({ bloqueo: 'ola_en_surtido', bloqueo_texto: 'La ola sigue en surtido: cancélala en la Fila de surtido.' })] }))) });
    expect(texto()).toContain('La ola sigue en surtido');
    expect(boton('Regresar UD4001-0000101')).toBeUndefined();
  });

  it('estado vacío: lo dice, no pinta una lista en blanco', async () => {
    await montar({ porRegresar: vi.fn(() => of(resp({ pendientes: [] }))) });
    expect(texto()).toContain('No hay pedidos cancelados por regresar');
  });

  it('estado error: dice qué no se pudo, no «no hay»', async () => {
    await montar({ porRegresar: vi.fn(() => throwError(() => ({ status: 500 }))) });
    expect(texto()).toContain('No se pudieron cargar los pedidos por regresar');
    expect(texto()).not.toContain('No hay pedidos cancelados por regresar');
  });

  it('estado sin permiso (403): lo dice, no «sin sucursal»', async () => {
    await montar({ almacenes: vi.fn(() => throwError(() => ({ status: 403 }))) });
    expect(texto()).toContain('No tienes permiso para regresar pedidos');
    expect(api['porRegresar']).not.toHaveBeenCalled();
  });

  it('⭐ no medido: sin fecha de Kepler, se declara (puede faltar una cancelación)', async () => {
    await montar({ porRegresar: vi.fn(() => of(resp({ kepler_al: null }))) });
    expect(texto()).toContain('No se pudo medir hasta cuándo llegan los pedidos de Kepler');
  });

  it('⭐ abrir → resolver → el faltante pide nota → etiquetas con confirmación → cerrar obedece a puede_cerrar', async () => {
    await montar();
    boton('Regresar UD4001-0000101')!.click();
    render();
    expect(api['abrir']).toHaveBeenCalledWith('w-01', 'o1');
    expect(texto()).toContain('Regresa a BA01');
    expect(texto()).toContain('Faltan 2 de 2 productos');
    // Cerrar no se puede: lo dice el servidor (puede_cerrar false) y se dice qué falta.
    expect(boton('Cerrar devolución')!.disabled).toBe(true);
    expect(texto()).toContain('Falta retirar las 2 etiquetas de los bultos.');

    // Faltó: sin nota válida no se guarda.
    [...document.body.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Faltó')[0].click();
    render();
    await fix.whenStable();
    render();
    expect(boton('Guardar faltante')!.disabled).toBe(true);
    const input = document.body.querySelector('#pr-nota-l1') as HTMLInputElement;
    input.value = 'no estaba';
    input.dispatchEvent(new Event('input'));
    render();
    await fix.whenStable();
    render();
    expect(boton('Guardar faltante')!.disabled).toBe(false);
    boton('Guardar faltante')!.click();
    render();
    expect(api['resolver']).toHaveBeenCalledWith('d1', 'l1', { resultado: 'faltante', nota: 'no estaba' });
    expect(texto()).toContain('Faltó: no estaba');

    // Etiquetas: pide confirmación antes de mandar.
    boton('Ya quité las etiquetas')!.click();
    render();
    expect(api['etiquetasRetiradas']).not.toHaveBeenCalled();
    boton('Sí, ya las quité')!.click();
    render();
    expect(api['etiquetasRetiradas']).toHaveBeenCalledWith('d1');
  });

  it('⭐ cerrar pide confirmación, manda una sola vez y dice qué se liberó', async () => {
    // El cierre queda pendiente (como en la red real) para que el segundo toque llegue mientras va.
    const respuesta = new Subject<DevolucionCerrarResponse>();
    await montar({ abrir: vi.fn(() => of(dev({ puede_cerrar: true, faltan: [] }))), cerrar: vi.fn(() => respuesta) });
    boton('Regresar UD4001-0000101')!.click();
    render();
    boton('Cerrar devolución')!.click();
    render();
    expect(api['cerrar']).not.toHaveBeenCalled();
    expect(texto()).toContain('No se puede deshacer');
    const si = boton('Sí, cerrar la devolución')!;
    si.click();
    si.click();
    render();
    expect(api['cerrar']).toHaveBeenCalledTimes(1);
    respuesta.next({ devolucion: dev({ status: 'cerrada' }), carretas_liberadas: ['C08'], posiciones_liberadas: 1, bajado_de: null });
    respuesta.complete();
    render();
    expect(texto()).toContain('quedó regresado. Quedaron libres la carreta C08 y 1 lugar en posición.');
    expect(api['porRegresar']).toHaveBeenCalledTimes(3); // al entrar, al abrir y al cerrar
  });

  it('si no se puede abrir (409), dice el motivo del servidor', async () => {
    await montar({ abrir: vi.fn(() => throwError(() => ({ status: 409, error: { message: 'Alguien lo está checando: que lo suelte o lo termine primero.' } }))) });
    boton('Regresar UD4001-0000101')!.click();
    render();
    expect(texto()).toContain('Alguien lo está checando');
  });
});
