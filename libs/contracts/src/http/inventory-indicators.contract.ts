/**
 * `[ICR.Z.A3]` **Indicadores del inventario** — `GET commercial/inventory/counts/:id/indicators`.
 *
 * Una sola fuente (ADR-056): las consultas viven en
 * `libs/commercial/src/lib/commercial-inventory/indicadores/` y las usan el endpoint, la pantalla
 * y los scripts de `database/scripts/icr/` (medir-cuadrilla, analisis-cuadre-a-cero).
 *
 * ⛔ Cada indicador declara su **universo** (qué entró y qué quedó fuera). Lo que no se pudo medir
 * sale `medido: false` con su motivo —y, si hay, la parte que sí se midió en `parcial`—; nunca
 * como cero ni como verde.
 *
 * ⛔ Todo monto es **a costo, sin IVA**: el costo es el resolvedor `[KE.3]` del cierre
 * (`inventory_count_items.unit_cost`, si no `analytics.v_erp_unit_cost.costo_unitario`), que es el
 * costo de Kepler en su base sin impuestos.
 */

export type IndicadorICR<T> =
  | { readonly medido: true; readonly valor: T; readonly universo: string }
  | { readonly medido: false; readonly motivo: string; readonly universo: string; readonly parcial: T | null };

/** Renglones dentro de la tolerancia del folio / renglones contados y comparables. */
export interface ExactitudDelFolio {
  /** % dentro de la tolerancia del folio (`recount_threshold_pct`). */
  readonly pct: number;
  readonly dentro: number;
  readonly contados: number;
  readonly tolerancia_pct: number;
  /** % SIN diferencia (tolerancia 0): la definición de la línea base de Kepler. */
  readonly exacta_pct: number;
  readonly exactos: number;
}

/** La exactitud del último inventario de esa sucursal en Kepler (acta N-A-45, la [A1] del análisis). */
export interface LineaBaseExactitud {
  readonly pct: number;
  readonly fecha: string;
  readonly contados: number;
  readonly sucursal: string;
}

export interface CoberturaDeUbicaciones {
  readonly pct: number;
  readonly cerradas: number;
  readonly total: number;
  readonly tomadas: number;
  readonly libres: number;
  readonly nunca_entregadas: number;
  /** `[ICR.Z1.3]` Niveles declarados vacíos al cerrar un anaquel (todas las vueltas). Ausente = sin el modelo de niveles. */
  readonly niveles_declarados_vacios?: number;
}

export interface PasanACero {
  /** Renglones con teórico > 0 que siguen sin contar o contados en 0. */
  readonly renglones: number;
  /** Su valor a costo, sin IVA (teórico × costo). */
  readonly valor_sin_iva: number;
  readonly sin_costo: number;
}

export interface DiferenciaSinIva {
  /** Σ (contado − teórico) × costo. Negativo = falta. */
  readonly neta_sin_iva: number;
  /** Σ |contado − teórico| × costo. */
  readonly bruta_sin_iva: number;
  /** Σ teórico × costo de los renglones con teórico > 0. */
  readonly inventario_teorico_sin_iva: number;
  readonly bruta_pct_del_inventario: number | null;
  readonly renglones_con_diferencia: number;
  readonly renglones_sin_costo: number;
  /**
   * `[ICR.Z.A3]` (integración, 2-dic) De dónde salen neta y bruta:
   *  · `ajuste_del_cierre` — total ya reconciliado: el ajuste que va a Kepler (`adjustment_qty`, la
   *    ÚNICA fuente, decisión 16); lo que «se resuelve capturando el documento» va APARTE.
   *  · `estimado` — antes de cerrar (o folio sin cuadre a cero): contado − foto, todavía sin causas.
   * Ausente = un despliegue anterior (se lee como `estimado`).
   */
  readonly base?: 'ajuste_del_cierre' | 'estimado';
  /** Sólo con `ajuste_del_cierre`: lo que NO ajusta (capturar documento, recuento), a costo sin IVA, con su signo. */
  readonly aparte_sin_iva?: number;
  readonly renglones_aparte?: number;
}

export interface CambioEntreVueltas {
  readonly pct: number;
  readonly cambiaron: number;
  readonly con_dos_vueltas: number;
}

export interface RitmoDeLaCuadrilla {
  /** Capturas por hora ACTIVA de cada persona (huecos > 10 min no cuentan). */
  readonly mediana: number;
  readonly p25: number;
  readonly p75: number;
  readonly personas: number;
  /** Minutos activos / minutos entre la primera y la última captura de cada persona. */
  readonly utilizacion_pct: number | null;
  readonly capturas: number;
  /** Capturas que subieron en ráfaga (3+ de una persona en el mismo segundo): cola sin red. */
  readonly capturas_en_rafaga: number;
}

export interface TiempoPorUbicacion {
  readonly mediana_min: number;
  readonly p90_min: number;
  readonly ubicaciones: number;
}

export interface IntervencionesDelSupervisor {
  /** Ubicaciones que el supervisor liberó (se la quitó a quien la tenía). */
  readonly liberaciones: number;
  /** Renglones cuya cantidad final fijó una persona, con motivo. */
  readonly cantidades_fijadas_a_mano: number;
}

export interface CuadrillaRecomendada {
  readonly horas: number;
  /** Personas para terminar UNA vuelta en `horas`, por el ritmo medido. */
  readonly personas: number;
  /** Horas-persona presentes que pide la vuelta (activas / utilización). */
  readonly horas_persona: number;
  /** Segundo testigo: ubicaciones del mapa × minutos por ubicación, una persona por ubicación. */
  readonly personas_por_ubicaciones: number | null;
}

// ── El reporte final (formato del PM, 2026-12-02): encabezado, cascada, controles ───────────

export interface EncabezadoDelReporte {
  readonly almacen: string | null;
  readonly sucursal: string | null;
  /** Hora de corte (ISO). `corte_origen = 'apertura'` = el folio no tiene `cut_at` y se usa su apertura, declarado. */
  readonly corte_en: string | null;
  readonly corte_origen: 'corte' | 'apertura' | 'sin_dato';
  /** Cierre del folio (reconciliado o cerrado), ISO. `null` = sigue abierto. */
  readonly cerrado_en: string | null;
}

export interface PasoDeLaCascada {
  readonly tipo: 'faltante' | 'sobrante';
  readonly causa_code: string | null;
  /** Rótulo de la causa; `null` = el renglón no tiene causa asignada. */
  readonly causa: string | null;
  readonly renglones: number;
  /** Con signo: negativo = faltante. A costo, sin IVA. */
  readonly valor_sin_iva: number;
}

export interface CascadaDelLibroAlConteo {
  readonly libro_sin_iva: number;
  readonly contado_sin_iva: number;
  readonly pasos: readonly PasoDeLaCascada[];
}

export interface DiferenciaGrande {
  readonly sku: string | null;
  readonly nombre: string | null;
  readonly causa: string | null;
  readonly diferencia: number;
  readonly valor_sin_iva: number;
}

export interface ResumenDelConteo {
  readonly personas: number;
  /** De la primera a la última captura. */
  readonly horas: number | null;
  readonly capturas: number;
}

export interface ControlesDelInventario {
  readonly con_causa: IndicadorICR<{ readonly pct: number; readonly con_causa: number; readonly con_diferencia: number }>;
  readonly muestras: IndicadorICR<{ readonly revisadas: number; readonly fallas: number; readonly zonas: number }>;
  readonly actas_firmadas: IndicadorICR<{ readonly firmas: number; readonly ultima_en: string | null }>;
  /** Quien reconcilió no contó ni capturó en el folio. */
  readonly segregacion: IndicadorICR<{ readonly reconcilio_quien_conto: boolean }>;
}

/**
 * «Qué se hace» con una diferencia, por la ACCIÓN de su causa en el catálogo (`CAUSAS_DE_DIFERENCIA`,
 * `[ICR.Z1.8]`; decisión del PM, 2026-12-02):
 *  - merma desconocida / no encontrado tras recuento → salida N-D-30 + investigación;
 *  - negativo de Kepler → entrada N-A-30 para llevarlo a lo contado;
 *  - traspaso, recepción, devolución o documento del lado equivocado del corte → NO se ajusta: se
 *    captura el documento en Kepler con fecha previa al corte (ajustar lo contaría dos veces);
 *  - unidad o costo equivocado → ajuste + corregir el factor en el catálogo;
 *  - dentro de la tolerancia del folio → ajuste sin investigación.
 */
export type CodigoQueSeHace =
  | 'salida_e_investigacion'
  | 'ajuste_merma_conocida'
  | 'entrada_negativo'
  | 'capturar_documento'
  | 'sin_ajuste_recuento'
  | 'ajuste_y_factor'
  | 'ajuste_sin_investigacion'
  | 'ajuste'
  | 'asignar_causa'
  | 'sin_causa';

export interface QueSeHace {
  readonly codigo: CodigoQueSeHace;
  readonly texto: string;
  /** El documento de ajuste que genera (`null` = no se ajusta, o todavía no se sabe). */
  readonly documento: 'N-A-30' | 'N-D-30' | null;
  readonly investigar: boolean;
}

export interface DiferenciaDeProducto {
  readonly item_id: string;
  readonly sku: string | null;
  readonly nombre: string | null;
  readonly unidad: string | null;
  readonly causa_code: string | null;
  readonly causa: string | null;
  /** Teórico al corte (`expected_qty`). */
  readonly libro: number;
  /** `null` = sin contar (con cuadre a cero, pasa a cero). */
  readonly contado: number | null;
  readonly diferencia: number;
  readonly costo_unitario_sin_iva: number | null;
  /** `null` = sin costo: su cantidad se ajusta, pero no entra a los pesos. */
  readonly valor_sin_iva: number | null;
  readonly que_se_hace: QueSeHace;
}

export interface DiferenciasPorProducto {
  /** De dónde salen los rótulos de causa: la tabla del catálogo, o su espejo en código si la tabla aún no existe. */
  readonly catalogo_de_causas: 'tabla' | 'codigo';
  readonly renglones: readonly DiferenciaDeProducto[];
}

/**
 * ⛔ Los documentos para Kepler (lotes N-A-30/N-D-30, neto y bruto del ajuste, acuse y lo que se resuelve
 * capturando) NO están aquí: los da `GET counts/:id/ajuste-kepler` (`AjusteResumen`, agente E). La pantalla
 * los lee de ahí; recalcularlos aquí sería una segunda fuente (ADR-056).
 */
export interface ReporteDelInventario {
  readonly encabezado: EncabezadoDelReporte;
  readonly diferencias_por_producto: IndicadorICR<DiferenciasPorProducto>;
  readonly negativos_a_lo_contado: IndicadorICR<{ readonly renglones: number }>;
  readonly cascada: IndicadorICR<CascadaDelLibroAlConteo>;
  readonly mayores_diferencias: IndicadorICR<readonly DiferenciaGrande[]>;
  readonly conteo: IndicadorICR<ResumenDelConteo>;
  readonly pasados_a_cero_tras_recuento: IndicadorICR<{ readonly renglones: number }>;
  readonly controles: ControlesDelInventario;
}

export interface IndicadoresDelInventario {
  readonly reporte: ReporteDelInventario | null;
  readonly lectura: { readonly ok: true; readonly leido_en: string } | { readonly ok: false; readonly error: string };
  readonly folio: {
    readonly id: string;
    readonly folio: string;
    readonly tipo: string;
    readonly status: string;
    readonly sucursal: string | null;
    readonly tolerancia_pct: number;
    readonly vuelta_actual: number;
  } | null;
  readonly exactitud: IndicadorICR<ExactitudDelFolio>;
  readonly linea_base: IndicadorICR<LineaBaseExactitud>;
  readonly cobertura: IndicadorICR<CoberturaDeUbicaciones>;
  readonly pasan_a_cero: IndicadorICR<PasanACero>;
  readonly diferencia: IndicadorICR<DiferenciaSinIva>;
  readonly cambio_entre_vueltas: IndicadorICR<CambioEntreVueltas>;
  readonly ritmo: IndicadorICR<RitmoDeLaCuadrilla>;
  readonly tiempo_por_ubicacion: IndicadorICR<TiempoPorUbicacion>;
  readonly intervenciones: IndicadorICR<IntervencionesDelSupervisor>;
  readonly cuadrilla: IndicadorICR<CuadrillaRecomendada>;
}

// ── El rastro de un renglón: `GET commercial/inventory/counts/:id/items/:itemId/trail` ────────
// «De dónde viene» una diferencia. Lo usa el reporte final y, antes de cerrar, la conciliación.

export interface CapturaDelRastro {
  readonly vuelta: number;
  /** `[ICR.Z1.3]` El nivel (etiqueta) donde se capturó; `null` = sin nivel (pantalla vieja o el montón). */
  readonly nivel?: string | null;
  /** Cantidad capturada, en la unidad nativa del producto (ya normalizada). */
  readonly cantidad: number | null;
  /** Unidad que declaró quien capturó (CJA, PZA…), y su factor; `factor = null` = sin equivalencia. */
  readonly unidad: string | null;
  readonly factor: number | null;
  readonly persona: string | null;
  readonly ubicacion: string | null;
  readonly en: string;
  /** `[ICR.Z1.14]` add = suma a su identidad · replace = la deja en este número · undo = deshace otra captura. */
  readonly clase: 'add' | 'replace' | 'undo';
  /** ¿Sigue contando? (no deshecha y sin un reemplazo posterior de su identidad). */
  readonly viva: boolean;
}

export interface RecuentoDelRastro {
  readonly lista: string;
  readonly resultado: string;
  readonly persona: string | null;
  readonly ubicacion: string | null;
  readonly en: string;
  readonly nota: string | null;
}

export interface FijadoAMano {
  readonly cantidad: number;
  readonly persona: string | null;
  readonly causa: string | null;
  readonly notas: string | null;
}

export interface DocumentoDelRastro {
  readonly doc_label: string;
  readonly doc_class: string | null;
  readonly direccion: string;
  /** Fecha del documento, `YYYY-MM-DD`. */
  readonly fecha: string;
  /** Hora de captura en Kepler, hora LOCAL de la sucursal (`YYYY-MM-DD HH:MM`, sin zona). */
  readonly capturado_en: string | null;
  /** Cantidad del renglón de Kepler (kdm2.c9) en SU unidad (kdm2.c11): puede ser caja, no pieza. */
  readonly cantidad: number;
  readonly unidad: string | null;
  /** `antes`/`despues` del corte (por hora de captura), o `transito` (traspaso hacia esta sucursal sin recibir al corte). */
  readonly lado: 'antes' | 'despues' | 'sin_hora' | 'transito';
}

export interface VentaDesdeElUltimoConteo {
  /** `null` = no se sabe (sin acta previa o sin renglón en el libro). */
  readonly vendio: boolean | null;
  readonly ultima_venta: string | null;
  readonly ultimo_acta: string | null;
}

export interface RastroDelRenglon {
  readonly lectura: { readonly ok: true; readonly leido_en: string } | { readonly ok: false; readonly error: string };
  readonly item: {
    readonly id: string;
    readonly sku: string | null;
    readonly nombre: string | null;
    readonly unidad: string | null;
    readonly libro_al_corte: number;
    readonly contado: number | null;
    readonly diferencia: number | null;
    readonly causa_code: string | null;
    readonly causa: string | null;
    readonly estado: string;
  } | null;
  readonly corte_en: string | null;
  readonly corte_origen: 'corte' | 'apertura' | 'sin_dato';
  readonly vueltas: IndicadorICR<readonly CapturaDelRastro[]>;
  readonly recuentos: IndicadorICR<readonly RecuentoDelRastro[]>;
  /** `valor: null` = nadie fijó la cantidad a mano. */
  readonly fijado_a_mano: IndicadorICR<FijadoAMano | null>;
  readonly documentos_kepler: IndicadorICR<readonly DocumentoDelRastro[]>;
  readonly venta_desde_ultimo_conteo: IndicadorICR<VentaDesdeElUltimoConteo>;
  readonly que_se_hace: QueSeHace | null;
}
