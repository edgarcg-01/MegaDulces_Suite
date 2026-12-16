import type { DepositoIdentificadoDto, DepositoPorIdentificarDto, DestinoDelDeposito } from '@megadulces/contracts';
import {
  completarReparto, comoSeSupo, cuando, cuentaDe, cuentasAtrasadas, dePeriodo, deQuienEs, diaCorto, diaDeLaVenta, diasDeVenta, enUnaLinea, faltaPorRepartir, haceCuanto, lecturaDelPrimero, leerImporte,
  loDeKepler, masDias, noCoincide, ordenar, periodo, porCuenta, porQue, quienGano, sumar,
} from './depositos.ui';

/** `[CSU.51]` R1 — Lo que dicen las dos pantallas. Nombres, cuentas y cifras inventados. */
const pendiente = (x: Partial<DepositoPorIdentificarDto>): DepositoPorIdentificarDto => ({
  id: '1', banco: 'BBVA', cuenta: '1111', fecha: '2026-11-20', importe: 100, como_entro: 'Efectivo en ventanilla', referencia: null, dice: null, texto: '', cola: 'tiendas',
  puede_ser_de_otro: false, pista: null, pasado: null, ...x,
});
const tienda = (sucursal: string, ...dias: string[]): DestinoDelDeposito => ({ tipo: 'tienda', partes: dias.map((dia_venta) => ({ sucursal, dia_venta, importe: 50 })), dias_posibles: [] });
const identificado = (x: Partial<DepositoIdentificadoDto>): DepositoIdentificadoDto => ({
  id: '1', banco: 'BBVA', cuenta: '1111', fecha: '2026-11-20', importe: 1234.5, como_entro: '', referencia: null, dice: null, texto: '', cola: 'tiendas', destino: tienda('03', '2026-11-19'),
  cliente_nombre: null, fuente: 'terminal', evidencia: null, persona: null, en_kepler: 'coincide', kepler: null, dia_imposible: false, ...x,
});
const enKepler = (destino: DestinoDelDeposito | null, cliente_nombre: string | null = null) => ({ documento: 'U-A-10', folio: '0000001', destino, cliente_nombre });

describe('[CSU.51] los días', () => {
  it('nombra el día del banco sin correrlo por la zona horaria', () => {
    expect([diaCorto('2026-11-20'), diaCorto('2026-12-01'), masDias('2026-12-01', -1)]).toEqual(['Vie 20 nov', 'Mar 1 dic', '2026-11-30']);
  });

  it('el periodo repite el mes sólo si cambia', () => {
    expect([periodo('2026-11-20', '2026-11-20'), periodo('2026-12-01', '2026-12-14'), periodo('2026-11-16', '2026-12-14'), periodo('2025-12-30', '2026-12-02')])
      .toEqual(['el viernes 20 de noviembre', 'del 1 al 14 de diciembre', 'del 16 de noviembre al 14 de diciembre', 'del 30 de diciembre al 2 de diciembre']);
    expect([dePeriodo('2026-11-20', '2026-11-20'), dePeriodo('2026-12-01', '2026-12-14')]).toEqual(['del viernes 20 de noviembre', 'del 1 al 14 de diciembre']);
  });

  it('las cuentas atrasadas se nombran, con el día hasta el que se sabe', () => {
    const a = { banco: 'BBVA', cuenta: '1111', hasta: '2026-11-30' }, b = { banco: 'BanBajío', cuenta: '123', hasta: '2026-12-02' }, nunca = { banco: 'Santander', cuenta: '4444', hasta: null };
    expect([[], [a], [a, b], [nunca, a], [nunca, { ...nunca, cuenta: '5555' }], [a, b, nunca], [a, b, nunca, nunca]].map(cuentasAtrasadas)).toEqual([
      '',
      'El estado de cuenta de BBVA 1111 llega al 30 de noviembre.',
      'El estado de cuenta de BBVA 1111 llega al 30 de noviembre y el de BanBajío 0123, al 2 de diciembre.',
      'No se ha subido el estado de cuenta de Santander 4444 y el de BBVA 1111 llega al 30 de noviembre.',
      'No se ha subido el estado de cuenta de Santander 4444 y tampoco el de Santander 5555.',
      'El estado de cuenta de BBVA 1111 llega al 30 de noviembre, el de BanBajío 0123, al 2 de diciembre, y otra cuenta va atrasada.',
      'El estado de cuenta de BBVA 1111 llega al 30 de noviembre, el de BanBajío 0123, al 2 de diciembre, y otras 2 cuentas van atrasadas.',
    ]);
  });

  it('la hora es la de México, y lo reciente se dice en minutos', () => {
    const t = '2026-11-23T15:12:00.000Z';
    expect(cuando(t)).toBe('23 nov 9:12');
    expect([haceCuanto(t, Date.parse(t) + 20_000), haceCuanto(t, Date.parse(t) + 150_000), haceCuanto(t, Date.parse(t) + 7_200_000)]).toEqual(['hace un momento', 'hace 2 min', '23 nov 9:12']);
  });

  it('los días a la mano son los tres anteriores al primer depósito, y el tope es ese mismo día', () => {
    expect(diasDeVenta([{ fecha: '2026-11-20' }, { fecha: '2026-11-23' }]))
      .toEqual({ min: '2026-10-23', max: '2026-11-20', aLaMano: ['2026-11-19', '2026-11-18', '2026-11-17'] });
    expect(diasDeVenta([])).toBeNull();
  });
});

describe('[CSU.51] cuentas e importes', () => {
  it('la cuenta lleva sus cuatro números aunque el banco mande tres', () => {
    expect([cuentaDe({ banco: 'BanBajío', cuenta: '123' }), cuentaDe({ banco: 'BBVA', cuenta: '4567' })]).toEqual(['BanBajío 0123', 'BBVA 4567']);
  });

  it('suma al centavo', () => expect(sumar([{ importe: 0.1 }, { importe: 0.2 }, { importe: 1.01 }])).toBe(1.31));

  it('cuenta por cuenta, en orden', () => {
    expect(porCuenta([pendiente({ cuenta: '2222' }), pendiente({}), pendiente({ cuenta: '2222' })])).toEqual([{ cuenta: 'BBVA 1111', n: 1 }, { cuenta: 'BBVA 2222', n: 2 }]);
  });

  it('un importe se lee con o sin comas y signo de pesos; un folio con ceros también es un número, y las letras no', () => {
    expect(['$30,047.00', ' 30047 ', '30,047.5', '3,00', 'C1200', '', '0'].map(leerImporte)).toEqual([30047, 30047, 30047.5, null, null, null, null]);
  });

  it('lo más viejo primero y las fichas de una cuenta juntas, por folio', () => {
    const xs = [pendiente({ id: 'c', referencia: '12' }), pendiente({ id: 'b', referencia: '9' }), pendiente({ id: 'a', fecha: '2026-11-18', cuenta: '9999' })];
    expect(ordenar(xs, 'tiendas').map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('en clientes va primero lo que alguien pasó, luego lo que trae clave y luego lo que trae algo escrito', () => {
    const xs = [
      pendiente({ id: 'nada', fecha: '2026-11-01' }), pendiente({ id: 'escrito', dice: 'PAGO' }), pendiente({ id: 'clave', dice: 'C9', pista: { texto: 'C9', clientes: [] } }),
      pendiente({ id: 'pasado', pasado: { por: 'Ana', en: '2026-11-23T15:00:00Z', nota: null } }),
    ];
    expect(ordenar(xs, 'telemarketing').map((x) => x.id)).toEqual(['pasado', 'clave', 'escrito', 'nada']);
  });
});

describe('[CSU.51] repartir un depósito en varios días', () => {
  const r = (importe: string, tocado: boolean) => ({ dia: null, importe, tocado });

  it('el renglón que nadie escribió lleva lo que falta', () => {
    expect(completarReparto(47387.64, [r('17,387.64', true), r('', false)]).map((x) => x.importe)).toEqual(['17,387.64', '30,000.00']);
    expect(completarReparto(100, [r('100', true), r('5.00', false)]).map((x) => x.importe)).toEqual(['100', '']);
  });

  it('con dos sin escribir no adivina', () => expect(completarReparto(100, [r('', false), r('', false)]).map((x) => x.importe)).toEqual(['', '']));

  it('dice cuánto falta o sobra, y calla si un importe no se entiende', () => {
    expect([faltaPorRepartir(100, [r('60.10', true), r('39.90', true)]), faltaPorRepartir(100, [r('60', true)]), faltaPorRepartir(100, [r('120', true)]), faltaPorRepartir(100, [r('abc', true)])])
      .toEqual([0, 40, -20, null]);
  });
});

describe('[CSU.51] de quién es', () => {
  const cliente: DestinoDelDeposito = { tipo: 'cliente', sucursal: '06', cliente: 'C900' };

  it('nombra la sucursal, nunca su código', () => {
    expect(deQuienEs(tienda('03', '2026-11-19'), null)).toEqual({ quien: '8 Esquinas', detalle: null });
    expect(deQuienEs(cliente, 'Abarrotes Uno')).toEqual({ quien: 'Abarrotes Uno', detalle: 'Canindo, C900' });
    expect(deQuienEs(cliente, null).quien).toBe('Cliente C900');
    expect(deQuienEs({ tipo: 'no_es_venta', categoria: 'prestamo_recibido' }, null).quien).toBe('Préstamo');
    expect(deQuienEs(null, null).quien).toBe('Sin dato');
  });

  it('varios días van del más nuevo al más viejo; si el banco junta el fin de semana, entre cuáles está', () => {
    const finde: DestinoDelDeposito = { tipo: 'tienda', partes: [{ sucursal: '03', dia_venta: null, importe: 1 }], dias_posibles: ['2026-11-20', '2026-11-21', '2026-11-22'] };
    expect([diaDeLaVenta(tienda('03', '2026-11-18', '2026-11-19')), diaDeLaVenta(finde), diaDeLaVenta(tienda('03', '2026-11-19')), diaDeLaVenta(cliente)])
      .toEqual(['Jue 19 y mié 18', 'Vie 20 a dom 22', 'Jue 19 nov', null]);
    expect([enUnaLinea(finde, null), enUnaLinea(tienda('03', '2026-11-19'), null), enUnaLinea(cliente, 'Abarrotes Uno')]).toEqual(['8 Esquinas, vie 20 a dom 22', '8 Esquinas, jue 19', 'Abarrotes Uno']);
  });

  it('cómo se supo: la persona y la hora, o la regla', () => {
    expect([comoSeSupo({ fuente: 'persona', persona: { act_id: 'a', por: 'Ana', en: '2026-11-23T15:12:00Z' } }), comoSeSupo({ fuente: 'terminal', persona: null })]).toEqual(['Ana, 23 nov 9:12', 'Terminal de tarjeta']);
  });
});

describe('[CSU.51] contra Kepler', () => {
  const otroDia = identificado({ en_kepler: 'distinto', kepler: enKepler(tienda('03', '2026-11-18')) });
  const otraTienda = identificado({ en_kepler: 'distinto', kepler: enKepler(tienda('06', '2026-11-19')) });
  const imposible = identificado({ destino: null, en_kepler: 'capturado', dia_imposible: true, kepler: enKepler(tienda('03', '2026-11-22')) });

  it('sólo dice lo que es distinto', () => {
    expect([otroDia, otraTienda, imposible].map(loDeKepler)).toEqual(['Mié 18 nov', 'Canindo, jue 19', 'Dom 22 nov, posterior al depósito']);
    expect([otroDia, otraTienda, imposible].every(noCoincide)).toBe(true);
    const falta = identificado({ en_kepler: 'falta' });
    expect([loDeKepler(falta), noCoincide(falta), loDeKepler(identificado({}))]).toEqual(['Falta capturar', false, 'Coincide']);
    // De una cuenta que no se concilia no se sabe: no es que falte.
    expect([loDeKepler(identificado({ en_kepler: 'sin_dato' })), noCoincide(identificado({ en_kepler: 'sin_dato' }))]).toEqual(['Sin dato', false]);
  });

  it('la lectura del primero nombra las dos versiones', () => {
    expect(lecturaDelPrimero(otroDia)).toBe('8 Esquinas, $1,234.50: aquí es la venta del jueves 19 y en Kepler, la del miércoles 18.');
    expect(lecturaDelPrimero(otraTienda)).toBe('8 Esquinas, $1,234.50: en Kepler está como Canindo, jue 19.');
    expect(lecturaDelPrimero(imposible)).toMatch(/llegó el viernes 20 y Kepler lo tiene en una venta posterior\.$/);
  });
});

describe('[CSU.51] lo que no se guardó', () => {
  it('dice quién ganó, en qué lo puso y hace cuánto', () => {
    const en = '2026-11-23T15:12:00Z';
    const gano = (destino: DestinoDelDeposito, cliente_nombre: string | null = null) => quienGano({ act_id: 'a', por: 'Ana', en, destino, cliente_nombre }, Date.parse(en) + 130_000);
    expect([gano(tienda('06', '2026-11-19')), gano({ tipo: 'cliente', sucursal: '06', cliente: 'C900' }, 'Abarrotes Uno'), gano({ tipo: 'no_es_venta', categoria: 'prestamo_recibido' })])
      .toEqual(['Ana lo puso en Canindo, jue 19, hace 2 min.', 'Ana lo puso a nombre de Abarrotes Uno, hace 2 min.', 'Ana lo puso como préstamo, hace 2 min.']);
  });

  it('por qué falló: nada de la bodega ni del inventario, y con la salida', () => {
    const casos = [porQue({ status: 0 }, 'ver los depósitos'), porQue({ status: 503 }, 'ver los depósitos'), porQue(null, 'ver los depósitos')];
    expect(casos[0]).toBe('No hubo respuesta del servidor al ver los depósitos. Revisa tu conexión y vuelve a intentar.');
    expect(casos[1]).toBe('El servidor falló al ver los depósitos (error 503). Vuelve a intentar; si sigue igual, avisa a sistemas.');
    expect(casos.join(' ')).not.toMatch(/bodega|inventario|WiFi|desde acá/i);
  });

  it('el permiso que falta es el de esta pantalla, no el de inventario', () => {
    expect(porQue({ status: 403 }, 'identificar depósitos')).toMatch(/^Tu usuario no tiene permiso para identificar depósitos\./);
  });
});
