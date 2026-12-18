import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';
import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, FacturaGlobalDto, GlobalKeplerDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasFacturaGlobalComponent } from './finanzas-factura-global.component';

/**
 * `[CSU.GL.5]` R5a en la pestaña «Factura global»: imprimir, bajar el XML y ver la factura con la llave de la pestaña (D8,
 * Edgar, 2026-12-17), sólo cuando su XML ya está en la Suite. Folios y cifras inventados.
 */
const RUTA = '/finance/cortes-sucursales/factura-global';
const UUID = '1C170000-0000-4000-8000-000000000314';
const n = (tickets: number, importe: number) => ({ tickets, importe });
const GLOBAL: GlobalKeplerDto = { folio: '0000314', fecha: '2026-12-16', total: 900, capturada: '2026-12-17', hora: '01:06', usuario: '07', uuid: UUID, total_cfdi: 900, con_xml: true };
const dia = (globales: GlobalKeplerDto[]): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-16', estado: 'cuadra', cortes: { cerrados: 2, total: 2 }, vendidos: n(9, 900), deben: n(9, 900), esperan: n(0, 0), fuera: n(0, 0),
  partidos: 0, tomados: n(9, 900), de_mas: n(0, 0), de_menos: n(0, 0), difiere: 0, globales,
});
const XML = '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Serie="04UD0601" Folio="0000314" Total="900.00"/>';

function montar(global: GlobalKeplerDto) {
  TestBed.configureTestingModule({
    imports: [FinanzasFacturaGlobalComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }],
  });
  // Sólo la llave de la pestaña: sin FISCAL_CFDI_VER.
  TestBed.inject(PermissionsService).load({ FINANCE_CORTES_VER: true }, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasFacturaGlobalComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const lista: FacturaGlobalDto = { alcance: { todas: true, sucursales: [] }, periodo: { from: '2026-12-10', to: '2026-12-16' }, dias: [dia([global])] };
  http.expectOne((r) => r.url.endsWith(RUTA)).flush(lista);
  http.expectOne((r) => r.url.endsWith(`${RUTA}/pedidos`)).flush({ sucursales: [], desde: '2026-12-13', pedidos: [] });
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.ponerVista('hist'); fixture.detectChanges();
  c.abrir(c.visibles()[0]);
  const det: DiaFacturaGlobalDetalleDto = { nombre: 'Yurécuaro', dia: lista.dias[0], cajas: [], tickets: [] };
  http.expectOne((r) => r.url.endsWith(`${RUTA}/dia`)).flush(det);
  fixture.detectChanges();
  const toast = fixture.debugElement.injector.get(MessageService);
  const botones = () => [...document.querySelectorAll('.fg-global button')].map((b) => (b.textContent ?? '').trim());
  const boton = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('.fg-global button')].find((b) => (b.textContent ?? '').trim() === t)!;
  return { fixture, http, c, toast, botones, boton, texto: () => (document.body.textContent ?? '').replace(/\s+/g, ' ') };
}

describe('[CSU.GL.5] imprimir y bajar la global desde la pestaña', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('con su XML en la Suite: PDF, XML y ver la factura, con la llave de la pestaña', () => {
    const { botones } = montar(GLOBAL);
    expect(botones()).toEqual(['Descargar PDF', 'Descargar XML', 'Ver factura']);
  });

  it('sin su XML: lo dice y qué hacer, y no ofrece un PDF vacío', () => {
    const { botones, texto } = montar({ ...GLOBAL, con_xml: false });
    expect(botones()).toEqual([]);
    expect(texto()).toContain('Su XML no ha llegado. Imprímela desde Kepler.');
  });

  it('sin folio fiscal no ofrece nada ni repite el aviso', () => {
    const { botones, texto } = montar({ ...GLOBAL, uuid: null, total_cfdi: null, con_xml: false });
    expect(botones()).toEqual([]);
    expect(texto()).not.toContain('Imprímela desde Kepler');
  });

  it('el XML se pide a la ruta de la pestaña y se baja tal cual llegó, con el nombre de su serie y folio; el doble clic no pide dos', async () => {
    const { http, boton, fixture } = montar(GLOBAL);
    const crear = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { nombres.push(this.download); });
    const nombres: string[] = [];
    // Doble clic rápido: el segundo llega antes de que la pantalla se vuelva a pintar (el botón todavía no se ve deshabilitado).
    boton('Descargar XML').click();
    boton('Descargar XML').click();
    fixture.detectChanges();
    // Ya pintada, las dos descargas se deshabilitan mientras se baja; «Ver factura» no baja nada y sigue disponible.
    expect([...document.querySelectorAll<HTMLButtonElement>('.fg-global .fg-acc button')].map((b) => b.disabled)).toEqual([true, true, false]);
    boton('Descargar XML').click();
    const req = http.expectOne((r) => r.url.endsWith(`${RUTA}/${UUID}/xml`));
    // Como archivo: leído como texto, el navegador le quita la marca BOM y lo bajado ya no sería lo guardado.
    expect(req.request.responseType).toBe('blob');
    http.expectNone((r) => r.url.includes('/fiscal/cfdi'));
    const archivo = new Blob(['\uFEFF' + XML], { type: 'application/xml; charset=utf-8' });
    req.flush(archivo);
    await vi.waitFor(() => expect(clic).toHaveBeenCalled());
    expect([crear.mock.calls.length, clic.mock.calls.length, nombres]).toEqual([1, 1, ['04UD0601-0000314.xml']]);
    expect(crear.mock.calls[0][0]).toBe(archivo);
  });

  it('si el servidor dice que no, el aviso es su frase, no el JSON crudo', async () => {
    const { http, boton, toast } = montar(GLOBAL);
    const aviso = vi.spyOn(toast, 'add');
    boton('Descargar PDF').click();
    http.expectOne((r) => r.url.endsWith(`${RUTA}/${UUID}/xml`))
      .flush(new Blob([JSON.stringify({ statusCode: 404, message: 'El XML de esta factura todavía no llega a la Suite.' })], { type: 'application/json' }), { status: 404, statusText: 'Not Found' });
    await vi.waitFor(() => expect(aviso).toHaveBeenCalled());
    expect(aviso).toHaveBeenCalledWith(expect.objectContaining({ summary: 'No se bajó la factura', detail: 'El XML de esta factura todavía no llega a la Suite.' }));
  });

  it('«Ver factura» lee por la ruta de la pestaña, no por el almacén de CFDI', () => {
    const { http, boton, fixture, botones } = montar(GLOBAL);
    boton('Ver factura').click(); fixture.detectChanges();
    http.expectOne((r) => r.url.endsWith(`${RUTA}/${UUID}/xml`));
    http.expectNone((r) => r.url.includes('/fiscal/cfdi'));
    expect(botones()).toContain('Ocultar factura');
  });
});
