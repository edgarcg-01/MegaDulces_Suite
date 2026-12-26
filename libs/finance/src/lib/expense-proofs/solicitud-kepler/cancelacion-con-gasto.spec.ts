import { CANCELADA_EN_KEPLER_DESDE_LA_SUITE, textoGastoVivo } from '@megadulces/contracts';

import type { OriginalDelGasto } from '../comprobacion-kepler/kepler-gasto-cancelacion.adapter';
import {
  INTENTO_HUERFANO_MIN, cierreConLoAnterior, cierreDelVale, desenlaceDeKepler, gastoDelVale, gastoGuardado, intentoDe, pagosEnPalabras,
  polizaDelVale, puedeRetomar, textoGastoVivoSinCancelar, trasNoEscribir, yaLoVioElOds,
  type IntentoDeCancelacion, type ValeConGasto,
} from './cancelacion-con-gasto';

/**
 * `[PGP.265]` R1 C2b — lo puro del lado de la Suite. Lo esperado sale del anexo de cancelación de gasto (§5, «El plan de
 * R1»: reclamo, intento con dueño, en duda que no se suelta, cierre como el del lazo) y de la forma que G.7 deja en el
 * vale (`kepler_expense_policy` = `kdc22612/D/33478`, folios de 7 dígitos), no de este código. Folios y fechas de ejemplo.
 */

const VALE: ValeConGasto = {
  sucursal: '00', folio_solicitud: '11537', created_by: 'Dueña del vale',
  kepler_expense_folio: '10428', kepler_expense_policy: 'kdc22612/D/33478', kepler_expense_date: '2026-12-22', kepler_request_mark: 'SUITE-ABC',
};

const intento = (x: Partial<IntentoDeCancelacion> = {}): IntentoDeCancelacion => ({
  id: 'i-1', autoriza: 'Quien autoriza', desde: '2026-12-23T18:00:00.000Z', estado: 'en_curso', ...x,
});
const FOTO = { gasto: null, renglones: [], cargo: undefined, poliza: { tabla: 'kdc22612', numero: 33478, renglones: [] }, solicitud: null } as unknown as OriginalDelGasto;

describe('[PGP.265] qué gasto cancela la petición', () => {
  it('la póliza de G.7 se parte en tabla y número; otra forma no es póliza', () => {
    expect(polizaDelVale('kdc22612/D/33478')).toEqual({ tabla: 'kdc22612', poliza: 33478 });
    expect(polizaDelVale(' kdc22612/D/33478 ')).toEqual({ tabla: 'kdc22612', poliza: 33478 });
    expect(polizaDelVale('kdc22612/E/33478')).toBeNull();
    expect(polizaDelVale('kdc12612/D/33478')).toBeNull();
    expect(polizaDelVale('kdc22612/D/0')).toBeNull();
    expect(polizaDelVale('')).toBeNull();
    expect(polizaDelVale(null)).toBeNull();
  });

  it('del vale sale el gasto con los folios a 7 dígitos y el dueño', () => {
    const r = gastoDelVale(VALE);
    expect(r).toEqual({
      ok: true,
      gasto: {
        sucursal: '00', folio: '0010428', solicitud: '0011537', tabla: 'kdc22612', poliza: 33478, poliza_texto: 'kdc22612/D/33478',
        fecha: '2026-12-22', marca: 'SUITE-ABC', dueno: 'Dueña del vale',
      },
    });
  });

  it.each([
    ['sin sucursal', { sucursal: null }, /sucursal/],
    ['sucursal de un dígito', { sucursal: '0' }, /sucursal/],
    ['sin folio del gasto', { kepler_expense_folio: null }, /folio del gasto/],
    ['sin folio de la solicitud', { folio_solicitud: '' }, /folio de su solicitud/],
    ['sin póliza', { kepler_expense_policy: null }, /póliza del gasto 0010428/],
    ['sin dueño', { created_by: ' ' }, /de quién es el vale/],
  ])('%s: no se sabe qué gasto es y no se cancela', (_n, cambio, motivo) => {
    const r = gastoDelVale({ ...VALE, ...cambio });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.motivo).toMatch(motivo);
  });

  it('una fecha que no es YYYY-MM-DD no se inventa: queda null (sólo informa)', () => {
    const r = gastoDelVale({ ...VALE, kepler_expense_date: 'ayer' });
    expect(r.ok && r.gasto.fecha).toBeNull();
  });

  it('el gasto guardado en la petición se vuelve a leer igual; uno sin forma no cuenta', () => {
    const r = gastoDelVale(VALE);
    if (!r.ok) throw new Error('el vale de ejemplo debía tener gasto');
    expect(gastoGuardado({ gasto: r.gasto })).toEqual(r.gasto);
    expect(gastoGuardado(JSON.parse(JSON.stringify({ gasto: r.gasto })))).toEqual(r.gasto);
    expect(gastoGuardado({ gasto: { ...r.gasto, poliza_texto: 'otra cosa' } })).toBeNull();
    expect(gastoGuardado({ gasto: { ...r.gasto, dueno: '' } })).toBeNull();
    expect(gastoGuardado({})).toBeNull();
    expect(gastoGuardado(null)).toBeNull();
  });
});

describe('[PGP.265] el intento: sólo uno vivo a la vez', () => {
  const ahora = new Date('2026-12-23T18:05:00.000Z');

  it('un intento con estado desconocido o sin id no es intento', () => {
    expect(intentoDe({ intento: { ...intento(), estado: 'otro' } })).toBeNull();
    expect(intentoDe({ intento: { ...intento(), id: '' } })).toBeNull();
    expect(intentoDe({})).toBeNull();
    expect(intentoDe({ intento: intento({ estado: 'en_duda', motivo: 'm' }) })?.estado).toBe('en_duda');
  });

  it('sin intento, en duda o con el cierre pendiente se retoma', () => {
    expect(puedeRetomar(null, ahora)).toEqual({ puede: true });
    expect(puedeRetomar(intento({ estado: 'en_duda' }), ahora)).toEqual({ puede: true });
    expect(puedeRetomar(intento({ estado: 'cierre_pendiente' }), ahora)).toEqual({ puede: true });
  });

  it('el doble clic no repite: un intento en curso de hace un momento frena, y dice quién lo autorizó', () => {
    const r = puedeRetomar(intento({ desde: '2026-12-23T18:04:00.000Z' }), ahora);
    expect(r.puede).toBe(false);
    expect(r.puede ? '' : r.explicacion).toMatch(/Ya se está cancelando: la autorizó Quien autoriza/);
  });

  it(`un intento en curso de ${INTENTO_HUERFANO_MIN} minutos se da por muerto y se retoma; uno segundo antes, no`, () => {
    const desde = new Date(ahora.getTime() - INTENTO_HUERFANO_MIN * 60_000).toISOString();
    const casi = new Date(ahora.getTime() - INTENTO_HUERFANO_MIN * 60_000 + 1000).toISOString();
    expect(puedeRetomar(intento({ desde }), ahora).puede).toBe(true);
    expect(puedeRetomar(intento({ desde: casi }), ahora).puede).toBe(false);
    expect(puedeRetomar(intento({ desde: 'no es fecha' }), ahora).puede).toBe(true);
  });
});

describe('[PGP.265] lo que contestó Kepler', () => {
  const g = { folio: '0010428', solicitud: '0011537' };

  it('cancelado y solo_solicitud cierran con la foto; ya_estaba cierra sin foto', () => {
    expect(desenlaceDeKepler({ estado: 'cancelado', folio: g.folio, solicitud: g.solicitud, original: FOTO }, g))
      .toEqual({ tipo: 'cerrar', kepler: 'cancelado', resultado: 'Cancelados en Kepler el gasto X-A-10 0010428 y su solicitud 0011537', original: FOTO });
    const s = desenlaceDeKepler({ estado: 'solo_solicitud', folio: g.folio, solicitud: g.solicitud, original: FOTO }, g);
    expect(s).toMatchObject({ tipo: 'cerrar', kepler: 'solo_solicitud', original: FOTO });
    expect(s.tipo === 'cerrar' && s.resultado).toMatch(/ya estaba cancelado en Kepler; se canceló su solicitud 0011537/);
    expect(desenlaceDeKepler({ estado: 'ya_estaba', folio: g.folio, solicitud: g.solicitud }, g)).toMatchObject({ tipo: 'cerrar', kepler: 'ya_estaba', original: null });
  });

  it('en duda no se suelta: guarda la foto y dice que volver a autorizarla no repite', () => {
    const d = desenlaceDeKepler({ estado: 'en_duda', motivo: 'Connection terminated', original: FOTO }, g);
    expect(d).toMatchObject({ tipo: 'en_duda', original: FOTO });
    expect(d.tipo === 'en_duda' && d.motivo).toMatch(/no se sabe si quedó.*no se repite/);
    expect(desenlaceDeKepler({ estado: 'en_duda', motivo: 'x' }, g)).toMatchObject({ tipo: 'en_duda', original: null });
  });

  it('apagado y rechazado con reintento no escribieron, pero tampoco leyeron el gasto vivo', () => {
    expect(desenlaceDeKepler({ estado: 'apagado', motivo: 'apagado' }, g)).toEqual({ tipo: 'no_escribio', motivo: 'apagado', leyoElGastoVivo: false });
    const r = desenlaceDeKepler({ estado: 'rechazado', motivo: 'Kepler 00 no responde', reintentable: true }, g);
    expect(r).toMatchObject({ tipo: 'no_escribio', leyoElGastoVivo: false });
    expect(r.tipo === 'no_escribio' && r.motivo).toMatch(/Intenta de nuevo en un momento$/);
  });

  it('rechazado sin reintento: Kepler leyó el gasto vivo y dijo que no', () => {
    expect(desenlaceDeKepler({ estado: 'rechazado', motivo: 'El gasto tiene abonos', reintentable: false }, g))
      .toEqual({ tipo: 'no_escribio', motivo: 'El gasto tiene abonos', leyoElGastoVivo: true });
  });
});

describe('[PGP.265] cuando este intento no escribió nada', () => {
  it.each([
    ['primer intento, sin leer Kepler', null, false, 'soltar'],
    ['primer intento, Kepler dijo que no', null, true, 'soltar'],
    ['venía en duda y Kepler no contestó', intento({ estado: 'en_duda' }), false, 'en_duda'],
    ['venía en duda y Kepler leyó el gasto vivo', intento({ estado: 'en_duda' }), true, 'soltar'],
    ['venía de un intento muerto y Kepler no contestó', intento({ estado: 'en_curso' }), false, 'en_duda'],
    ['venía con el cierre pendiente', intento({ estado: 'cierre_pendiente' }), true, 'cierre_pendiente'],
    ['venía con el cierre pendiente y Kepler no contestó', intento({ estado: 'cierre_pendiente' }), false, 'cierre_pendiente'],
  ] as const)('%s → %s', (_n, anterior, leyo, queda) => {
    expect(trasNoEscribir(anterior, leyo)).toBe(queda);
  });
});

describe('[PGP.265] el cierre', () => {
  const r = gastoDelVale(VALE);
  if (!r.ok) throw new Error('el vale de ejemplo debía tener gasto');
  const g = r.gasto;

  it('un reintento que lee ya_estaba cierra con lo que hizo el intento anterior y su foto', () => {
    const c = cierreConLoAnterior({ kepler: 'ya_estaba', original: null }, intento({ estado: 'cierre_pendiente', kepler: 'cancelado', original: FOTO }), g);
    expect(c).toEqual({ kepler: 'cancelado', resultado: 'Cancelados en Kepler el gasto X-A-10 0010428 y su solicitud 0011537', original: FOTO });
  });

  it('sin intento anterior que cancelara, ya_estaba se queda ya_estaba; una foto nueva gana', () => {
    expect(cierreConLoAnterior({ kepler: 'ya_estaba', original: null }, null, g)).toMatchObject({ kepler: 'ya_estaba', original: null });
    expect(cierreConLoAnterior({ kepler: 'ya_estaba', original: null }, intento({ estado: 'en_duda', original: FOTO }), g)).toMatchObject({ kepler: 'ya_estaba', original: FOTO });
    const otra = { ...FOTO, solicitud: null } as OriginalDelGasto;
    expect(cierreConLoAnterior({ kepler: 'cancelado', original: otra }, intento({ original: FOTO }), g).original).toBe(otra);
  });

  it('el vale queda como lo deja el lazo (cancelled, sin folio, póliza ni fecha) y rechazado con el motivo de cancelación', () => {
    const c = cierreDelVale(g, 'Quien autoriza', 'Se duplicó (la pidió Dueña del vale)', 'Cancelados en Kepler el gasto X-A-10 0010428 y su solicitud 0011537');
    expect(c).toMatchObject({
      status: 'rechazada', validated_by: 'Quien autoriza',
      kepler_request_status: 'cancelled', kepler_request_next_at: null,
      kepler_expense_status: 'cancelled', kepler_expense_folio: null, kepler_expense_policy: null, kepler_expense_date: null, kepler_expense_next_at: null,
    });
    expect(c['motivo_rechazo']).toBe(`${CANCELADA_EN_KEPLER_DESDE_LA_SUITE}: Se duplicó (la pidió Dueña del vale)`);
    expect(c['kepler_expense_note']).toMatch(/póliza kdc22612\/D\/33478.*lo autorizó Quien autoriza/);
    expect(cierreDelVale(g, 'Q', 'x'.repeat(900), 'r')['motivo_rechazo']).toHaveLength(500);
  });

  it('el lazo ya vio los dos cancelados sólo si el gasto y la solicitud dicen cancelled', () => {
    expect(yaLoVioElOds({ kepler_expense_status: 'cancelled', kepler_request_status: 'cancelled' })).toBe(true);
    expect(yaLoVioElOds({ kepler_expense_status: 'cancelled', kepler_request_status: 'written' })).toBe(false);
    expect(yaLoVioElOds({ kepler_expense_status: 'seen_in_ods', kepler_request_status: 'cancelled' })).toBe(false);
    expect(yaLoVioElOds({})).toBe(false);
  });
});

describe('[PGP.265] lo que frena antes de reclamar, en llano', () => {
  it('sin cancelar dice lo de siempre (cancélalo en Kepler) y el porqué', () => {
    expect(textoGastoVivoSinCancelar('0010428', 'apagado en la sucursal 00')).toBe(`${textoGastoVivo('0010428')} (apagado en la sucursal 00)`);
  });

  it('D4 en la Suite: nada pagado es vacío; los anticipos sin tabla no cuentan', () => {
    expect(pagosEnPalabras({ caja: 0, calendario: 0, anticipos: null })).toEqual([]);
    expect(pagosEnPalabras({ caja: 0, calendario: 0, anticipos: 0 })).toEqual([]);
    expect(pagosEnPalabras({ caja: 1, calendario: 2, anticipos: 1 })).toEqual([
      '1 movimiento(s) en Caja General', '2 renglón(es) en el Calendario de pagos', '1 anticipo(s) pedido(s)',
    ]);
  });
});
