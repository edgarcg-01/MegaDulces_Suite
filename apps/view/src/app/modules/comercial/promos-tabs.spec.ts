import { Permission } from '../../core/constants/permissions';
import { pestanaVisible } from '../../shared/components/page-tabs/pestanas-de-area';
import { PROMOS_TABS } from './promos-tabs';

/**
 * `[MKT.7]` La barra de Promociones MKT debe enseñar lo mismo que dejan entrar los guards de
 * `app.routes.ts` (bloque `mkt`). Los repartos son los MEDIDOS en prod el 2026-11-11.
 *
 * `[MKT.67]` (2026-12-03): Mercadotecnia pidió que de la lista quede sólo el Ranking; «Acuerdos» tiene
 * su propia entrada en el menú lateral. Con una sola pestaña `app-page-tabs` no pinta la lista.
 */
const con = (...ps: Permission[]) => (p: Permission) => ps.includes(p);
const visibles = (tiene: (p: Permission) => boolean) =>
  PROMOS_TABS.filter((t) => pestanaVisible(t, tiene)).map((t) => t.label);

describe('[MKT.7] pestañas de Promociones MKT', () => {
  it('[MKT.67] Mercadotecnia (VER + GESTIONAR) sólo ve el Ranking', () => {
    const marketing = con(
      Permission.COMMERCIAL_PROMOTIONS_VER,
      Permission.COMMERCIAL_ERP_PROMOS_VER,
      Permission.MKT_AGREEMENTS_VER,
      Permission.MKT_AGREEMENTS_GESTIONAR,
    );
    expect(visibles(marketing)).toEqual(['Ranking']);
  });

  it('[MKT.67] la lista tiene UNA pestaña: la barra no se pinta (page-tabs pide más de una)', () => {
    expect(PROMOS_TABS.map((t) => t.route)).toEqual(['/mkt/ranking']);
  });

  it('[MKT.67] «Acuerdos» ya no está en la lista (vive en el menú lateral)', () => {
    expect(PROMOS_TABS.some((t) => t.route === '/mkt/acuerdos')).toBe(false);
  });

  it('sólo GESTIONAR acuerdos: ve el Ranking (su guard lo acepta)', () => {
    expect(visibles(con(Permission.MKT_AGREEMENTS_GESTIONAR))).toEqual(['Ranking']);
  });

  it('[MKT.11] la plaza que sólo sube evidencia NO ve el ranking (es de Mercadotecnia)', () => {
    expect(visibles(con(Permission.MKT_AGREEMENT_EVIDENCE_SUBIR))).toEqual([]);
  });

  it('[MKT.57] «Promociones» (motor de la Suite, 0 filas) ya no sale en la barra, ni con su permiso', () => {
    expect(visibles(con(Permission.COMMERCIAL_PROMOTIONS_VER))).toEqual([]);
    expect(PROMOS_TABS.some((t) => t.route === '/mkt/promotions')).toBe(false);
  });

  it('sin permisos no ve ninguna', () => {
    expect(visibles(con())).toEqual([]);
  });
});
