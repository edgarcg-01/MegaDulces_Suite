/**
 * `[NE.4.4]` R4a · C1 — **el sueldo pactado de una persona, con vigencia**: funciones PURAS.
 * La estructura que las sostiene es `hr.agreed_salaries` (migración `ne44a`).
 *
 * ── Qué es el sueldo pactado ─────────────────────────────────────────────────────────────────
 * Lo pactado a la semana, **antes de impuestos y deducciones de nómina**, que se reparte entre banco y
 * efectivo. D4, vuelta a firmar por Edgar el 2026-12-17, es «como hoy»: el efectivo es pactado − banco
 * pactado, igual que el Access. Por eso el pactado, **y su parte de banco**, tienen que estar en la
 * Suite, con dueño y con fecha, y no en el catálogo de un Access.
 *
 * `[NE.4.4]` R4c — ⭐ **el banco pactado no es el bruto real de NomiPAQ.** Medido en el Access (sólo
 * lectura, 2026-12-17): el banco del recibo es el del catálogo en 199 de 199 personas, y coincide con
 * el bruto de NomiPAQ en 144; en las otras 55 el bruto cambió esa semana (faltas, incapacidades) y el
 * Access no movió el efectivo. Calcular con el bruto real cambiaría lo que recibe una de cada cuatro
 * personas, y D4 dice que nadie cambia. El bruto de NomiPAQ queda como control, no como sumando.
 *
 * Medido en el Access (sólo lectura, 2026-12-17): el recibo copia el catálogo tal cual (259 de 259
 * la semana del 4-dic) y RH cambia unos 16 sueldos al mes. Un sueldo, entonces, no se edita: se
 * **releva** — se cierra el vigente el día antes y se abre otro, como la cuota de la caja de ahorro,
 * cuyas piezas de fecha se reutilizan aquí (ley 9).
 *
 * ── El dinero (ley 2) ────────────────────────────────────────────────────────────────────────
 * Centavos en `bigint`, MXN, base «a recibir semanal». No es el salario fiscal ni lleva impuestos.
 * El desglose se guarda **tal como lo trae el origen**, sin derivarlo: la regla del 10 % de
 * puntualidad y asistencia es de Dirección (ley 5) y no se escribe aquí.
 */
import { diaAnterior, esFecha, type Fecha } from '../caja-de-ahorro/padron';

export type { Fecha };

/** Los importes de un sueldo, en centavos. */
export interface ImportesDeSueldo {
  /** Lo que recibe a la semana (banco + efectivo). Siempre > 0. */
  weeklyPayMinor: bigint;
  /** El sueldo base tal como lo trae el origen. */
  baseMinor: bigint;
  pantryMinor: bigint;
  punctualityMinor: bigint;
  attendanceMinor: bigint;
  /**
   * `[NE.4.4]` R4c — La parte que se paga por banco: el bruto fiscal que NomiPAQ deposita (antes de
   * sus deducciones). Entre 0 y lo pactado. El efectivo es `weeklyPayMinor − bankMinor`.
   */
  bankMinor: bigint;
}

/** Un tramo de sueldo con vigencia. `validTo` nulo = sigue vigente. */
export interface TramoDeSueldo extends ImportesDeSueldo {
  validFrom: Fecha;
  validTo: Fecha | null;
  authority: string;
}

export type MotivoDeRechazoDeSueldo =
  | 'fecha_invalida'
  | 'importe_invalido'
  | 'autoridad_vacia'
  | 'mismo_sueldo'
  | 'fecha_no_posterior'
  | 'importe_no_exacto';

export type ResultadoDeSueldo<T> = { ok: true; valor: T } | { ok: false; motivo: MotivoDeRechazoDeSueldo; razon: string };

/** Lo que hay que escribir para relevar: cerrar el vigente (si lo hay) y abrir el nuevo. */
export interface RelevoDeSueldo {
  cierre: { validTo: Fecha } | null;
  alta: TramoDeSueldo;
}

const mal = (motivo: MotivoDeRechazoDeSueldo, razon: string): { ok: false; motivo: MotivoDeRechazoDeSueldo; razon: string } =>
  ({ ok: false, motivo, razon });

const CAMPOS: ReadonlyArray<keyof ImportesDeSueldo> = ['weeklyPayMinor', 'baseMinor', 'pantryMinor', 'punctualityMinor', 'attendanceMinor', 'bankMinor'];

function cubre(desde: Fecha, hasta: Fecha | null, fecha: Fecha): boolean {
  return desde <= fecha && (hasta === null || fecha <= hasta);
}

/** El sueldo que rige ESA fecha. `null` si ninguno la cubre — que no es lo mismo que cero. */
export function sueldoVigenteA(fecha: Fecha, tramos: readonly TramoDeSueldo[]): TramoDeSueldo | null {
  return tramos.find((t) => cubre(t.validFrom, t.validTo, fecha)) ?? null;
}

/** ¿Los importes son válidos? El semanal > 0; el desglose ≥ 0. */
export function validarImportes(i: ImportesDeSueldo): ResultadoDeSueldo<ImportesDeSueldo> {
  for (const c of CAMPOS) {
    if (typeof i[c] !== 'bigint') return mal('importe_invalido', `${c} no es un importe en centavos`);
  }
  if (i.weeklyPayMinor <= 0n) return mal('importe_invalido', 'lo que recibe a la semana es un importe mayor que cero');
  for (const c of CAMPOS.slice(1)) {
    if (i[c] < 0n) return mal('importe_invalido', `${c} no puede ser negativo`);
  }
  if (i.bankMinor > i.weeklyPayMinor) {
    return mal('importe_invalido', 'lo que va por banco no puede pasar de lo pactado: el efectivo quedaría negativo');
  }
  return { ok: true, valor: i };
}

const mismosImportes = (a: ImportesDeSueldo, b: ImportesDeSueldo): boolean => CAMPOS.every((c) => a[c] === b[c]);

/**
 * **Relevar el sueldo** desde una fecha. Si hay uno vigente ese día, se cierra el día anterior; si
 * no hay ninguno, es el primero de la persona y no cierra nada. Nunca deja hueco ni solape, y nunca
 * mete un tramo ANTES del último: la historia de lo que ya se pagó no se reescribe.
 */
export function cambiarSueldo(
  tramos: readonly TramoDeSueldo[],
  cambio: ImportesDeSueldo & { desde: Fecha; authority: string },
): ResultadoDeSueldo<RelevoDeSueldo> {
  const { desde, authority } = cambio;
  if (!esFecha(desde)) return mal('fecha_invalida', `«${String(desde)}» no es una fecha`);
  const v = validarImportes(cambio);
  if (!v.ok) return v;
  if (!authority || !authority.trim()) return mal('autoridad_vacia', 'un sueldo sin quién lo decidió no se puede auditar (ley 5)');

  const ultimo = [...tramos].sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0];
  if (ultimo && desde <= ultimo.validFrom) {
    return mal('fecha_no_posterior', `el sueldo vigente rige desde el ${ultimo.validFrom}: el nuevo tiene que empezar después`);
  }
  if (ultimo && ultimo.validTo !== null && desde <= ultimo.validTo) {
    return mal('fecha_no_posterior', `el último sueldo rige hasta el ${ultimo.validTo}: el nuevo tiene que empezar después`);
  }
  const vigente = sueldoVigenteA(desde, tramos);
  if (vigente && mismosImportes(vigente, cambio)) {
    return mal('mismo_sueldo', 'el sueldo nuevo es igual al vigente: no hay nada que cambiar');
  }
  const importes = Object.fromEntries(CAMPOS.map((c) => [c, cambio[c]])) as unknown as ImportesDeSueldo;
  return {
    ok: true,
    valor: {
      cierre: vigente ? { validTo: diaAnterior(desde) } : null,
      alta: { ...importes, validFrom: desde, validTo: null, authority: authority.trim() },
    },
  };
}

/**
 * Un importe del Access (un `Double` en pesos) a centavos **exactos**. Si no cae en un centavo
 * entero, se rechaza en vez de redondear: un sueldo redondeado en silencio es un peso que nadie
 * puede explicar.
 */
export function pesosACentavos(pesos: unknown): ResultadoDeSueldo<bigint> {
  const n = pesos === null || pesos === undefined || pesos === '' ? 0 : Number(pesos);
  if (!Number.isFinite(n)) return mal('importe_invalido', `«${String(pesos)}» no es un importe`);
  const c = Math.round(n * 100);
  if (Math.abs(n * 100 - c) > 1e-6) return mal('importe_no_exacto', `${n} no cae en un centavo entero`);
  return { ok: true, valor: BigInt(c) };
}

/**
 * `[NE.4.4]` R4b — un bono DERIVADO del Access a centavos, **redondeado a la vista**.
 *
 * Puntualidad y asistencia son el 10 % del sueldo base, y el Access las guarda con el `Double`
 * de esa multiplicación: décimas de centavo. *Cifra (2026-12-17, sólo lectura): 216 de 254
 * activos en el catálogo y 2,058 de 2,506 renglones del recibo.* No son ruido de coma flotante
 * que `pesosACentavos` pueda absolver: son fracciones reales que ningún pago puede llevar.
 *
 * ⭐ Por eso éstos dos se redondean al centavo (la mitad hacia arriba) y **sólo éstos dos**:
 * lo que se paga —`SueldoARecibir`— y el sueldo base siguen siendo exactos o rechazo. El
 * redondeo no es callado: la carga lo escribe en la autoridad de cada renglón.
 */
export function bonoACentavos(pesos: unknown): ResultadoDeSueldo<bigint> {
  const n = pesos === null || pesos === undefined || pesos === '' ? 0 : Number(pesos);
  if (!Number.isFinite(n) || n < 0) return mal('importe_invalido', `«${String(pesos)}» no es un importe`);
  // `toFixed(6)` quita primero el ruido binario (123.0049999… → 12300.5) para que la mitad suba.
  return { ok: true, valor: BigInt(Math.round(Number((n * 100).toFixed(6)))) };
}

/** Un renglón del catálogo del Access, sólo con lo que se carga. */
export interface FilaDelCatalogoAccess {
  SueldoARecibir: unknown;
  Sueldo: unknown;
  DespensaTotal: unknown;
  PuntualidadTotal: unknown;
  AsistenciaTotal: unknown;
  /** `[NE.4.4]` R4c — el banco del catálogo. Vacío = cobra todo en efectivo (21 de 254). */
  PagoBanco: unknown;
}

/** Los importes de un renglón del catálogo del Access, exactos y validados. */
export function importesDelAccess(f: FilaDelCatalogoAccess): ResultadoDeSueldo<ImportesDeSueldo> {
  const pares: Array<[keyof ImportesDeSueldo, unknown]> = [
    ['weeklyPayMinor', f.SueldoARecibir], ['baseMinor', f.Sueldo], ['pantryMinor', f.DespensaTotal],
    ['punctualityMinor', f.PuntualidadTotal], ['attendanceMinor', f.AsistenciaTotal], ['bankMinor', f.PagoBanco],
  ];
  const out: Partial<ImportesDeSueldo> = {};
  for (const [campo, valor] of pares) {
    const derivado = campo === 'punctualityMinor' || campo === 'attendanceMinor';
    const r = derivado ? bonoACentavos(valor) : pesosACentavos(valor);
    if (!r.ok) return mal(r.motivo, `${campo}: ${r.razon}`);
    out[campo] = r.valor;
  }
  return validarImportes(out as ImportesDeSueldo);
}
