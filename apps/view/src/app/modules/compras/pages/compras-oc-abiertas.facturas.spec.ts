import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { FacturaDelProveedor, FacturasDelProveedor } from '@megadulces/contracts/http/supplier-delivery-notice';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { ComprasOcAbiertasComponent } from './compras-oc-abiertas.component';

/**
 * `[PQ.151]` En el detalle de una OC abierta, las facturas de su proveedor para emparejarlas (anexo P §4b). Se entra
 * desde la OC porque la factura no dice a qué sucursal va. Monta la pantalla entera (compila la plantilla).
 *
 * Vectores SINTÉTICOS (el repo es público).
 */
const fila = (folio: string, codigo: string | null = 'CA001') => ({
  almacen: '03', folio, fecha_oc: '2026-11-10', proveedor: 'DULCES DE PRUEBA', proveedor_codigo: codigo, estatus: 'N',
  dias: 7, lineas: 2, valor: 10000, prob: 80, seguimiento: null, estado_cadena: null, pendiente_en_erp: true, requisicion: null,
});
const RESP = (rows: unknown[]) => ({ rows, total: rows.length, mostradas: rows.length, truncado: false, total_minimo: false, total_valor: 0, valor_esperado: 0,
  seguimiento_habilitado: true, curva: [], por_clase: {}, por_seguimiento: {} });
const DETALLE = (folio: string) => ({
  orden: { sucursal: '03', folio, fecha: '2026-11-10', vence: null, dias: 7, proveedor: 'DULCES DE PRUEBA', proveedor_rfc: null, condicion_pago: null,
    concepto: null, referencia: null, estatus_kepler: 'N', monto: 10000 },
  recibido: 0, lineas: [], recepciones: [], recepciones_descartadas: { n: 0, monto: 0 }, historia: [],
});
const fac = (uuid: string, o: Partial<FacturaDelProveedor> = {}): FacturaDelProveedor => ({
  uuid, serie: 'A', folio: uuid.slice(-3), invoice_date: '2026-11-28', total_with_tax: 1160, sat_status: 'desconocido', concept_count: 3,
  issuer_rfc: 'AAA010101AAA', issuer_rfc_in_kepler: true, notice: null, applied: null, ...o,
});
const LISTA = (invoices: FacturaDelProveedor[], notes: string[] = []): FacturasDelProveedor =>
  ({ sucursal: '03', supplier_code: 'CA001', window_days: 15, invoices, truncated: false, applied_measured: true, notes });
const U1 = '11111111-1111-4111-8111-111111111001';
const U2 = '11111111-1111-4111-8111-111111111002';
const U3 = '11111111-1111-4111-8111-111111111003';

function montar(llaves: string[], rows: unknown[]) {
  TestBed.configureTestingModule({
    imports: [ComprasOcAbiertasComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: {
        isAdmin: () => false, isSuperadmin: () => false,
        has: (k: string) => llaves.includes(k), hasExplicit: (k: string) => llaves.includes(k),
        hasAny: (...ks: string[]) => ks.some((k) => llaves.includes(k)),
      } }],
  });
  const fixture = TestBed.createComponent(ComprasOcAbiertasComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.match((r) => /open-purchase-orders(\?|$)/.test(r.url)).forEach((r) => r.flush(RESP(rows)));
  http.match(() => true);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const abrir = (folio: string) => {
    c.abrirDetalle(c.filas().find((f) => f.folio === folio)!);
    http.match((r) => r.url.includes(`open-purchase-orders/03/${folio}`)).forEach((r) => r.flush(DETALLE(folio)));
    fixture.detectChanges();
  };
  const facturas = () => http.match((r) => r.url.endsWith('/compras/avisos-entrega/facturas'));
  return { fixture, c, el, http, abrir, facturas };
}
const COMPRAS = [Permission.COMPRAS_PEDIDO_VER];
const texto = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');

describe('[PQ.151] OC abiertas: las facturas del proveedor, desde el detalle de la orden', () => {
  it('sin la llave no se piden ni se muestran (la llave está sin repartir)', () => {
    const { el, abrir, facturas, http } = montar(COMPRAS, [fila('0000101')]);
    abrir('0000101');
    expect(facturas()).toHaveLength(0);
    expect(el.querySelector('app-oc-facturas-proveedor')).toBeNull();
    http.match(() => true);
  });

  it('con la llave: por emparejar con su botón, las emparejadas con su aviso y las aplicadas en una línea', () => {
    const { fixture, el, abrir, facturas, http } = montar([...COMPRAS, Permission.COMPRAS_AVISO_ENTREGA], [fila('0000101')]);
    abrir('0000101');
    const [pedida] = facturas();
    expect(pedida.request.params.get('sucursal')).toBe('03');
    expect(pedida.request.params.get('proveedor')).toBe('CA001');
    pedida.flush(LISTA([
      fac(U1),
      fac(U2, { notice: { id: 'aviso-1', sucursal: '03', created_by: 'compras1', created_at: '2026-11-29T10:00:00.000Z' } }),
      fac(U3, { applied: { sucursal: '03', folio: '0000900', date: '2026-11-29' } }),
    ]));
    http.match(() => true);
    fixture.detectChanges();
    const emparejar = [...el.querySelectorAll<HTMLAnchorElement>('app-oc-facturas-proveedor a')].find((a) => /Emparejar/.test(a.textContent ?? ''))!;
    const url = new URL(emparejar.href);
    expect(url.pathname).toBe('/compras/avisos-entrega/emparejar');
    expect(Object.fromEntries(url.searchParams)).toEqual({ uuid: U1, sucursal: '03', proveedor: 'CA001', oc: '0000101' });
    const ver = [...el.querySelectorAll<HTMLAnchorElement>('app-oc-facturas-proveedor a')].find((a) => /Ver el aviso/.test(a.textContent ?? ''))!;
    expect(new URL(ver.href).pathname).toBe('/compras/avisos-entrega/aviso-1');
    expect(texto(el)).toMatch(/Ya emparejadas \(1\)/);
    expect(texto(el)).toMatch(/1 ya está aplicada en Kepler: no hay nada que emparejar \(A-003\)/);
    // Sólo una factura tiene botón de emparejar: las otras dos no tienen nada que hacer.
    expect([...el.querySelectorAll('app-oc-facturas-proveedor a')].filter((a) => /Emparejar/.test(a.textContent ?? ''))).toHaveLength(1);
  });

  it('la factura emitida con otro RFC que el de Kepler lo dice en su fila (revisión del PR: 33 de 295 de 15 días)', () => {
    const { fixture, el, abrir, facturas, http } = montar([...COMPRAS, Permission.COMPRAS_AVISO_ENTREGA], [fila('0000101')]);
    abrir('0000101');
    facturas()[0].flush(LISTA([fac(U1), fac(U2, { issuer_rfc: 'CCC010101CCC', issuer_rfc_in_kepler: false }), fac(U3, { issuer_rfc_in_kepler: null })]));
    http.match(() => true);
    fixture.detectChanges();
    const avisos = [...el.querySelectorAll('.fp-otro-rfc')].map((x) => texto(x as HTMLElement).trim());
    expect(avisos).toEqual(['emitida con el RFC CCC010101CCC, que no es el de Kepler']);   // ni la de Kepler ni la que no tiene con qué comparar
  });

  it('vacía con su porqué: lo que dijo el servidor, no un «sin datos» mudo', () => {
    const { fixture, el, abrir, facturas, http } = montar([...COMPRAS, Permission.COMPRAS_AVISO_ENTREGA], [fila('0000101')]);
    abrir('0000101');
    facturas()[0].flush(LISTA([], ['Kepler no tiene el RFC del proveedor CA001 y la Suite no lo ha aprendido de sus facturas: no se pueden buscar sus facturas.']));
    http.match(() => true);
    fixture.detectChanges();
    expect(texto(el)).toMatch(/Ninguna factura de este proveedor en 15 días/);
    expect(texto(el)).toMatch(/Kepler no tiene el RFC del proveedor CA001/);
  });

  it('si la consulta falla se dice que no se sabe, con Reintentar (no se pinta como «sin facturas»)', () => {
    const { fixture, el, abrir, facturas, http } = montar([...COMPRAS, Permission.COMPRAS_AVISO_ENTREGA], [fila('0000101')]);
    abrir('0000101');
    facturas()[0].flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    http.match(() => true);
    fixture.detectChanges();
    expect(texto(el)).toMatch(/No se pudieron traer sus facturas/);
    expect(texto(el)).not.toMatch(/Ninguna factura/);
    const reintentar = [...el.querySelectorAll('app-oc-facturas-proveedor button')].find((b) => /Reintentar/.test(b.textContent ?? '')) as HTMLButtonElement;
    reintentar.click();
    expect(facturas()).toHaveLength(1);
    http.match(() => true);
  });

  it('una orden sin la clave del proveedor lo dice y no pregunta nada', () => {
    const { el, abrir, facturas, http } = montar([...COMPRAS, Permission.COMPRAS_AVISO_ENTREGA], [fila('0000101', null)]);
    abrir('0000101');
    expect(facturas()).toHaveLength(0);
    expect(texto(el)).toMatch(/La orden no trae la clave del proveedor/);
    http.match(() => true);
  });
});
