/**
 * `[CSU.38]` Pruebas del plan de una conversión ticket → `UD1201` (anexo TF §3, ADR-129).
 *
 * El caso es REAL: `UD1201-0000437` de 8 Esquinas (`03`), que Francisco dio de alta a mano en Kepler el 2026-12-01 a
 * las 12:46 desde el ticket `UD1001-0020448` (13-mar, $52.13, IVA $7.19, un renglón: 1 PAQ de `17086` a $52.13), con la
 * fecha del ticket. Lo que Kepler escribió (medido con la foto antes/después): la cabecera clonada con las 30 columnas
 * de siempre, el renglón con su liga, el ticket cerrado (`c42` 0, `c43` F, `c24` 0) y la póliza de diario 272 de marzo:
 * `115` C $52.13 · `205-001` A $7.19 · `401-001` A $44.94; `kdc126` de marzo con su mayor.
 */
import {
  CATALOGO_UD12_MEDIDO, columnasCabecera, motivoParaNoConvertir, planFacturaNoFiscal, polizaDeLaFactura,
  type CapturaFactura, type CatalogoUD12, type DireccionCliente, type TicketParaConvertir,
} from './factura-no-fiscal.armador';

const T20448: TicketParaConvertir = {
  sucursal: '03', caja: 1, folio: '0020448', fecha: '2026-03-13', estado: 'A', total: 52.13, iva: 7.19, ieps: 0, saldo: 52.13,
  cliente: 'CONTADO', renglones: [{ renglon: 1, sku: '17086', cantidad: 1, pendiente: 1, costo: 41.38 }],
};
const CONTADO: DireccionCliente = { calle: 'PINO SUAREZ', ciudad: 'LA PIEDAD', estado: 'MICHOACAN', cp: '59300' };
const CAP: CapturaFactura = { folio: '0000437', usuario: 'PRUEBA', fechaCaptura: '2026-12-01', hora: '12:46' };

describe('[CSU.38] el plan reproduce UD1201-0000437', () => {
  const r = planFacturaNoFiscal(T20448, CATALOGO_UD12_MEDIDO, CONTADO, CAP);
  if (!r.ok) throw new Error(r.motivo);
  const p = r.plan;

  it('la cabecera: las 30 columnas que Kepler cambia, con la fecha del ticket y la dirección del cliente', () => {
    expect(p.cabecera).toEqual({
      c4: 12, c5: 1, c6: '0000437', c9: '2026-03-13', c19: '0', c20: '0', c21: '0', c31: 'Fac',
      c33: 'PINO SUAREZ', c34: 'LA PIEDAD', c35: 'MICHOACAN 59300', c36: 'D', c37: 10, c38: 1, c39: '0020448',
      c41: '2000-01-01', c42: 52.13, c43: 'N', c44: '', c62: '', c63: 'UD1201-', c67: 'PRUEBA', c68: '2026-12-01', c69: '12:46',
      c80: '', c83: '', c84: '', c85: '', c86: '', c87: '', c88: '', c92: '', c97: '',
    });
    // 30 medidas + c5 (la serie de la UD1201 es 1; en un ticket de la caja 1 coincide y por eso no salió entre las 30)
    // + c86 [CSU.46]: el sexto medio de pago, vacío en la factura como los otros cinco (en la 03 el ticket ya lo traía vacío).
    // + c92 [CSU.46]: vacía en las 7,980 conversiones de Kepler desde el 1-sep (en la 03 el ticket ya la traía vacía).
    expect(Object.keys(p.cabecera)).toHaveLength(33);
  });

  it('D5: los importes no se pisan, se quedan los del ticket', () => {
    expect(p.cabecera).not.toHaveProperty('c14');
    expect(p.cabecera).not.toHaveProperty('c15');
    expect(p.cabecera).not.toHaveProperty('c16');
  });

  it('el renglón: su liga al renglón del ticket, la cantidad pendiente y facturada, la fecha y el costo', () => {
    expect(p.renglones).toEqual([{ renglon: 1, columnas: {
      c4: 12, c5: 1, c6: '0000437', c19: 'D', c20: 10, c21: 1, c22: '0020448', c23: 1, c24: 1, c31: 1, c32: '2026-03-13', c50: 41.38,
    } }]);
  });

  it('el ticket se cierra sólo si sigue como se leyó', () => {
    expect(p.cierreTicket).toEqual({
      cabecera: { c42: 0, c43: 'F' }, esperado: { c43: 'A', c42: 52.13 }, renglones: [{ renglon: 1, c24: 0, esperado_c24: 1 }],
    });
  });

  it('la póliza de diario de MARZO (la fecha del ticket), sin el renglón del IEPS en cero', () => {
    expect(p.tablaPoliza).toBe('kdc22603');
    expect(p.poliza.tipo).toBe('D');
    expect(p.poliza.renglones.map((x) => [x['c10'], x['c3'], x['c4'], x['c5']])).toEqual([
      [1, '115', 'C', 52.13], [2, '205-001', 'A', 7.19], [3, '401-001', 'A', 44.94],
    ]);
    expect(p.poliza.renglones[0]).toMatchObject({
      c2: '2026-03-13', c6: 'CONTADO', c8: 'D', c9: 52.13, c14: '03', c15: 'U', c16: 'D', c17: '12', c18: '1', c19: '0000437', c23: '0',
    });
  });

  it('kdc126: cada cuenta y su mayor, igual que la foto de marzo', () => {
    expect(p.kdc126).toEqual([
      { cuenta: '115', cargo: 52.13, abono: 0 },
      { cuenta: '205', abono: 7.19, cargo: 0 },
      { cuenta: '205-001', abono: 7.19, cargo: 0 },
      { cuenta: '401', abono: 44.94, cargo: 0 },
      { cuenta: '401-001', abono: 44.94, cargo: 0 },
    ]);
  });
});

describe('[CSU.38] la póliza con IEPS: UD1201-0000431 (7.06 = 0.52 IEPS + 6.54)', () => {
  it('sin IVA, el IEPS va a 205-002 y no se escribe el renglón de IVA', () => {
    const t = { ...T20448, total: 7.06, iva: 0, ieps: 0.52, saldo: 7.06 };
    expect(polizaDeLaFactura(t, CATALOGO_UD12_MEDIDO, '0000431').renglones.map((x) => [x['c3'], x['c4'], x['c5']])).toEqual([
      ['115', 'C', 7.06], ['205-002', 'A', 0.52], ['401-001', 'A', 6.54],
    ]);
  });
});

describe('[CSU.38] lo que no es lo medido no se escribe', () => {
  const caso = (t: Partial<TicketParaConvertir>, cat: CatalogoUD12 = CATALOGO_UD12_MEDIDO, cap = CAP) =>
    motivoParaNoConvertir({ ...T20448, ...t }, { ...cat }, cap);

  it('un catálogo de la U-D-12 distinto (otra cuenta, o que afecte cartera) → no', () => {
    expect(caso({}, { ...CATALOGO_UD12_MEDIDO, ventas: '401-002' })).toMatch(/no es el medido/);
    expect(caso({}, { ...CATALOGO_UD12_MEDIDO, afectaCartera: true })).toMatch(/cartera sí/);
  });

  it('un ticket que ya no está en A ni N → no', () => {
    expect(caso({ estado: 'F' })).toMatch(/«F»/);
  });

  it('un renglón que no está pendiente completo → no', () => {
    expect(caso({ renglones: [{ renglon: 1, sku: '17086', cantidad: 2, pendiente: 1, costo: 1 }] })).toMatch(/Renglones no pendientes/);
  });

  it('el saldo distinto del total, o un subtotal que no es positivo → no', () => {
    expect(caso({ saldo: 50 })).toMatch(/saldo/);
    expect(caso({ iva: 52.13 })).toMatch(/subtotal/);
  });

  it('folio, fecha u hora mal formados → no', () => {
    expect(caso({}, CATALOGO_UD12_MEDIDO, { ...CAP, folio: '437' })).toMatch(/Folio/);
    expect(caso({ fecha: '13/03/2026' })).toMatch(/Fecha del ticket/);
    expect(caso({}, CATALOGO_UD12_MEDIDO, { ...CAP, hora: '12:46:01' })).toMatch(/captura/);
  });

  it('sin renglones → no', () => {
    expect(caso({ renglones: [] })).toMatch(/no tiene renglones/);
  });

  it('el plan negado no trae plan', () => {
    const r = planFacturaNoFiscal({ ...T20448, estado: 'F' }, CATALOGO_UD12_MEDIDO, CONTADO, CAP);
    expect(r.ok).toBe(false);
  });

  it('la dirección se arma como Kepler: estado y código postal en c35', () => {
    expect(columnasCabecera(T20448, { calle: ' X ', ciudad: 'Y', estado: 'JALISCO', cp: '47000' }, CAP)).toMatchObject({ c33: 'X', c35: 'JALISCO 47000' });
  });
});
