import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import type { PedidoNegociacionDto } from '@megadulces/contracts';
import { PedidoNegociacionPanelComponent } from './pedido-negociacion-panel.component';

/**
 * `[RA-NEG.1]` El panel «Costo y negociación». Los números son los de 70056 La Rosa Mazapán medidos
 * en prod el 2026-10-22; los controles de la calculadora se calcularon a mano antes de escribir esto.
 */
const DTO: PedidoNegociacionDto = {
  product_id: 'p-70056', sku: '70056', unidad_base: 'PAQ', base_por_caja: 16,
  costo: { estandar_base: 78.595625, reposicion_base: 82.68, precio_ficha: 102.94, impuesto_pct: 8, precio_igual_en_todas: true,
    margen_ficha_pct: 21.27, precio_conserva_margen: 108.29, impacto_30d: 17735.76, sucursales_afectadas: ['01', '03', '07', '08'] },
  pagado: { desde: '2025-10-22', hasta: '2026-10-22',
    meses: [{ mes: '2026-01', base: 2400, promedio: 89, min: 84.88, max: 89.3 }, { mes: '2026-10', base: 6320, promedio: 81.7, min: 78.6, max: 82.68 }],
    ultimo: { fecha: '2026-10-21', sucursal: '06', costo_base: 78.595 }, minimo: { fecha: '2026-06-29', sucursal: '06', costo_base: 72.44, base: 1280 },
    total_base: 52368, total_valor: 4455190.69, renglones: 81, renglones_sin_unidad: 0, renglones_atipicos: 0, al_estandar_reciente: [], entradas: [] },
  proveedor: { supplier_id: 's-1', nombre: 'DISTRIBUIDORA DE LA ROSA SA DE CV', compras_12m: 81143559.22, recepciones_12m: 618,
    descuento_pago_12m: 3131340.22, descuento_notas_12m: 2092748.91, descuento_pct: 6.44, pronto_pago: null,
    plazo_dias: 20, plazo_base: 'factura', plazo_kepler: [{ dias: 19, recepciones: 388 }, { dias: 21, recepciones: 230 }], tiempo_entrega_dias: null,
    reclamos: { del_proveedor: 0, en_la_base: 0 } },
  generado_at: '2026-10-22T12:00:00Z',
};

function montar(d: PedidoNegociacionDto = DTO, cajas = 82, links = { costos: true, descuentos: true, proveedores: true }) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [PedidoNegociacionPanelComponent], providers: [provideZonelessChangeDetection(), provideRouter([])] });
  const f = TestBed.createComponent(PedidoNegociacionPanelComponent);
  f.componentRef.setInput('d', d);
  f.componentRef.setInput('cajas', cajas);
  f.componentRef.setInput('links', links);
  f.detectChanges();
  return f;
}
const texto = (f: ReturnType<typeof montar>) => ((f.nativeElement as HTMLElement).textContent || '').replace(/\s+/g, ' ');

describe('[PQ.203] el panel dice de qué proveedor habla', () => {
  it('sin otro proveedor no agrega nada', () => {
    expect(texto(montar())).not.toContain('Lo pagado y las condiciones son de');
  });
  it('al comprarle a otro aclara que las cifras son de la línea, y «sin compras» la nombra', () => {
    const f = montar({ ...DTO, pagado: { ...DTO.pagado, meses: [] } });
    f.componentRef.setInput('compraA', 'AYARI'); f.detectChanges();
    expect(texto(f)).toContain('Lo pagado y las condiciones son de DISTRIBUIDORA DE LA ROSA SA DE CV, no de AYARI.');
    expect(texto(f)).toContain('Sin compras a DISTRIBUIDORA DE LA ROSA SA DE CV en 12 meses');
  });
});
