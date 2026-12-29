/** `[MCP.89]` El cliente con dos registros en Kepler: la cajera elige a cuál se carga antes de cobrar. */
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
  customer_records: [
    { code: '90001', name: 'ABARROTES PRUEBA', phone: '3510000000', rfc: 'AAA010101AAA', address: 'CALLE 1', last_purchase: '2026-12-20', from_order: true },
    { code: '90002', name: 'ABARROTES PRUEBA', phone: null, rfc: '', address: null, last_purchase: null, from_order: false },
  ],
};
const ESCRITO: PresaleKeplerTicketResponse = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 21.64,
  journal_entry: 4741, journal_table: 'kdc22612',
};

describe('CobrarKeplerComponent · a qué registro se carga [MCP.89]', () => {
  let cobros: Array<{ id: string; medio: unknown; registro: unknown }>;
  let previa: PresaleKeplerTicketPreview;
  let confirmaciones: string[];

  function montar() {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenPreventaService, useValue: {
          keplerTicketPreview: () => of(previa),
          keplerTicketCharge: (id: string, _w?: unknown, medio?: unknown, registro?: unknown) => { cobros.push({ id, medio, registro }); return of(ESCRITO); },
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
  const radio = (f: ReturnType<typeof montar>, grupo: string, i: number) => el(f).querySelectorAll<HTMLInputElement>(`input[name="${grupo}"]`)[i];
  const tocar = async (f: ReturnType<typeof montar>, grupo: string, i: number) => { radio(f, grupo, i).click(); await f.whenStable(); f.detectChanges(); };

  beforeEach(() => { cobros = []; confirmaciones = []; previa = LISTO; });

  it('⭐ pregunta con lo que distingue a cada uno, sin ninguno elegido', async () => {
    const f = montar(); await f.whenStable(); f.detectChanges();
    const ops = Array.from(el(f).querySelectorAll('.ck-registro-op')).map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(ops[0]).toContain('Clave 90001 · ABARROTES PRUEBA');
    expect(ops[0]).toContain('El del pedido');
    expect(ops[0]).toMatch(/RFC AAA010101AAA · CALLE 1 · Tel\. 3510000000 · Última compra: 20 dic/);
    expect(ops[1]).toContain('Sin RFC propio · Sin compras recientes a la vista');
    expect([0, 1].some((i) => radio(f, 'ck-registro', i).checked)).toBe(false);
    expect(el(f).textContent).toContain('Elige el registro para poder cobrar');
  });

  it('NEGATIVO: con el pago elegido y sin registro no cobra, ni por llamada directa', async () => {
    const f = montar(); await f.whenStable(); f.detectChanges();
    await tocar(f, 'ck-medio', 0);
    expect(boton(f).disabled).toBe(true);
    f.componentInstance.pedirConfirmacion(previa);
    f.componentInstance.cobrar();
    expect([cobros.length, confirmaciones.length]).toEqual([0, 0]);
  });

  it('⭐ al elegir, la confirmación dice la clave y el cobro la manda', async () => {
    const f = montar(); await f.whenStable(); f.detectChanges();
    await tocar(f, 'ck-registro', 1);
    await tocar(f, 'ck-medio', 0);
    boton(f).click();
    expect(confirmaciones[0]).toContain('Se carga a la clave 90002, ABARROTES PRUEBA.');
    expect(cobros).toEqual([{ id: 'p1', medio: 'cash', registro: '90002' }]);
  });

  it('otro pedido vuelve a empezar sin elegir', async () => {
    const f = montar(); await f.whenStable(); f.detectChanges();
    await tocar(f, 'ck-registro', 1);
    f.componentRef.setInput('orderId', 'p2'); f.detectChanges(); await f.whenStable(); f.detectChanges();
    expect(f.componentInstance.registro()).toBeNull();
  });

  it('con un solo registro no pregunta y no manda ninguno', async () => {
    previa = { ...LISTO, customer_records: undefined };
    const f = montar(); await f.whenStable(); f.detectChanges();
    expect(el(f).querySelector('.ck-registro')).toBeNull();
    await tocar(f, 'ck-medio', 0);
    boton(f).click();
    expect(cobros).toEqual([{ id: 'p1', medio: 'cash', registro: undefined }]);
    expect(confirmaciones[0]).not.toContain('Se carga a la clave');
  });
});
