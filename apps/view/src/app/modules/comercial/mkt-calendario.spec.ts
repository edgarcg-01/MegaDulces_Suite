import { describe, it, expect } from 'vitest';
import type { TemporadaResumen } from '@megadulces/contracts';
import type { AcuerdoResumen } from './promo-agreements.service';
import {
  armarSemanas,
  correEl,
  cuentasDelMes,
  diaLargo,
  diaSemana,
  fechaCorta,
  filasDe,
  franjasDeSemana,
  mesDe,
  mesVecino,
  nombreMes,
  rangoDe,
  semanasDelMes,
  temporadasDelMes,
  ultimoDia,
  vigenciaDelCalendario,
  vistaDe,
} from './mkt-calendario';

/**
 * `[PAM.1.5]` R1.1 — El testigo de cada fecha es el calendario de 2027 contado a mano: el 1 de febrero y el
 * 1 de marzo caen en lunes, el 1 de enero en viernes, el 1 de abril en jueves; 2028 es bisiesto.
 */

function acuerdo(p: Partial<AcuerdoResumen> & Pick<AcuerdoResumen, 'id'>): AcuerdoResumen {
  return {
    folio: `MKT-${p.id}`,
    proveedor: `Proveedor ${p.id}`,
    apoyo: 'sell_out',
    mecanica: 'Oferta',
    status: 'vigente',
    vigencia_desde: null,
    vigencia_hasta: null,
    vigencia_hasta_texto: null,
    canales_total: 1,
    canales_con_evidencia: 0,
    evidencia_total: 0,
    ...p,
  };
}

function temporada(id: string, name: string, desde: string, hasta: string, status: 'propuesta' | 'confirmada' = 'confirmada'): TemporadaResumen {
  return {
    id, key: id, name, date_rule: 'fija',
    productos: { confirmados: 0, descartados: 0 },
    fechas: [{
      id: `${id}-f`, year: Number(desde.slice(0, 4)), sale_from: desde, sale_to: hasta,
      buy_by: null, cutoff: null, clearance_from: null, status, proposal_source: null,
      confirmed_by_name: null, confirmed_at: null, momento: 'por_iniciar',
    }],
  };
}

describe('mkt-calendario · las semanas del mes', () => {
  it('febrero de 2027 empieza en lunes y termina en domingo: cuatro semanas exactas', () => {
    const s = semanasDelMes('2027-02');
    expect(s).toHaveLength(4);
    expect(s[0][0]).toBe('2027-02-01');
    expect(s[3][6]).toBe('2027-02-28');
  });

  it('marzo de 2027 pinta cinco semanas y termina el domingo 4 de abril', () => {
    const s = semanasDelMes('2027-03');
    expect(s).toHaveLength(5);
    expect(s[4][0]).toBe('2027-03-29');
    expect(s[4][6]).toBe('2027-04-04');
  });

  it('enero de 2027 (1.º en viernes) arranca el lunes 28 de diciembre de 2026', () => {
    const s = semanasDelMes('2027-01');
    expect(s[0][0]).toBe('2026-12-28');
    expect(s[0][4]).toBe('2027-01-01');
    expect(s[s.length - 1][6]).toBe('2027-01-31');
  });

  it('el día de la semana cuenta desde el lunes', () => {
    expect(diaSemana('2027-03-01')).toBe(0);
    expect(diaSemana('2027-01-01')).toBe(4);
    expect(diaSemana('2027-02-28')).toBe(6);
  });

  it('cambia de año hacia los dos lados y respeta el bisiesto', () => {
    expect(mesVecino('2027-12', 1)).toBe('2028-01');
    expect(mesVecino('2027-01', -1)).toBe('2026-12');
    expect(ultimoDia('2028-02')).toBe('2028-02-29');
    expect(ultimoDia('2027-02')).toBe('2027-02-28');
  });

  it('un mes inválido en la dirección cae al mes de hoy', () => {
    expect(mesDe('2027-13', '2026-12-21')).toBe('2026-12');
    expect(mesDe(null, '2026-12-21')).toBe('2026-12');
    expect(mesDe('2027-03', '2026-12-21')).toBe('2027-03');
  });

  it('nombra el mes y el día en palabras', () => {
    expect(nombreMes('2027-03')).toBe('marzo de 2027');
    expect(diaLargo('2027-03-09')).toBe('martes 9 de marzo');
  });
});

describe('mkt-calendario · cuándo corre un acuerdo', () => {
  const HOY = '2027-03-20';

  it('cancelado o sin fecha de arranque no se dibuja', () => {
    expect(rangoDe(acuerdo({ id: '1', status: 'cancelado', vigencia_desde: '2027-03-01', vigencia_hasta: '2027-03-31' }), HOY)).toBeNull();
    expect(rangoDe(acuerdo({ id: '2', vigencia_desde: null }), HOY)).toBeNull();
  });

  it('«hasta agotar» abierto corre de su arranque a hoy; lo que sigue no se sabe y no se dibuja', () => {
    const a = acuerdo({ id: '3', vigencia_desde: '2027-03-10', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar' });
    expect(rangoDe(a, HOY)).toEqual({ desde: '2027-03-10', hasta: '2027-03-20', sigueAbierto: true });
    expect(correEl(a, '2027-03-09', HOY)).toBe(false);
    expect(correEl(a, '2027-03-20', HOY)).toBe(true);
    // Antes contaba para siempre: «corre» en junio sin que nadie lo sepa.
    expect(correEl(a, '2027-06-30', HOY)).toBe(false);
  });

  it('«hasta agotar» abierto que todavía no arranca se dibuja sólo en su arranque', () => {
    const a = acuerdo({ id: '3b', status: 'autorizado', vigencia_desde: '2027-04-05', vigencia_hasta: null });
    expect(rangoDe(a, HOY)).toEqual({ desde: '2027-04-05', hasta: '2027-04-05', sigueAbierto: true });
  });

  it('«hasta agotar» cerrado corre hasta el día en que se cerró, que es su fin', () => {
    const a = acuerdo({ id: '4', status: 'cerrado', vigencia_desde: '2027-03-10', vigencia_hasta: null, closed_on: '2027-03-19' });
    expect(rangoDe(a, HOY)).toEqual({ desde: '2027-03-10', hasta: '2027-03-19', sigueAbierto: false });
    expect(correEl(a, '2027-03-19', HOY)).toBe(true);
    expect(correEl(a, '2027-03-20', HOY)).toBe(false);
  });

  it('cerrado sin el día de cierre (un servidor anterior) o con un cierre antes del arranque: sólo su arranque', () => {
    const sinDia = acuerdo({ id: '4b', status: 'no_cumplio', vigencia_desde: '2027-03-10', vigencia_hasta: null });
    const alReves = acuerdo({ id: '4c', status: 'cerrado', vigencia_desde: '2027-03-10', vigencia_hasta: null, closed_on: '2027-03-02' });
    expect(rangoDe(sinDia, HOY)?.hasta).toBe('2027-03-10');
    expect(rangoDe(alReves, HOY)?.hasta).toBe('2027-03-10');
  });

  it('con fecha final corre de punta a punta, incluidos los dos extremos', () => {
    const a = acuerdo({ id: '5', vigencia_desde: '2027-03-10T00:00:00.000Z', vigencia_hasta: '2027-03-12T00:00:00.000Z' });
    expect(correEl(a, '2027-03-10', HOY)).toBe(true);
    expect(correEl(a, '2027-03-12', HOY)).toBe(true);
    expect(correEl(a, '2027-03-13', HOY)).toBe(false);
  });
});

describe('mkt-calendario · los días', () => {
  const lista = [
    acuerdo({ id: 'a', vigencia_desde: '2027-03-10', vigencia_hasta: '2027-03-12' }),
    acuerdo({ id: 'b', vigencia_desde: '2027-03-11', vigencia_hasta: '2027-03-11' }),
    acuerdo({ id: 'c', status: 'borrador', vigencia_desde: '2027-03-11', vigencia_hasta: '2027-03-20' }),
    acuerdo({ id: 'd', status: 'cancelado', vigencia_desde: '2027-03-11', vigencia_hasta: '2027-03-20' }),
  ];
  const dias = armarSemanas(lista, '2027-03', '2027-03-11').flat();
  const dia = (f: string) => {
    const d = dias.find((x) => x.fecha === f);
    if (!d) throw new Error(`no se pintó el ${f}`);
    return d;
  };

  it('marca qué arranca, qué termina y qué sólo corre', () => {
    expect(dia('2027-03-10').arrancan.map((a) => a.id)).toEqual(['a']);
    expect(dia('2027-03-12').terminan.map((a) => a.id)).toEqual(['a']);
    expect(dia('2027-03-11').corren.map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('el de un solo día arranca y no se cuenta además como «termina»', () => {
    expect(dia('2027-03-11').arrancan.map((a) => a.id)).toEqual(['b']);
    expect(dia('2027-03-11').terminan).toEqual([]);
  });

  it('el borrador y el cancelado no se dibujan en los días', () => {
    expect(dia('2027-03-15').corren).toEqual([]);
  });

  it('marca hoy y los días que no son del mes', () => {
    expect(dia('2027-03-11').esHoy).toBe(true);
    expect(dia('2027-04-01').delMes).toBe(false);
  });

  it('el «hasta agotar» abierto no «termina» hoy: sigue, y mañana ya no se dibuja', () => {
    const abierto = acuerdo({ id: 'e', vigencia_desde: '2027-03-08', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar' });
    const d = armarSemanas([abierto], '2027-03', '2027-03-11').flat();
    const hoy = d.find((x) => x.fecha === '2027-03-11');
    const manana = d.find((x) => x.fecha === '2027-03-12');
    expect(hoy?.corren.map((a) => a.id)).toEqual(['e']);
    expect(hoy?.terminan).toEqual([]);
    expect(manana?.corren).toEqual([]);
  });
});

describe('mkt-calendario · las temporadas de cada semana', () => {
  const nino = temporada('n', 'Día del Niño', '2027-04-01', '2027-04-30');
  const madres = temporada('m', 'Día de las Madres', '2027-04-15', '2027-05-10');

  it('dos temporadas que se cruzan van en carriles distintos', () => {
    const fr = franjasDeSemana([nino, madres], semanasDelMes('2027-04')[2]); // lunes 12 a domingo 18
    const n = fr.find((f) => f.nombre === 'Día del Niño');
    const m = fr.find((f) => f.nombre === 'Día de las Madres');
    if (!n || !m) throw new Error('falta una temporada en la semana');
    expect([n.colDesde, n.colHasta, n.vieneDeAntes, n.sigueDespues]).toEqual([1, 7, true, true]);
    expect([m.colDesde, m.colHasta, m.vieneDeAntes]).toEqual([4, 7, false]);
    expect(n.carril).not.toBe(m.carril);
  });

  it('cada temporada conserva su renglón de una semana a la siguiente (visto en la captura de abril)', () => {
    // Del 19 al 25 de abril las dos cubren la semana entera: con el orden por nombre, las Madres subían al primer
    // renglón y el Niño bajaba al segundo, al revés que la semana anterior.
    const renglones = (i: number) => franjasDeSemana([madres, nino], semanasDelMes('2027-04')[i]).map((f) => [f.nombre, f.carril]);
    expect(renglones(2)).toEqual([['Día del Niño', 0], ['Día de las Madres', 1]]);
    expect(renglones(3)).toEqual([['Día del Niño', 0], ['Día de las Madres', 1]]);
    expect(renglones(4)).toEqual([['Día del Niño', 0], ['Día de las Madres', 1]]);
  });

  it('dos que no se tocan dentro de la semana comparten carril', () => {
    const a = temporada('a', 'A', '2027-03-01', '2027-03-03');
    const b = temporada('b', 'B', '2027-03-05', '2027-03-20');
    const fr = franjasDeSemana([a, b], semanasDelMes('2027-03')[0]);
    expect(fr.map((f) => [f.nombre, f.carril])).toEqual([['A', 0], ['B', 0]]);
  });

  it('lo propuesto se distingue de lo confirmado', () => {
    const p = temporada('p', 'Propuesta', '2027-03-01', '2027-03-31', 'propuesta');
    expect(franjasDeSemana([p], semanasDelMes('2027-03')[1])[0].confirmada).toBe(false);
  });

  it('la leyenda lista las temporadas que tocan el mes, por fecha', () => {
    expect(temporadasDelMes([madres, nino], '2027-05').map((t) => t.nombre)).toEqual(['Día de las Madres']);
    expect(temporadasDelMes([madres, nino], '2027-04').map((t) => t.nombre)).toEqual(['Día del Niño', 'Día de las Madres']);
  });
});

describe('mkt-calendario · las cifras y sus renglones', () => {
  const HOY = '2027-03-15';
  const lista = [
    acuerdo({ id: 'antes', vigencia_desde: '2027-02-20', vigencia_hasta: null, vigencia_hasta_texto: 'Hasta agotar' }),
    acuerdo({ id: 'marzo', vigencia_desde: '2027-03-05', vigencia_hasta: '2027-03-25' }),
    acuerdo({ id: 'abril', vigencia_desde: '2027-04-02', vigencia_hasta: '2027-04-10' }),
    acuerdo({ id: 'borr', status: 'borrador', vigencia_desde: '2027-06-01', vigencia_hasta: '2027-06-10' }),
    acuerdo({ id: 'esp', status: 'autorizado', etapa: 'esperando_proveedor', dias_esperando: 4, vigencia_desde: '2027-01-01', vigencia_hasta: '2027-01-31' }),
    acuerdo({ id: 'canc', status: 'cancelado', vigencia_desde: '2027-03-15', vigencia_hasta: '2027-03-20' }),
    // Cancelado sin fecha final: antes contaba en todos los meses desde su arranque.
    acuerdo({ id: 'canc-sin-fin', status: 'cancelado', vigencia_desde: '2027-01-10', vigencia_hasta: null, closed_on: '2027-01-20' }),
  ];

  it('«corren» cuenta lo que toca el mes, también lo que viene de antes y sigue abierto', () => {
    expect(filasDe('corren', lista, '2027-03', HOY).map((a) => a.id)).toEqual(['antes', 'marzo']);
  });

  it('en un mes que no ha llegado, el «hasta agotar» abierto no se cuenta como si corriera: se declara aparte', () => {
    expect(filasDe('corren', lista, '2027-04', HOY).map((a) => a.id)).toEqual(['abril']);
    expect(filasDe('sinfin', lista, '2027-04', HOY).map((a) => a.id)).toEqual(['antes']);
  });

  it('en un mes que ya pasó no hay «sin fin»: todo lo de ese mes se sabe', () => {
    expect(filasDe('sinfin', lista, '2027-02', HOY)).toEqual([]);
    expect(filasDe('corren', lista, '2027-02', HOY).map((a) => a.id)).toEqual(['antes']);
  });

  it('«arrancan» cuenta sólo lo que empieza dentro del mes', () => {
    expect(filasDe('arrancan', lista, '2027-03', HOY).map((a) => a.id)).toEqual(['marzo']);
  });

  it('«borradores» y «esperando al proveedor» son todos, del mes que sean', () => {
    expect(filasDe('borradores', lista, '2027-03', HOY).map((a) => a.id)).toEqual(['borr']);
    expect(filasDe('esperando', lista, '2027-03', HOY).map((a) => a.id)).toEqual(['esp']);
  });

  it('«esperando» pone arriba lo que más días lleva esperando', () => {
    const esperan = [
      acuerdo({ id: 'nuevo', etapa: 'esperando_proveedor', dias_esperando: 2, vigencia_desde: '2027-01-01' }),
      acuerdo({ id: 'viejo', etapa: 'esperando_proveedor', dias_esperando: 30, vigencia_desde: '2027-02-01' }),
      acuerdo({ id: 'sin-dato', etapa: 'esperando_proveedor', dias_esperando: null, vigencia_desde: '2026-12-01' }),
    ];
    expect(filasDe('esperando', esperan, '2027-03', HOY).map((a) => a.id)).toEqual(['viejo', 'nuevo', 'sin-dato']);
  });

  it('las canceladas se cuentan aparte, sólo en los meses que habrían corrido', () => {
    expect(filasDe('canceladas', lista, '2027-03', HOY).map((a) => a.id)).toEqual(['canc']);
    expect(filasDe('canceladas', lista, '2027-04', HOY)).toEqual([]);
    expect(filasDe('canceladas', lista, '2027-01', HOY).map((a) => a.id)).toEqual(['canc-sin-fin']);
    expect(filasDe('canceladas', lista, '2027-02', HOY)).toEqual([]);
  });

  it('cada cifra es el número de sus renglones', () => {
    const c = cuentasDelMes(lista, '2027-03', HOY);
    expect(c).toEqual({ corren: 2, arrancan: 1, borradores: 1, esperando: 1, canceladas: 1, sinfin: 1 });
  });

  it('un día elegido lista lo que corre ese día; después de hoy, el abierto ya no', () => {
    expect(filasDe({ dia: '2027-03-10' }, lista, '2027-03', HOY).map((a) => a.id)).toEqual(['antes', 'marzo']);
    expect(filasDe({ dia: '2027-03-30' }, lista, '2027-03', HOY)).toEqual([]);
  });
});

describe('mkt-calendario · la vigencia en la tabla', () => {
  it('pone el año cuando no es el del mes que se ve', () => {
    const a = acuerdo({ id: 'v1', vigencia_desde: '2026-12-20', vigencia_hasta: '2027-01-15' });
    expect(vigenciaDelCalendario(a, '2027-01')).toBe('20 dic 2026 → 15 ene');
    expect(fechaCorta('2027-03-09', '2027-03')).toBe('9 mar');
  });

  it('un «hasta agotar» dice si sigue abierto o qué día se cerró', () => {
    const abierto = acuerdo({ id: 'v2', vigencia_desde: '2027-03-10', vigencia_hasta_texto: 'Hasta agotar' });
    const cerrado = acuerdo({ id: 'v3', status: 'cerrado', vigencia_desde: '2027-03-10', vigencia_hasta_texto: 'Hasta agotar', closed_on: '2027-03-19' });
    expect(vigenciaDelCalendario(abierto, '2027-03')).toBe('10 mar → hasta agotar, sigue abierto');
    expect(vigenciaDelCalendario(cerrado, '2027-03')).toBe('10 mar → hasta agotar, cerró el 19 mar');
  });
});

describe('mkt-calendario · la dirección', () => {
  it('lee la vista de `?ver=`; una inválida cae en «corren»', () => {
    expect(vistaDe('esperando')).toBe('esperando');
    expect(vistaDe('sinfin')).toBe('sinfin');
    expect(vistaDe('2027-03-09')).toEqual({ dia: '2027-03-09' });
    expect(vistaDe('2027-02-30')).toBe('corren');
    expect(vistaDe('cualquier')).toBe('corren');
  });
});
