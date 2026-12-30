import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ProductPriceFieldPlanDto, ProductPriceServerPlanDto } from '@megadulces/contracts';
import { ComprasVolumenEditorComponent } from '../components/compras-volumen-editor.component';
import { precioQueQuedo, type EscalaTecleada } from '../precio-por-volumen';

/** `[CPK.1.7.7]` Lo que encontró el simulacro del precio por volumen. Datos inventados (repo público). */
const hoy = { rango: '3 en adelante', markup: '5', precio: '2.63' };
@Component({ standalone: true, imports: [ComprasVolumenEditorComponent], template: `<app-compras-volumen-editor [escalas]="escalas()" (escalasChange)="escalas.set($event)" impuestos="con IEPS" />` })
class PadreComponent { readonly escalas = signal<EscalaTecleada[]>([{ unidad: 'PZA', tocada: false, niveles: [{ clave: 0, desde: '3', campo: 'markup', valor: '5', hoy }] }]); }

describe('[CPK.1.7.7] teclear rápido', () => {
  it('⛔ dos campos tecleados sin que la pantalla se redibuje entre ellos: no se pierde el primero', async () => {
    const fix = TestBed.createComponent(PadreComponent);
    fix.detectChanges(); await fix.whenStable();
    const pon = (sel: string, v: string) => { const i = (fix.nativeElement as HTMLElement).querySelector(sel) as HTMLInputElement; i.value = v; i.dispatchEvent(new Event('input')); };
    pon('#cpv-d0', '6'); pon('#cpv-m0', '10');
    expect(fix.componentInstance.escalas()[0].niveles[0]).toMatchObject({ desde: '6', campo: 'markup', valor: '10' });
  });
});

describe('[CPK.1.7.7] el precio que quedó en Kepler', () => {
  const sucursal = (server: string, visto: Partial<Record<string, string>> = {}): ProductPriceServerPlanDto => ({ server, blockers: [], notices: [],
    fields: ([['c4', '5'], ['c5', '999999'], ['c6', '30.0000'], ['c7', '52.00']] as const).map(([field, new_value]) => ({
      server, table: 'kdpv_prod_util', row_key: 'PAQ|0', field, old_value: '1', new_value, observed_value: visto[field] ?? new_value, result: visto[field] ? 'different' : 'equal' }) as ProductPriceFieldPlanDto) });

  it('sin volver a teclear el porcentaje: dice qué precio quedó y qué hacer, una vez aunque sean varias sucursales', () => {
    expect(precioQueQuedo([sucursal('00', { c7: '0' }), sucursal('01', { c7: '0' })]))
      .toBe('En Kepler quedó otro precio: paquete, $0.00 en lugar de $52.00. Vuelve a teclear ahí el porcentaje de cada renglón.');
  });
  it('[control] igual a lo aprobado, o con otro porcentaje, no lo dice', () => {
    expect(precioQueQuedo([sucursal('00')])).toBeNull();
    expect(precioQueQuedo([sucursal('00', { c6: '20', c7: '48.00' })])).toBeNull();
  });
});
