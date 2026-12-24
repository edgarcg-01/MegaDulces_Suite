import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { AuthService } from '../../../core/services/auth.service';
import { InventorySupervisorPanelComponent } from './inventory-supervisor-panel.component';
import type { CompuertaDelFolio } from './inventory-gate.api';

/**
 * ⭐ `[ICR.R2c]` La bandeja «Pasar a la unidad de Kepler» captura con la misma pieza que Contar y Recontar
 * (`app-cantidad-contada`, ley 9): el número sale de una sola regla —entero, salvo en kilos— y lo que no se puede
 * guardar se dice en vez de mandarse. Antes era un `p-inputnumber` con tres decimales en cualquier unidad:
 * «2.5 piezas» llegaba al servidor, que lo guardaba (`resolveItem` sólo pide `>= 0`).
 */
const ID = '11111111-1111-1111-1111-111111111111';

const compuerta: CompuertaDelFolio = {
  folio: { id: ID, folio: 'INV-2026-00020', tipo: 'full', status: 'counting' },
  leida_en: new Date().toISOString(),
  puede_aplicar_cero: false,
  veredicto: { cumplidas: 0, de: 5, titular: '0 de 5', texto: 'Todavía no puedes aplicar el cero.' },
  frescura: { estado: 'fresca', edad_seg: 1, texto: 'Actualizado hace 1 s.' },
  bloqueos: [],
  condiciones: [],
  no_medido: [],
  recuentos: [],
  fuera_de_recorrido: [],
  muestras: [],
  acta: { firmada: false, firmas: [] },
  alcance: { rol: 'supervisor', zonas: [], aviso: null },
  mapa: [],
} as unknown as CompuertaDelFolio;

const tablero = {
  folio: 'INV-2026-00020', status: 'counting', current_pass: 2, blind_double_count: true, sin_orden_de_recorrido: false,
  racks: [], resumen: { libres: 0, tomados: 0, terminados: 0, vacios: 0 },
};

const SIN_EQ = [
  { id: 'x1', sku: 'S1', product_name: 'Galleta', count_1_unit: 'CJA', count_2: 3, sin_equivalencia_pendiente: true, unidad_base: 'PZA' },
  { id: 'x2', sku: 'S2', product_name: 'Cacahuate a granel', count_1_unit: 'BOLSA', count_2: 2, sin_equivalencia_pendiente: true, unidad_base: 'KG' },
];

describe('[ICR.R2c] la bandeja de unidades captura con la pieza', () => {
  let http: HttpTestingController;
  const responder = (pedazo: string, cuerpo: unknown): void => {
    for (const r of http.match((req) => req.url.includes(pedazo)) as TestRequest[]) r.flush(cuerpo);
  };

  const montar = async (): Promise<ComponentFixture<InventorySupervisorPanelComponent>> => {
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
    await TestBed.configureTestingModule({
      imports: [InventorySupervisorPanelComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { user: signal({ sub: 'u9', username: 'eli' }) } }],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(InventorySupervisorPanelComponent);
    f.componentRef.setInput('countId', ID);
    f.detectChanges();
    responder(`/counts/${ID}/gate`, compuerta);
    responder('/rack/board', tablero);
    responder('/items', SIN_EQ);
    responder('/variance-reasons', [{ code: 'error_conteo', label: 'Error de conteo' }]);
    responder('/assignments', []);
    responder('/supervisor/people', null);
    f.componentInstance.motivoFijar.set('error_conteo');
    f.componentInstance.fijarAbierto.set(true);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  };
  afterEach(() => {
    // Lo que relee el panel después de guardar no es parte de estas pruebas.
    http?.match(() => true);
    TestBed.resetTestingModule();
  });

  const campo = (id: string) => document.body.querySelector(`#sp-fijar-${id}`) as HTMLInputElement | null;
  const renglon = (id: string) => campo(id)?.closest('li') as HTMLElement | null;
  const guardar = (id: string) => [...(renglon(id)?.querySelectorAll('button') ?? [])].find((b) => (b.textContent ?? '').trim() === 'Guardar') as HTMLButtonElement | undefined;
  const teclear = (f: ComponentFixture<InventorySupervisorPanelComponent>, id: string, texto: string) => {
    const c = campo(id)!;
    c.value = texto;
    c.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const plano = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('cada renglón usa la pieza, con su etiqueta en la unidad de Kepler y sin p-inputnumber', async () => {
    await montar();
    expect(document.body.querySelector('.sp-items p-inputnumber')).toBeNull();
    expect(campo('x1')?.closest('app-cantidad-contada')).not.toBeNull();
    expect(plano(document.body.querySelector('label[for="sp-fijar-x1"]'))).toBe('Total en piezas');
    expect(plano(document.body.querySelector('label[for="sp-fijar-x2"]'))).toBe('Total en kilos');
    // El lector de pantalla oye de qué producto es el campo.
    expect(campo('x1')?.getAttribute('aria-describedby')).toContain('sp-fijar-prod-x1');
    expect(campo('x1')?.getAttribute('inputmode')).toBe('numeric');
    expect(campo('x2')?.getAttribute('inputmode')).toBe('decimal');
  });

  it('⛔ «2.5» en piezas no se guarda: «Guardar» apagado, la pieza dice por qué y el panel no lo repite', async () => {
    const f = await montar();
    teclear(f, 'x1', '2.5');
    expect(guardar('x1')?.disabled).toBe(true);
    expect(plano(renglon('x1'))).toContain('Teclea un número entero.');
    expect(plano(renglon('x1'))).not.toContain('Escribe cuántas piezas trae.');
    guardar('x1')?.click();
    expect(http.match((r) => r.url.includes('/resolve'))).toHaveLength(0);
  });

  it('«1,250» en piezas guarda 1250, con el motivo, en la unidad de Kepler', async () => {
    const f = await montar();
    teclear(f, 'x1', '1,250');
    expect(guardar('x1')?.disabled).toBe(false);
    guardar('x1')!.click();
    const [req] = http.match((r) => r.url.includes('/items/x1/resolve'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toMatchObject({ final_qty: 1250, reason_code: 'error_conteo' });
  });

  it('en kilos «2.5» sí vale, y Enter en el campo guarda', async () => {
    const f = await montar();
    teclear(f, 'x2', '2.5');
    expect(guardar('x2')?.disabled).toBe(false);
    campo('x2')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const [req] = http.match((r) => r.url.includes('/items/x2/resolve'));
    expect(req.request.body).toMatchObject({ final_qty: 2.5 });
  });

  it('vacío: «Guardar» apagado con su por qué de siempre', async () => {
    await montar();
    expect(guardar('x1')?.disabled).toBe(true);
    expect(plano(renglon('x1'))).toContain('Escribe cuántas piezas trae.');
  });
});
