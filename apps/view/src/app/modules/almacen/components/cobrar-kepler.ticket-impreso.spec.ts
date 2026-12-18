import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';
import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { ticketDeLoCobrado } from './ticket-de-lo-cobrado';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import * as papel from '../../comercial/ticket-venta';

/**
 * `[MCP.52]` R2 · D-52.4: al cobrar sale solo el ticket de venta. Los números son los del ticket vivo del 2026-12-05
 * (anexo TK §3.1b: $21.64 con impuestos, `01UD1004-0004012`) y el granel de `0004003` (20.86 kg = $1,221.77).
 */
const PREVIA: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-02926', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 143, opened_on: '2026-12-05' }, linked_document: null,
  lines: [
    { sku: '10449', description: 'PALETA PAYASO', quantity: 50, unit: 'CJA', unit_factor: 25, amount_with_taxes: 15.5 },
    { sku: '20871', description: 'CHICLE BOLA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 6.14 },
  ],
  total_with_taxes: 21.64,
};
type Escrito = Extract<PresaleKeplerTicketResponse, { status: 'escrito' }>;
const ESCRITO: Escrito = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 21.64,
  journal_entry: 4741, journal_table: 'kdc22612',
};
const rollo = (p = PREVIA, r: PresaleKeplerTicketResponse = ESCRITO): string | null => {
  const t = ticketDeLoCobrado(p, r, 'CLIENTE DE PRUEBA', '2026-12-05');
  return t && papel.cuerpoTicketVenta(t, new Date('2026-12-05T18:00:00Z'));
};

describe('ticketDeLoCobrado · [MCP.52] R2', () => {
  it('⭐ trae folio, caja, cliente, pedido, cada renglón en su presentación y el TOTAL cobrado', () => {
    const r = rollo() ?? '';
    for (const x of ['TICKET DE VENTA', '01UD1004-0004012', 'Caja 4', 'Venta 05/12/26', 'CLIENTE DE PRUEBA', 'PD-2026-02926', 'PALETA PAYASO', 'x2 CJA 15.50', 'x3 6.14']) {
      expect(r).toContain(x);
    }
    expect(r).toMatch(/TOTAL +\$21\.64/);
    expect(r).not.toContain('REIMPRESIÓN');
  });

  it('no inventa: ni ahorro, ni IVA en cero, ni el número de sucursal; y ningún renglón se sale del rollo', () => {
    const r = rollo() ?? '';
    expect(r).not.toMatch(/AHORRASTE|IVA|IEPS|Precio de lista/);
    expect(r.replace(/\s+/g, ' ')).toContain('Los precios ya incluyen impuestos.');
    for (const l of r.split('\n')) expect(l.length).toBeLessThanOrEqual(45);
  });

  it('el granel sale con los kilos que se pesaron', () => {
    const p = { ...PREVIA, total_with_taxes: 1221.77, lines: [{ line_id: 'g', sku: '17067', description: 'GOMITA A GRANEL', quantity: 20.86, unit: 'KG', unit_factor: 1, amount_with_taxes: 1221.77, needs_weight: true, ordered_quantity: 22 }] };
    expect(rollo(p, { ...ESCRITO, total_with_taxes: 1221.77 })).toContain('x20.86 KG 1,221.77');
  });

  it('⛔ no hay papel si Kepler escribió otro total, si los renglones no lo suman o si no se escribió ahora', () => {
    expect(rollo(PREVIA, { ...ESCRITO, total_with_taxes: 21.65 })).toBeNull();
    expect(rollo({ ...PREVIA, lines: PREVIA.lines.slice(0, 1) })).toBeNull();
    expect(rollo(PREVIA, { status: 'ya_estaba', order_id: 'p1', folio_digital: '01UD1004-0004012' })).toBeNull();
    expect(rollo(PREVIA, { status: 'rechazado', order_id: 'p1', reasons: ['x'] })).toBeNull();
  });
});

describe('CobrarKeplerComponent · el ticket sale solo al cobrar [MCP.52] R2', () => {
  let f: ComponentFixture<CobrarKeplerComponent>;
  const marcos = (): HTMLIFrameElement[] => Array.from(document.querySelectorAll('iframe'));
  const texto = (): string => ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === t);

  function cobrar(r: PresaleKeplerTicketResponse): void {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [provideZonelessChangeDetection(), { provide: AlmacenPreventaService, useValue: {
        keplerTicketPreview: () => of(PREVIA), keplerTicketCharge: () => of(r),
      } }],
    });
    f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.componentRef.setInput('cliente', 'CLIENTE DE PRUEBA');
    f.detectChanges();
    expect(marcos()).toHaveLength(0); // Ver el total no imprime nada.
    f.componentInstance.medio.set('cash'); // [MCP.74] sin medio elegido no se cobra (D-74.3)
    f.componentInstance.cobrar();
    f.detectChanges();
  }
  beforeEach(() => marcos().forEach((m) => m.remove()));
  afterEach(() => { vi.restoreAllMocks(); marcos().forEach((m) => m.remove()); });

  it('⭐ cobrado = un papel, sin tocar nada y sin el permiso de reimprimir', () => {
    cobrar(ESCRITO);
    expect(marcos()).toHaveLength(1);
    expect(marcos()[0].contentDocument?.body.textContent).toContain('01UD1004-0004012');
    expect(texto()).toContain('El ticket de venta se mandó a imprimir');
  });

  it('se atoró el papel: «Imprimir otra vez» saca otro y no vuelve a cobrar', () => {
    cobrar(ESCRITO);
    boton('Imprimir otra vez el ticket')?.click();
    f.detectChanges();
    expect(marcos()).toHaveLength(2);
    expect(texto()).toContain('Cobrado en Kepler');
  });

  it('⛔ no se cobró: no sale papel', () => {
    cobrar({ status: 'rechazado', order_id: 'p1', reasons: ['La caja 4 no está abierta en Kepler'] });
    expect(marcos()).toHaveLength(0);
    expect(boton('Imprimir otra vez el ticket')).toBeUndefined();
  });

  it('⛔ Kepler escribió otro total: no sale papel y se dice', () => {
    cobrar({ ...ESCRITO, total_with_taxes: 30 });
    expect(marcos()).toHaveLength(0);
    expect(texto()).toContain('No se imprimió el ticket');
    expect(texto()).toContain('Cobrado en Kepler');
  });

  it('el navegador no deja imprimir: el cobro se sigue viendo y se dice qué hacer', () => {
    vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(null);
    cobrar(ESCRITO);
    expect(texto()).toContain('Ya se cobró, pero el navegador no dejó imprimir');
    expect(texto()).toContain('Cobrado en Kepler');
    expect(boton('Imprimir otra vez el ticket')).toBeDefined();
  });
});
