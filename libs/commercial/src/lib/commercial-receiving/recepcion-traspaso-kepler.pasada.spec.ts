import {
  camposDeLaBusqueda, camposDeLaFoto, camposDelResultado, candidatosDeLaPasada, MAX_EN_DUDA, MAX_INTENTOS, repartirRecibido, retomable, seEncola,
  siguientePaso, type FilaRecepcionKepler,
} from './recepcion-traspaso-kepler.pasada';

/**
 * `[PQ.189]` La bandeja de la recepción del traspaso (DT15): qué se manda a Kepler, qué toma la pasada, qué escritura
 * sigue y qué estado deja cada intento.
 *
 * El reparto parte de lo medido el 2026-12-13 (prod, sólo lectura): el vale guarda la clave y lo recibido, no el
 * renglón del embarque; lo embarcado (`kdm2.c9`) y el pendiente (`c24`) van en unidad base (1,008 de 1,008 renglones
 * sin recibir con `c24 = c9`). Los estados y los reintentos son los de CSU.41, que ya escribe en Kepler.
 */

describe('[PQ.189] repartirRecibido: lo recibido por clave, a los renglones del embarque', () => {
  const embarque = [
    { renglon: 1, sku: 'A100', embarcadoBase: '48.0000' },
    { renglon: 2, sku: 'B200', embarcadoBase: '12' },
    { renglon: 3, sku: 'A100', embarcadoBase: '24' },
  ];

  it('una clave en dos renglones: llena el primero y luego el segundo, en orden de renglón', () => {
    const r = repartirRecibido(embarque, [{ sku: 'a100 ', recibidoBase: 60 }, { sku: 'B200', recibidoBase: 12 }]);
    expect(r).toEqual({
      ok: true,
      valor: {
        recibidos: [{ renglon: 1, recibidoBase: '48' }, { renglon: 2, recibidoBase: '12' }, { renglon: 3, recibidoBase: '12' }],
        sobrantes: [],
        sinEmbarque: [],
      },
    });
  });

  it('⛔ DT13: lo que pasa de lo embarcado sale como sobrante y no va a Kepler', () => {
    const r = repartirRecibido(embarque, [{ sku: 'B200', recibidoBase: 15 }]);
    expect(r.ok && r.valor.recibidos).toEqual([{ renglon: 2, recibidoBase: '12' }]);
    expect(r.ok && r.valor.sobrantes).toEqual([{ sku: 'B200', sobranteBase: '3' }]);
  });

  it('una clave que el embarque no trae sale aparte', () => {
    const r = repartirRecibido(embarque, [{ sku: 'Z999', recibidoBase: 2 }]);
    expect(r.ok && r.valor).toEqual({ recibidos: [], sobrantes: [], sinEmbarque: [{ sku: 'Z999', recibidoBase: '2' }] });
  });

  it('dos renglones del vale con la misma clave se suman antes de repartir', () => {
    const r = repartirRecibido(embarque, [{ sku: 'B200', recibidoBase: 5 }, { sku: 'b200', recibidoBase: 5 }]);
    expect(r.ok && r.valor.recibidos).toEqual([{ renglon: 2, recibidoBase: '10' }]);
  });

  it('lo recibido en cero no manda nada', () => {
    const r = repartirRecibido(embarque, [{ sku: 'A100', recibidoBase: 0 }]);
    expect(r.ok && r.valor.recibidos).toEqual([]);
  });

  it('CONTROL: recibir exactamente lo embarcado no deja sobrante', () => {
    const r = repartirRecibido(embarque, [{ sku: 'A100', recibidoBase: 72 }]);
    expect(r.ok && r.valor.sobrantes).toEqual([]);
    expect(r.ok && r.valor.recibidos).toEqual([{ renglon: 1, recibidoBase: '48' }, { renglon: 3, recibidoBase: '24' }]);
  });

  it('⛔ cantidades ilegibles, negativas, sin clave o renglón repetido', () => {
    expect(repartirRecibido(embarque, [{ sku: 'A100', recibidoBase: -1 }]).ok).toBe(false);
    expect(repartirRecibido(embarque, [{ sku: 'A100', recibidoBase: 'x' }]).ok).toBe(false);
    expect(repartirRecibido(embarque, [{ sku: ' ', recibidoBase: 1 }]).ok).toBe(false);
    expect(repartirRecibido([{ renglon: 1, sku: 'A', embarcadoBase: '' }], []).ok).toBe(false);
    expect(repartirRecibido([{ renglon: 1, sku: 'A', embarcadoBase: 1 }, { renglon: 1, sku: 'B', embarcadoBase: 1 }], []).ok).toBe(false);
  });
});

describe('[PQ.189] seEncola: sin nada para Kepler, el vale cierra sin fila', () => {
  it('⛔ todo de claves que el embarque no trae (o en cero) → no se encola', () => {
    const r = repartirRecibido([{ renglon: 1, sku: 'A100', embarcadoBase: 5 }], [{ sku: 'Z999', recibidoBase: 2 }]);
    expect(r.ok && seEncola(r.valor)).toEqual({ ok: false, motivo: expect.stringContaining('no hay nada que escribir') });
  });

  it('CONTROL: con un renglón recibido sí se encola', () => {
    const r = repartirRecibido([{ renglon: 1, sku: 'A100', embarcadoBase: 5 }], [{ sku: 'A100', recibidoBase: 2 }]);
    expect(r.ok && seEncola(r.valor).ok).toBe(true);
  });
});

const AHORA = '2026-12-14T16:00:00.000Z';
const FOTO = [{ renglon: 1, recibidoBase: '30', pendienteAntes: '100' }];
const fila = (o: Partial<FilaRecepcionKepler>): FilaRecepcionKepler => ({
  id: 'f1', status: 'pendiente', attempts: 0, updated_at: AHORA, closed_at: '2026-12-14T15:00:00.000Z',
  pending_snapshot: null, receipt_folio: null, receipt_written_at: null, discount_written_at: null, ...o,
});

describe('[PQ.189] la pasada: qué toma y qué paso sigue', () => {
  it('toma pendiente, apagado y en_duda (con tope); no toma rechazado ni escrito', () => {
    expect(retomable(fila({ status: 'pendiente' }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'apagado' }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'en_duda', attempts: MAX_EN_DUDA - 1 }), AHORA)).toBe(true);
    expect(retomable(fila({ status: 'en_duda', attempts: MAX_EN_DUDA }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'rechazado' }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'escrito' }), AHORA)).toBe(false);
  });

  it('escribiendo: sólo si el proceso lleva más de 10 minutos callado', () => {
    expect(retomable(fila({ status: 'escribiendo', updated_at: '2026-12-14T15:55:00.000Z' }), AHORA)).toBe(false);
    expect(retomable(fila({ status: 'escribiendo', updated_at: '2026-12-14T15:49:00.000Z' }), AHORA)).toBe(true);
  });

  it('del vale cerrado más viejo al más nuevo', () => {
    const c = candidatosDeLaPasada([
      fila({ id: 'b', closed_at: '2026-12-14T15:30:00.000Z' }),
      fila({ id: 'a', closed_at: '2026-12-14T15:10:00.000Z' }),
      fila({ id: 'x', status: 'escrito' }),
    ], AHORA);
    expect(c.map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('⛔ primero la foto: sin ella no hay alta (DT13 se sabe antes de escribir en el destino)', () => {
    expect(siguientePaso(fila({}))).toBe('foto');
    expect(siguientePaso(fila({ pending_snapshot: FOTO }))).toBe('alta');
  });

  it('⛔ en_duda o escribiendo sin recepción guardada: se BUSCA la U-A-50 antes de repetir la alta', () => {
    expect(siguientePaso(fila({ pending_snapshot: FOTO, status: 'en_duda' }))).toBe('buscar_alta');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, status: 'escribiendo' }))).toBe('buscar_alta');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, status: 'apagado' }))).toBe('alta');
  });

  it('⛔ el descuento en el origen nunca va antes de la recepción en el destino', () => {
    expect(siguientePaso(fila({ pending_snapshot: FOTO, discount_written_at: AHORA }))).toBe('alta');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, receipt_written_at: AHORA }))).toBe('descuento');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, receipt_written_at: AHORA, status: 'en_duda' }))).toBe('descuento');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, receipt_written_at: AHORA, discount_written_at: AHORA }))).toBeNull();
  });
});

describe('[PQ.189] qué estado deja cada paso', () => {
  it('foto tomada: la guarda y vuelve el contador a cero', () => {
    expect(camposDeLaFoto({ estado: 'tomada', foto: FOTO }, 2)).toMatchObject({ status: 'pendiente', attempts: 0, pending_snapshot: FOTO });
  });

  it('⛔ foto rechazada por DT13 → rechazado a la primera, antes de escribir nada', () => {
    expect(camposDeLaFoto({ estado: 'rechazado', motivo: 'DT13', reintentable: false }, 1).status).toBe('rechazado');
    expect(camposDeLaFoto({ estado: 'tomada', foto: [] }, 1).status).toBe('rechazado');
  });

  it('búsqueda: la U-A-50 de un intento anterior está → se toma su folio y no se repite la alta', () => {
    expect(camposDeLaBusqueda('0000485', 3, AHORA)).toMatchObject({ status: 'pendiente', attempts: 0, receipt_folio: '0000485', receipt_written_at: AHORA });
  });

  it('búsqueda: no está → pendiente, sin gastar un intento, y sigue la alta', () => {
    const c = camposDeLaBusqueda(undefined, 3, AHORA);
    expect(c.status).toBe('pendiente');
    expect(c.attempts).toBeUndefined();
    expect(siguientePaso(fila({ pending_snapshot: FOTO, status: c.status }))).toBe('alta');
  });

  it('⛔ búsqueda sin respuesta o con folio inválido → en_duda', () => {
    expect(camposDeLaBusqueda(null, 3, AHORA)).toMatchObject({ status: 'en_duda', attempts: 3 });
    expect(camposDeLaBusqueda('485', 3, AHORA).status).toBe('en_duda');
  });

  it('alta escrita: guarda el folio, queda pendiente del descuento y el descuento estrena sus intentos', () => {
    const c = camposDelResultado('alta', { estado: 'escrito', folio: '0000485' }, 4, AHORA);
    expect(c).toMatchObject({ status: 'pendiente', attempts: 0, receipt_folio: '0000485', receipt_written_at: AHORA });
    expect(c.note).toContain('falta descontar');
  });

  it('⛔ alta aceptada sin folio válido → en_duda, nunca escrita', () => {
    expect(camposDelResultado('alta', { estado: 'escrito', folio: '485' }, 1, AHORA).status).toBe('en_duda');
    expect(camposDelResultado('alta', { estado: 'escrito' }, 1, AHORA).status).toBe('en_duda');
  });

  it('alta rechazada pero Kepler ya tiene la U-A-50 de la Suite: un intento anterior llegó', () => {
    const c = camposDelResultado('alta', { estado: 'rechazado', motivo: 'se cortó', reintentable: true }, 2, AHORA, '0000485');
    expect(c).toMatchObject({ status: 'pendiente', receipt_folio: '0000485' });
  });

  it('alta rechazada y Kepler no contestó si llegó → en_duda (la siguiente pasada busca)', () => {
    const c = camposDelResultado('alta', { estado: 'rechazado', motivo: 'sin red', reintentable: true }, 1, AHORA, null);
    expect(c.status).toBe('en_duda');
    expect(siguientePaso(fila({ pending_snapshot: FOTO, status: c.status }))).toBe('buscar_alta');
  });

  it('descuento escrito: la fila queda escrita con el estado del embarque', () => {
    expect(camposDelResultado('descuento', { estado: 'escrito', estadoEmbarque: 'R' }, 1, AHORA))
      .toMatchObject({ status: 'escrito', discount_written_at: AHORA, discount_state: 'R' });
  });

  it('descuento que ya había salido (repetido contra la foto) → escrito, y lo dice', () => {
    const c = camposDelResultado('descuento', { estado: 'escrito', estadoEmbarque: 'F', yaAplicado: true }, 2, AHORA);
    expect(c).toMatchObject({ status: 'escrito', discount_state: 'F' });
    expect(c.note).toContain('ya lo había descontado');
  });

  it('descuento pasajero (sin red): se reintenta, porque repetirlo contra la foto no descuenta dos veces', () => {
    const r = { estado: 'rechazado' as const, motivo: 'candado', reintentable: true };
    expect(camposDelResultado('descuento', r, MAX_INTENTOS - 1, AHORA).status).toBe('pendiente');
    expect(camposDelResultado('descuento', r, MAX_INTENTOS, AHORA).status).toBe('rechazado');
  });

  it('⛔ no reintentable (embarque movido desde la foto, cancelado, otro destino) → rechazado a la primera', () => {
    const c = camposDelResultado('descuento', { estado: 'rechazado', motivo: 'cambió desde la foto', reintentable: false }, 1, AHORA);
    expect(c).toEqual({ status: 'rechazado', attempts: 1, note: 'el descuento en el origen: cambió desde la foto' });
  });

  it('apagado se queda apagado, sin intento', () => {
    expect(camposDelResultado('alta', { estado: 'apagado', motivo: 'interruptor apagado' }, 1, AHORA)).toEqual({ status: 'apagado', note: 'interruptor apagado' });
  });
});
