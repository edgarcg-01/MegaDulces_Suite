import { Type, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { TicketsService } from '../../comercial/tickets.service';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { PresaleReviewService } from '../presale-review.service';
import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { TicketDelPedidoComponent } from './ticket-del-pedido.component';

/** `[MCP.94]` A la cajera sin «Tickets de venta» ya no se le manda a Kepler: se le abre su pestaña «Reimprimir ticket». */
const COBRADO = {
  order_id: 'p1', order_code: 'PD-2026-00001', can_write: false, reasons: [], branch: '01', register: 4, opening: null,
  linked_document: '01UD1004-0001234', lines: [], total_with_taxes: 6.15,
};

describe('[MCP.94] ir a Reimprimir ticket', () => {
  function montar<T>(c: Type<T>, claves: Permission[], entradas: Record<string, unknown>): ComponentFixture<T> {
    vi.spyOn(PermissionsService.prototype, 'has').mockImplementation((k) => claves.includes(k as Permission));
    TestBed.configureTestingModule({
      imports: [c],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenPreventaService, useValue: { keplerTicketPreview: () => of(COBRADO) } },
        { provide: PresaleReviewService, useValue: { ticketOf: () => of({ order_id: 'p1', code: 'PD-2026-00001', customer_name: null, reviewed: true, ticket: '01UD1004-0001234' }) } },
        { provide: TicketsService, useValue: {} },
      ],
    });
    const f = TestBed.createComponent(c);
    for (const [k, v] of Object.entries(entradas)) f.componentRef.setInput(k, v);
    f.detectChanges();
    return f;
  }
  const boton = (f: ComponentFixture<unknown>): HTMLButtonElement | undefined =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === 'Ir a Reimprimir ticket');
  const texto = (f: ComponentFixture<unknown>): string => (f.nativeElement as HTMLElement).textContent ?? '';
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  const casos: Array<[string, Type<unknown>, Record<string, unknown>]> = [
    ['el cobro', CobrarKeplerComponent, { orderId: 'p1', cliente: 'CLIENTE DE EJEMPLO' }],
    ['el pedido escaneado', TicketDelPedidoComponent, { folio: 'PD-2026-00001', puedeImprimir: false }],
  ];
  for (const [donde, comp, entradas] of casos) {
    it(`⭐ ${donde}: con la clave de la caja, el botón abre su pestaña`, () => {
      const f = montar(comp, [Permission.PREVENTA_GUIAS_GESTIONAR], entradas);
      const ir = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      boton(f)?.click();
      expect(ir.mock.calls.map((x) => String(x[0]))).toEqual(['/almacen/pedidos/tickets']);
      expect(texto(f)).not.toMatch(/en Kepler: tu usuario|hazlo en Kepler/);
    });

    it(`⛔ ${donde}: sin ninguna clave no hay botón que lo rebote`, () => {
      const f = montar(comp, [], entradas);
      expect(boton(f)).toBeUndefined();
      expect(texto(f)).toMatch(/en Kepler: tu usuario|hazlo en Kepler/);
    });
  }
});
