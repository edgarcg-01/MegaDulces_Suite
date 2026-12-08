/**
 * `[LE.4.3]`–`[LE.4.6]` — El libro de efectivo detrás de la API (Fase LE, E4).
 *
 * La pantalla dice QUÉ pasó (`HechoDePersona`); la regla del servidor arma el asiento; la base lo
 * valida TODO otra vez y es la única que escribe (`cashbook.post_entry` / `create_request` /
 * `authorize_request`). Este servicio no decide nada que la base no vuelva a revisar.
 *
 * ── Decisiones, declaradas ──────────────────────────────────────────────────────────────────
 *  · La petición lleva `Idempotency-Key` (uuid): es el `request_id`. Un reintento idéntico
 *    devuelve lo mismo; con otro contenido, la base lo rechaza (B3).
 *  · Un hecho que siempre pide cuatro ojos (faltante, sobrante, ajuste, apertura) o que pasa el
 *    umbral de `authorization_rules` NO entra: queda como solicitud que otra persona autoriza.
 *  · Una solicitud vence a las 72 horas (B45). D3 dijo «sin plazo para RENDIR»; esto es otra cosa:
 *    el plazo para que alguien firme lo que se pidió.
 *  · Cerrar la jornada: quien cierra es quien hizo el ÚLTIMO arqueo de cierre de la caja en esa
 *    jornada (se lee de la base, no lo dice el cliente) y quien autoriza es la sesión. Sin arqueo
 *    no hay cierre; si son la misma persona, la base lo rechaza (B9).
 *  · El vínculo usuario → empleado no existe todavía: se manda sólo el usuario (deuda de LE.4).
 *  · La reautenticación al autorizar (B27) NO está: deuda con nombre, antes del cambio (E7).
 */
import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  CUENTA,
  EVENTOS_SIEMPRE_AUTORIZADOS,
  type AperturaDeCajaChica,
  type CajaChica,
  type ConteoDeCaja,
  type GastoPorEntrar,
  type CuentaPropuesta,
  type DestinoDeSuspenso,
  type HechoDePersona,
  type OrigenDiferencia,
  type PiezasTexto,
  type ResultadoApertura,
  type ResultadoAsentarGastos,
  type ResultadoConteo,
  type ResultadoHecho,
  type SaldoDeCuenta,
  type SaldosDelLibro,
  pesosACentavos,
} from '@megadulces/contracts';
import { traducirErrorDelLibro } from './errores';
import { gastoDeSucursal, type SalidaDeCaja } from './gasto-de-sucursal';
import {
  CUENTAS_FIJAS, apertura, aperturaDeCajaChica, chequeDepositado, chequeDevuelto, chequeRecibido, clasificarSuspenso, cobroEnDolares, depositoEnBanco,
  entregaRuta, esSinRegla, faltante, gasto, otroIngreso, regresoCustodiaAlCajon, sobrante, type Contexto, type Propuesta,
} from './reglas';

export interface UsuarioDelLibro {
  id?: string;
  username?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIGENCIA_DE_SOLICITUD = '72 hours';

type Origen = Parameters<typeof faltante>[0]['de'];

function origen(o: OrigenDiferencia): Origen {
  if (o.tipo === 'ruta') return { tipo: 'ruta', ruta: o.ruta, monto: o.monto_minor };
  if (o.tipo === 'custodia') return { tipo: 'custodia', empleado: o.empleado, nombre: o.nombre, monto: o.monto_minor };
  return { tipo: 'cajon', piezas: o.piezas };
}

function destino(d: DestinoDeSuspenso): CuentaPropuesta {
  if (d.tipo === 'cajon') return CUENTAS_FIJAS.CAJA_MXN;
  if (d.tipo === 'transito') return CUENTAS_FIJAS.TRANSITO_BANCO;
  if (d.tipo === 'ruta') return CUENTA.porRendirRuta(d.ruta);
  return CUENTA.custodia(d.empleado, d.nombre);
}

/** El hecho de la pantalla → la propuesta de asiento (la regla pura de `reglas.ts`). */
export function propuestaDeHecho(h: HechoDePersona, ctx: Contexto, usuario: string): Propuesta {
  switch (h.tipo) {
    case 'entrega_ruta': return entregaRuta({ ruta: h.ruta, piezas: h.piezas }, ctx);
    case 'gasto':
      return gasto({ concepto: h.concepto, desde: h.desde.tipo === 'cajon' ? { tipo: 'cajon', piezas: h.desde.piezas }
        : { tipo: 'custodia', empleado: h.desde.empleado, nombre: h.desde.nombre, monto: h.desde.monto_minor } }, ctx);
    case 'regreso_custodia': return regresoCustodiaAlCajon({ empleado: h.empleado, nombre: h.nombre, piezas: h.piezas }, ctx);
    case 'faltante': return faltante({ de: origen(h.de), empleado: h.empleado, nombre: h.nombre }, ctx);
    case 'sobrante': return sobrante({ en: origen(h.en), empleado: h.empleado, nombre: h.nombre }, ctx);
    case 'cobro_usd':
      return cobroEnDolares({ ruta: h.ruta, piezasUsd: h.piezas_usd, tipoDeCambio: h.tipo_de_cambio, fuente: h.fuente, fijadoPor: usuario }, ctx);
    case 'cheque_recibido': return chequeRecibido({ ruta: h.ruta, folio: h.folio, monto: h.monto_minor }, ctx);
    case 'cheque_depositado': return chequeDepositado({ folio: h.folio, monto: h.monto_minor }, ctx);
    case 'cheque_devuelto':
      return chequeDevuelto({ ruta: h.ruta, folio: h.folio, monto: h.monto_minor,
        desde: h.cuenta_banco ? { tipo: 'banco', cuentaBanco: h.cuenta_banco } : { tipo: 'transito' } }, ctx);
    case 'deposito_banco': return depositoEnBanco({ cuentaBanco: h.cuenta_banco, monto: h.monto_minor, referencia: h.referencia }, ctx);
    case 'otro_ingreso': return otroIngreso({ concepto: h.concepto, piezas: h.piezas }, ctx);
    case 'clasificar_suspenso':
      return clasificarSuspenso({ eventRefOriginal: h.event_ref_original, monto: h.monto_minor, estaEn: h.esta_en, hacia: destino(h.hacia), piezas: h.piezas }, ctx);
    case 'apertura': return apertura({ moneda: h.moneda, fecha: h.fecha, conteos: h.conteos }, ctx);
    default: {
      const nunca: never = h;
      throw new BadRequestException({ codigo: 'hecho_desconocido', mensaje: `Tipo de hecho desconocido: ${JSON.stringify(nunca)}` });
    }
  }
}

@Injectable()
export class CashbookService {
  private readonly logger = new Logger(CashbookService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private quien(u: UsuarioDelLibro | null | undefined): string {
    if (!u?.id || !UUID.test(u.id)) throw new BadRequestException({ codigo: 'sin_usuario', mensaje: 'No se pudo identificar quién hace el movimiento.' });
    return u.id;
  }

  private llave(k: string | undefined): string {
    if (!k || !UUID.test(k)) {
      throw new BadRequestException({ codigo: 'sin_idempotency_key', mensaje: 'Cada registro lleva el encabezado Idempotency-Key (un uuid), para que un reintento no lo duplique.' });
    }
    return k.toLowerCase();
  }

  private run<T>(fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(fn).catch((e: unknown) => traducirErrorDelLibro(e));
  }

  private async asegurarCuentas(trx: Knex.Transaction, cuentas: CuentaPropuesta[], usuario: string): Promise<void> {
    for (const c of cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...c, user_id: usuario })]);
  }

  private async pedir(trx: Knex.Transaction, p: Propuesta, motivo: string): Promise<ResultadoHecho> {
    const r = await trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + ?::interval) AS id`,
      [JSON.stringify(p.asiento), VIGENCIA_DE_SOLICITUD]);
    return { estado: 'por_autorizar', request_id: r.rows[0].id as string, motivo };
  }

  /** Registra un hecho de persona. Si pide cuatro ojos, queda como solicitud. */
  async registrarHecho(h: HechoDePersona, usuario: UsuarioDelLibro, idempotencyKey: string | undefined): Promise<ResultadoHecho> {
    const quien = this.quien(usuario);
    const key = this.llave(idempotencyKey);
    const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString(), requestId: key };
    return this.run(async (trx) => {
      const p = propuestaDeHecho(h, ctx, quien);
      await this.asegurarCuentas(trx, p.cuentas, quien);
      if ((EVENTOS_SIEMPRE_AUTORIZADOS as readonly string[]).includes(p.asiento.event_kind)) {
        return this.pedir(trx, p, `${p.asiento.event_kind}: siempre lo autoriza otra persona`);
      }
      await trx.raw('SAVEPOINT le_registrar');
      try {
        const r = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
        await trx.raw('RELEASE SAVEPOINT le_registrar');
        return { estado: 'asentado', entry_id: r.rows[0].id as string };
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT le_registrar');
        if ((e as { constraint?: string }).constraint === 'cashbook_requiere_autorizacion') {
          return this.pedir(trx, p, 'pasa el umbral de autorización');
        }
        throw e;
      }
    });
  }

  async autorizar(requestId: string, usuario: UsuarioDelLibro): Promise<{ entry_id: string }> {
    const quien = this.quien(usuario);
    return this.run(async (trx) => {
      const r = await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL) AS id', [requestId, quien]);
      this.logger.log(`[LE.4] solicitud ${requestId} autorizada por ${usuario.username ?? quien}`);
      return { entry_id: r.rows[0].id as string };
    });
  }

  async rechazar(requestId: string, nota: string, usuario: UsuarioDelLibro): Promise<void> {
    const quien = this.quien(usuario);
    await this.run((trx) => trx.raw('SELECT cashbook.reject_request(?, ?, NULL, ?)', [requestId, quien, nota ?? '']));
  }

  /** Pide la reversa de un asiento: siempre la autoriza otra persona. */
  async pedirReversa(entryId: string, motivo: string, usuario: UsuarioDelLibro, idempotencyKey: string | undefined): Promise<ResultadoHecho> {
    const quien = this.quien(usuario);
    const key = this.llave(idempotencyKey);
    return this.run(async (trx) => {
      const r = await trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + ?::interval) AS id`, [JSON.stringify({
        reverses_entry_id: entryId, reason: motivo, request_id: key, actor: { kind: 'persona', user_id: quien }, lines: [],
      }), VIGENCIA_DE_SOLICITUD]);
      return { estado: 'por_autorizar', request_id: r.rows[0].id as string, motivo: 'una reversa siempre la autoriza otra persona' };
    });
  }

  /** Un arqueo. En uno SORPRESA no se devuelve ni el esperado ni la diferencia (B11). */
  async contar(c: ConteoDeCaja, usuario: UsuarioDelLibro): Promise<ResultadoConteo> {
    const quien = this.quien(usuario);
    return this.run(async (trx) => {
      const r = (await trx.raw('SELECT cashbook.register_count(?::jsonb) AS r', [JSON.stringify({
        account: c.cuenta, kind: c.tipo, source: 'persona', counted_by: quien, witness_by: c.testigo ?? null,
        counted_at: c.contado_en, blind: true, pieces: c.piezas,
      })])).rows[0].r as { count_id: string; total_minor: string; expected_minor: string; difference_minor: string; finding_id: string | null };
      if (c.tipo === 'sorpresa') return { ciego: true, count_id: r.count_id, total_minor: r.total_minor };
      return { ciego: false, count_id: r.count_id, total_minor: r.total_minor, esperado_minor: r.expected_minor,
        diferencia_minor: r.difference_minor, hallazgo_id: r.finding_id };
    });
  }

  async abrirJornada(fecha: string, usuario: UsuarioDelLibro): Promise<void> {
    const quien = this.quien(usuario);
    await this.run((trx) => trx.raw('SELECT cashbook.open_day(?::date, ?)', [fecha, quien]));
  }

  /** Cierra quien hizo el último arqueo de cierre de la caja en la jornada; autoriza la sesión. */
  async cerrarJornada(fecha: string, usuario: UsuarioDelLibro): Promise<{ cerro: string; autorizo: string; excedente: string | null }> {
    const autoriza = this.quien(usuario);
    return this.run(async (trx) => {
      const arqueo = (await trx.raw(`
        SELECT c.counted_by FROM cashbook.counts c
          JOIN cashbook.accounts a ON a.id = c.account_id
          JOIN cashbook.business_days d ON d.tenant_id = c.tenant_id AND d.business_date = ?::date
         WHERE a.code = 'CAJA_MXN' AND c.kind = 'cierre' AND c.recorded_at >= d.opened_at
         ORDER BY c.recorded_at DESC LIMIT 1`, [fecha])).rows[0] as { counted_by: string } | undefined;
      if (!arqueo) {
        throw new UnprocessableEntityException({ codigo: 'cashbook_cierre_sin_arqueo', mensaje: 'Antes de cerrar la jornada falta el arqueo de cierre de la caja.' });
      }
      // `[LE.2.10]` V1: si el cajón contado pasa del tope, un hallazgo a nombre de quien cerró (sin tope fijado no se aplica).
      const regla = (await trx.raw(`SELECT to_regprocedure('cashbook.drawer_excess_finding(date, uuid)') IS NOT NULL AS ok`)).rows[0].ok as boolean;
      const excedente = regla ? ((await trx.raw('SELECT cashbook.drawer_excess_finding(?::date, ?) AS id', [fecha, arqueo.counted_by])).rows[0].id as string | null) : null;
      await trx.raw('SELECT cashbook.close_day(?::date, ?, NULL, ?, NULL)', [fecha, arqueo.counted_by, autoriza]);
      return { cerro: arqueo.counted_by, autorizo: autoriza, excedente };
    });
  }

  /**
   * Con un asiento: lo cierra la sesión (el asiento ya pasó sus cuatro ojos). Con una nota: la
   * FIRMA la sesión y queda como quien cerró quien registró el hallazgo (se lee de la base, nunca
   * lo dice el cliente); si son la misma persona, la base lo rechaza.
   */
  async cerrarHallazgo(id: string, input: { entry_id?: string; nota?: string }, usuario: UsuarioDelLibro): Promise<void> {
    const quien = this.quien(usuario);
    await this.run(async (trx) => {
      if (input.entry_id) {
        await trx.raw('SELECT cashbook.close_finding(?, ?, NULL, ?, NULL, NULL)', [id, quien, input.entry_id]);
        return;
      }
      const f = (await trx.raw('SELECT created_by, source FROM cashbook.findings WHERE id = ?', [id])).rows[0] as
        { created_by: string | null; source: string } | undefined;
      // `[LE.4.8]` Una alerta de permisos la revisa UNA persona que no hizo el cambio ni lo recibió (lo exige la base).
      if (f?.source === 'permiso') {
        await trx.raw('SELECT cashbook.close_finding(?, ?, NULL, NULL, ?, NULL)', [id, quien, input.nota ?? null]);
        return;
      }
      if (!f?.created_by) {
        throw new UnprocessableEntityException({ codigo: 'cashbook_hallazgo_sin_registrante',
          mensaje: 'Ese hallazgo no dice quién lo registró: se cierra con un movimiento, no con una nota.' });
      }
      await trx.raw('SELECT cashbook.close_finding(?, ?, NULL, NULL, ?, ?)', [id, f.created_by, input.nota ?? null, quien]);
    });
  }

  // ── `[LE.E3]` El gasto de la sucursal entra a su caja ────────────────────────────────────────

  /**
   * El SQL de las salidas de efectivo de una sucursal que el libro todavía no tiene.
   *
   * ⛔ **El centro llega resuelto a NOMBRE, no como código.** Los códigos chocan entre sucursales
   * (`011` tiene seis significados distintos), así que se resuelve contra el `kdxv` **de su propia
   * sucursal** — con el código en `c2` y el nombre en `c3`, no al revés: unir por `c1` da 0 de
   * 1,637. Lo que no resuelve llega nulo y la regla lo manda a Suspenso con su causa.
   *
   * ⛔ **El piso es la jornada más vieja del libro**, derivado: antes de que el libro abriera nadie
   * prometió asentar nada.
   */
  private static readonly SQL_SALIDAS = `
    SELECT l.sucursal,
           l.doc_tipo AS "docTipo",
           l.folio,
           to_char(l.fecha_valor, 'YYYY-MM-DD') AS "fechaValor",
           l.importe::numeric(18,2)::text AS "importeEnPesos",
           nullif(btrim(l.beneficiario), '') AS beneficiario,
           nullif(btrim(d.c11::text), '') AS referencia,
           nullif(btrim(x.c3::text), '') AS concepto
      FROM analytics.bank_movement_legs l
      LEFT JOIN kepler_ods.kdm1 d
             ON d.sucursal = l.src_sucursal AND d.c1 = l.src_c1 AND d.c2 = l.src_c2
            AND d.c3 = l.src_c3 AND d.c4 = l.src_c4 AND d.c5 = l.src_c5 AND d.c6 = l.src_c6
      LEFT JOIN kepler_ods.kdxv x
             ON x.sucursal = l.sucursal AND btrim(x.c2::text) = btrim(d.c12::text)
     WHERE l.tenant_id = current_tenant_id() AND l.clave_banco = '0011' AND l.signo < 0
       AND l.es_traspaso = false AND l.importe > 0
       AND l.fecha_valor >= (SELECT min(business_date) FROM cashbook.business_days)
       AND NOT EXISTS (
         SELECT 1 FROM cashbook.entries e
          WHERE e.event_kind = 'gasto' AND e.reverses_entry_id IS NULL
            AND e.event_ref = l.sucursal || '|' || l.doc_tipo || '|' || l.folio || '|' || l.clave_banco)`;

  /**
   * Cuánto gasto de cada sucursal espera entrar al libro. ⛔ Es un conteo, no un juicio: una caja
   * sin abrir no puede recibirlo, y eso lo dice la pantalla junto al estado de la caja.
   */
  async gastosPorEntrar(): Promise<GastoPorEntrar[]> {
    return this.run(async (trx) => (await trx.raw(`
      SELECT s.sucursal,
             count(*)::int AS salidas,
             (round(sum(s."importeEnPesos"::numeric) * 100))::bigint::text AS monto_minor,
             count(*) FILTER (WHERE s.concepto IS NULL OR s.concepto !~ '[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]')::int AS a_suspenso,
             count(*) FILTER (WHERE s."fechaValor" > (now() AT TIME ZONE 'America/Mexico_City')::date::text)::int AS futuras
        FROM (${CashbookService.SQL_SALIDAS}) s
       GROUP BY s.sucursal ORDER BY s.sucursal`)).rows as GastoPorEntrar[]);
  }

  /**
   * Asienta el gasto pendiente de UNA sucursal. Cada renglón cae en uno de cuatro, y los cuatro se
   * devuelven: asentado · sin regla (con su motivo) · a la cola (lo rechazó una regla del libro) ·
   * ya estaba.
   *
   * ⛔⛔ **Un fallo de infraestructura NO se encola**: si se encolara, se taparía. Sólo se aparta lo
   * que rechaza una regla `cashbook_*`; lo demás tira la corrida, que es lo que se quiere.
   *
   * ⛔ **Una caja sin abrir no puede recibir gasto** (`cashbook_cuenta_fisica_no_negativa`): se
   * rechaza con su nombre en vez de dejar que 200 renglones caigan a la cola por la misma causa.
   */
  async asentarGastosDeSucursal(sucursal: string, usuario: UsuarioDelLibro): Promise<ResultadoAsentarGastos> {
    const quien = this.quien(usuario);
    const clave = (sucursal ?? '').trim();
    if (!/^\d{2}$/.test(clave)) {
      throw new BadRequestException({ codigo: 'sucursal_invalida', mensaje: 'No se reconoce esa sucursal.' });
    }
    return this.run(async (trx) => {
      const jornada = (await trx.raw(`SELECT business_date::text AS d FROM cashbook.business_days WHERE state = 'abierta'`))
        .rows[0] as { d: string } | undefined;
      if (!jornada) {
        throw new UnprocessableEntityException({ codigo: 'cashbook_sin_jornada_abierta', mensaje: 'No hay una jornada abierta: el libro está cerrado.' });
      }
      const caja = (await trx.raw(`SELECT a.name, EXISTS (
            SELECT 1 FROM cashbook.entries e JOIN cashbook.entry_lines l ON l.entry_id = e.id
             WHERE l.account_id = a.id AND e.event_kind = 'apertura' AND e.reverses_entry_id IS NULL) AS abierta
          FROM cashbook.accounts a WHERE a.code = ? AND a.closed_at IS NULL`, [`CAJA_CHICA:${clave}`]))
        .rows[0] as { name: string; abierta: boolean } | undefined;
      if (!caja) throw new UnprocessableEntityException({ codigo: 'sin_caja', mensaje: 'Esa sucursal no tiene caja.' });
      if (!caja.abierta) {
        throw new UnprocessableEntityException({ codigo: 'caja_sin_abrir',
          mensaje: `${caja.name.replace(/^Caja chica · /, '')} todavía no está abierta: hay que contar su efectivo antes de que entre un gasto.` });
      }
      const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d as string;
      const nombre = caja.name.replace(/^Caja chica · /, '');

      const filas = (await trx.raw(
        `SELECT * FROM (${CashbookService.SQL_SALIDAS}) s WHERE s.sucursal = ? ORDER BY s."fechaValor", s.folio`,
        [clave])).rows as Omit<SalidaDeCaja, 'nombreSucursal'>[];

      const r: ResultadoAsentarGastos = { asentados: 0, monto_minor: '0', sin_regla: [], a_la_cola: 0, ya_estaban: 0 };
      let total = 0n;
      for (const f of filas) {
        const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: f.fechaValor, requestId: randomUUID() };
        const prop = gastoDeSucursal({ ...f, nombreSucursal: nombre }, { jornadaAbierta: jornada.d, hoy }, ctx);
        if (esSinRegla(prop)) { r.sin_regla.push({ event_ref: prop.event_ref, motivo: prop.motivo }); continue; }
        const ya = (await trx.raw(`SELECT event_hash FROM cashbook.entries WHERE event_kind = 'gasto' AND event_ref = ?
          ORDER BY event_version DESC LIMIT 1`, [prop.asiento.event_ref ?? ''])).rows[0] as { event_hash: string } | undefined;
        if (ya && ya.event_hash === prop.asiento.event_hash) { r.ya_estaban += 1; continue; }
        await trx.raw('SAVEPOINT le_gasto');
        try {
          await this.asegurarCuentas(trx, prop.cuentas, quien);
          await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(prop.asiento)]);
          await trx.raw('RELEASE SAVEPOINT le_gasto');
          r.asentados += 1;
          total += pesosACentavos(f.importeEnPesos);
        } catch (e) {
          await trx.raw('ROLLBACK TO SAVEPOINT le_gasto');
          const regla = (e as { constraint?: string }).constraint ?? '';
          if (!regla.startsWith('cashbook_')) throw e;
          await trx.raw('SELECT cashbook.enqueue_external(?::jsonb)', [JSON.stringify({
            source: 'kepler', event_ref: `${prop.asiento.event_ref}#${regla}`, reason: regla, payload: f })]);
          r.a_la_cola += 1;
        }
      }
      r.monto_minor = total.toString();
      this.logger.log(`[LE.E3] ${nombre}: ${r.asentados} asentado(s) · ${r.sin_regla.length} sin regla · ${r.a_la_cola} a la cola · ${r.ya_estaban} ya estaban`);
      return r;
    });
  }

  // ── Lectura ───────────────────────────────────────────────────────────────────────────────

  async saldos(conPiezas: boolean): Promise<SaldosDelLibro> {
    return this.run(async (trx) => {
      const cuentas = (await trx.raw(`SELECT code, name, class, currency, balance_minor::text, last_seq::text
        FROM cashbook.v_saldos ORDER BY class, code`)).rows as SaldoDeCuenta[];
      if (conPiezas) {
        const piezas = (await trx.raw('SELECT code, denom_key, pieces::text FROM cashbook.v_saldos_piezas WHERE pieces <> 0')).rows as
          { code: string; denom_key: string; pieces: string }[];
        for (const c of cuentas) {
          const suyas = piezas.filter((p) => p.code === c.code);
          if (suyas.length) c.piezas = Object.fromEntries(suyas.map((p) => [p.denom_key, p.pieces])) as PiezasTexto;
        }
      }
      const ultimo = (await trx.raw('SELECT coalesce(max(last_seq), 0)::text AS s FROM cashbook.seq_counters')).rows[0].s as string;
      const jornada = (await trx.raw(`SELECT business_date::text AS d FROM cashbook.business_days WHERE state = 'abierta'`)).rows[0] as { d: string } | undefined;
      const problemas = (await trx.raw('SELECT seq::text, problema FROM cashbook.verify_chain()')).rows as { seq: string; problema: string }[];
      return { cuentas, ultimo_asiento: ultimo, jornada_abierta: jornada?.d ?? null, integridad: { integra: problemas.length === 0, problemas } };
    });
  }

  async mayor(desdeSeq: number, limite: number): Promise<Record<string, unknown>[]> {
    const tope = Math.min(Math.max(1, limite || 200), 1000);
    return this.run(async (trx) => (await trx.raw(`
      SELECT seq::text, business_date::text, value_at, event_kind, event_ref, actor_kind, created_by, service_name, authorized_by,
             reverses_entry_id, reason, rule_version, line_no, account_code, currency, amount_minor::text, entry_id
        FROM cashbook.v_mayor WHERE seq > ? ORDER BY seq, line_no LIMIT ?`, [desdeSeq || 0, tope])).rows as Record<string, unknown>[]);
  }

  async hallazgos(): Promise<Record<string, unknown>[]> {
    return this.run(async (trx) => (await trx.raw(`SELECT id, source, account_code, business_date::text, amount_minor::text, detail,
      owner_user, opened_at, dias_abierto FROM cashbook.v_hallazgos_abiertos ORDER BY opened_at`)).rows as Record<string, unknown>[]);
  }

  async pendientes(): Promise<Record<string, unknown>[]> {
    return this.run(async (trx) => (await trx.raw(`SELECT id, event_kind, gross_minor::text, registered_by, created_at, expires_at, payload
      FROM cashbook.requests WHERE state = 'pendiente' ORDER BY created_at`)).rows as Record<string, unknown>[]);
  }

  // ── `[LE.E2]` Abrir la caja chica de una sucursal ────────────────────────────────────────────

  /**
   * ⛔⛔ **La PRIMERA cuenta de una caja la ABRE; no acusa a nadie.** Si este conteo entrara por
   * `contar()`, `register_count` lo compararía contra un esperado de cero y nacería un hallazgo de
   * sobrante **a nombre de quien contó** — por el efectivo que la tienda siempre tuvo. Por eso es
   * un acto distinto, y va **antes** del primer arqueo.
   *
   * ⭐ **Es lo que destraba el gasto (E3):** `CAJA_CHICA:0X` es física y
   * `cashbook_cuenta_fisica_no_negativa` no la deja quedar en negativo, así que una caja en cero no
   * puede gastar. El fondo no es un número que alguien elija: es el billete contado.
   *
   * ⛔ `apertura` está en `EVENTOS_SIEMPRE_AUTORIZADOS`, así que esto **nunca** asienta directo:
   * siempre queda como solicitud. Nadie abre su propia caja solo.
   */
  async abrirCajaChica(a: AperturaDeCajaChica, usuario: UsuarioDelLibro, idempotencyKey: string | undefined): Promise<ResultadoApertura> {
    const quien = this.quien(usuario);
    const key = this.llave(idempotencyKey);
    const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString(), requestId: key };
    return this.run(async (trx) => {
      const caja = CUENTA.cajaSucursal(a.sucursal, a.nombre_sucursal);
      // ⛔ Una caja se abre UNA sola vez. Una segunda apertura duplicaría el fondo y el libro
      //    seguiría cuadrando: un control de conservación no ve una fila de MÁS.
      const ya = (await trx.raw(`SELECT e.business_date::text AS d
          FROM cashbook.entries e
          JOIN cashbook.entry_lines l ON l.entry_id = e.id
          JOIN cashbook.accounts ac ON ac.id = l.account_id
         WHERE ac.code = ? AND e.event_kind = 'apertura' AND e.reverses_entry_id IS NULL
         ORDER BY e.seq LIMIT 1`, [caja.code])).rows[0] as { d: string } | undefined;
      if (ya) {
        return { estado: 'ya_abierta', abierta_el: ya.d,
          motivo: `${caja.name} se abrió el ${ya.d}. Una caja se abre una sola vez; lo que sigue es un arqueo.` };
      }

      const r = aperturaDeCajaChica({
        sucursal: a.sucursal, nombreSucursal: a.nombre_sucursal, contadoEnPesos: a.contado_en_pesos,
        piezas: a.piezas, fecha: a.fecha, contadoPor: a.contado_por?.trim() || (usuario.username ?? quien),
      }, ctx);
      // Contar cero es legítimo y NO produce asiento: el libro ya dice cero. Se declara.
      if (esSinRegla(r)) return { estado: 'contada_en_cero', motivo: r.motivo };

      await this.asegurarCuentas(trx, r.cuentas, quien);
      const req = await trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + ?::interval) AS id`,
        [JSON.stringify(r.asiento), VIGENCIA_DE_SOLICITUD]);
      // El monto se LEE del asiento que se mandó, no se recalcula: lo que se muestra es lo que entró.
      const linea = r.asiento.lines.find((l) => l.account === caja.code);
      this.logger.log(`[LE.E2] apertura de ${caja.code} pedida por ${usuario.username ?? quien}: ${linea?.amount_minor ?? '?'} centavos`);
      return { estado: 'por_autorizar', request_id: req.rows[0].id as string, contado_minor: linea?.amount_minor ?? '0',
        motivo: 'abrir una caja siempre lo firma otra persona' };
    });
  }

  /**
   * Las cajas chicas y su estado. ⛔ `abierta_el: null` es **«nunca se abrió»**, que no es lo mismo
   * que estar en cero; y `fondo_minor: null` es **NO MEDIDO**, no cero. El reporte de Dirección
   * («las diez cajas, hoy», E9) y la pantalla que las abre leen de acá.
   */
  async cajasChicas(): Promise<CajaChica[]> {
    return this.run(async (trx) => (await trx.raw(`
      SELECT a.code, a.name, a.holder_ref AS sucursal,
             coalesce(s.balance_minor, 0)::text AS saldo_minor,
             (SELECT max(e.business_date)::text FROM cashbook.entries e
                JOIN cashbook.entry_lines l ON l.entry_id = e.id
               WHERE l.account_id = a.id AND e.event_kind = 'apertura' AND e.reverses_entry_id IS NULL) AS abierta_el,
             (SELECT d.amount_minor::text FROM cashbook.drawer_limits d
               WHERE d.account_id = a.id AND d.valid_from <= current_date
               ORDER BY d.valid_from DESC LIMIT 1) AS fondo_minor,
             (SELECT max(c.counted_at)::date::text FROM cashbook.counts c WHERE c.account_id = a.id) AS ultimo_arqueo
        FROM cashbook.accounts a
        LEFT JOIN cashbook.v_saldos s ON s.code = a.code
       WHERE a.closed_at IS NULL AND a.code LIKE 'CAJA\_CHICA:%'
       ORDER BY a.holder_ref`)).rows as CajaChica[]);
  }
}
