import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantCacheService, TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  NOTA_SAT_REVISION_ESTADOS, type NotaSatRevision, type NotaSatRevisionBody, type NotaSatRevisionEstado, type NotasSatDeAcreedorResponse,
  type NotasSatResponse,
} from '@megadulces/contracts';
import { normaFiscalDelCfdi, type CfdiParaNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import { sqlDiaDelCfdi } from '../shared/dia-del-cfdi.sql';
import { NOTAS_TROZO_RELACIONES_SQL } from '../goods-receipt-proofs/goods-receipt-expediente.service';
import {
  VENTANA_FACTURA, VENTANA_NOTA, aplicarRevisiones, clasificarNotasSat, notasDeAcreedor,
  type FacturaCfdiCruda, type FacturaKeplerCruda, type NotaKeplerCruda, type NotaSatCruda, type RfcAcreedorCrudo,
} from './notas-sat.engine';

/**
 * `[ECA.10.2]` **Notas del SAT que Kepler no descontó** — lectura derivada (sin importer, sin copia) y la marca de la
 * persona que las revisa. Anexo NS de ECA.
 *
 *  · Notas    = `fiscal.cfdis` recibidas tipo `E`, no canceladas, con el trozo `CfdiRelacionados` del XML.
 *  · Facturas = `fiscal.cfdis` por UUID (los que relacionan las notas).
 *  · RFC      = `analytics.v_supplier_rfc`: el RFC resuelto (`[PGP.31]`, gana el CFDI) y el crudo de Kepler.
 *  · Kepler   = `kepler_ods.kdxe` (facturas `A` 10/20; notas `D` 40/55) + `kdxf` (lo aplicado), sin cancelados
 *               (`kdm1.c43 = 'C'`, sin `btrim`: ver `[ECA.7]`).
 *  · Marca    = `finance.sat_credit_note_reviews` (HITL, D-NS4): la viva es la que no tiene `undone_at`.
 *
 * Costo medido en prod (2026-12-04, servicio real en sólo lectura, un año de notas): notas 0.75–1.1 s (destostar el XML),
 * facturas 0.1 s, RFC 0.3–0.6 s, Kepler 0.3–0.5 s → **≈2 s** la lectura completa, y 22–27 s en dos corridas con prod cargado. Por eso la clasificación se guarda
 * `CACHE_MS` en el caché por tenant (`TenantCacheService`, Redis; si no contesta, se calcula) y la MARCA se lee siempre
 * al momento y se sobrepone (`aplicarRevisiones`): quien marca lo ve al instante. ⚠️ La factura se busca por `uuid`
 * tal cual (60 ms); con `upper(uuid)` la misma consulta tarda ~1 s. Se mandan las dos grafías del UUID.
 */
const CACHE_MS = 180_000;
const TABLA = 'finance.sat_credit_note_reviews';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** D-NS3: por defecto, un año de timbrado; nunca antes de 2025. */
const DIAS_POR_DEFECTO = 365;
/** Claves de acreedor de Kepler: la misma regla que el estado de cuenta (`CODIGO` de `creditor-statements.service`). */
const CODIGO = /^[A-Za-z0-9.-]{1,20}$/;
/**
 * `[ECA.10.5]` Los RFC de UNA clave, con la misma regla que `SQL_RFC` (el resuelto y el crudo limpio): con ellos se buscan
 * sus notas. Medido en prod el 2026-12-05: 130–215 ms por clave.
 */
const SQL_RFC_DE_CLAVE = `
SELECT DISTINCT r AS rfc FROM (
  SELECT upper(rfc) AS r FROM analytics.v_supplier_rfc WHERE proveedor_code = ? AND rfc IS NOT NULL
  UNION ALL
  SELECT upper(regexp_replace(rfc_crudo, '[^A-Za-z0-9&Ññ]', '', 'g')) FROM analytics.v_supplier_rfc WHERE proveedor_code = ? AND rfc_crudo IS NOT NULL) x
 WHERE r <> '' ORDER BY 1`;
const DESDE_MINIMO = '2025-01-01';

const SQL_NOTAS = `
SELECT n.uuid, upper(n.emisor_rfc) AS rfc, coalesce(n.emisor_nombre, '') AS emisor, n.serie, n.folio,
       ${sqlDiaDelCfdi('n')} AS fecha,
       (n.total * coalesce(CASE WHEN n.moneda = 'USD' THEN n.tipo_cambio END, 1))::float8 AS total,
       (coalesce(n.aso_contabilidad, false)
        OR EXISTS (SELECT 1 FROM analytics.gl_poliza_lines g
                    WHERE g.tenant_id = n.tenant_id AND upper(g.cfdi_uuid) = upper(n.uuid))) AS en_contpaqi,
       ${NOTAS_TROZO_RELACIONES_SQL},
       n.rol, n.estatus_sat, n.fecha AS fecha_cfdi, n.metodo_pago, n.forma_pago, n.receptor_uso_cfdi, n.receptor_regimen,
       n.emisor_regimen, n.emisor_rfc, n.tipo_comprobante
  FROM fiscal.cfdis n
 WHERE n.tenant_id = public.current_tenant_id() AND n.rol = 'recibidas' AND n.tipo_comprobante = 'E' AND n.fecha >= ?::date
 ORDER BY n.uuid`;

/**
 * La nota cancelada ante el SAT no rebaja nada: sale del universo. Quién está cancelada lo dice la norma fiscal
 * (`normaFiscalDelCfdi`, regla N0, anexo NF §3), no una comparación escrita aquí (`check:norma-fiscal`).
 */
function notaCancelada(n: CfdiParaNorma, hoy: string): boolean {
  return normaFiscalDelCfdi({ cfdi: n, uso: 'compra', fecha_operacion: hoy, hoy }).motivos.some((m) => m.regla === 'cancelada');
}

const SQL_FACTURAS = `
SELECT c.uuid, upper(c.emisor_rfc) AS rfc, c.serie, c.folio, ${sqlDiaDelCfdi('c')} AS fecha,
       (c.total * coalesce(CASE WHEN c.moneda = 'USD' THEN c.tipo_cambio END, 1))::float8 AS total,
       c.tipo_comprobante AS tipo
  FROM fiscal.cfdis c
 WHERE c.tenant_id = public.current_tenant_id() AND c.uuid = ANY(?::text[])
 ORDER BY c.uuid`;

const SQL_RFC = `
SELECT acreedor, rfc, nombre FROM (
  SELECT DISTINCT ON (proveedor_code, r) proveedor_code AS acreedor, r AS rfc, proveedor_nombre AS nombre, sucursal
    FROM (SELECT proveedor_code, proveedor_nombre, sucursal, upper(rfc) AS r FROM analytics.v_supplier_rfc WHERE rfc IS NOT NULL
          UNION ALL
          SELECT proveedor_code, proveedor_nombre, sucursal, upper(regexp_replace(rfc_crudo, '[^A-Za-z0-9&Ññ]', '', 'g'))
            FROM analytics.v_supplier_rfc WHERE rfc_crudo IS NOT NULL) x
   WHERE r = ANY(?::text[])
   ORDER BY proveedor_code, r, (sucursal <> '00'), sucursal) y`;

const NO_CANCELADO = (alias: string, nat: string) => `
  NOT EXISTS (SELECT 1 FROM kepler_ods.kdm1 k
               WHERE k.sucursal = ${alias}.sucursal AND k.c1 = ${alias}.c1 AND k.c2 = 'X' AND k.c3 = '${nat}'
                 AND k.c4 = ${alias}.c4 AND k.c5 = ${alias}.c5 AND k.c6 = ${alias}.c6 AND k.c43 = 'C')`;

/**
 * Facturas de Kepler (entradas 20 y gastos 10) con lo aplicado por tipo de cargo, sin cargos cancelados. `dinero` es lo que
 * salió del banco por ella: transferencia (26), cheque (25) y anticipo aplicado (60) — una factura saldada con un anticipo
 * también se pagó (la revisión del PR lo encontró: contada como «otros», una nota que la anula salía C2 en vez de C4).
 */
const SQL_FACTURAS_KEPLER = `
WITH e AS (
  SELECT x.sucursal, x.c1, x.c2, x.c4, x.c5, x.c6, btrim(x.c2) AS acreedor, btrim(x.c6) AS folio, x.c7::date AS fecha,
         nullif(btrim(x.c16), '') AS referencia, x.c11::float8 AS importe
    FROM kepler_ods.kdxe x
   WHERE btrim(x.c1) = x.sucursal AND x.c3 = 'A' AND x.c4 IN (10, 20) AND btrim(x.c2) = ANY(?::text[])
     AND x.c7 >= ?::date AND x.c11 > 0.005
),
ap AS (
  SELECT f.sucursal, f.c1, f.c2, f.c7, f.c8, f.c9,
         sum(f.c10) FILTER (WHERE f.c4 IN (40, 55)) AS notas,
         sum(f.c10) FILTER (WHERE f.c4 IN (25, 26, 60)) AS dinero,
         sum(f.c10) FILTER (WHERE f.c4 NOT IN (25, 26, 40, 55, 60)) AS otros
    FROM kepler_ods.kdxf f
   WHERE btrim(f.c1) = f.sucursal AND f.c7 IN (10, 20) AND btrim(f.c2) = ANY(?::text[]) AND f.c3 >= ?::date
     AND ${NO_CANCELADO('f', 'D')}
   GROUP BY 1, 2, 3, 4, 5, 6
)
SELECT e.sucursal, e.acreedor, e.c4::int AS tipo, e.c5::int AS sub, e.folio, to_char(e.fecha, 'YYYY-MM-DD') AS fecha, e.referencia, e.importe,
       coalesce(ap.notas, 0)::float8 AS notas, coalesce(ap.dinero, 0)::float8 AS dinero, coalesce(ap.otros, 0)::float8 AS otros
  FROM e
  LEFT JOIN ap ON ap.sucursal = e.sucursal AND ap.c1 = e.c1 AND ap.c2 = e.c2 AND ap.c7 = e.c4 AND ap.c8 = e.c5 AND ap.c9 = e.c6
 ORDER BY e.sucursal, e.acreedor, e.c4, e.folio`;

/** Notas de crédito (55) y devoluciones (40) de Kepler, sin canceladas: las sueltas de la clase B. */
const SQL_NOTAS_KEPLER = `
SELECT x.sucursal, btrim(x.c2) AS acreedor, x.c4::int AS tipo, btrim(x.c6) AS folio, to_char(x.c7, 'YYYY-MM-DD') AS fecha,
       x.c11::float8 AS importe
  FROM kepler_ods.kdxe x
 WHERE btrim(x.c1) = x.sucursal AND x.c3 = 'D' AND x.c4 IN (40, 55) AND btrim(x.c2) = ANY(?::text[])
   AND x.c7 >= ?::date AND x.c11 > 0.005 AND ${NO_CANCELADO('x', 'D')}
 ORDER BY x.sucursal, 2, x.c4, 4`;

const restaDias = (fecha: string, dias: number): string => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

@Injectable()
export class NotasSatService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cache: TenantCacheService,
  ) {}

  /**
   * `[ECA.10.5]` La lectura cara que está EN CURSO, por tenant y llave: si el caché venció y llegan varias pantallas a la
   * vez (cinco acreedores abiertos seguidos en el estado de cuenta), esperan la MISMA lectura en vez de lanzar cinco de 2
   * a 27 s contra el ODS (revisión del PR: `TenantCacheService.getOrSet` no las junta).
   */
  private readonly enCurso = new Map<string, Promise<NotasSatResponse>>();

  /**
   * `GET /finance/sat-credit-notes` — las notas del SAT contra Kepler desde `desde` (AAAA-MM-DD). `releer` (el botón
   * «Volver a leer») tira la lectura guardada y vuelve a leer Kepler y el SAT; sin él, se sirve la de hasta 3 minutos.
   */
  async leer(desde?: string, releer = false): Promise<NotasSatResponse> {
    const tenant = this.tenantCtx.requireTenantId();
    const hoy = todayMx();
    const d = this.desde(desde, hoy);
    const llave = `eca10:notas-sat:${d}:${hoy}`;
    if (releer) await this.cache.invalidate(llave);
    const enCurso = `${tenant}|${llave}`;
    let lectura = this.enCurso.get(enCurso);
    if (!lectura) {
      lectura = this.cache.getOrSet(llave, CACHE_MS, () => this.clasificar(d, hoy)).finally(() => this.enCurso.delete(enCurso));
      this.enCurso.set(enCurso, lectura);
    }
    const clasificado = await lectura;
    const revisiones = await this.tk.run((trx) => this.revisiones(trx));
    return aplicarRevisiones(clasificado, revisiones);
  }

  /**
   * `[ECA.10.5]` `GET /finance/sat-credit-notes/acreedor/:codigo` — las notas de UN acreedor, para su estado de cuenta.
   * La misma lectura guardada (3 min) y la misma marca viva que la pestaña, filtradas: no hay un segundo motor. Ni
   * «Actualizar» del estado de cuenta tira la lectura guardada: releer cuesta de 2 a 27 s a todos (anexo §7.3).
   */
  async leerDeAcreedor(codigoIn: string): Promise<NotasSatDeAcreedorResponse> {
    const codigo = String(codigoIn ?? '').trim();
    if (!CODIGO.test(codigo)) throw new BadRequestException('Clave de acreedor no válida.');
    const [r, rfcs] = await Promise.all([
      this.leer(),
      this.tk.run(async (trx) => ((await trx.raw(SQL_RFC_DE_CLAVE, [codigo, codigo])).rows as { rfc: string }[]).map((x) => x.rfc)),
    ]);
    return notasDeAcreedor(r, codigo, rfcs);
  }

  /** La lectura cara: notas, facturas, RFC y Kepler, clasificados SIN las marcas (que se sobreponen al leer). */
  private clasificar(d: string, hoy: string): Promise<NotasSatResponse> {
    return this.tk.run(async (trx) => {
      const notas = ((await trx.raw(SQL_NOTAS, [d])).rows as (NotaSatCruda & CfdiParaNorma & { fecha_cfdi: Date | string })[])
        .filter((n) => !notaCancelada({ ...n, fecha: n.fecha_cfdi }, hoy));
      const rels = new Set<string>();
      for (const n of notas) for (const m of String(n.relaciones_xml ?? '').matchAll(/UUID="([0-9A-Fa-f-]{36})"/g)) {
        rels.add(m[1].toUpperCase());
        rels.add(m[1].toLowerCase());
      }
      const facturas = rels.size ? ((await trx.raw(SQL_FACTURAS, [[...rels]])).rows as FacturaCfdiCruda[]) : [];
      const rfcsBuscados = [...new Set([...notas, ...facturas].map((x) => x.rfc).filter(Boolean))];
      const rfcs = rfcsBuscados.length ? ((await trx.raw(SQL_RFC, [rfcsBuscados])).rows as RfcAcreedorCrudo[]) : [];
      const acreedores = [...new Set(rfcs.map((r) => r.acreedor))];
      // Las facturas de Kepler desde 15 días antes de la factura del CFDI más vieja que relacionan las notas, pero no
      // más de 400 días antes del inicio: una nota que relaciona una factura de hace años no debe barrer todo Kepler
      // (esa factura queda sin pareja, D4, y se declara).
      const fechas = facturas.map((f) => f.fecha).filter(Boolean).sort();
      const piso = restaDias(d, 400);
      const desdeFacturas = [restaDias(fechas[0] ?? d, VENTANA_FACTURA.antes), piso].sort()[1];
      const facturasKepler = acreedores.length
        ? ((await trx.raw(SQL_FACTURAS_KEPLER, [acreedores, desdeFacturas, acreedores, desdeFacturas])).rows as FacturaKeplerCruda[]) : [];
      const notasKepler = acreedores.length
        ? ((await trx.raw(SQL_NOTAS_KEPLER, [acreedores, restaDias(d, VENTANA_NOTA.antes)])).rows as NotaKeplerCruda[]) : [];
      return clasificarNotasSat({
        hoy, desde: d, al: new Date().toISOString(), notas, facturas, rfcs, facturasKepler, notasKepler, revisiones: new Map(),
      });
    });
  }

  /** `PUT /finance/sat-credit-notes/:uuid/review` — deja dicho qué se hizo con la nota. La marca anterior queda como historia. */
  async marcar(uuid: string, body: NotaSatRevisionBody, quien: string): Promise<{ uuid: string; revision: NotaSatRevision }> {
    this.tenantCtx.requireTenantId();
    const u = this.uuid(uuid);
    const estado = String(body?.estado ?? '') as NotaSatRevisionEstado;
    if (!NOTA_SAT_REVISION_ESTADOS.includes(estado)) {
      throw new BadRequestException('Di qué se hizo con la nota: capturada en Kepler, reclamada al proveedor o no aplica');
    }
    const motivo = String(body?.motivo ?? '').trim().replace(/\s+/g, ' ');
    // Caracteres reales, como `length()` de Postgres.
    const largo = [...motivo].length;
    if (estado === 'no_aplica' && largo < 3) throw new BadRequestException('Escribe por qué no aplica (de 3 a 300 letras): queda para todos');
    if (largo > 300) throw new BadRequestException('El motivo es de máximo 300 letras');
    const actor = String(quien ?? '').trim();
    if (!actor) throw new BadRequestException('No se sabe quién la marca: la sesión no trae usuario');
    return this.tk.run(async (trx) => {
      await this.exigeTabla(trx);
      const nota = await trx.raw(
        `SELECT 1 FROM fiscal.cfdis WHERE tenant_id = public.current_tenant_id() AND uuid = ANY(?::text[])
            AND rol = 'recibidas' AND tipo_comprobante = 'E' LIMIT 1`, [[u, u.toUpperCase()]]);
      if (!nota.rows.length) throw new NotFoundException('Esa nota de crédito no está entre las recibidas del SAT');
      try {
        await trx(TABLA).where({ cfdi_uuid: u }).whereNull('undone_at')
          .update({ undone_at: trx.fn.now(), undone_by: actor, updated_at: trx.fn.now(), updated_by: actor });
        const [fila] = await trx(TABLA).insert({
          tenant_id: trx.raw('public.current_tenant_id()'), cfdi_uuid: u, status: estado, reason: motivo || null,
          created_by: actor, updated_by: actor,
        }).returning(['created_at']);
        return { uuid: u, revision: { estado, motivo: motivo || null, por: actor, el: new Date(fila.created_at).toISOString() } };
      } catch (e: unknown) {
        const code = (e as { code?: string })?.code;
        if (code === '23505') throw new ConflictException('Otra persona acaba de marcar esa nota: vuelve a cargar');
        if (code === '23514') throw new BadRequestException('La marca o el motivo no son válidos');
        throw e;
      }
    });
  }

  /** `DELETE /finance/sat-credit-notes/:uuid/review` — quita la marca viva (queda como historia). */
  async quitar(uuid: string, quien: string): Promise<{ uuid: string; quitada: true }> {
    this.tenantCtx.requireTenantId();
    const u = this.uuid(uuid);
    const actor = String(quien ?? '').trim();
    if (!actor) throw new BadRequestException('No se sabe quién la quita: la sesión no trae usuario');
    return this.tk.run(async (trx) => {
      await this.exigeTabla(trx);
      const n = await trx(TABLA).where({ cfdi_uuid: u }).whereNull('undone_at')
        .update({ undone_at: trx.fn.now(), undone_by: actor, updated_at: trx.fn.now(), updated_by: actor });
      if (!n) throw new NotFoundException('Esa nota no tiene marca');
      return { uuid: u, quitada: true as const };
    });
  }

  private async revisiones(trx: Knex.Transaction): Promise<Map<string, NotaSatRevision>> {
    const out = new Map<string, NotaSatRevision>();
    if (!(await trx.schema.withSchema('finance').hasTable('sat_credit_note_reviews'))) return out;
    const filas = (await trx(TABLA).select('cfdi_uuid', 'status', 'reason', 'created_by', 'created_at').whereNull('undone_at')) as {
      cfdi_uuid: string; status: NotaSatRevisionEstado; reason: string | null; created_by: string; created_at: Date | string;
    }[];
    for (const f of filas) {
      out.set(f.cfdi_uuid, { estado: f.status, motivo: f.reason, por: f.created_by, el: new Date(f.created_at).toISOString() });
    }
    return out;
  }

  private async exigeTabla(trx: Knex.Transaction): Promise<void> {
    if (!(await trx.schema.withSchema('finance').hasTable('sat_credit_note_reviews'))) {
      throw new ConflictException('Marcar notas todavía no está habilitado en esta base (falta la migración de ECA.10)');
    }
  }

  private uuid(s: string): string {
    const u = String(s ?? '').trim().toLowerCase();
    if (!UUID_RE.test(u)) throw new BadRequestException('Ese no es el UUID de un CFDI');
    return u;
  }

  private desde(s: string | undefined, hoy: string): string {
    if (!s) return restaDias(hoy, DIAS_POR_DEFECTO);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) {
      throw new BadRequestException('La fecha de inicio va como AAAA-MM-DD');
    }
    if (s < DESDE_MINIMO) throw new BadRequestException(`La fecha de inicio no puede ser antes de ${DESDE_MINIMO}`);
    if (s > hoy) throw new BadRequestException('La fecha de inicio no puede ser en el futuro');
    return s;
  }
}
