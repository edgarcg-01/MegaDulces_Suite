import { consultaDelTope, motivoDelTope, parametrosDelTope } from './kepler-solicitud-gasto-sink.adapter';

/**
 * `[CB.62.29]` — **El tope del día cuenta el carril que lo configuró.**
 *
 * Dos carriles escriben solicitudes `X-A-15` con la misma marca `SUITE SG-<8 hex>`: los vales de PGP y las
 * comisiones de terminal de CB.62. El contador del tope las sumaba todas, así que el tope de un carril lo
 * consumía el otro **sin que nada lo dijera**.
 *
 * *Cifra (prod, 2026-12-04): `comisiones_terminal.tope_dia = 1` y entre 2 y 21 solicitudes `SUITE SG-` ya
 * escritas hoy en cada una de las 8 sucursales ⇒ los 22 días de comisiones listos quedaban frenados y el
 * automatismo publicaba «0 de 16 escritos» cada minuto, un día entero.*
 *
 * ⛔ El default **no cambia**: PGP sigue contando todas las de la Suite. Lo que se agrega es un alcance
 * explícito que sólo pide quien tiene su propio renglón de `kepler_push_switch`.
 */
describe('[CB.62.29] el tope del día, por carril', () => {
  describe('consultaDelTope', () => {
    it('sin alcance (PGP, el default) cuenta TODAS las solicitudes de la Suite del día', () => {
      const sql = consultaDelTope(undefined);
      expect(sql).toContain(`btrim(c26) LIKE 'SUITE SG-%'`);
      expect(sql).toContain('c68::date = $2::date');
      expect(sql).not.toContain('c10');
    });

    it(`'suite' es lo mismo que no decir nada: el comportamiento de PGP no cambia`, () => {
      expect(consultaDelTope('suite')).toBe(consultaDelTope(undefined));
    });

    it(`'acreedor' acota el conteo al acreedor del documento`, () => {
      const sql = consultaDelTope('acreedor');
      expect(sql).toContain('btrim(c10) = $3');
      // ⛔ Sigue siendo el MISMO universo de la Suite y del mismo día: acotar no es derogar.
      expect(sql).toContain(`btrim(c26) LIKE 'SUITE SG-%'`);
      expect(sql).toContain('c68::date = $2::date');
    });

    it('⛔ PRUEBA NEGATIVA: los dos SQL no son iguales — si lo fueran, el arreglo no haría nada', () => {
      expect(consultaDelTope('acreedor')).not.toBe(consultaDelTope('suite'));
    });
  });

  describe('parametrosDelTope', () => {
    it('sin alcance van dos parámetros, en el orden del SQL', () => {
      expect(parametrosDelTope(undefined, '08', '2026-12-04', 'GB004')).toEqual(['08', '2026-12-04']);
    });

    it(`con 'acreedor' el tercero es el acreedor: $3 del SQL`, () => {
      expect(parametrosDelTope('acreedor', '08', '2026-12-04', 'GB004')).toEqual(['08', '2026-12-04', 'GB004']);
    });

    it('⛔ PRUEBA NEGATIVA: el número de parámetros casa con los $N del SQL en los dos alcances', () => {
      for (const alcance of [undefined, 'suite', 'acreedor'] as const) {
        const sql = consultaDelTope(alcance);
        const maxN = Math.max(...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
        expect(parametrosDelTope(alcance, '08', '2026-12-04', 'GB004')).toHaveLength(maxN);
      }
    });
  });

  describe('motivoDelTope', () => {
    it('dice QUÉ contó, no sólo que topó: un motivo que miente manda a buscar donde no está', () => {
      expect(motivoDelTope('acreedor', '08', 'GB004', 20, 20)).toContain('acreedor GB004');
      expect(motivoDelTope(undefined, '08', 'GB004', 20, 20)).toContain('solicitudes de la Suite');
      expect(motivoDelTope(undefined, '08', 'GB004', 20, 20)).not.toContain('GB004');
    });

    it('trae las dos cifras: lo hecho y el tope', () => {
      const m = motivoDelTope('acreedor', '01', 'GB001', 3, 20);
      expect(m).toContain('3 de 20');
      expect(m).toContain('servidor 01');
    });
  });
});
