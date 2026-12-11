import type { ContratoCargo } from '@megadulces/contracts';
import {
  aFecha, borradorDe, borradorNuevo, cuerpoDeAlta, cuerpoDeEdicion, deFecha, estaSucio, leerFecha, leerImporte, leerTablaPegada,
  problemasDelBorrador, renglonNuevo, SUCURSALES_ELEGIBLES, textoSinDocumento,
} from './contratos-cargo-vista';

/**
 * `[PGP.214]` Lo que la pantalla de contratos hace sin red: el borrador, qué viaja al guardar, qué impide guardar o
 * confirmar, y la tabla pegada desde Excel. Vectores SINTÉTICOS (el repo es público).
 */
const contrato = (p: Partial<ContratoCargo> = {}): ContratoCargo => ({
  id: 'c1', tipo: 'por_clasificar', estado: 'propuesto', origen: 'historia', acreedor: 'DOMICILIACION PAGO SERVICIO', referencia: null,
  cuenta: { id: 'a1', banco: 'BANCO X', etiqueta: '0001' }, cadencia: 'mensual', dia_desde: 12, dia_hasta: 14, inicio: '2026-06-01', fin: null,
  kepler_acreedor: null, sucursal: null, notas: null, documento: null, evidencia: [],
  renglones: [
    { id: 'r1', concepto: 'otro', descripcion: 'DOMICILIACION PAGO SERVICIO', cabeza_banco: 'DOMICILIACION PAGO SERVICIO', regla_importe: 'fijo', importe_fijo: 1000, cargos_por_periodo: 2, tasa_referencia: null, tasa_puntos: null, base_dias: null, series_key: 's1', orden: 1, tabla: [] },
    { id: 'r2', concepto: 'iva', descripcion: 'IVA', cabeza_banco: 'IVA', regla_importe: 'estimado', importe_fijo: null, cargos_por_periodo: 1, tasa_referencia: null, tasa_puntos: null, base_dias: null, series_key: 's2', orden: 2, tabla: [] },
  ],
  faltan_para_confirmar: [], alta: { por: 'sistema', el: '2026-11-27T12:00:00Z' }, confirmado: null, terminado: null, rechazado: null, ...p,
});

describe('[PGP.214] el borrador de un contrato', () => {
  it('recién abierto no está sucio; cambiar el acreedor sí', () => {
    const o = borradorDe(contrato());
    expect(estaSucio(o, structuredClone(o))).toBe(false);
    expect(estaSucio(o, { ...o, acreedor: 'ARRENDADORA X' })).toBe(true);
  });

  it('⛔ al corregir viaja el encabezado y SÓLO el renglón que cambió (el otro lo deja la API como está)', () => {
    const o = borradorDe(contrato());
    const b = structuredClone(o);
    b.tipo = 'arrendamiento';
    b.renglones[0] = { ...b.renglones[0], concepto: 'renta', importe_fijo: 1100 };
    const cuerpo = cuerpoDeEdicion(o, b);
    expect(cuerpo.tipo).toBe('arrendamiento');
    expect(cuerpo.renglones).toEqual([expect.objectContaining({ id: 'r1', concepto: 'renta', importe_fijo: 1100, cargos_por_periodo: 2 })]);
  });

  it('un concepto nuevo viaja sin id (se agrega; ninguno se borra)', () => {
    const o = borradorDe(contrato());
    const b = { ...structuredClone(o), renglones: [...o.renglones, renglonNuevo({ concepto: 'seguro', descripcion: 'Seguro del equipo', importe_fijo: 50 })] };
    const cuerpo = cuerpoDeEdicion(o, b);
    expect(cuerpo.renglones).toHaveLength(1);
    expect(cuerpo.renglones?.[0]).not.toHaveProperty('id');
  });

  it('sin cambios en los renglones, la llave «renglones» ni viaja', () => {
    const o = borradorDe(contrato());
    expect(cuerpoDeEdicion(o, { ...structuredClone(o), notas: 'x' })).not.toHaveProperty('renglones');
  });

  it('el importe sólo viaja en un fijo, y la tasa sólo en un interés que la trae (los CHECK de la base)', () => {
    const b = borradorNuevo();
    b.renglones = [
      renglonNuevo({ regla_importe: 'estimado', importe_fijo: 999, descripcion: 'Estimado' }),
      renglonNuevo({ concepto: 'capital', tasa_referencia: 'TIIE', base_dias: 360, descripcion: 'Capital' }),
    ];
    const r = cuerpoDeAlta({ ...b, cuenta_id: 'a1', acreedor: 'Banco', dia_desde: 5, dia_hasta: 7 }).renglones;
    expect(r[0].importe_fijo).toBeNull();
    expect(r[1]).toMatchObject({ tasa_referencia: null, base_dias: null });
  });
});

describe('[PGP.214] qué impide guardar o confirmar', () => {
  it('[PGP.258] un alta a mano por clasificar y sin PDF: dice las dos cosas para confirmar, ninguna para guardar', () => {
    const b = borradorDe(contrato({ origen: 'manual' }));
    expect(problemasDelBorrador(b, { paraConfirmar: false, tieneDocumento: false, origen: 'manual' })).toEqual([]);
    const p = problemasDelBorrador({ ...b, tipo: 'arrendamiento' }, { paraConfirmar: true, tieneDocumento: false, origen: 'manual' });
    expect(p.some((t) => /PDF/.test(t))).toBe(true);
    expect(problemasDelBorrador(b, { paraConfirmar: true, tieneDocumento: false, origen: 'manual' }).some((t) => /qué es/.test(t))).toBe(true);
  });

  it('[PGP.258] DCR14: lo que vino de los cargos del banco se confirma sin PDF; sólo le falta decir qué es', () => {
    const b = borradorDe(contrato());
    expect(problemasDelBorrador({ ...b, tipo: 'arrendamiento' }, { paraConfirmar: true, tieneDocumento: false, origen: 'historia' })).toEqual([]);
    expect(problemasDelBorrador({ ...b, tipo: 'credito' }, { paraConfirmar: true, tieneDocumento: false, origen: 'historia' })).toEqual([]);
    expect(problemasDelBorrador(b, { paraConfirmar: true, tieneDocumento: false, origen: 'historia' }).some((t) => /qué es/.test(t))).toBe(true);
  });

  it('[PGP.258] la línea del PDF dice si frena (alta a mano) o si sólo está pendiente (vino del banco)', () => {
    expect(textoSinDocumento('credito', 'manual', 'propuesto')).toMatch(/lo lleva para confirmarse/);
    expect(textoSinDocumento('credito', 'historia', 'propuesto')).toMatch(/Se puede confirmar así/);
    expect(textoSinDocumento('credito', 'historia', 'confirmado')).toBe('Sin PDF. Súbelo cuando lo tengas.');
    expect(textoSinDocumento('cuota_comision', 'manual', 'propuesto')).toMatch(/opcional/);
  });

  it('una cuota de comisión no pide PDF', () => {
    const b = { ...borradorDe(contrato()), tipo: 'cuota_comision' as const };
    expect(problemasDelBorrador(b, { paraConfirmar: true, tieneDocumento: false, origen: 'manual' })).toEqual([]);
  });

  it('el alta pide la cuenta y los días', () => {
    const p = problemasDelBorrador(borradorNuevo(), { paraConfirmar: false, tieneDocumento: false, origen: 'manual', esAlta: true });
    expect(p).toEqual(expect.arrayContaining(['Falta la cuenta de la que cobra el banco.', 'Faltan los días de cobro.']));
  });

  it('el alta prellenada con un cargo del banco: la cuenta, el día, el importe y la cabeza', () => {
    const b = borradorNuevo({ cuenta_id: 'a1', fecha: '2026-11-17', importe: 21291.004, cabeza: 'DOMICILIACION PAGO SERVICIO', concepto: null });
    expect(b).toMatchObject({ cuenta_id: 'a1', dia_desde: 17, dia_hasta: 17, inicio: '2026-11-01' });
    expect(b.renglones[0]).toMatchObject({ descripcion: 'DOMICILIACION PAGO SERVICIO', importe_fijo: 21291 });
  });

  it('el día «hasta» antes del «desde» no se puede guardar', () => {
    const b = { ...borradorDe(contrato()), dia_desde: 20, dia_hasta: 10 };
    expect(problemasDelBorrador(b, { paraConfirmar: false, tieneDocumento: false, origen: 'historia' }).join(' ')).toMatch(/hasta/);
  });

  it('las sucursales se ofrecen por NOMBRE y guardan el código de dos dígitos de Kepler', () => {
    expect(SUCURSALES_ELEGIBLES.every((s) => /^0\d$/.test(s.value) && !/^\d+$/.test(s.label))).toBe(true);
    expect(SUCURSALES_ELEGIBLES.find((s) => s.value === '07')?.label).toBe('Morelia Madero');
  });
});

describe('[PGP.214] la tabla pegada desde Excel (Postel: la forma sí, el significado no)', () => {
  it('tabuladores de Excel, fechas DD/MM/AAAA, $ y comas de miles; el encabezado se ignora', () => {
    const t = 'Fecha\tPago\tSaldo\n06/12/2026\t$97,500.00\t1,170,000.00\n06/01/2027\t97,500\t1,072,500\n';
    expect(leerTablaPegada(t)).toEqual({ errores: [], filas: [
      { fecha: '2026-12-06', importe: 97500, saldo: 1170000 },
      { fecha: '2027-01-06', importe: 97500, saldo: 1072500 },
    ] });
  });

  it('⛔ lo que no se entiende se DICE, con su renglón (no se adivina ni se salta)', () => {
    const r = leerTablaPegada('2026-12-06\t100\n31/02/2027\t100\n2027-03-06\tcien\n2026-12-06\t50');
    expect(r.filas).toHaveLength(1);
    expect(r.errores).toEqual([
      expect.stringMatching(/^Renglón 2: «31\/02\/2027» no es una fecha/),
      expect.stringMatching(/^Renglón 3: el importe «cien»/),
      expect.stringMatching(/^Renglón 4: la fecha 2026-12-06 ya está/),
    ]);
  });

  it('leerFecha y leerImporte: formatos de México, y lo imposible es null', () => {
    expect(leerFecha('6-dic-2026')).toBe('2026-12-06');
    expect(leerFecha('2026-02-30')).toBeNull();
    expect(leerImporte(' $ 1,250.50 ')).toBe(1250.5);
    expect(leerImporte('1.250,50')).toBeNull();
  });

  it('las fechas del calendario de PrimeNG ida y vuelta sin pasar por UTC', () => {
    expect(deFecha(aFecha('2026-11-30'))).toBe('2026-11-30');
    expect(aFecha(null)).toBeNull();
    expect(deFecha(null)).toBeNull();
  });
});
