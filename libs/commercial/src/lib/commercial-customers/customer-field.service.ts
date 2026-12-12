import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  CambioFichaClienteBody,
  CasillaAntesDelCambio,
  CasillaFichaCliente,
  HallazgoCambioFicha,
  ResultadoCambioFicha,
  ResultadoCasillaSucursal,
} from '@megadulces/contracts';
import { ROTULO_CASILLA } from '@megadulces/contracts';
import { normalizarClave } from './customer-status.rules';
import {
  avisaCambio,
  bloqueaCambio,
  limpiarValor,
  normalizarCasilla,
  revisarCambioFicha,
} from './customer-field.rules';

/**
 * `[ALC.7.2]` — **El verbo de corregir una ficha** (la U del ciclo). Plan: §7.4 del anexo del
 * concentrador y **D27** (Edgar, 2026-12-11: sólo identidad).
 *
 * Asienta el acto en `commercial.customer_field_changes`, **una fila por casilla y por base**,
 * porque el valor anterior no es uno: medido el 2026-12-11 sobre las 2,802 claves que viven en dos
 * o más bases, difieren el nombre en 202, la dirección en 178, el RFC en 244 y el teléfono en 101.
 *
 * ⚠️ **No toca Kepler todavía.** El GRANT de `UPDATE` sobre las once casillas de identidad
 * (`ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql`) no se ha corrido, así que toda fila
 * nace en `kepler_status = 'pendiente'` y la respuesta lo dice en `kepler_pendiente`. La ficha en
 * Kepler sigue diciendo lo de antes, y eso se declara en vez de pintarse de verde (ley 12).
 */

type Fila = Record<string, unknown>;
interface ConsultaFicha {
  insert(filas: Fila[]): ConsultaFicha;
  returning(columna: string): Promise<Fila[]>;
}
interface TrxFicha {
  (tabla: string): ConsultaFicha;
  raw(sql: string, valores?: unknown[]): Promise<{ rows: Fila[] }>;
}

/** Las once de D27, como las publica el contrato: una sola fuente para la lista. */
const PERMITIDAS: ReadonlySet<string> = new Set(Object.keys(ROTULO_CASILLA));
const CASILLAS = Object.keys(ROTULO_CASILLA) as CasillaFichaCliente[];

/**
 * Qué columna de `commercial.customers` dice lo mismo que cada casilla. Sin esto quedarían **dos
 * verdades** para el nombre de un cliente: la de Kepler y la de la Suite. Las casillas que no
 * aparecen aquí no tienen equivalente en la ficha de la Suite.
 */
const ESPEJO_EN_LA_SUITE: Readonly<Partial<Record<CasillaFichaCliente, string>>> = Object.freeze({
  c3: 'name', c7: 'phone', c10: 'rfc', c11: 'email',
});

@Injectable()
export class CustomerFieldService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  /**
   * Qué dice hoy cada casilla **en cada base**, antes de tocar nada. Es lo que la pantalla muestra
   * para que nadie corrija a ciegas: si dos bases discrepan, igualarlas es parte del acto.
   */
  async antes(codigo: string): Promise<CasillaAntesDelCambio[]> {
    const clave = normalizarClave(codigo);
    return this.tk.run(async (trxKnex) => {
      const trx = trxKnex as unknown as TrxFicha;
      const filas = await this.leerEnKepler(trx, clave);
      return CASILLAS.map((campo) => {
        const sucursales = filas.map((f) => ({
          branch: String(f['sucursal'] ?? ''),
          valor: f[campo] === null || f[campo] === undefined ? null : limpiarValor(f[campo]),
        }));
        const dichos = new Set(sucursales.map((s) => s.valor ?? '\u0000'));
        return {
          campo,
          rotulo: ROTULO_CASILLA[campo],
          sucursales,
          divergente: dichos.size > 1,
        };
      });
    });
  }

  async corregir(body: CambioFichaClienteBody): Promise<ResultadoCambioFicha> {
    const clave = normalizarClave(body.erp_customer_code);
    const userId = this.tenantCtx.get()?.userId ?? null;
    const cambios = Array.isArray(body?.cambios) ? body.cambios : [];

    return this.tk.run(async (trxKnex) => {
      const trx = trxKnex as unknown as TrxFicha;
      // Dos clics del pánico no asientan dos actos: el segundo espera y ve el efecto del primero.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`alc72:${clave}`]);

      const { hallazgos, limpios } = revisarCambioFicha(cambios, body.motivo, PERMITIDAS);
      if (bloqueaCambio(hallazgos)) return this.rechazo(clave, hallazgos);

      const enKepler = await this.leerEnKepler(trx, clave);
      if (!enKepler.length) {
        hallazgos.push({
          campo: '',
          gravedad: 'bloquea',
          mensaje: 'Esa clave no existe en ninguna base de Kepler.',
        });
        return this.rechazo(clave, hallazgos);
      }

      // Lo que ya dice lo que se pide NO se asienta: repetir el acto no escribe (ley 6).
      const porAsentar: ResultadoCasillaSucursal[] = [];
      for (const fila of enKepler) {
        const branch = String(fila['sucursal'] ?? '');
        for (const { campo, valor } of limpios) {
          const crudo = fila[campo];
          const anterior = crudo === null || crudo === undefined ? null : limpiarValor(crudo);
          const comparable = anterior === null ? null : normalizarCasilla(campo, anterior);
          if (comparable === valor) continue;
          porAsentar.push({ branch, campo, anterior, nuevo: valor, estado: 'pendiente', nota: null });
        }
      }

      if (!porAsentar.length) {
        hallazgos.push({
          campo: '',
          gravedad: 'aviso',
          mensaje: 'La ficha ya dice eso en todas las bases donde vive. No se asentó nada.',
        });
        return { resultado: 'asentado', request_id: null, erp_customer_code: clave, hallazgos, resultados: [], kepler_pendiente: false };
      }

      // Un aviso que nadie reconoce es un aviso que nadie leyó: sin el acuse, no se asienta.
      if (avisaCambio(hallazgos) && !body.confirmar_avisos) return this.rechazo(clave, hallazgos);

      const requestId = randomUUID();
      const customerId = await this.ligaEnLaSuite(trx, clave);
      const motivo = limpiarValor(body.motivo);

      await trx('commercial.customer_field_changes').insert(
        porAsentar.map((r) => ({
          tenant_id: this.tenantCtx.get()?.tenantId ?? null,
          request_id: requestId,
          erp_customer_code: clave,
          customer_id: customerId,
          branch: r.branch,
          field: r.campo,
          old_value: r.anterior,
          new_value: r.nuevo,
          reason: motivo,
          kepler_status: 'pendiente',
          created_by: userId,
          updated_by: userId,
        })),
      ).returning('id');

      await this.espejoEnLaSuite(trx, customerId, limpios);

      return {
        resultado: 'asentado',
        request_id: requestId,
        erp_customer_code: clave,
        hallazgos,
        resultados: porAsentar,
        // ⚠️ Siempre true hoy: el GRANT no corrió, la ficha en Kepler sigue diciendo lo de antes.
        kepler_pendiente: true,
      };
    });
  }

  /**
   * Deja la ficha de la Suite diciendo lo mismo que Kepler. Sin esto, corregir el nombre dejaría
   * **dos verdades**: la del maestro y la de `commercial.customers`, que es la que lee media app.
   * Sólo toca las claves que tienen fila (1,542 de 3,176) y sólo las casillas que tienen espejo.
   */
  private async espejoEnLaSuite(
    trx: TrxFicha,
    customerId: string | null,
    limpios: readonly { campo: CasillaFichaCliente; valor: string }[],
  ): Promise<void> {
    if (!customerId) return;
    const tocadas = limpios.filter((c) => ESPEJO_EN_LA_SUITE[c.campo]);
    if (!tocadas.length) return;
    // Concatenado y no interpolado a propósito: el `$` del placeholder de Postgres dentro de un
    // template literal se pierde con facilidad, y ya costó un `SET name = 2` que no es SQL válido.
    const sets = tocadas.map((c, i) => ESPEJO_EN_LA_SUITE[c.campo] + ' = $' + (i + 2)).join(', ');
    await trx.raw(
      `UPDATE commercial.customers SET ${sets}, updated_at = now() WHERE id = $1`,
      [customerId, ...tocadas.map((c) => (c.valor === '' ? null : c.valor))],
    );
  }

  /** Lo que cada base dice hoy de esta clave. Sale del ODS, que es la única fuente (ley 1). */
  private async leerEnKepler(trx: TrxFicha, clave: string): Promise<Fila[]> {
    const columnas = CASILLAS.join(', ');
    const r = await trx.raw(
      `SELECT sucursal, ${columnas}
         FROM kepler_ods.kdud
        WHERE btrim(c2) = ?
        ORDER BY sucursal`,
      [clave],
    );
    return r.rows ?? [];
  }

  /** La fila de la Suite, cuando esa clave tiene una (1,542 de 3,176 claves del maestro). */
  private async ligaEnLaSuite(trx: TrxFicha, clave: string): Promise<string | null> {
    const r = await trx.raw(
      `SELECT id FROM commercial.customers
        WHERE erp_customer_code = ? AND deleted_at IS NULL
        ORDER BY created_at LIMIT 1`,
      [clave],
    );
    const fila = r.rows?.[0];
    return fila ? String(fila['id']) : null;
  }

  private rechazo(clave: string, hallazgos: HallazgoCambioFicha[]): ResultadoCambioFicha {
    return {
      resultado: 'rechazado',
      request_id: null,
      erp_customer_code: clave,
      hallazgos,
      resultados: [],
      kepler_pendiente: true,
    };
  }
}
