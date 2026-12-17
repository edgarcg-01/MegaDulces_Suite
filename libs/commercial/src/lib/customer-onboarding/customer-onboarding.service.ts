import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { createHash } from 'crypto';
import {
  ObjectStorageService,
  ScopeService,
  TenantContextService,
  TenantKnexService,
  branchKeyFilterSql,
  branchKeySql,
  claveDeRegimen,
  leerConstanciaPdf,
  normalizarClaveFiscal,
  validarRfc,
} from '@megadulces/platform-core';
import {
  CASILLAS_KEPLER,
  warehouseName,
  type BandejaAlta,
  type CatalogosAlta,
  type CodigoPostalAlta,
  type CoincidenciaKepler,
  type ConstanciaSituacionFiscal,
  type BandejaDivergencia,
  type BandejaDuplicados,
  type CasillaDivergente,
  type ClienteDivergente,
  type ValorPorSucursal,
  type ClaveDuplicada,
  type CrearSolicitudRespuesta,
  type DecidirCreditoBody,
  type DecidirDuplicadoBody,
  type DecisionDuplicado,
  type DocumentoDeSolicitud,
  type EstadoSolicitudAlta,
  type FichaKeplerCliente,
  type FijarEscrituraAltaBody,
  type GrupoDuplicado,
  type FuenteLecturaAlta,
  type LecturaConstancia,
  type LeerDocumentosBody,
  type LeerDocumentosRespuesta,
  type HallazgoAlta,
  type LigarSolicitudBody,
  type OpcionCatalogo,
  type PlanAltaKepler,
  type PosibleDuplicado,
  type RegimenFiscalOpcion,
  type ResultadoServidorAlta,
  type RevisionAlta,
  type ServidorEscrituraKepler,
  type SolicitudAlta,
  type SolicitudAltaBody,
  type SubirConstanciaBody,
  type SubirConstanciaRespuesta,
  type SucursalEscrituraAlta,
  type TableroEscrituraAlta,
  type UbicacionAlta,
  type UsoCfdiOpcion,
  type ZonaEscrituraAlta,
} from '@megadulces/contracts';
import {
  bloquea, diferenciaDeCredito, estadoInicial, pideCredito, revisarSolicitud, type ContextoRevision, type FichaKeplerLeida,
} from './alta-clientes.rules';
import {
  fuerzaDe, frena, ordenDeRevision, ordenarDuplicados, porqueDe, rfcParaComparar, senalesDe, telefonoComparable,
  type FichaCandidata, type FichaEnCaptura,
} from './duplicados';
import { estadoCorto, fichaDesdeConstancia, fichaVacia, recortesDe } from './ficha-kepler';
import {
  PISO_DE_SUCURSAL, SERVIDORES_CLIENTE, ZONA_DE_SUCURSAL, armarClienteKepler, columnasDelPlan, formaPagoPorDefecto, planConClave,
  siguienteClave, telefonoKepler, textoKepler, usoCfdiPorDefecto, type ArmadoClienteKepler,
} from './kepler-cliente.armador';
import { KeplerClienteSinkAdapter } from './kepler-cliente-sink.adapter';
import {
  RESULTADO_EN_BANDEJA, basesVivas, marcaAlta, seCompletaLigada, sucursalesPendientes, valeLaPenaReintentar,
  type DisparoEscrituraAlta,
} from './bandeja-kepler';
import { LectorDocumentoAltaService, type ArchivoParaModelo, type ResultadoLecturaAlta } from './ia/lector-documento-alta.service';
import { MAX_ARCHIVOS, leerConfigLecturaAlta } from './ia/lectura-documento.config';
import {
  correccionesDe, fusionarConConstancia, propuestaDesdeLectura, queEs, regimenDeTexto,
  type PropuestaGuardada,
} from './ia/lectura-documento';
import { prepararFoto, sharpDisponible } from '../product-sheets/ia/preparar-foto';
import { NewCustomersKeplerService } from '../new-customers-kepler/new-customers-kepler.service';
import { codigoKepler, normalizarClave, normalizarNombre, parecido, UMBRAL_PARECIDO } from '../new-customers-kepler/new-customers-kepler.engine';

/**
 * `[ALC.2]` Alta de clientes: la constancia del SAT → la solicitud → el crédito → la liga con Kepler.
 *
 * Plan: [`FASE_ALC_ALTA_DE_CLIENTES.md`](../../../../../docs/IMPLEMENTACION/FASES/FASE_ALC_ALTA_DE_CLIENTES.md).
 *
 * ── Kepler ──────────────────────────────────────────────────────────────────────────────────
 * D1-a: la ficha se captura allá —la forma la arma esta pantalla en su mismo orden— y la Suite la
 * LIGA cuando la clave aparece en el ODS. D1-b `[ALC.2.8]`: `escribirEnKepler` la escribe en las 10
 * bases con `KeplerClienteSinkAdapter`, APAGADO por default (interruptor `cliente`, conexiones,
 * GRANT y la llave `COMMERCIAL_ALTA_CLIENTES_KEPLER`). ⛔ No copia el maestro: lo lee de
 * `kepler_ods.kdud` en cada consulta.
 *
 * ── El alcance ──────────────────────────────────────────────────────────────────────────────
 * Sucursal por `ScopeService` (área `comercial`): la caja ve y da de alta en las suyas; quien
 * tiene alcance «todas» (Crédito y Cobranza, Dirección) ve todas.
 */

const AREA = 'comercial';
const RUTA = 'commercial/customer-onboarding';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BANDEJA = 300;
const MAX_PDF_BYTES = 5 * 1024 * 1024;
const CARPETA = 'alta-clientes';
const GENERICOS = new Set(['XAXX010101000', 'XEXX010101000']);
// `[ALC.7.3]` La clave del catálogo vivo es de cinco dígitos y su primero dice la zona (1 La
// Piedad, 2 Morelia, 3 Zamora). Lo demás —dos y tres dígitos, y las de ceros— es herencia que ya
// no se usa para vender: se cuenta aparte, no se esconde.
//
// `[ALC.10.4.1]` Las de crédito (C1xxx, CR1xxx) son forma vieja QUE SIGUE EN USO: 353 vendieron en los
// últimos 90 días (prod, 2026-12-15). Contarlas como herencia escondía justo las de la meta del 100 %.
const CLAVE_VIVA = /^(?:[123][0-9]{4}|CR?[123][0-9]{3})$/i;
// Nombre y RFC: si difieren, no se sabe QUIÉN es el cliente. Las demás casillas son contacto.
const CASILLAS_IDENTIDAD = new Set(['c3', 'c10']);
const TOPE_DIVERGENCIA = 500;
const ESTADOS: EstadoSolicitudAlta[] = ['credito_por_aprobar', 'lista_para_kepler', 'ligada', 'cancelada'];

interface FilaSolicitud {
  id: string; folio_num: string | number; status: EstadoSolicitudAlta; origin: 'constancia' | 'manual'; branch: string;
  person_type: 'fisica' | 'moral'; rfc: string; curp: string | null; fiscal_name: string; capital_regime: string | null;
  trade_name: string | null; tax_regime: string; fiscal_zip: string; kepler_sheet: FichaKeplerCliente;
  seller_code: string | null; group_code: string | null; zone_code: string | null;
  credit_requested: string; term_days: number; discount_pct: string; comments: string | null;
  credit_decision: 'aprobado' | 'rechazado' | null; credit_decided_by: string | null; credit_decided_by_name: string | null;
  credit_decided_role: string | null; credit_decided_at: Date | null; credit_reason: string | null;
  credit_approved: string | null; term_approved: number | null; discount_approved: string | null;
  constancia_key: string | null; constancia_issued_on: string | Date | null; customer_id: string | null;
  erp_customer_code: string | null; linked_at: Date | null; created_by: string | null; created_by_name: string | null;
  created_at: Date;
  latitude: string | null; longitude: string | null; location_source: UbicacionAlta['origen'] | null; location_accuracy_m: string | null;
  uso_cfdi: string | null; payment_form: string | null;
  kepler_code: string | null; kepler_write_started_at: Date | null; kepler_write_by_name: string | null;
  reading_id: string | null; reading_source: FuenteLecturaAlta | null; reading_docs: number | null;
  reading_type: string | null; reading_corrections: { corregidos?: string[] } | null;
  kepler_written_at: Date | null; kepler_write_result: { intentada_el?: string; servidores?: ResultadoServidorAlta[] } | null;
}

/** `[ALC.2.8]` Un intento de escritura que lleva más que esto «en curso» se da por caído (el adaptador tarda segundos). */
const INTENTO_VIGENTE_MIN = 5;

const num = (v: unknown, def = 0): number => { const n = Number(v); return Number.isFinite(n) ? n : def; };
const txt = (v: unknown): string | null => { const s = String(v ?? '').trim(); return s ? s : null; };
/**
 * `[ALC.3.5]` La ubicación que llega de la pantalla: números finitos o nada. El rango y el país los
 * revisa `revisarSolicitud` (bloquea fuera de rango; avisa fuera de México).
 */
const ubicacionDe = (u: unknown): UbicacionAlta | null => {
  if (!u || typeof u !== 'object') return null;
  const x = u as Record<string, unknown>;
  const lat = Number(x['lat']), lng = Number(x['lng']);
  if (x['lat'] == null || x['lng'] == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const origen = x['origen'] === 'gps' || x['origen'] === 'mapa' ? x['origen'] : 'direccion';
  const p = Number(x['precision_m']);
  return { lat, lng, origen, precision_m: origen === 'gps' && Number.isFinite(p) && p >= 0 ? Math.round(p * 10) / 10 : null };
};
/**
 * ⛔ Una sucursal se NOMBRA, jamás se numera (PM, 2026-10-22; Edgar otra vez el 2026-12-01:
 * «siempre se debe mostrar por nombre»). Vale también para los mensajes del SERVIDOR: salen tal
 * cual en la pantalla, y «07» no le dice a nadie que es Morelia Madero. `SC` no es una sucursal:
 * es el concentrador, y así se llama.
 */
const nombreSuc = (codigo: string): string =>
  codigo === 'SC' ? 'el concentrador' : warehouseName(codigo) || codigo;

/** Varias sucursales, por su nombre y en el orden en que se pidieron. */
const nombresSuc = (codigos: readonly string[]): string => codigos.map(nombreSuc).join(', ');

const isoFecha = (v: string | Date | null): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

export interface ActorAlta {
  userId: string | null;
  roleName: string | null;
  puedeCredito: boolean;
  puedeKepler?: boolean;
  /** `[ALC.6.2]` Captura altas: es quien puede decidir sobre un grupo de duplicados. */
  puedeAlta?: boolean;
}

@Injectable()
export class CustomerOnboardingService {
  private readonly logger = new Logger(CustomerOnboardingService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly storage: ObjectStorageService,
    private readonly nuevos: NewCustomersKeplerService,
    private readonly kepler: KeplerClienteSinkAdapter,
    private readonly lector: LectorDocumentoAltaService,
  ) {}

  // ───────────────────────────── alcance ─────────────────────────────

  /** Sucursales (código Kepler `00`…`08`) que alcanza quien consulta; `null` = todas. */
  private async sucursalesDelAlcance(query: Record<string, unknown> = {}): Promise<string[] | null> {
    return this.scope.readParam(query, 'warehouse', RUTA, AREA);
  }

  private async exigirSucursal(branch: string, query: Record<string, unknown> = {}): Promise<void> {
    if (!/^\d{2}$/.test(branch)) throw new BadRequestException('Sucursal inválida: es la clave de Kepler de dos dígitos (00…08).');
    const alcance = await this.sucursalesDelAlcance(query);
    if (alcance !== null && !alcance.includes(branch)) {
      throw new ForbiddenException(`${nombreSuc(branch)} no está en tu alcance.`);
    }
  }

  // ───────────────────────────── catálogos ─────────────────────────────

  private async regimenes(trx: Knex | Knex.Transaction): Promise<RegimenFiscalOpcion[]> {
    // El catálogo del SAT que trae el propio Kepler (`c_RegimenFiscal`), vigente hoy.
    const { rows } = await trx.raw(
      `/* alc:regimenes */
       SELECT btrim(r.c1) AS clave, btrim(r.c2) AS descripcion,
              upper(left(btrim(r.c3), 1)) = 'S' AS persona_fisica,
              upper(left(btrim(r.c4), 1)) = 'S' AS persona_moral
         FROM kepler_ods.kdfe33satrf r
        WHERE r.sucursal = '00' AND btrim(coalesce(r.c1, '')) <> ''
          AND (r.c6 IS NULL OR r.c6 < '1900-01-01' OR r.c6 > now())
        ORDER BY 1`,
    );
    return rows.map((r: RegimenFiscalOpcion) => ({ ...r, persona_fisica: !!r.persona_fisica, persona_moral: !!r.persona_moral }));
  }

  /** `[ALC.3.6]` Uso de CFDI (`c_UsoCFDI` que trae Kepler), vigente, con los regímenes que lo admiten (`c7`). */
  private async usosCfdi(trx: Knex | Knex.Transaction): Promise<UsoCfdiOpcion[]> {
    const { rows } = await trx.raw(
      `/* alc:usos-cfdi */
       SELECT btrim(u.c1) AS clave, btrim(u.c2) AS descripcion, coalesce(u.c7, '') AS regimenes
         FROM kepler_ods.kdfe33satuso u
        WHERE u.sucursal = '00' AND btrim(coalesce(u.c1, '')) <> ''
          AND (u.c6 IS NULL OR u.c6 < '1900-01-01' OR u.c6 > now())
        ORDER BY 1`,
    );
    return rows.map((r: { clave: string; descripcion: string; regimenes: string }) => ({
      clave: r.clave, descripcion: r.descripcion,
      regimenes: r.regimenes.split(',').map((x) => x.trim()).filter(Boolean),
    }));
  }

  /** `[ALC.3.6]` Forma de pago (`c_FormaPago` que trae Kepler). */
  private async formasPago(trx: Knex | Knex.Transaction): Promise<OpcionCatalogo[]> {
    const { rows } = await trx.raw(
      `/* alc:formas-pago */ SELECT btrim(c1) AS clave, btrim(c2) AS nombre FROM kepler_ods.kdfe33satfopg
        WHERE sucursal = '00' AND btrim(coalesce(c1, '')) <> '' ORDER BY 1`,
    );
    return rows.map((r: OpcionCatalogo) => ({ clave: String(r.clave), nombre: String(r.nombre) }));
  }

  /** El estado del SAT de un CP, como lo escribe Kepler; `null` si no está en el catálogo. */
  private async estadoDelCp(trx: Knex | Knex.Transaction, cpRaw: unknown): Promise<string | null> {
    const cp = String(cpRaw ?? '').trim();
    if (!/^\d{5}$/.test(cp)) return null;
    const { rows: [edo] } = await trx.raw(
      `/* alc:cp-estado */ SELECT btrim(e.c3) AS estado
         FROM kepler_ods.kdfe33satcp p
         JOIN kepler_ods.kdfe33satedo e ON e.sucursal = '00' AND btrim(e.c1) = btrim(p.c2) AND btrim(e.c2) = 'MEX'
        WHERE p.sucursal = '00' AND btrim(p.c1) = ?
        LIMIT 1`,
      [cp],
    );
    return edo?.estado ? estadoCorto(edo.estado) : null;
  }

  /**
   * `[ALC.3.4]` Lo que se sabe de un CP. Medido en prod (2026-11-06): el catálogo del SAT
   * (`kdfe33satcp` → `kdfe33satedo`) da UN estado por CP (0 ambiguos); y 21,386 de 22,558 fichas de
   * `kdud` traen CP y renglón 2, en 486 CP distintos. No hay catálogo de colonias ni de municipios
   * en el ODS: el renglón 2 sale como sugerencia (los más usados en Kepler para ese CP), no se adivina.
   */
  async codigoPostal(cpRaw: unknown): Promise<CodigoPostalAlta> {
    const cp = String(cpRaw ?? '').trim();
    if (!/^\d{5}$/.test(cp)) throw new BadRequestException('El código postal lleva 5 dígitos.');
    return this.tk.run(async (trx) => {
      const estado = await this.estadoDelCp(trx, cp);
      const { rows } = await trx.raw(
        `/* alc:cp-dir2 */ SELECT upper(btrim(replace(d.c5, E'\\r', ''))) AS texto, count(*)::int AS fichas
           FROM kepler_ods.kdud d
          WHERE btrim(d.c27) = ? AND btrim(coalesce(d.c5, '')) <> ''
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6`,
        [cp],
      );
      return {
        codigo_postal: cp,
        estado,
        sugerencias_direccion_2: rows.map((r: { texto: string; fichas: number }) => ({ texto: r.texto, fichas: Number(r.fichas) })),
      };
    });
  }

  async catalogos(branchRaw: unknown, query: Record<string, unknown> = {}): Promise<CatalogosAlta> {
    const alcance = await this.sucursalesDelAlcance(query);
    return this.tk.run(async (trx) => {
      const { rows: suc } = await trx.raw(
        `/* alc:sucursales */
         SELECT DISTINCT ON ((${branchKeySql('w')})) (${branchKeySql('w')}) AS clave, w.name AS nombre
           FROM commercial.warehouses w
          WHERE w.deleted_at IS NULL AND ${branchKeyFilterSql('w')}
          ORDER BY (${branchKeySql('w')}), w.is_default DESC, w.name`,
      );
      const sucursales: OpcionCatalogo[] = suc
        .filter((s: OpcionCatalogo) => alcance === null || alcance.includes(s.clave))
        .map((s: OpcionCatalogo) => ({ clave: String(s.clave), nombre: String(s.nombre) }));
      const pedida = txt(branchRaw);
      const branch = pedida && sucursales.some((s) => s.clave === pedida) ? pedida : sucursales[0]?.clave ?? '';
      const opciones = async (sql: string): Promise<OpcionCatalogo[]> => {
        if (!branch) return [];
        const { rows } = await trx.raw(sql, [branch]);
        return rows.map((r: OpcionCatalogo) => ({ clave: String(r.clave), nombre: String(r.nombre ?? r.clave) }));
      };
      return {
        branch,
        sucursales,
        vendedores: await opciones(`/* alc:vendedores */ SELECT btrim(c2) AS clave, btrim(c3) AS nombre FROM kepler_ods.kduv WHERE sucursal = ? AND btrim(coalesce(c2,'')) <> '' ORDER BY 2`),
        grupos: await opciones(`/* alc:grupos */ SELECT btrim(c1) AS clave, btrim(c2) AS nombre FROM kepler_ods.kduj WHERE sucursal = ? AND btrim(coalesce(c1,'')) <> '' ORDER BY 2`),
        zonas: await opciones(`/* alc:zonas */ SELECT btrim(c1) AS clave, btrim(c2) AS nombre FROM kepler_ods.kduk WHERE sucursal = ? AND btrim(coalesce(c1,'')) <> '' ORDER BY 2`),
        regimenes: await this.regimenes(trx),
        usos_cfdi: await this.usosCfdi(trx),
        formas_pago: await this.formasPago(trx),
        sugeridos: await this.sugeridos(trx, branch),
        lectura_ia: leerConfigLecturaAlta().habilitada,
      };
    });
  }

  /**
   * `[ALC.3.6]` Lo que la sucursal ya dice de la cartera: su zona y su grupo de piso (constantes
   * medidas en `kduj`/`kduv`), y por grupo el vendedor que más usan sus fichas en Kepler.
   */
  private async sugeridos(trx: Knex | Knex.Transaction, branch: string): Promise<CatalogosAlta['sugeridos']> {
    const vendedor_por_grupo: Record<string, string> = {};
    if (/^\d{2}$/.test(branch)) {
      const { rows } = await trx.raw(
        `/* alc:vendedor-por-grupo */
         SELECT DISTINCT ON (grupo) grupo, vendedor
           FROM (SELECT btrim(c13) AS grupo, btrim(c12) AS vendedor, count(*) AS n
                   FROM kepler_ods.kdud
                  WHERE sucursal = ? AND btrim(coalesce(c13, '')) <> '' AND btrim(coalesce(c12, '')) <> ''
                  GROUP BY 1, 2) x
          ORDER BY grupo, n DESC, vendedor`,
        [branch],
      );
      for (const r of rows as Array<{ grupo: string; vendedor: string }>) vendedor_por_grupo[r.grupo] = r.vendedor;
    }
    return { zona: ZONA_DE_SUCURSAL[branch] ?? null, grupo_piso: PISO_DE_SUCURSAL[branch] ?? null, vendedor_por_grupo };
  }

  // ───────────────────────────── duplicados y contexto ─────────────────────────────

  /**
   * `[ALC.6]` **Anti-duplicados: tres señales, no una.**
   *
   * Antes esto era un `if`: con RFC propio buscaba ese RFC exacto y se iba; sólo con el genérico
   * miraba el nombre. Dos huecos medidos en el maestro (2,614 clientes, 2026-12-01):
   *  - **El RFC se comparaba con `btrim`, que NO quita `\r`**: 21 fichas traen `XAXX010101000\r`
   *    —el genérico con un retorno de carro— y se comportan como RFC propio. Con los demás mal
   *    escritos son **41 claves** que podían hermanar a desconocidos. Ahora un RFC que no valida
   *    no es identidad: se declara y se buscan las otras señales.
   *  - **El teléfono no se miraba** y es la señal más limpia que hay (365 fichas lo traen; donde se
   *    repite, casi siempre es el mismo cliente).
   *
   * Y lo que NO se hace: marcar por nombre a secas. 120 nombres se repiten en 278 claves y son
   * negocios distintos —el nombre más repetido lo usan **siete** tienditas—; por eso el nombre solo es
   * fuerza `baja` y, si tiene homónimos, el aviso lo dice.
   *
   * Las tres consultas van en una: el candidato puede entrar por cualquier señal, y la pantalla
   * las recibe ordenadas por lo probable.
   */
  private async duplicados(
    trx: Knex | Knex.Transaction, rfcRaw: string, nombre: string, branch: string,
    telefonos: readonly (string | null | undefined)[] = [], codigoPostal: string | null = null,
  ): Promise<PosibleDuplicado[]> {
    const rfc = rfcParaComparar(normalizarClaveFiscal(rfcRaw));
    const nom = normalizarNombre(nombre);
    const tels = telefonos.map(telefonoComparable).filter((t): t is string => !!t);
    // La palabra MÁS LARGA del nombre como filtro grueso en SQL (el parecido fino va en el motor de
    // MCP.3.8). ⚠️ Antes era la primera de 4 letras, y en un padrón de tienditas eso es «ABARROTES»:
    // medido contra prod, barre 796 claves; la palabra rara del mismo nombre barre 4.
    const primera = nom ? [...nom.split(' ')].sort((a, b) => b.length - a.length)[0] ?? '' : '';
    if (!rfc.comparable && !tels.length && !primera) return [];

    const { rows } = await trx.raw(
      `/* alc:duplicados */
       WITH f AS (
         SELECT btrim(d.c2) AS clave,
                max(btrim(d.c3)) AS nombre,
                max(upper(regexp_replace(coalesce(d.c10, ''), '[^A-Za-z0-9]', '', 'g'))) AS rfc,
                max(btrim(coalesce(d.c27, ''))) AS codigo_postal,
                array_agg(DISTINCT regexp_replace(coalesce(d.c7, ''), '[^0-9]', '', 'g')) AS tel1,
                array_agg(DISTINCT regexp_replace(coalesce(d.c8, ''), '[^0-9]', '', 'g')) AS tel2,
                array_agg(DISTINCT regexp_replace(coalesce(d.c9, ''), '[^0-9]', '', 'g')) AS tel3,
                array_agg(DISTINCT d.sucursal ORDER BY d.sucursal) AS sucursales
           FROM kepler_ods.kdud d
          WHERE (?::text <> '' AND upper(regexp_replace(coalesce(d.c10, ''), '[^A-Za-z0-9]', '', 'g')) = ?::text)
             OR (cardinality(?::text[]) > 0 AND (
                   regexp_replace(coalesce(d.c7, ''), '[^0-9]', '', 'g') = ANY(?::text[])
                OR regexp_replace(coalesce(d.c8, ''), '[^0-9]', '', 'g') = ANY(?::text[])
                OR regexp_replace(coalesce(d.c9, ''), '[^0-9]', '', 'g') = ANY(?::text[])))
             OR (?::text <> '' AND upper(d.c3) LIKE ?::text)
          GROUP BY btrim(d.c2)
          LIMIT 2000
       )
       -- Los homónimos, en la MISMA pasada: cuántos candidatos comparten ese nombre exacto.
       -- ⚠️ Esto era un subselect correlacionado contra todo el maestro y costaba 10.8 s con 400
       -- candidatos (medido contra prod); como ventana sobre el CTE no cuesta nada.
       SELECT f.*, count(*) OVER (PARTITION BY upper(f.nombre)) AS homonimos
         FROM f ORDER BY f.clave`,
      [
        rfc.comparable ? rfc.rfc : '', rfc.comparable ? rfc.rfc : '',
        tels, tels, tels, tels,
        primera, primera ? `%${primera.toUpperCase()}%` : '',
      ],
    );

    const captura: FichaEnCaptura = { nombre, rfc: rfcRaw, telefonos, codigo_postal: codigoPostal };
    const out: PosibleDuplicado[] = [];
    for (const r of rows as Array<Record<string, unknown>>) {
      const ficha: FichaCandidata = {
        clave: String(r['clave']),
        nombre: String(r['nombre'] ?? ''),
        rfc: (r['rfc'] as string) || null,
        telefonos: [...(r['tel1'] as string[] ?? []), ...(r['tel2'] as string[] ?? []), ...(r['tel3'] as string[] ?? [])],
        codigo_postal: (r['codigo_postal'] as string) || null,
        sucursales: (r['sucursales'] as string[]) ?? [branch],
      };
      const senales = senalesDe(captura, ficha);
      if (!senales.length) continue;
      out.push({
        clave: ficha.clave,
        nombre: ficha.nombre,
        rfc: ficha.rfc,
        sucursales: [...(ficha.sucursales ?? [])],
        por: senales.includes('rfc') ? 'rfc' : senales.includes('telefono') ? 'telefono' : 'nombre',
        senales,
        fuerza: fuerzaDe(senales),
        porque: porqueDe(senales, Number(r['homonimos'] ?? 0)),
      });
    }
    return ordenarDuplicados(out).slice(0, 20);
  }

  private async contexto(trx: Knex | Knex.Transaction, b: SolicitudAltaBody): Promise<ContextoRevision> {
    const existe = async (sql: string, valor: string | null | undefined): Promise<boolean | null> => {
      if (!valor) return null;
      const { rows } = await trx.raw(sql, [b.branch, valor]);
      return rows.length > 0;
    };
    let cp_existe: boolean | null = null;
    if (/^\d{5}$/.test(String(b.codigo_postal_fiscal ?? ''))) {
      const { rows } = await trx.raw(
        `/* alc:cp */ SELECT 1 FROM kepler_ods.kdfe33satcp WHERE sucursal = '00' AND btrim(c1) = ? LIMIT 1`,
        [b.codigo_postal_fiscal],
      );
      cp_existe = rows.length > 0;
    }
    return {
      regimenes: await this.regimenes(trx),
      cp_existe,
      vendedor_existe: await existe(`/* alc:v */ SELECT 1 FROM kepler_ods.kduv WHERE sucursal = ? AND btrim(c2) = ? LIMIT 1`, b.vendedor_code),
      grupo_existe: await existe(`/* alc:g */ SELECT 1 FROM kepler_ods.kduj WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, b.grupo_code),
      zona_existe: await existe(`/* alc:z */ SELECT 1 FROM kepler_ods.kduk WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, b.zona_code),
      usos: await this.usosCfdi(trx),
      formas_pago: (await this.formasPago(trx)).map((f) => f.clave),
    };
  }

  /**
   * `[ALC.3.6]` El estado de la ficha sale del CP (catálogo del SAT), no de lo tecleado: en Kepler
   * Michoacán está escrito de 11 maneras (MICHOCAN, MCIHOACAN, MICHOACÁN…, medido). Si la persona
   * escribió otra cosa se corrige y se dice; si el CP no está en el catálogo, se respeta lo escrito.
   */
  private async conEstadoDelCp(trx: Knex | Knex.Transaction, b: SolicitudAltaBody): Promise<{ b: SolicitudAltaBody; hallazgo: HallazgoAlta | null }> {
    const cp = b.ficha.codigo_postal || b.codigo_postal_fiscal;
    const estado = await this.estadoDelCp(trx, cp);
    if (!estado || b.ficha.estado === estado) return { b, hallazgo: null };
    const hallazgo: HallazgoAlta = {
      campo: 'ficha.estado', gravedad: 'aviso',
      mensaje: b.ficha.estado
        ? `El CP ${cp} es de ${estado} (catálogo del SAT): se guarda ése y no «${b.ficha.estado}».`
        : `El estado se llenó con el del CP ${cp}: ${estado}.`,
    };
    return { b: { ...b, ficha: { ...b.ficha, estado } }, hallazgo };
  }

  /**
   * Lo que llega del navegador, a la forma que revisan las reglas. `[ALC.3.6]` La ficha queda como
   * la escribe Kepler (`textoKepler`: mayúsculas, sin acentos salvo la Ñ, sin comillas ni
   * caracteres de control; teléfonos sólo con dígitos), y el uso de CFDI y la forma de pago que no
   * se eligieron toman los de costumbre (medidos en `kdfedir`).
   */
  private normalizar(raw: SolicitudAltaBody): SolicitudAltaBody {
    if (!raw || typeof raw !== 'object') throw new BadRequestException('Falta la solicitud.');
    const ficha = { ...fichaVacia() };
    for (const k of Object.keys(CASILLAS_KEPLER) as Array<keyof FichaKeplerCliente>) {
      const v = String(raw.ficha?.[k] ?? '');
      ficha[k] = k === 'email' ? v.trim().toLowerCase()
        : k.startsWith('telefono') ? telefonoKepler(v)
          : k === 'codigo_postal' ? v.replace(/\D/g, '')
            : k === 'rfc' || k === 'curp' ? normalizarClaveFiscal(v)
              : textoKepler(v);
    }
    const rfc = normalizarClaveFiscal(raw.rfc);
    const regimen_fiscal = String(raw.regimen_fiscal ?? '').trim();
    return {
      ...raw,
      branch: String(raw.branch ?? '').trim(),
      origen: raw.origen === 'constancia' ? 'constancia' : 'manual',
      tipo_persona: raw.tipo_persona === 'moral' ? 'moral' : 'fisica',
      rfc,
      curp: normalizarClaveFiscal(raw.curp) || null,
      nombre_fiscal: String(raw.nombre_fiscal ?? '').replace(/\s+/g, ' ').trim().toUpperCase(),
      regimen_capital: txt(raw.regimen_capital)?.toUpperCase() ?? null,
      nombre_comercial: txt(raw.nombre_comercial)?.toUpperCase() ?? null,
      regimen_fiscal,
      codigo_postal_fiscal: String(raw.codigo_postal_fiscal ?? '').trim(),
      uso_cfdi: txt(raw.uso_cfdi)?.toUpperCase() ?? usoCfdiPorDefecto(rfc, regimen_fiscal),
      forma_pago: txt(raw.forma_pago) ?? formaPagoPorDefecto(pideCredito(raw)),
      ficha: { ...ficha, rfc: ficha.rfc || normalizarClaveFiscal(raw.rfc) },
      vendedor_code: txt(raw.vendedor_code), grupo_code: txt(raw.grupo_code), zona_code: txt(raw.zona_code),
      credito_solicitado: num(raw.credito_solicitado), plazo_dias: num(raw.plazo_dias), descuento_pct: num(raw.descuento_pct),
      comentarios: txt(raw.comentarios),
      constancia_key: txt(raw.constancia_key),
      lectura_id: txt(raw.lectura_id),
      customer_id: txt(raw.customer_id),
      ubicacion: ubicacionDe(raw.ubicacion),
      confirmar_duplicado: raw.confirmar_duplicado === true,
    };
  }

  // ───────────────────────────── 1. la constancia ─────────────────────────────

  async subirConstancia(body: SubirConstanciaBody, query: Record<string, unknown> = {}): Promise<SubirConstanciaRespuesta> {
    const dataUri = String(body?.pdf ?? '');
    const base64 = dataUri.replace(/^data:[^,]*,/, '');
    if (!base64) throw new BadRequestException('Falta el PDF de la constancia.');
    const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
    if (bytes.length > MAX_PDF_BYTES) throw new BadRequestException('La constancia pesa más de 5 MB: no parece la del SAT (pesa ~140 KB).');

    const lectura = await leerConstanciaPdf(bytes);
    if (!lectura.ok) {
      return { lectura, constancia_key: null, aviso_guardado: null, armado: null, regimen_sugerido: null, regimenes_vigentes: [], hallazgos: [], duplicados: [] };
    }

    let constancia_key: string | null = null, aviso_guardado: string | null = null;
    if (!this.storage.isConfigured()) aviso_guardado = 'El almacén de documentos no está configurado: la constancia se leyó pero NO se guardó.';
    else {
      try { constancia_key = (await this.storage.putPdf(`data:application/pdf;base64,${base64}`, CARPETA)).key; }
      catch (e) { aviso_guardado = `La constancia se leyó pero no se pudo guardar: ${(e as Error).message}`; }
    }

    const c = lectura.constancia;
    const armado = fichaDesdeConstancia(c);
    const alcance = await this.sucursalesDelAlcance(query);
    const branch = txt(body?.branch) ?? (alcance?.[0] ?? '');
    return this.tk.run(async (trx) => {
      const regimenes = await this.regimenes(trx);
      const vigentes = c.regimenes.filter((r) => r.vigente).map((r) => claveDeRegimen(r.descripcion, regimenes))
        .filter((r): r is RegimenFiscalOpcion => r !== null);
      // Sólo se sugiere cuando no hay nada que elegir; con dos vigentes, elige la persona.
      const regimen_sugerido = vigentes.length === 1 ? vigentes[0].clave : null;
      const preliminar: SolicitudAltaBody = {
        branch, origen: 'constancia', tipo_persona: c.tipo, rfc: c.rfc, curp: c.curp, nombre_fiscal: c.nombre_fiscal,
        regimen_capital: c.regimen_capital, nombre_comercial: c.nombre_comercial, regimen_fiscal: regimen_sugerido ?? '',
        codigo_postal_fiscal: c.domicilio.codigo_postal ?? '', ficha: armado.ficha,
      };
      const hallazgos: HallazgoAlta[] = [
        ...lectura.avisos.map((m) => ({ campo: 'constancia', gravedad: 'aviso' as const, mensaje: m })),
        ...lectura.faltantes.map((f) => ({ campo: 'constancia', gravedad: 'aviso' as const, mensaje: `La constancia no trae ${f}: captúralo a mano.` })),
        ...revisarSolicitud(preliminar, await this.contexto(trx, preliminar)).filter((h) => h.campo !== 'kepler' && h.campo !== 'regimen_fiscal'),
      ];
      return {
        lectura, constancia_key, aviso_guardado, armado, regimen_sugerido, regimenes_vigentes: vigentes.map((r) => r.clave), hallazgos,
        // La constancia del SAT no trae teléfono; el CP sí, y es la señal que acompaña al nombre.
        duplicados: await this.duplicados(trx, c.rfc, c.nombre_fiscal, branch, [], armado.ficha.codigo_postal ?? null),
      };
    });
  }

  // ───────────────────────────── 1b. fotos, capturas y constancias (ALC.4) ─────────────────────────────

  /** ¿Existe la tabla de lecturas? (base sin la migración de ALC.4: se lee igual, no se guarda). */
  private async hayTablaLecturas(trx: Knex | Knex.Transaction): Promise<boolean> {
    const { rows: [t] } = await trx.raw(`SELECT to_regclass('commercial.customer_onboarding_readings') IS NOT NULL AS hay`);
    return t?.hay === true;
  }

  /**
   * `[ALC.4]` `POST documentos` — de 1 a 4 archivos del MISMO cliente: el PDF del SAT, fotos de sus
   * hojas, la captura de Wincaja o de otro sistema, una etiqueta, una factura vieja.
   *
   * 1. Cada PDF con texto se lee con el lector de la constancia, **sin IA**: es exacto y no cuesta.
   * 2. Lo demás (fotos, capturas, PDF escaneados o que no son constancia) va a la IA en UNA llamada,
   *    si está encendida (`ALC_AI_ENABLED`, D9) y no se pasó el tope del día.
   * 3. Lo que copió la IA se revisa con código (RFC/CURP con su dígito verificador, catálogos del SAT)
   *    y la constancia oficial, si la hubo, gana.
   * 4. Se guardan los archivos y la lectura (evidencia + costo); al crear, la solicitud la liga.
   * No crea la solicitud: la persona revisa y guarda.
   */
  async leerDocumentos(body: LeerDocumentosBody, query: Record<string, unknown> = {}): Promise<LeerDocumentosRespuesta> {
    const me = this.tenantCtx.get()?.userId ?? null;
    const cfg = leerConfigLecturaAlta();
    for (const a of cfg.advertencias) this.logger.warn(`[ALC] ${a}`);
    const archivos = Array.isArray(body?.archivos) ? body.archivos : [];
    if (!archivos.length) throw new BadRequestException('Sube al menos un archivo: la constancia, una foto o una captura.');
    if (archivos.length > MAX_ARCHIVOS) throw new BadRequestException(`A lo más ${MAX_ARCHIVOS} archivos, todos del mismo cliente.`);

    const docs = archivos.map((a, i) => {
      const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(String(a?.data_uri ?? ''));
      if (!m || !m[2]) throw new BadRequestException(`El archivo ${i + 1} no llegó completo: vuelve a elegirlo.`);
      const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
      const bytes = Buffer.from(m[3], 'base64');
      if (bytes.length > MAX_PDF_BYTES * 2) throw new BadRequestException(`El archivo ${i + 1} pesa más de 10 MB: toma la foto con menos resolución.`);
      return { mime, bytes, dataUri: `data:${mime};base64,${m[3]}`, sha256: createHash('sha256').update(bytes).digest('hex') };
    });
    const noSoportados = docs.filter((d) => !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(d.mime));
    if (noSoportados.length) throw new BadRequestException(`Sólo PDF, JPG, PNG o WEBP (llegó ${noSoportados.map((d) => d.mime).join(', ')}).`);

    // 1 · Los PDF que son constancia del SAT con texto: sin IA.
    let oficial: LecturaConstancia | null = null;
    const paraIa: typeof docs = [];
    for (const d of docs) {
      if (d.mime === 'application/pdf') {
        const l = await leerConstanciaPdf(new Uint8Array(d.bytes));
        if (l.ok && !oficial) { oficial = l; continue; }
        if (l.ok) continue; // otra constancia legible: con la primera basta
      }
      paraIa.push(d);
    }

    // 2 · Lo demás, a la IA (una llamada), si se puede.
    let ia: ResultadoLecturaAlta | null = null;
    let iaNoSeIntento: { motivo: 'ia_apagada' | 'tope_diario' | 'formato_no_soportado'; detalle: string } | null = null;
    if (paraIa.length) {
      const usadasHoy = await this.tk.run(async (trx) => {
        if (!(await this.hayTablaLecturas(trx))) return 0;
        const { rows: [c] } = await trx.raw(
          `/* alc:tope-ia */ SELECT count(*)::int AS n FROM commercial.customer_onboarding_readings
            WHERE model IS NOT NULL
              AND created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City')`);
        return Number(c?.n ?? 0);
      });
      if (!cfg.habilitada) {
        iaNoSeIntento = { motivo: 'ia_apagada', detalle: 'La lectura con IA de fotos y capturas está apagada. Sube el PDF de la constancia o captura a mano.' };
      } else if (usadasHoy >= cfg.topeDiario) {
        iaNoSeIntento = { motivo: 'tope_diario', detalle: `Hoy ya se hicieron ${usadasHoy} lecturas con IA (tope ${cfg.topeDiario}). Captura a mano o súbelo mañana.` };
      } else {
        const preparados: ArchivoParaModelo[] = [];
        for (const d of paraIa) {
          if (d.mime === 'application/pdf') { preparados.push({ base64: d.bytes.toString('base64'), mediaType: 'application/pdf' }); continue; }
          if (sharpDisponible()) {
            try {
              const f = await prepararFoto(d.bytes, { recorte: 'ninguno' });
              preparados.push({ base64: f.base64, mediaType: f.mediaType });
              continue;
            } catch { /* abajo: se manda como vino si se puede */ }
          }
          if (d.bytes.length <= 5 * 1024 * 1024) preparados.push({ base64: d.bytes.toString('base64'), mediaType: d.mime as ArchivoParaModelo['mediaType'] });
          else iaNoSeIntento = { motivo: 'formato_no_soportado', detalle: 'Una foto es demasiado grande para leerla: tómala con menos resolución.' };
        }
        if (!iaNoSeIntento) ia = await this.lector.leer(preparados, cfg);
      }
    }

    // 3 · La propuesta, revisada por código.
    return this.tk.run(async (trx) => {
      const regimenes = await this.regimenes(trx);
      const usos = await this.usosCfdi(trx);
      const formas = await this.formasPago(trx);
      const propuestaIa = ia?.estado === 'leida' ? propuestaDesdeLectura(ia.lectura, { regimenes, usos, formas }) : null;
      let constancia: ConstanciaSituacionFiscal | null = oficial?.ok ? oficial.constancia : null;
      const hallazgosLectura: HallazgoAlta[] = [];
      if (oficial?.ok) {
        hallazgosLectura.push(...oficial.avisos.map((m) => ({ campo: 'constancia', gravedad: 'aviso' as const, mensaje: m })));
        hallazgosLectura.push(...oficial.faltantes.map((f) => ({ campo: 'constancia', gravedad: 'aviso' as const, mensaje: `La constancia no trae ${f}: captúralo a mano.` })));
      }
      if (constancia && propuestaIa) {
        const f = fusionarConConstancia(constancia, propuestaIa.constancia);
        constancia = f.constancia;
        hallazgosLectura.push(...f.hallazgos, ...propuestaIa.hallazgos.filter((h) => h.campo !== 'rfc' && h.campo !== 'curp' && h.campo !== 'nombre_fiscal'));
      } else if (propuestaIa) {
        constancia = propuestaIa.constancia;
        hallazgosLectura.push(...propuestaIa.hallazgos);
      }
      const intentoIa = ia !== null;
      const fuente: FuenteLecturaAlta | null = oficial?.ok && propuestaIa ? 'mixta' : oficial?.ok ? 'pdf_texto' : propuestaIa ? 'ia' : intentoIa ? 'ia' : null;
      const motivoIa = ia && ia.estado !== 'leida' ? ia.motivo : iaNoSeIntento?.detalle ?? null;
      if (constancia && motivoIa) hallazgosLectura.push({ campo: 'documento', gravedad: 'aviso', mensaje: `Las fotos no se leyeron: ${motivoIa}` });

      // 4 · La lectura (y, si trajo datos, los archivos) guardada. Lo que no se leyó no se guarda: son
      // datos personales y no hay solicitud que los necesite.
      const guardados: Array<{ key: string; sha256: string; mime: string; bytes: number }> = [];
      const vacio: LeerDocumentosRespuesta = {
        lectura: { ok: false, motivo: 'ilegible', detalle: '' }, constancia_key: null, aviso_guardado: null,
        armado: null, regimen_sugerido: null, regimenes_vigentes: [], hallazgos: [], duplicados: [], lectura_id: null,
        fuente, que_se_leyo: null, archivos: docs.length, uso_cfdi: null, forma_pago: null, comentario: null, ia_encendida: cfg.habilitada,
      };
      const guardarLectura = async (status: string, proposal: PropuestaGuardada | null, failure: string | null): Promise<string | null> => {
        if (!(await this.hayTablaLecturas(trx))) { vacio.aviso_guardado = vacio.aviso_guardado ?? 'La lectura no se guardó (falta la migración de ALC.4).'; return null; }
        const uso = ia?.uso ?? null;
        const { rows: [r] } = await trx.raw(
          `/* alc:lectura */
           INSERT INTO commercial.customer_onboarding_readings
             (tenant_id, source, status, branch, documents, document_type, model, usage, cost_usd, proposal, failure, created_by, updated_by)
           VALUES (public.current_tenant_id(), ?, ?, ?, ?::jsonb, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?, ?)
           RETURNING id`,
          [fuente ?? 'ia', status, txt(body?.branch), JSON.stringify(guardados),
            ia?.estado === 'leida' ? ia.lectura.tipo_documento : oficial?.ok ? 'constancia_sat' : null,
            uso?.modelo ?? null, uso ? JSON.stringify(uso) : null, uso?.costo_usd ?? null,
            proposal ? JSON.stringify(proposal) : null, failure, me, me] as Knex.RawBinding[],
        );
        return r?.id ? String(r.id) : null;
      };

      if (!constancia) {
        const motivo = iaNoSeIntento?.motivo ?? (ia ? 'ia_fallida' : 'no_es_constancia');
        const detalle = iaNoSeIntento?.detalle ?? (ia && ia.estado !== 'leida' ? ia.motivo : 'No se encontró una constancia del SAT en los archivos.');
        if (ia) vacio.lectura_id = await guardarLectura(ia.estado === 'leida' ? 'fallida' : ia.estado, null, detalle);
        return { ...vacio, lectura: { ok: false, motivo, detalle } };
      }

      if (!this.storage.isConfigured()) vacio.aviso_guardado = 'El almacén de documentos no está configurado: los archivos se leyeron pero NO se guardaron.';
      else {
        for (const d of docs) {
          try { guardados.push({ key: (await this.storage.putFile(d.dataUri, CARPETA)).key, sha256: d.sha256, mime: d.mime, bytes: d.bytes.length }); }
          catch (e) { vacio.aviso_guardado = `Un archivo se leyó pero no se pudo guardar: ${(e as Error).message}`; }
        }
      }
      vacio.constancia_key = guardados[0]?.key ?? null;

      const armado = fichaDesdeConstancia(constancia);
      if (propuestaIa?.email && !armado.ficha.email) armado.ficha.email = propuestaIa.email;
      if (propuestaIa?.telefono && !armado.ficha.telefono_1) armado.ficha.telefono_1 = propuestaIa.telefono.slice(0, 14);
      const vigentes = oficial?.ok
        ? oficial.constancia.regimenes.filter((r) => r.vigente).map((r) => regimenDeTexto(r.descripcion, regimenes)?.clave).filter((x): x is string => !!x)
        : propuestaIa?.regimenes_vigentes ?? [];
      const unicos = [...new Set(vigentes)];
      const regimen_sugerido = unicos.length === 1 ? unicos[0] : null;
      const que_se_leyo = ia?.estado === 'leida' ? queEs(ia.lectura.tipo_documento) : 'una constancia del SAT';

      const proposal: PropuestaGuardada = {
        tipo_persona: constancia.tipo, rfc: constancia.rfc, curp: constancia.curp ?? '', nombre_fiscal: constancia.nombre_fiscal,
        regimen_fiscal: regimen_sugerido ?? '', codigo_postal_fiscal: constancia.domicilio.codigo_postal ?? '',
        uso_cfdi: propuestaIa?.uso_cfdi ?? '', forma_pago: propuestaIa?.forma_pago ?? '', ficha: { ...armado.ficha },
        rfc_oficial: oficial?.ok ? oficial.constancia.rfc : null, emitida_el: constancia.emitida_el, que_se_leyo,
        lectura_oficial: oficial?.ok ? oficial : null,
      };
      const lectura_id = await guardarLectura('leida', proposal, motivoIa);

      const branch = txt(body?.branch) ?? ((await this.sucursalesDelAlcance(query))?.[0] ?? '');
      const preliminar: SolicitudAltaBody = {
        branch, origen: 'constancia', tipo_persona: constancia.tipo, rfc: constancia.rfc, curp: constancia.curp, nombre_fiscal: constancia.nombre_fiscal,
        regimen_capital: constancia.regimen_capital, nombre_comercial: constancia.nombre_comercial, regimen_fiscal: regimen_sugerido ?? '',
        codigo_postal_fiscal: constancia.domicilio.codigo_postal ?? '', ficha: armado.ficha,
        uso_cfdi: propuestaIa?.uso_cfdi ?? null, forma_pago: propuestaIa?.forma_pago ?? null,
      };
      // Lo que ya dijo la lectura de una casilla no se repite con el mensaje genérico de la regla.
      const yaDichas = new Set(hallazgosLectura.map((h) => h.campo));
      const hallazgos: HallazgoAlta[] = [
        ...hallazgosLectura,
        ...revisarSolicitud(preliminar, await this.contexto(trx, preliminar))
          .filter((h) => h.campo !== 'kepler' && h.campo !== 'regimen_fiscal' && !yaDichas.has(h.campo)),
      ];
      return {
        ...vacio,
        lectura: { ok: true, constancia, faltantes: propuestaIa?.faltantes ?? [], avisos: [] },
        armado, regimen_sugerido, regimenes_vigentes: unicos, hallazgos, lectura_id, que_se_leyo,
        uso_cfdi: propuestaIa?.uso_cfdi ?? null, forma_pago: propuestaIa?.forma_pago ?? null, comentario: propuestaIa?.comentario ?? null,
        duplicados: await this.duplicados(trx, constancia.rfc, constancia.nombre_fiscal, branch, [], armado.ficha.codigo_postal ?? null),
      };
    });
  }

  /** `[ALC.4]` La lectura que liga una solicitud: debe existir, estar leída y no haberse usado. */
  private async lecturaParaCrear(id: string): Promise<{ id: string; source: FuenteLecturaAlta; documentos: string[]; proposal: PropuestaGuardada }> {
    if (!UUID_RE.test(id)) throw new BadRequestException('lectura_id inválido.');
    return this.tk.run(async (trx) => {
      if (!(await this.hayTablaLecturas(trx))) throw new BadRequestException('Las lecturas de documentos aún no están disponibles: captura a mano.');
      const { rows: [r] } = await trx.raw(
        `/* alc:lectura-para-crear */ SELECT id, source, status, documents, proposal,
                (SELECT count(*) FROM commercial.customer_onboarding_requests q WHERE q.reading_id = rd.id)::int AS usada
           FROM commercial.customer_onboarding_readings rd WHERE rd.id = ?`, [id]);
      if (!r) throw new BadRequestException('No se encontró la lectura de los documentos: vuelve a subirlos.');
      if (r.status !== 'leida' || !r.proposal) throw new BadRequestException('Esa lectura no trajo datos: vuelve a subir los documentos o captura a mano.');
      if (r.usada > 0) throw new ConflictException('Esa lectura ya se usó en otra solicitud: vuelve a subir los documentos.');
      const documentos = Array.isArray(r.documents) ? (r.documents as Array<{ key?: unknown }>).map((d) => String(d?.key ?? '')).filter(Boolean) : [];
      return { id: String(r.id), source: r.source as FuenteLecturaAlta, documentos, proposal: r.proposal as PropuestaGuardada };
    });
  }

  /** `[ALC.4]` `GET :id/documentos` — ligas de 10 min a los archivos de los que salió la solicitud. */
  async documentos(id: string, query: Record<string, unknown> = {}): Promise<DocumentoDeSolicitud[]> {
    const s = await this.una(id, query);
    const llaves: Array<{ key: string; mime: string }> = await this.tk.run(async (trx) => {
      if (!(await this.hayTablaLecturas(trx))) return [];
      const { rows } = await trx.raw(
        `/* alc:documentos */ SELECT rd.documents FROM commercial.customer_onboarding_requests r
           JOIN commercial.customer_onboarding_readings rd ON rd.id = r.reading_id WHERE r.id = ?`, [id]);
      return Array.isArray(rows[0]?.documents) ? rows[0].documents : [];
    });
    if (!llaves.length && s.constancia_key) llaves.push({ key: s.constancia_key, mime: 'application/pdf' });
    if (!llaves.length) throw new NotFoundException('Esta solicitud se capturó sin documentos.');
    return Promise.all(llaves.map(async (d) => ({
      url: await this.storage.signedUrl(d.key, 600),
      tipo: d.mime === 'application/pdf' ? 'pdf' as const : 'imagen' as const,
    })));
  }

  // ───────────────────────────── 2. revisar y crear ─────────────────────────────

  async revisar(raw: SolicitudAltaBody, query: Record<string, unknown> = {}): Promise<RevisionAlta> {
    const b0 = this.normalizar(raw);
    if (b0.branch) await this.exigirSucursal(b0.branch, query);
    return this.tk.run(async (trx) => {
      const { b, hallazgo } = await this.conEstadoDelCp(trx, b0);
      return {
        hallazgos: [...(hallazgo ? [hallazgo] : []), ...revisarSolicitud(b, await this.contexto(trx, b))],
        duplicados: await this.duplicados(trx, b.rfc, b.nombre_fiscal, b.branch, [b.ficha?.telefono_1, b.ficha?.telefono_2, b.ficha?.telefono_3], b.ficha?.codigo_postal ?? null),
        recortes: recortesDe(b.ficha),
      };
    });
  }

  async crear(raw: SolicitudAltaBody, query: Record<string, unknown> = {}): Promise<CrearSolicitudRespuesta> {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión: una solicitud de alta la firma alguien.');
    const b0 = this.normalizar(raw);
    await this.exigirSucursal(b0.branch, query);
    if (b0.customer_id && !UUID_RE.test(b0.customer_id)) throw new BadRequestException('customer_id inválido.');
    let b = b0;
    // `[ALC.4]` Con lectura de documentos, lo que vale es lo que guardó el servidor al leer: los archivos,
    // el origen (lo decide el servidor, no el navegador) y, si hubo constancia oficial, su RFC.
    const lecturaDoc = b.lectura_id ? await this.lecturaParaCrear(b.lectura_id) : null;
    if (lecturaDoc) {
      b = { ...b, constancia_key: lecturaDoc.documentos[0] ?? null, origen: lecturaDoc.source === 'ia' ? 'documento' : 'constancia' };
      const oficial = lecturaDoc.proposal.rfc_oficial;
      if (oficial && oficial !== b.rfc) throw new BadRequestException(`El RFC capturado (${b.rfc}) no es el de la constancia (${oficial}).`);
    }
    if (b.constancia_key && !b.constancia_key.startsWith(`${CARPETA}/`)) throw new BadRequestException('La constancia no es de este módulo.');

    // La lectura que se guarda es la del PDF guardado, no la que mandó el navegador.
    let lectura: unknown = lecturaDoc?.proposal.lectura_oficial ?? null;
    let emitida: string | null = lecturaDoc?.proposal.emitida_el ?? null;
    if (!lecturaDoc && b.constancia_key && this.storage.isConfigured()) {
      const uri = await this.storage.getDataUri(b.constancia_key).catch(() => null);
      if (!uri) throw new BadRequestException('No se encontró la constancia guardada: vuelve a subirla.');
      const l = await leerConstanciaPdf(new Uint8Array(Buffer.from(uri.replace(/^data:[^,]*,/, ''), 'base64')));
      if (l.ok) {
        lectura = l;
        emitida = l.constancia.emitida_el;
        if (l.constancia.rfc !== b.rfc) throw new BadRequestException(`El RFC capturado (${b.rfc}) no es el de la constancia (${l.constancia.rfc}).`);
      }
    }

    return this.tk.run(async (trx) => {
      const est = await this.conEstadoDelCp(trx, b);
      b = est.b;
      const hallazgos = [...(est.hallazgo ? [est.hallazgo] : []), ...revisarSolicitud(b, await this.contexto(trx, b))];
      const duplicados = await this.duplicados(trx, b.rfc, b.nombre_fiscal, b.branch, [b.ficha?.telefono_1, b.ficha?.telefono_2, b.ficha?.telefono_3], b.ficha?.codigo_postal ?? null);
      const revision: RevisionAlta = { hallazgos, duplicados, recortes: recortesDe(b.ficha) };
      if (bloquea(hallazgos)) {
        throw new BadRequestException({ message: 'La solicitud tiene datos que no se pueden guardar así.', revision });
      }
      // `[ALC.6]` Frena lo probable (RFC repetido, o teléfono repetido): el motivo va en el
      // mensaje, porque «ya existe» sin decir en qué se parece no deja decidir a nadie.
      const probables = duplicados.filter((d) => frena([d]));
      if (probables.length && !b.confirmar_duplicado) {
        throw new ConflictException({
          message: `Ya hay en Kepler ${probables.length === 1 ? 'un cliente que se parece' : `${probables.length} clientes que se parecen`}: ${probables.map((d) => `${d.clave} ${d.nombre} (${d.porque})`).join(' · ')}. Si de verdad es otra ficha, confírmalo.`,
          revision,
        });
      }
      if (b.customer_id) {
        const { rows } = await trx.raw(
          `/* alc:cliente */ SELECT id FROM commercial.customers WHERE id = ? AND deleted_at IS NULL AND erp_customer_code IS NULL`,
          [b.customer_id],
        );
        if (!rows.length) throw new BadRequestException('El cliente de la Suite no existe o ya está ligado a Kepler.');
      }
      try {
        // Columna, valor y tipo en UNA lista: las marcas y los valores salen de ella y no pueden
        // descuadrarse (`[ALC.3.5.1]`: un INSERT con 30 `?` para 29 valores llegó a prod).
        const columnas: Array<[string, unknown, string?]> = [
          ['status', estadoInicial(b)], ['origin', b.origen], ['branch', b.branch], ['person_type', b.tipo_persona],
          ['rfc', b.rfc], ['curp', b.tipo_persona === 'fisica' ? b.curp : null], ['fiscal_name', b.nombre_fiscal],
          ['capital_regime', b.regimen_capital], ['trade_name', b.nombre_comercial], ['tax_regime', b.regimen_fiscal],
          ['fiscal_zip', b.codigo_postal_fiscal], ['uso_cfdi', b.uso_cfdi], ['payment_form', b.forma_pago],
          ['kepler_sheet', JSON.stringify(b.ficha), 'jsonb'], ['seller_code', b.vendedor_code], ['group_code', b.grupo_code],
          ['zone_code', b.zona_code], ['credit_requested', b.credito_solicitado], ['term_days', b.plazo_dias],
          ['discount_pct', b.descuento_pct], ['comments', b.comentarios], ['constancia_key', b.constancia_key],
          ['constancia_reading', lectura ? JSON.stringify(lectura) : null, 'jsonb'], ['constancia_issued_on', emitida, 'date'],
          ['customer_id', b.customer_id], ['latitude', b.ubicacion?.lat], ['longitude', b.ubicacion?.lng],
          ['location_source', b.ubicacion?.origen], ['location_accuracy_m', b.ubicacion?.precision_m],
          ...(lecturaDoc ? [['reading_id', lecturaDoc.id] as [string, unknown]] : []),
          ['created_by', me], ['updated_by', me],
        ];
        const { rows } = await trx.raw(
          `/* alc:crear */
           INSERT INTO commercial.customer_onboarding_requests (tenant_id, ${columnas.map(([c]) => c).join(', ')})
           VALUES (public.current_tenant_id(), ${columnas.map(([, , t]) => (t ? `?::${t}` : '?')).join(', ')})
           RETURNING id`,
          columnas.map(([, v]) => (v === undefined ? null : v)) as Knex.RawBinding[],
        );
        if (lecturaDoc) {
          // La medición: qué cambió la persona respecto de lo que leyó la máquina.
          const correcciones = correccionesDe(lecturaDoc.proposal, b);
          await trx.raw(
            `/* alc:correcciones */ UPDATE commercial.customer_onboarding_readings
                SET corrections = ?::jsonb, updated_at = now(), updated_by = ? WHERE id = ?`,
            [JSON.stringify(correcciones), me, lecturaDoc.id]);
        }
        this.logger.log(`[ALC] solicitud ${rows[0].id} (${b.rfc}, ${nombreSuc(b.branch)}) creada por ${me}`);
        return { solicitud: await this.leerUna(trx, rows[0].id), revision };
      } catch (e) {
        if ((e as { constraint?: string })?.constraint === 'ux_customer_onboarding_requests_reading') {
          throw new ConflictException('Esa lectura ya se usó en otra solicitud: vuelve a subir los documentos.');
        }
        if ((e as { code?: string })?.code === '23505') {
          throw new ConflictException('Ese RFC ya tiene una solicitud de alta abierta: búscala en la bandeja.');
        }
        throw e;
      }
    });
  }

  // ───────────────────────────── 3. la bandeja ─────────────────────────────

  async bandeja(query: Record<string, unknown> = {}, actor: ActorAlta): Promise<BandejaAlta> {
    const alcance = await this.sucursalesDelAlcance(query);
    const vacio = Object.fromEntries(ESTADOS.map((e) => [e, 0])) as Record<EstadoSolicitudAlta, number>;
    if (alcance !== null && !alcance.length) {
      return { alcance: 'ninguno', solicitudes: [], conteo: vacio, truncada: false, puede_aprobar_credito: actor.puedeCredito, kepler_as_of: null };
    }
    const estado = ESTADOS.includes(query['estado'] as EstadoSolicitudAlta) ? (query['estado'] as EstadoSolicitudAlta) : null;
    return this.tk.run(async (trx) => {
      const filtroSuc = alcance === null ? '' : 'AND r.branch = ANY(?)';
      const params: Knex.RawBinding[] = alcance === null ? [] : [alcance];
      const { rows: cuenta } = await trx.raw(
        `/* alc:conteo */ SELECT r.status, count(*)::int AS n FROM commercial.customer_onboarding_requests r
          WHERE r.deleted_at IS NULL ${filtroSuc} GROUP BY 1`,
        params,
      );
      const conteo = { ...vacio };
      for (const c of cuenta) conteo[c.status as EstadoSolicitudAlta] = c.n;
      const { rows } = await trx.raw(
        `${this.selectSolicitud()}
          WHERE r.deleted_at IS NULL ${filtroSuc} ${estado ? 'AND r.status = ?' : ''}
          ORDER BY CASE r.status WHEN 'credito_por_aprobar' THEN 0 WHEN 'lista_para_kepler' THEN 1 ELSE 2 END, r.created_at DESC
          LIMIT ${MAX_BANDEJA + 1}`,
        estado ? [...params, estado] : params,
      );
      const solicitudes = await this.conCoincidencias(trx, rows.slice(0, MAX_BANDEJA).map((f: FilaSolicitud) => this.aSolicitud(f)));
      // El último cambio del maestro de clientes que llegó al ODS (lo escribe la ingesta en cada push;
      // la tabla la crea la migración 20260811120000, existe en toda base).
      const { rows: sync } = await trx.raw(
        `/* alc:frescura */ SELECT last_push_at FROM kepler_ods._sync_status WHERE table_name = 'kdud'`,
      );
      return {
        alcance: alcance === null ? 'todos' : 'propios',
        solicitudes,
        conteo,
        truncada: rows.length > MAX_BANDEJA,
        puede_aprobar_credito: actor.puedeCredito,
        kepler_as_of: sync[0]?.last_push_at ? new Date(sync[0].last_push_at).toISOString() : null,
      };
    });
  }

  /** «Lista para Kepler» con RFC propio: ¿ya hay ficha en Kepler (su sucursal) con ese RFC? */
  private async conCoincidencias(trx: Knex.Transaction, solicitudes: SolicitudAlta[]): Promise<SolicitudAlta[]> {
    const buscar = solicitudes.filter((s) => s.estado === 'lista_para_kepler' && !GENERICOS.has(s.rfc));
    if (!buscar.length) return solicitudes;
    const { rows } = await trx.raw(
      `/* alc:coincidencias */
       SELECT d.sucursal, btrim(d.c2) AS clave, btrim(d.c3) AS nombre, upper(btrim(d.c10)) AS rfc
         FROM kepler_ods.kdud d
        WHERE upper(btrim(d.c10)) = ANY(?)`,
      [[...new Set(buscar.map((s) => s.rfc))]],
    );
    return solicitudes.map((s) => {
      if (!buscar.includes(s)) return s;
      const deEsta = rows.filter((r: { sucursal: string; rfc: string }) => r.rfc === s.rfc && r.sucursal === s.branch);
      return {
        ...s,
        coincidencias_kepler: deEsta.map((r: { clave: string; nombre: string; rfc: string }): CoincidenciaKepler => ({
          clave: r.clave, nombre: r.nombre, rfc: r.rfc,
          sucursales: [...new Set(rows.filter((x: { clave: string; sucursal: string }) => x.clave === r.clave).map((x: { sucursal: string }) => x.sucursal))].sort() as string[],
          coincide_rfc: true,
        })),
      };
    });
  }

  private selectSolicitud(): string {
    return `/* alc:solicitud */
      SELECT r.*, uc.nombre AS created_by_name, ud.nombre AS credit_decided_by_name, uk.nombre AS kepler_write_by_name,
             rd.source AS reading_source, jsonb_array_length(rd.documents) AS reading_docs,
             rd.document_type AS reading_type, rd.corrections AS reading_corrections
        FROM commercial.customer_onboarding_requests r
        LEFT JOIN public.users uc ON uc.id = r.created_by
        LEFT JOIN public.users ud ON ud.id = r.credit_decided_by
        LEFT JOIN public.users uk ON uk.id = r.kepler_write_by
        LEFT JOIN commercial.customer_onboarding_readings rd ON rd.id = r.reading_id`;
  }

  private async leerUna(trx: Knex.Transaction, id: string, bloquear = false): Promise<SolicitudAlta> {
    const { rows } = await trx.raw(`${this.selectSolicitud()} WHERE r.id = ? AND r.deleted_at IS NULL ${bloquear ? 'FOR UPDATE OF r' : ''}`, [id]);
    if (!rows.length) throw new NotFoundException('No existe esa solicitud de alta.');
    return this.aSolicitud(rows[0]);
  }

  private aSolicitud(f: FilaSolicitud): SolicitudAlta {
    return {
      id: String(f.id),
      folio: `ALC-${String(f.folio_num).padStart(5, '0')}`,
      estado: f.status, origen: f.origin, branch: f.branch, tipo_persona: f.person_type,
      rfc: f.rfc, curp: f.curp, nombre_fiscal: f.fiscal_name, regimen_capital: f.capital_regime, nombre_comercial: f.trade_name,
      regimen_fiscal: f.tax_regime, codigo_postal_fiscal: f.fiscal_zip,
      uso_cfdi: f.uso_cfdi ?? null, forma_pago: f.payment_form ?? null,
      ficha: { ...fichaVacia(), ...(f.kepler_sheet ?? {}) },
      vendedor_code: f.seller_code, grupo_code: f.group_code, zona_code: f.zone_code,
      credito_solicitado: num(f.credit_requested), plazo_dias: num(f.term_days), descuento_pct: num(f.discount_pct),
      comentarios: f.comments,
      credito: f.credit_decision ? {
        decision: f.credit_decision, por: String(f.credit_decided_by), por_nombre: f.credit_decided_by_name,
        el: f.credit_decided_at ? new Date(f.credit_decided_at).toISOString() : '', motivo: f.credit_reason ?? '',
        credito_aprobado: num(f.credit_approved), plazo_aprobado: num(f.term_approved), descuento_aprobado: num(f.discount_approved),
      } : null,
      constancia_key: f.constancia_key, constancia_emitida_el: isoFecha(f.constancia_issued_on),
      customer_id: f.customer_id, erp_customer_code: f.erp_customer_code,
      ubicacion: f.latitude != null && f.longitude != null && f.location_source
        ? { lat: num(f.latitude), lng: num(f.longitude), origen: f.location_source, precision_m: f.location_accuracy_m == null ? null : num(f.location_accuracy_m) }
        : null,
      ligada_el: f.linked_at ? new Date(f.linked_at).toISOString() : null,
      creada_por: f.created_by, creada_por_nombre: f.created_by_name,
      creada_el: new Date(f.created_at).toISOString(),
      coincidencias_kepler: [],
      credito_decidido_por_quien_la_creo: !!f.credit_decided_by && f.credit_decided_by === f.created_by,
      kepler: f.kepler_code
        ? {
          clave: f.kepler_code,
          escrita_el: f.kepler_written_at ? new Date(f.kepler_written_at).toISOString() : null,
          intentada_el: f.kepler_write_result?.intentada_el ?? null,
          intentada_por_nombre: f.kepler_write_by_name ?? null,
          servidores: f.kepler_write_result?.servidores ?? [],
        }
        : null,
      lectura_documento: f.reading_source
        ? {
          fuente: f.reading_source,
          archivos: Number(f.reading_docs ?? 0),
          que_se_leyo: f.reading_type && f.reading_type !== 'constancia_sat'
            ? queEs(f.reading_type as Parameters<typeof queEs>[0]) : 'una constancia del SAT',
          correcciones: (f.reading_corrections?.corregidos ?? []).filter((x): x is string => typeof x === 'string'),
        }
        : null,
    };
  }

  async una(id: string, query: Record<string, unknown> = {}): Promise<SolicitudAlta> {
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    const s = await this.tk.run((trx) => this.leerUna(trx, id));
    await this.exigirSucursal(s.branch, query);
    return s;
  }

  /** Liga temporal (10 min) para ver la constancia guardada. */
  async urlConstancia(id: string, query: Record<string, unknown> = {}): Promise<{ url: string }> {
    const s = await this.una(id, query);
    if (!s.constancia_key) throw new NotFoundException('Esta solicitud se capturó sin constancia.');
    return { url: await this.storage.signedUrl(s.constancia_key, 600) };
  }

  // ───────────────────────────── 4. crédito ─────────────────────────────

  async decidirCredito(id: string, body: DecidirCreditoBody, actor: ActorAlta, query: Record<string, unknown> = {}): Promise<SolicitudAlta> {
    if (!actor.userId) throw new UnauthorizedException('Sin usuario en la sesión: el crédito lo firma alguien.');
    if (!actor.puedeCredito) throw new ForbiddenException('Decidir crédito es de Crédito y Cobranza (o, en su ausencia, Gerencia Administrativa y Financiera o Dirección General).');
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    const decision = body?.decision;
    if (decision !== 'aprobado' && decision !== 'rechazado') throw new BadRequestException('La decisión es «aprobado» o «rechazado».');
    const motivo = txt(body?.motivo);
    if (!motivo || motivo.length < 5) throw new BadRequestException('Escribe el motivo de la decisión (queda en el registro).');

    return this.tk.run(async (trx) => {
      const s = await this.leerUna(trx, id, true);
      await this.exigirSucursal(s.branch, query);
      if (s.estado !== 'credito_por_aprobar') throw new ConflictException(`La solicitud ${s.folio} no espera crédito (está «${s.estado}»).`);
      const aprobado = decision === 'aprobado';
      const credito = aprobado ? num(body.credito_aprobado, s.credito_solicitado) : 0;
      const plazo = aprobado ? num(body.plazo_aprobado, s.plazo_dias) : 0;
      const desc = aprobado ? num(body.descuento_aprobado, s.descuento_pct) : 0;
      if (credito < 0 || plazo < 0 || !Number.isInteger(plazo) || desc < 0 || desc > 100) {
        throw new BadRequestException('Crédito y plazo no negativos (plazo en días enteros) y descuento de 0 a 100 %.');
      }
      await trx.raw(
        `/* alc:credito */
         UPDATE commercial.customer_onboarding_requests
            SET status = 'lista_para_kepler', credit_decision = ?, credit_decided_by = ?, credit_decided_role = ?,
                credit_decided_at = now(), credit_reason = ?, credit_approved = ?, term_approved = ?, discount_approved = ?,
                updated_at = now(), updated_by = ?
          WHERE id = ? AND status = 'credito_por_aprobar'`,
        [decision, actor.userId, actor.roleName, motivo, credito, plazo, desc, actor.userId, id],
      );
      this.logger.log(`[ALC] crédito de ${s.folio}: ${decision} por ${actor.userId} (${actor.roleName})`);
      return this.leerUna(trx, id);
    });
  }

  // ───────────────────────────── 5. ligar con Kepler ─────────────────────────────

  async ligar(id: string, body: LigarSolicitudBody, query: Record<string, unknown> = {}): Promise<SolicitudAlta> {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión: ligar lo firma alguien.');
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');

    // El cliente `V-` del vendedor se liga con la regla de MCP.3.8 (misma fila, datos de Kepler).
    const previa = await this.una(id, query);
    if (previa.estado !== 'lista_para_kepler') throw new ConflictException(`La solicitud ${previa.folio} no está lista para ligar (está «${previa.estado}»).`);
    // `[ALC.2.8]` Si la Suite ya la escribió en Kepler, la clave es ésa (no se teclea).
    const clave = normalizarClave(body?.erp_customer_code) || (previa.kepler?.escrita_el ? previa.kepler.clave : '');
    if (!clave) throw new BadRequestException('Escribe la clave que le dio Kepler.');
    if (previa.kepler?.escrita_el && clave !== previa.kepler.clave) {
      throw new ConflictException(`La Suite ya la dio de alta en Kepler con la clave ${previa.kepler.clave}: se liga con ésa.`);
    }

    // Tres casos, decididos con lo que hay en Kepler y en la Suite (sin escribir nada todavía):
    //  A. la clave ya tiene ficha en la Suite (ancla de VK.4) → se completa lo fiscal de ésa;
    //  B. la solicitud completa un `V-` del vendedor → la liga es la de MCP.3.8 (misma fila);
    //  C. no hay ficha en la Suite → se crea `K<sucursal>-<clave>`, como el ancla de VK.4.
    const plan = await this.tk.run(async (trx) => {
      const s = await this.leerUna(trx, id);
      const { rows: k } = await trx.raw(
        `/* alc:kepler */
         SELECT btrim(d.c3) AS nombre, upper(btrim(d.c10)) AS rfc, d.c15 AS limite, d.c16 AS plazo, d.c17 AS descuento
           FROM kepler_ods.kdud d WHERE d.sucursal = ? AND btrim(d.c2) = ? LIMIT 1`,
        [s.branch, clave],
      );
      const kepler = k[0] as FichaKeplerLeida | undefined;
      if (!kepler) {
        throw new NotFoundException(`Kepler (${nombreSuc(s.branch)}) todavía no tiene la clave ${clave}. Si la acabas de capturar, espera a que llegue al ODS y vuelve a intentar.`);
      }
      if (!GENERICOS.has(s.rfc) && kepler.rfc !== s.rfc) {
        throw new ConflictException(`La clave ${clave} en Kepler tiene otro RFC (${kepler.rfc || 'vacío'}), no ${s.rfc}. Revisa la clave o corrige el RFC en Kepler.`);
      }
      const { rows: ancla } = await trx.raw(
        `/* alc:ancla */ SELECT id FROM commercial.customers WHERE erp_source_branch = ? AND erp_customer_code = ? AND deleted_at IS NULL LIMIT 1`,
        [s.branch, clave],
      );
      const anclaId = ancla[0] ? String(ancla[0].id) : null;
      if (anclaId && s.customer_id && s.customer_id !== anclaId) {
        throw new ConflictException(`La clave ${clave} ya está ligada a otra ficha de la Suite. Fusionar dos fichas no se hace aquí.`);
      }
      return { kepler, caso: anclaId ? ('A' as const) : s.customer_id ? ('B' as const) : ('C' as const), anclaId, clienteV: s.customer_id };
    });

    // B: la liga de MCP.3.8 corre en su propia transacción; si falla, aquí no se escribió nada.
    if (plan.caso === 'B' && plan.clienteV) await this.nuevos.link(plan.clienteV, clave, query);

    return this.tk.run(async (trx) => {
      const s = await this.leerUna(trx, id, true);
      if (s.estado !== 'lista_para_kepler') throw new ConflictException('Alguien más acaba de cambiar esta solicitud. Recarga la bandeja.');
      let customerId: string | null = plan.caso === 'A' ? plan.anclaId : s.customer_id;
      if (plan.caso === 'C') {
        const { rows: nuevo } = await trx.raw(
          `/* alc:nuevo-cliente */
           INSERT INTO commercial.customers
             (tenant_id, code, name, legal_name, rfc, credit_limit, payment_terms_days, erp_source_branch, erp_customer_code,
              default_price_list_id, active, created_by, updated_by)
           SELECT public.current_tenant_id(), ?, left(?, 200), left(?, 200), ?, COALESCE(?::numeric, 0), COALESCE(?::numeric, 0)::int, ?, ?,
                  (SELECT pl.id FROM commercial.price_lists pl WHERE pl.is_default AND pl.active AND pl.deleted_at IS NULL LIMIT 1),
                  true, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM commercial.customers x WHERE x.code = ? AND x.deleted_at IS NULL)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            codigoKepler(s.branch, clave), plan.kepler.nombre || s.nombre_fiscal, s.nombre_fiscal, s.rfc,
            plan.kepler.limite, plan.kepler.plazo, s.branch, clave, me, me, codigoKepler(s.branch, clave),
          ],
        );
        if (!nuevo[0]) throw new ConflictException(`Ya existe un cliente de la Suite con el código ${codigoKepler(s.branch, clave)} o con esa clave de Kepler: recarga y vuelve a intentar.`);
        customerId = String(nuevo[0].id);
      }
      if (!customerId) throw new ConflictException('La solicitud se quedó sin ficha de la Suite a la cual ligarse. Recarga y vuelve a intentar.');
      await this.completarFiscales(trx, customerId, s, me);
      const nota = diferenciaDeCredito(s, plan.kepler);
      await trx.raw(
        `/* alc:ligada */
         UPDATE commercial.customer_onboarding_requests
            SET status = 'ligada', erp_customer_code = ?, customer_id = ?, linked_at = now(), linked_by = ?,
                comments = CASE WHEN ?::text IS NULL THEN comments ELSE concat_ws(E'\\n', comments, ?::text) END,
                updated_at = now(), updated_by = ?
          WHERE id = ? AND status = 'lista_para_kepler'`,
        [clave, customerId, me, nota, nota, me, id],
      );
      this.logger.log(`[ALC] ${s.folio} ligada a Kepler ${s.branch}/${clave} (caso ${plan.caso}) por ${me}`);
      return this.leerUna(trx, id);
    });
  }

  /** Lo fiscal de la solicitud a la ficha de la Suite (lo que el CFDI 4.0 necesita del receptor). */
  private async completarFiscales(trx: Knex.Transaction, customerId: string, s: SolicitudAlta, me: string): Promise<void> {
    await trx.raw(
      `/* alc:fiscales */
       UPDATE commercial.customers
          SET rfc = CASE WHEN ? THEN rfc ELSE ? END,
              legal_name = left(?, 200),
              regimen_fiscal = ?,
              billing_address = COALESCE(billing_address, '{}'::jsonb) || jsonb_build_object('zip', ?::text, 'source', 'alta-clientes'),
              -- [ALC.3.5] La ubicación sólo llena un hueco: si el cliente ya tenía punto (p. ej. el V-… del
              -- vendedor), no se pisa. Las dos coordenadas se deciden con el valor VIEJO de latitude.
              latitude = CASE WHEN latitude IS NULL AND ?::numeric IS NOT NULL THEN ?::numeric ELSE latitude END,
              longitude = CASE WHEN latitude IS NULL AND ?::numeric IS NOT NULL THEN ?::numeric ELSE longitude END,
              updated_at = now(), updated_by = ?
        WHERE id = ? AND deleted_at IS NULL`,
      [GENERICOS.has(s.rfc), s.rfc, s.nombre_fiscal, s.regimen_fiscal, s.codigo_postal_fiscal,
        s.ubicacion?.lat ?? null, s.ubicacion?.lat ?? null, s.ubicacion?.lng ?? null, s.ubicacion?.lng ?? null, me, customerId],
    );
  }

  // ───────────────────────────── 5b. escribir en Kepler (D1-b) ─────────────────────────────

  /** La solicitud en el idioma de Kepler, con los catálogos del SAT y el estado del CP leídos del ODS. */
  private async armarParaKepler(trx: Knex | Knex.Transaction, s: SolicitudAlta): Promise<ArmadoClienteKepler> {
    return armarClienteKepler({
      solicitud: s,
      estadoDelCp: await this.estadoDelCp(trx, s.ficha.codigo_postal || s.codigo_postal_fiscal),
      usos: await this.usosCfdi(trx),
      formasPago: (await this.formasPago(trx)).map((f) => f.clave),
    });
  }

  /** Claves ya reservadas por OTRAS solicitudes: dos altas simultáneas no se llevan la misma. */
  private async clavesReservadas(trx: Knex | Knex.Transaction, exceptoId: string): Promise<string[]> {
    const { rows } = await trx.raw(
      `/* alc:claves-reservadas */ SELECT kepler_code FROM commercial.customer_onboarding_requests
        WHERE kepler_code IS NOT NULL AND deleted_at IS NULL AND id <> ?`,
      [exceptoId],
    );
    return rows.map((r: { kepler_code: string }) => r.kepler_code);
  }

  /** El renglón (sucursal, `cliente`) del interruptor. Sin tabla o sin renglón = APAGADA (falla cerrada). */
  private async interruptorCliente(trx: Knex | Knex.Transaction, branch: string): Promise<{ encendida: boolean; tope_dia: number | null }> {
    const { rows: [t] } = await trx.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS hay`);
    if (!t?.hay) return { encendida: false, tope_dia: 1 };
    const { rows: [r] } = await trx.raw(
      `/* alc:interruptor */ SELECT encendida, tope_dia FROM commercial.kepler_push_switch
        WHERE tenant_id = public.current_tenant_id() AND sucursal = ? AND tipo = 'cliente'`,
      [branch],
    );
    return r ? { encendida: r.encendida === true, tope_dia: r.tope_dia == null ? null : Number(r.tope_dia) } : { encendida: false, tope_dia: 1 };
  }

  /** Por qué NO se puede pulsar «Dar de alta en Kepler»; `null` = se puede. En el orden en que la persona lo resuelve. */
  private async bloqueoDeEscritura(
    trx: Knex | Knex.Transaction, s: SolicitudAlta, hallazgos: HallazgoAlta[], servidores: ServidorEscrituraKepler[], actor: ActorAlta,
  ): Promise<string | null> {
    // `[ALC.7.29]` Una ligada que la Suite escribió a medias se completa con su misma clave: no es un alta nueva.
    const completar = seCompletaLigada(s);
    if (s.estado !== 'lista_para_kepler' && !completar) return `La solicitud está «${s.estado.replace(/_/g, ' ')}»: sólo una lista para Kepler se escribe.`;
    if (s.kepler?.escrita_el) return `Ya está en Kepler con la clave ${s.kepler.clave}: falta ligarla.`;
    if (!actor.puedeKepler) return 'Escribir en Kepler pide la llave «Dar de alta clientes en Kepler».';
    if (bloquea(hallazgos)) return 'La ficha tiene datos que Kepler no recibiría así: corrígelos (abajo) antes de escribir.';
    const sw = await this.interruptorCliente(trx, s.branch);
    if (!sw.encendida) return `La escritura directa está apagada para ${nombreSuc(s.branch)}. Mientras, se captura en Kepler con estas casillas y se liga.`;
    // ⛔⛔ `[ALC.7.1b]` El concentrador NO se exige. Esta línea lo exigía, y era —medido el
    // 2026-12-03— la única razón por la que la escritura nunca ocurrió: el interruptor `cliente`
    // estaba encendido en las nueve y aun así 0 de 50 solicitudes llegaron a Kepler, porque `SC`
    // no tiene dirección en Kepler (`pv_suc_ip` lo trae sin host ni puerto) y nunca la tendrá
    // configurada. Sin él se escribe en las nueve y sale `omitida` con su motivo.
    const apagados = servidores.filter((x) => !x.configurado && x.servidor !== 'SC').map((x) => x.servidor);
    if (apagados.length) return `Faltan las conexiones a Kepler de: ${nombresSuc(apagados)}. Sin las nueve sucursales no se escribe en ninguna.`;
    // Completar no cuenta contra el tope: la clave ya existe en Kepler y sólo se pone donde falta.
    if (sw.tope_dia != null && !completar) {
      const { rows: [hoy] } = await trx.raw(
        `/* alc:tope */ SELECT count(*)::int AS n FROM commercial.customer_onboarding_requests
          WHERE branch = ? AND id <> ? AND kepler_code IS NOT NULL AND deleted_at IS NULL
            AND coalesce(kepler_written_at, (kepler_write_result->>'intentada_el')::timestamptz)
                >= (date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City')`,
        [s.branch, s.id],
      );
      if (hoy.n >= sw.tope_dia) return `Hoy ya se escribieron ${hoy.n} alta(s) desde ${nombreSuc(s.branch)}; el tope del interruptor es ${sw.tope_dia} por día.`;
    }
    return null;
  }

  /**
   * `[ALC.2.8]` `GET :id/kepler` — lo que se escribiría, la clave que seguiría y por qué no se puede
   * escribir todavía. No escribe nada. Con la escritura apagada es la guía exacta para capturarla a
   * mano en Kepler (la misma clave, las mismas casillas).
   */
  async planKepler(id: string, actor: ActorAlta, query: Record<string, unknown> = {}): Promise<PlanAltaKepler> {
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    const s = await this.una(id, query);
    return this.tk.run(async (trx) => {
      const armado = await this.armarParaKepler(trx, s);
      const hallazgos = [...armado.hallazgos];
      let clave_propuesta: string | null = s.kepler?.clave ?? null;
      if (!clave_propuesta && armado.serie) {
        const { rows } = await trx.raw(
          `/* alc:serie-ods */ SELECT DISTINCT btrim(c2) AS c2 FROM kepler_ods.kdud WHERE upper(btrim(c2)) ~ ?`,
          [armado.serie.cuenta],
        );
        const r = siguienteClave(armado.serie, [...rows.map((x: { c2: string }) => x.c2), ...(await this.clavesReservadas(trx, s.id))]);
        if (r.ok) clave_propuesta = r.clave;
        else hallazgos.push({ campo: 'clave', gravedad: 'bloquea', mensaje: r.motivo });
      }
      const columnas = columnasDelPlan(planConClave(armado.plan, clave_propuesta ?? ''));
      const servidores = this.kepler.servidores();
      const { rows: sync } = await trx.raw(`/* alc:frescura */ SELECT last_push_at FROM kepler_ods._sync_status WHERE table_name = 'kdud'`);
      return {
        clave_propuesta,
        serie: armado.serie ? { tipo: armado.serie.tipo, zona: armado.serie.zona, patron: armado.serie.patron } : null,
        clave_reservada: s.kepler?.clave ?? null,
        kdud: columnas.kdud,
        kdfedir: columnas.kdfedir,
        hallazgos,
        servidores,
        bloqueo_escritura: await this.bloqueoDeEscritura(trx, s, hallazgos, servidores, actor),
        puede_escribir: actor.puedeKepler === true,
        kepler_as_of: sync[0]?.last_push_at ? new Date(sync[0].last_push_at).toISOString() : null,
      };
    });
  }

  /**
   * `[ALC.7.15]` **Un renglón por SERVIDOR y por intento, en la misma transacción que el resultado.**
   *
   * Hasta hoy lo único que quedaba de una escritura era `kepler_write_result`: un JSONB en UNA fila,
   * **que se sobreescribe en cada intento**. Con eso no se puede preguntar qué bases faltan ni qué
   * pasó la vez anterior — y «las nueve o ninguna» no lo sostenía nada, porque el sink escribe por
   * servidor y **no hay transacción entre servidores**. La bandeja hace esa pregunta contestable:
   * `commercial.v_customer_kepler_pendientes`.
   *
   * ⚠️ Se registran los DIEZ servidores que el sink intenta (`SC` incluido); la bandeja de
   * pendientes recorre sólo las nueve sucursales, porque el concentrador es opcional
   * (`[ALC.7.1b]`). Diez se registran, nueve se exigen.
   *
   * Mismo vocabulario que `finance.expense_request_kepler_attempts` (`[PGP.122.6]`) a propósito:
   * las dos tablas se unifican en `[ALC.7.16]` y una traducción ahí costaría el doble.
   */
  private async bitacora(
    trx: Knex | Knex.Transaction, id: string, disparo: DisparoEscrituraAlta, marca: string,
    servidores: ResultadoServidorAlta[], clave: string, actor: string | null,
  ): Promise<void> {
    if (!servidores.length) return;
    await trx('commercial.customer_kepler_attempts').insert(servidores.map((s) => {
      // El plan es lo que se mandó, sin credenciales: sirve para saber si dos intentos fueron iguales.
      const plan = JSON.stringify({ servidor: s.servidor, clave, estado: s.estado });
      const quedo = s.estado === 'escrita' || s.estado === 'ya_estaba';
      return {
        tenant_id: trx.raw('public.current_tenant_id()'),
        request_id: id,
        trigger: disparo,
        server: s.servidor,
        mark: marca,
        result: RESULTADO_EN_BANDEJA[s.estado],
        kepler_code: quedo ? clave : null,
        // Sólo un rechazo se reintenta. `omitida` no: no falló, no se intentó.
        retryable: s.estado === 'rechazada' ? true : null,
        note: s.motivo,
        plan,
        plan_hash: createHash('sha256').update(plan).digest('hex'),
        created_by: actor,
      };
    }));
  }

  /** Suelta la marca de «escribiendo» sin tocar nada más (el intento no llegó a Kepler). */
  private async soltarIntento(id: string): Promise<void> {
    await this.tk.run((trx) => trx.raw(
      `/* alc:soltar */ UPDATE commercial.customer_onboarding_requests SET kepler_write_started_at = NULL WHERE id = ?`, [id]));
  }

  /**
   * `[ALC.2.8]` `POST :id/kepler` — da de alta al cliente en las 10 bases de Kepler. Cinco pasos,
   * para que ningún tropiezo deje una clave escrita en Kepler que la Suite no conozca:
   *  1. se marca «escribiendo» (un doble clic o dos personas no escriben dos veces) y se revisa todo;
   *  2. la clave se calcula contra las 10 bases vivas (no escribe);
   *  3. la clave queda RESERVADA en la Suite (índice único) antes de tocar Kepler;
   *  4. se escribe, servidor por servidor (el concentrador primero);
   *  5. se guarda el resultado de cada base. Si alguna falló, el reintento usa la MISMA clave.
   */
  async escribirEnKepler(
    id: string, actor: ActorAlta, query: Record<string, unknown> = {}, disparo: DisparoEscrituraAlta = 'alta',
  ): Promise<SolicitudAlta> {
    const me = actor.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión: el alta en Kepler la firma alguien.');
    if (!actor.puedeKepler) throw new ForbiddenException('Escribir en Kepler pide la llave «Dar de alta clientes en Kepler».');
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    await this.una(id, query);

    // 1 · marcar y revisar
    const prep = await this.tk.run(async (trx) => {
      const s = await this.leerUna(trx, id, true);
      const { rows: [m] } = await trx.raw(
        `SELECT kepler_write_started_at > now() - make_interval(mins => ?) AS en_curso FROM commercial.customer_onboarding_requests WHERE id = ?`,
        [INTENTO_VIGENTE_MIN, id],
      );
      if (m?.en_curso) throw new ConflictException('Alguien la está escribiendo en Kepler en este momento: espera un minuto y recarga.');
      const armado = await this.armarParaKepler(trx, s);
      const bloqueo = await this.bloqueoDeEscritura(trx, s, armado.hallazgos, this.kepler.servidores(), actor);
      if (bloqueo) throw new ConflictException({ message: bloqueo, hallazgos: armado.hallazgos });
      if (!armado.serie) throw new ConflictException('Sin zona de clientes no hay serie de clave.');
      const reservadas = await this.clavesReservadas(trx, id);
      await trx.raw(
        `/* alc:escribiendo */ UPDATE commercial.customer_onboarding_requests
            SET kepler_write_started_at = now(), kepler_write_by = ?, updated_at = now(), updated_by = ? WHERE id = ?`,
        [me, me, id],
      );
      return { s, armado, serie: armado.serie, reservadas };
    });

    // 2 · la clave, contra las 10 bases vivas
    const clave = await this.kepler.reservarClave(prep.serie, prep.reservadas, prep.s.kepler?.clave ?? null)
      .catch((e: Error) => ({ ok: false as const, motivo: e.message }));
    if (!clave.ok) {
      await this.soltarIntento(id);
      throw new ConflictException(clave.motivo);
    }

    // 3 · reservada en la Suite ANTES de escribir
    try {
      await this.tk.run((trx) => trx.raw(
        `/* alc:reservar */ UPDATE commercial.customer_onboarding_requests SET kepler_code = ? WHERE id = ? AND (kepler_code IS NULL OR kepler_code = ?)`,
        [clave.clave, id, clave.clave]));
    } catch (e) {
      await this.soltarIntento(id);
      if ((e as { code?: string })?.code === '23505') throw new ConflictException(`Otra solicitud acaba de reservar la clave ${clave.clave}: vuelve a intentar.`);
      throw e;
    }

    // 4 · escribir
    let entrega: Awaited<ReturnType<KeplerClienteSinkAdapter['entregar']>>;
    try {
      entrega = await this.kepler.entregar(planConClave(prep.armado.plan, clave.clave), prep.s.folio);
    } catch (e) {
      await this.soltarIntento(id);
      throw e;
    }

    // 5 · el resultado de cada base
    // ⛔ `[ALC.7.1b]` `omitida` (el concentrador sin dirección) NO impide dar el alta por completa:
    // la ficha quedó en las nueve bases, que es donde se factura. Lo que sí la impide es un rechazo.
    const todas = entrega.servidores.every((x) => x.estado !== 'rechazada');
    const solicitud = await this.tk.run(async (trx) => {
      await trx.raw(
        `/* alc:resultado-kepler */
         UPDATE commercial.customer_onboarding_requests
            SET kepler_write_started_at = NULL,
                kepler_request_mark = COALESCE(kepler_request_mark, ?),
                kepler_write_result = ?::jsonb,
                kepler_written_at = CASE WHEN ? THEN now() ELSE kepler_written_at END,
                kepler_code = CASE WHEN ? THEN NULL ELSE kepler_code END,
                updated_at = now(), updated_by = ?
          WHERE id = ?`,
        [marcaAlta(prep.s.folio), JSON.stringify({ intentada_el: new Date().toISOString(), servidores: entrega.servidores }), todas, entrega.claveAjena, me, id],
      );
      // `[ALC.7.15]` La bitácora va en ESTA transacción: si el resultado se guarda, el rastro de
      // por qué también. Guardarla aparte dejaría intentos sin resultado, o al revés.
      await this.bitacora(trx, id, disparo, marcaAlta(prep.s.folio), entrega.servidores, clave.clave, me);
      const escritas = entrega.servidores.filter((x) => x.estado === 'escrita' || x.estado === 'ya_estaba').length;
      const faltan = entrega.servidores.filter((x) => x.servidor !== 'SC' && x.estado !== 'escrita' && x.estado !== 'ya_estaba');
      this.logger.log(`[ALC] ${prep.s.folio} → Kepler ${clave.clave}: ${escritas}/${entrega.servidores.length} bases, por ${me}`);
      // ⛔ Lo que falta se DICE, con nombre: es lo que queda en la bandeja de pendientes.
      if (faltan.length) this.logger.warn(`[ALC.7.15] ${prep.s.folio} queda PENDIENTE en ${faltan.length} sucursal(es): ${faltan.map((x) => x.servidor).join(', ')}`);
      return this.leerUna(trx, id);
    });
    // La clave resultó de otro cliente en el concentrador y no se escribió nada: la reserva ya se
    // soltó (arriba); se dice, y el siguiente intento calcula otra.
    if (entrega.claveAjena) {
      throw new ConflictException(`${entrega.servidores[0]?.motivo ?? `La clave ${clave.clave} ya existe en Kepler.`} Vuelve a intentar: se tomará la siguiente.`);
    }
    // `[ALC.7.17]` **El reintento es por EVENTO, no por reloj** (regla de Edgar: ningún cron).
    // Un alta que acaba de responder es la prueba más fresca de qué bases contestan hoy, así que
    // se aprovecha para completar UNA solicitud que haya quedado a medias en esas mismas bases.
    // ⛔ Sin `await`: el acto de quien dio el alta no se alarga por trabajo de fondo, y un fallo
    // del reintento no puede tumbar un alta que ya quedó escrita.
    if (disparo === 'alta') {
      void this.reintentarEnLasQueViven(actor, basesVivas(entrega.servidores))
        .catch((e: Error) => this.logger.warn(`[ALC.7.17] el reintento por evento no corrió: ${e.message}`));
    }
    return solicitud;
  }

  /**
   * `[ALC.7.17]` **Completa UNA solicitud a medias, en las bases que acaban de contestar.**
   *
   * ⛔⛔ No hay `@Cron` y no debe haberlo (regla de Edgar, 2026-11-10: «ningún importer y ningún
   * cron»). El disparo es el alta anterior: el único evento que prueba, sin preguntar de más, que
   * un servidor de Kepler está respondiendo.
   *
   * ⛔ **Una sola por evento**, a propósito: el reintento habla con Kepler y no puede convertirse en
   * una ráfaga detrás del acto de una persona. Si quedaron varias, las completa el siguiente alta —
   * y mientras tanto siguen nombradas en la bandeja, que es quien responde «qué falta».
   *
   * ⚠️ Lo que NO hace: adivinar. Si ninguna de las sucursales que le faltan es de las que acaban de
   * contestar, no gasta el intento (`valeLaPenaReintentar`); y si no hay ninguna a medias, no hace
   * nada. Las dos salidas se registran en el log, no en silencio.
   */
  private async reintentarEnLasQueViven(actor: ActorAlta, vivas: readonly string[]): Promise<void> {
    if (!vivas.length) return;
    const fila = await this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `/* alc:reintento-por-evento */
         SELECT id, folio_num, kepler_write_result -> 'servidores' AS servidores
           FROM commercial.customer_onboarding_requests
          WHERE kepler_code IS NOT NULL
            AND kepler_written_at IS NULL
            AND kepler_write_started_at IS NULL
            AND kepler_write_result IS NOT NULL
            -- [ALC.7.29] la ligada a la MISMA clave que la Suite escribió también se completa
            AND (status NOT IN ('ligada', 'cancelada') OR (status = 'ligada' AND erp_customer_code = kepler_code))
          ORDER BY updated_at
          LIMIT 1`,
      );
      return rows[0] as { id: string; folio_num: string; servidores: ResultadoServidorAlta[] } | undefined;
    });
    if (!fila) return;
    const folio = `ALC-${String(fila.folio_num).padStart(5, '0')}`;
    const faltan = sucursalesPendientes(fila.servidores ?? []);
    if (!valeLaPenaReintentar(faltan, vivas)) {
      this.logger.log(`[ALC.7.17] ${folio} sigue pendiente en ${faltan.join(', ') || '—'}: ninguna contestó recién, no se gasta el intento.`);
      return;
    }
    this.logger.log(`[ALC.7.17] ${folio} se reintenta en ${faltan.join(', ')}: contestaron ${vivas.join(', ')}.`);
    await this.escribirEnKepler(fila.id, actor, {}, 'reintento');
  }

  // ──────────── `[ALC.6.2]` Los duplicados que YA existen en Kepler ────────────

  /**
   * `[ALC.6.2]` **La bandeja de duplicados: se derivan del ODS, no se copian.**
   *
   * Grupos de claves que comparten un RFC propio. `[ALC.10.4.2]` Salen de las **nueve** bases, por
   * `commercial.v_customer_identity_resolution`: antes sólo se leía la del concentrador y, de los 126
   * grupos con alguna clave que vende, se veían **39** (medido en prod el 2026-12-15). ⛔ Es la misma
   * vista que mide el avance a propósito: con dos reglas de agrupar, un grupo decidido con dos claves
   * que en las nueve bases tiene tres volvía a pendiente al instante.
   *
   * ⛔⛔ **Esto NO fusiona ni da de baja a nadie**, y no es un descuido: hay grupos donde las dos
   * claves siguen vendiendo y claves con saldo abierto. Decisión de Edgar (2026-12-01): esos se
   * reportan y no se tocan. La baja la ejecuta una persona en Kepler y aquí queda el acuerdo.
   *
   * ⚠️ El último movimiento NO viene aquí: cuesta ~1.1 s por grupo contra `v_kepler_sales_lines`
   * (medido). Se pide por grupo, y mientras no se pida, `ultima_venta` va en `null` — **no en cero**.
   * Lo que sí viene es si la clave vendió en los últimos 90 días, que es lo que ordena la lista.
   */
  async duplicadosDeKepler(actor: ActorAlta): Promise<BandejaDuplicados> {
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `/* alc:duplicados-existentes */
         WITH c AS MATERIALIZED (
           SELECT v.kepler_code AS clave, v.name AS nombre, v.rfc, v.branch_count AS bases, v.is_active AS activa,
                  v.group_active_codes AS activas, v.decision,
                  upper(regexp_replace(coalesce(v.name, ''), '[^A-Za-z0-9]', '', 'g')) AS nombre_norm
             FROM commercial.v_customer_identity_resolution v
            WHERE v.group_codes IS NOT NULL
         ), g AS (
           SELECT rfc, count(DISTINCT nombre_norm) = 1 AS mismo_nombre FROM c GROUP BY rfc
         ), cp AS (
           -- El código postal que más bases dicen; el empate se rompe por orden para que no baile.
           SELECT DISTINCT ON (clave) clave, cp
             FROM (SELECT btrim(d.c2) AS clave, btrim(d.c27) AS cp, count(*) AS n
                     FROM kepler_ods.kdud d
                    WHERE btrim(coalesce(d.c27, '')) <> '' AND btrim(d.c2) IN (SELECT clave FROM c)
                    GROUP BY 1, 2) x
            ORDER BY clave, n DESC, cp
         ), s AS (
           SELECT r.cliente_code AS clave, round(sum(r.saldo_documento)::numeric, 2) AS saldo
             FROM analytics.customer_receivables_current r
            WHERE coalesce(r.saldo_documento, 0) <> 0 AND r.cliente_code IN (SELECT clave FROM c)
            GROUP BY 1
         )
         SELECT c.rfc, g.mismo_nombre, c.clave, c.nombre, cp.cp AS codigo_postal, c.bases, s.saldo,
                c.activa, c.activas, c.decision
           FROM c
           JOIN g ON g.rfc = c.rfc
           LEFT JOIN cp ON cp.clave = c.clave
           LEFT JOIN s  ON s.clave = c.clave
          ORDER BY c.rfc, c.clave`,
      );

      const { rows: ds } = await trx.raw(
        `/* alc:duplicados-decisiones */
         SELECT r.rfc_norm, r.estado, r.clave_conservar, r.claves_retirar, r.nota, r.decidido_el,
                u.nombre AS decidido_por_nombre
           FROM commercial.customer_duplicate_reviews r
           LEFT JOIN public.users u ON u.id = r.decidido_por
          WHERE r.tenant_id = public.current_tenant_id()`,
      );
      const decisiones = new Map<string, Record<string, unknown>>(
        (ds as Array<Record<string, unknown>>).map((d) => [String(d['rfc_norm']), d]),
      );

      const { rows: [tot] } = await trx.raw(
        `/* alc:clientes-total */ SELECT count(DISTINCT btrim(c2))::int AS n FROM kepler_ods.kdud WHERE btrim(coalesce(c2, '')) <> ''`);

      const porRfc = new Map<string, GrupoDuplicado>();
      for (const r of rows as Array<Record<string, unknown>>) {
        const rfc = String(r['rfc']);
        const g = porRfc.get(rfc) ?? {
          claves: [], mismo_nombre: r['mismo_nombre'] === true, pareja_clave_vieja: false,
          estado: 'pendiente' as const, clave_conservar: null, claves_retirar: [], nota: null,
          decidido_por_nombre: null, decidido_el: null,
          activas: Number(r['activas'] ?? 0), reabierto: r['decision'] === 'reopened',
        };
        g.claves.push({
          clave: String(r['clave']),
          nombre: String(r['nombre'] ?? ''),
          codigo_postal: (r['codigo_postal'] as string) ?? null,
          saldo: r['saldo'] == null ? null : Number(r['saldo']),
          ultima_venta: null, documentos: null, // se miden aparte: ver `movimientoDeGrupo`
          bases: Number(r['bases'] ?? 0),
          activa: r['activa'] === true,
        });
        porRfc.set(rfc, g);
      }

      const grupos: GrupoDuplicado[] = [];
      for (const [rfc, g] of porRfc) {
        g.pareja_clave_vieja = g.claves.some((c) => /^[A-Za-z]/.test(c.clave)) && g.claves.some((c) => /^\d/.test(c.clave));
        const d = decisiones.get(rfc);
        // Una decisión reabierta no se pinta como vigente: hablaba de otro grupo de claves.
        if (d && !g.reabierto) {
          g.estado = d['estado'] as GrupoDuplicado['estado'];
          g.clave_conservar = (d['clave_conservar'] as string) ?? null;
          g.claves_retirar = (d['claves_retirar'] as string[]) ?? [];
          g.nota = (d['nota'] as string) ?? null;
          g.decidido_por_nombre = (d['decidido_por_nombre'] as string) ?? null;
          g.decidido_el = d['decidido_el'] ? new Date(d['decidido_el'] as string).toISOString() : null;
        }
        grupos.push(g);
      }
      grupos.sort(ordenDeRevision);

      return {
        grupos,
        clientes_en_kepler: Number(tot?.n ?? 0),
        migrada: true, // la vista de la que sale la lista depende de la tabla de decisiones
        puede_decidir: actor.puedeAlta === true,
      };
    });
  }

  /**
   * `[ALC.6.2]` El movimiento de las claves de UN grupo. Aparte de la bandeja a propósito: cuesta
   * ~1.1 s contra `v_kepler_sales_lines` (medido contra prod) y meterlo en la lista la volvía
   * inusable. Ventana de 2 años: medido, las claves que se mueven se mueven dentro de 180 días.
   */
  async movimientoDeGrupo(claves: readonly string[]): Promise<ClaveDuplicada[]> {
    const limpias = [...new Set(claves.map((c) => String(c ?? '').trim()).filter(Boolean))].slice(0, 10);
    if (!limpias.length) throw new BadRequestException('Dime de qué claves quieres el movimiento.');
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `/* alc:duplicados-movimiento */
         SELECT s.cliente AS clave, max(s.business_date)::text AS ultima_venta,
                count(DISTINCT s.folio)::int AS documentos
           FROM analytics.v_kepler_sales_lines s
          WHERE s.cliente = ANY(?) AND s.business_date >= current_date - 730
          GROUP BY 1`,
        [limpias],
      );
      const vistos = new Map(rows.map((r: Record<string, unknown>) => [String(r['clave']), r]));
      // ⛔ Una clave sin ventas devuelve `0 documentos` y `ultima_venta: null`: «no vendió» es un
      // hecho medido; lo que nunca se dibuja es un cero sin haber mirado.
      return limpias.map((clave) => {
        const r = vistos.get(clave);
        return {
          clave, nombre: '', codigo_postal: null, saldo: null, bases: 0,
          ultima_venta: (r?.['ultima_venta'] as string) ?? null,
          documentos: Number(r?.['documentos'] ?? 0),
        };
      });
    });
  }

  /** `[ALC.6.2]` La decisión sobre un grupo. El RFC se deriva de las claves: no viaja por la red. */
  async decidirDuplicado(body: DecidirDuplicadoBody, actor: ActorAlta): Promise<DecisionDuplicado> {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión.');
    if (actor.puedeAlta !== true) throw new ForbiddenException('Decidir sobre un duplicado pide la llave de alta de clientes.');
    const estados = ['pendiente', 'revisado', 'no_es_duplicado'];
    if (!estados.includes(body?.estado)) throw new BadRequestException(`Estado inválido: ${estados.join(', ')}.`);
    const claves = [...new Set((body?.claves ?? []).map((c) => String(c ?? '').trim()).filter(Boolean))];
    if (claves.length < 2) throw new BadRequestException('Un grupo de duplicados son al menos dos claves.');
    const conservar = txt(body.clave_conservar);
    if (body.estado === 'revisado' && !conservar) {
      throw new BadRequestException('Di cuál clave se conserva: «revisado» sin decisión no cierra nada.');
    }
    if (conservar && !claves.includes(conservar)) {
      throw new BadRequestException(`La clave que se conserva (${conservar}) no es de este grupo.`);
    }

    return this.tk.run(async (trx) => {
      const { rows: [t] } = await trx.raw(`SELECT to_regclass('commercial.customer_duplicate_reviews') IS NOT NULL AS hay`);
      if (t?.hay !== true) throw new ConflictException('La bandeja de duplicados todavía no está en esta base.');

      // El RFC que agrupa, derivado del ODS: así el dato fiscal no viaja ni queda en un log.
      const { rows: rfcs } = await trx.raw(
        `/* alc:duplicados-rfc-del-grupo */
         WITH k AS MATERIALIZED (
           SELECT kepler_code AS clave, rfc FROM analytics.v_customer_identity WHERE origin = 'kepler' AND rfc IS NOT NULL
         )
         SELECT DISTINCT k.rfc,
                ARRAY(SELECT o.clave FROM k o WHERE o.rfc = k.rfc AND o.clave <> ALL(?) ORDER BY 1) AS faltan,
                ARRAY(SELECT x FROM unnest(?::text[]) x EXCEPT SELECT o.clave FROM k o WHERE o.rfc = k.rfc) AS sobran
           FROM k WHERE k.clave = ANY(?)`,
        [claves, claves, claves],
      );
      const propios = (rfcs as Array<{ rfc: string }>)
        .map((r) => r.rfc)
        .filter((r) => r && r.length >= 12 && !r.startsWith('XAXX') && !r.startsWith('XEXX'));
      if (propios.length !== 1) {
        throw new BadRequestException(
          propios.length === 0
            ? 'Esas claves no comparten un RFC propio en Kepler: no son un grupo de duplicados.'
            : 'Esas claves no son un solo grupo: tienen RFC distintos.',
        );
      }
      // El grupo entero o nada: una decisión sobre parte de las claves nacería reabierta, porque las
      // demás seguirían sin decidir. Pasa si entró otra clave mientras la persona veía la lista.
      const grupo = (rfcs as Array<{ faltan?: string[]; sobran?: string[] }>)[0];
      if (grupo.sobran?.length) throw new BadRequestException(`Esas claves no son un solo grupo: ${grupo.sobran.join(', ')} no comparte el RFC.`);
      if (grupo.faltan?.length) {
        throw new ConflictException(`A este grupo le falta la clave ${grupo.faltan.join(', ')}. Vuelve a abrir la lista y decide con todas.`);
      }
      const retirar = claves.filter((c) => c !== conservar);

      const { rows: [hecha] } = await trx.raw(
        `/* alc:duplicados-decidir */
         INSERT INTO commercial.customer_duplicate_reviews
                (tenant_id, rfc_norm, estado, clave_conservar, claves_retirar, nota, decidido_por, decidido_el, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, ?, ?, ?, ?, ?, now(), ?, ?)
         ON CONFLICT (tenant_id, rfc_norm)
         DO UPDATE SET estado = EXCLUDED.estado, clave_conservar = EXCLUDED.clave_conservar,
                       claves_retirar = EXCLUDED.claves_retirar, nota = EXCLUDED.nota,
                       decidido_por = EXCLUDED.decidido_por, decidido_el = now(),
                       updated_at = now(), updated_by = EXCLUDED.updated_by
         RETURNING decidido_el, (SELECT u.nombre FROM public.users u WHERE u.id = customer_duplicate_reviews.decidido_por) AS decidido_por_nombre`,
        [propios[0], body.estado, conservar, retirar, txt(body.nota), me, me, me],
      );
      // ⛔ Sin el RFC en el log: es un dato fiscal.
      this.logger.log(`[ALC.6.2] grupo de ${claves.length} claves → ${body.estado}${conservar ? `, se conserva ${conservar}` : ''} por ${me}`);
      // Sólo el grupo decidido: releer la bandeja entera cuesta segundos y la persona decide más de cien.
      return {
        estado: body.estado,
        clave_conservar: conservar,
        claves_retirar: retirar,
        nota: txt(body.nota),
        decidido_por_nombre: hecha?.decidido_por_nombre ?? null,
        decidido_el: hecha?.decidido_el ? new Date(hecha.decidido_el).toISOString() : null,
      };
    });
  }

  // ──────── `[ALC.7.3]` La misma clave diciendo cosas distintas según la base ────────

  /**
   * `[ALC.7.3]` **Los clientes cuya ficha no dice lo mismo en todas las sucursales.**
   *
   * Lee `commercial.v_cliente_divergencia_kepler` (`[ALC.7.4b]`), que ya hace el trabajo caro:
   * por clave y casilla, qué valores distintos hay y qué bases dicen cada uno. Acá sólo se agrupa
   * por cliente, se marca la mayoría y se separa lo que es trabajo de lo que es basura vieja.
   *
   * ⛔⛔ **El recorte es una afirmación, así que se declara.** De los 859 renglones medidos en prod
   * el 2026-12-09, **645 (75 %) son de claves que ya no se usan para vender** —las de dos y tres
   * dígitos y las de ceros, herencia de la base de Yurécuaro—. Si la bandeja abriera con las 320
   * claves, tres de cada cuatro renglones serían ruido. Por eso lo vivo y lo viejo se cuentan
   * aparte y la bandeja abre en lo vivo; el legado **no se esconde**: tiene su cifra y su filtro.
   *
   * ⭐ **`identidad` es el cuello**: 106 de las 151 claves vivas difieren en RFC o nombre, o sea
   * que la misma clave puede ser dos clientes distintos según a qué sucursal le preguntes. Eso no
   * lo resuelve el sistema: lo dictamina Crédito y Cobranza una por una (D12, Edgar 2026-12-03).
   *
   * ⛔ **Esto NO escribe nada.** El camino de corrección es `[ALC.7.2]` y no existe todavía; la
   * pantalla dice qué sucursal quedó distinta para corregirla allá, y no promete más.
   */
  async divergenciaDeKepler(actor: ActorAlta): Promise<BandejaDivergencia> {
    if (!actor.puedeKepler) {
      throw new ForbiddenException('Ver las fichas que no coinciden pide la llave «Dar de alta clientes en Kepler».');
    }
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `/* alc:divergencia */
         SELECT v.clave, v.casilla, v.rotulo, v.bases_con_dato, v.bases_vacias, v.valores,
                (SELECT btrim(k.c3) FROM kepler_ods.kdud k
                  WHERE btrim(k.c2) = v.clave AND btrim(coalesce(k.c3, '')) <> ''
                  GROUP BY btrim(k.c3) ORDER BY count(*) DESC, btrim(k.c3) LIMIT 1) AS nombre
           FROM commercial.v_cliente_divergencia_kepler v
          ORDER BY v.clave, v.casilla`,
      );

      const porClave = new Map<string, ClienteDivergente>();
      for (const r of rows as { clave: string; casilla: string; rotulo: string; bases_con_dato: number; bases_vacias: number; valores: { valor: string; bases: number; sucursales: string }[]; nombre: string | null }[]) {
        // El valor que más bases dicen. Empate → NINGUNO es mayoría: la pantalla no inventa un
        // ganador donde el dato no lo tiene (regla 11: lo que no se sabe se declara).
        const tope = Math.max(...r.valores.map((v) => v.bases));
        const unico = r.valores.filter((v) => v.bases === tope).length === 1;
        const valores: ValorPorSucursal[] = r.valores.map((v) => ({
          valor: v.valor,
          bases: v.bases,
          // La vista junta las sucursales en un texto; acá vuelven a ser códigos para que la
          // pantalla los NOMBRE (hoja corta, regla 17: una sucursal se nombra, nunca se numera).
          sucursales: String(v.sucursales ?? '').split(',').map((s) => s.trim()).filter(Boolean),
          mayoria: unico && v.bases === tope,
        }));
        const casilla: CasillaDivergente = {
          casilla: r.casilla, rotulo: r.rotulo,
          bases_con_dato: r.bases_con_dato, bases_vacias: r.bases_vacias, valores,
        };
        const previo = porClave.get(r.clave);
        if (previo) { previo.casillas.push(casilla); if (CASILLAS_IDENTIDAD.has(r.casilla)) previo.identidad = true; continue; }
        porClave.set(r.clave, {
          clave: r.clave,
          nombre: r.nombre ?? null,
          viva: CLAVE_VIVA.test(r.clave),
          identidad: CASILLAS_IDENTIDAD.has(r.casilla),
          casillas: [casilla],
        });
      }

      const todos = [...porClave.values()];
      const conteo = {
        identidad: todos.filter((x) => x.viva && x.identidad).length,
        contacto: todos.filter((x) => x.viva && !x.identidad).length,
        legado: todos.filter((x) => !x.viva).length,
      };
      // Primero quién es el cliente, después dónde está; dentro de cada grupo, el que más difiere.
      todos.sort((a, b) =>
        Number(b.viva) - Number(a.viva)
        || Number(b.identidad) - Number(a.identidad)
        || b.casillas.length - a.casillas.length
        || a.clave.localeCompare(b.clave));

      const { rows: sync } = await trx.raw(
        `SELECT max(last_push_at) AS last_push_at FROM kepler_ods.sync_state WHERE table_name ILIKE 'kdud'`,
      ).catch(() => ({ rows: [] as { last_push_at: string | null }[] }));

      return {
        clientes: todos.slice(0, TOPE_DIVERGENCIA),
        conteo,
        truncada: todos.length > TOPE_DIVERGENCIA,
        kepler_as_of: sync[0]?.last_push_at ? new Date(sync[0].last_push_at).toISOString() : null,
      };
    });
  }

  // ──────────────── `[ALC.5]` El interruptor de la escritura, por zona ────────────────

  /**
   * `[ALC.5]` **Quién escribe hoy en Kepler, agrupado por zona** (Edgar, 2026-12-01: *«que se pueda
   * ser por zona, sucursales una o varias… y en un futuro poder editarlo»*).
   *
   * ⛔⛔ **Las zonas salen del ODS** (regla 1; Edgar, 2026-12-01: *«todo debe salir desde el
   * ODS»*): el catálogo es `kepler_ods.kduk` leído en el **concentrador** —`10000` CLIENTES ZONA LA
   * PIEDAD · `20000` MORELIA · `30000` ZAMORA—, el mismo que ya usa `catalogos()`. ⚠️ La primera
   * versión de este panel las tomaba de `analytics.v_branch_zone`, que no es ODS: sale de
   * `commercial.warehouses.purchase_zone` (tecleada) con un `CASE` fijo a tres plazas, así que una
   * cuarta plaza habría caído en «Sin zona» sin avisar.
   *
   * La pertenencia sucursal → zona es `ZONA_DE_SUCURSAL`, **la misma con la que el armador decide
   * la serie de la clave**: el panel agrupa por lo que de verdad se va a escribir, no por una tabla
   * paralela que puede divergir. Una sucursal sin zona ahí se agrupa en «Sin zona» y lo DICE.
   *
   * **Contrastado contra un hecho independiente** (regla 10, medido en prod el 2026-12-01): la zona
   * de los clientes que compraron en cada sucursal en 30 días (`v_kepler_sales_lines` × `kdud.c14`
   * del concentrador) da **8 de 8 iguales**, con pureza de 95.8 % a 100 %. ⚠️ La zona NO es idéntica
   * entre réplicas —274 de 2,611 claves (10.5 %) difieren—, por eso el testigo se lee en el
   * concentrador; leerlo en las nueve multiplica las filas y devuelve un empate de 25/25/25.
   *
   * ⛔ No hay tabla de zonas nueva (ADR-056): la verdad del interruptor sigue siendo UNA fila por
   * sucursal en `commercial.kepler_push_switch` (tipo `cliente`); la zona sólo agrupa.
   *
   * ⛔ «Encendida» no es «escribe»: cada renglón trae si su servidor tiene conexión, y el
   * concentrador `SC` aparte —sin él no escribe NINGUNA—.
   */
  async tableroEscritura(actor: ActorAlta, query: Record<string, unknown> = {}): Promise<TableroEscrituraAlta> {
    const alcance = await this.sucursalesDelAlcance(query);
    const servidores = new Map(this.kepler.servidores().map((s) => [s.servidor, s]));
    const concentrador = servidores.get('SC') ?? { servidor: 'SC', configurado: false, motivo: 'Sin conexión configurada' };

    return this.tk.run(async (trx) => {
      const { rows: [t] } = await trx.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS hay`);
      const migrada = t?.hay === true;

      // El catálogo de zonas, del ODS: el del concentrador, que es el maestro de donde Kepler
      // propaga. `initcap` sobre el nombre de Kepler («CLIENTES ZONA LA PIEDAD» → «La Piedad»):
      // es presentación del mismo texto, no otro nombre.
      const { rows: catZonas } = await trx.raw(
        `/* alc:zonas-ods */
         SELECT btrim(c1) AS zona,
                -- [[:space:]] y no \\s: un backslash en un SQL embebido se pierde en el camino y
                -- el recorte falla en silencio (devuelve «Clientes Zona La Piedad»). Medido.
                initcap(btrim(regexp_replace(btrim(c2), '^CLIENTES[[:space:]]+ZONA[[:space:]]+', '', 'i'))) AS nombre
           FROM kepler_ods.kduk
          WHERE sucursal = '00' AND btrim(coalesce(c1, '')) ~ '^[0-9]{5}$'
          ORDER BY 1`,
      );
      const nombreZona = new Map<string, string>(
        (catZonas as Array<{ zona: string; nombre: string }>).map((z) => [z.zona, z.nombre]),
      );

      const sw = new Map<string, Record<string, unknown>>();
      if (migrada) {
        const { rows } = await trx.raw(
          `/* alc:interruptores */
           SELECT s.sucursal, s.encendida, s.tope_dia, s.nota, s.updated_at, u.nombre AS actualizado_por
             FROM commercial.kepler_push_switch s
             LEFT JOIN public.users u ON u.id = s.updated_by
            WHERE s.tenant_id = public.current_tenant_id() AND s.tipo = 'cliente'`,
        );
        for (const r of rows) sw.set(String(r.sucursal), r);
      }

      // Las escritas HOY por sucursal: es contra lo que se mide el tope.
      const { rows: hoyRows } = await trx.raw(
        `/* alc:altas-hoy */
         SELECT branch, count(*)::int AS n FROM commercial.customer_onboarding_requests
          WHERE deleted_at IS NULL AND kepler_code IS NOT NULL
            AND coalesce(kepler_written_at, (kepler_write_result->>'intentada_el')::timestamptz)
                >= (date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City')
          GROUP BY 1`,
      );
      const hoy = new Map<string, number>(hoyRows.map((r: { branch: string; n: number }) => [r.branch, Number(r.n)]));

      // El universo son los servidores donde se escribe el alta (`SERVIDORES_CLIENTE` sin el
      // concentrador, que va aparte): ni más ni menos que las bases que el sink toca.
      const agrupadas = new Map<string, ZonaEscrituraAlta>();
      for (const sucursal of SERVIDORES_CLIENTE.filter((s) => s !== 'SC')) {
        const f = sw.get(sucursal);
        const srv = servidores.get(sucursal);
        const conexion_ok = srv?.configurado === true;
        // La zona con la que el armador decide la serie de la clave: se agrupa por lo que se escribe.
        const zonaKepler = ZONA_DE_SUCURSAL[sucursal] ?? null;
        const sinZona = sucursal !== '00' && !zonaKepler;
        // ⛔ Lo que falta POR SUCURSAL, y nada más. Lo del concentrador es global y ya va en
        // `concentrador`: repetirlo en los nueve renglones (medido en prod el 2026-12-01) es la
        // misma frase nueve veces y deja a la fila sin decir nada propio suyo.
        const falta = !conexion_ok ? (srv?.motivo ?? `Sin conexión a Kepler en ${nombreSuc(sucursal)}`)
          : !migrada ? 'El interruptor no está en esta base'
          : sinZona ? 'Esta sucursal no tiene zona de clientes en Kepler: la serie de la clave no se puede armar'
          : null;
        const fila: SucursalEscrituraAlta = {
          sucursal,
          nombre: warehouseName(sucursal) || null,
          encendida: f?.['encendida'] === true,
          tope_dia: f?.['tope_dia'] == null ? null : Number(f['tope_dia']),
          nota: (f?.['nota'] as string | null) ?? null,
          actualizado_el: f?.['updated_at'] ? new Date(f['updated_at'] as string).toISOString() : null,
          actualizado_por: (f?.['actualizado_por'] as string | null) ?? null,
          conexion_ok,
          falta,
          altas_hoy: hoy.get(sucursal) ?? 0,
          editable: actor.puedeKepler === true && (alcance === null || alcance.includes(sucursal)),
        };
        // Sin zona en Kepler no se adivina una: se agrupa en «Sin zona» y la fila lo dice.
        const zona = zonaKepler ?? 'SIN_ZONA';
        const g = agrupadas.get(zona) ?? {
          zona,
          nombre: zonaKepler ? nombreZona.get(zonaKepler) ?? `Zona ${zonaKepler}` : 'Sin zona',
          sucursales: [],
        };
        g.sucursales.push(fila);
        agrupadas.set(zona, g);
      }

      return { zonas: [...agrupadas.values()], migrada, concentrador, puede_editar: actor.puedeKepler === true };
    });
  }

  /**
   * `[ALC.5]` **Enciende o apaga: una sucursal, varias, una zona entera o varias zonas.**
   *
   * Falla cerrada y en voz alta: una zona o una sucursal que no existe es 400 con las que sí; una
   * fuera del alcance de quien pide es 403 nombrándola (no se aplica «lo que se pudo»: o todas o
   * ninguna). `tope_dia` omitido CONSERVA el que tenía cada sucursal (apagar no borra el tope).
   */
  async fijarEscritura(body: FijarEscrituraAltaBody, actor: ActorAlta, query: Record<string, unknown> = {}): Promise<TableroEscrituraAlta> {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión.');
    if (!actor.puedeKepler) throw new ForbiddenException('Cambiar la escritura a Kepler pide la llave «Dar de alta clientes en Kepler».');
    if (typeof body?.encendida !== 'boolean') throw new BadRequestException('Falta «encendida» (true o false).');
    if (body.tope_dia != null && (!Number.isInteger(body.tope_dia) || body.tope_dia < 1)) {
      throw new BadRequestException('El tope del día es un entero de 1 para arriba, o null para quitarlo.');
    }
    const nota = txt(body.nota);

    const tablero = await this.tableroEscritura(actor, query);
    const todas = tablero.zonas.flatMap((z) => z.sucursales.map((s) => ({ ...s, zona: z.zona })));
    const pedidas = new Set<string>();

    for (const zRaw of body.zonas ?? []) {
      const z = String(zRaw).trim().toUpperCase();
      const enZona = todas.filter((s) => s.zona.toUpperCase() === z);
      if (!enZona.length) {
        throw new BadRequestException(`La zona «${zRaw}» no existe. Las que hay: ${tablero.zonas.map((x) => x.nombre).join(', ')}.`);
      }
      for (const s of enZona) pedidas.add(s.sucursal);
    }
    for (const sRaw of body.sucursales ?? []) {
      const s = String(sRaw).trim();
      if (!todas.some((x) => x.sucursal === s)) {
        throw new BadRequestException(`La sucursal «${sRaw}» no existe. Las que hay: ${nombresSuc(todas.map((x) => x.sucursal))}.`);
      }
      pedidas.add(s);
    }
    if (!pedidas.size) throw new BadRequestException('Di a qué se aplica: «zonas», «sucursales» o las dos.');
    if (!tablero.migrada) throw new ConflictException('El interruptor no está en esta base: no se puede cambiar nada aquí.');

    const fuera = [...pedidas].filter((s) => !todas.find((x) => x.sucursal === s)?.editable);
    if (fuera.length) throw new ForbiddenException(`Fuera de tu alcance: ${nombresSuc(fuera)}. No se cambió ninguna.`);

    await this.tk.run(async (trx) => {
      for (const sucursal of pedidas) {
        const actual = todas.find((x) => x.sucursal === sucursal)!;
        const tope = body.tope_dia === undefined ? actual.tope_dia : body.tope_dia;
        await trx.raw(
          `/* alc:fijar-interruptor */
           INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, tope_dia, nota, created_by, updated_by)
           VALUES (public.current_tenant_id(), ?, 'cliente', ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, sucursal, tipo)
           DO UPDATE SET encendida = EXCLUDED.encendida, tope_dia = EXCLUDED.tope_dia,
                         nota = coalesce(EXCLUDED.nota, commercial.kepler_push_switch.nota),
                         updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [sucursal, body.encendida, tope, nota, me, me],
        );
      }
    });
    this.logger.log(
      `[ALC.5] Escritura de clientes a Kepler → ${body.encendida ? 'ENCENDIDA' : 'apagada'} en ${nombresSuc([...pedidas].sort())} por ${me}`,
    );
    return this.tableroEscritura(actor, query);
  }

  // ───────────────────────────── 6. cancelar ─────────────────────────────

  async cancelar(id: string, motivoRaw: unknown, query: Record<string, unknown> = {}): Promise<SolicitudAlta> {
    const me = this.tenantCtx.get()?.userId;
    if (!me) throw new UnauthorizedException('Sin usuario en la sesión.');
    if (!UUID_RE.test(id)) throw new BadRequestException('id inválido');
    const motivo = txt(motivoRaw);
    if (!motivo || motivo.length < 5) throw new BadRequestException('Escribe por qué se cancela.');
    return this.tk.run(async (trx) => {
      const s = await this.leerUna(trx, id, true);
      await this.exigirSucursal(s.branch, query);
      if (s.estado === 'ligada' || s.estado === 'cancelada') throw new ConflictException(`La solicitud ${s.folio} ya está «${s.estado}».`);
      // `[ALC.2.8]` Lo que ya está en Kepler no se cancela desde aquí: quedaría un cliente huérfano allá.
      // `omitida` no es «está en Kepler»: ahí no se escribió nada.
      const enKepler = s.kepler?.servidores.filter((x) => x.estado === 'escrita' || x.estado === 'ya_estaba').map((x) => x.servidor) ?? [];
      if (enKepler.length) {
        throw new ConflictException(`La clave ${s.kepler?.clave} ya está en Kepler (${enKepler.join(', ')}): lígala; si no debía darse de alta, se da de baja en Kepler.`);
      }
      await trx.raw(
        `/* alc:cancelar */ UPDATE commercial.customer_onboarding_requests
            SET status = 'cancelada', comments = concat_ws(E'\\n', comments, ?::text), updated_at = now(), updated_by = ? WHERE id = ?`,
        [`Cancelada: ${motivo}`, me, id],
      );
      return this.leerUna(trx, id);
    });
  }
}
