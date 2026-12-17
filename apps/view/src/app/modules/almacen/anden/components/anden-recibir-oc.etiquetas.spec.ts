import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type {
  EtiquetaCajaRecepcion, LecturaEnLaOc, OcParaRecibirDetalle, OcsParaRecibirResponse, RegistrarRecibidoResponse,
  SucursalParaRecibir,
} from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';

const imprimir = vi.hoisted(() => vi.fn());
vi.mock('../../etiquetas-caja-impresion', () => ({ imprimirEtiquetasRecepcion: imprimir }));

/**
 * `[PQ.112.13]` Recibir camión — la sucursal sale del alcance (sólo las que puede recibir) y la etiqueta sale sola
 * al guardar cada producto, en la PC (E2b). El otro spec del componente cuida el escaneo; éste, lo nuevo.
 */
const PH: SucursalParaRecibir = { codigo: '01', nombre: 'Padre Hidalgo' };
const CEDIS: SucursalParaRecibir = { codigo: '00', nombre: 'CEDIS' };
const OCS: OcsParaRecibirResponse = { sucursal: '01', tope: 50, has_more: false, ocs: [] };
const DETALLE: OcParaRecibirDetalle = {
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE',
  productos: [{ sku: 'PQ2', nombre: 'Bombón', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null }],
  fuera_de_oc: [],
} as unknown as OcParaRecibirDetalle;
const PRODUCTO: LecturaEnLaOc = {
  tipo: 'producto', sku: 'PQ2', nombre: 'Bombón', unidad_pedida: 'CJA', caja: { unidad: 'PZA', uxc: 40 },
  unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false,
};
const ETIQUETAS = [{ numero: '0000000001' }, { numero: '0000000002' }] as unknown as EtiquetaCajaRecepcion[];
const GUARDADO = {
  recibido: { id: 'r3', sku: 'PQ2', nombre: 'Bombón', fuera_de_oc: false, sueltas: 0, kilos: null, estado: 'vigente' },
  cajas: [{}, {}], etiquetas: ETIQUETAS, repetido: false,
} as unknown as RegistrarRecibidoResponse;

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('[PQ.112.13] Recibir camión — sucursal por alcance y etiqueta al guardar', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  async function montar(permitidas: SucursalParaRecibir[], propia: string | null, conMouse: boolean): Promise<void> {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: conMouse && q.includes('fine'), media: q }));
    api = {
      sucursales: vi.fn(() => of({ sucursales: permitidas })),
      ocs: vi.fn(() => of(OCS)),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of({ sucursal: '01', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] })),
      leer: vi.fn(() => of(PRODUCTO)),
      registrar: vi.fn(() => of(GUARDADO)),
    };
    await TestBed.configureTestingModule({
      imports: [AndenRecibirOcComponent],
      providers: [{ provide: RecepcionOcService, useValue: api }],
    }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', propia);
    fixture.detectChanges();
    await tick();
    fixture.detectChanges();
  }

  async function guardarDosCajas(): Promise<void> {
    cmp.abrirOc('0001234');
    await tick();
    cmp.escaneo.set('7501111111111');
    await cmp.leer();
    cmp.escaneo.set('7501111111111');
    await cmp.leer();
    cmp.anotar('2027-08');
    expect(await cmp.guardar()).toBe(true);
    fixture.detectChanges();
  }

  beforeEach(() => imprimir.mockReset());
  afterEach(() => { fixture?.destroy(); vi.unstubAllGlobals(); });

  it('⭐ con una sola sucursal permitida entra directo a sus órdenes, aunque no tenga sucursal asignada', async () => {
    await montar([PH], null, true);
    expect(api['ocs']).toHaveBeenCalledWith('01');
    expect(texto()).toContain('Padre Hidalgo');
  });

  it('⛔ sólo ofrece las sucursales que puede recibir; la suya no cuenta si no está entre ellas', async () => {
    await montar([PH, CEDIS], '07', true);
    expect(api['ocs']).not.toHaveBeenCalled();
    expect(texto()).toContain('Padre Hidalgo');
    expect(texto()).toContain('CEDIS');
    expect(texto()).not.toContain('Morelia Madero');
    expect(texto()).not.toContain('Yurécuaro');
  });

  it('⛔ sin ninguna sucursal permitida lo dice, y no carga órdenes', async () => {
    await montar([], '01', true);
    expect(api['ocs']).not.toHaveBeenCalled();
    expect(texto()).toContain('No tienes sucursal para recibir');
  });

  it('⭐ en la PC, al guardar el producto sus etiquetas salen solas, una por caja, y se pueden reimprimir', async () => {
    await montar([PH], null, true);
    await guardarDosCajas();
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(imprimir.mock.calls[0][0]).toEqual(ETIQUETAS);
    expect(texto()).toContain('2 etiquetas de Bombón');
    cmp.reimprimir();
    expect(imprimir).toHaveBeenCalledTimes(2);
  });

  it('⛔ en el teléfono no se imprime ni se ofrece reimprimir', async () => {
    await montar([PH], null, false);
    await guardarDosCajas();
    expect(imprimir).not.toHaveBeenCalled();
    expect(texto()).not.toContain('Reimprimir');
  });
});
