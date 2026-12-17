import { validarPagos } from '@megadulces/contracts/finance/validacion-pago';
import {
  RX_COMISION, RX_COMPRA_CON_TARJETA, RX_RECIBO_DE_LUZ, claseDeCargo, sqlEsComision, sqlEsPagoDeContrato, sqlPudoSerSuSalida,
} from './comision-o-tarjeta';
import { SQL_YA_SALIO_DEL_BANCO } from './debe-menos';
import { casaConElPago, decidirPagosPorElBanco, gruposQueCasan, segunLaDescarga, type PagoPendiente, type SalidaBanco } from './pago-por-el-banco';
import { SQL_PENDIENTES_POR_EL_BANCO, SQL_RECLAMANTES_DE_LA_DESCARGA } from './pago-por-el-banco.sql';
import { SQL_LIBERADOS_QUE_SALIERON, SQL_SALIDA_DE_BANCO } from './pagos-vencidos.sql';
import { SQL_SALIDA_QUE_LO_PAGO } from './salio-antes-de-cambiar';
import { SQL_PAGOS_A_VALIDAR } from './validacion-pago.sql';

/**
 * `[PGP.263]` D1. Los textos son las formas que escribe cada banco (leídas en prod el 2026-12-16), con los números, los
 * importes y los nombres cambiados: el testigo es la forma del concepto, no la persona ni la cifra.
 */
const COMISIONES = [
  'APLI TASA DE DES DEBITO/000000000 TERMINALES PUNTO DE VENTA',
  'APLI TASA DE DES CREDITO/000000000 TERMINALES PUNTO DE VENTA',
  'COMISION 00000000DAPLICACION DE TASAS DE DESCUENTO',
  'Comisión por transferencia',
  'COM VTAS CREDITO', 'COM. SERV BANCA', 'COM SERV BBVA NET CAS/00000000', 'COM MEMBRESIA TRANSACC ESP',
  'COBRO POR TASA DE DESCUENTO', 'SERV BANCA INTERNET/OPS SERV BCA IN', 'SERV BANCA INTERNT/IVA COM SERV',
  'CUOTA AFILIACION TPV', 'MEMBRESIA ESP', 'RENTA DE TERMINAL', 'RENTA TPV',
  'IVA', 'IVA COMISION', 'IVA TASA DE DESCUENTO', 'IVA POR COMISIONES', 'I V A POR COMISIONES', 'COBRO IVA',
  '  iva comision',
];
const TARJETA = [
  'Compra - Disposicion por POS por (100.00) mxn en TIENDA DE PRUEBA | 0000',
  '"COMPRA - DISPOSICION POR POS POR (1,000.00) MXN EN TIENDA',
];
const PAGOS_REALES = [
  // Banorte escribe «IVA:» y «COMISION» DENTRO del concepto de una transferencia: sin ancla, quedaba fuera.
  'TRASPASO A CUENTA DE TERCEROS 0000000000 A LA CUENTA: 0000000000 AL RFC: XXX000000XX0 IVA: 000000000000.00',
  'SPEI ENVIADO BANCO/0000000000 000 0000000pago comision',
  'COMPRA ORDEN DE PAGO SPEI 000000 =REFERENCIA CTA/CLABE: 000000000000000000, BENEF:Proveedor SA',
  'COMISION FEDERAL DE ELECTRICIDAD', '"Comisión Federal de Electricidad',
  'COMERCIALIZADORA DE PRUEBA', 'COMPRA DE MERCANCIA', 'PAGO DE IVA 0000', 'IVAN PEREZ', 'RENTA DE BODEGA',
  'Doc. Pagado por Camara de Compensacion por (100.00) mxn numero de cheque | 5384 | Recibo',
];

const HOY = '2026-12-16';
const p = (o: Partial<PagoPendiente> = {}): PagoPendiente => ({ id: 'p1', dia: '2026-12-10', importe: 500, metodo: null, ...o });
const s = (o: Partial<SalidaBanco> = {}): SalidaBanco => ({ id: 's1', cuenta_id: 'bbva', fecha: '2026-12-10', importe: 500, concepto: COMISIONES[0], ...o });
const SPEI = 'SPEI ENVIADO BANCO/0000000000 000 0000000';

describe('[PGP.263] qué es una comisión del banco o una compra con tarjeta', () => {
  it.each(COMISIONES)('comisión: %s', (c) => expect(claseDeCargo(c)).toBe('comision'));
  it.each(TARJETA)('compra con tarjeta: %s', (c) => expect(claseDeCargo(c)).toBe('tarjeta'));
  it.each(PAGOS_REALES)('⛔ ninguna de las dos: %s', (c) => expect(claseDeCargo(c)).toBeNull());
  it('sin concepto no se afirma', () => {
    for (const c of [null, undefined, '']) expect(claseDeCargo(c)).toBeNull();
  });

  it('⛔ la expresión sirve igual en JS y en Postgres, dentro de una consulta de knex', () => {
    for (const rx of [RX_COMISION, RX_COMPRA_CON_TARJETA, RX_RECIBO_DE_LUZ]) {
      expect(rx).not.toContain('?');
      expect(rx).not.toContain('\\');
      expect(rx).not.toContain("'");
      expect(rx.startsWith('^')).toBe(true);
    }
    for (const sql of [sqlEsComision('b.concept'), sqlEsPagoDeContrato('a.id'), sqlPudoSerSuSalida('b.concept', 'a.id')]) expect(sql).not.toContain('?');
  });
  it('la consulta usa las MISMAS expresiones y no pierde las salidas sin concepto', () => {
    expect(sqlEsComision('b.concept'))
      .toBe(`(coalesce(b.concept, '') ~* '${RX_COMISION}' AND coalesce(b.concept, '') !~* '${RX_RECIBO_DE_LUZ}')`);
  });
});

describe('[PGP.263] una comisión o una compra con tarjeta no paga a un proveedor', () => {
  it('⭐ el mismo importe y el mismo día no alcanzan', () => {
    expect(decidirPagosPorElBanco([p()], [s({ concepto: SPEI })], HOY).get('p1')?.estado).toBe('probado');
    expect(decidirPagosPorElBanco([p()], [s()], HOY).get('p1')?.estado).toBe('sin_salida');
    expect(decidirPagosPorElBanco([p()], [s({ concepto: TARJETA[0] })], HOY).get('p1')?.estado).not.toBe('probado');
  });
  it('⭐ con una compra con tarjeta no se afirma que no salió: se dice que hay que revisarla', () => {
    const d = decidirPagosPorElBanco([p()], [s({ concepto: TARJETA[0] })], HOY).get('p1');
    expect(d).toMatchObject({ estado: 'disputada', motivo: expect.stringContaining('compra con tarjeta') });
    for (const fuera of [{ importe: 502 }, { fecha: '2026-12-14' }]) {
      expect(decidirPagosPorElBanco([p()], [s({ concepto: TARJETA[0], ...fuera })], HOY).get('p1')?.estado).toBe('sin_salida');
    }
  });
  it('la transferencia de verdad ya no se disputa con la comisión ni con la tarjeta, de la misma cuenta o de otra', () => {
    for (const concepto of [COMISIONES[0], TARJETA[0]]) for (const cuenta_id of ['bbva', 'banorte']) {
      const d = decidirPagosPorElBanco([p()], [s({ cuenta_id, concepto }), s({ id: 'spei', concepto: SPEI })], HOY).get('p1');
      expect(d).toMatchObject({ estado: 'probado', movimiento_id: 'spei' });
    }
  });
  it('el recibo de luz y la salida sin concepto se siguen casando', () => {
    for (const concepto of ['COMISION FEDERAL DE ELECTRICIDAD', null, undefined]) {
      expect(casaConElPago(p(), s({ concepto }))).toBe(true);
    }
  });
  it('⭐ el cargo de un contrato SÍ se paga con su comisión, y el pago de al lado no se la pelea', () => {
    const d = decidirPagosPorElBanco([p({ id: 'contrato', de_contrato: true }), p({ id: 'otro', de_contrato: false })], [s()], HOY);
    expect(d.get('contrato')).toMatchObject({ estado: 'probado', movimiento_id: 's1' });
    expect(d.get('otro')?.estado).toBe('sin_salida');
  });
  it('varias comisiones con la misma referencia no suman un pago', () => {
    const partes = [s({ importe: 200, concepto: 'COMISION TPV 123456' }), s({ id: 's2', importe: 300, concepto: 'COMISION TPV 123456' })];
    expect(gruposQueCasan(p(), partes)).toEqual([]);
    expect(gruposQueCasan(p(), partes.map((x) => ({ ...x, concepto: 'SPEI ENVIADO 123456' })))).toHaveLength(1);
  });
  it('la descarga dice lo mismo que el libro', () => {
    const cob = [{ cuenta_id: 'bbva', cuenta: 'BBVA', hasta: HOY }];
    const r = { ...p(), status: 'pending', cuenta_planeada: null };
    expect(segunLaDescarga([r], [s()], cob, HOY).get('p1')?.estado).toBe('sin_salida');
    expect(segunLaDescarga([r], [s({ concepto: SPEI })], cob, HOY).get('p1')?.estado).toBe('salio');
    expect(segunLaDescarga([r], [s({ concepto: TARJETA[0] })], cob, HOY).get('p1')).toMatchObject({ estado: 'no_decide', motivo: expect.stringContaining('compra con tarjeta') });
  });
});

describe('[PGP.263] «Pagado» no se valida con una comisión', () => {
  const base = { comprobantes: [{ id: 'c1', cuenta_id: 'bbva', fecha: '2026-12-10', importe: 500 }], cargado_hasta: new Map([['bbva', HOY]]) };
  const pago = { id: 'p1', dia: '2026-12-10', importe: 500, cuenta_id: 'bbva', metodo: 'transferencia' };
  const mov = (o: object = {}) => ({ id: 'm1', cuenta_id: 'bbva', fecha: '2026-12-10', importe: 500, ...o });

  it('⭐ la comisión no prueba el pago ni estorba a la transferencia con su comprobante', () => {
    expect(validarPagos({ ...base, pagos: [pago], movimientos: [mov({ cargo: 'comision' })] }).get('p1')?.estado).toBe('sin_movimiento');
    for (const cargo of ['comision', 'tarjeta'] as const) {
      expect(validarPagos({ ...base, pagos: [pago], movimientos: [mov({ cargo }), mov({ id: 'spei', cargo: null })] }).get('p1'))
        .toMatchObject({ estado: 'validado', movimiento_id: 'spei', comprobante_id: 'c1' });
    }
  });
  it('con una compra con tarjeta no se dice «No aparece en el banco»: se pide revisarla', () => {
    expect(validarPagos({ ...base, pagos: [pago], movimientos: [mov({ cargo: 'tarjeta' })] }).get('p1'))
      .toMatchObject({ estado: 'discrepa', movimiento_id: null, motivo: expect.stringContaining('compra con tarjeta') });
    expect(validarPagos({ ...base, pagos: [pago], movimientos: [mov({ cargo: 'tarjeta', cuenta_id: 'otra' })] }).get('p1')?.estado).toBe('sin_movimiento');
  });
  it('el cargo de un contrato sí la encuentra', () => {
    expect(validarPagos({ ...base, comprobantes: [], pagos: [{ ...pago, de_contrato: true }], movimientos: [mov({ cargo: 'comision' })] }).get('p1'))
      .toMatchObject({ estado: 'falta_comprobante', movimiento_id: 'm1' });
  });
});

describe('[PGP.263] los candados que protegen dejan fuera la comisión y siguen contando la tarjeta', () => {
  const veces = (sql: string, parte: string) => sql.split(parte).length - 1;

  it('las que deciden en la función pura traen si el pago es de un contrato', () => {
    for (const sql of [SQL_PENDIENTES_POR_EL_BANCO, SQL_RECLAMANTES_DE_LA_DESCARGA, SQL_PAGOS_A_VALIDAR]) {
      expect(sql).toContain(`${sqlEsPagoDeContrato('a.id')} AS de_contrato`);
    }
  });
  it('vencidos: libro y descarga con la excepción del contrato, y los grupos sin comisiones', () => {
    for (const x of ['b.concept', 's.concept']) {
      expect(veces(SQL_SALIDA_DE_BANCO, sqlPudoSerSuSalida(x, 'p.id'))).toBe(1);
      expect(veces(SQL_LIBERADOS_QUE_SALIERON, sqlPudoSerSuSalida(x, 'a.id'))).toBe(1);
    }
    expect(veces(SQL_SALIDA_DE_BANCO, `AND NOT ${sqlEsComision('g.concept')}`)).toBe(1);
  });
  it('«ya salió» antes de cancelar, marcar fallido o mover: los tres testigos', () => {
    for (const x of ['b.concept', 's.concept']) expect(veces(SQL_SALIDA_QUE_LO_PAGO, sqlPudoSerSuSalida(x, 'p.pago'))).toBe(1);
    expect(veces(SQL_SALIDA_QUE_LO_PAGO, `AND NOT ${sqlEsComision('g.concept')}`)).toBe(1);
  });
  it('⛔ ninguno quita la compra con tarjeta: pudo ser la salida del pago, y soltarlo lo pagaría dos veces', () => {
    for (const sql of [SQL_SALIDA_DE_BANCO, SQL_LIBERADOS_QUE_SALIERON, SQL_SALIDA_QUE_LO_PAGO, SQL_YA_SALIO_DEL_BANCO]) {
      expect(sql).not.toContain(RX_COMPRA_CON_TARJETA);
      expect(sql).not.toContain('compra - dispos');
    }
  });
  it('ajustar al saldo: libro y descarga', () => {
    for (const x of ['b.concept', 's.concept']) expect(veces(SQL_YA_SALIO_DEL_BANCO, `AND NOT ${sqlEsComision(x)}`)).toBe(1);
    expect(veces(SQL_YA_SALIO_DEL_BANCO, '?')).toBe(8);
  });
});
