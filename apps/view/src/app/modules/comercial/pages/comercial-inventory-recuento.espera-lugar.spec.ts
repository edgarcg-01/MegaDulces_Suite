import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import { esperaLugar, sinTareasEnPalabras } from './recuento-13.logic';

/**
 * `[ICR.RP.1]` Hay recuentos para la persona, pero en anaqueles donde ya no cabe: la pantalla dice que espere (no que
 * terminó) y busca sola cada 15 s hasta que le llega uno.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '33333333-3333-3333-3333-333333333333';
const URL_SIG = `/counts/${F1}/trece/recuento/siguiente`;
const ocupado = (n: number, otros: Record<string, number> = {}) => ({ estado: 'sin_tareas', tarea: null, motivo: 'x', rechazos: { ANAQUEL_OCUPADO: n, ...otros }, racks_open: true });
const conTarea = {
  estado: 'asignada', motivo: null, rechazos: {},
  tarea: {
    tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad', anaquel: { id: 'a', codigo: 'TA01' }, nivel: { id: 'n', codigo: 'TA012' }, donde_se_anoto: [], niveles: [], tomada_desde: null,
    producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Mazapán', unidad: 'PZA' },
  },
};

describe('[ICR.RP.1] las palabras', () => {
  it('dice que espere y que llega solo; nunca que terminó, ni con su código', () => {
    const s = sinTareasEnPalabras(ocupado(3, { RECONTADOR_YA_LO_CONTO: 2 }));
    expect(s.titulo).toBe('Espera: los anaqueles están ocupados');
    expect(s.detalle).toBe('Hay 3 recuentos para ti, pero ahí ya hay gente trabajando.');
    expect(JSON.stringify(s)).not.toMatch(/terminaste|[A-Z]{3,}_/);
    expect(sinTareasEnPalabras(ocupado(1)).detalle).toContain('Hay 1 recuento para ti');
  });
  it('CONTROL: quien sigue contando, o quien no tiene nada, no está esperando lugar', () => {
    expect(esperaLugar({ rechazos: { ANAQUEL_OCUPADO: 1, CONTADOR_SIGUE_CONTANDO: 1 } })).toBe(false);
    expect(esperaLugar({ rechazos: { RECONTADOR_YA_LO_CONTO: 4 } })).toBe(false);
    expect(esperaLugar(null)).toBe(false);
  });
});

describe('[ICR.RP.1] montada', () => {
  let http: HttpTestingController;
  let visible: DocumentVisibilityState = 'visible';
  const montar = async (primera: unknown) => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    vi.useFakeTimers();
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([{ id: F1, folio: 'INV-1', status: 'counting', sucursal: 'Padre Hidalgo', es_prueba: false, papeles: ['recounter'] }]);
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush(primera as never);
    f.detectChanges();
    return f;
  };
  const texto = (f: { nativeElement: HTMLElement }) => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');

  beforeEach(() => {
    visible = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (document as unknown as Record<string, unknown>)['visibilityState'];
    http.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('⭐ busca sola cada 15 s, sin girar, y la tarea llega sin un toque', async () => {
    const f = await montar(ocupado(2));
    expect(texto(f)).toContain('Espera: los anaqueles están ocupados');
    expect(f.nativeElement.querySelector('.rc-listo')?.textContent).toContain('Buscar otra vez');
    vi.advanceTimersByTime(14_000);
    http.expectNone((r) => r.url.endsWith(URL_SIG));
    vi.advanceTimersByTime(1_000);
    f.detectChanges();
    expect(texto(f)).not.toContain('Buscando un recuento');
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush(ocupado(1));
    vi.advanceTimersByTime(15_000);
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush(conTarea);
    f.detectChanges();
    expect(texto(f)).toContain('Mazapán');
    // Con tarea en la mano ya no pregunta.
    vi.advanceTimersByTime(60_000);
    http.expectNone((r) => r.url.endsWith(URL_SIG));
  });

  it('sin señal no se rinde: vuelve a buscar', async () => {
    await montar(ocupado(2));
    vi.advanceTimersByTime(15_000);
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush('x', { status: 503, statusText: 'x' });
    vi.advanceTimersByTime(15_000);
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush(ocupado(2));
  });

  it('⛔ con la pantalla apagada no toma una tarea; al volver, sí busca', async () => {
    await montar(ocupado(2));
    visible = 'hidden';
    vi.advanceTimersByTime(45_000);
    http.expectNone((r) => r.url.endsWith(URL_SIG));
    visible = 'visible';
    vi.advanceTimersByTime(15_000);
    http.expectOne((r) => r.url.endsWith(URL_SIG)).flush(ocupado(2));
  });

  it('CONTROL: quien ya no tiene recuentos no se queda preguntando, y al salir de la pantalla tampoco', async () => {
    const f = await montar({ estado: 'sin_tareas', tarea: null, motivo: 'x', rechazos: { RECONTADOR_YA_LO_CONTO: 4 } });
    vi.advanceTimersByTime(60_000);
    http.expectNone((r) => r.url.endsWith(URL_SIG));
    f.destroy();
    TestBed.resetTestingModule();
    const g = await montar(ocupado(2));
    g.destroy();
    vi.advanceTimersByTime(60_000);
    http.expectNone((r) => r.url.endsWith(URL_SIG));
  });
});
