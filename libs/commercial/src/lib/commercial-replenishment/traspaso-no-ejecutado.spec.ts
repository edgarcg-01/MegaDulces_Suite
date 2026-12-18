// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import {
  MOTIVO_TRASPASO_NO_EJECUTADO, cerrarTraspasosNoEjecutados, motivoDelCierre,
  type CandidatoAlCierre, type RespuestaDeKepler,
} from './traspaso-no-ejecutado';
import { estadoDeRequisicion } from './autoabasto-pedido.service';

/**
 * `[PQ.198]` DT39 — el traspaso aprobado que no salió se cierra al terminar el día siguiente, con su motivo
 * verdadero, después de preguntarle a Kepler. Aquí, el motivo y qué escribe cada respuesta; el plazo, el
 * universo y la carrera con un envío en curso los prueba la base (`test-newdb-traspaso-no-ejecutado.js`).
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const cand = (id: string, o: Partial<CandidatoAlCierre> = {}): CandidatoAlCierre => ({
  id, folio: `RQ-${id}`, requested_by_branch: false, kepler_error: null,
  aprobada: new Date('2026-12-15T18:00:00Z'), origen: '08', ...o,
});

describe('[PQ.198] el motivo del cierre dice lo que pasó, en palabras de quien lo lee', () => {
  it('nombra la sucursal que surte, quién lo pidió, cuándo, el último intento y qué contestó Kepler', () => {
    const m = motivoDelCierre(cand('a', { requested_by_branch: true, kepler_error: 'Tope diario del servidor' }), { tipo: 'no_esta' });
    expect(m.startsWith(`${MOTIVO_TRASPASO_NO_EJECUTADO}: `)).toBe(true);
    expect(m).toContain('La sucursal lo pidió el 15-12-2026');
    expect(m).toContain('Último intento: Tope diario del servidor');
    expect(m).toContain('Kepler de Morelia Abastos confirmó que no lo tiene');
    expect(m).not.toMatch(/\b08\b/);
  });

  it('lo aprobado por Compras sin intento registrado lo dice así, no inventa un motivo', () => {
    const m = motivoDelCierre(cand('a'), { tipo: 'no_esta' });
    expect(m).toContain('Compras lo aprobó el 15-12-2026');
    expect(m).toContain('No hubo un intento registrado');
  });

  it('el cancelado en Kepler se nombra con su pedido', () => {
    expect(motivoDelCierre(cand('a'), { tipo: 'cancelado', sucursal: '08', folio: '0001597' }))
      .toContain('Kepler de Morelia Abastos lo tiene cancelado (pedido 0001597)');
  });

  it('sin conexión con ese Kepler dice que no pudo salir de la Suite', () => {
    expect(motivoDelCierre(cand('a', { origen: null }), { tipo: 'sin_servidor', motivo: 'El almacén que surte no tiene clave de Kepler' }))
      .toContain('El almacén que surte no tiene clave de Kepler: no pudo salir de la Suite');
  });

  it('el último intento se corta a 300 caracteres', () => {
    const m = motivoDelCierre(cand('a', { kepler_error: 'x'.repeat(400) }), { tipo: 'no_esta' });
    expect(m).toContain(`Último intento: ${'x'.repeat(300)}.`);
    expect(m).not.toContain('x'.repeat(301));
  });
});

/** Un knex de mentira que anota cada UPDATE con sus condiciones; `afectadas` decide cuántas filas «tocó». */
function db(afectadas: (id: string) => number = () => 1) {
  const updates: Array<{ where: Record<string, unknown>; nulos: string[]; raw: string[]; set: Record<string, unknown> }> = [];
  const k: any = () => {
    const q = { where: {} as Record<string, unknown>, nulos: [] as string[], raw: [] as string[] };
    const b: any = {
      where: (w: Record<string, unknown>) => { Object.assign(q.where, w); return b; },
      whereNull: (c: string) => { q.nulos.push(c); return b; },
      whereRaw: (s: string) => { q.raw.push(s); return b; },
      update: async (set: Record<string, unknown>) => { updates.push({ ...q, set }); return afectadas(String(q.where['id'])); },
    };
    return b;
  };
  k.fn = { now: () => 'NOW()' };
  return { k, updates };
}

describe('[PQ.198] lo que escribe cada respuesta de Kepler', () => {
  const ahora = new Date('2026-12-17T06:30:00Z');

  it('⭐ sí lo tiene: se liga y queda ordenada; no lo tiene o lo canceló: se cierra; no contestó: por confirmar', async () => {
    const { k, updates } = db();
    const respuestas = new Map<string, RespuestaDeKepler>([
      ['a', { tipo: 'esta', sucursal: '08', folio: '0002001' }],
      ['b', { tipo: 'no_esta' }],
      ['c', { tipo: 'cancelado', sucursal: '08', folio: '0002002' }],
      ['d', { tipo: 'sin_respuesta', motivo: 'timeout' }],
      ['e', { tipo: 'sin_servidor', motivo: 'El almacén que surte no tiene clave de Kepler' }],
    ]);
    const r = await cerrarTraspasosNoEjecutados(k, TENANT, ['a', 'b', 'c', 'd', 'e'].map((id) => cand(id)), respuestas, ahora);
    expect(r).toEqual({ cerrados: 3, ligados: 1, por_confirmar: 1, sin_tocar: 0 });
    const por = Object.fromEntries(updates.map((u) => [u.where['id'], u.set]));
    expect(por['a']).toMatchObject({ estado: 'ordered', kepler_folio: '0002001', kepler_sucursal: '08', oc_folio: '0002001', kepler_error: null, kepler_push_status: null });
    for (const id of ['b', 'c', 'e']) {
      expect(por[id]).toMatchObject({ estado: 'cancelled', rejected_by: null, rejected_at: ahora, kepler_push_status: null });
      expect(String(por[id]['rejection_reason']).startsWith(MOTIVO_TRASPASO_NO_EJECUTADO)).toBe(true);
    }
    // ⛔ DT39: si Kepler no contesta, NO se cierra; espera a confirmarlo.
    expect(por['d']).toEqual({ kepler_push_status: 'unconfirmed', updated_at: 'NOW()' });
  });

  it('⛔ cada escritura vuelve a exigir aprobada, sin folios, de traspaso y sin un envío en curso', async () => {
    const { k, updates } = db();
    await cerrarTraspasosNoEjecutados(k, TENANT, [cand('b')], new Map([['b', { tipo: 'no_esta' } as RespuestaDeKepler]]), ahora);
    expect(updates[0].where).toEqual({ tenant_id: TENANT, id: 'b', estado: 'approved', source_type: 'branch' });
    expect(updates[0].nulos).toEqual(['kepler_folio', 'oc_folio']);
    expect(updates[0].raw.join(' ')).toContain(`kepler_push_status IS DISTINCT FROM 'sending'`);
  });

  it('lo que cambió entre la lectura y la escritura (salió, se apartó) no se toca y se cuenta aparte', async () => {
    const { k } = db((id) => (id === 'b' ? 0 : 1));
    const r = await cerrarTraspasosNoEjecutados(k, TENANT, [cand('a'), cand('b')],
      new Map<string, RespuestaDeKepler>([['a', { tipo: 'no_esta' }], ['b', { tipo: 'no_esta' }]]), ahora);
    expect(r).toEqual({ cerrados: 1, ligados: 0, por_confirmar: 0, sin_tocar: 1 });
  });

  it('NEGATIVA: un candidato sin respuesta no se escribe', async () => {
    const { k, updates } = db();
    await cerrarTraspasosNoEjecutados(k, TENANT, [cand('a')], new Map(), ahora);
    expect(updates).toEqual([]);
  });
});

describe('[PQ.198] lo que cerró el sistema no dice «RECHAZADA» (ley 12)', () => {
  const motivo = `${MOTIVO_TRASPASO_NO_EJECUTADO}: Compras lo aprobó el 15-12-2026 y no salió antes de terminar el día siguiente.`;

  it('⭐ cancelada sin persona y con el motivo del cierre: NO SALIÓ', () => {
    expect(estadoDeRequisicion({ estado: 'cancelled', motivo, sin_quien: true })).toBe('NO SALIÓ');
  });

  it('NEGATIVA: la que rechazó una persona sigue diciendo RECHAZADA, aunque el texto se parezca', () => {
    expect(estadoDeRequisicion({ estado: 'cancelled', motivo, sin_quien: false })).toBe('RECHAZADA');
  });

  it('NEGATIVA: cerrada por el sistema por otra razón (compra sin documento) sigue diciendo RECHAZADA', () => {
    expect(estadoDeRequisicion({ estado: 'cancelled', motivo: 'Se compró sin documento', sin_quien: true })).toBe('RECHAZADA');
  });

  it('los demás estados no cambian', () => {
    expect(estadoDeRequisicion({ estado: 'approved' })).toBe('APROBADA');
    expect(estadoDeRequisicion({ estado: 'pending_approval' })).toBe('POR APROBAR');
  });
});
