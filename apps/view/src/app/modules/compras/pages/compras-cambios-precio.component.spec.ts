import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ConfirmationService, MessageService } from 'primeng/api';
import {
  PRODUCT_PRICE_MONEY,
  type ProductPriceChangeActionResultDto,
  type ProductPriceChangeDetailDto,
  type ProductPriceChangeListDto,
  type ProductPriceChangePlanDto,
  type ProductPriceChangeStatus,
  type ProductPriceChangeSummaryDto,
  type ProductPriceServerStateDto,
  type ProductPriceStateDto,
  type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/**
 * `[CPK.1.4]` Las dos pantallas de «Cambios de costo y precio», montadas (montar compila la plantilla: `tsc` no mira
 * adentro). Lo que cuidan:
 *  · bandeja: a quien propuso no se le ofrece aprobar (el servidor también lo niega); «Visto en Kepler» no se ofrece
 *    mientras no hay ninguno; aprobar con doble clic llama una sola vez;
 *  · captura: un producto que no se puede proponer lo dice arriba, con su liga, y no pide capturar; el plan se pide
 *    solo, una vez por pausa y sin el motivo; el botón espera el motivo y el doble clic propone una sola vez; al
 *    proponer se queda con el motivo y el documento para el siguiente producto; con la lista del proveedor el botón
 *    dice «Proponer y aprobar»; buscar otro producto con valores escritos pregunta antes de borrarlos.
 * Los datos son inventados (repo público): ninguna cifra ni nombre del negocio.
 */

const TODOS: ProductPriceChangeStatus[] = ['proposed', 'approved', 'rejected', 'cancelled', 'expired', 'captured'];
const porEstado = (p: Partial<Record<ProductPriceChangeStatus, number>> = {}) =>
  Object.fromEntries(TODOS.map((s) => [s, p[s] ?? 0])) as Record<ProductPriceChangeStatus, number>;

const RESUMEN = (p: Partial<ProductPriceChangeSummaryDto> = {}): ProductPriceChangeSummaryDto => ({
  id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'price', branch: null,
  status: 'proposed', reason: 'Lista nueva', proposed_by: 'Persona A', proposed_at: '2026-12-20T16:00:00.000Z',
  decided_by: null, decided_at: null, fields_total: 1, proposed_by_me: false, ...p,
});

const LISTA = (items: ProductPriceChangeSummaryDto[], por: Partial<Record<ProductPriceChangeStatus, number>> = {}): ProductPriceChangeListDto => ({
  items, total: items.length, by_status: porEstado({ proposed: items.length, ...por }),
});

const DETALLE = (p: Partial<ProductPriceChangeDetailDto> = {}): ProductPriceChangeDetailDto => ({
  ...RESUMEN(p),
  money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null,
  units: ['PZA', null, null], iva: '0', ieps: '0', supplier_names: {}, decision_note: null, planner_version: 'prueba',
  servers: ['00', '01'].map((server) => ({
    server, blockers: [], notices: [],
    fields: [{ server, table: 'kdii' as const, row_key: 'P1', field: 'c90', old_value: '10.00', new_value: '11.00' }],
  })),
  history: [], history_complete: true, captured_at: null, match: null,
  ...p,
});

const RESULTADO = (status: ProductPriceChangeStatus): ProductPriceChangeActionResultDto =>
  ({ id: 'c1', folio: 'CPK-1', status, outcome: 'done', message: 'Listo.' });

const FICHA = (server: string, p: Partial<ProductPriceServerStateDto> = {}): ProductPriceServerStateDto => ({
  server, description: 'Producto de prueba', supplier_code: 'PR1',
  units: ['PZA', null, null], factors: ['1', null, null], costs: ['8.00', null, null], markups: ['25', null, null],
  prices: ['10.00', null, null], iva: '0', ieps: '0',
  supplier_rows: [{ supplier_code: 'PR1', cost: '8.00', discounts: ['0', '0', '0'], totals: ['8.00', '0.00', '0.00'] }],
  tiers: [], ...p,
});

const ESTADO = (p: Partial<ProductPriceStateDto> = {}): ProductPriceStateDto => ({
  product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY,
  read_at: { kdii: '2026-12-22T15:00:00.000Z', kdpv_prov_prod: null, kdpv_prod_util: null },
  servers: [FICHA('00'), FICHA('01')], missing_servers: [], mismatched_fields: [], active_change: null,
  supplier_names: { PR1: 'Proveedor de prueba' }, ...p,
});

const PLAN = (p: Partial<ProductPriceChangePlanDto> = {}): ProductPriceChangePlanDto => ({
  product_code: 'P1', kind: 'price', money: PRODUCT_PRICE_MONEY,
  servers: DETALLE().servers, missing_servers: [], mismatched_fields: [], fields_total: 2,
  can_propose: false, why_not: ['falta el motivo'], applies_without_second_signature: false, ...p,
});

function servicio() {
  return {
    lista: vi.fn(() => of(LISTA([RESUMEN()]))),
    detalle: vi.fn(() => of(DETALLE())),
    estado: vi.fn(() => of(ESTADO())),
    vistaPrevia: vi.fn((dto: ProposeProductPriceChangeDto) => of(PLAN({ product_code: dto.product_code }))),
    proponer: vi.fn(),
    subirEvidencia: vi.fn(),
    aprobar: vi.fn(),
    rechazar: vi.fn(),
    cancelar: vi.fn(),
  };
}

function configurar(svc: ReturnType<typeof servicio>, permisos: Permission[]) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]), provideLocationMocks(),
      { provide: CambiosPrecioService, useValue: svc },
      { provide: AuthService, useValue: { user: signal({ sub: 'U-YO', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false } },
    ],
  });
}

const asentar = async <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
/** La pausa con que la captura pide el plan (450 ms), con el reloj falso: la prueba corre sin zone y `whenStable` no la espera. */
const pasarLaPausa = <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); vi.advanceTimersByTime(500); fix.detectChanges(); };
/** Teclea el precio normal de la primera unidad de «Markup y precios». */
const precioNormal = (c: ComprasCambioPrecioNuevoComponent, valor: string) => c.hojas.update((us) => us.map((u, i) => (i ? u : { ...u, normal: { campo: 'precio' as const, valor } })));
const botones = (fix: ComponentFixture<unknown>) =>
  Array.from((fix.nativeElement as HTMLElement).querySelectorAll('button')).map((b) => (b.textContent ?? '').trim());

describe('[CPK.1.4] bandeja de cambios de costo y precio', () => {
  const AMBAS = [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR];

  it('a quien propuso no se le ofrece aprobar ni rechazar; sí cancelar', async () => {
    const svc = servicio();
    svc.detalle.mockReturnValue(of(DETALLE({ proposed_by_me: true })));
    configurar(svc, AMBAS);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    fix.componentInstance.abrir('c1');
    await asentar(fix);
    const b = botones(fix);
    expect(b).toContain('Cancelar cambio');
    expect(b).not.toContain('Aprobar');
    expect(b).not.toContain('Rechazar');
  });

  it('[control] a otra persona con la llave de aprobar sí se le ofrece', async () => {
    const svc = servicio();
    configurar(svc, AMBAS);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    fix.componentInstance.abrir('c1');
    await asentar(fix);
    expect(botones(fix)).toContain('Aprobar');
    // El plan, en palabras y una sola vez para las dos sucursales.
    const texto = (fix.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Precio · pieza');
    expect(texto).toContain('Las 2');
    expect(texto).not.toMatch(/\bc90\b|kdii/);
  });

  it('«Visto en Kepler» no se ofrece sin ninguno; con uno, sí', async () => {
    const svc = servicio();
    configurar(svc, AMBAS);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    expect(fix.componentInstance.opcionesEstado().map((o) => o.value)).not.toContain('captured');
    fix.componentInstance.datos.set(LISTA([RESUMEN()], { captured: 1 }));
    expect(fix.componentInstance.opcionesEstado().map((o) => o.value)).toContain('captured');
  });

  it('la fila entera abre el cambio (con el mouse y, por la selección de la tabla, con el teclado)', async () => {
    const svc = servicio();
    configurar(svc, [Permission.COMMERCIAL_PRICE_CHANGE_APROBAR]);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    const fila = (fix.nativeElement as HTMLElement).querySelector('tbody tr') as HTMLElement;
    expect(fila.getAttribute('tabindex')).not.toBeNull();
    fila.querySelector('td:nth-child(4)')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await asentar(fix);
    expect(svc.detalle).toHaveBeenCalledWith('c1');
  });

  it('aprobar con doble clic llama una sola vez', async () => {
    const svc = servicio();
    const respuesta = new Subject<ProductPriceChangeActionResultDto>();
    svc.aprobar.mockReturnValue(respuesta);
    configurar(svc, AMBAS);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    fix.componentInstance.abrir('c1');
    await asentar(fix);
    fix.componentInstance.aprobar();
    fix.componentInstance.aprobar();
    expect(svc.aprobar).toHaveBeenCalledTimes(1);
    respuesta.next(RESULTADO('approved'));
    respuesta.complete();
  });
});

describe('[CPK.1.4] proponer cambio de costo o precio', () => {
  const PROPONE = [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER];
  afterEach(() => vi.useRealTimers());

  async function montarCon(svc: ReturnType<typeof servicio>) {
    configurar(svc, PROPONE);
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    await asentar(fix);
    fix.componentInstance.sku.set('P1');
    fix.componentInstance.buscar();
    await asentar(fix);
    return fix;
  }

  it('la ficha distinta entre sucursales: lo dice con su liga a Mantenimiento y no pide capturar', async () => {
    const svc = servicio();
    svc.estado.mockReturnValue(of(ESTADO({ mismatched_fields: ['precios'] })));
    const fix = await montarCon(svc);
    const el = fix.nativeElement as HTMLElement;
    expect(el.textContent).toContain('La ficha no es igual en todas las sucursales: precios.');
    expect(el.querySelector('a[href*="/compras/catalogo/mantenimiento"]')?.textContent).toContain('Corregir en Mantenimiento');
    expect(el.textContent).not.toContain('Qué cambia');
    expect(botones(fix)).not.toContain('Proponer cambio');
    expect(svc.vistaPrevia).not.toHaveBeenCalled();
  });

  it('[control] un producto igual en todas: pide capturar, con el precio de hoy por unidad y su base', async () => {
    const svc = servicio();
    const fix = await montarCon(svc);
    const texto = (fix.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Qué cambia');
    expect(texto).toContain('pieza');
    expect(texto).toContain('sin impuestos');
    expect(texto).toContain('Proveedor de prueba (PR1)');
  });

  it('el plan se pide solo, una vez por pausa y sin el motivo; el botón espera el motivo y el doble clic propone una vez', async () => {
    const svc = servicio();
    const respuesta = new Subject<ProductPriceChangeActionResultDto>();
    svc.proponer.mockReturnValue(respuesta);
    const fix = await montarCon(svc);
    const c = fix.componentInstance;

    vi.useFakeTimers();
    c.cambiarTipo('price_sheet');
    precioNormal(c, '1');
    fix.detectChanges();
    vi.advanceTimersByTime(200); // a media pausa llega otra tecla: el primer pedido no sale
    precioNormal(c, '11');
    pasarLaPausa(fix);

    expect(svc.vistaPrevia).toHaveBeenCalledTimes(1);
    const pedido = svc.vistaPrevia.mock.calls[0][0];
    expect(pedido.reason).toBe('');
    expect(pedido.sheet).toEqual([{ unit: 'PZA', price: '11' }]);
    expect(c.sePuede()).toBe(false);
    expect(c.porQueNoBoton()).toBe('Falta el motivo (de 3 a 80 letras).');
    // «falta el motivo» no se repite como freno: el motivo tiene su campo.
    expect(c.frenos()).toEqual([]);

    c.motivo.set('Lista nueva del proveedor');
    pasarLaPausa(fix);
    expect(svc.vistaPrevia).toHaveBeenCalledTimes(1); // escribir el motivo no vuelve a pedir el plan
    expect(c.sePuede()).toBe(true);

    c.proponer();
    c.proponer();
    expect(svc.proponer).toHaveBeenCalledTimes(1);
    expect(svc.proponer.mock.calls[0][0]).toMatchObject({ kind: 'price_sheet', reason: 'Lista nueva del proveedor', sheet: [{ unit: 'PZA', price: '11' }] });
    respuesta.complete();
  });

  it('un freno del servidor deja el botón apagado y se dice con sus palabras', async () => {
    const svc = servicio();
    svc.vistaPrevia.mockReturnValue(of(PLAN({ why_not: ['Padre Hidalgo: el precio no sale con un markup de 4 decimales', 'falta el motivo'] })));
    const fix = await montarCon(svc);
    const c = fix.componentInstance;
    vi.useFakeTimers();
    c.cambiarTipo('price_sheet');
    precioNormal(c, '11');
    c.motivo.set('Lista nueva del proveedor');
    pasarLaPausa(fix);
    expect(c.frenos()).toEqual(['Padre Hidalgo: el precio no sale con un markup de 4 decimales']);
    expect(c.sePuede()).toBe(false);
    expect(c.porQueNoBoton()).toBe('Este cambio no se puede proponer.');
  });

  it('al proponer se queda: dice el folio con su liga, limpia el producto y deja el motivo y el documento', async () => {
    const svc = servicio();
    svc.vistaPrevia.mockReturnValue(of(PLAN({ kind: 'supplier_cost', why_not: [] })));
    svc.proponer.mockReturnValue(of(RESULTADO('approved')));
    const fix = await montarCon(svc);
    const c = fix.componentInstance;
    vi.useFakeTimers();
    c.evidencia.set({ key: 'llave/lista.pdf', file_name: 'lista.pdf' });
    c.costo.set('9');
    c.motivo.set('Lista de enero del proveedor');
    pasarLaPausa(fix);
    expect(c.sePuede()).toBe(true);
    expect(c.hasUnsavedChanges()).toBe(true);

    c.proponer();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    expect(el.textContent).toContain('CPK-1');
    expect(el.querySelector('a[href*="cambio=c1"]')?.textContent).toContain('Ver el cambio');
    expect(c.estado()).toBeNull();
    expect(c.sku()).toBe('');
    expect(c.motivo()).toBe('Lista de enero del proveedor');
    expect(c.evidencia()?.file_name).toBe('lista.pdf');
    // Lo propuesto ya no es trabajo por perder: salir no pregunta.
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('con la lista del proveedor el botón dice «Proponer y aprobar»; sin ella, «Proponer cambio»', async () => {
    const svc = servicio();
    svc.vistaPrevia.mockReturnValue(of(PLAN({ kind: 'supplier_cost', why_not: [] })));
    const fix = await montarCon(svc);
    const c = fix.componentInstance;
    vi.useFakeTimers();
    c.costo.set('9');
    c.motivo.set('Lista de enero del proveedor');
    pasarLaPausa(fix);
    expect(botones(fix)).toContain('Proponer cambio');
    expect(botones(fix)).not.toContain('Proponer y aprobar');
    c.evidencia.set({ key: 'llave/lista.pdf', file_name: 'lista.pdf' });
    pasarLaPausa(fix);
    expect(botones(fix)).toContain('Proponer y aprobar');
    expect((fix.nativeElement as HTMLElement).textContent).toContain('queda aprobado al proponerlo, sin segunda firma');
  });

  it('buscar otro producto con valores escritos pregunta antes de borrarlos; sin valores, busca directo', async () => {
    const svc = servicio();
    const fix = await montarCon(svc);
    const c = fix.componentInstance;
    const confirmar = vi.spyOn(fix.debugElement.injector.get(ConfirmationService), 'confirm');
    c.sku.set('P2');
    c.buscar();
    expect(confirmar).not.toHaveBeenCalled();
    expect(svc.estado).toHaveBeenCalledTimes(2);

    c.cambiarTipo('price_sheet');
    precioNormal(c, '11');
    c.cambiarTipo('supplier_cost'); // cambiar de tipo no borra lo tecleado
    expect(c.hojas()[0].normal?.valor).toBe('11');
    c.sku.set('P3');
    c.buscar();
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(svc.estado).toHaveBeenCalledTimes(2);
  });

  describe('la lista adjunta es de un proveedor', () => {
    const DE_OTRO = () => ESTADO({
      product_code: 'P2', supplier_names: { PR2: 'Otro proveedor' },
      servers: ['00', '01'].map((s) => FICHA(s, {
        supplier_code: 'PR2', supplier_rows: [{ supplier_code: 'PR2', cost: '8.00', discounts: ['0', '0', '0'], totals: ['8.00', '0.00', '0.00'] }],
      })),
    });
    const archivo = { target: { files: [new File(['x'], 'lista.pdf')], value: '' } } as unknown as Event;
    const texto = (fix: ComponentFixture<unknown>) => (fix.nativeElement as HTMLElement).textContent ?? '';
    const montarConLista = async () => {
      const svc = servicio();
      svc.vistaPrevia.mockReturnValue(of(PLAN({ kind: 'supplier_cost', why_not: [] })));
      svc.proponer.mockReturnValue(of(RESULTADO('approved')));
      svc.subirEvidencia.mockReturnValue(of({ key: 'llave/lista.pdf', file_name: 'lista.pdf' }));
      const fix = await montarCon(svc);
      vi.useFakeTimers();
      fix.componentInstance.subir(archivo);
      return { svc, fix, c: fix.componentInstance };
    };
    const buscar = (fix: ComponentFixture<ComprasCambioPrecioNuevoComponent>, sku: string) => {
      fix.componentInstance.sku.set(sku);
      fix.componentInstance.buscar();
      fix.detectChanges();
    };
    const proponerCosto = (fix: ComponentFixture<ComprasCambioPrecioNuevoComponent>) => {
      fix.componentInstance.costo.set('9');
      fix.componentInstance.motivo.set('Lista de enero');
      pasarLaPausa(fix);
      fix.componentInstance.proponer();
      fix.detectChanges();
    };

    it('tras proponer, un producto de otro proveedor la quita, lo dice y vuelve a pedir segunda firma', async () => {
      const { svc, fix, c } = await montarConLista();
      proponerCosto(fix);
      expect(svc.proponer.mock.calls[0][0].evidence_url).toBe('llave/lista.pdf');
      svc.estado.mockReturnValue(of(DE_OTRO()));
      const avisar = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
      buscar(fix, 'P2');
      expect(avisar).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Se quitó el documento' }));
      expect(c.evidencia()).toBeNull();
      expect(texto(fix)).toContain('Se quitó «lista.pdf»: es de Proveedor de prueba');
      expect(texto(fix)).not.toContain('documento siguen puestos');
      c.costo.set('9');
      pasarLaPausa(fix);
      expect(botones(fix)).toContain('Proponer cambio');
      expect(botones(fix)).not.toContain('Proponer y aprobar');
      c.proponer();
      expect(svc.proponer.mock.calls[1][0]).toMatchObject({ product_code: 'P2', supplier_code: 'PR2' });
      expect(svc.proponer.mock.calls[1][0].evidence_url ?? null).toBeNull();
      expect(c.motivo()).toBe('Lista de enero');
    });

    it('[control] otro producto del mismo proveedor la conserva, también al tercero', async () => {
      const { fix, c } = await montarConLista();
      proponerCosto(fix);
      buscar(fix, 'P1');
      proponerCosto(fix);
      buscar(fix, 'P1');
      expect(c.evidencia()?.file_name).toBe('lista.pdf');
      expect(texto(fix)).not.toContain('Se quitó');
    });

    it('sin proponer, buscar un producto de otro proveedor también la quita', async () => {
      const { svc, fix, c } = await montarConLista();
      svc.estado.mockReturnValue(of(DE_OTRO()));
      buscar(fix, 'P2');
      expect(c.evidencia()).toBeNull();
    });

    it('en el producto donde se adjuntó se puede corregir el proveedor; en el siguiente, elegir otro la quita', async () => {
      const { fix, c } = await montarConLista();
      c.elegirProveedor('PR9');
      expect(c.evidencia()).not.toBeNull();
      c.elegirProveedor('PR1');
      buscar(fix, 'P1');
      expect(c.evidencia()).not.toBeNull();
      c.elegirProveedor('PR9');
      expect(c.evidencia()).toBeNull();
    });

    it('si termina de subir ya con otro producto en pantalla, no se le pega', async () => {
      const { svc, fix, c } = await montarConLista();
      c.quitarEvidencia();
      const subida = new Subject<{ key: string; file_name: string }>();
      svc.subirEvidencia.mockReturnValue(subida);
      c.subir(archivo);
      svc.estado.mockReturnValue(of(DE_OTRO()));
      buscar(fix, 'P2');
      subida.next({ key: 'llave/lista.pdf', file_name: 'lista.pdf' });
      expect(c.evidencia()).toBeNull();
    });

    it('adjuntar la de este proveedor quita el aviso', async () => {
      const { svc, fix, c } = await montarConLista();
      svc.estado.mockReturnValue(of(DE_OTRO()));
      buscar(fix, 'P2');
      expect(texto(fix)).toContain('Adjunta el documento de este proveedor');
      c.subir(archivo);
      fix.detectChanges();
      expect(c.evidencia()).not.toBeNull();
      expect(texto(fix)).not.toContain('Adjunta el documento de este proveedor');
    });
  });
});
