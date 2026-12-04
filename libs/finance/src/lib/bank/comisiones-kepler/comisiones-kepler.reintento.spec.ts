import {
  ESPERAS_COMISION_MIN,
  TOPE_INTENTOS,
  duenoDelDiaDeclarado,
  escaleraSql,
  esperaDelIntento,
  notaDeDiaDeclarado,
} from './comisiones-kepler.reintento';

describe('[CB.62.35] el reintento tiene freno', () => {
  describe('esperaDelIntento', () => {
    it('crece y termina: el último intento de la escalera todavía espera, el siguiente ya no', () => {
      expect(esperaDelIntento(1)).toBe(5);
      expect(esperaDelIntento(2)).toBe(15);
      expect(esperaDelIntento(TOPE_INTENTOS)).toBe(60);
      // ⭐ La prueba que importa: agotada la escalera NO hay siguiente intento.
      expect(esperaDelIntento(TOPE_INTENTOS + 1)).toBeNull();
    });

    it('⛔ el caso medido en prod: 22 y 26 intentos ya NO devuelven una espera', () => {
      expect(esperaDelIntento(22)).toBeNull();
      expect(esperaDelIntento(26)).toBeNull();
    });

    it('un conteo basura no deja al día sin próxima cita: arranca por el primer escalón', () => {
      for (const basura of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(esperaDelIntento(basura)).toBe(ESPERAS_COMISION_MIN[0]);
      }
    });
  });

  describe('escaleraSql', () => {
    it('sale del MISMO arreglo que esperaDelIntento: un escalón por intento, en orden', () => {
      const sql = escaleraSql();
      ESPERAS_COMISION_MIN.forEach((min, i) => expect(sql).toContain(`WHEN ${i + 1} THEN ${min}`));
      expect(sql).toContain('ELSE NULL');
      // Y no inventa escalones de más: el que sigue al tope no está.
      expect(sql).not.toContain(`WHEN ${TOPE_INTENTOS + 1} THEN`);
    });

    it('se puede apuntar a otra columna sin tocar la escalera', () => {
      expect(escaleraSql('d.intentos')).toContain('CASE d.intentos WHEN 1 THEN 5');
    });
  });

  describe('duenoDelDiaDeclarado', () => {
    it('⭐ devuelve dueños DISTINTOS para motivos distintos (si no, no clasificó nada)', () => {
      const motivos = [
        'permission denied for table kdc22610',
        'La sucursal 08 ya alcanzó su tope de 20 día(s) de comisiones hoy',
        'El cargo dice $457.98 y Kepler tiene otro importe: $581.91',
        'La plantilla no trae departamento: no se copia de otra sucursal',
        'La escritura a Kepler de la sucursal 05 está apagada',
        'Falla inesperada: socket hang up',
        'Gasto: La solicitud cambió en Kepler desde que la Suite la revisó (total: el ODS dice $457.98 y Kepler $581.91): se vuelve a revisar con lo nuevo',
      ];
      const duenos = motivos.map(duenoDelDiaDeclarado);
      expect(new Set(duenos).size).toBe(motivos.length);
    });

    it('⛔ NUNCA devuelve Finanzas: con D3 Finanzas observa, no opera', () => {
      const todos = [
        'permission denied for table kdc22610',
        'tope diario alcanzado',
        'el importe no cuadra',
        'la plantilla no trae proyecto',
        'está apagada',
        'cualquier otra cosa que nadie previó',
      ].map(duenoDelDiaDeclarado);
      for (const d of todos) expect(d.toLowerCase()).not.toContain('finanzas');
    });

    it('⭐ los CUATRO motivos que tiene prod hoy quedan todos con dueño, ninguno sin clasificar', () => {
      // Medidos el 2026-12-04 en finance.bank_commission_kepler_days, los 4 días detenidos.
      const deProd = [
        'Gasto: La solicitud cambió en Kepler desde que la Suite la revisó (total: el ODS dice 457.98 y Kepler 581.91): se vuelve a revisar con lo nuevo',
        'Gasto: La solicitud cambió en Kepler desde que la Suite la revisó (fecha: 2026-11-28 → 2026-11-30): se vuelve a revisar con lo nuevo',
        'Gasto: Kepler 05 no le da permiso a la Suite (permiso denegado a la tabla kdc22610): Sistemas aplica ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql',
        'Gasto: El renglón 7 no trae proyecto: complétalo en la solicitud de Kepler · El renglón 7 no trae departamento: complétalo en la solicitud de Kepler',
      ];
      for (const motivo of deProd) expect(duenoDelDiaDeclarado(motivo)).not.toContain('sin clasificar');
    });
    it('lo que no reconoce lo DICE, no lo adivina', () => {
      expect(duenoDelDiaDeclarado('error 42 del universo')).toContain('sin clasificar');
    });

    it('un motivo vacío o ausente no revienta', () => {
      expect(duenoDelDiaDeclarado('')).toContain('sin clasificar');
      expect(duenoDelDiaDeclarado(undefined as unknown as string)).toContain('sin clasificar');
    });
  });

  describe('notaDeDiaDeclarado', () => {
    it('conserva el motivo, dice cuántos intentos y a quién espera', () => {
      const nota = notaDeDiaDeclarado('permission denied for table kdc22610', 6);
      expect(nota).toContain('permission denied for table kdc22610');
      expect(nota).toContain('6 intentos');
      expect(nota).toContain('Sistemas');
      expect(nota).toContain('ya no se reintenta solo');
    });
  });
});
