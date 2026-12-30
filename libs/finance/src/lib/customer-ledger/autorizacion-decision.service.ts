import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { MOTIVO_MAX, PARAMETROS_PROPUESTOS, motivoDeAutorizacion, riesgoAlto } from '@megadulces/contracts';
import type {
  AccionDecisionPedido,
  DecisionPedidoBody,
  EstadoDecisionPedido,
  PedidoPorAutorizar,
  ResultadoDecisionPedido,
} from '@megadulces/contracts';
import { CustomerLedgerService } from './customer-ledger.service';
import { armarBandeja, leerBandeja } from './autorizacion-pedidos.service';
import { KeplerAutorizacionPedidoAdapter, type ResultadoEscrituraAutorizacion } from './kepler-autorizacion-pedido.adapter';

/**
 * `[GP.A.2]` C2 — **Lo que decide Crédito y cobranza sobre un pedido TELEMARK, registrado y (si toca) escrito en Kepler.**
 *
 * Mismo esquema que los teléfonos de la cartera (`[CXC.48]`): la fila de la bitácora (`finance.order_authorizations`)
 * nace ANTES de tocar Kepler, la escritura sale de la transacción de la Suite y la fila se cierra con lo que contestó
 * Kepler. Si algo se cae a medio camino, queda el rastro.
 *
 *  · `autorizar` / `regresar` escriben `kdm1.c11` con `KeplerAutorizacionPedidoAdapter` (idempotente; nunca lanza).
 *  · `rechazar` / `escalar` no tocan Kepler: el pedido sigue CREADO y la fila nace `registrado`.
 *
 * Candados para escribir (todos): la migración aplicada, el interruptor `autorizacion` encendido en la sucursal
 * (D-A16: encendido = se puede a mano Y solo; el tope del día es un freno opcional), y los tres del adaptador
 * (`KEPLER_AUTORIZACION_PEDIDOS`, la conexión de la sucursal y el GRANT de GP.A.0d).
 */

const TIPO = 'autorizacion';
const SUCURSAL = /^[0-9]{2}$/;
const ACCIONES: readonly AccionDecisionPedido[] = ['autorizar', 'regresar', 'rechazar', 'escalar'];
/** Una fila `pendiente` más vieja que esto se quedó a medias (la API se cayó entre Kepler y la Suite). */
export const PENDIENTE_VENCIDA_MIN = 2;

/** La fila de la bitácora. Texto aquí y no en el query builder: la prueba contra Postgres real corre ESTE SQL. */
export const INSERTAR_DECISION = `INSERT INTO finance.order_authorizations
      (tenant_id, sucursal, serie, folio, cliente_code, importe, accion, automatica, motivo, regla, estado, created_by, updated_by)
    VALUES (current_tenant_id(), ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
    RETURNING id`;

export const CERRAR_DECISION = `UPDATE finance.order_authorizations
       SET estado = ?, kepler_resultado = ?::jsonb, updated_by = ?, updated_at = now()
     WHERE id = ? AND estado = 'pendiente'`;

/** La que se quedó `pendiente` (la API se cayó después de escribir o antes): se cierra para no trabar el pedido. */
export const VENCER_PENDIENTES = `UPDATE finance.order_authorizations
       SET estado = 'rechazado', updated_at = now(),
           kepler_resultado = jsonb_build_object('motivo', 'Se quedó sin respuesta de Kepler; revisa el estatus del pedido en Kepler antes de repetir')
     WHERE sucursal = ? AND serie = ? AND folio = ? AND estado = 'pendiente'
       AND created_at < now() - make_interval(mins => ?)`;

/** La última autorización de la Suite que sigue vigente (no regresada después): lo único que se puede regresar (D-A7). */
export const ULTIMA_AUTORIZACION = `SELECT a.id, a.cliente_code, a.importe::float AS importe
      FROM finance.order_authorizations a
     WHERE a.sucursal = ? AND a.serie = ? AND a.folio = ? AND a.accion = 'autorizar' AND a.estado IN ('escrito', 'ya_estaba')
       AND NOT EXISTS (SELECT 1 FROM finance.order_authorizations r
                        WHERE r.sucursal = a.sucursal AND r.serie = a.serie AND r.folio = a.folio
                          AND r.accion = 'regresar' AND r.estado IN ('escrito', 'ya_estaba') AND r.created_at > a.created_at)
     ORDER BY a.created_at DESC LIMIT 1`;

export interface DecisionValidada { sucursal: string; serie: number; folio: string; accion: AccionDecisionPedido; motivo: string }

/** Lo que manda el panel, revisado. Puro: se prueba sin base. */
export function validarDecision(sucursal: string, serie: string | number, folio: string, body: Partial<DecisionPedidoBody> | undefined): DecisionValidada {
  const s = String(sucursal ?? '').trim();
  const n = Number(serie);
  const f = String(folio ?? '').trim();
  if (!SUCURSAL.test(s)) throw new BadRequestException('sucursal inválida');
  if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('serie inválida');
  if (!/^[0-9A-Za-z-]{1,20}$/.test(f)) throw new BadRequestException('folio inválido');
  const accion = body?.accion as AccionDecisionPedido;
  if (!ACCIONES.includes(accion)) throw new BadRequestException(`acción inválida: ${String(body?.accion)}`);
  const motivo = String(body?.motivo ?? '').trim();
  // [CAU.8.4] D25: autorizar no pide motivo (el servidor arma las razones); el riesgo alto se revisa con el pedido leído.
  if (!motivo && accion !== 'autorizar') throw new BadRequestException('Escribe el motivo: queda registrado con tu nombre.');
  if (motivo.length > MOTIVO_MAX) throw new BadRequestException(`El motivo pasa de ${MOTIVO_MAX} caracteres.`);
  return { sucursal: s, serie: n, folio: f, accion, motivo };
}

/**
 * `[CAU.8.4]` El motivo que queda al autorizar una persona (D25), y el candado del riesgo alto (D-H3, que reemplaza a
 * D27): con más de 120 días de vencido, sin motivo escrito no se autoriza. Si la persona escribió algo, eso se guarda
 * tal cual; si no, se guardan las razones de la regla en palabras. Las razones van siempre, además, en la foto de la
 * regla (`regla`). Puro: se prueba sin base.
 */
export function motivoAlAutorizar(p: Pick<PedidoPorAutorizar, 'resultado'>, nota: string): string {
  const riesgo = riesgoAlto(p.resultado);
  if (riesgo.length && !nota.trim()) {
    throw new BadRequestException(`Riesgo alto (${riesgo.join('; ')}): escribe el motivo para autorizar.`);
  }
  return nota.trim() || motivoDeAutorizacion(p.resultado);
}

/** Lo que vio la regla al decidir: va a la bitácora (`regla`), para poder explicar la decisión después. */
export function fotoDeLaRegla(p: PedidoPorAutorizar, data_as_of: string | null): Record<string, unknown> {
  return {
    decision: p.resultado.decision,
    motivos: p.resultado.motivos,
    numeros: {
      importe: p.importe, limite: p.limite, plazo_dias: p.plazo_dias, por_cobrar_kepler: p.por_cobrar_kepler,
      otros_pedidos: p.otros_pedidos, saldo_cartera: p.saldo_cartera,
    },
    pedido: { fecha: p.fecha, dias_esperando: p.dias_esperando, es_contado: p.es_contado, ruta_vecinal: p.ruta_vecinal },
    parametros: PARAMETROS_PROPUESTOS,
    data_as_of,
    // `[CAU.8.10]` Lo que habría hecho la autorización vigente (R1, en sombra), junto a lo que decidió la persona.
    vigente: p.vigente ?? null,
  };
}

/** La frase para la persona y el estado de la bitácora, de lo que contestó Kepler. Puro. */
export function desenlace(accion: AccionDecisionPedido, r: ResultadoEscrituraAutorizacion | null): { estado: EstadoDecisionPedido; mensaje: string; reintentable: boolean } {
  if (r == null) {
    return accion === 'rechazar'
      ? { estado: 'registrado', mensaje: 'Rechazado. El pedido sigue sin autorizar en Kepler y el motivo quedó registrado.', reintentable: false }
      : { estado: 'registrado', mensaje: 'Pasado a Dirección General con tu motivo.', reintentable: false };
  }
  const hecho = accion === 'autorizar' ? 'Autorizado en Kepler.' : 'Regresado a CREADO en Kepler.';
  const yaEstaba = accion === 'autorizar' ? 'Ya estaba autorizado en Kepler.' : 'Ya estaba en CREADO en Kepler.';
  switch (r.estado) {
    case 'escrito': return { estado: 'escrito', mensaje: hecho, reintentable: false };
    case 'ya_estaba': return { estado: 'ya_estaba', mensaje: yaEstaba, reintentable: false };
    case 'apagado': return { estado: 'apagado', mensaje: r.motivo, reintentable: false };
    case 'rechazado': return { estado: 'rechazado', mensaje: r.motivo, reintentable: r.reintentable };
  }
}

const esUnicaEnCurso = (err: unknown): boolean => {
  const e = err as { code?: string; constraint?: string; message?: string };
  return e?.code === '23505' && /ux_fin_oa_una_en_curso/.test(`${e.constraint ?? ''} ${e.message ?? ''}`);
};

@Injectable()
export class AutorizacionDecisionService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cartera: CustomerLedgerService,
    private readonly kepler: KeplerAutorizacionPedidoAdapter,
  ) {}

  private async hayTabla(trx: Knex.Transaction): Promise<boolean> {
    return (await trx.raw(`SELECT to_regclass('finance.order_authorizations') IS NOT NULL AS ok`)).rows[0]?.ok === true;
  }

  private async interruptorEncendido(trx: Knex.Transaction, sucursal: string): Promise<boolean> {
    const sw = (await trx.raw(
      `SELECT encendida FROM commercial.kepler_push_switch WHERE tenant_id = public.current_tenant_id() AND sucursal = ? AND tipo = ?`,
      [sucursal, TIPO])).rows[0];
    return sw?.encendida === true;
  }

  /** El pedido tal como lo ve la bandeja ahora (misma lectura, misma regla). `null` = ya no está CREADO en el ODS. */
  private async pedidoEnBandeja(trx: Knex.Transaction, tenantId: string, d: DecisionValidada): Promise<{ p: PedidoPorAutorizar; data_as_of: string | null } | null> {
    const fuente = await this.cartera.fuenteCartera(trx);
    const freshness = await this.cartera.freshness(trx, fuente);
    const b = armarBandeja(await leerBandeja(trx, tenantId, fuente.rel, d.sucursal, freshness, PARAMETROS_PROPUESTOS), PARAMETROS_PROPUESTOS);
    // `decididos` incluido a propósito: un pedido rechazado se puede volver a decidir (sigue CREADO en Kepler).
    const p = [...b.pendientes, ...b.aparte, ...b.contado, ...b.decididos].find((x) => x.serie === d.serie && x.folio.trim() === d.folio);
    return p ? { p, data_as_of: freshness.data_as_of ?? null } : null;
  }

  async decidir(sucursal: string, serie: string | number, folio: string, body: Partial<DecisionPedidoBody> | undefined, usuario?: string): Promise<ResultadoDecisionPedido> {
    const d = validarDecision(sucursal, serie, folio, body);
    if (!usuario) throw new BadRequestException('No sé quién decide: vuelve a iniciar sesión.');
    const tenantId = this.tenantCtx.requireTenantId();
    const escribe = d.accion === 'autorizar' || d.accion === 'regresar';

    // 1. Candados y la fila (antes de tocar Kepler).
    const id = await this.tk.run(async (trx) => {
      if (!(await this.hayTabla(trx))) throw new ConflictException('Falta aplicar la migración de GP.A.2.');
      if (escribe && !(await this.interruptorEncendido(trx, d.sucursal))) {
        throw new ConflictException('Autorizar desde la Suite está apagado en esta sucursal. Hazlo en Kepler › Autorización de Pedidos.');
      }
      await trx.raw(VENCER_PENDIENTES, [d.sucursal, d.serie, d.folio, PENDIENTE_VENCIDA_MIN]);

      let cliente: string; let importe: number; let regla: Record<string, unknown>; let motivo = d.motivo;
      if (d.accion === 'regresar') {
        const a = (await trx.raw(ULTIMA_AUTORIZACION, [d.sucursal, d.serie, d.folio])).rows[0];
        if (!a) throw new ConflictException('La Suite sólo regresa un pedido que ella autorizó y que no se ha regresado.');
        cliente = String(a.cliente_code); importe = Number(a.importe); regla = { regresa: a.id };
      } else {
        const v = await this.pedidoEnBandeja(trx, tenantId, d);
        if (!v) throw new NotFoundException('El pedido ya no espera autorización: en Kepler no está CREADO (o se canceló).');
        cliente = v.p.cliente; importe = v.p.importe; regla = fotoDeLaRegla(v.p, v.data_as_of);
        if (d.accion === 'autorizar') motivo = motivoAlAutorizar(v.p, d.motivo);
      }
      try {
        const r = await trx.raw(INSERTAR_DECISION, [
          d.sucursal, d.serie, d.folio, cliente, importe, d.accion, false, motivo, JSON.stringify(regla),
          escribe ? 'pendiente' : 'registrado', usuario, usuario,
        ]);
        return String(r.rows[0].id);
      } catch (err) {
        if (esUnicaEnCurso(err)) throw new ConflictException('Ese pedido se está escribiendo en Kepler en este momento; espera unos segundos.');
        throw err;
      }
    });

    if (!escribe) return { id, accion: d.accion, ...desenlace(d.accion, null) };

    // 2. Kepler (el adaptador nunca lanza: devuelve lo que pasó).
    const r = await this.kepler.escribir({ sucursal: d.sucursal, serie: d.serie, folio: d.folio, accion: d.accion === 'autorizar' ? 'autorizar' : 'regresar' });
    const fin = desenlace(d.accion, r);

    // 3. El resultado, en la fila.
    await this.tk.run((trx) => trx.raw(CERRAR_DECISION, [fin.estado, JSON.stringify(r), usuario, id]));
    return { id, accion: d.accion, ...fin };
  }

  /**
   * `[GP.A.3.b]` **Autorizar sin una persona.** Mismo camino que `decidir`: la misma bitácora, el mismo
   * adaptador, la misma forma de cerrar la fila. Lo único distinto es quién lo pidió — y eso queda
   * escrito en la columna que existe para decirlo (`automatica = true`, `created_by = 'carril-automatico'`).
   *
   * ⛔ **No se confía en el plan: se vuelve a leer y se vuelve a decidir.** Entre que el carril planeó y
   * esta llamada escribe pueden pasar segundos en los que el cliente cargó otro pedido o venció una
   * factura. Si al releer la regla ya **no** dice `autorizar`, aquí no se escribe nada. Es la diferencia
   * entre ejecutar una decisión y ejecutar un recuerdo de una decisión.
   *
   * ⛔ **Y no se repite.** El ODS tarda en reflejar el `c11 = 'AUTORIZADO'` que acabamos de escribir, así
   * que la pasada siguiente (30 s después) vuelve a ver el pedido CREADO. Sin este candado, el mismo
   * pedido dejaría una fila y un aviso en cada pasada hasta que la ingesta alcanzara. El candado es la
   * bitácora, no el ODS: si ya hay una autorización nuestra vigente, esto devuelve `ya_estaba` sin tocar
   * nada. (El adaptador también es idempotente contra Kepler; son dos candados distintos y hacen falta
   * los dos: uno cuida al ERP, el otro cuida a la bitácora y al aviso.)
   */
  async autorizarAutomatico(sucursal: string, serie: number, folio: string): Promise<ResultadoAutomatico> {
    const d = validarDecision(sucursal, serie, folio, { accion: 'autorizar', motivo: MOTIVO_AUTOMATICO });
    const tenantId = this.tenantCtx.requireTenantId();

    const previo = await this.tk.run(async (trx) => {
      if (!(await this.hayTabla(trx))) throw new ConflictException('Falta aplicar la migración de GP.A.2.');
      if (!(await this.interruptorEncendido(trx, d.sucursal))) {
        return { corte: 'apagado' as const, motivo: 'el interruptor de autorización está apagado en esta sucursal' };
      }
      await trx.raw(VENCER_PENDIENTES, [d.sucursal, d.serie, d.folio, PENDIENTE_VENCIDA_MIN]);
      if ((await trx.raw(ULTIMA_AUTORIZACION, [d.sucursal, d.serie, d.folio])).rows[0]) {
        return { corte: 'ya_estaba' as const, motivo: 'la Suite ya lo había autorizado y no se ha regresado' };
      }
      const v = await this.pedidoEnBandeja(trx, tenantId, d);
      if (!v) return { corte: 'se_movio' as const, motivo: 'ya no espera autorización: en Kepler no está CREADO (o se canceló)' };
      if (v.p.resultado.decision !== 'autorizar') {
        // No es un error: es la regla diciendo que no, con lo que ve AHORA. Se declara y se sale.
        const porque = v.p.resultado.motivos.map((m) => m.texto).join('; ') || 'la regla ya no lo manda autorizar';
        return { corte: 'la_regla_dijo_no' as const, motivo: porque };
      }
      try {
        const r = await trx.raw(INSERTAR_DECISION, [
          d.sucursal, d.serie, d.folio, v.p.cliente, v.p.importe, 'autorizar', true, d.motivo,
          JSON.stringify(fotoDeLaRegla(v.p, v.data_as_of)), 'pendiente', AUTOR_AUTOMATICO, AUTOR_AUTOMATICO,
        ]);
        return { corte: null, id: String(r.rows[0].id), pedido: v.p };
      } catch (err) {
        // Otro proceso (o la misma pasada encimada) lo está escribiendo: no es nuestro.
        if (esUnicaEnCurso(err)) return { corte: 'en_curso' as const, motivo: 'otro proceso lo está escribiendo en este momento' };
        throw err;
      }
    });

    if (previo.corte) return { escrito: false, motivo: previo.motivo, corte: previo.corte };

    const r = await this.kepler.escribir({ sucursal: d.sucursal, serie: d.serie, folio: d.folio, accion: 'autorizar' });
    const fin = desenlace('autorizar', r);
    await this.tk.run((trx) => trx.raw(CERRAR_DECISION, [fin.estado, JSON.stringify(r), AUTOR_AUTOMATICO, previo.id]));
    return {
      escrito: fin.estado === 'escrito' || fin.estado === 'ya_estaba',
      motivo: fin.mensaje,
      corte: null,
      id: previo.id,
      estado: fin.estado,
      pedido: previo.pedido,
    };
  }
}

/** Quién figura como autor de una decisión que no tomó una persona. Se escribe, no se finge un usuario. */
export const AUTOR_AUTOMATICO = 'carril-automatico';

/** El motivo que queda en la bitácora. Lo lee una persona, así que dice la razón, no el nombre del módulo. */
export const MOTIVO_AUTOMATICO = 'Autorizado por la Suite: el cliente cumple todas las condiciones de crédito.';

/** Por qué una autorización automática NO se escribió. `null` = sí se intentó contra Kepler. */
export type CorteAutomatico = 'apagado' | 'ya_estaba' | 'se_movio' | 'la_regla_dijo_no' | 'en_curso';

export interface ResultadoAutomatico {
  escrito: boolean;
  motivo: string;
  corte: CorteAutomatico | null;
  id?: string;
  estado?: EstadoDecisionPedido;
  pedido?: PedidoPorAutorizar;
}
