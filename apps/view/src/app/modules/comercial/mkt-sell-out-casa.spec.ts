import { Route } from '@angular/router';
import { routes } from '../../app.routes';

/**
 * `[MKT.69]` El sell-out en la casa de MKT es la MISMA pantalla que la de Comercial (no una copia), con guard,
 * y Comercial conserva la suya. Se prueba contra el árbol REAL de `app.routes.ts`.
 */
const hijo = (padre: string, path: string): Route | undefined =>
  routes.find((r) => r.path === padre)?.children?.find((c) => c.path === path);
const pantalla = (r: Route | undefined) => (String(r?.loadComponent ?? '').match(/pages\/([a-z-]+)\.component/) ?? [])[1] ?? null;

describe('[MKT.69] sell-out en /mkt', () => {
  const mkt = hijo('mkt', 'sell-out');
  const comercial = hijo('comercial', 'sell-out');

  it('/mkt/sell-out existe, con guard, y se declara de la casa MKT', () => {
    expect(mkt).toBeTruthy();
    expect(mkt?.canActivate?.length).toBe(1);
    expect(mkt?.data?.['casa']).toBe('mkt');
  });

  it('monta la MISMA pantalla que /comercial/sell-out (un solo código)', () => {
    expect(pantalla(mkt)).toBe('comercial-sell-out');
    expect(pantalla(mkt)).toBe(pantalla(comercial));
  });

  it('Comercial conserva su sell-out, sin la marca de MKT', () => {
    expect(comercial?.canActivate?.length).toBe(1);
    expect(comercial?.data?.['casa']).toBeUndefined();
  });
});
