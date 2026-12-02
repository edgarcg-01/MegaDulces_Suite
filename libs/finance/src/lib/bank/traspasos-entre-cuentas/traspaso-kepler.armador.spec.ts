import { asientoCuadra } from '../../contpaqi/poliza-egreso';
import {
  armarTraspasoKepler, comentarioDelTraspaso, escrituraDeTraspasoEncendida, marcaDeTraspaso, referenciaDelTraspaso,
  type DatosTraspasoKepler,
} from './traspaso-kepler.armador';

/**
 * `[CB.94]` El armador del `N-A-26`. Puro.
 * ⭐ CONTROL: el traspaso de la captura de Kepler (Santander 1604 → 2169, $530,000, 19-nov) sale con la forma medida en
 * el `N-A-26` 0001324: fecha del banco en `c9` y `c18`, `TE191126`, el importe en `c16` y `c42`, las dos claves, y una
 * póliza E de dos renglones en la `102` que suma lo mismo al cargo y al abono.
 * ⛔ El beneficiario es de mentira (el repo es público): en la escritura real sale de la plantilla de Kepler.
 */
const base = (extra: Partial<DatosTraspasoKepler> = {}, traspaso: Partial<DatosTraspasoKepler['traspaso']> = {}): DatosTraspasoKepler => ({
  sucursal: '00',
  traspaso: {
    clave: 'renglon-salida|renglon-entrada', fecha: '2026-11-19', importe: 530000, estado: 'falta_en_kepler',
    evidencias: ['entrada_nombra_cuenta', 'llave_compartida'],
    origen: { cuenta_id: 'a', etiqueta: '1604', clave_kepler: '1604', renglon_id: 'renglon-salida', concepto: null, hora: null },
    destino: { cuenta_id: 'b', etiqueta: '2169', clave_kepler: '2169', renglon_id: 'renglon-entrada', concepto: null, hora: null },
    ...traspaso,
  },
  capturadaEn: { fecha: '2026-12-01', hora: '10:15' },
  plantilla: { beneficiario: 'BENEFICIARIO DE PRUEBA' },
  ...extra,
});

describe('armador del N-A-26 (CB.94)', () => {
  it('CONTROL: la forma del N-A-26 real, con lo que pone la Suite', () => {
    const r = armarTraspasoKepler(base());
    if (!r.ok) throw new Error(r.motivos.join(' · '));
    expect(r.plan.kdm1).toEqual({
      c9: '2026-11-19', c18: '2026-11-19', c11: 'TE191126', c16: 530000, c42: 530000,
      c24: 'TRASPASO ENTRE CTAS SUITE CTA+RASTREO', c45: '1604', c47: '2169', c48: 'SUITE', c26: marcaDeTraspaso('renglon-salida|renglon-entrada'),
      c31: 'Tra', c43: 'N', c67: 'SUITE', c68: '2026-12-01', c69: '10:15',
    });
    expect(r.plan.poliza.tipo).toBe('E');
    expect(r.plan.poliza.fecha).toBe('2026-11-19');
    expect(r.plan.poliza.renglones.map((x) => [x['c10'], x['c3'], x['c4'], x['c5'], x['c7'], x['c14'], x['c23']])).toEqual([
      [1, '102', 'A', 530000, 'TE191126', '00', '0'], [2, '102', 'C', 530000, 'TE191126', '00', '0'],
    ]);
    expect(r.plan.acumulados).toEqual({ anio: 2026, mes: 11, cuentas: [{ cuenta: '102', cargo: 530000, abono: 530000 }] });
  });

  it('la póliza cuadra: cargo = abono, a centavos', () => {
    const r = armarTraspasoKepler(base({}, { importe: 45000.1 }));
    if (!r.ok) throw new Error('no armó');
    const asiento = {
      tipo_poliza: 2, fecha: r.plan.poliza.fecha, concepto: '', total: 45000.1,
      movimientos: r.plan.poliza.renglones.map((x) => ({ cuenta: String(x['c3']), abono: x['c4'] === 'A', importe: Number(x['c5']), concepto: '', seg_negocio: 0 })),
    };
    expect(asientoCuadra(asiento as never)).toBe(true);
  });

  it('⛔ fail-closed: cada motivo por sí solo detiene el armado', () => {
    const motivos = (d: DatosTraspasoKepler) => { const r = armarTraspasoKepler(d); return r.ok ? [] : r.motivos; };
    expect(motivos(base({ sucursal: '02' }))).toHaveLength(1);
    expect(motivos(base({}, { estado: 'en_kepler' }))).toHaveLength(1);
    expect(motivos(base({}, { estado: 'kepler_con_otra_cuenta' }))).toHaveLength(1);
    expect(motivos(base({}, { estado: 'por_confirmar' }))).toHaveLength(1);
    expect(motivos(base({}, { destino: { ...base().traspaso.destino, clave_kepler: null } }))).toHaveLength(1);
    expect(motivos(base({}, { destino: { ...base().traspaso.destino, clave_kepler: '1604' } }))).toHaveLength(1);
    expect(motivos(base({}, { importe: 0 }))).toHaveLength(1);
    expect(motivos(base({}, { fecha: '2026-12-02' }))).toHaveLength(1);
    expect(motivos(base({}, { fecha: '2025-12-30' }))).toHaveLength(1);
    expect(motivos(base({ capturadaEn: { fecha: '2026-12-01', hora: '10' } }))).toHaveLength(1);
    expect(motivos(base({ plantilla: { beneficiario: '  ' } }))).toHaveLength(1);
  });

  it('un «por confirmar» que una persona confirmó sí se arma', () => {
    expect(armarTraspasoKepler(base({ confirmadoPor: 'usuario-1' }, { estado: 'por_confirmar' })).ok).toBe(true);
  });

  it('la marca es determinista, distinta por par y con la forma SUITE TR-XXXXXXXX', () => {
    expect(marcaDeTraspaso('x|y')).toBe(marcaDeTraspaso('x|y'));
    expect(marcaDeTraspaso('x|y')).not.toBe(marcaDeTraspaso('x|z'));
    expect(marcaDeTraspaso('x|y')).toMatch(/^SUITE TR-[0-9A-F]{8}$/);
  });

  it('la referencia como la teclea Tesorería y el comentario acotado a la columna', () => {
    expect(referenciaDelTraspaso('2026-05-07')).toBe('TE070526');
    expect(comentarioDelTraspaso(['marcado_por_tesoreria', 'salida_nombra_cuenta', 'entrada_nombra_cuenta'])).toBe('TRASPASO ENTRE CTAS SUITE TES+CTA');
    expect(comentarioDelTraspaso([])).toBe('TRASPASO ENTRE CTAS SUITE');
    expect(comentarioDelTraspaso(['llave_compartida'], 19)).toBe('TRASPASO ENTRE CTAS');
  });

  it('el nombre del renglón de la póliza se acota a 40 (el ancho de kdc2AAMM.c6)', () => {
    const r = armarTraspasoKepler(base({ plantilla: { beneficiario: 'X'.repeat(60) } }));
    if (!r.ok) throw new Error('no armó');
    expect(String(r.plan.poliza.renglones[0]['c6'])).toHaveLength(40);
  });

  it('el candado: sólo «encendida», exacta', () => {
    expect(escrituraDeTraspasoEncendida({})).toBe(false);
    expect(escrituraDeTraspasoEncendida({ KEPLER_TRASPASO_ESCRITURA: 'si' })).toBe(false);
    expect(escrituraDeTraspasoEncendida({ KEPLER_TRASPASO_ESCRITURA: ' encendida ' })).toBe(true);
  });
});
