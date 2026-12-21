import { createHash } from 'node:crypto';
import {
  MAX_RENGLONES, proyectoDeOtroAno, solicitudesDeLaCorrida,
  type LineaParaSolicitud, type SolicitudDeComision,
} from '@megadulces/contracts';

/**
 * `[RD.C1.7]` **Qué solicitud de gasto genera la Suite al autorizar una catorcena, y por qué no la genera.**
 * Funciones puras: el servicio las usa dentro de la transacción que aprueba, y las pruebas sin base.
 *
 * Decisiones de Edgar (2026-12-21): autorizar ya es firmar · encendida desde la Q26 · se autoriza igual: lo que
 * no se puede generar queda dicho, con su motivo, y lo teclea Prevención.
 */

// ⛔ La misma lista que `ESTADOS` de la migración 20261221083523; la prueba las cruza.
export const ESTADOS_GENERACION = ['pendiente', 'procesando', 'creada', 'no_generada', 'fallo'] as const;
export type EstadoGeneracion = (typeof ESTADOS_GENERACION)[number];

/** El acreedor de Kepler con que Prevención pide las comisiones hoy (todas las solicitudes medidas, Q21–Q25). */
export const ACREEDOR_COMISIONES = 'GC002';
/** El concepto de Kepler `110 COMISIONES DE VENTAS`, el que usan todas las solicitudes tecleadas. */
export const CONCEPTO_COMISIONES = '110';
/** `kdm1.c24` y `kdm1.c11`: lo que cabe en Kepler. */
const LARGO_COMENTARIO = 60;
const LARGO_FOLIO = 20;

export interface DestinoParaGenerar {
  sucursal: string;
  project_code: string;
  department_code: string;
}

export interface GrupoPlaneado {
  group_key: string;
  zona: string;
  familia: SolicitudDeComision['familia'];
  sucursal: string | null;
  project_code: string | null;
  department_code: string | null;
  /** Pesos sin impuestos: la suma de los renglones que se generan. */
  total: number;
  renglones: number;
  detalle: Array<{ route_code: string; persona: string; importe: number }>;
  status: Extract<EstadoGeneracion, 'pendiente' | 'no_generada'>;
  motivo: string | null;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Por qué este grupo no se genera, o null si se genera. El orden es el de lo que Prevención tiene que arreglar. */
export function porQueNoSeGenera(
  s: Pick<SolicitudDeComision, 'generados' | 'total'>,
  destino: DestinoParaGenerar | null | undefined,
  encendida: (sucursal: string) => boolean,
  hoy: string,
): string | null {
  if (s.generados === 0 || s.total <= 0) return 'No hay a quién pagarle en esta catorcena';
  if (s.generados > MAX_RENGLONES) return `Son ${s.generados} renglones y Kepler admite ${MAX_RENGLONES} por solicitud`;
  if (!destino) return 'No tiene decidido a dónde va (sucursal, proyecto y departamento)';
  if (!encendida(destino.sucursal)) return `La generación de comisiones está apagada en la sucursal ${destino.sucursal}`;
  // La MISMA regla con que Finanzas rechaza la solicitud, contra la fecha en que se pide (hoy), no la de pago.
  const ano = proyectoDeOtroAno(destino.project_code, hoy);
  if (ano) return `${ano.charAt(0).toUpperCase()}${ano.slice(1)}: Kepler la rechazaría`;
  return null;
}

/** El plan de la corrida: un grupo por zona y tipo, con lo que se pide o por qué no. */
export function planDeGeneracion(
  lines: readonly LineaParaSolicitud[],
  destinos: ReadonlyMap<string, DestinoParaGenerar>,
  encendida: (sucursal: string) => boolean,
  hoy: string,
): GrupoPlaneado[] {
  return solicitudesDeLaCorrida(lines).solicitudes.map((s) => {
    const d = destinos.get(s.clave) ?? null;
    const motivo = porQueNoSeGenera(s, d, encendida, hoy);
    return {
      group_key: s.clave, zona: s.zona, familia: s.familia,
      sucursal: d?.sucursal ?? null, project_code: d?.project_code ?? null, department_code: d?.department_code ?? null,
      total: s.total, renglones: s.generados,
      detalle: s.renglones.filter((r) => r.genera).map((r) => ({ route_code: r.route_code, persona: r.persona ?? '', importe: r.monto })),
      status: motivo ? 'no_generada' : 'pendiente',
      motivo,
    };
  });
}

/**
 * El id del vale: estable por empresa, corrida y grupo. Repetir el pedido (reintento, doble proceso) devuelve la
 * misma solicitud en Finanzas en vez de crear otra. Forma de UUID versión 5 sobre SHA-256.
 */
export function idClienteDe(tenantId: string, runId: string, groupKey: string): string {
  const h = createHash('sha256').update(`rd-comisiones|${tenantId}|${runId}|${groupKey}`).digest('hex').slice(0, 32).split('');
  h[12] = '5';
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  const x = h.join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const tipoCorto = (f: SolicitudDeComision['familia']) => (f === 'vecinal' ? 'VECINAL' : 'RD');

/** El comentario de Kepler, como lo teclea Prevención hoy («COMISIONEZ PH PERIODO 25»), sin acentos y en 60. */
export function comentarioDeComision(periodNo: number, zona: string, familia: SolicitudDeComision['familia']): string {
  return sinAcentos(`COMISIONES ${tipoCorto(familia)} ${zona} PERIODO ${periodNo}`).toUpperCase()
    .replace(/\s+/g, ' ').slice(0, LARGO_COMENTARIO).trim();
}

/** El folio del recibo que ampara la solicitud (va a la referencia de Kepler, 20 caracteres). */
export function folioDeRecibo(anio: number, periodNo: number, zona: string, familia: SolicitudDeComision['familia']): string {
  const z = sinAcentos(zona).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'ZONA';
  return `RD${anio}-${periodNo}-${z}${familia === 'vecinal' ? '-V' : ''}`.slice(0, LARGO_FOLIO);
}

/** Si una fila `procesando` lleva tanto que ya no hay quién la esté procesando (el proceso murió con la API). */
export const MINUTOS_PROCESANDO_VENCIDO = 10;
export function sePuedeReintentar(status: string, actualizadaHaceMin: number): boolean {
  return status === 'pendiente' || status === 'fallo' || (status === 'procesando' && actualizadaHaceMin >= MINUTOS_PROCESANDO_VENCIDO);
}
