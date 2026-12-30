/**
 * `[CAH.1.4b]` C2 — **Entregar un préstamo de caja de ahorro por transferencia, y ligarlo al banco.**
 * Lo hace Tesorería: es la tercera de las tres personas que tocan el préstamo antes de que salga el
 * dinero (pide, autoriza, entrega).
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · ⭐ **Se marca al transferir, se liga después** (Edgar, 2026-12-27, opción A). Marcar deja el
 *    préstamo `entregado`: desde ese instante el fondo ya no lo cuenta como disponible. El movimiento
 *    del estado de cuenta se liga cuando llega la descarga, y lo escoge una persona: la Suite propone
 *    los de la misma cuenta, de salida, por el mismo importe y dentro de la ventana, y no adivina.
 *  · **Repetir la misma entrega no duplica ni falla**: si el préstamo ya está entregado por la misma
 *    persona, desde la misma cuenta y con la misma referencia, devuelve lo que ya estaba (doble clic).
 *  · **El banco se lee de lo que Finanzas publica** (`finance.bank_accounts`, `finance.bank_movements`),
 *    igual que el envío al fondo (`caja-de-ahorro.service.ts`), sin escribir en él.
 *  · `[CAH.1.8]` Un movimiento atestigua UNA cosa: la entrega de un préstamo, la transferencia de una baja
 *    o de un socio en el cierre, o el envío al fondo de una semana (`movimientosUsados`). Lo ya usado no se
 *    propone ni se liga, y quienes liguen el mismo movimiento se forman en fila (`formarseConElMovimiento`).
 *  · `[CAH.1.8]` Las transferencias de bajas y cierres se confirman en esta misma bandeja, con la misma regla.
 *  · `[CAH.1.4e]` La entrega en efectivo NO pasa por Caja General (Edgar, 2026-12-28): sale de la caja
 *    de la caja de ahorro, y sus actos viven en `caja-de-ahorro-prestamo-efectivo.service.ts`. Esta
 *    bandeja la muestra (`caja`, `enEfectivo`) para que Tesorería vea todo lo que entrega en un lugar.
 *  · `[CAH.1.4c]` ⭐ **La entrega se asienta en el libro, en la MISMA transacción** (Edgar, 2026-12-28):
 *    sale del banco de la empresa y el fondo le queda debiendo ese importe (`prestamoDeCajaDeAhorro`).
 *    Si el libro la rechaza (sin jornada abierta, por ejemplo), el préstamo NO queda entregado: es
 *    completa o no ocurre (ley 6). El nombre de la cuenta en el libro es el MISMO que usa el envío al
 *    fondo (alias, o banco + cuenta), para que una cuenta de la empresa sea una sola cuenta del libro.
 */
import { BadRequestException, Injectable, Logger, Optional, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  DIAS_PARA_HALLAR_LA_TRANSFERENCIA, estadoDeLaLiga, normalizarReferencia, revisarEntrega, revisarLigaDeTransferencia, revisarVencimiento,
  ventanaDeLaTransferencia,
} from '@megadulces/hr';
import type {
  BandejaDeEntregaHttp, CuentaDeLaEmpresaHttp, MovimientoDelBancoHttp, PrestamoEntregadoHttp, ResultadoDeEntregaHttp,
} from '@megadulces/contracts';
import type { PrestamoEntregadoEnEfectivoHttp } from '@megadulces/contracts';
import { prestamoDeCajaDeAhorro, type Contexto } from '@megadulces/finance';
import { SELECT_PRESTAMO, enTenantDelPrestamo, esUuid, iso, prestamoAHttp, quienHace, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import { conEfectivo, formarseEnLaCaja, leerCaja } from './caja-de-ahorro-prestamo-efectivo.lecturas';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { liquidacionesParaLaCaja } from './caja-de-ahorro-liquidaciones.lecturas';
import {
  formarseConElMovimiento, ligarTransferenciaDeLiquidacion, movimientosUsados, transferenciasDeLiquidaciones,
} from './caja-de-ahorro-liga.lecturas';

/** Cuántos días atrás se muestran los entregados que ya se ligaron con el banco. */
const DIAS_DE_RECIENTES = 30;

const SELECT_MOVIMIENTO = `
  SELECT m.id::text AS id, m.bank_account_id::text AS cuenta_id, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha,
         coalesce(m.concept, '') AS concepto,
         round(coalesce(m.amount_out, 0) * 100)::bigint::text AS salida,
         round(coalesce(m.amount_in, 0) * 100)::bigint::text AS entrada
    FROM finance.bank_movements m
   WHERE m.deleted_at IS NULL AND m.tenant_id = current_setting('app.tenant_id', true)::uuid`;

interface FilaMovimiento { id: string; cuenta_id: string; fecha: string; concepto: string; salida: string; entrada: string }

const aMovimiento = (m: FilaMovimiento): MovimientoDelBancoHttp =>
  ({ movimientoId: m.id, fecha: m.fecha, concepto: m.concepto, centavos: m.salida });

@Injectable()
export class CajaDeAhorroPrestamoEntregarService {
  private readonly logger = new Logger(CajaDeAhorroPrestamoEntregarService.name);

  /** `[CAH.1.7]` Para leer las bajas y cierres que la caja puede entregar en efectivo (la liquidación en vivo). */
  private readonly abonos: CajaDeAhorroPrestamoAbonosService;

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
    @Optional() abonos?: CajaDeAhorroPrestamoAbonosService,
  ) {
    this.abonos = abonos ?? new CajaDeAhorroPrestamoAbonosService(tenantCtx, tk);
  }

  /** Lo que espera a quien entrega: por entregar, vencidos y entregas sin confirmar en el banco. NO escribe. */
  async bandeja(usuario: { id?: string }, tenantId?: string): Promise<BandejaDeEntregaHttp> {
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, (trx) => this.leerBandeja(trx, usuario.id ?? null));
  }

  async entregar(folio: string, body: { cuentaId?: unknown; referencia?: unknown }, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const cuentaId = String(body?.cuentaId ?? '');
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      // Doble clic: la misma entrega otra vez devuelve lo que ya estaba.
      if (f.status === 'entregado' && f.delivery_method === 'transferencia' && f.transfer_account_id === cuentaId
          && f.transfer_reference === normalizarReferencia(body?.referencia) && await this.entregoQuien(trx, folio, quien)) {
        return { bandeja: await this.leerBandeja(trx, quien), hecho: `El préstamo ${folio} ya estaba entregado con esa transferencia.` };
      }
      const cuentas = await this.cuentas(trx);
      const r = revisarEntrega(
        { folio, estado: f.status, pedidoPor: f.requested_by, autorizadoPor: f.authorized_by,
          venceLaAutorizacion: f.authorization_expires_at ? new Date(f.authorization_expires_at) : null },
        { quien, ahora: new Date(), cuentaId, cuentasDeLaEmpresa: cuentas.map((c) => c.id), referencia: body?.referencia },
      );
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      // `[CAH.1.4e]` Si su efectivo ya está en la caja, transferirlo dejaría ese efectivo sin préstamo: no
      // se podría entregar ni regresar al banco con su folio. Se entrega en efectivo o se regresa primero.
      await formarseEnLaCaja(trx);
      if ((await conEfectivo(trx)).some((c) => c.folio === folio)) {
        throw new UnprocessableEntityException({
          codigo: 'tiene_efectivo_en_la_caja',
          mensaje: `El efectivo del préstamo ${folio} está en la caja: entrégalo en efectivo, o regrésalo al banco antes de transferir.`,
        });
      }
      await trx.raw(
        `UPDATE hr.savings_loans
            SET status = 'entregado', delivered_by = ?, delivered_at = now(), delivery_method = 'transferencia',
                transfer_account_id = ?::uuid, transfer_reference = ?, updated_by = ?
          WHERE folio = ? AND status = 'autorizado'`, [quien, cuentaId, r.referencia, quien, folio]);
      const cuenta = cuentas.find((c) => c.id === cuentaId)?.nombre ?? '';
      const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
      const p = prestamoDeCajaDeAhorro({
        folio, empleado: f.employee_code, cuentaBanco: cuenta, centavos: BigInt(f.principal_minor), referencia: r.referencia,
      }, ctx);
      for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
      this.logger.log(`[CAH.1.4b] préstamo ${folio} entregado por transferencia y asentado en el libro`);
      return {
        bandeja: await this.leerBandeja(trx, quien),
        hecho: `Préstamo ${folio} entregado a ${f.employee_name} por transferencia desde ${cuenta}, referencia ${r.referencia}. `
          + 'El fondo le queda debiendo ese importe a la empresa. Cuando llegue el estado de cuenta, se liga el movimiento.',
      };
    });
  }

  async ligar(folio: string, movimientoId: unknown, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const mov = String(movimientoId ?? '');
    if (!esUuid(mov)) throw new BadRequestException({ codigo: 'movimiento_invalido', mensaje: 'Escoge el movimiento del banco que es la transferencia.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      // El movimiento primero, el préstamo después: dos personas que liguen el mismo movimiento se forman en fila.
      await formarseConElMovimiento(trx, mov);
      const f = await this.leerParaEscribir(trx, folio);
      const { rows } = await trx.raw(`${SELECT_MOVIMIENTO} AND m.id = ?::uuid`, [mov]);
      const m = rows[0] as FilaMovimiento | undefined;
      if (!m) throw new UnprocessableEntityException({ codigo: 'movimiento_no_existe', mensaje: 'Ese movimiento no está en el estado de cuenta.' });
      const uso = (await movimientosUsados(trx)).get(m.id) ?? null;
      const r = revisarLigaDeTransferencia(
        { clave: folio, enPalabras: `el préstamo ${folio}`, entregada: f.status === 'entregado', medio: f.delivery_method,
          cuentaId: f.transfer_account_id, importeMinor: BigInt(f.principal_minor),
          desdeEl: f.authorized_at ? new Date(f.authorized_at) : null, entregadoEl: f.delivered_at ? new Date(f.delivered_at) : null,
          movimientoLigado: f.bank_movement_id },
        { id: m.id, cuentaId: m.cuenta_id, fecha: m.fecha, salidaMinor: BigInt(m.salida), entradaMinor: BigInt(m.entrada), usadoPor: uso },
      );
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      await trx.raw(
        `UPDATE hr.savings_loans SET bank_movement_id = ?::uuid, bank_linked_by = ?, bank_linked_at = now(), updated_by = ?
          WHERE folio = ? AND status = 'entregado' AND bank_movement_id IS NULL`, [mov, quien, quien, folio]);
      this.logger.log(`[CAH.1.4b] préstamo ${folio} ligado al movimiento ${mov}`);
      return {
        bandeja: await this.leerBandeja(trx, quien),
        hecho: `La transferencia del préstamo ${folio} quedó confirmada con el movimiento del ${m.fecha}.`,
      };
    });
  }

  /**
   * `[CAH.1.8]` Confirma en el banco la transferencia de una baja o de lo de un socio en el cierre: la
   * misma regla y la misma bandeja que el préstamo. `clave`: `baja:<folio>` o `cierre:<folio>|<empleado>`.
   */
  async ligarLiquidacion(clave: unknown, movimientoId: unknown, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const mov = String(movimientoId ?? '');
    if (!esUuid(mov)) throw new BadRequestException({ codigo: 'movimiento_invalido', mensaje: 'Escoge el movimiento del banco que es la transferencia.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const hecho = await ligarTransferenciaDeLiquidacion(trx, String(clave ?? ''), mov, quien);
      this.logger.log(`[CAH.1.8] transferencia ${String(clave)} ligada al movimiento ${mov}`);
      return { bandeja: await this.leerBandeja(trx, quien), hecho };
    });
  }

  async vencer(folio: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      const r = revisarVencimiento(
        { folio, estado: f.status, venceLaAutorizacion: f.authorization_expires_at ? new Date(f.authorization_expires_at) : null },
        new Date(),
      );
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      await trx.raw(
        `UPDATE hr.savings_loans SET status = 'vencido', updated_by = ? WHERE folio = ? AND status = 'autorizado'`, [quien, folio]);
      this.logger.log(`[CAH.1.4b] préstamo ${folio} marcado vencido`);
      return {
        bandeja: await this.leerBandeja(trx, quien),
        hecho: `Préstamo ${folio} marcado vencido: no salió dinero. Si ${f.employee_name} todavía lo necesita, se pide otra vez.`,
      };
    });
  }

  // ── Lecturas ────────────────────────────────────────────────────────────────────────────────

  /** La bandeja entera; también la devuelven los actos de la caja de efectivo (`[CAH.1.4e]`). */
  async leerBandeja(trx: Knex.Transaction, usuario: string | null): Promise<BandejaDeEntregaHttp> {
    const cuentas = await this.cuentas(trx);
    const { rows: aut } = await trx.raw(
      `${SELECT_PRESTAMO} WHERE l.status = 'autorizado' ORDER BY l.authorization_expires_at, l.folio`);
    const ahora = Date.now();
    const vigente = (f: FilaPrestamo) => f.authorization_expires_at !== null && new Date(f.authorization_expires_at).getTime() >= ahora;
    const { rows: sin } = await trx.raw(
      `${SELECT_PRESTAMO} WHERE l.status = 'entregado' AND l.delivery_method = 'transferencia' AND l.bank_movement_id IS NULL
        ORDER BY l.delivered_at, l.folio`);
    const { rows: con } = await trx.raw(
      `${SELECT_PRESTAMO} WHERE l.status IN ('entregado', 'saldado') AND l.bank_movement_id IS NOT NULL
          AND l.delivered_at > now() - make_interval(days => ?)
        ORDER BY l.delivered_at DESC, l.folio`, [DIAS_DE_RECIENTES]);
    const { rows: efe } = await trx.raw(
      `${SELECT_PRESTAMO} WHERE l.status IN ('entregado', 'saldado') AND l.delivery_method = 'efectivo'
          AND l.delivered_at > now() - make_interval(days => ?)
        ORDER BY l.delivered_at DESC, l.folio`, [DIAS_DE_RECIENTES]);
    const autorizados = aut as FilaPrestamo[];
    const hoy = todayMx();
    const liquidaciones = await liquidacionesParaLaCaja(trx, this.abonos, usuario, await conEfectivo(trx));
    const transferencias = await transferenciasDeLiquidaciones(trx, cuentas, DIAS_DE_RECIENTES);
    return {
      caja: await leerCaja(trx, hoy, usuario, new Date(), liquidaciones),
      enEfectivo: (efe as FilaPrestamo[]).map((f): PrestamoEntregadoEnEfectivoHttp => ({
        ...prestamoAHttp(f, usuario),
        entregadoEl: new Date(f.delivered_at as Date | string).toISOString(),
        entregadoPor: f.delivered_by_name ?? null,
        motivo: f.cash_reason ?? '',
        testigo: f.cash_witness_name ?? null,
      })),
      hoy,
      porEntregar: autorizados.filter(vigente).map((f) => prestamoAHttp(f, usuario)),
      vencidos: autorizados.filter((f) => !vigente(f)).map((f) => prestamoAHttp(f, usuario)),
      sinConfirmar: await this.entregados(trx, sin as FilaPrestamo[], cuentas, usuario),
      confirmados: await this.entregados(trx, con as FilaPrestamo[], cuentas, usuario),
      diasDeRecientes: DIAS_DE_RECIENTES,
      cuentas,
      diasParaHallar: DIAS_PARA_HALLAR_LA_TRANSFERENCIA,
      liquidacionesSinConfirmar: transferencias.sinConfirmar,
      liquidacionesConfirmadas: transferencias.confirmadas,
    };
  }

  /** Cada entregado con su transferencia, su movimiento ligado o los que lo pueden ser, y por qué no está ligado. */
  private async entregados(
    trx: Knex.Transaction, filas: FilaPrestamo[], cuentas: CuentaDeLaEmpresaHttp[], usuario: string | null,
  ): Promise<PrestamoEntregadoHttp[]> {
    const ligados = filas.map((f) => f.bank_movement_id).filter((x): x is string => !!x);
    const porId = new Map<string, FilaMovimiento>();
    if (ligados.length) {
      const { rows } = await trx.raw(`${SELECT_MOVIMIENTO} AND m.id::text = ANY(?::text[])`, [ligados]);
      for (const m of rows as FilaMovimiento[]) porId.set(m.id, m);
    }
    const yaUsados = await movimientosUsados(trx);
    const out: PrestamoEntregadoHttp[] = [];
    for (const f of filas) {
      const autorizadoEl = new Date(f.authorized_at as Date | string);
      const entregadoEl = new Date(f.delivered_at as Date | string);
      const ventana = ventanaDeLaTransferencia({ autorizadoEl, entregadoEl });
      const hasta = cuentas.find((c) => c.id === f.transfer_account_id)?.estadoDeCuentaHasta ?? null;
      let candidatos: MovimientoDelBancoHttp[] = [];
      if (!f.bank_movement_id && f.delivery_method === 'transferencia' && f.transfer_account_id) {
        const { rows } = await trx.raw(
          `${SELECT_MOVIMIENTO} AND m.bank_account_id = ?::uuid
              AND round(coalesce(m.amount_out, 0) * 100)::bigint = ?::bigint AND coalesce(m.amount_in, 0) = 0
              AND m.movement_date BETWEEN ?::date AND ?::date
            ORDER BY m.movement_date, m.id`,
          [f.transfer_account_id, f.principal_minor, ventana.desde, ventana.hasta]);
        candidatos = (rows as FilaMovimiento[]).filter((m) => !yaUsados.has(m.id)).map(aMovimiento);
      }
      const ligado = f.bank_movement_id ? porId.get(f.bank_movement_id) : undefined;
      out.push({
        ...prestamoAHttp(f, usuario),
        entregadoEl: entregadoEl.toISOString(),
        entregadoPor: f.delivered_by_name ?? null,
        medio: f.delivery_method ?? 'transferencia',
        cuentaId: f.transfer_account_id ?? null,
        cuentaNombre: f.transfer_account_name ?? null,
        referencia: f.transfer_reference ?? null,
        liga: estadoDeLaLiga({ ligado: !!f.bank_movement_id, autorizadoEl, entregadoEl, estadoDeCuentaHasta: hasta, candidatos: candidatos.length }),
        ventana,
        estadoDeCuentaHasta: hasta,
        movimiento: ligado ? aMovimiento(ligado) : null,
        ligadoPor: f.bank_linked_by_name ?? null,
        ligadoEl: iso(f.bank_linked_at ?? null),
        candidatos,
      });
    }
    return out;
  }

  /** Las cuentas de banco activas de la empresa (también las usa la caja de efectivo, `[CAH.1.4e]`). */
  cuentasDeLaEmpresa(trx: Knex.Transaction): Promise<CuentaDeLaEmpresaHttp[]> {
    return this.cuentas(trx);
  }

  /** Las cuentas de banco activas de la empresa, cada una con hasta qué día llega su estado de cuenta. */
  private async cuentas(trx: Knex.Transaction): Promise<CuentaDeLaEmpresaHttp[]> {
    const { rows } = await trx.raw(
      `SELECT a.id::text AS id, coalesce(a.alias, a.bank || ' ' || a.account_label, a.id::text) AS nombre,
              (SELECT to_char(max(m.movement_date), 'YYYY-MM-DD') FROM finance.bank_movements m
                WHERE m.bank_account_id = a.id AND m.deleted_at IS NULL) AS hasta
         FROM finance.bank_accounts a
        WHERE a.kind = 'bank' AND a.active AND a.tenant_id = current_setting('app.tenant_id', true)::uuid
        ORDER BY 2`);
    return (rows as { id: string; nombre: string; hasta: string | null }[])
      .map((r) => ({ id: r.id, nombre: r.nombre, estadoDeCuentaHasta: r.hasta }));
  }

  private async entregoQuien(trx: Knex.Transaction, folio: string, quien: string): Promise<boolean> {
    const { rows } = await trx.raw(`SELECT 1 FROM hr.savings_loans WHERE folio = ? AND delivered_by = ?::uuid`, [folio, quien]);
    return rows.length > 0;
  }

  private async leerParaEscribir(trx: Knex.Transaction, folio: string): Promise<FilaPrestamo> {
    const { rows } = await trx.raw(`SELECT id FROM hr.savings_loans WHERE folio = ? FOR UPDATE`, [folio]);
    if (!rows.length) throw new NotFoundException({ codigo: 'sin_prestamo', mensaje: `No hay un préstamo ${folio}.` });
    const { rows: f } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.folio = ?`, [folio]);
    return f[0] as FilaPrestamo;
  }
}
