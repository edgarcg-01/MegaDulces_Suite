/**
 * `[PQ.3.9]` Compras › Proveedores › **Revisión** — a qué proveedor le debemos la revisión de negocio del periodo, y la
 * ficha con la que se llega a ella.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §10.21 (DC10, DC47, DC49).
 *
 * La revisión de negocio ES una reunión de Citas (`kind = 'business_review'`, `supplier-meetings.contract.ts`): esta
 * pestaña no guarda reuniones, sólo la PERIODICIDAD por proveedor donde se sale de la regla
 * (`commercial.supplier_review_cadence`). Sin periodicidad fijada, manda el peso: el 80 % de la compra de 12 meses es
 * trimestral (DC10) y el resto, a pedido.
 *
 * Las listas de aquí son EXACTAMENTE las que aceptan los CHECK de la base: lo vigila
 * `database/tests/test-newdb-pq3-9-revision.js` contra Postgres real.
 */

/** Cada cuánto se le hace la revisión de negocio a un proveedor. Periodos de CALENDARIO (DC47). */
export type PeriodoRevision = 'quarter' | 'semester' | 'year' | 'on_request';
export const PERIODOS_REVISION: readonly PeriodoRevision[] = ['quarter', 'semester', 'year', 'on_request'];

export const ETIQUETA_PERIODO_REVISION: Readonly<Record<PeriodoRevision, string>> = {
  quarter: 'Trimestral',
  semester: 'Semestral',
  year: 'Anual',
  on_request: 'A pedido',
};

/** Sin periodicidad fijada, la tienen los proveedores que juntan este % de la compra de 12 meses (DC10). */
export const UMBRAL_COMPRA_REVISION_PCT = 80;
/** …y ésta es la que les toca (DC10). El resto, `on_request`. */
export const PERIODO_POR_PESO: PeriodoRevision = 'quarter';

/**
 * Cómo va el proveedor en su periodo en curso (DC47), según sus reuniones `business_review` de Citas:
 *  - `por_programar`: ninguna dentro del periodo (le falta su revisión);
 *  - `sin_minuta`: una ya pasó y nadie escribió su minuta (en Citas: «pasó sin minuta») — ni hecha ni por programar;
 *  - `agendada`: una por venir (o por confirmar, o en curso);
 *  - `hecha`: una realizada, con minuta.
 * Una cancelada no cuenta.
 */
export type SituacionRevision = 'por_programar' | 'sin_minuta' | 'agendada' | 'hecha';
export const SITUACIONES_REVISION: readonly SituacionRevision[] = ['por_programar', 'sin_minuta', 'agendada', 'hecha'];

export const ETIQUETA_SITUACION_REVISION: Readonly<Record<SituacionRevision, string>> = {
  por_programar: 'Por programar',
  sin_minuta: 'Pasó sin minuta',
  agendada: 'Agendada',
  hecha: 'Hecha',
};

/** De dónde sale la periodicidad que manda: la fijó la gerencia, o la regla del peso (DC10). */
export type OrigenPeriodicidad = 'fijada' | 'peso' | 'no_medido';

/** Topes de la base (CHECK). */
export const MAX_NOTA_PERIODICIDAD = 300;
export const MAX_CLAVE_PROVEEDOR_REVISION = 20;

// ── La API (C2): `compras/proveedores/revision` ──────────────────────────────────────────────────────────────────

/** Los periodos que tienen fecha (a pedido no tiene). */
export type PeriodoConFecha = Exclude<PeriodoRevision, 'on_request'>;

/** El periodo de calendario en curso (DC47). */
export interface PeriodoEnCurso {
  readonly periodo: PeriodoConFecha;
  readonly desde: string;
  readonly hasta: string;
  /** «oct–dic 2026», «jul–dic 2026», «2026». */
  readonly etiqueta: string;
  /** Días que quedan después de hoy. */
  readonly dias_restantes: number;
}

/** Una reunión de Citas, en corto. `situacion` es la de Citas (`SituacionReunion`). */
export interface ReunionDeRevisionBreve {
  readonly id: string;
  readonly starts_at: string;
  readonly situacion: 'por_confirmar' | 'agendada' | 'en_curso' | 'sin_minuta' | 'realizada' | 'cancelada';
}

/** Un proveedor en la lista de Revisión. */
export interface FilaRevision {
  readonly supplier_code: string;
  readonly supplier_name: string | null;
  /** % de la compra de 12 meses (OC vivas, con impuestos); `null` = no se midió. */
  readonly compra_pct: number | null;
  /** La periodicidad que manda; `null` = sin fijada y sin la compra medida (no se sabe). */
  readonly periodo: PeriodoRevision | null;
  readonly origen: OrigenPeriodicidad;
  /** La nota de la gerencia, si la fijó con una. */
  readonly nota: string | null;
  /** Cómo va en SU periodo en curso; `null` = a pedido o no se sabe su periodicidad. */
  readonly situacion: SituacionRevision | null;
  /** La revisión que decide la situación (hecha, sin minuta o agendada del periodo). */
  readonly reunion: ReunionDeRevisionBreve | null;
  /** Inicio de la última revisión HECHA, de cualquier periodo; `null` = nunca. */
  readonly ultima_hecha: string | null;
  /** La revisión agendada más próxima (cualquier periodo). */
  readonly proxima: ReunionDeRevisionBreve | null;
  /** Acuerdos abiertos con el proveedor (de cualquier reunión). */
  readonly acuerdos_abiertos: number;
}

export interface ListaRevision {
  readonly hoy: string;
  readonly periodos: Readonly<Record<PeriodoConFecha, PeriodoEnCurso>>;
  /** El peso en la compra: si no se pudo medir, la regla del 80 % no se aplica y se dice (sólo valen las fijadas). */
  readonly peso: { readonly measured: boolean; readonly note: string | null; readonly umbral_pct: number };
  /** Cuántos hay en cada situación (los que tienen periodo), cuántos a pedido y cuántos sin saberse. */
  readonly conteos: Readonly<Record<SituacionRevision, number>> & { readonly a_pedido: number; readonly no_medido: number };
  /** Todos los proveedores del universo del Calendario más los de periodicidad fijada, en el orden de la lista. */
  readonly proveedores: readonly FilaRevision[];
}

/** Un bloque de la ficha que no se pudo (o no se puede) medir: se dice por qué, nunca se pinta en cero. */
export interface BloqueNoMedido {
  readonly measured: false;
  readonly note: string;
}

export interface CompraDeLaFicha {
  readonly measured: true;
  /** Importe de las OC de Kepler (`kdm1.c16`): con IVA e IEPS. */
  readonly base: 'con_impuestos';
  readonly monto_12m: number;
  readonly ocs_12m: number;
  /** Mes a mes (AAAA-MM), con cuántas sucursales le compraron ese mes. */
  readonly por_mes: readonly { readonly mes: string; readonly monto: number; readonly ocs: number; readonly sucursales: number }[];
  /**
   * Desde qué mes trae la copia de Kepler las OC de cada sucursal SIN huecos (de toda la compra, no de este proveedor):
   * las sucursales entraron escalonadas, y un mes flojo puede ser una sucursal que aún no estaba.
   */
  readonly historia: readonly { readonly sucursal: string; readonly desde: string }[];
  readonly note: string;
}

export interface CarteraDeLaFicha {
  readonly measured: true;
  readonly base: 'con_impuestos';
  /** `false` = la clave no es acreedor en Kepler (no hay nada que deberle). */
  readonly es_acreedor: boolean;
  readonly pendiente: number;
  readonly vencido: number;
  readonly pagos_sin_aplicar: number;
  readonly saldo: number;
  /** `null` = el Calendario de Pagos no se pudo leer. */
  readonly programado: number | null;
  readonly documentos_pendientes: number;
  readonly al: string;
}

export interface SurtidoDeLaFicha {
  readonly measured: true;
  /** Importes de los renglones (`kdm2`): sin impuestos. */
  readonly base: 'sin_impuestos';
  /** Lo surtido contra lo pedido, ponderado por dinero; `null` = sin renglones. */
  readonly fill_rate_pct: number | null;
  readonly pct_completos: number | null;
  readonly ordenes: number;
  readonly renglones: number;
  /** Menos de 25 renglones: el % dice poco. */
  readonly muestra_chica: boolean;
  /** Cuándo se calculó (la matvista no se refresca sola: la fecha va siempre a la vista). */
  readonly calculado_al: string;
  readonly note: string;
}

export interface CondicionDeLaFicha {
  readonly measured: true;
  readonly plazo_dias: number | null;
  /** Desde cuándo corre el plazo: `factura` o `recepcion`. */
  readonly base_plazo: string | null;
  /** Como en Parámetros › plazos (RE.30). `sin_ficha` = la clave no tiene ficha viva en el catálogo. */
  readonly estado: 'sin_plazo' | 'sin_confirmar' | 'confirmado' | 'interno' | 'sin_ficha';
}

export interface FichaRevision {
  readonly hoy: string;
  readonly proveedor: FilaRevision;
  readonly compra: CompraDeLaFicha | BloqueNoMedido;
  /** Siempre declarada: la historia de OC no alcanza para comparar contra el año anterior. */
  readonly tendencia: BloqueNoMedido;
  /** Sus últimas reuniones de Citas, de cualquier tipo (lo más nuevo arriba). */
  readonly reuniones: readonly (ReunionDeRevisionBreve & { readonly kind: 'executive' | 'business_review' | 'work_plan' })[];
  readonly acuerdos: { readonly abiertos: number; readonly vencidos: number };
  /** Reglas vivas del Calendario de compras (revisión de PEDIDO). */
  readonly calendario: { readonly measured: true; readonly reglas_vivas: number } | BloqueNoMedido;
  readonly condicion: CondicionDeLaFicha | BloqueNoMedido;
  readonly cartera: CarteraDeLaFicha | BloqueNoMedido;
  readonly surtido: SurtidoDeLaFicha | BloqueNoMedido;
  /** Acuerdos de Mercadotecnia (MKTN001) ligados a la ficha del proveedor, y cuántos hay en toda la Suite. */
  readonly mercadotecnia: { readonly measured: true; readonly acuerdos: number; readonly en_la_suite: number } | BloqueNoMedido;
  /** Siempre declarado hasta PQ.3.27. */
  readonly tiempo_entrega: BloqueNoMedido;
}

/** Fijar (o quitar, con `period: null`) la periodicidad de un proveedor. */
export interface FijarPeriodicidadDto {
  readonly period: PeriodoRevision | null;
  readonly note?: string | null;
}

export interface PeriodicidadGuardada {
  readonly supplier_code: string;
  /** La que quedó fijada; `null` = se quitó y vuelve a mandar el peso. */
  readonly fijada: PeriodoRevision | null;
  readonly nota: string | null;
}

// ── La ficha, lado VENTA (`[PQ.3.30]`, anexo C §10.22; DC48, DC50, DC51, DC52) ─────────────────────────────────────
//
// `GET compras/proveedores/revision/:codigo/venta`, APARTE de la ficha: tarda 1–4 s y el lado proveedor no la espera.
// La venta de un producto cuenta para el proveedor de su LÍNEA en el catálogo (DC48). Sale de la vista del margen
// (`analytics.v_margin_standard_daily`): venta neta SIN impuestos y su costo. Sin el `U-D-12` (DC51): ahí Kepler mezcla la
// re-factura de las rutas vecinales con venta real y sólo se separan renglón por renglón; lo que quedó fuera se dice.

/**
 * El periodo de la venta (DC52): el trimestre de calendario que cerró cuando Kepler ya lo cubría entero en todas las
 * sucursales (`cerrado`); si no, el trimestre en curso a la fecha (`en_curso`).
 */
export type TipoVentanaVenta = 'cerrado' | 'en_curso';

export interface VentanaDeVenta {
  readonly tipo: TipoVentanaVenta;
  readonly desde: string;
  readonly hasta: string;
  /** «jul–sep 2026» · «oct–dic 2026, a la fecha». */
  readonly etiqueta: string;
  /** Desde qué día vende en Kepler la última sucursal en cambiarse; `null` = todas desde siempre. */
  readonly kepler_desde: string | null;
  /** Por qué no es el trimestre cerrado (sólo `en_curso`). */
  readonly motivo: string | null;
}

/** La venta de la línea en UNA categoría de Kepler: el par tipo › grupo (no son jerarquía, DC50). */
export interface CategoriaDeVenta {
  /** `null` = el producto no tiene tipo en Kepler. */
  readonly tipo: string | null;
  readonly grupo: string | null;
  readonly venta: number;
  readonly margen_pct: number | null;
  /** Su parte de la venta de la categoría en Mega Dulces (DC50); `null` = sin categoría en Kepler. */
  readonly share_pct: number | null;
  /** La venta de TODA la categoría (de cualquier proveedor); `null` = sin categoría. */
  readonly venta_categoria: number | null;
}

/** Dónde se vende lo del proveedor: cada sucursal, y las rutas de reparto juntas en un renglón. */
export interface PisoDeVenta {
  /** Código del almacén; las rutas juntas llevan `RUTAS`. */
  readonly codigo: string;
  readonly nombre: string;
  /** Cuántas rutas junta el renglón `RUTAS`; `null` en una sucursal. */
  readonly rutas: number | null;
  readonly venta: number;
  /** Su parte de la venta del proveedor. */
  readonly pct: number | null;
}

/** El código del renglón que junta las rutas de reparto. */
export const PISO_RUTAS = 'RUTAS';

export interface VentaDeLaRevision {
  readonly measured: true;
  /** Venta neta del renglón de Kepler: IVA e IEPS fuera. */
  readonly base: 'sin_impuestos';
  readonly ventana: VentanaDeVenta;
  /** Último día con venta del proveedor dentro de la ventana; `null` = no vendió. */
  readonly al: string | null;
  readonly venta: number;
  /** Venta con costo menos su costo; `null` = nada de su venta trae costo. */
  readonly margen: number | null;
  readonly margen_pct: number | null;
  /** % de la venta que trae costo (lo que no, no entra al margen). */
  readonly costeada_pct: number | null;
  /** La venta del `U-D-12` que se dejó fuera (DC51), sin impuestos. */
  readonly fuera_ud12: number;
  /** De mayor a menor venta. */
  readonly categorias: readonly CategoriaDeVenta[];
  /** De mayor a menor venta. */
  readonly pisos: readonly PisoDeVenta[];
  readonly note: string;
}

export interface FichaDeVenta {
  readonly supplier_code: string;
  readonly venta: VentaDeLaRevision | BloqueNoMedido;
  /** Declarado hasta PQ.3.31 (DC51): el canal sin la re-factura vecinal sólo sale renglón por renglón. */
  readonly canales: BloqueNoMedido;
  /** Declarado hasta PQ.3.31 (DC51): el cliente sólo está en la venta renglón por renglón. */
  readonly clientes: BloqueNoMedido;
}
