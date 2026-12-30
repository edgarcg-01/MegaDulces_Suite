import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type {
  LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, ProductoEnElVale, RegistrarRecibidoRequest, RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';

/**
 * `[PQ.112.13]` DR39 (Edgar, 2026-12-29) — con vale en Kepler, la cantidad llega puesta y sólo falta la caducidad.
 * Servicio falso de respuesta conocida: el vale trae 12 cajas de chicle (480 piezas) y un producto que no estaba en la compra.
 */
const cant = (cajas: number) => ({ cajas, sueltas: 0, kilos: null, base: cajas * 40 });
const enVale = (trae: number, falta: number): ProductoEnElVale => ({ trae: cant(trae), falta: cant(falta) });
const detalle = (falta = 12): OcParaRecibirDetalle => ({
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', vale: { folio: 'V-9' }, vales: 1,
  productos: [
    { sku: 'PQ1', nombre: 'Paleta de fresa', unidad_pedida: 'CJA', cajas_recibidas: 3, kilos_recibidos: null, unidad_base: 'PZA', vale: enVale(3, 0) },
    { sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', cajas_recibidas: 12 - falta, kilos_recibidos: null, unidad_base: 'PZA', vale: enVale(12, falta) },
  ],
  fuera_de_oc: [{ sku: 'PQ7', nombre: 'Regaliz rojo', unidad_pedida: null, cajas_recibidas: 0, kilos_recibidos: null, unidad_base: 'PZA', vale: enVale(2, 2) }],
} as unknown as OcParaRecibirDetalle);
const lectura = (sku: string, nombre: string, falta: number, trae = falta): LecturaEnLaOc => ({
  tipo: 'producto', sku, nombre, unidad_pedida: 'CJA', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', liga_pendiente: false,
  fuera_de_oc: sku === 'PQ7', vale: { folio: 'V-9', ...enVale(trae, falta) },
});
const NADA = { sucursal: '01', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] } as unknown as LoRecibidoEnLaOcResponse;
const GUARDADO = {
  recibido: { id: 'r3', sku: 'PQ2', nombre: 'Chicle menta', sueltas: 0, kilos: null, estado: 'vigente' }, cajas: Array(12).fill({}), etiquetas: [], repetido: false,
} as unknown as RegistrarRecibidoResponse;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Recibir compra con el vale', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const raiz = () => fixture.nativeElement as HTMLElement;
  const texto = () => (raiz().textContent ?? '').replace(/\s+/g, ' ');
  const guardarBoton = () => raiz().querySelector<HTMLButtonElement>('button.ro-principal')!;
  const pedidos = () => api['registrar'].mock.calls.map((c) => c[1] as RegistrarRecibidoRequest);
  const ver = async () => { fixture.detectChanges(); await tick(); await tick(); fixture.detectChanges(); };
  const pasar = async (n: number) => { for (let i = 0; i < n; i++) { cmp.escaneo.set('750111'); await cmp.leer(); } await ver(); };

  beforeEach(async () => {
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of(detalle())), recibido: vi.fn(() => of(NADA)),
      leer: vi.fn(() => of(lectura('PQ2', 'Chicle menta', 12))),
      producto: vi.fn((_f: string, _s: string, sku: string) => of(sku === 'PQ7' ? lectura('PQ7', 'Regaliz rojo', 2) : lectura('PQ2', 'Chicle menta', 12))),
      registrar: vi.fn(() => of(GUARDADO)),
    };
    await TestBed.configureTestingModule({ imports: [AndenRecibirOcComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '01');
    await ver();
    cmp.abrirOc('0001234');
    await ver();
  });
  afterEach(() => fixture.destroy());

  it('⭐ la lista dice lo que trae el vale y lo completo va al final', () => {
    expect(texto()).toContain('Vale: 12 cajas');
    const filas = Array.from(raiz().querySelectorAll('.ro-prod-t')).map((x) => x.textContent?.trim());
    expect(filas.indexOf('Chicle menta')).toBeLessThan(filas.indexOf('Paleta de fresa'));
    expect(texto()).toContain('Completo');
  });

  it('⭐ una lectura, la caducidad y guardar: salen las 12 cajas del vale', async () => {
    await pasar(1);
    expect(raiz().querySelector<HTMLInputElement>('input[data-campo="total"]')!.value).toBe('12');
    expect(guardarBoton().disabled).toBe(true);
    cmp.anotar('2027-02');
    await ver();
    expect(guardarBoton().textContent).toContain('Guardar 12 cajas');
    await cmp.guardar();
    expect(pedidos()[0].cajas).toHaveLength(12);
    expect(pedidos()[0]).toMatchObject({ conteo: 'vale', vale: { folio: 'V-9', falta: 480 } });
  });

  it('⭐ la cantidad se cambia escribiendo encima, y dice cuánto va de menos', async () => {
    await pasar(1);
    const campo = raiz().querySelector<HTMLInputElement>('input[data-campo="total"]')!;
    campo.value = '11';
    campo.dispatchEvent(new Event('input'));
    cmp.anotar('2027-02');
    await ver();
    expect(texto()).toContain('1 caja menos que en el vale');
    await cmp.guardar();
    expect(pedidos()[0].cajas).toHaveLength(11);
    expect(pedidos()[0].conteo).toBe('tecleado');
  });

  it('⛔ pasó 3 cajas por el lector y el vale dice 12: pregunta antes de guardar', async () => {
    await pasar(3);
    cmp.anotar('2027-02');
    await ver();
    // Mientras pasa caja por caja no se le interrumpe: la pregunta sale al guardar, y contestarla guarda.
    expect(texto()).not.toContain('¿Cuántas llegaron?');
    expect(await cmp.guardar()).toBe(false);
    await ver();
    expect(texto()).toContain('¿Cuántas llegaron?');
    expect(pedidos()).toHaveLength(0);
    cmp.decir(true);
    await ver();
    expect(pedidos()[0].cajas).toHaveLength(3);
  });

  it('⛔ un código de dos productos se pregunta en cada caja: no suma solo al que se escogió antes', async () => {
    const dos = { tipo: 'ambiguo', candidatos: [{ sku: 'PQ2', nombre: 'Chicle menta' }, { sku: 'PQ7', nombre: 'Regaliz rojo' }] } as unknown as LecturaEnLaOc;
    api['leer'].mockReturnValue(of(dos));
    await pasar(1);
    await cmp.elegirCandidato('750111', 'PQ2', 'Chicle menta');
    await ver();
    expect(cmp.enCurso()).toMatchObject({ sku: 'PQ2', totalTecleado: 12, escaneadas: 1 });
    await pasar(1);
    expect(api['leer']).toHaveBeenCalledTimes(2);
    expect(cmp.enCurso()?.escaneadas).toBe(1);
  });

  it('⛔ por http el navegador no trae crypto.randomUUID: el producto se abre igual', async () => {
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    try { await pasar(1); } finally { vi.unstubAllGlobals(); }
    expect(cmp.enCurso()?.llave).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('lo que viene en el vale y no en la orden se toca y se recibe', async () => {
    const boton = Array.from(raiz().querySelectorAll<HTMLButtonElement>('button.ro-tocar')).find((b) => b.textContent?.includes('Regaliz rojo'))!;
    boton.click();
    await ver();
    expect(api['producto']).toHaveBeenCalledWith('0001234', '01', 'PQ7');
    expect(cmp.enCurso()?.totalTecleado).toBe(2);
  });

  it('⭐ otra persona recibió 7: la cantidad pasa a 5 y lo dice', async () => {
    await pasar(1);
    api['oc'].mockReturnValue(of(detalle(5)));
    await cmp.cargarOc(true);
    await ver();
    expect(cmp.enCurso()?.totalTecleado).toBe(5);
    expect(texto()).toContain('Cambió lo que falta: faltan 5 cajas.');
  });

  it('⛔ guardar sin respuesta: lo capturado no se mueve y el reintento manda la misma llave y las mismas cajas', async () => {
    await pasar(1);
    cmp.anotar('2027-02');
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    expect(await cmp.guardar()).toBe(false);
    api['oc'].mockReturnValue(of(detalle(0)));
    await cmp.cargarOc(true);
    expect(cmp.enCurso()?.totalTecleado).toBe(12);
    expect(await cmp.guardar()).toBe(true);
    expect(pedidos()[1]).toEqual(pedidos()[0]);
  });

  it('⛔ el servidor dice que ya no falta tanto (409): la cantidad se pone al día', async () => {
    await pasar(1);
    cmp.anotar('2027-02');
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: 'Ya no falta eso.' } })));
    api['oc'].mockReturnValue(of(detalle(5)));
    await cmp.guardar();
    await ver();
    expect(cmp.enCurso()?.totalTecleado).toBe(5);
    expect(cmp.enCurso()?.mesPropuesto).toBe('2027-02');
  });

  it('⛔ el lector cayó en el campo de la cantidad: vuelve la del vale y no queda como corregida', async () => {
    await pasar(1);
    const campo = raiz().querySelector<HTMLInputElement>('input[data-campo="total"]')!;
    let v = '';
    for (const c of '750111') {
      campo.dispatchEvent(new InputEvent('beforeinput', { data: c }));
      v += c;
      campo.value = v;
      campo.dispatchEvent(new Event('input'));
    }
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await ver();
    expect(cmp.enCurso()?.totalTecleado).toBe(12);
    expect(cmp.enCurso()?.corregida).toBe(false);
    expect(cmp.enCurso()?.escaneadas).toBe(2);
  });

  it('sin vale se recibe como antes: cada lectura es una caja', async () => {
    cmp.descartar(true);
    api['leer'].mockReturnValue(of({ ...lectura('PQ2', 'Chicle menta', 12), vale: null }));
    await pasar(2);
    expect(cmp.enCurso()?.cajas).toHaveLength(2);
    expect(raiz().querySelector('input[data-campo="total"]')).toBeNull();
  });
});
