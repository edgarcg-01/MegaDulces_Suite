/** `[PQ.112.23]` Cerrar una recepción (DR46): con faltantes se pregunta qué pasó, y al cerrar se dice qué se hizo y qué sigue. */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';
import { MessageService } from 'primeng/api';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';

const imprimir = vi.hoisted(() => vi.fn());
vi.mock('../../etiquetas-caja-impresion', async (real) => ({ ...(await real<object>()), imprimirEtiquetasRecepcion: imprimir }));

const en = (cajas: number) => ({ cajas, sueltas: 0, kilos: null, base: cajas * 20 });
const FALTAN = [{ sku: 'T1', nombre: 'CARAMELO', unidad_base: 'PAQ', van: 240, de: 400, van_en: en(12), de_en: en(20), por_caja: 20 }];
const CIERRE = {
  sucursal: '01', folio: '0001234', cierre: null, escribe_la_suite: true, vale: null, vales: 0, entrada: null, diferencias: [], faltan: FALTAN,
  avance: { completos: 0, productos: 1, escaneados: 1, de_mas: 0, cajas: { van: 12, de: 20 } }, renglones: [{ sku: 'T1', nombre: 'CARAMELO', recibido: 240, unidad_base: 'PAQ' }],
};
const renglon = (id: string, cajas: number, estado = 'vigente') => ({ id, sku: 'T1', nombre: 'CARAMELO', cajas, sueltas: 0, kilos: null, estado, caducidades: [], registrado_por: 'ana', registrado_at: '2026-12-31T17:00:00.000Z' });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Recibir compra: cerrar', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fixture.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const ver = async () => { for (let i = 0; i < 3; i++) { fixture.detectChanges(); await tick(); } fixture.detectChanges(); };
  const boton = (t: string) => Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes(t));
  const escoger = async (r: string) => { el().querySelector<HTMLInputElement>(`input[value="${r}"]`)!.dispatchEvent(new Event('change')); await ver(); el().querySelector<HTMLButtonElement>('.rc-pie button')!.click(); await ver(); };

  async function montar(tactil = true): Promise<void> {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: tactil ? q === '(pointer: coarse)' : q.includes('fine'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '01');
    await ver();
    cmp.abrirOc('0001234');
    await ver();
  }

  beforeEach(async () => {
    localStorage.clear();
    imprimir.mockReset();
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })), ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of({ sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'CARAMELOS DEL SUR SA DE CV', vale: null, vales: 0, fuera_de_oc: [], productos: [{ sku: 'T1', nombre: 'CARAMELO', unidad_pedida: 'CJA', cajas_recibidas: 12, kilos_recibidos: null, unidad_base: 'PAQ', vale: null }] })),
      recibido: vi.fn(() => of({ sucursal: '01', folio: '0001234', total: 1, tope: 200, has_more: false, recibiendo: [], renglones: [renglon('r1', 12)] })),
      lecturas: vi.fn(() => of({ lecturas: [] })), cierre: vi.fn(() => of(CIERRE)),
      cerrar: vi.fn(() => of({ ...CIERRE, cierre: { estado: 'pendiente', por: 'ana', at: '2026-12-31T18:00:00.000Z' } })), vieneDespues: vi.fn(() => of({ ok: true })),
      entrada: vi.fn(() => NEVER), detenida: vi.fn(() => NEVER),
      etiquetas: vi.fn((id: string) => of({ etiquetas: [{ box: `${id}-1` }, { box: `${id}-2` }], pcs_imprimiendo: 1 })),
    };
    await TestBed.configureTestingModule({ imports: [AndenRecibirOcComponent], providers: [{ provide: RecepcionOcService, useValue: api }, { provide: MessageService, useValue: { add: vi.fn() } }] }).compileComponents();
  });
  afterEach(() => { fixture?.destroy(); vi.unstubAllGlobals(); });

  it('⭐ con algo sin escanear, la pregunta ocupa la pantalla y «←» regresa a la recepción', async () => {
    await montar();
    cmp.abrirCierre();
    await ver();
    expect(texto()).toContain('Faltan 8 cajas por escanear');
    expect(document.querySelector('.p-dialog')).toBeNull();
    el().querySelector<HTMLButtonElement>('app-anden-cerrar-recepcion app-anden-titulo button')!.click();
    await ver();
    expect(el().querySelector('app-anden-cerrar-recepcion')).toBeNull();
    expect(cmp.folio()).toBe('0001234');
  });

  it('⭐⭐ «Ya no van a llegar» cierra, se lo dice al servidor, y se ve qué hice', async () => {
    await montar();
    cmp.abrirCierre();
    await ver();
    await escoger('no_llegaron');
    expect(api['cerrar']).toHaveBeenCalledWith('0001234', { sucursal: '01', confirmo_diferencias: expect.any(Boolean), faltantes: 'no_llegaron' });
    expect(cmp.folio()).toBeNull();
    expect(api['entrada']).toHaveBeenCalledWith('0001234', '01');
    expect(el().querySelector('app-anden-orden-hecha')).toBeTruthy();
  });

  it('⭐ «Vienen después» no cierra: la orden se queda abierta y se vuelve a la lista', async () => {
    await montar();
    cmp.abrirCierre();
    await ver();
    await escoger('despues');
    expect(api['vieneDespues']).toHaveBeenCalledWith('0001234', { sucursal: '01', request_key: expect.any(String) });
    expect(api['cerrar']).not.toHaveBeenCalled();
    expect(cmp.folio()).toBeNull();
    expect(el().querySelector('app-anden-ordenes')).toBeTruthy();
  });

  it('⭐ «los escaneo» regresa a escanear sin avisarle nada al servidor', async () => {
    await montar();
    cmp.abrirCierre();
    await ver();
    await escoger('escanear');
    expect(cmp.folio()).toBe('0001234');
    expect(api['cerrar']).not.toHaveBeenCalled();
    expect(api['vieneDespues']).not.toHaveBeenCalled();
  });

  it('⭐ ya cerrada: todas sus etiquetas en un solo envío a la impresora, sin las anuladas', async () => {
    api['recibido'].mockReturnValue(of({ sucursal: '01', folio: '0001234', total: 3, tope: 200, has_more: false, recibiendo: [], renglones: [renglon('r1', 2), renglon('r2', 9, 'anulada'), renglon('r3', 2)] }));
    api['cierre'].mockReturnValue(of({ ...CIERRE, faltan: undefined, cierre: { estado: 'pendiente', cerrado_por: 'ana', cerrado_at: '2026-12-31T18:00:00.000Z' } }));
    await montar(false);
    expect(cmp.cajasConEtiqueta()).toBe(4);
    await cmp.etiquetasDeTodo();
    expect(api['etiquetas'].mock.calls.map((c) => c[0])).toEqual(['r1', 'r3']);
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(imprimir.mock.calls[0][0]).toHaveLength(4);
    await ver();
    expect(boton('Reimprimir las 4 etiquetas')).toBeTruthy();
  });
});
