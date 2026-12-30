import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { EtiquetasService, type PriceChange, type PriceChangesResult } from '../etiquetas.service';
import { AuthService } from '../../../core/services/auth.service';
import { TiendaCambiosPrecioComponent } from './tienda-cambios-precio.component';

type P = [number, number] | null;
const vol = (sku: string, antes: P, ahora: P): PriceChange => ({
  sku, name: `PROD ${sku}`, unidad: 'PZA', precio_anterior: antes?.[1] ?? null, precio_nuevo: ahora?.[1] ?? null,
  delta: antes && ahora ? Math.round((ahora[1] - antes[1]) * 100) / 100 : null, es_baja: false, hora: '10:00:00',
  volumen: { desde_anterior: antes?.[0] ?? null, desde_nuevo: ahora?.[0] ?? null },
});

/** `[CPK.1.7.6]` En la lista de la tienda, un precio por volumen se lee como en la etiqueta: «3+ $9.00». */
describe('[CPK.1.7.6] precio por volumen en «Cambios de precio»', () => {
  let fix: ComponentFixture<TiendaCambiosPrecioComponent>;
  const montar = async (fuente_al: string): Promise<string[]> => {
    const r: PriceChangesResult = {
      items: [vol('1', [3, 10], [5, 9]), vol('2', null, [3, 9]), vol('3', [3, 9], null)], fecha: '2026-10-08', truncado: false, fuente_al,
      ocultos_centavo: 0, productos_del_dia: 3, tope_productos: 300, freshness: null, fichas: [], costo_historial_desde: null, costo_historial_error: false,
    };
    await TestBed.configureTestingModule({
      imports: [TiendaCambiosPrecioComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: EtiquetasService, useValue: { priceChanges: () => of(r), priceChangeBranches: () => of([]) } },
        { provide: AuthService, useValue: { user: () => ({ warehouse_code: '01' }), hasPermission: () => true } }],
    }).compileComponents();
    fix = TestBed.createComponent(TiendaCambiosPrecioComponent);
    fix.componentInstance.fecha.set('2026-10-08');
    fix.detectChanges(); await fix.whenStable(); await new Promise((x) => setTimeout(x, 0)); fix.detectChanges();
    return [...(fix.nativeElement as HTMLElement).querySelectorAll('.cpr-linea')].map((x) => [...x.children].map((c) => (c.textContent ?? '').trim()).join(' '));
  };

  it('dice la cantidad y el precio, antes y después; y si nace o se quita', async () => {
    expect(await montar('2026-10-08')).toEqual(['PZA 3+ $10.00 → 5+ $9.00 -10.0%', 'PZA — → 3+ $9.00 nuevo', 'PZA 3+ $9.00 → — se quita']);
    expect(fix.nativeElement.textContent).not.toContain('no está completa');
  });

  it('⛔ si los demás cambios de ese día no han llegado, la lista dice que está a medias', async () => {
    await montar('2026-10-07');
    expect(fix.nativeElement.textContent).toContain('La lista de ese día no está completa.');
    expect(fix.nativeElement.textContent).not.toContain('Ese día todavía no llegó.');
  });
});
