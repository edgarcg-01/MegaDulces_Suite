import knexFactory from 'knex';
import {
  KDII_CASILLAS_DE_CODIGO, KDII_CASILLAS_POR_PRESENTACION, formasEquivalentes, orPorCodigoDeBarras, sqlSkuPorCodigoDeBarras,
} from './codigo-de-barras';

// `[BU.4.2]` La forma del SQL. Que ENCUENTRA se midió contra prod en sólo lectura (2026-11-14,
// system_identifier 7688376744939610156): EAN en c7 → 00066 · sólo en c102 → 08090 · C00066 → 00066 ·
// 7500000000000 → nada · «gomitas» → sin rama (1 ms). Un doble de knex no ejecuta SQL: esto prueba la
// forma y los bindings, no el resultado.
const knex = knexFactory({ client: 'pg' });

describe('sqlSkuPorCodigoDeBarras [BU.4.2]', () => {
  it('un nombre, una clave de 5 dígitos o vacío NO agregan nada', () => {
    for (const t of ['gomitas', 'coca 600', '00066', '', null, undefined]) {
      expect(sqlSkuPorCodigoDeBarras('p.sku', t)).toBeNull();
    }
  });

  it('un EAN busca en el índice GIN y en c102, con el código limpio en ambos', () => {
    const q = sqlSkuPorCodigoDeBarras('p.sku', ' 7501079221165 ')!;
    expect(q.sql).toContain('btrim(p.sku) = ANY(ARRAY(');
    expect(q.sql).toContain('ARRAY[btrim(k.c1), btrim(k.c7), btrim(k.c82), btrim(k.c93), btrim(k.c95), btrim(k.c96), btrim(k.c85)] && ?::text[]');
    expect(q.sql).toContain('btrim(k.c102) = ANY(?::text[])');
    // [BU.4.3] No va UNA forma: van todas las equivalentes (el mismo numero con y sin ceros).
    expect(q.bindings).toEqual([['7501079221165', '07501079221165'], ['7501079221165', '07501079221165']]);
    expect(q.sql.split('?').length - 1).toBe(q.bindings.length);
  });

  it('con sucursal la filtra en las dos ramas', () => {
    const q = sqlSkuPorCodigoDeBarras('v.sku', '7501079221165', '01')!;
    expect(q.bindings).toEqual([['7501079221165', '07501079221165'], '01', ['7501079221165', '07501079221165'], '01']);
    expect(q.sql.split('?').length - 1).toBe(q.bindings.length);
  });

  it('la etiqueta de caja C + clave es la clave (Kepler no la guarda: la arma al imprimir)', () => {
    const q = sqlSkuPorCodigoDeBarras('p.sku', 'c00066')!;
    // La etiqueta de caja NO se normaliza: ahi los ceros son parte de la clave.
    expect(q.bindings).toEqual([['C00066'], ['C00066'], '00066']);
    expect(q.sql.split('?').length - 1).toBe(q.bindings.length);
  });

  it('⛔ una columna que no es identificador se rechaza (no se pega SQL)', () => {
    expect(() => sqlSkuPorCodigoDeBarras('p.sku); drop table x; --', '7501079221165')).toThrow(/columna inválida/);
  });
});

describe('orPorCodigoDeBarras [BU.4.2]', () => {
  it('queda (palabras) OR (código) dentro del grupo, no palabras AND código', () => {
    const sql = knex('catalog.products as p')
      .where((g) => {
        g.where('p.nombre', 'ilike', '%x%');
        orPorCodigoDeBarras(g, 'p.sku', '7501079221165');
      })
      .toSQL().sql;
    expect(sql).toMatch(/where \("p"\."nombre" ilike \? or btrim\(p\.sku\) = ANY/);
  });

  it('con un nombre el grupo queda igual que antes', () => {
    const antes = knex('catalog.products as p').where((g) => { g.where('p.nombre', 'ilike', '%x%'); }).toSQL().sql;
    const despues = knex('catalog.products as p').where((g) => { g.where('p.nombre', 'ilike', '%x%'); orPorCodigoDeBarras(g, 'p.sku', 'gomitas'); }).toSQL().sql;
    expect(despues).toBe(antes);
  });
});

describe('variantes [BU.4.2]', () => {
  it('nombrada: cada ? pasa a :prefijo_n con su valor, y knex la acepta', async () => {
    const { sqlSkuPorCodigoDeBarrasNombrado } = await import('./codigo-de-barras');
    const q = sqlSkuPorCodigoDeBarrasNombrado('pr.sku', 'C00066', 'cb')!;
    expect(q.sql).not.toContain('?');
    expect(q.binds).toEqual({ cb_0: ['C00066'], cb_1: ['C00066'], cb_2: '00066' });
    const sql = knex.raw(`SELECT 1 FROM catalog.products pr WHERE (pr.nombre ILIKE :s OR ${q.sql})`, { s: '%x%', ...q.binds }).toSQL();
    expect(sql.bindings).toEqual(['%x%', ['C00066'], ['C00066'], '00066']);
    expect(sqlSkuPorCodigoDeBarrasNombrado('pr.sku', 'gomitas')).toBeNull();
  });

  it('applySmartSearchConCodigo: con código queda (palabras) OR (código); con nombre, igual que applySmartSearch', async () => {
    const { applySmartSearchConCodigo } = await import('./codigo-de-barras');
    const { applySmartSearch } = await import('../search/smart-search');
    const conCodigo = knex('catalog.products as p').where('p.activo', true);
    applySmartSearchConCodigo(conCodigo, '7501079221165', { columns: ['p.nombre', 'p.sku'], fuzzy: false }, 'p.sku');
    expect(conCodigo.toSQL().sql).toMatch(/where "p"\."activo" = \? and \(\(.*\) or btrim\(p\.sku\) = ANY/);

    const nuevo = knex('catalog.products as p');
    applySmartSearchConCodigo(nuevo, 'gomitas rojas', { columns: ['p.nombre', 'p.sku'], fuzzy: false }, 'p.sku');
    const viejo = knex('catalog.products as p');
    applySmartSearch(viejo, 'gomitas rojas', { columns: ['p.nombre', 'p.sku'], fuzzy: false });
    expect(nuevo.toSQL().sql).toBe(viejo.toSQL().sql);
  });
});

/**
 * `[BU.4.3]` **El cero a la izquierda es relleno, no información.** Kepler guarda unos códigos como
 * UPC-A de 12 dígitos y otros como EAN-13 de 13 con el cero adelante; el lector manda los 12
 * impresos y el cruce era por igualdad exacta, así que los segundos no se encontraban nunca.
 *
 * Medido en prod el 2026-11-30 con el mismo SQL del buscador: `614143434792` devolvía **nada** y
 * `0614143434792` devolvía **87279**. Lo reportó Edgar con dos casos (`05115` y `87279`) y los dos
 * eran del mismo proveedor —prefijo `0614143`, 27 productos—: cargas enteras, no casos sueltos.
 */
describe('formasEquivalentes [BU.4.3]', () => {
  it('⭐ el caso de Edgar: lo impreso y lo guardado son la misma forma', () => {
    expect(formasEquivalentes('614143434792')).toContain('0614143434792');
    expect(formasEquivalentes('0614143434792')).toContain('614143434792');
  });

  it('el código tal cual SIEMPRE está entre sus formas', () => {
    for (const c of ['614143434792', '0614143434792', '025046021499', '12345678']) {
      expect(formasEquivalentes(c)).toContain(c);
    }
  });

  it('⛔ NEGATIVA: la etiqueta de caja NO se normaliza — ahí el cero es parte de la clave', () => {
    expect(formasEquivalentes('C05115')).toEqual(['C05115']);
    expect(formasEquivalentes('C05115')).not.toContain('C5115');
  });

  it('⛔ NEGATIVA: no se inventan formas más largas que un GTIN', () => {
    for (const f of formasEquivalentes('614143434792')) expect(f.length).toBeLessThanOrEqual(14);
  });

  it('⛔ NEGATIVA: dos códigos que NO son el mismo número no comparten ninguna forma', () => {
    const a = new Set(formasEquivalentes('614143434792'));
    const b = formasEquivalentes('614143602276');
    expect(b.filter((x) => a.has(x))).toEqual([]);
  });

  it('un código de puros ceros no se queda sin formas', () => {
    expect(formasEquivalentes('00000000')).toEqual(['00000000']);
  });

  it('sin texto no hay formas', () => {
    expect(formasEquivalentes('')).toEqual([]);
    expect(formasEquivalentes(null)).toEqual([]);
  });
});

/**
 * `[BU.4.3]` Y lo mismo, ya armado como SQL: lo que de verdad decide si el 87279 se encuentra.
 */
describe('sqlSkuPorCodigoDeBarras · ceros a la izquierda [BU.4.3]', () => {
  it('⭐ escaneando los 12 impresos, la consulta busca TAMBIÉN la forma de 13 que Kepler guarda', () => {
    const q = sqlSkuPorCodigoDeBarras('p.sku', '614143434792')!;
    const formas = q.bindings[0] as string[];
    expect(formas).toContain('614143434792');
    expect(formas).toContain('0614143434792');
  });

  it('⛔ NEGATIVA: una clave de 5 dígitos sigue sin entrar acá (eso lo busca el SKU)', () => {
    expect(sqlSkuPorCodigoDeBarras('p.sku', '05115')).toBeNull();
    expect(sqlSkuPorCodigoDeBarras('p.sku', '87279')).toBeNull();
  });
});

describe('sqlSkuPorCodigoDeBarras · número de caja de la recepción [PQ.112.12]', () => {
  it('⭐ el número de la etiqueta busca su caja vigente, tal cual, además de Kepler', () => {
    const q = sqlSkuPorCodigoDeBarras('p.sku', ' 4000004716 ')!;
    expect(q.sql).toContain('commercial.receiving_boxes');
    expect(q.sql).toContain("b.estado = 'vigente'");
    expect(q.bindings[q.bindings.length - 1]).toBe('4000004716');
    expect(q.sql.split('?').length - 1).toBe(q.bindings.length);
  });

  it('con sucursal también filtra la caja por su sucursal', () => {
    const q = sqlSkuPorCodigoDeBarras('p.sku', '4000004716', '00')!;
    expect(q.sql).toContain('btrim(b.sucursal) = ?');
    expect(q.bindings.slice(-2)).toEqual(['4000004716', '00']);
    expect(q.sql.split('?').length - 1).toBe(q.bindings.length);
  });

  it('⛔ NEGATIVA: un EAN, un código de 10 dígitos fuera del rango o la etiqueta C + clave NO tocan las cajas', () => {
    for (const t of ['7506174512248', '2000004716', '5000000000', '4000000000', 'C00066']) {
      expect(sqlSkuPorCodigoDeBarras('p.sku', t)!.sql).not.toContain('receiving_boxes');
    }
  });
});

/**
 * `[VAC.COD.1]` Las casillas por presentación son las MISMAS que la lista plana: si alguien agrega una
 * casilla a una y no a la otra, el buscador encontraría un código cuya presentación nadie sabe decir.
 */
describe('KDII_CASILLAS_POR_PRESENTACION [VAC.COD.1]', () => {
  it('contiene exactamente las casillas de la lista plana, sin repetir ninguna', () => {
    const agrupadas = [...KDII_CASILLAS_POR_PRESENTACION.base, ...KDII_CASILLAS_POR_PRESENTACION.dos, ...KDII_CASILLAS_POR_PRESENTACION.tres];
    expect(new Set(agrupadas).size).toBe(agrupadas.length);
    expect([...agrupadas].sort()).toEqual([...KDII_CASILLAS_DE_CODIGO].sort());
  });

  it('respeta el decode verificado de ERP_KEPLER §3.y.4 (c102 es de la base, c96 de la dos)', () => {
    expect(KDII_CASILLAS_POR_PRESENTACION.base).toContain('c102');
    expect(KDII_CASILLAS_POR_PRESENTACION.dos).toContain('c96');
    expect(KDII_CASILLAS_POR_PRESENTACION.tres).toEqual(['c85']);
  });
});
