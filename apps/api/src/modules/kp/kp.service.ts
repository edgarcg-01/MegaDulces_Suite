import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Knex } from 'knex';
import { KDII_CASILLAS_POR_PRESENTACION, KNEX_NEW_DB, type KdiiCasillaDeCodigo } from '@megadulces/platform-core';
import { esRellenoDeKepler, pareceCodigoDeBarras } from '@megadulces/contracts/http/codigo-de-barras';
import { pgRaw } from './pg-raw.util';
// `[TDA.4]` El tier y su codificación de cable viven en el vocabulario común: los entienden el
// backend que los emite y la pantalla que los consume, en vivo y en el respaldo offline.
import {
  type MayoreoTier, type UnidadPrecioVerificador, type VerificadorPrecioResponse,
  type VerificadorSnapshot, type VerificadorSnapshotItem, VERIFICADOR_SNAPSHOT_FORMATO, compactarTier,
  esCodigoSimbolico, unidadLegible,
} from '@megadulces/contracts';

/** Una unidad de venta con su precio, para el verificador. `[VAC.L1]` Una sola definición: el contrato. */
export type UnidadPrecio = UnidadPrecioVerificador;

/**
 * Las unidades BASE cuyo mayoreo se nombra con su propia palabra («desde 3 cubetas»). El resto
 * —`PZA`, gramajes, base vacía— dice «piezas». `[VAC.CUB.1]` sumó `BTO` y `CUB`.
 */
const PALABRA_BASE_PROPIA: ReadonlySet<string> = new Set(['KG', 'PAQ', 'CJA', 'BTO', 'CUB']);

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
 * Descuento mínimo para PINTAR el mayoreo como oferta. Mismo valor y mismo motivo que
 * `label.component.ts`: por debajo de esto el precio es materialmente igual y la señal visual
 * sería falsa.
 */
const MAYOREO_MIN_DESC = 0.01;
/**
 * `[TDA.2]` Tenant para leer la ficha (`catalog.products`, `catalog.suppliers`), con RLS **FORCE**.
 * `[VAC.D1]` El mayoreo ya no sale de `commercial.product_label_prices` sino de la vista viva
 * `analytics.v_label_prices`; la ficha sigue necesitando el tenant.
 * Misma constante y mismo default que `StoreService`: estos endpoints son `@Public()`, así que no
 * hay interceptor de tenant del que sacarlo.
 */
const TENANT = process.env.MEGA_DULCES_TENANT_ID || '00000000-0000-0000-0000-00000000d01c';

/** Lo que el lote del snapshot sabe de cada SKU además del precio: mayoreo, gramaje y proveedor. */
interface DatosDeLote {
  mayoreo: MayoreoTier[];
  contenido: string | null;
  /** `[MOS.1]` `null` = la ficha no tiene proveedor. */
  proveedor: string | null;
}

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

  /** Columnas que necesita el verificador, iguales para uno o para todos. */
  private static readonly COLS_PRECIO = `
    LPAD(TRIM(c1::text), 5, '0') AS codigo,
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
   * `[TDA.4]` — Convierte UNA fila de etiqueta (hoy `analytics.v_label_prices`, `[VAC.D1]`) en sus
   * escalones de mayoreo.
   *
   * Vive aparte porque lo usan los dos caminos —la consulta de un producto y el lote del snapshot
   * offline— y la regla del descuento mínimo no puede existir dos veces: el modo sin red
   * terminaría contestando distinto que el modo en línea el día que una copia cambie. Es el mismo
   * defecto que `[TDA.3]` arregló con la unidad escaneada.
   *
   * ── Las cuatro guardas, heredadas de la etiquetera ──────────────────────────
   * Cada una salió de un defecto real en producción:
   *  1. precio > 0
   *  2. **umbral > 1** — un tier "desde 1" es el precio normal con otro nombre
   *  3. **más barato que el unitario** — si no, no es un mayoreo
   *  4. el unitario tiene que existir, o no hay contra qué comparar
   *
   * Lo que NO se hace, y es deliberado: **inventar un umbral**. La etiquetera ponía "desde 3" por
   * default y afirmaba una condición que la caja no iba a respetar — *"un mayoreo cuya condición
   * de cantidad no se conoce fabrica una discusión en el mostrador"*. Medido en prod: **17
   * productos** tienen precio de mayoreo de paquete sin umbral; a esos no se les muestra mayoreo.
   */
  /**
   * `[VAC.PAQ.1]` Fuera el escalón de «paquete» de un producto que en Kepler NO tiene paquete.
   *
   * Reportado en el mostrador el 2026-11-25 con el `18016` (Cajeta envinada 1 kg): su ficha tiene
   * pieza y caja, pero `kdpv_prod_util` trae escalones para una unidad `PAQ` que el producto no
   * tiene, y el verificador publicaba «desde 3 paquetes, $136.12 c/u». Medido ese día en prod
   * (sólo lectura): **620 productos** lo mostraban en las tiendas 01–08; en **606** Kepler nunca cobró
   * ese precio en 60 días, y en **14** lo cobra pero a la PIEZA, con una regla que no se pudo derivar
   * del ODS. Mostrar nada es mejor que mostrar una presentación que no existe.
   *
   * Se decide con las presentaciones de Kepler (`kdii`, ya armadas en `unidades`) y NO con la fila
   * de etiqueta: ésta deja sin paquete al `PAQ` de factor 1 (`95684`, canela, tiene un PAQ real a
   * $393.60), y quitarle su mayoreo sería una regresión. Sólo se quita el escalón «paquete» que se
   * compara contra la base (`aplica_a: 'base'`) cuando la base NO es agrupada: con base PAQ/CJA ese
   * escalón ES el de la base, y con paquete registrado viene como `aplica_a: 'paquete'`.
   */
  private sinPaqueteInexistente(mayoreo: MayoreoTier[], unidades: UnidadPrecio[]): MayoreoTier[] {
    const base = String(unidades[0]?.u ?? '').toUpperCase();
    if (base === 'PAQ' || base === 'CJA') return mayoreo;
    if (unidades.some((x) => String(x.u).toUpperCase() === 'PAQ')) return mayoreo;
    return mayoreo.filter((t) => !(t.etiqueta === 'paquete' && t.aplica_a === 'base'));
  }

  private tiersDeFila(r: any): { mayoreo: MayoreoTier[]; contenido: string | null } {
    const tier = (o: {
      etiqueta: string;
      precio: unknown;
      desde: unknown;
      palabra: string;
      /** El precio contra el que se compara. Es lo que decide si el descuento significa algo. */
      base: number;
      aplica_a: 'base' | 'paquete';
      unidad_monto: string;
      /** `[VAC.H3]` Cuántas unidades BASE trae cada unidad del escalón (sólo el de paquete). */
      en_base?: { factor: number; palabra: string };
    }): MayoreoTier | null => {
      const p = o.precio != null ? Number(o.precio) : NaN;
      const n = o.desde != null ? Number(o.desde) : NaN;
      if (!Number.isFinite(p) || p <= 0) return null;
      if (!Number.isFinite(n) || n <= 1) return null;            // "desde 1" no es mayoreo
      if (!(o.base > 0) || p >= o.base) return null;              // tiene que ser MÁS barato
      const desc = (o.base - p) / o.base;
      const nn = Math.trunc(n);
      return {
        etiqueta: o.etiqueta,
        desde: nn,
        palabra: o.palabra,
        precio_con_iva: redondea(p),
        ahorro_por_unidad: redondea(o.base - p),
        // Lo que de verdad cierra la venta: cuánto se ahorra llevando el mínimo.
        ahorro_en_el_minimo: redondea((o.base - p) * nn),
        descuento_pct: Math.round(desc * 1000) / 10,
        // Debajo del 1 % el descuento es cierto pero no perceptible: se muestra el DATO y no la
        // señal de oferta. Medido: 98 productos caen acá.
        realza: desc >= MAYOREO_MIN_DESC,
        aplica_a: o.aplica_a,
        unidad_monto: o.unidad_monto,
        equivale_a:
          o.en_base && Number.isFinite(o.en_base.factor) && o.en_base.factor > 1
            ? `${redondea(nn * o.en_base.factor)} ${o.en_base.palabra}`
            : null,
      };
    };

    // La palabra de lo que se lleva sale de la unidad BASE del producto, no del tier: si la base
    // es KG, "desde 20 piezas" sería falso — son 20 kilos. `[VAC.CUB.1]` Igual con la cubeta y el
    // bulto: desde que la vista les trae SU escalón (51008: «desde 3 a $234.00»), «piezas» diría
    // algo que el producto no tiene. El nombre sale del diccionario común (`unidadLegible`), no de
    // una copia; gramajes, `PZA` y base vacía siguen diciendo «piezas», como antes.
    const ub = String(r.unit_base || '').trim().toUpperCase();
    const palabraBase = PALABRA_BASE_PROPIA.has(ub) ? unidadLegible(ub).plural : 'piezas';

    // `[TDA.7]` La unidad BASE agrupada es SOLO PAQ/CJA, igual que `baseUnit` de la etiquetera:
    // todo lo demás —KG, gramajes numéricos (500/250/400), BTO, CUB— se compara contra `piece_price`
    // y su escalón viaja en `wholesale_piece_*`. Alinear esto importa porque de acá salen las dos
    // bases de comparación.
    const baseAgrupada = ub === 'PAQ' || ub === 'CJA';
    const precioBase = Number(r.piece_price) || 0;   // Kepler c90: el precio de la unidad BASE
    const packPrice = Number(r.pack_price) || 0;
    const packSize = Number(r.pack_size) || 0;
    const paqueteReal = !baseAgrupada && packPrice > 0 && packSize > 0;

    const mayoreo = [
      // ── Mayoreo de la unidad BASE ──────────────────────────────────────────────────────────
      // Se omite cuando la base es agrupada: un producto que se vende por paquete no tiene
      // "pieza suelta" que mayorear. Textual de la etiquetera. Medido en prod: 0 productos con
      // base PAQ/CJA traen dato ahí, así que hoy la guarda no quita nada — es el candado para
      // que un hueco de datos no se publique como un hecho.
      baseAgrupada ? null : tier({
        etiqueta: 'pieza',
        precio: r.wholesale_piece_price,
        desde: r.wholesale_piece_min_qty,
        palabra: palabraBase,
        base: precioBase,
        aplica_a: 'base',
        unidad_monto: 'c/u',
      }),
      // ── Mayoreo de PAQUETE — y acá estaba el defecto de unidad ─────────────────────────────
      // `wholesale_pack_price` trae DOS unidades en la misma columna (ver `MayoreoTier` en
      // `store.contract.ts` para la medición que lo prueba con un árbitro de precio):
      //  · base PAQ/CJA  -> el paquete/caja ES la base, así que `piece_price` (c90) es su precio
      //                     y el escalón pertenece a la escalera BASE. Medido: mediana 0.92.
      //  · base pieza CON `pack_price` y `pack_size` -> el monto es el precio de un PAQUETE y hay
      //                     que compararlo contra `pack_price`. Medido: mediana 0.93 contra
      //                     `pack_price`, y 8.99 (= `pack_size`) contra `piece_price`. Comparar
      //                     contra la pieza daba un "descuento" de -798 %: 376 de 380 escalones
      //                     se caían por la guarda de "más barato" y los 4 que pasaban
      //                     publicaban un ahorro que mezclaba paquete con pieza.
      //  · base pieza SIN paquete registrado -> queda `piece_price`, que es lo que había. La
      //                     mediana (0.91) lo respalda pero 83 de 704 la contradicen y NO hay
      //                     árbitro por fila; se deja como estaba y la duda queda DECLARADA en
      //                     el tracker, no resuelta a ojo.
      tier({
        etiqueta: 'paquete',
        precio: r.wholesale_pack_price,
        desde: r.wholesale_pack_min_qty,
        palabra: baseAgrupada ? palabraBase : 'paquetes',
        base: paqueteReal ? packPrice : precioBase,
        aplica_a: paqueteReal ? 'paquete' : 'base',
        unidad_monto: paqueteReal ? 'por paquete' : 'c/u',
        // Sólo cuando el escalón ES de paquete: ahí el umbral cuenta paquetes y el de la pieza
        // cuenta piezas; la equivalencia es lo que los vuelve comparables.
        en_base: paqueteReal ? { factor: packSize, palabra: palabraBase } : undefined,
      }),
    ].filter((x): x is MayoreoTier => x !== null);

    return { mayoreo, contenido: r.content ? String(r.content) : null };
  }

  /**
   * `[TDA.4]` — Los tiers de mayoreo de TODO el catálogo, en una sola lectura.
   *
   * El snapshot offline lo bajan los kioscos una vez cada 12 h: pedir la etiqueta producto por
   * producto serían ~9,000 viajes. Se lee la tabla entera y se indexa por SKU.
   *
   * El snapshot lleva **el mismo objeto** que la respuesta en vivo, no una forma comprimida. La
   * tentación era mandar sólo `{desde, precio}` y que el kiosco derivara el ahorro y el realce —
   * pero eso pondría la regla del 1 % en DOS lugares, y el modo offline terminaría contestando
   * distinto que el modo en línea el día que una de las dos copias cambie. Es exactamente el
   * defecto que `[TDA.3]` acaba de arreglar con la unidad escaneada. El costo es tamaño de
   * descarga en una LAN, una vez cada 12 h; el beneficio es una sola definición.
   */
  private async mayoreoDeTodos(sucursal: string | null): Promise<Map<string, DatosDeLote>> {
    const idx = new Map<string, DatosDeLote>();
    // `[NORM.3]` El defecto que esto cierra: el snapshot se arma **por sucursal** (cada kiosco baja
    // el de su plaza) y esta consulta leía la tabla **sin filtrar por sucursal**. O sea el modo sin
    // red servía el mayoreo de la moda a las 8 tiendas. Medido: 1,164 grupos de mayoreo de paquete
    // (6.3 %) difieren entre plazas.
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;
    try {
      await this.db.transaction(async (trx) => {
        await trx.raw(`SET LOCAL app.tenant_id = '${TENANT}'`);
        const { rows } = await trx.raw(
          // `[VAC.D1]` (2026-11-25) De la vista VIVA sobre el ODS, igual que el modo en línea
          // (`datosDeEtiqueta`), y ya no de la tabla que recalcula un importer sin latido. Medido:
          // la tienda entera tarda ~0.64 s contra 18 ms de la tabla, y el respaldo se baja una vez
          // cada 12 h por kiosco. La llave es la clave SIN ceros, la misma con la que la busca
          // `getPreciosTodos`. Sin plaza: una fila por clave, tienda antes que CEDIS.
          // `[TDA.7]` `pack_price`/`pack_size` NO son adorno: son la base contra la que se compara
          // el mayoreo de paquete cuando la base es pieza. Sin ellas `tiersDeFila` recibe
          // `undefined`, cae al camino viejo y el arreglo de unidad queda en no-op silencioso.
          suc
            ? `SELECT ltrim(v.sku, '0') AS sku, v.piece_price, v.content, v.unit_base,
                      v.wholesale_piece_price, v.wholesale_piece_min_qty,
                      v.wholesale_pack_price,  v.wholesale_pack_min_qty,
                      v.pack_price,            v.pack_size
                 FROM analytics.v_label_prices v
                WHERE v.sucursal = ?
                -- Claves que sólo difieren en ceros (01000/1000, 027112/27112): la de 5 va AL FINAL
                -- para que sea la que se queda en el índice, que es la que busca getPreciosTodos.
                ORDER BY (length(v.sku) = 5), v.sku`
            : `SELECT DISTINCT ON (ltrim(v.sku, '0'))
                      ltrim(v.sku, '0') AS sku, v.piece_price, v.content, v.unit_base,
                      v.wholesale_piece_price, v.wholesale_piece_min_qty,
                      v.wholesale_pack_price,  v.wholesale_pack_min_qty,
                      v.pack_price,            v.pack_size
                 FROM analytics.v_label_prices v
                ORDER BY ltrim(v.sku, '0'), (length(v.sku) = 5) DESC, (v.sucursal = '00'), v.sucursal`,
          suc ? [suc] : [],
        );
        for (const r of rows || []) {
          const t = this.tiersDeFila(r);
          if (t.mayoreo.length || t.contenido) idx.set(String(r.sku), { ...t, proveedor: null });
        }

        // `[MOS.1]` El proveedor de la ficha, para que el mostrador busque por proveedor. Lectura
        // APARTE y no un JOIN de la de arriba: ésa sólo trae productos con fila de etiqueta, y un
        // producto sin mayoreo también tiene proveedor. Es el mismo que ve Compras en su Catálogo.
        const prov = await trx.raw(
          `SELECT btrim(p.sku) AS sku, btrim(s.name) AS proveedor
             FROM catalog.products p
             JOIN catalog.suppliers s ON s.id = p.supplier_id
            WHERE p.tenant_id = ? AND p.deleted_at IS NULL
              AND btrim(coalesce(p.sku,'')) <> '' AND btrim(coalesce(s.name,'')) <> ''`,
          [TENANT],
        );
        for (const r of prov.rows || []) {
          const k = String(r.sku);
          const prev = idx.get(k);
          idx.set(k, { mayoreo: prev?.mayoreo ?? [], contenido: prev?.contenido ?? null, proveedor: String(r.proveedor) });
        }
      });
    } catch (e: any) {
      // Sin mayoreo el snapshot sigue sirviendo para lo que servía: el precio unitario. Se
      // degrada, no se cae.
      this.logger.warn(`mayoreoDeTodos: no se pudo leer, el snapshot va sin mayoreo — ${e.message}`);
    }
    return idx;
  }

  /**
   * `[TDA.4]` — Lo que la etiqueta del anaquel sabe de este producto y el mostrador no leía.
   *
   * Devuelve **los tiers de mayoreo**, el gramaje, la llave del aviso y el proveedor: todo sale de
   * la misma fila, así que separarlo sería pagar varios viajes por un solo hecho.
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
  private async datosDeEtiqueta(codigo: string, sucursal: string | null): Promise<{
    mayoreo: MayoreoTier[];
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
    const vacio = { mayoreo: [] as MayoreoTier[], contenido: null, product_id: null, proveedor: null };
    // `[NORM.3]` La plaza de la que salió el precio: el mayoreo se pide para ESA tienda (1,164 grupos
    // de mayoreo de paquete, 6.3 %, tienen precio distinto entre plazas). Sin plaza conocida se
    // elige determinista, igual que `getPrecio`: tienda antes que CEDIS, luego la sucursal más baja.
    const suc = /^[0-9]{2}$/.test(String(sucursal ?? '')) ? String(sucursal) : null;
    // La clave tal como la guarda Kepler y sin ceros: 36 claves de `kdii` no miden 5 (medido
    // 2026-11-25) y `codigo` viene rellenado a 5.
    const clave = String(codigo).trim();
    const claveSinCeros = clave.replace(/^0+/, '') || clave;
    try {
      return await this.db.transaction(async (trx) => {
        await trx.raw(`SET LOCAL app.tenant_id = '${TENANT}'`);
        const { rows } = await trx.raw(
          // `[VAC.D1]` (2026-11-25) El mayoreo sale de `analytics.v_label_prices`, la vista VIVA
          // sobre el ODS (`kdii` + `kdpv_prod_util`) que la etiquetera ya lee desde `[ETQ-ODS.1]`,
          // y ya NO de `commercial.product_label_prices`, la tabla que recalcula un importer
          // (`import-label-data.js`) sin dejar latido: si se detenía, el mayoreo se quedaba viejo
          // en silencio mientras el precio seguía al día. Lo que Compras corrige en Kepler llega
          // con el carril del ODS (~5 min), sin intermediario.
          // `[TDA.7]` Las mismas columnas que el lote del snapshot: son la base del mayoreo de
          // paquete, y los dos caminos tienen que ver lo mismo.
          // La ficha (`catalog.products`) va con LEFT JOIN: da la llave del aviso y el proveedor,
          // pero un producto que no está en el catálogo también tiene su mayoreo en Kepler.
          `SELECT v.piece_price, v.content, v.unit_base,
                  v.wholesale_piece_price, v.wholesale_piece_min_qty,
                  v.wholesale_pack_price,  v.wholesale_pack_min_qty,
                  v.pack_price,            v.pack_size,
                  -- [TDA.8] La llave del aviso en vivo.
                  p.id AS product_id,
                  -- [MOS.1] El proveedor de la ficha: el mismo que ve Compras en su Catalogo.
                  s.name AS proveedor
             FROM analytics.v_label_prices v
             LEFT JOIN catalog.products p
               ON p.tenant_id = ? AND p.deleted_at IS NULL AND btrim(p.sku) = ?
             LEFT JOIN catalog.suppliers s ON s.id = p.supplier_id
            WHERE v.sku IN (?, ?)
              ${suc ? 'AND v.sucursal = ?' : ''}
            ORDER BY (v.sku = ?) DESC, (v.sucursal = '00'), v.sucursal
            LIMIT 1`,
          // La clave EXACTA gana: Kepler tiene claves que sólo difieren en ceros (`01000` y `1000`,
          // CANCELADA; `027112` y `27112`, dos productos), medido 2026-11-25.
          suc
            ? [TENANT, claveSinCeros, clave, claveSinCeros, suc, clave]
            : [TENANT, claveSinCeros, clave, claveSinCeros, clave],
        );
        const r = rows?.[0];
        if (!r) return vacio;

        // El cómputo vive en `tiersDeFila` porque el snapshot offline usa el MISMO: la regla del
        // descuento mínimo no puede existir dos veces.
        const { mayoreo, contenido } = this.tiersDeFila(r);
        return {
          mayoreo, contenido, product_id: r.product_id ?? null,
          proveedor: r.proveedor ? String(r.proveedor).trim() || null : null,
        };
      });
    } catch (e: any) {
      this.logger.warn(`datosDeEtiqueta(${codigo}) no se pudo leer: ${e.message}`);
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
      const etiqueta = await this.datosDeEtiqueta(r.codigo, r.sucursal || null);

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
        // `[VAC.PAQ.1]` Ni con un paquete que el producto no tiene en Kepler.
        mayoreo: this.sinPaqueteInexistente(etiqueta.mayoreo, unidades),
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
      const rows = await this.query<any>(`
        SELECT ${KpService.COLS_PRECIO}
        FROM kepler_ods.kdii
        WHERE c1 IS NOT NULL AND c1::text ~ '^[0-9]'
          ${suc ? 'AND sucursal = $1' : ''}
        ORDER BY c1
      `, suc ? [suc] : undefined);

      // `[TDA.4]` Las etiquetas de TODO el catálogo en una sola lectura: el snapshot lo bajan los
      // kioscos una vez cada 12 h y pedir producto por producto serían ~9,000 viajes.
      const etiquetas = await this.mayoreoDeTodos(suc);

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

        // El SKU sin ceros a la izquierda: `catalog.products.sku` no los lleva y `r.codigo` viene
        // con LPAD(5). Sin normalizar, el join en memoria fallaría para TODO el catálogo.
        const et = etiquetas.get(String(r.codigo).replace(/^0+/, ''));
        const gramaje = et?.contenido ?? null;
        const mayoreoPublicable = this.sinPaqueteInexistente(et?.mayoreo ?? [], unidades);

        // `[MOS.1]` El proveedor viaja como índice en un diccionario: el mismo nombre se repite
        // en cientos de productos y el snapshot es una descarga por kiosco.
        let pv: number | undefined;
        if (et?.proveedor) {
          pv = indiceProveedor.get(et.proveedor);
          if (pv === undefined) {
            pv = proveedores.length;
            proveedores.push(et.proveedor);
            indiceProveedor.set(et.proveedor, pv);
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
          // `[VAC.PAQ.1]` El mismo filtro que la respuesta en vivo: sin paquete en Kepler, no hay
          // escalón de paquete — o el modo sin red contestaría distinto que el modo en línea.
          ...(mayoreoPublicable.length ? { m: mayoreoPublicable.map(compactarTier) } : {}),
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
   * `[ETQ-PROMO.2]` Por código (con `LPAD` a 5, igual que `codigo`): ¿el precio es EXACTAMENTE $0.01 en
   * TODAS las plazas, en la pieza y en el paquete/caja? Un valor que no es número cuenta como «no
   * es $0.01» (falso), no se ignora: una celda con basura no puede sostener la afirmación.
   */
  private async centavoEnTodasLasPlazas(): Promise<Map<string, boolean>> {
    const rows = await this.query<{ codigo: string; centavo_en_todas: boolean | null }>(`
      SELECT LPAD(TRIM(c1::text), 5, '0') AS codigo,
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
