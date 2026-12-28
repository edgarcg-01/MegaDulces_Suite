import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import type { Estado13, PorRevisar13 } from '../components/trece-mas-trece.api';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';
import { antesDeQueSeVayan } from './trece-panel.logic';

/** `[ICR.8E.15]` `[ICR.8E.23]` Lo que el supervisor mira antes de que la gente se vaya, y lo que aparta. */
const ID = '22222222-2222-2222-2222-222222222222';
const REVISAR: PorRevisar13 = {
  listo: true, anaqueles_sin_tomar: 0,
  marcas: [{ marca: 'Marca Uno', esperados: 12, faltan: 12, completa: true }, { marca: 'Marca Dos', esperados: 19, faltan: 18, completa: false }],
  iguales: [{ a: 'BB01', b: 'BB02', productos: 12 }],
  apartados: [],
};
const estado = (status: string, por_revisar: PorRevisar13 | null | undefined): Estado13 => ({
  folio: { id: ID, folio: 'INV-2026-00042', status, sucursal: 'La Piedad Abastos', es_prueba: true },
  pausa: null,
  acta: { cumple: false, condiciones: [], exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } } },
  veredictos: [], tareas: [], tomadas: [], contadores: [], recontadores: [],
  supervisores: [{ user_id: 'u-sup', nombre: 'Sara' }],
  motor: { al_dia: true, faltan: 0, sobran: 0 }, inconsistencias: [], no_modelado: [], capturas_vs_count_1: { renglones: 10, no_cuadran: [] },
  diferencias: { corte: null, puede_cortar: false, no_corta: null, calidad: [], prevencion: { total: 0, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 0, sobrante: 0, corte: 0 } } },
  ...(por_revisar === undefined ? {} : { por_revisar }),
} as Estado13);

describe('[ICR.8E.15] [ICR.8E.23] antes de que se vayan', () => {
  let http: HttpTestingController;
  const contestar = (f: { detectChanges: () => void }, e: Estado13) => {
    for (const r of http.match((q) => q.url.includes(`/counts/${ID}/trece/estado`))) r.flush(e);
    for (const r of http.match((q) => q.url.includes('/rack/board'))) r.flush({ folio: 'INV-2026-00042', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: [], resumen: { libres: 0, tomados: 0, terminados: 9 } });
    for (const r of http.match((q) => q.url.includes(`/counts/${ID}/assignments`))) r.flush([]);
    f.detectChanges();
  };
  const montar = async (e: Estado13) => {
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
    contestar(f, e);
    return f;
  };
  type F = Awaited<ReturnType<typeof montar>>;
  const plano = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const q = (f: F, s: string) => (f.nativeElement as HTMLElement).querySelector(s);
  const boton = (f: F, etiqueta: string) => ([...(q(f, '.t13-apartar') as HTMLElement).querySelectorAll('button')] as HTMLButtonElement[]).find((b) => (b.textContent ?? '').trim() === etiqueta)!;
  const escribir = async (f: F, s: string, v: string) => {
    await f.whenStable();
    const i = q(f, s) as HTMLInputElement;
    i.value = v;
    i.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); });

  it('dice los anaqueles iguales y las marcas que faltan, y ya no afirma «Nada que atender»', async () => {
    const f = await montar(estado('counting', REVISAR));
    const t = plano(q(f, '.t13-antes'));
    expect(t).toContain('Antes de que se vayan · 3');
    expect(t).toContain('BB01 y BB02: salieron iguales: 12 productos con la misma cantidad.');
    expect(t).toContain('Marca Uno: no apareció ninguno de sus 12 productos.');
    expect(t).toContain('Marca Dos: faltan 18 de sus 19 productos.');
    expect(plano(q(f, '.t13-atiende'))).toContain('Sólo lo de abajo.');
  });

  it('CONTROL: sin nada que revisar no hay sección; con un servidor anterior tampoco se ofrece apartar', async () => {
    const f = await montar(estado('counting', { ...REVISAR, marcas: [], iguales: [] }));
    expect(q(f, '.t13-antes')).toBeNull();
    expect(plano(q(f, '.t13-atiende'))).toContain('Nada que atender');
    expect(q(f, '.t13-apartar')).not.toBeNull();
    TestBed.resetTestingModule();
    const g = await montar(estado('counting', undefined));
    expect(q(g, '.t13-apartar')).toBeNull();
    expect(antesDeQueSeVayan(undefined)).toEqual([]);
  });

  it('aparta con motivo, vuelve a leer, lo muestra y lo regresa', async () => {
    const f = await montar(estado('ready_to_reconcile', { ...REVISAR, marcas: [], iguales: [] }));
    await escribir(f, '#ap-q', 'choco');
    boton(f, 'Buscar').click();
    http.expectOne((r) => r.url.includes(ID) && r.method === 'GET').flush({ productos: [{ product_id: 'p1', nombre: 'Chocolate de prueba', sku: '00123' }] });
    f.detectChanges();
    boton(f, 'Elegir').click();
    f.detectChanges();
    expect(boton(f, 'Apartar').disabled, 'sin motivo no se aparta').toBe(true);
    await escribir(f, '#ap-motivo', 'está en dos anaqueles');
    boton(f, 'Apartar').click();
    const r = http.expectOne((x) => x.url.endsWith(`/counts/${ID}/trece/apartar`));
    expect(r.request.body).toEqual({ product_id: 'p1', motivo: 'está en dos anaqueles' });
    const ap = { product_id: 'p1', producto: 'Chocolate de prueba', sku: '00123', motivo: 'está en dos anaqueles', por: 'Sara', en: '2026-12-28T00:00:00.000Z' };
    r.flush([ap]);
    contestar(f, estado('ready_to_reconcile', { ...REVISAR, marcas: [], iguales: [], apartados: [ap] }));
    expect(plano(q(f, '.t13-apartar'))).toContain('Apartar un producto dudoso · 1');
    expect(plano(q(f, '.t13-apartar'))).toContain('está en dos anaqueles · Sara');
    boton(f, 'Regresar').click();
    const s = http.expectOne((x) => x.url.endsWith(`/counts/${ID}/trece/apartar`));
    expect(s.request.body).toEqual({ product_id: 'p1', quitar: true });
    s.flush({ message: 'El folio ya está cerrado: lo dudoso se revisa en Seguimiento.' }, { status: 409, statusText: 'Conflict' });
    f.detectChanges();
    expect(plano(q(f, '.t13-apartar'))).toContain('El folio ya está cerrado');
  });
});
