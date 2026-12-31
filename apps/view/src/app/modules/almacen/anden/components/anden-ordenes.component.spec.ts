/** `[PQ.112.23]` La entrada de «Recibir compra» (DR46): lo que espera a la persona, lo que se busca y lo que abre cada orden. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EstadoDeLaOrden, OcParaRecibir, OcsParaRecibirResponse } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { AndenOrdenesComponent, type PorDondeIba } from './anden-ordenes.component';

const orden = (folio: string, estado: EstadoDeLaOrden, x: Partial<OcParaRecibir> = {}): OcParaRecibir =>
  ({ folio, estado, doc_date: '2026-12-28', proveedor_nombre: `PROV ${folio}`, productos: 2, recibidos: 0, dias: 2, motivo: null, ...x });
const YO = { a: 'tu' as const, nombre: null };
const avance = (completos: number, productos: number, escaneados = completos) => ({ completos, productos, escaneados, de_mas: 0, cajas: null });
const DETENIDA = orden('0000901', 'detenida', { motivo: 'sin_vale', le_toca: { a: 'compras', nombre: null }, avance: avance(3, 3), desde: '2026-12-28T18:00:00.000Z' });
const MIA = orden('0000902', 'recibiendo', { motivo: 'falta_escanear', le_toca: YO, avance: avance(2, 9), desde: '2026-12-30T18:00:00.000Z' });
const DE_OTRO = orden('0000903', 'recibiendo', { motivo: 'falta_cerrar', le_toca: { a: 'persona', nombre: 'Ana P.' }, avance: avance(4, 4), desde: '2026-12-30T18:00:00.000Z' });
const LLEGA = orden('0000904', 'por_llegar');
const VIEJA = orden('0000905', 'por_llegar', { dias: 74 });
const CUENTA = { por_llegar: 2, recibiendo: 2, detenida: 1, completada: 7, cancelada: 3 };
const resp = (ocs: OcParaRecibir[], x: Partial<OcsParaRecibirResponse> = {}): OcsParaRecibirResponse => ({ sucursal: '01', ocs, tope: 50, has_more: false, cuenta: CUENTA, ...x });
const TODAS = [DETENIDA, MIA, DE_OTRO, LLEGA, VIEJA];

describe('AndenOrdenesComponent', () => {
  let fixture: ComponentFixture<AndenOrdenesComponent>;
  let cmp: AndenOrdenesComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let abiertas: string[];
  const el = () => fixture.nativeElement as HTMLElement;
  const ver = () => fixture.detectChanges();
  /** Lo que se ve: la lista se esconde, no se quita, cuando se mira una orden. */
  const texto = () => Array.from(el().children).filter((x) => !(x as HTMLElement).hidden).map((x) => x.textContent ?? '').join(' ').replace(/\s+/g, ' ');
  const boton = (t: string) => Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.replace(/\s+/g, ' ').includes(t))!;
  const tocar = (t: string) => { boton(t).click(); ver(); };
  const titulos = () => Array.from(el().querySelectorAll('h3')).map((h) => h.textContent?.replace(/\s+/g, ' ').trim());

  function montar(entradas: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(AndenOrdenesComponent);
    cmp = fixture.componentInstance;
    cmp.abrir.subscribe((f) => abiertas.push(f));
    for (const [k, v] of Object.entries({ sucursal: '01', mano: true, ...entradas })) fixture.componentRef.setInput(k, v);
    ver();
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T18:00:00.000Z'));
    localStorage.clear();
    abiertas = [];
    api = { ocs: vi.fn(() => of(resp(TODAS))), entrada: vi.fn(() => NEVER), detenida: vi.fn(() => NEVER), avisarCamion: vi.fn(() => of({ ok: true })) };
    await TestBed.configureTestingModule({ imports: [AndenOrdenesComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
  });
  afterEach(() => { fixture?.destroy(); vi.useRealTimers(); });

  it('⭐ al entrar, sin un toque: las detenidas y las que me tocan en la lista, no sólo su número', () => {
    montar();
    expect(api['ocs'].mock.calls).toEqual([['01']]);
    expect(titulos()).toEqual(['Detenidas 1', 'Recibiendo te toca 1 de 2', 'Por llegar 2']);
    expect(texto()).toContain('PROV 0000901');
    expect(texto()).toContain('PROV 0000902');
    // La de otra persona está a un toque, y se dice que existe.
    expect(texto()).not.toContain('PROV 0000903');
    expect(boton('Ver las 2')).toBeTruthy();
    // Las terminadas no son trabajo pendiente: sólo su cuenta y cómo llegar.
    expect(texto()).toContain('Completadas 7');
    expect(Array.from(el().querySelectorAll('.ao-e')).map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['1 Detenidas', '2 Recibiendo', '2 Por llegar']);
  });

  it('⭐ cada número se cuenta contra su lista', () => {
    montar();
    for (const [e, t] of [['detenida', 'Detenidas'], ['recibiendo', 'Recibiendo'], ['por_llegar', 'Por llegar']] as const) {
      (Array.from(el().querySelectorAll<HTMLButtonElement>('.ao-e')).find((b) => b.textContent?.includes(t))!).click();
      ver();
      expect(new Set(Array.from(el().querySelectorAll<HTMLElement>('[data-folio]')).map((x) => x.dataset['folio'])).size, t).toBe(CUENTA[e]);
      cmp.atras();
      ver();
    }
    // Todo eso venía en la portada: no se le preguntó otra cosa al servidor.
    expect(api['ocs'].mock.calls.every((c) => c.length === 1)).toBe(true);
  });

  it('⭐ una detenida dice quién la resuelve, desde cuándo y con qué botón', () => {
    montar();
    const t = el().querySelector('[data-folio="0000901"]')!;
    expect(t.textContent).toContain('Compras');
    expect(t.textContent).toContain('Detenida hace 3 días');
    (t.querySelector('button') as HTMLButtonElement).click();
    ver();
    expect(cmp.viendo()).toEqual({ folio: '0000901', como: 'detenida' });
    expect(api['detenida']).toHaveBeenCalledWith('0000901', '01');
    expect(abiertas).toEqual([]);
  });

  it('⭐ la que falta por recibir se abre para recibirla; la completada, sólo para verla, y volver deja la lista donde estaba', () => {
    montar();
    tocar('Ver las 2');
    api['ocs'].mockReturnValue(of(resp([orden('0000800', 'completada', { entrada: { folio: '0001163', fecha: '2026-12-30', de_la_suite: true }, entradas: 1 })])));
    cmp.elegir('completada');
    ver();
    expect(api['ocs']).toHaveBeenLastCalledWith('01', { estado: 'completada' });
    tocar('PROV 0000800');
    expect(abiertas).toEqual([]);
    expect(api['entrada']).toHaveBeenCalledWith('0000800', '01');
    cmp.ver(null);
    ver();
    expect(cmp.estado()).toBe('completada');
    expect(texto()).toContain('PROV 0000800');
    api['ocs'].mockReturnValue(of(resp(TODAS)));
    cmp.atras();
    ver();
    el().querySelector<HTMLButtonElement>('[data-folio="0000902"] button')!.click();
    expect(abiertas).toEqual(['0000902']);
  });

  it('⭐ varias del mismo proveedor se juntan, con lo que distingue a cada una', () => {
    const [a, b] = ['0000911', '0000912'].map((f, i) => orden(f, 'por_llegar', { proveedor_nombre: 'POLIMEROS DEL BAJIO SA DE CV', proveedor_code: 'P1', pista: i ? 'trae Vaso 8' : 'trae Bolsa 5' }));
    api['ocs'].mockReturnValue(of(resp([a, LLEGA, b])));
    montar();
    cmp.elegir('por_llegar');
    ver();
    expect(el().querySelectorAll('.ao-prov-t').length).toBe(1);
    expect(texto()).toContain('2 órdenes');
    expect(texto()).toContain('trae Bolsa 5');
  });

  it('⭐ se busca al dejar de escribir, una vez y en todos los estados', () => {
    montar();
    cmp.elegir('detenida');
    ver();
    api['ocs'].mockClear();
    for (const t of ['b', 'bo', 'bombon']) cmp.alEscribir(t);
    expect(cmp.estado()).toBeNull();
    expect(api['ocs']).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(api['ocs'].mock.calls).toEqual([['01', { q: 'bombon' }]]);
  });

  it('⭐ la pistola: una sola coincidencia se abre; ⛔ entre varias, ninguna, ni la del folio exacto', () => {
    montar();
    api['ocs'].mockReturnValue(of(resp([LLEGA])));
    cmp.alEscribir('904'); cmp.alEnter();
    expect(abiertas).toEqual(['0000904']);
    api['ocs'].mockReturnValue(of(resp([LLEGA, VIEJA])));
    cmp.alEscribir('0000905'); cmp.alEnter();
    expect(abiertas).toEqual(['0000904']);
    api['ocs'].mockClear();
    vi.advanceTimersByTime(300);
    expect(api['ocs']).not.toHaveBeenCalled(); // el Enter ya buscó: no se pide dos veces
  });

  it('⭐ la etiqueta de una caja dice qué producto es y no abre nada sola', () => {
    montar();
    api['ocs'].mockReturnValue(of(resp([{ ...LLEGA, coincide: { con: 'caja', texto: 'Caja 4000000012: BOMBON, caduca abr 2030' } }])));
    cmp.alEscribir('4000000012'); cmp.alEnter(); ver();
    expect(texto()).toContain('Caja 4000000012: BOMBON, caduca abr 2030');
    expect(abiertas).toEqual([]);
    expect(cmp.viendo()).toBeNull();
  });

  it('⛔ sin resultados lo dice, y deja avisar a Compras que llegó un camión sin su orden', () => {
    montar();
    api['ocs'].mockReturnValue(of(resp([])));
    cmp.alEscribir('zzz'); cmp.alEnter(); ver();
    expect(texto()).toContain('Ninguna orden con «zzz».');
    tocar('Avisar a Compras');
    const campo = el().querySelector<HTMLInputElement>('#av-prov')!;
    campo.value = 'Dulces Norte';
    campo.dispatchEvent(new Event('input'));
    ver();
    el().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    ver();
    expect(api['avisarCamion']).toHaveBeenCalledWith(expect.objectContaining({ sucursal: '01', proveedor: 'Dulces Norte' }));
  });

  it('lista vacía: no hay nada por recibir, y las terminadas siguen a un toque', () => {
    api['ocs'].mockReturnValue(of(resp([], { cuenta: { ...CUENTA, detenida: 0, recibiendo: 0, por_llegar: 0 } })));
    montar();
    expect(texto()).toContain('No hay nada por recibir');
    expect(boton('Completadas 7')).toBeTruthy();
  });

  it('⛔ un «no» del servidor se dice y se puede reintentar; no se confunde con falta de señal', () => {
    api['ocs'].mockReturnValue(throwError(() => ({ status: 500 })));
    montar();
    expect(texto()).toContain('No se pudieron cargar las órdenes');
    expect(texto()).not.toContain('Sin conexión');
    api['ocs'].mockReturnValue(of(resp(TODAS)));
    tocar('Reintentar');
    expect(texto()).toContain('PROV 0000901');
  });

  it('⭐ sin conexión: la lista de este equipo con su hora, lo que falta enviar, y al volver se pone al día sola', () => {
    montar({ usuario: 'ana' });
    fixture.destroy();
    api['ocs'].mockReturnValue(throwError(() => ({ status: 0 })));
    vi.advanceTimersByTime(3600_000);
    montar({ usuario: 'ana', sinGuardar: new Map([['0000902', { productos: 3, listos: 3, at: Date.now() - 60_000 }]]) });
    expect(texto()).toContain('Sin conexión desde las 13:00');
    expect(texto()).toContain('como estaban a las 12:00');
    expect(texto()).toContain('Guardado sólo en este equipo');
    expect(texto()).toContain('Se envían solos al volver la señal. No sigas esta orden en otro equipo.');
    cmp.elegir('por_llegar');
    ver();
    expect(texto()).toContain('PROV 0000904');
    cmp.atras();
    api['ocs'].mockReturnValue(of(resp(TODAS)));
    vi.advanceTimersByTime(15_000);
    ver();
    expect(texto()).not.toContain('Sin conexión');
    expect(texto()).not.toContain('como estaban');
  });

  it('⭐ se va la señal con la lista a la vista: también dice de qué hora es', () => {
    montar({ usuario: 'ana' });
    expect(texto()).not.toContain('como estaban');
    vi.setSystemTime(Date.now() + 600_000);
    window.dispatchEvent(new Event('offline'));
    ver();
    expect(texto()).toContain('Sin conexión desde las 12:10');
    expect(texto()).toContain('como estaban a las 12:00');
  });

  it('⭐ lo último que cerré se dice arriba, y «Ver» lo abre', () => {
    api['ocs'].mockReturnValue(of(resp(TODAS, { ultima_cerrada: { folio: '0000800', proveedor_nombre: 'DULCES DEL NORTE', at: '2026-12-31T17:10:00.000Z' } })));
    montar();
    expect(texto()).toContain('Cerraste Dulces del Norte, 11:10');
    tocar('Ver');
    expect(cmp.viendo()).toEqual({ folio: '0000800', como: 'hecha' });
  });

  it('⭐ un disparo no se pierde aunque el foco esté en otro lado, ni viendo una orden', () => {
    montar();
    document.body.appendChild(el());
    cmp.abrirComo('0000901', 'detenida');
    ver();
    boton('Ver las 2').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true }));
    expect(cmp.viendo()).toBeNull();
    expect(document.activeElement).toBe(el().querySelector('app-scan-field input'));
    el().remove();
  });

  it('⭐ de vuelta de recibir, la lista está donde se dejó; la que se abrió sola con la pistola vuelve a la entrada', () => {
    montar();
    let iba: PorDondeIba | null = null;
    cmp.porDondeIba.subscribe((x) => (iba = x));
    cmp.elegir('recibiendo');
    ver();
    el().querySelector<HTMLButtonElement>('[data-folio="0000902"] button')!.click();
    expect(iba).toEqual({ sucursal: '01', estado: 'recibiendo', buscar: '', folio: '0000902' });
    fixture.destroy();
    montar({ porDondeIba: iba });
    expect(cmp.estado()).toBe('recibiendo');
    // Se cerró y su pantalla dice qué pasó.
    fixture.destroy();
    montar({ porDondeIba: { sucursal: '01', estado: null, buscar: '', folio: '0000902', ver: 'hecha' } });
    expect(cmp.viendo()).toEqual({ folio: '0000902', como: 'hecha' });
  });

  it('⛔ con la red lenta no se ven las órdenes de otro estado, y «Ver más» no repite ni se queda apagado', () => {
    montar();
    const lenta = new Subject<OcsParaRecibirResponse>();
    api['ocs'].mockReturnValueOnce(of(resp([orden('0000801', 'completada')], { has_more: true })));
    cmp.elegir('completada');
    ver();
    api['ocs'].mockReturnValueOnce(lenta);
    cmp.verMas();
    expect(api['ocs']).toHaveBeenLastCalledWith('01', { estado: 'completada', desde: 1 });
    api['ocs'].mockReturnValueOnce(NEVER);
    cmp.elegir('cancelada');
    ver();
    lenta.next(resp([orden('0000802', 'completada')]));
    ver();
    expect(cmp.cargandoMas()).toBe(false);
    expect(texto()).not.toContain('PROV 000080');
    api['ocs'].mockReturnValueOnce(of(resp([orden('0000801', 'completada')], { has_more: true })));
    cmp.elegir('completada');
    api['ocs'].mockReturnValueOnce(of(resp([orden('0000801', 'completada'), orden('0000802', 'completada')])));
    cmp.verMas();
    ver();
    expect(Array.from(el().querySelectorAll<HTMLElement>('.ao-row')).map((x) => x.dataset['folio'])).toEqual(['0000801', '0000802']);
  });

  it('⭐ en la PC todo va junto: detenidas y recibiendo de un lado, por llegar del otro, sin estados que tocar', () => {
    montar({ mano: false });
    expect(el().querySelector('.ao-estados')).toBeNull();
    for (const f of ['0000901', '0000902', '0000903', '0000904', '0000905']) expect(texto()).toContain(`PROV ${f}`);
    api['ocs'].mockClear();
    vi.advanceTimersByTime(10 * 60_000);
    expect(api['ocs'].mock.calls.length).toBeGreaterThan(0);
  });

  it('con el servidor anterior (sin estados) se ven las de siempre y se pueden recibir', () => {
    api['ocs'].mockReturnValue(of({ sucursal: '01', ocs: [{ folio: '0000950', doc_date: '2026-12-28', proveedor_nombre: 'DULCES X', productos: 5, recibidos: 2 }], tope: 50, has_more: false }));
    montar();
    expect(texto()).toContain('2 de 5');
    tocar('DULCES X');
    expect(abiertas).toEqual(['0000950']);
  });
});
