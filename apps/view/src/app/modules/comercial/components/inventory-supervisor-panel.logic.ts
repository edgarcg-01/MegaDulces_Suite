/**
 * `[ICR.Z1.6]` La lógica pura del panel del supervisor (sin Angular, para probarla sola).
 *
 * Todo lo que la pantalla DERIVA de la cola y de la compuerta vive aquí: el estado de cada anaquel
 * (con texto, nunca sólo color), el avance por vuelta en UBICACIONES (no en productos: es la cifra
 * que firma el acta), «la vuelta 1 terminó» y qué ve cada quien según su zona.
 */

/** Minutos sin capturar a partir de los cuales una persona está «detenida» (PM, 2026-12-02). */
export const MINUTOS_DETENIDO = 15;

/** Un renglón del tablero de la cola (`GET …/rack/board`), lo que este panel usa. */
export interface FilaDeCola {
  aisle_id: string | null;
  code: string;
  pass: number;
  status: string;
  holder: { user_id: string; name: string } | null;
  taken_at: string | null;
  minutos_tomado: number | null;
  minutos_sin_capturar: number | null;
  productos_capturados: number;
  closed_empty?: boolean | null;
}

export type EstadoAnaquel =
  | 'sin_empezar'
  | 'v1_en_curso'
  | 'v1_cerrada'
  | 'v2_en_curso'
  | 'v2_cerrada'
  | 'vacio_confirmado'
  | 'detenido';

/** El texto de cada estado: el color nunca va solo. */
export const TEXTO_ESTADO: Readonly<Record<EstadoAnaquel, string>> = {
  sin_empezar: 'Sin empezar',
  v1_en_curso: 'Vuelta 1 en curso',
  v1_cerrada: 'Vuelta 1 cerrada',
  v2_en_curso: 'Vuelta 2 en curso',
  v2_cerrada: 'Vuelta 2 cerrada',
  vacio_confirmado: 'Vacío confirmado',
  detenido: 'Detenido',
};

/** Orden de la leyenda y de la barra apilada. */
export const ORDEN_ESTADOS: readonly EstadoAnaquel[] = [
  'detenido',
  'sin_empezar',
  'v1_en_curso',
  'v1_cerrada',
  'v2_en_curso',
  'v2_cerrada',
  'vacio_confirmado',
];

/** Una fila tomada está detenida si lleva más de 15 min sin capturar (o sin capturar nada desde que la tomó). */
export function filaDetenida(f: Pick<FilaDeCola, 'status' | 'minutos_sin_capturar' | 'minutos_tomado'>): boolean {
  if (f.status !== 'taken') return false;
  const silencio = f.minutos_sin_capturar ?? f.minutos_tomado;
  return silencio != null && silencio > MINUTOS_DETENIDO;
}

/** El estado de UN anaquel a partir de todas sus filas de la cola (todas las vueltas). */
export function estadoDelAnaquel(filas: readonly FilaDeCola[]): EstadoAnaquel {
  if (filas.some(filaDetenida)) return 'detenido';
  const v1 = filas.find((f) => f.pass === 1);
  const v2 = filas.find((f) => f.pass === 2);
  if (v2?.status === 'taken') return 'v2_en_curso';
  if (v2?.status === 'done') return v2.closed_empty === true ? 'vacio_confirmado' : 'v2_cerrada';
  if (v1?.status === 'taken') return 'v1_en_curso';
  if (v1?.status === 'done') return v1.closed_empty === true ? 'vacio_confirmado' : 'v1_cerrada';
  return 'sin_empezar';
}

export interface AnaquelDelMapa {
  id: string | null;
  codigo: string;
  zona: string;
  estado: EstadoAnaquel;
  /** Quién lo tiene ahora (cualquier vuelta). */
  quien: string | null;
  minutos_sin_capturar: number | null;
}

/**
 * Los anaqueles del mapa con su estado. El universo es el MAPA (la compuerta), no la cola: un
 * anaquel que nunca entró a la cola existe y sale «sin empezar». El montón «sin rack» se agrega
 * sólo si está en la cola.
 */
export function anaquelesDelMapa(
  mapa: readonly { id: string; codigo: string; zona: string }[],
  cola: readonly FilaDeCola[],
): AnaquelDelMapa[] {
  const porId = new Map<string | null, FilaDeCola[]>();
  for (const f of cola) porId.set(f.aisle_id, [...(porId.get(f.aisle_id) ?? []), f]);
  const fila = (id: string | null, codigo: string, zona: string): AnaquelDelMapa => {
    const fs = porId.get(id) ?? [];
    const tomada = fs.find((f) => f.status === 'taken');
    return {
      id,
      codigo,
      zona,
      estado: estadoDelAnaquel(fs),
      quien: tomada?.holder?.name ?? null,
      minutos_sin_capturar: tomada ? (tomada.minutos_sin_capturar ?? tomada.minutos_tomado) : null,
    };
  };
  const out = mapa.map((m) => fila(m.id, m.codigo, m.zona));
  if (porId.has(null)) out.push(fila(null, 'Sin rack', '-'));
  return out;
}

/** ¿Este renglón es de las zonas que ve la persona? `zonas: null` = todas. Sin zona conocida, se muestra. */
export function enMisZonas(zonasDelRenglon: readonly string[] | undefined, zonas: readonly string[] | null): boolean {
  if (!zonas) return true;
  if (!zonasDelRenglon || zonasDelRenglon.length === 0) return true;
  return zonasDelRenglon.some((z) => zonas.includes(z));
}

export interface AvanceDeVuelta {
  vuelta: 1 | 2;
  cerradas: number;
  /** Ubicaciones que tienen esa vuelta (la vuelta 2 nace por anaquel). */
  de: number;
}

/** Ubicaciones cerradas por vuelta, sobre los anaqueles que se ven (filtrados por zona). */
export function avancePorVuelta(cola: readonly FilaDeCola[], ids: ReadonlySet<string | null>, totalMapa: number): AvanceDeVuelta[] {
  const v1 = cola.filter((f) => f.pass === 1 && ids.has(f.aisle_id));
  const v2 = cola.filter((f) => f.pass === 2 && ids.has(f.aisle_id));
  return [
    // Vuelta 1: el universo es el mapa entero (lo que no entró a la cola también falta).
    { vuelta: 1, cerradas: v1.filter((f) => f.status === 'done').length, de: Math.max(totalMapa, v1.length) },
    { vuelta: 2, cerradas: v2.filter((f) => f.status === 'done').length, de: v2.length },
  ];
}

/**
 * «La vuelta 1 terminó» (dato para el turno de comida): todas las ubicaciones del mapa que se ven
 * tienen su vuelta 1 cerrada. ⛔ Un mapa vacío no «terminó»: no hay nada que decir.
 */
export function vueltaUnoTermino(anaqueles: readonly AnaquelDelMapa[], cola: readonly FilaDeCola[]): boolean {
  if (anaqueles.length === 0) return false;
  return anaqueles.every((a) => cola.some((f) => f.aisle_id === a.id && f.pass === 1 && f.status === 'done'));
}

/** Cuántos anaqueles hay por estado (para la barra apilada y su leyenda en texto). */
export function conteoPorEstado(anaqueles: readonly AnaquelDelMapa[]): { estado: EstadoAnaquel; n: number }[] {
  return ORDEN_ESTADOS.map((estado) => ({ estado, n: anaqueles.filter((a) => a.estado === estado).length })).filter((x) => x.n > 0);
}

/** «hace 3 min» / «hace 40 s» para la hora de «al día». */
export function haceCuanto(iso: string | null, ahora: number): string {
  if (!iso) return 'sin dato';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'sin dato';
  const s = Math.max(0, Math.round((ahora - t) / 1000));
  return s < 60 ? `hace ${s} s` : `hace ${Math.round(s / 60)} min`;
}

export const ROTULO_ZONA = (z: string): string => (z === 'T' ? 'Tienda' : z === 'B' ? 'Bodega' : z === '-' ? 'Sin zona' : z);
