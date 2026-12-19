import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { expandirTier, compactarTier, VERIFICADOR_SNAPSHOT_FORMATO } from '@megadulces/contracts';
import { KDII_CASILLAS_DE_CODIGO } from '@megadulces/platform-core';
import { KpService } from './kp.service';

/**
 * `[VAC.L7]` — El comportamiento de `KpService`, que hasta hoy no se ejecutaba en ninguna prueba.
 *
 * ── Qué prueba y qué NO (límite declarado) ───────────────────────────────────────────────────
 * Corre la LÓGICA del servicio con un doble de Knex que contesta según el SQL que recibe: la
 * elección de plaza, la unidad del código escaneado, la ambigüedad de código y de precio, las
 * guardas del mayoreo y el manejo de errores. NO ejecuta el SQL: lo que toca Postgres se prueba
 * contra la base real (`database/tests/test-newdb-verificador-precio-correcto.js`, `[CV.26]`),
 * porque un doble que reimplementa la consulta se pone verde con la ruta caída. Por eso la
 * regresión del `LPAD` (CV.28) sólo se vigila aquí como TEXTO del SQL enviado y su correctitud
 * real sigue siendo del smoke contra la base.
 */

type Fila = Record<string, unknown>;

/** Una fila de `kdii` con los campos que `COLS_PRECIO` entrega, y valores neutros. */
const kdii = (o: Fila = {}): Fila => ({
  codigo: '00610', clave: '00610', bc1: '7501000000001', bc2: '', bc3: '', bc4: '', bc5: '', bc6: '', bc7: '',
  nombre: 'GEL EGO GRANDE',
  u1: 'PZA', pv1: 85.49, u2: '', pv2: null, f2: null, u3: '', pv3: null, f3: null,
  costo: 60, margen: 40, iva_raw: 16, ieps_raw: 0, sucursal: '03',
  ...o,
});

/** Una fila de etiqueta: hoy `analytics.v_label_prices` (`[VAC.D1]`), la vista viva sobre el ODS. */
const etiqueta = (o: Fila = {}): Fila => ({
  piece_price: 85.49, source: 'kepler', content: '1.350 ML', unit_base: 'PZA',
  wholesale_piece_price: null, wholesale_piece_min_qty: null,
  wholesale_pack_price: null, wholesale_pack_min_qty: null,
  pack_price: null, pack_size: null, product_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  ...o,
});

interface Opciones {
  kdii?: Fila[];
  etiqueta?: Fila[];
  /** Falla TODA consulta con un mensaje que parece de Postgres (para probar que no se filtra). */
  falla?: boolean;
  /** Falla sólo la lectura de la etiqueta: el precio tiene que salir igual. */
  fallaEtiqueta?: boolean;
  /** `[MOS.1]` La lectura aparte de proveedores del lote del snapshot. */
  proveedores?: Fila[];
  /** `[ETQ-PROMO.2]` La lectura del $0.01 en todas las plazas (una fila por código). */
  centavo?: Fila[];
  /** `[VAC.COD.2]` La segunda búsqueda, la de la casilla c102 (sólo corre si la primera no encontró). */
  kdiiC102?: Fila[];
}

const MENSAJE_PG = 'relation "kepler_ods.kdii" does not exist (host 10.20.30.40:5434)';

function dbFalso(o: Opciones = {}) {
  const llamadas: { sql: string; bindings: unknown[] }[] = [];
  const raw = async (sql: string, bindings: unknown[] = []) => {
    llamadas.push({ sql, bindings });
    if (o.falla) throw new Error(MENSAJE_PG);
    if (sql.includes('SET LOCAL')) return { rows: [] };
    // `[ETQ-PROMO.2]` El agregado del $0.01 va ANTES que la lectura de fichas: comparten tabla.
    if (sql.includes('bool_and')) return { rows: o.centavo ?? [] };
    // pgRaw cambia $1 por ?: se reconoce la segunda búsqueda por su WHERE, no por el placeholder.
    if (sql.includes('WHERE btrim(c102::text) =')) return { rows: o.kdiiC102 ?? [] };
    if (sql.includes('FROM kepler_ods.kdii')) return { rows: o.kdii ?? [] };
    if (sql.includes('catalog.suppliers') && !sql.includes('v_label_prices')) {
      return { rows: o.proveedores ?? [] };
    }
    if (sql.includes('v_label_prices')) {
      if (o.fallaEtiqueta) throw new Error(MENSAJE_PG);
      return { rows: o.etiqueta ?? [] };
    }
    return { rows: [] };
  };
  const db = { raw, transaction: async (fn: (trx: { raw: typeof raw }) => unknown) => fn({ raw }) };
  return { db, llamadas };
}

const servicio = (o: Opciones = {}) => {
  const d = dbFalso(o);
  return { svc: new KpService(d.db as never), ...d };
};

describe('[VAC.L7] KpService.getPrecio', () => {
  let logError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('sin código no consulta nada', async () => {
    const { svc, llamadas } = servicio();
    expect(await svc.getPrecio('  --  ')).toEqual({ ok: false, error: 'Sin código' });
    expect(llamadas).toHaveLength(0);
  });

  it('un código que no está contesta "no encontrado" (200 ok:false), que es una respuesta, no un error', async () => {
    const { svc } = servicio({ kdii: [] });
    expect(await svc.getPrecio('99999')).toEqual({ ok: false, code: '99999', error: 'Producto no encontrado' });
  });

  /**
   * `[VAC.L3]` ⛔ Un fallo de la base NO se cuenta al cliente ni se disfraza de "no encontrado".
   *
   * Antes: `200 { ok:false, error: <mensaje de Postgres> }` → fuga hacia un kiosco anónimo, y el
   * frontend lo leía como "no está" sin consultar su respaldo.
   */
  it('⛔ un fallo de la base lanza 503 con código estable y NO filtra el mensaje de Postgres', async () => {
    const { svc } = servicio({ falla: true });
    let cuerpo: unknown;
    try {
      await svc.getPrecio('00610', '03');
      throw new Error('debió lanzar');
    } catch (e) {
      expect(e).toBeInstanceOf(ServiceUnavailableException);
      cuerpo = (e as ServiceUnavailableException).getResponse();
    }
    expect(cuerpo).toEqual({ ok: false, codigo_error: 'error_interno' });
    // La prueba negativa que importa: ni una pista de la infraestructura en lo que sale.
    expect(JSON.stringify(cuerpo)).not.toMatch(/relation|kdii|10\.20\.30\.40|5434/);
    // Y el detalle SÍ quedó donde debe: en el log del servidor.
    expect(logError).toHaveBeenCalledTimes(1);
    expect(String(logError.mock.calls[0][1])).toContain(MENSAJE_PG);
  });

  it('el fallo de la etiqueta no tumba el precio: es un refinamiento, sale sin mayoreo', async () => {
    const { svc } = servicio({ kdii: [kdii()], fallaEtiqueta: true });
    const r: any = await svc.getPrecio('00610', '03');
    expect(r.ok).toBe(true);
    expect(r.precio_con_iva).toBe(85.49);
    expect(r.mayoreo).toEqual([]);
    expect(r.product_id).toBeNull();      // se declara que no se pudo leer, no se inventa
  });

  it('[CV.28] el SQL conserva la guarda de longitud del LPAD y manda el código ENTERO', async () => {
    // Texto del SQL, no su ejecución (ver el límite en la cabecera): `lpad('7506306248861',5,'0')`
    // en Postgres TRUNCA a 75063, así que sin esta condición un EAN-13 casaba con cualquier c1
    // que empezara igual. Que sea correcto contra la base lo prueba el smoke de CV.26.
    const { svc, llamadas } = servicio({ kdii: [] });
    await svc.getPrecio('7506306248861');
    const q = llamadas.find((c) => c.sql.includes('FROM kepler_ods.kdii'))!;
    expect(q.sql).toMatch(/length\(\?\)\s*<=\s*5\s+AND\s+LPAD/);
    expect(q.bindings).toContain('7506306248861');
    expect(q.bindings).not.toContain('75063');
  });

  it('sin precio de venta cargado cae a la fórmula costo x margen x IVA (y lo hace sólo si hay costo)', async () => {
    const { svc } = servicio({ kdii: [kdii({ u1: '', pv1: null, costo: 60, margen: 40 })] });
    const r: any = await svc.getPrecio('00610', '03');
    expect(r.precio_con_iva).toBe(97.44);          // 60 x 1.40 x 1.16
    const sin = servicio({ kdii: [kdii({ u1: '', pv1: null, costo: null })] });
    const r2: any = await sin.svc.getPrecio('00610', '03');
    expect(r2.precio_con_iva).toBeNull();           // sin costo no se inventa un precio
    expect(r2.unidades).toEqual([]);
  });

  describe('unidad del código escaneado [TDA.3]', () => {
    const fila = kdii({
      bc1: '7501000000001', u1: 'PZA', pv1: 85.49,
      bc2: '7501000000012', u2: 'PAQ', pv2: 1010, f2: 12,
    });

    it('cada código dice de qué unidad es', async () => {
      const { svc } = servicio({ kdii: [fila] });
      expect(((await svc.getPrecio('7501000000001', '03')) as any).unidad_escaneada).toBe('PZA');
      expect(((await svc.getPrecio('7501000000012', '03')) as any).unidad_escaneada).toBe('PAQ');
    });

    it('la clave del propio producto no dice unidad: null ("no sé"), nunca "es la base"', async () => {
      const { svc } = servicio({ kdii: [fila] });
      const r: any = await svc.getPrecio('00610', '03');
      expect(r.unidad_escaneada).toBeNull();
      expect(r.unidad_base).toBe('PZA');
    });

    it('las unidades salen base-primero con su factor', async () => {
      const { svc } = servicio({ kdii: [fila] });
      const r: any = await svc.getPrecio('7501000000001', '03');
      expect(r.unidades.map((u: any) => [u.u, u.factor])).toEqual([['PZA', 1], ['PAQ', 12]]);
    });
  });

  /**
   * `[VAC.COD.1]` El decode corregido de ERP_KEPLER §3.y.4 (el de `KDII_CASILLAS_POR_PRESENTACION`) y los
   * códigos de cada presentación. Los casos son filas reales de prod (sucursal 01, 2026-12-02).
   */
  describe('[VAC.COD.1] los códigos de cada presentación', () => {
    // 06001 CHOC SNICKERS /6: pieza 006001 · paquete 06001 · caja C06001, con sus EAN y sin rellenos.
    const snickers = kdii({
      codigo: '06001', clave: '06001', nombre: 'CHOC SNICKERS /6',
      u1: 'PZA', pv1: 18.5, bc1: '006001', bc3: '7506174512248', bc7: '7502271917405',
      u2: 'PAQ', pv2: 105, f2: 6, bc2: '06001', bc4: '7506174512255', bc5: '7502271917412',
      u3: 'CJA', pv3: 2400, f3: 144, bc6: 'C06001',
    });

    it('cada presentación trae sus códigos en el orden de Kepler', async () => {
      const { svc } = servicio({ kdii: [snickers] });
      const r: any = await svc.getPrecio('7506174512248', '01');
      expect(r.unidades.map((u: any) => [u.u, u.codigos])).toEqual([
        ['PZA', ['006001', '7506174512248', '7502271917405']],
        ['PAQ', ['06001', '7506174512255', '7502271917412']],
        ['CJA', ['C06001']],
      ]);
    });

    it('c102 es de la pieza y c96 del paquete (antes: c102 no existía y c96 «no sé»)', async () => {
      const { svc } = servicio({ kdii: [snickers] });
      expect(((await svc.getPrecio('7502271917405', '01')) as any).unidad_escaneada).toBe('PZA');
      expect(((await svc.getPrecio('7502271917412', '01')) as any).unidad_escaneada).toBe('PAQ');
    });

    it('⭐ la igualdad EXACTA gana a la de ceros: 06001 es el paquete, 006001 la pieza', async () => {
      // Antes se comparaba sin ceros desde el principio: «06001» casaba primero con la pieza
      // (006001) y la pantalla daba en grande el precio de la pieza. 235 productos en prod.
      const { svc } = servicio({ kdii: [snickers] });
      expect(((await svc.getPrecio('06001', '01')) as any).unidad_escaneada).toBe('PAQ');
      expect(((await svc.getPrecio('006001', '01')) as any).unidad_escaneada).toBe('PZA');
    });

    it('la tolerancia a ceros se conserva cuando ninguna casilla casa exacto', async () => {
      const { svc } = servicio({ kdii: [kdii({ bc1: '', bc3: '07501000000001' })] });
      expect(((await svc.getPrecio('7501000000001', '03')) as any).unidad_escaneada).toBe('PZA');
    });

    it('⛔ sin los rellenos CB de Kepler: un paquete que sólo tiene rellenos queda sin código', async () => {
      // 33252 MERENGUES FANY / 20: base PAQ sin código real; la caja trae su etiqueta C33252.
      const { svc } = servicio({
        kdii: [kdii({
          codigo: '33252', clave: '33252', u1: 'PAQ', pv1: 28.36, bc1: '', bc3: 'CB1233252', bc7: 'CB1333252',
          u2: 'CJA', pv2: 540, f2: 20, bc2: 'C33252', bc4: 'CB2233252', bc5: 'CB2333252',
        })],
      });
      const r: any = await svc.getPrecio('C33252', '01');
      expect(r.unidades.map((u: any) => [u.u, u.codigos])).toEqual([['PAQ', []], ['CJA', ['C33252']]]);
    });

    it('⛔ [negativa] un CB que termina en OTRA clave no es relleno y se muestra', async () => {
      const { svc } = servicio({ kdii: [kdii({ codigo: '83140', clave: '83140', bc3: 'CB2383139' })] });
      const r: any = await svc.getPrecio('7501000000001', '03');
      expect(r.unidades[0].codigos).toEqual(['7501000000001', 'CB2383139']);
    });

    it('la clave se muestra en la presentación cuya casilla la tiene (89036: el paquete)', async () => {
      const { svc } = servicio({
        kdii: [kdii({
          codigo: '89036', clave: '89036', u1: 'PAQ', pv1: 19.2, bc1: '89036', bc3: '4500000180406',
          u3: 'CJA', pv3: 858.41, f3: 48, bc6: 'C89036',
        })],
      });
      const r: any = await svc.getPrecio('89036', '01');
      expect(r.unidad_escaneada).toBe('PAQ');
      expect(r.unidades.map((u: any) => [u.u, u.codigos])).toEqual([['PAQ', ['89036', '4500000180406']], ['CJA', ['C89036']]]);
    });

    it('cada casilla de la lista compartida tiene su alias y COLS_PRECIO la selecciona', () => {
      const alias = (KpService as any).ALIAS_CASILLA as Record<string, string>;
      const cols = (KpService as any).COLS_PRECIO as string;
      expect(Object.keys(alias).sort()).toEqual([...KDII_CASILLAS_DE_CODIGO].sort());
      for (const [casilla, a] of Object.entries(alias)) {
        expect(cols).toMatch(new RegExp(`TRIM\\(${casilla}::text\\)\\s+AS ${a},`));
      }
    });
  });

  /** `[VAC.COD.2]` La casilla c102 no está en el índice: segunda búsqueda, sólo cuando hace falta. */
  describe('[VAC.COD.2] un código que sólo vive en c102', () => {
    const enC102 = kdii({ codigo: '08090', clave: '08090', bc1: '', bc7: '7501055377213' });
    const deC102 = (llamadas: { sql: string }[]) => llamadas.filter((c) => c.sql.includes('WHERE btrim(c102::text) ='));

    it('⭐ se encuentra con la segunda búsqueda, y dice que es de la pieza', async () => {
      const { svc, llamadas } = servicio({ kdii: [], kdiiC102: [enC102] });
      const r: any = await svc.getPrecio('7501055377213', '01');
      expect(r.ok).toBe(true);
      expect(r.codigo).toBe('08090');
      expect(r.unidad_escaneada).toBe('PZA');
      expect(deC102(llamadas)).toHaveLength(1);
      expect(deC102(llamadas)[0]).toMatchObject({ bindings: ['7501055377213'] });
    });

    it('⛔ [negativa] si la primera búsqueda encuentra, la segunda no corre (el escaneo normal no paga)', async () => {
      const { svc, llamadas } = servicio({ kdii: [kdii()], kdiiC102: [enC102] });
      await svc.getPrecio('7501000000001', '03');
      expect(deC102(llamadas)).toHaveLength(0);
    });

    it('⛔ [negativa] una clave de 5 dígitos no tiene forma de código de barras: no corre', async () => {
      const { svc, llamadas } = servicio({ kdii: [], kdiiC102: [enC102] });
      expect((await svc.getPrecio('99999')).ok).toBe(false);
      expect(deC102(llamadas)).toHaveLength(0);
    });
  });

  describe('ambigüedades que se DECLARAN [TDA.2] [TDA.9]', () => {
    it('un código en dos productos distintos lo declara y lista los candidatos', async () => {
      const { svc } = servicio({
        kdii: [
          kdii({ codigo: '33252', nombre: 'MERENGUES', pv1: 28.36 }),
          kdii({ codigo: '33259', nombre: 'KOKITO ALFAJOR', pv1: 31.83 }),
        ],
      });
      const r: any = await svc.getPrecio('7501000000001');
      expect(r.codigo_ambiguo).toBe(true);
      expect(r.productos_candidatos.map((c: any) => c.codigo)).toEqual(['33252', '33259']);
    });

    it('un solo producto no es ambiguo', async () => {
      const { svc } = servicio({ kdii: [kdii()] });
      const r: any = await svc.getPrecio('00610', '03');
      expect(r.codigo_ambiguo).toBe(false);
      expect(r.productos_candidatos).toEqual([]);
    });

    const plazas = [
      kdii({ sucursal: '03', pv1: 85.49 }),
      kdii({ sucursal: '04', pv1: 88.0 }),
    ];

    it('sin plaza y con precios distintos entre plazas: precio_ambiguo declarado', async () => {
      const { svc } = servicio({ kdii: plazas });
      const r: any = await svc.getPrecio('00610');
      expect(r.precio_ambiguo).toBe(true);
      expect(r.plazas_con_precio_distinto).toBe(2);
    });

    it('con plaza pedida contesta la de esa plaza y no hay ambigüedad', async () => {
      const { svc } = servicio({ kdii: plazas });
      const r: any = await svc.getPrecio('00610', '04');
      expect(r.precio_ambiguo).toBe(false);
      expect(r.sucursal_precio).toBe('04');
      expect(r.precio_con_iva).toBe(88);
    });

    it('si la plaza pedida no tiene el producto lo dice y sigue con la determinista', async () => {
      const { svc } = servicio({ kdii: plazas });
      const r: any = await svc.getPrecio('00610', '05');
      expect(r.ok).toBe(true);
      expect(r.plaza_pedida_sin_dato).toBe(true);
    });

    it('CEDIS (00) va al final: el retail gana cuando no se pidió plaza', async () => {
      // El orden lo impone el SQL (ORDER BY); aquí se comprueba que el servicio respeta el que
      // recibe y que el texto de la consulta lo pide.
      const { svc, llamadas } = servicio({ kdii: [kdii({ sucursal: '03' }), kdii({ sucursal: '00' })] });
      const r: any = await svc.getPrecio('00610');
      expect(r.sucursal_precio).toBe('03');
      expect(llamadas.find((c) => c.sql.includes('FROM kepler_ods.kdii'))!.sql)
        .toMatch(/ORDER BY \(TRIM\(sucursal::text\) = '00'\)/);
    });
  });

  describe('mayoreo: las cuatro guardas [TDA.4]', () => {
    const conEtiqueta = async (o: Fila) => {
      const { svc } = servicio({ kdii: [kdii()], etiqueta: [etiqueta(o)] });
      return (await svc.getPrecio('00610', '03')) as any;
    };

    it('un mayoreo de pieza y uno de paquete salen con su unidad, su ahorro y su equivalencia', async () => {
      const r = await conEtiqueta({
        wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3,
        wholesale_pack_price: 940, wholesale_pack_min_qty: 12,
        pack_price: 1010, pack_size: 12,
      });
      const [pieza, paquete] = r.mayoreo;
      expect(pieza).toMatchObject({
        etiqueta: 'pieza', desde: 3, palabra: 'piezas', precio_con_iva: 79.9, unidad_monto: 'c/u',
        aplica_a: 'base', ahorro_por_unidad: 5.59, ahorro_en_el_minimo: 16.77, realza: true,
      });
      expect(pieza.equivale_a).toBeNull();
      expect(paquete).toMatchObject({
        etiqueta: 'paquete', desde: 12, palabra: 'paquetes', precio_con_iva: 940,
        unidad_monto: 'por paquete', aplica_a: 'paquete',
      });
      // [VAC.H3] 12 paquetes de 12 = 144 piezas, calculado una vez aquí.
      expect(paquete.equivale_a).toBe('144 piezas');
    });

    it('⛔ guarda 2: un umbral "desde 1" no es mayoreo', async () => {
      const r = await conEtiqueta({ wholesale_piece_price: 79.9, wholesale_piece_min_qty: 1 });
      expect(r.mayoreo).toEqual([]);
    });

    it('⛔ guarda: sin umbral real NO se muestra (no se inventa un "desde 3")', async () => {
      const r = await conEtiqueta({ wholesale_piece_price: 79.9, wholesale_piece_min_qty: null });
      expect(r.mayoreo).toEqual([]);
    });

    it('⛔ guarda 3: si no es más barato que el unitario, no es mayoreo', async () => {
      const r = await conEtiqueta({ wholesale_piece_price: 85.49, wholesale_piece_min_qty: 3 });
      expect(r.mayoreo).toEqual([]);
      const r2 = await conEtiqueta({ wholesale_piece_price: 90, wholesale_piece_min_qty: 3 });
      expect(r2.mayoreo).toEqual([]);
    });

    it('⛔ guarda 4: sin precio unitario no hay contra qué comparar', async () => {
      const r = await conEtiqueta({ piece_price: null, wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3 });
      expect(r.mayoreo).toEqual([]);
    });

    it('un descuento menor a 1 % se muestra pero NO se realza como oferta', async () => {
      const r = await conEtiqueta({ wholesale_piece_price: 85.0, wholesale_piece_min_qty: 3 });
      expect(r.mayoreo).toHaveLength(1);
      expect(r.mayoreo[0].realza).toBe(false);
    });

    it('con base PAQ/CJA no hay "pieza suelta" que mayorear', async () => {
      const r = await conEtiqueta({
        unit_base: 'PAQ', wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3,
      });
      expect(r.mayoreo.find((t: any) => t.etiqueta === 'pieza')).toBeUndefined();
    });

    // [VAC.CUB.1] Con base cubeta o bulto la vista ya trae SU escalón (51008: «desde 3 a $234.00»,
    // arbitrado con dinero 172 a 0). Decir «piezas» de una cubeta afirmaría una unidad que no existe.
    it('[VAC.CUB.1] con base CUB/BTO el mayoreo se nombra «cubetas»/«bultos», no «piezas»', async () => {
      const cub = await conEtiqueta({ unit_base: 'CUB', wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3 });
      expect(cub.mayoreo).toHaveLength(1);
      expect(cub.mayoreo[0]).toMatchObject({ etiqueta: 'pieza', desde: 3, palabra: 'cubetas', aplica_a: 'base', unidad_monto: 'c/u' });
      const bto = await conEtiqueta({ unit_base: 'BTO', wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3 });
      expect(bto.mayoreo[0].palabra).toBe('bultos');
    });

    it('[VAC.CUB.1] lo demás no cambia: KG «kg», gramaje / PZA / base vacía «piezas»', async () => {
      const palabra = async (unit_base: string | null) =>
        (await conEtiqueta({ unit_base, wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3 })).mayoreo[0].palabra;
      expect(await palabra('KG')).toBe('kg');
      expect(await palabra('500')).toBe('piezas');
      expect(await palabra('PZA')).toBe('piezas');
      expect(await palabra(null)).toBe('piezas');
    });

    it('el gramaje califica al nombre y viaja con el producto', async () => {
      const r = await conEtiqueta({});
      expect(r.contenido).toBe('1.350 ML');
      expect(r.product_id).toBe('aaaaaaaa-0000-4000-8000-000000000001');
    });
  });

  describe('[VAC.D3] sin corrección manual: el precio es el de Kepler', () => {
    it('una fila de etiqueta marcada «manual» ya NO pisa el precio del ERP', async () => {
      const { svc } = servicio({ kdii: [kdii()], etiqueta: [etiqueta({ source: 'manual', piece_price: 90 })] });
      const sinMarca = (await svc.getPrecio('00610', '03')) as any;
      const ref = servicio({ kdii: [kdii()], etiqueta: [etiqueta()] });
      const conKepler = (await ref.svc.getPrecio('00610', '03')) as any;
      expect(sinMarca.origen_precio).toBe('kepler');
      // El mismo precio que sin la marca: la fila «manual» de $90 no cambia nada.
      expect(sinMarca.precio_con_iva).toBe(conKepler.precio_con_iva);
      expect(sinMarca.precio_con_iva).not.toBe(90);
    });

    it('la lectura de la etiqueta ya no pide la columna source', async () => {
      const { svc, llamadas } = servicio({ kdii: [kdii()], etiqueta: [etiqueta()] });
      await svc.getPrecio('00610', '03');
      const lecturaEtiqueta = llamadas.find((l) => l.sql.includes('v_label_prices'));
      expect(lecturaEtiqueta).toBeDefined();
      expect(lecturaEtiqueta!.sql).not.toMatch(/l\.source/);
    });
  });
});

describe('[VAC.L7] KpService.getPreciosTodos', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('⛔ un fallo de la base lanza 503 con código estable y no devuelve un catálogo "vacío"', async () => {
    const { svc } = servicio({ falla: true });
    await expect(svc.getPreciosTodos('03')).rejects.toBeInstanceOf(ServiceUnavailableException);
    try {
      await svc.getPreciosTodos('03');
    } catch (e) {
      const cuerpo = (e as ServiceUnavailableException).getResponse();
      expect(cuerpo).toEqual({ ok: false, codigo_error: 'error_interno' });
      expect(JSON.stringify(cuerpo)).not.toMatch(/relation|kdii|10\.20\.30\.40/);
    }
  });

  it('arma el snapshot: un renglón por código, sin los que no tienen precio, con códigos y unidad', async () => {
    const { svc } = servicio({
      kdii: [
        kdii({ codigo: '00610', bc1: '7501000000001', bc2: '7501000000012', u2: 'PAQ', pv2: 1010, f2: 12 }),
        kdii({ codigo: '00610' }),                                   // repetido: se ignora
        kdii({ codigo: '00700', u1: '', pv1: null, costo: null }),     // sin precio ni costo: no sirve
      ],
      etiqueta: [],
    });
    const r: any = await svc.getPreciosTodos('03');
    expect(r.total).toBe(1);
    expect(r.sucursal).toBe('03');
    const it0 = r.productos[0];
    expect(it0.c).toBe('00610');
    // Los códigos son los de las casillas, sin repetir ninguno, y la unidad va en paralelo.
    expect(it0.b).toEqual(['7501000000001', '7501000000012']);
    expect(it0.bu).toEqual(['PZA', 'PAQ']);
    expect(it0.u.map((x: any) => x.u)).toEqual(['PZA', 'PAQ']);
  });

  it('[VAC.COD.1] el snapshot lleva las siete casillas, con c96 en el paquete y la clave cuando está en una casilla', async () => {
    // Sin red tiene que contestar lo mismo que en línea: el 89036 tecleado es el paquete, y el
    // código de c102 existe. Los rellenos CB siguen en `b` (la búsqueda en vivo también los encuentra).
    const { svc } = servicio({
      kdii: [kdii({
        codigo: '89036', clave: '89036', u1: 'PAQ', pv1: 19.2, bc1: '89036', bc3: 'CB1289036', bc7: '7501055377213',
        u2: 'CJA', pv2: 858.41, f2: 48, bc2: 'C89036', bc5: '7502271917412',
      })],
      etiqueta: [],
    });
    const it0: any = (await svc.getPreciosTodos('01') as any).productos[0];
    expect(it0.b).toEqual(['89036', 'CB1289036', '7501055377213', 'C89036', '7502271917412']);
    expect(it0.bu).toEqual(['PAQ', 'PAQ', 'PAQ', 'CJA', 'CJA']);
  });

  it('[VAC.L11] el snapshot declara la versión de su formato', async () => {
    const { svc } = servicio({ kdii: [kdii()], etiqueta: [] });
    const r: any = await svc.getPreciosTodos('03');
    expect(r.v).toBe(VERIFICADOR_SNAPSHOT_FORMATO);
    expect(VERIFICADOR_SNAPSHOT_FORMATO).toBeGreaterThanOrEqual(2);
  });

  it('el mayoreo del snapshot es el MISMO tier que el modo en línea y sobrevive a la codificación', async () => {
    const { svc } = servicio({
      kdii: [kdii()],
      etiqueta: [etiqueta({
        sku: '610',
        wholesale_pack_price: 940, wholesale_pack_min_qty: 12, pack_price: 1010, pack_size: 12,
      })],
    });
    const r: any = await svc.getPreciosTodos('03');
    // La consulta indexa la etiqueta por SKU (sin ceros): `sku` es la llave de la unión en memoria.
    const compacto = r.productos[0].m?.[0];
    expect(compacto).toBeDefined();
    const tier = expandirTier(compacto);
    expect(compactarTier(tier)).toEqual(compacto);
    expect(tier.equivale_a).toBe('144 piezas');
  });

  describe('[MOS.1] lo que necesita el buscador del mostrador', () => {
    it('cada presentación lleva cuántas unidades base trae (la caja cuenta desde la pieza)', async () => {
      const { svc } = servicio({
        kdii: [kdii({ u2: 'PAQ', pv2: 126, f2: 40, u3: 'CJA', pv3: 2380, f3: 800 })],
      });
      const r: any = await svc.getPreciosTodos('03');
      expect(r.productos[0].u.map((x: any) => [x.u, x.f])).toEqual([['PZA', 1], ['PAQ', 40], ['CJA', 800]]);
    });

    it('el proveedor viaja como índice en un diccionario, sin repetir el nombre', async () => {
      const { svc } = servicio({
        kdii: [kdii({ codigo: '00610' }), kdii({ codigo: '00611' }), kdii({ codigo: '00612' })],
        proveedores: [
          { sku: '610', proveedor: 'DULCES DE LA ROSA' },
          { sku: '611', proveedor: 'DULCES DE LA ROSA' },
        ],
      });
      const r: any = await svc.getPreciosTodos('03');
      expect(r.pr).toEqual(['DULCES DE LA ROSA']);
      expect(r.productos.map((x: any) => x.pv)).toEqual([0, 0, undefined]);
    });

    it('⛔ sin proveedor en la ficha NO se inventa uno: el campo se omite', async () => {
      const { svc } = servicio({ kdii: [kdii()], proveedores: [] });
      const r: any = await svc.getPreciosTodos('03');
      expect(r.pr).toEqual([]);
      expect('pv' in r.productos[0]).toBe(false);
    });

    it('si falla la lectura del lote el snapshot sale igual, sin mayoreo ni proveedor', async () => {
      const { svc } = servicio({ kdii: [kdii()], fallaEtiqueta: true, proveedores: [{ sku: '610', proveedor: 'X' }] });
      const r: any = await svc.getPreciosTodos('03');
      expect(r.total).toBe(1);
      expect(r.pr).toEqual([]);
    });
  });
});

describe('[MOS.1] KpService.getPrecio publica el proveedor', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('el proveedor sale de la misma fila que el mayoreo', async () => {
    const { svc } = servicio({ kdii: [kdii()], etiqueta: [etiqueta({ proveedor: ' RICOLINO ' })] });
    const r: any = await svc.getPrecio('00610', '03');
    expect(r.proveedor).toBe('RICOLINO');
  });

  it('sin fila de etiqueta el proveedor es null, no una cadena vacía', async () => {
    const { svc } = servicio({ kdii: [kdii()], etiqueta: [] });
    const r: any = await svc.getPrecio('00610', '03');
    expect(r.proveedor).toBeNull();
  });
});

/**
 * `[ETQ-PROMO.2]` El verificador avisa cuando el código es una PROMOCIÓN de Kepler. Hasta hoy mostraba el
 * centavo simbólico ($0.01) como si fuera el precio de un producto. Lógica con base simulada: el SQL del
 * agregado se ejerció aparte contra producción en solo lectura (ver el PR).
 */
describe('[ETQ-PROMO.2] KpService avisa que un código es una promoción', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const promo = (o: Fila = {}) => kdii({ codigo: '09089', nombre: '10 CJS OREO BASE 9 KG = GRATIS 1 CJ MAS', pv1: 0.01, bc1: '', ...o });

  it('⭐ en vivo: el 09089 (= GRATIS, $0.01 en todas las plazas) llega con es_promocion', async () => {
    const { svc } = servicio({ kdii: [promo({ sucursal: '01' }), promo({ sucursal: '02' })], etiqueta: [] });
    const r: any = await svc.getPrecio('09089', '02');
    expect(r.ok).toBe(true);
    expect(r.es_promocion).toBe(true);
  });

  it('⭐ «3X2 EN CAJAS DE POOSH» (sin «= GRATIS») también: $0.01 en TODAS las plazas basta', async () => {
    const f = (s: string) => promo({ codigo: '91041', nombre: '3X2 EN CAJAS DE POOSH', sucursal: s });
    const { svc } = servicio({ kdii: [f('01'), f('02'), f('03')], etiqueta: [] });
    expect(((await svc.getPrecio('91041', '03')) as any).es_promocion).toBe(true);
  });

  it('⛔ [negativa] un producto real NO es promoción', async () => {
    const { svc } = servicio({ kdii: [kdii({ sucursal: '03' })], etiqueta: [etiqueta()] });
    expect(((await svc.getPrecio('00610', '03')) as any).es_promocion).toBe(false);
  });

  it('⛔ [negativa] $0.01 en UNA plaza y precio real en otra NO lo vuelve promoción (si el nombre no lo dice)', async () => {
    const nombre = 'GALLETA X';
    const { svc } = servicio({
      kdii: [kdii({ codigo: '50001', nombre, pv1: 0.01, sucursal: '01' }), kdii({ codigo: '50001', nombre, pv1: 12.5, sucursal: '02' })],
      etiqueta: [etiqueta()],
    });
    expect(((await svc.getPrecio('50001', '02')) as any).es_promocion).toBe(false);
  });

  it('⛔ [negativa] un precio en 0 (producto nuevo sin precio) NO es promoción', async () => {
    const { svc } = servicio({ kdii: [kdii({ codigo: '50002', nombre: 'DULCE NUEVO', pv1: 0, sucursal: '03' })], etiqueta: [etiqueta()] });
    expect(((await svc.getPrecio('50002', '03')) as any).es_promocion).toBe(false);
  });

  it('snapshot: marca pm:1 sólo a las promociones, y OMITE el campo en los productos (no ~9,000 pm:0)', async () => {
    const { svc } = servicio({
      kdii: [promo({ sucursal: '03' }), kdii({ codigo: '00610', sucursal: '03' })],
      centavo: [{ codigo: '09089', centavo_en_todas: true }, { codigo: '00610', centavo_en_todas: false }],
      etiqueta: [],
    });
    const r: any = await svc.getPreciosTodos('03');
    const por = (c: string) => r.productos.find((x: any) => x.c === c);
    expect(por('09089').pm).toBe(1);
    expect('pm' in por('00610')).toBe(false);
    expect(r.v).toBe(VERIFICADOR_SNAPSHOT_FORMATO);
  });

  it('snapshot: una promoción por nombre se marca aunque el agregado no la conozca (no se pudo medir)', async () => {
    const { svc } = servicio({ kdii: [promo({ sucursal: '03' })], centavo: [], etiqueta: [] });
    expect(((await svc.getPreciosTodos('03')) as any).productos[0].pm).toBe(1);
  });

  it('el agregado del $0.01 mira pieza y paquete/caja y exactamente 0.01 sobre TODAS las plazas', async () => {
    const { svc, llamadas } = servicio({ kdii: [promo({ sucursal: '03' })], etiqueta: [] });
    await svc.getPreciosTodos('03');
    const q = llamadas.find((l) => l.sql.includes('bool_and'))?.sql ?? '';
    expect(q).toContain('= 0.01');
    expect(q).toContain('<= 0.01');
    // sin acotar a una plaza: un producto real puede tener un precio de paso en UNA tienda
    expect(q).not.toMatch(/sucursal\s*=/);
  });
});

/**
 * `[VAC.PAQ.1]` (2026-11-25) Sin paquete en Kepler, no hay escalón de «paquete».
 *
 * El `18016` (Cajeta envinada 1 kg) tiene pieza y caja; `kdpv_prod_util` trae escalones de una
 * unidad `PAQ` que el producto no tiene, y el verificador publicaba «desde 3 paquetes, $136.12 c/u».
 * La decisión se toma con las presentaciones de `kdii`, no con la fila de etiqueta: el `95684` tiene
 * un PAQ REAL de factor 1 que la etiqueta no registra como paquete, y no se le quita su mayoreo.
 */
describe('[VAC.PAQ.1] el escalón de paquete sólo si Kepler tiene paquete', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  // La fila de etiqueta del 18016: mayoreo de pieza Y un «paquete» sin paquete registrado.
  const etiqueta18016 = (o: Fila = {}) => etiqueta({
    sku: '610', piece_price: 85.49, unit_base: 'PZA', pack_price: null, pack_size: null,
    wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3,
    wholesale_pack_price: 81.5, wholesale_pack_min_qty: 3,
    ...o,
  });
  const etiquetas = (r: any) => (r.mayoreo as Array<{ etiqueta: string }>).map((t) => t.etiqueta);

  it('pieza y caja en Kepler: se publica el mayoreo de pieza y NO el «paquete»', async () => {
    const { svc } = servicio({ kdii: [kdii({ u3: 'CJA', pv3: 980, f3: 12 })], etiqueta: [etiqueta18016()] });
    expect(etiquetas(await svc.getPrecio('00610', '03'))).toEqual(['pieza']);
  });

  it('con un PAQ real en Kepler (aunque sea de factor 1) el escalón de paquete se queda', async () => {
    const { svc } = servicio({ kdii: [kdii({ u2: 'PAQ', pv2: 80, f2: 1, u3: 'CJA', pv3: 980, f3: 12 })], etiqueta: [etiqueta18016()] });
    expect(etiquetas(await svc.getPrecio('00610', '03'))).toEqual(['pieza', 'paquete']);
  });

  it('con base PAQ el escalón de «paquete» ES el de la base y se queda', async () => {
    const { svc } = servicio({
      kdii: [kdii({ u1: 'PAQ', pv1: 85.49 })],
      etiqueta: [etiqueta18016({ unit_base: 'PAQ', wholesale_piece_price: null, wholesale_piece_min_qty: null })],
    });
    expect(etiquetas(await svc.getPrecio('00610', '03'))).toEqual(['paquete']);
  });

  it('con base CJA (sin PAQ en Kepler) el escalón de «paquete» también es el de la base y se queda', async () => {
    const { svc } = servicio({
      kdii: [kdii({ u1: 'CJA', pv1: 85.49 })],
      etiqueta: [etiqueta18016({ unit_base: 'CJA', wholesale_piece_price: null, wholesale_piece_min_qty: null })],
    });
    expect(etiquetas(await svc.getPrecio('00610', '03'))).toEqual(['paquete']);
  });

  it('el respaldo del kiosco aplica el MISMO filtro que el modo en línea', async () => {
    const sinPaq = servicio({ kdii: [kdii({ u3: 'CJA', pv3: 980, f3: 12 })], etiqueta: [etiqueta18016()] });
    const r1: any = await sinPaq.svc.getPreciosTodos('03');
    expect((r1.productos[0].m ?? []).map((t: any) => expandirTier(t).etiqueta)).toEqual(['pieza']);

    const conPaq = servicio({ kdii: [kdii({ u2: 'PAQ', pv2: 80, f2: 1 })], etiqueta: [etiqueta18016()] });
    const r2: any = await conPaq.svc.getPreciosTodos('03');
    expect((r2.productos[0].m ?? []).map((t: any) => expandirTier(t).etiqueta)).toEqual(['pieza', 'paquete']);
  });
});

/**
 * `[VAC.D1]` (2026-11-25) El mayoreo sale de la vista VIVA sobre el ODS (`analytics.v_label_prices`)
 * y no de la tabla que recalcula un importer sin latido. Lo que Compras corrige en Kepler llega sin
 * intermediario: el 18016 se limpió ese día y la tabla lo reflejó sólo porque el importer corrió.
 */
describe('[VAC.D1] el mayoreo se lee de la vista viva sobre el ODS', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('en línea: lee analytics.v_label_prices de ESA plaza, con la clave tal cual y sin ceros', async () => {
    const { svc, llamadas } = servicio({ kdii: [kdii()], etiqueta: [etiqueta()] });
    await svc.getPrecio('00610', '03');
    const lectura = llamadas.find((l) => l.sql.includes('v_label_prices'));
    expect(lectura).toBeDefined();
    expect(lectura!.sql).toMatch(/FROM analytics\.v_label_prices v/);
    expect(lectura!.sql).not.toMatch(/commercial\.(v_)?product_label_prices/);
    expect(lectura!.bindings).toEqual(expect.arrayContaining(['00610', '610', '03']));
  });

  it('el respaldo del kiosco lee la MISMA vista, por plaza', async () => {
    const { svc, llamadas } = servicio({ kdii: [kdii()], etiqueta: [etiqueta({ sku: '610' })] });
    await svc.getPreciosTodos('03');
    const lectura = llamadas.find((l) => l.sql.includes('v_label_prices'));
    expect(lectura).toBeDefined();
    expect(lectura!.sql).not.toMatch(/commercial\.(v_)?product_label_prices/);
    expect(lectura!.bindings).toEqual(['03']);
  });

  it('un producto sin ficha en el catálogo conserva su mayoreo (la ficha es LEFT JOIN): sólo falta la llave del aviso', async () => {
    const { svc } = servicio({
      kdii: [kdii()],
      etiqueta: [etiqueta({ product_id: null, wholesale_piece_price: 79.9, wholesale_piece_min_qty: 3 })],
    });
    const r: any = await svc.getPrecio('00610', '03');
    expect(r.mayoreo.map((t: any) => t.etiqueta)).toEqual(['pieza']);
    expect(r.product_id).toBeNull();
  });
});
