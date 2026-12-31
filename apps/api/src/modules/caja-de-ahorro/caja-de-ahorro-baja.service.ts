/**
 * `[CAH.1.1c]` **La liquidación de quien se da de baja** (Edgar, 2026-12-29).
 *
 *  · **Se abre sola** al dar de baja al socio (en la misma transacción que cierra su membresía), y
 *    queda por entregar en la bandeja de Tesorería.
 *  · **Los importes se calculan en vivo** hasta entregarla, porque la nómina de su última semana puede
 *    llegar después de la baja; al entregar se fijan en el documento.
 *  · **Sólo lo ahorrado, sin intereses**; si debe un préstamo, primero se cobra de su ahorro, y lo que
 *    falte lo descuenta Nóminas del finiquito y, si no alcanza, al aval (`liquidarBaja`).
 *  · **Se entrega como el préstamo:** transferencia desde la cuenta de la empresa, y el fondo le queda
 *    debiendo ese importe, que se descuenta del envío. Todo en UN asiento y en la misma transacción
 *    que el documento: completa o no ocurre (ley 6).
 *  · **Dos personas:** quien registró la baja no la entrega.
 *  · Un préstamo que su ahorro cubre completo queda saldado por la baja, en la semana en que se entregó.
 *
 *  · `[CAH.1.7]` **O en efectivo**, desde la caja de la caja de ahorro (la misma de los préstamos, aparte
 *    de Caja General), a quien no cobra por banco: con motivo, contado, firmado y con testigo. Ese acto lo
 *    empieza la caja (`caja-de-ahorro-prestamo-efectivo.service.ts`) y llama a `entregarDentro`, para que
 *    la baja se entregue con UNA sola regla por los dos medios. Mientras su efectivo esté en la caja, la
 *    baja no se transfiere ni se cancela.
 *
 * `[CAH.1.8]` La transferencia se confirma en el banco desde Entregar préstamos, con la misma regla que el
 * préstamo (`caja-de-ahorro-liga.lecturas.ts`); aquí sólo se lee si ya se confirmó (`confirmadaEnElBanco`).
 *
 * ⛔ Lo que NO hace todavía: seguir el cobro al aval. Se declara en la pantalla.
 */
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  claveDeBaja, normalizarReferencia, sabadoDeLaSemana, ultimaSemanaComoSocio, type LiquidacionDeBaja,
} from '@megadulces/hr';
import type { BajaHttp, BandejaDeBajasHttp, CuentaDeLaEmpresaHttp, ResultadoDeBajaHttp } from '@megadulces/contracts';
import { retiroDeCajaDeAhorro, type Contexto } from '@megadulces/finance';
import { enTenantDelPrestamo, esUuid, iso, quienHace } from './caja-de-ahorro-prestamo.comun';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { ultimoDatoDelRecibo } from './caja-de-ahorro.recibo';
import {
  NO_ENTREGA_QUIEN_REGISTRO_LA_BAJA, SELECT_BAJA, liquidacionEnVivo, type EnVivo, type FilaBaja,
} from './caja-de-ahorro-baja.en-vivo';
import { conEfectivo, formarseEnLaCaja, type MedioDeEntrega } from './caja-de-ahorro-prestamo-efectivo.lecturas';

/** Cuántos días atrás se muestran las liquidaciones ya entregadas o canceladas. */
const DIAS_DE_RECIENTES = 30;

const centavos = (x: bigint) => x.toString();
const pesos = (c: bigint): string => {
  const n = c < 0n ? -c : c;
  return `$${(n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(n % 100n).toString().padStart(2, '0')}`;
};

@Injectable()
export class CajaDeAhorroBajaService {
  private readonly logger = new Logger(CajaDeAhorroBajaService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
    private readonly abonos: CajaDeAhorroPrestamoAbonosService,
    private readonly entrega: CajaDeAhorroPrestamoEntregarService,
  ) {}

  /**
   * Abre la liquidación de una baja, dentro de la transacción que la registra. `BCA-<año>-<número>`,
   * consecutivo por tenant y año, con candado para que dos bajas no tomen el mismo.
   */
  static async abrir(
    trx: Knex.Transaction,
    b: { memberId: string; empleado: string; nombre: string; leftOn: string; quien: string | null },
  ): Promise<string> {
    const anio = todayMx().slice(0, 4);
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_withdrawals:folio'), hashtext(current_tenant_id()::text))`);
    const { rows } = await trx.raw(
      `SELECT coalesce(max(substring(folio FROM '^BCA-\\d{4}-(\\d+)$')::int), 0) + 1 AS n
         FROM hr.savings_withdrawals WHERE folio LIKE ?`, [`BCA-${anio}-%`]);
    const folio = `BCA-${anio}-${String(rows[0].n).padStart(4, '0')}`;
    await trx.raw(
      `INSERT INTO hr.savings_withdrawals (tenant_id, folio, member_id, employee_code, employee_name, left_on, created_by, updated_by)
       VALUES (current_tenant_id(), ?, ?::uuid, ?, ?, ?::date, ?, ?)`,
      [folio, b.memberId, b.empleado, b.nombre, b.leftOn, b.quien, b.quien]);
    return folio;
  }

  /** Lo que espera a Tesorería: las bajas por entregar, con su liquidación en vivo. NO escribe. */
  async bandeja(usuario: { id?: string }, tenantId?: string): Promise<BandejaDeBajasHttp> {
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, (trx) => this.leerBandeja(trx, usuario.id ?? null));
  }

  async entregar(folio: string, body: { cuentaId?: unknown; referencia?: unknown }, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeBajaHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      // Se forma en la fila de la caja: si su efectivo está adentro, la baja no se transfiere.
      await formarseEnLaCaja(trx);
      const hecho = await this.entregarDentro(trx, folio, { medio: 'transferencia', cuentaId: body?.cuentaId, referencia: body?.referencia }, quien);
      return { bandeja: await this.leerBandeja(trx, quien), hecho };
    });
  }

  /**
   * `[CAH.1.7]` **Entrega la liquidación dentro de una transacción que ya está en la fila de la caja**, por
   * transferencia o en efectivo, y devuelve la frase de lo hecho. La usan `entregar` (transferencia) y la
   * caja de efectivo (efectivo): las reglas de la baja son las mismas por los dos medios.
   */
  async entregarDentro(trx: Knex.Transaction, folio: string, medio: MedioDeEntrega, quien: string): Promise<string> {
    const f = await this.leerParaEscribir(trx, folio);
    if (f.status === 'entregado') return `La liquidación ${folio} ya estaba entregada.`;
    if (f.status !== 'por_entregar') {
      throw new ConflictException({ codigo: 'no_esta_por_entregar', mensaje: `La liquidación ${folio} está cancelada: ya no se entrega.` });
    }
    if (f.created_by && f.created_by === quien) {
      throw new UnprocessableEntityException({ codigo: 'misma_persona', mensaje: NO_ENTREGA_QUIEN_REGISTRO_LA_BAJA });
    }
    // Lo que se va a fijar se calcula en la misma transacción que lo asienta, con el préstamo bloqueado.
    const v = await this.enVivo(trx, f, true);
    if (v.bloqueo) throw new UnprocessableEntityException({ codigo: v.bloqueo.motivo, mensaje: v.bloqueo.razon });
    const l = v.liquidacion as LiquidacionDeBaja;
    const enLaCaja = (await conEfectivo(trx)).some((c) => c.folio === claveDeBaja(folio));

    let cuentaId: string | null = null;
    let cuentaNombre = '';
    let referencia: string | null = null;
    let efectivo: Awaited<ReturnType<Extract<MedioDeEntrega, { medio: 'efectivo' }>['revisar']>> | null = null;
    if (l.aEntregarMinor > 0n && medio.medio === 'efectivo') {
      efectivo = await medio.revisar(l.aEntregarMinor, `de la baja ${folio}`, 'la liquidación es de');
    } else if (l.aEntregarMinor > 0n && medio.medio === 'transferencia') {
      if (enLaCaja) {
        throw new UnprocessableEntityException({
          codigo: 'tiene_efectivo_en_la_caja',
          mensaje: `El efectivo de la baja ${folio} está en la caja: entrégalo en efectivo, o regrésalo al banco antes de transferir.`,
        });
      }
      cuentaId = typeof medio.cuentaId === 'string' && esUuid(medio.cuentaId) ? medio.cuentaId : null;
      const cuentas = await this.entrega.cuentasDeLaEmpresa(trx);
      const cuenta = cuentas.find((c) => c.id === cuentaId);
      if (!cuenta) {
        throw new BadRequestException({ codigo: 'sin_cuenta', mensaje: 'Escoge de qué cuenta de la empresa salió la transferencia.' });
      }
      cuentaNombre = cuenta.nombre;
      referencia = normalizarReferencia(medio.referencia);
      if (!referencia) {
        throw new BadRequestException({ codigo: 'sin_referencia', mensaje: 'Escribe la referencia que dio el banco al transferir.' });
      }
    } else if (medio.medio === 'efectivo') {
      throw new UnprocessableEntityException({
        codigo: 'sin_dinero', mensaje: `A la baja ${folio} no se le entrega dinero: regístrala desde Bajas, sin efectivo.`,
      });
    }

    let asiento: string | null = null;
    if (l.compensadoMinor + l.aEntregarMinor > 0n) {
      const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
      const p = retiroDeCajaDeAhorro({
        folio, empleado: f.employee_code, nombre: f.employee_name,
        compensado: l.compensadoMinor, entregado: l.aEntregarMinor,
        ...(efectivo ? { efectivo: efectivo.piezas } : { cuentaBanco: cuentaNombre, referencia: referencia ?? '' }),
      }, ctx);
      for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      const { rows } = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
      asiento = String(rows[0].id);
    }

    await trx.raw(
      `UPDATE hr.savings_withdrawals
          SET status = 'entregado', savings_minor = ?, loan_id = ?::uuid, loan_pending_minor = ?, offset_minor = ?,
              payout_minor = ?, shortfall_minor = ?, cashbook_entry_id = ?::uuid,
              delivery_method = ?, transfer_account_id = ?::uuid, transfer_reference = ?,
              cash_reason = ?, cash_recipient_signature_png = ?, cash_witness_user_id = ?::uuid, cash_witness_signature_png = ?,
              delivered_by = ?, delivered_at = now(), updated_by = ?
        WHERE folio = ? AND status = 'por_entregar'`,
      [centavos(l.ahorroMinor), v.prestamo?.id ?? null, centavos(l.pendienteMinor), centavos(l.compensadoMinor),
        centavos(l.aEntregarMinor), centavos(l.faltaMinor), asiento,
        l.aEntregarMinor > 0n ? medio.medio : 'sin_dinero', cuentaId, referencia,
        efectivo?.motivo ?? null, efectivo?.firmaDeQuienRecibe ?? null, efectivo?.testigoId ?? null, efectivo?.firmaDelTestigo ?? null,
        quien, quien, folio]);

    // Si su ahorro cubrió todo lo que debía, el préstamo queda saldado por la baja, en esta semana.
    let saldado = false;
    if (v.prestamo && l.compensadoMinor > 0n && l.faltaMinor === 0n) {
      await trx.raw(
        `UPDATE hr.savings_loans
            SET status = 'saldado', settled_by = ?, settled_at = now(), settled_week = ?::date,
                settled_withdrawal_id = (SELECT id FROM hr.savings_withdrawals WHERE folio = ?), updated_by = ?
          WHERE id = ?::uuid AND status = 'entregado'`,
        [quien, sabadoDeLaSemana(todayMx()), folio, quien, v.prestamo.id]);
      saldado = true;
    }
    this.logger.log(`[CAH.1.1c] liquidación ${folio} entregada (${l.aEntregarMinor > 0n ? medio.medio : 'sin dinero'})`);
    return this.frase(folio, f.employee_name, l, v, efectivo ? null : { cuenta: cuentaNombre, referencia }, saldado);
  }

  async cancelar(folio: string, body: { motivo?: unknown }, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeBajaHttp> {
    const quien = quienHace(usuario);
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : '';
    if (!motivo) throw new BadRequestException({ codigo: 'sin_motivo', mensaje: 'Escribe por qué se cancela: no salió dinero y queda en la historia.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await formarseEnLaCaja(trx);
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status === 'cancelado') return { bandeja: await this.leerBandeja(trx, quien), hecho: `La liquidación ${folio} ya estaba cancelada.` };
      if (f.status !== 'por_entregar') {
        throw new ConflictException({ codigo: 'no_esta_por_entregar', mensaje: `La liquidación ${folio} ya se entregó: no se cancela.` });
      }
      // `[CAH.1.7]` Con su efectivo en la caja, cancelarla dejaría ese efectivo sin dueño.
      if ((await conEfectivo(trx)).some((c) => c.folio === claveDeBaja(folio))) {
        throw new UnprocessableEntityException({
          codigo: 'tiene_efectivo_en_la_caja', mensaje: `El efectivo de la baja ${folio} está en la caja: regrésalo al banco antes de cancelarla.`,
        });
      }
      await trx.raw(
        `UPDATE hr.savings_withdrawals SET status = 'cancelado', cancelled_by = ?, cancelled_at = now(), cancel_reason = ?, updated_by = ?
          WHERE folio = ? AND status = 'por_entregar'`, [quien, motivo, quien, folio]);
      this.logger.log(`[CAH.1.1c] liquidación ${folio} cancelada`);
      return { bandeja: await this.leerBandeja(trx, quien), hecho: `Liquidación ${folio} de ${f.employee_name} cancelada: no salió dinero.` };
    });
  }

  // ── lecturas ──────────────────────────────────────────────────────────────────────────────

  private async leerBandeja(trx: Knex.Transaction, usuario: string | null): Promise<BandejaDeBajasHttp> {
    const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
    const { rows } = await trx.raw(
      `${SELECT_BAJA} WHERE w.status = 'por_entregar'
          OR (w.status = 'entregado' AND w.delivered_at >= now() - make_interval(days => ?))
          OR (w.status = 'cancelado' AND w.cancelled_at >= now() - make_interval(days => ?))
        ORDER BY w.left_on, w.folio`, [DIAS_DE_RECIENTES, DIAS_DE_RECIENTES]);
    const filas = rows as FilaBaja[];
    const adentro = new Set((await conEfectivo(trx)).map((c) => c.folio));
    const porEntregar: BajaHttp[] = [];
    for (const f of filas.filter((x) => x.status === 'por_entregar')) {
      porEntregar.push(this.aHttp(f, await this.enVivo(trx, f, false), usuario, adentro));
    }
    const recientes = filas.filter((x) => x.status !== 'por_entregar')
      .map((f) => this.aHttp(f, null, usuario, adentro))
      .sort((a, b) => String(b.entregadaEl ?? b.canceladaEl).localeCompare(String(a.entregadaEl ?? a.canceladaEl)));
    const cuentas: CuentaDeLaEmpresaHttp[] = await this.entrega.cuentasDeLaEmpresa(trx);
    return { hoy: todayMx(), ultimaSemanaConDato, porEntregar, recientes, cuentas, diasDeRecientes: DIAS_DE_RECIENTES };
  }

  /** La liquidación en vivo (vive en `caja-de-ahorro-baja.en-vivo.ts`). */
  private enVivo(trx: Knex.Transaction, f: FilaBaja, paraEscribir: boolean): Promise<EnVivo> {
    return liquidacionEnVivo(trx, this.abonos, f, paraEscribir);
  }

  private aHttp(f: FilaBaja, v: EnVivo | null, usuario: string | null, adentro: ReadonlySet<string>): BajaHttp {
    const fijada = f.status === 'entregado';
    const liq = fijada
      ? {
        ahorroMinor: String(f.savings_minor), pendienteMinor: String(f.loan_pending_minor), compensadoMinor: String(f.offset_minor),
        aEntregarMinor: String(f.payout_minor), faltaMinor: String(f.shortfall_minor),
      }
      : v?.liquidacion
        ? {
          ahorroMinor: centavos(v.liquidacion.ahorroMinor), pendienteMinor: centavos(v.liquidacion.pendienteMinor),
          compensadoMinor: centavos(v.liquidacion.compensadoMinor), aEntregarMinor: centavos(v.liquidacion.aEntregarMinor),
          faltaMinor: centavos(v.liquidacion.faltaMinor),
        }
        : null;
    const prestamo = fijada
      ? (f.loan_folio ? { folio: f.loan_folio, avalCodigo: String(f.guarantor_employee_code), avalNombre: String(f.guarantor_name) } : null)
      : (v?.prestamo ? { folio: v.prestamo.folio, avalCodigo: v.prestamo.avalCodigo, avalNombre: v.prestamo.avalNombre } : null);
    return {
      folio: f.folio, employeeCode: f.employee_code, nombre: f.employee_name, leftOn: f.left_on, motivoDeLaBaja: f.left_reason,
      estado: f.status, semanaDeLaBaja: ultimaSemanaComoSocio(f.left_on), prestamo, liquidacion: liq,
      bloqueo: f.status === 'por_entregar' ? (v?.bloqueo ?? null) : null,
      ahorroRegistradoHasta: v?.ahorroRegistradoHasta ?? null,
      abiertaPor: f.created_by_name, abiertaEl: iso(f.created_at),
      entregadaPor: f.delivered_by_name, entregadaEl: iso(f.delivered_at), medio: f.delivery_method,
      cuentaNombre: f.transfer_account_name, referencia: f.transfer_reference,
      efectivoEnLaCaja: f.status === 'por_entregar' && adentro.has(claveDeBaja(f.folio)),
      motivoDelEfectivo: f.cash_reason, testigo: f.cash_witness_name, confirmadaEnElBanco: f.bank_movement_date ?? null,
      canceladaPor: f.cancelled_by_name, canceladaEl: iso(f.cancelled_at), motivoDeCancelacion: f.cancel_reason,
      puedoEntregar: f.status === 'por_entregar' && !!usuario && f.created_by !== usuario,
    };
  }

  /** `banco` = la transferencia; `null` = se entregó en efectivo desde la caja. */
  private frase(
    folio: string, nombre: string, l: LiquidacionDeBaja, v: EnVivo, banco: { cuenta: string; referencia: string | null } | null, saldado: boolean,
  ): string {
    const partes: string[] = [`Liquidación ${folio} de ${nombre} entregada.`];
    if (l.aEntregarMinor > 0n && banco) partes.push(`Se le transfirieron ${pesos(l.aEntregarMinor)} desde ${banco.cuenta}, referencia ${banco.referencia}; el fondo le debe ese importe a la empresa y se descuenta del siguiente envío.`);
    else if (l.aEntregarMinor > 0n) partes.push(`Se le entregaron ${pesos(l.aEntregarMinor)} en efectivo desde la caja de la caja de ahorro, contados y firmados con testigo; el fondo le debe ese importe a la empresa y se descuenta del siguiente envío.`);
    else partes.push('No se le transfirió nada.');
    if (l.compensadoMinor > 0n && v.prestamo) {
      partes.push(`De su ahorro se cobraron ${pesos(l.compensadoMinor)} para su préstamo ${v.prestamo.folio}${saldado ? ', que quedó saldado' : ''}.`);
    }
    if (l.faltaMinor > 0n && v.prestamo) {
      partes.push(`Faltan ${pesos(l.faltaMinor)}: avisa a Nóminas que los descuente del finiquito; lo que no alcance se le descuenta al aval, ${v.prestamo.avalNombre} (${v.prestamo.avalCodigo}).`);
    }
    return partes.join(' ');
  }

  private async leerParaEscribir(trx: Knex.Transaction, folio: string): Promise<FilaBaja> {
    const { rows } = await trx.raw(`SELECT id FROM hr.savings_withdrawals WHERE folio = ? FOR UPDATE`, [folio]);
    if (!rows.length) throw new NotFoundException({ codigo: 'sin_baja', mensaje: `No hay una liquidación ${folio}.` });
    const { rows: f } = await trx.raw(`${SELECT_BAJA} WHERE w.folio = ?`, [folio]);
    return f[0] as FilaBaja;
  }
}
