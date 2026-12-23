import { Injectable, BadRequestException, NotFoundException, ConflictException, ForbiddenException, ServiceUnavailableException, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, ScopeService, ObjectStorageService, todayMx, applySmartSearch } from '@megadulces/platform-core';
import {
  mapearResumen,
  mapearCabecera,
  mapearCanal,
  mapearClasificacion,
  num,
  soloFecha,
  CANALES,
  type ClasificacionAcuerdo,
  type AgreementStatus,
  type ApoyoTipo,
  type AcuerdoResumen,
  type CanalExpediente,
  type CanalVenta,
} from './promo-agreements.mapper';
import {
  etapaDe,
  diasEsperando,
  revisarAutorizar,
  revisarCerrar,
  revisarNoCumplio,
  revisarCancelar,
  revisarCodigo,
  revisarSubida,
  formatearFolio,
  type Veredicto,
  type Etapa,
  type CruceDeCodigo,
} from './promo-agreements.ciclo';
import {
  revisarClasificacion,
  revisarClasificar,
  revisarClasificadoParaAutorizar,
  cambioLaClasificacion,
  normalizarMedios,
  type ClasificacionDto,
  type ClasificacionRevisada,
  type ContextoClasificacion,
  type Mueve,
  type VeredictoClasificacion,
} from './promo-agreements.clasificacion';
import { revisarArchivoMkt } from './promo-agreements.archivo';
import { CodigoKepler, esCodigoValido, leerCodigoKepler } from './promo-agreements.codigo-kepler';

// Se re-exportan para que los consumidores sigan importando de un solo lugar.
export type { AgreementStatus, ApoyoTipo, AcuerdoResumen, CanalExpediente, CanalVenta, Etapa, CruceDeCodigo, ClasificacionAcuerdo, ClasificacionDto };

/** Lo que multer entrega (sin depender de `Express.Multer`). Misma forma que `levantamiento`. */
export interface ArchivoSubidoMkt {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}

/** Un rechazo de la regla del ciclo se vuelve un 409 con la frase que ve la persona. */
function exigir(v: Veredicto | VeredictoClasificacion): void {
  if (!v.ok) throw new ConflictException({ statusCode: 409, codigo: v.codigo, message: v.motivo });
}

/** Una clasificación incompleta o incoherente es un dato mal mandado: 400, con la frase que ve la persona. */
function exigirDato(v: VeredictoClasificacion | { ok: false; codigo: string; motivo: string }): void {
  if (!v.ok) throw new BadRequestException({ statusCode: 400, codigo: v.codigo, message: v.motivo });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Un id que no es UUID no se manda a Postgres (daría 500 por el tipo): para la regla, no existe. */
const comoUuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim() : null);

/** `[PAM.1.1]` Las listas del alta y las campañas que Presupuesto publica. */
export interface CatalogosMkt {
  activities: { id: string; code: string; label: string; moves_default: Mueve | null }[];
  media: { id: string; code: string; label: string }[];
  opportunity_reasons: { id: string; code: string; label: string }[];
  campaigns: { id: string; name: string; campaign_type: string; start_date: string | null; end_date: string | null; status: string }[];
}

/**
 * `[MKT.1]` — ACUERDOS CON PROVEEDOR: el formato MKTN001 y su expediente.
 *
 * ── Qué gobierna este servicio ───────────────────────────────────────────────────────────────
 * El convenio que Mercadotecnia negocia con un proveedor: mecánica, vigencia, canales
 * participantes, presupuesto y evidencia. En papel es el formato **MKTN001** que se firma.
 *
 * ⚠️ NO es `CommercialPromotionsService`. Esa gobierna el motor de PRECIO (`percent_off_product`,
 * `nxm`, …) que `OrdersService` aplica a un pedido. Son entidades distintas con distinto dueño:
 * un acuerdo puede no mover ningún precio en la app (el caso real folio 1013 es «3% en la línea
 * Alteño, aplicado por Sistemas» directo en el ERP) y una regla de precio puede existir sin
 * acuerdo. Mezclarlas obligaría a que una de las dos mienta.
 *
 * ── Los dos módulos, una sola tabla ──────────────────────────────────────────────────────────
 * No hay «vista del jefe» y «vista de la plaza» como dos fuentes. Hay una, y el corte es de
 * **alcance** (`ScopeService`, ADR-050):
 *
 *   · Mercadotecnia (`all`)    → ve los once canales de cada acuerdo, el monto y el presupuesto.
 *   · Encargado de plaza       → ve sólo los acuerdos donde SU sucursal participa, y sólo su
 *                                expediente. El monto viaja aparte (ver `ocultarDinero`).
 *
 * Duplicar la tabla para separar las vistas sería garantizar que un día digan cosas distintas.
 *
 * ── El dinero no se recorta con CSS ──────────────────────────────────────────────────────────
 * `monto`, `presupuesto_detalle` y `conceptos` **no se envían** a quien no tiene
 * `MKT_AGREEMENTS_GESTIONAR`. Ocultarlos en el frontend deja el número viajando en el JSON, y
 * ese JSON se abre con F12. El recorte se hace acá, en el servidor, y por eso `listar()` recibe
 * `verDinero` en vez de deducirlo de la pantalla.
 *
 * ── El contador de evidencia se RECALCULA, nunca se incrementa ───────────────────────────────
 * `evidence_count` sale siempre de contar `promo_agreement_files`. Un `+= 1` sobreviviría a un
 * borrado y la cobertura («6 de 10») quedaría diciendo que hay evidencia que ya no está. Es el
 * mismo criterio que TP usa con `reserved_amount`.
 *
 * Conexión: `TenantKnexService.run()` es OBLIGATORIO — las cuatro tablas tienen RLS forzado y sin
 * el `SET LOCAL app.tenant_id` toda consulta devuelve cero filas en silencio (lección de Fase E).
 */

export type PresupuestoTipo = 'topado' | 'abierto' | 'por_volumen';
export type RecursoTipo =
  | 'cedis_nota_credito'
  | 'proveedor_sin_cargo'
  | 'proveedor_promocionales'
  | 'presupuesto_a_favor'
  | 'otros';
/**
 * `negociacion` = la aprobación del proveedor (sin ella no se autoriza) · `cumplimiento` = la
 * prueba de que cumplió (sin ella no se cierra) · `evidencia` = la foto de ejecución de la plaza.
 */
export type FileKind = 'negociacion' | 'evidencia' | 'formato_pdf' | 'nota_credito' | 'cumplimiento';
/** Los tipos que se suben al acuerdo (no a un canal). La evidencia de plaza va por su canal. */
const KINDS_DEL_ACUERDO: readonly FileKind[] = ['negociacion', 'cumplimiento', 'formato_pdf', 'nota_credito'];

const STATUSES: readonly AgreementStatus[] = ['borrador', 'autorizado', 'vigente', 'cerrado', 'no_cumplio', 'cancelado'];
const APOYOS: readonly ApoyoTipo[] = ['sell_out', 'sell_in', 'exhibicion', 'promocional', 'otro'];
const PRESUPUESTOS: readonly PresupuestoTipo[] = ['topado', 'abierto', 'por_volumen'];
const RECURSOS: readonly RecursoTipo[] = [
  'cedis_nota_credito', 'proveedor_sin_cargo', 'proveedor_promocionales', 'presupuesto_a_favor', 'otros',
];
const FILE_KINDS: readonly FileKind[] = ['negociacion', 'evidencia', 'formato_pdf', 'nota_credito', 'cumplimiento'];

/**
 * Un canal participante tal como lo manda el paso «canales» del alta.
 *
 * `[MKT.32]` D2: canal de venta (las 4 palabras del Ranking) + sucursal. Mostrador exige
 * sucursal; preventa, ruta y mayoreo pueden ir sin ella («toda la preventa»). Sin `canal` se
 * entiende `mostrador`, que es lo que mandaba la pantalla de `[MKT.1]`.
 */
export interface CanalDto {
  canal?: CanalVenta;
  warehouse_code?: string | null;
  cajas_texto?: string | null;
  cajas_lp?: number | null;
  cajas_can?: number | null;
  cajas_mor?: number | null;
  con_cargo?: boolean | null;
  /** Cuántas piezas de evidencia se le piden a esta plaza. Default 1. */
  evidence_required?: number | null;
}

export interface CodigoDto {
  position: number;
  code: string;
  descripcion?: string | null;
}

/**
 * `[MKT.6]` Un codigo del acuerdo, **tal como lo SELECCIONA `obtener()`**.
 *
 * La nulabilidad no se supuso: sale de la migracion `20260928120000`
 * (`position smallint NOT NULL`, `code varchar(40) NOT NULL`, `descripcion varchar(160)`
 * sin NOT NULL). Declarar un campo como no-nulo cuando la columna si lo admite es como se
 * cuela un `undefined` en pantalla sin que el tipo avise.
 */
export interface CodigoDelAcuerdo {
  id: string;
  position: number;
  code: string;
  descripcion: string | null;
  /** `[MKT.32]` Kepler reutiliza los códigos: el código sólo es de esta promoción en estas fechas. */
  vigencia_desde: string | null;
  vigencia_hasta: string | null;
}

/** `[MKT.37]` Anotar un código de Kepler en el expediente (antes o después de autorizar, D5). */
export interface AgregarCodigoDto {
  code: string;
  descripcion?: string | null;
  /** Default: la vigencia de la promoción. */
  vigencia_desde?: string | null;
  vigencia_hasta?: string | null;
  /** La persona vio el aviso de cruce y lo anota de todos modos. */
  aceptar_cruce?: boolean;
}

/** `[MKT.37]` Cerrar como «no cumplió» o cancelar: el motivo es obligatorio. */
export interface CierreConMotivoDto {
  motivo: string;
  nota?: string | null;
}

/**
 * `[MKT.6]` Un archivo del expediente, tal como lo selecciona `obtener()`. Misma fuente de
 * nulabilidad: la migracion. `channel_id` es NULL a proposito -- son los papeles de la
 * NEGOCIACION, que no cuelgan de ninguna plaza.
 */
export interface ArchivoDelExpediente {
  id: string;
  channel_id: string | null;
  kind: string;
  file_name: string;
  /** Enlace tecleado (`[MKT.1]`). `null` cuando el archivo se SUBIÓ: se abre con `archivos/:id/url`. */
  file_url: string | null;
  /** `[MKT.38]` true = el archivo está en el almacén y se abre con URL firmada. La llave no viaja. */
  subido: boolean;
  mime_type: string | null;
  size_bytes: number | null;
  nota: string | null;
  uploaded_by_username: string | null;
  uploaded_at: string;
}

/**
 * `[MKT.6]` El expediente completo de un acuerdo: la cabecera mas sus tres colecciones.
 *
 * Se arma con `ReturnType<typeof mapearCabecera>` y `mapearCanal` en vez de repetir sus
 * campos: si el mapper cambia de forma, este tipo cambia solo en vez de mentir.
 */
export type AcuerdoDetalle = ReturnType<typeof mapearCabecera> & {
  /** `[MKT.35]` Derivada de la vigencia (`etapaDe`), no guardada. */
  etapa: Etapa;
  dias_esperando: number | null;
  codigos: CodigoDelAcuerdo[];
  canales: ReturnType<typeof mapearCanal>[];
  archivos: ArchivoDelExpediente[];
  /** `[PAM.1.1]` `null` = sin clasificar (lo de antes de R1.2). */
  clasificacion: ClasificacionAcuerdo | null;
};

export interface CrearAcuerdoDto {
  empresa: string;
  proveedor: string;
  /** `[MKT.32]` El proveedor del catálogo (`catalog.suppliers`), si lo es. La FK lo valida. */
  supplier_id?: string | null;
  apoyo?: ApoyoTipo;
  agente_ventas?: string | null;
  fecha_negociacion: string;
  periodo?: number | null;
  vigencia_desde: string;
  vigencia_hasta?: string | null;
  vigencia_hasta_texto?: string | null;
  oferta_negociada?: string | null;
  mecanica: string;
  presupuesto_tipo?: PresupuestoTipo;
  presupuesto_detalle?: string | null;
  presupuesto_fecha?: string | null;
  recurso: RecursoTipo;
  recurso_otros?: string | null;
  conceptos?: string | null;
  monto?: number | null;
  distribucion_producto?: string | null;
  distribucion_codigo?: string | null;
  distribucion_cargo?: 'con_cargo' | 'sin_cargo' | null;
  autoriza_nombre?: string | null;
  canales?: CanalDto[];
  codigos?: CodigoDto[];
  /**
   * `[PAM.1.1]` R1.2 — de dónde nace, campaña o motivo, activación, mueve y medios. Opcionales en el
   * tipo, obligatorios en la regla (`revisarClasificacion`): un alta sin ellos es 400.
   */
  origin?: ClasificacionDto['origin'];
  campaign_id?: string | null;
  opportunity_reason_id?: string | null;
  opportunity_note?: string | null;
  activity_id?: string | null;
  moves?: ClasificacionDto['moves'];
  media_ids?: string[] | null;
  media_none?: boolean | null;
}


@Injectable()
export class PromoAgreementsService {
  private readonly logger = new Logger(PromoAgreementsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    /**
     * `[ZN.3]` El alcance de datos (ADR-050). No es `@Optional()`: acá decide si la plaza ve un
     * acuerdo o no, y un servicio instanciado sin él tendría que elegir entre abrirse o romperse.
     */
    private readonly scope: ScopeService,
    /** `[MKT.38]` El almacén de archivos (bucket privado, URL firmada al abrir). */
    private readonly storage: ObjectStorageService,
  ) {}

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // LECTURA
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Tablero. Una fila por acuerdo, con la cobertura del expediente ya agregada.
   *
   * El recorte por plaza se hace con `EXISTS` sobre los canales y no con un `JOIN`: un acuerdo
   * que corre en seis plazas saldría seis veces y la cuenta del tablero quedaría inflada.
   */
  /**
   * `[MKT.41]` Buscador de proveedores para la alta (paso «Proveedor y vigencia»).
   *
   * Propio del módulo porque los buscadores que ya existen piden permisos de Productos o de
   * Compras, que el jefe de Mercadotecnia puede no tener: un 403 en el lookup se leería como
   * «no hay proveedores». La búsqueda es la compartida (`applySmartSearch`), no una nueva.
   * Tope de 20: es un autocompletar, no un listado; la pantalla lo dice si llega al tope.
   */
  /**
   * `[MKT.55]` Qué es (y qué ha sido) un código de Kepler, antes de anotarlo en una promoción: su nombre hoy,
   * si es promoción y con qué nombres se ha vendido. Sólo lectura; sólo avisa (no bloquea el alta del código).
   */
  async consultarCodigoKepler(codigo: string | undefined): Promise<CodigoKepler> {
    const code = String(codigo ?? '').trim();
    if (!esCodigoValido(code)) throw new BadRequestException('El código no es válido: letras y números, hasta 20');
    return this.tk.run((trx) => leerCodigoKepler(trx, code, todayMx()));
  }

  async buscarProveedores(search: string | undefined): Promise<{ id: string; code: string | null; name: string }[]> {
    const q = String(search ?? '').trim();
    if (q.length < 2) return [];
    return this.tk.run(async (trx) => {
      const qb = trx('catalog.suppliers as s')
        .whereNull('s.deleted_at')
        .select('s.id', 's.code', 's.name')
        .orderBy('s.name', 'asc')
        .limit(20);
      applySmartSearch(qb, q, { columns: ['s.name', 's.code'] });
      const filas = (await qb) as { id: string; code: string | null; name: string }[];
      return filas.map((f) => ({ id: String(f.id), code: f.code ?? null, name: String(f.name) }));
    });
  }

  async listar(opts: { status?: AgreementStatus; verDinero: boolean } = { verDinero: false }): Promise<AcuerdoResumen[]> {
    if (opts.status && !STATUSES.includes(opts.status)) {
      throw new BadRequestException(`Estado inválido: ${opts.status}`);
    }
    const sc = await this.scope.current();

    return this.tk.run(async (trx) => {
      let q = trx('commercial.promo_agreements as a')
        .select(
          'a.id', 'a.folio', 'a.proveedor', 'a.apoyo', 'a.mecanica', 'a.status',
          'a.vigencia_desde', 'a.vigencia_hasta', 'a.vigencia_hasta_texto', 'a.monto',
          // [PAM.1.5] El calendario dibuja un «hasta agotar» cerrado hasta el día en que se cerró.
          'a.closed_at',
        )
        .select(
          trx.raw(`(SELECT count(*) FROM commercial.promo_agreement_channels c
                     WHERE c.tenant_id = a.tenant_id AND c.agreement_id = a.id) AS canales_total`),
          trx.raw(`(SELECT count(*) FROM commercial.promo_agreement_channels c
                     WHERE c.tenant_id = a.tenant_id AND c.agreement_id = a.id
                       AND c.evidence_count >= c.evidence_required) AS canales_con_evidencia`),
          trx.raw(`(SELECT coalesce(sum(c.evidence_count), 0) FROM commercial.promo_agreement_channels c
                     WHERE c.tenant_id = a.tenant_id AND c.agreement_id = a.id) AS evidencia_total`),
        )
        .whereNull('a.deleted_at')
        .orderBy('a.vigencia_desde', 'desc');
      // [PAM.1.1] De dónde nace, activación, mueve y medios (una fila por acuerdo: los medios van agregados).
      q = this.conClasificacion(trx, q);

      if (opts.status) q = q.where('a.status', opts.status);

      // El corte de la plaza. `applyTo` con `all` no toca el query; con `none` devuelve vacío
      // (no 403: un tablero sin filas es una respuesta legítima, un 403 rompe la pantalla entera).
      const dim = sc.dims['warehouse'];
      if (dim.mode !== 'all') {
        q = q.whereExists(function (this: Knex.QueryBuilder) {
          const sub = this.select(trx.raw('1'))
            .from('commercial.promo_agreement_channels as c')
            .whereRaw('c.tenant_id = a.tenant_id AND c.agreement_id = a.id');
          if (dim.mode === 'none' || !dim.values.length) sub.whereRaw('false');
          else sub.whereIn('c.warehouse_code', dim.values);
        });
      }

      const rows = (await q) as Record<string, unknown>[];
      const hoy = todayMx();
      return rows.map((r) => {
        const fila = mapearResumen(r, opts.verDinero);
        fila.clasificacion = mapearClasificacion(r);
        // [MKT.35] La etapa se deriva de la vigencia HOY; no se guarda.
        fila.etapa = etapaDe(fila, hoy);
        fila.dias_esperando = diasEsperando(fila, hoy);
        return fila;
      });
    });
  }

  /** KPIs del tablero. Se calculan sobre el MISMO recorte que la tabla, o no cuadrarían. */
  async resumen(verDinero: boolean): Promise<{
    activos: number;
    expedientes_completos: number;
    expedientes_total: number;
    canales_sin_evidencia: number;
    monto_comprometido?: number | null;
  }> {
    const lista = await this.listar({ verDinero });
    const activos = lista.filter((a) => a.status === 'autorizado' || a.status === 'vigente');
    const expedientes_total = activos.reduce((s, a) => s + a.canales_total, 0);
    const expedientes_completos = activos.reduce((s, a) => s + a.canales_con_evidencia, 0);

    const salida = {
      activos: activos.length,
      expedientes_completos,
      expedientes_total,
      canales_sin_evidencia: expedientes_total - expedientes_completos,
    };
    if (!verDinero) return salida;

    // Suma sólo lo que TIENE monto. Los acuerdos sin monto pactado no entran como 0: eso diría
    // "se comprometió cero", que es distinto de "no se midió" (ADR-056).
    const conMonto = activos.filter((a) => a.monto !== null && a.monto !== undefined);
    return {
      ...salida,
      monto_comprometido: conMonto.length ? conMonto.reduce((s, a) => s + (a.monto as number), 0) : null,
    };
  }

  /** El expediente completo de un acuerdo: carátula + códigos + canales + archivos. */
  async obtener(id: string, verDinero: boolean): Promise<AcuerdoDetalle> {
    const sc = await this.scope.current();

    return this.tk.run(async (trx) => {
      const cab = await trx('commercial.promo_agreements')
        .select('*')
        .where('id', id)
        .whereNull('deleted_at')
        .first();
      if (!cab) throw new NotFoundException('Acuerdo no encontrado');

      let canales = await trx('commercial.promo_agreement_channels')
        .select('*')
        .where('agreement_id', id)
        .orderBy([{ column: 'canal' }, { column: 'warehouse_code', nulls: 'first' }]);

      // La plaza sólo ve SU expediente dentro del acuerdo. Ver la carátula es legítimo (necesita
      // la mecánica para ejecutarla); ver el desempeño de las otras plazas, no.
      const dim = sc.dims['warehouse'];
      if (dim.mode !== 'all') {
        const permitidas = dim.mode === 'none' ? [] : dim.values;
        canales = canales.filter((c: { warehouse_code: string }) => permitidas.includes(c.warehouse_code));
        // Si el acuerdo no toca ninguna de sus plazas, para esa persona no existe.
        if (!canales.length) throw new NotFoundException('Acuerdo no encontrado');
      }

      const idsCanal = canales.map((c: { id: string }) => c.id);
      const codigos = await trx('commercial.promo_agreement_codes')
        .select('id', 'position', 'code', 'descripcion', trx.raw('vigencia_desde::text AS vigencia_desde'), trx.raw('vigencia_hasta::text AS vigencia_hasta'))
        .where('agreement_id', id)
        .orderBy('position');

      const archivos = await trx('commercial.promo_agreement_files')
        // [MKT.38] La llave del almacén NO viaja: el archivo se abre con `archivos/:id/url`.
        .select('id', 'channel_id', 'kind', 'file_name', 'file_url', trx.raw('(storage_key IS NOT NULL) AS subido'),
          'mime_type', 'size_bytes', 'nota', 'uploaded_by_username', 'uploaded_at')
        .where('agreement_id', id)
        .whereNull('deleted_at')
        .where((b: Knex.QueryBuilder) => {
          if (dim.mode === 'all') return;
          // La plaza ve los archivos de su canal y los de la negociación (channel_id NULL),
          // que son el respaldo de lo que se le está pidiendo ejecutar.
          b.whereNull('channel_id');
          if (idsCanal.length) b.orWhereIn('channel_id', idsCanal);
        })
        .orderBy('uploaded_at', 'desc');

      const clasificacion = await this.leerClasificacion(trx, id);

      const hoy = todayMx();
      const enCiclo = { status: cab.status as AgreementStatus, vigencia_desde: soloFecha(cab.vigencia_desde), vigencia_hasta: soloFecha(cab.vigencia_hasta) };
      return {
        ...mapearCabecera(cab, verDinero),
        clasificacion,
        etapa: etapaDe(enCiclo, hoy),
        dias_esperando: diasEsperando(enCiclo, hoy),
        codigos,
        canales: canales.map((c: Record<string, unknown>) => mapearCanal(c)),
        archivos,
      };
    });
  }

  /**
   * Módulo 2 — «lo que corre en mi plaza». Devuelve el canal de la persona, no el acuerdo entero.
   *
   * La sucursal llega **explícita** y se valida contra el alcance: el mismo criterio de
   * `[ZN.3]`. Un `:code` libre dejaría a Padre Hidalgo leer el expediente de Zamora.
   */
  async listarPorSucursal(warehouseCode: string): Promise<Array<AcuerdoResumen & { canal: CanalExpediente }>> {
    const code = String(warehouseCode ?? '').trim();
    if (!code) throw new BadRequestException('Falta la sucursal');
    await this.scope.assertCanRead('warehouse', code);

    return this.tk.run(async (trx) => {
      const rows = await trx('commercial.promo_agreement_channels as c')
        .join('commercial.promo_agreements as a', function (this: Knex.JoinClause) {
          this.on('a.id', '=', 'c.agreement_id').andOn('a.tenant_id', '=', 'c.tenant_id');
        })
        .select(
          'a.id', 'a.folio', 'a.proveedor', 'a.apoyo', 'a.mecanica', 'a.status',
          'a.vigencia_desde', 'a.vigencia_hasta', 'a.vigencia_hasta_texto',
          'c.id as canal_id', 'c.warehouse_code', 'c.warehouse_name', 'c.cajas_texto',
          'c.cajas_lp', 'c.cajas_can', 'c.cajas_mor', 'c.con_cargo',
          'c.evidence_required', 'c.evidence_count', 'c.evidence_last_at',
        )
        .whereRaw('LOWER(c.warehouse_code) = LOWER(?)', [code])
        .whereNull('a.deleted_at')
        .whereIn('a.status', ['autorizado', 'vigente'])
        .orderBy('a.vigencia_hasta', 'asc');

      return rows.map((r: Record<string, unknown>) => ({
        // `verDinero: false` SIEMPRE en esta superficie: es la pantalla de la plaza.
        ...mapearResumen(
          { ...r, canales_total: 1, canales_con_evidencia: 0, evidencia_total: 0 } as Record<string, unknown>,
          false,
        ),
        canales_total: 1,
        canales_con_evidencia: num(r['evidence_count']) >= num(r['evidence_required']) ? 1 : 0,
        evidencia_total: num(r['evidence_count']),
        canal: mapearCanal({ ...r, id: r['canal_id'] }),
      }));
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // ESCRITURA — el alta (Mercadotecnia)
  // ───────────────────────────────────────────────────────────────────────────────────────────

  async crear(dto: CrearAcuerdoDto, usuario: { id?: string; username?: string }): Promise<ReturnType<typeof mapearCabecera>> {
    this.validarCarátula(dto);
    const tenantId = this.tenantCtx.requireTenantId();

    return this.tk.run(async (trx) => {
      // [PAM.1.1] La clasificación se revisa ANTES de insertar: sin ella el alta es 400 y no queda nada.
      const clasif = await this.revisarClasificacionContraLaBase(trx, tenantId, dto, 'alta', null);
      const [fila] = await trx('commercial.promo_agreements')
        .insert({
          tenant_id: tenantId,
          ...this.carátula(dto),
          ...this.columnasDeClasificacion(clasif, usuario, trx),
          status: 'borrador',
          created_by: usuario?.id ?? null,
          created_by_username: usuario?.username ?? null,
        })
        .returning('*');

      // Acuerdo y medios en la misma transacción: si un medio falla, no queda el acuerdo.
      await this.escribirMedios(trx, tenantId, fila.id, clasif.media_ids, usuario);
      if (dto.canales?.length) await this.escribirCanales(trx, tenantId, fila.id, dto.canales);
      if (dto.codigos?.length) {
        await this.escribirCodigos(trx, tenantId, fila.id, dto.codigos, {
          desde: dto.vigencia_desde,
          hasta: dto.vigencia_hasta ?? null,
        });
      }

      this.logger.log(`[MKT.1] Acuerdo borrador creado · ${fila.id} · ${dto.proveedor}`);
      return mapearCabecera(fila, true);
    });
  }

  /**
   * `[MKT.37]` Corregir la carátula de un borrador. Mismo payload que `crear`; los canales van
   * por `fijarCanales` y los códigos por `agregarCodigo`. Lo autorizado ya no se edita: es lo
   * que se pactó con el proveedor.
   */
  async editarBorrador(
    id: string,
    dto: CrearAcuerdoDto,
    usuario: { id?: string; username?: string } = {},
  ): Promise<ReturnType<typeof mapearCabecera>> {
    this.validarCarátula(dto);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      if (a.status !== 'borrador') {
        throw new ConflictException('Sólo un borrador se edita: lo autorizado es lo que se pactó con el proveedor.');
      }
      // [PAM.1.1] Lo que ya tenía se conserva aunque esa opción ya no se ofrezca («lo viejo conserva su nombre»).
      const mediosAntes = await this.mediosDelAcuerdo(trx, id);
      const antes = {
        origin: a['origin'] as ClasificacionRevisada['origin'],
        campaign_id: (a['campaign_id'] as string) ?? null,
        opportunity_reason_id: (a['opportunity_reason_id'] as string) ?? null,
        opportunity_note: (a['opportunity_note'] as string) ?? null,
        activity_id: (a['activity_id'] as string) ?? null,
        moves: a['moves'] as Mueve,
        media_ids: mediosAntes,
        media_none: a['media_none'] === true,
      };
      const clasif = await this.revisarClasificacionContraLaBase(trx, tenantId, dto, 'alta', antes);
      // Quién y cuándo clasificó cambia sólo si cambió la clasificación, no si se corrigió la mecánica.
      const cambio = cambioLaClasificacion(antes, clasif);

      const [fila] = await trx('commercial.promo_agreements')
        .where('id', id)
        .update({
          ...this.carátula(dto),
          ...(cambio ? this.columnasDeClasificacion(clasif, usuario, trx) : {}),
          updated_at: trx.fn.now(),
        })
        .returning('*');
      if (cambio) {
        await trx('commercial.promo_agreement_media').where('agreement_id', id).del();
        await this.escribirMedios(trx, tenantId, id, clasif.media_ids, usuario);
      }
      return mapearCabecera(fila, true);
    });
  }

  /**
   * `[PAM.1.1]` R1.2 — Clasificar lo capturado antes de R1.2: una sola vez, en autorizado, vigente,
   * cerrado o no cumplió. El acuerdo se bloquea (`FOR UPDATE`): dos personas a la vez, entra una; y
   * con quien lo cancela o lo cierra al mismo tiempo, se serializa. Aquí sí vale una campaña cerrada:
   * lo de antes pudo correr en una campaña que ya terminó.
   */
  async clasificar(
    id: string,
    dto: ClasificacionDto,
    usuario: { id?: string; username?: string },
  ): Promise<{ id: string; clasificacion: ClasificacionAcuerdo | null }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      exigir(revisarClasificar({ status: a.status, clasificado: !!a['origin'] }));
      const clasif = await this.revisarClasificacionContraLaBase(trx, tenantId, dto, 'clasificar', null);
      await trx('commercial.promo_agreements')
        .where('id', id)
        .update({ ...this.columnasDeClasificacion(clasif, usuario, trx), updated_at: trx.fn.now() });
      await this.escribirMedios(trx, tenantId, id, clasif.media_ids, usuario);
      this.logger.log(`[PAM.1.1] Acuerdo clasificado · ${id} · ${clasif.origin}`);
      return { id, clasificacion: await this.leerClasificacion(trx, id) };
    });
  }

  /** `[PAM.1.1]` Las listas del alta (sólo las activas) y las campañas que publica Presupuesto. */
  async catalogos(): Promise<CatalogosMkt> {
    return this.tk.run(async (trx) => {
      const lista = (tabla: string, extra: string[] = []) =>
        trx(tabla)
          .select('id', 'code', 'label', ...extra)
          .whereNull('deleted_at')
          .where('active', true)
          .orderBy([{ column: 'sort_order' }, { column: 'label' }]);
      const [activities, media, opportunity_reasons, campaigns] = await Promise.all([
        lista('commercial.mkt_activities', ['moves_default']),
        lista('commercial.mkt_media'),
        lista('commercial.mkt_opportunity_reasons'),
        trx('budget.v_campaign_options')
          .select('id', 'name', 'campaign_type', 'start_date', 'end_date', 'status')
          .orderBy([{ column: 'start_date', nulls: 'last' }, { column: 'name' }]),
      ]);
      return {
        activities: activities.map((x: Record<string, unknown>) => ({
          id: String(x['id']), code: String(x['code']), label: String(x['label']), moves_default: (x['moves_default'] as Mueve) ?? null,
        })),
        media: media.map((x: Record<string, unknown>) => ({ id: String(x['id']), code: String(x['code']), label: String(x['label']) })),
        opportunity_reasons: opportunity_reasons.map((x: Record<string, unknown>) => ({
          id: String(x['id']), code: String(x['code']), label: String(x['label']),
        })),
        campaigns: campaigns.map((x: Record<string, unknown>) => ({
          id: String(x['id']),
          name: String(x['name']),
          campaign_type: String(x['campaign_type']),
          start_date: soloFecha(x['start_date']),
          end_date: soloFecha(x['end_date']),
          status: String(x['status']),
        })),
      };
    });
  }

  /**
   * `[MKT.37]` Descartar un borrador (baja lógica). Un borrador no tiene folio ni fue un
   * compromiso: no se «cancela» (el CHECK `folio_chk` lo impediría), se descarta.
   */
  async descartarBorrador(id: string): Promise<{ ok: true }> {
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      if (a.status !== 'borrador') {
        throw new ConflictException('Sólo un borrador se descarta; una promoción autorizada se cancela o se cierra.');
      }
      await trx('commercial.promo_agreements').where('id', id).update({ deleted_at: trx.fn.now(), updated_at: trx.fn.now() });
      this.logger.log(`[MKT.37] Borrador descartado · ${id}`);
      return { ok: true };
    });
  }

  /** Reemplaza los canales participantes. Sólo en borrador: cambiarlos después mueve el papel. */
  async fijarCanales(id: string, canales: CanalDto[]): Promise<{ ok: true; canales: number }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      if (a.status !== 'borrador') {
        throw new ConflictException(
          'Los canales sólo se cambian en borrador: lo autorizado es lo que se pactó.',
        );
      }
      // Borra sólo los canales SIN evidencia. Uno con fotos no se puede quitar sin perder el
      // rastro de que esa plaza sí ejecutó (y el CASCADE se llevaría los archivos).
      const conEvidencia = await trx('commercial.promo_agreement_channels')
        .select('canal', 'warehouse_code')
        .where('agreement_id', id)
        .where('evidence_count', '>', 0);
      if (conEvidencia.length) {
        const cuales = conEvidencia.map((c: { canal: string; warehouse_code: string | null }) => `${c.canal} ${c.warehouse_code ?? '(general)'}`);
        throw new ConflictException(`No se pueden reemplazar los canales: ${cuales.join(', ')} ya subieron evidencia.`);
      }
      await trx('commercial.promo_agreement_channels').where('agreement_id', id).del();
      await this.escribirCanales(trx, tenantId, id, canales);
      return { ok: true, canales: canales.length };
    });
  }

  /**
   * `[MKT.37]` Autorizar: asigna folio `MKT-NNNN` y lo vuelve un compromiso.
   *
   * La regla (`revisarAutorizar`) exige la aprobación del proveedor (un archivo `negociacion`)
   * y al menos un canal; si falta algo, **409** con la frase que ve la persona. El acuerdo se
   * lee con `FOR UPDATE`: dos clics simultáneos no sacan dos folios para la misma promoción.
   */
  async autorizar(id: string, usuario: { id?: string; username?: string }): Promise<ReturnType<typeof mapearCabecera>> {
    const tenantId = this.tenantCtx.requireTenantId();

    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      const [{ n: canales }] = await trx('commercial.promo_agreement_channels').where('agreement_id', id).count({ n: '*' });
      const aprobaciones = await this.contarArchivos(trx, id, 'negociacion');
      exigir(revisarAutorizar({ status: a.status, aprobaciones, canales: Number(canales) }));
      // [PAM.1.1] Ningún borrador se autoriza sin clasificar, tampoco los de antes de R1.2.
      exigir(revisarClasificadoParaAutorizar({ origin: a['origin'] }));

      const folio = await this.siguienteFolio(trx, tenantId);
      const [fila] = await trx('commercial.promo_agreements')
        .where('id', id)
        .update({
          folio,
          status: 'autorizado',
          authorized_by: usuario?.id ?? null,
          authorized_by_username: usuario?.username ?? null,
          authorized_at: trx.fn.now(),
          updated_at: trx.fn.now(),
        })
        .returning('*');

      this.logger.log(`[MKT.37] Promoción AUTORIZADA · folio ${folio} · ${a.proveedor} · por ${usuario?.username ?? '?'}`);
      return mapearCabecera(fila, true);
    });
  }

  /** `[MKT.37]` Cerrar: el proveedor cumplió. **409** sin un archivo `cumplimiento`. */
  async cerrar(id: string, usuario: { id?: string; username?: string }): Promise<ReturnType<typeof mapearCabecera>> {
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      const cumplimientos = await this.contarArchivos(trx, id, 'cumplimiento');
      exigir(revisarCerrar({ status: a.status, cumplimientos }));
      return this.terminar(trx, id, 'cerrado', usuario, null);
    });
  }

  /** `[MKT.37]` D13 (sólo en local): la promoción corrió y el proveedor no dio lo prometido. */
  async noCumplio(id: string, dto: CierreConMotivoDto, usuario: { id?: string; username?: string }): Promise<ReturnType<typeof mapearCabecera>> {
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      exigir(revisarNoCumplio({ ...this.enCiclo(a), motivo: dto?.motivo, nota: dto?.nota }, todayMx()));
      return this.terminar(trx, id, 'no_cumplio', usuario, dto);
    });
  }

  /** `[MKT.37]` Cancelar: se cayó antes de empezar. Motivo obligatorio. */
  async cancelar(id: string, dto: CierreConMotivoDto, usuario: { id?: string; username?: string }): Promise<ReturnType<typeof mapearCabecera>> {
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      exigir(revisarCancelar({ ...this.enCiclo(a), motivo: dto?.motivo, nota: dto?.nota }, todayMx()));
      return this.terminar(trx, id, 'cancelado', usuario, dto);
    });
  }

  /**
   * El endpoint de `[MKT.1]` que movía el estado a mano. Se conserva para no romper la pantalla
   * actual, pero ya no salta la regla: «cerrado» pasa por `cerrar` (exige la prueba) y lo demás
   * se rechaza con a dónde ir.
   */
  async cambiarEstado(id: string, status: AgreementStatus, usuario: { id?: string; username?: string } = {}): Promise<ReturnType<typeof mapearCabecera>> {
    if (!STATUSES.includes(status)) throw new BadRequestException(`Estado inválido: ${status}`);
    if (status === 'cerrado') return this.cerrar(id, usuario);
    if (status === 'vigente' || status === 'autorizado') {
      throw new ConflictException('La etapa ya no se mueve a mano: «activa» y «esperando al proveedor» salen de la vigencia.');
    }
    if (status === 'cancelado' || status === 'no_cumplio') {
      throw new ConflictException('Cancelar y «no cumplió» piden un motivo: usa su acción.');
    }
    throw new BadRequestException('No se regresa a borrador: el folio ya salió.');
  }

  /**
   * `[MKT.37]` Anotar un código de Kepler con su vigencia (por omisión, la de la promoción).
   *
   * Kepler REUTILIZA los códigos: el mismo código en otra promoción con fechas que se pisan
   * vuelve imposible saber a cuál pertenece una venta. Eso es un **409 con los cruces**; la
   * pantalla los muestra y, si la persona confirma, reenvía con `aceptar_cruce: true`. Repetir
   * el código dentro de la MISMA promoción y en las mismas fechas no se acepta nunca.
   */
  async agregarCodigo(id: string, dto: AgregarCodigoDto): Promise<CodigoDelAcuerdo & { cruces: CruceDeCodigo[] }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const a = await this.leerParaCiclo(trx, id);
      const desde = dto?.vigencia_desde ?? soloFecha(a.vigencia_desde);
      const hasta = dto?.vigencia_hasta !== undefined ? dto.vigencia_hasta : soloFecha(a.vigencia_hasta);
      const code = String(dto?.code ?? '').trim();

      // Los códigos sin vigencia propia (de [MKT.1]) heredan la de su promoción.
      const existentes = (await trx('commercial.promo_agreement_codes as c')
        .join('commercial.promo_agreements as a', function (this: Knex.JoinClause) {
          this.on('a.id', '=', 'c.agreement_id').andOn('a.tenant_id', '=', 'c.tenant_id');
        })
        .select(
          'c.agreement_id', 'a.folio', 'c.code',
          trx.raw('coalesce(c.vigencia_desde, a.vigencia_desde)::text AS vigencia_desde'),
          trx.raw('coalesce(c.vigencia_hasta, a.vigencia_hasta)::text AS vigencia_hasta'),
        )
        .whereRaw('lower(btrim(c.code)) = lower(?)', [code])
        .whereNull('a.deleted_at')
        .whereNot('a.status', 'cancelado')) as CruceDeCodigo[];

      const r = revisarCodigo({ code, vigencia_desde: desde, vigencia_hasta: hasta }, { status: a.status }, existentes);
      exigir(r.veredicto);
      const propios = r.cruces.filter((c) => c.agreement_id === id);
      const ajenos = r.cruces.filter((c) => c.agreement_id !== id);
      if (propios.length) {
        throw new ConflictException({ statusCode: 409, codigo: 'repetido', message: `El código ${code} ya está anotado en esta promoción en esas fechas.` });
      }
      if (ajenos.length && dto?.aceptar_cruce !== true) {
        const folios = ajenos.map((c) => c.folio ?? 'un borrador').join(', ');
        throw new ConflictException({
          statusCode: 409,
          codigo: 'cruce',
          message: `El código ${code} también está en ${folios} en fechas que se pisan: no se podrá saber a cuál promoción pertenece cada venta.`,
          cruces: ajenos,
        });
      }

      const [{ max }] = await trx('commercial.promo_agreement_codes').where('agreement_id', id).max({ max: 'position' });
      const position = Number(max ?? 0) + 1;
      if (position > 30) throw new ConflictException('La promoción ya tiene 30 códigos anotados.');

      const [fila] = await trx('commercial.promo_agreement_codes')
        .insert({
          tenant_id: tenantId,
          agreement_id: id,
          position,
          code: r.codigo?.code ?? code,
          descripcion: dto?.descripcion?.trim() || null,
          vigencia_desde: r.codigo?.vigencia_desde ?? desde,
          vigencia_hasta: r.codigo?.vigencia_hasta ?? null,
        })
        .returning(['id', 'position', 'code', 'descripcion',
          trx.raw('vigencia_desde::text AS vigencia_desde') as unknown as string,
          trx.raw('vigencia_hasta::text AS vigencia_hasta') as unknown as string]);

      this.logger.log(`[MKT.37] Código ${code} anotado · acuerdo ${id}${ajenos.length ? ` · con ${ajenos.length} cruce(s) aceptado(s)` : ''}`);
      return { ...(fila as CodigoDelAcuerdo), cruces: ajenos };
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // ESCRITURA — los archivos del acuerdo (`[MKT.38]`)
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * `[MKT.38]` Sube UN archivo al acuerdo: la aprobación del proveedor (`negociacion`), la prueba
   * de cumplimiento (`cumplimiento`), el formato o la nota de crédito.
   *
   * Orden, para no dejar basura ni una transacción ociosa (el controller va con `@SkipTenantTx`):
   *   1. se valida el archivo por CONTENIDO (`revisarArchivoMkt`) y el acuerdo (`revisarSubida`);
   *   2. se sube al almacén, fuera de transacción;
   *   3. se registra en una transacción corta que vuelve a revisar la regla con el acuerdo
   *      bloqueado. Si ahí falla, se borra el objeto subido.
   */
  async subirArchivo(
    id: string,
    file: ArchivoSubidoMkt | undefined,
    body: { kind?: string; nota?: string },
    usuario: { id?: string; username?: string },
  ): Promise<ArchivoDelExpediente> {
    const kind = String(body?.kind ?? '') as FileKind;
    if (!KINDS_DEL_ACUERDO.includes(kind)) {
      throw new BadRequestException(`Tipo de archivo inválido: «${kind}». Va uno de: ${KINDS_DEL_ACUERDO.join(', ')}.`);
    }
    if (!file?.buffer?.length) throw new BadRequestException('Falta el archivo.');
    const nota = String(body?.nota ?? '').trim() || null;
    if (nota && nota.length > 500) throw new BadRequestException('La nota va en 500 caracteres o menos.');

    const revision = revisarArchivoMkt(file.originalname, file.buffer);
    if (!revision.ok) throw new BadRequestException({ statusCode: 400, codigo: revision.error, message: revision.detalle });

    const tenantId = this.tenantCtx.requireTenantId();
    const antes = await this.tk.run(async (trx) => this.leerParaCiclo(trx, id, false));
    exigir(revisarSubida({ status: antes.status, kind }));

    const { key } = await this.storage.putBuffer(file.buffer, revision.contentType, `mkt/acuerdos/${id}`, revision.nombre);

    try {
      return await this.tk.run(async (trx) => {
        const a = await this.leerParaCiclo(trx, id);
        exigir(revisarSubida({ status: a.status, kind }));
        const [fila] = await trx('commercial.promo_agreement_files')
          .insert({
            tenant_id: tenantId,
            agreement_id: id,
            channel_id: null,
            kind,
            file_name: revision.nombre,
            file_url: null,
            storage_key: key,
            mime_type: revision.contentType,
            size_bytes: revision.sizeBytes,
            nota,
            uploaded_by: usuario?.id ?? null,
            uploaded_by_username: usuario?.username ?? null,
          })
          .returning(['id', 'channel_id', 'kind', 'file_name', 'file_url', 'mime_type', 'size_bytes', 'nota', 'uploaded_by_username', 'uploaded_at']);
        this.logger.log(`[MKT.38] Archivo ${kind} subido · acuerdo ${id} · ${revision.nombre} (${revision.contentType}, ${revision.sizeBytes} B)`);
        return { ...(fila as Omit<ArchivoDelExpediente, 'subido'>), subido: true };
      });
    } catch (e) {
      // El registro no entró: el objeto subido quedaría huérfano en el bucket. Se borra y el
      // error original sigue su camino (no se traga).
      await this.storage.remove(key).catch((err: unknown) =>
        this.logger.warn(`[MKT.38] No se pudo borrar el objeto huérfano ${key}: ${String(err)}`),
      );
      throw e;
    }
  }

  /**
   * `[MKT.38]` URL firmada (10 min) para abrir un archivo del expediente. El acceso se decide
   * con la MISMA regla que `obtener()`: la plaza abre los papeles de la negociación y los de su
   * canal, no los de otra plaza.
   */
  async urlArchivo(fileId: string): Promise<{ url: string; expira_en_s: number | null }> {
    const f = await this.tk.run(async (trx) =>
      trx('commercial.promo_agreement_files')
        .select('id', 'agreement_id', 'channel_id', 'storage_key', 'file_url')
        .where('id', fileId)
        .whereNull('deleted_at')
        .first(),
    );
    if (!f) throw new NotFoundException('Archivo no encontrado');

    const detalle = await this.obtener(f.agreement_id, false);
    if (f.channel_id && !detalle.canales.some((c) => c.id === f.channel_id)) {
      throw new NotFoundException('Archivo no encontrado');
    }
    if (!f.storage_key) {
      if (!f.file_url) throw new NotFoundException('El archivo no tiene contenido.');
      return { url: f.file_url, expira_en_s: null };
    }
    const url = await this.storage.signedUrl(f.storage_key, 600);
    if (!url) throw new ServiceUnavailableException('El almacén de archivos no está configurado: el archivo existe pero no se puede abrir.');
    return { url, expira_en_s: 600 };
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // ESCRITURA — la evidencia (la plaza)
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Sube una pieza de evidencia al expediente de un canal.
   *
   * El corte de alcance va **antes** de tocar la base: quien trabaja en Padre Hidalgo no sube
   * (ni ve) el expediente de Zamora, aunque tenga el permiso que abre la pantalla.
   */
  async subirEvidencia(
    channelId: string,
    dto: { file_name: string; file_url: string; mime_type?: string; size_bytes?: number; nota?: string; kind?: FileKind },
    usuario: { id?: string; username?: string },
  ): Promise<ReturnType<typeof mapearCanal>> {
    if (!dto?.file_name?.trim() || !dto?.file_url?.trim()) {
      throw new BadRequestException('Falta el archivo');
    }
    const kind: FileKind = dto.kind && FILE_KINDS.includes(dto.kind) ? dto.kind : 'evidencia';
    if (kind !== 'evidencia') {
      throw new BadRequestException('Este endpoint sube evidencia de ejecución; el resto va por el acuerdo.');
    }
    const tenantId = this.tenantCtx.requireTenantId();

    // 1) Resolver el canal para saber de qué plaza es. Lectura mínima, antes del alcance.
    const canal = await this.tk.run(async (trx) =>
      trx('commercial.promo_agreement_channels')
        .select('id', 'agreement_id', 'warehouse_code')
        .where('id', channelId)
        .first(),
    );
    if (!canal) throw new NotFoundException('Expediente no encontrado');

    // 2) El corte. Si no alcanza, 403 y no se escribió nada.
    await this.assertCanalAlcanzable(canal.warehouse_code ?? null);

    return this.tk.run(async (trx) => {
      await trx('commercial.promo_agreement_files').insert({
        tenant_id: tenantId,
        agreement_id: canal.agreement_id,
        channel_id: canal.id,
        kind,
        file_name: dto.file_name.trim(),
        file_url: dto.file_url.trim(),
        mime_type: dto.mime_type ?? null,
        size_bytes: dto.size_bytes ?? null,
        nota: dto.nota?.trim() || null,
        uploaded_by: usuario?.id ?? null,
        uploaded_by_username: usuario?.username ?? null,
      });

      const canalActualizado = await this.recalcularEvidencia(trx, canal.id);
      this.logger.log(`[MKT.1] Evidencia subida · canal ${canal.warehouse_code} · ${dto.file_name}`);
      return mapearCanal(canalActualizado);
    });
  }

  /** Baja lógica de una pieza de evidencia. Recalcula el contador: nunca `-= 1`. */
  async quitarEvidencia(fileId: string): Promise<ReturnType<typeof mapearCanal>> {
    return this.tk.run(async (trx) => {
      const f = await trx('commercial.promo_agreement_files')
        .select('id', 'channel_id')
        .where('id', fileId)
        .whereNull('deleted_at')
        .first();
      if (!f) throw new NotFoundException('Archivo no encontrado');
      if (!f.channel_id) throw new BadRequestException('Ese archivo no pertenece a un expediente de plaza.');

      const canal = await trx('commercial.promo_agreement_channels')
        .select('warehouse_code').where('id', f.channel_id).first();
      await this.assertCanalAlcanzable(canal.warehouse_code ?? null);

      await trx('commercial.promo_agreement_files')
        .where('id', fileId)
        .update({ deleted_at: trx.fn.now() });

      return mapearCanal(await this.recalcularEvidencia(trx, f.channel_id));
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // internos
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Cuenta los archivos vivos del canal y escribe el resultado. **Recalcula, no incrementa**: un
   * `+= 1` sobrevive a un borrado y deja la cobertura afirmando evidencia que ya no existe.
   */
  private async recalcularEvidencia(trx: Knex, channelId: string) {
    const [agg] = await trx('commercial.promo_agreement_files')
      .where('channel_id', channelId)
      .where('kind', 'evidencia')
      .whereNull('deleted_at')
      .select(
        trx.raw('count(*)::int as n'),
        trx.raw('min(uploaded_at) as primera'),
        trx.raw('max(uploaded_at) as ultima'),
      );

    const [fila] = await trx('commercial.promo_agreement_channels')
      .where('id', channelId)
      .update({
        evidence_count: agg.n,
        evidence_first_at: agg.primera ?? null,
        evidence_last_at: agg.ultima ?? null,
        updated_at: trx.fn.now(),
      })
      .returning('*');
    return fila;
  }

  /**
   * `[MKT.35]` D1: folio `MKT-0001`, contador PROPIO y continuo (sin reinicio anual).
   *
   * Ya no sale de `commercial.order_sequences`: compartirlo hacía que cada promoción se comiera
   * un número de pedido. Sin tabla nueva: un candado de transacción por tenant
   * (`pg_advisory_xact_lock`) serializa las autorizaciones y el siguiente número es el máximo
   * `MKT-NNNN` + 1. Se cuentan también los borrados, para no repetir nunca un folio. Los folios
   * viejos (`MK-2026-0001`) no entran: el historial empieza en MKT-0001.
   */
  private async siguienteFolio(trx: Knex, tenantId: string): Promise<string> {
    await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`mkt_folio:${tenantId}`]);
    const { rows } = await trx.raw(
      `SELECT coalesce(max(substring(folio from '^MKT-([0-9]+)$')::int), 0) AS n
         FROM commercial.promo_agreements
        WHERE tenant_id = ? AND folio ~ '^MKT-[0-9]+$'`,
      [tenantId],
    );
    return formatearFolio(Number(rows[0].n) + 1);
  }

  /** Lee el acuerdo vivo para decidir sobre él. Con `bloquear`, `FOR UPDATE` (dos clics = una decisión). */
  private async leerParaCiclo(trx: Knex, id: string, bloquear = true): Promise<Record<string, unknown> & { status: AgreementStatus; proveedor: string }> {
    let q = trx('commercial.promo_agreements').select('*').where('id', id).whereNull('deleted_at');
    if (bloquear) q = q.forUpdate();
    const a = await q.first();
    if (!a) throw new NotFoundException('Acuerdo no encontrado');
    return a;
  }

  // ── [PAM.1.1] La clasificación ──────────────────────────────────────────────────────────────

  /**
   * Lee de la base lo que el acuerdo nombra (campaña, activación, motivo y medios) y le pregunta a la
   * regla pura. La campaña se lee por la vista que publica Presupuesto (ley 7); con `security_invoker`,
   * la de otro tenant no existe para esta consulta. El `tenant_id` va además explícito: un id de otro
   * tenant da 400 con su frase, no un 500 por la llave compuesta, aunque la RLS estuviera mal puesta.
   */
  private async revisarClasificacionContraLaBase(
    trx: Knex,
    tenantId: string,
    dto: ClasificacionDto,
    modo: ContextoClasificacion['modo'],
    antes: (Partial<ClasificacionRevisada> & { media_ids?: string[] }) | null,
  ): Promise<ClasificacionRevisada> {
    const campaignId = comoUuid(dto?.campaign_id);
    const activityId = comoUuid(dto?.activity_id);
    const reasonId = comoUuid(dto?.opportunity_reason_id);
    const medios = normalizarMedios(dto?.media_ids);
    const mediosUuid = medios.map(comoUuid).filter((x): x is string => !!x);

    const [campana, actividad, motivo, filasMedios] = await Promise.all([
      campaignId
        ? trx('budget.v_campaign_options').select('id', 'status').where({ tenant_id: tenantId, id: campaignId }).first()
        : null,
      activityId
        ? trx('commercial.mkt_activities').select('id', 'active', 'moves_default')
            .where({ tenant_id: tenantId, id: activityId }).whereNull('deleted_at').first()
        : null,
      reasonId
        ? trx('commercial.mkt_opportunity_reasons').select('id', 'active')
            .where({ tenant_id: tenantId, id: reasonId }).whereNull('deleted_at').first()
        : null,
      mediosUuid.length
        ? trx('commercial.mkt_media').select('id', 'active').where('tenant_id', tenantId).whereIn('id', mediosUuid).whereNull('deleted_at')
        : [],
    ]);

    const r = revisarClasificacion(dto, {
      modo,
      campana: campana ? { id: String(campana.id), status: String(campana.status) } : null,
      actividad: actividad
        ? { id: String(actividad.id), active: actividad.active === true, moves_default: (actividad.moves_default as Mueve) ?? null }
        : null,
      motivo: motivo ? { id: String(motivo.id), active: motivo.active === true } : null,
      medios: (filasMedios as { id: string; active: boolean }[]).map((m) => ({ id: String(m.id), active: m.active === true })),
      actual: antes
        ? {
            campaign_id: antes.campaign_id ?? null,
            activity_id: antes.activity_id ?? null,
            opportunity_reason_id: antes.opportunity_reason_id ?? null,
            media_ids: antes.media_ids ?? [],
          }
        : null,
    });
    if (!r.ok) exigirDato(r);
    return (r as { ok: true; valor: ClasificacionRevisada }).valor;
  }

  /** Las columnas del acuerdo para una clasificación nueva o cambiada, con quién y cuándo. */
  private columnasDeClasificacion(c: ClasificacionRevisada, usuario: { id?: string; username?: string } | undefined, trx: Knex): Record<string, unknown> {
    return {
      origin: c.origin,
      campaign_id: c.campaign_id,
      opportunity_reason_id: c.opportunity_reason_id,
      opportunity_note: c.opportunity_note,
      activity_id: c.activity_id,
      moves: c.moves,
      media_none: c.media_none,
      classified_by: comoUuid(usuario?.id),
      classified_by_username: usuario?.username ?? null,
      classified_at: trx.fn.now(),
    };
  }

  private async escribirMedios(
    trx: Knex,
    tenantId: string,
    agreementId: string,
    mediaIds: string[],
    usuario: { id?: string } | undefined,
  ): Promise<void> {
    if (!mediaIds.length) return;
    await trx('commercial.promo_agreement_media').insert(
      mediaIds.map((medium_id) => ({ tenant_id: tenantId, agreement_id: agreementId, medium_id, created_by: comoUuid(usuario?.id) })),
    );
  }

  private async mediosDelAcuerdo(trx: Knex, agreementId: string): Promise<string[]> {
    const filas = await trx('commercial.promo_agreement_media').select('medium_id').where('agreement_id', agreementId);
    return filas.map((f: { medium_id: string }) => String(f.medium_id));
  }

  /**
   * Suma a una consulta de `commercial.promo_agreements as a` la clasificación con los nombres de sus
   * listas. Los medios van agregados en JSON: un acuerdo con tres medios sigue siendo una fila.
   */
  private conClasificacion(trx: Knex, q: Knex.QueryBuilder): Knex.QueryBuilder {
    return q
      .leftJoin('commercial.mkt_activities as pam_act', function (this: Knex.JoinClause) {
        this.on('pam_act.id', '=', 'a.activity_id').andOn('pam_act.tenant_id', '=', 'a.tenant_id');
      })
      .leftJoin('commercial.mkt_opportunity_reasons as pam_mot', function (this: Knex.JoinClause) {
        this.on('pam_mot.id', '=', 'a.opportunity_reason_id').andOn('pam_mot.tenant_id', '=', 'a.tenant_id');
      })
      .leftJoin('budget.v_campaign_options as pam_camp', function (this: Knex.JoinClause) {
        this.on('pam_camp.id', '=', 'a.campaign_id').andOn('pam_camp.tenant_id', '=', 'a.tenant_id');
      })
      .select(
        'a.origin', 'a.campaign_id', 'a.opportunity_reason_id', 'a.opportunity_note', 'a.activity_id', 'a.moves',
        'a.media_none', 'a.classified_by_username', 'a.classified_at',
        'pam_act.label as activity_label', 'pam_mot.label as opportunity_reason_label',
        'pam_camp.name as campaign_name', 'pam_camp.start_date as campaign_start_date',
        'pam_camp.end_date as campaign_end_date', 'pam_camp.status as campaign_status',
      )
      .select(
        trx.raw(`(SELECT coalesce(json_agg(json_build_object('id', m.id, 'label', m.label) ORDER BY m.sort_order, m.label), '[]'::json)
                    FROM commercial.promo_agreement_media pm
                    JOIN commercial.mkt_media m ON m.tenant_id = pm.tenant_id AND m.id = pm.medium_id
                   WHERE pm.tenant_id = a.tenant_id AND pm.agreement_id = a.id) AS media`),
      );
  }

  private async leerClasificacion(trx: Knex, id: string): Promise<ClasificacionAcuerdo | null> {
    const r = await this.conClasificacion(trx, trx('commercial.promo_agreements as a').where('a.id', id)).first();
    return r ? mapearClasificacion(r as Record<string, unknown>) : null;
  }

  private enCiclo(a: Record<string, unknown>): { status: AgreementStatus; vigencia_desde: string | null; vigencia_hasta: string | null } {
    return { status: a['status'] as AgreementStatus, vigencia_desde: soloFecha(a['vigencia_desde']), vigencia_hasta: soloFecha(a['vigencia_hasta']) };
  }

  /** Archivos vivos del acuerdo de un tipo (no de un canal). */
  private async contarArchivos(trx: Knex, agreementId: string, kind: FileKind): Promise<number> {
    const [{ n }] = await trx('commercial.promo_agreement_files')
      .where({ agreement_id: agreementId, kind })
      .whereNull('deleted_at')
      .count({ n: '*' });
    return Number(n);
  }

  /** Escribe un desenlace (cerrado · no_cumplio · cancelado) con quién y cuándo. */
  private async terminar(
    trx: Knex,
    id: string,
    status: 'cerrado' | 'no_cumplio' | 'cancelado',
    usuario: { id?: string; username?: string },
    dto: CierreConMotivoDto | null,
  ): Promise<ReturnType<typeof mapearCabecera>> {
    const [fila] = await trx('commercial.promo_agreements')
      .where('id', id)
      .update({
        status,
        closed_at: trx.fn.now(),
        closed_by: usuario?.id ?? null,
        closed_by_username: usuario?.username ?? null,
        cierre_motivo: dto?.motivo?.trim() || null,
        cierre_nota: dto?.nota?.trim() || null,
        updated_at: trx.fn.now(),
      })
      .returning('*');
    this.logger.log(`[MKT.37] Promoción ${fila.folio ?? id} → ${status}${dto?.motivo ? ` (${dto.motivo.trim()})` : ''} · por ${usuario?.username ?? '?'}`);
    return mapearCabecera(fila, true);
  }

  /**
   * `[MKT.32]` D2: canal de venta + sucursal. Mostrador exige sucursal; los demás pueden ir sin
   * ella (el canal entero). La sucursal se valida contra el catálogo; un canal repetido se
   * rechaza aquí con su nombre en vez de reventar en la UNIQUE.
   */
  private async escribirCanales(trx: Knex, tenantId: string, agreementId: string, canales: CanalDto[]) {
    if (!canales?.length) throw new BadRequestException('Ningún canal válido');
    const limpios = canales.map((c) => ({
      dto: c,
      canal: (c?.canal ?? 'mostrador') as CanalVenta,
      code: String(c?.warehouse_code ?? '').trim() || null,
    }));
    const vistos = new Set<string>();
    for (const c of limpios) {
      if (!CANALES.includes(c.canal)) throw new BadRequestException(`Canal inválido: ${c.canal}`);
      if (c.canal === 'mostrador' && !c.code) throw new BadRequestException('Mostrador necesita la sucursal.');
      const llave = `${c.canal}|${(c.code ?? '').toLowerCase()}`;
      if (vistos.has(llave)) throw new BadRequestException(`El canal ${c.canal} ${c.code ?? '(general)'} viene dos veces.`);
      vistos.add(llave);
    }

    const codes = [...new Set(limpios.map((c) => c.code).filter((x): x is string => !!x))];
    const almacenes = codes.length
      ? await trx('commercial.warehouses')
          .select('id', 'code', 'name')
          .whereRaw('LOWER(code) = ANY(?)', [codes.map((c) => c.toLowerCase())])
          .whereNull('deleted_at')
      : [];
    const porCode = new Map(almacenes.map((w: { code: string }) => [w.code.toLowerCase(), w]));
    const faltan = codes.filter((c) => !porCode.has(c.toLowerCase()));
    if (faltan.length) {
      // Se falla explícito: una sucursal que no existe dejaría un expediente huérfano.
      throw new BadRequestException(`Estas sucursales no existen: ${faltan.join(', ')}`);
    }

    await trx('commercial.promo_agreement_channels').insert(
      limpios.map((c) => {
        const w = c.code ? (porCode.get(c.code.toLowerCase()) as { id: string; code: string; name: string }) : null;
        return {
          tenant_id: tenantId,
          agreement_id: agreementId,
          canal: c.canal,
          warehouse_id: w?.id ?? null,
          warehouse_code: w?.code ?? null,
          warehouse_name: w?.name ?? null,
          cajas_texto: c.dto.cajas_texto?.trim() || null,
          cajas_lp: c.dto.cajas_lp ?? null,
          cajas_can: c.dto.cajas_can ?? null,
          cajas_mor: c.dto.cajas_mor ?? null,
          con_cargo: c.dto.con_cargo ?? null,
          evidence_required: c.dto.evidence_required ?? 1,
        };
      }),
    );
  }

  /** Códigos que llegan con el alta: heredan la vigencia de la promoción (Kepler los reutiliza). */
  private async escribirCodigos(
    trx: Knex,
    tenantId: string,
    agreementId: string,
    codigos: CodigoDto[],
    vigencia: { desde: string; hasta: string | null },
  ) {
    const limpios = codigos
      .filter((c) => String(c.code ?? '').trim())
      .map((c) => ({
        tenant_id: tenantId,
        agreement_id: agreementId,
        position: c.position,
        code: String(c.code).trim(),
        descripcion: c.descripcion?.trim() || null,
        vigencia_desde: vigencia.desde,
        vigencia_hasta: vigencia.hasta,
      }));
    // Un renglón vacío no es un código: el formato trae 6 casillas y casi siempre se usan 1 o 2.
    if (limpios.length) await trx('commercial.promo_agreement_codes').insert(limpios);
  }

  /** Las columnas de la carátula, iguales para `crear` y `editarBorrador`. */
  private carátula(dto: CrearAcuerdoDto): Record<string, unknown> {
    return {
      empresa: dto.empresa.trim(),
      proveedor: dto.proveedor.trim(),
      supplier_id: dto.supplier_id || null,
      apoyo: dto.apoyo ?? 'sell_out',
      agente_ventas: dto.agente_ventas?.trim() || null,
      fecha_negociacion: dto.fecha_negociacion,
      periodo: dto.periodo ?? null,
      vigencia_desde: dto.vigencia_desde,
      vigencia_hasta: dto.vigencia_hasta ?? null,
      vigencia_hasta_texto: dto.vigencia_hasta_texto?.trim() || null,
      oferta_negociada: dto.oferta_negociada?.trim() || null,
      mecanica: dto.mecanica.trim(),
      presupuesto_tipo: dto.presupuesto_tipo ?? 'topado',
      presupuesto_detalle: dto.presupuesto_detalle?.trim() || null,
      presupuesto_fecha: dto.presupuesto_fecha ?? null,
      recurso: dto.recurso,
      recurso_otros: dto.recurso_otros?.trim() || null,
      conceptos: dto.conceptos?.trim() || null,
      monto: dto.monto ?? null,
      distribucion_producto: dto.distribucion_producto?.trim() || null,
      distribucion_codigo: dto.distribucion_codigo?.trim() || null,
      distribucion_cargo: dto.distribucion_cargo ?? null,
      autoriza_nombre: dto.autoriza_nombre?.trim() || null,
    };
  }

  /**
   * Un canal sin sucursal (toda la preventa, todo mayoreo) no es de ninguna plaza: sólo quien
   * ve todas las plazas trabaja su expediente.
   */
  private async assertCanalAlcanzable(warehouseCode: string | null): Promise<void> {
    if (warehouseCode) return this.scope.assertCanRead('warehouse', warehouseCode);
    const sc = await this.scope.current();
    if (sc.dims['warehouse'].mode !== 'all') {
      throw new ForbiddenException('Ese expediente es del canal entero, no de una sucursal.');
    }
  }

  private validarCarátula(dto: CrearAcuerdoDto) {
    if (!dto?.empresa?.trim()) throw new BadRequestException('Falta la empresa');
    if (!dto?.proveedor?.trim()) throw new BadRequestException('Falta el proveedor o marca');
    if (!dto?.mecanica?.trim()) throw new BadRequestException('Falta la mecánica');
    if (!dto?.fecha_negociacion) throw new BadRequestException('Falta la fecha de negociación');
    if (!dto?.vigencia_desde) throw new BadRequestException('Falta la fecha de inicio de vigencia');

    const hasta = dto.vigencia_hasta ?? null;
    const texto = dto.vigencia_hasta_texto?.trim() || null;
    // El campo `AL` del formato admite fecha o condición ("hasta agotar"), nunca las dos ni
    // ninguna: sin fin no se puede cerrar el acuerdo ni reportarle al proveedor.
    if (!!hasta === !!texto) {
      throw new BadRequestException(
        'La vigencia termina en una fecha o en una condición («hasta agotar»), no en las dos ni en ninguna.',
      );
    }
    if (dto.apoyo && !APOYOS.includes(dto.apoyo)) throw new BadRequestException(`Apoyo inválido: ${dto.apoyo}`);
    if (dto.presupuesto_tipo && !PRESUPUESTOS.includes(dto.presupuesto_tipo)) {
      throw new BadRequestException(`Tipo de presupuesto inválido: ${dto.presupuesto_tipo}`);
    }
    if (!RECURSOS.includes(dto.recurso)) throw new BadRequestException(`Recurso inválido: ${dto.recurso}`);
    if (dto.recurso === 'otros' && !dto.recurso_otros?.trim()) {
      throw new BadRequestException('Con recurso «otros» hay que especificar cuál.');
    }
    if (dto.monto !== null && dto.monto !== undefined && !(dto.monto > 0)) {
      // Un 0 se lee como "no cuesta nada"; si no se pactó monto, va sin monto (ADR-056).
      throw new BadRequestException('El monto va vacío cuando no se pactó, nunca en 0.');
    }
  }



}
