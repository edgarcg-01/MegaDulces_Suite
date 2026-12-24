import { Inject, Injectable, BadRequestException, ConflictException, ForbiddenException, NotFoundException, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ExpenseProofsGateway } from './expense-proofs.gateway';
import { valeDuplicadoMensaje } from './vale-duplicado';
import { agruparPorDepartamento, repartirPorDepartamento, type DepartamentoDelVale, type RenglonesDeDepartamento } from './departamentos-del-vale';
import { Knex } from 'knex';
import { TenantKnexService, TenantContextService, CloudinaryService, ObjectStorageService, LlmExtractorService, isPlatformAdminRole, Permission, applySmartSearch } from '@megadulces/platform-core';
// [GX.14] La compuerta y el catalogo de formas de pago viven en libs/contracts: los lee
// este servicio (que devuelve el 400) y el boton del frontend. Una sola regla, no dos.
import { FINANCE_NOTIFIER_PORT, type FinanceNotifierPort, esFormaPagoValida, exigeDetalle, faltaParaMandar, esSolicitudDeNomina, type EstadoAporte } from '@megadulces/contracts';
import { detallesDePago, unirDetallesDePago, montoDelAviso } from '@megadulces/contracts';
import { aceptaEvidenciaAdicional, faltaParaEvidenciaAdicional, ROL_EVIDENCIA_ADICIONAL } from '@megadulces/contracts';
// `[GX.115]` borrar un vale repetido y restaurarlo: la regla vive en el contrato, la misma que usa la pantalla.
import {
  ESTADO_DEL_BORRADO, ESTADO_QUE_SE_BORRA, PREFIJO_MOTIVO_BORRADO, faltaMotivoDeBorrado, normalizarMotivo,
  porQueNoSeBorra, porQueNoSeRestaura, type ResultadoDeBorrado, type ValeBorrado,
} from '@megadulces/contracts';
// `[GX.116]` editar un vale mientras nadie lo aprueba: la regla vive en el contrato, la misma que usa la pantalla.
import {
  MENSAJE_EDITADO_MIENTRAS_LO_VEIAS, cambiosDelVale, camposQueNoSeEditan, faltaMotivoDeEdicion, firmaConVersionVieja,
  porQueNoSeEdita, type CambioDelVale, type EdicionDeVale, type EdicionRegistrada, type ResultadoDeEdicion,
} from '@megadulces/contracts';
/** `[GX.115]` Cuántos borrados trae el historial. Son pocos por naturaleza (sólo repetidos). */
const TOPE_BORRADOS = 500;
/**
 * `[GX.115]` Esconde los vales borrados de una lectura. Se pregunta a la TABLA: la vista `v_expense_proofs` congeló sus
 * columnas al crearse y no trae `deleted_at`. Son pocos (sólo repetidos) y los da el índice parcial `ix_expense_proofs_borrados`.
 */
function sinBorrados(qb: Knex.QueryBuilder, col = 'id'): Knex.QueryBuilder {
  return qb.whereNotIn(col, function (this: Knex.QueryBuilder) {
    this.from('finance.expense_proofs').whereNotNull('deleted_at').select('id');
  });
}
import type { KeplerDelVale } from '@megadulces/contracts';
// `[PGP.123]` G.9: lo que la cola dice del gasto (X-A-10) de cada vale.
import type { ComprobacionEnLaCola, EstadoKeplerDelGasto, PistaCancelada, CanceladaResuelta, RevisionDeCancelada } from '@megadulces/contracts';
import { faltaEnLaNotaDeRevision } from '@megadulces/contracts';
// `[PGP.123]` G.UI.1d — La pista de cada cancelada (el dinero y la recaptura), en lote.
import { pistasDeCanceladas } from './pista-cancelada';
// `[PGP.122.23]` La cancelación de la solicitud, para «Mis gastos»: la misma lectura que la lista de quien autoriza.
import { cancelacionesDeLosVales } from './solicitud-kepler/cancelacion-solicitud.lectura';
import { KIND_CANCELACION_SOLICITUD, type CancelacionDelVale } from '@megadulces/contracts';
// [GX.17] La agrupacion de la pantalla de Aprobacion vive aparte, sin knex, porque decide
// QUE VE quien firma y eso se prueba sin base.
import { agruparParaAprobacion, type AgrupadoAprobacion, type ExpedientePendiente, type GrupoAprobacion } from './aprobacion-agrupar';
// [GX.29] Las reglas de la reapertura viven aparte, sin knex: deciden quien puede tocar
// dinero ya aprobado, y eso se prueba sin levantar una base.
import {
  KIND_REAPERTURA, SQL_OCULTA_RECHAZOS_VIEJOS, sqlRechazoSigueVisible, type TablaDeVales, puedeAutorizarReapertura, puedePedirReapertura,
  type ValeParaReabrir,
} from './reapertura';
// `[GX.30]` La forma de lo que sale por el cable vive en `libs/contracts`: acá y en el
// frontend estaba escrita dos veces a mano, que es como se desincroniza sin que nadie vea.
import type {
  ReaperturaDecidida, ReaperturaPendiente, SolicitudReaperturaCreada,
} from '@megadulces/contracts';
// `[GX.39]` La etapa de EJERCICIO (lo que pasa despues de que firmamos, del lado de Kepler)
// se decide con la MISMA funcion que lee el chip del frontend. Ver el contrato.
import {
  ETIQUETA_ETAPA, EXPLICACION_ETAPA, etapaDeEjercicio,
  type EstadoKepler, type EtapaEjercicio,
  // `[GX.96]` A qué espera un revisado, y el hallazgo: la MISMA regla que pinta «Mis gastos».
  esperaDeKepler, esHallazgoCanceladaConGasto, solicitudCanceladaEnKepler, type EsperaKepler,
  // `[PGP.123]` G.UI.1b–G.UI.2: qué le falta en Kepler a un vale del Expediente y su monto, con la regla de la cola.
  faltaEnKepler, importeDelVale,
} from '@megadulces/contracts';
// `[GX.41]` A quien le toca un vale de Kepler lo decide UNA funcion, compartida con el
// frontend: la caja «Solicita» trae un username nuestro y tiene que casar exacto.
import { LARGO_MINIMO_USUARIO, normalizarUsuarioKepler, type ValeAsignado } from '@megadulces/contracts';
// `[GX.43]`/`[GX.44]` El documento que respalda la autorizacion y la deuda de comprobante:
// las dos reglas viven en el contrato compartido, no escritas dos veces.
import { constanciaDeAutorizacion, documentoKepler, quedaDebiendoComprobante } from '@megadulces/contracts';
// [GX.59] La regla del protocolo: la MISMA que lee la pantalla del Expediente.
import { protocoloDelVale } from '@megadulces/contracts';
import type { FiltroExpediente, OpcionDepartamentoExpediente, PersonaExpediente, RespuestaExpediente, ValeExpediente } from '@megadulces/contracts';
import { pideSinDepartamento } from './expediente-filtro';
import { leerBusqueda, sqlDelMonto, sqlFolioExactoPrimero, TOPE_RECIENTES } from './busqueda-de-gastos';
// `[GX.107]` La fecha del documento de Kepler se muestra; no decide si una solicitud aparece.
import { candidatosDeFolio, desdeOFolioExacto, desdeSuSucursal, entraDesde, folioExactoDesde, sinValeEnLaSuite, SQL_MAS_RECIENTE_PRIMERO } from './frontera-solicitudes';
// `[GX.108]` La solicitud le llega a quien la pidió también por su nombre exacto (si nadie más se llama igual).
import { nombreLigable, solicitaDe, SQL_MI_NOMBRE_LIGABLE } from './solicita-por-nombre';
import { leerTransferenciasDelGasto, transferenciasDelVale } from './transferencias-del-gasto';
import type { AutorizacionKepler } from '@megadulces/contracts';

/**
 * `[GX.48]` Lo que la vista de Kepler aporta por folio: el estado del ejercicio **y** los
 * campos con los que se arma la constancia de autorizacion.
 */
interface DatosKepler {
  aplicada: boolean | null;
  estado: EstadoKepler | null;
  importe?: number | null;
  fecha?: string | null;
  beneficiario?: string | null;
  concepto?: string | null;
  autoriza?: string | null;
  /** `[GX.65.3]` Clave del proveedor (acreedor) en Kepler, `kdm1.c10`. */
  cuenta_clave?: string | null;
  /** `[GX.65.3]` Nombre canónico del proveedor, del catálogo `kdxd`. */
  acreedor?: string | null;
}
import {
  diaValido, diasDeAtraso, etapaDe, hoyMx, particionarDelDia, queFalta, filtroAtrasados,
  type EtapaGasto, type ParticionDelDia, type QueFalta,
} from './etapas-del-dia';
import {
  facetasDelMes, mesValido, rangoDelMes, totalDelMes,
  type CalendarioDelMes, type DiaDelCalendario, type GrupoDelMes,
} from './calendario-gastos';
import { FILTRO_HISTORIAL_VACIO, type FiltroHistorial } from '@megadulces/contracts';
import { ESTADOS_ABIERTOS, TOPE_ABIERTOS, unirAbiertosYCerrados } from './mis-gastos-abiertos';
import { debeComprobante, soloCotizacion as esSoloCotizacion } from './debe-comprobante';
import { agruparGastosPorSolicitud, datosKeplerDeLaFila } from './mis-gastos-kepler';
import { esDuenoDelVale, puedeVerCualquierExpediente, MENSAJE_EXPEDIENTE_AJENO, MENSAJE_PROPIO_VALE, type DuenosDelVale, type IdentidadQueDecide, type QuienAbreExpediente } from '@megadulces/contracts';
// `[PGP.79]` Firmar autoriza la solicitud en Kepler (kdm1.c43 N→A). Apagado por default.
import { KeplerAutorizacionGastoAdapter } from './autorizacion-kepler/kepler-autorizacion-gasto.adapter';
import type { ResultadoAutorizacionKepler } from './autorizacion-kepler/autorizacion-kepler';
import { SolicitudGastoService } from './solicitud-kepler/solicitud-gasto.service';
import { ComprobacionGastoService } from './comprobacion-kepler/comprobacion-gasto.service';

/**
 * GX.7 — Solicitud de autorización de gastos (reembolso). Captura de la solicitud
 * de reembolso ligada por folio a la solicitud de Kepler (XA1501), con múltiples
 * adjuntos. Vive en `finance.expense_proofs`; NO escribe a Kepler (se concilia por
 * folio). Flujo `recibida → validada | rechazada`.
 *
 * `[GX.69]` ⭐ **El IMPORTE del vale se lee de Kepler.** Toda lectura que muestre, sume o
 * compare el importe va por `finance.v_expense_proofs`, donde `importe` = el **Saldo del
 * gasto** en Kepler (`X-A-10 c42`, tal cual: sin impuestos ni recálculo), o el de la
 * solicitud mientras el gasto no existe. Las ESCRITURAS siguen en `finance.expense_proofs`
 * (una vista con joins no se actualiza). Lo grabado queda en `importe_capturado`.
 */

/**
 * Roles de archivo fijos (herencia del Google Form).
 *
 * `solicitud_kepler` es la solicitud **firmada**. No se pide para leerle los datos —esos
 * ya los tenemos de Kepler por folio— sino porque la firma es la evidencia de que alguien
 * autorizó. Por eso es OPCIONAL: lo que no puede faltar es el comprobante del gasto.
 */
/**
 * [GX.23] Un gasto puede llevar VARIAS evidencias: el vale de ida y el de vuelta, el
 * ticket y su detalle, dos cotizaciones que se compararon. Antes cabian dos
 * comprobantes y una cotizacion, y la pantalla solo dejaba subir uno de cada.
 *
 * La lista es CERRADA a proposito, con un tope explicito (4 y 3), en vez de aceptar
 * `comprobante_<n>` por patron: el rol viaja en un JSONB sin CHECK, asi que la unica
 * barrera contra un rol inventado es esta lista. Un patron abierto no seria barrera.
 */
export const PROOF_FILE_ROLES = ['comprobante_1', 'comprobante_2', 'comprobante_3', 'comprobante_4',
  'solicitud_kepler', 'cotizacion', 'cotizacion_2', 'cotizacion_3',
  'evidencia_1', 'evidencia_2', 'evidencia_3',
  // `[GX.87]` Evidencia agregada después, con su porqué. Un solo rol: pueden ser varios archivos.
  'adicional'] as const;
export type ProofFileRole = (typeof PROOF_FILE_ROLES)[number];

/**
 * Naturaleza del gasto — decide si la EVIDENCIA (factura/ticket) es obligatoria.
 * `fiscal` y `no_fiscal_comprobable` la exigen; `no_comprobable` cierra sin foto pero
 * con motivo. La comprobación XA1001 vive SIEMPRE en Kepler y es otra cosa.
 */
export const EXPENSE_CLASIFICACIONES = ['fiscal', 'no_fiscal_comprobable', 'no_comprobable'] as const;
export type ExpenseClasificacion = (typeof EXPENSE_CLASIFICACIONES)[number];
/**
 * ¿Este gasto debe llevar **evidencia** (factura/ticket) adjunta? Todo salvo lo declarado
 * no_comprobable.
 *
 * ⚠️ Esto condiciona la EVIDENCIA del gasto, **nunca la solicitud firmada**: esa se sube
 * siempre, sea el gasto fiscal, no fiscal o no comprobable (es la autorización que respalda
 * la salida de dinero). Ver `REQUEST_ROLE`.
 */
export function requiereEvidencia(c?: string | null): boolean {
  return c === 'fiscal' || c === 'no_fiscal_comprobable';
}
/** La captura sin folio que se va a casar con una solicitud de Kepler (`match`), con su origen. */
/** `[GX.115]` Lo que `validate()` lee del vale (`clasificacion` y `comprobacion_nota` sólo si la columna existe). */
interface ValeAValidar {
  folio_solicitud: string | null;
  files: string | unknown[] | null;
  clasificacion?: string | null;
  comprobacion_nota?: string | null;
}

interface CapturaPorCasar {
  id: string;
  files: ProofFile[] | string | null;
  clasificacion: string | null;
  capture_meta: Record<string, unknown> | string | null;
  sucursal: string | null;
  importe: string | number | null;
  /** `[PGP.122]` `'solicitud'` = nació en la Suite: su folio lo pone Kepler al firmarla. */
  origen: string | null;
}
/** El archivo de evidencia que puede faltar (condicional a la clasificación). */
const EVIDENCE_ROLE: ProofFileRole = 'comprobante_1';
/**
 * `[GX.33]` Lo que se le dice a quien autoriza cuando la visión NO pudo leer el
 * comprobante. Se DECLARA en vez de callar: un expediente sin aviso se lee como «lo
 * miraron y estaba bien», y acá nadie lo miró.
 */
const AVISO_ILEGIBLE = 'No se pudo leer el comprobante automáticamente — revísalo a mano.';

const money = (v: number | null) => (v == null ? '—'
  : `$${(Number(v) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/**
 * `[GX.33]` El tipo REAL del archivo, desde su data URI. `putFile` sólo sabe de pdf e
 * imagen, así que todo lo demás volvía como `image` y el visor lo pintaba con `<img>`.
 */
function tipoDeArchivo(dataUri: string): 'pdf' | 'image' | 'otro' {
  const ct = (/^data:([^;,]+)[;,]/.exec(dataUri || '')?.[1] || '').toLowerCase();
  if (ct === 'application/pdf') return 'pdf';
  if (ct.startsWith('image/')) return 'image';
  return 'otro';
}

/** La solicitud de gasto firmada. Respaldo de los expedientes anteriores a GX.18. */
const REQUEST_ROLE: ProofFileRole = 'solicitud_kepler';

/**
 * `[GX.31]` **¿Este archivo respalda que alguien autorizó la salida de dinero?**
 *
 * Son dos, y conviven a propósito: `solicitud_kepler` es el papel que se subía hasta
 * GX.17 y que los expedientes viejos traen; el `comprobante*` es la foto del vale
 * autorizado que la captura toma desde GX.18. Aceptar sólo uno rompe una de las dos
 * mitades del historial — y el que se rompía era el de hoy.
 *
 * ⚠️ No mira `live`: eso lo juzga `faltaParaMandar` al CREAR, que es donde se puede
 * exigir. Acá, con el expediente ya guardado, repetirlo dejaría sin aprobar lo que el
 * propio sistema aceptó — un gasto trabado para siempre, sin nadie que pueda destrabarlo.
 */
/**
 * `[PGP.122]` El índice único de los vales vivos por (sucursal, folio) —`ux_expense_proofs_un_vale_por_solicitud`—
 * traducido: si otro vale vivo ya tiene ese folio, 409 con el motivo, no un 500 (al «Ligar» o al reactivar un rechazado).
 */
function conflictoDeFolio(folio: string | null | undefined) {
  return (e: unknown): never => {
    const err = e as { code?: string; constraint?: string; message?: string };
    if (err?.code === '23505' && /ux_expense_proofs_un_vale_por_solicitud/.test(String(err.constraint ?? err.message ?? ''))) {
      throw new ConflictException(`Ya hay otro vale vivo de la solicitud ${folio ?? ''}: revísalo antes de ligar o reactivar éste`);
    }
    throw e;
  };
}

function tieneRespaldo(f: { role?: unknown; url?: unknown }): boolean {
  const role = String(f?.role || '');
  return !!f?.url && (
    role === REQUEST_ROLE || role.startsWith('comprobante') || role.startsWith('cotizacion')
  );
}

export interface ProofFile {
  role: string; url: string; public_id?: string; kind?: string; name?: string;
  /**
   * `[GX.14]` `true` si la foto salio de la camara abierta en la pantalla, no de un archivo.
   *
   * ⚠️ Es una DECLARACION DEL CLIENTE, no una prueba: quien quiera falsificarla puede.
   * Lo que logra es que la interfaz no ofrezca otro camino y que quien revisa vea de donde
   * salio cada archivo. Volverlo demostrable del lado del servidor exige otra cosa (canal de
   * camara con sesion, o EXIF contra la hora) y NO esta hecho — se declara en vez de aparentar.
   */
  live?: boolean;
  /** Cuando se tomo, en ISO. Lo pone el cliente junto con `live`. */
  captured_at?: string;
  /**
   * `[GX.87]` Sólo en la evidencia adicional (`role: 'adicional'`): por qué se agregó, quién y
   * cuándo. Lo escribe el SERVIDOR, nunca se toma del cliente.
   */
  motivo?: string;
  agregado_por?: string;
  agregado_at?: string;
}

/**
 * Clave de un expediente contra Kepler. **El folio NO alcanza**: en Kepler es único por
 * SUCURSAL, no global. Medido en prod (2026-09-15): de 9,831 solicitudes hay 9,458 folios
 * distintos pero 9,831 pares `(sucursal, folio)` — o sea **373 folios viven en más de una
 * sucursal** (el `0000002` está en cuatro: 00, 02, 03 y 04).
 *
 * Buscar sólo por folio hacía dos daños silenciosos: el indicador del tablero se encendía en
 * la fila de otra plaza, y `lookupSolicitud` tomaba una fila arbitraria — de ahí salen el
 * IMPORTE y el solicitante con los que se cuadra contra Kepler.
 *
 * Se usa `|` como separador porque el folio de Kepler es `[0-9]` con ceros a la izquierda y
 * la sucursal es de 2 dígitos: ninguno de los dos puede contenerlo.
 */
export function proofKey(sucursal: string | null | undefined, folio: string | null | undefined): string {
  return `${(sucursal ?? '').trim()}|${(folio ?? '').trim()}`;
}

/**
 * `[GX.17]` Lo que devuelve `porAprobar()`: los grupos + las filas con sus archivos ya
 * firmados. Se declara en vez de inferirse porque cruza el boundary REST (ADR-052) y es
 * lo que el frontend de Aprobación tipa del otro lado.
 */
export interface ExpedienteParaAprobar extends ExpedientePendiente {
  concepto: string | null;
  forma_pago_detalle: string | null;
  comentarios: string | null;
  created_by: string | null;
  files: ProofFile[];
}

export interface RespuestaPorAprobar extends AgrupadoAprobacion {
  filas: ExpedienteParaAprobar[];
}

/**
 * `[GX.20]` Un expediente del dia, con todo lo que la pantalla necesita para decir **que
 * falta y de quien**. Extiende el de aprobacion: es el mismo expediente, en cualquier etapa.
 */
export interface ExpedienteDelDiaDetallado extends ExpedienteParaAprobar {
  /** El estado crudo de la tabla. La etapa se deriva de el, pero el estado se muestra. */
  status: string;
  etapa: EtapaGasto;
  /** Hora de captura (`HH:MM`, Mexico). El dia ya viene en `created_at`. */
  created_hora: string;
  motivo_rechazo: string | null;
  revision_nota: string | null;
  validated_by: string | null;
  validated_at: string | null;
  /** Este gasto debe llevar evidencia? Derivado de la clasificacion. */
  requiere_evidencia: boolean;
  /** Ya la subieron? Es lo que separa "falta ejercer" de "falta firmar el cierre". */
  tiene_evidencia: boolean;
  /** `[GX.88]` Se aprobó debiendo el comprobante (prefactura o cotización). */
  provisional: boolean;
  /**
   * `[GX.98]` Los departamentos de Kepler de la solicitud, con la parte del importe de cada uno
   * (suman el importe). `[]` = Kepler no le tiene departamento; `null` = no se pudo leer.
   */
  departamentos: DepartamentoDelVale[] | null;
  /** `[GX.116]` Cuántas veces lo editó quien lo capturó (lo manda la firma: D2) y la última edición. */
  ediciones?: number;
  ultima_edicion?: EdicionRegistrada | null;
}

/**
 * `[GX.88]` Un vale de OTRO día que sigue abierto: el renglón de «Atrasados». Es el mismo
 * expediente, más cuánto lleva esperando y qué le falta.
 */
export interface ExpedienteAtrasado extends ExpedienteDelDiaDetallado {
  /** Días de calendario desde que se levantó. `null` = fecha ilegible (no se inventa un 0). */
  dias_atraso: number | null;
  falta: QueFalta;
}

/** `[GX.88]` Una solicitud de Kepler que coincide con la búsqueda y NO tiene vale en la Suite. */
export interface SolicitudSinVale {
  sucursal: string;
  folio: string;
  fecha: string | null;
  importe: number;
  solicitante: string | null;
  beneficiario: string | null;
  concepto: string | null;
  /** Estado en Kepler: `N` sin aplicar, `A` autorizada, `F` aplicada (el dinero salió). */
  estado: string | null;
}

/** `[GX.88]` Lo que devuelve el buscador de gastos. Cruza el boundary REST (ADR-052). */
/**
 * `[GX.95]` Lo que Kepler le asignó a la persona y todavía no tiene vale. `truncado`: hubo más que
 * el tope y la pantalla lo tiene que DECIR (cortar callado es el defecto de `[GX.65]`).
 */
export interface ValesAsignadosRespuesta {
  vales: ValeAsignado[];
  truncado: boolean;
}

/** `[GX.96]` Un vale revisado que espera a Kepler (o un hallazgo), para quien lo puede mover. */
export interface ValeEsperaKepler {
  id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  proveedor: string | null;
  importe: number;
  /**
   * `[PGP.123]` G.UI.2 — Lo que se capturó en el vale. `importe` sale de `finance.v_expense_proofs`, que antepone el
   * saldo de Kepler a lo capturado: en una cancelada ese saldo es 0, y la cola preguntaba «¿salió dinero?» junto a
   * «$0.00» (medido el 2026-11-15: vales de $712.43, $1,500 y $4,600). `null` = no se capturó importe.
   */
  importe_capturado: number | null;
  /** De dónde salió `importe`: `gasto_kepler` · `solicitud_kepler` · `capturado` (la vista lo dice). */
  importe_fuente: string | null;
  created_by: string | null;
  validated_by: string | null;
  /** `[PGP.123]` G.UI.8 — El nombre de quien capturó y de quien revisó, del padrón (`null` = no es un usuario). */
  capturo_nombre: string | null;
  reviso_nombre: string | null;
  /** Cuándo se revisó: desde ahí se cuenta la espera. */
  revisado_at: string | null;
  /** Días desde que se revisó. `null` = la fecha no se pudo leer (no «0»). */
  dias: number | null;
  /** A qué espera; `null` en un hallazgo que ya cerró. */
  espera: EsperaKepler | null;
  /** Cancelada en Kepler DESPUÉS de generar su gasto: alguien confirma si salió dinero. */
  hallazgo: boolean;
  kepler_estado: string | null;
  /**
   * `[PGP.123]` G.9 — Sólo en los autorizados sin gasto: si la Suite lo comprueba sola (G.5) o el motivo y a quién le
   * toca, cómo va su X-A-10 y si en esa base la escritura está abierta. `null` = no se pudo calcular (se dice).
   */
  gasto_kepler?: ComprobacionEnLaCola | null;
  /**
   * `[PGP.123]` G.UI.1d — Sólo en las canceladas: los pagos de Kepler, la forma de pago del vale y la recaptura
   * (`lecturaDeLaCancelada` la dice en llano). `null` = no se pudo calcular (se dice).
   */
  pista_cancelada?: PistaCancelada | null;
  /**
   * `[PGP.123]` G.UI.1e — Sólo en las canceladas: quién cerró el caso, cuándo y qué escribió. `null` = nadie todavía;
   * `undefined` = el servidor no puede guardarlo (falta la migración): la pantalla no ofrece cerrarlo.
   */
  cancelada_revisada?: RevisionDeCancelada | null;
  /**
   * `[PGP.122]` Sólo en los vales que NACIERON en la Suite: cómo va la escritura de su solicitud en Kepler (la misma
   * forma que `kepler-autorizacion`). Sin folio y con esto, la cola dice que Kepler no la tiene y por qué (antes caía
   * en «No se pudo leer su estado en Kepler»: Kepler sí contestó, la rechazó). Ausente = no nació en la Suite, o el
   * servidor no tiene la columna.
   */
  nace_en_la_suite?: KeplerDelVale['nace_en_la_suite'];
}

export interface RespuestaEsperanKepler {
  vales: ValeEsperaKepler[];
  truncado: boolean;
  /** `false` = no hay vistas de Kepler: no se sabe a qué espera nada (no es «nada espera»). */
  medido: boolean;
}

interface FilaEsperaKepler {
  id: string; folio_solicitud: string | null; sucursal: string | null; proveedor: string | null;
  importe: string | number | null; importe_capturado: string | number | null; importe_fuente: string | null;
  created_by: string | null; validated_by: string | null;
  validated_at: string | Date | null; created_at: string | Date | null;
  tiene_gasto: boolean; kepler_estado: string | null; kepler_aplicada: boolean | null;
  capturo_nombre: string | null; reviso_nombre: string | null;
  forma_pago: string | null; kepler_acreedor: string | null; kepler_fecha: string | null;
  /** `[PGP.122]` Sólo si existe la columna (`conSolicitud`): la escritura de la solicitud que nació en la Suite. */
  origen?: string | null; kepler_request_status?: string | null; kepler_request_note?: string | null;
  kepler_request_next_at?: string | Date | null; kepler_request_attempts?: number | string | null;
}

export interface ResultadoBusquedaGastos {
  q: string;
  /** `[GX.103]` Se pidió con la caja vacía: son los últimos gastos, no coincidencias de una búsqueda. */
  recientes: boolean;
  vales: ExpedienteDelDiaDetallado[];
  /** Hay más vales que los que se devolvieron: la pantalla lo dice, no lo calla. */
  vales_truncado: boolean;
  sin_vale: SolicitudSinVale[];
  sin_vale_truncado: boolean;
  /** Desde qué día se buscan solicitudes de Kepler: el primer vale de la Suite. */
  solicitudes_desde: string | null;
}

/**
 * `[GX.68]` Lo que devuelve `detail()`: el expediente con sus archivos ya firmados.
 *
 * Son los campos que el metodo fija de forma explicita, mas los que agrega `conEtapa()`.
 *
 * ⚠️ **La firma del indice es DEUDA DECLARADA, no pereza.** La fila sale de un `first()`
 * tipado `any` y el metodo la derrama con spread; enumerar las ~24 columnas restantes acá
 * seria *afirmar* una forma que el codigo no comprueba — y una forma afirmada de mas miente
 * igual que un `any`. Lo verificable se declara; lo demas se marca como lo que es. El
 * espejo de esta forma en el frontend (`ExpenseProofDetail`) tendria que converger a
 * `libs/contracts`: queda como deuda con nombre (ADR-052/056).
 */
export interface ExpedienteDetalle {
  id: string;
  status: string;
  importe: number;
  monto_ocr: number | null;
  requiere_evidencia: boolean;
  files: ProofFile[];
  /** `false` = hay archivos pero no se pueden servir. NO es «no adjuntaron nada». */
  storage_ok: boolean;
  created_by?: string | null;
  evidencia_por?: string | null;
  /** Lo que agrega `conEtapa()` y las columnas de la fila. Ver la nota de arriba. */
  [extra: string]: unknown;
}

/**
 * `[GX.69]` Una fila del vale leída de `finance.v_expense_proofs` — sólo lo que las lecturas
 * piden. `importe` es el de Kepler (saldo del gasto, o la solicitud si aún no hay gasto); pg lo
 * entrega como texto, por eso `string | number`. `files` llega como JSON crudo o ya parseado.
 */
interface ValeLeido {
  id?: string;
  status?: string;
  folio_solicitud: string | null;
  sucursal?: string | null;
  files: string | ProofFile[] | null;
  importe: string | number | null;
  provisional?: boolean | null;
  clasificacion?: string | null;
  comprobacion_nota?: string | null;
  tiene_comprobacion?: boolean | null;
  monto_ocr?: string | number | null;
  created_by?: string | null;
  evidencia_por?: string | null;
}

/**
 * Un renglon de `finance.v_expense_proofs` tal como lo traen `columnasDelDia()`: el dia, los
 * atrasados y el buscador leen la misma forma y la arma `detallarDelDia()`.
 */
interface FilaDelDiaCruda {
  id: string; folio_solicitud: string | null; sucursal: string | null;
  fecha_gasto: string | null; created_dia: string; created_hora: string;
  departamento: string | null; proveedor: string | null; clasificacion: string | null;
  forma_pago: string | null; forma_pago_detalle: string | null;
  files: string | ProofFile[] | null; comentarios: string | null;
  created_by: string | null; importe: string | number; status: string;
  motivo_rechazo: string | null; revision_nota: string | null;
  validated_by: string | null; validated_at: string | Date | null;
  provisional: boolean | null;
}

/** `[GX.20]` Lo que devuelve `delDia()`. Cruza el boundary REST (ADR-052), asi que se declara. */
export interface RespuestaDelDia extends ParticionDelDia {
  /** El dia que se esta mirando (`YYYY-MM-DD`, Mexico). */
  fecha: string;
  es_hoy: boolean;
  /** Hoy en Mexico, para que la pantalla no lo calcule con el reloj del navegador. */
  hoy: string;
  /** La fecha que pidieron cuando era ilegible y se cayo a hoy. `null` = todo en orden. */
  fecha_pedida: string | null;
  filas: ExpedienteDelDiaDetallado[];
  /** Los grupos por departamento de lo que espera decision ESE dia (la bandeja de entrada). */
  entrada: AgrupadoAprobacion;
  /**
   * `[GX.67]` El dia que se mira toco el tope de `limit`.
   * ⛔ Nunca se lee como "no hay mas": una lista truncada en silencio es trabajo invisible.
   */
  entrada_truncada: boolean;
  /**
   * `[GX.88]` **Los atrasados**: vales de OTRO dia que siguen abiertos (sin firmar, con el
   * comprobante por revisar o aprobados esperando su evidencia), del mas viejo al mas nuevo.
   * Reemplaza a `entrada_de_otros_dias`: lo viejo ya no se mezcla con lo de hoy en la bandeja.
   */
  atrasados: ExpedienteAtrasado[];
  /** El total real de los atrasados (no sólo los que se devolvieron). */
  atrasados_total: { n: number; monto: number };
  /** `atrasados` toco el tope: hay mas. Se dice, no se calla. */
  atrasados_truncada: boolean;
  /** `[GX.98]` Los atrasados que llegaron, agrupados por su departamento de Kepler. */
  atrasados_por_departamento: GrupoAprobacion[];
}

/** Lo que el tablero necesita saber de un folio sin abrir el expediente. */
export interface ProofByFolio {
  /**
   * `[GX.55]` Aprobado **debiendo** el comprobante (entro con cotizacion o prefactura). Es lo
   * que habilita subir la factura despues, sin importar la clasificacion del gasto.
   */
  provisional?: boolean;
  id: string;
  status: string;
  /** ¿Está la evidencia del gasto (factura/ticket)? Obligatoria salvo no_comprobable. */
  comprobante: boolean;
  /** ¿Está la solicitud firmada? Aporta la firma, no los datos. */
  solicitud: boolean;
  /** Naturaleza del gasto: fiscal / no_fiscal_comprobable / no_comprobable. `null` = sin clasificar. */
  clasificacion: string | null;
  /** Derivado de la clasificación: ¿este gasto debe llevar evidencia adjunta? */
  requiere_evidencia: boolean;
  /** (XA1001, dormante) Lo declaraba quien valida. `null` = nadie lo dijo. */
  tiene_comprobacion: boolean | null;
  comprobacion_nota: string | null;
}

export interface CreateExpenseProofDto {
  solicitante?: string;
  departamento?: string;
  departamento_code?: string;
  sucursal?: string;
  fecha_gasto?: string;
  folio_solicitud?: string;
  proveedor?: string;
  importe?: number;
  comentarios?: string;
  /** Naturaleza del gasto — decide si la evidencia es obligatoria (ver ExpenseClasificacion). */
  clasificacion?: string;
  /** `[GX.14]` Cómo se pagó: id del catálogo cerrado (`FORMAS_PAGO`). Obligatorio. */
  forma_pago?: string;
  /** `[GX.14]` El dato que pide la forma elegida (caja, últimos 4, referencia, cheque). */
  forma_pago_detalle?: string;
  files?: ProofFile[];
  // `[GX.32]` Se fueron `monto_ocr`, `subtotal_ocr` y `receipt_legible`: los mandaba la
  // vista previa por visión, que ya no existe. Un campo del borde que nadie llena es un
  // contrato que miente — el siguiente que lo lea va a creer que trae algo.
}

/**
 * `[GX.39]` La fila cruda del listado. Estaba tipada `any` — y el `any` no es cosmetico aca:
 * es la fila que despues entra a `conEtapa()`, que decide si un gasto dice «ejercido». Con
 * `any`, un `folio_solicitud` mal escrito compila y la etapa sale `sin_medir` para todos sin
 * que nada se queje.
 */
interface FilaDeGasto {
  status?: string;
  folio_solicitud?: string | null;
  sucursal?: string | null;
  importe?: unknown;
  monto_ocr?: unknown;
  files?: unknown;
  [k: string]: unknown;
}

/** `files` viaja como jsonb: knex lo entrega ya parseado o como texto, segun el driver. */
function archivosDe(v: unknown): ProofFile[] {
  if (typeof v === 'string') { try { return JSON.parse(v || '[]') as ProofFile[]; } catch { return []; } }
  return Array.isArray(v) ? (v as ProofFile[]) : [];
}

/**
 * `[GX.49]` La solicitud de Kepler tal como la devuelve el lookup exacto. Es el mismo contrato
 * que consume `pick()` en la pantalla de captura: si se le quita un campo, el vale abre a
 * medias y la pantalla no se queja.
 */
export interface SolicitudKepler {
  folio: string;
  sucursal: string | null;
  beneficiario: string | null;
  solicitante: string | null;
  concepto: string | null;
  estado: string | null;
  rfc: string | null;
  autoriza: string | null;
  referencia: string | null;
  cuenta_clave: string | null;
  usuario: string | null;
  fecha: string | null;
  importe: number;
  iva: number;
}

export interface ListExpenseProofsQuery {
  status?: string;
  folio_solicitud?: string;
  search?: string;
  from?: string;
  to?: string;
  /** Sólo lo que capturó este usuario (para la vista del capturista). */
  mine?: string;
  /**
   * `[GX.27]` Un día de calendario **de México** (`YYYY-MM-DD`).
   *
   * ⚠️ Es distinto de `from`/`to`, que comparan `created_at` contra un string suelto y por eso
   * arrastran el corrimiento de zona: `'2026-09-26'` es medianoche **UTC**, o sea las 18:00 del
   * 25 en México. Para «lo del día 26» eso mete seis horas del día anterior y pierde seis del
   * propio. `dia` se resuelve como rango en hora de México.
   */
  dia?: string;
  limit?: number;
}

/**
 * `[GX.64]` Traduce la falla del bucket a algo que una persona pueda accionar.
 *
 * Cada rama dice **qué hacer**, no sólo qué pasó: reintentar sirve para una caída de red y
 * NO sirve para una credencial mala, y mandar a reintentar algo que no se arregla
 * reintentando es peor que no decir nada (la lección de `[GX.37]`).
 */
function motivoDeAlmacenamiento(e: unknown): string {
  // `Object()` en vez de una asercion de tipo, y NO es cosmetico: `subida-declara-el-motivo.spec.ts`
  // extrae ESTE cuerpo del archivo y lo corre con `new Function`, o sea como JavaScript puro.
  // Un `as X` o un `const err: X` adentro lo revienta con `Unexpected token ':'`. La firma SI
  // puede llevar tipo (la prueba la recorta); el cuerpo no.
  const err = Object(e ?? {});
  const code = String(err.Code || err.code || err.name || '');
  const msg = String(err.message || '');
  const http = Number(err.$metadata?.httpStatusCode || err.statusCode || 0);

  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|socket hang up|fetch failed/i.test(code + ' ' + msg)) {
    return 'no se pudo conectar con el almacenamiento. Avisa a Sistemas: no se arregla reintentando.';
  }
  if (/NoSuchBucket/i.test(code)) return 'el bucket de archivos no existe. Es configuración: avisa a Sistemas.';
  if (/InvalidAccessKeyId|SignatureDoesNotMatch|AccessDenied/i.test(code) || http === 403) {
    return 'el almacenamiento rechazó las credenciales. Es configuración: avisa a Sistemas.';
  }
  if (/EntityTooLarge/i.test(code) || http === 413) return 'el archivo es demasiado grande para el almacenamiento.';
  // Lo que no se reconoce se DECLARA con su nombre tecnico, que es mas que nada (ADR-056).
  return code ? `falló el almacenamiento (${code}).` : 'falló el almacenamiento, sin causa declarada.';
}

@Injectable()
export class ExpenseProofsService {
  private readonly logger = new Logger(ExpenseProofsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cloudinary: CloudinaryService,
    private readonly storage: ObjectStorageService,
    // `[GX.33]` Vuelve el lector, pero **sólo para avisar**: ver `leerParaAvisar()`.
    private readonly ocr: LlmExtractorService,
    @Optional() private readonly gateway?: ExpenseProofsGateway,
    /**
     * `[GX.26]` El canal que llega a la CAMPANA de quien levanto el gasto. `@Optional`
     * como manda el port: si no hay binding, la decision se guarda igual y el aviso no
     * sale -- nunca al reves.
     */
    @Optional() @Inject(FINANCE_NOTIFIER_PORT) private readonly notifier?: FinanceNotifierPort,
    /**
     * `[PGP.79]` Autoriza en Kepler la solicitud del vale firmado. `@Optional` y al FINAL: sin el
     * binding la firma se guarda igual y Kepler no se toca — nunca al revés.
     */
    @Optional() private readonly autorizacionKepler?: KeplerAutorizacionGastoAdapter,
    /**
     * `[PGP.122]` Escribe en Kepler la solicitud que nació en la Suite, al firmarla. `@Optional` y al FINAL,
     * como el de arriba: sin el binding la firma se guarda igual y Kepler no se toca.
     */
    @Optional() private readonly solicitudGasto?: SolicitudGastoService,
    /**
     * `[PGP.123]` Comprueba en Kepler el gasto (X-A-10) del vale que queda validado. `@Optional` y al FINAL, como los
     * de arriba: sin el binding el vale se valida igual y Kepler no se toca.
     */
    @Optional() private readonly comprobacionGasto?: ComprobacionGastoService,
  ) {}

  /** Aviso WS al autorizador (best-effort; nunca rompe la operación). */
  private emit(action: 'captured' | 'validated' | 'rejected',
    row: { folio_solicitud: string; status?: string | null; solicitante?: string | null; importe?: number | null; sucursal?: string | null },
    actor?: string): void {
    try {
      const tenantId = this.tenantCtx.requireTenantId();
      this.gateway?.emitChange(tenantId, {
        action, folio_solicitud: row.folio_solicitud, status: row.status ?? null,
        solicitante: row.solicitante ?? null, sucursal: row.sucursal ?? null,
        importe: row.importe == null ? null : Number(row.importe), actor: actor ?? null,
      });
    } catch { /* el aviso no debe tumbar la operación */ }
  }

  /**
   * `[GX.26]` **El aviso a QUIEN LEVANTO el gasto.**
   *
   * El `emit` de arriba avisa al AUTORIZADOR que llego algo. Este es el camino de vuelta:
   * la persona que tomo la foto mandó el vale y se quedo sin saber en que quedo. Ahora le
   * llega a su campana cuando se aprueba o se rechaza, con el motivo si lo hubo.
   *
   * ⚠️ Va a SU cuarto, no al del tenant: «tu vale fue rechazado» es de una persona, y
   * mandarselo a los 166 seria ruido para 165 y una fuga para el dueño.
   *
   * ⛔ Los expedientes que entraron por LINK no tienen a quien avisarle: su `created_by`
   * es `link:<quien firmo>`, que no es un usuario de la app. Se DECLARA en el log en vez
   * de intentar adivinar a quien mandarselo.
   */
  private avisarAlSolicitante(
    decision: 'aprobado' | 'rechazado',
    row: { folio_solicitud?: string | null; created_by?: string | null; proveedor?: string | null;
           importe?: number | null; motivo_rechazo?: string | null },
  ): void {
    try {
      const quien = String(row.created_by || '').trim();
      if (!quien) return;
      if (quien.startsWith('link:')) {
        this.logger.debug(`sin aviso: ${row.folio_solicitud} lo levanto un link (${quien}), no un usuario`);
        return;
      }
      const tenantId = this.tenantCtx.requireTenantId();
      const folio = row.folio_solicitud || 'sin folio';
      const monto = row.importe == null ? '' : ` · $${Number(row.importe).toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
      const aprobado = decision === 'aprobado';
      void this.notifier?.notify?.(tenantId, {
        key: `vale_${decision}:${folio}`,
        type: 'vale_resuelto',
        severity: aprobado ? 'info' : 'warn',
        title: aprobado ? `Aprobaron tu vale ${folio}` : `Rechazaron tu vale ${folio}`,
        message: aprobado
          ? `${row.proveedor || 'Sin proveedor'}${monto}`
          : `${row.proveedor || 'Sin proveedor'}${monto} — ${row.motivo_rechazo || 'sin motivo declarado'}`,
        route: '/finanzas/gastos-historial',
        para_usuario: quien,
        data: { folio_solicitud: folio, decision, importe: row.importe ?? null },
      });
    } catch { /* el aviso no debe tumbar la decision */ }
  }

  /**
   * `[GX.29]` Lee el vale + el estado que Kepler le puso, que es lo que las reglas de
   * reapertura necesitan. Dos viajes y no un JOIN porque `analytics.expense_requests` es
   * una VISTA sobre el ODS y cruzarla con la tabla sale caro (medido en GX.15: >90 s).
   */
  private async valeParaReabrir(trx: Knex.Transaction, id: string): Promise<ValeParaReabrir | null> {
    // `[GX.115]` Un borrado no se reabre: se restaura (vuelve a `recibida` sin pasar por la reapertura).
    const v = await trx('finance.expense_proofs').where({ id }).whereNull('deleted_at')
      .first('id', 'status', 'validated_by', 'created_by', 'folio_solicitud', 'sucursal');
    if (!v) return null;
    let estadoKepler: string | null = null;
    if (v.folio_solicitud) {
      const sol = await trx('analytics.expense_requests')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), folio: v.folio_solicitud })
        .modify((qb: Knex.QueryBuilder) => { if (v.sucursal) qb.where('sucursal', v.sucursal); })
        .first('estado');
      estadoKepler = sol?.estado ?? null;
    }
    return { ...v, estado_kepler: estadoKepler };
  }

  /**
   * `[GX.29]` **El capturista pide que le reabran su vale.**
   *
   * No lo reabre: deja una solicitud que decide quien lo aprobo. Vive en
   * `finance.proposed_actions`, el molde que ya existia para «alguien propone, otro
   * decide, nada se ejecuta solo» — no se invento una tabla para lo mismo.
   */
  async solicitarReapertura(id: string, actor: string, motivo: string): Promise<SolicitudReaperturaCreada> {
    const tenantId = this.tenantCtx.requireTenantId();
    const razon = String(motivo || '').trim();
    if (razon.length < 10) throw new BadRequestException('Cuenta en una frase qué vas a agregar: quien autoriza decide con eso.');
    return this.tk.run(async (trx) => {
      const vale = await this.valeParaReabrir(trx, id);
      const v = puedePedirReapertura(vale, actor);
      if (!v.puede) throw new BadRequestException(v.explicacion);

      // Una sola solicitud viva por vale: pedirlo tres veces no lo hace mas urgente, y le
      // llena la bandeja a quien decide con el mismo caso repetido.
      const yaHay = await trx('finance.proposed_actions')
        .where({ tenant_id: tenantId, kind: KIND_REAPERTURA, estado: 'pending_approval' })
        .whereRaw("payload->>'proof_id' = ?", [id]).first('id');
      if (yaHay) throw new BadRequestException('Ya hay una solicitud esperando respuesta para este vale.');

      const [row] = await trx('finance.proposed_actions').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        kind: KIND_REAPERTURA,
        titulo: `Reabrir el vale ${vale!.id}`,
        descripcion: razon,
        payload: JSON.stringify({ proof_id: id, aprobador: vale!.validated_by, solicita: actor }),
        estado: 'pending_approval',
        origen: 'humano',
        created_by: actor || null,
      }).returning(['id']);

      // Le llega a QUIEN APROBO, a su campana. No al area: es su firma la que se toca.
      void this.notifier?.notify?.(tenantId, {
        key: `reapertura:${id}`,
        type: 'vale_resuelto',
        severity: 'warn',
        title: 'Te piden reabrir un vale que aprobaste',
        message: razon,
        route: '/finanzas/aprobacion-gastos',
        para_usuario: vale!.validated_by || '',
        data: { proof_id: id, solicitud_id: row.id },
      });
      this.logger.log(`reapertura solicitada para ${id} por ${actor} → decide ${vale!.validated_by}`);
      return { id: row.id, estado: 'pending_approval' };
    });
  }

  /** `[GX.29]` Las solicitudes de reapertura que le toca decidir a ESTA persona. */
  async reaperturasPendientes(actor: string): Promise<ReaperturaPendiente[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!String(actor || '').trim()) return [];
    return this.tk.run(async (trx) => trx('finance.proposed_actions as a')
      .join('finance.v_expense_proofs as p', trx.raw("p.id::text = a.payload->>'proof_id'"))
      .where({ 'a.tenant_id': tenantId, 'a.kind': KIND_REAPERTURA, 'a.estado': 'pending_approval' })
      .where('p.validated_by', actor)
      .orderBy('a.created_at', 'desc')
      .select('a.id', 'a.descripcion as motivo', 'a.created_by as solicita', 'a.created_at',
        'p.id as proof_id', 'p.folio_solicitud', 'p.proveedor', 'p.status',
        trx.raw('p.importe::numeric AS importe')));
  }

  /**
   * `[GX.29]` **Quien aprobo decide.** Si acepta, el vale vuelve a la bandeja del dia.
   *
   * ⛔ Vuelve el MISMO expediente, con `vuelta + 1` — no se crea uno nuevo. Un registro
   * nuevo contaria ese dinero dos veces en el total del dia, en el historial y en lo que
   * se le reporta a Direccion, y duplicaria el folio de Kepler de este lado.
   *
   * ⛔ Y vuelve a `recibida`, que es el estado que la bandeja ya lista: se ve como algo
   * nuevo que atender sin inventar un sexto estado que todas las consultas tendrian que
   * aprender. Al agregar la evidencia hay que autorizarlo otra vez, que es el pedido.
   */
  async decidirReapertura(solicitudId: string, actor: string, aprueba: boolean, nota?: string): Promise<ReaperturaDecidida> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const sol = await trx('finance.proposed_actions')
        .where({ id: solicitudId, tenant_id: tenantId, kind: KIND_REAPERTURA, estado: 'pending_approval' })
        .first('id', 'payload', 'descripcion', 'created_by');
      if (!sol) throw new BadRequestException('Esa solicitud ya no está esperando respuesta.');
      const payload = typeof sol.payload === 'string' ? JSON.parse(sol.payload || '{}') : (sol.payload || {});
      const proofId = String(payload.proof_id || '');

      const vale = await this.valeParaReabrir(trx, proofId);
      const v = puedeAutorizarReapertura(vale, actor);
      if (!v.puede) throw new BadRequestException(v.explicacion);

      await trx('finance.proposed_actions').where({ id: solicitudId }).update({
        estado: aprueba ? 'approved' : 'rejected',
        decided_by: actor || null, decided_at: trx.fn.now(),
        resultado: String(nota || '').trim() || null, updated_at: trx.fn.now(),
      });

      if (aprueba) {
        await trx('finance.expense_proofs').where({ id: proofId }).update({
          status: 'recibida',
          vuelta: trx.raw('COALESCE(vuelta, 1) + 1'),
          reabierto_por: actor || null, reabierto_at: trx.fn.now(),
          reapertura_motivo: sol.descripcion || null,
          updated_at: trx.fn.now(),
        });
      }

      void this.notifier?.notify?.(tenantId, {
        key: `reapertura_resuelta:${proofId}`,
        type: 'vale_resuelto',
        severity: aprueba ? 'info' : 'warn',
        title: aprueba ? 'Te reabrieron el vale' : 'No te reabrieron el vale',
        message: aprueba
          ? 'Agrega la evidencia y mándalo otra vez: hay que autorizarlo de nuevo.'
          : (String(nota || '').trim() || 'Sin motivo declarado.'),
        route: '/finanzas/gastos',
        para_usuario: String(sol.created_by || ''),
        data: { proof_id: proofId },
      });
      this.logger.log(`reapertura ${aprueba ? 'concedida' : 'negada'} para ${proofId} por ${actor}`);
      return { proof_id: proofId, reabierto: aprueba };
    });
  }

  /**
   * Catálogo canónico de departamentos = dimensión `dpto` del ERP
   * (analytics.expense_entries), deduplicada por código y sin ruido. Cada uno con
   * su `sucursal` derivada del código (o "Oficinas / Corporativo").
   */
  async departamentos(): Promise<{ code: string; nombre: string; sucursal: string }[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const rows = await trx
        .with('ranked', (qb) => {
          qb.from('analytics.expense_entries')
            .where('tenant_id', tenantId)
            .whereNotNull('dpto').whereNotNull('dpto_nombre')
            .whereNot('dpto', 'S/A')
            .whereRaw(`dpto_nombre NOT ILIKE '%NO USAR%'`)
            .whereRaw(`dpto_nombre NOT ILIKE 'TRASPASO%'`)
            .whereRaw(`dpto_nombre NOT ILIKE 'SIN ASIGNAR%'`)
            .groupBy('dpto', 'dpto_nombre')
            .select('dpto', 'dpto_nombre', trx.raw('COUNT(*) AS n'),
              trx.raw('row_number() OVER (PARTITION BY dpto ORDER BY COUNT(*) DESC) AS rn'));
        })
        .from('ranked').where('rn', 1)
        .orderBy('dpto_nombre')
        .select('dpto AS code', 'dpto_nombre AS nombre');
      return rows.map((r: any) => ({ code: r.code, nombre: r.nombre, sucursal: this.deriveSucursal(r.code) }));
    });
  }

  /** Plaza/sucursal a partir del código dpto Kepler `1-RR-SS-XX`. Corporativo → "Oficinas / Corporativo". */
  private deriveSucursal(code: string): string {
    const seg = String(code || '').split('-');
    const rr = seg[1] || '';
    if (['09', '10', '11', '90'].includes(rr)) return 'Oficinas / Corporativo';
    if (rr === '08') return 'CEDIS / Logística';
    const PLAZA: Record<string, string> = {
      '10': 'Padre Hidalgo', '40': 'Ocho Esquinas', '42': 'La Piedad Abastos', '44': 'Yurécuaro',
      '30': 'Morelia Abastos', '32': 'Morelia Madero', '35': 'Bodega Casahuates', '88': 'Deliciate',
      '50': 'Canindo', '54': 'Zamora Centro', '53': 'Zamora Centro',
    };
    // seg[2] normal (1-RR-SS-XX); fallback para códigos malformados tipo "142-00" (seg[0]="142" → "42").
    return PLAZA[seg[2] || ''] || PLAZA[(seg[0] || '').replace(/^1/, '')] || 'Otra';
  }

  /**
   * Sube UN archivo a Cloudinary (comprobante/solicitud/evidencia). Se llama una
   * vez por archivo para no rebasar el límite de body (hasta 6 × 20MB por form, `[GX.79]`).
   */
  async uploadFile(dataUri: string, role: string, sello?: { live?: boolean; captured_at?: string }): Promise<ProofFile> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!dataUri) throw new BadRequestException('archivo requerido');
    if (!PROOF_FILE_ROLES.includes(role as ProofFileRole)) throw new BadRequestException(`role inválido: ${role}`);
    try {
      const f = await this.storage.putFile(dataUri, `finance/${tenantId}/expense-proofs`);
      // [GX.14] El sello viaja CON el archivo, no en una tabla aparte: quien revisa abre el
      // expediente y ve de donde salio cada foto sin tener que cruzar nada.
      // `[GX.33]` El tipo se deduce del ARCHIVO, no del almacenamiento. `putFile` sólo
      // distingue pdf/imagen, así que un `.docx` volvía como `image` y el visor lo pintaba
      // con `<img>`: un recuadro roto que se lee como «el archivo no existe».
      const out: ProofFile = { role, url: f.key, public_id: f.key, kind: tipoDeArchivo(dataUri) };
      if (sello?.live === true) { out.live = true; out.captured_at = sello.captured_at || new Date().toISOString(); }
      return out;
    } catch (e: any) {
      if (e?.status === 400) throw e; // "no configurado"
      this.logger.error(`fallo subiendo ${role}: ${e?.name || ''} ${e?.message || e}`);
      /**
       * `[GX.64]` **El motivo real viaja. Antes se tragaba.**
       *
       * Acá se devolvía `'no se pudo subir el archivo'` para CUALQUIER falla del bucket, y
       * el cliente le antepone su propio «No se pudo subir el archivo (…)». Resultado en
       * pantalla, reportado por el usuario:
       *
       *     No se pudo subir el archivo («WhatsApp Image … .jpeg»): no se pudo subir el archivo
       *
       * La misma frase dos veces y cero información. `[GX.37]` ya había hecho que el motivo
       * del servidor VIAJE hasta la pantalla — pero el servidor no estaba poniendo ninguno,
       * así que el canal existía y llegaba vacío.
       *
       * ⛔ No se reproduce reiniciando: el log guarda la causa y la pantalla no, así que
       * diagnosticarlo exige acceso al servidor. Con el motivo a la vista, una captura
       * alcanza.
       *
       * ⚠️ Se nombra la CLASE de falla, no se vuelca el error crudo: un mensaje de S3 trae
       * el endpoint y el bucket, y eso no tiene por qué llegar a la pantalla de nadie.
       */
      throw new BadRequestException(`no se pudo subir el archivo — ${motivoDeAlmacenamiento(e)}`);
    }
  }

  /**
   * `[GX.33]` **La visión vuelve, y esta vez sólo AVISA.**
   *
   * ## El contrato, que es lo que cambió
   * Antes decidía: si el monto cuadraba, el expediente cerraba solo en `validada` y
   * quedaba firmado `validated_by: 'Claude Vision'`. Eso se retiró en `[GX.32]` y **no
   * vuelve**. Lo que vuelve es la lectura, con tres reglas duras:
   *
   *   1. **Nunca decide el estado.** Quién cierra y en qué estado lo sigue resolviendo
   *      una persona; esto sólo escribe una leyenda.
   *   2. **Nunca frena.** Si no hay API key, si el archivo no se puede leer, si el modelo
   *      falla o si lo que subieron no es una imagen — el gasto se manda igual. Cualquier
   *      excepción se traga acá: pedido explícito del usuario.
   *   3. **Lo que no pudo leer se DECLARA.** No devuelve `null` en silencio: dice «no se
   *      pudo leer» para que quien autoriza sepa que nadie miró ese número (ADR-056).
   *
   * ⚠️ Corre FUERA de la transacción: es I/O de segundos contra un modelo.
   */
  private async leerParaAvisar(files: ProofFile[], esperado: number): Promise<string | null> {
    const comp = files.find((f) => String(f.role).startsWith('comprobante') && f.url);
    if (!comp) return null;                       // sin comprobante no hay nada que leer
    if (!process.env.ANTHROPIC_API_KEY) return null;  // sin lector no se inventa un aviso
    // Sólo se le pide a una imagen o a un PDF. Un `.docx` no es ilegible: es otra cosa.
    if (comp.kind && comp.kind !== 'image' && comp.kind !== 'pdf') return null;
    try {
      const key = comp.public_id || comp.url || '';
      const dataUri = key ? await this.storage.getDataUri(key) : null;
      if (!dataUri) return AVISO_ILEGIBLE;
      const m = /^data:([^;,]+)[;,]/.exec(dataUri);
      const mediaType = (m ? m[1] : 'image/jpeg').toLowerCase();
      const f = await this.ocr.extractExpenseReceipt(dataUri.replace(/^data:[^,]*,/, ''), mediaType as never);
      const legible = f.legible && (f.total != null || f.subtotal != null);
      if (!legible) return AVISO_ILEGIBLE;
      if (!(esperado > 0)) return null;           // sin importe esperado no hay con qué comparar
      const tol = Math.max(1, Math.abs(esperado) * 0.01);  // $1 o 1%, para redondeo e IVA
      const candidatos = [f.total, f.subtotal].filter((v): v is number => v != null && Number.isFinite(v));
      if (candidatos.some((v) => Math.abs(v - esperado) <= tol)) return null;  // cuadra: sin ruido
      const usado = candidatos[0] ?? null;
      return `⚠ El comprobante dice ${money(usado)} y la solicitud ${money(esperado)}`
        + ` (difieren ${money(Math.abs((usado ?? 0) - esperado))}). Revísalo antes de autorizar.`;
    } catch (e) {
      // ⛔ Que la visión falle NO puede impedir levantar un gasto. Se declara y sigue.
      this.logger.warn(`visión falló (el gasto sigue): ${(e as Error)?.message || e}`);
      return AVISO_ILEGIBLE;
    }
  }

  /**
   * `[GX.32]` **Acá vivía el cuadre por visión, y se retiró por pedido del usuario.**
   *
   * Eran cuatro piezas: `tolerancia()` ($1 o 1% del importe), `montoCuadra()` (total o
   * subtotal contra la solicitud), `serverReadReceipt()` (Claude Vision releía en el
   * servidor el comprobante ya subido, para no confiar en el `monto_ocr` del cliente) y
   * `validatePhoto()` (la vista previa «cuadra / en revisión» que el front mostraba al
   * adjuntar la foto).
   *
   * ⛔ Se van **enteras**, no se dejan muertas: un método sin quien lo llame se lee como
   * que el mecanismo sigue vivo, y el siguiente que pase lo vuelve a cablear.
   *
   * ⚠️ Lo que NO se fue: las columnas `monto_ocr`, `monto_match` y `revision_nota`. Hay
   * expedientes cerrados con esos números y borrarlas reescribiría el historial — se
   * conservan, dejan de escribirse, y el módulo hermano `expense-comprobaciones` (GX.8)
   * mantiene su propio `validate-photo`, que es otra pantalla y no se tocó.
   */
  /** Alta del expediente de gasto (con los archivos ya subidos vía uploadFile). */
  async create(dto: CreateExpenseProofDto, actor?: string) {
    this.tenantCtx.requireTenantId();
    const req = (v?: string) => (v || '').trim();
    const folioSolicitud = req(dto.folio_solicitud);
    const files = Array.isArray(dto.files) ? dto.files.filter((f) => f && f.url && f.role) : [];
    if (!folioSolicitud) throw new BadRequestException('folio de la solicitud requerido');

    // Clasificación del gasto: decide si la evidencia (factura/ticket) es obligatoria.
    const clasificacion = req(dto.clasificacion) as ExpenseClasificacion | '';
    if (!clasificacion || !EXPENSE_CLASIFICACIONES.includes(clasificacion as ExpenseClasificacion)) {
      throw new BadRequestException('clasificación del gasto requerida (fiscal / no_fiscal_comprobable / no_comprobable)');
    }
    const llevaEvidencia = requiereEvidencia(clasificacion);
    const motivo = req(dto.comentarios);

    // La solicitud ya subida a Kepler ES la fuente de verdad: trae solicitante,
    // beneficiario, sucursal, fecha e importe. Pedirlos otra vez en el formulario era
    // hacer teclear lo que el sistema ya sabe —y abría la puerta a que la captura
    // contradiga a Kepler—. Lo que de verdad falta aportar es la evidencia.
    // Lo que venga en el DTO sigue mandando: permite capturar una solicitud que todavía
    // no llegó por el feed.
    const sol = await this.lookupSolicitud(folioSolicitud, req(dto.sucursal));
    const solicitante = req(dto.solicitante) || req(sol?.solicitante) || actor || '';
    const proveedor = req(dto.proveedor) || req(sol?.beneficiario);
    // `departamento` solo servía para derivar la sucursal; si la solicitud ya la trae,
    // exigirlo era un trámite. Se guarda la sucursal, que es el dato que importa.
    const sucursal = req(dto.sucursal) || req(sol?.sucursal);
    const departamento = req(dto.departamento) || (sucursal ? `Sucursal ${sucursal}` : '');
    if (!solicitante) throw new BadRequestException('solicitante requerido (no vino en la solicitud ni en el formulario)');
    if (!proveedor) throw new BadRequestException('proveedor requerido (no vino en la solicitud ni en el formulario)');
    if (!departamento) throw new BadRequestException('departamento o sucursal requerido');

    // `[GX.31]` **El respaldo de la salida de dinero sigue siendo obligatorio — cambió
    // cuál es.** Hasta GX.17 era el archivo `solicitud_kepler`, que se subía en un paso
    // propio. GX.18 retiró ese paso por pedido del usuario y lo reemplazó por la FOTO EN
    // VIVO del vale autorizado, que ahora se toma en los tres tipos de gasto.
    //
    // ⛔ El candado viejo quedó en pie y **dejó la captura inutilizable**: ninguna
    // pantalla adjuntaba ya ese rol, así que todo POST moría en este 400. Medido contra
    // la API con exactamente lo que manda hoy la captura.
    //
    // ⚠️ Y su reemplazo NO estaba cubierto: `faltaParaMandar` sólo exige la foto cuando
    // `exige_evidencia` es true, y GX.19 fija la captura en `no_comprobable` — o sea que
    // quitar el candado a secas dejaba crear un gasto SIN NINGÚN documento. Por eso la
    // foto se exige ahora SIEMPRE (ver `exige_evidencia: true` abajo), y no por la
    // clasificación: lo que la clasificación decide es qué CLASE de papel es, no si hay.
    //
    // Los expedientes viejos conservan su `solicitud_kepler` y se siguen aprobando: las
    // puertas de `approve()` y `validate()` aceptan cualquiera de los dos respaldos.
    // GX.11 — la EVIDENCIA vuelve a exigirse en la captura. El diseño de «dos momentos»
    // (mig 20260827120000) la difería hasta después de aprobar, y existía para el caso
    // *pedir dinero → gastar → comprobar*. Decisión del PM (2026-09-15): acá el expediente
    // SIEMPRE se captura después de gastar, así que el ticket ya existe al capturar y
    // diferirlo sólo creaba expedientes a medias esperando a alguien.
    //
    // `addEvidence()` y el estado 'aprobada' se conservan: hay expedientes en prod parados
    // en ese punto y quitarlos los dejaría sin forma de cerrarse.
    if (llevaEvidencia && !files.some((f) => String(f.role).startsWith('comprobante'))) {
      throw new BadRequestException('falta la evidencia del gasto (el ticket o la factura)');
    }
    // `[GX.57]` Acá vivía `if (!llevaEvidencia && !motivo) throw …` — el motivo exigido SÓLO
    // al gasto no comprobable. Se retiró porque la regla se mudó entera a `faltaParaMandar()`,
    // donde ahora el concepto es obligatorio SIEMPRE (pedido del usuario) y la lee también el
    // botón de la pantalla. Un `if` suelto acá volvería a ser la segunda copia que se separa.

    // [GX.14] LA COMPUERTA. Las dos cosas que quien gastó tiene que aportar y que Kepler no
    // pide: cómo se pagó, y la foto TOMADA EN VIVO. La regla no se escribe acá — vive en
    // `faltaParaMandar()` (libs/contracts), que es la MISMA que enciende el botón del frontend.
    // Escrita dos veces, se separan: es el defecto que ADR-056 midió ocho veces.
    //
    // Que el botón esté apagado no es un control, es una cortesía. El control es este 400.
    const formaPago = req(dto.forma_pago);
    // `[GX.74]` Varios renglones, uno por línea. Se normaliza con la MISMA función del contrato
    // que usan la pantalla y el visor: sin renglones vacíos ni espacios sobrantes.
    const formaPagoDetalle = unirDetallesDePago(detallesDePago(dto.forma_pago_detalle));
    const faltan = faltaParaMandar({
      forma_pago: formaPago,
      forma_pago_detalle: formaPagoDetalle,
      archivos: files,
      // `[GX.31]` SIEMPRE, no `llevaEvidencia`. La foto del vale autorizado es el
      // respaldo de que alguien autorizó la salida de dinero, y eso no depende de que
      // el gasto lleve factura. Con `llevaEvidencia` acá, un `no_comprobable` —que es
      // lo que la captura genera desde GX.19— pasaba sin una sola imagen.
      //
      // ⚠️ Es además lo que el FRONTEND ya hacía: su `llevaEvidencia` es
      // `!!clasificacion()`, no `requiereEvidencia(...)`, así que su compuerta pedía la
      // foto y la del servidor no. Las dos reglas escritas distinto se separan, que es
      // justo lo que esta función existe para evitar.
      exige_evidencia: true,
      // `[GX.57]` El concepto que escribió la persona. Viaja como `comentarios` en el DTO y
      // se guarda con ese nombre; para la compuerta es `concepto`, que es como lo llama quien
      // lo escribe. ⛔ Sin esta línea la regla nueva rebotaría TODO POST: el estado llegaría
      // sin concepto y el faltante saldría siempre.
      concepto: motivo,
      // `[GX.111]` La nómina se solicita antes de pagarse: Kepler manda sobre el DTO.
      es_nomina: esSolicitudDeNomina(sol?.beneficiario ?? proveedor),
    } satisfies EstadoAporte);
    if (faltan.length) throw new BadRequestException(faltan.map((f) => f.motivo).join('; '));

    return this.tk.run(async (trx) => {
      // `[GX.68]` Importe = el de la solicitud Kepler (XA1501, fuente de verdad), tomado de
      // `sol`, que ya se buscó arriba por (sucursal, folio). ⛔ Acá se volvía a consultar
      // SÓLO por folio: con 373 folios repetidos entre plazas, `.first()` grababa el
      // importe de la solicitud de OTRA tienda. Si la solicitud aún no llegó por el feed,
      // cae al del DTO (el front lo rellena desde la misma solicitud).
      const solRow = sol;
      const importe = Number(solRow?.importe) || Number(dto.importe) || 0;

      /**
       * `[GX.91]` **Una solicitud, un vale vivo.** La pantalla ya lo impedía (`modo()` pasa a
       * «esperando» si el folio tiene un vale que no está rechazado), pero el servidor no: medido en
       * prod el 2026-11-05, **un doble clic creó dos vales** del mismo folio en el mismo segundo, y
       * una segunda persona capturó un tercero 12 s después.
       *
       * El candado es por (tenant, sucursal, folio) y vive lo que la transacción: dos envíos
       * simultáneos se forman en fila y el segundo YA ve al primero. Sin el candado, los dos
       * `SELECT` corren antes de los dos `INSERT` y la revisión no sirve de nada.
       *
       * La regla es la de `modo()`: cualquier vale que no esté rechazado, de quien sea. El
       * rechazado no cuenta — recapturarlo es justo lo que se espera.
       */
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))',
        [`expense-proof:${this.tenantCtx.requireTenantId()}:${sucursal}:${folioSolicitud}`]);
      const vivo = await trx('finance.expense_proofs')
        .where({ folio_solicitud: folioSolicitud })
        .modify((qb) => { if (sucursal) qb.where('sucursal', sucursal); else qb.whereNull('sucursal'); })
        .whereNot('status', 'rechazada')
        .first('id', 'status', 'created_by') as { id: string; status: string; created_by: string | null } | undefined;
      if (vivo) {
        throw new ConflictException({
          message: valeDuplicadoMensaje(folioSolicitud, vivo.status, vivo.created_by === (actor || null)),
          vale_id: vivo.id,
          status: vivo.status,
          mio: vivo.created_by === (actor || null),
        });
      }

      // Dos momentos: la captura SIEMPRE entra como 'recibida' (esperando aprobación). El
      // cuadre por visión y la evidencia vienen después, al subirla (ver addEvidence).
      const [row] = await trx('finance.expense_proofs')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          solicitante, departamento, departamento_code: req(dto.departamento_code) || null,
          sucursal: sucursal || null,
          fecha_gasto: dto.fecha_gasto || solRow?.fecha || null,
          folio_solicitud: folioSolicitud, proveedor,
          importe,
          clasificacion,
          forma_pago: formaPago,
          // El detalle sólo se guarda si la forma elegida lo pide: guardarlo para `vales`
          // dejaría un texto que después nadie sabe cómo leer.
          forma_pago_detalle: exigeDetalle(formaPago) ? formaPagoDetalle : null,
          // El motivo de un no_comprobable vive en comprobacion_nota (campo de "por qué falta").
          comprobacion_nota: llevaEvidencia ? null : motivo,
          files: JSON.stringify(files),
          comentarios: motivo || null,
          status: 'recibida',
          created_by: actor || null,
          // `[GX.34]` Quien SUBE la evidencia se queda con el vale. En este camino es la
          // misma persona que lo levanta, pero se escribe igual: así la regla es UNA
          // —«es tuyo si subiste su evidencia»— y no «depende de por dónde entró».
          ...(files.some((f) => String(f.role).startsWith('comprobante'))
            ? { evidencia_por: actor || null, evidencia_at: trx.fn.now() }
            : {}),
          /**
           * `[GX.44]` **El vale que llega con una COTIZACION nace debiendo su comprobante.**
           *
           * Pedido del usuario: *«cuando es cotizacion se queda abierto para que cuando compre
           * lo que cotizo suba la factura»*. Se reusa la marca que GX.30 ya invento para el
           * aprobador (`provisional` + `comprobante_esperado_at`), no una segunda: son el
           * mismo hecho —hay dinero aprobado sin comprobar— y con dos banderas el numero de
           * «cuanto se debe» habria que sumarlo de dos lados y nadie se acordaria del segundo.
           *
           * ⚠️ Lo decide el CONTENIDO (`quedaDebiendoComprobante`), no una casilla: si
           * dependiera de que la persona la marque, una cotizacion sin marcar cerraria el
           * vale sin deber nada.
           *
           * `[GX.51]` **Sin fecha limite**, igual que la aprobacion: la factura del pago llega
           * cuando llega. Cuanto lleva esperando se sabe desde `created_at`.
           */
          /**
           * ⛔ `exige_evidencia: true` FIJO, igual que la compuerta de arriba — y por la misma
           * razón que `[GX.31]`. Acá decía `llevaEvidencia`, y con `no_comprobable` (que es
           * TODO lo que levanta esta pantalla desde GX.19) eso es **false**: la función salía
           * por su primera línea y **la deuda no se marcaba nunca**. El vale entraba con su
           * cotización y cerraba sin deber nada.
           *
           * La pregunta «¿queda debiendo?» no depende de la clase de gasto: depende de si lo
           * que subió es sólo una cotización. Lo encontró el candado de GX.31.
           */
          ...(quedaDebiendoComprobante({ archivos: files, exige_evidencia: true, forma_pago: formaPago })
            ? { provisional: true }
            : {}),
        })
        .returning(['id', 'folio_solicitud', 'status']);
      this.logger.log(`solicitud de gasto folio ${row.folio_solicitud} [${clasificacion}/${formaPago}] capturada → recibida · ${files.length} archivos (${files.filter((f) => f.live).length} en vivo), por ${actor || '?'}`);
      this.emit('captured', { folio_solicitud: row.folio_solicitud, status: row.status, solicitante, importe: dto.importe, sucursal: dto.sucursal }, actor);
      return row;
    });
  }

  /**
   * MOMENTO 2 — el aprobador APRUEBA la solicitud ya capturada (recibida).
   *   - no_comprobable → cierra en 'validada' (no hay evidencia que pedir; la aprobación ES
   *     la validación). Exige el motivo, que ya venía de la captura.
   *   - comprobable    → pasa a 'aprobada': recién ahí el capturista puede subir la evidencia.
   * En ambos casos la solicitud firmada es obligatoria (respalda la salida de dinero).
   * Puede RECLASIFICAR si el capturista se equivocó de naturaleza.
   */
  async approve(id: string, actor?: string, dto?: { clasificacion?: string; comprobacion_nota?: string;
    /**
     * [GX.30] **Apruebo, pero esto es provisional.** La evidencia que trae el vale es una
     * prefactura o una cotizacion, no el comprobante: el dinero sale y queda una DEUDA
     * documental declarada, con su fecha esperada.
     *
     * No es un error ni una excepcion -- es el curso normal de ese tipo de gasto. Lo que
     * cambia es que ahora se puede CONTAR: cuanto dinero esta aprobado sin comprobar y
     * desde cuando. Sin la marca, un vale asi era indistinguible de uno cerrado con su
     * factura, y ese numero no se podia contestar.
     */
    provisional?: boolean; comprobante_esperado_at?: string;
    /** `[GX.116]` D2: cuántas ediciones tenía el vale cuando quien firma lo abrió. Si ya tiene más, no se firma. */
    ediciones_vistas?: number }, quien?: IdentidadQueDecide): Promise<{ id: string; status: string }> {
    this.tenantCtx.requireTenantId();
    // `[GX.65.4a]` Antes que nada: el dueño del vale no lo decide.
    await this.tk.run((trx) => this.asegurarQueNoEsSuyo(trx, id, quien));
    const clasIn = (dto?.clasificacion || '').trim();
    if (clasIn && !EXPENSE_CLASIFICACIONES.includes(clasIn as ExpenseClasificacion)) {
      throw new BadRequestException('clasificación inválida');
    }
    const notaIn = (dto?.comprobacion_nota || '').trim();
    const prov = dto?.provisional === true;
    const esperado = String(dto?.comprobante_esperado_at || '').trim() || null;
    if (esperado && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(esperado)) {
      throw new BadRequestException('La fecha esperada va como YYYY-MM-DD.');
    }

    // Lee el estado actual + guardas FUERA de la trx pesada (la visión es I/O de segundos).
    const base = await this.tk.run(async (trx) => {
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      const cur: ValeLeido | undefined = await trx('finance.v_expense_proofs').where({ id }).where('status', 'recibida')
        .first('folio_solicitud', 'files', trx.raw('importe::numeric AS importe'),
          ...(clasCol ? ['clasificacion', 'comprobacion_nota'] : []));
      return { cur, clasCol };
    });
    if (!base.cur) throw new BadRequestException('solicitud no encontrada o no está en estado por aprobar');

    const finalClas = clasIn || (base.clasCol ? base.cur.clasificacion : null);
    const files: any[] = typeof base.cur.files === 'string' ? JSON.parse(base.cur.files || '[]') : (base.cur.files || []);
    // `[PGP.122]` La solicitud que nació en la Suite: se lee aquí (la vista no trae sus columnas nuevas).
    const solicitudSuite = await this.tk.run((trx) => this.solicitudDeLaSuite(trx, id));
    // `[GX.31]` Cualquiera de los DOS respaldos: la solicitud firmada de los expedientes
    // viejos, o la foto del vale autorizado de los nuevos. Exigir sólo el primero dejaba
    // sin aprobar todo lo que se levante desde GX.18 para adelante.
    // `[PGP.122]` Y un tercero: la factura del SAT casada (UUID) de una solicitud de la Suite.
    const hasRequest = files.some((f) => tieneRespaldo(f)) || solicitudSuite.cfdi;
    if (!hasRequest) throw new BadRequestException('no se puede aprobar sin el respaldo de la autorización (la solicitud firmada o la foto del vale autorizado)');

    const lleva = requiereEvidencia(finalClas);
    const motivo = notaIn || (base.clasCol ? (base.cur.comprobacion_nota || '') : '');
    if (!lleva && !motivo) throw new BadRequestException('un gasto no comprobable exige un motivo');
    const hasEvidence = files.some((f) => String(f?.role || '').startsWith('comprobante') && f?.url);

    // Estado destino:
    //   no comprobable            → validada (la aprobación ES la validación).
    //   comprobable SIN evidencia → aprobada (el capturista la sube luego).
    //   comprobable CON evidencia → validada. **La cierra quien firma**, que la está
    //     mirando en ese momento: es el camino "captura todo de una".
    //
    // `[GX.32]` Acá corría el cuadre por visión (Claude Vision leía la foto y comparaba
    // el monto) y de ahí salía `validada` o `revision`. Se retiró por pedido del usuario.
    // ⛔ Y con él se va el `validated_by: 'Claude Vision'`: **ninguna decisión sobre
    // dinero queda firmada por una máquina**. Cierra la persona que aprobó, con su nombre.
    /**
     * `[GX.54]` **El vale que llegó con una COTIZACIÓN vuelve al capturista, no se cierra.**
     *
     * Pedido textual: *«cuando sea así, en lugar de denegarlo hay que regresarlo al usuario
     * con el estatus nuevo y solamente con la tarea nueva de que envíe la factura del pago»*.
     *
     * ⛔ Se reusa `aprobada`, que YA significa exactamente eso —«aprobado, falta que suba la
     * evidencia»— y que la pantalla ya pinta con «te toca subir la evidencia». Inventar un
     * estado nuevo habría obligado a tocar el CHECK, las bandejas, los KPI y las tres
     * pantallas que leen `status`, para decir lo mismo con otra palabra.
     *
     * ⚠️ Sin esto el vale cerraba en `validada` con la sola cotización: aprobado, con la deuda
     * marcada en `provisional`… y **sin nadie a quien le tocara nada**. La factura nunca
     * llegaba porque el trámite ya había terminado.
     *
     * `[GX.82]` ⛔ **RETIRADO por decisión del usuario (2026-10-12): la factura no decide el
     * estado.** *«No quiero que sea una manera de que dependa el status»* — la cotización
     * BASTA como evidencia. Medido antes: el regreso automático dejó **70 vales** en `aprobada`
     * esperando una factura que no iba a llegar, ya pagados en Kepler. Un vale aprobado con
     * cotización se cierra al aprobarlo; sólo vuelve si el aprobador marca la casilla
     * «provisional» a propósito (`[GX.56]`, que se conserva).
     */

    let nextStatus: string;
    /**
     * `[GX.56]` ⭐ **La casilla del aprobador manda.** Pedido textual: *«cuando activemos este
     * apartado "Esto es una prefactura o cotización, todavía falta el comprobante" y demos
     * click en "Aprobar como provisional" se le regrese al usuario y se le permita volver a
     * adjuntar la evidencia para que lo vuelva a enviar»*.
     *
     * ⛔ Antes, marcar la casilla con un comprobante ya adjunto cerraba igual en `validada`:
     * la marca quedaba puesta, el vale cerrado, y **el camino para subir la factura no
     * existía** —`addEvidence` sólo opera sobre `aprobada`—. O sea que la casilla decía «falta
     * el comprobante» y al mismo tiempo daba el trámite por terminado.
     *
     * Ahora el que la marca es el que decide: si dice que falta, el vale vuelve.
     *
     * `[GX.82]` Es la ÚNICA señal: el regreso automático por sólo-cotización (GX.54) se retiró.
     */
    if (prov) {
      nextStatus = 'aprobada';
    } else if (!lleva) {
      nextStatus = 'validada';
    } else if (!hasEvidence) {
      nextStatus = 'aprobada';
    } else {
      nextStatus = 'validada';
    }

    // `[GX.33]` La visión mira el comprobante y deja su leyenda para quien firma. NO toca
    // `nextStatus`: esa decisión ya está tomada arriba, por la persona.
    const aviso = hasEvidence ? await this.leerParaAvisar(files, Number(base.cur.importe) || 0) : null;

    const firmado = await this.tk.run(async (trx) => {
      // `[GX.116]` D2: el vale no cambió desde que quien firma lo abrió. Bajo el candado de la fila, el mismo que toma
      // `editar()`: una edición y una firma simultáneas se forman en fila y la segunda ve a la primera.
      if (dto?.ediciones_vistas !== undefined && dto?.ediciones_vistas !== null) {
        await trx('finance.expense_proofs').where({ id }).forUpdate().first('id');
        const actuales = (await this.edicionesDe(trx, [id])).get(id)?.ediciones ?? 0;
        if (firmaConVersionVieja(dto.ediciones_vistas, actuales)) {
          throw new ConflictException({ message: MENSAJE_EDITADO_MIENTRAS_LO_VEIAS, ediciones: actuales });
        }
      }
      const cierra = nextStatus === 'validada';
      // `[CGA-A.62]` La hora y el autor de la FIRMA, aparte del cierre: sin esto un vale que queda
      // `aprobada` no dice cuándo se aprobó, y no se puede revisar si fue antes del pago. Con
      // guarda de columna (como `clasificacion`): el código puede llegar antes que la migración.
      const firmaCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'aprobado_at');
      const [row] = await trx('finance.expense_proofs').where({ id }).where('status', 'recibida')
        .update({
          status: nextStatus, updated_at: trx.fn.now(),
          validated_by: cierra ? (actor || null) : null,
          validated_at: cierra ? trx.fn.now() : null,
          ...(firmaCol ? { aprobado_at: trx.fn.now(), aprobado_por: actor || null } : {}),
          motivo_rechazo: null,
          // `[GX.33]` La leyenda de la visión, si tuvo algo que decir. `null` cuando el
          // comprobante cuadró — no se escribe «todo bien»: un aviso que siempre aparece
          // deja de leerse, y el silencio acá significa «la visión no objetó nada».
          revision_nota: aviso,
          // `[PGP.123]` DG12: el monto leído queda como DATO (la nota se borra al validar desde la revisión). Sólo
          // registra lo que dijo el lector; no decide el estado (GX.33): lo mira la regla de la comprobación.
          monto_ocr: montoDelAviso(aviso),
          ...(base.clasCol ? { clasificacion: finalClas || null, comprobacion_nota: !lleva ? motivo : null } : {}),
          /**
           * `[GX.51]` **Sin fecha limite.** Acá se ponían 15 días por defecto (GX.30) con este
           * razonamiento: «sin fecha la deuda no envejece y nadie la reclama nunca». Se retiró
           * por pedido del usuario, y el razonamiento no se pierde — se corrige:
           *
           * La factura del pago **llega cuando llega**, y no depende de nadie de la casa.
           * Ponerle vencimiento era inventar un plazo que nadie podía cumplir ni hacer cumplir,
           * y una fecha inventada envejece igual pero ADEMÁS miente.
           *
           * ⚠️ Lo que la fecha cuidaba se conserva: cuánto lleva esperando se sabe desde
           * `validated_at`, que es cuándo se aprobó. Lo que se deja de afirmar es CUÁNDO vence.
           *
           * La columna se conserva y se respeta si alguien la manda —hay expedientes viejos
           * con valor y borrarla los volvería ilegibles—, pero ya no se inventa un default.
           */
          // `[GX.82]` Sólo la casilla del aprobador: la cotización ya no deja deuda de factura.
          provisional: prov,
          comprobante_esperado_at: prov ? (esperado || null) : null,
        })
        .returning(['id', 'status']);
      if (!row) throw new BadRequestException('solicitud no encontrada o no está en estado por aprobar');
      const [full] = await trx('finance.v_expense_proofs').where({ id })
        .select('folio_solicitud', 'status', 'solicitante', 'importe', 'sucursal', 'proveedor', 'created_by');
      if (full) this.emit(cierra ? 'validated' : 'captured', full, actor);
      // `[GX.26]` Se avisa cuando la decision CIERRA el vale. Aprobar un gasto comprobable
      // no lo cierra -- deja al capturista con algo mas que hacer (subir la evidencia), y ese
      // aviso es otro mensaje, no este. Avisar «aprobado» ahi diria que ya termino.
      if (full && cierra) this.avisarAlSolicitante('aprobado', full);
      this.logger.log(`solicitud de gasto folio ${base.cur?.folio_solicitud} aprobada [${finalClas}] → ${nextStatus}, por ${actor || '?'}`);
      return { row, sucursal: (full?.sucursal ?? null) as string | null };
    });

    // `[PGP.122]` La solicitud que nació en la Suite NO existe en Kepler: la firma la ESCRIBE, ya autorizada
    // (DS2). Después del commit, igual que PGP.79: si Kepler falla, la firma ya quedó y el cron reintenta.
    if (solicitudSuite.es) {
      const solicitud_kepler = this.solicitudGasto ? await this.solicitudGasto.escribirAlFirmar(id, actor ?? null) : null;
      return { ...firmado.row, ...(solicitud_kepler ? { solicitud_kepler } : {}) };
    }
    // `[PGP.79]` DESPUÉS del commit de la firma: si Kepler falla, el vale ya quedó aprobado aquí.
    const kepler = await this.autorizarEnKepler(id, { sucursal: firmado.sucursal, folio_solicitud: base.cur.folio_solicitud });
    // `[PGP.123]` G.14 (D2, 2026-11-21): firmar ya NO escribe el gasto (X-A-10). Lo genera una persona: «Generar gasto».
    return { ...firmado.row, ...(kepler ? { kepler } : {}) };
  }

  /**
   * `[PGP.122]` ¿El vale nació como solicitud en la Suite (`origen = 'solicitud'`)? ¿Trae su factura del SAT
   * casada (UUID)? Con guarda de columna: el código puede llegar antes que la migración.
   */
  private async solicitudDeLaSuite(trx: Knex, id: string): Promise<{ es: boolean; cfdi: boolean }> {
    const conUuid = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'cfdi_uuid');
    const r = await trx('finance.expense_proofs').where({ id }).first('origen', ...(conUuid ? ['cfdi_uuid'] : [])) as { origen?: string; cfdi_uuid?: string | null } | undefined;
    const es = r?.origen === 'solicitud';
    const uuid = String(r?.cfdi_uuid ?? '').trim().toLowerCase();
    if (!es || !uuid) return { es, cfdi: false };
    // La factura respalda sólo si SIGUE siendo una recibida vigente del SAT (pudo cancelarse después de pedirla).
    // En su SAVEPOINT: si la lectura falla, no respalda, y la transacción sigue viva (GOTCHAS §2).
    const vigente = await trx.transaction(async (sp) => (await sp.raw(
      `SELECT 1 FROM fiscal.cfdis WHERE lower(uuid) = ? AND rol = 'recibidas' AND tipo_comprobante = 'I'
          AND coalesce(estatus_sat, '') NOT ILIKE 'cancel%' LIMIT 1`, [uuid])).rows.length > 0).catch(() => false);
    return { es, cfdi: vigente };
  }

  /**
   * `[PGP.123]` **No se rechaza un vale cuyo gasto (X-A-10) la Suite está escribiendo o ya escribió** (revisión
   * independiente, 2026-11-17), como la solicitud de PGP.122:
   *  · se está escribiendo o quedó en duda → 409: hay que esperar a saber si quedó escrito;
   *  · la Suite lo escribió (trae póliza) y sigue vivo → 409: se cancela en Kepler primero; cuando el lazo lo ve
   *    cancelado, suelta el folio y aquí se puede rechazar.
   * El que capturó una persona en Kepler no se toca (lo de siempre). Con candado de fila: el reclamo del escritor espera
   * al rechazo y, si el vale ya no está validado, no lo reclama.
   */
  private async rechazoConGastoDeLaSuite(trx: Knex, id: string): Promise<void> {
    if (!(await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_expense_status'))) return;
    const v = await trx('finance.expense_proofs').where({ id }).forUpdate()
      .first('kepler_expense_status', 'kepler_expense_folio', 'kepler_expense_policy') as { kepler_expense_status?: string | null; kepler_expense_folio?: string | null; kepler_expense_policy?: string | null } | undefined;
    const st = String(v?.kepler_expense_status ?? '');
    if (st === 'writing' || st === 'in_doubt') {
      throw new ConflictException('Su gasto se está escribiendo en Kepler (o no se sabe todavía si quedó escrito): espera unos minutos y vuelve a intentarlo');
    }
    if ((st === 'written' || st === 'seen_in_ods') && v?.kepler_expense_policy) {
      throw new ConflictException(`La Suite ya escribió su gasto en Kepler (X-A-10 ${v.kepler_expense_folio ?? '?'}): cancélalo allá primero. Cuando la cancelación se vea en la Suite, aquí se puede rechazar`);
    }
  }

  /**
   * `[PGP.122]` ¿Se puede rechazar esta solicitud nacida en la Suite, y qué se anota de su escritura en Kepler? DS8:
   * en v1 la que YA está en Kepler la cancela Finanzas allá. Así que:
   *  · se está escribiendo o quedó en duda → 409: hay que esperar a saber si quedó escrita;
   *  · ya escrita → 409, salvo que el ODS ya la vea CANCELADA en Kepler (entonces sí se rechaza aquí);
   *  · todavía no escrita → se rechaza y queda `cancelled`: el cron y «Reintentar» ya no la escriben.
   * Un vale que no nació en la Suite: `null` (nada cambia).
   */
  private async rechazoDeSolicitudSuite(trx: Knex, id: string): Promise<Record<string, unknown> | null> {
    if (!(await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_request_status'))) return null;
    const v = await trx('finance.expense_proofs').where({ id })
      .first('origen', 'sucursal', 'folio_solicitud', 'kepler_request_status') as { origen?: string; sucursal?: string; folio_solicitud?: string | null; kepler_request_status?: string | null } | undefined;
    if (!v || v.origen !== 'solicitud') return null;
    const st = String(v.kepler_request_status ?? '');
    // R1 (anexo S §16): el cron ya vio que se canceló en Kepler: se rechaza aquí sin reescribir su nota (no es «antes
    // de escribirse»; Kepler la tuvo con folio y la canceló Finanzas allá).
    if (st === 'cancelled' && v.folio_solicitud) return null;
    if (st === 'writing' || st === 'in_doubt') {
      throw new ConflictException('Esta solicitud se está escribiendo en Kepler (o no se sabe todavía si quedó escrita): espera unos minutos y vuelve a intentarlo');
    }
    if (st === 'written' || st === 'seen_in_ods') {
      const enKepler = await trx('analytics.expense_requests').where({ sucursal: v.sucursal, folio: v.folio_solicitud }).first('estado');
      if (String(enKepler?.estado ?? '') === 'C') return null; // Finanzas ya la canceló en Kepler: se rechaza aquí también
      throw new ConflictException(`La solicitud ${v.sucursal}-${v.folio_solicitud} ya está autorizada en Kepler: cancélala allá primero. Cuando la cancelación se vea en la Suite, aquí se puede rechazar`);
    }
    return { kepler_request_status: 'cancelled', kepler_request_next_at: null, kepler_request_note: 'Se rechazó en la Suite antes de escribirse en Kepler: no se escribirá' };
  }

  /**
   * `[PGP.79]` **Autoriza en Kepler la solicitud del vale recién firmado** y guarda qué pasó en el
   * vale. Nunca lanza: la firma ya está guardada. Apagada (o sin el adaptador) no escribe NI
   * guarda nada —apagada no es un resultado, es que no se intentó (`NULL`)—.
   */
  private async autorizarEnKepler(id: string, v: { sucursal: string | null; folio_solicitud?: string | null }): Promise<ResultadoAutorizacionKepler | null> {
    if (!this.autorizacionKepler?.encendida()) return null;
    const r = await this.autorizacionKepler.autorizar(v);
    const nota = r.estado === 'no_escrito' ? r.motivo : r.estado === 'ya_estaba' ? `Kepler ya la tenía en ${r.kepler}` : null;
    await this.tk.run(async (trx) => {
      // Con guarda de columna: el código puede llegar antes que la migración.
      if (!(await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_authorization_status'))) return;
      await trx('finance.expense_proofs').where({ id }).update({
        kepler_authorization_status: r.estado, kepler_authorization_at: trx.fn.now(), kepler_authorization_note: nota,
      });
    }).catch((e) => this.logger.error(`vale ${id}: Kepler respondió «${r.estado}» pero no se pudo anotar: ${e?.message ?? e}`));
    if (r.estado === 'no_escrito') this.logger.warn(`vale ${id}: la solicitud ${v.sucursal}-${v.folio_solicitud} NO se autorizó en Kepler: ${r.motivo}`);
    return r;
  }

  /**
   * `[GX.87]` **Evidencia adicional: se agrega y ya.** Suma archivos al expediente de un vale ya
   * capturado, cada uno con su porqué, quién y cuándo. Decisión del usuario (2026-10-29):
   *  · NO cambia el estado ni las firmas (`validated_*`), y NO borra ni reemplaza nada: sólo suma.
   *  · Pueden hacerlo el dueño del vale (`esDuenoDelVale`, con el nombre real del padrón) y quien
   *    aprueba (`esAprobador`: `COMPROBAR` o rol de plataforma, lo decide el controller).
   *  · Un vale rechazado no acepta: se vuelve a capturar.
   * El porqué, el autor y la hora los pone el SERVIDOR; del cliente sólo se toman los datos del
   * archivo ya subido. Es distinto de la reapertura (`[GX.29]`), que pide cambiar el estado.
   */
  async agregarEvidenciaAdicional(
    id: string,
    dto: { files?: ProofFile[]; motivo?: string },
    quien: IdentidadQueDecide,
    esAprobador: boolean,
  ): Promise<{ id: string; agregados: number; files: ProofFile[] }> {
    this.tenantCtx.requireTenantId();
    const motivo = String(dto?.motivo ?? '').trim();
    const nuevos = (Array.isArray(dto?.files) ? dto.files : []).filter((f) => f && String(f.url ?? '').trim());
    const falta = faltaParaEvidenciaAdicional({ motivo, archivos: nuevos });
    if (falta) throw new BadRequestException(falta);

    const guardado = await this.tk.run(async (trx) => {
      // FOR UPDATE: dos envíos al mismo vale no se pisan los archivos (lectura y escritura juntas).
      const vale: { id: string; status: string; files: unknown; created_by: string | null; evidencia_por: string | null } | undefined =
        await trx('finance.expense_proofs').where({ id }).forUpdate()
          .first('id', 'status', 'files', 'created_by', 'evidencia_por');
      if (!vale) throw new NotFoundException('No encuentro ese vale.');
      if (!aceptaEvidenciaAdicional(vale.status)) {
        throw new BadRequestException('A un vale rechazado no se le agrega evidencia: se vuelve a capturar.');
      }
      const yo = await this.identidadConNombre(trx, quien);
      if (!esAprobador && !esDuenoDelVale(vale, yo)) {
        throw new ForbiddenException('Sólo quien levantó el vale o quien aprueba gastos puede agregarle evidencia.');
      }
      const autor = String(yo.full_name || yo.username || '').trim() || null;
      const at = new Date().toISOString();
      const agregados: ProofFile[] = nuevos.map((f) => ({
        role: ROL_EVIDENCIA_ADICIONAL,
        url: String(f.url),
        ...(f.public_id ? { public_id: f.public_id } : {}),
        ...(f.kind ? { kind: f.kind } : {}),
        ...(f.name ? { name: f.name } : {}),
        ...(f.live === true ? { live: true, ...(f.captured_at ? { captured_at: f.captured_at } : {}) } : {}),
        motivo,
        ...(autor ? { agregado_por: autor } : {}),
        agregado_at: at,
      }));
      const todos: ProofFile[] = [...archivosDe(vale.files), ...agregados];
      await trx('finance.expense_proofs').where({ id })
        .update({ files: JSON.stringify(todos), updated_at: trx.fn.now() });
      this.logger.log(`vale ${id}: ${agregados.length} evidencia(s) adicional(es) por ${autor ?? '?'} — ${motivo}`);
      return { agregados: agregados.length, todos };
    });
    // El expediente completo, ya firmado: la pantalla lo pinta sin pedir el detalle otra vez
    // (una segunda llamada es un segundo lugar donde fallar después de haber guardado).
    // Se firma FUERA de la transacción: firmar es ir al bucket, y no se sostiene el candado
    // del vale mientras tanto.
    return { id, agregados: guardado.agregados, files: await this.storage.signFiles(guardado.todos, 1800) };
  }

  /**
   * MOMENTO 3 — el capturista sube la EVIDENCIA de un gasto ya APROBADO y comprobable.
   * `[GX.32]` Queda en 'revision' — la mira una persona. El cuadre por visión se retiró.
   * Sólo aplica sobre 'aprobada' comprobable (no_comprobable ya cerró al aprobar).
   */
  async addEvidence(id: string, dto: CreateExpenseProofDto, actor?: string) {
    this.tenantCtx.requireTenantId();
    const nuevos = Array.isArray(dto.files) ? dto.files.filter((f) => f && f.url && f.role) : [];
    // [GX.14] Se reusa la MISMA compuerta de la captura, no una copia. Acá la forma de
    // pago ya se declaró al crear el expediente, así que sólo se juzga la evidencia — por
    // eso entra un `forma_pago` válido de relleno y el faltante de ese tipo se descarta.
    //
    // ⚠️ Sin esta puerta, la de `create()` sería decorativa: bastaba con esperar la
    // aprobación y subir por acá cualquier archivo.
    const faltanEv = faltaParaMandar({
      forma_pago: 'efectivo',
      forma_pago_detalle: 'n/a',
      archivos: nuevos,
      exige_evidencia: true,
    } satisfies EstadoAporte).filter((f) => f.id === 'evidencia' || f.id === 'evidencia_en_vivo');
    if (faltanEv.length) throw new BadRequestException(faltanEv.map((f) => f.motivo).join('; '));

    // Datos base + guardas FUERA de la trx pesada (la visión es I/O de segundos).
    const base = await this.tk.run(async (trx) => {
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      const cur: ValeLeido | undefined = await trx('finance.v_expense_proofs').where({ id }).where('status', 'aprobada')
        .first('folio_solicitud', 'files', 'provisional', trx.raw('importe::numeric AS importe'), ...(clasCol ? ['clasificacion'] : []));
      return { cur, clasificacion: clasCol ? cur?.clasificacion : null };
    });
    if (!base.cur) throw new BadRequestException('el gasto no está aprobado y a la espera de evidencia');
    /**
     * `[GX.55]` ⛔ **Un vale PROVISIONAL siempre puede recibir su comprobante**, diga lo que
     * diga su clasificación.
     *
     * Acá el guard era `requiereEvidencia(clasificacion)` a secas, y eso cerraba el único
     * camino que importa: GX.19 fija la captura en `no_comprobable`, así que un vale aprobado
     * con cotización rebotaba con «este gasto no lleva evidencia» — con el chip diciéndole a
     * la persona «te toca subir la factura del pago».
     *
     * `provisional` es literalmente «aprobado pero debiendo el comprobante». Si está puesto,
     * hay algo que subir: es la marca, no la clasificación, la que manda acá.
     */
    const prev: ProofFile[] = archivosDe(base.cur.files);
    // `[GX.81]` La misma regla que aprobó el vale a «aprobada»: también destraba los que ya se
    // aprobaron sólo con cotización sin la marca (70 en prod), sin tocar datos.
    if (!debeComprobante({ provisional: base.cur.provisional, lleva_evidencia: requiereEvidencia(base.clasificacion), files: prev })) {
      throw new BadRequestException('este gasto no lleva evidencia (no comprobable)');
    }
    const files = [...prev, ...nuevos];
    const importe = Number(base.cur.importe) || Number(dto.importe) || 0;

    /**
     * `[GX.32]` **Acá la evidencia SIEMPRE pasa por un humano.**
     *
     * Antes la leía Claude Vision y, si el monto cuadraba, cerraba sola en `validada`.
     * Retirada la visión, cerrar sola dejaría que **quien gastó cierre su propio
     * expediente**: esta evidencia llega DESPUÉS de aprobar y nadie la miró todavía.
     *
     * Por eso queda en `revision`, que es el estado que la pantalla de Aprobación ya
     * sabe resolver con «Dar por comprobado». ⚠️ Cambia lo que ese estado SIGNIFICA:
     * era «el cuadre no dio» y pasa a ser «falta que alguien la mire». No se inventó un
     * sexto estado para lo mismo — las consultas y la bandeja ya lo listan.
     */
    const status = 'revision';
    // `[GX.33]` La leyenda base dice QUÉ falta hacer; si la visión objeta algo, se suma.
    // Las dos cosas caben en el mismo renglón porque quien revisa lee una sola línea.
    const aviso = await this.leerParaAvisar(nuevos, importe);
    const revisionNota = ['Evidencia subida por quien capturó — falta que alguien la revise', aviso]
      .filter(Boolean).join(' · ');

    return this.tk.run(async (trx) => {
      const [row] = await trx('finance.expense_proofs').where({ id }).where('status', 'aprobada')
        .update({
          files: JSON.stringify(files),
          status,
          revision_nota: revisionNota,
          monto_ocr: montoDelAviso(aviso),  // [PGP.123] DG12: ver approve()
          // Nadie la validó todavía: el expediente espera a una persona.
          validated_by: null,
          validated_at: null,
          // `[GX.34]` **Acá el vale cambia de manos.** Este es el camino que `created_by`
          // no cubría: el gasto se aprobó sin comprobante y lo sube alguien después —
          // puede no ser quien lo levantó, y hasta hoy esa persona no lo veía en ningún
          // lado. ⛔ `created_by` NO se toca: es el rastro de quién levantó el gasto.
          evidencia_por: actor || null,
          evidencia_at: trx.fn.now(),
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'folio_solicitud', 'status']);
      if (!row) throw new BadRequestException('el gasto no está aprobado y a la espera de evidencia');
      this.logger.log(`evidencia de gasto folio ${row.folio_solicitud} → ${status}, por ${actor || '?'}`);
      const [full] = await trx('finance.v_expense_proofs').where({ id })
        .select('folio_solicitud', 'status', 'solicitante', 'importe', 'sucursal');
      if (full) this.emit('captured', full, actor);
      return row;
    });
  }

  /** Bandeja + KPIs por estado. */
  /**
   * `[GX.39]` **Lo que Kepler dice de estos folios.** Una sola consulta para toda la pagina.
   *
   * ⛔ **No copia nada.** Lee la vista `analytics.expense_requests` (derive-no-copy sobre
   * `kepler_ods.kdm1`, fresca sin mantenimiento) en el momento. Materializar `aplicada` en
   * nuestra tabla seria una segunda forma del mismo dato — lo que GOTCHAS 32 prohibe.
   *
   * ⚠️ Devuelve `null` —no `false`— para el folio que no encuentra. La diferencia es toda la
   * fase: `false` afirma que Kepler NO lo aplico, `null` dice que no lo sabemos, y el
   * contrato traduce eso a `sin_medir` en vez de a `por_ejercer`.
   */
  /**
   * `[GX.90]` Nombre del proveedor por clave de Kepler, en UNA consulta (ver `keplerPorFolio`).
   * Misma regla que `analytics.expense_requests.acreedor`. Sin claves no consulta.
   */
  private async acreedoresPorClave(trx: Knex, claves: string[]): Promise<Map<string, string | null>> {
    if (!claves.length) return new Map();
    const filas: { clave: string; nombre: string | null }[] = (await trx.raw(
      `SELECT btrim(d.c2) AS clave, NULLIF(btrim(max(btrim(d.c3))), '') AS nombre
         FROM kepler_ods.kdxd d
        WHERE btrim(d.c2) = ANY(?::text[])
        GROUP BY 1`, [claves])).rows;
    return new Map(filas.map((f) => [String(f.clave), f.nombre ?? null]));
  }

  private async keplerPorFolio(
    trx: Knex, filas: { folio_solicitud?: string | null; sucursal?: string | null }[],
  ): Promise<Map<string, DatosKepler>> {
    const vacio = new Map<string, DatosKepler>();
    const folios = [...new Set(filas.map((f) => String(f.folio_solicitud || '').trim()).filter(Boolean))];
    if (!folios.length) return vacio;

    // La vista no existe donde no hay ODS (una maquina sin replica). Ahi todo queda `sin_medir`,
    // que es la verdad: no hay con que medirlo.
    const reg = await trx.raw(`SELECT to_regclass('analytics.expense_requests') t`);
    if (!reg.rows[0]?.t) return vacio;

    // `[GX.65.3]` El proveedor por su clave. Se pide SÓLO si la columna existe en este entorno
    // (llegó con la migración 20260821200000): pedirla a ciegas tumbaría la lista entera.
    const colsProv: string[] = (await trx.raw(`SELECT column_name FROM information_schema.columns
      WHERE table_schema='analytics' AND table_name='expense_requests'
        AND column_name IN ('cuenta_clave','acreedor')`)).rows.map((r: { column_name: string }) => r.column_name);

    const vistas: (DatosKepler & { folio: string; sucursal: string; estado: string | null })[] =
      await trx('analytics.expense_requests')
        .where('tenant_id', this.tenantCtx.requireTenantId())
        .whereIn('folio', folios)
        /**
         * `[GX.48]` Se traen tambien los campos de la CONSTANCIA de autorizacion. Es la misma
         * consulta —una por pagina—, asi que la constancia no cuesta un viaje extra; y se
         * DERIVAN cada vez: si en Kepler cancelan el vale, la constancia desaparece sola.
         */
        .select('folio', 'sucursal', 'aplicada', 'estado', 'importe', 'beneficiario',
          'concepto', 'autoriza', trx.raw(`to_char(fecha,'YYYY-MM-DD') AS fecha`),
          // `[GX.90]` `acreedor` NO se pide a la vista: ver abajo.
          ...colsProv.filter((c) => c !== 'acreedor'));

    /**
     * `[GX.90]` **El nombre del proveedor, una vez por CLAVE — no una vez por fila.**
     *
     * En la vista, `acreedor` es un `LATERAL` sobre `kepler_ods.kdxd` con `btrim(c2) = btrim(c10)`,
     * y el único índice de `kdxd` es `(sucursal, c2)`, sin `btrim`: cada fila recorre el catálogo.
     * **Medido en prod (2026-11-05), 200 vales de Mis gastos: 446 ms con `acreedor`, 85 ms sin él.**
     * Aparte, por las claves distintas, son ~45 ms y el resultado es el MISMO (control: 0 de 200
     * filas distintas).
     *
     * ⚠️ La regla es la de la vista (`20260821200000_expense_requests_more_kepler_fields`):
     * `NULLIF(btrim(max(btrim(c3))), '')` de `kdxd` donde `btrim(c2)` = la clave. Si esa regla
     * cambia allá, cambia acá. Sólo se usa cuando la vista tiene `acreedor` (o sea, hay `kdxd`).
     */
    if (colsProv.includes('acreedor')) {
      const claves = [...new Set(vistas.map((v) => String(v.cuenta_clave ?? '').trim()).filter(Boolean))];
      const nombres = await this.acreedoresPorClave(trx, claves);
      for (const v of vistas) v.acreedor = nombres.get(String(v.cuenta_clave ?? '').trim()) ?? null;
    }

    const porFolio = new Map<string, typeof vistas>();
    for (const v of vistas) {
      const k = String(v.folio).trim();
      if (!porFolio.has(k)) porFolio.set(k, []);
      (porFolio.get(k) as typeof vistas).push(v);
    }

    const out = vacio;
    for (const f of filas) {
      const folio = String(f.folio_solicitud || '').trim();
      const suc = String(f.sucursal || '').trim();
      const cands = porFolio.get(folio);
      if (!cands?.length) continue;
      /**
       * ⚠️ **373 folios viven en mas de una plaza.** Con la sucursal a mano se cruza exacto;
       * sin ella, si hay una sola candidata se usa, y si hay varias **no se elige ninguna**:
       * tomar una arbitraria diria «ejercido» leyendo el gasto de otra tienda.
       */
      const hit = suc ? cands.find((c) => String(c.sucursal).trim() === suc)
                      : (cands.length === 1 ? cands[0] : undefined);
      if (!hit) continue;
      out.set(this.claveKepler(folio, suc), {
        aplicada: hit.aplicada === null || hit.aplicada === undefined ? null : !!hit.aplicada,
        estado: (hit.estado || null) as EstadoKepler | null,
        importe: hit.importe == null ? null : Number(hit.importe),
        fecha: hit.fecha ?? null,
        beneficiario: hit.beneficiario ?? null,
        concepto: hit.concepto ?? null,
        autoriza: hit.autoriza ?? null,
        cuenta_clave: hit.cuenta_clave ?? null,
        acreedor: hit.acreedor ?? null,
      });
    }
    return out;
  }

  /**
   * `[GX.65.3]` Los gastos `XA1001` de estas solicitudes, en UNA consulta por página.
   *
   * Mismo puente que el Expediente (`[GX.62]`): `analytics.expense_documents.solicitud_folio`
   * (= `c39`) + sucursal. Donde la vista no existe devuelve vacío — y cada fila dice «sin gasto
   * aplicado», que es lo que se puede afirmar sin ODS.
   */
  /**
   * `[PGP.123]` G.UI.1b — El estado de la solicitud en Kepler (`c43`) y si ya tiene gasto, para los vales que lo
   * necesitan: UN viaje, por la MISMA vista que «Esperan a Kepler» (`analytics.expense_requests`), por índice.
   * `null` = sin la vista: no se mide (y la pantalla no afirma nada).
   */
  private async solicitudesEnKepler(
    trx: Knex, filas: { folio_solicitud?: string | null; sucursal?: string | null }[],
  ): Promise<Map<string, { estado: string | null; aplicada: boolean | null }> | null> {
    const reg = await trx.raw(`SELECT to_regclass('analytics.expense_requests') t`);
    if (!reg.rows[0]?.t) return null;
    const pares = filas.filter((x) => String(x.sucursal ?? '').trim() && String(x.folio_solicitud ?? '').trim());
    if (!pares.length) return new Map();
    const rows = (await trx.raw(
      `SELECT r.sucursal, r.folio, r.estado, r.aplicada
         FROM unnest(?::text[], ?::text[]) AS p(suc, fol)
         JOIN analytics.expense_requests r ON r.tenant_id = ? AND r.sucursal = p.suc AND r.folio = p.fol`,
      [pares.map((x) => String(x.sucursal).trim()), pares.map((x) => String(x.folio_solicitud).trim()), this.tenantCtx.requireTenantId()],
    )).rows as { sucursal: string; folio: string; estado: string | null; aplicada: boolean | null }[];
    return new Map(rows.map((x) => [`${x.sucursal}|${x.folio}`, { estado: x.estado, aplicada: x.aplicada }]));
  }

  private async gastosPorSolicitud(
    trx: Knex, filas: { folio_solicitud?: string | null; sucursal?: string | null }[],
  ): Promise<Map<string, string[]>> {
    const folios = [...new Set(filas.map((f) => String(f.folio_solicitud || '').trim()).filter(Boolean))];
    if (!folios.length) return new Map();
    const reg = await trx.raw(`SELECT to_regclass('analytics.expense_documents') t`);
    if (!reg.rows[0]?.t) return new Map();
    const docs = await trx('analytics.expense_documents')
      .where('tenant_id', this.tenantCtx.requireTenantId())
      .where('doc_tipo', 'XA1001')
      .whereIn('solicitud_folio', folios)
      .select('sucursal', 'solicitud_folio', 'doc_folio');
    return agruparGastosPorSolicitud(docs);
  }

  private claveKepler(folio: string, sucursal?: string | null): string {
    return `${String(folio || '').trim()}|${String(sucursal || '').trim()}`;
  }

  /** Le pega la etapa a cada fila. Los tres campos viajan juntos: el chip, el texto y la clave. */
  private conEtapa<T extends { status?: string; folio_solicitud?: string | null; sucursal?: string | null }>(
    filas: T[], kepler: Map<string, DatosKepler>,
  ): (T & { etapa: EtapaEjercicio; etapa_label: string; etapa_explicacion: string;
            documento_kepler: string | null; autorizacion_kepler: AutorizacionKepler | null })[] {
    return filas.map((r) => {
      const k = kepler.get(this.claveKepler(String(r.folio_solicitud || ''), r.sucursal));
      const etapa = etapaDeEjercicio({
        status: String(r.status || ''),
        kepler_aplicada: k ? k.aplicada : null,
        kepler_estado: k ? k.estado : null,
      });
      /**
       * `[GX.43]` **El documento con el que Kepler respalda la autorizacion**, tal como se ve
       * en su pantalla «Autorizacion de Sol Gasto» (columna `Documento`: `XA1501-0009008`).
       * Se deriva del folio; `null` mientras nadie lo autorizo — ver el contrato.
       */
      const folio = String(r.folio_solicitud || '');
      return {
        ...r, etapa, etapa_label: ETIQUETA_ETAPA[etapa], etapa_explicacion: EXPLICACION_ETAPA[etapa],
        documento_kepler: documentoKepler(folio, k ? k.estado : null),
        /**
         * `[GX.48]` **La constancia de autorizacion.** ⛔ Kepler no genera ningun documento al
         * autorizar —se midio de cinco formas, ver el contrato—, asi que esto se GENERA con lo
         * que Kepler si tiene y declara lo que no. Viaja en el LISTADO, no solo en el detalle:
         * quien captura es cajero, no tiene `FINANCE_EXPENSES_VER` y el detalle le da 403 — si
         * viviera alla, justo el dueño del vale nunca la veria.
         */
        autorizacion_kepler: constanciaDeAutorizacion({
          folio, estado: k ? k.estado : null, importe: k ? k.importe : null,
          fecha: k ? k.fecha : null, destinatario: k ? k.beneficiario : null,
          concepto: k ? k.concepto : null, area_autoriza: k ? k.autoriza : null,
        }),
      };
    });
  }

  async list(q: ListExpenseProofsQuery) {
    this.tenantCtx.requireTenantId();
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));
    return this.tk.run(async (trx) => {
      /*
       * `[GX.113]` **Sin JIT.** «Mis gastos» (`GET proofs/mine`) tardaba ~2.8 s en prod (1,988 llamadas en 7 días, la
       * ruta que más tiempo de servidor consumía) y casi todo era COMPILAR la consulta: Postgres estima la vista
       * `v_expense_proofs` en ~580 mil de costo (sus dos búsquedas en Kepler por fila) y arriba de 100 mil enciende JIT,
       * que gastaba ~1.6 s en la lista y ~0.8 s en el conteo por estado para consultas que corren en 20–60 ms.
       * Medido con el servicio real, sólo lectura: 3.8–4.7 s → 0.16–0.22 s. Sólo en esta transacción (`SET LOCAL`):
       * las otras listas del módulo no cambian con o sin JIT (medidas el mismo día).
       */
      await trx.raw('SET LOCAL jit = off');
      const b = trx('finance.v_expense_proofs')
        .select('id', 'solicitante', 'departamento', 'departamento_code', 'sucursal',
          'fecha_gasto', 'folio_solicitud', 'proveedor',
          trx.raw('importe::numeric AS importe'), trx.raw('monto_ocr::numeric AS monto_ocr'), 'monto_match', 'revision_nota',
          'files', 'comentarios', 'status',
          // `[GX.27]` La forma de pago viaja porque el visor del vale la muestra. Sin ella,
          // el visor diría «sin forma de pago» en un vale que SI la tiene -- que es afirmar
          // algo falso, no omitir un dato.
          // Lo mismo vale para la clasificacion: sin ella el visor decia «sin clasificar»
          // en un vale que SI estaba clasificado. Medido en pantalla.
          'forma_pago', 'forma_pago_detalle', 'clasificacion',
          // `[GX.54]` Viaja para que la tarea diga QUE falta: el vale aprobado con cotizacion
          // debe la FACTURA, y «subi la evidencia» se lee como que no se recibio nada.
          'provisional',
          // `[GX.116]` Viaja para que «Mis gastos» no ofrezca «Editar» en una solicitud que nació en la Suite: el servidor
          // la rechazaría al guardar (`porQueNoSeEdita`), y pedir trabajo para luego negarlo es lo que la ley 13 prohíbe.
          'origen',
          'validated_by', 'validated_at', 'motivo_rechazo', 'created_by', 'created_at')
        .orderBy('created_at', 'desc').limit(limit);
      /**
       * `[GX.35]` **Los filtros, en UN solo lugar.** Antes vivían pegados al query de las
       * filas y los contadores se calculaban con `groupBy` sobre la tabla PELADA — sin
       * `mine`, sin la regla de los rechazos, sin nada. Medido en «Mis gastos» de
       * `demo_captura`: 21 vales propios y el encabezado decía **77 esperando firma, 30
       * aprobados, 16 devueltos** — los del tenant entero.
       *
       * ⛔ Es justo lo que el usuario pidió que no pasara («no deben aparecer los de
       * todos»), y es peor que una lista mal filtrada: la lista se ve y se puede contar,
       * el número grande de arriba se cree.
       *
       * Se aplica a los dos. Que se puedan separar otra vez cuesta borrar una llamada.
       */
      const filtros = (qb: Knex.QueryBuilder, tabla: TablaDeVales = 'finance.v_expense_proofs'): Knex.QueryBuilder => {
        if (q.status) qb.where('status', q.status);
        sinBorrados(qb); // `[GX.115]` lo borrado no se lista ni se cuenta
      // [GX.29] Un rechazo deja de verse a las 24 h. Se DERIVA de la hora del rechazo, no
      // de un flag: un flag necesita un proceso que lo prenda, y uno que falla en silencio
      // deja vales visibles creyendo que se ocultaron. ⚠️ Ocultar NO es borrar: la fila queda.
      //
      // `[GX.94]` En «lo mío» la regla es OTRA (decisión del usuario, 2026-11-06): el rechazo se
      // queda en «Te toca» hasta que se RECAPTURA o Kepler CANCELA la solicitud. Medido en prod
      // el 2026-11-05: 19 rechazos se ocultaron a las 24 h y ninguno se recapturó.
        qb.whereRaw(q.mine ? sqlRechazoSigueVisible(tabla) : SQL_OCULTA_RECHAZOS_VIEJOS);
      // `[GX.27]` El día, como RANGO en hora de México -- no envolviendo la columna en
      // `to_char`, que anularía el índice de `created_at`.
        const dia = diaValido(q.dia);
        if (dia) {
          qb.whereRaw(`created_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`, [dia])
            .whereRaw(`created_at <  ((?::date) + interval '1 day')::timestamp AT TIME ZONE 'America/Mexico_City'`, [dia]);
        }
        if (q.folio_solicitud) qb.where('folio_solicitud', q.folio_solicitud.trim());
      // `[GX.34]` Es MÍO si lo levanté **o** si subí su evidencia. El `OR` no es una
      // concesión: sin la primera mitad, un vale aprobado que espera que YO suba su
      // comprobante desaparecería de mi lista justo cuando me toca actuar; sin la
      // segunda, el que sube la evidencia de un vale ajeno (o de uno capturado por link,
      // cuyo `created_by` es `link:NOMBRE` y no es un usuario) no lo ve en ningún lado.
        if (q.mine) qb.where((w: Knex.QueryBuilder) => w.where('created_by', q.mine).orWhere('evidencia_por', q.mine));
        if (q.from) qb.where('created_at', '>=', q.from);
        if (q.to) qb.where('created_at', '<=', `${q.to} 23:59:59`);
        if (q.search) {
          // `[BU.2.2]` Motor único: cada palabra en cualquier orden (proveedor, folio, solicitante).
          // `[GX.95]` También el CONCEPTO (`comentarios`): la caja de «Mis gastos» dice «Folio, proveedor o concepto».
          applySmartSearch(qb, q.search, { columns: ['proveedor', 'folio_solicitud', 'solicitante', 'comentarios'] });
        }
        return qb;
      };
      filtros(b);
      // `[GX.65]` En «lo mío» los abiertos viajan TODOS; el `limit` sólo recorta los cerrados.
      // Sin esto, un vale devuelto o con factura pendiente más viejo que los últimos 200 se
      // quedaba fuera de la lista sin aviso. Los demás usos de `list()` no cambian.
      let filasDb: FilaDeGasto[];
      let abiertos_truncados = false;
      /** `[GX.95]` Los cerrados SÍ se recortan en `limit`; si hubo corte se DICE (antes, callado). */
      let cerrados_truncados = false;
      if (q.mine && !q.status) {
        const [abiertos, cerrados] = await Promise.all([
          b.clone().whereIn('status', [...ESTADOS_ABIERTOS]).limit(TOPE_ABIERTOS + 1),
          b.clone().whereNotIn('status', [...ESTADOS_ABIERTOS]).limit(limit + 1),
        ]);
        cerrados_truncados = cerrados.length > limit;
        const unidos = unirAbiertosYCerrados(abiertos as FilaDeGasto[], (cerrados as FilaDeGasto[]).slice(0, limit));
        filasDb = unidos.filas;
        abiertos_truncados = unidos.abiertos_truncados;
      } else {
        filasDb = await b;
      }
      const crudas = await Promise.all(filasDb.map(async (r: FilaDeGasto) => ({
        ...r, importe: Number(r.importe), monto_ocr: r.monto_ocr == null ? null : Number(r.monto_ocr),
        // `[GX.81]` La misma regla que la captura: aprobado sólo con cotización = debe la factura.
        provisional: r.provisional === true || (r.status === 'aprobada' && esSoloCotizacion(archivosDe(r.files))),
        files: await this.storage.signFiles(archivosDe(r.files)), // URL prefirmada (bucket privado)
      })));
      // `[GX.39]` La etapa de ejercicio, derivada en vivo de la vista. Una consulta por pagina.
      const kep = await this.keplerPorFolio(trx, crudas);
      // `[GX.65.3]` Proveedor por clave + gastos XA1001: DATO para las 3 columnas, no decisión.
      // Sólo en «lo mío»: las otras pantallas que usan list() no lo piden y no pagan la consulta.
      const gastos = q.mine ? await this.gastosPorSolicitud(trx, crudas) : new Map<string, string[]>();
      /**
       * `[GX.75]` La transferencia `XD2601` de esos gastos, en UN viaje — la MISMA lectura que el
       * Expediente. Con ella «Mis gastos» por fin llena «Pagados». Sólo en «lo mío», como los gastos.
       * `null` = no se pudo medir (sin ODS): la pantalla no afirma ni «pagado» ni «sin pago».
       */
      const transf = q.mine
        ? await leerTransferenciasDelGasto(trx, crudas.flatMap((r) =>
          datosKeplerDeLaFila(undefined, gastos, r.folio_solicitud, r.sucursal).gasto_folios
            .map((g) => ({ sucursal: r.sucursal, gasto_folio: g }))))
        : null;
      // `[GX.116]` En «lo mío», cuántas veces se editó cada vale y la última edición (el dueño ve lo que cambió).
      const ediciones = q.mine ? await this.edicionesDe(trx, crudas.map((r) => String((r as { id?: unknown }).id ?? ''))) : null;
      const rows = this.conEtapa(crudas, kep).map((r) => {
        const dk = datosKeplerDeLaFila(kep.get(this.claveKepler(String(r.folio_solicitud || ''), r.sucursal)),
          gastos, r.folio_solicitud, r.sucursal);
        const ed = ediciones?.get(String((r as { id?: unknown }).id ?? ''));
        return {
          ...r,
          ...dk,
          ...(q.mine ? { transferencias: transf ? transferenciasDelVale(r.sucursal, dk.gasto_folios, transf) : null } : {}),
          ...(ediciones ? { ediciones: ed?.ediciones ?? 0, ultima_edicion: ed?.ultima ?? null } : {}),
        };
      });

      const agg = await filtros(trx('finance.expense_proofs'), 'finance.expense_proofs')
        .groupBy('status').select('status', trx.raw('COUNT(*)::int AS n'));
      const by = Object.fromEntries(agg.map((r: Record<string, unknown>) => [String(r.status), Number(r.n)]));
      /**
       * ⚠️ `total` es el total que CUMPLE el filtro, no el largo de la página. Antes era
       * `rows.length`, o sea el `limit`: a quien tenía 340 gastos le decía «200».
       */
      const total = Object.values(by).reduce((a: number, n) => a + Number(n), 0);
      /**
       * `[GX.39]` Los contadores de ejercicio se cuentan **sobre las filas de la pagina**, no
       * con un `groupBy` propio, y por eso viajan aparte de `kpis`: la etapa no es una columna
       * de la tabla — sale de cruzar con Kepler, y cruzar los miles de folios del tenant para
       * pintar tres numeros costaria mas de lo que vale.
       *
       * ⚠️ Van declarados como lo que son (`de_la_pagina`), para que nadie los lea como el
       * total del universo. Es la trampa que GX.35 ya cobro una vez con estos mismos KPI.
       */
      const porEtapa: Record<string, number> = {};
      for (const r of rows) porEtapa[r.etapa] = (porEtapa[r.etapa] || 0) + 1;
      return {
        kpis: { total, recibidas: by['recibida'] || 0, validadas: by['validada'] || 0, rechazadas: by['rechazada'] || 0, en_revision: by['revision'] || 0 },
        etapas_de_la_pagina: porEtapa,
        // `[GX.65]` Si se alcanzó el tope de abiertos, se DICE. Siempre `false` fuera de «lo mío».
        abiertos_truncados,
        cerrados_truncados,
        rows,
      };
    });
  }

  /**
   * `[GX.27]` **El mes del historial**: cuántos levantamientos hubo cada día y cuánto sumaron.
   *
   * Es lo que dibuja el calendario. Devuelve **sólo los días con movimiento** — la rejilla
   * pinta los vacíos igual, y mandar 30 ceros por la red no agrega información.
   *
   * ⚠️ El corte del mes va en hora de **México**: un gasto levantado el 30 a las 20:00 de acá
   * ya es día 1 en UTC, y con el corte en UTC el total de octubre se comería el último día de
   * septiembre.
   *
   * ⚠️ `mine` NO es un filtro opcional de conveniencia: es el alcance. Cuando viene, la
   * consulta se acota a esa persona; cuando no, devuelve el de toda la empresa — y eso lo
   * decide el controller, que es quien sabe si hay god-mode.
   *
   * `[GX.78]` `filtro` sí es de conveniencia, y sólo ACHICA: estado, sucursal y quien levantó,
   * con las mismas tres igualdades de `pasaFiltroHistorial` (que la pantalla usa para la lista
   * del día). Se aplica DENTRO del alcance, nunca en su lugar.
   */
  async calendarioMes(
    mesPedido: string | undefined,
    opts: { mine?: string; filtro?: FiltroHistorial } = {},
  ): Promise<CalendarioDelMes> {
    const tenantId = this.tenantCtx.requireTenantId();
    const pedido = mesPedido == null || String(mesPedido).trim() === '' ? null : String(mesPedido).trim();
    const mes = mesValido(pedido) ?? hoyMx().slice(0, 7);
    const { desde, hasta } = rangoDelMes(mes);
    const filtro = opts.filtro ?? FILTRO_HISTORIAL_VACIO;

    return this.tk.run(async (trx) => {
      interface FilaCruda { dia: string; n: number; monto: string | number }
      /** El mes en el alcance, SIN filtro: de acá salen las opciones y el «de N». */
      const delMes = () => {
        const q = trx('finance.v_expense_proofs')
          .where({ tenant_id: tenantId })
          .modify(sinBorrados) // `[GX.115]`
          .whereRaw(`created_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`, [desde])
          .whereRaw(`created_at <  (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`, [hasta]);
        // `[GX.34]` Mismo criterio que la lista: el calendario de «Míos» y «Mis gastos»
        // tienen que contar lo mismo, o el mes dice 6 y la lista muestra 8.
        if (opts.mine) q.where((w: Knex.QueryBuilder) => w.where('created_by', opts.mine).orWhere('evidencia_por', opts.mine));
        return q;
      };

      const b = delMes()
        .groupByRaw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD')`)
        .orderByRaw('1 ASC')
        .select(
          trx.raw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS dia`),
          trx.raw('COUNT(*)::int AS n'),
          trx.raw('COALESCE(SUM(importe), 0)::numeric AS monto'));
      // `[GX.78]` Las MISMAS tres igualdades que `pasaFiltroHistorial`.
      if (filtro.estados.length) b.whereIn('status', filtro.estados);
      if (filtro.sucursal) b.where('sucursal', filtro.sucursal);
      if (filtro.persona) b.where('created_by', filtro.persona);

      // ~120 grupos al mes en prod (medido oct-2026): las tres listas del filtro se cuentan en
      // memoria con ellos. 20–45 ms las dos consultas juntas.
      const g = delMes()
        .groupBy('status', 'sucursal', 'created_by')
        .select('status', 'sucursal', 'created_by',
          trx.raw('COUNT(*)::int AS n'),
          trx.raw('COALESCE(SUM(importe), 0)::numeric AS monto'));

      const [filasDb, gruposDb] = await Promise.all([b, g]);
      const filas = filasDb as FilaCruda[];
      const crudos = gruposDb as GrupoDelMes[];
      const dias: DiaDelCalendario[] = filas.map((f) => ({
        dia: f.dia,
        n: Number(f.n) || 0,
        monto: Math.round((Number(f.monto) || 0) * 100) / 100,
      }));
      const grupos: GrupoDelMes[] = crudos.map((x) => ({ ...x, n: Number(x.n) || 0, monto: Number(x.monto) || 0 }));

      return {
        mes,
        // No-null = el mes que pidieron era ilegible y se cayó al actual. La pantalla lo dice.
        mes_pedido: pedido != null && mesValido(pedido) == null ? pedido : null,
        dias,
        total: totalDelMes(dias),
        alcance: opts.mine ? 'mios' : 'todos',
        filtro,
        total_sin_filtro: totalDelMes(grupos.map((x) => ({ dia: '', n: x.n, monto: x.monto }))),
        // En «Míos» no se ofrece filtrar por persona: la única es quien mira.
        facetas: facetasDelMes(grupos, filtro, !opts.mine),
      };
    });
  }

  /**
   * Una solicitud con sus adjuntos RE-FIRMADOS al momento de abrirla.
   *
   * La lista firma con TTL de 10 min. Quien revisa trabaja la bandeja un rato largo,
   * así que al abrir la fila 20 minutos después la URL ya venció y el archivo daba
   * error de firma — se veía como "no existe la imagen". Acá se firma de nuevo, y con
   * más aire (30 min) porque el visor queda abierto mientras se decide.
   */
  /**
   * `[GX.68]` **El expediente, con el alcance de quien lo abre.**
   *
   * `quien` es opcional para no romper a los llamadores internos, pero el controller SIEMPRE
   * lo pasa. ⚠️ Sin `quien` no se acota: eso es correcto acá porque el único borde HTTP que
   * llega hasta este metodo ya pasó por el guard — si mañana entra otro, que lo pase.
   */
  async detail(id: string, quien?: QuienAbreExpediente): Promise<ExpedienteDetalle> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const tieneCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'tiene_comprobacion');
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      const r: (ValeLeido & { id: string; status: string }) | undefined = await trx('finance.v_expense_proofs')
        .where({ id })
        .first(...(tieneCol ? ['tiene_comprobacion', 'comprobacion_nota'] : []),
          ...(clasCol ? ['clasificacion'] : []),
          'id', 'solicitante', 'departamento', 'departamento_code', 'sucursal',
          'fecha_gasto', 'folio_solicitud', 'proveedor',
          trx.raw('importe::numeric AS importe'), trx.raw('monto_ocr::numeric AS monto_ocr'), 'monto_match', 'revision_nota',
          'files', 'comentarios', 'status',
          // `[GX.68]` `evidencia_por` NO es decorativo: con `[GX.34]` quien sube la evidencia
          // tambien es dueño del vale, y sin esta columna `esDuenoDelVale` le diria que no.
          'validated_by', 'validated_at', 'motivo_rechazo', 'created_by', 'evidencia_por', 'created_at');
      if (!r) throw new NotFoundException('solicitud de reembolso no encontrada');

      /**
       * `[GX.68]` **El alcance.** Quien tiene `VER`/`COMPROBAR` (o es admin de plataforma)
       * abre cualquiera; el resto —quien sólo captura— abre **el suyo**.
       *
       * ⛔ El orden importa: primero se comprueba que el vale EXISTA (arriba) y recién
       * después de quién es. Al revés, un id inexistente y uno ajeno darían la misma
       * respuesta y no habría forma de distinguir «no está» de «no te toca».
       */
      if (quien) await this.autorizarLecturaExpediente(trx, r, quien);
      const files = typeof r.files === 'string' ? JSON.parse(r.files || '[]') : (r.files || []);
      // `[GX.39]` La etapa de ejercicio + el documento que Kepler genera al aplicar el gasto.
      const [conEtapa] = this.conEtapa([r], await this.keplerPorFolio(trx, [r]));
      const gasto_kepler = await this.gastoEnKepler(trx, r.folio_solicitud, r.sucursal);
      /**
       * `[GX.40]` El candidato a factura. Se busca con los datos del GASTO de Kepler (que trae
       * el RFC), no con los del expediente nuestro: el proveedor que escribio el capturista es
       * texto libre y el importe del vale puede diferir del documento contable.
       */
      const cfdi_sugerido = gasto_kepler
        ? await this.cfdiCandidato(trx, gasto_kepler.rfc, gasto_kepler.importe, gasto_kepler.fecha)
        : null;
      return {
        ...conEtapa,
        importe: Number(r.importe),
        monto_ocr: r.monto_ocr == null ? null : Number(r.monto_ocr),
        requiere_evidencia: requiereEvidencia(clasCol ? r.clasificacion : null),
        files: await this.storage.signFiles(files, 1800),
        gasto_kepler,
        cfdi_sugerido,
        // El front no puede distinguir "no adjuntaron nada" de "hay archivo pero no lo
        // puedo servir" si sólo recibe una url rota. Se lo decimos explícito.
        storage_ok: this.storage.isConfigured(),
      };
    });
  }

  async evidenciaPdf(id: string, archivo: string, quien: QuienAbreExpediente): Promise<{ stream: Readable; length?: number }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const carpeta = `finance/${tenantId}/expense-proofs/`;
    const llave = await this.tk.run(async (trx) => {
      const vale = await trx<DuenosDelVale & { id: string; files: unknown }>('finance.expense_proofs')
        .where({ id }).first('created_by', 'evidencia_por', 'files');
      if (!vale) throw new NotFoundException('solicitud de reembolso no encontrada');
      await this.autorizarLecturaExpediente(trx, vale, quien);
      if (typeof archivo !== 'string' || !archivo.startsWith(carpeta)
          || !/^[\w-]+\.[a-z0-9]+$/i.test(archivo.slice(carpeta.length))
          || !archivosDe(vale.files).some((f) => f && (f.public_id || f.url) === archivo
            && (f.kind === 'pdf' || /\.pdf$/i.test(archivo)))) {
        throw new NotFoundException('PDF no encontrado en este vale');
      }
      return archivo;
    });
    const pdf = await this.storage.readStream(llave);
    if (!pdf) throw new NotFoundException('PDF no disponible');
    return pdf;
  }

  private async autorizarLecturaExpediente(trx: Knex.Transaction, vale: DuenosDelVale, quien: QuienAbreExpediente): Promise<void> {
    if (puedeVerCualquierExpediente(quien, isPlatformAdminRole)) return;
    const yo = await this.identidadConNombre(trx, quien);
    if (!esDuenoDelVale(vale, yo)) throw new ForbiddenException(MENSAJE_EXPEDIENTE_AJENO);
  }

  /**
   * `[GX.39]` **El documento que Kepler genera cuando aprueban el gasto.**
   *
   * Pedido del usuario: *«jalar esa factura o ese documento que genera y agregarlo al gasto
   * como un tipo de expediente»*. Medido el 2026-09-28 en prod: lo que Kepler genera es el
   * **gasto `X-A-10`**, que apunta a nuestra solicitud por `c39`. Existe en el 100% de los
   * casos aplicados (8,899 de 8,899 gastos vienen de una solicitud).
   *
   * ⛔ **No es el CFDI, y eso hay que decirlo en vez de dibujarlo.** Kepler **no guarda el
   * UUID fiscal** — verificado dos veces de forma independiente: en MAT.1 (2026-07-17,
   * `fiscal.cfdi_assignments`) y otra vez acá, barriendo toda la familia `kdfe33*`, que
   * timbra **solo ventas** (genero U) y no contiene **ni un** gasto `X-A-10` ni una solicitud
   * `X-A-15`. Ademas solo el **36% de los gastos trae RFC** (3,203 de 8,899), asi que ni
   * siquiera se podria buscar el comprobante del proveedor para los otros dos tercios. Lo que
   * se publica es lo que existe; el CFDI se declara como hueco, no se inventa.
   *
   * Sale de `analytics.expense_documents` — vista derive-no-copy, cero materializacion.
   */
  private async gastoEnKepler(
    trx: Knex, folio?: string | null, sucursal?: string | null,
  ): Promise<{
    doc_tipo: string; doc_folio: string; fecha: string | null; importe: number; iva: number;
    concepto: string | null; beneficiario: string | null; rfc: string | null; clase: string | null;
    cfdi_disponible: false; cfdi_motivo: string;
  } | null> {
    const f = String(folio || '').trim();
    if (!f) return null;
    const reg = await trx.raw(`SELECT to_regclass('analytics.expense_documents') t`);
    if (!reg.rows[0]?.t) return null;
    const suc = String(sucursal || '').trim();
    const d: Record<string, unknown> | undefined = await trx('analytics.expense_documents')
      .where('tenant_id', this.tenantCtx.requireTenantId())
      .where('solicitud_folio', f)
      // ⚠️ Misma trampa que en `lookupSolicitud`: sin la sucursal, `.first()` toma una fila
      // arbitraria entre las plazas que comparten el folio y se muestra el gasto de otra tienda.
      .modify((qb: Knex.QueryBuilder) => { if (suc) qb.where('sucursal', suc); })
      .orderBy('fecha', 'desc')
      .first('doc_tipo', 'doc_folio', 'concepto', 'beneficiario', 'rfc', 'clase',
        trx.raw(`to_char(fecha,'YYYY-MM-DD') AS fecha`),
        trx.raw('importe::numeric AS importe'), trx.raw('iva::numeric AS iva'));
    if (!d) return null;
    return {
      doc_tipo: String(d['doc_tipo']), doc_folio: String(d['doc_folio']),
      fecha: (d['fecha'] as string) ?? null,
      importe: Number(d['importe'] ?? 0), iva: Number(d['iva'] ?? 0),
      concepto: (d['concepto'] as string) ?? null, beneficiario: (d['beneficiario'] as string) ?? null,
      rfc: (d['rfc'] as string) ?? null, clase: (d['clase'] as string) ?? null,
      cfdi_disponible: false,
      cfdi_motivo: 'Kepler no guarda el UUID fiscal del gasto (verificado). El CFDI del proveedor, cuando existe, se casa aparte por RFC e importe.',
    };
  }

  /**
   * `[GX.41]` ⭐ **Los vales que Kepler le asigna a esta persona por la caja «Solicita».**
   *
   * Pedido textual: *«lo que vas a leer en ese campo es un username, el cual debera coincidir
   * con alguno de nuestros usuarios en suite (…) va a aparecer ese vale en la seccion de "Mis
   * Gastos" en el perfil del usuario que vinculaste»*.
   *
   * ## No crea nada: DERIVA
   * Estos vales **no tienen expediente nuestro todavia**. No se insertan filas en
   * `expense_proofs` para «reservarlos» — eso seria materializar un documento que ya vive en
   * Kepler, y ademas dejaria basura el dia que el vale se cancele alla. Se leen en vivo de
   * `analytics.expense_requests` (vista derive-no-copy) y se vuelven expediente **recien
   * cuando la persona les sube la evidencia**, por el camino normal (`create`).
   *
   * ## ⛔ El que YA capturo no se muestra dos veces
   * El `NOT EXISTS` cruza por **folio + sucursal**, no por folio solo: 373 folios viven en mas
   * de una plaza y excluir por folio pelado le escondería a alguien el vale de su tienda
   * porque otra ya lo capturo. Verificado en prod: los 9 expedientes que existen casan por el
   * par exacto.
   *
   * ## ⚠️ Lo que se deja afuera, con motivo
   * Los **cancelados** en Kepler (`estado = 'C'`). Un vale cancelado en la lista de «te toca
   * subir la evidencia» es ruido, y una lista con ruido ensena a ignorarla. Lo aplicado SI se
   * muestra: puede seguir necesitando su comprobante.
   */
  async valesAsignados(username?: string, limit = 50, search?: string): Promise<ValesAsignadosRespuesta> {
    this.tenantCtx.requireTenantId();
    const tope = Math.min(200, Math.max(1, Number(limit) || 50));
    const nada: ValesAsignadosRespuesta = { vales: [], truncado: false };
    /**
     * ⚠️ El username, NO `full_name`. `created_by` guarda `full_name || username` porque es
     * lo que se le muestra a una persona; la caja de Kepler trae el **usuario**. Mezclarlos
     * haria que a quien tiene nombre completo cargado no le llegara ningun vale, en silencio.
     */
    const u = normalizarUsuarioKepler(username);
    if (u.length < LARGO_MINIMO_USUARIO) return nada;

    return this.tk.run(async (trx) => {
      const reg = await trx.raw(`SELECT to_regclass('analytics.expense_requests') t`);
      if (!reg.rows[0]?.t) return nada;
      const tenantId = this.tenantCtx.requireTenantId();

      /**
       * `[GX.108]` El NOMBRE de esta persona, si sirve para ligar: medido en prod el 2026-11-10, la
       * caja «Solicita» trae nombres en vez de usuarios y 1,600 solicitudes sin vale no le llegaban a
       * nadie (474 se ligan por nombre). ⛔ Sólo si NINGÚN otro usuario tiene todas sus palabras (si no, le
       * enseñaría a uno el gasto del otro) y si tiene dos palabras o más (una sola es un área).
       */
      const yoUsuario = String(username ?? '');
      const [yo] = (await trx.raw(SQL_MI_NOMBRE_LIGABLE, [tenantId, yoUsuario, tenantId, yoUsuario])).rows as { nom: string }[];
      const miNombre = yo && nombreLigable(yo.nom) ? yo.nom : null;

      const rows: Record<string, unknown>[] = await trx('analytics.expense_requests as r')
        .where('r.tenant_id', tenantId)
        /**
         * La vista YA publica `solicitante` normalizado. Se vuelve a normalizar igual: asi la
         * igualdad no depende de una decision interna de la vista, que puede cambiar sin que
         * nadie toque este archivo. No cuesta un indice — sobre una vista de `kepler_ods` no
         * hay ninguno que perder.
         */
        .modify(solicitaDe, u, miNombre)
        .whereRaw(`coalesce(btrim(r.estado),'') <> 'C'`)
        /**
         * `[GX.95]` **Sólo desde que la Suite arrancó en ESA sucursal** (su primer vale). Medido en
         * prod el 2026-11-05: 3 solicitudes de antes del arranque (la más vieja, de enero) salían
         * en rojo «Falta tu evidencia» para siempre. Antes del arranque no había dónde subirla: es
         * historia, no trabajo pendiente. Es la MISMA frontera que el buscador (`[GX.88]`). Una
         * sucursal sin ningún vale todavía no arrancó: no le toca nada.
         *
         * `[GX.107]` Contado por la fecha de CAPTURA (o la del documento, la más nueva): una solicitud
         * capturada después del arranque con la fecha de una póliza vieja SÍ le llega; su fecha sólo
         * se muestra. Lo fechado Y capturado antes del arranque sigue fuera.
         */
        // `[GX.114]` Como unión a un agregado por sucursal (antes, subconsulta por fila: 1.55 s).
        .modify(desdeSuSucursal, tenantId)
        // `[GX.95]` La caja de búsqueda de «Mis gastos» también filtra lo asignado: antes lo
        // asignado salía siempre, coincidiera o no con lo que se buscaba.
        .modify((qb) => {
          const t = String(search ?? '').trim();
          if (!t) return;
          const like = `%${t}%`;
          qb.where((w) => w.whereILike('r.folio', like).orWhereILike('r.beneficiario', like).orWhereILike('r.concepto', like));
        })
        // `[GX.114]` Sin vale en la Suite, como anti-unión (antes `NOT EXISTS` por fila: 0.37 s).
        .modify(sinValeEnLaSuite)
        /**
         * ⚠️ **Dos criterios, no uno.** Con `fecha` sola el orden es arbitrario entre los del
         * mismo dia —que es el caso normal, porque se levantan de a tandas— y la lista se
         * reacomoda sola entre recargas. El folio desempata y la deja quieta.
         */
        // `[GX.108]` Lo más nuevo por CAPTURA o por documento: una solicitud capturada hoy con la
        // fecha de una póliza de enero no se va al fondo (ni es la primera que corta el tope).
        .orderByRaw(`${SQL_MAS_RECIENTE_PRIMERO}, r.folio ASC`)
        // Una fila de más delata el corte (`truncado`): cortar callado es el defecto de GX.65.
        .limit(tope + 1)
        .select('r.sucursal', 'r.folio', 'r.solicitante', 'r.beneficiario', 'r.concepto',
          'r.estado', 'r.aplicada', trx.raw(`to_char(r.fecha,'YYYY-MM-DD') AS fecha`),
          trx.raw(`to_char(r.capturado_at,'YYYY-MM-DD') AS capturado`),
          trx.raw('r.importe::numeric AS importe'));

      const vales = rows.slice(0, tope).map((r): ValeAsignado => ({
        sucursal: String(r['sucursal'] ?? ''),
        folio: String(r['folio'] ?? ''),
        fecha: (r['fecha'] as string) ?? null,
        capturado: (r['capturado'] as string) ?? null,
        importe: Number(r['importe'] ?? 0),
        solicita: (r['solicitante'] as string) ?? null,
        // El destinatario sale del MISMO vale de Kepler, como pidio el usuario.
        destinatario: (r['beneficiario'] as string) ?? null,
        concepto: (r['concepto'] as string) ?? null,
        estado: (r['estado'] as string) ?? null,
        aplicada: r['aplicada'] === null || r['aplicada'] === undefined ? null : !!r['aplicada'],
        vinculado_por: 'solicita',
      }));
      return { vales, truncado: rows.length > tope };
    });
  }

  /**
   * `[GX.40]` **El CFDI del gasto: SUGERENCIA, nunca hecho.**
   *
   * Pedido del usuario: *«jalar esa factura o ese documento que genera y agregarlo al gasto
   * como un tipo de expediente»*. Se puede — pero no desde Kepler, y no para todos. Medido el
   * 2026-09-29 en prod, y estos numeros son el contrato de esta funcion:
   *
   * ```
   *   de 8,899 gastos X-A-10
   *     3,203 (36.0%)  traen RFC del beneficiario
   *     2,163 (24.3%)  el emisor esta en fiscal.cfdis
   *     1,596 (17.9%)  hay un CFDI con el mismo importe (±$1)
   *       880 ( 9.9%)  ...y fecha dentro de 5 dias
   *       743 ( 8.4%)  UN SOLO candidato: sin ambiguedad
   * ```
   *
   * ⛔ **Kepler no guarda el UUID fiscal** — barrido el 2026-09-29: las 200 columnas de
   * `kdm1` para `X-A-15` dan **37 con dato y ninguna con UUID**; `kdm2` tiene **0 lineas**
   * para estos documentos; la familia `kdfe33*` timbra **solo ventas** (genero U). Ya estaba
   * verificado en MAT.1 (2026-07-17). Asi que el enlace es **heuristico** y por eso se
   * devuelve como candidato con su motivo, no como dato del expediente (ADR-016: el motor
   * sugiere, la persona confirma).
   *
   * ⚠️ **Con mas de un candidato NO se elige.** Elegir el primero seria pegarle al gasto la
   * factura equivocada del proveedor correcto — un error que se ve bien y nadie audita.
   *
   * ⚠️ Y el «documento» son **datos, no un archivo**: de 168,245 CFDIs, **0 tienen PDF** y
   * 1,015 XML (0.6%). Lo que se adjunta es el UUID + serie/folio + emisor + total.
   */
  private async cfdiCandidato(
    trx: Knex, rfc?: string | null, importe?: number | null, fecha?: string | null,
  ): Promise<{
    estado: 'unico' | 'ambiguo' | 'sin_candidato' | 'sin_rfc' | 'sin_fuente';
    motivo: string;
    cfdi: { uuid: string; serie: string | null; folio: string | null; emisor: string | null;
            total: number; fecha: string | null; estatus_sat: string | null; tiene_xml: boolean } | null;
    otros: number;
  }> {
    const nada = (estado: 'sin_rfc' | 'sin_fuente' | 'sin_candidato', motivo: string) =>
      ({ estado, motivo, cfdi: null, otros: 0 });

    const r = String(rfc || '').trim().toUpperCase();
    // ⚠️ Sin RFC no se busca por nombre: dos proveedores distintos se llaman parecido y el
    // 64% de los gastos no lo trae. Se DECLARA el motivo en vez de devolver vacio a secas.
    if (!r) return nada('sin_rfc', 'El gasto no trae el RFC del proveedor (lo trae el 36% en Kepler), asi que no hay por donde buscar su factura.');
    if (!Number(importe) || !fecha) return nada('sin_rfc', 'Falta el importe o la fecha del gasto para poder cuadrar una factura.');

    const reg = await trx.raw(`SELECT to_regclass('fiscal.cfdis') t`);
    if (!reg.rows[0]?.t) return nada('sin_fuente', 'No hay CFDI cargados en esta base.');

    const cands: Record<string, unknown>[] = await trx('fiscal.cfdis')
      .where('tenant_id', this.tenantCtx.requireTenantId())
      .whereRaw('upper(emisor_rfc) = ?', [r])
      .whereRaw('abs(total - ?::numeric) <= 1', [Number(importe)])
      .whereRaw(`abs(fecha::date - ?::date) <= 5`, [fecha])
      .orderByRaw(`abs(fecha::date - ?::date) ASC`, [fecha])
      .limit(5)
      .select('uuid', 'serie', 'folio', 'emisor_nombre', 'estatus_sat',
        trx.raw('total::numeric AS total'), trx.raw(`to_char(fecha,'YYYY-MM-DD') AS fecha`),
        trx.raw('(xml IS NOT NULL) AS tiene_xml'));

    if (!cands.length) {
      return nada('sin_candidato', 'Ninguna factura de ese proveedor cuadra con el importe y la fecha del gasto.');
    }
    const c = cands[0];
    const uno = {
      uuid: String(c['uuid']), serie: (c['serie'] as string) ?? null, folio: (c['folio'] as string) ?? null,
      emisor: (c['emisor_nombre'] as string) ?? null, total: Number(c['total'] ?? 0),
      fecha: (c['fecha'] as string) ?? null, estatus_sat: (c['estatus_sat'] as string) ?? null,
      tiene_xml: !!c['tiene_xml'],
    };
    if (cands.length > 1) {
      // ⛔ Se devuelve el mas cercano en fecha pero MARCADO como ambiguo, para que la pantalla
      // lo muestre como «hay N que cuadran» y no como la factura del gasto.
      return { estado: 'ambiguo', otros: cands.length - 1, cfdi: uno,
        motivo: `Hay ${cands.length} facturas de ese proveedor que cuadran. Ninguna se da por buena sin que alguien la confirme.` };
    }
    return { estado: 'unico', otros: 0, cfdi: uno,
      motivo: 'Una sola factura de ese proveedor cuadra en importe y fecha. Falta que alguien la confirme.' };
  }

  /**
   * `[GX.14]` El ALCANCE de quien pregunta: ¿ve todo, o sólo lo suyo?
   *
   * Estaba escrito adentro de `searchSolicitudes`. Lo saqué porque el resumen necesita
   * exactamente el mismo recorte, y copiarlo habría dejado dos alcances que se separan
   * — justo el defecto que ADR-056 mide. Las `claves` son los nombres normalizados
   * (áreas asignadas + el propio) contra los que se compara `expense_requests.solicitante`.
   *
   * PÚBLICO desde `[GX.15]`: lo consume también `ExpedienteGastoService`, porque el recorte
   * por áreas es la regla que decide quién abre el gasto ajeno y dos copias se separan.
   *
   * `veTodo=false` y `claves=[]` NO significa «todo»: significa que quien llama tiene que
   * exigir folio exacto o devolver vacío. Cada llamador lo decide y lo dice.
   */
  async alcanceDelUsuario(
    trx: any,
    user?: { sub?: string; role_name?: string; permissions?: Record<string, boolean> },
  ): Promise<{ veTodo: boolean; claves: string[] }> {
    const veTodo = isPlatformAdminRole(user?.role_name) || user?.permissions?.[Permission.FINANCE_EXPENSES_VER_ALL] === true;
    const claves: string[] = [];
    if (!veTodo && user?.sub) {
      const u = await trx('users').where({ id: user.sub }).first('nombre', 'finance_expense_area_ids');
      const norm = (v: any) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase() || null;
      const ids: string[] = Array.isArray(u?.finance_expense_area_ids) ? u.finance_expense_area_ids.filter(Boolean) : [];
      const areas = ids.length ? (await trx('finance.expense_areas').whereIn('id', ids).pluck('norm_key')).map(norm).filter(Boolean) : [];
      const n = norm(u?.nombre);
      for (const k of [...areas, ...(n ? [n] : [])]) if (k && claves.indexOf(k) === -1) claves.push(k);
    }
    return { veTodo, claves };
  }

  /**
   * Busca la SOLICITUD (XA1501) contra la que se va a subir el comprobante.
   *
   * Antes el capturista buscaba el GASTO (XA1001) y su captura caía en otra tabla, en
   * paralelo al tablero. Una sola llave: la solicitud.
   *
   * El folio se resuelve por VALOR NUMÉRICO, no por sufijo: el capturista teclea los
   * últimos dígitos ("23", "8489") y eso casa con `0000023` / `0008489`. Hacerlo con
   * `right(folio,4)` funcionaría hoy y empezaría a devolver el documento equivocado en
   * cuanto el consecutivo del CEDIS pase de 9,999 — va en 8,489.
   *
   * Alcance: con áreas asignadas se busca dentro de ellas. SIN áreas (hoy: los 113
   * usuarios) no se devuelve el catálogo entero ni se bloquea todo — se exige folio
   * EXACTO. Así el capturista sube lo que le dieron sin poder pasear por el gasto ajeno.
   */
  /**
   * `[GX.49]` ⭐ **Abrir UN vale concreto. No es buscar.**
   *
   * `searchSolicitudes` filtra a **las solicitudes de HOY** (GX.18: el desplegable no debe
   * traer ruido cuando alguien teclea). Esa regla es correcta para teclear y **equivocada para
   * abrir**: un vale que Kepler le asignó a la persona puede ser de ayer o de la semana pasada
   * — medido, el gasto tarda de horas a semanas — y el botón «Subir evidencia» llevaba a una
   * pantalla **que no podía abrirlo**. La pantalla se veía bien; simplemente no pasaba nada.
   *
   * ## ⛔ Por qué exige folio Y sucursal, y por qué eso no abre una pesca
   * Sin el filtro de fecha, el universo pescable pasaría de las ~30 solicitudes de hoy a las
   * 10,082 del histórico. Por eso esto **no es una búsqueda**: pide los dos datos, devuelve
   * **como mucho una** fila y no acepta coincidencias parciales. Con folio y plaza exactos ya
   * se sabe qué vale se quiere — no hay nada que enumerar.
   *
   * ⚠️ Y el recorte por alcance **no se toca**: se aplica igual que en el buscador. Lo único
   * que se relaja es la fecha.
   */
  async solicitudExacta(
    folio: string, sucursal: string,
    user?: { sub?: string; role_name?: string; permissions?: Record<string, boolean> },
  ): Promise<SolicitudKepler[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    const f = String(folio || '').trim();
    const s = String(sucursal || '').trim();
    // ⛔ Los DOS o nada: con uno solo esto seria el buscador sin filtro de fecha.
    if (!f || !s) return [];

    return this.tk.run(async (trx) => {
      /**
       * ⛔ **Sin recorte por areas, igual que el buscador con la igualdad de folio.**
       *
       * Se intento aplicarlo y **rompio el caso que esta funcion existe para resolver**: el
       * alcance compara contra `solicitante` normalizado, y un vale asignado por Kepler trae
       * ahi el USERNAME (`DEMO_CAPTURA`), mientras que las claves del alcance son el NOMBRE de
       * la persona y sus areas. No casan — y el endpoint devolvia 0 para el vale propio.
       *
       * El buscador ya permitia el folio exacto sin areas, con este razonamiento textual:
       * «subi lo que te dieron». Aca se pide ademas la sucursal, asi que es mas estricto que
       * eso, no menos.
       */
      const b = trx('analytics.expense_requests as r')
        .where('r.tenant_id', tenantId)
        .where('r.sucursal', s)
        .where('r.estado', '<>', 'C')
        // Igualdad numerica, igual que el buscador: '97001' encuentra '0097001' y nada mas.
        .whereRaw("NULLIF(regexp_replace(r.folio,'[^0-9]','','g'),'')::bigint = ?", [Number(f.replace(/[^0-9]/g, '')) || -1]);
      return b.limit(1).select(
        'r.folio', 'r.sucursal', 'r.beneficiario', 'r.solicitante', 'r.concepto', 'r.estado',
        'r.rfc', 'r.autoriza', 'r.referencia', 'r.cuenta_clave', 'r.usuario',
        trx.raw(`to_char(r.fecha,'YYYY-MM-DD') AS fecha`),
        trx.raw('r.importe::numeric AS importe'), trx.raw('r.iva::numeric AS iva'),
      );
    });
  }

  async searchSolicitudes(term: string, limit = 20, user?: { sub?: string; role_name?: string; permissions?: Record<string, boolean> }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const q = String(term || '').trim();
    // Un solo digito vale si es numero: la igualdad de folio es exacta y no genera ruido.
    // Para texto si se piden 2, porque ahi es LIKE.
    if (!q.length || (q.length < 2 && !/^[0-9]+$/.test(q))) return [];
    const lim = Math.min(50, Math.max(1, Number(limit) || 20));
    return this.tk.run(async (trx) => {
      const { veTodo, claves } = await this.alcanceDelUsuario(trx, user);
      const cols = await trx.raw(`SELECT 1 FROM information_schema.columns
        WHERE table_schema='analytics' AND table_name='expense_requests' AND column_name='acreedor'`);
      const conAcreedor = (cols.rows || []).length > 0;
      const soloNumeros = /^\d+$/.test(q);
      const b = trx('analytics.expense_requests as r').where('r.tenant_id', tenantId).where('r.estado', '<>', 'C');
      // [GX.14] El monto también busca — pero SÓLO dentro del alcance.
      // El folio numérico se permite sin áreas a propósito («subí lo que te dieron»); abrir
      // el monto con la misma manga dejaría pescar el gasto ajeno tecleando cifras hasta
      // que caiga algo. Por eso el monto cuelga de `veTodo || claves.length` y el folio no.
      const montoBuscable = (veTodo || claves.length > 0) && Number(q) > 0;
    /**
     * `[GX.18]` **Sólo las solicitudes de HOY.** Pedido del usuario: el levantamiento se hace
     * el mismo día, así que una solicitud vieja en el desplegable es ruido — y peor, invita a
     * capturar contra el folio equivocado cuando dos se parecen.
     *
     * El día es el de México, no el del servidor: `fecha` es un `date` de Kepler y a las 19:00
     * de Morelia ya es el día siguiente en UTC. Con `current_date` pelado, media tarde de
     * trabajo desaparecería del buscador.
     *
     * ## `[GX.88]` Salvo el FOLIO EXACTO (2026-10-30)
     * «Sólo hoy» dejaba sin camino a la solicitud de ayer: medido en prod, 104 solicitudes de
     * Kepler desde el 2-oct no tenían vale, 99 de días anteriores, y 53 de ellas tampoco le
     * aparecían a nadie en «Mis gastos» (el solicitante de Kepler no casa con ningún usuario).
     * Ahora el folio EXACTO encuentra la solicitud de cualquier fecha **que todavía no tenga
     * vale**. Lo demás (parcial, monto, texto) sigue siendo de hoy: ahí sí es ruido.
     *
     * ⛔ «Cualquier fecha» = desde el primer vale de la Suite, con la fecha como constante. Sin
     * ese límite la igualdad de folio recorre `kepler_ods.kdm1` entero (30 s medido); con él usa
     * `ix_kdm1_compra_fecha`.
     */
    const hoySql = "r.fecha = (now() AT TIME ZONE 'America/Mexico_City')::date";
    const folioIgual = "NULLIF(regexp_replace(r.folio,'[^0-9]','','g'),'')::bigint = ?";
      if (soloNumeros) {
        const desdeSuite = await this.inicioDeLaSuite(trx, tenantId);
        b.andWhere((top: Knex.QueryBuilder) => {
          const sinVale = function (this: Knex.QueryBuilder) {
            this.select(trx.raw('1')).from('finance.expense_proofs as p')
              .whereRaw('p.tenant_id = r.tenant_id')
              .whereRaw('p.folio_solicitud = r.folio')
              .whereRaw('p.sucursal = r.sucursal');
          };
          // [GX.88] El folio exacto, de cualquier fecha desde la Suite, si todavía no tiene vale.
          if (desdeSuite) {
            top.orWhere((v: Knex.QueryBuilder) => {
              v.where('r.fecha', '>=', desdeSuite).whereRaw(folioIgual, [Number(q)]).whereNotExists(sinVale);
            });
          }
          // [GX.107] Y el folio exacto (sin vale) desde el arranque por la fecha EFECTIVA (la de
          // captura si es más nueva): una solicitud capturada hoy con la fecha de una póliza de enero
          // también se encuentra; su fecha sólo se muestra. Por texto, con sus ceros, para usar el
          // índice del folio. ⛔ No de cualquier fecha: eso abría por folio 8,323 solicitudes de antes
          // de la Suite (medido en prod, auditoría del 2026-11-10), también a quien no tiene áreas.
          const candidatos = candidatosDeFolio(Number(q));
          if (desdeSuite && candidatos.length) {
            top.orWhere((v: Knex.QueryBuilder) => {
              folioExactoDesde(v, candidatos, desdeSuite).whereNotExists(sinVale);
            });
          }
          // Lo de hoy, igual que siempre (con vale o sin él: el alta ya avisa si está repetido).
          top.orWhere((w: Knex.QueryBuilder) => {
          w.whereRaw(hoySql);
          w.andWhere((x: Knex.QueryBuilder) => {
          // Igualdad numérica: '23' encuentra '0000023' y nada más.
          x.whereRaw(folioIgual, [Number(q)]);
          /**
           * `[GX.17]` **Y las coincidencias PARCIALES, para quien ya puede ver su cartera.**
           *
           * Con sólo la igualdad, teclear `9843` devuelve como mucho UNA fila —la del folio
           * `0009843`— y para cualquier otra cosa el desplegable sale vacío. Reportado tal
           * cual: «al buscarlo quiero que desglose los que coincidan». El texto de ayuda
           * («con los últimos dígitos basta») describía el relleno con ceros, no una búsqueda
           * parcial: `199` no encontraba `0071199`, y eso se lee como que el buscador no anda.
           *
           * ⛔ Cuelga de `veTodo || claves.length` A PROPÓSITO. La igualdad exacta se permite
           * SIN áreas asignadas («subí lo que te dieron») justamente porque no deja pescar:
           * hay que saber el folio. Abrir el parcial con esa misma manga dejaría teclear `1`
           * y enumerar el gasto ajeno. Quien no tiene áreas sigue con la igualdad de antes.
           */
          if (veTodo || claves.length) x.orWhereILike('r.folio', `%${q}%`);
          if (montoBuscable) x.orWhereRaw('round(r.importe::numeric) = ?', [Math.round(Number(q))]);
          });
          });
        });
      } else if (veTodo || claves.length) {
        // [GX.14] Antes sólo beneficiario. Se suman CONCEPTO y CUENTA porque es como la
        // gente busca de verdad («maniobras», «GG014»), y los dos campos ya viajan en el
        // SELECT de abajo — mostrarlos y no dejar buscarlos era el defecto.
        b.andWhereRaw(hoySql);
        b.andWhere((w: any) => {
          w.whereILike('r.beneficiario', `%${q}%`);
          if (conAcreedor) w.orWhereILike('r.acreedor', `%${q}%`);
          w.orWhereILike('r.concepto', `%${q}%`);
          w.orWhereILike('r.cuenta_clave', `%${q}%`);
        });
      } else {
        return []; // sin áreas y sin folio: no se pasea el gasto ajeno
      }
      if (!veTodo && claves.length) {
        b.whereRaw("upper(regexp_replace(btrim(r.solicitante),'\\s+',' ','g')) = ANY(?::text[])", [claves]);
      }
      const rows = await b
        // [GX.107] El folio exacto primero: con fecha vieja no lo tapan los parciales de hoy (tope 20).
        .modify((o: Knex.QueryBuilder) => { if (soloNumeros) o.orderByRaw(sqlFolioExactoPrimero('r.folio'), [Number(q)]); })
        .orderByRaw(SQL_MAS_RECIENTE_PRIMERO).limit(lim)
        /**
         * [GX.21] Se suman las columnas que la vista YA calculaba y nadie pedia: el RFC,
         * el IVA, quien autoriza, la referencia y la cuenta contable. Son para la vista
         * previa del alta -- «todos los datos que se jalan de Kepler».
         *
         * No cuesta una consulta mas: `analytics.expense_requests` las trae en la misma
         * fila. Lo que costaba era NO traerlas: la pantalla mostraba cinco campos de una
         * solicitud que tiene quince, y nadie podia comprobar que fuera la correcta.
         */
        .select('r.folio', 'r.sucursal', 'r.fecha', 'r.solicitante', 'r.concepto', 'r.estado', 'r.aplicada',
          'r.rfc', 'r.autoriza', 'r.referencia', 'r.cuenta_clave', 'r.usuario', 'r.forma_pago',
          trx.raw('r.importe::numeric AS importe'), trx.raw('r.iva::numeric AS iva'),
          trx.raw(conAcreedor ? 'COALESCE(r.acreedor, r.beneficiario) AS beneficiario' : 'r.beneficiario AS beneficiario'));
      return rows.map((r: any) => ({ ...r, importe: Number(r.importe) || 0 }));
    });
  }

  /**
   * `[GX.14]` **Resumen de lo que ESTA persona pidió.** Lo que en el tablero de Finanzas
   * es la vista de toda la empresa, acá es la de quien gasta: cuánto pidió, en qué quedó,
   * a quién, y — el dato que justifica la fase — cuántas veces declaró cómo lo pagó.
   *
   * Sale de `analytics.expense_requests` (la vista viva sobre Kepler), no de los
   * expedientes: lo que hay que resumir es **lo que pidió**, exista expediente o no.
   *
   * ⚠️ **Alcance.** Se recorta con la MISMA regla que la búsqueda (`alcanceDelUsuario`).
   * Quien no tiene áreas asignadas ni nombre que casar **no recibe ceros**: recibe
   * `medido: false` con el motivo. Un cero aquí se leería como «no pediste nada», que es
   * una afirmación distinta de «no puedo saberlo» (ADR-056).
   */
  async resumenDelSolicitante(
    periodo: '12m' | 'mes',
    user?: { sub?: string; role_name?: string; permissions?: Record<string, boolean> },
  ) {
    const tenantId = this.tenantCtx.requireTenantId();
    const meses = periodo === 'mes' ? 0 : 12;
    return this.tk.run(async (trx) => {
      const { veTodo, claves } = await this.alcanceDelUsuario(trx, user);
      const vacio = {
        periodo, medido: false as const,
        motivo: 'no hay cómo saber cuáles solicitudes son tuyas: tu usuario no tiene áreas de gasto asignadas ni un nombre que case con el solicitante de Kepler',
        totales: null, por_mes: [], por_estado: [], top_beneficiarios: [], forma_pago: null, evidencia: null,
      };
      if (!veTodo && claves.length === 0) return vacio;

      // Base común: el periodo y el recorte por solicitante. `estado <> 'C'` NO se aplica
      // acá: una cancelada también es algo que pediste, y el desglose la muestra aparte.
      const base = () => {
        const b = trx('analytics.expense_requests as r').where('r.tenant_id', tenantId);
        if (periodo === 'mes') b.whereRaw("r.fecha >= date_trunc('month', current_date)");
        else b.whereRaw(`r.fecha >= current_date - interval '${meses} months'`);
        b.whereRaw('r.fecha <= current_date');
        // `[GX.75]` `'\\s+'`: con una sola barra JS se la come y a Postgres llegaba `'s+'`.
        if (!veTodo) b.whereRaw("upper(regexp_replace(btrim(r.solicitante),'\\s+',' ','g')) = ANY(?::text[])", [claves]);
        return b;
      };

      const [tot] = await base().select(
        trx.raw('COUNT(*)::int AS n'),
        trx.raw('COALESCE(SUM(r.importe),0)::numeric AS monto'),
        trx.raw('AVG(NULLIF(r.importe,0))::numeric AS promedio'),
        trx.raw('MAX(r.importe)::numeric AS mayor'),
        // El hallazgo: cuántas de sus propias solicitudes traen `forma_pago` en Kepler.
        trx.raw("COUNT(*) FILTER (WHERE NULLIF(btrim(r.forma_pago),'') IS NOT NULL)::int AS con_forma_pago"),
      );

      // Siempre 7 meses de barras, aunque el periodo sea el mes: la tendencia es lo que
      // se lee de un vistazo, y recortarla a una sola barra no dice nada.
      const porMes = await trx('analytics.expense_requests as r')
        .where('r.tenant_id', tenantId)
        .whereRaw("r.fecha >= date_trunc('month', current_date) - interval '6 months'")
        .whereRaw('r.fecha <= current_date')
        .modify((b: Knex.QueryBuilder) => { if (!veTodo) b.whereRaw("upper(regexp_replace(btrim(r.solicitante),'\\s+',' ','g')) = ANY(?::text[])", [claves]); })
        .groupByRaw("to_char(r.fecha,'YYYY-MM')")
        .orderByRaw("to_char(r.fecha,'YYYY-MM')")
        .select(trx.raw("to_char(r.fecha,'YYYY-MM') AS mes"), trx.raw('COUNT(*)::int AS n'), trx.raw('COALESCE(SUM(r.importe),0)::numeric AS monto'));

      const porEstado = await base().groupBy('r.estado').orderByRaw('SUM(r.importe) DESC NULLS LAST')
        .select('r.estado', trx.raw('COUNT(*)::int AS n'), trx.raw('COALESCE(SUM(r.importe),0)::numeric AS monto'));

      const topBenef = await base().whereRaw("NULLIF(btrim(r.beneficiario),'') IS NOT NULL")
        .groupBy('r.beneficiario').orderByRaw('SUM(r.importe) DESC NULLS LAST').limit(6)
        .select('r.beneficiario', trx.raw('COUNT(*)::int AS n'), trx.raw('COALESCE(SUM(r.importe),0)::numeric AS monto'));

      // Evidencia: cuántos de SUS folios ya tienen expediente en la Suite. Se cruza por el
      // par (sucursal, folio) — el folio solo NO identifica: es único por sucursal (GX.11).
      const [ev] = await base()
        .leftJoin('finance.expense_proofs as p', function (this: any) {
          this.on('p.folio_solicitud', '=', 'r.folio').andOn('p.sucursal', '=', 'r.sucursal');
        })
        .select(trx.raw('COUNT(DISTINCT (r.sucursal, r.folio))::int AS total'),
                trx.raw('COUNT(DISTINCT (r.sucursal, r.folio)) FILTER (WHERE p.id IS NOT NULL)::int AS con_expediente'));

      const ESTADO_LABEL: Record<string, string> = {
        // G-PAG.1: la `F` es «Kepler ya le generó su gasto», no «el dinero salió» (eso lo dice el pago del cargo).
        F: 'Aplicada — con su gasto en Kepler', A: 'Autorizada, sin ejercer', N: 'Por ejercer', C: 'Cancelada',
      };
      const num = (v: any) => (v == null ? null : Number(v));
      const mesActual = new Date().toISOString().slice(0, 7);

      return {
        periodo, medido: true as const, motivo: null,
        alcance: veTodo ? 'todo' : `${claves.length} clave(s) de solicitante`,
        totales: {
          n: Number(tot?.n) || 0,
          monto: Number(tot?.monto) || 0,
          // NULL, no 0: sin solicitudes no hay promedio ni máximo que publicar.
          promedio: num(tot?.promedio),
          mayor: num(tot?.mayor),
        },
        por_mes: porMes.map((m: any) => ({ mes: m.mes, n: Number(m.n), monto: Number(m.monto), en_curso: m.mes === mesActual })),
        por_estado: porEstado.map((e: any) => ({ estado: e.estado, label: ESTADO_LABEL[e.estado] || e.estado, n: Number(e.n), monto: Number(e.monto) })),
        top_beneficiarios: topBenef.map((b: any) => ({ beneficiario: b.beneficiario, n: Number(b.n), monto: Number(b.monto) })),
        // Los dos huecos que la fase existe para cerrar, con su denominador a la vista.
        forma_pago: { declarada: Number(tot?.con_forma_pago) || 0, total: Number(tot?.n) || 0 },
        evidencia: { con_expediente: Number(ev?.con_expediente) || 0, total: Number(ev?.total) || 0 },
      };
    });
  }

  /**
   * `[GX.17]` **Lo que espera luz verde**, agrupado por fecha y por departamento.
   *
   * Alimenta la pantalla de Aprobación. Devuelve los expedientes en `recibida` — el estado
   * en el que `create()` los deja — enriquecidos con el área de la solicitud de Kepler,
   * porque el `departamento` que capturó la persona muchas veces es una plaza (`Sucursal
   * 00`) y no un departamento.
   *
   * ⚠️ El cruce con la solicitud va por `(sucursal, folio)`, nunca por folio solo: en
   * Kepler el folio es único por plaza (GX.11, donde ya costó: 373 folios viven en más de
   * una). Y va en un SEGUNDO viaje, no en un JOIN: `expense_requests` es una vista sobre el
   * ODS y unirla contra una tabla nuestra es lo que la Fase GX.15 midió pasarse de 90 s.
   */
  async porAprobar(limit = 500): Promise<RespuestaPorAprobar> {
    const tenantId = this.tenantCtx.requireTenantId();
    const lim = Math.min(2000, Math.max(1, Number(limit) || 500));

    return this.tk.run(async (trx) => {
      // La forma que devuelve el SELECT de abajo. Tipada a mano y no con `any`: el gate
      // del boundary lo prohíbe, y con razón — `any` acá dejaría pasar un campo renombrado
      // sin que nada se queje hasta que la pantalla muestre `undefined`.
      interface FilaCruda {
        id: string; folio_solicitud: string; sucursal: string | null;
        fecha_gasto: string | null; created_dia: string; created_at: string | Date;
        departamento: string | null; proveedor: string | null; clasificacion: string | null;
        forma_pago: string | null; forma_pago_detalle: string | null;
        files: string | ProofFile[] | null; comentarios: string | null;
        created_by: string | null; importe: string | number;
      }
      const filas: FilaCruda[] = await trx('finance.v_expense_proofs')
        .where({ tenant_id: tenantId, status: 'recibida' })
        .orderBy('created_at', 'desc')
        .limit(lim)
        // ⚠️ `to_char` y NO la columna cruda. `pg` devuelve `date`/`timestamptz` como objeto
        // `Date`, y `String(fecha).slice(0,10)` sobre eso da **«Thu Sep 24»** — no una fecha, y
        // con el día corrido por zona horaria (un `2026-09-15` UTC se lee 14 en MX). Es la misma
        // trampa que la Fase LC.16 pagó en el respaldo, el CSV y el orden de un TXT entregado.
        // En la lista de selección `to_char` es gratis; lo que anula un índice es envolverla en
        // el WHERE.
        .select('id', 'folio_solicitud', 'sucursal', 'departamento',
          'proveedor', 'clasificacion', 'forma_pago', 'forma_pago_detalle', 'files', 'comentarios',
          'created_by', trx.raw('importe::numeric AS importe'),
          trx.raw(`to_char(fecha_gasto, 'YYYY-MM-DD') AS fecha_gasto`),
          trx.raw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS created_dia`),
          trx.raw('created_at'));

      if (!filas.length) {
        return { total: 0, monto_total: 0, por_fecha: [], por_departamento: [], filas: [] };
      }

      // Segundo viaje: el area de la solicitud, por (sucursal, folio).
      const porSucursal = new Map<string, Set<string>>();
      for (const f of filas) {
        const suc = String(f.sucursal ?? '');
        // ⚠️ Hay expedientes SIN folio: son las «capturas sin folio» (alguien subió el
        // comprobante antes de que existiera la solicitud en Kepler). Sin este filtro se
        // pediría `folio = 'null'` al ODS — una consulta que nunca casa y que ensucia el
        // universo. Quedan igual en la bandeja: lo que no tienen es área.
        const folio = f.folio_solicitud ? String(f.folio_solicitud).trim() : '';
        if (!suc || !folio) continue;
        if (!porSucursal.has(suc)) porSucursal.set(suc, new Set());
        porSucursal.get(suc)!.add(folio);
      }
      /** Lo que se necesita de la solicitud de Kepler: el área y el concepto. */
      interface SolicitudMinima { sucursal: string; folio: string; solicitante: string | null; concepto: string | null; estado: string | null }
      const sol = new Map<string, SolicitudMinima>();
      for (const [suc, folios] of porSucursal) {
        if (!suc) continue; // sin sucursal no hay llave: se queda sin area, y se declara
        const rows = await trx('analytics.expense_requests')
          .where({ tenant_id: tenantId, sucursal: suc })
          .whereRaw('folio = ANY(?::text[])', [[...folios]])
          .select('sucursal', 'folio', 'solicitante', 'concepto', 'estado');
        for (const r of rows) sol.set(`${r.sucursal}|${r.folio}`, r);
      }

      const pendientes: ExpedientePendiente[] = filas.map((f) => {
        const arch: ProofFile[] = typeof f.files === 'string' ? JSON.parse(f.files || '[]') : (f.files ?? []);
        const s = sol.get(`${f.sucursal}|${f.folio_solicitud}`);
        return {
          id: f.id,
          folio_solicitud: f.folio_solicitud,
          sucursal: f.sucursal,
          fecha_gasto: f.fecha_gasto ?? null,
          // Ya viene como `YYYY-MM-DD` desde la DB, en hora de México.
          created_at: f.created_dia,
          importe: Number(f.importe) || 0,
          departamento: f.departamento,
          solicitante: s?.solicitante ?? null,
          proveedor: f.proveedor,
          clasificacion: f.clasificacion,
          forma_pago: f.forma_pago ?? null,
          // [GX.14] Que exista una foto no basta: lo que distingue es el sello de camara.
          evidencia_en_vivo: arch.some((a) => String(a?.role ?? '').startsWith('comprobante') && a?.live === true),
        };
      });

      const agrupado = agruparParaAprobacion(pendientes);
      // Las filas van firmadas: quien aprueba tiene que poder ABRIR la foto, no solo contarla.
      const detalladas = await Promise.all(filas.map(async (f, i) => ({
        ...pendientes[i],
        concepto: sol.get(`${f.sucursal}|${f.folio_solicitud}`)?.concepto ?? null,
        forma_pago_detalle: f.forma_pago_detalle ?? null,
        comentarios: f.comentarios ?? null,
        created_by: f.created_by ?? null,
        // Se tipa ANTES de firmar: `signFiles` es generico y preserva lo que recibe, asi
        // que un `JSON.parse` sin tipo le haria perder `role` y `live` en el camino.
        files: await this.storage.signFiles(
          (typeof f.files === 'string' ? JSON.parse(f.files || '[]') : (f.files ?? [])) as ProofFile[], 1800),
      })));

      return { ...agrupado, filas: detalladas };
    });
  }

  /**
   * `[GX.20]` **El dia del gasto.** Todo lo que se levanto un dia, partido en las tres
   * pestanas de la pantalla de Aprobacion: *Aprobar*, *Ejercer* y *Todos*.
   *
   * ## (!) El dia es el de CAPTURA, y el de Mexico
   * "Los levantamientos que se hicieron al dia" habla de cuando se **levanto** el
   * expediente (`created_at`), no de cuando ocurrio el gasto (`fecha_gasto`) -- que puede
   * ser de la semana pasada y que cada renglon muestra aparte, justo porque no coinciden.
   *
   * El corte se hace contra el dia de **Mexico**: a las 20:00 de aca ya es el dia siguiente
   * en UTC, y un gasto levantado de noche no apareceria en "hoy".
   *
   * (X) El filtro va como **rango de timestamps**, no envolviendo la columna en `to_char`:
   * envolverla anula el indice de `created_at` y obliga a leer la tabla entera. Es la otra
   * mitad de la trampa de `porAprobar` -- ahi `to_char` es gratis porque esta en la lista
   * de seleccion, aca seria carisimo porque estaria en el `WHERE`.
   *
   * ## (X) `[GX.67]` LA BANDEJA DE ENTRADA NO SE ACOTA POR DIA
   * Pedido del usuario (2026-10-05): *"solo se pueden autorizar los que se levanten del dia,
   * cambialo a que tambien se puedan pasado"*.
   *
   * Hasta acá la pantalla mostraba SOLO el día en curso y se limitaba a **avisar** cuántos
   * expedientes habían quedado afuera -- sin ninguna forma de llegar a ellos, porque la barra
   * de días se había retirado el 2026-09-25. **Medido en local el 2026-10-05: 78 expedientes
   * esperando firma repartidos en ~25 días, el más viejo del 1-jul, y CERO levantados hoy** --
   * o sea la bandeja salía vacía mientras esos 78 esperaban.
   *
   * El arreglo no es devolver la barra que el usuario quitó: es que **la bandeja de entrada
   * deje de ser un reporte del día y vuelva a ser una cola de trabajo**. Lo que espera
   * decisión se ve completo, de cualquier fecha; cada renglón trae su día de captura.
   *
   * Las otras dos pestañas SIGUEN siendo del día, y es a propósito: *Aprobados* y
   * *Rechazados* son el **registro de lo que se decidió ese día**, no una cola. Abrirlas
   * también volvería la pantalla un historial, que ya existe aparte.
   *
   * (!) Por eso las tres pestañas ya NO particionan el mismo conjunto, y la pantalla lo
   * dice: el encabezado de cada una declara su alcance.
   *
   * (X) El tope de `limit` se aplica a cada mitad y `entrada_truncada` lo declara. Una lista
   * cortada en silencio se lee igual que una lista completa.
   *
   * ## (X) `[GX.88]` LO DE OTRO DIA SE VA A «ATRASADOS» (2026-10-30)
   * Lo de arriba resolvio la firma vieja, pero solo para `recibida`. Un vale ya aprobado
   * (`aprobada`) o con el comprobante subido despues (`revision`) quedaba en la pestaña del dia
   * en que se levanto, y esa pestaña no se podia volver a abrir: medido en prod, 5 vales
   * ($78,804.91) esperaban que alguien los diera por comprobados sin aparecer en ningun lado.
   * Pedido del usuario: *«un apartado en aprobar en donde esten los atrasados en orden, que te
   * diga cuales son los que se quedaron atrasados»*.
   *
   * Ahora la bandeja (`filas`) es SOLO el dia, y todo lo de otro dia que sigue abierto viaja en
   * `atrasados`, del mas viejo al mas nuevo, con sus dias de atraso y que le falta (`queFalta`).
   */
  async delDia(fecha?: string, limit = 500): Promise<RespuestaDelDia> {
    const tenantId = this.tenantCtx.requireTenantId();
    const lim = Math.min(2000, Math.max(1, Number(limit) || 500));
    const hoy = hoyMx();
    // Una fecha ilegible NO se convierte en "hoy" en silencio: se declara en `fecha_pedida`
    // para que la pantalla pueda decir que el parametro venia roto.
    const pedida = fecha == null || String(fecha).trim() === '' ? null : String(fecha).trim();
    const dia = diaValido(pedida) ?? hoy;

    return this.tk.run(async (trx) => {
      // El dia de Mexico como rango de timestamps: [00:00, 00:00 del siguiente).
      const desde = trx.raw(`(?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`, [dia]);
      const hasta = trx.raw(`((?::date) + interval '1 day')::timestamp AT TIME ZONE 'America/Mexico_City'`, [dia]);

      // (1) El dia que se mira, completo: alimenta la bandeja de entrada.
      const filasDelDia: FilaDelDiaCruda[] = await trx('finance.v_expense_proofs')
        .where({ tenant_id: tenantId })
        .modify(sinBorrados) // `[GX.115]`
        .where('created_at', '>=', desde)
        .where('created_at', '<', hasta)
        .orderBy('created_at', 'desc')
        .limit(lim)
        .select(...this.columnasDelDia(trx));

      // (2) `[GX.88]` LOS ATRASADOS: de OTRO dia y todavia abiertos, del mas viejo al mas nuevo.
      // `[GX.109]` Mas lo de hoy aprobado que espera algo mas (no espera firma: no va en la bandeja).
      //
      // (X) Antes (`[GX.67]`) aca entraba SOLO `recibida`, mezclado en la bandeja con lo de hoy.
      // `aprobada` y `revision` quedaban en una pestana del dia en que se levantaron, que la
      // pantalla no podia volver a abrir: medido en prod el 2026-10-30, 5 vales ($78,804.91)
      // esperaban que alguien los diera por comprobados y no aparecian en ningun lado.
      //
      // (X) `whereNotIn` contra los CERRADOS, no `whereIn` contra los pendientes: un estado
      // nuevo en la tabla cae aca, a la vista, en vez de desaparecer.
      const atrasadosCrudos: FilaDelDiaCruda[] = await trx('finance.v_expense_proofs')
        .where({ tenant_id: tenantId })
        // [GX.109] El MISMO filtro en la lista y en el total: abiertos de otro día, y lo de hoy que ya
        // se aprobó y espera algo más (no espera firma: la bandeja no lo muestra).
        .modify(filtroAtrasados, desde, hasta)
        .modify(sinBorrados) // `[GX.115]`
        .orderBy('created_at', 'asc')
        .limit(lim)
        .select(...this.columnasDelDia(trx));

      // El total real de (2), para saber si la lista se corto. Mismo WHERE.
      const [tot] = await trx('finance.v_expense_proofs')
        .where({ tenant_id: tenantId })
        // [GX.109] El MISMO filtro en la lista y en el total: abiertos de otro día, y lo de hoy que ya
        // se aprobó y espera algo más (no espera firma: la bandeja no lo muestra).
        .modify(filtroAtrasados, desde, hasta)
        .modify(sinBorrados) // `[GX.115]`
        .select(trx.raw('COUNT(*)::int AS n'), trx.raw('COALESCE(SUM(importe), 0)::numeric AS monto'));

      const particion = particionarDelDia(filasDelDia.map((f) => ({
        id: f.id, status: f.status, importe: Number(f.importe) || 0,
      })));

      const base = {
        ...particion,
        fecha: dia,
        es_hoy: dia === hoy,
        hoy,
        // No-null = la fecha pedida era ilegible y se cayo a hoy. La pantalla lo dice.
        fecha_pedida: pedida != null && diaValido(pedida) == null ? pedida : null,
        entrada_truncada: filasDelDia.length >= lim,
        atrasados_total: {
          n: Number(tot?.n) || 0,
          monto: Math.round((Number(tot?.monto) || 0) * 100) / 100,
        },
        atrasados_truncada: atrasadosCrudos.length >= lim,
      };

      const detalladas = await this.detallarDelDia(trx, tenantId, filasDelDia);
      const atrasados: ExpedienteAtrasado[] = (await this.detallarDelDia(trx, tenantId, atrasadosCrudos))
        .map((d) => ({ ...d, dias_atraso: diasDeAtraso(d.created_at, hoy), falta: queFalta(d) }));

      // Los grupos por departamento de la bandeja de entrada. Quien autoriza no revisa
      // renglones sueltos: revisa "lo de Logistica". Se reusa el agrupador de GX.17 para la fecha;
      // `[GX.98]` el departamento sale de Kepler (el capturado dice «Sucursal NN» en los 1,672 vales).
      const entradaDetallada = detalladas.filter((d) => d.etapa === 'entrada');
      const entradaPorFecha = agruparParaAprobacion(
        entradaDetallada.map((d) => ({
          id: d.id, folio_solicitud: d.folio_solicitud, sucursal: d.sucursal,
          fecha_gasto: d.fecha_gasto, created_at: d.created_at, importe: d.importe,
          departamento: d.departamento, solicitante: d.solicitante, proveedor: d.proveedor,
          clasificacion: d.clasificacion, forma_pago: d.forma_pago,
          evidencia_en_vivo: d.evidencia_en_vivo,
        })));
      const entrada: AgrupadoAprobacion = { ...entradaPorFecha, por_departamento: agruparPorDepartamento(entradaDetallada) };
      const atrasados_por_departamento = agruparPorDepartamento(atrasados);

      return { ...base, filas: detalladas, entrada, atrasados, atrasados_por_departamento };
    });
  }

  /**
   * Las columnas de un renglon del dia. Una sola lista para todos los viajes (el dia, los
   * atrasados y el buscador): evita que uno traiga un campo que otro no, y que la pantalla
   * muestre `undefined` en media lista.
   */
  private columnasDelDia(trx: Knex.Transaction): (string | Knex.Raw)[] {
    return [
      'id', 'folio_solicitud', 'sucursal', 'departamento', 'proveedor', 'clasificacion',
      'forma_pago', 'forma_pago_detalle', 'files', 'comentarios', 'created_by', 'status',
      'motivo_rechazo', 'revision_nota', 'validated_by', 'validated_at', 'provisional',
      trx.raw('importe::numeric AS importe'),
      trx.raw(`to_char(fecha_gasto, 'YYYY-MM-DD') AS fecha_gasto`),
      trx.raw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS created_dia`),
      trx.raw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') AS created_hora`),
    ];
  }

  /**
   * El renglon listo para la pantalla: con el area y el concepto de la solicitud de Kepler y
   * los archivos ya firmados (30 min).
   *
   * (X) Kepler se lee por PUNTO (sucursal + folio = ANY), nunca con un filtro de texto sobre la
   * vista entera: `analytics.expense_requests` corre sobre `kepler_ods.kdm1` (751 mil filas) y
   * un `ILIKE` sobre toda la vista tardo 20-30 s medido en prod el 2026-10-30.
   */
  private async detallarDelDia(trx: Knex.Transaction, tenantId: string, filas: FilaDelDiaCruda[]): Promise<ExpedienteDelDiaDetallado[]> {
    if (!filas.length) return [];
    // Sin folio no hay llave, y no se inventa.
    const porSucursal = new Map<string, Set<string>>();
    for (const f of filas) {
      const suc = String(f.sucursal ?? '');
      const folio = f.folio_solicitud ? String(f.folio_solicitud).trim() : '';
      if (!suc || !folio) continue;
      if (!porSucursal.has(suc)) porSucursal.set(suc, new Set());
      porSucursal.get(suc)?.add(folio);
    }
    interface SolicitudMinima { sucursal: string; folio: string; solicitante: string | null; concepto: string | null }
    const sol = new Map<string, SolicitudMinima>();
    // `[GX.90]` UNA consulta para todas las sucursales, no una tras otra (eran 3-5 de 15-25 ms).
    // `sucursal = ANY` + `folio = ANY` sigue usando el índice `(sucursal, c4, c6)`. Puede traer
    // cruces de más (el folio de una sucursal en otra): no estorban, porque se toma por la llave
    // exacta `sucursal|folio`.
    if (porSucursal.size) {
      const rows: SolicitudMinima[] = await trx('analytics.expense_requests')
        .where({ tenant_id: tenantId })
        .whereIn('sucursal', [...porSucursal.keys()])
        .whereRaw('folio = ANY(?::text[])', [[...new Set([...porSucursal.values()].flatMap((s) => [...s]))]])
        .select('sucursal', 'folio', 'solicitante', 'concepto');
      for (const r of rows) sol.set(`${r.sucursal}|${r.folio}`, r);
    }
    const departamentosDe = await this.departamentosDeKepler(trx, porSucursal);
    // `[PGP.122.12]` La solicitud nacida en la Suite todavía no está en Kepler (sin folio): su departamento es el de
    // sus renglones, el que eligió quien la pidió y el que la Suite escribe en `kdm6.c16` al firmar.
    const departamentosSuite = await this.departamentosDeLaSuite(trx, filas.filter((f) => !String(f.folio_solicitud ?? '').trim()).map((f) => f.id));
    // `[GX.116]` Cuántas veces se editó cada vale y la última edición: quien firma lo ve marcado «Editado».
    const ediciones = await this.edicionesDe(trx, filas.map((f) => f.id));

    return Promise.all(filas.map(async (f): Promise<ExpedienteDelDiaDetallado> => {
      const arch: ProofFile[] = typeof f.files === 'string' ? JSON.parse(f.files || '[]') : (f.files ?? []);
      const s = sol.get(`${f.sucursal}|${f.folio_solicitud}`);
      const clasificacion = f.clasificacion ?? null;
      return {
        id: f.id,
        folio_solicitud: f.folio_solicitud ?? '',
        sucursal: f.sucursal,
        fecha_gasto: f.fecha_gasto ?? null,
        created_at: f.created_dia,
        created_hora: f.created_hora,
        importe: Number(f.importe) || 0,
        departamento: f.departamento,
        solicitante: s?.solicitante ?? null,
        concepto: s?.concepto ?? null,
        proveedor: f.proveedor,
        clasificacion,
        forma_pago: f.forma_pago ?? null,
        forma_pago_detalle: f.forma_pago_detalle ?? null,
        comentarios: f.comentarios ?? null,
        created_by: f.created_by ?? null,
        status: f.status,
        etapa: etapaDe(f.status),
        motivo_rechazo: f.motivo_rechazo ?? null,
        revision_nota: f.revision_nota ?? null,
        validated_by: f.validated_by ?? null,
        validated_at: f.validated_at == null ? null : String(f.validated_at),
        requiere_evidencia: requiereEvidencia(clasificacion),
        // Lo que decide si "Ejercer" ya tiene con que cerrarse. Que exista un comprobante
        // de la captura no alcanza: la evidencia del gasto es otro rol de archivo.
        tiene_evidencia: arch.some((a) => String(a?.role ?? '').startsWith('evidencia') && !!a?.url),
        evidencia_en_vivo: arch.some((a) => String(a?.role ?? '').startsWith('comprobante') && a?.live === true),
        provisional: f.provisional === true,
        departamentos: departamentosSuite.has(f.id)
          ? repartirPorDepartamento(departamentosSuite.get(f.id) ?? [], Number(f.importe) || 0)
          : departamentosDe
            ? repartirPorDepartamento(departamentosDe.get(`${f.sucursal}|${f.folio_solicitud}`) ?? [], Number(f.importe) || 0)
            : null,
        files: await this.storage.signFiles(arch, 1800),
        ediciones: ediciones.get(f.id)?.ediciones ?? 0,
        ultima_edicion: ediciones.get(f.id)?.ultima ?? null,
      };
    }));
  }

  /**
   * `[PGP.122.12]` **El departamento de la solicitud nacida en la Suite, antes de firmarla.** Quien firma veía
   * «aún no está en Kepler (se escribe al firmarse)» en vez del departamento: `departamentosDeKepler` lo lee de la
   * X-A-15, y antes de firmar no hay X-A-15. Medido en prod el 2026-11-21 (01/0000223 y 01/0000222): el renglón de la
   * Suite (`finance.expense_proof_lines.department_code`, validado contra `kdc3` al pedir) es EXACTAMENTE el que llegó
   * a `kdm6.c16` al firmar. Mismo nombre (`kdc3`) y la misma forma que el de Kepler, para repartir igual.
   *
   * Sólo los vales que se le pasan (los que no tienen folio). Sin la tabla de renglones no hay nada que leer (mapa vacío:
   * la pantalla dice lo de antes); sin `kdc3`, la clave sin nombre (la pantalla muestra la clave).
   */
  private async departamentosDeLaSuite(trx: Knex.Transaction, ids: readonly string[]): Promise<Map<string, RenglonesDeDepartamento[]>> {
    const mapa = new Map<string, RenglonesDeDepartamento[]>();
    if (!ids.length) return mapa;
    const reg = await trx.raw(`SELECT to_regclass('finance.expense_proof_lines') l, to_regclass('kepler_ods.kdc3') c`);
    if (!reg.rows[0]?.l) return mapa;
    const conNombre = !!reg.rows[0]?.c;
    const rows = (await trx.raw(`
      SELECT l.proof_id::text AS id, btrim(l.department_code) AS clave,
             ${conNombre ? 'max(btrim(k.c2))' : 'NULL::text'} AS nombre, sum(l.amount)::numeric AS importe
        FROM finance.expense_proof_lines l
        JOIN finance.expense_proofs p ON p.id = l.proof_id
        ${conNombre ? 'LEFT JOIN kepler_ods.kdc3 k ON k.sucursal = p.sucursal AND btrim(k.c1) = btrim(l.department_code)' : ''}
       WHERE l.proof_id = ANY(?::uuid[]) AND nullif(btrim(l.department_code), '') IS NOT NULL
       GROUP BY 1, 2`, [[...ids]])).rows as { id: string; clave: string; nombre: string | null; importe: string | number | null }[];
    for (const r of rows) {
      const l = mapa.get(r.id) ?? [];
      l.push({ clave: String(r.clave ?? ''), nombre: r.nombre ?? null, importe: Number(r.importe) || 0 });
      mapa.set(r.id, l);
    }
    return mapa;
  }

  /**
   * `[GX.98]` **Los departamentos de Kepler de varias solicitudes, en UNA consulta.** Los renglones
   * `X-A-15` de `kepler_ods.kdm6` (`c16` = departamento) con su nombre de `kdc3`. Por PUNTO
   * (`sucursal = ANY` + `c6 = ANY`, que usa la llave de `kdm6`): medido en prod el 2026-11-06,
   * ~110 ms para 500 vales. `c6` no trae espacios (0 de 31,694), por eso va sin `btrim`.
   *
   * Devuelve `null` si las tablas no están (no se pudo leer ≠ «no tiene departamento»).
   */
  private async departamentosDeKepler(trx: Knex.Transaction, porSucursal: Map<string, Set<string>>):
    Promise<Map<string, RenglonesDeDepartamento[]> | null> {
    const reg = await trx.raw(`SELECT to_regclass('kepler_ods.kdm6') m, to_regclass('kepler_ods.kdc3') c`);
    if (!reg.rows[0]?.m || !reg.rows[0]?.c) return null;
    const mapa = new Map<string, RenglonesDeDepartamento[]>();
    if (!porSucursal.size) return mapa;
    const folios = [...new Set([...porSucursal.values()].flatMap((x) => [...x]))];
    const rows = (await trx.raw(`
      SELECT m.sucursal, m.c6 AS folio, btrim(m.c16) AS clave, max(btrim(k.c2)) AS nombre, sum(m.c11)::numeric AS importe
        FROM kepler_ods.kdm6 m
        LEFT JOIN kepler_ods.kdc3 k ON k.sucursal = m.sucursal AND btrim(k.c1) = btrim(m.c16)
       WHERE m.sucursal = ANY(?::text[]) AND m.c1 = m.sucursal AND m.c2 = 'X' AND m.c3 = 'A'
         AND m.c4 = 15 AND m.c5 = 1 AND m.c6 = ANY(?::text[])
       GROUP BY 1, 2, 3`, [[...porSucursal.keys()], folios])).rows as { sucursal: string; folio: string; clave: string | null; nombre: string | null; importe: string | number | null }[];
    for (const r of rows) {
      // El folio de una sucursal puede existir en otra: se toma sólo la llave exacta.
      if (!porSucursal.get(r.sucursal)?.has(r.folio)) continue;
      const k = `${r.sucursal}|${r.folio}`;
      const l = mapa.get(k) ?? [];
      l.push({ clave: String(r.clave ?? ''), nombre: r.nombre ?? null, importe: Number(r.importe) || 0 });
      mapa.set(k, l);
    }
    return mapa;
  }

  /**
   * `[GX.88]` El primer día con un vale en la Suite (`YYYY-MM-DD`, México). Antes no hay nada
   * que subir: una solicitud de Kepler de antes es historia, no trabajo pendiente. Y es lo que
   * deja usar el índice por fecha de `kdm1` en vez de recorrerlo entero. `null` = no hay vales.
   */
  private async inicioDeLaSuite(trx: Knex.Transaction, tenantId: string): Promise<string | null> {
    const [r] = await trx('finance.expense_proofs').where({ tenant_id: tenantId })
      .select(trx.raw(`to_char(min(created_at AT TIME ZONE 'America/Mexico_City'), 'YYYY-MM-DD') AS desde`));
    return (r as { desde?: string | null } | undefined)?.desde ?? null;
  }

  /**
   * `[GX.88]` — **El buscador de gastos**, para quien aprueba.
   *
   * Pedido del usuario (2026-10-30): *«un buscador universal para los gastos, con folios,
   * nombre, quien lo levanto, quien aprobo»*, y que encuentre tambien **las solicitudes de
   * Kepler que nunca se subieron**. Lo usa SOLO quien tiene `FINANCE_EXPENSES_COMPROBAR` (lo
   * gatea el controller).
   *
   * Busca en dos lados, y los devuelve aparte porque no son lo mismo:
   *  · **vales** de la Suite, de cualquier fecha y estado: por sus campos (folio, proveedor,
   *    quien lo levanto, quien lo cerro, quien subio la evidencia, departamento) **o** por estar
   *    ligados a una solicitud de Kepler que coincidio (asi «quien lo pidio» tambien los trae);
   *  · **solicitudes de Kepler sin vale**: coinciden y nadie las subio a la Suite.
   *
   * Palabras en cualquier orden, sin acentos, y tolera errores de dedo: es `applySmartSearch`,
   * el mismo primitivo de Caja General — no una regla nueva de busqueda.
   *
   * ⛔ **Kepler se busca SOLO desde el primer vale de la Suite**, con la fecha como constante.
   * `[GX.107]` Para el folio exacto la frontera es la fecha EFECTIVA (la de captura si es más nueva):
   * así sale una solicitud capturada hoy con fecha de documento vieja. El texto y el monto siguen
   * acotados por la fecha del documento (su índice): ésas se encuentran por su folio.
   * Medido en prod el 2026-10-30: la misma busqueda sobre la vista entera tardo **20-30 s**; con
   * la fecha acotada usa `ix_kdm1_compra_fecha` y tarda **~130 ms**. Antes de ese dia no hay
   * vales que buscar, y una solicitud de enero «sin vale» no es trabajo pendiente: es de antes
   * de que existiera la Suite. El limite se DEVUELVE (`solicitudes_desde`) para que la pantalla
   * lo diga.
   */
  /**
   * `[GX.96]` — **Lo revisado que espera a Kepler, para quien lo puede mover.**
   *
   * Un vale revisado que no cierra ya no depende de quien lo capturó: depende de que alguien
   * autorice la solicitud o genere el gasto en Kepler. Hasta hoy sólo lo veía quien capturó — que
   * no puede hacer nada. Medido en prod el 2026-11-05: 62 esperando (38 autorizados sin gasto, 24
   * sin autorizar), 13 con más de 30 días.
   *
   * Trae también los **hallazgos**: solicitudes canceladas en Kepler DESPUÉS de generar su gasto
   * (`esHallazgoCanceladaConGasto`). Ésas cierran en «Mis gastos», pero alguien tiene que confirmar
   * si salió dinero (decisión del usuario, 2026-11-06). 24 casos ese día.
   *
   * La regla de qué espera cada uno NO se escribe acá: es `esperaDeKepler` del contrato, la MISMA
   * que pinta «Mis gastos».
   *
   * ⚠️ El gasto ligado se busca con el folio de la lista de revisados como conjunto (`IN`), no fila
   * por fila: `solicitud_folio` de `analytics.expense_documents` es un CASE sin índice, y por fila
   * cuesta ~15 ms (medido para `[GX.90]`). Con el conjunto, la consulta entera midió ~130 ms en prod.
   */
  async esperanKepler(limit = 500): Promise<RespuestaEsperanKepler> {
    const tenantId = this.tenantCtx.requireTenantId();
    const tope = Math.min(2000, Math.max(1, Number(limit) || 500));
    return this.tk.run(async (trx) => {
      const reg = await trx.raw(`SELECT to_regclass('analytics.expense_requests') r, to_regclass('analytics.expense_documents') d`);
      // Sin las vistas de Kepler no se puede saber a qué espera nada: se DECLARA, no se dibuja vacío.
      if (!reg.rows[0]?.r || !reg.rows[0]?.d) return { vales: [], truncado: false, medido: false };
      // `[PGP.122]` La escritura de la solicitud que nace en la Suite (sin la columna, el servidor no la conoce).
      const conSolicitud = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_request_status');
      const colsSolicitud = conSolicitud
        ? `, ep.origen, ep.kepler_request_status, ep.kepler_request_note, ep.kepler_request_next_at, ep.kepler_request_attempts` : '';
      const joinSolicitud = conSolicitud ? `LEFT JOIN finance.expense_proofs ep ON ep.id = v.id` : '';

      const filas = (await trx.raw(`
        WITH v AS (
          SELECT id, folio_solicitud, sucursal, proveedor, importe::numeric AS importe,
                 importe_capturado::numeric AS importe_capturado, importe_fuente, created_by,
                 validated_by, validated_at, created_at, forma_pago
            FROM finance.v_expense_proofs
           WHERE tenant_id = :t AND status = 'validada'),
        g AS (
          -- [PGP.123] Sólo los gastos VIVOS: analytics.expense_documents trae también los cancelados, y un vale cuyo gasto
          -- canceló Kepler salía de la cola como si lo tuviera (revisión independiente, 2026-11-17: 2 en prod ese día).
          SELECT DISTINCT d.sucursal, btrim(d.c39) AS solicitud_folio
            FROM kepler_ods.kdm1 d
           WHERE d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 10 AND d.c5 = 1 AND btrim(d.c43) <> 'C'
             AND btrim(d.c39) IN (SELECT folio_solicitud FROM v))
        SELECT v.*, (g.solicitud_folio IS NOT NULL) AS tiene_gasto, r.estado AS kepler_estado,
               -- [PGP.123] «Aplicada», para la etapa: en la cancelada, cualquier gasto (la pregunta de si salió dinero, de
               -- GX.96); en las demás, sólo uno VIVO: con su gasto cancelado, la solicitud espera otro.
               CASE WHEN r.folio IS NULL THEN NULL
                    WHEN btrim(coalesce(r.estado, '')) = 'C' THEN r.aplicada
                    ELSE EXISTS (SELECT 1 FROM kepler_ods.kdm1 x
                                  WHERE x.sucursal = r.sucursal AND x.c2 = 'X' AND x.c3 = 'A' AND x.c4 = 10 AND x.c5 = 1
                                    AND btrim(x.c39) = r.folio AND btrim(x.c43) <> 'C') END AS kepler_aplicada,
               -- [PGP.123] G.UI.1d: el acreedor y la fecha de la solicitud, para buscar su recaptura si se canceló.
               r.cuenta_clave AS kepler_acreedor, to_char(r.fecha, 'YYYY-MM-DD') AS kepler_fecha,
               -- [PGP.123] G.UI.8: el nombre del padrón (la cola decía la clave de usuario).
               (SELECT nullif(btrim(u.nombre), '') FROM identity.users u WHERE u.tenant_id = :t AND lower(u.username) = lower(v.created_by) LIMIT 1) AS capturo_nombre,
               (SELECT nullif(btrim(u.nombre), '') FROM identity.users u WHERE u.tenant_id = :t AND lower(u.username) = lower(v.validated_by) LIMIT 1) AS reviso_nombre
               ${colsSolicitud}
          FROM v
          ${joinSolicitud}
          LEFT JOIN g ON g.sucursal = v.sucursal AND g.solicitud_folio = v.folio_solicitud
          -- [OPS.PG.3] La solicitud se busca POR RENGLÓN, por el índice idx_kdm1_xa_doc (sucursal, tipo, folio). Con el
          -- LEFT JOIN plano el planificador estimaba 1 solicitud donde hay 14,098 (correlación c2/c3 y filtros con btrim que
          -- no puede estimar), elegía un ciclo anidado y comparaba 3,070 vales contra todas: 43 M de comparaciones, 7.3 s
          -- por llamada en prod (2026-12-10). El OFFSET 0 impide que lo vuelva a aplanar en ese mismo join: medido, 0.46 s
          -- y las mismas 156 filas, con la misma huella md5.
          LEFT JOIN LATERAL (
            SELECT * FROM analytics.expense_requests r0
             WHERE r0.tenant_id = :t AND r0.sucursal = v.sucursal AND r0.folio = v.folio_solicitud
            OFFSET 0) r ON true
         WHERE g.solicitud_folio IS NULL
            OR (btrim(coalesce(r.estado, '')) = 'C' AND r.aplicada IS TRUE)`, { t: tenantId })).rows as FilaEsperaKepler[];

      const hoy = Date.now();
      const vales: ValeEsperaKepler[] = [];
      for (const f of filas) {
        const etapa = etapaDeEjercicio({ status: 'validada', kepler_aplicada: f.kepler_aplicada ?? null, kepler_estado: f.kepler_estado ?? null });
        const espera = esperaDeKepler({ status: 'validada', etapa, gasto_folios: f.tiene_gasto ? ['ligado'] : [] });
        const hallazgo = esHallazgoCanceladaConGasto(f.kepler_estado, f.kepler_aplicada);
        // `[PGP.123]` G.UI.1c — La cancelada SIN gasto también viaja: va a «Canceladas en Kepler». Antes se descartaba
        // aquí y no salía en ninguna lista (prod, 2026-11-16: 14 vales validados, $267,457.05 capturados).
        if (!espera && !hallazgo && !solicitudCanceladaEnKepler(f.kepler_estado)) continue; // cerrado y sin nada que revisar
        const revisado = f.validated_at ?? f.created_at;
        const t = revisado ? new Date(revisado).getTime() : NaN;
        vales.push({
          id: f.id, folio_solicitud: f.folio_solicitud, sucursal: f.sucursal, proveedor: f.proveedor,
          importe: Number(f.importe) || 0,
          importe_capturado: f.importe_capturado == null ? null : Number(f.importe_capturado),
          importe_fuente: f.importe_fuente ?? null,
          created_by: f.created_by, validated_by: f.validated_by,
          capturo_nombre: f.capturo_nombre ?? null, reviso_nombre: f.reviso_nombre ?? null,
          revisado_at: revisado ? new Date(revisado).toISOString() : null,
          // `null` si la fecha no se puede leer: «0 días» afirmaría que es de hoy.
          dias: Number.isFinite(t) ? Math.max(0, Math.floor((hoy - t) / 86_400_000)) : null,
          espera, hallazgo, kepler_estado: f.kepler_estado ? String(f.kepler_estado).trim() : null,
          ...(conSolicitud && f.origen === 'solicitud' ? {
            nace_en_la_suite: {
              status: f.kepler_request_status ?? null,
              nota: f.kepler_request_note ?? null,
              siguiente: f.kepler_request_next_at ? new Date(f.kepler_request_next_at).toISOString() : null,
              intentos: Number(f.kepler_request_attempts ?? 0),
            },
          } : {}),
        });
      }
      /**
       * `[PGP.123]` G.UI.1d — La pista de cada cancelada, en lote y en su propio punto de guardado: si falla, la lista
       * sigue y cada cancelada dice que no se pudo averiguar (`null`), en vez de tumbar la cola.
       */
      const canceladas = new Set(vales.filter((v) => solicitudCanceladaEnKepler(v.kepler_estado)).map((v) => v.id));
      if (canceladas.size) {
        const paraPista = filas.filter((f) => canceladas.has(f.id)).map((f) => ({
          id: f.id, sucursal: f.sucursal, folio_solicitud: f.folio_solicitud, forma_pago: f.forma_pago ?? null,
          importe_capturado: f.importe_capturado, kepler_acreedor: f.kepler_acreedor ?? null, kepler_fecha: f.kepler_fecha ?? null,
        }));
        const pistas = await trx.transaction(async (sp) => pistasDeCanceladas(sp, tenantId, paraPista)).catch((e) => {
          this.logger.warn(`[PGP.123] la pista de las canceladas no se pudo calcular: ${(e as Error)?.message ?? e}`);
          return null;
        });
        for (const v of vales) if (canceladas.has(v.id)) v.pista_cancelada = pistas ? (pistas.get(v.id) ?? null) : null;
        // `[PGP.123]` G.UI.1e — Quién ya cerró el caso de cada una (si la migración ya está; sin ella, `undefined`).
        if (await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_cancel_reviewed_at')) {
          const revs = await trx('finance.expense_proofs').whereIn('id', [...canceladas]).whereNotNull('kepler_cancel_reviewed_at')
            .select('id', 'kepler_cancel_reviewed_at', 'kepler_cancel_reviewed_by', 'kepler_cancel_note') as
            { id: string; kepler_cancel_reviewed_at: string | Date; kepler_cancel_reviewed_by: string | null; kepler_cancel_note: string | null }[];
          const rev = new Map(revs.map((r) => [r.id, r]));
          for (const v of vales) {
            if (!canceladas.has(v.id)) continue;
            const r = rev.get(v.id);
            v.cancelada_revisada = r ? { por: r.kepler_cancel_reviewed_by ?? null, at: new Date(r.kepler_cancel_reviewed_at).toISOString(), nota: r.kepler_cancel_note ?? '' } : null;
          }
        }
      }
      // Lo raro primero; después, lo que más lleva esperando.
      vales.sort((a, b) => Number(b.hallazgo) - Number(a.hallazgo) || (b.dias ?? -1) - (a.dias ?? -1));
      return { vales: vales.slice(0, tope), truncado: vales.length > tope, medido: true };
    }).then(async (r) => {
      // `[PGP.123]` G.9: fuera de la transacción de la lista (el servicio abre la suya). Si falla, cada vale lo dice.
      const porComprobar = r.vales.filter((v) => v.espera === 'falta_generar_gasto');
      if (!porComprobar.length || !this.comprobacionGasto) return r;
      const mapa = await this.comprobacionGasto.enLaCola(porComprobar.map((v) => v.id)).catch((e) => {
        this.logger.warn(`esperan a Kepler: no se pudo calcular la comprobación de ${porComprobar.length} vales: ${(e as Error).message}`);
        return null;
      });
      for (const v of porComprobar) v.gasto_kepler = mapa?.get(v.id) ?? null;
      return r;
    });
  }

  /**
   * `[PGP.123]` G.14 — **«Generar gasto»: el gasto (X-A-10) de un vale validado, con un clic** (D1/D2 de Edgar,
   * 2026-11-21). Es la única puerta que lo escribe. La pide **el dueño del vale** (quien lo pidió, `esDuenoDelVale` con
   * el nombre del padrón) o **quien aprueba** (`esAprobador`: `COMPROBAR` o rol de plataforma, lo decide el
   * controller). También retoma lo atorado, lo rechazado y lo cancelado. Lo decide la regla G.5; si no toca, dice por qué.
   */
  /**
   * `[PGP.123]` G-AUD.16 (2026-11-23) — El gasto (X-A-10) de UN vale validado, para el panel abierto desde cualquier
   * pantalla. Antes sólo lo traía la cola «Esperan a Kepler»: medido, el vale de prueba quedó «Comprobado» y su panel,
   * abierto desde el buscador, no decía su X-A-10 ni su póliza (el único lugar fue un aviso que se cierra solo). Sólo
   * lee. `null` = no está validado o no se pudo calcular; el contrato de la cola declara lo que no se midió.
   */
  async gastoKeplerDe(id: string): Promise<ComprobacionEnLaCola | null> {
    const limpio = String(id ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(limpio)) throw new BadRequestException('Identificador de vale inválido');
    if (!this.comprobacionGasto) return null;
    // Con RLS: un vale de otro tenant no existe para esta lectura.
    const v = await this.tk.run(async (trx) => trx('finance.expense_proofs').where({ id: limpio }).first('status') as Promise<{ status: string } | undefined>);
    if (!v) throw new NotFoundException('El vale no existe');
    if (v.status !== 'validada') return null;
    return (await this.comprobacionGasto.enLaCola([limpio])).get(limpio) ?? null;
  }

  async generarGasto(id: string, quien: IdentidadQueDecide, esAprobador: boolean, opciones: { lecturaComparada?: boolean } = {}): Promise<EstadoKeplerDelGasto | null> {
    const limpio = String(id ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(limpio)) throw new BadRequestException('Identificador de vale inválido');
    if (!this.comprobacionGasto) throw new ServiceUnavailableException('La comprobación del gasto en Kepler no está cargada en este servidor');
    const { v, yo, cancelacion } = await this.tk.run(async (trx) => ({
      v: await trx('finance.expense_proofs').where({ id: limpio }).first('status', 'created_by', 'evidencia_por') as
        { status: string; created_by: string | null; evidencia_por: string | null } | undefined,
      yo: await this.identidadConNombre(trx, quien),
      // `[PGP.122.23]` ¿Su cancelación espera autorización? Generar el gasto ahora le cerraría la puerta: Kepler no deja
      // cancelar una solicitud con su gasto vivo (DS40).
      cancelacion: await trx('finance.proposed_actions')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), kind: KIND_CANCELACION_SOLICITUD, estado: 'pending_approval' })
        .whereRaw(`payload->>'proof_id' = ?`, [limpio]).first('id') as { id: string } | undefined,
    }));
    if (!v) throw new NotFoundException('El vale no existe');
    if (!esAprobador && !esDuenoDelVale(v, yo)) throw new ForbiddenException('Sólo quien pidió el gasto o quien aprueba gastos puede generarlo en Kepler.');
    if (v.status !== 'validada') throw new ConflictException('Sólo un vale validado tiene gasto que generar en Kepler');
    if (cancelacion) throw new ConflictException('Pidieron cancelar esta solicitud: primero se autoriza o no la cancelación (Aprobación › Solicitudes · cancelaciones), y después se genera su gasto.');
    // G.16: «Ya lo comparé» viaja tal cual; el servicio sólo lo toma si el vale trae una lectura distinta (DG12).
    return this.comprobacionGasto.generar(limpio, String(yo.full_name || yo.username || '').trim() || 'sistema', { lecturaComparada: opciones.lecturaComparada === true });
  }

  /**
   * `[PGP.123]` G.14 — Lo que «Mis gastos» necesita para ofrecer «Generar gasto» a quien pidió el vale: la misma
   * respuesta que la cola (`enLaCola`) para sus vales validados sin gasto. Nunca lanza: si no se pudo calcular, la
   * fila no trae el campo y la pantalla no ofrece el botón.
   */
  /**
   * `[PGP.122.23]` La identidad de quien decide, resuelta con el padrón (la misma de «nadie decide su propio vale»), para
   * las cancelaciones de solicitudes, que viven en su propio servicio. No se copia la resolución: se presta.
   */
  async identidadDe(quien: IdentidadQueDecide): Promise<IdentidadQueDecide> {
    return this.tk.run((trx) => this.identidadConNombre(trx, quien));
  }

  /**
   * `[PGP.122.23]` A cada vale de «Mis gastos», cómo va su cancelación: si se le ofrece cancelar y por cuál puerta, la
   * pedida, la cancelada o la que no se autorizó. Nunca lanza: si no se pudo leer, la fila no trae el campo y la
   * pantalla no ofrece cancelar (no afirma que se puede).
   */
  async conCancelacion<T extends object>(rows: T[], quien: IdentidadQueDecide): Promise<Array<T & { cancelacion?: CancelacionDelVale }>> {
    const ids = rows.map((r) => String((r as Record<string, unknown>)['id'] ?? '')).filter(Boolean);
    if (!ids.length) return rows;
    const mapa = await this.tk.run((trx) => cancelacionesDeLosVales(trx, this.tenantCtx.requireTenantId(), ids, quien)).catch((e) => {
      this.logger.warn(`mis gastos: no se pudo leer la cancelación de ${ids.length} vales: ${(e as Error).message}`);
      return null;
    });
    if (!mapa) return rows;
    return rows.map((r) => {
      const c = mapa.get(String((r as Record<string, unknown>)['id'] ?? ''));
      return c ? { ...r, cancelacion: c } : r;
    });
  }

  async conGastoKepler<T extends object>(rows: T[]): Promise<Array<T & { gasto_kepler?: ComprobacionEnLaCola | null }>> {
    const campo = (r: T, k: 'id' | 'status'): string => String((r as Record<string, unknown>)[k] ?? '');
    const ids = rows.filter((r) => campo(r, 'status') === 'validada').map((r) => campo(r, 'id')).filter(Boolean);
    if (!ids.length || !this.comprobacionGasto) return rows;
    const mapa = await this.comprobacionGasto.enLaCola(ids).catch((e) => {
      this.logger.warn(`mis gastos: no se pudo calcular el gasto en Kepler de ${ids.length} vales: ${(e as Error).message}`);
      return null;
    });
    if (!mapa) return rows;
    return rows.map((r) => (mapa.has(campo(r, 'id')) ? { ...r, gasto_kepler: mapa.get(campo(r, 'id')) ?? null } : r));
  }

  /**
   * `[PGP.123]` G.UI.1e — **«Ya lo revisé»: cerrar el caso de una cancelada** con lo que se hizo o por qué se queda así
   * (pedido de Francisco, 2026-11-16). Sólo un vale validado cuya solicitud Kepler canceló, una vez; quien lo capturó no
   * cierra el suyo (GX.65.4a). Sale de «Canceladas en Kepler» y queda dicho quién y cuándo.
   */
  async revisarCancelada(id: string, nota: unknown, quien: IdentidadQueDecide): Promise<CanceladaResuelta> {
    const limpio = this.idDeVale(id);
    const falta = faltaEnLaNotaDeRevision(nota);
    if (falta) throw new BadRequestException(falta);
    const texto = String(nota).trim();
    return this.tk.run(async (trx) => {
      if (!(await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_cancel_reviewed_at'))) {
        throw new ServiceUnavailableException('Falta la migración 20261117005015_pgp123_canceladas_revisadas: todavía no se puede guardar la revisión');
      }
      await this.asegurarQueNoEsSuyo(trx, limpio, quien);
      const v = await this.canceladaPorCerrar(trx, limpio);
      if (v.revisada) throw new ConflictException('Este caso ya se revisó');
      const yo = await this.identidadConNombre(trx, quien);
      const por = yo.full_name || yo.username || null;
      await trx('finance.expense_proofs').where({ id: limpio }).whereNull('kepler_cancel_reviewed_at')
        .update({ kepler_cancel_reviewed_at: trx.fn.now(), kepler_cancel_reviewed_by: por, kepler_cancel_note: texto, updated_at: trx.fn.now() });
      this.logger.log(`cancelada ${limpio} (${v.sucursal}-${v.folio_solicitud}) revisada por ${por ?? '?'}`);
      return { id: limpio, resultado: 'revisada', folio_solicitud: v.folio_solicitud, por, nota: texto };
    });
  }

  /**
   * `[PGP.123]` G.UI.1e — **Ligar la cancelada a su recaptura.** Sólo a la que propone la pista (una sola solicitud viva
   * de la misma sucursal y acreedor, con el mismo total y sin vale): no se liga a cualquier folio. Como el casamiento de
   * GX.9, es un UPDATE del folio del MISMO vale; la auditoría va en `capture_meta.religado` (de qué folio, a cuál, quién,
   * cuándo). Una solicitud nacida en la Suite no se liga a mano (su folio lo pone Kepler, PGP.122).
   */
  async ligarCancelada(id: string, folio: unknown, quien: IdentidadQueDecide): Promise<CanceladaResuelta> {
    const limpio = this.idDeVale(id);
    const f = String(folio ?? '').trim();
    if (!/^\d{7}$/.test(f)) throw new BadRequestException('El folio de la solicitud es de 7 dígitos');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      await this.asegurarQueNoEsSuyo(trx, limpio, quien);
      const v = await this.canceladaPorCerrar(trx, limpio);
      // Un caso cerrado no se reabre ligándolo (la pantalla no lo ofrece; la API tampoco lo deja).
      if (v.revisada) throw new ConflictException('Este caso ya se revisó: no se liga');
      if (v.origen === 'solicitud') throw new ConflictException('Esta solicitud nació en la Suite: su folio lo pone Kepler, no se liga a mano');
      // Dos «Ligar» a la misma recaptura a la vez: el segundo espera aquí y la vuelve a ver ya con su vale.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`pgp123:ligar:${tenantId}:${v.sucursal}:${f}`]);
      const pistas = await pistasDeCanceladas(trx, tenantId, [{
        id: limpio, sucursal: v.sucursal, folio_solicitud: v.folio_solicitud, forma_pago: v.forma_pago,
        importe_capturado: v.importe_capturado, kepler_acreedor: v.acreedor, kepler_fecha: v.fecha,
      }]);
      const pista = pistas.get(limpio);
      if (pista?.gasto_vivo !== null) {
        throw new ConflictException(pista?.gasto_vivo
          ? `La solicitud cancelada tiene su gasto vivo en Kepler (X-A-10 ${pista.gasto_vivo}): ligar el vale a otra duplicaría el gasto. Resuélvelo en Kepler o cierra el caso con «Ya lo revisé»`
          : 'No se pudo saber si la solicitud cancelada tiene su gasto vivo en Kepler: no se liga a ciegas');
      }
      const libres = (pista?.recapturas ?? []).filter((r) => !r.con_vale);
      if (!(libres.length === 1 && libres[0].folio === f)) {
        throw new ConflictException(`La solicitud ${f} no es la recaptura que encontró la Suite (una sola, del mismo acreedor y total, sin vale): revísalo en Kepler`);
      }
      const yo = await this.identidadConNombre(trx, quien);
      const por = yo.full_name || yo.username || null;
      const meta = typeof v.capture_meta === 'string' ? JSON.parse(v.capture_meta || '{}') : (v.capture_meta || {});
      // El gasto de la solicitud vieja no es el de la nueva: su estado se limpia (queda en la auditoría). Antes se
      // arrastraba, y la cola decía que la recaptura ya tenía su gasto (revisión independiente, 2026-11-17).
      const conG6 = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_expense_status');
      const gastoViejo = conG6 ? await trx('finance.expense_proofs').where({ id: limpio })
        .first('kepler_expense_status', 'kepler_expense_folio', 'kepler_expense_policy') : null;
      const limpiarGasto = conG6 ? {
        kepler_expense_status: null, kepler_expense_folio: null, kepler_expense_policy: null, kepler_expense_date: null,
        kepler_expense_net_amount: null, kepler_expense_note: null, kepler_expense_next_at: null, kepler_expense_attempts: 0,
      } : {};
      const anterior = gastoViejo?.kepler_expense_status
        ? { status: gastoViejo.kepler_expense_status, folio: gastoViejo.kepler_expense_folio ?? null, poliza: gastoViejo.kepler_expense_policy ?? null }
        : null;
      const [row] = await trx('finance.expense_proofs').where({ id: limpio, folio_solicitud: v.folio_solicitud })
        .update({
          folio_solicitud: f,
          capture_meta: JSON.stringify({ ...meta, religado: { de: v.folio_solicitud, a: f, por, at: new Date().toISOString(), ...(anterior ? { gasto_anterior: anterior } : {}) } }),
          ...limpiarGasto,
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'folio_solicitud'])
        .catch(conflictoDeFolio(f));
      if (!row) throw new ConflictException('El vale cambió mientras tanto: vuelve a cargar la lista');
      this.logger.log(`cancelada ${limpio}: ligada de ${v.sucursal}-${v.folio_solicitud} a ${f} por ${por ?? '?'}`);
      return { id: limpio, resultado: 'ligada', folio_solicitud: f, por, nota: null };
    });
  }

  private idDeVale(id: string): string {
    const limpio = String(id ?? '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(limpio)) throw new BadRequestException('Identificador de vale inválido');
    return limpio;
  }

  /** El vale de una cancelada por cerrar, re-leído con candado: validado y con su solicitud cancelada en Kepler. */
  private async canceladaPorCerrar(trx: Knex, id: string): Promise<{
    sucursal: string; folio_solicitud: string; origen: string | null; forma_pago: string | null; capture_meta: unknown;
    importe_capturado: string | number | null; acreedor: string | null; fecha: string | null; revisada: boolean;
  }> {
    const conRevision = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_cancel_reviewed_at');
    const v = await trx('finance.expense_proofs').where({ id }).forUpdate()
      .first('status', 'sucursal', 'folio_solicitud', 'origen', 'forma_pago', 'capture_meta',
        ...(conRevision ? ['kepler_cancel_reviewed_at'] : []));
    if (!v) throw new NotFoundException('El vale no existe');
    // Lo capturado, de la vista (`[GX.69]`: el importe nunca se lee de la tabla).
    const cap = await trx('finance.v_expense_proofs').where({ id }).first(trx.raw('importe_capturado::numeric AS importe_capturado'));
    if (v.status !== 'validada') throw new ConflictException('Sólo se cierra el caso de un vale comprobado');
    const sol = await trx('analytics.expense_requests')
      .where({ tenant_id: this.tenantCtx.requireTenantId(), sucursal: v.sucursal, folio: String(v.folio_solicitud ?? '').trim() })
      .first('estado', 'cuenta_clave', trx.raw(`to_char(fecha, 'YYYY-MM-DD') AS fecha`));
    if (!solicitudCanceladaEnKepler(sol?.estado)) throw new ConflictException('Su solicitud no está cancelada en Kepler: no hay caso que cerrar');
    return {
      sucursal: v.sucursal, folio_solicitud: String(v.folio_solicitud).trim(), origen: v.origen ?? null, forma_pago: v.forma_pago ?? null,
      capture_meta: v.capture_meta, importe_capturado: cap?.importe_capturado ?? null, acreedor: sol?.cuenta_clave ?? null, fecha: sol?.fecha ?? null,
      revisada: !!(v as { kepler_cancel_reviewed_at?: unknown }).kepler_cancel_reviewed_at,
    };
  }

  async buscarGastos(texto: string, limit = 30): Promise<ResultadoBusquedaGastos> {
    const tenantId = this.tenantCtx.requireTenantId();
    const q = String(texto ?? '').trim().slice(0, 80);
    // `[GX.103]` Vacía = los recientes (F9 de Kepler); `1,250.00` = un monto; `10570` = folio o monto.
    const lectura = leerBusqueda(q);
    const recientes = lectura.modo === 'recientes';
    const buscar = lectura.modo === 'buscar' ? lectura : null;
    const lim = recientes ? TOPE_RECIENTES : Math.min(100, Math.max(1, Number(limit) || 30));
    const vacio: ResultadoBusquedaGastos = {
      q, recientes, vales: [], vales_truncado: false, sin_vale: [], sin_vale_truncado: false, solicitudes_desde: null,
    };
    // Una letra suelta trae media base. Un digito si vale: el folio se busca por digitos.
    if (lectura.modo === 'corta') return vacio;
    // `[PGP.122]` Un vale por su id: la cola «Esperan a Kepler» abre así el que no tiene folio (nació en la Suite y
    // Kepler todavía no tiene su solicitud). Antes ese renglón no se podía abrir.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q)) {
      return this.tk.run(async (trx) => {
        const filas: FilaDelDiaCruda[] = await trx('finance.v_expense_proofs as p')
          .where('p.tenant_id', tenantId).where('p.id', q.toLowerCase())
          .modify(sinBorrados, 'p.id') // `[GX.115]`
          .select(...this.columnasDelDia(trx).map((c) => (typeof c === 'string' ? `p.${c}` : c)));
        return { ...vacio, recientes: false, vales: await this.detallarDelDia(trx, tenantId, filas) };
      });
    }

    return this.tk.run(async (trx) => {
      // Desde cuando usa la Suite cada sucursal. Una solicitud de antes no es «sin vale».
      const inicios: { sucursal: string; desde: string }[] = await trx('finance.expense_proofs')
        .where({ tenant_id: tenantId })
        .whereNotNull('sucursal')
        .groupBy('sucursal')
        .select('sucursal', trx.raw(`to_char(min(created_at AT TIME ZONE 'America/Mexico_City'), 'YYYY-MM-DD') AS desde`));
      const desdePorSucursal = new Map(inicios.map((i) => [String(i.sucursal), i.desde]));
      const desde = inicios.map((i) => i.desde).sort()[0] ?? null;
      if (!desde) return vacio;

      // (1) Las solicitudes de Kepler que coinciden. Sin `aplicada` ni `acreedor`: son
      // subconsultas por fila dentro de la vista, y no hacen falta para encontrar.
      // `[GX.107]` El folio exacto entra aunque la fecha del documento sea vieja, si se CAPTURÓ desde
      // el arranque (fecha efectiva); por texto, con sus ceros, para usar el índice del folio. Lo
      // demás, desde el arranque por la fecha del documento (con su índice).
      const folioExacto = buscar && buscar.folio !== null ? candidatosDeFolio(buscar.folio) : [];
      const kq = trx('analytics.expense_requests as r')
        .where('r.tenant_id', tenantId)
        .modify(desdeOFolioExacto, desde, folioExacto)
        .whereRaw(`coalesce(btrim(r.estado), '') <> 'C'`)
        .select('r.sucursal', 'r.folio', 'r.solicitante', 'r.beneficiario', 'r.concepto', 'r.estado',
          trx.raw(`to_char(r.fecha, 'YYYY-MM-DD') AS fecha`), trx.raw(`to_char(r.capturado_at, 'YYYY-MM-DD') AS capturado`),
          trx.raw('r.importe::numeric AS importe'))
        .limit(300);
      if (buscar) {
        // `[GX.103]` El texto por el motor único, O el monto. Con los recientes no se filtra nada.
        kq.where((w) => {
          if (buscar.texto) applySmartSearch(w, buscar.texto, { columns: ['r.folio', 'r.solicitante', 'r.beneficiario', 'r.concepto'], numeric: ['r.folio'] });
          if (buscar.monto) w.orWhereRaw(sqlDelMonto('r.importe', buscar.monto), [buscar.monto.valor]);
        });
        // El folio exacto, primero: `10570` no se pierde entre los que sólo lo contienen.
        if (buscar.folio !== null) kq.orderByRaw(sqlFolioExactoPrimero('r.folio'), [buscar.folio]);
      }
      kq.orderByRaw(SQL_MAS_RECIENTE_PRIMERO);
      const kepler: { sucursal: string; folio: string; solicitante: string | null; beneficiario: string | null;
        concepto: string | null; estado: string | null; fecha: string | null; capturado: string | null; importe: string | number | null }[] = await kq;
      const llavesKepler = kepler.map((k) => `${k.sucursal}|${k.folio}`);

      // (2) Los vales: por sus campos, o por estar ligados a una solicitud que coincidio.
      //     Con los recientes, los últimos vales sin filtro: las solicitudes recientes no los eligen.
      const vq = trx('finance.v_expense_proofs as p')
        .where('p.tenant_id', tenantId)
        .modify(sinBorrados, 'p.id') // `[GX.115]`
        .limit(lim + 1)
        .select(...this.columnasDelDia(trx).map((c) => (typeof c === 'string' ? `p.${c}` : c)));
      if (buscar) {
        vq.where((w) => {
          if (buscar.texto) {
            applySmartSearch(w, buscar.texto, {
              // `[PGP.122.10]` + la nota del vale (`comentarios`, la tienen 1,364 de 1,364 en 30 días): es lo que la
              // persona escribió («Caseta», «PRUEBA — NO EJERCER») y hasta hoy no se encontraba por ahí.
              columns: ['p.folio_solicitud', 'p.proveedor', 'p.created_by', 'p.validated_by', 'p.evidencia_por', 'p.departamento', 'p.comentarios'],
              numeric: ['p.folio_solicitud'],
            });
          }
          if (buscar.monto) w.orWhereRaw(sqlDelMonto('p.importe', buscar.monto), [buscar.monto.valor]);
          if (llavesKepler.length) w.orWhereRaw(`(p.sucursal || '|' || p.folio_solicitud) = ANY(?::text[])`, [llavesKepler]);
        });
        if (buscar.folio !== null) vq.orderByRaw(sqlFolioExactoPrimero('p.folio_solicitud'), [buscar.folio]);
      }
      vq.orderBy('p.created_at', 'desc');
      const filas: FilaDelDiaCruda[] = await vq;

      // (3) Las solicitudes que coincidieron y NO tienen vale (de ninguna fecha).
      const conVale = new Set<string>();
      if (llavesKepler.length) {
        const ligadas: { llave: string }[] = await trx('finance.expense_proofs')
          .where({ tenant_id: tenantId })
          .whereRaw(`(sucursal || '|' || folio_solicitud) = ANY(?::text[])`, [llavesKepler])
          .select(trx.raw(`sucursal || '|' || folio_solicitud AS llave`));
        for (const l of ligadas) conVale.add(l.llave);
      }
      const sinVale: SolicitudSinVale[] = kepler
        .filter((k) => !conVale.has(`${k.sucursal}|${k.folio}`))
        // De antes de que ESA sucursal usara la Suite no es pendiente: es historia. `[GX.107]` Contado
        // por la fecha efectiva (documento o captura), también para el folio exacto.
        .filter((k) => entraDesde(k.fecha, k.capturado, desdePorSucursal.get(String(k.sucursal)) ?? desde))
        .map((k) => ({
          sucursal: String(k.sucursal), folio: String(k.folio), fecha: k.fecha ?? null,
          importe: Number(k.importe) || 0, solicitante: k.solicitante ?? null,
          beneficiario: k.beneficiario ?? null, concepto: k.concepto ?? null, estado: k.estado ?? null,
        }));

      return {
        q,
        recientes,
        vales: await this.detallarDelDia(trx, tenantId, filas.slice(0, lim)),
        vales_truncado: filas.length > lim,
        sin_vale: sinVale.slice(0, lim),
        // 300 = el tope de (1): si se lleno, puede haber mas solicitudes que no se miraron.
        sin_vale_truncado: sinVale.length > lim || kepler.length >= 300,
        solicitudes_desde: desde,
      };
    });
  }

  /**
   * `[GX.59]` — **El EXPEDIENTE: los vales de todos, agrupados por persona.**
   *
   * Pedido del usuario (2026-10-01): *«todos aquellos que tengan el poder de autorizar gastos
   * podrán ver los vales de todos, acomodados por usuarios, con su nombre completo además de
   * su username»*.
   *
   * ## ⚠️ Esto REVIERTE `[GX.26]`, a propósito
   * El 2026-09-25 el mismo usuario pidió lo contrario: que el historial de toda la empresa
   * fuera **sólo god-mode**. Acá se abre a quien tiene `FINANCE_EXPENSES_COMPROBAR`.
   * **Medido antes de hacerlo (local, 2026-10-01): son 2 personas** (rol `tesoreria`) — no es
   * una puerta ancha, es la gente que ya firma. `GET /` sigue siendo god-mode y no se tocó:
   * son dos superficies distintas y mezclarlas sería ensanchar la vieja sin que nadie lo pida.
   * ⛔ La medición es de la base LOCAL; prod no es alcanzable desde esta máquina.
   *
   * ## El nombre completo sale de `identity.users.nombre`
   * No hay `full_name` en esa tabla — se buscó. La columna es `nombre` y está poblada en
   * **156 de 159** usuarios. Los 3 sin nombre **se declaran** (`nombre: null`), no se rellenan
   * con el username disfrazado de persona.
   *
   * ## La comprobación de Kepler
   * Sale de `finance.expense_comprobaciones` (módulo GX.8) por `folio_solicitud`. Cuenta la que
   * existe y **no está rechazada**: una comprobación que se rechazó no comprueba nada.
   * ⛔ Si la tabla no existe en este entorno, `comprobacion_kepler` viaja en **`null`**.
   *
   * `[GX.65.2]` Desde el 2026-10-03 la comprobación **ya no decide** si el vale cierra: se sigue
   * mandando como dato informativo, pero `protocoloDelVale` no la lee, así que `null` ya no
   * produce `sin_medir`.
   *
   * ## `[GX.72]` El filtro (fechas + departamento) va en el SERVIDOR
   * Filtrar en la pantalla sobre lo ya cargado se veía igual, pero mentía en dos lugares: los KPIs
   * de arriba seguirían contando todo, y con el tope de filas (`truncado`) un periodo viejo saldría
   * vacío aunque tuviera vales. Acá el filtro recorta la consulta y los totales salen de lo filtrado.
   *
   * ⚠️ La fecha es la del **levantamiento** en hora de México (`created_at`), la misma que muestra
   * cada vale (`created_dia`). El corte se hace convirtiendo el día de México a instante, para que
   * la condición caiga sobre la columna y no sobre una expresión: un gasto levantado a las 20:00
   * de acá ya es el día siguiente en UTC, y cortar en UTC lo mudaría de casilla.
   */
  async expedientePorUsuario(
    limit = 2000,
    filtro: FiltroExpediente = { desde: null, hasta: null, departamento: null },
  ): Promise<RespuestaExpediente> {
    const tenantId = this.tenantCtx.requireTenantId();
    const lim = Math.min(5000, Math.max(1, Number(limit) || 2000));

    return this.tk.run(async (trx) => {
      /** El rango de fechas, sobre cualquier consulta de `v_expense_proofs as p`. */
      const porFechas = (qb: Knex.QueryBuilder) => {
        if (filtro.desde) {
          qb.where('p.created_at', '>=', trx.raw(`(?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`, [filtro.desde]));
        }
        if (filtro.hasta) {
          // `< día siguiente`, no `<= hasta 23:59:59`: el segundo pierde lo levantado en el último segundo.
          qb.where('p.created_at', '<', trx.raw(`((?::date) + 1)::timestamp AT TIME ZONE 'America/Mexico_City'`, [filtro.hasta]));
        }
        return qb;
      };

      // Las opciones de departamento: con el filtro de fechas, SIN el de departamento.
      const opcionesCrudas: { departamento: string | null; vales: number | string }[] = await porFechas(
        trx('finance.v_expense_proofs as p')
          .where('p.tenant_id', tenantId)
          .modify(sinBorrados, 'p.id') // `[GX.115]`
          .select(trx.raw(`NULLIF(btrim(p.departamento), '') AS departamento`), trx.raw('count(*)::int AS vales'))
          .groupByRaw(`NULLIF(btrim(p.departamento), '')`)
          .orderByRaw('count(*) DESC, 1 ASC'));
      const departamentos: OpcionDepartamentoExpediente[] = opcionesCrudas.map((o) => ({
        departamento: o.departamento, vales: Number(o.vales) || 0,
      }));

      // ⛔ Se pregunta por la tabla ANTES de leerla. Un `catch` que devuelve `[]` convertiría
      // «no pude medir» en «nadie comprobó», que es la mentira que este módulo evita.
      const [{ existe }] = await trx.select(
        trx.raw(`(to_regclass('finance.expense_comprobaciones') IS NOT NULL) AS existe`));
      const hayTablaComprobaciones = existe === true;

      interface Cruda {
        id: string; solicitante: string | null; folio_solicitud: string | null;
        sucursal: string | null; departamento: string | null; proveedor: string | null;
        clasificacion: string | null; status: string; importe: string | number;
        provisional: boolean | null; files: string | ProofFile[] | null;
        fecha_gasto: string | null; created_dia: string;
        motivo_rechazo: string | null; validated_by: string | null; created_by: string | null;
        comprobaciones?: number | string | null; comprobacion_folio?: string | null;
        gasto_folios?: string[] | null;
        importe_capturado?: string | number | null;
      }

      const q = trx('finance.v_expense_proofs as p')
        .where('p.tenant_id', tenantId)
        .modify(sinBorrados, 'p.id') // `[GX.115]`
        .orderBy('p.created_at', 'desc')
        .limit(lim)
        .select(
          'p.id', 'p.solicitante', 'p.folio_solicitud', 'p.sucursal', 'p.departamento',
          'p.proveedor', 'p.clasificacion', 'p.status', 'p.provisional', 'p.files',
          'p.motivo_rechazo', 'p.validated_by', 'p.created_by',
          trx.raw('p.importe::numeric AS importe'),
          // [PGP.123] G.UI.2: lo capturado, para la cancelada (Kepler deja su total en 0 al cancelar).
          trx.raw('p.importe_capturado::numeric AS importe_capturado'),
          trx.raw(`to_char(p.fecha_gasto, 'YYYY-MM-DD') AS fecha_gasto`),
          trx.raw(`to_char(p.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS created_dia`));

      // `[GX.72]` El filtro recorta la consulta, no la pantalla (ver el encabezado).
      porFechas(q);
      if (pideSinDepartamento(filtro)) {
        q.where((w) => w.whereNull('p.departamento').orWhereRaw(`btrim(p.departamento) = ''`));
      } else if (filtro.departamento) {
        q.whereRaw('btrim(p.departamento) = ?', [filtro.departamento]);
      }

      if (hayTablaComprobaciones) {
        q.select(
          trx.raw(`(SELECT COUNT(*) FROM finance.expense_comprobaciones c
                     WHERE c.tenant_id = p.tenant_id
                       AND c.folio_solicitud = p.folio_solicitud
                       AND COALESCE(c.status, '') <> 'rechazada')::int AS comprobaciones`),
          trx.raw(`(SELECT c.folio_comprobacion FROM finance.expense_comprobaciones c
                     WHERE c.tenant_id = p.tenant_id
                       AND c.folio_solicitud = p.folio_solicitud
                       AND COALESCE(c.status, '') <> 'rechazada'
                     ORDER BY c.created_at DESC LIMIT 1) AS comprobacion_folio`));
      }

      /**
       * `[GX.62]` **El gasto `XA1001` entra al expediente.** Es el segundo de los tres
       * numeros que el usuario pidio que el expediente contenga (solicitud -> gasto -> pago).
       * El tercero, la transferencia `XD2601`, llega con `[GX.75]` (abajo, por `kdm5`).
       *
       * ⚠️ Es una LISTA, no un folio. Medido en `[GX.15]`: 8,705 solicitudes tienen 1 gasto,
       * **165 tienen 2, 10 tienen 3 y 2 tienen 4**. Modelarlo 1:1 mostraria un gasto
       * arbitrario -el que devuelva el motor primero- y escondería el resto sin un error.
       *
       * El puente es `c39` y es limpio: `analytics.expense_documents` lo deriva, y GX.15
       * lo midio en el **100%** de los 9,073 gastos aplicados.
       *
       * ## (X) `[GX.90]` UNA consulta para todos los vales, no una por vale (2026-11-05)
       * Esto era una subconsulta correlacionada: una búsqueda en la vista POR CADA vale. En la
       * vista, `solicitud_folio` es un `CASE` sobre `c39`, así que Postgres no puede usar el índice
       * por folio y recorre todos los gastos de la sucursal en cada búsqueda. **Medido en prod:
       * el Expediente tardaba 20 s de mediana (25 s máximo), 24.7 s en esta sola consulta.** La
       * misma vista, preguntada UNA vez por todos los folios, tarda ~120 ms y da lo mismo
       * (control en 40 vales: 36 con gasto por las dos formas). Es `gastosPorSolicitud`, el
       * mismo puente que ya usan Mis gastos y el Historial.
       */
      const filas: Cruda[] = await q;
      const gastos = await this.gastosPorSolicitud(trx, filas);
      for (const f of filas) {
        f.gasto_folios = datosKeplerDeLaFila(undefined, gastos, f.folio_solicitud, f.sucursal).gasto_folios;
      }
      /**
       * `[PGP.123]` G.UI.1b — Sin gasto ligado, ¿qué le falta en Kepler? Sólo los validados (lo demás todavía depende de
       * la Suite). Antes el Expediente decía «Falta el gasto en Kepler» a todos, y en 38 la solicitud ya estaba
       * cancelada (medido el 2026-11-16 en la copia local).
       */
      const sinGasto = filas.filter((f) => f.status === 'validada' && !(Array.isArray(f.gasto_folios) && f.gasto_folios.length));
      const enKepler = await this.solicitudesEnKepler(trx, sinGasto);

      /**
       * `[GX.75]` El tercer número: la transferencia `XD2601` que pagó cada gasto. UN viaje
       * para todos los vales (medido en prod: ~25 ms con 293 gastos). `null` = no hay ODS de
       * Kepler en este entorno, y así viaja: «no medido», no «nadie pagó».
       */
      const transferencias = await leerTransferenciasDelGasto(trx, filas.flatMap((f) =>
        (Array.isArray(f.gasto_folios) ? f.gasto_folios : []).map((g) => ({ sucursal: f.sucursal, gasto_folio: g }))));

      // El nombre completo, de una sola consulta. Un lookup por fila serían 155 viajes.
      const usuarios: { username: string; nombre: string | null }[] = await trx('identity.users')
        .where({ tenant_id: tenantId })
        .whereNull('deleted_at')
        .select('username', 'nombre');
      const usuarioDe = new Map(usuarios.map((u) => [
        String(u.username || '').trim().toUpperCase(),
        { username: String(u.username || '').trim(), nombre: (u.nombre || '').trim() || null },
      ]));

      const porPersona = new Map<string, PersonaExpediente>();

      for (const f of filas) {
        const archivos: ProofFile[] = typeof f.files === 'string'
          ? JSON.parse(f.files || '[]') : ((f.files as ProofFile[]) || []);

        const comprobacionKepler = hayTablaComprobaciones
          ? Number(f.comprobaciones || 0) > 0
          : null;

        const protocolo = protocoloDelVale({
          status: f.status,
          provisional: f.provisional,
          archivos: archivos.map((a) => ({ role: a?.role })),
          comprobacion_kepler: comprobacionKepler,
        });

        const gastoFolios = Array.isArray(f.gasto_folios) ? f.gasto_folios.filter(Boolean) : [];
        // [PGP.123] G.UI.1b–G.UI.2: lo que dice Kepler de la solicitud, sólo donde se midió (validado y sin gasto).
        const medidoEnKepler = enKepler !== null && f.status === 'validada' && !gastoFolios.length;
        const sol = medidoEnKepler ? enKepler.get(`${String(f.sucursal ?? '').trim()}|${String(f.folio_solicitud ?? '').trim()}`) : undefined;
        const monto = importeDelVale({ importe: f.importe, importe_capturado: f.importe_capturado, kepler_estado: sol?.estado ?? null });
        const vale: ValeExpediente = {
          id: f.id,
          folio_solicitud: f.folio_solicitud,
          sucursal: f.sucursal,
          departamento: f.departamento,
          proveedor: f.proveedor,
          clasificacion: f.clasificacion,
          status: f.status,
          importe: monto.importe,
          ...(monto.kepler !== null ? { importe_kepler: monto.kepler } : {}),
          ...(medidoEnKepler ? { falta_en_kepler: faltaEnKepler({ status: f.status, kepler_estado: sol?.estado ?? null, kepler_aplicada: sol?.aplicada ?? null }) } : {}),
          provisional: f.provisional === true,
          fecha_gasto: f.fecha_gasto,
          created_dia: f.created_dia,
          motivo_rechazo: f.motivo_rechazo,
          comprobacion_kepler: comprobacionKepler,
          comprobacion_folio: f.comprobacion_folio || null,
          // `[GX.62]` Los folios del gasto aplicado. Vacio = Kepler todavia no lo ejercio.
          gasto_folios: gastoFolios,
          // `[GX.75]` Las transferencias de esos gastos. `null` = no se midió.
          transferencias: transferencias ? transferenciasDelVale(f.sucursal, gastoFolios, transferencias) : null,
          // Los roles alcanzan para decidir qué botón ofrecer. Las URL firmadas caducan y
          // mandarlas para 155 vales de una sería regalar 155 enlaces que nadie va a abrir.
          roles: archivos.map((a) => String(a?.role || '')).filter(Boolean),
          protocolo,
        };

        /**
         * ⛔ **Se agrupa por `created_by`, NO por `solicitante`** — y es una decisión medida,
         * no una preferencia. `solicitante` trae el **ÁREA** de Kepler (SISTEMAS, RRHH,
         * LOGISTICA): de 155 filas, **1** coincide con un username. Agrupar por ahí daba 19
         * cajones sin una sola persona identificable, y la pantalla se veía perfecta.
         *
         * `created_by` es quien capturó acá. Tampoco es siempre un username —**66 de 155**
         * lo son; el resto trae el nombre tecleado— así que el vínculo con el padrón **se
         * declara cuando existe** en vez de darse por hecho.
         */
        const clave = String(f.created_by || '').trim() || String(f.solicitante || '').trim() || '(sin capturista)';
        const upper = clave.toUpperCase();
        let persona = porPersona.get(upper);
        if (!persona) {
          const enPadron = usuarioDe.get(upper);
          persona = {
            clave,
            // `null` = la clave no coincide con ningún usuario. No se rellena con la clave:
            // alguien lo usaría para escribirle a una cuenta que no existe.
            username: enPadron ? enPadron.username : null,
            nombre: enPadron ? enPadron.nombre : null,
            areas: [],
            total: 0, monto: 0, completos: 0, incompletos: 0, en_captura: 0, sin_medir: 0,
            vales: [],
          };
          porPersona.set(upper, persona);
        }
        persona.total += 1;
        persona.monto = Math.round((persona.monto + vale.importe) * 100) / 100;
        // El área es de Kepler y es OTRO dato: se muestra al lado de la persona, no en vez de.
        const area = String(f.solicitante || '').trim();
        if (area && !persona.areas.includes(area)) persona.areas.push(area);

        if (protocolo.etapa === 'completo') persona.completos += 1;
        else if (protocolo.etapa === 'sin_medir') persona.sin_medir += 1;
        else if (protocolo.etapa === 'en_captura') persona.en_captura += 1;
        // ⚠️ `en_captura` NO suma a `incompletos`: un vale que espera firma todavía no puede
        // tener comprobación de Kepler. Mezclarlos daba 100 «incompletos» de 155, con 78 que
        // en realidad sólo esperan que alguien los mire.
        else if (protocolo.etapa !== 'rechazado') persona.incompletos += 1;
        persona.vales.push(vale);
      }

      const personas = [...porPersona.values()]
        // Arriba quien tiene más pendientes REALES: la pantalla existe para destrabar.
        .sort((a, b) => (b.incompletos - a.incompletos) || (b.total - a.total)
          || a.clave.localeCompare(b.clave));

      const tot = personas.reduce((acc, p) => ({
        vales: acc.vales + p.total,
        completos: acc.completos + p.completos,
        incompletos: acc.incompletos + p.incompletos,
        en_captura: acc.en_captura + p.en_captura,
        sin_medir: acc.sin_medir + p.sin_medir,
        monto: acc.monto + p.monto,
      }), { vales: 0, completos: 0, incompletos: 0, en_captura: 0, sin_medir: 0, monto: 0 });

      return {
        filtro,
        departamentos,
        personas,
        total: {
          personas: personas.length,
          vales: tot.vales,
          completos: tot.completos,
          incompletos: tot.incompletos,
          en_captura: tot.en_captura,
          sin_medir: tot.sin_medir,
          monto: Math.round(tot.monto * 100) / 100,
        },
        personas_sin_usuario: personas.filter((p) => !p.username).length,
        // ⛔ Se DECLARA, no se esconde: sin esta tabla ningún vale puede estar completo, y la
        // pantalla tiene que poder decir por qué en vez de pintar 155 rojos.
        comprobaciones_medidas: hayTablaComprobaciones,
        truncado: filas.length >= lim,
      };
    });
  }

  /**
   * (C) Mapa folio_solicitud → EXPEDIENTE, para el tablero de /finanzas/gastos.
   *
   * Devuelve el id (para poder resolver desde donde se ve), el estado, y qué documentos
   * hay. Sin los documentos el tablero no puede separar «falta el comprobante» de «falta
   * la solicitud firmada» de «falta la comprobación», que para quien aprueba son tres
   * pendientes distintos con tres acciones distintas.
   */
  async statusByFolio(): Promise<Record<string, ProofByFolio>> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const tieneCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'tiene_comprobacion');
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      const rows = await trx
        .with('ranked', (qb: any) => {
          qb.from('finance.expense_proofs')
            // GX.9 — desde que el folio es NULLable, los expedientes capturados por link y
            // todavía SIN CASAR caerían todos en la misma partición `null` y `rn=1` elegiría
            // uno arbitrario entre ellos, que además entraría al mapa bajo la clave `null`.
            // El mapa es folio→expediente: lo que no tiene folio no le pertenece.
            .whereNotNull('folio_solicitud')
            .whereNull('deleted_at') // `[GX.115]` el repetido borrado (más nuevo) taparía al vivo
            .select('id', 'folio_solicitud', 'sucursal', 'status', 'files',
              ...(tieneCol ? ['tiene_comprobacion', 'comprobacion_nota'] : []),
              ...(clasCol ? ['clasificacion'] : []),
              // Particiona por el par, no por el folio: el folio se repite entre sucursales
              // y `rn=1` elegiría el expediente de otra plaza. Ver `proofKey`.
              // `[GX.115]` El VIVO gana al rechazado más nuevo: al restaurar un borrado, su repetido (más nuevo) pudo quedar
              // rechazado, y el mapa diría «rechazado» de un folio que sí tiene vale vivo.
              trx.raw("row_number() OVER (PARTITION BY sucursal, folio_solicitud ORDER BY (status <> 'rechazada') DESC, created_at DESC) AS rn"));
        })
        .from('ranked').where('rn', 1).select('*');
      return Object.fromEntries(rows.map((r: any) => {
        // La clave del mapa es `sucursal|folio` — ver `proofKey`.
        const files: any[] = typeof r.files === 'string' ? JSON.parse(r.files || '[]') : (r.files || []);
        const rol = (p: string) => files.some((f) => String(f?.role || '').startsWith(p) && f?.url);
        const clasificacion = clasCol ? (r.clasificacion || null) : null;
        return [proofKey(r.sucursal, r.folio_solicitud), {
          id: r.id,
          status: r.status,
          comprobante: rol('comprobante'),
          solicitud: rol('solicitud_kepler'),
          clasificacion,
          requiere_evidencia: requiereEvidencia(clasificacion),
          tiene_comprobacion: tieneCol ? r.tiene_comprobacion : null,
          comprobacion_nota: tieneCol ? (r.comprobacion_nota || null) : null,
        }];
      }));
    });
  }

  /**
   * Estado del expediente de UN folio, para la vista del capturista (que puede no tener
   * FINANCE_EXPENSES_VER, y por eso no puede pedir el mapa completo). Devuelve el último
   * expediente del folio o null. Con esto la captura sabe en qué momento está: sin
   * expediente → capturar solicitud; 'aprobada' comprobable → subir evidencia; 'recibida'
   * → esperando aprobación; cerrada → nada que hacer.
   */
  async proofByFolio(folio: string, sucursal?: string): Promise<ProofByFolio | null> {
    this.tenantCtx.requireTenantId();
    const f = String(folio || '').trim();
    if (!f) return null;
    return this.tk.run(async (trx) => {
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      const tieneCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'tiene_comprobacion');
      const suc = String(sucursal || '').trim();
      const r: any = await trx('finance.expense_proofs')
        .where('folio_solicitud', f)
        .whereNull('deleted_at') // `[GX.115]`
        // Sin sucursal se cae a la vieja búsqueda ambigua (373 folios viven en más de una
        // plaza). Se acepta por compatibilidad —el capturista puede teclear sólo el folio—
        // pero quien la llame con la sucursal a mano DEBE pasarla.
        .modify((qb: any) => { if (suc) qb.where('sucursal', suc); })
        // `[GX.115]` El vivo primero (ver statusByFolio): un restaurado es más viejo que su repetido rechazado.
        .orderByRaw("(status <> 'rechazada') DESC, created_at DESC")
        .first('id', 'status', 'files',
          // `[GX.55]` Viaja para que la captura sepa que el vale DEBE su comprobante: sin
          // esto, un vale aprobado con cotizacion se lee como cerrado y no deja subir nada.
          'provisional',
          ...(tieneCol ? ['tiene_comprobacion', 'comprobacion_nota'] : []),
          ...(clasCol ? ['clasificacion'] : []));
      if (!r) return null;
      const files: any[] = typeof r.files === 'string' ? JSON.parse(r.files || '[]') : (r.files || []);
      const rol = (p: string) => files.some((x) => String(x?.role || '').startsWith(p) && x?.url);
      const clasificacion = clasCol ? (r.clasificacion || null) : null;
      return {
        id: r.id, status: r.status,
        comprobante: rol('comprobante'), solicitud: rol('solicitud_kepler'),
        // `[GX.81]` Debe el comprobante si se marcó O si se aprobó sólo con cotización: los 70
        // que se aprobaron sin la marca se leían como «cerrados» y no dejaban subir la factura.
        provisional: r.provisional === true || (r.status === 'aprobada' && esSoloCotizacion(files)),
        clasificacion, requiere_evidencia: requiereEvidencia(clasificacion),
        tiene_comprobacion: tieneCol ? r.tiene_comprobacion : null,
        comprobacion_nota: tieneCol ? (r.comprobacion_nota || null) : null,
      };
    });
  }

  /**
   * La solicitud tal como la subieron a Kepler. Es la fuente de verdad de los datos de
   * cabecera; el formulario solo aporta la evidencia. Devuelve null si el feed todavía no
   * la trajo — en ese caso el DTO tiene que traer los datos.
   */
  private async lookupSolicitud(folio: string, sucursal?: string | null) {
    const suc = String(sucursal || '').trim();
    return this.tk.run(async (trx) =>
      trx('analytics.expense_requests')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), folio })
        // ⚠️ De acá salen el IMPORTE y el solicitante contra los que se cuadra. Sin la
        // sucursal, `.first()` toma una fila arbitraria entre las plazas que comparten el
        // folio y el cuadre corre contra el dinero de otra tienda.
        .modify((qb: any) => { if (suc) qb.where('sucursal', suc); })
        .first('solicitante', 'beneficiario', 'sucursal', 'concepto',
          trx.raw(`to_char(fecha,'YYYY-MM-DD') AS fecha`), trx.raw('importe::numeric AS importe')),
    ) as Promise<{ solicitante?: string; beneficiario?: string; sucursal?: string; concepto?: string; fecha?: string; importe?: number } | undefined>;
  }

  /**
   * El aprobador valida el expediente. Puede RECLASIFICAR el gasto (si el capturista se
   * equivocó de naturaleza): al hacerlo se re-aplica la regla de evidencia. No se puede
   * validar un gasto comprobable sin su evidencia, ni cerrar un no_comprobable sin motivo.
   */
  async validate(id: string, actor?: string, dto?: { clasificacion?: string; comprobacion_nota?: string }, quien?: IdentidadQueDecide): Promise<{ id: string; status: string }> {
    this.tenantCtx.requireTenantId();
    const clasIn = (dto?.clasificacion || '').trim();
    if (clasIn && !EXPENSE_CLASIFICACIONES.includes(clasIn as ExpenseClasificacion)) {
      throw new BadRequestException('clasificación inválida');
    }
    const notaIn = (dto?.comprobacion_nota || '').trim();
    const validado = await this.tk.run(async (trx) => {
      // `[GX.65.4a]` El dueño del vale no lo valida.
      await this.asegurarQueNoEsSuyo(trx, id, quien);
      const clasCol = await trx.schema.withSchema('finance').hasColumn('expense_proofs', 'clasificacion');
      // `[GX.115]` Un rechazo se puede validar; un BORRADO no: se restaura primero.
      const cur = await trx('finance.expense_proofs').where({ id }).whereIn('status', ['aprobada', 'rechazada', 'revision']).whereNull('deleted_at')
        .first('folio_solicitud', 'files', ...(clasCol ? ['clasificacion', 'comprobacion_nota'] : [])) as ValeAValidar | undefined;
      if (!cur) throw new BadRequestException('solicitud no encontrada o ya validada');

      const finalClas = clasIn || (clasCol ? cur.clasificacion : null);
      const files: any[] = typeof cur.files === 'string' ? JSON.parse(cur.files || '[]') : (cur.files || []);
      // `[GX.31]` El respaldo es obligatorio SIEMPRE (los 3 tipos): el gate del que cierra
      // debe ser el mismo que el de la captura, o un expediente sin respaldo se colaría
      // por API. Vale cualquiera de los dos — ver `tieneRespaldo`. `[PGP.122]` O la factura del SAT casada.
      const hasRequest = files.some((f) => tieneRespaldo(f)) || (await this.solicitudDeLaSuite(trx, id)).cfdi;
      if (!hasRequest) {
        throw new BadRequestException('no se puede validar sin el respaldo de la autorización (la solicitud firmada o la foto del vale autorizado)');
      }
      const hasEvidence = files.some((f) => String(f?.role || '').startsWith('comprobante') && f?.url);
      if (requiereEvidencia(finalClas) && !hasEvidence) {
        throw new BadRequestException('no se puede validar un gasto comprobable sin su evidencia adjunta');
      }
      const motivo = notaIn || (clasCol ? (cur.comprobacion_nota || '') : '');
      if (finalClas === 'no_comprobable' && !motivo) {
        throw new BadRequestException('un gasto no comprobable exige un motivo');
      }

      const [row] = await trx('finance.expense_proofs').where({ id }).whereIn('status', ['aprobada', 'rechazada', 'revision']).whereNull('deleted_at')
        .update({
          status: 'validada', validated_by: actor || null, validated_at: trx.fn.now(),
          motivo_rechazo: null, revision_nota: null, updated_at: trx.fn.now(),
          // Sonda: sin la migración de clasificación se valida igual, sin perder la acción.
          ...(clasCol ? { clasificacion: finalClas || null, comprobacion_nota: finalClas === 'no_comprobable' ? motivo : null } : {}),
        })
        .returning(['id', 'status'])
        // `[PGP.122]` Reactivar un rechazado cuyo folio ya tiene otro vale vivo: 409 con el motivo, no un 500.
        .catch(conflictoDeFolio(cur.folio_solicitud));
      if (!row) throw new BadRequestException('solicitud no encontrada o ya validada');
      const [full] = await trx('finance.v_expense_proofs').where({ id })
        .select('folio_solicitud', 'status', 'solicitante', 'importe', 'sucursal', 'proveedor', 'created_by');
      if (full) this.emit('validated', full, actor);
      // `[GX.26]` Y el camino de vuelta: a quien levanto el gasto, a su campana.
      if (full) this.avisarAlSolicitante('aprobado', full);
      return row;
    });
    // `[PGP.123]` G.14 (D2, 2026-11-21): validar ya NO escribe el gasto (X-A-10). Lo genera una persona: «Generar gasto».
    return validado;
  }

  /** Rechaza (con motivo). */
  /**
   * `[GX.65.4a]` **Nadie decide sobre su propio vale.** Una sola guarda para aprobar, validar y
   * rechazar — si viviera copiada en cada uno, la primera en olvidarse abriría el hueco.
   *
   * ⛔ Sin identidad NO se deja pasar: es la única forma segura. Los tres métodos sólo los llama
   * el controller, que siempre manda al usuario del token.
   * Si el vale no existe, no se dice nada aquí: cada método ya responde «no encontrado» con su
   * propia frase.
   */
  /**
   * `[GX.68]` La identidad de quien pide, **con el nombre real del padrón**.
   *
   * ⛔ El token NO trae `full_name` (sólo `username`), y los vales se guardan con
   * `full_name || username`. Comparar sólo el username le negaría su propio vale a quien lo
   * capturó cuando ya tenía nombre cargado — el mismo defecto que `[GX.65.4a]` encontró del
   * otro lado (ahí dejaba pasar al dueño; acá dejaría afuera al dueño).
   *
   * Vive una sola vez: `asegurarQueNoEsSuyo` lo usa también. Dos copias de esta resolución
   * se desincronizan a la primera (ADR-056).
   */
  private async identidadConNombre(trx: Knex, quien: IdentidadQueDecide): Promise<IdentidadQueDecide> {
    const usuario = String(quien.username ?? '').trim();
    let nombre = String(quien.full_name ?? '').trim();
    if (!nombre && usuario) {
      const u = await trx('users')
        .where({ tenant_id: this.tenantCtx.requireTenantId() })
        .whereRaw('lower(username) = lower(?)', [usuario])
        .first('nombre');
      nombre = String(u?.nombre ?? '').trim();
    }
    return { username: usuario, full_name: nombre };
  }

  private async asegurarQueNoEsSuyo(trx: Knex, id: string, quien?: IdentidadQueDecide): Promise<void> {
    if (!quien || (!String(quien.username ?? '').trim() && !String(quien.full_name ?? '').trim())) {
      throw new ForbiddenException('No se pudo identificar quién decide sobre el vale.');
    }
    const vale = await trx('finance.expense_proofs').where({ id }).first('created_by', 'evidencia_por');
    if (!vale) return;
    /**
     * ⛔ El token de sesión NO trae `full_name` (sólo `username`) y `req.user` ES el token: sin
     * esto, la guarda comparaba sólo el username y dejaba pasar al dueño de un vale guardado con
     * su NOMBRE. Se lee el nombre real del padrón. Lo encontró la simulación por niveles.
     */
    const yo = await this.identidadConNombre(trx, quien);
    if (esDuenoDelVale(vale, yo)) {
      throw new ForbiddenException(MENSAJE_PROPIO_VALE);
    }
  }

  async reject(id: string, actor?: string, motivo?: string, quien?: IdentidadQueDecide): Promise<{ id: string; status: string }> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // `[GX.65.4a]` El dueño del vale tampoco se lo rechaza a sí mismo.
      await this.asegurarQueNoEsSuyo(trx, id, quien);
      await this.rechazoConGastoDeLaSuite(trx, id);
      const kepler = await this.rechazoDeSolicitudSuite(trx, id);
      const [row] = await trx('finance.expense_proofs').where({ id }).whereIn('status', ['recibida', 'aprobada', 'validada', 'revision'])
        .update({
          status: 'rechazada', validated_by: actor || null, validated_at: trx.fn.now(), motivo_rechazo: (motivo || '').trim() || 'rechazada', updated_at: trx.fn.now(),
          ...(kepler ?? {}),
        })
        .returning(['id', 'status']);
      if (!row) throw new BadRequestException('solicitud no encontrada o ya rechazada');
      const [full] = await trx('finance.v_expense_proofs').where({ id })
        .select('folio_solicitud', 'status', 'solicitante', 'importe', 'sucursal', 'proveedor', 'created_by', 'motivo_rechazo');
      if (full) this.emit('rejected', full, actor);
      // `[GX.26]` El rechazo SIEMPRE viaja con su motivo: un «te lo rechazaron» sin por que
      // obliga a la persona a ir a preguntar, que es justo lo que el aviso deberia evitar.
      if (full) this.avisarAlSolicitante('rechazado', full);
      return row;
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // `[GX.115]` Borrar un vale repetido, y restaurarlo
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * `[GX.115]` Quién borra, restaura o mira lo borrado: su nombre del padrón (una sola resolución, `[GX.68]`) y, si
   * trae el vale, que sea su dueño o quien aprueba.
   */
  private async quienBorraElVale(
    trx: Knex.Transaction, quien: IdentidadQueDecide, esAprobador: boolean, vale?: DuenosDelVale, acto = 'hacerlo',
  ): Promise<IdentidadQueDecide> {
    const yo = await this.identidadConNombre(trx, quien);
    if (vale && !esAprobador && !esDuenoDelVale(vale, yo)) {
      throw new ForbiddenException(`Sólo quien levantó el vale o quien aprueba gastos puede ${acto}.`);
    }
    return yo;
  }

  /**
   * `[GX.115]` **Borra un vale repetido**: queda muerto como un rechazo (`rechazada`) más quién,
   * cuándo y por qué (`deleted_*`), y las listas lo esconden. Por qué no un estado nuevo: ver el contrato.
   * ⛔ No es un DELETE (ley 3): la fila queda y la bitácora `expense_proof_deletions` guarda cada borrado.
   *
   * Quién: el dueño del vale o quien aprueba (`esAprobador`, lo decide el controller con el token). A diferencia de
   * rechazar, el dueño SÍ puede: borrar lo suyo repetido no es decidir sobre el dinero, y sólo se puede antes de que
   * nadie lo revise. Cuándo: lo dice `porQueNoSeBorra` (contrato), la misma regla con que la pantalla ofrece el botón.
   * Con candado de fila: dos clics no dejan dos borrados en la bitácora, y lo que cambió mientras tanto se rechaza.
   */
  async borrar(id: string, motivoCrudo: string | null | undefined, quien: IdentidadQueDecide, esAprobador: boolean): Promise<ResultadoDeBorrado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const falta = faltaMotivoDeBorrado(motivoCrudo);
    if (falta) throw new BadRequestException(falta);
    const motivo = normalizarMotivo(motivoCrudo);
    return this.tk.run(async (trx) => {
      const vale = await trx('finance.expense_proofs').where({ id }).forUpdate()
        .first('id', 'status', 'deleted_at', 'origen', 'kepler_expense_status', 'created_by', 'evidencia_por') as
        { id: string; status: string; deleted_at: string | null; origen: string | null; kepler_expense_status: string | null; created_by: string | null; evidencia_por: string | null } | undefined;
      if (!vale) throw new NotFoundException('No encuentro ese vale.');
      const yo = await this.quienBorraElVale(trx, quien, esAprobador, vale, 'borrarlo');
      const ligado = await trx.schema.withSchema('finance').hasTable('trip_pay_lines')
        ? !!(await trx('finance.trip_pay_lines').where({ expense_proof_id: id }).first('id'))
        : false;
      const no = porQueNoSeBorra({ ...vale, ligado_a_pago_de_viaje: ligado });
      if (no) throw new ConflictException(no);

      const autor = String(yo.full_name || yo.username || '').trim() || null;
      const [row] = await trx('finance.expense_proofs').where({ id, status: ESTADO_QUE_SE_BORRA }).whereNull('deleted_at')
        .update({
          status: ESTADO_DEL_BORRADO, motivo_rechazo: PREFIJO_MOTIVO_BORRADO + motivo,
          deleted_at: trx.fn.now(), deleted_by: autor, delete_reason: motivo, updated_at: trx.fn.now(),
        })
        .returning(['id', 'status']) as ResultadoDeBorrado[];
      if (!row) throw new ConflictException('El vale cambió mientras lo borrabas: vuelve a abrirlo.');
      await trx('finance.expense_proof_deletions').insert({
        tenant_id: tenantId, proof_id: id, action: 'borrado', reason: motivo, previous_status: vale.status, created_by: autor,
      });
      this.logger.log(`[GX.115] vale ${id} borrado por ${autor ?? '?'} — ${motivo}`);
      return row;
    });
  }

  /**
   * `[GX.115]` **Restaura un vale borrado**: vuelve a `recibida` (el único estado del que pudo salir) y a las bandejas.
   * No se restaura si mientras tanto se capturó otro vale vivo de la misma solicitud o con la misma factura: serían
   * dos otra vez. Mismo quién que borrar.
   */
  async restaurar(id: string, quien: IdentidadQueDecide, esAprobador: boolean): Promise<ResultadoDeBorrado> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const vale = await trx('finance.expense_proofs').where({ id }).forUpdate()
        .first('id', 'status', 'deleted_at', 'sucursal', 'folio_solicitud', 'created_by', 'evidencia_por') as
        { id: string; status: string; deleted_at: string | null; sucursal: string | null; folio_solicitud: string | null; created_by: string | null; evidencia_por: string | null } | undefined;
      if (!vale) throw new NotFoundException('No encuentro ese vale.');
      const yo = await this.quienBorraElVale(trx, quien, esAprobador, vale, 'restaurarlo');
      const otro = vale.folio_solicitud
        ? await trx('finance.expense_proofs')
          .where({ folio_solicitud: vale.folio_solicitud }).whereNot({ id })
          .modify((qb) => { if (vale.sucursal) qb.where('sucursal', vale.sucursal); else qb.whereNull('sucursal'); })
          .whereNot('status', ESTADO_DEL_BORRADO)
          .first('id')
        : undefined;
      const no = porQueNoSeRestaura(vale, !!otro);
      if (no) throw new (vale.deleted_at ? ConflictException : BadRequestException)(no);

      const autor = String(yo.full_name || yo.username || '').trim() || null;
      const [row] = await trx('finance.expense_proofs').where({ id, status: ESTADO_DEL_BORRADO }).whereNotNull('deleted_at')
        .update({ status: ESTADO_QUE_SE_BORRA, motivo_rechazo: null, deleted_at: null, deleted_by: null, delete_reason: null, updated_at: trx.fn.now() })
        .returning(['id', 'status'])
        .catch((e: { code?: string }) => {
          // La factura (o un folio viejo) ya la respalda otro vale vivo: el índice único lo dice antes que nosotros.
          if (e?.code === '23505') throw new ConflictException('Ya hay otro vale vivo de esta solicitud o con la misma factura: restaurarlo la dejaría repetida.');
          throw e;
        }) as ResultadoDeBorrado[];
      if (!row) throw new ConflictException('El vale cambió mientras lo restaurabas: vuelve a abrirlo.');
      await trx('finance.expense_proof_deletions').insert({
        tenant_id: tenantId, proof_id: id, action: 'restaurado', reason: null, previous_status: ESTADO_DEL_BORRADO, created_by: autor,
      });
      this.logger.log(`[GX.115] vale ${id} restaurado por ${autor ?? '?'}`);
      return row;
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // `[GX.116]` Editar un vale mientras nadie lo aprueba
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * `[GX.116]` Cuántas ediciones tiene cada vale y la última, de la bitácora `expense_proof_edits`. Sin la tabla (el
   * código llegó antes que la migración) no hay ediciones: mapa vacío, y la firma no se frena.
   */
  private async edicionesDe(trx: Knex, ids: readonly string[]): Promise<Map<string, { ediciones: number; ultima: EdicionRegistrada }>> {
    const mapa = new Map<string, { ediciones: number; ultima: EdicionRegistrada }>();
    const limpios = [...new Set(ids.filter(Boolean))];
    if (!limpios.length) return mapa;
    if (!(await trx.schema.withSchema('finance').hasTable('expense_proof_edits'))) return mapa;
    interface FilaEdicion { proof_id: string; n: number; created_at: string | Date; created_by: string | null; reason: string; cambios: CambioDelVale[] | string }
    const filas = await trx('finance.expense_proof_edits as e')
      .whereIn('e.proof_id', limpios)
      .select('e.proof_id', 'e.created_at', 'e.created_by', 'e.reason', 'e.cambios',
        trx.raw('count(*) OVER (PARTITION BY e.proof_id)::int AS n'),
        trx.raw('row_number() OVER (PARTITION BY e.proof_id ORDER BY e.created_at DESC, e.id DESC) AS rn'))
      .then((r: (FilaEdicion & { rn: number | string })[]) => r.filter((x) => Number(x.rn) === 1)) as FilaEdicion[];
    for (const f of filas) {
      mapa.set(f.proof_id, {
        ediciones: Number(f.n) || 0,
        ultima: {
          created_at: f.created_at instanceof Date ? f.created_at.toISOString() : String(f.created_at),
          created_by: f.created_by ?? null,
          reason: f.reason,
          cambios: typeof f.cambios === 'string' ? JSON.parse(f.cambios || '[]') : (f.cambios ?? []),
        },
      });
    }
    return mapa;
  }

  /**
   * `[GX.116]` **Edita un vale en «Espera firma».** Sólo su dueño (D3: quien aprueba no edita, devuelve o rechaza), sólo
   * lo que la persona aporta (D1: concepto, forma de pago, su detalle y los archivos) y con su porqué (D5). Las puertas
   * son las de borrar (`porQueNoSeEdita`, contrato). La compuerta de lo que falta para mandar es la MISMA de la captura
   * (`faltaParaMandar`): editar no puede dejar un vale que la captura no habría aceptado.
   *
   * Con candado de fila: dos clics no dejan dos ediciones, y una firma simultánea se forma detrás (D2). Cada edición
   * queda en la bitácora de sólo inserción `expense_proof_edits`, con lo que cambió en palabras.
   */
  async editar(id: string, cuerpo: EdicionDeVale | null | undefined, quien: IdentidadQueDecide): Promise<ResultadoDeEdicion> {
    const tenantId = this.tenantCtx.requireTenantId();
    const dto = (cuerpo ?? {}) as EdicionDeVale & Record<string, unknown>;
    const sobran = camposQueNoSeEditan(dto);
    if (sobran.length) {
      throw new BadRequestException(`No se edita aquí: ${sobran.join(', ')}. El importe, el proveedor, la fecha y la sucursal vienen de la solicitud de Kepler.`);
    }
    const falta = faltaMotivoDeEdicion(dto.motivo);
    if (falta) throw new BadRequestException(falta);
    const motivo = normalizarMotivo(dto.motivo);
    const req = (v?: string | null) => (v ?? '').trim();

    return this.tk.run(async (trx) => {
      interface ValeAEditar {
        id: string; status: string; deleted_at: string | null; origen: string | null; kepler_expense_status: string | null;
        created_by: string | null; evidencia_por: string | null; proveedor: string | null; clasificacion: string | null;
        comentarios: string | null; forma_pago: string | null; forma_pago_detalle: string | null; files: string | ProofFile[] | null;
      }
      const vale = await trx('finance.expense_proofs').where({ id }).forUpdate()
        .first('id', 'status', 'deleted_at', 'origen', 'kepler_expense_status', 'created_by', 'evidencia_por', 'proveedor',
          'clasificacion', 'comentarios', 'forma_pago', 'forma_pago_detalle', 'files') as ValeAEditar | undefined;
      if (!vale) throw new NotFoundException('No encuentro ese vale.');
      const yo = await this.identidadConNombre(trx, quien);
      // D3: sólo el dueño. Quien aprueba no edita: si algo está mal, lo rechaza con su motivo.
      if (!esDuenoDelVale(vale, yo)) {
        throw new ForbiddenException('Sólo quien capturó el vale lo puede editar. Si algo está mal, recházalo con su motivo.');
      }
      const ligado = await trx.schema.withSchema('finance').hasTable('trip_pay_lines')
        ? !!(await trx('finance.trip_pay_lines').where({ expense_proof_id: id }).first('id'))
        : false;
      const no = porQueNoSeEdita({ ...vale, ligado_a_pago_de_viaje: ligado });
      if (no) throw new ConflictException(no);

      // Lo nuevo: lo que mandó la persona, y lo guardado en lo que no mandó.
      const antesFiles = archivosDe(vale.files);
      const concepto = dto.comentarios !== undefined ? req(dto.comentarios) : req(vale.comentarios);
      const formaPago = dto.forma_pago !== undefined ? req(dto.forma_pago) : req(vale.forma_pago);
      const detalle = dto.forma_pago_detalle !== undefined
        ? unirDetallesDePago(detallesDePago(dto.forma_pago_detalle))
        : req(vale.forma_pago_detalle);
      const files: ProofFile[] = dto.files !== undefined && dto.files !== null
        ? (Array.isArray(dto.files) ? dto.files : []).filter((f) => f && f.url && f.role) as ProofFile[]
        : antesFiles;

      // La MISMA compuerta de la captura: editar no deja un vale que la captura no habría aceptado.
      const faltan = faltaParaMandar({
        forma_pago: formaPago, forma_pago_detalle: detalle, archivos: files, exige_evidencia: true,
        concepto, es_nomina: esSolicitudDeNomina(vale.proveedor),
      } satisfies EstadoAporte);
      if (faltan.length) throw new BadRequestException(faltan.map((f) => f.motivo).join('; '));

      const guardaDetalle = exigeDetalle(formaPago) ? detalle : null;
      const cambios = cambiosDelVale(
        { comentarios: vale.comentarios, forma_pago: vale.forma_pago, forma_pago_detalle: vale.forma_pago_detalle, files: antesFiles },
        { comentarios: concepto, forma_pago: formaPago, forma_pago_detalle: guardaDetalle, files },
      );
      if (!cambios.length) throw new BadRequestException('No cambiaste nada: el vale ya dice eso.');

      const autor = String(yo.full_name || yo.username || '').trim() || null;
      const llevaEvidencia = requiereEvidencia(vale.clasificacion);
      const subioComprobante = files.some((f) => String(f.role).startsWith('comprobante'));
      const [row] = await trx('finance.expense_proofs').where({ id, status: vale.status }).whereNull('deleted_at')
        .update({
          comentarios: concepto || null,
          forma_pago: formaPago,
          forma_pago_detalle: guardaDetalle,
          files: JSON.stringify(files),
          // Como en la captura: el motivo de un no comprobable vive también en comprobacion_nota (lo lee la firma).
          ...(llevaEvidencia ? {} : { comprobacion_nota: concepto || null }),
          // Como en la captura: sólo una cotización = queda debiendo el comprobante.
          provisional: quedaDebiendoComprobante({ archivos: files, exige_evidencia: true, forma_pago: formaPago }),
          ...(subioComprobante && !vale.evidencia_por ? { evidencia_por: autor, evidencia_at: trx.fn.now() } : {}),
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'status']) as { id: string; status: string }[];
      if (!row) throw new ConflictException('El vale cambió mientras lo editabas: vuelve a abrirlo.');
      await trx('finance.expense_proof_edits').insert({
        tenant_id: tenantId, proof_id: id, reason: motivo, cambios: JSON.stringify(cambios), previous_status: vale.status, created_by: autor,
      });
      const ediciones = (await this.edicionesDe(trx, [id])).get(id)?.ediciones ?? 1;
      this.logger.log(`[GX.116] vale ${id} editado por ${autor ?? '?'} (${cambios.map((c) => c.campo).join(', ')}) — ${motivo}`);
      return { id: row.id, status: row.status, ediciones };
    });
  }

  /**
   * `[GX.115]` **El historial de lo borrado** (pestaña «Borrados»). Quien aprueba ve todos; el dueño, sólo los suyos
   * (la misma regla de dueño que todo el módulo: `esDuenoDelVale`). Lo más reciente primero.
   */
  async borrados(quien: IdentidadQueDecide, esAprobador: boolean): Promise<ValeBorrado[]> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // El importe sale de la VISTA, como en todo el módulo ([GX.69]: es el Saldo del gasto en Kepler); quién, cuándo y
      // por qué se borró, de la tabla (la vista congeló sus columnas antes de `deleted_*`).
      const filas = await trx('finance.v_expense_proofs as p')
        .join('finance.expense_proofs as e', 'e.id', 'p.id')
        .whereNotNull('e.deleted_at')
        .orderBy('e.deleted_at', 'desc').limit(TOPE_BORRADOS)
        .select('p.id', 'p.folio_solicitud', 'p.sucursal', 'p.solicitante', 'p.proveedor', trx.raw('p.importe::numeric AS importe'),
          'p.fecha_gasto', 'p.created_by', 'p.evidencia_por', 'p.created_at', 'e.deleted_by', 'e.deleted_at', 'e.delete_reason') as
          (ValeBorrado & { evidencia_por: string | null })[];
      const yo = esAprobador ? null : await this.quienBorraElVale(trx, quien, false);
      return filas
        .filter((f) => yo === null || esDuenoDelVale(f, yo))
        .map(({ evidencia_por: _e, ...f }) => f);
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // GX.9 — Capturas SIN FOLIO (llegadas por link) y su casamiento
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Los expedientes capturados en campo que todavía no se ligaron a su solicitud XA1501.
   * No aparecen en el tablero de `/finanzas/gastos` por construcción: ese tablero se
   * arma desde las filas de Kepler, y éstos todavía no tienen una.
   */
  async sinFolio(q?: { search?: string; limit?: number }) {
    this.tenantCtx.requireTenantId();
    const limit = Math.min(500, Math.max(1, Number(q?.limit) || 200));
    return this.tk.run(async (trx) => {
      const base = () => {
        // `[PGP.122]` La solicitud que nació en la Suite tampoco tiene folio mientras espera firma, pero NO es una
        // captura por ligar: su folio lo pone Kepler al firmarla. Ligarla a mano rompía su escritura.
        const b = trx('finance.expense_proofs as p').whereNull('p.folio_solicitud').whereNull('p.deleted_at')
          .where((w) => w.whereNull('p.origen').orWhere('p.origen', '<>', 'solicitud'));
        if (q?.search?.trim()) {
          // `[BU.2.2]` Motor único: proveedor, solicitante y comentarios, palabra por palabra.
          applySmartSearch(b, q.search, { columns: ['p.proveedor', 'p.solicitante', 'p.comentarios'] });
        }
        return b;
      };

      const k: any = await base().first(
        trx.raw('COUNT(*)::int AS total'),
        trx.raw('COALESCE(SUM(p.importe),0)::numeric AS importe'),
        trx.raw(`COUNT(*) FILTER (WHERE p.origen='link')::int AS por_link`),
        trx.raw(`COUNT(*) FILTER (WHERE p.monto_match IS FALSE)::int AS no_cuadran`),
      );

      const rows = await base()
        .leftJoin('commercial.warehouses as w', function () {
          this.on('w.tenant_id', 'p.tenant_id').andOn('w.code', 'p.sucursal');
        })
        .orderBy('p.created_at', 'desc').limit(limit)
        .select('p.id', 'p.solicitante', 'p.sucursal', 'w.name as sucursal_nombre', 'p.proveedor',
          'p.comentarios', 'p.clasificacion', 'p.status', 'p.origen', 'p.files',
          'p.monto_match', 'p.revision_nota', 'p.created_at', 'p.capture_meta',
          trx.raw('p.importe::numeric AS importe'),
          trx.raw('p.monto_ocr::numeric AS monto_ocr'),
          trx.raw(`to_char(p.fecha_gasto,'YYYY-MM-DD') AS fecha_gasto`));

      return {
        kpis: {
          total: Number(k?.total || 0),
          importe: Number(k?.importe || 0),
          por_link: Number(k?.por_link || 0),
          no_cuadran: Number(k?.no_cuadran || 0),
        },
        rows: rows.map((r: any) => {
          const files: any[] = typeof r.files === 'string' ? JSON.parse(r.files || '[]') : (r.files || []);
          const meta = typeof r.capture_meta === 'string' ? JSON.parse(r.capture_meta || '{}') : (r.capture_meta || {});
          return {
            ...r, files: undefined, capture_meta: undefined,
            importe: Number(r.importe) || 0,
            monto_ocr: r.monto_ocr == null ? null : Number(r.monto_ocr),
            fotos: files.length,
            // `[GX.31]` Antes `tiene_solicitud`, y miraba SÓLO la solicitud firmada: desde
            // GX.18 la foto del vale autoriza igual, así que el chip que colgaba de esto
            // marcaba «sin firmada» a expedientes perfectamente aprobables.
            tiene_respaldo: files.some((f) => tieneRespaldo(f)),
            camara: meta.camera ?? null,
            captured_at: meta.captured_at ?? null,
          };
        }),
      };
    });
  }

  /**
   * Casa una captura de campo con su solicitud de Kepler. Es un UPDATE sobre el MISMO
   * expediente — no se mueve la fila a otro lado: siempre fue el mismo expediente, sólo que
   * hasta ahora no sabíamos a qué folio pertenecía.
   *
   * Al casar pasan dos cosas que importan:
   *   1. El importe pasa a ser el de **Kepler** (la fuente de verdad). El que declaró quien
   *      capturó se guarda en `capture_meta.importe_declarado` — si no coinciden, eso es
   *      justamente lo que hay que ver, y borrarlo sería perder la evidencia.
   *   2. Se recorre el cuadre por visión contra ese importe real. El cuadre de la captura
   *      era contra lo declarado, que es lo único que había sin folio.
   *
   * No cambia el `status`: sigue esperando aprobación como cualquier expediente capturado.
   */
  async match(id: string, folio: string, actor?: string) {
    this.tenantCtx.requireTenantId();
    const f = String(folio || '').trim();
    if (!f) throw new BadRequestException('folio requerido');

    const cur = await this.tk.run(async (trx): Promise<CapturaPorCasar | undefined> => {
      const c = await trx('finance.v_expense_proofs').where({ id }).whereNull('folio_solicitud')
        .first('id', 'files', 'clasificacion', 'capture_meta', 'sucursal', trx.raw('importe::numeric AS importe'));
      if (!c) return c;
      const o = await trx('finance.expense_proofs').where({ id }).first('origen', 'deleted_at');
      if (o?.deleted_at) return undefined; // `[GX.115]` una captura borrada no se casa: se restaura primero
      return { ...c, origen: o?.origen ?? null };
    });
    if (!cur) throw new BadRequestException('esta captura no existe o ya fue casada');
    // `[PGP.122]` Su folio lo pone la escritura en Kepler al firmarla: ligarla a otra solicitud la dejaba sin escribir.
    if (cur.origen === 'solicitud') throw new ConflictException('Esta solicitud nació en la Suite: su folio lo pone Kepler al firmarla, no se liga a mano');

    // La sucursal sale de la captura: el trabajador la declaró al subir. Sin ella, el folio
    // podría resolver a la solicitud de otra plaza.
    const sol = await this.lookupSolicitud(f, cur.sucursal);
    if (!sol) throw new BadRequestException(`la solicitud ${f} no aparece en Kepler${cur.sucursal ? ` para la sucursal ${cur.sucursal}` : ''}`);

    const declarado = Number(cur.importe) || 0;
    const real = Number(sol.importe) || 0;
    const files: ProofFile[] = typeof cur.files === 'string' ? JSON.parse(cur.files || '[]') : (cur.files || []);

    // `[GX.32]` Acá corría el cuadre por visión contra el importe de Kepler. Se retiró con
    // el resto. ⚠️ La brecha entre lo declarado y lo que dice Kepler NO se pierde: se sigue
    // guardando en `capture_meta.importe_declarado` y sale en el log de abajo, que es lo que
    // de verdad importaba de este cuadre — el número de la foto era el intermediario.
    const nota = requiereEvidencia(cur.clasificacion) && files.length
      ? 'Casada sin cuadre automático — falta que alguien revise la evidencia'
      : null;

    return this.tk.run(async (trx) => {
      const meta = typeof cur.capture_meta === 'string' ? JSON.parse(cur.capture_meta || '{}') : (cur.capture_meta || {});
      const [row] = await trx('finance.expense_proofs').where({ id }).whereNull('folio_solicitud')
        .where((w) => w.whereNull('origen').orWhere('origen', '<>', 'solicitud'))
        .update({
          folio_solicitud: f,
          importe: real || declarado,
          solicitante: trx.raw('COALESCE(NULLIF(?, \'\'), solicitante)', [sol.solicitante || '']),
          fecha_gasto: sol.fecha || trx.raw('fecha_gasto'),
          revision_nota: nota,
          capture_meta: JSON.stringify({
            ...meta,
            importe_declarado: declarado,
            casado_por: actor || null,
            casado_at: new Date().toISOString(),
          }),
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'folio_solicitud', 'status'])
        .catch(conflictoDeFolio(f));
      if (!row) throw new BadRequestException('esta captura no existe o ya fue casada');

      const brecha = real && Math.abs(real - declarado) > 0.5
        ? ` · declaró ${declarado} y Kepler dice ${real}` : '';
      this.logger.log(`captura ${id} casada con ${f} por ${actor || '?'}${brecha}`);
      const [full] = await trx('finance.v_expense_proofs').where({ id })
        .select('folio_solicitud', 'status', 'solicitante', 'importe', 'sucursal');
      if (full) this.emit('captured', full, actor);
      return { ...row, importe_declarado: declarado, importe_kepler: real };
    });
  }
}
