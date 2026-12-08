import type { CobroProbado } from './detector';
import {
  ESPERA_MAXIMA_MIN, MAX_INTENTOS, MINUTOS_ESCRIBIENDO, VERSION_DETECTOR, camposDelResultado, candidatosDeLaPasada,
  evidenciaCongelada, foliosDeLaSuite, retomable, siguienteIntento, type FilaBitacoraCobroTerminal,
} from './cobros-terminal.pasada';

/**
 * `[CB.103.1]` Las reglas puras de la pasada que escribe los cobros de terminal: qué se intenta, qué se retoma y qué
 * deja cada resultado del escritor en la bitácora. ⛔ Cuentas, terminales, folios e importes: de MENTIRA (repo público).
 *
 * ⭐ Cada regla lleva su CONTROL (el caso que sí pasa) junto al rechazo: una pasada que no intentara nada pasaría todos
 * los rechazos sola.
 */
const AHORA = '2026-12-06T18:00:00.000Z';
const antesDe = (min: number): string => new Date(Date.parse(AHORA) - min * 60_000).toISOString();
const despuesDe = (min: number): string => new Date(Date.parse(AHORA) + min * 60_000).toISOString();

const fila = (p: Partial<FilaBitacoraCobroTerminal>): FilaBitacoraCobroTerminal => ({
  statement_line_id: 'L1', status: 'rechazado', attempts: 1, kepler_branch: '05', kepler_folio: null, next_at: null, updated_at: antesDe(60),
  ...p,
});

let n = 0;
const cobro = (sucursal: string, diaVenta: string, fecha: string, importe = 100, id?: string): CobroProbado => ({
  deposito: { id: id ?? `d${String(++n).padStart(3, '0')}`, cuenta: '9001', terminal: '1111111', clase: 'CREDITO', fecha, importe },
  sucursal, diaVenta, aplicaciones: [{ corte: '0000101', referencia: 'Caja 1-50', importe }],
});

describe('[CB.103.1] retomable: qué renglón de la bitácora se vuelve a intentar', () => {
  it('CONTROL: un depósito que la bitácora no tiene se intenta', () => {
    expect(retomable(undefined, AHORA)).toBe(true);
  });

  it('escrito y cedido nunca: Kepler ya tiene el cobro', () => {
    expect(retomable(fila({ status: 'escrito', kepler_folio: '0000123' }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'cedido', kepler_folio: '0000124' }), AHORA)).toBe(false);
    // ni con un next_at vencido ni con cero intentos
    expect(retomable(fila({ status: 'escrito', attempts: 0, next_at: antesDe(999) }), AHORA)).toBe(false);
  });

  it('escribiendo: sólo cuando el proceso lleva más de MINUTOS_ESCRIBIENDO sin tocarlo (murió a media escritura)', () => {
    expect(retomable(fila({ status: 'escribiendo', updated_at: antesDe(MINUTOS_ESCRIBIENDO - 1) }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'escribiendo', updated_at: antesDe(MINUTOS_ESCRIBIENDO) }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'escribiendo', updated_at: antesDe(MINUTOS_ESCRIBIENDO + 1) }), AHORA)).toBe(true);
  });

  it('rechazado: cuando llega su next_at y quedan intentos; sin next_at no se retoma solo', () => {
    expect(retomable(fila({ status: 'rechazado', attempts: 2, next_at: antesDe(1) }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'rechazado', attempts: 2, next_at: AHORA }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'rechazado', attempts: 2, next_at: despuesDe(1) }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'rechazado', attempts: 2, next_at: null }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'rechazado', attempts: MAX_INTENTOS, next_at: antesDe(1) }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'rechazado', attempts: MAX_INTENTOS - 1, next_at: antesDe(1) }), AHORA)).toBe(true);
  });

  it('en_duda y apagado siempre: el escritor busca la referencia antes de escribir', () => {
    expect(retomable(fila({ status: 'en_duda', attempts: MAX_INTENTOS + 3 }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'apagado' }), AHORA)).toBe(true);
  });
});

describe('[CB.103.1] candidatosDeLaPasada', () => {
  it('CONTROL + rechazos: sólo sucursal encendida, día de venta dentro del rango y renglón retomable; del depósito más viejo al más nuevo', () => {
    const viejo = cobro('05', '2026-11-28', '2026-11-29', 100, 'b');
    const nuevo = cobro('05', '2026-11-29', '2026-11-30', 100, 'a');
    const mismoDiaId = cobro('05', '2026-11-28', '2026-11-29', 100, 'a');
    const apagada = cobro('03', '2026-11-28', '2026-11-29');
    const fuera = cobro('05', '2026-11-14', '2026-11-16');
    const escrito = cobro('05', '2026-11-28', '2026-11-29');
    const bitacora = new Map([[escrito.deposito.id, fila({ statement_line_id: escrito.deposito.id, status: 'escrito', kepler_folio: '0000999' })]]);
    const r = candidatosDeLaPasada([nuevo, apagada, fuera, escrito, viejo, mismoDiaId], bitacora, new Set(['05']), '2026-11-15', AHORA);
    expect(r.map((c) => [c.deposito.fecha, c.deposito.id])).toEqual([
      ['2026-11-29', 'a'], ['2026-11-29', 'b'], ['2026-11-30', 'a'],
    ]);
  });

  it('NEGATIVA: con ninguna sucursal encendida no sale ninguno', () => {
    expect(candidatosDeLaPasada([cobro('05', '2026-11-28', '2026-11-29')], new Map(), new Set(), '2026-11-01', AHORA)).toEqual([]);
  });
});

describe('[CB.103.1] foliosDeLaSuite', () => {
  it('sólo los escritos con folio, como sucursal|folio: lo cedido es de la tienda y no se aparta', () => {
    const s = foliosDeLaSuite([
      fila({ status: 'escrito', kepler_branch: '05', kepler_folio: '0000111' }),
      fila({ status: 'cedido', kepler_branch: '05', kepler_folio: '0000222' }),
      fila({ status: 'escrito', kepler_branch: '07', kepler_folio: null }),
      fila({ status: 'en_duda', kepler_branch: '05', kepler_folio: '0000333' }),
    ]);
    expect([...s]).toEqual(['05|0000111']);
  });
});

describe('[CB.103.1] siguienteIntento', () => {
  it('15 min, y se duplica en cada intento, hasta 6 h', () => {
    const espera = (i: number): number => (Date.parse(siguienteIntento(AHORA, i)) - Date.parse(AHORA)) / 60_000;
    expect([1, 2, 3, 4, 5, 6, 10].map(espera)).toEqual([15, 30, 60, 120, 240, ESPERA_MAXIMA_MIN, ESPERA_MAXIMA_MIN]);
  });
});

describe('[CB.103.1] camposDelResultado: qué deja cada resultado del escritor', () => {
  const escrito = {
    estado: 'escrito' as const, referencia: 'SUITE-DT-0123456789a',
    kepler: { sucursal: '05', folio: '0000777', caja: '1', poliza: 4242, tablaPoliza: 'kdm1p2612', facturas: 1, total: 100, saldos: [], timbrado: false as const },
  };

  it('escrito: el folio, la póliza y cuándo; sin reintento', () => {
    expect(camposDelResultado(escrito, AHORA, 1)).toEqual({
      status: 'escrito', kepler_folio: '0000777', kepler_poliza: 4242, kepler_poliza_table: 'kdm1p2612', written_at: AHORA, next_at: null, note: null,
    });
  });

  it('ya_estaba: también escrito, con el folio que encontró y la nota', () => {
    const c = camposDelResultado({ estado: 'ya_estaba', folio: '0000778', referencia: 'SUITE-DT-0123456789a' }, AHORA, 2);
    expect(c).toMatchObject({ status: 'escrito', kepler_folio: '0000778', next_at: null });
    expect(String(c['note'])).toMatch(/Ya lo había escrito la Suite/);
  });

  it('cede: cedido, con el folio de la TIENDA', () => {
    expect(camposDelResultado({ estado: 'cede', folio: '0000500', motivo: 'la tienda ya lo cobró' }, AHORA, 1))
      .toEqual({ status: 'cedido', kepler_folio: '0000500', next_at: null, note: 'la tienda ya lo cobró' });
  });

  it('apagado: sin reintento programado (se retoma cuando se encienda)', () => {
    expect(camposDelResultado({ estado: 'apagado', motivo: 'sin URL' }, AHORA, 1))
      .toEqual({ status: 'apagado', next_at: null, note: 'Escritura apagada: sin URL' });
  });

  it('rechazado reintentable: next_at con la espera del intento; al llegar a MAX_INTENTOS, ya no', () => {
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'Kepler no contestó', reintentable: true }, AHORA, 2))
      .toEqual({ status: 'rechazado', note: 'Kepler no contestó', next_at: siguienteIntento(AHORA, 2) });
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'Kepler no contestó', reintentable: true }, AHORA, MAX_INTENTOS))
      .toEqual({ status: 'rechazado', note: 'Kepler no contestó', next_at: null });
  });

  it('rechazado NO reintentable: sin next_at (no se retoma solo)', () => {
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'el corte está cancelado', reintentable: false }, AHORA, 1)['next_at']).toBeNull();
  });

  it('⛔ un COMMIT en duda es en_duda, no rechazado: Kepler pudo haberlo guardado', () => {
    const c = camposDelResultado({ estado: 'rechazado', motivo: 'COMMIT en duda: se cortó la conexión', reintentable: false }, AHORA, 1);
    expect(c['status']).toBe('en_duda');
    expect(c['next_at']).toBeNull();
    // y en_duda se retoma siempre (la otra mitad de la regla)
    expect(retomable(fila({ status: 'en_duda', attempts: 1 }), AHORA)).toBe(true);
  });
});

describe('[CB.103.1] evidenciaCongelada', () => {
  it('guarda el depósito, la clave de Kepler, el día probado, el reparto y la versión del detector', () => {
    const c = cobro('05', '2026-11-28', '2026-11-30', 250.5, 'L9');
    expect(evidenciaCongelada(c, 'BCO9001', AHORA)).toEqual({
      version: VERSION_DETECTOR, detectado_en: AHORA, sucursal: '05', dia_venta: '2026-11-28',
      deposito: { id: 'L9', cuenta: '9001', clave_kepler: 'BCO9001', fecha: '2026-11-30', importe: 250.5, terminal: '1111111', clase: 'CREDITO' },
      aplicaciones: [{ corte: '0000101', referencia: 'Caja 1-50', importe: 250.5 }],
    });
  });
});
