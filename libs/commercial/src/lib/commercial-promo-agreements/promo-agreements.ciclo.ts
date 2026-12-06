/**
 * `[MKT.35]` — El CICLO de una promoción con proveedor, como funciones PURAS.
 *
 * ── Qué decide este archivo ──────────────────────────────────────────────────────────────────
 * Todo lo que dice «se puede / no se puede» en la vida de un acuerdo: autorizar, cerrar,
 * cerrar como «no cumplió», cancelar y anotar un código de Kepler. El servicio lee, llama a
 * estas funciones y escribe; la pantalla sólo muestra el motivo que viene de acá. Si la regla
 * viviera también en la pantalla, un día dirían cosas distintas.
 *
 * ── El ciclo ─────────────────────────────────────────────────────────────────────────────────
 *
 *   borrador ──(≥1 aprobación del proveedor + ≥1 canal)──▶ autorizada ── folio MKT-NNNN
 *                                                            │
 *        (derivadas de la vigencia, sin botón)               ├─ por iniciar   hoy < desde
 *                                                            ├─ activa        desde ≤ hoy ≤ hasta
 *                                                            └─ esperando     hoy > hasta
 *                                                            │
 *        ├─ cerrada     (≥1 prueba de cumplimiento: NC, cajas, pago)
 *        ├─ no cumplió  (ya empezó; motivo obligatorio)               ← D13, sólo en local
 *        └─ cancelada   (todavía no empieza; motivo obligatorio)
 *
 * Las tres terminales no se reabren. Un borrador no se cancela: no tiene folio (el CHECK
 * `folio_chk` de la migración lo prohíbe) y nunca fue un compromiso; se descarta.
 *
 * ── «Hasta agotar» ───────────────────────────────────────────────────────────────────────────
 * Sin fecha de fin no hay forma de derivar «esperando al proveedor»: queda **activa** hasta que
 * alguien la cierre con la prueba. Es lo honesto: inventar una fecha de fin sería afirmar algo
 * que no se pactó.
 *
 * ── Fechas ───────────────────────────────────────────────────────────────────────────────────
 * Todo es `YYYY-MM-DD` como texto (el servicio pasa `todayMx()`). Se comparan como texto, que
 * con ese formato ordena igual que la fecha, y nunca se construye un `Date`: medianoche UTC en
 * hora de México cae un día antes (lección de la fase LC, ver `soloFecha` en el mapper).
 */

import type { AgreementStatus } from './promo-agreements.mapper';

export type Etapa =
  | 'borrador'
  | 'por_iniciar'
  | 'activa'
  | 'esperando_proveedor'
  | 'cerrada'
  | 'no_cumplio'
  | 'cancelada';

/** Lo mínimo del acuerdo que decide su etapa. */
export interface AcuerdoEnCiclo {
  status: AgreementStatus;
  vigencia_desde: string | null;
  vigencia_hasta: string | null;
}

/** El resultado de preguntar «¿se puede?». `motivo` es la frase que ve la persona. */
export type Veredicto =
  | { ok: true }
  | { ok: false; codigo: MotivoRechazo; motivo: string };

export type MotivoRechazo =
  | 'terminada'
  | 'estado'
  | 'sin_aprobacion'
  | 'sin_canales'
  | 'sin_cumplimiento'
  | 'sin_motivo'
  | 'ya_empezo'
  | 'no_ha_empezado'
  | 'dato_invalido';

/** Los motivos de cierre caben en `cierre_motivo varchar(60)`. */
export const LARGO_MAXIMO_MOTIVO = 60;
export const LARGO_MAXIMO_NOTA = 500;

const TERMINALES: readonly AgreementStatus[] = ['cerrado', 'no_cumplio', 'cancelado'];
/** `vigente` es el estado viejo de `[MKT.1]` (botón manual). Se lee igual que `autorizado`. */
const AUTORIZADAS: readonly AgreementStatus[] = ['autorizado', 'vigente'];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const esFecha = (v: unknown): v is string => typeof v === 'string' && FECHA.test(v);

const NO: (codigo: MotivoRechazo, motivo: string) => Veredicto = (codigo, motivo) => ({ ok: false, codigo, motivo });
const SI: Veredicto = { ok: true };

// ─────────────────────────────────────────────────────────────────────────────────────────────
// La etapa
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * La etapa de un acuerdo HOY. «Por iniciar», «activa» y «esperando al proveedor» no se guardan:
 * se derivan de la vigencia, para que nadie tenga que acordarse de mover un estado.
 */
export function etapaDe(a: AcuerdoEnCiclo, hoy: string): Etapa {
  switch (a.status) {
    case 'borrador':
      return 'borrador';
    case 'cerrado':
      return 'cerrada';
    case 'no_cumplio':
      return 'no_cumplio';
    case 'cancelado':
      return 'cancelada';
  }
  if (!esFecha(hoy)) throw new Error(`etapaDe: «hoy» debe ser YYYY-MM-DD, llegó ${String(hoy)}`);
  const desde = a.vigencia_desde ? a.vigencia_desde.slice(0, 10) : null;
  const hasta = a.vigencia_hasta ? a.vigencia_hasta.slice(0, 10) : null;
  if (desde && hoy < desde) return 'por_iniciar';
  if (hasta && hoy > hasta) return 'esperando_proveedor';
  return 'activa';
}

/** Días desde que terminó la vigencia (para ordenar «esperando al proveedor»). `null` si no aplica. */
export function diasEsperando(a: AcuerdoEnCiclo, hoy: string): number | null {
  if (etapaDe(a, hoy) !== 'esperando_proveedor' || !a.vigencia_hasta) return null;
  const ms = Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${a.vigencia_hasta.slice(0, 10)}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Las transiciones
// ─────────────────────────────────────────────────────────────────────────────────────────────

function yaTerminada(status: AgreementStatus): Veredicto | null {
  if (!TERMINALES.includes(status)) return null;
  const nombre = status === 'cerrado' ? 'cerrada' : status === 'cancelado' ? 'cancelada' : 'cerrada como «no cumplió»';
  return NO('terminada', `La promoción ya está ${nombre}: no se reabre.`);
}

/**
 * Autorizar = el proveedor ya dijo que sí y sabemos dónde corre. Con el mensaje del proveedor
 * basta como aprobación (jefe de MKT, 2026-11-20); la firma en papel dejó de ser requisito.
 */
export function revisarAutorizar(x: { status: AgreementStatus; aprobaciones: number; canales: number }): Veredicto {
  const fin = yaTerminada(x.status);
  if (fin) return fin;
  if (x.status !== 'borrador') return NO('estado', 'La promoción ya está autorizada.');
  if (!(x.aprobaciones > 0)) {
    return NO('sin_aprobacion', 'Adjunta la aprobación del proveedor (mensaje, correo o formato) antes de autorizar.');
  }
  if (!(x.canales > 0)) {
    return NO('sin_canales', 'Marca al menos un canal donde corre la promoción antes de autorizar.');
  }
  return SI;
}

/** Cerrar = el proveedor cumplió y hay con qué probarlo. Sin prueba no se cierra. */
export function revisarCerrar(x: { status: AgreementStatus; cumplimientos: number }): Veredicto {
  const fin = yaTerminada(x.status);
  if (fin) return fin;
  if (!AUTORIZADAS.includes(x.status)) return NO('estado', 'Autoriza la promoción antes de cerrarla.');
  if (!(x.cumplimientos > 0)) {
    return NO('sin_cumplimiento', 'Adjunta la prueba de que el proveedor cumplió (nota de crédito, cajas o pago) para cerrarla.');
  }
  return SI;
}

function revisarMotivo(motivo: unknown, nota: unknown): Veredicto | null {
  const m = typeof motivo === 'string' ? motivo.trim() : '';
  if (!m) return NO('sin_motivo', 'Escribe el motivo.');
  if (m.length > LARGO_MAXIMO_MOTIVO) return NO('dato_invalido', `El motivo va en ${LARGO_MAXIMO_MOTIVO} caracteres o menos; el detalle va en la nota.`);
  if (typeof nota === 'string' && nota.trim().length > LARGO_MAXIMO_NOTA) {
    return NO('dato_invalido', `La nota va en ${LARGO_MAXIMO_NOTA} caracteres o menos.`);
  }
  return null;
}

/**
 * `[MKT.38]` ¿Se le puede subir este tipo de archivo a la promoción? La aprobación del
 * proveedor se sube en cualquier momento antes de terminar; la prueba de cumplimiento sólo a
 * una autorizada (un borrador no tiene nada que cumplir). A una terminada ya no se le sube nada:
 * su expediente es el que quedó al cerrar.
 */
export function revisarSubida(x: { status: AgreementStatus; kind: string }): Veredicto {
  if (TERMINALES.includes(x.status)) {
    return NO('terminada', 'La promoción ya terminó: su expediente quedó como estaba al cerrar.');
  }
  if (x.kind === 'cumplimiento' && !AUTORIZADAS.includes(x.status)) {
    return NO('estado', 'La prueba de cumplimiento se sube cuando la promoción ya está autorizada.');
  }
  return SI;
}

/**
 * «No cumplió» (D13, propuesta sólo en local): la promoción corrió y el proveedor no dio lo
 * prometido. Es un desenlace propio, no una cancelación, porque es lo que se mira en la
 * siguiente negociación con ese proveedor.
 */
export function revisarNoCumplio(
  x: AcuerdoEnCiclo & { motivo: unknown; nota?: unknown },
  hoy: string,
): Veredicto {
  const fin = yaTerminada(x.status);
  if (fin) return fin;
  if (!AUTORIZADAS.includes(x.status)) return NO('estado', 'Un borrador no se cierra: se descarta.');
  if (etapaDe(x, hoy) === 'por_iniciar') {
    return NO('no_ha_empezado', 'La promoción todavía no empieza: si ya no va, cancélala.');
  }
  return revisarMotivo(x.motivo, x.nota) ?? SI;
}

/** Cancelar = se cayó antes de empezar (p. ej. el proveedor se retractó). Motivo obligatorio. */
export function revisarCancelar(
  x: AcuerdoEnCiclo & { motivo: unknown; nota?: unknown },
  hoy: string,
): Veredicto {
  const fin = yaTerminada(x.status);
  if (fin) return fin;
  if (!AUTORIZADAS.includes(x.status)) return NO('estado', 'Un borrador no se cancela: se descarta.');
  if (etapaDe(x, hoy) !== 'por_iniciar') {
    return NO('ya_empezo', 'La promoción ya empezó: ciérrala con la prueba o como «no cumplió».');
  }
  return revisarMotivo(x.motivo, x.nota) ?? SI;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Los códigos de Kepler — se REUTILIZAN, así que siempre van con su vigencia
// ─────────────────────────────────────────────────────────────────────────────────────────────

export interface CodigoConVigencia {
  code: string;
  vigencia_desde: string;
  /** `null` = «hasta agotar»: el rango queda abierto. */
  vigencia_hasta: string | null;
}

/** Un código igual, de OTRA promoción, cuyas fechas se pisan con el nuevo. */
export interface CruceDeCodigo extends CodigoConVigencia {
  agreement_id: string;
  folio: string | null;
}

/** ¿Se pisan dos rangos de fechas? Un `hasta` nulo es abierto hacia adelante. */
export function rangosSeCruzan(
  a: { desde: string; hasta: string | null },
  b: { desde: string; hasta: string | null },
): boolean {
  const aAntesDeB = a.hasta !== null && a.hasta < b.desde;
  const bAntesDeA = b.hasta !== null && b.hasta < a.desde;
  return !aAntesDeB && !bAntesDeA;
}

/**
 * Revisa un código antes de anotarlo. Devuelve el veredicto y, si es válido, los cruces con
 * otras promociones: Kepler reutiliza los códigos, y dos promociones con el mismo código en
 * fechas que se pisan hacen imposible decir a cuál pertenece una venta. La pantalla avisa y la
 * persona confirma; el servicio no anota un cruce sin esa confirmación.
 */
export function revisarCodigo(
  nuevo: { code: unknown; vigencia_desde: unknown; vigencia_hasta: unknown },
  acuerdo: { status: AgreementStatus },
  existentes: readonly CruceDeCodigo[],
): { veredicto: Veredicto; cruces: CruceDeCodigo[]; codigo?: CodigoConVigencia } {
  const fin = yaTerminada(acuerdo.status);
  if (fin) return { veredicto: fin, cruces: [] };

  const code = typeof nuevo.code === 'string' ? nuevo.code.trim() : '';
  if (!code) return { veredicto: NO('dato_invalido', 'Escribe el código de Kepler.'), cruces: [] };
  if (code.length > 40) return { veredicto: NO('dato_invalido', 'El código va en 40 caracteres o menos.'), cruces: [] };
  if (!esFecha(nuevo.vigencia_desde)) {
    return { veredicto: NO('dato_invalido', 'El código necesita la fecha desde la que se usa.'), cruces: [] };
  }
  const hasta = nuevo.vigencia_hasta ?? null;
  if (hasta !== null && !esFecha(hasta)) {
    return { veredicto: NO('dato_invalido', 'La fecha «hasta» no es válida.'), cruces: [] };
  }
  if (hasta !== null && hasta < nuevo.vigencia_desde) {
    return { veredicto: NO('dato_invalido', 'La fecha «hasta» del código es anterior a «desde».'), cruces: [] };
  }

  const codigo: CodigoConVigencia = { code, vigencia_desde: nuevo.vigencia_desde, vigencia_hasta: hasta };
  const cruces = existentes.filter(
    (e) =>
      e.code.trim().toLowerCase() === code.toLowerCase() &&
      rangosSeCruzan(
        { desde: codigo.vigencia_desde, hasta: codigo.vigencia_hasta },
        { desde: e.vigencia_desde.slice(0, 10), hasta: e.vigencia_hasta ? e.vigencia_hasta.slice(0, 10) : null },
      ),
  );
  return { veredicto: SI, cruces, codigo };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// El folio — MKT-0001, contador propio y continuo (D1)
// ─────────────────────────────────────────────────────────────────────────────────────────────

const FOLIO = /^MKT-(\d+)$/;

export function formatearFolio(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`formatearFolio: número inválido ${n}`);
  return `MKT-${String(n).padStart(4, '0')}`;
}

/**
 * El número de un folio `MKT-NNNN`, o `null` si es de otro formato. Los folios viejos de
 * `[MKT.1]` (`MK-2026-0001`, del contador de pedidos) no cuentan: el historial empieza en
 * MKT-0001 (anexo §3).
 */
export function numeroDeFolio(folio: unknown): number | null {
  if (typeof folio !== 'string') return null;
  const m = FOLIO.exec(folio.trim());
  return m ? Number(m[1]) : null;
}
