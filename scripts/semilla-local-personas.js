#!/usr/bin/env node
/**
 * `[AU.40][AU.41][AU.42]` Datos de PRUEBA para comprobar Personas (/admin/users) en la base LOCAL.
 *
 *   node scripts/semilla-local-personas.js            → siembra (o vuelve a sembrar: borra lo suyo y lo crea de nuevo)
 *   node scripts/semilla-local-personas.js --limpiar  → borra las cuentas, enrolamientos, fichas e incidencias que sembró
 *       (la plaza, sus 2 relojes y sus checadas se quedan: la base no deja borrar checadas, RH.15.1)
 *
 * ⛔ Sólo corre contra 127.0.0.1/platform_local (lee DATABASE_URL_NEW del .env) y se niega si el
 * system_identifier es el de producción. No imprime la URL. Todo va en UNA transacción.
 *
 * Qué siembra — 9 cuentas (nombres inventados, todos con «Prueba»; plaza «Plaza de Prueba AU42»):
 *   1. «Se queda» con UNA cuenta que entró:  Jorge Tamariz Olmedo Prueba
 *        · @prueba.au42.jtamariz   almacenista, activa, entró ayer, SIN reloj          → la sugerida
 *        · @prueba.au42.reloj214   sin_acceso, invitada, nunca entró, reloj 214 (2 relojes), checó estos días
 *   2. VARIAS entraron (decide una persona, «Ver huella»):  Laura Bracamontes Ibarra Prueba
 *        · @prueba.au42.lbracamontes   supervisor_ventas, entró hoy, reloj 301
 *        · @prueba.au42.lbracamontes2  vendedor_ruta, entró hace 100 días, sin reloj
 *   3. NINGUNA entró (sólo se cuenta, no se lista):  Pedro Zubieta Gil Prueba ×2, sin_acceso
 *   4. Pestaña Asistencia:  Ana Ledesma Quiroz Prueba (@prueba.au42.aledesma), cajero, reloj 405,
 *        incidencias: vacaciones 5 días (cuenta), falta injustificada (cuenta), horario distinto (por
 *        calificar), permiso con goce (rechazada), incapacidad 3 días (cuenta) y una anulada (no debe salir).
 *   5. Sin reloj:  la cuenta @prueba.au42.jtamariz → la pestaña dice «No tiene reloj ligado».
 *   6. Una cuenta suspendida (@prueba.au42.suspendida) y una dada de baja (@prueba.au42.baja): para el filtro de Estado.
 *   7. [AU.46] Sucursal › Personal: @prueba.au42.encargada (encargado_tienda, 03) que SÍ entra, con una contraseña al
 *      azar que se imprime sólo en la terminal, y la llave HR_PREREGISTRO_CAPTURAR como excepción de la persona. En el
 *      reloj de la plaza checan sin ser nadie: 501 «JUAN P», 502 «MARIA GUADALUPE R», 503 «PEDRO SANCHEZ LOPEZ» y 504
 *      «ANA LEDESMA» (ya existe: la pantalla la propone). NO le deben salir: 505 (checa en la sucursal 04) ni 506 (hace 20 días).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = path.resolve(__dirname, '..');
const { Client } = require(path.join(REPO, 'node_modules/pg'));
const bcrypt = require(path.join(REPO, 'node_modules/bcryptjs'));
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SID_PROD = '7688376744939610156';
const PREFIJO = 'prueba.au42.';
const SITIO = 'prueba-au42';
const SERIE = 'PRUEBAAU42';
/** Una segunda plaza: para que Laura cheque en dos sedes el mismo día (cruces). */
const SITIO2 = 'prueba-au42-b';

function destinoLocal() {
  const env = fs.readFileSync(path.join(REPO, '.env'), 'utf8');
  const raw = (env.match(/^DATABASE_URL_NEW=(.+)$/m) || [])[1];
  if (!raw) throw new Error('No hay DATABASE_URL_NEW en el .env.');
  const u = new URL(raw.trim().replace(/^["']|["']$/g, ''));
  if (u.hostname === 'localhost') u.hostname = '127.0.0.1';
  if (u.hostname !== '127.0.0.1' || u.pathname !== '/platform_local') {
    throw new Error(`Me niego: el destino no es 127.0.0.1/platform_local (host ${u.hostname}).`);
  }
  return u.toString();
}

/** Hora de México (UTC-6, sin horario de verano desde 2022) para `punched_local`. */
const local = (d) => new Date(d.getTime() - 6 * 3600_000).toISOString().replace('T', ' ').slice(0, 19);
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

async function limpiar(c) {
  // `[AU.46]` También lo que la encargada de prueba registró desde la pantalla (con el checador: `rh.prueba-au42.*`;
  // a mano: lo que ella asentó como `preregistro_sucursal`).
  const ids = (await c.query(`
      SELECT id FROM identity.users WHERE tenant_id=$1 AND (username LIKE $2 OR username LIKE 'rh.prueba-au42.%'
         OR id IN (SELECT ev.user_id FROM identity.user_events ev JOIN identity.users e ON e.id = ev.actor_user_id
                    WHERE ev.event = 'preregistro_sucursal' AND e.username = $3))`,
    [TENANT, PREFIJO + '%', PREFIJO + 'encargada'])).rows.map((r) => r.id);
  const devs = (await c.query(`SELECT id FROM hr.attendance_devices WHERE tenant_id=$1 AND serial_number LIKE $2`, [TENANT, SERIE + '%'])).rows.map((r) => r.id);
  const n = {};
  n.incidencias = (await c.query(`DELETE FROM hr.attendance_incident_log WHERE tenant_id=$1 AND incident_id IN (SELECT id FROM hr.attendance_incidents WHERE tenant_id=$1 AND site_code=$2)`, [TENANT, SITIO])).rowCount;
  n.incidencias = (await c.query(`DELETE FROM hr.attendance_incidents WHERE tenant_id=$1 AND site_code=$2`, [TENANT, SITIO])).rowCount;
  n.horarios = (await c.query(`DELETE FROM hr.person_schedules WHERE tenant_id=$1 AND site_code IN ($2, $3)`, [TENANT, SITIO, SITIO2])).rowCount;
  n.fichas = (await c.query(`DELETE FROM hr.person_site_profiles WHERE tenant_id=$1 AND site_code IN ($2, $3)`, [TENANT, SITIO, SITIO2])).rowCount;
  // ⛔ Las checadas NO se borran (regla RH.15.1 de la base: son registro de asistencia). Por eso la plaza, sus
  // dos relojes y sus checadas se QUEDAN y se reusan al volver a sembrar; sin enrolamientos no son de nadie.
  if (devs.length) {
    n.relojes = (await c.query(`DELETE FROM hr.device_enrollments WHERE tenant_id=$1 AND device_id = ANY($2::uuid[])`, [TENANT, devs])).rowCount;
  }
  if (ids.length) {
    await c.query(`DELETE FROM identity.user_events WHERE user_id = ANY($1::uuid[]) OR actor_user_id = ANY($1::uuid[])`, [ids]);
    await c.query(`DELETE FROM identity.user_permissions WHERE tenant_id=$1 AND user_id = ANY($2::uuid[])`, [TENANT, ids]);
    n.cuentas = (await c.query(`DELETE FROM identity.users WHERE tenant_id=$1 AND id = ANY($2::uuid[])`, [TENANT, ids])).rowCount;
  }
  return n;
}

async function sembrar(c) {
  // La plaza y los relojes se reusan si ya existen (ver `limpiar`).
  const sitio = await c.query(`SELECT 1 FROM hr.attendance_sites WHERE tenant_id=$1 AND code=$2`, [TENANT, SITIO]);
  if (!sitio.rowCount) await c.query(`INSERT INTO hr.attendance_sites (tenant_id, code, name, warehouse_code) VALUES ($1, $2, 'Plaza de Prueba AU42', '03')`, [TENANT, SITIO]);
  const reloj = async (s) => {
    const ya = await c.query(`SELECT id FROM hr.attendance_devices WHERE tenant_id=$1 AND serial_number=$2`, [TENANT, SERIE + s]);
    if (ya.rowCount) return ya.rows[0].id;
    return (await c.query(`INSERT INTO hr.attendance_devices (tenant_id, serial_number, site_code, label) VALUES ($1,$2,$3,$4) RETURNING id`,
      [TENANT, SERIE + s, SITIO, `Reloj de prueba ${s}`])).rows[0].id;
  };
  const A = await reloj('A');
  const B = await reloj('B');

  const cuenta = async (u, nombre, rol, status, entroHaceDias) => (await c.query(`
      INSERT INTO identity.users (tenant_id, username, nombre, role_name, kind, status, warehouse_code, password_hash, last_login_at)
      VALUES ($1, $2, $3, $4, 'interno', $5, '03', $7, $6) RETURNING id`,
    [TENANT, PREFIJO + u, nombre, rol, status, entroHaceDias == null ? null : new Date(Date.now() - entroHaceDias * 864e5),
      // No es un hash bcrypt: con estas cuentas NO se puede entrar (la base exige algo salvo a las invitadas).
      status === 'invited' ? null : '!sin-acceso-cuenta-de-prueba'])).rows[0].id;

  const ligar = async (userId, codigo, dispositivos = [A, B]) => {
    for (const d of dispositivos) {
      await c.query(`INSERT INTO hr.device_enrollments (tenant_id, device_id, device_user_id, device_name, user_id, match_status) VALUES ($1,$2,$3,$4,$5,'confirmado')`,
        [TENANT, d, codigo, `PRUEBA ${codigo}`, userId]);
    }
    await c.query(`INSERT INTO hr.person_site_profiles (tenant_id, site_code, person_code, report_section) VALUES ($1,$2,$3,'PRUEBAS')`, [TENANT, SITIO, codigo]);
  };
  const checar = async (codigo, dias) => {
    for (const n of dias) {
      for (const h of [9, 18]) {
        const t = new Date(); t.setDate(t.getDate() - n); t.setUTCHours(h + 6, n % 3 === 0 ? 12 : 0, 0, 0);
        if (t > new Date()) continue;
        await c.query(`INSERT INTO hr.attendance_logs (tenant_id, device_id, device_user_id, punched_at, punched_local) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [TENANT, A, codigo, t, local(t)]);
      }
    }
  };

  // 1. Una entró
  const jt = await cuenta('jtamariz', 'Jorge Tamariz Olmedo Prueba', 'almacenista', 'active', 1);
  const r214 = await cuenta('reloj214', 'Tamariz Olmedo Jorge Prueba', 'sin_acceso', 'invited', null);
  await ligar(r214, '214');
  await checar('214', [0, 1, 2, 3, 4]);

  // 2. Varias entraron
  const lb = await cuenta('lbracamontes', 'Laura Bracamontes Ibarra Prueba', 'supervisor_ventas', 'active', 0);
  await cuenta('lbracamontes2', 'Bracamontes Ibarra Laura Prueba', 'vendedor_ruta', 'active', 100);
  await ligar(lb, '301', [A]);
  await checar('301', [0, 1, 2]);
  // Laura también checa en una SEGUNDA plaza hoy y ayer (a mediodía): son 2 días de cruce.
  const s2 = await c.query(`SELECT 1 FROM hr.attendance_sites WHERE tenant_id=$1 AND code=$2`, [TENANT, SITIO2]);
  if (!s2.rowCount) await c.query(`INSERT INTO hr.attendance_sites (tenant_id, code, name, warehouse_code) VALUES ($1, $2, 'Plaza de Prueba AU42 B', '04')`, [TENANT, SITIO2]);
  const yaC = await c.query(`SELECT id FROM hr.attendance_devices WHERE tenant_id=$1 AND serial_number=$2`, [TENANT, SERIE + 'C']);
  const C = yaC.rowCount ? yaC.rows[0].id : (await c.query(`INSERT INTO hr.attendance_devices (tenant_id, serial_number, site_code, label) VALUES ($1,$2,$3,'Reloj de prueba C') RETURNING id`, [TENANT, SERIE + 'C', SITIO2])).rows[0].id;
  await c.query(`INSERT INTO hr.device_enrollments (tenant_id, device_id, device_user_id, device_name, user_id, match_status) VALUES ($1,$2,'77','PRUEBA 77',$3,'confirmado')`, [TENANT, C, lb]);
  for (const n of [0, 1]) {
    const t = new Date(); t.setDate(t.getDate() - n); t.setUTCHours(13 + 6, 30, 0, 0);
    if (t > new Date()) continue;
    await c.query(`INSERT INTO hr.attendance_logs (tenant_id, device_id, device_user_id, punched_at, punched_local) VALUES ($1,$2,'77',$3,$4) ON CONFLICT DO NOTHING`, [TENANT, C, t, local(t)]);
  }

  // 3. Ninguna entró
  await cuenta('pzubieta', 'Pedro Zubieta Gil Prueba', 'sin_acceso', 'invited', null);
  await cuenta('pzubieta2', 'Zubieta Gil Pedro Prueba', 'sin_acceso', 'invited', null);

  // 4. Asistencia con incidencias
  const al = await cuenta('aledesma', 'Ana Ledesma Quiroz Prueba', 'cajero', 'active', 1);
  await ligar(al, '405', [A]);
  await checar('405', [0, 1, 3, 4, 7, 8]);
  // Su horario asignado por RH: lun–vie 9 a 18, comida 60 min, y sábado 9 a 14.
  await c.query(`INSERT INTO hr.person_schedules (tenant_id, site_code, person_code, user_id, shift_starts, ends_at, lunch_minutes, works_saturday,
                   saturday_starts_at, saturday_ends_at, confirmed_by_name, created_at, updated_at)
                 VALUES ($1,$2,'405',$3,ARRAY['09:00']::time[],'18:00',60,true,'09:00','14:00','semilla de prueba',now(),now())`, [TENANT, SITIO, al]);
  const inc = (tipo, desde, hasta, status, extra = {}) => c.query(`
      INSERT INTO hr.attendance_incidents (tenant_id, site_code, person_code, incident_type, date_from, date_to, status, note,
             created_by_name, rated_by_name, rated_at, rejection_reason, voided_by_name, voided_at, void_reason)
      VALUES ($1,$2,'405',$3,$4,$5,$6,$7,'semilla de prueba',$8,$9,$10,$11,$12,$13)`,
    [TENANT, SITIO, tipo, desde, hasta, status, extra.note ?? null,
      ['calificada', 'rechazada'].includes(status) ? 'semilla de prueba' : null, ['calificada', 'rechazada'].includes(status) ? new Date() : null,
      extra.motivo ?? null, status === 'anulada' ? 'semilla de prueba' : null, status === 'anulada' ? new Date() : null, status === 'anulada' ? 'prueba: no debe aparecer' : null]);
  await inc('vacaciones', dia(16), dia(12), 'calificada');
  await inc('falta_injustificada', dia(1), dia(1), 'calificada');
  await inc('horario_distinto', dia(0), dia(0), 'capturada', { note: 'sale temprano' });
  await inc('permiso_con_goce', dia(25), dia(25), 'rechazada', { motivo: 'sin autorización del jefe' });
  await inc('incapacidad', dia(40), dia(38), 'calificada');
  await inc('vacaciones', dia(30), dia(30), 'anulada');

  // 5b. `[AU.51]` Lo que dejó la carga de RH: sin usuario, con el apodo del reloj y sin puesto. En Sucursal › Personal
  //     sale con «falta nombre completo y puesto» y «Corregir».
  const apodo = await cuenta('apodo', 'Zoraida', 'sin_acceso', 'invited', null);
  await ligar(apodo, '407', [A]);
  await checar('407', [0, 1, 2]);

  // 6. Para el filtro de Estado
  await cuenta('suspendida', 'Cuenta Suspendida Prueba', 'sin_acceso', 'suspended', null);
  await cuenta('baja', 'Cuenta Baja Prueba', 'sin_acceso', 'terminated', null);

  // 7. `[AU.46]` Personal de la sucursal: una encargada de la 03 que SÍ puede entrar (contraseña al azar, se imprime
  //    sólo en la terminal) con la llave del pre-registro como excepción de la persona, sin tocar el rol.
  //    Y dos que checan en el reloj de la plaza sin ser nadie todavía.
  const clave = 'Prueba-' + crypto.randomBytes(6).toString('base64url');
  const enc = (await c.query(`
      INSERT INTO identity.users (tenant_id, username, nombre, role_name, kind, status, warehouse_code, password_hash, must_change_password,
                                  position_code, department_code)
      VALUES ($1, $2, 'Encargada Sucursal Prueba', 'encargado_tienda', 'interno', 'active', '03', $3, false,
              'encargado_sucursal', 'tienda') RETURNING id`,
    [TENANT, PREFIJO + 'encargada', bcrypt.hashSync(clave, 10)])).rows[0].id;
  // SUCURSAL_PENDIENTES_VER: el rol ya la tiene en prod (medido 2026-12-04) y la base local va atrasada.
  for (const k of ['HR_PREREGISTRO_CAPTURAR', 'SUCURSAL_PENDIENTES_VER']) {
    await c.query(`INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota) VALUES ($1,$2,$3,true,'semilla de prueba AU.46')`, [TENANT, enc, k]);
  }
  // Los que le toca completar (checan en SU plaza en 14 días) y dos que NO le deben salir:
  //   501/502 nombre corto del reloj · 503 nombre ya completo · 504 «ANA LEDESMA» = Ana Ledesma Quiroz Prueba, que YA
  //   existe (la pantalla debe proponerla, no duplicarla) · 506 checó hace 20 días (fuera de los 14).
  for (const [codigo, nombre, dias] of [['501', 'JUAN P', [0, 1, 2]], ['502', 'MARIA GUADALUPE R', [0, 1, 2]],
    ['503', 'PEDRO SANCHEZ LOPEZ', [0, 1]], ['504', 'ANA LEDESMA', [0]], ['506', 'LUIS YA NO VIENE', [20]]]) {
    await c.query(`INSERT INTO hr.device_enrollments (tenant_id, device_id, device_user_id, device_name) VALUES ($1,$2,$3,$4)`, [TENANT, A, codigo, nombre]);
    await checar(codigo, dias);
  }
  // 505 checa en la plaza B, que es de la sucursal 04: a la encargada de la 03 no le sale.
  await c.query(`INSERT INTO hr.device_enrollments (tenant_id, device_id, device_user_id, device_name) VALUES ($1,$2,'505','ROSA OTRA SUCURSAL')`, [TENANT, C]);
  for (const n of [0, 1]) {
    const t = new Date(); t.setDate(t.getDate() - n); t.setUTCHours(9 + 6, 5, 0, 0);
    if (t > new Date()) continue;
    await c.query(`INSERT INTO hr.attendance_logs (tenant_id, device_id, device_user_id, punched_at, punched_local) VALUES ($1,$2,'505',$3,$4) ON CONFLICT DO NOTHING`, [TENANT, C, t, local(t)]);
  }

  const cuentas = Number((await c.query(`SELECT count(*) n FROM identity.users WHERE tenant_id=$1 AND username LIKE $2`, [TENANT, PREFIJO + '%'])).rows[0].n);
  const incidencias = Number((await c.query(`SELECT count(*) n FROM hr.attendance_incidents WHERE tenant_id=$1 AND site_code=$2`, [TENANT, SITIO])).rows[0].n);
  return { cuentas, incidencias, plaza: SITIO, encargada: { usuario: PREFIJO + 'encargada', clave } };
}

(async () => {
  const limpiarSolo = process.argv.includes('--limpiar');
  const c = new Client({ connectionString: destinoLocal() });
  await c.connect();
  try {
    const sid = (await c.query('SELECT system_identifier::text s FROM pg_control_system()')).rows[0].s;
    if (sid === SID_PROD) throw new Error('Me niego: ésta es la base de PRODUCCIÓN.');
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    const borrado = await limpiar(c);
    const hecho = limpiarSolo ? null : await sembrar(c);
    await c.query('COMMIT');
    console.log('destino: 127.0.0.1/platform_local');
    console.log('borrado:', JSON.stringify(borrado));
    if (hecho) {
      const { encargada, ...resto } = hecho;
      console.log('sembrado:', JSON.stringify(resto), '· busca «Prueba» en /admin/users');
      // Cuenta ficticia de la base LOCAL (el script se niega con cualquier otra): la clave cambia en cada corrida.
      console.log(`encargada de prueba: usuario ${encargada.usuario} · contraseña ${encargada.clave} → /sucursal/personal`);
    }
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('ERROR', e.message);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
})();
