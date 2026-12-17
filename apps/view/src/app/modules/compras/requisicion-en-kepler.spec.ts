// Sin `import ... from 'vitest'`: la config usa `globals: true`.
import { bannerKepler, cancelacionEnFicha, docFreno, docsDelFreno, fechaCorta, salidaDelFreno, fechaMx, quienCuando, type BannerKepler, sinSalidaDelFreno } from './requisicion-en-kepler';
import type { RequisicionCancelacionDisponibleDto, RequisicionDocYaEnKeplerDto } from '@megadulces/contracts';
import type { RequisitionDetail } from './compras.service';

/**
 * `[KR.7]` El banner «En Kepler» de la ficha dice lo que pasó ALLÁ (la réplica), no lo que la Suite cree.
 * Los casos salen de prod (anexo K §3e, 2026-11-14): la requisición 0003143 de CEDIS, que la Suite escribió
 * y una persona canceló a mano (su OC 0007296 antes); 21 requisiciones reabiertas en Kepler porque su OC
 * se canceló a mano, que aquí decían «Ordenada» con palomita; y una al revés.
 */
const LABEL: Record<string, string> = { ordered: 'Ordenada', received: 'Recibida', cancelled: 'Cancelada', approved: 'Aprobada' };
const base = {
  estado: 'ordered', source_type: 'supplier', kepler_sucursal: '00', kepler_folio: '0003143',
  kepler_error: null, oc_cancelada: null,
} as unknown as RequisitionDetail;
const bk = (x: Partial<RequisitionDetail>) => {
  const r = { ...base, ...x } as RequisitionDetail;
  return bannerKepler(r, LABEL[r.estado] ?? r.estado);
};
const doc = (folio: string, estado: string, por: string | null = null, en = '') =>
  ({ folio, estado, cancelada: estado === 'C' ? { por, en } : null });

describe('[KR.7] ficha de la requisición — lo que pasó en Kepler', () => {
  it('cancelada a mano en Kepler: lo dice con quién y cuándo, y que en la Suite sigue «Ordenada»', () => {
    const b = bk({ en_kepler: {
      requisicion: doc('0003143', 'C', '07', '2026-11-06 13:58'),
      ocs: [doc('0007296', 'C', '42YAGL', '2026-11-06 11:45')],
    } })!;
    expect(b.texto).toContain('se canceló el 06/11/26 13:58 por 07');
    expect(b.texto).toContain('En la Suite sigue como «Ordenada»');
    expect(b.icono).toBe('pi-ban');
    expect(b.tenue).toBe(false);
  });

  it('NEGATIVA: cancelada en Kepler NUNCA sale con la palomita tenue de «en Kepler» (el rótulo de antes)', () => {
    const b = bk({ en_kepler: { requisicion: doc('0003143', 'C', '07', '2026-11-06 13:58'), ocs: [] } })!;
    expect(b.icono).not.toBe('pi-check-circle');
    expect(b.tenue).toBe(false);
  });

  it('reabierta porque su OC se canceló a mano: nombra la OC, quién y cuándo, y la sucursal por nombre', () => {
    const b = bk({ kepler_sucursal: '08', kepler_folio: '0000008', en_kepler: {
      requisicion: doc('0000008', 'A'), ocs: [doc('0000210', 'C', '30APL', '2026-11-02 10:12')],
    } })!;
    expect(b.texto).toContain('volvió a pendiente');
    expect(b.texto).toContain('su orden de compra 0000210 se canceló a mano el 02/11/26 10:12 por 30APL');
    expect(b.texto).toContain('Morelia Abastos');
    expect(b.texto).not.toMatch(/\b08\//);
  });

  it('si la canceló la Suite, no repite lo que ya dice el aviso de D41', () => {
    const b = bk({
      oc_cancelada: { en: '2026-11-14T16:00:00Z', por: 'gerente', motivo: 'no surtió', requisicion_reabierta: true },
      en_kepler: { requisicion: doc('0003143', 'A'), ocs: [doc('0007296', 'C', 'SUITE', '2026-11-14 10:00')] },
    })!;
    expect(b.texto).toContain('volvió a pendiente: ya no tiene orden de compra viva');
    expect(b.texto).not.toContain('a mano');
  });

  it('con otra OC viva, no dice que volvió a pendiente', () => {
    const b = bk({ en_kepler: {
      requisicion: doc('0003143', 'A'), ocs: [doc('0007296', 'C', 'X', '2026-11-06 11:45'), doc('0007300', 'N')],
    } })!;
    expect(b.texto).not.toContain('volvió a pendiente');
  });

  it('el revés: cancelada en la Suite y viva en Kepler con su OC → lo avisa', () => {
    const b = bk({ estado: 'cancelled', en_kepler: { requisicion: doc('0003143', 'F'), ocs: [doc('0007296', 'N')] } })!;
    expect(b.texto).toContain('En la Suite está cancelada, pero en Kepler');
    expect(b.texto).toContain('con su orden de compra');
    expect(b.icono).toBe('pi-exclamation-triangle');
  });

  it('cancelada en las dos: no hay nada que avisar', () => {
    expect(bk({ estado: 'cancelled', en_kepler: { requisicion: doc('0003143', 'C', '07', '2026-11-06'), ocs: [] } })).toBeNull();
  });

  it('sin réplica (null) se DECLARA; viva y normal sale tenue como antes, con la sucursal por nombre', () => {
    expect(bk({ en_kepler: null })!.texto).toContain('no se pudo leer');
    const ok = bk({ en_kepler: { requisicion: doc('0003143', 'F'), ocs: [doc('0007296', 'N')] } })!;
    expect(ok.icono).toBe('pi-check-circle');
    expect(ok.texto).toBe('En Kepler como requisición 0003143 de CEDIS.');
  });

  it('traspaso o API vieja (sin en_kepler): el texto de siempre, sin afirmar que se leyó', () => {
    const t = bk({ source_type: 'branch' })!;
    expect(t.texto).toContain('pedido de traspaso');
    expect(t.texto).not.toContain('no se pudo leer');
  });

  it('pendiente de aprobar: nada que decir', () => {
    expect(bk({ estado: 'pending_approval' as never })).toBeNull();
  });

  it('quienCuando tolera fecha sin hora y sin quién', () => {
    expect(quienCuando({ por: null, en: '2026-11-06' })).toBe(' el 06/11/26');
    expect(quienCuando(null)).toBe('');
  });

  it('el componente delega aquí (una sola regla, no dos)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(src).toContain('return bannerKepler(r, this.estadoLabel(r.estado));');
    expect(src).not.toContain('Todavía no se escribió en Kepler');
  });
});

describe('[KR.7] C3 — después de cancelarla en Kepler desde la Suite (D43)', () => {
  const KC = { en: '2026-11-14T18:30:00.000Z', por: 'gerente.compras', motivo: 'El proveedor ya no surte' };

  it('la réplica todavía la ve viva: dice que se canceló desde la Suite, cuándo (hora de México), quién, por qué, y que Kepler no lo refleja aún', () => {
    const b = bk({ estado: 'cancelled', kepler_cancelacion: KC, kepler_sucursal: '08', kepler_folio: '0000064',
      en_kepler: { requisicion: doc('0000064', 'A'), ocs: [doc('0000390', 'C')] } } as Partial<RequisitionDetail>)!;
    expect(b.texto).toBe('La requisición 0000064 de Morelia Abastos se canceló en Kepler desde la Suite el 14/11/26 12:30 por gerente.compras: «El proveedor ya no surte». Kepler todavía no lo refleja en su réplica.');
    expect(b.pideCancelar).toBe(false);
  });

  it('NEGATIVA: recién cancelada desde aquí NUNCA dice «sigue viva, hay que cancelarla allá» (la réplica va atrasada)', () => {
    const b = bk({ estado: 'cancelled', kepler_cancelacion: KC, en_kepler: { requisicion: doc('0003143', 'A'), ocs: [] } } as Partial<RequisitionDetail>)!;
    expect(b.texto).not.toContain('sigue viva');
    expect(b.icono).toBe('pi-ban');
  });

  it('la réplica ya la ve en C: sin la coletilla; sin réplica: lo declara', () => {
    const ya = bk({ estado: 'cancelled', kepler_cancelacion: KC, en_kepler: { requisicion: doc('0003143', 'C', 'SUITE', '2026-11-14 12:30'), ocs: [] } } as Partial<RequisitionDetail>)!;
    expect(ya.texto.endsWith('«El proveedor ya no surte».')).toBe(true);
    const sin = bk({ estado: 'cancelled', kepler_cancelacion: KC, en_kepler: null } as Partial<RequisitionDetail>)!;
    expect(sin.texto).toContain('Su estado en Kepler no se pudo leer.');
  });

  it('pideCancelar: sólo «sigue viva allá» y «volvió a pendiente»; nunca la normal ni la ya cancelada', () => {
    expect(bk({ estado: 'cancelled', en_kepler: { requisicion: doc('1', 'F'), ocs: [doc('2', 'N')] } })!.pideCancelar).toBe(true);
    expect(bk({ en_kepler: { requisicion: doc('1', 'A'), ocs: [doc('2', 'C')] } })!.pideCancelar).toBe(true);
    expect(bk({ en_kepler: { requisicion: doc('1', 'F'), ocs: [doc('2', 'N')] } })!.pideCancelar).toBe(false);
    expect(bk({ en_kepler: { requisicion: doc('1', 'C', '07', '2026-11-06 13:58'), ocs: [] } })!.pideCancelar).toBe(false);
  });

  it('fechaMx: dd/MM/aa HH:mm en hora de México (no la del navegador ni UTC)', () => {
    expect(fechaMx('2026-11-15T02:05:00.000Z')).toBe('14/11/26 20:05');
    expect(fechaMx('no-es-fecha')).toBe('no-es-fecha');
  });
});

describe('[KR.7] C3 — el botón «Cancelar en Kepler», o por qué no', () => {
  const pide: BannerKepler = { texto: '', icono: 'pi-ban', tenue: false, reintentable: false, pideCancelar: true };
  const normal: BannerKepler = { ...pide, pideCancelar: false, tenue: true, icono: 'pi-check-circle' };
  const info = (o: Partial<RequisicionCancelacionDisponibleDto>): RequisicionCancelacionDisponibleDto =>
    ({ requisition_id: 'x', sucursal: '08', folio: '0000064', disponible: false, porque: null, ultima: null, ...o });

  it('disponible → botón, en cualquier renglón (también una recién escrita, en N y sin OC)', () => {
    expect(cancelacionEnFicha(info({ disponible: true }), false, pide)).toEqual({ boton: true, nota: null });
    expect(cancelacionEnFicha(info({ disponible: true }), false, normal)).toEqual({ boton: true, nota: null });
  });

  it('NEGATIVA: sin «disponible» del servidor NUNCA hay botón (mientras no conteste, tampoco)', () => {
    expect(cancelacionEnFicha(info({ porque: 'apagado' }), false, pide).boton).toBe(false);
    expect(cancelacionEnFicha(null, false, pide).boton).toBe(false);
  });

  it('no se puede y el renglón pide cancelar: dice por qué (con punto final)', () => {
    const n = cancelacionEnFicha(info({ porque: 'Cancelar la requisición en Kepler está apagado para Morelia Abastos: cancélala en Kepler a mano' }), false, pide);
    expect(n).toEqual({ boton: false, nota: 'Cancelar la requisición en Kepler está apagado para Morelia Abastos: cancélala en Kepler a mano.' });
  });

  it('no se puede en una requisición normal (con su OC viva): no dice nada — sería ruido en 180 de 203', () => {
    expect(cancelacionEnFicha(info({ porque: 'Tiene viva la orden de compra 0000393: primero se cancela la OC' }), false, normal)).toEqual({ boton: false, nota: null });
  });

  it('un intento anterior que Kepler rechazó se dice, para no repetir a ciegas', () => {
    const ultima = { requisition_id: 'x', sucursal: '08', folio: '0000064', estado: 'rechazada' as const, rechazo: 'Alguien tiene esa requisición abierta en Kepler', suite_cancelada: null, cancelada_por: 'a', cancelada_en: '2026-11-14T00:00:00Z' };
    expect(cancelacionEnFicha(info({ disponible: true, ultima }), false, pide).nota).toBe('Último intento desde la Suite, sin cambios en Kepler: Alguien tiene esa requisición abierta en Kepler');
  });

  it('el GET falló: sólo se dice donde el renglón pide cancelar', () => {
    expect(cancelacionEnFicha(null, true, pide).nota).toBe('No se pudo revisar si se puede cancelar desde aquí.');
    expect(cancelacionEnFicha(null, true, normal).nota).toBeNull();
  });

  it('el componente delega aquí y pregunta al servidor antes de ofrecer el botón', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(src).toContain('return cancelacionEnFicha(this.rqCancInfo(), this.rqCancInfoError(), kb);');
    expect(src).toContain('this.api.requisicionCancelacion(r.id)');
    expect(src).toContain('Permission.COMPRAS_REQUISICION_CANCELAR');
  });
});

/**
 * `[PQ.174]` + `[PQ.175]` El freno contra el duplicado tiene salida, y lo ya ligado no se pinta como falla.
 * Los casos son los de prod del 2026-12-08: RQ-2026-04230 (tres OC capturadas a mano el 7-dic),
 * RQ-2026-04176 (dos OC que la propia Suite mandó con otras requisiciones) y RQ-2026-03755 (ligada sola a
 * 00/0007580 y todavía en rojo).
 */
const MOTIVO_VIEJO = 'No se envió: Kepler ya tiene OC 0001197 del 07-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra, no hay que hacer nada más. Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.';

describe('[PQ.174] el freno contra el duplicado, con su salida', () => {
  const MOTIVO_04230 = 'No se envió: Kepler ya tiene OC 0001197 del 07-12 (capturada en Kepler), OC 0001198 del 07-12 (capturada en Kepler), OC 0001199 del 07-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra, no hay que hacer nada más. Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.';
  const oc = (folio: string, x: Partial<RequisicionDocYaEnKeplerDto> = {}): RequisicionDocYaEnKeplerDto => ({
    tipo: 'oc', sucursal: '00', folio, fecha: '2026-12-07', suite: false, referencia: null, estado: 'N',
    total_ci: 12345.5, en_comun: 8, ligada_a: null, ...x,
  });
  const aprobada = (x: Partial<RequisitionDetail>) => bk({ estado: 'approved', kepler_folio: null, kepler_sucursal: null, ...x } as Partial<RequisitionDetail>);

  it('⭐ con OC que se pueden ligar: lista los documentos y dice cómo se sale (ya no «no hay que hacer nada»)', () => {
    const b = aprobada({ kepler_error: MOTIVO_04230, ya_en_kepler: [oc('0001197'), oc('0001198'), oc('0001199')] })!;
    expect(b.docs?.map((d) => d.folio)).toEqual(['0001197', '0001198', '0001199']);
    expect(b.texto).toContain('Kepler ya tiene 3 documentos del mismo proveedor');
    expect(b.texto).toContain('Si es la misma compra, lígala a esa OC.');
    expect(b.texto).not.toContain('no hay que hacer nada');
    expect(b.reintentable).toBe(true);
  });

  it('las OC ya ligadas a otra requisición no se ofrecen: el aviso no promete ligar', () => {
    const b = aprobada({ ya_en_kepler: [oc('0000524', { suite: true, referencia: 'RQ-2026-03734', ligada_a: 'RQ-2026-03734' })] })!;
    expect(b.texto).toContain('Kepler ya tiene una OC');
    expect(b.texto).not.toContain('lígala');
    // [PQ.174] y no se queda sin salida: si es la misma compra que ésa, ésta sobra
    expect(b.texto).toContain('Si es la misma compra que la RQ-2026-03734, cancela ésta.');
    expect(b.texto).toContain('cancela aquélla en Kepler y reintenta');
  });

  it('una requisición de Kepler que ya es de otra (la escribió la Suite para ella) tampoco promete liga', () => {
    const b = aprobada({ ya_en_kepler: [oc('0003143', { tipo: 'requisicion', suite: true, referencia: 'RQ-2026-04045', ligada_a: 'RQ-2026-04045' })] })!;
    expect(b.texto).not.toContain('lígala');
    expect(b.texto).toContain('Si es la misma compra que la RQ-2026-04045, cancela ésta.');
  });

  it('una requisición de Kepler (no OC) se liga cuando sea OC', () => {
    const b = aprobada({ ya_en_kepler: [oc('0003143', { tipo: 'requisicion' })] })!;
    expect(b.texto).toContain('Kepler ya tiene una requisición');
    expect(b.texto).toContain('lígala cuando en Kepler sea una OC');
  });

  it('se buscó y ya no está: el aviso guardado deja de ser cierto y se dice que se reintente', () => {
    const b = aprobada({ kepler_error: MOTIVO_04230, ya_en_kepler: [] })!;
    // no «Kepler ya no lo tiene»: puede seguir ahí, cancelado o ya de otra requisición
    expect(b.texto).toBe('Ya no hay en Kepler un documento que la frene. Reintenta para escribirla.');
    expect(b.reintentable).toBe(true);
    expect(b.docs).toBeUndefined();
  });

  it('sin la búsqueda (servidor viejo): el freno se lee corto, sin «No se pudo escribir: No se envió…»', () => {
    const b = aprobada({ kepler_error: MOTIVO_04230 })!;
    expect(b.texto.startsWith('No se envió para no duplicarla: Kepler ya tiene OC 0001197 del 07-12')).toBe(true);
    expect(b.texto).not.toContain('No se pudo escribir');
  });

  it('CONTROL: otra falla de envío se sigue diciendo completa', () => {
    const b = aprobada({ kepler_error: 'El proveedor no tiene código Kepler cargado (kdm1.c10 es obligatorio).', ya_en_kepler: [] })!;
    expect(b.texto).toBe('No se pudo escribir en Kepler: El proveedor no tiene código Kepler cargado (kdm1.c10 es obligatorio).');
  });
});

describe('[PQ.174] la lista y «Lo pedido» repiten la salida que escribió el servidor', () => {
  const nuevo = (salida: string) => 'No se envió: Kepler ya tiene OC 0001197 del 07-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición. ' + salida + ' Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.';
  it('⭐ saca la salida tal cual: sólo el servidor sabe si hay una OC libre a la cual ligarla', () => {
    expect(salidaDelFreno(nuevo('Si es la misma compra, lígala a esa OC desde la ficha.')))
      .toBe('Si es la misma compra, lígala a esa OC desde la ficha. Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.');
    expect(salidaDelFreno(nuevo('Si es la misma compra que la RQ-2026-04045, cancela ésta desde la ficha.')))
      .toContain('que la RQ-2026-04045, cancela ésta');
  });
  it('NEGATIVA: el aviso viejo («no hay que hacer nada más») no se repite; lo que no es del freno, tampoco', () => {
    expect(salidaDelFreno(MOTIVO_VIEJO)).toBeNull();
    expect(salidaDelFreno('El Kepler de CEDIS no contestó (timeout); la Suite la reintenta sola cada 30 min.')).toBeNull();
    expect(salidaDelFreno(null)).toBeNull();
  });
});

describe('[PQ.175] ordenada o recibida sin documento de la Suite', () => {
  it('⭐ ligada a su OC: tenue, sin «Reintentar», con la sucursal por nombre — aunque conserve el aviso viejo', () => {
    const b = bk({ estado: 'ordered', kepler_folio: null, kepler_sucursal: null, oc_sucursal: '00', oc_folio: '0007580',
      kepler_error: 'No se envió: Kepler ya tiene OC 0007580 del 03-12 (capturada en Kepler), del mismo proveedor en esta sucursal y con productos de esta requisición.' })!;
    expect(b.texto).toBe('En Kepler como OC 0007580 de CEDIS.');
    expect(b.tenue).toBe(true);
    expect(b.reintentable).toBe(false);
  });

  it('NEGATIVA: una ordenada nunca ofrece «Reintentar» (escribirla haría nacer la compra dos veces)', () => {
    for (const estado of ['ordered', 'received'] as const) {
      for (const x of [{ oc_folio: '0007580', oc_sucursal: '00' }, { oc_folio: null, oc_sucursal: null }]) {
        const b = bk({ estado, kepler_folio: null, kepler_error: 'cualquier cosa', ...x });
        expect(b?.reintentable ?? false).toBe(false);
      }
    }
  });

  it('sin folio de OC no dice nada (el encabezado ya lo declara); con la OC cancelada desde la Suite, tampoco', () => {
    expect(bk({ estado: 'ordered', kepler_folio: null, oc_folio: null })).toBeNull();
    expect(bk({ estado: 'ordered', kepler_folio: null, oc_folio: '0007580', oc_sucursal: '00',
      oc_cancelada: { en: '2026-12-01T10:00:00Z', por: 'x', motivo: 'y', requisicion_reabierta: false } })).toBeNull();
  });

  it('el traspaso capturado a mano se nombra como pedido de traspaso', () => {
    expect(bk({ estado: 'ordered', source_type: 'branch', kepler_folio: null, oc_folio: '0001597', oc_sucursal: '08' })!.texto)
      .toMatch(/^En Kepler como pedido de traspaso 0001597 de /);
  });
});

describe('[PQ.174] cada documento, dicho para decidir', () => {
  const money = (n: number) => `$${n.toFixed(0)}`;
  const d: RequisicionDocYaEnKeplerDto = { tipo: 'oc', sucursal: '00', folio: '0001197', fecha: '2026-12-07', suite: false,
    referencia: null, estado: 'R', total_ci: 12345, en_comun: 8, ligada_a: null };

  it('título con fecha corta; detalle con quién, cómo va, cuánto con impuestos y cuántos productos comparte', () => {
    const f = docFreno(d, 10, money);
    expect(f.titulo).toBe('OC 0001197 del 07/12/26');
    expect(f.detalle).toBe('capturada en Kepler · recibida a medias · $12345 con impuestos · 8 de 10 productos de esta requisición');
    expect(f.ligable).toBe(true);
    expect(f.nota).toBeNull();
  });

  it('la que mandó la Suite dice con qué requisición; la ya ligada no se ofrece y dice a cuál', () => {
    const f = docFreno({ ...d, suite: true, referencia: 'RQ-2026-04045', ligada_a: 'RQ-2026-04045', total_ci: null }, 3, money);
    expect(f.detalle).toContain('la mandó la Suite con la RQ-2026-04045');
    expect(f.detalle).toContain('sin total en Kepler');
    expect(f.ligable).toBe(false);
    expect(f.nota).toBe('Es de la RQ-2026-04045: no se liga a otra.');
  });

  it('una requisición de Kepler no se liga (no es OC)', () => {
    const f = docFreno({ ...d, tipo: 'requisicion' }, 3, money);
    expect(f.titulo.startsWith('Requisición ')).toBe(true);
    expect(f.ligable).toBe(false);
    expect(f.detalle).not.toContain('recibida');
  });

  it('docsDelFreno lee el texto de hoy y el anterior; cualquier otra falla da null', () => {
    expect(docsDelFreno('No se envió: Kepler ya tiene OC 0007573 del 02-12 (la mandó la Suite con la RQ-2026-04045), del mismo proveedor en esta sucursal y con productos de esta requisición. Si es la misma compra, lígala a esa OC desde la ficha.'))
      .toBe('OC 0007573 del 02-12 (la mandó la Suite con la RQ-2026-04045)');
    expect(docsDelFreno('No se envió: Kepler ya tiene requisición 0000013 del 30-10 de este proveedor en esta sucursal, con productos de esta requisición, hecha fuera de la Suite.'))
      .toBe('requisición 0000013 del 30-10');
    expect(docsDelFreno('El proveedor no tiene código Kepler cargado')).toBeNull();
    expect(docsDelFreno(null)).toBeNull();
  });

  it('fechaCorta: lo que no reconoce lo devuelve tal cual', () => {
    expect(fechaCorta('2026-12-07')).toBe('07/12/26');
    expect(fechaCorta('ayer')).toBe('ayer');
  });

  it('la ficha liga desde la fila del documento y pregunta antes, en un diálogo que no se cierra mientras liga', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(src).toContain('@if (f.ligable && canManage)');
    expect(src).toContain('this.api.ligarOcKepler(r.id, { oc_sucursal: d.sucursal, oc_folio: d.folio })');
    expect(src).toContain('[closable]="!ligando()"');
    expect(src).toContain("motivoHttp(e, 'ligar la requisición a la OC')");
  });

  /**
   * `[PQ.186]` **La regla que decide si aparece «Mandar de todos modos», y su negativa.**
   *
   * El boton sale SOLO cuando ninguno de los documentos que frenan se puede ligar. Si hubiera una
   * OC ligable, ligar es la salida correcta —no escribe nada en el ERP— y forzar no debe competir
   * con ella. La negativa es el caso que importa: un ligable entre varios ya-de-otra TIENE que
   * apagar el boton, porque si no, alguien compra dos veces teniendo a mano la salida que no compra.
   */
  it('sinSalida: con una sola OC ligable el boton NO sale; sin ninguna, si', () => {
    const doc = (over: Partial<RequisicionDocYaEnKeplerDto> = {}): RequisicionDocYaEnKeplerDto => ({
      tipo: 'oc', sucursal: '08', folio: '0000649', fecha: '2026-12-11', suite: true,
      referencia: 'RQ-2026-04524', estado: 'N', total_ci: null, en_comun: 2, ligada_a: 'RQ-2026-04524', ...over,
    });

    // El caso medido en prod el 2026-12-11 (RQ-2026-04514): dos documentos, los dos de otra RQ.
    expect(sinSalidaDelFreno([doc(), doc({ tipo: 'requisicion', folio: '0000243' })])).toBe(true);
    // NEGATIVA: basta UNA ligable para que el boton se apague, aunque las demas sean de otra.
    expect(sinSalidaDelFreno([doc(), doc({ folio: '0000700', ligada_a: null })])).toBe(false);
    // Una requisicion sin dueña NO es una salida: solo se liga a una OC.
    expect(sinSalidaDelFreno([doc({ tipo: 'requisicion', folio: '0000243', ligada_a: null })])).toBe(true);
    // Sin documentos no hay freno, y por lo tanto nada que forzar.
    expect(sinSalidaDelFreno([])).toBe(false);
  });

  it('la ficha ofrece mandar de todos modos solo sin salida, en danger y preguntando antes', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(src).toContain('@if (sinSalida(r) && canForzar)');
    expect(src).toContain('Permission.COMPRAS_KEPLER_ESCRITURA');
    // Destructiva: en danger, nunca con el color de accion.
    expect(src).toMatch(/p-button-danger[^>]*\(click\)="abrirForzar\(\)"/);
    // El doble clic no manda dos documentos, y el dialogo no se cierra mientras manda.
    // Al pie de la linea, no dentro de un comentario: `toContain` lo encontraba igual comentado
    // (medido al romperlo a proposito el 2026-12-11: la prueba seguia verde con el freno apagado).
    expect(src).toMatch(/^\s*this\.forzando\.set\(true\);/m);
    expect(src).toContain('[closable]="!forzando()"');
    expect(src).toContain('this.api.pushKeplerForzado(r.id)');
    // La ficha NO reimplementa la regla: llama a la del modulo puro, que es la que esta prueba ejerce.
    expect(src).toContain('return sinSalidaDelFreno(this.docsQueFrenan(r));');
  });
});

describe('[PQ.112.4] V0 — recibida, pero a su OC le faltan renglones', () => {
  const recibida = { estado: 'received', kepler_folio: null, kepler_sucursal: null, oc_sucursal: '00', oc_folio: '0007572' } as Partial<RequisitionDetail>;

  it('el caso que lo originó (1 de 41): el aviso lo dice y deja de ser tenue', () => {
    const b = bk({ ...recibida, recepcion_oc: { renglones: 41, sin_llegar: 40, oc: '0007572' } })!;
    expect(b.texto).toBe('En Kepler como OC 0007572 de CEDIS. Faltan 40 de 41 renglones de la OC por llegar.');
    expect(b.tenue).toBe(false);
    expect(b.reintentable).toBe(false);
  });

  it('también cuando la Suite escribió la requisición en Kepler', () => {
    const b = bk({ estado: 'received', recepcion_oc: { renglones: 8, sin_llegar: 6, oc: '0007600' } })!;
    expect(b.texto).toBe('En Kepler como requisición 0003143 de CEDIS. Faltan 6 de 8 renglones de la OC 0007600 por llegar.');
  });

  it('con OC y sin poder leer lo que llegó: lo dice, tenue, y no lo pinta como completo', () => {
    const b = bk({ ...recibida, recepcion_oc: { renglones: 0, sin_llegar: 0, oc: '0007572', sin_dato: true } })!;
    expect(b.texto).toBe('En Kepler como OC 0007572 de CEDIS. Sin dato de lo que llegó de la OC.');
    expect(b.icono).toBe('pi-question-circle');
    expect(b.tenue).toBe(true);
  });

  it('NEGATIVA: llegó todo, o no tiene dato de recepción → el aviso de siempre, sin faltantes inventados', () => {
    for (const recepcion_oc of [{ renglones: 12, sin_llegar: 0 }, null, undefined]) {
      expect(bk({ ...recibida, recepcion_oc })!.texto).toBe('En Kepler como OC 0007572 de CEDIS.');
    }
  });

  it('NEGATIVA: una ordenada no dice faltantes aunque traiga el dato (todavía no llega nada)', () => {
    expect(bk({ ...recibida, estado: 'ordered', recepcion_oc: { renglones: 5, sin_llegar: 5 } })!.texto)
      .toBe('En Kepler como OC 0007572 de CEDIS.');
  });
});
