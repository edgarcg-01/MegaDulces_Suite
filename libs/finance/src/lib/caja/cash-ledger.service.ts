import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  TenantKnexService, TenantContextService, evalInput, composeFreshness, cajaFueraDelLibroSql, applySmartSearch,
} from '@megadulces/platform-core';
import {
  FINANCE_FINDINGS_SINK_PORT, CAJA_VENTANA_DIAS, CAJA_AUTOFILL_FRESCURA_H,
  type FinanceFindingsSinkPort, type Freshness,
  ventanaDeCobertura,
  type CajaCobertura, type CajaCoberturaFiltro, type CajaPeriodoContado,
  SUCURSAL_CAJA_GENERAL,
  diaDeFecha,
  type CaosRetirosLibres,
  type DocumentosDeMovimientoInput,
} from '@megadulces/contracts';

/**
 * `[CG.183]` Los carriles de los que depende la cola por confirmar, con nombre para humanos.
 * ⚠️ Son DOS piernas y gana la peor: un matview fresco sobre un ODS parado es verde falso.
 */
const ETIQUETA_CARRIL: Record<string, string> = {
  ods_live_hot: 'Carril del ODS (caliente)',
  ods_live_mirror: 'Carril del ODS (espejo)',
  // [OPS-AUD.11.4] Ya no hay refresco de la cola: la mantiene un trigger al escribir kdm1, así que
  // su edad es la del carril que escribe kdm1.
  ods_live_caja: 'Carril de caja del ODS (kdm1)',
};
import { CajaGateway } from './caja.gateway';
import { codigosDeSucursalBuscada, rutaBuscada, rutaDelDocumento } from './caja-ruta';
import { leerCandado } from './caja-candado.query';
import { buildFolio } from './caja-autofill.engine';
import { diaAnterior, frescuraCaja, inicioDelMes, primerCorteDelLibro, saldadosPorControl } from './caja-relevo';
import {
  esConfirmable, cuentaPorRegla, resumirLote, evaluarDescuadre, evaluarArqueoDeEgreso, desgloseNeto, rankearFrecuentes,
  esFechaFutura, reglaQueAplica, cvDe, propuestaDe, rutaCodigo, CAIDO_DIAS, TEXTO_NO_CONFIRMABLE, FRECUENTE_MIN_USOS,
  type MapaRuta, type ReglaGasto, type Confirmable, type ClaseDescuadre,
  type FilaLote, type ResumenLote, type Descuadre,
  cuentaDelTipoDeDocumento, type CuentaDeTipoDocumento, type LineasPorTipoPol,
  tomaDelRetiro, resumirRetiroLote, redondea2,
} from './caja-lote.engine';
import { revisarFirma } from './caja-firma.engine';
import { tomarFirmaParaMovimiento, marcarFirmaUsada } from './caja-firma.service';
import { diaDe } from './caja-autollenado.engine';
import { fraseDeErrorDeCaja, traducirErrorDeCaja } from './caja-errores';
import { soloLaCausa } from '../caos/causa-del-error';
// `[CG.146]` La liga libro↔gasto vive en `shared/` porque la consumen las DOS pantallas (ADR-056).
import {
  aplicacionesDeLosPagos, gastosDelRenglon, porPago, totalAplicado, type RenglonDeLibro,
} from '../shared/pago-salda-gasto';
import {
  CajaCustodiaService, sqlDisponibleCaos, sqlCustodiaCerrada, sqlRetiroClasificado, arranqueOrigenEgreso,
} from './caja-custodia.service';
import { origenDelEgreso, TEXTO_ORIGEN, type OrigenEfectivo } from './caja-custodia.engine';
import { documentosDelMovimiento, TEXTO_DOCUMENTO_DE_MOVIMIENTO, type FilaDocumentoDeMovimiento } from './caja-arqueo.engine';
import { hayDocumentosDeMovimiento, piezasEnCaja } from './caja-arqueo-documentos.query';
import { conciliacion } from './caja-conciliacion.engine';
import { requisitosDeHoja, textoPagoDeHoja, verificarPagoDeHoja } from './hoja-gastos.gate';
import { relacionExiste } from './caja-db.util';
import { pagosDeDocumentos } from './caja-pagos-ligados.query';
import { yaEnElLibro, DIAS_OTRA_CAMIONETA, type CapturaDelLibro, type PendienteParaLibro } from './caja-ya-en-libro.engine';
import type { LigarDocumentoResultado } from '@megadulces/contracts';
import {
  rankearCaos, ymd, type GastoCtx as CaosGastoCtx, type CaosCandidato as CaosCand, type PatronAprendido,
} from './caja-caos-match.engine';

/**
 * CG.13 — El libro de caja. La plataforma como FUENTE PRINCIPAL del efectivo (ADR-070).
 *
 * Sustituye la captura de `Doctos` del Access `Control`. Lo que este servicio garantiza y
 * aquel no podía:
 *
 *   · El folio sale de una secuencia ATÓMICA de Postgres dentro de la misma transacción del
 *     INSERT. El Access lo calculaba con `DMax("IdDocto")+1` en el cliente, sin bloqueo, con
 *     5 capturistas sobre el mismo `.mdb` → 34 folios repetidos MEDIDOS.
 *   · El par (cuenta, concepto) de Kepler se VALIDA contra el catálogo vivo del ODS antes de
 *     guardar, y se guarda también el NOMBRE como snapshot: si mañana Kepler renombra el
 *     concepto, el movimiento viejo conserva lo que decía cuando se capturó.
 *   · El arqueo cuadra o no se guarda: `sum(denominación × piezas) + morralla = monto`.
 *
 * ⚠️ `TenantKnexService.run()` es obligatorio — las tablas tienen RLS FORZADO y una query
 * fuera de ese scope devuelve 0 filas sin error.
 */

export interface ConceptQuery { sucursal?: string; search?: string; limit?: number }

export interface LedgerQuery {
  from?: string; to?: string; tipo?: string; sucursal?: string;
  cuenta?: string; search?: string; limit?: number; offset?: number;
  /**
   * `[CG.86]` El id de quien capturó, para «los míos». Lo resuelve el CONTROLADOR desde el token
   * de la petición, nunca llega de la query: si fuera un parámetro libre, «los míos» sería «los
   * de cualquiera que yo diga». `null` = sin filtrar (el libro completo).
   */
  solo_de?: string | null;
}

/**
 * `[CG.38]` Un renglón del arqueo.
 *
 * `denom_key` es la IDENTIDAD (llave del catálogo MXN compartido) y `flujo` dice de qué lado
 * del acto está: lo que entró o el cambio que se devolvió.
 *
 * ⚠️ Los dos son **opcionales a propósito** y tienen default. Durante la ventana en que la
 * migración ya está aplicada y el front todavía no manda llaves, el servicio tiene que seguir
 * guardando — si no, la columna `NOT NULL` tira **toda captura de efectivo**. Es la regla del
 * equipo: *base y código separados es cómo se rompe producción en silencio*; acá se cierra por
 * el lado del código, que es el que puede tolerar las dos formas.
 */
export interface DenominationInput {
  denominacion: number;
  piezas: number;
  denom_key?: string;
  flujo?: 'recibido' | 'devuelto';
}

/**
 * `[CG.38]` La llave de un renglón cuando el cliente mandó sólo el valor.
 *
 * ⛔ **Asume BILLETE**, y hay que decir por qué no es una adivinanza: el único valor ambiguo en
 * México es el `20` —existe el billete y la moneda—, y hasta `[CG.38]` la pantalla ofrecía
 * **únicamente billetes**. O sea que un cliente que manda sólo el valor es, por construcción,
 * un cliente viejo, y lo que contó fue un billete.
 *
 * ⚠️ El que manda monedas tiene que mandar la llave. Si no la manda y el valor es ambiguo, esto
 * elige el billete — por eso la pantalla nueva manda `denom_key` siempre, y por eso esta función
 * es el puente de una ventana de despliegue, no la forma correcta de resolverlo.
 */
function llaveDeValor(valor: number): string {
  const v = Number(valor);
  // El catálogo compartido da la llave del billete como el valor a secas; 0.5 en vez de 0.50.
  return v === 0.5 ? '0.5' : String(v);
}

/**
 * `[CG.116]` El término del buscador leído **como importe**.
 *
 * El buscador de la bandeja pegaba contra seis columnas de TEXTO (beneficiario, entidad,
 * concepto, folio, origen_ref, doc_tipo) y contra ninguna de dinero. Pero el papel que la
 * persona tiene en la mano — el ticket, la ficha de depósito, el comprobante — lo que trae
 * grande es **el monto**, y era justo lo único con lo que no se podía buscar.
 *
 * ⚠️ **No se busca el importe con `ILIKE`.** Un `monto::text ILIKE '%500%'` devolvería
 * `$1,500.00`, `$25,003.00` y `$500,000.00` en la misma lista: el importe es una cantidad, no
 * una cadena, y tratarlo como cadena produce coincidencias que nadie pidió.
 *
 * **Las dos formas, y por qué son dos:**
 *
 *   `9781.50`  con decimales  -> exacto. La persona copió el importe completo.
 *   `9781`     sin decimales  -> el peso entero: `[9781, 9782)`, así encuentra `$9,781.50`.
 *                               Es como se lee un total redondeado, y exigir los centavos
 *                               haría que el caso más común no encuentre nada.
 *
 * Se limpia lo que una persona escribe al copiar dinero: el signo de pesos, los espacios
 * (incluido el duro que traen los PDF) y los separadores de miles.
 *
 * ⛔ Devuelve el número **como cadena** a propósito: se liga con `?::numeric` para que lo
 * redondee Postgres y no el `double` de JavaScript. `monto` en la vista es `numeric`, y
 * comparar dinero contra un flotante es la forma de que `0.1 + 0.2` decida un arqueo.
 *
 * ⚠️ `null` cuando el término no es un importe — ahí la búsqueda queda como estaba, sólo texto.
 * Un término de puros dígitos (`90`) SÍ es un importe candidato y además sigue pegando contra
 * folio: el buscador es universal, así que suma resultados, no los reemplaza.
 */
export function montoBuscado(search: string | null | undefined): { valor: string; entero: boolean } | null {
  const limpio = String(search ?? '').trim().replace(/[$\s\u00a0]/g, '').replace(/,/g, '');
  // Tope de 12 enteros: más que eso no es un importe de caja, es un folio largo.
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(limpio)) return null;
  return { valor: limpio, entero: !limpio.includes('.') };
}

/** El `OR` de importe que se le cuelga al buscador. Sin término numérico no agrega nada. */
/**
 * `[CG.116.1]` Las formas que devuelven las consultas de la bandeja. Se DECLARAN en vez de
 * dejarlas en `any`: lo que vuelve de knex no tiene forma, y abajo se leen campo por campo.
 * `count()/sum()` de pg devuelven TEXTO, por eso el `string | number`.
 */
interface Agregado { n?: string | number | null; monto?: string | number | null }
interface GrupoPendiente { doc_tipo?: string | null; tipo?: string | null; n?: string | number | null; monto?: string | number | null }

function agregaMonto(b: Knex.QueryBuilder, columna: string, m: { valor: string; entero: boolean } | null): void {
  if (!m) return;
  if (m.entero) {
    // Rango semiabierto en vez de `trunc(monto)`: así el filtro sigue pudiendo usar un índice.
    b.orWhereRaw(`${columna} >= ?::numeric AND ${columna} < ?::numeric + 1`, [m.valor, m.valor]);
  } else {
    b.orWhereRaw(`${columna} = ?::numeric`, [m.valor]);
  }
}

export interface CreateMovementInput {
  tipo: 'ingreso' | 'gasto' | 'deposito';
  fecha: string;
  hora?: string;
  sucursal: string;
  centro_costo?: string;
  kepler_cuenta: string;
  kepler_concepto: string;
  /**
   * `[CGS.8]` Por qué este movimiento entra SIN cuenta ni concepto. Con texto (5+ caracteres), el
   * par se guarda vacío y el movimiento queda en la cola de «sin clasificar»; sin él, el par se
   * valida como siempre. ⛔ No es un campo opcional más: es la única forma de que el hueco quede
   * contable y buscable en vez de desaparecer.
   */
  sin_clasificar_motivo?: string;
  glosa: string;
  beneficiario?: string;
  beneficiario_rfc?: string;
  monto: number;
  /**
   * CG.21 — Lo que la persona CONTÓ, cuando difiere del documento del ERP.
   *
   * ⭐ Campo propio y explícito a propósito. Si se dedujera de que `monto` no coincide con el
   * documento, "conté distinto" y "el front mandó mal el importe" serían el mismo síntoma — y sólo
   * uno de los dos se arregla en el código. Cuando viene, MANDA sobre el importe de Kepler y la
   * diferencia se levanta como hallazgo; nunca se rechaza el efectivo.
   */
  monto_contado?: number;
  /**
   * ⭐⭐ `[CG.124]` **Por qué este movimiento NO se pudo conciliar.** Obligatorio (≥12
   * caracteres) cuando no hay `origen_ref`; y **no sirve** cuando el enlace se perdió — ahí lo
   * que hace falta es volver a elegir el documento, no escribir una razón encima.
   *
   * El caso legítimo medido: las rutas 501/502/503 de Canindo, cuyo cobro no existe en Kepler.
   */
  sin_documento_motivo?: string | null;
  /**
   * `[CG.67]` La firma de conformidad: el PNG como data URI y quién firmó.
   *
   * ⛔ **No hay `firma_estado` acá a propósito.** El estado lo calcula el servidor
   * (`revisarFirma`, ADR-076): si el cliente lo pudiera mandar, podría declarar `firmado` sin
   * imagen — o sea firmar por otro, y que un reporte de cumplimiento lo cuente como cumplido.
   */
  firma_png?: string;
  firma_nombre?: string;
  /**
   * ⭐⭐ `[CG.202]` **La firma del TELÉFONO viaja por su id, no como imagen.** El servidor toma el
   * PNG de `finance.cash_signature_requests` (con candado), exige que esté firmada, que sea del
   * mismo tipo y del MISMO monto que se guarda, y la marca usada en la misma transacción. Así la PC
   * no puede presentar como «firmada en el teléfono» una imagen que no salió de un pedido firmado,
   * y una firma no se usa dos veces. Si viene, `firma_png` se ignora.
   */
  firma_solicitud_id?: string;
  /**
   * CS.3.13 — La parte del movimiento que quedó A CRÉDITO (no llegó en efectivo): queda como saldo
   * del cliente. `efectivo esperado = documento − venta_credito`. El `monto` sigue siendo el efectivo.
   */
  venta_credito?: number;
  /**
   * `[CGS.60]` Los cheques y papeles con que se hizo el movimiento: un cobro que ENTRA en cheque o en
   * papel (crédito), un pago que SALE con cheques de la caja. Cuentan como la venta a crédito: la
   * parte del monto que no es efectivo.
   */
  documentos?: DocumentosDeMovimientoInput | null;
  morralla?: number;
  denominaciones?: DenominationInput[];
  /**
   * CS.3.4 — Retiros del cajero (CAOS) que financiaron esta captura. Se escriben en
   * `finance.caos_cash_links`: consumen el movimiento (no se cuenta dos veces) y alimentan el
   * aprendizaje del detector.
   */
  caos_links?: Array<{
    device: string; external_id: number; monto: number; senales?: Record<string, unknown>;
    /**
     * `[CGA-A.55]` Qué billetes se tomaron de ESE retiro y qué cambio regresó, `{denom_key: piezas}`.
     * Si vienen, la base exige que sumen `monto` y que el retiro los tuviera (ADR-101).
     */
    billetes?: Record<string, number> | null;
    cambio?: Record<string, number> | null;
  }>;
  origen_tipo?: string;
  origen_ref?: string;
  origen_uuid?: string;
  /**
   * ⭐⭐ `[CGA-A.10]` **El documento que esta captura DECLARA estar pagando, por LLAVE.**
   * Misma forma que `origen_ref` del lado de Kepler: `sucursal|doc_tipo|folio|clave_banco`.
   *
   * Sólo tiene sentido cuando el movimiento NO nace del documento (típicamente `origen_tipo =
   * 'caos'`, cuyo `origen_ref` es `device|external_id`). Antes esa declaración vivía en la
   * **prosa de la glosa**, y comparar prosa escondió **157 movimientos · $1,325,687.43**
   * porque el folio de camioneta es consecutivo **por unidad**: `GOTCHAS` §86.
   *
   * ⚠️ Mientras la pantalla no lo mande (`[CGA-A.10b]`), llega `undefined` y el descuento cae
   * en la rama vieja del `LIKE`. Eso es lo que mantiene vivo el hueco de **16 movimientos ·
   * $211,548.14** — lo cuenta `npm run check:cobro-escondido`.
   */
  declared_doc_ref?: string;
  /**
   * `[CGA-A.56]` De dónde salió el efectivo de un EGRESO: `cajon`, o `caos` con sus `caos_links`.
   * Con retiros enlazados se toma `caos` aunque no venga. Obligatorio desde `CAJA_EGRESO_ORIGEN_DESDE`.
   */
  origen_efectivo?: 'caos' | 'cajon' | null;
  autofill?: Record<string, unknown>;
  client_uuid?: string;
  legacy_cuenta_access?: string;
}

/** Tolerancia del cuadre del arqueo: un centavo, por el redondeo de numeric. */
const ARQUEO_EPSILON = 0.005;

/**
 * Los `origen_tipo` que anclan a un documento de Kepler y por lo tanto **toman de ahí el importe**.
 *
 * ⚠️ Los dos ya los admite `cash_ledger_origen_chk` (`20260918150000:134`), así que el egreso entra
 * sin cirugía de constraint. Los otros valores del CHECK (`cfdi`, `recepcion`, `banco`, `manual`)
 * NO anclan: se guardan como vienen porque no hay vista que los resuelva todavía, y tratarlos como
 * anclados los haría fallar con "no existe en Kepler" sobre un documento que sí existe.
 */
const ORIGEN_ANCLADO = ['cobro', 'pago_proveedor'];

/** La clase de hallazgo que le toca a cada signo. Ver `ClaseDescuadre`. */
const CLASE_DESCUADRE: Record<string, ClaseDescuadre> = { ingreso: 'caja_entrega', gasto: 'caja_egreso' };

/**
 * ⭐⭐ `[CGA-A.17u]` **LOS UMBRALES YA NO VIVEN ACÁ.** Estaban en estas tres constantes y, a la
 * vez, escritos de nuevo en SQL dentro de la matvista `mv_caja_autofill_entidad` — dos sesiones
 * el mismo día, el mismo código de ticket, dos respuestas a la misma pregunta.
 *
 * La regla entera (soporte ≥ 5 · dominancia ≥ 80 % · ≥ 3 entidades distintas · sin cuentas de
 * CAJA/BANCO · sólo capturas de personas · sin empate) vive en **un solo lugar**:
 * `analytics.v_caja_concepto_por_cuenta`, creada por la migración `20261019154654`, que es
 * donde está cada guarda con su medición al lado.
 *
 * ⛔ Dejar acá un umbral muerto sería peor que no tenerlo: el próximo que quiera aflojar la regla
 * lo cambiaría aquí, vería que no pasa nada, y terminaría cambiándola en el otro lado también.
 */


/** La cuenta de servicio del autollenado (`20261016105305`). Sus filas NO cuentan como historia. */
const SVC_AUTOLLENADO_ID = '00000000-0000-0000-0000-0000000ca11e';

/**
 * ⭐ `[CG.145]` Cuántos gastos por pagar caben en la cola. **No es el `limit` de la página de
 * movimientos**: aquélla pagina un historial, ésta es la lista de lo que se debe, ordenada por
 * antigüedad — y una cola así, topada corta, esconde **lo más nuevo**, que es justo lo que alguien
 * acaba de autorizar.
 *
 * 500 porque el universo medido el 2026-12-01 (60 días, las nueve plazas) es **384**: cabe entero y
 * deja aire. Si algún día se topa, la pantalla lo declara con `pagables_cola.total` en vez de
 * hacerse pasar por completa.
 */
const COLA_GASTOS_MAX = 500;

/**
 * ⭐⭐ `[CG.149]` **Desde cuándo un gasto de la Suite salta al frente de la cola.**
 *
 * Edgar, 2026-12-05: *«sólo de el 1ro de dic para acá»*.
 *
 * ── Por qué hay una fecha y no «todos» ──────────────────────────────────────────────────────
 * Nuestro escritor de gastos a Kepler vive desde el **2026-11-19**, pero su arranque fue un goteo
 * de pruebas: medido el 2026-12-05, los primeros once días dejaron **17 documentos** (1, 2, 3, 1,
 * 2, 1, 7 por día) contra **151 del 1-dic en adelante** (18, 14, 31, 75, 13). El flujo real
 * empieza en diciembre; lo de noviembre es ensayo, y ponerlo al frente de la cola de pago sería
 * darle prioridad a documentos de prueba sobre deuda verdadera.
 *
 * ⛔ **Se compara contra `kepler_expense_at` —cuándo lo escribimos NOSOTROS— y no contra la fecha
 * del gasto ni la del documento en Kepler.** La pregunta que contesta la marca es «¿esto nació en
 * la Suite, en el flujo nuevo?», y eso lo fija el acto de escribirlo, no cuándo se gastó el
 * dinero: un comprobante retroactivo que capturamos ayer es nuestro igual.
 *
 * ⚠️ Es una fecha de corte, no una ventana móvil: no caduca sola. El día que noviembre deje de
 * importar —o que haya que mover el corte— se cambia acá, con su medición al lado.
 */
const COLA_SUITE_DESDE = '2026-12-01';

/**
 * `[CG.145]` Un renglón de la cola, tal como lo devuelve la consulta. Es el borde entre Postgres y
 * el código, así que se declara: ⛔ `numeric` llega como **string** por el driver (de ahí
 * `Number()` al armar el monto) y `date` llega como `Date`, no como texto.
 */
interface FilaGastoPorPagar {
  sucursal: string;
  folio: string;
  acreedor: string | null;
  saldo: string | number;
  fecha: Date | string | null;
  beneficiario: string | null;
  concepto: string | null;
  solicitud: string | null;
  /** `[CG.149]` `true` si el `XA1001` lo escribió NUESTRO escritor (`kepler_expense_folio`). */
  de_la_suite?: boolean;
}

/**
 * `[CG.147]` Una fila de `gastosEfectivoFueraDelLibro()`. ⛔ `numeric` llega como **string** por el
 * driver y `date` como `Date`: por eso `importe` admite los dos y se normaliza con `Number()`.
 */
interface FilaGastoEfectivo {
  sucursal: string;
  solicitud: string | null;
  folio: string | null;
  importe: string | number;
  fecha_gasto: Date | string | null;
  proveedor: string | null;
  departamento: string | null;
  beneficiario: string | null;
  concepto: string | null;
  estado: 'sin_solicitud' | 'sin_documento' | 'cancelado' | 'en_el_libro' | 'en_el_libro_por_su_pago' | 'sin_cargo' | 'por_pagar' | 'pagado_en_kepler';
}

/** `[CGA-A.18]` Una fila de `finance.caja_autofill_declarada`: lo que la empresa DECIDIÓ. */
/** `[CGA-A.19]` Lo que la cobertura lee de cada fila ya resuelta por `resolverCuentas()`. */
interface FilaConCuenta {
  tipo: string;
  doc_tipo: string;
  fecha_valor: string | Date;
  entidad_code: string | null;
  beneficiario: string | null;
  monto: number | string;
  kepler_cuenta: string | null;
  kepler_concepto: string | null;
  cuenta_fuente?: string | null;
  motivo_texto?: string | null;
}

/** `[CGA-A.19]` La cobertura de cuentas de Kepler sobre el universo de la cola. Los tres estados suman `universo`. */
export interface CoberturaCuentasKepler {
  desde: string;
  hasta: string;
  universo: number;
  truncado: boolean;
  tope: number;
  con_cuenta: { movimientos: number; monto: number };
  falta_concepto: { movimientos: number; monto: number };
  sin_cuenta: { movimientos: number; monto: number };
  por_fuente: Array<{ fuente: string; movimientos: number; monto: number }>;
  sin_cuenta_por_entidad: Array<{
    entidad_code: string | null; beneficiario: string | null; tipo: string; doc_tipos: string[];
    movimientos: number; monto: number; motivo_texto: string | null; mas_viejo: string;
  }>;
  datos_al: string | null;
  medido_ms: number;
}

type FilaCola = Record<string, unknown>;
type YaEnLibroDelMotor = NonNullable<ReturnType<ReturnType<typeof yaEnElLibro>['get']>>;

/** `[CGA-A.71]` Un renglón de la cola, como lo lee `yaEnElLibro`. */
function paraYaEnLibro(r: FilaCola): PendienteParaLibro {
  return {
    origen_ref: String(r.origen_ref), sucursal: String(r.sucursal), doc_tipo: String(r.doc_tipo), folio: String(r.folio),
    fecha: ymd(r.fecha_valor) ?? '', monto: Number(r.monto), tipo: String(r.tipo), ruta: r.ruta == null ? null : String(r.ruta),
  };
}

export interface EntidadDeclarada {
  entidad_code: string;
  kepler_cuenta: string;
  kepler_concepto: string;
  motivo: string;
  declarada_por_username: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

/**
 * `[LE.E11.0]` El descuadre que la captura armó y que se publica **después** de que la transacción
 * confirmó. Es un tipo con nombre y no un literal en la declaración porque TypeScript no sigue las
 * asignaciones hechas dentro de un callback: releerlo en una const de este tipo es lo que evita que
 * lo estreche a `never`. Por eso viaja dentro de un objeto: una variable suelta se estrecharía igual.
 */
/**
 * Lo que `empujarDescuadre` lee del documento. Son EXACTAMENTE los campos que usa, no la fila
 * entera de la bandeja: lo que el hallazgo necesita para nombrarse y para poder volver al
 * documento. Tipado y no `any` porque el boundary no admite un `any` nuevo (ADR-052).
 */
export interface DocumentoDelDescuadre {
  origen_ref: string;
  folio: string;
  doc_tipo?: string | null;
  sucursal?: string | null;
  clave_banco?: string | null;
  monto: number | string;
  beneficiario?: string | null;
  entidad_code?: string | null;
  fecha_valor?: string | Date | null;
  cobro_date?: string | Date | null;
}

type DescuadrePorPublicar = { pend: DocumentoDelDescuadre; d: Descuadre; clase: ClaseDescuadre } | null;

@Injectable()
export class CashLedgerService {
  // `[CG.67]` El servicio no tenía logger. Hace falta porque una firma que LLEGÓ y se descartó
  // —no era un PNG, o venía de más— no se puede tirar en silencio: «no firmó» y «firmó y lo
  // tiramos» se arreglan en lugares distintos, y sin registro los dos se ven igual.
  private readonly logger = new Logger(CashLedgerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    // CG.20 — `@Optional()` a propósito: si Maat está apagado, el descuadre no se registra pero el
    // efectivo SÍ. Un hallazgo que no se pudo guardar no puede impedir que el dinero entre al libro.
    @Optional() @Inject(FINANCE_FINDINGS_SINK_PORT) private readonly findingsSink?: FinanceFindingsSinkPort,
    // CG.23.2 — Igual de opcional, y por el mismo motivo: si el canal en vivo no está montado,
    // las demás pantallas se enteran en su repaso lento. Un aviso que no se pudo emitir no puede
    // impedir que el efectivo entre al libro.
    @Optional() private readonly caja?: CajaGateway,
  ) {}

  /**
   * Avisa a las pantallas abiertas que el libro cambió. Best-effort y sin firma: el aviso del
   * carril trae la del corte de Kepler, y ésta es la otra mitad —lo que se guardó acá—, que la
   * pantalla resuelve yendo a buscar. Nunca tira: envolver en try/catch a propósito, porque
   * este llamado ocurre DESPUÉS de que el dinero ya quedó registrado.
   */
  private avisarLibro(tenantId: string): void {
    try { this.caja?.emitChange(tenantId, { origen: 'libro', filas: null, max_folio: null, max_captura: null, datos_al: null }); }
    catch { /* el aviso es un extra; el movimiento ya está guardado */ }
  }

  /**
   * Catálogo de conceptos para el selector de la captura. Lee la vista derivada del ODS
   * (`analytics.v_kepler_conceptos`), que NO tiene RLS → filtro de tenant explícito.
   *
   * El concepto es POR SUCURSAL a propósito: hay pares (cuenta, concepto) con nombre distinto
   * entre plazas, así que buscar sin sucursal devolvería nombres que no son los de su plaza.
   */
  async conceptos(q: ConceptQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    return this.tk.run(async (trx) => {
      let qb = trx('analytics.v_kepler_conceptos')
        .where('tenant_id', tenantId)
        .select('sucursal', 'cuenta', 'concepto', 'concepto_nombre', 'cuenta_mayor');
      if (q.sucursal) qb = qb.where('sucursal', q.sucursal);
      if (q.search) {
        // `[BU.2.2]` Motor único: nombre de concepto, cuenta y concepto, palabra por palabra.
        applySmartSearch(qb, q.search, { columns: ['concepto_nombre', 'cuenta', 'concepto'] });
      }
      const rows = await qb.orderBy(['cuenta', 'concepto']).limit(limit);
      return { rows, limit };
    });
  }

  /**
   * Cobertura del catálogo y del mapa. Va a la pantalla SIEMPRE: sin esto, "0 conceptos"
   * (carril caído) es indistinguible de "no hay conceptos" (ADR-056).
   */
  async coverage() {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const catalogo = await trx('analytics.v_kepler_conceptos_coverage')
        .where('tenant_id', tenantId)
        .select('sucursal', 'filas_origen', 'usables', 'sin_subcuenta', 'sin_codigo', 'sin_nombre')
        .orderBy('sucursal');
      const mapa = await trx('finance.v_caja_concept_map_coverage').select('*');
      // CG.19 Capa 1 / CG.21 — qué proporción del movimiento descansa en un hecho de Kepler y cuánta
      // en un teclado. Va SIEMPRE, por el mismo motivo que las otras dos: sin este número, una caja
      // 100% capturada a mano se ve idéntica a una anclada al ERP (ADR-056).
      //
      // ⚠️ Ahora POR TIPO. La vista vieja (`v_caja_ingreso_cobertura`) filtraba `tipo='ingreso'` y
      // el egreso anclado le quedaba invisible — o sea, habría publicado "sin cobertura" justo
      // sobre la mitad que esta fase vino a anclar.
      const anclaje = await trx('finance.v_caja_cobertura')
        .orderBy([{ column: 'mes', order: 'desc' }, { column: 'sucursal', order: 'asc' }, { column: 'tipo', order: 'asc' }])
        .limit(72)
        .select('*');
      // `ingreso` se conserva con su forma exacta —incluido el nombre `ingresos` de la columna—
      // para no romper a la pantalla desplegada mientras el front migra. Renombrar la columna acá
      // habría dejado el KPI en blanco sin ningún error visible, que es peor que romperlo.
      const ingreso = anclaje
        .filter((r: any) => r.tipo === 'ingreso')
        .map((r: any) => ({ ...r, ingresos: r.movimientos }));

      /**
       * ⛔⛔ `[CG.141]` **Las fuentes del AUTOLLENADO, que este endpoint no declaraba.**
       *
       * Este método existe para que *«0 conceptos por carril caído no se vea igual que no hay
       * conceptos»*, y miraba el catálogo, el mapa HITL y el anclaje — **no las dos fuentes de
       * las que el autollenado propone la cuenta**. El instrumento que habría cazado el defecto
       * no vigilaba el lugar donde ocurrió.
       *
       * Y ocurrió: `analytics.mv_caja_autofill_entidad` llegó a producción **poblada y con cero
       * filas** (la migración que la creó no fijó `app.tenant_id`, y su fuente filtra por
       * `current_tenant_id()`: 0 filas sin tenant contra 13,302 con tenant). Con las dos fuentes
       * vacías, `porEntidad()` devuelve `sin_historia` para TODA entidad — o sea que el backend
       * culpa al dato de un defecto de construcción.
       *
       * ⭐ Por eso viaja la **frescura** y no sólo el conteo: un cero con latido de hace un mes y
       * un cero con latido de hace una hora son dos cosas distintas, y sólo una es un problema
       * del dato. `latido` en `null` significa que el carril **nunca** escribió — que es su
       * propio estado, no un cero (ADR-056).
       *
       * ⛔ `[CG.141.1]` **La frescura sale como `Freshness`, el tipo canónico de `libs/contracts`,
       * y NO como una forma propia.** La primera versión de este campo publicaba
       * `{ status: 'ok'|'error', as_of, filas, error }` — un primitivo nuevo para algo que el
       * repo ya resolvió en VP.2.1, y la sesión de frontend lo marcó con razón: con esa forma
       * `app-freshness-pill` necesitaba un adaptador a mano en la pantalla, que es exactamente
       * el "primitivo inventado" que ADR-056 manda evitar. Peor: un `ok`/`error` de dos valores
       * **no puede expresar el tercer estado** — un refresco que corrió hace 40 horas sale `ok`
       * y es `stale`, así que la forma propia pintaba verde justo el caso que importa.
       *
       * ⚠️ El umbral viene de `CAJA_AUTOFILL_FRESCURA_H`, no de un `3` escrito acá: el sensor del
       * tablero usa el MISMO, y dos números a mano para el mismo hecho se separan en silencio.
       */
      const [decl] = await trx('finance.caja_autofill_declarada')
        .where('tenant_id', tenantId).count({ n: '*' });
      const [deriv] = await trx('analytics.mv_caja_autofill_entidad')
        .where('tenant_id', tenantId).count({ n: '*' });
      // ⚠️ `[CG.143.3]` **`error` NO se trae a propósito.** No es que no se use: es que no debe
      // poder usarse. Un campo que llega al servicio es un campo que alguien agrega al objeto de
      // respuesta sin pensarlo, y éste lleva nombres de tabla, de rol y de schema a una pantalla
      // de captura. Su canal es `db-health`, que lo lee de la misma fila.
      const latido = await trx('analytics.cron_runs')
        .where({ tenant_id: tenantId, job_key: 'caja_autofill_entidad' })
        .first('status', 'last_finish', 'rows_affected');

      /**
       * El eslabón de la corrida + —sólo si falló— uno que NOMBRA el tramo. La píldora busca en
       * `inputs[].label` qué acusar: un "hay rezago" sin nombre no es accionable.
       *
       * ⛔ `[CG.143.3]` **El `label` es una frase para humanos, NUNCA el texto crudo del error.**
       * La primera versión metía ahí `String(latido.error).slice(-180)`, y la sesión de frontend
       * lo marcó con razón: las tres pantallas del repo que pintan `inputs[]`
       * (`finanzas-cartera`, `comercial-sell-out`, `tienda-etiquetas`) filtran los que no están
       * `fresh` y **imprimen su `label` tal cual**. O sea que un cajero habría terminado leyendo
       * un error de Postgres con nombres de tabla, de rol y de schema. No es sólo feo: es
       * superficie que no tiene por qué ver quien captura efectivo.
       *
       * ⭐ Y el texto crudo **no se manda por otro campo**: ya tiene su canal, y uno solo. Vive en
       * `analytics.cron_runs.error` y `db-health` lo publica a quien puede accionarlo. Mandarlo
       * también acá sería duplicar un canal para un consumidor que no debe pintarlo — y la
       * duplicación es justo lo que hace que dos lados digan cosas distintas del mismo hecho.
       *
       * ⚠️ Ese canal sirve porque este carril recorta su error **por el final** (`slice(-400)`):
       * los 80 caracteres que `db-health` muestra son la causa, no el principio del SQL.
       */
      const inputs = latido
        ? [
          evalInput('caja_autofill_entidad', 'Autollenado por entidad',
            latido.last_finish, CAJA_AUTOFILL_FRESCURA_H),
          ...(latido.status === 'error'
            ? [evalInput('caja_autofill_error',
              'El refresco del autollenado falló; lo revisa Sistemas',
              null, CAJA_AUTOFILL_FRESCURA_H)]
            : []),
        ]
        : [];

      const autofill = {
        declarada: Number(decl?.n ?? 0),
        derivada: Number(deriv?.n ?? 0),
        /** `null` = el carril NUNCA corrió. No es lo mismo que corrió y está viejo. */
        latido: latido ? composeFreshness(inputs) : null,
      };

      return { catalogo, mapa, anclaje, ingreso, autofill };
    });
  }

  /** Resuelve el par contra el catálogo vivo. Devuelve los nombres para el snapshot. */
  private async resolveConcept(trx: any, tenantId: string, sucursal: string, cuenta: string, concepto: string) {
    /**
     * ⛔⛔ `[CG.193]` **EL RESOLVEDOR Y EL ESCRITOR TENÍAN DOS REGLAS PARA LA MISMA PREGUNTA, Y LA
     * BANDEJA OFRECÍA FILAS QUE NO SE PODÍAN GUARDAR.**
     *
     * Lo destapó el canario del autollenado el 2026-10-16: la primera corrida escribió **0 filas**
     * y latió `error` con *«El par cuenta/concepto 201/201 no existe en el catálogo de Kepler para
     * la sucursal 01»*. Medido sobre la cola en alcance: de **120** que `resolverCuentas()` daba
     * por confirmables, `create()` sólo aceptaba **20**.
     *
     *     ⛔ rechazadas por concepto de otra plaza ... 97  $322,773.25   (todas el par 201/201)
     *        · sucursal 08 ×43 · 06 ×30 · 07 ×22 · 01 ×2
     *     ⛔ rechazadas por sucursal compuesta ......  3  $ 32,083.89
     *
     * ⚠️ **Y esto NO lo trajo el autollenado: lo hizo visible.** El mismo rechazo le pasaba a una
     * persona que apretara «confirmar» en la bandeja — con 97 de 120 filas ofrecidas como listas y
     * un 400 al tocarlas. Es parte de por qué el módulo lleva 89 capturados contra un rezago que no
     * baja.
     *
     * ── Las dos causas, y por qué la respuesta es la MISMA ──────────────────────────────────────
     *  1. **El catálogo viene recortado en 01, 06, 07 y 08** (`[CS.3.11]`, medido: 126-128 cuentas
     *     contra 158-168). `conceptosDeCuenta()` ya resuelve eso prestando el concepto de otras
     *     plazas **sólo cuando el código es UNÁNIME** en todas donde la cuenta existe, y lo declara
     *     con `de_otra_sucursal`. El escritor no conocía esa regla y exigía la tupla exacta.
     *  2. **La sucursal llega COMPUESTA** (`01-001`…): el catálogo no tiene compuestas (`[CG.189]`),
     *     así que la tupla exacta no puede existir **nunca** para esas filas.
     *
     * ⭐ **No se afloja el candado: se le enseña al escritor la regla que el resolvedor ya usaba.**
     * Tener dos verdades sobre «¿este par es válido?» es el defecto que `[CG.27-B.0]` ya pagó entre
     * la bandeja y el autofill. Lo que NO cambia: si el código no es unánime entre plazas, esto
     * sigue tirando — `[CS.3.11]` midió que **69 cuentas tienen de 2 a 6 códigos distintos** y
     * copiar a ciegas las habría clasificado mal.
     */
    const sucursalCat = this.sucursalBase(sucursal);
    let row = await trx('analytics.v_kepler_conceptos')
      .where({ tenant_id: tenantId, sucursal: sucursalCat, cuenta, concepto })
      .first('cuenta', 'concepto', 'concepto_nombre', 'cuenta_mayor');

    if (!row) {
      /**
       * Respaldo, con la MISMA regla de `conceptosDeCuenta()`: se acepta el par sólo si esta plaza
       * **no tiene la cuenta** (su catálogo viene recortado) y el código es **unánime** en todas
       * las plazas donde sí existe. Si la plaza SÍ tiene la cuenta con otro concepto, eso no es un
       * catálogo incompleto: es un par equivocado, y sigue siendo un error.
       */
      const tieneLaCuenta = await trx('analytics.v_kepler_conceptos')
        .where({ tenant_id: tenantId, sucursal: sucursalCat, cuenta })
        .first('cuenta');
      if (!tieneLaCuenta) {
        const otras = await trx('analytics.v_kepler_conceptos')
          .where({ tenant_id: tenantId, cuenta })
          .groupBy('cuenta')
          .select('cuenta')
          .count({ codigos: trx.raw('DISTINCT concepto') })
          .select(trx.raw('min(concepto) AS concepto'), trx.raw('min(concepto_nombre) AS concepto_nombre'))
          .first();
        if (otras && Number(otras.codigos) === 1 && String(otras.concepto) === String(concepto)) {
          row = { cuenta, concepto, concepto_nombre: otras.concepto_nombre, cuenta_mayor: null };
          this.logger.warn(
            `[CG.193] par ${cuenta}/${concepto} aceptado para la sucursal ${sucursalCat} desde el `
            + 'catálogo de otras plazas (unánime): el catálogo de esta plaza viene recortado.',
          );
        }
      }
    }

    if (!row) {
      throw new BadRequestException(
        `El par cuenta/concepto ${cuenta}/${concepto} no existe en el catálogo de Kepler para la sucursal ${sucursalCat}. `
        + 'No se guarda un movimiento con una cuenta que la contabilidad no reconoce.',
      );
    }
    const acc = await trx('finance.kepler_accounts')
      .where({ tenant_id: tenantId, cuenta })
      .first('cuenta_nombre');
    return { concepto_nombre: row.concepto_nombre as string, cuenta_nombre: (acc?.cuenta_nombre ?? null) as string | null };
  }

  /** Consecutivo atómico por (tenant, año, tipo). Corre DENTRO de la trx del INSERT. */
  private async nextFolio(trx: any, tenantId: string, tipo: string, year: number): Promise<string> {
    const r = await trx.raw(
      `INSERT INTO finance.cash_ledger_sequences (tenant_id, year, tipo, current_value)
       VALUES (?, ?, ?, 1)
       ON CONFLICT (tenant_id, year, tipo) DO UPDATE
         SET current_value = finance.cash_ledger_sequences.current_value + 1, updated_at = now()
       RETURNING current_value`,
      [tenantId, year, tipo],
    );
    return buildFolio(tipo, year, r.rows[0].current_value);
  }

  /**
   * El arqueo cuadra o no se guarda. Que no cuadre es un error del capturista, no un aviso.
   *
   * CS.3.13 — El monto se explica por EFECTIVO (denominaciones + morralla) + VENTA A CRÉDITO: la parte
   * a crédito no llegó en efectivo pero es parte del total. `efectivo + venta_credito = monto`. Si no
   * hay ni efectivo ni crédito, no hay nada que validar (el CHECK `monto > 0` lo frena por otro lado).
   */
  /**
   * ⭐ `[CG.48]` La REGLA vive en `caja-lote.engine` (`evaluarArqueo`), pura y probada. Acá sólo
   * queda traducir el veredicto a un error HTTP.
   *
   * Vivía entera acá, como método privado, y por eso **no tenía una sola prueba que la rompiera**:
   * probarla exigía un doble de Knex, y un doble de Knex no ejecuta SQL. Al subirla al motor se
   * puede mutar y ver el rojo — que es la única forma de saber que un candado está puesto.
   */
  private assertArqueo(monto: number, morralla: number, dens: DenominationInput[], ventaCredito = 0, hayConteo = false,
    egreso: Parameters<typeof evaluarArqueoDeEgreso>[5] = {}) {
    const v = evaluarArqueoDeEgreso(monto, morralla, dens, Number(ventaCredito) || 0, hayConteo, egreso, ARQUEO_EPSILON);
    if (v.ok) return;
    if (v.motivo === 'conteo_sin_desglose') {
      throw new BadRequestException(
        'Contaste un importe distinto del documento: el desglose por denominación es obligatorio. '
        + 'Un conteo sin desglose no se puede reconstruir después.',
      );
    }
    throw new BadRequestException(
      `El desglose (efectivo + crédito) no cuadra con el monto: ${v.suma.toFixed(2)} contra `
      + `${Number(monto).toFixed(2)} (diferencia ${Math.abs(v.diferencia).toFixed(2)}).`
      // `[CGA-A.56.2]` Una pestaña abierta antes del cambio cuenta sólo «lo del cajón»: decirle por qué.
      + (v.cubierto > 0 ? ' El retiro de CAOS ya no se descuenta: cuenta todo lo que se entregó y recarga la pantalla.' : '')
      // `[LE.6.33]` Un cobro depositado: lo que cubre el depósito no se cuenta; lo demás sí.
      + (v.depositado > 0 ? ` El depósito de CAOS cubre ${v.depositado.toFixed(2)}: cuenta en la reja sólo lo que se quedó en el cajón.` : ''),
    );
  }

  /**
   * CG.19 Capa 1 — **El valor se TOMA de Kepler.**
   *
   * Cuando el movimiento viene anclado a un documento del ERP, el monto **no se acepta del
   * cliente**: se lee de `finance.v_caja_movimientos_pendientes` (vista viva sobre
   * `analytics.mv_caja_movimientos`, o sea los movimientos de Kepler con `tipo_cuenta='caja'`).
   *
   * ⚠️ [CG.40] Acá decía `finance.v_caja_ingresos_pendientes`, y era **falso desde `CG.21`**: esa
   * vista cubría sólo los INGRESOS (cobros `UA0501`) y fue reemplazada por la de movimientos
   * cuando la fase pasó a anclar también el egreso. La vista vieja sigue existiendo en la base,
   * **sin un solo consumidor**, y además trae `sucursal = '00'` cableado — correcto mientras el
   * `00` concentraba, falso desde el corte del 1-oct-2026 (Fase PO). Quien se guiara por este
   * comentario la habría tomado por viva y se habría llevado los dos defectos juntos.
   *
   * Si el capturista manda otra cifra, se ignora — y si difiere, se dice, porque un front que
   * manda un monto distinto del documento es un bug que hay que ver, no un dato que hay que
   * aceptar.
   *
   * ⚠️ La vista ya excluye lo aplicado, así que "no encontrado" tiene DOS causas muy distintas y
   * se separan a propósito: un cobro que no existe es un error de integración; uno ya aplicado es
   * una persona repitiendo trabajo, y merece otro mensaje.
   *
   * ⚠️ No hay `FOR UPDATE` posible sobre una vista del ODS. La carrera la corta el índice único
   * `ux_cash_ledger_origen_vivo` (23505), que se traduce abajo. El candado es el índice; esto es
   * para que el usuario vea una frase en vez de un error de Postgres.
   */
  private async resolveMovimiento(trx: any, tenantId: string, origenRef: string) {
    /**
     * ⛔ `[CGP-VEC.2]` **La bandeja puede no estar, y eso no es un error del movimiento.**
     *
     * Esta consulta daba **500** cuando `finance.v_caja_movimientos_pendientes` no existe —
     * `relation ... does not exist`—, y con eso se caía la captura entera. En prod la vista está,
     * así que no mordía; lo destapó la primera prueba que ejerce `create()` por HTTP contra una
     * base que sólo tiene el corte (`[CGP-VEC.2]`).
     *
     * ⭐ Y el arreglo no es sólo para las pruebas: un cobro **sin documento en Kepler** —las rutas
     * vecinales de Michoacán no lo tienen— pasa por acá y lo correcto es que `doc` quede en `null`
     * y `create()` conserve el monto del formulario, que es lo que ya hace diez líneas abajo.
     *
     * Es el mismo patrón que `[CGP-L.6]` dejó en el módulo: preguntar con `to_regclass` antes, en
     * vez de dejar que el error reviente la transacción.
     */
    const hayBandeja = (await trx.raw(
      `SELECT to_regclass('finance.v_caja_movimientos_pendientes') AS t`)).rows?.[0]?.t;
    const row = hayBandeja ? await trx('finance.v_caja_movimientos_pendientes')
      .where({ tenant_id: tenantId, origen_ref: origenRef })
      .first('origen_ref', 'folio', 'doc_tipo', 'sucursal', 'clave_banco', 'caja_nombre', 'fecha_valor',
        'tipo', 'origen_tipo', 'entidad_code', 'beneficiario', 'concepto', 'monto',
        // `[CGA-A.59]` La ruta del cobro de camión ('ruta_501'), para guardarla en el libro.
        'ruta') : null;
    if (row) {
      // `[PGP.266]` R2 — La cola ya no lo ofrece, pero una pantalla abierta desde antes sí: su dinero ya está en el libro.
      const ligado = (await pagosDeDocumentos(trx, [origenRef])).find((p) => p.estado === 'ligado');
      if (ligado) {
        throw new ConflictException(
          `Ese pago ya está en la caja como ${ligado.libro_folio}: Kepler dice que paga ese mismo documento. `
          + 'Capturarlo otra vez metería el dinero dos veces. Si el egreso anterior está mal, cancélalo y vuelve a registrarlo.');
      }
      return row;
    }

    // ⚠️ Se busca por `origen_ref` SOLO, sin `origen_tipo`: la llave ya lleva el `doc_tipo`, así que
    // es única de por sí, y preguntar además por el tipo haría que un egreso aplicado se reportara
    // como "no existe en Kepler" — el mensaje equivocado, que manda a la persona a buscar un
    // problema de integración donde sólo hay trabajo repetido.
    const aplicado = await trx('finance.cash_ledger')
      .where({ tenant_id: tenantId, origen_ref: origenRef })
      .whereNotNull('origen_tipo')
      .whereNull('deleted_at').whereNot('estado', 'cancelado')
      .first('folio', 'fecha', 'created_by_username');
    if (aplicado) {
      throw new BadRequestException(
        `Ese documento de Kepler ya se registró en la caja con el folio ${aplicado.folio}`
        + `${aplicado.created_by_username ? ` (lo capturó ${aplicado.created_by_username})` : ''}. `
        + 'Un mismo documento no puede entrar dos veces: si el anterior está mal, cancélalo y vuelve a registrarlo.',
      );
    }
    throw new BadRequestException(
      `El documento ${origenRef} no está entre los movimientos de caja de Kepler. `
      + 'No se registra efectivo contra un documento que el ERP no tiene.',
    );
  }

  /**
   * Las reglas vivas de clasificación (`finance.caja_classify_rules`), en orden de prioridad.
   *
   * ⭐ Se traen como DATOS y el patrón se evalúa **en JS** (`cuentaPorRegla`), nunca con `~` en
   * SQL: `knex.raw` se come los `?` y un cuantificador dentro de un regex ya costó una columna
   * entera en `20260819220000`. Acá el patrón jamás toca el SQL.
   */
  private async reglasDeGasto(trx: any, tenantId: string): Promise<ReglaGasto[]> {
    return trx('finance.caja_classify_rules')
      .where({ tenant_id: tenantId, active: true })
      .whereNull('suppressed_at')
      .orderBy([{ column: 'priority', order: 'asc' }, { column: 'id', order: 'asc' }])
      .select('id', 'priority', 'match_tipo', 'match_glosa', 'match_beneficiario',
        'kepler_cuenta', 'kepler_concepto');
  }

  /**
   * CG.22.6 — **Declara a qué cuenta va un beneficiario, de la mano de quien captura.**
   *
   * ⭐ Por qué acá y no en una pantalla de administración: medido el 2026-09-22, `caja_classify_rules`
   * tiene **0 filas en prod** y `route_customer_map` tampoco tiene ninguna ruta firmada — pero el
   * problema no era que nadie las hubiera cargado: **NO EXISTÍA NINGUNA PANTALLA para cargarlas**.
   * Las tablas estaban, el motor las leía, y no había por dónde entrar un solo renglón. Por eso la
   * bandeja publicaba «0 de 8 se confirman» y no había forma de mejorar ese número.
   *
   * La propia migración que creó la tabla ya lo había anticipado: *"Las reglas nacen de CG.17
   * midiendo contra los 12,253 movimientos ya capturados, **o de la mano de quien captura**"*.
   * Esto es esa segunda vía: la persona está mirando el movimiento, con el beneficiario delante,
   * y acaba de elegir la cuenta para ESE documento. Preguntarle si vale de ahora en adelante es
   * el momento con más contexto que va a haber.
   *
   * ⛔ El patrón se ANCLA y se ESCAPA. `aplicaPatron` corre `new RegExp(patron,'i').test(texto)`:
   * sin anclar, un beneficiario corto como "CAJA" clasificaría media bandeja; sin escapar, un
   * nombre con paréntesis o `+` sería un regex distinto del que la persona creyó declarar — o uno
   * inválido, que `aplicaPatron` descarta en silencio.
   */
  async declararCuentaDeBeneficiario(
    input: { beneficiario?: string; kepler_cuenta?: string; kepler_concepto?: string; sucursal?: string; nota?: string },
    user: { id?: string; username?: string },
  ) {
    const tenantId = this.tenantCtx.requireTenantId();
    const beneficiario = String(input.beneficiario ?? '').trim();
    const cuenta = String(input.kepler_cuenta ?? '').trim();
    const concepto = String(input.kepler_concepto ?? '').trim();
    if (!beneficiario) throw new BadRequestException('Sin beneficiario no hay a quién declararle una cuenta.');
    if (!cuenta || !concepto) throw new BadRequestException('El par cuenta/concepto va COMPLETO: media cuenta no contabiliza nada.');

    return this.tk.run(async (trx) => {
      // El par tiene que existir en el catálogo VIVO, igual que al registrar un movimiento: una
      // regla que apunta a una cuenta inexistente clasificaría hacia la nada, y en lote.
      await this.resolveConcept(trx, tenantId, String(input.sucursal ?? SUCURSAL_CAJA_GENERAL), cuenta, concepto);

      const patron = `^${beneficiario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;

      /**
       * ⛔⛔ `[CG.88]` **LA CASILLA PROMETÍA ALGO QUE NO SIEMPRE SE PUEDE CUMPLIR.**
       *
       * Edgar: *"cuando agrega el checkbox de que se guarde para siempre con ese concepto no
       * sirve"*. Y tenía razón, pero el defecto no era que no guardara: **guardaba, y clasificaba
       * mal**.
       *
       * Medido en prod el 2026-10-12. `Maria del Carmen Rdriguez Vera (003)` tiene TRES capturas
       * vivas con TRES cuentas distintas:
       *
       *     CI-2026-00001  ingreso  $16,725.00  →  607-002 / 089
       *     CG-2026-00005  gasto    $ 2,000.00  →  999 / 999
       *     CG-2026-00006  gasto    $ 6,303.00  →  201 / 201   ← acá se marcó la casilla
       *
       * No es una proveedora: es una **persona de ruta**. Entrega dinero y recibe dinero, y cada
       * cosa va a su cuenta. Una regla `beneficiario → una cuenta` **no puede ser cierta para
       * ella**, y la que se creó iba a proponer `201/201` a todos sus gastos siguientes — incluido
       * el próximo que debiera ser `999`.
       *
       * ⭐ El diseño YA lo sabía y está escrito en `resolverCuentas`: *"Sólo se declara regla donde
       * el beneficiario DETERMINA la cuenta; los multi-cuenta se quedan en manual a propósito"*.
       * Lo que faltaba era que alguien lo COMPROBARA — la UI ofrecía la casilla con sólo tener
       * gasto + beneficiario + par completo.
       *
       * ⚠️ El freno va en el SERVIDOR y no sólo en la pantalla: la pantalla es un cliente entre
       * varios, y una regla mal declarada no se nota hasta que ya clasificó mal un mes de gastos.
       *
       * ⚠️ Mira el LIBRO (lo que de verdad se contabilizó), no el historial de gastos del ERP: lo
       * que importa es si NOSOTROS ya mandamos a ese beneficiario a otra cuenta. Y cuenta los
       * ingresos también, aunque la regla sólo aplique a egresos — que el mismo nombre aparezca
       * con cuenta de ingreso es justo la señal de que no es un proveedor.
       */
      const otras = await trx('finance.cash_ledger')
        .where({ tenant_id: tenantId, beneficiario })
        .whereNull('deleted_at')
        .whereNot('estado', 'cancelado')
        .whereNotNull('kepler_cuenta')
        .where((b: any) => b.whereNot('kepler_cuenta', cuenta).orWhereNot('kepler_concepto', concepto))
        .distinct('kepler_cuenta', 'kepler_concepto', 'tipo');
      if (otras.length) {
        const lista = otras
          .map((o: any) => `${o.kepler_cuenta}/${o.kepler_concepto} (${o.tipo})`)
          .join(', ');
        throw new BadRequestException(
          `«${beneficiario}» ya se contabilizó a ${lista}, así que su cuenta NO la determina el `
          + 'beneficiario: una regla fija le pondría esa cuenta a todo lo que venga después. '
          + 'Este movimiento se guarda igual; lo que no entra es la regla.',
        );
      }

      const ya = await trx('finance.caja_classify_rules')
        .where({ tenant_id: tenantId, match_beneficiario: patron, active: true })
        .whereNull('suppressed_at')
        .first('id', 'kepler_cuenta', 'kepler_concepto');
      if (ya) {
        if (ya.kepler_cuenta === cuenta && ya.kepler_concepto === concepto) {
          return { creada: false, motivo: 'ya_declarada', id: ya.id };
        }
        throw new BadRequestException(
          `«${beneficiario}» ya está declarado a ${ya.kepler_cuenta} / ${ya.kepler_concepto}. `
          + 'Cambiar una regla viva es una decisión aparte: se edita la que existe, no se apila otra encima.',
        );
      }

      // Se agrega AL FINAL. Como el patrón es exacto por beneficiario, dos reglas no se pisan;
      // y si alguna vez se siembran patrones amplios, los específicos ya declarados siguen ganando.
      const top = await trx('finance.caja_classify_rules')
        .where({ tenant_id: tenantId }).max({ p: 'priority' }).first();
      const priority = Number(top?.p ?? 0) + 10;

      const [row] = await trx('finance.caja_classify_rules')
        .insert({
          tenant_id: tenantId,
          priority,
          match_beneficiario: patron,
          kepler_cuenta: cuenta,
          kepler_concepto: concepto,
          note: String(input.nota ?? '').trim() || `Declarada al capturar, por ${user?.username ?? 'sin usuario'}`,
          created_by: user?.username ?? user?.id ?? null,
        })
        .returning(['id', 'priority']);
      return { creada: true, id: row.id, priority: row.priority, patron };
    });
  }

  /**
   * ⭐ `[CG.27-B.1]` — **Los beneficiarios que REPITEN y nadie declaró su cuenta.**
   *
   * ── Por qué existe ─────────────────────────────────────────────────────────────────────────
   * Medido sobre 180 días: **227 beneficiarios** reciben efectivo, y la recurrencia está partida
   * en dos grupos que piden cosas distintas:
   *
   *   · **26 casi diarios** → **75.2 % de los documentos** y sólo 27.7 % del dinero.
   *   · **32 semanales**    → 12.6 % de los documentos y **39.2 % del dinero**.
   *
   * De los **58 que repiten** (≥15 pagos), **32 tienen historia en `analytics.expense_entries`
   * con dominancia ≥80 %** — a ésos el autorrelleno ya les puede proponer la cuenta. Los otros
   * **26 no son proveedores**: son conceptos internos (13 cajas chicas, `NOMINA`, comisiones,
   * bonos, tarjetas) que la contabilidad no postea con ese nombre, y valen **3,919 pagos**. Ésos
   * necesitan que un humano declare la regla, una vez.
   *
   * Y hasta ahora **no había por dónde verlos**: la única puerta era el checkbox de la captura,
   * movimiento por movimiento.
   *
   * ── Cómo se decide "sin regla", y por qué así ─────────────────────────────────────────────
   * ⛔ Se corre **el mismo matcher que la bandeja** (`reglaQueAplica`, `[CG.27-B.0]`) sobre los
   * movimientos REALES de cada beneficiario, con su glosa y su tipo. No se reimplementa el match
   * ni se aproxima con un `ILIKE`: si esta lista y la captura usaran criterios distintos, la
   * pantalla diría "falta declarar" sobre algo ya declarado, o al revés.
   *
   * ⚠️ Por eso se cuentan los pagos **cubiertos** y no sólo un sí/no: una regla con `match_glosa`
   * puede clasificar una parte de los movimientos de un beneficiario y no el resto. Un booleano
   * escondería ese caso; `pagos_con_regla` lo muestra.
   *
   * ── `[CG.27-B.3]` El recurrente que se cayó ───────────────────────────────────────────────
   * `dias_sin_pago` sale de la misma consulta. Medido: **11 de los 58** llevan más de 21 días sin
   * cobrar, encabezados por `ARTURO VILLARRUEL SAINZ` con **$1.46 M**. Que un recurrente deje de
   * cobrar es una señal —se fue, o alguien dejó de pagarle— y hoy no la ve nadie.
   *
   * ⛔ **No va a `finance.findings`**, y el precedente está medido: esa bandeja acumuló **82,377
   * filas en `nuevo` sin triage** (`[CC.10]`). Acá el trabajo cierra solo — se declara la regla, o
   * se le vuelve a pagar, y la fila sale de la lista.
   */
  async recurrentesSinRegla(q: { dias?: number; min_pagos?: number; incluir_cubiertos?: boolean } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const dias = Math.min(Math.max(Number(q.dias) || 180, 7), 730);
    const minPagos = Math.min(Math.max(Number(q.min_pagos) || 15, 2), 500);

    return this.tk.run(async (trx) => {
      // Los movimientos de los beneficiarios que repiten. Se traen crudos porque el matcher corre
      // en JS: un regex de la base NUNCA toca el SQL (`knex.raw` se come los `?` y un cuantificador
      // ya costó una columna entera en `20260819220000`).
      //
      // ⚠️ `fecha_valor <= hoy` deja fuera los documentos mal fechados del ERP ([CG.24]): un gasto
      // de enero fechado en diciembre inflaría los "días sin pago" de su beneficiario al revés.
      const movs = await trx.raw(`
        WITH hoy AS (SELECT (now() AT TIME ZONE 'America/Mexico_City')::date AS d),
        base AS (
          SELECT m.beneficiario, m.concepto, m.importe, m.fecha_valor, m.tipo_cuenta
            FROM analytics.mv_caja_movimientos m CROSS JOIN hoy
           WHERE m.tenant_id = ?
             AND m.flujo = 'salida'
             AND m.beneficiario IS NOT NULL
             AND m.fecha_valor <= hoy.d
             AND m.fecha_valor >= hoy.d - ?::int
        ),
        rec AS (
          SELECT beneficiario FROM base GROUP BY 1 HAVING count(*) >= ?::int
        )
        SELECT b.beneficiario, b.concepto, b.importe::float AS importe, b.fecha_valor::text AS fecha_valor,
               (SELECT d FROM hoy)::text AS hoy
          FROM base b JOIN rec r ON r.beneficiario = b.beneficiario`,
        [tenantId, dias, minPagos]);

      const reglas = await this.reglasDeGasto(trx, tenantId);

      /**
       * ⭐ ¿La contabilidad puede PROPONERLE la cuenta a este beneficiario?
       *
       * ⛔ **Acá me equivoqué primero y la corrección cambia la conclusión de la fase.** Medí que
       * "32 de los 58 recurrentes tienen historia en `analytics.expense_entries`" y lo di por
       * accionable. Falso: esa medición sólo exigía que el NOMBRE apareciera. El Nivel 2 del
       * autorrelleno exige el par completo (`whereNotNull('concepto')`), y con ese filtro son
       * **3 de 58**. `concepto` viene poblado en el 67.2 % de las filas, pero no en las de ellos.
       *
       * O sea: el motor puede proponerle a **3**. Los otros **55 necesitan que un humano declare
       * la regla**, y por eso esta lista es la entrega, no un adorno.
       *
       * ⚠️ Se pide el par DOMINANTE con su soporte, no "el último": un beneficiario que usó tres
       * cuentas no determina ninguna, y proponerle la más reciente sería inventar.
       */
      const hist = await trx.raw(`
        WITH cand AS (SELECT DISTINCT upper(btrim(beneficiario)) AS b
                        FROM analytics.mv_caja_movimientos
                       WHERE tenant_id = ? AND flujo = 'salida' AND beneficiario IS NOT NULL),
        par AS (
          SELECT upper(btrim(e.beneficiario)) AS b, e.cuenta, e.concepto, count(*) AS usos
            FROM analytics.expense_entries e
            JOIN cand c ON c.b = upper(btrim(e.beneficiario))
           WHERE e.tenant_id = ? AND e.cuenta IS NOT NULL AND e.concepto IS NOT NULL
           GROUP BY 1, 2, 3
        ),
        dom AS (
          SELECT b, cuenta, concepto, usos,
                 sum(usos) OVER (PARTITION BY b) AS tot,
                 row_number() OVER (PARTITION BY b ORDER BY usos DESC, cuenta, concepto) AS rk
            FROM par
        )
        SELECT b, cuenta, concepto, usos::int, tot::int FROM dom WHERE rk = 1`,
        [tenantId, tenantId]);
      const porHistoria = new Map<string, { cuenta: string; concepto: string; usos: number; tot: number }>();
      for (const h of hist.rows as Array<Record<string, unknown>>) {
        porHistoria.set(String(h['b']), {
          cuenta: String(h['cuenta']), concepto: String(h['concepto']),
          usos: Number(h['usos']), tot: Number(h['tot']),
        });
      }

      // Agregación en JS, porque el veredicto de regla se decide fila por fila con el matcher real.
      type Acc = {
        beneficiario: string; pagos: number; pagos_con_regla: number; monto: number;
        montos: number[]; ultimo: string;
      };
      const porBenef = new Map<string, Acc>();
      let hoy = '';
      for (const m of movs.rows as Array<Record<string, unknown>>) {
        hoy = String(m['hoy']);
        const b = String(m['beneficiario']);
        const a = porBenef.get(b) ?? { beneficiario: b, pagos: 0, pagos_con_regla: 0, monto: 0, montos: [], ultimo: '' };
        const importe = Number(m['importe']) || 0;
        a.pagos += 1;
        a.monto += importe;
        a.montos.push(importe);
        const f = String(m['fecha_valor']);
        if (f > a.ultimo) a.ultimo = f;
        // El MISMO matcher de la bandeja, con la glosa y el tipo reales del movimiento.
        if (reglaQueAplica(reglas, { tipo: 'gasto', glosa: String(m['concepto'] ?? ''), beneficiario: b })) {
          a.pagos_con_regla += 1;
        }
        porBenef.set(b, a);
      }

      const dia = (a: string, b: string) =>
        Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

      const rows = [...porBenef.values()]
        .filter((a) => (q.incluir_cubiertos ? true : a.pagos_con_regla === 0))
        .map((a) => ({
          beneficiario: a.beneficiario,
          pagos: a.pagos,
          pagos_con_regla: a.pagos_con_regla,
          monto: Number(a.monto.toFixed(2)),
          promedio: Number((a.monto / a.pagos).toFixed(2)),
          // ⭐ El CV del importe es lo que decide el TRATO, y es lo único que discrimina de verdad:
          // la cadencia no sirve (medida entre días distintos, la mediana es 2-5 días para TODOS,
          // así que "lo esperado hoy" no separa a nadie). Con CV bajo el importe se puede proponer;
          // con CV alto se propone la cuenta y JAMÁS el monto.
          cv_importe: cvDe(a.montos),
          ultimo_pago: a.ultimo,
          dias_sin_pago: a.ultimo && hoy ? dia(a.ultimo, hoy) : null,
          // `null` = la contabilidad NO tiene con qué proponerle nada, y hay que declararla a mano.
          // No es lo mismo que "no propone": es que no hay de dónde.
          propuesta_contable: propuestaDe(porHistoria.get(a.beneficiario.trim().toUpperCase())),
        }))
        .sort((x, y) => y.pagos - x.pagos);

      return {
        rows,
        ventana_dias: dias,
        min_pagos: minPagos,
        /**
         * El contador va SIEMPRE, aunque la lista esté plegada: una lista escondida no se trabaja,
         * y "0 sin regla" por una consulta vacía no puede leerse igual que "ya está todo declarado".
         */
        medido: {
          recurrentes: porBenef.size,
          sin_regla: [...porBenef.values()].filter((a) => a.pagos_con_regla === 0).length,
          pagos_sin_regla: [...porBenef.values()]
            .filter((a) => a.pagos_con_regla === 0).reduce((s, a) => s + a.pagos, 0),
          reglas_declaradas: reglas.length,
          caidos: rows.filter((r) => (r.dias_sin_pago ?? 0) > CAIDO_DIAS).length,
          // ⭐ El número que dimensiona el trabajo humano: a cuántos de los que faltan puede
          // proponerles la contabilidad, y a cuántos no. Medido en prod: 3 y 55.
          con_propuesta_contable: rows.filter((r) => r.propuesta_contable).length,
          sin_de_donde_proponer: rows.filter((r) => !r.propuesta_contable).length,
        },
        caido_dias: CAIDO_DIAS,
      };
    });
  }

  /**
   * `[CG.27-B.0]` — **Las reglas declaradas, listadas.**
   *
   * Hasta ahora `finance.caja_classify_rules` sólo se podía ESCRIBIR, y de a una, desde el
   * checkbox de la captura. No había forma de ver qué se había declarado: ni pantalla, ni
   * endpoint. Una regla mal puesta sólo se corregía por SQL.
   *
   * ⚠️ El `patron` se devuelve crudo a propósito: es lo que hay que poder mirar para entender por
   * qué una regla clasifica lo que clasifica.
   */
  async listarReglas(q: { incluir_inactivas?: boolean; limit?: number } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 500);
    return this.tk.run(async (trx) => {
      let qb = trx('finance.caja_classify_rules').where('tenant_id', tenantId);
      if (!q.incluir_inactivas) qb = qb.where('active', true).whereNull('suppressed_at');
      const rows = await qb
        .orderBy([{ column: 'priority', order: 'asc' }, { column: 'id', order: 'asc' }])
        .limit(limit)
        .select('id', 'priority', 'match_tipo', 'match_glosa', 'match_beneficiario',
          'kepler_cuenta', 'kepler_concepto', 'active', 'suppressed_at',
          'applied_count', 'corrected_count', 'note', 'created_by', 'created_at', 'updated_at');
      return { rows, limit, has_more: rows.length === limit };
    });
  }

  /**
   * `[CG.27-B.0]` — **Corregir o APAGAR una regla ya declarada.**
   *
   * ⛔ **No hay `DELETE`, y es a propósito**: una regla que ya clasificó dinero se desactiva, no
   * se borra. Borrarla dejaría movimientos apuntando a una cuenta que nadie puede explicar de
   * dónde salió.
   *
   * ⛔ El par contable se valida contra el catálogo VIVO, igual que al declararla: si Kepler
   * retiró el concepto, la regla no puede quedar apuntando ahí.
   *
   * ⚠️ El `patron` NO se puede editar. Cambiarlo es cambiar a qué beneficiario aplica, o sea otra
   * regla: se apaga ésta y se declara la nueva, y el historial queda. Editar el patrón en su lugar
   * reescribiría en silencio la explicación de todo lo que ya clasificó.
   */
  async actualizarRegla(
    id: string,
    input: { kepler_cuenta?: string; kepler_concepto?: string; sucursal?: string; active?: boolean; nota?: string },
    user: { id?: string; username?: string },
  ) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const r = await trx('finance.caja_classify_rules')
        .where({ tenant_id: tenantId, id }).first();
      // ⚠️ 404 y no 403 cuando el id es de otro tenant: RLS ya no la trajo, así que desde acá es
      // indistinguible de "no existe" — y decir "existe pero no es tuya" filtraría que existe.
      if (!r) throw new NotFoundException('Esa regla no existe.');

      const patch: Record<string, unknown> = { updated_at: trx.fn.now() };

      const cuenta = input.kepler_cuenta?.trim();
      const concepto = input.kepler_concepto?.trim();
      if (cuenta || concepto) {
        // Media cuenta no contabiliza nada: el par va completo o no va.
        if (!cuenta || !concepto) {
          throw new BadRequestException('Para cambiar la cuenta hay que mandar la cuenta Y el concepto.');
        }
        await this.resolveConcept(trx, tenantId, String(input.sucursal ?? SUCURSAL_CAJA_GENERAL), cuenta, concepto);
        patch['kepler_cuenta'] = cuenta;
        patch['kepler_concepto'] = concepto;
      }

      if (input.active !== undefined) {
        patch['active'] = !!input.active;
        // Reactivar una regla que el motor había suprimido por su tasa de corrección sería
        // devolverle la palabra sin que nada haya cambiado: se limpia la marca explícitamente.
        if (input.active) patch['suppressed_at'] = null;
      }

      const nota = String(input.nota ?? '').trim();
      if (nota) patch['note'] = nota;

      if (Object.keys(patch).length === 1) {
        throw new BadRequestException('No mandaste nada que cambiar.');
      }

      const [row] = await trx('finance.caja_classify_rules')
        .where({ tenant_id: tenantId, id })
        .update(patch)
        .returning(['id', 'priority', 'match_beneficiario', 'kepler_cuenta', 'kepler_concepto', 'active']);

      // ⚠️ Queda declarado: la tabla NO tiene `updated_by`, así que quién cambió la regla no se
      // persiste. Se deja rastro en `note` cuando la mandan, y nada más. Ponerle columna de autor
      // es una migración aparte — no se disfraza el hueco escribiendo el usuario en la nota.
      void user;
      return row;
    });
  }

  /**
   * Registra un movimiento. TODO en una transacción: folio, validación del par contable,
   * cabecera y denominaciones. Si algo falla, el consecutivo tampoco avanza.
   */
  async create(input: CreateMovementInput, user: { id?: string; username?: string }) {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!user?.id) {
      // §5.6 — el Access dejaba capturar como "Auxiliar": 1,625 movimientos sin persona.
      throw new BadRequestException('No se pudo identificar al usuario que captura.');
    }
    const dens = input.denominaciones ?? [];

    /**
     * ⛔⛔ `[LE.E11.0]` **El hallazgo del descuadre se ARMA dentro y se EMPUJA fuera.**
     *
     * Dentro, porque `doc` y el monto resuelto sólo existen ahí; fuera, porque un hallazgo que
     * falla no puede tumbar el registro del dinero — y porque empujarlo dentro lo publicaría
     * antes de que la transacción confirme, es decir, anunciaría un descuadre que todavía puede
     * no existir. Es la misma razón por la que `avisarLibro` va después.
     */
    const porPublicar: { v: DescuadrePorPublicar } = { v: null };

    const creado = await this.tk.run(async (trx) => {
      // Idempotencia: el reintento del cliente devuelve el movimiento que ya se guardó,
      // no un 409 ni un duplicado.
      if (input.client_uuid) {
        const prev = await trx('finance.cash_ledger')
          .where({ tenant_id: tenantId, client_uuid: input.client_uuid }).first();
        if (prev) return { ...prev, idempotent_replay: true };
      }

      /**
       * ⭐⭐ `[CG.124]` **NINGÚN MOVIMIENTO SE GUARDA SIN CONCILIAR.** Regla de Edgar, dicha tres
       * veces: *"todos los movimientos deben estar vinculados"* · *"el usuario sólo va a llenar el
       * arqueo y a lo mucho enlazarlo con un movimiento de CAOS"* · *"aún salen capturas a mano"*.
       *
       * Medido en prod: 6 de 59 movimientos sin `origen_ref`, y **no son el mismo caso**. Dos
       * traen en la glosa un documento que el sistema sólo escribe cuando se ELIGE de la bandeja
       * (`CG-2026-00006` → `X-D-26 0000161`, `CG-2026-00028` → `X-D-26 0023047`): ahí el enlace se
       * cayó, y el documento **sigue ofreciéndose**, listo para capturarse dos veces. Los otros
       * cuatro son las rutas de Canindo, cuyo cobro **no existe en Kepler**: ésos no tienen qué
       * enlazar y lo que hace falta es que digan por qué.
       *
       * ⚠️ Va ANTES de resolver el documento y antes de tocar el monto: si no se puede guardar, no
       * tiene sentido haber consultado la base. Y el veredicto lo decide una función pura que se
       * prueba de verdad — un doble de Knex no ejecuta SQL.
       */
      const conc = conciliacion(input as never);
      if (!conc.ok) throw new BadRequestException(conc.texto);

      /**
       * ⭐ `[CGA-A.56]` **De dónde salió el dinero de un egreso**: retiros de CAOS o cajón (Edgar,
       * 2026-10-26). Puro y antes de tocar la base, igual que la conciliación. Obligatorio sólo
       * desde `CAJA_EGRESO_ORIGEN_DESDE`: el freno nace apagado.
       *
       * `[CGS.60]` Con cheques o papeles se decide DESPUÉS de leerlos: un pago hecho entero con un
       * cheque de la caja no sacó efectivo de ningún lado, y eso sólo se sabe con el importe del cheque.
       */
      const decidirOrigen = (sinEfectivo: boolean): OrigenEfectivo | null => {
        const o = origenDelEgreso({
          // Una captura que ES un movimiento de CAOS (`origen_tipo = 'caos'`) ya trae su retiro.
          tipo: input.tipo, fecha: String(input.fecha ?? ''),
          retiros: (input.caos_links ?? []).length + (input.origen_tipo === 'caos' ? 1 : 0),
          declarado: input.origen_efectivo ?? null, desde: arranqueOrigenEgreso(), sinEfectivo,
        });
        if (!o.ok) throw new BadRequestException(TEXTO_ORIGEN[o.motivo]);
        return o.origen;
      };
      const docsIn = input.documentos ?? null;
      const hayDocsIn = ((docsIn?.entran?.length ?? 0) + (docsIn?.salen?.length ?? 0)) > 0;
      let origenEfectivo = hayDocsIn ? null : decidirOrigen(false);

      /**
       * ⛔⛔ `[CGS.14]` **SIN CORTE DE AYER, HOY NO SE CAPTURA** (D1 de Edgar, 2026-10-21).
       *
       * Medido ese día: el 20-oct quedó con 30 movimientos y sin corte, y el 21 ya se capturaban
       * gastos encima. Va DESPUÉS de la repetición idempotente (un reintento de algo que ya se
       * guardó no es una captura nueva) y de la conciliación, que es pura y tiene que disparar sin
       * tocar la base (`cash-ledger.conciliacion.spec.ts` lo exige), y ANTES de resolver nada. 423 y no 400: no es que el dato
       * esté mal, es que la caja está cerrada hasta rendir cuentas. La salida va en la frase.
       */
      const candado = await leerCandado(trx, tenantId, user.id ?? null);
      if (candado.bloqueado) {
        throw new HttpException({ statusCode: HttpStatus.LOCKED, message: candado.texto, candado }, HttpStatus.LOCKED);
      }

      // ⛔ `[CGA-A.65]` Un pago que va en la hoja de gastos de su zona entra SÓLO con su hoja pagada
      // (Edgar: «si no está aprobada no se puede pagar»), y el retiro de una hoja sólo explica sus
      // pagos. Aquí y no en un botón: los 144 egresos de Morelia desde el 14/10 entraron a mano.
      await verificarPagoDeHoja(trx, tenantId, {
        origen_ref: input.origen_ref, tipo: input.tipo, origen_efectivo: input.origen_efectivo ?? null,
        retiros: (input.caos_links ?? []).map((k) => ({ device: k.device, external_id: Number(k.external_id) })),
      });

      /**
       * ⭐ `[CGS.60]` **Los cheques y papeles del movimiento** (Edgar: «y si un movimiento se quiere
       * hacer con cheque, o papel (crédito)» → «sí, hazlo»). Un cobro entra en cheque o en papel; un
       * pago sale con un cheque que está en la caja (la misma lista que el arqueo pide marcar). Con el
       * MISMO candado que el arqueo de documentos: un cheque no sale dos veces, ni mientras se cuenta.
       */
      let docs: { total: number; filas: FilaDocumentoDeMovimiento[] } = { total: 0, filas: [] };
      if (hayDocsIn) {
        if (!(await hayDocumentosDeMovimiento(trx))) {
          throw new BadRequestException('Los cobros y pagos con cheque o papel todavía no están instalados en esta base (falta la migración [CGS.60]).');
        }
        await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 59))', [`cash_arqueos:${tenantId}`]);
        const d = documentosDelMovimiento(input.tipo, docsIn, (await piezasEnCaja(trx, tenantId, 'cheque')).piezas);
        if (!d.ok) throw new BadRequestException(TEXTO_DOCUMENTO_DE_MOVIMIENTO[d.motivo]);
        docs = d;
        origenEfectivo = decidirOrigen(d.total > 0 && d.total >= Number(input.monto) - ARQUEO_EPSILON);
      }

      // ⭐ El monto del documento MANDA sobre el del formulario…
      const anclado = ORIGEN_ANCLADO.includes(String(input.origen_tipo)) && !!input.origen_ref;
      const doc = anclado ? await this.resolveMovimiento(trx, tenantId, input.origen_ref as string) : null;

      // …salvo que alguien haya CONTADO. 🔴 Acá había un bug: la decisión de Edigar fue "acepta el
      // efectivo y levanta un hallazgo", y `crearLote` mandaba lo contado en `monto` — pero esta
      // línea lo pisaba con el importe del ERP, así que **lo contado nunca llegaba al libro**, sólo
      // al hallazgo. La caja guardaba lo que decía Kepler y la diferencia se evaporaba.
      //
      // El conteo viaja en un campo PROPIO y explícito. No se deduce de que `monto` difiera: eso
      // volvería indistinguible "conté distinto" de "el front mandó mal el importe", y una de las
      // dos hay que ir a arreglarla al código.
      const contado = Number(input.monto_contado);
      const hayConteo = doc != null && Number.isFinite(contado) && contado > 0;
      const monto = hayConteo ? contado : (doc ? Number(doc.monto) : Number(input.monto));
      const montoDiscrepa = doc != null && !hayConteo
        && Math.abs(Number(input.monto || 0) - monto) > ARQUEO_EPSILON;

      /**
       * ⛔⛔ `[LE.E11.0]` **Contar distinto del documento levanta un hallazgo. Acá, y sólo acá.**
       *
       * `evaluarDescuadre` y `empujarDescuadre` existían desde `[CG.48]` y **nadie los llamaba**:
       * buscar `empujarDescuadre` en todo el repo devolvía sólo su propia definición. *Cifra (prod,
       * sólo lectura, 2026-12-09): de 1,476 pares documento–movimiento, 3 diferían por más de $5 y
       * sumaban $459,458.00 con impuestos; `finance.findings` tenía 173,295 filas y **cero** de la
       * familia `caja_*_difiere`.* Y ya estaba escrito: `FASE_LE_LIBRO_DE_EFECTIVO.md:794` decía
       * literal *«`empujarDescuadre` existe y nadie la llama»*.
       *
       * ⚠️ **No se repone en el LOTE, a propósito**, y eso que `[CG.48]` dijo sigue en pie: ahí el
       * movimiento espeja al ERP, la diferencia es cero **por construcción** y un hallazgo sería
       * ruido. El lugar es la captura anclada, donde el monto NACE del desglose — `hayConteo`
       * obliga a las denominaciones tres líneas más abajo, así que un descuadre de acá siempre
       * tiene billetes declarados detrás.
       *
       * ⛔ Y NO frena nada: la regla de Edgar —*el efectivo nunca se rechaza*— manda. Se guarda lo
       * contado y la diferencia se marca.
       */
      if (hayConteo && doc) {
        const clase: ClaseDescuadre = String(doc.tipo) === 'gasto' ? 'caja_egreso' : 'caja_entrega';
        const d = evaluarDescuadre(String(doc.origen_ref), Number(doc.monto), monto, clase);
        if (d.hay) porPublicar.v = { pend: doc as DocumentoDelDescuadre, d, clase };
      }

      // ⚠️ El arqueo se comprueba contra el monto RESUELTO, no contra el que llegó. Si se validara
      // antes (como estaba), un movimiento anclado podría guardarse con un desglose que cuadra
      // contra la cifra del formulario y NO contra la del documento.
      // `hayConteo` va al candado: declarar que se contó distinto del documento OBLIGA al desglose.
      // ⭐ `[CGA-A.56.2]` Un egreso pagado con retiros de CAOS se cuenta ENTERO: el retiro sólo se
      // vincula, no descuenta. Ver `evaluarArqueoDeEgreso`.
      // `[CGS.60]` Los cheques y papeles cuentan como la venta a crédito: parte del monto que no es efectivo.
      this.assertArqueo(monto, input.morralla ?? 0, dens, (Number(input.venta_credito) || 0) + docs.total, hayConteo, input);

      // La fecha NO se toma del cobro a propósito: `cobro_date` es cuándo Kepler registró el
      // documento y `fecha` es cuándo entró el efectivo a la caja. Son dos hechos distintos y
      // confundirlos volvería a meter la fecha del ERP en un arqueo físico.

      // ⛔ EL CANDADO de la fecha futura. Los dos avisos de la pantalla (el rótulo de la bandeja y
      // el motivo de bloqueo del formulario) se pueden saltar —son del navegador—; éste no.
      //
      // Va acá y no en un CHECK de la tabla porque `current_date` es STABLE y Postgres no admite
      // funciones no inmutables en un CHECK. Y es mejor así: un CHECK diría sólo "violación de
      // restricción", y lo que la persona necesita saber es QUÉ corregir.
      if (esFechaFutura(input.fecha, await this.hoyMx(trx))) {
        throw new BadRequestException(
          `La fecha ${String(input.fecha).slice(0, 10)} es posterior a hoy. `
          + 'Casi siempre es un error de captura del ERP: corrige la fecha al día en que se movió el '
          + 'efectivo. Un movimiento fechado adelante desaparece del libro hasta que llegue ese mes.');
      }

      /**
       * ⭐⭐ `[CGS.8]` **El movimiento puede entrar SIN clasificar, si dice por qué.**
       *
       * Edgar: *«no hagamos que sea obligatorio agregar concepto, para no frenar el proceso de
       * caja general»*. El par contable existe en Kepler pero vive en el documento de
       * **comprobación**, y el que mueve la caja es el **pago**, que no guarda a cuál salda —
       * medido: emparejarlos por su llave natural cubre 7.5 %.
       *
       * ⛔ El hueco se DECLARA, no se finge (ADR-056). Con motivo, el par va vacío y el `CHECK`
       * `cash_ledger_clasificacion_chk` exige que sea **todo o nada**: nada de cuenta puesta y
       * concepto vacío, que no sirve ni para contabilizar ni para buscar.
       *
       * ⚠️ Y se SALTA `resolveConcept` a propósito: ese resolvedor valida contra el catálogo vivo
       * y rechazaría la cadena vacía. No es aflojarlo — es que acá no hay par que validar.
       */
      const sinClasificar = String(input.sin_clasificar_motivo ?? '').trim();
      if (sinClasificar && sinClasificar.length < 5) {
        throw new BadRequestException(
          'Para dejar el movimiento sin clasificar hay que decir por qué, con al menos 5 caracteres. '
          + 'Ese motivo es lo que después permite encontrarlo y cerrarlo.');
      }
      const snap = sinClasificar
        ? { cuenta_nombre: null as string | null, concepto_nombre: null as string | null }
        : await this.resolveConcept(trx, tenantId, input.sucursal, input.kepler_cuenta, input.kepler_concepto);
      /**
       * ⛔ `[LE.6.37]` Un movimiento de CAOS que ya explica cobros (o gastos) por VÍNCULO no se
       * registra además como un movimiento propio: sería el mismo dinero dos veces. Desde que un
       * depósito ligado a medias sigue en la cola, la captura lo ofrece; lo que le falta se termina
       * de ligar a sus cobros, no se registra entero.
       */
      if (input.origen_tipo === 'caos' && input.origen_ref && await this.tablaCaosLinks(trx)) {
        const [device, ext] = String(input.origen_ref).split('|');
        const ya = !device || !Number.isFinite(Number(ext)) ? null : await trx('finance.caos_cash_links').where({ tenant_id: tenantId, caos_device: device, caos_external_id: Number(ext) })
          .whereNull('deleted_at').first('id');
        if (ya) {
          throw new ConflictException('Ese movimiento de la caja fuerte ya está ligado a otros movimientos de Caja General: '
            + 'termina de ligarlo a sus cobros; no se registra como uno nuevo.');
        }
      }

      const year = Number(String(input.fecha).slice(0, 4));
      const folio = await this.nextFolio(trx, tenantId, input.tipo, year);

      // Con el documento atado, el capturista no tiene que escribir el motivo: ya está en el ERP.
      const glosa = input.glosa?.trim()
        || (doc ? `${doc.doc_tipo} ${doc.folio} · ${doc.beneficiario || doc.entidad_code || 'sin beneficiario'}`.slice(0, 200) : '');

      // ⭐ `[CG.202]` La firma del teléfono sale de la FILA del pedido, contra el monto RESUELTO.
      // Lanza un 410/422 con `fallo` si no sirve: guardar en silencio sin firma sería decir que nadie
      // firmó cuando sí firmó (o al revés).
      const remota = input.firma_solicitud_id
        ? await tomarFirmaParaMovimiento(trx, String(input.firma_solicitud_id), input.tipo, monto)
        : null;
      // `[CG.67]` Antes del insert, para que el estado y la imagen salgan de UNA sola decisión.
      const firma = revisarFirma(input.tipo, remota ? remota.png : input.firma_png);
      if (firma.descartada) {
        // ⚠️ Una firma que LLEGÓ y no se guardó no se tira en silencio: queda en el log con su
        // motivo. "No firmó" y "firmó y lo tiramos" se arreglan en lugares distintos.
        this.logger.warn(
          `[CG.67] firma descartada (${firma.descartada}) en captura de caja · tenant=${tenantId} tipo=${input.tipo}`,
        );
      }

      const [mov] = await trx('finance.cash_ledger').insert({
        tenant_id: tenantId,
        folio,
        tipo: input.tipo,
        client_uuid: input.client_uuid ?? null,
        fecha: input.fecha,
        hora: input.hora ?? null,
        sucursal: input.sucursal,
        centro_costo: input.centro_costo ?? null,
        // `[CGS.8]` Sin clasificar: el par va VACÍO, nunca nulo. La cadena vacía es el marcador y
        // las columnas siguen `NOT NULL`, así que ninguna fila se cuela por un insert descuidado.
        kepler_cuenta: sinClasificar ? '' : input.kepler_cuenta,
        kepler_concepto: sinClasificar ? '' : input.kepler_concepto,
        kepler_cuenta_nombre: snap.cuenta_nombre,
        kepler_concepto_nombre: snap.concepto_nombre,
        sin_clasificar_motivo: sinClasificar || null,
        glosa,
        beneficiario: input.beneficiario ?? (doc?.beneficiario ?? null),
        beneficiario_rfc: input.beneficiario_rfc ?? null,
        monto,
        morralla: input.morralla ?? 0,
        // CS.3.13 — la parte a crédito (no efectivo), registrada aparte. Nunca negativa.
        venta_credito: Math.max(0, Number(input.venta_credito) || 0),
        origen_tipo: input.origen_tipo ?? null,
        origen_ref: input.origen_ref ?? null,
        origen_uuid: input.origen_uuid ?? null,
        // `[CGA-A.59]` La ruta sale del DOCUMENTO (la bandeja), nunca del formulario: se guarda al
        // capturar porque leerla después cuesta 2 s de FDW por carga del libro.
        ruta: rutaDelDocumento(doc?.ruta),
        // `[CGA-A.10]` La declaración por LLAVE. Se normaliza el vacío a NULL: una cadena vacía
        // haría casar `declared_doc_ref = origen_ref` con nada y, peor, apagaría la rama del
        // `LIKE` — una captura dejaría de descontar sin que nadie lo pidiera.
        declared_doc_ref: input.declared_doc_ref?.trim() || null,
        // `[CGA-A.56]` Sólo si se sabe: lo que no se dijo queda NULL, no se inventa un origen.
        ...(origenEfectivo && await this.hayOrigenEfectivo(trx) ? { origen_efectivo: origenEfectivo } : {}),
        /**
         * `[CG.124]` Sólo se guarda cuando de verdad explicó algo: si el movimiento quedó
         * enlazado, el motivo sobra y escribirlo ensuciaría la columna que sirve para ENCONTRAR
         * los que no tienen documento. `conc.via` ya lo decidió arriba.
         */
        sin_documento_motivo: conc.via === 'motivo_declarado'
          ? String(input.sin_documento_motivo).trim() : null,
        autofill: input.autofill ? JSON.stringify(input.autofill) : null,
        legacy_cuenta_access: input.legacy_cuenta_access ?? null,
        // ⭐ `[CG.67]` La firma, revisada DEL LADO DEL SERVIDOR. `revisarFirma` decide el estado
        // y además valida que lo que llegó sea de verdad un PNG: `firma_png = 'ok'` pasaría
        // cualquier chequeo de "no nulo" y también el CHECK de la tabla.
        firma_png: firma.png,
        firma_nombre: firma.png ? (input.firma_nombre?.trim() || remota?.nombre || null) : null,
        // La hora la pone el SERVIDOR. El reloj del navegador no es prueba de cuándo se firmó.
        firma_at: firma.png ? trx.fn.now() : null,
        firma_estado: firma.estado,
        created_by: user.id,
        created_by_username: user.username ?? null,
      }).returning('*');

      // `[CG.202]` El pedido queda consumido por ESTE movimiento, en la misma transacción.
      if (remota && input.firma_solicitud_id) {
        await marcarFirmaUsada(trx, String(input.firma_solicitud_id), mov.id, user.id ?? null);
      }

      if (dens.length) {
        await trx('finance.cash_ledger_denominations').insert(
          dens.map((d) => ({
            tenant_id: tenantId,
            cash_ledger_id: mov.id,
            // [CG.38] La llave manda; el valor queda derivado y atado por `cash_denom_par_chk`.
            denom_key: d.denom_key ?? llaveDeValor(d.denominacion),
            denominacion: d.denominacion,
            piezas: d.piezas,
            flujo: d.flujo ?? 'recibido',
          })),
        );
      }
      // CS.3.4 — Enlaces al cajero (CAOS): registran qué retiros financiaron esta captura, CONSUMEN
      // el movimiento (candado ux_caos_link_vivo → un 23505 = ya estaba enlazado, y la captura entera
      // se revierte, que es lo correcto: no se consume dos veces) y alimentan el aprendizaje. Guard:
      // la tabla puede no existir si el código va por delante de su migración.
      const links = input.caos_links ?? [];
      if (links.length && await this.tablaCaosLinks(trx)) {
        await trx('finance.caos_cash_links').insert(links.map((k) => ({
          tenant_id: tenantId,
          cash_ledger_id: mov.id,
          caos_device: k.device,
          caos_external_id: k.external_id,
          monto_enlazado: k.monto,
          senales: k.senales ? JSON.stringify(k.senales) : null,
          // `[CGA-A.55]` Sólo si vinieron: un enlace sin billetes declara que no se sabe cuáles.
          ...(k.billetes ? { billetes: JSON.stringify(k.billetes) } : {}),
          ...(k.cambio ? { cambio: JSON.stringify(k.cambio) } : {}),
          confirmed_by: user.id,
        })));
      }
      // `[CGS.60]` Los cheques y papeles, ligados al movimiento. El trigger diferido de la base vuelve
      // a exigir que no pasen del monto y que un cheque salga una vez y sólo si entró.
      if (docs.filas.length) {
        await trx('finance.cash_ledger_documentos').insert(docs.filas.map((f) => ({
          tenant_id: tenantId,
          cash_ledger_id: mov.id,
          pieza: f.pieza ?? randomUUID(),
          sentido: f.sentido,
          tipo: f.tipo,
          clase: f.clase,
          monto: f.monto,
          banco: f.banco,
          numero: f.numero,
          de_quien: f.de_quien,
          concepto: f.concepto,
          fecha: f.fecha,
          created_by: user.id,
          created_by_username: user.username ?? null,
        })));
      }
      // Que el monto del formulario NO coincidiera con el del documento se DICE. Es un dato de
      // diagnóstico, no un error: el que manda es el de Kepler y ya se guardó ése. Si esto aparece
      // seguido, el front está mandando una cifra propia y hay que ir a verlo.
      return montoDiscrepa
        ? { ...mov, monto_origen: 'kepler', monto_enviado: Number(input.monto), monto_aplicado: monto }
        : mov;
    });
    // CG.23.2 — Las demás pantallas abiertas se enteran. Va DESPUÉS de la transacción a
    // propósito: avisar de algo que todavía puede revertirse haría que otro capturista viera
    // aparecer un movimiento que nunca existió.
    this.avisarLibro(tenantId);
    // `[LE.E11.0]` Y recién acá el hallazgo: la transacción ya confirmó, así que lo que se publica
    // es una diferencia que de verdad quedó en el libro.
    const pendiente = porPublicar.v;
    if (pendiente) await this.empujarDescuadre(tenantId, pendiente.pend, pendiente.d, pendiente.clase);
    return creado;
  }

  /**
   * `[CG.154]` Lo mismo que `create`, con las reglas de la tabla traducidas a frases.
   *
   * ⚠️ Envuelve y no reemplaza: el `create` de arriba se deja intacto para que lo que ya lo
   * llama no cambie de comportamiento, y el controller pasa a usar éste.
   */
  async createTraducido(
    input: CreateMovementInput,
    user: { id?: string; username?: string },
  ): ReturnType<CashLedgerService['create']> {
    try {
      return await this.create(input, user);
    } catch (e) {
      // Un `BadRequestException` ya es una frase nuestra: no se vuelve a traducir.
      // `[CGS.14]` Tampoco el 423 del candado: ya trae su frase y su salida.
      if (e instanceof HttpException) throw e;
      return traducirErrorDeCaja(e);
    }
  }

  /**
   * CG.19/CG.21 — **Movimientos recientes de la caja, los DOS signos, listos para confirmar.**
   *
   * Es el cambio de forma que pidió Edgar: en vez de que el capturista teclee fecha, motivo y
   * monto, se le muestran los documentos que Kepler YA registró y él **confirma cuáles pasaron por
   * la caja**. El registro precede al dinero, y el valor se toma del ERP.
   *
   * ⭐ La fuente es `finance.v_caja_movimientos_pendientes`, que filtra por `tipo_cuenta='caja'` —
   * o sea por `kdm1.c45`, la cuenta por la que salió el dinero. Reemplaza al filtro anterior
   * (`tipo_cuenta='ruta'`, un regex sobre el NOMBRE del cliente), que estaba respondiendo una
   * pregunta parecida pero distinta: *"¿el cliente parece una ruta?"* en vez de *"¿el dinero entró
   * a la caja?"*. Medido, esa diferencia costaba **38 de 330 cobros invisibles (11.5 %)** — los de
   * Morelia (`2-32-321`, `2-32-RV01`), que empiezan con dígito y el regex nunca matcheó.
   *
   * ⚠️ Lo que NO está en esta lista no deja de existir: es el movimiento que sí se captura a mano.
   * Por eso `coverage()` publica la proporción — una lista corta no puede leerse como "ya está
   * todo cubierto".
   */
  /**
   * `[CGA-A.19]` **El universo de la cola —ventana y filtros—, en UN lugar.** Lo usan la bandeja
   * (`movimientosPendientes`) y la cobertura de cuentas (`coberturaCuentasKepler`). Vivía dentro de
   * la bandeja; se sacó para que la cobertura no pueda medir otro universo que el que la persona ve.
   */
  /**
   * ⭐ `[LE.6.22]` **Lo saldado por Control, cacheado.** El rango es el PASADO del relevo (del 1 del
   * mes al día antes del primer corte: hoy, 1–11 de octubre) y da siempre lo mismo, pero se
   * recalculaba en CADA pedido de la cola —el repaso de 20 s de cada pestaña, ~1,100 veces al día—
   * leyendo Control (~110 ms medidos en prod el 2026-11-06). Diez minutos de vida por si Control
   * corrige algo de esos días. Lo que no se pudo leer (`ruta_disponible:false`) NO se guarda:
   * el siguiente pedido lo vuelve a intentar.
   */
  private saldadosCache = new Map<string, { al: number; v: { llaves: Set<string>; ruta_disponible: boolean } }>();
  private static readonly SALDADOS_TTL_MS = 10 * 60_000;
  private async saldadosPorControlCacheado(trx: Knex.Transaction, tenantId: string, from: string, to: string) {
    const k = `${tenantId}|${from}|${to}`;
    const hit = this.saldadosCache.get(k);
    if (hit && Date.now() - hit.al < CashLedgerService.SALDADOS_TTL_MS) return hit.v;
    const v = await saldadosPorControl(trx, tenantId, from, to);
    if (v.ruta_disponible) this.saldadosCache.set(k, { al: Date.now(), v });
    return v;
  }

  /**
   * ⭐⭐ `[LE.6.22]` **¿Cambió la cola? — sin armarla.**
   *
   * La pantalla repasa la cola cada 20 s por pestaña (`[CGS.6]`) y cada repaso la armaba ENTERA:
   * ~8 consultas en fila más el emparejamiento con CAOS en Node, que bloquea el servidor. Medido
   * en `analytics.ui_usage` (2026-10-23 → 11-06): 15,590 pedidos, 449 min de servidor —casi todo
   * el módulo— y el promedio subiendo de 0.6 s a 3–5 s.
   *
   * La firma resume lo que la bandeja muestra: los pendientes desde `desde` (sin tope de arriba,
   * así cubre también los mal fechados) con su monto y su captura, más lo que cambia el
   * emparejamiento (el libro, los ligues y los retiros de CAOS) y el día. ~45 ms en prod.
   *
   * ⚠️ Es un SUPERCONJUNTO a propósito: no lleva `tipo`, `doc_tipo` ni `search`, así que un cambio
   * fuera del filtro también recarga (de más, nunca de menos). Lo que NO cubre —las reglas de
   * cuenta (`mv_caja_autofill_entidad`) y lo anterior a `desde`— lo trae el repaso completo que
   * la pantalla sigue haciendo cada 5 min.
   */
  async firmaDeLaCola(q: { caja?: string; sucursal?: string; from?: string }): Promise<{ firma: string; datos_al: string | null }> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const { desde, filtrosCon } = await this.universoDeLaCola(trx, tenantId, q);
      const cola: { n?: unknown; h?: unknown } | undefined = await filtrosCon(trx('finance.v_caja_movimientos_pendientes'), false)
        .where('fecha_valor', '>=', desde)
        .first(trx.raw('count(*)::int AS n'),
          trx.raw(`md5(coalesce(string_agg(origen_ref || ':' || monto || ':' || coalesce(fecha_captura::text, ''), ',' ORDER BY origen_ref), '')) AS h`));
      const huella = (t: string) => trx(t).where('tenant_id', tenantId)
        .first(trx.raw(`count(*)::int || '|' || coalesce(max(updated_at)::text, '') || '|' || coalesce(max(created_at)::text, '') AS v`));
      const partes: unknown[] = [desde, await this.hoyMx(trx), cola?.n, cola?.h, (await huella('finance.cash_ledger'))?.v];
      if (await this.tablaCaosLinks(trx)) partes.push((await huella('finance.caos_cash_links'))?.v);
      if (await CajaCustodiaService.hayCustodia(trx)) partes.push((await huella('finance.caos_retiro_custodia'))?.v);
      const caos: { v?: unknown } | undefined = await trx('analytics.caos_cash_movements').where('tenant_id', tenantId)
        .first(trx.raw(`coalesce(max(synced_at)::text, '') AS v`));
      partes.push(caos?.v);
      return { firma: partes.map((p) => String(p ?? '')).join('#'), datos_al: await this.frescuraCaja(trx) };
    });
  }

  /**
   * `[LE.6.22]` La bandeja con su firma. Si quien pregunta trae la MISMA firma (`si_cambio`), no se
   * arma nada: `{ sin_cambios: true }` y la edad del dato, que sí avanza. Si cambió —o no la trae—,
   * la bandeja entera con la firma nueva. La firma se toma ANTES de la lista: si algo entra entre
   * las dos, el siguiente repaso ve otra firma y recarga (una vuelta de más, nunca una de menos).
   */
  async movimientosPendientesSiCambio(
    q: Parameters<CashLedgerService['movimientosPendientes']>[0], siCambio?: string,
  ): Promise<
    | { sin_cambios: true; firma: string; datos_al: string | null }
    | (Awaited<ReturnType<CashLedgerService['movimientosPendientes']>> & { firma: string })
  > {
    const { firma, datos_al } = await this.firmaDeLaCola(q);
    if (siCambio && siCambio === firma) return { sin_cambios: true as const, firma, datos_al };
    return { ...(await this.movimientosPendientes(q)), firma };
  }

  private async universoDeLaCola(
    trx: Knex.Transaction, tenantId: string,
    q: { tipo?: string; doc_tipo?: string; caja?: string; sucursal?: string; from?: string },
  ) {
    // ⭐ Ventana por default. Medido en prod: sin ella la bandeja lista **12,160 movimientos, el
    // más viejo de 2025-01-01**, porque `finance.cash_ledger` está vacío y entonces "pendiente"
    // es todo lo que Kepler registró desde que hay ODS. Es cierto y es inútil como cola de
    // trabajo. Se puede pedir explícitamente un `from` anterior; el default no lo hace.
    //
    // ⭐ `[CGA-A.43]` Sin `from`, la cola arranca en el PRIMER CORTE DEL LIBRO, no en una ventana
    // de días: lo anterior es de la era Control (el Access), que ya lo saldó — medido, de 541
    // documentos del 1 al 11-oct, Control saldó todos salvo 15 — y desde el corte la cola es
    // exacta. Sólo si todavía no hay ningún corte se usa la ventana de siempre.
    const relevo = q.from ? null : await primerCorteDelLibro(trx, tenantId);
    /**
     * ⭐ `[CGA-A.44]` Pero el mes del relevo todavía tiene pendientes de la era Control (Edgar,
     * 2026-10-20: «este mes aún existían movimientos en Control que no se conciliaban»). La cola
     * arranca el PRIMERO DE ESE MES, y de los días anteriores al corte quita lo que el Control ya
     * saldó — con el mismo casamiento del Cuadre de `/finanzas/caja` (`saldadosPorControl`), así que
     * las dos pantallas no pueden decir cosas distintas. Medido: del 1 al 10-oct quedan ~46 de 541.
     *
     * `[CGA-A.73]` Y, después del casamiento del mismo día, lo que el Control anotó hasta 4 días más
     * tarde cuando su texto dice de quién es (ruta y día de venta, «Morelia», o la venta vecinal en
     * dos renglones). Medido el 2026-11-11: de 43 que quedaban salen 32; con cada condición rota
     * (ruta vecina, lugar cambiado, día corrido, importe corrido) la regla casa 0.
     */
    const inicio = relevo ? inicioDelMes(relevo) : null;
    const controlSaldo = relevo && inicio && inicio < relevo
      ? await this.saldadosPorControlCacheado(trx, tenantId, inicio, diaAnterior(relevo))
      : { llaves: new Set<string>(), ruta_disponible: true };
    const saldados = [...controlSaldo.llaves];
    const desde = q.from || inicio
      || new Date(Date.now() - CAJA_VENTANA_DIAS * 86400000).toISOString().slice(0, 10);

    /**
     * `conTipo` existe por los CONTEOS POR GRUPO, y es la parte fácil de equivocar.
     *
     * ⛔ Si la tira de accesos («Depósitos 6 · Egresos 117 · …») heredara el filtro de tipo,
     * cada grupo mostraría su número **sólo mientras está elegido** y cero el resto del
     * tiempo. O sea: para saber cuántos egresos hay habría que ir a egresos — que es
     * exactamente lo que la tira viene a evitar. Los conteos se piden con `conTipo:false`;
     * la lista y sus totales siguen con el filtro puesto.
     *
     * ⚠️ `caja` y `sucursal` SÍ se conservan en los dos casos: acotan el universo del que
     * se cuenta, no el grupo. Contar egresos de otra caja al lado de los de ésta sería
     * publicar una cifra de un universo distinto, que es el defecto que este archivo ya
     * persigue en otro lado («un total que no corresponde a lo filtrado es otra forma de
     * mentir, más difícil de ver»).
     */
    const filtrosCon = (b: Knex.QueryBuilder, conTipo = true) => {
      let x = b.where('tenant_id', tenantId);
      if (q.tipo && conTipo) x = x.where('tipo', q.tipo);
      // `doc_tipo` viaja junto con `tipo`: los dos ACOTAN AL GRUPO, así que los conteos de la
      // tira (conTipo:false) tampoco lo heredan — si no, el grupo elegido sería el único con
      // número y los demás saldrían en cero.
      if (q.doc_tipo && conTipo) x = x.where('doc_tipo', q.doc_tipo);
      if (q.caja) x = x.where('clave_banco', q.caja);
      if (q.sucursal) x = x.where('sucursal', q.sucursal);
      // `[CGA-A.44]` Lo que el Control ya saldó en los días anteriores al corte no es trabajo del libro.
      if (saldados.length) x = x.whereNotIn('origen_ref', saldados);
      /**
       * ⛔⛔ `[CG.85]` **LO YA CAPTURADO DESDE LA OTRA FUENTE SEGUÍA EN LA COLA.**
       *
       * Edgar: *"los movimientos ya completos no aparezcan más, para evitar confusiones"*.
       *
       * La vista ya excluye lo capturado **por su propia identidad** (`origen_ref`), y
       * `caosCapturables` hace lo mismo del lado del cajero. Lo que ninguna hacía es excluir lo
       * capturado por **LA OTRA**: son dos fuentes del MISMO efectivo, y el código lo decía con
       * todas las letras — *"NO se deduplica contra Kepler por fila: la medición dio 0% de llave
       * común (bulto vs individual)"*.
       *
       * ⭐ **Esa premisa se cayó, y con casos reales.** Medido en prod el 2026-10-12: TRES
       * documentos de Kepler capturados desde CAOS seguían ofreciéndose como pendientes.
       *
       *     X-D-26 0023030  $ 2,000.00  ya es CG-2026-00005   (dif 0.00)
       *     U-A-5  0000075  $21,790.00  ya es CI-2026-00002   (dif 0.00)
       *     U-A-5  0000076  $16,724.95  ya es CI-2026-00001   (dif 0.05)
       *
       * El siguiente que mirara la cola los capturaba de nuevo. Verificado contra prod: la cola
       * pasa de 2,029 a 2,026 y desaparecen EXACTAMENTE esos tres.
       *
       * ⭐ La llave que faltaba **no es el importe**: es lo que la PERSONA declaró al capturar.
       * Al elegir el documento, la glosa queda `"<doc_tipo> <folio> · <beneficiario>"` — una
       * declaración humana, no un pareo. Por eso NO hay tolerancia de monto ni ventana de fecha:
       * casar por importe exigiría control de placebo y **fallaría justo en estos casos** (CAOS
       * no cuenta monedas: los $0.05 de acá y los $20 del día anterior son diferencias reales).
       *
       * ⚠️ Lo que NO hace, a propósito: esconder lo que se PARECE. Si nadie declaró el
       * documento, la fila sigue visible. Ocultar por semejanza sería peor que mostrar dos veces
       * — un duplicado se ve y se corrige; un movimiento escondido no.
       *
       * ⚠️ Va ACÁ y no en la consulta de la lista para que la compartan las CUATRO: la lista, su
       * total y los dos conteos de fuera de ventana. Sólo en la lista, el subtítulo contaría
       * pendientes que la lista ya no muestra — y este archivo ya declara que «un total que no
       * corresponde a lo filtrado es otra forma de mentir, más difícil de ver».
       *
       * ⚠️ Límite abierto: mientras declarar el documento desde CAOS sea opcional, lo que no se
       * declare vuelve a duplicarse. Eso se cierra haciéndolo obligatorio, y va aparte.
       *
       * ⛔⛔ `[CGA-A.9]` **EL `AND yac.origen_tipo = 'caos'` NO ES COSMÉTICO: SIN ÉL, ESTE
       * FILTRO ESCONDE DINERO DE OTRA CAMIONETA.**
       *
       * Medido en prod el 2026-10-16, con las camionetas recién cableadas:
       *
       *     01-006 ruta_28  U-A-5 0000013  $13,699.00  ← capturado, glosa "U-A-5 0000013 · CONTADO"
       *     01-002 ruta_22  U-A-5 0000013  $15,321.00  ← DESAPARECIÓ de la bandeja
       *
       * ⭐ **`doc_tipo + folio` NO IDENTIFICA UN COBRO.** El folio de la camioneta es
       * consecutivo **por unidad**, no global: que dos coincidan el mismo día es lo normal, no
       * la excepción. Con 4 camionetas ya colisionan; con las 11 del censo sería diario. La
       * identidad completa lleva la **sucursal** (`01-002` vs `01-006`), y está en `origen_ref`.
       *
       * ⚠️ Y el modo de fallar es el peor de todos: **el dinero no se pierde, se vuelve
       * invisible**. La fila sigue en la vista, correcta, y la pantalla no la ofrece — así que
       * nadie la captura y nadie se entera. $15,321.00 así.
       *
       * **Por qué acotar a `caos` es la corrección correcta y no un parche:** este descuento
       * existe SÓLO para lo capturado desde la otra fuente (CAOS), que declara el documento en
       * la glosa porque no tiene `origen_ref` propio. Un movimiento con `origen_tipo` de Kepler
       * YA lo excluye la vista por `origen_ref`, que es exacto. O sea que el `LIKE` sobre la
       * glosa nunca debió mirar esas filas.
       *
       * ⭐⭐ `[CGA-A.10]` **EL HUECO QUE A.9 DEJÓ ABIERTO SE CIERRA ACÁ: por LLAVE.**
       * La captura desde CAOS ahora puede declarar el documento en una **columna**,
       * `declared_doc_ref`, con la misma forma que `origen_ref` del lado de Kepler
       * (`01-005|U-A-5|0000015|0011`). Donde hay llave, se compara la llave — y la sucursal
       * deja de poder confundirse.
       *
       * ⚠️ **La rama del `LIKE` sigue viva SÓLO para lo histórico** (`declared_doc_ref IS
       * NULL`): las capturas que declararon el documento en la prosa antes de que existiera
       * la columna. Medido al migrar: **12 capturas declaran documento; 7 se resolvieron
       * solas y 5 ($80,541.00) quedaron ambiguas** y las tiene que decir una persona.
       * **Cuando ese resto llegue a cero, este `OR` se borra** — y con él la última
       * comparación por texto del módulo. Lo cuenta `npm run check:cobro-escondido`.
       *
       * ⭐ `[CGA-A.49]` La regla vive en `platform-core` (`cajaNoCapturadaDesdeCaosSql`): la usan
       * también el aviso horario y «Mi trabajo», que contaban sin ella.
       *
       * ⭐ `[PGP.266]` R2 — Y el `X-D-26` cuyo dinero ya entró al libro por la entrada o el gasto que paga
       * (`cajaFueraDelLibroSql` = las dos reglas). Ésa casa por la aplicación que Kepler escribió, no por parecido.
       */
      return x.whereRaw(cajaFueraDelLibroSql('v_caja_movimientos_pendientes'));
    };
    return { relevo, controlSaldo, saldados, desde, filtrosCon };
  }

  /**
   * Cuándo se armó la foto que la bandeja está leyendo.
   *
   * ⚠️ Va en su propia consulta y con `catch → null` a propósito: en este proyecto el código
   * desplegado puede ir POR DELANTE de las migraciones, así que seleccionar `refrescado_en` en la
   * consulta principal tumbaría la bandeja entera en el hueco entre un deploy y su migración.
   * Sin medición se devuelve `null` — que la pantalla declara como "sin medir", nunca como fresco.
   *
   * Pública desde `[CGA-A.61]`: la reposición por sucursal lee la MISMA frescura, no una parecida.
   */
  async frescuraCaja(trx: Knex.Transaction): Promise<string | null> {
    // [CG.22.4] La edad sale del LATIDO, no de una columna del matview.
    //
    // Antes se leía `max(refrescado_en)` de `analytics.mv_caja_movimientos`, y esa columna tuvo
    // que retirarse: al cambiar en cada pasada hacía que `REFRESH ... CONCURRENTLY` viera el
    // 100 % de las filas como distintas y reescribiera la tabla entera cada minuto — 12,294
    // DELETE+INSERT para 0 cambios reales y 12.3 GB de WAL por día.
    //
    // `analytics.cron_run_log` es la fuente correcta y no un reemplazo de apuro: es append-only,
    // la escribe el trigger `trg_cron_run_log`, y **sólo registra estados terminales** (su propio
    // comentario: "'running' es un estado, no un hecho consumado"). Verificado en prod: 1,411
    // filas para `mv_caja_refresh`, todas `ok`; sin RLS; `app_runtime` puede leerla; y el índice
    // `ix_crl_job (tenant_id, job_key, finished_at DESC)` la resuelve en 4 páginas / 0.045 ms.
    //
    // ⛔ [OPS-AUD.11.4] Ya NO es `mv_caja_refresh`: la cola dejó de ser materializada y se
    // mantiene por trigger al escribir `kdm1` (ADR-104). El dato tiene la edad del carril que
    // escribe `kdm1` — `ods_live_caja`, que cierra un `ok` cada 10 s.
    //
    // `[CGA-A.66]` La consulta vive en `caja-relevo.ts`: el Cuadre publica la MISMA edad.
    return frescuraCaja(trx, this.tenantCtx.requireTenantId());
  }

  async movimientosPendientes(q: {
    tipo?: string; caja?: string; sucursal?: string; from?: string; to?: string; search?: string; limit?: number;
    /** `[CGA11Y-O3b]` El grupo elegido en la tira de accesos (`U-A-5`, `X-D-26`, `D-23-1`…). */
    doc_tipo?: string;
  }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
    return this.tk.run(async (trx) => {
      const { relevo, controlSaldo, saldados, desde, filtrosCon } = await this.universoDeLaCola(trx, tenantId, q);

      // Lo que la ventana DEJA FUERA se cuenta y se publica. Una bandeja acotada que no dice
      // dónde cortó es indistinguible de una bandeja vacía (ADR-056).
      const atras: Agregado | undefined = await filtrosCon(trx('finance.v_caja_movimientos_pendientes'))
        .where('fecha_valor', '<', desde)
        .count({ n: '*' }).sum({ monto: 'monto' }).first();

      /**
       * ⛔ `[CG.28]` **EL TOPE DE ARRIBA, que faltaba.**
       *
       * La ventana era `fecha_valor >= desde` **sin tope superior**. Una ventana de "los últimos N
       * días" que deja entrar el futuro no es una ventana: los únicos documentos que pasan un
       * filtro de 1 día son justamente **los mal fechados**, porque el ERP captura con una mediana
       * de 3 días de rezago y ningún documento legítimo tiene `fecha_valor` de hoy.
       *
       * Medido en prod el 2026-09-30, con la ventana como está puesta (1 día): la bandeja
       * devolvía **7 filas y las 7 eran las mal fechadas** — 6 `X-D-26` y 1 `U-A-5`, todas de
       * diciembre. O sea que la pantalla por default no mostraba trabajo: mostraba basura.
       *
       * ⚠️ Y no se esconden: se cuentan aparte y viajan en `mal_fechados`. Sacarlas de la lista
       * sin decirlo las volvería invisibles, y alguien tiene que ir a corregirlas EN KEPLER —
       * que es lo único que las saca de verdad (`[CG.25]` las sigue cuando eso pasa).
       */
      const hoy = await this.hoyMx(trx);
      const adelante: Agregado | undefined = await filtrosCon(trx('finance.v_caja_movimientos_pendientes'))
        .where('fecha_valor', '>', hoy)
        .count({ n: '*' }).sum({ monto: 'monto' }).first();

      /**
       * ⭐ `[CGA11Y-O3a]` LOS CONTEOS POR GRUPO, para la tira de accesos rápidos.
       *
       * Sin esto la pantalla sólo puede contar **las filas que cargó**, y eso ya fue un defecto
       * medido: `[CG.30]` encontró la bandeja publicando «31 de 100» con **1,887** en esa caja y
       * **12,793** en total. *El tamaño de la página no es el trabajo.*
       *
       * El eje es `doc_tipo`, que es el que de verdad separa: `U-A-5` es el depósito de efectivo
       * (el 95% del ingreso), `X-D-26` el pago/egreso (el 92% de la salida), `D-23-1` el cobro de
       * ruta de detalle. ⛔ **NO se usa `origen_tipo`**: en esta vista sale del signo
       * (`signo > 0 ? 'cobro' : 'pago_proveedor'`), así que es un sinónimo de `tipo` y no
       * distingue nada — medido el 2026-10-16.
       *
       * Costo medido contra prod el 2026-10-16: **21 ms**, `HashAggregate` sobre
       * `Index Scan using ix_mv_caja_movimientos_bandeja`, 55 buffers. Es un `GROUP BY` sobre un
       * índice que ya existía, no una consulta nueva que haya que sostener.
       *
       * ⚠️ `conTipo:false`: ver la nota de `filtrosCon`. Y comparte la MISMA ventana que la
       * lista (`desde`..`hoy`), porque un conteo de otro período al lado de la lista es
       * justamente la cifra que no corresponde a lo filtrado.
       */
      const grupos: GrupoPendiente[] = await filtrosCon(trx('finance.v_caja_movimientos_pendientes'), false)
        .where('fecha_valor', '>=', desde)
        .where('fecha_valor', '<=', hoy)
        .select('doc_tipo', 'tipo')
        .count({ n: '*' })
        .sum({ monto: 'monto' })
        .groupBy('doc_tipo', 'tipo');

      let qb = filtrosCon(trx('finance.v_caja_movimientos_pendientes'))
        .where('fecha_valor', '>=', desde)
        .where('fecha_valor', '<=', hoy);

      if (q.to) qb = qb.where('fecha_valor', '<=', q.to);
      if (q.search) {
        // `%` y `_` escapados: sin esto, buscar "100%" devuelve TODO y la persona cree que filtró.
        const s = `%${String(q.search).trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        // `[CG.116]` El importe entra al mismo OR: lo que el papel trae grande es el monto.
        const m = montoBuscado(q.search);
        // `[CGA-A.59]` Por ruta y por sucursal de origen, igual que el libro.
        const ruta = rutaBuscada(q.search);
        const servidores = codigosDeSucursalBuscada(q.search);
        qb = qb.where((b: Knex.QueryBuilder) => {
          b.whereRaw(`beneficiario ILIKE ? ESCAPE '\\'`, [s])
            .orWhereRaw(`entidad_code ILIKE ? ESCAPE '\\'`, [s])
            .orWhereRaw(`concepto ILIKE ? ESCAPE '\\'`, [s])
            .orWhereRaw(`folio ILIKE ? ESCAPE '\\'`, [s])
            // CS.3.9 — el mismo buscador universal cae acá (por confirmar): folio/doc de Kepler.
            .orWhereRaw(`origen_ref ILIKE ? ESCAPE '\\'`, [s])
            .orWhereRaw(`doc_tipo ILIKE ? ESCAPE '\\'`, [s])
            .orWhereRaw(`ruta ILIKE ? ESCAPE '\\'`, [s]);
          if (ruta) b.orWhereRaw(`ruta ~ ?`, [`(^|[^0-9])ruta_${ruta}($|[^0-9])`]);
          for (const c of servidores) b.orWhereRaw(`split_part(sucursal, '-', 1) = ?`, [c]);
          agregaMonto(b, 'monto', m);
        });
      }
      /**
       * ⛔ `[CG.30]` **CUÁNTOS HAY DE VERDAD dentro de la ventana.**
       *
       * El subtítulo decía *«31 de 100 se confirman de un clic»* y ese **100 era el `limit` de
       * esta consulta**, no el trabajo pendiente. Medido en prod el 2026-10-05: en la caja
       * general hay **1,887** y en total **12,793**. La persona leía *«llevo 31 de 100»* —31 %—
       * cuando el avance real es **0.24 %**.
       *
       * Y el dato correcto ya estaba en la misma pantalla, dos centímetros a la derecha: el
       * selector dice `CAJA GENERAL (1887)`. La pantalla se contradecía a sí misma a simple vista.
       *
       * Se clona el query ANTES de `orderBy`/`limit` para que el conteo respete **los mismos
       * filtros y el mismo `search`**: un total que no corresponde a lo filtrado es otra forma de
       * mentir, más difícil de ver.
       */
      const totalRow: any = await qb.clone().clearOrder().count({ n: '*' }).first();
      const total = Number(totalRow?.n ?? 0);

      /**
       * ⭐ `[CGA-A.49]` **El total, partido en sus dos colas — con el más viejo de cada una.**
       *
       * La campana y «Mi trabajo» miden la cola DEL LIBRO (`cajaColaDelLibroSql`: desde el primer
       * corte). Esta bandeja además trae el rezago de la era Control (`[CGA-A.44]`). Sin partirlo,
       * la responsable ve «54» en «Mi trabajo» y «106» acá y no sabe cuál es el bueno: los dos lo
       * son, y la suma tiene que verse. Mismos filtros y mismo `search` que `total` (se clona `qb`),
       * así que `del_libro + rezago_control = total` por construcción.
       */
      type Parte = { n: number; monto: number; mas_viejo: string | null };
      let cola: { del_libro: Parte; rezago_control: Parte } | null = null;
      if (relevo) {
        const partes: Array<{ del_libro: boolean; n: unknown; monto: unknown; mas_viejo: string | null }> = await qb.clone().clearOrder()
          .select(trx.raw('(fecha_valor >= ?::date) AS del_libro', [relevo]),
            trx.raw(`to_char(min(fecha_valor), 'YYYY-MM-DD') AS mas_viejo`))
          .count({ n: '*' }).sum({ monto: 'monto' })
          .groupByRaw('1');
        const parte = (libro: boolean): Parte => {
          const p = partes.find((x) => Boolean(x.del_libro) === libro);
          return { n: Number(p?.n ?? 0), monto: Number(Number(p?.monto ?? 0).toFixed(2)), mas_viejo: p?.mas_viejo ?? null };
        };
        cola = { del_libro: parte(true), rezago_control: parte(false) };
      }

      const rows = await qb
        // ⛔ CG.23.1 — El orden salía INVERSO para lo que la bandeja es: una cola de trabajo.
        //
        // Era `fecha_valor DESC, doc_tipo ASC, folio DESC`. Con la ventana en **1 día** TODAS las
        // filas comparten `fecha_valor`, así que el criterio que mandaba de verdad era el
        // segundo: `doc_tipo ASC` — un orden **alfabético**, que no tiene nada que ver con el
        // tiempo. Un movimiento recién llegado no aparecía arriba: caía al fondo de su grupo de
        // doc_tipo (`U-A-5` ordena antes que `X-D-26`), o sea justo donde nadie está mirando.
        //
        // Ahora manda la CAPTURA (`kdm1.c68`: cuándo Kepler lo registró), que es lo más cerca de
        // "cuándo llegó" que da la fuente — `fecha_valor` es cuándo VALE el dinero, que para una
        // cola de trabajo es otra pregunta. `doc_tipo` baja a desempate.
        //
        // `NULLS LAST`: sin él, un `c68` vacío se iría al tope en DESC y una fila SIN fecha de
        // captura encabezaría la bandeja como si fuera la más nueva.
        //
        // El orden queda TOTAL a propósito (`clave_banco` al final): sin desempate estable no se
        // puede demostrar que una optimización posterior no movió filas de lugar.
        .orderByRaw('fecha_captura DESC NULLS LAST, fecha_valor DESC, folio DESC, doc_tipo ASC, clave_banco ASC')
        .limit(limit)
        // ⛔ `[CGA-A.15c]` `ruta` faltaba acá. `[CGA-A.15]` la agregó a la vista y la pantalla ya
        // la pintaba, pero este SELECT nunca la pidió: el dato moría en el servidor y la bandeja
        // mostraba «Caja 1-48» —el corte de la camioneta— en vez de la ruta, en 103 de 103 cobros
        // de camioneta (medido 2026-10-23).
        .select('origen_ref', 'tipo', 'origen_tipo', 'clave_banco', 'caja_nombre', 'sucursal',
          'doc_tipo', 'folio', 'fecha_valor', 'entidad_code', 'beneficiario', 'concepto', 'metodo', 'monto', 'ruta');

      const conCuenta = await this.resolverCuentas(trx, tenantId, rows);
      // CS.3.6 — el motor UNE solo: a cada pendiente de Kepler le pega su match del cajero (CAOS),
      // para que su arqueo se autorellene con el efectivo que la máquina ya contó. CAOS no se
      // captura aparte; se ADJUNTA al movimiento de Kepler.
      const conCaos = await this.emparejarCaos(trx, tenantId, conCuenta);
      // CS.3.13 — a cada cobro le marcamos si su cliente es de CRÉDITO (para auto-rellenar «venta a
      // crédito» en la captura, siempre editable). La condición sale de `analytics.v_cliente_credito`.
      const conCredito = await this.marcarClientesCredito(trx, conCaos);
      // `[CGA-A.71]` A cada pendiente, la captura del libro que YA lo trae por otro camino (un depósito de
      // CAOS sin documento declarado, otra llave). Se marca, no se esconde: confirmarlo lo metería dos veces.
      const conLibro = await this.marcarYaEnLibro(trx, tenantId, conCredito);
      // CG — los documentos POR PAGAR que caen FUERA del efectivo inferido: gastos (XA1001) y
      // órdenes de entrada (XA2001).
      //
      // ⭐ `[CG.145]` Con término de búsqueda es la RED (cualquier documento, pagado o no). Sin él
      // ya no es una lista vacía: es **la cola de gastos que siguen debiéndose** (`gastosPorPagar`,
      // filtrada por el saldo del cargo). Antes, un gasto sólo aparecía si alguien acertaba a
      // escribir su nombre — y lo que hay que buscar para verlo, para quien paga, no existe.
      // ⛔ `[CG.145]` El tope de la cola es PROPIO (`COLA_GASTOS_MAX`), no el `limit` de la página de
      // movimientos. Medido el 2026-12-01: con `Math.min(limit, 100)` la página llegaba hasta el
      // 3-nov y **el vale que originó este trabajo —del día anterior— quedaba fuera**: una cola
      // ordenada por antigüedad y topada esconde justo lo que acaba de entrar.
      const colaGastos = q.search ? null : await this.gastosPorPagar(trx, tenantId, COLA_GASTOS_MAX);
      const pagables = colaGastos
        ? colaGastos.filas
        : await this.buscarPagables(trx, tenantId, String(q.search), Math.min(limit, 100));
      // `[CG.147]` El efectivo autorizado de las últimas 2 semanas que NO está en este libro.
      // Mismo criterio que la cola: sin término de búsqueda (con búsqueda la pregunta es otra).
      const efectivoFuera = q.search ? null : await this.gastosEfectivoFueraDelLibro(trx, tenantId);
      return {
        rows: conLibro, pagables, limit, has_more: rows.length === limit,
        /**
         * ⭐ `[CG.145]` El universo de la cola de gastos por pagar, para que la pantalla no tome
         * el tamaño de la página por el trabajo. `null` cuando hubo búsqueda: ahí `pagables` es
         * la red (cualquier documento, pagado o no), que es otra pregunta y no tiene este total.
         */
        pagables_cola: colaGastos
          ? { total: colaGastos.total, monto: colaGastos.monto, dias: colaGastos.dias,
              // `[CG.150]` El conteo y el MONTO de los de la Suite, para que el botón «Tu jornada»
              // pueda nombrarlos sin tomar prestado el dinero de la cola entera.
              de_la_suite: colaGastos.de_la_suite, monto_de_la_suite: colaGastos.monto_de_la_suite }
          : null,
        /**
         * ⭐ `[CG.147]` El gasto en efectivo de las últimas 2 semanas que no está en este libro,
         * con su porqué. `null` cuando hubo búsqueda: ahí la pregunta es otra y un total parcial
         * se leería como el universo.
         */
        efectivo_fuera_del_libro: efectivoFuera,
        // `[CGA-A.71]` Cuántas de las DEVUELTAS ya están en el libro por otro camino (mismo alcance que `confirmables`).
        ya_en_libro: conLibro.filter((r) => r.ya_en_libro).length,
        // ⭐ CG.22.3 — DE CUÁNDO es este dato. La lista sale de `analytics.mv_caja_movimientos`,
        // materializado por costo (415 ms → 0.4 ms, medido). Un matview que dejó de refrescarse
        // no da error: sirve la foto vieja, y una bandeja de caja congelada se lee como "no hay
        // trabajo pendiente". Por eso la edad viaja CON el dato y la pantalla la declara.
        datos_al: await this.frescuraCaja(trx),
        // Cuántas de las que se ven se pueden confirmar sin tocar nada. Sin este número, una lista
        // llena de filas no confirmables se lee igual que una lista lista para un clic (ADR-056).
        //
        // ⚠️ `confirmables` es sobre las filas DEVUELTAS, no sobre `total`, y la pantalla tiene que
        // decirlo así. Saberlo del universo exigiría correr `resolverCuentas` sobre las 12,793
        // (mapa de rutas + reglas + contra-cuenta + conceptos, varias consultas por página):
        // extrapolar el porcentaje de la página sería inventar un número — justo lo que ADR-056
        // prohíbe. Se publica lo medido y se declara su alcance.
        confirmables: conCuenta.filter((r: any) => r.confirmable).length,
        // `[CG.30]` El universo dentro de la ventana, con los mismos filtros. Es el número que el
        // subtítulo tiene que decir; `rows.length` es cuánto cupo en la página.
        total,
        desde,
        ventana_dias: q.from || relevo ? null : CAJA_VENTANA_DIAS,
        // `[CGA-A.43]` De dónde sale `desde`: lo pidió la pantalla, es el primer corte del libro, o
        // es la ventana de siempre (no hay libro todavía). La pantalla lo dice con estas palabras.
        desde_motivo: (q.from ? 'pedido' : relevo ? 'relevo' : 'ventana') as 'pedido' | 'relevo' | 'ventana',
        // `[CGA-A.44]` El primer corte del libro, y cuántos documentos de la era Control se quitaron
        // por estar ya saldados en el Control. `control_ruta_disponible:false` = no se pudieron leer
        // los cobros de camioneta, y ésos se dejaron VISIBLES (lado seguro).
        relevo,
        saldados_por_control: saldados.length,
        control_ruta_disponible: controlSaldo.ruta_disponible,
        // `[CGA-A.49]` `null` = no hay libro todavía (no hay en qué partir).
        cola,
        // El rezago histórico, DECLARADO. No es trabajo del día: es una decisión de hasta dónde
        // se migra lo que el Access ya registró. Que se vea evita que alguien crea que no existe.
        fuera_de_ventana: { movimientos: Number(atras?.n ?? 0), monto: Number(atras?.monto ?? 0) },
        // `[CG.28]` Los que el ERP fechó adelante de hoy. Fuera de la lista, pero NUNCA callados:
        // no son trabajo de caja, son un error de captura de Kepler que alguien tiene que ir a
        // corregir allá.
        mal_fechados: { movimientos: Number(adelante?.n ?? 0), monto: Number(adelante?.monto ?? 0) },
        /**
         * ⭐ `[CGA11Y-O3a]` Los conteos por grupo, para que la tira de accesos no tenga que
         * contar las filas que cargó. Van **ordenados por volumen**: la pantalla pinta los
         * accesos en el orden que recibe, y el grupo con más trabajo tiene que ir primero.
         *
         * ⚠️ `numeric` de Postgres llega como STRING por JSON: se convierte acá, no en la
         * pantalla. Sin esto el monto se concatena en vez de sumarse — el gotcha que
         * `DESIGN.md` llama «dinero con Number() antes de formatear».
         */
        grupos: grupos
          .map((g: GrupoPendiente) => ({
            doc_tipo: String(g.doc_tipo ?? ''),
            tipo: String(g.tipo ?? ''),
            movimientos: Number(g.n ?? 0),
            monto: Number(g.monto ?? 0),
          }))
          .sort((a, b) => b.movimientos - a.movimientos),
      };
    });
  }

  /**
   * ⭐⭐ `[CGA-A.19]` **¿Cuántos movimientos de la cola tienen su cuenta de Kepler? — sobre TODO el
   * universo, no sobre la página.**
   *
   * Edgar, 2026-10-23: *«hay que hacer que el 100 % tenga una cuenta de Kepler ligada, y además un
   * sistema de configuración en caso hipotético que alguna no lo tenga»*. Para afirmar «100 %» hay
   * que contar el universo: `confirmables` de la bandeja cuenta sólo las filas devueltas, y su
   * propio comentario explica por qué no extrapola. Desde `[CGA-A.43]` la cola arranca en el primer
   * corte del libro (~620 movimientos medidos), y correr el resolvedor sobre todos ya cabe.
   *
   * ⛔ Hay un TOPE. Si el universo lo pasa, la respuesta lo dice (`truncado: true`) y las cifras son
   * de las primeras N filas — nunca se publica un «100 %» de un universo que no se terminó de medir.
   *
   * Lo que devuelve, en tres estados excluyentes que suman el universo:
   *   · `con_cuenta`       — cuenta Y concepto: se confirma de un clic (o lo frena sólo la fecha);
   *   · `falta_concepto`   — la cuenta está, falta elegir el concepto entre los de esa cuenta;
   *   · `sin_cuenta`       — nadie sabe con qué cuenta va: se declara en «Cuentas de Kepler».
   */
  async coberturaCuentasKepler(q: { caja?: string; sucursal?: string }): Promise<CoberturaCuentasKepler> {
    const tenantId = this.tenantCtx.requireTenantId();
    const t0 = Date.now();
    const TOPE = 3000;
    return this.tk.run(async (trx) => {
      const { desde, filtrosCon } = await this.universoDeLaCola(trx, tenantId, { caja: q.caja, sucursal: q.sucursal });
      const hoy = await this.hoyMx(trx);
      const filas = await filtrosCon(trx('finance.v_caja_movimientos_pendientes'))
        .where('fecha_valor', '>=', desde)
        .where('fecha_valor', '<=', hoy)
        // El mismo orden total que la bandeja: si el tope corta, corta lo mismo que la persona ve último.
        .orderByRaw('fecha_captura DESC NULLS LAST, fecha_valor DESC, folio DESC, doc_tipo ASC, clave_banco ASC')
        .limit(TOPE + 1)
        .select('origen_ref', 'tipo', 'clave_banco', 'sucursal', 'doc_tipo', 'folio', 'fecha_valor',
          'entidad_code', 'beneficiario', 'concepto', 'monto', 'ruta');
      const truncado = filas.length > TOPE;
      const resueltas = (await this.resolverCuentas(trx, tenantId, filas.slice(0, TOPE))) as FilaConCuenta[];

      const dinero = (n: number) => Number(n.toFixed(2));
      const porFuente = new Map<string, { movimientos: number; monto: number }>();
      const sinCuenta = new Map<string, {
        entidad_code: string | null; beneficiario: string | null; tipo: string; doc_tipos: Set<string>;
        movimientos: number; monto: number; motivo_texto: string | null; mas_viejo: string;
      }>();
      let conCuenta = 0; let faltaConcepto = 0; let montoCon = 0; let montoFalta = 0; let montoSin = 0;
      for (const r of resueltas) {
        const monto = Number(r.monto) || 0;
        if (r.kepler_cuenta && r.kepler_concepto) {
          conCuenta += 1; montoCon += monto;
          const k = String(r.cuenta_fuente ?? 'sin_fuente');
          const p = porFuente.get(k) ?? { movimientos: 0, monto: 0 };
          p.movimientos += 1; p.monto += monto; porFuente.set(k, p);
        } else if (r.kepler_cuenta) {
          faltaConcepto += 1; montoFalta += monto;
        } else {
          montoSin += monto;
          // Se agrupa por ENTIDAD: es lo que se declara, una vez, para todos sus movimientos.
          const k = String(r.entidad_code ?? `sin-entidad|${r.beneficiario ?? ''}`);
          const g = sinCuenta.get(k) ?? {
            entidad_code: r.entidad_code ?? null, beneficiario: r.beneficiario ?? null, tipo: r.tipo,
            doc_tipos: new Set<string>(), movimientos: 0, monto: 0, motivo_texto: r.motivo_texto ?? null,
            mas_viejo: diaDe(r.fecha_valor),
          };
          g.doc_tipos.add(String(r.doc_tipo)); g.movimientos += 1; g.monto += monto;
          const f = diaDe(r.fecha_valor); // node-pg trae `date` como Date: String() daría «Fri Oct 23».
          if (f < g.mas_viejo) g.mas_viejo = f;
          sinCuenta.set(k, g);
        }
      }
      const universo = resueltas.length;
      const sin = universo - conCuenta - faltaConcepto;
      return {
        desde, hasta: hoy, universo, truncado, tope: TOPE,
        con_cuenta: { movimientos: conCuenta, monto: dinero(montoCon) },
        falta_concepto: { movimientos: faltaConcepto, monto: dinero(montoFalta) },
        sin_cuenta: { movimientos: sin, monto: dinero(montoSin) },
        por_fuente: [...porFuente.entries()]
          .map(([fuente, p]) => ({ fuente, movimientos: p.movimientos, monto: dinero(p.monto) }))
          .sort((a, b) => b.movimientos - a.movimientos),
        sin_cuenta_por_entidad: [...sinCuenta.values()]
          .map((g) => ({ ...g, doc_tipos: [...g.doc_tipos].sort(), monto: dinero(g.monto) }))
          .sort((a, b) => b.monto - a.monto),
        // La edad de la foto que se midió: la misma que declara la bandeja (ADR-056).
        datos_al: await this.frescuraCaja(trx),
        medido_ms: Date.now() - t0,
      };
    });
  }

  /**
   * CG — El BUSCADOR suma, además de los movimientos de caja de Kepler, los documentos POR PAGAR
   * que caen FUERA del efectivo inferido (`v_caja_movimientos_pendientes` = `c45='0011'`): los
   * **gastos (`XA1001`)** y **órdenes de entrada (`XA2001`)**, ambos vivos en
   * `analytics.expense_documents`. Es la red para lo que no está en la cola normal — por eso sólo
   * responde con término de búsqueda, nunca en la lista por default.
   *
   * Devuelve la MISMA forma que un pendiente de caja (para pintarlos en el mismo buscador,
   * rotulados con `pagable_label`). El monto es el importe del documento como PREFILL; al capturar,
   * `origen_tipo` es `'gasto'`/`'orden_entrada'` (NO ancla: el monto real sale del arqueo) y el
   * candado `ux_cash_ledger_origen_vivo (origen_tipo, origen_ref)` garantiza captura única.
   *
   * `analytics.expense_documents` NO tiene RLS (vista sobre el ODS) → filtro de tenant explícito.
   * ⛔ Ni un `?` en el subquery de exclusión: knex lo tomaría como binding (ya costó una columna en
   * `20260819220000`). Se guarda con `to_regclass` para entornos sin la vista (idempotente).
   */
  /**
   * ⭐⭐ `[CG.145]` **Los gastos que ESPERAN pago, en la cola por default** — sin que nadie tenga
   * que adivinar un término de búsqueda.
   *
   * Edgar, 2026-12-01, sobre su propio vale (`0000154`, $960, Yurécuaro): *«¿por qué mi gasto no
   * sale en caja-general?… el pago se hace desde caja-general, es por eso que tiene que salir ahí,
   * para que lo puedan pagar»*. Y tenía razón en que ya estaba armado: `buscarPagables` encontraba
   * su gasto perfectamente — **pero sólo si alguien lo escribía en el buscador**. Un gasto que hay
   * que buscar por nombre para que aparezca es, para quien paga, un gasto que no existe.
   *
   * ── Lo que obliga a que NO sea `buscarPagables` sin el `search` ─────────────────────────────
   * Medido en prod el 2026-12-01: los `XA1001` fuera del libro son **11,698 documentos, $86.2 M**.
   * Volcarlos sería cambiar una lista vacía por un muro. La cola de verdad es otra pregunta: **qué
   * sigue DEBIÉNDOSE**, y eso lo dice el saldo del cargo en la cuenta por pagar (`kdxe.c20`), no el
   * documento. Con ese filtro son **384 en 60 días, $2,025,402.34 con impuestos**.
   *
   * ⛔ **El saldo manda, nunca la suma de `kdxf`**: el ODS no ve los DELETE de Kepler y las
   * aplicaciones se acumulan rancias (GOTCHAS §22). Medido el mismo día: un vale de $3,000 traía
   * dos aplicaciones de $3,000 y su cargo seguía entero.
   *
   * ── Por qué arranca por `kdxe` y no por la vista ────────────────────────────────────────────
   * `analytics.expense_documents` es una VISTA sobre `kdm1` con su contabilidad: filtrarla entera
   * costaba **5,545 ms**. Arrancando por los cargos abiertos (`kdxe` tiene 62,720 filas y 1,349
   * cargos de gasto abiertos) y buscando después su documento: **71 ms**. Misma respuesta, 78×.
   *
   * ── Los dos controles, ejercidos contra prod ────────────────────────────────────────────────
   *  · **Positivo:** el gasto `0000132` de la 04 sale, con su acreedor `GV005`, su saldo de $960 y
   *    su solicitud `0000154`.
   *  · **Negativo:** el gasto `0009959` de la 00, **ya pagado**, NO sale.
   *
   * El monto es el **saldo** (lo que falta pagar), no el importe del documento: un gasto pagado a
   * medias debe a la caja lo que queda, no lo que costó. Los dos viajan con impuestos, como todo
   * lo que Kepler guarda en esta cuenta.
   */
  private async gastosPorPagar(trx: Knex.Transaction, tenantId: string, limit: number, dias = 60) {
    const CTE = `
      WITH abiertos AS (
        SELECT x.sucursal, btrim(x.c6) AS folio, x.c20::numeric AS saldo
          FROM kepler_ods.kdxe x
         WHERE x.c3 = 'A' AND x.c4 = 10 AND x.c5 = 1 AND x.c20::numeric > 0
      )
      SELECT count(*)::int AS n, coalesce(sum(a.saldo), 0)::float8 AS monto
        FROM abiertos a
        JOIN kepler_ods.kdm1 m
          ON m.sucursal = a.sucursal AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c5 = 1
         AND btrim(m.c6) = a.folio AND btrim(m.c43) <> 'C'
       WHERE m.c9::date > current_date - ?::int
         AND NOT EXISTS (
           SELECT 1 FROM finance.cash_ledger l
            WHERE l.tenant_id = ? AND l.origen_tipo = 'gasto'
              AND l.origen_ref = a.sucursal || '|XA1001|' || a.folio
              AND l.deleted_at IS NULL AND l.estado <> 'cancelado')`;
    // ⛔ `[CG.145]` El UNIVERSO, aparte de la página. La pantalla pide 100 y en 60 días hay 384: un
    // conteo que dijera «100» sería una lista topada haciéndose pasar por completa (`[CG.30]` ya
    // midió ese defecto en la otra bandeja: publicaba «31 de 100» teniendo 12,793).
    const tot = await trx.raw(CTE, [dias, tenantId]);
    /**
     * ⭐⭐ `[CG.149]` **Los gastos que nacieron en la Suite van ADELANTE.**
     *
     * Edgar, 2026-12-05: *«todos los gastos generados en suite y se pagan en efectivo no aparecen
     * en la caja general»* → y, con el mecanismo ya medido, *«los de suite que salten al frente»*.
     *
     * ── El defecto, medido contra prod ese día ─────────────────────────────────────────────────
     * La cola **no los escondía por un tope**: `COLA_GASTOS_MAX` es 500 y la cola tiene **345**, así
     * que los **54** de la Suite SÍ venían en la respuesta. Los escondía el **orden**: con
     * `ORDER BY m.c9::date ASC`, lo que la Suite acaba de escribir es por definición lo más nuevo y
     * cae al fondo. Medido: su mejor posición era la **143 de 345**. Para alcanzar el gasto que
     * acabás de autorizar había que pasar **142 renglones más viejos**.
     *
     * ⛔ Y por eso NO se arregla subiendo el tope ni volteando el orden entero: «del más viejo
     * primero» es correcto para pagar una deuda y está puesto a propósito. Lo que cambia es que
     * **la Suite sabe cuáles son suyos** —tiene el folio del `XA` que ella misma escribió— y eso
     * es un criterio que la cola no tenía cómo conocer. El resto de la cola conserva su orden.
     *
     * ── La llave, y por qué DISTINCT ──────────────────────────────────────────────────────────
     * `expense_proofs.kepler_expense_folio` es el `XA1001` que escribió **nuestro** escritor
     * (vivo desde el 2026-11-19; 168 documentos al 2026-12-05). Va en un CTE con `DISTINCT` y se
     * ata con `LEFT JOIN`: un `JOIN` pelado multiplicaría la cola si dos comprobantes llegaran a
     * compartir folio, y una cola inflada se lee como más deuda de la que hay.
     *
     * ⭐ **Sólo del 1-dic en adelante** (`COLA_SUITE_DESDE`, pedido de Edgar el mismo día): el
     * escritor arrancó el 19-nov pero sus primeros once días fueron 17 documentos de ensayo. Ver
     * la constante para la medición que lo sostiene.
     *
     * ⭐⭐ **Y sólo los que se pagan en EFECTIVO** (Edgar, el mismo día: *«recuerda que sólo lo que
     * se pague en efectivo»*). Es la corrección que hace honesto el salto: esta cola se paga desde
     * la caja, y un gasto que la Suite marcó `transferencia` o `tarjeta` no sale de ahí. Medido el
     * 2026-12-05 sobre los que saltaban al frente: **55 de 107 eran de efectivo** ($739,710.35 con
     * impuestos) — los otros 52 eran **26 tarjeta · 21 transferencia · 4 cheque · 1 otro**, y le
     * ganaban el lugar, en la cola del efectivo, a deuda que sí se paga con billetes.
     *
     * ⚠️ El filtro va sobre la marca de la Suite, **no sobre la cola**: el resto de los renglones
     * sigue entrando como siempre (la cola nunca supo de `forma_pago`, y acotarla entera sería
     * esconder deuda que hoy se ve). Lo que `forma_pago` decide es **quién salta**, no quién está.
     *
     * ⛔ El orden de los `?` es el del TEXTO, no el de la lógica: `tenant` → `desde` (los dos del
     * CTE suite) → `dias` → `tenant` (NOT EXISTS) → `limit`. Un parámetro de más corre todos los
     * demás de lugar y el filtro de tenant deja de ser el tenant — es la lección de `[CG.148]`.
     */
    const rows = await trx.raw(`
      WITH suite AS (
        SELECT DISTINCT btrim(p.sucursal) AS sucursal, btrim(p.kepler_expense_folio) AS folio
          FROM finance.expense_proofs p
         WHERE p.tenant_id = ? AND p.kepler_expense_folio IS NOT NULL
           AND p.kepler_expense_at >= ?::date
           AND p.forma_pago = 'efectivo'
      ),
      abiertos AS (
        SELECT x.sucursal, btrim(x.c6) AS folio, btrim(x.c2) AS acreedor, x.c20::numeric AS saldo
          FROM kepler_ods.kdxe x
         WHERE x.c3 = 'A' AND x.c4 = 10 AND x.c5 = 1 AND x.c20::numeric > 0
      )
      SELECT a.sucursal, a.folio, a.acreedor, a.saldo,
             m.c9::date AS fecha,
             NULLIF(btrim(m.c32), '') AS beneficiario,
             NULLIF(btrim(m.c24), '') AS concepto,
             btrim(m.c39) AS solicitud,
             (s.folio IS NOT NULL) AS de_la_suite
        FROM abiertos a
        JOIN kepler_ods.kdm1 m
          ON m.sucursal = a.sucursal AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c5 = 1
         AND btrim(m.c6) = a.folio AND btrim(m.c43) <> 'C'
        LEFT JOIN suite s ON s.sucursal = a.sucursal AND s.folio = a.folio
       WHERE m.c9::date > current_date - ?::int
         AND NOT EXISTS (
           SELECT 1 FROM finance.cash_ledger l
            WHERE l.tenant_id = ? AND l.origen_tipo = 'gasto'
              AND l.origen_ref = a.sucursal || '|XA1001|' || a.folio
              AND l.deleted_at IS NULL AND l.estado <> 'cancelado')
       ORDER BY (s.folio IS NOT NULL) DESC, m.c9::date ASC, a.saldo DESC
       LIMIT ?`, [tenantId, COLA_SUITE_DESDE, dias, tenantId, limit]);
    // Misma forma que un pendiente de caja: la pantalla lo abre con el mismo `capturarDesde()`.
    const filas = (rows.rows as FilaGastoPorPagar[]).map((r) => ({
      origen_ref: `${r.sucursal}|XA1001|${r.folio}`,
      tipo: 'gasto', origen_tipo: 'gasto',
      sucursal: r.sucursal, doc_tipo: 'XA1001', folio: r.folio,
      fecha_valor: ymd(r.fecha) || '',
      beneficiario: r.beneficiario, concepto: r.concepto,
      monto: Number(r.saldo),
      // `[CG.149]` El rótulo DICE de dónde viene: quien paga ve de un vistazo cuáles nacieron
      // adentro (y por eso saltaron al frente) y cuáles se capturaron directo en Kepler.
      pagable_label: r.de_la_suite ? 'Gasto · Suite' : 'Gasto',
      de_la_suite: !!r.de_la_suite,
      clave_banco: '', caja_nombre: null, entidad_code: r.acreedor, metodo: null,
      confirmable: false, kepler_cuenta: null, kepler_concepto: null,
      motivo: 'sin_cuenta' as const,
      motivo_texto: 'Gasto autorizado que sigue debiéndose: elige la cuenta contable y cuenta el efectivo que se entrega.',
    }));
    /**
     * `[CG.149]` Cuántos de los que van al frente nacieron en la Suite. ⛔ Se cuenta sobre las
     * filas DEVUELTAS, no sobre el universo: `tot` mide la cola entera y no sabe de esta marca,
     * así que publicar su total acá diría un número que esta lista no sostiene.
     */
    const deLaSuite = filas.filter((f) => f.de_la_suite).length;
    /**
     * ⛔⛔ `[CG.150]` **El monto de la Suite se SUMA aparte, y por eso existe este campo.**
     *
     * `monto` es el de la cola ENTERA. Rotular «N de la Suite · $monto» con él publicaría el
     * dinero de las 353 filas bajo el nombre de 65: medido el 2026-12-06, $2,802,167.17 contra $833,951.60, o sea 3.4 veces de más
     * . Un monto que no es de lo que su
     * rótulo nombra es la ley 0 del estándar rota, y acá además mueve a pagar lo que no toca.
     *
     * ⭐ **Con impuestos**, como `monto`: los dos salen del mismo `kdxe.c20`, que es el saldo
     * abierto del cargo tal como Kepler lo lleva. La plantilla ya lo dice con esas palabras y
     * este campo no cambia la base — si algún día cambiara, el rótulo cambia con él.
     *
     * ⚠️ Igual que `de_la_suite`, se mide sobre las filas DEVUELTAS y no sobre el universo: la
     * consulta del total no conoce esta marca, y afirmar un universo que no se midió es lo que
     * ADR-056 manda declarar en vez de rellenar.
     */
    const montoDeLaSuite = filas.filter((f) => f.de_la_suite)
      .reduce((s, f) => s + Number(f.monto ?? 0), 0);
    return {
      filas, total: Number(tot.rows[0]?.n ?? 0), monto: Number(tot.rows[0]?.monto ?? 0), dias,
      de_la_suite: deLaSuite, monto_de_la_suite: Number(montoDeLaSuite.toFixed(2)),
    };
  }

  /**
   * ⭐⭐ `[CG.147]` **El efectivo que SALIÓ por un gasto autorizado y no está en este libro.**
   *
   * Edgar, 2026-12-04: *«necesito que en caja general salgan los XA de /finanzas/aprobacion-gastos:
   * todo gasto autorizado y se paga en efectivo debe aparecer aquí… pero sólo de dos semanas para
   * acá»*.
   *
   * ── Por qué NO alcanzaba `gastosPorPagar()` ─────────────────────────────────────────────────
   *
   * Aquélla pregunta **a Kepler** quién sigue debiendo (`kdxe.c20 > 0`), así que un gasto deja de
   * verse en el instante en que alguien lo salda allá — se haya o no registrado la salida de
   * efectivo acá. Medido el 2026-12-04 contra prod, gastos en efectivo autorizados de 14 días:
   *
   * | | gastos | importe |
   * |---|---:|---:|
   * | universo (`forma_pago='efectivo'`, `status='validada'`) | **257** | $1,493,907.09 |
   * | ya saldados en Kepler — **se pagaron por fuera** | **152** | **$472,057.76** |
   * | esperando pago (los que `gastosPorPagar` sí muestra) | 70 | $922,695.91 |
   * | sin `XA1001` en Kepler | 27 | $88,807.92 |
   * | sin folio de solicitud (sin llave con Kepler) | 6 | $7,062.00 |
   * | el `XA` está cancelado en Kepler | 2 | $3,283.50 |
   *
   * O sea: **de cada cuatro gastos en efectivo, tres ya no se podían ver desde acá.** A 60 días la
   * misma medición da 922 gastos por $3,555,680.54 saldados por fuera.
   *
   * ── Por qué sale de la SUITE y no de Kepler ─────────────────────────────────────────────────
   *
   * El universo es «lo que se autorizó pagar en efectivo», y eso sólo lo sabe
   * `finance.expense_proofs`: **`forma_pago` no existe en Kepler**. Preguntándole a Kepler primero,
   * los 27 sin documento y los 6 sin solicitud no tendrían por dónde aparecer. Acá Kepler es el
   * TESTIGO del estado, no la fuente del universo.
   *
   * ⛔ **Esto NO es la cola de pagables y no se mezcla con ella.** Ninguna de estas filas se puede
   * capturar hoy: la de `por_pagar` ya vive en `gastosPorPagar()` (y se excluye acá para no
   * contarla dos veces), y las demás describen dinero que YA salió. Meter 187 renglones que no
   * se pueden accionar dentro de una bandeja de trabajo es llenar la cola de ruido.
   *
   * ⚠️ Lo que este corte NO cubre, y la pantalla lo dice: un gasto en efectivo cuyo pago entró al
   * libro **por su `X-D-26`** (la otra puerta) cuenta como «en el libro» sólo si ese pago quedó
   * ligado al gasto en `analytics.v_pago_salda_gasto`. Medido a 60 días: 765 de 1,021 llegaron por
   * ahí, así que la puerta funciona — pero no es la que esta lista mide.
   */
  private async gastosEfectivoFueraDelLibro(trx: Knex.Transaction, tenantId: string, dias = 14) {
    /**
     * ⭐⭐ `[CG.148]` **La segunda puerta, y es por la que entra casi todo.** Hasta el 2026-12-04 este
     * corte sólo preguntaba por la puerta del GASTO (`origen_tipo = 'gasto'`, `origen_ref` con el
     * `XA1001`) y daba por ausente todo lo demás. Medido ese día contra `pg-prod`: por esa puerta
     * entraron **0 de 1,122** gastos en 90 días — **nunca se usó**. El dinero entra por su **pago**
     * (`X-D-26`), y la vista `analytics.v_pago_salda_gasto` (`[CG.146]`) es la que dice qué gasto
     * saldó cada pago.
     *
     * ⛔ **Por eso el rótulo mentía, y mucho.** El aviso decía «no está en este libro» sobre **193
     * renglones / $611,822.93 SIN impuestos**, y **125 de ellos ($504,026.55 sin impuestos — el
     * 82 % del dinero) ya estaban en el libro por su pago**. Afirmar una ausencia que no existe es
     * lo que la ley 0 del estándar prohíbe, y además empuja a «arreglarlo» registrando un
     * movimiento que DUPLICARÍA el pago.
     *
     * ⭐ **Por qué «sin impuestos» y no una suposición** (arbitrado el 2026-12-04): `expense_proofs`
     * tiene UNA sola columna `importe`, sin desglose, así que se cruzó contra el `XA1001` de Kepler
     * —que sí separa IVA— sobre los pares con IVA distinto de cero a 90 días: **50 de 50 coinciden
     * con la base SIN impuestos, 0 con el total con impuestos**. El control discrimina: si la
     * columna trajera el total, los 50 habrían caído del otro lado.
     *
     * ⚠️ La vista es nueva (entró a prod el 2026-12-04). Si no existe —base levantada desde cero,
     * entorno viejo— no se adivina: la rama no se agrega y `liga_medida` sale `false`, para que la
     * pantalla diga «no medido» en vez de volver a contar de más. Medir el entorno y no suponerlo
     * es la lección de `[CG.146]`.
     */
    const ligaMedida = !!(await trx.raw(
      `SELECT to_regclass('analytics.v_pago_salda_gasto') AS t`,
    )).rows[0]?.t;
    const RAMA_POR_SU_PAGO = ligaMedida
      ? `WHEN EXISTS (SELECT 1 FROM analytics.v_pago_salda_gasto v
                       JOIN finance.cash_ledger lp
                         ON lp.tenant_id = ? AND lp.deleted_at IS NULL AND lp.estado <> 'cancelado'
                        AND lp.origen_ref = v.sucursal || '|X-D-26|' || v.pago_folio || '|0011'
                      WHERE v.sucursal = ef.sucursal AND v.gasto_folio = xa.folio)
                                         THEN 'en_el_libro_por_su_pago'`
      : '';
    const SQL = `
      WITH ef AS (
        SELECT p.id, btrim(p.sucursal) AS sucursal, NULLIF(btrim(p.folio_solicitud), '') AS solicitud,
               p.importe, p.fecha_gasto, p.proveedor, p.departamento
          FROM finance.expense_proofs p
         WHERE p.tenant_id = ? AND p.forma_pago = 'efectivo' AND p.status = 'validada'
           AND p.fecha_gasto > current_date - ?::int),
      /**
       * ⛔ DISTINCT ON y no un JOIN pelado: medido el 2026-12-04, **7 solicitudes de 1,073 tienen
       * DOS documentos XA en su misma sucursal**. Sin esto el universo sale inflado y el control de
       * conservación (suma de estados = total) lo caza, pero recién después de publicar el número.
       */
      xa AS (
        SELECT DISTINCT ON (m.sucursal, btrim(m.c39))
               m.sucursal, btrim(m.c39) AS solicitud, btrim(m.c6) AS folio,
               m.c9::date AS fecha, btrim(m.c43) AS cancel,
               NULLIF(btrim(m.c32), '') AS beneficiario, NULLIF(btrim(m.c24), '') AS concepto
          FROM kepler_ods.kdm1 m
         WHERE m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c5 = 1 AND btrim(m.c39) <> ''
         ORDER BY m.sucursal, btrim(m.c39), m.c9 DESC)
      SELECT ef.sucursal, ef.solicitud, ef.importe, ef.fecha_gasto, ef.proveedor, ef.departamento,
             xa.folio, xa.beneficiario, xa.concepto,
             CASE
               WHEN ef.solicitud IS NULL THEN 'sin_solicitud'
               WHEN xa.folio IS NULL     THEN 'sin_documento'
               WHEN xa.cancel = 'C'      THEN 'cancelado'
               WHEN EXISTS (SELECT 1 FROM finance.cash_ledger l
                             WHERE l.tenant_id = ? AND l.origen_tipo = 'gasto'
                               AND l.origen_ref = ef.sucursal || '|XA1001|' || xa.folio
                               AND l.deleted_at IS NULL AND l.estado <> 'cancelado')
                                         THEN 'en_el_libro'
               ${RAMA_POR_SU_PAGO}
               WHEN k.c20 IS NULL        THEN 'sin_cargo'
               WHEN k.c20::numeric > 0   THEN 'por_pagar'
               ELSE                           'pagado_en_kepler'
             END AS estado
        FROM ef
        LEFT JOIN xa ON xa.sucursal = ef.sucursal AND xa.solicitud = ef.solicitud
        LEFT JOIN kepler_ods.kdxe k ON k.sucursal = xa.sucursal AND btrim(k.c6) = xa.folio
             AND k.c3 = 'A' AND k.c4 = 10 AND k.c5 = 1
       ORDER BY ef.fecha_gasto ASC, ef.importe DESC`;
    // ⛔ El `?` de la rama nueva va DESPUÉS del de `en_el_libro` y sólo si la rama se agregó: un
    // parámetro de más corre todos los demás de lugar y el filtro de tenant deja de ser el tenant.
    const res = await trx.raw(SQL, ligaMedida
      ? [tenantId, dias, tenantId, tenantId]
      : [tenantId, dias, tenantId]);
    const todas = res.rows as FilaGastoEfectivo[];

    // El universo entero se declara (es la cifra que contesta «¿cuánto del efectivo autorizado
    // está medido?»); las filas que se PINTAN son sólo las que no están ya en otra lista.
    // `[CG.148]` Estar en el libro por su PAGO es estar en el libro: no se pinta como ausente.
    const YA_ESTA: ReadonlySet<string> = new Set(['en_el_libro', 'en_el_libro_por_su_pago']);
    const fuera = todas.filter((r) => r.estado !== 'por_pagar' && !YA_ESTA.has(String(r.estado)));
    const porEstado: Record<string, { n: number; monto: number }> = {};
    for (const r of todas) {
      const e = String(r.estado);
      porEstado[e] = porEstado[e] ?? { n: 0, monto: 0 };
      porEstado[e].n += 1;
      porEstado[e].monto = Number((porEstado[e].monto + Number(r.importe)).toFixed(2));
    }
    return {
      dias,
      // `[CG.148]` `false` = la vista que liga pago→gasto no existe en esta base, así que la
      // segunda puerta NO se pudo mirar y el faltante está SOBREESTIMADO. Se dice; no se dibuja.
      liga_medida: ligaMedida,
      universo: todas.length,
      universo_monto: Number(todas.reduce((a, r) => a + Number(r.importe), 0).toFixed(2)),
      por_estado: porEstado,
      filas: fuera.map((r) => ({
        sucursal: r.sucursal,
        solicitud: r.solicitud,
        folio: r.folio,
        fecha: ymd(r.fecha_gasto) || '',
        beneficiario: r.beneficiario ?? r.proveedor ?? null,
        concepto: r.concepto ?? null,
        departamento: r.departamento ?? null,
        monto: Number(r.importe),
        estado: r.estado,
      })),
      total: fuera.length,
      monto: Number(fuera.reduce((a, r) => a + Number(r.importe), 0).toFixed(2)),
    };
  }

  private async buscarPagables(trx: Knex.Transaction, tenantId: string, search: string, limit: number) {
    const existe = await trx.raw(`SELECT to_regclass('analytics.expense_documents') AS t`);
    if (!existe.rows[0]?.t) return [];
    const s = `%${search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await trx('analytics.expense_documents as e')
      .where('e.tenant_id', tenantId)
      .whereIn('e.doc_tipo', ['XA1001', 'XA2001'])
      // `[CG.116]` El importe también acá: es el MISMO término del mismo cuadro de búsqueda, y
      // dejar que encuentre por monto en una lista y no en la otra se lee como que no funciona.
      .where((b: Knex.QueryBuilder) => {
        b.whereRaw(`e.beneficiario ILIKE ? ESCAPE '\\'`, [s])
          .orWhereRaw(`e.concepto ILIKE ? ESCAPE '\\'`, [s])
          .orWhereRaw(`e.doc_folio ILIKE ? ESCAPE '\\'`, [s]);
        agregaMonto(b, 'e.importe', montoBuscado(search));
      })
      .whereRaw(`NOT EXISTS (
        SELECT 1 FROM finance.cash_ledger l
         WHERE l.tenant_id = e.tenant_id
           AND l.origen_tipo = CASE WHEN e.doc_tipo = 'XA1001' THEN 'gasto' ELSE 'orden_entrada' END
           AND l.origen_ref = e.sucursal || '|' || e.doc_tipo || '|' || e.doc_folio
           AND l.deleted_at IS NULL AND l.estado <> 'cancelado')`)
      .orderBy('e.fecha', 'desc')
      .limit(limit)
      .select(
        trx.raw(`e.sucursal || '|' || e.doc_tipo || '|' || e.doc_folio AS origen_ref`),
        trx.raw(`'gasto'::text AS tipo`),
        trx.raw(`CASE WHEN e.doc_tipo = 'XA1001' THEN 'gasto' ELSE 'orden_entrada' END AS origen_tipo`),
        'e.sucursal', 'e.doc_tipo',
        trx.raw(`e.doc_folio AS folio`),
        'e.fecha',
        'e.beneficiario', 'e.concepto',
        trx.raw(`e.importe AS monto`),
        trx.raw(`CASE WHEN e.doc_tipo = 'XA1001' THEN 'Gasto' ELSE 'Orden de entrada' END AS pagable_label`),
      );
    // Se emite la forma COMPLETA de un pendiente de caja a propósito: así la pantalla lo abre con
    // el mismo `capturarDesde()` y `guardar()` toma `origen_tipo` de la propia fila, sin una
    // segunda ruta de captura que mantener. Lo que un pagable NO tiene viaja explícito en null.
    return (rows as any[]).map((r) => ({
      origen_ref: r.origen_ref, tipo: r.tipo, origen_tipo: r.origen_tipo,
      sucursal: r.sucursal, doc_tipo: r.doc_tipo, folio: r.folio,
      fecha_valor: ymd(r.fecha) || '', beneficiario: r.beneficiario, concepto: r.concepto,
      monto: Number(r.monto), pagable_label: r.pagable_label,
      // No salió por una caja de `kdb1`: es una OBLIGACIÓN, todavía no un movimiento de efectivo.
      clave_banco: '', caja_nombre: null, entidad_code: null, metodo: null,
      // ⛔ NUNCA confirmable en lote: un documento por pagar exige elegir cuenta y CONTAR el
      // efectivo. Confirmarlo de un clic daría por pagado un importe que nadie contó.
      confirmable: false, kepler_cuenta: null, kepler_concepto: null,
      motivo: 'sin_cuenta' as const,
      motivo_texto: 'Documento por pagar: elige la cuenta contable y cuenta el efectivo que se entrega.',
    }));
  }

  /**
   * CS.3 — Movimientos de CAOS (caja fuerte) PENDIENTES de capturar en el libro, con sus
   * denominaciones ya contadas por la máquina, para autorrellenar el arqueo.
   *
   * Es la segunda fuente de la bandeja (la primera son los documentos de Kepler). Convive con
   * aquélla; el capturista elige. ⚠️ NO se deduplica contra Kepler por fila: la medición dio 0% de
   * llave común (bulto vs individual). Cada fuente se captura una vez por su propia identidad:
   * `origen_ref = 'device|external_id'`, `origen_tipo='caos'`, y el candado `ux_cash_ledger_origen_vivo`
   * garantiza el "una vez". El cuadre de control CS.4 es la red de seguridad contra superposición.
   *
   * Sólo Depósito (type_id 0 → `ingreso`) y Dispensar (4 → `gasto`): son los eventos de efectivo del
   * libro. Dotar/Cambio/Vaciar son operaciones internas de la máquina, no asientos de caja.
   *
   * `analytics.caos_cash_movements` NO tiene RLS (espejo de feed) → filtro de tenant explícito.
   */
  async caosCapturables(q: { from?: string; to?: string; tipo?: string; search?: string; limit?: number }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
    const desde = q.from || new Date(Date.now() - CAJA_VENTANA_DIAS * 86400000).toISOString().slice(0, 10);
    return this.tk.run(async (trx) => {
      let qb = trx('analytics.caos_cash_movements as m')
        .where('m.tenant_id', tenantId)
        .whereIn('m.type_id', [0, 4])
        .where('m.occurred_at', '>=', desde)
        // Anti ya-capturado: excluye lo que ya tiene fila viva en el libro con esa identidad CAOS.
        .whereNotExists((sub: any) => sub
          .select(trx.raw('1'))
          .from('finance.cash_ledger as l')
          .whereRaw(`l.tenant_id = m.tenant_id
             AND l.origen_tipo = 'caos'
             AND l.origen_ref = m.device || '|' || m.external_id
             AND l.deleted_at IS NULL AND l.estado <> 'cancelado'`));
      // CS.3.3 — excluye lo ya ENLAZADO a un gasto (consumido). Guarda: la tabla puede no existir
      // todavía si el código va por delante de su migración.
      // ⭐ `[LE.6.37]` Un DEPÓSITO ligado a medias sigue aquí mientras le quede libre: antes, con el
      // primer cobro ligado desaparecía de la cola aunque le faltaran $38,355.71 (el 1954 de
      // Canindo, 2026-11-19), y quien captura creía que ya había terminado.
      const hayLinks = await this.tablaCaosLinks(trx);
      if (hayLinks) qb = qb.where((b: Knex.QueryBuilder) => b
        .whereNotExists((sub: Knex.QueryBuilder) => sub
          .select(trx.raw('1')).from('finance.caos_cash_links as k')
          .whereRaw(`k.tenant_id = m.tenant_id AND k.caos_device = m.device
             AND k.caos_external_id = m.external_id AND k.deleted_at IS NULL`))
        .orWhereRaw(`m.type_id = 0 AND ${sqlDisponibleCaos('m')} > 0.005`));
      // `[CGA-A.51]` Un retiro ya clasificado (al cajón o a cargo de alguien) no se captura como un
      // gasto entero: su dinero se explica con los gastos que se le enlazan (ADR-101).
      if (await CajaCustodiaService.hayCustodia(trx)) qb = qb.whereRaw(`NOT ${sqlRetiroClasificado('m')}`);
      if (q.to) qb = qb.where('m.occurred_at', '<=', new Date(new Date(q.to).getTime() + 86400000).toISOString().slice(0, 10));
      if (q.tipo === 'ingreso') qb = qb.where('m.type_id', 0);
      if (q.tipo === 'gasto') qb = qb.where('m.type_id', 4);
      if (q.search) {
        const s = `%${String(q.search).trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        qb = qb.where((b: any) => b
          .whereRaw(`m.ref ILIKE ? ESCAPE '\\'`, [s])
          .orWhereRaw(`m.user_external ILIKE ? ESCAPE '\\'`, [s]));
      }
      const movs = await qb
        .orderBy([{ column: 'm.occurred_at', order: 'desc' }, { column: 'm.external_id', order: 'desc' }])
        .limit(limit)
        .select('m.id', 'm.device', 'm.external_id', 'm.type_id', 'm.type_label', 'm.occurred_at',
          'm.accounting_date', 'm.user_external', 'm.total', 'm.ref',
          // `[LE.6.37]` Lo que el movimiento todavía no explica (igual a `total` si no tiene vínculos).
          hayLinks ? trx.raw(`${sqlDisponibleCaos('m')} AS libre`) : trx.raw('abs(m.total) AS libre'));

      // Denominaciones de cada movimiento (una consulta, no N).
      const ids = movs.map((r: any) => r.id);
      const dens = ids.length
        ? await trx('analytics.caos_cash_denominations')
          .where('tenant_id', tenantId).whereIn('movement_id', ids)
          .select('movement_id', 'denom', 'quantity')
        : [];
      const porMov = new Map<string, Array<{ denominacion: number; piezas: number }>>();
      for (const d of dens as any[]) {
        const arr = porMov.get(d.movement_id) || [];
        arr.push({ denominacion: Number(d.denom), piezas: Number(d.quantity) });
        porMov.set(d.movement_id, arr);
      }

      const rows = movs.map((m: any) => ({
        origen_ref: `${m.device}|${m.external_id}`,
        external_id: Number(m.external_id),
        device: m.device,
        tipo: m.type_id === 0 ? 'ingreso' : 'gasto',
        type_label: m.type_label,
        occurred_at: m.occurred_at,
        fecha_valor: ymd(m.occurred_at) || '',
        sucursal: SUCURSAL_CAJA_GENERAL, // CAOS es un solo dispositivo en OFICINAS (sucursal 00, CS.0); no hay columna sucursal.
        user_external: m.user_external,
        ref: m.ref,
        monto: Number(m.total),
        libre: Math.round(Number(m.libre) * 100) / 100,
        // Sólo billetes 500/200/100/50/20 (los que la máquina cuenta). La morralla va a mano.
        denominaciones: porMov.get(m.id) || [],
      }));

      return { rows, limit, has_more: movs.length === limit, desde, datos_al: await this.frescuraCaos(trx, tenantId) };
    });
  }

  /** ¿Existe ya `finance.caos_cash_links`? El código puede ir por delante de su migración. Cacheado. */
  private caosLinksTabla: boolean | null = null;
  private async tablaCaosLinks(trx: any): Promise<boolean> {
    if (this.caosLinksTabla !== null) return this.caosLinksTabla;
    try {
      const r = await trx.raw(`SELECT to_regclass('finance.caos_cash_links') AS t`);
      this.caosLinksTabla = !!(r?.rows?.[0]?.t);
    } catch { this.caosLinksTabla = false; }
    return this.caosLinksTabla;
  }

  /**
   * `[CGA-A.56]` ¿Existe ya `cash_ledger.origen_efectivo`? Se cachea sólo el SÍ: un «no» leído antes
   * de aplicar la migración no puede quedarse pegado hasta el siguiente reinicio.
   */
  private origenEfectivoColumna = false;
  private async hayOrigenEfectivo(trx: Knex.Transaction): Promise<boolean> {
    if (this.origenEfectivoColumna) return true;
    const r = await trx.raw(`SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'finance' AND table_name = 'cash_ledger' AND column_name = 'origen_efectivo'`);
    this.origenEfectivoColumna = Number(r?.rows?.[0]?.n ?? 0) > 0;
    return this.origenEfectivoColumna;
  }

  /**
   * CS.3.3 — PROPONE qué retiros del cajero (CAOS) pudieron pagar el gasto que se está capturando.
   *
   * El "detecta automático" hecho honesto: rankea las dispensaciones SIN consumir por los patrones
   * MEDIDOS (mismo día ≫ ±días · ref↔beneficiario · monto ≤ gasto) y por lo APRENDIDO
   * (`v_caos_link_patterns`), y devuelve el top con score + motivos + confianza. NO aplica nada: el
   * humano confirma con un toque (1 de 3 "matches" por monto es falso — medido). Excluye lo ya
   * capturado (`cash_ledger` origen='caos') y lo ya enlazado (`caos_cash_links`).
   *
   * Para un gasto busca DISPENSACIONES (type 4); para un ingreso, DEPÓSITOS (0). Ventana ±7 días
   * (la señal vive en ±3; el ranking penaliza lo lejano). `analytics.*` sin RLS → tenant explícito.
   */
  async caosCandidatos(q: { fecha?: string; monto?: number; beneficiario?: string; concepto?: string; sucursal?: string; tipo?: string; limit?: number }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const fecha = ymd(q.fecha) || new Date().toISOString().slice(0, 10);
    const limit = Math.min(Math.max(Number(q.limit) || 8, 1), 50);
    const typeId = q.tipo === 'ingreso' ? 0 : 4;
    const t0 = Date.parse(`${fecha}T00:00:00Z`);
    const desde = new Date(t0 - 7 * 86400000).toISOString().slice(0, 10);
    const hasta = new Date(t0 + 8 * 86400000).toISOString().slice(0, 10); // +7d, exclusivo (+1)
    return this.tk.run(async (trx) => {
      let qb = trx('analytics.caos_cash_movements as m')
        .where('m.tenant_id', tenantId)
        .where('m.type_id', typeId)
        .where('m.occurred_at', '>=', desde)
        .where('m.occurred_at', '<', hasta)
        .whereNotExists((sub: any) => sub.select(trx.raw('1')).from('finance.cash_ledger as l')
          .whereRaw(`l.tenant_id = m.tenant_id AND l.origen_tipo='caos'
             AND l.origen_ref = m.device || '|' || m.external_id
             AND l.deleted_at IS NULL AND l.estado <> 'cancelado'`));
      /**
       * ⭐ `[CGA-A.51]` Se ofrece lo que al retiro le QUEDA, no se esconde al primer enlace. Antes
       * esto era un `whereNotExists` sobre `caos_cash_links`: un retiro de $200,000 que pagó un
       * gasto de $13,803 desaparecía con $186,196.95 todavía sin explicar (ADR-101). Guarda: la
       * tabla puede no existir si el código va por delante de su migración.
       */
      const hayLinks = await this.tablaCaosLinks(trx);
      if (hayLinks) qb = qb.whereRaw(`${sqlDisponibleCaos('m')} > 0.005`);
      if (await CajaCustodiaService.hayCustodia(trx)) qb = qb.whereRaw(`NOT ${sqlCustodiaCerrada('m')}`);
      const movs = await qb
        .orderBy([{ column: 'm.occurred_at', order: 'desc' }])
        .limit(200) // candidatos crudos; el ranking recorta a `limit`
        .select('m.id', 'm.device', 'm.external_id', 'm.type_label', 'm.occurred_at',
          'm.accounting_date', 'm.user_external', 'm.total', 'm.ref',
          trx.raw(`${hayLinks ? sqlDisponibleCaos('m') : 'abs(m.total)'} AS disponible`));

      const ids = movs.map((r: any) => r.id);
      const dens = ids.length
        ? await trx('analytics.caos_cash_denominations').where('tenant_id', tenantId).whereIn('movement_id', ids)
          .select('movement_id', 'denom', 'quantity')
        : [];
      const porMov = new Map<string, Array<{ denominacion: number; piezas: number }>>();
      for (const d of dens as any[]) {
        const a = porMov.get(d.movement_id) || [];
        a.push({ denominacion: Number(d.denom), piezas: Number(d.quantity) });
        porMov.set(d.movement_id, a);
      }
      const candidatos: CaosCand[] = movs.map((m: any) => ({
        origen_ref: `${m.device}|${m.external_id}`, external_id: Number(m.external_id), device: m.device,
        type_label: m.type_label, fecha_valor: ymd(m.accounting_date || m.occurred_at) || '',
        sucursal: SUCURSAL_CAJA_GENERAL, user_external: m.user_external, ref: m.ref,
        ...montoDisponible(m), denominaciones: billetesSiEntero(m, porMov.get(m.id)),
      }));

      // Lo APRENDIDO: si la vista aún no existe (deploy por delante de la migración), se sigue sin ella.
      // ⛔ `[CGP-L.6]` Se PREGUNTA antes de leer. Era un `try/catch` vacío: dentro de la transacción el
      // error la dejaba abortada (25P02) y `frescuraCaos`, la consulta siguiente, tumbaba la respuesta.
      let aprendido: Map<string, PatronAprendido> | undefined;
      if (await relacionExiste(trx, 'analytics.v_caos_link_patterns')) {
        const pat = await trx('analytics.v_caos_link_patterns').where('tenant_id', tenantId)
          .select('ref_norm', 'casos', 'cuenta_tipica', 'concepto_tipico', 'beneficiario_tipico');
        aprendido = new Map(pat.map((p: any) => [p.ref_norm, {
          ref_norm: p.ref_norm, casos: Number(p.casos), cuenta_tipica: p.cuenta_tipica,
          concepto_tipico: p.concepto_tipico, beneficiario_tipico: p.beneficiario_tipico,
        }]));
      }

      const g: CaosGastoCtx = {
        monto: q.monto != null ? Number(q.monto) : null, fecha,
        beneficiario: q.beneficiario, concepto: q.concepto, sucursal: q.sucursal,
        retiroPagaVarios: typeId === 4,
      };
      const rows = rankearCaos(g, candidatos, aprendido).slice(0, limit);
      return { rows, fecha, datos_al: await this.frescuraCaos(trx, tenantId) };
    });
  }

  /**
   * CS.3.6 — El motor UNE solo: a cada pendiente de Kepler le ADJUNTA su match del cajero (CAOS)
   * para autorrellenar PARTE de su arqueo. CAOS no se captura aparte. Batch: un fetch de CAOS sin
   * consumir + ranking por fila con la llave real (ruta + fecha de negocio; el efectivo del cajero es
   * ≤ el movimiento de Kepler, la diferencia es lo retenido). Cada fila sale con `caos_match` o null.
   */
  private async emparejarCaos(trx: any, tenantId: string, rows: any[]) {
    if (!rows.length) return rows;
    const fechas = rows.map((r) => ymd(r.fecha_valor)).filter((d): d is string => !!d).sort();
    // Sin ni una fecha válida no hay ventana que consultar: se devuelve sin match, NO se revienta.
    if (!fechas.length) return rows.map((r: any) => ({ ...r, caos_match: null }));
    const t0 = Date.parse(`${fechas[0]}T00:00:00Z`);
    const t1 = Date.parse(`${fechas[fechas.length - 1]}T00:00:00Z`);
    const desde = new Date(t0 - 10 * 86400000).toISOString().slice(0, 10);
    const hasta = new Date(t1 + 3 * 86400000).toISOString().slice(0, 10);
    let qb = trx('analytics.caos_cash_movements as m')
      .where('m.tenant_id', tenantId).whereIn('m.type_id', [0, 4])
      .where('m.occurred_at', '>=', desde).where('m.occurred_at', '<', hasta)
      .whereNotExists((sub: any) => sub.select(trx.raw('1')).from('finance.cash_ledger as l')
        .whereRaw(`l.tenant_id=m.tenant_id AND l.origen_tipo='caos'
           AND l.origen_ref=m.device||'|'||m.external_id AND l.deleted_at IS NULL AND l.estado<>'cancelado'`));
    // `[CGA-A.51]` Lo que le QUEDA, no «sin ningún enlace» (ver `caosCandidatos`).
    const hayLinks = await this.tablaCaosLinks(trx);
    if (hayLinks) qb = qb.whereRaw(`${sqlDisponibleCaos('m')} > 0.005`);
    if (await CajaCustodiaService.hayCustodia(trx)) qb = qb.whereRaw(`NOT ${sqlCustodiaCerrada('m')}`);
    const movs = await qb.limit(500)
      .select('m.id', 'm.device', 'm.external_id', 'm.type_id', 'm.type_label', 'm.occurred_at',
        'm.accounting_date', 'm.user_external', 'm.total', 'm.ref',
        trx.raw(`${hayLinks ? sqlDisponibleCaos('m') : 'abs(m.total)'} AS disponible`));
    if (!movs.length) return rows.map((r: any) => ({ ...r, caos_match: null }));
    const ids = movs.map((r: any) => r.id);
    const dens = await trx('analytics.caos_cash_denominations').where('tenant_id', tenantId).whereIn('movement_id', ids)
      .select('movement_id', 'denom', 'quantity');
    const porMov = new Map<string, Array<{ denominacion: number; piezas: number }>>();
    for (const d of dens as any[]) {
      const a = porMov.get(d.movement_id) || [];
      a.push({ denominacion: Number(d.denom), piezas: Number(d.quantity) });
      porMov.set(d.movement_id, a);
    }
    const cand = movs.map((m: any) => ({
      origen_ref: `${m.device}|${m.external_id}`, external_id: Number(m.external_id), device: m.device,
      type_label: m.type_label, fecha_valor: ymd(m.accounting_date || m.occurred_at) || '',
      sucursal: SUCURSAL_CAJA_GENERAL, user_external: m.user_external, ref: m.ref,
      ...montoDisponible(m), denominaciones: billetesSiEntero(m, porMov.get(m.id)), type_id: Number(m.type_id),
    }));
    // ⛔ `[CGP-L.6]` Se pregunta antes de leer: el `catch` vacío abortaba la transacción y
    // `marcarClientesCredito`, la consulta siguiente de la bandeja, reventaba con 25P02.
    let aprendido: Map<string, PatronAprendido> | undefined;
    if (await relacionExiste(trx, 'analytics.v_caos_link_patterns')) {
      const pat = await trx('analytics.v_caos_link_patterns').where('tenant_id', tenantId)
        .select('ref_norm', 'casos', 'cuenta_tipica', 'concepto_tipico', 'beneficiario_tipico');
      aprendido = new Map(pat.map((p: any) => [p.ref_norm, {
        ref_norm: p.ref_norm, casos: Number(p.casos), cuenta_tipica: p.cuenta_tipica,
        concepto_tipico: p.concepto_tipico, beneficiario_tipico: p.beneficiario_tipico,
      }]));
    } // sin la vista: sin aprendido (cold-start)
    // Un CAOS se ofrece a UN solo pendiente (greedy por orden de la bandeja): no se une a dos.
    const usados = new Set<string>();
    return rows.map((r: any) => {
      const typeId = r.tipo === 'ingreso' ? 0 : 4;
      const pool = cand.filter((c: any) => c.type_id === typeId && !usados.has(c.origen_ref));
      const g: CaosGastoCtx = {
        monto: Number(r.monto), fecha: ymd(r.fecha_valor) || '',
        beneficiario: r.beneficiario, concepto: r.concepto, sucursal: SUCURSAL_CAJA_GENERAL,
      };
      const best = rankearCaos(g, pool as any, aprendido)[0];
      if (best && best.confianza !== 'baja') {
        usados.add(best.origen_ref);
        return { ...r, caos_match: {
          origen_ref: best.origen_ref, device: best.device, external_id: best.external_id,
          monto: best.monto, ref: best.ref, type_label: best.type_label,
          denominaciones: best.denominaciones, confianza: best.confianza, motivos: best.motivos,
        } };
      }
      return { ...r, caos_match: null };
    });
  }

  /**
   * `[CGA-A.71]` Le pega a cada pendiente la captura del libro que ya lo trae (`yaEnElLibro`). Lee sólo
   * ingresos vivos que pueden explicar a otro documento: depósitos de CAOS sin documento declarado y
   * cobros con su llave, del día del pendiente más viejo a una semana después del más nuevo.
   */
  private async marcarYaEnLibro<T extends FilaCola>(trx: Knex.Transaction, tenantId: string, rows: T[]): Promise<Array<T & { ya_en_libro: YaEnLibroDelMotor | null }>> {
    const m = yaEnElLibro(rows.map(paraYaEnLibro), await this.capturasQueExplican(trx, tenantId, rows));
    // `[PGP.266]` R2 — El `X-D-26` que toca un egreso del libro sin coincidir del todo: se marca, no se esconde.
    for (const p of await pagosDeDocumentos(trx, rows.map((r) => String(r.origen_ref)))) {
      if (p.estado !== 'por_confirmar') continue;
      m.set(p.pago_ref, {
        como: 'documento_pagado', certeza: 'por_confirmar', id: p.libro_id, folio: p.libro_folio,
        fecha: ymd(p.libro_fecha) ?? '', monto: p.libro_monto, glosa: p.libro_glosa,
      });
    }
    return rows.map((r) => ({ ...r, ya_en_libro: m.get(String(r.origen_ref)) ?? null }));
  }

  /** `[CGA-A.71]` Las capturas vivas que pueden explicar a otro documento, en la ventana de esos pendientes. */
  private async capturasQueExplican(trx: Knex.Transaction, tenantId: string, rows: FilaCola[]): Promise<CapturaDelLibro[]> {
    const fechas = rows.filter((r) => r.tipo === 'ingreso').map((r) => ymd(r.fecha_valor)).filter((d): d is string => !!d).sort();
    if (!fechas.length) return [];
    const hasta = new Date(Date.parse(`${fechas[fechas.length - 1]}T00:00:00Z`) + DIAS_OTRA_CAMIONETA * 86400000).toISOString().slice(0, 10);
    return (await trx('finance.cash_ledger')
      .where('tenant_id', tenantId).whereNull('deleted_at').whereNot('estado', 'cancelado').where('tipo', 'ingreso')
      .whereBetween('fecha', [fechas[0], hasta])
      .where((b: Knex.QueryBuilder) => b.where((x: Knex.QueryBuilder) => x.where('origen_tipo', 'caos').whereNull('declared_doc_ref'))
        .orWhere((x: Knex.QueryBuilder) => x.where('origen_tipo', 'cobro').whereNotNull('origen_ref')))
      .select('id', 'folio', 'fecha', 'monto', 'tipo', 'origen_tipo', 'origen_ref', 'declared_doc_ref', 'glosa'))
      .map((l: CapturaDelLibro) => ({ ...l, fecha: ymd(l.fecha) ?? '', monto: Number(l.monto) }));
  }

  /**
   * ⭐ `[CGA-A.72]` **Ligar: el depósito de CAOS ya capturado DECLARA el documento de Kepler que es.**
   *
   * Edgar, 2026-11-09 (tras `[CGA-A.71]`): «sigue con ligar». La cola marcaba 19 cobros que ya estaban
   * en el libro como depósitos sin documento; confirmarlos los metía dos veces. Ligar escribe la llave
   * en `declared_doc_ref` de ESA captura, y la cola, la campana y «Mi trabajo» lo descuentan solos
   * (`cajaNoCapturadaDesdeCaosSql`, la misma regla de las tres).
   *
   * ⛔ La pantalla manda QUÉ documento; si se liga lo vuelve a decidir el servidor con el MISMO motor
   * que lo marcó (`yaEnElLibro`), sobre el pendiente vivo y el libro de esta transacción. Así no se
   * puede ligar cualquier captura a cualquier documento con un clic.
   *
   * Lo que NO hace: no cambia importe, día, cuenta ni estado (el corte firmado lo permite: el
   * documento «es vínculo o evidencia y puede llegar tarde», `cash_ledger_congelado`); no liga las
   * capturas de Kepler con otra llave (`otra_llave` / `otra_camioneta`): ahí cambiaría la llave de un
   * cobro y eso es otra decisión. Queda en la bitácora de `finance.cash_ledger` con quién lo hizo.
   */
  async ligarDocumento(id: string, origenRef: string, user: { id?: string; username?: string }): Promise<LigarDocumentoResultado> {
    if (!user?.id) throw new BadRequestException('Falta quién liga.');
    const ref = String(origenRef ?? '').trim();
    if (!/^[\w-]+\|[\w-]+\|\d+\|\d+$/.test(ref)) {
      throw new BadRequestException('El documento de Kepler va como sucursal|tipo|folio|caja (p. ej. 01-001|U-A-5|0000008|0011).');
    }
    const tenantId = this.tenantCtx.requireTenantId();
    try {
      const r = await this.tk.run(async (trx) => {
        const m = await trx('finance.cash_ledger').where({ tenant_id: tenantId, id }).forUpdate().first();
        if (!m) throw new NotFoundException('Movimiento no encontrado.');
        if (m.deleted_at || m.estado === 'cancelado') throw new BadRequestException('Ese movimiento está cancelado: no se liga.');
        if (m.tipo !== 'ingreso' || m.origen_tipo !== 'caos') {
          throw new BadRequestException('Sólo un depósito de CAOS capturado se liga así: una captura de Kepler ya trae su documento.');
        }
        if (m.declared_doc_ref) {
          if (m.declared_doc_ref === ref) return { folio: m.folio, declared_doc_ref: ref, ya_estaba: true };
          throw new ConflictException(`${m.folio} ya declara otro documento (${m.declared_doc_ref}): no se cambia desde aquí.`);
        }
        const p = await trx('finance.v_caja_movimientos_pendientes').where({ tenant_id: tenantId, origen_ref: ref })
          .first('origen_ref', 'sucursal', 'doc_tipo', 'folio', 'fecha_valor', 'monto', 'tipo', 'ruta');
        if (!p) throw new ConflictException('Ese documento ya no está pendiente en Kepler: vuelve a cargar la cola.');
        const libro = await this.capturasQueExplican(trx, tenantId, [p]);
        const yl = yaEnElLibro([paraYaEnLibro(p)], libro).get(ref);
        if (!yl || yl.folio !== m.folio || (yl.como !== 'deposito_ruta' && yl.como !== 'deposito_importe')) {
          throw new ConflictException(`${m.folio} no es ese documento: no coinciden la ruta, el día o el importe. No se liga.`);
        }
        await trx('finance.cash_ledger').where({ tenant_id: tenantId, id })
          .update({ declared_doc_ref: ref, updated_by: user.id, updated_at: trx.fn.now() });
        return { folio: m.folio, declared_doc_ref: ref, ya_estaba: false, como: yl.como, certeza: yl.certeza };
      });
      if (!r.ya_estaba) this.avisarLibro(tenantId);
      return r;
    } catch (e) {
      if (e instanceof HttpException) throw e;
      return traducirErrorDeCaja(e);
    }
  }

  /**
   * CS.3.13 — Marca qué cobros son de un cliente de CRÉDITO, leyendo su condición de
   * `analytics.v_cliente_credito` (derivada del ODS: `kdud` días/límite > 0). Batch por página, como
   * `contraDeDocumentos`. Guard: la vista puede faltar si el código va por delante de su migración o
   * el entorno no tiene el ODS — ahí simplemente ningún cobro sale marcado (no rompe la bandeja).
   */
  private async marcarClientesCredito(trx: any, rows: any[]): Promise<any[]> {
    const claves = rows
      .filter((r) => r.tipo === 'ingreso' && r.entidad_code)
      .map((r) => [String(r.sucursal), String(r.entidad_code)] as [string, string]);
    if (!claves.length) return rows.map((r) => ({ ...r, cliente_credito: false }));
    const existe = await trx.raw(`SELECT to_regclass('analytics.v_cliente_credito') AS t`);
    if (!existe.rows?.[0]?.t) return rows.map((r) => ({ ...r, cliente_credito: false }));
    // Tuplas únicas (sucursal, cliente_code) — sólo las de crédito.
    const vistos = new Set<string>();
    const tuplas = claves.filter(([s, c]) => { const k = `${s}\u0001${c}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
    const filas = await trx('analytics.v_cliente_credito')
      .whereIn(['sucursal', 'cliente_code'], tuplas)
      .andWhere('es_credito', true)
      .select('sucursal', 'cliente_code', 'limite', 'dias');
    const m = new Map<string, { limite: number; dias: number }>();
    for (const f of filas) m.set(`${f.sucursal}|${f.cliente_code}`, { limite: Number(f.limite), dias: Number(f.dias) });
    return rows.map((r) => {
      const cc = r.tipo === 'ingreso' && r.entidad_code ? m.get(`${r.sucursal}|${r.entidad_code}`) : undefined;
      return { ...r, cliente_credito: !!cc, credito_limite: cc?.limite ?? null, credito_dias: cc?.dias ?? null };
    });
  }

  /** Edad del espejo de CAOS (para declarar frescura). `null` si no se puede medir. Pública: `[CGA-A.61]`. */
  async frescuraCaos(trx: Knex.Transaction, tenantId: string): Promise<string | null> {
    try {
      const r = await trx('analytics.caos_cash_movements').where('tenant_id', tenantId).max({ al: 'synced_at' }).first();
      return r?.al ? new Date(r.al).toISOString() : null;
    } catch { return null; }
  }

  /**
   * Las cajas de efectivo que Kepler declara, **con su volumen medido**.
   *
   * ⭐ Sale del catálogo (`analytics.v_kepler_cajas`, `kdb1.c3='EFECTIVO'`) y no de los
   * movimientos, a propósito: armarla con los movimientos volvería **invisible a la caja
   * dormida**, y una caja que no se usa no puede verse igual que una que no existe (ADR-056).
   *
   * Medido a 180 días: `0011 CAJA GENERAL` 9,142 documentos; `0010 PADRE HIDALGO` 1; y `0030`,
   * `0040`, `0050` **cero**. Cada una viaja con su cuenta y su conteo para que la pantalla lo diga
   * en vez de fingir que las cinco operan.
   */
  async cajas(q: { dias?: number } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const dias = Math.min(Math.max(Number(q.dias) || 180, 1), 730);
    return this.tk.run(async (trx) => {
      // `[CGA-A.43]` Sin `dias`, el volumen se cuenta desde el primer corte del libro: el mismo
      // borde que la cola, o el número entre paréntesis contradiría a la lista de abajo.
      // `[CGA-A.44]` …desde el primero de ese mes, igual que la cola.
      const relevoCorte = q.dias ? null : await primerCorteDelLibro(trx, tenantId);
      const relevo = relevoCorte ? inicioDelMes(relevoCorte) : null;
      const cat = await trx('analytics.v_kepler_cajas')
        .where('tenant_id', tenantId)
        .orderBy('clave')
        .select('clave', 'nombre', 'cuenta_contable');
      const vol = await trx('analytics.kepler_bank_movements')
        .where('tenant_id', tenantId).andWhere('tipo_cuenta', 'caja')
        .andWhere((w: Knex.QueryBuilder) => (relevo ? w.where('fecha_valor', '>=', relevo) : w.whereRaw(`fecha_valor >= (now()::date - ${dias})`)))
        .groupBy('clave_banco')
        .select('clave_banco')
        .count({ documentos: '*' });
      const m = new Map(vol.map((v: any) => [String(v.clave_banco), Number(v.documentos)]));
      return {
        rows: cat.map((c: any) => ({ ...c, documentos: m.get(String(c.clave)) ?? 0 })),
        ventana_dias: relevo ? null : dias,
        desde: relevo,
      };
    });
  }

  /** Compatibilidad: la ruta vieja `GET /ingresos-pendientes` sigue respondiendo lo mismo. */
  async ingresosPendientes(q: { sucursal?: string; tipo_cuenta?: string; from?: string; to?: string; search?: string; limit?: number }) {
    return this.movimientosPendientes({ ...q, tipo: 'ingreso' });
  }

  /**
   * ⭐ La cuenta contable, resuelta por el CAMINO QUE LE TOCA A CADA SIGNO.
   *
   * · **Ingreso** → `finance.route_customer_map`, llave exacta por `cliente_code`. La ruta es una
   *   identidad declarada y firmada; no se adivina de un texto que llega en tres formas distintas
   *   para la misma ruta ("26 Ruta 26", "RUTA 21", "Ventas PH 26/08 RD 21").
   * · **Egreso** → `finance.caja_classify_rules`. Medido: **229 acreedores distintos** en 180 días,
   *   de los cuales el top 50 cubre el **86 % de los documentos y el 65 % del dinero**, y el top 80
   *   el **92 % / 72 %**. Es un sembrado humano de una tarde, no un mapa infinito.
   *
   * ⛔ Lo que no resuelve **cae a captura manual con su motivo**, nunca a una cuenta por descarte.
   * ⚠️ `GG015` (caja chica Morelia) usa varias cuentas distintas — viáticos, limpieza,
   * mantenimiento — mientras `CB013 BOTANAS PAU` usa siempre la misma. Sólo se declara regla donde
   * el beneficiario DETERMINA la cuenta; los multi-cuenta se quedan en manual a propósito.
   */
  private async resolverCuentas(trx: any, tenantId: string, rows: any[]) {
    const hayIngreso = rows.some((r) => r.tipo === 'ingreso');
    const hayGasto = rows.some((r) => r.tipo !== 'ingreso');
    const ingresos = rows.filter((r) => r.tipo === 'ingreso');
    const mapa = hayIngreso
      ? await this.mapaDeRutas(trx, tenantId, ingresos.map((r) => r.entidad_code))
      : new Map<string, MapaRuta>();
    // `[CGA-A.15c]` El cobro de camioneta trae `CONTADO` como cliente y la ruta aparte: se busca
    // por SU ruta. Sin esto caía a `sin_mapa` («ruta sin declarar») con la ruta en la misma fila.
    const mapaPorRuta = hayIngreso
      ? await this.mapaDeRutas(trx, tenantId, ingresos.map((r) => rutaCodigo(r.ruta)), 'route_code')
      : new Map<string, MapaRuta>();
    const reglas = hayGasto ? await this.reglasDeGasto(trx, tenantId) : [];

    // CS.3.1b — Piso de resolución: la contra-cuenta del PROPIO documento (su póliza de Kepler),
    // traída por página. Sólo se usa cuando regla/ruta NO resolvieron. Su cuenta es AUTORITATIVA
    // (lo que Kepler posteó) → la pantalla la muestra BLOQUEADA. El concepto se fija si la cuenta
    // tiene uno solo; si tiene varios, queda una elección ACOTADA a esa cuenta (no un buscador en
    // blanco). Medido: contra limpia 99.75%, la consulta batch 19 ms/100 docs.
    const contra = await this.contraDeDocumentos(trx, tenantId, rows);

    /**
     * ⭐ `[CGA-A.19]` **El documento cuya póliza todavía no llega toma la cuenta de su TIPO.**
     *
     * Medido el 2026-10-23 sobre la cola viva (619 pendientes desde el 1-oct): los **24** sin
     * cuenta eran documentos **sin póliza** —19 `X-D-26` de hoy y ayer, 5 `U-A-5`—, y Kepler
     * asienta su tipo contra UNA sola cuenta el 100 % de las veces (`X-D-26 → 201`, 23,428 de
     * 23,428 líneas). Las guardas y el placebo que las fija viven en `cuentaDelTipoDeDocumento`.
     *
     * ⚠️ Sólo cuando NO hay póliza. Una póliza repartida (`contra_n > 1`) o que sólo toca caja
     * (`contra_n = 0`) es un hecho de Kepler que contradice al tipo: ésas no se pisan, van a la
     * declaración por entidad.
     */
    const sinPoliza = rows.filter((r) => !contra.has(this.claveDoc(r)));
    const porTipo = sinPoliza.length
      ? await this.cuentasPorTipoDocumento(trx, tenantId, sinPoliza.map((r) => this.tipoPolCompacto(r.doc_tipo)))
      : new Map<string, CuentaDeTipoDocumento>();
    /** La cuenta que manda para la fila: la de su póliza, o —sin póliza— la de su tipo. */
    const cuentaBase = (r: { sucursal: unknown; doc_tipo: unknown; folio: unknown }): { cuenta: string; nombre: string | null; fuente: 'documento' | 'tipo_documento'; tipo?: CuentaDeTipoDocumento } | null => {
      const cc = contra.get(this.claveDoc(r));
      if (cc) return cc.contra_n === 1 && cc.contra_cuenta
        ? { cuenta: cc.contra_cuenta, nombre: cc.contra_cuenta_nombre, fuente: 'documento' }
        : null;
      const tp = porTipo.get(this.tipoPolCompacto(r.doc_tipo));
      return tp ? { cuenta: tp.cuenta, nombre: tp.cuenta_nombre, fuente: 'tipo_documento', tipo: tp } : null;
    };
    /**
     * `[CGA-A.19]` Lo DECLARADO por entidad (`finance.caja_autofill_declarada`), en lote. Hasta hoy
     * sólo lo leía la propuesta de la ficha: una entidad declarada con su cuenta seguía saliendo en
     * la cola como «beneficiario sin regla», y la declaración no destrababa ni un movimiento.
     */
    const declaradas = await this.declaradasDe(trx, tenantId,
      rows.filter((r) => !cuentaBase(r)).map((r) => r.entidad_code));

    const paresCuenta = new Map<string, { sucursal: string; cuenta: string }>();
    for (const r of rows) {
      const base = cuentaBase(r);
      if (base) {
        // `[CG.189]` La llave del catálogo de conceptos usa la sucursal BASE: `v_kepler_conceptos`
        // tampoco tiene compuestas. Se normaliza acá Y al leer, para que no puedan divergir.
        const sucCat = this.sucursalBase(r.sucursal);
        paresCuenta.set(`${sucCat}|${base.cuenta}`, { sucursal: sucCat, cuenta: base.cuenta });
      }
    }
    const conceptos = await this.conceptosDeCuenta(trx, tenantId, [...paresCuenta.values()]);
    // `[CGA-A.17]` En LOTE, como el resto: una consulta para todas las cuentas de la página.
    // Dentro del `map` no se puede esperar, y una consulta por fila volvería la bandeja inusable.
    const dominantes = await this.conceptoDominantePorCuenta(
      trx, tenantId, [...new Set([...paresCuenta.values()].map((p) => p.cuenta))]);
    const hoy = await this.hoyMx(trx);

    const conCuenta = rows.map((r: any) => {
      const v: Confirmable = r.tipo === 'ingreso'
        ? esConfirmable(
            { origen_ref: r.origen_ref, cliente_code: r.entidad_code, monto: Number(r.monto) },
            mapa.get(String(r.entidad_code ?? '')) ?? mapaPorRuta.get(rutaCodigo(r.ruta) ?? '') ?? null)
        : cuentaPorRegla(
            { tipo: r.tipo, glosa: r.concepto, beneficiario: r.beneficiario ?? r.entidad_code, monto: Number(r.monto) },
            reglas);
      if (v.ok) {
        return { ...r, confirmable: true, kepler_cuenta: v.kepler_cuenta, kepler_concepto: v.kepler_concepto,
          cuenta_fuente: r.tipo === 'ingreso' ? 'ruta' : 'regla' };
      }
      // Piso CS.3.1b — la contra del propio documento, cuando regla/ruta no alcanzaron.
      // `[CGA-A.19]` …o, si su póliza todavía no llega, la de su tipo. El concepto se resuelve
      // con la MISMA cadena en los dos casos: catálogo → nombre → libro → elección acotada.
      const base = cuentaBase(r);
      if (base) {
        const cc = { contra_cuenta: base.cuenta, contra_cuenta_nombre: base.nombre };
        const tp = base.tipo;
        // De dónde salió la cuenta, dicho en una frase. La pantalla la muestra tal cual: sin ella,
        // una cuenta inferida del tipo se leería igual que la que Kepler ya asentó.
        const fuenteTexto = tp
          ? `Kepler asienta todo ${r.doc_tipo} contra la ${tp.cuenta}${tp.cuenta_nombre ? ` ${tp.cuenta_nombre}` : ''}: `
            + `${tp.soporte.toLocaleString('es-MX')} de ${tp.total.toLocaleString('es-MX')} líneas de póliza en 180 días. `
            + 'La póliza de este documento todavía no llega.'
          : `Cuenta ${base.cuenta} de la póliza del documento (Kepler).`;
        const extra = { kepler_cuenta_nombre: cc.contra_cuenta_nombre, cuenta_fuente: base.fuente, cuenta_fuente_texto: fuenteTexto };
        // `[CG.189]` Misma normalización que al construir `paresCuenta`. Ver `sucursalBase()`.
        const cs = conceptos.get(`${this.sucursalBase(r.sucursal)}|${cc.contra_cuenta}`) ?? [];
        if (cs.length === 1) {
          return { ...r, confirmable: true, kepler_cuenta: cc.contra_cuenta, kepler_concepto: cs[0].concepto, ...extra };
        }
        /**
         * ⛔⛔ `[CS.3.8]` **EXIGIR UN SOLO CONCEPTO DEJABA LA COLA EN CERO PARA SIEMPRE.**
         *
         * Edgar, 2026-10-12, con la pantalla a la vista: *"0 de 6 se confirman de un clic"*, las
         * seis marcadas `falta elegir concepto`. No era un caso raro: es TODA la cobranza.
         *
         * La cuenta ya estaba resuelta y es AUTORITATIVA — sale de la póliza del propio documento
         * (`115 ABONO A CLIENTES`). Lo único que faltaba era elegir 1 concepto entre 2, y la cuenta
         * `115` tiene exactamente DOS en las nueve sucursales:
         *
         *     071  ABONO A CLIENTES     ← un cobro es un abono
         *     171  CARGO A CLIENTES.    ← lo contrario
         *
         * Con `cs.length === 1` eso no resuelve NUNCA. Y no es ambiguo: medido sobre la póliza
         * real, **UA0501 / cuenta 115 = 25,393 líneas, 100.00% ABONO, $462,745,461.86**.
         *
         * ⭐ Con PLACEBO, que es lo que lo vuelve regla y no corazonada: la MISMA cuenta `115` en
         * otros doctypes (`UD0501`/`UD1301`/`UD1201`) es **100% CARGO**. El sentido NO es una
         * propiedad de la cuenta — lo decide la naturaleza del documento.
         *
         * ⭐⭐ Y el dato que lo resuelve ya venía en la mano: **el documento NOMBRA su cuenta**
         * (`contra_cuenta_nombre`), y ese nombre coincide exactamente con el de UNO de los dos
         * conceptos. Medido sobre los pendientes vivos: 12 pares (6 sucursales × 2 conceptos),
         * **coincide 1 por sucursal, 6 de 12**. No se inventa el concepto: se lee el que Kepler
         * ya nombró.
         *
         * ⚠️ Se limita sola: si coinciden CERO o DOS, no resuelve y la fila sigue cayendo a la
         * elección acotada de abajo. Nunca elige «el primero» ni «el más usado» — o hay una sola
         * coincidencia exacta, o no hay regla.
         */
        const sinPunto = (x: unknown) => String(x ?? '').toUpperCase().trim().replace(/\.+$/, '');
        const nomDoc = sinPunto(cc.contra_cuenta_nombre);
        const porNombre = nomDoc ? cs.filter((x) => sinPunto(x.concepto_nombre) === nomDoc) : [];
        if (porNombre.length === 1) {
          return { ...r, confirmable: true, kepler_cuenta: cc.contra_cuenta, kepler_concepto: porNombre[0].concepto, ...extra };
        }
        /**
         * ⭐⭐ `[CGA-A.17]` **EL CONCEPTO SE DERIVA DE LO QUE LAS PERSONAS YA ELIGIERON PARA ESA
         * CUENTA — antes, había que declararlo a mano por entidad, con un INSERT en psql.**
         *
         * Lo disparó Edgar el 2026-10-19: *«te pedí que nunca ningún movimiento tuviera llenado
         * manual o que no se lograra hacer»*, después de tener que correr a mano:
         *
         *     INSERT INTO finance.caja_autofill_declarada … ('CP036','511','059',
         *       'matvista daba 511 unánime y concepto NULL; 059 sale de 27 de 28 capturas')
         *
         * ⭐ **El motivo que escribió ES una derivación hecha a mano.** Si 28 de 29 capturas con
         * la cuenta `511` eligieron `059`, eso no hay que declararlo: hay que leerlo.
         *
         * ── Lo medido (prod, 2026-10-19) ───────────────────────────────────────────────────────
         * `analytics.mv_caja_autofill_entidad` deriva la CUENTA de las pólizas pero sólo saca el
         * CONCEPTO cuando Kepler nombra al tercero en su catálogo (el puente por nombre).
         * Resultado: **241 de 285 entidades (85 %) con cuenta y concepto NULL**, frenando
         * **89 movimientos / $706,476.32** en el alcance vigente.
         *
         * ⛔ **Y el hecho NO es de la entidad, es de la CUENTA**: declarar `CP036→511/059` obliga a
         * repetir el mismo renglón 114 veces, una por cada entidad que usa `511`.
         *
         * ── ⛔⛔ El control que refutó la versión ingenua, y de ahí salen las guardas ───────────
         * Contrastada contra el **puente por nombre de Kepler** (otra fuente, otro camino) sobre
         * las 44 entidades con respuesta conocida: **coincidió 0, discrepó 1**. El caso que
         * discrepa lo explica todo — `GG015`, cuenta **`102`**: Kepler dice `037` (CAJA CHICA
         * MORELIA ABASTOS) y la dominancia del libro diría `011`. **En una cuenta de CAJA el
         * concepto identifica CUÁL caja**, o sea que es de la entidad. Proponerlo por cuenta
         * mandaría el dinero a la caja de otra plaza.
         *
         * La migración `20261013102052` ya lo había escrito: *«nótese CUÁL es: 102, o sea CAJA.
         * Mandarle dinero a una caja chica NO es un gasto, es un traspaso entre cajas»*.
         *
         * ── Las tres guardas, cada una con su medición ────────────────────────────────────────
         *  1. **Nunca una cuenta de CAJA ni de banco** (`102*`, `122*`): ahí el concepto es de la
         *     entidad. Es la MISMA exclusión que la matvista ya aplica para derivar la cuenta.
         *  2. **≥ 3 entidades distintas** eligieron ese concepto para esa cuenta. Es lo que vuelve
         *     «el concepto es de la cuenta» una medición y no una suposición: `511` tiene **19
         *     entidades** y `115` **16**; `601-001` tiene **1**, y por eso NO se propone aunque dé
         *     13/13 — una sola entidad no prueba nada sobre la cuenta.
         *  3. **Soporte ≥ 5 capturas y dominancia ≥ 80 %**, sin empate.
         *
         * ⚠️ **Sólo cuentan las capturas de PERSONAS** (`created_by <> svc_caja_autollenado`).
         * Derivar de lo que el propio motor escribió sería pedirle que se confirme solo — el
         * espejo de ADR-059. Medido hoy: las 229 filas del libro son de personas, cero del motor;
         * el filtro existe para que siga siendo cierto cuando el motor empiece a escribir.
         *
         * **Efecto medido:** destraba **114 entidades · 49 movimientos · ~$360 K** (la cuenta
         * `511`). Lo que no alcanza el umbral **sigue cayendo a declaración** — que ahora tiene
         * puerta propia (`POST /autofill/declarar`), no psql.
         */
        const porLibro = dominantes.get(cc.contra_cuenta);
        if (porLibro) {
          // La fuente de la CUENTA no cambia por cómo se eligió el concepto: si vino del tipo, se dice.
          return { ...r, confirmable: true, kepler_cuenta: cc.contra_cuenta, kepler_concepto: porLibro.concepto, ...extra,
            cuenta_fuente: base.fuente === 'documento' ? 'libro_dominante' : base.fuente,
            concepto_soporte: porLibro.soporte, concepto_entidades: porLibro.entidades };
        }

        // La CUENTA es autoritativa (del documento) → se bloquea. El CONCEPTO es una elección
        // acotada a esa cuenta (o manual, si la cuenta no está en el catálogo de conceptos). NO es
        // "faltan datos": el dato de Kepler ya está, sólo se afina el concepto.
        const deDonde = tp ? 'del tipo de documento' : 'del documento';
        return { ...r, confirmable: false, kepler_cuenta: cc.contra_cuenta, kepler_concepto: null, ...extra, cuenta_bloqueada: true,
          conceptos_cuenta: cs, motivo: 'elegir_concepto',
          motivo_texto: cs.length
            ? `La cuenta ${cc.contra_cuenta} viene ${deDonde}; elige el concepto (${cs.length} ${cs.length === 1 ? 'opción' : 'opciones'}).`
            : `La cuenta ${cc.contra_cuenta} viene ${deDonde}; falta el concepto.` };
      }
      /**
       * `[CGA-A.19]` Lo que Kepler no resuelve —póliza repartida, póliza sólo de caja, o un tipo de
       * documento sin cuenta única— lo resuelve una DECLARACIÓN por entidad, hecha desde «Cuentas
       * de Kepler» con su motivo y su autor. Va DESPUÉS de la póliza y del tipo a propósito: lo que
       * Kepler asentó (o asienta siempre) manda sobre lo que alguien declaró.
       */
      const dec = declaradas.get(String(r.entidad_code ?? ''));
      if (dec) {
        const quien = dec.declarada_por_username ? ` por ${dec.declarada_por_username}` : '';
        return { ...r, confirmable: true, kepler_cuenta: dec.kepler_cuenta, kepler_concepto: dec.kepler_concepto,
          cuenta_fuente: 'declarada', cuenta_fuente_texto: `Declarada para ${r.entidad_code}${quien}: ${dec.motivo}` };
      }
      // Lo que no se puede confirmar viaja con su MOTIVO y sin cuenta. Mandar la fila sin decir
      // por qué la deja fuera obliga a la pantalla a adivinar, y adivinar acá es inventar una
      // cuenta contable.
      return { ...r, confirmable: false, kepler_cuenta: null, kepler_concepto: null,
        motivo: v.motivo, motivo_texto: TEXTO_NO_CONFIRMABLE[v.motivo] };
    });

    // ⛔ `[CGA-A.65]` Igual de ortogonal: un pago que va en la hoja de gastos de su zona no se confirma
    // suelto mientras su hoja no esté pagada. Se dice en la fila (con la hoja y su estado) para que la
    // cola no ofrezca algo que el alta va a rechazar.
    const deHoja = await requisitosDeHoja(trx, tenantId, rows.filter((r) => r.tipo !== 'ingreso').map((r) => r.origen_ref));

    // ⛔ El freno de FECHA FUTURA va al final y ORTOGONAL a la cuenta: no importa por qué camino se
    // resolvió el par contable, un documento fechado después de hoy no entra en lote. Se conserva
    // todo lo demás —incluida la cuenta ya resuelta— para que la captura a mano siga llegando
    // rellenada y a la persona sólo le quede corregir la fecha. Ver `esFechaFutura`.
    return conCuenta.map((f) => {
      const req = deHoja.get(String(f.origen_ref));
      if (req && req.hoja?.estado !== 'pagada') {
        return { ...f, confirmable: false, motivo: 'en_hoja', motivo_texto: textoPagoDeHoja(req) };
      }
      return esFechaFutura(f.fecha_valor, hoy)
        ? { ...f, confirmable: false, motivo: 'fecha_futura', motivo_texto: TEXTO_NO_CONFIRMABLE.fecha_futura }
        : f;
    });
  }

  /**
   * Hoy, en el día de MÉXICO, preguntado a Postgres.
   *
   * Se pide a la DB y no a `new Date()` del proceso por el mismo motivo que el resto de
   * `libs/finance` (ver `customer-ledger.service.ts`): el contenedor puede correr en UTC, y con
   * `toISOString()` el corte de día se mueve seis horas — justo a la hora en que se captura el
   * cierre. `AT TIME ZONE` es explícito y no depende de cómo quedó configurado el servidor.
   */
  private async hoyMx(trx: any): Promise<string> {
    const r = await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`);
    return String(r.rows[0].d);
  }

  /**
   * ⛔⛔ `[CG.189]` **LA SUCURSAL COMPUESTA DEJABA SIN RESOLVER TODO EL INGRESO DE PADRE HIDALGO.**
   *
   * `finance.v_caja_movimientos_pendientes` trae la sucursal del documento, y en Padre Hidalgo
   * viene **compuesta** (`01-001`, `01-002`, `01-004`, `01-005`) — los códigos que nacieron del
   * corte del 1-oct. Pero `analytics.v_caja_doc_contracuenta` y `analytics.v_kepler_conceptos`
   * están indexadas por la sucursal **base** (`01`): medido en prod, **ninguna de las dos tiene
   * una sola fila con sucursal compuesta** (9 sucursales, `00`…`08`, cero con guion).
   *
   * Resultado: el piso de resolución de `CS.3.1b` no encontraba NADA para esas filas y caían a
   * `sin_mapa`, que se lee como *«falta declarar la ruta»* cuando en realidad **la póliza del
   * propio documento ya traía la cuenta**. Medido sobre el alcance vigente (desde el 10-oct):
   * eran **3 de los 7 ingresos pendientes, $32,083.89**, y sobre la bandeja completa **29
   * movimientos / $527,631.59**.
   *
   * ⭐ Es exactamente la misma trampa que el contrato `CajaCobertura` ya había documentado para el
   * DENOMINADOR (*«`sucursal` se normaliza con `split_part(sucursal,'-',1)` en LOS DOS lados»*) —
   * sólo que acá nadie la había aplicado, y del lado que decide **a qué cuenta va el dinero**.
   *
   * ── Por qué normalizar es SEGURO, medido y con control ──────────────────────────────────────
   *  · `v_caja_doc_contracuenta`: 0 filas con sucursal compuesta → no hay fila más específica que
   *    normalizar pueda tapar.
   *  · Unicidad verificada: las 8 llaves `(base, tipo_pol, folio)` de las compuestas resuelven a
   *    **exactamente 1 fila** cada una (0 con varias, 0 sin fila). Si alguna hubiera devuelto 2,
   *    normalizar habría elegido una al azar y esto no se podría hacer.
   *  · Las 4 sub-sucursales **comparten folio** (`U-A-5 0000008` existe en `01-001`, `01-002` y
   *    `01-005` con montos distintos) — por eso esto normaliza **sólo la búsqueda de la cuenta**.
   *    La identidad del movimiento sigue siendo `origen_ref`, que SÍ lleva la sub-sucursal
   *    (`01-001|U-A-5|0000008|0011`), y `cash_ledger.sucursal` sigue guardando el valor CRUDO: es
   *    la plaza del documento (regla 1 de `CGP` §1.4), no la llave del catálogo contable.
   *
   * ⚠️ Si mañana alguna de las dos vistas empieza a traer sucursales compuestas, esto hay que
   * revisarlo: pasaría a tapar la fila específica con la general. El candado que lo detecta está
   * en `database/tests/test-newdb-caja-autollenado.js`.
   */
  private sucursalBase(sucursal: unknown): string {
    return String(sucursal ?? '').split('-')[0];
  }

  /**
   * ⭐⭐ `[CGA-A.18]` **DECLARAR la cuenta/concepto de una entidad, desde la app.**
   *
   * Lo disparó Edgar el 2026-10-19: *«te pedí que nunca ningún movimiento tuviera llenado manual
   * **o que no se lograra hacer**»*, después de tener que abrir psql y correr a mano un
   * `INSERT INTO finance.caja_autofill_declarada` para `CP036`.
   *
   * ⛔ **Y tenía razón: no era una preferencia, era que NO HABÍA OTRA PUERTA.** Medido: la tabla
   * existe desde el 2026-10-13 y **ningún endpoint la escribía** — cuatro lugares del repo la
   * LEEN y cero la escriben. Es el mismo defecto exacto que `[CG.22.6]` ya había encontrado en
   * `caja_classify_rules`: *«el bloqueo no era falta de trabajo, era que NO EXISTÍA NINGUNA
   * PANTALLA para cargarlas»*. Se repitió, en la tabla de al lado, seis días después.
   *
   * ⚠️ Esto es el **residuo**, no el camino principal. `[CGA-A.17]` deriva el concepto cuando el
   * libro lo prueba (114 entidades, 49 movimientos); esto es para lo que de verdad no se puede
   * derivar — una caja chica, una entidad sin historia. Que el residuo exista está bien; lo que
   * no puede ser es que se atienda con un cliente de base de datos.
   *
   * ⛔ El `motivo` es obligatorio y la base exige ≥10 caracteres: una regla sin motivo es un
   * número que alguien puso y que nadie puede revisar después.
   */
  async declararEntidad(
    input: { entidad_code?: string; kepler_cuenta?: string; kepler_concepto?: string; motivo?: string; sucursal?: string },
    user: { id?: string; username?: string },
  ): Promise<EntidadDeclarada> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!user?.id) throw new BadRequestException('No se pudo identificar a quien declara.');
    const entidad = String(input.entidad_code ?? '').trim();
    const cuenta = String(input.kepler_cuenta ?? '').trim();
    const concepto = String(input.kepler_concepto ?? '').trim();
    const motivo = String(input.motivo ?? '').trim();
    if (!entidad) throw new BadRequestException('Sin entidad no hay a quién declararle una cuenta.');
    if (!cuenta || !concepto) {
      throw new BadRequestException('El par cuenta/concepto va COMPLETO: media cuenta no contabiliza nada.');
    }
    if (motivo.length < 10) {
      throw new BadRequestException(
        'Escribí POR QUÉ es esta cuenta (10 caracteres o más). Una regla sin motivo no se puede revisar después.',
      );
    }

    return this.tk.run(async (trx) => {
      // El par tiene que existir en el catálogo VIVO, igual que al registrar un movimiento: una
      // declaración que apunta a una cuenta inexistente clasificaría hacia la nada, y para todas
      // las filas de esa entidad a la vez.
      await this.resolveConcept(trx, tenantId, String(input.sucursal ?? SUCURSAL_CAJA_GENERAL), cuenta, concepto);

      const [fila] = await trx('finance.caja_autofill_declarada')
        .insert({
          tenant_id: tenantId,
          entidad_code: entidad,
          kepler_cuenta: cuenta,
          kepler_concepto: concepto,
          motivo,
          declarada_por: user.id,
          declarada_por_username: user.username ?? null,
        })
        .onConflict(['tenant_id', 'entidad_code'])
        .merge(['kepler_cuenta', 'kepler_concepto', 'motivo', 'declarada_por', 'declarada_por_username'])
        .returning('*');

      this.logger.log(`[CGA-A.18] ${user.username ?? user.id} declaró ${entidad} → ${cuenta}/${concepto}`);
      // Cambia lo que la bandeja propone para TODA esa entidad: quien la tenga abierta al lado
      // no puede quedarse con la propuesta vieja.
      this.avisarLibro(tenantId);
      return fila;
    });
  }

  /** `[CGA-A.18]` Lo declarado, para que se pueda revisar y corregir desde la pantalla. */
  async declaradas(): Promise<EntidadDeclarada[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => trx('finance.caja_autofill_declarada')
      .where('tenant_id', tenantId)
      .orderBy('entidad_code')
      .select('entidad_code', 'kepler_cuenta', 'kepler_concepto', 'motivo',
        'declarada_por_username', 'created_at', 'updated_at'));
  }

  /**
   * `[CGA-A.19]` Quitar una declaración: la entidad vuelve a resolverse por póliza o por tipo de
   * documento, y si ninguno alcanza, vuelve a la lista de «sin cuenta». Sin esta puerta, una
   * declaración equivocada sólo se podía TAPAR con otra, nunca retirar.
   *
   * ⚠️ Lo ya confirmado con esa cuenta NO cambia: el libro guarda el par con que se registró cada
   * movimiento. Esto sólo cambia lo que se propone de aquí en adelante.
   */
  async quitarDeclarada(entidadCode: string, user: { id?: string; username?: string }): Promise<{ quitada: boolean }> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!user?.id) throw new BadRequestException('No se pudo identificar a quien quita la declaración.');
    const entidad = String(entidadCode ?? '').trim();
    if (!entidad) throw new BadRequestException('Falta la entidad.');
    return this.tk.run(async (trx) => {
      const [antes] = await trx('finance.caja_autofill_declarada')
        .where({ tenant_id: tenantId, entidad_code: entidad })
        .delete()
        .returning(['kepler_cuenta', 'kepler_concepto', 'motivo']);
      if (!antes) return { quitada: false };
      // El rastro queda en el log con lo que había: la tabla no guarda historia.
      this.logger.log(`[CGA-A.19] ${user.username ?? user.id} quitó la declaración de ${entidad} `
        + `(era ${antes.kepler_cuenta}/${antes.kepler_concepto}: ${antes.motivo})`);
      this.avisarLibro(tenantId);
      return { quitada: true };
    });
  }

  /**
   * `[CGA-A.17]` El concepto DOMINANTE de una cuenta, según lo que las PERSONAS ya capturaron.
   *
   * El porqué, las mediciones y el control que fijó las guardas están en el bloque de
   * `resolverCuentas()` que lo consume. Acá sólo vive la consulta.
   *
   * ⛔ Devuelve un candidato **sólo** si pasa las tres guardas. Si no, `undefined` — y la fila
   * cae a declaración con su motivo, nunca a un concepto por descarte.
   */
  private async conceptoDominantePorCuenta(
    trx: Knex.Transaction, tenantId: string, cuentas: string[],
  ): Promise<Map<string, { concepto: string; soporte: number; entidades: number; ratio: number }>> {
    const m = new Map<string, { concepto: string; soporte: number; entidades: number; ratio: number }>();
    const lista = (cuentas ?? []).filter(Boolean).map(String);
    if (!lista.length) return m;

    /**
     * ⭐⭐ `[CGA-A.17u]` **LA REGLA YA NO VIVE ACÁ: SE LEE.** Acá había un GROUP BY con sus
     * umbrales, y la MISMA regla estaba escrita otra vez en SQL dentro de
     * `analytics.mv_caja_autofill_entidad` (el peldaño `hist_cta`, de la migración
     * `20261019135141`). Dos sesiones, el mismo día, el mismo código de ticket, dos respuestas.
     *
     * Contrastadas contra prod: coincidían en las 3 cuentas que mueven el dinero
     * (`115→071`, `201→201`, `511→059`) y **nunca proponían distinto** — o sea que no había
     * un error activo, pero sí uno latente: la de SQL proponía 7 cuentas más, entre ellas
     * `102→011`, que el control contra el catálogo de Kepler ya había refutado (en una cuenta
     * de CAJA el concepto dice CUÁL caja chica).
     *
     * Ahora las dos leen `analytics.v_caja_concepto_por_cuenta`. Las guardas y su porqué medido
     * viven en la migración `20261019154654`, que es el único lugar donde se pueden cambiar.
     *
     * ⚠️ La vista filtra por `tenant_id` en su propia columna, pero el filtro va igual acá: no
     * tiene RLS propio y heredar el del llamador sería suponer.
     */
    const filas = await trx('analytics.v_caja_concepto_por_cuenta')
      .where('tenant_id', tenantId)
      .whereIn('cuenta', lista)
      .select('cuenta', 'concepto', 'n', 'total', 'entidades', 'dominancia');

    for (const f of filas as Array<Record<string, unknown>>) {
      m.set(String(f.cuenta), {
        concepto: String(f.concepto),
        soporte: Number(f.n),
        entidades: Number(f.entidades),
        ratio: Number(f.dominancia),
      });
    }
    return m;
  }

  /** CS.3.1b — Llave del documento de caja = la misma que la póliza usa (doc_tipo COMPACTO). */
  private claveDoc(r: { sucursal: any; doc_tipo: any; folio: any }): string {
    return `${this.sucursalBase(r.sucursal)}|${this.tipoPolCompacto(r.doc_tipo)}|${r.folio}`;
  }

  /**
   * doc_tipo (`X-D-26`) → tipo_pol compacto de la póliza (`XD2601`). Formato Kepler:
   * `c2 c3 lpad(c4,2) c5`, y para estos doctypes de caja `c5='01'`. Verificado en prod:
   * XD2601 / XD6001 / XD2501 / XA4501 / UA0501.
   */
  private tipoPolCompacto(docTipo: any): string {
    const p = String(docTipo ?? '').split('-');
    if (p.length < 3) return '';
    return p[0] + p[1] + String(p[2]).padStart(2, '0') + '01';
  }

  /**
   * `[CGA-A.19]` Lo que se sabe de cada tipo de póliza, por tenant. Una hora de vida: es un hecho
   * ESTRUCTURAL de Kepler (cómo asienta cada tipo de documento), no un dato del día — y leerlo
   * cuesta ~150 ms, que repetidos en cada página de la cola la sacarían del medio segundo.
   * `null` también se guarda: «este tipo no tiene cuenta única» es una respuesta, no un hueco.
   */
  private readonly cacheTipoDoc = new Map<string, { at: number; v: CuentaDeTipoDocumento | null }>();

  /**
   * ⭐ `[CGA-A.19]` La cuenta que Kepler usa SIEMPRE para cada tipo de documento, leída de sus
   * pólizas de los últimos 180 días. La decisión (guardas y placebo) vive en
   * `cuentaDelTipoDeDocumento`; acá sólo la consulta y el caché.
   *
   * Medido contra prod el 2026-10-23: **155 ms** (`Index Scan using ix_gll_poliza`, 47,589 líneas
   * de 6 tipos). Se piden sólo los tipos que la página necesita y que el caché no tiene.
   */
  private async cuentasPorTipoDocumento(
    trx: Knex.Transaction, tenantId: string, tiposPol: string[],
  ): Promise<Map<string, CuentaDeTipoDocumento>> {
    const ahora = Date.now();
    const vida = 60 * 60 * 1000;
    const tipos = [...new Set(tiposPol.filter(Boolean))];
    const faltan = tipos.filter((t) => {
      const c = this.cacheTipoDoc.get(`${tenantId}|${t}`);
      return !c || ahora - c.at > vida;
    });
    if (faltan.length) {
      const res = await trx.raw(
        `SELECT tipo_pol, cuenta, max(cuenta_nombre) AS cuenta_nombre, count(*)::int AS n
           FROM analytics.gl_poliza_lines
          WHERE tenant_id = ? AND source = 'kepler'
            AND ejercicio >= extract(year FROM current_date - 180)::int
            AND (ejercicio * 100 + periodo) >= to_char(current_date - 180, 'YYYYMM')::int
            AND tipo_pol = ANY(?::text[]) AND left(cuenta, 3) <> '102'
          GROUP BY tipo_pol, cuenta`,
        [tenantId, faltan],
      );
      const mapa = cuentaDelTipoDeDocumento((res.rows ?? []) as LineasPorTipoPol[]);
      for (const t of faltan) this.cacheTipoDoc.set(`${tenantId}|${t}`, { at: ahora, v: mapa.get(t) ?? null });
    }
    const out = new Map<string, CuentaDeTipoDocumento>();
    for (const t of tipos) {
      const v = this.cacheTipoDoc.get(`${tenantId}|${t}`)?.v;
      if (v) out.set(t, v);
    }
    return out;
  }

  /** `[CGA-A.19]` Las declaraciones de las entidades de la página, en UNA consulta. */
  private async declaradasDe(
    trx: Knex.Transaction, tenantId: string, codigos: Array<string | null | undefined>,
  ): Promise<Map<string, EntidadDeclarada>> {
    const lista = [...new Set(codigos.filter(Boolean).map(String))];
    const m = new Map<string, EntidadDeclarada>();
    if (!lista.length) return m;
    const filas: EntidadDeclarada[] = await trx('finance.caja_autofill_declarada')
      .where('tenant_id', tenantId).whereIn('entidad_code', lista)
      .select('entidad_code', 'kepler_cuenta', 'kepler_concepto', 'motivo',
        'declarada_por_username', 'created_at', 'updated_at');
    for (const f of filas) m.set(String(f.entidad_code), f);
    return m;
  }

  /**
   * CS.3.1b — La contra-cuenta del propio documento, por página (batch). Medido 19 ms / 100 docs
   * contra `analytics.v_caja_doc_contracuenta`. `contra_n>1` (split) NO se usa: se declara y cae a
   * manual, nunca se inventa una sola cuenta para una póliza repartida.
   */
  private async contraDeDocumentos(trx: any, tenantId: string, rows: any[]) {
    const m = new Map<string, { contra_n: number; contra_cuenta: string; contra_cuenta_nombre: string | null }>();
    const tuplas = rows
      // `[CG.189]` La sucursal va NORMALIZADA, igual que en `claveDoc()`: la vista está indexada
      // por la base (`01`) y la bandeja trae compuestas (`01-001`). Ver `sucursalBase()`.
      .map((r) => [this.sucursalBase(r.sucursal), this.tipoPolCompacto(r.doc_tipo), String(r.folio)] as [string, string, string])
      .filter((t) => t[1]);
    if (!tuplas.length) return m;
    const filas = await trx('analytics.v_caja_doc_contracuenta')
      .where('tenant_id', tenantId)
      .whereIn(['sucursal', 'tipo_pol', 'folio'], tuplas)
      .select('sucursal', 'tipo_pol', 'folio', 'contra_n', 'contra_cuenta', 'contra_cuenta_nombre');
    for (const f of filas as any[]) {
      m.set(`${f.sucursal}|${f.tipo_pol}|${f.folio}`,
        { contra_n: Number(f.contra_n), contra_cuenta: f.contra_cuenta, contra_cuenta_nombre: f.contra_cuenta_nombre });
    }
    return m;
  }

  /** CS.3.1b — Los conceptos válidos de cada (sucursal, cuenta), para la elección acotada. */
  private async conceptosDeCuenta(trx: any, tenantId: string, pares: Array<{ sucursal: string; cuenta: string }>) {
    const m = new Map<string, Array<{ concepto: string; concepto_nombre: string | null }>>();
    if (!pares.length) return m;
    const filas = await trx('analytics.v_kepler_conceptos')
      .where('tenant_id', tenantId)
      .whereIn(['sucursal', 'cuenta'], pares.map((p) => [p.sucursal, p.cuenta]))
      .select('sucursal', 'cuenta', 'concepto', 'concepto_nombre')
      .orderBy(['cuenta', 'concepto']);
    for (const f of filas as any[]) {
      const k = `${f.sucursal}|${f.cuenta}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push({ concepto: f.concepto, concepto_nombre: f.concepto_nombre });
    }

    /**
     * ⭐⭐ `[CS.3.11]` **EL CATÁLOGO DE ALGUNAS PLAZAS VIENE RECORTADO, Y ESO FRENABA EL 71% DE LO
     * QUE FALTABA.**
     *
     * Edgar: *"debemos casar un 100% las cuentas, concepto y los movimientos de CAOS"*. Medido
     * sobre los 2,051 pendientes de 45 días, el resolvedor llegaba al **85.2%** y de los 304 que
     * faltaban, **216 eran UNA sola cuenta: la `201`**, que el documento sí trae pero que no
     * aparece en el catálogo de conceptos de su plaza.
     *
     * La causa no es la cuenta: es el catálogo. `kepler_ods.kdco` llega **incompleto en 01, 06, 07
     * y 08** —126 a 128 cuentas contra 158 a 168 en las demás—. Las plazas que migraron después
     * nunca recibieron el catálogo entero, y el resolvedor leía la ausencia como "no se puede
     * saber" cuando el dato está, en las otras ocho sucursales.
     *
     * ⭐ El respaldo exige **UNANIMIDAD POR CÓDIGO**: sólo se usa el concepto de otras plazas
     * cuando la cuenta tiene **un único código** en todas donde existe. Medido: **97 cuentas lo
     * cumplen y 69 NO** (tienen de 2 a 6 códigos distintos) — así que copiar entre plazas a ciegas
     * habría clasificado mal 69 cuentas. Las que no son unánimes se quedan en manual, a propósito.
     *
     * ⚠️ La unanimidad se mide por **CÓDIGO, no por nombre**. La `201` tiene **un código (`201`) y
     * DOS nombres**: la sucursal 03 lo escribe `PASIVO A PROVEDORES`, con un typo. Exigir que el
     * nombre coincida habría rechazado justo el caso que resuelve los 216 — un error de dedo en una
     * plaza no cambia qué concepto es.
     *
     * ⚠️ Y se declara de dónde salió: el concepto llega con `de_otra_sucursal`, para que la
     * pantalla pueda decirlo y nadie lo lea como si viniera de la póliza de su propia plaza.
     */
    const huerfanos = pares.filter((p) => !m.has(`${p.sucursal}|${p.cuenta}`));
    if (huerfanos.length) {
      const cuentas = [...new Set(huerfanos.map((p) => p.cuenta))];
      const otras = await trx('analytics.v_kepler_conceptos')
        .where('tenant_id', tenantId)
        .whereIn('cuenta', cuentas)
        .groupBy('cuenta')
        .select('cuenta')
        .count({ codigos: trx.raw('DISTINCT concepto') })
        .select(trx.raw('min(concepto) AS concepto'), trx.raw('min(concepto_nombre) AS concepto_nombre'));
      const unanime = new Map<string, { concepto: string; concepto_nombre: string | null }>();
      for (const o of otras as any[]) {
        if (Number(o.codigos) === 1) unanime.set(o.cuenta, { concepto: o.concepto, concepto_nombre: o.concepto_nombre });
      }
      for (const p of huerfanos) {
        const u = unanime.get(p.cuenta);
        if (u) m.set(`${p.sucursal}|${p.cuenta}`, [{ ...u, de_otra_sucursal: true } as any]);
      }
    }
    return m;
  }

  /**
   * El mapa declarado ruta → (cliente, cuenta), indexado por `cliente_code`.
   *
   * ⚠️ Se busca por `cliente_code` (el código del ERP) y no por `route_code`, porque es lo que el
   * cobro trae. La fila del mapa liga los dos; acá sólo se lee.
   *
   * `[CGA-A.15c]` Con `llave = 'route_code'` indexa por la ruta: es lo que trae el cobro de
   * camioneta, cuyo cliente es el genérico `CONTADO`.
   */
  private async mapaDeRutas(
    trx: Knex | Knex.Transaction, tenantId: string, codigos: Array<string | null>,
    llave: 'cliente_code' | 'route_code' = 'cliente_code',
  ): Promise<Map<string, MapaRuta>> {
    const lista = [...new Set(codigos.filter(Boolean).map(String))];
    const m = new Map<string, MapaRuta>();
    if (!lista.length) return m;
    const filas: Array<MapaRuta & { route_code: string | null }> = await trx('finance.route_customer_map')
      .where('tenant_id', tenantId).whereIn(llave, lista)
      .select('route_code', 'cliente_code', 'confirmed_at', 'kepler_cuenta', 'kepler_concepto');
    filas.forEach((f) => m.set(String(f[llave]), f));
    return m;
  }

  /**
   * ⭐ CG.20/CG.21 — **Confirmar N movimientos de un golpe, entren o salgan.**
   *
   * Es el cambio que pidió Edgar: *"mientras menos clic mejor"*. La persona ya no captura fecha,
   * contraparte, cuenta, concepto ni monto — sólo marca lo que pasó por la caja y, si contó
   * distinto de lo que dice el ERP, escribe lo contado.
   *
   * ⚠️ El arqueo es **asimétrico a propósito**: el ingreso se cuenta (el efectivo está enfrente y
   * puede no coincidir), el egreso lo manda el documento (ya salió por lo que decía el pago). El
   * input existe para los dos, pero en el egreso nace vacío — mismo motor, sin rama nueva.
   *
   * ⛔ **Cada fila va en SU PROPIA transacción, a propósito.** Si todo el lote fuera una sola trx,
   * confirmar 12 entregas y perderlas porque la tercera ya estaba aplicada convertiría el lote en
   * un castigo — y la persona volvería a capturar de a una, que es exactamente lo que esta fase
   * viene a eliminar. `create()` ya es atómico por movimiento (folio + concepto + denominaciones);
   * acá sólo se envuelve y se reporta por fila.
   *
   * ⚠️ El `23505` NO es un error de nadie: es `ux_cash_ledger_origen_vivo` haciendo su trabajo
   * cuando dos personas confirman el mismo cobro. Se reporta como `duplicado`, separado del
   * rechazo.
   */
  async crearLote(
    input: {
      items: Array<{ origen_ref: string; fecha?: string; sucursal?: string; client_uuid?: string }>;
      /** `[CGA-A.56]` El origen del efectivo de los EGRESOS del lote cuando no hay retiro: cajón. */
      origen_efectivo?: 'cajon' | null;
      /**
       * ⭐ `[CGA-A.60]` El retiro de CAOS que paga los EGRESOS del lote. Cada uno toma su monto
       * entero mientras alcance (`tomaDelRetiro`); lo que no alcance sale del cajón. Los ingresos
       * del lote no lo tocan.
       */
      caos_retiro?: { device: string; external_id: number } | null;
    },
    user: { id?: string; username?: string },
  ): Promise<ResumenLote> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!user?.id) throw new BadRequestException('No se pudo identificar al usuario que confirma.');
    const items = (input?.items ?? []).filter((i) => i && i.origen_ref);
    if (!items.length) throw new BadRequestException('No se marcó ninguna entrega.');

    // `[CGS.14]` Con la caja bloqueada el lote entero se rechaza con UNA frase, no con un error
    // idéntico por renglón. `create()` lo vuelve a revisar por si cambió a mitad del lote.
    const candado = await this.tk.run((trx) => leerCandado(trx, tenantId, user.id ?? null));
    if (candado.bloqueado) {
      throw new HttpException({ statusCode: HttpStatus.LOCKED, message: candado.texto, candado }, HttpStatus.LOCKED);
    }

    const filas: FilaLote[] = [];
    const montos = new Map<string, number>();

    // `[CGA-A.60]` El retiro se valida UNA vez, antes de la primera fila: si no sirve, no se
    // guarda nada (a diferencia de una fila mala, un retiro malo es error de todo el lote).
    const retiro = input.caos_retiro?.device && input.caos_retiro?.external_id
      ? await this.tk.run(async (trx) => this.retiroParaLote(trx, tenantId, input.caos_retiro as { device: string; external_id: number }))
      : null;
    const tomados: Array<{ monto: number; tomado: number }> = [];

    for (const it of items) {
      try {
        const pend = await this.tk.run(async (trx) => trx('finance.v_caja_movimientos_pendientes')
          .where({ tenant_id: tenantId, origen_ref: it.origen_ref })
          // `[CGA-A.15c]` `ruta` también acá: `resolverCuentas()` la usa, y si la bandeja la ve y el
          // lote no, la lista y el lote decidirían distinto sobre la misma fila.
          .first('origen_ref', 'tipo', 'origen_tipo', 'sucursal', 'clave_banco', 'doc_tipo', 'folio',
            'fecha_valor', 'entidad_code', 'beneficiario', 'concepto', 'monto', 'ruta'));

        if (!pend) {
          filas.push({ origen_ref: it.origen_ref, estado: 'duplicado',
            motivo: 'Ese documento ya no está pendiente: o se aplicó antes, o el ERP ya no lo tiene.' });
          continue;
        }

        // La cuenta se resuelve por el camino del signo — el mismo de la bandeja, para que lo que
        // se ve en pantalla y lo que se guarda no puedan divergir.
        const [conCuenta] = await this.tk.run(async (trx) => this.resolverCuentas(trx, tenantId, [pend]));
        if (!conCuenta.confirmable) {
          filas.push({ origen_ref: it.origen_ref, estado: 'no_confirmable', motivo: conCuenta.motivo_texto });
          continue;
        }

        // ⛔ `[CG.48]` Acá se leía `it.monto_contado` y lo contado mandaba sobre el documento.
        // La regla de Edgar —*el efectivo NUNCA se rechaza*— sigue en pie, pero el LOTE no es
        // su lugar: era la única vía por la que una cifra contada entraba al libro **sin un
        // billete declarado detrás** (`assertArqueo` dejaba el desglose opcional), así que el
        // arqueo del día no se podía reconstruir desde el libro que lo registró.
        //
        // El lote ESPEJA al ERP. Contar distinto va por la captura anclada, donde el monto NACE
        // del desglose — y contar todo el día va por el corte, que ya tiene su propia reja, su
        // morralla, su diferencia declarada y su doble llave.
        //
        // ⚠️ Y queda asimétrico a propósito, como el resto del módulo: el egreso lo manda el
        // documento (ya salió por lo que decía el pago); el ingreso se cuenta, y por eso tiene
        // un camino propio donde el conteo lleva denominaciones.

        // `[CGA-A.60]` Lo libre se lee FRESCO por fila: otra captura pudo tomar del retiro entre dos
        // filas. El candado de verdad es `trg_caos_link_no_excede`; esto sólo decide cuánto pedir.
        const toma = retiro && pend.tipo === 'gasto'
          ? tomaDelRetiro(Number(pend.monto), await this.tk.run(async (trx) => this.libreDelRetiro(trx, tenantId, retiro)))
          : 0;

        const mov: any = await this.create({
          tipo: pend.tipo,
          /**
           * La fecha del documento, no la de hoy: `fecha_valor` es cuándo Kepler fechó el hecho.
           *
           * ⛔ `[CG.162]` Acá decía `String(pend.fecha_valor).slice(0, 10)`, y `pend` sale de
           * `finance.v_caja_movimientos_pendientes`, donde `fecha_valor` es una columna `date`:
           * node-pg la entrega como objeto `Date` y el recorte daba `"Wed May 27"`. Cuando el
           * llamador no manda `it.fecha` —el camino del `||`— eso se iba a **escribir** al libro.
           * Es el mismo defecto que dejó 755 depósitos de CAOS declarados «sin respaldo», sobre
           * la MISMA vista y la MISMA columna; se corrigió acá al recorrer la familia.
           */
          fecha: it.fecha || diaDeFecha(pend.fecha_valor) || '',
          sucursal: it.sucursal || pend.sucursal,
          kepler_cuenta: conCuenta.kepler_cuenta,
          kepler_concepto: conCuenta.kepler_concepto,
          glosa: `${pend.doc_tipo} ${pend.folio} · ${pend.beneficiario || pend.entidad_code || 'sin beneficiario'}`.slice(0, 200),
          beneficiario: pend.beneficiario ?? null,
          monto: Number(pend.monto),
          origen_tipo: pend.origen_tipo,
          origen_ref: pend.origen_ref,
          client_uuid: it.client_uuid,
          // `[CGA-A.60]` Con retiro: el egreso que tomó algo es de CAOS (lo que le faltó es su parte
          // del cajón); el que ya no alcanzó nada salió entero del cajón.
          ...(retiro && pend.tipo === 'gasto'
            ? (toma > 0
              ? { caos_links: [{ device: retiro.device, external_id: retiro.external_id, monto: toma,
                  senales: { via: 'lote', ref: retiro.ref } }] }
              : { origen_efectivo: 'cajon' as const })
            : { origen_efectivo: input.origen_efectivo ?? null }),
          /**
           * ⭐ `[CG.196]` **CADA FILA DECLARA DE DÓNDE SALIÓ SU CUENTA.** ADR-056: *un campo
           * lleno sin saber de dónde salió es indistinguible de uno inventado.*
           *
           * Faltaba, y lo encontró la verificación de la primera corrida real del autollenado
           * (2026-10-19): las **43 filas** que escribió cuadraban al centavo contra su documento
           * de Kepler, pero **ninguna decía por qué camino se había resuelto su par contable**.
           * El motor ya lo sabía —`resolverCuentas()` devuelve `cuenta_fuente` desde `[CS.3.1b]`—
           * y se tiraba al guardar.
           *
           * ⚠️ Importa más en el camino automático que en el manual: cuando una persona captura,
           * ella es la procedencia; cuando escribe la máquina, esto es lo ÚNICO que permite
           * contestar después *«¿por qué este movimiento quedó en 201/201?»* — y medir la tasa de
           * corrección por fuente, que es la regla 4 de ADR-070 §8.5.
           */
          autofill: {
            motor: 'autollenado',
            // 'documento' · 'documento_nombre' · 'libro_dominante' · 'regla' · 'ruta'
            cuenta_fuente: conCuenta.cuenta_fuente ?? null,
            kepler_cuenta: conCuenta.kepler_cuenta ?? null,
            kepler_concepto: conCuenta.kepler_concepto ?? null,
            // Sólo viajan cuando la fuente fue `libro_dominante` ([CGA-A.17]): es el soporte que
            // justificó el concepto, para que la decisión se pueda revisar sin re-derivarla.
            concepto_soporte: conCuenta.concepto_soporte ?? null,
            concepto_entidades: conCuenta.concepto_entidades ?? null,
            decidido_en: new Date().toISOString(),
          },
        }, user);

        montos.set(it.origen_ref, Number(mov.monto));
        filas.push({ origen_ref: it.origen_ref, estado: 'guardado', folio: mov.folio });
        if (retiro && pend.tipo === 'gasto') tomados.push({ monto: Number(mov.monto), tomado: toma });

        // ⛔ `[CG.48]` Acá se evaluaba el descuadre contra `monto_contado` y se empujaba el
        // hallazgo. Sin conteo por fila no hay nada que comparar: el lote guarda el importe del
        // ERP, así que la diferencia es cero **por construcción** y un hallazgo sería ruido.
        // La diferencia real la levanta el corte, contra el efectivo contado de verdad.
      } catch (e: any) {
        if (e?.code === '23505') {
          filas.push({ origen_ref: it.origen_ref, estado: 'duplicado',
            motivo: 'Otra persona confirmó este mismo documento. No entra dos veces.' });
        } else {
          // Se reporta el mensaje, NO se traga: una fila que falló en silencio se lee como guardada.
          // `[LE.0.9]` Con la frase del libro si la hay; si no, el mensaje de Postgres sin el SQL.
          filas.push({ origen_ref: it.origen_ref, estado: 'rechazado', motivo: fraseDeErrorDeCaja(e) ?? soloLaCausa(e) });
        }
      }
    }
    // CG.23.2 — Mismo aviso que en la captura suelta: confirmar un lote cambia la bandeja de
    // todos, y quien la tenga abierta al lado no puede quedarse con filas que ya no están.
    this.avisarLibro(tenantId);
    return resumirLote(filas, montos, retiro ? resumirRetiroLote(retiro, tomados) : undefined);
  }

  /**
   * `[CGA-A.60]` El retiro que va a pagar un lote: que exista, que sea un RETIRO (Dispensar), que no
   * esté en una custodia cerrada y que le quede algo libre. Devuelve lo libre al empezar.
   */
  private async retiroParaLote(trx: Knex.Transaction, tenantId: string, r: { device: string; external_id: number }) {
    const m = await trx('analytics.caos_cash_movements as m')
      .where({ 'm.tenant_id': tenantId, 'm.device': r.device, 'm.external_id': r.external_id })
      .first('m.device', 'm.external_id', 'm.type_id', 'm.ref',
        trx.raw(`${sqlDisponibleCaos('m')} AS libre`),
        trx.raw(`${(await CajaCustodiaService.hayCustodia(trx)) ? sqlCustodiaCerrada('m') : 'false'} AS cerrada`));
    if (!m) throw new BadRequestException('Ese retiro de CAOS no existe.');
    if (Number(m.type_id) !== 4) throw new BadRequestException('Sólo un RETIRO de CAOS (Dispensar) paga egresos.');
    if (m.cerrada) throw new BadRequestException('Ese retiro tiene su custodia cerrada: ya no paga egresos.');
    const libre = redondea2(Number(m.libre));
    if (!(libre > 0)) throw new BadRequestException(`Al retiro ${m.ref || m.external_id} ya no le queda nada libre.`);
    return { device: String(m.device), external_id: Number(m.external_id), ref: m.ref ?? null, libre_antes: libre };
  }

  private async libreDelRetiro(trx: Knex.Transaction, tenantId: string, r: { device: string; external_id: number }) {
    const m = await trx('analytics.caos_cash_movements as m')
      .where({ 'm.tenant_id': tenantId, 'm.device': r.device, 'm.external_id': r.external_id })
      .first(trx.raw(`${sqlDisponibleCaos('m')} AS libre`));
    return Number(m?.libre ?? 0);
  }

  /**
   * `[CGA-A.60]` Los retiros de CAOS a los que todavía les queda dinero libre: los que pueden pagar
   * un lote. Ventana de la cola; los de custodia cerrada no se ofrecen.
   */
  async retirosLibres(q: { from?: string; limit?: number } = {}): Promise<CaosRetirosLibres> {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 30, 1), 100);
    const desde = q.from || new Date(Date.now() - CAJA_VENTANA_DIAS * 86400000).toISOString().slice(0, 10);
    return this.tk.run(async (trx) => {
      let qb = trx('analytics.caos_cash_movements as m')
        .where('m.tenant_id', tenantId).where('m.type_id', 4).where('m.occurred_at', '>=', desde)
        .whereRaw(`${sqlDisponibleCaos('m')} > 0.005`);
      if (await CajaCustodiaService.hayCustodia(trx)) qb = qb.whereRaw(`NOT ${sqlCustodiaCerrada('m')}`);
      const rows = await qb
        .orderBy([{ column: 'm.occurred_at', order: 'desc' }, { column: 'm.external_id', order: 'desc' }])
        .limit(limit)
        .select('m.device', 'm.external_id', 'm.occurred_at', 'm.ref', 'm.user_external',
          trx.raw('abs(m.total) AS total'), trx.raw(`${sqlDisponibleCaos('m')} AS libre`));
      type Cruda = { device: string; external_id: string | number; occurred_at: string | Date; ref: string | null;
        user_external: string | null; total: string | number; libre: string | number };
      return {
        rows: (rows as Cruda[]).map((r) => ({
          device: r.device, external_id: Number(r.external_id),
          occurred_at: r.occurred_at instanceof Date ? r.occurred_at.toISOString() : String(r.occurred_at),
          ref: r.ref, user_external: r.user_external,
          total: Number(r.total), libre: redondea2(Number(r.libre)),
        })),
        desde, limit,
      };
    });
  }

  /**
   * La diferencia entre el cobro del ERP y lo contado se levanta como hallazgo.
   *
   * ⚠️ Se enchufa por el port (`FINANCE_FINDINGS_SINK_PORT`) y es `@Optional()`: si Maat está
   * apagado esto es un **no-op** y la captura sigue. Un hallazgo que no se pudo registrar no puede
   * tumbar el registro del dinero — el efectivo ya entró.
   */
  private async empujarDescuadre(tenantId: string, pend: any, d: Descuadre, clase: ClaseDescuadre = 'caja_entrega') {
    if (!this.findingsSink?.pushFindings) return;
    const esIngreso = clase === 'caja_entrega';
    const rule_key = esIngreso ? 'caja_entrega_difiere' : 'caja_egreso_difiere';
    try {
      await this.findingsSink.pushFindings(tenantId, [{
        rule_key,
        clase: 'error_captura',
        // El contrato del port sólo admite info|warn|critical. Un faltante grande es `critical`;
        // uno chico sigue siendo `warn` y NUNCA `info`: un descuadre de caja no es una nota.
        severity: Math.abs(d.diferencia) >= 1000 ? 'critical' : 'warn',
        score: Math.min(1, Math.abs(d.diferencia) / 1000),
        titulo: `${pend.doc_tipo ?? ''} ${pend.folio}: ${d.diferencia > 0 ? 'sobra' : 'falta'} ${Math.abs(d.diferencia).toFixed(2)}`.trim(),
        resumen: d.resumen,
        entity: { tipo: clase, origen_ref: pend.origen_ref, sucursal: pend.sucursal, caja: pend.clave_banco ?? null },
        periodo: String(pend.fecha_valor ?? pend.cobro_date ?? '').slice(0, 7) || null,
        importe: Math.abs(d.diferencia),
        evidencia: {
          origen_ref: pend.origen_ref, folio: pend.folio, doc_tipo: pend.doc_tipo ?? null,
          contraparte: pend.beneficiario ?? pend.entidad_code ?? null,
          monto_documento: Number(pend.monto), diferencia: d.diferencia,
        },
        dedup_key: d.dedup_key,
      }], [{
        rule_key,
        clase: 'error_captura',
        nombre: esIngreso ? 'Entrega de caja distinta del cobro de Kepler' : 'Egreso de caja distinto del pago de Kepler',
        descripcion: esIngreso
          ? 'Lo contado al recibir la entrega no coincide con el importe del cobro registrado en el ERP.'
          : 'Lo que salió de la caja no coincide con el importe del pago registrado en el ERP.',
      }]);
    } catch { /* el hallazgo nunca rompe a la captura */ }
  }

  /**
   * ⭐ CG.20 — **Los gastos que se repiten se ofrecen, no se reescriben.**
   *
   * Medido en 30 días: **562 de 978 gastos (57 %)** caen en un par (cuenta, concepto) que ya se usó
   * 3+ veces — `nom 35 efectivo` 27×, `bot pau` 26×, `recoleccion` 20×. Y `Krmn` tecleó **61 gastos
   * en una hora**. Un toque en un chip llena cuenta, concepto y beneficiario; sólo queda el importe.
   *
   * 🔴 **CORREGIDO en CG.21.** Acá decía *"el gasto NO se deriva de Kepler — no está ahí"*. Era
   * falso: está entero, y el discriminante es `kdm1.c45` (la cuenta por la que salió el dinero,
   * `0011 CAJA GENERAL` en `kdb1`). Cobertura medida sobre 5 meses cerrados: **$44,108,221.92 en
   * la caja contra $44,123,427.09 en Kepler = 100 %**. El gasto se **confirma** desde la bandeja.
   *
   * Estos chips quedan para lo que de verdad no tiene documento, y siguen sin anclaje ni árbitro:
   * bajan los clics, no vuelven auditable el dato. Se dice para que nadie lo lea como lo otro.
   *
   * Se aprende del propio libro (`finance.cash_ledger`), que es lo que esa persona ya capturó.
   */
  async frecuentes(q: { tipo?: string; sucursal?: string; limit?: number }, user: { id?: string }) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 12, 1), 40);
    return this.tk.run(async (trx) => {
      let qb = trx('finance.cash_ledger')
        .where({ tenant_id: tenantId, tipo: q.tipo || 'gasto' })
        .whereNull('deleted_at').whereNot('estado', 'cancelado')
        .whereNotNull('kepler_cuenta').whereNotNull('kepler_concepto');
      if (q.sucursal) qb = qb.where('sucursal', q.sucursal);
      // Sólo lo que ESA persona usa: los chips de otro capturista son ruido, y peor, son una
      // sugerencia de mandar dinero a una cuenta que no es la suya.
      if (user?.id) qb = qb.where('created_by', user.id);

      const usos = await qb
        .groupBy('kepler_cuenta', 'kepler_concepto', 'glosa', 'beneficiario')
        .select('kepler_cuenta', 'kepler_concepto', 'glosa', 'beneficiario')
        .count({ usos: '*' })
        .max({ ultimo_uso: 'fecha' })
        .orderBy('usos', 'desc')
        .limit(200);

      const rows = rankearFrecuentes(usos.map((u: any) => ({ ...u, usos: Number(u.usos) })), limit);
      return {
        rows, limit,
        // Cuántos gastos del periodo caen en un par repetido. Sin esto, una lista de 3 chips se lee
        // igual tanto si la persona repite todo como si nunca repite nada.
        medido: { pares_con_soporte: rows.length, minimo_usos: FRECUENTE_MIN_USOS },
      };
    });
  }

  /**
   * ⭐⭐ `[CG.183]` **LA COBERTURA: contra qué se está publicando el KPI.**
   *
   * Medido contra prod el 2026-10-14, ventana 01→14-oct: el libro tiene **70 movimientos y
   * \$774,890.89**, y la cola por confirmar **549 y \$3,827,485.38** — o sea que el encabezado
   * publica el **11.3 % de los movimientos y el 16.8 % del dinero** sin decirlo. El rótulo «El
   * libro, del X al Y» no miente, dice de dónde sale; lo que falta es el denominador.
   *
   * ── Las tres decisiones que no son obvias ───────────────────────────────────────────────────
   *
   * 1. ⛔ **Tres filtros vuelven la comparación imposible, no incorrecta.** `cuenta`, `search` y
   *    `mios` no existen del lado por confirmar: son documentos del ERP que nadie capturó todavía,
   *    así que no tienen cuenta contable nuestra, ni texto nuestro, ni **dueño**. ⚠️ `mios` es el
   *    peor: devolver `0` ahí publicaría **100 % de cobertura**, que es el resultado más
   *    tranquilizador y el más falso. Por eso el estado es `no_corresponde` y `por_confirmar` va
   *    `null` — un `null` no se divide por accidente.
   *
   * 2. ⛔ **`sucursal` se normaliza con `split_part(...,'-',1)` en LOS DOS lados.** La cola trae
   *    códigos compuestos (`01-001`…`01-005`, nacidos del corte del 1-oct) que el libro no tiene.
   *    Medido: comparar por igualdad en Padre Hidalgo da **78 movimientos / \$774,054** cuando son
   *    **107 / \$1,301,686** — esconde **29 movimientos y \$527,631.59, el 40.5 %**, y el renglón
   *    se ve perfectamente sano. Un filtro que coincide a medias no falla: resta en silencio.
   *
   * 3. ⛔ **La frescura decide el estado, y la regla vive ACÁ, no en la pantalla.** No es higiene:
   *    es aritmética. Medido, **139 de 1,308 movimientos del universo de 30 días (10.6 %) entraron
   *    en las últimas 72 h** — o sea que **un carril parado tres días MEJORA la cobertura solo**,
   *    porque encoge el denominador. Una cifra que mejora cuando la ingesta se cae no se puede
   *    publicar; se declara `sin_medir`.
   *
   * ⚠️ El denominador replica el `whereNotExists` por glosa de `movimientosPendientes()`. Sin eso
   * contaría documentos que la cola **ya oculta** por estar capturados, y la cobertura saldría peor
   * de lo que es — midiendo trabajo que ya se hizo.
   */
  private async coberturaDe(
    trx: Knex.Transaction,
    tenantId: string,
    q: LedgerQuery,
    capturado: { movimientos: number; monto: number },
    periodoReal: { from: string | null; to: string | null },
  ): Promise<CajaCobertura> {
    /**
     * ⛔ La ventana sale del `from`/`to` que recibió la petición, **nunca** de una fija. Medido con
     * el numerador casi quieto (69→71): la cobertura da **12.0 % (mes en curso) · 5.4 % (30 d) ·
     * 3.6 % (45 d) · 2.9 % (un día)**. Una ventana equivocada no se equivoca un poco: da cuatro
     * respuestas y todas parecen razonables.
     *
     * ⚠️ Y cuando NO vienen —`list()` no impone ventana por default, a diferencia de `range()`—
     * se publica el periodo **que de verdad se contó** (el mínimo y el máximo de lo que entró al
     * KPI), no un mes inventado. Un mes inventado sería una cuarta respuesta plausible.
     */
    /**
     * ⛔⛔ **LA VENTANA ES PROPIEDAD DE LO QUE SE PREGUNTÓ, NO DE LO QUE CONTESTÓ.**
     *
     * Acá se derivaba del `min(fecha)`/`max(fecha)` de lo capturado, y era un defecto grave que
     * fallaba **hacia el lado tranquilizador**. Medido en prod el 2026-10-14, sin `from`/`to`:
     *
     *     numerador (sin filtro de fecha)      75 movimientos, del 2026-09-25 al 2026-12-10
     *     denominador RECORTADO a esa ventana     835
     *     denominador real, sin recortar       13,235
     *
     *     cobertura publicada  8.2 %      cobertura real  0.6 %      ← 15× mejor
     *
     * El numerador no llevaba filtro de fecha —cubría todo el libro— pero el denominador sí se
     * acotaba a la ventana derivada, o sea **al tramo donde el numerador casualmente vive**. El
     * denominador se encoge hasta alcanzar al numerador y el porcentaje se ve quince veces mejor,
     * sin que nada se rompa: `8.2 %` es perfectamente plausible.
     *
     * ⚠️ Y muerde también el caso lleno: si alguien pide 01→31 y el libro sólo tiene del 05 al 12,
     * se publicaría «ventana 05→12» sobre cifras calculadas en 31 días.
     *
     * ⭐ Por eso la ventana es **lo que vino en la petición**, y se conoce siempre — haya filas o
     * no. ⛔ `null` significa **«sin límite»**, NO «no se sabe»: son dos ausencias distintas y
     * confundirlas es exactamente lo que separa `no_corresponde` de `sin_medir` un campo más
     * abajo. Lo que no se pudo determinar va en `estado: 'sin_medir'`, nunca en un `null` de acá.
     *
     * ⚠️ `periodoReal` se conserva y se publica aparte (`periodo_contado`): decir en qué tramo
     * cayeron de verdad los movimientos es útil, pero **no es la ventana** y no puede acotar el
     * denominador.
     */
    const ventana = ventanaDeCobertura(q);
    void periodoReal; // se publica aparte, en `list()`: describe, no acota.

    // Orden fijo y TODOS los activos: nombrar sólo el primero manda a quitar uno y volver a chocar
    // con el siguiente.
    const incompatibles: CajaCoberturaFiltro[] = [];
    if (q.cuenta) incompatibles.push('cuenta');
    if (q.search) incompatibles.push('search');
    if (q.solo_de) incompatibles.push('mios');

    if (incompatibles.length) {
      const nombres: Record<CajaCoberturaFiltro, string> = {
        cuenta: 'la cuenta contable', search: 'la búsqueda', mios: '«los míos»',
      };
      return {
        estado: 'no_corresponde', ventana, capturado, por_confirmar: null,
        frescura: await this.frescuraCobertura(trx),
        motivo: {
          tipo: 'filtro', filtros: incompatibles,
          texto: `Con ${incompatibles.map((f) => nombres[f]).join(' y ')} no hay con qué comparar: `
            + 'lo que falta por confirmar son documentos del ERP que nadie capturó todavía, así que '
            + 'no tienen cuenta, ni texto nuestro, ni dueño.',
        },
      };
    }

    const frescura = await this.frescuraCobertura(trx);
    if (frescura.status !== 'fresh') {
      return {
        estado: 'sin_medir', ventana, capturado, por_confirmar: null, frescura,
        motivo: {
          tipo: 'fallo',
          texto: frescura.status === 'unknown'
            ? 'No se pudo medir la frescura de la cola por confirmar, así que no se puede decir contra qué se compara.'
            : `La cola por confirmar está atrasada (${frescura.age_human ?? 'sin edad'}): con el carril rezagado la cobertura MEJORA sola y no se puede publicar.`,
        },
      };
    }

    try {
      // ⭐ `[CGA-A.10]` Misma regla que en `movimientosPendientes()`: por LLAVE donde la hay,
      // y el `LIKE` sólo para lo histórico sin `declared_doc_ref`. **Las dos tienen que decir
      // lo mismo**: si una se cambia y la otra no, la cobertura mide contra otra cola.
      // `[CGA-A.49]` Ahora es literalmente la misma regla: un fragmento compartido, no una copia.
      let qb = trx('finance.v_caja_movimientos_pendientes')
        .where('tenant_id', tenantId)
        .whereRaw(cajaFueraDelLibroSql('v_caja_movimientos_pendientes'));
      if (ventana.from) qb = qb.where('fecha_valor', '>=', ventana.from);
      if (ventana.to) qb = qb.where('fecha_valor', '<=', ventana.to);
      if (q.tipo) qb = qb.where('tipo', q.tipo);
      // ⛔ La normalización, acá. Ver el punto 2 del docstring: sin esto se esconde el 40.5 %.
      if (q.sucursal) qb = qb.whereRaw(`split_part(sucursal,'-',1) = split_part(?,'-',1)`, [q.sucursal]);

      const [d] = await qb.select(
        trx.raw(`count(*)::int AS movimientos`),
        // ⛔ `::numeric`, nunca `::float8`: es dinero. Y `n()` en el map porque el repo no fija
        // `setTypeParser` y un `numeric` llega como string.
        trx.raw(`coalesce(sum(monto),0)::numeric AS monto`),
      );

      return {
        estado: 'medida', ventana, capturado, frescura, motivo: null,
        por_confirmar: {
          movimientos: Number(d?.movimientos ?? 0),
          monto: Number(Number(d?.monto ?? 0).toFixed(2)),
        },
      };
    } catch (e) {
      // ⛔ Un fallo se DECLARA, no se publica como cobertura total. Es `[CG.181]` —el 429 que salió
      // como «0 corte(s)»— en este mismo módulo y el mismo día. Y el texto nunca lleva el mensaje
      // crudo de Postgres: esto llega a una pantalla de captura de efectivo (`[CG.154]`).
      this.logger.warn(`cobertura sin medir: ${(e instanceof Error ? e.message : String(e)).slice(-300)}`);
      return {
        estado: 'sin_medir', ventana, capturado, por_confirmar: null, frescura,
        motivo: { tipo: 'fallo', texto: 'No se pudo leer la cola por confirmar. Lo revisa Sistemas.' },
      };
    }
  }

  /**
   * `[CG.183]` La frescura de la cobertura: **dos piernas, y gana la peor.** Un matview fresco
   * sobre un ODS parado es verde falso — por eso no alcanza con mirar el refresco.
   *
   * ⚠️ `unknown` si no se puede medir, nunca `fresh`. No poder medir no es estar al día, y este
   * módulo ya fue corregido por eso en `[CG.141.1]`.
   */
  private async frescuraCobertura(trx: Knex.Transaction): Promise<Freshness> {
    try {
      const filas = await trx('analytics.cron_runs')
        .whereIn('job_key', ['ods_live_hot', 'ods_live_mirror', 'ods_live_caja'])
        .select('job_key', 'last_finish');
      if (!filas.length) {
        return composeFreshness([
          evalInput('cobertura_caja', 'Cola por confirmar', null, CAJA_AUTOFILL_FRESCURA_H),
        ]);
      }
      return composeFreshness(filas.map((f: { job_key: string; last_finish: string | null }) =>
        evalInput(f.job_key, ETIQUETA_CARRIL[f.job_key] ?? f.job_key, f.last_finish, CAJA_AUTOFILL_FRESCURA_H)));
    } catch {
      // La ausencia del latido se DECLARA. Si acá se devolviera `fresh`, la cobertura se publicaría
      // sobre un denominador de edad desconocida — que es el verde falso que ADR-056 persigue.
      return composeFreshness([
        evalInput('cobertura_caja', 'Cola por confirmar', null, CAJA_AUTOFILL_FRESCURA_H),
      ]);
    }
  }

  /** Lista paginada con KPIs del mismo filtro — el encabezado no puede contar otra cosa. */
  async list(q: LedgerQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
    const offset = Math.max(Number(q.offset) || 0, 0);

    return this.tk.run(async (trx) => {
      const base = () => {
        let qb = trx('finance.cash_ledger').where('tenant_id', tenantId).whereNull('deleted_at');
        // `[CG.86]` «Los míos»: por `created_by` (el id del token), NUNCA por el nombre. El
        // buscador ya miraba `created_by_username`, pero un nombre no es una identidad — en esta
        // base hay dos «Guillermo», y un apellido mal tecleado devuelve el libro de otra persona.
        // Va en `base()` para que los KPIs se calculen sobre lo MISMO que la lista.
        if (q.solo_de) qb = qb.where('created_by', q.solo_de);
        if (q.from) qb = qb.where('fecha', '>=', q.from);
        if (q.to) qb = qb.where('fecha', '<=', q.to);
        if (q.tipo) qb = qb.where('tipo', q.tipo);
        if (q.sucursal) qb = qb.where('sucursal', q.sucursal);
        if (q.cuenta) qb = qb.where('kepler_cuenta', q.cuenta);
        if (q.search) {
          // CS.3.9 — Buscador universal: nuestro folio, folio/doc de Kepler (origen_ref), beneficiario,
          // descripción (glosa + nombre de concepto), usuario que capturó, y cuenta/concepto contable.
          // Escapar %/_/\: sin esto, buscar "100%" devuelve TODO (el backslash es el escape default de
          // ILIKE en Postgres, así que alcanza con anteponerlo — no hace falta cláusula ESCAPE).
          const s = `%${q.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          // `[CGA-A.59]` Por RUTA («501», «R501», «ruta 501») y por SUCURSAL de origen («Canindo»).
          const ruta = rutaBuscada(q.search);
          const servidores = codigosDeSucursalBuscada(q.search);
          qb = qb.where((b: Knex.QueryBuilder) => {
            b.whereILike('glosa', s)
              .orWhereILike('beneficiario', s)
              .orWhereILike('folio', s)
              .orWhereILike('origen_ref', s)
              .orWhereILike('created_by_username', s)
              .orWhereILike('kepler_concepto_nombre', s)
              .orWhereILike('kepler_concepto', s)
              .orWhereILike('kepler_cuenta', s);
            if (ruta) b.orWhere('ruta', ruta);
            // El servidor es el prefijo del documento ('06|…' o '06-001|…'), o la sucursal capturada.
            for (const c of servidores) b.orWhereRaw(`split_part(split_part(origen_ref, '|', 1), '-', 1) = ?`, [c]).orWhere('sucursal', c);
          });
        }
        return qb;
      };

      /**
       * ⭐⭐ `[CG.126]` **EL LIBRO NO DECÍA A QUÉ CAJA ENTRÓ EL DINERO.**
       *
       * Edgar, 2026-10-19: *«debemos diferenciar lo que entra a caja general vs lo que entra a
       * CAOS»*. El cuadre del día ya lo separa desde `[CG.139]` —un cobro de ruta es UN
       * movimiento con dos destinos: los billetes a la máquina y la morralla al cajón—, pero el
       * libro publicaba sólo `monto`, o sea el total, y leerlo como «entró a caja general»
       * **sobredeclara el efectivo del cajón por todo lo que se fue a la bóveda**.
       *
       * ⛔ Sale de `analytics.v_caja_reparto_movimiento`, que es el MISMO resolvedor que usa el
       * cuadre (`cash-cut.service.ts`, `movimientosDelDia`). No se recalcula acá: dos derivaciones
       * del mismo reparto es la forma de que el libro y el cuadre discrepen un día sin que nadie
       * sepa cuál manda.
       *
       * ⭐ **Las DOS mitades se leen de la vista, ninguna se resta acá.** El primer intento
       * derivaba `en_cajon` como `monto - en_boveda` —que es lo que hace el cuadre— hasta que la
       * verificación contra prod mostró que **la vista ya publica `en_cajon`**. Restarlo igual
       * sería la tercera versión del mismo número.
       *
       * ⚠️ Va en ESTA consulta y **no en `base()`**: `base()` lo reusa el KPI con su propio
       * `.select()` de agregados, y Postgres rechaza una columna no agregada ahí. Un `select` en
       * el lugar equivocado habría roto el encabezado del libro, no esta lista.
       *
       * ⚠️ `'*'` explícito porque la consulta no tenía `select` ninguno: sin él, agregar la
       * columna derivada dejaría la fila **sólo** con esa columna y la pantalla entera en blanco.
       *
       * 🧪 **Verificado contra prod en sólo lectura el 2026-10-19** (no se compila local): la
       * vista existe con `cash_ledger_id · en_boveda · en_cajon`, el subselect corre, y de las
       * **236 filas del libro hay 0 sin reparto y 64 que tocan la bóveda**. El caso que lo
       * justifica, textual de prod: `CI-2026-00112` vale $19,313.00 y se parte en **$19,250.00
       * a la máquina y $63.00 al cajón** — publicar el total como «entró a caja general»
       * sobredeclaraba ese renglón en un 99.7 %.
       */
      /**
       * ⛔⛔ `[CG.127]` **EL LISTADO BAJABA LAS FIRMAS, Y SON EL 98.8 % DEL PESO.**
       *
       * Era `select('*')`, así que cada fila traía `firma_png` —un PNG en base64— y **la tabla
       * no pinta ninguna**. Medido contra prod el 2026-10-20, periodo 01→19 oct:
       *
       *     248 filas · 39 con firma · firmas 1,386 kB · texto 17 kB · 5,723 bytes/fila
       *
       * O sea que traer el periodo entero costaba ~1.4 MB de los cuales 1.386 MB no se usan.
       * Eso es lo que hacía caro subir el tope, y por lo tanto lo que mantenía la lista topada
       * en 100 con 148 filas invisibles.
       *
       * ⭐ **Nadie la leía de acá.** Recorridos los consumidores antes de sacarla: el único es
       * esta pantalla, y su botón de reimprimir pide el detalle aparte (`svc.detalle(id)`), que
       * sí la trae. `firma_estado` y `firma_nombre` se quedan — el desplegable los muestra.
       *
       * ⚠️ La lista es EXPLÍCITA a propósito: con `select('*')` una columna nueva y pesada vuelve
       * a entrar sola el día que alguien la agregue, sin que nadie lo decida.
       */
      const rows = await base()
        .select(
          'id', 'folio', 'tipo', 'fecha', 'hora', 'sucursal', 'centro_costo',
          'kepler_cuenta', 'kepler_concepto', 'kepler_cuenta_nombre', 'kepler_concepto_nombre',
          'glosa', 'beneficiario', 'beneficiario_rfc', 'monto', 'morralla', 'venta_credito',
          'origen_tipo', 'origen_ref', 'origen_uuid', 'declared_doc_ref', 'sin_documento_motivo',
          'autofill', 'estado', 'corte_id',
          // `[CGA-A.59]` La ruta del cobro de camión (la pantalla dice «Canindo · Ruta 501»).
          'ruta',
          'firma_estado', 'firma_nombre', 'firma_at',
          'cancel_reason', 'cancelled_by_username', 'cancelled_at',
          'created_by', 'created_by_username', 'created_at', 'updated_at',
          trx.raw(`COALESCE((SELECT r.en_boveda FROM analytics.v_caja_reparto_movimiento r
                              WHERE r.cash_ledger_id = finance.cash_ledger.id), 0) AS en_boveda`),
          trx.raw(`COALESCE((SELECT r.en_cajon FROM analytics.v_caja_reparto_movimiento r
                              WHERE r.cash_ledger_id = finance.cash_ledger.id), monto) AS en_cajon`),
        )
        .orderBy([{ column: 'fecha', order: 'desc' }, { column: 'folio', order: 'desc' }])
        .limit(limit).offset(offset);

      /**
       * ⛔ `[CG.72]` **EL KPI SUMABA LOS CANCELADOS.** Encontrado corriendo la pantalla de verdad
       * en producción: se guardó un movimiento de prueba de $20, se canceló, y el encabezado del
       * libro siguió publicando ese gasto. Medido contra prod antes de tocar nada:
       *
       *   movimientos 3 · cancelados 1 · monto cancelado $20.00
       *   gastos ANTES $131,080.00  →  gastos AHORA $131,060.00
       *
       * Un movimiento cancelado es, por definición, dinero que **no se movió**: sumarlo en
       * «Gastos» publica una salida de caja que no existió. Hoy el libro tiene 3 filas y el daño
       * son $20; con volumen, cada cancelación infla el gasto del período.
       *
       * ⭐ Y el arreglo NO es sólo restarlos, porque el principio de este método —«KPIs del mismo
       * filtro: el encabezado no puede contar otra cosa»— es correcto y hay que conservarlo: la
       * lista SÍ muestra los cancelados (son auditoría, no basura). Así que el encabezado sigue
       * describiendo exactamente lo que se ve, pero **declarando** la parte cancelada en vez de
       * mezclarla con el dinero (ADR-056): `movimientos` cuenta todo, `cancelados` y
       * `monto_cancelado` dicen cuánto de eso no es dinero, y los tres importes son de lo vivo.
       *
       * ⚠️ `IS DISTINCT FROM` y no `<>`: hoy `estado` es NOT NULL con default `registrado`
       * (verificado en prod), pero con `<>` un `NULL` futuro saldría de los tres importes **en
       * silencio** — o sea que el día que alguien haga la columna nullable, el gasto publicado
       * empezaría a faltar sin que nada se rompa.
       */
      const [kpi] = await base().select(
        trx.raw(`count(*)::int AS movimientos`),
        trx.raw(`count(*) FILTER (WHERE estado = 'cancelado')::int AS cancelados`),
        trx.raw(`coalesce(sum(monto) FILTER (WHERE estado = 'cancelado'),0)::numeric AS monto_cancelado`),
        trx.raw(`coalesce(sum(monto) FILTER (WHERE tipo='ingreso' AND estado IS DISTINCT FROM 'cancelado'),0)::numeric AS ingresos`),
        trx.raw(`coalesce(sum(monto) FILTER (WHERE tipo='gasto' AND estado IS DISTINCT FROM 'cancelado'),0)::numeric AS gastos`),
        trx.raw(`coalesce(sum(monto) FILTER (WHERE tipo='deposito' AND estado IS DISTINCT FROM 'cancelado'),0)::numeric AS depositos`),
      );

      /**
       * `[CG.183]` El periodo que DE VERDAD se contó, para cuando no vienen `from`/`to`. Sale de la
       * misma consulta filtrada, así que describe exactamente lo que entró al KPI — no un mes
       * inventado, que sería una respuesta plausible más (ver `coberturaDe`).
       */
      const [periodo] = await base().select(
        trx.raw(`to_char(min(fecha),'YYYY-MM-DD') AS desde`),
        trx.raw(`to_char(max(fecha),'YYYY-MM-DD') AS hasta`),
      );

      // ⚠️ `n()` sobre los importes del KPI: el repo no fija `setTypeParser`, así que un `::numeric`
      // llega como STRING. Hoy la pantalla sobrevive porque `money()` hace `Number(v || 0)`; el
      // contrato de la cobertura exige `number` y acá se cumple en el origen.
      const n = (v: unknown) => Number(Number(v ?? 0).toFixed(2));
      const cobertura = await this.coberturaDe(
        trx, tenantId, q,
        {
          movimientos: Number(kpi?.movimientos ?? 0),
          monto: n(Number(kpi?.ingresos ?? 0) + Number(kpi?.gastos ?? 0) + Number(kpi?.depositos ?? 0)),
        },
        { from: periodo?.desde ?? null, to: periodo?.hasta ?? null },
      );

      /**
       * ⭐ `[CG.146]` **Qué gasto pagó cada renglón** — la liga que faltaba entre este libro y el
       * trámite del gasto (`/finanzas/gastos`).
       *
       * El libro guarda la llave del PAGO (`NN|X-D-26|folio|0011`); a qué gasto `XA1001` fue a
       * parar ese efectivo sólo lo sabe Kepler (`analytics.v_pago_salda_gasto`). Medido el
       * 2026-12-04: de los pagos en efectivo que saldan un gasto, **538 de 670 ya estaban acá**
       * —entran por la bandeja de pagables, rotulados `pago_proveedor`— y **ninguno decía cuál**.
       *
       * ⛔ **Un segundo viaje, no un join.** Cruzar la lista con la vista en una sola consulta
       * cuesta **7,023 ms** (`split_part` sobre `origen_ref` no es indexable); pidiendo después
       * sólo las aplicaciones de ESTA página, **44 ms**. Mismo patrón que `[PGP.252]`.
       *
       * ⛔ Va **fuera de `base()`** y después del `limit`: pregunta por la página, no por el
       * universo. Y no toca el KPI — el encabezado sigue contando lo mismo que antes (regla 15).
       */
      const indicePagos = porPago(await aplicacionesDeLosPagos(trx, tenantId, rows as RenglonDeLibro[]));
      /**
       * ⛔ `null` cuando el renglón **no es un pago** (un cobro, un depósito) y lista **vacía**
       * cuando es un pago que no saldó ningún gasto (los de mercancía: PAPAS JOAQUIN). Son dos
       * respuestas distintas y la pantalla las pinta distinto; fundirlas afirmaría lo que no es.
       */
      const filas = (rows as Array<Record<string, unknown>>).map((r) => {
        const gastos = gastosDelRenglon(r as unknown as RenglonDeLibro, indicePagos);
        return { ...r, gastos_pagados: gastos, total_aplicado: gastos ? totalAplicado(gastos) : null };
      });

      return {
        rows: filas, kpi, limit, offset, has_more: rows.length === limit, cobertura,
        /**
         * ⚠️ `[CG.183]` En qué tramo cayeron DE VERDAD los movimientos contados. Es informativo y
         * va **aparte de `cobertura.ventana`** a propósito: describir no es acotar. Derivarlo y
         * usarlo como ventana es el defecto que inflaba la cobertura 15× — el denominador se
         * encogía hasta alcanzar al numerador.
         *
         * `null` en las dos puntas cuando no se contó nada.
         */
        // ⚠️ `from`/`to`, NO `desde`/`hasta`: `CLAUDE.md` §Convenciones fija English snake_case para
        // los campos de DTO, y un rango de fechas no es un término de dominio sin traducción. Dos
        // vocabularios para lo mismo a diez líneas de distancia —y justo entre los dos campos que
        // esta fase existe para no mezclar— es cómo el próximo lector adivina cuál describe qué.
        periodo_contado: { from: periodo?.desde ?? null, to: periodo?.hasta ?? null } satisfies CajaPeriodoContado,
      };
    });
  }

  async detail(id: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const mov = await trx('finance.cash_ledger').where({ tenant_id: tenantId, id }).first();
      if (!mov) throw new NotFoundException('Movimiento no encontrado');
      const denominaciones = await trx('finance.cash_ledger_denominations')
        .where({ tenant_id: tenantId, cash_ledger_id: id })
        .orderBy('denominacion', 'desc')
        // `[CGP-L.8]` Con su `flujo`: el comprobante tiene que poder decir qué fue cambio.
        .select('denominacion', 'piezas', 'flujo');
      // Neto (recibido − devuelto): sumarlo todo publicaba un descuadre que no existía.
      const desglosado = desgloseNeto(denominaciones, mov.morralla);
      return {
        ...mov,
        denominaciones,
        // El cuadre viaja con el detalle: la pantalla no lo recalcula por su cuenta.
        arqueo: denominaciones.length
          ? { desglosado, diferencia: Number((desglosado - Number(mov.monto)).toFixed(2)) }
          : null,
      };
    });
  }
}

/**
 * `[CGA-A.51]` `monto` = lo que le QUEDA al movimiento; `total` = lo que salió de la máquina. Sin
 * enlaces son iguales y el candidato es idéntico al de antes.
 */
function montoDisponible(m: { total: unknown; disponible?: unknown }): { monto: number; total: number } {
  const total = Math.abs(Number(m.total) || 0);
  const disp = m.disponible == null ? total : Number(m.disponible);
  return { monto: Math.round(disp * 100) / 100, total };
}

/**
 * `[CGA-A.51]` Los billetes del movimiento sólo si nadie tomó todavía una parte: de un retiro
 * usado a medias no se sabe qué billetes quedan, y copiar los del retiro entero afirmaría un conteo
 * que no existe (ADR-101: de 30 enlaces, 24 tenían billetes «idénticos» por esta copia).
 */
function billetesSiEntero(
  m: { total: unknown; disponible?: unknown },
  billetes: Array<{ denominacion: number; piezas: number }> | undefined,
): Array<{ denominacion: number; piezas: number }> {
  const { monto, total } = montoDisponible(m);
  return Math.abs(total - monto) <= 0.005 ? (billetes ?? []) : [];
}
