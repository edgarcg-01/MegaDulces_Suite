import { Injectable, Inject, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Knex } from 'knex';
import { KNEX_NEW_DB_ADMIN } from '@megadulces/platform-core';

/**
 * Refresh de materialized views de `analytics.*`. Requiere conexión admin
 * (postgres user) porque sólo el owner puede hacer REFRESH MATERIALIZED VIEW.
 *
 * Estrategia: `REFRESH MATERIALIZED VIEW CONCURRENTLY` por MV. CONCURRENTLY
 * permite que las lecturas no se bloqueen durante el refresh. Requiere UNIQUE
 * INDEX en cada MV (ya creado en la migración).
 *
 * Schedule: cada 15 min ('*\/15 * * * *'). En testdata-scale el refresh tarda
 * ms. Cuando crezca, considerar:
 *   - Aumentar intervalo a 30-60 min
 *   - Refresh asíncrono con job queue (BullMQ) en lugar de blocking cron
 *   - Refresh disparado por eventos ('order:fulfilled' → invalidar)
 */

/**
 * MVs a refrescar. `requires_fdw=true` significa que el SELECT joinea con
 * `analytics_external.*` (postgres_fdw → 192.168.0.245). Esos refresh se
 * skippean automáticamente si el FDW no es alcanzable, sin reintentar 15min
 * más tarde y sin spamear el log.
 */
const MVS: Array<{ name: string; requires_fdw?: boolean; everyMin?: number; offsetMin?: number }> = [
  // `[MR.8.5]` (mig 20260929130000) Copia materializada de `analytics.v_erp_unit_cost`, sin un
  // cambio de lógica. La vista enumera el cartesiano completo (180,384 filas / 161,147 buffers)
  // y cuesta **~1.25 s por pase** — que `/comercial/rentabilidad` pagaba en CADA consulta, y el
  // desglose tres veces. Poblarla es un solo pase de la vista (~968 ms), así que entra al array
  // de 15 min sin `everyMin`: es barata y el costo unitario sí se mueve en el día (recepciones).
  { name: 'analytics.mv_erp_unit_cost' },
  // `[AB.36]` (mig 20261024134443) Copia materializada de `analytics.v_product_unit_ladder` (la
  // escalera de unidades de Kepler, 9,697 SKU). La lee la mesa de Autoabasto / «Mi pedido» y la
  // cuenta de «lo que ya pidió la sucursal» para la red: viva, por SKU, costaba 185–340 ms en la
  // ruta crítica de una pantalla con techo de 500. Es configuración de producto: cambia rara vez.
  { name: 'analytics.mv_product_unit_ladder' },
  { name: 'analytics.mv_sales_overview_30d' },
  { name: 'analytics.mv_top_customers_30d' },
  { name: 'analytics.mv_top_products_30d' },
  { name: 'public.products_top_sellers', requires_fdw: true },
  // PERF (mig 20260831150000): momentum r30/r90 para ThotService.suggest(). Antes se
  // agregaba 90d de sales_daily en vivo por request (~1.4 s); ahora es un join al matview.
  //
  // [DB-MEM.5] `everyMin: 120` — **el refresh más caro de este array, y el que menos lo necesita.**
  // Medido en prod con `pg_stat_statements`: **65.7 s por REFRESH**. A 15 min son 96 corridas/día
  // = **~1.75 h/día de CPU** para materializar 5,935 filas / 1.7 MB. Y lo que calcula son ventanas
  // **r30/r90**: en 15 minutos una media de 30 días no se mueve de forma que alguien pueda notar.
  // A 2 h son 12 corridas/día (~13 min) — mismo dato para quien lo lee, ~1.5 h/día menos de CPU.
  { name: 'analytics.mv_product_momentum', everyMin: 120 },
  // PERF (mig 20260831160000): ventas del mes en curso pre-agregadas para el path diario
  // de sellOut (mes en curso nunca es month-aligned → escaneaba 111k filas + sort-a-disco).
  { name: 'analytics.mv_sales_current_month' },
  // Regla ⭐ (mig 20260903130000): postings del 102 = matview derive-no-copy sobre kepler_ods.kdc2YYMM
  // (reemplazó import-bank-postings.js). Fan-out mensual = ~1.1 s en REFRESH; lectura indexada = 15 ms.
  { name: 'analytics.bank_postings' },
  // `[CDRP.4-perf]` (mig 20260921220000) Venta diaria por ruta, ventana de 200 d. La lee el bloque
  // de zonas de «Mi trabajo»: `v_rd_route_daily` es vista-sobre-vista y sus TRES toques costaban
  // **11.3 de los 12.4 s** de la portada de Dirección.
  //
  // `everyMin: 30` medido, no elegido de oído: el `REFRESH CONCURRENTLY` tarda **16 s** (la ventana
  // de 200 d cuesta ~127M buffers; la historia completa 568M y sólo habría alcanzado para nocturno).
  // A 30 min son 48 corridas/día ≈ 13 min de CPU, y el dato de HOY está — que es el punto: una
  // matview nocturna le sacaría el día en curso justo a quien más lo mira.
  { name: 'analytics.mv_rd_route_daily_200d', everyMin: 30 },
  // `[RD.14]` (mig 20261003130000) El ledger de los camiones de Ruta Directa: carga del embarque
  // `U-D-41` + venta del carril push, al grano (ruta, fecha, clase, sku, unidad). La vista deriva
  // `kdm1 ⋈ kdm2` entero en CADA carga — medido con la consulta DEL SERVICIO (no una parecida):
  // **1,775 ms y 1,109,446 buffers** contra un listón de **500 ms**. 108,081 filas que colapsan a
  // 8,509 en pantalla.
  //
  // `everyMin: 30` para acompañar a su hermana de arriba: las dos leen el mismo carril push y
  // publicar el inventario de ayer mientras la venta de la otra pantalla va al día sería un
  // desfase que nadie podría explicar. La matvista es diminuta, así que el REFRESH es barato.
  // `[RD.15]` (mig 20261003140000) ONCE filas, y aun asi gana 3 s: lo que materializa es
  // `carga_desde`, un `min(kdm1.c9)` por ruta que la vista re-evaluaba en CADA carga de pantalla
  // y que es la fecha del PRIMER embarque de la historia — no cambia nunca.
  { name: 'analytics.mv_rd_route_identity', everyMin: 30 },
  { name: 'analytics.mv_rd_route_ledger', everyMin: 30 },
  // ⚠️ Va DESPUES del ledger a proposito: el resolvedor de costo/precio se deriva de el, y
  // refrescarlo antes lo dejaria resolviendo contra la foto anterior. Ordenar no es depender
  // (ADR-056), pero cuando el orden es gratis se respeta.
  { name: 'analytics.mv_rd_route_unit_value', everyMin: 30 },
  // `[RD.41]` (mig 20261007170000) La DECLARACIÓN: cuánto del descuadre de cada ruta lo puede
  // explicar un artefacto de medición. Va al final porque se deriva de `mv_rd_route_identity`
  // y del resolvedor de costo. Medido: leída en vivo cuesta **281 ms** para once filas (pega
  // contra `kepler_ods.kdm1`/`kdm2` con tres laterales por ruta) y la pantalla que la consume
  // tiene un listón de 500 ms; materializada, 1 ms.
  { name: 'analytics.mv_rd_route_opening', everyMin: 30 },
  // `[RD.44]` (mig 20261007180000) El inventario DÍA POR DÍA y el descuadre del tramo entre dos
  // fotos — el único que no depende de la apertura, porque las dos mitades existen dentro del
  // tramo. Va al final: cruza el FDW al runner y además lee el ledger y el resolvedor.
  //
  // ⚠️ La vista viva compara una foto que llega por FDW (fresca al segundo) contra un ledger
  // materializado (hasta 30 min viejo). En un tramo de días CERRADOS eso da igual —ambos lados
  // llevan horas quietos—, y los tramos abiertos ya salen `medible = false` por su propia regla.
  { name: 'analytics.mv_rd_route_day', everyMin: 30 },
  // `[RD.45]` (mig 20261007182824) La FOTO de cada camión: es la hoja que la pantalla de conteo
  // le pone enfrente a una persona, renglón por renglón. Medido: la hoja de una ruta cuesta
  // **2,642 ms** contra la vista (gate 500) porque recalcula el empalme de toda la flota aunque
  // se filtre una sola.
  //
  // ⚠️ El rezago es REAL y es el costo de esta copia: entre el push de la camioneta y la hoja
  // puede haber hasta media hora. Se tolera porque la foto es diaria —un push por camión por
  // día—, pero no se da por supuesto: `foto_fecha` viaja en cada renglón y la pantalla la
  // publica arriba. Un conteo contra la foto de ayer es válido; contra la de ayer creyéndola
  // de hoy, no.
  { name: 'analytics.mv_rd_route_photo', everyMin: 30 },
  // `[RD.47]` (mig 20261007200219) El tablero de Inventario de ruta, precomputado para el rango
  // por DEFAULT. Va DESPUÉS del ledger, del resolvedor y de la foto, porque sale de los tres.
  // Medido: 414 ms de servidor para 11 filas → 0.057 ms.
  { name: 'analytics.mv_rd_route_inventory', everyMin: 30 },
  // `[RR.31]` (mig 20261007201545) La venta mensual de las rutas VECINALES, derivada del ODS.
  // Medido aislando las dos piernas de Ventas por ruta: la tabla `sales_by_route_monthly` cuesta
  // 5 ms y esta vista costaba **1,087 ms para 61 filas** — el 99% del tiempo de esa pantalla.
  { name: 'analytics.mv_kepler_vecinal_monthly', everyMin: 30, offsetMin: 15 },
  // `[VEC.39]` (mig 20261105122624) Los combos Producto/Cliente de la misma pantalla, en su parte
  // que se mueve (push + vecinal del ODS). Leídos en vivo costaban ~720 ms por combo; el REFRESH
  // del cuerpo midió 3.4 s. Va con su hermana de arriba: mismo rezago que el reporte que filtran.
  // ⚠️ Su gemela `mv_route_filter_options_wincaja` NO va aquí, a propósito: su fuente dejó de
  // moverse el 2026-08-12 y refrescarla costaría minutos para recalcular historia quieta.
  { name: 'analytics.mv_route_filter_options_live', everyMin: 30, offsetMin: 15 },
  // `[CDRP.4-perf]` (mig 20260922000000) La otra pierna de la misma portada: venta por
  // almacén × canal × día. `sales_daily` está al grano de PRODUCTO y el bloque sumaba 249,389
  // filas por carga; **1,124,926 filas de 200 d colapsan a 4,447** (253×).
  // `REFRESH CONCURRENTLY` medido: **2 s** — ocho veces más barato que el de rutas, así que la
  // cadencia de 30 min le sobra.
  { name: 'analytics.mv_sales_daily_wh_200d', everyMin: 30, offsetMin: 15 },
  // `[CPU.2]` El resolvedor de unidad (ADR-057). Estaba SÓLO en el grupo nocturno, y eso dejaba de
  // ser tolerable el día que sus consumidores pasaron de la vista viva a esta copia: publicar el
  // factor de caja de anoche cuando antes era en vivo sería cambiar CPU por una mentira chica.
  //
  // `everyMin: 30` medido, no elegido de oído: el `REFRESH CONCURRENTLY` tarda **9.0 s** (106 MB,
  // 180,272 filas, con UNIQUE sobre (tenant, almacén, producto) → no bloquea lecturas). A 30 min
  // son 48 corridas/día ≈ 7 min de CPU, contra los **9,694 s en 21 h** que costaba que tres
  // pantallas derivaran la vista viva 6,242 veces. Se paga 1 para no pagar 1,300.
  //
  // El hueco que cierra, medido el 2026-09-25 comparando copia contra vista tras ~6 h de rezago:
  // las LLAVES eran idénticas (180,272 = 180,272) y `box_factor`/`metodo_cajas`/`base_label`/
  // `is_weight` no tenían NI UNA diferencia; el que se movía era **`cja_price`, 32 filas**. O sea
  // que el rezago no rompía las conversiones, movía precios de caja — chico, pero es dinero, y es
  // justo la clase de diferencia que nadie va a notar mirando la pantalla.
  //
  // ⚠️ SIGUE ADEMÁS EN EL GRUPO NOCTURNO, a propósito y no por olvido. Su latido dedicado
  // (`analytics_refresh_unit_truth`, umbral registrado en `CRON_JOBS`) lo escribe el loop nocturno,
  // que es el único que lleva una llave POR MV; este array escribe UN latido agregado
  // (`analytics_refresh`) para todo el grupo. Sacarla de allá dejaría esa llave registrada y sin
  // nadie que la escriba = rojo permanente, que entrena a ignorar el tablero igual que un verde
  // falso. El precio de dejarla en los dos lados es UN refresco redundante de 9 s al día.
  { name: 'analytics.mv_unit_truth', everyMin: 30, offsetMin: 15 },
  // [CGU.6] Costo logistico atribuido por guia de embarque (`/logistica/costs`).
  // `everyMin: 30` MEDIDO, no elegido de oido: el `REFRESH CONCURRENTLY` tarda **7.2 s** sobre
  // 108,221 filas / 57 MB. Y va cada 30 min y no nocturna a proposito: **el embarque es dato del
  // dia en curso** -- quien abre esta pantalla quiere ver los viajes de hoy, y una MV nocturna le
  // sacaria justo el dia que mas mira. Mismo criterio que mv_rd_route_daily_200d.
  // ⚠️ Su umbral esta en `CRON_JOBS` (`analytics_refresh_guide_cost`): sin esa fila el sensor cae
  // en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Y parada no vacia la pantalla:
  // la deja publicando el costo de hace dias como si fuera el de hoy.
  { name: 'analytics.mv_logistics_guide_cost', everyMin: 30, offsetMin: 15 },
  // `[NP.13]` Productos nuevos, SOLO KEPLER y en vivo (`/compras/catalogo/nuevos`). Va cada 30 min y
  // no sólo de noche por pedido explícito: *"quiero los datos activos 24/7"*. Lo de HOY ya llega en
  // vivo por `fn_new_products_movimientos` en cada consulta; este refresco es lo que hace que un
  // producto que se estrena HOY entre al universo en minutos y no mañana, y que la pantalla se
  // llene sola minutos después de desplegar (nace `WITH NO DATA`; el loop la puebla sin
  // CONCURRENTLY la primera vez).
  // ⚠️ `everyMin: 30` ESTIMADO, no medido completo: los pedazos medidos en prod (2026-10-08, sólo
  // lectura) suman ~13 s — primera venta de `mv_kepler_sales_daily` ~1 s, entradas ~1 s, unidades
  // de 180 días de ~736 productos 11 s. Confirmarlo con el log `Refreshed analytics.mv_new_products
  // (Nms)` de la primera corrida; si pasa de ~20 s, subir a 60.
  // ⚠️ `[NP.14]` La primera corrida en prod NO terminaba (plan cuadrático, ver la mig
  // `20261008111426`): esa estimación sigue sin confirmarse con la versión corregida.
  // ⚠️ Va sin JIT y con tope de 3 min (`AJUSTES_REFRESCO`, abajo).
  { name: 'analytics.mv_new_products', everyMin: 30 },
  // `[PQ.150]` (mig 20261125090951) La factura del SAT ligada a su aplicación X-A-20, uno a uno: copia de
  // `commercial.v_supplier_invoice_application` sin un cambio de lógica. Existe por COSTO: la vista entera
  // cuesta **8.3 s** (5,243 pares, medido en prod el 2026-11-25) y filtrarla por proveedor NO es más barato
  // (el uno a uno se decide contra todos los candidatos; con el filtro el plan se fue a 92 s).
  // `everyMin: 60` y no 30: la factura llega de ContPAQi una vez al día y la aplicación se captura al
  // recibir; quien la lee (lo que aprende la historia de `[PQ.148]`, la validación de costo de `[PQ.157]`)
  // no cambia de respuesta en media hora. 24 corridas/día ≈ 3.5 min de CPU. Tope de 2 min abajo.
  { name: 'analytics.mv_supplier_invoice_application', everyMin: 60, offsetMin: 15 },
  // NOTA: analytics.mv_wincaja_sales_daily NO va en este array de 15 min. Se alimenta de una carga
  // Access→Postgres que aterriza ~05:00 MX una vez al día (el resto del histórico está congelado) →
  // se refresca NIGHTLY en refreshWincajaDaily() (06:20 MX, tras la carga). Refrescarlo cada 15 min
  // era puro desperdicio y devolvía la contención del pool admin (0-2) → 2.6 min por request de sell-out.
];

/**
 * Matvistas que se refrescan con ajustes propios, sólo para su REFRESH: `SET LOCAL` dentro de una
 * transacción, sin tocar la configuración de la base ni la de las demás matvistas.
 *
 *  · `jit = off` — `[NP.13]` Postgres compila una consulta (JIT) cuando su costo ESTIMADO pasa de
 *    `jit_above_cost`. Con funciones en LATERAL y `generate_series` por fila la estimación se infla
 *    y compila un plan que se ejecuta en milisegundos: compilar cuesta más que ejecutar. Medido en
 *    local sobre `mv_new_products`: **4.8 s con JIT contra 70 ms sin él**, el mismo resultado.
 *  · `statement_timeout` — `[NP.14]` **Un tope, para que una matvista no detenga a todas.** El ciclo
 *    no arranca una pasada mientras la anterior sigue viva. El 2026-10-08 el primer poblado de
 *    `mv_new_products` corrió más de 9 min con un plan cuadrático, y mientras tanto ninguna otra
 *    matvista de 15 min se refrescó. Un redeploy tampoco lo cortaba: Postgres sigue con la consulta
 *    aunque el proceso que la pidió ya no exista. Con el tope, la consulta se cancela sola, el error
 *    queda en el log y el ciclo sigue con las demás. El refresco esperado dura segundos: 3 min es margen.
 */
const AJUSTES_REFRESCO: Readonly<Record<string, readonly string[]>> = {
  /**
   * `[OPS.IO.4]` `enable_mergejoin = off`: el CTE `kardex` cruza las ~1,200 claves del universo con
   * `kepler_ods.kdij` y el planificador, que esperaba 16 mil renglones de `kdij` y recibe 3.1 M, elegía un
   * merge join: ordenaba TODA `kdij` en disco (184 MB) para unirla con mil claves. Medido en prod (sólo
   * lectura, 2026-12-08, `EXPLAIN ANALYZE` con estos mismos ajustes): **425 MB de temporal por refresco** y
   * 85 s; sin merge join, **65 MB** y 70 s. A 48 refrescos al día son ~17 GB menos escritos en un servidor
   * cuyo cuello es el disco. Mismo resultado: las dos formas en la misma foto (REPEATABLE READ) dan 1,176
   * filas y el mismo md5 de las 31 columnas.
   */
  'analytics.mv_new_products': ['SET LOCAL jit = off', 'SET LOCAL enable_mergejoin = off', "SET LOCAL statement_timeout = '180s'"],
  // `[PQ.150]` Un pase medido de 8.3 s: con 2 min de tope, un plan que se tuerza no detiene al resto del ciclo.
  'analytics.mv_supplier_invoice_application': ["SET LOCAL statement_timeout = '120s'"],
  // `[CAT-COSTO.9]` Antes de refrescar la historia de costos, la foto del costo estándar de hoy
  // (Kepler no guarda la historia de la ficha). Va en la MISMA transacción: si el REFRESH falla, la
  // foto tampoco queda, y la matview nunca lee una foto que no se pudo historiar.
  'analytics.mv_kepler_costos_cambios': ['SELECT analytics.fn_kepler_estandar_foto()'],
  /**
   * `[PR.V12]` La cascada de precio por SKU tardaba **2.9 HORAS** (10,409 s el 2026-10-29, de 08:41 a
   * 11:35, en horario hábil) para producir ~6,000 filas. El planificador estima **17 filas** en los
   * renglones de venta (`kdm1` ⋈ `kdm2`, por la vista `erp_sales_invoice_lines`) y encadena nested
   * loops: por cada renglón vuelve a buscar su encabezado. Y como el motor de margen depende de esta
   * matvista, el motor amanecía con los números de AYER hasta media mañana.
   *
   * Medido en prod (sólo lectura, 2026-10-30, con carga): la MISMA consulta con `enable_nestloop =
   * off` termina en **9.2 s** (5,993 filas). El resultado no depende del plan: la única subconsulta
   * con LIMIT (`analytics.erp_receivable_doc`) ordena con DISTINCT ON + ORDER BY.
   *
   * El tope de 10 min es margen de 60× y, sobre todo, freno: si el plan vuelve a degradarse, el
   * REFRESH se cancela y el motor DECLARA la edad de su foto (píldora de frescura), en vez de
   * detener la cadena horas.
   *
   * ⛔ `[OPS.IO.6]` **Y el plan se volvió a torcer, al revés.** Desde el 2026-11-30 el REFRESH se
   * cancelaba cada mañana a los 10 min y la matvista se quedó en la foto del **29-nov 07:22** (nueve
   * días; `analytics_refresh_price_signals` se omitía detrás). Sin nested loops, la subconsulta de
   * `dias_pago` (aplicaciones de `kdm5` sin las facturas canceladas de `kdm1`) no tiene otro camino
   * que un hash anti join cuyo lado de `kdm1` es un **escaneo completo de `kdm1` POR CADA RENGLÓN**:
   * el planificador espera 1 renglón y son 36,491. Apagar también `enable_seqscan` no lo arregla
   * (lee `kdm1` entera por su llave primaria). Medido en prod (sólo lectura, 2026-12-08,
   * `EXPLAIN ANALYZE` de la definición completa): con nested loops, **6.0 s y 6,995 filas**, entrando
   * por los 4,114 encabezados de la ventana y bajando a sus renglones por `kdm2_pkey`.
   * Las dos direcciones se tuercen con la estimación, así que el tope de 10 min se queda: es el freno.
   */
  'analytics.mv_price_waterfall_sku': ['SET LOCAL jit = off', "SET LOCAL statement_timeout = '600s'"],
  /**
   * `[VEX.6]` La venta diaria de Kepler dejó de refrescarse el 2026-11-05: el REFRESH nocturno quedó
   * colgado 30 h (el del 6 esperó detrás) y la matvista se quedó en el 3-nov. Tardaba ~85 s hasta el
   * 4-nov 12:23 UTC; a las 14:38 entró `pq40_caja_peldano_comprado`, que sumó `mv_kepler_bought_rung`
   * a `v_product_box_factor`. El planificador estima 1 renglón de venta y mete TODO
   * `v_product_box_factor` en un nested loop: lo recalcula por renglón.
   *
   * Medido en prod (sólo lectura, 2026-11-06): la consulta de la matvista no termina en 240 s; con
   * `enable_nestloop = off` termina en **49 s** (1,116,394 filas). El tope es el mismo freno que el de
   * arriba: si el plan vuelve a degradarse, el REFRESH se cancela y el latido lo declara, en vez de
   * colgarse un día con un candado que deja inservibles los índices nuevos (`indcheckxmin`).
   * `[PQ.61]` la vuelve TABLA por evento; entonces esta entrada deja de aplicarse sola.
   */
  'analytics.mv_kepler_sales_daily': ['SET LOCAL enable_nestloop = off', "SET LOCAL statement_timeout = '600s'"],
};

/**
 * `[PQ.61]` Las que dejaron de ser matvista: TABLA mantenida por evento (triggers sobre sus
 * fuentes). En su lugar del ciclo nocturno NO se refrescan: se llama a su árbitro, que drena lo
 * que quedó atrasado y dice si está sana (`{ ok, pendientes, errores_24h, … }`). Si no lo está,
 * cuenta como falla: su latido lo declara y lo que depende de ella no se refresca, igual que con
 * una matvista rota. Mientras siga siendo matvista (antes de aplicar la migración), se refresca
 * como siempre: este cambio va desplegado ANTES que la migración y sirve para los dos estados.
 */
const MANTENIDAS_POR_EVENTO: Readonly<Record<string, string>> = {
  'analytics.mv_kepler_sales_daily': 'analytics.kepler_sales_daily_arbitro',
};

@Injectable()
export class AnalyticsRefreshService {
  private readonly logger = new Logger(AnalyticsRefreshService.name);
  private isRefreshing = false;
  /**
   * Cache TTL para el check de salud del FDW. Si una vez falla, no volvemos
   * a probar hasta 30 min después — sino cada cron tick (15 min) ata una
   * conexión esperando timeout al FDW caído.
   */
  private fdwUnhealthyUntil = 0;

  constructor(
    @Inject(KNEX_NEW_DB_ADMIN) private readonly adminKnex: Knex | null,
  ) {}

  /** Un REFRESH, con los ajustes de `AJUSTES_REFRESCO` si la matvista los tiene (ver arriba). */
  private async refrescarMv(admin: Knex, mv: string, concurrently: string): Promise<void> {
    const sql = `REFRESH MATERIALIZED VIEW ${concurrently}${mv}`;
    const ajustes = AJUSTES_REFRESCO[mv];
    if (!ajustes) {
      await admin.raw(sql);
      return;
    }
    await admin.transaction(async (trx) => {
      for (const ajuste of ajustes) await trx.raw(ajuste);
      await trx.raw(sql);
    });
  }

  /** Para avisar UNA vez, y no en cada refresco, que la tabla de sellos falta o no se deja escribir. */
  private selloAvisado = false;

  /**
   * `[OPS.WAL.1]` El sello de un refresco bueno, fuera de las filas de la matvista.
   *
   * Un `now()` en cada fila hace que TODAS cambien en cada refresco, y `REFRESH … CONCURRENTLY`
   * reescribe la matvista entera aunque el dato no se haya movido. Medido el 2026-12-08:
   * `mv_unit_truth` escribía 126 MB de WAL por refresco con **0 de 251,372** filas cambiadas de
   * verdad; ella y `mv_logistics_guide_cost` eran el 45 % del WAL de la base. El sello vive en
   * `analytics.mv_refresh_stamps` y lo lee `materializedAt()` de `platform-core`.
   *
   * ⭐ `arranque` es la hora de ANTES de mandar el `REFRESH`: la foto es la de su arranque, así que el
   * sello puede decir «un poco más viejo», nunca «más nuevo». Y nunca retrocede (`WHERE … <`): el
   * ciclo de 30 min y el nocturno sellan la misma matvista.
   *
   * ⚠️ Fallar aquí NO falla el refresco: la copia ya quedó bien, sólo su edad se mide con el otro
   * testigo (la columna) o se declara no medida. Va después del `REFRESH`, fuera de su transacción.
   */
  private async sellarRefresco(admin: Knex, mv: string, arranque: Date, ms: number): Promise<void> {
    try {
      await admin.raw(
        `INSERT INTO analytics.mv_refresh_stamps AS s (mv_name, refreshed_at, duration_ms)
         VALUES (?, ?::timestamptz, ?)
         ON CONFLICT (tenant_id, mv_name) DO UPDATE
            SET refreshed_at = EXCLUDED.refreshed_at, duration_ms = EXCLUDED.duration_ms, updated_at = now()
          WHERE s.refreshed_at < EXCLUDED.refreshed_at`,
        [mv, arranque.toISOString(), ms],
      );
    } catch (e: any) {
      if (!this.selloAvisado) {
        this.selloAvisado = true;
        this.logger.warn(
          `No se pudo sellar el refresco de ${mv} en analytics.mv_refresh_stamps (${String(e?.message ?? e).slice(0, 160)}). `
          + 'La copia quedó bien; su edad se mide con la columna de la matvista o se declara no medida.',
        );
      }
    }
  }

  /**
   * `[NP.14]` ¿La matvista existe y está VACÍA (`WITH NO DATA`, nunca poblada)? Una vacía no espera
   * su cadencia: la pantalla que la lee no tiene nada que mostrar hasta el primer poblado, y con
   * `everyMin: 30` esa espera llegaba a media hora después de desplegar. Ante cualquier duda
   * (no existe, no se pudo leer) responde `false` y manda la cadencia, como antes.
   */
  private async estaVacia(mv: string): Promise<boolean> {
    const admin = this.adminKnex;
    if (!admin) return false;
    try {
      const { rows } = await admin.raw(
        `SELECT relispopulated FROM pg_class WHERE oid = to_regclass(?) AND relkind = 'm'`,
        [mv],
      );
      return rows.length > 0 && rows[0].relispopulated === false;
    } catch {
      return false;
    }
  }

  /**
   * Cron task: refresh cada 15 min en :00, :15, :30, :45.
   * Si una corrida sigue activa cuando la siguiente arranca, skip (flag isRefreshing).
   */
  @Cron('0 */15 * * * *')
  async scheduledRefresh(): Promise<void> {
    if (!this.adminKnex) {
      this.logger.debug('Skip scheduledRefresh: KNEX_NEW_DB_ADMIN no disponible');
      return;
    }
    if (this.isRefreshing) {
      this.logger.warn('Skip scheduledRefresh: corrida anterior aún activa');
      return;
    }
    await this.refreshAll('cron');
  }

  /**
   * PASO 3 (mig 20260901160000) — refresh del rollup diario de wincaja
   * (`analytics.mv_wincaja_sales_daily`, all-history). Va aparte del cron de 15 min y corre UNA vez al
   * día porque wincaja se alimenta por una carga Access→Postgres que aterriza ~05:00 MX (medido: las
   * 3 sucursales vivas 00/30/32 cargaron 05:01–05:06); el resto del histórico está congelado. Refrescar
   * cada 15 min era puro desperdicio y devolvía la contención del pool admin (0-2) que causaba los
   * 2.6 min por request de sell-out.
   *
   * 06:20 MX: DESPUÉS de la carga (~05:06) con margen, y off del borde de 15 min (:00/:15/:30/:45) para
   * no competir por el pool admin con el otro cron. El contenedor ya corre en America/Mexico_City → sin
   * `timeZone`. REFRESH CONCURRENTLY (no bloquea las lecturas de sellOut) + ANALYZE (grano fino → el
   * planner necesita stats frescas o elige un plan catastrófico). No es FDW → sin el gate de FDW del loop.
   */
  @Cron('0 20 6 * * *')
  async refreshWincajaDaily(): Promise<void> {
    const admin = this.adminKnex;
    if (!admin) {
      this.logger.debug('Skip refreshWincajaDaily: KNEX_NEW_DB_ADMIN no disponible');
      return;
    }
    // Rollups diarios de venta DERIVADOS de las fuentes crudas (sin RLS): wincaja (carga Access→PG
    // ~05:00) + kepler (mv_kepler desde kepler_ods, live CDC) + el BLEND consolidado (mv_sales_blended,
    // deriva de los dos anteriores → va AL FINAL para tomarlos ya frescos). Nightly basta: el sell-out
    // no es tiempo-real y antes ya era diario vía el importer. Heartbeat propio por MV.
    // [VP.1.3] `deps` = de qué MV deriva ésta. El orden ya estaba bien pensado, pero el `try/catch`
    // por MV lo dejaba sin efecto: si fallaba `mv_kepler_sales_daily`, el rollup se materializaba
    // IGUAL sobre `v_sellout_daily`, que hace UNION de la pierna Kepler (ahora rancia) con la de
    // Wincaja (fresca). Quedaba un rollup construido a medias, indistinguible de uno sano — y
    // después `REFRESH CONCURRENTLY` sobre el siguiente lo consolida. Ordenar no es depender.
    const fallidas = new Set<string>();
    for (const [mv, jobKey, label, deps] of [
      ['analytics.mv_wincaja_sales_daily', 'analytics_refresh_wincaja', 'Refresh MV wincaja (nightly)', []],
      ['analytics.mv_kepler_sales_daily', 'analytics_refresh_kepler', 'Refresh MV kepler (nightly)', []],
      // Rollup mensual del sell-out (deriva de v_sellout_daily → de los dos anteriores) → va DESPUÉS de ellos.
      ['analytics.mv_sellout_monthly', 'analytics_refresh_sellout_monthly', 'Refresh MV sell-out mensual (nightly)',
        ['analytics.mv_wincaja_sales_daily', 'analytics.mv_kepler_sales_daily']],
      /**
       * `[PU.V5]` Las tuplas crudas del catálogo de entidades (63 filas). Es el CTE `crudo` de
       * `v_sales_entity`, que hacía `DISTINCT` sobre los 444 MB de `mv_sellout_monthly` para
       * devolver 63 filas y dejaba `/sales-comparison` en **679 ms, 659 de ellos aquí**.
       *
       * ⛔ **VA ANTES de `mv_sellout_budget_rollup` y eso NO es cosmético**: el rollup LEE
       * `v_sales_entity`, así que si ésta se refrescara después, el rollup de hoy se armaría con
       * el catálogo de ayer. Y `deps` sobre `mv_sellout_monthly` porque *ordenar no es depender*.
       *
       * ⚠️ Umbral en `CRON_JOBS` (`analytics_refresh_sales_entity`).
       */
      ['analytics.mv_sales_entity_src', 'analytics_refresh_sales_entity',
        'Refresh MV catálogo de entidades de venta (nightly)', ['analytics.mv_sellout_monthly']],
      /**
       * ⭐ `[PU.V1]` El real del sell-out al grano de Presupuestos (entidad × año fiscal × periodo
       * 13×4). **Sustituye el Parquet+DuckDB de ADR-075**, que calculaba exactamente esto pero
       * vivía en el `/tmp` efímero de cada pod: `BUDGET_ROLLUP_DIR` no está definida en ningún
       * lado, el Deployment `api` corre `replicas: 2` y no monta volumen, y el archivo se perdía
       * en cada despliegue — el primer request después de cada deploy devolvía 503 «se está
       * generando». Acá los dos pods leen lo MISMO y sobrevive a los despliegues.
       *
       * Se materializa por COSTO, medido contra prod: agregar `v_sellout_daily` (UNION de 359 MB
       * + 1,335 MB con un EXISTS correlacionado por fila) daba **56,397 ms** en
       * `/sales-comparison` y **61,182 ms** en `/sales-indicators`, contra un gate de 500 ms.
       * Son ~520 filas: la lectura queda en milisegundos.
       *
       * ⭐ `deps` NO está vacío, y acá importa de verdad: esta MV deriva de `v_sellout_daily`, que
       * hace UNION de las dos piernas de arriba. **Ordenar no es depender** (ADR-056) — es la
       * misma trampa que el comentario de `mv_sellout_monthly` ya documenta: sin declararlo, si
       * falla la pierna Kepler esta MV se materializa IGUAL, con la pierna rancia unida a la
       * fresca, y el resultado no se ve a medias: se ve completo.
       *
       * ⚠️ Su umbral vive en `CRON_JOBS` (`analytics_refresh_sellout_budget`): sin esa fila el
       * sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (lección OBS.1). Y acá
       * el modo de falla es el peor de todos: la pantalla de Presupuestos seguiría publicando el
       * real de ayer como si fuera el de hoy, y encima el motor propondría el crecimiento del
       * próximo ejercicio sobre esa base.
       */
      ['analytics.mv_sellout_budget_rollup', 'analytics_refresh_sellout_budget',
        'Refresh MV rollup de Presupuestos (nightly)',
        ['analytics.mv_wincaja_sales_daily', 'analytics.mv_kepler_sales_daily']],
      /**
       * `[PU.V3]` El sell-out por canal CANÓNICO × mes (~97 filas) — el CTE `so` de
       * `v_sellout_vs_facturacion`, materializado tal cual. Existe por una cifra: leer
       * `mv_sellout_monthly` (444 MB al grano producto) dejaba la conciliación en **592 ms**,
       * sobre el gate de 500 ms. Con esta MV baja a milisegundos.
       *
       * ⭐ `deps` apunta a `mv_sellout_monthly` y NO es decorativo: ésta deriva de aquélla, que va
       * antes en el array — pero **ordenar no es depender** (ADR-056). Sin declararlo, si el
       * espejo mensual falla ésta se materializa igual sobre datos rancios, y la conciliación
       * publicaría el mes pasado como si fuera éste: no se ve a medias, se ve completa.
       *
       * ⚠️ Umbral en `CRON_JOBS` (`analytics_refresh_sellout_channel`) o el sensor cae en el
       * ternario que da 'ok' por default y una MV parada se ve VERDE (lección OBS.1).
       */
      ['analytics.mv_sellout_channel_monthly', 'analytics_refresh_sellout_channel',
        'Refresh MV sell-out por canal x mes (nightly)', ['analytics.mv_sellout_monthly']],
      // ⚠️ EL POBLADO INICIAL DE ESTA MV CUESTA 6 h 15 min. El refresco diario NO.
      //
      // Medido el 2026-09-23/24, y la distinción importa porque yo mismo la confundí primero y
      // dejé escrita acá la conclusión equivocada ("no cabe en la ventana nocturna"):
      //
      //   · `REFRESH` PLANO desde VACÍA ... **6 h 15 min** (20:23 → 02:38), 4,584,247 filas.
      //     Es el camino que toma el loop cuando `relispopulated` es falso, o sea después de un
      //     `CREATE MATERIALIZED VIEW … WITH NO DATA`. Se paga UNA vez.
      //   · `REFRESH CONCURRENTLY` nocturno ... cierra `ok`. El historial de
      //     `analytics.cron_run_log` lo tiene bien los días 13, 14, 16, 17, 18, 19, 20, 21, 22
      //     y 24 de septiembre. **Faltó UNO: el 23** — el día del corte de producción a `md`.
      //
      // ⛔ Lo que parecía una espiral de fallos era un solo día perdido. Un latido de 37 h se
      //   lee igual que "lleva días sin cerrar", y no es lo mismo.
      //
      // ⚠️ Y NO SE SABE cuánto tarda el nocturno: el latido escribe `started_at` y `finished_at`
      //   con el MISMO `now()` al terminar, así que `cron_run_log` muestra `0.0 min` para todas
      //   las corridas. Eso no es una medición de cero, es la AUSENCIA de medición — y hace
      //   invisible que un refresco se esté degradando. Deuda con nombre: el latido tiene que
      //   marcar el inicio al arrancar, no al cerrar.
      //
      // Dónde está el costo del poblado, para cuando haya que tocarlo: el `LEFT JOIN` por CINCO
      // columnas contra `analytics.v_kepler_ticket_count`, que **no es matvista sino VISTA** —
      // se recalcula entera leyendo el ODS crudo con operadores de expresión regular, contra las
      // 791,548 filas de `mv_kepler_sales_daily`. Y la MV guarda TODA la historia (4.58 M filas,
      // 2025 + 2026), de la que sólo el **1.14 %** cambia en una semana.
      ['analytics.mv_sales_blended', 'analytics_refresh_blended', 'Refresh MV blend consolidado (nightly)',
        ['analytics.mv_wincaja_sales_daily', 'analytics.mv_kepler_sales_daily']],
      // [KX.5] El PELDAÑO COBRADO por sucursal × SKU (max `kdm2.c58`, ventana 365 d). No deriva de
      // ninguna otra MV: sale directo del ODS, así que `deps` va vacío. Se materializa por COSTO
      // (~38 s de agregación sobre 4M renglones) porque no puede vivir dentro de
      // `v_warehouse_box_factor`, que la leen la existencia, compras y el sell-out.
      // ⚠️ Su umbral está registrado en `CRON_JOBS` (`analytics_refresh_sold_rung`): sin eso el
      // sensor cae en `cfg ? classify : 'ok'` y una MV parada se vería VERDE (lección OBS.1).
      ['analytics.mv_kepler_sold_rung', 'analytics_refresh_sold_rung', 'Refresh MV peldaño cobrado (nightly)', []],
      // [PQ.40] La gemela del lado de COMPRA (max/peldaños de `kdm2.c58` en X-A-20/35, 365 d). La lee
      // `v_product_box_factor`: donde la ficha de Kepler no trae caja y Kepler compra en UN solo
      // peldaño, ése es el factor. `deps` vacío: sale directo del ODS. Poblado medido: 3.5 s.
      // ⚠️ Su umbral está en `CRON_JOBS` (`analytics_refresh_bought_rung`): sin él una MV parada se
      // vería VERDE (OBS.1), y un producto que empezó a comprarse por caja seguiría como pieza.
      ['analytics.mv_kepler_bought_rung', 'analytics_refresh_bought_rung', 'Refresh MV peldaño comprado (nightly)', []],
      // [IC.10] Roll-forward entre conteos fisicos: lo contado antes + entradas - salidas contra
      // lo contado despues. `deps` vacio: sale directo del ODS, no de otra MV.
      //
      // ⛔ Va ACA y no en el array de 15 min por dos razones medidas. La primera es el costo:
      // el poblado inicial tardo **292.9 s**, y el pool admin es 0-2 -- ocuparlo cinco minutos
      // en horario habil es lo que ya devolvio 2.6 min por request de sell-out una vez. La
      // segunda es que NO HACE FALTA mas seguido: sus pares son conteo-a-conteo CERRADOS, y
      // Kepler cuenta cada tres meses. Un refresco diario ya es holgado.
      //
      // ⚠️ Su umbral esta registrado en `CRON_JOBS` (`analytics_refresh_count_rollforward`).
      // Sin esa fila el sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE --
      // y esta MV parada es peor que la mayoria: la pantalla de Conciliacion seguiria
      // mostrando la merma del trimestre pasado como si fuera la de este.
      ['analytics.mv_erp_count_rollforward', 'analytics_refresh_count_rollforward',
        'Refresh MV roll-forward de conteos (nightly)', []],
      // [IC.12] El descuadre del conteo físico + el peldaño del costo declarado. `deps` vacío:
      // sale de `v_erp_physical_count_variance` (vista, no MV) y del ODS.
      //
      // ⛔ Va en el lote NOCTURNO por las dos razones medidas: el poblado cuesta **92 s** (el CTE
      // del testigo recorre todos los `N-A-45` de la historia) y el pool admin es 0-2; y no hace
      // falta más seguido, porque Kepler emite un conteo cada TRES MESES.
      //
      // ⚠️ Su umbral está en `CRON_JOBS` (`analytics_refresh_count_variance`). Sin esa fila el
      // sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Y acá la MV
      // parada no vacía la pantalla: la deja publicando el descuadre del trimestre anterior.
      ['analytics.mv_erp_physical_count_variance', 'analytics_refresh_count_variance',
        'Refresh MV descuadre de conteos (nightly)', []],
      // [EXP.1b] Las señales del descuadre por SKU — la LLAVE que une Diferencias con el
      // roll-forward, el historial, la demanda y las órdenes de entrada.
      //
      // ⭐ `deps` NO está vacío, y es la única entrada de este bloque donde importa: esta MV LEE
      // las dos de arriba. Van antes en el array, pero **ordenar no es depender** (ADR-056): sin
      // declararlo, si el roll-forward falla esta MV se materializa igual, con `rf_veredicto` en
      // NULL para todo — y un NULL en ese campo se clasifica como `no_medido`, o sea que la
      // pantalla diría «falta un testigo» en vez de «el refresco se cayó». Exactamente el fallo
      // que VP.1 midió en el sell-out.
      //
      // Poblado medido contra prod: ~50 s sobre 20,849 pares. Nocturno por la misma razón que
      // las dos de arriba: Kepler cuenta cada tres meses.
      //
      // ⚠️ Su umbral está en `CRON_JOBS` (`analytics_refresh_count_signals`).
      ['analytics.mv_erp_count_line_signals', 'analytics_refresh_count_signals',
        'Refresh MV señales del descuadre (nightly)',
        ['analytics.mv_erp_physical_count_variance', 'analytics.mv_erp_count_rollforward']],
      // `[RA.PM]` La autopsia de la compra: lo comprado contra lo que volvió a salir.
      //
      // ⛔ NOCTURNA sin discusión: el poblado cruza DOS vistas derivadas del ODS
      // (`erp_goods_receipts` ⋈ `erp_goods_receipt_lines`) y las dos se re-derivan. Medido contra
      // prod: ~5 min a 180 días, y a 365 se pasa de 10. Esa es justamente la razón de que sea
      // matvista y no vista — la consulta en vivo no entra ni de lejos en el piso de 500 ms.
      //
      // `deps` VACÍO a propósito: lee vistas del ODS y `replenishment_plan`, no otra MV.
      //
      // ⚠️ Su umbral va en `CRON_JOBS` (`analytics_refresh_purchase_postmortem`). Sin esa fila el
      // sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Y acá parada no
      // vacía la pantalla: la deja publicando la foto de ayer como si fuera la de hoy, que es peor.
      ['analytics.mv_purchase_postmortem', 'analytics_refresh_purchase_postmortem',
        'Refresh MV autopsia de la compra (nightly)', []],
      // [PR.D5] El universo elegible para experimentos de precio. `deps` VACIO a proposito:
      // sale de `analytics.v_price_psychology`, que es una vista sobre el ODS, no de otra MV.
      //
      // Se materializa por COSTO, y el costo estaba medido: el disenador tardaba **104,911 ms**
      // porque corre la misma lectura una vez por estrato, y porque FILTRAR esa vista la vuelve
      // **280x mas lenta** (210 ms entera, 59,149 ms con los filtros puestos). El poblado cuesta
      // ~2 s; la lectura indexada, milisegundos.
      //
      // ⚠️ Nocturno y no cada 15 min, con razon: lo que esta MV publica es **que celda es
      // elegible**, y la elegibilidad excluye por construccion las celdas cuyo precio cambia.
      // Lo que sobrevive es estable, asi que un dia de atraso no mueve `precio_antes`.
      //
      // ⚠️ Su umbral esta en `CRON_JOBS` (`analytics_refresh_price_experiment_universe`). Sin esa
      // fila el sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Y aca
      // el modo de falla no es una pantalla vacia: es un experimento disenado sobre el universo
      // de la semana pasada, que se ve exactamente igual de valido que uno correcto.
      ['analytics.mv_price_experiment_universe', 'analytics_refresh_price_experiment_universe',
        'Refresh MV universo de experimentos de precio (nightly)', []],
      // [WMS-BI.4.3] Copia cacheada del resolvedor de unidad (`analytics.v_unit_truth`, ADR-057).
      // `deps` vacío a propósito: NO deriva de otra MV, sale de la vista canónica, que a su vez
      // sale del ODS. Se materializa por COSTO: medido con EXPLAIN contra prod, el join vivo
      // descartaba 8,981,845 filas para devolver 50 en /almacen/analisis-bi (1,420 ms → 170 ms
      // sobre la ventana de 30 d). La MV es `SELECT *` de la vista: una copia, no una segunda
      // definición.
      // ⚠️ Su umbral está registrado en `CRON_JOBS` (`analytics_refresh_unit_truth`): sin eso el
      // sensor cae en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (lección OBS.1). Y acá
      // no es cosmético: cuando envejece, un producto cuya unidad base cambió sigue publicándose
      // con la anterior, y la unidad es justo lo que ADR-057 existe para no adivinar.
      ['analytics.mv_unit_truth', 'analytics_refresh_unit_truth', 'Refresh MV verdad de unidad (nightly)', []],
      // [CGU.6] Costo logistico atribuido por guia. `deps` vacio: deriva de dos vistas que salen
      // de `expense_entries` y del ODS, no de otra MV.
      // ⚠️ Esta ADEMAS en el array de 30 min, y esa duplicidad es el punto: el embarque es dato
      // del dia en curso, asi que necesita refrescarse seguido, pero aquel array escribe UN latido
      // AGREGADO (`analytics_refresh`) y el umbral `analytics_refresh_guide_cost` quedaria
      // registrado sin nadie que lo escriba = ROJO permanente, que entrena a ignorar el tablero
      // igual que un verde falso. El loop nocturno es el unico que lleva llave POR MV. Precio: un
      // refresco redundante de 7.2 s al dia. Mismo arreglo que `mv_unit_truth`.
      ['analytics.mv_logistics_guide_cost', 'analytics_refresh_guide_cost',
        'Refresh MV costo por guia (nightly)', []],
      // [SD-PAY] Condición de pago (credito/contado) por canal. `deps` vacío: deriva directo del ODS
      // (kdm1 header total c16 + kdud días c16). Aditiva — no la lee el linaje principal. ⚠️ Su umbral
      // vive en `CRON_JOBS` (`analytics_refresh_payment_terms`): sin eso el sensor cae en `cfg ? classify : 'ok'`
      // y una MV parada se ve VERDE (OBS.1) — y acá el crédito vencido depende de que esté fresca.
      ['analytics.mv_sales_payment_terms', 'analytics_refresh_payment_terms', 'Refresh MV condición de pago (nightly)', []],
      // [CE.0] Actividad de venta (impuesto observado + unidades BASE) que pesa el costo estándar.
      // `deps` vacío: sale directo del ODS. Se materializa por COSTO — `kdm2` son 4.7M filas /
      // 2.16 GB SIN índice por fecha, y agregar 30 días cuesta 3.5 s medidos contra el gate de 1 s.
      // ⚠️ Su umbral vive en `CRON_JOBS` (`analytics_refresh_standard_cost`): sin eso el sensor cae
      // en `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Y acá no es cosmético: la
      // ventana de la MV ES la ventana que la pantalla rotula «30 días».
      ['analytics.mv_kepler_standard_cost_activity', 'analytics_refresh_standard_cost', 'Refresh MV actividad del costo estándar (nightly)', []],
      // [CE.11] Que MOVIMIENTO dejo el costo del ERP donde esta. `deps` vacio: sale del ODS.
      // Se materializa porque el barrido de kdm2 para documentos que NO son venta no tiene indice
      // (los dos que hay son parciales sobre c2='U'); medido, 2.1 s — barato de noche, caro con
      // un gate de 1 s. ⚠️ Umbral en `CRON_JOBS` (`analytics_refresh_cost_origin`): sin el, una MV
      // parada se ve VERDE (OBS.1), y acá eso seria la pantalla explicando con un movimiento viejo.
      ['analytics.mv_kepler_cost_origin', 'analytics_refresh_cost_origin', 'Refresh MV origen del costo (nightly)', []],
      /**
       * `[PP.0]` La ventana OBSERVADA del pronto pago. `deps` vacío: sale del ODS, no cuelga de
       * ninguna otra matvista.
       *
       * ⚠️ Nocturno y no en el ciclo de 30 min porque la derivación cruza `kdm1 x kdxf x kdxe`
       * sobre 12 meses y tarda **22-25 s** medidos en prod. Lo que calcula es historia de un año:
       * no se mueve de una hora a otra, así que pagar eso cada media hora sería tirar el tiempo.
       *
       * ⛔ Umbral en `CRON_JOBS` (`analytics_refresh_prompt_discount`): sin él una MV parada se ve
       * VERDE (OBS.1) — y acá eso sería Tesorería leyendo una fecha límite que ya caducó.
       */
      ['analytics.mv_supplier_prompt_discount', 'analytics_refresh_prompt_discount',
        'Refresh MV ventana de pronto pago (nightly)', []],
      // [NP.13] Productos nuevos, SOLO KEPLER. Además del ciclo de 30 min (array `MVS`), va aquí,
      // justo DESPUÉS de `mv_kepler_sales_daily`: su corte es lo que esa matvista ya tiene cerrado,
      // así que refrescarla enseguida mueve la historia al día de hoy. Depende sólo de la pierna
      // Kepler (Wincaja quedó fuera por pedido). ⚠️ Umbral en `CRON_JOBS`
      // (`analytics_refresh_new_products`): sin él una MV parada se ve VERDE (OBS.1).
      ['analytics.mv_new_products', 'analytics_refresh_new_products', 'Refresh MV productos nuevos (nightly)',
        ['analytics.mv_kepler_sales_daily']],
      /**
       * ⭐⭐ `[PR.R1]` EL ÁRBITRO DEL COSTO. La MV que decide si el margen de toda la Suite
       * es una medición o un espejo del markup.
       *
       * ⛔ Se aplicó el 2026-09-29 (`20260929120000_mv_erp_margin_daily.js`) y **quedó fuera de
       * este array**. Medido ese mismo día: `relispopulated = false` — creada `WITH NO DATA` y
       * **sin ningún carril que la llenara nunca**. Correr el primer `REFRESH` a mano no
       * alcanzaba: sin esta línea se quedaba vieja para siempre.
       *
       * Por qué importa, medido sobre celdas IDÉNTICAS (90,328 comunes, la venta cuadra al 0.1%):
       *   · el costo publicado subdeclara el margen **4.26 pp**
       *   · spread del MISMO sku entre plazas: **0.0034 pp** con el álgebra contra **2.957 pp**
       *     con este árbitro — un margen `m/(1+m)` NO PUEDE tener spread, por construcción
       *   · y Kepler pasó de 12.7 % de la venta en enero a **79.1 % en septiembre**: la porción
       *     que no puede arbitrar el precio CRECE cada mes
       *
       * `deps` vacío: sale directo del ODS, no deriva de otra MV.
       *
       * ⚠️ El PRIMER refresh NO cabe en un timeout corto — medido en su propia migración:
       * 30 d = 20.1 s · 90 d = 47.1 s · 180 d = 74.3 s · **400 d > 300 s** (crece superlineal).
       * Nace `WITH NO DATA`, así que el loop la detecta por `relispopulated` y hace el poblado
       * inicial SIN `CONCURRENTLY`. Ese primero va en ventana, una vez.
       *
       * ⚠️ Su umbral va en `CRON_JOBS` (`analytics_refresh_erp_margin`) o el sensor cae en
       * `cfg ? classify : 'ok'` y una MV parada se ve **VERDE** (OBS.1, la lección que este
       * archivo ya documenta tres veces).
       */
      ['analytics.mv_erp_margin_daily', 'analytics_refresh_erp_margin', 'Refresh MV árbitro de costo (nightly)', []],
      /**
       * `[MR.9.1]` La otra mitad del margen contra el costo estándar: el MAYOREO (`U-D-8`), donde
       * `c62` viene vacío, costeado con la ficha (`kdii.c77`). Va JUSTO DESPUÉS del árbitro porque
       * `v_margin_standard_daily` suma las dos y tienen que cubrir el mismo corte (refrescadas lejos
       * una de otra, la venta de mayoreo de la tarde quedaría en una y no en la otra).
       *
       * ⭐ `deps` lleva al árbitro aunque lea del ODS: si el árbitro falló, la vista combinada ya
       * mezcla piernas, y refrescar sólo ésta lo empeora (ordenar no es depender, ADR-056).
       * Medido: 3.8 s a 400 d. ⚠️ Umbral en `CRON_JOBS` (`analytics_refresh_erp_margin_ficha`) o una
       * MV parada se ve VERDE (OBS.1).
       */
      ['analytics.mv_erp_margin_ficha_daily', 'analytics_refresh_erp_margin_ficha',
        'Refresh MV costo estándar de mayoreo (nightly)', ['analytics.mv_erp_margin_daily']],
      /**
       * `[CAT-COSTO.6]` Los tres costos de Kepler (estándar · último XA2001 · promedio del kardex)
       * por sucursal × producto: la fuente única de Compras › Catálogo › Costos. Sale directo del
       * ODS → `deps` vacío. Medido: ~11 s el cuerpo completo (87,070 fichas). Nace `WITH NO DATA`:
       * el loop lo detecta por `relispopulated` y el primer poblado va sin `CONCURRENTLY`.
       * ⚠️ Umbral en `CRON_JOBS` (`analytics_refresh_kepler_costos`) o una MV parada se ve VERDE.
       */
      ['analytics.mv_kepler_costos', 'analytics_refresh_kepler_costos',
        'Refresh MV tres costos de Kepler (nightly)', []],
      /**
       * `[CAT-COSTO.9]` La historia por día de los tres costos (puntos de cambio con vigencia).
       * Paso previo en `AJUSTES_REFRESCO`: la foto del estándar de hoy. Sale del ODS + esa foto →
       * `deps` vacío. Medido: ~35 s el cuerpo completo. ⚠️ Umbral en `CRON_JOBS`
       * (`analytics_refresh_kepler_costos_cambios`): sin él una MV parada se ve VERDE, y aquí eso
       * sería además una foto de la ficha que dejó de tomarse.
       */
      ['analytics.mv_kepler_costos_cambios', 'analytics_refresh_kepler_costos_cambios',
        'Refresh MV historia de costos de Kepler (nightly)', []],
      /**
       * ⛔ `[PR.S2.1]` La cascada agregada al grano (sucursal, sku). **Se materializó el
       * 2026-09-30 y quedó fuera de este array** — el mismo defecto que el comentario de arriba
       * documenta para `mv_erp_margin_daily`, repetido por mí tres párrafos después de leerlo.
       *
       * Una matvista que nadie refresca no se ve rota: se ve **igual**, publicando el descuento
       * por cliente del día que se creó. `deps` vacío: sale de `v_price_waterfall`, que sale
       * del ODS.
       */
      ['analytics.mv_price_waterfall_sku', 'analytics_refresh_price_waterfall',
        'Refresh MV cascada de precio por SKU (nightly)', []],
      /**
       * ⭐⭐ `[PR.S2.4]` Las 28 señales del motor de margen, al grano de decisión.
       *
       * Se materializa por un costo **medido**, no por costumbre: la consulta que hace una
       * pantalla —`WHERE sucursal + ORDER BY + LIMIT 50`— pasó de **1,622 ms** con 16 señales a
       * **118,754 ms** con 28. No es volumen, es el `LIMIT`: con 14 joins el planner apuesta a
       * un plan de arranque rápido y pierde. El barrido completo sí está bien (2.9 s), así que
       * refrescarla es barato.
       *
       * ⭐ `deps` NO está vacío, y es lo que separa *ordenar* de *depender* (ADR-056): la vista
       * de señales LEE estas tres matvistas. Si una no se refrescó, publicar señales igual
       * mezclaría una pierna de hoy con dos de ayer, y la mezcla no se ve — se ve completa.
       *
       * ⚠️ Su umbral vive en `CRON_JOBS` (`analytics_refresh_price_signals`) o el sensor cae en
       * `cfg ? classify : 'ok'` y una MV parada se ve VERDE (OBS.1). Acá eso sería el motor
       * proponiendo precios con el costo, el inventario y la fuga de hace semanas.
       */
      /**
       * `[PR.X4]` La historia de precio del expediente del SKU: los cambios limpios y el
       * event-study. Se materializan por un costo MEDIDO -- filtradas por un par tardaban
       * 3,166 ms y 6,925 ms porque el predicado no baja y los CTE barren la bitacora entera
       * (573,262 filas) y la serie de ventas (836,703). Con la matvista son 3 ms y 1 ms.
       *
       * ⭐ Son hechos PASADOS: un cambio de precio de julio no cambia durante el dia. Por eso
       * el nocturno alcanza y materializarlas no congela nada que importe.
       *
       * ⚠️ Sus umbrales viven en `CRON_JOBS` o el sensor cae en `cfg ? classify : 'ok'` y una MV
       * parada se ve VERDE (OBS.1) -- y aca eso seria la ventana contando una historia que se
       * detuvo, sin decirlo.
       */
      ['analytics.mv_sku_price_events', 'analytics_refresh_sku_price_events',
        'Refresh MV cambios de precio por SKU (nightly)', []],
      ['analytics.mv_sku_price_response', 'analytics_refresh_sku_price_response',
        'Refresh MV event-study de precio (nightly)', ['analytics.mv_sku_price_events']],
      ['analytics.mv_price_signals', 'analytics_refresh_price_signals',
        'Refresh MV señales de precio (nightly)',
        ['analytics.mv_price_waterfall_sku', 'analytics.mv_erp_count_rollforward',
          'analytics.mv_kepler_standard_cost_activity']],
      /**
       * `[PF.8]` Las piezas de los tres márgenes por producto (Compras › Catálogo › Productos), 30 días
       * cerrados. Sale directo del ODS (`deps` vacío). Medido en prod: 15–17 s, 27,315 filas. Si no se
       * refresca, la API lo ve en `hasta` y calcula en vivo (lo declara). ⚠️ Umbral en `CRON_JOBS`
       * (`analytics_refresh_product_margins`) o una MV parada se ve VERDE (OBS.1).
       */
      ['analytics.mv_product_margins_30d', 'analytics_refresh_product_margins',
        'Refresh MV márgenes por producto 30 d (nightly)', []],
    ] as const) {
      const start = Date.now();
      let ok = false;
      let errMsg: string | null = null;
      try {
        const rotas = deps.filter((d) => fallidas.has(d));
        if (rotas.length) {
          // NO se refresca: mejor servir el rollup de ayer —viejo pero COHERENTE, y su latido lo
          // declara— que uno de hoy mezclando una pierna de ayer con otra de hoy. La frescura se
          // declara (VP.0.3); la incoherencia no se ve.
          throw new Error(`dependencia sin refrescar: ${rotas.join(', ')} — se omite para no mezclar piernas`);
        }
        const found = (
          await admin.raw(`SELECT relkind, relispopulated FROM pg_class WHERE oid = ?::regclass`, [mv])
        ).rows;
        const arbitro = MANTENIDAS_POR_EVENTO[mv];
        if (arbitro && found.length && found[0].relkind === 'r') {
          const r = (await admin.raw(`SELECT ${arbitro}() AS r`)).rows?.[0]?.r;
          if (!r?.ok) throw new Error(`mantenida por evento y NO sana: ${JSON.stringify(r ?? null)}`);
          ok = true;
          this.logger.log(`Árbitro ${mv} (${Date.now() - start}ms, source=cron-nightly): ${JSON.stringify(r)}`);
        } else if (!found.length || found[0].relkind !== 'm') {
          // [VP.1.3] Antes acá había un `continue` que saltaba ANTES del latido: una MV borrada o
          // renombrada no dejaba fila en `cron_runs` y sólo rastro en nivel `debug`. Ni error ni
          // latido: silencio, que en el tablero se lee igual que "nunca corrió". Se trata como falla.
          throw new Error(`no es materialized view (relkind=${found.length ? found[0].relkind : 'missing'})`);
        } else {
          const concurrently = found[0].relispopulated ? 'CONCURRENTLY ' : '';
          const arranque = new Date();
          await this.refrescarMv(admin, mv, concurrently);
          await this.sellarRefresco(admin, mv, arranque, Date.now() - arranque.getTime());
          await admin.raw(`ANALYZE ${mv}`);
          ok = true;
          this.logger.log(
            `Refreshed ${mv} (${Date.now() - start}ms, source=cron-nightly${concurrently ? '' : ', initial populate'})`,
          );
        }
      } catch (e: any) {
        errMsg = e.message || String(e);
        fallidas.add(mv); // lo que dependa de ésta no se refresca sobre datos a medias
        this.logger.error(`Refresh ${mv} (nightly) failed: ${errMsg}`);
      }
      // Heartbeat → Salud BD (grupo Crons), job propio para no pisar el del cron de 15 min.
      try {
        const MEGA = '00000000-0000-0000-0000-00000000d01c';
        await admin('analytics.cron_runs')
          .insert({
            tenant_id: MEGA, job_key: jobKey, label,
            /**
             * ⛔ [PR.R0] `last_start` ERA `now()` — el MISMO instante que `last_finish`.
             *
             * El comentario de abajo cuenta que se arregló que `last_start` **se actualizara**
             * (antes quedaba congelado en la 1ª corrida). Pero se arregló estampándolo con
             * `now()` AL CERRAR, así que quedó **fresco y sin significado**: `last_finish −
             * last_start = 0` para todas las corridas, y `duration_ms` nunca se escribía.
             *
             * Medido contra prod el 2026-09-29: **14 de 52 jobs con `duration_ms = NULL`**, y son
             * exactamente los `analytics_refresh_*` de este archivo. O sea que **la duración de la
             * ventana nocturna NUNCA se midió** — y es la ventana donde va a entrar el panel de
             * precios. Agregarle carga sin medirla es cómo las 03:00 se vuelven las 09:00.
             *
             * ⭐ La lección: que una columna de reloj se ACTUALICE no es lo mismo que que MIDA.
             */
            last_start: new Date(start), last_finish: admin.fn.now(),
            duration_ms: Date.now() - start,
            status: ok ? 'ok' : 'error', rows_affected: ok ? 1 : 0,
            error: errMsg ? errMsg.slice(0, 500) : null, host: 'api', updated_at: admin.fn.now(),
          })
          .onConflict(['tenant_id', 'job_key'])
          // ⚠️ `last_start` VA en el merge. Sin él sólo se escribe en el INSERT y queda congelado en
          // la fecha de la primera corrida: medido el 2026-09-12, este job y `db_health_scan`
          // mostraban `last_start = 2026-07-31` con `last_finish` de ese mismo día — seis semanas de
          // "muerto" en un cron que corría cada 15 min. Un tablero (o un auditor) que ordene por
          // `last_start` reporta un falso positivo; acá pasó.
          .merge(['label', 'last_start', 'last_finish', 'duration_ms', 'status', 'rows_affected',
            'error', 'host', 'updated_at']);
      } catch { /* heartbeat no debe romper el refresh */ }
    }
  }

  /**
   * Refresh manual disparado por endpoint. Devuelve resultado por MV.
   */
  async refreshAll(source: 'cron' | 'manual' = 'manual'): Promise<{
    refreshed_at: string;
    results: Array<{ mv: string; ok: boolean; ms?: number; error?: string }>;
  }> {
    if (!this.adminKnex) {
      throw new Error(
        'KNEX_NEW_DB_ADMIN no disponible (DATABASE_URL_NEW no seteado en env). No se puede refrescar analytics.*',
      );
    }
    this.isRefreshing = true;
    const results: Array<{ mv: string; ok: boolean; ms?: number; error?: string; skipped?: boolean }> = [];
    const now = Date.now();
    // El MV de wincaja NO va en el cron de 15 min (MVS) pero SÍ en el refresh MANUAL, para que el botón
    // "Refresh" lo pueble on-demand — p.ej. la 1ª vez tras aplicar la migración (nace WITH NO DATA) sin
    // esperar al cron nocturno de 06:20. El loop ya maneja WITH NO DATA (REFRESH inicial no-CONCURRENTLY).
    type MvEntry = { name: string; requires_fdw?: boolean; everyMin?: number; offsetMin?: number };
    const list: MvEntry[] = source === 'manual'
      ? [...MVS,
         { name: 'analytics.mv_wincaja_sales_daily' },
         { name: 'analytics.mv_kepler_sales_daily' },
         { name: 'analytics.mv_sellout_monthly' },
         { name: 'analytics.mv_sales_blended' }]
      : MVS;
    try {
      for (const entry of list) {
        const mv = entry.name;

        // [DB-MEM.5] Cadencia propia. El cron dispara cada 15 min; una MV con `everyMin` sólo se
        // refresca en los ticks que le tocan. Se mide contra el minuto del DÍA (no del reloj de
        // pared del proceso) para que el patrón sea estable entre reinicios: con `everyMin: 120`
        // toca en :00 de las horas pares, siempre las mismas.
        // ⚠️ El refresh MANUAL ignora esto a propósito: el botón está para forzar, y quien lo
        // aprieta espera ver su dato actualizado, no una explicación de cadencias.
        // [NP.14] Una matvista VACÍA no espera su cadencia: se puebla en el primer tick.
        if (source !== 'manual' && entry.everyMin && entry.everyMin > 15) {
          const d = new Date();
          const minutoDelDia = d.getHours() * 60 + d.getMinutes();
          // `[OPS.MV.1]` `offsetMin` corre el turno: con 15, una de 30 min toca en :15 y :45 en vez de
          // :00 y :30. Medido en prod el 2026-12-11 (pg_stat_statements, 3.5 dias): a las :00 y :30 se
          // encadenaban ~180 s de REFRESH y a las :15 y :45 ~17 s; todo el pico caia junto, encima del
          // trafico. Se mueven las que no leen ni son leidas por otra del mismo turno (pg_depend).
          const enTurno = (((minutoDelDia - (entry.offsetMin ?? 0)) % entry.everyMin) + entry.everyMin) % entry.everyMin;
          if (enTurno >= 15 && !(await this.estaVacia(mv))) {
            this.logger.debug(`Skip ${mv}: cadencia propia de ${entry.everyMin} min`);
            results.push({ mv, ok: true, skipped: true });
            continue;
          }
        }

        // FDW health gate: si una corrida previa marcó el FDW como caído,
        // saltamos las MVs que lo requieren hasta que pase la ventana.
        if (entry.requires_fdw && this.fdwUnhealthyUntil > now) {
          const minutesLeft = Math.ceil((this.fdwUnhealthyUntil - now) / 60_000);
          this.logger.debug(
            `Skip ${mv}: FDW marcado unhealthy hasta hace ${minutesLeft} min restantes`,
          );
          results.push({ mv, ok: false, skipped: true, error: 'fdw_unhealthy' });
          continue;
        }

        const start = Date.now();
        try {
          // relkind: solo 'm' (materialized view) es refrescable. En prod el
          // hotfix convirtió catalog.products_top_sellers en TABLA + public.* en
          // VIEW normal (sincronizadas manualmente desde el ERP). Refrescar una
          // vista/tabla tira "is not a table or materialized view". Si no es MV,
          // saltamos sin error: su data llega por sync externo, no por REFRESH.
          // relispopulated: CONCURRENTLY exige que la MV ya esté poblada al menos
          // una vez (WITH NO DATA → false). Si no, REFRESH normal primero.
          const found = (
            await this.adminKnex.raw(
              `SELECT relkind, relispopulated FROM pg_class WHERE oid = ?::regclass`,
              [mv],
            )
          ).rows;
          if (!found.length || found[0].relkind !== 'm') {
            const kind = found.length ? found[0].relkind : 'missing';
            this.logger.debug(
              `Skip ${mv}: no es materialized view (relkind=${kind}) — data por sync externo, no por REFRESH.`,
            );
            results.push({ mv, ok: true, skipped: true });
            continue;
          }
          const concurrently = found[0].relispopulated ? 'CONCURRENTLY ' : '';
          const arranque = new Date();
          await this.refrescarMv(this.adminKnex, mv, concurrently);
          await this.sellarRefresco(this.adminKnex, mv, arranque, Date.now() - arranque.getTime());
          // ANALYZE post-refresh: REFRESH reemplaza los datos pero no actualiza las stats del
          // planner. En MVs de grano fino (p.ej. mv_wincaja_sales_daily ~99k filas/mes) sin stats
          // frescas el planner elige un plan catastrófico al leerlas (verificado: timeout vs 739ms
          // con ANALYZE). Barato para las MVs chicas; `mv` sale de MVS (no user input).
          await this.adminKnex.raw(`ANALYZE ${mv}`);
          const ms = Date.now() - start;
          this.logger.log(
            `Refreshed ${mv} (${ms}ms, source=${source}${concurrently ? '' : ', initial populate'})`,
          );
          results.push({ mv, ok: true, ms });
        } catch (e: any) {
          const msg = e.message || String(e);
          // Detectar fallos del FDW para marcar unhealthy y no reintentar
          // cada 15 min (sino cada tick ata una conexión esperando timeout).
          const isFdwDown =
            entry.requires_fdw &&
            /could not connect to server|connection to server.*failed|no route to host|ETIMEDOUT/i.test(
              msg,
            );
          if (isFdwDown) {
            this.fdwUnhealthyUntil = Date.now() + 30 * 60_000;
            this.logger.warn(
              `Refresh ${mv} skip: FDW unreachable. No reintentaremos por 30 min. (${msg.slice(0, 120)})`,
            );
          } else {
            this.logger.error(`Refresh ${mv} failed: ${msg}`);
          }
          results.push({ mv, ok: false, error: msg });
        }
      }
    } finally {
      this.isRefreshing = false;
    }
    // Heartbeat → Salud BD (grupo Crons). error si alguna MV real falló (no skip).
    try {
      const failed = results.filter((r) => !r.ok && !r.skipped);
      const ok = results.filter((r) => r.ok && !r.skipped).length;
      const MEGA = '00000000-0000-0000-0000-00000000d01c';
      await this.adminKnex!('analytics.cron_runs')
        .insert({
          tenant_id: MEGA, job_key: 'analytics_refresh', label: 'Refresh MVs analytics',
          // [PR.R0] mismo arreglo que el latido nocturno: `now` es el arranque REAL de la pasada.
          last_start: new Date(now), last_finish: this.adminKnex!.fn.now(),
          duration_ms: Date.now() - now,
          status: failed.length ? 'error' : 'ok', rows_affected: ok,
          error: failed.length ? failed.map((f) => f.mv).join(', ').slice(0, 500) : null,
          host: 'api', updated_at: this.adminKnex!.fn.now(),
        })
        .onConflict(['tenant_id', 'job_key'])
        // ⚠️ `last_start` VA en el merge — ver la nota del otro heartbeat de este archivo.
        .merge(['label', 'last_start', 'last_finish', 'duration_ms', 'status', 'rows_affected',
          'error', 'host', 'updated_at']);
    } catch { /* heartbeat no debe romper el refresh */ }
    return { refreshed_at: new Date().toISOString(), results };
  }
}
