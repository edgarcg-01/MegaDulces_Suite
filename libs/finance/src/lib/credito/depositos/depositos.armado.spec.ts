import { describe, expect, it } from 'vitest';
import type { CobroLlegada, DepositoPosible } from '@megadulces/contracts';
import { clasificarLlegada, type EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import {
  RangoInvalido, armarDepositos, busquedaDePosibles, claseDe, cobrosParaMedir, posiblesDe, llaveCliente, llaveCobro, llavesParaLeer, rangoDe, type CobroCrudo, type Rango,
} from './depositos.armado';
import { CONCILIACION_DE_COBROS_DESDE, DIAS_HABILES_SIN_DESCARGA, VENTANA_DIAS } from './depositos.reglas';

/**
 * `[CAU.8.3]` El armado de «Depósitos». Las clases las decide `clasificarLlegada` (la pieza de Cortes, con sus propias pruebas);
 * aquí se prueba que Crédito vea lo que esa clase significa: lo que falta como falta, lo que no se sabe nunca como falta, y que
 * cada peso caiga en una sola clase (la suma da el total).
 */

const HOY = '2026-12-21'; // lunes

/** La evidencia de un U-A-7 tal como la devuelve `SQL_LLEGADA`. */
function ev(p: Partial<EvidenciaCruda> & { folio: string }): EvidenciaCruda {
  return {
    sucursal: '06', c4: 7, c5: 1, fecha: '2026-12-01', total: '1000.00', cuenta: '4176',
    renglones: [], asientos: [], cuenta_bancos: 'BBVA 4176', libro_hasta: '2026-12-18', ...p,
  };
}
const renglon = { cuenta: 'BBVA 4176', fecha: '2026-12-02', monto: '1000.00', concepto: 'DEPOSITO', pareo: 'motor-tes', ligado_en: '2026-12-03T10:00' };

function cobro(p: Partial<CobroCrudo> & { folio: string }): CobroCrudo {
  return {
    sucursal: '06', fecha: '2026-12-01', cliente_code: 'C1', cliente_nombre: 'Cliente uno', monto: '1000.00',
    medio_cobro: 'banco', cuenta_tesoreria: 'BBVA 4176', ...p,
  };
}

const rango: Rango = rangoDe({}, HOY);
const FRESCO = { data_as_of: '2026-12-21T16:00:00.000Z', status: 'fresh', stale: false, age_human: '1 min', inputs: [] } as const;

function armar(cobros: CobroCrudo[], evs: EvidenciaCruda[], posibles: DepositoPosible[] = []) {
  const llegadas = new Map<string, CobroLlegada & { fecha_documento: string | null }>();
  for (const e of evs) llegadas.set(llaveCobro(e.sucursal, e.folio), { ...clasificarLlegada('banco', e), fecha_documento: e.fecha });
  const vendedores = new Map([[llaveCliente('06', 'C1'), { code: 'V7', nombre: 'Vendedor siete' }]]);
  return armarDepositos({ rango, calculado_en: '2026-12-21T16:00:00.000Z', freshness: FRESCO, cobros, llegadas, vendedores, posibles });
}

describe('[CAU.8.3] rangoDe: el rango por omisión y sus bordes (D22)', () => {
  it('sin fechas son los últimos 60 días hasta hoy', () => {
    const r = rangoDe({}, HOY);
    expect(r.hasta).toBe(HOY);
    expect(r.desde).toBe('2026-10-22');
    expect(VENTANA_DIAS).toBe(60);
  });

  it('nunca empieza antes de que Bancos conciliara los cobros, aunque se pida', () => {
    expect(rangoDe({ desde: '2026-05-01' }, HOY).desde).toBe(CONCILIACION_DE_COBROS_DESDE);
  });

  it('el final no pasa de hoy', () => {
    expect(rangoDe({ desde: '2026-12-01', hasta: '2027-01-15' }, HOY).hasta).toBe(HOY);
  });

  it('rechaza fechas mal escritas, inexistentes o al revés', () => {
    expect(() => rangoDe({ desde: '21/12/2026' }, HOY)).toThrow(RangoInvalido);
    expect(() => rangoDe({ desde: '2026-02-31' }, HOY)).toThrow(RangoInvalido);
    expect(() => rangoDe({ desde: '2026-12-10', hasta: '2026-12-01' }, HOY)).toThrow(RangoInvalido);
  });

  it('el prefiltro por fecha del documento lleva 7 días de margen hacia atrás', () => {
    const r = rangoDe({ desde: '2026-12-01' }, HOY);
    expect(r.desde_documento).toBe('2026-11-24');
    expect(r.piso_documento).toBe('2026-07-25');
  });
});

describe('[CAU.8.3] llavesParaLeer: sólo lo que puede salir en pantalla', () => {
  it('lee las del rango aunque estén ligadas, y las de antes sólo si no lo están', () => {
    const k = llavesParaLeer([
      { sucursal: '06', folio: 'A', doc_en_rango: true, ligado: true },
      { sucursal: '06', folio: 'B', doc_en_rango: false, ligado: false },
      { sucursal: '06', folio: 'C', doc_en_rango: false, ligado: true },
    ]);
    expect(k.map((x) => x.folio)).toEqual(['A', 'B']);
  });
});

describe('[CAU.8.3] cobrosParaMedir: lo de antes del rango sólo si todavía no está ligado', () => {
  it('mide lo del rango ligado o no, y de antes sólo lo que no está ligado', () => {
    const llaves = [
      { sucursal: '06', folio: 'A', doc_en_rango: true, ligado: true },
      { sucursal: '06', folio: 'B', doc_en_rango: true, ligado: true },
      { sucursal: '06', folio: 'C', doc_en_rango: false, ligado: false },
    ];
    const m = cobrosParaMedir([
      cobro({ folio: 'A', fecha: rango.desde }),
      cobro({ folio: 'B', fecha: '2026-08-15' }),
      cobro({ folio: 'C', fecha: '2026-08-15' }),
      cobro({ folio: 'D', fecha: '2026-08-15' }),
    ], llaves, rango.desde);
    expect(m.map((x) => x.folio)).toEqual(['A', 'C', 'D']);
  });
});

describe('[CAU.8.3] claseDe: lo que no se sabe nunca es «falta»', () => {
  const base = clasificarLlegada('banco', ev({ folio: 'X' }));

  it('ligado con un renglón del banco → en el banco', () => {
    expect(claseDe(clasificarLlegada('banco', ev({ folio: 'X', renglones: [renglon] }))).clase).toBe('en_banco');
  });

  it('el banco cargado DESPUÉS de la fecha y sin ligar → falta depositar', () => {
    expect(base.estado).toBe('sin_conciliar');
    expect(claseDe(base)).toEqual({ clase: 'falta_depositar', motivo: null });
  });

  it('el banco cargado sólo HASTA el día del cobro → todavía no se sabe (el último día del libro no cuenta)', () => {
    const l = clasificarLlegada('banco', ev({ folio: 'X', fecha: '2026-12-18', libro_hasta: '2026-12-18' }));
    expect(claseDe(l)).toEqual({ clase: 'no_se_sabe', motivo: 'banco_sin_cargar' });
  });

  it('una cuenta que Bancos no concilia → todavía no se sabe, no «falta»', () => {
    const l = clasificarLlegada('banco', ev({ folio: 'X', cuenta_bancos: null, libro_hasta: null }));
    expect(l.estado).toBe('sin_conciliar'); // así lo dice la pieza de Cortes…
    expect(claseDe(l)).toEqual({ clase: 'no_se_sabe', motivo: 'cuenta_sin_bancos' }); // …y Crédito no lo ve como falta
  });

  it('un cobro sin cuenta de banco → otro', () => {
    expect(claseDe(clasificarLlegada('banco', null)).clase).toBe('otro');
    expect(claseDe(clasificarLlegada('puente', ev({ folio: 'X' }))).clase).toBe('otro');
  });
});

describe('[CAU.8.3] armarDepositos', () => {
  const cobros = [
    cobro({ folio: '1', monto: '1000.10' }), // en el banco
    cobro({ folio: '2', monto: '250.25', fecha: '2026-11-10' }), // falta depositar, 41 días
    cobro({ folio: '3', monto: '99.99', fecha: '2026-12-18' }), // banco cargado hasta ese día: no se sabe
    cobro({ folio: '4', sucursal: '08', monto: '500.00', cliente_code: 'C9', cuenta_tesoreria: 'BAJIO 3660' }), // BB 3660 sin descarga
    cobro({ folio: '5', monto: '10.00' }), // sin evidencia en kdm1: no se sabe (sin documento), nunca «en el banco»
    cobro({ folio: '6', monto: '700.00', fecha: '2026-09-15' }), // antes del rango, falta
    cobro({ folio: '7', monto: '800.00', fecha: '2026-09-20' }), // antes del rango, en el banco: no sale
  ];
  const evs = [
    ev({ folio: '1', renglones: [renglon] }),
    ev({ folio: '2', fecha: '2026-11-10' }),
    ev({ folio: '3', fecha: '2026-12-18', libro_hasta: '2026-12-18' }),
    ev({ folio: '4', sucursal: '08', cuenta: '3660', cuenta_bancos: 'BB 3660', libro_hasta: '2026-08-31' }),
    ev({ folio: '6', fecha: '2026-09-15' }),
    ev({ folio: '7', fecha: '2026-09-20', renglones: [renglon] }),
  ];
  const r = armar(cobros, evs);

  it('CONTROL: en el rango, la suma de las cinco clases da el total, en cobros y en pesos', () => {
    const { en_banco, falta_depositar, falta_ligar, no_se_sabe, otro, total } = r.rango;
    expect(en_banco.cobros + falta_depositar.cobros + falta_ligar.cobros + no_se_sabe.cobros + otro.cobros).toBe(total.cobros);
    expect(Math.round((en_banco.monto + falta_depositar.monto + falta_ligar.monto + no_se_sabe.monto + otro.monto) * 100)).toBe(Math.round(total.monto * 100));
    expect(total).toEqual({ cobros: 5, monto: 1860.34 });
  });

  it('cada clase con su cobro', () => {
    expect(r.rango.en_banco).toEqual({ cobros: 1, monto: 1000.1 });
    expect(r.rango.falta_depositar).toEqual({ cobros: 1, monto: 250.25 });
    expect(r.rango.no_se_sabe).toEqual({ cobros: 3, monto: 609.99 });
    expect(r.rango.otro).toEqual({ cobros: 0, monto: 0 });
    expect(r.cobros.find((x) => x.folio === '5')?.motivo).toBe('sin_documento');
  });

  it('lo de antes del rango que falta sube arriba; lo que ya está en el banco no sale', () => {
    expect(r.antes_del_rango.falta_depositar).toEqual({ cobros: 1, monto: 700 });
    const folios = r.cobros.map((c) => c.folio);
    expect(folios).toContain('6');
    expect(folios).not.toContain('7');
    expect(r.cobros.find((c) => c.folio === '6')?.antes_del_rango).toBe(true);
  });

  it('el orden: primero lo que falta, lo más viejo arriba', () => {
    expect(r.cobros.slice(0, 2).map((c) => c.folio)).toEqual(['6', '2']);
    expect(r.cobros[r.cobros.length - 1].clase).toBe('en_banco');
  });

  it('cada cobro trae su edad, su vendedor y la cuenta de Kepler y de Bancos', () => {
    const c2 = r.cobros.find((c) => c.folio === '2');
    expect(c2).toMatchObject({ dias: 41, vendedor_code: 'V7', vendedor_nombre: 'Vendedor siete', cuenta: '4176', cuenta_bancos: 'BBVA 4176' });
    expect(r.cobros.find((c) => c.folio === '4')).toMatchObject({ vendedor_code: null, vendedor_nombre: null });
  });

  it('el cobro en el banco lleva su renglón del banco', () => {
    expect(r.cobros.find((c) => c.folio === '1')?.renglones[0]).toMatchObject({ cuenta: 'BBVA 4176', monto: 1000, pareo: 'motor-tes' });
  });

  it('por sucursal, y cada sucursal también cuadra', () => {
    expect(r.sucursales.map((s) => s.sucursal)).toEqual(['06', '08']);
    for (const s of r.sucursales) {
      expect(s.en_banco.cobros + s.falta_depositar.cobros + s.falta_ligar.cobros + s.no_se_sabe.cobros + s.otro.cobros).toBe(s.total.cobros);
    }
  });

  it('el aviso de cuentas sin descarga: la que lleva más de 3 días hábiles, no la que va al día', () => {
    expect(DIAS_HABILES_SIN_DESCARGA).toBe(3);
    expect(r.cuentas_sin_descarga.map((c) => c.cuenta_bancos)).toEqual(['BB 3660']);
    expect(r.cuentas_sin_descarga[0]).toMatchObject({ libro_hasta: '2026-08-31', sucursales: ['08'], sin_revisar: { cobros: 1, monto: 500 } });
    expect(r.cuentas_sin_descarga[0].dias_habiles).toBeGreaterThan(70);
  });

  it('un cobro repetido por el cruce de listas cuenta una sola vez', () => {
    const r2 = armar([cobro({ folio: '1' }), cobro({ folio: '1' })], [ev({ folio: '1', renglones: [renglon] })]);
    expect(r2.rango.total.cobros).toBe(1);
  });

  it('la respuesta dice desde cuándo concilia Bancos y cuándo es viejo', () => {
    expect(r.conciliacion_desde).toBe(CONCILIACION_DE_COBROS_DESDE);
    expect(r.dias_viejo).toBe(30);
  });
});

describe('[CAU.8.3] falta ligar: un depósito sin ligar del mismo importe es un posible, no una prueba', () => {
  const posible = (p: Partial<DepositoPosible>): DepositoPosible => ({ cuenta: 'BB 506', fecha: '2026-11-12', monto: 250.25, concepto: 'DEPOSITO', ...p });
  const cobros = [
    cobro({ folio: '2', monto: '250.25', fecha: '2026-11-10' }), // falta depositar
    cobro({ folio: '1', monto: '1000.10' }), // en el banco
    cobro({ folio: '3', monto: '99.99', fecha: '2026-12-18' }), // no se sabe
  ];
  const evs = [ev({ folio: '1', renglones: [renglon] }), ev({ folio: '2', fecha: '2026-11-10' }), ev({ folio: '3', fecha: '2026-12-18', libro_hasta: '2026-12-18' })];

  it('mismo importe y a 10 días o menos: falta ligar, con su posible', () => {
    const r = armar(cobros, evs, [posible({})]);
    const c = r.cobros.find((x) => x.folio === '2');
    expect(c?.clase).toBe('falta_ligar');
    expect(c?.posibles).toEqual([posible({})]);
    expect(r.rango.falta_ligar).toEqual({ cobros: 1, monto: 250.25 });
    expect(r.rango.falta_depositar.cobros).toBe(0);
  });

  it('un centavo de diferencia o a 11 días: sigue faltando (control de la regla)', () => {
    expect(armar(cobros, evs, [posible({ monto: 250.24 })]).cobros.find((x) => x.folio === '2')?.clase).toBe('falta_depositar');
    expect(armar(cobros, evs, [posible({ fecha: '2026-11-21' })]).cobros.find((x) => x.folio === '2')?.clase).toBe('falta_depositar');
    expect(armar(cobros, evs, [posible({ fecha: '2026-11-20' })]).cobros.find((x) => x.folio === '2')?.clase).toBe('falta_ligar');
  });

  it('un posible nunca cambia lo que está en el banco ni lo que no se sabe', () => {
    const r = armar(cobros, evs, [posible({ monto: 1000.1, fecha: '2026-12-01' }), posible({ monto: 99.99, fecha: '2026-12-18' })]);
    expect(r.cobros.find((x) => x.folio === '1')?.clase).toBe('en_banco');
    expect(r.cobros.find((x) => x.folio === '3')?.clase).toBe('no_se_sabe');
    expect(r.cobros.every((x) => x.clase === 'falta_ligar' || x.posibles.length === 0)).toBe(true);
  });

  it('qué se busca: los importes al centavo y las fechas con 10 días de margen', () => {
    expect(busquedaDePosibles([{ fecha: '2026-11-10', monto: '250.25' }, { fecha: '2026-12-01', monto: 7 }, { fecha: '2026-11-15', monto: '250.250' }]))
      .toEqual({ importes: ['250.25', '7.00'], desde: '2026-10-31', hasta: '2026-12-11' });
    expect(busquedaDePosibles([])).toBeNull();
    expect(posiblesDe({ fecha: '2026-11-10', monto: 250.25 }, [posible({ monto: '250.25' as unknown as number })])[0].monto).toBe(250.25);
  });
});

describe('[CAU.8.3] pareo de grupo: un depósito del banco con varios cobros, o un cobro en varios depósitos', () => {
  it('un depósito que paga dos cobros: los dos están en el banco, y cada uno muestra el depósito entero', () => {
    const grupo = { ...renglon, monto: '3000.00', pareo: 'grupo' };
    const r = armar(
      [cobro({ folio: 'G1', monto: '1000.00' }), cobro({ folio: 'G2', monto: '2000.00' })],
      [ev({ folio: 'G1', total: '1000.00', renglones: [grupo] }), ev({ folio: 'G2', total: '2000.00', renglones: [grupo] })],
    );
    expect(r.cobros.map((c) => [c.folio, c.clase])).toEqual([['G1', 'en_banco'], ['G2', 'en_banco']]);
    expect(r.cobros.map((c) => c.renglones[0]?.monto)).toEqual([3000, 3000]);
    // El dinero del cobro cuenta una vez, con su importe, aunque el depósito sea más grande.
    expect(r.rango.en_banco).toEqual({ cobros: 2, monto: 3000 });
  });

  it('un cobro pagado con dos depósitos: en el banco, con sus dos renglones', () => {
    const r = armar([cobro({ folio: 'P1', monto: '1000.00' })],
      [ev({ folio: 'P1', renglones: [{ ...renglon, monto: '400.00' }, { ...renglon, fecha: '2026-12-03', monto: '600.00' }] })]);
    expect(r.cobros[0].clase).toBe('en_banco');
    expect(r.cobros[0].renglones.map((x) => x.monto)).toEqual([400, 600]);
    expect(r.rango.en_banco).toEqual({ cobros: 1, monto: 1000 });
  });

  it('LÍMITE declarado: si el cliente depositó dos cobros juntos y Bancos no los ligó, ninguno es «falta ligar» (el importe no coincide)', () => {
    const r = armar([cobro({ folio: 'J1', monto: '1000.00' }), cobro({ folio: 'J2', monto: '2000.00' })],
      [ev({ folio: 'J1' }), ev({ folio: 'J2', total: '2000.00' })],
      [{ cuenta: 'BBVA 4176', fecha: '2026-12-02', monto: '3000.00' as unknown as number, concepto: null }]);
    expect(r.cobros.map((c) => c.clase)).toEqual(['falta_depositar', 'falta_depositar']);
  });
});
