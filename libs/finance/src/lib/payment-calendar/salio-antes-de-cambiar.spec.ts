import type { CierreKeplerPago } from '@megadulces/contracts';
import { SQL_SALIDA_QUE_LO_PAGO, avisoSalidaAmbigua, motivoAunqueSalioValido, motivoParaNoCambiar, salidaAmbigua } from './salio-antes-de-cambiar';

/**
 * `[PGP.199]` Un pago cuyo dinero ya salió no se cancela, ni se marca fallido, ni se reprograma. El caso: CD031 (CEDIS),
 * pago del 9-nov cancelado con el dinero ya fuera; su factura volvió a «por pagar» y se pagó otra vez el 13-nov.
 */
const SALIDA = { fuente: 'el libro del banco', fecha: '2026-11-09', cuenta: 'STDR 2169', importe: 36331.77 };
const cierre = (o: Partial<CierreKeplerPago> = {}): CierreKeplerPago => ({
  estado: 'pagado', desfase_dias: 0, pagado: 36331.77,
  facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 0, sin_medir: 0 },
  pagos: [{ sucursal: '00', doc_prefix: 'XD2601', folio: '0024281', tipo: 'transferencia', fecha: '2026-11-09', aplicado: 36331.77,
    cuenta: '2169', cuenta_nombre: 'SANTANDER 2169', comprobante_id: null, comprobante_estado: null }],
  ...o,
} as CierreKeplerPago);

describe('[PGP.199] ¿ya salió el dinero?', () => {
  it('el banco lo prueba: se niega y dice cuándo, de qué cuenta y cuánto', () => {
    const m = motivoParaNoCambiar('cancelar', SALIDA, null);
    expect(m).toMatch(/^No se puede cancelar: este pago ya salió del banco el 2026-11-09 \(STDR 2169, \$36,331\.77/);
    expect(motivoParaNoCambiar('reprogramar', SALIDA, null)).toMatch(/^No se puede reprogramar/);
    expect(motivoParaNoCambiar('marcar como fallido', SALIDA, null)).toMatch(/^No se puede marcar como fallido/);
  });

  it('Kepler lo prueba (todas sus facturas pagadas con dinero): se niega y nombra el documento', () => {
    expect(motivoParaNoCambiar('cancelar', null, cierre())).toBe('No se puede cancelar: Tesorería ya pagó todas sus facturas en Kepler (XD2601-0024281 del 2026-11-09). El pago se liga solo a ese documento.');
  });

  it('control: sin salida y con Kepler a medias, sin pagar, saldado sólo con notas o sin medir, se deja hacer', () => {
    expect(motivoParaNoCambiar('cancelar', null, null)).toBeNull();
    expect(motivoParaNoCambiar('cancelar', null, cierre({ estado: 'en_parte', facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 1, sin_medir: 0 } }))).toBeNull();
    expect(motivoParaNoCambiar('cancelar', null, cierre({ estado: 'sin_pagar', pagos: [], pagado: 0, facturas: { pagada: 0, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 1, sin_medir: 0 } }))).toBeNull();
    expect(motivoParaNoCambiar('cancelar', null, cierre({ estado: 'saldado_sin_dinero', pagado: 0, facturas: { pagada: 0, saldada_sin_dinero: 1, en_parte: 0, sin_pagar: 0, sin_medir: 0 } }))).toBeNull();
    expect(motivoParaNoCambiar('cancelar', null, cierre({ facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 0, sin_medir: 1 } }))).toBeNull();
  });

  it('seguir aunque salió exige decir por qué (10 letras o más)', () => {
    expect(motivoAunqueSalioValido(undefined)).toBe(false);
    expect(motivoAunqueSalioValido('   es otro ')).toBe(false);
    expect(motivoAunqueSalioValido('la salida del 9 es del pago de CD031 de otra factura')).toBe(true);
  });

  it('la consulta descarta lo devuelto y lo que ya prueba otro pago, y reconoce el pago partido', () => {
    expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/FROM finance\.bank_movements dv/);
    expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/FROM finance\.bank_statement_lines dv/);
    expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/o\.id <> p\.pago AND o\.status <> 'cancelled' AND o\.paid_bank_movement_id = b\.id/);
    expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/z\.n >= 2/);
    expect((SQL_SALIDA_QUE_LO_PAGO.match(/\?/g) ?? []).length).toBe(6);
  });

  /**
   * `[PGP.262]` El caso de Edgar (2026-12-15): dos facturas de ARIZAGA MELGOZA por $6,786.00, una de 8 Esquinas y otra de
   * La Piedad Abastos, bloqueadas las dos por la misma salida del 9-dic. Una salida paga UN pago: si dos se la pelean,
   * no prueba a ninguno.
   */
  describe('[PGP.262] la salida que más de un pago puede reclamar avisa, no frena', () => {
    const ambigua = { ...SALIDA, otros: 1 };

    it('con otro pago que también la puede reclamar, la acción se deja hacer', () => {
      expect(salidaAmbigua(ambigua)).toBe(true);
      expect(motivoParaNoCambiar('reprogramar', ambigua, null)).toBeNull();
      expect(motivoParaNoCambiar('cancelar', ambigua, null)).toBeNull();
      expect(motivoParaNoCambiar('marcar como fallido', { ...SALIDA, otros: 3 }, null)).toBeNull();
    });

    it('⛔ control negativo: la salida que NADIE más se pelea sigue frenando, y la respuesta vieja (sin `otros`) también', () => {
      expect(salidaAmbigua({ ...SALIDA, otros: 0 })).toBe(false);
      expect(salidaAmbigua(SALIDA)).toBe(false);
      expect(salidaAmbigua(null)).toBe(false);
      expect(motivoParaNoCambiar('reprogramar', { ...SALIDA, otros: 0 }, null)).toMatch(/^No se puede reprogramar: este pago ya salió del banco/);
      // Sin la columna (una respuesta de antes de PGP.262) se lee como NO ambigua: el lado que sigue frenando.
      expect(motivoParaNoCambiar('reprogramar', SALIDA, null)).toMatch(/^No se puede reprogramar: este pago ya salió del banco/);
    });

    it('el aviso nombra la salida —fecha, cuenta e importe—, cuántos pagos se la pelean y qué hacer', () => {
      const a = avisoSalidaAmbigua(ambigua)!;
      expect(a).toContain('2026-11-09');
      expect(a).toContain('STDR 2169');
      expect(a).toContain('$36,331.77');
      expect(a).toContain('otro pago pendiente también puede ser');
      expect(a).toContain('Revisa cuál de ellos salió.');
      expect(avisoSalidaAmbigua({ ...SALIDA, otros: 3 })).toContain('otros 3 pagos pendientes también pueden ser');
      // ⛔ Control negativo: sin ambigüedad no hay aviso que mostrar.
      expect(avisoSalidaAmbigua({ ...SALIDA, otros: 0 })).toBeNull();
      expect(avisoSalidaAmbigua(null)).toBeNull();
    });

    it('⛔ el riesgo del pago doble NO se destapa: con la salida ambigua, Kepler sigue frenando', () => {
      expect(motivoParaNoCambiar('cancelar', ambigua, cierre()))
        .toBe('No se puede cancelar: Tesorería ya pagó todas sus facturas en Kepler (XD2601-0024281 del 2026-11-09). El pago se liga solo a ese documento.');
    });

    it('la consulta cuenta los otros pagos en las TRES ramas y prefiere la salida que nadie se pelea', () => {
      expect((SQL_SALIDA_QUE_LO_PAGO.match(/FROM finance\.payment_allocations oa/g) ?? []).length).toBe(3);
      expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/ORDER BY \(x\.otros > 0\), x\.fecha, x\.fuente/);
      expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/x\.otros::int AS otros/);
      expect(SQL_SALIDA_QUE_LO_PAGO).toContain("oa.status = 'pending'");
      expect(SQL_SALIDA_QUE_LO_PAGO).toContain('oa.paid_bank_movement_id IS NULL');
      // ⛔ El fragmento nuevo no trae `?`: la guarda corre con los de knex como parámetros.
      expect((SQL_SALIDA_QUE_LO_PAGO.match(/\?/g) ?? []).length).toBe(6);
    });
  });

  it('[PGP.256] tampoco cuenta la salida que el banco mandó a otra cuenta que el destino del pago (libro, descarga y partes)', () => {
    expect(SQL_SALIDA_QUE_LO_PAGO).toMatch(/\?::text AS destino\)/);
    for (const alias of ['b', 's', 'g']) {
      expect(SQL_SALIDA_QUE_LO_PAGO).toContain(`AND NOT (substring(lower(${alias}.concept) FROM 'cuenta beneficiario:`);
    }
  });
});
