import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject, throwError, type Observable } from 'rxjs';
import type { FichaDeVenta, FichaRevision, FilaRevision, ListaRevision, VentaDeLaRevision } from '@megadulces/contracts';
import { ComprasRevisionComponent } from './compras-revision.component';
import { RevisionProveedoresService } from '../revision-proveedores.service';
import { ContactosProveedorService } from '../contactos-proveedor.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PQ.3.9]` Revisión · C3 — la pestaña montada: la respuesta primero, lo que falta arriba (el orden de la API), «Agendar
 * revisión» sólo con la llave de agendar y sólo a quien le falta, la ficha con cada bloque medido o declarado, y la
 * periodicidad sólo con la llave del ciclo. (Los tipos de la plantilla los compila el build de la vista, no este TestBed.)
 */
const fila = (o: Partial<FilaRevision> = {}): FilaRevision => ({
  supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', compra_pct: 22.5, periodo: 'quarter', origen: 'peso', nota: null,
  situacion: 'por_programar', reunion: null, ultima_hecha: null, proxima: null, acuerdos_abiertos: 0, ...o,
});

const lista = (o: { peso?: boolean } = {}): ListaRevision => ({
  hoy: '2026-11-29',
  periodos: {
    quarter: { periodo: 'quarter', desde: '2026-10-01', hasta: '2026-12-31', etiqueta: 'oct–dic 2026', dias_restantes: 32 },
    semester: { periodo: 'semester', desde: '2026-07-01', hasta: '2026-12-31', etiqueta: 'jul–dic 2026', dias_restantes: 32 },
    year: { periodo: 'year', desde: '2026-01-01', hasta: '2026-12-31', etiqueta: '2026', dias_restantes: 32 },
  },
  peso: o.peso === false ? { measured: false, note: 'No se pudo leer la compra de 12 meses.', umbral_pct: 80 } : { measured: true, note: null, umbral_pct: 80 },
  conteos: { por_programar: 1, sin_minuta: 0, agendada: 1, hecha: 0, a_pedido: 1, no_medido: 0 },
  proveedores: [
    fila(),
    fila({ supplier_code: 'PRV02', supplier_name: 'Botanas de Prueba', compra_pct: 30, situacion: 'agendada',
      reunion: { id: 'r2', starts_at: '2026-12-04T16:00:00Z', situacion: 'agendada' }, proxima: { id: 'r2', starts_at: '2026-12-04T16:00:00Z', situacion: 'agendada' } }),
    fila({ supplier_code: 'PRV03', supplier_name: 'Chicles de Prueba', compra_pct: 0.5, periodo: 'on_request', situacion: null }),
  ],
});

const ficha = (o: Partial<FichaRevision> = {}): FichaRevision => ({
  hoy: '2026-11-29',
  proveedor: fila(),
  compra: { measured: true, base: 'con_impuestos', monto_12m: 1500000, ocs_12m: 3, por_mes: [{ mes: '2026-10', monto: 1000000, ocs: 2, sucursales: 1 }, { mes: '2026-11', monto: 500000, ocs: 1, sucursales: 1 }],
    historia: [{ sucursal: '02', desde: '2025-10' }], note: 'Órdenes de compra de Kepler vivas.' },
  tendencia: { measured: false, note: 'Para comparar 12 meses contra los 12 anteriores hace falta historia desde 2024-11.' },
  reuniones: [{ id: 'r9', starts_at: '2026-09-10T16:00:00Z', situacion: 'realizada', kind: 'business_review' }],
  acuerdos: { abiertos: 2, vencidos: 1 },
  calendario: { measured: true, reglas_vivas: 1 },
  condicion: { measured: true, plazo_dias: 30, base_plazo: 'factura', estado: 'confirmado' },
  cartera: { measured: true, base: 'con_impuestos', es_acreedor: true, pendiente: 1500.5, vencido: 300, pagos_sin_aplicar: 100, saldo: 1400.5, programado: 800, documentos_pendientes: 3, al: '2026-11-29' },
  surtido: { measured: false, note: 'No se pudo leer el cumplimiento de surtido.' },
  mercadotecnia: { measured: true, acuerdos: 0, en_la_suite: 0 },
  tiempo_entrega: { measured: false, note: 'No se mide todavía. Es PQ.3.27.' },
  ...o,
});

/** [PQ.3.30] El lado venta, medido: cinco categorías (las tres primeras juntan más del 80 %), dos pisos y las rutas juntas. */
const DECLARADOS = { canales: { measured: false as const, note: 'El canal sin la re-factura … (PQ.3.31).' }, clientes: { measured: false as const, note: 'El cliente sólo está … (PQ.3.31).' } };
const ventaMedida = (o: Partial<VentaDeLaRevision> = {}): FichaDeVenta => ({
  supplier_code: 'PRV01', ...DECLARADOS,
  venta: {
    measured: true, base: 'sin_impuestos', al: '2026-11-29', venta: 1000000, margen: 150000, margen_pct: 15, costeada_pct: 100, fuera_ud12: 40000,
    ventana: { tipo: 'en_curso', desde: '2026-10-01', hasta: '2026-11-29', etiqueta: 'oct–dic 2026, a la fecha', kepler_desde: '2026-09-30',
      motivo: 'El trimestre jul–sep 2026 no está completo en Kepler: la última sucursal empezó a vender ahí el 30 sep 2026.' },
    categorias: [
      { tipo: 'DULCES', grupo: 'MAZAPAN', venta: 500000, margen_pct: 12.5, share_pct: 99.2, venta_categoria: 504000 },
      { tipo: 'DULCES', grupo: 'GOMITAS', venta: 250000, margen_pct: 20, share_pct: 30, venta_categoria: 833333 },
      { tipo: 'BOTANAS', grupo: 'PAPAS', venta: 150000, margen_pct: null, share_pct: null, venta_categoria: null },
      { tipo: 'DULCES', grupo: 'PALETAS', venta: 70000, margen_pct: 10, share_pct: 5, venta_categoria: 1400000 },
      { tipo: null, grupo: null, venta: 30000, margen_pct: 9, share_pct: null, venta_categoria: null },
    ],
    pisos: [
      { codigo: '08', nombre: 'Morelia Abastos', rutas: null, venta: 700000, pct: 70 },
      { codigo: 'RUTAS', nombre: 'Rutas de reparto', rutas: 6, venta: 300000, pct: 30 },
    ],
    note: 'Venta neta sin impuestos de los productos de su línea en el catálogo.',
    ...o,
  },
});

function montar(o: { llaves?: string[]; error?: boolean; peso?: boolean; query?: Record<string, string>; ficha?: FichaRevision; venta?: (c: string) => Observable<FichaDeVenta> } = {}) {
  const api = {
    lista: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of(lista({ peso: o.peso })))),
    ficha: vi.fn(() => of(o.ficha ?? ficha())),
    venta: vi.fn((c: string) => (o.venta ? o.venta(c) : of(ventaMedida()))),
    fijar: vi.fn(() => of({ supplier_code: 'PRV01', fijada: 'semester', nota: null })),
  };
  // `[PQ.3.32]` Los contactos de la ficha llegan aparte (su propio servicio): un ejecutivo y nada más.
  const sinNadie = (papel: 'cobranza' | 'mercadotecnia' | 'gerente') => ({ papel, guardado: false, nombre: null, email: null, whatsapp: null, actualizado_por: null, actualizado: null });
  const contactos = {
    leer: vi.fn((code: string) => of({ supplier_code: code, supplier_name: 'Dulcería de Prueba',
      contactos: [{ papel: 'ejecutivo' as const, guardado: true, nombre: 'Ana Ejecutiva', email: 'ana@prov.mx', whatsapp: null, actualizado_por: null, actualizado: null },
        sinNadie('cobranza'), sinNadie('mercadotecnia'), sinNadie('gerente')],
      kepler: { measured: true, correo: null, telefonos: [], note: '' } })),
    guardar: vi.fn(),
  };
  const llaves = o.llaves ?? [Permission.COMPRAS_CITAS_AGENDAR, Permission.COMPRAS_CALENDARIO_CICLO];
  const perms = { has$: (p: string) => signal(llaves.includes(p)), has: (p: string) => llaves.includes(p), isAdmin: () => false };
  TestBed.configureTestingModule({
    imports: [ComprasRevisionComponent],
    providers: [
      provideRouter([]), { provide: RevisionProveedoresService, useValue: api }, { provide: PermissionsService, useValue: perms },
      { provide: ContactosProveedorService, useValue: contactos },
      ...(o.query ? [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.query) } } }] : []),
    ],
  });
  const f = TestBed.createComponent(ComprasRevisionComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api, contactos };
}

const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const filas = (el: HTMLElement) => [...el.querySelectorAll('tbody tr')].map((f) => texto(f.querySelector('.rv-link')).trim());
const enlaces = (el: HTMLElement, etiqueta: string) => [...el.querySelectorAll('a')].filter((a) => texto(a).trim() === etiqueta);

describe('[PQ.3.9] Revisión · la pestaña', () => {
  it('abre con la respuesta y las periódicas en el orden de la API (lo que falta arriba); el «a pedido» no está', () => {
    const { el } = montar();
    expect(texto(el.querySelector('.rv-respuesta')).trim()).toBe('Falta 1 de 2 revisiones de negocio del periodo: el trimestre oct–dic 2026 cierra en 32 días. 1 agendada · 0 hechas.');
    expect(filas(el)).toEqual(['Dulcería de Prueba', 'Botanas de Prueba']);
    expect(texto(el.querySelector('tbody tr'))).toContain('Trimestral · por su peso');
  });

  it('con error no dibuja la respuesta ni un cero', () => {
    const { el } = montar({ error: true });
    expect(el.querySelector('.rv-respuesta')).toBeNull();
    expect(el.querySelector('app-metric-strip')).toBeNull();
  });

  it('sin la compra medida lo dice arriba (la regla del 80 % no se aplicó)', () => {
    const { el } = montar({ peso: false });
    expect(texto(el.querySelector('.rv-error'))).toContain('No se pudo leer la compra de 12 meses');
  });

  it('«Agendar revisión» sólo a quien le falta, sólo con la llave de agendar, y lleva a Citas con proveedor y tipo', () => {
    const con = montar();
    const a = enlaces(con.el, 'Agendar revisión');
    expect(a).toHaveLength(1);
    const href = a[0].getAttribute('href') ?? '';
    expect(href).toContain('/compras/citas');
    expect(href).toContain('agendar=PRV01');
    expect(href).toContain('tipo=business_review');
    TestBed.resetTestingModule();
    const sin = montar({ llaves: [Permission.COMPRAS_CITAS_VER] });
    expect(enlaces(sin.el, 'Agendar revisión')).toHaveLength(0);
  });

  it('las cifras filtran y «A pedido» cambia de vista', () => {
    const { c, f, el } = montar();
    c.irA('agendada');
    f.detectChanges();
    expect(filas(el)).toEqual(['Botanas de Prueba']);
    c.irA('a_pedido');
    f.detectChanges();
    expect(c.vista()).toBe('a_pedido');
    expect(filas(el)).toEqual(['Chicles de Prueba']);
  });

  it('la ficha: la compra con impuestos, lo no medido DECLARADO, la cartera en totales y el detalle sólo con la llave de Pagos', () => {
    const { c, f, el, api } = montar();
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    expect(api.ficha).toHaveBeenCalledWith('PRV01');
    const peek = texto(document.body);
    expect(peek).toContain('con impuestos');
    expect(peek).toContain('Tendencia: no se mide.');
    expect(peek).toContain('No se pudo leer el cumplimiento de surtido.');
    expect(peek).toContain('PQ.3.27');
    expect(peek).toContain('30 días desde la factura');
    expect(peek).toContain('El detalle por factura y pago lo ve Tesorería.');
    expect(peek).toContain('2 abiertos');
    void el;
  });

  it('[PQ.3.32] la ficha monta los contactos del proveedor abierto, bajo los botones, con «Corregir» sólo con la llave de agendar', () => {
    const { c, f, contactos } = montar();
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    expect(contactos.leer).toHaveBeenCalledWith('PRV01');
    const seccion = document.body.querySelector('app-contactos-proveedor');
    expect(texto(seccion)).toContain('Contactos del proveedor');
    expect(texto(seccion)).toContain('Ana Ejecutiva');
    expect([...(seccion?.querySelectorAll('button') ?? [])].map((b) => texto(b).trim())).toEqual(['Corregir', 'Agregar', 'Agregar', 'Agregar']);
    TestBed.resetTestingModule();
    const ver = montar({ llaves: [Permission.COMPRAS_CITAS_VER] });
    ver.c.abrir(ver.c.lista()!.proveedores[0]);
    ver.f.detectChanges();
    expect(document.body.querySelector('app-contactos-proveedor')?.querySelectorAll('button').length).toBe(0);
  });

  it('con la llave de Pagos, la ficha ofrece el estado de cuenta en Finanzas', () => {
    const { c, f } = montar({ llaves: [Permission.COMPRAS_CITAS_VER, Permission.FINANCE_PAYMENTS_VER] });
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    expect(texto(document.body)).toContain('Abrir el estado de cuenta en Finanzas');
  });

  it('el surtido medido: los porcentajes con su espacio que no se parte, y «sin dato» si no hay renglones (nunca «null %»)', () => {
    const surtido = { measured: true as const, base: 'sin_impuestos' as const, fill_rate_pct: 92.5, pct_completos: null, ordenes: 4, renglones: 30,
      muestra_chica: false, calculado_al: '2026-10-02T06:00:00Z', note: 'Calculado el 2 oct.' };
    const { c, f } = montar({ ficha: ficha({ surtido }) });
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    const t = texto(document.body);
    // `texto()` vuelve espacio el NBSP (\s lo incluye): el espacio que no se parte se mide en el textContent crudo.
    expect(document.body.textContent).toContain('92.5\u00a0% surtido');
    expect(t).toContain('sin dato de renglones completos');
    expect(t).not.toContain('null');
  });

  it('el saldo negativo dice que es a favor de Mega Dulces, sin signo menos', () => {
    const cartera = { measured: true as const, base: 'con_impuestos' as const, es_acreedor: true as const, pendiente: 0, vencido: 0, pagos_sin_aplicar: 12345.67,
      saldo: -12345.67, programado: 0, documentos_pendientes: 0, al: '2026-11-29' };
    const { c, f } = montar({ ficha: ficha({ cartera }) });
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    const t = texto(document.body);
    expect(t).toContain('Saldo a favor de Mega Dulces');
    expect(t).toContain('$12,345.67');
    expect(t).not.toContain('-$');
  });

  it('quien no es acreedor: «no se le debe nada» (no un cero sin decir por qué)', () => {
    const { c, f } = montar({ ficha: ficha({ cartera: { measured: true, base: 'con_impuestos', es_acreedor: false, pendiente: 0, vencido: 0, pagos_sin_aplicar: 0, saldo: 0, programado: 0, documentos_pendientes: 0, al: '2026-11-29' } }) });
    c.abrir(c.lista()!.proveedores[0]);
    f.detectChanges();
    expect(texto(document.body)).toContain('No es acreedor en Kepler: no se le debe nada.');
  });

  it('[PQ.3.13] la ficha de quien falta ofrece pedir visita por WhatsApp: a Citas › Visitas con el proveedor y la revisión', () => {
    const { el, f } = montar({ query: { proveedor: 'PRV01' } });
    f.detectChanges();
    const a = enlaces(el, 'Pedir visita por WhatsApp');
    expect(a).toHaveLength(1);
    const href = a[0].getAttribute('href') ?? '';
    for (const x of ['/compras/citas', 'vista=visitas', 'visita=pedir', 'proveedor=PRV01', 'tipo=business_review']) expect(href).toContain(x);
  });

  it('?proveedor= abre su ficha al llegar la lista; uno a pedido cambia de vista', () => {
    const uno = montar({ query: { proveedor: 'PRV03' } });
    expect(uno.c.vista()).toBe('a_pedido');
    expect(uno.c.sel()?.supplier_code).toBe('PRV03');
    expect(uno.api.ficha).toHaveBeenCalledWith('PRV03');
    TestBed.resetTestingModule();
    const nada = montar({ query: { proveedor: 'NOEXISTE' } });
    expect(nada.c.sel()).toBeNull();
    expect(nada.c.aviso()).toContain('no está en la lista');
  });

  it('la periodicidad: sólo con la llave del ciclo; guardar manda periodo y nota y recarga; «volver al peso» va sin nota', () => {
    const sin = montar({ llaves: [Permission.COMPRAS_CITAS_AGENDAR] });
    sin.c.abrir(sin.c.lista()!.proveedores[0]);
    sin.f.detectChanges();
    expect([...document.body.querySelectorAll('button')].some((b) => texto(b).trim() === 'Cambiar periodicidad')).toBe(false);
    TestBed.resetTestingModule();
    const { c, api } = montar();
    const f0 = c.lista()!.proveedores[0];
    c.abrirPeriodicidad(f0);
    expect(c.fPeriodo).toBe('semester'); // trimestral por peso → propone otra
    c.fNota = '  Compra estable  ';
    c.guardarPeriodicidad();
    expect(api.fijar).toHaveBeenCalledWith('PRV01', { period: 'semester', note: 'Compra estable' });
    expect(api.lista).toHaveBeenCalledTimes(2);
    c.abrirPeriodicidad(f0);
    c.fPeriodo = null;
    c.fNota = 'algo';
    c.guardarPeriodicidad();
    expect(api.fijar).toHaveBeenLastCalledWith('PRV01', { period: null, note: null });
  });
});

describe('[PQ.3.30] Revisión · el lado venta de la ficha', () => {
  const abrirPrimero = (m: ReturnType<typeof montar>) => { m.c.abrir(m.c.lista()!.proveedores[0]); m.f.detectChanges(); };
  const seccion = () => document.body.querySelector('section[aria-labelledby="rv-venta-titulo"]');

  it('llega APARTE con la base de impuestos, el periodo y su porqué, lo que quedó fuera y canal/clientes declarados', () => {
    const m = montar();
    abrirPrimero(m);
    expect(m.api.venta).toHaveBeenCalledWith('PRV01');
    const t = texto(seccion());
    expect(t).toContain('Venta de su línea sin impuestos');
    expect(t).toContain('$1,000,000');
    expect(t).toContain('Oct–dic 2026, a la fecha: del 1 oct 2026 al 29 nov 2026.');
    expect(t).toContain('jul–sep 2026 no está completo en Kepler');
    expect(t).toContain('Quedaron fuera $40,000 sin impuestos del contado no fiscal (U-D-12).');
    expect(t).toContain('Canales: no se mide todavía.');
    expect(t).toContain('Principales clientes: no se mide todavía.');
    expect(t).toContain('PQ.3.31');
  });

  it('las categorías: de entrada las que juntan el 80 % (aquí 3), el resto a un clic; sin dato y sin categoría, en palabras', () => {
    const m = montar();
    abrirPrimero(m);
    const tabla = () => seccion()!.querySelector('table[aria-label^="Venta de su línea por categoría"]')!;
    const renglones = () => [...tabla().querySelectorAll('tbody tr')].map((r) => texto(r).trim());
    expect(renglones()).toHaveLength(3);
    expect(renglones()[0]).toContain('DULCES › MAZAPAN');
    expect(renglones()[2]).toContain('BOTANAS › PAPAS');
    expect(renglones()[2]).toContain('sin dato');
    expect(renglones().join()).not.toContain('null');
    const mas = [...seccion()!.querySelectorAll('button')].find((b) => texto(b).includes('categorías restantes'))!;
    expect(texto(mas).trim()).toBe('Ver las 2 categorías restantes');
    mas.click();
    m.f.detectChanges();
    expect(renglones()).toHaveLength(5);
    expect(renglones()[4]).toContain('Sin categoría en Kepler');
    expect([...seccion()!.querySelectorAll('button')].some((b) => texto(b).includes('categorías restantes'))).toBe(false);
  });

  it('dónde se vende: la sucursal y las rutas juntas con cuántas son; el % con su espacio que no se parte', () => {
    const m = montar();
    abrirPrimero(m);
    const pisos = [...seccion()!.querySelectorAll('table[aria-label^="Dónde se vende"] tbody tr')].map((r) => texto(r).trim());
    expect(pisos[0]).toContain('Morelia Abastos');
    expect(pisos[1]).toContain('Rutas de reparto (6)');
    expect(seccion()!.textContent).toContain('70 %');
  });

  it('la venta declarada (sin ventana o fuente caída) dice por qué y no dibuja un cero', () => {
    const m = montar({ venta: () => of({ supplier_code: 'PRV01', ...DECLARADOS, venta: { measured: false, note: 'No se pudo leer la venta de este proveedor: la consulta falló.' } }) });
    abrirPrimero(m);
    const t = texto(seccion());
    expect(t).toContain('No se pudo leer la venta de este proveedor');
    expect(t).not.toContain('$0');
    expect(seccion()!.querySelector('table')).toBeNull();
  });

  it('si la venta falla, el resto de la ficha se ve igual (la compra no la espera)', () => {
    const m = montar({ venta: () => throwError(() => ({ status: 500 })) });
    abrirPrimero(m);
    expect(m.c.errorVenta()).toBeTruthy();
    expect(texto(document.body)).toContain('Compra de 12 meses');
    expect(m.c.ficha()).not.toBeNull();
  });

  it('la respuesta de un proveedor que ya se cerró no se pinta en la ficha del siguiente', () => {
    const pendientes = new Map<string, Subject<FichaDeVenta>>();
    const m = montar({ venta: (c) => { const s = new Subject<FichaDeVenta>(); pendientes.set(c, s); return s; } });
    m.c.abrir(m.c.lista()!.proveedores[0]);
    m.c.abrir(m.c.lista()!.proveedores[1]);
    pendientes.get('PRV01')!.next(ventaMedida());
    expect(m.c.venta()).toBeNull();
    expect(m.c.cargandoVenta()).toBe(true);
    pendientes.get('PRV02')!.next({ ...ventaMedida(), supplier_code: 'PRV02' });
    expect(m.c.venta()?.supplier_code).toBe('PRV02');
    expect(m.c.cargandoVenta()).toBe(false);
  });
});
