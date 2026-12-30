import type { Knex } from 'knex';
import type { ExcepcionCaja, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';

/**
 * `[PDV.VAL]` V1 — Las excepciones de la caja por cajera, leídas SÓLO del libro de la caja (`commercial.pos_events`).
 *
 * ── Por qué sólo del libro ───────────────────────────────────────────────────────────────────
 * La caja de la Suite es autónoma (Edgar, 2026-12-15): no lee Kepler para operar ni para rendir cuentas. La cajera es el
 * usuario de la Suite que firmó el acto (`actor`); su nombre sale de `identity.users`, no de los cajeros de Kepler. Lo
 * que pasa en las cajas de Kepler no está aquí: Kepler no guarda lo que se borra.
 *
 * ── Qué cuenta cada columna ──────────────────────────────────────────────────────────────────
 *  · `renglones_quitados`: `renglon_quitado` con supervisor; las correcciones de los 15 s van aparte. Bajar uno cuesta un
 *    precio unitario; quitar, el importe del renglón.
 *  · `gaveta_sin_orden`: `gaveta_abierta` con motivo `sin_orden`. Sin sensor no hay ningún `gaveta_abierta`, y la
 *    pantalla lo declara en vez de pintar cero.
 *  · `gaveta_sin_acto` (`[PDV.SEG]` S2): la caja abrió la gaveta para un retiro o un corte (`gaveta_abierta` con
 *    `orden: true`, que la caja anota ANTES de abrirla) y su siguiente acto de dinero en ese equipo no fue ese retiro o
 *    ese corte: F8 o F7 y Esc, o recargar a medio conteo. No depende del sensor. Una apertura al final del periodo cuyo
 *    retiro cayó después de la medianoche, o que todavía no sube, también se cuenta: se ve con su hora.
 *  · `gaveta_sensor_caido` (`[PDV.SEG]` G3): `gaveta_sensor` con `estado: 'caido'`. Con el sensor caído, abrir la gaveta
 *    con la llave no deja rastro: la cifra dice que las de «sin orden» de esa cajera pueden faltar.
 *  · `incidentes_de_espera` (`[PDV.ESP]`): los quitados y cancelados cuyo ticket estuvo en espera (`de_espera`). Ya van en sus
 *    columnas; ésta sólo dice cuántos eran. `esperas_sin_cobrar`: la última vez que el ticket se puso en espera, sin un
 *    cierre ni una cancelación después en ese equipo, aunque hayan sido fuera del periodo.
 *  · Práctica y real nunca se suman: `practica` es parte del grupo.
 *
 * Las fechas son de México sobre la hora de la caja (`occurred_at`), inclusivas.
 */
export interface FiltroExcepciones {
  desde: string;
  hasta: string;
  /** `null` = todas las del alcance; `[]` = ninguna (cero filas, no un error). */
  warehouse_codes: string[] | null;
}

/**
 * `[PDV.SEG]` S2 — Los actos del periodo con `sin_acto`: una apertura de gaveta por orden para un retiro (`retiro`) o un
 * corte (`arqueo`) cuyo siguiente acto de dinero en ese equipo (retiro, corte u otra apertura por orden) no es ese retiro
 * o ese corte. Se arma reemplazando las marcas COLUMNAS y SUCURSAL; sus ? van en el orden tenant, desde, hasta y
 * sucursales.
 */
const CON_SIN_ACTO = `base AS (
       SELECT /*COLUMNAS*/ e.tenant_id, e.event_id, e.device_id, e.seq,
              coalesce((e.payload->>'practica')::boolean, false) AS practica
         FROM commercial.pos_events e
        WHERE e.tenant_id = ?
          AND (e.occurred_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN ?::date AND ?::date
          /*SUCURSAL*/
     ),
     dinero AS (
       SELECT b.event_id, lead(b.kind) OVER (PARTITION BY b.device_id ORDER BY b.seq) AS siguiente
         FROM base b
        WHERE b.kind IN ('retiro', 'corte') OR (b.kind = 'gaveta_abierta' AND b.payload->>'orden' = 'true')
     ),
     e AS (
       SELECT b.*, (b.kind = 'gaveta_abierta' AND b.payload->>'orden' = 'true'
                    AND NOT ((b.payload->>'motivo' = 'retiro' AND d.siguiente IS NOT DISTINCT FROM 'retiro')
                          OR (b.payload->>'motivo' = 'arqueo' AND d.siguiente IS NOT DISTINCT FROM 'corte'))) AS sin_acto,
              (b.kind = 'ticket_en_espera' AND NOT EXISTS (
                 SELECT 1 FROM commercial.pos_events z
                  WHERE z.tenant_id = b.tenant_id AND z.device_id = b.device_id AND z.seq > b.seq
                    AND z.kind IN ('ticket_cerrado', 'ticket_cancelado', 'ticket_en_espera')
                    AND z.payload->>'ticket_id' = b.payload->>'ticket_id')) AS espera_sin_cobrar
         FROM base b LEFT JOIN dinero d USING (event_id)
     )`;

/** Un nombre de la Suite por su usuario, como lo guarda el libro (en mayúsculas). `col` es una columna del SQL, nunca un dato. */
export const nombreDe = (col: string, tenant: string) => `(SELECT nullif(btrim(u.nombre), '') FROM identity.users u
              WHERE u.tenant_id = ${tenant} AND upper(btrim(u.username)) = ${col} AND u.deleted_at IS NULL LIMIT 1)`;

/** Lo que necesita {@link autorizacionDelActo} de un evento `e`: el sello, quién, y si la central de verdad lo autorizó. */
export const COLUMNAS_AUTORIZO = `e.payload->>'autorizacion' AS autorizacion, e.authorized_by,
            ${nombreDe('e.authorized_by', 'e.tenant_id')} AS autorizo_nombre,
            -- [PDV.QR] Lo que dice la caja se coteja con lo que contestó la central: esa persona, ese día, ese acto.
            EXISTS (SELECT 1 FROM commercial.pos_approvals ap JOIN identity.users u ON u.tenant_id = ap.tenant_id AND u.id = ap.approved_by
                     WHERE ap.tenant_id = e.tenant_id AND ap.ok AND ap.id::text = e.payload->>'autorizacion_id'
                       AND (ap.method = 'remote') = (e.payload->>'autorizacion' = 'a_distancia')
                       AND upper(btrim(u.username)) = e.authorized_by) AS autorizacion_cotejada`;

export async function excepcionesDeCaja(
  trx: Knex | Knex.Transaction, tenantId: string, f: FiltroExcepciones,
): Promise<{ cajeras: ExcepcionesCajera[]; ultimo_recibido: string | null }> {
  if (f.warehouse_codes && f.warehouse_codes.length === 0) return { cajeras: [], ultimo_recibido: null };
  const porSucursal = f.warehouse_codes ? 'AND e.warehouse_code = ANY(?::text[])' : '';
  // En el orden de los ? del texto: el WITH (tenant, fechas, sucursales) y después el nombre (tenant).
  const params: Knex.RawBinding[] = [tenantId, f.desde, f.hasta, ...(f.warehouse_codes ? [f.warehouse_codes] : []), tenantId];

  const { rows } = await trx.raw(
    `/* pdv:excepciones-de-caja */
     WITH ${CON_SIN_ACTO.replace('/*COLUMNAS*/', 'e.warehouse_code, e.actor, e.kind, e.payload, e.occurred_at, e.received_at,').replace('/*SUCURSAL*/', porSucursal)}
     SELECT e.warehouse_code, e.actor, e.practica,
            (SELECT nullif(btrim(u.nombre), '') FROM identity.users u
              WHERE u.tenant_id = ? AND upper(btrim(u.username)) = e.actor AND u.deleted_at IS NULL
              ORDER BY u.created_at DESC LIMIT 1) AS nombre,
            count(*) FILTER (WHERE kind = 'ticket_cerrado')::int AS tickets,
            coalesce(sum((payload->>'total_con_impuestos')::numeric) FILTER (WHERE kind = 'ticket_cerrado'), 0) AS vendido,
            count(*) FILTER (WHERE kind = 'renglon_quitado' AND payload->>'autorizacion' IS DISTINCT FROM 'correccion_inmediata')::int AS quitados,
            coalesce(sum(CASE WHEN payload->>'accion' = 'bajar' THEN (payload->'renglon'->>'precio_con_impuestos')::numeric
                              ELSE (payload->'renglon'->>'importe_con_impuestos')::numeric END)
                     FILTER (WHERE kind = 'renglon_quitado' AND payload->>'autorizacion' IS DISTINCT FROM 'correccion_inmediata'), 0) AS quitado,
            count(*) FILTER (WHERE kind = 'renglon_quitado' AND payload->>'autorizacion' = 'correccion_inmediata')::int AS correcciones,
            count(*) FILTER (WHERE kind = 'ticket_cancelado')::int AS cancelados,
            coalesce(sum((payload->>'total_con_impuestos')::numeric) FILTER (WHERE kind = 'ticket_cancelado'), 0) AS cancelado,
            count(*) FILTER (WHERE kind = 'gaveta_abierta' AND payload->>'orden' IS DISTINCT FROM 'true')::int AS gaveta,
            count(*) FILTER (WHERE sin_acto)::int AS gaveta_sin_acto,
            count(*) FILTER (WHERE kind = 'gaveta_abierta' AND payload->>'motivo' = 'sin_orden')::int AS gaveta_sin_orden,
            count(*) FILTER (WHERE kind = 'gaveta_sensor' AND payload->>'estado' = 'caido')::int AS sensor_caido,
            count(*) FILTER (WHERE kind = 'ticket_devuelto')::int AS devueltos,
            coalesce(sum((payload->>'total_con_impuestos')::numeric) FILTER (WHERE kind = 'ticket_devuelto'), 0) AS devuelto,
            count(*) FILTER (WHERE kind = 'ticket_impreso' AND (payload->>'copia')::int > 0)::int AS reimpresiones,
            count(*) FILTER (WHERE kind IN ('renglon_quitado', 'ticket_cancelado') AND payload->>'de_espera' = 'true')::int AS incidentes_de_espera,
            count(*) FILTER (WHERE espera_sin_cobrar)::int AS esperas_sin_cobrar,
            count(*) FILTER (WHERE kind = 'retiro')::int AS retiros,
            coalesce(sum((payload->>'monto')::numeric) FILTER (WHERE kind = 'retiro'), 0) AS retirado,
            max(occurred_at) AS ultimo_evento,
            max(received_at) AS ultimo_recibido
       FROM e
      GROUP BY e.warehouse_code, e.actor, e.practica
      ORDER BY e.practica, e.warehouse_code,
               count(*) FILTER (WHERE kind IN ('renglon_quitado', 'ticket_cancelado', 'ticket_devuelto')
                                 OR (kind = 'gaveta_abierta' AND payload->>'motivo' = 'sin_orden')
                                 OR (kind = 'gaveta_sensor' AND payload->>'estado' = 'caido')
                                 OR (kind = 'ticket_impreso' AND (payload->>'copia')::int > 0)
                                 OR espera_sin_cobrar) DESC,
               e.actor`,
    params,
  );

  const n = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
  let ultimo: number | null = null;
  const cajeras: ExcepcionesCajera[] = rows.map((r: Record<string, unknown>) => {
    const rec = r['ultimo_recibido'] ? new Date(r['ultimo_recibido'] as string).getTime() : null;
    if (rec !== null && (ultimo === null || rec > ultimo)) ultimo = rec;
    return {
      warehouse_code: String(r['warehouse_code']),
      actor: String(r['actor']),
      nombre: (r['nombre'] as string | null) ?? null,
      practica: r['practica'] === true,
      tickets: Number(r['tickets']),
      vendido_con_impuestos: n(r['vendido']),
      renglones_quitados: Number(r['quitados']),
      quitado_con_impuestos: n(r['quitado']),
      correcciones_inmediatas: Number(r['correcciones']),
      tickets_cancelados: Number(r['cancelados']),
      cancelado_con_impuestos: n(r['cancelado']),
      gaveta_aperturas: Number(r['gaveta']),
      gaveta_sin_orden: Number(r['gaveta_sin_orden']),
      // Sólo cuando hay: ausente quiere decir ninguna (el contrato es opcional para no romper a quien ya lo lee).
      ...(Number(r['gaveta_sin_acto']) > 0 ? { gaveta_sin_acto: Number(r['gaveta_sin_acto']) } : {}),
      ...(Number(r['sensor_caido']) > 0 ? { gaveta_sensor_caido: Number(r['sensor_caido']) } : {}),
      ...(Number(r['devueltos']) > 0 ? { tickets_devueltos: Number(r['devueltos']), devuelto_con_impuestos: n(r['devuelto']) } : {}),
      ...(Number(r['reimpresiones']) > 0 ? { reimpresiones: Number(r['reimpresiones']) } : {}),
      ...(Number(r['incidentes_de_espera']) > 0 ? { incidentes_de_espera: Number(r['incidentes_de_espera']) } : {}),
      ...(Number(r['esperas_sin_cobrar']) > 0 ? { esperas_sin_cobrar: Number(r['esperas_sin_cobrar']) } : {}),
      retiros: Number(r['retiros']),
      retirado: n(r['retirado']),
      ultimo_evento: new Date(r['ultimo_evento'] as string).toISOString(),
    };
  });
  return { cajeras, ultimo_recibido: ultimo === null ? null : new Date(ultimo).toISOString() };
}

/** `[PDV.PV]` Con qué abrir el ticket o el turno del acto. Sólo viajan cuando los pide Punto de venta. */
export interface LigasDelActo { device_id?: string; seq?: number; ticket_id?: string | null; nombre?: string | null }

/**
 * Los actos detrás de las cifras de {@link excepcionesDeCaja}: cada renglón quitado (con supervisor o corrección de 15 s),
 * cada ticket cancelado, cada apertura de gaveta sin orden y cada vez que el sensor de la gaveta dejó de avisar (G3), del más nuevo al más viejo. Se pide uno más que el tope para
 * saber si hubo más: la pantalla no puede decir «todos» si no lo son.
 */
export async function actosDeExcepcion(
  trx: Knex | Knex.Transaction, tenantId: string, f: FiltroExcepciones, tope: number,
  /** `[PDV.PV]` Punto de venta pide sólo simulación o sólo real, y sin las correcciones de 15 s. Sin esto, todos. */
  solo?: { practica: boolean },
): Promise<{ excepciones: (ExcepcionCaja & LigasDelActo)[]; completas: boolean }> {
  if (f.warehouse_codes && f.warehouse_codes.length === 0) return { excepciones: [], completas: true };
  const porSucursal = f.warehouse_codes ? 'AND e.warehouse_code = ANY(?::text[])' : '';
  const params: Knex.RawBinding[] = [tenantId, f.desde, f.hasta, ...(f.warehouse_codes ? [f.warehouse_codes] : []), tope + 1];
  const { rows } = await trx.raw(
    `/* pdv:actos-de-excepcion */
     WITH ${CON_SIN_ACTO.replace('/*COLUMNAS*/', 'e.warehouse_code, e.actor, e.authorized_by, e.kind, e.payload, e.occurred_at,').replace('/*SUCURSAL*/', porSucursal)}
     SELECT e.warehouse_code, e.actor, e.kind, e.occurred_at, e.practica, e.sin_acto,
            nullif(e.payload->>'folio', '') AS folio,
            nullif(e.payload->>'motivo', '') AS motivo,
            nullif(e.payload->>'causa', '') AS causa,
            e.payload->>'accion' AS accion,
            (e.payload->>'autorizacion') = 'correccion_inmediata' AS inmediata,
            (e.payload->>'de_espera') = 'true' AS de_espera,
            ${COLUMNAS_AUTORIZO},
            e.device_id, e.seq, e.payload->>'ticket_id' AS ticket_id, ${nombreDe('e.actor', 'e.tenant_id')} AS nombre,
            e.payload->'renglon'->>'nombre' AS producto,
            CASE WHEN e.kind = 'ticket_impreso' THEN (e.payload->>'copia')::int END AS copia,
            CASE e.kind
              WHEN 'ticket_cancelado' THEN (e.payload->>'total_con_impuestos')::numeric
              WHEN 'ticket_devuelto' THEN (e.payload->>'total_con_impuestos')::numeric
              WHEN 'ticket_en_espera' THEN (e.payload->>'total_con_impuestos')::numeric
              WHEN 'renglon_quitado' THEN CASE WHEN e.payload->>'accion' = 'bajar'
                                               THEN (e.payload->'renglon'->>'precio_con_impuestos')::numeric
                                               ELSE (e.payload->'renglon'->>'importe_con_impuestos')::numeric END
            END AS importe
       FROM e
      WHERE ${solo ? `e.practica = ${solo.practica} AND e.payload->>'autorizacion' IS DISTINCT FROM 'correccion_inmediata' AND` : ''}
         (e.kind IN ('renglon_quitado', 'ticket_cancelado', 'ticket_devuelto')
         OR (e.kind = 'gaveta_abierta' AND e.payload->>'motivo' = 'sin_orden')
         OR (e.kind = 'gaveta_sensor' AND e.payload->>'estado' = 'caido')
         OR (e.kind = 'ticket_impreso' AND (e.payload->>'copia')::int > 0)
         OR e.sin_acto
         OR e.espera_sin_cobrar)
      ORDER BY e.occurred_at DESC, e.event_id
      LIMIT ?`,
    params,
  );
  const completas = rows.length <= tope;
  const excepciones = rows.slice(0, tope).map((r: Record<string, unknown>): ExcepcionCaja & LigasDelActo => ({
    warehouse_code: String(r['warehouse_code']),
    actor: String(r['actor']),
    practica: r['practica'] === true,
    kind: r['kind'] as ExcepcionCaja['kind'],
    occurred_at: new Date(r['occurred_at'] as string).toISOString(),
    folio: (r['folio'] as string | null) ?? null,
    // En la gaveta, sin orden el motivo es la clave técnica `sin_orden` (la pantalla dice qué fue, no la clave); abierta
    // para un retiro o un corte que no se hizo, va `retiro` o `arqueo`, que la pantalla traduce.
    // G3: en el sensor, su causa (`calibracion`, `no_confirma` o `declarado`), que la pantalla traduce.
    motivo: r['kind'] === 'gaveta_sensor' ? ((r['causa'] as string | null) ?? null) : r['kind'] === 'gaveta_abierta' ? (r['sin_acto'] === true ? ((r['motivo'] as string | null) ?? null) : null) : ((r['motivo'] as string | null) ?? null),
    accion: (r['accion'] as string | null) ?? null,
    correccion_inmediata: r['inmediata'] === true,
    producto: (r['producto'] as string | null) ?? null,
    importe_con_impuestos: r['importe'] == null ? null : Math.round(Number(r['importe']) * 100) / 100,
    ...(r['copia'] != null ? { copia: Number(r['copia']) } : {}),
    ...(r['de_espera'] === true ? { de_espera: true } : {}),
    ...autorizacionDelActo(r),
    ...(solo ? { device_id: String(r['device_id']), seq: Number(r['seq']), ticket_id: (r['ticket_id'] as string | null) || null, nombre: (r['nombre'] as string | null) ?? null } : {}),
  }));
  return { excepciones, completas };
}

/**
 * `[PDV.QR]` Quién autorizó el acto y qué tanto se comprobó. `central`: la central aceptó el código o el PIN de esa persona.
 * `caja`: la caja comprobó la firma sin red. `nadie`: el PIN no se comprobó, o la caja dice una autorización que la central
 * no dio. Las correcciones de 15 s y lo que no pide a nadie no llevan nada.
 */
export function autorizacionDelActo(r: Record<string, unknown>): Pick<ExcepcionCaja, 'autorizo' | 'autorizacion_comprobada' | 'a_distancia'> {
  const sello = r['autorizacion'] as string | null;
  if (!sello || sello === 'correccion_inmediata') return {};
  const comprobada = sello === 'qr_sin_red' ? 'caja' as const : (sello === 'qr' || sello === 'pin' || sello === 'a_distancia') && r['autorizacion_cotejada'] === true ? 'central' as const : 'nadie' as const;
  return { autorizo: comprobada === 'nadie' ? null : ((r['autorizo_nombre'] as string | null) ?? (r['authorized_by'] as string | null) ?? null), autorizacion_comprobada: comprobada, ...(sello === 'a_distancia' ? { a_distancia: true } : {}) };
}
