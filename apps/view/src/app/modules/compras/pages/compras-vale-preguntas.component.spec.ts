import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import type { PropuestaAvisoEntrega, RenglonDelAviso, RenglonOcDelAviso } from '@megadulces/contracts/http/supplier-delivery-notice';
import { ComprasValePreguntasComponent } from './compras-vale-preguntas.component';

/**
 * `[PQ.112.5]` N2.4 — la factura en preguntas: una duda a la vez, cada respuesta se evalúa SIN guardar y se confirma una sola
 * vez, sólo cuando no quedan dudas. Monta la pantalla entera. Vectores SINTÉTICOS (el repo es público).
 */
const U = '22222222-2222-4222-8222-222222222001';
const oc = (folio: string, renglon: number, sku: string, name: string, o: Partial<RenglonOcDelAviso> = {}): RenglonOcDelAviso => ({
  subtipo: '1', folio, renglon, sku, name, unit: 'CJA', oc_date: '2026-11-20', ordered_quantity: 10,
  price_before_tax: 100, received_quantity: 0, in_transit_quantity: 0, pending_quantity: 8, ...o,
});
const linea = (concepto: number, o: Partial<RenglonDelAviso> = {}): RenglonDelAviso => ({
  concepto, supplier_item_code: `C-${concepto}`, description: 'PALETA FRESA 24P', invoiced_quantity: 5, invoiced_unit: 'CAJA',
  amount_before_tax: 500, discount_before_tax: 0, state: 'sin_equivalencia', sku: null, kepler_factor: null, oc_line: null, oc_quantity: null,
  invoiced_price_before_tax: null, oc_price_equivalent_before_tax: null, scale: null, comparison: null, pending_before: null, ...o,
});
const ligada = (concepto: number, folio: string, renglon: number, sku: string, cantidad: number, falta: number) => linea(concepto, {
  state: cantidad > falta ? 'excede_pendiente' : 'cuadra', sku, kepler_factor: 1, oc_line: { subtipo: '1', folio, renglon }, oc_quantity: cantidad, pending_before: falta,
  invoiced_price_before_tax: 100, oc_price_equivalent_before_tax: 100, scale: { side: 'misma', factor: 1 } as RenglonDelAviso['scale'], comparison: 'igual' });
const OCS = [oc('0000234', 1, 'A', 'CHICLE MENTA'), oc('0000234', 2, 'B', 'PALETA FRESA 24P'), oc('0000234', 3, 'C', 'GOMITA UVA', { unit: 'PZA', price_before_tax: 10 })];
const PROP = (lines: RenglonDelAviso[], o: Partial<PropuestaAvisoEntrega> = {}): PropuestaAvisoEntrega => ({
  sucursal: '08',
  invoice: { cfdi_id: 'c1', uuid: U, serie: 'A', folio: '1234', invoice_date: '2026-11-28', issuer_rfc: 'AAA010101AAA', issuer_name: 'PROVEEDOR DE PRUEBA', total_with_tax: 1160, sat_status: 'desconocido' },
  supplier_code: 'PRV01', supplier_candidates: [{ supplier_code: 'PRV01', name: 'PROVEEDOR DE PRUEBA', has_open_oc: true }], live_notice_id: null,
  oc_lines: OCS, lines, passes_alone: false, notes: [], ...o,
});

/** El reloj del freno del doble clic: cada clic de las pruebas llega con la pausa ya cumplida, salvo que se pida pegado. */
let reloj = 0;
beforeEach(() => { reloj = 0; vi.spyOn(performance, 'now').mockImplementation(() => reloj); });
afterEach(() => vi.restoreAllMocks());

function abrir(prop: PropuestaAvisoEntrega) {
  TestBed.configureTestingModule({
    imports: [ComprasValePreguntasComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({ uuid: U, sucursal: '08', from: 'vale-entrada', from_branch: '08' }) } } }],
  });
  const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ComprasValePreguntasComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne((r) => r.url.endsWith('/compras/avisos-entrega/propuesta')).flush(prop);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const ver = () => { fixture.detectChanges(); return (el.textContent ?? '').replace(/\s+/g, ' '); };
  const boton = (re: RegExp) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => re.test((b.textContent ?? '').replace(/\s+/g, ' ')));
  const clic = (re: RegExp) => { const b = boton(re); if (!b) throw new Error(`sin botón ${re}: ${ver()}`); reloj += 1000; b.click(); return ver(); };
  const evaluaciones = () => http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega/evaluar'));
  const confirmaciones = () => http.match((r) => r.method === 'POST' && r.url.endsWith('/compras/avisos-entrega'));
  return { c: fixture.componentInstance, el, http, ver, boton, clic, evaluaciones, confirmaciones, navegar };
}
const evaluado = (lines: RenglonDelAviso[], errors: unknown[] = []) => ({ lines, errors, passes_alone: false, notes: [] });

describe('[PQ.112.5] la factura en preguntas', () => {
  it('sin dudas abre en el resumen, no evalúa de más y confirma UNA vez aunque se haga doble clic', () => {
    const m = abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 8)]));
    expect(m.ver()).toMatch(/Así queda el vale.*1 producto cuadra con su orden/);
    expect(m.ver()).toMatch(/Entra al vale, sin impuestos\s*\$500\.00/);
    expect(m.evaluaciones()).toHaveLength(0);
    const b = m.boton(/Confirmar vale/)!;
    b.click(); b.click();
    const cs = m.confirmaciones();
    expect(cs).toHaveLength(1);
    expect(cs[0].request.body.lines).toEqual([{ concepto: 1, oc_line: { subtipo: '1', folio: '0000234', renglon: 1 }, kepler_factor: null }]);
    cs[0].flush({ id: 'aviso-9' });
    expect(m.navegar).toHaveBeenCalledWith(['/compras/avisos-entrega', 'aviso-9'], expect.objectContaining({ queryParams: { nuevo: 1, from: 'vale-entrada', from_branch: '08' } }));
    expect(m.c.hasUnsavedChanges()).toBe(false);
  });

  it('producto desconocido: propone el parecido; caja por caja no pregunta el empaque, y lo evaluado puede traer otra duda', () => {
    const m = abrir(PROP([linea(1)]));
    expect(m.ver()).toMatch(/Queda 1 pregunta.*¿Qué producto de tus órdenes es\?/);
    expect(m.boton(/Confirmar vale/)).toBeUndefined();
    m.clic(/PALETA FRESA 24P/);
    const [e] = m.evaluaciones();
    expect(e.request.body.lines[0]).toEqual({ concepto: 1, oc_line: { subtipo: '1', folio: '0000234', renglon: 2 }, kepler_factor: 1 });
    expect(m.ver()).toMatch(/Revisando tus respuestas/);
    expect(m.boton(/Confirmar vale/)).toBeUndefined();
    e.flush(evaluado([ligada(1, '0000234', 2, 'B', 5, 3)]));
    expect(m.ver()).toMatch(/¿Recibes este producto\?.*Facturan más de lo que falta por llegar.*Facturan 5 cajas; faltan 3 cajas/);
    m.clic(/Recibir todo/);
    expect(m.evaluaciones()).toHaveLength(0);
    expect(m.ver()).toMatch(/Así queda el vale/);
    expect(m.boton(/Confirmar vale/)!.disabled).toBe(false);
  });

  it('otra unidad: pregunta cuántas trae, con el número sugerido, y no acepta letras', () => {
    const m = abrir(PROP([linea(1, { description: 'GOMITA UVA', amount_before_tax: 1200 })]));
    expect(m.clic(/GOMITA UVA/)).toMatch(/¿Cuántas piezas trae cada caja\?/);
    expect(m.c.eligiendo()!.factor).toBe('24');
    expect(m.ver()).toMatch(/Son 120 piezas\. Cada pieza sale en \$10\.00; en tu orden, \$10\.00/);
    m.c.elegido.set({ ...m.c.eligiendo()!, factor: 'veinte' });
    m.ver();
    expect(m.boton(/Usar este producto/)!.disabled).toBe(true);
    m.c.usarProducto(m.c.propuesta()!.lines[0], m.c.eligiendo()!);
    expect(m.evaluaciones()).toHaveLength(0);
  });

  it('otra orden espera la mercancía: un clic la cambia, y «Cambiar» en el resumen lo vuelve a preguntar', () => {
    const ocs = [oc('0000100', 1, 'A', 'CHICLE MENTA', { pending_quantity: 0, oc_date: '2026-10-01' }), oc('0000234', 1, 'A', 'CHICLE MENTA')];
    const m = abrir(PROP([ligada(1, '0000100', 1, 'A', 5, 0)], { oc_lines: ocs }));
    expect(m.ver()).toMatch(/¿De cuál orden es\?.*Orden 0000234.*Faltan 8 cajas.*Orden 0000100.*Ya no falta nada/);
    m.clic(/Orden 0000234/);
    const [e] = m.evaluaciones();
    expect(e.request.body.lines[0].oc_line.folio).toBe('0000234');
    e.flush(evaluado([ligada(1, '0000234', 1, 'A', 5, 8)]));
    expect(m.ver()).toMatch(/Así queda el vale/);
    expect(m.c.hasUnsavedChanges()).toBe(true);
    expect(m.clic(/^\s*Cambiar\s*$/)).toMatch(/¿De cuál orden es\?/);
    expect(m.c.hasUnsavedChanges()).toBe(false);
  });

  it('la orden ya llegó completa: lo seguro va primero, y hay que decir que sí para recibir otra vez', () => {
    const m = abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 0), ligada(2, '0000234', 2, 'B', 5, 0)], { oc_lines: OCS.map((o) => ({ ...o, pending_quantity: 0 })) }));
    expect(m.ver()).toMatch(/¿Recibes estos 2 productos\?.*Su orden ya no espera más/);
    expect([...m.el.querySelectorAll('button[data-op] b')].map((b) => b.textContent)).toEqual(['Dejarlos fuera', 'Recibir de todos modos', 'Decidir uno por uno']);
    expect(m.clic(/Decidir uno por uno/)).toMatch(/Quedan 2 preguntas/);
    m.clic(/Dejarlo fuera/);
    const [e] = m.evaluaciones();
    expect(e.request.body.lines.map((l: { oc_line: unknown }) => !!l.oc_line)).toEqual([false, true]);
    e.flush(evaluado([linea(1), ligada(2, '0000234', 2, 'B', 5, 0)]));
    m.ver();
    expect(m.clic(/Recibir de todos modos/)).toMatch(/Así queda el vale/);
    expect(m.evaluaciones()).toHaveLength(0);
  });

  it('el factor que dijo la persona se lleva a la unidad de la otra orden', () => {
    const ocs = [oc('0000300', 1, 'A', 'CHICLE MENTA', { unit: 'PAQ', price_before_tax: 10, pending_quantity: 1, oc_date: '2026-12-01' }), oc('0000234', 1, 'A', 'CHICLE MENTA', { price_before_tax: 120 })];
    const m = abrir(PROP([linea(1, { description: 'CHICLE MENTA', amount_before_tax: 600 })], { oc_lines: ocs }));
    m.clic(/CHICLE MENTA/);
    m.c.usarProducto(m.c.propuesta()!.lines[0], m.c.eligiendo()!);
    m.evaluaciones()[0].flush(evaluado([ligada(1, '0000300', 1, 'A', 60, 1)]));
    expect(m.ver()).toMatch(/Faltan 8 cajas, que son 96 paquetes/);
    m.clic(/Orden 0000234/);
    expect(m.evaluaciones()[0].request.body.lines[0]).toEqual({ concepto: 1, oc_line: { subtipo: '1', folio: '0000234', renglon: 1 }, kepler_factor: 1 });
  });

  it('el segundo clic de un doble clic NO contesta la pregunta siguiente', () => {
    const m = abrir(PROP([linea(1), linea(2)]));
    m.clic(/PALETA FRESA 24P/);
    reloj += 100;
    m.boton(/PALETA FRESA 24P/)!.click();
    m.ver();
    expect(m.c.hechas()).toHaveLength(1);
    m.clic(/PALETA FRESA 24P/);
    expect(m.c.hechas()).toHaveLength(2);
  });

  it('un empaque que no cuadra se vuelve a preguntar; insistir lo deja entrar y el resumen lo dice', () => {
    const m = abrir(PROP([linea(1, { description: 'GOMITA UVA', amount_before_tax: 1200 })]));
    const raro = { ...ligada(1, '0000234', 3, 'C', 5, 8), state: 'otra_escala_ambigua' as const, oc_quantity: null, scale: null, comparison: null };
    m.clic(/GOMITA UVA/);
    m.c.elegido.set({ ...m.c.eligiendo()!, factor: '7' });
    m.ver();
    m.clic(/Usar este producto/);
    m.evaluaciones()[0].flush(evaluado([raro]));
    expect(m.ver()).toMatch(/¿Cuántas piezas trae cada caja\?.*el precio no cuadra con tu orden/);
    expect(m.c.eligiendo()!.factor).toBe('7');
    m.clic(/Usar este producto/);
    expect(m.ver()).toMatch(/Así queda el vale.*1 entra sin medir/);
  });

  it('«Deshacer» con la evaluación en camino no deja pasar la respuesta vieja', () => {
    const m = abrir(PROP([linea(1), linea(2)]));
    m.clic(/PALETA FRESA 24P/);
    const [vieja] = m.evaluaciones();
    m.clic(/Deshacer la anterior/);
    expect(vieja.cancelled).toBe(true);
    expect(m.ver()).toMatch(/Quedan 2 preguntas/);
  });

  it('en el resumen se saca un renglón que nadie preguntó, y uno sin orden se puede elegir', () => {
    const m = abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 8), linea(2, { state: 'sin_oc', sku: 'Z' })]));
    expect(m.clic(/Elegir producto/)).toMatch(/¿Qué producto de tus órdenes es\?/);
    m.clic(/No lo pedimos/);
    m.evaluaciones().forEach((e) => e.flush(evaluado([ligada(1, '0000234', 1, 'A', 5, 8), linea(2)])));
    m.ver();
    m.clic(/Dejar fuera/);
    expect(m.evaluaciones()[0].request.body.lines[0].oc_line).toBeNull();
  });

  it('ya confirmada en otro lado: enseña lo confirmado, no un error', () => {
    const m = abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 8)]));
    m.clic(/Confirmar vale/);
    m.confirmaciones()[0].flush({ message: 'Esta factura ya tiene un aviso confirmado' }, { status: 409, statusText: 'x' });
    m.http.expectOne((r) => r.url.endsWith('/propuesta')).flush(PROP([linea(1)], { live_notice_id: 'aviso-3' }));
    expect(m.ver()).toMatch(/Esta factura ya está confirmada/);
  });

  it('una factura cancelada en el SAT lo dice arriba', () => {
    const p = PROP([linea(1)]);
    expect(abrir({ ...p, invoice: { ...p.invoice, sat_status: 'cancelado' } }).ver()).toMatch(/El SAT dice que esta factura está cancelada/);
  });

  it('muchos productos elegidos se pliegan en una línea', () => {
    const m = abrir(PROP([1, 2, 3, 4].map((c) => linea(c))));
    for (let i = 0; i < 4; i++) { m.clic(/PALETA FRESA 24P/); }
    m.evaluaciones().pop()!.flush(evaluado([1, 2, 3, 4].map((c) => ligada(c, '0000234', 2, 'B', 5, 8))));
    expect(m.ver()).toMatch(/4 productos que elegiste.*PALETA FRESA 24P es PALETA FRESA 24P, de la orden 0000234/);
    expect(m.c.sueltas()).toHaveLength(0);
  });

  it('una orden hecha después de la factura lo dice en el botón y en el resumen; la que ya existía, no', () => {
    const ocs = [oc('0000234', 1, 'A', 'CHICLE MENTA'), oc('0000900', 1, 'B', 'PALETA FRESA 24P', { oc_date: '2026-12-11' })];
    const m = abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 8), linea(2)], { oc_lines: ocs }));
    expect(m.ver()).toContain('Orden 0000900, del 11/12/26 (13 días después de la factura): faltan 8 cajas');
    m.clic(/PALETA FRESA/);
    m.evaluaciones().pop()!.flush(evaluado([ligada(1, '0000234', 1, 'A', 5, 8), ligada(2, '0000900', 1, 'B', 5, 8)]));
    expect(m.ver()).toContain('1 va a una orden hecha después de la factura');
    expect(m.ver()).toContain('2 productos cuadran');
  });
  it('«¿Cuántos paquetes?», no «¿Cuántas paquetes?»', () => {
    const m = abrir(PROP([linea(1)], { oc_lines: [oc('0000234', 1, 'B', 'PALETA FRESA 24P', { unit: 'PAQ', price_before_tax: 10 })] }));
    expect(m.clic(/PALETA FRESA/)).toContain('¿Cuántos paquetes trae cada caja?');
  });
  it('sin órdenes posteriores, el resumen no habla de ellas', () => {
    expect(abrir(PROP([ligada(1, '0000234', 1, 'A', 5, 8)])).ver()).not.toContain('después de la factura');
  });
  it('todo fuera: no se puede confirmar', () => {
    const m = abrir(PROP([linea(1)]));
    m.clic(/No lo pedimos/);
    m.evaluaciones().forEach((e) => e.flush(evaluado([linea(1)])));
    expect(m.ver()).toMatch(/Ningún producto entra/);
    expect(m.boton(/Confirmar vale/)!.disabled).toBe(true);
    m.c.confirmar();
    expect(m.confirmaciones()).toHaveLength(0);
  });

  it('si evaluar falla lo dice, no deja confirmar y se reintenta sin perder la respuesta', () => {
    const m = abrir(PROP([linea(1), ligada(2, '0000234', 1, 'A', 5, 8)]));
    m.clic(/PALETA FRESA 24P/);
    m.evaluaciones()[0].flush('x', { status: 500, statusText: 'x' });
    expect(m.ver()).toMatch(/No se pudieron revisar tus respuestas.*Reintentar/);
    expect(m.boton(/Confirmar vale/)).toBeUndefined();
    m.clic(/Reintentar/);
    const [e] = m.evaluaciones();
    e.flush(evaluado([ligada(1, '0000234', 2, 'B', 5, 8), ligada(2, '0000234', 1, 'A', 5, 8)]));
    m.ver();
    expect(m.boton(/Confirmar vale/)!.disabled).toBe(false);
  });

  it('los números del teclado contestan, menos dentro de un campo', () => {
    const m = abrir(PROP([linea(1)]));
    const campo = document.createElement('input');
    m.el.appendChild(campo);
    campo.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(m.evaluaciones()).toHaveLength(0);
    reloj += 1000;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    expect(m.evaluaciones()).toHaveLength(1);
  });

  it('«Ver la factura» la abre a un lado con la llave de esta pantalla, y mientras los números no contestan', () => {
    const m = abrir(PROP([linea(1)]));
    m.clic(/Ver la factura/);
    TestBed.tick();
    const r = m.http.expectOne((x) => x.urlWithParams.includes(`/compras/avisos-entrega/facturas/${U}/xml`));
    expect(r.request.urlWithParams).toContain('sucursal=08&proveedor=PRV01');
    const uno = () => { reloj += 1000; document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })); return m.evaluaciones().length; };
    expect(uno()).toBe(0);
    m.c.viendo.set(false);
    m.ver();
    expect(uno()).toBe(1);
  });

  it('una factura que ya tiene su vale lleva a él y no pregunta nada', () => {
    const m = abrir(PROP([linea(1)], { live_notice_id: 'aviso-1' }));
    expect(m.ver()).toMatch(/Esta factura ya está confirmada/);
    expect(m.ver()).not.toMatch(/¿Qué producto/);
    expect(m.el.querySelector('a[href*="/compras/avisos-entrega/aviso-1"]')).not.toBeNull();
  });
});
