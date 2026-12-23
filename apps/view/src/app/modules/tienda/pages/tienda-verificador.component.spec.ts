import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject, of, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { ConfirmationService } from 'primeng/api';
import { AuthService } from '../../../core/services/auth.service';
import { EstadoSnapshot, ResultadoBusqueda, VerificadorService } from '../verificador.service';
import { TiendaVerificadorComponent } from './tienda-verificador.component';
import { StoreSocketService } from '../store-socket.service';
import { compactarTier, expandirTier, type LabelPricesChanged } from '@megadulces/contracts';
// `[TDA.7]` El mock de IntersectionObserver vive en el setup (jsdom no lo trae) y expone el
// interrogador: poder AFIRMAR que nadie intersectó es lo que hace válida la prueba del $0.00.
import { nadieIntersecto } from '../../../../test-setup';

/**
 * `[CV.24]` — Lo que la PANTALLA dice, no lo que el servicio devuelve.
 *
 * El servicio ya tiene su propia prueba (`verificador.service.spec.ts`). Acá se comprueba lo
 * que ve la persona del mostrador, que es donde el bug se vuelve dinero:
 *
 *  · un precio de respaldo llega ROTULADO como tal (si el rótulo no se pinta, el híbrido es
 *    indistinguible de un precio vigente, que es la mentira que ADR-056 prohíbe);
 *  · "no encontrado" y "sin conexión" son DOS pantallas distintas (DESIGN pre-vuelo 6:
 *    empty != error de red) — mostrar el vacío ante un fallo de red le afirma al mostrador
 *    que el producto no tiene precio, y es falso;
 *  · la frescura que no se pudo medir se DECLARA en vez de desaparecer: la píldora se oculta
 *    sola con `since` en null, y una píldora ausente se lee igual que "todo bien".
 */

const PRODUCTO = {
  codigo: '17083',
  nombre: 'ALTOS CAM CHICA COLOR 1KG CLASICA',
  unidades: [
    { u: 'KG', precio_con_iva: 62.99, precio_sin_iva: 54.3, factor: 1 },
    { u: 'BTO', precio_con_iva: 1159.91, precio_sin_iva: 999.92, factor: 20 },
  ],
  iva_pct: 16,
  ieps_pct: 0,
  // `[TDA.7]` `mayoreo` y `contenido` son obligatorios en `ProductoPrecio` y faltaban: el
  // typecheck con `tsconfig.spec.json` daba TS2739 en 3 lugares. No se veía porque el transformador
  // de los tests transpila sin verificar tipos, así que la suite pasaba en verde sobre
  // una fixture que no cumple el contrato que dice cumplir. Vacío es la afirmación correcta acá:
  // este producto NO tiene mayoreo, y es lo que hace útil el contraste con `CON_MAYOREO`.
  mayoreo: [],
  contenido: null,
  // `[TDA.8]` La llave del aviso en vivo.
  product_id: 'aaaaaaaa-0000-4000-8000-000000000001',
};

/**
 * `[TDA.7]` Un producto CON mayoreo — la fixture que faltaba.
 *
 * Sin ella `@if (mayoreo().length)` era falso en todos los tests, así que la tarjeta de mayoreo,
 * la pastilla del ahorro, el count-up y el reinicio de la animación **no se renderizaban en
 * ninguna prueba**. Todo lo de TDA.6 se "verificó" con regex sobre el archivo fuente.
 *
 * Los números son los del caso real medido en prod: base PZA a $9.37, paquete de 8 a $70.12, y
 * un mayoreo de paquete de $65.11 que es el precio de UN PAQUETE — el que comparado contra la
 * pieza daba un "descuento" de −798 %.
 */
const TIER_BASE = {
  etiqueta: 'pieza', desde: 10, palabra: 'piezas',
  precio_con_iva: 8.71, ahorro_por_unidad: 0.66, ahorro_en_el_minimo: 6.6,
  descuento_pct: 7.1, realza: true, aplica_a: 'base' as const, unidad_monto: 'c/u',
};
const TIER_PAQUETE = {
  etiqueta: 'paquete', desde: 3, palabra: 'paquetes',
  precio_con_iva: 65.11, ahorro_por_unidad: 5.01, ahorro_en_el_minimo: 15.03,
  descuento_pct: 7.1, realza: true, aplica_a: 'paquete' as const, unidad_monto: 'por paquete',
  // `[VAC.H3]` 3 paquetes de 8 = 24 piezas.
  equivale_a: '24 piezas',
};
const CON_MAYOREO = {
  codigo: '70001',
  nombre: 'PALETA PAYASO 8 PZAS',
  unidades: [
    { u: 'PZA', precio_con_iva: 9.37, precio_sin_iva: 8.08, factor: 1 },
    { u: 'PAQ', precio_con_iva: 70.12, precio_sin_iva: 60.45, factor: 8 },
  ],
  iva_pct: 16, ieps_pct: 0,
  mayoreo: [TIER_BASE, TIER_PAQUETE],
  product_id: 'bbbbbbbb-0000-4000-8000-000000000002',
};

/**
 * `[VAC.MAY.1]` El caso que se reportó en el mostrador el 2026-12-23: el 70500, base de 500 g, paquete de
 * 2 (1 kg) y caja de 20. Cada escalón dice su presentación (`unidad`), y la caja viaja en `mayoreo_otras`.
 * Las cifras son las de Kepler ese día; el tramo del paquete es el que se cobró.
 */
const MAY_500 = {
  etiqueta: 'pieza', desde: 3, palabra: 'de 500 g', precio_con_iva: 78.84, ahorro_por_unidad: 5.64,
  ahorro_en_el_minimo: 16.92, descuento_pct: 6.7, realza: true, aplica_a: 'base' as const, unidad_monto: 'c/u',
  equivale_a: null, unidad: '500',
};
const MAY_PAQ = {
  etiqueta: 'paquete', desde: 3, palabra: 'paquetes', precio_con_iva: 138.9, ahorro_por_unidad: 17.52,
  ahorro_en_el_minimo: 52.56, descuento_pct: 11.2, realza: true, aplica_a: 'paquete' as const,
  unidad_monto: 'por paquete', equivale_a: '3 kg', unidad: 'PAQ',
};
const MAY_CJA = {
  etiqueta: 'caja', desde: 3, palabra: 'cajas', precio_con_iva: 1414.08, ahorro_por_unidad: 25.03,
  ahorro_en_el_minimo: 75.09, descuento_pct: 1.7, realza: true, aplica_a: 'paquete' as const,
  unidad_monto: 'por caja', equivale_a: '30 kg', unidad: 'CJA',
};
const CERETZZA = {
  codigo: '70500',
  nombre: 'LA ROSA CERETZZA LICOR / 1 KG',
  unidades: [
    { u: '500', precio_con_iva: 84.48, precio_sin_iva: 84.48, factor: 1 },
    { u: 'PAQ', precio_con_iva: 156.42, precio_sin_iva: 156.42, factor: 2 },
    { u: 'CJA', precio_con_iva: 1439.11, precio_sin_iva: 1439.11, factor: 20 },
  ],
  iva_pct: 0, ieps_pct: 8,
  mayoreo: [MAY_500, MAY_PAQ],
  mayoreo_otras: [MAY_CJA],
  contenido: '1 kg',
  product_id: 'cccccccc-0000-4000-8000-000000000003',
};

/** Declara `prefers-reduced-motion: reduce` (jsdom no trae `matchMedia`). */
function conMovimientoReducido(): void {
  (window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
    matches: /prefers-reduced-motion/.test(q),
    media: q, onchange: null,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined,
    dispatchEvent: () => false,
  });
}

/**
 * `[TDA.8]` Doble del socket de tienda.
 *
 * El componente sólo usa dos cosas: `connect()` y `labelPricesChanged$`. Se stubbean para que el
 * test **maneje el reloj del evento** — sin esto no hay forma de ejercitar el camino, que es
 * justo lo que pasó con TDA.6 (candados de regex sobre un camino que no se renderiza).
 * Y de paso corta socket.io real en jsdom: el servicio de verdad pide `auth.token()` y abre una
 * conexión, que en un test es latencia y ruido.
 */
class SocketStub {
  readonly labelPricesChanged$ = new Subject<LabelPricesChanged>();
  conectado = 0;
  connect(): void { this.conectado++; }
}

class VerificadorStub {
  readonly snapshot = signal<EstadoSnapshot | null>(null);
  proximo: ResultadoBusqueda = { estado: 'sin_datos', codigo: '' };
  sucursalesResp: any[] = [{ codigo: '03', nombre: '8 ESQUINAS', direccion: '', ciudad: '', almacenes: ['03'], datos_al: null }];

  sucursales() { return of(this.sucursalesResp); }
  buscar() { return of(this.proximo); }
  asegurarSnapshot() { return of(this.snapshot()); }
  descargarSnapshot() { return throwError(() => new Error('no en esta prueba')); }
}

describe('TiendaVerificadorComponent · lo que ve el mostrador', () => {
  let fix: ComponentFixture<TiendaVerificadorComponent>;
  let svc: VerificadorStub;
  let sock: SocketStub;

  const html = () => (fix.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    svc = new VerificadorStub();
    sock = new SocketStub();
    await TestBed.configureTestingModule({
      imports: [TiendaVerificadorComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        ConfirmationService,
        { provide: VerificadorService, useValue: svc },
        { provide: StoreSocketService, useValue: sock },
        // La sucursal sale de la ficha del usuario: con warehouse_code no se ofrece elegir.
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '03', username: 'qa' }) } },
      ],
    }).compileComponents();

    fix = TestBed.createComponent(TiendaVerificadorComponent);
    fix.detectChanges();
  });

  it('arranca en espera, con la sucursal del usuario y sin ofrecer selector', () => {
    // [CV.25-look] Sin tarjeta hasta la primera consulta (fiel al verificador.html original:
    // el ".card" no existía hasta el primer escaneo, no había placeholder de "listo").
    expect(fix.nativeElement.querySelector('.vf-card')).toBeNull();
    expect(fix.nativeElement.querySelector('.vf-err')).toBeNull();
    expect(html()).toContain('8 ESQUINAS');
    expect(fix.nativeElement.querySelector('p-select')).toBeNull();
    expect(fix.nativeElement.querySelector('input.vf-input')).toBeTruthy();
  });

  /** `[ETQ-PROMO.2]` Una promoción de Kepler se AVISA; su centavo simbólico no se pinta como precio. */
  describe('promoción de Kepler', () => {
    const PROMO = {
      codigo: '09089', nombre: '10 CJS OREO BASE 9 KG = GRATIS 1 CJ MAS',
      unidades: [{ u: 'PZA', precio_con_iva: 0.01, precio_sin_iva: 0.01, factor: 1 }],
      iva_pct: 16, ieps_pct: 0, mayoreo: [], contenido: null, product_id: null,
    };

    it('⭐ en lugar del precio dice «promoción, no un producto»: no hay $0.01 en pantalla', () => {
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PROMO, esPromocion: true };
      fix.componentInstance.consultar('09089');
      fix.detectChanges();
      const el = fix.nativeElement as HTMLElement;
      expect(el.querySelector('.vf-promo')).not.toBeNull();
      expect(el.textContent).toContain('Esto es una promoción, no un producto');
      expect(el.textContent).toContain('OREO BASE 9 KG');
      // lo que NO debe haber: la cifra grande ni el centavo como si se pudiera cobrar
      expect(el.querySelector('.vf-precio')).toBeNull();
      expect(el.textContent).not.toContain('0.01');
    });

    it('⛔ [negativa] un producto real sigue mostrando su precio y NO el aviso', () => {
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO, esPromocion: false };
      fix.componentInstance.consultar('17083');
      fix.detectChanges();
      const el = fix.nativeElement as HTMLElement;
      expect(el.querySelector('.vf-promo')).toBeNull();
      expect(el.querySelector('.vf-precio')?.textContent?.replace(/\s/g, '')).toBe('$62.99');
    });

    it('⛔ el aviso NO se queda pegado: promoción y luego producto real → vuelve a pintar el precio', () => {
      const c = fix.componentInstance;
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PROMO, esPromocion: true };
      c.consultar('09089');
      fix.detectChanges();
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO };
      c.consultar('17083');
      fix.detectChanges();
      const el = fix.nativeElement as HTMLElement;
      expect(el.querySelector('.vf-promo')).toBeNull();
      expect(el.querySelector('.vf-precio')).not.toBeNull();
    });

    it('desde el respaldo avisa igual y dice de dónde salió', () => {
      svc.proximo = { estado: 'encontrado', origen: 'respaldo', snapshotAl: '2026-10-20T10:00:00.000Z', producto: PROMO, esPromocion: true };
      fix.componentInstance.consultar('09089');
      fix.detectChanges();
      const el = fix.nativeElement as HTMLElement;
      expect(el.querySelector('.vf-promo')).not.toBeNull();
      expect(el.textContent).toContain('Tomado del respaldo');
    });
  });

  it('el entero va grande y los centavos chicos aparte: el punto no se lee como otro numero', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO };
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    const hero = fix.nativeElement.querySelector('.vf-precio');
    // El texto completo sigue siendo la cifra de siempre (lector de pantalla y copiar/pegar)...
    expect(hero?.textContent?.replace(/\s/g, '')).toBe('$62.99');
    // ...pero dibujada en dos partes: los centavos y su punto viajan en su propio nodo.
    expect(hero?.querySelector('.vf-cent')?.textContent).toBe('.99');
  });

  it('el mayoreo y las otras unidades parten su precio igual: entero grande, centavos chicos', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    const montos: HTMLElement[] = Array.from(fix.nativeElement.querySelectorAll('.vf-may-monto'));
    const unidades: HTMLElement[] = Array.from(fix.nativeElement.querySelectorAll('.vf-u-precio'));
    expect(montos.length).toBeGreaterThan(0);
    expect(unidades.length).toBeGreaterThan(0);
    for (const el of [...montos, ...unidades]) {
      // Cada cifra sigue leyendose completa ($1,159.91)...
      expect(el.textContent?.replace(/\s/g, '')).toMatch(/^\$\d{1,3}(,\d{3})*\.\d{2}$/);
      // ...pero con los centavos y su punto en su propio nodo chico, no en la cifra grande.
      expect(el.querySelector('.vf-cent')?.textContent).toMatch(/^\.\d{2}$/);
    }
  });

  it('precioPartes acarrea bien el redondeo, agrupa miles y no inventa centavos sin precio', () => {
    const c = fix.componentInstance;
    const partes = (v: number | null) => {
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: {
        ...PRODUCTO, unidades: v == null ? [] : [{ ...PRODUCTO.unidades[0], precio_con_iva: v }],
      } };
      c.consultar('17083');
      fix.detectChanges();
      return c.precioPartes();
    };
    expect(partes(85.995)).toEqual({ entero: '86', centavos: '00' });     // acarreo: no "85" y "100"
    expect(partes(1234.5)).toEqual({ entero: '1,234', centavos: '50' });  // miles agrupados, centavos a 2 dígitos
    expect(partes(7)).toEqual({ entero: '7', centavos: '00' });
    expect(partes(null)).toEqual({ entero: '—', centavos: '' });          // sin dato: ni 0 ni centavos dibujados
  });

  it('un precio en línea se pinta en grande y se rotula como en línea', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO };
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    const t = html();
    expect(t).toContain('ALTOS CAM CHICA COLOR 1KG CLASICA');
    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('62.99');
    expect(t).toContain('Precio en línea');
    expect(t).not.toContain('Precio de respaldo');
    // La segunda unidad se lista con su equivalencia, no se esconde. `[VAC.MAY.1]` Con su nombre y su
    // contenido en palabras («Bulto … (20 kg)»), ya no con los rótulos del ERP («BTO … (20 KG)»).
    expect(t).toContain('Bulto');
    expect(t).toContain('(20 kg)');
  });

  it('un precio de respaldo llega ROTULADO y con la advertencia arriba', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'respaldo',
      snapshotAl: '2026-09-08T12:00:00.000Z',
      producto: { ...PRODUCTO, iva_pct: null, ieps_pct: null },
    };
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    const t = html();
    expect(t).toContain('Precio de respaldo');
    expect(t).toContain('Confirma en caja antes de cobrar');
    expect(fix.nativeElement.querySelector('.vf-card.is-respaldo')).toBeTruthy();
  });

  it('distingue "no encontrado" de "sin conexión" — son dos pantallas', () => {
    svc.proximo = { estado: 'no_encontrado', origen: 'live', codigo: '99999', snapshotAl: null };
    fix.componentInstance.consultar('99999');
    fix.detectChanges();
    // [CV.25-look] Copy calcado del verificador.html original para "no está en el catálogo".
    expect(html()).toContain('DISCULPE LAS MOLESTIAS');
    expect(html()).toContain('PRODUCTO NO ENCONTRADO');
    expect(fix.nativeElement.querySelector('.vf-err.is-bad')).toBeNull();
    expect(html()).not.toContain('SIN CONEXIÓN AL SERVIDOR');

    svc.proximo = { estado: 'sin_datos', codigo: '99999' };
    fix.componentInstance.consultar('99999');
    fix.detectChanges();
    // El estado grave de verdad (sin red, sin respaldo) usa el tratamiento .is-bad y su
    // propio copy — nunca el mismo texto que "no está en el catálogo".
    expect(html()).toContain('SIN CONEXIÓN AL SERVIDOR');
    expect(fix.nativeElement.querySelector('.vf-err.is-bad')).toBeTruthy();
    expect(html()).not.toContain('DISCULPE LAS MOLESTIAS');
  });

  it('declara la frescura que no pudo medir, en vez de ocultar la píldora', () => {
    // datos_al = null: la sucursal no tiene revisión registrada en `ods_branch_checks` (`[VAC.D4]`).
    // Hasta el 2026-11-19 era el estado de TODAS, porque se leía un latido (`cdc_wal_NN`) que nadie escribía.
    expect(html()).toContain('Frescura del ERP sin medir');
    expect(fix.nativeElement.querySelector('app-freshness-pill')).toBeNull();
  });

  it('con frescura del servidor sí muestra la píldora y no el aviso', async () => {
    svc.sucursalesResp = [{ codigo: '03', nombre: '8 ESQUINAS', direccion: '', ciudad: '', almacenes: ['03'], datos_al: new Date().toISOString() }];
    const f2 = TestBed.createComponent(TiendaVerificadorComponent);
    f2.detectChanges();
    const t = (f2.nativeElement as HTMLElement).textContent ?? '';
    expect(t).not.toContain('Frescura del ERP sin medir');
    expect(f2.nativeElement.querySelector('app-freshness-pill')).toBeTruthy();
  });

  // La frescura es del operador: en kiosco (lo que ve la clienta) no se pinta (0Sistemas, 2026-11-07).
  it('en kiosco no se pinta la frescura (ni la píldora ni el «sin medir»); fuera de kiosco sí', async () => {
    svc.sucursalesResp = [{ codigo: '03', nombre: '8 ESQUINAS', direccion: '', ciudad: '', almacenes: ['03'], datos_al: new Date().toISOString() }];
    const f2 = TestBed.createComponent(TiendaVerificadorComponent);
    f2.detectChanges();
    expect(f2.nativeElement.querySelector('app-freshness-pill')).toBeTruthy();
    f2.componentInstance.kiosco.set(true);
    f2.detectChanges();
    expect(f2.nativeElement.querySelector('app-freshness-pill')).toBeNull();
    fix.componentInstance.kiosco.set(true);
    fix.detectChanges();
    expect(html()).not.toContain('Frescura del ERP sin medir');
  });

  it('avisa cuando no hay respaldo local: sin red la pantalla no podría contestar', () => {
    expect(html()).toContain('Sin respaldo local');
    svc.snapshot.set({ sucursal: '03', total: 9479, generado: '2026-09-08T12:00:00.000Z', descargadoAl: '2026-09-08T12:05:00.000Z' });
    fix.componentInstance.snapshot.set(svc.snapshot());
    fix.detectChanges();
    expect(html()).toContain('9479');
  });

  // ── `[TDA.7]` El mayoreo, ejecutándose de verdad ──────────────────────────────────────────
  // Todo lo de abajo renderiza el bloque que hasta ahora ningún test tocaba.

  /**
   * LA REGRESIÓN DEL `$0.00`.
   *
   * `CountUpDirective` escribía `0` en `ngOnInit` y no arrancaba hasta que el
   * `IntersectionObserver` reportara intersección. El mock NO dispara —que es el caso real de
   * una pastilla abajo del pliegue— y con movimiento reducido tampoco había rescate, porque la
   * compuerta de visibilidad corre antes que la del movimiento.
   *
   * Antes del arreglo esta prueba lee `$0.00` sobre un ahorro de $6.60.
   */
  it('el ahorro publica su importe aunque el observador nunca vea la pastilla', () => {
    conMovimientoReducido();
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CON_MAYOREO, unidadEscaneada: 'PZA',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    const cifra = fix.nativeElement.querySelector('.vf-may-ahorro strong') as HTMLElement | null;
    expect(cifra).toBeTruthy();
    // La cifra principal es el ahorro POR UNIDAD ($0.66); el total ($6.60) va de apoyo.
    expect(cifra!.textContent).toContain('0.66');
    expect(cifra!.textContent?.trim()).not.toBe('$0.00');
    expect(fix.nativeElement.querySelector('.vf-may-total')?.textContent).toContain('$6.60 en total');
    // Y se afirma la premisa: nadie intersectó. Sin esto la prueba podría pasar por el camino
    // fácil y dejar el defecto vivo.
    expect(nadieIntersecto()).toBe(true);
  });

  /**
   * La regla que dictó 0Sistemas: manda la unidad del código de barras que se leyó.
   *
   * Se escanea la PIEZA -> el escalón de pieza va en foco y el de paquete atenuado.
   */
  it('escaneando la PIEZA, el escalón grande es el de pieza', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CON_MAYOREO, unidadEscaneada: 'PZA',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    const foco = fix.nativeElement.querySelectorAll('.vf-may-row.is-foco');
    expect(foco.length).toBe(1);
    expect(foco[0].textContent).toContain('8.71');   // el de pieza
    expect(foco[0].textContent).toContain('10');     // desde 10 piezas
    // El de paquete existe pero NO está en foco: su monto está en otra unidad.
    const sinFoco = fix.nativeElement.querySelectorAll('.vf-may-row:not(.is-foco)');
    expect(sinFoco.length).toBe(1);
    expect(sinFoco[0].textContent).toContain('65.11');
  });

  /** El espejo, y es el caso que 0Sistemas nombró: se lee el CB del paquete. */
  it('escaneando el PAQUETE, el escalón grande es el de paquete y su monto NO dice c/u', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CON_MAYOREO, unidadEscaneada: 'PAQ',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    const foco = fix.nativeElement.querySelector('.vf-may-row.is-foco') as HTMLElement;
    expect(foco).toBeTruthy();
    expect(foco.textContent).toContain('65.11');
    // La unidad del monto viene con el escalón. Cableada a "c/u", $65.11 se leía como el precio
    // de UNA pieza de un producto que cuesta $9.37: la cifra errada por 7x.
    expect(foco.querySelector('.vf-may-cu')?.textContent?.trim()).toBe('por paquete');
    // El primero del DOM es el destacado: el orden lo decide la unidad leída, no el backend.
    const filas = fix.nativeElement.querySelectorAll('.vf-may-row');
    expect(filas[0].classList.contains('is-foco')).toBe(true);
  });

  /**
   * `[VAC.H3]` Cada umbral es su propio bloque y el de paquete trae su equivalencia en piezas:
   * "3 paquetes" y "10 piezas" no se pueden comparar a ojo.
   */
  it('el escalón de paquete dice a cuántas piezas equivale; el de pieza no', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CON_MAYOREO, unidadEscaneada: 'PZA',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    const filas = fix.nativeElement.querySelectorAll('.vf-may-row') as NodeListOf<HTMLElement>;
    expect(filas.length).toBe(2);
    expect(filas[0].querySelector('.vf-may-eq')).toBeNull();                       // pieza: ya está en piezas
    expect(filas[1].querySelector('.vf-may-eq')?.textContent).toContain('24 piezas'); // paquete
  });

  // ── `[VAC.MAY.1]` El escalón de la presentación escaneada, por su `unidad` ─────────────────────────
  const verCeretzza = (unidadEscaneada: string) => {
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CERETZZA, unidadEscaneada,
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70500');
    fix.detectChanges();
    return {
      foco: fix.nativeElement.querySelectorAll('.vf-may-row.is-foco') as NodeListOf<HTMLElement>,
      filas: fix.nativeElement.querySelectorAll('.vf-may-row') as NodeListOf<HTMLElement>,
    };
  };

  it('[VAC.MAY.1] escaneando el paquete del 70500 se destaca SU tramo, por paquete y con su peso', () => {
    const { foco, filas } = verCeretzza('PAQ');
    expect(foco.length).toBe(1);
    expect(foco[0].textContent).toContain('138.90');
    expect(foco[0].querySelector('.vf-may-cu')?.textContent?.trim()).toBe('por paquete');
    expect(foco[0].querySelector('.vf-may-eq')?.textContent).toContain('3 kg');
    // El otro escalón es el de la bolsa, y ya no dice «piezas».
    expect(filas.length).toBe(2);
    expect(filas[1].textContent).toContain('de 500 g');
    expect(filas[1].textContent).not.toContain('piezas');
  });

  it('[VAC.MAY.1] escaneando la caja se destaca el de la caja, y la tarjeta no pasa de dos escalones', () => {
    const { foco, filas } = verCeretzza('CJA');
    expect(foco.length).toBe(1);
    expect(foco[0].textContent).toContain('1,414.08');
    expect(foco[0].querySelector('.vf-may-cu')?.textContent?.trim()).toBe('por caja');
    expect(filas.length).toBe(2);
    expect(filas[0].classList.contains('is-foco')).toBe(true);
    // El que sigue es el de la base, en el orden de las presentaciones.
    expect(filas[1].textContent).toContain('78.84');
  });

  it('[VAC.MAY.1] si lo escaneado no tiene mayoreo, no se destaca el de otra presentación', () => {
    const sinCaja = { ...CERETZZA, mayoreo_otras: [] };
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: sinCaja, unidadEscaneada: 'CJA',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70500');
    fix.detectChanges();
    // Con sólo `aplica_a` se habría destacado el del paquete: otra presentación, otro precio.
    expect(fix.nativeElement.querySelectorAll('.vf-may-row.is-foco').length).toBe(0);
    expect(fix.nativeElement.querySelectorAll('.vf-may-row').length).toBe(2);
  });

  it('[VAC.MAY.1] lo que trae cada presentación se dice en palabras, y en peso si la base es gramaje', () => {
    const { filas } = verCeretzza('PAQ');
    expect(filas.length).toBe(2);
    const pildoras = [...fix.nativeElement.querySelectorAll('.vf-u-item')].map((x) => (x as HTMLElement).textContent ?? '');
    // El paquete va en grande; abajo la bolsa y la caja. La caja trae 20 de 500 g: 10 kg, no «20 500».
    expect(pildoras.some((p) => p.includes('Caja') && p.includes('(10 kg)'))).toBe(true);
    expect(pildoras.some((p) => p.includes('500 g'))).toBe(true);
    expect(pildoras.join(' ')).not.toMatch(/\(20 500\)/);
    const c = fix.componentInstance;
    expect(c.traeEnBase(2, '500')).toBe('1 kg');
    expect(c.traeEnBase(3, '250')).toBe('750 g');
    expect(c.traeEnBase(20, 'KG')).toBe('20 kg');
    expect(c.traeEnBase(12, 'PZA')).toBe('12 piezas');
    expect(c.traeEnBase(4, 'SER')).toBe('4 SER');
  });

  it('[VAC.MAY.1] las unidades se nombran con el diccionario común, no con el rótulo del ERP', () => {
    const c = fix.componentInstance;
    expect(c.unidadLabel('PZA')).toBe('Pieza');
    expect(c.unidadLabel('PAQ')).toBe('Paquete');
    expect(c.unidadLabel('CJA')).toBe('Caja');
    expect(c.unidadLabel('BTO')).toBe('Bulto');
    expect(c.unidadLabel('CUB')).toBe('Cubeta');
    expect(c.unidadLabel('KG')).toBe('kg');
    expect(c.unidadLabel('500')).toBe('500 g');
    // Lo que el diccionario no conoce sale tal cual: no se traduce a ojo.
    expect(c.unidadLabel('SER')).toBe('SER');
    expect(c.unidadLabel('')).toBe('');
  });

  /** Un respaldo bajado antes de VAC.H3 no trae la equivalencia: no se inventa. */
  it('sin equivale_a (respaldo viejo) no se pinta ninguna equivalencia', () => {
    const sinEq = { ...CON_MAYOREO, mayoreo: [TIER_BASE, { ...TIER_PAQUETE, equivale_a: null }] };
    svc.proximo = {
      estado: 'encontrado', origen: 'respaldo', snapshotAl: null,
      producto: sinEq, unidadEscaneada: 'PZA',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.vf-may-eq')).toBeNull();
  });

  /** La codificación del cable conserva la equivalencia, y un respaldo viejo se lee sin ella. */
  it('equivale_a sobrevive al snapshot compacto y su ausencia se lee como null', () => {
    const ida = expandirTier(compactarTier(TIER_PAQUETE));
    expect(ida.equivale_a).toBe('24 piezas');
    const base = expandirTier(compactarTier(TIER_BASE));
    expect(base.equivale_a).toBeNull();
    // Respaldo anterior a VAC.H3: sin la clave `eq`.
    const viejo = compactarTier(TIER_PAQUETE) as Record<string, unknown>;
    delete viejo['eq'];
    expect(expandirTier(viejo as never).equivale_a).toBeNull();
  });

  /** `[VAC.U4]` El logo que no carga se reemplaza por el nombre en texto, con estado y sin onerror. */
  it('si el logo no carga, se muestra el nombre en texto', () => {
    const el = fix.nativeElement as HTMLElement;
    expect(el.querySelector('.vf-logo-txt')).toBeNull();
    (el.querySelector('img.vf-logo') as HTMLImageElement).dispatchEvent(new Event('error'));
    fix.detectChanges();
    expect(el.querySelector('img.vf-logo')).toBeNull();
    expect(el.querySelector('.vf-logo-txt')?.textContent).toContain('Mega');
  });

  /** `[VAC.U4]` Reiniciar el contador pregunta con el diálogo de la app y sólo borra si se acepta. */
  it('reiniciar el contador pide confirmación y sólo reinicia al aceptar', () => {
    const conf = TestBed.inject(ConfirmationService);
    const espia = vi.spyOn(conf, 'confirm');
    fix.componentInstance.contador.set(7);
    fix.componentInstance.reiniciarContador();
    expect(espia).toHaveBeenCalledTimes(1);
    expect(fix.componentInstance.contador()).toBe(7);          // preguntó, aún no borró
    espia.mock.calls[0][0].accept?.();
    expect(fix.componentInstance.contador()).toBe(0);
  });

  /** `[VAC.U6]` Consultando sin tarjeta vigente: esqueleto; con tarjeta vigente: se conserva. */
  it('mientras consulta muestra el esqueleto y no parpadea si ya hay una tarjeta', () => {
    const el = fix.nativeElement as HTMLElement;
    fix.componentInstance.buscando.set(true);
    fix.detectChanges();
    expect(el.querySelector('.vf-skel')).toBeTruthy();

    fix.componentInstance.buscando.set(false);
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    expect(el.querySelector('.vf-card')).toBeTruthy();

    fix.componentInstance.buscando.set(true);   // otro escaneo con la tarjeta anterior en pantalla
    fix.detectChanges();
    expect(el.querySelector('.vf-skel')).toBeNull();
    expect(el.querySelector('.vf-card')).toBeTruthy();
  });

  /** `[VAC.L10]` El aviso dice la causa REAL de la caída al respaldo. */
  it('un respaldo por falla del servidor NO dice "Sin conexión"', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'respaldo', snapshotAl: '2026-09-08T12:00:00.000Z',
      producto: CON_MAYOREO, motivoRespaldo: 'servidor',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    const banner = (fix.nativeElement as HTMLElement).querySelector('.vf-banner')?.textContent ?? '';
    expect(banner).toContain('El servidor falló');
    expect(banner).not.toContain('Sin conexión');
  });

  it('sin respaldo y con falla del servidor la pantalla lo dice y no manda a revisar la red', () => {
    svc.proximo = { estado: 'sin_datos', codigo: '70001', motivoRespaldo: 'servidor' } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    const err = (fix.nativeElement as HTMLElement).querySelector('.vf-err')?.textContent ?? '';
    expect(err).toContain('EL SERVIDOR FALLÓ');
    expect(err).not.toContain('Verifica la red');
  });

  it('el pie declara un respaldo de formato anterior', () => {
    svc.snapshot.set({
      sucursal: '03', total: 9479, generado: '2026-09-08T12:00:00.000Z',
      descargadoAl: '2026-09-08T12:05:00.000Z', formatoAnterior: true,
    });
    fix.componentInstance.snapshot.set(svc.snapshot());
    fix.detectChanges();
    expect((fix.nativeElement as HTMLElement).querySelector('.vf-version')?.textContent).toContain('formato anterior');
  });

  /** La pastilla del ahorro no se duplica: una sola, la del escalón que aplica. */
  it('sólo el escalón en foco lleva la pastilla del ahorro', () => {
    conMovimientoReducido();
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: CON_MAYOREO, unidadEscaneada: 'PAQ',
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    const pastillas = fix.nativeElement.querySelectorAll('.vf-may-ahorro');
    expect(pastillas.length).toBe(1);
    expect(pastillas[0].textContent).toContain('15.03');   // el ahorro del paquete
    expect(pastillas[0].textContent).not.toContain('6.60'); // no el de pieza
  });

  /**
   * `[TDA.6]` La animación de entrada se reinicia en CADA escaneo.
   *
   * La tarjeta es el mismo nodo del DOM entre consultas, así que sin alternar el
   * `animation-name` la entrada corría una sola vez por turno. Acá se mide el mecanismo
   * ejecutándose, no el string en el archivo.
   */
  it('la tarjeta alterna la clase de reinicio en cada consulta', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;

    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    const card = fix.nativeElement.querySelector('.vf-card') as HTMLElement;
    const primero = card.classList.contains('is-pase-b');

    fix.componentInstance.consultar('70001');
    fix.detectChanges();
    // MISMO nodo (si se recreara, el reinicio no haría falta) y clase distinta.
    expect(fix.nativeElement.querySelector('.vf-card')).toBe(card);
    expect(card.classList.contains('is-pase-b')).toBe(!primero);
  });

  // ── `[TDA.8]` El aviso en vivo de precio de etiqueta ──────────────────────────────────────
  // Se ejercita el camino completo con el socket stubbeado: emitir el evento, ver el DOM.

  /** Deja un producto en pantalla y devuelve el evento que le habla a ÉL. */
  const conProductoEnPantalla = (p: typeof PRODUCTO = PRODUCTO): LabelPricesChanged => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: p } as ResultadoBusqueda;
    fix.componentInstance.consultar(p.codigo);
    fix.detectChanges();
    return { product_ids: [p.product_id!], total: 1, truncated: false, at: new Date().toISOString() };
  };

  /** Cambia lo que va a contestar la SIGUIENTE consulta (el refresco por aviso). */
  const yElPrecioAhoraEs = (p: typeof PRODUCTO, precio: number): void => {
    svc.proximo = {
      estado: 'encontrado', origen: 'live', snapshotAl: null,
      producto: { ...p, unidades: [{ ...p.unidades[0], precio_con_iva: precio }, ...p.unidades.slice(1)] },
    } as ResultadoBusqueda;
  };

  it('se suscribe al socket de etiquetas al arrancar', () => {
    expect(sock.conectado).toBeGreaterThan(0);
  });

  it('el aviso de SU producto reconsulta, y declara el cambio con el precio anterior', () => {
    const evento = conProductoEnPantalla();
    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('62.99');

    yElPrecioAhoraEs(PRODUCTO, 71.5);
    sock.labelPricesChanged$.next(evento);
    fix.detectChanges();

    // La cifra en pantalla es la nueva: es la que va a cobrar la caja.
    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('71.50');
    // Y NO cambió en silencio: lo dice, y dice desde cuánto.
    const aviso = fix.nativeElement.querySelector('.vf-cambio') as HTMLElement | null;
    expect(aviso).toBeTruthy();
    expect(aviso!.textContent).toContain('acaba de cambiar');
    expect(aviso!.textContent).toContain('62.99');
  });

  // ── Modo kiosco: sin información interna (decisión 0Sistemas, 2026-10-14) ─────────────────
  // El kiosco lo mira el CLIENTE. La cámara del celular, el código interno con su rótulo de
  // procedencia y el aviso de "acaba de cambiar" son de quien opera la caja: ocupaban el espacio
  // que necesita el precio. Fuera del kiosco siguen donde estaban. Lo que NO se esconde: el
  // banner de "sin conexión / precio de respaldo", que es el que declara la procedencia.
  it('en kiosco se ocultan la cámara, el código interno y el aviso de cambio; el precio sigue', () => {
    fix.componentInstance.kiosco.set(true);
    const evento = conProductoEnPantalla();
    yElPrecioAhoraEs(PRODUCTO, 71.5);
    sock.labelPricesChanged$.next(evento);
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-scanbar')).toBeNull();
    expect(fix.nativeElement.querySelector('.vf-card-top')).toBeNull();
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeNull();
    // El precio nuevo SÍ está: ocultar el aviso no es dejar la cifra vieja.
    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('71.50');
  });

  it('fuera de kiosco la cámara, el código interno y el aviso de cambio siguen a la vista', () => {
    fix.componentInstance.kiosco.set(false);
    const evento = conProductoEnPantalla();
    yElPrecioAhoraEs(PRODUCTO, 71.5);
    sock.labelPricesChanged$.next(evento);
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-scanbar')).toBeTruthy();
    expect(fix.nativeElement.querySelector('.vf-card-top')?.textContent).toContain('17083');
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeTruthy();
  });

  it('en kiosco el precio de respaldo se sigue declarando (banner), aunque no haya rótulo en la tarjeta', () => {
    fix.componentInstance.kiosco.set(true);
    svc.proximo = { estado: 'encontrado', origen: 'respaldo', snapshotAl: '2026-10-14T06:12:00.000Z', producto: PRODUCTO } as ResultadoBusqueda;
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-card-top')).toBeNull();
    const banner = fix.nativeElement.querySelector('.vf-banner.is-warn') as HTMLElement | null;
    expect(banner?.textContent).toContain('respaldo');
  });

  it('el mayoreo va enmarcado con su título y el cuerpo se parte en dos columnas sólo cuando lo hay', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;
    fix.componentInstance.consultar('17083');
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.vf-cuerpo.con-mayoreo')).toBeTruthy();
    expect(fix.nativeElement.querySelector('.vf-mayoreo .vf-may-titulo')?.textContent).toContain('Precio por mayoreo');

    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO } as ResultadoBusqueda;
    fix.componentInstance.consultar('17083');
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.vf-cuerpo.con-mayoreo')).toBeNull();
    expect(fix.nativeElement.querySelector('.vf-mayoreo')).toBeNull();
  });

  it('un aviso de OTRO producto no toca la pantalla', () => {
    conProductoEnPantalla();
    yElPrecioAhoraEs(PRODUCTO, 71.5); // si reconsultara, la cifra se movería

    sock.labelPricesChanged$.next({
      product_ids: ['ffffffff-0000-4000-8000-00000000000f'], total: 1, truncated: false,
      at: new Date().toISOString(),
    });
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('62.99');
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeNull();
  });

  /**
   * "No sé cuáles" NO es "ninguno". Es la misma trampa que `FRESHNESS_UNKNOWN` con `stale:false`
   * dejó viva seis días en la etiquetera, y la que su propio banner ya documenta.
   */
  it('un aviso RECORTADO verifica igual, aunque no diga cuáles', () => {
    conProductoEnPantalla();
    yElPrecioAhoraEs(PRODUCTO, 71.5);

    sock.labelPricesChanged$.next({ product_ids: [], total: 9000, truncated: true, at: new Date().toISOString() });
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('71.50');
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeTruthy();
  });

  /** Desde el respaldo no hay `product_id`: tampoco se puede descartar, así que se verifica. */
  it('sin product_id (respaldo) verifica igual, en vez de asumir que no cambió', () => {
    svc.proximo = {
      estado: 'encontrado', origen: 'respaldo', snapshotAl: '2026-09-08T12:00:00.000Z',
      producto: { ...PRODUCTO, product_id: null },
    } as ResultadoBusqueda;
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    yElPrecioAhoraEs(PRODUCTO, 71.5);
    sock.labelPricesChanged$.next({
      product_ids: ['ffffffff-0000-4000-8000-00000000000f'], total: 1, truncated: false,
      at: new Date().toISOString(),
    });
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeTruthy();
  });

  /**
   * El aviso puede ser de otra unidad o de otro campo de la etiqueta. Gritar "cambió" sobre una
   * cifra idéntica es la alarma que se aprende a ignorar — y entonces no sirve el día que importa.
   */
  it('si tras reconsultar la cifra es la misma, NO grita', () => {
    const evento = conProductoEnPantalla();
    sock.labelPricesChanged$.next(evento); // `svc.proximo` sigue devolviendo 62.99
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-precio')?.textContent).toContain('62.99');
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeNull();
  });

  it('la marca no se queda pegada al escanear el siguiente producto', () => {
    const evento = conProductoEnPantalla();
    yElPrecioAhoraEs(PRODUCTO, 71.5);
    sock.labelPricesChanged$.next(evento);
    fix.detectChanges();
    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeTruthy();

    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-cambio')).toBeNull();
  });

  /**
   * `[2026-09-14]` El feed de "últimas consultas" se RETIRÓ (pedido de piso de tienda): en un
   * mostrador público, cualquiera que pasa leía qué escaneó el cliente anterior y a qué
   * precio. Es la prueba negativa — si alguien lo reintrodujera, esto se pone rojo.
   */
  it('NO deja un historial de productos/precios escaneados a la vista de cualquiera', () => {
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO };
    fix.componentInstance.consultar('17083');
    fix.detectChanges();

    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO };
    fix.componentInstance.consultar('70001');
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('.vf-feed')).toBeNull();
    // El producto ANTERIOR (ya resuelto) no debe seguir asomando en ningún lado de la pantalla.
    expect(html()).not.toContain(PRODUCTO.nombre);
    // `[VAC.HIS.1]` El historial existe, pero CERRADO: hay que pedirlo.
    expect(fix.nativeElement.querySelector('.vf-hist')).toBeNull();
  });

  /**
   * `[VAC.HIS.1]` El historial a pedido (0Sistemas, 2026-12-02): sólo CÓDIGOS, ni precio ni nombre —
   * lo que hizo retirar el feed el 2026-09-14— y sólo lo que se ESCANEÓ.
   */
  describe('[VAC.HIS.1] historial a pedido', () => {
    const escanear = (codigo: string, r: ResultadoBusqueda) => {
      svc.proximo = r;
      fix.componentInstance.consultar(codigo);
      fix.detectChanges();
    };
    const renglones = () => Array.from((fix.nativeElement as HTMLElement).querySelectorAll('.vf-hist-item'))
      .map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim());
    const abrir = () => {
      (fix.nativeElement.querySelector('.vf-hist-btn') as HTMLButtonElement).click();
      fix.detectChanges();
    };

    it('⭐ abierto muestra los códigos, el más reciente primero, y NUNCA el precio ni el nombre', () => {
      escanear('17083', { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO });
      escanear('7501000000012', { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO, unidadEscaneada: 'PAQ' });
      escanear('99999', { estado: 'no_encontrado', origen: 'live', codigo: '99999', snapshotAl: null });
      const btn = fix.nativeElement.querySelector('.vf-hist-btn') as HTMLButtonElement;
      expect(btn.getAttribute('aria-expanded')).toBe('false');
      abrir();
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      const r = renglones();
      expect(r).toHaveLength(3);
      expect(r[0]).toMatch(/99999 no encontrado$/);
      expect(r[1]).toMatch(/7501000000012 70001 Paquete$/);
      expect(r[2]).toMatch(/17083$/);  // el código ES la clave: no se repite
      const lista = (fix.nativeElement.querySelector('.vf-hist') as HTMLElement).textContent ?? '';
      for (const prohibido of ['62.99', '9.37', '70.12', PRODUCTO.nombre, CON_MAYOREO.nombre]) {
        expect(lista).not.toContain(prohibido);
      }
    });

    it('volver a consultar desde el historial NO cuenta como escaneo ni se vuelve a anotar', () => {
      escanear('17083', { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO });
      const c = fix.componentInstance;
      const antes = c.contador();
      abrir();
      (fix.nativeElement.querySelector('.vf-hist-item') as HTMLButtonElement).click();
      fix.detectChanges();
      expect(c.ultimoCodigo()).toBe('17083');
      expect(c.estado()).toBe('encontrado');
      expect(c.contador()).toBe(antes);
      expect(c.historial()).toHaveLength(1);
    });

    it('⛔ el refresco por un aviso de cambio de precio no suma al contador ni al historial', () => {
      escanear('17083', { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: PRODUCTO });
      const c = fix.componentInstance;
      const antes = c.contador();
      sock.labelPricesChanged$.next({ truncated: true } as LabelPricesChanged);
      fix.detectChanges();
      expect(c.contador()).toBe(antes);
      expect(c.historial()).toHaveLength(1);
    });

    it('guarda los últimos 20, no más', () => {
      for (let i = 0; i < 25; i++) {
        escanear(String(10000 + i), { estado: 'no_encontrado', origen: 'live', codigo: String(10000 + i), snapshotAl: null });
      }
      const h = fix.componentInstance.historial();
      expect(h).toHaveLength(20);
      expect(h[0].codigo).toBe('10024');
    });
  });

  /**
   * `[VAC.COD.1]` Los códigos de cada presentación (0Sistemas, 2026-12-02), chicos, en el orden de
   * Kepler, con el leído marcado. Caso real: 06001 CHOC SNICKERS /6, sucursal 01.
   */
  describe('[VAC.COD.1] códigos de cada presentación', () => {
    const SNICKERS = {
      codigo: '06001', nombre: 'CHOC SNICKERS /6', iva_pct: 16, ieps_pct: 8, mayoreo: [], contenido: null, product_id: null,
      unidades: [
        { u: 'PZA', precio_con_iva: 18.5, precio_sin_iva: 14.77, factor: 1, codigos: ['006001', '7506174512248'] },
        { u: 'PAQ', precio_con_iva: 105, precio_sin_iva: 83.82, factor: 6, codigos: ['06001', '7506174512255'] },
        { u: 'CJA', precio_con_iva: 2400, precio_sin_iva: 1915.71, factor: 144, codigos: [] },
      ],
    };
    const ver = (codigo: string, producto: any) => {
      svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto };
      fix.componentInstance.consultar(codigo);
      fix.detectChanges();
      return fix.nativeElement.querySelector('.vf-codigos') as HTMLElement | null;
    };

    it('⭐ cada presentación con sus códigos, en el orden de Kepler', () => {
      const el = ver('7506174512248', SNICKERS)!;
      const grupos = Array.from(el.querySelectorAll('.vf-cg')).map((g) => (g.textContent ?? '').replace(/\s+/g, ' ').trim());
      expect(grupos).toEqual(['Pieza 006001 7506174512248', 'Paquete 06001 7506174512255', 'Caja sin código']);
    });

    it('⭐ marca SÓLO el código leído: 06001 es el paquete, no también la pieza 006001', () => {
      const el = ver('06001', SNICKERS)!;
      expect(Array.from(el.querySelectorAll('.vf-cg-c.is-leido')).map((x) => x.textContent?.trim())).toEqual(['06001']);
    });

    it('⛔ sin el campo (servidor o respaldo anteriores) NO dibuja «sin código»', () => {
      expect(ver('17083', PRODUCTO)).toBeNull();
    });

    it('en kiosco lleva también la clave, que ahí no se ve en otro lado', () => {
      fix.componentInstance.kiosco.set(true);
      const el = ver('7506174512248', SNICKERS)!;
      expect((el.querySelector('.vf-cg') as HTMLElement).textContent?.replace(/\s+/g, ' ').trim()).toBe('Clave 06001');
      fix.componentInstance.kiosco.set(false);
    });
  });

  /**
   * El mayoreo quedaba fuera de la vista sin forma de llegar a él: en un kiosco real el único
   * periférico es la pistola, no hay mouse ni dedo para hacer scroll. Medido en vivo (terminal
   * 40/Oficina): "LLEVANDO 3 O MÁS PAQUETES" cortado exacto en el borde inferior de la ventana.
   * Se afirma el mecanismo (la tarjeta se desplaza sola, hasta que se ve su PIE, que es donde
   * vive el mayoreo/ahorro que más espacio pide), no el string de la implementación.
   */
  it('tras un resultado, la tarjeta se desplaza sola hasta que su pie queda a la vista', async () => {
    const spy = vi.fn();
    // jsdom no implementa el layout real: se stubbea para AFIRMAR que se llamó, no el resultado
    // visual (eso no se puede medir sin browser — declarado, no fingido).
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = spy;
    svc.proximo = { estado: 'encontrado', origen: 'live', snapshotAl: null, producto: CON_MAYOREO } as ResultadoBusqueda;

    try {
      fix.componentInstance.consultar('70001');
      fix.detectChanges();
      // El desplazamiento va detrás de un setTimeout(0) (esperar a que Angular pinte la
      // tarjeta antes de medirla) — un tick real de la cola de tareas alcanza para que corra.
      await new Promise((resolve) => setTimeout(resolve, 0));

      // No se afirma un total exacto de llamadas: otras pruebas del archivo también dejan
      // programado su propio `setTimeout(0)` y drenan en el mismo tick. La LLAMADA que
      // corresponde a ESTE escaneo es la última en la cola (FIFO por tiempo de programación).
      expect(spy).toHaveBeenCalled();
      // block: 'end' es el punto que importa: alinea el PIE de la tarjeta contra el borde de
      // la ventana, no la cabecera — si volviera a 'start', el mayoreo seguiría fuera de vista.
      expect(spy.mock.calls.at(-1)?.[0]).toMatchObject({ block: 'end' });
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  // ── Cámara del celular como lector: tercera vía junto a la pistola HID y el teclado ───────
  describe('cámara del celular como lector', () => {
    it('la barra "Escanea tu Producto" ES el botón (ya no hay uno redondo aparte)', () => {
      const btn = fix.nativeElement.querySelector('button.vf-scanbar') as HTMLButtonElement;
      expect(btn).toBeTruthy();
      expect(btn.disabled).toBe(false); // este fixture ya trae sucursal fija del usuario
    });

    /**
     * jsdom no implementa `getUserMedia`: es el mismo estado que un navegador sin HTTPS.
     * Es la prueba NEGATIVA del gate — sin ella, un cambio que dejara el botón mudo ante la
     * falta de cámara pasaría en verde (ADR-056: "un gate sin prueba negativa es una intención").
     */
    it('sin acceso a cámara, avisa por qué en vez de quedarse mudo', async () => {
      await fix.componentInstance.abrirCamara();
      fix.detectChanges();
      expect(fix.componentInstance.camaraAbierta()).toBe(false);
      expect(html()).toContain('Este equipo no da acceso a la cámara');
      expect(fix.nativeElement.querySelector('.vf-cam-ov')).toBeNull();
    });

    it('cerrarCamara() no truena si la cámara nunca se abrió', () => {
      expect(() => fix.componentInstance.cerrarCamara()).not.toThrow();
      expect(fix.componentInstance.camaraAbierta()).toBe(false);
    });

    /**
     * `[MU1EABF2-1]` Error real capturado por el monitor en un celular Android
     * (`/tienda/verificador`, 2026-09-14T15:25:42Z): `UnknownError: setPhotoOptions failed`.
     * zxing pregunta `track.getCapabilities()` para saber si hay torch, y en esos equipos el
     * navegador falla esa negociación DESPUÉS de que la cámara ya abrió — llega como promesa
     * sin capturar, no como una excepción que el try/catch de `abrirCamara()` pueda ver.
     *
     * Sin el manejador global, la cámara queda abierta y congelada sin ningún aviso. Ésta es
     * la prueba negativa: se dispara el mismo tipo de evento y se afirma que SÍ se cierra y
     * SÍ se declara — no que la pantalla "no truena" (eso ya lo garantiza jsdom).
     */
    it('un error de cámara sin capturar (setPhotoOptions) la cierra y lo declara, no la deja congelada', async () => {
      // jsdom no trae mediaDevices.getUserMedia: se stubbea sólo para pasar la primera guarda
      // de abrirCamara() — lo que se prueba es el manejador de errores globales, no el decoder.
      // Se restaura al terminar: otras pruebas del archivo dependen de que NO exista.
      const originalMediaDevices = (navigator as any).mediaDevices;
      (navigator as any).mediaDevices = { getUserMedia: async () => ({ getVideoTracks: () => [] }) };
      try {
        await fix.componentInstance.abrirCamara();
        expect(fix.componentInstance.camaraAbierta()).toBe(true);

        const evento = new Event('unhandledrejection') as unknown as { reason: unknown };
        (evento as any).reason = new Error('UnknownError: setPhotoOptions failed');
        window.dispatchEvent(evento as unknown as Event);
        fix.detectChanges();

        expect(fix.componentInstance.camaraAbierta()).toBe(false);
        expect(html()).toContain('La cámara se interrumpió');
      } finally {
        (navigator as any).mediaDevices = originalMediaDevices;
      }
    });

    it('sin sucursal elegida, el botón queda deshabilitado y abrirCamara() no hace nada', async () => {
      // Dos sucursales y sin warehouse_code de usuario: el componente NO auto-elige ninguna.
      const authSinSucursal = { user: () => ({ username: 'qa' }) };
      const svc2 = new VerificadorStub();
      svc2.sucursalesResp = [
        { codigo: '03', nombre: '8 ESQUINAS', direccion: '', ciudad: '', almacenes: ['03'], datos_al: null },
        { codigo: '04', nombre: 'BOULEVARD', direccion: '', ciudad: '', almacenes: ['04'], datos_al: null },
      ];
      await TestBed.resetTestingModule().configureTestingModule({
        imports: [TiendaVerificadorComponent],
        providers: [
          provideRouter([]), provideHttpClient(), provideHttpClientTesting(), ConfirmationService,
          { provide: VerificadorService, useValue: svc2 },
          // `[TDA.8]` ngOnInit ahora tambien conecta el socket de etiquetas; sin stub, la
          // implementacion real pide `auth.token()` (que este AuthService minimo no tiene).
          { provide: StoreSocketService, useValue: new SocketStub() },
          { provide: AuthService, useValue: authSinSucursal },
        ],
      }).compileComponents();
      const f2 = TestBed.createComponent(TiendaVerificadorComponent);
      f2.detectChanges();

      const btn = f2.nativeElement.querySelector('button.vf-scanbar') as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      await f2.componentInstance.abrirCamara();
      expect(f2.componentInstance.camaraAbierta()).toBe(false);
    });
  });
});
