/** `[PQ.112.23]` Una orden que ya no espera nada (DR46): si llegó completa, qué llegó distinto, o por qué no se recibe. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiferenciaConLoPedido, OrdenDeEntradaDetalle } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { AndenOrdenHechaComponent } from './anden-orden-hecha.component';

const en = (cajas: number, por = 10) => ({ cajas, sueltas: 0, kilos: null, base: cajas * por });
const COMPLETA: OrdenDeEntradaDetalle = {
  sucursal: '01', folio: '0000800', doc_date: '2026-12-20', proveedor_nombre: 'CEREALES DEL VALLE SA DE CV', estado: 'completada',
  vales: [{ folio: '0001200', fecha: '2026-12-30' }], entradas: [{ folio: '0001100', fecha: '2026-12-30', de_la_suite: true }],
  recibio: ['Ana P.'], cerrada: { por: 'Ana P.', at: '2026-12-31T17:10:00.000Z' },
  productos: [
    { sku: 'Q1', nombre: 'HOJUELA', base: 100, unidad_base: 'PAQ', cantidad: en(10), caducidades: [{ caducidad: '2027-06-30', cajas: 10 }] },
    { sku: 'Q2', nombre: 'GRANOLA', base: 40, unidad_base: 'PAQ', cantidad: en(4), caducidades: [{ caducidad: '2027-06-30', cajas: 4 }] },
  ],
  contra_lo_pedido: { llegaron: 2, pedidos: 2, de_menos: 0, de_mas: 0, sin_comparar: 0 }, de_menos: [], de_mas: [],
};
const dif = (sku: string, pedido: number, llego: number, x: Partial<DiferenciaConLoPedido> = {}): DiferenciaConLoPedido =>
  ({ sku, nombre: `CHICLE ${sku}`, unidad_base: 'PAQ', pedido: pedido * 10, llego: llego * 10, pedido_en: en(pedido), llego_en: en(llego), en_vale: llego * 10, ...x });
const DISTINTA: OrdenDeEntradaDetalle = {
  ...COMPLETA, avisada: true, contra_lo_pedido: { llegaron: 2, pedidos: 3, de_menos: 1, de_mas: 1, sin_comparar: 0 },
  de_menos: [dif('M1', 20, 8)], de_mas: [dif('S1', 10, 21)],
  productos: [COMPLETA.productos[0], { sku: 'M1', nombre: 'CHICLE M1', base: 80, unidad_base: 'PAQ', cantidad: en(8), caducidades: [] }, { sku: 'S1', nombre: 'CHICLE S1', base: 210, unidad_base: 'PAQ', cantidad: en(21), caducidades: [] }],
};

describe('AndenOrdenHechaComponent', () => {
  let fixture: ComponentFixture<AndenOrdenHechaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let salio: Array<[string, unknown]>;
  const el = () => fixture.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const botones = () => Array.from(el().querySelectorAll('button'));
  const tocar = (t: string) => { botones().find((b) => b.textContent?.includes(t))!.click(); fixture.detectChanges(); };

  function montar(o: OrdenDeEntradaDetalle, entradas: Record<string, unknown> = {}): void {
    api['entrada'].mockReturnValue(of(o));
    fixture = TestBed.createComponent(AndenOrdenHechaComponent);
    salio = [];
    for (const k of ['volver', 'otra', 'abrir', 'verOtra'] as const) (fixture.componentInstance[k] as { subscribe(f: (x: unknown) => void): unknown }).subscribe((x) => salio.push([k, x]));
    for (const [k, v] of Object.entries({ folio: o.folio, sucursal: '01', ...entradas })) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T18:00:00.000Z'));
    api = { entrada: vi.fn(), avisarCamion: vi.fn(), documento: vi.fn(() => of({ clase: 'vale', folio: '0001200', fecha: '2026-12-30', proveedor_nombre: 'X', renglones: [{ sku: 'Q1', nombre: 'HOJUELA', cantidad: en(10), base: 100, unidad_base: 'PAQ', como_dice: '10 CJA' }] })) };
    await TestBed.configureTestingModule({ imports: [AndenOrdenHechaComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
  });
  afterEach(() => { fixture?.destroy(); vi.useRealTimers(); });

  it('⭐ recién cerrada: qué hice, que llegó completa contra lo pedido, y «Recibir otra»', () => {
    montar(COMPLETA, { cerreYo: true });
    expect(texto()).toContain('Cerraste la recepción');
    expect(texto()).toContain('Llegó completa: 2 de 2 productos, 14 de 14 cajas.');
    expect(texto()).toContain('Ya entró a Kepler y no falta nada.');
    expect(texto()).toContain('todo caduca en jun 2027');
    tocar('Recibir otra');
    expect(salio).toEqual([['otra', undefined]]);
  });

  it('⭐ sus tres folios se abren', () => {
    montar(COMPLETA);
    expect(Array.from(el().querySelectorAll('nav button')).map((b) => b.textContent)).toEqual(['OC0000800', 'Vale0001200', 'Entrada0001100']);
    tocar('Vale');
    expect(api['documento']).toHaveBeenCalledWith('0000800', '01', 'vale', '0001200');
  });

  it('⭐ distinta: cada producto con lo pedido y lo que llegó, y quién decide', () => {
    montar(DISTINTA);
    expect(texto()).toContain('Llegó distinta a lo pedido');
    expect(texto()).toContain('Llegó de menos 1 producto, 12 cajas');
    expect(texto()).toContain('8 de 20 cajas');
    expect(texto()).toContain('Llegó de más 1 producto, 11 cajas');
    expect(texto()).toContain('21 de 10 cajas');
    expect(texto()).toContain('Compras ya tiene el aviso. Compras decide si vuelve a pedir las 12 cajas que faltaron y si se');
    expect(texto()).toContain('Llegó igual 1 producto');
    expect(texto()).not.toContain('no falta nada');
  });

  it('⛔ lo que no se pudo comparar se dice: no se da por completa', () => {
    montar({ ...COMPLETA, contra_lo_pedido: { llegaron: 1, pedidos: 2, de_menos: 0, de_mas: 0, sin_comparar: 1 } });
    expect(texto()).toContain('1 producto no se pudo comparar con lo pedido.');
    expect(texto()).not.toContain('Llegó completa');
  });

  it('⛔ cancelada en Kepler: no se recibe, desde cuándo, y cuál otra de ese proveedor puede ser', () => {
    montar({
      ...COMPLETA, estado: 'cancelada', vales: [], entradas: [], recibio: [], cerrada: null, productos: [], contra_lo_pedido: null, cancelada_at: '2026-12-30 14:00',
      otras_del_proveedor: [
        { folio: '0000810', estado: 'por_llegar', dias: 5, productos: 3, avance: null, trae: ['HOJUELA', 'GRANOLA'] },
        { folio: '0000811', estado: 'por_llegar', dias: 1, productos: 0, avance: null, trae: [] },
      ],
    });
    expect(texto()).toContain('No la recibas: está cancelada');
    expect(texto()).toContain('Se canceló en Kepler ayer a las 14:00. No tuvo vale ni entrada, y Kepler ya no dice qué pedía.');
    expect(texto()).toContain('¿Llegó el camión? Hay otras 2 de este proveedor');
    expect(texto()).toContain('HOJUELA, GRANOLA');
    // La que no dice qué pide no se puede recibir: no ofrece el botón.
    const [a, b] = Array.from(el().querySelectorAll('article'));
    expect(b.querySelector('button')).toBeNull();
    (a.querySelector('button') as HTMLButtonElement).click();
    expect(salio).toEqual([['abrir', '0000810']]);
    expect(botones().some((x) => x.textContent?.includes('Recibir otra'))).toBe(false);
  });

  it('⛔ la otra orden del proveedor pide lo mismo que en la lista: si lo escaneado entró con otra, no manda a seguir', () => {
    montar({
      ...COMPLETA, estado: 'cancelada', vales: [], entradas: [], recibio: [], cerrada: null, productos: [], contra_lo_pedido: null, cancelada_at: '2026-12-30 14:00',
      otras_del_proveedor: [{ folio: '0000812', estado: 'recibiendo', dias: 5, productos: 1, avance: null, motivo: 'cambiar_de_orden', con: ['0000813'], trae: ['HOJUELA'] }],
    });
    expect(texto()).toContain('Recibiendo · Lo que se escaneó entró con la OC 0000813. Falta pasarlo a esa orden.');
    const b = el().querySelector('article button') as HTMLButtonElement;
    expect(b.textContent).toContain('Cambiar de orden');
    b.click();
    expect(salio).toEqual([['verOtra', { folio: '0000812', como: 'detenida' }]]);
  });

  it('⛔ si tiene algo escaneado sin guardar en este equipo, lo dice y deja terminarlo', () => {
    montar(COMPLETA, { sinGuardar: true });
    expect(texto()).toContain('Este equipo tiene productos escaneados sin guardar de esta orden.');
    expect(texto()).not.toContain('no falta nada');
    tocar('Seguir recibiendo');
    expect(salio).toEqual([['abrir', '0000800']]);
  });

  it('⛔ cerrada pero todavía sin su entrada: no dice que entró, pasa a la pantalla de lo que espera', () => {
    montar({ ...COMPLETA, estado: 'detenida', entradas: [] });
    expect(salio).toEqual([['verOtra', { folio: '0000800', como: 'detenida' }]]);
    expect(texto()).not.toContain('Ya entró');
  });

  it('si no carga, lo dice y se reintenta', () => {
    api['entrada'].mockReturnValue(throwError(() => ({ status: 500 })));
    fixture = TestBed.createComponent(AndenOrdenHechaComponent);
    fixture.componentRef.setInput('folio', '0000800');
    fixture.componentRef.setInput('sucursal', '01');
    fixture.detectChanges();
    expect(texto()).toContain('No se pudo cargar la orden');
  });
});
