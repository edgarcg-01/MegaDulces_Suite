import type { Knex } from 'knex';
import { esCodigoSimbolico } from '@megadulces/contracts';

/**
 * `[MKT.55]` «Valida el SKU de la promoción» (PM, punto 1): al anotar un código de Kepler en una
 * promoción con proveedor se ve QUÉ ES ese código y QUÉ HA SIDO, antes de anotarlo.
 *
 *  · Hoy: si existe en Kepler (`kdii`), su nombre y si es promoción. La regla de «es promoción» NO se
 *    escribe aquí: es `esCodigoSimbolico` (`libs/contracts`, la misma de la etiquetera y el verificador):
 *    «= GRATIS» en el nombre, o $0.01 en TODAS las plazas en pieza y paquete/caja.
 *  · Con qué promociones ha estado: Kepler REUTILIZA los códigos y la línea vendida guarda el nombre de ESE
 *    momento (`kdm2.c10`, ERP_KEPLER §2.9). Agrupando por nombre sale la historia, con su primera y última
 *    venta y las plazas. Desde la venta más antigua del ODS (2025-01-01).
 *  · Si «venció»: Kepler NO guarda vigencia de estos códigos. Lo único que se puede decir es la última
 *    venta («sin venta desde…»): se dice así, nunca «vencida» (ADR-056).
 *
 * Sólo AVISA, no bloquea (recomendación aceptada por el dev): Kepler puede dar de alta el código después.
 * Medido en prod (sólo lectura, 2026-11-27): ficha + historia, 12–104 ms por código (ver `SQL_HISTORIA_KEPLER`).
 */

export interface NombreVendido {
  nombre: string;
  primera: string;
  ultima: string;
  tickets: number;
  plazas: string[];
}

export type AvisoCodigo = 'no_existe' | 'no_es_promocion' | 'reutilizado' | 'nunca_vendido' | 'sin_venta_reciente';

export interface CodigoKepler {
  code: string;
  existe: boolean;
  nombre_hoy: string | null;
  es_promocion: boolean;
  /** Del más reciente al más viejo. El primero con el nombre de hoy se marca `actual`. */
  historial: Array<NombreVendido & { actual: boolean }>;
  ultima_venta: string | null;
  dias_sin_venta: number | null;
  avisos: Array<{ tipo: AvisoCodigo; texto: string }>;
  /** Hasta dónde llega la historia (la venta más antigua del ODS). */
  historia_desde: string;
  consultado_at: string;
}

export const HISTORIA_DESDE = '2025-01-01';
/** Más días sin venta que esto se avisa (sólo un aviso: Kepler no dice si venció). */
export const DIAS_SIN_VENTA_AVISO = 28;

const DIA = 86_400_000;
const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA);
const fechaLarga = (ymd: string) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(`${ymd}T00:00:00Z`)).replace('.', '');

/** Un código de Kepler: letras y números, hasta 20 (los de promoción son de 5 dígitos). */
export const esCodigoValido = (code: string) => /^[0-9A-Za-z]{1,20}$/.test(code);

/**
 * La regla, pura: de las filas de `kdii` (una por plaza) y de la historia (una por nombre × plaza)
 * a lo que se muestra. Probada en `promo-agreements.codigo-kepler.spec.ts`.
 */
export function armarCodigoKepler(p: {
  code: string;
  hoy: string;
  /** `kdii` agregado: nombre (00 primero), y si en TODAS las plazas cuesta $0.01. Sin fila = no existe. */
  ficha: { nombre: string | null; centavo_en_todas: boolean | null } | null;
  historia: Array<{ nombre: string; plaza: string; tickets: number; primera: string; ultima: string }>;
}): Omit<CodigoKepler, 'consultado_at'> {
  const existe = p.ficha !== null;
  const nombreHoy = p.ficha?.nombre?.trim() || null;
  const esPromo = existe && esCodigoSimbolico(nombreHoy, p.ficha?.centavo_en_todas ?? null);

  const porNombre = new Map<string, NombreVendido>();
  for (const h of p.historia) {
    const nombre = h.nombre.trim();
    if (!nombre) continue;
    const a = porNombre.get(nombre) ?? { nombre, primera: h.primera, ultima: h.ultima, tickets: 0, plazas: [] };
    a.tickets += h.tickets;
    if (h.primera < a.primera) a.primera = h.primera;
    if (h.ultima > a.ultima) a.ultima = h.ultima;
    if (!a.plazas.includes(h.plaza)) a.plazas.push(h.plaza);
    porNombre.set(nombre, a);
  }
  const normal = (s: string | null) => String(s ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  const historial = [...porNombre.values()]
    .map((x) => ({ ...x, plazas: [...x.plazas].sort(), actual: normal(x.nombre) === normal(nombreHoy) }))
    .sort((a, b) => b.ultima.localeCompare(a.ultima) || b.primera.localeCompare(a.primera));

  const ultima = historial.length ? historial[0].ultima : null;
  const sinVenta = ultima ? dias(ultima, p.hoy) : null;
  const avisos: CodigoKepler['avisos'] = [];
  if (!existe) {
    avisos.push({ tipo: 'no_existe', texto: `El código ${p.code} no existe en Kepler. Si se va a dar de alta después, anótalo y revisa que el nombre coincida.` });
  } else if (!esPromo) {
    avisos.push({ tipo: 'no_es_promocion', texto: 'En Kepler este código no es una promoción: su nombre no dice «= GRATIS» y no cuesta $0.01 en todas las sucursales. Puede ser un producto.' });
  }
  const otros = historial.filter((h) => !h.actual);
  if (otros.length) {
    avisos.push({ tipo: 'reutilizado', texto: `Kepler ya usó este código para ${otros.length === 1 ? 'otra promoción' : `otras ${otros.length} promociones`}: revisa que sea la de hoy. Sólo cuentan las ventas de su vigencia.` });
  }
  if (existe && !historial.length) {
    avisos.push({ tipo: 'nunca_vendido', texto: `No tiene ninguna venta desde el ${fechaLarga(HISTORIA_DESDE)}.` });
  } else if (sinVenta !== null && sinVenta > DIAS_SIN_VENTA_AVISO) {
    avisos.push({ tipo: 'sin_venta_reciente', texto: `Sin venta desde el ${fechaLarga(ultima!)} (${sinVenta} días). Kepler no guarda si ya venció; sólo sabemos que no se vende.` });
  }

  return {
    code: p.code, existe, nombre_hoy: nombreHoy, es_promocion: esPromo, historial,
    ultima_venta: ultima, dias_sin_venta: sinVenta, avisos, historia_desde: HISTORIA_DESDE,
  };
}

/** `kdii`: el nombre (el de la 00 si está) y si en TODAS las plazas cuesta $0.01 en pieza y paquete/caja. */
export const SQL_FICHA_KEPLER = `/* mkt:codigo-kepler:ficha */
  SELECT COALESCE(max(btrim(c2::text)) FILTER (WHERE btrim(sucursal::text) = '00'), max(btrim(c2::text))) AS nombre,
         bool_and(c90 = 0.01 AND coalesce(c91, 0) <= 0.01) AS centavo_en_todas
    FROM kepler_ods.kdii
   WHERE btrim(c1::text) = ?
  HAVING count(*) > 0`;

/**
 * La historia: el nombre con que se VENDIÓ (`kdm2.c10`), por plaza. Filtro canónico de venta: U-D, tipos
 * 8/10/12, sin réplica (`c1 = sucursal`), sin cancelados (`c43 <> 'C'`). ⚠️ El anti-réplica descarta los
 * documentos de RUTA (ERP_KEPLER §3.z.3): la historia es la de mostrador y mayoreo; se declara en pantalla.
 */
// ⚠️ Primero las líneas del código por el índice `ix_kdm2_sku_venta` (MATERIALIZED), DESPUÉS sus encabezados.
// Medido en prod (sólo lectura, 2026-11-27): con la unión directa el planeador recorría `kdm1` y tardaba
// 12–18 s por código (hasta uno que no existe); así, 12–104 ms con los mismos resultados.
export const SQL_HISTORIA_KEPLER = `/* mkt:codigo-kepler:historia */
  WITH l AS MATERIALIZED (
    SELECT d.sucursal, d.c1, d.c2, d.c3, d.c4, d.c5, d.c6, btrim(d.c10) AS nombre
      FROM kepler_ods.kdm2 d
     WHERE btrim(d.c8) = ? AND d.c2 = 'U' AND d.c3 = 'D')
  SELECT l.nombre, btrim(l.sucursal) AS plaza,
         count(DISTINCT (l.sucursal, l.c5, l.c6))::int AS tickets,
         min(h.c9::date)::text AS primera, max(h.c9::date)::text AS ultima
    FROM l
    JOIN kepler_ods.kdm1 h ON h.sucursal = l.sucursal AND h.c1 = l.c1 AND h.c2 = l.c2 AND h.c3 = l.c3
                          AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
   WHERE (h.c4)::integer IN (8, 10, 12)
     AND btrim(coalesce(h.c1, '')) = btrim(h.sucursal)
     AND coalesce(nullif(btrim(h.c43), ''), '') <> 'C'
     AND h.c9::date >= ?::date
   GROUP BY 1, 2`;

export async function leerCodigoKepler(trx: Knex | Knex.Transaction, code: string, hoy: string): Promise<CodigoKepler> {
  const [ficha, historia] = await Promise.all([
    trx.raw(SQL_FICHA_KEPLER, [code]),
    trx.raw(SQL_HISTORIA_KEPLER, [code, HISTORIA_DESDE]),
  ]);
  const f = (ficha.rows as Array<Record<string, unknown>>)[0];
  return {
    ...armarCodigoKepler({
      code, hoy,
      ficha: f ? { nombre: f['nombre'] == null ? null : String(f['nombre']), centavo_en_todas: typeof f['centavo_en_todas'] === 'boolean' ? f['centavo_en_todas'] : null } : null,
      historia: (historia.rows as Array<Record<string, unknown>>).map((r) => ({
        nombre: String(r['nombre'] ?? ''), plaza: String(r['plaza'] ?? ''), tickets: Number(r['tickets'] ?? 0),
        primera: String(r['primera']), ultima: String(r['ultima']),
      })),
    }),
    consultado_at: new Date().toISOString(),
  };
}
