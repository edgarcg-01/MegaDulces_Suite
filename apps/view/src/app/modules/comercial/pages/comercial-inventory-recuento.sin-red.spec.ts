import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import {
  borrarRespuesta, guardarRespuesta, leerRespuesta, llaveDeRespuesta, seGuardaYSeReintenta, textoDeError, textoDeLaGuardada,
  type RespuestaGuardada,
} from './recuento-13.logic';
import { AuthService } from '../../../core/services/auth.service';
import { unsavedChangesGuard } from '../../../core/guards/unsaved-changes.guard';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/**
 * ⭐ `[ICR.R4c]` (D39) **Recontar sin red: la tarea que se trae en la mano.** Si el envío se queda sin una respuesta que
 * decida (sin red, tiempo, el servidor falló), la respuesta se guarda en el teléfono —a nombre de la persona y del
 * folio—, se envía sola al volver la señal y, si se cerró la app, al volver a abrir Recontar. Salir con algo sin enviar
 * se confirma. Un rechazo con motivo no se guarda: se dice por qué y lo escrito se queda.
 *
 * El valor esperado sale de D39 (firmada el 2026-12-15) y del aviso de la sesión del Seguimiento (un 500 se leía en
 * inglés). ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const F1 = '44444444-4444-4444-4444-444444444444';
const folio = (id: string, n: string): FolioDondeRecuento => ({ id, folio: n, status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] });
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate Turín 20 g', unidad: 'PZA' },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null, ...extra,
});
const sig = (t: TareaCiega13 | null): Siguiente13 => ({ estado: t ? 'asignada' : 'sin_tareas', tarea: t, motivo: null, rechazos: {} });
const guardadaDe = (folioId: string, cantidad: number): RespuestaGuardada => ({
  folio_id: folioId, tarea_id: 't1', dto: { cantidad }, sig: sig(tarea()), guardada_en: '2026-12-15T10:00:00Z',
});

describe('[ICR.R4c] las reglas de Recontar sin red', () => {
  beforeEach(() => localStorage.clear());

  it('un 500 se dice en español, aunque el servidor mande «Internal server error»', () => {
    expect(textoDeError({ status: 500, error: { statusCode: 500, message: 'Internal server error' } }))
      .toBe('El servidor falló. Lo que escribiste sigue aquí: vuelve a intentar.');
    expect(textoDeError({ status: 409, error: { message: 'Esa tarea no está tomada por ti' } }), 'un 4xx con motivo sí se dice').toBe('Esa tarea no está tomada por ti');
  });

  it('se guarda y se reintenta sólo lo que no tuvo una respuesta que decida', () => {
    for (const s of [0, 408, 429, 500, 502, 503, 504]) expect(seGuardaYSeReintenta({ status: s }), String(s)).toBe(true);
    expect(seGuardaYSeReintenta(new Error('timeout')), 'sin status').toBe(true);
    for (const s of [400, 403, 404, 409, 422]) expect(seGuardaYSeReintenta({ status: s }), String(s)).toBe(false);
  });

  it('lo guardado es de la persona y del folio: otra persona no lo lee', () => {
    expect(guardarRespuesta('u1', guardadaDe(F1, 7))).toBe(true);
    expect(localStorage.getItem(llaveDeRespuesta('u1', F1))).toContain('"cantidad":7');
    expect(leerRespuesta('u1', F1)?.dto).toEqual({ cantidad: 7 });
    expect(leerRespuesta('u2', F1)).toBeNull();
    expect(leerRespuesta('u1', 'otro-folio')).toBeNull();
    borrarRespuesta('u1', F1);
    expect(leerRespuesta('u1', F1)).toBeNull();
  });

  it('lo guardado se dice en palabras', () => {
    expect(textoDeLaGuardada(guardadaDe(F1, 12))).toBe('12 piezas');
    expect(textoDeLaGuardada({ ...guardadaDe(F1, 0), dto: { none_found: true } })).toBe('No hay');
    expect(textoDeLaGuardada({ ...guardadaDe(F1, 0), dto: { vistos: [] } })).toBe('No vi nada');
  });
});

describe('[ICR.R4c] Recontar montada, sin red', () => {
  let http: HttpTestingController;
  const user = signal<{ sub: string } | null>({ sub: 'u1' });

  beforeEach(async () => {
    localStorage.clear();
    user.set({ sub: 'u1' });
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { user } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  const texto = (f: ComponentFixture<ComercialInventoryRecuentoComponent>): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (f: ComponentFixture<ComercialInventoryRecuentoComponent>, t: string) =>
    [...f.nativeElement.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === t) as HTMLButtonElement | undefined;

  async function conTarea() {
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio(F1, 'INV-1')]);
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(sig(tarea()));
    f.detectChanges();
    await f.whenStable();
    const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
    inp.value = '7';
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    boton(f, 'Listo')!.click();
    return f;
  }

  it('⭐ sin red: la respuesta se guarda en el teléfono, se dice, y sale sola al volver la señal con el MISMO número', async () => {
    const f = await conTarea();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    f.detectChanges();
    expect(texto(f)).toContain('Sin señal: tu respuesta (7 piezas) quedó guardada en este teléfono y se envía sola cuando vuelva.');
    expect(leerRespuesta('u1', F1)?.dto).toEqual({ cantidad: 7 });
    expect(f.nativeElement.querySelector('input.rc-num'), 'mientras espera no se teclea otra cosa').toBeNull();
    expect(boton(f, 'Soltar'), 'ni se suelta').toBeUndefined();
    expect(f.componentInstance.hasUnsavedChanges()).toBe(true);
    expect(f.componentInstance.mensajeDeSalida()).toMatch(/guardada en este teléfono/);

    window.dispatchEvent(new Event('online'));
    const reenvio = http.expectOne((r) => r.url.endsWith('/t1/hacer'));
    expect(reenvio.request.body).toEqual({ cantidad: 7 });
    reenvio.flush({ hecho: { tarea_id: 't1', tipo: 'dirigido', repeated: true }, motor: 'al_dia', siguiente: sig(tarea({ tarea_id: 't2' })) });
    f.detectChanges();
    expect(leerRespuesta('u1', F1), 'llegó: se borra del teléfono').toBeNull();
    expect(texto(f)).not.toContain('Sin señal');
    expect(f.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('⭐ el servidor falló (500): también se guarda, y el texto no sale en inglés', async () => {
    const f = await conTarea();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush({ statusCode: 500, message: 'Internal server error' }, { status: 500, statusText: 'Internal Server Error' });
    f.detectChanges();
    expect(texto(f)).not.toContain('Internal server error');
    expect(leerRespuesta('u1', F1)?.dto).toEqual({ cantidad: 7 });
  });

  it('CONTROL — un rechazo con motivo (400) no se guarda: se dice por qué y lo escrito se queda (igual que en main)', async () => {
    const f = await conTarea();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).flush({ statusCode: 400, message: 'Esa unidad no tiene equivalencia.' }, { status: 400, statusText: 'Bad Request' });
    f.detectChanges();
    await f.whenStable();
    expect(localStorage.getItem(`ic-recontar:u1:${F1}`)).toBeNull();
    expect(texto(f)).toContain('Esa unidad no tiene equivalencia.');
    expect((f.nativeElement.querySelector('input.rc-num') as HTMLInputElement).value).toBe('7');
  });

  it('⭐ se cerró la app sin señal: al abrir Recontar se ve la tarea y se manda lo guardado ANTES de pedir otra', () => {
    guardarRespuesta('u1', guardadaDe(F1, 9));
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio(F1, 'INV-1')]);
    const envio = http.expectOne((r) => r.url.endsWith('/t1/hacer'));
    expect(envio.request.body).toEqual({ cantidad: 9 });
    http.expectNone((r) => r.url.endsWith('/trece/recuento/siguiente'));
    envio.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    f.detectChanges();
    expect(texto(f)).toContain('Chocolate Turín 20 g');
    expect(texto(f)).toContain('tu respuesta (9 piezas) quedó guardada');
  });

  it('CONTROL — ⛔ lo guardado de OTRA persona en este teléfono no se manda con esta sesión', () => {
    localStorage.setItem(`ic-recontar:u2:${F1}`, JSON.stringify(guardadaDe(F1, 9)));
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio(F1, 'INV-1')]);
    http.expectNone((r) => r.url.endsWith('/t1/hacer'));
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(sig(tarea()));
    expect(localStorage.getItem(`ic-recontar:u2:${F1}`), 'se queda para su dueño').not.toBeNull();
  });

  it('salir con algo sin enviar se confirma con el texto de la pantalla', async () => {
    const f = await conTarea();
    http.expectOne((r) => r.url.endsWith('/t1/hacer')).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const sale = TestBed.runInInjectionContext(() => unsavedChangesGuard(f.componentInstance, null as never, null as never, null as never));
    expect(sale).toBe(false);
    expect(confirmar).toHaveBeenCalledWith(expect.stringMatching(/guardada en este teléfono.*Salir/));
    confirmar.mockRestore();
  });
});
