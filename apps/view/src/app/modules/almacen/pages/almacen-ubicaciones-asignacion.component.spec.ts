import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ProductLocationDetail, ProductLocationsList, WarehouseLocationRow } from '@megadulces/contracts';
import { AlmacenUbicacionesAsignacionComponent } from './almacen-ubicaciones-asignacion.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { UsoService } from '../../../core/services/uso.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[UB.RF.11]` «Ubicar productos» montada de verdad (plantilla + signals) con el servidor simulado. Se
 * prueba como la usa la persona: escribe (o el lector «teclea») en el ÚNICO campo y Enter. Incluye lo
 * que cubría el censo de UB.3b (que ahora es este mismo campo) y lo nuevo de la pantalla rehecha.
 */

const PH = { id: 'w-ph', code: '01', name: 'Padre Hidalgo' };
const ROW = (code: string, p: Partial<WarehouseLocationRow> = {}): WarehouseLocationRow => ({
  id: 'b-' + code, warehouse_id: PH.id, warehouse_code: '01', code, label: null, familia: 'ubicacion', zona: code[0] as 'B' | 'T',
  pasillo: code[1], rack: Number(code.slice(2, 4)), nivel: Number(code[4]), tipo: code[0] === 'B' ? 'surtido' : 'tienda_piso',
  estado: 'activa', motivo_estado: null, pick_sequence: 1, renglones_con_cantidad: 0, renglones_totales: 0, productos_asignados: 0, updated_at: '2026-11-19T00:00:00Z', ...p,
});
const DETALLE = (asignaciones: ProductLocationDetail['asignaciones'] = []): ProductLocationDetail => ({
  warehouse: PH, product: { id: 'p-07302', sku: '07302', nombre: 'AVILA MAZAPAN 40' }, ficha_kepler: true, aviso: null, asignaciones,
  presentaciones: [
    { peldano: 1, rotulo: 'PAQ', factor: 1, fuente: 'base', codigos: ['7502212930012'], es_caja: false },
    { peldano: 2, rotulo: 'CJA', factor: 20, fuente: 'capturado', codigos: ['C07302'], es_caja: true },
  ],
});
const LISTA = (p: Partial<ProductLocationsList> = {}): ProductLocationsList => ({
  warehouse: PH, ficha_kepler: true, universo: 9050, total: 9042, sin_ubicacion: 9042, con_tienda: 8, con_bodega: 0, con_venta: 3039, ubicaciones_bodega: 0,
  orden: 'venta', limit: 50, offset: 0,
  filas: [
    { product_id: 'p-02009', sku: '02009', nombre: 'BUBBALOO TUTI-FRUTI 239.7GR/47', surtido_fijo: [], asignaciones: 1, lugares: [{ papel: 'exhibicion_tienda', code: 'TA011', presentacion: 1, rotulo: 'PAQ' }] },
    { product_id: 'p-07302', sku: '07302', nombre: 'AVILA MAZAPAN 40', surtido_fijo: [], asignaciones: 0, lugares: [] },
  ],
  ...p,
});

let gestiona = true;
function montar(opts: { ubicaciones?: WarehouseLocationRow[]; detalle?: ProductLocationDetail; lista?: ProductLocationsList; crearFalla?: HttpErrorResponse } = {}) {
  const api = {
    list: vi.fn(() => of({ alcance: { almacenes: [PH] }, warehouse: PH, resumen: {}, ubicaciones: opts.ubicaciones ?? [ROW('BA053'), ROW('BA021'), ROW('TA011')] })),
    // Buscar: «02009» es el BUBBALOO; cualquier otra lectura (clave o código de barras) es el AVILA, como el servidor.
    products: vi.fn((_w: string, o: { q: string }) => of(o.q ? LISTA({ total: 1, filas: [LISTA().filas[o.q === '02009' ? 0 : 1]] }) : (opts.lista ?? LISTA()))),
    productDetail: vi.fn(() => of(opts.detalle ?? DETALLE())),
    claveDeKepler: vi.fn(() => of({ sku: '', en_kepler: false, nombre: null, motivo: null })),
    createAssignment: vi.fn((b: { presentacion: number; papel: string; bin_code: string }) =>
      opts.crearFalla ? throwError(() => opts.crearFalla) : of({ id: 'a-' + b.presentacion + b.bin_code, code: b.bin_code, presentacion: b.presentacion, papel: b.papel })),
    updateAssignment: vi.fn((id: string, b: { bin_code: string }) => of({ id, code: b.bin_code })),
    removeAssignment: vi.fn((id: string) => of({ id, quitada: true })),
    create: vi.fn((b: { code: string; tipo: string }) => of(ROW(b.code, { tipo: b.tipo as WarehouseLocationRow['tipo'] }))),
  };
  const uso = { reportarIncidente: vi.fn() };
  TestBed.configureTestingModule({
    imports: [AlmacenUbicacionesAsignacionComponent],
    providers: [
      provideRouter([]),
      { provide: AlmacenUbicacionesCatalogoService, useValue: api },
      { provide: AuthService, useValue: { user: () => ({ permissions: gestiona ? { [Permission.ALMACEN_UBICACIONES_GESTIONAR]: true } : {} }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false, has: () => false } },
      { provide: UsoService, useValue: uso },
    ],
  });
  const fix = TestBed.createComponent(AlmacenUbicacionesAsignacionComponent);
  fix.detectChanges();
  const c = fix.componentInstance;
  const el = fix.nativeElement as HTMLElement;
  const pausa = async () => {
    await fix.whenStable();
    for (let i = 0; i < 8; i++) await Promise.resolve();
    fix.detectChanges();
  };
  const leer = async (v: string) => {
    c.entrada.set(v);
    c.leer();
    await pausa();
  };
  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const boton = (t: RegExp) => Array.from(el.querySelectorAll('button')).find((b) => t.test((b.textContent ?? '').replace(/\s+/g, ' '))) as HTMLButtonElement | undefined;
  const clic = async (t: RegExp) => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón ${t}`);
    b.click();
    await pausa();
  };
  return { fix, c, api, uso, leer, texto, boton, clic, pausa };
}

describe('[UB.RF.11] Ubicar productos', () => {
  beforeEach(() => {
    gestiona = true;
    TestBed.resetTestingModule();
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
  });

  // ── La lista ────────────────────────────────────────────────────────────────────────────────

  it('⭐ la cola pide «por ubicar» por venta y las cifras dicen lo que cuentan (nunca «% ya ubicado»)', async () => {
    const { api, texto, pausa } = montar();
    await pausa();
    expect(api.products).toHaveBeenCalledWith(PH.id, expect.objectContaining({ filtro: 'sin_ubicacion', orden: 'venta', offset: 0 }));
    expect(texto()).toContain('Por ubicar · lo más vendido primero');
    // Las cifras con sus rótulos verdaderos: tienda Y bodega, y de qué universo salen.
    expect(texto()).toContain('Con lugar para surtir');
    expect(texto()).toContain('Con lugar en tienda');
    expect(texto()).toContain('Se vendieron en 30 días');
    expect(texto()).toContain('De 9,050 productos de Padre Hidalgo; van primero los que más se vendieron en los últimos 30 días.');
    // El rótulo que causó la pregunta de WhatsApp ya no existe.
    expect(texto()).not.toMatch(/% ya ubicado/);
  });

  /** [UB.RF.36] La tarjeta dice los lugares que TIENE. «Bodega falta» era un reclamo falso. */
  it('⭐ la tarjeta dice los lugares que TIENE, y no reclama el que no hace falta', async () => {
    const { fix, pausa } = montar();
    await pausa();
    const card = (fix.nativeElement as HTMLElement).querySelector('.ub-card')!;
    expect(card.tagName).toBe('BUTTON');
    expect(card.textContent?.replace(/\s+/g, ' ')).toContain('BUBBALOO TUTI-FRUTI 239.7GR/47 02009 Tienda TA011');
    expect(card.textContent).not.toContain('falta');
  });

  it('sin ubicaciones de bodega, lo dice arriba y cómo se crean', async () => {
    const { texto, pausa } = montar();
    await pausa();
    expect(texto()).toContain('Padre Hidalgo todavía no tiene ubicaciones de bodega');
  });

  it('NEGATIVA: sin venta registrada la lista no promete «lo más vendido» y lo dice (no «0 se venden»)', async () => {
    const { texto, pausa } = montar({ lista: LISTA({ con_venta: null, ubicaciones_bodega: 3 }) });
    await pausa();
    expect(texto()).not.toContain('lo más vendido primero');
    expect(texto()).toContain('sin venta registrada aquí: van por nombre');
    expect(texto()).not.toContain('todavía no tiene ubicaciones de bodega');
  });

  it('«Ver más» agrega la página siguiente: el total publicado se puede recorrer', async () => {
    const { api, clic, pausa } = montar();
    await pausa();
    await clic(/Ver más/);
    expect(api.products).toHaveBeenLastCalledWith(PH.id, expect.objectContaining({ offset: 2 }));
  });

  // ── Producto primero ────────────────────────────────────────────────────────────────────────

  it('⭐ producto por su clave y después su ubicación: pregunta la presentación, asigna y ofrece Deshacer', async () => {
    const { c, api, leer, texto, clic } = montar();
    await leer('07302');
    expect(c.modo()).toBe('producto');
    expect(texto()).toContain('AVILA MAZAPAN 40');
    expect(texto()).toContain('Sin lugar todavía.'); // [UB.RF.36] eso SÍ es un pendiente
    await leer('BA053');
    expect(texto()).toContain('AVILA MAZAPAN 40 en BA053: ¿va en PAQ o CJA?');
    await clic(/^\s*PAQ\s*$/);
    expect(api.createAssignment).toHaveBeenCalledWith({ warehouse_id: PH.id, product_id: 'p-07302', presentacion: 1, papel: 'surtido_fijo', bin_code: 'BA053' });
    // [UB.RF.21] El hecho NUEVO va primero: en celular el renglón se recorta por la derecha y lo
    // que no puede perderse es el lugar, no el nombre (que ya está en «En la mano»).
    expect(texto()).toContain('Guardado en bodega BA053 · AVILA MAZAPAN 40 · PAQ');
    await clic(/Deshacer/);
    expect(api.removeAssignment).toHaveBeenCalledWith('a-1BA053');
  });

  it('el código de barras de la caja abre el producto con la caja señalada: la ubicación va a la caja sin preguntar', async () => {
    const { api, leer } = montar();
    await leer('C07302');
    await leer('BA053');
    expect(api.createAssignment).toHaveBeenCalledWith(expect.objectContaining({ presentacion: 2, papel: 'surtido_fijo', bin_code: 'BA053' }));
  });

  /**
   * `[UB.RF.34]` Reemplaza a la prueba que fijaba el comportamiento viejo («Poner lugar de tienda pide
   * la ubicación de tienda»). Había DOS botones, uno por renglón, y el que se tocaba no cambiaba nada:
   * el lado lo decide la etiqueta. Ahora hay uno solo y la prueba mide la regla verdadera.
   */
  it('⭐ [UB.RF.34] hay UN «Poner lugar» sin lado, y el campo no promete tienda ni bodega', async () => {
    const { c, api, leer, clic, texto, fix } = montar();
    await leer('07302');
    expect((fix.nativeElement as HTMLElement).querySelectorAll('.ub-poner')).toHaveLength(1);
    await clic(/Poner lugar/);
    expect(c.rotuloCampo()).toBe('Ubicación');
    expect(texto()).toContain('la T o la B del código decide');
    // [UB.RF.21] El producto lo dice el renglón «En la mano»; el nombre completo sigue en la ayuda.
    expect(c.enLaMano()?.que).toBe('AVILA MAZAPAN 40');
    expect(c.ayudaCampo()).toContain('AVILA MAZAPAN 40');
    await leer('TA011');
    expect(api.createAssignment).not.toHaveBeenCalled();
    expect(texto()).toContain('¿va en PAQ o CJA?');
    await clic(/^\s*CJA\s*$/);
    expect(api.createAssignment).toHaveBeenCalledWith(expect.objectContaining({ presentacion: 2, papel: 'exhibicion_tienda', bin_code: 'TA011' }));
  });

  /**
   * El control, y es el que prueba que el botón sobraba: con el MISMO toque de «Poner lugar», una
   * etiqueta de BODEGA manda el producto a bodega. Antes la pantalla había anunciado «ubicación de
   * tienda» y lo guardaba en bodega igual, sin decir nada.
   */
  it('control: tras «Poner lugar», una etiqueta de BODEGA guarda en bodega — la etiqueta manda', async () => {
    const { api, leer, clic } = montar();
    await leer('07302');
    await clic(/Poner lugar/);
    await leer('BA053');
    await clic(/^\s*CJA\s*$/);
    expect(api.createAssignment).toHaveBeenCalledWith(expect.objectContaining({ papel: 'surtido_fijo', bin_code: 'BA053' }));
  });

  // ── [UB.RF.21] La barra de trabajo ──────────────────────────────────────────────────────────

  /*
   * Medido en prod el 2026-11-28, celular de 390×844 con el teclado arriba (358 px de alto útil):
   * la confirmación caía 136 px POR DEBAJO del pliegue y el panel «no existe · Crear» 116 px. Acá no
   * se puede medir el pliegue —no hay pantalla—, pero sí lo que lo causaba: que esas piezas vivieran
   * FUERA del bloque pegado arriba. Si alguien las saca de ahí, estas pruebas se ponen rojas.
   */

  it('⭐ la confirmación y el «Deshacer» viven DENTRO de la barra pegada arriba, no abajo de la ficha', async () => {
    const { fix, leer, clic } = montar();
    const el = fix.nativeElement as HTMLElement;
    await leer('07302');
    await leer('BA053');
    await clic(/^\s*PAQ\s*$/);
    const barra = el.querySelector('.ub-trabajo');
    const msg = el.querySelector('.ub-msg');
    expect(barra).toBeTruthy();
    expect(msg && barra?.contains(msg)).toBe(true);
    const deshacer = Array.from(el.querySelectorAll('button')).find((b) => /Deshacer/.test(b.textContent ?? ''));
    expect(deshacer && barra?.contains(deshacer)).toBe(true);
  });

  it('⭐ la pregunta que BLOQUEA («no existe», «¿PAQ o CJA?») también va dentro de la barra', async () => {
    const { fix, leer } = montar();
    const el = fix.nativeElement as HTMLElement;
    await leer('07302');
    await leer('BZ999'); // no está en el catálogo simulado: sale «no existe · Crear»
    const barra = el.querySelector('.ub-trabajo');
    const panel = el.querySelector('.ub-accion');
    expect(panel?.textContent).toContain('no existe');
    expect(panel && barra?.contains(panel)).toBe(true);
  });

  it('el renglón «En la mano» dice qué se tiene y lo suelta', async () => {
    const { c, leer, texto, clic } = montar();
    expect(c.enLaMano()).toBeNull();
    await leer('07302');
    expect(c.enLaMano()).toEqual(expect.objectContaining({ etiqueta: 'En la mano', que: 'AVILA MAZAPAN 40', aqui: false }));
    expect(texto()).toContain('En la mano AVILA MAZAPAN 40');
    await clic(/^\s*Soltar\s*$/);
    expect(c.modo()).toBe('lista');
    expect(c.enLaMano()).toBeNull();
  });

  it('con una ubicación de trabajo, «En la mano» es esa ubicación y cuenta lo que ya se puso', async () => {
    const { c, leer } = montar();
    await leer('BA053');
    expect(c.enLaMano()).toEqual(expect.objectContaining({ etiqueta: 'Aquí', que: 'BA053', esCodigo: true, cuantos: 0, aqui: true }));
    await leer('C07302'); // el código de barras de la caja: entra sin preguntar
    expect(c.enLaMano()?.cuantos).toBe(1);
  });

  // ── [UB.RF.30] Llegar del mapa ya parado en la ubicación ────────────────────────────────────

  /*
   * El mapa publicaba «N productos» por rack y no había forma de ver cuáles ni de ubicar ahí:
   * el número denunciaba y no llevaba a ningún lado. Con `?aqui=TA011` se llega YA PARADO en esa
   * ubicación, que es el modo que esta pantalla ya tenía pero al que sólo se entraba escaneando
   * el cartel estando enfrente.
   */
  it('⭐ con ?aqui=TA011 se abre ya parado en esa ubicación, sin escanear nada', async () => {
    const { c, pausa, texto } = montar();
    await pausa();
    expect(c.aqui()).toBeNull(); // control: sin el parámetro no se impone ninguna
    c.entrada.set('');
    (c as unknown as { aquiPedido: string | null }).aquiPedido = 'TA011';
    (c as unknown as { aplicarAquiPedido(): void }).aplicarAquiPedido();
    await pausa();
    expect(c.aqui()?.code).toBe('TA011');
    expect(texto()).toContain('Aquí: TA011');
    expect(c.enLaMano()).toEqual(expect.objectContaining({ etiqueta: 'Aquí', que: 'TA011' }));
  });

  it('⭐ NEGATIVA: un código que el almacén no tiene no se fija en silencio — ofrece crearlo', async () => {
    const { c, pausa, texto } = montar();
    await pausa();
    (c as unknown as { aquiPedido: string | null }).aquiPedido = 'TZ999';
    (c as unknown as { aplicarAquiPedido(): void }).aplicarAquiPedido();
    await pausa();
    expect(c.aqui()).toBeNull();
    expect(texto()).toContain('TZ999 no existe');
  });

  it('lo pedido por la URL espera al catálogo: sin ubicaciones cargadas no se descarta, se guarda', async () => {
    const { c } = montar();
    const priv = c as unknown as { aquiPedido: string | null; ubicaciones: Map<string, unknown>; aplicarAquiPedido(): void };
    priv.ubicaciones = new Map();          // todavía no llegó el catálogo
    priv.aquiPedido = 'TA011';
    priv.aplicarAquiPedido();
    expect(priv.aquiPedido).toBe('TA011'); // sigue pendiente, no se perdió
    expect(c.aqui()).toBeNull();
  });

  // ── [UB.RF.23] El campo escanea: pistola, cámara y tecleado ─────────────────────────────────

  it('⭐ el campo es el de escaneo compartido, no un input pelado: hay cámara en cualquier teléfono', async () => {
    const { fix, pausa } = montar();
    await pausa();
    const el = fix.nativeElement as HTMLElement;
    expect(el.querySelector('app-product-scan-field')).toBeTruthy();
    // El input viejo ya no existe: si alguien lo repone, vuelve el teléfono sin cámara.
    expect(el.querySelector('#ub-in')).toBeNull();
    expect(el.querySelector('button[aria-label="Escanear con la cámara"]')).toBeTruthy();
  });

  it('el disparo trae el código consigo (cámara y ráfaga de pistola no pasan por el ngModel)', async () => {
    const { c, api, pausa } = montar();
    await pausa();
    c.leer('07302'); // como lo emite (buscar) del campo de escaneo
    await pausa();
    expect(api.products).toHaveBeenCalledWith(PH.id, expect.objectContaining({ q: '07302' }));
    expect(c.modo()).toBe('producto');
  });

  /*
   * ⛔ Control de una regresión que casi entra: el componente de escaneo se niega a disparar
   * mientras su entrada «ocupado» esté en true. Si se le pasara, una ráfaga perdería las lecturas
   * que caen mientras se guarda la anterior. Acá se comprueba que la FILA las conserva.
   */
  it('⭐ una lectura que cae MIENTRAS se guarda no se pierde: entra a la fila y se procesa después', async () => {
    const { c, api, pausa } = montar();
    await pausa();
    c.ocupado.set(true);          // como si estuviera guardando
    c.leer('07302');              // disparo durante el guardado
    expect(api.products).not.toHaveBeenCalledWith(PH.id, expect.objectContaining({ q: '07302' }));
    c.ocupado.set(false);
    await (c as unknown as { procesarCola(): Promise<void> }).procesarCola();
    await pausa();
    expect(api.products).toHaveBeenCalledWith(PH.id, expect.objectContaining({ q: '07302' }));
  });

  it('si la cámara no abre, el motivo se ve en la barra en vez de quedarse mudo', async () => {
    const { c, texto, pausa } = montar();
    await pausa();
    c.avisoCamara('No se pudo abrir la cámara. Revisa los permisos (requiere HTTPS).');
    await pausa();
    expect(texto()).toContain('No se pudo abrir la cámara');
  });

  // ── [UB.RF.24] Un refresco por ráfaga, no uno por producto ──────────────────────────────────

  it('⭐ guardar NO vuelve a pedir la lista: la tarjeta sale sola y el refresco espera a que se pare', async () => {
    const { c, api, leer, clic, pausa } = montar();
    await pausa();
    expect(c.filas().some((f) => f.product_id === 'p-07302')).toBe(true);
    const antes = api.products.mock.calls.length;
    await leer('07302');
    await leer('BA053');
    await clic(/^\s*PAQ\s*$/);
    // La tarjeta se fue en el acto…
    expect(c.filas().some((f) => f.product_id === 'p-07302')).toBe(false);
    // …y el guardado no gastó un viaje más que el de abrir el producto.
    expect(api.products.mock.calls.length).toBe(antes + 1);
  });

  it('control: al parar de escanear SÍ se vuelve a pedir la lista (si no, las cifras quedarían viejas)', async () => {
    const { api, leer, clic, pausa } = montar();
    await pausa();
    await leer('07302');
    await leer('BA053');
    await clic(/^\s*PAQ\s*$/);
    const antes = api.products.mock.calls.length;
    await new Promise((r) => setTimeout(r, 1700)); // el silencio que destraba el refresco
    await pausa();
    expect(api.products.mock.calls.length).toBeGreaterThan(antes);
  }, 10000);

  // ── [UB.RF.31] El lado NO se pregunta: lo dice la etiqueta ──────────────────────────────────

  /**
   * Reemplaza a las tres pruebas de `[UB.RF.22]` («todo tienda / todo bodega»), que se fueron con el
   * selector. La regla de ahora es mas simple y mas fuerte: el codigo manda SIEMPRE, sin preguntar.
   */
  it('⭐ el lado sale del código: TA011 va a tienda y BA053 a bodega, sin preguntar nada', async () => {
    const { c, api, leer, clic } = montar();
    await leer('07302');
    expect(c.rotuloCampo()).toBe('Ubicación');
    await leer('TA011');
    await clic(/^s*PAQs*$/);
    expect(api.createAssignment).toHaveBeenCalledWith(expect.objectContaining({ papel: 'exhibicion_tienda', bin_code: 'TA011' }));
  });

  /* El control: la pantalla ya no tiene con que fijar un lado, asi que no puede rechazar un codigo por eso. */
  it('control: ya no existe selector de lado que pueda bloquear una lectura', () => {
    const { c, fix } = montar();
    expect((c as unknown as Record<string, unknown>)['pickLado']).toBeUndefined();
    expect((fix.nativeElement as HTMLElement).querySelector('.ub-lado')).toBeNull();
  });

  /**
   * `[UB.RF.33]` El callejón sin salida dice POR QUÉ lo es. Lo reportó Edgar con el `00413`: *«no pasa
   * pero sí existe en Kepler, es una promoción»*. Medido en prod ese día: 617 claves por sucursal están
   * en Kepler y no se pueden ubicar, 70 de ellas promociones con la clave reciclada.
   */
  it('⭐ [UB.RF.33] una clave que SÍ está en Kepler y no en el catálogo lo dice, no «no encontré»', async () => {
    const { api, leer, texto } = montar();
    api.products.mockImplementation(() => of(LISTA({ total: 0, filas: [] })));
    api.claveDeKepler.mockImplementation(() =>
      of({ sku: '00413', en_kepler: true, nombre: '2 PROD MOLINA = GRATIS 1 SALA DE SOYA', motivo: 'borrado_en_catalogo' as const }));
    await leer('00413');
    expect(api.claveDeKepler).toHaveBeenCalledWith(PH.id, '00413');
    expect(texto()).toContain('SÍ está en Kepler');
    expect(texto()).toContain('2 PROD MOLINA');
    expect(texto()).not.toContain('No encontré');
  });

  /* El control: si Kepler TAMPOCO la tiene, se dice lo de siempre. Sin esto, el aviso nuevo taparía
     el caso real de teclear mal una clave, que es el más común de los dos. */
  it('control: una clave que no está en ningún lado sigue diciendo «No encontré»', async () => {
    const { api, leer, texto } = montar();
    api.products.mockImplementation(() => of(LISTA({ total: 0, filas: [] })));
    api.claveDeKepler.mockImplementation(() => of({ sku: '99999', en_kepler: false, nombre: null, motivo: null }));
    await leer('99999');
    expect(texto()).toContain('No encontré «99999»');
    expect(texto()).not.toContain('SÍ está en Kepler');
  });

  /* Y si la consulta de respaldo falla, NO se inventa un motivo: se dice lo de siempre. */
  it('control: si la consulta a Kepler falla, el aviso no inventa nada', async () => {
    const { api, leer, texto } = montar();
    api.products.mockImplementation(() => of(LISTA({ total: 0, filas: [] })));
    api.claveDeKepler.mockImplementation(() => throwError(() => new HttpErrorResponse({ status: 500 })));
    await leer('00413');
    expect(texto()).toContain('No encontré «00413»');
  });

  // ── [UB.RF.31] El filtro fantasma y la etiqueta de rack ────────────────────────────────────

  /**
   * El caso real: un lector de mano teclea tan rapido que la pausa de 350 ms del buscador se dispara
   * con el codigo A MEDIAS. Quedaba 'ta0' como filtro, la lista salia vacia y las cifras del
   * encabezado se calculaban sobre ese filtro mientras se leian como de toda la sucursal.
   */
  it('⭐ teclear TA011 letra por letra NO deja «ta0» filtrando la lista', async () => {
    const { c, api, pausa } = montar();
    await pausa();
    const antes = api.products.mock.calls.length;
    for (const paso of ['T', 'TA', 'TA0', 'TA01', 'TA011']) { c.onEntrada(paso); await pausa(); }
    await new Promise((r) => setTimeout(r, 450));
    await pausa();
    expect(c.q()).toBe('');
    expect(api.products.mock.calls.length).toBe(antes);
  }, 10000);

  /* Control negativo: un texto que NO es prefijo de ubicacion si tiene que filtrar. */
  it('control: escribir «gomitas» sí filtra la lista', async () => {
    const { c, api, pausa } = montar();
    await pausa();
    const antes = api.products.mock.calls.length;
    c.onEntrada('gomitas');
    await new Promise((r) => setTimeout(r, 450));
    await pausa();
    expect(c.q()).toBe('gomitas');
    expect(api.products.mock.calls.length).toBeGreaterThan(antes);
  }, 10000);

  it('⭐ escanear el código del RACK (4) dice que falta el nivel, no «no encontré»', async () => {
    const { leer, texto } = montar();
    await leer('TA01');
    expect(texto()).toContain('TA01 es un rack, no una ubicación');
    expect(texto()).not.toContain('No encontré');
  });

  // ── [UB.RF.13] Paquete O caja ───────────────────────────────────────────────────────────────

  it('⭐ [UB.RF.36] con su PAQ en tienda, la ficha muestra SÓLO tienda: la bodega no se reclama', async () => {
    const enTienda = { id: 'a-t', bin_id: 'b-TA011', code: 'TA011', zona: 'T' as const, estado: 'activa' as const, presentacion: 1 as const, presentacion_rotulo: 'PAQ', papel: 'exhibicion_tienda' as const, min_qty: null, max_qty: null };
    const { fix, leer, texto } = montar({ detalle: DETALLE([enTienda]) });
    await leer('07302');
    const lugares = Array.from((fix.nativeElement as HTMLElement).querySelectorAll('.ub-lugar')).map((n) => n.textContent?.replace(/\s+/g, ' ').trim());
    // Un solo renglón: el que tiene. Antes eran dos y el segundo decía «Bodega falta».
    expect(lugares).toEqual([expect.stringMatching(/^Tienda TA011 PAQ sin mínimo ni máximo/)]);
    expect(texto()).not.toContain('falta');
    expect(texto()).toContain('Poner otro lugar'); // se puede agregar, no se exige
    expect(texto()).toContain('Va en PAQ o CJA · 1 CJA = 20 PAQ');
  });

  it('⭐ NEGATIVA: sin NINGÚN lugar sí se dice, una sola vez y con la acción al lado', async () => {
    const { leer, texto } = montar();
    await leer('07302');
    expect(texto().match(/Sin lugar todavía./g)).toHaveLength(1);
    expect(texto()).toContain('Poner lugar');
    expect(texto()).not.toContain('Bodega falta');
  });

  it('⭐ NEGATIVA: con el PAQ ya en bodega, otra ubicación de bodega NO se va sola a la CJA: se pregunta', async () => {
    const enBodega = { id: 'a-b', bin_id: 'b-BA021', code: 'BA021', zona: 'B' as const, estado: 'activa' as const, presentacion: 1 as const, presentacion_rotulo: 'PAQ', papel: 'surtido_fijo' as const, min_qty: null, max_qty: null };
    const { api, leer, texto } = montar({ detalle: DETALLE([enBodega]) });
    await leer('07302');
    await leer('BA053');
    expect(api.createAssignment).not.toHaveBeenCalled();
    expect(texto()).toContain('¿va en PAQ o CJA?');
  });

  it('⭐ una ubicación que no existe se crea en el acto y se asigna (lo que faltaba en Padre Hidalgo)', async () => {
    const { api, leer, texto, clic } = montar();
    await leer('7502212930012');
    await leer('BB011');
    expect(texto()).toContain('BB011 no existe en Padre Hidalgo.');
    await clic(/Crear BB011 y asignar/);
    expect(api.create).toHaveBeenCalledWith({ warehouse_id: PH.id, code: 'BB011', tipo: 'surtido' });
    expect(api.createAssignment).toHaveBeenCalledWith(expect.objectContaining({ presentacion: 1, papel: 'surtido_fijo', bin_code: 'BB011' }));
  });

  it('si ya tiene lugar fijo en otra ubicación, ofrece moverlo (no crea un segundo) y Deshacer lo regresa', async () => {
    const otra = { id: 'a-vieja', bin_id: 'b-BA021', code: 'BA021', zona: 'B' as const, estado: 'activa' as const, presentacion: 1 as const, presentacion_rotulo: 'PAQ', papel: 'surtido_fijo' as const, min_qty: null, max_qty: null };
    const { api, leer, clic, texto } = montar({ detalle: DETALLE([otra]) });
    await leer('7502212930012');
    await leer('BA053');
    expect(api.createAssignment).not.toHaveBeenCalled();
    expect(texto()).toContain('ya tiene lugar fijo de surtido en BA021');
    await clic(/Moverlo a BA053/);
    expect(api.updateAssignment).toHaveBeenCalledWith('a-vieja', { bin_code: 'BA053' });
    await clic(/Deshacer/);
    expect(api.updateAssignment).toHaveBeenLastCalledWith('a-vieja', { bin_code: 'BA021' });
  });

  // ── Ubicación primero («Aquí», el censo) ────────────────────────────────────────────────────

  it('⭐ ubicación primero: queda «Aquí» y cada producto escaneado va ahí con el papel de la ubicación', async () => {
    const { c, api, leer, texto } = montar();
    await leer('ta011');
    expect(c.aqui()?.code).toBe('TA011');
    await leer('7502212930012');
    expect(api.createAssignment).toHaveBeenCalledWith({ warehouse_id: PH.id, product_id: 'p-07302', presentacion: 1, papel: 'exhibicion_tienda', bin_code: 'TA011' });
    expect(texto()).toContain('AVILA MAZAPAN 40 07302 · PAQ');
    expect(c.modo()).toBe('lista');
  });

  it('las lecturas rápidas no se pierden ni se pegan: entran a una fila y se procesan en orden', async () => {
    const { c, api, pausa } = montar();
    c.entrada.set('BA053'); c.leer();
    c.entrada.set('7502212930012'); c.leer();
    c.entrada.set('C07302'); c.leer();
    expect(c.entrada()).toBe('');
    await pausa(); await pausa();
    expect(api.createAssignment.mock.calls.map((x) => x[0].presentacion)).toEqual([1, 2]);
  });

  it('NEGATIVA: una ubicación de recepción no queda como «Aquí» y no asigna nada', async () => {
    const { c, api, leer, texto } = montar({ ubicaciones: [ROW('BR011', { tipo: 'recepcion' })] });
    await leer('BR011');
    expect(c.aqui()).toBeNull();
    expect(texto()).toContain('ahí no va el lugar de un producto');
    expect(api.createAssignment).not.toHaveBeenCalled();
  });

  /**
   * `[UB.RF.19]` «Los productos no se están almacenando ni mostrando» (Edgar, 2026-11-25). Sí se
   * almacenaban: dos a las 13:54 y 13:55 en TA011 de Padre Hidalgo, con 0 errores de API. Lo que no
   * había era dónde verlos: al guardar, el producto sale de la lista —el filtro de entrada es «Por
   * ubicar» y ya dejó de estarlo— y la única señal era un aviso que se va. A las 13:56 se intentó dar
   * de alta TA011, la ubicación donde acababan de quedar.
   */
  describe('[UB.RF.19] lo que se acaba de ubicar queda a la vista', () => {
    it('⭐ un producto ubicado SIN estar parado en la ubicación también entra a la bandeja', async () => {
      const { c, leer } = montar();
      await leer('7502212930012'); // abre el producto
      await leer('BA053'); // le pone lugar
      expect(c.aqui()).toBeNull(); // no se trabajó "parado en" la ubicación
      expect(c.hechos().map((h) => h.code)).toEqual(['BA053']);
    });

    it('⛔ NEGATIVA: si el guardado FALLA, no se anuncia como hecho', async () => {
      const falla = new HttpErrorResponse({ status: 409, error: { message: 'Esta presentación ya tiene lugar fijo de surtido' } });
      const { c, leer } = montar({ crearFalla: falla });
      await leer('7502212930012');
      await leer('BA053');
      expect(c.hechos()).toEqual([]);
    });

    it('el mismo producto ubicado dos veces no se cuenta dos veces en la bandeja', async () => {
      const { c, leer } = montar();
      await leer('7502212930012');
      await leer('BA053');
      const ids = c.hechos().map((h) => h.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  // ── Rechazos y permisos ─────────────────────────────────────────────────────────────────────

  it('⭐ un rechazo se dice en palabras y deja su motivo en el canal de incidentes', async () => {
    const falla = new HttpErrorResponse({ status: 409, error: { message: 'Esta presentación ya tiene lugar fijo de surtido' } });
    const { uso, leer, texto } = montar({ crearFalla: falla });
    await leer('7502212930012');
    await leer('BA053');
    expect(texto()).toContain('Esta presentación ya tiene lugar fijo de surtido');
    expect(uso.reportarIncidente).toHaveBeenCalledWith('ubicar_rechazado', expect.objectContaining({ accion: 'asignar', status: 409, motivo: 'Esta presentación ya tiene lugar fijo de surtido', code: 'BA053' }));
  });

  it('NEGATIVA: lo que se guarda bien no reporta incidente', async () => {
    const { uso, leer } = montar();
    await leer('7502212930012');
    await leer('BA053');
    expect(uso.reportarIncidente).not.toHaveBeenCalled();
  });

  it('sin permiso de gestionar: busca y ve, pero no ubica (ni «Poner lugar», ni crea)', async () => {
    gestiona = false;
    const { api, leer, texto, boton } = montar();
    await leer('BA053');
    expect(texto()).toContain('Para ubicar productos se necesita el permiso de gestionar ubicaciones');
    await leer('07302');
    expect(boton(/Poner lugar/)).toBeUndefined();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.createAssignment).not.toHaveBeenCalled();
  });
});

/**
 * `[UB.VN.7]` **Lo que hay en el nivel se pide POR NIVEL.** Antes se pedía el rack entero cortado en
 * 50 y se afinaba al nivel en el navegador: cortar primero y filtrar después pierde justo lo que se
 * busca. Medido en prod el 2026-12-07: 22 de 115 racks pasan de 50 productos (el mayor, 97) y 121
 * niveles cuelgan de ellos.
 */
describe('[UB.VN.7] «Aquí» dice de qué nivel habla y no esconde el corte', () => {
  beforeEach(() => {
    gestiona = true;
    TestBed.resetTestingModule();
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
  });

  it('⭐ pide el NIVEL exacto al servidor, no el rack', async () => {
    const { api, leer } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    expect(api.products).toHaveBeenLastCalledWith(PH.id, expect.objectContaining({ bin: 'BA053' }));
    expect(api.products).not.toHaveBeenLastCalledWith(PH.id, expect.objectContaining({ rack: 'BA05' }));
  });

  it('⭐ NO filtra en el navegador: pinta lo que el servidor devolvió para ese nivel', async () => {
    // Las dos filas de LISTA() tienen lugares que NO son BA053; antes el filtro del cliente las
    // borraba y el nivel se leía vacío.
    const { leer, texto } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    expect(texto()).toContain('BUBBALOO TUTI-FRUTI 239.7GR/47');
    expect(texto()).not.toContain('BA053 todavía no tiene productos');
  });

  it('el rótulo nombra el nivel, no «aquí» a secas', async () => {
    const { leer, texto } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    expect(texto()).toContain('Los 2 de BA053');
    expect(texto()).not.toContain('productos ya están aquí');
  });

  it('si se topa, lo dice con palabras', async () => {
    const { leer, texto } = montar({ lista: LISTA({ total: 97 }) });
    await leer('BA053');
    expect(texto()).toContain('Se muestran 2 de 97');
  });

  it('NEGATIVA: cuando se muestra todo, no aparece ningún aviso de tope', async () => {
    const { leer, texto } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    expect(texto()).not.toContain('Se muestran');
  });
});

/**
 * `[UB.RF.42]` Edgar, 2026-12-08: «cuando se agrega un producto a asignación aparece hasta abajo y
 * debería aparecer hasta arriba para visualizar que se está agregando». Estando parado en una
 * ubicación, lo recién puesto se pintaba DESPUÉS de todo lo que el nivel ya tenía: con una decena
 * de productos adentro, el que se acababa de escanear caía fuera de la pantalla del teléfono.
 */
describe('[UB.RF.42] lo que se acaba de poner va arriba de lo que ya había', () => {
  beforeEach(() => {
    gestiona = true;
    TestBed.resetTestingModule();
    try { localStorage.clear(); } catch { /* sin almacenamiento */ }
  });

  it('⭐ el bloque «Acabas de poner» va ANTES de la lista de lo que el nivel ya tenía', async () => {
    const { fix, leer } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    await leer('7502212930012');
    const sec = (fix.nativeElement as HTMLElement).querySelector('.ub-aqui')!;
    const acabas = sec.querySelector('.ub-acabas');
    const yaHabia = sec.querySelector('.ub-yahay');
    expect(acabas).not.toBeNull();
    expect(yaHabia).not.toBeNull();
    // El orden del DOM es el orden que ve la persona: «Acabas de poner» tiene que PRECEDER.
    expect(acabas!.compareDocumentPosition(yaHabia!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Y el renglón del recién puesto va antes del primero de lo que ya había.
    const items = Array.from(sec.querySelectorAll('.ub-hecho-nom')).map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(items[0]).toContain('AVILA MAZAPAN 40');
  });

  it('⭐ el rótulo dice cuántos van, para saber que se está agregando', async () => {
    const { leer, texto } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    await leer('7502212930012');
    expect(texto()).toContain('Acabas de poner (1)');
  });

  it('NEGATIVA: sin nada puesto todavía, no aparece el bloque ni su rótulo', async () => {
    const { fix, leer, texto } = montar({ lista: LISTA({ total: 2 }) });
    await leer('BA053');
    expect((fix.nativeElement as HTMLElement).querySelector('.ub-acabas')).toBeNull();
    expect(texto()).not.toContain('Acabas de poner');
  });
  // ── [UB.CR.6] El rótulo de la pestaña ──────────────────────────────────────

  /**
   * `[UB.CR.6]` La pestaña de los que YA tienen lugar filtra `(con_surtido OR con_tienda)` — cualquier
   * lugar — y se rotulaba «Con lugar para surtir», que es sólo bodega. La MISMA pantalla publica arriba
   * la cifra de bodega con ese mismo rótulo, así que dos números distintos decían lo mismo.
   * Medido en prod el 2026-12-10: la pestaña pintaba 40 / 2,204 / 1,644 donde el lugar de surtido real
   * era 0 / 447 / 250 (01 Padre Hidalgo, 02 La Piedad Abastos, 04 Yurécuaro).
   */
  it('⭐ la pestaña de los ya ubicados NO dice «para surtir»: filtra cualquier lugar, no sólo bodega', async () => {
    const { c, pausa } = montar();
    await pausa();
    const ya = c.filtros().find((o) => o.value === 'con_ubicacion');
    expect(ya?.label).toBe('Ya ubicados (8)');
    expect(ya?.label).not.toMatch(/surtir|bodega/i);
  });

  it('⭐ NEGATIVA: con 0 lugares de bodega, ningún rótulo «para surtir» puede llevar el 8 de tienda', async () => {
    const { texto, pausa } = montar();
    await pausa();
    // El simulado es Padre Hidalgo tal cual: con_bodega 0, con_tienda 8, universo - sin_ubicacion = 8.
    expect(texto()).not.toMatch(/Con lugar para surtir \(?8\)?/);
    expect(texto()).toContain('Ya ubicados (8)');
  });

  it('al elegir esa pestaña, el título de la lista dice lo mismo que la pestaña', async () => {
    const { c, texto, pausa } = montar();
    await pausa();
    c.pickFiltro('con_ubicacion');
    await pausa();
    expect(texto()).toContain('Ya ubicados · lo más vendido primero');
    expect(texto()).not.toContain('Con lugar para surtir · lo más vendido primero');
  });
});
