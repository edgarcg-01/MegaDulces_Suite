import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  armarPlanDeFichaUnica,
  armarPlanDePrecio,
  armarPlanDeVolumen,
  cambiarEstado,
  cruzadosEntreUnidades,
  fichasDistintasEntreServidores,
  detectarTipo,
  historialDeEstados,
  leerMinimoEntreUnidades,
  leerReglaDeRedondeo,
  ObjectStorageService,
  sanitizarNombre,
  TenantContextService,
  TenantKnexService,
  TransicionNoPermitida,
  type EstadoDePrecioEnServidor,
  type PlanDePrecioEnServidor,
  type ReglaDeRedondeo,
} from '@megadulces/platform-core';
import {
  PRODUCT_PRICE_EVIDENCE_MAX_BYTES,
  PRODUCT_PRICE_MONEY,
  type DecideProductPriceChangeDto,
  type ProductPriceActiveChangeDto,
  type ProductPriceChangeActionResultDto,
  type ProductPriceChangeDetailDto,
  type ProductPriceChangeListDto,
  type ProductPriceChangeListQuery,
  type ProductPriceChangePlanDto,
  type ProductPriceChangeStatus,
  type ProductPriceChangeSummaryDto,
  type ProductPriceEvidenceDto,
  type ProductPriceReviewListDto,
  type ProductPriceSheetDto,
  type ProductPriceStateDto,
  type ProductPriceVolumeDto,
  type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import {
  armarEstados,
  casillasAFilas,
  estadoADto,
  faltantes,
  fichaUnicaADto,
  filasAPlan,
  filasAPlanes,
  folioDe,
  huellaDeEstados,
  huellaDeFichaUnica,
  mismaCaptura,
  MOTIVO_DE_VISTA_PREVIA,
  planADto,
  porQueNoOtro,
  seAplicaSinSegundaFirma,
  sePuedeProponer,
  validarPropuesta,
  type FilaCasilla,
  type FilaFicha,
  type FilaLista,
  type FilaTramo,
  type PropuestaValidada,
} from './estado-de-precio';
import { FICHAS_DEL_PRODUCTO_SQL, LISTA_DEL_PRODUCTO_SQL, SERVIDORES_ESPERADOS_SQL, TRAMOS_DEL_PRODUCTO_SQL } from './estado-de-precio.sql';
import { DESCONTINUADO, PRECIOS_POR_REVISAR_SQL } from './precios-por-revisar.sql';
import { avanceDeLaCaptura } from './testigo-de-ficha-unica';
import type { CasillaDelTestigo } from './testigo-de-kepler';
import { cambiosPublicados, conElPlan, escalasDelPlan, normalDespues, PRECIO_NORMAL_SQL, type FilaDelCatalogo } from './precio-publicado';

const CAMBIO = 'commercial.product_price_changes';
const CASILLA = 'commercial.product_price_change_fields';
const MAQUINA = 'product_price_change';
/** ⛔ Súbela cuando cambie el armador (`precio-producto.armador.ts`): el plan guardado se reproduce con su versión. */
export const VERSION_DEL_ARMADOR = 'CPK.1.2@2026-12-21';
/** `[CPK.1.7.3]` La del armador de escalas (`precio-por-volumen.armador.ts`), con la misma regla. */
export const VERSION_DEL_ARMADOR_DE_VOLUMEN = 'CPK.1.7.2@2026-12-29';
/** `[CPK.1.8.3]` La de la ficha única (`ficha-unica.armador.ts`), con la misma regla. */
export const VERSION_DEL_ARMADOR_DE_FICHA_UNICA = 'CPK.1.8.2@2026-12-30';
const ESTADOS: ProductPriceChangeStatus[] = ['proposed', 'approved', 'rejected', 'cancelled', 'expired', 'captured'];
/** `[CPK.1.4]` Dónde vive la evidencia en el almacenamiento privado. Sólo lo que está aquí se firma para abrirse. */
const CARPETA_DE_EVIDENCIA = 'cpk/evidencia';

/** `[CPK.1.4]` Lo que entrega el interceptor de archivos (multer) por cada archivo subido. */
export interface ArchivoDeEvidencia {
  originalname?: string;
  buffer?: Buffer;
  size?: number;
}

/** `[CPK.1.4]` Lo que se guardó en `inputs.servers` al proponer: la ficha de cada base tal como se leyó. */
interface FichaGuardada {
  servidor?: string;
  ficha?: { proveedor?: string; precios?: (string | null)[]; unidades?: [string | null, string | null, string | null]; iva?: string | null; ieps?: string | null };
  lista?: { proveedor?: string }[];
}

/** Lo más que baja «Precios por revisar» de una vez; si hay más, la pantalla dice «N de M». */
const TOPE_POR_REVISAR = 3000;
interface FilaPorRevisar {
  k: string; d: string; venta: string; u: string | null; desde: string | null; precio: string | null; mu: string | null; minimo: string | null; por_mayor: string | null;
  cuantos: number; bases: string[] | null; visto: Date | string | null; cambio: string | null; numero: number | string | null; estado: string | null; total: number; sueltos: number; costos: number;
}
/** `[CPK.1.7.3]` Lo que vio quien propuso un precio por volumen: se guarda para que quien aprueba vea lo mismo. */
interface VolumenGuardado extends ProductPriceVolumeDto { notices: Record<string, string[]> }

interface Lectura {
  estados: EstadoDePrecioEnServidor[];
  tramos: FilaTramo[];
  esperados: string[];
  faltantes: string[];
  distintos: string[];
  leidoAl: ProductPriceStateDto['read_at'];
}

interface FilaCambio {
  id: string;
  number: number;
  product_code: string;
  kind: ProductPriceChangeSummaryDto['kind'];
  branch: string | null;
  status: ProductPriceChangeStatus;
  inputs: { fingerprint?: string; kepler_fingerprint?: string; volume?: VolumenGuardado; sheet?: ProductPriceSheetDto; notices?: Record<string, string[]> } & Record<string, unknown>;
  proposed: Record<string, unknown>;
  planner_version: string;
  reason: string;
  evidence_url: string | null;
  created_by: string;
  created_at: Date | string;
  decided_by: string | null;
  decided_at: Date | string | null;
  decision_note: string | null;
  captured_at: Date | string | null;
  match: 'match' | 'mismatch' | 'partial' | null;
}

/** Los tipos que mueven un precio por volumen a propósito: guardan la escala, lo publicado y los avisos. */
const LLEVA_VOLUMEN: ProductPriceChangeSummaryDto['kind'][] = ['volume', 'price_sheet'];

/** `[CPK.1.9.3]` El costo ya cambió en la factura: si deja suelto más barato que por la unidad mayor, avisa y no frena (§4.19). */
const DE_COSTO: ProductPriceChangeSummaryDto['kind'][] = ['supplier_cost', 'branch_cost'];

/** Las reglas del tenant con que se calcula un precio: el redondeo y el mínimo entre unidades. Vacías = apagadas. */
interface Reglas { redondeo: ReglaDeRedondeo; minimo: string | null }

/**
 * `[CPK.1.8.5]` Los que reemplazó la ficha única: no se aceptan propuestas nuevas. Los que están abiertos siguen su camino
 * (se aprueban, se rechazan, se cancelan y el testigo los cierra).
 */
export const TIPOS_REEMPLAZADOS: ProductPriceChangeSummaryDto['kind'][] = ['markup', 'price', 'volume'];

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : new Date(v).toISOString());
const mayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * `[CPK.1.3]` — **Proponer y decidir el cambio de costo o precio de un producto** (R1 C2, firmada por Edgar el
 * 2026-12-20). Plan: `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.11–§4.13.
 *
 *  · Lee la ficha, la lista y los tramos del producto en cada base desde el ODS (no copia nada) y arma el plan con el
 *    armador de `[CPK.1.2]`, el mismo que reproduce las cifras de Kepler contra el testigo de las nueve sucursales.
 *  · Guarda la propuesta y el plan casilla por casilla (`[CPK.1.1]`); el estado pasa por `cambiarEstado()` (ley 3).
 *  · ⛔ **En R1 no escribe en Kepler.** Compras captura en el Concentrador como hoy; la Suite lo compara después y lo
 *    libera sola (`[CPK.1.6]`, `testigo-de-kepler.service.ts`).
 *
 * Frenos (los de la base son el respaldo, éstos dan el mensaje en palabras):
 *  · quien propone no decide (escenario 24), salvo D4: el costo de lista con su evidencia lo aplica Compras;
 *  · un solo cambio activo por producto, y proponer dos veces lo mismo devuelve el que ya estaba (ley 6);
 *  · al aprobar se vuelve a leer Kepler: si lo vivo cambió desde que se propuso, la propuesta se vence (§4.8).
 */
@Injectable()
export class ProductPriceChangesService {
  private readonly logger = new Logger(ProductPriceChangesService.name);
  /** Las pruebas de los cambios que quedaron abiertos la vacían para poder crearlos. */
  protected reemplazados = TIPOS_REEMPLAZADOS;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly storage: ObjectStorageService,
  ) {}

  private usuario(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new UnauthorizedException('No se sabe quién hace el cambio: vuelve a entrar.');
    return uid;
  }

  // ── Lectura ────────────────────────────────────────────────────────────────────────────────

  private async leer(trx: Knex.Transaction, codigo: string): Promise<Lectura> {
    // En serie: una transacción es UNA conexión, y mandarle consultas a la vez es lo que pg@9 dejará de aceptar.
    const fichas = await trx.raw(FICHAS_DEL_PRODUCTO_SQL, [codigo]);
    const lista = await trx.raw(LISTA_DEL_PRODUCTO_SQL, [codigo]);
    const tramos = await trx.raw(TRAMOS_DEL_PRODUCTO_SQL, [codigo]);
    const esperados = await trx.raw(SERVIDORES_ESPERADOS_SQL);
    const sync = await trx.from('kepler_ods._sync_status').whereIn('table_name', ['kdii', 'kdpv_prov_prod', 'kdpv_prod_util']).select('table_name', 'last_push_at');
    const filasTramo = (tramos.rows ?? []) as FilaTramo[];
    const estados = armarEstados((fichas.rows ?? []) as FilaFicha[], (lista.rows ?? []) as FilaLista[], filasTramo);
    const servidores = ((esperados.rows ?? []) as { s: string }[]).map((r) => r.s);
    const al = new Map(((sync ?? []) as { table_name: string; last_push_at: Date | string | null }[]).map((r) => [r.table_name, iso(r.last_push_at)]));
    return {
      estados,
      tramos: filasTramo,
      esperados: servidores,
      faltantes: faltantes(servidores, estados),
      distintos: fichasDistintasEntreServidores(estados),
      leidoAl: { kdii: al.get('kdii') ?? null, kdpv_prov_prod: al.get('kdpv_prov_prod') ?? null, kdpv_prod_util: al.get('kdpv_prod_util') ?? null },
    };
  }

  private async activo(trx: Knex.Transaction, codigo: string): Promise<ProductPriceActiveChangeDto | null> {
    const r = await trx(`${CAMBIO} as c`)
      .leftJoin('identity.users as u', 'u.id', 'c.created_by')
      .where('c.product_code', codigo)
      .whereIn('c.status', ['proposed', 'approved'])
      .first('c.id', 'c.number', 'c.status', 'c.kind', trx.raw(`COALESCE(NULLIF(btrim(u.nombre), ''), NULLIF(btrim(u.username), '')) AS nombre`));
    if (!r) return null;
    return { id: r.id, folio: folioDe(r.number), status: r.status, kind: r.kind, proposed_by: r.nombre ?? null };
  }

  /**
   * `[CPK.1.4]` El nombre de cada proveedor, del catálogo de la Suite (la misma clave que Kepler). Lo que no está en el
   * catálogo no se inventa: la pantalla muestra la clave.
   */
  private async nombresDeProveedores(trx: Knex.Transaction, codigos: Iterable<string>): Promise<Record<string, string>> {
    const claves = [...new Set([...codigos].map((c) => String(c ?? '').trim()).filter(Boolean))];
    if (!claves.length) return {};
    const filas = (await trx('catalog.suppliers')
      .where('tenant_id', this.tenantCtx.requireTenantId())
      .whereNull('deleted_at')
      .whereRaw(`btrim(code) IN (${claves.map(() => '?').join(', ')})`, claves)
      .select(trx.raw('btrim(code) AS code'), trx.raw('btrim(name) AS name'))) as { code: string; name: string | null }[];
    const nombres: Record<string, string> = {};
    for (const f of filas) if (f.name && !nombres[f.code]) nombres[f.code] = f.name;
    return nombres;
  }

  async estado(codigoCrudo: string): Promise<ProductPriceStateDto> {
    const codigo = String(codigoCrudo ?? '').trim();
    if (!codigo) throw new BadRequestException('Falta la clave del producto.');
    return this.tk.run(async (trx) => {
      const l = await this.leer(trx, codigo);
      const activo = await this.activo(trx, codigo);
      const nombres = await this.nombresDeProveedores(trx, l.estados.flatMap((e) => [e.ficha.proveedor, ...e.lista.map((r) => r.proveedor)]));
      return {
        product_code: codigo,
        description: l.estados.find((e) => e.ficha.descripcion)?.ficha.descripcion ?? '',
        money: PRODUCT_PRICE_MONEY,
        read_at: l.leidoAl,
        servers: l.estados.map((e) => estadoADto(e, l.tramos)),
        missing_servers: l.faltantes,
        mismatched_fields: l.distintos,
        active_change: activo,
        supplier_names: nombres,
      };
    });
  }

  /**
   * `[CPK.1.4]` Sube la lista o la factura del proveedor al almacenamiento privado y devuelve su llave, que la propuesta
   * guarda en `evidence_url`. Se valida lo que el archivo ES (sus primeros bytes), no lo que dice ser: sólo PDF e
   * imagen, hasta 10 MB. Corre sin transacción: no toca la base.
   */
  async subirEvidencia(archivo: ArchivoDeEvidencia | undefined): Promise<ProductPriceEvidenceDto> {
    this.usuario();
    const buffer = archivo?.buffer;
    if (!buffer?.length) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'FALTA_EL_ARCHIVO', message: 'Falta el archivo de la lista o la factura.' });
    if (buffer.length > PRODUCT_PRICE_EVIDENCE_MAX_BYTES) {
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'ARCHIVO_GRANDE', message: 'El archivo pasa de 10 MB.' });
    }
    const tipo = detectarTipo(buffer);
    if (!tipo) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'TIPO_NO_PERMITIDO', message: 'Sólo se aceptan PDF o imagen.' });
    const nombre = sanitizarNombre(archivo?.originalname, tipo);
    const { key } = await this.storage.putBuffer(buffer, tipo, CARPETA_DE_EVIDENCIA, nombre);
    return { key, file_name: nombre, content_type: tipo };
  }

  /** `[CPK.1.4]` El enlace para abrir la evidencia: la llave propia se firma por 10 minutos; un enlace externo va tal cual. */
  private async enlaceDeEvidencia(evidencia: string | null): Promise<string | null> {
    const e = (evidencia ?? '').trim();
    if (!e) return null;
    if (e.startsWith(`${CARPETA_DE_EVIDENCIA}/`)) return (await this.storage.signedUrl(e, 600)) || null;
    return /^https?:\/\//i.test(e) ? e : null;
  }

  // ── El plan ────────────────────────────────────────────────────────────────────────────────

  private validar(dto: Partial<ProposeProductPriceChangeDto> | undefined, exigirMotivo: boolean): PropuestaValidada {
    const v = validarPropuesta(dto, { exigirMotivo });
    if (!v.ok) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'PROPUESTA_INVALIDA', message: v.errores.join('; '), errores: v.errores });
    if (this.reemplazados.includes(v.valor.kind)) {
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'TIPO_REEMPLAZADO', message: 'El markup, el precio y el precio por volumen ahora se proponen juntos en «Markup y precios»: recarga la página.' });
    }
    return v.valor;
  }

  /** `[CPK.1.8.3]` `[CPK.1.9.3]` La regla de redondeo y el mínimo entre unidades del tenant. Sin renglón o vacías: apagadas. */
  private async reglas(trx: Knex.Transaction): Promise<Reglas> {
    const r = (await trx('commercial.pricing_settings').where({ tenant_id: this.tenantCtx.requireTenantId() })
      .first('redondeo_modo', 'redondeo_tope_pct', 'min_unit_gap_pct')) as { redondeo_modo: string | null; redondeo_tope_pct: string | null; min_unit_gap_pct: string | null } | undefined;
    try {
      return { redondeo: leerReglaDeRedondeo(r?.redondeo_modo, r?.redondeo_tope_pct), minimo: leerMinimoEntreUnidades(r?.min_unit_gap_pct) };
    } catch (e) {
      this.logger.error(`[CPK.1.8.3] ${(e as Error).message}`);
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'REGLA_DE_REDONDEO', message: 'Una de las reglas de precios tiene un valor que esta ficha no usa: avisa a Sistemas.' });
    }
  }

  private async planear(trx: Knex.Transaction, v: PropuestaValidada, l: Lectura, activo: ProductPriceActiveChangeDto | null) {
    let planes: PlanDePrecioEnServidor[], sheet: ProductPriceSheetDto | null = null, huella = huellaDeEstados(l.estados);
    if (v.propuesta.kind === 'price_sheet') {
      const { redondeo, minimo } = await this.reglas(trx);
      const p = l.estados.length ? armarPlanDeFichaUnica(l.estados, v.propuesta.unidades, redondeo, v.motivo ?? MOTIVO_DE_VISTA_PREVIA, minimo) : null;
      planes = p?.planes ?? [];
      sheet = p && fichaUnicaADto(p, redondeo, minimo);
      huella = huellaDeFichaUnica(l.estados, redondeo, minimo);
    } else {
      planes = v.propuesta.kind === 'volume'
        ? armarPlanDeVolumen(l.estados, v.propuesta)
        : armarPlanDePrecio(l.estados, v.propuesta, v.motivo ?? MOTIVO_DE_VISTA_PREVIA);
      if (DE_COSTO.includes(v.kind)) planes = this.avisarCruzados(l.estados, planes, (await this.reglas(trx)).minimo);
    }
    const veredicto = sePuedeProponer({
      kind: v.kind, sucursal: v.sucursal, estados: l.estados, planes, faltantes: l.faltantes, distintos: l.distintos,
      motivo: v.motivo, activo: activo ? { folio: activo.folio, status: activo.status } : null,
    });
    return { planes, veredicto, sheet, huella };
  }

  /** `[CPK.1.9.3]` Un costo nuevo no se frena: dice, sucursal por sucursal, qué precio quedaría más barato que por la unidad mayor. */
  private avisarCruzados(estados: EstadoDePrecioEnServidor[], planes: PlanDePrecioEnServidor[], minimo: string | null): PlanDePrecioEnServidor[] {
    const finales = conElPlan(estados, planes);
    return planes.map((p) => {
      const e = finales.find((x) => x.servidor === p.servidor);
      if (!e) return p;
      return { ...p, avisos: [...p.avisos, ...cruzadosEntreUnidades([e], minimo).map((x) => `${x.texto}. Cuando el costo se vea en Kepler, revisa sus precios`)] };
    });
  }

  /**
   * `[CPK.1.7.3]` La escala como se captura y lo que la Suite publica antes y después. Se calcula con las reglas de
   * `analytics.product_volume_tiers` (`precio-publicado.ts`), porque la vista sólo sabe decir el «antes».
   */
  private async volumen(trx: Knex.Transaction, codigo: string, l: Lectura, planes: PlanDePrecioEnServidor[]): Promise<ProductPriceVolumeDto | null> {
    if (planes.some((p) => p.motivos.length) || !planes.some((p) => p.casillas.length)) return null;
    const tenantId = this.tenantCtx.requireTenantId();
    const r = await trx.raw(PRECIO_NORMAL_SQL, [tenantId, codigo]);
    const catalogo = ((r.rows ?? []) as FilaDelCatalogo[])[0] ?? null;
    const scales = escalasDelPlan(planes), despues = conElPlan(l.estados, planes);
    return { scales, published: cambiosPublicados(l.estados, despues, catalogo, scales.map((s) => s.unit), normalDespues(l.estados, despues, catalogo)) };
  }

  async vistaPrevia(dto: ProposeProductPriceChangeDto): Promise<ProductPriceChangePlanDto> {
    const v = this.validar(dto, false);
    return this.tk.run(async (trx) => {
      const l = await this.leer(trx, v.codigo);
      const activo = await this.activo(trx, v.codigo);
      const { planes, veredicto, sheet, huella } = await this.planear(trx, v, l, activo);
      return {
        product_code: v.codigo,
        kind: v.kind,
        money: PRODUCT_PRICE_MONEY,
        servers: planADto(planes),
        missing_servers: l.faltantes,
        mismatched_fields: l.distintos,
        fields_total: veredicto.casillas,
        can_propose: veredicto.puede,
        why_not: veredicto.porQueNo,
        applies_without_second_signature: seAplicaSinSegundaFirma(v),
        volume: LLEVA_VOLUMEN.includes(v.kind) ? await this.volumen(trx, v.codigo, l, planes) : null,
        sheet,
        fingerprint: v.kind === 'price_sheet' ? huella : null,
      };
    });
  }

  // ── Proponer ───────────────────────────────────────────────────────────────────────────────

  async proponer(dto: ProposeProductPriceChangeDto): Promise<ProductPriceChangeActionResultDto> {
    const uid = this.usuario();
    const v = this.validar(dto, true);
    try {
      return await this.tk.run(async (trx) => {
        // Ley 6: un doble clic no duplica. Si ya hay uno activo, es el mismo de quien propone o es un choque.
        const previo = (await trx(CAMBIO).where({ product_code: v.codigo }).whereIn('status', ['proposed', 'approved']).forUpdate().first()) as FilaCambio | undefined;
        if (previo) {
          const mismo = previo.created_by === uid && previo.reason === v.motivo && previo.kind === v.kind
            && mismaCaptura(previo.proposed, v.guardada);
          if (mismo) return this.resultado(previo, 'already', 'Ya estaba propuesto: no se duplicó.');
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: 'CAMBIO_ACTIVO',
            message: `${mayuscula(porQueNoOtro(folioDe(previo.number), previo.status))}.`,
          });
        }

        const l = await this.leer(trx, v.codigo);
        const { planes, veredicto, sheet, huella } = await this.planear(trx, v, l, null);
        // `[CPK.1.8.3]` Se propone lo que se vio: si Kepler, la regla o el cálculo ya son otros, los precios también.
        if (v.kind === 'price_sheet' && v.huella !== huella) {
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: 'VISTA_PREVIA_VIEJA',
            message: v.huella ? 'Los precios cambiaron desde que los calculaste: revísalos otra vez antes de proponer.' : 'Falta calcular los precios antes de proponer.',
          });
        }
        if (!veredicto.puede) {
          throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'NO_SE_PUEDE_PROPONER', message: veredicto.porQueNo.join('; '), errores: veredicto.porQueNo });
        }

        const deVolumen = LLEVA_VOLUMEN.includes(v.kind) ? await this.volumen(trx, v.codigo, l, planes) : null;
        const volume: VolumenGuardado | null = deVolumen && { ...deVolumen, notices: Object.fromEntries(planes.map((p) => [p.servidor, p.avisos])) };
        const tenantId = this.tenantCtx.requireTenantId();
        const [c] = (await trx(CAMBIO)
          .insert({
            tenant_id: tenantId,
            product_code: v.codigo,
            kind: v.kind,
            branch: v.sucursal,
            status: 'proposed',
            inputs: JSON.stringify({
              fingerprint: huella, read_at: l.leidoAl, servers: l.estados, ...(volume ? { volume } : {}),
              ...(sheet ? { sheet, kepler_fingerprint: huellaDeEstados(l.estados) } : {}),
              ...(DE_COSTO.includes(v.kind) && planes.some((p) => p.avisos.length) ? { notices: Object.fromEntries(planes.map((p) => [p.servidor, p.avisos])) } : {}),
            }),
            proposed: JSON.stringify(v.guardada),
            planner_version: v.kind === 'price_sheet' ? VERSION_DEL_ARMADOR_DE_FICHA_UNICA : v.kind === 'volume' ? VERSION_DEL_ARMADOR_DE_VOLUMEN : VERSION_DEL_ARMADOR,
            reason: v.motivo,
            evidence_url: v.evidencia,
            created_by: uid,
            updated_by: uid,
          })
          .returning('*')) as FilaCambio[];

        const filas: FilaCasilla[] = casillasAFilas(planes);
        await trx(CASILLA).insert(filas.map((f) => ({ ...f, tenant_id: tenantId, change_id: c.id, created_by: uid, updated_by: uid })));

        if (seAplicaSinSegundaFirma(v)) {
          // D4: este texto queda en la historia y en «Decidió», que se leen en la pantalla (regla 18: sin palabras del proyecto).
          const nota = 'Aprobado al proponer: trae la lista del proveedor y conserva el markup';
          await cambiarEstado(trx, {
            machine: MAQUINA, table: CAMBIO, id: c.id, to: 'approved', actor: uid, reason: nota, nombre: `El cambio ${folioDe(c.number)}`,
            set: { decided_by: uid, decided_at: trx.fn.now(), decision_note: nota, updated_by: uid, updated_at: trx.fn.now() },
          });
          this.logger.log(`[CPK.1.3] ${folioDe(c.number)} ${v.codigo}: ${filas.length} casillas, aplicado por D4`);
          return this.resultado({ ...c, status: 'approved' }, 'done', 'Aprobado sin segunda firma porque trae la lista del proveedor: captúralo en el Concentrador y la Suite lo cierra sola cuando lo vea en Kepler.');
        }
        this.logger.log(`[CPK.1.3] ${folioDe(c.number)} ${v.codigo}: ${filas.length} casillas, propuesto`);
        return this.resultado(c, 'done', 'Propuesto: espera la aprobación de Jefe de Compras, Dirección o Jefe de Mercadotecnia.');
      });
    } catch (e) {
      // Dos personas al mismo tiempo: el índice único de la base frena a la segunda (ux_ppc_activo).
      if ((e as { code?: string; constraint?: string }).code === '23505' && (e as { constraint?: string }).constraint === 'ux_ppc_activo') {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'CAMBIO_ACTIVO', message: 'Alguien más acaba de proponer un cambio para este producto: recarga y revísalo.' });
      }
      throw e;
    }
  }

  // ── Decidir ────────────────────────────────────────────────────────────────────────────────

  private async bloquear(trx: Knex.Transaction, id: string): Promise<FilaCambio> {
    const c = (await trx(CAMBIO).where({ id }).forUpdate().first()) as FilaCambio | undefined;
    if (!c) throw new NotFoundException('El cambio no existe.');
    return c;
  }

  private resultado(c: Pick<FilaCambio, 'id' | 'number' | 'status'>, outcome: ProductPriceChangeActionResultDto['outcome'], message: string): ProductPriceChangeActionResultDto {
    return { id: c.id, folio: folioDe(c.number), status: c.status, outcome, message };
  }

  async aprobar(id: string, dto: DecideProductPriceChangeDto = {}): Promise<ProductPriceChangeActionResultDto> {
    const uid = this.usuario();
    const nota = (dto?.note ?? '').trim() || null;
    return this.tk.run(async (trx) => {
      const c = await this.bloquear(trx, id);
      const nombre = `El cambio ${folioDe(c.number)}`;
      if (c.status === 'approved' && c.decided_by === uid) return this.resultado(c, 'already', 'Ya estaba aprobado por ti.');
      // ⛔ cambiarEstado() con el mismo estado sólo escribe `set`: sin esto, aprobar algo ya aprobado por otra persona
      // le cambiaría el nombre a la decisión.
      if (c.status === 'approved') throw new TransicionNoPermitida(c.status, 'approved', nombre);
      if (c.created_by === uid) {
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'QUIEN_PROPONE_NO_DECIDE', message: 'Quien propone no aprueba su propio cambio: lo aprueba otra persona.' });
      }
      if (c.status === 'proposed') {
        // §4.8: lo que se aprueba es lo que se vio. Si Kepler ya es otro, el plan guardado ya no sirve.
        const l = await this.leer(trx, c.product_code);
        const kepler = huellaDeEstados(l.estados);
        const { redondeo, minimo } = await this.reglas(trx);
        const hoy = c.kind === 'price_sheet' ? huellaDeFichaUnica(l.estados, redondeo, minimo) : kepler;
        if (hoy !== c.inputs?.fingerprint) {
          // Kepler igual y la huella no: cambió el mínimo entre unidades, la regla de redondeo o el cálculo.
          const porLaRegla = c.kind === 'price_sheet' && kepler === c.inputs?.kepler_fingerprint;
          const porElMinimo = porLaRegla && Number(c.inputs?.sheet?.min_unit_gap_pct ?? 0) !== Number(minimo ?? 0);
          const motivo = porElMinimo
            ? 'la regla para que suelto no salga más barato que por la unidad mayor cambió desde que se propuso: los precios sugeridos ya son otros'
            : porLaRegla
            ? 'la regla de redondeo cambió desde que se propuso: los precios sugeridos ya son otros'
            : 'lo vivo en Kepler cambió desde que se propuso: el plan guardado ya no corresponde';
          await cambiarEstado(trx, { machine: MAQUINA, table: CAMBIO, id, to: 'expired', actor: uid, reason: motivo, nombre, set: { updated_by: uid, updated_at: trx.fn.now() } });
          this.logger.warn(`[CPK.1.3] ${folioDe(c.number)} vencido al aprobar: ${motivo}`);
          return this.resultado({ ...c, status: 'expired' }, 'expired',
            `Se venció: ${porElMinimo ? 'la regla para que suelto no salga más barato que por la unidad mayor' : porLaRegla ? 'la regla para redondear' : 'Kepler'} cambió desde que se propuso. Propónlo de nuevo con lo que hay hoy.`);
        }
        // `[CPK.1.9.3]` D37: tampoco se aprueba un cruzado, venga de donde venga (una propuesta de antes de la regla, o una que no
        // salió de la ficha). Se revisa lo guardado, no lo que se vuelve a calcular.
        if (minimo != null && !DE_COSTO.includes(c.kind)) {
          const filas = (await trx(CASILLA).where({ change_id: id }).select('server', 'kepler_table', 'row_key', 'field', 'old_value', 'planned_value')) as FilaCasilla[];
          const [cruzado] = cruzadosEntreUnidades(conElPlan(l.estados, filasAPlanes(filas)), minimo);
          if (cruzado) {
            throw new ConflictException({
              statusCode: 409, error: 'Conflict', code: 'SUELTO_MAS_BARATO',
              message: `No se puede aprobar: ${cruzado.texto}. Recházalo para que se proponga de nuevo.`,
            });
          }
        }
      }
      await cambiarEstado(trx, {
        machine: MAQUINA, table: CAMBIO, id, to: 'approved', actor: uid, reason: nota, nombre,
        set: { decided_by: uid, decided_at: trx.fn.now(), decision_note: nota, updated_by: uid, updated_at: trx.fn.now() },
      });
      return this.resultado({ ...c, status: 'approved' }, 'done', 'Aprobado: captúralo en el Concentrador y la Suite lo cierra sola cuando lo vea en Kepler.');
    });
  }

  async rechazar(id: string, dto: DecideProductPriceChangeDto = {}): Promise<ProductPriceChangeActionResultDto> {
    const uid = this.usuario();
    const nota = (dto?.note ?? '').trim();
    if (nota.length < 3) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'FALTA_LA_NOTA', message: 'Para rechazar hay que decir por qué (mínimo 3 letras).' });
    return this.tk.run(async (trx) => {
      const c = await this.bloquear(trx, id);
      if (c.status === 'rejected' && c.decided_by === uid) return this.resultado(c, 'already', 'Ya estaba rechazado por ti.');
      if (c.status === 'rejected') throw new TransicionNoPermitida(c.status, 'rejected', `El cambio ${folioDe(c.number)}`);
      if (c.created_by === uid) {
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'QUIEN_PROPONE_NO_DECIDE', message: 'Quien propone no rechaza su propio cambio: lo cancela.' });
      }
      await cambiarEstado(trx, {
        machine: MAQUINA, table: CAMBIO, id, to: 'rejected', actor: uid, reason: nota, nombre: `El cambio ${folioDe(c.number)}`,
        set: { decided_by: uid, decided_at: trx.fn.now(), decision_note: nota, updated_by: uid, updated_at: trx.fn.now() },
      });
      return this.resultado({ ...c, status: 'rejected' }, 'done', 'Rechazado.');
    });
  }

  /** Cancela quien lo propuso o quien puede aprobar. Con nota: el motivo queda en el rastro (ley 3). */
  async cancelar(id: string, dto: DecideProductPriceChangeDto = {}, puedeAprobar = false): Promise<ProductPriceChangeActionResultDto> {
    const uid = this.usuario();
    const nota = (dto?.note ?? '').trim();
    if (nota.length < 3) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'FALTA_LA_NOTA', message: 'Para cancelar hay que decir por qué (mínimo 3 letras).' });
    return this.tk.run(async (trx) => {
      const c = await this.bloquear(trx, id);
      if (c.status === 'cancelled') return this.resultado(c, 'already', 'Ya estaba cancelado.');
      if (c.created_by !== uid && !puedeAprobar) {
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'SOLO_QUIEN_PROPUSO', message: 'Sólo quien lo propuso, o quien puede aprobar, cancela un cambio.' });
      }
      await cambiarEstado(trx, {
        machine: MAQUINA, table: CAMBIO, id, to: 'cancelled', actor: uid, reason: nota, nombre: `El cambio ${folioDe(c.number)}`,
        set: { updated_by: uid, updated_at: trx.fn.now() },
      });
      // `[CPK.1.8.4]` Lo que el testigo ya vio se queda guardado; la Suite no lo regresa en Kepler.
      const visto = c.status === 'approved' && (await trx(CASILLA).where({ change_id: id }).whereIn('result', ['equal', 'different']).first('id'));
      return this.resultado({ ...c, status: 'cancelled' }, 'done',
        visto ? 'Cancelado. Lo que ya se capturó en Kepler no se regresa solo: revisa ahí el producto.' : 'Cancelado.');
    });
  }

  // ── La cola y el detalle ───────────────────────────────────────────────────────────────────

  private base(trx: Knex.Transaction) {
    return trx(`${CAMBIO} as c`)
      .leftJoin('identity.users as p', 'p.id', 'c.created_by')
      .leftJoin('identity.users as d', 'd.id', 'c.decided_by');
  }

  private columnas(trx: Knex.Transaction) {
    const quien = this.tenantCtx.get()?.userId ?? null;
    return [
      'c.id', 'c.number', 'c.product_code', 'c.kind', 'c.branch', 'c.status', 'c.reason', 'c.created_at', 'c.decided_at', 'c.match',
      // `[CPK.1.4]` Para que la pantalla no ofrezca decidir lo propio; el servidor lo niega igual.
      trx.raw(`COALESCE(c.created_by = ?::uuid, false) AS mine`, [quien]),
      trx.raw(`COALESCE(NULLIF(btrim(p.nombre), ''), NULLIF(btrim(p.username), '')) AS proposed_by`),
      trx.raw(`COALESCE(NULLIF(btrim(d.nombre), ''), NULLIF(btrim(d.username), '')) AS decided_by_name`),
      // La descripción se lee de Kepler, no se copia: la de la base más baja que tenga la ficha.
      trx.raw(`(SELECT btrim(i.c2) FROM kepler_ods.kdii i WHERE i.c1 = c.product_code ORDER BY i.sucursal LIMIT 1) AS description`),
      trx.raw(`(SELECT count(*)::int FROM ${CASILLA} f WHERE f.change_id = c.id) AS fields_total`),
      // `[CPK.1.8.4]` Sin contar lo que sólo «no se ha visto»: eso no es una captura.
      trx.raw(`CASE WHEN c.status = 'approved' THEN (SELECT min(f.observed_at) FROM ${CASILLA} f WHERE f.change_id = c.id AND f.result IN ('equal', 'different')) END AS half_captured_since`),
    ];
  }

  private resumen(r: Record<string, unknown>): ProductPriceChangeSummaryDto {
    return {
      id: r['id'] as string,
      folio: folioDe(r['number'] as number),
      product_code: r['product_code'] as string,
      description: (r['description'] as string | null) ?? '',
      kind: r['kind'] as ProductPriceChangeSummaryDto['kind'],
      branch: (r['branch'] as string | null) ?? null,
      status: r['status'] as ProductPriceChangeStatus,
      reason: r['reason'] as string,
      proposed_by: (r['proposed_by'] as string | null) ?? null,
      proposed_at: iso(r['created_at'] as Date) as string,
      decided_by: (r['decided_by_name'] as string | null) ?? null,
      decided_at: iso(r['decided_at'] as Date | null),
      fields_total: Number(r['fields_total'] ?? 0),
      proposed_by_me: r['mine'] === true,
      match: (r['match'] as ProductPriceChangeSummaryDto['match']) ?? null,
      half_captured_since: iso(r['half_captured_since'] as Date | null),
    };
  }

  async listar(q: ProductPriceChangeListQuery = {}): Promise<ProductPriceChangeListDto> {
    const limite = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    const desde = Math.max(Number(q.offset) || 0, 0);
    const estado = ESTADOS.includes(q.status as ProductPriceChangeStatus) ? (q.status as ProductPriceChangeStatus) : undefined;
    const codigo = String(q.product_code ?? '').trim() || undefined;
    return this.tk.run(async (trx) => {
      const filtrar = (b: Knex.QueryBuilder) => {
        if (estado) b.where('c.status', estado);
        if (codigo) b.where('c.product_code', codigo);
        return b;
      };
      // Lo que espera decisión, del más antiguo al más nuevo: si se topa, quedan fuera los más nuevos, no los urgentes.
      const orden = estado === 'proposed' ? 'asc' : 'desc';
      const filas = await filtrar(this.base(trx).select(this.columnas(trx))).orderBy('c.created_at', orden).limit(limite).offset(desde);
      const total = await filtrar(trx(`${CAMBIO} as c`)).count<{ n: string }[]>({ n: '*' });
      const porEstado = await (codigo ? trx(CAMBIO).where('product_code', codigo) : trx(CAMBIO))
        .select('status').count<{ status: string; n: string }[]>({ n: '*' }).groupBy('status');
      const by_status = Object.fromEntries(ESTADOS.map((s) => [s, 0])) as Record<ProductPriceChangeStatus, number>;
      for (const r of porEstado as { status: ProductPriceChangeStatus; n: string }[]) by_status[r.status] = Number(r.n);
      return { items: (filas as Record<string, unknown>[]).map((r) => this.resumen(r)), total: Number((total as { n: string }[])[0]?.n ?? 0), by_status };
    });
  }

  /** `[CPK.1.9.5]` Lo que hoy conviene revisar en Kepler, de lo que más se vende a lo que menos. Se deriva; no aparta ni guarda nada. */
  async porRevisar(tope = TOPE_POR_REVISAR): Promise<ProductPriceReviewListDto> {
    return this.tk.run(async (trx) => {
      const { redondeo, minimo } = await this.reglas(trx);
      const r = await trx.raw(PRECIOS_POR_REVISAR_SQL, { pct: minimo, redondeo: !!redondeo, tenant: this.tenantCtx.requireTenantId(), descontinuado: DESCONTINUADO, tope });
      const filas = (r.rows ?? []) as FilaPorRevisar[];
      const sync = (await trx.from('kepler_ods._sync_status').whereIn('table_name', ['kdii', 'kdpv_prod_util']).select('last_push_at')) as { last_push_at: Date | string | null }[];
      const leidas = sync.map((x) => iso(x.last_push_at));
      const red = ((await trx.raw(SERVIDORES_ESPERADOS_SQL)).rows ?? []) as { s: string }[];
      return {
        items: filas.map((f) => ({
          product_code: f.k, description: f.d, sales_30d: f.venta,
          reasons: [...(f.u ? ['unit_gap' as const] : []), ...(f.visto ? ['new_cost' as const] : [])],
          unit: f.u, from: f.desde == null ? null : String(Number(f.desde)), price: f.precio, minimum: f.minimo, larger_unit: f.mu, price_by_larger: f.por_mayor,
          prices_below: f.cuantos, servers: f.bases ?? [], cost_seen_at: iso(f.visto),
          active_change: f.cambio ? { id: f.cambio, folio: folioDe(f.numero as number), status: f.estado as ProductPriceChangeStatus } : null,
        })),
        total: filas[0]?.total ?? 0,
        by_reason: { unit_gap: filas[0]?.sueltos ?? 0, new_cost: filas[0]?.costos ?? 0 },
        min_unit_gap_pct: minimo, rounding_on: !!redondeo, servers_total: red.length,
        read_at: leidas.length === 2 && leidas.every(Boolean) ? (leidas as string[]).sort()[0] : null,
      };
    });
  }

  async detalle(id: string): Promise<ProductPriceChangeDetailDto> {
    return this.tk.run(async (trx) => {
      const r = (await this.base(trx)
        .select([...this.columnas(trx), 'c.inputs', 'c.proposed', 'c.evidence_url', 'c.decision_note', 'c.planner_version', 'c.captured_at'])
        .where('c.id', id)
        .first()) as Record<string, unknown> | undefined;
      if (!r) throw new NotFoundException('El cambio no existe.');
      const filas = await (
        // El orden de Kepler (lista, ficha, bitácora, tramos): las casillas nacen en la misma transacción, con la
        // misma hora, así que el orden se reconstruye y no se lee de created_at.
        trx(CASILLA).where({ change_id: id })
          .select('id', 'server', 'kepler_table', 'row_key', 'field', 'old_value', 'planned_value', 'observed_value', 'observed_at', 'result')
          .orderByRaw(`server, CASE kepler_table WHEN 'kdpv_prov_prod' THEN 1 WHEN 'kdii' THEN 2 WHEN 'kdpv_bitacora_precios' THEN 3 ELSE 4 END, row_key, length(field), field`));
      const historia = await historialDeEstados(trx, { tenantId: this.tenantCtx.requireTenantId(), table: CAMBIO, id });
      // `[CPK.1.4]` Las unidades, los impuestos y los proveedores salen de lo que se leyó al proponer (inputs), no de
      // una lectura nueva: el plan se dice con la ficha que lo produjo.
      const leidas = (((r['inputs'] as { servers?: FichaGuardada[] } | null)?.servers) ?? []) as FichaGuardada[];
      const ficha = leidas.find((s) => s.ficha)?.ficha;
      const proveedores = [
        ...leidas.flatMap((s) => [s.ficha?.proveedor ?? '', ...(s.lista ?? []).map((x) => x.proveedor ?? '')]),
        ...(filas as FilaCasilla[]).filter((f) => f.kepler_table === 'kdpv_prov_prod').map((f) => f.row_key),
      ];
      const nombres = await this.nombresDeProveedores(trx, proveedores);
      const entradas = r['inputs'] as FilaCambio['inputs'] | null;
      const guardado = entradas?.volume ?? null;
      const evidencia = (r['evidence_url'] as string | null) ?? null;
      return {
        ...this.resumen(r),
        money: PRODUCT_PRICE_MONEY,
        proposed: (r['proposed'] as Record<string, unknown>) ?? {},
        evidence_url: evidencia,
        evidence_view_url: await this.enlaceDeEvidencia(evidencia),
        units: ficha?.unidades ?? [null, null, null],
        iva: ficha?.iva ?? null,
        ieps: ficha?.ieps ?? null,
        supplier_names: nombres,
        decision_note: (r['decision_note'] as string | null) ?? null,
        planner_version: r['planner_version'] as string,
        servers: filasAPlan(filas as FilaCasilla[]).map((s) => ({ ...s, notices: (guardado ?? entradas)?.notices?.[s.server] ?? [] })),
        history: historia.cambios.map((h) => ({ at: h.en, from: h.de, to: h.a, who: h.quien, reason: h.motivo })),
        history_complete: historia.completo,
        captured_at: iso(r['captured_at'] as Date | null),
        volume: guardado && { scales: guardado.scales, published: guardado.published },
        sheet: entradas?.sheet ?? null,
        capture: r['kind'] !== 'price_sheet' ? null : avanceDeLaCaptura(filas as CasillaDelTestigo[],
          leidas.map((s) => ({ servidor: s.servidor ?? '', unidades: s.ficha?.unidades ?? [], precios: s.ficha?.precios ?? [] }))),
      };
    });
  }
}
