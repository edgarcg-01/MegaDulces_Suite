/** `[PQ.112.23]` Una orden que no avanza (DR46): qué pasó, quién la resuelve y, si le toca a quien mira, la respuesta. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrdenDetenidaDetalle, ProductoQueYaEntro } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { AndenOrdenDetenidaComponent } from './anden-orden-detenida.component';

const p = (sku: string, base: number | null, en_kepler: number, x: Partial<ProductoQueYaEntro> = {}): ProductoQueYaEntro => ({
  sku, nombre: `GLOBO ${sku}`, unidad_base: 'PAQ', en_kepler, oc: '0000701', entrada: '0000501', repetido_en: null, fuera_de_oc: false,
  escaneado: base == null ? null : { base, cajas: Math.floor(base / 100), por_caja: 100, sueltas: base % 100 }, ...x,
});
/** Cerrada con 4 productos que ya habían entrado con otras dos órdenes: 2 iguales (1 repetido) y 2 distintos. */
const ENTRO: OrdenDetenidaDetalle = {
  sucursal: '01', folio: '0000700', doc_date: '2026-10-21', proveedor_nombre: 'GLOBOS DEL VALLE SA DE CV', estado: 'detenida', motivo: 'entro_con_otra', desde: '2026-12-28T19:06:00.000Z',
  le_toca: { a: 'compras', nombre: null }, avisada: true, vale: null, cerrada: { por: 'Ana P.', at: '2026-12-28T19:06:00.000Z' },
  avance: { completos: 2, productos: 6, escaneados: 4, de_mas: 0, cajas: null },
  con: [{ oc: '0000701', entrada: '0000501', fecha: '2026-12-17', productos: 3 }, { oc: '0000702', entrada: '0000502', fecha: '2026-12-17', productos: 1 }],
  ya_entraron: [p('A1', 100, 50), p('A2', 107, 170, { fuera_de_oc: true }), p('A3', 250, 250, { repetido_en: '0000701' }), p('A4', 200, 200, { oc: '0000702', entrada: '0000502' })],
  pide: { total: 6, escaneados: 3, faltan: [{ sku: 'B1', nombre: 'CANICA' }, { sku: 'B2', nombre: 'VARITA' }, { sku: 'B3', nombre: null }] }, puede_contestar: false,
};

describe('AndenOrdenDetenidaComponent', () => {
  let fixture: ComponentFixture<AndenOrdenDetenidaComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let salio: Array<[string, unknown]>;
  const el = () => fixture.nativeElement as HTMLElement;
  const ver = () => fixture.detectChanges();
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const botones = () => Array.from(el().querySelectorAll('button'));
  const tocar = (t: string) => { botones().find((b) => b.textContent?.includes(t))!.click(); ver(); };
  const responder = (v: string) => { el().querySelector<HTMLInputElement>(`input[value="${v}"]`)!.dispatchEvent(new Event('change')); ver(); };

  function montar(o: Partial<OrdenDetenidaDetalle> = {}, entradas: Record<string, unknown> = {}): void {
    api['detenida'].mockReturnValue(of({ ...ENTRO, ...o }));
    fixture = TestBed.createComponent(AndenOrdenDetenidaComponent);
    salio = [];
    for (const k of ['volver', 'abrir', 'verOtra', 'otra', 'resuelta', 'yaEntro'] as const) (fixture.componentInstance[k] as { subscribe(f: (x: unknown) => void): unknown }).subscribe((x) => salio.push([k, x]));
    for (const [k, v] of Object.entries({ folio: '0000700', sucursal: '01', volverA: 'Detenidas', ...entradas })) fixture.componentRef.setInput(k, v);
    ver();
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T18:00:00.000Z'));
    api = { detenida: vi.fn(), documento: vi.fn(), mismaMercancia: vi.fn(() => of({ respuesta: 'misma', a: [{ oc: '0000701', productos: 3, por_contar: 2 }, { oc: '0000702', productos: 1, por_contar: 0 }], repetidos: 1 })) };
    await TestBed.configureTestingModule({ imports: [AndenOrdenDetenidaComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
  });
  afterEach(() => { fixture?.destroy(); vi.useRealTimers(); });

  it('⭐ quien recibe: qué pasó, con qué órdenes entró y que ya no le toca nada; ⛔ sin nada que contestar', () => {
    montar();
    for (const t of ['Parece que ya había entrado', 'Ana P. cerró aquí 4 productos el 28 dic.', 'Los mismos 4 habían entrado a Kepler el 17 dic con otras 2 órdenes', '3 con la OC 0000701', '1 con la OC 0000702', 'Compras ya tiene el aviso.', 'A ti no te toca nada por ahora.']) expect(texto()).toContain(t);
    expect(el().querySelector('input[type=radio]')).toBeNull();
    expect(el().querySelector('app-anden-titulo')!.textContent).toContain('Detenidas');
  });

  it('⭐ las cantidades que no coinciden, en una tabla, y las repetidas aparte', () => {
    montar();
    expect(Array.from(el().querySelectorAll('tbody tr')).map((r) => Array.from(r.children).map((c) => c.textContent))).toEqual([['GLOBO A1', '100', '50'], ['GLOBO A2', '107', '170']]);
    expect(texto()).toContain('2 tienen la misma cantidad. 2 no:');
    expect(texto()).toContain('1 está escaneado dos veces: aquí y en la OC 0000701.');
    expect(texto()).toContain('Esta orden pide 6 productos. 3 están entre los 4 escaneados y 3 no. El otro escaneado no lo pide.');
  });

  it('⭐ la lista completa cuadra con lo escaneado, y «←» regresa a la orden', () => {
    montar();
    tocar('Ver los 4 productos');
    expect(el().querySelectorAll('li').length).toBe(4);
    expect(texto()).toContain('1 caja de 100 + 7 sueltos · en Kepler 170 · entró con la OC 0000701 · esta orden no lo pide');
    fixture.componentInstance.atras();
    ver();
    tocar('Ver los 3 que faltan');
    expect(Array.from(el().querySelectorAll('.rc-fila-t')).map((x) => x.textContent)).toEqual(['CANICA', 'VARITA', 'B3']);
    fixture.componentInstance.atras();
    expect(salio).toEqual([]);
  });

  it('⭐⭐ a quien decide se le dice qué va a pasar antes de contestar, y ⛔ sin escoger no contesta nada', () => {
    montar({ puede_contestar: true }, { paraCompras: true });
    expect(texto()).toContain('Te toca decidir: ¿es la misma mercancía?');
    expect(texto()).toContain('Kepler se queda como está. Lo escaneado pasa a las OC 0000701 y 0000702. Lo repetido se quita. A Recepción le llega contar los 2 distintos. Esta orden vuelve a Por llegar.');
    expect(botones().find((b) => b.textContent?.includes('Elige una respuesta'))!.disabled).toBe(true);
    responder('misma');
    tocar('Es la misma');
    expect(api['mismaMercancia']).toHaveBeenCalledWith('0000700', { sucursal: '01', respuesta: 'misma', request_key: expect.any(String) });
  });

  it('⭐ después de contestar dice qué se hizo; ⛔ si no contestó el servidor, repetir manda la misma llave', async () => {
    montar({ puede_contestar: true }, { paraCompras: true });
    responder('misma');
    api['mismaMercancia'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    await fixture.componentInstance.contestar();
    ver();
    expect(el().querySelector('[role=alert]')).toBeTruthy();
    await fixture.componentInstance.contestar();
    ver();
    const [a, b] = api['mismaMercancia'].mock.calls.map((c) => (c[1] as { request_key: string }).request_key);
    expect(a).toBe(b);
    for (const t of ['Quedó como la misma mercancía', '3 productos pasaron a la OC 0000701; faltan contar 2.', '1 producto pasó a la OC 0000702.', 'Se quitó 1 que estaba escaneado dos veces.', 'Kepler no cambió.']) expect(texto()).toContain(t);
    expect(salio).toContainEqual(['resuelta', undefined]);
  });

  it('nadie la escaneó: se compara lo que pide, sin hablar de lo escaneado', () => {
    montar({ cerrada: null, avance: null, con: [ENTRO.con[0]], ya_entraron: [p('A1', null, 30), p('A2', null, 10)], pide: { total: 2, escaneados: 0, faltan: [] } });
    expect(texto()).toContain('Su mercancía ya entró');
    expect(texto()).toContain('De los 2 productos que pide, 2 entraron a Kepler el 17 dic con otra orden:');
    expect(texto()).toContain('Todos entraron con esa mercancía.');
    expect(texto()).not.toContain('escaneado');
    expect(el().querySelector('table')).toBeNull();
  });

  it('⭐ abierta y con la mercancía en otra orden: la cambia quien la escaneó', async () => {
    montar({ estado: 'recibiendo', motivo: 'cambiar_de_orden', cerrada: null, puede_contestar: true, le_toca: { a: 'tu', nombre: null }, con: [ENTRO.con[0]] });
    expect(texto()).toContain('Entró con otra orden');
    responder('misma');
    api['mismaMercancia'].mockReturnValueOnce(of({ respuesta: 'misma', a: [{ oc: '0000701', productos: 4, por_contar: 2 }], repetidos: 0 }));
    await fixture.componentInstance.contestar();
    ver();
    tocar('Seguir con la OC 0000701');
    expect(salio).toContainEqual(['abrir', '0000701']);
  });

  it('⭐ recién cerrada, mientras se escribe su entrada: se dice qué hice, se pregunta sola, y al entrar cambia de pantalla', () => {
    montar({ motivo: 'por_escribir', le_toca: { a: 'suite', nombre: null }, con: [], ya_entraron: [], pide: { total: 0, escaneados: 0, faltan: [] }, vale: { folio: '0001200', fecha: '2026-12-31' } }, { cerreYo: true });
    expect(texto()).toContain('Cerraste la recepción');
    expect(texto()).toContain('Vale 0001200');
    expect(botones().some((b) => b.textContent?.includes('Recibir otra'))).toBe(true);
    api['detenida'].mockReturnValue(of({ ...ENTRO, estado: 'completada', motivo: null }));
    vi.advanceTimersByTime(10_000);
    expect(salio).toContainEqual(['yaEntro', undefined]);
  });

  it('⛔ lo cerrado no se vuelve a recibir: sólo se reimprime; y desde Compras ni eso', () => {
    montar({ motivo: 'sin_vale', con: [], ya_entraron: [], pide: { total: 0, escaneados: 0, faltan: [] } });
    expect(botones().some((b) => /Seguir recibiendo|^\s*Recibir\s*$/.test(b.textContent ?? ''))).toBe(false);
    expect(botones().some((b) => b.textContent?.includes('Reimprimir etiquetas'))).toBe(true);
    fixture.destroy();
    montar({ motivo: 'sin_vale', con: [], ya_entraron: [], pide: { total: 0, escaneados: 0, faltan: [] } }, { paraCompras: true });
    expect(botones().some((b) => b.textContent?.includes('Reimprimir etiquetas'))).toBe(false);
  });

  it('si no carga, lo dice y se reintenta', () => {
    api['detenida'].mockReturnValue(throwError(() => ({ status: 500 })));
    fixture = TestBed.createComponent(AndenOrdenDetenidaComponent);
    fixture.componentRef.setInput('folio', '0000700');
    fixture.componentRef.setInput('sucursal', '01');
    ver();
    expect(texto()).toContain('No se pudo cargar la orden');
    api['detenida'].mockReturnValue(of(ENTRO));
    tocar('Reintentar');
    expect(texto()).toContain('Parece que ya había entrado');
  });
});
