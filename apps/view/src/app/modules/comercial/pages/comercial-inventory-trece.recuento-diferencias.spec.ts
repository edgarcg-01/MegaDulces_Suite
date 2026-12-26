import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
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

describe('[ICR.RD.M8-10] recuento de diferencias en el panel', () => {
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


  const conDiferencias = (): Estado13 => estado({
    tareas: [{ tipo: 'diferencia', pendiente: 13, tomada: 1, hecha: 41, cancelada: 0 }],
    tomadas: [{ tarea_id: 'd1', tipo: 'diferencia', user_id: 'r1', nombre: 'Rosa', desde: hace(2) }],
    contadores: [{ user_id: 'c1', nombre: 'Ana', termino: hace(60) }, { user_id: 'c2', nombre: 'Beto', termino: hace(50) }],
    diferencias: {
      corte: null, puede_cortar: true, no_corta: null,
      prevencion: { total: 0, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 0, sobrante: 0, corte: 0 } },
      calidad: [
        { user_id: 'c1', nombre: 'Ana', revisados: 5, aciertos: 4 },
        { user_id: 'c2', nombre: 'Beto', revisados: 6, aciertos: 3 },
      ],
    },
  });

  it('dice cuánto avanzó el recuento, por ubicación, y quién está recontando', async () => {
    const f = await montar({ e: conDiferencias() });
    expect(texto(f)).toContain('Recuento: 41 recontadas · Rosa está recontando una');
    expect(texto(f)).not.toContain('14 por recontar');
  });

  it('la confirmación de cerrar dice cuántas pasan a Prevención y que lo de Rosa también pasa', async () => {
    const f = await montar({ e: conDiferencias() });
    boton(f, 'Cerrar recuento')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('14 ubicaciones sin recontar pasan a Prevención y se quedan como dice Kepler. Rosa está recontando una ahora: también pasa. No se deshace.');
    expect(boton(f, 'Cerrar el recuento')).toBeTruthy();
  });

  it('la calidad más baja se señala una vez, junto a esa persona', async () => {
    const f = await montar({ e: conDiferencias() });
    const t = texto(f);
    expect(t).toContain('Recuento: coincidió en 3 de 6 ubicaciones · la más baja');
    expect(t.split('la más baja').length - 1).toBe(1);
  });

  it('fuera del flujo de diferencias no aparece el avance', async () => {
    const f = await montar();
    expect(texto(f)).not.toContain('recontadas');
  });
});
