/**
 * `[PQ.112.12]` La caja tiene número — la etiqueta horizontal de la recepción por escaneo en CEDIS (anexo R §9b,
 * DR18 y DR21–DR23, firmadas por Edgar el 2026-12-15).
 *
 * Una etiqueta por caja física, con su número único de 10 dígitos (`commercial.receiving_boxes.numero`). La lee
 * quien acomoda, de lejos y de un vistazo:
 *
 *   ┌────────────────────────────────────────────┐
 *   │ C06001      [CAD AGO 27]                 4 │   clave · caducidad en negativo · consecutivo
 *   │ ║║│║║│║│║║│║║║│║│║║│║║║│║                   │   el número, CODE128C a 3 puntos por módulo
 *   │ 4000004716          CEDIS · OC X-A-35 4512 │
 *   │ 40 PZA                    [REC DIC 26] 348-26 │   contenido · mes de recepción en recuadro · fecha Kepler
 *   │ PALETA DE CAJETA 40 PZ CON CHILE Y TAMAR…   │   el nombre completo, la letra se achica
 *   └────────────────────────────────────────────┘
 *
 * El COLOR no se imprime: lo pone el rollo (térmica directa, sólo negro). El rollo es el del **mes de llegada**
 * (DR23, el cartel del andén): la Suite dice cuál debe estar puesto y avisa al cambiar de mes.
 *
 * Funciones puras: las usa el servidor al registrar las cajas y la plantilla al dibujar. Sin `Date.now()` adentro:
 * el día lo pasa quien llama, calculado en la Ciudad de México.
 */

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'] as const;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2027-08-31` → `AGO 27`. `null` si no es un día válido. La caducidad se lee por mes: así la dice el empaque. */
export function mesCorto(dia: string | null | undefined): string | null {
  const m = DIA.exec(String(dia ?? '').trim());
  if (!m) return null;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return null;
  return `${MESES[mes - 1]} ${m[1].slice(-2)}`;
}

/** Un renglón de `commercial.label_roll_colors`: el color del rollo de un mes, con su vigencia. */
export interface ColorDeRollo {
  mes: number;
  color: string;
  hex: string;
  /** `AAAA-MM-DD` */
  vigente_desde: string;
  /** `AAAA-MM-DD` o `null` (sigue vigente). Excluyente. */
  vigente_hasta: string | null;
}

/**
 * El rollo que corresponde a un día de llegada: el color de ese mes vigente ese día. Si dos renglones valen el mismo
 * día, gana el más reciente. `null` si la regla no cubre ese día — y entonces la pantalla lo dice, no adivina.
 */
export function colorDelRollo(colores: readonly ColorDeRollo[], diaLlegada: string): ColorDeRollo | null {
  const m = DIA.exec(String(diaLlegada ?? '').trim());
  if (!m) return null;
  const mes = Number(m[2]);
  const dia = m[0];
  const vigentes = colores
    .filter((c) => Number(c.mes) === mes && c.vigente_desde <= dia && (c.vigente_hasta == null || dia < c.vigente_hasta))
    .sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1));
  return vigentes[0] ?? null;
}

/** Lo que el servidor guarda de una caja, y con lo que se arma su etiqueta. */
export interface CajaRecepcion {
  /** 10 dígitos, como texto (el `bigint` de Postgres llega como texto). */
  numero: string;
  sku: string;
  nombre: string | null;
  /** Piezas (en la unidad base) por caja. */
  uxc: number;
  unidad_base: string;
  consecutivo: number;
  /** `AAAA-MM-DD` o `null` si el producto no lleva caducidad. */
  caducidad: string | null;
  /** `AAAA-MM-DD`, en la Ciudad de México. */
  dia_recepcion: string;
  sucursal_nombre: string | null;
  oc_folio: string | null;
}

/** Lo que dibuja la plantilla. Todo texto ya armado: la plantilla no decide nada. */
export interface EtiquetaCajaRecepcion {
  numero: string;
  /** `C06001`: la etiqueta de caja que ya se usa en el piso. */
  clave: string;
  /** `4` */
  consecutivo: string;
  /** `AGO 27`, o `null`: sin caducidad no se imprime el bloque (no se inventa una fecha). */
  caducidad: string | null;
  /** `DIC 26`: el mes de recepción, que es el del color del rollo. */
  recepcion: string;
  /** `348-26`: la fecha como la imprime Kepler, para quien todavía la busca. */
  fecha: string;
  /** `40 PZA` */
  contenido: string;
  /** `CEDIS · OC X-A-35 0004512` */
  origen: string;
  nombre: string;
}

/** La fecha de Kepler (`día del año-año`) de un día ya calculado en la Ciudad de México. */
export function fechaKeplerDeDia(dia: string): string | null {
  const m = DIA.exec(String(dia ?? '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const doy = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000);
  return `${doy}-${m[1].slice(-2)}`;
}

/** Piezas sin ceros de sobra: `40` → `40`, `2.5` → `2.5`. */
const cantidad = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

export function etiquetaDeCaja(c: CajaRecepcion): EtiquetaCajaRecepcion {
  const clave = String(c.sku ?? '').trim();
  const origen = [c.sucursal_nombre?.trim(), c.oc_folio?.trim() ? `OC ${c.oc_folio.trim()}` : null].filter(Boolean).join(' · ');
  return {
    numero: String(c.numero),
    clave: `C${clave}`,
    consecutivo: String(c.consecutivo),
    caducidad: mesCorto(c.caducidad),
    recepcion: mesCorto(c.dia_recepcion) ?? '',
    fecha: fechaKeplerDeDia(c.dia_recepcion) ?? '',
    contenido: `${cantidad(Number(c.uxc))} ${String(c.unidad_base ?? '').trim()}`.trim(),
    origen,
    nombre: String(c.nombre ?? '').trim() || clave,
  };
}
