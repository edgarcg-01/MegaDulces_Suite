import {
  formatearDinero,
  type HrMotivoEnListaDto, type HrRenglonChequeDto, type HrSemanaChequesDto, type HrVigenciaChequeDto,
} from '@megadulces/contracts';

/**
 * `[NE.3.3]` / `[PGP.172]` R1 — Cómo se ordena y se dice en pantalla la lista de cheques de nómina.
 *
 * Funciones puras, aparte del componente, porque son lo único de la pantalla que puede estar mal
 * sin que se vea: un renglón bloqueado arriba de uno que se puede confirmar, un neto que se pinta
 * en cero, o un segundo clic que manda otra decisión.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** La nota de deshacer o de la lista: el servidor pide al menos 4 caracteres (es la firma). */
export const NOTA_MINIMA = 4;

/**
 * Una fecha `AAAA-MM-DD` en palabras: «viernes 11 de diciembre». Se parte a mano: con
 * `new Date('2026-12-11')` y un equipo en México, el día se iría al 10.
 */
export function fechaEnPalabras(fecha: string | null | undefined, conDia = true): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return fecha || '—';
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  const texto = `${d} de ${MESES[m - 1]}`;
  return conDia ? `${dia} ${texto}` : texto;
}

/** El neto en pesos, o `null` si no hay un único neto (el bloqueo lo dice en palabras). */
export function netoEnPesos(r: Pick<HrRenglonChequeDto, 'netoCentavos'>): string | null {
  if (r.netoCentavos === null || r.netoCentavos === undefined || !Number.isFinite(r.netoCentavos)) return null;
  return formatearDinero(BigInt(Math.round(r.netoCentavos)));
}

/** Por qué un renglón no tiene importe, en palabras de RH. `null` si sí lo tiene. */
export function bloqueoEnPalabras(r: Pick<HrRenglonChequeDto, 'bloqueo'>): string | null {
  switch (r.bloqueo) {
    case 'sin_recibo': return 'Sin recibo timbrado esta semana';
    case 'recibos_distintos': return 'Dos recibos con netos distintos: aclararlo en NomiPAQ';
    default: return null;
  }
}

/** Sólo una propuesta sin bloqueo se puede confirmar: sin un único neto no hay cheque. */
export function puedeConfirmarse(r: HrRenglonChequeDto): boolean {
  return r.estado === 'propuesta' && !r.bloqueo && r.netoCentavos !== null;
}

/** Descartar no necesita importe: una propuesta bloqueada también se puede descartar. */
export function puedeDescartarse(r: HrRenglonChequeDto): boolean {
  return r.estado === 'propuesta';
}

/** Sólo lo decidido se deshace (con nota). */
export function puedeDeshacerse(r: HrRenglonChequeDto): boolean {
  return r.estado === 'confirmada' || r.estado === 'descartada';
}

export function motivoEnListaEnPalabras(m: HrMotivoEnListaDto | null): string {
  if (m === 'alta_sin_cuenta') return 'Alta sin cuenta';
  if (m === 'permanente') return 'Permanente';
  return '';
}

/** Por qué aparece la persona: la palabra y su detalle («entró 12 días antes del pago»). */
export function motivoEnPalabras(r: HrRenglonChequeDto): { motivo: string; detalle: string } {
  if (r.motivo === 'alta_reciente') {
    const d = r.dias ?? null;
    return {
      motivo: 'Alta reciente',
      detalle: d === null ? '' : d === 0 ? 'entró el día del pago' : `entró ${d} ${d === 1 ? 'día' : 'días'} antes del pago`,
    };
  }
  if (r.motivo === 'baja') {
    const d = r.dias ?? null;
    let detalle = '';
    if (d === 0) detalle = 'baja el día del pago';
    else if (d !== null && d > 0) detalle = `baja ${d} ${d === 1 ? 'día' : 'días'} después del pago`;
    else if (d !== null) detalle = `baja ${-d} ${d === -1 ? 'día' : 'días'} antes del pago`;
    return { motivo: 'Baja', detalle };
  }
  return { motivo: 'En la lista', detalle: motivoEnListaEnPalabras(r.motivoEnLista).toLowerCase() };
}

export function estadoEnPalabras(r: HrRenglonChequeDto): string {
  if (r.estado === 'confirmada') return 'Confirmado';
  if (r.estado === 'descartada') return 'Descartado';
  return 'Por decidir';
}

/**
 * Lo que espera decisión va primero (ley 11), y dentro de eso **lo que se puede confirmar antes
 * que lo bloqueado**: un bloqueado no se resuelve aquí (se aclara en NomiPAQ) y no debe tapar al
 * que sí. Luego lo confirmado y al final lo descartado; dentro de cada grupo, por nombre.
 * No muta la entrada.
 */
export function ordenarRenglones(renglones: readonly HrRenglonChequeDto[]): HrRenglonChequeDto[] {
  const grupo = (r: HrRenglonChequeDto): number => {
    if (r.estado === 'propuesta') return r.bloqueo ? 1 : 0;
    return r.estado === 'confirmada' ? 2 : 3;
  };
  return [...renglones].sort((a, b) =>
    grupo(a) - grupo(b)
    || (a.nombre || '').localeCompare(b.nombre || '', 'es')
    || a.employeeCode.localeCompare(b.employeeCode));
}

/** El resumen se recalcula con la misma regla que el servidor (`cheques.ts`), para no esperar otra lectura. */
export function resumirSemana(renglones: readonly HrRenglonChequeDto[]): HrSemanaChequesDto['resumen'] {
  const r = { propuestas: 0, confirmadas: 0, descartadas: 0, bloqueadas: 0, confirmadoCentavos: 0 };
  for (const x of renglones) {
    if (x.estado === 'propuesta') r.propuestas++;
    if (x.estado === 'confirmada') { r.confirmadas++; r.confirmadoCentavos += x.netoCentavos ?? 0; }
    if (x.estado === 'descartada') r.descartadas++;
    if (x.bloqueo) r.bloqueadas++;
  }
  return r;
}

/**
 * Pone en la semana el renglón que devolvió el servidor tras decidir o deshacer, sin volver a
 * leerla. Si el servidor dice que la persona ya no sale (`null`), se quita.
 */
export function aplicarRenglon(
  s: HrSemanaChequesDto, employeeCode: string, nuevo: HrRenglonChequeDto | null,
): HrSemanaChequesDto {
  const otros = s.renglones.filter((r) => r.employeeCode !== employeeCode);
  const renglones = nuevo ? [...otros, nuevo] : otros;
  return { ...s, renglones, resumen: resumirSemana(renglones) };
}

/**
 * El siguiente renglón por decidir **en el orden de antes de decidir** (el decidido baja de
 * grupo y su lugar nuevo no sirve de referencia), para llevarle el foco. Nunca el mismo.
 */
export function siguientePorDecidir(
  ordenados: readonly HrRenglonChequeDto[], despuesDe: string | null,
): HrRenglonChequeDto | null {
  const pendientes = ordenados.filter((r) => puedeConfirmarse(r) && r.employeeCode !== despuesDe);
  if (!pendientes.length) return null;
  const i = despuesDe ? ordenados.findIndex((r) => r.employeeCode === despuesDe) : -1;
  return pendientes.find((r) => ordenados.indexOf(r) > i) ?? pendientes[0];
}

export function notaLista(nota: string | null | undefined): boolean {
  return (nota ?? '').trim().length >= NOTA_MINIMA;
}

/** Vigentes primero (las que cuentan para el pago), luego las que ya salieron; por nombre. */
export function separarLista(l: readonly HrVigenciaChequeDto[]): {
  vigentes: HrVigenciaChequeDto[]; cerradas: HrVigenciaChequeDto[];
} {
  const porNombre = (a: HrVigenciaChequeDto, b: HrVigenciaChequeDto) =>
    (a.nombre || a.employeeCode).localeCompare(b.nombre || b.employeeCode, 'es');
  return {
    vigentes: l.filter((v) => v.hasta === null).sort(porNombre),
    cerradas: l.filter((v) => v.hasta !== null).sort((a, b) => (b.hasta ?? '').localeCompare(a.hasta ?? '')),
  };
}

/**
 * ⛔ El doble clic no repite (ley 13). Lleva qué llaves tienen un envío en vuelo: `tomar` da
 * `false` si ya hay uno, y la llave se suelta sólo cuando el servidor respondió.
 */
export class EnviosEnVuelo {
  private readonly llaves = new Set<string>();

  tomar(llave: string): boolean {
    if (this.llaves.has(llave)) return false;
    this.llaves.add(llave);
    return true;
  }

  soltar(llave: string): void { this.llaves.delete(llave); }

  tiene(llave: string): boolean { return this.llaves.has(llave); }
}
