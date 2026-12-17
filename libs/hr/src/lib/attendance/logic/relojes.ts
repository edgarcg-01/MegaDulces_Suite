/**
 * Fase RH · `[RH.1.2]` — reglas puras de los relojes: el semáforo y el nombre que acepta el equipo.
 */

/** No es un equipo: agrupa lo que Mega Talento tenía sin reloj de origen (ver la carga única). */
export const PREFIJO_RELOJ_DESCONOCIDO = 'MT-SIN-RELOJ-';
export const esRelojDesconocido = (serie: string | null | undefined): boolean =>
  String(serie || '').startsWith(PREFIJO_RELOJ_DESCONOCIDO);

/**
 * El nombre como lo acepta el reloj: un ZKTeco MB360/MB160 con firmware 6.60 guarda 24 BYTES
 * ASCII. Una «Ñ» o una «á» salen como basura en la pantalla del equipo, así que se quitan aquí
 * —donde RH lo ve antes de confirmar— y no en silencio en el agente. 23 y no 24: queda el cero
 * final. Copia de `nombreParaReloj` de Mega Talento (`reloj-comandos.ts`).
 */
export function nombreParaReloj(t: unknown): string {
  return String(t || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .-]/g, '')
    .replace(/\s+/g, ' ').trim()
    .slice(0, 23).trim();
}

export type Semaforo = 'ok' | 'atrasado' | 'mudo' | 'pendiente';

/** Sin señal por 2 h o más = rojo; menos de 10 min = verde. Los umbrales de Mega Talento. */
export const MUDO_SEG = 2 * 60 * 60;
export const OK_SEG = 10 * 60;
/**
 * `[RH.31.2]` Con ERROR (el lector vive y el reloj no contesta), rojo desde los 30 min sin una lectura buena, no desde
 * las 2 h. El reloj de PH estuvo caído 15 h el 15-dic y nadie se enteró: dos horas en amarillo se leen como «va
 * atrasado», no como «está caído». Sin error sigue la regla de Mega Talento (2 h): ahí no hay prueba de que esté caído.
 */
export const CAIDO_SEG = 30 * 60;

/**
 * REGLA DE PRODUCTO (de Mega Talento): la pantalla nunca debe parecer al día cuando no lo está.
 * Falta de dato ≠ falta del empleado, pero el atraso tiene que VERSE. Sin señal nunca = mudo.
 *
 * `[RH.13.1]` Un latido CON error prueba que el LECTOR está vivo, no que el reloj entregue: el agente lo
 * manda en cada reintento cuando no alcanza al equipo (`reloj.js`: descubrir, abrir sesión, backfill).
 * Antes se medía sólo `last_seen_at`, que esos latidos refrescan, y un reloj caído desde las 11:40 salía
 * VERDE a las 16:10 (sucursal PH, 11-nov-2026, con 23 faltas en el reporte de ese día). Con error, la edad
 * que cuenta es la de la última LECTURA buena (`last_sync_at`), y el reloj nunca sale verde.
 */
export function semaforoReloj(r: {
  pendiente: boolean;
  segundosSinSenal: number | null;
  /** El error que reportó el lector en su último latido; vacío o null = la última lectura salió bien. */
  error?: string | null;
  /** Segundos desde la última lectura BUENA del reloj (`last_sync_at`); null = nunca se leyó. */
  segundosSinLectura?: number | null;
}): Semaforo {
  if (r.pendiente) return 'pendiente';
  const conError = !!String(r.error ?? '').trim();
  const edad = conError ? (r.segundosSinLectura ?? null) : r.segundosSinSenal;
  if (edad == null || edad >= (conError ? CAIDO_SEG : MUDO_SEG)) return 'mudo';
  if (conError) return 'atrasado';
  return edad < OK_SEG ? 'ok' : 'atrasado';
}

/** Tras estos intentos fallidos una orden se queda en `error` y deja de reintentarse. */
export const MAX_INTENTOS_ORDEN = 3;

export type Orden = 'borrar' | 'renombrar' | 'restaurar';
export type EstadoOrden = 'pendiente' | 'enviado' | 'hecho' | 'error' | 'cancelado';

/** El estado de una orden después de que el agente reporta un intento. */
export function estadoTrasIntento(reporte: 'hecho' | 'error', intentosPrevios: number): EstadoOrden {
  if (reporte === 'hecho') return 'hecho';
  return intentosPrevios + 1 >= MAX_INTENTOS_ORDEN ? 'error' : 'pendiente';
}

/**
 * `[RH.31.7]` El nombre que el reloj TIENE, según el respaldo que el agente leyó antes de tocarlo (`escritura.js`:
 * `respaldoDe` → `{ uid, userId, nombre, … }`). Null si no hay respaldo o no trae nombre: no se adivina.
 */
export function nombreDelRespaldo(respaldo: unknown): string | null {
  if (!respaldo || typeof respaldo !== 'object') return null;
  const n = String((respaldo as { nombre?: unknown }).nombre ?? '').replace(/\u0000/g, '').trim();
  return n || null;
}

/** Lo que entiende el agente de Mega Talento (`escritura.js`): `<orden>_usuario`. */
export const tipoParaAgente = (o: Orden): string => `${o}_usuario`;

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
// `[RH.26.1]` EL RELOJ CON LA FECHA CORRIDA — se mide con lo que ya está guardado, sin preguntarle nada al equipo.
//
// Caso que lo pidió (medido en prod el 2026-12-04): el reloj de Zamora Catedral no cambió de fecha a medianoche dos
// veces (noches del 23 y del 26 de noviembre). Desde el 24-nov sus checadas llegaron con 24 h de atraso y desde el
// 27-nov con 48 h: 318 checadas en el día equivocado, y un «domingo 29» con 13 personas que en realidad era el
// martes 1-dic. Nadie lo vio porque el desfase guardado era inútil (ver `horaRelojFresca`, `[RH.26.2]`).
//
// El testigo es la LLEGADA: desde `[RH.1.3]` el reloj avisa cada checada al instante, así que la hora en que llega a
// la Suite (`imported_at`) menos la hora que dice el reloj (`punched_at`) es el atraso del equipo. Por día de
// llegada se toma el valor MÁS CERCANO A CERO: con el reloj bien, una sola checada en vivo lo deja en segundos
// aunque ese día también lleguen rezagadas; con la fecha corrida, TODAS llegan con el atraso encima.
//
// Sólo cuenta un número ENTERO de días (±10 min): es la firma de una fecha mal puesta. Un día cuyas checadas
// llegaron todas tarde (reloj sin red y luego respaldo) da horas sueltas —medido: CEDIS 22.82 h el 29-nov, RD
// 1.05 h el 30-nov— y eso no es fecha corrida. La hora corrida por minutos la cuida el desfase (`desfaseTexto`).
// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Un día de llegada de un reloj: cuántas checadas llegaron y su atraso más cercano a cero (s; + = reloj atrás). */
export interface AtrasoDeLlegada {
  /** 'YYYY-MM-DD', día (México) en que llegaron a la Suite. */
  dia: string;
  checadas: number;
  atrasoSeg: number;
}

/** Un tramo de días seguidos con la fecha del reloj corrida el mismo número de días. */
export interface PeriodoFechaCorrida {
  /** Días que la fecha del reloj va ATRÁS del día real (negativo = adelante). Nunca 0. */
  dias: number;
  /** Primer y último día REAL (de llegada) del tramo, 'YYYY-MM-DD'. */
  desde: string;
  hasta: string;
  /** true = es el último día medido del reloj: la fecha sigue corrida. */
  vigente: boolean;
}

export const TOLERANCIA_DIA_ENTERO_SEG = 10 * 60;
/** Con menos checadas en un día no se juzga: el día no rompe ni abre un tramo. */
export const MIN_CHECADAS_DIA = 3;
export const DIA_SEG = 86_400;

/** Cuántos días enteros va corrida la fecha (+ atrás, − adelante); 0 si el atraso no es un número entero de días. */
export function diasCorridos(atrasoSeg: number): number {
  if (!Number.isFinite(atrasoSeg)) return 0;
  const dias = Math.round(atrasoSeg / DIA_SEG);
  if (dias === 0) return 0;
  return Math.abs(atrasoSeg - dias * DIA_SEG) <= TOLERANCIA_DIA_ENTERO_SEG ? dias : 0;
}

/**
 * Los tramos con la fecha corrida, de los días de llegada de UN reloj. Un día medido con la fecha bien cierra el
 * tramo; los días sin dato suficiente (tienda cerrada, < `MIN_CHECADAS_DIA`) no lo cortan.
 */
export function periodosFechaCorrida(dias: AtrasoDeLlegada[]): PeriodoFechaCorrida[] {
  const medidos = dias.filter((d) => d.checadas >= MIN_CHECADAS_DIA).sort((a, b) => a.dia.localeCompare(b.dia));
  const out: PeriodoFechaCorrida[] = [];
  let actual: PeriodoFechaCorrida | null = null;
  for (const d of medidos) {
    const n = diasCorridos(d.atrasoSeg);
    if (n !== 0 && actual && actual.dias === n) { actual.hasta = d.dia; continue; }
    if (actual) out.push(actual);
    actual = n !== 0 ? { dias: n, desde: d.dia, hasta: d.dia, vigente: false } : null;
  }
  if (actual) out.push(actual);
  const ultimo = medidos.length ? medidos[medidos.length - 1].dia : null;
  for (const p of out) p.vigente = p.hasta === ultimo;
  return out;
}
