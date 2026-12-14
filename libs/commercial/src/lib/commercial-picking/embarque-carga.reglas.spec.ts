import { codigoDeBulto, folioDeEtiqueta, leerCodigoBulto, leerCodigoPosicion } from '@megadulces/contracts';
import {
  bultosDelPedido,
  decidirAcomodo,
  decidirAsignar,
  decidirEscaneo,
  decidirQuitar,
  decidirTerminar,
  llaveBulto,
  ordenDeCarga,
  resumenCarga,
  type CandidatoAcomodo,
  type PedidoEnCarga,
} from './embarque-carga.reglas';

/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` Las reglas de la carga por escaneo, con números de piso. Cada regla tiene un caso
 * que debe fallar (ley 16): se rompió a propósito una vez y la prueba salió roja (ver el reporte del cierre).
 */

const PEDIDO = 'UD4001-0002840';
const OTRO = 'UD4001-0002841';

/** Un pedido de 2 cerradas y 1 caja P (P1): «1/3», «2/3», «3/3 · P1». */
const bultos = bultosDelPedido(PEDIDO, 2, [1]);
const enCarga = (arriba: Array<[string, number]> = []): PedidoEnCarga => ({ check_id: 'chk-1', order_code: PEDIDO, bultos, arriba: new Map(arriba) });
const lee = (tipo: 'C' | 'P', n: number, orderCode = PEDIDO) => leerCodigoBulto(codigoDeBulto(orderCode, tipo, n));

describe('[GP.ST.6] la etiqueta del bulto', () => {
  it('se lee de vuelta lo que el checado imprime: folio de 7, tipo y número', () => {
    expect(codigoDeBulto(PEDIDO, 'C', 3)).toBe('000284020003');
    expect(codigoDeBulto(PEDIDO, 'P', 1)).toBe('000284010001');
    expect(lee('C', 3)).toEqual({ ok: true, folio: '0002840', tipo: 'C', numero: 3, codigo: '000284020003' });
    expect(leerCodigoBulto(' 000284010001\n')).toMatchObject({ ok: true, tipo: 'P', numero: 1 });
  });

  it('NEGATIVA: lo que no es etiqueta de bulto se rechaza con motivo (corto, otro tipo, número cero, letras)', () => {
    expect(leerCodigoBulto('7501234567890').ok).toBe(false); // un EAN de producto
    expect(leerCodigoBulto('000284030001').ok).toBe(false); // tipo 3 no existe
    expect(leerCodigoBulto('000284020000').ok).toBe(false);
    expect(leerCodigoBulto('C07').ok).toBe(false);
    expect(leerCodigoBulto(null).ok).toBe(false);
  });

  it('el folio sale de la última parte del pedido, sus últimos 7 dígitos', () => {
    expect(folioDeEtiqueta('UD4001-0002840')).toBe('0002840');
    expect(folioDeEtiqueta('UD4001-123456789')).toBe('3456789');
    expect(folioDeEtiqueta('PD-42')).toBe('0000042');
  });

  it('la posición se lee como E01…E99 y nada más', () => {
    expect(leerCodigoPosicion('e3')).toBe('E03');
    expect(leerCodigoPosicion('E12')).toBe('E12');
    expect(leerCodigoPosicion('E00')).toBeNull();
    expect(leerCodigoPosicion('C07')).toBeNull();
    expect(leerCodigoPosicion('E100')).toBeNull();
  });
});

describe('[GP.ST.14] los bultos de un pedido se cuentan juntos', () => {
  it('cerradas primero, cajas P al final, con «n/N» de todos', () => {
    expect(bultos.map((b) => b.etiqueta)).toEqual(['1/3', '2/3', '3/3 · P1']);
    expect(bultos.map((b) => b.codigo)).toEqual([codigoDeBulto(PEDIDO, 'C', 1), codigoDeBulto(PEDIDO, 'C', 2), codigoDeBulto(PEDIDO, 'P', 1)]);
  });

  it('una caja P por triplicado es UN bulto; números repetidos no suman', () => {
    expect(bultosDelPedido(PEDIDO, 0, [2, 1, 2])).toHaveLength(2);
    expect(bultosDelPedido(PEDIDO, 0, [2, 1]).map((b) => b.etiqueta)).toEqual(['1/2 · P1', '2/2 · P2']);
  });

  it('sin bultos: lista vacía (no se inventan)', () => {
    expect(bultosDelPedido(PEDIDO, 0, [])).toEqual([]);
  });
});

describe('[GP.15.3] [GP.ST.6] escanear un bulto para subirlo', () => {
  const base = { estibasUnidad: 6, fuera: [] as never[] };

  it('⭐ sube el bulto del pedido asignado, a la estiba elegida', () => {
    const d = decidirEscaneo({ ...base, lectura: lee('C', 2), estiba: 4, enEstaCarga: [enCarga()] });
    expect(d).toMatchObject({ resultado: 'cargado', check_id: 'chk-1', estiba: 4 });
    expect(d.resultado === 'cargado' && d.bulto.etiqueta).toBe('2/3');
  });

  it('⭐ NEGATIVA: el mismo bulto dos veces no se cuenta dos veces', () => {
    const d = decidirEscaneo({ ...base, lectura: lee('C', 2), estiba: 1, enEstaCarga: [enCarga([[llaveBulto('C', 2), 4]])] });
    expect(d.resultado).toBe('ya_cargado');
    expect(d.mensaje).toContain('estiba 4');
  });

  it('⭐ NEGATIVA: el bulto de un pedido de otra unidad se avisa y no se cuenta', () => {
    const d = decidirEscaneo({ ...base, lectura: lee('C', 1, OTRO), estiba: 1, enEstaCarga: [], fuera: [{ order_code: OTRO, checado: true, otra_unidad: '12 · ABC1234' }] });
    expect(d.resultado).toBe('otra_unidad');
    expect(d.mensaje).toContain('12 · ABC1234');
  });

  it('NEGATIVA: un pedido checado sin unidad no sube (D19: se asigna antes)', () => {
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1, OTRO), estiba: 1, enEstaCarga: [], fuera: [{ order_code: OTRO, checado: true, otra_unidad: null }] }).resultado).toBe('sin_unidad');
  });

  it('NEGATIVA: sólo sube lo checado', () => {
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1, OTRO), estiba: 1, enEstaCarga: [], fuera: [{ order_code: OTRO, checado: false, otra_unidad: null }] }).resultado).toBe('sin_checar');
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1, OTRO), estiba: 1, enEstaCarga: [], fuera: [] }).resultado).toBe('no_encontrado');
  });

  it('NEGATIVA: un número de bulto que el pedido no tiene no se cuenta', () => {
    expect(decidirEscaneo({ ...base, lectura: lee('C', 3), estiba: 1, enEstaCarga: [enCarga()] }).resultado).toBe('no_es_del_pedido');
    expect(decidirEscaneo({ ...base, lectura: lee('P', 2), estiba: 1, enEstaCarga: [enCarga()] }).resultado).toBe('no_es_del_pedido');
  });

  it('NEGATIVA: la estiba es de la unidad (1…N); sin estibas dadas de alta no se carga', () => {
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1), estiba: 7, enEstaCarga: [enCarga()] }).resultado).toBe('estiba_invalida');
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1), estiba: 0, enEstaCarga: [enCarga()] }).resultado).toBe('estiba_invalida');
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1), estiba: null, enEstaCarga: [enCarga()] }).resultado).toBe('estiba_invalida');
    expect(decidirEscaneo({ ...base, estibasUnidad: null, lectura: lee('C', 1), estiba: 1, enEstaCarga: [enCarga()] }).resultado).toBe('estiba_invalida');
  });

  it('NEGATIVA: dos pedidos de la unidad con el mismo folio (otra serie): se dice, no se adivina', () => {
    const gemelo: PedidoEnCarga = { ...enCarga(), check_id: 'chk-2', order_code: 'UD4002-0002840' };
    expect(decidirEscaneo({ ...base, lectura: lee('C', 1), estiba: 1, enEstaCarga: [enCarga(), gemelo] }).resultado).toBe('ambiguo');
  });

  it('NEGATIVA: lo que no es etiqueta se rechaza antes que nada', () => {
    expect(decidirEscaneo({ ...base, lectura: leerCodigoBulto('7501234567890'), estiba: 1, enEstaCarga: [enCarga()] }).resultado).toBe('invalido');
  });
});

describe('[GP.ST.6] «Terminar carga»', () => {
  const pedidoDe2Tarimas = (cargados: boolean[]) => ({
    order_code: PEDIDO,
    bultos: cargados.map((c, i) => ({ etiqueta: `${i + 1}/${cargados.length}`, cargado: c })),
  });

  it('⭐ criterio del anexo: un pedido de 2 tarimas con sólo una escaneada no se puede terminar y dice cuál falta', () => {
    const r = resumenCarga([pedidoDe2Tarimas([true, false])]);
    expect(r).toMatchObject({ total: 2, cargados: 1, puede_terminar: false });
    expect(r.faltan).toEqual([`${PEDIDO}: 2/2`]);
    expect(decidirTerminar(true, r)).toMatchObject({ ok: false, status: 409 });
    expect(decidirTerminar(true, r).ok === false && decidirTerminar(true, r)).toMatchObject({ motivo: expect.stringContaining('2/2') });
  });

  it('con todo arriba se termina', () => {
    const r = resumenCarga([pedidoDe2Tarimas([true, true])]);
    expect(r.puede_terminar).toBe(true);
    expect(decidirTerminar(true, r)).toEqual({ ok: true });
  });

  it('NEGATIVA: sin pedidos no se termina; un pedido sin bultos tampoco; una carga ya terminada no se vuelve a terminar', () => {
    expect(resumenCarga([]).puede_terminar).toBe(false);
    expect(resumenCarga([{ order_code: PEDIDO, bultos: [] }])).toMatchObject({ puede_terminar: false, faltan: [`${PEDIDO}: no tiene bultos del checado`] });
    expect(decidirTerminar(false, resumenCarga([pedidoDe2Tarimas([true])])).ok).toBe(false);
  });
});

describe('[GP.15.2] asignar y quitar (D19)', () => {
  const chk = { status: 'checado', order_code: PEDIDO, mismo_almacen: true };

  it('asigna un checado libre; repetirlo no duplica', () => {
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: chk, enCarga: null })).toEqual({ ok: true, accion: 'asignar' });
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: chk, enCarga: { load_id: 'L1', unidad: 'U1' } })).toEqual({ ok: true, accion: 'ya_estaba' });
  });

  it('NEGATIVA: no se asigna lo no checado, lo de otra sucursal, lo que ya va en otra unidad, ni a una carga terminada', () => {
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: { ...chk, status: 'en_checado' }, enCarga: null })).toMatchObject({ ok: false, status: 409 });
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: { ...chk, mismo_almacen: false }, enCarga: null })).toMatchObject({ ok: false, status: 404 });
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: null, enCarga: null })).toMatchObject({ ok: false, status: 404 });
    expect(decidirAsignar({ cargaAbierta: true, loadId: 'L1', checado: chk, enCarga: { load_id: 'L2', unidad: 'U2' } })).toMatchObject({ ok: false, motivo: expect.stringContaining('U2') });
    expect(decidirAsignar({ cargaAbierta: false, loadId: 'L1', checado: chk, enCarga: null }).ok).toBe(false);
  });

  it('quitar sólo sin bultos arriba', () => {
    expect(decidirQuitar(true, 0, PEDIDO)).toEqual({ ok: true });
    expect(decidirQuitar(true, 2, PEDIDO)).toMatchObject({ ok: false, motivo: expect.stringContaining('2 bultos') });
    expect(decidirQuitar(false, 0, PEDIDO).ok).toBe(false);
  });
});

describe('[GP.ST.12] orden de carga', () => {
  it('la última parada se carga primero; sin parada, al final (junto a la puerta)', () => {
    const r = ordenDeCarga([
      { order_code: 'A', parada: 1 },
      { order_code: 'B', parada: null },
      { order_code: 'C', parada: 9.5 },
      { order_code: 'D', parada: 3 },
    ]);
    expect(r.map((x) => x.order_code)).toEqual(['C', 'D', 'A', 'B']);
  });
});

describe('[GP.14.2] acomodar en una posición de embarque', () => {
  const cand = (extra: Partial<CandidatoAcomodo> = {}): CandidatoAcomodo => ({
    check_id: 'chk-1', order_code: PEDIDO, checado: true, bultos, posicionActual: null, subidoA: null, ...extra,
  });

  it('⭐ deja el bulto en la posición; si estaba en otra, lo mueve; en la misma, no hace nada', () => {
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand()]).resultado).toBe('acomodado');
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand({ posicionActual: 'E01' })]).resultado).toBe('movido');
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand({ posicionActual: 'E03' })]).resultado).toBe('ya_estaba');
  });

  it('NEGATIVA: lo ya subido a una unidad, lo no checado, lo desconocido y lo ambiguo no se acomodan', () => {
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand({ subidoA: 'U1' })]).resultado).toBe('ya_cargado');
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand({ checado: false })]).resultado).toBe('sin_checar');
    expect(decidirAcomodo(lee('C', 1), 'E03', []).resultado).toBe('no_encontrado');
    expect(decidirAcomodo(lee('C', 9), 'E03', [cand()]).resultado).toBe('no_encontrado');
    expect(decidirAcomodo(lee('C', 1), 'E03', [cand(), cand({ check_id: 'chk-2', order_code: 'UD4002-0002840' })]).resultado).toBe('ambiguo');
    expect(decidirAcomodo(leerCodigoBulto('x'), 'E03', [cand()]).resultado).toBe('invalido');
  });
});
