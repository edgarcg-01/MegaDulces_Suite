import type { Knex } from 'knex';
import type { HrTurnoAsignado } from '@megadulces/contracts';
import { configEfectiva } from './logic/config-reglas';
import type { ReglaConfig } from './logic/tipos';
import type { FichaPadron, FilaDia, HorarioAsignado, IncidenciaVigente } from './logic/asistencia-persona';
import type { ChecadaDetector, HorarioSitio, PersonaDetector } from './logic/detector';
import { ESTADOS_VIGENTES, type EstadoIncidencia } from './logic/incidencias';
import { esPromotora } from './logic/tipos';
import type { FilaChecoEnSemana } from './logic/sin-identificar';
import type { FilaEstancia, PersonaMultisitio } from './logic/cruces';

/**
 * Fase RH · `[RH.1.5]` — lo que la lógica de asistencia lee de la base. Una sola puerta para el
 * agente, la pantalla y el cierre, para que los tres vean lo mismo.
 *
 * Todas las funciones reciben la transacción YA dentro del tenant (`TenantKnexService.run`): el
 * RLS forzado de `hr.*` e `identity.*` hace el aislamiento.
 *
 * ── Las checadas salen de `hr.v_site_punches` ──
 * La vista de `[RH.1.1]` tiene la forma de la tabla `checadas` de Mega Talento: sitio, código de
 * la persona EN EL SITIO, fecha y hora de pared. Se filtra por `punched_at` con un margen de un
 * día a cada lado (lo que usa el índice por reloj) y luego por la hora de pared exacta: el corte
 * del día es el del reloj, no el de UTC.
 *
 * ── `tipo` (entrada/salida) NO se usa, a propósito ──
 * Medido en Mega Talento el 2026-10-07: de 214 mil checadas sólo 10,220 traen tipo, todas del
 * agente entre el 13/01 y el 17/08/2026; desde el 18/08 no llega ninguno. Usarlo encendería las
 * ramas "con tipo" de cuatro reglas sólo para ese tramo de la historia (y el lector de la Fase CH
 * también lo decodificaba, a su manera). Sin tipo, la paridad contra Mega Talento sobre semanas
 * reales dio 0 diferencias. El dato queda guardado; usarlo es una decisión de RH sobre relojes
 * que lo marquen bien, no de la mudanza.
 *
 * ── Fechas con `to_char` ──
 * Toda fecha sale como texto 'yyyy-MM-dd': un `date` de pg convertido en JS se corre un día en MX
 * (GOTCHAS, LC.16).
 */

/** Las checadas con fecha anterior a ésta son basura de reloj sin hora (Mega Talento: `DATO_VALIDO`). */
export const DATO_VALIDO_DESDE = '2023-01-01';

export async function cargarConfig(trx: Knex.Transaction, siteCode: string): Promise<ReglaConfig> {
  const rows: Array<{ site_code: string | null; config: unknown }> = await trx('hr.attendance_rules')
    .whereNull('site_code').orWhere('site_code', siteCode).select('site_code', 'config');
  const global = rows.find((r) => r.site_code === null)?.config;
  const propia = rows.find((r) => r.site_code === siteCode)?.config;
  return configEfectiva(siteCode, global, propia);
}

export async function sitioExiste(trx: Knex.Transaction, siteCode: string): Promise<boolean> {
  return !!(await trx('hr.attendance_sites').where({ code: siteCode }).first('code'));
}

// ── Padrón ──────────────────────────────────────────────────────────────────────────────────

interface FilaPadron {
  code: string;
  /** `[RH.1.4b]` La ficha de la persona en ESTA plaza (`hr.person_site_profiles`); null si no tiene. */
  report_section: string | null;
  is_promoter: boolean | null;
  site_active: boolean | null;
  device_name: string | null;
  user_id: string | null;
  nombre: string | null;
  status: string | null;
  deleted_at: string | null;
  department_code: string | null;
  department_name: string | null;
  position_name: string | null;
  schedule_id: string | null;
}

/**
 * El padrón del sitio: los códigos de sus relojes LIGADOS a una persona de la Suite (ADR-084 D1:
 * la persona es `identity.users`), sin los que RH marcó `ignorado` (el `padron_depurado` de Mega
 * Talento). Es el equivalente de la tabla `empleados` de allá.
 *
 * Un código SIN ligar no es del padrón: entra al cálculo sólo si checó en el periodo, y sale
 * marcado `fuera_del_padron`. Es lo que hace Mega Talento con un código sin ficha. Medido en la
 * paridad del 2026-10-07: tomar todo código enrolado como padrón listaba 12 códigos viejos sin
 * ficha (uno sin checar desde 2025) que allá no aparecen.
 *
 * Si el mismo código aparece en dos relojes del sitio, manda el que está ligado y, entre iguales,
 * el que se vio más recientemente.
 *
 * `activo`: la persona está `invited`/`active` y no borrada. `suspended` cuenta como baja: sus
 * ausencias se esperan.
 */
/**
 * `[RH.1.4b]` El «departamento» que ve la asistencia: la SECCIÓN del reporte de RH de esa ficha (lo que
 * Mega Talento llama departamento: «SUC.PADRE HIDALGO», «STAFF LA PIEDAD», «PROMOTORAS»…). Sólo si la
 * ficha no tiene sección se usa el departamento de la Suite, con su nombre y su código.
 */
export function departamentoDeFicha(r: { report_section?: string | null; department_name?: string | null; department_code?: string | null }): string | null {
  const seccion = String(r.report_section || '').trim();
  if (seccion) return seccion;
  return [r.department_name, r.department_code].filter(Boolean).join(' · ') || null;
}

export async function padron(trx: Knex.Transaction, siteCode: string): Promise<{
  fichas: Map<string, FichaPadron>;
  personas: PersonaDetector[];
}> {
  const { rows } = await trx.raw<{ rows: FilaPadron[] }>(`
    WITH enr AS (
      SELECT DISTINCT ON (COALESCE(e.person_code, e.device_user_id))
             COALESCE(e.person_code, e.device_user_id) AS code,
             e.device_name, e.user_id
        FROM hr.device_enrollments e
        JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
       WHERE d.site_code = ? AND e.match_status <> 'ignorado'
       ORDER BY COALESCE(e.person_code, e.device_user_id), (e.user_id IS NULL), e.last_seen_at DESC
    )
    SELECT enr.code, enr.device_name, enr.user_id,
           u.nombre, u.status, u.deleted_at::text AS deleted_at,
           u.department_code, dep.name AS department_name, pos.name AS position_name,
           ps.schedule_id,
           psp.report_section, psp.is_promoter, psp.is_active AS site_active
      FROM enr
      LEFT JOIN identity.users u ON u.id = enr.user_id
      LEFT JOIN identity.departments dep ON dep.tenant_id = u.tenant_id AND dep.code = u.department_code AND dep.deleted_at IS NULL
      LEFT JOIN identity.positions pos ON pos.tenant_id = u.tenant_id AND pos.code = u.position_code AND pos.deleted_at IS NULL
      LEFT JOIN hr.person_schedules ps ON ps.site_code = ? AND ps.person_code = enr.code
      LEFT JOIN hr.person_site_profiles psp ON psp.site_code = ? AND psp.person_code = enr.code`, [siteCode, siteCode, siteCode]);

  const fichas = new Map<string, FichaPadron>();
  const personas: PersonaDetector[] = [];
  for (const r of rows) {
    const ligado = !!r.user_id && r.status !== null;   // status nunca es nulo si la persona existe
    if (!ligado) continue;
    // `[RH.1.4b]` Activa = la persona Y su ficha en ESTA plaza: quien se mudó tiene la ficha vieja de baja
    // y no debe volver a salir con faltas en la plaza que dejó (Mega Talento mide por ficha).
    const activo = (r.status === 'invited' || r.status === 'active') && !r.deleted_at && r.site_active !== false;
    const departamento = departamentoDeFicha(r);
    const ficha: FichaPadron = {
      userId: r.user_id,
      registrado: true,
      nombre: r.nombre || r.device_name || null,
      nombreCompleto: r.nombre,
      departamento,
      puesto: r.position_name,
      fotoUrl: null,
      activo,
      es_promotora: r.is_promoter === true,
    };
    fichas.set(r.code, ficha);
    personas.push({
      codigo: r.code,
      nombre: ficha.nombre || r.code,
      horarioId: r.schedule_id,
      excluida: !activo || esPromotora({ es_promotora: ficha.es_promotora, departamento }),
    });
  }
  return { fichas, personas };
}

/**
 * `[RH.1.7c]` El directorio de TODAS las plazas: para buscar a alguien sin saber dónde checa (el «Buscar en todas
 * las plazas» de Mega Talento). La misma regla que `padron`, sitio por sitio: un renglón por código del sitio, manda
 * el que está ligado a una persona y, entre iguales, el visto más recientemente; sin los que RH marcó `ignorado` y
 * sólo de sitios activos. A diferencia del padrón, INCLUYE los códigos sin ligar (con el nombre del reloj): son
 * justo los que RH más busca, porque salen en el reporte «fuera del padrón».
 */
export interface FilaDirectorio {
  site_code: string;
  site_name: string;
  codigo: string;
  nombre: string;
  departamento: string | null;
  ligado: boolean;
  promotora: boolean;
}

export async function directorio(trx: Knex.Transaction): Promise<FilaDirectorio[]> {
  const { rows } = await trx.raw<{ rows: Array<{
    site_code: string; site_name: string; code: string; device_name: string | null; user_id: string | null;
    nombre: string | null; status: string | null; department_code: string | null; department_name: string | null;
    report_section: string | null; is_promoter: boolean | null;
  }> }>(`
    SELECT DISTINCT ON (d.site_code, COALESCE(e.person_code, e.device_user_id))
           d.site_code, s.name AS site_name, COALESCE(e.person_code, e.device_user_id) AS code,
           e.device_name, e.user_id, u.nombre, u.status, u.department_code, dep.name AS department_name,
           psp.report_section, psp.is_promoter
      FROM hr.device_enrollments e
      JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      JOIN hr.attendance_sites s ON s.tenant_id = d.tenant_id AND s.code = d.site_code AND s.is_active
      LEFT JOIN identity.users u ON u.id = e.user_id
      LEFT JOIN identity.departments dep ON dep.tenant_id = u.tenant_id AND dep.code = u.department_code AND dep.deleted_at IS NULL
      LEFT JOIN hr.person_site_profiles psp ON psp.tenant_id = d.tenant_id AND psp.site_code = d.site_code
                                           AND psp.person_code = COALESCE(e.person_code, e.device_user_id)
     WHERE e.match_status <> 'ignorado'
     ORDER BY d.site_code, COALESCE(e.person_code, e.device_user_id), (e.user_id IS NULL), e.last_seen_at DESC`);
  return rows.map((r) => {
    const ligado = !!r.user_id && r.status !== null;   // el mismo criterio que `padron`: la persona existe
    const departamento = ligado ? departamentoDeFicha(r) : null;
    return {
      site_code: r.site_code, site_name: r.site_name, codigo: r.code,
      nombre: (ligado && r.nombre) || r.device_name || r.code,
      departamento, ligado, promotora: ligado && esPromotora({ es_promotora: r.is_promoter === true, departamento }),
    };
  });
}

// ── Horarios ────────────────────────────────────────────────────────────────────────────────

export async function horariosDelSitio(trx: Knex.Transaction, siteCode: string): Promise<HorarioSitio[]> {
  const rows: Array<{
    id: string; name: string; weekdays: number[]; entrada: string; salida: string;
    comida_ini: string | null; comida_fin: string | null; tolerance_minutes: number; is_active: boolean;
  }> = await trx('hr.work_schedules').where({ site_code: siteCode }).orderBy('name').select(
    'id', 'name', 'weekdays', 'tolerance_minutes', 'is_active',
    trx.raw(`to_char(starts_at, 'HH24:MI') AS entrada`),
    trx.raw(`to_char(ends_at, 'HH24:MI') AS salida`),
    trx.raw(`to_char(lunch_starts_at, 'HH24:MI') AS comida_ini`),
    trx.raw(`to_char(lunch_ends_at, 'HH24:MI') AS comida_fin`),
  );
  return rows.map((r) => ({
    id: r.id, nombre: r.name, dias: (r.weekdays || []).map(Number), entrada: r.entrada, salida: r.salida,
    inicioComida: r.comida_ini, finComida: r.comida_fin, toleranciaMin: r.tolerance_minutes || 0, activo: r.is_active,
  }));
}

/**
 * `[RH.6.3]` Los horarios guardados en `shifts`, si son válidos y coinciden con sus entradas
 * (`shift_starts`). Copia de `horariosDeFila` de Mega Talento 8396d3c. Si no cuadran, null: manda
 * lo de las columnas, como si fuera uno solo.
 */
export function horariosDeFila(shifts: unknown, turnos: string[]): HrTurnoAsignado[] | null {
  const lista = Array.isArray(shifts) ? (shifts as Array<Record<string, unknown> | null>) : null;
  if (!lista || lista.length < 2 || lista.length !== turnos.length) return null;
  const out: HrTurnoAsignado[] = [];
  for (const h of lista) {
    if (!h || typeof h['entrada'] !== 'string' || typeof h['salida'] !== 'string') return null;
    out.push({ entrada: h['entrada'], salida: h['salida'], comidaMin: Number(h['comidaMin']) || 0 });
  }
  return out;
}

/**
 * Los horarios que RH confirmó por persona. Con UNA entrada y salida es un horario COMPLETO
 * (asignado desde el portal): contra él se miden retardo, faltas, salida antes y comida. Sin
 * salida es una confirmación de entrada (la del bot), y con 2–3 entradas es un rotativo.
 */
export async function confirmados(trx: Knex.Transaction, siteCode: string): Promise<{
  turnos: Map<string, string[]>;
  asignados: Map<string, HorarioAsignado>;
}> {
  const rows: Array<{
    person_code: string; turnos: string[] | null; salida: string | null; lunch_minutes: number | null;
    works_saturday: boolean; sab_ent: string | null; sab_sal: string | null; shifts: unknown;
    confirmed_by_name: string | null; updated_at: string | null;
  }> = await trx('hr.person_schedules').where({ site_code: siteCode }).select(
    'person_code', 'lunch_minutes', 'works_saturday', 'confirmed_by_name', 'shifts',
    trx.raw(`ARRAY(SELECT to_char(t, 'HH24:MI') FROM unnest(shift_starts) t ORDER BY t) AS turnos`),
    trx.raw(`to_char(ends_at, 'HH24:MI') AS salida`),
    trx.raw(`to_char(saturday_starts_at, 'HH24:MI') AS sab_ent`),
    trx.raw(`to_char(saturday_ends_at, 'HH24:MI') AS sab_sal`),
    trx.raw(`to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at`),
  );
  const turnos = new Map<string, string[]>();
  const asignados = new Map<string, HorarioAsignado>();
  for (const r of rows) {
    const t = (r.turnos || []).filter(Boolean);
    if (!t.length) continue;
    turnos.set(r.person_code, t);
    // `[RH.6.3]` Con varios horarios (`shifts`), cada uno completo; con uno, el de las columnas.
    const varios = r.salida ? horariosDeFila(r.shifts, t) : null;
    if (r.salida && (t.length === 1 || varios)) {
      const primero = varios ? varios[0] : { entrada: t[0], salida: r.salida, comidaMin: Number(r.lunch_minutes) || 0 };
      asignados.set(r.person_code, {
        ...primero, horarios: varios || [primero],
        sabado: !!r.works_saturday, sabadoEntrada: r.sab_ent, sabadoSalida: r.sab_sal,
        asignadoPor: r.confirmed_by_name, actualizadoEn: r.updated_at,
      });
    }
  }
  return { turnos, asignados };
}

// ── Checadas ────────────────────────────────────────────────────────────────────────────────

/** El filtro común: sitio + rango de fechas de pared, con el margen que usa el índice. */
const FILTRO_RANGO = `
  site_code = ?
  AND punched_at >= (?::date - 1)::timestamptz AND punched_at < (?::date + 2)::timestamptz
  AND punched_local >= ?::date AND punched_local < (?::date + 1)
  AND punched_local >= '${DATO_VALIDO_DESDE}'::date`;
const bindRango = (siteCode: string, desde: string, hasta: string): string[] => [siteCode, desde, hasta, desde, hasta];

/**
 * `[RH.7.4]` Las personas enroladas en MÁS DE UN sitio, con sus altas (plaza + código) y si en alguna ficha es
 * promotora. Las de una sola plaza no pueden cruzar: ni se leen sus checadas.
 */
export async function personasMultisitio(trx: Knex.Transaction): Promise<PersonaMultisitio[]> {
  const { rows } = await trx.raw<{ rows: Array<{ user_id: string; site_code: string; codigo: string; nombre: string | null; promotora: boolean }> }>(`
    WITH enr AS (
      SELECT DISTINCT e.user_id, d.site_code, COALESCE(e.person_code, e.device_user_id) AS codigo
        FROM hr.device_enrollments e
        JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
       WHERE e.user_id IS NOT NULL AND e.match_status <> 'ignorado' AND d.site_code IS NOT NULL
    ), multi AS (SELECT user_id FROM enr GROUP BY user_id HAVING count(DISTINCT site_code) > 1)
    SELECT enr.user_id, enr.site_code, enr.codigo, u.nombre, COALESCE(psp.is_promoter, false) AS promotora
      FROM enr
      JOIN multi USING (user_id)
      JOIN identity.users u ON u.id = enr.user_id
      LEFT JOIN hr.person_site_profiles psp ON psp.site_code = enr.site_code AND psp.person_code = enr.codigo`);
  const porPersona = new Map<string, PersonaMultisitio>();
  for (const r of rows) {
    const p = porPersona.get(r.user_id) ?? { user_id: r.user_id, nombre: r.nombre || '(sin nombre)', esPromotora: false, altas: [] };
    p.altas.push({ site_code: r.site_code, codigo: r.codigo });
    p.esPromotora = p.esPromotora || r.promotora === true;
    porPersona.set(r.user_id, p);
  }
  return [...porPersona.values()];
}

/**
 * `[RH.7.4]` Una estancia por persona, plaza, código y día del rango: primera y última marca, y cuántas.
 *
 * Arranca de los ENROLAMIENTOS de esas personas, no de `hr.v_site_punches`: así lee por la llave primaria de
 * `attendance_logs` (dispositivo, código, instante) sólo sus checadas. Por la vista recorría todas las del rango —con
 * datos reales de Mega Talento: 1 semana 403 ms, 3 semanas 1.1 s, 3 meses 5.2 s—. Mismas reglas que la vista: sin
 * códigos `ignorado`, el día es el de la hora LOCAL.
 */
export async function estanciasDelRango(trx: Knex.Transaction, userIds: string[], desde: string, hasta: string): Promise<FilaEstancia[]> {
  if (!userIds.length) return [];
  const { rows } = await trx.raw<{ rows: FilaEstancia[] }>(`
    SELECT e.user_id, d.site_code, COALESCE(e.person_code, e.device_user_id) AS codigo,
           to_char(l.punched_local, 'YYYY-MM-DD') AS fecha,
           to_char(min(l.punched_local), 'HH24:MI:SS') AS primera, to_char(max(l.punched_local), 'HH24:MI:SS') AS ultima,
           count(*)::int AS marcas
      FROM hr.device_enrollments e
      JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      -- [RH.26.4] La fecha REAL de cada checada (la vista corrige la de un reloj que perdió su fecha).
      JOIN hr.v_attendance_logs_real l ON l.tenant_id = e.tenant_id AND l.device_id = e.device_id AND l.device_user_id = e.device_user_id
     WHERE e.user_id = ANY(?::uuid[]) AND e.match_status <> 'ignorado' AND d.site_code IS NOT NULL
       AND l.punched_at >= (?::date - 1)::timestamptz AND l.punched_at < (?::date + 2)::timestamptz
       AND l.punched_local >= ?::date AND l.punched_local < (?::date + 1)
       AND l.punched_local >= '${DATO_VALIDO_DESDE}'::date
     GROUP BY 1, 2, 3, 4`, [userIds, desde, hasta, desde, hasta]);
  return rows;
}

/**
 * `[RH.34.2]` Todas las checadas de esas cuentas en el rango, por cuenta, plaza y día (hora local, `HH24:MI:SS` como
 * `v_site_punches`). Arranca de los enrolamientos, igual que `estanciasDelRango`: lee por la llave de `attendance_logs`
 * sólo lo de esas personas. Con la fecha real del reloj que la perdió (`[RH.26.4]`) y sin códigos `ignorado`.
 */
export async function checadasDeCuentas(trx: Knex.Transaction, userIds: string[], desde: string, hasta: string): Promise<Array<{ user_id: string; site_code: string; fecha: string; horas: string[] }>> {
  if (!userIds.length) return [];
  const { rows } = await trx.raw<{ rows: Array<{ user_id: string; site_code: string; fecha: string; horas: string[] }> }>(`
    SELECT e.user_id, d.site_code, to_char(l.punched_local, 'YYYY-MM-DD') AS fecha,
           array_agg(DISTINCT to_char(l.punched_local, 'HH24:MI:SS')) AS horas
      FROM hr.device_enrollments e
      JOIN hr.attendance_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      JOIN hr.v_attendance_logs_real l ON l.tenant_id = e.tenant_id AND l.device_id = e.device_id AND l.device_user_id = e.device_user_id
     WHERE e.user_id = ANY(?::uuid[]) AND e.match_status <> 'ignorado' AND d.site_code IS NOT NULL
       AND l.punched_at >= (?::date - 1)::timestamptz AND l.punched_at < (?::date + 2)::timestamptz
       AND l.punched_local >= ?::date AND l.punched_local < (?::date + 1)
       AND l.punched_local >= '${DATO_VALIDO_DESDE}'::date
     GROUP BY 1, 2, 3`, [userIds, desde, hasta, desde, hasta]);
  return rows.map((r) => ({ ...r, horas: [...r.horas].sort() }));
}

/** Un renglón por persona-día con todas sus horas (la pantalla de asistencia). */
export async function diasPorPersona(trx: Knex.Transaction, siteCode: string, desde: string, hasta: string): Promise<FilaDia[]> {
  const { rows } = await trx.raw<{ rows: Array<{ codigo: string; nombre_reloj: string | null; fecha: string; horas: string[] }> }>(`
    -- [RH.31.6] Con dos nombres para el mismo número (dos relojes de la plaza), gana uno de verdad: antes max() era orden
    -- alfabético y «Empleado 96» le ganaba a «ANA …».
    SELECT person_code AS codigo,
           COALESCE(max(person_name) FILTER (WHERE btrim(person_name) <> '' AND person_name NOT LIKE 'Empleado %'),
                    max(person_name)) AS nombre_reloj, work_date AS fecha,
           array_agg(punch_time ORDER BY punch_time) AS horas
      FROM hr.v_site_punches
     WHERE ${FILTRO_RANGO}
     GROUP BY person_code, work_date
     ORDER BY person_code, work_date`, bindRango(siteCode, desde, hasta));
  return rows.map((r) => ({ codigo: r.codigo, nombreReloj: r.nombre_reloj || '', fecha: r.fecha, horas: r.horas }));
}

/** Cada checada del rango (el agente de alertas). `tipo` va vacío: ver la cabecera. */
export async function checadasDelRango(trx: Knex.Transaction, siteCode: string, desde: string, hasta: string): Promise<ChecadaDetector[]> {
  const { rows } = await trx.raw<{ rows: Array<{ codigo: string; nombre: string | null; fecha: string; fecha_hora: string; hora: string }> }>(`
    SELECT person_code AS codigo, person_name AS nombre, work_date AS fecha,
           to_char(punched_local, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha_hora, punch_time AS hora
      FROM hr.v_site_punches
     WHERE ${FILTRO_RANGO}
     ORDER BY person_code, punched_local`, bindRango(siteCode, desde, hasta));
  return rows.map((r) => ({ codigo: r.codigo, nombre: r.nombre, fecha: r.fecha, fechaHora: r.fecha_hora, hora: r.hora, tipo: null }));
}

/**
 * Silencio (días sin aparecer) y días con UNA marca, sobre TODA la historia del sitio. El
 * silencio se mide contra el último día con dato DEL SITIO, nunca contra hoy (los relojes se
 * descargan a ritmos distintos).
 */
export async function contextoHistorico(trx: Knex.Transaction, siteCode: string): Promise<{
  silencio: Map<string, number>;
  unaMarca: Map<string, { dias: number; conUna: number }>;
}> {
  const { rows } = await trx.raw<{ rows: Array<{ codigo: string; silencio: number; dias: number; con_una: number }> }>(`
    WITH d AS (
      SELECT person_code, punched_local::date AS fecha, count(*) AS marcas
        FROM hr.v_site_punches
       WHERE site_code = ? AND punched_local >= '${DATO_VALIDO_DESDE}'::date
       GROUP BY 1, 2
    ), fin AS (SELECT max(fecha) AS fin FROM d)
    SELECT person_code AS codigo,
           ((SELECT fin FROM fin) - max(fecha))::int AS silencio,
           count(*)::int AS dias,
           count(*) FILTER (WHERE marcas = 1)::int AS con_una
      FROM d GROUP BY person_code`, [siteCode]);
  const silencio = new Map<string, number>();
  const unaMarca = new Map<string, { dias: number; conUna: number }>();
  for (const r of rows) {
    silencio.set(r.codigo, Number(r.silencio));
    unaMarca.set(r.codigo, { dias: r.dias, conUna: r.con_una });
  }
  return { silencio, unaMarca };
}

/** Quien lleva `dias` o más sin aparecer → la fecha de su última checada (el corte del agente). */
export async function ultimaChecadaDeSilenciosos(trx: Knex.Transaction, siteCode: string, dias: number): Promise<Map<string, string>> {
  const { rows } = await trx.raw<{ rows: Array<{ codigo: string; ultima: string }> }>(`
    WITH d AS (
      SELECT person_code, max(punched_local::date) AS ultima
        FROM hr.v_site_punches
       WHERE site_code = ? AND punched_local >= '${DATO_VALIDO_DESDE}'::date
       GROUP BY 1
    ), fin AS (SELECT max(ultima) AS fin FROM d)
    SELECT person_code AS codigo, to_char(ultima, 'YYYY-MM-DD') AS ultima
      FROM d, fin WHERE fin.fin - d.ultima >= ?`, [siteCode, dias]);
  return new Map(rows.map((r) => [r.codigo, r.ultima]));
}

/**
 * Qué tiene que revisar el agente en cada sitio: primer y último día con dato y cuántas checadas
 * caen en la ventana rodante. `<= hoy` no es paranoia: un reloj con la hora mal puesta graba
 * fechas futuras, y una sola correría la ventana de todo el sitio.
 */
export async function ventanas(trx: Knex.Transaction, hoy: string, ventanaDias: number): Promise<Array<{
  site_code: string; primero: string; ultimo: string; en_ventana: number;
}>> {
  const { rows } = await trx.raw<{ rows: Array<{ site_code: string; primero: string; ultimo: string; en_ventana: number }> }>(`
    WITH lim AS (
      SELECT site_code, min(punched_local::date) AS primero, max(punched_local::date) AS ultimo
        FROM hr.v_site_punches
       WHERE punched_local >= '${DATO_VALIDO_DESDE}'::date AND punched_local < (?::date + 1)
       GROUP BY site_code
    )
    SELECT l.site_code, to_char(l.primero, 'YYYY-MM-DD') AS primero, to_char(l.ultimo, 'YYYY-MM-DD') AS ultimo,
           (SELECT count(*)::int FROM hr.v_site_punches c
             WHERE c.site_code = l.site_code
               AND c.punched_local >= greatest(l.primero, l.ultimo - (?::int - 1))
               AND c.punched_local < l.ultimo + 1) AS en_ventana
      FROM lim l
      JOIN hr.attendance_sites s ON s.code = l.site_code
     ORDER BY l.site_code`, [hoy, ventanaDias]);
  return rows;
}

// ── Incidencias y justificantes ─────────────────────────────────────────────────────────────

/**
 * `[RH.17.2]` ¿Ya tiene `hr.attendance_incidents` la salida y la comida del Horario distinto (`end_minutes`,
 * `break_minutes`)? Si la API llega a prod antes que la migración, nombrar esas columnas tiraría la asistencia
 * entera; así se leen como NULL hasta que existan. Sólo se recuerda el «sí»: un «no» se vuelve a preguntar, para que
 * se usen en cuanto se aplique la migración.
 */
let hayHorarioCompleto = false;
export async function tieneHorarioCompleto(trx: Knex.Transaction): Promise<boolean> {
  if (hayHorarioCompleto) return true;
  const { rows } = await trx.raw<{ rows: Array<{ n: number }> }>(
    `SELECT count(*)::int AS n FROM pg_attribute
      WHERE attrelid = 'hr.attendance_incidents'::regclass AND attname IN ('end_minutes', 'break_minutes') AND NOT attisdropped`);
  hayHorarioCompleto = Number(rows[0]?.n) === 2;
  return hayHorarioCompleto;
}

/** `[RH.17.2]` Las dos columnas para un SELECT: las reales, o NULL con su nombre mientras no exista la migración. */
export function columnasHorarioCompleto(hay: boolean, alias = 'i'): string {
  return hay ? `${alias}.end_minutes, ${alias}.break_minutes` : 'NULL::int AS end_minutes, NULL::int AS break_minutes';
}

/** Las incidencias que TOCAN el rango (no sólo las que empiezan en él). Por omisión, las vigentes. */
export async function incidenciasEnRango(
  trx: Knex.Transaction, siteCode: string, desde: string, hasta: string,
  estados: EstadoIncidencia[] = ESTADOS_VIGENTES,
): Promise<IncidenciaVigente[]> {
  const completo = await tieneHorarioCompleto(trx);
  const rows: Array<{
    id: string; person_code: string; incident_type: string; desde: string; hasta: string; note: string | null; minutes: number | null;
    end_minutes: number | null; break_minutes: number | null;
  }> =
    await trx('hr.attendance_incidents as i')
      .where({ 'i.site_code': siteCode })
      .where('i.date_from', '<=', hasta).where('i.date_to', '>=', desde)
      .whereIn('i.status', estados)
      .orderBy([{ column: 'i.date_from' }, { column: 'i.created_at' }])
      .select('i.id', 'i.person_code', 'i.incident_type', 'i.note', 'i.minutes',
        trx.raw(columnasHorarioCompleto(completo)),
        trx.raw(`to_char(i.date_from, 'YYYY-MM-DD') AS desde`), trx.raw(`to_char(i.date_to, 'YYYY-MM-DD') AS hasta`));
  return rows.map((r) => ({
    id: r.id, personCode: r.person_code, tipo: r.incident_type, desde: r.desde, hasta: r.hasta,
    nota: r.note || '', minutos: r.minutes == null ? null : Number(r.minutes),
    salidaMin: r.end_minutes == null ? null : Number(r.end_minutes),
    comidaMin: r.break_minutes == null ? null : Number(r.break_minutes),
  }));
}

/**
 * Justificantes viejos de texto libre aprobados (`hr.attendance_reviews`, histórico de Mega
 * Talento). En la Suite ya no se escriben —el mecanismo es la incidencia, ver `[RH.1.5]` en la
 * fase—, pero se leen para que los números de semanas viejas salgan igual que allá.
 */
export async function revisionesAprobadas(trx: Knex.Transaction, siteCode: string, desde: string, hasta: string): Promise<Map<string, Map<string, string>>> {
  const rows: Array<{ person_code: string; fecha: string; justification: string }> = await trx('hr.attendance_reviews')
    .where({ site_code: siteCode, status: 'aprobada' }).whereNotNull('justification')
    .whereBetween('work_date', [desde, hasta])
    .select('person_code', 'justification', trx.raw(`to_char(work_date, 'YYYY-MM-DD') AS fecha`));
  const out = new Map<string, Map<string, string>>();
  for (const r of rows) {
    if (!out.has(r.person_code)) out.set(r.person_code, new Map());
    (out.get(r.person_code) as Map<string, string>).set(r.fecha, r.justification);
  }
  return out;
}

/** El cierre VIGENTE del sitio que toca el rango, o null. */
/**
 * `[RH.1.6b]` Cada código que checó en el sitio entre `desde` y `hasta` (días de pared), con lo que
 * hace falta para decidir si está identificado (`logic/sin-identificar.ts`). Un código puede estar en
 * varios relojes del sitio: manda el que está ligado a una persona.
 */
export async function checaronEnSemana(trx: Knex.Transaction, siteCode: string, desde: string, hasta: string): Promise<FilaChecoEnSemana[]> {
  const { rows } = await trx.raw<{ rows: Array<{
    code: string; checadas: number; user_id: string | null; ignorado: boolean; device_name: string | null;
    nombre: string | null; department_code: string | null; department_name: string | null;
    report_section: string | null; is_promoter: boolean | null;
  }> }>(`
    WITH act AS (
      SELECT COALESCE(e.person_code, l.device_user_id) AS code, count(*)::int AS checadas,
             (array_agg(e.user_id) FILTER (WHERE e.user_id IS NOT NULL))[1] AS user_id,
             bool_and(COALESCE(e.match_status, 'pendiente') = 'ignorado') AS ignorado,
             max(e.device_name) AS device_name
        -- [RH.26.4] La fecha REAL (vista). El margen por punched_at deja entrar por el índice: sin él, la vista recorre
        -- toda la tabla (medido en prod el 2026-12-10: 166 ms sin margen, 81 ms con él; antes de la vista, 40 ms).
        FROM hr.v_attendance_logs_real l
        JOIN hr.attendance_devices d ON d.tenant_id = l.tenant_id AND d.id = l.device_id AND d.site_code = ?
        LEFT JOIN hr.device_enrollments e ON e.tenant_id = l.tenant_id AND e.device_id = l.device_id AND e.device_user_id = l.device_user_id
       WHERE l.punched_at >= (?::date - 1)::timestamptz AND l.punched_at < (?::date + 2)::timestamptz
         AND l.punched_local >= ?::date AND l.punched_local < (?::date + 1)
       GROUP BY 1)
    SELECT a.code, a.checadas, u.id AS user_id, a.ignorado, a.device_name, u.nombre, u.department_code, dep.name AS department_name,
           psp.report_section, psp.is_promoter
      FROM act a
      LEFT JOIN identity.users u ON u.id = a.user_id AND u.deleted_at IS NULL
      LEFT JOIN identity.departments dep ON dep.tenant_id = u.tenant_id AND dep.code = u.department_code AND dep.deleted_at IS NULL
      LEFT JOIN hr.person_site_profiles psp ON psp.site_code = ? AND psp.person_code = a.code`,
  [siteCode, desde, hasta, desde, hasta, siteCode]);
  return rows.map((r) => ({
    codigo: r.code,
    checadas: r.checadas,
    ligado: !!r.user_id,
    ignorado: !!r.ignorado,
    nombre: r.nombre,
    // `[RH.1.4b]` «Sin departamento» = sin sección de RH en esta plaza (ni departamento de la Suite).
    departamento: departamentoDeFicha(r),
    tieneDepartamento: !!(String(r.report_section || '').trim() || r.department_code),
    esPromotora: r.is_promoter === true,
    nombreReloj: r.device_name,
  }));
}

export async function cierreQueToca(trx: Knex.Transaction, siteCode: string, desde: string, hasta: string): Promise<{
  id: string; period_start: string; period_end: string; closed_by_name: string | null;
} | null> {
  const r = await trx('hr.attendance_closures')
    .where({ site_code: siteCode }).whereNull('reopened_at')
    .where('period_start', '<=', hasta).where('period_end', '>=', desde)
    .orderBy('period_start').first('id', 'closed_by_name',
      trx.raw(`to_char(period_start, 'YYYY-MM-DD') AS period_start`),
      trx.raw(`to_char(period_end, 'YYYY-MM-DD') AS period_end`));
  return r || null;
}
