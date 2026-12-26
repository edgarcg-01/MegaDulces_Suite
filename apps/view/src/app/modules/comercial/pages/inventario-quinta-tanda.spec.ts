import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { InventoryOfflineService } from '../../../core/services/inventory-offline.service';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
import { BuscadorDeProductoConteoComponent } from '../components/buscador-de-producto-conteo.component';
import { ComercialService } from '../comercial.service';
import { ComercialInventoryTreceComponent } from './comercial-inventory-trece.component';

/** `[ICR.FL]` Quinta tanda (2026-12-24): lo que se vio en las capturas de prod de la cuarta. */
describe('[ICR.FL.C15] la hoja «Buscar producto» no dice que no encontró lo que está mostrando', () => {
  const texto = async (productos: unknown[]) => {
    TestBed.configureTestingModule({ imports: [BuscadorDeProductoConteoComponent], providers: [
      { provide: ComercialService, useValue: { buscarProductosDelFolio: (_f: string, q: string) => of({ q, aisle_id: null, modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null }) } },
      { provide: InventoryOfflineService, useValue: { online: signal(true) } },
      { provide: OfflineDatabaseService, useValue: { inventoryCatalog: { where: () => ({ equals: () => ({ toArray: () => Promise.resolve([]) }) }) } } },
    ] });
    const f = TestBed.createComponent(BuscadorDeProductoConteoComponent);
    for (const [k, v] of Object.entries({ folioId: 'f', textoInicial: 'mazap', puedeSinNombre: false })) f.componentRef.setInput(k, v);
    f.detectChanges();
    await new Promise((r) => setTimeout(r, 300));
    f.detectChanges();
    return ((f.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  };
  const MAZAPAN = { product_id: 'm', nombre: 'Mazapán de cacahuate 30P', marca: 'D', sku: '020404', barcode: '750', presentaciones: [], en_este_anaquel: false, por: 'nombre' };

  it('con resultados pregunta «¿No es ninguno?»', async () => {
    const t = await texto([MAZAPAN]);
    expect(t).toContain('Mazapán de cacahuate 30P');
    expect(t).not.toContain('No encontré');
    expect(t).toContain('¿No es ninguno? Escanea su código de barras');
  });
  it('sin resultados sí lo dice', async () => {
    expect(await texto([])).toContain('No encontré «mazap». Escanea su código de barras');
  });
});

it('[ICR.FL.S12] los productos que pasan a Prevención van alineados a la izquierda (gana sobre la regla general de la lista)', () => {
  TestBed.configureTestingModule({ imports: [ComercialInventoryTreceComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'x' }), queryParamMap: convertToParamMap({}) } } },
    { provide: AuthService, useValue: { user: signal({ sub: 'u', username: 'u', permissions: {} }) } }] });
  const f = TestBed.createComponent(ComercialInventoryTreceComponent);
  const raiz = f.nativeElement as HTMLElement;
  document.body.appendChild(raiz);
  f.detectChanges();
  // Los estilos del componente ya están en la página: se prueba el resultado de la cascada, no el texto de la regla.
  const attr = [...raiz.querySelectorAll('*')].flatMap((e) => e.getAttributeNames()).find((n) => n.startsWith('_ngcontent')) ?? '';
  const caja = document.createElement('div');
  caja.innerHTML = '<ul class="t13-lista"><li class="t13-prev-mot"><div class="t13-prev-abierto"><ul class="t13-prev-prods"><li><b>Paleta</b></li></ul></div></li></ul>';
  caja.querySelectorAll('*').forEach((e) => { if (attr) e.setAttribute(attr, ''); });
  raiz.appendChild(caja);
  const s = getComputedStyle(caja.querySelector('.t13-prev-prods li') as HTMLElement);
  expect(attr).not.toBe('');
  expect([s.flexDirection, s.alignItems]).toEqual(['column', 'flex-start']);
  raiz.remove();
});
