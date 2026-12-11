import type { TransferenciaGasto } from '@megadulces/contracts';
import {
  DIAS_ATORADO, agruparPorProveedor, cicloCerrado, diasDesde, notaDePago, situacionDe, textoAntiguedad, ubicacionDe,
} from './mis-gastos-columnas';

/**
 * `[GX.77]` El ciclo cerrado sale del tablero: revisado Y con su gasto aplicado en Kepler.
 * Decisión del usuario sobre «pagado en Kepler», porque 157 de 227 revisados con gasto no tienen
 * ningún documento de pago (efectivo, tarjeta) y nunca se habrían ido.
 */
describe('[GX.77] cicloCerrado', () => {
  it('revisado y con gasto aplicado: cerrado', () => {
    expect(cicloCerrado({ status: 'validada', gasto_folios: ['0008879'] })).toBe(true);
    expect(cicloCerrado({ status: 'validada', gasto_folios: ['1', '2'] })).toBe(true);
  });

  it('revisado SIN gasto aplicado: sigue abierto (falta Kepler)', () => {
    expect(cicloCerrado({ status: 'validada', gasto_folios: [] })).toBe(false);
    expect(cicloCerrado({ status: 'validada', gasto_folios: null })).toBe(false);
    expect(cicloCerrado({ status: 'validada' })).toBe(false);
  });

  it('⛔ con gasto aplicado pero SIN revisar no se cierra: todavía le debe algo a alguien', () => {
    for (const status of ['recibida', 'aprobada', 'revision', 'rechazada']) {
      expect(cicloCerrado({ status, gasto_folios: ['0008879'] })).toBe(false);
    }
    expect(cicloCerrado({ etapa: 'asignado', status: null, gasto_folios: ['0008879'] })).toBe(false);
  });
});

/** `[GX.75]` La nota de pago de la tarjeta. */
describe('[GX.75] notaDePago', () => {
  const T = (o: Partial<TransferenciaGasto> = {}): TransferenciaGasto => ({
    gasto_folio: '0009069', folio: '0022709', fecha: '2026-09-16', importe: 800, aplicado: 800, cancelada: false, ...o,
  });

  it('pagado: monto y día de la última transferencia', () => {
    expect(notaDePago([T({ aplicado: 539 }), T({ folio: '0022710', aplicado: 261, fecha: '2026-09-23' })], 800))
      .toEqual({ clase: 'ok', texto: 'Pagado por transferencia: $800.00 el 23/09/2026' });
  });

  it('⛔ parcial se avisa, no se da por pagado', () => {
    expect(notaDePago([T({ aplicado: 300 })], 800)).toEqual({ clase: 'warn', texto: 'Pago parcial: transferido $300.00 de $800.00' });
  });

  it('⛔ si sólo hay canceladas lo dice: el folio a la vista no significa que se pagó', () => {
    expect(notaDePago([T({ cancelada: true })], 800)?.clase).toBe('bad');
  });

  it('sin transferencia o sin medir: no agrega nota', () => {
    expect(notaDePago([], 800)).toBeNull();
    expect(notaDePago(null, 800)).toBeNull();
  });
});

/**
 * `[GX.65.5]` — La regla de **en qué columna va cada vale** de «Mis gastos», decidida por el
 * usuario el 2026-10-03 y probada en la simulación por caminos A (sin prefactura) y B (con).
 */
describe('[GX.65.5] ubicacionDe', () => {
  it.each([
    [{ etapa: 'asignado', status: null }, 'solicitudes', 'pendiente'],
    [{ status: 'rechazada' }, 'solicitudes', 'pendiente'],
    [{ status: 'recibida' }, 'solicitudes', 'espera'],
    [{ status: 'aprobada' }, 'comprobacion', 'pendiente'],
    [{ status: 'revision' }, 'comprobacion', 'espera'],
    [{ status: 'validada' }, 'expedientes', 'pendiente'],
  ])('%o → %s / %s', (fila, columna, zona) => {
    expect(ubicacionDe(fila)).toEqual({ columna, zona });
  });

  /** Camino A: «Revisado» sin prefactura cierra el vale y salta DIRECTO a Expedientes. */
  it('camino A: el validado nunca pasa por la columna 2', () => {
    expect(ubicacionDe({ status: 'validada' })?.columna).toBe('expedientes');
  });

  /** ⛔ El XA1001 de Kepler NO mueve el vale: un validado ejercido sigue en Expedientes. */
  it('⛔ la etapa de Kepler no decide la columna', () => {
    expect(ubicacionDe({ status: 'validada', etapa: 'ejercido' })?.columna).toBe('expedientes');
    expect(ubicacionDe({ status: 'recibida', etapa: 'autorizado' })?.columna).toBe('solicitudes');
  });

  /** ⛔ Prueba NEGATIVA: un estado desconocido NO cae callado en ninguna columna. */
  it('⛔ un estado que no conoce devuelve null', () => {
    expect(ubicacionDe({ status: 'inventado' })).toBeNull();
    expect(ubicacionDe({})).toBeNull();
  });
});

describe('[GX.65.5] antigüedad de un pendiente', () => {
  const hoy = new Date(2026, 9, 3); // 3-oct-2026

  it('cuenta días enteros en hora local', () => {
    expect(diasDesde('2026-10-03', hoy)).toBe(0);
    expect(diasDesde('2026-10-02', hoy)).toBe(1);
    expect(diasDesde('2026-08-30T15:00:00.000Z', hoy)).toBe(34);
  });

  it('una fecha futura (Kepler la trae, hasta 31-dic) no da negativo', () => {
    expect(diasDesde('2026-12-31', hoy)).toBe(0);
  });

  it('sin fecha legible no inventa nada', () => {
    expect(diasDesde(null, hoy)).toBeNull();
    expect(diasDesde('no-es-fecha', hoy)).toBeNull();
    expect(textoAntiguedad(null)).toBe('');
  });

  it('el texto se lee como una persona lo diría', () => {
    expect(textoAntiguedad(0)).toBe('hoy');
    expect(textoAntiguedad(1)).toBe('hace 1 día');
    expect(textoAntiguedad(34)).toBe('hace 34 días');
  });

  it('se marca atorado pasando los 30 días', () => {
    expect(DIAS_ATORADO).toBe(30);
  });
});

describe('[GX.65.5] agruparPorProveedor', () => {
  const f = (clave: string | null, nombre: string | null, importe: number, titulo = 'tecleado') =>
    ({ proveedor_clave: clave, proveedor_nombre: nombre, importe, titulo });

  it('agrupa por la CLAVE de Kepler y suma el total', () => {
    const g = agruparPorProveedor([f('GS0044', 'ACEROS', 100), f('GS0044', 'ACEROS', 50), f('GF0007', 'GASOLINERA', 10)]);
    expect(g.map((x) => [x.clave, x.filas.length, x.total])).toEqual([['GS0044', 2, 150], ['GF0007', 1, 10]]);
  });

  /** ⛔ Sin clave NO se agrupa por el nombre tecleado (367 variantes para 337 claves). */
  it('⛔ sin clave van a UN solo grupo, al final, y lo dice', () => {
    const g = agruparPorProveedor([f(null, null, 5, 'Aceros'), f('GS0044', 'ACEROS', 1), f(null, null, 7, 'ACEROS SA')]);
    expect(g[g.length - 1].clave).toBeNull();
    expect(g[g.length - 1].etiqueta).toBe('Sin clave de proveedor en Kepler');
    expect(g[g.length - 1].filas).toHaveLength(2);
  });

  it('con clave pero sin nombre (el local no trae el catálogo) muestra la clave y lo declara', () => {
    const [g] = agruparPorProveedor([f('GG015', null, 1)]);
    expect(g.clave).toBe('GG015');
    expect(g.etiqueta).toBe('nombre no disponible en Kepler');
  });

  it('lista vacía, grupos vacíos', () => {
    expect(agruparPorProveedor([])).toEqual([]);
  });
});

/**
 * `[GX.92]` El cierre por cancelación. Medido en prod el 2026-11-05: 32 revisados con la
 * solicitud cancelada en Kepler se quedaban para siempre en «Falta el gasto en Kepler».
 */
describe('[GX.92] cicloCerrado: la solicitud cancelada también cierra', () => {
  it('⭐ revisado con la solicitud cancelada, sin gasto: cerrado', () => {
    expect(cicloCerrado({ status: 'validada', etapa: 'cancelado_kepler', gasto_folios: [] })).toBe(true);
  });

  it('⛔ cancelada pero SIN revisar: no cierra (nuestro trámite sigue abierto)', () => {
    expect(cicloCerrado({ status: 'aprobada', etapa: 'cancelado_kepler', gasto_folios: [] })).toBe(false);
  });
});

/**
 * `[GX.97]` A quién le toca cada vale: el eje de «Mis gastos» v2.
 */
describe('[GX.97] situacionDe', () => {
  it('lo que te toca: el asignado sin evidencia, el devuelto y el aprobado que debe algo', () => {
    expect(situacionDe({ etapa: 'asignado', status: null })?.aQuien).toBe('tu');
    expect(situacionDe({ status: 'rechazada', motivo_rechazo: 'Falta la factura' })).toEqual({
      aQuien: 'tu', etapaNombre: 'Solicitud', mal: true, texto: 'Te lo devolvieron: Falta la factura. Captúralo de nuevo.',
    });
    expect(situacionDe({ status: 'aprobada', debeFactura: true })?.texto).toBe('Te toca subir la factura del pago');
    expect(situacionDe({ status: 'aprobada' })?.texto).toBe('Te toca subir la evidencia');
  });

  it('un devuelto sin motivo no deja un hueco en la frase', () => {
    expect(situacionDe({ status: 'rechazada', motivo_rechazo: '  ' })?.texto).toBe('Te lo devolvieron. Captúralo de nuevo.');
  });

  it('lo que espera a Finanzas', () => {
    expect(situacionDe({ status: 'recibida' })?.aQuien).toBe('finanzas');
    expect(situacionDe({ status: 'revision' })?.aQuien).toBe('finanzas');
  });

  it('lo revisado que espera a Kepler dice A QUÉ espera', () => {
    expect(situacionDe({ status: 'validada', etapa: 'autorizado', gasto_folios: [] })).toEqual({
      aQuien: 'kepler', etapaNombre: 'Expediente', mal: false, texto: 'Autorizada: falta generar el gasto en Kepler',
    });
    expect(situacionDe({ status: 'validada', etapa: 'por_ejercer', gasto_folios: [] })?.texto).toBe('Falta que la autoricen en Kepler');
  });

  it('[PGP.123] G.16b: si sólo frena la lectura del comprobante, el texto dice el acto: comparar', () => {
    expect(situacionDe({ status: 'validada', etapa: 'autorizado', gasto_folios: [], lecturaDistinta: true })?.texto)
      .toBe('Compara el comprobante y genera el gasto');
    // Negativa: sin la lectura distinta, el texto de siempre; y la marca no cambia lo que espera otra cosa.
    expect(situacionDe({ status: 'validada', etapa: 'autorizado', gasto_folios: [], lecturaDistinta: false })?.texto)
      .toBe('Autorizada: falta generar el gasto en Kepler');
    expect(situacionDe({ status: 'validada', etapa: 'por_ejercer', gasto_folios: [], lecturaDistinta: true })?.texto)
      .toBe('Falta que la autoricen en Kepler');
  });

  it('lo cerrado dice cómo cerró', () => {
    expect(situacionDe({ status: 'validada', etapa: 'ejercido', gasto_folios: ['1'] })?.texto).toBe('Gasto aplicado en Kepler');
    expect(situacionDe({ status: 'validada', etapa: 'cancelado_kepler', gasto_folios: [] })).toEqual({
      aQuien: 'cerrado', etapaNombre: 'Expediente', mal: false, texto: 'Solicitud cancelada en Kepler',
    });
  });

  it('las etapas conservan los nombres que la gente ya usa', () => {
    expect(situacionDe({ status: 'recibida' })?.etapaNombre).toBe('Solicitud');
    expect(situacionDe({ status: 'aprobada' })?.etapaNombre).toBe('Pendiente de comprobación');
    expect(situacionDe({ status: 'validada', gasto_folios: [] })?.etapaNombre).toBe('Expediente');
  });

  it('⛔ un estado que no conoce devuelve null (la pantalla lo dice)', () => {
    expect(situacionDe({ status: 'raro' })).toBeNull();
    expect(situacionDe({})).toBeNull();
  });
});

/**
 * `[PGP.122.23]` La cancelación de la solicitud en la lista. La cancelada se reconoce por el PREFIJO del motivo (lo escriben
 * la Suite y la F3), no por `kepler_request_status`: un rechazo normal también lo pone en `cancelled`, y llamarlo
 * «cancelada» le quitaría a quien lo pidió el «Captúralo de nuevo».
 */
describe('[PGP.122.23] situacionDe: la solicitud cancelada y la pedida', () => {
  it('cancelada: cerrada, con su motivo y sin «Captúralo de nuevo»', () => {
    expect(situacionDe({ status: 'rechazada', motivo_rechazo: 'Cancelada por quien la pidió: el viaje se canceló' })).toEqual({
      aQuien: 'cerrado', etapaNombre: 'Solicitud', mal: false, texto: 'Cancelada: el viaje se canceló',
    });
    expect(situacionDe({ status: 'rechazada', motivo_rechazo: 'Cancelada en Kepler desde la Suite: duplicada' })?.texto)
      .toBe('Cancelada: duplicada');
  });

  it('el motivo que manda el servidor gana sobre el del texto', () => {
    expect(situacionDe({
      status: 'rechazada', motivo_rechazo: 'Cancelada por quien la pidió: x',
      cancelacion: { camino: null, porque_no: null, aviso: null, pedida: null, negada: null,
        cancelada: { motivo: 'el viaje se canceló', at: null, automatica: true, autorizo: null } },
    })?.texto).toBe('Cancelada: el viaje se canceló');
  });

  it('⛔ un rechazo normal sigue siendo «te lo devolvieron», aunque Kepler la marque cancelada', () => {
    const s = situacionDe({ status: 'rechazada', motivo_rechazo: 'Falta la factura', kepler_request_status: 'cancelled' } as never);
    expect(s?.aQuien).toBe('tu');
    expect(s?.texto).toContain('Captúralo de nuevo');
  });

  it('pedida: espera a quien autoriza y conserva su etapa', () => {
    const cancelacion = { camino: null, porque_no: null, aviso: null, negada: null, cancelada: null,
      pedida: { id: 'a1', motivo: 'x', at: '2026-12-08T16:00:00Z' } };
    expect(situacionDe({ status: 'aprobada', cancelacion })).toEqual({
      aQuien: 'finanzas', etapaNombre: 'Pendiente de comprobación', mal: false, texto: 'Pediste cancelarla: espera que la autoricen',
    });
  });
});
