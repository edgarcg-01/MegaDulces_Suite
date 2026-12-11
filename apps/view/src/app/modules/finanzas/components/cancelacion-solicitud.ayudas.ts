/**
 * `[PGP.122.23]` — **Lo que la pantalla dice de la cancelación de una solicitud**, en un solo lugar: lo leen la lista de
 * «Mis gastos» (`situacionDe`), el panel del vale (`vale-gasto-peek`), el diálogo de quien pide y la lista de quien
 * autoriza en Aprobación. Si viviera en cada uno, el panel y la lista dirían cosas distintas del mismo vale.
 *
 * Las REGLAS (quién puede, por qué puerta, qué hace autorizar) son del contrato y las decide el servidor; aquí sólo se
 * ponen en palabras.
 */
import type { CancelacionDelVale, CancelacionEnLista, PlanDeCancelacion } from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';

/** `dd/MM/yy` de un ISO, con la fecha de México. `''` si no se puede leer. */
export function diaCorto(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit' });
}

export interface LineaCancelacion {
  texto: string;
  /** `true` = no se autorizó: la persona tiene que saberlo, pero no pide nada (no va en rojo). */
  negada: boolean;
}

/**
 * Lo que dice el panel del vale sobre su cancelación. `null` = nada que decir (no se pidió y no se ofrece, o el servidor
 * no lo mandó). Una línea, sin explicar cómo funciona.
 */
export function lineaDeCancelacion(c: CancelacionDelVale | null | undefined): LineaCancelacion | null {
  if (!c) return null;
  if (c.cancelada) {
    const dia = diaCorto(c.cancelada.at);
    if (c.cancelada.automatica) return { texto: `Cancelaste esta solicitud${dia ? ` el ${dia}` : ''}.`, negada: false };
    // DS76: nadie la pidió en la Suite; la canceló quien autoriza gastos (no es un rechazo: no se recaptura).
    if (c.cancelada.por_quien_autoriza) {
      return { texto: `La canceló ${c.cancelada.autorizo || 'quien autoriza gastos'}${dia ? ` el ${dia}` : ''}.`, negada: false };
    }
    return { texto: `Se canceló${dia ? ` el ${dia}` : ''}${c.cancelada.autorizo ? `; la autorizó ${c.cancelada.autorizo}` : ''}.`, negada: false };
  }
  if (c.pedida) {
    const dia = diaCorto(c.pedida.at);
    return { texto: `Pediste cancelarla${dia ? ` el ${dia}` : ''}: espera a quien autoriza gastos.`, negada: false };
  }
  if (c.negada) {
    return { texto: `No se autorizó cancelarla${c.negada.por ? ` (${c.negada.por})` : ''}${c.negada.nota ? `: ${c.negada.nota}` : '.'}`, negada: true };
  }
  if (c.porque_no) return { texto: c.porque_no, negada: false };
  return null;
}

/** El botón del panel: verbo + objeto, según la puerta. `null` = no se ofrece. */
export function botonDeCancelacion(c: CancelacionDelVale | null | undefined): string | null {
  if (!c?.camino) return null;
  return c.camino === 'automatica' ? 'Cancelar solicitud' : 'Pedir cancelación';
}

/** La lista de «Mis gastos»: ¿la pidió y espera?, ¿ya se canceló? Con su motivo, para la columna «Cómo cerró». */
export function estadoEnLaLista(c: CancelacionDelVale | null | undefined): { cancelada: string } | { pedida: true } | null {
  if (!c) return null;
  if (c.cancelada) return { cancelada: c.cancelada.motivo };
  if (c.pedida) return { pedida: true };
  return null;
}

/**
 * Lo que pasa al autorizar, en la fila de quien decide (Aprobación). Una línea: qué se hace y, si no se puede todavía,
 * qué hacer.
 */
export function textoDelPlan(plan: PlanDeCancelacion): string {
  switch (plan.accion) {
    case 'cancelar_en_kepler': return `Al autorizar se cancela en Kepler la solicitud ${plan.folio}.`;
    case 'solo_en_la_suite': return 'Kepler no la tiene: al autorizar sólo se cierra aquí.';
    case 'cerrar_en_la_suite': return 'Kepler ya la tiene cancelada: al autorizar se cierra aquí.';
    case 'ya_cerrada': return 'El vale ya está cerrado: al autorizar sólo se da por resuelta.';
    case 'esperar': return plan.explicacion;
    case 'gasto_vivo': return plan.explicacion;
    default: return '';
  }
}

/** ¿Autorizar haría algo hoy? Con el gasto vivo o una escritura en curso, el botón no se ofrece: se dice qué hacer. */
export function sePuedeAutorizar(plan: PlanDeCancelacion): boolean {
  return plan.accion !== 'esperar' && plan.accion !== 'gasto_vivo';
}

/** La etiqueta del botón que autoriza: nombra qué se cancela y cuánto. */
export function botonAutorizar(f: Pick<CancelacionEnLista, 'plan' | 'folio_solicitud'>, monto: string): string {
  if (f.plan.accion === 'cancelar_en_kepler') return `Cancelar ${f.plan.folio} · ${monto}`;
  return `Autorizar · ${monto}`;
}

/**
 * Por qué no se pudo, en las cancelaciones. `motivoHttp` es de bodega: a TODO 403 le pone «el permiso de inventario
 * (asignar layout o recibir)», que aquí es falso y además tapa la regla que explicó el servidor («Tú pediste este
 * gasto…», «no la puedes autorizar tú»). Hallado al probar DS76 (2026-12-08). El 403 del candado de permisos
 * (`roles.guard`) no explica nada útil y se dice en llano; el de la regla, se dice tal cual. Lo demás, `motivoHttp`.
 */
export function motivoDeFalla(e: unknown, accion: string): string {
  const x = e as ErrorHttpLike | null | undefined;
  if (Number(x?.status) === 403) {
    const err = x?.error;
    const m = typeof err === 'string' ? (err.trim().startsWith('<') ? '' : err.trim())
      : String((Array.isArray(err?.message) ? err?.message.join(' · ') : err?.message) ?? '').trim();
    if (m && !/permisos dinámicos/i.test(m)) return m.slice(0, 300);
    return `Tu usuario no tiene permiso para ${accion}. Pídeselo a un administrador.`;
  }
  return motivoHttp(x, accion);
}
