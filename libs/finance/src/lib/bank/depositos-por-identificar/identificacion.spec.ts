import type { DestinoDelDeposito } from '@megadulces/contracts';

import { llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import { diaDeDeposito, type CalendarioBancario } from '../depositos-terminal/detector';
import {
  canalDelDeposito, coinciden, colasPorCuenta, diasPosiblesDeTarjeta, errorDeIdentificacion, leerDeposito, llaveDeCola,
  type ContextoDeLectura, type HechosDelDeposito,
} from './identificacion';

/**
 * Los valores esperados son de renglones reales de noviembre y diciembre de 2026, leídos por la persona que llenaba el
 * libro o por el corte de Kepler al que se aplicó el cobro (nunca por este motor). Las claves de cliente son inventadas.
 */
const CAL: CalendarioBancario = { desde: '2026-10-01', hasta: '2026-12-31', inhabiles: new Set(['2026-11-02', '2026-11-16']), fuente: 'prueba' };
const ABASTOS = 'VENTAS CREDITO/145096833 TERMINALES PUNTO DE VENTA';

const ctx = (x: Partial<ContextoDeLectura> = {}): ContextoDeLectura => ({
  terminales: new Map([[llaveDeTerminal('4176', '5096833'), { sucursal: '08' }]]),
  sucursales: new Set(['01', '02', '03', '04', '05', '06', '07', '08']),
  clientes: [
    { sucursal: '06', codigo: 'C9001', rfc: 'XAXX010101000' }, { sucursal: '08', codigo: 'C9001' }, { sucursal: '08', codigo: 'C9002' },
    { sucursal: '01', codigo: '712034' }, // D7: choca con la llave 0712034 (tienda 07 el 3-dic), por eso es de seis
  ],
  calendario: CAL,
  diasConDeposito: new Set([diaDeDeposito('4176', '5096833', '2026-12-03')]),
  colas: new Map([
    [llaveDeCola('4176', 'efectivo'), { cola: 'tiendas', mixta: true, vistos: 208, de_tienda: 86 }],
    [llaveDeCola('6721', 'efectivo'), { cola: 'telemarketing', mixta: false, vistos: 205, de_tienda: 0 }],
  ]),
  ...x,
});
const dep = (x: Partial<HechosDelDeposito> = {}): HechosDelDeposito =>
  ({ line_key: 'k1', cuenta: '4176', fecha: '2026-12-04', importe: 1000, concepto: 'DEPOSITO EN EFECTIVO/0012345', ...x });
const tienda = (sucursal: string, dia_venta: string | null, importe = 1000): DestinoDelDeposito =>
  ({ tipo: 'tienda', partes: [{ sucursal, dia_venta, importe }], dias_posibles: [] });

describe('[CSU.51] la tarjeta sale sola', () => {
  it('entre semana: la tienda de su terminal y el día anterior (viernes 4-dic → jueves 3; el libro decía otro, Kepler da la razón)', () => {
    const l = leerDeposito(dep({ concepto: ABASTOS }), ctx());
    expect(l).toMatchObject({ identificado: true, fuente: 'terminal', canal: 'tarjeta', cola: 'tiendas', destino: tienda('08', '2026-12-03') });
  });
  it('el lunes junta viernes, sábado y domingo: dice la tienda y entre qué días, nunca un día inventado', () => {
    const l = leerDeposito(dep({ concepto: ABASTOS, fecha: '2026-12-07' }), ctx());
    expect(l.identificado).toBe(true);
    expect(l.destino).toEqual({ tipo: 'tienda', partes: [{ sucursal: '08', dia_venta: null, importe: 1000 }], dias_posibles: ['2026-12-04', '2026-12-05', '2026-12-06'] });
  });
  it('después de un feriado, desde el último día hábil (martes 3-nov → viernes 30-oct a lunes 2-nov)', () => {
    expect(diasPosiblesDeTarjeta('2026-11-03', CAL)).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  });
  it('sin calendario declarado no hay día ni días posibles', () => {
    const l = leerDeposito(dep({ concepto: ABASTOS }), ctx({ calendario: null }));
    expect(l.destino).toEqual(tienda('08', null));
  });
  it('si su terminal no depositó la víspera, no afirma el día ([CB.102.4])', () => {
    const l = leerDeposito(dep({ concepto: ABASTOS }), ctx({ diasConDeposito: new Set() }));
    expect(l.destino).toMatchObject({ partes: [{ dia_venta: null }], dias_posibles: ['2026-12-03'] });
  });
  it('una terminal que nadie conoce se pide, y a tiendas', () => {
    expect(leerDeposito(dep({ concepto: 'VENTAS DEBITO/145999999 TERMINALES PUNTO DE VENTA' }), ctx()))
      .toMatchObject({ identificado: false, canal: 'tarjeta', cola: 'tiendas', destino: null });
  });
});

describe('[CSU.51] la referencia y el cliente', () => {
  it('la tienda que pone SSMMDDV sale sola, con su día', () => {
    expect(leerDeposito(dep({ referencia: '0812032' }), ctx())).toMatchObject({ identificado: true, fuente: 'referencia', evidencia: '0812032', destino: tienda('08', '2026-12-03') });
  });
  it('⛔ D7: la referencia vieja de seis dígitos ya no identifica a la tienda', () => {
    expect(leerDeposito(dep({ referencia: '081203' }), ctx()).fuente).not.toBe('referencia');
  });
  it('un código de cliente que es de una sola cuenta sale solo, y es de telemarketing', () => {
    expect(leerDeposito(dep({ concepto: 'SPEI RECIBIDO C9002' }), ctx()))
      .toMatchObject({ identificado: true, cola: 'telemarketing', destino: { tipo: 'cliente', sucursal: '08', cliente: 'C9002' } });
  });
  it('el mismo código en dos sucursales se pide; con su sucursal adelante, no', () => {
    expect(leerDeposito(dep({ concepto: 'SPEI RECIBIDO C9001' }), ctx()).identificado).toBe(false);
    expect(leerDeposito(dep({ concepto: 'SPEI RECIBIDO MD06C9001' }), ctx()).destino).toEqual({ tipo: 'cliente', sucursal: '06', cliente: 'C9001' });
  });
  it('el RFC genérico no identifica a nadie', () => {
    expect(leerDeposito(dep({ concepto: 'SPEI RECIBIDO', rfc_ordenante: 'XAXX010101000' }), ctx()).identificado).toBe(false);
  });
  it('una «Entrega de Recursos» se pide aunque el clasificador la llame traspaso: una de dos era de un cliente', () => {
    expect(leerDeposito(dep({ cuenta: '4166', concepto: 'Entrega de Recursos por 1,000.00 mxn de la cuenta 12345678' }), ctx()))
      .toMatchObject({ identificado: false, cola: 'tesoreria' });
  });
  it.each([
    ['SPEI DEVUELTO BANORTE', 'devolucion_spei'], ['DEPOSITO DE PRESTAMO/9869773920', 'prestamo_recibido'],
    ['COMPENSACION POR RETRASO/COMP SPEI', 'otro_abono_del_banco'], ['SPEI 03112026 COMPENSACION DESFASE SPEI', 'otro_abono_del_banco'],
  ])('no es venta y sale solo, en Tesorería: %s', (concepto, categoria) => {
    expect(leerDeposito(dep({ concepto }), ctx())).toMatchObject({ identificado: true, fuente: 'banco', cola: 'tesoreria', destino: { tipo: 'no_es_venta', categoria } });
  });
});

describe('[CSU.51] BBVA pega la referencia a su folio', () => {
  it('la clave del cliente se lee y sale sola', () => {
    expect(leerDeposito(dep({ concepto: 'DEPOSITO EN EFECTIVO/0021314000C9002', referencia: '0021314000C9002' }), ctx()))
      .toMatchObject({ identificado: true, fuente: 'referencia', evidencia: 'C9002', cola: 'telemarketing', destino: { tipo: 'cliente', sucursal: '08', cliente: 'C9002' } });
  });
  it('la referencia SSMMDDV de la tienda también, aunque venga con su cero', () => {
    expect(leerDeposito(dep({ concepto: 'DEPOSITO EN EFECTIVO/002131400812032', referencia: '002131400812032' }), ctx()))
      .toMatchObject({ identificado: true, evidencia: '0812032', destino: tienda('08', '2026-12-03') });
  });
  it('⛔ si es una tienda y un día, y también la clave de un cliente, no se elige: se pide con su pista', () => {
    expect(leerDeposito(dep({ concepto: 'DEPOSITO EN EFECTIVO/002131400712034' }), ctx()))
      .toMatchObject({ identificado: false, cola: 'telemarketing', pista: { texto: '712034', clientes: [{ sucursal: '01', cliente: '712034' }] } });
  });
  it('una clave que nadie tiene es pista, y es de telemarketing aunque la cuenta sea mixta', () => {
    expect(leerDeposito(dep({ concepto: 'DEPOSITO EN EFECTIVO/0021449SELA GOM' }), ctx()))
      .toMatchObject({ identificado: false, cola: 'telemarketing', puede_ser_de_otro: false, pista: { texto: 'SELA GOM', clientes: [] } });
  });
  it('el folio solo no es una referencia', () => {
    expect(leerDeposito(dep({ concepto: 'DEPOSITO EN EFECTIVO/0021314' }), ctx())).toMatchObject({ cola: 'tiendas', pista: null });
  });
});

describe('[CSU.51] a quién le toca lo que nadie sabe', () => {
  it('la cuenta que sólo recibe clientes, a telemarketing', () => {
    expect(leerDeposito(dep({ cuenta: '6721' }), ctx())).toMatchObject({ identificado: false, cola: 'telemarketing', puede_ser_de_otro: false });
  });
  it('⛔ la cuenta mixta empieza en tiendas y lo dice: telemarketing no recibe depósitos de tienda', () => {
    expect(leerDeposito(dep(), ctx())).toMatchObject({ cola: 'tiendas', puede_ser_de_otro: true });
  });
  it('lo que alguien pasó a otro, es de ese otro', () => {
    expect(leerDeposito(dep({ turnado_a: 'telemarketing' }), ctx())).toMatchObject({ cola: 'telemarketing', puede_ser_de_otro: false });
  });
  it('ya identificado, queda en la lista de lo que es, aunque lo hayan pasado', () => {
    const persona = { destino: { tipo: 'no_es_venta', categoria: 'prestamo_recibido' } as DestinoDelDeposito, por: 'Ana', en: '2026-12-05T10:00:00Z' };
    expect(leerDeposito(dep({ turnado_a: 'telemarketing', persona }), ctx())).toMatchObject({ identificado: true, cola: 'tesoreria' });
  });
  it('una devolución sin identificar, o una cuenta sin historia, a Tesorería', () => {
    expect(leerDeposito(dep({ concepto: 'DEVOLUCION DE CHEQUE' }), ctx())).toMatchObject({ identificado: false, cola: 'tesoreria' });
    expect(leerDeposito(dep({ cuenta: '1621' }), ctx()).cola).toBe('tesoreria');
  });
  it('la regla sale de lo capturado: 9 de 10 de un lado, con 20 o más', () => {
    const h = (cuenta: string, documento: string, n: number) => Array.from({ length: n }, () => ({ cuenta, documento, concepto: 'DEPOSITO EN EFECTIVO' }));
    const r = colasPorCuenta([...h('A', 'U-A-5', 18), ...h('A', 'U-A-7', 2), ...h('B', 'U-A-5', 17), ...h('B', 'U-A-7', 3), ...h('C', 'U-A-7', 19), ...h('D', 'N-A-26', 50)]);
    expect(r.get('A|efectivo')).toEqual({ cola: 'tiendas', mixta: false, vistos: 20, de_tienda: 18 });
    expect(r.get('B|efectivo')).toMatchObject({ cola: 'tiendas', mixta: true });
    expect(r.has('C|efectivo')).toBe(false);
    expect(r.has('D|efectivo')).toBe(false);
  });
  it('el canal se lee del texto del banco', () => {
    expect(['DULCERIA LOS ALTOS 08991964C', 'DEP.EFECTIVO', 'SPEI RECIBIDO', 'DEPOSITO CHEQUE BBVA/1'].map(canalDelDeposito)).toEqual(['tarjeta', 'efectivo', 'transferencia', 'otro']);
  });
});

describe('[CSU.51] Kepler y la persona', () => {
  const kepler = (d: DestinoDelDeposito | null) => ({ documento: 'U-A-5', folio: '0000123', destino: d });
  const persona = (d: DestinoDelDeposito) => ({ destino: d, por: 'gestora', en: '2026-12-04T10:00' });
  it('lo que Kepler ya tiene sale resuelto, y gana sobre la terminal', () => {
    expect(leerDeposito(dep({ concepto: ABASTOS, kepler: kepler(tienda('08', '2026-12-02')) }), ctx()))
      .toMatchObject({ fuente: 'kepler', evidencia: 'U-A-5 0000123', destino: tienda('08', '2026-12-02') });
  });
  it('casado con un documento que no dice de qué es: no se pide, y tampoco se inventa', () => {
    expect(leerDeposito(dep({ kepler: kepler(null) }), ctx())).toMatchObject({ identificado: true, destino: null, fuente: 'kepler' });
  });
  it('si la persona y Kepler dicen cosas distintas, se ven las dos', () => {
    const l = leerDeposito(dep({ persona: persona(tienda('08', '2026-12-03')), kepler: kepler(tienda('07', '2026-12-03')) }), ctx());
    expect(l.destino).toEqual(tienda('08', '2026-12-03'));
    expect(l.no_coincide).toEqual({ persona: tienda('08', '2026-12-03'), kepler: tienda('07', '2026-12-03') });
  });
  it('si dicen lo mismo, no hay aviso; y un día que uno no sabe no es un desacuerdo', () => {
    expect(leerDeposito(dep({ persona: persona(tienda('08', '2026-12-03')), kepler: kepler(tienda('08', '2026-12-03')) }), ctx()).no_coincide).toBeNull();
    expect(coinciden(tienda('08', '2026-12-03'), tienda('08', null))).toBe(true);
    expect(coinciden(tienda('08', '2026-12-03'), tienda('08', '2026-12-02'))).toBe(false);
  });
  it('un día de venta posterior al depósito no puede ser (caso real: depósito del 19-nov, corte del 20)', () => {
    expect(leerDeposito(dep({ fecha: '2026-11-19', kepler: kepler(tienda('06', '2026-11-20')) }), ctx()).dia_imposible).toBe(true);
    expect(leerDeposito(dep({ kepler: kepler(tienda('06', '2026-12-03')) }), ctx()).dia_imposible).toBe(false);
  });
});

describe('[CSU.51] lo que dice una persona, antes de guardarlo', () => {
  const cat = { sucursales: new Set(['07', '08']), existeCliente: (s: string, c: string) => s === '08' && c === 'C9002', categorias: new Set(['traspaso_entre_cuentas']) };
  const d = { fecha: '2026-12-04', importe: 1000.3 };
  const error = (x: DestinoDelDeposito) => errorDeIdentificacion(x, d, cat);
  const partes = (...p: [string, string | null, number][]): DestinoDelDeposito =>
    ({ tipo: 'tienda', partes: p.map(([sucursal, dia_venta, importe]) => ({ sucursal, dia_venta, importe })), dias_posibles: [] });
  it('una tienda y su día valen; dos días también, si suman al centavo', () => {
    expect(error(partes(['08', '2026-12-03', 1000.3]))).toBeNull();
    expect(error(partes(['08', '2026-12-03', 700.1], ['08', '2026-12-02', 300.2]))).toBeNull();
  });
  it.each([
    ['las_partes_no_suman', partes(['08', '2026-12-03', 700.1], ['08', '2026-12-02', 300.19])],
    ['falta_el_dia', partes(['08', null, 1000.3])],
    ['dia_despues_del_deposito', partes(['08', '2026-12-05', 1000.3])],
    ['dia_muy_atras', partes(['08', '2025-12-03', 1000.3])],
    ['sucursal_desconocida', partes(['99', '2026-12-03', 1000.3])],
    ['parte_repetida', partes(['08', '2026-12-03', 500.3], ['08', '2026-12-03', 500])],
    ['importe_de_parte_invalido', partes(['08', '2026-12-03', 1000.3], ['08', '2026-12-02', 0])],
    ['sin_partes', partes()],
    ['cliente_desconocido', { tipo: 'cliente', sucursal: '07', cliente: 'C9002' } as DestinoDelDeposito],
    ['categoria_invalida', { tipo: 'no_es_venta', categoria: 'cobranza' } as DestinoDelDeposito],
  ])('frena: %s', (esperado, x) => expect(error(x)).toBe(esperado));
});
