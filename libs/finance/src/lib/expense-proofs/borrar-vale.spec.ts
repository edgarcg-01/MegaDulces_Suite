import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ExpenseProofsService } from './expense-proofs.service';
import { ExpenseProofsController } from './expense-proofs.controller';

/**
 * `[GX.115]` Borrar un vale repetido y restaurarlo. Base simulada: lo que se prueba es la regla del servicio (quién,
 * desde qué estado, qué se escribe y en qué orden), no el SQL — eso lo prueba `database/tests/test-newdb-gx115-vale-borrado.js`
 * contra una base real.
 */
type Vale = Record<string, unknown>;
type Escrito = { tabla: string; tipo: 'update' | 'insert'; valor: Record<string, unknown>; filtros: unknown[][] };

interface Opciones {
  vale?: Vale;
  ligado?: boolean;        // ¿un pago de viaje lo usa?
  otroVivo?: boolean;      // ¿hay otro vale vivo de la misma solicitud?
  sinFilas?: boolean;      // el UPDATE no encontró la fila (alguien lo cambió en medio)
  choca23505?: boolean;    // el índice único rechaza el UPDATE
  borrados?: Vale[];
}

function montar(o: Opciones) {
  const escritos: Escrito[] = [];
  const builder = (tabla: string) => {
    const filtros: unknown[][] = [];
    let valorUpdate: Record<string, unknown> = {};
    const b: Record<string, unknown> = {};
    for (const m of ['where', 'whereNot', 'whereNull', 'whereNotNull', 'forUpdate', 'orderBy', 'limit', 'join']) {
      b[m] = (...a: unknown[]) => { filtros.push([m, ...a]); return b; };
    }
    b['modify'] = (fn: (q: unknown) => void) => { fn(b); return b; };
    b['first'] = async () => {
      if (tabla === 'finance.trip_pay_lines') return o.ligado ? { id: 'linea-1' } : undefined;
      // La búsqueda del «otro vivo» es la única que excluye su propio id.
      if (filtros.some((f) => f[0] === 'whereNot' && typeof f[1] === 'object')) return o.otroVivo ? { id: 'v2' } : undefined;
      return o.vale;
    };
    b['update'] = (v: Record<string, unknown>) => {
      valorUpdate = v;
      escritos.push({ tabla, tipo: 'update', valor: v, filtros: [...filtros] });
      return b;
    };
    b['returning'] = () => o.choca23505
      ? Promise.reject({ code: '23505' })
      : Promise.resolve(o.sinFilas ? [] : [{ id: 'v1', status: valorUpdate['status'] }]);
    b['insert'] = async (v: Record<string, unknown>) => { escritos.push({ tabla, tipo: 'insert', valor: v, filtros: [] }); };
    b['select'] = async () => o.borrados ?? [];
    return b;
  };
  const trx = Object.assign((t: string) => builder(t), {
    fn: { now: () => 'NOW()' },
    raw: (x: string) => x,
    schema: { withSchema: () => ({ hasTable: async () => true }) },
  });
  const svc = Object.create(ExpenseProofsService.prototype) as ExpenseProofsService;
  Object.assign(svc, {
    tenantCtx: { requireTenantId: () => 't' },
    tk: { run: (fn: (t: unknown) => unknown) => fn(trx) },
    logger: { log: () => undefined, warn: () => undefined },
  });
  vi.spyOn(svc as never, 'identidadConNombre' as never).mockImplementation((async (_t: unknown, q: { username?: string }) =>
    ({ username: q.username, full_name: q.username === 'capturista_demo' ? 'CAPTURISTA DEMO' : 'APROBADOR DEMO' })) as never);
  return { svc, escritos };
}

const RECIBIDO = (over: Vale = {}): Vale => ({
  id: 'v1', status: 'recibida', deleted_at: null, origen: null, kepler_expense_status: null,
  created_by: 'capturista_demo', evidencia_por: null, sucursal: '01', folio_solicitud: '10570', ...over,
});
const BORRADO = (over: Vale = {}): Vale => RECIBIDO({ status: 'rechazada', deleted_at: '2026-12-10T17:00:00Z', ...over });
const DUENO = { username: 'capturista_demo' };
const AJENO = { username: 'otra_persona' };
const MOTIVO = 'Está repetido con el vale de la mañana';

describe('[GX.115] borrar', () => {
  it('el dueño borra un vale recibido: queda rechazada con quién, cuándo y por qué, y la bitácora lo guarda', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    const r = await svc.borrar('v1', `  ${MOTIVO}  `, DUENO, false);
    expect(r).toEqual({ id: 'v1', status: 'rechazada' });
    expect(escritos.map((e) => `${e.tipo}:${e.tabla}`)).toEqual([
      'update:finance.expense_proofs', 'insert:finance.expense_proof_deletions',
    ]);
    const [upd, ins] = escritos;
    expect(upd.valor).toMatchObject({
      status: 'rechazada', motivo_rechazo: `Borrado: ${MOTIVO}`, deleted_by: 'CAPTURISTA DEMO', delete_reason: MOTIVO,
    });
    // Sólo si sigue recibida y sin borrar: la fila no cambió en medio.
    expect(upd.filtros).toContainEqual(['where', { id: 'v1', status: 'recibida' }]);
    expect(upd.filtros).toContainEqual(['whereNull', 'deleted_at']);
    expect(ins.valor).toMatchObject({
      tenant_id: 't', proof_id: 'v1', action: 'borrado', reason: MOTIVO, previous_status: 'recibida', created_by: 'CAPTURISTA DEMO',
    });
  });

  it('quien aprueba borra el vale de otro', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await svc.borrar('v1', MOTIVO, AJENO, true);
    expect(escritos).toHaveLength(2);
    expect(escritos[0].valor['deleted_by']).toBe('APROBADOR DEMO');
  });

  it('alguien ajeno, sin ser aprobador, NO', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.borrar('v1', MOTIVO, AJENO, false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(escritos).toHaveLength(0);
  });

  it('sin porqué no entra, y no toca la base', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.borrar('v1', 'repetido', DUENO, false)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.borrar('v1', null, DUENO, true)).rejects.toBeInstanceOf(BadRequestException);
    expect(escritos).toHaveLength(0);
  });

  it.each([
    ['aprobado', { status: 'aprobada' }],
    ['ya borrado', { status: 'rechazada', deleted_at: '2026-12-10' }],
    ['nacido en la Suite', { origen: 'solicitud' }],
    ['con su gasto en Kepler', { kepler_expense_status: 'written' }],
  ])('un vale %s no se borra (Conflict) ni escribe', async (_n, over) => {
    const { svc, escritos } = montar({ vale: RECIBIDO(over) });
    await expect(svc.borrar('v1', MOTIVO, DUENO, true)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos).toHaveLength(0);
  });

  it('si un pago de viaje lo usa, no', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO(), ligado: true });
    await expect(svc.borrar('v1', MOTIVO, DUENO, true)).rejects.toThrow(/pago de viaje/);
    expect(escritos).toHaveLength(0);
  });

  it('un vale que no existe: NotFound', async () => {
    const { svc } = montar({ vale: undefined });
    await expect(svc.borrar('v1', MOTIVO, DUENO, true)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('si el vale cambió en medio (el UPDATE no encuentra la fila), no deja bitácora', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO(), sinFilas: true });
    await expect(svc.borrar('v1', MOTIVO, DUENO, false)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos.filter((e) => e.tipo === 'insert')).toHaveLength(0);
  });
});

describe('[GX.115] restaurar', () => {
  it('vuelve a recibida, limpia el borrado y el «Borrado:» del motivo, y la bitácora lo guarda', async () => {
    const { svc, escritos } = montar({ vale: BORRADO() });
    const r = await svc.restaurar('v1', DUENO, false);
    expect(r).toEqual({ id: 'v1', status: 'recibida' });
    const [upd, ins] = escritos;
    expect(upd.valor).toMatchObject({ status: 'recibida', motivo_rechazo: null, deleted_at: null, deleted_by: null, delete_reason: null });
    expect(upd.filtros).toContainEqual(['where', { id: 'v1', status: 'rechazada' }]);
    expect(upd.filtros).toContainEqual(['whereNotNull', 'deleted_at']);
    expect(ins.tabla).toBe('finance.expense_proof_deletions');
    expect(ins.valor).toMatchObject({ action: 'restaurado', reason: null, previous_status: 'rechazada', created_by: 'CAPTURISTA DEMO' });
  });

  it('si ya hay otro vale vivo de la misma solicitud, no: volvería a estar repetido', async () => {
    const { svc, escritos } = montar({ vale: BORRADO(), otroVivo: true });
    await expect(svc.restaurar('v1', DUENO, false)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos).toHaveLength(0);
  });

  it('un rechazo normal (no borrado) no se restaura', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO({ status: 'rechazada' }) });
    await expect(svc.restaurar('v1', DUENO, true)).rejects.toBeInstanceOf(BadRequestException);
    expect(escritos).toHaveLength(0);
  });

  it('si el índice único lo rechaza (otra factura viva), lo dice como conflicto y no deja bitácora', async () => {
    const { svc, escritos } = montar({ vale: BORRADO(), choca23505: true });
    await expect(svc.restaurar('v1', DUENO, false)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos.filter((e) => e.tipo === 'insert')).toHaveLength(0);
  });

  it('alguien ajeno, sin ser aprobador, NO', async () => {
    const { svc, escritos } = montar({ vale: BORRADO() });
    await expect(svc.restaurar('v1', AJENO, false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(escritos).toHaveLength(0);
  });
});

describe('[GX.115] el historial de lo borrado', () => {
  const filas = [
    { id: 'a', created_by: 'capturista_demo', evidencia_por: null, deleted_at: '2026-12-10' },
    { id: 'b', created_by: 'otra_persona', evidencia_por: null, deleted_at: '2026-12-09' },
  ];
  it('quien aprueba ve todos; el dato interno evidencia_por no viaja', async () => {
    const { svc } = montar({ borrados: filas });
    const r = await svc.borrados(AJENO, true);
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
    expect(r.every((x) => !('evidencia_por' in x))).toBe(true);
  });
  it('el dueño ve sólo los suyos', async () => {
    const { svc } = montar({ borrados: filas });
    expect((await svc.borrados(DUENO, false)).map((x) => x.id)).toEqual(['a']);
  });
});

describe('[GX.115] el controller decide quién aprueba con el token', () => {
  it('COMPROBAR = aprobador; sin él, sólo dueño', async () => {
    const borrar = vi.fn(async () => ({ id: 'v1', status: 'rechazada' }));
    const ctl = new ExpenseProofsController({ borrar } as never);
    await ctl.borrar('v1', { motivo: MOTIVO }, { user: { username: 'x', permissions: { FINANCE_EXPENSES_COMPROBAR: true } } } as never);
    await ctl.borrar('v1', { motivo: MOTIVO }, { user: { username: 'x', permissions: { FINANCE_EXPENSES_CAPTURAR: true } } } as never);
    expect(borrar.mock.calls.map((c) => (c as unknown[])[3])).toEqual([true, false]);
  });
});
