import type { Knex } from 'knex';
import type {
  CobrosTerminalKeplerDto, ConfiguracionCobroTerminalDto, EscrituraCobroTerminalDto,
} from '@megadulces/contracts';

import { referenciaDeCobroTerminal } from '../../customer-ledger/cobro.armador';
import type { EntregaCobroTerminal, ResultadoCobroTerminalKepler } from '../../customer-ledger/kepler-cobro-sink.adapter';
import { depositosConDiaProbado, vecinosDelDeposito } from './detector';
import { entradaDelDetector, sucursalDelDeposito, type HechosDepositosTerminal } from './depositos-terminal.query';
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
}

export async function tablaExiste(db: Db): Promise<boolean> {
  return !!(await db.raw(`SELECT to_regclass(?) AS r`, [TABLA])).rows[0]?.r;
}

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
  };
  if (!encendidas.size) return r;

  const desde = masDias(hoy, -DIAS_DE_LA_PASADA);
  const { h, filas } = await dep.run(async (trx) => {
    if (!(await tablaExiste(trx))) throw new Error(`No existe ${TABLA}: falta la migración de [CB.103.1]`);
    return { h: await dep.leerHechos(trx, { desde, hasta: hoy }), filas: await leerBitacora(trx, dep.tenantId) };
  });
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
  const conDia = det.cobros.filter((c) => c.diaVenta >= desde);
  // ⛔ Sin bitácora, lo que hizo la Suite no se sabe: `null`, nunca 0 (regla 11).
  const por = (s: EstadoCobroTerminal): number | null => (hay ? filas.filter((b) => b.status === s).length : null);
  return {
    desde, hasta, medido: hay,
    motivo: hay ? null : 'La bitácora de los cobros de terminal todavía no existe en esta base (falta la migración de CB.103.1).',
    configuracion,
    resumen: {
      depositos: h.depositos.filter((d) => d.fecha >= desde).length,
      con_dia_probado: conDia.length,
      escritos_por_la_suite: por('escrito'),
      cedidos_a_la_tienda: por('cedido'),
      rechazados: por('rechazado'),
      en_duda: por('en_duda'),
      por_escribir: hay ? candidatosDeLaPasada(conDia, porRenglon, encendidas, desde, ahora()).length : null,
    },
    escrituras: filas.map(dto),
    detenidos: det.detenidos.filter((x) => x.dia >= desde)
      .map((x) => ({ sucursal: x.sucursal, dia: x.dia, motivo: x.motivo, detalle: x.detalle, depositos: x.depositos.length })),
  };
}
