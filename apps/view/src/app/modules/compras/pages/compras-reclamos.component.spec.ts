import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import { PermissionsService } from '../../../core/services/permissions.service';
import * as xlsx from '../../../shared/export/xlsx-export';
import type { ReceivingClaim, ReceivingClaimKpis } from '../receiving-claims.service';
import { ComprasReclamosComponent } from './compras-reclamos.component';

vi.mock('../../../shared/export/xlsx-export', () => ({ exportXlsx: vi.fn().mockResolvedValue(undefined) }));

/** `[PQ.112.19]` La bandeja de Compras: decidir lo que no cuadró al recibir. Monta la pantalla entera. Vectores sintéticos. */
const reclamo = (id: string, o: Partial<ReceivingClaim> = {}): ReceivingClaim => ({
  id, folio: '0007401', source_ref: null, entry_write_id: 'c1', oc_folio: '7400001', counted_by: 'quien_cuenta', closed_by: 'quien_cierra', decision: null, decisions: [],
  kind: 'faltante', status: 'open', sku: id, product_name: `PRODUCTO ${id}`, product_id: null, expected_qty: 72, received_qty: 45, qty_claimed: 27, qty_unit: 'PZA',
  unit_cost: 12.4, amount: 334.8, amount_source: 'con_impuesto', responsible_kind: 'supplier', responsible_code: 'P0009', responsible_label: 'DULCES', supplier_id: 's1',
  supplier_name: 'Dulces del Bajío', responsible_warehouse_id: null, responsible_warehouse_code: null, responsible_warehouse_name: null, warehouse_id: 'w1',
  warehouse_code: '01', warehouse_name: 'X', opened_at: '2026-12-29T12:00:00-06:00', claimed_at: null, claimed_by_username: null, claim_channel: null, resolved_at: null,
  resolved_by_username: null, resolution_note: null, notes: '1 caja y 3 pz (caja de 24)', age_days: 0, ...o,
});
const KPIS: ReceivingClaimKpis = {
  open_count: 3, undecided: 3, open_amount: 669.6, open_amount_net: 0, open_without_amount: 1, oldest_undecided_days: 2, suppliers_open: 1, transfer_open: 0, transfer_without_owner: 0, needs_qty: 0,
};
const TRES = [reclamo('A'), reclamo('B'), reclamo('C', { kind: 'sobrante', expected_qty: 0, received_qty: 5, qty_claimed: 5, amount: null, amount_source: 'sin_dato', notes: null })];

function montar(o: { q?: Record<string, string>; permisos?: boolean; asigna?: boolean; data?: ReceivingClaim[]; total?: number; kpis?: Partial<ReceivingClaimKpis> } = {}) {
  const direccion = new BehaviorSubject(convertToParamMap(o.q ?? {}));
  TestBed.configureTestingModule({
    imports: [ComprasReclamosComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: { has: (p: string) => (o.permisos ?? true) && (o.asigna && p === 'COMMERCIAL_WAREHOUSES_GESTIONAR' || p === 'COMPRAS_COSTO_DECIDIR'), hasAny: () => true, isAdmin: () => false } },
      { provide: ActivatedRoute, useValue: { queryParamMap: direccion, snapshot: { queryParamMap: convertToParamMap(o.q ?? {}), paramMap: convertToParamMap({}) } } }],
  });
  const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ComprasReclamosComponent);
  const http = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  const ver = () => { fixture.detectChanges(); return (el.textContent ?? '').replace(/\s+/g, ' '); };
  const pagina = (data = o.data ?? TRES, total = o.total ?? data.length, page = 1) => ({ data, total, page, pageSize: 200, warehouses: ['01', '08'], kpis: { ...KPIS, ...o.kpis } });
  const pedidas = () => http.match((r) => r.method === 'GET' && r.url.includes('/commercial/receiving/claims'));
  const contestar = (data?: ReceivingClaim[], total?: number) => { for (const r of pedidas()) if (!r.cancelled) r.flush(pagina(data, total)); ver(); };
  ver();
  const c = fixture.componentInstance;
  const abrir = (id: string) => { c.abrir(c.filas().find((f) => f.id === id)!); ver(); };
  const boton = (t: string | RegExp) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => (typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? '')));
  /** El diálogo de confirmar: lo que pregunta, y aceptarlo. */
  const preguntas: Confirmation[] = [];
  vi.spyOn(fixture.debugElement.injector.get(ConfirmationService), 'confirm').mockImplementation(function (this: ConfirmationService, x: Confirmation) { preguntas.push(x); return this; });
  const cerrarlo = (id: string) => http.expectOne((r) => r.method === 'POST' && r.url.endsWith(`/claims/${id}/resolve`));
  const decidir = (id: string) => http.expectOne((r) => r.method === 'POST' && r.url.endsWith(`/claims/${id}/decide`));
  return { fixture, c, el, http, ver, pedidas, contestar, pagina, abrir, boton, decidir, cerrarlo, preguntas, direccion, navegar };
}

describe('Reclamos de recepción', () => {
  it('⭐ al entrar pide sólo lo que falta decidir y dice la diferencia, en piezas y en cajas', () => {
    const t = montar();
    const [r] = t.pedidas();
    expect(r.request.url).toContain('status=open');
    r.flush(t.pagina());
    const texto = t.ver();
    expect(texto).toContain('Faltan 27 pz');
    expect(texto).toContain('1 caja y 3 pz (caja de 24)');
    expect(texto).toContain('Padre Hidalgo');
    expect(texto).toContain('Sobran 5 pz');
    expect(texto).toContain('Sin costo');
    expect(texto).toContain('$669.60');
    expect(texto).toContain('3 reclamos');
  });

  it('⭐ la nota de crédito se guarda y se abre el siguiente, listo para decidir', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    expect(t.boton('Guardar decisión')!.disabled).toBe(true);
    t.c.decision.set('nota_credito'); t.c.nota.set(' pedir el lunes '); t.ver();
    t.boton('Guardar decisión')!.click();
    const p = t.decidir('A');
    expect(p.request.body).toEqual({ decision: 'nota_credito', note: 'pedir el lunes', seen_decision: null });
    p.flush(reclamo('A', { status: 'claimed', decision: 'nota_credito' }));
    t.ver();
    expect(t.c.sel()?.id).toBe('B');
    expect(t.c.decision()).toBeNull();
    expect(t.c.nota()).toBe('');
  });

  it('⛔ dos clics seguidos mandan una sola vez', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.c.decision.set('nota_credito');
    t.c.guardar([t.c.sel()!]); t.c.guardar([t.c.sel()!]);
    t.decidir('A').flush(reclamo('A', { status: 'claimed', decision: 'nota_credito' }));
    t.http.expectNone((r) => r.method === 'POST');
  });

  it('⭐ lo mismo para todo lo que faltó del vale, sin tocar lo que sobró', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.c.decision.set('entrega_pendiente'); t.ver();
    t.boton('Guardar en los 2 que faltaron')!.click();
    t.decidir('A').flush(reclamo('A', { status: 'claimed', decision: 'entrega_pendiente' }));
    t.decidir('B').flush(reclamo('B', { status: 'claimed', decision: 'entrega_pendiente' }));
    t.http.expectNone((r) => r.method === 'POST');
    expect(t.c.sel()?.id).toBe('C');
  });

  it('⛔ si uno falla, se queda abierto en ése y dice cuál: lo que sí entró no se repite', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.c.decision.set('nota_credito');
    t.c.guardar(t.c.hermanos());
    t.decidir('A').flush(reclamo('A', { status: 'claimed', decision: 'nota_credito' }));
    t.decidir('B').flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    const texto = t.ver();
    expect(t.c.sel()?.id).toBe('B');
    expect(texto).toContain('PRODUCTO B: ');
    expect(t.c.decision()).toBe('nota_credito');
    expect(t.c.hermanos().map((x) => x.id)).toEqual(['B']);
  });

  it('⛔ si otra persona ya decidió, se dice y se ve lo que decidió: no se pisa', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.c.decision.set('entrega_pendiente'); t.c.nota.set('llega el lunes');
    t.c.guardar([t.c.sel()!]);
    t.decidir('A').flush({ message: 'Otra persona ya decidió «Nota de crédito». Revisa y decide otra vez.' }, { status: 409, statusText: 'Conflict' });
    // La lista y el panel se vuelven a leer: lo que se ve es lo que decidió la otra persona, con el motivo y sin perder la nota.
    const suyo = reclamo('A', { status: 'claimed', decision: 'nota_credito', claimed_by_username: 'otra' });
    // Como en el servidor: ya decidido, sale de «Falta decidir». Que la lista llegue primero no cierra el panel ni calla el motivo.
    const pedidas = t.pedidas();
    for (const r of pedidas.filter((x) => !x.request.url.endsWith('/claims/A'))) r.flush(t.pagina([TRES[1], TRES[2]]));
    for (const r of pedidas.filter((x) => x.request.url.endsWith('/claims/A'))) r.flush(suyo);
    const texto = t.ver();
    expect(texto).toContain('PRODUCTO A: Otra persona ya decidió «Nota de crédito». Revisa y decide otra vez.');
    expect(texto).toContain('Ya llegó la nota');
    expect([t.c.sel()?.id, t.c.decision(), t.c.nota()]).toEqual(['A', null, 'llega el lunes']);
  });

  it('⛔ la decisión que cierra pregunta antes, y dice cuántos productos: un reclamo cerrado no se reabre', () => {
    const t = montar(); t.contestar(); t.abrir('C');
    expect(t.c.opciones()).toEqual(['devolucion', 'aceptar_sobrante', 'vale_mal']);
    t.c.decision.set('aceptar_sobrante'); t.ver();
    t.boton('Guardar decisión')!.click();
    t.http.expectNone((r) => r.method === 'POST');
    expect(t.preguntas[0].message).toBe('Se cierra el reclamo de PRODUCTO C y ya no se puede cambiar.');
    t.preguntas[0].accept!();
    t.decidir('C').flush(reclamo('C', { status: 'accepted', decision: 'aceptar_sobrante' }));
    t.abrir('A'); t.c.decision.set('vale_mal');
    expect(t.ver()).toContain('El vale se corrige en Kepler');
    t.boton('Guardar en los 2 que faltaron')!.click();
    expect([t.preguntas[1].message, t.preguntas[1].acceptLabel]).toEqual(['Se cierran 2 productos del vale 0007401 y ya no se pueden cambiar.', 'Cerrar los 2']);
  });

  it('⭐ lo decidido se cierra en el mismo panel, con el folio, y no salta a otro', () => {
    const t = montar({ data: [reclamo('A', { status: 'claimed', decision: 'nota_credito', resolution_note: 'pedir el lunes', claimed_at: '2026-12-29T13:00:00-06:00', claimed_by_username: 'gerente' }), reclamo('B')] });
    t.contestar(); t.abrir('A');
    t.boton('Ya llegó la nota')!.click();
    t.http.expectNone((r) => r.method === 'POST');
    const texto = t.ver();
    expect(texto).toContain('Se cierra el reclamo y ya no se puede cambiar.');
    expect(texto).toContain('Folio de la nota de crédito (opcional)');
    t.c.nota.set('NC 881'); t.ver();
    t.boton('Cerrar reclamo')!.click();
    const p = t.cerrarlo('A');
    expect(p.request.body).toEqual({ resolution: 'accepted', note: 'NC 881', seen_decision: 'nota_credito' });
    p.flush(reclamo('A', { status: 'accepted', decision: 'nota_credito' }));
    expect(t.c.sel()).toBeNull();
  });

  it('⛔ cerrar sin nota no manda la de otra decisión como si fuera de ésta', () => {
    const t = montar({ data: [reclamo('A', { status: 'claimed', decision: 'nota_credito', resolution_note: 'pedir el lunes' })] });
    t.contestar(); t.abrir('A');
    t.boton('No se recupera')!.click(); t.ver();
    t.boton('Cerrar reclamo')!.click();
    expect(t.cerrarlo('A').request.body).toEqual({ resolution: 'written_off', note: undefined, seen_decision: 'nota_credito' });
  });

  it('⛔ «fue error de conteo» sin decir qué se contó mal no se manda', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.boton('Fue error de conteo')!.click();
    expect(t.ver()).toContain('Qué se contó mal');
    expect(t.boton('Cerrar reclamo')!.disabled).toBe(true);
    t.c.cerrarReclamo(t.c.sel()!, 'discarded');
    t.http.expectNone((r) => r.method === 'POST');
    // Estaba sin decidir: cerrado éste, sigue el siguiente.
    t.c.nota.set('eran 72'); t.ver();
    t.boton('Cerrar reclamo')!.click();
    t.cerrarlo('A').flush(reclamo('A', { status: 'discarded' }));
    expect(t.c.sel()?.id).toBe('B');
  });

  it('⛔ lo que llegó de más no se «recupera»: ese cierre no se ofrece', () => {
    const t = montar(); t.contestar(); t.abrir('C');
    expect(t.boton('No se recupera')).toBeUndefined();
    expect(t.boton('Fue error de conteo')).toBeDefined();
  });

  it('⭐ a lo ya decidido se le agrega una nota; sin cambio alguno no hay qué guardar', () => {
    const t = montar({ data: [reclamo('A', { status: 'claimed', decision: 'nota_credito' })] });
    t.contestar(); t.abrir('A');
    t.boton('Cambiar decisión')!.click(); t.ver();
    expect(t.boton('Guardar decisión')!.disabled).toBe(true);
    t.c.nota.set('NC 881'); t.ver();
    t.boton('Guardar decisión')!.click();
    expect(t.decidir('A').request.body).toEqual({ decision: 'nota_credito', note: 'NC 881', seen_decision: 'nota_credito' });
  });

  it('⭐ el panel dice quién contó y quién cerró la recepción', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    const texto = t.ver();
    expect(texto).toMatch(/Contó\s*quien_cuenta/);
    expect(texto).toMatch(/Cerró la recepción\s*29\/12\/26 \d\d:00 · quien_cierra/);
  });

  it('⭐ el aviso de una recepción abre ese vale aunque ya esté decidido, y la sucursal la filtra el servidor', () => {
    const t = montar({ q: { search: '0007401', wh: '01' } });
    const [r] = t.pedidas();
    expect(r.request.url).not.toContain('status=');
    expect(r.request.url).toContain('warehouse_code=01');
    expect(r.request.url).toContain('search=0007401');
  });

  it('⛔ el aviso también abre su vale si la bandeja ya estaba en pantalla; la navegación propia no vuelve a pedir', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.direccion.next(convertToParamMap({ search: '0007499', wh: '08' }));
    const [r] = t.pedidas();
    expect(r.request.url).toContain('search=0007499');
    expect(r.request.url).toContain('warehouse_code=08');
    expect(t.c.sel()).toBeNull();
    r.flush(t.pagina());
    t.c.ponerEstado('cerrados');
    expect(t.pedidas()).toHaveLength(1);
    t.direccion.next(convertToParamMap({ status: 'cerrados', search: '0007499', wh: '08' }));
    expect(t.pedidas()).toHaveLength(0);
  });

  it('⭐ más de 200: trae las demás páginas y el total suma todas', () => {
    const t = montar();
    const muchos = (de: number, n: number) => Array.from({ length: n }, (_, i) => reclamo(`P${de + i}`, { amount: 1 }));
    t.pedidas()[0].flush(t.pagina(muchos(0, 200), 230));
    const [p2] = t.pedidas();
    expect(p2.request.url).toContain('page=2');
    p2.flush(t.pagina(muchos(200, 30), 230, 2));
    const texto = t.ver();
    expect(t.pedidas()).toHaveLength(0);
    expect(texto).toContain('230 reclamos');
    expect(texto).toContain('$230.00');
    expect(t.el.querySelectorAll('tbody tr')).toHaveLength(50);
  });

  it('⭐ sin nada por decidir lleva a los abiertos, no dice que no hay nada', () => {
    const t = montar({ data: [], kpis: { undecided: 0, open_count: 2 } }); t.contestar();
    expect(t.ver()).toContain('Nada por decidir');
    t.boton('Ver los 2 abiertos')!.click();
    expect(t.c.estado()).toBe('abiertos');
    t.contestar([]);
    expect(t.ver()).toContain('Ningún reclamo abierto');
    t.c.ponerEstado('cerrados'); t.contestar([]);
    expect(t.ver()).toContain('Ningún reclamo cerrado');
    expect(t.ver()).not.toContain('con estos filtros');
  });

  it('⭐ los traspasos sin sucursal sólo se le dicen a quien la puede asignar', () => {
    const k = { kpis: { transfer_without_owner: 2 } };
    const sin = montar(k); sin.contestar();
    expect(sin.ver()).not.toContain('qué sucursal lo envió');
    TestBed.resetTestingModule();
    const con = montar({ ...k, asigna: true }); con.contestar();
    expect(con.ver()).toContain('2 reclamos de traspaso no dicen qué sucursal lo envió.');
  });

  it('⛔ si la respuesta vieja llega tarde, no pisa el filtro nuevo', () => {
    const t = montar();
    const [vieja] = t.pedidas();
    t.c.ponerEstado('cerrados');
    expect(vieja.cancelled).toBe(true);
    const [nueva] = t.pedidas();
    expect(nueva.request.url).toContain('status=cerrados');
  });

  it('⛔ si no se pudo cargar, no dice cero: dice que no se pudo', () => {
    const t = montar();
    t.pedidas()[0].flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    const texto = t.ver();
    expect(texto).toContain('No se pudo cargar');
    expect(texto).not.toContain('Nada pendiente');
    expect(texto).not.toContain('0 reclamos');
    expect(t.c.cifras().map((x) => x.value)).toEqual(['—', '—']);
  });

  it('⛔ si falla al actualizar, las cifras de antes no se quedan como si fueran de ahora', () => {
    const t = montar(); t.contestar();
    expect(t.c.cifras()[0].value).toBe(3);
    t.c.cargar();
    t.pedidas()[0].flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    expect(t.c.cifras().map((x) => x.value)).toEqual(['—', '—']);
  });

  it('⛔ un permiso que falta se dice como lo que es aquí', () => {
    const t = montar(); t.contestar(); t.abrir('A');
    t.c.decision.set('nota_credito'); t.c.guardar([t.c.sel()!]);
    t.decidir('A').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(t.ver()).toContain('lo que no cuadra lo decide Compras');
  });

  it('⛔ quien sólo ve no encuentra botones que no puede usar', () => {
    const t = montar({ permisos: false }); t.contestar(); t.abrir('A');
    expect(t.ver()).toContain('Faltan 27 pz');
    expect(t.boton('Guardar decisión')).toBeUndefined();
    expect(t.boton('Fue error de conteo')).toBeUndefined();
  });

  it('⭐ el reporte lleva todo lo del filtro, no sólo lo que cabe', async () => {
    const t = montar({ total: 4 }); t.contestar();
    expect(t.ver()).toContain('3 de 4 reclamos');
    const listo = t.c.exportar();
    const [p2] = t.pedidas();
    expect(p2.request.url).toContain('page=2');
    p2.flush(t.pagina([reclamo('D')], 4));
    await listo;
    const [nombre, hojas] = vi.mocked(xlsx.exportXlsx).mock.calls.at(-1)!;
    expect(nombre).toMatch(/^reclamos-de-recepcion-\d{4}-\d{2}-\d{2}$/);
    expect(hojas[0].rows.map((x: { id: string }) => x.id)).toEqual(['A', 'B', 'C', 'D']);
    const col = (h: string) => hojas[0].cols.find((c) => c.header === h)!;
    expect(col('Faltó, con impuestos').get(hojas[0].rows[0])).toBe(334.8);
    expect(col('Faltó, con impuestos').get(hojas[0].rows[2])).toBeNull();
    expect([col('Contó').get(hojas[0].rows[0]), col('Cerró la recepción').get(hojas[0].rows[0]), col('Se cerró').get(hojas[0].rows[0])]).toEqual(['quien_cuenta', 'quien_cierra', null]);
    expect(col('Unidad').get(hojas[0].rows[0])).toBe('pz');
  });
});
