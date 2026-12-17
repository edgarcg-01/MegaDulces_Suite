import type { DestinoDelDeposito } from '@megadulces/contracts';

import { llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import { colaVisible, colasDe, hastaDonde, identificado, leerTodos, loDeKepler, porClic, porIdentificar, puedeContestar } from './depositos-por-identificar.armador';
import type { DocumentoDeKepler, HechosDelRango, RenglonDelBanco, RespuestaGuardada } from './depositos-por-identificar.query';

/** `[CSU.51]` R1 — De lo leído a lo que se pinta. Cuentas, folios y clientes inventados. */
const renglon = (x: Partial<RenglonDelBanco> = {}): RenglonDelBanco => ({
  id: 'L1', line_key: 'k1', banco: 'BBVA', cuenta: '9999', fecha: '2026-12-04', importe: 1000, concepto: 'DEPOSITO EN EFECTIVO/0012345',
  referencia: null, contraparte: null, rfc: null, movimiento: 'M1', ...x,
});
const doc = (x: Partial<DocumentoDeKepler> = {}): DocumentoDeKepler => ({ documento: 'U-A-5', folio: '0000701', sucursal: '06', importe: 1000, dias: [{ dia_venta: '2026-12-03', importe: 1000 }], cliente: null, ...x });
const dicho = (x: Partial<RespuestaGuardada> = {}): RespuestaGuardada => ({
  statement_line_id: 'L1', act_id: 'A1', part_no: 1, kind: 'tienda', branch: '06', sale_date: '2026-12-03', customer_code: null, category_code: null, queue: null,
  amount: 1000, note: null, created_by: 'U1', created_by_name: 'Ana', created_at: '2026-12-05T15:00:00.000Z', ...x,
});
const hechos = (x: Partial<HechosDelRango> = {}): HechosDelRango => ({
  desde: '2026-12-01', hasta: '2026-12-10', hoy: '2026-12-11', cobertura: [{ banco: 'BBVA', cuenta: '9999', hasta: '2026-12-10', en_rango: '2026-12-10' }], renglones: [renglon()], kepler: new Map(), respuestas: new Map(), nombres: new Map([['06|C9001', 'TIENDITA TRES']]),
  contexto: {
    terminales: new Map([[llaveDeTerminal('9999', '5096833'), { sucursal: '08' }]]), sucursales: new Set(['06', '08']), clientes: [{ sucursal: '06', codigo: 'C9001' }],
    calendario: null, diasConDeposito: new Set(), colas: new Map([['9999|efectivo', { cola: 'tiendas', mixta: true, vistos: 40, de_tienda: 20 }]]),
  }, ...x,
});
const uno = (h: HechosDelRango) => leerTodos(h)[0];
const tienda = (sucursal: string, ...partes: [string | null, number][]): DestinoDelDeposito =>
  ({ tipo: 'tienda', partes: partes.map(([dia_venta, importe]) => ({ sucursal, dia_venta, importe })), dias_posibles: [] });

describe('lo que dice Kepler', () => {
  it('un corte: la venta es el depósito entero, aunque lo aplicado traiga centavos de más', () => {
    expect(loDeKepler([doc({ dias: [{ dia_venta: '2026-12-03', importe: 999.98 }] })], 1000)?.destino).toEqual(tienda('06', ['2026-12-03', 1000]));
  });
  it('dos cortes de días distintos: lo aplicado a cada uno; y dos cajas del mismo día se suman', () => {
    expect(loDeKepler([doc({ dias: [{ dia_venta: '2026-12-02', importe: 400 }, { dia_venta: '2026-12-03', importe: 600 }] })], 1000)?.destino)
      .toEqual(tienda('06', ['2026-12-02', 400], ['2026-12-03', 600]));
    expect(loDeKepler([doc({ importe: 400, dias: [{ dia_venta: '2026-12-03', importe: 400 }] }), doc({ folio: '0000702', importe: 600, dias: [{ dia_venta: '2026-12-03', importe: 600 }] })], 1000))
      .toEqual({ documento: 'U-A-5', folio: '0000701, 0000702', destino: tienda('06', ['2026-12-03', 1000]) });
  });
  it('un cobro de tienda sin corte: la sucursal sí, el día no', () => {
    expect(loDeKepler([doc({ dias: [] })], 1000)?.destino).toEqual(tienda('06', [null, 1000]));
  });
  it('un traspaso no es venta; lo que no dice de qué es, o mezcla, sólo dice que tiene documento', () => {
    expect(loDeKepler([doc({ documento: 'N-A-26' })], 1000)?.destino).toEqual({ tipo: 'no_es_venta', categoria: 'traspaso_entre_cuentas' });
    expect(loDeKepler([doc({ documento: 'U-A-99' })], 1000)).toEqual({ documento: 'U-A-99', folio: '0000701', destino: null });
    expect(loDeKepler([doc(), doc({ documento: 'U-A-7', cliente: 'C9001' })], 1000)?.destino).toBeNull();
    expect(loDeKepler([doc({ documento: 'U-A-7', cliente: 'C9001' }), doc({ documento: 'U-A-7', cliente: 'C9002' })], 1000)?.destino).toBeNull();
    expect(loDeKepler([], 1000)).toBeNull();
  });
});

describe('contra Kepler', () => {
  const con = (docs: DocumentoDeKepler[], respuestas: RespuestaGuardada[] = [], r: Partial<RenglonDelBanco> = {}) => {
    const h = hechos({ renglones: [renglon(r)], kepler: new Map(docs.length ? [['M1', docs]] : []), respuestas: new Map([['L1', respuestas]]) });
    return identificado(uno(h), h);
  };
  const TERMINAL = 'VENTAS CREDITO/145096833 TERMINALES PUNTO DE VENTA';

  it('la terminal y Kepler dicen la misma sucursal: coincide, «cómo se supo» es la terminal y el día lo completa Kepler', () => {
    expect(con([doc({ sucursal: '08' })], [], { concepto: TERMINAL })).toMatchObject({ fuente: 'terminal', en_kepler: 'coincide', destino: tienda('08', ['2026-12-03', 1000]) });
  });
  it('la terminal dice una y Kepler otra: distinto, y lo de aquí no se cambia por lo de Kepler', () => {
    expect(con([doc()], [], { concepto: TERMINAL })).toMatchObject({ fuente: 'terminal', en_kepler: 'distinto', destino: { partes: [{ sucursal: '08', dia_venta: null }] }, kepler: { destino: { partes: [{ sucursal: '06' }] } } });
  });
  it('sólo lo sabe Kepler: capturado', () => {
    expect(con([doc()])).toMatchObject({ fuente: 'kepler', evidencia: 'U-A-5 0000701', en_kepler: 'capturado', persona: null });
  });
  it('lo dijo una persona y no está en Kepler: falta', () => {
    expect(con([], [dicho()])).toMatchObject({ fuente: 'persona', en_kepler: 'falta', kepler: null, persona: { act_id: 'A1', por: 'Ana' } });
  });
  it('una cuenta que no se concilia con Kepler: no se sabe si falta, y no se dice que falta', () => {
    expect(con([], [dicho()], { movimiento: null })).toMatchObject({ fuente: 'persona', en_kepler: 'sin_dato', kepler: null });
  });
  it('el cliente sale con su nombre, también el que dice Kepler', () => {
    const cli = dicho({ kind: 'cliente', branch: '06', sale_date: null, customer_code: 'C9001' });
    expect(con([doc({ documento: 'U-A-7', cliente: 'C9001' })], [cli])).toMatchObject({ cola: 'telemarketing', cliente_nombre: 'TIENDITA TRES', en_kepler: 'coincide', kepler: { cliente_nombre: 'TIENDITA TRES' } });
  });
  it('una cuenta que todavía no usa la descarga no tiene con qué casar: sigue pendiente', () => {
    const h = hechos({ renglones: [renglon({ movimiento: null })], kepler: new Map([['M1', [doc()]]]) });
    expect(uno(h).lectura.identificado).toBe(false);
  });
});

describe('en qué lista se ve lo identificado', () => {
  it('el banco dice que es de un cliente y Kepler que es de una tienda: se ve, se cuenta y se corrige en la de clientes', () => {
    const h = hechos({ renglones: [renglon({ concepto: 'DEPOSITO EN EFECTIVO/0000100000C9001' })], kepler: new Map([['M1', [doc()]]]) });
    const d = uno(h);
    expect([d.lectura.cola, d.aqui.cola]).toEqual(['tiendas', 'telemarketing']);
    expect([colaVisible(d), identificado(d, h).cola]).toEqual(['telemarketing', 'telemarketing']);
  });
});

describe('hasta dónde llega el estado de cuenta', () => {
  const cta = (cuenta: string, hasta: string | null, en_rango: string | null = hasta) => ({ banco: 'BBVA', cuenta, hasta, en_rango });
  const en = (colas: Parameters<typeof hastaDonde>[0], x: Partial<HechosDelRango>) => { const h = hechos(x); return hastaDonde(colas, h, leerTodos(h)); };
  const regla = (cola: 'tiendas' | 'telemarketing', mixta = false) => ({ cola, mixta, vistos: 40, de_tienda: 20 });

  it('una cuenta al día no tapa a la que se quedó atrás: las dos son de esta lista y la atrasada sale con su nombre', () => {
    const colas = new Map([['9999|efectivo', regla('tiendas')], ['7777|efectivo', regla('tiendas')]]);
    expect(en(['tiendas'], { cobertura: [cta('9999', '2026-12-10'), cta('7777', '2026-11-30', null)], contexto: { ...hechos().contexto, colas } }))
      .toEqual({ descarga_hasta: '2026-12-10', atrasadas: [{ banco: 'BBVA', cuenta: '7777', hasta: '2026-11-30' }] });
  });
  it('cada lista, sus cuentas: la de otra área no le avisa a ésta; Tesorería las ve todas, también la que nadie sabe de quién es', () => {
    const x = { renglones: [], cobertura: [cta('9999', '2026-12-10'), cta('7777', '2026-11-30', null), cta('5555', null)],
      contexto: { ...hechos().contexto, colas: new Map([['9999|efectivo', regla('tiendas')], ['7777|efectivo', regla('telemarketing')]]) } };
    expect(en(['tiendas'], x).atrasadas).toEqual([]);
    expect(en(['telemarketing'], x)).toMatchObject({ descarga_hasta: null, atrasadas: [{ cuenta: '7777' }] });
    expect(en(['tesoreria'], x).atrasadas.map((a) => a.cuenta)).toEqual(['5555', '7777']);
  });
  it('la cuenta que recibe de los dos es de las dos listas', () => {
    const x = { renglones: [], cobertura: [cta('9999', '2026-11-30', null)] }; // en `hechos`, la 9999 es mixta
    expect([en(['tiendas'], x).atrasadas.length, en(['telemarketing'], x).atrasadas.length]).toEqual([1, 1]);
  });
  it('el banco entrega al día siguiente: el lunes basta con el viernes; el martes ya falta el lunes', () => {
    const x = { hasta: '2026-12-31', cobertura: [cta('9999', '2026-12-11')] }; // viernes
    expect(en(['tiendas'], { ...x, hoy: '2026-12-14' }).atrasadas).toEqual([]);
    expect(en(['tiendas'], { ...x, hoy: '2026-12-15' }).atrasadas).toHaveLength(1);
    const feriado = { desde: '2026-01-01', hasta: '2026-12-31', inhabiles: new Set(['2026-12-14']), fuente: 'x' };
    expect(en(['tiendas'], { ...x, hoy: '2026-12-15', contexto: { ...hechos().contexto, calendario: feriado } }).atrasadas).toEqual([]);
  });
  it('de un rango sin ningún archivo no se afirma nada', () => {
    expect(en(['tiendas'], { renglones: [], cobertura: [cta('9999', '2026-12-10', null)] }).descarga_hasta).toBeNull();
  });
});

describe('por identificar', () => {
  it('lleva lo que el banco imprime, en qué lista está, y quién lo pasó con su nota', () => {
    const h = hechos({ respuestas: new Map([['L1', [dicho({ kind: 'turno', branch: null, sale_date: null, queue: 'telemarketing', note: 'Es de la ruta' })]]]) });
    expect(porIdentificar(uno(h), h)).toEqual({
      id: 'L1', banco: 'BBVA', cuenta: '9999', fecha: '2026-12-04', importe: 1000, como_entro: 'Efectivo en ventanilla', referencia: '0012345', dice: null,
      texto: 'DEPOSITO EN EFECTIVO/0012345', cola: 'telemarketing', puede_ser_de_otro: false, pista: null, pasado: { por: 'Ana', en: '2026-12-05T15:00:00.000Z', nota: 'Es de la ruta' },
    });
  });
  it('un clic junta sus depósitos y suma sus partes al centavo', () => {
    const filas = [dicho({ amount: 0.1 }), dicho({ part_no: 2, sale_date: '2026-12-02', amount: 0.2 }), dicho({ statement_line_id: 'L2', amount: 100 })];
    expect(porClic(filas, new Map())).toEqual([{ act_id: 'A1', ids: ['L1', 'L2'], importe: 100.3, destino: tienda('06', ['2026-12-03', 0.1], ['2026-12-02', 0.2]), pasado_a: null, en: '2026-12-05T15:00:00.000Z', cliente_nombre: null }]);
  });
  it('un clic que los pasó a otra lista también sale, sin inventarle de quién son', () => {
    const filas = ['L1', 'L2'].map((statement_line_id) => dicho({ statement_line_id, kind: 'turno', branch: null, sale_date: null, queue: 'telemarketing', amount: 50 }));
    expect(porClic(filas, new Map())).toEqual([{ act_id: 'A1', ids: ['L1', 'L2'], importe: 100, destino: null, pasado_a: 'telemarketing', en: '2026-12-05T15:00:00.000Z', cliente_nombre: null }]);
  });
});

describe('quién puede qué (D10)', () => {
  const gestora = colasDe({ tiendas: true, clientes: false, resto: false });
  const tele = colasDe({ tiendas: false, clientes: true, resto: false });
  const tesoreria = colasDe({ tiendas: false, clientes: false, resto: true });
  it('cada llave, su lista; Tesorería, las tres; sin llave, ninguna', () => {
    expect([gestora, tele, tesoreria, colasDe({ tiendas: false, clientes: false, resto: false })]).toEqual([['tiendas'], ['telemarketing'], ['tiendas', 'telemarketing', 'tesoreria'], []]);
  });
  it('la respuesta es de quien la sabe', () => {
    expect(puedeContestar(gestora, 'tienda', 'tiendas', false)).toBe(true);
    expect(puedeContestar(gestora, 'tienda', 'tiendas', true)).toBe(true);
    expect(puedeContestar(gestora, 'cliente', 'tiendas', false)).toBe(false);
    expect(puedeContestar(gestora, 'tienda', 'telemarketing', false)).toBe(false);
    expect(puedeContestar(tele, 'no_es_venta', 'telemarketing', false)).toBe(false);
    expect(puedeContestar(tesoreria, 'no_es_venta', 'tiendas', true)).toBe(true);
  });
  it('telemarketing toma de las sucursales uno que nadie ha identificado, y sólo de ésas', () => {
    expect(puedeContestar(tele, 'cliente', 'tiendas', false)).toBe(true);
    expect(puedeContestar(tele, 'cliente', 'tiendas', true)).toBe(false);
    expect(puedeContestar(tele, 'cliente', 'tesoreria', false)).toBe(false);
  });
});
