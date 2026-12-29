import type {
  AsientoPolizaDto, ConfiguracionConversionDto, ConteoClaseDto, ConversionTicketDto, DiaSinFacturaDto, EnKeplerUd1201, EstadoConversionTicket,
  TicketElegidoDto, VeredictoTicketDto,
} from '@megadulces/contracts';
import { CAPTURISTA_SUITE } from '@megadulces/platform-core';

import { planFacturaNoFiscal, type CatalogoUD12, type TicketParaConvertir } from './factura-no-fiscal.armador';
import type { EntregaFacturaNoFiscal, FacturaEncontrada, ResultadoFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.adapter';
import {
  DIAS_DE_GRACIA, documentoDelTicket, llaveTicket, type ClaseTicket, type DiaSinFactura, type EstadoEnKeplerCrudo, type RenglonTicketCrudo,
  type TicketSinFactura, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';

/**
 * `[CSU.41]` — **Las reglas de la conversión en lote, puras.** Qué encola confirmar un día, qué toma la pasada del
 * worker y en qué orden, cuánto le deja escribir el tope, qué estado deja cada resultado del escritor en la bitácora
 * (`finance.ticket_invoice_kepler_writes`) y la simulación de la póliza. El servicio (`tickets-sin-factura.service.ts`)
 * sólo lee, llama al escritor y guarda lo que esto decide. Modelo: `traspasos-kepler.pasada.ts` (CB.96).
 *
 * ── Qué se reintenta ─────────────────────────────────────────────────────────────────────────────────────────
 *  · `pendiente` (confirmado, o un rechazo pasajero: un candado, una carrera), `apagado` y `en_duda`: siempre. El escritor
 *    es idempotente por el ticket (su `UPDATE` exige lo leído), así que reintentar no escribe dos facturas;
 *  · `escribiendo` que lleva más de `MINUTOS_ESCRIBIENDO` sin cambiar: el proceso murió a media escritura;
 *  · `rechazado` NO se reintenta solo (sin permisos, otro año, una factura viva…): confirmar el día lo vuelve a encolar.
 * `escrito` no se toca más.
 *
 * ── Después de un rechazo, se pregunta a Kepler ──────────────────────────────────────────────────────────────
 * Si el `COMMIT` salió y la respuesta se perdió, el siguiente intento ve el ticket cerrado y «una factura viva ya lo
 * apunta». Por eso, tras CUALQUIER rechazo, el servicio busca en Kepler la `UD1201` de la Suite para ese ticket
 * (`facturaDeLaSuite`): si está, el ticket quedó `escrito`; si Kepler no contesta, `en_duda`.
 */

export const MAX_INTENTOS = 5;
/**
 * Revisión: `en_duda` se reintentaba para siempre si Kepler nunca contestaba la pregunta. Con la cola revisada cada hora,
 * 10 intentos son ~10 horas de Kepler sin contestar; después queda «por confirmar en Kepler» a la vista, y volver a
 * confirmar el día lo re-encola (el escritor es idempotente por el ticket).
 */
export const MAX_EN_DUDA = 10;
export const MINUTOS_ESCRIBIENDO = 10;
/** Cuántos tickets toma una pasada como máximo, además del tope diario de la sucursal. */
export const TOPE_POR_PASADA = 500;
/**
 * Las sucursales que se convierten: las ocho tiendas (orden de Edgar, 2026-12-07). La 03 va primero porque ahí está el
 * trabajo y es la que abre la pantalla. La cuenta de ventas depende del CLIENTE, no de la sucursal: las rutas vecinales
 * (clientes con nombre) van a `401-004`, pero este módulo sólo convierte tickets de CONTADO (el escritor rechaza
 * cualquier otro), y medido en el ODS el 2026-12-07 las `U-D-12` de CONTADO salidas de un ticket usan `401-001` en
 * todas: 01 143 de 143 · 02 312 · 03 822 · 04 86 · 05 196 · 06 82 · 07 68 · 08 124 (anexo TF §5, #11). Fuera queda
 * el CEDIS (00). Además cada tienda pide su interruptor y los permisos en su Kepler (`csu39_factura_no_fiscal.sql`).
 */
export const SUCURSALES_V1: readonly string[] = ['03', '01', '02', '04', '05', '06', '07', '08'];
/** El canal por el que confirmar avisa al worker (`pg_notify` dentro de la transacción que encola). */
export const CANAL_TICKETS_SIN_FACTURA = 'tickets_sin_factura';
/** El tipo del interruptor por sucursal (`commercial.kepler_push_switch.tipo`). */
export const TIPO_INTERRUPTOR = 'factura_no_fiscal';
/**
 * `[CSU.46]` El interruptor de los tickets de un cliente con nombre (anexo TF §8f, D3), aparte del de CONTADO, que ya está
 * encendido en las ocho tiendas. Nace apagado, sólo en la 08 y con tope 1 (migración `csu46_tickets_con_nombre_cola_e_interruptor`).
 */
export const TIPO_INTERRUPTOR_CON_NOMBRE = 'factura_no_fiscal_con_nombre';
export type TipoInterruptor = typeof TIPO_INTERRUPTOR | typeof TIPO_INTERRUPTOR_CON_NOMBRE;

/** Un renglón de la bitácora, como lo lee el servicio. */
export interface FilaConversion {
  id: string;
  sucursal: string;
  caja: number;
  ticket_folio: string;
  /** `YYYY-MM-DD`: la fecha del ticket = la de la factura y su póliza (D2). */
  ticket_date: string;
  cut_key?: string | null;
  /** `[CSU.46]` La clave del cliente de un ticket con nombre (`kdm1.c10`); `null` o ausente = CONTADO. */
  customer_code?: string | null;
  amount: string | number;
  status: EstadoConversionTicket;
  attempts: number;
  /** ISO. */
  updated_at: string;
  kepler_folio: string | null;
  kepler_poliza: number | null;
  kepler_poliza_table: string | null;
  note: string | null;
  /** ISO. */
  written_at: string | null;
  confirmed_by_name: string | null;
  /** ISO. */
  confirmed_at: string | null;
  /**
   * `[CSU.47]` El estado de su `UD1201` en el ODS (`kdm1.c43`, sin espacios), y si apunta a este ticket. `undefined` = no
   * se preguntó (la pasada no pregunta); `null` = se preguntó y la réplica todavía no la trae.
   */
  kepler_estado?: string | null;
  kepler_liga?: boolean | null;
}

/**
 * `[CSU.47]` Lo que dice Kepler de la `UD1201` de un renglón `escrito` (anexo TF §8j). `null` = no aplica (no está
 * escrito o no tiene folio) o no se preguntó. Primero la liga: si el folio es de otro ticket, el estado de esa factura no
 * dice nada de la nuestra.
 */
export function enKeplerDe(f: Pick<FilaConversion, 'status' | 'kepler_folio' | 'kepler_estado' | 'kepler_liga'>): EnKeplerUd1201 | null {
  if (f.status !== 'escrito' || !f.kepler_folio || f.kepler_estado === undefined) return null;
  if (f.kepler_estado === null) return 'sin_ver';
  if (f.kepler_liga === false) return 'liga_rota';
  return f.kepler_estado === 'C' ? 'de_baja' : 'viva';
}

/** `[CSU.47]` Las que se le preguntan a Kepler: las `escrito` con folio (lo demás no tiene factura que buscar). */
export function escritasConFolio<T extends Pick<FilaConversion, 'status' | 'kepler_folio'>>(filas: readonly T[]): T[] {
  return filas.filter((f) => f.status === 'escrito' && !!f.kepler_folio);
}

/**
 * `[CSU.47]` Le pone a cada renglón lo que contestó Kepler (`SQL_ESTADO_EN_KEPLER`, `n` = posición en `preguntadas` + 1).
 * Una preguntada sin respuesta, o sin `hallada`, queda `null`: la réplica todavía no la trae. Las no preguntadas no cambian.
 */
export function conEstadoEnKepler(
  filas: readonly FilaConversion[], preguntadas: readonly FilaConversion[], crudas: readonly EstadoEnKeplerCrudo[],
): FilaConversion[] {
  const porN = new Map(crudas.map((r) => [Number(r.n), r]));
  const resp = new Map(preguntadas.map((f, i) => {
    const r = porN.get(i + 1);
    const hallada = !!r?.hallada;
    return [f, { kepler_estado: hallada ? (r?.estado ?? '') : null, kepler_liga: hallada ? r?.liga === true : null }] as const;
  }));
  return filas.map((f) => { const k = resp.get(f); return k ? { ...f, ...k } : f; });
}

export function sinConfirmacionDeCorte(f: Pick<FilaConversion, 'status' | 'cut_key'>): boolean {
  return f.cut_key === null && (f.status === 'pendiente' || f.status === 'apagado');
}

export function puedeReencolar(f: Pick<FilaConversion, 'status' | 'cut_key'>): boolean {
  return f.status === 'rechazado' || f.status === 'en_duda' || sinConfirmacionDeCorte(f);
}

/** Lo que el servicio escribe en la bitácora tras un intento. */
export interface CamposDelResultado {
  status: EstadoConversionTicket;
  note: string;
  kepler_folio?: string;
  kepler_poliza?: number | null;
  kepler_poliza_table?: string | null;
  written_at?: string;
}

export const llaveFila = (f: Pick<FilaConversion, 'sucursal' | 'caja' | 'ticket_folio'>): string =>
  llaveTicket({ sucursal: f.sucursal, caja: f.caja, folio: f.ticket_folio });

/**
 * `[CSU.46]` C3 — Lo que todavía falta convertir. CSU.35 ve un ticket sin factura hasta que su `UD1201` llega al ODS, así
 * que uno ya confirmado seguía sumando en «Se pueden convertir» junto a su «en cola» (revisión de diseño de C3: un ticket
 * con nombre con su escritura apagada se queda en cola días). Sale el que ya está en la conversión y no se vuelve a
 * mandar (`puedeReencolar`: la misma condición que la casilla del día); el que no se escribió sigue contando.
 */
export function sinLoQueYaEstaEnLaConversion<T extends TicketSinFactura>(
  tickets: readonly T[], filas: readonly Pick<FilaConversion, 'sucursal' | 'caja' | 'ticket_folio' | 'status' | 'cut_key'>[],
): T[] {
  const ocupados = new Set(filas.filter((f) => !puedeReencolar(f)).map(llaveFila));
  return tickets.filter((t) => t.clase !== 'convertible' || !ocupados.has(llaveTicket(t)));
}

const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;
const centavos = (n: number): number => Math.round(n * 100);

/** ¿La pasada puede (re)intentar este renglón ahora? */
export function retomable(f: Pick<FilaConversion, 'status' | 'updated_at' | 'attempts'>, ahora: string): boolean {
  switch (f.status) {
    case 'pendiente': case 'apagado': return true;
    case 'en_duda': return f.attempts < MAX_EN_DUDA;
    case 'escribiendo': return minutosEntre(f.updated_at, ahora) > MINUTOS_ESCRIBIENDO;
    default: return false;
  }
}

/** Lo que toma la pasada, del ticket más viejo al más nuevo (así lo haría una persona en «Docto previo»). */
export function candidatosDeLaPasada(filas: readonly FilaConversion[], ahora: string): FilaConversion[] {
  return filas.filter((f) => retomable(f, ahora)).sort((a, b) =>
    a.ticket_date.localeCompare(b.ticket_date) || a.sucursal.localeCompare(b.sucursal) || a.caja - b.caja
    || a.ticket_folio.localeCompare(b.ticket_folio));
}

/**
 * `[CSU.42]` La sucursal con que abre la pantalla: la primera de la v1 que esté en el alcance (es donde está el trabajo:
 * 2,317 de 2,332 convertibles), y si no la primera del alcance. `null` = quien pregunta no tiene ninguna.
 */
export function sucursalPorDefecto(alcance: { todas: boolean; sucursales: readonly { codigo: string }[] }): string | null {
  const puede = (c: string) => alcance.todas || alcance.sucursales.some((x) => x.codigo === c);
  return SUCURSALES_V1.find(puede) ?? alcance.sucursales[0]?.codigo ?? null;
}

/** `[CSU.46]` Qué interruptor, y con él qué tope, aplica a un renglón de la cola: el de CONTADO o el de los tickets con nombre. */
export function tipoDeLaFila(f: Pick<FilaConversion, 'customer_code'>): TipoInterruptor {
  return (f.customer_code ?? '').trim() ? TIPO_INTERRUPTOR_CON_NOMBRE : TIPO_INTERRUPTOR;
}

/**
 * `[CSU.46]` Lo que la pasada le pide al escritor por un renglón: el ticket, el corte que autorizó la persona y, si es con
 * nombre, su cliente. Sin cliente el escritor sólo acepta CONTADO, como siempre; con él, comprueba que el ticket siga siendo
 * de ese cliente.
 */
export function entregaDeLaFila(
  f: Pick<FilaConversion, 'sucursal' | 'caja' | 'ticket_folio' | 'cut_key' | 'customer_code'>,
): EntregaFacturaNoFiscal {
  const cliente = (f.customer_code ?? '').trim();
  return { sucursal: f.sucursal, caja: f.caja, folio: f.ticket_folio, cutKey: f.cut_key ?? null, ...(cliente ? { cliente } : {}) };
}

export interface GrupoDeLaPasada { sucursal: string; tipo: TipoInterruptor; filas: FilaConversion[] }

/**
 * `[CSU.46]` La pasada va por sucursal y por interruptor: cada grupo con su encendido y su tope del día, para que los
 * tickets con nombre (tope 1 en el canario) no gasten el tope de CONTADO ni al revés. En el orden de los candidatos.
 */
export function gruposDeLaPasada(candidatos: readonly FilaConversion[]): GrupoDeLaPasada[] {
  const m = new Map<string, GrupoDeLaPasada>();
  for (const f of candidatos) {
    const tipo = tipoDeLaFila(f);
    const k = `${f.sucursal}|${tipo}`;
    const g = m.get(k) ?? { sucursal: f.sucursal, tipo, filas: [] };
    g.filas.push(f);
    m.set(k, g);
  }
  return [...m.values()];
}

/** Cuántas facturas más puede escribir hoy la sucursal: `tope_dia` null = sin tope. */
export function disponiblesHoy(tope: number | null, escritasHoy: number): number {
  return tope === null ? Number.POSITIVE_INFINITY : Math.max(0, tope - escritasHoy);
}

/**
 * El estado que deja un intento. `enKepler` es lo que se encontró al preguntar después de un rechazo: la `UD1201` de la
 * Suite con su póliza (el intento anterior sí llegó), `undefined` (no hay) o `null` (Kepler no contestó).
 */
export function camposDelResultado(
  res: ResultadoFacturaNoFiscal, intento: number, ahora: string, enKepler?: FacturaEncontrada | null,
): CamposDelResultado {
  if (res.estado === 'escrito') {
    const k = res.kepler;
    return {
      status: 'escrito', kepler_folio: k.folio, kepler_poliza: k.poliza, kepler_poliza_table: k.tablaPoliza, written_at: ahora,
      note: `Escrita: UD1201-${k.folio}, póliza de diario ${k.poliza} en ${k.tablaPoliza}`,
    };
  }
  if (res.estado === 'apagado') return { status: 'apagado', note: res.motivo };
  if (enKepler) {
    return {
      status: 'escrito', kepler_folio: enKepler.folio, kepler_poliza: enKepler.poliza, kepler_poliza_table: enKepler.tablaPoliza, written_at: ahora,
      note: `Kepler ya tiene la UD1201-${enKepler.folio} que escribió la Suite para este ticket: un intento anterior llegó (${res.motivo})`,
    };
  }
  if (enKepler === null) {
    return { status: 'en_duda', note: `${res.motivo} — y Kepler no contestó si un intento anterior llegó: la siguiente pasada lo vuelve a preguntar` };
  }
  if (res.reintentable && intento < MAX_INTENTOS) {
    return { status: 'pendiente', note: `${res.motivo} (intento ${intento} de ${MAX_INTENTOS}: se reintenta en la siguiente pasada)` };
  }
  return { status: 'rechazado', note: res.motivo };
}

/** Si la escritura de una sucursal está encendida: los candados de proceso, la v1 y el interruptor (`[CSU.46]` el de su tipo). */
export function configuracionDe(
  sucursal: string,
  proceso: { encendida: boolean; motivos: string[] },
  interruptor: { encendida: boolean; tope_dia: number | null } | null,
  escritasHoy: number,
  tipo: TipoInterruptor = TIPO_INTERRUPTOR,
): ConfiguracionConversionDto {
  const motivos = [...proceso.motivos];
  if (!SUCURSALES_V1.includes(sucursal)) {
    motivos.push(`La v1 sólo convierte ${SUCURSALES_V1.join(', ')}: ${sucursal} no es una tienda con tickets de mostrador medidos (anexo TF §5)`);
  }
  if (!interruptor) motivos.push(`La sucursal ${sucursal} no tiene interruptor «${tipo}» (kepler_push_switch): apagada`);
  else if (!interruptor.encendida) motivos.push(`El interruptor «${tipo}» de la sucursal ${sucursal} está apagado (kepler_push_switch)`);
  return {
    encendida: !motivos.length, motivos, tope_dia: interruptor?.tope_dia ?? null, escritas_hoy: escritasHoy,
    sucursales_v1: [...SUCURSALES_V1],
  };
}

const DIRECCION_DE_SIMULACION = { calle: '', ciudad: '', estado: '', cp: '' };

/** `[CSU.46]` Lo que la simulación de un ticket con nombre toma de su cliente: la clave, el nombre y la cuenta de su grupo. */
export interface ClienteDeLaSimulacion { clave: string; nombre: string | null; cuenta_ventas: string | null }
const FOLIO_DE_SIMULACION = '0000000';

/**
 * Lo que se escribiría para un ticket `convertible`, sin escribir: el MISMO armador que el escritor (CSU.38), con los
 * importes del ODS y un folio de mentira (el real lo da el contador al escribir). Sin catálogo en el ODS, NO MEDIDO.
 */
export function simularTicket(
  crudo: Pick<TicketSinFacturaCrudo, 'renglones'>, t: TicketSinFactura, cat: CatalogoUD12 | null, hoy: string,
  cliente: ClienteDeLaSimulacion | null = null,
): { asientos: AsientoPolizaDto[]; motivo: string | null } {
  if (!cat) return { asientos: [], motivo: 'NO MEDIDO: el ODS no trae el catálogo de la UD1201 de esta sucursal (kdmm)' };
  const renglones: RenglonTicketCrudo[] = typeof crudo.renglones === 'string' ? JSON.parse(crudo.renglones) : (crudo.renglones ?? []);
  const ticket: TicketParaConvertir = {
    sucursal: t.sucursal, caja: t.caja, folio: t.folio, fecha: t.fecha, estado: t.estado,
    total: t.total, iva: t.iva, ieps: t.ieps, saldo: t.saldo, cliente: cliente?.clave || 'CONTADO',
    renglones: renglones.map((r) => ({ renglon: Number(r.r), sku: '', cantidad: Number(r.q), pendiente: Number(r.p), costo: 0 })),
  };
  // [CSU.46] Con nombre, la póliza abona a la cuenta de su grupo (D4), como la escribirá el escritor; sin grupo, la del catálogo.
  const r = planFacturaNoFiscal(ticket, cat, { ...DIRECCION_DE_SIMULACION, ...(cliente?.nombre ? { nombre: cliente.nombre } : {}) }, {
    folio: FOLIO_DE_SIMULACION, usuario: CAPTURISTA_SUITE, fechaCaptura: hoy, hora: '00:00',
  }, cliente?.cuenta_ventas ? { cuentaVentas: cliente.cuenta_ventas } : {});
  if (!r.ok) return { asientos: [], motivo: r.motivo };
  return {
    asientos: r.plan.poliza.renglones.map((x) => ({ cuenta: String(x['c3']), cargo_abono: x['c4'] === 'C' ? 'C' : 'A', importe: Number(x['c5']) })),
    motivo: null,
  };
}

/**
 * La póliza de un día: los asientos sumados por cuenta y naturaleza; el cargo primero y los abonos por cuenta (como se lee
 * una póliza: 115 · 205-001 · 205-002 · 401-001), no en el orden en que aparecieron en el primer ticket.
 */
export function sumarAsientos(polizas: readonly (readonly AsientoPolizaDto[])[]): AsientoPolizaDto[] {
  const m = new Map<string, AsientoPolizaDto & { c: number }>();
  for (const p of polizas) {
    for (const a of p) {
      const k = `${a.cuenta}|${a.cargo_abono}`;
      const x = m.get(k) ?? { cuenta: a.cuenta, cargo_abono: a.cargo_abono, importe: 0, c: 0 };
      x.c += centavos(a.importe);
      m.set(k, x);
    }
  }
  return [...m.values()]
    .sort((a, b) => Number(a.cargo_abono === 'A') - Number(b.cargo_abono === 'A') || a.cuenta.localeCompare(b.cuenta))
    .map(({ cuenta, cargo_abono, c }) => ({ cuenta, cargo_abono, importe: c / 100 }));
}

/** Lo que encontrar un ticket convertible en la bitácora significa al confirmar su día. */
export interface PlanDeConfirmacion {
  /** Nunca entraron a la bitácora. */
  nuevos: TicketSinFactura[];
  /** Rechazados (o en duda) antes y todavía convertibles: se vuelven a intentar. */
  reencolar: FilaConversion[];
  /** Ya en la bitácora (en cola, escribiendo, escritos o en duda): no se tocan. */
  ya_estaban: number;
}

/**
 * Qué encola confirmar un día: los `convertible` que la simulación no rechaza. ⚠️ Uno `escrito` que el ODS todavía ve
 * convertible (la réplica tarda, o Kepler dio de baja la factura) NO se vuelve a escribir solo: queda en `ya_estaban`.
 */
export function planDeConfirmacion(
  convertibles: readonly TicketSinFactura[], bitacora: ReadonlyMap<string, FilaConversion>,
): PlanDeConfirmacion {
  const p: PlanDeConfirmacion = { nuevos: [], reencolar: [], ya_estaban: 0 };
  for (const t of convertibles) {
    const f = bitacora.get(llaveTicket(t));
    if (!f) p.nuevos.push(t);
    else if (puedeReencolar(f)) p.reencolar.push(f);
    else p.ya_estaban++;
  }
  return p;
}

// ── [CSU.43] La selección: los tickets que marca la persona ──────────────────────────────────────────────────────

/** `[CSU.43]` Cuántos tickets se marcan en una petición. El día más grande medido tiene 957 (25-abr-2026, la 03). */
export const MAX_TICKETS_ELEGIDOS = 2_000;

/**
 * `[CSU.43]` Los tickets marcados que manda la pantalla, revisados antes de tocar la base: caja entera de 1 a 99, folio
 * alfanumérico, sin repetir (cuenta la primera vez). Devuelve la lista o el motivo del 400.
 */
export function ticketsElegidos(x: unknown): { ok: true; tickets: TicketElegidoDto[] } | { ok: false; motivo: string } {
  if (!Array.isArray(x) || !x.length) return { ok: false, motivo: '"tickets" es la lista de los tickets marcados: al menos uno.' };
  if (x.length > MAX_TICKETS_ELEGIDOS) {
    return { ok: false, motivo: `Se pueden marcar hasta ${MAX_TICKETS_ELEGIDOS.toLocaleString('es-MX')} tickets por vez; llegaron ${x.length.toLocaleString('es-MX')}.` };
  }
  const vistos = new Set<string>();
  const tickets: TicketElegidoDto[] = [];
  for (const e of x as { caja?: unknown; folio?: unknown }[]) {
    const caja = Number(e?.caja);
    const folio = String(e?.folio ?? '').trim();
    if (!Number.isInteger(caja) || caja < 1 || caja > 99 || !/^[0-9A-Za-z]{1,20}$/.test(folio)) {
      return { ok: false, motivo: 'Cada ticket marcado lleva su caja (1 a 99) y su folio.' };
    }
    const k = `${caja}|${folio}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    tickets.push({ caja, folio });
  }
  return { ok: true, tickets };
}

/** Lo que el servicio sabe de un ticket del día: CSU.35, su simulación y su renglón en la bitácora. */
export interface TicketDelDia {
  t: TicketSinFactura;
  simulacion: { asientos: AsientoPolizaDto[]; motivo: string | null } | null;
  fila: FilaConversion | null;
}

/** Por qué no se convierte un ticket de cada clase, en llano (el mismo sentido que la etiqueta de la pantalla). */
const MOTIVO_DE_CLASE: Record<Exclude<ClaseTicket, 'convertible'>, (t: TicketSinFactura) => string> = {
  // [CSU.45] Sin espera (gracia 0), lo único `reciente` es un ticket con fecha posterior a hoy.
  reciente: () => DIAS_DE_GRACIA > 0
    ? `Tiene menos de ${DIAS_DE_GRACIA} días: la factura global de su día todavía puede salir`
    : 'Su fecha es posterior a hoy: se revisa en Kepler',
  ya_facturado: () => 'Una factura viva ya lo cubre',
  parcial: () => 'Una factura cubre parte de sus renglones: se revisa en Kepler',
  no_cuadra: () => 'Sus renglones no suman su total, o Kepler lo marca facturado sin una factura que lo cubra: se revisa en Kepler',
  sin_renglones: () => 'La réplica no trae sus renglones: no se puede saber si se facturó',
  sin_costo: (t) => `Kepler no tiene costo estándar ${t.sin_costo.length === 1 ? 'del producto' : 'de los productos'} ${t.sin_costo.join(', ')} en la ficha de esta sucursal`,
  no_efectivo: () => 'Kepler registra otro medio de pago; sólo se convierte efectivo por el total',
  pago_sin_confirmar: () => 'El desglose de pagos de Kepler no comprueba cómo se cubrió el total',
  sin_corte: () => 'Su corte de caja todavía no está cerrado en Kepler, o no se identificó uno solo',
  // [CSU.46] Sólo tickets con nombre. Sin nombres de tablas: lo lee quien convierte.
  sin_cliente: () => 'Su cliente no está una sola vez en el catálogo de clientes de la sucursal en Kepler: no hay a nombre de quién facturar',
  sin_cuenta: () => 'El grupo de su cliente no dice a qué cuenta de ventas va la póliza en el catálogo de grupos de Kepler',
};

/** Lo que ya hizo la Suite con un ticket que está en la bitácora y no se vuelve a encolar. */
function motivoDeLaBitacora(f: FilaConversion): string {
  // [CSU.47] D6: la que Kepler dio de baja no se vuelve a convertir sola; se ve y se decide con el caso en la mano.
  const k = enKeplerDe(f);
  if (k === 'de_baja') return `Su UD1201-${f.kepler_folio} se dio de baja en Kepler: no se vuelve a convertir sola, se revisa con Contabilidad`;
  if (k === 'liga_rota') return `En Kepler, el folio UD1201-${f.kepler_folio} es de otro ticket: se revisa en Kepler`;
  if (f.status === 'escrito') return `Ya se convirtió${f.kepler_folio ? `: UD1201-${f.kepler_folio}` : ''}`;
  return 'Ya está en cola para convertirse';
}

/**
 * `[CSU.43]` **Qué se convierte de lo que marcó la persona**, ticket por ticket, con lo que la Suite sabe AHORA (CSU.35 de
 * nuevo, la simulación y la bitácora). Es la regla de «Validar» y la de «Convertir»: el servidor no confía en la marca.
 *
 * Listo = la misma condición con que confirmar encola un día: `convertible`, la simulación no lo rechaza y no está en la
 * bitácora (o lo está como `rechazado`/`en_duda`: se vuelve a intentar, `reintento`). Lo demás dice por qué, en este
 * orden: ya en la conversión (aunque el ODS todavía lo vea sin factura), su clase, la simulación. Un ticket que ya no
 * aparece sin factura en ese día lo dice (se facturó, se canceló o es de otro día). Un veredicto por ticket, en el orden
 * en que llegaron.
 */
export function evaluarSeleccion(
  elegidos: readonly TicketElegidoDto[], delDia: readonly TicketDelDia[], bitacora: ReadonlyMap<string, FilaConversion>, sucursal: string,
  corte?: string,
): { veredictos: VeredictoTicketDto[]; listos: TicketDelDia[] } {
  const porLlave = new Map(delDia.map((x) => [llaveTicket(x.t), x]));
  const veredictos: VeredictoTicketDto[] = [];
  const listos: TicketDelDia[] = [];
  for (const e of elegidos) {
    const llave = llaveTicket({ sucursal, caja: e.caja, folio: e.folio });
    const x = porLlave.get(llave);
    const base = { caja: e.caja, folio: e.folio, documento: documentoDelTicket(e.caja, e.folio) };
    const no = (motivo: string): VeredictoTicketDto => ({ ...base, total: x ? x.t.total : null, listo: false, reintento: false, motivo });
    if (!x) {
      const f = bitacora.get(llave);
      veredictos.push(no(f?.status === 'escrito' ? motivoDeLaBitacora(f)
        : 'Ya no aparece sin factura en este día: se facturó o se canceló en Kepler, o es de otro día'));
      continue;
    }
    if (x.fila && !puedeReencolar(x.fila)) { veredictos.push(no(motivoDeLaBitacora(x.fila))); continue; }
    if (x.t.clase !== 'convertible') { veredictos.push(no(MOTIVO_DE_CLASE[x.t.clase](x.t))); continue; }
    if (corte && x.t.corte?.clave !== corte) { veredictos.push(no('El ticket no pertenece al corte seleccionado')); continue; }
    if (!x.simulacion || x.simulacion.motivo !== null) {
      veredictos.push(no(`No se escribiría: ${x.simulacion?.motivo ?? 'no se pudo simular su póliza'}`));
      continue;
    }
    veredictos.push({ ...base, total: x.t.total, listo: true, reintento: !!x.fila, motivo: null });
    listos.push(x);
  }
  return { veredictos, listos };
}

// ── [CSU.46] Los tickets con nombre en la pestaña (anexo TF §8f, rebanada C3) ─────────────────────────────────────
// Se leen y se ven sólo donde la sucursal tiene su interruptor de tickets con nombre (D3: el canario es la 08): lo nuevo
// se apaga por sucursal (ley 15), y donde no lo tiene la pestaña queda exactamente como antes.

/** Lo único que estas reglas miran de un ticket con nombre: que traiga su cliente (los de CONTADO no lo traen). */
type ConCliente = { cliente?: { clave: string } | null };
const clienteDe = (t: TicketSinFactura): { clave: string } | null => (t as TicketSinFactura & ConCliente).cliente ?? null;

/** `[CSU.46]` A cada día, cuántos de sus tickets que se pueden convertir son de un cliente con nombre, y por cuánto. */
export function conNombrePorDia(dias: readonly DiaSinFacturaDto[], tickets: readonly TicketSinFactura[]): DiaSinFacturaDto[] {
  const m = new Map<string, { importe: number }[]>();
  for (const t of tickets) {
    if (t.clase === 'convertible' && clienteDe(t)) m.set(t.fecha, [...(m.get(t.fecha) ?? []), { importe: t.importe_sin_factura }]);
  }
  return dias.map((d) => {
    const xs = m.get(d.fecha);
    return xs ? { ...d, con_nombre: sumaConteo(xs) } : { ...d };
  });
}

/**
 * `[CSU.46]` Lo que dice «Convertir» al terminar, por tipo de ticket. Con sólo CONTADO es, letra por letra, el aviso de
 * siempre (CSU.41); con tickets con nombre agrega su escritura, que tiene su interruptor y su tope propios (D3).
 */
export function avisoDeConfirmar(
  sucursal: string,
  conf: Pick<ConfiguracionConversionDto, 'encendida' | 'tope_dia' | 'motivos'>,
  confConNombre: Pick<ConfiguracionConversionDto, 'encendida' | 'tope_dia'> | null,
  contado: number, conNombre: number,
): string {
  const partes: string[] = [];
  if (contado || !conNombre) {
    partes.push(conf.encendida
      ? `La Suite los escribe en Kepler uno por uno${conf.tope_dia === null ? '' : `, hasta ${conf.tope_dia} al día`}: el avance se ve en este día`
      : `La escritura de ${sucursal} está apagada (${conf.motivos.join(' · ')}): quedan en cola, y al encenderla la Suite los escribe en su siguiente revisión de la cola (a lo más una hora)`);
  }
  if (conNombre) {
    const tope = confConNombre?.tope_dia ?? null;
    partes.push(confConNombre?.encendida
      ? `Los de cliente con nombre se escriben uno por uno${tope === null ? '' : `, hasta ${tope} al día`}`
      : 'Los de cliente con nombre quedan en cola hasta que se habilite su escritura en Kepler');
  }
  return partes.join('. ');
}

export function conversionDto(f: FilaConversion): ConversionTicketDto {
  const enKepler = enKeplerDe(f);
  return {
    ...(sinConfirmacionDeCorte(f) ? { requiere_confirmar_corte: true } : {}),
    estado: f.status,
    ...(enKepler ? { en_kepler: enKepler } : {}), folio: f.kepler_folio, poliza: f.kepler_poliza, tabla_poliza: f.kepler_poliza_table, nota: f.note,
    intentos: f.attempts, escrito_en: f.written_at, confirmado_por: f.confirmed_by_name, confirmado_en: f.confirmed_at,
  };
}

/**
 * Los días de una sucursal: lo que ve CSU.35 por clase y lo que tiene la bitácora por estado. Un día que ya se convirtió
 * entero no sale en CSU.35 (sus tickets están en `F`) y sí en la bitácora: aparece con sus conversiones.
 */
export function diasConConversion(
  dias: readonly DiaSinFactura[],
  /** Renglones de la bitácora o, con `n` (`[CSU.35b]`), grupos de `n` renglones que dicen lo mismo, ya contados en la base. */
  filas: readonly (Pick<FilaConversion, 'ticket_date' | 'status' | 'kepler_folio' | 'kepler_estado' | 'kepler_liga'> & { n?: number })[],
): DiaSinFacturaDto[] {
  const m = new Map<string, DiaSinFacturaDto>();
  for (const d of dias) m.set(d.fecha, { fecha: d.fecha, por_clase: { ...d.por_clase }, conversion: {} });
  for (const f of filas) {
    const d = m.get(f.ticket_date) ?? { fecha: f.ticket_date, por_clase: {}, conversion: {} };
    const n = f.n ?? 1;
    d.conversion[f.status] = (d.conversion[f.status] ?? 0) + n;
    // [CSU.47] Las escritas, además, por lo que dice Kepler: sólo si se le preguntó.
    const k = enKeplerDe(f);
    if (k) d.en_kepler = { ...d.en_kepler, [k]: (d.en_kepler?.[k] ?? 0) + n };
    m.set(f.ticket_date, d);
  }
  return [...m.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/**
 * `[CSU.47]` De los que «no se escribieron», los que ya cubre otra factura: su ticket ya no está sin factura en CSU.35 (Kepler
 * lo dejó en `F` o sus renglones ya están facturados) o está, pero como `ya_facturado`. Medido el 2026-12-14: 180 tickets
 * de Padre Hidalgo del 11-dic, rechazados porque la factura global del día se adelantó; la pestaña los pintaba
 * en rojo «Revisar» para siempre, sin nada que hacer. Los que siguen sin factura se quedan como rechazados vigentes.
 */
export function conRechazosCubiertos(
  dias: readonly DiaSinFacturaDto[], filas: readonly Pick<FilaConversion, 'sucursal' | 'caja' | 'ticket_folio' | 'ticket_date' | 'status'>[],
  tickets: readonly Pick<TicketSinFactura, 'sucursal' | 'caja' | 'folio' | 'clase'>[],
): DiaSinFacturaDto[] {
  const sinFactura = new Set(tickets.filter((t) => t.clase !== 'ya_facturado').map(llaveTicket));
  const cubiertos = new Map<string, number>();
  for (const f of filas) {
    if (f.status === 'rechazado' && !sinFactura.has(llaveFila(f))) cubiertos.set(f.ticket_date, (cubiertos.get(f.ticket_date) ?? 0) + 1);
  }
  return dias.map((d) => (cubiertos.get(d.fecha) ? { ...d, rechazado_cubierto: cubiertos.get(d.fecha) } : d));
}

/**
 * `[OPS.MEM.5]` UNO para todo el proceso. Crearlo por renglón tumbaba la API: cada formateador aparta memoria fuera del tope de Node
 * y `polizas()` lo pedía hasta dos veces por póliza (medido el 2026-12-29: 30 mil fechas suben ~780 MB; con uno solo, 2 MB).
 */
const MES_EN_MEXICO = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' });

/** `YYYY-MM` de un instante, en México. */
export function mesEnMexico(iso: string): string {
  return MES_EN_MEXICO.format(new Date(iso)).slice(0, 7);
}

/** La póliza quedó en un mes anterior al de su escritura (D2: la fecha del ticket). */
export function deMesPasado(ticketDate: string, escritoEn: string): boolean {
  return ticketDate.slice(0, 7) < mesEnMexico(escritoEn);
}

export function sumaConteo(xs: readonly { importe: number }[]): ConteoClaseDto {
  return { tickets: xs.length, importe: xs.reduce((s, x) => s + centavos(x.importe), 0) / 100 };
}
