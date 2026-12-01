/**
 * `[CB.62.7]` **Lo que la Suite ESCRIBIÓ no se vuelve a adivinar.**
 *
 * Cuando la Suite escribe un pago `X-D-26` en Kepler desde un cargo del banco (hoy: las comisiones de la terminal,
 * `[CB.62.4]`), sabe la identidad exacta de los dos lados: ese cargo originó ese pago. La bitácora
 * `finance.bank_commission_kepler_days` la guarda (`pagos[].cargo` → `pagos[].folio`). Hasta ahora el motor de
 * conciliación la tiraba y volvía a aparear por importe ±tolerancia y fecha ±días.
 *
 * ── Lo que costaba, medido en prod el 2026-11-30 (sólo lectura) ──────────────────────────────────────────────
 * De los **78 pagos de comisión** que la Suite había escrito, el motor había dejado:
 *   · **28** casados con el renglón del banco que de verdad los originó;
 *   · **5** casados con un documento ajeno — el renglón afirmaba ser un pago que no era;
 *   · **45** sin casar: pagados en Kepler y contados como pendientes en la conciliación.
 * No le faltaban candidatos: el renglón correcto existía para los 78, y los dos universos tienen el mismo tamaño
 * (1,488 renglones de comisión en noviembre, `bank_statement_lines` = `bank_movements`). Casaba por importe entre
 * 1,488 comisiones de importes parecidos, y el empate es permanente: casó contra otra fecha (hasta 7 días), otro
 * importe (hasta $0.81) y hasta una comisión contra el IVA de otra terminal.
 *
 * ⭐ **La liga entre los dos lados no se adivina**: `bank_movements.client_uuid = 'banco:' || bank_statement_lines.line_key`,
 * que es como el libro se alimenta de la descarga (`alimentarDelBanco`). Medido el 2026-11-30: 1:1, sin un solo
 * `client_uuid` repetido, y resuelve los 78 cargos (94.5 % de los renglones de noviembre; el resto son cuentas que
 * todavía no pasan al libro).
 *
 * ⛔ **Fail-closed, y con árbitro.** Una identidad sólo se fija si el documento vivo en Kepler sigue valiendo lo que
 * la bitácora dice que se escribió, al centavo. Si no coincide, no se fija y se DECLARA (ADR-056): que alguien haya
 * editado el pago en Kepler es exactamente el caso en que afirmar la identidad sería mentir.
 */

/** Una identidad que la Suite conoce porque ella misma escribió el documento. */
export interface IdentidadConocida {
  /** `finance.bank_movements.id` del cargo del banco que originó el pago. */
  movimiento: string;
  /** El documento de Kepler que la Suite escribió desde ese cargo. */
  sucursal: string;
  doc_tipo: string;
  folio: string;
  /** Lo que la bitácora dice que se escribió, al centavo: el árbitro contra el documento vivo. */
  importe: number;
  /** Para el motivo cuando no se puede fijar: de qué día de venta salió. */
  dia_venta?: string | null;
}

/** El renglón del banco como lo tiene el motor. */
export interface MovimientoDelMotor {
  id: string;
  amount: number;
  dir: 'in' | 'out';
}

/** El documento de Kepler como lo tiene el motor (`analytics.kepler_bank_movements`). */
export interface DocumentoDelMotor {
  sucursal: string | null;
  doc_tipo: string;
  folio: string;
  importe: number;
  used: boolean;
}

/**
 * ⭐ Genérico en `D` **a propósito**: el motor trae documentos con más campos que los cinco que esta
 * pieza necesita (la clave del banco, por ejemplo, que va al renglón de `bank_recon_matches`), y
 * devolver `DocumentoDelMotor` a secas obligaba a quien llama a recuperarlos con un `any`. El
 * parámetro por omisión deja intacto a quien no lo usa.
 */
export interface ParFijado<D extends DocumentoDelMotor = DocumentoDelMotor> {
  movimiento: string;
  /** El documento tal cual lo tiene el motor: el que hay que marcar `used` y emitir. */
  documento: D;
}

export interface IdentidadNoFijada {
  movimiento: string;
  documento: string;
  motivo: string;
}

export interface ResultadoIdentidad<D extends DocumentoDelMotor = DocumentoDelMotor> {
  fijar: ParFijado<D>[];
  /** Cada identidad que no se pudo fijar, con su porqué. Se publica: un hueco sin nombre es un hueco inventado. */
  no_fijadas: IdentidadNoFijada[];
}

/** La llave de un documento de tesorería. La sucursal es parte de la identidad (`[CB.51]`): el folio reinicia por plaza y por año. */
export const llaveDocumento = (d: { sucursal: string | null; doc_tipo: string; folio: string }): string =>
  `${String(d.sucursal ?? '').trim()}|${String(d.doc_tipo ?? '').trim()}|${String(d.folio ?? '').trim()}`;

const cent = (n: unknown): number => Math.round(Number(n) * 100);

/**
 * Índice de documentos por su llave. **Una llave repetida no elige al último: se marca ambigua y no se fija.**
 * Medido el 2026-11-30: 0 de 5,346 `X-D-26` del feed de tesorería repiten llave (204 de 11,007 documentos en
 * general sí, los traspasos, que traen sus dos piernas) — pero un `Map` que se queda con el último convertiría
 * ese día en una identidad inventada en silencio.
 */
export function indexarDocumentos<D extends DocumentoDelMotor>(documentos: readonly D[]): {
  porLlave: Map<string, D>; ambiguas: Set<string>;
} {
  const porLlave = new Map<string, D>();
  const ambiguas = new Set<string>();
  for (const d of documentos) {
    const k = llaveDocumento(d);
    if (porLlave.has(k)) { ambiguas.add(k); continue; }
    porLlave.set(k, d);
  }
  for (const k of Array.from(ambiguas)) porLlave.delete(k);
  return { porLlave, ambiguas };
}

/**
 * Qué identidades se pueden fijar antes de que el motor empiece a adivinar, y por qué no las demás.
 *
 * No muta nada: devuelve los pares y quien llama decide (el motor marca `used` y emite). Así se prueba sola.
 *
 * @param conocidas   lo que la Suite escribió, de su bitácora.
 * @param movimientos los renglones del banco que esta corrida evalúa, por `id`.
 * @param documentos  los documentos de Kepler del pool, TAL CUAL (los objetos vivos: quien llama les pone `used`).
 */
export function pareosPorIdentidad<D extends DocumentoDelMotor>(
  conocidas: readonly IdentidadConocida[],
  movimientos: ReadonlyMap<string, MovimientoDelMotor>,
  documentos: readonly D[],
): ResultadoIdentidad<D> {
  const { porLlave, ambiguas } = indexarDocumentos(documentos);
  const fijar: ParFijado<D>[] = [];
  const no_fijadas: IdentidadNoFijada[] = [];
  /**
   * ⛔ Se calcula ANTES de aparear, no sobre la marcha: si dos pagos distintos dicen venir del mismo cargo, que
   * gane el primero de la lista sería dejar que el orden decida una identidad. No se fija ninguno.
   */
  const disputados = cargosEnDisputa(conocidas);
  /** Un cargo del banco se fija UNA vez: la bitácora puede repetir la misma pareja (reintento). */
  const movimientoTomado = new Set<string>();
  const no = (c: IdentidadConocida, motivo: string): void => {
    no_fijadas.push({ movimiento: c.movimiento, documento: llaveDocumento(c), motivo });
  };

  for (const c of conocidas) {
    const mv = movimientos.get(c.movimiento);
    const doc = porLlave.get(llaveDocumento(c));
    if (disputados.has(c.movimiento)) { no(c, 'dos pagos distintos dicen venir de ese mismo cargo del banco: no se fija ninguno'); continue; }
    if (!mv) { no(c, 'el cargo del banco no está entre los renglones que esta corrida concilia'); continue; }
    if (ambiguas.has(llaveDocumento(c))) { no(c, 'ese folio aparece más de una vez en el feed de tesorería: no se sabe cuál es'); continue; }
    if (!doc) { no(c, 'el pago todavía no llega al feed de tesorería de Kepler'); continue; }
    if (movimientoTomado.has(c.movimiento)) { no(c, 'ese cargo ya quedó fijado en esta corrida'); continue; }
    if (doc.used) { no(c, 'ese pago ya quedó apartado por otra corrida (candado entre periodos)'); continue; }
    // El árbitro: el documento VIVO tiene que valer lo que la bitácora dice que se escribió.
    if (cent(doc.importe) !== cent(c.importe)) {
      no(c, `el pago vale ${Number(doc.importe).toFixed(2)} en Kepler y la Suite escribió ${Number(c.importe).toFixed(2)}: alguien lo cambió`);
      continue;
    }
    // Y el cargo del banco tiene que ser el mismo importe: es de donde salió el pago (`[CB.62.2]`, al centavo).
    if (cent(mv.amount) !== cent(c.importe)) {
      no(c, `el cargo del banco vale ${Number(mv.amount).toFixed(2)} y el pago ${Number(c.importe).toFixed(2)}`);
      continue;
    }
    movimientoTomado.add(c.movimiento);
    fijar.push({ movimiento: c.movimiento, documento: doc });
  }
  return { fijar, no_fijadas };
}

/**
 * Dos pagos distintos que dicen venir del MISMO cargo: la bitácora se contradice y no se fija ninguno.
 * Se detecta antes de aparear porque el orden de la lista no debe decidir cuál gana.
 */
export function cargosEnDisputa(conocidas: readonly IdentidadConocida[]): Set<string> {
  const porMovimiento = new Map<string, Set<string>>();
  for (const c of conocidas) {
    const docs = porMovimiento.get(c.movimiento) ?? new Set<string>();
    docs.add(llaveDocumento(c));
    porMovimiento.set(c.movimiento, docs);
  }
  const disputa = new Set<string>();
  for (const [mv, docs] of Array.from(porMovimiento.entries())) if (docs.size > 1) disputa.add(mv);
  return disputa;
}
