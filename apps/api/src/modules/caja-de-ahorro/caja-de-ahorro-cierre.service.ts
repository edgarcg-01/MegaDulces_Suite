/**
 * `[CAH.1.5]` **El cierre del ciclo de la caja de ahorro** (Edgar, 2026-12-29).
 *
 *   1. **Tesorería lo abre** con el saldo del estado de cuenta del fondo al corte. La Suite calcula lo
 *      que el fondo tiene, el rendimiento, la parte de cada socio y lo que se le entrega (`calcularCierre`),
 *      y lo fija en el documento.
 *   2. **Finanzas lo autoriza** (otra persona). La Suite lo vuelve a calcular: si algo cambió desde que se
 *      abrió (una semana, un préstamo, un envío), no autoriza; se cancela y se abre otro. Al autorizar se
 *      asienta el reparto y se fija lo de cada socio.
 *   3. **Tesorería registra el regreso del fondo**: UNA transferencia a la cuenta de la empresa por
 *      exactamente lo que hace falta (lo que se entrega + lo que el fondo le debe − lo que ella retuvo).
 *      Con ella el fondo salda su deuda con la empresa.
 *   4. **Tesorería entrega a cada socio**: transferencia a su cuenta de nómina; lo que debe de préstamo se
 *      cobra de su ahorro y su parte, y si lo cubre, el préstamo queda saldado por el cierre. Con el último,
 *      el cierre queda entregado.
 *
 * Cada paso escribe el documento y su asiento en UNA transacción (ley 6), y la base guarda las reglas
 * (`cah19`): lo autorizado no se edita, quien abre no autoriza.
 *
 * `[CAH.1.7]` A quien no cobra por banco, lo suyo se le entrega en efectivo desde la caja de la caja de
 * ahorro (la de los préstamos, aparte de Caja General): un cheque de la cuenta de la empresa por
 * exactamente eso, contado por pieza, firmado por quien recibe y por un testigo de Servicios al Personal.
 * Mientras su efectivo está en la caja, lo suyo no se transfiere (`entregarDentro`).
 *
 * `[CAH.1.8]` Las transferencias se confirman en el banco desde Entregar préstamos, con la misma regla que el
 * préstamo (`caja-de-ahorro-liga.lecturas.ts`); aquí sólo se lee si ya se confirmó (`confirmadaEnElBanco`).
 *
 * ⛔ Lo que NO hace todavía (se declara en la pantalla): seguir el cobro de lo que falte al finiquito o al aval.
 */
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, REPO_NOMINA_VIGENTE, calcularCierre, inicioDelCiclo, motivoParaNoCerrar, normalizarReferencia, rendimientoDelCiclo,
  claveDeCierre, sabadoDeLaSemana, sumarSemanas, type CierreCalculado, type CuentasDelCorte, type SituacionDelCierre, type SocioAlCorte,
} from '@megadulces/hr';
import type {
  VistaDelCierreHttp, CierreHttp, CuentaDeLaEmpresaHttp, EstadoDelCierreHttp, RenglonDelCierreHttp, ResultadoDelCierreHttp,
} from '@megadulces/contracts';
import { cierreDeCajaDeAhorro, entregaDelCierreDeCajaDeAhorro, regresoDelFondoDeCajaAhorro, type Contexto } from '@megadulces/finance';
import { enTenantDelPrestamo, esUuid, iso, quienHace } from './caja-de-ahorro-prestamo.comun';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { conEfectivo, formarseEnLaCaja, type EfectivoRevisado, type MedioDeEntrega } from './caja-de-ahorro-prestamo-efectivo.lecturas';
import { porQueNoSeEntregaElRenglon } from './caja-de-ahorro-liquidaciones.lecturas';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const CENTAVOS = /^\d{1,15}$/;

interface Ciclo { id: string; anio: number; ultimaSemana: string }

/** Un socio al corte, con lo que la base necesita para fijar su renglón. */
interface SocioDelCorte extends SocioAlCorte {
  memberId: string;
  prestamo: { id: string; folio: string; avalCodigo: string; avalNombre: string } | null;
}

/** Todo lo que el cierre necesita saber hoy, sin el banco. */
interface Corte {
  ciclo: Ciclo;
  socios: SocioDelCorte[];
  retenido: bigint;
  deuda: bigint;
  explicado: bigint;
  situacion: SituacionDelCierre;
}

interface FilaCierre {
  id: string; folio: string; status: EstadoDelCierreHttp; cycle_id: string; anio: number;
  bank_balance_minor: string; bank_statement_on: string; bank_statement_ref: string;
  savings_minor: string; retained_minor: string; fund_debt_minor: string; not_distributable_minor: string;
  yield_minor: string; explained_minor: string; payout_minor: string; offset_minor: string; return_minor: string; members: number;
  created_by: string | null; created_at: Date | string; authorized_by: string | null; authorized_at: Date | string | null;
  return_reference: string | null; returned_at: Date | string | null; finished_at: Date | string | null;
  cancelled_at: Date | string | null; cancel_reason: string | null;
  return_account_name: string | null; created_by_name: string | null; authorized_by_name: string | null;
  returned_by_name: string | null; cancelled_by_name: string | null;
}

const SELECT_CIERRE = `
  SELECT c.id::text AS id, c.folio, c.status, c.cycle_id::text AS cycle_id, y.year AS anio,
         c.bank_balance_minor::text AS bank_balance_minor, c.bank_statement_on::text AS bank_statement_on, c.bank_statement_ref,
         c.savings_minor::text AS savings_minor, c.retained_minor::text AS retained_minor, c.fund_debt_minor::text AS fund_debt_minor,
         c.not_distributable_minor::text AS not_distributable_minor, c.yield_minor::text AS yield_minor,
         c.explained_minor::text AS explained_minor, c.payout_minor::text AS payout_minor, c.offset_minor::text AS offset_minor,
         c.return_minor::text AS return_minor, c.members,
         c.created_by::text AS created_by, c.created_at, c.authorized_by::text AS authorized_by, c.authorized_at,
         c.return_reference, c.returned_at, c.finished_at, c.cancelled_at, c.cancel_reason,
         coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS return_account_name,
         coalesce(nullif(btrim(uc.nombre), ''), uc.username) AS created_by_name,
         coalesce(nullif(btrim(ua.nombre), ''), ua.username) AS authorized_by_name,
         coalesce(nullif(btrim(ur.nombre), ''), ur.username) AS returned_by_name,
         coalesce(nullif(btrim(ux.nombre), ''), ux.username) AS cancelled_by_name
    FROM hr.savings_closings c
    JOIN hr.savings_cycles y ON y.id = c.cycle_id
    LEFT JOIN finance.bank_accounts ba ON ba.id = c.return_account_id
    LEFT JOIN identity.users uc ON uc.id = c.created_by
    LEFT JOIN identity.users ua ON ua.id = c.authorized_by
    LEFT JOIN identity.users ur ON ur.id = c.returned_by
    LEFT JOIN identity.users ux ON ux.id = c.cancelled_by`;

const centavos = (x: bigint) => x.toString();
const pesos = (c: bigint): string => {
  const n = c < 0n ? -c : c;
  return `${c < 0n ? '-' : ''}$${(n / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(n % 100n).toString().padStart(2, '0')}`;
};
const dias = (f: string, n: number) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

@Injectable()
export class CajaDeAhorroCierreService {
  private readonly logger = new Logger(CajaDeAhorroCierreService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
    private readonly abonos: CajaDeAhorroPrestamoAbonosService,
    private readonly entrega: CajaDeAhorroPrestamoEntregarService,
  ) {}

  /** Lo que espera del cierre: el ciclo, lo que frena, lo que se sabe y el cierre vivo. NO escribe. */
  async ver(usuario: { id?: string }, tenantId?: string): Promise<VistaDelCierreHttp> {
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, (trx) => this.leerVista(trx, usuario.id ?? null));
  }

  async abrir(
    body: { saldoDelBancoMinor?: unknown; fecha?: unknown; referencia?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDelCierreHttp> {
    const quien = quienHace(usuario);
    const saldo = typeof body?.saldoDelBancoMinor === 'string' && CENTAVOS.test(body.saldoDelBancoMinor) ? BigInt(body.saldoDelBancoMinor) : null;
    if (saldo === null) throw new BadRequestException({ codigo: 'sin_saldo', mensaje: 'Escribe el saldo del estado de cuenta del fondo al corte, en pesos y centavos.' });
    const fecha = typeof body?.fecha === 'string' && FECHA.test(body.fecha) ? body.fecha : null;
    if (!fecha) throw new BadRequestException({ codigo: 'sin_fecha', mensaje: 'Escribe la fecha del estado de cuenta del fondo.' });
    const referencia = normalizarReferencia(body?.referencia);
    if (!referencia) throw new BadRequestException({ codigo: 'sin_referencia', mensaje: 'Escribe de qué estado de cuenta sale el saldo (banco, cuenta y periodo).' });
    const hoy = todayMx();
    if (fecha > hoy) throw new BadRequestException({ codigo: 'fecha_futura', mensaje: 'La fecha del estado de cuenta no puede ser después de hoy.' });

    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_closings:folio'), hashtext(current_tenant_id()::text))`);
      const ciclo = await this.cicloPorCerrar(trx);
      if (!ciclo) throw new UnprocessableEntityException({ codigo: 'sin_ciclo', mensaje: 'No hay un ciclo registrado que cerrar. Se registra en Reglas.' });
      const vivo = await this.cierreVivo(trx, ciclo.id);
      if (vivo) throw new ConflictException({ codigo: 'ya_abierto', mensaje: `El ciclo ${ciclo.anio} ya tiene el cierre ${vivo.folio}.` });
      if (fecha < ciclo.ultimaSemana) {
        throw new BadRequestException({ codigo: 'fecha_antes_del_corte', mensaje: `El estado de cuenta tiene que ser de después de la última semana del ciclo (${ciclo.ultimaSemana}).` });
      }
      const corte = await this.leerCorte(trx, ciclo, false);
      const calc = calcularCierre(this.cuentas(corte, saldo), corte.socios);
      const bloqueo = motivoParaNoCerrar(corte.situacion, calc);
      if (bloqueo) throw new UnprocessableEntityException({ codigo: bloqueo.motivo, mensaje: bloqueo.razon });

      const anio = hoy.slice(0, 4);
      const { rows } = await trx.raw(
        `SELECT coalesce(max(substring(folio FROM '^CCA-\\d{4}-(\\d+)$')::int), 0) + 1 AS n FROM hr.savings_closings WHERE folio LIKE ?`, [`CCA-${anio}-%`]);
      const folio = `CCA-${anio}-${String(rows[0].n).padStart(4, '0')}`;
      const r = calc.rendimiento;
      await trx.raw(
        `INSERT INTO hr.savings_closings (tenant_id, folio, cycle_id, bank_balance_minor, bank_statement_on, bank_statement_ref,
                savings_minor, retained_minor, fund_debt_minor, not_distributable_minor, yield_minor, explained_minor,
                payout_minor, offset_minor, return_minor, members, created_by, updated_by)
         VALUES (current_tenant_id(), ?, ?::uuid, ?, ?::date, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [folio, ciclo.id, centavos(saldo), fecha, referencia, centavos(r.ahorradoMinor), centavos(corte.retenido), centavos(corte.deuda),
          centavos(r.noRepartibleMinor), centavos(r.rendimientoMinor), centavos(r.explicadoMinor), centavos(calc.aEntregarMinor),
          centavos(calc.compensadoMinor), centavos(calc.regresoMinor), calc.entregas.length, quien, quien]);
      this.logger.log(`[CAH.1.5] cierre ${folio} abierto para el ciclo ${ciclo.anio}`);
      return {
        vista: await this.leerVista(trx, quien),
        hecho: `Cierre ${folio} abierto: el fondo rindió ${pesos(r.rendimientoMinor)} para ${calc.entregas.length} socios. Lo autoriza otra persona de Finanzas.`,
      };
    });
  }

  async autorizar(folio: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDelCierreHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status === 'autorizado' || f.status === 'regresado' || f.status === 'entregado') {
        return { vista: await this.leerVista(trx, quien), hecho: `El cierre ${folio} ya estaba autorizado.` };
      }
      if (f.status !== 'por_autorizar') throw new ConflictException({ codigo: 'no_esta_por_autorizar', mensaje: `El cierre ${folio} está cancelado.` });
      if (f.created_by === quien) {
        throw new UnprocessableEntityException({ codigo: 'misma_persona', mensaje: 'Tú abriste este cierre: lo autoriza otra persona de Finanzas.' });
      }
      const ciclo: Ciclo = { id: f.cycle_id, anio: Number(f.anio), ultimaSemana: await this.ultimaSemanaDe(trx, f.cycle_id) };
      const corte = await this.leerCorte(trx, ciclo, true);
      const calc = calcularCierre(this.cuentas(corte, BigInt(f.bank_balance_minor)), corte.socios);
      const bloqueo = motivoParaNoCerrar(corte.situacion, calc);
      if (bloqueo) throw new UnprocessableEntityException({ codigo: bloqueo.motivo, mensaje: bloqueo.razon });
      if (this.cambio(f, corte, calc)) {
        throw new ConflictException({
          codigo: 'cambio_desde_que_se_abrio',
          mensaje: `Desde que se abrió el cierre ${folio} cambió lo que el fondo tiene o debe (una semana, un préstamo o un envío). Cancélalo y abre otro con los números de hoy.`,
        });
      }

      const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
      let asiento: string | null = null;
      const partes = calc.entregas.filter((e) => e.parteMinor > 0n).map((e) => ({ empleado: e.empleado, nombre: e.nombre, parte: e.parteMinor }));
      if (partes.length) {
        const p = cierreDeCajaDeAhorro({ folio, partes }, ctx);
        for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
        const { rows } = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
        asiento = String(rows[0].id);
      }
      const porEmpleado = new Map(corte.socios.map((s) => [s.empleado, s]));
      for (const e of calc.entregas) {
        const s = porEmpleado.get(e.empleado) as SocioDelCorte;
        await trx.raw(
          `INSERT INTO hr.savings_closing_lines (tenant_id, closing_id, member_id, employee_code, employee_name, savings_minor, share_minor,
                  loan_id, loan_pending_minor, offset_minor, payout_minor, shortfall_minor, created_by, updated_by)
           VALUES (current_tenant_id(), ?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, ?, ?, ?, ?, ?, ?)`,
          [f.id, s.memberId, e.empleado, e.nombre, centavos(e.ahorroMinor), centavos(e.parteMinor), e.pendienteMinor > 0n ? s.prestamo?.id ?? null : null,
            centavos(e.pendienteMinor), centavos(e.compensadoMinor), centavos(e.aEntregarMinor), centavos(e.faltaMinor), quien, quien]);
      }
      await trx.raw(
        `UPDATE hr.savings_closings SET status = 'autorizado', authorized_by = ?, authorized_at = now(), yield_entry_id = ?::uuid, updated_by = ?
          WHERE id = ?::uuid AND status = 'por_autorizar'`, [quien, asiento, quien, f.id]);
      this.logger.log(`[CAH.1.5] cierre ${folio} autorizado: reparto asentado`);
      return {
        vista: await this.leerVista(trx, quien),
        hecho: `Cierre ${folio} autorizado: se repartieron ${pesos(calc.rendimiento.rendimientoMinor)}. Ahora el fondo regresa ${pesos(calc.regresoMinor)} a la cuenta de la empresa.`,
      };
    });
  }

  async registrarRegreso(
    folio: string, body: { cuentaId?: unknown; referencia?: unknown; centavos?: unknown }, usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDelCierreHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status === 'regresado' || f.status === 'entregado') {
        return { vista: await this.leerVista(trx, quien), hecho: `El regreso del fondo del cierre ${folio} ya estaba registrado.` };
      }
      if (f.status !== 'autorizado') {
        throw new ConflictException({ codigo: 'no_esta_autorizado', mensaje: `El cierre ${folio} no está autorizado: el fondo regresa el dinero después de autorizar.` });
      }
      const esperado = BigInt(f.return_minor);
      const deuda = BigInt(f.fund_debt_minor);
      const dijo = typeof body?.centavos === 'string' && CENTAVOS.test(body.centavos) ? BigInt(body.centavos) : null;
      if (dijo === null || dijo !== esperado) {
        throw new UnprocessableEntityException({
          codigo: 'regreso_distinto',
          mensaje: `El fondo tiene que regresar exactamente ${pesos(esperado)}${dijo === null ? '' : `, no ${pesos(dijo)}`}: lo que se entrega más lo que debe a la empresa, menos lo que ella le retuvo.`,
        });
      }
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['cah:fondo:deuda']);
      const debeHoy = await this.saldo(trx, 'FONDO_CAJA_AHORRO_DEBE');
      if (debeHoy < deuda) {
        throw new ConflictException({
          codigo: 'deuda_cambio',
          mensaje: `El fondo le debía ${pesos(deuda)} a la empresa al autorizar y hoy le debe ${pesos(debeHoy)}: un envío descontó deuda después de autorizar. Avisa a Sistemas antes de seguir.`,
        });
      }
      let cuentaId: string | null = null;
      let cuentaNombre = '';
      let referencia: string | null = null;
      if (esperado > 0n) {
        cuentaId = typeof body?.cuentaId === 'string' && esUuid(body.cuentaId) ? body.cuentaId : null;
        const cuenta = (await this.entrega.cuentasDeLaEmpresa(trx)).find((c) => c.id === cuentaId);
        if (!cuenta) throw new BadRequestException({ codigo: 'sin_cuenta', mensaje: 'Escoge a qué cuenta de la empresa llegó la transferencia del fondo.' });
        cuentaNombre = cuenta.nombre;
        referencia = normalizarReferencia(body?.referencia);
        if (!referencia) throw new BadRequestException({ codigo: 'sin_referencia', mensaje: 'Escribe la referencia que dio el banco a la transferencia del fondo.' });
      }
      let asiento: string | null = null;
      if (esperado + deuda > 0n) {
        const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
        const p = regresoDelFondoDeCajaAhorro({ folio, cuentaBanco: cuentaNombre, centavos: esperado, deuda, referencia: referencia ?? '' }, ctx);
        for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
        const { rows } = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
        asiento = String(rows[0].id);
      }
      await trx.raw(
        `UPDATE hr.savings_closings
            SET status = 'regresado', return_account_id = ?::uuid, return_reference = ?, return_entry_id = ?::uuid,
                returned_by = ?, returned_at = now(), updated_by = ?
          WHERE id = ?::uuid AND status = 'autorizado'`, [cuentaId, referencia, asiento, quien, quien, f.id]);
      await this.terminarSiYa(trx, f.id, quien);
      this.logger.log(`[CAH.1.5] cierre ${folio}: regreso del fondo registrado`);
      return {
        vista: await this.leerVista(trx, quien),
        hecho: esperado > 0n
          ? `Regreso del fondo registrado: ${pesos(esperado)} en ${cuentaNombre}, referencia ${referencia}${deuda > 0n ? `; con eso el fondo saldó los ${pesos(deuda)} que le debía a la empresa` : ''}. Ya se puede entregar a cada socio.`
          : 'Regreso del fondo registrado sin transferencia: lo retenido cubre todo. Ya se puede entregar a cada socio.',
      };
    });
  }

  async entregar(
    folio: string, empleado: string, body: { cuentaId?: unknown; referencia?: unknown }, usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDelCierreHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      // Se forma en la fila de la caja: si su efectivo está adentro, lo suyo no se transfiere.
      await formarseEnLaCaja(trx);
      const hecho = await this.entregarDentro(trx, folio, empleado, { medio: 'transferencia', cuentaId: body?.cuentaId, referencia: body?.referencia }, quien);
      return { vista: await this.leerVista(trx, quien), hecho };
    });
  }

  /**
   * `[CAH.1.7]` **Entrega lo de un socio dentro de una transacción que ya está en la fila de la caja**, por
   * transferencia o en efectivo, y devuelve la frase de lo hecho. La usan `entregar` (transferencia) y la
   * caja de efectivo (efectivo): las reglas del renglón son las mismas por los dos medios.
   */
  async entregarDentro(trx: Knex.Transaction, folio: string, empleado: string, medio: MedioDeEntrega, quien: string): Promise<string> {
      const f = await this.leerParaEscribir(trx, folio);
      const { rows } = await trx.raw(
        `SELECT r.id::text AS id, r.status, r.employee_name, r.loan_id::text AS loan_id, r.offset_minor::text AS offset_minor,
                r.payout_minor::text AS payout_minor, r.shortfall_minor::text AS shortfall_minor, l.folio AS loan_folio,
                l.guarantor_employee_code, l.guarantor_name
           FROM hr.savings_closing_lines r LEFT JOIN hr.savings_loans l ON l.id = r.loan_id
          WHERE r.closing_id = ?::uuid AND r.employee_code = ? FOR UPDATE OF r`, [f.id, empleado]);
      const r = rows[0] as {
        id: string; status: string; employee_name: string; loan_id: string | null; offset_minor: string; payout_minor: string;
        shortfall_minor: string; loan_folio: string | null; guarantor_employee_code: string | null; guarantor_name: string | null;
      } | undefined;
      if (!r) throw new NotFoundException({ codigo: 'sin_socio', mensaje: `${empleado} no está en el cierre ${folio}.` });
      if (r.status === 'entregado') return `Lo de ${r.employee_name} ya estaba entregado.`;
      const compensado = BigInt(r.offset_minor);
      const entregado = BigInt(r.payout_minor);
      let pendiente = 0n;
      if (f.status === 'regresado' && r.loan_id && compensado > 0n) {
        const cobro = (await this.abonos.cobrosDe(trx, empleado)).find((x) => x.f.folio === r.loan_folio);
        pendiente = cobro ? cobro.c.estado.pendienteMinor : 0n;
      }
      const no = porQueNoSeEntregaElRenglon({
        estadoDelCierre: f.status, autorizadoPor: f.authorized_by, quien,
        prestamo: r.loan_id && compensado > 0n ? { folio: r.loan_folio ?? '', pendienteMinor: pendiente, compensadoMinor: compensado } : null,
      });
      if (no) {
        if (no.codigo === 'misma_persona') throw new UnprocessableEntityException(no);
        throw new ConflictException(no);
      }
      const enLaCaja = (await conEfectivo(trx)).some((c) => c.folio === claveDeCierre(folio, empleado));
      let cuentaId: string | null = null;
      let cuentaNombre = '';
      let referencia: string | null = null;
      let efectivo: EfectivoRevisado | null = null;
      if (entregado > 0n && medio.medio === 'efectivo') {
        efectivo = await medio.revisar(entregado, `de lo del cierre ${folio} a ${r.employee_name}`, 'lo suyo es de');
      } else if (entregado > 0n && medio.medio === 'transferencia') {
        if (enLaCaja) {
          throw new UnprocessableEntityException({
            codigo: 'tiene_efectivo_en_la_caja',
            mensaje: `El efectivo de ${r.employee_name} está en la caja: entrégalo en efectivo, o regrésalo al banco antes de transferir.`,
          });
        }
        cuentaId = typeof medio.cuentaId === 'string' && esUuid(medio.cuentaId) ? medio.cuentaId : null;
        const cuenta = (await this.entrega.cuentasDeLaEmpresa(trx)).find((c) => c.id === cuentaId);
        if (!cuenta) throw new BadRequestException({ codigo: 'sin_cuenta', mensaje: 'Escoge de qué cuenta de la empresa salió la transferencia.' });
        cuentaNombre = cuenta.nombre;
        referencia = normalizarReferencia(medio.referencia);
        if (!referencia) throw new BadRequestException({ codigo: 'sin_referencia', mensaje: 'Escribe la referencia que dio el banco al transferir.' });
      } else if (medio.medio === 'efectivo') {
        throw new UnprocessableEntityException({
          codigo: 'sin_dinero', mensaje: `A ${r.employee_name} no se le entrega dinero en el cierre ${folio}: regístralo desde el cierre, sin efectivo.`,
        });
      }
      let asiento: string | null = null;
      if (compensado + entregado > 0n) {
        const ctx: Contexto = { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
        const p = entregaDelCierreDeCajaDeAhorro({
          folio, empleado, nombre: r.employee_name, compensado, entregado,
          ...(efectivo ? { efectivo: efectivo.piezas } : entregado > 0n ? { cuentaBanco: cuentaNombre, referencia: referencia ?? '' } : {}),
        }, ctx);
        for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
        const { rows: e } = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
        asiento = String(e[0].id);
      }
      await trx.raw(
        `UPDATE hr.savings_closing_lines
            SET status = 'entregado', delivery_method = ?, transfer_account_id = ?::uuid, transfer_reference = ?,
                cash_reason = ?, cash_recipient_signature_png = ?, cash_witness_user_id = ?::uuid, cash_witness_signature_png = ?,
                cashbook_entry_id = ?::uuid, delivered_by = ?, delivered_at = now(), updated_by = ?
          WHERE id = ?::uuid AND status = 'por_entregar'`,
        [entregado > 0n ? medio.medio : 'sin_dinero', cuentaId, referencia,
          efectivo?.motivo ?? null, efectivo?.firmaDeQuienRecibe ?? null, efectivo?.testigoId ?? null, efectivo?.firmaDelTestigo ?? null,
          asiento, quien, quien, r.id]);
      let saldado = false;
      if (r.loan_id && compensado > 0n && BigInt(r.shortfall_minor) === 0n) {
        await trx.raw(
          `UPDATE hr.savings_loans
              SET status = 'saldado', settled_by = ?, settled_at = now(), settled_week = ?::date, settled_closing_line_id = ?::uuid, updated_by = ?
            WHERE id = ?::uuid AND status = 'entregado'`,
          [quien, sabadoDeLaSemana(todayMx()), r.id, quien, r.loan_id]);
        saldado = true;
      }
      const termino = await this.terminarSiYa(trx, f.id, quien);
      this.logger.log(`[CAH.1.5] cierre ${folio}: entregado a ${empleado} (${entregado > 0n ? medio.medio : 'sin dinero'})${termino ? ' — cierre terminado' : ''}`);
      const partes = [
        entregado > 0n && efectivo ? `A ${r.employee_name} se le entregaron ${pesos(entregado)} en efectivo desde la caja de la caja de ahorro, contados y firmados con testigo.`
          : entregado > 0n ? `A ${r.employee_name} se le transfirieron ${pesos(entregado)} desde ${cuentaNombre}, referencia ${referencia}.`
          : `A ${r.employee_name} no se le transfirió nada.`,
      ];
      if (compensado > 0n) partes.push(`Se cobraron ${pesos(compensado)} para su préstamo ${r.loan_folio}${saldado ? ', que quedó saldado' : ''}.`);
      const falta = BigInt(r.shortfall_minor);
      if (falta > 0n) partes.push(`Faltan ${pesos(falta)}: avisa a Nóminas que los descuente; lo que no alcance se le descuenta al aval, ${r.guarantor_name} (${r.guarantor_employee_code}).`);
      if (termino) partes.push(`Con esto el cierre ${folio} quedó entregado.`);
      return partes.join(' ');
  }

  async cancelar(folio: string, body: { motivo?: unknown }, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDelCierreHttp> {
    const quien = quienHace(usuario);
    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : '';
    if (!motivo) throw new BadRequestException({ codigo: 'sin_motivo', mensaje: 'Escribe por qué se cancela: queda en la historia del ciclo.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status === 'cancelado') return { vista: await this.leerVista(trx, quien), hecho: `El cierre ${folio} ya estaba cancelado.` };
      if (f.status !== 'por_autorizar') {
        throw new ConflictException({ codigo: 'ya_autorizado', mensaje: `El cierre ${folio} ya se autorizó y el reparto está asentado: ya no se cancela.` });
      }
      await trx.raw(
        `UPDATE hr.savings_closings SET status = 'cancelado', cancelled_by = ?, cancelled_at = now(), cancel_reason = ?, updated_by = ?
          WHERE id = ?::uuid AND status = 'por_autorizar'`, [quien, motivo, quien, f.id]);
      this.logger.log(`[CAH.1.5] cierre ${folio} cancelado`);
      return { vista: await this.leerVista(trx, quien), hecho: `Cierre ${folio} cancelado: no se asentó nada. Se puede abrir otro.` };
    });
  }

  // ── lecturas ──────────────────────────────────────────────────────────────────────────────

  private async leerVista(trx: Knex.Transaction, usuario: string | null): Promise<VistaDelCierreHttp> {
    const hoy = todayMx();
    const cuentas: CuentaDeLaEmpresaHttp[] = await this.entrega.cuentasDeLaEmpresa(trx);
    const ciclo = await this.cicloPorCerrar(trx);
    const vacio = { socios: 0, ahorradoMinor: '0', retenidoMinor: '0', deudaDelFondoMinor: '0', cobrableMinor: '0', noRepartibleMinor: '0', explicadoMinor: '0' };
    if (!ciclo) {
      return {
        hoy, ciclo: null, bloqueo: { motivo: 'sin_ciclo', razon: 'No hay un ciclo registrado que cerrar. Se registra en Reglas.' },
        antesDelBanco: vacio, cierre: null, cancelados: [], cuentas,
      };
    }
    const corte = await this.leerCorte(trx, ciclo, false);
    // Sin el banco no se reparte nada: sólo lo ahorrado y lo que no es repartible.
    const r = rendimientoDelCiclo(this.cuentas(corte, 0n), corte.socios);
    const cobrable = corte.socios.reduce((t, s) => t + (s.pendienteMinor < s.ahorroMinor ? s.pendienteMinor : s.ahorroMinor), 0n);
    const { rows } = await trx.raw(`${SELECT_CIERRE} WHERE c.cycle_id = ?::uuid ORDER BY c.created_at DESC`, [ciclo.id]);
    const filas = rows as FilaCierre[];
    const viva = filas.find((x) => x.status !== 'cancelado') ?? null;
    const noCobra = await this.noCobranPorBanco(trx);
    const cierre = viva ? await this.aHttp(trx, viva, corte, usuario, noCobra) : null;
    const cancelados: CierreHttp[] = [];
    for (const x of filas.filter((y) => y.status === 'cancelado')) cancelados.push(await this.aHttp(trx, x, null, usuario, noCobra));
    // Antes de abrir, lo que frena es la situación (sin el banco todavía no se sabe el rendimiento).
    const bloqueo = viva ? null : motivoParaNoCerrar(corte.situacion, null);
    return {
      hoy, ciclo: { anio: ciclo.anio, ultimaSemana: ciclo.ultimaSemana, pagoDeLaUltima: dias(ciclo.ultimaSemana, 6) },
      bloqueo,
      antesDelBanco: {
        socios: corte.socios.length, ahorradoMinor: centavos(r.ahorradoMinor), retenidoMinor: centavos(corte.retenido),
        deudaDelFondoMinor: centavos(corte.deuda), cobrableMinor: centavos(cobrable), noRepartibleMinor: centavos(r.noRepartibleMinor),
        explicadoMinor: centavos(corte.explicado),
      },
      cierre, cancelados, cuentas,
    };
  }

  /** El ciclo que toca cerrar: el más viejo que todavía no tiene un cierre entregado. */
  private async cicloPorCerrar(trx: Knex.Transaction): Promise<Ciclo | null> {
    const { rows } = await trx.raw(
      `SELECT y.id::text AS id, y.year AS anio, y.last_deduction_on::text AS ultima
         FROM hr.savings_cycles y
        WHERE y.tenant_id = current_tenant_id() AND y.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM hr.savings_closings c WHERE c.cycle_id = y.id AND c.status = 'entregado')
        ORDER BY y.last_deduction_on LIMIT 1`);
    const x = rows[0] as { id: string; anio: number; ultima: string } | undefined;
    return x ? { id: x.id, anio: Number(x.anio), ultimaSemana: x.ultima } : null;
  }

  private async ultimaSemanaDe(trx: Knex.Transaction, cicloId: string): Promise<string> {
    const { rows } = await trx.raw(`SELECT last_deduction_on::text AS u FROM hr.savings_cycles WHERE id = ?::uuid`, [cicloId]);
    return String(rows[0].u);
  }

  private async cierreVivo(trx: Knex.Transaction, cicloId: string): Promise<{ folio: string } | null> {
    const { rows } = await trx.raw(`SELECT folio FROM hr.savings_closings WHERE cycle_id = ?::uuid AND status <> 'cancelado' LIMIT 1`, [cicloId]);
    return (rows[0] as { folio: string } | undefined) ?? null;
  }

  /** Lo que el cierre necesita saber hoy: los socios y su préstamo, lo retenido, la deuda y lo que frena. */
  private async leerCorte(trx: Knex.Transaction, ciclo: Ciclo, paraEscribir: boolean): Promise<Corte> {
    const hoy = todayMx();
    if (paraEscribir) await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['cah:fondo:deuda']);
    const { rows: soc } = await trx.raw(
      `SELECT m.id::text AS member_id, m.employee_code,
              coalesce(nullif(regexp_replace(a.name, '^Caja de ahorro · ', ''), ''), m.employee_code) AS nombre,
              coalesce(b.balance_minor, 0)::text AS ahorro
         FROM hr.savings_members m
         LEFT JOIN cashbook.accounts a ON a.holder_kind = 'empleado' AND a.holder_ref = m.employee_code AND a.code LIKE 'AHORRO:%'
                                       AND a.tenant_id = current_setting('app.tenant_id', true)::uuid
         LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE m.deleted_at IS NULL AND m.left_on IS NULL
        ORDER BY m.employee_code`);
    const cobros = await this.abonos.cobrosEntregados(trx);
    const { rows: ids } = await trx.raw(`SELECT id::text AS id, folio FROM hr.savings_loans WHERE status = 'entregado'`);
    const idDe = new Map((ids as { id: string; folio: string }[]).map((x) => [x.folio, x.id]));
    const porPersona = new Map<string, typeof cobros>();
    for (const c of cobros) porPersona.set(c.f.employee_code, [...(porPersona.get(c.f.employee_code) ?? []), c]);
    const porAclarar: string[] = [];
    const socios: SocioDelCorte[] = [];
    for (const s of soc as { member_id: string; employee_code: string; nombre: string; ahorro: string }[]) {
      const suyos = porPersona.get(s.employee_code) ?? [];
      if (suyos.length > 1) porAclarar.push(...suyos.map((x) => x.f.folio));
      else if (suyos.length === 1 && suyos[0].c.semanasConConflicto > 0) porAclarar.push(suyos[0].f.folio);
      const uno = suyos.length === 1 ? suyos[0] : null;
      const ahorro = BigInt(s.ahorro);
      const pendiente = uno ? uno.c.estado.pendienteMinor : 0n;
      if (ahorro === 0n && pendiente === 0n) continue;
      socios.push({
        memberId: s.member_id, empleado: s.employee_code, nombre: s.nombre, ahorroMinor: ahorro, pendienteMinor: pendiente,
        prestamo: uno ? { id: String(idDe.get(uno.f.folio)), folio: uno.f.folio, avalCodigo: uno.f.guarantor_employee_code, avalNombre: uno.f.guarantor_name } : null,
      });
    }

    const { rows: cie } = await trx.raw(`SELECT last_deduction_on::text AS u FROM hr.savings_cycles WHERE deleted_at IS NULL AND tenant_id = current_tenant_id()`);
    const desde = inicioDelCiclo((cie as { u: string }[]).map((x) => ({ lastDeductionOn: x.u })), { lastDeductionOn: ciclo.ultimaSemana })
      ?? sumarSemanas(ciclo.ultimaSemana, -52);
    const { rows: sinReg } = await trx.raw(
      `WITH rec AS (
         SELECT DISTINCT d.employee_code, d.concept_code,
                to_char(d.period_from::date - ((extract(isodow FROM d.period_from)::int + 1) % 7), 'YYYY-MM-DD') AS sabado
           FROM contpaqi_ods.v_nomina_detalle_concepto d
          WHERE d.concept_code IN (?, ?) AND d.source_repo = ? AND d.amount IS NOT NULL AND d.amount <> 0
            AND d.period_from >= ?::date AND d.period_from < ?::date + 7
            AND EXISTS (SELECT 1 FROM hr.savings_members m WHERE m.employee_code = d.employee_code AND m.deleted_at IS NULL)
       )
       SELECT DISTINCT rec.sabado FROM rec
        WHERE NOT EXISTS (
          SELECT 1 FROM cashbook.entries e
           WHERE e.event_kind = 'caja_ahorro_semana' AND e.reverses_entry_id IS NULL
             AND e.event_ref = 'cah:' || rec.employee_code || ':' || rec.sabado || ':' || rec.concept_code
             AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id))
        ORDER BY 1`,
      [CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, REPO_NOMINA_VIGENTE, desde, ciclo.ultimaSemana]);
    const { rows: bajas } = await trx.raw(`SELECT folio FROM hr.savings_withdrawals WHERE status = 'por_entregar' ORDER BY folio`);
    const { rows: prest } = await trx.raw(`SELECT folio FROM hr.savings_loans WHERE status IN ('por_autorizar', 'autorizado') ORDER BY folio`);
    const { rows: exp } = await trx.raw(
      `SELECT coalesce(sum(interest_minor + fee_minor), 0)::text AS n FROM hr.savings_loans
        WHERE cycle_id = ?::uuid AND status IN ('entregado', 'saldado')`, [ciclo.id]);

    return {
      ciclo, socios,
      retenido: await this.retenidoNoEnviado(trx),
      deuda: await this.saldo(trx, 'FONDO_CAJA_AHORRO_DEBE'),
      explicado: BigInt(String(exp[0]?.n ?? '0')),
      situacion: {
        hoy, ultimaSemanaDelCiclo: ciclo.ultimaSemana,
        semanasSinRegistrar: (sinReg as { sabado: string }[]).map((x) => x.sabado),
        bajasPorEntregar: (bajas as { folio: string }[]).map((x) => x.folio),
        prestamosPorEntregar: (prest as { folio: string }[]).map((x) => x.folio),
        prestamosPorAclarar: porAclarar,
      },
    };
  }

  private cuentas(corte: Corte, saldoDelBanco: bigint): CuentasDelCorte {
    return {
      saldoDelBancoMinor: saldoDelBanco, retenidoNoEnviadoMinor: corte.retenido < 0n ? 0n : corte.retenido,
      fondoDebeALaEmpresaMinor: corte.deuda, explicadoPorPrestamosMinor: corte.explicado,
    };
  }

  /** ¿Lo de hoy ya no es lo que se fijó al abrir? */
  private cambio(f: FilaCierre, corte: Corte, calc: CierreCalculado): boolean {
    const r = calc.rendimiento;
    const hoy = [r.ahorradoMinor, corte.retenido, corte.deuda, r.noRepartibleMinor, r.rendimientoMinor, r.explicadoMinor,
      calc.aEntregarMinor, calc.compensadoMinor, calc.regresoMinor, BigInt(calc.entregas.length)];
    const fijado = [f.savings_minor, f.retained_minor, f.fund_debt_minor, f.not_distributable_minor, f.yield_minor, f.explained_minor,
      f.payout_minor, f.offset_minor, f.return_minor, String(f.members)].map((x) => BigInt(x));
    return hoy.some((x, i) => x !== fijado[i]);
  }

  /**
   * Lo que la empresa retuvo de la nómina y no ha mandado al fondo, como lo cuenta el libro
   * (`cuadrarLibro`): el fondo sin lo que movieron las bajas y el cierre, menos lo que el fondo regresó.
   */
  private async retenidoNoEnviado(trx: Knex.Transaction): Promise<bigint> {
    const { rows: [x] } = await trx.raw(
      `SELECT coalesce((SELECT sum(b.balance_minor) FROM cashbook.accounts a JOIN cashbook.account_balances b ON b.account_id = a.id
                         WHERE a.code = 'FONDO_CAJA_AHORRO' AND a.tenant_id = current_setting('app.tenant_id', true)::uuid), 0)::text AS fondo,
              coalesce((SELECT sum(l.amount_minor) FROM cashbook.entry_lines l
                          JOIN cashbook.accounts a ON a.id = l.account_id AND a.code = 'FONDO_CAJA_AHORRO'
                          JOIN cashbook.entries e ON e.id = l.entry_id
                          LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
                         WHERE a.tenant_id = current_setting('app.tenant_id', true)::uuid
                           AND coalesce(o.event_kind, e.event_kind) IN ('retiro_caja_ahorro', 'cierre_caja_ahorro', 'entrega_cierre_ahorro')), 0)::text AS actos`);
    const regreso = await this.saldo(trx, 'FONDO_CAJA_AHORRO_REGRESO');
    return -(BigInt(x.fondo) - BigInt(x.actos)) - regreso;
  }

  private async saldo(trx: Knex.Transaction, codigo: string): Promise<bigint> {
    const { rows } = await trx.raw(
      `SELECT coalesce(sum(b.balance_minor), 0)::text AS saldo
         FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE a.code = ? AND a.tenant_id = current_setting('app.tenant_id', true)::uuid`, [codigo]);
    return BigInt(String(rows[0]?.saldo ?? '0'));
  }

  /** Quién está hoy en la lista de cheques de nómina (no cobra por banco). Sin la tabla, nadie. */
  private async noCobranPorBanco(trx: Knex.Transaction): Promise<Set<string>> {
    const { rows: [t] } = await trx.raw(`SELECT to_regclass('hr.payroll_cheque_payees') IS NOT NULL AS hay`);
    if (!t?.hay) return new Set();
    const { rows } = await trx.raw(
      `SELECT DISTINCT employee_code FROM hr.payroll_cheque_payees
        WHERE valid_from <= ?::date AND (valid_to IS NULL OR valid_to >= ?::date)`, [todayMx(), todayMx()]);
    return new Set((rows as { employee_code: string }[]).map((x) => x.employee_code));
  }

  private async aHttp(trx: Knex.Transaction, f: FilaCierre, corte: Corte | null, usuario: string | null, noCobra: Set<string>): Promise<CierreHttp> {
    let renglones: RenglonDelCierreHttp[] = [];
    let cambio = false;
    if (f.status === 'por_autorizar' && corte) {
      // Vista previa: lo de hoy con el banco capturado. Si ya no es lo fijado, se dice; si hoy ya ni
      // se puede repartir (rendimiento negativo), no hay vista previa y también cambió.
      let calc: CierreCalculado | null = null;
      try { calc = calcularCierre(this.cuentas(corte, BigInt(f.bank_balance_minor)), corte.socios); } catch { calc = null; }
      cambio = calc ? this.cambio(f, corte, calc) : true;
      const por = new Map(corte.socios.map((s) => [s.empleado, s]));
      renglones = (calc?.entregas ?? []).map((e) => {
        const s = por.get(e.empleado);
        return {
          employeeCode: e.empleado, nombre: e.nombre, ahorroMinor: centavos(e.ahorroMinor), parteMinor: centavos(e.parteMinor),
          pendienteMinor: centavos(e.pendienteMinor),
          prestamo: e.pendienteMinor > 0n && s?.prestamo ? { folio: s.prestamo.folio, avalCodigo: s.prestamo.avalCodigo, avalNombre: s.prestamo.avalNombre } : null,
          compensadoMinor: centavos(e.compensadoMinor), aEntregarMinor: centavos(e.aEntregarMinor), faltaMinor: centavos(e.faltaMinor),
          estado: null, noCobraPorBanco: noCobra.has(e.empleado), medio: null, cuentaNombre: null, referencia: null, entregadoPor: null, entregadoEl: null,
          efectivoEnLaCaja: false, motivoDelEfectivo: null, testigo: null, confirmadaEnElBanco: null,
        };
      });
    } else if (f.status !== 'por_autorizar' && f.status !== 'cancelado') {
      const { rows } = await trx.raw(
        `SELECT r.employee_code, r.employee_name, r.status, r.savings_minor::text AS savings_minor, r.share_minor::text AS share_minor,
                r.loan_pending_minor::text AS loan_pending_minor, r.offset_minor::text AS offset_minor, r.payout_minor::text AS payout_minor,
                r.shortfall_minor::text AS shortfall_minor, r.delivery_method, r.transfer_reference, r.delivered_at, r.cash_reason,
                coalesce(nullif(btrim(uw.nombre), ''), uw.username) AS cash_witness_name,
                (SELECT to_char(bm.movement_date, 'YYYY-MM-DD') FROM finance.bank_movements bm WHERE bm.id = r.bank_movement_id) AS bank_movement_date,
                l.folio AS loan_folio, l.guarantor_employee_code, l.guarantor_name,
                coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS cuenta,
                coalesce(nullif(btrim(ud.nombre), ''), ud.username) AS delivered_by_name
           FROM hr.savings_closing_lines r
           LEFT JOIN hr.savings_loans l ON l.id = r.loan_id
           LEFT JOIN finance.bank_accounts ba ON ba.id = r.transfer_account_id
           LEFT JOIN identity.users ud ON ud.id = r.delivered_by
           LEFT JOIN identity.users uw ON uw.id = r.cash_witness_user_id
          WHERE r.closing_id = ?::uuid
          ORDER BY r.status = 'entregado', r.employee_name`, [f.id]);
      const adentro = new Set((await conEfectivo(trx)).map((c) => c.folio));
      renglones = (rows as Record<string, string | null>[]).map((x) => ({
        employeeCode: String(x['employee_code']), nombre: String(x['employee_name']),
        ahorroMinor: String(x['savings_minor']), parteMinor: String(x['share_minor']), pendienteMinor: String(x['loan_pending_minor']),
        prestamo: x['loan_folio'] ? { folio: String(x['loan_folio']), avalCodigo: String(x['guarantor_employee_code']), avalNombre: String(x['guarantor_name']) } : null,
        compensadoMinor: String(x['offset_minor']), aEntregarMinor: String(x['payout_minor']), faltaMinor: String(x['shortfall_minor']),
        estado: x['status'] as 'por_entregar' | 'entregado', noCobraPorBanco: noCobra.has(String(x['employee_code'])),
        medio: (x['delivery_method'] as 'transferencia' | 'efectivo' | 'sin_dinero' | null) ?? null, cuentaNombre: x['cuenta'] ?? null,
        referencia: x['transfer_reference'] ?? null, entregadoPor: x['delivered_by_name'] ?? null,
        entregadoEl: iso(x['delivered_at'] as unknown as Date | string | null),
        efectivoEnLaCaja: x['status'] === 'por_entregar' && adentro.has(claveDeCierre(f.folio, String(x['employee_code']))),
        motivoDelEfectivo: x['cash_reason'] ?? null, testigo: x['cash_witness_name'] ?? null,
        confirmadaEnElBanco: x['bank_movement_date'] ?? null,
      }));
    }
    // Lo fijado: rendimiento = tiene − ahorrado, y tiene = banco + retenido − deuda + cobrable.
    const tiene = BigInt(f.yield_minor) + BigInt(f.savings_minor);
    return {
      folio: f.folio, estado: f.status, anio: Number(f.anio),
      fechaDelEstadoDeCuenta: f.bank_statement_on, referenciaDelEstadoDeCuenta: f.bank_statement_ref,
      rendimiento: {
        saldoDelBancoMinor: f.bank_balance_minor, retenidoMinor: f.retained_minor, deudaDelFondoMinor: f.fund_debt_minor,
        cobrableMinor: centavos(tiene - BigInt(f.bank_balance_minor) - BigInt(f.retained_minor) + BigInt(f.fund_debt_minor)),
        tieneMinor: centavos(tiene), ahorradoMinor: f.savings_minor, noRepartibleMinor: f.not_distributable_minor,
        rendimientoMinor: f.yield_minor, explicadoMinor: f.explained_minor,
        diferenciaMinor: centavos(BigInt(f.yield_minor) + BigInt(f.not_distributable_minor) - BigInt(f.explained_minor)),
      },
      socios: Number(f.members), aEntregarMinor: f.payout_minor, compensadoMinor: f.offset_minor, regresoMinor: f.return_minor,
      cambioDesdeQueSeAbrio: cambio, renglones, porEntregar: renglones.filter((x) => x.estado === 'por_entregar').length,
      abiertoPor: f.created_by_name, abiertoEl: iso(f.created_at), autorizadoPor: f.authorized_by_name, autorizadoEl: iso(f.authorized_at),
      regresoCuentaNombre: f.return_account_name, regresoReferencia: f.return_reference, regresoPor: f.returned_by_name, regresoEl: iso(f.returned_at),
      terminadoEl: iso(f.finished_at), canceladoPor: f.cancelled_by_name, canceladoEl: iso(f.cancelled_at), motivoDeCancelacion: f.cancel_reason,
      puedoAutorizar: f.status === 'por_autorizar' && !!usuario && f.created_by !== usuario,
      puedoEntregar: f.status === 'regresado' && !!usuario && f.authorized_by !== usuario,
    };
  }

  /** Con el regreso registrado y nadie por entregar, el cierre queda entregado. */
  private async terminarSiYa(trx: Knex.Transaction, id: string, quien: string): Promise<boolean> {
    const { rows } = await trx.raw(
      `UPDATE hr.savings_closings SET status = 'entregado', finished_at = now(), updated_by = ?
        WHERE id = ?::uuid AND status = 'regresado'
          AND NOT EXISTS (SELECT 1 FROM hr.savings_closing_lines r WHERE r.closing_id = ?::uuid AND r.status <> 'entregado')
        RETURNING id`, [quien, id, id]);
    return rows.length > 0;
  }

  private async leerParaEscribir(trx: Knex.Transaction, folio: string): Promise<FilaCierre> {
    const { rows } = await trx.raw(`SELECT id FROM hr.savings_closings WHERE folio = ? FOR UPDATE`, [folio]);
    if (!rows.length) throw new NotFoundException({ codigo: 'sin_cierre', mensaje: `No hay un cierre ${folio}.` });
    const { rows: f } = await trx.raw(`${SELECT_CIERRE} WHERE c.folio = ?`, [folio]);
    return f[0] as FilaCierre;
  }
}
