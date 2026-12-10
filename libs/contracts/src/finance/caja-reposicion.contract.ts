/**
 * `[CGA-A.61]` Reposición por sucursal: la forma del boundary REST.
 *
 * Edgar, 2026-10-28: *«con este reporte podemos automatizar todos los egresos y vincular un egreso
 * general con los egresos pequeños… sólo si tiene diferencia, que se agregue de la caja o salga de
 * la caja»*, y después *«hagámoslo, pero desde una sola interfaz para tener más practicidad»*.
 *
 * Cada sucursal paga sus gastos con su venta (`X-D-26` contra su `0011`) y Caja General se los
 * repone con un retiro de CAOS. Esto dice, por sucursal y día de pago, qué documentos de Kepler hay,
 * cuáles ya son egresos del libro, de qué retiro salió cada peso y qué falta — y PROPONE los
 * vínculos que faltan para que se confirmen de un clic en la misma pantalla.
 *
 * Sólo tipos (ADR-052): producer (`CashLedgerController`, `CaosController`) y consumer
 * (`/finanzas/caja-general`) importan lo mismo.
 */

/** La nómina va en su propio retiro («nom …»); el resto son gastos («gnf …»). */
export type ClaseReposicion = 'nomina' | 'gasto';

/**
 * De dónde salió el dinero de UN documento de Kepler:
 *  · `por_capturar` — todavía está en la cola, no es egreso del libro.
 *  · `sin_vincular` — es egreso, no dice «del cajón», y le falta por explicar al menos un billete.
 *  · `caos` — lo explica un retiro (lo que le falte es menos de un billete: sale del cajón).
 *  · `cajon` — el egreso dice que salió del cajón, o lo que le falta es menos de un billete.
 */
export type EstadoDocReposicion = 'por_capturar' | 'sin_vincular' | 'caos' | 'cajon';

/**
 * `[CGA-A.62]` ¿El gasto se aprobó en `/finanzas/aprobacion-gastos` ANTES de pagarse?
 *  · `aprobado_antes` — la firma (o su cota) es anterior al pago.
 *  · `aprobado_despues` — la firma, con hora exacta, es posterior al pago.
 *  · `vale_despues` — el vale se levantó después del pago.
 *  · `solicitud_despues` — la solicitud de Kepler se capturó después del pago.
 *  · `aprobado_sin_hora` — aprobado, pero antes del 28-oct la hora de la firma no se guardaba.
 *  · `cerrado_por_kepler` — lo cerró Kepler al pagarse; no consta firma.
 *  · `sin_firma` — el vale espera firma. ⛔ No se repone ni se propone.
 *  · `rechazado` — el vale se rechazó. ⛔ No se repone ni se propone.
 *  · `sin_vale` — hay solicitud en Kepler, pero nunca pasó por Aprobación de gastos.
 *  · `sin_solicitud` — no hay solicitud que case: no pasó por el circuito de aprobación.
 */
export type EstadoAprobacionPago =
  | 'aprobado_antes' | 'aprobado_despues' | 'vale_despues' | 'solicitud_despues' | 'aprobado_sin_hora'
  | 'cerrado_por_kepler' | 'sin_firma' | 'rechazado' | 'sin_vale' | 'sin_solicitud';

export interface AprobacionPago {
  estado: EstadoAprobacionPago;
  /** La frase para la persona, con fechas. */
  texto: string;
  solicitud_folio: string | null;
  vale_id: string | null;
  vale_status: string | null;
  /** La hora de la firma, exacta (`firma_exacta`) o su cota superior. */
  firmado_at: string | null;
  firma_exacta: boolean;
  /** ⛔ No se repone ni se propone: espera firma o se rechazó. */
  bloquea: boolean;
  /** ⚠️ Se pagó antes de que se aprobara (o de que existiera la solicitud o el vale). */
  alerta: boolean;
}

/** Un vínculo vivo de un egreso con un retiro de CAOS. */
export interface ReposicionVinculo {
  link_id: string;
  device: string;
  external_id: number;
  ref: string | null;
  monto: number;
}

export interface ReposicionDoc {
  /** `sucursal|doc_tipo|folio|clave_banco`: la misma llave que la cola y el libro. */
  origen_ref: string;
  sucursal: string;
  doc_tipo: string;
  folio: string;
  fecha_valor: string | null;
  fecha_captura: string | null;
  beneficiario: string | null;
  monto: number;
  clase: ClaseReposicion;
  /** `false`: el libro tiene el egreso y Kepler ya no tiene el documento (se canceló allá). */
  en_kepler: boolean;
  ledger_id: string | null;
  /** Folio de Caja General (`CG-2026-00512`). */
  cg_folio: string | null;
  origen_efectivo: string | null;
  enlazado: number;
  /** `monto - enlazado` de un egreso que no dice «del cajón»; 0 en los demás. */
  falta: number;
  estado: EstadoDocReposicion;
  vinculos: ReposicionVinculo[];
  /** `[CGA-A.62]` La aprobación del gasto contra la hora del pago. `null` = no se pudo medir. */
  aprobacion: AprobacionPago | null;
}

/** Por qué un retiro es candidato de una sucursal. */
export type AfinidadRetiro = 'nombra_la_sucursal' | 'ya_paga_la_sucursal';

/** Un retiro de CAOS con dinero libre, leído para la reposición. */
export interface ReposicionRetiro {
  device: string;
  external_id: number;
  occurred_at: string;
  /** Día de negocio (México) del retiro. */
  dia: string;
  ref: string | null;
  total: number;
  libre: number;
  /** Sucursales que nombra la referencia que se tecleó en CAOS (`nom canindo` → `['06']`). */
  sucursales_ref: string[];
  /** Clase que nombra la referencia (`nom` / `gnf`), o `null` si no nombra o nombra las dos. */
  clase_ref: ClaseReposicion | null;
  /** Sucursales cuyos egresos ya explica este retiro. */
  sucursales_vinculadas: string[];
}

/** Un vínculo que el motor propone: un egreso, un retiro, un monto. */
export interface ReposicionAsignacion {
  ledger_id: string;
  cg_folio: string;
  origen_ref: string;
  device: string;
  external_id: number;
  ref: string | null;
  monto: number;
}

/** Lo que el motor propone para los egresos sin vincular de UN grupo. Lo confirma una persona. */
export interface ReposicionPropuesta {
  asignaciones: ReposicionAsignacion[];
  monto: number;
  /** Lo que ni así queda explicado: sale del cajón. */
  queda: number;
  /** Las señales, en llano, para confirmar con criterio y no a ciegas. */
  razon: string;
}

export type EstadoGrupoReposicion = 'por_capturar' | 'sin_vincular' | 'explicada';

/** Una sucursal en un día de pago (`c9` de Kepler). */
export interface ReposicionGrupo {
  clave: string;
  fecha: string;
  sucursal: string;
  docs: ReposicionDoc[];
  total: number;
  por_capturar: number;
  n_por_capturar: number;
  /** Lo que explican los retiros vinculados. */
  caos: number;
  /** Lo que salió del cajón: egresos «del cajón» y lo que a cada egreso le falta de menos de un billete. */
  cajon: number;
  /** Lo que falta por explicar de los egresos sin vincular. */
  sin_vincular: number;
  n_sin_vincular: number;
  /** `[CGA-A.62]` Documentos cuyo vale espera firma o se rechazó: no se reponen ni se proponen. */
  n_sin_aprobar: number;
  /** `[CGA-A.62]` Documentos que se pagaron antes de aprobarse. */
  n_pagado_antes_de_aprobar: number;
  estado: EstadoGrupoReposicion;
  propuesta: ReposicionPropuesta | null;
  /** El retiro que el motor sugiere para «Reponer» lo que está por capturar. `null` = ninguno claro. */
  retiro_sugerido: { device: string; external_id: number; ref: string | null; libre: number; razon: string } | null;
  /**
   * `[CGA-A.65]` La sucursal se repone por HOJA DE ZONA (Morelia: Abastos y Madero en una hoja, con UN
   * retiro). El motor no le propone ni le sugiere retiro: lo elige una persona.
   */
  por_hoja: boolean;
}

/**
 * ⭐ `[LE.6.25]` El centro de costo «COMPRA PROVEEDOR …» del catálogo de CEDIS (`kdxv` de la `00`) → la
 * sucursal a la que se carga. Es la ÚNICA marca de Kepler que dice que oficinas pagó algo a cuenta de una
 * sucursal (medido el 2026-11-09: los gastos de oficinas sólo traen categoría —gastos generales, nómina—,
 * nunca sucursal). ⛔ El catálogo es por sucursal y los códigos chocan entre sucursales: este mapa vale
 * SÓLO para documentos de la `00`. `C-001` («COMPRA PROVEEDOR CEDIS») es la propia `00`: no es «a cuenta
 * de otra». Un `C-` que no esté aquí sale con su nombre de Kepler y sin sucursal, nunca adivinada.
 */
export const SUCURSAL_DE_CENTRO_COMPRA_OFICINAS: Readonly<Record<string, string>> = Object.freeze({
  'C-002': '01', 'C-003': '03', 'C-004': '02', 'C-005': '04',
  'C-010': '08', 'C-011': '07', 'C-020': '06', 'C-021': '05',
});

/**
 * `[LE.E4]` A quién se carga un pago de oficinas. ⛔ Los tres son distintos y **no se mezclan**:
 * `desconocido` NO es `oficinas` — es un centro `C-` que el mapa no conoce, y decirle «gasto propio»
 * sería afirmar lo que no se sabe.
 */
export type DestinoPagoOficinas = 'sucursal' | 'oficinas' | 'desconocido';

/**
 * `[LE.E4]` Un pago en efectivo de oficinas (caja `0011` de la `00`). ⛔ **A oficinas no se le repone**
 * —Caja General paga directo lo suyo—, y eso es por qué **no está en la lista por sucursal**; pero «no se
 * le repone» no es «no se ve». Nació en `[LE.6.25]` mirando sólo lo que se carga a una sucursal (medido
 * el 2026-12-07: **9 de 509 pagos, $403,646.93 de $9,225,255.01** desde el 1-oct), y desde `[LE.E4]` trae
 * **todo** lo que la `00` paga en efectivo.
 */
export interface PagoDeOficinas {
  /** `00|X-D-26|folio|0011`: la misma llave que la cola de Captura. */
  origen_ref: string;
  folio: string;
  fecha_valor: string;
  beneficiario: string | null;
  importe: number;
  /** El tipo de documento de Kepler (`X-D-26`, `X-D-60`): dos tipos sacan efectivo de oficinas. */
  doc_tipo: string;
  /** El centro de costo de Kepler (`C-010`) y su nombre en el catálogo de la `00`. `null` = sin centro. */
  centro: string | null;
  centro_nombre: string | null;
  /** A quién se carga. `'desconocido'` se ve con su centro, nunca se reparte a ojo. */
  destino: DestinoPagoOficinas;
  /** La sucursal a la que se carga; `null` salvo cuando `destino === 'sucursal'`. */
  sucursal: string | null;
  referencia: string | null;
}

export interface ReposicionSucursales {
  desde: string;
  hasta: string;
  grupos: ReposicionGrupo[];
  /**
   * `[LE.E4]` Lo que oficinas pagó en efectivo en la ventana: NO es reposición (no se le deposita a nadie)
   * y se ve aparte. ⛔ Incluye **su gasto propio**, que es el grueso: hasta `[LE.E4]` sólo se veía lo que se
   * carga a una sucursal, y eso dejaba el **95.6 % del efectivo de oficinas sin pantalla**.
   * Opcional: una API anterior no lo manda.
   */
  pagado_por_oficinas?: PagoDeOficinas[];
  /** Los retiros con dinero libre que el motor consideró. */
  retiros: ReposicionRetiro[];
  /** Edad del dato de Kepler (latido del carril que escribe `kdm1`) y de CAOS. `null` = sin medir. */
  datos_al: string | null;
  caos_al: string | null;
  /** El universo: qué sucursales se miraron y cuáles no tuvieron un solo documento en la ventana. */
  universo: {
    sucursales: string[]; sin_documentos: string[]; excluidas: string[];
    /**
     * `[CGA-A.65]` Lo que NO está en esta lista porque espera su hoja de zona (sin pagar todavía): se
     * repone con la hoja, de un solo retiro. Se cuenta para que la lista no esconda nada.
     */
    en_hoja?: Array<{ zona: string; n: number; total: number }>;
    /**
     * `[CGA-A.65]` Pagos de una zona con hoja, de ANTES de su arranque, que nunca entraron al libro
     * (Morelia antes del 12/10: Caja General no la capturaba). No son trabajo de esta lista —capturarlos
     * hoy metería egresos viejos en el corte de hoy— y tampoco se esconden: se declaran con su número.
     */
    antes_de_hoja?: Array<{ zona: string; n: number; total: number; desde: string }>;
  };
}

/** `[CGA-A.61]` Varios vínculos de una vez (sólo superadmin): todo o nada. */
export interface VincularLoteInput {
  asignaciones: Array<{ ledger_id: string; device: string; external_id: number; monto: number }>;
  motivo?: string;
}

export interface VincularLoteResultado {
  ok: true;
  vinculos: number;
  monto: number;
}

/** `[CGA-A.61]` Pasar un vínculo a otro retiro (sólo superadmin): baja con motivo + alta, juntas. */
export interface MoverVinculoInput {
  device: string;
  external_id: number;
  motivo: string;
}

export interface MoverVinculoResultado {
  ok: true;
  link_baja: string;
  link_alta: string | null;
  /** Lo que tomó el retiro destino. */
  monto: number;
  /** Lo que el destino no alcanzó a tomar: queda por explicar (o sale del cajón). */
  queda: number;
}
