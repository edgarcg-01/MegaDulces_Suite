import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { AjusteLote, AjusteResumen } from '@megadulces/contracts';
import { ComercialInventoryAjusteKeplerComponent } from './comercial-inventory-ajuste-kepler.component';

/**
 * `[ICR.8E.34]` La pantalla del ajuste con sus tres documentos: cada uno con su nombre, el orden dicho, lo que espera a
 * Prevención aparte del neto, y un solo botón principal. Importes inventados, redondos.
 */
const lote = (o: Partial<AjusteLote>): AjusteLote => ({
  id: 'b1', seccion: 'folio', documento: 'N-D-30', documento_nombre: 'Salida inventario físico', estado: 'generado',
  fecha_documento: '2026-12-02', huella: 'h1', renglones: 1, cantidad_total: 10, importe_sin_iva: 100, renglones_sin_costo: 0,
  kepler_folio: null, contraajuste_de: null, difiere_del_calculo: false,
  detalle: [{ renglon: 1, product_id: 'p', sku: '10001', nombre: 'Paleta', unidad: 'PZA', caso: 'salida_total', foto: 10, contado: null,
    libro_al_generar: null, fuente_cantidad: 'foto', cantidad: 10, costo_unitario: 10, costo_fuente: 'x', costo_veredicto: null, importe_sin_iva: 100 }],
  ...o,
} as unknown as AjusteLote);
const resumen = (o: Partial<AjusteResumen>): AjusteResumen => ({
  folio: 'INV-T', kepler_code: '02', tipo: 'full', estado_folio: 'reconciled', es_prueba: false, terminado: false, falta: ['x'],
  fecha_documento: '2026-12-02', fecha_corte_fuente: 'cut_at', neto_sin_iva: -10, bruto: { entradas_sin_iva: 60, salidas_sin_iva: 100 },
  renglones_sin_costo: 0, lotes: [], seguimiento: [], complemento: [], complemento_disponible: false, ajuste_inicial: true, bloqueos: [],
  se_resuelve_capturando: [], documentos_candidatos: [], declarado: [], escritor: { puede_escribir: false, motivos: ['apagado'] }, ...o,
} as unknown as AjusteResumen);
const SALIDA = lote({});
const ENTRADA = lote({ id: 'b2', huella: 'h2', documento: 'N-A-30', documento_nombre: 'Entrada Inventario físico', importe_sin_iva: 60 });
const PREV = lote({ id: 'b3', huella: 'h3', seccion: 'prevencion', documento: 'N-A-30', documento_nombre: 'Entrada Inventario físico',
  detalle: [{ ...SALIDA.detalle![0], caso: 'entrada_de_prevencion', foto: -5, contado: 90, cantidad: 95 }] });

function montar(r: AjusteResumen) {
  TestBed.configureTestingModule({
    imports: [ComercialInventoryAjusteKeplerComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'c1' })) } }],
  });
  const f = TestBed.createComponent(ComercialInventoryAjusteKeplerComponent);
  f.detectChanges();
  TestBed.inject(HttpTestingController).expectOne((q) => q.url.endsWith('/counts/c1/ajuste-kepler')).flush(r);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement };
}
const abrir = (el: HTMLElement, f: { detectChanges(): void }, n: number) => {
  el.querySelectorAll<HTMLButtonElement>('button[aria-label^="Ver renglones de"]')[n].click();
  f.detectChanges();
};

describe('[ICR.8E.34] el ajuste en tres documentos', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('nombra la salida y la entrada, dice el orden y cuántos productos esperan a Prevención', () => {
    const { el } = montar(resumen({ forma: 'salida_y_entrada', lotes: [SALIDA, ENTRADA], espera_a_prevencion: { productos: 2, sin_iva: 30 } }));
    expect(el.textContent).toContain('Salida de todo el inventario');
    expect(el.textContent).toContain('Entrada de lo contado');
    expect(el.textContent).toContain('Captúralos en ese orden');
    expect(el.querySelector('.aj-espera')?.textContent).toContain('2 productos salen y esperan a Prevención');
    expect(el.querySelector('app-metric-strip')?.textContent).toContain('Espera a Prevención, sin IVA');
    expect(el.querySelector('app-metric-strip')?.textContent).toContain('sin contar lo que revisa Prevención');
  });

  it('lo que sale no se rotula «no contado»', () => {
    const { el, f } = montar(resumen({ forma: 'salida_y_entrada', lotes: [SALIDA] }));
    abrir(el, f, 0);
    expect(el.querySelector('.aj-renglones')?.textContent).toContain('Sale todo lo del corte');
    expect(el.querySelector('.aj-renglones')?.textContent).not.toContain('no contado');
  });

  it('la entrada de Prevención compara contra lo que quedó en Kepler sin la foto, no contra la foto del corte', () => {
    const { el, f } = montar(resumen({ forma: 'salida_y_entrada', lotes: [{ ...SALIDA, estado: 'acusado' }, { ...ENTRADA, estado: 'acusado' }, PREV] }));
    expect(el.textContent).toContain('Entrada de lo que revisó Prevención');
    expect(el.querySelector('.aj-espera')).toBeNull();
    abrir(el, f, 2);
    expect(el.textContent).toContain('Kepler, ya sin lo que salió, en su unidad');
    expect(el.textContent).not.toContain('Foto del corte, en su unidad');
    expect(f.componentInstance.lotePrimario()).toBe('h3');
  });

  it('un solo botón principal: descargar la salida', () => {
    const { f } = montar(resumen({ forma: 'salida_y_entrada', lotes: [SALIDA, ENTRADA] }));
    expect(f.componentInstance.lotePrimario()).toBe('h1');
  });

  it('⛔ un folio anterior, sin forma, se ve como siempre', () => {
    const { el } = montar(resumen({ lotes: [SALIDA, ENTRADA] }));
    expect(el.textContent).toContain('Del folio');
    expect(el.textContent).not.toContain('Salida de todo el inventario');
    expect(el.textContent).not.toContain('Captúralos en ese orden');
  });
});
