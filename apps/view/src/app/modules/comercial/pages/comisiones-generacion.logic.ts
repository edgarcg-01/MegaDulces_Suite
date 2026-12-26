/**
 * `[RD.C3.15]` Cómo se lee en la quincena lo que generó la autorización: una solicitud de gasto por zona y tipo,
 * pedida y firmada por la Suite, o sin generar con su motivo (la teclea Prevención). Funciones puras.
 */

export type EstadoGeneracionRD = 'pendiente' | 'procesando' | 'creada' | 'no_generada' | 'fallo';

export interface SolicitudGeneradaRD {
  id: string;
  group_key: string;
  sucursal: string | null;
  project_code: string | null;
  department_code: string | null;
  total: number;
  renglones: number;
  status: EstadoGeneracionRD;
  motivo: string | null;
  expense_proof_id: string | null;
  folio_solicitud: string | null;
  kepler_request_status: string | null;
  attempts: number;
  updated_at: string;
  hace_min: number;
}

export interface GeneracionRD {
  run_id: string;
  genera: boolean;
  solicitudes: SolicitudGeneradaRD[];
}

export type Tono = 'success' | 'warn' | 'danger' | 'secondary' | 'info';

/** Un `procesando` más viejo que esto ya no lo procesa nadie (la API se reinició): el mismo umbral que el servidor. */
const MINUTOS_VENCIDO = 10;

/** `Padre Hidalgo|vecinal` → «Padre Hidalgo · vecinal». */
export function rotuloGrupo(groupKey: string): string {
  const [zona, familia] = groupKey.split('|');
  return `${zona} · ${familia === 'vecinal' ? 'vecinal' : 'ruta directa'}`;
}

/** Qué pasó con la solicitud, en palabras, y su tono. Kepler habla con las mismas palabras que Aprobación de gastos. */
export function estadoGenerada(s: Pick<SolicitudGeneradaRD, 'status' | 'kepler_request_status' | 'folio_solicitud' | 'hace_min'>): { texto: string; tono: Tono } {
  switch (s.status) {
    case 'no_generada': return { texto: 'No se generó: la teclea Prevención', tono: 'secondary' };
    case 'fallo': return { texto: 'Falló', tono: 'danger' };
    case 'pendiente': return { texto: 'Por pedir', tono: 'info' };
    case 'procesando':
      return s.hace_min >= MINUTOS_VENCIDO ? { texto: 'Se quedó a medias', tono: 'warn' } : { texto: 'Pidiéndose', tono: 'info' };
    case 'creada':
      switch (s.kepler_request_status) {
        case 'written': case 'seen_in_ods':
          return { texto: s.folio_solicitud ? `En Kepler, folio ${s.folio_solicitud}` : 'En Kepler, folio por confirmar', tono: 'success' };
        case 'pending': case 'writing': return { texto: 'Firmada, escribiéndose en Kepler', tono: 'info' };
        case 'retry': case 'in_doubt': return { texto: 'Firmada, Kepler se reintenta solo', tono: 'warn' };
        case 'stuck': case 'rejected_by_kepler': return { texto: 'Firmada, Kepler no la aceptó', tono: 'danger' };
        default: return { texto: 'Firmada', tono: 'success' };
      }
  }
}

/** Hay algo que reintentar: lo que falló o lo que se quedó a medias. Lo creado nunca se vuelve a pedir. */
export function hayQueReintentar(g: GeneracionRD | null): boolean {
  return !!g?.solicitudes.some((s) => s.status === 'fallo' || (s.status === 'procesando' && s.hace_min >= MINUTOS_VENCIDO));
}

/** «5 pedidas · 1 sin generar · 1 falló», para el encabezado del bloque. */
export function resumenGeneracion(g: GeneracionRD | null): string {
  const s = g?.solicitudes ?? [];
  const n = (f: (x: SolicitudGeneradaRD) => boolean) => s.filter(f).length;
  const partes = [
    [n((x) => x.status === 'creada'), 'pedida', 'pedidas'],
    [n((x) => x.status === 'pendiente' || x.status === 'procesando'), 'por pedir', 'por pedir'],
    [n((x) => x.status === 'no_generada'), 'sin generar', 'sin generar'],
    [n((x) => x.status === 'fallo'), 'falló', 'fallaron'],
  ] as const;
  return partes.filter(([c]) => c > 0).map(([c, uno, varios]) => `${c} ${c === 1 ? uno : varios}`).join(' · ');
}
