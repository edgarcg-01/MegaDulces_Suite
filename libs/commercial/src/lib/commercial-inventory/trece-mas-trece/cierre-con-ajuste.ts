/**
 * ⭐⭐ `[ICR.13+13.O15]` **El cierre del 13+13 con su ajuste: qué número queda de cada producto.**
 *
 * Función pura: es la regla entera y se prueba sin base. El servicio (`Recuento13Service.cerrarConAjuste`) sólo lee el
 * modelo reconstruido y escribe lo que sale de aquí en el renglón (`final_qty`, `adjustment_qty`, `adjustment_action`),
 * que es lo que el ajuste a Kepler (`ajuste-kepler`) ya sabe leer.
 *
 * ── La regla (Edgar, 2026-12-08 23:40, al cerrar INV-2026-00027) ─────────────────────────────────────────────────
 * **Sólo lo CONFIRMADO mueve Kepler.** Lo demás se queda como dice Kepler y se declara como salvedad.
 *   · A1 — lo resolvió otro testigo: recuento ciego, tercer conteo con mayoría o una búsqueda hecha por otra persona.
 *   · B  — lo contado coincide con Kepler dentro de la tolerancia (±2 % o 1).
 * NO se ajusta:
 *   · A2 — tercer conteo sin mayoría (D3, pendiente de Edgar), o tomado antes del arreglo de tienda y ambiguo.
 *   · U  — «confirmado» cuyo final es otro testigo multiplicado por un empaque: la firma de un error de unidad (E25).
 *   · C0/C1/C2 — diferencia sin confirmar (recuento o tercer conteo pendiente; sobrante sin verificar).
 *   · D  — Kepler lo tiene y nadie lo encontró (búsqueda pendiente). ⛔ Aquí es donde el cuadre a cero borraría
 *          mercancía: en un 13+13 NADA pasa a cero solo (D1, regla 2).
 *   · E1 — Kepler negativo y nada contado: los negativos se quedan (Edgar, «No, se quedan»).
 *   · E0 — cero y cero: no hay nada que mover.
 *   · N  — capturado en caja o paquete sin equivalencia a la unidad base: no se puede comparar con Kepler.
 *   · X  — el renglón no está en el modelo (sin teórico y sin captura).
 *   · K  — el producto no tiene clave de Kepler: Kepler no lo puede recibir (O15.1; en INV-2026-00027, un jamoncillo
 *          contado como sobrante habría bloqueado la generación de TODOS los lotes).
 *
 * El número que se escribe es el del MODELO (`final`), el mismo que ve el panel; la tolerancia y la criba de
 * unidades son las del rastrillo que Edgar aprobó (`propuesta.js`, 2026-12-08).
 *
 * ── `[ICR.13+13.O15.3]` El modo «tal cual» (Edgar, 2026-12-09, al cerrar INV-2026-00027) ─────────────────────────
 * «Armemos ya el ajuste: lo que se vendió queda igual; los contados con faltante quedan como se contaron (si la
 * diferencia es muy alta no se escribe); los no encontrados se mandan a cero». Muy alta = **más de 50 %** del mayor de
 * los dos números. Es una decisión de Dirección al cerrar, no el default: «sólo lo confirmado» sigue siendo la regla.
 *   · C0/C1/C2/A2 — se ajustan a lo contado si la diferencia es de 50 % o menos; si es mayor → **CX**, como Kepler.
 *          Un sobrante de lo que Kepler tenía en cero es 100 %: se queda. La criba de unidades (U) también aplica.
 *   · D  — a **cero**, salvo que se haya vendido después del corte → **DV**, como Kepler (la venta prueba que existe).
 *          Si la venta no se pudo medir, el servicio no cierra en este modo (no adivina).
 *   · E1, U, N, X, K — igual que en «sólo lo confirmado»: no se ajustan.
 *
 * ── `[ICR.RD2]` El conteo y reconteo de diferencias (Edgar, 2026-12-14, D31 y D35) ─────────────────────────────────
 *   · P  — pasó a Prevención (el reconteo no cuadró, nadie lo encontró, sobrante o la hora de corte): se queda como
 *          Kepler en CUALQUIER modo. El modelo le pone el valor de Kepler como final; sin esta clase caería en A1 y se
 *          escribiría como «confirmado» con ajuste cero, que es afirmar lo que nadie verificó.
 *
 * ── `[ICR.8E.33]` El modo «inicial» (Edgar, 2026-12-27, INV-2026-00031) ──────────────────────────────────────────
 * «Dos tercios, y lo demás se hace el ajuste»: el inventario se cierra PARCIAL con su ajuste inicial, Prevención revisa
 * lo que más dinero trae y, cuando termina, el inventario se finaliza.
 *   · P — lo más caro sin confirmar, hasta juntar la parte del dinero que decidió Dirección (`parte-a-prevencion.ts`), y
 *          lo que no se puede ajustar sin verlo: sin equivalencia de unidad, o con la unidad en duda y sin costo.
 *   · I — el resto sin confirmar: se ajusta a lo contado, o a cero si nadie lo encontró. NO es «confirmado» (A1).
 *          Fuera del corte no se aplica el tope de 50 %: lo que podría pesar ya está en Prevención.
 *   · DV — nadie lo encontró y se vendió después del corte: existe, se queda como Kepler (si no entró al corte).
 *
 * `[ICR.8E.23]` Lo que el supervisor apartó por dudoso es **P** en cualquier modo, aunque esté confirmado.
 */

export type ClaseAlCierre = 'A1' | 'B' | 'A2' | 'U' | 'C0' | 'C1' | 'C2' | 'CX' | 'D' | 'DV' | 'E1' | 'E0' | 'N' | 'X' | 'K' | 'P' | 'I';

/**
 * `[ICR.13+13.O15.3]` Qué ajusta el cierre: sólo lo confirmado (default), tal cual salió el inventario, o
 * `[ICR.8E.33]` el ajuste inicial (lo más caro sin confirmar pasa a Prevención y lo demás se ajusta).
 */
export type ModoDeCierre = 'solo_confirmado' | 'tal_cual' | 'inicial';
export const MODOS_DE_CIERRE: readonly ModoDeCierre[] = ['solo_confirmado', 'tal_cual', 'inicial'];

/** `[O15.3]` En «tal cual», la diferencia sin confirmar más alta que se escribe (Edgar, 2026-12-09: «más de 50 %» no se escribe). */
export const TOPE_SIN_CONFIRMAR = 0.5;

/** `[O15.3]` Las clases sin confirmar que «tal cual» lleva a lo contado (dentro del tope). */
const SIN_CONFIRMAR: ReadonlySet<ClaseAlCierre> = new Set<ClaseAlCierre>(['C0', 'C1', 'C2', 'A2']);

/** Las únicas clases que mueven Kepler. */
export const CLASES_QUE_AJUSTAN: ReadonlySet<ClaseAlCierre> = new Set<ClaseAlCierre>(['A1', 'B']);

/** Lo que el modelo dice de UN producto al cierre. */
export interface LecturaDelModelo {
  /** `Cajon` del modelo, o `resuelto`. */
  cajon: string;
  /** Quién lo resolvió (`mayoria`, `busqueda_encontro`…); `null` si no está resuelto. */
  por: string | null;
  /** Lo contado (suma de las capturas, en la unidad base). */
  contado: number;
  /** El número final del modelo. */
  final: number;
  /** Tipos de tarea vivos sobre el producto. */
  pendientes: readonly string[];
}

export interface ProductoAlCierre {
  /** Kepler en la foto del corte (`expected_qty`); `null` = sin teórico (cuenta como 0). */
  kepler: number | null;
  /** `null` = el modelo no tiene el producto. */
  modelo: LecturaDelModelo | null;
  /** Capturado en caja/paquete sin equivalencia (la misma regla que bloquea el ajuste). */
  sin_equivalencia: boolean;
  /** El producto no tiene clave de Kepler (SKU vacío): no se puede ajustar en Kepler. */
  sin_clave?: boolean;
  /** Factores de empaque conocidos (escalera de Kepler y descripción), para la criba de unidades. */
  factores: readonly number[];
  /**
   * `[O15.3]` ¿Se vendió después del corte? (tickets de mostrador de Kepler). `null`/ausente = no se midió: en «tal
   * cual» un no encontrado sin esta medición se queda como Kepler.
   */
  vendido_despues_del_corte?: boolean | null;
  /** `[ICR.8E.32]` Cantidad final que se autorizó con el acta ya firmada (con su causa). `null`/ausente = no hay. */
  corregido?: number | null;
  /** `[ICR.8E.23]` El supervisor lo apartó por dudoso, con este motivo: no se ajusta en ningún modo y va a Prevención. */
  apartado?: string | null;
  /** `[ICR.8E.33]` En el modo «inicial»: ¿entró al corte del dinero que revisa Prevención? Ausente = no se pesó: entra. */
  a_prevencion?: boolean;
  /** `[ICR.8E.33]` En el modo «inicial»: no hay costo confiable, así que el corte del dinero no lo pudo pesar. */
  sin_costo?: boolean;
}

export interface DecisionAlCierre {
  clase: ClaseAlCierre;
  ajusta: boolean;
  /** El número final que se escribe; `null` cuando no se ajusta (se queda Kepler). */
  final: number | null;
  /** `final − kepler`, a 3 decimales; 0 cuando no se ajusta. */
  ajuste: number;
  /** En palabras, para la nota del renglón y el acta. */
  motivo: string;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const tol = (r: number): number => Math.max(Math.abs(r) * 0.02, 1);
const coinciden = (a: number, b: number): boolean => Math.abs(a - b) <= tol(Math.max(Math.abs(a), Math.abs(b)));
/** La sospecha es holgada a propósito (±10 % o 1): sólo saca del ajuste, nunca corrige un número. */
const cerca = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(Math.max(Math.abs(a), Math.abs(b)) * 0.1, 1);

/**
 * Factores de empaque: la escalera de Kepler (factor 2 y 3), y nada más.
 *
 * ⛔ `[ICR.R1.1c]` La DESCRIPCIÓN ya no es una fuente («16P», «/40», «20 PZS»): el factor de una unidad sale de la
 * escalera del ERP, en un solo lugar (ley 2). Leerlo del nombre era inventar un factor que nadie verificó; medido en
 * prod el 2026-12-10, la descripción de `53006` dice «/40» y su escalera dice 22. Antes/después, en el único 13+13
 * cerrado (INV-2026-00027): 22 renglones cerraron como `U` y en los 22 el factor era de la escalera → 22 → 22.
 */
export function factoresDeEmpaque(factorDos: number | null, factorTres: number | null): number[] {
  const s = new Set<number>();
  for (const x of [factorDos, factorTres]) if (x != null && Number.isFinite(x) && x > 1) s.add(x);
  return [...s].sort((a, b) => a - b);
}

/** ¿Un número es el otro multiplicado por un factor de empaque? Devuelve el factor, o `null`. */
export function unidadSospechosa(factores: readonly number[], a: number, b: number): number | null {
  if (!(a > 0 && b > 0)) return null;
  for (const k of factores) if (cerca(a * k, b) || cerca(b * k, a)) return k;
  return null;
}

const QUE_A1: Readonly<Record<string, string>> = {
  recuento_igual_al_primero: 'Recuento ciego igual al primer conteo',
  recuento_igual_a_kepler: 'Recuento ciego igual a Kepler',
  mayoria: 'Tercer conteo con mayoría',
  busqueda_encontro: 'Búsqueda: apareció',
  busqueda_no_aparece: 'Búsqueda: no apareció',
};

/** `[O15.3]` La diferencia contra el mayor de los dos números (0 = iguales; 1 = uno de los dos es cero). */
export function diferenciaRelativa(a: number, b: number): number {
  const base = Math.max(Math.abs(a), Math.abs(b));
  return base ? Math.abs(a - b) / base : 0;
}

/** `[ICR.RD2]` Por qué pasó a Prevención, en palabras (el modelo lo marca `prevencion_<motivo>`). */
const QUE_P: Readonly<Record<string, string>> = {
  prevencion_reconteo_no_cuadra: 'el recuento ciego no cuadró',
  prevencion_no_se_encontro: 'Kepler lo tiene y nadie lo encontró',
  prevencion_sobrante: 'sobrante, Kepler no lo tenía',
  prevencion_corte: 'no se recontó antes de cerrar el recuento',
  prevencion_sin_equivalencia: 'se recontó en una unidad sin equivalencia',
};

const pct = (x: number): string => String(Math.round(x * 100));

/** `[ICR.8E.44]` En el ajuste inicial todo sale y todo lo contado entra, también lo que revisa Prevención. */
const CON_LO_CONTADO = 'en Kepler queda con lo contado hasta que lo revise';

/** `[ICR.8E.33]` Lo que hace el modo «inicial» con algo sin confirmar: Prevención, a lo contado, o a cero. */
function decidirInicial(p: ProductoAlCierre, contado: number, noSeEncontro: boolean, porque: string): DecisionAlCierre {
  const y = p.kepler ?? 0;
  const queda = (clase: ClaseAlCierre, motivo: string): DecisionAlCierre => ({ clase, ajusta: false, final: null, ajuste: 0, motivo });
  const aPrevencion = (motivo: string) => queda('P', `Pasa a Prevención: ${motivo}; ${CON_LO_CONTADO}`);
  // Sin haber pasado por el corte no se ajusta: en la duda, lo ve Prevención.
  if (p.a_prevencion !== false) return aPrevencion(p.a_prevencion ? `${porque}, y es de lo que más dinero trae` : porque);
  if (noSeEncontro) {
    if (p.vendido_despues_del_corte === true) return queda('DV', 'Nadie lo encontró, pero se vendió después del corte: existe; se queda como Kepler');
    if (p.vendido_despues_del_corte !== false) return queda('D', `${porque}; no se midió si se vendió después del corte: se queda como Kepler`);
  } else if (p.sin_costo) {
    const u = unidadSospechosa(p.factores, contado, y);
    if (u) return aPrevencion(`posible error de unidad (×${u}) y sin costo para pesarlo`);
  }
  const final = noSeEncontro ? 0 : r3(contado);
  return { clase: 'I', ajusta: true, final, ajuste: r3(final - r3(y)), motivo: `Ajuste inicial, sin confirmar: ${porque}; se ajusta ${noSeEncontro ? 'a cero' : 'a lo contado'} (Dirección, 2026-12-27)` };
}

/** La clase y el número de UN producto al cierre. */
export function decidirAlCierre(p: ProductoAlCierre, modo: ModoDeCierre = 'solo_confirmado'): DecisionAlCierre {
  const y = p.kepler ?? 0;
  const no = (clase: ClaseAlCierre, motivo: string): DecisionAlCierre => ({ clase, ajusta: false, final: null, ajuste: 0, motivo });
  const m = p.modelo;
  if (!m) return no('X', 'Sin teórico y sin captura: no está en el conteo');
  // `[ICR.8E.32]` Una corrección autorizada manda sobre el modelo y no va a Prevención. Sin clave, Kepler no la recibe.
  if (p.corregido != null && !p.sin_clave)
    return { clase: 'A1', ajusta: true, final: r3(p.corregido), ajuste: r3(r3(p.corregido) - r3(y)), motivo: 'Corrección autorizada después de firmar el acta' };
  // `[ICR.8E.23]` Lo apartado por dudoso no se ajusta aunque el modelo lo dé por confirmado (se pudo contar dos veces mal).
  if (p.apartado && !p.sin_clave)
    return no('P', `Pasa a Prevención: lo apartó el supervisor (${p.apartado}); ${modo === 'inicial' ? CON_LO_CONTADO : 'se queda como Kepler hasta que lo revise'}`);
  // `[ICR.8E.33]` En el ajuste inicial, lo que no cuadró se parte: lo más caro a Prevención, lo demás se ajusta. Sin
  // equivalencia no hay cantidad que escribir (Prevención); sin clave, Kepler no lo recibe.
  if (modo === 'inicial') {
    if (p.sin_clave) return no('K', 'Sin clave de Kepler: Kepler no lo puede recibir');
    if (p.sin_equivalencia || m.por === 'prevencion_sin_equivalencia')
      return no('P', 'Pasa a Prevención: se contó en una unidad sin equivalencia; no entra en Kepler hasta que lo revise');
    if (m.cajon === 'resuelto' && m.por?.startsWith('prevencion_'))
      return decidirInicial(p, m.contado, m.por === 'prevencion_no_se_encontro', QUE_P[m.por] ?? m.por.slice('prevencion_'.length));
  }
  // `[ICR.RD2]` Antes que la clave y la unidad: lo que pasó a Prevención lo ve Prevención, tenga el otro defecto que tenga.
  if (m.cajon === 'resuelto' && m.por?.startsWith('prevencion_'))
    return no('P', `Pasa a Prevención: ${QUE_P[m.por] ?? m.por.slice('prevencion_'.length)}; se queda como Kepler`);
  if (p.sin_clave) return no('K', 'Sin clave de Kepler: Kepler no lo puede recibir');
  if (p.sin_equivalencia) return no('N', 'Capturado en caja o paquete sin equivalencia: no se compara con Kepler');

  let clase: ClaseAlCierre;
  let motivo: string;
  if (m.cajon === 'resuelto') {
    if (m.por === 'tercero_sin_mayoria' || m.por === 'tercero_ambiguo') {
      clase = 'A2';
      motivo = m.por === 'tercero_ambiguo' ? 'Tercer conteo tomado antes del arreglo de tienda, lectura ambigua' : 'Tercer conteo sin mayoría';
    } else {
      clase = 'A1';
      motivo = QUE_A1[m.por ?? ''] ?? `Resuelto (${m.por ?? 'sin motivo'})`;
    }
  } else if (m.cajon === 'aceptado') {
    clase = 'B';
    motivo = 'Conteo igual a Kepler (dentro de ±2 % o 1)';
  } else if (m.cajon === 'cero_solo') {
    clase = y < 0 ? 'E1' : 'E0';
    motivo = y < 0 ? 'Kepler negativo y nada contado: se queda como Kepler' : 'Cero en Kepler y cero contado';
  } else if (m.cajon === 'sobrante_por_verificar') {
    clase = 'C2';
    motivo = 'Sobrante sin verificar (Kepler en cero o negativo)';
  } else if (m.cajon === 'recontar') {
    clase = m.pendientes.includes('tercer_conteo') ? 'C1' : 'C0';
    motivo = clase === 'C1' ? 'Diferencia con tercer conteo pendiente' : 'Diferencia sin recuento ciego';
  } else if (m.cajon === 'buscar') {
    clase = 'D';
    motivo = 'Kepler lo tiene y nadie lo encontró (búsqueda pendiente)';
  } else {
    // `espera` u otro cajón que el modelo agregue después: no está confirmado.
    return no('C0', `Sin confirmar (${m.cajon})`);
  }

  // Un «confirmado» cuyo final es otro testigo por un factor de empaque no se ajusta: es la firma de E25.
  if ((clase === 'A1' || clase === 'A2') && !coinciden(m.final, y)) {
    const u = unidadSospechosa(p.factores, m.final, y) ?? unidadSospechosa(p.factores, m.final, m.contado);
    if (u) {
      clase = 'U';
      motivo = `Posible error de unidad (×${u}): el final es otro testigo multiplicado por el empaque`;
    }
  }

  const ajusta = (final: number, porque: string): DecisionAlCierre => ({ clase, ajusta: true, final: r3(final), ajuste: r3(r3(final) - r3(y)), motivo: porque });
  if (CLASES_QUE_AJUSTAN.has(clase)) return ajusta(m.final, motivo);
  if (modo === 'inicial') {
    if (clase === 'U') return no('P', `Pasa a Prevención: ${motivo}; ${CON_LO_CONTADO}`);
    if (clase === 'D' || SIN_CONFIRMAR.has(clase)) return decidirInicial(p, m.final, clase === 'D', motivo);
  }
  if (modo !== 'tal_cual') return no(clase, motivo);

  // `[O15.3]` «Tal cual» (Edgar, 2026-12-09).
  if (clase === 'D') {
    if (p.vendido_despues_del_corte === true) return no('DV', 'Nadie lo encontró, pero se vendió después del corte: existe; se queda como Kepler');
    if (p.vendido_despues_del_corte !== false) return no('D', `${motivo}; no se midió si se vendió después del corte: se queda como Kepler`);
    return ajusta(0, 'Nadie lo encontró y no se vendió después del corte: a cero (Dirección, 2026-12-09)');
  }
  if (SIN_CONFIRMAR.has(clase)) {
    const u = !coinciden(m.final, y) ? unidadSospechosa(p.factores, m.final, y) : null;
    if (u) return no('U', `Posible error de unidad (×${u}): lo contado es Kepler multiplicado por el empaque`);
    const dif = diferenciaRelativa(m.final, y);
    if (dif > TOPE_SIN_CONFIRMAR) return no('CX', `${motivo}; diferencia de ${pct(dif)} %, muy alta: se queda como Kepler`);
    return ajusta(m.final, `${motivo}; se ajusta a lo contado, diferencia de ${pct(dif)} % (Dirección, 2026-12-09)`);
  }
  return no(clase, motivo);
}

/**
 * `[ICR.13+13.TIENDA]` Un tercer conteo tomado ANTES de que el servidor sumara la bodega precapturada se lee de las
 * dos formas (tal cual, y + bodega), y se queda la que coincide con OTRO testigo (mayoría). Si las dos o ninguna,
 * es ambiguo: no se ajusta.
 */
export function elegirLectura(tal: LecturaDelModelo, conBodega: LecturaDelModelo): { lectura: LecturaDelModelo; como: 'tal_cual' | 'con_bodega' | 'ambigua' } {
  const t = tal.por === 'mayoria';
  const b = conBodega.por === 'mayoria';
  if (b && !t) return { lectura: conBodega, como: 'con_bodega' };
  if (t && !b) return { lectura: tal, como: 'tal_cual' };
  return { lectura: { ...tal, cajon: 'resuelto', por: 'tercero_ambiguo' }, como: 'ambigua' };
}

/** Lo que se escribe en el renglón: la acción con que el ajuste a Kepler lo lee. */
export const ACCION_AJUSTA_13 = 'ajusta' as const;
export const ACCION_SALVEDAD_13 = 'no_ajusta_recuento' as const;
