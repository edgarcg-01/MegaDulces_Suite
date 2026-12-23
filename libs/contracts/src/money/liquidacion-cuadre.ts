/**
 * `[MCP.7.M]` La liquidación cuenta el dinero UNA sola vez y lo cuadra contra los tickets de Kepler.
 *
 * Antes (`resumenLiquidacion`, MCP.7) se comparaba el efectivo contado contra el efectivo que el
 * vendedor DECLARÓ al entregar. Medido en prod el 2026-12-22: una liquidación con el efectivo completo
 * (contado = tickets, al centavo de redondeo) se cerró con miles de pesos de «faltante» porque el
 * vendedor declaró de más. Aquí la verdad es el ticket de Kepler; lo declarado se muestra y se guarda,
 * pero no decide.
 *
 * Vive en `contracts` para que la pantalla de la cajera y el servidor usen la MISMA función: dos
 * copias de un cuadre ya divergieron en este repo (ver `tolerancia-cuadre.ts`).
 *
 * Función pura: no lee ni escribe. Los topes (tolerancia y autorización) entran como parámetro
 * porque son una regla de negocio con dueño (ley 5), no un número escrito aquí.
 */

/** Los medios que la cajera recibe además del efectivo. Las llaves son las del arqueo (`mediosCampos`). */
export const MEDIOS_LIQUIDACION = ['tarjeta', 'transferencia', 'creditos', 'cheques', 'retiros'] as const;
export type MedioLiquidacion = (typeof MEDIOS_LIQUIDACION)[number];

/** Las incidencias son las del arqueo (`incidenciaOptions`), sin «Ninguna». */
export const INCIDENCIAS_LIQUIDACION = ['faltante_justificado', 'billete_falso', 'robo', 'error_cobro', 'otro'] as const;
export type IncidenciaLiquidacion = (typeof INCIDENCIAS_LIQUIDACION)[number];

export interface ReglasCuadre {
  /** Diferencia en pesos que se acepta sin incidencia (redondeo). D2: recomendado $1.00. */
  tolerancia: number;
  /** Arriba de este valor absoluto la cierra quien autoriza en preventa (la encargada). Que sea una SEGUNDA persona, distinta de quien liquida, queda como decisión de Edgar. D3: $100. */
  tope_autorizacion: number;
}

export interface EntradaCuadre {
  /** Σ tickets de Kepler de lo ENTREGADO (de `resumenLiquidacion`). */
  documents_total: number;
  /** Entregados sin total en el ODS: con alguno, el cuadre no se puede afirmar. */
  documentos_sin_total: number;
  /** Efectivo contado por denominación. */
  efectivo_contado: number;
  /** Lo demás que entrega, por medio. Lo que falta cuenta como 0. */
  otros: Partial<Record<MedioLiquidacion, number>>;
  /** Lo que declaró el vendedor al entregar (efectivo + transferencia + lo demás que declare). */
  declarado_total: number;
}

export interface Cuadre {
  /** Efectivo contado + otros medios. */
  entregado: number;
  otros_total: number;
  /** entregado − documents_total. Negativo = faltan. */
  diferencia: number;
  /** false si algún entregado no trae total: no se puede afirmar que cuadra (ADR-056). */
  medido: boolean;
  /** |diferencia| ≤ tolerancia y medido. */
  cuadra: boolean;
  /** No cuadra (o no se pudo medir): pide incidencia y nota. */
  requiere_incidencia: boolean;
  /** |diferencia| > tope: la cierra quien autoriza en preventa. */
  requiere_autorizacion: boolean;
  /** declarado_total − documents_total: el error de captura del vendedor, sólo informativo. */
  diferencia_declarada: number;
}

const c2 = (n: number) => Math.round(n * 100) / 100;

function monto(nombre: string, v: unknown): number {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) throw new Error(`${nombre}: no es un número`);
  if (n < 0) throw new Error(`${nombre}: no puede ser negativo`);
  return n;
}

export function cuadreContraKepler(e: EntradaCuadre, reglas: ReglasCuadre): Cuadre {
  if (!(reglas.tolerancia >= 0) || !(reglas.tope_autorizacion >= reglas.tolerancia)) {
    throw new Error('reglas de cuadre inválidas: 0 ≤ tolerancia ≤ tope');
  }
  const documentos = monto('documents_total', e.documents_total);
  const efectivo = monto('efectivo_contado', e.efectivo_contado);
  let otros = 0;
  for (const k of Object.keys(e.otros ?? {})) {
    if (!(MEDIOS_LIQUIDACION as readonly string[]).includes(k)) throw new Error(`medio desconocido: ${k}`);
    otros += monto(k, e.otros[k as MedioLiquidacion]);
  }
  const entregado = c2(efectivo + otros);
  const diferencia = c2(entregado - documentos);
  const medido = !(Number(e.documentos_sin_total) > 0);
  const abs = Math.abs(diferencia);
  const cuadra = medido && abs <= reglas.tolerancia;
  return {
    entregado,
    otros_total: c2(otros),
    diferencia,
    medido,
    cuadra,
    requiere_incidencia: !cuadra,
    requiere_autorizacion: abs > reglas.tope_autorizacion,
    diferencia_declarada: c2(monto('declarado_total', e.declarado_total) - documentos),
  };
}

/** ¿La liquidación puede cerrarse con lo que la cajera capturó? Devuelve los motivos que la frenan. */
export function motivosParaLiquidar(
  c: Cuadre,
  captura: { incidencia: string | null | undefined; nota: string | null | undefined; autorizo: string | null | undefined },
): string[] {
  const m: string[] = [];
  if (!c.requiere_incidencia) return m;
  if (!captura.incidencia || !(INCIDENCIAS_LIQUIDACION as readonly string[]).includes(captura.incidencia)) {
    m.push('Escoge la incidencia');
  }
  if ((captura.nota ?? '').trim().length < 5) m.push('Escribe por qué no cuadra');
  if (c.requiere_autorizacion && !(captura.autorizo ?? '').trim()) m.push('Esta diferencia la autoriza la encargada');
  return m;
}
