/**
 * `[NCC.R1]` Lo que la global facturó de más por piezas devueltas. Lo esperado sale de la cadena de Kepler descrita en FASE_NCC §1
 * y de cuentas a mano, no de este código. Contra prod, la misma regla dio los 91 tickets de `[CSU.GL.1]` al centavo y 107 de 107
 * contra el XML timbrado (globales de noviembre, medido el 2026-12-18): eso lo corre el guion de `[NCC.0.2]`.
 */
import { armarListaDeMas, deMasDelRenglon, desglosar, partesDeMas, type NotaDeGlobalCruda, type RenglonCrudo, type TicketDevueltoCrudo, type TomaCruda } from './global-de-mas';

const toma = (tipo: number, folio: string, fecha: string, cantidad: number): TomaCruda => ({
  tipo, folio, documento: `UD${String(tipo).padStart(2, '0')}01-${folio}`, fecha, cantidad, importe: null,
});
const global = (folio: string, fecha: string, cantidad: number) => toma(6, folio, fecha, cantidad);
const factura = (folio: string, fecha: string, cantidad: number) => toma(12, folio, fecha, cantidad);
/** Por omisión la caja devolvió lo que tomaron las globales (el caso de la noche de la devolución); si no, se dice. */
const renglon = (n: number, cantidad: number, importe: number, tomas: TomaCruda[], iva: string | null = '-16', ieps: number | null = 0,
  devuelto: number = tomas.filter((t) => t.tipo === 6).reduce((a, t) => a + Number(t.cantidad), 0)): RenglonCrudo => ({
  renglon: n, cantidad, importe, iva, ieps, devuelto, tomas,
});
const ticket = (folio: string, renglones: RenglonCrudo[], total = renglones.reduce((s, r) => s + Number(r.importe), 0)): TicketDevueltoCrudo => ({
  sucursal: '02', caja: 1, folio, fecha: '2026-11-10', total, notas: [`UA2501-${folio}`], renglones,
});

describe('deMasDelRenglon: la cuenta de [CSU.GL.1], en piezas', () => {
  it('la caja convirtió el renglón y devolvió 2 de 6: la global tomó esas 2 y las 2 son de más', () => {
    const d = deMasDelRenglon(renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), global('0000457', '2026-11-10', 2)]));
    expect([d.piezas, d.fraccion, d.repetido]).toEqual([2, 2 / 6, false]);
    expect(d.enGlobales.map((e) => [e.toma.folio, e.piezas])).toEqual([['0000457', 2]]);
  });

  it('la caja convirtió sólo 4 de 10 y devolvió 2: la global toma las 6 sin factura más las 2, y sólo las 2 son de más', () => {
    const d = deMasDelRenglon(renglon(1, 10, 100, [factura('0000100', '2026-11-10', 4), global('0000457', '2026-11-10', 8)], '-16', 0, 2));
    expect([d.piezas, d.porDevolucion]).toEqual([2, 2]);
  });

  it('dos facturas vivas del mismo renglón cubren una vez (eso es de [CSU.45], no de la global): sólo las 2 devueltas son de más', () => {
    const d = deMasDelRenglon(renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), factura('0000101', '2026-11-11', 6), global('0000457', '2026-11-10', 2)]));
    expect(d.piezas).toBe(2);
  });

  it('un renglón sin factura que la global tomó completo no es de más: es lo que debía llevar', () => {
    expect(deMasDelRenglon(renglon(1, 5, 50, [global('0000457', '2026-11-10', 5)])).piezas).toBe(0);
  });

  it('dos globales tomaron el mismo renglón: lo de más se carga a la más reciente y se marca repetido; sin devolución, nada es de la nota', () => {
    const d = deMasDelRenglon(renglon(1, 5, 50, [global('0000456', '2026-11-10', 5), global('0000457', '2026-11-11', 5)], '-16', 0, 0));
    expect([d.piezas, d.porDevolucion, d.repetido]).toEqual([5, 0, true]);
    expect(d.enGlobales.map((e) => [e.toma.folio, e.piezas, e.devolucion])).toEqual([['0000457', 5, 0]]);
  });

  it('la global de la noche tomó las 2 devueltas y otra las repitió: la devolución es de la primera, la repetición va aparte', () => {
    const d = deMasDelRenglon(renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), global('0000456', '2026-11-10', 2), global('0000457', '2026-11-11', 2)], '-16', 0, 2));
    expect([d.piezas, d.porDevolucion, d.repetido]).toEqual([4, 2, false]);
    expect(d.enGlobales.map((e) => [e.toma.folio, e.piezas, e.devolucion])).toEqual([['0000457', 2, 0], ['0000456', 2, 2]]);
  });

  it('la caja capturó 20 piezas devueltas de un renglón de 6: la global facturó 20 y las 20 son de más (FASE_NCC §1)', () => {
    const d = deMasDelRenglon(renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), global('0000457', '2026-11-10', 20)], '-16', 0, 20));
    expect([d.piezas, d.porDevolucion, d.repetido]).toEqual([20, 20, true]);
  });
});

describe('partesDeMas: el dinero es la parte del total del ticket, como el XML', () => {
  it('2 de 6 piezas de un renglón de $60 con IVA son $20, y el renglón que nadie devolvió no suma', () => {
    const t = ticket('0001', [
      renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), global('0000457', '2026-11-10', 2)]),
      renglon(2, 1, 40, [factura('0000100', '2026-11-10', 1)]),
    ]);
    const [p] = partesDeMas([t], '2026-11-01', '2026-11-30');
    expect([p.global.folio, p.piezas, p.importe]).toEqual(['0000457', 2, 20]);
  });

  it('el total del ticket manda sobre la suma de sus renglones (`e` de [CSU.GL.1]): $100.10 en renglones de $100', () => {
    const t = ticket('0002', [renglon(1, 1, 100, [factura('0000101', '2026-11-10', 1), global('0000457', '2026-11-10', 1)])], 100.1);
    expect(partesDeMas([t], '2026-11-01', '2026-11-30')[0].importe).toBe(100.1);
  });

  it('una global fuera del periodo no entra: su nota va en otro mes', () => {
    const t = ticket('0003', [renglon(1, 1, 100, [factura('0000102', '2026-10-31', 1), global('0000400', '2026-10-31', 1)])]);
    expect(partesDeMas([t], '2026-11-01', '2026-11-30')).toEqual([]);
  });

  it('una global que repitió el renglón además de la devolución: la nota lleva sólo lo devuelto y lo repetido se informa aparte', () => {
    // [NCC.0.6]: la global tomó las 2 devueltas dos veces (4). Lo devuelto, $20; lo repetido, $20; juntos, lo de [CSU.GL.1].
    const t = ticket('0009', [renglon(1, 6, 60, [factura('0000100', '2026-11-10', 6), global('0000457', '2026-11-10', 2), global('0000457', '2026-11-10', 2)], '-16', 0, 2)]);
    const [p] = partesDeMas([t], '2026-11-01', '2026-11-30');
    expect([p.global.folio, p.piezas, p.importe, p.importeRepetido, p.repetido]).toEqual(['0000457', 2, 20, 20, false]);
    const [g] = armarListaDeMas([p], []).globales;
    expect([g.importe, g.por_tasa.map((x) => x.total)]).toEqual([20, [20]]);
  });

  it('pura repetición, sin nada devuelto de ese renglón: no entra en la lista', () => {
    const t = ticket('0010', [renglon(1, 5, 50, [global('0000456', '2026-11-10', 5), global('0000457', '2026-11-11', 5)], '-16', 0, 0)]);
    const partes = partesDeMas([t], '2026-11-01', '2026-11-30');
    expect(partes.map((p) => [p.importe, p.importeRepetido])).toEqual([[0, 50]]);
    expect(armarListaDeMas(partes, [])).toEqual({ meses: [], globales: [], tickets: [] });
  });

  it('el importe se redondea por ticket: 1 de 3 piezas de $10 son $3.33', () => {
    const t = ticket('0004', [renglon(1, 3, 10, [factura('0000103', '2026-11-10', 3), global('0000457', '2026-11-10', 1)])]);
    expect(partesDeMas([t], '2026-11-01', '2026-11-30')[0].importe).toBe(3.33);
  });
});

describe('desglosar: como Kepler, desde la base', () => {
  it('$125.28 con IEPS 8 % e IVA 16 % son base $100, IEPS $8 e IVA $17.28 (el IVA va sobre base más IEPS)', () => {
    expect(desglosar(new Map([['16|8', 125.28]]))).toEqual([{ iva: 16, ieps: 8, base: 100, impuesto_ieps: 8, impuesto_iva: 17.28, total: 125.28 }]);
  });

  it('$116 con IVA y $50 sin impuestos van en dos tasas', () => {
    expect(desglosar(new Map([['16|0', 116], ['0|0', 50]])).map((x) => [x.iva, x.ieps, x.base, x.total])).toEqual([[0, 0, 50, 50], [16, 0, 100, 116]]);
  });

  it('una tasa que no es de la casa no se toma por cero: el dinero se sabe, el desglose no', () => {
    const t = ticket('0005', [renglon(1, 1, 116, [factura('0000104', '2026-11-10', 1), global('0000457', '2026-11-10', 1)], '-15')]);
    const [g] = armarListaDeMas(partesDeMas([t], '2026-11-01', '2026-11-30'), []).globales;
    expect(g.importe).toBe(116);
    expect(g.por_tasa).toEqual([{ iva: null, ieps: null, base: null, impuesto_ieps: null, impuesto_iva: null, total: 116 }]);
  });
});

describe('armarListaDeMas: por global y por sucursal y mes', () => {
  const t1 = ticket('0006', [renglon(1, 2, 116, [factura('0000105', '2026-11-10', 2), global('0000457', '2026-11-10', 2)])]);
  const t2 = ticket('0007', [renglon(1, 1, 58, [factura('0000106', '2026-11-10', 1), global('0000457', '2026-11-10', 1)])]);
  const t3 = ticket('0008', [renglon(1, 1, 50, [factura('0000107', '2026-11-12', 1), global('0000460', '2026-11-12', 1)], '0')]);
  const partes = partesDeMas([t1, t2, t3], '2026-11-01', '2026-11-30');
  const cita = (folio: string, total = 174, nota = '0000001'): NotaDeGlobalCruda => ({
    documento: `02UD0601-${folio}`, uuid: `A1B2C3D4-0000-0000-0000-00000${folio}`, nota_serie: '02UA2601', nota_folio: nota,
    nota_uuid: `F0F0F0F0-0000-0000-0000-00000${nota}`, nota_fecha: '2026-12-20', nota_total: total,
  });

  it('la global suma sus tickets, con su folio fiscal y la nota que ya la cita y la compensa', () => {
    const { globales } = armarListaDeMas(partes, [cita('0000457')]);
    expect(globales.map((g) => [g.folio, g.tickets, g.importe, g.uuid, g.estado, g.notas.map((n) => n.folio), g.grupo && [g.grupo.globales, g.grupo.notas, g.grupo.total, g.grupo.falta]])).toEqual([
      ['0000457', 2, 174, 'A1B2C3D4-0000-0000-0000-000000000457', 'compensada', ['0000001'], [1, 1, 174, 0]],
      ['0000460', 1, 50, null, 'falta', [], null],
    ]);
  });

  it('una nota por $1 que cita la global no la compensa: «no alcanza», en su propio renglón del mes y fuera de la nota por mes', () => {
    const { globales, meses } = armarListaDeMas(partes, [cita('0000457', 1)]);
    expect(globales[0]).toMatchObject({ folio: '0000457', estado: 'no_alcanza', grupo: { total: 1, falta: 173 } });
    expect(meses.map((m) => [m.estado, m.importe])).toEqual([['falta', 50], ['no_alcanza', 174]]);
  });

  it('la nota dice cuántos comprobantes cita que no están en esta lista', () => {
    const otra = { ...cita('0000457'), nota_relacionados: 3 };
    expect(armarListaDeMas(partes, [otra]).globales[0]).toMatchObject({ estado: 'compensada', notas: [{ cita_fuera: 2 }] });
    expect(armarListaDeMas(partes, [{ ...cita('0000457'), nota_relacionados: 1 }]).globales[0].notas[0].cita_fuera).toBe(0);
  });

  it('una global con el CFDI cancelado no da folio fiscal para copiar ni toma notas: va aparte y no entra en la nota por mes', () => {
    const { globales, meses } = armarListaDeMas(partes, [{ ...cita('0000457'), estatus_sat: 'cancelado' }]);
    expect(globales[0]).toMatchObject({ folio: '0000457', uuid: null, cfdi_cancelado: true, estado: 'cfdi_cancelado', notas: [], grupo: null });
    expect(globales[1]).toMatchObject({ folio: '0000460', uuid: null, cfdi_cancelado: false, estado: 'falta' });
    expect(meses.map((m) => [m.estado, m.importe])).toEqual([['falta', 50], ['cfdi_cancelado', 174]]);
  });

  it('de una global con un CFDI cancelado y otro vigente gana el vigente, con sus notas; las que citan al cancelado no cuentan', () => {
    const cancelado = { ...cita('0000457', 174, '0000009'), uuid: 'A0000000-0000-0000-0000-000000000457', estatus_sat: 'cancelado' };
    const vigente = { ...cita('0000457', 100, '0000001'), estatus_sat: 'vigente' };
    for (const filas of [[cancelado, vigente], [vigente, cancelado]]) {
      expect(armarListaDeMas(partes, filas).globales[0]).toMatchObject({
        uuid: 'A1B2C3D4-0000-0000-0000-000000000457', cfdi_cancelado: false, estado: 'no_alcanza', notas: [{ folio: '0000001' }], grupo: { notas: 1, total: 100 },
      });
    }
  });

  it('la nota cancelada no compensa, y si está cancelado lo decide la norma fiscal: «Cancelado» con mayúscula también lo es', () => {
    expect(armarListaDeMas(partes, [{ ...cita('0000457'), nota_estatus_sat: 'Cancelado' }]).globales[0]).toMatchObject({ estado: 'falta', notas: [], grupo: null });
    expect(armarListaDeMas(partes, [{ ...cita('0000457'), estatus_sat: 'Cancelado' }]).globales[0]).toMatchObject({ estado: 'cfdi_cancelado', uuid: null });
  });

  it('un CFDI que el SAT todavía no verifica no está cancelado: la global da su folio y la nota compensa', () => {
    const sinVerificar = { ...cita('0000457'), estatus_sat: null, nota_estatus_sat: 'desconocido' };
    expect(armarListaDeMas(partes, [sinVerificar]).globales[0]).toMatchObject({ uuid: 'A1B2C3D4-0000-0000-0000-000000000457', cfdi_cancelado: false, estado: 'compensada' });
  });

  it('una nota por mes que cita dos globales alcanza si cubre las dos, con centavos de holgura por global', () => {
    const dos = [cita('0000457', 223.93), cita('0000460', 223.93)];
    expect(armarListaDeMas(partes, dos).globales.map((g) => [g.estado, g.grupo?.importe, g.grupo?.notas, g.grupo?.falta])).toEqual([['compensada', 224, 1, 0], ['compensada', 224, 1, 0]]);
    const corta = [cita('0000457', 223.9), cita('0000460', 223.9)];
    expect(armarListaDeMas(partes, corta).globales.map((g) => [g.estado, g.grupo?.falta])).toEqual([['no_alcanza', 0.1], ['no_alcanza', 0.1]]);
  });

  it('dos notas que citan la misma global se suman: juntas la compensan, y si no alcanzan dicen cuánto les falta a las dos', () => {
    const juntas = [cita('0000457', 100, '0000001'), cita('0000457', 74, '0000002')];
    expect(armarListaDeMas(partes, juntas).globales[0]).toMatchObject({ estado: 'compensada', grupo: { globales: 1, notas: 2, total: 174, falta: 0 } });
    const cortas = [cita('0000457', 100, '0000001'), cita('0000457', 70, '0000002')];
    expect(armarListaDeMas(partes, cortas).globales[0]).toMatchObject({ estado: 'no_alcanza', grupo: { notas: 2, total: 170, falta: 4 } });
    // La holgura es del grupo, no de una nota: 100 + 73.96 contra 174, con 6 centavos para una global.
    const casi = [cita('0000457', 100, '0000001'), cita('0000457', 73.96, '0000002')];
    expect(armarListaDeMas(partes, casi).globales[0]).toMatchObject({ estado: 'compensada', grupo: { total: 173.96, falta: 0 } });
  });

  it('las notas encadenadas por una global van en un solo grupo: una cita las dos globales y otra sólo una', () => {
    const cadena = [cita('0000457', 100, '0000001'), cita('0000460', 100, '0000001'), cita('0000460', 124, '0000002')];
    const { globales } = armarListaDeMas(partes, cadena);
    expect(globales.map((g) => [g.estado, g.notas.length, g.grupo?.globales, g.grupo?.notas, g.grupo?.importe, g.grupo?.total])).toEqual([
      ['compensada', 1, 2, 2, 224, 224], ['compensada', 2, 2, 2, 224, 224],
    ]);
    expect(globales[0].grupo?.id).toBe(globales[1].grupo?.id);
    expect(globales[1].notas.map((n) => n.cita_fuera)).toEqual([0, 0]);
  });

  it('el mes va en un renglón por estado: lo que falta compensar, con su propio desglose, y lo compensado', () => {
    const { meses } = armarListaDeMas(partes, [cita('0000457')]);
    expect(meses.map((m) => [m.mes, m.estado, m.globales, m.tickets, m.importe])).toEqual([['2026-11', 'falta', 1, 1, 50], ['2026-11', 'compensada', 1, 2, 174]]);
    expect(meses[0].por_tasa.map((x) => [x.iva, x.base, x.total])).toEqual([[0, 50, 50]]);
    expect(meses[1].por_tasa.map((x) => [x.iva, x.base, x.total])).toEqual([[16, 150, 174]]);
  });

  it('sin notas, el mes es un solo renglón que suma todas sus globales', () => {
    const { meses } = armarListaDeMas(partes, []);
    expect(meses.map((m) => [m.estado, m.globales, m.tickets, m.importe])).toEqual([['falta', 2, 3, 224]]);
    expect(meses[0].por_tasa.map((x) => [x.iva, x.base, x.total])).toEqual([[0, 50, 50], [16, 150, 174]]);
  });

  it('cada ticket dice su devolución, su factura y su global', () => {
    const { tickets } = armarListaDeMas(partes, []);
    expect(tickets[0]).toMatchObject({ folio: '0006', notas: ['UA2501-0006'], facturas: ['UD1201-0000105'], global: '0000457', importe: 116, importe_repetido: 0, repetido: false });
  });
});
