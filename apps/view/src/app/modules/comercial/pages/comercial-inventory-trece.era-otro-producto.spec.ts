import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import { PRODUCTOS_A_LA_VISTA } from './reconteo-diferencias.logic';
import type { Estado13 } from '../components/trece-mas-trece.api';


/**
 * `[ICR.RD.M8]` `[ICR.RD.M9]` `[ICR.RD.M10]` El recuento de diferencias en el panel del supervisor: cuánto avanzó, la
 * confirmación de cerrarlo con su cifra, y la calidad más baja señalada. Mismo arnés que el spec del panel.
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

describe('[ICR.8E.19] «Era otro producto» en el panel', () => {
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


  const corregido = (n: number) => ({
    tarea_id: 'd' + n, lugar: 'TE04' + n, antes: { sku: '750' + n, producto: 'Chocolate ' + n }, despues: { sku: '760' + n, producto: 'Paleta ' + n }, por: 'Rosa', en: hace(60 - n),
  });

  it('dice dónde, qué decía, qué es y quién lo corrigió; lo último, primero', async () => {
    const f = await montar({ e: estado({ corregidos: [corregido(1), corregido(2)] }) });
    const sec = f.nativeElement.querySelector('[aria-labelledby="t13-corr"]') as HTMLElement;
    expect((sec.textContent ?? '').replace(/\s+/g, ' ')).toContain('Era otro producto · 2');
    const li = [...sec.querySelectorAll('li')].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(li[0]).toContain('TE042 · decía Chocolate 2, es Paleta 2');
    expect(li[0]).toContain('Rosa');
    expect(li[1]).toContain('TE041');
  });

  it('con muchos se ven los primeros y el resto a un toque: el total es el de la lista', async () => {
    const muchos = Array.from({ length: PRODUCTOS_A_LA_VISTA + 3 }, (_, n) => corregido(n));
    const f = await montar({ e: estado({ corregidos: muchos }) });
    const n = () => f.nativeElement.querySelectorAll('[aria-labelledby="t13-corr"] li').length;
    expect(n()).toBe(PRODUCTOS_A_LA_VISTA);
    boton(f, 'Ver los ' + muchos.length)!.click();
    f.detectChanges();
    expect(n()).toBe(muchos.length);
  });

  it('sin correcciones, o con un servidor anterior, no aparece', async () => {
    const f = await montar({ e: estado() });
    expect(f.nativeElement.querySelector('[aria-labelledby="t13-corr"]')).toBeNull();
    expect(texto(f)).not.toContain('Era otro producto');
  });
});
