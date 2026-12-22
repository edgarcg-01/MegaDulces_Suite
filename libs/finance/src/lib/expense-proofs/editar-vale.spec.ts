import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ExpenseProofsService } from './expense-proofs.service';

/**
 * `[GX.116]` Editar un vale mientras nadie lo aprueba. Base simulada: lo que se prueba es la regla del servicio (quién,
 * desde qué estado, qué campos, qué se escribe y en qué orden), no el SQL — eso lo prueba
 * `database/tests/test-newdb-gx116-vale-editado.js` contra una base real, como `app_runtime`.
 */
type Vale = Record<string, unknown>;
type Escrito = { tabla: string; tipo: 'update' | 'insert'; valor: Record<string, unknown>; filtros: unknown[][] };

interface Opciones {
  vale?: Vale;
  ligado?: boolean;        // ¿un pago de viaje lo usa?
  sinFilas?: boolean;      // el UPDATE no encontró la fila (alguien lo cambió en medio)
}

function montar(o: Opciones) {
  const escritos: Escrito[] = [];
  const builder = (tabla: string) => {
    const filtros: unknown[][] = [];
    const b: Record<string, unknown> = {};
    for (const m of ['where', 'whereNot', 'whereNull', 'whereNotNull', 'whereIn', 'forUpdate', 'orderBy', 'limit']) {
      b[m] = (...a: unknown[]) => { filtros.push([m, ...a]); return b; };
    }
    b['first'] = async () => (tabla === 'finance.trip_pay_lines' ? (o.ligado ? { id: 'linea-1' } : undefined) : o.vale);
    b['update'] = (v: Record<string, unknown>) => { escritos.push({ tabla, tipo: 'update', valor: v, filtros: [...filtros] }); return b; };
    b['returning'] = () => Promise.resolve(o.sinFilas ? [] : [{ id: 'v1', status: 'recibida' }]);
    b['insert'] = async (v: Record<string, unknown>) => { escritos.push({ tabla, tipo: 'insert', valor: v, filtros: [] }); };
    // La bitácora, contada después de insertar: una fila por edición escrita.
    b['select'] = () => Promise.resolve(escritos.filter((e) => e.tipo === 'insert').map((e, i, l) => ({
      proof_id: 'v1', n: l.length, rn: i === l.length - 1 ? 1 : 2, created_at: '2026-12-11T10:42:00Z',
      created_by: e.valor['created_by'], reason: e.valor['reason'], cambios: e.valor['cambios'],
    })));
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

const FOTO_EN_VIVO = { url: 'https://x/vale.jpg', role: 'comprobante_1', live: true };
const OTRA_FOTO = { url: 'https://x/ticket.jpg', role: 'comprobante_2', live: true };
const RECIBIDO = (over: Vale = {}): Vale => ({
  id: 'v1', status: 'recibida', deleted_at: null, origen: null, kepler_expense_status: null,
  created_by: 'capturista_demo', evidencia_por: null, proveedor: 'FERRETERIA DEMO', clasificacion: 'no_comprobable',
  comentarios: 'Focos para bodega', forma_pago: 'tarjeta', forma_pago_detalle: '1234',
  files: JSON.stringify([FOTO_EN_VIVO, OTRA_FOTO]), ...over,
});
const DUENO = { username: 'capturista_demo' };
const APROBADOR = { username: 'aprobador_demo' };
const MOTIVO = 'Me equivoqué en la forma de pago';

describe('[GX.116] editar', () => {
  it('el dueño corrige la forma de pago: se guarda, queda en la bitácora con lo que cambió y dice cuántas ediciones lleva', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    const r = await svc.editar('v1', { forma_pago: 'efectivo', forma_pago_detalle: '', motivo: `  ${MOTIVO}  ` }, DUENO);
    expect(r).toEqual({ id: 'v1', status: 'recibida', ediciones: 1 });
    expect(escritos.map((e) => `${e.tipo}:${e.tabla}`)).toEqual(['update:finance.expense_proofs', 'insert:finance.expense_proof_edits']);
    const [upd, ins] = escritos;
    // El efectivo no lleva detalle: no se guarda texto que nadie sabe leer.
    expect(upd.valor).toMatchObject({ forma_pago: 'efectivo', forma_pago_detalle: null, comentarios: 'Focos para bodega' });
    // Sólo si sigue en el estado que se leyó y sin borrar.
    expect(upd.filtros).toContainEqual(['where', { id: 'v1', status: 'recibida' }]);
    expect(upd.filtros).toContainEqual(['whereNull', 'deleted_at']);
    expect(ins.valor).toMatchObject({ tenant_id: 't', proof_id: 'v1', reason: MOTIVO, previous_status: 'recibida', created_by: 'CAPTURISTA DEMO' });
    expect(JSON.parse(String(ins.valor['cambios']))).toEqual([
      { campo: 'forma_pago', antes: 'Tarjeta', despues: 'Efectivo' },
      { campo: 'forma_pago_detalle', antes: '1234', despues: 'sin detalle' },
    ]);
  });

  it('el concepto de un no comprobable se copia a comprobacion_nota (lo lee la firma)', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await svc.editar('v1', { comentarios: 'Focos LED para la bodega', motivo: MOTIVO }, DUENO);
    expect(escritos[0].valor).toMatchObject({ comentarios: 'Focos LED para la bodega', comprobacion_nota: 'Focos LED para la bodega' });
  });

  it('quitar una foto: se guarda la lista nueva y la bitácora dice cuántas quitó', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await svc.editar('v1', { files: [FOTO_EN_VIVO], motivo: 'Subí el ticket dos veces' }, DUENO);
    expect(JSON.parse(String(escritos[0].valor['files']))).toEqual([FOTO_EN_VIVO]);
    expect(JSON.parse(String(escritos[1].valor['cambios']))).toEqual([{ campo: 'files', antes: '2 archivos', despues: '1 archivo (quitó 1)' }]);
  });

  it('D3: quien aprueba NO edita el vale de otro (403), y no escribe nada', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.editar('v1', { comentarios: 'Otra cosa distinta', motivo: MOTIVO }, APROBADOR)).rejects.toBeInstanceOf(ForbiddenException);
    expect(escritos).toHaveLength(0);
  });

  it('D1: el importe, el proveedor o la sucursal no se editan aquí (400), aunque vengan con algo editable', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.editar('v1', { importe: 1, motivo: MOTIVO } as never, DUENO)).rejects.toThrow(/importe/);
    await expect(svc.editar('v1', { proveedor: 'X', comentarios: 'y', motivo: MOTIVO } as never, DUENO)).rejects.toBeInstanceOf(BadRequestException);
    expect(escritos).toHaveLength(0);
  });

  it('D5: sin porqué de una frase no entra, y no toca la base', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.editar('v1', { comentarios: 'Focos LED', motivo: 'corto' }, DUENO)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.editar('v1', { comentarios: 'Focos LED' }, DUENO)).rejects.toBeInstanceOf(BadRequestException);
    expect(escritos).toHaveLength(0);
  });

  it.each([
    ['aprobado', { status: 'aprobada' }],
    ['comprobado', { status: 'validada' }],
    ['rechazado', { status: 'rechazada' }],
    ['borrado', { status: 'rechazada', deleted_at: '2026-12-10' }],
    ['nacido en la Suite', { origen: 'solicitud' }],
    ['con su gasto en Kepler', { kepler_expense_status: 'written' }],
  ])('un vale %s no se edita (409) ni escribe', async (_n, over) => {
    const { svc, escritos } = montar({ vale: RECIBIDO(over) });
    await expect(svc.editar('v1', { comentarios: 'Focos LED', motivo: MOTIVO }, DUENO)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos).toHaveLength(0);
  });

  it('si un pago de viaje lo usa, no', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO(), ligado: true });
    await expect(svc.editar('v1', { comentarios: 'Focos LED', motivo: MOTIVO }, DUENO)).rejects.toThrow(/pago de viaje/);
    expect(escritos).toHaveLength(0);
  });

  it('la misma compuerta de la captura: quitar la foto en vivo no se deja (400)', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.editar('v1', { files: [], motivo: MOTIVO }, DUENO)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.editar('v1', { comentarios: '', motivo: MOTIVO }, DUENO)).rejects.toBeInstanceOf(BadRequestException);
    expect(escritos).toHaveLength(0);
  });

  it('sin cambios no hay edición: no ensucia la bitácora ni frena la firma de quien aprueba', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO() });
    await expect(svc.editar('v1', { comentarios: '  Focos   para bodega ', motivo: MOTIVO }, DUENO)).rejects.toThrow(/No cambiaste nada/);
    expect(escritos).toHaveLength(0);
  });

  it('un vale que no existe: NotFound', async () => {
    const { svc } = montar({ vale: undefined });
    await expect(svc.editar('v1', { comentarios: 'x', motivo: MOTIVO }, DUENO)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('si el vale cambió en medio (el UPDATE no encuentra la fila), no deja bitácora', async () => {
    const { svc, escritos } = montar({ vale: RECIBIDO(), sinFilas: true });
    await expect(svc.editar('v1', { comentarios: 'Focos LED', motivo: MOTIVO }, DUENO)).rejects.toBeInstanceOf(ConflictException);
    expect(escritos.filter((e) => e.tipo === 'insert')).toHaveLength(0);
  });
});

/**
 * D2 — `approve()` no firma un vale que se editó después de que quien firma lo abrió. Candado de TEXTO, como
 * `provisional-vuelve.spec.ts`: el chequeo vive en medio de la transacción de la firma; lo que hay que impedir es que
 * alguien lo saque y la firma vuelva a pasar a ciegas sin que nada se ponga rojo. El comportamiento con base real lo
 * prueba `test-newdb-gx116-vale-editado.js`.
 */
describe('[GX.116] D2: la firma con una versión vieja', () => {
  const soloCodigo = (src: string) => src.split(String.fromCharCode(13)).join('')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const SERVICIO = soloCodigo(readFileSync(join(__dirname, 'expense-proofs.service.ts'), 'utf8'));
  const i = SERVICIO.indexOf('async approve(');
  const fin = SERVICIO.indexOf(String.fromCharCode(10) + '  }', i);
  const APPROVE = SERVICIO.slice(i, fin);

  it('el recorte halló approve() y su cierre (si no, slice devolvería el resto del archivo)', () => {
    expect(i, 'no se halló async approve(').toBeGreaterThanOrEqual(0);
    expect(fin, 'el recorte no halló el cierre de approve()').toBeGreaterThan(i);
  });

  it('cuenta las ediciones bajo el candado de la fila y frena con 409 antes de escribir', () => {
    const chequeo = APPROVE.indexOf('firmaConVersionVieja(dto.ediciones_vistas');
    const candado = APPROVE.indexOf(".forUpdate().first('id')");
    const escritura = APPROVE.indexOf('status: nextStatus, updated_at');
    expect(chequeo).toBeGreaterThan(0);
    expect(candado).toBeGreaterThan(0);
    expect(candado).toBeLessThan(chequeo);
    expect(escritura).toBeGreaterThan(chequeo);
    expect(APPROVE).toContain('throw new ConflictException({ message: MENSAJE_EDITADO_MIENTRAS_LO_VEIAS');
  });
});
