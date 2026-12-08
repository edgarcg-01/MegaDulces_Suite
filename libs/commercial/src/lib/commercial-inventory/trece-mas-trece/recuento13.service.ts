/**
 * ⭐⭐ `[ICR.13+13.O6.C2]` Las acciones de RECUENTO del 13+13, y lo que el supervisor ve del motor.
 *
 * El contador no pasa por aquí: su captura y sus anaqueles siguen en `inventory-count.service.ts` y en la cola de
 * racks, y el motor (`reconciliador.ts`) corre DESPUÉS de lo suyo sin poder frenarlo. Aquí entra quien recuenta:
 * el recontador de fuera (dirigido, búsqueda, muestra, escalamiento, anaquel, barrido) y el supervisor del folio
 * (tercer conteo).
 *
 * ── La regla de forma ───────────────────────────────────────────────────────────────────────────────────────
 *
 * ⛔ **Cada acción pasa primero por el comando del MODELO, y sólo si el modelo la acepta se escribe.** Las reglas
 * (5: quien contó no recuenta; 6: quien vio el teórico no recuenta; el tercer conteo es de un supervisor; una
 * cantidad es un entero ≥ 0; un nivel es del anaquel) viven en `modelo.ts` y en ningún otro lado. Este servicio
 * reconstruye el folio desde la base (`reconstruir13`), le pide al modelo `tomar` / `recontar` / `buscar` /
 * `barrer`, y si el modelo dice `Rechazo`, contesta 409 con su código y no toca la base. Dos implementaciones de
 * las reglas serían dos verdades; la que escribe es la del modelo.
 *
 * ── Lo que NO devuelve ──────────────────────────────────────────────────────────────────────────────────────
 *
 * ⛔ Ninguna respuesta de recuento trae el teórico, el primer conteo, la cantidad de otro, ni de quién es la muestra:
 * quien recuenta no vio nada de eso (regla 6) y su número vale porque es independiente. Tampoco dice si el recuento
 * «coincidió»: eso también es información del primer conteo. El estado del supervisor dice cuántas tareas hay y quién
 * las tiene, sin cantidades; el teórico de un producto sólo sale por `teorico()`, que deja su huella en
 * `inventory_count_book_views` ANTES de devolverlo, porque esa huella es lo que el modelo usa para la regla 6.
 *
 * ── Concurrencia ────────────────────────────────────────────────────────────────────────────────────────────
 *
 * Todo pasa bajo el candado del folio (`candado13`, el mismo del motor). Las horas se toman con
 * `clock_timestamp()` DESPUÉS del candado: con `now()` (inicio de la transacción) una acción que esperó el candado
 * quedaría registrada antes que la que la hizo esperar (hallazgo C1-6).
 */
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { Rechazo, type EstadoActa, type TipoTarea } from './modelo';
import { candado13, diagnosticar13, reconciliar13, reconstruir13 } from './reconciliador';
import { LISTAS_13, llaveDeFila } from './entradas-de-la-base';
import { METODO_13_13 } from './metodo';
import { MISMO_RACK, NIVEL_ACTIVO } from '../niveles-del-rack';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Los estados en que un folio todavía se cuenta (los mismos de los guards). */
const CONTABLES = ['counting', 'review'];
/** Las tareas que una persona toma. `barrido_hallazgo` es el renglón de un barrido, no una tarea. */
const TOMABLES = LISTAS_13.filter((x) => x !== 'barrido_hallazgo') as string[];

/** Código estable del 409 cuando el folio no es 13+13. */
export const NO_ES_13_13 = 'NO_ES_13_13';
/** Código estable del 409 cuando el folio ya no se cuenta. */
export const FOLIO_NO_SE_CUENTA = 'FOLIO_NO_SE_CUENTA';
/** `[ICR.13+13.O6.C2]` Deuda con nombre: el barrido todavía no da de alta un producto que no está en el folio. */
export const PRODUCTO_FUERA_DEL_FOLIO = 'PRODUCTO_FUERA_DEL_FOLIO';
/** `[ICR.13+13.F]` Los códigos de la firma del acta (409 salvo `NO_PUEDE_FIRMAR`, que es 403). */
export const CODIGOS_FIRMA_13 = {
  noPuede: 'NO_PUEDE_FIRMAR',
  noCumple: 'ACTA_NO_CUMPLE',
  motor: 'MOTOR_NO_AL_DIA',
  yaFirmada: 'ACTA_YA_FIRMADA',
} as const;

/**
 * `[ICR.13+13.F]` La firma del acta 13+13, como la ve el panel. `puede_firmar` lo calcula el servidor para QUIEN
 * pregunta (capitán del folio o clave de Dirección) y sólo con el folio contándose; el porqué va en `motivo`.
 */
export interface Firma13 {
  firmada: boolean;
  firmado_por: string | null;
  firmado_en: string | null;
  /** Con qué derecho firmó: `capitan` del folio o `direccion` (la clave). */
  como: 'capitan' | 'direccion' | null;
  puede_firmar: boolean;
  /** Por qué quien pregunta no puede firmar todavía (o nunca). `null` si puede o si ya está firmada. */
  motivo: string | null;
  /** Quién es el capitán, para decir a quién buscar. */
  capitan: string | null;
}

/** Lo que la pantalla del recontador muestra de una tarea. ⛔ Sin cantidades de nadie. */
export interface TareaCiega13 {
  tarea_id: string;
  tipo: TipoTarea;
  /** Qué captura pide para cerrarla. */
  pide: 'cantidad' | 'encontrado' | 'vistos';
  /**
   * `unidad` (`[ICR.13+13.O6.C3]`): la del renglón del libro, en la que se pide el número. No es un secreto —es la
   * unidad, no la cantidad— y sin ella la pantalla preguntaría «¿cuántas?» sin decir de qué.
   */
  producto: { item_id: string; product_id: string | null; sku: string | null; nombre: string | null; unidad: string | null } | null;
  anaquel: { id: string; codigo: string | null } | null;
  nivel: { id: string; codigo: string | null } | null;
  /** Dirigido y tercer conteo: los anaqueles donde alguien anotó el producto (ahí se recuenta). */
  donde_se_anoto: { id: string; codigo: string | null }[];
  /**
   * `[ICR.13+13.O5]` (hallazgo O7-10) Los anaqueles donde un BARRIDO vio el producto y nadie lo había anotado. Sin
   * esto la tarea mandaba sólo a donde se anotó en el primer conteo: quien recontaba confirmaba esa parte y lo que
   * el barrido había visto se volvía a perder. No repite los de `donde_se_anoto`. ⛔ Sin cantidades.
   */
  donde_lo_vio_el_barrido: { id: string; codigo: string | null }[];
  /** Barrido: los niveles del anaquel, para anotar en cuál se vio cada cosa. */
  niveles: { id: string; codigo: string | null }[];
  tomada_desde: string | null;
}

/** `[ICR.13+13.O6.C3]` Un folio 13+13 donde la persona recuenta. ⛔ Sin cantidades. */
export interface FolioDondeRecuento {
  id: string;
  folio: string;
  status: string;
  /** El NOMBRE de la sucursal, nunca su código. */
  sucursal: string | null;
  es_prueba: boolean;
  papeles: ('recounter' | 'supervisor')[];
}

export interface Siguiente13 {
  estado: 'asignada' | 'ya_era_tuya' | 'sin_tareas';
  tarea: TareaCiega13 | null;
  /** Sin tareas: por qué ninguna de las pendientes puede ser tuya, en palabras. */
  motivo: string | null;
  /** Cuántas pendientes rechazó el modelo para esta persona, por código. */
  rechazos: Record<string, number>;
}

export interface HacerRecuento13Dto {
  /** Dirigido, tercer conteo, muestra, escalamiento, anaquel, recuento completo: cuántas piezas contaste. */
  cantidad?: number;
  /** Búsqueda: cuántas encontraste (0 si no apareció). */
  encontrado?: number;
  /** Barrido: lo que viste en el anaquel, nivel por nivel. */
  vistos?: { bin_id: string; product_id: string; cantidad: number }[];
}

export interface Hecho13 {
  hecho: { tarea_id: string; tipo: TipoTarea };
  /** ⛔ Si el motor no pudo correr después del recuento, se dice: `NO_MEDIDO`, nunca «al día». */
  motor: 'al_dia' | 'NO_MEDIDO';
  siguiente: Siguiente13;
}

export interface Estado13 {
  folio: { id: string; folio: string; status: string; sucursal: string | null; es_prueba: boolean };
  pausa: { hasta: string; motivo: string | null } | null;
  acta: EstadoActa;
  /** `[ICR.13+13.F]` La firma del acta (D-FIRMA: capitán del folio o Dirección). */
  firma: Firma13;
  veredictos: { user_id: string; nombre: string | null; ronda: 1 | 2; errores: number; veredicto: string }[];
  /**
   * `[ICR.13+13.RC]` Quien contó poco y el supervisor PUEDE mandar a «Recontar todo lo suyo» (vacío en los folios con
   * el recuento automático). `renglones` es cuántos anotó; `hasta`, el tope del folio.
   */
  recuento_completo: { hasta: number; automatico: boolean; elegibles: { user_id: string; nombre: string | null; renglones: number }[] };
  /** Tareas por tipo y estado (sin `barrido_hallazgo`, que son renglones de un barrido). */
  tareas: { tipo: string; pendiente: number; tomada: number; hecha: number; cancelada: number }[];
  tomadas: { tarea_id: string; tipo: string; user_id: string; nombre: string | null; desde: string | null }[];
  /** `renglones`: cuántos anotó en su conteo; 0 = terminó sin anotar ningún producto (`[ICR.13+13.SIM]`). */
  contadores: { user_id: string; nombre: string | null; termino: string | null; renglones: number }[];
  recontadores: { user_id: string; nombre: string | null }[];
  /** `[ICR.13+13.O6.C3]` Quién hace el tercer conteo: la pantalla ofrece «Hacer un tercer conteo» sólo a ellos. */
  supervisores: { user_id: string; nombre: string | null }[];
  /** ⭐ Lo que el modelo pide y la base no tiene (o al revés). Distinto de cero = el motor no corrió tras la última acción. */
  motor: { al_dia: boolean; faltan: number; sobran: number };
  inconsistencias: { codigo: string; motivo: string; entrada: string; ref: string | null }[];
  no_modelado: string[];
  /** ⛔ Sin cantidades: el supervisor puede hacer un tercer conteo y no debe ver el primero (regla 6). */
  capturas_vs_count_1: { renglones: number; no_cuadran: string[] };
}

export interface Teorico13 {
  product_id: string;
  renglones: { item_id: string; sku: string | null; esperado: number; unidad: string | null }[];
  /** Lo que ver el teórico le cambia a quien lo vio (regla 6). */
  aviso: string;
  /** Tareas que la persona tenía tomadas de ese producto y se devolvieron a la fila. */
  soltadas: number;
}

const MENSAJES: Record<string, string> = {
  TAREA_NO_DISPONIBLE: 'Esa tarea ya la tomó alguien más.',
  NO_ES_RECONTADOR: 'No eres recontador de este inventario.',
  NO_ES_SUPERVISOR: 'El tercer conteo lo hace un supervisor del folio.',
  RECONTADOR_YA_LO_CONTO: 'Tú contaste eso: lo recuenta otra persona.',
  RECONTADOR_VIO_EL_TEORICO: 'Viste el teórico de ese producto: ya no puedes recontarlo.',
  TAREA_NO_ES_TUYA: 'Esa tarea no está tomada por ti.',
  TAREA_CANCELADA: 'Esa tarea ya no hace falta: se canceló. Pide la siguiente.',
  TAREA_DE_OTRO_TIPO: 'Esa tarea pide otra captura.',
  CANTIDAD_INVALIDA: 'La cantidad tiene que ser un número entero, de 0 en adelante (en el barrido, de 1 en adelante).',
  NIVEL_DESCONOCIDO: 'Ese nivel no es de este anaquel.',
  EL_MODELO_NO_LA_PIDE: 'ya no hace falta',
  // `[ICR.13+13.RC]` La orden de recontar todo lo de quien contó poco.
  NO_ES_SUPERVISOR_DEL_FOLIO: 'Eso lo decide un supervisor de este inventario.',
  RECUENTO_COMPLETO_AUTOMATICO: 'En este inventario a quien contó poco ya se le recuenta todo solo.',
  NO_HA_TERMINADO: 'Esa persona sigue contando: primero tiene que terminar.',
  SIN_RENGLONES: 'Esa persona no anotó nada.',
  CONTO_MAS_DEL_TOPE: 'Esa persona contó más renglones de los que se recuentan completos: lleva su muestra.',
  YA_SE_RECUENTA_TODO: 'Ya se ordenó recontar todo lo de esa persona.',
  YA_ESCALADO: 'Esa persona ya escaló: todo lo suyo ya se recuenta.',
  NADA_QUE_RECONTAR: 'Todo lo de esa persona ya se recontó en su muestra.',
  SIN_ASIGNACION_DE_CONTADOR: 'Esa persona contó sin estar en el equipo como contador: agrégala en «Quién cuenta» y vuelve a intentarlo.',
};
/** Los rechazos que son un dato mal escrito (400), no un conflicto con el estado del folio (409). */
const DE_DATO = new Set(['CANTIDAD_INVALIDA', 'NIVEL_DESCONOCIDO']);

function rechazoHttp(codigo: string, detalle?: string): Error {
  const cuerpo = { code: codigo, message: MENSAJES[codigo] ?? detalle ?? codigo };
  return DE_DATO.has(codigo)
    ? new BadRequestException({ statusCode: 400, error: 'Bad Request', ...cuerpo })
    : new ConflictException({ statusCode: 409, error: 'Conflict', ...cuerpo });
}

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : (v instanceof Date ? v : new Date(v)).toISOString());
const ms = (v: Date | string): number => (v instanceof Date ? v.getTime() : new Date(v).getTime());

@Injectable()
export class Recuento13Service {
  private readonly logger = new Logger(Recuento13Service.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    /**
     * `[ICR.13+13.O6.C3]` Sólo para la UNIDAD de la tarea, con el mismo resolvedor que el conteo (`unidadesDeConteo`:
     * la ficha de Kepler de la sucursal primero). Es la unidad del teórico y del primer conteo, o sea en la que el
     * modelo compara. `@Optional`: sin él la tarea dice `unidad: null` y la pantalla lo declara, nunca la inventa.
     */
    // ⛔ `@Inject` explícito (#414): el token no depende de `design:paramtypes`, que vitest no emite y nadie vería fallar.
    @Optional() @Inject(InventoryCountService) private readonly conteo?: InventoryCountService,
  ) {}

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario; un recuento sin quién no vale.');
    return uid;
  }

  /** El folio, si es 13+13 (y, si se pide, si todavía se cuenta). */
  private async folio13(trx: Knex.Transaction, countId: string, contable: boolean): Promise<{ id: string; folio: string; tenant_id: string; status: string; warehouse_id: string | null; paused_until: Date | null; paused_reason: string | null }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const f = await trx('commercial.inventory_counts').where({ id: countId }).first('id', 'folio', 'tenant_id', 'status', 'method', 'warehouse_id', 'paused_until', 'paused_reason');
    if (!f) throw new NotFoundException('Folio no encontrado');
    if (f.method !== METODO_13_13) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: NO_ES_13_13, message: `El folio ${f.folio} no es un inventario 13+13.` });
    if (contable && !CONTABLES.includes(f.status))
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: FOLIO_NO_SE_CUENTA, message: `El folio ${f.folio} ya no se está contando (${f.status}).` });
    return f;
  }

  /**
   * `[ICR.13+13.O6.C3]` La unidad NATIVA de un producto del folio: la del teórico y del primer conteo, o sea en la
   * que el modelo compara. Sale del mismo resolvedor que el conteo (`unidadesDeConteo`: la ficha de Kepler de la
   * sucursal primero). ⛔ `unit_label` del renglón no sirve: en un folio total se guarda NULL.
   * En su punto de guardado: si la lectura falla, la transacción de quien llama sigue viva y la unidad sale null
   * (la pantalla lo declara; nunca la inventa).
   */
  private async unidadNativa(trx: Knex.Transaction, productId: string | null, sku: string | null, warehouseId: string | null): Promise<string | null> {
    if (!this.conteo) return null;
    const u = await trx.transaction((sp) => this.conteo!.unidadesDeConteo(sp as never, productId, sku, warehouseId)).catch(() => null);
    return u?.nativa?.unit ?? null;
  }

  // ── Recontador y supervisor ───────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.13+13.O6.C3]` Los folios 13+13 que todavía se cuentan y en los que la persona recuenta: recontador de fuera o
   * supervisor del folio (tercer conteo). Sin cantidades. Lo pide la pantalla «Recontar» para saber a qué folio entrar.
   */
  async misFolios(): Promise<FolioDondeRecuento[]> {
    const uid = this.userId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      const filas = (
        await trx.raw(
          `SELECT c.id, c.folio, c.status, w.name AS sucursal,
                  COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba,
                  array_agg(DISTINCT a.assignment_role ORDER BY a.assignment_role) AS papeles
             FROM commercial.inventory_count_assignments a
             JOIN commercial.inventory_counts c ON c.id = a.count_id
             LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
            WHERE a.user_id = ? AND a.assignment_role IN ('recounter', 'supervisor')
              AND c.status IN ('counting', 'review')
              AND to_jsonb(c)->>'method' = ?
            GROUP BY c.id, c.folio, c.status, w.name, c.created_at
            ORDER BY c.created_at DESC`,
          [uid, METODO_13_13],
        )
      ).rows as { id: string; folio: string; status: string; sucursal: string | null; es_prueba: boolean; papeles: string[] }[];
      return filas.map((f) => ({
        id: f.id,
        folio: f.folio,
        status: f.status,
        sucursal: f.sucursal,
        es_prueba: f.es_prueba === true,
        papeles: (f.papeles ?? []) as FolioDondeRecuento['papeles'],
      }));
    });
  }

  /** Dame la siguiente tarea de recuento que puedo hacer (la tomo). Si ya traigo una, me devuelve ésa. */
  async siguiente(countId: string): Promise<Siguiente13> {
    const uid = this.userId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      return this.siguienteEn(trx, countId, uid);
    });
  }

  private async siguienteEn(trx: Knex.Transaction, countId: string, uid: string): Promise<Siguiente13> {
    const mia = await trx('commercial.inventory_count_recounts')
      .where({ count_id: countId, status: 'tomada', taken_by: uid })
      .whereIn('list', TOMABLES)
      .orderBy([{ column: 'taken_at' }, { column: 'id' }])
      .first('id');
    if (mia) return { estado: 'ya_era_tuya', tarea: await this.describir(trx, countId, mia.id), motivo: null, rechazos: {} };

    const { l, a, r } = await reconstruir13(trx, countId);
    // FIFO: la más vieja primero, en el orden que da la base (`orden`: con microsegundos; en JS empataban las de una
    // misma tanda y decidía el id). El modelo decide si ESTA persona puede tomarla.
    const pendientes = l.tareas.filter((f) => f.status === 'pendiente' && TOMABLES.includes(f.list)).sort((x, y) => x.orden - y.orden);
    const rechazos: Record<string, number> = {};
    const contar = (c: string) => (rechazos[c] = (rechazos[c] ?? 0) + 1);
    for (const f of pendientes) {
      const k = llaveDeFila(f, a.anaquelDeNivel);
      const t = k ? r.folio.tareaVivaPorLlave(k) : null;
      if (!t || t.estado !== 'pendiente') {
        contar('EL_MODELO_NO_LA_PIDE');
        continue;
      }
      try {
        r.folio.tomar(uid, t.id);
      } catch (e) {
        if (e instanceof Rechazo) {
          contar(e.codigo);
          continue;
        }
        throw e;
      }
      const n = await trx('commercial.inventory_count_recounts')
        .where({ id: f.id, count_id: countId, status: 'pendiente' })
        .update({ status: 'tomada', taken_by: uid, taken_at: trx.raw('clock_timestamp()'), updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      // Bajo el candado nadie más la toma: si no se actualizó, la base y la lectura de hace un instante no cuadran.
      if (n !== 1) throw new Error(`[ICR.13+13] la tarea ${f.id} dejó de estar pendiente bajo el candado del folio`);
      return { estado: 'asignada', tarea: await this.describir(trx, countId, f.id), motivo: null, rechazos };
    }
    const esSupervisor = l.roles.some((x) => x.rol === 'supervisor' && x.user_id === uid);
    return { estado: 'sin_tareas', tarea: null, motivo: motivoSinTareas(pendientes.length, rechazos, esSupervisor), rechazos };
  }

  /** Hice el recuento de la tarea que tengo tomada. El modelo lo acepta o lo rechaza ANTES de escribir. */
  async hacer(countId: string, tareaId: string, dto: HacerRecuento13Dto): Promise<Hecho13> {
    const uid = this.userId();
    if (!UUID.test(tareaId)) throw new BadRequestException('tarea_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const fila = await trx('commercial.inventory_count_recounts').where({ id: tareaId, count_id: countId }).first('id', 'list', 'status', 'taken_by', 'aisle_id');
      if (!fila || !TOMABLES.includes(fila.list)) throw new NotFoundException('Esa tarea no existe en este folio.');
      // `[ICR.13+13.O4]` El motor puede cancelar una tarea que alguien trae tomada (el 2.º error de una muestra cancela
      // lo que faltaba de ella). Se dice con su código: la pantalla la retira y pide la siguiente. Antes contestaba
      // «no está tomada por ti» y la persona no podía ni hacerla ni soltarla. Lo encontró el simulador de piso.
      if (fila.status === 'cancelada') throw rechazoHttp('TAREA_CANCELADA');
      if (fila.status !== 'tomada' || fila.taken_by !== uid) throw rechazoHttp('TAREA_NO_ES_TUYA');

      const { l, a, r } = await reconstruir13(trx, countId);
      const idModelo = r.tareaDe.get(tareaId);
      if (!idModelo)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'TAREA_SIN_TOMAR', message: 'El motor no reconoce que tomaste esa tarea. Avisa a tu supervisor (lo ve en el estado del folio).' });

      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      const hecha = { status: 'hecha', recounted_by: uid, recounted_at: ahora, updated_at: ahora, updated_by: uid };
      const tipo = fila.list as TipoTarea;
      try {
        if (tipo === 'busqueda') {
          const n = numero(dto.encontrado, 'encontrado');
          r.folio.buscar(uid, idModelo, n);
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update({ ...hecha, quantity: n });
        } else if (tipo === 'barrido') {
          const vistos = this.vistosDelBarrido(dto.vistos, fila.aisle_id, a.anaquelDeNivel, l.items);
          r.folio.barrer(uid, idModelo, vistos.map((v) => ({ nivel: v.bin_id, sku: v.item_id, cantidad: v.cantidad })));
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update(hecha);
          if (vistos.length)
            await trx('commercial.inventory_count_recounts').insert(
              vistos.map((v) => ({
                tenant_id: folio.tenant_id,
                count_id: countId,
                list: 'barrido_hallazgo',
                parent_id: tareaId,
                item_id: v.item_id,
                product_id: v.product_id,
                bin_id: v.bin_id,
                aisle_id: fila.aisle_id,
                quantity: v.cantidad,
                ...hecha,
                created_by: uid,
                created_at: ahora,
              })),
            );
        } else {
          const n = numero(dto.cantidad, 'cantidad');
          r.folio.recontar(uid, idModelo, n, a.minuto(ahora));
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update({ ...hecha, quantity: n });
        }
      } catch (e) {
        if (e instanceof Rechazo) throw rechazoHttp(e.codigo, e.message);
        throw e;
      }

      // El motor: lo que este recuento decidió (un tercer conteo, un escalamiento, un barrido) entra a la base ya.
      // En su propio punto de guardado: si falla, el recuento queda y se dice NO_MEDIDO; la siguiente acción lo reintenta.
      let motor: Hecho13['motor'] = 'al_dia';
      try {
        await trx.transaction((sp) => reconciliar13(sp, countId, uid));
      } catch (e) {
        motor = 'NO_MEDIDO';
        this.logger.error(`[ICR.13+13] NO MEDIDO: el motor falló después del recuento ${tareaId} del folio ${countId}: ${(e as Error).message}. El recuento quedó; la siguiente acción lo reintenta.`);
      }
      // ⭐ Mínimos clics: en la misma respuesta, la siguiente tarea (ya tomada a su nombre).
      const siguiente = await this.siguienteEn(trx, countId, uid);
      return { hecho: { tarea_id: tareaId, tipo }, motor, siguiente };
    });
  }

  /**
   * `[ICR.13+13.RC]` El supervisor del folio ordena recontar TODO lo de un contador que contó poco (Edgar, 2026-12-07:
   * «es decisión del supervisor»). Como cada acción: el modelo decide primero; sólo si acepta se escribe la orden
   * (quién y cuándo, en la asignación de ese contador), y el motor corre en su propio punto de guardado.
   */
  async ordenarRecuentoCompleto(countId: string, personaId: string): Promise<{ ordenado: true; user_id: string; motor: Hecho13['motor'] }> {
    const uid = this.userId();
    if (!UUID.test(personaId ?? '')) throw new BadRequestException('user_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const sup = await trx('commercial.inventory_count_assignments').where({ count_id: countId, user_id: uid, assignment_role: 'supervisor' }).first('user_id');
      if (!sup) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'NO_ES_SUPERVISOR_DEL_FOLIO', message: MENSAJES['NO_ES_SUPERVISOR_DEL_FOLIO'] });
      const { a, r } = await reconstruir13(trx, countId);
      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      try {
        r.folio.ordenarRecuentoCompleto(personaId, uid, a.minuto(ahora));
      } catch (e) {
        if (e instanceof Rechazo) throw rechazoHttp(e.codigo, e.message);
        throw e;
      }
      const n = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, user_id: personaId, assignment_role: 'counter' })
        .whereNull('full_recount_ordered_at')
        .update({ full_recount_ordered_by: uid, full_recount_ordered_at: ahora });
      if (!n) throw rechazoHttp('SIN_ASIGNACION_DE_CONTADOR');
      let motor: Hecho13['motor'] = 'al_dia';
      try {
        await trx.transaction((sp) => reconciliar13(sp, countId, uid));
      } catch (e) {
        motor = 'NO_MEDIDO';
        this.logger.error(`[ICR.13+13] NO MEDIDO: el motor falló después de ordenar el recuento completo de ${personaId} en el folio ${countId}: ${(e as Error).message}. La orden quedó; la siguiente acción lo reintenta.`);
      }
      return { ordenado: true, user_id: personaId, motor };
    });
  }

  /** Devolver a la fila una tarea tomada (la mía, o la de cualquiera si soy supervisor del folio). */
  async soltar(countId: string, tareaId: string): Promise<{ soltada: true; tarea_id: string }> {
    const uid = this.userId();
    if (!UUID.test(tareaId)) throw new BadRequestException('tarea_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const fila = await trx('commercial.inventory_count_recounts').where({ id: tareaId, count_id: countId }).first('id', 'list', 'status', 'taken_by');
      if (!fila || !TOMABLES.includes(fila.list)) throw new NotFoundException('Esa tarea no existe en este folio.');
      if (fila.status === 'cancelada') throw rechazoHttp('TAREA_CANCELADA');
      if (fila.status !== 'tomada') throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'TAREA_NO_TOMADA', message: 'Esa tarea no está tomada por nadie.' });
      if (fila.taken_by !== uid) {
        const sup = await trx('commercial.inventory_count_assignments').where({ count_id: countId, user_id: uid, assignment_role: 'supervisor' }).first('user_id');
        if (!sup) throw rechazoHttp('TAREA_NO_ES_TUYA');
      }
      await trx('commercial.inventory_count_recounts')
        .where({ id: tareaId, status: 'tomada' })
        .update({ status: 'pendiente', taken_by: null, taken_at: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      return { soltada: true, tarea_id: tareaId };
    });
  }

  // ── Supervisor ────────────────────────────────────────────────────────────────────────────────────────────

  /** Cómo va el 13+13: veredictos, tareas, quién trae qué, acta y lo que el motor no pudo reconstruir. Sin cantidades. */
  async estado(countId: string, tieneClaveDeFirma = false): Promise<Estado13> {
    const uid = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'compartido');
      const rec = await reconstruir13(trx, countId);
      const { l, r } = rec;
      const d = diagnosticar13(rec);
      const ids = [...new Set([...l.roles.map((x) => x.user_id), ...l.tareas.map((t) => t.taken_by).filter((x): x is string => !!x)])];
      const nombres = new Map<string, string | null>(
        ids.length ? ((await trx('identity.users').whereIn('id', ids).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]).map((u) => [u.id, u.nombre ?? u.username]) : [],
      );
      const nombre = (id: string) => nombres.get(id) ?? null;

      const porTipo = new Map<string, Estado13['tareas'][number]>();
      for (const t of l.tareas) {
        if (!TOMABLES.includes(t.list)) continue;
        const fila = porTipo.get(t.list) ?? { tipo: t.list, pendiente: 0, tomada: 0, hecha: 0, cancelada: 0 };
        if (t.status === 'pendiente' || t.status === 'tomada' || t.status === 'hecha' || t.status === 'cancelada') fila[t.status]++;
        porTipo.set(t.list, fila);
      }
      // `[EA-C2]` El acta con el anaquel por su código y la persona por su nombre (los ids sólo viven en el modelo).
      const acta = r.folio.acta();
      const idsActa = idsDelActa(acta);
      const nombresDelActa = new Map<string, string | null>(idsActa.filter((id) => nombres.has(id)).map((id) => [id, nombre(id)]));
      const faltan = idsActa.filter((id) => !nombres.has(id));
      if (faltan.length) {
        const racks = (await trx('commercial.v_warehouse_racks').whereIn('id', faltan).select('id', 'code')) as { id: string; code: string | null }[];
        for (const x of racks) nombresDelActa.set(x.id, x.code);
        const sinRack = faltan.filter((id) => !nombresDelActa.has(id));
        if (sinRack.length) for (const u of (await trx('identity.users').whereIn('id', sinRack).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]) nombresDelActa.set(u.id, u.nombre ?? u.username);
      }
      const pausada = folio.paused_until && ms(folio.paused_until) > Date.now();
      // `[ICR.13+13.O6.C3]` Para el encabezado de la pantalla: la sucursal por su nombre y si es el folio de prueba.
      const cab = (await trx('commercial.inventory_counts as c')
        .leftJoin('commercial.warehouses as w', 'w.id', 'c.warehouse_id')
        .where('c.id', countId)
        .first('w.name as sucursal', 'c.es_prueba')) as { sucursal: string | null; es_prueba: boolean | null } | undefined;
      return {
        folio: { id: folio.id, folio: folio.folio, status: folio.status, sucursal: cab?.sucursal ?? null, es_prueba: cab?.es_prueba === true },
        pausa: pausada ? { hasta: iso(folio.paused_until)!, motivo: folio.paused_reason } : null,
        acta: actaLegible(acta, nombresDelActa),
        firma: await this.leerFirma(trx, countId, folio.status, uid, tieneClaveDeFirma, acta.cumple, d.faltan.length === 0 && d.sobran.length === 0),
        veredictos: r.folio.veredictos().map((v) => ({ user_id: v.persona, nombre: nombre(v.persona), ronda: v.ronda, errores: v.errores, veredicto: v.veredicto })),
        recuento_completo: {
          hasta: rec.a.cfg.parametros!.recuento_completo_hasta,
          automatico: rec.a.cfg.parametros!.recuento_completo_automatico === 1,
          elegibles: r.folio.elegiblesParaRecuentoCompleto().map((x) => ({ user_id: x.persona, nombre: nombre(x.persona), renglones: x.renglones })),
        },
        tareas: [...porTipo.values()].sort((x, y) => (x.tipo < y.tipo ? -1 : 1)),
        tomadas: l.tareas
          .filter((t) => t.status === 'tomada' && TOMABLES.includes(t.list))
          .map((t) => ({ tarea_id: t.id, tipo: t.list, user_id: t.taken_by!, nombre: nombre(t.taken_by!), desde: iso(t.taken_at) })),
        contadores: l.roles
          .filter((x) => x.rol === 'counter')
          .map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id), termino: iso(x.work_finished_at), renglones: r.folio.renglonesDeLaPersona(x.user_id) })),
        recontadores: l.roles.filter((x) => x.rol === 'recounter').map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id) })),
        supervisores: l.roles.filter((x) => x.rol === 'supervisor').map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id) })),
        motor: { al_dia: d.faltan.length === 0 && d.sobran.length === 0, faltan: d.faltan.length, sobran: d.sobran.length },
        inconsistencias: d.inconsistencias,
        no_modelado: d.no_modelado,
        capturas_vs_count_1: { renglones: d.capturas_vs_count_1.renglones, no_cuadran: d.capturas_vs_count_1.no_cuadran.map((x) => x.item_id) },
      };
    });
  }

  // ── `[ICR.13+13.F]` La firma del acta ───────────────────────────────────────────────────────────────────────

  /**
   * Quién firmó, o si quien pregunta puede firmar y por qué no. ⛔ Lee la misma tabla que el acta de cobertura del
   * total (`inventory_count_coverage_acts`, una fila por firma): un 13+13 se firma una sola vez (vuelta 1).
   */
  private async leerFirma(
    trx: Knex.Transaction,
    countId: string,
    status: string,
    uid: string | null,
    tieneClave: boolean,
    actaCumple: boolean,
    motorAlDia: boolean,
  ): Promise<Firma13> {
    const f = (await trx('commercial.inventory_counts as c')
      .leftJoin('identity.users as u', 'u.id', 'c.captain_user_id')
      .where('c.id', countId)
      .first('c.captain_user_id', trx.raw('COALESCE(u.nombre, u.username) AS capitan'))) as { captain_user_id: string | null; capitan: string | null } | undefined;
    const capitan = f?.capitan ?? null;
    const fila = (await trx('commercial.inventory_count_coverage_acts as g')
      .leftJoin('identity.users as u', 'u.id', 'g.signed_by')
      .where('g.count_id', countId)
      .orderBy('g.signed_at', 'desc')
      .first('g.signed_at', 'g.gate', trx.raw('COALESCE(u.nombre, u.username, g.signed_by::text) AS firmado_por'))) as
      | { signed_at: Date | string; gate: { como?: string } | string | null; firmado_por: string }
      | undefined;
    if (fila) {
      const gate = typeof fila.gate === 'string' ? (JSON.parse(fila.gate) as { como?: string }) : fila.gate;
      const como = gate?.como === 'capitan' || gate?.como === 'direccion' ? gate.como : null;
      return { firmada: true, firmado_por: fila.firmado_por, firmado_en: iso(fila.signed_at), como, puede_firmar: false, motivo: null, capitan };
    }
    const esCapitan = !!uid && f?.captain_user_id === uid;
    const motivo = !esCapitan && !tieneClave
      ? `El acta la firma ${capitan ? `el capitán (${capitan})` : 'el capitán del folio'} o Dirección.`
      : !CONTABLES.includes(status)
        ? `El folio ya no se está contando (${status}).`
        : !motorAlDia
          ? 'El sistema no ha terminado de repartir los recuentos: toca «Actualizar» en un minuto.'
          : !actaCumple
            ? 'El acta todavía no cumple sus 5 condiciones.'
            : null;
    return { firmada: false, firmado_por: null, firmado_en: null, como: null, puede_firmar: motivo === null, motivo, capitan };
  }

  /**
   * `[ICR.13+13.F]` Firmar el acta 13+13 (D-FIRMA, Edgar 2026-12-08): el capitán del folio o Dirección, una sola firma,
   * con la sesión (sin volver a pedir la contraseña).
   *
   * ⛔⛔ El acta se recalcula AQUÍ, con el folio bloqueado (candado exclusivo del 13+13 + la fila), en el instante de
   * firmar: lo que la pantalla tenía no cuenta (ICR.UI.3). Si el motor no está al día, el acta del modelo no es la
   * de la base: no se firma. Si no cumple, no se firma (firmar forzado con motivo NO está: es decisión de Edgar).
   *
   * Lo que hace la firma: guarda el acta tal como estaba y pasa el folio a `ready_to_reconcile` —ya no se cuenta ni
   * se recuenta—. ⛔ No ajusta ninguna existencia: el ajuste del 13+13 (O15) todavía no existe. Un folio de prueba
   * firmado se queda igual (no va a `reconciled`: `inventory-abc` lee los conciliados sin excluir la prueba y lo
   * daría por contado en el ciclo ABC); se cancela cuando ya no sirva.
   */
  async firmarActa(countId: string, tieneClaveDeFirma: boolean): Promise<Firma13> {
    const uid = this.userId();
    await this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'exclusivo');
      const f = (await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('status', 'captain_user_id')) as { status: string; captain_user_id: string | null };
      const como: 'capitan' | 'direccion' | null = f.captain_user_id === uid ? 'capitan' : tieneClaveDeFirma ? 'direccion' : null;
      if (!como)
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: CODIGOS_FIRMA_13.noPuede, message: 'El acta la firma el capitán del folio o Dirección.' });
      const ya = await trx('commercial.inventory_count_coverage_acts').where({ count_id: countId }).first('id');
      if (ya) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.yaFirmada, message: `El acta de ${folio.folio} ya está firmada.` });
      if (!CONTABLES.includes(f.status))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: FOLIO_NO_SE_CUENTA, message: `El folio ${folio.folio} ya no se está contando (${f.status}): el acta se firma mientras se cuenta.` });
      const rec = await reconstruir13(trx, countId);
      const d = diagnosticar13(rec);
      if (d.faltan.length || d.sobran.length)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.motor, message: 'El sistema no ha terminado de repartir los recuentos; vuelve a intentarlo en un minuto.' });
      const acta = rec.r.folio.acta();
      if (!acta.cumple) {
        const faltan = acta.condiciones.filter((c) => !c.medida || !c.cumple).map((c) => `${c.numero}. ${c.nombre}`);
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.noCumple, message: `El acta no cumple: ${faltan.join('; ')}.` });
      }
      await trx('commercial.inventory_count_coverage_acts').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        count_id: countId,
        pass: 1,
        signed_by: uid,
        read_at: trx.raw('clock_timestamp()'),
        gate: JSON.stringify({ metodo: METODO_13_13, como, acta }),
        created_by: uid,
        updated_by: uid,
      });
      await trx('commercial.inventory_counts')
        .where({ id: countId })
        .update({ status: 'ready_to_reconcile', updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      this.logger.log(`[ICR.13+13.F] folio ${folio.folio}: acta 13+13 firmada (${como})`);
    });
    return (await this.estado(countId, tieneClaveDeFirma)).firma;
  }

  /**
   * El teórico de UN producto. ⛔ La huella va ANTES de la respuesta: quien lo ve ya no puede recontarlo (regla 6),
   * y si tenía tomada una tarea de ese producto se devuelve a la fila en la misma transacción.
   */
  async teorico(countId: string, productId: string, source?: string): Promise<Teorico13> {
    const uid = this.userId();
    if (!UUID.test(productId ?? '')) throw new BadRequestException('product_id inválido');
    const origen = (source ?? '').trim() || 'trece/teorico';
    if (origen.length < 3 || origen.length > 60) throw new BadRequestException('source: de 3 a 60 caracteres');
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId);
      // `[ICR.13+13.O4]` La clave, del catálogo (ver `describir`): el renglón de un folio total la guarda en NULL.
      const renglones = (await trx('commercial.inventory_count_items as i')
        .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
        .where({ 'i.count_id': countId, 'i.product_id': productId })
        .orderBy('i.id')
        .select('i.id', trx.raw('COALESCE(p.sku, i.product_sku) AS product_sku'), 'i.expected_qty', 'i.unit_label')) as { id: string; product_sku: string | null; expected_qty: string | number; unit_label: string | null }[];
      if (!renglones.length) throw new NotFoundException('Ese producto no está en este folio.');
      await trx('commercial.inventory_count_book_views').insert({
        tenant_id: folio.tenant_id,
        count_id: countId,
        product_id: productId,
        user_id: uid,
        seen_at: trx.raw('clock_timestamp()'),
        source: origen,
        created_by: uid,
        updated_by: uid,
      });
      const soltadas = await trx('commercial.inventory_count_recounts')
        .where({ count_id: countId, status: 'tomada', taken_by: uid })
        .whereIn('item_id', renglones.map((x) => x.id))
        .update({ status: 'pendiente', taken_by: null, taken_at: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      // ⛔ Una cantidad sin unidad no se puede comparar con lo que hay en el anaquel (¿24 piezas o 24 cajas?). El
      // teórico está en la unidad nativa, la misma en que se pide la tarea: se resuelve igual. Una lectura por clave.
      const unidades = new Map<string, string | null>();
      for (const x of renglones) {
        const k = x.product_sku ?? '';
        if (!unidades.has(k)) unidades.set(k, await this.unidadNativa(trx, productId, x.product_sku, folio.warehouse_id));
      }
      return {
        product_id: productId,
        renglones: renglones.map((x) => ({ item_id: x.id, sku: x.product_sku, esperado: Number(x.expected_qty), unidad: unidades.get(x.product_sku ?? '') ?? x.unit_label })),
        aviso: 'Ya viste el teórico de este producto: en este inventario ya no puedes recontarlo ni hacer su tercer conteo.',
        soltadas,
      };
    });
  }

  // ── Piezas ────────────────────────────────────────────────────────────────────────────────────────────────

  /** El barrido llega con `product_id` (lo que escanea la pantalla); el modelo habla de renglones del folio. */
  private vistosDelBarrido(
    vistos: HacerRecuento13Dto['vistos'],
    aisleId: string | null,
    anaquelDeNivel: ReadonlyMap<string, string>,
    items: readonly { item_id: string; product_id: string | null }[],
  ): { bin_id: string; product_id: string; item_id: string; cantidad: number }[] {
    if (!Array.isArray(vistos)) throw new BadRequestException('vistos: una lista (vacía si el anaquel no tenía nada que nadie anotara)');
    const out: { bin_id: string; product_id: string; item_id: string; cantidad: number }[] = [];
    const vistosYa = new Set<string>();
    for (const v of vistos) {
      if (!v || !UUID.test(v.bin_id ?? '') || !UUID.test(v.product_id ?? '')) throw new BadRequestException('vistos: cada renglón lleva bin_id y product_id válidos');
      if (typeof v.cantidad !== 'number') throw new BadRequestException('vistos: cada renglón lleva su cantidad');
      if (anaquelDeNivel.get(v.bin_id) !== aisleId) throw rechazoHttp('NIVEL_DESCONOCIDO');
      const k = `${v.bin_id}|${v.product_id}`;
      if (vistosYa.has(k)) throw new BadRequestException('vistos: el mismo producto en el mismo nivel va una sola vez, con la suma');
      vistosYa.add(k);
      const deProducto = items.filter((i) => i.product_id === v.product_id);
      if (deProducto.length !== 1)
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: PRODUCTO_FUERA_DEL_FOLIO,
          message: deProducto.length
            ? 'Ese producto tiene más de un renglón en el folio: avisa a tu supervisor.'
            : 'Ese producto no está en la lista del folio. El barrido todavía no lo da de alta: avisa a tu supervisor.',
        });
      out.push({ bin_id: v.bin_id, product_id: v.product_id, item_id: deProducto[0].item_id, cantidad: v.cantidad });
    }
    return out;
  }

  /**
   * Lo que la pantalla del recontador muestra de una tarea. ⛔ Sin el teórico, sin el primer conteo, sin la muestra de quién.
   * `[ICR.13+13.O4]` La clave sale del CATÁLOGO, como en el conteo (`COALESCE(p.sku, i.product_sku)`): el renglón de
   * un folio total guarda `product_sku` en NULL, y la tarea llegaba al teléfono sin clave. Lo encontró el simulador.
   */
  private async describir(trx: Knex.Transaction, countId: string, tareaId: string): Promise<TareaCiega13> {
    const f = (
      await trx.raw(
        `SELECT r.id, r.list, r.taken_at, r.item_id, r.bin_id, r.aisle_id,
                i.product_id, COALESCE(p.sku, i.product_sku) AS product_sku, p.nombre AS producto_nombre, c.warehouse_id,
                b.code AS nivel_codigo, ra.code AS anaquel_codigo
           FROM commercial.inventory_count_recounts r
           JOIN commercial.inventory_counts c ON c.id = r.count_id
           LEFT JOIN commercial.inventory_count_items i ON i.id = r.item_id
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN commercial.warehouse_bins b ON b.id = r.bin_id
           LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = r.aisle_id
          WHERE r.id = ? AND r.count_id = ?`,
        [tareaId, countId],
      )
    ).rows[0] as Record<string, string | Date | null>;
    const tipo = f['list'] as TipoTarea;
    // `[ICR.13+13.O6.C3]` La unidad en que se pide el número: la NATIVA (la del teórico y del primer conteo), con el
    // mismo resolvedor que el conteo. `unit_label` del renglón no sirve: en un folio total se guarda NULL.
    const unidad = f['item_id']
      ? await this.unidadNativa(trx, (f['product_id'] as string) ?? null, (f['product_sku'] as string) ?? null, (f['warehouse_id'] as string) ?? null)
      : null;
    const porProducto = tipo === 'dirigido' || tipo === 'tercer_conteo' || tipo === 'busqueda';
    const donde =
      porProducto && f['item_id']
        ? ((
            await trx.raw(
              `SELECT DISTINCT l.aisle_id AS id, ra.code AS codigo
                 FROM commercial.inventory_count_scan_log l
                 LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = l.aisle_id
                WHERE l.count_id = ? AND l.item_id = ? AND l.slot = 'count_1' AND l.aisle_id IS NOT NULL
                ORDER BY ra.code NULLS LAST, l.aisle_id`,
              [countId, f['item_id']],
            )
          ).rows as { id: string; codigo: string | null }[])
        : [];
    // `[ICR.13+13.O5]` (O7-10) Los hallazgos de barrido YA hechos de este producto, en anaqueles donde nadie lo anotó.
    const anotados = new Set(donde.map((d) => d.id));
    const delBarrido =
      porProducto && f['item_id']
        ? (
            (
              await trx.raw(
                `SELECT DISTINCT h.aisle_id AS id, ra.code AS codigo
                   FROM commercial.inventory_count_recounts h
                   LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = h.aisle_id
                  WHERE h.count_id = ? AND h.item_id = ? AND h.list = 'barrido_hallazgo' AND h.status = 'hecha' AND h.aisle_id IS NOT NULL
                  ORDER BY ra.code NULLS LAST, h.aisle_id`,
                [countId, f['item_id']],
              )
            ).rows as { id: string; codigo: string | null }[]
          ).filter((x) => !anotados.has(x.id))
        : [];
    const niveles =
      tipo === 'barrido' && f['aisle_id']
        ? ((
            await trx.raw(
              `SELECT DISTINCT b.id, b.code AS codigo
                 FROM commercial.warehouse_bins r
                 JOIN commercial.warehouse_bins b ON ${MISMO_RACK} AND ${NIVEL_ACTIVO}
                WHERE r.id = ?
                ORDER BY b.code, b.id`,
              [f['aisle_id']],
            )
          ).rows as { id: string; codigo: string | null }[])
        : [];
    return {
      tarea_id: String(f['id']),
      tipo,
      pide: tipo === 'busqueda' ? 'encontrado' : tipo === 'barrido' ? 'vistos' : 'cantidad',
      producto: f['item_id']
        ? {
            item_id: String(f['item_id']),
            product_id: (f['product_id'] as string) ?? null,
            sku: (f['product_sku'] as string) ?? null,
            nombre: (f['producto_nombre'] as string) ?? null,
            unidad,
          }
        : null,
      anaquel: f['aisle_id'] ? { id: String(f['aisle_id']), codigo: (f['anaquel_codigo'] as string) ?? null } : null,
      nivel: f['bin_id'] ? { id: String(f['bin_id']), codigo: (f['nivel_codigo'] as string) ?? null } : null,
      donde_se_anoto: donde,
      donde_lo_vio_el_barrido: delBarrido,
      niveles,
      tomada_desde: iso(f['taken_at'] as Date | null),
    };
  }
}

/** Un número que el modelo validará (entero ≥ 0); aquí sólo que venga. */
function numero(v: unknown, campo: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new BadRequestException(`${campo}: falta el número (un entero, de 0 en adelante)`);
  return v;
}

/** Por qué ninguna de las pendientes es para esta persona, en palabras. */
export function motivoSinTareas(pendientes: number, rechazos: Record<string, number>, esSupervisor = false): string {
  if (!pendientes) return 'No hay recuentos pendientes.';
  // `[ICR.13+13.SIM]` El supervisor del folio sólo hace terceros conteos: si lo único que queda son recuentos de los
  // recontadores, se le dice eso, no «no eres recontador» (simulacro del 7-dic: parecía que no tenía permiso).
  const codigos = Object.keys(rechazos);
  if (esSupervisor && codigos.length && codigos.every((c) => c === 'NO_ES_RECONTADOR' || c === 'EL_MODELO_NO_LA_PIDE') && rechazos['NO_ES_RECONTADOR'])
    return 'No hay terceros conteos pendientes. Los demás recuentos los hacen los recontadores.';
  const partes = Object.entries(rechazos)
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${n}: ${(MENSAJES[c] ?? c).replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase())}`);
  return `Quedan ${pendientes} recuento(s) y ninguno puede ser tuyo (${partes.join('; ')}).`;
}

// ── `[EA-C2]` El acta del panel, legible ────────────────────────────────────────────────────────────────────────
// El modelo arma el detalle de las condiciones 1 y 4 con los identificadores de anaquel y de persona (y así lo usa el
// cierre). Al supervisor se le muestra el anaquel por su código y la persona por su nombre: es lo que tiene que leer
// para saber qué detiene el acta. Lo que no tiene nombre se dice; una lista larga dice cuántos son.
const UUID_EN_TEXTO = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ES_UUID = new RegExp(UUID_EN_TEXTO.source, 'i');
const ACTA_LISTA = /^(abiertos|sin veredicto de muestra): (.+)$/;
const ACTA_MAXIMO = 6;

/** Los identificadores que traen los detalles del acta, sin repetir. */
export function idsDelActa(acta: EstadoActa): string[] {
  return [...new Set(acta.condiciones.flatMap((c) => c.detalle.match(UUID_EN_TEXTO) ?? []))];
}

/** El acta con cada identificador cambiado por su código o nombre, en orden alfabético. No toca el acta que recibe. */
export function actaLegible(acta: EstadoActa, nombres: ReadonlyMap<string, string | null>): EstadoActa {
  const condiciones = acta.condiciones.map((c) => {
    const m = ACTA_LISTA.exec(c.detalle);
    if (!m || !ES_UUID.test(m[2])) return { ...c };
    const falta = m[1] === 'abiertos' ? '(sin código)' : '(sin nombre)';
    const nombresDe = m[2].split(', ').map((id) => nombres.get(id) || falta).sort((x, y) => x.localeCompare(y, 'es', { numeric: true }));
    const visibles = nombresDe.slice(0, ACTA_MAXIMO).join(', ');
    const resto = nombresDe.length - ACTA_MAXIMO;
    const detalle = resto > 0 ? `${m[1]} (${nombresDe.length}): ${visibles} y ${resto} más` : `${m[1]}: ${visibles}`;
    return { ...c, detalle };
  });
  return { ...acta, condiciones };
}
