import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { ChecadoCambio, ChecadoPedido, ChecadoRenglon } from '@megadulces/contracts';
import { AlmacenChecarComponent } from './almacen-checar.component';
import { PickingService } from '../../reparto/picking.service';
import { AuthService } from '../../../core/services/auth.service';

/**
 * `[GP.ST.5]` (2026-12-14) Checado con los cambios primero: el pedido de Telemarketing llega «Con cambios (n)»; cada
 * cambio dice pedido → surtido → motivo y se confirma («Cuadra» / «No cuadra» con motivo de la caja). Con uno sin
 * confirmar, «Terminar checado» no se habilita. Lo que no cambió se checa como hoy. La regla la decide el servidor
 * (`revision: null`); la pantalla sólo la pinta y la manda.
 */
const RENGLON: ChecadoRenglon = {
  id: 'l1', sku: '10001', producto: 'Paleta', unidad: 'PZA', esperado: 30, checado: 30, unidad_mayor: 'CJA', factor_mayor: 24,
  esperado_mayor: null, checado_mayor: 1, checado_sueltas: 6, se_pesa: false, estado: 'completo', unidad_pedida: 'CJA', factor_pedida: 24,
  pedido_texto: '1 CJA + 6 PZA', llevas_texto: '1 CJA + 6 PZA', diferencia_texto: null,
};
const cambio = (id: string, revision: ChecadoCambio['revision'] = null): ChecadoCambio => ({
  product_id: id, sku: id === 'p1' ? '10001' : '10002', producto: id === 'p1' ? 'Paleta' : 'Chicle',
  pedido_texto: id === 'p1' ? '2 CJA' : '5 PZA', surtido_texto: id === 'p1' ? '1 CJA + 6 PZA' : '0 PZA',
  motivo_texto: id === 'p1' ? 'No había en la presentación que pidió (caja, paquete, pieza)' : 'No había en la sucursal', revision,
});
const pedido = (cambios: ChecadoCambio[] | undefined): ChecadoPedido => ({
  id: 'chk-1', order_code: 'UD4009-0990101', destino: 'ABARROTES', sucursal: '01', warehouse_id: 'w-01',
  started_at: new Date().toISOString(), cajas_p: [], ultimo_escaneo: null, renglones: [RENGLON], ...(cambios ? { cambios } : {}),
});
const CUADRA = { verdict: 'cuadra' as const, reason_code: null, motivo_texto: null, revisado_at: '2026-12-14T10:00:00Z' };

describe('Checar · los cambios del surtido primero (GP.ST.5)', () => {
  let fix: ComponentFixture<AlmacenChecarComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();
  const botones = (t: string): HTMLButtonElement[] =>
    [...el().querySelectorAll('button')].filter((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim() === t) as HTMLButtonElement[];
  const terminar = (): HTMLButtonElement[] => botones('Terminar checado');

  async function montar(p: ChecadoPedido): Promise<void> {
    localStorage.clear();
    api = {
      checadoAlmacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      checadoMio: vi.fn(() => of(p)),
      checadoRevisarCambio: vi.fn(),
      checadoTerminar: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenChecarComponent],
      providers: [
        provideRouter([]),
        { provide: PickingService, useValue: api },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }) } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenChecarComponent);
    render();
    await fix.whenStable();
    render();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('llega «Con cambios (2)» y cada cambio dice pedido → surtido → motivo, arriba del escáner', async () => {
    await montar(pedido([cambio('p1'), cambio('p2')]));
    expect(texto()).toContain('Con cambios (2)');
    expect(texto()).toContain('Pedido 2 CJA');
    expect(texto()).toContain('surtido 1 CJA + 6 PZA');
    expect(texto()).toContain('Motivo del surtidor: No había en la sucursal');
    expect(texto()).toContain('faltan 2 por confirmar');
    const seccion = el().querySelector('.ck-cambios')!;
    const escaner = el().querySelector('form.ck-scan')!;
    expect(seccion.compareDocumentPosition(escaner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('⭐ NEGATIVA (criterio): con 2 cambios y uno sin confirmar, «Terminar checado» no se habilita aunque todo esté contado', async () => {
    await montar(pedido([cambio('p1', CUADRA), cambio('p2')]));
    expect(terminar().length).toBeGreaterThan(0);
    expect(terminar().every((b) => b.disabled)).toBe(true);
    expect(texto()).toContain('Confirma 1 cambio del surtido para terminar.');
    fix.componentInstance.alTerminar();
    expect(api['checadoTerminar']).not.toHaveBeenCalled();
  });

  it('con todos confirmados, «Terminar checado» se habilita', async () => {
    await montar(pedido([cambio('p1', CUADRA), cambio('p2', { verdict: 'no_cuadra', reason_code: 'no_venia', motivo_texto: 'No venía en el carrito', revisado_at: 'x' })]));
    expect(terminar().some((b) => !b.disabled)).toBe(true);
    expect(texto()).toContain('No cuadra: No venía en el carrito');
    expect(texto()).toContain('todos confirmados');
  });

  it('lo que no cambió se checa como hoy: sin cambios no hay sección ni marca, y «Terminar» queda como siempre', async () => {
    await montar(pedido([]));
    expect(el().querySelector('.ck-cambios')).toBeNull();
    expect(texto()).not.toContain('Con cambios');
    expect(terminar().some((b) => !b.disabled)).toBe(true);
    TestBed.resetTestingModule();
    await montar(pedido(undefined));
    expect(el().querySelector('.ck-cambios')).toBeNull();
  });

  it('«Cuadra» manda el veredicto en un toque y pinta el pedido que devuelve el servidor', async () => {
    await montar(pedido([cambio('p1')]));
    api['checadoRevisarCambio'].mockReturnValue(of(pedido([cambio('p1', CUADRA)])));
    botones('Cuadra')[0].click();
    render();
    expect(api['checadoRevisarCambio']).toHaveBeenCalledWith('chk-1', 'p1', { verdict: 'cuadra' });
    expect(terminar().some((b) => !b.disabled)).toBe(true);
  });

  it('«No cuadra» pide el motivo de la caja (sin uno por omisión) y lo manda', async () => {
    await montar(pedido([cambio('p2')]));
    botones('No cuadra')[0].click();
    render();
    const guardar = botones('Guardar «No cuadra»')[0];
    expect(guardar.disabled).toBe(true);
    expect(texto()).toContain('No venía en el carrito');
    expect(texto()).not.toContain('No había en la presentación que pidió (caja, paquete, pieza) ¿'); // no es el catálogo del surtidor
    botones('No venía en el carrito')[0].click();
    render();
    expect(guardar.disabled).toBe(false);
    api['checadoRevisarCambio'].mockReturnValue(of(pedido([cambio('p2', { verdict: 'no_cuadra', reason_code: 'no_venia', motivo_texto: 'No venía en el carrito', revisado_at: 'x' })])));
    guardar.click();
    render();
    expect(api['checadoRevisarCambio']).toHaveBeenCalledWith('chk-1', 'p2', { verdict: 'no_cuadra', reason_code: 'no_venia', note: null });
    expect(texto()).toContain('No cuadra: No venía en el carrito');
  });

  it('el doble toque no manda dos veces (se bloquea en el primero)', async () => {
    await montar(pedido([cambio('p1')]));
    api['checadoRevisarCambio'].mockReturnValue(new Subject());
    const c = fix.componentInstance.cambios()[0];
    fix.componentInstance.confirmarCuadra(c);
    fix.componentInstance.confirmarCuadra(c);
    expect(api['checadoRevisarCambio']).toHaveBeenCalledTimes(1);
  });

  it('si el servidor no lo guarda, se dice qué no se pudo y el cambio sigue sin confirmar', async () => {
    await montar(pedido([cambio('p1')]));
    api['checadoRevisarCambio'].mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Este checado ya está checado.' } })));
    botones('Cuadra')[0].click();
    render();
    expect(texto()).toContain('Este checado ya está checado.');
    expect(terminar().every((x) => x.disabled)).toBe(true);
  });

  it('el resumen al terminar cuenta el «No cuadra» como diferencia', async () => {
    await montar(pedido([]));
    const fin = { order_code: 'UD4009-0990101', destino: null, diferencias: [], etiquetas_cj: [], etiqueta_p: null, etiquetas_p: [], cajas_p: 0,
      cambios_no_cuadran: [{ sku: '10002', producto: 'Chicle', pedido_texto: '5 PZA', surtido_texto: '0 PZA', motivo_texto: 'No venía en el carrito' }] };
    expect(fix.componentInstance.difsDe(fin)).toBe(1);
    expect(fix.componentInstance.difsDe({ ...fin, cambios_no_cuadran: undefined })).toBe(0);
  });
});
