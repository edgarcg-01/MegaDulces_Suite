import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';
import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import type { PapelExtra } from '../../comercial/ticket-venta';

/**
 * `[MCP.77.4]` La etiqueta del pedido sale en el MISMO envío que el ticket del cobro (el dev, 2026-12-21: «quiero que salgan
 * al mismo tiempo»): un solo iframe = un solo diálogo de impresión, con el ticket y, tras un salto de página, la etiqueta.
 * Si el ticket no sale, la etiqueta sale sola. Exactamente una vez, salga como salga el cobro.
 */
const PREVIA: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-02926', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 143, opened_on: '2026-12-05' }, linked_document: null,
  lines: [{ sku: '20871', description: 'CHICLE BOLA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 6.14 }],
  total_with_taxes: 6.14,
};
const ESCRITO: PresaleKeplerTicketResponse = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 6.14,
  journal_entry: 4741, journal_table: 'kdc22612',
};
const ETIQUETA: PapelExtra = { html: '<div class="pt"><div class="pt-folio">PD-2026-02926</div></div>', css: '.pt{width:72mm}' };

describe('CobrarKeplerComponent · la etiqueta sale con el ticket [MCP.77.4]', () => {
  let f: ComponentFixture<CobrarKeplerComponent>;
  let tomadas = 0;
  const marcos = (): HTMLIFrameElement[] => Array.from(document.querySelectorAll('iframe'));
  const cuerpo = (m: HTMLIFrameElement): string => m.contentDocument?.body.innerHTML ?? '';

  function cobrar(r: PresaleKeplerTicketResponse | 'falla', etiqueta: PapelExtra | null = ETIQUETA): void {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [provideZonelessChangeDetection(), { provide: AlmacenPreventaService, useValue: {
        keplerTicketPreview: () => of(PREVIA),
        keplerTicketCharge: () => (r === 'falla' ? throwError(() => ({ status: 0 })) : of(r)),
      } }],
    });
    f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.componentRef.setInput('cliente', 'CLIENTE DE PRUEBA');
    f.componentRef.setInput('etiqueta', etiqueta);
    tomadas = 0;
    f.componentInstance.etiquetaTomada.subscribe(() => tomadas++);
    f.detectChanges();
    f.componentInstance.medio.set('cash');
    f.componentInstance.cobrar();
    f.detectChanges();
  }
  beforeEach(() => marcos().forEach((m) => m.remove()));
  afterEach(() => { vi.restoreAllMocks(); marcos().forEach((m) => m.remove()); TestBed.resetTestingModule(); });

  it('⭐ cobrado: UN solo envío con el ticket y, después de un salto de página, la etiqueta', () => {
    cobrar(ESCRITO);
    expect(tomadas).toBe(1);
    expect(marcos()).toHaveLength(1);
    const html = cuerpo(marcos()[0]);
    expect(html).toContain('01UD1004-0004012');
    expect(html).toContain('PD-2026-02926');
    // El ticket primero y la etiqueta detrás, en su propio tramo (la impresora corta entre los dos).
    expect(html.indexOf('<pre>')).toBeLessThan(html.indexOf('papel-extra'));
    expect(html).toContain('class="papel-extra tras-ticket"');
    expect(marcos()[0].contentDocument?.head.innerHTML).toContain('.pt{width:72mm}');
  });

  it('«Imprimir otra vez el ticket» saca sólo el ticket: la etiqueta no se repite', () => {
    cobrar(ESCRITO);
    const b = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find((x) => (x.textContent ?? '').trim() === 'Imprimir otra vez el ticket');
    b?.click();
    f.detectChanges();
    expect(marcos()).toHaveLength(2);
    expect(cuerpo(marcos()[1])).not.toContain('papel-extra');
  });

  it('⛔ falló el cobro: no hay ticket, pero la etiqueta sale sola (no se pierde)', () => {
    cobrar('falla');
    expect(tomadas).toBe(1);
    expect(marcos()).toHaveLength(1);
    const html = cuerpo(marcos()[0]);
    expect(html).not.toContain('<pre>');
    expect(html).toContain('PD-2026-02926');
    // Sola no lleva salto de página: no sale un tramo en blanco antes.
    expect(html).not.toContain('tras-ticket');
  });

  it('⛔ ya estaba en Kepler (sólo se liga): no hay ticket nuevo y la etiqueta sale sola', () => {
    cobrar({ status: 'ya_estaba', order_id: 'p1', folio_digital: '01UD1004-0004012' });
    expect(marcos()).toHaveLength(1);
    expect(cuerpo(marcos()[0])).not.toContain('<pre>');
    expect(cuerpo(marcos()[0])).toContain('PD-2026-02926');
  });

  it('⛔ Kepler escribió otro total: no sale el ticket, la etiqueta sí, sola', () => {
    cobrar({ ...ESCRITO, total_with_taxes: 30 } as PresaleKeplerTicketResponse);
    expect(marcos()).toHaveLength(1);
    expect(cuerpo(marcos()[0])).not.toContain('<pre>');
  });

  it('NEGATIVO: sin etiqueta pendiente, el cobro imprime el ticket como siempre y no avisa que la tomó', () => {
    cobrar(ESCRITO, null);
    expect(tomadas).toBe(0);
    expect(marcos()).toHaveLength(1);
    expect(cuerpo(marcos()[0])).not.toContain('papel-extra');
  });
});
