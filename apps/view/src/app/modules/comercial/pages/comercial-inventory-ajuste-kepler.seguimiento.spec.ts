import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { AjusteLote, AjusteResumen } from '@megadulces/contracts';
import { ComercialInventoryAjusteKeplerComponent } from './comercial-inventory-ajuste-kepler.component';

/**
 * `[ICR.SEG.7]` Las rectificaciones de Prevención salen a Kepler por la MISMA pantalla del ajuste: su propio bloque,
 * con «Kepler al recontar» y «Recuento» (no «Foto del corte»), y los mismos pasos. Valores contados a mano.
 */
const lote = (o: Partial<AjusteLote>): AjusteLote => ({
  id: 'b1', seccion: 'seguimiento', documento: 'N-A-30', documento_nombre: 'Entrada por ajuste', estado: 'generado',
  fecha_documento: '2026-12-11', huella: 'h1', renglones: 1, cantidad_total: 3, importe_sin_iva: 30, renglones_sin_costo: 0,
  kepler_folio: null, contraajuste_de: null, difiere_del_calculo: false,
  detalle: [{ renglon: 1, product_id: 'p', sku: '10001', nombre: 'Paleta', unidad: 'PZA', caso: 'sobrante', foto: 45, contado: 48,
    libro_al_generar: null, fuente_cantidad: 'recuento_menos_kepler_al_recontar', cantidad: 3, costo_unitario: 10,
    costo_fuente: 'x', costo_veredicto: null, importe_sin_iva: 30 }],
  ...o,
} as unknown as AjusteLote);
const resumen = (seg: AjusteLote[] | undefined, cierre: AjusteLote[] = []): AjusteResumen => ({
  folio: 'INV-T', kepler_code: '02', tipo: 'full', estado_folio: 'reconciled', es_prueba: false, terminado: cierre.every((l) => l.estado === 'acusado'),
  falta: [], fecha_documento: '2026-12-08', fecha_corte_fuente: 'freeze', neto_sin_iva: 0, bruto: { entradas_sin_iva: 0, salidas_sin_iva: 0 },
  renglones_sin_costo: 0, lotes: cierre, seguimiento: seg, bloqueos: [], se_resuelve_capturando: [], documentos_candidatos: [], declarado: [],
  escritor: { puede_escribir: false, motivos: ['apagado'] }, fuente_del_ajuste: 'adjustment_qty',
} as unknown as AjusteResumen);

function montar(r: AjusteResumen) {
  TestBed.configureTestingModule({
    imports: [ComercialInventoryAjusteKeplerComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'c1' })) } }],
  });
  const f = TestBed.createComponent(ComercialInventoryAjusteKeplerComponent);
  const http = TestBed.inject(HttpTestingController);
  f.detectChanges();
  http.expectOne((q) => q.url.endsWith('/counts/c1/ajuste-kepler')).flush(r);
  f.detectChanges();
  return { f, http, el: f.nativeElement as HTMLElement };
}

describe('[ICR.SEG.7] las rectificaciones en la pantalla del ajuste', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('sin rectificaciones no aparece el bloque', () => {
    const { el } = montar(resumen(undefined, [lote({ seccion: 'folio', estado: 'acusado', kepler_folio: 'K1' })]));
    expect(el.textContent).not.toContain('Rectificaciones de Prevención');
  });

  it('con una, su bloque dice cuántas y su detalle habla de Kepler al recontar y del recuento', () => {
    const { el, f } = montar(resumen([lote({})], [lote({ seccion: 'folio', estado: 'acusado', kepler_folio: 'K1', huella: 'h0', id: 'b0' })]));
    expect(el.querySelector('#aj-docs-seguimiento')?.textContent).toBe('Rectificaciones de Prevención (1)');
    expect(el.textContent).toContain('Rectificación de Prevención');
    const toggles = el.querySelectorAll<HTMLButtonElement>('button[aria-label^="Ver renglones de"]');
    expect(toggles.length).toBe(2);
    toggles[1].click(); f.detectChanges();
    expect(el.textContent).toContain('Kepler al recontar, en su unidad');
    expect(el.textContent).toContain('Recuento, en su unidad');
    expect(el.textContent).toContain('3 PZA');
  });

  it('el cierre ya acusado deja como principal el Descargar de la rectificación, y un clic manda UN exportar', () => {
    const { el, http, f } = montar(resumen([lote({})], [lote({ seccion: 'folio', estado: 'acusado', kepler_folio: 'K1', huella: 'h0', id: 'b0' })]));
    const btn = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Descargar'))!;
    expect(btn).toBeTruthy();
    expect(f.componentInstance.lotePrimario()).toBe('h1');
    btn.click(); btn.click();
    const reqs = http.match((q) => q.url.endsWith('/ajuste-kepler/lotes/b1/exportar'));
    expect(reqs.length).toBe(1);
    expect(reqs[0].request.body).toEqual({ copia: false });
  });

  it('el principal sigue siendo del cierre mientras el cierre tenga pasos pendientes', () => {
    const { f } = montar(resumen([lote({})], [lote({ seccion: 'folio', estado: 'exportado', huella: 'h0', id: 'b0' })]));
    expect(f.componentInstance.lotePrimario()).toBe('h0');
  });
});
