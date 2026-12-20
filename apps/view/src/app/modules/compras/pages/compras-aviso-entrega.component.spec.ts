import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import type {
  AvisoEntrega, EvaluacionAvisoEntrega, PropuestaAvisoEntrega, RenglonDelAviso, RenglonOcDelAviso,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { ComprasAvisoEntregaComponent, leerFactor } from './compras-aviso-entrega.component';

/**
 * `[PQ.151]` Emparejar la factura con sus OC (anexo P §4b): la propuesta se lee, cada cambio se EVALÚA en el servidor sin
 * guardar, el factor se pregunta en la fila en cuanto hace falta, confirmar manda una sola vez lo decidido y el aviso
 * guardado se cancela con motivo. Monta la pantalla entera (compila la plantilla).
 *
 * Vectores SINTÉTICOS (el repo es público).
 */
const U = '22222222-2222-4222-8222-222222222001';
const R1 = { subtipo: '1', folio: '0000234', renglon: 1 };
const R2 = { subtipo: '1', folio: '0000234', renglon: 2 };
const K1 = '1|0000234|1';
const K2 = '1|0000234|2';
const ocL = (renglon: number, sku: string, unit: string, price: number, pending: number | null): RenglonOcDelAviso => ({
  subtipo: '1', folio: '0000234', renglon, sku, name: `PRODUCTO ${sku}`, unit, oc_date: '2026-11-20', ordered_quantity: 10,
  price_before_tax: price, received_quantity: 0, in_transit_quantity: 0, pending_quantity: pending,
});
const linea = (concepto: number, o: Partial<RenglonDelAviso> = {}): RenglonDelAviso => ({
  concepto, supplier_item_code: `C-${concepto}`, description: `DESCRIPCION ${concepto}`, invoiced_quantity: 5, invoiced_unit: 'CAJA',
  amount_before_tax: 1200, discount_before_tax: 0, state: 'sin_equivalencia', sku: null, kepler_factor: null, oc_line: null, oc_quantity: null,
  invoiced_price_before_tax: null, oc_price_equivalent_before_tax: null, scale: null, comparison: null, pending_before: null, ...o,
});
const CUADRA_1 = linea(1, { state: 'cuadra', sku: 'A', kepler_factor: 24, oc_line: R1, oc_quantity: 5, invoiced_price_before_tax: 10,
  oc_price_equivalent_before_tax: 10, scale: { side: 'oc_en_unidad_mayor', factor: 24 }, comparison: 'igual', pending_before: 8 });
const NUEVO_2 = linea(2, { invoiced_quantity: 4, invoiced_unit: 'PIEZA', amount_before_tax: 200 });
const PROP = (o: Partial<PropuestaAvisoEntrega> = {}): PropuestaAvisoEntrega => ({
  sucursal: '08',
  invoice: { cfdi_id: 'c1', uuid: U, serie: 'A', folio: '1234', invoice_date: '2026-11-28', issuer_rfc: 'AAA010101AAA', issuer_name: 'PROVEEDOR DE PRUEBA',
    total_with_tax: 1624, sat_status: 'desconocido' },
  supplier_code: 'PRV01', supplier_candidates: [{ supplier_code: 'PRV01', name: 'PROVEEDOR DE PRUEBA', has_open_oc: true }], live_notice_id: null,
  oc_lines: [ocL(1, 'A', 'CJA', 240, 8), ocL(2, 'B', 'PZA', 50, 20)],
  lines: [CUADRA_1, NUEVO_2], passes_alone: false, notes: [], ...o,
});

function montar(ruta: { id?: string; q?: Record<string, string> }) {
  TestBed.configureTestingModule({
    imports: [ComprasAvisoEntregaComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(ruta.id ? { id: ruta.id } : {}), queryParamMap: convertToParamMap(ruta.q ?? {}) } } }],
  });
  const router = TestBed.inject(Router);
  const navegar = vi.spyOn(router, 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ComprasAvisoEntregaComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const ver = () => { fixture.detectChanges(); return (el.textContent ?? '').replace(/\s+/g, ' '); };
  const evaluaciones = () => http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega/evaluar'));
  const botonConfirmar = () => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Confirmar aviso|Confirmando/.test(b.textContent ?? ''))!;
  return { fixture, c, el, http, ver, evaluaciones, botonConfirmar, navegar };
}

function emparejar(prop = PROP()) {
  const m = montar({ q: { uuid: U, sucursal: '08', proveedor: 'PRV01', oc: '0000234' } });
  const [p] = m.http.match((r) => r.url.endsWith('/compras/avisos-entrega/propuesta'));
  expect(Object.fromEntries(p.request.params.keys().map((k) => [k, p.request.params.get(k)]))).toEqual({ uuid: U, sucursal: '08', proveedor: 'PRV01' });
  p.flush(prop);
  m.fixture.detectChanges();
  return m;
}

describe('[PQ.151] el factor como lo escribe la gente', () => {
  it('acepta «24», «24.5» y la coma de miles; lo demás no es un número', () => {
    expect(['24', ' 24.5 ', '1,250', '.5'].map(leerFactor)).toEqual([24, 24.5, 1250, 0.5]);
    expect(['veinte', '1.2.3', '-3', '', '24 cajas'].map(leerFactor)).toEqual([null, null, null, null, null]);
  });
});

describe('[PQ.151] emparejar una factura con sus órdenes', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('abre con la factura, la línea que lo dice y la tira; lo propuesto se confirma tal cual', async () => {
    const { c, el, ver, botonConfirmar, http } = emparejar();
    // ngModel escribe el valor del selector en una microtarea: sin esperarla, el selector todavía dice su marcador.
    await Promise.resolve();
    const t = ver();
    expect(t).toMatch(/A-1234/);
    expect(t).toMatch(/Contra las órdenes abiertas de PROVEEDOR DE PRUEBA \(PRV01\) en /);
    const selectores = [...el.querySelectorAll('p-select')].map((s) => (s.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(selectores[0]).toMatch(/^OC 0000234 · r1 · A PRODUCTO A · faltan 8 CJA/);
    expect(selectores[1]).toBe('Sin renglón: no va contra ninguna orden');
    expect(t).toMatch(/1 de 2 conceptos cuadra con su orden; 1 queda fuera de la orden: revísalos antes de confirmar\./);
    expect(t).toMatch(/La Suite no guarda el PDF/);
    expect(c.kpis().map((k) => [k.label, k.value])).toEqual([['Cuadran con su orden', 1], ['Ligados con diferencia', 0], ['Fuera de la orden', 1]]);
    expect(el.querySelector('app-freshness-pill')).not.toBeNull();
    expect(botonConfirmar().disabled).toBe(false);
    // Lo que queda por surtir: el renglón 1 pierde las 5 cajas de esta factura; el 2 queda igual.
    expect(c.porSurtir().map((s) => [s.k, s.esta, s.queda])).toEqual([[K1, 5, 3], [K2, 0, 20]]);
    expect(c.hasUnsavedChanges()).toBe(false);
    http.verify();
  });

  it('⭐ ligar a mano: el factor se pregunta en la fila al elegir el renglón, se evalúa sin guardar y Confirmar espera', () => {
    const { c, el, ver, evaluaciones, botonConfirmar } = emparejar();
    c.elegir(2, K2);
    ver();
    expect(el.querySelectorAll('.ae-factor-in')).toHaveLength(1);           // sin esperar al servidor
    expect(ver()).toMatch(/¿Cuántas PZA trae cada PIEZA\?/);
    expect(botonConfirmar().disabled).toBe(true);
    vi.advanceTimersByTime(300);
    const [e1] = evaluaciones();
    expect(e1.request.body).toEqual({ uuid: U, sucursal: '08', supplier_code: 'PRV01', lines: [
      { concepto: 1, oc_line: R1, kepler_factor: null }, { concepto: 2, oc_line: R2, kepler_factor: null }] });
    e1.flush({ lines: [{ ...CUADRA_1, linked_by: 'propuesta' }], passes_alone: false,
      errors: [{ concepto: 2, kind: 'pide_factor', message: 'Concepto 2: lo aprendido de su código no lo lleva solo al producto B; di cuántas unidades de Kepler trae cada unidad facturada.' }] } satisfies EvaluacionAvisoEntrega);
    const t = ver();
    expect(t).toMatch(/Falta el factor/);
    expect(t).toMatch(/lo aprendido de su código no lo lleva solo al producto B/);   // sin el «Concepto 2:» de prefijo
    expect(t).not.toMatch(/Concepto 2: lo aprendido/);
    expect(c.kpis().find((k) => k.label === 'Por corregir')?.value).toBe(1);
    expect(botonConfirmar().disabled).toBe(true);

    c.escribirFactor(2, '1');
    vi.advanceTimersByTime(300);
    const [e2] = evaluaciones();
    expect(e2.request.body.lines[1]).toEqual({ concepto: 2, oc_line: R2, kepler_factor: 1 });
    e2.flush({ errors: [], passes_alone: false, lines: [{ ...CUADRA_1, linked_by: 'propuesta' }, linea(2, {
      invoiced_quantity: 4, invoiced_unit: 'PIEZA', amount_before_tax: 200, state: 'cuadra', sku: 'B', kepler_factor: 1, oc_line: R2, oc_quantity: 4,
      invoiced_price_before_tax: 50, oc_price_equivalent_before_tax: 50, scale: { side: 'misma', factor: 1 }, comparison: 'igual', pending_before: 20, linked_by: 'persona' })] });
    expect(ver()).toMatch(/Los 2 conceptos cuadran con su orden: puedes confirmar el aviso tal cual\./);
    expect(botonConfirmar().disabled).toBe(false);
    expect(c.hasUnsavedChanges()).toBe(true);
  });

  it('⭐ una fila cambiada dice «Revisando…» hasta que llega SU resultado (no el de la propuesta), y «Sin revisar» si falla', () => {
    const { c, ver, http, botonConfirmar } = emparejar();
    c.elegir(1, K2);                 // de su renglón (CJA, cuadra) a otro producto (PZA)
    ver();
    const f1 = () => c.filas().find((f) => f.concepto === 1)!;
    expect([f1().grupo, c.estadoTexto(f1())]).toEqual(['revisando', 'Revisando…']);
    expect(c.kpis().find((k) => k.label === 'Cuadran con su orden')?.value).toBe(0);    // antes contaba la propuesta: 1
    expect(c.kpis().find((k) => k.label === 'Revisando')?.value).toBe(1);
    expect(c.porSurtir().find((s) => s.k === K2)?.esta).toBeNull();                      // no le resta 5 a un renglón que no le toca
    vi.advanceTimersByTime(300);
    http.match((r) => r.url.endsWith('/evaluar'))[0].flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    expect(c.estadoTexto(f1())).toBe('Sin revisar: la revisión falló');
    ver();
    expect(botonConfirmar().disabled).toBe(true);
  });

  it('volver a lo propuesto borra el error de una revisión anterior (no queda «Reintentar» con Confirmar habilitado)', () => {
    const { c, ver, http, botonConfirmar } = emparejar();
    c.elegir(2, K2);
    vi.advanceTimersByTime(300);
    http.match((r) => r.url.endsWith('/evaluar'))[0].flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    expect(ver()).toMatch(/El servidor falló al revisar lo que cambiaste/);
    c.elegir(2, '');
    expect(ver()).not.toMatch(/El servidor falló al revisar/);
    expect(botonConfirmar().disabled).toBe(false);
  });

  it('⭐ teclear el factor no rehace la fila: el campo sigue siendo el mismo (sin rowTrackBy perdía el cursor)', () => {
    const { c, el, ver } = emparejar();
    c.elegir(2, K2);
    ver();
    const campo = el.querySelector('.ae-factor-in') as HTMLInputElement;
    c.escribirFactor(2, '2');
    ver();
    expect(campo.isConnected).toBe(true);
    expect(el.querySelector('.ae-factor-in')).toBe(campo);
  });

  it('un factor que no es número no viaja al servidor: se marca en su fila', () => {
    const { c, ver, evaluaciones, botonConfirmar } = emparejar();
    c.elegir(2, K2);
    c.escribirFactor(2, 'veinte');
    vi.advanceTimersByTime(300);
    expect(evaluaciones()).toHaveLength(0);
    expect(ver()).toMatch(/Escribe el factor con número, por ejemplo 24\./);
    expect(botonConfirmar().disabled).toBe(true);
  });

  it('volver a lo propuesto no evalúa nada: lo propuesto ya es lo que daría confirmar', () => {
    const { c, evaluaciones, botonConfirmar, ver } = emparejar();
    c.elegir(2, K2);
    c.elegir(2, '');
    vi.advanceTimersByTime(300);
    expect(evaluaciones()).toHaveLength(0);
    ver();
    expect(botonConfirmar().disabled).toBe(false);
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('confirmar manda lo decidido UNA vez (doble clic) y lleva al aviso; ya no pregunta al salir', () => {
    const { c, http, botonConfirmar, navegar, ver } = emparejar();
    c.elegir(1, '');   // quitar la liga que propuso la Suite
    vi.advanceTimersByTime(300);
    http.match((r) => r.url.endsWith('/evaluar'))[0].flush({ errors: [], passes_alone: false, lines: [
      { ...linea(1), state: 'sin_oc', sku: 'A', linked_by: 'persona' }, { ...NUEVO_2, linked_by: 'propuesta' }] });
    expect(ver()).toMatch(/Fuera de la orden: lo dejaste fuera/);
    botonConfirmar().click();
    botonConfirmar().click();
    const posts = http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega'));
    expect(posts).toHaveLength(1);
    expect(posts[0].request.body.lines).toEqual([{ concepto: 1, oc_line: null, kepler_factor: null }, { concepto: 2, oc_line: null, kepler_factor: null }]);
    posts[0].flush({ id: 'aviso-9' });
    expect(navegar).toHaveBeenCalledWith(['/compras/avisos-entrega', 'aviso-9'], { replaceUrl: true, queryParams: { nuevo: 1, oc: '0000234' } });
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('confirmar llamado dos veces seguidas, sin el botón de por medio (Enter repetido), manda uno', () => {
    const { c, http } = emparejar();
    c.confirmar();
    c.confirmar();
    expect(http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega'))).toHaveLength(1);
  });

  it('si el servidor rechaza al confirmar, se dice por qué y se puede volver a intentar', () => {
    const { http, botonConfirmar, ver } = emparejar();
    botonConfirmar().click();
    http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega'))[0]
      .flush({ message: 'Otra persona acaba de confirmar un aviso con esta factura: vuelve a abrirla.' }, { status: 409, statusText: 'Conflict' });
    expect(ver()).toMatch(/Otra persona acaba de confirmar un aviso con esta factura/);
    expect(botonConfirmar().disabled).toBe(false);
  });

  it('una factura ya emparejada no se vuelve a emparejar: lleva a su aviso', () => {
    const { el, ver, http } = emparejar(PROP({ live_notice_id: 'aviso-1', notes: ['Esta factura ya tiene un aviso confirmado: para cambiarlo, cancélalo primero.'] }));
    expect(ver()).toMatch(/Esta factura ya está emparejada\. Ver su aviso/);
    expect(el.querySelector('p-table')).toBeNull();
    expect([...el.querySelectorAll('button')].some((b) => /Confirmar aviso/.test(b.textContent ?? ''))).toBe(false);
    http.verify();
  });

  it('si la propuesta falla, se dice por qué (no se pinta una factura vacía)', () => {
    const m = montar({ q: { uuid: U, sucursal: '08', proveedor: 'PRV01' } });
    m.http.match((r) => r.url.endsWith('/propuesta'))[0].flush({ message: 'El SAT tiene esa factura cancelada.' }, { status: 400, statusText: 'Bad Request' });
    expect(m.ver()).toMatch(/No se pudo abrir la factura.*El SAT tiene esa factura cancelada\./);
  });

  it('sin la factura o la sucursal en la dirección, ni siquiera pregunta: dice de dónde se abre', () => {
    const m = montar({ q: { uuid: U } });
    expect(m.http.match(() => true)).toHaveLength(0);
    expect(m.ver()).toMatch(/Abre la factura desde el detalle de su orden/);
  });
});

describe('[PQ.151] un aviso ya confirmado', () => {
  const AVISO = (o: Partial<AvisoEntrega> = {}): AvisoEntrega => ({
    id: 'aviso-1', sucursal: '08', supplier_code: 'PRV01', status: 'confirmado', invoice: PROP().invoice,
    lines: [{ ...CUADRA_1, linked_by: 'propuesta', oc_name: 'PRODUCTO A', oc_unit: 'CJA' },
      linea(2, { invoiced_quantity: 4, invoiced_unit: 'PIEZA', amount_before_tax: 200, state: 'cuadra', sku: 'B', kepler_factor: 1, oc_line: R2, oc_quantity: 4,
        invoiced_price_before_tax: 50, oc_price_equivalent_before_tax: 50, scale: { side: 'misma', factor: 1 }, comparison: 'igual', pending_before: 20,
        linked_by: 'persona', oc_name: 'PRODUCTO B', oc_unit: 'PZA' })],
    passes_alone: true, created_by: 'compras1', created_at: '2026-11-29T16:00:00.000Z', cancel_reason: null, cancelled_by: null, cancelled_at: null, ...o,
  });

  it('dice quién lo confirmó, cuántos fueron como los propuso la Suite y la unidad de cada renglón de la orden', () => {
    const m = montar({ id: 'aviso-1', q: { nuevo: '1' } });
    m.http.match((r) => r.url.endsWith('/compras/avisos-entrega/aviso-1'))[0].flush(AVISO());
    const t = m.ver();
    expect(t).toMatch(/Aviso confirmado: lo ligado ya está en camino/);
    expect(t).toMatch(/Confirmado por compras1/);
    expect(t).toMatch(/Contra las órdenes del proveedor PRV01 en /);    // sin el nombre de Kepler, la clave una sola vez
    expect(t).not.toMatch(/PRV01\s*\(PRV01\)/);
    expect(m.c.kpis().find((k) => k.label === 'Como los propuso la Suite')).toMatchObject({ value: 1, sub: '1 cambiados a mano' });
    expect(t).toMatch(/5 CJA/);
    expect(t).toMatch(/4 PZA/);
    expect(t).toMatch(/ligado a mano, 1 por PIEZA/);
    expect(m.c.hasUnsavedChanges()).toBe(false);
  });

  it('el XML se pide con su proveedor, y un 404 dice el porqué del servidor aunque llegue como Blob', async () => {
    const m = montar({ id: 'aviso-1' });
    m.http.match((r) => r.url.endsWith('/aviso-1'))[0].flush(AVISO());
    m.ver();
    m.c.bajarXml(AVISO().invoice);
    const [x] = m.http.match((r) => r.url.endsWith(`/compras/avisos-entrega/facturas/${U}/xml`));
    expect([x.request.params.get('sucursal'), x.request.params.get('proveedor')]).toEqual(['08', 'PRV01']);
    x.flush(new Blob([JSON.stringify({ message: 'La Suite tiene esa factura pero no su XML.' })], { type: 'application/json' }), { status: 404, statusText: 'Not Found' });
    await vi.waitFor(() => expect(m.c.errorXml()).toBe('La Suite tiene esa factura pero no su XML.'));
  });

  it('cancelar pide motivo de 10 caracteres (cinco emojis son cinco) y deja el aviso con su motivo', () => {
    const m = montar({ id: 'aviso-1' });
    m.http.match((r) => r.url.endsWith('/aviso-1'))[0].flush(AVISO());
    m.ver();
    m.c.abrirCancelar();
    m.c.motivo.set('👍👍👍👍👍');
    expect(m.c.faltanLetras()).toBe(5);
    m.c.cancelarAviso();
    expect(m.http.match((r) => r.url.endsWith('/cancelar'))).toHaveLength(0);
    m.c.motivo.set('El proveedor no surte esta semana');
    m.c.cancelarAviso();
    const [x] = m.http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega/aviso-1/cancelar'));
    expect(x.request.body).toEqual({ reason: 'El proveedor no surte esta semana' });
    x.flush(AVISO({ status: 'cancelado', cancel_reason: 'El proveedor no surte esta semana', cancelled_by: 'compras1', cancelled_at: '2026-11-30T16:00:00.000Z' }));
    const t = m.ver();
    expect(t).toMatch(/Cancelado por compras1 .*: El proveedor no surte esta semana/);
    expect([...m.el.querySelectorAll('button')].some((b) => /Cancelar el aviso/.test(b.textContent ?? '') && !b.closest('p-dialog'))).toBe(false);
  });
});

describe('[PQ.112.5] N2.3 «Volver» regresa a la lista de la que se entró', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const volver = (el: HTMLElement) => [...el.querySelectorAll<HTMLAnchorElement>('a.ae-link')].find((a) => /Volver/.test(a.textContent ?? ''))!;

  it('sin «from», como antes: a las órdenes abiertas, con la sucursal y la OC', () => {
    const { el } = emparejar();
    expect(volver(el).textContent?.trim()).toBe('Volver a las órdenes');
    expect(volver(el).getAttribute('href')).toBe('/compras/oc-abiertas?suc=08&q=0000234');
  });

  it('desde «Por registrar», regresa ahí con la sucursal que tenía filtrada (no la del destino)', () => {
    const { el, http } = montar({ q: { uuid: U, sucursal: '08', proveedor: 'PRV01', from: 'vale-entrada', from_branch: '01' } });
    http.match((r) => r.url.endsWith('/compras/avisos-entrega/propuesta'))[0].flush(PROP());
    expect(volver(el).textContent?.trim()).toBe('Volver a Por registrar');
    expect(volver(el).getAttribute('href')).toBe('/compras/vale-entrada?sucursal=01');
  });

  it('desde «Toda la red», regresa a toda la red (la sucursal vacía viaja vacía)', () => {
    const { el, http } = montar({ q: { uuid: U, sucursal: '08', from: 'vale-entrada', from_branch: '' } });
    http.match((r) => r.url.endsWith('/compras/avisos-entrega/propuesta'))[0].flush(PROP());
    expect(volver(el).getAttribute('href')).toBe('/compras/vale-entrada?sucursal=');
  });

  it('un aviso abierto desde «Confirmadas» regresa a Confirmadas', () => {
    const { el } = montar({ id: 'aviso-1', q: { from: 'vale-confirmadas', from_branch: '01' } });
    expect(volver(el).textContent?.trim()).toBe('Volver a Confirmadas');
    expect(volver(el).getAttribute('href')).toBe('/compras/vale-entrada/confirmadas?sucursal=01');
  });

  it('al confirmar, el aviso recién creado sigue sabiendo a qué lista volver', () => {
    const { c, http, navegar } = montar({ q: { uuid: U, sucursal: '08', proveedor: 'PRV01', from: 'vale-entrada', from_branch: '01' } });
    http.match((r) => r.url.endsWith('/compras/avisos-entrega/propuesta'))[0].flush(PROP({ lines: [CUADRA_1], passes_alone: true }));
    c.confirmar();
    http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega'))[0].flush({ id: 'aviso-9' });
    expect(navegar).toHaveBeenCalledWith(['/compras/avisos-entrega', 'aviso-9'],
      { replaceUrl: true, queryParams: { nuevo: 1, oc: null, from: 'vale-entrada', from_branch: '01' } });
  });
});
