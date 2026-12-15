import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import type { WarehouseOrderDetail, WarehouseOrdersResponse } from '@megadulces/contracts';
import { AlmacenPedidosComponent } from './almacen-pedidos.component';
import { AlmacenPedidosService } from '../almacen-pedidos.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[GP.14.2]` «En posición» y «Cargado» en el Tablero: la pantalla NOMBRA la etapa que decidió el servidor
 * (`etapaDePedido`) y dice en qué posición espera el pedido; no la vuelve a calcular.
 */
describe('AlmacenPedidosComponent · En posición y Cargado (GP.14.2)', () => {
  type Fila = WarehouseOrdersResponse['items'][number];
  const FILA = (folio: string, extra: Partial<Fila>): Fila => ({
    clave: `01-1-${folio}`, sucursal: '01', sucursal_nombre: 'Sucursal 01', serie: 1, folio,
    documento: `UD4001-${folio}`, fecha: '2026-12-14', hora: '09:00', origen: 'TELEMARK', estatus: 'CHECADO',
    estatus_kepler: 'CHECADO', cliente_code: 'C1', destino_nombre: 'CLIENTE DE PRUEBA', destino_ciudad: null,
    vendedor_code: null, vendedor_nombre: null, renglones: 2, volumen: [], importe: 100, guia: null, transporte: null,
    chofer: null, resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: 3,
    etapa: 'checado', etapa_fuente: 'kepler', desfase: null, order_id: null, carretas: [], ...extra,
  });
  const EN_POS = FILA('0990002', { etapa: 'en_posicion', etapa_fuente: 'piso', posiciones: ['E03', 'E07'] });
  const CARGADO = FILA('0990003', { etapa: 'cargado', etapa_fuente: 'piso', posiciones: [] });
  // El servidor dice «checado» aunque la fila traiga una posición: la pantalla no se lo corrige.
  const RARO = FILA('0990004', { etapa: 'checado', posiciones: ['E01'] });
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-12-01', to: '2026-12-31' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: false },
    conteos: [{ estatus: 'CHECADO', pedidos: 3, renglones: 6, mas_antiguo_horas: 3 }],
    conteos_etapa: [
      { etapa: 'checado', pedidos: 1, con_desfase: 0 },
      { etapa: 'en_posicion', pedidos: 1, con_desfase: 0 },
      { etapa: 'cargado', pedidos: 1, con_desfase: 0 },
      { etapa: 'embarcado', pedidos: 4, con_desfase: 0 },
    ],
    totales: { pedidos: 3, renglones: 6, importe: 300 },
    items: [EN_POS, CARGADO, RARO],
    truncado: false,
    generado_en: '2026-12-14T18:00:00.000Z',
  });

  async function montar(detalle: WarehouseOrderDetail | null = null) {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'coordinador_embarques');
    const list = vi.fn(() => of(RESP()));
    const detail = vi.fn(() => (detalle ? of(detalle) : NEVER));
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list, detail, atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const chips = (): string[] => Array.from(el.querySelectorAll('.gp-chip')).map((b) => b.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    const fila = (doc: string): string =>
      Array.from(el.querySelectorAll('tr')).find((t) => t.textContent?.includes(doc))?.textContent?.replace(/\s+/g, ' ') ?? '';
    const ultimoFiltro = () => (list.mock.calls.at(-1) as unknown as [Record<string, unknown>])[0];
    return { fix, el, list, chips, fila, ultimoFiltro };
  }

  it('⭐ cada etapa tiene su botón con su número, en el orden del flujo; «Por hacer» las cuenta', async () => {
    const { chips } = await montar();
    expect(chips()).toEqual(['Por hacer 3', 'Todos 7', 'Checado 1', 'En posición 1', 'Cargado 1', 'Embarcado 4']);
  });

  it('⭐ «Por hacer» pide también lo que espera en posición y lo cargado (no desaparece al acomodarlo)', async () => {
    const { ultimoFiltro } = await montar();
    expect(ultimoFiltro()['etapa']).toEqual(expect.arrayContaining(['checado', 'en_posicion', 'cargado']));
    expect(ultimoFiltro()['etapa']).not.toContain('embarcado');
  });

  it('el botón «En posición» filtra por esa etapa en el servidor', async () => {
    const { fix, ultimoFiltro } = await montar();
    fix.componentInstance.pickEtapa('en_posicion');
    expect(ultimoFiltro()['etapa']).toEqual(['en_posicion']);
  });

  it('⭐ la fila dice la etapa y dónde espera; la cargada no inventa posición', async () => {
    const { fila } = await montar();
    expect(fila('UD4001-0990002')).toContain('En posición');
    expect(fila('UD4001-0990002')).toContain('posiciones E03, E07');
    expect(fila('UD4001-0990003')).toContain('Cargado');
    expect(fila('UD4001-0990003')).not.toContain('posici');
  });

  it('NEGATIVA: la pantalla no recalcula la etapa — si el servidor dice «Checado», dice «Checado»', async () => {
    const { fila } = await montar();
    expect(fila('UD4001-0990004')).toContain('Checado');
    expect(fila('UD4001-0990004')).not.toContain('En posición');
  });

  it('el detalle dice «Espera en» con sus posiciones; sin posiciones no pinta la fila', async () => {
    const det = (posiciones: string[] | undefined): WarehouseOrderDetail => ({ pedido: { ...EN_POS, posiciones }, lineas: [], embarques: [] });
    const a = await montar(det(['E03', 'E07']));
    a.fix.componentInstance.pick(EN_POS);
    a.fix.detectChanges();
    expect(a.el.textContent?.replace(/\s+/g, ' ')).toMatch(/Espera en ?E03, E07/);
    TestBed.resetTestingModule();
    const b = await montar(det(undefined));
    b.fix.componentInstance.pick(EN_POS);
    b.fix.detectChanges();
    expect(b.el.textContent).toContain('Estatus en Kepler'); // el detalle sí se pintó
    expect(b.el.textContent).not.toContain('Espera en');
  });
});
