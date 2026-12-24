import { LoadGuideExpensesService } from './load-guide-expenses.service';

const ID = '11111111-1111-4111-8111-111111111111', GUIA = '22222222-2222-4222-8222-222222222222';

/** `[MCP.83]` Lo que se rechaza antes de subir la foto, y que ninguna foto quede suelta. La escritura real: `load-guide.gastos.it.spec.ts`. */
describe('[MCP.83] registrar un gasto de ruta', () => {
  const foto = (x: object = {}) => ({ buffer: Buffer.from('x'), mimetype: 'image/jpeg', ...x }) as Express.Multer.File;
  const cuerpo = (x: object = {}) => ({ id: ID, guide_id: GUIA, amount: '350.50', concept: 'Gasolina', ...x });

  function montar(o: { guia?: object | null; ya?: object; media?: string[]; insert?: () => void } = {}) {
    const guia = o.guia === undefined ? { rider_user_id: 'v1', status: 'impresa', folio: 'GDC-1' } : o.guia;
    const insertados: object[] = [];
    const trx = Object.assign((t: string) => ({
      where: () => ({ first: async () => (t.endsWith('expenses') ? o.ya : guia) }),
      insert: async (f: object) => { o.insert?.(); insertados.push(f); },
    }), { raw: async () => undefined });
    const fotos = { uploadImage: vi.fn(async () => ({ secure_url: 'https://x/1.jpg', public_id: 'p1' })), deleteImage: vi.fn(async () => undefined) };
    const s = new LoadGuideExpensesService(
      { run: (f: (t: unknown) => unknown) => f(trx) } as never, { requireTenantId: () => 't', get: () => ({ userId: 'v1' }) } as never,
      { reglasLiquidacion: async () => ({ media: o.media ?? ['tarjeta', 'retiros'] }) } as never, fotos as never);
    return { s, fotos, insertados };
  }
  const status = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; } };

  it('guarda el monto en pesos y la foto', async () => {
    const t = montar();
    await t.s.registrar(foto(), cuerpo());
    expect(t.insertados).toEqual([{ tenant_id: 't', id: ID, guide_id: GUIA, amount: 350.5, concept: 'Gasolina', photo_url: 'https://x/1.jpg', photo_public_id: 'p1', created_by: 'v1' }]);
    expect(t.fotos.deleteImage).not.toHaveBeenCalled();
  });

  it('NEGATIVO: datos malos dan 400 y no suben foto', async () => {
    const t = montar();
    for (const x of [{ amount: 0 }, { amount: -5 }, { amount: '1.234' }, { amount: '0x1F' }, { concept: 'ab' }, { concept: 'x'.repeat(121) }, { id: 'no' }, { guide_id: '' }]) {
      expect(await status(t.s.registrar(foto(), cuerpo(x)))).toBe(400);
    }
    expect(await status(t.s.registrar(undefined, cuerpo()))).toBe(400);
    expect(await status(t.s.registrar(foto({ mimetype: 'application/pdf' }), cuerpo()))).toBe(400);
    expect(t.fotos.uploadImage).not.toHaveBeenCalled();
  });

  it('NEGATIVO: guía ajena, sin imprimir, ya liquidada, o caja que no recibe gastos', async () => {
    const con = (guia: object | null, media?: string[]) => status(montar({ guia, media }).s.registrar(foto(), cuerpo()));
    const g = { rider_user_id: 'v1', status: 'impresa', folio: 'GDC-1' };
    expect(await con(null)).toBe(404);
    expect(await con({ ...g, rider_user_id: 'otra' })).toBe(404);
    expect(await con({ ...g, status: 'abierta' })).toBe(409);
    expect(await con({ ...g, status: 'liquidada' })).toBe(409);
    expect(await con(g, ['tarjeta'])).toBe(409);
  });

  it('el reintento no sube otra foto ni duplica; el mismo id en otra guía se rechaza', async () => {
    const t = montar({ ya: { guide_id: GUIA, created_by: 'v1' } });
    await t.s.registrar(foto(), cuerpo());
    expect(t.fotos.uploadImage).not.toHaveBeenCalled();
    expect(t.insertados).toEqual([]);
    expect(await status(montar({ ya: { guide_id: 'otra', created_by: 'v1' } }).s.registrar(foto(), cuerpo()))).toBe(409);
  });

  it('si la base falla después de subir la foto, la foto se borra', async () => {
    const t = montar({ insert: () => { throw new Error('base'); } });
    await expect(t.s.registrar(foto(), cuerpo())).rejects.toThrow('base');
    expect(t.fotos.deleteImage).toHaveBeenCalledWith('p1');
  });
});
