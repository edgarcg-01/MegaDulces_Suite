import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import * as reader from './attendance-reader';
import {
  banderasDe, rechazoDelPaso, textoSemanaCerrada, validarCaptura, PASOS, TODOS_LOS_ESTADOS, TIPOS_INCIDENCIA,
  type Accion, type BanderaIncidencia, type CapturaIncidencia, type EstadoIncidencia,
} from './logic/incidencias';
import { validarFolioImss, type CasoImss } from './logic/folio-imss';
import { RE_FECHA } from './logic/fechas';
import { numerosDe } from './attendance-firma-digital.service';

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `[AU.41]` Las incidencias de una persona, y con qué plaza y número se buscaron (si no tiene reloj, `plazas` va vacío). */
export interface HrIncidenciasDePersona {
  plazas: Array<{ site_code: string; person_code: string }>;
  incidencias: FilaIncidencia[];
}

/**
 * Fase RH · `[RH.1.6]` — INCIDENCIAS: captura, flujo de 6 estados, bitácora y el candado de la
 * semana cerrada. Traslado de las rutas de `mega-talento-90/api/src/incidencias.ts`; las reglas
 * puras viven en `logic/incidencias.ts`.
 *
 *   · Cada paso corre en UNA transacción con la fila tomada `FOR UPDATE`, y deja su renglón en
 *     `hr.attendance_incident_log` (sólo agregar: `app_runtime` no puede editarla ni borrarla).
 *   · Nada se borra: quitar es ANULAR, con quién, cuándo y por qué.
 *   · Una semana cerrada para prenómina no se toca: capturar, calificar o quitar algo en ella
 *     responde 409 hasta que se reabra. Auditar sí se puede: es justo lo que se hace sobre lo cerrado.
 *
 * ══ LA INCIDENCIA ES EL ÚNICO MECANISMO (decisión de `[RH.1.5]`) ══
 * Mega Talento tenía dos formas de justificar un día: la incidencia (tipada) y la "revisión"
 * (`asistencia_revision`, texto libre). La revisión excusaba por coincidencia de palabras y se
 * escribía SIN pasar por el candado de semana cerrada: justificar con ella cambiaba el número de
 * una semana ya pagada. En la Suite no se escribe: sus filas viejas se leen (para que los números
 * históricos salgan igual) y todo lo nuevo entra como incidencia.
 */

/** Quién da el paso, con lo que el controlador sabe de sus permisos. */
export interface ActorIncidencia {
  puedeCalificar: boolean;
  puedeAuditar: boolean;
}

export interface FilaIncidencia {
  id: string;
  site_code: string;
  person_code: string;
  incident_type: string;
  date_from: string;
  date_to: string;
  minutes: number | null;
  note: string | null;
  status: EstadoIncidencia;
  authorized_by_name: string | null;
  base_schedule_minutes: number | null;
  /** `[RH.17.2]` Horario distinto: salida (minuto del día) y comida (minutos) de ese día. */
  end_minutes: number | null;
  break_minutes: number | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  rated_by: string | null;
  rated_by_name: string | null;
  rated_at: string | null;
  rejection_reason: string | null;
  audited_by: string | null;
  audited_by_name: string | null;
  audited_at: string | null;
  audit_note: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
  /** `[NE.4.3]` Incapacidad: folio del IMSS y caso. Null = todavía no se captura. */
  imss_folio: string | null;
  imss_case: CasoImss | null;
  hd_30d?: number | null;
  banderas?: BanderaIncidencia[];
  /** `[RH.13.2]` Derivado, no es columna: el nombre de la persona en esa plaza (ver `NOMBRE_EN_LA_PLAZA`). */
  person_name?: string | null;
}

const SELECT_FILA = `
  i.id, i.site_code, i.person_code, i.incident_type,
  to_char(i.date_from, 'YYYY-MM-DD') AS date_from, to_char(i.date_to, 'YYYY-MM-DD') AS date_to,
  i.minutes, i.note, i.status, i.authorized_by_name, i.base_schedule_minutes,
  i.created_by, i.created_by_name, i.created_at, i.rated_by, i.rated_by_name, i.rated_at, i.rejection_reason,
  i.audited_by, i.audited_by_name, i.audited_at, i.audit_note,
  i.voided_by, i.voided_by_name, i.voided_at, i.void_reason, i.imss_folio, i.imss_case`;

/**
 * `[RH.13.2]` El nombre de la persona detrás del código, en ESA plaza. La misma regla que el directorio y el
 * padrón (`attendance-reader.ts`): manda el enrolamiento ligado a una persona de la Suite (su nombre) y, si no hay
 * persona, el nombre con el que está en el reloj; entre iguales, el visto más recientemente. Antes la lista daba
 * sólo el número («#101») y RH tenía que ir a otra pantalla para saber de quién era la falta que calificaba.
 * Sin ningún nombre, null: la pantalla muestra el número y no inventa uno.
 */
const NOMBRE_EN_LA_PLAZA = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(NULLIF(btrim(u.nombre), ''), NULLIF(btrim(e.device_name), '')) AS nombre
      FROM hr.device_enrollments e
      JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      LEFT JOIN identity.users u ON u.id = e.user_id
     WHERE d.tenant_id = i.tenant_id AND d.site_code = i.site_code
       AND COALESCE(e.person_code, e.device_user_id) = i.person_code
     ORDER BY (u.id IS NULL), e.last_seen_at DESC NULLS LAST
     LIMIT 1
  ) quien ON true`;

@Injectable()
export class HrAttendanceIncidentsService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  tipos(): typeof TIPOS_INCIDENCIA {
    return TIPOS_INCIDENCIA;
  }

  private quien(): { id: string | null; nombre: string | null } {
    const c = this.tenantCtx.get();
    return { id: c?.userId ?? null, nombre: c?.username ?? null };
  }

  /**
   * Las incidencias que TOCAN el rango. Sin `statuses`, todas menos las anuladas (la bandeja);
   * con `statuses=todas`, también las anuladas (la auditoría).
   */
  async listar(f: { site_code?: string; date_from?: string; date_to?: string; person_code?: string; statuses?: string }): Promise<FilaIncidencia[]> {
    if (!f.site_code || !RE_FECHA.test(String(f.date_from)) || !RE_FECHA.test(String(f.date_to))) {
      throw new BadRequestException('Faltan site_code, date_from y date_to (yyyy-MM-dd).');
    }
    let estados: EstadoIncidencia[] = TODOS_LOS_ESTADOS.filter((e) => e !== 'anulada');
    if (f.statuses === 'todas') estados = TODOS_LOS_ESTADOS;
    else if (f.statuses) estados = f.statuses.split(',').filter((e): e is EstadoIncidencia => (TODOS_LOS_ESTADOS as string[]).includes(e));
    return this.tk.run(this.tenantCtx.requireTenantId(), async (trx) => {
      if (!estados.length) return [];
      // Un marcador por estado: knex expande un arreglo como lista, así que `ANY(?)` no sirve.
      const params: string[] = [String(f.site_code), String(f.date_to), String(f.date_from), ...estados];
      let filtro = '';
      if (f.person_code) { params.push(f.person_code); filtro = ' AND i.person_code = ?'; }
      const { rows } = await trx.raw<{ rows: FilaIncidencia[] }>(`
        SELECT ${await this.selectFila(trx)}, quien.nombre AS person_name,
               CASE WHEN i.incident_type = 'horario_distinto' THEN (
                 SELECT count(*)::int FROM hr.attendance_incidents j
                  WHERE j.site_code = i.site_code AND j.person_code = i.person_code
                    AND j.incident_type = 'horario_distinto' AND j.status NOT IN ('anulada', 'rechazada')
                    AND j.date_from BETWEEN i.date_from - 29 AND i.date_from) END AS hd_30d
          FROM hr.attendance_incidents i${NOMBRE_EN_LA_PLAZA}
         WHERE i.site_code = ? AND i.date_from <= ?::date AND i.date_to >= ?::date
           AND i.status IN (${estados.map(() => '?').join(', ')})${filtro}
         ORDER BY i.date_from, i.created_at`, params);
      return rows.map((r) => ({ ...r, banderas: banderasDe(r) }));
    });
  }

  /**
   * `[AU.41]` Las incidencias de UNA persona de la Suite, en todas sus plazas, de la más nueva a la más vieja (la
   * pestaña Asistencia de su ficha en Personas). Se resuelve por los relojes ligados a su usuario (`numerosDe`, lo
   * mismo que usan sus firmas), NO por `attendance_incidents.user_id`: la captura no lo llena. Medido en prod el
   * 2026-12-03: 101 de 411 incidencias traen `user_id`; por la liga del reloj ligan las 411.
   * Sin anuladas. Tope de 200 renglones: la ficha es un resumen; lo completo vive en RH › Incidencias.
   */
  async deLaPersona(f: { user_id?: string; date_from?: string; date_to?: string }): Promise<HrIncidenciasDePersona> {
    if (!f.user_id || !RE_UUID.test(f.user_id) || !RE_FECHA.test(String(f.date_from)) || !RE_FECHA.test(String(f.date_to))) {
      throw new BadRequestException('Faltan user_id, date_from y date_to (yyyy-MM-dd).');
    }
    const userId = f.user_id;
    return this.tk.run(this.tenantCtx.requireTenantId(), async (trx) => {
      const plazas = await numerosDe(trx, userId);
      if (!plazas.length) return { plazas, incidencias: [] };
      const pares = plazas.map(() => '(?, ?)').join(', ');
      const params: string[] = [String(f.date_to), String(f.date_from), ...plazas.flatMap((p) => [p.site_code, p.person_code])];
      const { rows } = await trx.raw<{ rows: FilaIncidencia[] }>(`
        SELECT ${await this.selectFila(trx)}, quien.nombre AS person_name
          FROM hr.attendance_incidents i${NOMBRE_EN_LA_PLAZA}
         WHERE i.date_from <= ?::date AND i.date_to >= ?::date
           AND i.status <> 'anulada'
           AND (i.site_code, i.person_code) IN (VALUES ${pares})
         ORDER BY i.date_from DESC, i.created_at DESC
         LIMIT 200`, params);
      return { plazas, incidencias: rows.map((r) => ({ ...r, banderas: banderasDe(r) })) };
    });
  }

  async bitacora(id: string): Promise<unknown[]> {
    return this.tk.run(this.tenantCtx.requireTenantId(), (trx) =>
      trx('hr.attendance_incident_log').where({ incident_id: id }).orderBy([{ column: 'acted_at' }, { column: 'id' }])
        .select('action', 'status_before', 'status_after', 'actor_id', 'actor_name', 'acted_at', 'detail'));
  }

  /** Captura. Quien puede calificar la deja calificada, salvo que la entregue a propósito. */
  async capturar(body: CapturaIncidencia, actor: ActorIncidencia): Promise<FilaIncidencia> {
    const v = validarCaptura(body);
    if (!v.ok) throw new BadRequestException(v.error);
    const c = v.valor;
    const q = this.quien();
    const directa = actor.puedeCalificar && !c.deliver;
    return this.tk.run(this.tenantCtx.requireTenantId(), async (trx) => {
      if (!(await reader.sitioExiste(trx, c.site_code))) throw new NotFoundException(`No existe el sitio de checado "${c.site_code}".`);
      await this.exigirSemanaAbierta(trx, c.site_code, c.date_from, c.date_to);
      // `[RH.17.2]` La salida y la comida del día sólo se guardan si la migración ya está; si no, se dice (no se pierden
      // en silencio). Sin ellas, el Horario distinto se captura igual que siempre.
      const completo = await reader.tieneHorarioCompleto(trx);
      if (!completo && (c.end_minutes !== null || c.break_minutes !== null)) {
        throw new BadRequestException('Todavía no se puede guardar la salida ni la comida de ese día: falta una actualización de la base '
          + '(avísale a Sistemas). Mientras, captura el Horario distinto sólo con la entrada.');
      }
      const [fila] = await trx('hr.attendance_incidents').insert({
        tenant_id: this.tenantCtx.requireTenantId(),
        site_code: c.site_code, person_code: c.person_code, incident_type: c.incident_type,
        date_from: c.date_from, date_to: c.date_to, note: c.note, minutes: c.minutes,
        imss_folio: c.imss_folio, imss_case: c.imss_case,
        authorized_by_name: c.authorized_by_name, base_schedule_minutes: c.base_schedule_minutes,
        ...(completo ? { end_minutes: c.end_minutes, break_minutes: c.break_minutes } : {}),
        status: directa ? 'calificada' : 'capturada',
        user_id: await this.usuarioDe(trx, c.site_code, c.person_code),
        created_by: q.id, created_by_name: q.nombre,
        rated_by: directa ? q.id : null, rated_by_name: directa ? q.nombre : null, rated_at: directa ? trx.fn.now() : null,
      }).returning('id');
      const id = typeof fila === 'object' ? (fila as { id: string }).id : fila;
      const r = await this.leer(trx, id);
      await this.registrar(trx, r, 'creada', null, directa ? 'Capturada y calificada por quien califica.' : 'Entregada para calificar.');
      return { ...r, banderas: banderasDe(r) };
    });
  }

  /**
   * `[NE.4.3]` Completar o corregir el folio del IMSS de una incapacidad. El papel llega después de la falta,
   * así que se puede aunque la semana ya esté cerrada: el folio no cambia la asistencia, sólo lo que se manda a
   * NomiPAQ. No en una anulada ni en una rechazada. Repetir el mismo folio no cambia nada.
   */
  async completarFolio(id: string, b: { imss_folio?: unknown; imss_case?: unknown }): Promise<FilaIncidencia> {
    return this.tk.run(this.tenantCtx.requireTenantId(), async (trx) => {
      const { rows: [actual] } = await trx.raw<{ rows: FilaIncidencia[] }>(
        `SELECT ${await this.selectFila(trx)} FROM hr.attendance_incidents i WHERE i.id = ? FOR UPDATE`, [id]);
      if (!actual) throw new NotFoundException('Esa incidencia ya no existe.');
      if (actual.status === 'anulada' || actual.status === 'rechazada') {
        throw new ConflictException(`Esa incidencia está ${actual.status}: ya no lleva folio.`);
      }
      const v = validarFolioImss(actual.incident_type, b?.imss_folio, b?.imss_case);
      if (!v.ok) throw new BadRequestException(v.error);
      if (v.folio === null) throw new BadRequestException('Escribe el folio del IMSS.');
      if (actual.imss_folio === v.folio && actual.imss_case === v.caso) {
        const igual = await this.leer(trx, id);
        return { ...igual, banderas: banderasDe(igual) };
      }
      await trx('hr.attendance_incidents').where({ id })
        .update({ imss_folio: v.folio, imss_case: v.caso, updated_at: trx.fn.now() });
      const r = await this.leer(trx, id);
      const antes = actual.imss_folio ? ` (antes ${actual.imss_folio})` : '';
      await this.registrar(trx, r, 'editada', actual.status, `Folio del IMSS ${v.folio}, ${v.caso}${antes}.`);
      return { ...r, banderas: banderasDe(r) };
    });
  }

  /** Un paso sobre una incidencia guardada: calificar, rechazar, anular o auditar. */
  async paso(id: string, accion: string, motivo: string, actor: ActorIncidencia): Promise<FilaIncidencia> {
    if (!(accion in PASOS)) throw new NotFoundException('Paso desconocido.');
    return this.tk.run(this.tenantCtx.requireTenantId(), (trx) => this.pasoEnTrx(trx, id, accion as Accion, motivo, actor));
  }

  /**
   * `[RH.29.6]` El mismo paso, dentro de una transacción que ya está abierta: así «reabrir y quitar» (cierres) es UNA
   * sola escritura — si el paso se rechaza, tampoco se reabre nada.
   */
  async pasoEnTrx(trx: Knex.Transaction, id: string, a: Accion, motivo: string, actor: ActorIncidencia): Promise<FilaIncidencia> {
    const q = this.quien();
    {
      const { rows: [actual] } = await trx.raw<{ rows: FilaIncidencia[] }>(
        `SELECT ${await this.selectFila(trx)} FROM hr.attendance_incidents i WHERE i.id = ? FOR UPDATE`, [id]);
      if (!actual) throw new NotFoundException('Esa incidencia ya no existe.');
      const rechazo = rechazoDelPaso(a, actual, { id: q.id, nombre: q.nombre, ...actor }, motivo);
      if (rechazo) throw new HttpException(rechazo.error, rechazo.status);
      if (a !== 'auditar') await this.exigirSemanaAbierta(trx, actual.site_code, actual.date_from, actual.date_to);

      const ahora = trx.fn.now();
      const sets: Record<Accion, Record<string, unknown>> = {
        calificar: { rated_by: q.id, rated_by_name: q.nombre, rated_at: ahora },
        rechazar:  { rated_by: q.id, rated_by_name: q.nombre, rated_at: ahora, rejection_reason: motivo },
        anular:    { voided_by: q.id, voided_by_name: q.nombre, voided_at: ahora, void_reason: motivo },
        auditar:   { audited_by: q.id, audited_by_name: q.nombre, audited_at: ahora, audit_note: motivo || null },
      };
      await trx('hr.attendance_incidents').where({ id })
        .update({ ...sets[a], status: PASOS[a].hacia, updated_at: ahora });
      const r = await this.leer(trx, id);
      await this.registrar(trx, r, PASOS[a].hacia, actual.status, motivo || null);
      return { ...r, banderas: banderasDe(r) };
    }
  }

  private async exigirSemanaAbierta(trx: Knex.Transaction, site: string, desde: string, hasta: string): Promise<void> {
    const cerrado = await reader.cierreQueToca(trx, site, desde, hasta);
    if (cerrado) throw new ConflictException(textoSemanaCerrada(cerrado));
  }

  /** La persona de la Suite detrás del código del reloj, si ya está ligada. */
  private async usuarioDe(trx: Knex.Transaction, site: string, personCode: string): Promise<string | null> {
    const r = await trx('hr.device_enrollments as e')
      .join('hr.attendance_devices as d', function () { this.on('d.tenant_id', 'e.tenant_id').andOn('d.id', 'e.device_id'); })
      .where('d.site_code', site).whereRaw('COALESCE(e.person_code, e.device_user_id) = ?', [personCode])
      .whereNotNull('e.user_id').first('e.user_id');
    return r?.user_id ?? null;
  }

  private async leer(trx: Knex.Transaction, id: string): Promise<FilaIncidencia> {
    const { rows: [r] } = await trx.raw<{ rows: FilaIncidencia[] }>(
      `SELECT ${await this.selectFila(trx)}, quien.nombre AS person_name FROM hr.attendance_incidents i${NOMBRE_EN_LA_PLAZA} WHERE i.id = ?`, [id]);
    return r;
  }

  /** `[RH.17.2]` La fila con la salida y la comida del Horario distinto; NULL mientras no exista la migración. */
  private async selectFila(trx: Knex.Transaction): Promise<string> {
    return `${SELECT_FILA}, ${reader.columnasHorarioCompleto(await reader.tieneHorarioCompleto(trx))}`;
  }

  /** La bitácora: la fila completa después de cada acción. */
  async registrar(trx: Knex.Transaction, fila: FilaIncidencia, accion: string, antes: string | null, detalle: string | null): Promise<void> {
    const q = this.quien();
    // La foto es la de la FILA de la tabla: el nombre es derivado (puede cambiar después) y no entra.
    const { person_name: _derivado, ...filaDeLaTabla } = fila;
    await trx('hr.attendance_incident_log').insert({
      tenant_id: this.tenantCtx.requireTenantId(), incident_id: fila.id, action: accion,
      status_before: antes, status_after: fila.status, actor_id: q.id, actor_name: q.nombre,
      detail: detalle, row_snapshot: JSON.stringify(filaDeLaTabla),
      // `now()` es la hora de la TRANSACCIÓN: el cierre escribe varios pasos en una sola, y con
      // `now()` quedarían empatados y su orden sería al azar.
      acted_at: trx.raw('clock_timestamp()'),
    });
  }
}
