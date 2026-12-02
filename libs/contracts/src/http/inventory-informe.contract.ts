/**
 * `[ICR.Z.K]` **Informe de inventario físico total** — `GET commercial/inventory/counts/:id/informe`.
 *
 * Estructura del anexo `FASE_ICR_ANEXO_REPORTE_FINAL_Y_CRITERIOS_DE_EDGAR_2026-12-02.md` §2: secciones
 * 0–9 y anexos, para Dirección General (decide) y Prevención de pérdidas (investiga y corrige).
 *
 * ⛔ Reglas de todo el informe:
 *  · Cada cifra es `IndicadorICR<T>`: `{ medido: true, valor, universo }` o `{ medido: false, motivo,
 *    universo, parcial }`. Lo no medido NUNCA vale 0 ni se pinta verde.
 *  · Todo monto es **a costo, sin IVA** (`_sin_iva`). La venta a precio va rotulada `sin_impuestos` y
 *    sólo como cifra de impacto. Toda cantidad lleva su unidad.
 *  · Cada sección abre con `conclusion`: UNA frase en palabras de quien no es técnico.
 *  · La merma desconocida se declara con nombre y monto; nunca se reparte entre robo y error.
 *  · Una sola fuente (ADR-056): las cifras del conteo salen de `GET :id/indicators` (agente G) y las
 *    del registro contable de `GET :id/ajuste-kepler` (agente E); el informe las ordena, no las recalcula.
 */
import type {
  CambioEntreVueltas,
  CascadaDelLibroAlConteo,
  CoberturaDeUbicaciones,
  CuadrillaRecomendada,
  DiferenciaDeProducto,
  ExactitudDelFolio,
  IndicadorICR,
  IntervencionesDelSupervisor,
  LineaBaseExactitud,
  PasanACero,
  ResumenDelConteo,
  RitmoDeLaCuadrilla,
  TiempoPorUbicacion,
} from './inventory-indicators.contract';

export type ClaseDeMerma = 'conocida' | 'desconocida' | 'administrativa';
export type PapelDeFirma = 'capitan' | 'encargado' | 'prevencion' | 'contraloria' | 'direccion_general';
export const PAPELES_DE_FIRMA: readonly PapelDeFirma[] = ['capitan', 'encargado', 'prevencion', 'contraloria', 'direccion_general'];
export const ROTULO_DE_PAPEL: Readonly<Record<PapelDeFirma, string>> = {
  capitan: 'Capitán del inventario',
  encargado: 'Encargado de la sucursal (testigo)',
  prevencion: 'Prevención de pérdidas',
  contraloria: 'Contraloría',
  direccion_general: 'Dirección General (enterado)',
};
export type EstadoDeHallazgo = 'abierto' | 'en_proceso' | 'cerrado';
export type Semaforo = 'verde' | 'amarillo' | 'rojo' | 'no_medido';

/** Una fila de una tabla por grupo (departamento, categoría, familia, clase de merma). A costo sin IVA. */
export interface FilaPorGrupo {
  readonly grupo: string;
  readonly renglones: number;
  readonly libro_sin_iva: number;
  readonly contado_sin_iva: number;
  /** Sobrantes menos faltantes, con signo. */
  readonly neta_sin_iva: number;
  /** Faltantes más sobrantes, sin compensar. */
  readonly bruta_sin_iva: number;
  /** Bruta / libro del grupo; `null` = el grupo no tiene libro positivo. */
  readonly bruta_pct_del_libro: number | null;
}

export interface VentaDelPeriodo {
  /** `YYYY-MM-DD`, inclusive. */
  readonly desde: string;
  readonly hasta: string;
  /** De dónde sale `desde`: el inventario total anterior en Kepler (acta N-A-45). */
  readonly desde_origen: 'inventario_anterior_kepler';
  readonly documentos: number;
  /** Lo que se cobró, sin IVA ni IEPS (Kepler `kdm1.c16 − c14 − c15`). */
  readonly venta_sin_impuestos: number;
  /** Lo que costó lo vendido, sin IVA (Kepler `kdm2.c26`). `null` = no se pudo leer a tiempo (ver `costo_de_venta_motivo`). */
  readonly costo_de_venta_sin_iva: number | null;
  readonly costo_de_venta_motivo: string | null;
}

export interface InventarioAnterior {
  readonly fuente: 'kepler';
  readonly fecha: string;
  /** El acta N-A-45 valuada a costo (lo contado entonces). */
  readonly contado_sin_iva: number;
  readonly entradas_sin_iva: number;
  readonly salidas_sin_iva: number;
  readonly neta_sin_iva: number;
  readonly bruta_sin_iva: number;
  readonly productos_contados: number;
  readonly productos_con_salida: number;
}

/** Lo contado en ubicaciones de un tipo especial (agente M, `GET counts/:id/counted-by-class`), a costo sin IVA. */
export interface FilaPorUbicacion {
  /** `InventoryClass`: devolucion, danado, no_vendible, ajeno, transito. */
  readonly tipo: string;
  readonly rotulo: string;
  readonly que_pasa: string;
  readonly productos: number;
  /** `null` = ningún producto de la fila tiene costo. */
  readonly valor_sin_iva: number | null;
  readonly productos_sin_costo: number;
}

/**
 * `[ICR.Z1.17]` Un código de barras que, al escanearlo, marcó OTRO producto (o ninguno): quien contaba lo
 * anotó como lo que era en la mano. Lo corrige Compras en el catálogo de Kepler después del conteo.
 */
export interface CodigoPorCorregir {
  readonly barcode: string;
  /** `cruzado` = el catálogo lo reconoce como otro producto · `sin_ficha` = no existe en el catálogo. */
  readonly tipo: 'cruzado' | 'sin_ficha';
  readonly reconoce_como: readonly { readonly sku: string | null; readonly nombre: string | null }[];
  readonly era: { readonly sku: string | null; readonly nombre: string | null };
  /** Veces que se escaneó en el folio: renglones de la bitácora con ese código, sin los renglones de deshacer. */
  readonly veces: number;
  readonly quienes: readonly { readonly nombre: string; readonly veces: number }[];
}

export interface CodigosPorCorregir {
  /** Quién corrige y cuándo (texto fijo para el lector). */
  readonly responsable: string;
  readonly codigos: readonly CodigoPorCorregir[];
}

export interface PromocionConExistencia {
  readonly sku: string;
  readonly nombre: string | null;
  /** Existencia en el libro de Kepler (`kdil`: inicial + entradas − salidas), en la unidad base de Kepler. */
  readonly existencia: number;
  readonly unidad: string;
}

export interface ProductoDeRiesgo {
  readonly item_id: string;
  readonly sku: string | null;
  readonly nombre: string | null;
  readonly diferencia: number;
  readonly unidad: string | null;
  readonly valor_sin_iva: number | null;
  readonly costo_unitario_sin_iva: number | null;
}

export interface Hallazgo {
  readonly id: string;
  readonly numero: number;
  readonly hallazgo: string;
  readonly evidencia: string | null;
  /** `null` = el impacto no se midió (se dice, no se pone 0). */
  readonly impacto_sin_iva: number | null;
  readonly causa_raiz: string | null;
  readonly accion: string | null;
  readonly dueno: string | null;
  readonly dueno_user_id: string | null;
  readonly fecha_compromiso: string | null;
  readonly estado: EstadoDeHallazgo;
  readonly item_id: string | null;
  readonly investigation_id: string | null;
  readonly version_desde: number;
  readonly actualizado_en: string;
}

export interface HallazgoDto {
  readonly hallazgo?: string;
  readonly evidencia?: string | null;
  readonly impacto_sin_iva?: number | null;
  readonly causa_raiz?: string | null;
  readonly accion?: string | null;
  readonly dueno?: string | null;
  readonly dueno_user_id?: string | null;
  readonly fecha_compromiso?: string | null;
  readonly estado?: EstadoDeHallazgo;
  readonly item_id?: string | null;
  readonly investigation_id?: string | null;
}

export interface ExpedienteDelFolio {
  readonly id: string;
  readonly folio: string;
  readonly sku: string | null;
  readonly diferencia: number;
  readonly valor_sin_iva: number | null;
  readonly estado: string;
  readonly causa_raiz: string | null;
}

export interface FirmaDelInforme {
  readonly papel: PapelDeFirma;
  readonly rotulo: string;
  readonly persona: string | null;
  readonly user_id: string;
  readonly firmado_en: string;
  readonly nota: string | null;
}

export interface VersionDelInforme {
  readonly version: number;
  /** `sin_guardar` = nadie ha firmado ni abierto versión: es la versión 1 en borrador. */
  readonly estado: 'sin_guardar' | 'borrador' | 'firmado';
  readonly cambios: string | null;
  /** Huella del contenido que se ve ahora. */
  readonly huella_actual: string;
  /** Huella que se firmó (versión firmada). */
  readonly huella_firmada: string | null;
  /** Firmada y lo de hoy ya no es lo firmado: hay que abrir versión nueva. */
  readonly difiere_de_lo_firmado: boolean;
  readonly firmas: readonly FirmaDelInforme[];
  readonly faltan: readonly PapelDeFirma[];
  readonly versiones_anteriores: readonly { readonly version: number; readonly estado: string; readonly firmado_en: string | null; readonly cambios: string | null }[];
}

export interface ControlDelSemaforo {
  readonly control: string;
  readonly estado: Semaforo;
  readonly texto: string;
}

// ── Secciones ─────────────────────────────────────────────────────────────────────────────

export interface PortadaDelInforme {
  readonly titulo: string;
  readonly sucursal: string | null;
  readonly almacen: string | null;
  readonly folio: string | null;
  readonly corte_en: string | null;
  readonly corte_origen: 'corte' | 'apertura' | 'sin_dato';
  readonly metodo: string;
  readonly estado: string;
  readonly version: number;
  readonly distribucion: readonly string[];
  readonly clasificacion: 'Confidencial';
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: la pantalla pone el rótulo «Folio de prueba». Opcional: un servidor anterior no lo manda. */
  readonly es_prueba?: boolean;
}

export interface ResumenEjecutivo {
  readonly conclusion: readonly string[];
  readonly libro_sin_iva: IndicadorICR<number>;
  readonly contado_sin_iva: IndicadorICR<number>;
  readonly neta: IndicadorICR<{ readonly sin_iva: number; readonly pct_del_inventario: number | null; readonly base: 'ajuste_del_cierre' | 'estimado'; readonly aparte_sin_iva: number | null }>;
  /**
   * Neta a costo / costo de lo vendido en el periodo (misma base). Si el costo de lo vendido no se pudo leer
   * a tiempo, neta a costo / venta sin impuestos (`base: 'venta_sin_impuestos'`, bases mezcladas: subestima).
   */
  readonly pct_de_la_venta: IndicadorICR<{ readonly pct: number; readonly base: 'costo_de_lo_vendido' | 'venta_sin_impuestos'; readonly venta: VentaDelPeriodo }>;
  readonly bruta: IndicadorICR<{ readonly sin_iva: number; readonly pct_del_inventario: number | null }>;
  readonly bruta_explicada: IndicadorICR<{ readonly pct: number; readonly explicada_sin_iva: number; readonly bruta_sin_iva: number }>;
  readonly exactitud: IndicadorICR<ExactitudDelFolio>;
  readonly linea_base: IndicadorICR<LineaBaseExactitud>;
  readonly semaforo: readonly ControlDelSemaforo[];
  readonly pedidos_a_direccion: readonly string[];
  readonly acciones_principales: IndicadorICR<readonly Hallazgo[]>;
}

export interface AlcanceYMetodo {
  readonly conclusion: string;
  readonly cobertura: IndicadorICR<CoberturaDeUbicaciones>;
  readonly renglones: IndicadorICR<{ readonly renglones: number; readonly con_libro_positivo: number; readonly con_libro_negativo: number; readonly fuera_del_libro: number }>;
  readonly equipo: IndicadorICR<ResumenDelConteo>;
  readonly metodo: readonly string[];
  readonly exclusiones: IndicadorICR<readonly { readonly tipo: string; readonly nota: string }[]>;
  /** Ajeno (consignación) y en tránsito: se CONTARON y quedan fuera del ajuste. */
  readonly contado_fuera_del_ajuste: IndicadorICR<readonly FilaPorUbicacion[]>;
  readonly documentos_en_transito: IndicadorICR<number>;
}

export interface DelLibroAlConteo {
  readonly conclusion: string;
  readonly puente: IndicadorICR<CascadaDelLibroAlConteo>;
  /** Por departamento de Kepler (`analytics.v_product_family.departamento`: DULCES, BOTANAS…). */
  readonly por_departamento: IndicadorICR<readonly FilaPorGrupo[]>;
  readonly por_area: IndicadorICR<readonly FilaPorGrupo[]>;
}

export interface AnalisisDeMerma {
  readonly conclusion: string;
  readonly por_clase: IndicadorICR<readonly FilaPorGrupo[]>;
  /** Merma CONOCIDA contada en ubicaciones de devolución, dañado y no vendible: existe, es nuestra, se reporta aparte. */
  readonly merma_conocida_por_ubicacion: IndicadorICR<readonly FilaPorUbicacion[]>;
  /** Categoría = `v_product_family.categoria` (CHOCOLATE PASTELITO, MAZAPAN…); familia = el mismo producto en otra presentación (`familia_id`). */
  readonly desconocida_por_categoria: IndicadorICR<readonly FilaPorGrupo[]>;
  readonly desconocida_por_familia: IndicadorICR<readonly FilaPorGrupo[]>;
  /** Códigos de promoción (línea «PROMOCIONES MKT») con existencia en Kepler: se corrigen en Kepler, no se cuentan. */
  readonly promociones_con_existencia: IndicadorICR<readonly PromocionConExistencia[]>;
  /** `[ICR.Z1.17]` Códigos de barras por corregir en Kepler (de `leerCodigosCruzados`, agente S). Lista vacía = ninguno marcó otro producto. */
  readonly codigos_por_corregir: IndicadorICR<CodigosPorCorregir>;
  readonly top_20: IndicadorICR<readonly DiferenciaDeProducto[]>;
  readonly riesgo_alto_costo: IndicadorICR<readonly ProductoDeRiesgo[]>;
  readonly riesgo_faltante_repetido: IndicadorICR<readonly ProductoDeRiesgo[]>;
  readonly riesgo_sin_venta: IndicadorICR<readonly ProductoDeRiesgo[]>;
  readonly riesgo_tamano_chico: IndicadorICR<readonly ProductoDeRiesgo[]>;
  readonly administrativos: IndicadorICR<readonly FilaPorGrupo[]>;
}

export interface HallazgosYPlan {
  readonly conclusion: string;
  readonly hallazgos: IndicadorICR<readonly Hallazgo[]>;
  readonly expedientes: IndicadorICR<readonly ExpedienteDelFolio[]>;
  /** ¿Se pueden crear o editar hallazgos ahora? `false` = la última versión está firmada. */
  readonly editable: boolean;
}

export interface CalidadDelConteo {
  readonly conclusion: string;
  readonly cobertura: IndicadorICR<CoberturaDeUbicaciones>;
  readonly muestras: IndicadorICR<{ readonly revisadas: number; readonly fallas: number; readonly zonas: number }>;
  readonly cambio_entre_vueltas: IndicadorICR<CambioEntreVueltas>;
  readonly recuentos: IndicadorICR<{ readonly enviados: number; readonly encontrados: number; readonly no_estaban: number; readonly pct_confirmado: number | null }>;
  readonly pasan_a_cero: IndicadorICR<PasanACero>;
  readonly pasados_a_cero_tras_recuento: IndicadorICR<{ readonly renglones: number }>;
  readonly sobrantes: IndicadorICR<{ readonly renglones: number; readonly valor_sin_iva: number }>;
  readonly negativos_a_lo_contado: IndicadorICR<{ readonly renglones: number }>;
  readonly con_causa: IndicadorICR<{ readonly pct: number; readonly con_causa: number; readonly con_diferencia: number }>;
  readonly actas_firmadas: IndicadorICR<{ readonly firmas: number; readonly ultima_en: string | null }>;
  readonly segregacion: IndicadorICR<{ readonly reconcilio_quien_conto: boolean }>;
  readonly horas_corte_a_ajuste: IndicadorICR<number>;
  /** Niveles cuyo tipo de ubicación se cambió DESPUÉS del corte: el capitán los revisa antes de firmar. */
  readonly tipos_cambiados_despues_del_corte: IndicadorICR<readonly { readonly codigo: string; readonly tipo: string; readonly en: string }[]>;
}

export interface ProductividadYCuadrilla {
  readonly conclusion: string;
  readonly ritmo: IndicadorICR<RitmoDeLaCuadrilla>;
  readonly tiempo_por_ubicacion: IndicadorICR<TiempoPorUbicacion>;
  readonly intervenciones: IndicadorICR<IntervencionesDelSupervisor>;
  readonly cuadrilla: IndicadorICR<CuadrillaRecomendada>;
}

export interface LoteDelRegistro {
  readonly documento: 'N-A-30' | 'N-D-30';
  readonly seccion: string;
  readonly estado: string;
  readonly renglones: number;
  readonly cantidad_total: number;
  readonly importe_sin_iva: number;
  readonly renglones_sin_costo: number;
  readonly fecha_documento: string;
  readonly kepler_folio: string | null;
  readonly acusado_por: string | null;
  readonly acusado_en: string | null;
}

export interface RegistroContable {
  readonly conclusion: string;
  readonly lotes: IndicadorICR<readonly LoteDelRegistro[]>;
  readonly neto_sin_iva: IndicadorICR<number>;
  readonly bruto: IndicadorICR<{ readonly entradas_sin_iva: number; readonly salidas_sin_iva: number }>;
  readonly se_resuelve_capturando: IndicadorICR<number>;
  readonly aprobaciones: IndicadorICR<readonly { readonly quien: string | null; readonly en: string; readonly valor_sin_iva: number | null; readonly vigente: boolean }[]>;
  readonly productos_sin_costo: IndicadorICR<number>;
  readonly terminado: IndicadorICR<{ readonly terminado: boolean; readonly falta: readonly string[] }>;
  readonly nota_fiscal: string;
}

export interface ComparativoYTendencia {
  readonly conclusion: string;
  readonly anterior: IndicadorICR<InventarioAnterior>;
  readonly otras_sucursales: IndicadorICR<number>;
  readonly referencia_externa: {
    readonly merma_pct_de_venta: number;
    readonly fuente: string;
    readonly advertencia: string;
  };
}

export interface Definicion {
  readonly termino: string;
  readonly significa: string;
}

export interface NoMedidoDelInforme {
  readonly seccion: string;
  readonly cifra: string;
  readonly motivo: string;
}

export interface AnexosDelInforme {
  readonly diferencias: IndicadorICR<readonly (DiferenciaDeProducto & { readonly clase: ClaseDeMerma | null; readonly departamento: string | null; readonly categoria: string | null; readonly familia: string | null })[]>;
  readonly actas_de_cobertura: IndicadorICR<readonly { readonly vuelta: number; readonly firmo: string | null; readonly en: string }[]>;
  readonly definiciones: readonly Definicion[];
}

export interface InformeDelInventario {
  readonly lectura: { readonly ok: true; readonly leido_en: string } | { readonly ok: false; readonly error: string };
  readonly count_id: string;
  readonly version: IndicadorICR<VersionDelInforme>;
  readonly portada: PortadaDelInforme;
  readonly resumen: ResumenEjecutivo;
  readonly alcance: AlcanceYMetodo;
  readonly libro_al_conteo: DelLibroAlConteo;
  readonly merma: AnalisisDeMerma;
  readonly hallazgos: HallazgosYPlan;
  readonly calidad: CalidadDelConteo;
  readonly productividad: ProductividadYCuadrilla;
  readonly registro: RegistroContable;
  readonly comparativo: ComparativoYTendencia;
  readonly anexos: AnexosDelInforme;
  /** Todo lo que el informe no pudo medir, en un solo lugar (sección, cifra, por qué). */
  readonly no_medido: readonly NoMedidoDelInforme[];
}

export interface FirmarInformeDto {
  readonly papel: PapelDeFirma;
  readonly nota?: string | null;
}

export interface NuevaVersionDto {
  /** Qué cambió respecto a la versión firmada (obligatorio). */
  readonly cambios: string;
}
