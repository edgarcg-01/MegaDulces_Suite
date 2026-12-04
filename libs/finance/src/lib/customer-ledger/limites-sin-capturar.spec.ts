import { FILAS_SQL, LimitesSinCapturarService, RESUMEN_SQL, aFila, aResumen } from './limites-sin-capturar.service';

/** La frescura que el doble de `CustomerLedgerService` devuelve. Se compara por IDENTIDAD. */
const FRESCURA = { status: 'ok', data_as_of: '2026-12-04T10:00:00.000Z', measured: true };

const fakes = (filas: unknown[] = [], resumen: unknown[] = [{}]) => {
  const sqls: string[] = [];
  const trx = {
    raw: async (sql: string) => { sqls.push(sql); return { rows: sqls.length === 1 ? filas : resumen }; },
  };
  const tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) };
  const vistos: unknown[] = [];
  const cartera = {
    fuenteCartera: async (t: unknown) => { vistos.push(t); return 'kdue'; },
    freshness: async (t: unknown, fuente: unknown) => { vistos.push(t, fuente); return FRESCURA; },
  };
  return { svc: new LimitesSinCapturarService(tk as never, cartera as never), sqls, trx, vistos };
};

describe('[GP.A.3.e] LimitesSinCapturarService', () => {
  it('lee por TenantKnexService: el servicio no recibe ninguna otra conexión', () => {
    // ⛔ Dos argumentos, y se nombran: `tk` (la conexión CON tenant) y `cartera` (la frescura). Si
    // alguien le agrega el pool crudo (KNEX_NEW_DB), esto cae — ese pool no lleva `app.tenant_id` y
    // el RLS de kepler_ods devuelve cero filas SIN error.
    // La aserción es sobre la ARIDAD a propósito: es lo único que ve una inyección de más.
    expect(LimitesSinCapturarService.length).toBe(2);
  });

  it('devuelve filas y resumen normalizados', async () => {
    const { svc } = fakes(
      [{ sucursal: '08', cliente: 'C2100', nombre: '  ANARELI  ', plazo_dias: '15', pedidos_30d: '12', ultimo_pedido: '2026-12-02' }],
      [{ clientes: '52', pares: '53', pedidos_frenados: '120', de_contado_excluidos: '64' }]);
    const r = await svc.listar();
    expect(r.filas[0]).toEqual({
      sucursal: '08', cliente: 'C2100', nombre: 'ANARELI', plazo_dias: 15, pedidos_30d: 12, ultimo_pedido: '2026-12-02',
    });
    expect(r.resumen).toEqual({ clientes: 52, pares: 53, pedidos_frenados: 120, de_contado_excluidos: 64 });
  });

  it('⛔ la frescura es la MISMA que la de la bandeja, no una medida propia', async () => {
    const { svc } = fakes();
    const r = await svc.listar();
    // Por identidad, no por forma: si alguien arma acá su propio objeto de frescura, esto cae aunque
    // los campos coincidan. Dos lecturas distintas del mismo ERP se contradicen en cuanto una se atrasa.
    expect(r.freshness).toBe(FRESCURA);
  });

  it('⛔ la frescura se pide por la conexión CON tenant, y con la fuente que esa conexión dijo', async () => {
    const { svc, trx, vistos } = fakes();
    await svc.listar();
    // Las tres cosas que vio el doble: el trx de fuenteCartera, el trx de freshness, y la fuente.
    expect(vistos).toEqual([trx, trx, 'kdue']);
  });
});

describe('[GP.A.3.e] la forma del SQL — lo que NO puede cambiarse sin romper el significado', () => {
  it('las filas exigen plazo > 0 Y límite 0: un contado con cero NO entra', () => {
    expect(FILAS_SQL).toContain("coalesce(u.c15, 0) = 0");
    expect(FILAS_SQL).toContain("coalesce(u.c16, 0) > 0");
  });

  it('ordena por actividad, no por clave ni por nombre', () => {
    expect(FILAS_SQL).toContain('ORDER BY p.pedidos_30d DESC');
  });

  it('usa el MISMO universo que la bandeja: TELEMARK, U-D-40, sin cancelados, 30 días', () => {
    for (const sql of [FILAS_SQL, RESUMEN_SQL]) {
      expect(sql).toContain("m.c27 = 'TELEMARK'");
      expect(sql).toContain("m.c2 = 'U'");
      expect(sql).toContain('m.c4 = 40');
      expect(sql).toContain("coalesce(m.c43, '') <> 'C'");
      expect(sql).toContain('current_date - 30');
    }
  });

  it('excluye la cuenta CONTADO (D-A12) y recorta el relleno de la clave', () => {
    expect(FILAS_SQL).toContain("btrim(m.c10) <> 'CONTADO'");
    expect(FILAS_SQL).toContain('btrim(u.c2) = p.cliente');
  });

  it('el resumen CUENTA a los de contado aparte, para declarar lo que quedó fuera', () => {
    expect(RESUMEN_SQL).toContain('de_contado_excluidos');
    expect(RESUMEN_SQL).toContain('limite = 0 AND plazo = 0');
  });
});

describe('[GP.A.3.e] normalizadores', () => {
  it('un nombre en blanco llega como null, no como cadena vacía', () => {
    expect(aFila({ nombre: '   ' }).nombre).toBeNull();
  });

  it('un numeric de Postgres (string) se vuelve número', () => {
    expect(aFila({ pedidos_30d: '7' }).pedidos_30d).toBe(7);
    expect(aResumen({ clientes: '3' }).clientes).toBe(3);
  });

  it('lo que no es número no se publica como NaN', () => {
    expect(aFila({ pedidos_30d: 'x' }).pedidos_30d).toBe(0);
    expect(aResumen({}).de_contado_excluidos).toBe(0);
  });

  it('una fecha ausente queda null, no «null» como texto', () => {
    expect(aFila({}).ultimo_pedido).toBeNull();
  });
});
