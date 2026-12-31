/**
 * `[CAH.1.4p]` C2 — **Pedir un préstamo de caja de ahorro.** El acto vive en su propio archivo (ley 10):
 * el servicio de la caja de ahorro ya lleva la semana, el padrón, el libro, el envío y las reglas.
 *
 * Pedir deja el préstamo «por autorizar»: no entrega dinero ni lo compromete. El cálculo (interés,
 * total, calendario) lo hace el dominio (`revisarSolicitud`), y la base lo vuelve a frenar con sus
 * candados (`cah17`): tasa vigente, tope, cierre del ciclo, aval distinto y firmado, nace por autorizar.
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · **Quién es socio** lo dice el padrón hoy; **quién trabaja aquí**, la nómina (`status` A/R).
 *  · **La firma del aval** se valida por sus bytes (`validarAdjunto`, el mismo de toda la Suite) y
 *    tiene que ser PNG: es lo que guarda Caja General. Se firma al pedir; la hora la pone el servidor.
 *  · **Uno a la vez por persona** (V7 sin decidir, ver `PRESTAMOS_A_LA_VEZ`): se cuenta con un candado
 *    por persona, para que dos pedidos simultáneos de la misma persona no pasen los dos.
 *  · **El folio** es `PCA-<año>-<número>`, consecutivo por tenant y año, con un candado: la base
 *    garantiza que no se repita (`ux_savings_loans_folio`), y el candado que no se pierda un número.
 *  · **Repetir no duplica**: la pantalla manda un `clientUuid`; si ya existe, se devuelve el mismo.
 *  · **El cargo por préstamo** (V5) no lo ha fijado Tesorería: va en cero y la respuesta lo dice
 *    (`cargo.fijado: false`). ⚠️ Constante declarada, no regla: cuando Tesorería decida, es un dato.
 *  · **El fondo** no se revisa aquí: al pedir no sale dinero. Se revisa al autorizar (`[CAH.1.4a]`).
 */
import { BadRequestException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx, validarAdjunto } from '@megadulces/platform-core';
import {
  ESTADOS_VIGENTES_DE_NOMINA, cicloAbierto, loQueFaltaParaPrestar, plazosVigentes, primerAbonoPropuesto,
  revisarSolicitud, tasaDelPlazoEnPpm, vigenteEl, sumarSemanas, pagaUnPrestamoDeFuera, SEMANAS_PARA_VER_UN_PRESTAMO_ANTERIOR,
  type PersonaDeLaSolicitud,
} from '@megadulces/hr';
import type {
  CotizacionDePrestamoHttp, EstadoDelPrestamoHttp, ParaPedirPrestamoHttp, PersonaParaPrestamoHttp,
  PlazoParaPedirHttp, PrestamoHttp, ResultadoDePrestamoHttp, CondicionDelSolicitanteHttp,
} from '@megadulces/contracts';
import { leerCierres, leerHistoriaDeReglas, ppmAPct } from './caja-de-ahorro-prestamo.lecturas';
import { prestamoEnElRecibo, ultimoDatoDelRecibo } from './caja-de-ahorro.recibo';
import {
  SELECT_PRESTAMO, enTenantDelPrestamo, esUuid, prestamoAHttp, quienHace, type FilaPrestamo,
} from './caja-de-ahorro-prestamo.comun';

/** V5 sin decidir: Tesorería no ha fijado el cargo por préstamo. Ver arriba. */
const CARGO_SIN_FIJAR_MINOR = 0n;
/** El techo de la firma, el mismo que Caja General (`FIRMA_MAX_BYTES` de `caja-firma.engine.ts`). */
const FIRMA_MAX_BYTES = 512 * 1024;
/** Cuántos días se siguen mostrando los cancelados, para que quien canceló vea que se canceló. */
const DIAS_DE_CANCELADOS_A_LA_VISTA = 30;
const VIVOS: EstadoDelPrestamoHttp[] = ['por_autorizar', 'autorizado', 'entregado'];

@Injectable()
export class CajaDeAhorroPrestamoService {
  private readonly logger = new Logger(CajaDeAhorroPrestamoService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
  ) {}

  /** Lo que la pantalla necesita para pedir: reglas vigentes, personas y lo ya pedido. NO escribe. */
  async paraPedir(usuario: { id?: string }, tenantId?: string): Promise<ParaPedirPrestamoHttp> {
    return this.enTenant(tenantId, (trx) => this.leerParaPedir(trx, usuario.id ?? null));
  }

  /** Lo que costaría, sin escribir nada. Si no se puede pedir, dice por qué. */
  async cotizar(datos: { empleado?: unknown; aval?: unknown; importeMinor?: unknown; semanas?: unknown; primerAbono?: unknown }, tenantId?: string): Promise<CotizacionDePrestamoHttp> {
    return this.enTenant(tenantId, async (trx) => {
      // Sin aval también se cotiza: el costo no depende de quién avala, y así se ve antes de escogerlo.
      const r = await this.revisar(trx, datos, { exigirAval: false });
      if (!r.ok) return { ok: false, motivo: r.motivo, razon: r.razon };
      const c = r.valor.cotizacion;
      return {
        ok: true, condicion: c.condicion, semanas: c.weeks, tasaDelPlazoPct: ppmAPct(c.tasaDelPlazoPpm) ?? '',
        importeMinor: c.importeMinor.toString(), interesMinor: c.interesMinor.toString(),
        cargoMinor: c.cobroChequeMinor.toString(), totalMinor: c.totalMinor.toString(),
        abonoMinor: (c.totalMinor / BigInt(c.weeks)).toString(),
        abonosConCentavo: Number(c.totalMinor % BigInt(c.weeks)),
        ultimoAbono: c.ultimoAbono,
      };
    });
  }

  /** Pide el préstamo: queda «por autorizar», con el aval firmado. */
  async pedir(
    datos: { clientUuid?: unknown; empleado?: unknown; aval?: unknown; importeMinor?: unknown; semanas?: unknown; primerAbono?: unknown; firmaAval?: unknown; totalAceptadoMinor?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDePrestamoHttp> {
    const quien = this.quien(usuario);
    const clientUuid = String(datos.clientUuid ?? '');
    if (!esUuid(clientUuid)) throw new BadRequestException({ codigo: 'sin_client_uuid', mensaje: 'Falta la llave de la solicitud: recarga la pantalla.' });
    const firma = validarAdjunto(String(datos.firmaAval ?? ''), FIRMA_MAX_BYTES);
    if (!firma.ok || firma.adjunto.contentType !== 'image/png') {
      throw new BadRequestException({ codigo: 'firma_invalida', mensaje: 'Falta la firma del aval, o no se pudo leer. Que vuelva a firmar.' });
    }
    const firmaPng = `data:image/png;base64,${firma.adjunto.buffer.toString('base64')}`;

    return this.enTenant(tenantId, async (trx) => {
      // Repetir no duplica: la misma solicitud devuelve el mismo préstamo.
      const previo = await this.porClientUuid(trx, clientUuid);
      if (previo) {
        return { prestamo: this.aHttp(previo, quien), paraPedir: await this.leerParaPedir(trx, quien), hecho: `El préstamo ${previo['folio']} ya estaba pedido.` };
      }
      const empleado = String(datos.empleado ?? '').trim();
      // Uno a la vez por persona: dos pedidos simultáneos de la misma persona van uno detrás del otro.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_loans:persona'), hashtext(current_tenant_id()::text || ?))`, [empleado]);
      const r = await this.revisar(trx, datos, { exigirAval: true });
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      const v = r.valor;
      const c = v.cotizacion;
      // ⭐ El aval firmó un texto con el total. Si el total que calcula el servidor no es ése (cambió una
      // regla, o la pantalla mandó otro importe), lo firmado no ampara este préstamo: que vuelva a firmar.
      if (String(datos.totalAceptadoMinor ?? '') !== c.totalMinor.toString()) {
        throw new UnprocessableEntityException({
          codigo: 'total_distinto',
          mensaje: 'El total cambió desde que firmó el aval. Revisa lo que costaría y que el aval vuelva a firmar.',
        });
      }
      const aval = v.aval;
      if (!aval) throw new UnprocessableEntityException({ codigo: 'sin_aval', mensaje: 'Falta el aval.' });
      const folio = await this.siguienteFolio(trx, v.hoy);
      await trx.raw(
        `INSERT INTO hr.savings_loans
           (tenant_id, folio, client_uuid, employee_code, employee_name, applicant_kind, member_id,
            guarantor_employee_code, guarantor_name, guarantor_signature_png, guarantor_signed_at,
            term_id, limit_id, cycle_id, weeks, term_rate_ppm, principal_minor, interest_minor, fee_minor, total_minor,
            first_payment_on, last_payment_on, cycle_close_on, requested_by, created_by, updated_by)
         VALUES (current_tenant_id(), ?, ?, ?, ?, ?, ?, ?, ?, ?, now(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::date, ?::date, ?::date, ?, ?, ?)`,
        [folio, clientUuid, v.deudor.employeeCode, v.deudor.nombre, c.condicion, v.memberId,
          aval.employeeCode, aval.nombre, firmaPng,
          v.terminoId, v.topeId, v.cierre.id, c.weeks, c.tasaDelPlazoPpm.toString(), c.importeMinor.toString(),
          c.interesMinor.toString(), c.cobroChequeMinor.toString(), c.totalMinor.toString(),
          c.calendario[0].sabado, c.ultimoAbono, v.cierre.lastDeductionOn, quien, quien, quien]);
      this.logger.log(`[CAH.1.4p] préstamo ${folio} pedido para ${v.deudor.employeeCode}, ${c.weeks} semanas, aval ${aval.employeeCode}`);
      const fila = await this.porClientUuid(trx, clientUuid);
      if (!fila) throw new Error('[CAH.1.4p] el préstamo recién pedido no se pudo leer');
      return {
        prestamo: this.aHttp(fila, quien),
        paraPedir: await this.leerParaPedir(trx, quien),
        hecho: `Préstamo ${folio} pedido para ${v.deudor.nombre}. Queda por autorizar: todavía no se entrega dinero.`,
      };
    });
  }

  /** Cancela un préstamo que todavía no se autoriza. Lo autorizado se cancela al autorizar, no aquí. */
  async cancelar(folio: string, motivo: unknown, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDePrestamoHttp> {
    const quien = this.quien(usuario);
    const porque = String(motivo ?? '').trim();
    if (porque.length < 5) throw new BadRequestException({ codigo: 'sin_motivo', mensaje: 'Escribe por qué se cancela.' });
    return this.enTenant(tenantId, async (trx) => {
      const { rows } = await trx.raw(`SELECT status FROM hr.savings_loans WHERE folio = ? FOR UPDATE`, [folio]);
      if (!rows.length) throw new NotFoundException({ codigo: 'sin_prestamo', mensaje: `No hay un préstamo ${folio}.` });
      if (rows[0].status !== 'por_autorizar') {
        throw new UnprocessableEntityException({ codigo: 'no_por_autorizar', mensaje: `El préstamo ${folio} ya no está por autorizar: aquí no se cancela.` });
      }
      await trx.raw(
        `UPDATE hr.savings_loans SET status = 'cancelado', cancelled_by = ?, cancelled_at = now(), cancel_reason = ?, updated_by = ?
          WHERE folio = ? AND status = 'por_autorizar'`, [quien, porque, quien, folio]);
      this.logger.log(`[CAH.1.4p] préstamo ${folio} cancelado`);
      const { rows: f } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.folio = ?`, [folio]);
      return {
        prestamo: this.aHttp(f[0], quien),
        paraPedir: await this.leerParaPedir(trx, quien),
        hecho: `Préstamo ${folio} cancelado. No se entregó dinero.`,
      };
    });
  }

  // ── Lecturas ────────────────────────────────────────────────────────────────────────────────

  private async leerParaPedir(trx: Knex.Transaction, usuario: string | null): Promise<ParaPedirPrestamoHttp> {
    const hoy = todayMx();
    const { tasas, topes } = await leerHistoriaDeReglas(trx);
    const cierres = await leerCierres(trx);
    const ciclo = cicloAbierto(cierres, hoy);
    const tope = vigenteEl(hoy, topes);
    const plazos: PlazoParaPedirHttp[] = (['socio', 'no_socio'] as const).flatMap((condicion) =>
      plazosVigentes(tasas, condicion, hoy).map((semanas) => {
        const t = vigenteEl(hoy, tasas.filter((x) => x.condicion === condicion && x.weeks === semanas));
        return { condicion, semanas, tasaDelPlazoPct: t ? ppmAPct(tasaDelPlazoEnPpm(t.ratePct, t.rateBasis, t.weeks)) ?? '' : '' };
      }));
    const personas = await this.personas(trx, hoy);
    const { rows } = await trx.raw(
      `${SELECT_PRESTAMO}
        WHERE l.status = 'por_autorizar'
           OR (l.status = 'cancelado' AND l.cancelled_at >= now() - make_interval(days => ?))
        ORDER BY l.requested_at DESC`, [DIAS_DE_CANCELADOS_A_LA_VISTA]);
    return {
      hoy,
      primerAbonoPropuesto: primerAbonoPropuesto(hoy),
      cierreDelCiclo: ciclo ? { year: ciclo.year, ultimoSabado: ciclo.lastDeductionOn } : null,
      topeMinor: tope ? tope.maxAmountMinor.toString() : null,
      plazos,
      cargo: { minor: CARGO_SIN_FIJAR_MINOR.toString(), fijado: false },
      personas,
      faltaParaPedir: loQueFaltaParaPrestar(tasas, topes, hoy, cierres),
      prestamos: (rows as FilaPrestamo[]).map((f) => this.aHttp(f, usuario)),
    };
  }

  /** Quien trabaja hoy aquí, con si es socia, si está suspendida y si ya debe. Una fila por clave. */
  private async personas(trx: Knex.Transaction, hoy: string): Promise<PersonaParaPrestamoHttp[]> {
    const { rows } = await trx.raw(
      `SELECT e.employee_code, e.full_name, m.id::text AS member_id,
              (SELECT p.status FROM hr.savings_member_periods p
                WHERE p.member_id = m.id AND p.deleted_at IS NULL AND p.valid_from <= ?::date
                  AND (p.valid_to IS NULL OR p.valid_to >= ?::date)
                ORDER BY p.valid_from DESC LIMIT 1) AS estado,
              (SELECT l.folio FROM hr.savings_loans l
                WHERE l.employee_code = e.employee_code AND l.status = ANY(?::text[])
                ORDER BY l.requested_at DESC LIMIT 1) AS prestamo_vivo
         FROM contpaqi_ods.v_nomina_empleado e
         LEFT JOIN hr.savings_members m
           ON m.employee_code = e.employee_code AND m.deleted_at IS NULL AND m.left_on IS NULL AND m.joined_on <= ?::date
        WHERE e.status = ANY(?::text[]) AND e.full_name IS NOT NULL
        ORDER BY e.full_name, e.employee_code`,
      [hoy, hoy, VIVOS, hoy, [...ESTADOS_VIGENTES_DE_NOMINA]]);
    return (rows as Record<string, string | null>[]).map((f) => ({
      employeeCode: String(f['employee_code']), nombre: String(f['full_name']),
      socio: f['member_id'] !== null, suspendido: f['estado'] === 'suspendido',
      prestamoVivo: f['prestamo_vivo'] ? String(f['prestamo_vivo']) : null,
    }));
  }

  /** Una persona como la ve la solicitud, leída de la nómina y del padrón. `null` si no aparece. */
  private async persona(trx: Knex.Transaction, codigo: string, hoy: string): Promise<(PersonaDeLaSolicitud & { vivos: number }) | null> {
    if (!codigo) return null;
    const { rows } = await trx.raw(
      `SELECT e.employee_code, e.full_name, e.status = ANY(?::text[]) AS activa, m.id::text AS member_id,
              (SELECT p.status FROM hr.savings_member_periods p
                WHERE p.member_id = m.id AND p.deleted_at IS NULL AND p.valid_from <= ?::date
                  AND (p.valid_to IS NULL OR p.valid_to >= ?::date)
                ORDER BY p.valid_from DESC LIMIT 1) AS estado
         FROM contpaqi_ods.v_nomina_empleado e
         LEFT JOIN hr.savings_members m
           ON m.employee_code = e.employee_code AND m.deleted_at IS NULL AND m.left_on IS NULL AND m.joined_on <= ?::date
        WHERE e.employee_code = ?
        ORDER BY (e.status = ANY(?::text[])) DESC
        LIMIT 1`,
      [[...ESTADOS_VIGENTES_DE_NOMINA], hoy, hoy, hoy, codigo, [...ESTADOS_VIGENTES_DE_NOMINA]]);
    if (!rows.length) return null;
    const vivos = await this.prestamosVivos(trx, codigo);
    const f = rows[0] as Record<string, string | number | boolean | null>;
    return {
      employeeCode: String(f['employee_code']), nombre: String(f['full_name'] ?? f['employee_code']),
      activaEnNomina: Boolean(f['activa']),
      socio: f['member_id'] ? { memberId: String(f['member_id']), suspendido: f['estado'] === 'suspendido' } : null,
      vivos,
    };
  }

  /** Lee lo que hace falta y pasa la solicitud por el dominio. */
  private async revisar(
    trx: Knex.Transaction,
    datos: { empleado?: unknown; aval?: unknown; importeMinor?: unknown; semanas?: unknown; primerAbono?: unknown },
    o: { exigirAval: boolean },
  ) {
    const hoy = todayMx();
    const deudor = await this.persona(trx, String(datos.empleado ?? '').trim(), hoy);
    if (!deudor) return { ok: false as const, motivo: 'sin_persona', razon: 'Esa persona no aparece en la nómina.' };
    const avalCode = String(datos.aval ?? '').trim();
    const aval = avalCode || o.exigirAval ? await this.persona(trx, avalCode, hoy) : null;
    if (!aval && (avalCode || o.exigirAval)) return { ok: false as const, motivo: 'sin_aval', razon: 'El aval no aparece en la nómina.' };
    let importeMinor: bigint;
    try { importeMinor = BigInt(String(datos.importeMinor ?? '')); }
    catch { return { ok: false as const, motivo: 'importe_invalido', razon: 'El importe va en centavos, como número entero.' }; }
    const { tasas, topes } = await leerHistoriaDeReglas(trx);
    const cierres = await leerCierres(trx);
    const pagaPrestamoDeFueraDesde = await this.pagaPrestamoDeFuera(trx, deudor.employeeCode);
    const r = revisarSolicitud(
      { deudor, aval, prestamosVivosDelDeudor: deudor.vivos, pagaPrestamoDeFueraDesde, importeMinor, semanas: Number(datos.semanas), primerAbono: String(datos.primerAbono ?? ''), hoy },
      { tasas, topes, cierres, cargoMinor: CARGO_SIN_FIJAR_MINOR },
    );
    if (!r.ok) return r;
    return { ok: true as const, valor: { ...r.valor, deudor, aval, hoy } };
  }

  /**
   * `[CAH.1.4d]` El sábado en que el recibo le descontó préstamo (`057`) sin un préstamo de la Suite
   * que se esté cobrando y lo explique, en las últimas semanas con dato; o `null`.
   */
  private async pagaPrestamoDeFuera(trx: Knex.Transaction, empleado: string): Promise<string | null> {
    const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
    if (!ultimaSemanaConDato) return null;
    const desde = sumarSemanas(ultimaSemanaConDato, -(SEMANAS_PARA_VER_UN_PRESTAMO_ANTERIOR - 1));
    const recibo = (await prestamoEnElRecibo(trx, [empleado], desde)).get(empleado) ?? [];
    const { rows } = await trx.raw(
      `SELECT status, first_payment_on::text AS first_payment_on FROM hr.savings_loans
        WHERE employee_code = ? AND status IN ('entregado', 'saldado')`, [empleado]);
    return pagaUnPrestamoDeFuera(recibo, ultimaSemanaConDato,
      (rows as { status: string; first_payment_on: string }[]).map((x) => ({ estado: x.status, primerAbono: x.first_payment_on })));
  }

  private async porClientUuid(trx: Knex.Transaction, clientUuid: string): Promise<FilaPrestamo | null> {
    const { rows } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.client_uuid = ?::uuid`, [clientUuid]);
    return rows.length ? (rows[0] as FilaPrestamo) : null;
  }

  /** `PCA-<año>-<número>`: consecutivo por tenant y año. El candado evita que dos pedidos tomen el mismo. */
  private async siguienteFolio(trx: Knex.Transaction, hoy: string): Promise<string> {
    const anio = hoy.slice(0, 4);
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_loans:folio'), hashtext(current_tenant_id()::text))`);
    const { rows } = await trx.raw(
      `SELECT coalesce(max(substring(folio FROM '^PCA-\\d{4}-(\\d+)$')::int), 0) + 1 AS n
         FROM hr.savings_loans WHERE folio LIKE ?`, [`PCA-${anio}-%`]);
    return `PCA-${anio}-${String(rows[0].n).padStart(4, '0')}`;
  }

  private aHttp(f: FilaPrestamo, usuario: string | null): PrestamoHttp {
    return prestamoAHttp(f, usuario);
  }

  private quien(u: { id?: string } | null | undefined): string {
    return quienHace(u);
  }

  /**
   * Cuántos préstamos vivos tiene la persona. Cuenta en `hr.savings_loans`, no en la nómina del ODS:
   * va en su propia consulta para que ninguna suma quede junto a una vista de nómina.
   */
  private async prestamosVivos(trx: Knex.Transaction, codigo: string): Promise<number> {
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM hr.savings_loans WHERE employee_code = ? AND status = ANY(?::text[])`,
      [codigo, VIVOS]);
    return Number((rows[0] as { n: number } | undefined)?.n ?? 0);
  }

  private enTenant<T>(tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, fn);
  }
}
