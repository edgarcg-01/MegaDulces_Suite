#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * `[PGP.71]` **Qué tablas toca Kepler cuando una persona captura un pago** — las 360, no sólo las
 * 242 que replica el ODS.
 *
 * Lee los contadores de Postgres (`pg_stat_user_tables`: inserciones, cambios y borrados por tabla),
 * que `kepler_push` puede ver sin permiso sobre cada tabla. Una foto antes y otra después de que
 * Tesorería capture UN pago; la diferencia son las tablas que el programa de Kepler escribió.
 * ⚠️ Lo que capture otra persona en esa ventana también sale: se hace con la ventana corta y se
 * cruza contra los documentos nuevos de `kdm1` en el mismo lapso.
 *
 *   node foto-contadores.js foto  <sucursal> > antes.json     # corre psql en md por ssh
 *   node foto-contadores.js foto  <sucursal> > despues.json
 *   node foto-contadores.js comparar antes.json despues.json
 *
 * La conexión sale del maestro `~/kepler-push.env` de `md` y nunca sale de ahí: las contraseñas se rotaron el
 * 2026-12-16, una por sucursal, y las copias de las máquinas de trabajo dejaron de servir.
 */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const MD = process.env.MD_SSH || 'superoot@192.168.0.222';
const SQL = `SET default_transaction_read_only = on;
COPY (SELECT relname, n_tup_ins, n_tup_upd, n_tup_del FROM pg_stat_user_tables WHERE schemaname='md' ORDER BY relname) TO STDOUT WITH CSV;`;

/**
 * Corre `sql` con psql en `md`, contra el Kepler de `suc`. Lo usa también `[PGP.265]`. La conexión se lee allá, sólo su
 * renglón: el maestro no se ejecuta con `.`, porque trae valores con espacios sin comillas.
 */
function correrEnMd(suc, sql, banderas = '') {
  if (!/^\d{2}$/.test(suc)) throw new Error(`Sucursal fuera de formato: «${suc}»`);
  const llave = `KEPLER_PUSH_URL_${suc}`;
  const remoto = `U=$(sed -n "s/^${llave}=//p" ~/kepler-push.env | tail -n 1 | tr -d "\\r\\042\\047"); [ -n "$U" ] || { echo "El maestro de md no tiene ${llave}" >&2; exit 3; }; psql "$U" -X -q ${banderas}`;
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', MD, remoto], { input: `${sql}\n`, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || 'psql falló');
  return r;
}

function foto(suc) {
  const r = correrEnMd(suc, SQL);
  const tablas = {};
  for (const l of r.stdout.split(/\r?\n/)) {
    const [t, i, u, d] = l.split(',');
    if (t && /^\d+$/.test(i)) tablas[t] = { ins: +i, upd: +u, del: +d };
  }
  if (!Object.keys(tablas).length) throw new Error('La foto salió vacía');
  console.log(JSON.stringify({ sucursal: suc, cuando: new Date().toISOString(), tablas }));
}

function comparar(a, b) {
  const A = JSON.parse(fs.readFileSync(a, 'utf8')), B = JSON.parse(fs.readFileSync(b, 'utf8'));
  console.log(`De ${A.cuando} a ${B.cuando} (${Object.keys(B.tablas).length} tablas):`);
  let n = 0;
  for (const [t, v] of Object.entries(B.tablas)) {
    const o = A.tablas[t] ?? { ins: 0, upd: 0, del: 0 };
    const d = { ins: v.ins - o.ins, upd: v.upd - o.upd, del: v.del - o.del };
    if (d.ins || d.upd || d.del) { n++; console.log(`  ${t.padEnd(18)} +${d.ins} insertadas · ${d.upd} cambiadas · ${d.del} borradas${A.tablas[t] ? '' : '  (tabla NUEVA)'}`); }
  }
  console.log(n ? `${n} tablas cambiaron.` : 'Ninguna tabla cambió.');
}

module.exports = { correrEnMd };

if (require.main === module) {
  const [, , cmd, x, y] = process.argv;
  if (cmd === 'foto') foto(x || '00');
  else if (cmd === 'comparar') comparar(x, y);
  else { console.error('Uso: foto <sucursal> | comparar <antes.json> <despues.json>'); process.exit(1); }
}
