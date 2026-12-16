/**
 * `[CAH.1.0a/b/c/d]` **El padrón: quién es socio, cuánto dicta el fondo y en qué estado está** —
 * funciones PURAS. La estructura que las sostiene es `CAH.0.6`
 * (`hr.savings_members` + `…_quotas` + `…_periods`).
 *
 * ── ⭐⭐ Por qué existe: acá se invierte la flecha ────────────────────────────────────────────
 *
 * `estado-de-ahorrador.ts`, su vecino, **deriva** todo del recibo: quién ahorra, cuánto y desde
 * cuándo. Eso contesta «qué pasó», y es correcto para reportar. Pero un fondo no reporta: **decide**.
 * Medido en prod el 2026-12-14 (sólo lectura, clúster `7688376744939610156`), lo que faltaba:
 *
 *   · de los **8** endpoints del módulo, los **4** que escriben son de SEMANA — ninguno toca a una persona;
 *   · tablas de padrón o membresía en toda la base: **0**;
 *   · cuentas de `cashbook` con `holder_kind='empleado'`: **0**, y las abre `asentarSemana` como
 *     efecto colateral — de quien caiga en el recibo, sin que nadie lo autorice, y **para siempre**,
 *     porque una cuenta del libro es inmutable.
 *
 * O sea: nómina decidía quién ahorra y cuánto, y el fondo se enteraba después. Acá se dicta
 * primero —se inscribe, se fija la cuota— y el recibo pasa a ser **testigo**: `contrastarRecibo`
 * es el control que avisa cuando lo descontado no es lo dictado.
 *
 * ⭐ El Excel que se reemplaza SÍ tenía padrón: columna `No.` (el número de ahorrador) y columna
 * `ESTATUS` (`SI AHORRA`, `NO AHORRA`, `INACTIVO POR INCAPACIDAD`, `FUERA DE CAJA`). El reemplazo
 * no puede hacer menos que lo reemplazado.
 *
 * ── Lo que este archivo NO hace ──────────────────────────────────────────────────────────────
 *
 *  · **No abre cuentas de `cashbook`.** Eso es un efecto del acto de alta (C2) y pasa en la misma
 *    transacción, no acá: este archivo es puro y no toca base.
 *  · **No calcula el interés ni el rendimiento.** La tasa del préstamo vive en `hr.savings_loan_terms`
 *    (`CAH.0.4`) y espera a `D3`; el reparto de fin de ciclo, a `D6`.
 *  · **No sabe si a la persona se le entregó su dinero.** Sigue valiendo lo que declara su vecino:
 *    no hay concepto de devolución en el recibo (`entregadoConocido: false`).
 *
 * ── Las fechas ───────────────────────────────────────────────────────────────────────────────
 * Todas son `YYYY-MM-DD` y se comparan como texto, que para ese formato es el orden real. `null`
 * en un `hasta` significa **sigue vigente**, nunca «terminó hoy».
 *
 * ── El dinero ────────────────────────────────────────────────────────────────────────────────
 * Centavos en `bigint`, como todo el frente. La cuota es una **retención neta** del recibo: no
 * lleva impuestos ni los causa.
 */

/** Una fecha `YYYY-MM-DD`. El tipo no la valida: `esFecha()` sí. */
export type Fecha = string;

/** Los dos estados que puede tener un socio DENTRO de su membresía. La baja no es un estado: es su fin. */
export type EstadoDeSocio = 'activo' | 'suspendido';

/** Una membresía: quién es socio, con su número. */
export interface Socio {
  employeeCode: string;
  /** El `No.` del libro. No se repite ni se reutiliza. */
  memberNo: number;
  joinedOn: Fecha;
  /** `null` = sigue siendo socio. */
  leftOn: Fecha | null;
  leftReason: string | null;
  authority: string;
}

/** Lo que el fondo DICTA que se le descuente, con vigencia. */
export interface Cuota {
  /** Centavos. Siempre > 0: una cuota de cero es una suspensión, no una cuota. */
  weeklyAmountMinor: bigint;
  validFrom: Fecha;
  /** `null` = sigue vigente. */
  validTo: Fecha | null;
  authority: string;
}

/** Un tramo de estado dentro de la membresía. */
export interface TramoDeEstado {
  status: EstadoDeSocio;
  /** Obligatorio al suspender: una pausa sin motivo no se puede auditar. */
  reason: string | null;
  validFrom: Fecha;
  validTo: Fecha | null;
  authority: string;
}

/** Por qué un acto del padrón no se puede ejecutar. Son los rechazos que NO dependen de la base. */
export type MotivoDeRechazoDelPadron =
  | 'empleado_vacio'
  | 'numero_invalido'
  | 'fecha_invalida'
  | 'cuota_invalida'
  | 'autoridad_vacia'
  | 'motivo_vacio'
  | 'ya_dado_de_baja'
  | 'sin_tramo_abierto'
  | 'sin_cuota_vigente'
  | 'fecha_anterior_al_alta'
  | 'fecha_no_posterior'
  | 'baja_antes_del_ultimo_cambio'
  | 'mismo_estado'
  | 'misma_cuota';

export type Resultado<T> = { ok: true; valor: T } | { ok: false; motivo: MotivoDeRechazoDelPadron; razon: string };

const mal = (motivo: MotivoDeRechazoDelPadron, razon: string): { ok: false; motivo: MotivoDeRechazoDelPadron; razon: string } =>
  ({ ok: false, motivo, razon });
const bien = <T>(valor: T): { ok: true; valor: T } => ({ ok: true, valor });

/** `YYYY-MM-DD` y que el día exista de verdad: `2026-02-30` NO es una fecha. */
export function esFecha(f: unknown): f is Fecha {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const d = new Date(f + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
}

/** El día anterior, para cerrar una vigencia sin dejar hueco ni solape. */
export function diaAnterior(f: Fecha): Fecha {
  const d = new Date(f + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** ¿La vigencia `[desde, hasta]` cubre esta fecha? `hasta` nulo = sin fin. */
function cubre(desde: Fecha, hasta: Fecha | null, fecha: Fecha): boolean {
  return desde <= fecha && (hasta === null || fecha <= hasta);
}

// ── Leer el padrón a una fecha ────────────────────────────────────────────────────────────────

/** La cuota que rige ESA fecha. `null` si ninguna la cubre — que no es lo mismo que cero. */
export function cuotaVigenteA(fecha: Fecha, cuotas: readonly Cuota[]): Cuota | null {
  return cuotas.find((c) => cubre(c.validFrom, c.validTo, fecha)) ?? null;
}

/** El estado que rige ESA fecha. `null` si ningún tramo la cubre. */
export function estadoVigenteA(fecha: Fecha, tramos: readonly TramoDeEstado[]): TramoDeEstado | null {
  return tramos.find((t) => cubre(t.validFrom, t.validTo, fecha)) ?? null;
}

/** ¿Era socio esa fecha? La baja cuenta: el día de la baja todavía lo era. */
export function eraSocioA(fecha: Fecha, socio: Socio): boolean {
  return cubre(socio.joinedOn, socio.leftOn, fecha);
}

// ── Los actos ─────────────────────────────────────────────────────────────────────────────────

export interface Alta {
  socio: Socio;
  cuota: Cuota;
  tramo: TramoDeEstado;
}

/**
 * ⭐⭐ **Inscribir.** Produce las tres filas del alta, o dice por qué no se puede. Lo que la base
 * garantiza (número único, persona no inscrita dos veces) NO se repite acá: duplicar un candado
 * en dos lugares es cómo se separan.
 */
export function inscribir(datos: {
  employeeCode: string;
  memberNo: number;
  joinedOn: Fecha;
  weeklyAmountMinor: bigint;
  authority: string;
}): Resultado<Alta> {
  const { employeeCode, memberNo, joinedOn, weeklyAmountMinor, authority } = datos;
  if (!employeeCode || !employeeCode.trim()) return mal('empleado_vacio', 'el alta necesita a quién se inscribe');
  if (!Number.isInteger(memberNo) || memberNo <= 0) return mal('numero_invalido', 'el número de ahorrador es un entero mayor que cero');
  if (!esFecha(joinedOn)) return mal('fecha_invalida', `«${String(joinedOn)}» no es una fecha`);
  if (typeof weeklyAmountMinor !== 'bigint' || weeklyAmountMinor <= 0n) {
    return mal('cuota_invalida', 'la cuota semanal es un importe mayor que cero; una cuota de cero es una suspensión, no un alta');
  }
  if (!authority || !authority.trim()) return mal('autoridad_vacia', 'un alta sin quién la autorizó no se puede auditar (ley 5)');

  return bien({
    socio: { employeeCode: employeeCode.trim(), memberNo, joinedOn, leftOn: null, leftReason: null, authority: authority.trim() },
    cuota: { weeklyAmountMinor, validFrom: joinedOn, validTo: null, authority: authority.trim() },
    tramo: { status: 'activo', reason: null, validFrom: joinedOn, validTo: null, authority: authority.trim() },
  });
}

/**
 * `[CAH.2.1]` La vigencia que empezó más tarde: la única que un cambio nuevo puede relevar.
 *
 * ⛔ Medido contra Postgres el 2026-12-16: `cuotaVigenteA(desde)` sola no basta. Con una fecha que cae
 * en una vigencia YA CERRADA, el relevo cerraba la vigencia ABIERTA con un fin anterior a su inicio, y
 * la base lo rechazaba con su `CHECK` (un 500, `23514`). Corregir la historia no es un cambio nuevo.
 */
function laUltima<T extends { validFrom: Fecha }>(vigencias: readonly T[]): T | null {
  return vigencias.reduce<T | null>((u, v) => (u === null || v.validFrom > u.validFrom ? v : u), null);
}

/** El par que cambia una vigencia: cerrar la que regía y abrir la nueva. */
export interface Relevo<T> {
  cierre: { validTo: Fecha };
  alta: T;
}

/**
 * **Cambiar la cuota** desde una fecha. Cierra la vigente el día anterior y abre la nueva: sin
 * hueco y sin solape, que es lo que el `EXCLUDE` de la base exige.
 */
export function cambiarCuota(
  socio: Socio,
  cuotas: readonly Cuota[],
  cambio: { desde: Fecha; weeklyAmountMinor: bigint; authority: string },
): Resultado<Relevo<Cuota>> {
  const { desde, weeklyAmountMinor, authority } = cambio;
  if (socio.leftOn !== null) return mal('ya_dado_de_baja', `${socio.employeeCode} salió del fondo el ${socio.leftOn}`);
  if (!esFecha(desde)) return mal('fecha_invalida', `«${String(desde)}» no es una fecha`);
  if (desde < socio.joinedOn) return mal('fecha_anterior_al_alta', `la cuota no puede regir desde antes del alta (${socio.joinedOn})`);
  if (typeof weeklyAmountMinor !== 'bigint' || weeklyAmountMinor <= 0n) {
    return mal('cuota_invalida', 'la cuota semanal es un importe mayor que cero');
  }
  if (!authority || !authority.trim()) return mal('autoridad_vacia', 'un cambio de cuota sin quién lo autorizó no se puede auditar (ley 5)');

  const vigente = cuotaVigenteA(desde, cuotas);
  if (!vigente) return mal('sin_cuota_vigente', `no hay cuota que rija el ${desde}: no hay qué relevar`);
  if (vigente.weeklyAmountMinor === weeklyAmountMinor) {
    return mal('misma_cuota', 'la cuota nueva es igual a la vigente: no hay nada que cambiar');
  }
  if (desde <= vigente.validFrom) {
    return mal('fecha_no_posterior', `la cuota nueva tiene que empezar después del ${vigente.validFrom}, no el mismo día`);
  }
  const ultima = laUltima(cuotas);
  if (ultima && desde <= ultima.validFrom) {
    return mal('fecha_no_posterior', `la cuota vigente rige desde el ${ultima.validFrom}: un cambio tiene que empezar después de esa fecha`);
  }

  return bien({
    cierre: { validTo: diaAnterior(desde) },
    alta: { weeklyAmountMinor, validFrom: desde, validTo: null, authority: authority.trim() },
  });
}

/**
 * **Suspender o reanudar.** Es el mismo acto con dos destinos, por eso es una sola función: la
 * persona sigue siendo socia y lo único que cambia es si el fondo le espera descuento.
 */
export function cambiarEstado(
  socio: Socio,
  tramos: readonly TramoDeEstado[],
  cambio: { desde: Fecha; status: EstadoDeSocio; reason: string | null; authority: string },
): Resultado<Relevo<TramoDeEstado>> {
  const { desde, status, authority } = cambio;
  const reason = cambio.reason?.trim() || null;
  if (socio.leftOn !== null) return mal('ya_dado_de_baja', `${socio.employeeCode} salió del fondo el ${socio.leftOn}`);
  if (!esFecha(desde)) return mal('fecha_invalida', `«${String(desde)}» no es una fecha`);
  if (desde < socio.joinedOn) return mal('fecha_anterior_al_alta', `el estado no puede regir desde antes del alta (${socio.joinedOn})`);
  if (status === 'suspendido' && !reason) return mal('motivo_vacio', 'una suspensión sin motivo no se puede auditar: quién y por qué');
  if (!authority || !authority.trim()) return mal('autoridad_vacia', 'un cambio de estado sin quién lo autorizó no se puede auditar (ley 5)');

  const vigente = estadoVigenteA(desde, tramos);
  if (!vigente) return mal('sin_tramo_abierto', `no hay estado que rija el ${desde}: no hay qué relevar`);
  if (vigente.status === status) return mal('mismo_estado', `ya estaba «${status}» el ${desde}`);
  if (desde <= vigente.validFrom) {
    return mal('fecha_no_posterior', `el estado nuevo tiene que empezar después del ${vigente.validFrom}, no el mismo día`);
  }
  const ultimo = laUltima(tramos);
  if (ultimo && desde <= ultimo.validFrom) {
    return mal('fecha_no_posterior', `el estado vigente rige desde el ${ultimo.validFrom}: un cambio tiene que empezar después de esa fecha`);
  }

  return bien({
    cierre: { validTo: diaAnterior(desde) },
    alta: { status, reason, validFrom: desde, validTo: null, authority: authority.trim() },
  });
}

export interface Baja {
  socio: { leftOn: Fecha; leftReason: string };
  /** El tramo abierto se cierra el día de la baja; la cuota también. */
  cierreDelTramo: { validTo: Fecha };
  cierreDeLaCuota: { validTo: Fecha } | null;
}

/**
 * **Dar de baja.** Cierra la membresía y sus vigencias abiertas el mismo día. ⛔ No entrega el
 * dinero: eso es `CAH.1.1c` y necesita el libro. Lo que esta función garantiza es que, después de
 * la baja, el fondo deja de esperarle descuento a esa persona.
 */
export function darDeBaja(
  socio: Socio,
  cuotas: readonly Cuota[],
  tramos: readonly TramoDeEstado[],
  baja: { el: Fecha; reason: string },
): Resultado<Baja> {
  const { el } = baja;
  const reason = baja.reason?.trim() || '';
  if (socio.leftOn !== null) return mal('ya_dado_de_baja', `${socio.employeeCode} ya salió del fondo el ${socio.leftOn}`);
  if (!esFecha(el)) return mal('fecha_invalida', `«${String(el)}» no es una fecha`);
  if (el < socio.joinedOn) return mal('fecha_anterior_al_alta', `la baja no puede ser antes del alta (${socio.joinedOn})`);
  if (!reason) return mal('motivo_vacio', 'una baja sin motivo no se puede auditar: por qué salió');

  const tramo = estadoVigenteA(el, tramos);
  if (!tramo) return mal('sin_tramo_abierto', `no hay estado que rija el ${el}: el padrón de esta persona está incompleto`);
  const cuota = cuotaVigenteA(el, cuotas);
  // `[CAH.2.1]` La baja cierra lo ABIERTO el día `el`: si un cambio empezó después, cerrarlo antes de
  // su inicio es lo que la base rechaza con su `CHECK` (un 500 medido el 2026-12-16).
  const ultimoCambio = [laUltima(tramos), laUltima(cuotas)].reduce<Fecha | null>(
    (u, v) => (v && (u === null || v.validFrom > u) ? v.validFrom : u), null);
  if (ultimoCambio && el < ultimoCambio) {
    return mal('baja_antes_del_ultimo_cambio', `el último cambio de esta persona rige desde el ${ultimoCambio}: la baja no puede ser antes`);
  }

  return bien({
    socio: { leftOn: el, leftReason: reason },
    cierreDelTramo: { validTo: el },
    cierreDeLaCuota: cuota ? { validTo: el } : null,
  });
}

// ── ⭐⭐ El recibo como TESTIGO (`CAH.1.0d`) ──────────────────────────────────────────────────

/** Qué dice el contraste entre lo que el fondo dictó y lo que el recibo descontó. */
export type MarcaDelRecibo =
  | 'cuadra'
  | 'importe_distinto'
  | 'sin_descuento'
  | 'descuento_en_suspension'
  | 'no_es_socio'
  | 'sin_cuota_dictada';

export interface ContrasteDelRecibo {
  employeeCode: string;
  semana: Fecha;
  marca: MarcaDelRecibo;
  /** Lo que el fondo dictó, en centavos. `null` cuando no hay cuota que rija. */
  dictado: bigint | null;
  /** Lo que el recibo descontó, en centavos. `null` cuando no descontó nada. */
  descontado: bigint | null;
  /** En palabras, listo para mostrar. */
  explicacion: string;
}

const pesos = (c: bigint): string => {
  const neg = c < 0n;
  const s = (neg ? -c : c).toString().padStart(3, '0');
  const ent = s.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}$${ent}.${s.slice(-2)}`;
};

/**
 * ⭐⭐ **El control que invierte la flecha.** Compara una semana del recibo contra lo que el fondo
 * dictó para esa persona esa semana.
 *
 * `socio` en `null` significa que el recibo descontó caja de ahorro a alguien que **no está en el
 * padrón** — que es exactamente lo que hoy le abre una cuenta inmutable del libro sin que nadie lo
 * autorice. Ésa es la marca más importante de las seis.
 */
export function contrastarRecibo(entrada: {
  employeeCode: string;
  semana: Fecha;
  descontado: bigint | null;
  socio: Socio | null;
  cuotas: readonly Cuota[];
  tramos: readonly TramoDeEstado[];
}): ContrasteDelRecibo {
  const { employeeCode, semana, descontado, socio, cuotas, tramos } = entrada;
  const base = { employeeCode, semana, descontado };

  if (!socio || !eraSocioA(semana, socio)) {
    return {
      ...base, marca: 'no_es_socio', dictado: null,
      explicacion: descontado !== null
        ? `el recibo descontó ${pesos(descontado)} y esta persona no era socia esa semana: nadie la inscribió`
        : 'esta persona no era socia esa semana',
    };
  }

  const tramo = estadoVigenteA(semana, tramos);
  const suspendido = tramo?.status === 'suspendido';

  if (suspendido) {
    if (descontado === null) {
      return { ...base, marca: 'cuadra', dictado: null, explicacion: `suspendido${tramo?.reason ? ` (${tramo.reason})` : ''}: no se le esperaba descuento` };
    }
    return {
      ...base, marca: 'descuento_en_suspension', dictado: null,
      explicacion: `el recibo descontó ${pesos(descontado)} estando suspendido${tramo?.reason ? ` (${tramo.reason})` : ''}`,
    };
  }

  const cuota = cuotaVigenteA(semana, cuotas);
  if (!cuota) {
    return {
      ...base, marca: 'sin_cuota_dictada', dictado: null,
      explicacion: descontado !== null
        ? `el recibo descontó ${pesos(descontado)} y el fondo no tenía cuota dictada esa semana`
        : 'el fondo no tenía cuota dictada esa semana',
    };
  }

  if (descontado === null) {
    return { ...base, marca: 'sin_descuento', dictado: cuota.weeklyAmountMinor, explicacion: `el fondo dictó ${pesos(cuota.weeklyAmountMinor)} y el recibo no descontó nada` };
  }
  if (descontado !== cuota.weeklyAmountMinor) {
    return {
      ...base, marca: 'importe_distinto', dictado: cuota.weeklyAmountMinor,
      explicacion: `el fondo dictó ${pesos(cuota.weeklyAmountMinor)} y el recibo descontó ${pesos(descontado)}`,
    };
  }
  return { ...base, marca: 'cuadra', dictado: cuota.weeklyAmountMinor, explicacion: `${pesos(descontado)}, como se dictó` };
}

/** Las marcas que son trabajo para alguien. `cuadra` no lo es. */
export function esMarcaQuePideAtencion(m: MarcaDelRecibo): boolean {
  return m !== 'cuadra';
}

// ── ⛔⛔ Registrar la semana frena si el recibo descuenta a quien no es socio (`CAH.1.2b`) ────────

/**
 * **A quién le descontó el recibo de una semana sin que fuera socio el día del pago.** Devuelve los
 * números de empleado, sin repetir y ordenados. Si devuelve alguno, la semana **no entra al libro**.
 *
 * ── Por qué frena la semana entera ────────────────────────────────────────────────────────────
 * Registrar abre las cuentas del ahorrador en el libro, y una cuenta del libro es **inmutable**.
 * Sin este freno, registrar le abría cuenta a quien cayera en el recibo, sin que RH lo inscribiera.
 * Y la semana entra entera o no entra, igual que con un conflicto: dejar fuera a una persona y
 * registrar al resto daría una semana que parece completa sin estarlo.
 *
 * ── Por qué el día de PAGO y no el sábado que nombra la semana ────────────────────────────────
 * Lo que se registra es dinero retenido, y se retiene el día que se paga el recibo. Quien entró a
 * mitad de semana y cobró ese recibo ya era socio cuando se le descontó.
 *
 * Una persona puede tener varias membresías (se dio de baja y volvió a entrar). Basta con que
 * **una** la cubra ese día. Las membresías borradas no deben venir aquí: las filtra quien las lee.
 */
export function sinSerSociosAlPagar(
  asientos: readonly { employeeCode: string; paidOn: Fecha }[],
  membresias: readonly Socio[],
): string[] {
  const porPersona = new Map<string, Socio[]>();
  for (const m of membresias) {
    const g = porPersona.get(m.employeeCode);
    if (g) g.push(m); else porPersona.set(m.employeeCode, [m]);
  }
  const fuera = new Set<string>();
  for (const a of asientos) {
    const suyas = porPersona.get(a.employeeCode) ?? [];
    if (!suyas.some((m) => eraSocioA(a.paidOn, m))) fuera.add(a.employeeCode);
  }
  return [...fuera].sort();
}
