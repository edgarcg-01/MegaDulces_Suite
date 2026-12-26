import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import type { Estado13, Prevencion13 } from '../components/trece-mas-trece.api';


/**
 * ⭐ `[ICR.RD7]` Pasa a Prevención se abre a sus productos: nombre, SKU y lugar; las cantidades, sólo cuando el servidor
 * las manda (recuento cerrado y nadie contando). Mismo arnés que el spec del recuento de diferencias del panel.
 */
const ID = '22222222-2222-2222-2222-222222222222';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function estado(extra: Partial<Estado13> = {}): Estado13 {
  return {
    folio: { id: ID, folio: 'INV-2026-00042', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: true },
    pausa: null,
    acta: {
      cumple: false,
      condiciones: [
        { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: true, detalle: 'todos cerrados' },
        { numero: 2, nombre: 'Recuentos, búsquedas y terceros conteos resueltos', medida: true, cumple: false, detalle: '3 recuentos de producto por hacer, 0 productos en espera' },
        { numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %', medida: false, cumple: false, detalle: 'sin muestra revisada: no medida' },
        { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: true, cumple: true, detalle: '0 recuentos de escalados pendientes' },
        { numero: 5, nombre: 'Barrido hecho', medida: true, cumple: false, detalle: '0 de 1 barridos hechos' },
      ],
      exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
    },
    veredictos: [{ user_id: 'c1', nombre: 'Ana', ronda: 1, errores: 0, veredicto: 'aprobado' }],
    tareas: [
      { tipo: 'tercer_conteo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
      { tipo: 'dirigido', pendiente: 0, tomada: 2, hecha: 5, cancelada: 0 },
      { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
    ],
    tomadas: [
      { tarea_id: 't-vieja', tipo: 'dirigido', user_id: 'r1', nombre: 'Rosa', desde: hace(40) },
      { tarea_id: 't-nueva', tipo: 'dirigido', user_id: 'r2', nombre: 'Raúl', desde: hace(3) },
    ],
    contadores: [{ user_id: 'c1', nombre: 'Ana', termino: hace(60) }, { user_id: 'c2', nombre: 'Beto', termino: null }],
    recontadores: [{ user_id: 'r1', nombre: 'Rosa' }, { user_id: 'r2', nombre: 'Raúl' }],
    supervisores: [{ user_id: 'u-sup', nombre: 'Sara' }],
    motor: { al_dia: true, faltan: 0, sobran: 0 },
    inconsistencias: [],
    no_modelado: [],
    capturas_vs_count_1: { renglones: 10, no_cuadran: [] },
    ...extra,
  };
}

const tablero = {
  folio: 'INV-2026-00042', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false,
  racks: [
    { aisle_id: 'a1', code: 'BR01', name: null, pass: 1, status: 'taken', walk_sequence: 1, holder: { user_id: 'c2', name: 'Beto' }, taken_at: null, minutos_tomado: 30, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 7, ultima_captura: null, minutos_sin_capturar: 12, closed_empty: null },
    { aisle_id: 'a2', code: 'BR02', name: null, pass: 1, status: 'done', walk_sequence: 2, holder: null, taken_at: null, minutos_tomado: null, finished_at: null, released_at: null, release_reason: null, personas: 1, productos_capturados: 4, ultima_captura: null, minutos_sin_capturar: null, closed_empty: false },
  ],
  resumen: { libres: 0, tomados: 1, terminados: 1 },
};

describe('[ICR.RD7] Prevención producto por producto en el panel', () => {
  let http: HttpTestingController;
  const responder = (pedazo: string, cuerpo: object | null, falla?: { status: number; statusText: string }): number => {
    const rs = http.match((req) => req.url.includes(pedazo)) as TestRequest[];
    for (const r of rs) {
      if (falla) r.flush({ message: 'x' }, falla);
      else r.flush(cuerpo);
    }
    return rs.length;
  };
  const montar = async (o: { yo?: string; e?: Estado13; errorEstado?: { status: number; statusText: string }; errorTablero?: boolean; b?: object; asig?: object[]; permisos?: Record<string, boolean> } = {}) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryTreceComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: ID }), queryParamMap: convertToParamMap({}) } } },
        { provide: AuthService, useValue: { user: signal({ sub: o.yo ?? 'u-sup', username: 'sara', permissions: { COMMERCIAL_INVENTORY_SUPERVISAR: true, ...(o.permisos ?? {}) } }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryTreceComponent);
    f.detectChanges();
    responder(`/counts/${ID}/trece/estado`, o.e ?? estado(), o.errorEstado);
    responder('/rack/board', o.b ?? tablero, o.errorTablero ? { status: 500, statusText: 'Server Error' } : undefined);
    // [ICR.PB.2] El panel también lee la reserva de bodega; sin contestarla, verify() tumba la suite entera.
    responder(`/counts/${ID}/assignments`, o.asig ?? []);
    f.detectChanges();
    return f;
  };
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: { nativeElement: HTMLElement }, etiqueta: string): HTMLButtonElement | undefined =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === etiqueta) as HTMLButtonElement | undefined;

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });


  const cerrado = (): Estado13 => estado({
    tareas: [{ tipo: 'diferencia', pendiente: 0, tomada: 0, hecha: 41, cancelada: 3 }],
    tomadas: [],
    diferencias: {
      corte: { en: hace(10), user_id: 'u-sup', nombre: 'Sara' }, puede_cortar: false, no_corta: null,
      prevencion: { total: 3, por_motivo: { reconteo_no_cuadra: 2, no_se_encontro: 1, sobrante: 0, corte: 0 } },
      calidad: [],
    },
  });
  const conCantidades: Prevencion13 = {
    cantidades: true,
    productos: [
      { item_id: 'i1', motivo: 'reconteo_no_cuadra', producto: 'Gomita enchilada de mango', sku: '30555', lugares: ['TE07 · nivel 5'], unidad: 'PAQ', contado: 12, recontado: 7, kepler: 10, tal_cual: null },
      { item_id: 'i2', motivo: 'reconteo_no_cuadra', producto: 'Chicle menta bote', sku: '20871', lugares: ['BB02 · nivel 1'], unidad: 'PZA', contado: 4, recontado: null, kepler: 6, tal_cual: [{ cantidad: 5, unidad: 'CJA' }] },
      { item_id: 'i3', motivo: 'no_se_encontro', producto: 'Polvera mini', sku: '31542', lugares: [], unidad: 'PZA', contado: 0, recontado: null, kepler: 3, tal_cual: null },
    ],
  };
  const abrir = (f: { nativeElement: HTMLElement; detectChanges: () => void }, motivo: string): void => {
    const b = [...f.nativeElement.querySelectorAll('button.t13-prev-btn')].find((x) => (x.textContent ?? '').includes(motivo)) as HTMLButtonElement;
    b.click();
    f.detectChanges();
  };

  it('cada motivo se abre a sus productos, con SKU, lugar y lo contado contra Kepler en su unidad', async () => {
    const f = await montar({ e: cerrado() });
    expect(texto(f)).not.toContain('Gomita');
    abrir(f, 'El recuento tampoco cuadró');
    expect(responder(`/counts/${ID}/trece/prevencion`, conCantidades)).toBe(1);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Gomita enchilada de mango');
    expect(t).toContain('SKU 30555 · TE07 · nivel 5');
    expect(t).toContain('Contó 12 · recontó 7 · Kepler 10 paquetes');
    // Lo recontado en otra unidad: cada número con la suya.
    expect(t).toContain('Contó 4 piezas · recontó 5 cajas · Kepler 6 piezas');
    // Sólo los del motivo abierto.
    expect(t).not.toContain('Polvera mini');
    expect(t).not.toContain('Las cantidades se ven');
  });

  it('sin cantidades del servidor, sólo nombre, SKU y lugar, y lo dice', async () => {
    const f = await montar({ e: cerrado() });
    abrir(f, 'Kepler lo tiene y nadie lo encontró');
    responder(`/counts/${ID}/trece/prevencion`, { cantidades: false, productos: conCantidades.productos.map((p) => ({ ...p, unidad: null, contado: null, recontado: null, kepler: null, tal_cual: null })) });
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Polvera mini');
    expect(t).toContain('SKU 31542 · nadie lo anotó');
    expect(t).not.toContain('Contó');
    expect(t).toContain('Las cantidades se ven cuando se cierra el recuento y nadie está contando.');
  });

  it('si no se pudieron cargar, lo dice y deja reintentar', async () => {
    const f = await montar({ e: cerrado() });
    abrir(f, 'El recuento tampoco cuadró');
    responder(`/counts/${ID}/trece/prevencion`, null, { status: 500, statusText: 'Server Error' });
    f.detectChanges();
    expect(texto(f)).toContain('No se pudieron cargar los productos.');
    boton(f, 'Reintentar')!.click();
    expect(responder(`/counts/${ID}/trece/prevencion`, conCantidades)).toBe(1);
    f.detectChanges();
    expect(texto(f)).toContain('Gomita enchilada de mango');
  });

  it('cerrar el motivo y volver a abrirlo no pide otra vez lo mismo', async () => {
    const f = await montar({ e: cerrado() });
    abrir(f, 'El recuento tampoco cuadró');
    responder(`/counts/${ID}/trece/prevencion`, conCantidades);
    abrir(f, 'El recuento tampoco cuadró');
    abrir(f, 'El recuento tampoco cuadró');
    expect(responder(`/counts/${ID}/trece/prevencion`, conCantidades)).toBe(0);
    expect(texto(f)).toContain('Gomita enchilada de mango');
  });
});
