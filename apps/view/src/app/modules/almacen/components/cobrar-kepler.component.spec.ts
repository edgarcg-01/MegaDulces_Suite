/**
 * `[MCP.40.3.1]` «Cobrar en Kepler» en Revisión de pedidos: lo que la cajera lee con cada respuesta del servidor, y que un
 * toque de más no cobra dos veces.
 *
 * El control es la prueba en vivo del 2026-12-05 (anexo TK §3.1b): pedido de $21.64 con impuestos en la caja 4 de Padre
 * Hidalgo, ticket `01UD1004-0004012` y factura `UD1201-0003461`.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ConfirmationService } from 'primeng/api';
import { Subject, of, throwError, type Observable } from 'rxjs';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';

import { CobrarKeplerComponent } from './cobrar-kepler.component';
import { cantidadDe, errorDeCobro, resultadoDe, vistaDe } from './cobrar-kepler.logica';
import { AlmacenPreventaService } from '../almacen-preventa.service';

const LISTO: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-02926', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 143, opened_on: '2026-12-05' }, linked_document: null,
  lines: [
    { sku: '10449', description: 'PALETA PAYASO', quantity: 50, unit: 'CJA', unit_factor: 25, amount_with_taxes: 15.5 },
    { sku: '20871', description: 'CHICLE BOLA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 6.14 },
  ],
  total_with_taxes: 21.64,
};
const ESCRITO: PresaleKeplerTicketResponse = {
  status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0004012', invoice: 'UD1201-0003461', total_with_taxes: 21.64,
  journal_entry: 4741, journal_table: 'kdc22612',
};

describe('cobrar-kepler.logica · [MCP.40.3.1]', () => {
  it('con liga dice «cobrado» aunque el servidor conteste can_write: false con motivos', () => {
    expect(vistaDe({ ...LISTO, can_write: false, reasons: ['El pedido ya tiene un documento ligado'], linked_document: '01UD1004-0004012' }))
      .toEqual({ tipo: 'cobrado', folio: '01UD1004-0004012' });
  });

  it('sin liga y sin permiso de la compuerta, trae TODOS los motivos', () => {
    const v = vistaDe({ ...LISTO, can_write: false, reasons: ['La caja 4 no está abierta en Kepler', 'Falta el peso real de 30112'] });
    expect(v).toEqual({ tipo: 'no_se_puede', motivos: ['La caja 4 no está abierta en Kepler', 'Falta el peso real de 30112'] });
  });

  it('un «no se puede» sin motivos no se dibuja vacío: lo declara', () => {
    const v = vistaDe({ ...LISTO, can_write: false, reasons: [] });
    expect(v.tipo).toBe('no_se_puede');
    expect(v.tipo === 'no_se_puede' && v.motivos.length).toBe(1);
  });

  it('la cantidad dice su unidad: 50 con factor 25 son 2 CJA; sin factor no se convierte', () => {
    expect(cantidadDe(LISTO.lines[0])).toBe('2 CJA');
    expect(cantidadDe(LISTO.lines[1])).toBe('3 en unidad base');
    expect(cantidadDe({ ...LISTO.lines[0], unit_factor: null })).toBe('50 en unidad base (se vende por CJA)');
  });

  it('el resultado escrito deja el ticket, la factura y el total con impuestos', () => {
    const r = resultadoDe(ESCRITO, (n) => `$${n.toFixed(2)}`);
    expect(r.tono).toBe('ok');
    expect(r.datos).toEqual([
      { etiqueta: 'Ticket', valor: '01UD1004-0004012' },
      { etiqueta: 'Factura no fiscal', valor: 'UD1201-0003461' },
      { etiqueta: 'Total con impuestos', valor: '$21.64' },
    ]);
  });

  it('un error sin respuesta NO afirma que no se cobró; el 403 sí, y el 409 trae el folio de Kepler', () => {
    expect(errorDeCobro({ status: 0 })).toContain('Puede que el ticket sí se haya escrito');
    expect(errorDeCobro({ status: 500, error: { message: 'falló' } })).toContain('Puede que el ticket sí se haya escrito');
    expect(errorDeCobro({ status: 403 })).toContain('No se escribió nada');
    expect(errorDeCobro({ status: 409, error: { message: 'Kepler ya tiene el ticket 01UD1004-0004013 de este pedido' } }))
      .toBe('Kepler ya tiene el ticket 01UD1004-0004013 de este pedido');
  });
});

describe('CobrarKeplerComponent · [MCP.40.3.1]', () => {
  let previa: () => Observable<PresaleKeplerTicketPreview>;
  let cobro: () => Observable<PresaleKeplerTicketResponse>;
  let cobros: string[];

  function montar() {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenPreventaService, useValue: {
          keplerTicketPreview: () => previa(),
          keplerTicketCharge: (id: string) => { cobros.push(id); return cobro(); },
        } },
      ],
    });
    const f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.detectChanges();
    return f;
  }
  const texto = (f: { nativeElement: unknown }): string => ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  /** Acepta la confirmación sin pasar por el DOM del diálogo: lo que se prueba es qué pasa al aceptar. */
  function aceptar(f: ReturnType<typeof montar>): void {
    const c = f.debugElement.injector.get(ConfirmationService);
    vi.spyOn(c, 'confirm').mockImplementation((o) => { o.accept?.(); return c; });
  }

  beforeEach(() => {
    cobros = [];
    previa = () => of(LISTO);
    cobro = () => of(ESCRITO);
  });

  it('listo: dice el total con impuestos, la sucursal por su nombre, la caja y la apertura, y ofrece UN botón', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Listo para cobrar');
    expect(t).toContain('$21.64 con impuestos');
    expect(t).toContain('Padre Hidalgo · caja 4');
    expect(t).not.toContain('01 · caja');
    expect(t).toContain('apertura 143 del 2026-12-05');
    expect(t).toContain('2 CJA');
    expect((f.nativeElement as HTMLElement).querySelectorAll('button.ck-btn-ok').length).toBe(1);
  });

  it('no se puede: muestra todos los motivos y NO ofrece cobrar', async () => {
    previa = () => of({ ...LISTO, can_write: false, reasons: ['La caja 4 no está abierta en Kepler', 'Cobrar en Kepler está apagado en la 01'] });
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    const t = texto(f);
    expect(t).toContain('Todavía no se puede cobrar en Kepler');
    expect(t).toContain('La caja 4 no está abierta en Kepler');
    expect(t).toContain('Cobrar en Kepler está apagado en la 01');
    expect((f.nativeElement as HTMLElement).querySelector('button.ck-btn-ok')).toBeNull();
  });

  it('ya ligado: dice el folio y no ofrece cobrar', async () => {
    previa = () => of({ ...LISTO, can_write: false, reasons: ['ya ligado'], linked_document: '01UD1004-0004012' });
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    expect(texto(f)).toContain('Este pedido ya está cobrado en Kepler');
    expect(texto(f)).toContain('01UD1004-0004012');
    expect((f.nativeElement as HTMLElement).querySelector('button.ck-btn-ok')).toBeNull();
  });

  it('cobrar: deja el ticket y la factura en pantalla y avisa a quien lo aloja', async () => {
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    aceptar(f);
    const avisos: string[] = [];
    f.componentInstance.cobrado.subscribe((x) => avisos.push(x));
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ck-btn-ok')!.click();
    f.detectChanges();
    expect(cobros).toEqual(['p1']);
    expect(avisos).toEqual(['01UD1004-0004012']);
    const t = texto(f);
    expect(t).toContain('Cobrado en Kepler');
    expect(t).toContain('01UD1004-0004012');
    expect(t).toContain('UD1201-0003461');
    expect(t).toContain('Total con impuestos');
  });

  it('dos toques mientras Kepler contesta son UN cobro, y el botón se apaga en el primero', async () => {
    const pendiente = new Subject<PresaleKeplerTicketResponse>();
    cobro = () => pendiente;
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    aceptar(f);
    const boton = (): HTMLButtonElement => (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ck-btn-ok')!;
    boton().click();
    f.detectChanges();
    expect(boton().disabled).toBe(true);
    f.componentInstance.cobrar();
    f.componentInstance.pedirConfirmacion(LISTO);
    expect(cobros).toEqual(['p1']);
    pendiente.next(ESCRITO);
    pendiente.complete();
  });

  it('rechazado por el servidor: dice los motivos y deja volver a preguntar', async () => {
    cobro = () => of({ status: 'rechazado', order_id: 'p1', reasons: ['Ya se escribió el tope de hoy (1)'] });
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    aceptar(f);
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ck-btn-ok')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('No se cobró en Kepler');
    expect(texto(f)).toContain('Ya se escribió el tope de hoy (1)');
    expect(texto(f)).toContain('Volver a preguntar');
  });

  it('sin respuesta al cobrar: no ofrece cobrar otra vez, manda a volver a preguntar', async () => {
    cobro = () => throwError(() => ({ status: 0 }));
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    aceptar(f);
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ck-btn-ok')!.click();
    f.detectChanges();
    expect(texto(f)).toContain('Puede que el ticket sí se haya escrito');
    expect((f.nativeElement as HTMLElement).querySelector('button.ck-btn-ok')).toBeNull();
  });

  it('la vista previa falla: se dice, no se dibuja como «no se puede»', async () => {
    previa = () => throwError(() => ({ status: 403 }));
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    expect(texto(f)).toContain('No se pudo preguntar si se puede cobrar');
    expect(texto(f)).not.toContain('Todavía no se puede cobrar');
  });
});
