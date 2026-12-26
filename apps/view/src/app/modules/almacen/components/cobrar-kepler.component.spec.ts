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
import { cantidadDe, errorDeCobro, pesoDe, pesosDe, resultadoDe, vistaDe } from './cobrar-kepler.logica';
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

/**
 * `[MCP.40.3.1b]` El granel. Control: el ticket `0004003` de Kepler cobró el 17067 por 20.86 kg = $1,221.77 con impuestos;
 * el pedido decía 22 kg ($1,288.54).
 */
const SIN_PESAR: PresaleKeplerTicketPreview = {
  ...LISTO, can_write: false, reasons: ['Falta el peso real de 17067'], total_with_taxes: 1288.54,
  lines: [{ line_id: 'l-granel', sku: '17067', description: 'GOMITA A GRANEL', quantity: 22, unit: 'KG', unit_factor: 1, amount_with_taxes: 1288.54, needs_weight: true, ordered_quantity: null }],
};
const PESADO: PresaleKeplerTicketPreview = {
  ...SIN_PESAR, can_write: true, reasons: [], total_with_taxes: 1221.77,
  lines: [{ ...SIN_PESAR.lines[0], quantity: 20.86, amount_with_taxes: 1221.77, ordered_quantity: 22 }],
};

describe('cobrar-kepler.logica · el peso del granel [MCP.40.3.1b]', () => {
  it('un peso es dígitos con punto y hasta 3 decimales; la coma, el cero y el texto no se adivinan', () => {
    expect(pesoDe(' 20.86 ')).toBe(20.86);
    expect(pesoDe('5')).toBe(5);
    for (const mal of ['20,86', '0', '0.000', '-3', '1e3', '20.8601', 'veinte', '', null]) expect(pesoDe(mal)).toBeNull();
  });

  it('los pesos sólo viajan completos: con uno a medias no se manda ninguno', () => {
    const dos = [SIN_PESAR.lines[0], { ...SIN_PESAR.lines[0], line_id: 'l-otro', sku: '17068' }, LISTO.lines[0]];
    expect(pesosDe(dos, { 'l-granel': '20.86' })).toEqual({ completos: false, weights: [] });
    expect(pesosDe(dos, { 'l-granel': '20.86', 'l-otro': '3,5' })).toEqual({ completos: false, weights: [] });
    expect(pesosDe(dos, { 'l-granel': '20.86', 'l-otro': '3.5' })).toEqual({ completos: true, weights: [{ line_id: 'l-granel', kg: 20.86 }, { line_id: 'l-otro', kg: 3.5 }] });
    // Sin granel no hay nada que pesar, y eso es estar completo.
    expect(pesosDe(LISTO.lines, {})).toEqual({ completos: true, weights: [] });
  });

  it('el renglón dice si está pesado y qué decía el pedido', () => {
    expect(cantidadDe(SIN_PESAR.lines[0])).toBe('22 kg en el pedido, sin pesar');
    expect(cantidadDe(PESADO.lines[0])).toBe('20.86 kg pesados (el pedido decía 22 kg)');
  });
});

describe('CobrarKeplerComponent · [MCP.40.3.1]', () => {
  let previa: () => Observable<PresaleKeplerTicketPreview>;
  let cobro: () => Observable<PresaleKeplerTicketResponse>;
  let cobros: string[];
  let previasCon: unknown[];
  let cobrosCon: unknown[];

  function montar() {
    TestBed.configureTestingModule({
      imports: [CobrarKeplerComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenPreventaService, useValue: {
          keplerTicketPreview: (_id: string, w?: unknown) => { previasCon.push(w ?? []); return previa(); },
          keplerTicketCharge: (id: string, w?: unknown) => { cobros.push(id); cobrosCon.push(w ?? []); return cobro(); },
        } },
      ],
    });
    const f = TestBed.createComponent(CobrarKeplerComponent);
    f.componentRef.setInput('orderId', 'p1');
    f.detectChanges();
    return f;
  }
  const texto = (f: { nativeElement: unknown }): string => ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  /** [MCP.74] Antes de cobrar se elige con qué pagó; estas pruebas cobran en efectivo, como hasta hoy. */
  function elegirEfectivo(f: ReturnType<typeof montar>): void {
    Array.from((f.nativeElement as HTMLElement).querySelectorAll<HTMLLabelElement>('.ck-medio-op'))
      .find((l) => (l.textContent ?? '').trim() === 'Efectivo')!.querySelector('input')!.click();
    f.detectChanges();
  }
  /** Acepta la confirmación sin pasar por el DOM del diálogo: lo que se prueba es qué pasa al aceptar. */
  function aceptar(f: ReturnType<typeof montar>): void {
    const c = f.debugElement.injector.get(ConfirmationService);
    vi.spyOn(c, 'confirm').mockImplementation((o) => { o.accept?.(); return c; });
  }

  beforeEach(() => {
    cobros = [];
    previasCon = [];
    cobrosCon = [];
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
    expect(t).toContain('apertura 143 del 5 dic');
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
    elegirEfectivo(f); // [MCP.74] sin medio elegido no se cobra (D-74.3)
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
    elegirEfectivo(f); // [MCP.74] sin medio elegido no se cobra (D-74.3)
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
    elegirEfectivo(f); // [MCP.74] sin medio elegido no se cobra (D-74.3)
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
    elegirEfectivo(f); // [MCP.74] sin medio elegido no se cobra (D-74.3)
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

  describe('el granel [MCP.40.3.1b]', () => {
    const el = (f: ReturnType<typeof montar>): HTMLElement => f.nativeElement as HTMLElement;
    const campo = (f: ReturnType<typeof montar>): HTMLInputElement => el(f).querySelector<HTMLInputElement>('.ck-peso-in input')!;
    const calcular = (f: ReturnType<typeof montar>): HTMLButtonElement | null => el(f).querySelector<HTMLButtonElement>('.ck-pesos button[type=submit]');
    function teclear(f: ReturnType<typeof montar>, v: string): void {
      campo(f).value = v;
      campo(f).dispatchEvent(new Event('input'));
      f.detectChanges();
    }

    it('sin pesar: pide el peso de cada renglón suelto, dice lo que decía el pedido y NO ofrece cobrar', async () => {
      previa = () => of(SIN_PESAR);
      const f = montar();
      await f.whenStable();
      f.detectChanges();
      expect(texto(f)).toContain('Falta el peso real de 17067');
      expect(texto(f)).toContain('el pedido dice 22 kg');
      expect(campo(f)).toBeTruthy();
      expect(campo(f).getAttribute('inputmode')).toBe('decimal');
      expect(calcular(f)!.disabled).toBe(true);
      expect(el(f).querySelector('.ck-pesos ~ button.ck-btn-ok, section > button.ck-btn-ok')).toBeNull();
      expect(texto(f)).not.toContain('Cobrar en Kepler ·');
    });

    it('con coma no calcula y dice cómo escribirlo; con punto pregunta al servidor CON el peso y cobra CON el mismo', async () => {
      let pesado = false;
      previa = () => of(pesado ? PESADO : SIN_PESAR);
      const f = montar();
      await f.whenStable();
      f.detectChanges();
      teclear(f, '20,86');
      expect(calcular(f)!.disabled).toBe(true);
      expect(texto(f)).toContain('Escríbelo con punto, como 20.86');
      teclear(f, '20.86');
      expect(calcular(f)!.disabled).toBe(false);
      pesado = true;
      calcular(f)!.click();
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
      expect(previasCon.at(-1)).toEqual([{ line_id: 'l-granel', kg: 20.86 }]);
      expect(texto(f)).toContain('Listo para cobrar');
      expect(texto(f)).toContain('$1,221.77 con impuestos');
      expect(texto(f)).toContain('20.86 kg pesados (el pedido decía 22 kg)');
      aceptar(f);
      elegirEfectivo(f); // [MCP.74] sin medio elegido no se cobra (D-74.3)
      el(f).querySelector<HTMLButtonElement>('button.ck-btn-ok:not([type=submit])')!.click();
      f.detectChanges();
      expect(cobrosCon).toEqual([[{ line_id: 'l-granel', kg: 20.86 }]]);
    });

    it('cambiar el peso ya calculado quita el botón de cobrar hasta volver a calcular, y cobrar() no manda nada', async () => {
      previa = () => of(PESADO);
      const f = montar();
      await f.whenStable();
      f.detectChanges();
      teclear(f, '20.86');
      calcular(f)!.click();
      f.detectChanges();
      await f.whenStable();
      f.detectChanges();
      expect(el(f).querySelector('button.ck-btn-ok:not([type=submit])')).toBeTruthy();
      teclear(f, '19.5');
      expect(el(f).querySelector('button.ck-btn-ok:not([type=submit])')).toBeNull();
      expect(calcular(f)).toBeTruthy();
      f.componentInstance.cobrar();
      expect(cobros).toEqual([]);
    });
  });

  it('[MCP.70] D-70.2 el ticket ya está en Kepler sin ligar: «Ligar el ticket» lo liga por el mismo cobro, sin pesos ni confirmación de dinero', async () => {
    previa = () => of({ ...LISTO, can_write: false, reasons: ['Kepler ya tiene el ticket 01UD1004-0004013 de este pedido: se liga, no se escribe otro'], ticket_to_link: '01UD1004-0004013' });
    const respuesta = new Subject<PresaleKeplerTicketResponse>();
    cobro = () => respuesta.asObservable();
    const f = montar();
    await f.whenStable();
    f.detectChanges();
    const confirmar = vi.spyOn(f.debugElement.injector.get(ConfirmationService), 'confirm');
    const boton = (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ck-btn-ok');
    expect(boton?.textContent).toContain('Ligar el ticket 01UD1004-0004013');
    boton!.click();
    // El segundo toque, mientras el servidor no contesta, no manda otro.
    boton!.click();
    respuesta.next({ status: 'ya_estaba', order_id: 'p1', folio_digital: '01UD1004-0004013' });
    respuesta.complete();
    f.detectChanges();
    expect(confirmar).not.toHaveBeenCalled();
    expect(cobros).toEqual(['p1']);
    expect(cobrosCon).toEqual([[]]);
    expect(texto(f)).toContain('01UD1004-0004013');
  });
});
