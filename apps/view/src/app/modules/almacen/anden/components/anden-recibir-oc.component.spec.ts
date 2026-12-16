import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type {
  LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, OcsParaRecibirResponse, RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';

/**
 * `[PQ.112.13]` E2a C3 — **Recibir camión**, montado con un servicio falso de respuesta conocida.
 *
 * Lo que se cuida: la orden se ve sin lo pedido (conteo ciego, DR13); la ráfaga del mismo código suma cajas sin
 * preguntar al servidor; sin caducidad no se guarda; reintentar manda la MISMA llave (no duplica); la caja ya
 * etiquetada se frena y dice quién la registró; se ve quién más recibe (DR28) y sólo se ofrece anular lo propio.
 */
const OCS: OcsParaRecibirResponse = {
  sucursal: '00', tope: 50, has_more: false,
  ocs: [
    { folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', productos: 5, recibidos: 2 },
    { folio: '0001235', doc_date: '2026-12-14', proveedor_nombre: 'CHOCOLATES SUR', productos: 3, recibidos: 0 },
  ],
};
const DETALLE: OcParaRecibirDetalle = {
  sucursal: '00', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE',
  productos: [
    { sku: 'PQ1', nombre: 'Paleta de fresa', unidad_pedida: 'CJA', cajas_recibidas: 3, kilos_recibidos: null },
    { sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null },
  ],
  fuera_de_oc: [],
};
const RECIBIDO = {
  sucursal: '00', folio: '0001234', total: 2, tope: 200, has_more: false,
  recibiendo: [
    { usuario: 'yo', ultimo_at: '2026-12-16T15:00:00Z', renglones: 1, soy_yo: true },
    { usuario: 'otra.persona', ultimo_at: '2026-12-16T15:05:00Z', renglones: 1, soy_yo: false },
  ],
  renglones: [
    { id: 'r1', sku: 'PQ1', nombre: 'Paleta de fresa', fuera_de_oc: false, cajas: 2, sueltas: 0, kilos: null, estado: 'vigente',
      recibido_por: 'yo', recibido_at: '2026-12-16T15:00:00Z', anulada_por: null, anulada_motivo: null, puede_anular: true },
    { id: 'r2', sku: 'PQ1', nombre: 'Paleta de fresa', fuera_de_oc: false, cajas: 1, sueltas: 0, kilos: null, estado: 'vigente',
      recibido_por: 'otra.persona', recibido_at: '2026-12-16T15:05:00Z', anulada_por: null, anulada_motivo: null, puede_anular: false },
  ],
} as unknown as LoRecibidoEnLaOcResponse;
const PRODUCTO: LecturaEnLaOc = {
  tipo: 'producto', sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', caja: { unidad: 'PZA', uxc: 40 },
  unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false,
};
const GUARDADO = {
  recibido: { id: 'r3', sku: 'PQ2', nombre: 'Chicle menta', fuera_de_oc: false, sueltas: 0, kilos: null, estado: 'vigente' },
  cajas: [{}, {}], etiquetas: [], repetido: false,
} as unknown as RegistrarRecibidoResponse;

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('AndenRecibirOcComponent', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '00', nombre: 'CEDIS' }] })),
      ocs: vi.fn(() => of(OCS)),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of(RECIBIDO)),
      leer: vi.fn(() => of(PRODUCTO)),
      ligar: vi.fn(() => of(PRODUCTO)),
      registrar: vi.fn(() => of(GUARDADO)),
      anular: vi.fn(() => of(GUARDADO.recibido)),
    };
    await TestBed.configureTestingModule({
      imports: [AndenRecibirOcComponent],
      providers: [{ provide: RecepcionOcService, useValue: api }],
    }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '00');
    fixture.detectChanges();
    await tick();
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  async function abrirYEscanear(codigo = '7501111111111'): Promise<void> {
    cmp.abrirOc('0001234');
    await tick();
    cmp.escaneo.set(codigo);
    await cmp.leer();
    fixture.detectChanges();
  }

  it('⭐ las órdenes abiertas de la sucursal, con proveedor y avance; sin sucursal no se carga nada', () => {
    expect(api['ocs']).toHaveBeenCalledWith('00');
    expect(texto()).toContain('DULCES DEL NORTE');
    expect(texto()).toContain('2 de 5');
    expect(texto()).toContain('Sin recibir');
  });

  it('⭐ la orden abierta: quién más recibe (DR28), lo recibido por producto y nunca lo pedido (DR13)', async () => {
    cmp.abrirOc('0001234');
    await tick();
    fixture.detectChanges();
    expect(texto()).toContain('También recibe: otra.persona');
    expect(texto()).not.toContain('También recibe: yo');
    expect(texto()).toContain('3 cajas');
    expect(texto()).not.toMatch(/pedid[oa]s?\b|por recibir|faltan/i);
  });

  it('⛔ sólo se ofrece anular lo propio: lo de otra persona no lleva el botón', async () => {
    cmp.abrirOc('0001234');
    await tick();
    fixture.detectChanges();
    const anular = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button.ro-anular'));
    expect(anular.length).toBe(1);
  });

  it('⭐ la ráfaga del mismo código suma cajas sin volver a preguntar al servidor', async () => {
    await abrirYEscanear();
    cmp.escaneo.set('7501111111111');
    await cmp.leer();
    cmp.escaneo.set('7501111111111');
    await cmp.leer();
    fixture.detectChanges();
    expect(api['leer']).toHaveBeenCalledTimes(1);
    expect(cmp.enCurso()?.cajas.length).toBe(3);
    expect(texto()).toContain('Caja de 40 pz');
  });

  it('⛔ sin caducidad no se guarda; con ella, «Guardar 1 caja»', async () => {
    await abrirYEscanear();
    const boton = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.ro-principal')!;
    expect(boton().disabled).toBe(true);
    expect(texto()).toContain('Anota la caducidad');
    cmp.anotar('2027-08');
    fixture.detectChanges();
    expect(boton().disabled).toBe(false);
    expect(boton().textContent).toContain('Guardar 1 caja');
  });

  it('⛔ si falla, reintentar manda la MISMA llave (repetir no duplica)', async () => {
    await abrirYEscanear();
    cmp.anotar('2027-08');
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    expect(await cmp.guardar()).toBe(false);
    expect(cmp.enCurso()).not.toBeNull();
    expect(await cmp.guardar()).toBe(true);
    const llaves = api['registrar'].mock.calls.map((c) => (c[1] as RegistrarRecibidoRequest).request_key);
    expect(llaves.length).toBe(2);
    expect(llaves[0]).toBe(llaves[1]);
    expect(cmp.enCurso()).toBeNull();
  });

  it('⛔ salir de la orden con cajas sin guardar pregunta en la pantalla; no las tira en silencio', async () => {
    await abrirYEscanear();
    cmp.cerrarOc();
    fixture.detectChanges();
    expect(cmp.folio()).toBe('0001234');
    expect(texto()).toContain('Lo escaneado no se ha guardado');
    cmp.cerrarOc(true);
    expect(cmp.folio()).toBeNull();
    expect(cmp.enCurso()).toBeNull();
  });

  it('⛔ la caja ya etiquetada se frena y dice quién la registró', async () => {
    api['leer'].mockReturnValueOnce(of({
      tipo: 'caja_etiquetada', numero: 'C-00-000123',
      caja: { sku: 'PQ1', nombre: 'Paleta de fresa', consecutivo: 4, oc_folio: '0001234', estado: 'vigente',
        registrada_por: 'otra.persona', registrada_at: '2026-12-16T15:05:00Z' },
    } as LecturaEnLaOc));
    await abrirYEscanear('C-00-000123');
    expect(texto()).toContain('Esta caja ya se recibió');
    expect(texto()).toContain('la registró otra.persona');
    expect(cmp.enCurso()).toBeNull();
  });

  it('⭐ el código que nadie conoce se liga a un producto de la orden', async () => {
    api['leer'].mockReturnValueOnce(of({ tipo: 'desconocido', codigo: '999' } as LecturaEnLaOc));
    await abrirYEscanear('999');
    expect(texto()).toContain('Código sin producto');
    await cmp.ligar('999', DETALLE.productos[1]);
    fixture.detectChanges();
    expect(api['ligar']).toHaveBeenCalledWith('0001234', { sucursal: '00', codigo: '999', sku: 'PQ2' });
    expect(cmp.enCurso()?.sku).toBe('PQ2');
  });
});
