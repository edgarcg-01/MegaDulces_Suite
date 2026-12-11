import type {
  AccionEstadoCliente,
  CambioEstadoClienteBody,
  HallazgoEstadoCliente,
} from '@megadulces/contracts';

/**
 * `[ALC.7.13]` — Las reglas de la baja de un cliente, **puras**: no consultan nada. Lo que necesita
 * la base (en cuántas bases vive la clave, qué debe, qué tiene sin surtir) llega resuelto en
 * `contexto`. Plan: §7.12 del anexo del concentrador, decisión **D25 (a)**.
 *
 * ⚠️ **D23 está abierta** —qué impide dar de baja: deber dinero, pedidos sin surtir, o nada—. Hasta
 * que Edgar la decida, **nada de eso bloquea**: sale como `aviso` y el servidor exige que quien da
 * de baja lo reconozca. Un aviso que nadie reconoce es un aviso que nadie leyó.
 */
export interface ContextoEstadoCliente {
  /**
   * En cuántas de las 9 bases de Kepler vive la clave. `0` = no existe en el maestro.
   * ⭐ `null` = **no se pudo medir**, que no es lo mismo que cero y no se trata como tal (ley 12).
   */
  bases_kepler: number | null;
  /** El estado vigente ANTES del acto. Una clave sin un solo evento está `activo`. */
  estado_actual: 'activo' | 'baja';
  /**
   * Lo que el cliente debe, **en pesos y con impuestos** (ley 2: toda magnitud dice qué es).
   * `null` = no se pudo medir.
   */
  saldo_mxn_con_impuestos: number | null;
  /** Pedidos suyos sin surtir. `null` = no se pudo medir. */
  pedidos_sin_surtir: number | null;
}

export const BASES_KEPLER = 9;
const MOTIVO_MINIMO = 3;

/** La clave de Kepler viaja en mayúsculas y sin orillas: la misma forma que guarda `kdud.c2`. */
export function normalizarClave(x: string | null | undefined): string {
  return String(x ?? '').trim().toUpperCase();
}

/** `true` si el acto no cambia nada: dar de baja lo que ya está de baja, o reactivar lo activo. */
export function esRepeticion(accion: AccionEstadoCliente, ctx: ContextoEstadoCliente): boolean {
  return accion === 'baja' ? ctx.estado_actual === 'baja' : ctx.estado_actual === 'activo';
}

export function revisarCambioEstado(
  accion: AccionEstadoCliente,
  body: CambioEstadoClienteBody,
  ctx: ContextoEstadoCliente,
): HallazgoEstadoCliente[] {
  const h: HallazgoEstadoCliente[] = [];
  const bloquea = (campo: string, mensaje: string) => h.push({ campo, gravedad: 'bloquea', mensaje });
  const aviso = (campo: string, mensaje: string) => h.push({ campo, gravedad: 'aviso', mensaje });

  if (!normalizarClave(body.erp_customer_code)) {
    bloquea('erp_customer_code', 'Falta la clave del cliente.');
  }

  const motivo = String(body.motivo ?? '').trim();
  if (motivo.length < MOTIVO_MINIMO) {
    bloquea('motivo', 'Escribe por qué, aunque sea corto: queda en el historial de la ficha.');
  }

  // La clave tiene que existir en el maestro. Cero bases no es «todavía no se midió».
  if (ctx.bases_kepler === 0) {
    bloquea('erp_customer_code', 'Esa clave no está en ninguna base de Kepler.');
  } else if (ctx.bases_kepler === null) {
    aviso('erp_customer_code', 'No se pudo consultar Kepler: no se sabe en cuántas bases vive la clave.');
  } else if (ctx.bases_kepler < BASES_KEPLER) {
    aviso('erp_customer_code', `La clave vive en ${ctx.bases_kepler} de las ${BASES_KEPLER} sucursales.`);
  }

  // D23 abierta: lo de abajo avisa, no impide.
  if (accion === 'baja') {
    if (ctx.saldo_mxn_con_impuestos === null) {
      aviso('saldo', 'No se pudo medir lo que debe.');
    } else if (ctx.saldo_mxn_con_impuestos > 0) {
      aviso('saldo', `Debe ${ctx.saldo_mxn_con_impuestos.toFixed(2)} pesos con impuestos.`);
    }

    if (ctx.pedidos_sin_surtir === null) {
      aviso('pedidos', 'No se pudo medir si tiene pedidos sin surtir.');
    } else if (ctx.pedidos_sin_surtir > 0) {
      aviso('pedidos', `Tiene ${ctx.pedidos_sin_surtir} pedido(s) sin surtir.`);
    }

    // El efecto en Kepler todavía no existe, y eso se dice siempre, no sólo cuando falla.
    aviso('kepler', 'En Kepler sigue pudiendo comprar: el apagado automático todavía no está.');
  }

  return h;
}

export function hayBloqueo(hallazgos: HallazgoEstadoCliente[]): boolean {
  return hallazgos.some((x) => x.gravedad === 'bloquea');
}

export function hayAvisos(hallazgos: HallazgoEstadoCliente[]): boolean {
  return hallazgos.some((x) => x.gravedad === 'aviso');
}
