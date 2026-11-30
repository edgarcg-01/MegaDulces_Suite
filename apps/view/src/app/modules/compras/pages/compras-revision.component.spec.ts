import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { FichaRevision, FilaRevision, ListaRevision } from '@megadulces/contracts';
import { ComprasRevisionComponent } from './compras-revision.component';
import { RevisionProveedoresService } from '../revision-proveedores.service';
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

function montar(o: { llaves?: string[]; error?: boolean; peso?: boolean; query?: Record<string, string>; ficha?: FichaRevision } = {}) {
  const api = {
    lista: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of(lista({ peso: o.peso })))),
    ficha: vi.fn(() => of(o.ficha ?? ficha())),
    fijar: vi.fn(() => of({ supplier_code: 'PRV01', fijada: 'semester', nota: null })),
  };
  const llaves = o.llaves ?? [Permission.COMPRAS_CITAS_AGENDAR, Permission.COMPRAS_CALENDARIO_CICLO];
  const perms = { has$: (p: string) => signal(llaves.includes(p)), has: (p: string) => llaves.includes(p), isAdmin: () => false };
  TestBed.configureTestingModule({
    imports: [ComprasRevisionComponent],
    providers: [
      provideRouter([]), { provide: RevisionProveedoresService, useValue: api }, { provide: PermissionsService, useValue: perms },
      ...(o.query ? [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.query) } } }] : []),
    ],
  });
  const f = TestBed.createComponent(ComprasRevisionComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api };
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
