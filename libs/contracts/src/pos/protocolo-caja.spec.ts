/**
 * `[PDV.R0]` El protocolo de la caja, en puro. Los valores esperados se escribieron A MANO (no salen del código que se
 * prueba): el texto canónico literal, la marca de agua de conjuntos conocidos y el vector estándar de SHA-256 («abc»).
 */
import { createHash } from 'node:crypto';
import {
  PROTOCOLO_CAJA_VERSION, esFechaHoraValida, huecos, marcaDeAgua, problemasDelEvento, textoCanonico, textoParaHuella,
  type EventoCaja, type EventoSinHuella,
} from './protocolo-caja';

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

const base = (): EventoSinHuella => ({
  v: PROTOCOLO_CAJA_VERSION,
  event_id: '0193b1c2-0000-7000-8000-000000000001',
  device_id: '0193b1c2-0000-7000-8000-0000000000d1',
  seq: 1,
  kind: 'turno_abierto',
  occurred_at: '2026-12-12T09:30:00-06:00',
  warehouse_code: '04',
  actor: 'CAJERA1',
  authorized_by: null,
  payload: { fondo_centavos: 100000, piezas: { b500: 2 } },
  prev_hash: null,
});
const conHuella = (e: EventoSinHuella): EventoCaja => ({ ...e, hash: sha256(textoParaHuella(e)) });

describe('[PDV.R0] textoCanonico', () => {
  it('control: el vector estándar de SHA-256 («abc») — el instrumento de la prueba sirve', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('ordena las llaves en todos los niveles y no deja espacios (literal escrito a mano)', () => {
    expect(textoCanonico({ b: 1, a: { d: [3, { z: true, y: null }], c: 'x' } }))
      .toBe('{"a":{"c":"x","d":[3,{"y":null,"z":true}]},"b":1}');
  });

  it('el mismo evento con las llaves en otro orden da el MISMO texto (lo que hace jsonb al guardarlo)', () => {
    const e = base();
    const alReves = Object.fromEntries(Object.entries(e).reverse()) as EventoSinHuella;
    expect(textoParaHuella(alReves)).toBe(textoParaHuella(e));
  });

  it('la huella deja fuera el propio campo hash', () => {
    const e = conHuella(base());
    expect(textoParaHuella(e)).toBe(textoParaHuella(base()));
    expect(textoParaHuella(e)).not.toContain('"hash"');
  });

  it('NEGATIVA: rechaza lo que JSON no representa igual en todos lados', () => {
    expect(() => textoCanonico({ a: NaN })).toThrow(/no representable/);
    expect(() => textoCanonico({ a: Infinity })).toThrow(/no representable/);
    expect(() => textoCanonico({ a: undefined })).toThrow(/undefined/);
    expect(() => textoCanonico({ a: () => 1 })).toThrow(/function/);
  });
});

describe('[PDV.R0] problemasDelEvento', () => {
  it('control: un evento bien formado no tiene problemas', () => {
    expect(problemasDelEvento(conHuella(base()))).toEqual([]);
    const segundo = conHuella({ ...base(), seq: 2, event_id: '0193b1c2-0000-7000-8000-000000000002', prev_hash: 'a'.repeat(64) });
    expect(problemasDelEvento(segundo)).toEqual([]);
  });

  it('NEGATIVA: cada campo mal puesto se nombra', () => {
    const malo = { ...conHuella(base()), v: 9, event_id: 'x', seq: 0, kind: 'regalar', occurred_at: '2026-12-12 09:30', actor: ' ' };
    const p = problemasDelEvento(malo);
    expect(p).toEqual(expect.arrayContaining([
      expect.stringMatching(/versión/), expect.stringMatching(/event_id/), expect.stringMatching(/seq/),
      expect.stringMatching(/tipo de evento/), expect.stringMatching(/occurred_at/), expect.stringMatching(/quién/),
    ]));
  });

  it('NEGATIVA: la hora sin zona no pasa (no se puede ordenar contra la del servidor)', () => {
    expect(problemasDelEvento(conHuella({ ...base(), occurred_at: '2026-12-12T09:30:00' }))).toEqual(['occurred_at debe ser fecha y hora ISO con zona']);
  });

  it('NEGATIVA: el primero no lleva prev_hash y los demás sí', () => {
    expect(problemasDelEvento(conHuella({ ...base(), prev_hash: 'a'.repeat(64) }))).toEqual(['el primer evento no lleva prev_hash']);
    expect(problemasDelEvento(conHuella({ ...base(), seq: 2, prev_hash: null }))).toEqual(['prev_hash debe ser la huella del evento anterior']);
  });

  it('NEGATIVA: un payload con NaN se declara mal formado, no revienta', () => {
    expect(problemasDelEvento({ ...conHuella(base()), payload: { total: NaN } })).toEqual([expect.stringMatching(/no representable/)]);
  });
});

describe('[PDV.R0] marca de agua y huecos', () => {
  it('cuenta sólo lo contiguo desde 1', () => {
    expect(marcaDeAgua([])).toBe(0);
    expect(marcaDeAgua([1, 2, 3])).toBe(3);
    expect(marcaDeAgua([1, 2, 4, 5])).toBe(2);
    expect(marcaDeAgua([2, 3])).toBe(0);
    expect(marcaDeAgua([3, 1, 2])).toBe(3);
  });

  it('nombra lo que falta entre 1 y el más alto, con tope', () => {
    expect(huecos([1, 2, 4, 7])).toEqual([3, 5, 6]);
    expect(huecos([2])).toEqual([1]);
    expect(huecos([1, 2, 3])).toEqual([]);
    expect(huecos([500], 3)).toEqual([1, 2, 3]);
  });
});

// Hallazgos de la revisión independiente del 2026-12-12: lo que pasaba la forma y la base rechazaba dejaba un hueco eterno.
describe('[PDV.R0] lo que Postgres rechazaría no pasa la forma', () => {
  it('fechas: válidas las reales; NEGATIVA las que Date.parse acepta y Postgres no', () => {
    expect(esFechaHoraValida('2026-12-12T09:30:00-06:00')).toBe(true);
    expect(esFechaHoraValida('2028-02-29T23:59:59.123Z')).toBe(true);
    expect(esFechaHoraValida('2026-02-30T10:00:00Z')).toBe(false);
    expect(esFechaHoraValida('2026-02-29T10:00:00Z')).toBe(false);
    expect(esFechaHoraValida('2026-12-12T10:00:00+20:00')).toBe(false);
    expect(esFechaHoraValida('2026-12-12T10:00:00+14:01')).toBe(false);
    expect(esFechaHoraValida('2026-12-12T10:00:00+14:00')).toBe(true);
    expect(esFechaHoraValida('0000-01-01T00:00:00Z')).toBe(false);
    expect(esFechaHoraValida('2026-12-12T24:00:00Z')).toBe(false);
  });

  it('NEGATIVA: largos de más se nombran (la base guarda 80 y 10)', () => {
    const e = conHuella({ ...base(), actor: 'A'.repeat(81), authorized_by: 'B'.repeat(81), warehouse_code: '0'.repeat(11) });
    expect(problemasDelEvento(e)).toEqual([
      'la sucursal pasa de 10 caracteres', 'actor pasa de 80 caracteres', 'authorized_by pasa de 80 caracteres',
    ]);
  });

  it('NEGATIVA: una llave que el protocolo no conoce se rechaza (un nodo que «agrega» algo cambiaría la huella)', () => {
    expect(problemasDelEvento({ ...conHuella(base()), via: 'nodo' })).toEqual(['llaves que el protocolo no conoce: via']);
  });

  it('NEGATIVA: un Date o un Map no viajan (JSON los manda distinto de como se ven)', () => {
    expect(() => textoCanonico({ a: new Date(0) })).toThrow(/objetos simples/);
    expect(() => textoCanonico({ a: new Map() })).toThrow(/objetos simples/);
    expect(textoCanonico(Object.assign(Object.create(null), { b: 1 }))).toBe('{"b":1}');
  });
});
