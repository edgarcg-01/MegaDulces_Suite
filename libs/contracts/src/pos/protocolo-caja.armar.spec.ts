/**
 * `[PDV.R1]` Cómo ARMA la caja su libro: la hora con zona, el siguiente eslabón, el sello y qué hace con cada
 * respuesta de la central. Los valores esperados están escritos a mano o salen de la construcción de la prueba.
 *
 * El sello se prueba con DOS implementaciones de SHA-256 que no comparten código: WebCrypto (la de la caja, en el
 * navegador) y node:crypto (la de la central). Si difirieran, la central rechazaría todo lo que la caja sella.
 */
import { createHash, webcrypto } from 'node:crypto';
import {
  LOTE_CAJA_MAX, destinoDelResultado, esFechaHoraValida, fechaHoraConZona, partirEnLotes, problemasDelEvento,
  sellarEvento, siguienteEvento, textoParaHuella, type DatosDeEvento,
} from './protocolo-caja';

const sha256Node = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const sha256Web = async (t: string) => {
  const b = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};

const DEV = '0193b1c2-0000-7000-8000-0000000000d1';
const datos = (n: number, extra: Partial<DatosDeEvento> = {}): DatosDeEvento => ({
  event_id: `0193b1c2-0000-7000-8000-00000000000${n}`, kind: 'renglon_agregado', occurred_at: '2026-12-12T10:05:03.120-06:00',
  warehouse_code: '04', actor: 'CAJERA1', payload: { sku: 'ABC', piezas: n, nota: 'cajón ñ' }, ...extra,
});

describe('[PDV.R1] fechaHoraConZona', () => {
  it('escribe la hora LOCAL con su zona y la central la acepta', () => {
    const d = new Date(2026, 11, 12, 10, 5, 3, 120);
    const s = fechaHoraConZona(d);
    expect(esFechaHoraValida(s)).toBe(true);
    // Es el mismo instante: leerla de vuelta da la misma hora absoluta.
    expect(Date.parse(s)).toBe(d.getTime());
    expect(s.startsWith('2026-12-12T10:05:03.120')).toBe(true);
    expect(s).toMatch(/[+-]\d{2}:\d{2}$/);
  });
});

describe('[PDV.R1] siguienteEvento y sellarEvento', () => {
  it('el primero va con seq 1 y sin anterior; el segundo encadena la huella del primero', async () => {
    const e1 = await sellarEvento(siguienteEvento(DEV, null, datos(1)), sha256Web);
    expect(e1).toMatchObject({ seq: 1, prev_hash: null, device_id: DEV, authorized_by: null });
    const e2 = await sellarEvento(siguienteEvento(DEV, { seq: e1.seq, hash: e1.hash }, datos(2)), sha256Web);
    expect(e2).toMatchObject({ seq: 2, prev_hash: e1.hash });
    expect(problemasDelEvento(e1)).toEqual([]);
    expect(problemasDelEvento(e2)).toEqual([]);
  });

  it('la huella de la caja (WebCrypto) es la que recalcula la central (node:crypto), con acentos y ñ', async () => {
    const e = await sellarEvento(siguienteEvento(DEV, null, datos(3)), sha256Web);
    expect(e.hash).toBe(sha256Node(textoParaHuella(e)));
  });

  it('control del instrumento: las dos SHA-256 dan el vector estándar de «abc»', async () => {
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(sha256Node('abc')).toBe(abc);
    expect(await sha256Web('abc')).toBe(abc);
  });

  it('NEGATIVA: no sella lo que la central rechazaría (fecha sin zona, actor vacío)', async () => {
    await expect(sellarEvento(siguienteEvento(DEV, null, datos(4, { occurred_at: '2026-12-12T10:05:03' })), sha256Web)).rejects.toThrow(/no se puede sellar/);
    await expect(sellarEvento(siguienteEvento(DEV, null, datos(4, { actor: ' ' })), sha256Web)).rejects.toThrow(/no se puede sellar/);
  });
});

describe('[PDV.R1] destinoDelResultado', () => {
  const r = (estado: 'nuevo' | 'duplicado' | 'rechazado', seq: number, motivo?: string) =>
    ({ event_id: 'x', seq, estado, ...(motivo ? { motivo } : {}) }) as Parameters<typeof destinoDelResultado>[0];

  it('guardado bajo la marca se puede borrar; sobre la marca, no (hay un hueco abajo)', () => {
    expect(destinoDelResultado(r('nuevo', 3), 3)).toBe('confirmado');
    expect(destinoDelResultado(r('duplicado', 2), 3)).toBe('confirmado');
    expect(destinoDelResultado(r('nuevo', 5), 3)).toBe('guardado');
  });
  it('la base de paso se reintenta; sin registro se espera; lo demás es alarma y nunca se tira', () => {
    expect(destinoDelResultado(r('rechazado', 4, 'base_rechazo'), 3)).toBe('reintentar');
    expect(destinoDelResultado(r('rechazado', 4, 'dispositivo_no_registrado'), 0)).toBe('esperar_registro');
    for (const m of ['huella_no_coincide', 'cadena_rota', 'seq_ocupado', 'dispositivo_dado_de_baja', 'mismo_id_otro_contenido']) {
      expect(destinoDelResultado(r('rechazado', 4, m), 3)).toBe('alarma');
    }
  });
});

describe('[PDV.R1] partirEnLotes', () => {
  it('respeta el tope de eventos y conserva el orden', () => {
    const xs = Array.from({ length: LOTE_CAJA_MAX + 3 }, (_, i) => ({ i }));
    const ls = partirEnLotes(xs);
    expect(ls.map((l) => l.length)).toEqual([LOTE_CAJA_MAX, 3]);
    expect(ls.flat()).toEqual(xs);
  });
  it('respeta el tope de bytes; un evento que solo lo pasa va en un lote propio', () => {
    const grande = { t: 'x'.repeat(120) };
    const chico = { t: 'y' };
    const ls = partirEnLotes([chico, chico, grande, chico], 100);
    expect(ls.map((l) => l.length)).toEqual([2, 1, 1]);
  });
});
