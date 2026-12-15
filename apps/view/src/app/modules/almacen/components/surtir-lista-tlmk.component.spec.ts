import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SurtidorListaPedido, SurtidorListaResponse } from '@megadulces/contracts';
import { LISTA_CADA_MS, SurtirListaTlmkComponent } from './surtir-lista-tlmk.component';
import { PickingService } from '../../reparto/picking.service';
import { todayMx } from '../../../core/utils/mx-date';

/**
 * La lista de Telemarketing se recarga sola mientras se ve: un pedido que Crédito autoriza con la lista abierta
 * aparece sin tocar «Actualizar», marcado «Nuevo». Antes cargaba una sola vez al entrar.
 */

const hoy = todayMx();
const P = (id: string, extra: Partial<SurtidorListaPedido> = {}): SurtidorListaPedido => ({
  id, sucursal: '08', serie: 1, folio: `00${id}`, code: `UD4001-00${id}`, fecha: hoy, hora: '09:00', origen: 'TELEMARK',
  cliente_code: 'C', customer_name: `Cliente ${id}`, vendedor_code: 'V', vendedor_nombre: 'Vendedora de prueba', lines: 3,
  total: 100, estado: 'libre', sin_catalogo: 0, wave_id: null, wave_code: null, tomado_por: null, tomado_desde: null,
  pedidos_en_ola: 0, ...extra,
});
const R = (...data: SurtidorListaPedido[]): SurtidorListaResponse => ({ data, sucursal: '08', desde: hoy, atorados: { count: 0, desde: null } });

describe('SurtirListaTlmkComponent · se recarga sola', () => {
  let fix: ComponentFixture<SurtirListaTlmkComponent>;
  let respuestas: Array<() => Observable<SurtidorListaResponse>>;
  let api: { listaSurtidor: ReturnType<typeof vi.fn> };
  let visible: DocumentVisibilityState;

  const texto = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const filas = () => [...(fix.nativeElement as HTMLElement).querySelectorAll('.sl-fila')].map((f) => f.textContent ?? '');
  const aviso = () => (fix.nativeElement as HTMLElement).querySelector('.sl-aviso')?.textContent?.trim() ?? '';
  const pasan = (ms: number) => {
    vi.advanceTimersByTime(ms);
    fix.detectChanges();
  };

  function montar(...rs: SurtidorListaResponse[]) {
    respuestas = rs.map((r) => () => of(r));
    api = {
      listaSurtidor: vi.fn(() => {
        const r = respuestas.length > 1 ? respuestas.shift() : respuestas[0];
        return r ? r() : of(R());
      }),
    };
    TestBed.configureTestingModule({ imports: [SurtirListaTlmkComponent], providers: [{ provide: PickingService, useValue: api }] });
    fix = TestBed.createComponent(SurtirListaTlmkComponent);
    fix.componentRef.setInput('warehouseId', 'w-abastos');
    fix.detectChanges();
    TestBed.flushEffects();
    fix.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    visible = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('pide la lista otra vez a los 30 s y el pedido autorizado mientras tanto aparece', () => {
    montar(R(P('1')), R(P('1'), P('2')));
    expect(api.listaSurtidor).toHaveBeenCalledTimes(1);
    expect(filas()).toHaveLength(1);

    pasan(LISTA_CADA_MS - 1);
    expect(api.listaSurtidor).toHaveBeenCalledTimes(1);
    pasan(1);
    expect(api.listaSurtidor).toHaveBeenCalledTimes(2);
    expect(api.listaSurtidor).toHaveBeenLastCalledWith('w-abastos', 'TELEMARK');
    expect(filas()).toHaveLength(2);
    expect(texto()).toContain('Cliente 2');
  });

  it('marca «Nuevo» sólo lo que llegó con la lista abierta, y lo anuncia', () => {
    montar(R(P('1')), R(P('1'), P('2')));
    expect(texto()).not.toContain('Nuevo');
    expect(aviso()).toBe('');

    pasan(LISTA_CADA_MS);
    const [uno, dos] = filas();
    expect(uno).not.toContain('Nuevo');
    expect(dos).toContain('Nuevo');
    expect(aviso()).toBe('Llegó un pedido nuevo: Cliente 2.');
  });

  it('varios a la vez se anuncian con su número; lo que otro ya surte no cuenta como nuevo', () => {
    montar(R(P('1')), R(P('1'), P('2'), P('3'), P('4', { estado: 'tomado', tomado_por: 'Otra persona' })));
    pasan(LISTA_CADA_MS);
    expect(aviso()).toBe('Llegaron 2 pedidos nuevos.');
    expect(filas().filter((f) => f.includes('Nuevo'))).toHaveLength(2);
  });

  it('el «Nuevo» se va cuando ese pedido ya no está por tomar', () => {
    montar(R(P('1')), R(P('1'), P('2')), R(P('1')));
    pasan(LISTA_CADA_MS);
    expect(texto()).toContain('Nuevo');
    pasan(LISTA_CADA_MS);
    expect(texto()).not.toContain('Nuevo');
  });

  it('al cambiar de almacén no marca «Nuevo» lo que ya tenía el otro almacén', () => {
    montar(R(P('1')), R(P('7'), P('8')));
    fix.componentRef.setInput('warehouseId', 'w-otro');
    fix.detectChanges();
    TestBed.flushEffects();
    fix.detectChanges();
    expect(api.listaSurtidor).toHaveBeenLastCalledWith('w-otro', 'TELEMARK');
    expect(filas()).toHaveLength(2);
    expect(texto()).not.toContain('Nuevo');
    expect(aviso()).toBe('');
  });

  it('con la pestaña oculta no pide; al volver a ella pide en ese momento', () => {
    montar(R(P('1')), R(P('1'), P('2')));
    visible = 'hidden';
    pasan(LISTA_CADA_MS * 3);
    expect(api.listaSurtidor).toHaveBeenCalledTimes(1);

    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    fix.detectChanges();
    expect(api.listaSurtidor).toHaveBeenCalledTimes(2);
    expect(texto()).toContain('Cliente 2');
  });

  it('sin señal no pide', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    montar(R(P('1')));
    pasan(LISTA_CADA_MS * 2);
    expect(api.listaSurtidor).toHaveBeenCalledTimes(1);
  });

  it('si la recarga sola falla, la lista se queda (no se cambia por el error)', () => {
    montar(R(P('1')));
    respuestas = [() => throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }))];
    pasan(LISTA_CADA_MS);
    expect(api.listaSurtidor).toHaveBeenCalledTimes(2);
    expect(filas()).toHaveLength(1);
    expect(texto()).not.toContain('No se pudo cargar la lista de pedidos');
  });

  it('si falla la PRIMERA carga, sí se dice (no hay lista que conservar)', () => {
    respuestas = [];
    api = { listaSurtidor: vi.fn(() => throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }))) };
    TestBed.configureTestingModule({ imports: [SurtirListaTlmkComponent], providers: [{ provide: PickingService, useValue: api }] });
    fix = TestBed.createComponent(SurtirListaTlmkComponent);
    fix.componentRef.setInput('warehouseId', 'w-abastos');
    fix.detectChanges();
    TestBed.flushEffects();
    fix.detectChanges();
    expect(texto()).toContain('No se pudo cargar la lista de pedidos');
  });

  it('al salir de la lista (abrir un surtido) deja de pedir', () => {
    montar(R(P('1')));
    fix.destroy();
    vi.advanceTimersByTime(LISTA_CADA_MS * 3);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.listaSurtidor).toHaveBeenCalledTimes(1);
  });
});
