/**
 * `[CAH.1.6]` C2 — **El estado de cuenta del ahorrador** (Edgar, 2026-12-29).
 *
 * Lo mismo para tres lectores: Servicios al Personal lo ve e imprime desde Socios (HR_CAJA_AHORRO_VER),
 * genera y revoca la liga (HR_CAJA_AHORRO_PADRON), y el socio lo abre en su teléfono con esa liga, sin
 * cuenta en la Suite (no hay forma de saber qué usuario es qué empleado).
 *
 * La liga es el mismo régimen que «Mi semana»: el token lleva el tenant y 144 bits al azar, y sólo se guarda
 * su huella. Una viva por persona; generar otra revoca la anterior («reemplazada»); vence a los 30 días.
 *
 * ⛔ Lo que la liga NO enseña: nombres de usuarios de la Suite (quién autorizó, quién entregó), cuentas de
 * banco ni datos de otro socio, salvo el nombre de quien le pidió ser su aval (eso lo compromete a él).
 */
import { BadRequestException, ForbiddenException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  crearToken, huellaToken, porQueNoSirveLaLiga, tenantDelToken, venceLaLiga,
} from '@megadulces/hr';
import type { EstadoDeCuentaHttp, EstadoDeCuentaRhHttp, LigaDelEstadoDeCuentaHttp } from '@megadulces/contracts';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { enTenantDelPrestamo, SELECT_PRESTAMO, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import { ultimoDatoDelRecibo } from './caja-de-ahorro.recibo';
import { comoAval, movimientosDelEstadoDeCuenta, prestamoEnCobro, prestamoSinCobro } from './caja-de-ahorro-estado-de-cuenta.armar';

/** La página pública del socio (`apps/view`, en `RUTAS_PUBLICAS`). */
const RUTA_PUBLICA = 'mi-caja-de-ahorro';
const NO_SIRVE = 'Esta liga ya no sirve. Pide otra a Servicios al Personal.';
const VENCIDA = 'Esta liga ya venció. Pide otra a Servicios al Personal.';
/** Un préstamo saldado se sigue viendo un año: después ya no le dice nada al socio. */
const DIAS_QUE_SE_VE_UN_SALDADO = 365;

interface FilaLiga {
  id: string; employee_code: string; expires_at: Date | string; revoked_at: Date | string | null;
  created_at: Date | string; opened_count: number; last_opened_at: Date | string | null;
}

@Injectable()
export class CajaDeAhorroEstadoDeCuentaService {
  private readonly logger = new Logger(CajaDeAhorroEstadoDeCuentaService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
    private readonly ahorro: CajaDeAhorroService,
    private readonly abonos: CajaDeAhorroPrestamoAbonosService,
  ) {}

  /** Lo que ve Servicios al Personal: el estado de cuenta y su liga viva. NO escribe. */
  async ver(empleado: string, tenantId?: string): Promise<EstadoDeCuentaRhHttp> {
    const code = this.codigo(empleado);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const e = await this.armar(trx, code);
      const l = await this.ligaViva(trx, code);
      return {
        ...e,
        liga: l && !porQueNoSirveLaLiga({ venceEl: new Date(l.expires_at), revocadaEl: null }, new Date())
          ? {
            venceEl: new Date(l.expires_at).toISOString(), creadaEl: new Date(l.created_at).toISOString(),
            vecesAbierta: Number(l.opened_count), ultimaVez: l.last_opened_at ? new Date(l.last_opened_at).toISOString() : null,
          }
          : null,
      };
    });
  }

  /**
   * Genera la liga del socio y revoca la que tuviera viva («reemplazada»). Devuelve el token UNA vez.
   * Sólo a quien se inscribió: a quien no es socio no hay nada que enseñarle.
   */
  async generarLiga(empleado: string, usuario: { id?: string }, origin?: string, tenantId?: string): Promise<LigaDelEstadoDeCuentaHttp> {
    const code = this.codigo(empleado);
    const quien = this.quien(usuario);
    // Como «Mi semana»: el origen público fijo manda; si no hay, el de quien la pide.
    const base = (process.env['APP_PUBLIC_URL'] || origin || '').replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) throw new BadRequestException({ codigo: 'sin_origen', mensaje: 'No se pudo armar la liga: falta el origen público (APP_PUBLIC_URL).' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const tenant = this.tenantCtx.requireTenantId();
      // Toma la fila del socio: dos «Generar» al mismo tiempo se forman, no chocan en el índice.
      const { rows: [socio] } = await trx.raw(
        `SELECT id FROM hr.savings_members WHERE employee_code = ? AND deleted_at IS NULL
          ORDER BY joined_on DESC LIMIT 1 FOR UPDATE`, [code]);
      if (!socio) {
        throw new UnprocessableEntityException({ codigo: 'no_es_socio', mensaje: `${code} no está inscrito en el fondo: no tiene estado de cuenta que ver.` });
      }
      await trx('hr.savings_statement_links')
        .where({ employee_code: code }).whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoked_by: quien, revoke_reason: 'reemplazada', updated_at: trx.fn.now(), updated_by: quien });
      const token = crearToken(tenant);
      const vence = venceLaLiga(new Date());
      await trx('hr.savings_statement_links').insert({
        tenant_id: tenant, member_id: socio.id, employee_code: code, token_sha256: huellaToken(token),
        expires_at: vence, created_by: quien, updated_by: quien,
      });
      this.logger.log(`[CAH.1.6] liga del estado de cuenta de #${code}, vence ${vence.toISOString()}`);
      return { token, url: `${base}/${RUTA_PUBLICA}/${token}`, venceEl: vence.toISOString() };
    });
  }

  /** Revoca la liga viva del socio, con motivo. Sin liga viva no hay nada que revocar. */
  async revocarLiga(empleado: string, motivo: unknown, usuario: { id?: string }, tenantId?: string): Promise<{ hecho: true }> {
    const code = this.codigo(empleado);
    const quien = this.quien(usuario);
    const m = String(motivo ?? '').trim();
    if (m.length < 4) throw new UnprocessableEntityException({ codigo: 'motivo_vacio', mensaje: 'Di por qué se revoca la liga.' });
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const n = await trx('hr.savings_statement_links')
        .where({ employee_code: code }).whereNull('revoked_at')
        .update({ revoked_at: trx.fn.now(), revoked_by: quien, revoke_reason: m.slice(0, 300), updated_at: trx.fn.now(), updated_by: quien });
      if (!n) throw new UnprocessableEntityException({ codigo: 'sin_liga', mensaje: `${code} no tiene una liga viva que revocar.` });
      this.logger.log(`[CAH.1.6] liga del estado de cuenta de #${code} revocada`);
      return { hecho: true as const };
    });
  }

  /**
   * La página pública: el token dice el tenant y autoriza por su huella. Abrirla sólo cuenta la vez.
   * ⛔ Toda liga que no sirve contesta 403 con una frase, sin decir si el token existió.
   */
  async publico(token: string): Promise<EstadoDeCuentaHttp> {
    const tenant = tenantDelToken(token);
    if (!tenant) throw new ForbiddenException(NO_SIRVE);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenant, async (trx) => {
      const { rows: [l] } = await trx.raw(
        `SELECT id, employee_code, expires_at, revoked_at FROM hr.savings_statement_links
          WHERE token_sha256 = ? FOR UPDATE`, [huellaToken(token)]);
      if (!l) throw new ForbiddenException(NO_SIRVE);
      const por = porQueNoSirveLaLiga({ venceEl: new Date(l.expires_at), revocadaEl: l.revoked_at ? new Date(l.revoked_at) : null }, new Date());
      if (por) throw new ForbiddenException(por === 'vencida' ? VENCIDA : NO_SIRVE);
      await trx('hr.savings_statement_links').where({ id: l.id })
        .update({ opened_count: trx.raw('opened_count + 1'), last_opened_at: trx.fn.now(), updated_at: trx.fn.now() });
      return this.armar(trx, String(l.employee_code));
    });
  }

  /** Arma el estado de cuenta de una persona dentro de la transacción. */
  private async armar(trx: Knex.Transaction, code: string): Promise<EstadoDeCuentaHttp> {
    const hoy = todayMx();
    const [libro, socio, recibo, enCobro, comoAvalDe] = await Promise.all([
      this.ahorro.libroDelAhorradorEn(trx, code),
      this.ahorro.socioEn(trx, code, hoy),
      ultimoDatoDelRecibo(trx),
      this.abonos.cobrosDe(trx, code),
      this.abonos.cobrosComoAval(trx, code),
    ]);
    const { rows: otros } = await trx.raw(
      `${SELECT_PRESTAMO}
        WHERE l.employee_code = ?
          AND (l.status IN ('por_autorizar', 'autorizado')
               OR (l.status = 'saldado' AND l.settled_at >= now() - make_interval(days => ?)))
        ORDER BY l.requested_at DESC`, [code, DIAS_QUE_SE_VE_UN_SALDADO]);
    const nombre = libro.tieneCuentas ? libro.nombre : (await this.ahorro.nombreEn(trx, code)) ?? code;
    const { movimientos, registradoHasta } = movimientosDelEstadoDeCuenta(libro);
    return {
      hoy, employeeCode: code, nombre,
      socio: socio ? { numero: socio.numero, desde: socio.desde, bajaEl: socio.bajaEl, cuotaMinor: socio.cuotaMinor } : null,
      ahorradoMinor: libro.ahorradoMinor,
      registradoHasta, reciboHasta: recibo.ultimaSemanaConDato,
      movimientos,
      prestamos: [...enCobro.map(prestamoEnCobro), ...(otros as FilaPrestamo[]).map(prestamoSinCobro)],
      avalDe: comoAvalDe.map(comoAval),
    };
  }

  private async ligaViva(trx: Knex.Transaction, code: string): Promise<FilaLiga | null> {
    const { rows } = await trx.raw(
      `SELECT id, employee_code, expires_at, revoked_at, created_at, opened_count, last_opened_at
         FROM hr.savings_statement_links WHERE employee_code = ? AND revoked_at IS NULL LIMIT 1`, [code]);
    return (rows[0] as FilaLiga | undefined) ?? null;
  }

  private codigo(empleado: string): string {
    const code = String(empleado ?? '').trim();
    if (!code) throw new UnprocessableEntityException({ codigo: 'empleado_vacio', mensaje: 'Falta el número de empleado.' });
    return code;
  }

  private quien(usuario: { id?: string }): string {
    if (!usuario?.id) throw new ForbiddenException('Sin usuario no se genera ni se revoca una liga.');
    return usuario.id;
  }
}
