import { cortesDelDia, duplicadosQueSeCancelan, planDeCancelacion, type CobroDeTiendaVivo } from './cancelar-duplicado';
import type { CobroDobleTerminal, CorteLeido, DepositoLeido } from './depositos-terminal.query';
import type { TurnoArqueo } from './detector';

/** `[CB.103.5]` Qué duplicado se cancela solo y qué comprueba antes. Puras; datos inventados. */

const dep = (id: string, importe = 1000): DepositoLeido => ({ id, cuenta: 'BBVA 9001', fecha: '2026-12-07', importe, clase: 'DEBITO', terminal: 'T1', movimiento: null } as unknown as DepositoLeido);
const doble = (o: Partial<CobroDobleTerminal> = {}): CobroDobleTerminal => ({
  deposito: dep('L1'), sucursal: '01', diaVenta: '2026-12-06', folioSuite: '0000900',
  cobrosTienda: [{ sucursal: '01', folio: '0000700', importe: 1000 }], regla: 'mismo_importe', ...o,
});
const turnos: TurnoArqueo[] = [
  { sucursal: '01', dia: '2026-12-06', caja: '1', folio: '50', tarjeta: 1000, cerrado: true },
  { sucursal: '01', dia: '2026-12-06', caja: '2', folio: '80', tarjeta: 0, cerrado: true },
  { sucursal: '01', dia: '2026-12-05', caja: '1', folio: '49', tarjeta: 0, cerrado: true },
  { sucursal: '02', dia: '2026-12-06', caja: '1', folio: '50', tarjeta: 0, cerrado: true },
];
const corte = (sucursal: string, folio: string, referencia: string): CorteLeido => ({ sucursal, folio, referencia, importe: 1, estatus: 'N', aplicaciones: [] });
const cortes = [corte('01', '0000050', 'Caja 1-50'), corte('01', '0000051', 'Caja 2-80'), corte('01', '0000049', 'Caja 1-49'), corte('02', '0000777', 'Caja 1-50')];
const h = { turnos, cortes };

describe('[CB.103.5] cortesDelDia: los cortes de ESA sucursal y ESE día de venta', () => {
  it('por las cajas del arqueo; ni otro día ni otra sucursal con la misma referencia', () => {
    expect(cortesDelDia(h, '01', '2026-12-06')).toEqual(['0000050', '0000051']);
    expect(cortesDelDia(h, '01', '2026-12-05')).toEqual(['0000049']);
    expect(cortesDelDia(h, '01', '2026-12-01')).toEqual([]);
  });
});

describe('[CB.103.5] duplicadosQueSeCancelan: sólo cuando el cobro de la tienda ES ese depósito y nada más', () => {
  it('CONTROL: mismo importe, un cobro de la tienda, misma sucursal → se cancela, con los cortes de su día', () => {
    const r = duplicadosQueSeCancelan({ dobles: [doble()] }, h);
    expect(r.aMano).toEqual([]);
    expect(r.cancelar).toEqual([{
      sucursal: '01', folioTienda: '0000700', folioSuite: '0000900', diaVenta: '2026-12-06',
      deposito: { id: 'L1', fecha: '2026-12-07', importe: 1000 }, cortesDelDia: ['0000050', '0000051'],
    }]);
  });

  it('⛔ sumado o rotulado: el cobro de la tienda cubre más que este depósito → a una persona', () => {
    for (const regla of ['sumado', 'rotulo_en_el_corte'] as const) {
      // [CB.103.8] Cubre más que el depósito: no vale lo mismo al centavo (el rotulado exacto se parea: cancelar-duplicado.pareo.spec.ts).
      const r = duplicadosQueSeCancelan({ dobles: [doble({ regla, cobrosTienda: [{ sucursal: '01', folio: '0000700', importe: 1500 }] })] }, h);
      expect(r.cancelar).toEqual([]);
      expect(r.aMano).toHaveLength(1);
    }
  });

  it('⛔ dos cobros de la tienda, otra sucursal, o un cobro que reclaman dos depósitos → a una persona', () => {
    const dos = doble({ cobrosTienda: [{ sucursal: '01', folio: '0000700', importe: 1000 }, { sucursal: '01', folio: '0000701', importe: 1000.5 }] });
    expect(duplicadosQueSeCancelan({ dobles: [dos] }, h).cancelar).toEqual([]);
    const otra = doble({ cobrosTienda: [{ sucursal: '02', folio: '0000700', importe: 1000 }] });
    expect(duplicadosQueSeCancelan({ dobles: [otra] }, h).cancelar).toEqual([]);
    const r = duplicadosQueSeCancelan({ dobles: [doble(), doble({ deposito: dep('L2'), folioSuite: '0000901' })] }, h);
    expect(r.cancelar).toEqual([]);
    expect(r.aMano).toHaveLength(2);
  });
});

const vivo = (o: Partial<CobroDeTiendaVivo> = {}): CobroDeTiendaVivo => ({
  estatus: 'N', capturista: '10EIMP', total: 1000, kdue: 1,
  aplicaciones: [{ c8: 'D', c9: 23, c10: 1, c11: '0000050', c12: 600 }, { c8: 'D', c9: 23, c10: 1, c11: '0000051', c12: 400 }],
  poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22612', poliza: 77, cuenta: '115', ca: 'A', importe: 1000 }],
  ...o,
});
const e = { importeDeposito: 1000, cortesDelDia: ['0000050', '0000051'], folio: '0000700', hoy: '2026-12-08' };

describe('[CB.103.5] planDeCancelacion: cancelar deja todo como antes de que la tienda tecleara', () => {
  it('CONTROL: un plan con la póliza, el mes, lo que se resta de kdc126 y cada corte', () => {
    const r = planDeCancelacion(vivo(), e);
    expect(r).toEqual({
      ok: true,
      plan: {
        tabla: 'kdc22612', poliza: 77, mes: 12, total: 1000, renglonesPoliza: 2,
        kdc126: [{ cuenta: '102', cargo: 1000, abono: 0 }, { cuenta: '115', cargo: 0, abono: 1000 }],
        cortes: [{ serie: 1, folio: '0000050', aplicado: 600 }, { serie: 1, folio: '0000051', aplicado: 400 }],
      },
    });
  });

  it('la tienda tecleó con centavos de diferencia (hasta $1, como el candado): se cancela igual', () => {
    const r = planDeCancelacion(vivo({
      total: 1000.4, aplicaciones: [{ c8: 'D', c9: 23, c10: 1, c11: '0000050', c12: 1000.4 }],
      poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000.4 }, { tabla: 'kdc22612', poliza: 77, cuenta: '115', ca: 'A', importe: 1000.4 }],
    }), e);
    expect(r.ok).toBe(true);
  });

  it('ya cancelado: lo dice aparte (idempotencia), no como rechazo', () => {
    expect(planDeCancelacion(vivo({ estatus: 'C' }), e)).toMatchObject({ ok: false, yaCancelado: true });
  });

  it('⛔ cada desviación de un cobro de terminal normal se rechaza, con su motivo', () => {
    const casos: [Partial<CobroDeTiendaVivo>, Partial<typeof e>, RegExp][] = [
      [{ estatus: 'X' }, {}, /no vigente/],
      [{ capturista: 'SUITE' }, {}, /lo escribió la Suite/],
      [{ total: 1001.5 }, {}, /depósito por 1000\.00/],
      [{ kdue: 0 }, {}, /cartera/],
      [{ aplicaciones: [] }, {}, /ningún corte/],
      [{ aplicaciones: [{ c8: 'D', c9: 8, c10: 1, c11: '0000050', c12: 1000 }] }, {}, /no es un corte/],
      [{}, { cortesDelDia: ['0000050'] }, /no son del día/],
      [{ aplicaciones: [{ c8: 'D', c9: 23, c10: 1, c11: '0000050', c12: 900 }] }, {}, /aplica 900\.00/],
      [{ poliza: [] }, {}, /no se encontró su póliza/],
      [{ poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22611', poliza: 9, cuenta: '115', ca: 'A', importe: 1000 }] }, {}, /2 lugares/],
      [{ poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22612', poliza: 77, cuenta: '205', ca: 'A', importe: 1000 }] }, {}, /cuentas que no son/],
      [{ poliza: [{ tabla: 'kdc22612', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22612', poliza: 77, cuenta: '115', ca: 'A', importe: 900 }] }, {}, /abona 900\.00/],
      [{ poliza: [{ tabla: 'kdc22512', poliza: 77, cuenta: '102', ca: 'C', importe: 1000 }, { tabla: 'kdc22512', poliza: 77, cuenta: '115', ca: 'A', importe: 1000 }] }, {}, /otro año/],
    ];
    for (const [v, x, motivo] of casos) {
      const r = planDeCancelacion(vivo(v), { ...e, ...x });
      expect(r.ok).toBe(false);
      if (!r.ok) { expect(r.yaCancelado).toBe(false); expect(r.motivo).toMatch(motivo); }
    }
  });
});
