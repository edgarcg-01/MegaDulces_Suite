/**
 * `[CPAG.3]` La vista de complementos sirve lo guardado y lo pone al día: carga sin volver a leer (la regla de Edgar,
 * < 500 ms al cargar), recalcula por detrás lo que tiene más de 10 minutos sin lanzar dos recálculos a la vez, y
 * «Actualizar» recalcula en el momento. La lectura real está probada contra Postgres en `complementos.it.spec.ts`.
 */
import type { FacturaConComplemento, LecturaDeComplementos } from '@megadulces/contracts/finance/complemento-de-pago';
import { ConciliacionService } from './conciliacion.service';
import { leerLecturaDeComplementos } from './complementos.sql';

vi.mock('./complementos.sql', () => ({ leerLecturaDeComplementos: vi.fn(), leerComplementos: vi.fn() }));
const leer = vi.mocked(leerLecturaDeComplementos);

const T = '00000000-0000-0000-0000-00000000d01c';
const fila = (o: Partial<FacturaConComplemento> = {}): FacturaConComplemento => ({
  uuid: 'a1', emisor_rfc: 'AAA010101AA1', emisor_nombre: 'Proveedor A', serie_folio: 'A-1', fecha: '2026-10-20',
  total: 11600, iva: 1600, liga: 'ligada', sucursal: '00', acreedor: 'CA001', documento: 'X-A-20-1 100',
  pagado: 11600, primer_pago: '2026-11-10', ultimo_pago: '2026-11-10',
  estado: 'en_plazo', fuente: null, vence: '2026-12-05', dias_de_atraso: null, ...o,
});
const lectura = (calculado: Date, o: Partial<LecturaDeComplementos> = {}): LecturaDeComplementos => ({
  desde: '2025-12-13', hasta: '2026-12-13', calculado_en: calculado.toISOString(),
  facturas: [fila(), fila({ uuid: 'b1', emisor_rfc: 'BBB010101BB1', estado: 'vencido', primer_pago: '2026-10-01', vence: '2026-11-05', dias_de_atraso: 38 })],
  fuentes: { sat_hasta: '2026-12-12', contpaqi_hasta: '2026-12-12' }, otra_moneda_por_rfc: {}, ...o,
});

/** Una caché en memoria con la forma de TenantCacheService. */
function cacheEnMemoria() {
  const m = new Map<string, unknown>();
  return {
    m,
    getOrSet: vi.fn(async <V>(k: string, _ttl: number, p: () => Promise<V>): Promise<V> => {
      if (m.has(k)) return m.get(k) as V;
      const v = await p();
      m.set(k, v);
      return v;
    }),
    set: vi.fn(async (k: string, _ttl: number, v: unknown) => { m.set(k, v); }),
  };
}
const servicio = (cache?: ReturnType<typeof cacheEnMemoria>) => {
  const tk = { run: (a: unknown, b?: unknown) => (typeof a === 'function' ? (a as (t: unknown) => unknown)({}) : (b as (t: unknown) => unknown)({})) };
  type Deps = ConstructorParameters<typeof ConciliacionService>;
  return new ConciliacionService(...([tk, { requireTenantId: () => T }, undefined, cache] as unknown as Deps));
};
const esperar = () => new Promise((r) => setTimeout(r, 0));

describe('[CPAG.3] la vista de complementos sirve lo guardado', () => {
  const AHORA = new Date('2026-12-13T18:00:00Z');   // 12:00 en México
  beforeEach(() => {
    leer.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AHORA);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('⭐ la primera vez lee y guarda; la segunda NO lee (control: sin caché, lee cada vez)', async () => {
    leer.mockResolvedValue(lectura(AHORA));
    const cache = cacheEnMemoria();
    const s = servicio(cache);
    await s.complementos({});
    const r = await s.complementos({});
    expect(leer).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ calculado_en: AHORA.toISOString(), recalculando: false });
    leer.mockClear();
    const sin = servicio();
    await sin.complementos({});
    await sin.complementos({});
    expect(leer).toHaveBeenCalledTimes(2);
  });

  it('⭐ lo guardado se pone al día de hoy: la que estaba en plazo al leerse ya va vencida', async () => {
    leer.mockResolvedValue(lectura(new Date('2026-12-05T17:00:00Z')));
    const cache = cacheEnMemoria();
    const s = servicio(cache);
    const r = await s.complementos({});
    expect(r.hoy).toBe('2026-12-13');
    expect(r.facturas.find((f) => f.uuid === 'a1')).toMatchObject({ estado: 'vencido', dias_de_atraso: 8 });
  });

  it('⭐ con más de 10 min responde lo guardado y lanza UN recálculo por detrás; al terminar, guarda el nuevo', async () => {
    const cache = cacheEnMemoria();
    cache.m.set('cpag:complementos:v1:ventana', lectura(new Date(AHORA.getTime() - 11 * 60_000)));
    let soltar: (l: LecturaDeComplementos) => void = () => undefined;
    leer.mockImplementation(() => new Promise((r) => { soltar = r; }));
    const s = servicio(cache);
    const r1 = await s.complementos({});
    const r2 = await s.complementos({ emisor_rfc: 'BBB010101BB1' });
    expect(r1.recalculando).toBe(true);
    expect(r2.recalculando).toBe(true);
    expect(leer).toHaveBeenCalledTimes(1);   // dos peticiones, un solo recálculo
    soltar(lectura(AHORA));
    await esperar(); await esperar();
    expect(cache.set).toHaveBeenCalledWith('cpag:complementos:v1:ventana', expect.any(Number), expect.objectContaining({ calculado_en: AHORA.toISOString() }));
    const r3 = await s.complementos({});
    expect(r3.recalculando).toBe(false);
    expect(leer).toHaveBeenCalledTimes(1);
  });

  it('⛔ con menos de 10 min no recalcula (control del umbral: 9 min)', async () => {
    const cache = cacheEnMemoria();
    cache.m.set('cpag:complementos:v1:ventana', lectura(new Date(AHORA.getTime() - 9 * 60_000)));
    const r = await servicio(cache).complementos({});
    expect(r.recalculando).toBe(false);
    expect(leer).not.toHaveBeenCalled();
  });

  it('⭐ «Actualizar» (fresh=1) lee en el momento y guarda, aunque haya algo guardado', async () => {
    const cache = cacheEnMemoria();
    cache.m.set('cpag:complementos:v1:ventana', lectura(new Date(AHORA.getTime() - 60_000)));
    leer.mockResolvedValue(lectura(AHORA));
    const r = await servicio(cache).complementos({ fresh: '1' });
    expect(leer).toHaveBeenCalledTimes(1);
    expect(r.calculado_en).toBe(AHORA.toISOString());
    expect(cache.set).toHaveBeenCalledTimes(1);
  });

  it('⛔ un recálculo que falla no tumba la vista: sigue sirviendo lo guardado y se puede volver a intentar', async () => {
    const cache = cacheEnMemoria();
    cache.m.set('cpag:complementos:v1:ventana', lectura(new Date(AHORA.getTime() - 30 * 60_000)));
    leer.mockRejectedValueOnce(new Error('se cayó la base'));
    const s = servicio(cache);
    expect((await s.complementos({})).recalculando).toBe(true);
    await esperar(); await esperar();
    leer.mockResolvedValue(lectura(AHORA));
    expect((await s.complementos({})).recalculando).toBe(true);   // otro intento, no se quedó trabado
    expect(leer).toHaveBeenCalledTimes(2);
  });

  it('el filtro por RFC sale de lo guardado, y un rango propio se guarda aparte', async () => {
    leer.mockResolvedValue(lectura(AHORA));
    const cache = cacheEnMemoria();
    const s = servicio(cache);
    const r = await s.complementos({ emisor_rfc: 'bbb010101bb1' });
    expect(r.facturas.map((f) => f.uuid)).toEqual(['b1']);
    await s.complementos({ from: '2026-01-01', to: '2026-06-30' });
    expect([...cache.m.keys()].sort()).toEqual(['cpag:complementos:v1:2026-01-01|2026-06-30', 'cpag:complementos:v1:ventana']);
    expect(leer).toHaveBeenCalledTimes(2);
  });
});
