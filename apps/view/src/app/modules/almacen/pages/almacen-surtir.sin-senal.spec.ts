import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, output, type OnInit } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { MOTIVO_SURTIDO_POR_OMISION } from '@megadulces/contracts';
import type { PickerTakeNextResponse, PickerWave, PickerWaveLine } from '@megadulces/contracts';
import { AlertsSocketService } from '../../dashboard/command-center/alerts-socket.service';
import { PickingService } from '../../reparto/picking.service';
import { PresalePickingService } from '../presale-picking.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
import { ClientesNuevosService } from '../clientes-nuevos.service';
import { SurtirCarretaComponent } from '../components/surtir-carreta.component';
import { AlmacenSurtirComponent } from './almacen-surtir.component';

/**
 * `[GP.ST.16]` El surtidor camina y la señal se corta: lo que marca no se pierde, se ve «Por enviar»,
 * sale solo al volver la señal, y no se puede terminar mientras falte algo por llegar al servidor.
 */
@Component({ selector: 'app-surtir-carreta', standalone: true, template: '' })
class CarretaSustituta implements OnInit {
  readonly warehouseId = input<string>('');
  readonly waveId = input<string>('');
  readonly pedido = input<string>('');
  readonly listo = output<boolean>();
  ngOnInit(): void { this.listo.emit(true); }
}

const L = (p: Partial<PickerWaveLine> = {}): PickerWaveLine => ({
  id: 'l1', product_id: 'p1', product_name: 'PALETA DE PRUEBA', sku: '70034', barcode: null,
  qty_requested: 10, qty_unit: 'PZA', unidad_mixta: false, qty_presentacion: 10, unidad_presentacion: 'PZA',
  qty_picked: null, status: 'pendiente', bin_code: null, note: null, existencia: 300, existencia_unidad: 'PZA',
  aviso_caja: null, ...p,
});
const OLA = (lines: PickerWaveLine[] = [L(), L({ id: 'l2', product_id: 'p2', sku: '70035', product_name: 'GOMITA DE PRUEBA' })]): PickerWave => ({
  id: 'ola-1', code: 'W-2026-00001', warehouse_id: 'w-ph', status: 'en_surtido', notes: null,
  started_at: '2026-12-15T15:00:00.000Z', pedidos: ['UD4001-0002840'], existencia_al: new Date().toISOString(), lines,
});
const ASIGNADA = (): PickerTakeNextResponse =>
  ({ estado: 'asignada', ya_era_tuya: false, ola: OLA(), atoradas: [] }) as PickerTakeNextResponse;

type Dto = { qty_picked: number; status?: string; reason_code?: string };
const LLAVE = 'gp.surtir.cola.v1.ola-1';

describe('[GP.ST.16] Surtir aguanta los cortes de señal', () => {
  let fix: ComponentFixture<AlmacenSurtirComponent>;
  let c: AlmacenSurtirComponent;
  let api: Record<'misOlas' | 'tomarSiguiente' | 'listaSurtidor' | 'tomarPedido' | 'pick' | 'finish' | 'almacenesSurtido', ReturnType<typeof vi.fn>>;

  const guarda = () => vi.fn((_o: string, id: string, d: Dto) =>
    of({ id, qty_picked: d.qty_picked, status: d.status ?? (d.qty_picked === 0 ? 'agotado' : d.qty_picked < 10 ? 'faltante' : 'surtido') }));
  const sinRed = () => vi.fn(() => throwError(() => ({ status: 0 })));
  const texto = (): string => (fix.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  const linea = (id: string): PickerWaveLine => c.ola()?.lines.find((l) => l.id === id) as PickerWaveLine;
  const senal = (hay: boolean): void => {
    window.dispatchEvent(new Event(hay ? 'online' : 'offline'));
    fix.detectChanges();
  };
  const completa = (id: string): void => { c.completo(linea(id)); fix.detectChanges(); };
  const terminar = (): HTMLButtonElement =>
    (fix.nativeElement as HTMLElement).querySelector('.sr-btn-fin') as HTMLButtonElement;

  async function surtiendo(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [AlmacenSurtirComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) }, queryParamMap: of(convertToParamMap({})) } },
        { provide: PickingService, useValue: api },
        { provide: PresalePickingService, useValue: {
          inbox: () => of({ today: '2026-12-15', counts: { hoy: 0, manana: 0, proximos: 0 }, scope: 'propios', data: [] }),
          routes: () => of({ today: '2026-12-15', data: [], scope: 'propios' }),
        } },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01', sub: 'yo' }) } },
        { provide: ClientesNuevosService, useValue: { resumen: () => of({ scope: 'propios', customers: 0, order_ids: [] }) } },
        { provide: UsoService, useValue: { reportarIncidente: vi.fn() } },
        { provide: EtiquetaPedidoService, useValue: { imprimir: vi.fn() } },
        { provide: AlertsSocketService, useValue: { connect: () => undefined, alert$: new Subject<{ type: string }>() } },
      ],
    })
      .overrideComponent(AlmacenSurtirComponent, { remove: { imports: [SurtirCarretaComponent] }, add: { imports: [CarretaSustituta] } })
      .compileComponents();
    fix = TestBed.createComponent(AlmacenSurtirComponent);
    c = fix.componentInstance;
    fix.detectChanges();
    c.elegirOrigen('TELEMARK');
    c.tomar();
    fix.detectChanges();
    expect(c.fase()).toBe('surtiendo');
  }

  beforeEach(() => {
    localStorage.clear();
    api = {
      misOlas: vi.fn(() => of([])),
      tomarSiguiente: vi.fn(() => of(ASIGNADA())),
      listaSurtidor: vi.fn(() => of({ sucursal: '01', desde: '2026-12-15', atorados: { count: 0, desde: null }, data: [] })),
      tomarPedido: vi.fn(() => of(ASIGNADA())),
      pick: guarda(),
      finish: vi.fn(() => of({ id: 'ola-1', status: 'surtida', cambios_en_kepler: [] })),
      almacenesSurtido: vi.fn(() => of([{ id: 'w-ph', code: '01', nombre: 'Almacén de prueba' }])),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('con señal nada cambia: se guarda en el momento y no queda nada por enviar', async () => {
    await surtiendo();
    completa('l1');
    expect(api.pick).toHaveBeenCalledTimes(1);
    expect(c.porEnviar().size).toBe(0);
    expect(localStorage.getItem(LLAVE)).toBeNull();
    expect(texto()).not.toContain('Por enviar');
  });

  it('⭐ sin señal lo marcado se ve, dice «Por enviar» y sale solo al volver', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    expect(api.pick).not.toHaveBeenCalled();
    expect(linea('l1').status).toBe('surtido');
    expect(texto()).toContain('Por enviar');
    expect(texto()).toContain('se envía solo cuando vuelva la señal');
    senal(true);
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 10 });
    expect(c.porEnviar().size).toBe(0);
    expect(texto()).not.toContain('Por enviar');
  });

  it('⭐ el equipo cree que hay señal pero la petición no llega: queda en la cola y se reintenta a los 5 s', async () => {
    vi.useFakeTimers();
    await surtiendo();
    api.pick = sinRed();
    completa('l1');
    expect(c.porEnviar().has('l1')).toBe(true);
    api.pick = guarda();
    vi.advanceTimersByTime(5_000);
    expect(api.pick).toHaveBeenCalledTimes(1);
    expect(c.porEnviar().size).toBe(0);
  });

  it('una petición que nunca contesta no deja el renglón girando: a los 10 s pasa a la cola', async () => {
    vi.useFakeTimers();
    await surtiendo();
    api.pick = vi.fn(() => NEVER);
    completa('l1');
    expect(c.guardando().has('l1')).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(c.guardando().size).toBe(0);
    expect(c.porEnviar().has('l1')).toBe(true);
    expect(linea('l1').status).toBe('surtido');
  });

  it('⭐ no se puede terminar con renglones por enviar, ni con el botón ni por código', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    completa('l2');
    expect(c.pendientesTotal()).toBe(0);
    expect(terminar().disabled).toBe(true);
    c.cerrar();
    expect(api.finish).not.toHaveBeenCalled();
    senal(true);
    expect(terminar().disabled).toBe(false);
    c.cerrar();
    expect(api.finish).toHaveBeenCalledTimes(1);
  });

  it('dos cambios al mismo renglón sin señal: viaja uno solo, el último', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    c.abrirFaltante(linea('l1'));
    c.borrador.set(0);
    c.ponerMotivo('l1', { reason: MOTIVO_SURTIDO_POR_OMISION, note: '' }); // la pantalla lo exige al faltar
    c.guardarFaltante(linea('l1'));
    senal(true);
    expect(api.pick).toHaveBeenCalledTimes(1);
    expect(api.pick.mock.calls[0][2]).toMatchObject({ qty_picked: 0, status: 'agotado' });
    expect(linea('l1').status).toBe('agotado');
  });

  it('⭐ lo corrige mientras el envío va en camino: al final el servidor se queda con lo último', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    const enCamino = new Subject<{ id: string; qty_picked: number; status: string }>();
    api.pick = vi.fn(() => enCamino);
    senal(true); // sale el 10 y no contesta todavía
    api.pick = guarda();
    c.abrirFaltante(linea('l1'));
    c.borrador.set(0);
    c.ponerMotivo('l1', { reason: MOTIVO_SURTIDO_POR_OMISION, note: '' }); // la pantalla lo exige al faltar
    c.guardarFaltante(linea('l1'));
    expect(api.pick).not.toHaveBeenCalled(); // uno a la vez
    enCamino.next({ id: 'l1', qty_picked: 10, status: 'surtido' });
    expect(api.pick).toHaveBeenCalledTimes(1);
    expect(api.pick.mock.calls[0][2]).toMatchObject({ qty_picked: 0 });
    expect(linea('l1').qty_picked).toBe(0);
    expect(c.porEnviar().size).toBe(0);
  });

  it('⭐ D-T20: si cierra la pestaña sin señal, al retomar el surtido se ve lo marcado y se envía', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    fix.destroy();
    TestBed.resetTestingModule();
    expect(localStorage.getItem(LLAVE)).toContain('l1');
    await surtiendo(); // el servidor devuelve l1 pendiente: no le había llegado
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 10 });
    expect(linea('l1').status).toBe('surtido');
    expect(linea('l2').status).toBe('pendiente');
    expect(localStorage.getItem(LLAVE)).toBeNull();
  });

  it('⭐ cancelaron el surtido mientras no había señal: dice cuántos no entraron y no deja nada guardado', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    completa('l2');
    api.pick = vi.fn(() => throwError(() => ({ status: 409, error: { message: 'La ola está cancelada' } })));
    senal(true);
    expect(c.fase()).toBe('listo');
    expect(texto()).toContain('2 renglones marcados sin señal no entraron');
    expect(localStorage.getItem(LLAVE)).toBeNull();
  });

  it('el servidor rechaza al volver (500): el renglón regresa a pendiente y no se reintenta solo', async () => {
    await surtiendo();
    senal(false);
    completa('l1');
    api.pick = vi.fn(() => throwError(() => ({ status: 500, error: { message: 'caído' } })));
    senal(true);
    expect(linea('l1').status).toBe('pendiente');
    expect(linea('l1').qty_picked).toBeNull();
    expect(c.porEnviar().size).toBe(0);
  });
});
