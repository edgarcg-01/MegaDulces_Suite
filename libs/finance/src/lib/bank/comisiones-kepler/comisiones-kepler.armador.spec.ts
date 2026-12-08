import {
  armarComisionesKepler, bloquesDeTarjeta, cargoDeTarjeta, CENTAVOS_DE_DEPOSITO, cruzarConGastos, cruzarConKepler, depositoDeTarjeta, diaDeVentaDelTexto, gruposPorDiaDeVenta, HOLGURA_DEPOSITO, resolverBloque, revisarBloque, terminalesConocidas,
  type CargoTarjeta, type DepositoKepler, type GrupoComisiones, type PagoKeplerCapturado, type PlantillaComisiones, type RenglonDescarga, type RenglonGastoCapturado,
} from './comisiones-kepler.armador';

/**
 * `[CB.62]` Las comisiones de la terminal en el idioma de Kepler. Los dos controles son casos reales medidos en
 * `kepler_ods`: la venta del 1-oct de Morelia Madero (`07`, gasto `X-A-10 0000063`, capturado a mano el 22-oct)
 * y el lunes 3-nov de BBVA 4885, que Finanzas repartió en los gastos del 30-oct, 31-oct y 2-nov.
 */
const cargo = (id: string, importe: number, tipo: 'comision' | 'iva', o: Partial<CargoTarjeta> = {}): CargoTarjeta => ({
  id, cuenta: '4176', fecha: '2026-10-02', seq: Number(id.replace(/\D/g, '')) || 0, importe, tipo, ...o,
});

// Los 8 cargos del 2-oct en BBVA 4176, terminal 175096833 (Madero), en el orden en que Kepler los pagó.
const MADERO: CargoTarjeta[] = [
  cargo('c1', 22.13, 'comision'), cargo('c2', 3.54, 'iva'), cargo('c3', 40.9, 'comision'), cargo('c4', 6.54, 'iva'),
  cargo('c5', 63.03, 'comision'), cargo('c6', 10.08, 'iva'), cargo('c7', 538.68, 'comision'), cargo('c8', 86.19, 'iva'),
];
const grupo = (o: Partial<GrupoComisiones> = {}): GrupoComisiones => ({ sucursal: '07', diaVenta: '2026-10-01', acreedor: 'GB004', origen: 'deposito', cargos: MADERO, ...o });
const plantilla = (o: Partial<PlantillaComisiones> = {}): PlantillaComisiones => ({
  acreedor: 'GB004', nombre: 'BBVA MEXICO SA', domicilio: ['PASEO DE LA REFORMA 510', 'COL JUAREZ ALCANDIA CUAHUTEMOC', 'CIUDAD DE MEXICO MEXICO'],
  referenciaGasto: 'M.M.', areaGasto: 'FINANZAS', proyecto: '9-04-26-10', departamento: '1-02-32-00', conceptoPago: '012',
  sucursalTexto: 'MADERO', sucursalNombre: 'MORELIA MADERO', cuentaAcreedor: '201', ...o,
});

describe('[CB.62] armarComisionesKepler — lo que Finanzas captura a mano', () => {
  it('Madero, venta del 1-oct: el mismo total, IVA, renglones e IVA proporcional que Kepler', () => {
    const r = armarComisionesKepler(grupo(), plantilla());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // kdm1 del gasto 0000063 y su solicitud 0000067: c14 106.35, c16 771.09.
    expect(r.plan.total).toBe(771.09);
    expect(r.plan.iva).toBe(106.35);
    expect(r.plan.gasto.kdm1).toMatchObject({ c9: '2026-10-01', c10: 'GB004', c14: 106.35, c16: 771.09, c42: 771.09, c31: 'Gas', c36: 'A', c37: 15, c38: 1, c43: 'N', c90: '01', c67: 'SUITE' });
    expect(r.plan.solicitud.kdm1).toMatchObject({ c9: '2026-10-01', c14: 106.35, c16: 771.09, c31: 'Sol', c43: 'F', c24: 'COMISIONES MORELIA MADERO VTA 01/10/2026' });
    // kdm6: un renglón por comisión, en ese orden; el IVA no hace renglón.
    expect(r.plan.gasto.kdm6.map((x) => x.c11)).toEqual([22.13, 40.9, 63.03, 538.68]);
    expect(r.plan.gasto.kdm6[0]).toEqual({ c7: 1, c8: '611-003', c9: 'COMISIONES BANCARIAS POR VENTA', c10: 'C', c11: 22.13, c12: '199', c13: '9-04-26-10', c16: '1-02-32-00' });
    expect(r.plan.solicitud.kdm6).toEqual(r.plan.gasto.kdm6);
    // Un X-D-26 por cargo: los pagos 0000232 (22.13 → c81 3.05, c82 3.0522059682) y 0000233 (IVA 3.54 → 0.49, 0.4882426176).
    expect(r.plan.pagos).toHaveLength(8);
    expect(r.plan.pagos[0].kdm1).toMatchObject({ c9: '2026-10-02', c11: 'COMISIONES', c12: '012', c16: 22.13, c42: 22.13, c45: '4176', c31: 'Tra', c43: 'N', c81: 3.05, c82: 3.0522059682, c48: 'MADERO' });
    expect(r.plan.pagos[1].kdm1).toMatchObject({ c11: 'IVA', c16: 3.54, c81: 0.49, c82: 0.4882426176 });
    expect(r.plan.pagos.reduce((s, p) => s + Math.round(Number(p.kdm1.c16) * 100), 0)).toBe(77109);
  });

  it('Madero: la póliza D del gasto (1275), la E de cada pago (207, 208), su CxP y su aplicación, como en kdc22610/kdxe/kdxf', () => {
    const r = armarComisionesKepler(grupo(), plantilla());
    if (!r.ok) throw new Error(r.motivos.join('; '));
    const pol = r.plan.gasto.poliza;
    expect(pol.tipo).toBe('D');
    expect(pol.fecha).toBe('2026-10-01');
    expect(pol.renglones.map((x) => [x.c10, x.c3, x.c4, x.c5])).toEqual([
      [1, '201', 'A', 771.09], [2, '122-001', 'C', 106.35], [3, '611-003', 'C', 22.13], [4, '611-003', 'C', 40.9], [5, '611-003', 'C', 63.03], [6, '611-003', 'C', 538.68],
    ]);
    expect(pol.renglones[0]).toMatchObject({ c6: 'BBVA MEXICO SA', c7: 'M.M.', c9: 771.09 });
    expect(pol.renglones[2]).toMatchObject({ c6: 'COMISIONES BANCARIAS POR VENTA', c7: 'M.M.', c13: '1-02-32-00', c20: '199', c21: '9-04-26-10' });
    expect(r.plan.gasto.kdxe).toEqual({ c2: 'GB004', c3: 'A', c4: 10, c5: 1, c7: '2026-10-01', c8: 'PESOS', c10: '2026-10-01', c11: 771.09, c13: 106.35, c16: 'M.M.', c17: 771.09, c20: 0, c28: 'X', c29: 'A' });
    const [com, iva] = r.plan.pagos;
    expect(com.poliza).toEqual({ tipo: 'E', fecha: '2026-10-02', renglones: [
      { c10: 1, c3: '201', c4: 'C', c5: 22.13, c9: 22.13, c6: 'BBVA MEXICO SA', c7: 'COMISIONES' },
      { c10: 2, c3: '102', c4: 'A', c5: 22.13, c9: 22.13, c6: 'BBVA MEXICO SA', c7: 'COMISIONES' },
    ] });
    expect(iva.poliza.renglones[0]).toMatchObject({ c7: 'IVA', c5: 3.54 });
    expect(iva.kdxe).toEqual({ c2: 'GB004', c3: 'D', c4: 26, c5: 1, c7: '2026-10-02', c8: 'PESOS', c11: 3.54, c16: 'IVA', c17: 3.54, c18: '012', c20: 0, c22: '4176', c28: 'X', c29: 'C' });
    expect(com.kdxf).toEqual({ c1: '07', c2: 'GB004', c3: '2026-10-02', c4: 26, c5: 1, c7: 10, c8: 1, c10: 22.13, c11: 22.13 });
    // Cuadra: cargos = abonos en cada póliza.
    for (const p of [pol, ...r.plan.pagos.map((x) => x.poliza)]) {
      const s = (ca: string) => p.renglones.filter((x) => x.c4 === ca).reduce((t, x) => t + Math.round(Number(x.c5) * 100), 0);
      expect(s('C')).toBe(s('A'));
    }
  });

  it('⛔ la cuenta del acreedor sólo es 201 o 203 (una plantilla con 511 no se copia)', () => {
    expect(armarComisionesKepler(grupo(), plantilla({ cuentaAcreedor: '511' })).ok).toBe(false);
    expect(armarComisionesKepler(grupo(), plantilla({ cuentaAcreedor: '' })).ok).toBe(false);
  });

  it('⛔ falta un IVA (el banco lo mandó en otra descarga): no se arma un gasto que no cuadra al 16 %', () => {
    const r = armarComisionesKepler(grupo({ cargos: MADERO.filter((c) => c.id !== 'c8') }), plantilla());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' ')).toMatch(/16 %/);
  });

  it('⛔ un IVA solo no hace gasto', () => {
    const r = armarComisionesKepler(grupo({ cargos: [MADERO[1]] }), plantilla());
    expect(r.ok).toBe(false);
  });

  it('⛔ la plantilla de otro banco o sin departamento no se usa', () => {
    expect(armarComisionesKepler(grupo(), plantilla({ acreedor: 'GB001' })).ok).toBe(false);
    expect(armarComisionesKepler(grupo(), plantilla({ departamento: '' })).ok).toBe(false);
    expect(armarComisionesKepler(grupo({ acreedor: 'CA041' }), plantilla({ acreedor: 'CA041' })).ok).toBe(false);
  });

  it('⛔ un cargo anterior al día de venta o sin cuenta', () => {
    expect(armarComisionesKepler(grupo({ diaVenta: '2026-10-03' }), plantilla()).ok).toBe(false);
    expect(armarComisionesKepler(grupo({ cargos: MADERO.map((c, i) => (i === 0 ? { ...c, cuenta: '' } : c)) }), plantilla()).ok).toBe(false);
  });

  // `[CB.62.33]` ⭐ El comentario del gasto afirma SÓLO lo que se supo: el día de venta cuando lo dijo el
  // depósito de la sucursal, y el día del cargo cuando lo decidió la terminal.
  const c24 = (g: Parameters<typeof grupo>[0]): string => {
    const r = armarComisionesKepler(grupo(g), plantilla());
    return r.ok ? String(r.plan.gasto.kdm1['c24']) : `NO ARMÓ: ${r.motivos.join('; ')}`;
  };
  it('el día que salió del depósito se comenta «VTA»', () => {
    expect(c24({ origen: 'deposito' })).toBe('COMISIONES MORELIA MADERO VTA 01/10/2026');
  });
  it('⛔ el día derivado de la terminal se comenta «CARGO»: no dice que sea un día de venta', () => {
    expect(c24({ origen: 'terminal' })).toBe('COMISIONES MORELIA MADERO CARGO 01/10/2026');
  });
  it('⛔ PRUEBA NEGATIVA: el comentario del día derivado NO contiene «VTA», y el otro sí', () => {
    expect(c24({ origen: 'terminal' })).not.toMatch(/\bVTA\b/);
    expect(c24({ origen: 'deposito' })).toMatch(/\bVTA\b/);
  });
  it('la solicitud comenta lo MISMO que su gasto: los dos documentos afirman igual', () => {
    for (const origen of ['deposito', 'terminal'] as const) {
      const r = armarComisionesKepler(grupo({ origen }), plantilla());
      expect(r.ok && r.plan.solicitud.kdm1['c24']).toBe(r.ok && r.plan.gasto.kdm1['c24']);
    }
  });
  it('y fuera del comentario los dos documentos son idénticos: lo que cambia es lo que AFIRMA', () => {
    const sinC24 = (o: Parameters<typeof grupo>[0]): string => {
      const r = armarComisionesKepler(grupo(o), plantilla());
      if (!r.ok) throw new Error(r.motivos.join('; '));
      const borrar = (d: { kdm1: Record<string, unknown> }): unknown => ({ ...d, kdm1: { ...d.kdm1, c24: null } });
      return JSON.stringify({ ...r.plan, solicitud: borrar(r.plan.solicitud), gasto: borrar(r.plan.gasto) });
    };
    expect(sinC24({ origen: 'terminal' })).toBe(sinC24({ origen: 'deposito' }));
  });
});

describe('[CB.62] reconocer la tarjeta en el texto del banco', () => {
  const r = (concepto: string, entra: number, sale: number) => ({ concepto, entra, sale });

  it('BBVA: comisión e IVA de crédito, débito, internacional y AMEX, con la terminal sin su prefijo', () => {
    expect(cargoDeTarjeta(r('APLI TASA DE DES CREDITO/175096809 TERMINALES PUNTO DE VENTA', 0, 9.35))).toEqual({ tipo: 'comision', terminal: '5096809', clase: 'CREDITO' });
    expect(cargoDeTarjeta(r('IVA TASA DE DESC DEBITO/175096809 TERMINALES PUNTO DE VENTA', 0, 0.56))).toEqual({ tipo: 'iva', terminal: '5096809', clase: 'DEBITO' });
    expect(cargoDeTarjeta(r('COM VTAS TDC INTER/175096833 175096833', 0, 4))).toMatchObject({ tipo: 'comision', clase: 'INTER' });
    expect(cargoDeTarjeta(r('IVA COM. VTA. NAL. AMEX/175096833 175096833', 0, 1))).toMatchObject({ tipo: 'iva', clase: 'AMEX_NAL' });
    expect(depositoDeTarjeta(r('VENTAS CREDITO/145096809 TERMINALES PUNTO DE VENTA', 465.62, 0))).toEqual({ terminal: '5096809', clase: 'CREDITO' });
  });

  it('Banorte: la afiliación con su letra', () => {
    expect(cargoDeTarjeta(r('COMISION 08991964CAPLICACION DE TASAS DE DESCUENTO DE CREDITO; FAMILIA:VENT', 0, 355.52))).toEqual({ tipo: 'comision', terminal: '08991964C', clase: 'BTE' });
    expect(cargoDeTarjeta(r('IVA COMISION 08991964D', 0, 58.82))).toEqual({ tipo: 'iva', terminal: '08991964D', clase: 'BTE' });
    expect(depositoDeTarjeta(r('DULCERIA LOS ALTOS 08991964C', 47404.28, 0))).toEqual({ terminal: '08991964C', clase: 'BTE' });
  });

  it('⛔ el depósito de la venta NO es comisión (672 movs / $5M que una regla por «TERMINALES PUNTO DE VENTA» volvería gasto)', () => {
    expect(cargoDeTarjeta(r('VENTAS CREDITO/145096809 TERMINALES PUNTO DE VENTA', 13812.98, 0))).toBeNull();
    // Una reversa del depósito (sale) tampoco es comisión ni depósito.
    expect(cargoDeTarjeta(r('VENTAS DEBITO/145096809 TERMINALES PUNTO DE VENTA', 0, 208.2))).toBeNull();
    expect(depositoDeTarjeta(r('VENTAS DEBITO/145096809 TERMINALES PUNTO DE VENTA', 0, 208.2))).toBeNull();
    // Cuotas fijas de Santander: fuera de este armador.
    expect(cargoDeTarjeta(r('RENTA TERMINAL PUNTO DE VENTA', 0, 200))).toBeNull();
    expect(cargoDeTarjeta(r('COMISION', 0, 8.97))).toBeNull();
  });
});

describe('[CB.62] bloques y día de venta — el lunes 3-nov de BBVA 4885', () => {
  const L = (seq: number, concepto: string, entra: number, sale: number): RenglonDescarga => ({ id: `s${seq}`, cuenta: '4885', fecha: '2026-11-03', seq, concepto, entra, sale });
  const V = (k: string, t = '145096809') => `VENTAS ${k}/${t} TERMINALES PUNTO DE VENTA`;
  const C = (k: string) => `APLI TASA DE DES ${k}/175096809 TERMINALES PUNTO DE VENTA`;
  const I = (k: string) => `IVA TASA DE DESC ${k}/175096809 TERMINALES PUNTO DE VENTA`;
  // Tres de los cinco bloques reales (seq de la descarga); Kepler los puso en 2-nov, 30-oct y 31-oct.
  const DESCARGA = [
    L(0, V('CREDITO'), 465.62, 0), L(1, C('CREDITO'), 0, 9.35), L(2, I('CREDITO'), 0, 1.5),
    L(3, V('DEBITO'), 208.2, 0), L(4, C('DEBITO'), 0, 3.51), L(5, I('DEBITO'), 0, 0.56),
    L(57, V('CREDITO'), 2948.05, 0), L(58, C('CREDITO'), 0, 59.25), L(59, I('CREDITO'), 0, 9.48),
    L(108, V('CREDITO'), 23141.78, 0), L(109, C('CREDITO'), 0, 465.06), L(110, I('CREDITO'), 0, 74.41),
    L(200, 'SPEI ENVIADO PROVEEDOR', 0, 465.06),
  ];
  // El texto con que la sucursal 06 capturó cada depósito en Kepler (U-A-5).
  const UA5: Record<string, string> = { s0: 'VTA 02-11-26', s3: 'VTA 02-11-26', s57: 'VENTA DEL 30-10-26', s108: 'VTA 31-10-26' };

  it('cada comisión y su IVA van con el depósito anterior de su terminal y clase', () => {
    const { bloques, huerfanos } = bloquesDeTarjeta(DESCARGA);
    expect(huerfanos).toEqual([]);
    expect(bloques.map((b) => [b.deposito.id, b.cargos.map((c) => c.id)])).toEqual([
      ['s0', ['s1', 's2']], ['s3', ['s4', 's5']], ['s57', ['s58', 's59']], ['s108', ['s109', 's110']],
    ]);
  });

  it('los cargos del lunes se reparten en los días de venta que dice su depósito, como lo hizo Finanzas', () => {
    const { bloques } = bloquesDeTarjeta(DESCARGA);
    const { grupos, sinResolver } = gruposPorDiaDeVenta(bloques, (b) => {
      const dia = diaDeVentaDelTexto(UA5[b.deposito.id], b.deposito.fecha);
      return dia ? { sucursal: '06', diaVenta: dia, acreedor: 'GB004', origen: 'deposito' as const } : { motivo: 'sin depósito en Kepler' };
    });
    expect(sinResolver).toEqual([]);
    expect(grupos.map((g) => [g.diaVenta, g.cargos.map((c) => c.importe)])).toEqual([
      ['2026-10-30', [59.25, 9.48]], ['2026-10-31', [465.06, 74.41]], ['2026-11-02', [9.35, 1.5, 3.51, 0.56]],
    ]);
  });

  it('⛔ un bloque sin su depósito en Kepler no cae en ningún día', () => {
    const { bloques } = bloquesDeTarjeta(DESCARGA);
    const { grupos, sinResolver } = gruposPorDiaDeVenta(bloques, (b) => (b.deposito.id === 's57' ? { motivo: 'sin depósito en Kepler' } : { sucursal: '06', diaVenta: '2026-11-02', acreedor: 'GB004', origen: 'deposito' as const }));
    expect(sinResolver.map((x) => x.bloque.deposito.id)).toEqual(['s57']);
    expect(grupos.flatMap((g) => g.cargos.map((c) => c.id))).not.toContain('s58');
  });

  it('⛔ una segunda comisión de la misma terminal sin depósito nuevo es huérfana, no se suma', () => {
    const { huerfanos } = bloquesDeTarjeta([...DESCARGA.slice(0, 3), L(6, C('CREDITO'), 0, 7)]);
    expect(huerfanos.map((h) => h.id)).toEqual(['s6']);
  });

  it('⛔ el bloque no cruza de día ni de cuenta', () => {
    const otroDia = { ...L(1, C('CREDITO'), 0, 9.35), fecha: '2026-11-04' };
    expect(bloquesDeTarjeta([L(0, V('CREDITO'), 465.62, 0), otroDia]).huerfanos).toHaveLength(1);
    const otraCuenta = { ...L(1, C('CREDITO'), 0, 9.35), cuenta: '4176' };
    expect(bloquesDeTarjeta([L(0, V('CREDITO'), 465.62, 0), otraCuenta]).huerfanos).toHaveLength(1);
  });
});

describe('[CB.62] revisarBloque — una comisión y su IVA al 16 %', () => {
  const R = (seq: number, concepto: string, entra: number, sale: number): RenglonDescarga => ({ id: `b${seq}`, cuenta: '7744', fecha: '2026-11-03', seq, concepto, entra, sale });
  const bloque = (com: number | null, iva: number | null) => bloquesDeTarjeta([
    R(0, 'DULCERIA LOS ALTOS 08991964D', 49053.36, 0),
    ...(com == null ? [] : [R(1, 'COMISION 08991964DAPLICACION DE TASAS DE DESCUENTO DE DEBITO; FAMILIA:VENTA', 0, com)]),
    ...(iva == null ? [] : [R(2, 'IVA COMISION 08991964D', 0, iva)]),
  ]).bloques[0];

  it('Banorte real del 3-nov: $367.88 con IVA $58.82 (4 centavos bajo el 16 %) es un bloque completo', () => {
    expect(revisarBloque(bloque(367.88, 58.82))).toBeNull();
  });
  it('y el día de Banorte que antes se rechazaba ahora se arma', () => {
    const g = grupo({ sucursal: '08', acreedor: 'GB001', cargos: [cargo('x1', 367.88, 'comision', { cuenta: '7744', fecha: '2026-11-03' }), cargo('x2', 58.82, 'iva', { cuenta: '7744', fecha: '2026-11-03' })], diaVenta: '2026-11-01' });
    expect(armarComisionesKepler(g, plantilla({ acreedor: 'GB001' })).ok).toBe(true);
  });
  it('⛔ sin su IVA (aunque fuera de centavos), o sólo el IVA: se revisa', () => {
    expect(revisarBloque(bloque(0.85, null))).toMatch(/1 comisión\(es\) y 0 IVA/);
    expect(revisarBloque(bloque(null, 0.14))).toMatch(/0 comisión\(es\) y 1 IVA/);
  });
  it('⛔ un IVA a más de 5 centavos del 16 % de su comisión: se revisa', () => {
    expect(revisarBloque(bloque(367.88, 58.80))).toMatch(/no es el 16 %/);
  });
  it('⛔ y ese bloque no entra a ningún día: va a revisión con su motivo', () => {
    const { grupos, sinResolver } = gruposPorDiaDeVenta([bloque(0.85, null)], () => ({ sucursal: '08', diaVenta: '2026-11-02', acreedor: 'GB001', origen: 'deposito' as const }));
    expect(grupos).toEqual([]);
    expect(sinResolver[0].motivo).toMatch(/0 IVA/);
  });
});

describe('[CB.62] resolverBloque — el depósito en Kepler dice sucursal y día', () => {
  const bloque = bloquesDeTarjeta([
    { id: 'd', cuenta: '4885', fecha: '2026-11-03', seq: 0, concepto: 'VENTAS CREDITO/145096809 TERMINALES PUNTO DE VENTA', entra: 465.62, sale: 0 },
    { id: 'c', cuenta: '4885', fecha: '2026-11-03', seq: 1, concepto: 'APLI TASA DE DES CREDITO/175096809 TERMINALES PUNTO DE VENTA', entra: 0, sale: 9.35 },
  ]).bloques[0];
  const ua5 = (o: Partial<DepositoKepler> = {}): DepositoKepler => ({ sucursal: '06', folio: '0000281', cuenta: '4885', importe: 465.62, fecha: '2026-11-03', concepto: 'VTA 02-11-26', ...o });
  const acreedor = new Map([['4885', 'GB004']]);

  it('misma cuenta, importe exacto, ±3 días → sucursal, día de venta y banco', () => {
    expect(resolverBloque(bloque, [ua5()], acreedor)).toEqual({ sucursal: '06', diaVenta: '2026-11-02', acreedor: 'GB004', origen: 'deposito' });
  });
  // `[CB.62.45]` El importe de rechazo sube de 465.63 (un centavo) a 465.85 (23 centavos): desde hoy la
  // tolerancia es de 10 centavos, medida, así que un centavo YA NO es un rechazo y esta prueba lo decía mal.
  it('⛔ otro importe, otra cuenta o a más de 3 días: no hay depósito', () => {
    for (const u of [ua5({ importe: 465.85 }), ua5({ cuenta: '4176' }), ua5({ fecha: '2026-10-30' })]) {
      expect(resolverBloque(bloque, [u], acreedor)).toEqual({ motivo: 'el depósito no está en Kepler (U-A-5)' });
    }
  });
  it('⛔ dos U-A-5 distintos con el mismo importe: no se elige uno', () => {
    expect(resolverBloque(bloque, [ua5(), ua5({ sucursal: '02', concepto: 'VENTAS 2/11/2026 LPA' })], acreedor)).toEqual({ motivo: 'dos U-A-5 con el mismo importe' });
  });
  it('⛔ la cuenta sin banco acreedor en Kepler: no se resuelve ni con terminal', () => {
    expect('motivo' in resolverBloque(bloque, [ua5()], new Map())).toBe(true);
    expect('motivo' in resolverBloque(bloque, [], new Map(), terminales)).toBe(true);
  });

  // ── `[CB.62.33]` Lo que antes esperaba a que alguien capturara el depósito ─────────────────────
  const terminales = new Map([['4885|5096809', { sucursal: '06', evidencia: 66 }]]);

  it('el U-A-5 existe pero su texto no dice el día: la sucursal la dice ÉL, y la fecha es la del cargo', () => {
    expect(resolverBloque(bloque, [ua5({ concepto: 'VENTAS TARJETA' })], acreedor, terminales))
      .toEqual({ sucursal: '06', diaVenta: '2026-11-03', acreedor: 'GB004', origen: 'terminal' });
  });
  it('sin depósito en Kepler: la sucursal la dice la terminal, y la fecha es la del cargo', () => {
    expect(resolverBloque(bloque, [], acreedor, terminales))
      .toEqual({ sucursal: '06', diaVenta: '2026-11-03', acreedor: 'GB004', origen: 'terminal' });
  });
  it('⛔ PRUEBA NEGATIVA: sin depósito y con una terminal que no es la suya, sigue sin resolverse', () => {
    expect(resolverBloque(bloque, [], acreedor, new Map([['4885|5096852', { sucursal: '01', evidencia: 88 }]])))
      .toEqual({ motivo: 'el depósito no está en Kepler (U-A-5)' });
  });
  it('⛔ PRUEBA NEGATIVA: sin depósito y sin mapa de terminales, el motivo de siempre', () => {
    expect(resolverBloque(bloque, [], acreedor)).toEqual({ motivo: 'el depósito no está en Kepler (U-A-5)' });
  });
  it('el U-A-5 ilegible NO necesita el mapa: la sucursal la dice él mismo, que es un hecho suyo', () => {
    expect(resolverBloque(bloque, [ua5({ concepto: 'VENTAS TARJETA' })], acreedor))
      .toEqual({ sucursal: '06', diaVenta: '2026-11-03', acreedor: 'GB004', origen: 'terminal' });
  });
  it('⛔ el día derivado NUNCA se marca como medido: su origen es `terminal`, no `deposito`', () => {
    const r = resolverBloque(bloque, [], acreedor, terminales);
    expect('motivo' in r ? null : r.origen).toBe('terminal');
    expect('motivo' in r ? null : r.origen).not.toBe('deposito');
  });
});

describe('[CB.62.33] terminalesConocidas — qué sucursal es cada terminal', () => {
  const voto = (terminal: string, sucursal: string, n: number): { cuenta: string; terminal: string; sucursal: string }[] =>
    Array.from({ length: n }, () => ({ cuenta: '4885', terminal, sucursal }));

  it('una terminal con una sola sucursal y evidencia suficiente decide', () => {
    expect(terminalesConocidas(voto('5096809', '06', 12))).toEqual(new Map([['4885|5096809', { sucursal: '06', evidencia: 12 }]]));
  });
  it('⛔ PRUEBA NEGATIVA: con DOS sucursales no decide, aunque una gane por mucho — el empate es la señal', () => {
    expect(terminalesConocidas([...voto('5096809', '06', 50), ...voto('5096809', '02', 1)])).toEqual(new Map());
  });
  it('⛔ PRUEBA NEGATIVA: por debajo del mínimo de evidencia no decide', () => {
    expect(terminalesConocidas(voto('5096809', '06', 9))).toEqual(new Map());
    expect(terminalesConocidas(voto('5096809', '06', 9), 9).size).toBe(1);
  });
  it('la misma terminal en otra cuenta es otra terminal (la llave lleva las dos)', () => {
    const mezcla = [...voto('5096809', '06', 12), ...Array.from({ length: 12 }, () => ({ cuenta: '4176', terminal: '5096809', sucursal: '07' }))];
    expect([...terminalesConocidas(mezcla).keys()].sort()).toEqual(['4176|5096809', '4885|5096809']);
  });
  it('sin votos, un mapa vacío: no se inventa una sucursal por defecto', () => {
    expect(terminalesConocidas([])).toEqual(new Map());
  });
});

describe('[CB.62] cruzarConKepler — el candado contra duplicados', () => {
  const pago = (o: Partial<PagoKeplerCapturado> = {}): PagoKeplerCapturado => ({ sucursal: '07', folio: '0000232', cuenta: '4176', importe: 22.13, fecha: '2026-10-02', ...o });

  it('el cargo con su X-D-26 ya capturado (misma cuenta, importe, ±3 días) se marca y no se escribe', () => {
    const m = cruzarConKepler([MADERO[0]], [pago()]);
    expect(m.get('c1')?.folio).toBe('0000232');
  });
  it('uno a uno: dos cargos iguales y un solo pago → sólo uno queda capturado', () => {
    const m = cruzarConKepler([MADERO[0], { ...MADERO[0], id: 'c1b' }], [pago()]);
    expect(m.size).toBe(1);
  });
  it('entre pagos del mismo importe gana la sucursal del cargo (un IVA de $10.91 en dos sucursales)', () => {
    const m = cruzarConKepler([{ ...MADERO[0], sucursal: '03' }], [pago({ sucursal: '01', folio: 'X' }), pago({ sucursal: '03', folio: 'Y', fecha: '2026-10-04' })]);
    expect(m.get('c1')?.folio).toBe('Y');
  });
  it('⛔ otra cuenta, otro importe (3 centavos o más) o a más de 3 días: no es su pago', () => {
    expect(cruzarConKepler([MADERO[0]], [pago({ cuenta: '4885' }), pago({ importe: 22.16 }), pago({ importe: 22.10 }), pago({ fecha: '2026-10-06' })]).size).toBe(0);
  });

  it('los centavos de Finanzas: el banco cobró $55.30 y Finanzas capturó $55.29 (pago 0000464) → es su pago, ajustado −1 ¢', () => {
    const iva = cargo('i1', 55.3, 'iva', { cuenta: '4885', fecha: '2026-11-03' });
    const m = cruzarConKepler([iva], [pago({ folio: '0000464', cuenta: '4885', importe: 55.29, fecha: '2026-11-03' })]);
    expect(m.get('i1')).toMatchObject({ folio: '0000464', ajusteCentavos: -1 });
  });

  it('el pago exacto es 0 de ajuste', () => {
    expect(cruzarConKepler([MADERO[0]], [pago()]).get('c1')?.ajusteCentavos).toBe(0);
  });

  it('⛔ un ajuste nunca le gana un pago exacto a otro cargo: $55.30 y $55.29 se quedan cada uno con el suyo', () => {
    const a = cargo('a', 55.3, 'iva', { cuenta: '4885', fecha: '2026-11-03' });
    const b = cargo('b', 55.29, 'iva', { cuenta: '4885', fecha: '2026-11-03' });
    // El primer cargo vería el de 55.29 a 1 ¢ si se pareara en una sola pasada; con dos, cada quien su exacto.
    const m = cruzarConKepler([a, b], [pago({ folio: 'P29', cuenta: '4885', importe: 55.29, fecha: '2026-11-03' }), pago({ folio: 'P30', cuenta: '4885', importe: 55.3, fecha: '2026-11-03' })]);
    expect([m.get('a')?.folio, m.get('b')?.folio]).toEqual(['P30', 'P29']);
    expect([m.get('a')?.ajusteCentavos, m.get('b')?.ajusteCentavos]).toEqual([0, 0]);
  });

  it('⛔ con un solo pago de $55.29, es del cargo de $55.29 (exacto), no del de $55.30 que va primero', () => {
    const a = cargo('a', 55.3, 'iva', { cuenta: '4885', fecha: '2026-11-03' });
    const b = cargo('b', 55.29, 'iva', { cuenta: '4885', fecha: '2026-11-03' });
    const m = cruzarConKepler([a, b], [pago({ folio: 'P29', cuenta: '4885', importe: 55.29, fecha: '2026-11-03' })]);
    expect(m.get('b')).toMatchObject({ folio: 'P29', ajusteCentavos: 0 });
    expect(m.has('a')).toBe(false);
  });
});

describe('[CB.62.50] la Suite reconoce sus propios documentos por identidad', () => {
  const r = (folio: string, importe: number) => ({ sucursal: '06', folio, fecha: '2026-12-02', importe });

  it('⛔ el renglón que la Suite escribió para un cargo NO se lo lleva otro cargo del mismo importe', () => {
    // El caso medido: un solo cargo de $759.96 en la ventana, escrito por la Suite para el grupo
    // del depósito; el grupo de la terminal se lo llevaba y quedaba frenado para siempre.
    const mio = { id: 'cargo-del-deposito', importe: 759.96, sucursal: '06', diaVenta: '2026-12-01' };
    const otro = { id: 'cargo-de-la-terminal', importe: 759.96, sucursal: '06', diaVenta: '2026-12-01' };
    // El de la terminal va PRIMERO a propósito: con el cruce viejo ganaba por orden de llegada.
    const out = cruzarConGastos([otro, mio], [r('gasto 0000395', 759.96)], new Map([['cargo-del-deposito', '0000395']]));
    expect(out.get('cargo-del-deposito')?.folio, 'el renglón no volvió a su dueño').toBe('gasto 0000395');
    expect(out.has('cargo-de-la-terminal'), 'el cargo ajeno se quedó con el renglón de la Suite').toBe(false);
  });

  it('⛔ NEGATIVA: sin la bitácora, el mismo caso se parea mal — es lo que pasaba en prod', () => {
    const mio = { id: 'cargo-del-deposito', importe: 759.96, sucursal: '06', diaVenta: '2026-12-01' };
    const otro = { id: 'cargo-de-la-terminal', importe: 759.96, sucursal: '06', diaVenta: '2026-12-01' };
    const out = cruzarConGastos([otro, mio], [r('gasto 0000395', 759.96)]);
    expect(out.has('cargo-de-la-terminal')).toBe(true);
    expect(out.has('cargo-del-deposito')).toBe(false);
  });

  it('la identidad NO inventa un pareo: si el importe del renglón no es el del cargo, no casa', () => {
    const c = { id: 'c1', importe: 100, sucursal: '06', diaVenta: '2026-12-01' };
    expect(cruzarConGastos([c], [r('gasto 0000395', 999)], new Map([['c1', '0000395']])).has('c1')).toBe(false);
  });

  it('la identidad NO cruza de sucursal ni de folio', () => {
    const c = { id: 'c1', importe: 100, sucursal: '07', diaVenta: '2026-12-01' };
    expect(cruzarConGastos([c], [r('gasto 0000395', 100)], new Map([['c1', '0000395']])).has('c1')).toBe(false);
    const d = { id: 'c2', importe: 100, sucursal: '06', diaVenta: '2026-12-01' };
    expect(cruzarConGastos([d], [r('gasto 0000111', 100)], new Map([['c2', '0000395']])).get('c2')?.folio).toBe('gasto 0000111');
  });

  it('⭐ lo que la bitácora no reclama sigue pareándose por importe, como siempre', () => {
    const a = { id: 'a', importe: 50, sucursal: '06', diaVenta: '2026-12-01' };
    const b = { id: 'b', importe: 70, sucursal: '06', diaVenta: '2026-12-01' };
    const out = cruzarConGastos([a, b], [r('gasto 1', 50), r('gasto 2', 70)], new Map());
    expect(out.get('a')?.folio).toBe('gasto 1');
    expect(out.get('b')?.folio).toBe('gasto 2');
  });
});

describe('[CB.62] cruzarConGastos — el gasto que Finanzas capturó antes que sus pagos', () => {
  // Morelia Abastos, venta del 31-oct: el gasto 0000321 ya estaba en Kepler (capturado el 9-nov) sin ningún pago.
  const r = (o: Partial<RenglonGastoCapturado> = {}): RenglonGastoCapturado => ({ sucursal: '08', folio: 'gasto 0000321', fecha: '2026-10-31', importe: 93.56, ...o });
  const com = (o: Partial<{ id: string; importe: number; sucursal: string; diaVenta: string }> = {}) => ({ id: 'k1', importe: 93.56, sucursal: '08', diaVenta: '2026-10-31', ...o });

  it('la comisión que ya es renglón 611-003 de un gasto de esa sucursal queda ligada y no se escribe', () => {
    expect(cruzarConGastos([com()], [r()]).get('k1')?.folio).toBe('gasto 0000321');
  });
  it('aunque Finanzas haya fechado el gasto distinto (juntó el fin de semana en el viernes): ±7 días', () => {
    expect(cruzarConGastos([com({ diaVenta: '2026-11-02' })], [r()]).size).toBe(1);
  });
  it('uno a uno: dos comisiones iguales y un solo renglón → sólo una ligada', () => {
    expect(cruzarConGastos([com(), com({ id: 'k2' })], [r()]).size).toBe(1);
  });
  it('⛔ otra sucursal, otro importe o a más de 7 días: no es su renglón', () => {
    expect(cruzarConGastos([com()], [r({ sucursal: '07' }), r({ importe: 93.57 }), r({ fecha: '2026-11-08' })]).size).toBe(0);
  });
});

describe('[CB.62] diaDeVentaDelTexto', () => {
  it('las formas medidas en los U-A-5', () => {
    expect(diaDeVentaDelTexto('VTA DEL 02-11-26', '2026-11-03')).toBe('2026-11-02');
    expect(diaDeVentaDelTexto('VENTA DEL 30-10-26 EN TERMINAL', '2026-11-03')).toBe('2026-10-30');
    expect(diaDeVentaDelTexto('COMISIONES MORELIA MADERO VTA 01/10/2026', '2026-10-02')).toBe('2026-10-01');
  });
  it('⛔ el mismo día que el banco abonó: dedazo (la terminal liquida al día siguiente)', () => {
    expect(diaDeVentaDelTexto('VENTAS 3/11/2026 8E', '2026-11-03')).toBeNull();
  });
  // `[CB.62.33]` Los dos accidentes de FORMATO medidos entre los 35 depósitos que no se leían.
  it('el año tecleado de tres dígitos («3/11/026») es 2026', () => {
    expect(diaDeVentaDelTexto('VENTAS 3/11/026 8E TARJETA', '2026-11-04')).toBe('2026-11-03');
  });
  it('el concepto que el ODS corta a la mitad del año («… VTA 11/11/202»)', () => {
    expect(diaDeVentaDelTexto('DEPOSITO TARJETAS BBVA 4176 M.A VTA 11/11/202', '2026-11-12')).toBe('2026-11-11');
  });
  it('la fecha sin año («BAUCHER 06/11») toma el año del depósito', () => {
    expect(diaDeVentaDelTexto('BAUCHER 06/11', '2026-11-09')).toBe('2026-11-06');
  });
  it('y en el cruce de enero toma el anterior', () => {
    expect(diaDeVentaDelTexto('BAUCHER 30/12', '2027-01-02')).toBe('2026-12-30');
  });
  it('⛔ PRUEBA NEGATIVA: aflojar el formato NO afloja la ventana — un número cualquiera sigue sin ser fecha', () => {
    expect(diaDeVentaDelTexto('TERMINALES PUNTO DE VENTA 145096809', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto('BAUCHER 20/10', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto('VENTAS 3/11/026', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto('VTA 99/99/26', '2026-11-03')).toBeNull();
  });
  it('⛔ sin fecha, fecha imposible, posterior al banco o a más de 7 días: null', () => {
    expect(diaDeVentaDelTexto('VENTAS TARJETA', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto('VTA 31-02-26', '2026-03-03')).toBeNull();
    expect(diaDeVentaDelTexto('VTA 04-11-26', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto('VTA 20-10-26', '2026-11-03')).toBeNull();
    expect(diaDeVentaDelTexto(null, '2026-11-03')).toBeNull();
  });
});

/**
 * `[CB.62.45]` **Diez centavos tenían parado un día entero.** La tolerancia entre el depósito del banco y
 * su `U-A-5` era de medio centavo, escrita a mano dentro de la comparación. *Medido en prod el 2026-12-05:
 * el `U-A-5 0000479` de Morelia Abastos vale $39,374.30 en Kepler y el banco depositó $39,374.20; sus dos
 * cargos, **$917.98**, llevaban tres semanas leyéndose como «el depósito no está en Kepler» — es decir,
 * como si la sucursal no lo hubiera capturado, cuando sí lo había hecho.*
 *
 * ⭐ El 10 sale de la distribución entera, no de un margen cómodo: de 743 depósitos, 644 cuadran al
 * centavo y 11 más caen dentro de 10 centavos **sin un segundo candidato**; a un peso entrarían 17 pero
 * aparece el primer empate. ⛔ Por eso se prueba por los DOS lados: que 10 entren y que 11 no.
 */
describe('[CB.62.45] la tolerancia del depósito, en sus dos bordes', () => {
  // El caso real: Morelia Abastos, cargos del 17-nov, terminal 5096838.
  const bloque39k = bloquesDeTarjeta([
    { id: 'v', cuenta: '4176', fecha: '2026-11-17', seq: 448, concepto: 'VENTAS CREDITO/145096838 TERMINALES PUNTO DE VENTA', entra: 39374.20, sale: 0 },
    { id: 'c', cuenta: '4176', fecha: '2026-11-17', seq: 449, concepto: 'APLI TASA DE DES CREDITO/175096838 TERMINALES PUNTO DE VENTA', entra: 0, sale: 791.36 },
    { id: 'i', cuenta: '4176', fecha: '2026-11-17', seq: 450, concepto: 'IVA TASA DE DESC CREDITO/175096838 TERMINALES PUNTO DE VENTA', entra: 0, sale: 126.62 },
  ]).bloques[0];
  const deposito = (importe: number, o: Partial<DepositoKepler> = {}): DepositoKepler =>
    ({ sucursal: '08', folio: '0000479', cuenta: '4176', importe, fecha: '2026-11-17', concepto: 'VTA 16/11/2026', ...o });
  const acr = new Map([['4176', 'GB004']]);

  it('⭐ el caso real: Kepler 39,374.30 contra banco 39,374.20 SÍ resuelve', () => {
    const r = resolverBloque(bloque39k, [deposito(39374.30)], acr);
    expect('motivo' in r).toBe(false);
    expect((r as { sucursal: string; diaVenta: string }).sucursal).toBe('08');
    expect((r as { sucursal: string; diaVenta: string }).diaVenta).toBe('2026-11-16');
  });

  it('el importe exacto sigue resolviendo: no se rompió el caso de siempre', () => {
    expect('motivo' in resolverBloque(bloque39k, [deposito(39374.20)], acr)).toBe(false);
  });

  it('⛔ once centavos ya NO entran: el borde es un borde, no una pendiente', () => {
    const r = resolverBloque(bloque39k, [deposito(39374.31)], acr);
    expect(r).toEqual({ motivo: 'el depósito no está en Kepler (U-A-5)' });
  });

  it('⛔ y un peso tampoco: a esa distancia los datos reales ya traen dos candidatos', () => {
    expect('motivo' in resolverBloque(bloque39k, [deposito(39375.20)], acr)).toBe(true);
  });

  it('⛔ dos U-A-5 DENTRO de la tolerancia no se adivinan: se declara el empate', () => {
    const r = resolverBloque(bloque39k, [
      deposito(39374.25),
      deposito(39374.16, { folio: '0000481', sucursal: '02', concepto: 'VTA 15/11/2026' }),
    ], acr);
    expect(r).toEqual({ motivo: 'dos U-A-5 con el mismo importe' });
  });

  it('la constante dice su valor medido y su unidad', () => {
    expect(CENTAVOS_DE_DEPOSITO).toBe(10);
    expect(HOLGURA_DEPOSITO).toBeCloseTo(0.105, 5);
  });
});
