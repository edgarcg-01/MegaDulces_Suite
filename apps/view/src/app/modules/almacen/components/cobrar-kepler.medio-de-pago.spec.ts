/**
 * `[MCP.74]` «Cobrar en Kepler» pregunta con qué pagó el cliente antes de cobrar (anexo TK §21).
 *
 * Nace sin medio elegido (D-74.3): sin elegir, el botón no cobra; al elegir, el medio viaja con el cobro y la confirmación
 * lo dice; al cambiar de pedido se vuelve a empezar sin elegir. Control: el pedido de $21.64 de la prueba en vivo del
 * 2026-12-05.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import { of } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';

import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { AlmacenPreventaService } from '../almacen-preventa.service';

const LISTO: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-02926', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 143, opened_on: '2026-12-05' }, linked_document: null,
  lines: [{ sku: '10449', description: 'PALETA PAYASO', quantity: 50, unit: 'CJA', unit_factor: 25, amount_with_taxes: 21.64 }],
  total_with_taxes: 21.64,
};
const ESCRITO: PresaleKeplerTicketResponse = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 21.64,
  journal_entry: 4741, journal_table: 'kdc22612',
};

describe('CobrarKeplerComponent · el medio de pago [MCP.74]', () => {
  let cobros: Array<{ id: string; medio: unknown }>;
  let confirmaciones: string[];

  function montar() {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenPreventaService, useValue: {
          keplerTicketPreview: () => of(LISTO),
          keplerTicketCharge: (id: string, _w?: unknown, medio?: unknown) => { cobros.push({ id, medio }); return of(ESCRITO); },
        } },
      ],
    });
    const f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.detectChanges();
    const c = f.debugElement.injector.get(ConfirmationService);
    vi.spyOn(c, 'confirm').mockImplementation((o: Confirmation) => { confirmaciones.push(o.message ?? ''); o.accept?.(); return c; });
    return f;
  }
  const el = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
  const boton = (f: ReturnType<typeof montar>) => el(f).querySelector<HTMLButtonElement>('button.ck-btn-ok')!;
  const opcion = (f: ReturnType<typeof montar>, etiqueta: string) =>
    Array.from(el(f).querySelectorAll<HTMLLabelElement>('.ck-medio-op')).find((l) => (l.textContent ?? '').trim() === etiqueta)!.querySelector('input')!;

  beforeEach(() => { cobros = []; confirmaciones = []; });

  it('ofrece los cuatro medios, sin ninguno elegido, y dice que falta elegir', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    const etiquetas = Array.from(el(f).querySelectorAll('.ck-medio-op')).map((l) => (l.textContent ?? '').trim());
    expect(etiquetas).toEqual(['Efectivo', 'Tarjeta de crédito', 'Tarjeta de débito', 'Transferencia']);
    expect(Array.from(el(f).querySelectorAll<HTMLInputElement>('.ck-medio input')).some((i) => i.checked)).toBe(false);
    expect(el(f).querySelector('.ck-medio legend')?.textContent).toContain('¿Con qué pagó?');
    expect(el(f).textContent).toContain('Elige con qué pagó para poder cobrar');
  });

  it('NEGATIVO: sin elegir, el botón está apagado y ni el toque ni F4 ni la llamada directa cobran', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    expect(boton(f).disabled).toBe(true);
    boton(f).click();
    f.componentInstance.pedirConfirmacion(LISTO);
    f.componentInstance.cobrar();
    expect(confirmaciones).toEqual([]);
    expect(cobros).toEqual([]);
  });

  it('⭐ al elegir transferencia, la confirmación lo dice y el cobro lleva ese medio', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    opcion(f, 'Transferencia').click();
    f.detectChanges();
    expect(boton(f).disabled).toBe(false);
    expect(el(f).textContent).not.toContain('Elige con qué pagó para poder cobrar');
    boton(f).click();
    f.detectChanges();
    expect(confirmaciones[0]).toContain('pagado con transferencia');
    expect(cobros).toEqual([{ id: 'p1', medio: 'transfer' }]);
    expect(el(f).textContent).toContain('Cobrado en Kepler');
  });

  it('cada medio manda su valor', async () => {
    for (const [etiqueta, valor] of [['Efectivo', 'cash'], ['Tarjeta de crédito', 'credit_card'], ['Tarjeta de débito', 'debit_card']] as const) {
      TestBed.resetTestingModule();
      cobros = [];
      const f = montar();
      await f.whenStable();
      f.detectChanges();
      opcion(f, etiqueta).click();
      f.detectChanges();
      boton(f).click();
      expect(cobros).toEqual([{ id: 'p1', medio: valor }]);
    }
  });

  it('otro pedido vuelve a empezar sin medio elegido', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    opcion(f, 'Efectivo').click();
    f.detectChanges();
    expect(f.componentInstance.medio()).toBe('cash');
    f.componentRef.setInput('orderId', 'p2');
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    expect(f.componentInstance.medio()).toBeNull();
    expect(boton(f).disabled).toBe(true);
  });
});
