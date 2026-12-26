import { readFileSync } from 'fs';
import { join } from 'path';
import { esRutaDeConteo } from './pwa-install.service';

/**
 * `[ICR]` (auditoría visual de Edgar, 2-dic) — **«Instalar Mega Dulces» no tapa el conteo.**
 * El aviso global salía encima de la pantalla del contador y del supervisor a media vuelta.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
describe('ICR · el aviso de instalar no sale en las rutas de conteo', () => {
  it('⛔ la pantalla del contador y el detalle de un folio son rutas de conteo', () => {
    for (const u of [
      '/almacen/inventory/count',
      '/almacen/inventory/count/',
      '/almacen/inventory/count?folio=INV-2026-00051',
      '/almacen/inventory/count/rack/abc',
      '/almacen/inventory/recuento',
      '/almacen/inventory/recuento?folio=7b1e0c1e-0000-4000-8000-000000000001',
      '/almacen/inventory/seguimiento',
      '/almacen/inventory/sessions/7b1e0c1e-0000-4000-8000-000000000001/trece',
      '/almacen/inventory/sessions/7b1e0c1e-0000-4000-8000-000000000001',
      '/almacen/inventory/sessions/7b1e0c1e-0000-4000-8000-000000000001#compuerta-del-folio',
    ]) expect(esRutaDeConteo(u), u).toBe(true);
  });

  it('CONTROL: la lista de folios, el reporte, el ajuste y el resto de la app sí lo muestran', () => {
    for (const u of [
      '/almacen/inventory/sessions',
      '/almacen/inventory/sessions/7b1e/indicadores',
      '/almacen/inventory/sessions/7b1e/ajuste',
      '/almacen/inventory/counting-not',
      '/finanzas/caja-general',
      '',
      null,
    ]) expect(esRutaDeConteo(u), String(u)).toBe(false);
  });

  it('el servicio lo consulta en los dos avisos (Android e iOS) y la app lo retira al navegar', () => {
    const svc = readFileSync(join(__dirname, 'pwa-install.service.ts'), 'utf8');
    expect(svc.split('if (esRutaDeConteo(window.location.pathname)) return;').length - 1).toBe(2);
    const app = readFileSync(join(__dirname, '../../app.component.ts'), 'utf8');
    expect(app).toContain('retirarAvisoEnRutaDeConteo(e.urlAfterRedirects)');
  });
});
