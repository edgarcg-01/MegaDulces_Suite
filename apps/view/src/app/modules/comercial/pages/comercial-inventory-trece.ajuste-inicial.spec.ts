import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { avisoDelAjusteInicial, parteEnPalabras } from './ajuste-inicial.logic';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import type { Cierre13, Estado13 } from '../components/trece-mas-trece.api';


/**
 * ⭐ `[ICR.8E.33]` El ajuste inicial y el cierre parcial en el panel (Edgar, 2026-12-27). Mismo arnés que el spec de
 * Prevención del panel.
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

describe('[ICR.8E.33] ajuste inicial, y lo demás pasa a Prevención', () => {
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


  const cerrado = (cierre: NonNullable<Estado13['cierre']>, status = 'ready_to_reconcile'): Estado13 => estado({
    folio: { id: ID, folio: 'INV-2026-00042', status, sucursal: '8 Esquinas', es_prueba: false },
    firma: { firmada: true, firmado_por: 'Edgar', firmado_en: hace(5), como: 'capitan', puede_firmar: false, motivo: null, capitan: 'Edgar', puede_firmar_con_salvedades: false, con_salvedades: false, salvedades: null },
    cierre,
    tareas: [{ tipo: 'diferencia', pendiente: 0, tomada: 0, hecha: 41, cancelada: 3 }],
    tomadas: [],
    diferencias: {
      corte: { en: hace(10), user_id: 'u-sup', nombre: 'Sara' }, puede_cortar: false, no_corta: null,
      prevencion: { total: 3, por_motivo: { reconteo_no_cuadra: 2, no_se_encontro: 1, sobrante: 0, corte: 0 } },
      calidad: [],
    },
  });
  const porCerrar = { cerrado: false, puede_cerrar: true, motivo: null };
  const SIM: Cierre13 = {
    folio: 'INV-2026-00042', status: 'ready_to_reconcile', ajustan: 2007, confirmados: 1100, salvedades: 817, por_clase: { P: 241, I: 1571, E1: 577 },
    neto_sin_iva: -12345.05, sin_costo: 150, terceros_releidos: { con_bodega: 0, tal_cual: 0, ambiguos: 0 }, modo: 'inicial', simulado: true,
    inicial: { a_prevencion: 241, a_prevencion_sin_iva: 45678.44, parte: 2 / 3, parte_de: 'decision', a_cero: 993 },
  };
  const pedidos = () => http.match((r) => r.url.endsWith(`/counts/${ID}/trece/cerrar`));
  const abrir = (f: { nativeElement: HTMLElement; detectChanges(): void }) => {
    boton(f, 'Ajuste inicial')!.click();
    f.detectChanges();
    const rs = pedidos();
    expect(rs.map((r) => r.request.body)).toEqual([{ modo: 'inicial', simular: true }]);
    return rs[0];
  };

  it('dice qué va a Prevención y qué se ajusta antes de confirmar, y con doble toque manda UN cierre', async () => {
    const f = await montar({ e: cerrado(porCerrar) });
    expect(texto(f)).toContain('Sin confirmar · 3 productos');
    expect(boton(f, 'Cerrar con ajuste')).toBeUndefined();
    const sim = abrir(f);
    expect(boton(f, 'Hacer el ajuste inicial')!.disabled).toBe(true); // sin la cuenta no se confirma
    sim.flush(SIM);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Ajuste inicial, y lo demás pasa a Prevención');
    expect(t).toContain('Pasan a Prevención 241 productos: los que más dinero mueven, que juntan dos tercios de la diferencia sin confirmar ($45,678 a costo, sin IVA), y los que no se pudieron medir.');
    expect(t).toContain('Se ajustan 2,007 productos: -$12,345 a costo, sin IVA (150 productos sin costo no suman).');
    expect(t).toContain('De ésos, 993 productos se van a cero: no se encontró ninguna pieza.');
    expect(t).toContain('Se quedan como Kepler 577 productos en negativo que nadie contó.');
    expect(t).toContain('El cierre es parcial: el inventario se finaliza cuando Prevención termina.');
    const si = boton(f, 'Hacer el ajuste inicial')!;
    si.click();
    si.click();
    const rs = pedidos();
    expect(rs.map((r) => r.request.body)).toEqual([{ modo: 'inicial' }]);
    rs[0].flush({ ...SIM, status: 'reconciled', simulado: false, seguimiento: { estado: 'sembrada' } });
    responder('/trece/estado', cerrado({ cerrado: true, puede_cerrar: false, motivo: null, etapa: { etapa: 'parcial', abierta: true, total: 241, contados: 0, sin_rectificar: 0, vence: '2027-01-04T05:59:59.000Z' } }, 'reconciled'));
    responder('/rack/board', tablero);
    responder('/assignments', []);
    f.detectChanges();
    const d = texto(f);
    expect(d).toContain('Cierre parcial. Prevención lleva 0 de 241 productos; tiene hasta el 3 de enero.');
    expect(d).toContain('8 Esquinas · cierre parcial');
    expect(d).not.toContain('Folio cerrado.');
    expect(d).not.toContain('Sin confirmar ·'); // la lista ya vive en Seguimiento
  });

  it('⛔ si no se puede calcular, dice por qué y no deja confirmar', async () => {
    const f = await montar({ e: cerrado(porCerrar) });
    abrir(f).flush({ code: 'CIERRE_VENTA_NO_MEDIDA', message: 'No se sabe qué se vendió después del corte: no han llegado tickets de la tienda posteriores al corte. Inténtalo cuando la tienda haya vendido.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    expect(texto(f)).toContain('Inténtalo cuando la tienda haya vendido.');
    expect(boton(f, 'Hacer el ajuste inicial')!.disabled).toBe(true);
  });

  it('⛔ sólo dice «finalizado» si Prevención terminó; con el plazo vencido, no', async () => {
    const con = (etapa: 'finalizado' | 'vencido', contados: number, sin_rectificar = 0) =>
      cerrado({ cerrado: true, puede_cerrar: false, motivo: null, etapa: { etapa, abierta: etapa === 'vencido', total: 241, contados, sin_rectificar, vence: null } }, 'reconciled');
    const a = await montar({ e: con('finalizado', 241, 2) });
    expect(texto(a)).toContain('Inventario finalizado. Prevención terminó. Falta rectificar 2 productos.');
    TestBed.resetTestingModule();
    const b = await montar({ e: con('vencido', 0) });
    expect(texto(b)).toContain('Cierre parcial. Venció el plazo de Prevención y lleva 0 de 241 productos.');
    expect(texto(b)).not.toContain('finalizado.');
  });
});

describe('[ICR.8E.33] el aviso al cerrar', () => {
  it('si la lista de Prevención no se creó, lo dice en vez de celebrar', () => {
    const r = { ajustan: 5, inicial: { a_prevencion: 2 }, seguimiento: { estado: 'sin_sembrar', motivo: 'Dirección no ha contestado' } } as unknown as Cierre13;
    expect(avisoDelAjusteInicial(r)).toMatchObject({ severity: 'warn', detail: 'No se creó la lista: Dirección no ha contestado.' });
    expect(parteEnPalabras(0.5)).toBe('50 %');
  });
});
