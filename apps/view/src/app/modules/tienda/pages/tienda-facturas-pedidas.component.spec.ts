import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { PedidoFacturaSucursal, PedidosFacturaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import { TiendaFacturasPedidasComponent } from './tienda-facturas-pedidas.component';

/**
 * `[PDV.VAL]` R2 — La bandeja «Facturas pedidas» con la API simulada: qué ve quien factura, en qué orden, y qué manda.
 * La regla del estado y la base las prueban pos-factura-pedidos.*.spec.ts (servidor) y facturas-pedidas.spec.ts.
 */
const URL = '/api/commercial/pos/invoice-requests';
const UUID = '162BBF00-4AFB-4D0B-9457-D7B71307AB62';
const p = (o: Partial<PedidoFacturaSucursal>): PedidoFacturaSucursal => ({
  id: 'id-x', warehouse_code: '04', folio: 'P-000001', fecha: '2026-12-19', total_con_impuestos: 147.5, practica: true,
  rfc: 'AAA010101AA1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
  correo: null, origen_datos: 'capturado', registrar: false, celular: null, pedido_at: '2026-12-19T16:00:00.000Z',
  vence_at: '2099-12-21T05:59:59.000Z', cfdi: null, estado: 'por_facturar', candidatos: [], ...o,
});
const respuesta = (pedidos: PedidoFacturaSucursal[]): PedidosFacturaRespuesta => ({
  pedidos, generated_at: new Date().toISOString(), freshness: { overall: 'fresh', sources: [] } as never,
});

let fx: ComponentFixture<TiendaFacturasPedidasComponent>;
let http: HttpTestingController;
const texto = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const boton = (t: string | RegExp) => [...document.body.querySelectorAll('button')].find((b) => (typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? ''))) as HTMLButtonElement | undefined;
async function pinta() { fx.detectChanges(); await fx.whenStable(); fx.detectChanges(); }

async function abrir(pedidos: PedidoFacturaSucursal[]) {
  TestBed.configureTestingModule({ imports: [TiendaFacturasPedidasComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
  http = TestBed.inject(HttpTestingController);
  fx = TestBed.createComponent(TiendaFacturasPedidasComponent);
  fx.detectChanges();
  http.expectOne(URL).flush(respuesta(pedidos));
  await pinta();
}

afterEach(() => { http?.verify(); TestBed.resetTestingModule(); document.body.innerHTML = ''; });

describe('[PDV.VAL] R2 la bandeja «Facturas pedidas»', () => {
  it('arriba lo que pide algo: el folio que no cuadra antes que lo por facturar; lo resuelto, a un clic con su conteo', async () => {
    await abrir([
      p({ id: 'a', folio: 'P-000010' }),
      p({ id: 'b', folio: 'P-000020', estado: 'no_cuadra', cfdi: { uuid: UUID, capturado_por: 'ANA', capturado_at: '2026-12-19T17:00:00.000Z', testigo: { receptor_rfc: 'BBB010101BB1', total: 147.5, vigente: true } } }),
      p({ id: 'c', folio: 'P-000030', estado: 'facturado' }),
    ]);
    const filas = [...fx.nativeElement.querySelectorAll('tr.fp-fila')].map((tr: HTMLElement) => tr.textContent ?? '');
    expect(filas.map((t) => t.match(/P-0000\d\d/)?.[0])).toEqual(['P-000020', 'P-000010']);
    expect(texto()).toContain('Revisa el folio');
    expect(texto()).toContain('Resueltas en los últimos 7 días (1)');
    expect(texto()).not.toContain('P-000030'); // plegado
    boton(/Resueltas en los últimos 7 días/)!.click();
    await pinta();
    expect(texto()).toContain('P-000030');
  });

  it('«Atender» muestra los datos para Kepler y quién pidió registrarse; «Es ésta» manda ese folio fiscal', async () => {
    await abrir([p({ registrar: true, celular: '3531234567', candidatos: [{ uuid: UUID, total: 147.5, fecha: '2026-12-19T17:00:00.000Z' }] })]);
    boton('Atender')!.click();
    await pinta();
    for (const v of ['AAA010101AA1', 'ABARROTES DE PRUEBA', '601', 'G03', '59000']) expect(texto()).toContain(v);
    expect(texto()).toContain('Pidió guardar sus datos para sus próximas compras · celular 353 123 4567');
    boton('Es ésta')!.click();
    await pinta();
    const r = http.expectOne((q) => q.method === 'POST' && q.url === `${URL}/id-x/cfdi`);
    expect(r.request.body).toEqual({ uuid: UUID });
    r.flush(p({ estado: 'por_confirmar', cfdi: { uuid: UUID, capturado_por: 'ANA', capturado_at: '2026-12-19T17:05:00.000Z', testigo: null } }));
    await pinta();
    expect(texto()).toContain('La factura todavía no llega del SAT; se confirma sola.');
  });

  it('NEGATIVA: si el folio es de otro pedido, se dice y no cambia nada', async () => {
    await abrir([p({})]);
    boton('Atender')!.click();
    await pinta();
    const i = document.body.querySelector<HTMLInputElement>('#fp-folio')!;
    i.value = UUID; i.dispatchEvent(new Event('input'));
    await pinta();
    boton('Dar folio')!.click();
    await pinta();
    http.expectOne((q) => q.method === 'POST').flush({ message: 'Ese folio fiscal ya es de otro pedido: revisa que sea la factura de este ticket.' }, { status: 409, statusText: 'x' });
    await pinta();
    expect(texto()).toContain('Ese folio fiscal ya es de otro pedido');
    expect(texto()).toContain('Por facturar');
  });
});
