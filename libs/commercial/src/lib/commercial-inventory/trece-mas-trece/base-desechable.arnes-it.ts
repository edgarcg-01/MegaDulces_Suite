/**
 * `[ICR.13+13.O4]` **La base desechable del simulador de piso.**
 *
 * El simulador confirma cada acción en su propia transacción (S1: la base guarda la hora en que EMPIEZA la
 * transacción; dentro de una sola, todas las horas empatan y el motor reconstruye el folio en otro orden). Para
 * confirmar de verdad sin dejar nada en la base de prueba, cada corrida vive en una COPIA de esa base
 * (`CREATE DATABASE … TEMPLATE`), que se borra al terminar (S2).
 *
 * En la copia, además, ningún identificador sale al azar (S3): el sorteo de la muestra usa el identificador de la
 * persona y el del renglón, así que con `gen_random_uuid()` la misma semilla sortearía otra muestra en cada corrida.
 *  · todo `DEFAULT gen_random_uuid()` pasa a `sim13.uuid()`: md5(escenario, n.º de secuencia);
 *  · el renglón del folio (`inventory_count_items`, que se siembra con un INSERT…SELECT sin orden) toma su id del
 *    CONTENIDO (folio, producto), para no depender del orden físico de las filas.
 *
 * ⛔ Sólo un servidor LOCAL que no sea producción: se exige una URL local y se compara el `system_identifier`.
 * ⛔ Sólo crea y borra bases cuyo nombre empieza con `sim13_`. Nunca toca la plantilla: ni siquiera se conecta a ella.
 * ⛔ No es código de producción: sólo lo importan specs `*.it.spec.ts`.
 */
import knexFactory, { type Knex } from 'knex';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';

/** Prod viva: si el servidor de pruebas resulta ser éste, se aborta antes de crear nada. */
const SID_PROD = '7688376744939610156';
const URL_LOCAL = /^(postgres(?:ql)?:\/\/[^@/]+@(?:localhost|127\.0\.0\.1):\d+\/)([A-Za-z0-9_]+)(\?.*)?$/;
export const PREFIJO_DESECHABLE = 'sim13_';
/** Una base desechable que nadie usa y lleva más de esto, es resto de una corrida que murió: se borra. */
const RESTO_VIEJO_MIN = 120;
/** Cuánto se espera a que la plantilla quede sin otras conexiones (la copia lo exige). */
const ESPERA_PLANTILLA_MS = 45_000;

export interface BaseDesechable {
  nombre: string;
  url: string;
  knex: Knex;
  /** Cuánto tardó la copia (se reporta: es el costo fijo de cada corrida). */
  ms_copia: number;
  /** Cierra las conexiones y borra la base. Idempotente. */
  destruir(): Promise<void>;
}

export const ID_NO_AL_AZAR = `
  CREATE SCHEMA IF NOT EXISTS sim13;
  CREATE SEQUENCE IF NOT EXISTS sim13.seq;
  CREATE TABLE IF NOT EXISTS sim13.actual (uno boolean PRIMARY KEY DEFAULT true CHECK (uno), escenario text NOT NULL);
  INSERT INTO sim13.actual (escenario) VALUES ('—') ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS sim13.usados (escenario text PRIMARY KEY);
  CREATE OR REPLACE FUNCTION sim13.uuid() RETURNS uuid LANGUAGE sql VOLATILE AS $f$
    SELECT md5('sim13|' || (SELECT escenario FROM sim13.actual) || '|' || nextval('sim13.seq'))::uuid
  $f$;
  -- Un disparador puede insertar como OTRO rol (auditoría, SECURITY DEFINER): todos resuelven el id igual.
  GRANT USAGE ON SCHEMA sim13 TO PUBLIC;
  GRANT SELECT ON sim13.actual TO PUBLIC;
  GRANT USAGE, SELECT ON SEQUENCE sim13.seq TO PUBLIC;
  GRANT EXECUTE ON FUNCTION sim13.uuid() TO PUBLIC;
  DO $d$
  DECLARE r record;
  BEGIN
    FOR r IN
      SELECT c.table_schema, c.table_name, c.column_name
        FROM information_schema.columns c
        JOIN pg_tables t ON t.schemaname = c.table_schema AND t.tablename = c.table_name
       WHERE c.column_default = 'gen_random_uuid()' AND c.table_schema NOT IN ('pg_catalog', 'information_schema', 'sim13')
    LOOP
      EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I SET DEFAULT sim13.uuid()', r.table_schema, r.table_name, r.column_name);
    END LOOP;
  END $d$;
  CREATE OR REPLACE FUNCTION sim13.id_del_renglon() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF NEW.product_id IS NOT NULL THEN
      NEW.id := md5('sim13|renglon|' || NEW.count_id::text || '|' || NEW.product_id::text)::uuid;
    END IF;
    RETURN NEW;
  END $f$;
  DROP TRIGGER IF EXISTS sim13_id_del_renglon ON commercial.inventory_count_items;
  CREATE TRIGGER sim13_id_del_renglon BEFORE INSERT ON commercial.inventory_count_items
    FOR EACH ROW EXECUTE FUNCTION sim13.id_del_renglon();
`;

function partes(url: string): { servidor: string; base: string; cola: string } {
  const m = URL_LOCAL.exec(url);
  if (!m) throw new Error('⛔ la base desechable sólo se crea en un servidor LOCAL (localhost o 127.0.0.1)');
  return { servidor: m[1], base: m[2], cola: m[3] ?? '' };
}

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Crea una copia de la base de `urlPlantilla` y devuelve una conexión a la copia, con los ids fijados y las vistas
 * del corte puestas. `etiqueta`: letras, números y guion bajo (va en el nombre de la base).
 */
export async function crearBaseDesechable(urlPlantilla: string, etiqueta: string): Promise<BaseDesechable> {
  const { servidor, base: plantilla, cola } = partes(urlPlantilla);
  if (plantilla.startsWith(PREFIJO_DESECHABLE)) throw new Error('⛔ la plantilla no puede ser una base desechable');
  const limpia = etiqueta.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 24);
  const nombre = `${PREFIJO_DESECHABLE}${process.pid}_${Date.now().toString(36)}_${limpia}`;
  const admin = knexFactory({ client: 'pg', connection: `${servidor}postgres${cola}`, pool: { min: 0, max: 1 } });
  let knex: Knex | null = null;
  let destruida = false;
  const destruir = async () => {
    if (destruida) return;
    destruida = true;
    if (knex) await knex.destroy().catch(() => undefined);
    try {
      await admin.raw(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`);
    } finally {
      await admin.destroy().catch(() => undefined);
    }
  };
  try {
    const { rows } = await admin.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ el servidor de pruebas es PRODUCCIÓN. Abortado.');

    // Restos de corridas que murieron: sin conexiones y viejos. Lo que otra corrida está usando no se toca.
    // Limpiar restos es cortesía: si no se puede medir su edad, no se borra nada y la corrida sigue.
    const restos = (
      await admin
        .raw(
          `SELECT d.datname
             FROM pg_database d
            WHERE left(d.datname, ?) = ? AND NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.datname = d.datname)
              AND (pg_stat_file('base/' || d.oid || '/PG_VERSION')).modification < now() - make_interval(mins => ?)`,
          [PREFIJO_DESECHABLE.length, PREFIJO_DESECHABLE, RESTO_VIEJO_MIN],
        )
        .catch(() => ({ rows: [] }))
    ).rows as { datname: string }[];
    for (const r of restos) if (r.datname.startsWith(PREFIJO_DESECHABLE)) await admin.raw(`DROP DATABASE IF EXISTS "${r.datname}"`);

    // La copia exige que nadie más esté conectado a la plantilla: se espera, y si no se desocupa se dice quién.
    const t0 = Date.now();
    for (;;) {
      try {
        await admin.raw(`CREATE DATABASE "${nombre}" TEMPLATE "${plantilla}"`);
        break;
      } catch (e) {
        const ocupado = (e as { code?: string }).code === '55006';
        if (!ocupado || Date.now() - t0 > ESPERA_PLANTILLA_MS) {
          if (!ocupado) throw e;
          const quien = (await admin.raw(`SELECT count(*)::int AS n, string_agg(DISTINCT coalesce(application_name, '?'), ', ') AS apps FROM pg_stat_activity WHERE datname = ?`, [plantilla])).rows[0];
          throw new Error(`NO MEDIDO: la base de prueba «${plantilla}» tiene ${quien.n} conexión(es) abiertas (${quien.apps}) y no se pudo copiar en ${ESPERA_PLANTILLA_MS / 1000} s.`);
        }
        await esperar(750);
      }
    }
    const ms_copia = Date.now() - t0;
    const url = `${servidor}${nombre}${cola}`;
    knex = knexFactory({ client: 'pg', connection: url, pool: { min: 0, max: 4 } });
    await knex.raw(ID_NO_AL_AZAR);
    await knex.transaction((trx) => asegurarVistasDelCorte(trx));
    return { nombre, url, knex, ms_copia, destruir };
  } catch (e) {
    await destruir();
    throw e;
  }
}

/** Fija el escenario de los ids que genere el sistema y reinicia su secuencia. Una vez por escenario, antes de escribir. */
export async function fijarEscenario(knex: Knex, escenario: string): Promise<void> {
  const usado = (await knex.raw(`SELECT 1 FROM sim13.usados WHERE escenario = ?`, [escenario])).rows.length > 0;
  if (usado) throw new Error(`el escenario «${escenario}» ya se corrió en esta base desechable: sus identificadores chocarían. Usa otra base (o otro id/semilla).`);
  await knex.raw(`INSERT INTO sim13.usados (escenario) VALUES (?)`, [escenario]);
  await knex.raw(`UPDATE sim13.actual SET escenario = ?`, [escenario]);
  await knex.raw(`ALTER SEQUENCE sim13.seq RESTART`);
}
