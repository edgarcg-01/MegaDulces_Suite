import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  FACTOR_MANUAL_MAX, FACTOR_MANUAL_MIN, factorManualValido,
  DIAS_AVISOS_CONFIRMADOS, DIAS_FACTURAS_DEL_PROVEEDOR,
  type AvisoEntrega, type BandejaValeEntrada, type CancelarAvisoEntregaDto, type ConfirmarAvisoEntregaDto, type EvaluacionAvisoEntrega, type FacturasDelProveedor,
  type OcLineRef, type PropuestaAvisoEntrega,
} from '@megadulces/contracts/http/supplier-delivery-notice';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  armarPropuesta, AvisoEntregaError, bandejaValeEntrada, cancelar, confirmar, evaluar, facturasDelProveedor, leerAviso, sucursalDelAviso, xmlDeFactura, type Quien,
} from './supplier-delivery-notice.repo';

/** El error del dominio, en el código HTTP que la pantalla sabe leer (con su mensaje en español). */
export function traducir(e: unknown): never {
  if (e instanceof AvisoEntregaError) {
    if (e.tipo === 'no_encontrado') throw new NotFoundException(e.message);
    if (e.tipo === 'conflicto') throw new ConflictException(e.message);
    throw new BadRequestException(e.message);
  }
  throw e;
}

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SUCURSAL = /^\d{2}$/;
const PROVEEDOR = /^[0-9A-Za-z._-]{1,20}$/;
const SUBTIPO = /^\d{1,4}$/;
const FOLIO = /^[0-9A-Za-z-]{1,20}$/;
/** Más conceptos que esto no es una factura del piloto (CL005 queda fuera, anexo P §8). */
const MAX_CONCEPTOS = 500;

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function exigir(valor: unknown, re: RegExp, mensaje: string): string {
  const t = texto(valor);
  if (!re.test(t)) throw new BadRequestException(mensaje);
  return t;
}

function ligaValida(l: unknown, concepto: number): OcLineRef | null {
  if (l == null) return null;
  if (typeof l !== 'object') throw new BadRequestException(`Concepto ${concepto}: la liga a la OC no es válida.`);
  const o = l as Record<string, unknown>;
  const renglon = Number(o['renglon']);
  if (!Number.isInteger(renglon) || renglon <= 0) throw new BadRequestException(`Concepto ${concepto}: el renglón de la OC no es válido.`);
  return {
    subtipo: exigir(String(o['subtipo'] ?? ''), SUBTIPO, `Concepto ${concepto}: el subtipo de la OC no es válido.`),
    folio: exigir(o['folio'], FOLIO, `Concepto ${concepto}: el folio de la OC no es válido.`),
    renglon,
  };
}

/** El cuerpo de confirmar, revisado y limpio ANTES de tocar la base (basura en un `::numeric` es un 500). */
export function validarConfirmacion(dto: unknown): ConfirmarAvisoEntregaDto {
  if (!dto || typeof dto !== 'object') throw new BadRequestException('Falta el aviso.');
  const d = dto as Record<string, unknown>;
  const uuid = exigir(d['uuid'], UUID, 'El UUID de la factura no es válido.');
  const sucursal = exigir(d['sucursal'], SUCURSAL, 'La sucursal no es válida.');
  const supplier_code = exigir(d['supplier_code'], PROVEEDOR, 'Falta el proveedor (o no es válido).');
  const lines = d['lines'];
  if (!Array.isArray(lines) || !lines.length) throw new BadRequestException('Falta decir qué pasa con cada concepto de la factura.');
  if (lines.length > MAX_CONCEPTOS) throw new BadRequestException(`Una factura de más de ${MAX_CONCEPTOS} conceptos no entra al aviso.`);
  return {
    uuid, sucursal, supplier_code,
    lines: lines.map((x: unknown) => {
      const l = (x ?? {}) as Record<string, unknown>;
      const concepto = Number(l['concepto']);
      if (!Number.isInteger(concepto) || concepto <= 0) throw new BadRequestException('Un concepto no trae su número.');
      const f = l['kepler_factor'];
      if (f != null && (typeof f !== 'number' || !Number.isFinite(f))) throw new BadRequestException(`Concepto ${concepto}: el factor no es un número.`);
      if (f != null && !factorManualValido(f)) {
        throw new BadRequestException(`Concepto ${concepto}: el factor va de ${FACTOR_MANUAL_MIN} a ${FACTOR_MANUAL_MAX.toLocaleString('en-US')} unidades de Kepler por unidad facturada.`);
      }
      return { concepto, oc_line: ligaValida(l['oc_line'], concepto), kepler_factor: (f as number | null | undefined) ?? null };
    }),
  };
}

/**
 * `[PQ.149]` C2 — el aviso de entrega (anexo P §4): proponer (no escribe), confirmar, ver y cancelar. No escribe en
 * Kepler. El alcance por sucursal es el de Almacén (`warehouse`): proponer y ver piden poder VER la sucursal;
 * confirmar y cancelar, poder ESCRIBIR en ella. Se resuelve FUERA de `tk.run` porque `ScopeService` usa su propia
 * conexión (como `[PQ.157]`).
 */
@Injectable()
export class SupplierDeliveryNoticeService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  async propuesta(uuid: unknown, sucursal: unknown, proveedor: unknown): Promise<PropuestaAvisoEntrega> {
    const u = exigir(uuid, UUID, 'El UUID de la factura no es válido.');
    const s = exigir(sucursal, SUCURSAL, 'La sucursal no es válida.');
    const p = texto(proveedor) ? exigir(proveedor, PROVEEDOR, 'El proveedor no es válido.') : null;
    await this.scope.assertCanRead('warehouse', s);
    const tenant = this.tenantCtx.requireTenantId();
    try {
      return await this.tk.run((trx: Knex.Transaction) => armarPropuesta(trx, tenant, u, s, p));
    } catch (e) {
      return traducir(e);
    }
  }

  /**
   * `[PQ.112.5]` La bandeja del apartado «Vale de entrada»: de las sucursales que la persona VE (toda la red si su alcance
   * es `all`), las facturas que esperan su vale y los avisos confirmados. Cada sucursal posible dice si la persona puede
   * confirmar ahí (su alcance de ESCRITURA), para que la pantalla no ofrezca lo que el guardado rechaza con 403.
   */
  async bandeja(): Promise<BandejaValeEntrada> {
    const alcance = await this.scope.current();
    const visibles = this.scope.intersect(alcance, 'warehouse', null);
    const escribibles = this.scope.intersectWrite(alcance, 'warehouse', null);
    const tenant = this.tenantCtx.requireTenantId();
    const base = { window_days: DIAS_FACTURAS_DEL_PROVEEDOR, confirmed_window_days: DIAS_AVISOS_CONFIRMADOS, visible_sucursales: visibles };
    if (visibles && !visibles.length) {
      return { ...base, pending: [], pending_truncated: false, confirmed: [], confirmed_truncated: false, applied_measured: false,
        notes: ['Tu alcance no incluye ninguna sucursal de Almacén: no hay facturas que mostrarte.'] };
    }
    try {
      const b = await this.tk.run((trx: Knex.Transaction) => bandejaValeEntrada(trx, tenant, visibles));
      const puede = (s: string) => escribibles === null || escribibles.includes(s);
      const notes: string[] = [];
      if (!b.applied_measured) notes.push('La liga factura ↔ aplicación no está calculada en esta base: puede haber facturas que Kepler ya aplicó.');
      if (b.pending_truncated) notes.push(`Hay más facturas por registrar de las que caben: se muestran las ${b.pending.length} más nuevas.`);
      if (b.confirmed_truncated) notes.push(`Hay más avisos confirmados de los que caben: se muestran los ${b.confirmed.length} más nuevos.`);
      return {
        ...base, ...b, notes,
        pending: b.pending.map((f) => ({ ...f, destinations: f.destinations.map((d) => ({ ...d, can_confirm: puede(d.sucursal) })) })),
      };
    } catch (e) {
      return traducir(e);
    }
  }

  /** `[PQ.151]` Las facturas del proveedor de una OC (15 días). Pide poder VER la sucursal. */
  async facturas(sucursal: unknown, proveedor: unknown): Promise<FacturasDelProveedor> {
    const s = exigir(sucursal, SUCURSAL, 'La sucursal no es válida.');
    const p = exigir(proveedor, PROVEEDOR, 'Falta el proveedor (o no es válido).');
    await this.scope.assertCanRead('warehouse', s);
    const tenant = this.tenantCtx.requireTenantId();
    try {
      return await this.tk.run((trx: Knex.Transaction) => facturasDelProveedor(trx, tenant, s, p));
    } catch (e) {
      return traducir(e);
    }
  }

  /**
   * `[PQ.151]` Lo que daría confirmar, sin guardar. El mismo cuerpo y la misma revisión que confirmar; como no escribe,
   * basta con poder VER la sucursal (quien sólo ve, ve el resultado y no puede confirmarlo).
   */
  async evaluar(dto: unknown): Promise<EvaluacionAvisoEntrega> {
    const limpio = validarConfirmacion(dto);
    await this.scope.assertCanRead('warehouse', limpio.sucursal);
    const tenant = this.tenantCtx.requireTenantId();
    try {
      return await this.tk.run((trx: Knex.Transaction) => evaluar(trx, tenant, limpio));
    } catch (e) {
      return traducir(e);
    }
  }

  /** `[PQ.151]` El XML de una factura recibida, para verla desde donde se empareja. Pide poder VER la sucursal. */
  async xml(uuid: unknown, sucursal: unknown, proveedor: unknown): Promise<{ nombre: string; xml: string }> {
    const u = exigir(uuid, UUID, 'El UUID de la factura no es válido.');
    const s = exigir(sucursal, SUCURSAL, 'La sucursal no es válida.');
    const p = exigir(proveedor, PROVEEDOR, 'Falta el proveedor (o no es válido).');
    await this.scope.assertCanRead('warehouse', s);
    const tenant = this.tenantCtx.requireTenantId();
    try {
      return await this.tk.run((trx: Knex.Transaction) => xmlDeFactura(trx, tenant, u, p));
    } catch (e) {
      return traducir(e);
    }
  }

  async confirmar(quien: Quien, dto: unknown): Promise<AvisoEntrega> {
    const limpio = validarConfirmacion(dto);
    await this.scope.assertCanWrite('warehouse', limpio.sucursal);
    const tenant = this.tenantCtx.requireTenantId();
    try {
      return await this.tk.run((trx: Knex.Transaction) => confirmar(trx, tenant, quien, limpio));
    } catch (e) {
      return traducir(e);
    }
  }

  async ver(id: unknown): Promise<AvisoEntrega> {
    const i = exigir(id, UUID, 'El aviso no es válido.');
    const tenant = this.tenantCtx.requireTenantId();
    try {
      const s = await this.tk.run((trx: Knex.Transaction) => sucursalDelAviso(trx, tenant, i));
      await this.scope.assertCanRead('warehouse', s);
      return await this.tk.run((trx: Knex.Transaction) => leerAviso(trx, tenant, i));
    } catch (e) {
      return traducir(e);
    }
  }

  async cancelar(quien: Quien, id: unknown, dto: CancelarAvisoEntregaDto | undefined): Promise<AvisoEntrega> {
    const i = exigir(id, UUID, 'El aviso no es válido.');
    const motivo = texto(dto?.reason);
    // Se cuentan CARACTERES, como `length()` del CHECK de la base, no unidades UTF-16: «👍👍👍👍👍» son 10 para JS y 5
    // para Postgres, y pasaba aquí para rebotar allá con un 500.
    if ([...motivo].length < 10) throw new BadRequestException('Escribe por qué se cancela (al menos 10 letras).');
    const tenant = this.tenantCtx.requireTenantId();
    try {
      const s = await this.tk.run((trx: Knex.Transaction) => sucursalDelAviso(trx, tenant, i));
      await this.scope.assertCanWrite('warehouse', s);
      return await this.tk.run((trx: Knex.Transaction) => cancelar(trx, tenant, quien, i, motivo));
    } catch (e) {
      return traducir(e);
    }
  }
}
