import type { Knex } from 'knex';
import type {
  CobroDobleTerminalDto, CobrosTerminalKeplerDto, ConfiguracionCobroTerminalDto, EscrituraCobroTerminalDto,
} from '@megadulces/contracts';

import { referenciaDeCobroTerminal } from '../../customer-ledger/cobro.armador';
import type {
  CancelacionDuplicado, EntregaCobroTerminal, ResultadoCancelacionKepler, ResultadoCobroTerminalKepler,
} from '../../customer-ledger/kepler-cobro-sink.adapter';
import { duplicadosQueSeCancelan } from './cancelar-duplicado';
import { depositosConDiaProbado, vecinosDelDeposito } from './detector';
import {
  cobrosDoblesDeLaSuite, cortesCobradosDeMas, entradaDelDetector, sucursalDelDeposito, type CobroDobleTerminal, type CorteCobradoDeMas, type DepositoLeido, type EscritoDeLaSuite,
  type HechosDepositosTerminal,
} from './depositos-terminal.query';
import {
  camposDelResultado, candidatosDeLaPasada, evidenciaCongelada, foliosDeLaSuite, type EstadoCobroTerminal,
  type FilaBitacoraCobroTerminal,
} from './cobros-terminal.pasada';

/**
 * `[CB.103.1]` — **El motor de la pasada de los cobros de terminal: lee, decide, reclama, escribe y guarda.** Sin Nest:
 * todo lo que toca el mundo entra por `DependenciasPasada` (la transacción con el tenant, los hechos, el escritor), así
 * la prueba de base (`database/tests/test-newdb-cb1031-cobros-terminal-pasada.js`) corre ESTE código contra Postgres
 * real como `app_runtime`, con los hechos y el escritor sustituidos. El servicio de Nest sólo lo cablea.
 *
 * ── La pasada ────────────────────────────────────────────────────────────────────────────────────────────────
 *  0. Con ninguna sucursal encendida termina sin leer nada.
 *  1. Lee los hechos de los últimos `DIAS_DE_LA_PASADA` días y la bitácora; corre el detector apartando lo de la Suite.
 *  2. Por cada candidato (`candidatosDeLaPasada`), del depósito más viejo al más nuevo:
 *     a. lo **reclama** en su propia transacción (`escribiendo`, `attempts + 1`). El reclamo es optimista —exige el
 *        estado Y los intentos que leyó—: dos pasadas a la vez no reclaman el mismo depósito, ni uno que se quedó
 *        `escribiendo`, porque el reclamo cambia los intentos;
 *     b. llama al escritor, que relee el Kepler vivo (la referencia, el candado, la regla del día, los saldos);
 *     c. guarda lo que pasó (`camposDelResultado`). Si el escritor revienta, queda `en_duda`: se reintenta, y el
 *        escritor busca su referencia antes de escribir.
 *
 * `[CB.103.3]` **El vigía del cobro doble corre en cada pasada, también con las nueve apagadas** si la bitácora tiene algo
 * escrito en la ventana: apagar una tienda es justo cuando vuelve a teclear, y lo que la Suite ya escribió no se borra
 * al apagarla. Sin nada escrito, apagada sigue sin leer los hechos.
 */

type Db = Knex | Knex.Transaction;
export const TABLA = 'finance.bank_terminal_kepler_writes';
/** Cuántos días de venta hacia atrás mira la pasada. */
export const DIAS_DE_LA_PASADA = 21;
/** Cuántos depósitos intenta una pasada como máximo (noviembre, sin la tienda: 141 en el mes). */
export const TOPE_POR_PASADA = 200;

const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const ISO = (col: string): string => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Un renglón de la bitácora, como lo lee el motor. */
export interface FilaBitacora extends FilaBitacoraCobroTerminal {
  id: string;
  bank_movement_id: string | null;
  account_key: string;
  deposit_date: string;
  sale_date: string;
  amount: string;
  reference: string;
  kepler_poliza: number | null;
  note: string | null;
  written_at: string | null;
}

export interface EscritorDeCobroTerminal {
  sucursalesTerminalEncendidas(): string[];
  configuracionTerminal(sucursal: string): { encendida: boolean; motivos: string[] };
  entregarTerminal(e: EntregaCobroTerminal): Promise<ResultadoCobroTerminalKepler>;
  /** `[CB.103.5]` El cancelador del duplicado de la tienda, con su interruptor por sucursal. */
  configuracionCancelador?(sucursal: string): { encendida: boolean; motivos: string[] };
  cancelarDuplicadoDeTienda?(e: CancelacionDuplicado): Promise<ResultadoCancelacionKepler>;
}

export interface DependenciasPasada {
  tenantId: string;
  /** Una transacción con el tenant puesto (`TenantKnexService.run`). */
  run<T>(fn: (trx: Db) => Promise<T>): Promise<T>;
  leerHechos(trx: Db, rango: { desde: string; hasta: string }): Promise<HechosDepositosTerminal>;
  escritor: EscritorDeCobroTerminal;
  /** ISO. Inyectable para la prueba. */
  ahora?: () => string;
}

export interface ResultadoPasadaCobrosTerminal {
  apagado: boolean;
  encendidas: string[];
  candidatos: number;
  escritos: number;
  cedidos: number;
  rechazados: number;
  en_duda: number;
  /** Lo que no se escribió, con su porqué (para el registro del worker). */
  fallas: string[];
  /** `[CB.103.3]` Escritos de la Suite que el vigía pudo mirar en esta pasada. */
  vigilados: number;
  /** `[CB.103.3]` Lo que la Suite escribió y la tienda volvió a cobrar, en llano (para el registro del worker). */
  cobros_dobles: string[];
  /** `[CB.103.5]` Los duplicados de la tienda que la Suite canceló en esta pasada, en llano. */
  duplicados_cancelados: string[];
  /** `[CB.103.6]` Los cortes que la tienda cobró de más encima de la tarjeta que la Suite ya les aplicó, en llano. */
  cortes_cobrados_de_mas: string[];
}

export async function tablaExiste(db: Db): Promise<boolean> {
  return !!(await db.raw(`SELECT to_regclass(?) AS r`, [TABLA])).rows[0]?.r;
}

/**
 * `[CB.104]` Los motivos que el detector da DESPUÉS de probar la combinación: sus depósitos son los del día. Los de la
 * búsqueda (`sin_combinacion`, `varias_combinaciones`, `demasiadas_combinaciones`) y `deposito_en_dos_dias` traen
 * candidatos, no el día.
 */
export const RENGLONES_DEL_DIA: ReadonlySet<string> = new Set(['la_tienda_ya_lo_tecleo', 'corte_no_existe', 'corte_debe_menos']);

/** `[CB.103.3]` ¿La bitácora tiene algo escrito por la Suite desde ese día de venta? (Para vigilar con todo apagado.) */
export async function hayEscritosDesde(db: Db, tenantId: string, desde: string): Promise<boolean> {
  return !!(await db(TABLA).where({ tenant_id: tenantId, status: 'escrito' }).andWhere('sale_date', '>=', desde).first('id'));
}

/** `[CB.103.3]` Lo que la Suite escribió, desde la bitácora: lo que el vigía mira. */
export function escritosDeLaBitacora(filas: readonly FilaBitacora[]): EscritoDeLaSuite[] {
  return filas.filter((b) => b.status === 'escrito' && b.kepler_folio)
    .map((b) => ({ deposito: b.statement_line_id, sucursal: b.kepler_branch, folio: b.kepler_folio as string, diaVenta: b.sale_date }));
}

const pesos = (n: number): string => `$${n.toFixed(2)}`;

/** `[CB.103.3]` Qué vio el vigía, en llano: quién lo volvió a cobrar, por cuánto y con qué folio lo había cobrado la Suite. */
export function detalleDelCobroDoble(x: CobroDobleTerminal): string {
  const tienda = x.cobrosTienda.map((c) => `el U-A-5 ${c.folio} de la ${c.sucursal} por ${pesos(c.importe)}`).join(', ');
  const suite = `el U-A-5 ${x.folioSuite} de la ${x.sucursal}`;
  const dep = `el depósito del ${x.deposito.fecha} por ${pesos(x.deposito.importe)}`;
  if (x.regla === 'mismo_importe') return `La tienda tecleó ${tienda} por ${dep}, que la Suite ya cobró con ${suite}`;
  if (x.regla === 'sumado') return `La tienda tecleó ${tienda}: ${dep} sumado con otros, que la Suite ya cobró con ${suite}`;
  return `La tienda aplicó ${tienda}, rotulado «tarjeta», a un corte del ${x.diaVenta}; la Suite ya cobró ${dep} de ese día con ${suite}`;
}

/** `[CB.103.6]` El corte cobrado de más, en llano: cuánto, quién le aplicó qué, y qué hacer. */
export function detalleDelCorteDeMas(x: CorteCobradoDeMas): string {
  const tienda = x.deLaTienda.map((a) => `${a.doc} ${a.folio} por ${pesos(a.aplicado)}`).join(', ') || 'nada más';
  return `El corte ${x.corte} (${x.referencia}) de la ${x.sucursal} quedó cobrado de más por ${pesos(x.deMas)}: la Suite le aplicó `
    + `${pesos(x.tarjetaSuite)} de tarjeta (U-A-5 ${x.foliosSuite.join(', ')}) y la tienda le aplicó ${tienda}, sobre un corte de `
    + `${pesos(x.importe)}. Ahí la tienda debe aplicar sólo el efectivo, y lo que sobra, a la caja que quedó debiendo.`;
}

const dtoDoble = (x: CobroDobleTerminal): CobroDobleTerminalDto => ({
  renglon_banco: x.deposito.id, movimiento: x.deposito.movimiento, sucursal: x.sucursal, fecha_banco: x.deposito.fecha, dia_venta: x.diaVenta,
  importe_con_impuestos: x.deposito.importe, folio_suite: x.folioSuite,
  cobros_de_la_tienda: x.cobrosTienda.map((c) => ({ sucursal: c.sucursal, folio: c.folio, importe_con_impuestos: c.importe })),
  regla: x.regla, detalle: detalleDelCobroDoble(x),
});

export async function leerBitacora(db: Db, tenantId: string, f: { desde?: string; hasta?: string; id?: string } = {}): Promise<FilaBitacora[]> {
  const q = db(TABLA).where({ tenant_id: tenantId }).select(
    'id', db.raw('statement_line_id::text AS statement_line_id'), db.raw('bank_movement_id::text AS bank_movement_id'), 'kepler_branch',
    'account_key', 'amount', 'reference', 'status', 'attempts', 'kepler_folio', 'kepler_poliza', 'note',
    db.raw(`to_char(deposit_date, 'YYYY-MM-DD') AS deposit_date`), db.raw(`to_char(sale_date, 'YYYY-MM-DD') AS sale_date`),
    db.raw(`${ISO('next_at')} AS next_at`), db.raw(`${ISO('updated_at')} AS updated_at`), db.raw(`${ISO('written_at')} AS written_at`));
  if (f.desde) q.andWhere('sale_date', '>=', f.desde);
  if (f.hasta) q.andWhere('sale_date', '<=', f.hasta);
  if (f.id) q.andWhere('id', f.id);
  return (await q.orderBy([{ column: 'deposit_date', order: 'desc' }, { column: 'statement_line_id' }])) as FilaBitacora[];
}

const contar = (r: ResultadoPasadaCobrosTerminal, estado: EstadoCobroTerminal): void => {
  if (estado === 'escrito') r.escritos++;
  else if (estado === 'cedido') r.cedidos++;
  else if (estado === 'rechazado') r.rechazados++;
  else if (estado === 'en_duda') r.en_duda++;
};

/** `[CB.103.1]` La pasada. Idempotente: dos pasadas seguidas no escriben dos veces. */
export async function correrPasada(dep: DependenciasPasada, hoy: string): Promise<ResultadoPasadaCobrosTerminal> {
  const ahora = dep.ahora ?? (() => new Date().toISOString());
  const encendidas = new Set(dep.escritor.sucursalesTerminalEncendidas());
  const r: ResultadoPasadaCobrosTerminal = {
    apagado: !encendidas.size, encendidas: [...encendidas].sort(), candidatos: 0, escritos: 0, cedidos: 0, rechazados: 0, en_duda: 0, fallas: [],
    vigilados: 0, cobros_dobles: [], duplicados_cancelados: [], cortes_cobrados_de_mas: [],
  };
  const desde = masDias(hoy, -DIAS_DE_LA_PASADA);
  // [CB.103.3] Apagada no escribe, pero lo ya escrito se sigue vigilando; sin nada escrito, ni se leen los hechos.
  if (!encendidas.size && !(await dep.run(async (trx) => (await tablaExiste(trx)) && (await hayEscritosDesde(trx, dep.tenantId, desde))))) return r;

  const { h, filas } = await dep.run(async (trx) => {
    if (!(await tablaExiste(trx))) throw new Error(`No existe ${TABLA}: falta la migración de [CB.103.1]`);
    return { h: await dep.leerHechos(trx, { desde, hasta: hoy }), filas: await leerBitacora(trx, dep.tenantId) };
  });
  // [CB.103.3] El vigía, antes de escribir: lo que escriba esta pasada se vigila en la siguiente.
  const vigia = cobrosDoblesDeLaSuite(h, escritosDeLaBitacora(filas).filter((e) => e.diaVenta >= desde));
  r.vigilados = vigia.vigilados;
  if (vigia.fueraDeLaVentana) r.fallas.push(`${vigia.fueraDeLaVentana} cobro(s) de la Suite sin su depósito en lo leído: NO se vigilaron`);
  // [CB.103.5] Lo que la tienda tecleó de un depósito que la Suite ya cobró, y que es sólo ese depósito, se cancela del
  // lado de la tienda (Edgar, 2026-12-08). Corre también con la escritura apagada: lo escrito sigue ahí.
  const canceladas = new Set<string>();
  for (const x of duplicadosQueSeCancelan(vigia, h).cancelar) {
    if (!dep.escritor.cancelarDuplicadoDeTienda || !dep.escritor.configuracionCancelador?.(x.sucursal).encendida) continue;
    let res: ResultadoCancelacionKepler;
    try {
      res = await dep.escritor.cancelarDuplicadoDeTienda({
        sucursal: x.sucursal, folioTienda: x.folioTienda, folioSuite: x.folioSuite, importeDeposito: x.deposito.importe, cortesDelDia: x.cortesDelDia,
      });
    } catch (e) {
      res = { estado: 'rechazado', reintentable: true, motivo: `el cancelador falló sin decir qué pasó (${(e as Error)?.message})` };
    }
    if (res.estado === 'cancelado' || res.estado === 'ya_estaba') canceladas.add(`${x.sucursal}|${x.folioTienda}`);
    if (res.estado === 'cancelado') {
      r.duplicados_cancelados.push(`${x.sucursal}/U-A-5/${x.folioTienda} de la tienda (${pesos(x.deposito.importe)}, depósito del ${x.deposito.fecha}) repetía el U-A-5 ${x.folioSuite} de la Suite`);
    } else if (res.estado === 'rechazado') {
      r.fallas.push(`${x.sucursal}/U-A-5/${x.folioTienda}: no se canceló el duplicado: ${res.motivo}`);
    }
  }
  r.cobros_dobles = vigia.dobles
    .filter((x) => !(x.cobrosTienda.length === 1 && canceladas.has(`${x.cobrosTienda[0].sucursal}|${x.cobrosTienda[0].folio}`)))
    .map(detalleDelCobroDoble);
  // [CB.103.6] El otro cobro de más: la tienda aplica su efectivo al corte completo encima de la tarjeta de la Suite.
  r.cortes_cobrados_de_mas = cortesCobradosDeMas(h, escritosDeLaBitacora(filas), vigia.dobles).map(detalleDelCorteDeMas);
  if (!encendidas.size) return r;

  const porRenglon = new Map(filas.map((b) => [b.statement_line_id, b]));
  const det = depositosConDiaProbado(entradaDelDetector(h, { folios: foliosDeLaSuite(filas) }));
  const movimientoDe = new Map(h.depositos.map((d) => [d.id, d.movimiento]));
  const sucursalDe = sucursalDelDeposito(h);
  const candidatos = candidatosDeLaPasada(det.cobros, porRenglon, encendidas, desde, ahora()).slice(0, TOPE_POR_PASADA);
  r.candidatos = candidatos.length;

  for (const c of candidatos) {
    const d = c.deposito;
    const clave = h.claveDe.get(d.cuenta);
    if (!clave) { r.fallas.push(`${c.sucursal} ${d.fecha} ${d.importe.toFixed(2)}: la cuenta ${d.cuenta} no tiene clave de Kepler`); continue; }
    const previo = porRenglon.get(d.id);

    // a. Reclamar.
    const reclamado = await dep.run(async (trx) => {
      if (!previo) {
        const ins = await trx(TABLA).insert({
          tenant_id: dep.tenantId, statement_line_id: d.id, bank_movement_id: movimientoDe.get(d.id) ?? null, kepler_branch: c.sucursal,
          account_key: clave, deposit_date: d.fecha, sale_date: c.diaVenta, amount: d.importe, reference: referenciaDeCobroTerminal(d.id),
          status: 'escribiendo', attempts: 1, evidence: JSON.stringify(evidenciaCongelada(c, clave, ahora())),
        }).onConflict(['tenant_id', 'statement_line_id']).ignore().returning('id');
        return ins.length === 1;
      }
      const n = await trx(TABLA).where({ tenant_id: dep.tenantId, statement_line_id: d.id, status: previo.status, attempts: previo.attempts })
        .update({ status: 'escribiendo', attempts: trx.raw('attempts + 1'), next_at: null, updated_at: trx.fn.now() });
      return n === 1;
    });
    if (!reclamado) continue;
    const intentos = (previo?.attempts ?? 0) + 1;

    // b. Escribir: el escritor relee el Kepler vivo antes.
    let res: ResultadoCobroTerminalKepler;
    try {
      res = await dep.escritor.entregarTerminal({
        sucursal: c.sucursal, deposito: { id: d.id, cuenta: clave, fecha: d.fecha, importe: d.importe }, diaVenta: c.diaVenta,
        aplicaciones: c.aplicaciones.map((a) => ({ corte: a.corte, referencia: a.referencia, importe: a.importe })),
        // [CB.103.2] con quién pudo sumarlo la tienda: misma cuenta y sucursal, ±3 días (el candado sumado, en vivo)
        vecinos: vecinosDelDeposito(d, h.depositos, sucursalDe).map((v) => ({ id: v.id, fecha: v.fecha, importe: v.importe })),
      });
    } catch (e) {
      res = { estado: 'rechazado', reintentable: true, motivo: `COMMIT en duda: el escritor falló sin decir qué pasó (${(e as Error)?.message})` };
    }

    // c. Guardar.
    const campos = camposDelResultado(res, ahora(), intentos);
    await dep.run((trx) => trx(TABLA).where({ tenant_id: dep.tenantId, statement_line_id: d.id }).update({ ...campos, updated_at: trx.fn.now() }));
    contar(r, campos['status'] as EstadoCobroTerminal);
    if (res.estado === 'rechazado' && campos['status'] === 'rechazado') r.fallas.push(`${c.sucursal} ${d.fecha} ${d.importe.toFixed(2)}: ${res.motivo}`);
  }
  return r;
}

const dto = (b: FilaBitacora): EscrituraCobroTerminalDto => ({
  id: b.id, renglon_banco: b.statement_line_id, movimiento: b.bank_movement_id, sucursal: b.kepler_branch, cuenta: b.account_key,
  fecha_banco: b.deposit_date, dia_venta: b.sale_date, importe_con_impuestos: Number(b.amount), referencia: b.reference, estado: b.status,
  folio: b.kepler_folio, poliza: b.kepler_poliza, nota: b.note, intentos: b.attempts, siguiente_intento: b.next_at, escrito_en: b.written_at,
  actualizado_en: b.updated_at,
});

/** `GET finance/bank/cobros-terminal`: el detector cruzado con la bitácora, para el rango de días de venta. Sólo lee. */
export async function leerEstado(dep: DependenciasPasada, desde: string, hasta: string): Promise<CobrosTerminalKeplerDto> {
  const ahora = dep.ahora ?? (() => new Date().toISOString());
  const { h, filas, hay } = await dep.run(async (trx) => {
    const hay = await tablaExiste(trx);
    return { hay, h: await dep.leerHechos(trx, { desde, hasta }), filas: hay ? await leerBitacora(trx, dep.tenantId, { desde, hasta }) : [] };
  });
  const sucursales = [...new Set([...h.terminales.values()].map((x) => x.sucursal))].sort();
  const configuracion: ConfiguracionCobroTerminalDto[] = sucursales.map((s) => ({ sucursal: s, ...dep.escritor.configuracionTerminal(s) }));
  const encendidas = new Set(configuracion.filter((c) => c.encendida).map((c) => c.sucursal));
  const det = depositosConDiaProbado(entradaDelDetector(h, { folios: foliosDeLaSuite(filas) }));
  const porRenglon = new Map(filas.map((b) => [b.statement_line_id, b]));
  const depositoDe = new Map(h.depositos.map((d) => [d.id, d]));
  // [CB.104] La tarjeta que registró el POS cada día (el arqueo), en centavos para sumar sin flotantes.
  const tarjetaCent = new Map<string, number>();
  for (const t of h.turnos) tarjetaCent.set(`${t.sucursal}|${t.dia}`, (tarjetaCent.get(`${t.sucursal}|${t.dia}`) ?? 0) + Math.round(t.tarjeta * 100));
  const tarjetaDelDia = new Map([...tarjetaCent].map(([k, c]) => [k, c / 100]));
  // [CB.104] El lector evalúa cinco días de cada lado (para ver al vecino de un depósito); se publica sólo el rango.
  const enRango = (dia: string): boolean => dia >= desde && dia <= hasta;
  const conDia = det.cobros.filter((c) => enRango(c.diaVenta));
  // ⛔ Sin bitácora, lo que hizo la Suite no se sabe: `null`, nunca 0 (regla 11).
  const por = (s: EstadoCobroTerminal): number | null => (hay ? filas.filter((b) => b.status === s).length : null);
  return {
    desde, hasta, medido: hay,
    motivo: hay ? null : 'La bitácora de los cobros de terminal todavía no existe en esta base (falta la migración de CB.103.1).',
    configuracion,
    resumen: {
      depositos: h.depositos.filter((d) => enRango(d.fecha)).length,
      con_dia_probado: conDia.length,
      escritos_por_la_suite: por('escrito'),
      cedidos_a_la_tienda: por('cedido'),
      rechazados: por('rechazado'),
      en_duda: por('en_duda'),
      por_escribir: hay ? candidatosDeLaPasada(conDia, porRenglon, encendidas, desde, ahora()).length : null,
    },
    escrituras: filas.map(dto),
    // [CB.103.3] Sin bitácora no se sabe qué escribió la Suite: el vigía no mide nada (null, nunca «0 dobles»).
    vigia: hay
      ? (() => {
        const v = cobrosDoblesDeLaSuite(h, escritosDeLaBitacora(filas));
        return { vigilados: v.vigilados, fuera_de_la_ventana: v.fueraDeLaVentana, cobros_dobles: v.dobles.map(dtoDoble) };
      })()
      : { vigilados: null, fuera_de_la_ventana: null, cobros_dobles: null },
    detenidos: det.detenidos.filter((x) => enRango(x.dia)).map((x) => {
      // [CB.104] el peso del día y sus depósitos, para abrirlo en la pantalla. El detector guarda sus IDs: se resuelven
      // contra lo leído (un ID que no esté no se inventa; se cae de la lista y `depositos` sigue diciendo cuántos eran).
      const deps = x.depositos.map((id) => depositoDe.get(id)).filter((d): d is DepositoLeido => !!d)
        .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.importe - b.importe));
      // ⛔ Medido en vivo el 2026-12-07: en un día «sin combinación» el detector adjunta los CANDIDATOS de D+1 a D+5, y
      // esos mismos depósitos son candidatos de los días vecinos; sumados, noviembre daba 2,233 depósitos ($25.7 M) para
      // un mes de 743. Su suma no es el importe de ningún día: sólo se publica cuando son la combinación probada.
      const son = !x.depositos.length ? 'ninguno' as const : RENGLONES_DEL_DIA.has(x.motivo) ? 'del_dia' as const : 'candidatos' as const;
      return {
        sucursal: x.sucursal, dia: x.dia, motivo: x.motivo, detalle: x.detalle, depositos: x.depositos.length, renglones_son: son,
        // en centavos: la suma no arrastra flotantes
        importe_con_impuestos: son === 'del_dia' ? Math.round(deps.reduce((s, d) => s + Math.round(d.importe * 100), 0)) / 100 : null,
        tarjeta_del_dia_con_impuestos: tarjetaDelDia.get(`${x.sucursal}|${x.dia}`) ?? null,
        renglones: deps.map((d) => ({
          renglon_banco: d.id, movimiento: d.movimiento ?? null, fecha_banco: d.fecha, cuenta: d.cuenta, clase: d.clase, importe_con_impuestos: d.importe,
        })),
      };
    }),
  };
}
