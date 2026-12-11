import { Injectable } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  AccionEstadoCliente,
  CambioEstadoClienteBody,
  EfectoEnLaSuite,
  EstadoClienteVigente,
  HallazgoEstadoCliente,
  ResultadoCambioEstadoCliente,
} from '@megadulces/contracts';
import {
  type ContextoEstadoCliente,
  esRepeticion,
  hayAvisos,
  hayBloqueo,
  normalizarClave,
  revisarCambioEstado,
} from './customer-status.rules';

/**
 * `[ALC.7.13]` — **El verbo de la baja.** Plan: §7.12 del anexo del concentrador, decisión **D25 (a)**.
 *
 * Asienta el acto en `commercial.customer_status_changes` (ley 3: lo asentado no se edita; una baja
 * se revierte con una reactivación, que es otra fila) y deriva el estado vigente de
 * `commercial.v_customer_status`, que es el último evento por clave.
 *
 * ── Lo que NO mide, y por qué se declara en vez de inventarse ────────────────────────────────
 * Medido en prod el 2026-12-11, las dos fuentes que harían falta para D23 no sirven:
 *   · `commercial.customers.balance` está en **cero en los 2,050 clientes vivos** — es una columna
 *     muerta, no un saldo en cero;
 *   · `commercial.orders` lleva **3,420 `confirmed` contra 7 `fulfilled`**: su estado no avanza, así
 *     que contar «sin surtir» ahí diría que casi todos tienen pedidos abiertos.
 * Por eso los dos viajan en `null`, y las reglas lo dicen en la pantalla («No se pudo medir lo que
 * debe»). Un cero dibujado habría sido peor que no saber (ley 12).
 *
 * ⚠️ **No toca Kepler.** Toda fila nace en `kepler_status = 'pendiente'`: el GRANT de `UPDATE` sobre
 * `md.kdud` no existe, y el único camino de `UPDATE` que sí existe —el del teléfono, `[CXC.48]`—
 * nunca se ejerció. Eso se declara en `kepler_pendiente`, no se pinta de verde.
 */

/** Lo poco que este servicio le pide a una transacción de Knex. Tipado a mano para no pasar `any`. */
type Fila = Record<string, unknown>;
interface ConsultaCliente {
  where(filtro: Fila): ConsultaCliente;
  whereRaw(sql: string, valores?: unknown[]): ConsultaCliente;
  whereNull(columna: string): ConsultaCliente;
  first(...columnas: string[]): Promise<Fila | undefined>;
  insert(fila: Fila): ConsultaCliente;
  returning(columna: string): Promise<Fila[]>;
}
interface TrxCliente {
  (tabla: string): ConsultaCliente;
  raw(sql: string, valores?: unknown[]): Promise<{ rows: Fila[] }>;
}

/** `null`, `undefined` y la cadena vacía son lo mismo acá: no hay dato. */
const texto = (x: unknown): string | null => (x === null || x === undefined || x === '' ? null : String(x));
const fecha = (x: unknown): string | null => (x ? new Date(x as string).toISOString() : null);
@Injectable()
export class CustomerStatusService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /** El estado vigente de una clave. Una clave sin un solo evento está `activo`: ésa es la lectura. */
  async estado(codigo: string): Promise<EstadoClienteVigente> {
    const clave = normalizarClave(codigo);
    return this.tk.run(async (trx) => this.vigente(trx as unknown as TrxCliente, clave));
  }

  async cambiar(
    accion: AccionEstadoCliente,
    body: CambioEstadoClienteBody,
  ): Promise<ResultadoCambioEstadoCliente> {
    const clave = normalizarClave(body.erp_customer_code);
    const userId = this.tenantCtx.get()?.userId ?? null;

    return this.tk.run(async (trxKnex) => {
      const trx = trxKnex as unknown as TrxCliente;
      // Dos clics del pánico no asientan dos actos: el segundo espera al primero y ve su efecto.
      // No hay fila que bloquear antes de insertar, así que el candado va sobre la clave misma.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`alc713:${clave}`]);

      const ctx = await this.contexto(trx, clave);
      const hallazgos = revisarCambioEstado(accion, body, ctx);

      if (hayBloqueo(hallazgos)) {
        return this.rechazo(await this.vigente(trx, clave), hallazgos);
      }

      // Repetir no duplica: dar de baja lo que ya está de baja no escribe nada y no es un error.
      if (esRepeticion(accion, ctx)) {
        return {
          resultado: 'ya_estaba' as const,
          evento_id: null,
          estado: await this.vigente(trx, clave),
          hallazgos,
          kepler_pendiente: true,
          efecto_en_la_suite: null,
        };
      }

      // Un aviso que nadie reconoce es un aviso que nadie leyó: sin el acuse, no se asienta.
      if (hayAvisos(hallazgos) && !body.confirmar_avisos) {
        return this.rechazo(await this.vigente(trx, clave), hallazgos);
      }

      const customerId = await this.ligaEnLaSuite(trx, clave);
      const [fila] = await trx('commercial.customer_status_changes')
        .insert({
          tenant_id: trx.raw('current_tenant_id()'),
          erp_customer_code: clave,
          customer_id: customerId,
          action: accion,
          reason: String(body.motivo ?? '').trim(),
          kepler_status: 'pendiente',
          created_by: userId,
          updated_by: userId,
        })
        .returning('id');
      // D26 (a): un acto, tres efectos. El libro ya quedó; ahora la sombra de la Suite.
      const efecto = customerId ? await this.aplicarEnLaSuite(trx, clave, accion, userId) : null;

      return {
        resultado: 'asentado' as const,
        evento_id: texto(fila?.['id']) ?? '',
        estado: await this.vigente(trx, clave),
        hallazgos,
        kepler_pendiente: true,
        efecto_en_la_suite: efecto,
      };
    });
  }

  // ── lo que la base contesta ────────────────────────────────────────────────────────────────

  private rechazo(
    estado: EstadoClienteVigente,
    hallazgos: HallazgoEstadoCliente[],
  ): ResultadoCambioEstadoCliente {
    return {
      resultado: 'rechazado',
      evento_id: null,
      estado,
      hallazgos,
      kepler_pendiente: true,
      // Nada se asentó, así que nada se movió: `null` no es «no se pudo medir», es «no hubo acto».
      efecto_en_la_suite: null,
    };
  }

  /**
   * **D26 (a)** — el efecto del acto sobre la **sombra** de la Suite.
   *
   * El libro es el registro (quién, cuándo, por qué, y reversible con otra fila); esto es su
   * efecto donde hoy se lee, igual que `kepler_status` lo será del efecto en Kepler. No son dos
   * verdades: hay un acto, y el estado vigente siempre se deriva del libro.
   *
   * ⛔ **La reactivación devuelve la ficha pero NO reabre el acceso al portal.** Volver a dar una
   * llave es otra decisión; reabrirla en silencio sería darla sin que nadie la pida. Por eso en
   * una reactivación `accesos_apagados` es siempre 0, y el contrato lo dice.
   *
   * ⛔ **Va por CLAVE, no por `id`.** Medido el 2026-12-11: **9 claves tienen dos fichas vivas** en
   * `commercial.customers` (18 en total, las 18 activas) y no hay índice único que lo impida. Dar
   * de baja por `id` apagaría una y dejaría viva su gemela, con la pantalla diciendo que se hizo.
   */
  private async aplicarEnLaSuite(
    trx: TrxCliente,
    clave: string,
    accion: AccionEstadoCliente,
    userId: string | null,
  ): Promise<EfectoEnLaSuite> {
    if (accion === 'baja') {
      const ficha = await trx.raw(
        `UPDATE commercial.customers
            SET deleted_at = now(), active = false, updated_at = now(),
                deleted_by = ?, updated_by = ?
          WHERE erp_customer_code = ? AND deleted_at IS NULL
        RETURNING id`,
        [userId, userId, clave],
      );
      // El acceso al portal se apaga con la ficha: si no, la persona entra y no encuentra su
      // cliente. Es la misma razón por la que ya lo hacía el borrado suave de `[ALC.7.22]`.
      const accesos = await trx.raw(
        `UPDATE identity.users SET activo = false
          WHERE activo = true AND customer_id IN (
                SELECT id FROM commercial.customers WHERE erp_customer_code = ?
              )
        RETURNING id`,
        [clave],
      );
      return { ficha_movida: ficha.rows.length > 0, accesos_apagados: accesos.rows.length };
    }

    const ficha = await trx.raw(
      `UPDATE commercial.customers
          SET deleted_at = NULL, active = true, updated_at = now(), updated_by = ?
        WHERE erp_customer_code = ? AND deleted_at IS NOT NULL
      RETURNING id`,
      [userId, clave],
    );
    return { ficha_movida: ficha.rows.length > 0, accesos_apagados: 0 };
  }

  private async basesKepler(trx: TrxCliente, clave: string): Promise<number | null> {
    try {
      const { rows } = await trx.raw(
        `/* alc713:bases */ SELECT count(DISTINCT sucursal)::int AS n FROM kepler_ods.kdud WHERE upper(btrim(c2)) = ?`,
        [clave],
      );
      return Number(rows[0]?.['n'] ?? 0);
    } catch {
      // ⭐ No se pudo consultar el ODS. Eso NO es cero bases: se declara (ley 12).
      return null;
    }
  }

  private async vigente(trx: TrxCliente, clave: string): Promise<EstadoClienteVigente> {
    const bases = await this.basesKepler(trx, clave);
    const fila = await trx('commercial.v_customer_status').where({ erp_customer_code: clave }).first();
    if (!fila) {
      return {
        erp_customer_code: clave,
        status: 'activo',
        ultima_accion: null,
        motivo: null,
        desde: null,
        por: null,
        kepler_status: null,
        kepler_aplicado_el: null,
        kepler_nota: null,
        bases_kepler: bases,
      };
    }
    return {
      erp_customer_code: clave,
      status: fila['status'] === 'baja' ? 'baja' : 'activo',
      ultima_accion: texto(fila['last_action']) as EstadoClienteVigente['ultima_accion'],
      motivo: texto(fila['last_reason']),
      desde: fecha(fila['since']),
      por: texto(fila['by_user']),
      kepler_status: texto(fila['kepler_status']) as EstadoClienteVigente['kepler_status'],
      kepler_aplicado_el: fecha(fila['kepler_applied_at']),
      kepler_nota: texto(fila['kepler_note']),
      bases_kepler: bases,
    };
  }

  private async contexto(trx: TrxCliente, clave: string): Promise<ContextoEstadoCliente> {
    const vig = await this.vigente(trx, clave);
    return {
      bases_kepler: vig.bases_kepler,
      estado_actual: vig.status,
      // Las dos sin fuente que sirva: se declaran, no se dibujan en cero. Ver la cabecera.
      saldo_mxn_con_impuestos: null,
      pedidos_sin_surtir: null,
    };
  }

  private async ligaEnLaSuite(trx: TrxCliente, clave: string): Promise<string | null> {
    const fila = await trx('commercial.customers')
      .whereRaw('upper(btrim(erp_customer_code)) = ?', [clave])
      .whereNull('deleted_at')
      .first('id');
    return texto(fila?.['id']);
  }
}
