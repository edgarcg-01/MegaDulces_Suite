import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import { anaquelesDetenidos, guardarResumenDelCorte, leerResumenDelCorte, resumenDelActa, textoPorPasillo } from './trece-panel.logic';
import type { Estado13 } from '../components/trece-mas-trece.api';

/** `[ICR.FL.SUP]` «¿Dónde meto la mano ahora?»: lo que espera al supervisor va junto, con su botón; lo demás, plegado. */
const ID = '22222222-2222-2222-2222-222222222222';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const estado = (extra: Partial<Estado13> = {}): Estado13 => ({
  folio: { id: ID, folio: 'INV-2026-00042', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: true },
  pausa: null,
  acta: {
    cumple: false,
    condiciones: [
      { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: 'abiertos: TE11' },
      { numero: 2, nombre: 'Recuento terminado o cerrado', medida: true, cumple: false, detalle: '3 por recontar' },
      { numero: 3, nombre: 'Exactitud del inventario', medida: false, cumple: false, detalle: 'no medida', informativa: true },
    ],
    exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
  },
  veredictos: [],
  tareas: [{ tipo: 'diferencia', pendiente: 3, tomada: 0, hecha: 0, cancelada: 0 }],
  tomadas: [],
  contadores: [{ user_id: 'c1', nombre: 'Ana', termino: null }],
  recontadores: [],
  supervisores: [{ user_id: 'u-sup', nombre: 'Sara' }],
  motor: { al_dia: true, faltan: 0, sobran: 0 },
  inconsistencias: [], no_modelado: [],
  capturas_vs_count_1: { renglones: 10, no_cuadran: [] },
  diferencias: {
    corte: null, puede_cortar: false, no_corta: null, calidad: [],
    prevencion: { total: 0, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 0, sobrante: 0, corte: 0 } },
  },
  ...extra,
} as Estado13);

const rack = (code: string, sin: number | null, tomado = 30) => ({
  aisle_id: code, code, name: null, pass: 1, status: 'taken', walk_sequence: 1, holder: { user_id: 'c1', name: 'Ana' },
  taken_at: null, minutos_tomado: tomado, finished_at: null, released_at: null, release_reason: null, personas: 1,
  productos_capturados: 0, minutos_sin_capturar: sin,
});
const tablero = (racks: object[]) => ({
  folio: 'INV-2026-00042', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false,
  racks, resumen: { libres: 0, tomados: racks.length, terminados: 9 },
});

describe('[ICR.FL.SUP] «Atiende ahora» en el panel del recuento de diferencias', () => {
  let http: HttpTestingController;
  const montar = async (e: Estado13, b: object | null) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryTreceComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: ID }), queryParamMap: convertToParamMap({}) } } },
        { provide: AuthService, useValue: { user: signal({ sub: 'u-sup', username: 'sara', permissions: { COMMERCIAL_INVENTORY_SUPERVISAR: true } }) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryTreceComponent);
    f.detectChanges();
    for (const r of http.match((q) => q.url.includes(`/counts/${ID}/trece/estado`))) r.flush(e);
    for (const r of http.match((q) => q.url.includes('/rack/board'))) { if (b) r.flush(b); else r.flush({ message: 'x' }, { status: 500, statusText: 'x' }); }
    for (const r of http.match((q) => q.url.includes(`/counts/${ID}/assignments`))) r.flush([]);
    f.detectChanges();
    return f;
  };
  const plano = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const atiende = (f: { nativeElement: HTMLElement }) => f.nativeElement.querySelector('.t13-atiende');
  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); });

  it('junta el anaquel detenido, la tarea vieja y el recuento sin quién, cada uno con su botón', async () => {
    const f = await montar(estado({
      tomadas: [{ tarea_id: 't1', tipo: 'diferencia', user_id: 'r1', nombre: 'Rosa', desde: hace(40) }] as Estado13['tomadas'],
    }), tablero([rack('TE11', 14), rack('TE12', 3)]));
    const t = plano(atiende(f));
    expect(t).toContain('Atiende ahora · 2');
    expect(t).toContain('TE11 · Ana');
    expect(t).toContain('última captura hace 14 min');
    expect(t).toContain('Soltar anaquel');
    expect(t).toContain('Rosa');
    expect(t).toContain('Soltar tarea');
    expect(t, 'un anaquel que avanza no espera a nadie').not.toContain('TE12');
  });

  it('sin nada detenido lo dice, y no pinta ceros', async () => {
    const f = await montar(estado(), tablero([rack('TE12', 3)]));
    expect(plano(atiende(f))).toBe('Atiende ahora Nada que atender: todo avanza solo.');
    expect(f.nativeElement.querySelector('app-metric-strip')).toBeNull();
  });

  it('⛔ si el tablero no se pudo leer, no afirma que todo avanza', async () => {
    const f = await montar(estado(), null);
    const t = plano(atiende(f));
    expect(t).toContain('No se pudo leer el tablero');
    expect(t).not.toContain('todo avanza solo');
  });

  it('el acta, las personas y los anaqueles quedan plegados, con su resumen a la vista', async () => {
    const f = await montar(estado(), tablero([rack('TE12', 3)]));
    const pleg = [...f.nativeElement.querySelectorAll('details.t13-pleg')] as HTMLDetailsElement[];
    expect(pleg.every((d) => !d.open)).toBe(true);
    const res = pleg.map((d) => plano(d.querySelector('summary')));
    expect(res).toEqual(['Recuentos por hacer · 3', 'El acta · faltan 2 de 2', 'Personas · 1', 'Anaqueles · 9 cerrados']);
  });

  it('fuera del flujo de diferencias el panel sigue abierto y sin «Atiende ahora»', async () => {
    const f = await montar(estado({ diferencias: null } as Partial<Estado13>), tablero([rack('TE11', 14)]));
    expect(atiende(f)).toBeNull();
    const pleg = [...f.nativeElement.querySelectorAll('details.t13-pleg')] as HTMLDetailsElement[];
    expect(pleg.length).toBe(3);
    expect(pleg.every((d) => d.open)).toBe(true);
  });
});

describe('[ICR.FL.SUP] reglas puras', () => {
  const a = (sin: number | null, tomado: number | null) => ({ minutos_sin_capturar: sin, minutos_tomado: tomado });
  it('detenido = más de 10 minutos sin capturar; sin capturas, desde que se tomó; sin horas, no se afirma', () => {
    expect(anaquelesDetenidos([a(10, 60), a(11, 60), a(null, 25), a(null, null)])).toEqual([a(null, 25), a(11, 60)]);
  });
  it('el acta en una línea no cuenta lo informativo', () => {
    const acta = estado().acta;
    expect(resumenDelActa(acta, false)).toBe('faltan 2 de 2');
    expect(resumenDelActa({ ...acta, cumple: true }, false)).toBe('lista para firmar');
    expect(resumenDelActa(acta, true)).toBe('firmada');
  });
  it('la gente por pasillo cuenta personas, no anaqueles, y no adivina un código con otra forma', () => {
    const t = (code: string, u: string | null) => ({ code, holder: u ? { user_id: u } : null });
    expect(textoPorPasillo([t('TB02', 'a'), t('TA01', 'b'), t('TA05', 'c'), t('TA06', 'c'), t('BODEGA-3', 'd'), t('TC01', null)]))
      .toBe('TA: 2 · otros: 1 · TB: 1');
    expect(textoPorPasillo([t('TC01', null)])).toBeNull();
  });
  it('lo que dijo el corte sigue ahí al volver a entrar, y es de su folio', () => {
    localStorage.clear();
    guardarResumenDelCorte('f1', '12 productos cambiaron');
    expect(leerResumenDelCorte('f1')).toBe('12 productos cambiaron');
    expect(leerResumenDelCorte('f2')).toBeNull();
    localStorage.clear();
  });
});
