import { referenciaDeCorte } from './detector';
import type { CorteCobradoDeMas, CorteLeido, HechosDepositosTerminal } from './depositos-terminal.query';

/**
 * `[CB.103.7]` — **La Suite corrige sola el corte cobrado de más** (Edgar, 2026-12-09: «todo lo que necesite
 * correcciones hagámoslo nosotros»). Pura: arma el plan; el acto en Kepler lo hace `reasignarCorteDeMas` del escritor.
 *
 * `[CB.103.6]` nombra el corte: la tienda aplicó su depósito de efectivo al corte completo encima de la tarjeta que la
 * Suite ya le había aplicado, y otra caja del mismo día quedó debiendo. La corrección es la que haría la tienda en
 * Kepler: **mover lo que sobra de una aplicación del cobro de la tienda a otra aplicación del MISMO cobro**, la de la
 * caja que quedó debiendo. El total del cobro, su cartera, la cuenta de bancos y los acumulados no se mueven: sólo los
 * dos renglones de `kdm5` y los dos abonos `115` de su póliza.
 *
 * ── La regla, medida en prod (sólo lectura, 2026-12-09, 25-nov al 9-dic: 4 cortes de más, los cuatro de la 06) ──
 * Se corrige sólo cuando hay **exactamente una** pareja (cobro de la tienda, caja destino) tal que:
 *   - el cobro es un `U-A-5` de la tienda (no de la Suite) aplicado al corte cobrado de más por al menos lo que sobra;
 *   - el MISMO cobro ya está aplicado a la caja destino (la tienda ya repartió ese depósito entre las dos: no se le
 *     inventa una aplicación nueva);
 *   - la caja destino es del mismo día de venta y sucursal (por el arqueo), está viva y debe al menos lo que sobra.
 * En los cuatro casos de la 06 había una sola: el 0000553 del 2-dic (aplicado a las cajas 2-113, 1-107 y 3-104, que
 * debía $41,771.11) y el 0000560 del 3-dic (cajas 2-114, 3-105 y 1-108, que debía $12,605.05). Cero o varias parejas:
 * no se adivina, el corte se queda en «Para atender» con su motivo.
 *
 * Los planes se arman en orden y cada uno descuenta lo que ya movió el anterior (dos cortes de más del mismo día pueden
 * ir a la misma caja: el 2-dic, $1,712.31 y $19,233.65 a la 3-104).
 */

export interface ReasignacionCorte {
  sucursal: string;
  /** El `U-A-5` de la tienda cuyas aplicaciones se reparten distinto. */
  folioTienda: string;
  diaVenta: string;
  /** Lo que se mueve, con impuestos. */
  monto: number;
  /** El corte cobrado de más, y lo que el cobro de la tienda le tenía aplicado (se relee igual en Kepler, o no se toca). */
  desde: { corte: string; referencia: string; aplicado: number };
  /** La caja del mismo día que quedó debiendo. */
  hacia: { corte: string; referencia: string; aplicado: number };
}

export interface PlanReasignacion {
  reasignar: ReasignacionCorte[];
  /** Los cortes de más que no se corrigen solos, con su porqué (se quedan para una persona). */
  sinPlan: { sucursal: string; corte: string; motivo: string }[];
}

const SUITE = 'SUITE';
const cent = (n: number): number => Math.round(n * 100);

export function planDeReasignacion(
  cortesDeMas: readonly CorteCobradoDeMas[], h: Pick<HechosDepositosTerminal, 'cortes' | 'turnos'>,
): PlanReasignacion {
  const out: PlanReasignacion = { reasignar: [], sinPlan: [] };
  const porRef = new Map(h.cortes.map((c) => [`${c.sucursal}|${c.referencia}`, c]));
  const diaDe = new Map(h.turnos.map((t) => [`${t.sucursal}|${referenciaDeCorte(t.caja, t.folio)}`, t.dia]));
  // Lo vivo, en centavos, y lo que van moviendo los planes anteriores.
  const aplicado = new Map<string, number>();
  const saldo = new Map<string, number>();
  const llaveA = (s: string, doc: string, corte: string): string => `${s}|${doc}|${corte}`;
  for (const c of h.cortes) {
    saldo.set(`${c.sucursal}|${c.folio}`, cent(c.importe) - c.aplicaciones.reduce((x, a) => x + cent(a.aplicado), 0));
    for (const a of c.aplicaciones) {
      if (a.doc !== 'U-A-5' || a.capturista === SUITE) continue;
      const k = llaveA(c.sucursal, a.folio, c.folio);
      aplicado.set(k, (aplicado.get(k) ?? 0) + cent(a.aplicado));
    }
  }

  for (const x of cortesDeMas) {
    const no = (motivo: string): void => { out.sinPlan.push({ sucursal: x.sucursal, corte: x.corte, motivo }); };
    const dia = diaDe.get(`${x.sucursal}|${x.referencia}`);
    if (!dia) { no('el arqueo no dice de qué día es el corte'); continue; }
    const monto = cent(x.deMas);
    const delDia: CorteLeido[] = h.turnos
      .filter((t) => t.sucursal === x.sucursal && t.dia === dia)
      .map((t) => porRef.get(`${x.sucursal}|${referenciaDeCorte(t.caja, t.folio)}`))
      .filter((c): c is CorteLeido => !!c && c.folio !== x.corte && c.estatus !== 'C');
    const parejas: { folio: string; hacia: CorteLeido }[] = [];
    for (const doc of new Set(x.deLaTienda.filter((a) => a.doc === 'U-A-5').map((a) => a.folio))) {
      if ((aplicado.get(llaveA(x.sucursal, doc, x.corte)) ?? 0) < monto) continue;
      for (const c of delDia) {
        if (!aplicado.get(llaveA(x.sucursal, doc, c.folio))) continue;
        if ((saldo.get(`${c.sucursal}|${c.folio}`) ?? 0) < monto) continue;
        parejas.push({ folio: doc, hacia: c });
      }
    }
    if (parejas.length !== 1) {
      no(parejas.length
        ? `${parejas.length} cajas de ese día podrían recibir lo que sobra: no se adivina cuál`
        : 'ninguna caja de ese día que deba lo que sobra tiene aplicado el mismo cobro de la tienda');
      continue;
    }
    const { folio, hacia } = parejas[0];
    const kD = llaveA(x.sucursal, folio, x.corte);
    const kH = llaveA(x.sucursal, folio, hacia.folio);
    out.reasignar.push({
      sucursal: x.sucursal, folioTienda: folio, diaVenta: dia, monto: monto / 100,
      desde: { corte: x.corte, referencia: x.referencia, aplicado: (aplicado.get(kD) as number) / 100 },
      hacia: { corte: hacia.folio, referencia: hacia.referencia, aplicado: (aplicado.get(kH) as number) / 100 },
    });
    // Lo que movió este plan, para el siguiente.
    aplicado.set(kD, (aplicado.get(kD) as number) - monto);
    aplicado.set(kH, (aplicado.get(kH) as number) + monto);
    saldo.set(`${x.sucursal}|${x.corte}`, (saldo.get(`${x.sucursal}|${x.corte}`) ?? 0) + monto);
    saldo.set(`${hacia.sucursal}|${hacia.folio}`, (saldo.get(`${hacia.sucursal}|${hacia.folio}`) ?? 0) - monto);
  }
  return out;
}

/** `[CB.103.7]` La corrección, en llano (registro del worker y bitácora). */
export function detalleDeLaReasignacion(x: ReasignacionCorte): string {
  const p = (n: number): string => `$${n.toFixed(2)}`;
  return `Corte ${x.desde.corte} (${x.desde.referencia}) de la ${x.sucursal}: la Suite movió ${p(x.monto)} del U-A-5 ${x.folioTienda} de la tienda `
    + `a la caja ${x.hacia.referencia} (corte ${x.hacia.corte}) del ${x.diaVenta}, que quedó debiendo `
    + `(aplicado ${p(x.desde.aplicado)}→${p(x.desde.aplicado - x.monto)} y ${p(x.hacia.aplicado)}→${p(x.hacia.aplicado + x.monto)}).`;
}
