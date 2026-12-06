/**
 * `[LE.4.4]` — El carril que pasa los movimientos de la máquina al libro de efectivo (Fase LE, E5:
 * operación en sombra). Identidad de servicio propia (`libro-caos`); nunca autoriza (B14).
 *
 * ── Reglas ───────────────────────────────────────────────────────────────────────────────────
 *  · ⛔ APAGADO por default: `LE_LIBRO_CAOS=on` lo enciende.
 *  · ⛔ Sin punto de apertura no hace NADA: `LE_LIBRO_CAOS_DESDE=<equipo>:<id>` es el último
 *    movimiento que el libro NO toma (en LE.3.4: `AST700-19758:1607`, la máquina en cero con dos
 *    testigos). Antes de ese punto el libro no sabe qué había, y empezar en otro lado lo dejaría
 *    pidiendo billetes que no tiene.
 *  · En orden y sin saltar: un hueco en la numeración detiene el carril y va a la cola (B41).
 *  · Lo que no tiene regla (Fin de Día, Contenido Modificado, un vaciado que no cuadra con su
 *    desglose) va a la cola con su motivo y el carril SIGUE: por las reglas, no mueve la bóveda.
 *  · Lo que dejaría la bóveda en negativo NO se fuerza: va a la cola y el carril SE DETIENE (algo
 *    anterior falta).
 *  · Idempotente: el asiento va por `event_ref` + `event_hash`; releer no duplica.
 *  · Deja su latido (`cron_runs`, `libro_caos`), también cuando está apagado o detenido.
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Knex } from 'knex';
import { KNEX_NEW_DB, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { planDeCaos, puntoDeApertura } from './carril-caos';
import { identidadDeCaos, type MovimientoCaos } from './identidad';
import { pesosACentavos } from '@megadulces/contracts';
import { cobranzaRuta, esSinRegla, movimientoCaos, type ClasificacionCaos, type Contexto, type Propuesta } from './reglas';
import { leerCodigo } from './codigo-formato';

const MEGA = '00000000-0000-0000-0000-00000000d01c';
const LOTE = 500;
const FISICAS_NEGATIVAS = new Set(['cashbook_piezas_no_negativas', 'cashbook_saldo_no_negativo']);

export interface CorridaCarril {
  estado: 'apagado' | 'sin_apertura' | 'al_dia' | 'detenido' | 'error';
  asentados: number;
  a_la_cola: number;
  ultimo: number | null;
  motivo: string | null;
}

export const carrilEncendido = (): boolean => process.env['LE_LIBRO_CAOS'] === 'on';
export const carrilKeplerEncendido = (): boolean => process.env['LE_LIBRO_KEPLER'] === 'on';

/** Un cobro de ruta a caja, agregado por cobro (`route_collections`). `importe` en pesos, texto. */
export interface CobroDeRuta {
  almacen: string;
  cobro_folio: string;
  cuenta: string;
  ruta: string;
  fecha: string;
  importe: string;
}

/** El cobro → su asiento. La llave es la misma `origen_ref` que usa el libro viejo (`almacen|U-A-5|folio|cuenta`). */
export function propuestaDeCobro(c: CobroDeRuta): Propuesta {
  return cobranzaRuta({ ruta: c.ruta, origenRef: `${c.almacen}|U-A-5|${c.cobro_folio}|${c.cuenta}`,
    monto: pesosACentavos(c.importe).toString(), fecha: c.fecha },
  { actor: { kind: 'servicio', service: 'libro-kepler' }, valueAt: `${c.fecha}T12:00:00-06:00` });
}

/**
 * `[LE.B.1]` La frase con la que un cobro rechazado llega a la cola. Dice **qué pasó y dónde se
 * arregla**, nunca «revisá esto». Una regla sin frase sale con su nombre: es deuda de redacción, no
 * un motivo para tirar el carril.
 */
const MOTIVOS_DE_COLA: Readonly<Record<string, string>> = {
  cashbook_evento_cambio: 'Kepler cambió un cobro ya asentado: reversa + versión nueva, con cuatro ojos',
  cashbook_fecha_futura: 'el cobro viene con fecha en el futuro: se corrige en el origen (la ruta), no en el libro',
  cashbook_monto_invalido: 'el cobro viene con un importe que no es dinero: se corrige en el origen (la ruta)',
  cashbook_sin_jornada_abierta: 'no hay jornada abierta en el libro: el cobro espera a que se abra',
};

export const motivoDeCola = (regla: string): string =>
  MOTIVOS_DE_COLA[regla] ?? `el libro rechazó el cobro por su regla ${regla}: se revisa en el origen`;

/**
 * `[LE.B.1]` La llave de la excepción. Un cobro CAMBIADO deja una excepción **por versión** (el hash
 * distingue), porque cada versión es un hecho nuevo que alguien tiene que firmar. Todo lo demás deja
 * **una sola** excepción por cobro: el carril reintenta cada minuto y la cola no se llena
 * (`cashbook_excepcion_unica` + `ON CONFLICT DO NOTHING`).
 */
export const refDeCola = (regla: string, eventRef: string, eventHash: string): string =>
  regla === 'cashbook_evento_cambio' ? `${eventRef}:${eventHash}` : eventRef;

@Injectable()
export class CashbookCaosCarril {
  private readonly logger = new Logger(CashbookCaosCarril.name);

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
  ) {}

  @Cron('30 * * * * *', { timeZone: 'America/Mexico_City' })
  async cadaMinuto(): Promise<void> {
    if (!carrilEncendido()) return;
    const r = await this.correr();
    await this.latir(r, 'libro_caos', 'Libro de efectivo — movimientos de la máquina');
  }

  /** Una pasada. `opciones` existe para la prueba (tenant y apertura propios); el cron usa el entorno. */
  async correr(opciones: { tenantId?: string; desde?: string } = {}): Promise<CorridaCarril> {
    const apertura = puntoDeApertura(opciones.desde ?? process.env['LE_LIBRO_CAOS_DESDE']);
    if (!apertura) {
      this.logger.warn('[LE.4.4] NO MEDIDO: sin LE_LIBRO_CAOS_DESDE el libro no sabe desde dónde tomar la máquina');
      return { estado: 'sin_apertura', asentados: 0, a_la_cola: 0, ultimo: null, motivo: 'sin punto de apertura' };
    }
    const ctx: Contexto = { actor: { kind: 'servicio', service: 'libro-caos' }, valueAt: '' };
    try {
      return await this.tenantCtx.run({ tenantId: opciones.tenantId ?? MEGA }, () => this.tk.run(async (trx) => {
        const ultimo = await this.ultimoProcesado(trx, apertura.equipo, apertura.desde);
        const movs = await this.movimientos(trx, apertura.equipo, ultimo);
        const plan = planDeCaos(movs, ultimo);
        let asentados = 0;
        let aLaCola = 0;
        let hasta = ultimo;
        const hayOrdenes = await this.hayOrdenesConCodigo(trx);
        for (const m of plan.aAsentar) {
          // `[LE.2.8]` Consumir la orden y asentar el retiro caen en el MISMO punto de guardado: si el
          // asiento no entra, la orden no queda descontada.
          await trx.raw('SAVEPOINT libro_caos');
          const clasificacion = hayOrdenes ? await this.porCodigo(trx, m) : undefined;
          const res = movimientoCaos(m, { ...ctx, valueAt: new Date(m.occurred_at).toISOString() }, clasificacion);
          if (esSinRegla(res)) {
            await trx.raw('ROLLBACK TO SAVEPOINT libro_caos');
            await trx.raw('RELEASE SAVEPOINT libro_caos');
            await this.encolar(trx, res.event_ref, res.motivo, m);
            aLaCola += 1;
            hasta = Number(m.external_id);
            continue;
          }
          for (const c of res.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
          try {
            await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(res.asiento)]);
            await trx.raw('RELEASE SAVEPOINT libro_caos');
            asentados += 1;
            hasta = Number(m.external_id);
          } catch (e) {
            await trx.raw('ROLLBACK TO SAVEPOINT libro_caos');
            const c = (e as { constraint?: string }).constraint ?? '';
            if (!FISICAS_NEGATIVAS.has(c)) throw e;
            await this.encolar(trx, identidadDeCaos(m).event_ref, `dejaría la bóveda en negativo (${c}): falta algo anterior`, m);
            return { estado: 'detenido', asentados, a_la_cola: aLaCola + 1, ultimo: hasta, motivo: `#${m.external_id} dejaría la bóveda en negativo` };
          }
        }
        if (plan.hueco) {
          const ref = `caos:${apertura.equipo}:hueco:${plan.hueco.desde}-${plan.hueco.hasta}`;
          await trx.raw('SELECT cashbook.enqueue_external(?::jsonb)', [JSON.stringify({ source: 'caos', event_ref: ref,
            reason: `faltan los movimientos ${plan.hueco.desde}–${plan.hueco.hasta} de la máquina: el libro espera`, payload: plan.hueco })]);
          return { estado: 'detenido', asentados, a_la_cola: aLaCola + 1, ultimo: hasta, motivo: `hueco ${plan.hueco.desde}–${plan.hueco.hasta}` };
        }
        return { estado: 'al_dia', asentados, a_la_cola: aLaCola, ultimo: hasta, motivo: null };
      }));
    } catch (e) {
      const motivo = (e as { constraint?: string; message?: string }).constraint ?? (e as Error).message;
      this.logger.error(`[LE.4.4] el carril de la máquina falló: ${motivo}`);
      return { estado: 'error', asentados: 0, a_la_cola: 0, ultimo: null, motivo };
    }
  }

  /** El último movimiento ya procesado: asentado o en la cola. Nunca antes del punto de apertura. */
  private async ultimoProcesado(trx: Knex.Transaction, equipo: string, desde: number): Promise<number> {
    const patron = `^caos:${equipo.replace(/[.-]/g, (c) => `[${c}]`)}:[0-9]+$`;
    const r = (await trx.raw(`
      SELECT greatest(
        (SELECT max(split_part(event_ref, ':', 3)::bigint) FROM cashbook.entries WHERE event_ref ~ ?),
        (SELECT max(split_part(event_ref, ':', 3)::bigint) FROM cashbook.external_queue WHERE source = 'caos' AND event_ref ~ ?)
      )::text AS n`, [patron, patron])).rows[0] as { n: string | null };
    return Math.max(desde, Number(r.n ?? 0));
  }

  private async movimientos(trx: Knex.Transaction, equipo: string, desde: number): Promise<MovimientoCaos[]> {
    return (await trx.raw(`
      SELECT m.device, m.external_id::text, m.type_id, m.type_label, m.occurred_at, m.total::text, m.ref, m.user_external,
             coalesce(json_agg(json_build_object('denom', d.denom::text, 'pieza_tipo', d.pieza_tipo, 'quantity', d.quantity::text))
                      FILTER (WHERE d.movement_id IS NOT NULL), '[]') AS piezas
        FROM analytics.caos_cash_movements m
        LEFT JOIN analytics.caos_cash_denominations d ON d.movement_id = m.id
       WHERE m.device = ? AND m.external_id > ?
       GROUP BY m.id ORDER BY m.external_id LIMIT ?`, [equipo, desde, LOTE])).rows as MovimientoCaos[];
  }

  /**
   * `[LE.1.14]` ¿La base ya tiene las órdenes con código? Si la API se despliega antes que la migración,
   * el carril sigue como hasta hoy (sin código → Suspenso) en vez de caerse (expand/contract).
   */
  private async hayOrdenesConCodigo(trx: Knex.Transaction): Promise<boolean> {
    const r = (await trx.raw(`SELECT to_regprocedure('cashbook.consume_order(text, bigint, timestamptz)') IS NOT NULL AS hay`)).rows[0] as { hay: boolean };
    return r.hay === true;
  }

  /**
   * `[LE.2.8]` La regla del código: un retiro (Dispensar) cuya referencia empieza con el código de una
   * orden vigente se asienta con la clasificación de esa orden, y la orden se descuenta. Sin código,
   * con uno mal verificado, vencido, usado o por más de lo ordenado: sin clasificación → Suspenso.
   * La base decide el saldo (`consume_order`); aquí sólo se lee el código.
   */
  private async porCodigo(trx: Knex.Transaction, m: MovimientoCaos): Promise<ClasificacionCaos | undefined> {
    if (m.type_id !== 4) return undefined;
    const l = leerCodigo(m.ref);
    if (!l.ok) return undefined;
    const sale = pesosACentavos(String(m.total).replace(/^-/, ''));
    const r = (await trx.raw('SELECT cashbook.consume_order(?, ?, ?) AS r',
      [l.codigo, sale.toString(), new Date(m.occurred_at).toISOString()])).rows[0].r as { ok: boolean; classification?: ClasificacionCaos };
    return r.ok ? r.classification : undefined;
  }

  private async encolar(trx: Knex.Transaction, ref: string, motivo: string, m: MovimientoCaos): Promise<void> {
    await trx.raw('SELECT cashbook.enqueue_external(?::jsonb)', [JSON.stringify({ source: 'caos', event_ref: ref, reason: motivo,
      payload: { external_id: m.external_id, type_label: m.type_label, total: m.total, occurred_at: m.occurred_at } })]);
  }

  // ── La mitad de Kepler: lo que la ruta cobró → «por rendir» de la ruta ────────────────────────

  @Cron('45 * * * * *', { timeZone: 'America/Mexico_City' })
  async cadaMinutoKepler(): Promise<void> {
    if (!carrilKeplerEncendido()) return;
    const r = await this.correrKepler();
    await this.latir(r, 'libro_kepler', 'Libro de efectivo — cobranza de ruta de Kepler');
  }

  /**
   * `[LE.4.4]` Cada cobro de ruta a la Caja General (`cuenta 0011`) desde el punto de apertura
   * entra una vez: + Por rendir · ruta / − Cobranza reconocida. Si Kepler cambia un cobro ya
   * asentado, la base lo rechaza (`cashbook_evento_cambio`) y va a la cola: la reversa y la versión
   * nueva las firma una persona (B42). El orden no importa: «por rendir» admite negativo.
   *
   * ⭐⭐ `[LE.B.1]` **Una regla que rechaza un cobro aparta ESE cobro; los demás entran.** Hasta el
   * 2026-12-05 sólo se apartaba `cashbook_evento_cambio` y cualquier otro rechazo tiraba la
   * transacción entera — y como el carril relee todo desde el punto de apertura en cada corrida, el
   * dato malo volvía a envenenar: no era un retraso, era un **bloqueo permanente**.
   *
   * *Cifra: tres cobros con la fecha tecleada en el futuro (21 y 30 de diciembre, $61,329.10)
   * tuvieron el carril caído **89 de 89 corridas** y dejaron **166 cobros por $1,787,149.11** sin
   * asentar desde el 24-nov, mientras la caja registraba $3,082,500.84 de ingreso sin testigo. El
   * error se escribía en el latido y en el registro una vez por minuto, sin destinatario.*
   *
   * ⛔ **Sólo se aparta lo que rechaza una REGLA DEL LIBRO** (`cashbook_*`). Un fallo de
   * infraestructura —conexión, permisos, una función que no existe— **sigue tirando el carril**: si
   * se encolara, se taparía. Encolar es idempotente (`cashbook_excepcion_unica`), así que reintentar
   * cada minuto no llena la cola.
   */
  async correrKepler(opciones: { tenantId?: string; desde?: string } = {}): Promise<CorridaCarril> {
    const desde = (opciones.desde ?? process.env['LE_LIBRO_KEPLER_DESDE'] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
      this.logger.warn('[LE.4.4] NO MEDIDO: sin LE_LIBRO_KEPLER_DESDE el libro no sabe desde qué día tomar la cobranza');
      return { estado: 'sin_apertura', asentados: 0, a_la_cola: 0, ultimo: null, motivo: 'sin fecha de apertura' };
    }
    try {
      return await this.tenantCtx.run({ tenantId: opciones.tenantId ?? MEGA }, () => this.tk.run(async (trx) => {
        let asentados = 0;
        let aLaCola = 0;
        for (const c of await this.cobrosDeKepler(trx, desde)) {
          const p = propuestaDeCobro(c);
          // Ya asentado con la misma huella: nada que hacer (y no se cuenta: el latido no miente).
          const ya = (await trx.raw(`SELECT event_hash FROM cashbook.entries WHERE event_kind = 'cobranza_ruta' AND event_ref = ?
            ORDER BY event_version DESC LIMIT 1`, [p.asiento.event_ref ?? ''])).rows[0] as { event_hash: string } | undefined;
          if (ya && ya.event_hash === p.asiento.event_hash) continue;
          await trx.raw('SAVEPOINT libro_kepler');
          try {
            for (const cuenta of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(cuenta)]);
            await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(p.asiento)]);
            await trx.raw('RELEASE SAVEPOINT libro_kepler');
            asentados += 1;
          } catch (e) {
            await trx.raw('ROLLBACK TO SAVEPOINT libro_kepler');
            const regla = (e as { constraint?: string }).constraint ?? '';
            if (!regla.startsWith('cashbook_')) throw e;
            await trx.raw('SELECT cashbook.enqueue_external(?::jsonb)', [JSON.stringify({ source: 'kepler',
              event_ref: refDeCola(regla, p.asiento.event_ref ?? '', p.asiento.event_hash ?? ''),
              reason: motivoDeCola(regla), payload: c })]);
            aLaCola += 1;
          }
        }
        return { estado: 'al_dia', asentados, a_la_cola: aLaCola, ultimo: null, motivo: null };
      }));
    } catch (e) {
      const motivo = (e as { constraint?: string; message?: string }).constraint ?? (e as Error).message;
      this.logger.error(`[LE.4.4] el carril de cobranza falló: ${motivo}`);
      return { estado: 'error', asentados: 0, a_la_cola: 0, ultimo: null, motivo };
    }
  }

  /**
   * La fuente: `analytics.route_collections` (el push de las camionetas; el cobro de ruta NO viaja
   * al ODS — RC.3). Validada el 2026-10-27 contra los depósitos de CAOS que declaran ruta y día:
   * mediana depósito/cobro 0.994, 65 de 99 coinciden casi al peso contra 2 de 99 con la ruta
   * equivocada (placebo). Un billete por COBRO: se agrega por cobro, no por corte saldado.
   * `protected` para que la prueba la sustituya: la tabla no existe en la base de prueba.
   */
  protected async cobrosDeKepler(trx: Knex.Transaction, desde: string): Promise<CobroDeRuta[]> {
    return (await trx.raw(`
      SELECT almacen, cobro_folio, cuenta, regexp_replace(truck, '^ruta_0*', '') AS ruta, fecha::text AS fecha, sum(importe)::numeric(18,2)::text AS importe
        FROM analytics.route_collections
       WHERE cuenta = '0011' AND fecha >= ?::date
       GROUP BY almacen, cobro_folio, cuenta, truck, fecha
       ORDER BY fecha, almacen, cobro_folio`, [desde])).rows as CobroDeRuta[];
  }

  private async latir(r: CorridaCarril, jobKey = 'libro_caos', label = 'Libro de efectivo — movimientos de la máquina'): Promise<void> {
    const error = r.estado === 'error' || r.estado === 'sin_apertura' || r.estado === 'detenido' ? r.motivo : null;
    await this.knex('analytics.cron_runs').insert({
      tenant_id: MEGA, job_key: jobKey, label,
      last_start: this.knex.fn.now(), last_finish: this.knex.fn.now(), status: error ? 'error' : 'ok',
      rows_affected: r.asentados, note: error ? null : `${r.asentados} asentado(s) · ${r.a_la_cola} a la cola · hasta #${r.ultimo ?? '—'}`,
      error, host: 'worker', updated_at: this.knex.fn.now(),
    }).onConflict(['tenant_id', 'job_key']).merge()
      .catch((e: Error) => this.logger.warn(`[LE.4.4] latido: ${e.message}`));
  }
}
