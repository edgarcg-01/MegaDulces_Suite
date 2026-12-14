import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Customer360PanelComponent } from './customer-360-panel.component';

/**
 * `[AUD-UI.13]` — **El panel pintaba las cifras del cliente anterior bajo el nombre del nuevo.**
 *
 * El efecto salía con `return` cuando el id era nulo, **sin limpiar `data()`**. En
 * `/comercial/customers` el panel se alimenta con `[customerId]="peekRow()?.id || null"`, y
 * **1,667 de las 3,205 claves del maestro no tienen ficha en la Suite** (medido en prod el
 * 2026-12-14): más de la mitad entra con el id vacío. Lo que quedaba pintado eran pedidos, monto
 * de 90 días, ticket promedio y «cliente desde» — dinero atribuido a quien no es, bajo el nombre
 * y la clave del cliente nuevo, que el encabezado del side-peek sí actualiza.
 *
 * Y lo segundo que la ficha pedía: los cuatro estados tienen que distinguirse. Antes, «todavía no
 * pregunté», «falló la carga» y «no hay movimientos» pintaban el mismo texto (ley 12).
 */

const CIFRAS = {
  customer_id: 'c-1',
  orders_count: 12,
  first_order_at: '2024-03-01',
  last_order_at: '2026-12-01',
  recency_days: 13,
  frequency_90d: 4,
  monetary_90d: 48000,
  aov: 4000,
  cadence_days: 22,
  next_order_estimate: null,
  lifecycle_stage: 'vip',
  computed_at: '2026-12-14T00:00:00.000Z',
};

function montar() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [Customer360PanelComponent],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const f = TestBed.createComponent(Customer360PanelComponent);
  const http = TestBed.inject(HttpTestingController);
  const texto = () => ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  const poner = (id: string | null) => {
    f.componentRef.setInput('customerId', id);
    f.detectChanges();
  };
  /** Contesta la petición pendiente de ese id. `null` = la hace fallar. */
  /**
   * Contesta la petición pendiente de ese id. Tres respuestas distintas, a propósito, porque el
   * panel tiene que pintarlas distinto: con cifras · 200 sin cuerpo (`vacio`) · 500.
   */
  const contestar = (
    id: string,
    cuerpo: typeof CIFRAS | null,
    opts: { vacio?: boolean } = {},
  ) => {
    const req = http.expectOne((r) => r.url.endsWith(`/customer-360/${id}`));
    if (cuerpo) req.flush(cuerpo);
    else if (opts.vacio) req.flush(null);
    else req.flush('nope', { status: 500, statusText: 'Server Error' });
    f.detectChanges();
  };
  return { f, http, texto, poner, contestar, comp: f.componentInstance };
}

describe('[AUD-UI.13] el panel 360° no atribuye cifras a quien no es', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('al pasar a una clave SIN ficha, borra las cifras del cliente anterior', () => {
    const { poner, contestar, texto, comp } = montar();
    poner('c-1');
    contestar('c-1', CIFRAS);
    // ⛔ El control: si el instrumento no viera las cifras, lo de abajo daría verde vacío.
    expect(texto()).toContain('Pedidos (histórico)12');
    expect(comp.data()).not.toBeNull();

    // la fila siguiente no tiene ficha en la Suite: llega `null`
    poner(null);
    expect(comp.data()).toBeNull();
    expect(texto()).not.toContain('Pedidos (histórico)12');
  });

  it('y lo dice en vez de callarse: esa clave no tiene ficha, no es que no haya movimientos', () => {
    const { poner, contestar, texto } = montar();
    poner('c-1');
    contestar('c-1', CIFRAS);
    poner(null);
    expect(texto()).toContain('no tiene ficha');
  });

  it('volver al MISMO cliente después de un hueco vuelve a pedir sus cifras', () => {
    const { poner, contestar, texto } = montar();
    poner('c-1');
    contestar('c-1', CIFRAS);
    poner(null);
    poner('c-1');
    // Sin limpiar `lastId`, esta petición no existiría y el panel quedaría vacío para siempre.
    contestar('c-1', CIFRAS);
    expect(texto()).toContain('Pedidos (histórico)12');
  });

  it('«falló la carga» no se pinta como «no hay movimientos»', () => {
    const { poner, contestar, texto } = montar();
    poner('c-9');
    contestar('c-9', null);
    const t = texto();
    expect(t).toContain('No se pudo cargar');
    expect(t).not.toContain('Sin movimientos');
  });

  it('un cliente con ficha y sin movimientos lo dice con sus palabras', () => {
    const { poner, contestar, texto } = montar();
    poner('c-2');
    contestar('c-2', null, { vacio: true });
    const t = texto();
    expect(t).toContain('Sin movimientos');
    expect(t).not.toContain('No se pudo cargar');
    expect(t).not.toContain('no tiene ficha');
  });

  it('sin preguntar nunca, no dice ni que falló ni que no hay movimientos', () => {
    const { texto } = montar();
    const t = texto();
    expect(t).not.toContain('No se pudo cargar');
    expect(t).not.toContain('Sin movimientos');
  });
});
