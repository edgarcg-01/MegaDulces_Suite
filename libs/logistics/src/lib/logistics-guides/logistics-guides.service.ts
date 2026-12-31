import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { TenantKnexService } from '@megadulces/platform-core';
import { TenantContextService } from '@megadulces/platform-core';
import type { Knex } from 'knex';
import type {
  AyudanteExtra, CompletarGuiaBody, GuiaCompletada, GuiaLiberada, GuiaReabierta, LiberarGuiaBody, MismoViajeBody, MismoViajeGuardado, ReabrirGuiaBody,
  TarifaDeRuta, TarifasViatico, TripulacionGuardada, TripulacionGuiaBody,
} from '@megadulces/contracts';
import {
  AYUDANTES_EXTRA_GUIA, ayudantesExtraDe, erroresDeTarifa, erroresDeTarifaDeRuta, idsDeAyudantesExtra, PARAM_CHOFER_VISTO, pendientesDeLaGuia,
  tarifasDeViatico,
} from '@megadulces/contracts';
import {
  calcularCompletar, calcularGuia, cambiosACamposCalculados, capturaCompleta, CHOFER_CAMBIADO_POR_OTRO, choferDistintoDelVisto, choferQueQueda,
  choferYaEnUnVale, CompletarContexto, GUIA_NO_SE_EDITA, bloqueoDeTripulacion, erroresLiberar, erroresMismoViaje, erroresReabrir,
  idsGuardadosDeAyudantesExtra, validarCompletar, validarGuiaManual, validarTripulacion,
} from './guia-calculada.logic';
import { ErpShipmentsService } from '../logistics-erp-shipments/erp-shipments.service';

export type GuideStatus = 'pendiente' | 'en_ruta' | 'entregada' | 'cancelada';
export type RecipientStatus = 'pendiente' | 'entregado' | 'no_entregado' | 'rechazado';

export interface CreateGuideDto {
  shipment_id: string;
  type?: string;
  driver_id?: string;
  helper1_id?: string;
  helper2_id?: string;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden (hasta 4 más). Omitido o vacío = ninguno. */
  extra_helper_ids?: string[];
  /** EMB.19 — el horario del viaje: de él salen los viáticos (`HH:MM`). */
  departure_time?: string | null;
  arrival_time?: string | null;
  /** Se queda a dormir fuera: da cena (regla de la beta). */
  overnight?: boolean;
  /**
   * EMB.19 — comisión y viáticos NO se capturan: se calculan de la tarifa de la ruta del embarque
   * y del horario. Si vienen, tienen que coincidir con el cálculo o la guía no se crea.
   */
  driver_commission?: number;
  helper1_commission?: number;
  helper2_commission?: number;
  per_diem_total?: number;
  notes?: string;
}

export interface UpdateGuideDto extends Partial<Omit<CreateGuideDto, 'shipment_id'>> {
  status?: GuideStatus;
  /** Ya no se aceptan: el desglose lo escribe el cálculo (EMB.19). Declarados para rechazarlos. */
  per_diem_breakdown?: unknown;
  auto_per_diem?: boolean;
  /** `[EMB.MAS-AYUDANTES]` Tampoco: los ayudantes extra con su comisión los escribe el cálculo. */
  extra_helpers?: unknown;
}

export interface CreateRecipientDto {
  customer_name: string;
  customer_id?: string;
  order_id?: string;
  address?: string;
  boxes_count?: number;
  weight_kg?: number;
  value?: number;
  notes?: string;
}

export interface MarkDeliveredDto {
  delivered_to?: string;
  proof_photo_url?: string;
  gps_lat?: number;
  gps_lng?: number;
  notes?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los montos de la guía: columnas `numeric NOT NULL DEFAULT 0` de `logistics.delivery_guides`. */
const MONTOS_DE_LA_GUIA = ['driver_commission', 'helper1_commission', 'helper2_commission', 'per_diem_total'] as const;

/**
 * FCO.R.2 — el driver `pg` entrega `numeric` como TEXTO («180.00»), y el contrato del frontend dice
 * `number`. Con texto, `a + b + c` PEGA en vez de sumar: la guía GUIA-2026-00011 (180.00 + 120.00 +
 * 0.00) salía «180.00120.000.00» y el formato de moneda tronaba. La API manda número; sólo convierte
 * las columnas que vienen en la fila.
 */
export function guiaConMontos<T extends Record<string, unknown>>(g: T): T {
  const out: Record<string, unknown> = { ...g };
  for (const k of MONTOS_DE_LA_GUIA) if (k in g) out[k] = Number(g[k]);
  return out as T;
}

/**
 * `[EMB.SIN-TRIPULACION]` El UPDATE de la tripulación sólo escribe si el chofer sigue siendo el que se
 * leyó (`IS NOT DISTINCT FROM`). El chofer se puede cambiar mientras falte el horario: sin esta guardia,
 * quien guarda después de leer le regresaría la guía al chofer anterior (y su comisión) sin avisar. Con
 * READ COMMITTED, Postgres vuelve a evaluar el WHERE sobre la fila ya confirmada.
 */
function conElChoferLeido(q: Knex.QueryBuilder, choferLeido: string | null): Knex.QueryBuilder {
  return choferLeido ? q.where('driver_id', choferLeido) : q.whereNull('driver_id');
}

/**
 * `[EMB.SIN-TRIPULACION]` El chofer que la pantalla tenía a la vista (`PARAM_CHOFER_VISTO` en la query).
 * Sin el parámetro: undefined, no se compara (una pantalla anterior a la regla). Vacío: la guía no tenía
 * chofer. Cualquier otra cosa que no sea un id es 400: un 409 «otra persona lo cambió» sería mentira.
 */
function choferVistoDeLaQuery(valor: unknown): string | null | undefined {
  if (valor === undefined) return undefined;
  if (valor === '') return null;
  if (typeof valor === 'string' && UUID_REGEX.test(valor)) return valor;
  throw new BadRequestException(`El chofer visto (${PARAM_CHOFER_VISTO}) no es válido.`);
}

/** `[EMB.MAS-AYUDANTES]` Un elemento de `extra_helper_ids` que no es el id de una persona (ni un lugar vacío). */
export const AYUDANTES_EXTRA_NO_SON_IDS = 'Los ayudantes extra van como una lista de ids de persona.';

/**
 * `[EMB.MAS-AYUDANTES]` Entre que se leyó la guía y se guardó, otra persona cambió a los ayudantes extra. Pasa sólo
 * cuando el cuerpo no trae `extra_helper_ids` (una pantalla anterior al campo): no se guarda con la lista vieja.
 */
export const AYUDANTES_CAMBIADOS_POR_OTRO = 'Otra persona acaba de cambiar a los ayudantes de esta guía. Recarga y revisa la tripulación.';

/**
 * `[EMB.MAS-AYUDANTES]` Los ayudantes extra que valen en esta petición: los que manda la pantalla (la
 * lista vacía los quita) o, si el cuerpo no trae el campo, los que la guía ya tiene (una pantalla
 * anterior al campo no los borra). Con ESA lista se valida, se revisa que estén activos y se calcula.
 * Los cuerpos son interfaces (no hay class-validator): algo que no sea una lista es 400, no un 500. Y cada
 * elemento es el id de una persona o un lugar vacío ('' o null): un número, un objeto o un texto que no es
 * id es 400, no un 200 con menos ayudantes de los que se pidieron.
 */
function ayudantesExtraEfectivos(pedidos: unknown, guardados: unknown): string[] {
  if (pedidos === undefined) return idsGuardadosDeAyudantesExtra(guardados);
  if (pedidos !== null && !Array.isArray(pedidos)) throw new BadRequestException('Los ayudantes extra (extra_helper_ids) van en una lista.');
  for (const x of pedidos ?? []) {
    const vacio = x === null || x === undefined || (typeof x === 'string' && !x.trim());
    if (!vacio && !(typeof x === 'string' && UUID_REGEX.test(x.trim()))) throw new BadRequestException(AYUDANTES_EXTRA_NO_SON_IDS);
  }
  return idsDeAyudantesExtra(pedidos);
}

/**
 * `[EMB.MAS-AYUDANTES]` Sin `extra_helper_ids` en el cuerpo, lo que se valida, se paga y se escribe son los extras
 * que se LEYERON al principio. El UPDATE sólo escribe si `extra_helpers` sigue siendo eso: si otra persona lo cambió
 * entre la lectura y la escritura, no escribe nada y `porQueNoSeGuardo` responde 409. Es la misma guardia que la del
 * chofer (`conElChoferLeido`). Con el campo, la lista de la pantalla es la que queda, como los ayudantes 1 y 2.
 * Lo leído va como texto y Postgres lo compara como jsonb (el parámetro toma el tipo de la columna, igual que en el
 * SET de `extra_helpers`). La columna es NOT NULL y va en el select, así que lo leído siempre existe.
 */
function conLosExtrasLeidos(q: Knex.QueryBuilder, pedidos: unknown, leidos: unknown): Knex.QueryBuilder {
  return pedidos === undefined ? q.where('extra_helpers', typeof leidos === 'string' ? leidos : JSON.stringify(leidos)) : q;
}

/** `[EMB.MAS-AYUDANTES]` ¿Los mismos ayudantes extra, en el mismo orden y con la misma comisión? (jsonb ya leído o texto). */
function mismosExtrasGuardados(a: unknown, b: unknown): boolean {
  return JSON.stringify(ayudantesExtraDe(a)) === JSON.stringify(ayudantesExtraDe(b));
}

/** `[EMB.MAS-AYUDANTES]` Los ayudantes extra sin comisión: así quedan mientras el viaje no tenga horario. */
function ayudantesExtraSinComision(ids: ReadonlyArray<string>): AyudanteExtra[] {
  return ids.map((driver_id) => ({ driver_id, commission: 0 }));
}

const GUIDE_TRANSITIONS: Record<GuideStatus, GuideStatus[]> = {
  pendiente: ['en_ruta', 'cancelada'],
  en_ruta: ['entregada', 'cancelada'],
  entregada: [],
  cancelada: [],
};

@Injectable()
export class LogisticsGuidesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly erp: ErpShipmentsService,
  ) {}

  /**
   * EMB.22 — Completar la guía que nació al tomar un viaje de Kepler: se captura UNA vez lo que
   * Kepler no tiene (chofer, ayudantes y horario). El chofer que manda Logística reemplaza al que la
   * guía ya tenga (EMB.SIN-TRIPULACION). Se valida la tarifa del viaje y el horario, se calculan
   * comisión y viáticos, y la guía queda bloqueada. `choferVisto`: el chofer que la pantalla tenía a la
   * vista (`PARAM_CHOFER_VISTO`); si otra persona ya lo cambió, 409 y no se escribe.
   */
  async complete(id: string, dto: CompletarGuiaBody, choferVisto?: string): Promise<GuiaCompletada> {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    const visto = choferVistoDeLaQuery(choferVisto);

    const datos = await this.tk.run(async (trx: Knex.Transaction) => {
      const guia = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .first('id', 'number', 'status', 'shipment_id', 'driver_id', 'departure_time', 'arrival_time', 'extra_helpers');
      if (!guia) throw new NotFoundException(`Guía ${id} no encontrada`);
      const embarque = await trx('logistics.shipments').where({ id: guia.shipment_id }).whereNull('deleted_at')
        .first('id', 'status', 'route_id', 'kepler_sucursal', 'kepler_guia');
      if (!embarque) throw new NotFoundException('El embarque de la guía no existe');
      const ruta = embarque.kepler_guia ? null : await this.tarifaDeRuta(trx, embarque.route_id);
      return { guia, embarque, ruta, tarifas: await this.tarifasViatico(trx) };
    });
    const { guia, embarque, ruta, tarifas } = datos;
    if (guia.status === 'cancelada') throw new ConflictException(`La guía ${guia.number} está cancelada.`);
    if (['cerrado', 'cancelado'].includes(embarque.status)) {
      throw new ConflictException(`El embarque está ${embarque.status}: su guía ya no se completa.`);
    }
    if (!pendientesDeLaGuia(guia).length) throw new ConflictException(GUIA_NO_SE_EDITA);
    if (choferDistintoDelVisto(visto, guia.driver_id)) throw new ConflictException(CHOFER_CAMBIADO_POR_OTRO);

    // La tarifa: la del viaje de Kepler (la mayor de sus rutas, EMB.13) o la ruta del embarque.
    const hoja = embarque.kepler_sucursal && embarque.kepler_guia
      ? await this.erp.nuevoEmbarque(embarque.kepler_sucursal, embarque.kepler_guia)
      : null;
    const ctx: CompletarContexto = hoja
      ? {
          chofer_guia: guia.driver_id ?? null,
          comision: { driver: hoja.comision.driver, helper: hoja.comision.helper },
          erroresDeTarifa: (ay) => erroresDeTarifa(hoja.comision, hoja.resumen.paradas_sin_ruta, ay),
          tarifas,
        }
      : {
          chofer_guia: guia.driver_id ?? null,
          comision: { driver: ruta?.driver ?? null, helper: ruta?.helper ?? null },
          erroresDeTarifa: (ay) => erroresDeTarifaDeRuta(ruta, ay),
          tarifas,
        };
    // [EMB.MAS-AYUDANTES] Del ayudante 3 en adelante: los que manda la pantalla o, sin el campo, los que ya
    // tiene la guía. Esa lista es la que se valida, se paga (tarifa de ayudante y viático) y se guarda.
    const cuerpo: CompletarGuiaBody = { ...dto, extra_helper_ids: ayudantesExtraEfectivos(dto?.extra_helper_ids, guia.extra_helpers) };
    const errores = validarCompletar(cuerpo, ctx);
    if (errores.length) throw new BadRequestException(errores.join(' '));
    const captura = capturaCompleta(cuerpo, ctx);
    const { comisiones, viaticos, extras } = calcularCompletar(cuerpo, ctx);

    return this.tk.run(async (trx: Knex.Transaction) => {
      if ((captura.driver_id || null) !== (guia.driver_id ?? null)) await this.frenoSiElChoferYaEstaEnUnVale(trx, id, guia.driver_id ?? null);
      for (const [k, v] of Object.entries({ driver_id: captura.driver_id, helper1_id: captura.helper1_id, helper2_id: captura.helper2_id })) {
        if (v) await this.assertDriverActive(trx, v, k);
      }
      await this.assertAyudantesExtraActivos(trx, extras.map((e) => e.driver_id));
      // Sólo si sigue incompleta: dos personas completando la misma guía, gana la primera. Y sólo con el
      // chofer que se leyó: si otra persona lo cambió mientras se leía Kepler, no se le regresa. Sin el campo de
      // los extras, sólo con los extras que se leyeron: si otra persona los cambió, no se cierra con la lista vieja.
      const [row] = await conLosExtrasLeidos(
        conElChoferLeido(trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at'), guia.driver_id ?? null),
        dto?.extra_helper_ids, guia.extra_helpers,
      )
        .where((q) => q.whereNull('driver_id').orWhereNull('departure_time').orWhereNull('arrival_time'))
        .update({
          driver_id: captura.driver_id || null,
          driver_commission: comisiones.driver_commission,
          helper1_id: captura.helper1_id || null,
          helper1_commission: comisiones.helper1_commission,
          helper2_id: captura.helper2_id || null,
          helper2_commission: comisiones.helper2_commission,
          // jsonb con un arreglo: va como texto (pg mandaría un arreglo de Postgres, no JSON).
          extra_helpers: JSON.stringify(extras),
          departure_time: viaticos.horario.salida,
          arrival_time: viaticos.horario.llegada,
          overnight: viaticos.horario.duerme_fuera,
          per_diem_total: viaticos.total,
          per_diem_breakdown: JSON.stringify(viaticos),
          updated_at: trx.fn.now(),
        })
        .returning('*');
      if (!row) {
        throw await this.porQueNoSeGuardo(trx, id, guia.driver_id ?? null, 'Otra persona acaba de completar esta guía. Recarga el embarque.',
          dto?.extra_helper_ids === undefined ? guia.extra_helpers : undefined);
      }
      return {
        id: row.id, number: row.number,
        driver_commission: Number(row.driver_commission), helper1_commission: Number(row.helper1_commission),
        helper2_commission: Number(row.helper2_commission), extra_helpers: ayudantesExtraDe(row.extra_helpers),
        per_diem_total: Number(row.per_diem_total),
      };
    });
  }

  /**
   * `[CML.HV]` Guardar la tripulación AL SALIR, sin horario. No calcula comisión ni viático: la guía
   * sigue incompleta (`pendientesDeLaGuia` → «el horario») y el pago la sigue reteniendo. Chofer y
   * ayudantes se pueden corregir hasta que `complete()` capture el horario; queda cuándo y quién la
   * guardó. `choferVisto`, igual que en `complete()`.
   */
  async guardarTripulacion(id: string, dto: TripulacionGuiaBody, choferVisto?: string): Promise<TripulacionGuardada> {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    const visto = choferVistoDeLaQuery(choferVisto);
    const usuario = this.tenantCtx.get()?.userId;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const guia = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .first('id', 'number', 'status', 'shipment_id', 'driver_id', 'departure_time', 'arrival_time', 'extra_helpers');
      if (!guia) throw new NotFoundException(`Guía ${id} no encontrada`);
      const embarque = await trx('logistics.shipments').where({ id: guia.shipment_id }).whereNull('deleted_at').first('id', 'status');
      if (!embarque) throw new NotFoundException('El embarque de la guía no existe');
      if (guia.status === 'cancelada') throw new ConflictException(`La guía ${guia.number} está cancelada.`);
      if (['cerrado', 'cancelado'].includes(embarque.status)) {
        throw new ConflictException(`El embarque está ${embarque.status}: su tripulación ya no se cambia.`);
      }
      const bloqueo = bloqueoDeTripulacion(guia);
      if (bloqueo) throw new ConflictException(bloqueo);
      if (choferDistintoDelVisto(visto, guia.driver_id)) throw new ConflictException(CHOFER_CAMBIADO_POR_OTRO);
      // [EMB.MAS-AYUDANTES] Se valida la tripulación como va a quedar: sin el campo, con los extras que ya tiene.
      const extras = ayudantesExtraEfectivos(dto?.extra_helper_ids, guia.extra_helpers);
      const errores = validarTripulacion({ ...dto, extra_helper_ids: extras }, { chofer_guia: guia.driver_id ?? null });
      if (errores.length) throw new BadRequestException(errores.join(' '));
      const driver: string | null = choferQueQueda(dto.driver_id, guia.driver_id);
      if (driver !== (guia.driver_id ?? null)) await this.frenoSiElChoferYaEstaEnUnVale(trx, id, guia.driver_id ?? null);
      for (const [k, v] of Object.entries({ driver_id: driver, helper1_id: dto.helper1_id, helper2_id: dto.helper2_id })) {
        if (v) await this.assertDriverActive(trx, v, k);
      }
      await this.assertAyudantesExtraActivos(trx, extras);
      // Sólo mientras no tenga horario: si otra persona lo acaba de capturar, gana el horario. Y sólo con
      // el chofer que se leyó: si otra persona lo acaba de cambiar, no se le regresa. Sin el campo de los extras,
      // sólo con los extras con que se validó: si otra persona los cambió, no se guarda encima de ellos.
      const [row] = await conLosExtrasLeidos(
        conElChoferLeido(trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at'), guia.driver_id ?? null),
        dto?.extra_helper_ids, guia.extra_helpers,
      )
        .where((q) => q.whereNull('departure_time').orWhereNull('arrival_time'))
        .update({
          driver_id: driver,
          helper1_id: dto.helper1_id || null,
          helper2_id: dto.helper2_id || null,
          // [EMB.MAS-AYUDANTES] Sin horario no hay comisión: los extras van en 0. Sin el campo, no se tocan.
          ...(dto?.extra_helper_ids === undefined ? {} : { extra_helpers: JSON.stringify(ayudantesExtraSinComision(extras)) }),
          crew_saved_at: trx.fn.now(),
          crew_saved_by: usuario && UUID_REGEX.test(usuario) ? usuario : null,
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'number', 'driver_id', 'helper1_id', 'helper2_id', 'extra_helpers', 'crew_saved_at']);
      if (!row) {
        throw await this.porQueNoSeGuardo(trx, id, guia.driver_id ?? null, 'Otra persona acaba de capturar el horario de esta guía. Recarga la operación.',
          dto?.extra_helper_ids === undefined ? guia.extra_helpers : undefined);
      }
      return {
        id: row.id, number: row.number, driver_id: row.driver_id ?? null,
        helper1_id: row.helper1_id ?? null, helper2_id: row.helper2_id ?? null,
        extra_helper_ids: idsGuardadosDeAyudantesExtra(row.extra_helpers),
        crew_saved_at: new Date(row.crew_saved_at).toISOString(),
      };
    });
  }

  /**
   * `[CML.J]` Confirmar (o deshacer) que esta guía es el MISMO viaje físico que otra de Kepler. El
   * GPS lo sugiere; esto lo confirma una persona, y queda quién y cuándo. Sólo liga guías de la misma
   * unidad (se verifica contra Kepler). No toca montos: el reporte paga una vez al leer la liga.
   */
  async confirmarMismoViaje(id: string, dto: MismoViajeBody): Promise<MismoViajeGuardado> {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    const usuario = this.tenantCtx.get()?.userId;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const guia = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at').first('id', 'number', 'status', 'shipment_id');
      if (!guia) throw new NotFoundException(`Guía ${id} no encontrada`);
      if (guia.status === 'cancelada') throw new ConflictException(`La guía ${guia.number} está cancelada.`);
      const embarque = await trx('logistics.shipments').where({ id: guia.shipment_id }).whereNull('deleted_at')
        .first('id', 'status', 'kepler_sucursal', 'kepler_guia');
      if (!embarque?.kepler_guia) throw new ConflictException('Sólo una guía de un viaje de Kepler se liga con otra.');
      const otra = dto?.same_trip_as == null ? null : String(dto.same_trip_as).trim();
      if (otra) {
        const propia = `${embarque.kepler_sucursal}|${embarque.kepler_guia}`;
        const [os, og] = otra.split('|');
        const viaje = async (s: string, g: string) => (await trx('analytics.erp_shipment_trips')
          .whereRaw('tenant_id = public.current_tenant_id()').where({ sucursal: s, guia_embarque: g })
          .first('vehicle_id', trx.raw(`to_char(fecha, 'YYYY-MM-DD') AS fecha`))) as { vehicle_id: string | null; fecha: string | null } | undefined;
        const vp = await viaje(embarque.kepler_sucursal, embarque.kepler_guia);
        const vo = os && og ? await viaje(os, og) : undefined;
        const errores = erroresMismoViaje(propia, otra, vp?.vehicle_id ?? null, vo ? vo.vehicle_id ?? null : undefined,
          { propia: vp?.fecha ?? null, otra: vo?.fecha ?? null });
        if (errores.length) throw new BadRequestException(errores.join(' '));
      }
      const [row] = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .update({
          same_trip_as: otra,
          same_trip_by: otra && usuario && UUID_REGEX.test(usuario) ? usuario : null,
          same_trip_at: otra ? trx.fn.now() : null,
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'same_trip_as']);
      return { id: row.id, same_trip_as: row.same_trip_as ?? null };
    });
  }

  /**
   * `[CML.K]` Reabrir un viaje cerrado, con motivo. Borra el horario y los montos calculados (la guía
   * vuelve a «falta el horario» y el pago la retiene); la tripulación se queda como guardada. Deja
   * quién, cuándo y por qué. El viaje se vuelve a cerrar en Embarques › Cerrar viajes.
   */
  async reabrir(id: string, dto: ReabrirGuiaBody): Promise<GuiaReabierta> {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    const usuario = this.tenantCtx.get()?.userId;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const guia = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .first('id', 'number', 'status', 'shipment_id', 'departure_time', 'arrival_time', 'extra_helpers');
      if (!guia) throw new NotFoundException(`Guía ${id} no encontrada`);
      const embarque = await trx('logistics.shipments').where({ id: guia.shipment_id }).whereNull('deleted_at').first('id', 'status');
      if (!embarque) throw new NotFoundException('El embarque de la guía no existe');
      if (['cerrado', 'cancelado'].includes(embarque.status)) {
        throw new ConflictException(`El embarque está ${embarque.status}: su viaje ya no se reabre.`);
      }
      const errores = erroresReabrir(guia, dto?.motivo);
      if (errores.length) throw new BadRequestException(errores.join(' '));
      // Sólo si sigue cerrada: si otra persona la acaba de reabrir, no se reabre dos veces.
      const [row] = await trx('logistics.delivery_guides')
        .where({ id }).whereNull('deleted_at')
        .whereNotNull('departure_time').whereNotNull('arrival_time')
        .update({
          departure_time: null,
          arrival_time: null,
          driver_commission: 0,
          helper1_commission: 0,
          helper2_commission: 0,
          // [EMB.MAS-AYUDANTES] Los ayudantes extra se quedan (son tripulación), en su orden y con la comisión en 0.
          // Mientras la guía tiene horario su tripulación no cambia, así que lo leído arriba es lo que hay.
          extra_helpers: JSON.stringify(ayudantesExtraSinComision(idsGuardadosDeAyudantesExtra(guia.extra_helpers))),
          per_diem_total: 0,
          per_diem_breakdown: null,
          // La tripulación queda como «guardada»: no se vuelve a sugerir otra encima.
          crew_saved_at: trx.raw('COALESCE(crew_saved_at, now())'),
          reopened_at: trx.fn.now(),
          reopened_by: usuario && UUID_REGEX.test(usuario) ? usuario : null,
          reopen_reason: String(dto.motivo).trim(),
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'number', 'reopened_at']);
      if (!row) throw new ConflictException('Otra persona acaba de reabrir este viaje. Recarga la operación.');
      return { id: row.id, number: row.number, reopened_at: new Date(row.reopened_at).toISOString() };
    });
  }

  /**
   * `[CML.5]` Liberar de la bandeja un viaje cerrado que no cuadró (faltante, sin entrada en destino):
   * con motivo, y queda quién y cuándo. No toca montos: el reporte lo paga al leer la liberación.
   * ⚠️ Lo libera quien captura (decisión del jefe de Logística, 2026-11-27): no hay segunda firma.
   */
  async liberar(id: string, dto: LiberarGuiaBody): Promise<GuiaLiberada> {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    const usuario = this.tenantCtx.get()?.userId;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const guia = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .first('id', 'number', 'status', 'departure_time', 'arrival_time');
      if (!guia) throw new NotFoundException(`Guía ${id} no encontrada`);
      const errores = erroresLiberar(guia, dto?.motivo);
      if (errores.length) throw new BadRequestException(errores.join(' '));
      const [row] = await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at')
        .update({
          released_at: trx.fn.now(),
          released_by: usuario && UUID_REGEX.test(usuario) ? usuario : null,
          release_reason: String(dto.motivo).trim(),
          updated_at: trx.fn.now(),
        })
        .returning(['id', 'number', 'released_at']);
      return { id: row.id, number: row.number, released_at: new Date(row.released_at).toISOString() };
    });
  }

  // ── Guides CRUD ──────────────────────────────────────────────────────────

  async create(dto: CreateGuideDto) {
    if (!UUID_REGEX.test(dto.shipment_id)) throw new BadRequestException('shipment_id inválido');

    return this.tk.run(async (trx) => {
      const shipment = await trx('logistics.shipments')
        .where({ id: dto.shipment_id })
        .whereNull('deleted_at')
        .first();
      if (!shipment) throw new NotFoundException(`Shipment ${dto.shipment_id} no encontrado`);
      if (['cerrado', 'cancelado'].includes(shipment.status)) {
        throw new ConflictException(`Shipment ${shipment.folio} está ${shipment.status}, no admite guías nuevas.`);
      }

      // EMB.19 — la guía de un embarque de Kepler sale de su hoja (con sus paradas): no se agrega a mano.
      if (shipment.kepler_guia) {
        throw new ConflictException(
          `El embarque ${shipment.folio} viene de la guía ${shipment.kepler_sucursal}-G${shipment.kepler_guia} de Kepler: su guía sale de la hoja, no se agrega a mano.`,
        );
      }

      // Comisión y viáticos se CALCULAN (tarifa de la ruta + horario); lo que falte frena.
      const ctx = { ruta: await this.tarifaDeRuta(trx, shipment.route_id), tarifas: await this.tarifasViatico(trx) };
      // [EMB.MAS-AYUDANTES] Del ayudante 3 en adelante (la guía nueva no tiene guardados).
      const extrasPedidos = ayudantesExtraEfectivos(dto.extra_helper_ids, null);
      const captura: CreateGuideDto = { ...dto, extra_helper_ids: extrasPedidos };
      const errores = validarGuiaManual(captura, ctx);
      if (errores.length) throw new BadRequestException(errores.join(' '));

      for (const [k, v] of Object.entries({
        driver_id: dto.driver_id,
        helper1_id: dto.helper1_id,
        helper2_id: dto.helper2_id,
      })) {
        if (v) await this.assertDriverActive(trx, v, k);
      }
      await this.assertAyudantesExtraActivos(trx, extrasPedidos);

      const { comisiones, viaticos, extras } = calcularGuia(captura, ctx);

      const number = await this.nextGuideFolio(trx);

      const [row] = await trx('logistics.delivery_guides')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          number,
          shipment_id: dto.shipment_id,
          type: dto.type || 'entrega',
          status: 'pendiente',
          driver_id: dto.driver_id || null,
          driver_commission: comisiones.driver_commission,
          helper1_id: dto.helper1_id || null,
          helper1_commission: comisiones.helper1_commission,
          helper2_id: dto.helper2_id || null,
          helper2_commission: comisiones.helper2_commission,
          // [EMB.MAS-AYUDANTES] Con la tarifa de ayudante de la ruta; jsonb con un arreglo: va como texto.
          extra_helpers: JSON.stringify(extras),
          departure_time: viaticos.horario.salida,
          arrival_time: viaticos.horario.llegada,
          overnight: viaticos.horario.duerme_fuera,
          per_diem_total: viaticos.total,
          per_diem_breakdown: JSON.stringify(viaticos),
          notes: dto.notes || null,
        })
        .returning('*');
      return row;
    });
  }

  async list(shipmentId?: string) {
    return this.tk.run(async (trx) => {
      let q = trx('logistics.delivery_guides').whereNull('deleted_at');
      if (shipmentId) q = q.where({ shipment_id: shipmentId });
      const filas = await q.orderBy('number', 'desc');
      return filas.map(guiaConMontos);
    });
  }

  async findById(id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      const guide = await trx('logistics.delivery_guides')
        .where({ id })
        .whereNull('deleted_at')
        .first();
      if (!guide) throw new NotFoundException(`Guide ${id} no encontrada`);
      const recipients = await trx('logistics.guide_recipients')
        .where({ guide_id: id })
        .orderBy('created_at', 'asc');
      return { ...guiaConMontos(guide), recipients };
    });
  }

  async update(id: string, dto: UpdateGuideDto) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');

    return this.tk.run(async (trx) => {
      const existing = await trx('logistics.delivery_guides')
        .where({ id })
        .whereNull('deleted_at')
        .first();
      if (!existing) throw new NotFoundException(`Guide ${id} no encontrada`);
      if (['entregada', 'cancelada'].includes(existing.status)) {
        throw new ConflictException(`Guide ${existing.number} ya está ${existing.status}, no editable.`);
      }

      // EMB.19 — tripulación, horario, comisión y viáticos se calculan al crear la guía.
      if (cambiosACamposCalculados(existing, dto).length) throw new ConflictException(GUIA_NO_SE_EDITA);

      if (dto.status !== undefined) {
        const allowed = GUIDE_TRANSITIONS[existing.status as GuideStatus] || [];
        if (!allowed.includes(dto.status)) {
          throw new ConflictException(
            `Transición inválida: ${existing.status} → ${dto.status}. Permitidas: [${allowed.join(', ')}]`,
          );
        }
      }

      const patch: Record<string, any> = { updated_at: trx.fn.now() };
      for (const k of ['type', 'status', 'notes'] as const) {
        if (dto[k] !== undefined) patch[k] = dto[k];
      }

      const [row] = await trx('logistics.delivery_guides')
        .where({ id })
        .update(patch)
        .returning('*');
      return row;
    });
  }

  async softDelete(id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      const g = await trx('logistics.delivery_guides')
        .where({ id })
        .whereNull('deleted_at')
        .first();
      if (!g) throw new NotFoundException(`Guide ${id} no encontrada`);
      if (!['cancelada'].includes(g.status)) {
        throw new ConflictException(`Solo se borran guías canceladas (actual: ${g.status})`);
      }
      await trx('logistics.delivery_guides')
        .where({ id })
        .update({ deleted_at: trx.fn.now() });
      return { deleted: true, id };
    });
  }

  // ── Recipients ───────────────────────────────────────────────────────────

  async addRecipient(guideId: string, dto: CreateRecipientDto) {
    if (!UUID_REGEX.test(guideId)) throw new BadRequestException('guideId inválido');
    if (!dto.customer_name?.trim()) throw new BadRequestException('customer_name requerido');

    return this.tk.run(async (trx) => {
      const guide = await trx('logistics.delivery_guides')
        .where({ id: guideId })
        .whereNull('deleted_at')
        .first();
      if (!guide) throw new NotFoundException(`Guide ${guideId} no encontrada`);
      if (['entregada', 'cancelada'].includes(guide.status)) {
        throw new ConflictException(`Guide ${guide.number} está ${guide.status}, no admite destinatarios.`);
      }

      let customer: any = null;
      if (dto.customer_id) {
        if (!UUID_REGEX.test(dto.customer_id)) throw new BadRequestException('customer_id inválido');
        customer = await trx('commercial.customers')
          .where({ id: dto.customer_id })
          .whereNull('deleted_at')
          .first();
        if (!customer) throw new NotFoundException(`Customer ${dto.customer_id} no encontrado`);
      }

      // J12.0.x: liga la orden entregada para itemizar la Carta Porte (multi-drop).
      if (dto.order_id) {
        if (!UUID_REGEX.test(dto.order_id)) throw new BadRequestException('order_id inválido');
        const o = await trx('commercial.orders').where({ id: dto.order_id }).first();
        if (!o) throw new NotFoundException(`Order ${dto.order_id} no encontrada`);
      }

      // Carta Porte: domicilio de destino. Reusa el del cliente si no se da uno.
      const fiscalAddress = customer?.billing_address
        ? (typeof customer.billing_address === 'string' ? JSON.parse(customer.billing_address) : customer.billing_address)
        : null;

      const [row] = await trx('logistics.guide_recipients')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          guide_id: guideId,
          customer_id: dto.customer_id || null,
          order_id: dto.order_id || null,
          customer_name: dto.customer_name.trim(),
          address: dto.address || null,
          fiscal_address: fiscalAddress ? JSON.stringify(fiscalAddress) : null,
          boxes_count: dto.boxes_count || 0,
          weight_kg: dto.weight_kg || 0,
          value: dto.value || 0,
          status: 'pendiente',
          notes: dto.notes || null,
        })
        .returning('*');
      return row;
    });
  }

  async markRecipientDelivered(recipientId: string, dto: MarkDeliveredDto) {
    if (!UUID_REGEX.test(recipientId)) throw new BadRequestException('recipientId inválido');
    return this.tk.run(async (trx) => {
      const r = await trx('logistics.guide_recipients').where({ id: recipientId }).first();
      if (!r) throw new NotFoundException(`Recipient ${recipientId} no encontrado`);
      if (r.status !== 'pendiente') {
        throw new ConflictException(`Recipient ya está ${r.status}`);
      }
      const [updated] = await trx('logistics.guide_recipients')
        .where({ id: recipientId })
        .update({
          status: 'entregado',
          delivered_at: trx.fn.now(),
          delivered_to: dto.delivered_to || null,
          proof_photo_url: dto.proof_photo_url || null,
          gps_lat: dto.gps_lat ?? null,
          gps_lng: dto.gps_lng ?? null,
          notes: dto.notes || r.notes,
          updated_at: trx.fn.now(),
        })
        .returning('*');
      return updated;
    });
  }

  async removeRecipient(recipientId: string) {
    if (!UUID_REGEX.test(recipientId)) throw new BadRequestException('id inválido');
    return this.tk.run(async (trx) => {
      const r = await trx('logistics.guide_recipients').where({ id: recipientId }).first();
      if (!r) throw new NotFoundException(`Recipient ${recipientId} no encontrado`);
      if (r.status !== 'pendiente') {
        throw new ConflictException(`No se puede borrar recipient en estado ${r.status}`);
      }
      await trx('logistics.guide_recipients').where({ id: recipientId }).del();
      return { deleted: true, id: recipientId };
    });
  }

  // ── Helpers internos ─────────────────────────────────────────────────────

  /** La ruta del embarque con su tarifa de comisión. null = el embarque no tiene ruta. */
  private async tarifaDeRuta(trx: Knex.Transaction, routeId: string | null): Promise<TarifaDeRuta | null> {
    if (!routeId) return null;
    const r = await trx('logistics.routes').where({ id: routeId }).first('id', 'name', 'driver_commission', 'helper_commission', 'sin_comision');
    if (!r) return null;
    return {
      route_id: r.id,
      nombre: r.name,
      driver: r.driver_commission == null ? null : Number(r.driver_commission),
      helper: r.helper_commission == null ? null : Number(r.helper_commission),
      sin_comision: !!r.sin_comision,
    };
  }

  /** Tarifas de viático por comida (`config_finance`, categoría `viatico`). */
  async tarifasViatico(trx: Knex.Transaction): Promise<TarifasViatico> {
    const rows = await trx('logistics.config_finance').where({ category: 'viatico', active: true }).select('key', 'value');
    return tarifasDeViatico(rows);
  }

  /**
   * `[EMB.SIN-TRIPULACION]` El UPDATE de la tripulación no escribió nada. O ya se capturó el horario (el
   * aviso de siempre), o, sin horario, otra persona cambió al chofer después de que se leyó. Se relee la
   * guía, en la misma transacción, para decir cuál de las dos pasó. `[EMB.MAS-AYUDANTES]` `extrasLeidos`: los
   * extras contra los que se guardó (sólo cuando el cuerpo no traía el campo); si ya no son ésos, lo dice.
   */
  private async porQueNoSeGuardo(
    trx: Knex.Transaction, id: string, choferLeido: string | null, avisoDeSiempre: string, extrasLeidos?: unknown,
  ): Promise<ConflictException> {
    const ahora: { driver_id: string | null; departure_time: string | null; arrival_time: string | null; extra_helpers?: unknown } | undefined =
      await trx('logistics.delivery_guides').where({ id }).whereNull('deleted_at').first('driver_id', 'departure_time', 'arrival_time', 'extra_helpers');
    const sinHorario = !!ahora && (!ahora.departure_time || !ahora.arrival_time);
    const otroChofer = !!ahora && (ahora.driver_id ?? null) !== choferLeido;
    const otrosExtras = !!ahora && extrasLeidos !== undefined && !mismosExtrasGuardados(ahora.extra_helpers, extrasLeidos);
    if (sinHorario && otroChofer) return new ConflictException(CHOFER_CAMBIADO_POR_OTRO);
    if (sinHorario && otrosExtras) return new ConflictException(AYUDANTES_CAMBIADOS_POR_OTRO);
    return new ConflictException(avisoDeSiempre);
  }

  /**
   * `[EMB.SIN-TRIPULACION]` Antes de cambiar al chofer de la guía: si lo de este viaje para el chofer que
   * tiene ya está en un vale vivo (no rechazado), no se cambia (409), o el viaje se pagaría dos veces. Pasa
   * al reabrir un viaje ya pagado. Los renglones primero y sus vales después: un renglón sigue vigente aunque
   * su vale se rechace, hasta que se arma el siguiente (`trip-pay.service`).
   */
  private async frenoSiElChoferYaEstaEnUnVale(trx: Knex.Transaction, guiaId: string, choferActual: string | null): Promise<void> {
    if (!choferActual) return;
    const renglones: Array<{ expense_proof_id: string }> = await trx('finance.trip_pay_lines')
      .where({ source: 'guia', source_id: guiaId, driver_id: choferActual, vigente: true })
      .select('expense_proof_id');
    if (!renglones.length) return;
    const vales: Array<{ id: string; folio_solicitud: string | null }> = await trx('finance.expense_proofs')
      .whereIn('id', [...new Set(renglones.map((r) => r.expense_proof_id))])
      .whereNot('status', 'rechazada')
      .select('id', 'folio_solicitud');
    if (vales.length) throw new ConflictException(choferYaEnUnVale(vales.map((v) => v.folio_solicitud)));
  }

  /**
   * `[EMB.MAS-AYUDANTES]` Cada ayudante extra pasa por la misma comprobación que el chofer y los ayudantes
   * 1 y 2. Se llama después de validar la tripulación, que ya topó la lista en 4.
   */
  private async assertAyudantesExtraActivos(trx: Knex.Transaction, ids: ReadonlyArray<string>): Promise<void> {
    for (const [i, v] of ids.entries()) await this.assertDriverActive(trx, v, AYUDANTES_EXTRA_GUIA[i] ?? `helper${i + 3}`);
  }

  private async assertDriverActive(trx: any, driverId: string, field: string): Promise<void> {
    if (!UUID_REGEX.test(driverId)) throw new BadRequestException(`${field} inválido`);
    const d = await trx('logistics.drivers')
      .where({ id: driverId })
      .whereNull('deleted_at')
      .first();
    if (!d) throw new NotFoundException(`Driver ${driverId} no encontrado (${field})`);
    if (!d.active || d.status !== 'activo') {
      throw new ConflictException(`Driver ${d.full_name} no está activo (${field})`);
    }
  }

  private async nextGuideFolio(trx: any): Promise<string> {
    const tenantId = this.tenantCtx.requireTenantId();
    const year = new Date().getFullYear();
    const [{ current_value }] = await trx.raw(
      `
      INSERT INTO logistics.sequences (tenant_id, prefix, year, current_value)
      VALUES (?, 'GUIA', ?, 1)
      ON CONFLICT (tenant_id, prefix, year) DO UPDATE
        SET current_value = logistics.sequences.current_value + 1,
            updated_at = now()
      RETURNING current_value
      `,
      [tenantId, year],
    ).then((r: any) => r.rows);
    return `GUIA-${year}-${String(current_value).padStart(5, '0')}`;
  }
}
