/**
 * `[CAH.1.4e]` C2 — **La caja de efectivo de la caja de ahorro: cobrar el cheque, entregar en efectivo,
 * devolver lo que sobró y arquear.** Lo hace Tesorería, con un testigo de Servicios al Personal.
 *
 * ── Lo que este archivo decide y por qué (Edgar, 2026-12-28) ─────────────────────────────────
 *  · ⭐ *«Deben ser cajas diferentes»*: nada de esto pasa por Caja General. La caja es la cuenta
 *    `CAJA_AHORRO_MXN` del libro de efectivo, por pieza y sin saldo negativo.
 *  · **Sin fondo fijo**: el cheque se cobra de la cuenta de la empresa por EXACTAMENTE lo que suman los
 *    préstamos autorizados que se van a entregar; lo que no se entrega regresa al banco, y la caja
 *    cierra el día en cero y arqueada. Mientras no, no se cobra otro cheque (el dominio lo revisa).
 *  · **La entrega en efectivo deja al fondo debiendo a la empresa**, igual que la transferencia
 *    (`[CAH.1.4c]`), con la MISMA llave del libro (`cah:prestamo:<folio>`): un préstamo sale una vez.
 *  · **Cada acto es completo o no ocurre** (ley 6): el asiento del libro y el préstamo se escriben en
 *    la misma transacción. Repetir el mismo acto (doble clic) devuelve lo que ya estaba: la llave del
 *    cheque, de la devolución y del arqueo la da la pantalla (un uuid por acto).
 *  · El arqueo usa el de el libro (`cashbook.register_count`): a ciegas, con testigo; si no cuadra, el
 *    libro abre el hallazgo solo.
 *
 * `[CAH.1.7]` La misma caja entrega en efectivo la liquidación de una baja y lo de un socio en el cierre
 * (Edgar, 2026-12-29: a quien no cobra por banco). El cheque cubre préstamos, bajas y cierres; las bajas y
 * los cierres se nombran por su clave (`baja:<folio>`, `cierre:<folio>|<empleado>`), y su entrega la hace
 * el acto de cada uno (`entregarDentro`), con sus reglas, dentro de la fila de la caja.
 *
 * ⚠️ Deuda con nombre: el testigo se escoge de la lista y firma en la pantalla de quien opera; no
 * escribe su contraseña. La base exige que sea otra persona y que firme; la llave la revisa el servidor.
 */
import { Injectable, Logger, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  esClaveDeLiquidacion, revisarArqueo, revisarCheque, revisarDevolucion, revisarEfectivoQueSale, revisarEntregaEnEfectivo,
} from '@megadulces/hr';
import { CUENTA, type ResultadoDeEntregaHttp } from '@megadulces/contracts';
import {
  devolucionDeCajaDeAhorro, fondeoDeCajaDeAhorro, prestamoEnEfectivoDeCajaDeAhorro, type Contexto, type Propuesta,
} from '@megadulces/finance';
import { SELECT_PRESTAMO, enTenantDelPrestamo, quienHace, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';
import { liquidacionesParaLaCaja } from './caja-de-ahorro-liquidaciones.lecturas';
import {
  CODIGO_DE_LA_CAJA, conEfectivo, estadoDeLaCaja, formarseEnLaCaja, piezasDeLaCaja, testigoDe, valoresDePieza,
  type ConEfectivo, type MedioDeEntrega,
} from './caja-de-ahorro-prestamo-efectivo.lecturas';

const aTexto = (p: Record<string, number>): Record<string, string> =>
  Object.fromEntries(Object.entries(p).map(([k, n]) => [k, String(n)]));

const pesos = (c: bigint): string =>
  '$' + (Number(c) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const negar = (codigo: string, mensaje: string) => new UnprocessableEntityException({ codigo, mensaje });

/** Cómo se nombra en una frase lo que el efectivo cubre: el préstamo por su folio, la baja y el cierre por su gente. */
function enPalabras(folio: string, conEf: readonly ConEfectivo[]): string {
  const c = conEf.find((x) => x.folio === folio);
  if (folio.startsWith('baja:')) return `la baja ${folio.slice(5)}${c?.nombre ? ` de ${c.nombre}` : ''}`;
  if (folio.startsWith('cierre:')) {
    const [f, e] = folio.slice(7).split('|');
    return `lo de ${c?.nombre || e} en el cierre ${f}`;
  }
  return folio;
}

@Injectable()
export class CajaDeAhorroPrestamoEfectivoService {
  private readonly logger = new Logger(CajaDeAhorroPrestamoEfectivoService.name);

  private readonly abonos: CajaDeAhorroPrestamoAbonosService;
  private readonly bajas: CajaDeAhorroBajaService;
  private readonly cierres: CajaDeAhorroCierreService;

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
    private readonly entregar: CajaDeAhorroPrestamoEntregarService,
    @Optional() abonos?: CajaDeAhorroPrestamoAbonosService,
    @Optional() bajas?: CajaDeAhorroBajaService,
    @Optional() cierres?: CajaDeAhorroCierreService,
  ) {
    // Las pruebas arman este servicio a mano con tres piezas; Nest le da las seis.
    this.abonos = abonos ?? new CajaDeAhorroPrestamoAbonosService(tenantCtx, tk);
    this.bajas = bajas ?? new CajaDeAhorroBajaService(tenantCtx, tk, this.abonos, entregar);
    this.cierres = cierres ?? new CajaDeAhorroCierreService(tenantCtx, tk, this.abonos, entregar);
  }

  /** Tesorería cobra un cheque de la cuenta de la empresa por los préstamos escogidos; entra a la caja, contado. */
  async cobrarCheque(
    body: { clave?: unknown; folios?: unknown; cuentaId?: unknown; referencia?: unknown; piezas?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const clave = this.clave(body?.clave);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await this.formarse(trx);
      const repetido = await this.yaEsta(trx, 'fondeo_caja_ahorro', `cah:fondeo:${clave}`);
      if (repetido) return this.resultado(trx, quien, 'Ese cheque ya estaba registrado en la caja.');
      const folios = Array.isArray(body?.folios) ? body.folios : [];
      const ahora = new Date();
      const { rows } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.folio = ANY(?::text[]) FOR UPDATE OF l`, [folios.map(String)]);
      const conEf = await conEfectivo(trx);
      const yaAdentro = new Set(conEf.map((c) => c.folio));
      const cuentas = await this.entregar.cuentasDeLaEmpresa(trx);
      const liqHttp = folios.some((f) => esClaveDeLiquidacion(String(f ?? '').trim()))
        ? await liquidacionesParaLaCaja(trx, this.abonos, quien, conEf)
        : [];
      const liquidaciones = liqHttp.map((l) => ({
        clave: l.clave, importeMinor: BigInt(l.importeMinor), yaTieneEfectivo: l.conEfectivo, porQueNo: l.razon,
      }));
      const r = revisarCheque({
        quien, ahora, folios, liquidaciones,
        prestamos: (rows as FilaPrestamo[]).map((f) => ({ ...this.porEntregar(f), yaTieneEfectivo: yaAdentro.has(f.folio) })),
        cuentaId: String(body?.cuentaId ?? '') || null, cuentasDeLaEmpresa: cuentas.map((c) => c.id), referencia: body?.referencia,
        piezas: body?.piezas, valores: await valoresDePieza(trx), caja: await estadoDeLaCaja(trx),
      });
      if (!r.ok) throw negar(r.motivo, r.razon);
      const cuenta = cuentas.find((c) => c.id === body?.cuentaId)?.nombre ?? '';
      await this.asentar(trx, fondeoDeCajaDeAhorro(
        {
          clave, cuentaBanco: cuenta, referencia: r.referencia, piezas: aTexto(r.piezas), folios: r.folios,
          ...(r.liquidaciones ? { liquidaciones: r.liquidaciones.map((l) => ({ clave: l.clave, centavos: l.importeMinor })) } : {}),
        }, this.ctx(quien)));
      const cubre = [...r.folios, ...(r.liquidaciones ?? []).map((l) => l.clave)];
      this.logger.log(`[CAH.1.4e] cheque ${r.referencia} por ${cubre.length} entrega(s) entró a la caja de ahorro`);
      const nombres: ConEfectivo[] = liqHttp.map((l) => ({ folio: l.clave, principalMinor: 0n, tipo: l.tipo, nombre: l.nombre }));
      return this.resultado(trx, quien,
        `Entraron ${pesos(r.totalMinor)} a la caja de ahorro con el cheque ${r.referencia} de ${cuenta}, para ${cubre.map((f) => enPalabras(f, nombres)).join(', ')}. `
        + 'Lo que no se entregue hoy regresa al banco.');
    });
  }

  /** Entrega un préstamo autorizado en efectivo desde la caja: motivo, conteo, firma de quien recibe y testigo. */
  async entregarEnEfectivo(
    folio: string,
    body: { motivo?: unknown; piezas?: unknown; firmaDeQuienRecibe?: unknown; testigoId?: unknown; firmaDelTestigo?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await this.formarse(trx);
      const f = await this.leerParaEscribir(trx, folio);
      if (f.status === 'entregado' && f.delivery_method === 'efectivo') {
        const { rows } = await trx.raw(`SELECT 1 FROM hr.savings_loans WHERE folio = ? AND delivered_by = ?::uuid`, [folio, quien]);
        if (rows.length) return this.resultado(trx, quien, `El préstamo ${folio} ya estaba entregado en efectivo.`);
      }
      const testigo = await testigoDe(trx, body?.testigoId);
      const r = revisarEntregaEnEfectivo(this.porEntregar(f), {
        quien, ahora: new Date(), motivo: body?.motivo, piezas: body?.piezas, valores: await valoresDePieza(trx),
        elChequeLoIncluye: (await conEfectivo(trx)).some((c) => c.folio === folio),
        piezasEnLaCaja: await piezasDeLaCaja(trx), firmaDeQuienRecibe: body?.firmaDeQuienRecibe,
        testigo, firmaDelTestigo: body?.firmaDelTestigo,
      });
      if (!r.ok) throw negar(r.motivo, r.razon);
      const entrada = await this.asentar(trx, prestamoEnEfectivoDeCajaDeAhorro(
        { folio, empleado: f.employee_code, centavos: BigInt(f.principal_minor), piezas: aTexto(r.piezas) }, this.ctx(quien)));
      await trx.raw(
        `UPDATE hr.savings_loans
            SET status = 'entregado', delivered_by = ?, delivered_at = now(), delivery_method = 'efectivo', cash_reason = ?,
                cash_entry_id = ?::uuid, cash_recipient_signature_png = ?, cash_witness_user_id = ?::uuid,
                cash_witness_signature_png = ?, updated_by = ?
          WHERE folio = ? AND status = 'autorizado'`,
        [quien, r.motivo, entrada, String(body?.firmaDeQuienRecibe), testigo?.id ?? null, String(body?.firmaDelTestigo), quien, folio]);
      this.logger.log(`[CAH.1.4e] préstamo ${folio} entregado en efectivo desde la caja de ahorro`);
      return this.resultado(trx, quien,
        `Préstamo ${folio} entregado en efectivo a ${f.employee_name}: ${pesos(BigInt(f.principal_minor))}, contado y firmado con testigo. `
        + 'El fondo le queda debiendo ese importe a la empresa.');
    });
  }

  /** Lo que no se entregó regresa al banco, contado, con la ficha del depósito. */
  async devolver(
    body: { clave?: unknown; folios?: unknown; cuentaId?: unknown; referencia?: unknown; piezas?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const clave = this.clave(body?.clave);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await this.formarse(trx);
      if (await this.yaEsta(trx, 'devolucion_caja_ahorro', `cah:devolucion:${clave}`)) {
        return this.resultado(trx, quien, 'Esa devolución ya estaba registrada.');
      }
      const cuentas = await this.entregar.cuentasDeLaEmpresa(trx);
      const conEf = await conEfectivo(trx);
      const r = revisarDevolucion({
        folios: Array.isArray(body?.folios) ? body.folios : [], conEfectivo: conEf,
        piezas: body?.piezas, valores: await valoresDePieza(trx), piezasEnLaCaja: await piezasDeLaCaja(trx),
        cuentaId: String(body?.cuentaId ?? '') || null, cuentasDeLaEmpresa: cuentas.map((c) => c.id), referencia: body?.referencia,
      });
      if (!r.ok) throw negar(r.motivo, r.razon);
      const cuenta = cuentas.find((c) => c.id === body?.cuentaId)?.nombre ?? '';
      await this.asentar(trx, devolucionDeCajaDeAhorro(
        {
          clave, cuentaBanco: cuenta, referencia: r.referencia, piezas: aTexto(r.piezas),
          folios: r.folios.filter((f) => !esClaveDeLiquidacion(f)),
          liquidaciones: r.folios.filter((f) => esClaveDeLiquidacion(f))
            .map((f) => ({ clave: f, centavos: conEf.find((c) => c.folio === f)?.principalMinor ?? 0n })),
        }, this.ctx(quien)));
      this.logger.log(`[CAH.1.4e] ${r.totalMinor} centavos regresaron de la caja de ahorro al banco`);
      return this.resultado(trx, quien,
        `Regresaron ${pesos(r.totalMinor)} de ${r.folios.map((f) => enPalabras(f, conEf)).join(', ')} a ${cuenta} con la ficha ${r.referencia}. Arquea la caja para cerrar el día.`);
    });
  }

  /**
   * `[CAH.1.7]` Entrega en efectivo, desde la caja, la liquidación de una baja (`baja:<folio>`) o lo de un socio
   * en el cierre (`cierre:<folio>|<empleado>`): motivo, conteo por pieza, firma de quien recibe y testigo. El
   * importe tiene que ser el que cubrió el cheque; si cambió, el efectivo regresa y se cobra otro cheque.
   */
  async entregarLiquidacionEnEfectivo(
    body: { clave?: unknown; motivo?: unknown; piezas?: unknown; firmaDeQuienRecibe?: unknown; testigoId?: unknown; firmaDelTestigo?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const clave = String(body?.clave ?? '').trim();
    if (!esClaveDeLiquidacion(clave)) throw negar('clave_invalida', 'Escoge la baja o el cierre que se entrega.');
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await this.formarse(trx);
      const adentro = (await conEfectivo(trx)).find((c) => c.folio === clave);
      const testigo = await testigoDe(trx, body?.testigoId);
      const valores = await valoresDePieza(trx);
      const piezasEnLaCaja = await piezasDeLaCaja(trx);
      const medio: MedioDeEntrega = {
        medio: 'efectivo',
        revisar: async (importeMinor, de, es) => {
          const r = revisarEfectivoQueSale({
            quien, de, es, importeMinor, importeDelCheque: adentro ? adentro.principalMinor : null,
            motivo: body?.motivo, piezas: body?.piezas, valores, piezasEnLaCaja,
            firmaDeQuienRecibe: body?.firmaDeQuienRecibe, testigo, firmaDelTestigo: body?.firmaDelTestigo,
          });
          if (!r.ok) throw negar(r.motivo, r.razon);
          if (!testigo) throw negar('sin_testigo', 'Escoge quién atestigua la entrega.');
          return {
            motivo: r.motivo, piezas: aTexto(r.piezas), testigoId: testigo.id,
            firmaDeQuienRecibe: String(body?.firmaDeQuienRecibe), firmaDelTestigo: String(body?.firmaDelTestigo),
          };
        },
      };
      let hecho: string;
      if (clave.startsWith('baja:')) {
        hecho = await this.bajas.entregarDentro(trx, clave.slice(5), medio, quien);
      } else {
        const [folio, empleado] = clave.slice(7).split('|');
        hecho = await this.cierres.entregarDentro(trx, folio, empleado, medio, quien);
      }
      this.logger.log(`[CAH.1.7] ${clave} entregado en efectivo desde la caja de ahorro`);
      return this.resultado(trx, quien, hecho);
    });
  }

  /** El arqueo de la caja: a ciegas, con testigo. Si no cuadra, el libro abre el hallazgo. */
  async arquear(body: { clave?: unknown; piezas?: unknown; testigoId?: unknown }, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEntregaHttp> {
    const quien = quienHace(usuario);
    const clave = this.clave(body?.clave);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      await this.formarse(trx);
      const testigo = await testigoDe(trx, body?.testigoId);
      const r = revisarArqueo({ quien, piezas: body?.piezas, valores: await valoresDePieza(trx), testigo });
      if (!r.ok) throw negar(r.motivo, r.razon);
      // La cuenta existe aunque nunca se haya movido: arquear una caja vacía es válido.
      await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(CUENTA.efectivoDeCajaAhorro())]);
      const { rows } = await trx.raw('SELECT cashbook.register_count(?::jsonb) AS r', [JSON.stringify({
        account: CODIGO_DE_LA_CAJA, kind: 'cierre', source: 'persona', source_ref: `cah:arqueo:${clave}`,
        counted_by: quien, witness_by: testigo?.id, blind: true, counted_at: new Date().toISOString(),
        pieces: aTexto(r.piezas), owner_user: quien,
      })]);
      const res = rows[0].r as { total_minor: string; expected_minor: string; difference_minor: string; repetido?: boolean };
      const dif = BigInt(res.difference_minor);
      this.logger.log(`[CAH.1.4e] arqueo de la caja de ahorro: diferencia ${dif}`);
      const hecho = res.repetido ? 'Ese arqueo ya estaba registrado.'
        : dif === 0n
          ? `Arqueo con testigo: contaste ${pesos(BigInt(res.total_minor))} y cuadra con el libro.`
          : `Arqueo con testigo: contaste ${pesos(BigInt(res.total_minor))} y el libro dice ${pesos(BigInt(res.expected_minor))}: `
            + `${dif > 0n ? 'sobran' : 'faltan'} ${pesos(dif > 0n ? dif : -dif)}. Quedó abierto un hallazgo para aclararlo.`;
      return this.resultado(trx, quien, hecho);
    });
  }

  // ── Piezas internas ─────────────────────────────────────────────────────────────────────────

  /** Dos personas operando la caja a la vez se forman en fila: las piezas se leen y se escriben juntas. */
  private async formarse(trx: Knex.Transaction): Promise<void> {
    await formarseEnLaCaja(trx);
  }

  private clave(x: unknown): string {
    const s = String(x ?? '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
      throw negar('clave_invalida', 'Recarga la pantalla y vuelve a intentarlo.');
    }
    return s.toLowerCase();
  }

  private async yaEsta(trx: Knex.Transaction, kind: string, ref: string): Promise<boolean> {
    const { rows } = await trx.raw(
      `SELECT 1 FROM cashbook.entries WHERE event_kind = ? AND event_ref = ? AND tenant_id = current_setting('app.tenant_id', true)::uuid`,
      [kind, ref]);
    return rows.length > 0;
  }

  private ctx(quien: string): Contexto {
    return { actor: { kind: 'persona', user_id: quien }, valueAt: new Date().toISOString() };
  }

  /** Abre las cuentas y asienta; devuelve el id del asiento. */
  private async asentar(trx: Knex.Transaction, p: Propuesta): Promise<string> {
    for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
    const { rows } = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
    return String(rows[0].id);
  }

  private porEntregar(f: FilaPrestamo) {
    return {
      folio: f.folio, estado: f.status, pedidoPor: f.requested_by, autorizadoPor: f.authorized_by,
      venceLaAutorizacion: f.authorization_expires_at ? new Date(f.authorization_expires_at) : null,
      principalMinor: BigInt(f.principal_minor),
    };
  }

  private async leerParaEscribir(trx: Knex.Transaction, folio: string): Promise<FilaPrestamo> {
    const { rows } = await trx.raw(`SELECT id FROM hr.savings_loans WHERE folio = ? FOR UPDATE`, [folio]);
    if (!rows.length) throw new NotFoundException({ codigo: 'sin_prestamo', mensaje: `No hay un préstamo ${folio}.` });
    const { rows: f } = await trx.raw(`${SELECT_PRESTAMO} WHERE l.folio = ?`, [folio]);
    return f[0] as FilaPrestamo;
  }

  private async resultado(trx: Knex.Transaction, quien: string, hecho: string): Promise<ResultadoDeEntregaHttp> {
    return { bandeja: await this.entregar.leerBandeja(trx, quien), hecho };
  }
}
