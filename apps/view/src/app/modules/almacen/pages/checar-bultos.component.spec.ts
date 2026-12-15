import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { ChecadoPedido, ChecadoTerminarResponse } from '@megadulces/contracts';
import { AlmacenChecarComponent } from './almacen-checar.component';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';
import * as etiquetas from '../checado-etiquetas';
import * as bulto from '../etiqueta-bulto';

/**
 * `[GP.ST.14]` `[GP.ST.15]` `[GP.ST.9]` (2026-12-14, «sí» de Edgar; §12 del anexo de Telemarketing).
 * Al terminar salen TODAS las etiquetas con una sola cuenta de bultos («1/3 … 3/3», la caja P incluida),
 * en el papel de este equipo; la checadora ya no marca «Son cajas cerradas».
 */
const PEDIDO: ChecadoPedido = {
  id: 'chk-1', order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', sucursal: '01', warehouse_id: 'w-01',
  started_at: new Date().toISOString(), cajas_p: [], ultimo_escaneo: null,
  renglones: [{
    id: 'l1', sku: '06001', producto: 'CHOC SNICKERS /6', unidad: 'PZA', esperado: 384, checado: 384,
    unidad_mayor: 'CJA', factor_mayor: 192, esperado_mayor: 2, checado_mayor: 2, checado_sueltas: 0, se_pesa: false, estado: 'completo',
    unidad_pedida: 'CJA', factor_pedida: 192, pedido_texto: '2 CJA', llevas_texto: '2 CJA', diferencia_texto: null,
  }],
};
const CJ = (n: number) => ({ n, total: 3, sku: '06001', producto: 'SNICKERS', unidad: 'CJA' });
const FIN: ChecadoTerminarResponse = {
  order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', diferencias: [],
  etiquetas_cj: [CJ(1), CJ(2)],
  etiqueta_p: null,
  etiquetas_p: [{ id: 'p1', numero: 1, order_code: 'UD4001-0002781', destino: 'ABARROTES LUPITA', articulos: 12, productos: 3, n: 3, total: 3 }],
  cajas_p: 1,
};

describe('Checar · una sola cuenta de bultos y el papel de cada equipo (GP.ST.14/15, GP.ST.9)', () => {
  let fix: ComponentFixture<AlmacenChecarComponent>;
  let c: AlmacenChecarComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let tres: ReturnType<typeof vi.spyOn>;
  let amarilla: ReturnType<typeof vi.spyOn>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().includes(t)) as HTMLButtonElement | undefined;
  const render = (): void => fix.detectChanges();

  async function montar(prefs: Record<string, string> = {}, fin: ChecadoTerminarResponse = FIN): Promise<void> {
    localStorage.clear();
    for (const [k, v] of Object.entries(prefs)) localStorage.setItem(k, v);
    api = {
      checadoAlmacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      checadoMio: vi.fn(() => of(PEDIDO)),
      checadoTerminar: vi.fn(() => of(fin)),
      // [GP.CK.1] 2026-12-14: al terminar se toma solo el siguiente; aquí no hay más (sólo se agrega el doble).
      checadoSiguiente: vi.fn(() => of({ estado: 'sin_trabajo', motivo: 'No hay pedidos surtidos por checar.', esperando_facturacion: 0, checados_fuera: 0 })),
      checadoEscanear: vi.fn(),
    };
    tres = vi.spyOn(etiquetas, 'imprimirEtiquetas').mockImplementation(() => undefined);
    amarilla = vi.spyOn(bulto, 'imprimirEtiquetasBulto').mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [AlmacenChecarComponent],
      providers: [
        provideRouter([]),
        { provide: PickingService, useValue: api },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenChecarComponent);
    c = fix.componentInstance;
    render();
  }

  const terminar = (): void => {
    boton('Terminar checado')?.click();
    render();
    boton('Sí, terminar')?.click();
    render();
  };

  afterEach(() => {
    tres?.mockRestore();
    amarilla?.mockRestore();
    fix?.destroy();
    localStorage.clear();
  });

  it('[GP.ST.15] ya no pide marcar «Son cajas cerradas»: dice que el pedido en cajas cuenta cajas', async () => {
    await montar();
    expect(texto()).toContain('Si el pedido es en cajas, cuentan cajas');
    expect(texto()).not.toContain('Son cajas cerradas');
    expect(el().querySelector('input[name="cajas"]')).toBeNull();
    expect(el().querySelector('input[name="sueltas"]')).not.toBeNull();
  });

  it('⭐ [GP.ST.14] al terminar sale TODO en una impresión: la caja P por triplicado como «3/3 · P1» y lo cerrado «1/3», «2/3»', async () => {
    await montar();
    terminar();
    expect(tres).toHaveBeenCalledTimes(1);
    const [lista] = tres.mock.calls[0] as [Array<{ grande: string; detalle: string; codigo: string }>];
    expect(lista.map((e) => e.grande)).toEqual(['3/3', '3/3', '3/3', '1/3', '2/3']);
    expect(lista[0].detalle).toBe('P1 · 12 artículos · 3 productos');
    // El código de barras de la caja P no cambia (tipo P + su número).
    expect(lista[0].codigo).toBe('000278110001');
    expect(texto()).toContain('3 en total: 2 cajas y 1 caja P');
    expect(boton('Reimprimir etiquetas 1/3')).toBeDefined();
  });

  it('reimprimir desde la tarjeta vuelve a mandar todas', async () => {
    await montar();
    terminar();
    boton('Reimprimir etiquetas 1/3')?.click();
    expect(tres).toHaveBeenCalledTimes(2);
    expect((tres.mock.calls[1][0] as unknown[]).length).toBe(5);
  });

  it('prueba negativa: un servidor sin «etiquetas_p» imprime la caja P que cerró al terminar, como «P1»', async () => {
    const { etiquetas_p: _fuera, ...viejo } = FIN;
    await montar({}, { ...viejo, etiquetas_cj: [{ ...CJ(1), total: 1 }], etiqueta_p: { id: 'p1', numero: 1, order_code: 'UD4001-0002781', destino: null, articulos: 4, productos: 1 } });
    terminar();
    const [lista] = tres.mock.calls[0] as [Array<{ grande: string }>];
    expect(lista.map((e) => e.grande)).toEqual(['P1', 'P1', 'P1', '1/1']);
  });

  it('⭐ [GP.ST.9] con el papel amarillo de este equipo: la caja P dice «3/3» y «PAQUETERÍA P1»; NEGATIVA: el rollo de 3 no se usa', async () => {
    await montar({ 'gp.checar.papel': '55x25' });
    terminar();
    expect(tres).not.toHaveBeenCalled();
    expect(amarilla).toHaveBeenCalledTimes(1);
    const [es, rollo] = amarilla.mock.calls[0] as [bulto.EtiquetaBulto[], string];
    expect(rollo).toBe('55x25');
    expect(es.map((e) => bulto.numeroGrande(e))).toEqual(['3/3', '3/3', '3/3', '1/3', '2/3']);
    expect(bulto.rotuloDe(es[0])).toBe('PAQUETERÍA P1');
    expect(bulto.rotuloDe(es[3])).toBe('CAJA');
  });

  it('prueba negativa: un papel guardado que no existe vuelve al rollo de 3', async () => {
    await montar({ 'gp.checar.papel': '99x99' });
    expect(c.papel()).toBe('tres');
    terminar();
    expect(amarilla).not.toHaveBeenCalled();
    expect(tres).toHaveBeenCalledTimes(1);
  });

  it('elegir el papel se recuerda en este equipo', async () => {
    await montar();
    c.elegirPapel('60x29');
    expect(localStorage.getItem('gp.checar.papel')).toBe('60x29');
    terminar();
    expect((amarilla.mock.calls[0] as unknown[])[1]).toBe('60x29');
  });
});
