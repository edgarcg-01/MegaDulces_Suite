#!/usr/bin/env node
/**
 * `[MET.PRECEDENTE.21]` (ADR-138 D7) **El auto-merge, preparado y con interruptor.**
 *
 * No es un robot: son dos reglas de GitHub sobre `main`. Quien mergea sigue siendo el dev, con
 * `gh pr merge <n> --auto --squash` en su PR; GitHub espera a que se cumpla la regla y entonces lo mergea.
 * ⛔ No lo muevas a un workflow: lo que mergea el `GITHUB_TOKEN` no dispara el CI de `main`, así que no se
 * sellaría ni llegaría a producción.
 *
 *   node scripts/auto-merge.js              qué hay hoy (sólo lee)
 *   node scripts/auto-merge.js preparar     crea las dos reglas APAGADAS, o las pone al día sin encenderlas
 *   node scripts/auto-merge.js encender     exige pruebas y la aprobación de Edgar en lo de CODEOWNERS
 *   node scripts/auto-merge.js apagar
 *   node scripts/auto-merge.js veda si|no   nadie mergea a `main`, salvo quien administra el repo
 *
 * Todo menos leer pide ser administrador del repo. `--self-test` corre las pruebas sin tocar GitHub.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const REPO = 'edgarcg-01/MegaDulces_Suite';
const ACTIONS = 15368; // la app GitHub Actions: un check con el mismo nombre puesto por otro no cuenta
const ADMIN = { actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' };

/**
 * Los checks que se exigen, con el nombre EXACTO del job: si uno cambia de nombre, GitHub espera para siempre
 * uno que ya no existe y no entra ningún PR. El `--self-test` los compara contra `ci.yml`.
 * Fuera a propósito: Caja General (Edgar, 2026-12-24) y las Pantallas del inventario (Edgar, 2026-12-16: con el
 * mismo código dan rojo o verde). Ésas se miran a mano.
 */
const CHECKS = [
  'Build & typecheck (affected)',
  'Secret scan (gitleaks)',
  'Lint & test (affected)',
  'Inventario contra Postgres real (bloquea)',
  'Escala del inventario (R-, bloquea si toca el inventario)',
  'Escala del inventario (L-, bloquea si toca el inventario)',
];

const base = (name, rules) => ({
  name,
  target: 'branch',
  conditions: { ref_name: { include: ['refs/heads/main'], exclude: [] } },
  bypass_actors: [ADMIN],
  rules,
});

const REGLA = base('main: merge con pruebas en verde', [
  {
    type: 'pull_request',
    parameters: {
      required_approving_review_count: 0, // lo que no está en CODEOWNERS no espera a nadie
      require_code_owner_review: true,
      dismiss_stale_reviews_on_push: true, // un cambio después de la aprobación la vuelve a pedir
      require_last_push_approval: false,
      required_review_thread_resolution: false,
      allowed_merge_methods: ['squash'],
    },
  },
  {
    type: 'required_status_checks',
    parameters: {
      strict_required_status_checks_policy: false,
      required_status_checks: CHECKS.map((context) => ({ context, integration_id: ACTIONS })),
    },
  },
]);

const VEDA = base('main: veda', [{ type: 'update' }]);

/** Por qué NO se puede encender todavía. Vacío = se puede. */
function impedimentos({ codeowners, jobs }) {
  const no = [];
  if (!codeowners) no.push('main no tiene .github/CODEOWNERS: nada esperaría la aprobación de Edgar.');
  else if (/^\s*\*\s/m.test(codeowners)) {
    no.push('el CODEOWNERS de main tiene dueño por omisión (`*`): TODOS los PR esperarían una aprobación. Falta mergear el de ADR-138.');
  }
  if (!jobs) no.push('no hay una corrida terminada del CI en main para saber si está en verde.');
  else {
    for (const c of CHECKS) {
      if (jobs[c] !== 'success') no.push(`«${c}» no está en verde en main (${jobs[c] ?? 'no corrió'}): ningún PR podría entrar.`);
    }
  }
  return no;
}

/** Los nombres de job que produce `ci.yml`, con la matriz de la escala ya abierta. */
function nombresDeJobs(yml) {
  const partes = (yml.match(/^\s+parte:\s*\[([^\]]+)\]/m)?.[1] ?? '').split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean);
  return [...yml.matchAll(/^ {4}name: (.+?)\s*$/gm)].flatMap(([, n]) =>
    n.includes('${{ matrix.parte }}') ? partes.map((p) => n.replace('${{ matrix.parte }}', p)) : [n]);
}

function gh(args, cuerpo) {
  return execFileSync('gh', args, { encoding: 'utf8', input: cuerpo && JSON.stringify(cuerpo), stdio: ['pipe', 'pipe', 'inherit'] }).trim();
}
const leer = (ruta) => JSON.parse(gh(['api', `repos/${REPO}/${ruta}`]));

const buscar = (regla) => leer('rulesets?per_page=100').find((r) => r.name === regla.name);

function poner(regla, enforcement) {
  const hay = buscar(regla);
  const estado = enforcement ?? hay?.enforcement ?? 'disabled';
  gh(['api', '-X', hay ? 'PUT' : 'POST', `repos/${REPO}/rulesets${hay ? `/${hay.id}` : ''}`, '--input', '-'], { ...regla, enforcement: estado });
  const quedo = buscar(regla)?.enforcement; // se vuelve a leer: lo que contestó la escritura no es el testigo
  if (quedo !== estado) throw new Error(`«${regla.name}» quedó en ${quedo ?? 'nada'} y se pidió ${estado}`);
}

function medir() {
  let codeowners = null;
  try { codeowners = Buffer.from(leer('contents/.github/CODEOWNERS?ref=main').content, 'base64').toString('utf8'); } catch { /* se dice en impedimentos */ }
  const corrida = leer('actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&per_page=1').workflow_runs[0];
  const jobs = corrida && Object.fromEntries(leer(`actions/runs/${corrida.id}/jobs?per_page=100`).jobs.map((j) => [j.name, j.conclusion]));
  return { codeowners, jobs, sha: corrida?.head_sha.slice(0, 9) };
}

function estado() {
  const dice = (r) => ({ active: 'ENCENDIDA', disabled: 'apagada' })[buscar(r)?.enforcement] ?? 'sin crear';
  console.log(`Auto-merge: ${dice(REGLA)} · Veda: ${dice(VEDA)}`);
  const m = medir();
  const no = impedimentos(m);
  console.log(no.length ? `No se puede encender (CI de main en ${m.sha ?? '—'}):\n  - ${no.join('\n  - ')}` : `Se puede encender: main en verde en ${m.sha}.`);
  return no;
}

function autoprueba() {
  const ok = (c, m) => { if (!c) { console.error(`✗ ${m}`); process.exitCode = 1; } else console.log(`✓ ${m}`); };
  const verde = Object.fromEntries(CHECKS.map((c) => [c, 'success']));
  const bueno = { codeowners: '# nota\n/ops/  @x\n', jobs: verde };
  ok(impedimentos(bueno).length === 0, 'con todo en verde y sin dueño por omisión, se puede encender');
  ok(impedimentos({ ...bueno, codeowners: '*   @a @b\n/ops/ @x\n' }).length === 1, 'NEGATIVA: con `*` en CODEOWNERS no se enciende');
  ok(impedimentos({ ...bueno, codeowners: null }).length === 1, 'NEGATIVA: sin CODEOWNERS no se enciende');
  ok(impedimentos({ ...bueno, jobs: { ...verde, 'Lint & test (affected)': 'failure' } }).length === 1, 'NEGATIVA: con Lint & test en rojo no se enciende');
  ok(impedimentos({ ...bueno, jobs: {} }).length === CHECKS.length, 'NEGATIVA: un job que no corrió no cuenta como verde');
  ok(impedimentos({ ...bueno, jobs: undefined }).length === 1, 'NEGATIVA: sin corrida no se enciende');
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  const faltan = (t) => CHECKS.filter((c) => !nombresDeJobs(t).includes(c));
  ok(faltan(yml).length === 0, `cada check exigido existe en ci.yml${faltan(yml).length ? `: falta ${faltan(yml).join(' · ')}` : ''}`);
  ok(faltan(yml.replace('name: Lint & test (affected)', 'name: Pruebas')).length === 1, 'NEGATIVA: si un job cambia de nombre, truena');
}

function main([accion = 'estado', valor]) {
  if (accion === '--self-test') return autoprueba();
  if (accion === 'estado') return void estado();
  if (accion === 'preparar') { poner(REGLA); poner(VEDA); return void estado(); }
  if (accion === 'apagar') { poner(REGLA, 'disabled'); return void estado(); }
  if (accion === 'encender') {
    if (estado().length) { process.exitCode = 1; return; }
    poner(REGLA, 'active');
    return void console.log('Encendido.');
  }
  if (accion === 'veda' && /^(si|sí|no)$/.test(valor ?? '')) { poner(VEDA, valor === 'no' ? 'disabled' : 'active'); return void estado(); }
  console.error('Uso: node scripts/auto-merge.js [estado | preparar | encender | apagar | veda si|no]');
  process.exitCode = 2;
}

main(process.argv.slice(2));
