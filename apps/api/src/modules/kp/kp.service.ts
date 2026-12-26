import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Knex } from 'knex';
import { KDII_CASILLAS_POR_PRESENTACION, KNEX_NEW_DB, type KdiiCasillaDeCodigo } from '@megadulces/platform-core';
import { esRellenoDeKepler, pareceCodigoDeBarras } from '@megadulces/contracts/http/codigo-de-barras';
import { pgRaw } from './pg-raw.util';
// `[TDA.4]` El tier y su codificación de cable viven en el vocabulario común: los entienden el
// backend que los emite y la pantalla que los consume, en vivo y en el respaldo offline.
import {
  type UnidadPrecioVerificador, type VerificadorPrecioResponse,
  type VerificadorSnapshot, type VerificadorSnapshotItem, VERIFICADOR_SNAPSHOT_FORMATO, compactarTier,
  esCodigoSimbolico,
} from '@megadulces/contracts';
// `[VAC.MAY.1]` El mayoreo, presentación por presentación, de la misma vista que la etiquetera.
import { type FilaPresentacion, mayoreoPorPresentacion } from './mayoreo-por-presentacion';

/** Una unidad de venta con su precio, para el verificador. `[VAC.L1]` Una sola definición: el contrato. */
export type UnidadPrecio = UnidadPrecioVerificador;

// ─────────────────────────────────────────────────────────────────────────────
// Kepler guarda casi todo como texto, incluidos costos y cantidades, y hay
// celdas vacías o con basura. Castear directo revienta con
// «invalid input syntax for type numeric». Estos helpers castean con guarda.
// Se usa la clase POSIX [[:space:]] en vez de \s porque el regex viaja dentro
// de una cadena de JS y el escape se pierde. {0,1} en vez de `?`: equivalente
// en POSIX/Postgres, pero un `?` literal aquí colisiona con el escaneo de
// placeholders de knex.raw() — ver pg-raw.util.ts.
// ─────────────────────────────────────────────────────────────────────────────
const RE_NUM = "'^[[:space:]]*-{0,1}[0-9]+([.][0-9]*){0,1}[[:space:]]*$'";

/** Castea a numeric; NULL si el valor no es un número (para distinguir «no hay dato»). */
const NUMC_NULL = (col: string) =>
  `CASE WHEN ${col}::text ~ ${RE_NUM} THEN ${col}::numeric ELSE NULL END`;

/** Redondeo a 2 decimales, para que no se filtren artefactos de punto flotante. */
const redondea = (n: number) => parseFloat((Number(n) || 0).toFixed(2));

/**
 * `[PDV.AUT.1]` Las tasas `[IVA, IEPS]` de una fila de `kdii`, en porciento: valor absoluto y entero, como las
 * publica la respuesta en vivo desde siempre. UNA definición para el vivo y la copia del equipo: si discreparan, la
 * caja cobraría distinto con red que sin ella.
 */
export function tasasDeFila(r: { iva_raw?: unknown; ieps_raw?: unknown }): [number, number] {
  return [Math.round(Math.abs(Number(r.iva_raw))), Math.round(Math.abs(Number(r.ieps_raw)))];
}


/**
 * `[TDA.2]` Tenant para leer la ficha (`catalog.products`, `catalog.suppliers`), con RLS **FORCE**.
 * `[VAC.D1]` El mayoreo ya no sale de `commercial.product_label_prices` sino de las vistas vivas sobre el
 * ODS (`[VAC.MAY.1]`: `analytics.v_label_presentations`); la ficha sigue necesitando el tenant.
 * Misma constante y mismo default que `StoreService`: estos endpoints son `@Public()`, así que no
 * hay interceptor de tenant del que sacarlo.
 */
const TENANT = process.env.MEGA_DULCES_TENANT_ID || '00000000-0000-0000-0000-00000000d01c';

/**
 * Lo que el lote del snapshot sabe de cada producto además del precio. `[VAC.MAY.1]` Trae las FILAS de
 * presentación y no los escalones: el escalón se arma contra las presentaciones de `kdii` (`unidades`), y
 * eso sólo lo tiene `getPreciosTodos`. Así el respaldo y la consulta en vivo pasan por la misma función.
 */
interface DatosDeLote {
  /** Las filas de `analytics.v_label_presentations`, por `plaza|clave` (la clave TAL CUAL, sin LPAD). */
  presentaciones: Map<string, FilaPresentacion[]>;
  /** El gramaje del nombre (`v_label_prices.content`), por `plaza|clave`. */
  contenido: Map<string, string>;
  /** `[MOS.1]` El proveedor de la ficha, por clave SIN ceros (así guarda `catalog.products.sku`). */
  proveedor: Map<string, string>;
}

/** La llave del lote: la plaza y la clave tal como la guarda Kepler. */
const llaveDeLote = (sucursal: unknown, clave: unknown) => `${String(sucursal ?? '').trim()}|${String(clave ?? '').trim()}`;

/** Una fila de `kdii` con las columnas de `COLS_PRECIO`, tal como la entrega la consulta: sin tipar campo por campo. */
type FilaKdii = Record<string, unknown>;

@Injectable()
export class KpService {
  private readonly logger = new Logger(KpService.name);

  constructor(@Inject(KNEX_NEW_DB) private readonly db: Knex) {}

  /**
   * Arma la lista de unidades con precio, de la base a la mayor, sin repetir.
   * c90/c11 = unidad base, c91/c80 = unidad 2, c92/c83 = unidad 3.
   */
  private armarUnidades(r: any): UnidadPrecio[] {
    const iva  = Math.abs(Number(r.iva_raw))  / 100;
    const ieps = Math.abs(Number(r.ieps_raw)) / 100;
    const div  = (1 + iva) * (1 + ieps);

    const unidades: UnidadPrecio[] = [];
    const agregar = (nom: any, pv: any, factor: any) => {
      const u = String(nom || '').trim().toUpperCase();
      const p = pv != null ? Number(pv) : null;
      if (!u || p === null || p <= 0) return;
      if (unidades.some(x => x.u === u)) return;
      unidades.push({
        u,
        precio_con_iva: redondea(p),
        precio_sin_iva: redondea(p / (div || 1)),
        factor: Number(factor) || 1,
      });
    };

    agregar(r.u1, r.pv1, 1);
    agregar(r.u2, r.pv2, r.f2);
    agregar(r.u3, r.pv3, r.f3);

    // Respaldo por fórmula si Kepler no tiene ningún precio de venta cargado
    if (!unidades.length) {
      const margen = r.margen != null ? Number(r.margen) : null;
      const mf = margen && margen > 0 ? 1 + margen / 100 : 1;
      const conIva = redondea(Number(r.costo) * mf * div);
      if (conIva > 0) agregar(r.u1 || 'PZA', conIva, 1);
    }
    return unidades;
  }

  /**
   * `[VAC.COD.1]` Con qué alias entrega `COLS_PRECIO` cada casilla de código.
   *
   * Las casillas y la presentación a la que pertenece cada una NO se definen acá: salen de
   * `KDII_CASILLAS_POR_PRESENTACION` (platform-core), la misma lista que usa el buscador de producto
   * del servidor (`[BU.4.2]`). Hasta el 2026-12-02 este módulo tenía su propia copia del decode, la de
   * agosto: sin `c102` (la tercera casilla de la pieza) y con `c96` como «código interno sin unidad»,
   * dos meses después de que `ERP_KEPLER.md` §3.y.4 lo corrigiera contra la pantalla de Kepler.
   *
   * El tipo obliga a que cada casilla tenga su alias, y `kp.service.spec.ts` comprueba que
   * `COLS_PRECIO` las seleccione todas.
   */
  private static readonly ALIAS_CASILLA: Readonly<Record<KdiiCasillaDeCodigo, string>> = {
    c7: 'bc1', c82: 'bc2', c93: 'bc3', c95: 'bc4', c96: 'bc5', c85: 'bc6', c102: 'bc7',
  };

  /**
   * `[VAC.COD.1]` Las tres presentaciones de una fila de `kdii`, base primero: el NOMBRE de su unidad
   * (`c11`/`c80`/`c83`) y lo que hay en sus casillas de código, en el orden de Kepler.
   */
  private presentacionesDeFila(r: FilaKdii): { unidad: string; codigos: string[] }[] {
    const norm = (v: unknown): string => String(v == null ? '' : v).trim();
    const de = (casillas: readonly KdiiCasillaDeCodigo[]) =>
      casillas.map((c) => norm(r[KpService.ALIAS_CASILLA[c]])).filter(Boolean);
    return [
      { unidad: norm(r.u1).toUpperCase(), codigos: de(KDII_CASILLAS_POR_PRESENTACION.base) },
      { unidad: norm(r.u2).toUpperCase(), codigos: de(KDII_CASILLAS_POR_PRESENTACION.dos) },
      { unidad: norm(r.u3).toUpperCase(), codigos: de(KDII_CASILLAS_POR_PRESENTACION.tres) },
    ];
  }

  /**
   * `[TDA.3]` — ¿De qué UNIDAD es el código que se escaneó?
   *
   * Kepler no tiene "una columna de código de barras": tiene casillas, y **cada presentación tiene
   * las suyas** (`presentacionesDeFila`, decode de ERP_KEPLER §3.y.4). Si el MISMO código está en dos
   * presentaciones, gana la base, luego la dos y luego la tres — igual que el `SRC_RANK` de
   * `barcode-compute.js`.
   *
   * `[VAC.COD.1]` **Primero se busca igualdad EXACTA en las tres presentaciones, y sólo si ninguna
   * casa se comparan sin ceros a la izquierda.** Antes se comparaba sin ceros desde el principio, y en
   * el `06001` (CHOC SNICKERS /6) la pieza trae `006001` y el paquete `06001`: escanear el del paquete
   * casaba primero con la pieza y la pantalla daba en grande el precio de la pieza. Medido el
   * 2026-12-02 (tiendas 01–08): **235 productos** tienen pieza y paquete con el mismo código salvo
   * ceros. La tolerancia a ceros se conserva para lo que sí ayuda: el escáner y Kepler no siempre
   * coinciden en el relleno.
   *
   * ── Su techo, medido y dicho ────────────────────────────────────────────────
   * **10,771 de 11,506 SKUs (93.6 %) tienen UNA sola unidad registrada**, así que en 9 de cada 10
   * escaneos esto no puede expresar una elección: devuelve la única que hay. No es un defecto de
   * este código — es el catálogo. Por eso la pantalla **no dice nada** cuando hay una sola unidad:
   * un aviso que sale siempre se aprende a ignorar.
   *
   * Devuelve el NOMBRE de la unidad (`PZA`/`PAQ`/`CJA`/`KG`…) o `null` si el código no cayó en
   * ninguna casilla con unidad conocida — y `null` se lee como "no sé", nunca como "es la base".
   */
  private unidadDelCodigo(r: any, code: string): string | null {
    const ps = this.presentacionesDeFila(r);
    const sinCeros = (s: string) => s.replace(/^0+/, '');
    const exacto = (s: string) => s === code;
    const porNucleo = (s: string) => !!sinCeros(code) && sinCeros(s) === sinCeros(code);
    for (const casa of [exacto, porNucleo]) {
      const p = ps.find((x) => x.codigos.some(casa));
      if (p) return p.unidad || null;
    }
    return null; // el SKU mismo, sin estar en ninguna casilla: no dice unidad
  }

  /**
   * `[VAC.COD.1]` A cada presentación con precio, SUS códigos: lo que el mostrador pidió ver
   * («los códigos del producto, de pieza, paquete y caja», 0Sistemas, 2026-12-02).
   *
   * Sin los rellenos `CB…` que Kepler escribe solo (`esRellenoDeKepler`): no están impresos en
   * ningún empaque. Con la clave, si Kepler la puso en una casilla de esa presentación, porque eso
   * dice de qué presentación es la clave. Si dos presentaciones tienen el mismo nombre de unidad, sus
   * códigos se juntan: en pantalla son la misma.
   */
  private conCodigos(r: FilaKdii, unidades: UnidadPrecio[]): UnidadPrecio[] {
    const clave = String(r.clave ?? r.codigo ?? '').trim();
    const porUnidad = new Map<string, string[]>();
    for (const p of this.presentacionesDeFila(r)) {
      if (!p.unidad) continue;
      const lista = porUnidad.get(p.unidad) ?? [];
      for (const c of p.codigos) if (!esRellenoDeKepler(c, clave) && !lista.includes(c)) lista.push(c);
      porUnidad.set(p.unidad, lista);
    }
    return unidades.map((u) => ({ ...u, codigos: porUnidad.get(u.u) ?? [] }));
  }

  /**
   * `[VAC.COD.2]` Las filas cuyo código vive en `c102`, la tercera casilla de la pieza, que no está en
   * el índice GIN del verificador. Se llama sólo cuando la búsqueda por índice no encontró nada (ver
   * `getPrecio`): recorre `kdii`.
   */
  private filasPorC102(code: string): Promise<FilaKdii[]> {
    return this.query<FilaKdii>(`
      SELECT ${KpService.COLS_PRECIO}, TRIM(sucursal::text) AS sucursal
      FROM kepler_ods.kdii
      WHERE btrim(c102::text) = $1
      ORDER BY (TRIM(sucursal::text) = '00'), TRIM(sucursal::text), c1
    `, [code]);
  }

  /**
   * `[VAC.MAY.1]` La clave con ceros a la izquierda hasta 5, como siempre, pero SIN TRUNCAR la que mide
   * más: `LPAD` de Postgres corta a 5 (`lpad('027112', 5, '0')` = `'02711'`, ver `[BUG.1]`), y el `027112`
   * se publicaba como `02711`, otro código, sin mayoreo ni gramaje. Medido el 2026-12-23: las claves de
   * más de 5 caracteres son pocas, pero ninguna salía con su código. La usan `COLS_PRECIO` y
   * `centavoEnTodasLasPlazas`, que tienen que casar.
   */
  private static readonly CODIGO_SQL =
    `CASE WHEN length(TRIM(c1::text)) > 5 THEN TRIM(c1::text) ELSE LPAD(TRIM(c1::text), 5, '0') END`;

  /** Columnas que necesita el verificador, iguales para uno o para todos. */
  private static readonly COLS_PRECIO = `
    ${KpService.CODIGO_SQL} AS codigo,
    -- [VAC.COD.1] La clave TAL CUAL: los rellenos CB de Kepler terminan en ella, no en su LPAD.
    TRIM(c1::text)  AS clave,
    -- [TDA.3] Las casillas de codigo. Que alias es cada casilla lo dice ALIAS_CASILLA, y a que
    -- presentacion pertenece, KDII_CASILLAS_POR_PRESENTACION.
    -- SIN ACENTOS GRAVES aca: esto vive dentro de un template literal y lo cierran.
    TRIM(c7::text)  AS bc1,
    TRIM(c82::text) AS bc2,
    TRIM(c93::text) AS bc3,
    TRIM(c95::text) AS bc4,
    TRIM(c96::text) AS bc5,
    TRIM(c85::text) AS bc6,
    TRIM(c102::text) AS bc7,
    TRIM(c2::text)  AS nombre,
    TRIM(c11::text) AS u1, ${NUMC_NULL('c90')} AS pv1,
    TRIM(c80::text) AS u2, ${NUMC_NULL('c91')} AS pv2, ${NUMC_NULL('c81')} AS f2,
    TRIM(c83::text) AS u3, ${NUMC_NULL('c92')} AS pv3, ${NUMC_NULL('c84')} AS f3,
    ${NUMC_NULL('c77')} AS costo,
    ${NUMC_NULL('c87')} AS margen,
    ${NUMC_NULL('c18')} AS iva_raw,
    ${NUMC_NULL('c19')} AS ieps_raw`;

  /**
   * `[TDA.4]` — El mayoreo de TODO el catálogo, en una sola lectura.
   *
   * El snapshot offline lo bajan los kioscos una vez cada 12 h: pedir la etiqueta producto por
   * producto serían ~9,000 viajes. Se leen las vistas enteras de la plaza y se indexan.
   *
   * El snapshot lleva **el mismo objeto** que la respuesta en vivo, no una forma comprimida. La
   * tentación era mandar sólo `{desde, precio}` y que el kiosco derivara el ahorro y el realce —
   * pero eso pondría la regla del 1 % en DOS lugares, y el modo offline terminaría contestando
   * distinto que el modo en línea el día que una de las dos copias cambie. Es exactamente el
   * defecto que `[TDA.3]` acaba de arreglar con la unidad escaneada. `[VAC.MAY.1]` Por eso esto trae
   * las FILAS y el escalón lo arma `mayoreoPorPresentacion`, la misma función de la consulta en vivo.
   */
  private async mayoreoDeTodos(sucursal: string | null): Promise<DatosDeLote> {
    const lote: DatosDeLote = { presentaciones: new Map(), contenido: new Map(), proveedor: new Map() };
    // `[NORM.3]` El snapshot se arma **por sucursal** (cada kiosco baja el de su plaza) y estas lecturas
    // van filtradas por ella. Sin plaza se leen TODAS y la llave lleva la plaza: así cada producto toma
    // el mayoreo de la MISMA fila de `kdii` de la que sale su precio.
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;
    try {
      await this.db.transaction(async (trx) => {
        await trx.raw(`SET LOCAL app.tenant_id = '${TENANT}'`);
        // `[VAC.MAY.1]` (2026-12-23) El mayoreo sale de `analytics.v_label_presentations`, la vista de la
        // etiquetera: una fila por presentación con su tramo del nivel de mostrador y su veredicto. Antes
        // salía de `v_label_prices` (dos columnas, niveles aplastados, sin caja ni veredicto).
        const pres = await trx.raw(
          `SELECT p.sucursal, p.sku, p.unidad, p.mayoreo_precio, p.mayoreo_desde, p.mayoreo_veredicto
             FROM analytics.v_label_presentations p
            WHERE p.mayoreo_precio IS NOT NULL${suc ? ' AND p.sucursal = ?' : ''}`,
          suc ? [suc] : [],
        );
        for (const r of pres.rows || []) {
          const k = llaveDeLote(r.sucursal, r.sku);
          const lista = lote.presentaciones.get(k);
          if (lista) lista.push(r); else lote.presentaciones.set(k, [r]);
        }

        // El gramaje del nombre: lo publica `v_label_prices` (`content`), igual que antes.
        const cont = await trx.raw(
          `SELECT v.sucursal, v.sku, v.content
             FROM analytics.v_label_prices v
            WHERE v.content IS NOT NULL${suc ? ' AND v.sucursal = ?' : ''}`,
          suc ? [suc] : [],
        );
        for (const r of cont.rows || []) lote.contenido.set(llaveDeLote(r.sucursal, r.sku), String(r.content));

        // `[MOS.1]` El proveedor de la ficha, para que el mostrador busque por proveedor. Lectura
        // APARTE: un producto sin mayoreo también tiene proveedor. Es el mismo que ve Compras en su Catálogo.
        const prov = await trx.raw(
          `SELECT btrim(p.sku) AS sku, btrim(s.name) AS proveedor
             FROM catalog.products p
             JOIN catalog.suppliers s ON s.id = p.supplier_id
            WHERE p.tenant_id = ? AND p.deleted_at IS NULL
              AND btrim(coalesce(p.sku,'')) <> '' AND btrim(coalesce(s.name,'')) <> ''`,
          [TENANT],
        );
        for (const r of prov.rows || []) lote.proveedor.set(String(r.sku), String(r.proveedor));
      });
    } catch (e: any) {
      // Sin mayoreo el snapshot sigue sirviendo para lo que servía: el precio unitario. Se
      // degrada, no se cae.
      this.logger.warn(`mayoreoDeTodos: no se pudo leer, el snapshot va sin mayoreo — ${e.message}`);
    }
    return lote;
  }

  /**
   * `[TDA.4]` — Lo que la etiqueta del anaquel sabe de este producto y el mostrador no leía.
   *
   * Devuelve **las filas de mayoreo de cada presentación**, el gramaje, la llave del aviso y el
   * proveedor, en una sola transacción. `[VAC.MAY.1]` Las filas salen de `analytics.v_label_presentations`
   * (la vista de la etiquetera) y el escalón lo arma `mayoreoPorPresentacion` contra las presentaciones
   * de `kdii`, la misma función que el respaldo sin red.
   *
   * `[VAC.D3]` Ya NO devuelve una corrección manual del precio (firmado por 0Sistemas el
   * 2026-11-19). Era la rama `source = 'manual'`, que pisaba el precio de Kepler; la etiquetera ya
   * no la imprimía, así que el mostrador podía decir «es el mismo que sale en la etiqueta» de un
   * precio que la etiqueta no traía. Medido ese día en prod: **0 de 80,036** filas de
   * `commercial.product_label_prices` eran manuales. Una sola verdad: el precio sale del ERP.
   *
   * ── Por qué el mayoreo importa acá ──────────────────────────────────────────
   * Medido en prod el 2026-09-09: **8,481 de 9,020 productos (94 %) tienen mayoreo real**
   * (7,538 por paquete, 1,563 por pieza). No es un extra para un rincón — es el caso normal, y
   * el mostrador es donde se cierra la venta. El descuento mediano es **7.41 %** (p90 9.41 %).
   *
   * ── Las reglas se HEREDAN de la etiquetera, no se reinventan ────────────────
   * Cada una salió de un defecto real en producción, así que se copian tal cual:
   *  · **`min_qty > 1` o no es mayoreo.** Un tier "desde 1" es el precio normal con otro nombre.
   *  · **Sin umbral real NO se muestra.** Textual de `label.component`: *"un mayoreo cuya
   *    condición de cantidad no se conoce fabrica una discusión en el mostrador"*. Antes la
   *    etiqueta ponía "desde 3" por default y mentía. Medido: **17 productos** tienen precio de
   *    mayoreo de paquete sin umbral — a esos no se les muestra el mayoreo, y punto.
   *  · **El precio de mayoreo tiene que ser MENOR** que el unitario, o no es un mayoreo.
   *  · **Realce sólo con descuento ≥ 1 %** (`MAYOREO_MIN_DESC`). Medido: **98 productos** tienen
   *    menos de 1 % y pintarlos como oferta sería una señal falsa sobre un precio igual.
   *  · `[VAC.MAY.1]` **El nivel de mostrador y el veredicto de la etiquetera** (`[ETQ.NIV.1]`): el tramo
   *    de un nivel de cliente o uno incoherente con su propio precio de lista no se publica.
   *
   * ── Por qué acá y no vía `/store/labels/resolve` ────────────────────────────
   * Ese endpoint ya devuelve todo esto, pero exige **sesión + `STORE_LABELS_VER`**, y este
   * kiosco es `@Public()` a propósito: *"el kiosco no tiene con quién autenticarse"*. Se lee la
   * tabla directo. No cambia la clase de
   * exposición: sigue publicando **precios de venta**, nunca costo ni margen.
   *
   * `SET LOCAL app.tenant_id` en la MISMA tx: la tabla tiene RLS **FORCE** y sin contexto la
   * lectura vuelve **vacía en silencio** si el rol es `app_runtime`.
   *
   * Ante cualquier problema devuelve todo en `null`: es un refinamiento del precio, no el precio.
   */
  private async datosDeEtiqueta(clave: string, sucursal: string | null): Promise<{
    /** `[VAC.MAY.1]` Las filas de `analytics.v_label_presentations` del producto en la plaza. */
    presentaciones: FilaPresentacion[];
    contenido: string | null;
    /**
     * `[TDA.8]` La llave con la que viaja el aviso `label_prices_changed`.
     *
     * El evento se identifica por `product_id` (el contrato lo dice: *"es la llave que la pantalla
     * ya tiene por ítem"*) — y eso era cierto de la etiquetera, que trabaja sobre una cola de
     * productos resueltos. El mostrador NO la tenía: resuelve por código de barras y publicaba
     * `codigo`, `nombre`, `unidades`, `mayoreo`. Sin esto la pantalla recibe el aviso y **no puede
     * saber si le habla a ella**.
     */
    product_id: string | null;
    /** `[MOS.1]` El proveedor de la ficha (`catalog.suppliers`), el mismo que ve Compras. */
    proveedor: string | null;
  }> {
    const vacio = { presentaciones: [] as FilaPresentacion[], contenido: null, product_id: null, proveedor: null };
    // `[NORM.3]` La plaza de la que salió el precio: el mayoreo se pide para ESA tienda (1,164 grupos
    // de mayoreo de paquete, 6.3 %, tienen precio distinto entre plazas). `getPrecio` siempre la tiene:
    // es la de la fila de `kdii` elegida.
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;
    // `[VAC.MAY.1]` La clave TAL CUAL (`kdii.c1`), no su LPAD: las vistas la guardan así, y Kepler tiene
    // claves que sólo difieren en ceros (`01000`/`1000`, `027112`/`27112`: dos productos). La ficha de
    // `catalog.products` la guarda sin ceros.
    const k = String(clave).trim();
    const claveSinCeros = k.replace(/^0+/, '') || k;
    if (!k || !suc) return vacio;
    try {
      return await this.db.transaction(async (trx) => {
        await trx.raw(`SET LOCAL app.tenant_id = '${TENANT}'`);
        const { rows } = await trx.raw(
          // `[VAC.D1]` La vista VIVA sobre el ODS, que la etiquetera ya lee desde `[ETQ-ODS.1]`. De ella
          // sólo sale ya el gramaje del nombre; la ficha (`catalog.products`) va con LEFT JOIN: da la
          // llave del aviso y el proveedor.
          `SELECT v.content,
                  -- [TDA.8] La llave del aviso en vivo.
                  p.id AS product_id,
                  -- [MOS.1] El proveedor de la ficha: el mismo que ve Compras en su Catalogo.
                  s.name AS proveedor
             FROM analytics.v_label_prices v
             LEFT JOIN catalog.products p
               ON p.tenant_id = ? AND p.deleted_at IS NULL AND btrim(p.sku) = ?
             LEFT JOIN catalog.suppliers s ON s.id = p.supplier_id
            WHERE v.sku = ? AND v.sucursal = ?
            LIMIT 1`,
          [TENANT, claveSinCeros, k, suc],
        );
        // `[VAC.MAY.1]` Las presentaciones del producto en la plaza, con su tramo de mostrador y su
        // veredicto. Sirve el índice `ix_kdpv_prod_util_suc_sku_btrim` (mig 20261223102737): sin él,
        // cada escaneo barría la escalera (245–315 ms medidos).
        const pres = await trx.raw(
          `SELECT p.unidad, p.mayoreo_precio, p.mayoreo_desde, p.mayoreo_veredicto
             FROM analytics.v_label_presentations p
            WHERE p.sucursal = ? AND p.sku = ?`,
          [suc, k],
        );
        const r = rows?.[0];
        return {
          presentaciones: (pres.rows || []) as FilaPresentacion[],
          contenido: r?.content ? String(r.content) : null,
          product_id: r?.product_id ?? null,
          proveedor: r?.proveedor ? String(r.proveedor).trim() || null : null,
        };
      });
    } catch (e: any) {
      this.logger.warn(`datosDeEtiqueta(${k}) no se pudo leer: ${e.message}`);
      return vacio;
    }
  }

  /**
   * Un producto por clave interna o por código de barras.
   *
   * ── `[TDA.2]` Por qué ahora pide sucursal y por qué antes daba un número inestable ──────
   * `kdii` trae UNA FILA POR SUCURSAL. La consulta vieja hacía `ORDER BY c1 LIMIT 1` sin filtrar,
   * así que se quedaba con la primera fila que Postgres devolviera — en orden **arbitrario**. El
   * precio del mostrador podía cambiar solo cada vez que una sucursal se re-sincronizaba, y podía
   * ser el de **CEDIS** (`sucursal='00'`), que es justamente la fila que la etiquetera excluye a
   * propósito.
   *
   * **Medido en prod el 2026-09-09: 712 de 9,348 códigos (7.6 %) tienen más de un precio base
   * entre plazas.** El comentario que estaba acá decía 385 — la cifra había envejecido, y el
   * defecto afectaba a casi el doble de productos de lo que el propio código declaraba.
   *
   * Ahora: con `sucursal` contesta la de esa plaza. Sin ella, elige **determinista** (retail antes
   * que CEDIS, luego la sucursal más baja) y **DECLARA** `precio_ambiguo` cuando las plazas no
   * coinciden. Declararlo es el punto: un número inestable presentado como único es peor que un
   * número acompañado de "esto varía entre plazas".
   */
  async getPrecio(q: string, sucursal?: string): Promise<VerificadorPrecioResponse> {
    // Sólo alfanumérico: los códigos y los EAN lo son. Además va parametrizado.
    const code = String(q || '').replace(/[^0-9A-Za-z]/g, '');
    if (!code) return { ok: false, error: 'Sin código' };
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;

    try {
      // Se traen TODAS las filas del código (una por sucursal: son pocas) en vez de `LIMIT 1`.
      // Es lo que permite a la vez elegir la plaza pedida y saber si las demás discrepan.
      // `[BUG.1]` `LPAD(x, 5, '0')` en Postgres no sólo rellena — si `x` mide MÁS de 5
      // caracteres lo TRUNCA a los primeros 5 (verificado: `lpad('7501234567890',5,'0')`
      // devuelve `'75012'`, no un error ni el string completo). La comparación de abajo
      // comparaba `LPAD(c1,5,'0') = LPAD($1,5,'0')` SIN condición de longitud, así que un
      // código de barras EAN-13 completo se truncaba a sus primeros 5 dígitos antes de
      // comparar — cualquier `c1` cuyos primeros 5 dígitos coincidieran con los del barcode
      // escaneado daba un MATCH FALSO (reportado en campo: "sólo lee los primeros 5 dígitos
      // y da información errónea"). El propósito real de esta rama es equiparar un código
      // INTERNO corto tecleado sin ceros a la izquierda (ej. "123") contra `c1` almacenado
      // como "00123" — nunca debe activarse para un barcode (8-13 dígitos), así que se
      // condiciona a que el código escaneado mida 5 caracteres o menos.
      //
      // `[VAC.P1]` Las 7 columnas van como UN arreglo con `@>` y no como 7 `OR`: así las sirve el
      // índice GIN `ix_kdii_codigos_verificador`, y la clave corta el `ix_kdii_clave_lpad5`
      // (mig 20261107115424). Con los `OR` cada escaneo barría las 86,132 filas de `kdii`
      // (62–66 ms medidos en prod el 2026-11-07); con el índice, <1 ms. Mismas filas: 428 códigos
      // comparados contra la WHERE vieja, 0 diferencias. ⛔ Las expresiones son las del índice
      // al carácter: si cambian acá, cambian en la migración, o vuelve el barrido en silencio.
      const rows = await this.query<any>(`
        SELECT ${KpService.COLS_PRECIO}, TRIM(sucursal::text) AS sucursal
        FROM kepler_ods.kdii
        WHERE ARRAY[btrim(c1::text), btrim(c7::text), btrim(c82::text), btrim(c93::text),
                    btrim(c95::text), btrim(c96::text), btrim(c85::text)] @> ARRAY[$1::text]
           OR (length($1) <= 5 AND LPAD(btrim(c1::text), 5, '0') = LPAD($1, 5, '0'))
        ORDER BY (TRIM(sucursal::text) = '00'), TRIM(sucursal::text), c1
      `, [code]);

      // `[VAC.COD.2]` La séptima casilla, `c102` (la tercera de la pieza), no está en el índice GIN
      // de arriba, así que un código que sólo vive ahí salía «PRODUCTO NO ENCONTRADO». Medido el
      // 2026-12-02 (tiendas 01–08): **71 productos** tienen un código de barras sólo en `c102`.
      // Se busca SÓLO cuando lo de arriba no encontró nada y el código tiene forma de código de barras:
      // el escaneo normal no paga nada, y el que iba a fallar paga un recorrido de `kdii` (~75 ms sin
      // sucursal, medido en `[BU.4.2]`). Es la misma rama aparte que hace el buscador de producto del
      // servidor (`sqlClavesDeCodigoDeBarras`); aquí no se usa esa función porque el verificador
      // necesita la fila completa, no la clave.
      if (!rows.length && pareceCodigoDeBarras(code)) rows.push(...(await this.filasPorC102(code)));

      if (!rows.length) return { ok: false, code, error: 'Producto no encontrado' };

      // La fila de la plaza pedida; si esa plaza no tiene el producto, se dice y se sigue con la
      // determinista — un "no encontrado" sería falso (el producto existe, no en esa sucursal).
      const deLaPlaza = suc ? rows.find((x: any) => x.sucursal === suc) : null;
      const r = deLaPlaza || rows[0];
      const plazaPedidaSinDato = !!suc && !deLaPlaza;

      // `[VAC.COD.1]` Cada presentación viaja con sus códigos, de la MISMA fila que su precio.
      const unidades = this.conCodigos(r, this.armarUnidades(r));
      const base = unidades[0] || null;

      // `[TDA.3]` De qué unidad es el código que se escaneó. Se resuelve contra ESTA fila —la misma
      // de la que sale el precio— y no contra `catalog.product_barcodes`: así la unidad y el precio
      // no pueden quedar en desacuerdo. La tabla canónica es otra copia y puede ir un tick atrás.
      //
      // `unidades` NO se reordena: sus `factor` significan "cuántas unidades base entran acá", así
      // que poner otra primero volvería falsa la leyenda de las demás ("1 CJA" para una pieza). La
      // pantalla decide a cuál le da el número grande; el arreglo sigue siendo base-primero.
      const uEscaneada = this.unidadDelCodigo(r, code);

      // `[TDA.9]` ⭐ ¿El código cayó en MÁS DE UN PRODUCTO?
      //
      // Encontrado el 2026-09-14 revisando `7503008008816`: ese código está en el `c7` (la casilla
      // primaria) de `33252 MERENGUES FANY/20` **y** en el `c93` (la secundaria) de
      // `33259 KOKITO ALFAJOR 227G`. Son dos productos distintos, a $28.36 y $31.83.
      //
      // Hasta hoy esto no se veía: `rows[0]` elegía uno —el de `c1` menor, o sea MERENGUES— y la
      // pantalla lo mostraba con total confianza. Y el caso real es el peor posible: MERENGUES
      // tiene **0 de existencia y no se vende desde 2026-01-15**, mientras KOKITO tiene **284
      // unidades en 4 almacenes y venta al 2026-09-11**. O sea el cajero escanea el producto vivo
      // y la pantalla le contesta con el muerto, al precio del muerto.
      //
      // ⚠️ `precio_ambiguo` NO cubría esto: compara precios ENTRE PLAZAS del mismo producto, no
      // entre productos distintos. Dos ambigüedades diferentes con nombres parecidos.
      //
      // Medido en prod: **185 códigos colisionan** sobre 373 filas y 293 SKUs, con **$13,126,691
      // de venta a 90 días**. No se arregla acá —hay que corregir el catálogo— pero se DECLARA:
      // el mostrador deja de afirmar un producto cuando el código apunta a dos.
      const skusDistintos = Array.from(new Set(
        rows.map((x: any) => String(x.codigo ?? '').trim()).filter(Boolean),
      ));
      const codigoAmbiguo = skusDistintos.length > 1;
      const candidatos = codigoAmbiguo
        ? Array.from(new Map(rows.map((x: any) => [String(x.codigo).trim(), {
            codigo: String(x.codigo).trim(),
            nombre: String(x.nombre ?? '').trim(),
            precio_con_iva: x.pv1 != null ? redondea(Number(x.pv1)) : null,
          }])).values())
        : [];

      // ¿Las plazas discrepan en el precio base? Sólo importa cuando NO se pidió una: con plaza
      // la respuesta es la de esa plaza y no hay ambigüedad que declarar.
      const distintos = new Set(
        rows.map((x: any) => (x.pv1 != null ? Number(x.pv1) : null)).filter((p: number | null) => p != null && p > 0),
      );
      const ambiguo = !suc && distintos.size > 1;

      // `[ETQ-PROMO.2]` ¿Es una promoción/ajuste de Kepler y no un producto? Se decide con las filas de
      // ESTE código en todas las plazas donde existe (ya vienen en `rows`): $0.01 exacto en pieza y
      // paquete/caja en todas, o «= GRATIS» en el nombre. Mismo criterio que la etiquetera.
      const esCentavo = (v: unknown): boolean => v != null && Math.abs(Number(v) - 0.01) < 0.0005;
      type FilaCentavo = { codigo?: unknown; pv1?: unknown; pv2?: unknown };
      const filasDelCodigo = (rows as FilaCentavo[]).filter((x) => String(x.codigo ?? '').trim() === String(r.codigo ?? '').trim());
      const centavoEnTodas = filasDelCodigo.length > 0
        && filasDelCodigo.every((x) => esCentavo(x.pv1) && (x.pv2 == null || Number(x.pv2) <= 0.01));
      const esPromocion = esCodigoSimbolico(r.nombre, centavoEnTodas);

      // `[TDA.4]` Una sola lectura trae los tiers de mayoreo, el gramaje y la llave del aviso.
      // `[NORM.3]` `r` es la fila de la plaza elegida (la pedida, o la determinista). El mayoreo se
      // pide para esa MISMA plaza: si se pidieran por caminos distintos, el precio unitario y su
      // mayoreo podrían salir de dos tiendas diferentes.
      // `[VAC.D3]` El precio es SIEMPRE el de Kepler: ya no hay corrección manual que lo pise.
      // `[VAC.MAY.1]` Con la clave TAL CUAL: `r.codigo` va rellenado a 5 y no es la llave de las vistas.
      const etiqueta = await this.datosDeEtiqueta(String(r.clave ?? r.codigo), r.sucursal || null);
      // `[VAC.MAY.1]` Los escalones, presentación por presentación, con la misma función que el respaldo.
      const { mayoreo, mayoreo_otras } = mayoreoPorPresentacion(unidades, etiqueta.presentaciones);

      return {
        ok: true,
        codigo: r.codigo,
        nombre: r.nombre || '',
        unidad: base ? base.u : (r.u1 || ''),
        precio_con_iva: base ? base.precio_con_iva : null,
        precio_sin_iva: base ? base.precio_sin_iva : null,
        unidades,
        // `[TDA.3]` La unidad del código escaneado, y la base (que es a la que se refieren los
        // `factor`). `null` = el código no cayó en un slot con unidad conocida (el SKU mismo, o
        // `c96`, que trae códigos internos) — se lee "no sé", nunca "es la base".
        unidad_escaneada: uEscaneada && unidades.some((x) => x.u === uEscaneada) ? uEscaneada : null,
        unidad_base: base ? base.u : null,
        // `[TDA.4]` Los escalones de mayoreo y el gramaje. Es lo que la etiqueta del anaquel ya
        // decía y el mostrador callaba: el 94 % de los productos tiene mayoreo real, así que
        // omitirlo no era una simplificación, era esconder el argumento de venta.
        // Llega vacío cuando no hay tier con umbral REAL — nunca con un umbral inventado.
        // `[VAC.PAQ.1]` Ni con un paquete que el producto no tiene en Kepler: sólo se recorren sus
        // presentaciones de `kdii`.
        mayoreo,
        // `[VAC.MAY.1]` Caja, bulto, kg, cubeta: campo aparte, para que quien lee `mayoreo` lea lo mismo.
        mayoreo_otras,
        contenido: etiqueta.contenido,
        // `[TDA.8]` La llave del aviso en vivo (`label_prices_changed` viaja por product_id).
        // Puede llegar `null`: si el código no casó una fila de etiqueta, la pantalla NO puede
        // saber si un aviso le habla a ella — y eso se declara, no se asume que no cambió.
        product_id: etiqueta.product_id,
        // `[PDV.AUT.1]` La misma función que pone las tasas en la copia del equipo (formato 6).
        iva_pct:  tasasDeFila(r)[0],
        ieps_pct: tasasDeFila(r)[1],
        // `[TDA.2]` Procedencia: de qué plaza salió, si el número varía entre plazas, y si lo
        // corrigió una persona. Sin esto el mostrador publicaba un número sin decir de dónde.
        sucursal_precio: r.sucursal || null,
        precio_ambiguo: ambiguo,
        plazas_con_precio_distinto: ambiguo ? distintos.size : 1,
        // `[TDA.9]` El código apunta a más de un producto. La pantalla tiene que PREGUNTAR, no
        // mostrar el que salió primero: `codigo`/`nombre`/`precio` de arriba son UNO de los
        // candidatos, elegido por orden, y con esto en `true` dejan de ser una afirmación.
        codigo_ambiguo: codigoAmbiguo,
        productos_candidatos: candidatos,
        plaza_pedida_sin_dato: plazaPedidaSinDato,
        origen_precio: 'kepler',
        // `[MOS.1]` El proveedor de la ficha, de la misma lectura que el mayoreo.
        proveedor: etiqueta.proveedor,
        // `[ETQ-PROMO.2]` Con esto en `true` el precio de arriba es el centavo simbólico, no un precio.
        es_promocion: esPromocion,
      };
    } catch (e: unknown) {
      throw this.falloInterno('getPrecio', e);
    }
  }

  /**
   * `[VAC.L3]` Un fallo de la base NO es "no encontrado" ni se le cuenta al cliente.
   *
   * Hasta acá el `catch` devolvía `200 { ok: false, error: e.message }`, y eso rompía dos cosas:
   *  · **Fuga**: estos endpoints son `@Public()`, así que el mensaje de Postgres (nombres de
   *    relación, host, sintaxis) salía hacia un kiosco anónimo.
   *  · **Mentira**: el frontend lee `ok: false` como "el catálogo contestó que no está" y pinta
   *    PRODUCTO NO ENCONTRADO — sin consultar el respaldo local, que sí tiene el precio. Un error
   *    del servidor no puede leerse como un vacío (pre-vuelo 6: error ≠ empty).
   *
   * Ahora el detalle va sólo al log del servidor y el cliente recibe un 503 con un código estable.
   * Un 5xx es lo que el frontend ya trata como "el servidor falló": cae al respaldo y lo declara.
   * "No encontrado" sigue siendo `200 { ok: false }`: ESA sí es una respuesta.
   */
  private falloInterno(donde: string, e: unknown): ServiceUnavailableException {
    this.logger.error(`${donde} falló`, e instanceof Error ? e.stack : String(e));
    return new ServiceUnavailableException({ ok: false, codigo_error: 'error_interno' });
  }

  /**
   * Todo el catálogo con precios por unidad: alimenta al verificador offline.
   *
   * `sucursal` ('00'..'05') acota los precios a esa plaza. **Conviene siempre
   * pasarla.** Sin ella, kdii trae una fila por sucursal y el código se queda
   * con la primera que aparece, que Postgres devuelve en orden arbitrario: 385
   * códigos tienen precio distinto entre plazas, así que el precio mostrado
   * cambiaría solo cada vez que una sucursal se re-sincroniza.
   */
  async getPreciosTodos(sucursal?: string): Promise<VerificadorSnapshot> {
    // Sólo se aceptan códigos de dos dígitos; cualquier otra cosa se ignora.
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;

    try {
      // `[VAC.MAY.1]` Con la plaza de cada fila: el mayoreo se busca por plaza y clave. Sin plaza pedida,
      // cada código se queda con la de tienda antes que CEDIS, como `getPrecio` (antes, la que Postgres
      // devolviera primero).
      const rows = await this.query<any>(`
        SELECT ${KpService.COLS_PRECIO}, TRIM(sucursal::text) AS sucursal
        FROM kepler_ods.kdii
        WHERE c1 IS NOT NULL AND c1::text ~ '^[0-9]'
          ${suc ? 'AND sucursal = $1' : ''}
        ORDER BY c1, (TRIM(sucursal::text) = '00'), TRIM(sucursal::text)
      `, suc ? [suc] : undefined);

      // `[TDA.4]` Las etiquetas de TODO el catálogo en una sola lectura: el snapshot lo bajan los
      // kioscos una vez cada 12 h y pedir producto por producto serían ~9,000 viajes.
      const lote = await this.mayoreoDeTodos(suc);

      // `[ETQ-PROMO.2]` Por código: ¿$0.01 en TODAS las plazas? Se mide sobre todas (no sólo `suc`): un
      // producto real puede tener un precio de paso en UNA tienda. Una lectura para todo el catálogo.
      const centavo = await this.centavoEnTodasLasPlazas();

      const vistos = new Set<string>();
      const items: VerificadorSnapshotItem[] = [];
      const proveedores: string[] = [];
      const indiceProveedor = new Map<string, number>();

      for (const r of rows) {
        if (vistos.has(r.codigo)) continue;
        vistos.add(r.codigo);

        const unidades = this.armarUnidades(r);
        if (!unidades.length) continue;  // sin precio no sirve para el verificador

        // Códigos de barras. Kepler no tiene una columna de código de barras: tiene casillas, y
        // **cada presentación tiene las suyas** (ver `presentacionesDeFila`). Hay que leerlas todas.
        //
        // `[TDA.3]` El snapshot lleva **la unidad de cada barcode** en `bu`, en el mismo índice que
        // `b`. Sin eso el kiosco sin red no podía saber qué unidad se escaneó y mostraba siempre la
        // base, o sea el modo offline contestaba distinto que el modo en línea. `bu` va EN PARALELO
        // en vez de cambiar `b` a objetos: un lector viejo del snapshot sigue funcionando igual.
        //
        // `[VAC.COD.1]` Ahora son las SIETE casillas del decode corregido (entra `c102`, y `c96` ya
        // dice su presentación) y **se conserva el código que repite la clave**: antes se descartaba
        // por no aportar como llave de búsqueda, pero sí dice de qué presentación es la clave, y sin él
        // el kiosco sin red contestaba distinto que en línea al teclear la clave (en línea, `89036`
        // es el paquete; sin red, «no sé»). Los rellenos `CB…` se quedan: la búsqueda en vivo también
        // los encuentra, y es la pantalla la que decide no mostrarlos.
        const bcs: string[] = [];
        const bus: (string | null)[] = [];
        for (const p of this.presentacionesDeFila(r)) {
          for (const b of p.codigos) {
            if (bcs.includes(b)) continue;
            bcs.push(b);
            const u = this.unidadDelCodigo(r, b);
            bus.push(u && unidades.some((x) => x.u === u) ? u : null);
          }
        }

        // `[VAC.MAY.1]` El mayoreo y el gramaje, por plaza y clave TAL CUAL (las vistas la guardan así);
        // el proveedor, por clave sin ceros (`catalog.products.sku` no los lleva).
        const llave = llaveDeLote(r.sucursal, r.clave);
        const gramaje = lote.contenido.get(llave) ?? null;
        const proveedor = lote.proveedor.get(String(r.clave ?? '').trim().replace(/^0+/, '')) ?? null;
        const { mayoreo, mayoreo_otras } = mayoreoPorPresentacion(unidades, lote.presentaciones.get(llave) ?? []);

        // `[MOS.1]` El proveedor viaja como índice en un diccionario: el mismo nombre se repite
        // en cientos de productos y el snapshot es una descarga por kiosco.
        let pv: number | undefined;
        if (proveedor) {
          pv = indiceProveedor.get(proveedor);
          if (pv === undefined) {
            pv = proveedores.length;
            proveedores.push(proveedor);
            indiceProveedor.set(proveedor, pv);
          }
        }

        items.push({
          c: r.codigo,
          b: bcs,
          bu: bus,
          n: r.nombre || '',
          // `[MOS.1]` `f` = cuántas unidades base trae la presentación. Sin él el mostrador no
          // puede decir que la caja trae 20 paquetes.
          u: unidades.map(x => ({ u: x.u, p: x.precio_con_iva, s: x.precio_sin_iva, f: x.factor })),
          // `[TDA.4]` Mayoreo y gramaje, con la MISMA forma que la respuesta en vivo — una sola
          // definición para los dos modos. Se OMITEN cuando no hay nada que decir: un array vacío
          // por producto son ~9,000 arrays vacíos en la descarga del kiosco.
          // `[VAC.MAY.1]` La misma función que la respuesta en vivo (`mayoreoPorPresentacion`): el modo sin
          // red contesta lo mismo que el modo en línea. Las demás presentaciones, en `mo` (formato 7).
          ...(mayoreo.length ? { m: mayoreo.map(compactarTier) } : {}),
          ...(mayoreo_otras.length ? { mo: mayoreo_otras.map(compactarTier) } : {}),
          ...(gramaje ? { g: gramaje } : {}),
          ...(pv !== undefined ? { pv } : {}),
          // `[PDV.AUT.1]` Formato 6: las tasas, con la MISMA regla que la respuesta en vivo (`tasasDeFila`). La caja de la
          // Suite cobra desde esta copia; sin ellas anotaba 0 % de IVA e IEPS en su libro.
          t: tasasDeFila(r),
          // `[ETQ-PROMO.2]` Se OMITE cuando no es promoción: ~9,000 `pm: 0` serían peso muerto del kiosco.
          ...(esCodigoSimbolico(r.nombre, centavo.get(String(r.codigo)) ?? null) ? { pm: 1 as const } : {}),
        });
      }

      this.logger.log(`getPreciosTodos: ${items.length} productos${suc ? ' (sucursal ' + suc + ')' : ' (TODAS, precio no determinista)'}`);
      return {
        v: VERIFICADOR_SNAPSHOT_FORMATO,
        total: items.length,
        sucursal: suc,
        generado: new Date().toISOString(),
        productos: items,
        pr: proveedores,
      };
    } catch (e: unknown) {
      // Antes: 200 con `productos: []` y el mensaje de Postgres, que el kiosco leía como "el
      // catálogo llegó vacío". Ver `falloInterno`.
      throw this.falloInterno('getPreciosTodos', e);
    }
  }

  /**
   * `[ETQ-PROMO.2]` Por código (`CODIGO_SQL`, igual que `codigo`): ¿el precio es EXACTAMENTE $0.01 en
   * TODAS las plazas, en la pieza y en el paquete/caja? Un valor que no es número cuenta como «no
   * es $0.01» (falso), no se ignora: una celda con basura no puede sostener la afirmación.
   */
  private async centavoEnTodasLasPlazas(): Promise<Map<string, boolean>> {
    const rows = await this.query<{ codigo: string; centavo_en_todas: boolean | null }>(`
      SELECT ${KpService.CODIGO_SQL} AS codigo,
             bool_and(coalesce(${NUMC_NULL('c90')} = 0.01, false)
                      AND coalesce(${NUMC_NULL('c91')}, 0) <= 0.01) AS centavo_en_todas
        FROM kepler_ods.kdii
       WHERE c1 IS NOT NULL AND c1::text ~ '^[0-9]'
       GROUP BY 1
    `);
    const mapa = new Map<string, boolean>();
    for (const x of rows) if (typeof x.centavo_en_todas === 'boolean') mapa.set(String(x.codigo), x.centavo_en_todas);
    return mapa;
  }

  private async query<T = any>(sql: string, params?: any[]): Promise<T[]> {
    return pgRaw<T>(this.db, sql, params);
  }
}
