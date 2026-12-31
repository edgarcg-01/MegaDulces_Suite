import { describe, expect, it } from 'vitest';
import type { Route } from '@angular/router';
import { routes } from '../../../../app.routes';
import { MESES_DEL_SELECTOR, mesDeHoy, mesDeParametros, mesesHasta } from './credito-cobros-clientes';
import { FinanzasCreditoCobrosClientesComponent } from './finanzas-credito-cobros-clientes.component';

/**
 * `[CAU.8.6]` Crédito › Cobros de clientes: la pieza de Bancos en su propia ruta del menú de Crédito (versión 5). Aquí se
 * prueba lo que agrega la página: los meses que ofrece, el mes de la dirección y que la ruta exista con su guarda.
 */

describe('[CAU.8.6] los meses del selector', () => {
  it('doce meses, del actual hacia atrás, cruzando el año', () => {
    const m = mesesHasta('2026-02');
    expect(m).toHaveLength(MESES_DEL_SELECTOR);
    expect(m.slice(0, 3).map((x) => x.value)).toEqual(['2026-02', '2026-01', '2025-12']);
    expect(m[m.length - 1].value).toBe('2025-03');
  });

  it('cada mes se nombra con palabras, no con números', () => {
    expect(mesesHasta('2026-12', 1)[0].label).toMatch(/diciembre/i);
    expect(mesesHasta('2026-12', 1)[0].label).toContain('2026');
  });

  it('un mes mal escrito no inventa opciones', () => {
    expect(mesesHasta('12/2026')).toEqual([]);
  });

  it('el mes de hoy es el de la Ciudad de México, no el de UTC', () => {
    // 1 de enero 03:00 UTC = 31 de diciembre 21:00 en la Ciudad de México.
    expect(mesDeHoy(new Date('2027-01-01T03:00:00Z'))).toBe('2026-12');
  });
});

describe('[CAU.8.6] el mes de la dirección', () => {
  const q = (s: string) => new URLSearchParams(s);
  it('toma el de la dirección si el selector lo ofrece', () => {
    expect(mesDeParametros(q('period=2026-10'), '2026-12')).toBe('2026-10');
  });
  it('si no lo ofrece (futuro, muy viejo o mal escrito), el de hoy', () => {
    expect(mesDeParametros(q('period=2027-01'), '2026-12')).toBe('2026-12');
    expect(mesDeParametros(q('period=2024-01'), '2026-12')).toBe('2026-12');
    expect(mesDeParametros(q('period=ayer'), '2026-12')).toBe('2026-12');
    expect(mesDeParametros(q(''), '2026-12')).toBe('2026-12');
  });
});

describe('[CAU.8.6] la ruta', () => {
  const buscar = (rs: readonly Route[], path: string): Route | undefined => {
    for (const r of rs) {
      if (r.path === path) return r;
      const h = r.children ? buscar(r.children, path) : undefined;
      if (h) return h;
    }
    return undefined;
  };

  it('existe en Finanzas, con guarda, y carga la página de Crédito', async () => {
    const r = buscar(routes, 'credito/cobros-clientes');
    expect(r).toBeDefined();
    expect(r?.canActivate?.length).toBe(1);
    expect(await (r?.loadComponent as () => Promise<unknown>)()).toBe(FinanzasCreditoCobrosClientesComponent);
  });
});
