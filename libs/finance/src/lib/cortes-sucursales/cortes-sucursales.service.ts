import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  TenantKnexService, TenantContextService, ScopeService, branchName,
  ligarPorCaptura, llaveTurnoFechado, type ConteoFechado, type TurnoFechado,
} from '@megadulces/platform-core';
import type {
  CobroLlegada, CorteMedioCobro, CortesAlcance, CortesLlegadaAnexo, CortesSucursalesResponse, FacturasContadoResponse,
} from '@megadulces/contracts';
import { SQL_FACTURAS_CONTADO, armarFacturas, facturaDeContado, parametrosFacturas, type FacturaCruda } from './facturas-de-contado';
import { armarRespuesta, type ConteoCajeroCrudo, type ConteoFueraCrudo, type CorteCrudo } from './cortes-sucursales.engine';
import {
  SQL_LLEGADA, clasificarLlegada, llaveDeDocumento, llaveDeposito, parametrosLlegada, type EvidenciaCruda,
} from './llegada-al-banco';
import { SQL_VENTA_TURNO, anexarLlegadaYVenta, anexoDeLaRespuesta, type VentaTurnoCruda } from './llegada-del-corte';

/**
 * `[CSU.1]` Cortes/Sucursales — lectura pura sobre el ODS, sin importer (derive-no-copy).
 *
 *  · Corte  = `kepler_ods.kdue` cargo (`c29='C'`) del cliente `CONTADO`, grupo 23 tipo 1
 *             ("Corte de Caja POS"). `c7` fecha, `c11` importe, `c16` = `Caja <caja>-<folio>`.
 *  · Cobros = aplicaciones VIGENTES (`analytics.kepler_kdm5_vigente`: kdm5 sin documentos cancelados,
 *             `[CSU.11]`) cuyo cargo es el corte (`c8='D'`, `c9=23`, `c10=1`, `c11` = folio del corte).
 *             Forma de pago y concepto de `analytics.erp_collections`.
 *  · Arqueo = `analytics.cash_cuts` por (sucursal, caja, folio). ⚠️ El folio de arqueo se REPITE
 *             entre fechas (Hidalgo caja 1 folio 93 aparece 22-sep, 28-sep y 2-oct): se casa con
 *             la fecha más cercana dentro de ±3 días, nunca con cualquiera.
 *  · `[CSU.7]` Devoluciones = `kepler_ods.kdm1` notas de crédito POS (`U-A-21-1` fiscal, `U-A-25-1`
 *             no fiscal) no canceladas, ligadas al turno por `c81` (caja) + `c80` (folio de turno)
 *             y ±1 día. El corte ya las resta; el arqueo no — el motor juzga contra el neto.
 *
 * Costo medido en prod (2026-10-05): un mes completo, 106 cortes, 630-750 ms en caliente; casi todo
 * el tiempo es la vista analytics.erp_collections (forma de pago del cobro).
 * Replica cruzada (un corte de otra plaza en la replica de esta): medido 0 en las 8 sucursales;
 * igual se filtra c1 = sucursal para que el dia que aparezca no fabrique un corte fantasma.
 * `kepler_ods.*` no tiene tenant ni RLS; `analytics.*` sin RLS → filtro tenant explícito.
 *
 * `[CSU.6]` ALCANCE POR SUCURSAL (decisión de Francisco, 2026-10-05): Finanzas ve todas;
 * encargados y auxiliares de tienda, sólo la suya. Lo resuelve `ScopeService` (ADR-050) con
 * `role_scopes`/`user_scopes` — el mismo mecanismo del arqueo de tienda —, no un `if` por rol.
 * Medido en prod con el servicio real: 31 de las 32 personas de Finanzas resuelven `all`, los
 * encargados/auxiliares `own` = su `warehouse_code`, y quien no tiene sucursal asignada, ninguna.
 */
/*
 * `[CSU.10]` RENDIMIENTO — la pantalla dejó de cargar (pedido: ≤ 0.5 s). Misma salida, otra forma:
 *  · ANTES cada corte corría su propio LATERAL contra `analytics.erp_collections`, una vista con
 *    DISTINCT ON sobre TODOS los cobros de la historia: la vista se re-evaluaba por corte, y el
 *    costo crecía con el mes (≈6 s con ~200 cortes el 8-oct; 501 cortes el 20-oct).
 *  · AHORA la vista se consulta UNA vez, aparte (`SQL_COBROS`), con la lista exacta de cobros
 *    (`= ANY` sobre sus columnas DISTINCT ON, así el filtro baja a `kdm1`), y se casa en memoria.
 *  · `ap` se arma desde los cortes (folio incluido) para entrar completo a `ix_kdm5_aplicacion_factura`.
 *  · `dv` repite sus filtros con la forma EXACTA de `ix_kdm1_abono_doc` (btrim(sucursal), btrim(c1),
 *    c4::int, c5::int). Son redundantes con los originales —se suman con AND, no los reemplazan—,
 *    así que no cambian qué filas entran: sólo dejan usar el índice.
 *  · LATERAL por corte → agregados por llave (sucursal, folio) con JOIN, una pasada cada uno. Los
 *    agregados `a`/`d` van MATERIALIZED: sin eso el planner los inlinea y los recalcula por corte.
 * Medido (2026-10-21) en banco LOCAL a escala de prod (`kdm1` 880,697 filas / 825 MB, 504 cortes):
 * vieja 88,615 ms → nueva 192 ms (medianas), salida idéntica. En prod: `NO MEDIDO` (sin lectura).
 * Re-medir: `database/scripts/csu-cortes-bench-local.js` (local) y `csu-cortes-paridad-prod.js` (prod).
 *
 * `[CSU.22]` Medido en PROD (2026-11-02, octubre completo, 920 cortes, EXPLAIN ANALYZE, mediana de 5):
 * la consulta principal tardaba 526 ms y ahora 169 ms, con la respuesta del servicio idéntica (deep
 * equal en sep, oct, nov y 28-sep..2-nov; el control de un centavo cambiado sí sale distinto). La causa
 * era el JOIN final contra los agregados: ver `amap` abajo. Lo demás, en el servidor: cobros 118 ms,
 * turnos ~20 ms, conteos 12 ms. ⚠️ Medido desde fuera del clúster, list() da ~1.1 s: casi todo es red
 * (la respuesta de octubre pesa 1.4 MB, 143 kB con gzip). El tiempo dentro de prod: `NO MEDIDO`.
 */
const SQL = `
WITH co AS MATERIALIZED (
  SELECT DISTINCT ON (e.sucursal, btrim(e.c6))
         e.sucursal,
         btrim(e.c6)                                            AS folio,
         to_char(e.c7::date, 'YYYY-MM-DD')                      AS fecha,
         e.c7::date                                             AS fecha_d,
         btrim(e.c16)                                           AS referencia,
         substring(btrim(e.c16) from '^Caja ([0-9]+)-')         AS caja,
         substring(btrim(e.c16) from '^Caja [0-9]+-([0-9]+)$')  AS turno,
         round(e.c11::numeric, 2)                               AS monto
    FROM kepler_ods.kdue e
   WHERE btrim(e.c2) = 'CONTADO' AND e.c29 = 'C' AND e.c4 = 23 AND e.c5 = 1
     AND btrim(e.c1) = e.sucursal                 -- el documento es de SU plaza (filtro canonico, Fase PO)
     AND e.c7 >= ?::date AND e.c7 < (?::date + 1)
     AND (?::boolean OR e.sucursal = ANY(?::text[]))   -- alcance: todas, o sólo las permitidas
   ORDER BY e.sucursal, btrim(e.c6)
),
sucs AS MATERIALIZED (SELECT DISTINCT sucursal FROM co),
ap AS MATERIALIZED (
  -- Desde el corte: (sucursal, folio) entra completo a ix_kdm5_aplicacion_factura. co trae UNA fila
  -- por (sucursal, folio) (DISTINCT ON), así que el JOIN no duplica aplicaciones.
  SELECT DISTINCT co.sucursal, co.folio AS corte_folio,
         'U' || btrim(m.c3) || lpad(btrim(m.c4::text), 2, '0') || lpad(btrim(m.c5::text), 2, '0') AS doc_prefix,
         btrim(m.c6) AS folio, round(m.c13::numeric, 2) AS monto
    FROM co
    -- [CSU.11] Las aplicaciones VIGENTES, no kdm5 crudo: un cobro cancelado en Kepler (cabecera
    -- c43 = 'C', importe 0) conserva su aplicación con el monto completo y contaba como cobrado.
    -- Medido en prod (21-oct): 14 de 1,218 aplicaciones a cortes de octubre, $171,986.56. La
    -- vista tiene las mismas columnas que kdm5 y se aplana: los filtros siguen entrando al índice.
    JOIN analytics.kepler_kdm5_vigente m
      ON m.c2 = 'U' AND btrim(m.c1) = co.sucursal AND btrim(m.c8) = 'D' AND btrim(m.c9::text) = '23'
     AND btrim(m.c10::text) = '1' AND btrim(m.c11) = co.folio
   WHERE btrim(m.c1) = m.sucursal
),
a AS MATERIALIZED (
  -- MATERIALIZED a propósito (medido en el banco local de CSU.10): sin él el planner inlinea el
  -- agregado y lo RE-CALCULA por corte (GroupAggregate loops=504), o sea el mismo patrón cuadrático.
  SELECT sucursal, corte_folio, sum(monto) AS cobrado,
         jsonb_agg(jsonb_build_object('doc_prefix', doc_prefix, 'folio', folio, 'monto', monto) ORDER BY folio) AS cobros
    FROM ap GROUP BY 1, 2
),
apc AS MATERIALIZED (
  -- [CSU.13] Los cobros CANCELADOS aplicados al corte, de la vista hermana de la vigente (mismo casado
  -- que ap). Se publican para verlos marcados y encontrarlos con el buscador: NO suman. La fecha y el
  -- concepto salen de su cabecera en kdm1, por la llave primaria del documento dueño.
  SELECT DISTINCT co.sucursal, co.folio AS corte_folio,
         'U' || btrim(m.c3) || lpad(btrim(m.c4::text), 2, '0') || lpad(btrim(m.c5::text), 2, '0') AS doc_prefix,
         btrim(m.c6) AS folio, round(m.c13::numeric, 2) AS monto,
         to_char(k.c9::date, 'YYYY-MM-DD') AS fecha, nullif(btrim(k.c24), '') AS concepto
    FROM co
    JOIN analytics.kepler_kdm5_cancelado m
      ON m.c2 = 'U' AND btrim(m.c1) = co.sucursal AND btrim(m.c8) = 'D' AND btrim(m.c9::text) = '23'
     AND btrim(m.c10::text) = '1' AND btrim(m.c11) = co.folio
    LEFT JOIN kepler_ods.kdm1 k
      ON k.sucursal = m.c1 AND k.c1 = m.c1 AND k.c2 = m.c2 AND k.c3 = m.c3 AND k.c4 = m.c4 AND k.c5 = m.c5 AND k.c6 = m.c6
   WHERE btrim(m.c1) = m.sucursal
),
ac AS MATERIALIZED (
  SELECT sucursal, corte_folio,
         jsonb_agg(jsonb_build_object('doc_prefix', doc_prefix, 'folio', folio, 'monto', monto, 'fecha', fecha, 'concepto', concepto)
                   ORDER BY folio) AS cobros_cancelados
    FROM apc GROUP BY 1, 2
),
dv AS MATERIALIZED (
  -- [CSU.7] Notas de crédito POS pagadas en caja (UA2101 fiscal, UA2501 no fiscal), con su turno.
  -- [CSU.10] La segunda línea del WHERE repite la primera con la forma de ix_kdm1_abono_doc.
  SELECT m.sucursal, btrim(m.c81) AS caja, btrim(m.c80::text) AS turno, m.c9::date AS fecha_d,
         'UA' || lpad(btrim(m.c4::text), 2, '0') || lpad(btrim(m.c5::text), 2, '0') AS doc_prefix,
         btrim(m.c6) AS folio, round(m.c16::numeric, 2) AS monto,
         nullif(btrim(m.c32), '') AS cliente, nullif(btrim(m.c24), '') AS motivo, nullif(btrim(m.c67), '') AS cajero
    FROM kepler_ods.kdm1 m
   WHERE m.c2 = 'U' AND m.c3 = 'A' AND m.c4::text IN ('21', '25') AND m.c5::text = '1'
     AND btrim(m.sucursal) = ANY(ARRAY(SELECT sucursal FROM sucs)) AND btrim(m.c1) = ANY(ARRAY(SELECT sucursal FROM sucs))
     AND (m.c4)::integer IN (21, 25) AND (m.c5)::integer = 1
     AND btrim(m.c1) = m.sucursal AND coalesce(m.c43, '') <> 'C'
     AND m.c9 >= (?::date - 1) AND m.c9 < (?::date + 2)
     AND m.sucursal IN (SELECT sucursal FROM sucs)
),
-- [CSU.22] Los tres agregados se casan con el corte por LLAVE, no por JOIN. El planner estima 1 corte
-- (son 920 en octubre: la selectividad de los btrim de kdue no se puede estimar), así que unía cada
-- agregado con un Nested Loop contra el CTE entero: medido en prod, 709,468 + 195,747 + 294,111 filas
-- descartadas por Join Filter y ~250 ms de los 362 de la consulta. Un objeto jsonb por agregado
-- (una fila) se busca por llave en tiempo logarítmico, y la estimación deja de importar.
amap AS MATERIALIZED (
  SELECT jsonb_object_agg(sucursal || '|' || corte_folio, jsonb_build_object('cobrado', cobrado, 'cobros', cobros)) AS m FROM a
),
acmap AS MATERIALIZED (
  SELECT jsonb_object_agg(sucursal || '|' || corte_folio, cobros_cancelados) AS m FROM ac
),
dvmap AS MATERIALIZED (
  -- Las devoluciones por caja y turno; el día (±1 por medianoche: el folio de turno se repite entre
  -- fechas) se filtra abajo, por corte, igual que lo hacía el JOIN.
  SELECT jsonb_object_agg(llave, devs) AS m FROM (
    SELECT dv.sucursal || '|' || dv.caja || '|' || dv.turno AS llave,
           jsonb_agg(jsonb_build_object(
             'doc_prefix', dv.doc_prefix, 'folio', dv.folio, 'fecha', to_char(dv.fecha_d, 'YYYY-MM-DD'), 'monto', dv.monto,
             'cliente', dv.cliente, 'motivo', dv.motivo, 'cajero', dv.cajero)) AS devs
      FROM dv WHERE dv.caja IS NOT NULL AND dv.turno IS NOT NULL
     GROUP BY 1
  ) x
)
SELECT co.sucursal, co.folio, co.fecha, co.referencia, co.caja, co.turno, co.monto,
       amap.m -> (co.sucursal || '|' || co.folio) -> 'cobros' AS cobros,
       coalesce((amap.m -> (co.sucursal || '|' || co.folio) ->> 'cobrado')::numeric, 0) AS cobrado,
       acmap.m -> (co.sucursal || '|' || co.folio) AS cobros_cancelados,
       (SELECT jsonb_agg(x.v ORDER BY x.v ->> 'doc_prefix', x.v ->> 'folio')
          FROM jsonb_array_elements(dvmap.m -> (co.sucursal || '|' || co.caja || '|' || co.turno)) AS x(v)
         WHERE abs((x.v ->> 'fecha')::date - co.fecha_d) <= 1) AS devoluciones,
       to_char(cc.business_date, 'YYYY-MM-DD') AS arqueo_fecha,
       cc.efectivo_esperado, cc.efectivo_contado,
       cc.tarjeta_esperado, cc.tarjeta_contado,
       cc.transfer_esperado, cc.transfer_contado,
       cc.cajero_cierre,
       -- [CSU.9] Las denominaciones: el UNICO efectivo que alguien conto. efectivo_contado es un
       -- numero declarado y es identico al esperado en el 81.2% de los cortes, asi que el veredicto
       -- "cuadra" sale de comparar una cifra contra si misma. OJO: arqueo_otros (c45) NO entra al
       -- efectivo; [CSU.19] es tarjeta + transferencia y se publica aparte.
       cc.arqueo_billetes, cc.arqueo_monedas, cc.efectivo_retirado, cc.arqueo_otros
  FROM co
  CROSS JOIN amap CROSS JOIN acmap CROSS JOIN dvmap
  LEFT JOIN LATERAL (
    SELECT c.* FROM analytics.cash_cuts c
     WHERE c.tenant_id = ?::uuid AND c.warehouse_code = co.sucursal AND c.caja = co.caja AND c.folio = co.turno
       AND abs(c.business_date - co.fecha_d) <= 3
     ORDER BY abs(c.business_date - co.fecha_d), c.business_date DESC
     LIMIT 1
  ) cc ON true
 ORDER BY co.sucursal, co.folio`;

/**
 * `[CSU.10]` Forma de pago, concepto y cuenta de tesorería de los cobros aplicados — UNA consulta a
 * la vista para todos, en vez de una por corte. Los tres `= ANY` van sobre las columnas del
 * DISTINCT ON de la vista, que es lo que permite a Postgres bajarlos hasta `kdm1`. Traen de más
 * (el producto cartesiano de las tres listas); el casado exacto por llave se hace en memoria.
 * [CSU.8] Van las DOS de tesorería: la clase (para no pintar 'CAJA GENERAL' como si fuera un banco)
 * y el nombre. Si el cobro no está en la vista, las dos llegan null y la pantalla no inventa.
 */
const SQL_COBROS = `
SELECT ec.sucursal, ec.doc_prefix, ec.folio, to_char(ec.cobro_date, 'YYYY-MM-DD') AS fecha,
       ec.forma_pago, ec.concepto, ec.medio_cobro, ec.cuenta_tesoreria
  FROM analytics.erp_collections ec
 WHERE ec.tenant_id = ?::uuid AND ec.sucursal = ANY(?::text[]) AND ec.doc_prefix = ANY(?::text[]) AND ec.folio = ANY(?::text[])`;

/**
 * `[CSU.16]` Los turnos de Kepler de las sucursales y días del periodo, para ligarles el arqueo
 * ciego del cajero. Todos —abiertos y cerrados, con o sin corte—: `elegirTurno` necesita a todos
 * los candidatos de la caja, o un retiro cae en el turno vecino. `DISTINCT ON` por la re-emisión
 * del CDC (la misma razón que en `load-cash-cuts-from-ods.js`).
 */
const SQL_TURNOS = `
SELECT DISTINCT ON (k.sucursal, btrim(k.c2), k.c3, k.c5::date)
       k.sucursal, btrim(k.c2) AS caja, k.c3::bigint::text AS folio, to_char(k.c5::date, 'YYYY-MM-DD') AS fecha,
       NULLIF(btrim(k.c6), '') AS hora_apertura,
       CASE WHEN k.c10::date = DATE '1800-01-01' THEN NULL ELSE NULLIF(btrim(k.c11), '') END AS hora_cierre,
       CASE WHEN k.c10::date = DATE '1800-01-01' THEN NULL ELSE to_char(k.c10::date, 'YYYY-MM-DD') END AS fecha_cierre
  FROM kepler_ods.kdpv_folio_caja k
 WHERE k.sucursal = ANY(?::text[]) AND btrim(k.c1) = k.sucursal
   AND k.c5 >= ?::date AND k.c5 < (?::date + 1)
 ORDER BY k.sucursal, btrim(k.c2), k.c3, k.c5::date, k.c10 DESC NULLS LAST`;

/**
 * `[CSU.16]` Retiros y cierres del arqueo ciego (`/tienda/arqueo`), por el día en que se CAPTURARON
 * en hora de la tienda — no por su `business_date`, que copia la fecha del turno que eligió la
 * pantalla y por eso arrastra el mismo error que el folio (ver `ligarPorCaptura`). La caja, la de
 * Kepler cuando la captura la trae.
 */
const SQL_CONTEOS = `
SELECT bc.id::text AS id, bc.tipo, bc.warehouse_code AS sucursal,
       COALESCE(NULLIF(btrim(bc.caja_kepler), ''), btrim(bc.caja)) AS caja,
       NULLIF(btrim(bc.cash_cut_folio), '') AS cash_cut_folio,
       bc.total_contado::numeric AS total, bc.medios, bc.captured_at,
       to_char(bc.captured_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha_captura,
       to_char(bc.captured_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI:SS') AS hora,
       -- [CSU.20] Para los que no quedan en ningún corte: qué escribió y quién contó.
       NULLIF(btrim(bc.motivo), '') AS motivo, COALESCE(u.nombre, bc.cajero_code) AS usuario,
       -- [CSU.23] Para verlo conteo por conteo: sus piezas y la nota de quien contó.
       bc.denominations, NULLIF(btrim(bc.nota), '') AS nota
  FROM reconciliation.blind_counts bc
  LEFT JOIN LATERAL (
    SELECT x.nombre FROM identity.users x
     WHERE x.tenant_id = bc.tenant_id AND upper(x.username) = upper(bc.cajero_code) AND x.deleted_at IS NULL
     LIMIT 1
  ) u ON true
 WHERE bc.tenant_id = ?::uuid AND bc.warehouse_code = ANY(?::text[]) AND bc.tipo IN ('retiro', 'cierre', 'sin_caja')
   AND bc.captured_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'
   AND bc.captured_at <  (?::date + 1)::timestamp AT TIME ZONE 'America/Mexico_City'`;

/** «Caja 3-0407» y «407» son el mismo turno: el folio se compara sin ceros a la izquierda. */
const sinCeros = (s: string): string => s.trim().replace(/^0+(?=\d)/, '');

const masDias = (iso: string, dias: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

type CobroCrudo = NonNullable<CorteCrudo['cobros']>[number];
type CobroDetalle = Pick<CobroCrudo, 'fecha' | 'forma_pago' | 'concepto' | 'medio_cobro' | 'cuenta_tesoreria'>;
const llaveCobro = (sucursal: string, docPrefix: string, folio: string): string => `${sucursal}|${docPrefix}|${folio}`;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;

export interface CortesQuery { month?: string; from?: string; to?: string }

@Injectable()
export class CortesSucursalesService {
  private readonly logger = new Logger(CortesSucursalesService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  /** `from`+`to` mandan sobre `month`; sin nada, el mes en curso (hora de México). */
  periodo(q: CortesQuery): { from: string; to: string } {
    if (q.from || q.to) {
      if (!q.from || !q.to || !ISO.test(q.from) || !ISO.test(q.to)) {
        throw new BadRequestException('El rango necesita "from" y "to" con formato AAAA-MM-DD.');
      }
      if (q.from > q.to) throw new BadRequestException('"from" no puede ser posterior a "to".');
      return { from: q.from, to: q.to };
    }
    const hoyMx = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    const m = q.month && MES.test(q.month) ? q.month : hoyMx.slice(0, 7);
    const [y, mo] = m.split('-').map(Number);
    const ultimo = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return { from: `${m}-01`, to: `${m}-${String(ultimo).padStart(2, '0')}` };
  }

  /**
   * Sucursales que puede ver quien consulta. Se resuelve FUERA de `tk.run` (ScopeService usa su
   * propia conexión), igual que en goods-receipt-proofs. `[CSU.41]` Pública: los tickets sin factura usan el mismo
   * alcance, no una copia de la regla.
   */
  async alcance(): Promise<CortesAlcance> {
    const s = await this.scope.current('finanzas');
    const visibles = this.scope.intersect(s, 'warehouse', null);
    if (visibles === null) return { todas: true, sucursales: [] };
    return {
      todas: false,
      sucursales: [...visibles].sort().map((codigo) => ({ codigo, nombre: branchName(codigo) })),
    };
  }

  /**
   * La lista de cortes del periodo, con el anexo FB (llegada al banco y venta del turno, CSU.29). `[CSU.33]` Con
   * `llegada: 'aparte'` sale SIN el anexo y con `llegada_aparte: true`: la pantalla lo pide a `llegada()` en paralelo
   * y no lo espera (medido en prod el 2026-11-30: el anexo era 0.44–0.52 s de una consulta de 1.6–1.9 s). Sin la
   * opción, la de siempre: las facturas (`facturas()`) y cualquier otro consumidor la siguen recibiendo completa.
   */
  async list(q: CortesQuery & { llegada?: string }): Promise<CortesSucursalesResponse> {
    const { resp, tenantId, periodo, vacia } = await this.cortesDelPeriodo(q);
    if (vacia) return resp;
    if (q.llegada === 'aparte') return { ...resp, llegada_aparte: true };
    await this.anexarFacturaAlBanco(tenantId, resp, periodo);
    return resp;
  }

  /**
   * `[CSU.33]` El anexo FB de la lista, solo: los MISMOS cortes (el mismo camino de `list()`, la misma regla) con
   * `anexarLlegadaYVenta`, sin lo que la lista ya trae (`anexoDeLaRespuesta`). Repite la lista en la base (~0.4 s)
   * para saber qué depósitos medir: es el precio de que la lista no espere, y corre en paralelo con ella.
   */
  async llegada(q: CortesQuery): Promise<CortesLlegadaAnexo> {
    const { resp, tenantId, periodo, vacia } = await this.cortesDelPeriodo(q);
    if (!vacia) await this.anexarFacturaAlBanco(tenantId, resp, periodo);
    return anexoDeLaRespuesta(resp);
  }

  /** Los cortes del periodo con sus cobros y su arqueo, como los arma la lista (sin el anexo FB). */
  private async cortesDelPeriodo(q: CortesQuery): Promise<{
    resp: CortesSucursalesResponse; tenantId: string; periodo: { from: string; to: string }; vacia: boolean;
  }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const periodo = this.periodo(q);
    const alcance = await this.alcance();
    // Sin sucursal asignada: no hay nada que consultar. Se declara en `alcance`, no se pinta vacío a secas.
    if (!alcance.todas && alcance.sucursales.length === 0) return { resp: armarRespuesta([], {}, periodo, alcance), tenantId, periodo, vacia: true };
    const codigos = alcance.sucursales.map((x) => x.codigo);
    const t0 = Date.now();
    const resp = await this.tk.run(async (trx) => {
      const r = await trx.raw(SQL, [periodo.from, periodo.to, alcance.todas, codigos, periodo.from, periodo.to, tenantId]);
      const filas = r.rows as CorteCrudo[];
      await this.completarCobros(trx, tenantId, filas);
      const fuera = await this.completarCajero(trx, tenantId, filas, periodo);
      const nom = await trx.raw(
        `SELECT warehouse_code, max(warehouse_name) AS nombre FROM analytics.cash_cuts WHERE tenant_id = ?::uuid GROUP BY 1`,
        [tenantId],
      );
      const nombres: Record<string, string> = {};
      for (const x of nom.rows as Array<{ warehouse_code: string; nombre: string | null }>) {
        if (x.nombre) nombres[x.warehouse_code] = x.nombre;
      }
      // [CSU.21] El nombre del cajero que cerró: la pantalla decía «cerró 42DEVE». Medido en octubre, el
      // catálogo de cajeros POS tiene el nombre de 65 de los 72 que cerraron turno.
      const cajeros = [...new Set(filas.map((f) => f.cajero_cierre).filter((x): x is string => !!x))];
      if (cajeros.length) {
        const pc = await trx.raw(
          `SELECT warehouse_code, cajero_code, nombre FROM analytics.v_pos_cashiers
            WHERE tenant_id = ?::uuid AND cajero_code = ANY(?::text[]) AND NULLIF(btrim(nombre), '') IS NOT NULL`,
          [tenantId, cajeros],
        );
        const porClave = new Map<string, string>();
        for (const x of pc.rows as Array<{ warehouse_code: string; cajero_code: string; nombre: string }>) {
          porClave.set(`${x.warehouse_code}|${x.cajero_code}`, x.nombre.trim());
        }
        for (const f of filas) if (f.cajero_cierre) f.cajero_nombre = porClave.get(`${f.sucursal}|${f.cajero_cierre}`) ?? null;
      }
      const armada = armarRespuesta(filas, nombres, periodo, alcance, fuera);
      this.logger.debug(`cortes ${periodo.from}..${periodo.to}: ${armada.totales.cortes} en ${Date.now() - t0} ms`);
      return armada;
    });
    return { resp, tenantId, periodo, vacia: false };
  }

  /**
   * `[CSU.30]` Facturas de contado (`U-D-5`, `U-D-12`) por tipo, con sus notas de crédito y el corte de su turno —y si
   * el dinero de ese corte llegó—. Los cortes son los de `list()` del periodo ±1 día (la MISMA respuesta de la pestaña
   * Cortes, con su llegada): una factura cuyo ticket es de fuera sale `otro_periodo`, no «sin corte».
   * Mismo permiso y mismo alcance por sucursal (CSU.6): pedir una sucursal fuera del alcance es 403.
   */
  async facturas(q: CortesQuery & { sucursal?: string; corte?: string }): Promise<FacturasContadoResponse> {
    const periodo = this.periodo(q);
    const sucursal = q.sucursal?.trim() || null;
    if (sucursal && !/^\d{2}$/.test(sucursal)) throw new BadRequestException('"sucursal" es el código de dos dígitos (ej. 08).');
    const alcance = await this.alcance();
    if (sucursal && !alcance.todas && !alcance.sucursales.some((s) => s.codigo === sucursal)) {
      throw new ForbiddenException('Esa sucursal no está en tu alcance.');
    }
    const corte = q.corte?.trim() || null;
    const rango = { desde: masDias(periodo.from, -1), hasta: masDias(periodo.to, 1) };
    const cortes = await this.list({ from: rango.desde, to: rango.hasta });
    const sucs = sucursal ? [sucursal] : [...new Set(cortes.cortes.map((c) => c.sucursal))];
    const tenantId = this.tenantCtx.requireTenantId();
    const t0 = Date.now();
    const crudas = sucs.length
      ? await this.tk.run(tenantId, async (trx) => (await trx.raw(SQL_FACTURAS_CONTADO, parametrosFacturas(periodo.from, periodo.to, sucs))).rows as FacturaCruda[])
      : [];
    const resp = armarFacturas(crudas.map(facturaDeContado), cortes.cortes, {
      periodo, alcance, sucursal, corte, rango, llegada_medida: cortes.llegada !== null, plazo_cobro_dias: cortes.plazo_cobro_dias,
    });
    this.logger.debug(`[CSU.30] facturas ${periodo.from}..${periodo.to}: ${resp.facturas.length} en ${Date.now() - t0} ms (más los cortes)`);
    return resp;
  }

  /**
   * `[CSU.29]` Anexo FB: la llegada de cada depósito (CSU.26) y la venta del turno (CSU.27), colgadas de la respuesta.
   * Las dos consultas corren EN PARALELO, cada una en su conexión: medido en prod (1–25 nov, la red), 314 ms y 369 ms.
   * ⛔ Si una falla, su parte queda `null` («no medido») y la pantalla de siempre sigue: una función nueva no tumba
   * la vieja (ADR-056: lo que no se pudo medir se declara, no se pinta como cero).
   */
  private async anexarFacturaAlBanco(
    tenantId: string, resp: CortesSucursalesResponse, periodo: { from: string; to: string },
  ): Promise<void> {
    const deps = new Map<string, { sucursal: string; doc_prefix: string; folio: string; medio: CorteMedioCobro | null }>();
    for (const c of resp.cortes) {
      for (const b of c.cobros) {
        const k = `${c.sucursal}|${b.doc_prefix}|${b.folio}`;
        if (!deps.has(k)) deps.set(k, { sucursal: c.sucursal, doc_prefix: b.doc_prefix, folio: b.folio, medio: b.medio_cobro });
      }
    }
    const sucs = [...new Set(resp.cortes.map((c) => c.sucursal))];
    const t0 = Date.now();
    const [llegadas, ventas] = await Promise.all([
      this.medirLlegadas(tenantId, [...deps.values()]),
      sucs.length
        ? this.tk.run(async (trx) => (await trx.raw(SQL_VENTA_TURNO, [periodo.from, periodo.to, sucs])).rows as VentaTurnoCruda[])
          .catch((e: unknown) => { this.logger.warn(`[CSU.29] venta del turno NO medida: ${(e as Error)?.message}`); return null; })
        : Promise.resolve([] as VentaTurnoCruda[]),
    ]);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    anexarLlegadaYVenta(resp, llegadas, ventas, hoy);
    this.logger.debug(`[CSU.29] anexo FB: ${deps.size} depósitos, ${sucs.length} sucursales en ${Date.now() - t0} ms`);
  }

  /** `[CSU.26]` La clase de cada depósito por `sucursal|doc_prefix|folio`; `null` si la consulta falló. */
  private async medirLlegadas(
    tenantId: string, deps: Array<{ sucursal: string; doc_prefix: string; folio: string; medio: CorteMedioCobro | null }>,
  ): Promise<Map<string, CobroLlegada> | null> {
    if (!deps.length) return new Map();
    try {
      const ev = await this.tk.run(async (trx) => (await trx.raw(SQL_LLEGADA, parametrosLlegada(deps, tenantId))).rows as EvidenciaCruda[]);
      const porLlave = new Map(ev.map((e) => [llaveDeposito(e.sucursal, Number(e.c4), Number(e.c5), e.folio), e]));
      const out = new Map<string, CobroLlegada>();
      for (const d of deps) {
        const k = llaveDeDocumento(d.doc_prefix);
        const e = k ? porLlave.get(llaveDeposito(d.sucursal, k.c4, k.c5, d.folio)) ?? null : null;
        out.set(`${d.sucursal}|${d.doc_prefix}|${d.folio}`, clasificarLlegada(d.medio, e));
      }
      return out;
    } catch (e) {
      this.logger.warn(`[CSU.29] llegada al banco NO medida: ${(e as Error)?.message}`);
      return null;
    }
  }

  /**
   * `[CSU.10]` Pega a cada cobro aplicado su detalle de `analytics.erp_collections`, con la misma
   * semántica del LEFT JOIN que reemplaza: cobro sin fila en la vista → los cinco campos en null.
   */
  private async completarCobros(trx: Knex.Transaction, tenantId: string, filas: CorteCrudo[]): Promise<void> {
    const sucs = new Set<string>(), prefijos = new Set<string>(), folios = new Set<string>();
    for (const f of filas) {
      for (const c of f.cobros || []) { sucs.add(f.sucursal); prefijos.add(c.doc_prefix); folios.add(c.folio); }
    }
    const detalle = new Map<string, CobroDetalle>();
    if (folios.size) {
      const r = await trx.raw(SQL_COBROS, [tenantId, [...sucs], [...prefijos], [...folios]]);
      for (const x of r.rows as Array<CobroDetalle & { sucursal: string; doc_prefix: string; folio: string }>) {
        detalle.set(llaveCobro(x.sucursal, x.doc_prefix, x.folio), {
          fecha: x.fecha, forma_pago: x.forma_pago, concepto: x.concepto,
          medio_cobro: x.medio_cobro, cuenta_tesoreria: x.cuenta_tesoreria,
        });
      }
    }
    for (const f of filas) {
      if (!f.cobros) continue;
      f.cobros = f.cobros.map((c) => {
        const d = detalle.get(llaveCobro(f.sucursal, c.doc_prefix, c.folio));
        return {
          ...c,
          fecha: d?.fecha ?? null, forma_pago: d?.forma_pago ?? null, concepto: d?.concepto ?? null,
          medio_cobro: d?.medio_cobro ?? null, cuenta_tesoreria: d?.cuenta_tesoreria ?? null,
        };
      });
    }
  }

  /**
   * `[CSU.16]` Pega a cada corte los retiros y el cierre que el cajero contó en SU turno. Los turnos
   * van de un día antes del primer arqueo (el folio de un cierre contado pasada la medianoche) a uno
   * después del último; los conteos, del primer día al día siguiente del último.
   */
  private async completarCajero(
    trx: Knex.Transaction, tenantId: string, filas: CorteCrudo[], periodo: { from: string; to: string },
  ): Promise<ConteoFueraCrudo[]> {
    const conArqueo = filas.filter((f) => f.arqueo_fecha && f.caja && f.turno);
    const sucs = [...new Set(filas.map((f) => f.sucursal))];
    if (!sucs.length) return [];
    // [CSU.20] El rango cubre el periodo entero (los «sin caja» de un día sin arqueo también cuentan) y
    // los días de arqueo que lo desbordan (el folio de turno puede ser de la víspera).
    const fechas = [periodo.from, periodo.to, ...conArqueo.map((f) => String(f.arqueo_fecha))].sort();
    const desde = fechas[0], hasta = fechas[fechas.length - 1];
    const t = await trx.raw(SQL_TURNOS, [sucs, masDias(desde, -1), masDias(hasta, 1)]);
    const c = await trx.raw(SQL_CONTEOS, [tenantId, sucs, desde, masDias(hasta, 1)]);
    const turnos = (t.rows as TurnoFechado[]).map((x) => ({ ...x, caja: sinCeros(String(x.caja)), folio: sinCeros(String(x.folio)) }));
    type ConteoFila = ConteoFechado & Omit<ConteoCajeroCrudo, 'ligado' | 'captured_at'>
      & { captured_at: Date | string; motivo: string | null; usuario: string | null; denominations: unknown; nota: string | null };
    const filasConteo = (c.rows as ConteoFila[]).map((x) => ({
      ...x, caja: sinCeros(String(x.caja)),
      cash_cut_folio: x.cash_cut_folio == null ? null : sinCeros(String(x.cash_cut_folio)),
      captured_at: x.captured_at instanceof Date ? x.captured_at.toISOString() : String(x.captured_at),
    }));
    // «Sin caja» no pertenece a ningún turno por definición: no pasa por la liga, va directo a la lista.
    const conteos = filasConteo.filter((x) => x.tipo !== 'sin_caja');
    const fuera: ConteoFueraCrudo[] = filasConteo.filter((x) => x.tipo === 'sin_caja').map((x) => ({
      sucursal: x.sucursal, fecha: x.fecha_captura, hora: x.hora, tipo: 'sin_caja', caja: null, total: x.total,
      por_que: 'sin_caja', motivo: x.motivo, folio: null, usuario: x.usuario,
      id: x.id, denominations: x.denominations as Record<string, unknown> | null, nota: x.nota,
    }));
    const { porTurno, sinTurno } = ligarPorCaptura(turnos, conteos);
    for (const x of sinTurno) {
      fuera.push({
        sucursal: x.sucursal, fecha: x.fecha_captura, hora: x.hora, tipo: x.tipo === 'cierre' ? 'cierre' : 'retiro',
        caja: x.caja, total: x.total, por_que: x.motivo, motivo: null, folio: x.cash_cut_folio, usuario: x.usuario,
        id: x.id, denominations: x.denominations as Record<string, unknown> | null, nota: x.nota,
      });
    }
    // Lo que se contó en esa caja ese día y no se pudo ligar: se declara en el corte, no se pierde.
    const sueltos = new Map<string, number>();
    for (const x of sinTurno) {
      const k = `${x.sucursal}|${x.caja}|${x.fecha_captura}`;
      sueltos.set(k, (sueltos.get(k) ?? 0) + 1);
    }
    for (const f of conArqueo) {
      const caja = sinCeros(String(f.caja));
      const mios = porTurno.get(llaveTurnoFechado({ sucursal: f.sucursal, caja, folio: sinCeros(String(f.turno)), fecha: String(f.arqueo_fecha) }));
      if (mios?.length) {
        f.conteos_cajero = mios.map((x) => ({
          tipo: x.tipo, total: x.total, medios: x.medios, captured_at: x.captured_at, ligado: x.ligado,
          // [CSU.23] Para verlo conteo por conteo.
          id: x.id, fecha_captura: x.fecha_captura, hora: x.hora, usuario: x.usuario, nota: x.nota,
          denominations: x.denominations as Record<string, unknown> | null,
        }));
      }
      f.conteos_cajero_sin_ligar = sueltos.get(`${f.sucursal}|${caja}|${f.arqueo_fecha}`) ?? 0;
    }
    return fuera;
  }
}
