import type { CargoPropuesta } from './comisiones-kepler.query';
import { referenciaDelCargo, type PagoDeCargo } from './comisiones-kepler.escritor';

/**
 * `[CB.62.11]` — **Terminar en Kepler el gasto que Finanzas dejó a medias.** (D1 del anexo de
 * represamiento; pedido por Edgar el 2026-12-01: «hay que generar lo que le falta hacer a Finanzas».)
 *
 * ⛔ **Esto NO escribe un gasto encima de otro.** El gasto es de Finanzas y se respeta: lo único que
 * falta son sus pagos `X-D-26`, que son los que cierran la CxP y mueven la caja (el `X-A-10` no la
 * mueve). Esta pieza decide **cuáles pagos faltan y por cuánto**, o se niega con su motivo.
 *
 * ── Lo medido en prod el 2026-12-01 (sólo lectura, `system_identifier 7688376744939610156`) ──────
 *
 * De 454 gastos `X-A-10` a acreedor banco con renglón `611-003` desde el 1-oct, **47 siguen con la
 * CxP abierta** (`kdxe.c20 > 0`) por **$130,296.61**. ⚠️ El 79 % de ese dinero es **UNA** fila: el
 * gasto `0009611` del CEDIS `00` por $103,621.79, sin IVA y sin estructura de comisión de terminal
 * — no es de este alcance y queda declarado, no sumado.
 *
 * De los 46 restantes, **46 de 46 tienen la MISMA estructura que arma la Suite**: comisión
 * (`kdm6` cuenta `611-003`) + IVA (`kdxe.c13`) = el total del gasto, al centavo. Y **46 de 46 no
 * tienen ni un peso pagado**: el saldo es igual al cargo original.
 *
 * Acotando a los 42 cuyo día cae dentro de la descarga que hay (empieza el 31-oct/3-nov según la
 * cuenta), el cruce renglón ↔ cargo del banco al centavo da:
 *
 * | | renglones | con su cargo al centavo | placebo (+$0.37) |
 * |---|---:|---:|---:|
 * | ±3 días | 101 | 83 (82.2 %) | **0** |
 * | ±7 días | 101 | 87 (86.1 %) | **1** |
 *
 * El placebo en 0–1 % es lo que vuelve creíble el 86 %: el cruce mide.
 *
 * ⭐ **Por eso el reparto es 28 y 14, y no 42.** 28 gastos (**$12,211.97** de saldo) tienen TODOS
 * sus renglones con su cargo al centavo: ésos se terminan sin adivinar nada. Los otros 14
 * (**$12,574.92**) traen un renglón —12 de 14 veces el **r1**— que no tiene cargo que lo iguale.
 *
 * ⛔⛔ **Y NO SÉ POR QUÉ, así que no se escriben.** Las dos explicaciones que probé se cayeron:
 *  - *«es la cuota fija de la terminal»*: el texto del renglón no la sostiene — los 101 renglones
 *    dicen exactamente lo mismo, «COMISIONES BANCARIAS POR VENTA» (que es justo el defecto que
 *    `[CB.62.8]` arregló del lado nuestro);
 *  - *«Finanzas agrupa varios cargos en un renglón»*: buscando subconjuntos de 2 y 3 cargos del
 *    mismo día, 10 de 14 «se explican»… **pero el placebo explica 8 de 14**. Una suma de tres
 *    sobre el montón de un día encuentra casi cualquier número: el instrumento no distingue.
 *
 * Un renglón sin cargo es un peso que no sabemos a qué corresponde, y pagarlo sería inventar la
 * aplicación. Esos 14 van a «hay que mirarlos» con su motivo escrito, que es la regla de la casa:
 * lo que no se puede derivar se declara.
 */

/** El gasto que Finanzas capturó y no pagó, tal como lo devuelve Kepler. */
export interface GastoDeFinanzas {
  sucursal: string;
  /** El folio del `X-A-10`, sin el prefijo «gasto ». */
  folio: string;
  /** `YYYY-MM-DD`, el `kdm1.c9` del gasto. */
  fecha: string;
  acreedor: string;
  /** Los renglones `611-003`, con su número (`kdm6.c7`) y su importe (`c11`). */
  renglones: readonly { numero: number; importe: number }[];
  /** El IVA del gasto. ⛔ Vive en `kdxe.c13`, NO en `kdm6`: medido, los 47 traen sólo renglones 611-003. */
  iva: number;
  /** El cargo original de la CxP (`kdxe.c11`). */
  cargo: number;
  /** El saldo vivo de la CxP (`kdxe.c20`). ⛔ Es el hecho de «sigue sin pagarse», nunca la suma de `kdxf`. */
  saldo: number;
}

/** Un cargo del banco, con lo que el pago necesita. Es el mismo que publica la propuesta. */
export type CargoParaPagar = Pick<CargoPropuesta, 'id' | 'tipo' | 'importe' | 'fecha' | 'cuenta' | 'kepler_pago' | 'kepler_gasto'>;

export type ResultadoTerminar =
  | { ok: true; pagos: PagoDeCargo[]; total: number }
  | { ok: false; motivos: string[] };

const cent = (n: unknown): number => Math.round(Number(n) * 100);
const pesos = (c: number): string => `$${(c / 100).toFixed(2)}`;

/**
 * ⭐ **Qué pagos le faltan al gasto de Finanzas.** Puro: se prueba solo.
 *
 * Fail-closed — **un motivo basta para no escribir nada**. Cada candado de abajo existe por algo
 * que se midió, y cada uno tiene su prueba negativa en el spec.
 */
export function pagosQueFaltan(
  gasto: GastoDeFinanzas,
  cargos: readonly CargoParaPagar[],
  banco: string,
): ResultadoTerminar {
  const motivos: string[] = [];

  // ── 1. El gasto tiene que estar vivo y entero ────────────────────────────────────────────────
  if (!(Number(gasto.saldo) > 0)) {
    motivos.push(`El gasto ${gasto.folio} ya no tiene saldo: su CxP está cerrada`);
  }
  // ⛔ 46 de 47 no tienen ni un peso pagado. El único parcial es el del CEDIS, y en un gasto a
  //    medio pagar no sabemos QUÉ renglón se pagó: aplicar el resto sería inventar la aplicación.
  if (cent(gasto.saldo) !== cent(gasto.cargo)) {
    motivos.push(`El gasto ${gasto.folio} ya tiene pagos: cargo ${pesos(cent(gasto.cargo))} y saldo ${pesos(cent(gasto.saldo))}. No se completa a medias`);
  }
  if (!gasto.renglones.length) {
    motivos.push(`El gasto ${gasto.folio} no trae renglones de comisión en el ODS`);
  }

  // ── 2. El gasto tiene que ser el que dicen los cargos ────────────────────────────────────────
  // Si un cargo apunta a OTRO gasto, no estamos terminando el que creemos.
  for (const c of cargos) {
    if (c.kepler_gasto && !String(c.kepler_gasto).includes(gasto.folio)) {
      motivos.push(`El cargo ${c.id} es renglón del gasto ${c.kepler_gasto}, no del ${gasto.folio}`);
    }
  }

  // ── 3. Los cargos que ya tienen pago no se vuelven a pagar ───────────────────────────────────
  const porPagar = cargos.filter((c) => !c.kepler_pago);
  for (const c of cargos) {
    if (!(Number(c.importe) > 0)) motivos.push(`El cargo ${c.id} no tiene importe positivo`);
    if (!String(c.cuenta ?? '').trim()) motivos.push(`El cargo ${c.id} no trae cuenta de tesorería`);
  }
  if (!porPagar.length) {
    motivos.push(`Todos los cargos del gasto ${gasto.folio} ya tienen su pago: no falta nada que escribir`);
  }
  if (motivos.length) return { ok: false, motivos };

  // ── 4. ⛔⛔ CADA renglón del gasto tiene que tener su cargo, al centavo ───────────────────────
  // Éste es el candado que separa los 28 mecánicos de los 14 que no se tocan. Se emparejan por
  // importe exacto y uno a uno: un renglón sin cargo, o dos renglones peleando el mismo cargo,
  // frenan el gasto entero.
  const disponibles = porPagar.filter((c) => c.tipo === 'comision').map((c) => ({ c, usado: false }));
  const sinCargo: typeof gasto.renglones[number][] = [];
  for (const r of gasto.renglones) {
    const m = disponibles.find((x) => !x.usado && cent(x.c.importe) === cent(r.importe));
    if (m) m.usado = true;
    else sinCargo.push(r);
  }
  for (const r of sinCargo) {
    motivos.push(`El renglón ${r.numero} del gasto ${gasto.folio} (${pesos(cent(r.importe))}) no tiene un cargo del banco que lo iguale: no se adivina a qué corresponde`);
  }
  const sobrantes = disponibles.filter((x) => !x.usado);
  for (const x of sobrantes) {
    motivos.push(`El cargo ${x.c.id} (${pesos(cent(x.c.importe))}) no es ningún renglón del gasto ${gasto.folio}`);
  }

  // ── 5. El IVA del gasto tiene que ser el de los cargos de IVA ────────────────────────────────
  const ivaCargos = porPagar.filter((c) => c.tipo === 'iva').reduce((s, c) => s + cent(c.importe), 0);
  if (ivaCargos !== cent(gasto.iva)) {
    motivos.push(`El IVA no coincide: el gasto ${gasto.folio} trae ${pesos(cent(gasto.iva))} y los cargos suman ${pesos(ivaCargos)}`);
  }

  // ── 6. ⭐ Y la suma de los pagos tiene que CERRAR la CxP, exactamente ─────────────────────────
  // Es el control final: si no cierra, o dejamos la CxP viva por un resto o pagamos de más. Los
  // dos son peores que no escribir.
  const totalCent = porPagar.reduce((s, c) => s + cent(c.importe), 0);
  if (totalCent !== cent(gasto.saldo)) {
    motivos.push(`Los pagos suman ${pesos(totalCent)} y el saldo del gasto ${gasto.folio} es ${pesos(cent(gasto.saldo))}: no cerraría la CxP`);
  }
  if (motivos.length) return { ok: false, motivos };

  // ── 7. Un pago por cargo, en el orden del banco, idéntico al cargo ───────────────────────────
  const pagos: PagoDeCargo[] = [...porPagar]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id))
    .map((c) => ({
      cargoId: c.id,
      fecha: c.fecha,
      importe: cent(c.importe) / 100,
      referencia: referenciaDelCargo(c.tipo),
      cuenta: String(c.cuenta).trim(),
      banco,
    }));
  return { ok: true, pagos, total: totalCent / 100 };
}

/**
 * `[CB.62.11b]` **De qué gasto de Finanzas es este día.**
 *
 * ⭐ Medido en prod el 2026-12-02 sobre los 42 gastos con la CxP abierta: **el gasto que captura Finanzas y el
 * día de venta que arma nuestro lector son la MISMA cosa** — los 25 terminables se cubren con exactamente un
 * día, y la suma cierra la CxP al centavo en 25 de 25. Por eso no hay que emparejar importe por importe: la
 * propuesta ya publica, en cada cargo, de qué gasto es renglón (`kepler_gasto`).
 *
 * Fail-closed: si los cargos del día nombran dos gastos distintos, o ninguno, no se devuelve nada. Dos gastos
 * sobre un día significa que la correspondencia de arriba no se cumple ahí, y ahí no se escribe.
 */
export function gastoDeFinanzasDelDia(
  cargos: readonly Pick<CargoParaPagar, 'tipo' | 'kepler_gasto'>[],
  /** El folio del gasto que escribió la SUITE para este día, si lo hay: ése no es de Finanzas. */
  gastoPropio?: string | null,
): { folio: string } | { motivo: string } {
  const folios = new Set<string>();
  for (const c of cargos) {
    if (c.tipo !== 'comision') continue;
    const g = String(c.kepler_gasto ?? '').trim();
    if (!g) continue;
    const propio = String(gastoPropio ?? '').trim();
    if (propio && g.includes(propio)) return { motivo: `El gasto ${g} lo escribió la Suite, no Finanzas` };
    // La propuesta publica «gasto 0000321»; el folio es lo que sigue a la palabra.
    const m = /(\d{4,})\s*$/.exec(g);
    if (!m) return { motivo: `No se entiende el folio del gasto «${g}»` };
    folios.add(m[1]);
  }
  if (!folios.size) return { motivo: 'Ningún cargo del día es renglón de un gasto de Finanzas' };
  if (folios.size > 1) return { motivo: `Los cargos del día son de ${folios.size} gastos distintos (${[...folios].join(', ')}): no se escribe` };
  return { folio: [...folios][0] };
}
