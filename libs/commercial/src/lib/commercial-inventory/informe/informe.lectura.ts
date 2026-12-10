/**
 * `[ICR.Z.K]` **Lo que el informe final lee además de los indicadores (G) y el ajuste (E).**
 *
 * Sólo LEE. Cada pieza en su propio savepoint: una tabla que todavía no existe, o Kepler que tarda,
 * deja SU cifra en NO MEDIDO y las demás siguen. Nunca lanza.
 *
 * Fuentes (nada se copia, regla 1; todo lo de Kepler sale del ODS):
 *  · **Venta del periodo** — `kepler_ods.kdm1` (encabezado): `c16 − c14 − c15` = lo cobrado sin IVA ni
 *    IEPS, doctypes U-D-10/8/12 (VERDAD_ABSOLUTA §4.4), almacén propio (`c1 = sucursal`: sin rutas), sin
 *    cancelados. Medido 2026-12-02 (prod, sólo lectura): un ticket de $33.06 lleva IVA $4.56 = 16/116 →
 *    `c16` trae el impuesto adentro; y la suma de los tickets de nov-2026 en la 04 ($798,011) cuadra con
 *    sus cortes de caja U-D-23 ($788,983), el testigo independiente. **Costo de lo vendido** —
 *    `kdm2.c26` (importe a costo del renglón): contra cantidad × costo unitario de Kepler (`kdik.c16`),
 *    mediana de la razón 1.000 en 11,798 renglones (88 % a ±5 %): la unidad es la del renglón, no la caja.
 *    ⚠️ El costo lee renglones: 0.3 s en la 04 (un mes), 1.3 s en la 03 (un trimestre), 6.9 s en la 01 (82 días).
 *    Va con su propio `statement_timeout` y, si se pasa, sale NO MEDIDO (la venta sin impuestos sigue). Venta
 *    sin impuestos cruzada contra `analytics.mv_erp_margin_daily` (otra implementación): 01, 12-sep→2-dic,
 *    $32.54 M contra $32.79 M (0.8 %). «¿Se vendió?» por producto sale de esa matvista (ver abajo).
 *  · **Departamento, categoría y familia** — `analytics.v_product_family` (agente O, sobre PQ.144 / `kdii`):
 *    departamento = `c4`→`kdie` (DULCES, BOTANAS…), categoría = `c5`→`kdif`, familia = el mismo producto en
 *    otra presentación. Contrastado el departamento contra el NOMBRE del producto (04, 2026-12-02): BEBIDAS
 *    32/32 nombres de bebida, DESECHABLES 156/159, BOTANAS 87/91. ⚠️ Cobertura: 51 % de las fichas dice
 *    «NO APLICA» (la vista lo da como NULL) → el armado publica la tabla como PARCIAL si cubre < 80 % de la bruta.
 *    `catalog.categories` de la Suite NO sirve: mezcla proveedores y cubetas («PRODUCTOS A ELIMINAR»).
 *  · **Inventario anterior** — la familia de inventario físico de Kepler (`RENGLONES_KEPLER` de G:
 *    acta N-A-45, entrada N-A-30, salida N-D-30) en la FECHA de la línea base que eligió G. `kdm2.c13`
 *    de esos documentos es a costo: igual a cantidad × `c12` y a `c26` (medido en la 04, 9 documentos).
 *
 * ⛔ Quien llama pasa la conexión con el tenant ya puesto (`tk.run`): RLS forzado.
 */
import type { Knex } from 'knex';
import type {
  ClaseDeMerma,
  EstadoDeHallazgo,
  ExpedienteDelFolio,
  FirmaDelInforme,
  Hallazgo,
  InventarioAnterior,
  PapelDeFirma,
  VentaDelPeriodo,
} from '@megadulces/contracts';
import { ROTULO_DE_PAPEL } from '@megadulces/contracts';
import { RENGLONES_KEPLER } from '../indicadores/indicadores.consultas';
import { mensajeDeError } from '../indicadores/rastro.lectura';
import type { Pieza } from '../indicadores/indicadores';
import type { ExtrasDelInforme, VersionLeida } from './informe';
import { leerLoContadoPorTipo } from '../tipo-de-ubicacion.lectura';
import { LINEA_PROMOCIONES_MKT, noEsFolioDePrueba } from '../cuadre-a-cero';
import { leerCodigosCruzados } from '../sin-nombre/sin-nombre.service';
import { SQL_LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';

/**
 * El costo de lo vendido lee renglones de Kepler: más de esto, NO MEDIDO. Medido en prod (2026-12-02): 04 en un
 * mes 0.3 s; 03 en un trimestre 1.3 s; 01 en 82 días 6.9 s. Con más, la pantalla espera de más.
 */
export const TIMEOUT_COSTO_DE_VENTA = '1500ms';
/** Los SKUs de servicio que Kepler usa como renglón y no son mercancía (mismo filtro que G). */
const SKUS_DE_SERVICIO = `('00001','00002','00022')`;

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const fecha = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const num = (v: unknown): number | null => (v == null ? null : Number(v));

async function pieza<T>(t: Knex.Transaction, leer: (sp: Knex.Transaction) => Promise<T>): Promise<Pieza<T>> {
  try {
    const datos = await t.transaction(async (sp) => leer(sp));
    return { ok: true, datos };
  } catch (e) {
    return { ok: false, error: mensajeDeError(e) };
  }
}

export async function existeRel(t: Knex, rel: string): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

export async function tieneColumna(t: Knex, schema: string, tabla: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?) AS ok`,
    [schema, tabla, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

const falta = (rel: string): Error => new Error(`la tabla ${rel} todavía no existe en esta base`);

/** Ejecuta con un `statement_timeout` propio y devuelve el que estaba (SET LOCAL sobrevive al savepoint). */
async function conTiempo<T>(sp: Knex.Transaction, limite: string, f: () => Promise<T>): Promise<T> {
  const { rows } = (await sp.raw(`SELECT current_setting('statement_timeout') AS v`)) as { rows: { v: string }[] };
  await sp.raw(`SELECT set_config('statement_timeout', ?, true)`, [limite]);
  try {
    return await f();
  } finally {
    await sp.raw(`SELECT set_config('statement_timeout', ?, true)`, [rows[0]?.v ?? '0']).catch(() => undefined);
  }
}

export interface ParametrosDeLectura {
  readonly countId: string;
  readonly warehouseId: string | null;
  readonly sucursal: string | null;
  /** `YYYY-MM-DD` del corte (o de la apertura, declarado por G). */
  readonly fechaCorte: string | null;
  /** Fecha del inventario total anterior en Kepler, la de la línea base de G. `null` = no hay; `error` = G no la pudo leer. */
  readonly anterior: { readonly fecha: string } | null | { readonly error: string };
}

export type Lectura = Omit<ExtrasDelInforme, 'leido_en' | 'renglones' | 'ajuste' | 'folio_status'>;

export async function leerExtrasDelInforme(t: Knex.Transaction, p: ParametrosDeLectura): Promise<Lectura> {
  const id = p.countId;

  const clases = await pieza(t, async (sp) => {
    if (!(await tieneColumna(sp, 'commercial', 'inventory_variance_causes', 'clase_de_merma')))
      throw new Error('la columna clase_de_merma todavía no existe en el catálogo de causas (migración 20261202071306)');
    const { rows } = (await sp.raw(`SELECT code, clase_de_merma FROM commercial.inventory_variance_causes`)) as { rows: { code: string; clase_de_merma: ClaseDeMerma | null }[] };
    const mapa: Record<string, ClaseDeMerma | null> = {};
    for (const r of rows) mapa[r.code] = r.clase_de_merma;
    return { desde: 'tabla' as const, mapa };
  });

  const categorias = await pieza(t, async (sp) => {
    if (!p.warehouseId) throw new Error('el folio no tiene almacén');
    if (!(await existeRel(sp, 'analytics.v_product_family'))) throw new Error('la vista analytics.v_product_family (agente O) no existe en esta base');
    const { rows } = (await sp.raw(
      `SELECT i.id::text AS item_id, pf.departamento, pf.categoria, pf.familia_id
         FROM commercial.inventory_count_items i
         JOIN analytics.v_product_family pf ON pf.warehouse_id = :wh AND pf.product_id = i.product_id
        WHERE i.count_id = :id`,
      { wh: p.warehouseId, id },
    )) as { rows: { item_id: string; departamento: string | null; categoria: string | null; familia_id: string | null }[] };
    const out: Record<string, { departamento: string | null; categoria: string | null; familia: string | null }> = {};
    // `familia_id` = «línea|nombre sin números»: a la persona se le muestra el nombre.
    for (const r of rows) out[r.item_id] = { departamento: r.departamento, categoria: r.categoria, familia: r.familia_id ? r.familia_id.split('|').slice(1).join('|') || null : null };
    return out;
  });

  // Códigos de promoción con existencia en el libro de Kepler: línea `LINEA_PROMOCIONES_MKT` (código 341, «PROMOCIONES MKT»),
  // la MISMA constante con que la integración los saca del folio total. Se corrigen en Kepler, no se cuentan.
  // Medido en prod (2026-12-02): 222 fichas en la 01, la de más existencia con 434; 46 ms.
  const promociones = await pieza(t, async (sp) => {
    if (!p.sucursal) throw new Error('el almacén del folio no tiene clave de sucursal de Kepler');
    const { rows } = (await sp.raw(
      `SELECT pl.sku, pl.nombre, (k.c4 + k.c8 - k.c9)::float8 AS existencia
         FROM analytics.v_erp_product_lines pl
         JOIN kepler_ods.kdil k ON k.sucursal = pl.suc_code AND k.c1 = pl.suc_code AND btrim(k.c3) = pl.sku
        WHERE pl.suc_code = :suc AND pl.linea_code = :linea AND (k.c4 + k.c8 - k.c9) <> 0
        ORDER BY abs(k.c4 + k.c8 - k.c9) DESC`,
      { suc: p.sucursal, linea: LINEA_PROMOCIONES_MKT },
    )) as { rows: { sku: string; nombre: string | null; existencia: number }[] };
    return rows.map((r) => ({ sku: r.sku, nombre: r.nombre, existencia: Number(r.existencia), unidad: 'unidad base de Kepler' }));
  });

  // ── Inventario anterior de Kepler (fecha de la línea base de G) ──
  let anterior: Pieza<InventarioAnterior | null>;
  let faltantes_previos: Pieza<readonly string[]>;
  if (p.anterior && 'error' in p.anterior) {
    anterior = { ok: false, error: `la línea base no se pudo leer: ${p.anterior.error}` };
    faltantes_previos = anterior;
  } else if (!p.anterior || !p.sucursal) {
    anterior = { ok: true, datos: null };
    faltantes_previos = { ok: true, datos: [] };
  } else {
    const fechaAnt = p.anterior.fecha;
    const leido = await pieza(t, async (sp) =>
      conTiempo(sp, '8s', async () => {
        const { rows } = (await sp.raw(
          `WITH r AS (${RENGLONES_KEPLER} AND m.sucursal = :suc AND m.c9::date = CAST(:fecha AS date))
           SELECT coalesce(sum(imp::numeric) FILTER (WHERE td = 45), 0)::float8 AS contado,
                  coalesce(sum(imp::numeric) FILTER (WHERE td = 30 AND nat = 'A'), 0)::float8 AS entradas,
                  coalesce(sum(imp::numeric) FILTER (WHERE td = 30 AND nat = 'D'), 0)::float8 AS salidas,
                  count(DISTINCT sku) FILTER (WHERE td = 45)::int AS contados,
                  count(DISTINCT sku) FILTER (WHERE td = 30 AND nat = 'D')::int AS con_salida,
                  coalesce(array_agg(DISTINCT sku) FILTER (WHERE td = 30 AND nat = 'D'), '{}') AS skus_salida
             FROM r`,
          { suc: p.sucursal, fecha: fechaAnt },
        )) as { rows: { contado: number; entradas: number; salidas: number; contados: number; con_salida: number; skus_salida: string[] }[] };
        return rows[0];
      }),
    );
    if (!leido.ok) {
      anterior = leido;
      faltantes_previos = leido;
    } else {
      const r = leido.datos;
      const e = Number(r?.entradas ?? 0);
      const s = Number(r?.salidas ?? 0);
      anterior = {
        ok: true,
        datos: {
          fuente: 'kepler',
          fecha: fechaAnt,
          contado_sin_iva: Math.round(Number(r?.contado ?? 0) * 100) / 100,
          entradas_sin_iva: Math.round(e * 100) / 100,
          salidas_sin_iva: Math.round(s * 100) / 100,
          neta_sin_iva: Math.round((e - s) * 100) / 100,
          bruta_sin_iva: Math.round((e + s) * 100) / 100,
          productos_contados: Number(r?.contados ?? 0),
          productos_con_salida: Number(r?.con_salida ?? 0),
        },
      };
      faltantes_previos = { ok: true, datos: r?.skus_salida ?? [] };
    }
  }

  // ── Venta del periodo: desde el día siguiente al inventario anterior hasta el día del corte ──
  let venta: ExtrasDelInforme['venta'];
  if (p.anterior && 'error' in p.anterior) venta = { ok: false, error: `sin periodo: la línea base no se pudo leer (${p.anterior.error})` };
  else if (!p.anterior || !p.sucursal || !p.fechaCorte) venta = { ok: true, datos: null };
  else {
    const desdeAnt = p.anterior.fecha;
    const hasta = p.fechaCorte;
    const suc = p.sucursal;
    venta = await pieza(t, async (sp) => {
      const filtro = `m.sucursal = :suc AND m.c1 = m.sucursal AND m.c2 = 'U' AND m.c3 = 'D' AND m.c4 IN (8, 10, 12)
        AND coalesce(m.c43, '') <> 'C' AND m.c9 >= CAST(:desde AS date) + 1 AND m.c9 < CAST(:hasta AS date) + 1`;
      const { rows } = (await sp.raw(
        `SELECT count(*)::int AS documentos, coalesce(sum(m.c16 - coalesce(m.c14, 0) - coalesce(m.c15, 0)), 0)::float8 AS venta
           FROM kepler_ods.kdm1 m WHERE ${filtro}`,
        { suc, desde: desdeAnt, hasta },
      )) as { rows: { documentos: number; venta: number }[] };
      // El costo de lo vendido lee renglones (kdm2): savepoint propio con límite de tiempo; si se pasa, NO MEDIDO.
      const costo = await pieza(sp, async (sp2) =>
        conTiempo(sp2, TIMEOUT_COSTO_DE_VENTA, async () => {
          const { rows: l } = (await sp2.raw(
            `SELECT coalesce(sum(l.c26), 0)::float8 AS costo
               FROM kepler_ods.kdm1 m
               JOIN kepler_ods.kdm2 l ON l.sucursal = m.sucursal AND l.c1 = m.c1 AND l.c2 = m.c2 AND l.c3 = m.c3
                                     AND l.c4 = m.c4 AND l.c5 = m.c5 AND l.c6 = m.c6
              WHERE ${filtro} AND btrim(l.c8) NOT IN ${SKUS_DE_SERVICIO}`,
            { suc, desde: desdeAnt, hasta },
          )) as { rows: { costo: number }[] };
          return Number(l[0]?.costo ?? 0);
        }),
      );
      // «¿Se vendió?» por producto: la matvista canónica de margen (sucursal × producto × día), por su índice
      // (warehouse_id, product_id): 51–78 ms en la 01 contra 5 s leyendo kdm2. Cruzado en prod (2026-12-02):
      // 532 de 600 productos vendidos por los dos caminos.
      const vendidos = await pieza(sp, async (sp2) => {
        if (!(await existeRel(sp2, 'analytics.mv_erp_margin_daily'))) throw new Error('la matvista analytics.mv_erp_margin_daily no existe en esta base');
        const { rows: v } = (await sp2.raw(
          `SELECT DISTINCT btrim(m.sku) AS sku
             FROM analytics.mv_erp_margin_daily m
            WHERE m.tenant_id = public.current_tenant_id() AND m.warehouse_id = :wh
              AND m.product_id = ANY (ARRAY(SELECT i.product_id FROM commercial.inventory_count_items i WHERE i.count_id = :id AND i.product_id IS NOT NULL))
              AND m.sale_date >= CAST(:desde AS date) + 1 AND m.sale_date <= CAST(:hasta AS date) AND m.unidades_vendidas > 0`,
          { wh: p.warehouseId, id, desde: desdeAnt, hasta },
        )) as { rows: { sku: string }[] };
        return v.map((r) => r.sku);
      });
      const desdeDia = new Date(`${desdeAnt}T00:00:00Z`);
      desdeDia.setUTCDate(desdeDia.getUTCDate() + 1);
      const v: VentaDelPeriodo = {
        desde: desdeDia.toISOString().slice(0, 10),
        hasta,
        desde_origen: 'inventario_anterior_kepler',
        documentos: Number(rows[0]?.documentos ?? 0),
        venta_sin_impuestos: Math.round(Number(rows[0]?.venta ?? 0) * 100) / 100,
        costo_de_venta_sin_iva: costo.ok ? Math.round(costo.datos * 100) / 100 : null,
        costo_de_venta_motivo: costo.ok ? null : `leer el costo renglón por renglón en Kepler pasó de ${TIMEOUT_COSTO_DE_VENTA} (${costo.error})`,
      };
      return { venta: v, vendidos: vendidos.ok ? vendidos.datos : null };
    });
  }

  const hallazgos = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_findings'))) throw falta('commercial.inventory_count_findings');
    const { rows } = (await sp.raw(
      `SELECT f.id::text, f.numero, f.hallazgo, f.evidencia, f.impacto_sin_iva::float8 AS impacto, f.causa_raiz, f.accion,
              COALESCE(f.dueno, u.nombre) AS dueno, f.dueno_user_id::text, f.fecha_compromiso, f.estado, f.item_id::text,
              f.investigation_id::text, f.version_desde, f.updated_at
         FROM commercial.inventory_count_findings f
         LEFT JOIN identity.users u ON u.id = f.dueno_user_id
        WHERE f.count_id = ? ORDER BY f.numero`,
      [id],
    )) as { rows: { id: string; numero: number; hallazgo: string; evidencia: string | null; impacto: number | null; causa_raiz: string | null; accion: string | null; dueno: string | null; dueno_user_id: string | null; fecha_compromiso: Date | string | null; estado: EstadoDeHallazgo; item_id: string | null; investigation_id: string | null; version_desde: number; updated_at: Date | string }[] };
    return rows.map((r): Hallazgo => ({
      id: r.id, numero: Number(r.numero), hallazgo: r.hallazgo, evidencia: r.evidencia, impacto_sin_iva: num(r.impacto), causa_raiz: r.causa_raiz,
      accion: r.accion, dueno: r.dueno, dueno_user_id: r.dueno_user_id, fecha_compromiso: fecha(r.fecha_compromiso), estado: r.estado,
      item_id: r.item_id, investigation_id: r.investigation_id, version_desde: Number(r.version_desde), actualizado_en: iso(r.updated_at) ?? '',
    }));
  });

  const expedientes = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_investigations'))) throw falta('commercial.inventory_investigations');
    const { rows } = (await sp.raw(
      `SELECT v.id::text, v.folio, p.sku, v.difference::float8 AS diferencia, v.value_at_cost::float8 AS valor, v.unit_cost::float8 AS costo,
              v.status AS estado, v.root_cause AS causa_raiz
         FROM commercial.inventory_investigations v LEFT JOIN catalog.products p ON p.id = v.product_id
        WHERE v.source_count_id = ? ORDER BY abs(v.value_at_cost) DESC NULLS LAST`,
      [id],
    )) as { rows: { id: string; folio: string; sku: string | null; diferencia: number; valor: number | null; costo: number | null; estado: string; causa_raiz: string | null }[] };
    // ⚠️ La tabla guarda `unit_cost` 0 cuando no hubo costo (deuda de D): un valor sin costo NO es $0.
    return rows.map((r): ExpedienteDelFolio => ({
      id: r.id, folio: r.folio, sku: r.sku, diferencia: Number(r.diferencia), valor_sin_iva: r.costo ? num(r.valor) : null, estado: r.estado, causa_raiz: r.causa_raiz,
    }));
  });

  const versiones = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_reports'))) throw falta('commercial.inventory_count_reports');
    const { rows: vs } = (await sp.raw(
      `SELECT id::text, version, estado, cambios, huella, firmado_en FROM commercial.inventory_count_reports WHERE count_id = ? ORDER BY version DESC`,
      [id],
    )) as { rows: { id: string; version: number; estado: 'borrador' | 'firmado'; cambios: string | null; huella: string | null; firmado_en: Date | string | null }[] };
    const ultima = vs[0];
    let firmas: FirmaDelInforme[] = [];
    if (ultima) {
      const { rows: fs } = (await sp.raw(
        `SELECT s.papel, s.user_id::text, u.nombre, s.signed_at, s.nota
           FROM commercial.inventory_count_report_signatures s LEFT JOIN identity.users u ON u.id = s.user_id
          WHERE s.report_id = ? ORDER BY s.signed_at`,
        [ultima.id],
      )) as { rows: { papel: PapelDeFirma; user_id: string; nombre: string | null; signed_at: Date | string; nota: string | null }[] };
      firmas = fs.map((f) => ({ papel: f.papel, rotulo: ROTULO_DE_PAPEL[f.papel], persona: f.nombre, user_id: f.user_id, firmado_en: iso(f.signed_at) ?? '', nota: f.nota }));
    }
    const versionesLeidas: VersionLeida[] = vs.map((v) => ({ version: Number(v.version), estado: v.estado, cambios: v.cambios, huella: v.huella, firmado_en: iso(v.firmado_en) }));
    return { versiones: versionesLeidas, firmas };
  });

  const aprobaciones = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_approvals'))) throw falta('commercial.inventory_count_approvals');
    const { rows } = (await sp.raw(
      `SELECT u.nombre AS quien, a.approved_at, a.variance_value_abs::float8 AS valor, (a.revoked_at IS NULL) AS vigente
         FROM commercial.inventory_count_approvals a LEFT JOIN identity.users u ON u.id = a.approved_by
        WHERE a.count_id = ? ORDER BY a.approved_at`,
      [id],
    )) as { rows: { quien: string | null; approved_at: Date | string; valor: number | null; vigente: boolean }[] };
    return rows.map((r) => ({ quien: r.quien, en: iso(r.approved_at) ?? '', valor_sin_iva: num(r.valor), vigente: r.vigente === true }));
  });

  const recuentos = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_recounts'))) throw falta('commercial.inventory_count_recounts');
    const { rows } = (await sp.raw(
      `SELECT count(DISTINCT item_id)::int AS enviados,
              count(DISTINCT item_id) FILTER (WHERE result = 'encontrado')::int AS encontrados,
              count(DISTINCT item_id) FILTER (WHERE result = 'no_esta')::int AS no_estaban
         FROM commercial.inventory_count_recounts
        WHERE count_id = ? AND list NOT IN (${SQL_LISTAS_SEGUIMIENTO})`, // [ICR.SEG.2] sin las tareas del seguimiento
      [id],
    )) as { rows: { enviados: number; encontrados: number; no_estaban: number }[] };
    return { enviados: Number(rows[0]?.enviados ?? 0), encontrados: Number(rows[0]?.encontrados ?? 0), no_estaban: Number(rows[0]?.no_estaban ?? 0) };
  });

  const exclusiones = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_out_of_route'))) throw falta('commercial.inventory_count_out_of_route');
    const { rows } = (await sp.raw(`SELECT kind, note FROM commercial.inventory_count_out_of_route WHERE count_id = ? ORDER BY kind`, [id])) as { rows: { kind: string; note: string }[] };
    const ROT: Record<string, string> = { transito: 'Tránsito', camionetas: 'Camionetas de ruta', terceros: 'Mercancía de terceros (consignación)' };
    return rows.map((r) => ({ tipo: ROT[r.kind] ?? r.kind, nota: r.note }));
  });

  const actas = await pieza(t, async (sp) => {
    if (!(await existeRel(sp, 'commercial.inventory_count_coverage_acts'))) throw falta('commercial.inventory_count_coverage_acts');
    const { rows } = (await sp.raw(
      `SELECT a.pass, u.nombre, a.signed_at FROM commercial.inventory_count_coverage_acts a LEFT JOIN identity.users u ON u.id = a.signed_by
        WHERE a.count_id = ? ORDER BY a.pass, a.signed_at`,
      [id],
    )) as { rows: { pass: number; nombre: string | null; signed_at: Date | string }[] };
    return rows.map((r) => ({ vuelta: Number(r.pass), firmo: r.nombre, en: iso(r.signed_at) ?? '' }));
  });

  // `[ICR.Z1.7]` Qué parte de lo contado vino de cada tipo de ubicación (agente M): la misma lectura del endpoint.
  const por_tipo = await pieza(t, (sp) => leerLoContadoPorTipo(sp, id));

  // `[ICR.Z1.17]` Códigos de barras que marcaron otro producto (agente S): la misma lectura de `GET :id/codigos-cruzados`.
  const codigos_cruzados = await pieza(t, (sp) => leerCodigosCruzados(sp, id));

  const otras_sucursales = await pieza(t, async (sp) => {
    const { rows } = (await sp.raw(
      `SELECT count(*)::int AS n FROM commercial.inventory_counts c
        WHERE c.type = 'full' AND c.status = 'reconciled' AND c.id <> ? AND c.warehouse_id IS DISTINCT FROM ?
          AND ${noEsFolioDePrueba('c')}`,
      [id, p.warehouseId],
    )) as { rows: { n: number }[] };
    return Number(rows[0]?.n ?? 0);
  });

  return { clases, categorias, promociones, anterior, faltantes_previos, venta, hallazgos, expedientes, versiones, aprobaciones, recuentos, exclusiones, actas, otras_sucursales, por_tipo, codigos_cruzados };
}
