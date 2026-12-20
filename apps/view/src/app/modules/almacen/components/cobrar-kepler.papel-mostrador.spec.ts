import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import { of } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';
import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { PAPEL_DEL_COBRO, ticketDeLoCobrado } from './ticket-de-lo-cobrado';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { cuerpoTicketVenta, paginaDelRollo, type TicketVenta } from '../../comercial/ticket-venta';

/**
 * El papel del cobro de preventa sale en el modo MOSTRADOR de la caja (`[PDV.TKT]` DT2), con la misma función de la Suite,
 * y en una hoja de 80 mm del largo del ticket. Pedido de EJEMPLO: nombres genéricos y precios inventados. Lo esperado sale
 * a mano: 100 piezas con factor 50 = 2 CJA a $174.00 = $348.00; 3 piezas sueltas = $6.15; total $354.15.
 */
const PREVIA: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-00001', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 1, opened_on: '2026-12-18' }, linked_document: null,
  lines: [
    { sku: '10001', description: 'PALETA DE CARAMELO SURTIDA', quantity: 100, unit: 'CJA', unit_factor: 50, amount_with_taxes: 348 },
    { sku: '10002', description: 'CHICLE BOLA SABOR FRESA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 6.15 },
  ],
  total_with_taxes: 354.15,
};
type Escrito = Extract<PresaleKeplerTicketResponse, { status: 'escrito' }>;
const ESCRITO: Escrito = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0001234', invoice: 'UD1201-0000001', total_with_taxes: 354.15,
  journal_entry: 1, journal_table: 'kdc00000',
};
const AHORA = new Date('2026-12-18T18:00:00Z'); // 12:00 en México
const ticket = (): TicketVenta => ticketDeLoCobrado(PREVIA, ESCRITO, 'CLIENTE DE EJEMPLO', '2026-12-18') as TicketVenta;
const papel = (t = ticket()) => cuerpoTicketVenta(t, AHORA, PAPEL_DEL_COBRO).split('\n');

describe('El papel del cobro de preventa: el ticket de mostrador', () => {
  it('⭐ la fecha y el folio en un renglón, y abajo la caja', () => {
    const p = papel();
    expect(p).toContain('18/12/26 12:00' + ' '.repeat(45 - 14 - 22) + 'Folio 01UD1004-0001234');
    expect(p).toContain('Caja 4');
    expect(p.some((l) => l.includes('Venta 18/12/26'))).toBe(false);
  });

  it('⭐ cada partida en dos renglones: el nombre, y cuántas a cuánto con su importe; sin código', () => {
    const p = papel();
    const i = p.indexOf('PALETA DE CARAMELO SURTIDA');
    expect(i).toBeGreaterThan(0);
    expect(p[i + 1]).toBe('  2 CJA x $174.00' + ' '.repeat(45 - 17 - 7) + '$348.00');
    expect(p[i + 2]).toBe('CHICLE BOLA SABOR FRESA');
    expect(p[i + 3]).toBe('  3 x $2.05' + ' '.repeat(45 - 11 - 5) + '$6.15');
    expect(p.some((l) => /\b1000[12]\b/.test(l) || l.includes('s/imp'))).toBe(false);
  });

  it('el total, el pedido al pie, y ningún renglón pasa del rollo', () => {
    const p = papel();
    // El TOTAL se busca sin fijar cuántos espacios lleva: aquí importa que esté, con su importe.
    expect(p.some((l) => /^TOTAL +\$354\.15$/.test(l))).toBe(true);
    expect(p.join(' ').replace(/\s+/g, ' ')).toContain('Pedido PD-2026-00001. Los precios ya incluyen impuestos.');
    expect(p.filter((l) => l.length > 45)).toEqual([]);
  });

  it('con la caja, quién atendió va en su renglón; sin caja queda donde estaba', () => {
    const con = papel({ ...ticket(), atendio: 'CAJERA DE EJEMPLO' });
    expect(con).toContain('Caja 4 · Atendió CAJERA DE EJEMPLO');
    expect(con.some((l) => l.startsWith('Atendió:'))).toBe(false);
    const sin = papel({ ...ticket(), caja: null, atendio: 'CAJERA DE EJEMPLO' });
    expect(sin).toContain('Atendió: CAJERA DE EJEMPLO');
    expect(sin.some((l) => l.startsWith('Caja '))).toBe(false);
  });
});

describe('Sin pedir la caja arriba, el ticket de mostrador no cambia (la caja de tienda)', () => {
  it('⛔ con caja y sin la opción: ni renglón de caja ni quién atendió movido', () => {
    const t = { ...ticket(), caja: 1, atendio: 'CAJERA DE EJEMPLO', atendio_rol: 'Cajera' };
    const p = cuerpoTicketVenta(t, AHORA, { mostrador: true }).split('\n');
    expect(p.some((l) => l.startsWith('Caja '))).toBe(false);
    expect(p).toContain('Cajera: CAJERA DE EJEMPLO');
  });
});

describe('La hoja del rollo mide lo que mide el ticket', () => {
  it('⭐ el alto pintado, en milímetros y redondeado hacia arriba, más 2 mm', () => {
    expect(paginaDelRollo(960)).toBe('@page { size: 80mm 256mm; margin: 0; }'); // 960 px = 254 mm
    expect(paginaDelRollo(100)).toBe('@page { size: 80mm 29mm; margin: 0; }'); //  100 px = 26.46 mm
  });

  it('⛔ sin medida no se inventa una hoja', () => {
    expect(paginaDelRollo(0)).toBeNull();
    expect(paginaDelRollo(Number.NaN)).toBeNull();
    expect(paginaDelRollo(-5)).toBeNull();
  });
});

describe('CobrarKeplerComponent · la cajera imprime el ticket de mostrador', () => {
  let f: ComponentFixture<CobrarKeplerComponent>;
  const marcos = (): HTMLIFrameElement[] => Array.from(document.querySelectorAll('iframe'));
  beforeEach(() => marcos().forEach((m) => m.remove()));
  afterEach(() => marcos().forEach((m) => m.remove()));

  it('⭐ el papel que sale al cobrar es el de mostrador', async () => {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [provideZonelessChangeDetection(), { provide: AlmacenPreventaService, useValue: {
        keplerTicketPreview: () => of(PREVIA), keplerTicketCharge: () => of(ESCRITO),
      } }],
    });
    f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.componentRef.setInput('cliente', 'CLIENTE DE EJEMPLO');
    f.detectChanges();
    // [MCP.74] Sin medio de pago elegido no se cobra: se elige «Efectivo» y se acepta la confirmación.
    const c = f.debugElement.injector.get(ConfirmationService);
    vi.spyOn(c, 'confirm').mockImplementation((o: Confirmation) => { o.accept?.(); return c; });
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    Array.from(el.querySelectorAll<HTMLLabelElement>('.ck-medio-op'))
      .find((l) => (l.textContent ?? '').trim() === 'Efectivo')!.querySelector('input')!.click();
    f.detectChanges();
    f.componentInstance.cobrar();
    f.detectChanges();
    expect(marcos()).toHaveLength(1);
    const texto = marcos()[0].contentDocument?.body.textContent ?? '';
    expect(texto).toMatch(/\d\d\/\d\d\/\d\d \d\d:\d\d +Folio 01UD1004-0001234/);
    expect(texto).toContain('Caja 4');
    expect(texto).not.toContain('Venta ');
  });
});
