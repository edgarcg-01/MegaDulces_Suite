import { describe, expect, it } from 'vitest';
import { warehouseName, type DepositoCobro } from '@megadulces/contracts';
import {
  aParametros, avisoDeCuenta, avisoDeInicio, camposBuscables, deParametros, explicacion, fechaCorta, filtrar, nombreDeCuenta,
  opcionesSucursal, resumir, subDeClase, sumar, universo, vacio, veredicto,
} from './credito-depositos.shared';

/**
 * `[CAU.8.3]` La pantalla «Depósitos» sin montarla: que la tira, el filtro por sucursal y la lista cuenten el mismo universo
 * (una cifra de arriba se recorre abajo), y que lo que no se sabe nunca se diga como «falta» ni como «todo bien».
 */

const HOY = '2026-12-21';

function cobro(p: Partial<DepositoCobro> & { folio: string }): DepositoCobro {
  return {
    sucursal: '01', fecha: '2026-12-01', fecha_documento: '2026-12-01', dias: 20, cliente_code: 'C1', cliente_nombre: 'Cliente uno',
    vendedor_code: 'V1', vendedor_nombre: 'Vendedor uno', monto: 100, cuenta: '6721', cuenta_nombre: 'BBVA 6721',
    cuenta_bancos: 'BBVA 6721', libro_hasta: '2026-12-18', clase: 'en_banco', estado: 'conciliado', motivo: null, renglones: [], posibles: [],
    antes_del_rango: false, ...p,
  } as DepositoCobro;
}

const LISTA: DepositoCobro[] = [
  cobro({ folio: 'A', clase: 'falta_depositar', monto: 0.1 }),
  cobro({ folio: 'B', clase: 'falta_depositar', monto: 0.2, antes_del_rango: true, fecha: '2026-09-01' }),
  cobro({ folio: 'C', clase: 'no_se_sabe', motivo: 'banco_sin_cargar', sucursal: '06', monto: 50, cuenta_bancos: 'BB 3660',
    cuenta_nombre: 'BAJIO 3660', libro_hasta: '2026-08-31' }),
  cobro({ folio: 'D', clase: 'en_banco', monto: 1000 }),
  cobro({ folio: 'E', clase: 'en_banco', sucursal: '06', monto: 10 }),
  cobro({ folio: 'F', clase: 'falta_ligar', monto: 5, antes_del_rango: true, posibles: [{ cuenta: 'BB 506', fecha: '2026-12-02', monto: 5, concepto: null }] }),
];

describe('[CAU.8.3] Depósitos: un solo universo', () => {
  it('CONTROL: la suma por clase da el total, en cobros y en pesos (sin centavos sueltos)', () => {
    const r = resumir(LISTA);
    expect(r.falta_depositar.cobros + r.falta_ligar.cobros + r.no_se_sabe.cobros + r.en_banco.cobros + r.otro.cobros).toBe(r.total.cobros);
    expect(r.falta_depositar.monto).toBe(0.3); // 0.1 + 0.2 en flotante da 0.30000000000000004
    expect(r.total.monto).toBe(1065.3);
    expect(r.falta_ligar).toEqual({ cobros: 1, monto: 5 });
  });

  it('lo de antes del periodo se cuenta aparte DENTRO de su clase, para que la tarjeta lo diga', () => {
    const r = resumir(LISTA);
    expect(r.antes.falta_depositar).toEqual({ cobros: 1, monto: 0.2 });
    expect(r.antes.falta_ligar).toEqual({ cobros: 1, monto: 5 });
    expect(r.antes.no_se_sabe.cobros).toBe(0);
    expect(subDeClase(r.falta_depositar, r.antes.falta_depositar, '2026-10-22', HOY)).toBe('$0.30 con impuestos · 1 de antes del 22 oct');
    expect(subDeClase(r.en_banco, null, '2026-10-22', HOY)).toBe('$1,010.00 con impuestos');
  });

  it('lo que la tira cuenta en «Falta depositar» es lo que la lista da con ese filtro, de antes incluido', () => {
    const r = resumir(LISTA);
    const f = filtrar(LISTA, { clase: 'falta_depositar', sucursal: null });
    expect(f.length).toBe(r.falta_depositar.cobros);
    expect(sumar(f).monto).toBe(r.falta_depositar.monto);
  });

  it('la tira de una sucursal sale de los cobros de esa sucursal (la tira sigue al filtro)', () => {
    const r = resumir(filtrar(LISTA, { clase: 'todos', sucursal: '06' }));
    expect(r.total.cobros).toBe(2);
    expect(r.falta_depositar.cobros).toBe(0);
    expect(r.no_se_sabe.cobros).toBe(1);
  });

  it('el filtro de sucursal: «Todas» primero con la suma, luego la que más falta; la sucursal se nombra', () => {
    const o = opcionesSucursal(LISTA);
    expect(o.map((x) => x.value)).toEqual(['', '01', '06']);
    expect(o[0]).toEqual({ value: '', label: 'Todas', count: 2 });
    expect(o[1].count).toBe(2);
    expect(o[1].label).toBe(warehouseName('01'));
    expect(o[1].label).not.toBe('01');
  });

  it('el filtro por sucursal y «todos»', () => {
    expect(filtrar(LISTA, { clase: 'todos', sucursal: '06' }).map((x) => x.folio)).toEqual(['C', 'E']);
    expect(filtrar(LISTA, { clase: 'todos', sucursal: null }).length).toBe(6);
    expect(filtrar(LISTA, { clase: 'falta_ligar', sucursal: null }).map((x) => x.folio)).toEqual(['F']);
  });

  it('se encuentra por cliente, folio, vendedor y la sucursal por su nombre', () => {
    const c = camposBuscables(cobro({ folio: '0000956', sucursal: '06' }));
    expect(c).toContain('0000956');
    expect(c).toContain('Vendedor uno');
    expect(warehouseName('06')).not.toBe('06');
    expect(c).toContain(warehouseName('06'));
  });
});

describe('[CAU.8.3] Depósitos: los textos', () => {
  it('la respuesta dice cuánto falta, con su base y cuántos son de antes', () => {
    expect(veredicto(resumir(LISTA), '2026-10-22', HOY))
      .toBe('Falta depositar 2 cobros, $0.30 con impuestos: 1 es de antes del 22 oct.');
  });

  it('sin nada por depositar, lo que falta ligar, lo que no se sabe y lo sin cuenta NO se pintan como «todo en el banco»', () => {
    const sinFalta = LISTA.filter((c) => c.clase !== 'falta_depositar');
    const v = veredicto(resumir(sinFalta), '2026-10-22', HOY);
    expect(v).toContain('1 falta ligar');
    expect(v).toContain('1 todavía no se sabe');
    expect(v).not.toContain('ya están en el banco');
    const conOtro = veredicto(resumir([cobro({ folio: 'X' }), cobro({ folio: 'Y', clase: 'otro' })]), '2026-10-22', HOY);
    expect(conOtro).toContain('1 no tiene cuenta de banco');
    expect(conOtro).not.toContain('ya están en el banco');
    expect(veredicto(resumir([cobro({ folio: 'X' })]), '2026-10-22', HOY)).toBe('Todos los cobros de estas fechas ya están en el banco.');
    expect(veredicto(resumir([]), '2026-10-22', HOY)).toBe('No hay cobros de clientes en estas fechas.');
  });

  it('la lista vacía de «Falta depositar» no sale como «todo bien» si hay cobros sin aclarar', () => {
    const r = resumir(LISTA.filter((c) => c.clase !== 'falta_depositar'));
    expect(vacio('falta_depositar', '', r)).toEqual({ texto: 'Nada por depositar de lo que se puede revisar; 2 cobros todavía no están claros.', bien: false });
    expect(vacio('falta_depositar', '', resumir([cobro({ folio: 'X' })]))).toEqual({ texto: 'Nada por depositar.', bien: true });
    expect(vacio('todos', ' juan ', r).texto).toBe('Ningún cobro coincide con «juan».');
  });

  it('el universo dice periodo, sucursal, base y desde cuándo cuenta lo de antes', () => {
    const resp = { desde: '2026-10-22', hasta: HOY, hoy: HOY, conciliacion_desde: '2026-08-01' };
    const u = universo(resp, null);
    expect(u).toContain('del 22 oct al 21 dic');
    expect(u).toContain('todas las sucursales');
    expect(u).toContain('con impuestos');
    expect(u).toContain('desde el 1 ago');
    expect(universo(resp, '06')).toContain(warehouseName('06'));
  });

  it('si el servidor sube el inicio, se dice; si no, nada', () => {
    const resp = { desde: '2026-08-01', hoy: HOY, conciliacion_desde: '2026-08-01' };
    expect(avisoDeInicio('2026-06-01', resp)).toBe('La conciliación de bancos revisa cobros desde el 1 ago: el periodo empieza ahí.');
    expect(avisoDeInicio('2026-09-01', { ...resp, desde: '2026-09-01' })).toBeNull();
    expect(avisoDeInicio(null, resp)).toBeNull();
  });

  it('la cuenta se nombra igual en el aviso y en la lista (el nombre de Kepler)', () => {
    expect(nombreDeCuenta('BB 3660', LISTA)).toBe('BAJIO 3660');
    expect(nombreDeCuenta('NINGUNA', LISTA)).toBe('NINGUNA');
  });

  it('el aviso de la cuenta: qué pasó, de qué sucursales y qué hacer, con nombres', () => {
    const t = avisoDeCuenta({ cuenta_bancos: 'BB 3660', libro_hasta: '2026-08-31', dias_habiles: 80, sucursales: ['01', '06'],
      sin_revisar: { cobros: 158, monto: 1968138.07 } }, 'BAJIO 3660', HOY);
    expect(t).toContain('BAJIO 3660 no tiene movimientos del banco desde el 31 ago');
    expect(t).toContain('158 cobros');
    expect(t).toContain('$1,968,138.07 con impuestos');
    expect(t).toContain('Tesorería');
    expect(t).not.toMatch(/\b0[16]\b/);
  });

  it('por qué está en su clase: lo que no se sabe dice hasta dónde llega el banco, nunca «falta»', () => {
    const c = cobro({ folio: 'C', clase: 'no_se_sabe', motivo: 'banco_sin_cargar', cuenta_nombre: null, cuenta_bancos: 'BB 3660', libro_hasta: '2026-08-31' });
    expect(explicacion(c, HOY)).toBe('El estado de cuenta de BB 3660 sólo llega hasta el 31 ago.');
    expect(explicacion(cobro({ folio: 'A', clase: 'falta_depositar' }), HOY)).toContain('hasta el 18 dic y este cobro no aparece');
    expect(explicacion(cobro({ folio: 'Z', clase: 'no_se_sabe', motivo: 'cuenta_sin_bancos' }), HOY)).toContain('Ninguna cuenta de la conciliación de bancos');
    expect(explicacion(cobro({ folio: 'S', clase: 'no_se_sabe', motivo: 'sin_documento' }), HOY)).toBe('La conciliación de bancos no encuentra este cobro en Kepler.');
    expect(explicacion(LISTA[5], HOY)).toContain('pide a Tesorería que lo ligue');
    expect(explicacion(cobro({ folio: 'O', clase: 'otro' }), HOY)).toBe('Este cobro no dice a qué cuenta de banco entró.');
  });

  it('la fecha corta lleva el año sólo si no es el de hoy; sin fecha, «—»', () => {
    expect(fechaCorta('2026-08-31', HOY)).toBe('31 ago');
    expect(fechaCorta('2025-08-31', HOY)).toBe('31 ago 2025');
    expect(fechaCorta(null, HOY)).toBe('—');
  });
});

describe('[CAU.8.3] Depósitos: los filtros en la dirección', () => {
  it('ida y vuelta; lo que viene por omisión no se escribe', () => {
    const p = aParametros({ desde: '2026-10-01', hasta: '2026-11-30', clase: 'falta_ligar', sucursal: '06', q: ' juan ' });
    expect(p).toEqual({ desde: '2026-10-01', hasta: '2026-11-30', clase: 'falta_ligar', sucursal: '06', q: 'juan' });
    expect(deParametros(new URLSearchParams(p))).toEqual({ desde: '2026-10-01', hasta: '2026-11-30', clase: 'falta_ligar', sucursal: '06', q: 'juan' });
    expect(aParametros({ desde: null, hasta: null, clase: 'falta_depositar', sucursal: null, q: '' })).toEqual({});
  });

  it('una dirección con basura cae en lo de siempre', () => {
    expect(deParametros(new URLSearchParams('desde=ayer&clase=nada&sucursal=x')))
      .toEqual({ desde: null, hasta: null, clase: 'falta_depositar', sucursal: null, q: '' });
  });
});
