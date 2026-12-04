/**
 * ⭐ `[PGP.251]` **El motor de la cola «gasto aplicado, sin pago»**: puro, sin base de datos.
 *
 * Recibe lo que Kepler dice (gastos vivos, qué documentos saldan, el historial de pago de cada
 * acreedor) y decide tres cosas: **qué sigue esperando**, **qué tan tarde va** y **si la Suite puede
 * escribir su pago** (`[PGP.254]`).
 *
 * ⛔ La resta se hace acá y no en SQL **por medición, no por gusto**: contra prod el 2026-12-04 el
 * anti-join en Postgres elige un nested loop (estima 1 fila donde hay 10,706) y tarda **6.9–24.9 s**;
 * las mismas piezas por separado tardan 96 ms y 86 ms, y la cola completa se arma en **~400 ms**.
 *
 * @see docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_GASTO_APLICADO_SIN_PAGO.md
 */
import {
  GASTOS_POR_PAGAR_DIAS, HISTORIAL_MINIMO_EFECTIVO,
  type GastoPorPagar, type GastosPorPagar, type PagableporLaSuite, type RitmoDeSucursal,
} from '@megadulces/contracts';

/** Un gasto `XA1001` vivo, como lo da Kepler. */
export interface GastoCrudo {
  sucursal: string;
  folio: string;
  fecha: string;
  importe: number;
  iva: number;
  acreedor_clave: string | null;
  acreedor: string | null;
  solicitud_folio: string | null;
}

/** Un gasto que ya tiene quien lo salde, y el día en que lo saldaron (para medir el ritmo). */
export interface SaldadoCrudo {
  sucursal: string;
  folio: string;
  /** Día del documento que lo salda. `null` = se sabe que está pagado, no cuándo. */
  fecha_pago: string | null;
  /** Folio del pago `X-D-26` que lo salda, si fue un pago. `null` = lo saldó otra cosa (25, 55, 60). */
  pago?: string | null;
}

/** El historial de pago de un acreedor en UNA sucursal. */
export interface HistorialCrudo {
  sucursal: string;
  acreedor_clave: string;
  pagos: number;
  efectivo: number;
}

/**
 * ⭐ Arma el historial de cada acreedor: de sus gastos ya pagados, cuántos salieron del efectivo.
 *
 * Un gasto **sin pago** no cuenta (no dice nada de la forma de pago) y un pago **sin renglón en el
 * libro** tampoco cuenta como efectivo: medido el 2026-12-04, hay 345 pagos así. Contarlos como
 * efectivo haría que la Suite escribiera el pago de algo que se pagó por banco.
 */
export function historialDeAcreedores(
  gastos: ReadonlyArray<{ sucursal: string; folio: string; acreedor_clave: string | null }>,
  saldadores: ReadonlyArray<{ sucursal: string; folio: string; pago: string | null }>,
  cuentas: ReadonlyArray<{ sucursal: string; folio: string; clave_banco: string | null }>,
): HistorialCrudo[] {
  const pagoDe = new Map(saldadores.map((s) => [llave(s.sucursal, s.folio), s.pago]));
  const cuentaDe = new Map(cuentas.map((c) => [llave(c.sucursal, c.folio), c.clave_banco]));
  const acc = new Map<string, HistorialCrudo>();
  for (const g of gastos) {
    if (!g.acreedor_clave) continue;
    const pago = pagoDe.get(llave(g.sucursal, g.folio));
    if (pago === undefined) continue; // sin saldador: no dice nada de la forma de pago
    const k = llave(g.sucursal, g.acreedor_clave);
    const h = acc.get(k) ?? { sucursal: g.sucursal, acreedor_clave: g.acreedor_clave, pagos: 0, efectivo: 0 };
    h.pagos += 1;
    if (pago && cuentaDe.get(llave(g.sucursal, pago)) === '0011') h.efectivo += 1;
    acc.set(k, h);
  }
  return [...acc.values()];
}

export interface EntradaCola {
  dias: number;
  desde: string;
  hasta: string;
  gastos: GastoCrudo[];
  saldados: SaldadoCrudo[];
  historial: HistorialCrudo[];
  /** Sucursales con el dial de escritura encendido (`[PGP.254]`, GP4). Vacío = ninguna. */
  escrituraEncendida: readonly string[];
  /** Todas las sucursales que la Suite conoce: para declarar las que no tuvieron un gasto. */
  sucursalesConocidas: readonly string[];
  /** Hoy, en día de México (`YYYY-MM-DD`): el motor no lee el reloj. */
  hoy: string;
}

export const llave = (sucursal: string, folio: string): string => `${sucursal}|${folio}`;

/** Días calendario entre dos días `YYYY-MM-DD`. Negativo si `b` es anterior a `a`. */
export function diasEntre(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** La mediana de una lista de enteros. `null` si está vacía: no se inventa un rasero. */
export function mediana(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2);
}

/**
 * ¿La Suite puede escribir el pago de este gasto?
 *
 * ⛔ **No se adivina por el nombre del acreedor.** Se mide su historial en ESA sucursal: si todos sus
 * pagos salieron del efectivo, es de efectivo; si mezcla, no (el Calendario decide esos). Con menos de
 * `HISTORIAL_MINIMO_EFECTIVO` pagos no alcanza para afirmar nada y se DECLARA (ADR-056).
 */
export function pagable(
  h: { pagos: number; efectivo: number } | undefined,
  sucursal: string,
  escrituraEncendida: readonly string[],
): PagableporLaSuite {
  if (!h || h.pagos < HISTORIAL_MINIMO_EFECTIVO) return 'sin_historial';
  if (h.efectivo < h.pagos) return 'no_es_de_efectivo';
  return escrituraEncendida.includes(sucursal) ? 'si' : 'apagada';
}

/** El ritmo de cada sucursal: cuánto tarda en pagar lo que aplica, medido sobre sus propios pagos. */
export function ritmoPorSucursal(
  gastos: readonly GastoCrudo[],
  saldados: readonly SaldadoCrudo[],
  pendientes: readonly GastoPorPagar[],
): RitmoDeSucursal[] {
  const fechaDe = new Map(gastos.map((g) => [llave(g.sucursal, g.folio), g.fecha]));
  const demoras = new Map<string, number[]>();
  for (const s of saldados) {
    const f = fechaDe.get(llave(s.sucursal, s.folio));
    if (!f || !s.fecha_pago) continue;
    const d = diasEntre(f, s.fecha_pago);
    if (d < 0) continue; // un pago anterior a su gasto no mide demora: se descarta, no se cuenta como 0
    const lista = demoras.get(s.sucursal) ?? [];
    lista.push(d);
    demoras.set(s.sucursal, lista);
  }
  const sucursales = [...new Set([...gastos.map((g) => g.sucursal), ...pendientes.map((p) => p.sucursal)])].sort();
  return sucursales.map((sucursal) => {
    const d = demoras.get(sucursal) ?? [];
    const mios = pendientes.filter((p) => p.sucursal === sucursal);
    return {
      sucursal,
      mediana_dias: mediana(d),
      pagados: d.length,
      pendientes: mios.length,
      monto_pendiente: redondear(mios.reduce((a, p) => a + p.importe, 0)),
    };
  });
}

const redondear = (n: number): number => Math.round(n * 100) / 100;

/**
 * ⭐ Arma la cola. Lo más viejo primero, porque es lo que nadie está mirando.
 *
 * `tarde` compara contra la mediana de **su propia sucursal** (no un número inventado); si esa
 * sucursal no tiene pagos medibles, `tarde` es `false` y el ritmo lo declara con `mediana_dias: null`.
 */
export function armarCola(e: EntradaCola): Omit<GastosPorPagar, 'datos_al'> {
  const saldados = new Set(e.saldados.map((s) => llave(s.sucursal, s.folio)));
  const hist = new Map(e.historial.map((h) => [llave(h.sucursal, h.acreedor_clave), h]));

  const pendientes: GastoPorPagar[] = e.gastos
    .filter((g) => !saldados.has(llave(g.sucursal, g.folio)))
    .map((g) => {
      const h = g.acreedor_clave ? hist.get(llave(g.sucursal, g.acreedor_clave)) : undefined;
      return {
        ref: `${g.sucursal}|XA1001|${g.folio}`,
        sucursal: g.sucursal,
        folio: g.folio,
        fecha: g.fecha,
        dias: diasEntre(g.fecha, e.hoy),
        importe: redondear(g.importe),
        iva: redondear(g.iva),
        acreedor_clave: g.acreedor_clave,
        acreedor: g.acreedor,
        solicitud_folio: g.solicitud_folio,
        origen: g.solicitud_folio ? 'vale_de_la_suite' : 'solo_kepler',
        pagable: pagable(h, g.sucursal, e.escrituraEncendida),
        historial: { pagos: h?.pagos ?? 0, efectivo: h?.efectivo ?? 0 },
        tarde: false,
      } satisfies GastoPorPagar;
    });

  const ritmo = ritmoPorSucursal(e.gastos, e.saldados, pendientes);
  const rasero = new Map(ritmo.map((r) => [r.sucursal, r.mediana_dias]));
  for (const p of pendientes) {
    const m = rasero.get(p.sucursal);
    p.tarde = m !== null && m !== undefined && p.dias > m;
  }
  pendientes.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sucursal.localeCompare(b.sucursal) || a.folio.localeCompare(b.folio));

  const conGasto = new Set(e.gastos.map((g) => g.sucursal));
  return {
    dias: e.dias || GASTOS_POR_PAGAR_DIAS,
    desde: e.desde,
    hasta: e.hasta,
    gastos: pendientes,
    total: redondear(pendientes.reduce((a, p) => a + p.importe, 0)),
    ritmo,
    universo: {
      gastos_vivos: e.gastos.length,
      sucursales: [...conGasto].sort(),
      sin_gastos: e.sucursalesConocidas.filter((s) => !conGasto.has(s)).sort(),
      nota: 'Los gastos cancelados en Kepler (c43 = C) nunca entran: la vista analytics.expense_documents ya los excluye.',
    },
  };
}
