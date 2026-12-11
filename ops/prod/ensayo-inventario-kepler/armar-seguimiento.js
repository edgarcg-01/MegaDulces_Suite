/* eslint-disable no-console */
/**
 * `[ICR.SEG.7]` **Arma la entrada de `ensayo.ts` con las rectificaciones de Prevención ya EXPORTADAS** (C4 del
 * seguimiento; Edgar, DS11: «ensayo verde y se aplica»; DS12: «el día que se escribe»).
 *
 * SÓLO LECTURA contra la base de la Suite. Corre DENTRO del pod de la API, con su rol de la app y el tenant en la
 * transacción (las credenciales no salen del pod):
 *
 *   kubectl -n prod exec -i <pod-api> -c api -- sh -c \
 *     "cd /app && COUNT_ID=<uuid> MARCA=INV-2026-00027-R1 MODO=ensayo PLANTILLAS=0000217,0000157,0000145 node -" \
 *     < ops/prod/ensayo-inventario-kepler/armar-seguimiento.js > /tmp/cfg.json
 *
 * Lee los lotes de la sección `seguimiento` del folio en estado `exportado` (exportar los congela: nadie les suma un
 * renglón mientras se escriben) y saca un renglón por producto: lo que encontró la sucursal (`contado`), la
 * rectificación con signo (`diferencia_contra_foto`: + entrada, − salida) y su unidad base, que `ensayo.ts` contrasta
 * con la ficha de Kepler antes de escribir. La fecha es la del día (DS12) y la marca es propia de la rectificación
 * (`<folio>-R<n>`): la del folio ya está en Kepler y el ensayo se niega a escribir dos veces la misma marca.
 *
 * Se niega (código 1) si: no hay lotes exportados, un SKU aparece dos veces, un renglón no cuadra consigo mismo
 * (contado − rectificación ≠ lo que Kepler tenía al recontar), falta la unidad, el folio es de prueba, o la marca no
 * empieza con el folio.
 */
const { Client } = require('pg');

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hoyMx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const r3 = (v) => Math.round(v * 1000) / 1000;

(async () => {
  const { COUNT_ID: countId, MARCA: marca, MODO: modo, PLANTILLAS: plantillas } = process.env;
  const url = process.env.DATABASE_URL_NEW_RUNTIME;
  const p = String(plantillas ?? '').split(',').map((x) => x.trim());
  if (!url || !UUID.test(countId ?? '') || !['ensayo', 'aplicar'].includes(modo ?? '') || p.length !== 3 || p.some((x) => !/^\d{7}$/.test(x))) {
    console.error('Uso: COUNT_ID=<uuid> MARCA=<folio>-R<n> MODO=<ensayo|aplicar> PLANTILLAS=<acta>,<entrada>,<salida> node armar-seguimiento.js');
    process.exit(1);
  }
  const c = new Client({ connectionString: url, statement_timeout: 30000 });
  await c.connect();
  try {
    await c.query('BEGIN READ ONLY');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    const f = (await c.query(
      `SELECT c.folio, c.es_prueba, w.kepler_code FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id WHERE c.id = $1`,
      [countId])).rows[0];
    if (!f) throw new Error('Folio no encontrado.');
    if (f.es_prueba) throw new Error(`${f.folio} es un folio de PRUEBA: no se escribe en Kepler.`);
    if (!/^\d{2}$/.test(String(f.kepler_code ?? ''))) throw new Error(`El almacén de ${f.folio} no tiene sucursal de Kepler.`);
    if (!new RegExp(`^${f.folio}-R\\d+$`).test(String(marca))) throw new Error(`La marca «${marca}» no es ${f.folio}-R<n>.`);

    const lotes = (await c.query(
      `SELECT id::text, documento, renglones, to_char(fecha_documento, 'YYYY-MM-DD') AS fecha
         FROM commercial.inventory_adjustment_batches
        WHERE count_id = $1 AND seccion = 'seguimiento' AND estado = 'exportado' AND contraajuste_de IS NULL ORDER BY created_at`,
      [countId])).rows;
    if (!lotes.length) throw new Error('No hay lotes del seguimiento EXPORTADOS: primero se exportan (eso los congela).');
    const rs = (await c.query(
      `SELECT l.documento, r.sku, r.nombre, r.unidad, r.foto::float8 AS foto, r.contado::float8 AS contado, r.cantidad::float8 AS cantidad
         FROM commercial.inventory_adjustment_batch_lines r JOIN commercial.inventory_adjustment_batches l ON l.id = r.batch_id
        WHERE l.id = ANY($1::uuid[]) ORDER BY l.created_at, r.renglon`, [lotes.map((l) => l.id)])).rows;
    await c.query('ROLLBACK');

    const malos = [];
    const vistos = new Set();
    const lineas = rs.map((r) => {
      const sku = String(r.sku ?? '').trim();
      const dif = r3((r.documento === 'N-A-30' ? 1 : -1) * Number(r.cantidad));
      if (!sku || vistos.has(sku)) malos.push({ sku, motivo: sku ? 'SKU repetido' : 'sin SKU' });
      vistos.add(sku);
      if (!String(r.unidad ?? '').trim()) malos.push({ sku, motivo: 'sin unidad' });
      if (r.foto == null || r3(Number(r.contado) - dif) !== r3(Number(r.foto)))
        malos.push({ sku, motivo: `contado ${r.contado} − rectificación ${dif} ≠ Kepler al recontar ${r.foto}` });
      return { sku, nombre: r.nombre, contado: Number(r.contado), diferencia_contra_foto: dif, unidad: String(r.unidad).trim() };
    });
    if (malos.length) {
      console.error(JSON.stringify({ rechazado: 'renglones que no se pueden escribir', malos }, null, 1));
      process.exit(1);
    }
    const cfg = {
      modo, sucursal: f.kepler_code, fecha: hoyMx(), folio_suite: marca, count_id: countId, zona: 'RECTIFICACION',
      plantillas: { acta: p[0], entrada: p[1], salida: p[2] },
      lineas, muestra: lineas.slice(0, 5).map((l) => l.sku),
      lotes: lotes.map((l) => ({ id: l.id, documento: l.documento, renglones: Number(l.renglones) })),
    };
    console.error(`# ${f.folio} → ${marca}: ${lotes.length} lote(s) exportado(s), ${lineas.length} renglón(es), sucursal ${f.kepler_code}, fecha ${cfg.fecha}`);
    console.log(JSON.stringify(cfg));
  } finally {
    await c.end();
  }
})().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
