import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type {
  LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, OcsParaRecibirResponse, RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { AuthService } from '../../../../core/services/auth.service';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';

/**
 * Padre Hidalgo, 2026-12-18: «la mercancía a veces viene revuelta» y «que no se pierda la información». La carreta junta
 * varios productos sin guardar; el que vuelve a aparecer suma al mismo; y lo escaneado vive en el equipo: recargar la
 * página (un componente nuevo) trae la orden abierta y su carreta.
 */
const OCS: OcsParaRecibirResponse = {
  sucursal: '00', tope: 50, has_more: false,
  ocs: [{ folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', productos: 2, recibidos: 0 }],
};
const DETALLE: OcParaRecibirDetalle = {
  sucursal: '00', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE',
  productos: [
    { sku: 'PQ1', nombre: 'Paleta de fresa', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null },
    { sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null },
  ],
  fuera_de_oc: [],
};
const RECIBIDO = { sucursal: '00', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] } as unknown as LoRecibidoEnLaOcResponse;
const producto = (sku: string, nombre: string): LecturaEnLaOc => ({
  tipo: 'producto', sku, nombre, unidad_pedida: 'CJA', caja: { unidad: 'PZA', uxc: 40 }, unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false,
});
const POR_CODIGO: Record<string, LecturaEnLaOc> = { '7501': producto('PQ1', 'Paleta de fresa'), '7502': producto('PQ2', 'Chicle menta') };

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Recibir camión — la carreta (mercancía revuelta) y lo escaneado en el equipo', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  async function montar(): Promise<void> {
    fixture?.destroy();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '00');
    fixture.detectChanges();
    await tick();
    await tick();
    fixture.detectChanges();
  }
  async function escanear(codigo: string): Promise<void> {
    cmp.escaneo.set(codigo);
    await cmp.leer();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    localStorage.clear();
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '00', nombre: 'CEDIS' }] })),
      ocs: vi.fn(() => of(OCS)),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of(RECIBIDO)),
      leer: vi.fn((_f: string, _s: string, codigo: string) => of(POR_CODIGO[codigo] ?? { tipo: 'desconocido', codigo })),
      registrar: vi.fn((_f: string, b: RegistrarRecibidoRequest) => of({
        recibido: { id: b.request_key, sku: b.sku, nombre: b.sku, fuera_de_oc: false, sueltas: 0, kilos: null, estado: 'vigente' },
        cajas: b.cajas, etiquetas: [], repetido: false,
      } as unknown as RegistrarRecibidoResponse)),
    };
    await TestBed.configureTestingModule({
      imports: [AndenRecibirOcComponent],
      providers: [{ provide: RecepcionOcService, useValue: api }],
    }).compileComponents();
    TestBed.inject(AuthService).user.set({ sub: 'ana' } as never);
    await montar();
  });

  afterEach(() => fixture.destroy());

  it('⭐ revuelta: A, B, A — cada uno suma lo suyo, sin guardar al cambiar y sin volver a preguntar por A', async () => {
    cmp.abrirOc('0001234');
    await tick();
    await escanear('7501');
    await escanear('7502');
    await escanear('7501');
    expect(api['registrar']).not.toHaveBeenCalled();
    expect(api['leer']).toHaveBeenCalledTimes(2);
    const porSku = Object.fromEntries(cmp.enCarreta().map((p) => [p.sku, p.cajas.length]));
    expect(porSku).toEqual({ PQ1: 2, PQ2: 1 });
    expect(cmp.enCurso()?.sku).toBe('PQ1');
    expect(fixture.nativeElement.textContent).toContain('También en la carreta, sin guardar · 1');
    expect(fixture.nativeElement.textContent).toContain('Guardar todo (2)');
  });

  it('⭐ «Guardar todo» guarda cada producto con su llave; el que falta caducidad se queda y lo dice', async () => {
    cmp.abrirOc('0001234');
    await tick();
    await escanear('7501');
    cmp.anotar('2027-08');
    await escanear('7502');
    await cmp.guardarTodo();
    fixture.detectChanges();
    expect(api['registrar']).toHaveBeenCalledTimes(1);
    expect((api['registrar'].mock.calls[0][1] as RegistrarRecibidoRequest).sku).toBe('PQ1');
    expect(cmp.enCarreta().map((p) => p.sku)).toEqual(['PQ2']);
    expect(fixture.nativeElement.textContent).toContain('Anota la caducidad');
  });

  it('⛔ recargar la página no pierde nada: vuelve a la orden con su carreta y con las mismas llaves', async () => {
    cmp.abrirOc('0001234');
    await tick();
    await escanear('7501');
    cmp.anotar('2027-08');
    await escanear('7502');
    const llaves = cmp.enCarreta().map((p) => p.llave);
    await montar(); // la página se recargó: componente nuevo, misma memoria del equipo
    expect(cmp.folio()).toBe('0001234');
    expect(cmp.enCarreta().map((p) => p.llave)).toEqual(llaves);
    expect(cmp.enCarreta().find((p) => p.sku === 'PQ1')?.mesPropuesto).toBe('2027-08');
  });

  it('salir de la orden la deja en el equipo; guardada, ya no está', async () => {
    cmp.abrirOc('0001234');
    await tick();
    await escanear('7501');
    cmp.cerrarOc(true);
    await montar();
    expect(cmp.folio()).toBeNull(); // al salir se olvida cuál estaba abierta
    cmp.abrirOc('0001234');
    await tick();
    expect(cmp.enCarreta().map((p) => p.sku)).toEqual(['PQ1']);
    cmp.anotar('2027-08');
    expect(await cmp.guardar()).toBe(true);
    await tick();
    await montar();
    cmp.abrirOc('0001234');
    await tick();
    expect(cmp.enCarreta()).toEqual([]);
  });

  it('lo de otra persona en el mismo equipo no se mezcla', async () => {
    cmp.abrirOc('0001234');
    await tick();
    await escanear('7501');
    TestBed.inject(AuthService).user.set({ sub: 'beto' } as never);
    await montar();
    expect(cmp.folio()).toBeNull();
    cmp.abrirOc('0001234');
    await tick();
    expect(cmp.enCarreta()).toEqual([]);
  });
});

describe('Recibir camión — después de guardar', () => {
  it('la pantalla sube al campo de escaneo', async () => {
    localStorage.clear();
    const api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '00', nombre: 'CEDIS' }] })),
      ocs: vi.fn(() => of(OCS)), oc: vi.fn(() => of(DETALLE)), recibido: vi.fn(() => of(RECIBIDO)),
      leer: vi.fn(() => of(POR_CODIGO['7501'])),
      registrar: vi.fn((_f: string, b: RegistrarRecibidoRequest) => of({
        recibido: { id: 'x', sku: b.sku, nombre: b.sku, fuera_de_oc: false, sueltas: 0, kilos: null, estado: 'vigente' }, cajas: b.cajas, etiquetas: [], repetido: false,
      } as unknown as RegistrarRecibidoResponse)),
    };
    await TestBed.configureTestingModule({ imports: [AndenRecibirOcComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
    const f = TestBed.createComponent(AndenRecibirOcComponent);
    f.componentRef.setInput('sucursalInicial', '00');
    f.detectChanges(); await tick(); f.detectChanges();
    const c = f.componentInstance;
    c.abrirOc('0001234'); await tick(); f.detectChanges();
    c.escaneo.set('7501'); await c.leer(); c.anotar('2027-08'); f.detectChanges();
    const subir = vi.fn();
    (f.nativeElement as HTMLElement).querySelector('app-scan-field')!.scrollIntoView = subir;
    expect(await c.guardar()).toBe(true);
    await tick();
    expect(subir).toHaveBeenCalledWith({ block: 'start' });
    f.destroy();
  });
});
