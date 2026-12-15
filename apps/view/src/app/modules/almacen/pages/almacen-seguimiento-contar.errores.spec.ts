import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlmacenSeguimientoContarComponent } from './almacen-seguimiento-contar.component';
import type { MyFollowUpTask } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.12]` Los errores que salieron al simular contra el bundle de prod (2026-12-14):
 *  · la respuesta del guardado no llegó, tecleó otro número y el servidor contestó `TAREA_YA_HECHA`: se quedaba atorada
 *    en un producto que ya no puede cambiar;
 *  · la lista venció (`LISTA_TERMINADA`): la pantalla decía «No tienes productos por buscar. Prevención te los asigna…».
 * Los códigos y mensajes son los de `contar()` en libs/commercial/src/lib/commercial-inventory/seguimiento/seguimiento.service.ts.
 */
const tarea = (id: string, o: Partial<MyFollowUpTask> = {}): MyFollowUpTask => ({
  task_id: id, count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '10001', name: 'Paleta de fresa',
  map_bins: ['TE04'], unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }], due_at: '2026-12-16T12:00:00Z', ...o,
});

describe('[ICR.SEG.12] AlmacenSeguimientoContarComponent · errores al guardar', () => {
  let http: HttpTestingController;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoContarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoContarComponent);
    f.detectChanges();
    return f;
  };
  const mias = (cuerpo: MyFollowUpTask[]) => http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-up-tasks/mine')).flush(cuerpo);
  const texto = (f: { nativeElement: HTMLElement }): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const guardar = async (f: { nativeElement: HTMLElement; detectChanges: () => void; whenStable: () => Promise<unknown> }, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector('input.bc-num') as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
    (f.nativeElement.querySelector('.bc-listo') as HTMLButtonElement).click();
    f.detectChanges();
  };
  const conflicto = (code: string, message: string) =>
    http.expectOne((r) => r.url.endsWith('/follow-up-tasks/t1/count')).flush({ statusCode: 409, code, message }, { status: 409, statusText: 'Conflict' });

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('⛔ ya estaba guardado: dice qué pasó y pasa al siguiente, no se queda atorada', async () => {
    const f = await montar();
    mias([tarea('t1'), tarea('t2', { name: 'Chicle' })]);
    f.detectChanges();
    await guardar(f, '8');
    conflicto('TAREA_YA_HECHA', 'Ese producto ya lo contaste; lo asentado no se cambia. Avisa a Prevención si te equivocaste.');
    f.detectChanges();
    mias([tarea('t2', { name: 'Chicle' })]);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Paleta de fresa ya estaba guardado; si te equivocaste, avisa a Prevención');
    expect(f.nativeElement.querySelector('.bc-producto')?.textContent).toContain('Chicle');
    expect(f.nativeElement.querySelector('.bc-error')).toBeNull();
  });

  it('⛔ la lista venció: lo dice y no promete que Prevención le asignará', async () => {
    const f = await montar();
    mias([tarea('t1')]);
    f.detectChanges();
    await guardar(f, '3');
    conflicto('LISTA_TERMINADA', 'La lista venció: ya no se cuenta.');
    f.detectChanges();
    mias([]);
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('La lista venció: ya no se cuenta.');
    expect(t).toContain('Tu lista terminó.');
    expect(t).not.toContain('No tienes productos por buscar');
    expect(t).not.toContain('te los asigna después de un inventario');
  });

  it('control: otro conflicto (ubicación) se queda en el producto con su aviso', async () => {
    const f = await montar();
    mias([tarea('t1'), tarea('t2', { name: 'Chicle' })]);
    f.detectChanges();
    await guardar(f, '3');
    conflicto('UBICACION_NO_EXISTE', 'La ubicación ZZ9 no existe en este almacén.');
    f.detectChanges();
    expect(f.nativeElement.querySelector('.bc-producto')?.textContent).toContain('Paleta de fresa');
    expect(texto(f)).toContain('La ubicación ZZ9 no existe en este almacén.');
  });
});
