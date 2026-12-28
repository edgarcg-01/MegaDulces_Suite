/**
 * `[ICR.Z.K]` **El informe final del inventario físico total — el armado, puro.**
 *
 * Recibe lo que ya calcularon los indicadores (agente G, `calcularIndicadores`), el resumen del ajuste a
 * Kepler (agente E, `AjusteResumen`) y lo que `informe.lectura.ts` leyó aparte (venta del periodo,
 * categoría y familia, inventario anterior, clase de merma, hallazgos, versión y firmas), y lo ordena en
 * las secciones 0–9 y anexos del anexo del reporte final. No toca la base: se prueba con casos a mano.
 *
 * ⛔ Una sola fuente (ADR-056): la neta, la bruta, la cascada, la exactitud, la cobertura y el ritmo son
 *    LOS de G; el registro contable es EL de E. Aquí sólo se agrupa (categoría, familia, clase) y se
 *    redacta. Si G dice NO MEDIDO, el informe dice NO MEDIDO.
 * ⛔ Para quien lee sin formación técnica: cada sección abre con una frase que dice su conclusión, cada
 *    cifra lleva su sustantivo, su unidad y su base («−$304.00 a costo sin IVA, 0.4 % del inventario»).
 */
import { createHash } from 'node:crypto';
import type {
  AjusteResumen,
  ClaseDeMerma,
  CodigosPorCorregir,
  ControlDelSemaforo,
  CountedByClass,
  FilaPorUbicacion,
  Definicion,
  DiferenciaDeProducto,
  ExpedienteDelFolio,
  FilaPorGrupo,
  FirmaDelInforme,
  Hallazgo,
  IndicadorICR,
  IndicadoresDelInventario,
  InformeDelInventario,
  InventarioAnterior,
  NoMedidoDelInforme,
  PapelDeFirma,
  ProductoDeRiesgo,
  PromocionConExistencia,
  VentaDelPeriodo,
  VersionDelInforme,
} from '@megadulces/contracts';
import { INVENTORY_CLASSES, PAPELES_DE_FIRMA, ROTULO_DE_PAPEL } from '@megadulces/contracts';
import { esCuadreACero } from '../cuadre-a-cero';
import { percentil, redondear, type Pieza, type RenglonLeido } from '../indicadores/indicadores';
import { CLASE_DE_MERMA_POR_CAUSA, ROTULO_DE_CLASE } from './clase-de-merma';
import type { CodigosCruzados } from '../sin-nombre/sin-nombre';

// ── Lo que entra ──────────────────────────────────────────────────────────────────────────────

export interface VersionLeida {
  readonly version: number;
  readonly estado: 'borrador' | 'firmado';
  readonly cambios: string | null;
  readonly huella: string | null;
  readonly firmado_en: string | null;
}

export interface ExtrasDelInforme {
  readonly leido_en: string;
  /** Los renglones crudos que leyó G (todos, no sólo los que tienen diferencia). */
  readonly renglones: Pieza<readonly RenglonLeido[]>;
  readonly clases: Pieza<{ readonly desde: 'tabla' | 'codigo'; readonly mapa: Readonly<Record<string, ClaseDeMerma | null>> }>;
  /**
   * Por `item_id`, de `analytics.v_product_family` (agente O): departamento (`kdie`), categoría (`kdif`) y familia
   * (el mismo producto en otra presentación). «NO APLICA» ya viene como NULL: es «sin categoría».
   */
  readonly categorias: Pieza<Readonly<Record<string, { readonly departamento: string | null; readonly categoria: string | null; readonly familia: string | null }>>>;
  readonly promociones: Pieza<readonly PromocionConExistencia[]>;
  /** `[ICR.Z1.17]` `leerCodigosCruzados` (agente S). */
  readonly codigos_cruzados: Pieza<CodigosCruzados>;
  /** `GET counts/:id/counted-by-class` (agente M). */
  readonly por_tipo: Pieza<CountedByClass>;
  /** `null` = Kepler no tiene inventario total anterior de la sucursal. */
  readonly anterior: Pieza<InventarioAnterior | null>;
  /** SKUs con salida (N-D-30) en el inventario anterior. */
  readonly faltantes_previos: Pieza<readonly string[]>;
  /** `null` = sin periodo (no hay inventario anterior). `vendidos` = SKUs faltantes que sí se vendieron en el periodo. */
  readonly venta: Pieza<{ readonly venta: VentaDelPeriodo; readonly vendidos: readonly string[] | null } | null>;
  readonly hallazgos: Pieza<readonly Hallazgo[]>;
  readonly expedientes: Pieza<readonly ExpedienteDelFolio[]>;
  readonly versiones: Pieza<{ readonly versiones: readonly VersionLeida[]; readonly firmas: readonly FirmaDelInforme[] }>;
  readonly aprobaciones: Pieza<readonly { readonly quien: string | null; readonly en: string; readonly valor_sin_iva: number | null; readonly vigente: boolean }[]>;
  readonly recuentos: Pieza<{ readonly enviados: number; readonly encontrados: number; readonly no_estaban: number }>;
  readonly exclusiones: Pieza<readonly { readonly tipo: string; readonly nota: string }[]>;
  readonly actas: Pieza<readonly { readonly vuelta: number; readonly firmo: string | null; readonly en: string }[]>;
  readonly otras_sucursales: Pieza<number>;
  readonly ajuste: Pieza<AjusteResumen>;
  /** Hora del corte (ISO) y estado real del folio, de la lectura del folio. */
  readonly folio_status: string | null;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: la portada lo dice y no se pide capturar nada en Kepler. */
  readonly es_prueba?: boolean;
}

// ── Utilidades de redacción ───────────────────────────────────────────────────────────────────

const MENOS = '−';
/** `$1,234.56` con signo tipográfico; siempre dos decimales. */
export function pesos(x: number): string {
  const s = Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${x < 0 ? MENOS : ''}$${s}`;
}
export function porciento(x: number, dec = 1): string {
  return `${x < 0 ? MENOS : ''}${Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`;
}
const n = (x: number): string => x.toLocaleString('es-MX');
const plural = (k: number, uno: string, varios: string): string => `${n(k)} ${k === 1 ? uno : varios}`;

function noMedido(motivo: string, universo: string): IndicadorICR<never>;
function noMedido<T>(motivo: string, universo: string, parcial?: T | null): IndicadorICR<T>;
function noMedido<T>(motivo: string, universo: string, parcial: T | null = null): IndicadorICR<T> {
  return { medido: false, motivo, universo, parcial };
}
const medido = <T>(valor: T, universo: string): IndicadorICR<T> => ({ medido: true, valor, universo });
const fallo = <T>(p: { ok: false; error: string }, universo: string): IndicadorICR<T> => noMedido<T>(`no se pudo leer: ${p.error}`, universo);
function dePieza<T, U>(p: Pieza<T>, universo: string, f: (d: T) => IndicadorICR<U>): IndicadorICR<U> {
  return p.ok ? f(p.datos) : fallo<U>(p, universo);
}
const valorO = <T>(i: IndicadorICR<T>): T | null => (i.medido ? i.valor : i.parcial);

// ── Agrupar renglones (categoría, familia, clase) ─────────────────────────────────────────────

interface RenglonValuado {
  readonly r: RenglonLeido;
  readonly libro: number;
  readonly contado: number;
  readonly dif: number;
  readonly difValor: number;
}

/**
 * La misma regla que la cascada de G: sin costo o no comparable, fuera de los pesos; en un total lo no
 * contado vale 0 (cuadre a cero); en un cíclico, lo no contado queda fuera.
 */
export function valuar(rs: readonly RenglonLeido[], cuadre: boolean): { valuados: RenglonValuado[]; sin_costo: number; no_comparables: number } {
  const valuados: RenglonValuado[] = [];
  let sinCosto = 0;
  let noComparables = 0;
  for (const r of rs) {
    if (r.no_comparable) { noComparables++; continue; }
    if (r.costo == null) { if (r.foto !== 0 || (r.contado ?? 0) !== 0) sinCosto++; continue; }
    if (r.contado == null && !cuadre) continue;
    const contadoQ = r.contado ?? 0;
    const dif = contadoQ - r.foto;
    valuados.push({ r, libro: r.foto * r.costo, contado: contadoQ * r.costo, dif, difValor: dif * r.costo });
  }
  return { valuados, sin_costo: sinCosto, no_comparables: noComparables };
}

export function agrupar(vs: readonly RenglonValuado[], clave: (v: RenglonValuado) => string | null, sinGrupo: string, soloConDiferencia = false): FilaPorGrupo[] {
  const m = new Map<string, { renglones: number; libro: number; contado: number; neta: number; bruta: number }>();
  for (const v of vs) {
    if (soloConDiferencia && v.dif === 0) continue;
    const k = clave(v) ?? sinGrupo;
    const a = m.get(k) ?? { renglones: 0, libro: 0, contado: 0, neta: 0, bruta: 0 };
    a.renglones++;
    a.libro += v.libro;
    a.contado += v.contado;
    a.neta += v.difValor;
    a.bruta += Math.abs(v.difValor);
    m.set(k, a);
  }
  return [...m.entries()]
    .map(([grupo, a]) => ({
      grupo,
      renglones: a.renglones,
      libro_sin_iva: redondear(a.libro, 2),
      contado_sin_iva: redondear(a.contado, 2),
      neta_sin_iva: redondear(a.neta, 2),
      bruta_sin_iva: redondear(a.bruta, 2),
      bruta_pct_del_libro: a.libro > 0 ? redondear((100 * a.bruta) / a.libro, 1) : null,
    }))
    .sort((a, b) => b.bruta_sin_iva - a.bruta_sin_iva);
}

/** Cobertura de un agrupador: bruta que SÍ tiene grupo / bruta total. Debajo de esto la tabla se declara parcial. */
export const COBERTURA_MINIMA_DEL_GRUPO = 80;

function tablaConCobertura(filas: FilaPorGrupo[], sinGrupo: string, universo: string, que: string): IndicadorICR<readonly FilaPorGrupo[]> {
  const bruta = filas.reduce((s, f) => s + f.bruta_sin_iva, 0);
  const sin = filas.find((f) => f.grupo === sinGrupo)?.bruta_sin_iva ?? 0;
  if (!filas.length) return noMedido('no hay renglones valuados', universo);
  const cubierto = bruta > 0 ? (100 * (bruta - sin)) / bruta : 100;
  if (cubierto < COBERTURA_MINIMA_DEL_GRUPO)
    return noMedido(
      `Kepler sólo tiene ${que} para el ${porciento(redondear(cubierto, 1))} de la diferencia bruta (se exige ${COBERTURA_MINIMA_DEL_GRUPO} %): la tabla de abajo es parcial y «${sinGrupo}» es lo que falta`,
      universo,
      filas,
    );
  return medido(filas, universo);
}

// ── Las definiciones (anexo) y los rótulos de cada cifra ──────────────────────────────────────

export const DEFINICIONES: readonly Definicion[] = [
  { termino: 'Libro', significa: 'Lo que Kepler decía que había al momento del corte, valuado a costo sin IVA.' },
  { termino: 'Contado', significa: 'Lo que se encontró físicamente; en un inventario total, lo que nadie encontró cuenta como cero.' },
  { termino: 'Diferencia neta', significa: 'Sobrantes menos faltantes: cuánto subió o bajó el valor del inventario. Un faltante y un sobrante se compensan.' },
  { termino: 'Diferencia bruta', significa: 'Faltantes más sobrantes, sin compensar: cuánto estaba mal el registro. Es la cifra que mide el desorden.' },
  { termino: 'Exactitud', significa: 'Porcentaje de productos contados cuya cantidad coincide con la de Kepler.' },
  { termino: 'Cobertura', significa: 'Porcentaje de ubicaciones del mapa que se recorrieron y cerraron. Sin el 100 % no se aplica el cero.' },
  { termino: 'Merma conocida', significa: 'Pérdida con causa probada: caducado, dañado, robo comprobado.' },
  { termino: 'Merma desconocida', significa: 'Diferencia que nadie pudo explicar. Se declara con nombre y monto; no se reparte entre robo y error.' },
  { termino: 'Error administrativo', significa: 'No es mercancía perdida: un documento sin capturar, una unidad o costo equivocado, un negativo de Kepler.' },
  { termino: 'Cuadre a cero', significa: 'En el inventario total, todo lo que no se encontró se lleva a cero después del recuento.' },
  { termino: 'A costo sin IVA', significa: 'Valor al costo de Kepler, sin impuestos. El precio de venta sólo aparece como cifra de impacto, rotulado.' },
  { termino: 'NO MEDIDO', significa: 'El sistema no tuvo el dato para calcular esa cifra; se dice por qué. Nunca se pinta como cero.' },
];

const ROTULO: Readonly<Record<string, string>> = {
  libro_sin_iva: 'Valor en libros al corte', contado_sin_iva: 'Valor contado', neta: 'Diferencia neta', pct_de_la_venta: 'Diferencia como % de la venta',
  bruta: 'Diferencia bruta', bruta_explicada: '% de la diferencia bruta explicada', exactitud: 'Exactitud del conteo', linea_base: 'Exactitud del inventario anterior',
  acciones_principales: 'Acciones principales', cobertura: 'Cobertura de ubicaciones', renglones: 'Productos del folio', equipo: 'Equipo y horas',
  exclusiones: 'Exclusiones declaradas', documentos_en_transito: 'Documentos en tránsito', puente: 'Del libro al conteo, por causa', por_departamento: 'Por departamento', promociones_con_existencia: 'Códigos de promoción con existencia en Kepler', codigos_por_corregir: 'Códigos de barras por corregir en Kepler',
  por_area: 'Por área (tienda / bodega)', por_clase: 'Merma conocida, desconocida y administrativa', desconocida_por_categoria: 'Merma desconocida por categoría',
  desconocida_por_familia: 'Merma desconocida por familia', top_20: 'Los 20 productos con más diferencia', riesgo_alto_costo: 'Riesgo: faltantes de alto costo',
  riesgo_faltante_repetido: 'Riesgo: faltante repetido', riesgo_sin_venta: 'Riesgo: faltante sin venta desde el último conteo', riesgo_tamano_chico: 'Riesgo: alto valor y tamaño chico',
  administrativos: 'Errores administrativos', hallazgos: 'Hallazgos', expedientes: 'Expedientes de investigación', muestras: 'Muestras por zona',
  cambio_entre_vueltas: 'Cambio entre vueltas', recuentos: 'Recuentos', pasan_a_cero: 'Pasan a cero', pasados_a_cero_tras_recuento: 'Pasados a cero tras recuento',
  sobrantes: 'Sobrantes por verificar', negativos_a_lo_contado: 'Negativos llevados a lo contado', con_causa: 'Diferencias con causa', actas_firmadas: 'Actas de cobertura firmadas',
  segregacion: 'Segregación (quien cuenta no aprueba)', horas_corte_a_ajuste: 'Horas del corte al acuse', ritmo: 'Capturas por hora', tiempo_por_ubicacion: 'Minutos por ubicación',
  intervenciones: 'Intervenciones del supervisor', cuadrilla: 'Cuadrilla recomendada', lotes: 'Documentos de Kepler', neto_sin_iva: 'Neto del ajuste', bruto: 'Entradas y salidas',
  se_resuelve_capturando: 'Se resuelve capturando documentos', aprobaciones: 'Aprobaciones', productos_sin_costo: 'Productos sin costo', terminado: '¿Terminado en Kepler?',
  anterior: 'Inventario anterior', merma_conocida_por_ubicacion: 'Merma conocida por ubicación', contado_fuera_del_ajuste: 'Contado fuera del ajuste (ajeno, tránsito)', tipos_cambiados_despues_del_corte: 'Tipos de ubicación cambiados después del corte', otras_sucursales: 'Otras sucursales', diferencias: 'Detalle de todas las diferencias', actas_de_cobertura: 'Actas de cobertura', version: 'Versión y firmas',
};

const SECCIONES: readonly [keyof InformeDelInventario, string][] = [
  ['version', 'Versión'], ['resumen', '1 · Resumen ejecutivo'], ['alcance', '2 · Alcance y método'], ['libro_al_conteo', '3 · Del libro al conteo'],
  ['merma', '4 · Análisis de merma'], ['hallazgos', '5 · Hallazgos y plan de acción'], ['calidad', '6 · Calidad del conteo'],
  ['productividad', '7 · Productividad y cuadrilla'], ['registro', '8 · Registro contable y fiscal'], ['comparativo', '9 · Comparativo y tendencia'], ['anexos', 'Anexos'],
];

const esIndicador = (x: unknown): x is IndicadorICR<unknown> =>
  !!x && typeof x === 'object' && typeof (x as { medido?: unknown }).medido === 'boolean' && typeof (x as { universo?: unknown }).universo === 'string';

/** Todo lo NO MEDIDO del informe, en una lista (sección, cifra, motivo). */
export function listarNoMedido(i: Omit<InformeDelInventario, 'no_medido'>): NoMedidoDelInforme[] {
  const out: NoMedidoDelInforme[] = [];
  for (const [k, seccion] of SECCIONES) {
    const s = i[k as keyof typeof i] as unknown;
    const visitar = (clave: string, v: unknown) => {
      if (esIndicador(v)) { if (!v.medido) out.push({ seccion, cifra: ROTULO[clave] ?? clave, motivo: v.motivo }); return; }
    };
    if (esIndicador(s)) { visitar(k, s); continue; }
    if (s && typeof s === 'object') for (const [clave, v] of Object.entries(s as Record<string, unknown>)) visitar(clave, v);
  }
  return out;
}

// ── Huella del contenido (lo que se firma) ────────────────────────────────────────────────────

function estable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(estable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, estable((v as Record<string, unknown>)[k])]));
  return v;
}
export type ContenidoDelInforme = Omit<InformeDelInventario, 'lectura' | 'version'>;
export function huellaDe(c: ContenidoDelInforme): string {
  // Fuera de la huella lo que cambia por FIRMAR, no por el contenido: el número de versión de la portada y
  // si los hallazgos se pueden editar (la firma los congela). Si no, firmar haría «diferir» lo recién firmado.
  const neutro = { ...c, portada: { ...c.portada, version: 0 }, hallazgos: { ...c.hallazgos, editable: false } };
  return createHash('sha256').update(JSON.stringify(estable(neutro))).digest('hex');
}

// ── Versión y firmas ──────────────────────────────────────────────────────────────────────────

export function armarVersion(p: ExtrasDelInforme['versiones'], huellaActual: string): IndicadorICR<VersionDelInforme> {
  const universo = 'La versión del informe y sus firmas. La primera firma congela el contenido (su huella); firmada no se edita: se abre la versión siguiente con lo que cambió.';
  if (!p.ok) return fallo(p, universo);
  const vs = [...p.datos.versiones].sort((a, b) => b.version - a.version);
  const ultima = vs[0] ?? null;
  const firmas = ultima ? p.datos.firmas : [];
  const papeles = new Set(firmas.map((f) => f.papel));
  return medido(
    {
      version: ultima?.version ?? 1,
      estado: ultima ? ultima.estado : 'sin_guardar',
      cambios: ultima?.cambios ?? null,
      huella_actual: huellaActual,
      huella_firmada: ultima?.estado === 'firmado' ? ultima.huella : null,
      difiere_de_lo_firmado: ultima?.estado === 'firmado' && ultima.huella !== huellaActual,
      firmas,
      faltan: PAPELES_DE_FIRMA.filter((x: PapelDeFirma) => !papeles.has(x)),
      versiones_anteriores: vs.slice(1).map((v) => ({ version: v.version, estado: v.estado, firmado_en: v.firmado_en, cambios: v.cambios })),
    },
    universo,
  );
}

// ── El armado ─────────────────────────────────────────────────────────────────────────────────

export function armarInforme(countId: string, ind: IndicadoresDelInventario, x: ExtrasDelInforme): InformeDelInventario {
  const contenido = armarContenido(countId, ind, x);
  const huella = huellaDe(contenido);
  const version = armarVersion(x.versiones, huella);
  return {
    lectura: ind.lectura.ok ? { ok: true, leido_en: x.leido_en } : ind.lectura,
    ...contenido,
    version,
    no_medido: version.medido ? contenido.no_medido : [{ seccion: 'Versión', cifra: ROTULO['version'], motivo: version.motivo }, ...contenido.no_medido],
  };
}

export function armarContenido(countId: string, ind: IndicadoresDelInventario, x: ExtrasDelInforme): ContenidoDelInforme {
  const f = ind.folio;
  const rep = ind.reporte;
  const enc = rep?.encabezado ?? null;
  const cuadre = esCuadreACero({ type: f?.tipo ?? null });
  const status = x.folio_status ?? f?.status ?? null;
  const cerrado = status === 'reconciled';
  const sucursal = enc?.almacen ?? f?.sucursal ?? 'la sucursal';
  const fechaCorte = enc?.corte_en ? enc.corte_en.slice(0, 10) : null;

  // Renglones valuados con la MISMA regla que la cascada de G.
  const R = x.renglones;
  const val = R.ok ? valuar(R.datos, cuadre) : null;
  const vs = val?.valuados ?? [];
  const clases = x.clases.ok ? x.clases.datos.mapa : CLASE_DE_MERMA_POR_CAUSA;
  const claseDe = (v: RenglonValuado): ClaseDeMerma | 'sin_causa' | 'sin_clase' => {
    const c = v.r.causa_code;
    if (!c) return 'sin_causa';
    return clases[c] ?? 'sin_clase';
  };
  const cat = x.categorias.ok ? x.categorias.datos : null;
  const categoriaDe = (itemId: string | undefined) => (cat && itemId ? cat[itemId] ?? null : null);

  // ── Las cifras de G ──
  const dif = ind.diferencia;
  const difV = valorO(dif);
  const inventario = difV ? difV.inventario_teorico_sin_iva : null;
  const cascada = rep?.cascada ?? noMedido<never>('no hay reporte del folio', 'Del libro al conteo.');
  const cascadaV = valorO(cascada);

  const libro: IndicadorICR<number> = cascada.medido
    ? medido(cascada.valor.libro_sin_iva, 'Lo que Kepler decía al corte (teórico × costo), a costo sin IVA; renglones comparables con costo.')
    : noMedido(cascada.motivo, 'Valor en libros al corte, a costo sin IVA.', cascadaV?.libro_sin_iva ?? null);
  const contado: IndicadorICR<number> = cascada.medido
    ? medido(cascada.valor.contado_sin_iva, 'Lo encontrado físicamente × costo, a costo sin IVA (en un total, lo no encontrado cuenta como cero).')
    : noMedido(cascada.motivo, 'Valor contado, a costo sin IVA.', cascadaV?.contado_sin_iva ?? null);

  const pctInv = (v: number): number | null => (inventario && inventario > 0 ? redondear((100 * v) / inventario, 2) : null);
  const netaValor = difV
    ? { sin_iva: difV.neta_sin_iva, pct_del_inventario: pctInv(difV.neta_sin_iva), base: difV.base ?? 'estimado', aparte_sin_iva: difV.aparte_sin_iva ?? null }
    : null;
  // ⭐ Control cruzado (dos implementaciones): con el folio cerrado, la neta de G (del ajuste del cierre)
  // tiene que ser la de los documentos de E de la sección `folio` (sin los negativos fuera del folio).
  // Si no cuadran, ninguna se publica sola.
  const netaDeE = netoDeLosLotesDelFolio(x.ajuste.ok ? x.ajuste.datos : null);
  const noCuadra = netaValor?.base === 'ajuste_del_cierre' && netaDeE != null && Math.abs(netaDeE - netaValor.sin_iva) > 0.005;
  const neta: IndicadorICR<NonNullable<typeof netaValor>> = noCuadra && netaValor
    ? noMedido(`el informe (agente G) da ${pesos(netaValor.sin_iva)} y los documentos para Kepler (agente E) ${pesos(netaDeE as number)}: no cuadran, hay que revisar antes de firmar`, dif.universo, netaValor)
    : dif.medido && netaValor
      ? medido(netaValor, dif.universo + (netaDeE != null ? ' Cruzada contra los documentos para Kepler (agente E): cuadra.' : ''))
      : noMedido(dif.medido ? 'sin valor' : dif.motivo, dif.universo, netaValor);
  const brutaValor = difV ? { sin_iva: difV.bruta_sin_iva, pct_del_inventario: difV.bruta_pct_del_inventario } : null;
  const bruta: IndicadorICR<NonNullable<typeof brutaValor>> = dif.medido && brutaValor
    ? medido(brutaValor, dif.universo)
    : noMedido(dif.medido ? 'sin valor' : dif.motivo, dif.universo, brutaValor);

  // % de la venta: neta a costo / costo de lo vendido (misma base).
  const uVenta =
    'Diferencia neta a costo sin IVA / costo de lo vendido (sin IVA) en la sucursal, desde el día siguiente al inventario total anterior hasta el día del corte. ' +
    'Si el costo de lo vendido no se pudo leer a tiempo: / venta sin impuestos (bases mezcladas, costo contra precio: el porcentaje sale MÁS BAJO que el real). ' +
    'Venta = tickets, facturas de mostrador y no fiscales de la sucursal (Kepler U-D-10, U-D-8, U-D-12; sin rutas, sin factura global, sin cancelados).';
  const ventaLeida = x.venta.ok ? x.venta.datos : null;
  let pctVenta: ResumenPct;
  if (!x.venta.ok) pctVenta = fallo(x.venta, uVenta);
  else if (ventaLeida == null) pctVenta = noMedido('Kepler no tiene un inventario total anterior de la sucursal: no hay periodo contra qué medir la venta', uVenta);
  else if (!difV) pctVenta = noMedido('la diferencia neta no se pudo medir', uVenta);
  else {
    const v = ventaLeida.venta;
    const costo = v.costo_de_venta_sin_iva;
    const base: 'costo_de_lo_vendido' | 'venta_sin_impuestos' = costo != null && costo > 0 ? 'costo_de_lo_vendido' : 'venta_sin_impuestos';
    const den = base === 'costo_de_lo_vendido' ? (costo as number) : v.venta_sin_impuestos;
    if (den <= 0) pctVenta = noMedido('la sucursal no tiene venta registrada en Kepler en el periodo', uVenta);
    else {
      const valor = { pct: redondear((100 * difV.neta_sin_iva) / den, 2), base, venta: v };
      pctVenta = dif.medido && !noCuadra ? medido(valor, uVenta) : noMedido(noCuadra ? 'la neta no cuadra entre el informe y los documentos para Kepler' : !dif.medido ? dif.motivo : 'sin valor', uVenta, valor);
    }
  }

  // % de la bruta explicada: bruta con causa conocida o administrativa / bruta valuada.
  const uExpl = 'Diferencia bruta (a costo sin IVA) cuya causa es merma conocida o un error administrativo / diferencia bruta total. Lo desconocido, lo que no tiene causa y lo que no tiene clase NO cuenta como explicado.';
  const brutaTotal = vs.reduce((s, v) => s + Math.abs(v.difValor), 0);
  const brutaExpl = vs.filter((v) => { const c = claseDe(v); return c === 'conocida' || c === 'administrativa'; }).reduce((s, v) => s + Math.abs(v.difValor), 0);
  const explicada: IndicadorICR<{ pct: number; explicada_sin_iva: number; bruta_sin_iva: number }> = !R.ok
    ? fallo(R, uExpl)
    : brutaTotal === 0
      ? noMedido('no hay diferencias valuadas', uExpl)
      : (() => {
          const v = { pct: redondear((100 * brutaExpl) / brutaTotal, 1), explicada_sin_iva: redondear(brutaExpl, 2), bruta_sin_iva: redondear(brutaTotal, 2) };
          const faltas: string[] = [];
          if (val && val.sin_costo) faltas.push(`${plural(val.sin_costo, 'renglón no tiene', 'renglones no tienen')} costo`);
          if (val && val.no_comparables) faltas.push(`${plural(val.no_comparables, 'renglón se contó', 'renglones se contaron')} sin equivalencia de caja`);
          if (!x.clases.ok) faltas.push('la clase de merma sale del espejo en código (la columna todavía no existe en la base)');
          return faltas.length ? noMedido(`${faltas.join(' y ')}: el porcentaje es sólo de lo valuado`, uExpl, v) : medido(v, uExpl);
        })();

  // ── Sección 3: categoría, familia, área ──
  const SIN_DEP = 'Sin departamento en Kepler';
  const SIN_CAT = 'Sin categoría en Kepler';
  const SIN_FAM = 'Sin familia en Kepler';
  const uCat = 'Por departamento de Kepler (analytics.v_product_family: dulces, botanas, desechables…), a costo sin IVA. «NO APLICA» en Kepler cuenta como sin departamento.';
  const limpio = (s: string | null | undefined): string | null => (s && s.trim() && s.trim().toUpperCase() !== 'NO APLICA' ? s.trim() : null);
  const porCategoria: IndicadorICR<readonly FilaPorGrupo[]> = !R.ok
    ? fallo(R, uCat)
    : !x.categorias.ok
      ? fallo(x.categorias, uCat)
      : tablaConCobertura(agrupar(vs, (v) => limpio(categoriaDe(v.r.item_id)?.departamento), SIN_DEP), SIN_DEP, uCat, 'departamento');
  const porArea: IndicadorICR<readonly FilaPorGrupo[]> = noMedido(
    'el libro de Kepler es por producto, no por ubicación: la diferencia no se puede asignar a tienda o bodega sin repartirla a ojo',
    'Libro, contado y diferencia por área (tienda / bodega).',
  );

  // ── Sección 4: merma ──
  const uClase = 'Diferencias a costo sin IVA agrupadas por la clase de su causa (catálogo de causas). Incluye lo que se resuelve capturando documentos (es error administrativo, no mercancía).';
  const nombreClase = (c: ReturnType<typeof claseDe>): string =>
    c === 'sin_causa' ? 'Sin causa asignada' : c === 'sin_clase' ? 'Causa sin clase en el catálogo' : ROTULO_DE_CLASE[c];
  const porClase: IndicadorICR<readonly FilaPorGrupo[]> = !R.ok ? fallo(R, uClase) : medido(agrupar(vs, (v) => nombreClase(claseDe(v)), 'Sin causa asignada', true), uClase);
  const desconocidos = vs.filter((v) => claseDe(v) === 'desconocida');
  const uDescCat = 'Sólo la merma desconocida, por categoría de Kepler (analytics.v_product_family: chocolate pastelito, mazapán…), a costo sin IVA.';
  const uDescFam = 'Sólo la merma desconocida, por familia (el mismo producto en otra presentación, analytics.v_product_family), a costo sin IVA.';
  const descPorCat: IndicadorICR<readonly FilaPorGrupo[]> = !R.ok ? fallo(R, uDescCat) : !x.categorias.ok ? fallo(x.categorias, uDescCat)
    : !desconocidos.length ? noMedido('no hay merma desconocida con valor', uDescCat)
      : tablaConCobertura(agrupar(desconocidos, (v) => limpio(categoriaDe(v.r.item_id)?.categoria), SIN_CAT, true), SIN_CAT, uDescCat, 'categoría');
  const descPorFam: IndicadorICR<readonly FilaPorGrupo[]> = !R.ok ? fallo(R, uDescFam) : !x.categorias.ok ? fallo(x.categorias, uDescFam)
    : !desconocidos.length ? noMedido('no hay merma desconocida con valor', uDescFam)
      : tablaConCobertura(agrupar(desconocidos, (v) => limpio(categoriaDe(v.r.item_id)?.familia), SIN_FAM, true), SIN_FAM, uDescFam, 'familia');

  const difProd = rep?.diferencias_por_producto ?? noMedido<never>('no hay reporte del folio', '');
  const listaDif: readonly DiferenciaDeProducto[] = valorO(difProd)?.renglones ?? [];
  const uTop = 'Los 20 productos con mayor diferencia en valor absoluto, a costo sin IVA (lista de G). Un producto sin costo no compite aquí: está en el anexo.';
  const top20: IndicadorICR<readonly DiferenciaDeProducto[]> = difProd.medido
    ? medido(listaDif.filter((d) => d.valor_sin_iva != null).slice(0, 20), uTop)
    : noMedido(difProd.motivo, uTop, listaDif.filter((d) => d.valor_sin_iva != null).slice(0, 20));

  const faltantes = listaDif.filter((d) => d.diferencia < 0);
  const riesgo = (d: DiferenciaDeProducto): ProductoDeRiesgo => ({
    item_id: d.item_id, sku: d.sku, nombre: d.nombre, diferencia: d.diferencia, unidad: d.unidad, valor_sin_iva: d.valor_sin_iva, costo_unitario_sin_iva: d.costo_unitario_sin_iva,
  });
  const costos = (R.ok ? R.datos : []).map((r) => r.costo).filter((c): c is number => c != null && c > 0);
  const p90 = percentil(costos, 0.9);
  const uAlto = `Faltantes cuyo costo unitario está en el 10 % más caro de los productos del folio (costo ≥ ${p90 == null ? '—' : pesos(redondear(p90, 2))} sin IVA).`;
  const altoCosto: IndicadorICR<readonly ProductoDeRiesgo[]> = !R.ok ? fallo(R, uAlto) : p90 == null ? noMedido('ningún producto del folio tiene costo', uAlto)
    : medido(faltantes.filter((d) => d.costo_unitario_sin_iva != null && d.costo_unitario_sin_iva >= p90).map(riesgo), uAlto);
  const uRep = 'Faltantes de hoy que también salieron como faltante (N-D-30) en el inventario total anterior de Kepler.';
  let repetido: IndicadorICR<readonly ProductoDeRiesgo[]>;
  if (!x.faltantes_previos.ok) repetido = fallo(x.faltantes_previos, uRep);
  else if (!x.anterior.ok) repetido = fallo(x.anterior, uRep);
  else if (x.anterior.datos == null) repetido = noMedido('Kepler no tiene inventario total anterior de la sucursal', uRep);
  else {
    const previos = new Set(x.faltantes_previos.datos);
    repetido = medido(faltantes.filter((d) => !!d.sku && previos.has(d.sku)).map(riesgo), uRep);
  }
  const uSinVenta = 'Faltantes de hoy que NO se vendieron en la sucursal desde el inventario anterior: si nadie lo vendió, el faltante no lo explica la venta.';
  let sinVenta: IndicadorICR<readonly ProductoDeRiesgo[]>;
  if (!x.venta.ok) sinVenta = fallo(x.venta, uSinVenta);
  else if (ventaLeida == null) sinVenta = noMedido('no hay inventario anterior: no hay periodo de venta', uSinVenta);
  else if (ventaLeida.vendidos == null) sinVenta = noMedido('la venta por producto no se pudo leer a tiempo', uSinVenta);
  else {
    const vendidos = new Set(ventaLeida.vendidos);
    sinVenta = medido(faltantes.filter((d) => !!d.sku && !vendidos.has(d.sku)).map(riesgo), uSinVenta);
  }
  const tamanoChico: IndicadorICR<readonly ProductoDeRiesgo[]> = noMedido(
    'el sistema no tiene el tamaño o el peso del producto: «alto valor y tamaño chico» no se puede separar (se reporta sólo el alto costo)',
    'Productos de alto valor y tamaño chico (los más fáciles de sustraer).',
  );
  const uAdm = 'Errores administrativos por causa, a costo sin IVA: no es mercancía perdida sino papel o sistema.';
  const administrativos: IndicadorICR<readonly FilaPorGrupo[]> = !R.ok ? fallo(R, uAdm)
    : medido(agrupar(vs.filter((v) => claseDe(v) === 'administrativa'), (v) => v.r.causa ?? v.r.causa_code ?? null, 'Sin causa', true), uAdm);

  const uPromo = 'Códigos de promoción (línea 341 «PROMOCIONES MKT» de Kepler, LINEA_PROMOCIONES_MKT) que el libro tiene con existencia: no son mercancía que se cuente; se corrigen en Kepler. Existencia en la unidad base de Kepler.';
  const promociones: IndicadorICR<readonly PromocionConExistencia[]> = dePieza(x.promociones, uPromo, (p) => medido(p, uPromo));

  // ── Tipos de ubicación (agente M): merma conocida contada, lo que quedó fuera del ajuste, cambios tardíos ──
  const costoPorItem = new Map<string, number | null>((R.ok ? R.datos : []).map((r) => [r.item_id ?? '', r.costo] as const));
  const uMC = 'Lo contado en ubicaciones de devolución, dañado y no vendible (caducado), a costo sin IVA: existe y es nuestro; entra al cuadre y se reporta APARTE como merma conocida. La baja se hace al destruir o donar, con sus avisos.';
  const uFuera = 'Lo contado en ubicaciones de mercancía ajena (consignación) y en tránsito, a costo sin IVA: se contó y NO entra al ajuste.';
  const conTipos = (u: string, tipos: readonly string[]): IndicadorICR<readonly FilaPorUbicacion[]> => {
    if (!x.por_tipo.ok) return fallo(x.por_tipo, u);
    const c = x.por_tipo.datos;
    if (!c.medido) return noMedido(c.motivo, u);
    const filas = filasPorUbicacion(c, costoPorItem, tipos);
    const sinCosto = filas.reduce((s, f2) => s + f2.productos_sin_costo, 0);
    return sinCosto ? noMedido(`${plural(sinCosto, 'producto no tiene', 'productos no tienen')} costo: el valor es sólo de los que sí`, u, filas) : medido(filas, u);
  };
  const mermaConocidaUbic = conTipos(uMC, ['devolucion', 'danado', 'no_vendible']);
  const fueraDelAjuste = conTipos(uFuera, ['ajeno', 'transito']);
  const uCamb = 'Niveles cuyo tipo de ubicación se cambió DESPUÉS de la hora de corte (cambia qué entra al ajuste): el capitán los revisa antes de firmar.';
  let cambiados: IndicadorICR<readonly { codigo: string; tipo: string; en: string }[]>;
  if (!x.por_tipo.ok) cambiados = fallo(x.por_tipo, uCamb);
  else if (!x.por_tipo.datos.medido) cambiados = noMedido(x.por_tipo.datos.motivo, uCamb);
  else cambiados = medido(x.por_tipo.datos.cambiados_despues_del_corte.map((k) => ({ codigo: k.code, tipo: INVENTORY_CLASSES.find((i) => i.key === k.inventory_class)?.label ?? k.inventory_class, en: k.set_at })), uCamb);

  // `[ICR.Z1.17]` Códigos de barras por corregir en Kepler. ⛔ Nunca se omite: lista vacía se dice, y un folio
  // que no guardó ningún código escaneado es NO MEDIDO (no «ninguno»: no se sabe).
  const uCod = 'Códigos de barras que al escanearlos marcaron OTRO producto (o ninguno) y quien contaba anotó como lo que tenía en la mano. Veces = renglones de la bitácora con ese código, sin los renglones de deshacer. Lo corrige Compras en el catálogo de Kepler después del conteo.';
  const RESPONSABLE_CODIGOS = 'Compras: corrige el catálogo en Kepler después del conteo.';
  let codigos: IndicadorICR<CodigosPorCorregir>;
  if (!x.codigos_cruzados.ok) codigos = fallo(x.codigos_cruzados, uCod);
  else if (!x.codigos_cruzados.datos.medido) codigos = noMedido(x.codigos_cruzados.datos.motivo, uCod);
  else if (x.codigos_cruzados.datos.sin_codigo_escaneado)
    codigos = noMedido('el folio no guardó ningún código de barras escaneado (capturas por búsqueda o anteriores a la migración): no se puede saber si alguno marcó otro producto', uCod);
  else
    codigos = medido(
      {
        responsable: RESPONSABLE_CODIGOS,
        codigos: x.codigos_cruzados.datos.codigos.map((k) => ({
          barcode: k.barcode,
          tipo: k.tipo,
          reconoce_como: k.el_catalogo_dice.map((p) => ({ sku: p.sku, nombre: p.nombre })),
          era: { sku: k.era.sku, nombre: k.era.nombre },
          veces: k.veces,
          quienes: k.quienes.map((q) => ({ nombre: q.nombre, veces: q.veces })),
        })),
      },
      uCod,
    );

  // ── Sección 5: hallazgos ──
  const uHall = 'Hallazgos registrados por Prevención y el capitán: qué se encontró, evidencia, impacto a costo sin IVA, causa raíz, acción, dueño y fecha compromiso.';
  const hallazgos: IndicadorICR<readonly Hallazgo[]> = dePieza(x.hallazgos, uHall, (h) => medido(h, uHall));
  const uExp = 'Expedientes de investigación de Prevención abiertos desde este folio (merma desconocida y robo abren uno solos al cerrar).';
  const expedientes: IndicadorICR<readonly ExpedienteDelFolio[]> = dePieza(x.expedientes, uExp, (e) => medido(e, uExp));
  const ultimaFirmada = x.versiones.ok && [...x.versiones.datos.versiones].sort((a, b) => b.version - a.version)[0]?.estado === 'firmado';

  // ── Sección 6: calidad ──
  const uRec = 'Recuentos dirigidos que hizo OTRA persona: encontrado (el primer conteo se corrigió) o no está (se confirma el cero).';
  const recuentos = dePieza(x.recuentos, uRec, (d) =>
    d.enviados > 0
      ? medido({ ...d, pct_confirmado: redondear((100 * d.no_estaban) / d.enviados, 1) }, uRec)
      : noMedido('no hay recuentos registrados en este folio', uRec),
  );
  const uSob = 'Productos que Kepler tenía en cero o negativo y se encontraron (sobrante por verificar), a costo sin IVA.';
  const sobrantesL = listaDif.filter((d) => d.libro <= 0 && (d.contado ?? 0) > 0);
  const sobrantes: IndicadorICR<{ renglones: number; valor_sin_iva: number }> = difProd.medido || listaDif.length
    ? (() => {
        const v = { renglones: sobrantesL.length, valor_sin_iva: redondear(sobrantesL.reduce((s, d) => s + (d.valor_sin_iva ?? 0), 0), 2) };
        const sinCosto = sobrantesL.filter((d) => d.valor_sin_iva == null).length;
        return sinCosto ? noMedido(`${plural(sinCosto, 'sobrante no tiene', 'sobrantes no tienen')} costo`, uSob, v) : medido(v, uSob);
      })()
    : noMedido(difProd.medido ? 'sin diferencias' : difProd.motivo, uSob);
  const uHoras = 'Horas desde la hora de corte hasta el último acuse de Kepler (folio de Kepler capturado por un tercero).';
  const ajusteV = x.ajuste.ok ? x.ajuste.datos : null;
  const acuses = (ajusteV?.lotes ?? []).map((l) => l.acusado_at).filter((a): a is string => !!a).sort();
  const horasCorteAAjuste: IndicadorICR<number> = !x.ajuste.ok ? fallo(x.ajuste, uHoras)
    : !enc?.corte_en ? noMedido('el folio no tiene hora de corte', uHoras)
      : !ajusteV?.terminado || !acuses.length ? noMedido('el ajuste todavía no tiene todos sus acuses en Kepler', uHoras)
        : medido(redondear((Date.parse(acuses[acuses.length - 1]) - Date.parse(enc.corte_en)) / 3_600_000, 1), uHoras);

  // ── Sección 8: registro contable (de E) ──
  const uLotes = 'Documentos de ajuste para Kepler (N-A-30 entrada, N-D-30 salida) con la fecha del corte, a costo sin IVA; folio de acuse y quién lo capturó.';
  const lotes = dePieza(x.ajuste, uLotes, (a) =>
    medido(
      a.lotes.map((l) => ({
        documento: l.documento, seccion: l.seccion, estado: l.estado, renglones: l.renglones, cantidad_total: l.cantidad_total, importe_sin_iva: l.importe_sin_iva,
        renglones_sin_costo: l.renglones_sin_costo, fecha_documento: l.fecha_documento, kepler_folio: l.kepler_folio, acusado_por: l.acusado_por, acusado_en: l.acusado_at,
      })),
      uLotes,
    ),
  );
  const uNeto = 'Neto del ajuste que va a Kepler (entradas menos salidas), a costo sin IVA (agente E).';
  const netoE = dePieza(x.ajuste, uNeto, (a) => (a.renglones_sin_costo ? noMedido(`${plural(a.renglones_sin_costo, 'renglón no tiene', 'renglones no tienen')} costo`, uNeto, a.neto_sin_iva) : medido(a.neto_sin_iva, uNeto)));
  const uBruto = 'Entradas (N-A-30) y salidas (N-D-30) a costo sin IVA (agente E).';
  const brutoE = dePieza(x.ajuste, uBruto, (a) => medido(a.bruto, uBruto));
  const uCap = 'Renglones que NO van al ajuste porque se resuelven capturando el documento que falta en Kepler (traspaso o recepción).';
  const porCapturar = dePieza(x.ajuste, uCap, (a) => medido(a.se_resuelve_capturando.length, uCap));
  const uAprob = 'Segunda firma del ajuste: quién aprobó, cuándo y por qué valor (a costo sin IVA).';
  const aprobaciones = dePieza(x.aprobaciones, uAprob, (a) => (a.length ? medido(a, uAprob) : noMedido('nadie ha aprobado el ajuste de este folio', uAprob)));
  const uSinCosto = 'Productos del ajuste sin costo en Kepler: su cantidad se ajusta, pero no entra a los pesos.';
  const sinCostoE = dePieza(x.ajuste, uSinCosto, (a) => medido(a.renglones_sin_costo, uSinCosto));
  const uTerm = 'Hasta el acuse el inventario no está terminado: todos los documentos acusados y nada pendiente (agente E).';
  const terminado = dePieza(x.ajuste, uTerm, (a) => medido({ terminado: a.terminado, falta: a.falta }, uTerm));

  // ── Sección 9: comparativo ──
  const uAnt = 'El inventario total anterior de la sucursal en Kepler (acta N-A-45 y sus ajustes N-A-30/N-D-30 de esa fecha), a costo sin IVA.';
  const anterior: IndicadorICR<InventarioAnterior> = dePieza(x.anterior, uAnt, (a) => (a ? medido(a, uAnt) : noMedido('Kepler no tiene inventario total anterior de la sucursal', uAnt)));
  const uOtras = 'Otros inventarios totales cerrados en la Suite, de otras sucursales.';
  const otras = dePieza(x.otras_sucursales, uOtras, (k) => (k > 0 ? medido(k, uOtras) : noMedido('todavía no hay otro inventario total cerrado en la Suite para comparar', uOtras)));

  // ── Semáforo de controles ──
  const sem: ControlDelSemaforo[] = [];
  const cob = ind.cobertura;
  sem.push(cob.medido
    ? { control: 'Cobertura', estado: cob.valor.pct >= 100 ? 'verde' : 'rojo', texto: `${n(cob.valor.cerradas)} de ${n(cob.valor.total)} ubicaciones cerradas (${porciento(cob.valor.pct)}).` }
    : { control: 'Cobertura', estado: 'no_medido', texto: `NO MEDIDO: ${cob.motivo}.` });
  const actas = rep?.controles.actas_firmadas;
  sem.push(actas?.medido
    ? { control: 'Acta de cobertura', estado: 'verde', texto: `${plural(actas.valor.firmas, 'acta firmada', 'actas firmadas')}.` }
    : { control: 'Acta de cobertura', estado: actas && !actas.medido && /nadie ha firmado/.test(actas.motivo) ? 'rojo' : 'no_medido', texto: actas && !actas.medido ? actas.motivo : 'NO MEDIDO.' });
  const seg = rep?.controles.segregacion;
  sem.push(seg?.medido
    ? { control: 'Segregación', estado: seg.valor.reconcilio_quien_conto ? 'rojo' : 'verde', texto: seg.valor.reconcilio_quien_conto ? 'Quien cerró el folio también contó en él.' : 'Quien cerró el folio no contó ni capturó en él.' }
    : { control: 'Segregación', estado: 'no_medido', texto: seg && !seg.medido ? seg.motivo : 'NO MEDIDO.' });
  const mu = rep?.controles.muestras;
  sem.push(mu?.medido
    ? { control: 'Muestras', estado: mu.valor.fallas === 0 ? 'verde' : 'amarillo', texto: `${plural(mu.valor.revisadas, 'renglón revisado', 'renglones revisados')} en ${plural(mu.valor.zonas, 'zona', 'zonas')}; ${plural(mu.valor.fallas, 'no coincidió', 'no coincidieron')}.` }
    : { control: 'Muestras', estado: 'no_medido', texto: mu && !mu.medido ? mu.motivo : 'NO MEDIDO.' });
  const cc = rep?.controles.con_causa;
  sem.push(cc?.medido
    ? { control: 'Causas', estado: cc.valor.pct >= 100 ? 'verde' : 'amarillo', texto: `${n(cc.valor.con_causa)} de ${n(cc.valor.con_diferencia)} diferencias con causa (${porciento(cc.valor.pct)}).` }
    : { control: 'Causas', estado: 'no_medido', texto: cc && !cc.medido ? cc.motivo : 'NO MEDIDO.' });
  sem.push(ajusteV
    ? { control: 'Acuse en Kepler', estado: ajusteV.terminado ? 'verde' : 'amarillo', texto: ajusteV.terminado ? 'Todos los documentos están capturados en Kepler con su folio.' : `Falta: ${ajusteV.falta.join('; ') || 'el acuse'}.` }
    : { control: 'Acuse en Kepler', estado: 'no_medido', texto: x.ajuste.ok ? 'NO MEDIDO.' : `NO MEDIDO: ${x.ajuste.error}.` });

  // ── Lo que se le pide a Dirección y las 3 acciones ──
  const pedidos: string[] = [];
  if (!cerrado) pedidos.push('Nada todavía: el folio no está cerrado; este informe es un avance.');
  if (aprobaciones.medido === false && cerrado) pedidos.push('Aprobar (segunda firma) el ajuste de este inventario.');
  if (x.es_prueba) pedidos.unshift('Nada: es un FOLIO DE PRUEBA. Sus documentos de ajuste no se capturan en Kepler.');
  else if (ajusteV && !ajusteV.terminado && cerrado) pedidos.push(`Que Contraloría capture y acuse en Kepler lo pendiente: ${ajusteV.falta.join('; ') || 'los documentos de ajuste'}.`);
  const hs = hallazgos.medido ? hallazgos.valor : [];
  const sinDueno = hs.filter((h) => h.estado !== 'cerrado' && !h.dueno && !h.dueno_user_id).length;
  if (sinDueno) pedidos.push(`Asignar dueño a ${plural(sinDueno, 'hallazgo abierto', 'hallazgos abiertos')}.`);
  const uAcc = 'Los 3 hallazgos abiertos de mayor impacto a costo sin IVA, con su dueño y fecha compromiso.';
  const abiertos = hs.filter((h) => h.estado !== 'cerrado').sort((a, b) => Math.abs(b.impacto_sin_iva ?? 0) - Math.abs(a.impacto_sin_iva ?? 0));
  const acciones: IndicadorICR<readonly Hallazgo[]> = !hallazgos.medido ? noMedido(hallazgos.motivo, uAcc)
    : abiertos.length ? medido(abiertos.slice(0, 3), uAcc) : noMedido('no hay hallazgos abiertos registrados: Prevención todavía no ha escrito el plan de acción', uAcc);

  // ── Conclusiones (una frase por sección, para quien no es técnico) ──
  const estimado = netaValor?.base !== 'ajuste_del_cierre';
  const c1 = !netaValor
    ? `El inventario de ${sucursal} todavía no tiene diferencia medida: ${dif.medido ? '' : dif.motivo}.`
    : `El inventario de ${sucursal}${fechaCorte ? ` al corte del ${fechaCorte}` : ''} ${estimado ? 'va' : 'cerró'} con una diferencia neta de ${pesos(netaValor.sin_iva)} a costo sin IVA` +
      `${netaValor.pct_del_inventario != null ? ` (${porciento(netaValor.pct_del_inventario, 2)} del inventario)` : ''}: ${netaValor.sin_iva < 0 ? 'faltó mercancía' : netaValor.sin_iva > 0 ? 'sobró mercancía' : 'cuadró'}` +
      `${estimado ? '; es un ESTIMADO, el folio no está cerrado' : ''}.`;
  const c2 = brutaValor
    ? `Sumando faltantes y sobrantes sin compensar, el registro estaba mal por ${pesos(brutaValor.sin_iva)} (diferencia bruta)` +
      (explicada.medido || explicada.parcial ? `; el ${porciento((valorO(explicada) as { pct: number }).pct)} tiene causa explicada` : '') +
      (desconocidos.length ? ` y ${pesos(redondear(desconocidos.reduce((s, v) => s + v.difValor, 0), 2))} es merma desconocida` : '') + '.'
    : 'La diferencia bruta no se pudo medir.';
  const c3 = `${cob.medido ? `Se cerraron ${n(cob.valor.cerradas)} de ${n(cob.valor.total)} ubicaciones` : 'La cobertura no se pudo medir'}; ` +
    `${ajusteV ? (ajusteV.terminado ? 'el ajuste ya está capturado en Kepler' : 'el ajuste todavía no está acusado en Kepler') : 'el estado del ajuste en Kepler no se pudo leer'}.`;

  const portada = {
    // `[ICR.Z.PRUEBA]` El rótulo va en el título: es lo primero que se lee y lo que viaja al imprimir.
    titulo: `${x.es_prueba ? 'FOLIO DE PRUEBA · ' : ''}Informe de inventario físico total · ${sucursal} · ${fechaCorte ?? 'sin fecha de corte'}`,
    sucursal: f?.sucursal ?? null,
    almacen: enc?.almacen ?? null,
    folio: f?.folio ?? null,
    corte_en: enc?.corte_en ?? null,
    corte_origen: enc?.corte_origen ?? 'sin_dato',
    metodo: 'Doble conteo ciego por ubicación; cuadre a cero con compuerta de cobertura (100 % de ubicaciones cerradas y acta firmada) antes de llevar a cero lo no encontrado.',
    estado: cerrado ? (x.es_prueba ? 'Cerrado · folio de prueba: no va a Kepler' : ajusteV?.terminado ? 'Cerrado · acusado en Kepler' : 'Cerrado · falta el acuse de Kepler') : `Abierto (${status ?? 'sin estado'}): cifras estimadas`,
    version: x.versiones.ok ? Math.max(1, ...x.versiones.datos.versiones.map((v) => v.version)) : 1,
    distribucion: PAPELES_DE_FIRMA.map((p) => ROTULO_DE_PAPEL[p]),
    clasificacion: 'Confidencial' as const,
    // Sólo cuando es de prueba: un informe real conserva su huella (las firmas ya puestas no cambian).
    ...(x.es_prueba ? { es_prueba: true } : {}),
  };

  const negPos = R.ok ? R.datos : [];
  const uRen = 'Productos del folio y cómo venían en el libro de Kepler al corte.';
  const renglones = R.ok
    ? medido({ renglones: negPos.length, con_libro_positivo: negPos.filter((r) => r.foto > 0).length, con_libro_negativo: negPos.filter((r) => r.foto < 0).length, fuera_del_libro: negPos.filter((r) => r.foto === 0).length }, uRen)
    : fallo<{ renglones: number; con_libro_positivo: number; con_libro_negativo: number; fuera_del_libro: number }>(R, uRen);
  const uExc = 'Lo que quedó fuera del recorrido, declarado antes del cero: tránsito, camionetas de ruta y mercancía de terceros (consignación). La mercancía NO VENDIBLE apartada no tiene registro en el sistema.';
  const exclusiones = dePieza(x.exclusiones, uExc, (e) => (e.length ? medido(e, uExc) : noMedido('nadie declaró lo que está fuera del recorrido (tránsito, camionetas, terceros)', uExc)));
  const uTr = 'Documentos de traspaso en camino al corte, hacia o desde la sucursal (candidatos del folio, agente E).';
  const transito = dePieza(x.ajuste, uTr, (a) => (a.documentos_candidatos == null ? noMedido('la vista de documentos del corte no existe en esta base', uTr) : medido(a.documentos_candidatos.length, uTr)));

  const anexDifU = 'Todas las diferencias por producto, con su causa, qué se hace, clase de merma, categoría y familia de Kepler. Cada una abre su rastro.';
  const anexDif = difProd.medido || listaDif.length
    ? (() => {
        const claseItem = new Map<string, ClaseDeMerma | null>();
        for (const v of vs) { const c = claseDe(v); claseItem.set(v.r.item_id ?? '', c === 'sin_causa' || c === 'sin_clase' ? null : c); }
        const lista = listaDif.map((d) => {
          const k = categoriaDe(d.item_id);
          const c = d.causa_code ? clases[d.causa_code] ?? null : null;
          return { ...d, clase: claseItem.get(d.item_id) ?? c, departamento: limpio(k?.departamento), categoria: limpio(k?.categoria), familia: limpio(k?.familia) };
        });
        return difProd.medido ? medido(lista, anexDifU) : noMedido((difProd as { motivo: string }).motivo, anexDifU, lista);
      })()
    : noMedido(difProd.medido ? 'sin diferencias' : difProd.motivo, anexDifU);
  const uActas = 'Actas de cobertura firmadas por vuelta (la compuerta del cero).';

  const resultado: Omit<ContenidoDelInforme, 'no_medido'> = {
    count_id: countId,
    portada,
    resumen: {
      conclusion: [c1, c2, c3],
      libro_sin_iva: libro,
      contado_sin_iva: contado,
      neta,
      pct_de_la_venta: pctVenta,
      bruta,
      bruta_explicada: explicada,
      exactitud: ind.exactitud,
      linea_base: ind.linea_base,
      semaforo: sem,
      pedidos_a_direccion: pedidos,
      acciones_principales: acciones,
    },
    alcance: {
      conclusion: cob.medido
        ? `Se recorrieron ${n(cob.valor.cerradas)} de ${n(cob.valor.total)} ubicaciones del mapa (${porciento(cob.valor.pct)})${R.ok ? ` y ${plural(negPos.length, 'producto', 'productos')} del libro` : ''}.`
        : `La cobertura de ubicaciones no se pudo medir: ${cob.motivo}.`,
      cobertura: ind.cobertura,
      renglones,
      equipo: rep?.conteo ?? noMedido('no hay reporte del folio', 'Personas y horas del conteo.'),
      metodo: [
        'Corte: foto del libro de Kepler a la hora de corte, con negativos; los documentos posteriores no mueven la foto.',
        'Conteo ciego: quien cuenta no ve lo que dice Kepler.',
        'Dos vueltas por ubicación, con personas distintas; las diferencias se recuentan con otra persona.',
        'Cuadre a cero: lo no encontrado pasa a cero sólo con el 100 % de ubicaciones cerradas y el acta de cobertura firmada.',
        'Cada diferencia lleva una causa del catálogo; la causa decide si se ajusta en Kepler o se captura el documento que falta.',
      ],
      exclusiones,
      contado_fuera_del_ajuste: fueraDelAjuste,
      documentos_en_transito: transito,
    },
    libro_al_conteo: {
      conclusion: cascadaV
        ? `Del libro (${pesos(cascadaV.libro_sin_iva)}) a lo contado (${pesos(cascadaV.contado_sin_iva)}), a costo sin IVA; cada barra es una causa.`
        : 'El puente del libro al conteo no se pudo medir.',
      puente: cascada,
      por_departamento: porCategoria,
      por_area: porArea,
    },
    merma: {
      conclusion: porClase.medido
        ? (() => {
            const t = (c: ClaseDeMerma) => porClase.valor.find((f2) => f2.grupo === ROTULO_DE_CLASE[c])?.neta_sin_iva ?? 0;
            return `Merma conocida ${pesos(t('conocida'))}, merma desconocida ${pesos(t('desconocida'))} y errores administrativos ${pesos(t('administrativa'))}, a costo sin IVA (neta de cada una).`;
          })()
        : 'La merma por clase no se pudo medir.',
      por_clase: porClase,
      merma_conocida_por_ubicacion: mermaConocidaUbic,
      desconocida_por_categoria: descPorCat,
      desconocida_por_familia: descPorFam,
      promociones_con_existencia: promociones,
      codigos_por_corregir: codigos,
      top_20: top20,
      riesgo_alto_costo: altoCosto,
      riesgo_faltante_repetido: repetido,
      riesgo_sin_venta: sinVenta,
      riesgo_tamano_chico: tamanoChico,
      administrativos,
    },
    hallazgos: {
      conclusion: hallazgos.medido
        ? hallazgos.valor.length
          ? `${plural(hallazgos.valor.length, 'hallazgo', 'hallazgos')}; ${plural(abiertos.length, 'sigue abierto', 'siguen abiertos')}.`
          : 'Todavía no hay hallazgos registrados.'
        : `Los hallazgos no se pudieron leer: ${hallazgos.motivo}.`,
      hallazgos,
      expedientes,
      editable: x.hallazgos.ok && !ultimaFirmada,
    },
    calidad: {
      conclusion: cob.medido
        ? `${cob.valor.pct >= 100 ? 'Se cerró todo el mapa' : `Faltan ${n(cob.valor.total - cob.valor.cerradas)} ubicaciones por cerrar`}; ${recuentos.medido ? `${plural(recuentos.valor.enviados, 'recuento', 'recuentos')} con otra persona` : 'sin recuentos registrados'}.`
        : 'La calidad del conteo no se pudo medir por completo.',
      cobertura: ind.cobertura,
      muestras: rep?.controles.muestras ?? noMedido('no hay reporte del folio', 'Muestras.'),
      cambio_entre_vueltas: ind.cambio_entre_vueltas,
      recuentos,
      pasan_a_cero: ind.pasan_a_cero,
      pasados_a_cero_tras_recuento: rep?.pasados_a_cero_tras_recuento ?? noMedido('no hay reporte del folio', 'Pasados a cero.'),
      sobrantes,
      negativos_a_lo_contado: rep?.negativos_a_lo_contado ?? noMedido('no hay reporte del folio', 'Negativos.'),
      con_causa: rep?.controles.con_causa ?? noMedido('no hay reporte del folio', 'Diferencias con causa.'),
      actas_firmadas: rep?.controles.actas_firmadas ?? noMedido('no hay reporte del folio', 'Actas.'),
      segregacion: rep?.controles.segregacion ?? noMedido('no hay reporte del folio', 'Segregación.'),
      horas_corte_a_ajuste: horasCorteAAjuste,
      tipos_cambiados_despues_del_corte: cambiados,
    },
    productividad: {
      conclusion: ind.ritmo.medido
        ? `La cuadrilla capturó ${n(ind.ritmo.valor.mediana)} productos por hora por persona (mediana)${ind.cuadrilla.medido ? `; para la siguiente sucursal se recomiendan ${plural(ind.cuadrilla.valor.personas, 'persona', 'personas')} por vuelta de ${ind.cuadrilla.valor.horas} h` : ''}.`
        : `El ritmo de la cuadrilla no se pudo medir: ${ind.ritmo.motivo}.`,
      ritmo: ind.ritmo,
      tiempo_por_ubicacion: ind.tiempo_por_ubicacion,
      intervenciones: ind.intervenciones,
      cuadrilla: ind.cuadrilla,
    },
    registro: {
      conclusion: ajusteV
        ? `El ajuste a Kepler es de ${pesos(ajusteV.neto_sin_iva)} neto a costo sin IVA (entradas ${pesos(ajusteV.bruto.entradas_sin_iva)}, salidas ${pesos(ajusteV.bruto.salidas_sin_iva)}); ${ajusteV.terminado ? 'ya está acusado' : 'falta el acuse'}.`
        : `El registro contable no se pudo leer${x.ajuste.ok ? '' : `: ${x.ajuste.error}`}.`,
      lotes,
      neto_sin_iva: netoE,
      bruto: brutoE,
      se_resuelve_capturando: porCapturar,
      aprobaciones,
      productos_sin_costo: sinCostoE,
      terminado,
      nota_fiscal:
        'Merma (con causa y evidencia: caducado, dañado) contra faltante (sin explicar): su tratamiento fiscal se valida con el asesor antes de deducir. Un faltante sin explicar puede presumirse ingreso (CFF art. 55, fr. III c).',
    },
    comparativo: {
      conclusion: anterior.medido
        ? `En el inventario anterior (${anterior.valor.fecha}) la diferencia neta fue ${pesos(anterior.valor.neta_sin_iva)} y la bruta ${pesos(anterior.valor.bruta_sin_iva)}, a costo sin IVA.`
        : `No hay contra qué comparar: ${anterior.motivo}.`,
      anterior,
      otras_sucursales: otras,
      referencia_externa: {
        merma_pct_de_venta: 1.6,
        fuente: 'NRF, Estados Unidos, año fiscal 2022 (ANTAD México: 1.64 %, año fiscal 2018)',
        advertencia: 'La referencia está a PRECIO DE VENTA y la de este informe a COSTO: no se comparan directamente. Sirve de orden de magnitud; la meta es la tendencia propia.',
      },
    },
    anexos: {
      diferencias: anexDif,
      actas_de_cobertura: dePieza(x.actas, uActas, (a) => (a.length ? medido(a, uActas) : noMedido('nadie ha firmado el acta de cobertura de este folio', uActas))),
      definiciones: DEFINICIONES,
    },
  };
  const conVersion = { ...resultado, version: noMedido<VersionDelInforme>('', ''), lectura: { ok: true as const, leido_en: '' } } as Omit<InformeDelInventario, 'no_medido'>;
  const noMed = listarNoMedido(conVersion).filter((m) => m.seccion !== 'Versión');
  return { ...resultado, no_medido: noMed };
}

/**
 * Lo contado por tipo de ubicación (agente M), valuado con el costo de cada renglón (el de G). Por renglón se
 * toma su ÚLTIMA vuelta con capturas (la que decide lo contado). Sólo los tipos de `tipos`.
 */
export function filasPorUbicacion(
  c: CountedByClass,
  costoPorItem: ReadonlyMap<string, number | null>,
  tipos: readonly string[],
): FilaPorUbicacion[] {
  if (!c.medido) return [];
  const ultima = new Map<string, string>();
  for (const p of c.partes) { const u = ultima.get(p.item_id); if (!u || p.slot > u) ultima.set(p.item_id, p.slot); }
  const acc = new Map<string, { items: Set<string>; valor: number; conValor: boolean; sinCosto: Set<string> }>();
  for (const p of c.partes) {
    if (!p.inventory_class || !tipos.includes(p.inventory_class) || ultima.get(p.item_id) !== p.slot || p.cantidad === 0) continue;
    const a = acc.get(p.inventory_class) ?? { items: new Set<string>(), valor: 0, conValor: false, sinCosto: new Set<string>() };
    a.items.add(p.item_id);
    const costo = costoPorItem.get(p.item_id);
    if (costo == null) a.sinCosto.add(p.item_id);
    else { a.valor += p.cantidad * costo; a.conValor = true; }
    acc.set(p.inventory_class, a);
  }
  return tipos.filter((t) => acc.has(t)).map((t) => {
    const a = acc.get(t) as { items: Set<string>; valor: number; conValor: boolean; sinCosto: Set<string> };
    const info = INVENTORY_CLASSES.find((k) => k.key === t);
    return { tipo: t, rotulo: info?.label ?? t, que_pasa: info?.que_pasa ?? '', productos: a.items.size, valor_sin_iva: a.conValor ? redondear(a.valor, 2) : null, productos_sin_costo: a.sinCosto.size };
  });
}

type ResumenPct = IndicadorICR<{ pct: number; base: 'costo_de_lo_vendido' | 'venta_sin_impuestos'; venta: VentaDelPeriodo }>;

/**
 * Neto de los documentos de E de la sección `folio` (entradas − salidas, a costo sin IVA). `null` = no se
 * puede comparar: sin resumen, sin lotes, o con contraajustes (el neto ya no es el del cierre).
 */
export function netoDeLosLotesDelFolio(a: AjusteResumen | null): number | null {
  if (!a) return null;
  const ls = a.lotes.filter((l) => l.seccion === 'folio');
  if (!ls.length || a.lotes.some((l) => l.contraajuste_de != null || l.estado === 'contraajustado')) return null;
  // `[ICR.8E.34]` Con salida y entrada, sus documentos incluyen lo que salió y revisa Prevención: el del cierre viene aparte.
  if (a.forma === 'salida_y_entrada') return a.neto_del_cierre_sin_iva ?? null;
  return redondear(ls.reduce((s, l) => s + (l.documento === 'N-A-30' ? 1 : -1) * l.importe_sin_iva, 0), 2);
}
