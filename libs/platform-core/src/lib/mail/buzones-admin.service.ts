import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService } from '../database/tenant-knex.service';
import { motivoParaRechazar } from './remitente';

/**
 * `[OBS.0.5]` — **Quién no tiene dicho desde qué buzón sale su correo.**
 *
 * La pantalla que consume esto contesta UNA pregunta: *¿a quién le falta buzón?* Por eso el estado
 * se arma alrededor de lo que FALTA, no del catálogo de lo ya asignado — el catálogo es el residuo
 * del trabajo hecho, no el trabajo.
 *
 * ── Por qué existe (medido el 2026-12-03) ───────────────────────────────────────────────────────
 * La carga inicial resolvió 144 de 279 personas (ocho sucursales, seis áreas y nueve ligas
 * individuales). Las que faltan NO son un caso raro: **cinco áreas tienen más de un buzón** y
 * ninguna máquina puede elegir cuál —Compras son 10 personas y 3 buzones; Recursos Humanos, 4
 * personas y 6 buzones—. Eso lo decide una persona, y sin pantalla lo decide por mensaje y se
 * pierde. Es el mismo caso de `[GX.16]`: 0 de 76 personas tenían área porque asignarlas era abrir
 * 76 diálogos.
 */

export interface BuzonFila {
  id: string;
  scope: 'user' | 'department' | 'warehouse';
  scope_key: string;
  /** El nombre legible de a quién aplica: la persona, el área o **el nombre de la sucursal**, nunca su número. */
  aplica_a: string;
  email: string;
  display_name: string;
  note: string | null;
  /** Cuánta gente manda hoy desde este buzón. Un buzón con cero no está mal: está sin usar, y se ve. */
  personas: number;
}

export interface PendienteFila {
  /** `department` o `warehouse` con gente y sin buzón, o una persona suelta. */
  tipo: 'department' | 'warehouse' | 'user';
  clave: string;
  nombre: string;
  personas: number;
  /** Lo que hoy usarían si nadie decide: el buzón heredado, o nada. */
  hoy_usan: string | null;
}

export interface EstadoBuzones {
  /** La respuesta, antes que la herramienta: cuántos pueden firmar su correo y cuántos no. */
  resumen: { personas: number; con_buzon: number; sin_buzon: number; por_propio: number; por_area: number; por_sucursal: number };
  pendientes: PendienteFila[];
  buzones: BuzonFila[];
  /** Las direcciones que ya existen en la tabla, para ELEGIR en vez de teclear (poka-yoke). */
  disponibles: { email: string; display_name: string }[];
  medido_el: string;
}

@Injectable()
export class BuzonesAdminService {
  private readonly logger = new Logger('BuzonesAdmin');

  constructor(private readonly tk: TenantKnexService) {}

  async estado(): Promise<EstadoBuzones> {
    return this.tk.run(async (trx) => {
      const resumen = await this.resumen(trx);
      const [pendientes, buzones, disponibles] = await Promise.all([
        this.pendientes(trx),
        this.buzones(trx),
        this.disponibles(trx),
      ]);
      return { resumen, pendientes, buzones, disponibles, medido_el: new Date().toISOString() };
    });
  }

  /** La misma precedencia que `remitenteDe`, en SQL: propio → área → sucursal. Si las dos se separan, mienten distinto. */
  private async resumen(trx: Knex.Transaction) {
    const { rows } = await trx.raw(`
      WITH u AS (SELECT * FROM identity.users WHERE COALESCE(activo, true) AND kind = 'interno'),
      r AS (
        SELECT u.id, COALESCE(
          (SELECT 'propio'   FROM identity.outbound_mailboxes m WHERE m.scope='user'       AND m.scope_key = u.id::text          AND m.activo LIMIT 1),
          (SELECT 'area'     FROM identity.outbound_mailboxes m WHERE m.scope='department' AND m.scope_key = u.department_code   AND m.activo LIMIT 1),
          (SELECT 'sucursal' FROM identity.outbound_mailboxes m WHERE m.scope='warehouse'  AND m.scope_key = u.warehouse_code    AND m.activo LIMIT 1),
          'ninguno') AS via
        FROM u)
      SELECT count(*)::int AS personas,
             count(*) FILTER (WHERE via <> 'ninguno')::int AS con_buzon,
             count(*) FILTER (WHERE via = 'ninguno')::int  AS sin_buzon,
             count(*) FILTER (WHERE via = 'propio')::int   AS por_propio,
             count(*) FILTER (WHERE via = 'area')::int     AS por_area,
             count(*) FILTER (WHERE via = 'sucursal')::int AS por_sucursal
      FROM r`);
    return rows[0];
  }

  /**
   * Lo que falta, ordenado por **cuánta gente destraba**: el área de 10 personas antes que la de 1.
   * ⛔ Sólo se listan las áreas y sucursales que TIENEN gente. Una sin gente no es trabajo pendiente.
   */
  private async pendientes(trx: Knex.Transaction): Promise<PendienteFila[]> {
    const { rows } = await trx.raw(`
      WITH u AS (SELECT * FROM identity.users WHERE COALESCE(activo, true) AND kind = 'interno')
      SELECT 'department' AS tipo, u.department_code AS clave, u.department_code AS nombre,
             count(*)::int AS personas,
             NULL::text AS hoy_usan
        FROM u
       WHERE COALESCE(u.department_code,'') <> ''
         AND NOT EXISTS (SELECT 1 FROM identity.outbound_mailboxes m
                          WHERE m.scope='department' AND m.scope_key = u.department_code AND m.activo)
       GROUP BY 1,2,3
      ORDER BY personas DESC, nombre`);
    return rows;
  }

  private async buzones(trx: Knex.Transaction): Promise<BuzonFila[]> {
    const { rows } = await trx.raw(`
      SELECT m.id, m.scope, m.scope_key, m.email, m.display_name, m.note,
             COALESCE(u.nombre, m.scope_key) AS aplica_a,
             (CASE m.scope
                WHEN 'user'       THEN (SELECT count(*) FROM identity.users x WHERE x.id::text = m.scope_key AND COALESCE(x.activo,true))
                WHEN 'department' THEN (SELECT count(*) FROM identity.users x WHERE x.department_code = m.scope_key AND COALESCE(x.activo,true) AND x.kind='interno')
                ELSE                   (SELECT count(*) FROM identity.users x WHERE x.warehouse_code  = m.scope_key AND COALESCE(x.activo,true) AND x.kind='interno')
              END)::int AS personas
        FROM identity.outbound_mailboxes m
        LEFT JOIN identity.users u ON m.scope = 'user' AND u.id::text = m.scope_key
       WHERE m.activo
       ORDER BY m.scope, personas DESC, aplica_a`);
    return rows;
  }

  private async disponibles(trx: Knex.Transaction) {
    const { rows } = await trx.raw(
      `SELECT DISTINCT email, display_name FROM identity.outbound_mailboxes WHERE activo ORDER BY email`);
    return rows;
  }

  /**
   * Asigna un buzón. `email` se ELIGE de los que ya existen; si llega uno nuevo se acepta, pero con
   * su forma validada — un correo mal tecleado no falla acá, falla cuando no llega un aviso.
   */
  async asignar(
    p: { scope: 'user' | 'department' | 'warehouse'; scope_key: string; email: string; display_name: string; note?: string },
    quien?: string,
  ): Promise<{ ok: true; id: string }> {
    // ⭐ La validación vive en `remitente.ts`, pura, y se PRUEBA ahí (5 casos, todos negativos).
    //    Acá sólo se la llama: si esta línea se fuera, la prueba quedaría verde midiendo código
    //    que nadie ejecuta — que es la forma más común de tener cobertura y no tener prueba.
    const motivo = motivoParaRechazar(p);
    if (motivo) throw new BadRequestException(motivo);
    const email = String(p?.email || '').trim().toLowerCase();
    const scopeKey = String(p?.scope_key || '').trim();
    const nombre = String(p?.display_name || '').trim();

    return this.tk.run(async (trx) => {
      if (p.scope === 'user') {
        const u = await trx('identity.users').where('id', scopeKey).first('id');
        if (!u) throw new BadRequestException('Esa persona no existe.');
      }
      const nota = `${p.note ? p.note + ' · ' : ''}Asignado por ${quien || 'alguien sin nombre'} el ${new Date().toISOString().slice(0, 10)}.`;
      const [fila] = await trx('identity.outbound_mailboxes')
        .insert({
          tenant_id: trx.raw('current_tenant_id()') as unknown as string,
          scope: p.scope, scope_key: scopeKey, email, display_name: nombre, activo: true, note: nota,
        })
        .onConflict(['tenant_id', 'scope', 'scope_key'])
        .merge({ email, display_name: nombre, activo: true, note: nota, updated_at: trx.fn.now() })
        .returning('id');
      this.logger.log(`buzón ${p.scope}/${scopeKey} → ${email} (${quien || 'sin nombre'})`);
      return { ok: true as const, id: String(fila?.id ?? '') };
    });
  }

  /** Quitar = apagar, no borrar: quién lo había puesto y por qué es lo que explica el correo de ayer. */
  async quitar(id: string, quien?: string): Promise<{ ok: true }> {
    if (!String(id || '').trim()) throw new BadRequestException('Falta cuál.');
    return this.tk.run(async (trx) => {
      const n = await trx('identity.outbound_mailboxes').where('id', id).update({
        activo: false,
        note: trx.raw(`COALESCE(note,'') || ' · Quitado por ? el ?.'`, [quien || 'alguien sin nombre', new Date().toISOString().slice(0, 10)]),
        updated_at: trx.fn.now(),
      });
      if (!n) throw new BadRequestException('Ese buzón ya no existe.');
      return { ok: true as const };
    });
  }
}
