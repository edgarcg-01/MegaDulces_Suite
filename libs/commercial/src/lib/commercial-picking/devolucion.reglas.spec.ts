import {
  bloqueoDe,
  decidirAbrir,
  decidirCerrar,
  decidirDeshacer,
  decidirEtiquetas,
  decidirResolver,
  decidirSinCancelados,
  faltanParaCerrar,
  renglonesDeDevolucion,
  type FilaPiso,
  type HechosAbrir,
} from './devolucion.reglas';

/** `[GP.16]` Las reglas de la devolución de un pedido cancelado a medio camino (D25). */

const sinBloqueo = { bloqueo: null, texto: null };
const abrir = (h: Partial<HechosAbrir>): ReturnType<typeof decidirAbrir> =>
  decidirAbrir({ estatusKepler: 'CANCELADO', enPiso: true, bloqueo: sinBloqueo, existente: null, salioEn: null, ...h });

describe('[GP.16] abrir la devolución', () => {
  it('sólo un pedido CANCELADO en Kepler con algo en el piso', () => {
    expect(abrir({})).toEqual({ ok: true, accion: 'abrir' });
    expect(abrir({ estatusKepler: 'SURTIDO' })).toMatchObject({ ok: false, status: 409 });
    expect(abrir({ estatusKepler: null })).toMatchObject({ ok: false, status: 409 });
    expect(abrir({ enPiso: false })).toMatchObject({ ok: false, status: 409 });
  });

  it('abrirla otra vez devuelve la misma (ley 6), aunque ya no haya nada en el piso', () => {
    expect(abrir({ existente: { id: 'r1' }, enPiso: false })).toEqual({ ok: true, accion: 'ya_estaba', id: 'r1' });
  });

  it('NEGATIVA: lo que ya salió en una unidad terminada no es devolución de piso', () => {
    const d = abrir({ salioEn: '901 · ABC' });
    expect(d).toMatchObject({ ok: false, status: 409 });
    expect((d as { motivo: string }).motivo).toContain('901 · ABC');
  });

  it('NEGATIVA: no le quita el trabajo a quien surte o checa (bloqueo conservador)', () => {
    const surtiendo = bloqueoDe({ olaStatus: 'en_surtido', checadoStatus: null, checadoPor: null });
    expect(surtiendo.bloqueo).toBe('ola_en_surtido');
    expect(abrir({ bloqueo: surtiendo })).toMatchObject({ ok: false, status: 409 });
    const checando = bloqueoDe({ olaStatus: 'surtida', checadoStatus: 'en_checado', checadoPor: 'Checador 2' });
    expect(checando).toEqual({ bloqueo: 'en_checado', texto: 'Checador 2 lo está checando: que lo suelte o lo termine antes de regresarlo.' });
    expect(bloqueoDe({ olaStatus: 'surtida', checadoStatus: 'checado', checadoPor: 'x' })).toEqual(sinBloqueo);
    expect(bloqueoDe({ olaStatus: 'cancelada', checadoStatus: null, checadoPor: null })).toEqual(sinBloqueo);
  });
});

describe('[GP.16] los renglones salen de lo que registró el piso (Kepler los borró)', () => {
  const f = (x: Partial<FilaPiso>): FilaPiso => ({
    product_id: 'p', sku: 'S', producto: 'Prod', unidad: 'PZA', lugar: null, checado: null, asignado: null, levantado: null, ...x,
  });

  it('checado → lo que quedó en los bultos; lo que da 0 no es renglón', () => {
    const r = renglonesDeDevolucion(
      [f({ product_id: 'a', sku: 'A', checado: 12, asignado: 20, levantado: 30, lugar: 'BA02' }), f({ product_id: 'b', sku: 'B', checado: 0, asignado: 5 })],
      { hayChecado: true, olaSurtida: true, pedidosEnOla: 2 },
    );
    expect(r).toEqual([{ product_id: 'a', sku: 'A', producto: 'Prod', cantidad: 12, unidad: 'PZA', lugar: 'BA02', origen: 'checado' }]);
  });

  it('ola surtida sin checado → el reparto de ESTE pedido, no lo levantado de toda la ola', () => {
    const r = renglonesDeDevolucion([f({ asignado: 7.5, levantado: 40 })], { hayChecado: false, olaSurtida: true, pedidosEnOla: 3 });
    expect(r.map((x) => [x.cantidad, x.origen])).toEqual([[7.5, 'surtido']]);
  });

  it('ola de UN pedido sin surtir (cancelada a medias) → lo levantado', () => {
    const r = renglonesDeDevolucion([f({ levantado: 4 }), f({ product_id: 'z', levantado: null })], { hayChecado: false, olaSurtida: false, pedidosEnOla: 1 });
    expect(r.map((x) => [x.cantidad, x.origen])).toEqual([[4, 'levantado']]);
  });

  it('NEGATIVA: tanda sin reparto → NO MEDIDO (null), nunca un número inventado; sin nada levantado, sin renglón', () => {
    const r = renglonesDeDevolucion([f({ product_id: 'a', levantado: 9 }), f({ product_id: 'b', levantado: 0 })], { hayChecado: false, olaSurtida: false, pedidosEnOla: 3 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ product_id: 'a', cantidad: null, origen: 'sin_reparto' });
  });

  it('ordenados por lugar (como se camina) y luego por clave; sin lugar, al final', () => {
    const r = renglonesDeDevolucion(
      [f({ product_id: '1', sku: 'Z', lugar: null, checado: 1 }), f({ product_id: '2', sku: 'B', lugar: 'BB01', checado: 1 }), f({ product_id: '3', sku: 'A', lugar: 'BA09', checado: 1 })],
      { hayChecado: true, olaSurtida: true, pedidosEnOla: 1 },
    );
    expect(r.map((x) => x.sku)).toEqual(['A', 'B', 'Z']);
  });
});

describe('[GP.16] resolver un renglón y deshacer', () => {
  it('regresado o faltante (con nota); marcarlo igual otra vez no hace nada', () => {
    expect(decidirResolver({ abierta: true, renglon: { resultado: null }, resultado: 'regresado', nota: null })).toEqual({ ok: true, accion: 'resolver', resultado: 'regresado', nota: null });
    expect(decidirResolver({ abierta: true, renglon: { resultado: 'regresado' }, resultado: 'regresado', nota: null })).toMatchObject({ ok: true, accion: 'ya_estaba' });
    expect(decidirResolver({ abierta: true, renglon: { resultado: null }, resultado: 'faltante', nota: ' no estaba ' })).toMatchObject({ ok: true, nota: 'no estaba' });
  });

  it('NEGATIVA: faltante sin nota, resultado raro, renglón ajeno, devolución cerrada, cambiar sin deshacer', () => {
    expect(decidirResolver({ abierta: true, renglon: { resultado: null }, resultado: 'faltante', nota: '' })).toMatchObject({ ok: false, status: 400 });
    expect(decidirResolver({ abierta: true, renglon: { resultado: null }, resultado: 'otro', nota: null })).toMatchObject({ ok: false, status: 400 });
    expect(decidirResolver({ abierta: true, renglon: null, resultado: 'regresado', nota: null })).toMatchObject({ ok: false, status: 404 });
    expect(decidirResolver({ abierta: false, renglon: { resultado: null }, resultado: 'regresado', nota: null })).toMatchObject({ ok: false, status: 409 });
    expect(decidirResolver({ abierta: true, renglon: { resultado: 'regresado' }, resultado: 'faltante', nota: 'roto' })).toMatchObject({ ok: false, status: 409 });
  });

  it('deshacer: sólo abierta; sobre uno sin marcar no hace nada', () => {
    expect(decidirDeshacer(true, { resultado: 'faltante' })).toEqual({ ok: true, accion: 'deshacer' });
    expect(decidirDeshacer(true, { resultado: null })).toEqual({ ok: true, accion: 'ya_estaba' });
    expect(decidirDeshacer(false, { resultado: 'regresado' })).toMatchObject({ ok: false, status: 409 });
  });
});

describe('[GP.16] etiquetas y cierre', () => {
  it('retirar etiquetas: sólo si se etiquetó; dos veces no repite', () => {
    expect(decidirEtiquetas(true, 3, false)).toEqual({ ok: true, accion: 'retirar' });
    expect(decidirEtiquetas(true, 3, true)).toEqual({ ok: true, accion: 'ya_estaba' });
    expect(decidirEtiquetas(true, 0, false)).toMatchObject({ ok: false, status: 409 });
    expect(decidirEtiquetas(false, 3, false)).toMatchObject({ ok: false, status: 409 });
  });

  it('NEGATIVA ⭐: no cierra con renglones pendientes ni con etiquetas puestas, y dice qué falta', () => {
    const h = { renglones: [{ producto: 'Chicle', sku: 'A', resultado: null }, { producto: 'Paleta', sku: 'B', resultado: 'regresado' as const }], etiquetas: 2, etiquetasRetiradas: false };
    expect(faltanParaCerrar(h)).toEqual(['Falta regresar 1 producto: Chicle', 'Falta retirar las 2 etiquetas de los bultos.']);
    expect(decidirCerrar('abierta', h)).toMatchObject({ ok: false, status: 409 });
  });

  it('cierra con todo resuelto (un faltante también es resolución); sin etiquetas no las pide; cerrada otra vez = ya estaba', () => {
    const h = { renglones: [{ producto: 'Chicle', sku: 'A', resultado: 'faltante' as const }], etiquetas: 0, etiquetasRetiradas: false };
    expect(decidirCerrar('abierta', h)).toEqual({ ok: true, accion: 'cerrar' });
    expect(decidirCerrar('cerrada', { ...h, renglones: [{ producto: 'x', sku: null, resultado: null }] })).toEqual({ ok: true, accion: 'ya_estaba' });
  });
});

describe('[GP.16] la guarda de la carga', () => {
  it('sin cancelados pasa; con uno, 409 que lo nombra', () => {
    expect(decidirSinCancelados([])).toEqual({ ok: true });
    const d = decidirSinCancelados(['UD4001-0000001']);
    expect(d).toMatchObject({ ok: false, status: 409 });
    expect((d as { motivo: string }).motivo).toContain('UD4001-0000001 está cancelado en Kepler');
  });
});
