/**
 * `[CAH.1.3]` **Deshacer una semana de caja de ahorro ya asentada** — funciones PURAS.
 *
 * ⭐⭐ **Acá NO se inventa el reverso: el libro ya lo sabe hacer.** Lo medido en prod el
 * 2026-12-11 (sólo lectura, clúster `7688376744939610156`) es que `cashbook` trae el mecanismo
 * entero y con dientes, y que **ninguno de esos dientes es código nuestro**:
 *
 *   · `cashbook.entries.reverses_entry_id` con `UNIQUE` → **un asiento se revierte UNA vez**.
 *   · `CHECK cashbook_reversa_con_motivo` → una reversa **exige motivo y autorizador**. No se
 *     puede asentar una reversa sin que otra persona la firme: lo impide la base, no un `if`.
 *   · `cashbook.authorize_request` → **quien registra no autoriza lo suyo** (B10, B43), y rechaza
 *     la reversa de una reversa y la segunda reversa del mismo asiento.
 *   · `cashbook._espejo(entry)` → arma las líneas contrarias (y las piezas) a partir del asiento
 *     original. **El importe contrario no lo calculamos nosotros.**
 *
 * Por eso este archivo **no construye asientos**. Decide tres cosas que el servicio no debe
 * decidir solo, y que la pantalla tiene que poder repetir sin consultar a nadie:
 *
 *   1. **Qué asientos de la semana se pueden revertir hoy** y cuáles ya no.
 *   2. **En qué estado está la semana entera**, que es lo que una persona mira antes de decidir.
 *   3. **Con qué llave se pide cada reversa**, para que pedirla dos veces no cree dos solicitudes.
 *
 * ── Por qué una solicitud POR ASIENTO y un acto POR SEMANA ───────────────────────────────────
 *
 * El libro razona por asiento y así debe quedar: cada persona revertida tiene su propio renglón,
 * su motivo y su firma, y el rastro se lee sin desarmar un lote. Pero una semana tiene **112–120
 * asientos** (medido sobre las últimas 8 semanas con dato), y pedir 120 reversas a mano es la ley
 * 13 rota de la forma más cara. Entonces: **el lote vive en la API y en la pantalla, nunca en el
 * libro**. Un acto, 120 solicitudes, 120 firmas de una sola vez — y si mañana alguien revierte
 * un solo asiento desde el libro, esto lo ve y lo dice (`mixta`).
 *
 * ── El motivo ────────────────────────────────────────────────────────────────────────────────
 *
 * La única regla que se verifica acá es la **misma** que la base: motivo no vacío. ⛔ No se
 * inventa un largo mínimo: un número escrito en el código es justo lo que la ley 5 prohíbe. Si
 * algún día se exige más, es un dato con dueño y vigencia, no una constante.
 */

import { createHash } from 'node:crypto';

/** Un asiento de la semana, tal como el libro lo tiene hoy. Lo arma el servicio al leer. */
export interface AsientoDeLaSemana {
  /** `cashbook.entries.id` del asiento original. */
  readonly entryId: string;
  readonly empleado: string;
  readonly nombre: string;
  /** `056` ahorro · `057` préstamo. */
  readonly concepto: string;
  /** Centavos de MXN, positivos, **sin impuestos** (es una deducción). */
  readonly centavos: string;
  /** Ya existe un asiento contrario que lo revierte. */
  readonly yaRevertido: boolean;
  /** Ya hay una solicitud de reversa **viva** (pendiente y sin vencer) esperando otra firma. */
  readonly reversaPedida: boolean;
  /**
   * Cuántas solicitudes de reversa de este asiento ya **murieron** (rechazadas o vencidas).
   *
   * ⛔ No es decoración: sin esto, una solicitud vencida deja el asiento **imposible de volver a
   * pedir**. Ver `llaveDeReverso`.
   */
  readonly intentosMuertos: number;
}

/**
 * El estado de la semana entera.
 *
 * `mixta` no es un caso teórico: alguien puede revertir un asiento suelto desde el libro, y
 * entonces la semana no está ni asentada ni revertida. Se nombra en vez de promediarse.
 */
export type EstadoDelReverso = 'sin_asentar' | 'asentada' | 'reversa_pedida' | 'revertida' | 'mixta';

export interface PlanDeReverso {
  readonly estado: EstadoDelReverso;
  /** Los que hoy se pueden pedir: ni revertidos ni ya pedidos. */
  readonly porPedir: readonly AsientoDeLaSemana[];
  /** Los que ya tienen solicitud y esperan la firma de otra persona. */
  readonly porAutorizar: readonly AsientoDeLaSemana[];
  /** Los que ya quedaron revertidos. */
  readonly yaRevertidos: readonly AsientoDeLaSemana[];
  /** Cuánto dinero se devolvería si se pidiera y se autorizara todo lo pendiente. */
  readonly centavosPorRevertir: string;
  /** Cuánto ya se devolvió. */
  readonly centavosRevertidos: string;
}

const suma = (xs: readonly AsientoDeLaSemana[]): string =>
  xs.reduce((a, x) => a + BigInt(x.centavos), 0n).toString();

/**
 * Clasifica la semana. **No decide si se puede pedir**: eso lo decide el permiso y la persona.
 * Decide qué hay, que es otra cosa.
 */
export function planDeReverso(asientos: readonly AsientoDeLaSemana[]): PlanDeReverso {
  const yaRevertidos = asientos.filter((a) => a.yaRevertido);
  const porAutorizar = asientos.filter((a) => !a.yaRevertido && a.reversaPedida);
  const porPedir = asientos.filter((a) => !a.yaRevertido && !a.reversaPedida);

  let estado: EstadoDelReverso;
  if (asientos.length === 0) estado = 'sin_asentar';
  else if (yaRevertidos.length === asientos.length) estado = 'revertida';
  else if (yaRevertidos.length > 0) estado = 'mixta';
  else if (porAutorizar.length === asientos.length) estado = 'reversa_pedida';
  else if (porAutorizar.length > 0) estado = 'mixta';
  else estado = 'asentada';

  return {
    estado,
    porPedir,
    porAutorizar,
    yaRevertidos,
    centavosPorRevertir: suma([...porPedir, ...porAutorizar]),
    centavosRevertidos: suma(yaRevertidos),
  };
}

/**
 * La llave con la que se pide la reversa de UN asiento.
 *
 * ⭐ Es **determinista a partir del asiento**: pedir la reversa de la misma semana dos veces
 * manda el mismo `request_id`, y `cashbook.create_request` devuelve la solicitud que ya existía
 * en vez de crear otra. La idempotencia no la cuida un `if` nuestro: la cuida la base, porque le
 * llega la misma llave.
 *
 * ⚠️ Si el **motivo** cambia, la base rechaza con `cashbook_peticion_reusada`. Es a propósito:
 * cambiar en silencio el porqué de una reversa ya pedida borraría el rastro de la primera.
 *
 * ⛔⛔ **Por qué lleva `intentos`, y por qué sin eso el acto se rompe solo a las 72 horas.**
 * Toda solicitud del libro **vence** (`cashbook_solicitud_sin_plazo`; hoy, 72 h). Y
 * `cashbook.create_request`, si encuentra el mismo `request_id` con el mismo contenido,
 * **devuelve la solicitud vieja** sin mirar si venció. Con una llave que dependiera sólo del
 * asiento, la secuencia sería: se pide la reversa → nadie firma en 72 h → la solicitud vence →
 * volver a pedirla devuelve **esa misma solicitud vencida**, y autorizarla falla con
 * `cashbook_solicitud_vencida` **para siempre**. El asiento quedaría imposible de revertir
 * desde el sistema, que es justo lo que este item vino a arreglar.
 *
 * Entonces la llave cuenta también **cuántos intentos murieron**: mientras la solicitud esté
 * viva, el número no cambia y pedir dos veces sigue siendo idempotente; cuando muere, el número
 * sube y la siguiente petición es una solicitud nueva, con su propio rastro.
 */
export function llaveDeReverso(entryId: string, intentos = 0): string {
  const h = createHash('sha256').update(`caja-de-ahorro:reverso:${entryId}:${intentos}`, 'utf8').digest('hex');
  // UUID v5-ish: se fijan versión (5) y variante (RFC 4122) para que sea un uuid válido.
  const v = (5).toString(16);
  const variante = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return [h.slice(0, 8), h.slice(8, 12), v + h.slice(13, 16), variante + h.slice(17, 20), h.slice(20, 32)].join('-');
}

/** El motivo que la base va a exigir igual. Devuelve el texto limpio o `null` si no sirve. */
export function motivoDeReverso(motivo: string | null | undefined): string | null {
  const t = (motivo ?? '').trim();
  return t.length > 0 ? t : null;
}
