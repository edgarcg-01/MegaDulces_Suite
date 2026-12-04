import { describe, expect, it } from 'vitest';
import type { CuentaDuplicada } from '@megadulces/contracts';
import { escaparHtml, planDeUnificar } from './unificar-cuentas';

const cuenta = (id: string, extra: Partial<CuentaDuplicada> = {}): CuentaDuplicada => ({
  id, username: id, nombre: 'Jorge Ruiz', role_name: 'sin_acceso', status: 'invited', last_login_at: null,
  position_name: null, warehouse_code: null, relojes: [], ...extra,
});
const reloj = (enrollment_id: string, site_code = 'cedis', person_code = '214') =>
  ({ enrollment_id, site_code, site_name: 'CEDIS', person_code, ultima_checada: null });

describe('[AU.42] plan de unificar cuentas', () => {
  it('primero pasa TODOS los relojes de la cuenta que se va y después la suspende', () => {
    const p = planDeUnificar([cuenta('queda'), cuenta('va', { relojes: [reloj('e1'), reloj('e2', 'ph', '7')] })], 'queda', true);
    expect(p.bloqueos).toEqual([]);
    expect(p.pasos.map((s) => s.tipo)).toEqual(['pasar_reloj', 'pasar_reloj', 'suspender']);
  });

  it('nunca toca la cuenta que se queda', () => {
    const p = planDeUnificar([cuenta('queda', { relojes: [reloj('e9')] }), cuenta('va')], 'queda', true);
    expect(p.pasos).toEqual([{ tipo: 'suspender', user_id: 'va', username: 'va' }]);
  });

  it('sin reloj, sólo suspende', () => {
    const p = planDeUnificar([cuenta('queda'), cuenta('va')], 'queda', false);
    expect(p.pasos).toEqual([{ tipo: 'suspender', user_id: 'va', username: 'va' }]);
  });

  it('con reloj y SIN permiso de relojes no hace nada (no se suspende a medias)', () => {
    const p = planDeUnificar([cuenta('queda'), cuenta('va', { relojes: [reloj('e1')] })], 'queda', false);
    expect(p.pasos).toEqual([]);
    expect(p.bloqueos[0]).toMatch(/administrar relojes/);
  });

  it('un superadmin no se suspende desde aquí', () => {
    const p = planDeUnificar([cuenta('queda'), cuenta('va', { role_name: 'superadmin' })], 'queda', true);
    expect(p.pasos).toEqual([]);
    expect(p.bloqueos[0]).toMatch(/superadmin/);
  });

  it('tu propia cuenta no se suspende desde aquí', () => {
    const p = planDeUnificar([cuenta('queda'), cuenta('yo')], 'queda', true, 'yo');
    expect(p.pasos).toEqual([]);
    expect(p.bloqueos[0]).toMatch(/propia cuenta/);
  });

  it('el mensaje escapa lo que viene de la base', () => {
    expect(escaparHtml('<img src=x onerror=alert(1)> & "a"')).toBe('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;a&quot;');
    expect(escaparHtml(null)).toBe('');
  });

  it('una cuenta que no es del grupo no ejecuta nada', () => {
    expect(planDeUnificar([cuenta('a'), cuenta('b')], 'zzz', true).pasos).toEqual([]);
  });
});
