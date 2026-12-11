// `getSignedUrl` habla con el SDK de S3: acá se simula para poder ejercer la REGLA
// (de donde sale la key) sin red ni credenciales. Lo que se prueba es signFiles, no el SDK.
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async (_c: unknown, cmd: { input?: { Key?: string } }) =>
    `https://bucket.example/${cmd?.input?.Key}?firma=si`),
}));

import { ObjectStorageService } from './object-storage.service';

const ENV = { ...process.env };

describe('[NP.STO.1] signFiles: de donde sale la key del bucket', () => {
  let svc: ObjectStorageService;

  beforeEach(() => {
    process.env.S3_ENDPOINT = 'https://r2.example';
    process.env.S3_BUCKET = 'comprobantes';
    process.env.S3_ACCESS_KEY_ID = 'id';
    process.env.S3_SECRET_ACCESS_KEY = 'secreto';
    svc = new ObjectStorageService();
  });
  afterEach(() => { process.env = { ...ENV }; });

  it('⭐ el defecto medido: la key SOLO en `url` (fichas de depósito de cliente) se firma', async () => {
    const key = 'finance/00000000-0000-0000-0000-00000000d01c/customer-deposits/51a3e84c.jpeg';
    const [f] = await svc.signFiles([{ url: key, kind: 'image', role: 'deposito' }]);
    expect(f.url).toMatch(/^https:\/\//);
    expect(f.url).toContain(key);
  });

  it('control: con `public_id` sigue firmando por ahí (los 6,053 de gastos y recepciones)', async () => {
    const [f] = await svc.signFiles([{ public_id: 'finance/t/expense-proofs/a.pdf', url: 'lo-que-sea' }]);
    expect(f.url).toContain('finance/t/expense-proofs/a.pdf');
  });

  it('⛔ `public_id` GANA sobre `url`: el fallback no cambia a quien ya traía key', async () => {
    const [f] = await svc.signFiles([{ public_id: 'la/buena.pdf', url: 'la/otra.pdf' }]);
    expect(f.url).toContain('la/buena.pdf');
    expect(f.url).not.toContain('la/otra.pdf');
  });

  it('⛔ legacy Cloudinary (url http, sin key): NO se toca', async () => {
    const legacy = 'https://res.cloudinary.com/x/image/upload/v1/a.jpg';
    const [f] = await svc.signFiles([{ url: legacy }]);
    expect(f.url).toBe(legacy);
  });

  it('⛔ sin key ninguna: no se inventa URL y NO se degrada en silencio -- queda dicho', async () => {
    const warn = vi.spyOn(svc['logger'], 'warn').mockImplementation(() => undefined);
    const [f] = await svc.signFiles([{ kind: 'image' } as { url?: string; kind: string }]);
    expect(f.url).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 de 1'));
  });

  it('⛔ sin almacén configurado: devuelve la lista con su key y lo DICE (no inventa)', async () => {
    delete process.env.S3_ACCESS_KEY_ID;
    const otro = new ObjectStorageService();
    const warn = vi.spyOn(otro['logger'], 'warn').mockImplementation(() => undefined);
    const [f] = await otro.signFiles([{ url: 'finance/t/customer-deposits/a.jpeg' }]);
    expect(f.url).toBe('finance/t/customer-deposits/a.jpeg');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('NO configurado'));
  });

  it('lista vacía o nula: no llama al SDK ni falla', async () => {
    expect(await svc.signFiles([])).toEqual([]);
    expect(await svc.signFiles(null)).toEqual([]);
  });
});
