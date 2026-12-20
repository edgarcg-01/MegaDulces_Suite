/**
 * `[MCP.71]` — Abrir en Kepler la caja de la ruta vecinal desde la Suite (anexo TK §19).
 *
 *   GET  warehouse/presale-register        → `PresaleRegisterStatus` (no escribe)
 *   POST warehouse/presale-register/open   → `PresaleRegisterOpenResponse`
 *
 * El dinero viaja en pesos mexicanos. El fondo se guarda en la Suite y no en Kepler (D-71.3).
 */

/** Cómo está la caja EN KEPLER, leída en vivo. Que no conteste no es que esté cerrada. */
export type PresaleRegisterState = 'sin_caja' | 'sin_respuesta' | 'cerrada' | 'abierta_hoy' | 'abierta_otro_dia';

export interface PresaleRegisterCashier {
  /** La clave de Kepler con la que queda el turno. */
  code: string;
  name: string;
  /** Ya cobró hace poco en esta caja: va primero en la lista. */
  recent: boolean;
}

export interface PresaleRegisterStatus {
  /** null = su alcance tiene varias sucursales y falta elegir una. */
  branch: string | null;
  branches: string[];
  register: number | null;
  state: PresaleRegisterState;
  /** El turno abierto. null = no hay, o no se supo. */
  opening: { number: number; opened_on: string; opened_at: string; cashier_code: string; cashier_name: string | null } | null;
  can_open: boolean;
  /** Todo lo que falta para abrir. Vacío cuando `can_open`. */
  reasons: string[];
  /** Lo que se propone. null = no se puede abrir. */
  proposal: {
    cashiers: PresaleRegisterCashier[];
    /** La cajera del turno anterior, si sigue en el catálogo. */
    cashier_code: string | null;
    /** null = hoy ya hubo uno en esta caja: hay que elegir. */
    shift: string | null;
    fund: number;
    cash_warn: number;
    cash_max: number;
  } | null;
}

export interface PresaleRegisterOpenRequest {
  branch: string;
  /** uuid de ESTA confirmación: repetirla no abre otra. */
  request_id: string;
  /** Lo que vio quien confirmó: si cambió, no se abre. */
  register: number;
  fund: number;
  cashier_code: string;
  shift: string;
  cash_warn: number;
  cash_max: number;
}

/**
 * `[MCP.71] F2b` — **El corte del turno, antes de hacerlo** (anexo TK §22). `GET warehouse/presale-register/cut`. No escribe.
 *
 * Lo esperado sale de los tickets del turno en Kepler, como lo arma su programa de corte; lo contado, del conteo ciego de la
 * cajera en Arqueo. El fondo va aparte (D-71.7): la cajera lo aparta antes de contar.
 */
export type PresaleRegisterCutForm = 'cash' | 'card' | 'transfer' | 'check' | 'credit_note';

export interface PresaleRegisterCutLine {
  form: PresaleRegisterCutForm;
  /** Lo que suman los tickets del turno. En efectivo, más el monto inicial de Kepler (`c9`). */
  expected: number;
  /** Lo que declaró la cajera. null = no contó, o no declaró esa forma. */
  counted: number | null;
  /** counted − expected. Negativa: falta. null = no se puede afirmar. */
  difference: number | null;
}

export interface PresaleRegisterCut {
  branch: string | null;
  branches: string[];
  register: number | null;
  state: PresaleRegisterState;
  /** El turno que hay que cortar: el más viejo abierto. null = no hay o Kepler no contestó. */
  opening: { number: number; opened_on: string; opened_at: string; cashier_code: string; cashier_name: string | null; shift: string } | null;
  /** null = sin turno, o Kepler no contestó por sus tickets. */
  tickets: { count: number; total: number; without_form: number; cancelled: number } | null;
  /** Efectivo siempre; las demás, sólo si se esperan o se declararon. */
  lines: PresaleRegisterCutLine[];
  /** Retiros del turno: lo que Kepler acumuló (`c48`), lo contado en Arqueo y lo que salió sin contarse. */
  withdrawals: { kepler: number; counted: number; unverified: number } | null;
  /** Notas de crédito del turno (`U-A-21`, `U-A-25`): Kepler las resta del corte. */
  credit_notes: { count: number; total: number } | null;
  /** El fondo que se entregó al abrir. Aparte: Kepler no lo espera. `opening` = el de la apertura hecha desde la Suite. */
  fund: { amount: number | null; source: 'opening' | 'branch' | null };
  /** El conteo ciego de cierre de la cajera. null = todavía no cuenta. */
  count: { captured_at: string; captured_by: string | null; drawer: number } | null;
  /** El efectivo: ¿cuadra? `measured: false` nunca se pinta como cero. */
  verdict: { measured: boolean; difference: number | null; reason: string | null };
  /** Lo que quedaría en el corte de Kepler (`U-D-23`) con este conteo: lo contado menos las notas. null = sin conteo. */
  kepler_cut_amount: number | null;
  /** Por qué no se corta desde aquí. Mientras F2c no exista, siempre trae una. */
  reasons: string[];
}

export type PresaleRegisterOpenResponse =
  | { status: 'abierta' | 'ya_estaba'; branch: string; register: number; opening: number; cashier_code: string; opened_at: string }
  /** Kepler no confirmó si guardó: hay que volver a preguntar, no volver a abrir. */
  | { status: 'en_duda'; branch: string; register: number; reasons: string[] }
  | { status: 'rechazada'; branch: string; reasons: string[] };
