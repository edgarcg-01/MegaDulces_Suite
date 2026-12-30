import type { ClaseTicketSinFactura, CorteTicketSinFacturaDto } from '@megadulces/contracts';
import { corteComprobado, corteDelTicketSql, pagoDelTicketEnCorte } from './tickets-sin-factura.corte';
import { GLOBAL_DIAS_ANTES, GLOBAL_DIAS_DESPUES } from './factura-global.sql';

/**
 * `[CSU.35]` **Los tickets de contado que ninguna factura cubrió, renglón por renglón.** Anexo TF
 * (`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md`), capa C0.
 *
 * Un ticket de mostrador (`U-D-10`) no lleva póliza: la venta entra a la contabilidad de Kepler cuando se FACTURA —
 * normalmente en la global del día (`U-D-6`), o como factura (`U-D-5` fiscal, `U-D-12` no fiscal) que nace del ticket.
 * Lo que ninguna factura cubrió queda con estado `A` (estuvo en una global que se canceló y no se reemitió) o `N`.
 *
 * ⭐⭐ **El testigo es la FACTURA VIVA que apunta al renglón, no lo que el ticket dice de sí mismo.** Medido en prod el
 * 2026-12-01 contra la pantalla «Documentos previos» de Kepler (prueba P6 de Francisco):
 *  · Kepler muestra un ticket si ninguna factura viva lo apunta, y lo oculta si alguna lo apunta — 17 de 17 y 6 de 6.
 *    La hipótesis anterior («oculta los días con global viva») cayó: 5 tickets de días con global sí aparecen.
 *  · El ticket NO es testigo: los tickets `N` del 15 y 26-ago (03) y del 2-oct (07, 08) tienen sus renglones en una
 *    global viva y aun así conservan `c24` pendiente, saldo completo y estado `N` (`UD1002-0045164`: sus dos renglones
 *    están en la global `0000374`). Convertirlos por `c24` o por saldo habría facturado dos veces.
 * Las globales apuntan RENGLÓN por renglón (`kdm2.c19`–`c23`) y caen a −2…+1 días del ticket (medido en 07/08, sep–oct:
 * 17,942 tickets el mismo día, 861 al siguiente, 9 dos días antes): se buscan en `VENTANA_GLOBAL` alrededor de cada día de
 * ticket, porque `kdm2` no tiene índice por el documento de origen. Las `U-D-5`/`U-D-12` apuntan desde la CABECERA
 * (`c36`–`c39`) y a cualquier distancia: se buscan sin ventana. `c24` queda como control de consistencia.
 *
 * ⚡ Dos consultas y un cruce en memoria (como CSU.29). En una sola, el cruce por llave en un mapa jsonb de 413 mil
 * renglones de globales descomprimía el mapa en cada búsqueda: más de 120 s (medido el 2026-12-01). Con las llaves de
 * los tickets como parámetro, `= ANY($n)` usa tabla hash (Postgres 18 en prod).
 *
 * ⛔ Sólo lee (`kepler_ods`, derive-no-copy). Escribir es CSU.38–CSU.40, con ADR-129.
 */

/**
 * Días que se espera antes de proponer un ticket. Hasta el 2026-12-07 fueron 3, para no adelantarse a la global del día
 * (de las 1,816 globales vivas de 2026 en la red, 1,589 se capturaron el mismo día, 83 al siguiente y 144 a los dos días).
 *
 * `[CSU.45]` Francisco, 2026-12-07: *«el limitante ahora tiene que ser que estén en un corte»*. Ya no se espera: un ticket
 * del día se convierte en cuanto su corte de caja está cerrado en Kepler (CSU.44), aunque la global de su día no haya
 * salido. Lo que se convierte ya no entra a esa global: Kepler no ofrece un ticket que una factura viva cubre, y el
 * escritor relee las facturas vivas con el ticket bloqueado. Con 0 sólo se aparta un ticket con fecha POSTERIOR a hoy
 * (`reciente`). Medido ese día en prod (sólo lectura): de 3,194 tickets que esperaban, 1,646 ($505,890.29 con
 * impuestos) ya tenían su corte cerrado y 1,202 lo tenían abierto.
 */
export const DIAS_DE_GRACIA = 0;

/**
 * Días antes y después del ticket en que se busca la global que lo apunta (medido con la diaria: −2…+1). `[CSU.GL.6.2]` Es la
 * misma ventana con que la factura global dice qué global tomó un ticket (`GLOBAL_DIAS_ANTES`, `GLOBAL_DIAS_DESPUES`): una sola,
 * para que la conversión vea la global de la semana. Un ticket del lunes va en la global fechada el domingo (6 días después), y
 * una semana timbrada en Kepler puede ir fechada el lunes siguiente o más tarde. Con ±5 la conversión lo habría vuelto a facturar.
 */
export const VENTANA_GLOBAL = { antes: GLOBAL_DIAS_ANTES, despues: GLOBAL_DIAS_DESPUES } as const;

/**
 * Consulta 1 (`?` = sucursales): los tickets `U-D-10` del cliente CONTADO en `A`/`N` con saldo, sin réplicas
 * (`c1 = sucursal`), cada uno con sus renglones (`r` renglón, `q` cantidad, `p` pendiente `c24`, `i` importe, `s` el
 * producto `c8` y `k` su costo estándar `kdii.c77` en la ficha de ESA sucursal: `null` si la sucursal no tiene ficha).
 * Filtros sin `btrim`: mismas filas (hash igual) en ~1.1 s contra 5.2 s con él (medido el 2026-12-01).
 * `[CSU.35c]` El costo viaja crudo (`kdii.c77` es texto en el ODS) y se lee en el cruce: un valor que no es número no
 * tumba la consulta, cuenta como «sin costo». La liga va por la llave primaria de `kdii` (`sucursal`, `c1`): ni `c8`
 * ni `c1` traen espacios (medido el 2026-12-04: 0 de 86,713 fichas y 0 de 6,277 renglones).
 *
 * `[CSU.46]` La misma consulta sirve a los tickets de un cliente CON NOMBRE (anexo TF §8f): sólo cambia el filtro de
 * cliente, y cada ticket trae además su cliente (`sqlTicketsSinFactura('con_nombre')`). ⛔ El filtro `c43 IN ('A','N')`
 * NO se amplía para ellos: medido contra `pg-prod` el 2026-12-11, los 122 tickets con nombre en `R` con saldo están
 * cubiertos al 100 % por una factura viva (`ERP_KEPLER.md` se contradice sobre `c43`; la respuesta es la medición).
 */
export type ClientesDelTicket = 'contado' | 'con_nombre';

/**
 * `[CSU.46]` Lo que la consulta con nombre agrega a cada ticket: la clave del cliente (`kdm1.c10`), el nombre que lleva el
 * ticket (`kdm1.c32`, el que copia la póliza) y su ficha en el catálogo de clientes de la sucursal (`kdud`, llave
 * `(sucursal, c2)`): nombre, RFC, grupo (`c13`) y las cuentas de ventas de ese grupo en el catálogo de grupos (`kduj.c3`,
 * llave `(sucursal, c1)`). Viajan en una lista y no por `JOIN` para que un cliente o un grupo repetido no duplique el
 * ticket: la lista se corta en 2 y el cruce dice «repetido». Un grupo vacío no busca en `kduj` (va a la cuenta del
 * catálogo de la `UD1201`, 52 de 52 medidos).
 */
const SQL_CLIENTE_DEL_TICKET = `
       t.cliente, t.nombre,
       (SELECT json_agg(json_build_object('clave', btrim(d.c2), 'nombre', btrim(d.c3), 'rfc', btrim(d.c10), 'grupo', btrim(d.c13),
                                          'cuentas', (SELECT json_agg(btrim(j.c3)) FROM kepler_ods.kduj j
                                                       WHERE j.sucursal = d.sucursal AND btrim(j.c1) = btrim(d.c13)
                                                         AND btrim(d.c13) <> '')))
          FROM (SELECT * FROM kepler_ods.kdud x WHERE x.sucursal = t.sucursal AND btrim(x.c2) = t.cliente LIMIT 2) d) AS clientes,`;

/** La consulta 1 para los tickets de CONTADO (CSU.35) o los de un cliente con nombre (CSU.46). */
export function sqlTicketsSinFactura(clientes: ClientesDelTicket): string {
  const conNombre = clientes === 'con_nombre';
  return `
WITH t AS MATERIALIZED (
  SELECT k.sucursal, k.c5, k.c6, (k.c5)::integer AS caja, btrim(k.c6) AS folio, k.c9::date AS fecha,
         btrim(k.c43) AS estado, round(k.c16::numeric, 2) AS total, round(k.c42::numeric, 2) AS saldo,
         round(k.c14::numeric, 2) AS iva, round(k.c15::numeric, 2) AS ieps,
         ARRAY[k.c83, k.c84, k.c85, k.c86, k.c87, k.c88] AS medios,${conNombre ? `
         btrim(k.c10) AS cliente, btrim(k.c32) AS nombre,` : ''}
         (SELECT json_agg(c) FROM (${corteDelTicketSql('kepler_ods')}) c) AS cierres
    FROM kepler_ods.kdm1 k
   WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10
     AND k.c1 = k.sucursal AND k.sucursal = ANY(?::text[])
     AND k.c43 IN ('A', 'N') AND k.c42 > 0 AND k.c10 ${conNombre ? `<> 'CONTADO'` : `= 'CONTADO'`}
)
SELECT t.sucursal, t.caja, t.folio, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.estado, t.total, t.saldo, t.iva, t.ieps, t.medios, t.cierres,${conNombre ? SQL_CLIENTE_DEL_TICKET : ''}
       coalesce((
         SELECT json_agg(json_build_object('r', (l.c7)::integer, 'q', l.c9, 'p', l.c24, 'i', round(l.c13::numeric, 2),
                                           's', btrim(l.c8), 'k', i.c77)
                         ORDER BY l.c7)
           FROM kepler_ods.kdm2 l
           LEFT JOIN kepler_ods.kdii i ON i.sucursal = l.sucursal AND i.c1 = btrim(l.c8)
          WHERE l.sucursal = t.sucursal AND l.c1 = t.sucursal AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10
            AND l.c5 = t.c5 AND l.c6 = t.c6
       ), '[]'::json) AS renglones
  FROM t
 ORDER BY t.sucursal, t.fecha, t.caja, t.folio
`;
}

export const SQL_TICKETS_SIN_FACTURA = sqlTicketsSinFactura('contado');
/** `[CSU.46]` Anexo TF §8f: los tickets de clientes con nombre, cada uno con su cliente. */
export const SQL_TICKETS_CON_NOMBRE_SIN_FACTURA = sqlTicketsSinFactura('con_nombre');

/**
 * Consulta 2 (`parametrosFacturasDeLosTickets`): qué apunta una factura viva a esos tickets.
 *  · `g` renglones de globales `U-D-6` vivas fechadas en los días de los tickets, dentro de `VENTANA_GLOBAL`.
 *  · `c` tickets de los que nace una `U-D-5`/`U-D-12` viva (liga de cabecera: cubre todos sus renglones).
 * La llave del ticket es `sucursal|caja|folio`. `c37`/`c38` son numeric: se comparan y se arman como número (como texto,
 * un `10.00` no sería `'10'`), igual que `c20`/`c21` en los renglones.
 */
export const SQL_FACTURAS_DE_LOS_TICKETS = `
SELECT 'g' AS por, l.sucursal || '|' || (l.c21)::integer || '|' || btrim(l.c22) AS ticket, (l.c23)::integer AS renglon
  FROM kepler_ods.kdm1 h
  JOIN kepler_ods.kdm2 l
    ON l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = h.c4 AND l.c5 = h.c5 AND l.c6 = h.c6
 WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c1 = h.sucursal AND h.sucursal = ANY(?::text[])
   AND coalesce(h.c43, '') <> 'C' AND h.c9::date = ANY(?::date[])
   AND l.c19 = 'D' AND l.c20 = 10
   AND (l.sucursal || '|' || (l.c21)::integer || '|' || btrim(l.c22)) = ANY(?::text[])
UNION ALL
SELECT 'c', f.sucursal || '|' || (f.c38)::integer || '|' || btrim(f.c39), NULL
  FROM kepler_ods.kdm1 f
 WHERE f.c2 = 'U' AND f.c3 = 'D' AND f.c4 IN (5, 12) AND f.c1 = f.sucursal AND f.sucursal = ANY(?::text[])
   AND coalesce(f.c43, '') <> 'C' AND btrim(f.c36) = 'D' AND f.c37 = 10
   AND (f.sucursal || '|' || (f.c38)::integer || '|' || btrim(f.c39)) = ANY(?::text[])
`;

/**
 * `[CSU.47]` Consulta 3 (`parametrosEstadoEnKepler`): lo que dice Kepler de las `UD1201` que escribió la Suite (anexo TF
 * §8j). Una búsqueda por renglón con la llave primaria COMPLETA de `kdm1` (sucursal, `c1`, `U`, `D`, 12, serie 1 y
 * folio): la Suite aparta siempre la serie 1, y el folio no lleva `btrim` porque no trae espacios (0 de 14,611) y con
 * `btrim` el índice no sirve. El `LIMIT 1` del `LATERAL` impide que el planeador la aplane en una unión por sucursal:
 * medido el 2026-12-13 con las 3,673 escritas, así tarda 59 ms; aplanada, 2.9 s. La liga al ticket (`c36`–`c39`) se
 * verifica en la misma búsqueda y no en el `WHERE`: ahí le hacía creer al planeador que `kdm1` devolvía una fila.
 * `n` es la posición en los parámetros (desde 1); sin `hallada`, la réplica todavía no trae esa factura.
 */
export const SQL_ESTADO_EN_KEPLER = `
SELECT x.n::integer AS n, k.hallada, k.estado, k.liga
  FROM unnest(?::text[], ?::integer[], ?::text[], ?::text[]) WITH ORDINALITY AS x(sucursal, caja, ticket_folio, folio, n)
  LEFT JOIN LATERAL (
    SELECT true AS hallada, btrim(coalesce(f.c43, '')) AS estado,
           coalesce(btrim(f.c36) = 'D' AND f.c37 = 10 AND f.c38 = x.caja AND f.c39 = x.ticket_folio, false) AS liga
      FROM kepler_ods.kdm1 f
     WHERE f.sucursal = x.sucursal AND f.c1 = x.sucursal AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 = 12 AND f.c5 = 1
       AND f.c6 = x.folio
     LIMIT 1
  ) k ON true
`;

/** `[CSU.47]` Los parámetros de `SQL_ESTADO_EN_KEPLER`, en el orden de `escritas` (`n` = posición + 1). */
export function parametrosEstadoEnKepler(
  escritas: readonly { sucursal: string; caja: number | string; ticket_folio: string; kepler_folio: string | null }[],
): [string[], number[], string[], string[]] {
  return [escritas.map((f) => f.sucursal), escritas.map((f) => Number(f.caja)), escritas.map((f) => f.ticket_folio),
    escritas.map((f) => f.kepler_folio ?? '')];
}

/** `[CSU.47]` Un renglón crudo de la consulta 3. */
export interface EstadoEnKeplerCrudo { n: number | string; hallada: boolean | null; estado: string | null; liga: boolean | null }

/** Un renglón del ticket como lo trae la consulta 1 (pg devuelve `numeric` dentro del json como número). */
export interface RenglonTicketCrudo {
  r: number; q: number | string; p: number | string; i: number | string;
  /** `[CSU.35c]` El producto (`kdm2.c8`). */
  s?: string;
  /** `[CSU.35c]` Su costo estándar en la ficha de la sucursal (`kdii.c77`, texto). `null` o ausente = sin ficha o sin medir. */
  k?: number | string | null;
}

/** Un ticket crudo de la consulta 1. */
export interface TicketSinFacturaCrudo {
  medios?: unknown[] | null;
  cierres?: Parameters<typeof corteComprobado>[2];
  sucursal: string; caja: number | string; folio: string; fecha: string; estado: string;
  total: string | number; saldo: string | number;
  /** `[CSU.41]` `kdm1.c14` / `c15`: la póliza los copia (D5). */
  iva: string | number; ieps: string | number;
  renglones: RenglonTicketCrudo[] | string;
}

/** Un renglón crudo de la consulta 2. */
export interface ReferenciaCruda { por: 'g' | 'c' | string; ticket: string; renglon: number | string | null }

/** Lo que apunta una factura viva: renglones (`sucursal|caja|folio|renglón`) y tickets completos (`sucursal|caja|folio`). */
export interface FacturasDeLosTickets { renglones: Set<string>; tickets: Set<string> }

export function parametrosTicketsSinFactura(sucursales: readonly string[]): string[][] {
  return [[...sucursales]];
}

const masDias = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** La llave con que las dos consultas hablan del mismo ticket. */
export function llaveTicket(t: { sucursal: string; caja: number | string; folio: string }): string {
  return `${String(t.sucursal).trim()}|${Number(t.caja)}|${String(t.folio).trim()}`;
}

/** Parámetros de la consulta 2: sucursales, los días de la ventana alrededor de cada ticket, las llaves; sucursales y llaves otra vez. */
export function parametrosFacturasDeLosTickets(
  sucursales: readonly string[],
  tickets: readonly Pick<TicketSinFacturaCrudo, 'sucursal' | 'caja' | 'folio' | 'fecha'>[],
  ventana: { antes: number; despues: number } = VENTANA_GLOBAL,
): [string[], string[], string[], string[], string[]] {
  const dias = new Set<string>();
  for (const t of tickets) for (let n = -ventana.antes; n <= ventana.despues; n++) dias.add(masDias(String(t.fecha).slice(0, 10), n));
  const llaves = [...new Set(tickets.map(llaveTicket))];
  return [[...sucursales], [...dias].sort(), llaves, [...sucursales], llaves];
}

export function indexarFacturas(filas: readonly ReferenciaCruda[]): FacturasDeLosTickets {
  const f: FacturasDeLosTickets = { renglones: new Set(), tickets: new Set() };
  for (const x of filas) {
    if (x.por === 'c') f.tickets.add(String(x.ticket).trim());
    else if (x.renglon !== null && x.renglon !== undefined) f.renglones.add(`${String(x.ticket).trim()}|${Number(x.renglon)}`);
  }
  return f;
}

/**
 * Qué se puede hacer con el ticket.
 *  · `convertible`    ninguna factura viva apunta a ninguno de sus renglones, Kepler los tiene pendientes (`c24`), suman
 *                     su total y su saldo es su total: lo que «Docto previo» ofrece. Con el desglose de pago (CSU.44),
 *                     además pagado todo en efectivo y con su corte cerrado; si no, `no_efectivo`, `pago_sin_confirmar`
 *                     o `sin_corte` (el del día cuyo corte sigue abierto).
 *  · `reciente`       su fecha cae dentro de `DIAS_DE_GRACIA`: desde CSU.45 (gracia 0), sólo una fecha posterior a hoy.
 *  · `ya_facturado`   una factura viva apunta a todos sus renglones; el saldo y el estado que muestra Kepler son fantasma.
 *  · `parcial`        una factura viva apunta a unos renglones y a otros no: fuera de la v1 (anexo TF, D8).
 *  · `no_cuadra`      los renglones no suman el total, el saldo no es el total, o Kepler dice que un renglón ya se facturó
 *                     (`c24` en cero o a medias) y ninguna factura viva lo apunta: se aparta para revisarlo a mano.
 *  · `sin_renglones`  el ticket no trae renglones en la réplica: NO MEDIDO, nunca convertible.
 *  · `sin_costo`      `[CSU.35c]` sería convertible, pero un producto no tiene costo estándar en la ficha de la sucursal
 *                     (`kdii.c77` vacío, en cero, o el producto sin ficha): la factura llevaría en `kdm2.c50` un costo
 *                     inventado (CSU.36), así que el escritor lo rechaza. Se dice aquí, con el producto, antes de
 *                     confirmar — y no como «se puede convertir» que luego «no se escribió». Medido el 2026-12-04: 6
 *                     tickets de la 03 (el `40216` sin ficha en ninguna sucursal, el `17178` sólo con ficha en la 07).
 */
export type ClaseTicket = ClaseTicketSinFactura;

export interface TicketSinFactura {
  corte?: CorteTicketSinFacturaDto | null;
  sucursal: string; caja: number; folio: string; documento: string; fecha: string; estado: 'A' | 'N';
  total: number; iva: number; ieps: number; saldo: number; renglones: number;
  /** Renglones que apunta una factura viva (global por renglón; `U-D-5`/`U-D-12` por cabecera = todos). */
  en_factura: number; c24_cero: number; a_medias: number;
  importe_renglones: number; importe_sin_factura: number;
  /** `[CSU.35c]` Los productos del ticket sin costo estándar en la ficha de la sucursal, sin repetir y ordenados. */
  sin_costo: string[];
  dias: number; clase: ClaseTicket;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const centavos = (n: number): number => Math.round(n * 100);

/** Días enteros de `desde` a `hasta` (fechas `YYYY-MM-DD`, sin hora: no depende del huso). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** `UD1002-0047172`: como lo muestra Kepler en «Documentos previos». */
export function documentoDelTicket(caja: number, folio: string): string {
  return `UD10${String(caja).padStart(2, '0')}-${folio}`;
}

export function clasificarTicket(
  t: Pick<TicketSinFactura, 'fecha' | 'total' | 'saldo' | 'renglones' | 'en_factura' | 'c24_cero' | 'a_medias' | 'importe_renglones' | 'sin_costo'>,
  hoy: string,
  gracia = DIAS_DE_GRACIA,
): ClaseTicket {
  if (t.renglones === 0) return 'sin_renglones';
  if (diasEntre(t.fecha, hoy) < gracia) return 'reciente';
  if (t.en_factura >= t.renglones) return 'ya_facturado';
  if (t.en_factura > 0) return 'parcial';
  if (t.c24_cero > 0 || t.a_medias > 0) return 'no_cuadra';
  if (centavos(t.importe_renglones) !== centavos(t.total) || centavos(t.saldo) !== centavos(t.total)) return 'no_cuadra';
  // [CSU.35c] Al final: sólo aparta lo que de otro modo se convertiría. Un ticket ya facturado o que no cuadra se queda
  // en su clase (su remedio es otro) aunque también le falte un costo.
  if (t.sin_costo.length > 0) return 'sin_costo';
  return 'convertible';
}

/** `[CSU.35c]` Un costo estándar que sirve: un número mayor que cero. Vacío, cero, texto o sin ficha (`null`) no sirven. */
export function costoUtil(k: unknown): boolean {
  if (k === null || k === undefined || String(k).trim() === '') return false;
  const n = Number(String(k).trim());
  return Number.isFinite(n) && n > 0;
}

const SIN_FACTURAS: FacturasDeLosTickets = { renglones: new Set(), tickets: new Set() };

export function ticketSinFactura(
  x: TicketSinFacturaCrudo,
  facturas: FacturasDeLosTickets,
  hoy: string,
  gracia = DIAS_DE_GRACIA,
): TicketSinFactura {
  const caja = num(x.caja);
  const folio = String(x.folio).trim();
  const llave = llaveTicket({ sucursal: x.sucursal, caja, folio });
  const renglones: RenglonTicketCrudo[] = typeof x.renglones === 'string' ? JSON.parse(x.renglones) : (x.renglones ?? []);
  const cabecera = facturas.tickets.has(llave);
  let enFactura = 0, c24Cero = 0, aMedias = 0, importe = 0, sinFactura = 0;
  const sinCosto = new Set<string>();
  for (const l of renglones) {
    const q = num(l.q), p = num(l.p), i = centavos(num(l.i));
    const apuntado = cabecera || facturas.renglones.has(`${llave}|${num(l.r)}`);
    if (apuntado) enFactura++; else sinFactura += i;
    if (p === 0) c24Cero++;
    else if (p < q) aMedias++;
    importe += i;
    // Un renglón sin producto no se puede buscar en la ficha: se nombra por su número, nunca se da por bueno.
    if (!costoUtil(l.k)) sinCosto.add(String(l.s ?? '').trim() || `renglón ${num(l.r)}`);
  }
  const base = {
    sucursal: String(x.sucursal).trim(), caja, folio, documento: documentoDelTicket(caja, folio),
    fecha: String(x.fecha).slice(0, 10), estado: (String(x.estado).trim() === 'A' ? 'A' : 'N') as 'A' | 'N',
    total: num(x.total), iva: num(x.iva), ieps: num(x.ieps), saldo: num(x.saldo), renglones: renglones.length,
    en_factura: enFactura, c24_cero: c24Cero, a_medias: aMedias,
    importe_renglones: importe / 100, importe_sin_factura: sinFactura / 100,
    sin_costo: [...sinCosto].sort(),
  };
  const corte = corteComprobado(base.fecha, caja, x.cierres ?? null);
  let clase = clasificarTicket(base, hoy, gracia);
  if (clase === 'convertible' && x.medios !== undefined) {
    const pago = pagoDelTicketEnCorte(base.total, x.medios);
    clase = pago === 'efectivo' ? (corte ? 'convertible' : 'sin_corte') : pago;
  }
  return { ...base, corte, dias: diasEntre(base.fecha, hoy), clase };
}

/** Las dos consultas ya leídas → los tickets clasificados. */
export function armarTicketsSinFactura(
  tickets: readonly TicketSinFacturaCrudo[],
  referencias: readonly ReferenciaCruda[],
  hoy: string,
  gracia = DIAS_DE_GRACIA,
): TicketSinFactura[] {
  const f = referencias.length ? indexarFacturas(referencias) : SIN_FACTURAS;
  return tickets.map((t) => ticketSinFactura(t, f, hoy, gracia));
}

/** Lo que importa de una clase: cuántos tickets y cuánto dinero (sin factura, o saldo fantasma si ya está facturado). */
export interface ConteoClase { tickets: number; importe: number }

export interface DiaSinFactura {
  sucursal: string; fecha: string;
  por_clase: Partial<Record<ClaseTicket, ConteoClase>>;
}

export interface ResumenTicketsSinFactura {
  /** La fecha (México) contra la que se midió la gracia. */
  hoy: string;
  por_clase: Partial<Record<ClaseTicket, ConteoClase>>;
  por_sucursal: Record<string, Partial<Record<ClaseTicket, ConteoClase>>>;
  /** Días con algo que no sea `reciente`, de la sucursal y fecha más viejas a las más nuevas. */
  dias: DiaSinFactura[];
}

/** El dinero que «pesa» un ticket en su clase: lo que ninguna factura cubre, o el saldo fantasma si ya está facturado. */
export function importeDeClase(t: Pick<TicketSinFactura, 'clase' | 'importe_sin_factura' | 'saldo'>): number {
  return t.clase === 'ya_facturado' || t.clase === 'sin_renglones' ? t.saldo : t.importe_sin_factura;
}

function sumar(m: Partial<Record<ClaseTicket, ConteoClase>>, t: TicketSinFactura): void {
  const c = m[t.clase] ?? { tickets: 0, importe: 0 };
  c.tickets += 1;
  c.importe = (centavos(c.importe) + centavos(importeDeClase(t))) / 100;
  m[t.clase] = c;
}

export function resumirTicketsSinFactura(tickets: readonly TicketSinFactura[], hoy: string): ResumenTicketsSinFactura {
  const r: ResumenTicketsSinFactura = { hoy, por_clase: {}, por_sucursal: {}, dias: [] };
  const dias = new Map<string, DiaSinFactura>();
  for (const t of tickets) {
    sumar(r.por_clase, t);
    sumar((r.por_sucursal[t.sucursal] ??= {}), t);
    if (t.clase === 'reciente') continue;
    const k = `${t.sucursal}|${t.fecha}`;
    const d = dias.get(k) ?? { sucursal: t.sucursal, fecha: t.fecha, por_clase: {} };
    sumar(d.por_clase, t);
    dias.set(k, d);
  }
  r.dias = [...dias.values()].sort((a, b) => (a.sucursal + a.fecha).localeCompare(b.sucursal + b.fecha));
  return r;
}
