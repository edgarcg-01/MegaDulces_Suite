/**
 * `[CAH.1.4a]` C2 — **Autorizar un préstamo de caja de ahorro.** Lo firma Finanzas (D4): es la segunda
 * de las tres personas que tocan el préstamo antes de que salga el dinero (pide, autoriza, entrega).
 *
 * Autorizar NO entrega dinero: compromete el del fondo hasta que venza la autorización. La regla (quién,
 * el calendario, cuánto hay) la decide el dominio (`revisarAutorizacion`); la base la vuelve a frenar con
 * sus candados de `cah17` (quien pidió no autoriza, sólo las transiciones del dibujo, lo asentado no cambia).
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · **El fondo se cuenta con un candado.** Dos autorizaciones al mismo tiempo leerían el mismo
 *    disponible y pasarían las dos: un candado por tenant las forma en fila (`pg_advisory_xact_lock`).
 *  · **Lo que hay en el fondo sale del LIBRO de la Suite** (ver `fondo`), no del banco: la Suite no lee
 *    el estado de cuenta del fondo. La pantalla lo dice.
 *  · **Rechazar es cancelar con motivo**, por quien autoriza. No se borra nada: queda en la historia.
 */
import { BadRequestException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  CONCEPTO_PRESTAMO, VIGENCIA_DE_AUTORIZACION_DIAS, cicloAbierto, disponibleDelFondo, inicioDelCiclo, revisarAutorizacion,
} from '@megadulces/hr';
import type { BandejaDePrestamosHttp, FondoParaPrestarHttp, ResultadoDeAutorizacionHttp } from '@megadulces/contracts';
import { leerCierres } from './caja-de-ahorro-prestamo.lecturas';
import { SELECT_PRESTAMO, enTenantDelPrestamo, prestamoAHttp, quienHace, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';

@Injectable()
export class CajaDeAhorroPrestamoAutorizarService {
  private readonly logger = new Logger(CajaDeAhorroPrestamoAutorizarService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
  ) {}

  /** Lo que espera la firma de quien autoriza, lo que ya firmó y lo que hay para prestar. NO escribe. */
  async bandeja(usuario: { id?: string }, tenantId?: string): Promise<BandejaDePrestamosHttp> {
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, (trx) => this.leerBandeja(trx, usuario.id ?? null));
  }

  async autorizar(folio: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeAutorizacionHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      // El candado del fondo primero, el del préstamo después: siempre en ese orden, para no cruzarse.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_loans:fondo'), hashtext(current_tenant_id()::text))`);
      const f = await this.leerParaEscribir(trx, folio);
      const fondo = await this.fondo(trx);
      const r = revisarAutorizacion(
        { folio, estado: f.status, pedidoPor: f.requested_by, importeMinor: BigInt(f.principal_minor), primerAbono: f.first_payment_on },
        { quien, ahora: new Date(), disponibleMinor: BigInt(fondo.disponibleMinor) },
      );
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      await trx.raw(
        `UPDATE hr.savings_loans
            SET status = 'autorizado', authorized_by = ?, authorized_at = now(), authorization_expires_at = ?::timestamptz, updated_by = ?
          WHERE folio = ? AND status = 'por_autorizar'`, [quien, r.venceEl.toISOString(), quien, folio]);
      this.logger.log(`[CAH.1.4a] préstamo ${folio} autorizado; vence ${r.venceEl.toISOString()}`);
      return {
        prestamo: prestamoAHttp(await this.leer(trx, folio), quien),
        bandeja: await this.leerBandeja(trx, quien),
        hecho: `Préstamo ${folio} autorizado para ${f.employee_name}. Todavía no sale dinero: falta entregarlo.`,
      };
    });
  }

  async rechazar(folio: string, motivo: unknown, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeAutorizacionHttp> {
    const quien = quienHace(usuario);
    const porque = String(motivo ?? '').trim();
    if (porque.length < 5) throw new BadRequestException({ codigo: 'sin_motivo', mensaje: 'Escribe por qué no se autoriza.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status !== 'por_autorizar') {
        throw new UnprocessableEntityException({ codigo: 'no_por_autorizar', mensaje: `El préstamo ${folio} ya no está por autorizar.` });
      }
      await trx.raw(
        `UPDATE hr.savings_loans SET status = 'cancelado', cancelled_by = ?, cancelled_at = now(), cancel_reason = ?, updated_by = ?
          WHERE folio = ? AND status = 'por_autorizar'`, [quien, porque, quien, folio]);
      this.logger.log(`[CAH.1.4a] préstamo ${folio} no autorizado`);
      return {
        prestamo: prestamoAHttp(await this.leer(trx, folio), quien),
        bandeja: await this.leerBandeja(trx, quien),
        hecho: `Préstamo ${folio} no autorizado. No sale dinero.`,
      };
    });
  }

  // ── Lecturas ────────────────────────────────────────────────────────────────────────────────

  private async leerBandeja(trx: Knex.Transaction, usuario: string | null): Promise<BandejaDePrestamosHttp> {
    const { rows: por } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.status = 'por_autorizar' ORDER BY l.requested_at, l.folio`);
    const { rows: aut } = await trx.raw(
      `${SELECT_PRESTAMO} WHERE l.status = 'autorizado' ORDER BY l.authorization_expires_at, l.folio`);
    return {
      hoy: todayMx(),
      fondo: await this.fondo(trx),
      porAutorizar: (por as FilaPrestamo[]).map((f) => prestamoAHttp(f, usuario)),
      autorizados: (aut as FilaPrestamo[]).map((f) => prestamoAHttp(f, usuario)),
      vigenciaDias: VIGENCIA_DE_AUTORIZACION_DIAS,
    };
  }

  /**
   * Lo que el fondo tiene para prestar, contado en el LIBRO de la Suite, en el ciclo abierto:
   *  · **ahorrado**: el saldo de las cuentas de ahorro de los socios (lo que la nómina les retuvo, neto
   *    de reversas y entregas);
   *  · **abonado**: lo que la nómina abonó a préstamos (concepto 057) desde que empezó el ciclo, asientos
   *    vivos; trae el interés;
   *  · **prestado**: el importe de los préstamos del ciclo autorizados con la autorización vigente,
   *    entregados o saldados. Un autorizado que venció ya no compromete el dinero.
   * Sin ciclo abierto no se puede prestar, y lo prestado cuenta cero.
   */
  private async fondo(trx: Knex.Transaction): Promise<FondoParaPrestarHttp> {
    const cierres = await leerCierres(trx);
    const abierto = cicloAbierto(cierres, todayMx());
    const desde = abierto ? inicioDelCiclo(cierres, abierto) : null;
    const { rows: ah } = await trx.raw(
      `SELECT coalesce(sum(b.balance_minor), 0)::text AS n
         FROM cashbook.accounts a
         JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE a.holder_kind = 'empleado' AND a.code LIKE 'AHORRO:%'`);
    const { rows: ab } = await trx.raw(
      `SELECT coalesce(sum(l.amount_minor), 0)::text AS n
         FROM cashbook.entries e
         JOIN cashbook.entry_lines l ON l.entry_id = e.id AND l.amount_minor > 0
        WHERE e.event_kind = 'caja_ahorro_semana' AND e.reverses_entry_id IS NULL
          AND split_part(e.event_ref, ':', 4) = ?
          AND (?::date IS NULL OR split_part(e.event_ref, ':', 3)::date >= ?::date)
          AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)`,
      [CONCEPTO_PRESTAMO, desde, desde]);
    const { rows: pr } = await trx.raw(
      `SELECT coalesce(sum(principal_minor), 0)::text AS n
         FROM hr.savings_loans
        WHERE cycle_id = ?::uuid
          AND (status IN ('entregado', 'saldado') OR (status = 'autorizado' AND authorization_expires_at > now()))`,
      [abierto?.id ?? '00000000-0000-0000-0000-000000000000']);
    const ahorrado = BigInt(String(ah[0]?.n ?? '0'));
    const abonado = BigInt(String(ab[0]?.n ?? '0'));
    const prestado = BigInt(String(pr[0]?.n ?? '0'));
    return {
      ahorradoMinor: ahorrado.toString(),
      abonadoMinor: abonado.toString(),
      prestadoMinor: prestado.toString(),
      disponibleMinor: disponibleDelFondo({ ahorradoMinor: ahorrado, abonadoMinor: abonado, prestadoMinor: prestado }).toString(),
      desde,
    };
  }

  private async leerParaEscribir(trx: Knex.Transaction, folio: string): Promise<FilaPrestamo> {
    const { rows } = await trx.raw(`SELECT id FROM hr.savings_loans WHERE folio = ? FOR UPDATE`, [folio]);
    if (!rows.length) throw new NotFoundException({ codigo: 'sin_prestamo', mensaje: `No hay un préstamo ${folio}.` });
    return this.leer(trx, folio);
  }

  private async leer(trx: Knex.Transaction, folio: string): Promise<FilaPrestamo> {
    const { rows } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.folio = ?`, [folio]);
    return rows[0] as FilaPrestamo;
  }
}
