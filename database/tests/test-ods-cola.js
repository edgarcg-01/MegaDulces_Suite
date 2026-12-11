/* eslint-disable no-console */
/**
 * `[OBS.15]` EL CANDADO DE LA COLA DE CAMBIOS — con sus pruebas NEGATIVAS.
 *
 * QUÉ PROTEGE. La cabecera de un documento (`kdm1`) llegaba al ODS en ~1 s y sus renglones
 * (`kdm2`) de 0 a 5.6 min después, porque el carril CTID no ve las filas que el heap de la réplica
 * acomoda por debajo del watermark (medido 2026-10-26: 4 de 9 ramas ciegas en `kdm2`, 2 en `kdm1`).
 * La cola (`database/importers/lib/ods-cola.js`) es el detector que no depende de la posición.
 *
 * Las formas de que esto sea decorativo, cada una con su bloque:
 *   · instalar el trigger SIN `ENABLE ALWAYS` (bloques 1 y 3): en el apply worker no dispara y la
 *     cola queda vacía PARA SIEMPRE — se vería exactamente igual que «no pasó nada»;
 *   · que el trigger pueda TIRAR (bloques 1 y 3): congelaría la suscripción entera de esa sucursal;
 *   · retirar la tabla antes que los triggers (bloque 1): el mismo congelamiento, al desinstalar;
 *   · que el drenado borre la entrada ANTES de entregar (bloque 3): un fallo perdería el cambio;
 *   · que la cabecera no viaje antes que sus renglones (bloque 3);
 *   · que propague borrados en vivo (bloque 3): el origen PODA historia que el ODS conserva;
 *   · que con la cola activa el carril siga corriendo la red de 5 min (bloque 2), o que SIN cola
 *     la apague (bloque 2, control): esa red es lo único que hoy repone lo que el ctid salta;
 *   · que dos carriles vacíen la cola de la MISMA tabla, o que el de caja no esté en tiempo real (bloque 4);
 *   · `[OPS.ING.1]` que el espejo, con la cola activa, siga releyendo la tabla entera cada 5 min, o que
 *     se salte la puesta al día o la red de 1 h (bloque 9), o que su `*` alcance tablas de otro carril (9b).
 *
 * El bloque 3 necesita un Postgres LOCAL con superusuario (`SET session_replication_role` lo
 * exige): en CI es el de `pruebas-db`; en la máquina, `ODS_COLA_TEST_URL`. Sin eso: NO MEDIDO.
 * Corre todo en UNA transacción con ROLLBACK: no deja nada en la base.
 *
 * Uso: node database/tests/test-ods-cola.js
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
// Antes del require: el carril lee la lista de la cola al cargar, y el bloque 5 mide su nota.
process.env.ODS_COLA_TABLES = 'kdm1,kdm2';
const { instalarSql, quitarSql, estadoCola, drenarCola, TRIGGER, autoSql, quitarAutoSql, expandirTablas, ponerAlDia } = require('../importers/lib/ods-cola');
const { syncCtid, crearCicloTiempoReal, borrarEnVivo, syncHash, COLA_RED_HASH_MS, _globs, _lits, matchesGlob } = require('../importers/kepler/replicate-ods-live').__test;

let ok = 0, fail = 0, noMedido = 0;
const A = (cond, msg) => { if (cond) { ok++; console.log(`  ✔ ${msg}`); } else { fail++; console.log(`  ✖ ${msg}`); } };
const NM = (msg) => { noMedido++; console.log(`  ○ NO MEDIDO — ${msg}`); };

const TABLAS = [{ tabla: 'kdm1', pk: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] }, { tabla: 'kdm2', pk: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'] }];

(async () => {
  console.log('\n[1] El SQL de instalación (puro)');
  {
    const lotes = instalarSql(TABLAS);
    const [base, ...porTabla] = lotes;
    const funcion = base.find((s) => /FUNCTION/.test(s));
    A(porTabla.length === 2, 'una transacción por tabla');
    A(porTabla.every((l) => l.some((s) => /CREATE OR REPLACE TRIGGER/.test(s)) && l.some((s) => /ENABLE ALWAYS TRIGGER/.test(s))),
      '⛔ el trigger y su ENABLE ALWAYS van en la MISMA transacción: nunca existe sin disparar en el apply worker');
    A(porTabla.every((l) => l[0] === `SET LOCAL lock_timeout = '3s'`), 'cada tabla con lock_timeout: no se cuelga detrás del apply worker');
    A(/to_regclass\('"ods"\.cola'\) IS NULL THEN RETURN NULL/.test(funcion), 'sin cola, el trigger sale sin error (no congela la suscripción)');
    A(!/EXCEPTION/i.test(funcion), '⛔ sin bloque EXCEPTION: una subtransacción por fila desbordaría la caché del clúster');
    A(!/--/.test(funcion), 'sin comentarios de línea dentro de la función (el instalador la imprime en una línea)');
    A(porTabla[1].some((s) => s.includes(`encolar('c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7')`)), 'la PK viaja como argumentos del trigger');
    let tiro = false; try { instalarSql([{ tabla: 'x', pk: [] }]); } catch { tiro = true; }
    A(tiro, 'una tabla sin PK se rechaza al instalar (no se podría leer por llave)');

    const q = quitarSql(TABLAS);
    const iTabla = q.findIndex((l) => l.some((s) => /DROP TABLE/.test(s)));
    const iTrig = q.map((l, i) => (l.some((s) => /DROP TRIGGER/.test(s)) ? i : -1)).filter((i) => i >= 0);
    A(iTrig.length === 2 && iTrig.every((i) => i < iTabla), '⛔ al retirar, los triggers SIEMPRE antes que la tabla');
  }

  console.log('\n[2] El cableado: con la cola activa el carril se salta las redes; sin ella, no');
  {
    const COLS = [['c1', 'character varying'], ['c2', 'character varying'], ['c3', 'character varying'], ['c4', 'numeric'],
      ['c5', 'numeric'], ['c6', 'character varying'], ['c9', 'date'], ['c43', 'character varying'], ['c68', 'date']]
      .map(([column_name, data_type]) => ({ column_name, data_type }));
    const META = { cols: COLS, pk: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] };
    const correr = async (code, opts) => {
      const consultas = [];
      const p = { async query(sql) { consultas.push(String(sql)); return /SELECT last_ctid FROM ods\.ctl/.test(sql) ? { rows: [{ last_ctid: '(0,0)' }] } : { rows: [], rowCount: 0 }; } };
      await syncCtid(p, code, 'kdm1', META, { apply: true, full: false, ...opts });
      return consultas;
    };
    const red = (qs) => qs.some((s) => /current_date - 3/.test(s));
    const estado = (qs) => qs.some((s) => /"c1" = \$1 AND/.test(s));
    // ⛔ La puesta al día: medido en el piloto de la 06, dos facturas capturadas segundos ANTES del
    // trigger quedaron fuera de la cola Y fuera de la red (que ya se saltaba). La primera pasada con
    // la cola activa tiene que correr las dos redes completas.
    const primera = await correr('06', { colaActiva: true });
    A(red(primera) && estado(primera), '⛔ PRIMERA pasada con cola: corre las dos redes una vez (cubre lo de antes del trigger)');
    const conCola = await correr('06', { colaActiva: true });
    A(conCola.some((s) => /ctid > \$1::tid/.test(s)), 'con cola, el ctid SIGUE corriendo (es barato y mantiene `ods.ctl` al día)');
    A(!red(conCola) && !estado(conCola), 'ya puesta al día: NI la red de 3 días NI la de estado (eran el ciclo de ~1.5 s cada 5 min)');
    const sinCola = await correr('07', { colaActiva: false });
    A(red(sinCola) && estado(sinCola), 'CONTROL: sin cola, las dos redes corren como siempre');
    // El caso real de una instalación: la rama corrió su red hace un momento (SIN cola) y en ese
    // instante se activa la cola. La puesta al día no puede esperar su turno de 5 min, ni darse por
    // hecha porque la red ya había corrido sin cola.
    await correr('08', { colaActiva: false });
    const recienActivada = await correr('08', { colaActiva: true });
    A(red(recienActivada) && estado(recienActivada),
      '⛔ recién activada la cola, la puesta al día corre YA aunque la red haya corrido hace segundos sin cola');
    const full = []; const pf = { async query(sql) { full.push(String(sql)); return /last_ctid/.test(sql) ? { rows: [{ last_ctid: '(0,0)' }] } : { rows: [], rowCount: 0 }; } };
    await syncCtid(pf, '06', 'kdm1', META, { apply: true, full: true, colaActiva: true });
    A(red(full), '`--full` corre la red aunque haya cola (una reparación no se salta nada)');
  }

  console.log('\n[2b] El ORDEN del drenado (con un doble: valida el orden, no el SQL — eso es el bloque 3)');
  {
    const META = { cols: [{ column_name: 'c1', data_type: 'character varying' }, { column_name: 'c7', data_type: 'numeric' }], pk: ['c1', 'c7'] };
    const doble = (pasos) => ({
      async query(sql) {
        const s = String(sql);
        if (/FROM "ods"\.cola WHERE tabla = ANY/.test(s)) {
          pasos.push('leer-cola');
          return { rows: [{ id: 1, tabla: 'kdm2', llave: { c1: '06', c7: 1 }, op: 'I', espera_ms: 40 },
            { id: 2, tabla: 'kdm1', llave: { c1: '06', c7: 1 }, op: 'I', espera_ms: 30 }] };
        }
        if (/jsonb_to_recordset/.test(s)) { pasos.push('leer-filas'); return { rows: [{ c1: '06', c7: 1 }] }; }
        if (/DELETE FROM "ods"\.cola/.test(s)) { pasos.push('borrar'); return { rowCount: 1 }; }
        return { rows: [] };
      },
    });
    const pasos = [];
    await drenarCola(doble(pasos), { tablas: ['kdm1', 'kdm2'], metaDe: async () => META, enviar: async (t) => { pasos.push(`enviar-${t}`); return { rowCount: 1 }; } });
    A(pasos.indexOf('enviar-kdm1') < pasos.indexOf('enviar-kdm2'), 'la cabecera (kdm1) se entrega antes que el renglón (kdm2) aunque llegó DESPUÉS a la cola');
    A(pasos.indexOf('enviar-kdm1') < pasos.indexOf('borrar'), '⛔ se borra de la cola DESPUÉS de entregar, nunca antes');
    const fallo = [];
    let tiro = false;
    try { await drenarCola(doble(fallo), { tablas: ['kdm1'], metaDe: async () => META, enviar: async () => { throw new Error('destino caído'); } }); } catch { tiro = true; }
    A(tiro && !fallo.includes('borrar'), '⛔ si la entrega falla, NO se borra nada de la cola (se reintenta en la pasada siguiente)');
  }

  console.log('\n[3] Contra un Postgres real: el trigger, el apply worker y el drenado');
  {
    const url = process.env.ODS_COLA_TEST_URL || process.env.DATABASE_URL_NEW || '';
    const local = /@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);
    if (!local) {
      NM('ni ODS_COLA_TEST_URL ni DATABASE_URL_NEW apuntan a un Postgres local; corre en CI (pruebas-db).');
    } else {
      const c = new Client({ connectionString: url.replace('localhost', '127.0.0.1'), statement_timeout: 30000 });
      await c.connect();
      const su = (await c.query(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`)).rows[0]?.rolsuper;
      if (!su) {
        NM('el rol no es superusuario: no puede fijar session_replication_role (lo que hace el apply worker).');
      } else {
        const sfx = String(process.pid);
        const F = `zz_md_${sfx}`, Q = `zz_ods_${sfx}`;
        const op = { esquemaFuente: F, esquemaCola: Q };
        await c.query('BEGIN');
        try {
          await c.query(`CREATE SCHEMA ${F}`);
          await c.query(`CREATE TABLE ${F}.kdm1 (c1 varchar, c2 varchar, c3 varchar, c4 numeric, c5 numeric, c6 varchar, c16 numeric,
                           PRIMARY KEY (c1, c2, c3, c4, c5, c6))`);
          await c.query(`CREATE TABLE ${F}.kdm2 (c1 varchar, c2 varchar, c3 varchar, c4 numeric, c5 numeric, c6 varchar, c7 numeric,
                           c8 varchar, c13 numeric, PRIMARY KEY (c1, c2, c3, c4, c5, c6, c7))`);
          for (const l of instalarSql(TABLAS, op)) for (const s of l) await c.query(s);
          // Columnas como las reporta information_schema de la réplica (c4/c5 numéricos, como en md.*).
          const cols = (pares) => pares.map(([column_name, data_type]) => ({ column_name, data_type }));
          const LLAVE = [['c1', 'character varying'], ['c2', 'character varying'], ['c3', 'character varying'],
            ['c4', 'numeric'], ['c5', 'numeric'], ['c6', 'character varying']];
          const META = {
            kdm1: { cols: cols([...LLAVE, ['c16', 'numeric']]), pk: TABLAS[0].pk },
            kdm2: { cols: cols([...LLAVE, ['c7', 'numeric'], ['c8', 'character varying'], ['c13', 'numeric']]), pk: TABLAS[1].pk },
          };
          const cuenta = async () => Number((await c.query(`SELECT count(*) FROM ${Q}.cola`)).rows[0].count);
          const llamadas = [];
          const enviar = async (t, meta, filas) => { llamadas.push({ t, filas }); return { rowCount: filas.length }; };
          const drenar = (extra = {}) => drenarCola(c, { tablas: ['kdm1', 'kdm2'], metaDe: async (t) => META[t], enviar, ...op, ...extra });

          A((await estadoCola(c, ['kdm1', 'kdm2'], op)).tablas.kdm2 === 'activa', 'instalada: estado `activa`');

          // ⛔ La negativa que justifica el ALWAYS: con el trigger normal, el apply worker no lo dispara.
          await c.query(`ALTER TABLE ${F}.kdm2 ENABLE TRIGGER ${TRIGGER}`);
          A((await estadoCola(c, ['kdm2'], op)).tablas.kdm2 === 'apagada', 'con ENABLE normal el estado dice `apagada` (no `activa`, no `ausente`)');
          await c.query(`SET LOCAL session_replication_role = replica`);
          await c.query(`INSERT INTO ${F}.kdm2 VALUES ('06','U','D',8,1,'0000001',9,'X',1)`);
          A(await cuenta() === 0, '⛔ NEGATIVA: trigger sin ALWAYS + rol de réplica (el apply worker) = la cola NO se entera');
          await c.query(`DELETE FROM ${F}.kdm2`);
          await c.query(`SET LOCAL session_replication_role = origin`);
          await c.query(`ALTER TABLE ${F}.kdm2 ENABLE ALWAYS TRIGGER ${TRIGGER}`);
          await c.query(`SET LOCAL session_replication_role = replica`);

          // Una factura: cabecera + 3 renglones, como los aplica la suscripción.
          await c.query(`INSERT INTO ${F}.kdm2 VALUES ('06','U','D',8,1,'0001853',1,'17804',100),('06','U','D',8,1,'0001853',2,'17805',200),('06','U','D',8,1,'0001853',3,'17806',300)`);
          await c.query(`INSERT INTO ${F}.kdm1 VALUES ('06','U','D',8,1,'0001853',600)`);
          A(await cuenta() === 4, 'con ALWAYS + rol de réplica, la cola anota las 4 filas');
          const r1 = await drenar();
          A(r1.porTabla.kdm1?.enviadas === 1 && r1.porTabla.kdm2?.enviadas === 3, 'el drenado entrega 1 cabecera y 3 renglones');
          A(llamadas[0]?.t === 'kdm1' && llamadas[1]?.t === 'kdm2', 'la cabecera se entrega ANTES que sus renglones, en la misma pasada');
          A(llamadas[0]?.filas[0]?.c16 !== undefined && Number(llamadas[0].filas[0].c16) === 600, 'entrega la FILA completa leída por su PK (no sólo la llave)');
          A(await cuenta() === 0, 'y vacía lo que entregó');
          A(Number.isFinite(r1.espera_max_ms) && r1.espera_max_ms >= 0, 'mide la espera réplica→ODS con el reloj de la base');

          // UPDATE: viaja el valor NUEVO. Tres updates de la misma fila = una sola lectura.
          llamadas.length = 0;
          for (const v of [101, 102, 103]) await c.query(`UPDATE ${F}.kdm2 SET c13 = ${v} WHERE c7 = 1`);
          const r2 = await drenar();
          A(r2.leidas === 3 && r2.porTabla.kdm2?.llaves === 1 && Number(llamadas[0]?.filas[0]?.c13) === 103,
            'tres UPDATE de la misma fila → UNA lectura, con el valor final');

          // DELETE: se cuenta, NO se entrega (el origen poda historia que el ODS conserva).
          llamadas.length = 0;
          await c.query(`DELETE FROM ${F}.kdm2 WHERE c7 = 3`);
          const pedidosDeBorrar = [];
          const r3 = await drenar({ borrar: async (t, m, ll) => { pedidosDeBorrar.push(...ll); return { borradas: ll.length }; } });
          A(r3.borradas === 1 && llamadas.length === 0, '⛔ un borrado se CUENTA y no se entrega como fila');
          A(pedidosDeBorrar.length === 1 && Number(pedidosDeBorrar[0].c7) === 3 && r3.propagadas === 1,
            '[OBS.15.10] y a `borrar` le llega EXACTAMENTE la llave que el origen ya no tiene');

          // Si entregar falla, nada se pierde.
          await c.query(`UPDATE ${F}.kdm2 SET c13 = 999 WHERE c7 = 2`);
          let tiro = false;
          try { await drenarCola(c, { tablas: ['kdm1', 'kdm2'], metaDe: async (t) => META[t], enviar: async () => { throw new Error('destino caído'); }, ...op }); } catch { tiro = true; }
          A(tiro && await cuenta() === 1, '⛔ si la entrega falla, la entrada se QUEDA en la cola (se borra sólo al entregar)');
          llamadas.length = 0;
          await drenar();
          A(Number(llamadas[0]?.filas[0]?.c13) === 999 && await cuenta() === 0, 'y la pasada siguiente la entrega');

          // Un UPDATE que cambia la llave deja la vieja anotada como borrado.
          llamadas.length = 0;
          await c.query(`UPDATE ${F}.kdm2 SET c7 = 20 WHERE c7 = 2`);
          const r4 = await drenar();
          A(r4.porTabla.kdm2?.enviadas === 1 && r4.borradas === 1, 'cambiar la llave: la nueva se entrega y la vieja se cuenta como borrada');

          // ⛔ [OPS-AUD.13.3] Una PK con FECHA (las pólizas kdc2YYMM: c2 timestamp). pg entrega la fecha
          // como Date y la cola la anota como texto: si la firma compara esas dos formas, TODA llave se da
          // por borrada y `borrar` se lleva del ODS la fila recién embarcada (2026-10-28: 98 de 98 en prod).
          await c.query(`SET LOCAL session_replication_role = origin`);
          await c.query(`CREATE TABLE ${F}.kdc22601 (c1 numeric, c2 timestamp, c3 varchar, c8 varchar, c10 numeric, c5 numeric,
                           PRIMARY KEY (c1, c2, c3, c8, c10))`);
          const POL = [{ tabla: 'kdc22601', pk: ['c1', 'c2', 'c3', 'c8', 'c10'] }];
          for (const l of instalarSql(POL, op)) for (const s of l) await c.query(s);
          await c.query(`SET LOCAL session_replication_role = replica`);
          const META_POL = { cols: cols([['c1', 'numeric'], ['c2', 'timestamp without time zone'], ['c3', 'character varying'],
            ['c8', 'character varying'], ['c10', 'numeric'], ['c5', 'numeric']]), pk: POL[0].pk };
          await c.query(`INSERT INTO ${F}.kdc22601 VALUES (3236, '2026-01-19', '601-015', 'D', 2, 100.5)`);
          await c.query(`UPDATE ${F}.kdc22601 SET c5 = 0`);
          const ordenBorrar = [];
          llamadas.length = 0;
          const r5 = await drenarCola(c, { tablas: ['kdc22601'], metaDe: async () => META_POL, enviar, ...op,
            borrar: async (t, m, ll) => { ordenBorrar.push(...ll); return { borradas: ll.length }; } });
          A(r5.porTabla.kdc22601?.enviadas === 1 && Number(llamadas[0]?.filas[0]?.c5) === 0,
            'póliza (PK con fecha): el UPDATE se entrega con el valor nuevo');
          A(r5.borradas === 0 && ordenBorrar.length === 0,
            '⛔ [OPS-AUD.13.3] y NO se pide borrar: la fila existe (la firma compara fecha con fecha, no Date con texto)');
          A(!Object.keys(llamadas[0]?.filas[0] || {}).includes('__llave'), 'la llave interna no viaja como columna');
          // El cambio de cuenta (c3 en la PK): la nueva se entrega y la VIEJA sí se pide borrar.
          llamadas.length = 0; ordenBorrar.length = 0;
          await c.query(`UPDATE ${F}.kdc22601 SET c3 = '601-016'`);
          const r6 = await drenarCola(c, { tablas: ['kdc22601'], metaDe: async () => META_POL, enviar, ...op,
            borrar: async (t, m, ll) => { ordenBorrar.push(...ll); return { borradas: ll.length }; } });
          A(r6.porTabla.kdc22601?.enviadas === 1 && ordenBorrar.length === 1 && ordenBorrar[0].c3 === '601-015',
            'cambio de cuenta: se entrega la 601-016 y se pide borrar SÓLO la 601-015');
          await c.query(`DROP TABLE ${F}.kdc22601`); // su trigger se va con ella; la función la siguen usando kdm1/kdm2

          // El trigger NO puede romper la replicación: sin cola, la escritura sigue.
          await c.query(`SAVEPOINT sin_cola`);
          await c.query(`DROP TABLE ${Q}.cola`);
          let escribio = true;
          try { await c.query(`INSERT INTO ${F}.kdm2 VALUES ('06','U','D',8,1,'0009999',1,'X',1)`); } catch { escribio = false; }
          A(escribio, '⛔ sin la tabla de la cola, la fila se aplica igual (la suscripción no se congela)');
          await c.query(`ROLLBACK TO SAVEPOINT sin_cola`);

          await c.query(`SET LOCAL session_replication_role = origin`);
          for (const l of quitarSql(TABLAS, op)) for (const s of l) await c.query(s);
          A((await estadoCola(c, ['kdm1', 'kdm2'], op)).tablas.kdm1 === 'ausente', 'retirada: estado `ausente`');
        } finally {
          await c.query('ROLLBACK').catch(() => { /* la transacción ya terminó: nada que deshacer */ });
        }
      }
      await c.end();
    }
  }

  console.log('\n[4] Los manifiestos: ninguna tabla con dos consumidores, y caja en tiempo real');
  {
    const dir = path.join(__dirname, '../../ops/k3s');
    const yamls = fs.readdirSync(dir).filter((f) => f.endsWith('.yaml')).map((f) => ({ f, t: fs.readFileSync(path.join(dir, f), 'utf8') }));
    const conCola = yamls.filter((y) => /name: ODS_COLA_TABLES/.test(y.t));
    const envDe = (txt) => (k) => ((txt.match(new RegExp(`name: ${k}\\s*\\n\\s*value: "?([^"\\n]*)"?`)) || [])[1] || '').trim();
    const lista = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
    const cajaY = conCola.find((y) => /27-ods-live-caja/.test(y.f));
    const espejoY = conCola.find((y) => /23-ods-live-mirror/.test(y.f));
    A(!!cajaY, 'el carril de caja vacía su cola');
    A(conCola.every((y) => y === cajaY || y === espejoY),
      `sólo caja y el espejo vacían una cola (la vacían: ${conCola.map((y) => y.f).join(', ')})`);
    // `[OPS.ING.1]` Dos consumidores, NUNCA sobre la misma tabla: cada tabla de la cola de caja tiene que
    // quedar fuera del `*` del espejo (por ODS_EXCLUDE_TABLES, que ni la embarca, o por ODS_COLA_EXCLUIR).
    const choqueDe = (fuera, deCaja) => {
      const g = _globs(fuera), l = new Set(_lits(fuera));
      return deCaja.filter((x) => !(l.has(x) || fuera.includes(x) || matchesGlob(x.replace(/\*$/, '2612'), g)));
    };
    const cajaTablas = lista(envDe(cajaY?.t || '')('ODS_COLA_TABLES'));
    A(choqueDe(['kdm1', 'kdm2', 'kdc2*'], cajaTablas).length > 0,
      'CONTROL NEGATIVO: sin ODS_COLA_EXCLUIR el espejo SÍ chocaría con caja (la regla puede fallar)');
    if (espejoY) {
      const ve = envDe(espejoY.t);
      A(ve('ODS_COLA_TABLES') === '*', 'el espejo vacía la cola de SUS tablas (`*`), no una lista que se desfase');
      const choque = choqueDe([...lista(ve('ODS_EXCLUDE_TABLES')), ...lista(ve('ODS_COLA_EXCLUIR'))], cajaTablas);
      A(!choque.length, `⛔ ninguna tabla de la cola de caja la vacía también el espejo (chocan: ${choque.join(',') || 'ninguna'})`);
      A(!/^(1|true|yes)$/i.test(ve('ODS_COLA_BORRAR')), 'el espejo NO propaga borrados (eso sigue siendo decisión del carril de caja)');
    }
    const caja = cajaY?.t || '';
    const valor = (k) => ((caja.match(new RegExp(`name: ${k}\\s*\\n\\s*value: "?([^"\\n]*)"?`)) || [])[1] || '').trim();
    A(valor('ODS_COLA_TABLES') === 'kdm1,kdm2,kdc2*,kdud,kduv,kduk,kdue,kdm5',
      'vacía kdm1 y kdm2 (cabecera antes que renglones), las pólizas kdc2* [OPS-AUD.13] y la cartera: cliente → documento → aplicación [CXC.45]');
    A(/^(1|true|yes)$/i.test(valor('ODS_TIEMPO_REAL')), 'con ODS_TIEMPO_REAL (sin él el piso del sondeo vuelve a 1 s)');
    // De la línea `command:`, no del texto: el encabezado del YAML cita `--watch=1` en su historia.
    const w = Number((caja.match(/^\s*command:.*--watch=([0-9.]+)/m) || [])[1]);
    A(w > 0 && w < 1, `--watch por debajo de 1 s (es ${w})`);
    A(valor('KP_ODS_TABLES') === 'kdm1', 'y su KP_ODS_TABLES sigue siendo SÓLO kdm1 (kdm2 es del carril caliente: el recálculo de precio vive ahí)');
    A(/^(1|true|yes)$/i.test(valor('ODS_COLA_BORRAR')), '[OBS.15.10] el carril de caja propaga los borrados (decisión del PM)');
    const hot = yamls.find((y) => /20-ods-live-hot/.test(y.f))?.t || '';
    const valorHot = (k) => ((hot.match(new RegExp(`name: ${k}\\s*\\n\\s*value: "?([^"\\n]*)"?`)) || [])[1] || '').trim();
    A(valorHot('ODS_COLA_CUBRE') === 'kdm2', '[OBS.15.12] el caliente sabe que kdm2 la cubre la cola (no re-embarca su ventana)');
    A(!valorHot('ODS_COLA_TABLES'), 'y NO vacía la cola: ese sigue siendo el de caja');
  }

  console.log('\n[6] [OBS.15.12] Con la cola de otro carril, la red de kdm2 manda SKUs al recálculo, no filas');
  {
    const cols = [['c1', 'character varying'], ['c2', 'character varying'], ['c3', 'character varying'], ['c4', 'numeric'],
      ['c5', 'numeric'], ['c6', 'character varying'], ['c7', 'numeric'], ['c8', 'character varying'], ['c10', 'timestamp without time zone'],
      ['c32', 'date']].map(([column_name, data_type]) => ({ column_name, data_type }));
    const META = { cols, pk: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'] };
    const correr = async (code, table, opts) => {
      const consultas = [], encolados = [];
      const p = { async query(sql) {
        const s = String(sql); consultas.push(s);
        if (/SELECT last_ctid FROM ods\.ctl/.test(s)) return { rows: [{ last_ctid: '(0,0)' }] };
        if (/SELECT DISTINCT btrim/.test(s)) return { rows: [{ k: '17804' }, { k: '17805' }] };
        return { rows: [], rowCount: 0 };
      } };
      await syncCtid(p, code, table, META, { apply: true, full: false, encolarFn: (t, k) => { encolados.push(...k); return k.length; }, ...opts });
      return { consultas, encolados, reembarca: consultas.some((s) => /current_date - 3/.test(s) && !/DISTINCT/.test(s)) };
    };
    const cub = await correr('01', 'kdm2', { colaCubre: true, modoPg: true });
    A(cub.encolados.join(',') === '17804,17805', 'cubierta: los SKUs de la ventana van al recálculo de precio');
    A(!cub.reembarca, '⛔ cubierta: NO re-embarca la ventana (eran ~82k renglones cada 5 min)');
    const ctl = await correr('02', 'kdm2', { colaCubre: false, modoPg: true });
    A(ctl.reembarca && !ctl.encolados.length, 'CONTROL: sin cola en la rama, la red de siempre');
    const http = await correr('03', 'kdm2', { colaCubre: true, modoPg: false });
    A(http.reembarca && !http.encolados.length, 'sin sink pg (el coalescedor no vive en este proceso): la red de siempre');
    const kdij = await correr('04', 'kdij', { colaCubre: true, modoPg: true });
    A(kdij.reembarca && !kdij.encolados.length, 'una tabla sin columna de SKU declarada: la red de siempre');
    const noCoal = await correr('05', 'kdm2', { colaCubre: true, modoPg: true, encolarFn: () => -1 });
    A(noCoal.reembarca, 'si el recálculo responde -1 (no coalescible), vuelve a la red de siempre');

    // El handler REAL del feed `raw-normalize` (el que corre en el proceso del caliente).
    const { HANDLERS } = require(path.resolve(__dirname, '../../services/feeds-ingest/apply-handlers.js'));
    const T = '00000000-0000-0000-0000-00000000d01c';
    const n1 = await HANDLERS['raw-normalize'](null, T, [{ k: ' 17804 ' }, { k: '17804' }, { k: '' }, { k: '17805' }], { table: 'kdm2' });
    A(n1 === 2, `raw-normalize sobre kdm2: deduplica y limpia (2 SKUs de 4 llegadas, dio ${n1})`);
    const n2 = await HANDLERS['raw-normalize'](null, T, [{ k: 'X' }], { table: 'kdii' });
    A(n2 === -1, 'raw-normalize sobre kdii (su precio va AL MOMENTO, [TDA.1]): -1, no se junta');
  }

  console.log('\n[7] [OBS.15.10] Borrados en vivo: sólo lo reciente, nunca una poda');
  {
    const cols = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'].map((n) => ({ column_name: n, data_type: /c[457]/.test(n) ? 'numeric' : 'character varying' }));
    const META = { cols, pk: cols.map((c) => c.column_name) };
    const ll = (n) => Array.from({ length: n }, (_, i) => ({ c1: '08', c2: 'U', c3: 'D', c4: 8, c5: 1, c6: '0000555', c7: i + 1 }));
    const dest = (filas) => { const q = []; return { q, async query(sql, params) { q.push({ sql: String(sql), params }); return { rows: filas }; } }; };
    let enviados = [];
    const shipFn = async (rows) => { enviados.push(...rows); return { rowCount: rows.length }; };

    const d1 = dest(ll(501));
    const r1 = await borrarEnVivo({ code: '08', tabla: 'kdm2', meta: META, llaves: ll(501), dest: d1, shipFn });
    A(r1.borradas === 0 && !d1.q.length && !enviados.length, '⛔ 501 borrados en una pasada (> 500): NO se toca ninguno — es una poda');
    const d2 = dest(ll(2));
    const r2 = await borrarEnVivo({ code: '08', tabla: 'kdm2', meta: META, llaves: ll(3), dest: d2, shipFn });
    A(/current_date - \$3::int/.test(d2.q[0]?.sql || '') && d2.q[0].params[1] === '08' && d2.q[0].params[2] === 7,
      'le pregunta al ODS por SU sucursal y por fecha de negocio de los últimos 7 días');
    A(/"c32" >= current_date/.test(d2.q[0]?.sql || ''), 'en kdm2 la fecha es la del renglón (c32)');
    A(r2.borradas === 2 && enviados.length === 2 && enviados.every((x) => x.sucursal === '08'),
      'borra SÓLO las que el ODS tiene con fecha reciente (2 de 3)');
    A(/1 viejas/.test(r2.nota || ''), 'y declara cuántas dejó sin tocar');
    enviados = [];
    const r3 = await borrarEnVivo({ code: '01', tabla: 'kdij', meta: META, llaves: ll(2), dest: dest(ll(2)), shipFn });
    A(r3.borradas === 0 && !enviados.length && /sin fecha/.test(r3.nota || ''), 'una tabla sin fecha declarada (kdij, el kárdex que se poda): NUNCA');
    const r4 = await borrarEnVivo({ code: '01', tabla: 'kdm2', meta: META, llaves: ll(2), dest: null, shipFn });
    A(r4.borradas === 0 && !enviados.length && /sin destino/.test(r4.nota || ''), 'sin destino pg: no borra (y lo dice)');
  }

  console.log('\n[7b] [OPS-AUD.13] Pólizas kdc2YYMM: sin freno de edad, con tope, y la fecha de la PK como texto');
  {
    const cols = [
      { column_name: 'c1', data_type: 'character varying' }, { column_name: 'c2', data_type: 'timestamp without time zone' },
      { column_name: 'c3', data_type: 'character varying' }, { column_name: 'c4', data_type: 'character varying' },
      { column_name: 'c5', data_type: 'numeric' }];
    const META = { cols, pk: ['c1', 'c2', 'c3', 'c4', 'c5'] };
    const ll = (n) => Array.from({ length: n }, (_, i) => ({ c1: '762-001', c2: '2026-07-16T00:00:00', c3: 'D', c4: '18779', c5: i + 1 }));
    // El ODS devuelve la fecha como Date (timestamptz) Y como texto en `_t_c2`.
    const delOds = (n) => Array.from({ length: n }, (_, i) => ({
      c1: '762-001', c2: new Date('2026-07-16T06:00:00Z'), _t_c2: '2026-07-16 00:00:00-06', c3: 'D', c4: '18779', c5: i + 1 }));
    const dest = (filas) => { const q = []; return { q, async query(sql, params) { q.push({ sql: String(sql), params }); return { rows: filas }; } }; };
    let enviados = [];
    const shipFn = async (rows) => { enviados.push(...rows); return { rowCount: rows.length }; };

    const d1 = dest(delOds(2));
    const r1 = await borrarEnVivo({ code: '00', tabla: 'kdc22607', meta: META, llaves: ll(2), dest: d1, shipFn });
    A(!/current_date/.test(d1.q[0]?.sql || '') && d1.q[0]?.params.length === 2,
      'kdc2YYMM NO lleva freno de edad (una corrección de julio se propaga)');
    A(/"c2"::text AS "_t_c2"/.test(d1.q[0]?.sql || ''), 'y lee la fecha de la PK como texto');
    A(r1.borradas === 2 && enviados.every((x) => x.c2 === '2026-07-16 00:00:00-06' && !('_t_c2' in x) && x.sucursal === '00'),
      '⛔ lo que viaja al borrado es el TEXTO de la fecha, no el Date (que caería sobre la copia de las 06:00)');
    enviados = [];
    const d2 = dest(delOds(501));
    const r2 = await borrarEnVivo({ code: '00', tabla: 'kdc22607', meta: META, llaves: ll(501), dest: d2, shipFn });
    A(r2.borradas === 0 && !d2.q.length && !enviados.length, '⛔ el TOPE sigue: 501 borrados de pólizas en una pasada no se tocan (poda)');
    const r3 = await borrarEnVivo({ code: '00', tabla: 'kdc3', meta: META, llaves: ll(1), dest: dest(delOds(1)), shipFn });
    A(r3.borradas === 0 && /sin fecha/.test(r3.nota || ''), 'el prefijo es exacto: kdc3 (no es póliza) sigue sin borrar');
  }

  console.log('\n[7c] [CXC.45] Aplicaciones de pago (kdm5): sin freno de edad, con tope, y el nombre exacto');
  {
    const cols = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'].map((n) => ({ column_name: n, data_type: /c[457]/.test(n) ? 'numeric' : 'character varying' }));
    const META = { cols, pk: cols.map((c) => c.column_name) };
    const ll = (n) => Array.from({ length: n }, (_, i) => ({ c1: '06', c2: 'U', c3: 'A', c4: 7, c5: 1, c6: '0000117', c7: i + 1 }));
    const dest = (filas) => { const q = []; return { q, async query(sql, params) { q.push({ sql: String(sql), params }); return { rows: filas }; } }; };
    let enviados = [];
    const shipFn = async (rows) => { enviados.push(...rows); return { rowCount: rows.length }; };
    const d1 = dest(ll(2));
    const r1 = await borrarEnVivo({ code: '06', tabla: 'kdm5', meta: META, llaves: ll(2), dest: d1, shipFn });
    A(!/current_date/.test(d1.q[0]?.sql || '') && d1.q[0]?.params.length === 2,
      'kdm5 NO lleva freno de edad (un cobro se cancela o se re-aplica semanas después)');
    A(r1.borradas === 2 && enviados.every((x) => x.sucursal === '06'), 'y borra las que el ODS tiene, de SU sucursal');
    enviados = [];
    const d2 = dest(ll(501));
    const r2 = await borrarEnVivo({ code: '06', tabla: 'kdm5', meta: META, llaves: ll(501), dest: d2, shipFn });
    A(r2.borradas === 0 && !d2.q.length && !enviados.length, '⛔ el TOPE sigue: 501 bajas de aplicaciones en una pasada no se tocan (poda)');
    const r3 = await borrarEnVivo({ code: '06', tabla: 'kdm5x', meta: META, llaves: ll(1), dest: dest(ll(1)), shipFn });
    A(r3.borradas === 0 && /sin fecha/.test(r3.nota || ''), 'nombre EXACTO: kdm5x no hereda la regla');
    const r4 = await borrarEnVivo({ code: '06', tabla: 'kdue', meta: META, llaves: ll(1), dest: dest(ll(1)), shipFn });
    A(r4.borradas === 0 && /sin fecha/.test(r4.nota || ''), 'kdue (los documentos) sigue sin propagar bajas: se cuentan');
  }

  console.log('\n[7d] [CXC.45] Puesta al día POR LA COLA: en tandas, esperando a que cada una se vacíe');
  {
    // Una réplica de mentira: 5 filas en `md.kdm5`, y una `ods.cola` que un «carril» vacía (o no).
    // El «carril» vacía la cola SÓLO mientras el script duerme: así, encolar sin esperar deja dos
    // tandas juntas en la cola, y eso se cuenta como `encimadas`.
    let actual = null;
    const hacer = ({ drena }) => {
      const cola = []; let id = 0; const consultas = []; let encimadas = 0;
      const filas = Array.from({ length: 5 }, (_, i) => ({ llave: { c1: '06', c6: String(i + 1) } }));
      const m = { cola, consultas, get encimadas() { return encimadas; }, drenar() { if (drena) cola.length = 0; }, async query(sql, params) {
        const s = String(sql); consultas.push(s);
        if (/^SELECT jsonb_build_object/.test(s)) return { rows: filas };
        if (/^INSERT INTO "ods"\.cola/.test(s)) {
          if (cola.some((r) => r.tabla === params[0])) encimadas++;
          const ins = JSON.parse(params[1]).map((llave) => ({ id: ++id, tabla: params[0], llave }));
          cola.push(...ins);
          return { rows: ins.map((r) => ({ id: r.id })) };
        }
        if (/SELECT count\(\*\)::int AS n FROM "ods"\.cola/.test(s)) {
          return { rows: [{ n: cola.filter((r) => r.tabla === params[0] && r.id <= params[1]).length }] };
        }
        return { rows: [] };
      } };
      actual = m;
      return m;
    };
    let reloj = 0; const ahora = () => reloj; const dormir = async (ms) => { reloj += ms; actual?.drenar(); };

    const seco = hacer({ drena: true });
    const r0 = await ponerAlDia(seco, 'kdm5', ['c1', 'c6'], { apply: false });
    A(r0.filas === 5 && !seco.consultas.some((s) => /INSERT/.test(s)), 'en seco: cuenta las filas y NO encola nada');
    A(/to_jsonb\(t\) -> 'c1'/.test(seco.consultas[0]), 'la llave se arma con to_jsonb, igual que el trigger (la firma compara igual con igual)');

    const ok = hacer({ drena: true });
    const r1 = await ponerAlDia(ok, 'kdm5', ['c1', 'c6'], { apply: true, lote: 2, dormir, ahora });
    A(r1.completo && r1.encoladas === 5 && r1.tandas === 3, `con el carril drenando: 5 llaves en 3 tandas de 2 (dio ${r1.encoladas} en ${r1.tandas})`);
    A(ok.encimadas === 0, `⛔ cada tanda espera a que la anterior se vacíe: ninguna se encoló encima de otra (${ok.encimadas})`);

    reloj = 0;
    const atorada = hacer({ drena: false });
    const r2 = await ponerAlDia(atorada, 'kdm5', ['c1', 'c6'], { apply: true, lote: 2, esperaMs: 5000, sondeoMs: 1000, dormir, ahora });
    A(!r2.completo && r2.tandas === 1 && atorada.cola.length === 2,
      '⛔ si nadie drena la tabla, se detiene en la PRIMERA tanda: no deja la cola creciendo sola');
    A(/ODS_COLA_TABLES/.test(r2.error || ''), 'y dice por qué (la tabla no está en ODS_COLA_TABLES del carril)');

    let tiro = false;
    try { await ponerAlDia(hacer({ drena: true }), 'kduk', [], { apply: true }); } catch { tiro = true; }
    A(tiro, 'sin PK no se puede poner al día por llave: falla en voz alta');
  }

  console.log('\n[8] [OPS-AUD.13] La cola se pone SOLA en la tabla del mes (event trigger), sin cron');
  {
    const url = process.env.ODS_COLA_TEST_URL || process.env.DATABASE_URL_NEW || '';
    if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) {
      NM('sin Postgres local con superusuario: el event trigger no se puede ejercer.');
    } else {
      const c = new Client({ connectionString: url.replace('localhost', '127.0.0.1'), statement_timeout: 30000 });
      await c.connect();
      const sfx = String(process.pid);
      const F = `zz_mdauto_${sfx}`, Q = `zz_odsauto_${sfx}`;
      const op = { esquemaFuente: F, esquemaCola: Q };
      const tg = async (t) => (await c.query(
        `SELECT t.tgenabled::text en FROM pg_trigger t JOIN pg_class r ON r.oid = t.tgrelid JOIN pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname = $1 AND r.relname = $2 AND t.tgname = $3`, [F, t, TRIGGER])).rows[0]?.en || null;
      await c.query('BEGIN');
      try {
        await c.query(`CREATE SCHEMA ${F}`);
        for (const l of instalarSql([], op)) for (const s of l) await c.query(s);
        for (const l of autoSql(['kdc2*'], op)) for (const s of l) await c.query(s);

        await c.query(`CREATE TABLE ${F}.kdc22611 (c1 varchar, c2 timestamp, c3 varchar, c4 varchar, c5 numeric, c6 numeric,
                         PRIMARY KEY (c1, c2, c3, c4, c5))`);
        A(await tg('kdc22611') === 'A', 'CREATE TABLE kdc22611 → la cola queda puesta y en ENABLE ALWAYS, en el mismo instante');
        await c.query(`INSERT INTO ${F}.kdc22611 VALUES ('762-001','2026-11-02','D','1',1,100)`);
        const n = (await c.query(`SELECT count(*)::int n FROM ${Q}.cola WHERE tabla = 'kdc22611'`)).rows[0].n;
        A(n === 1, 'y la primera póliza del mes ya entra a la cola');

        await c.query(`CREATE TABLE ${F}.kdc3 (c1 varchar PRIMARY KEY)`);
        A(await tg('kdc3') === null, 'una tabla que no es del patrón (kdc3) no se toca');
        await c.query(`CREATE TABLE ${F}.kdc22612 (c1 varchar, c2 timestamp)`);
        A(await tg('kdc22612') === null, 'sin PK no hay cola (no se podría leer por llave) — y el CREATE no falla');
        await c.query(`ALTER TABLE ${F}.kdc22612 ADD PRIMARY KEY (c1, c2)`);
        A(await tg('kdc22612') === 'A', 'cuando gana su PK (ALTER TABLE), la cola se pone sola');

        const tablas = await expandirTablas(c, ['kdm1', 'kdc2*'], op);
        A(JSON.stringify(tablas) === JSON.stringify(['kdm1', 'kdc22611', 'kdc22612']),
          `expandirTablas resuelve kdc2* contra lo que existe (${tablas.join(',')})`);

        // ⛔ NEGATIVA: si poner la cola falla, el CREATE TABLE NO debe fallar (si no, la tabla del mes
        //    ni siquiera se suscribiría). Se rompe la función encolar() a propósito.
        await c.query(`SAVEPOINT rota`);
        await c.query(`DROP FUNCTION ${Q}.encolar() CASCADE`);
        let creo = true;
        try { await c.query(`CREATE TABLE ${F}.kdc22701 (c1 varchar PRIMARY KEY)`); } catch { creo = false; }
        A(creo && await tg('kdc22701') === null, '⛔ si poner la cola falla, el CREATE TABLE igual pasa (sin cola, y estadoCola lo verá ausente)');
        await c.query(`ROLLBACK TO SAVEPOINT rota`);

        for (const l of quitarAutoSql(op)) for (const s of l) await c.query(s);
        await c.query(`CREATE TABLE ${F}.kdc22702 (c1 varchar PRIMARY KEY)`);
        A(await tg('kdc22702') === null, 'quitarAutoSql retira el event trigger (las tablas nuevas ya no la reciben)');
      } catch (e) {
        A(false, `bloque 8 tiró: ${e.message}`);
      } finally {
        await c.query('ROLLBACK').catch(() => { /* la conexión pudo caer: nada que deshacer */ });
        await c.end();
      }
    }
  }

  console.log('\n[9] [OPS.ING.1] El espejo con la cola activa: el hash completo sólo al activarse y como red de 1 h');
  {
    const META = { cols: [{ column_name: 'c1', data_type: 'character varying' }, { column_name: 'c2', data_type: 'numeric' }], pk: ['c1'] };
    const correr = async (code, opts) => {
      const consultas = [];
      const p = { async query(sql) { consultas.push(String(sql)); return { rows: [], rowCount: 0 }; } };
      const r = await syncHash(p, code, 'kdpv_bitacora_precios', META, { apply: true, full: false, ...opts });
      return { r, relee: consultas.some((s) => /md5\(t::text\)/.test(s)) };
    };
    const t0 = 1e12;
    const primera = await correr('06', { colaActiva: true, ahora: t0 });
    A(primera.relee, '⛔ PRIMERA vuelta con cola: relee la tabla completa (la puesta al día de lo de antes del trigger)');
    const segunda = await correr('06', { colaActiva: true, ahora: t0 + 300e3 });
    A(!segunda.relee && segunda.r.cola === true, 'ya puesta al día: NO relee la tabla (eran los ~95 s de cada 5 min)');
    const casi = await correr('06', { colaActiva: true, ahora: t0 + COLA_RED_HASH_MS - 1 });
    A(!casi.relee, 'un milisegundo antes de la red, tampoco');
    const red = await correr('06', { colaActiva: true, ahora: t0 + COLA_RED_HASH_MS });
    A(red.relee, 'cumplida la red (1 h), relee: repone lo que la cola no haya entregado');
    const sin1 = await correr('07', { colaActiva: false, ahora: t0 });
    const sin2 = await correr('07', { colaActiva: false, ahora: t0 + 300e3 });
    A(sin1.relee && sin2.relee, 'CONTROL: sin cola, relee en CADA vuelta, como siempre');
    await correr('08', { colaActiva: true, ahora: t0 });
    await correr('08', { colaActiva: false, ahora: t0 + 1e3 });
    const vuelve = await correr('08', { colaActiva: true, ahora: t0 + 2e3 });
    A(vuelve.relee, '⛔ si la cola se apaga y vuelve, la puesta al día corre otra vez');
    const full = await correr('06', { colaActiva: true, full: true, ahora: t0 + COLA_RED_HASH_MS + 1e3 });
    A(full.relee, '`--full` relee aunque haya cola (una reparación no se salta nada)');
  }

  console.log('\n[9b] [OPS.ING.1] El `*` del espejo = sus tablas hash, sin las de otro carril');
  {
    const claves = ['ODS_COLA_TABLES', 'ODS_COLA_EXCLUIR', 'KP_ODS_TABLES', 'ODS_EXCLUDE_TABLES'];
    const antes = Object.fromEntries(claves.map((k) => [k, process.env[k]]));
    Object.assign(process.env, { ODS_COLA_TABLES: '*', ODS_COLA_EXCLUIR: 'kduk,kdm5', KP_ODS_TABLES: '*', ODS_EXCLUDE_TABLES: 'kdm1,kdm2,kdc2*' });
    const ruta = require.resolve('../importers/kepler/replicate-ods-live');
    const guardado = require.cache[ruta];
    delete require.cache[ruta];
    let espejo;
    try { espejo = require(ruta).__test; } finally {
      for (const k of claves) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
      require.cache[ruta] = guardado;
    }
    const nombres = ['kdm1', 'kdm2', 'kdc22612', 'kduk', 'kdm5', 'kdpv_prod_util', 'kdpv_bitacora_precios', 'kdpord', 'kdmx_26'];
    const p = { async query(sql) { return /information_schema\.tables/.test(sql) ? { rows: nombres.map((table_name) => ({ table_name })) } : { rows: [] }; } };
    const tablas = await espejo.tablasDeCola(p);
    A(tablas.includes('kdpv_prod_util') && tablas.includes('kdpv_bitacora_precios'), 'entran los catálogos que el espejo revisa por hash');
    A(!['kdm1', 'kdm2', 'kdc22612'].some((x) => tablas.includes(x)), 'no entra lo que el espejo no embarca (ODS_EXCLUDE_TABLES)');
    A(!tablas.includes('kduk') && !tablas.includes('kdm5'), '⛔ no entra lo que vacía la cola de caja (ODS_COLA_EXCLUIR)');
    A(!tablas.includes('kdpord') && !tablas.includes('kdmx_26'), 'no entran las del carril ctid: su revisión ya es barata');
  }

  console.log('\n[5] El latido por ventana (TIEMPO_REAL): una escritura cada 10 s, no dos por ciclo');
  {
    let reloj = 0;
    const ahora = () => reloj;
    const latidos = [], marcas = [];
    let modo = 'ok';
    const ciclo = async () => {
      reloj += 50; // el ciclo tarda 50 ms
      if (modo === 'tira') throw new Error('réplica caída');
      const s = [{ suc: '06', tabla: 'cola', carril: 'cola', leidas: 2, escritas: 2, espera_max_ms: 120 }];
      s.fallas = modo === 'falla' ? ['07: no conecta'] : [];
      s.marcas = [{ suc: '06', tablas: 1, filas: 2, error: null }];
      s.cola = { activas: 9, ramas: 9, faltan: [] };
      return s;
    };
    const tick = crearCicloTiempoReal({ ciclo, latir: async (f, d) => latidos.push({ f, d }), marcarRamas: async (m) => marcas.push(m), cadaMs: 10000, ahora });
    // Un ciclo cada 250 ms: 50 de trabajo + 200 de espera.
    const correr = async (n) => { for (let i = 0; i < n; i++) { await tick({ full: false }).catch(() => { /* el error se mide en su propia aserción */ }); reloj += 200; } };

    await correr(1);
    A(latidos.length === 1 && latidos[0].f === 'begin', 'el primer ciclo abre la corrida (`begin` fija el host que mira la sonda)');
    await correr(39);
    A(latidos.length === 1, '40 ciclos en 10 s: CERO escrituras más a prod (antes eran 2 por ciclo = 80)');
    await correr(1);
    const fin = latidos[1];
    A(fin?.f === 'end' && fin.d.status === 'ok' && fin.d.rows === 82 && /en 41 ciclos/.test(fin.d.note),
      'cumplidos los 10 s, UN latido con lo acumulado (82 filas de 41 ciclos)');
    A(/cola 9\/9 ramas/.test(fin?.d.note || '') && /peor réplica→ODS 120 ms/.test(fin?.d.note || ''),
      'el latido dice en cuántas ramas está la cola y la PEOR espera medida');
    A(marcas.length === 1, 'y la marca por rama sale una vez por latido');

    modo = 'falla'; await correr(1); modo = 'ok'; await correr(39);
    const conError = latidos[2];
    A(conError?.d.status === 'error' && /07: no conecta/.test(conError.d.error || ''),
      '⛔ un error a MITAD de la ventana deja el latido en error aunque el último ciclo salga limpio');
    await correr(40);
    A(latidos[3]?.d.status === 'ok', 'y la ventana siguiente vuelve a ok (no arrastra el error viejo)');

    modo = 'tira'; let tiro = false;
    try { await tick({ full: false }); } catch { tiro = true; }
    modo = 'ok';
    A(tiro, 'si el ciclo tira, el error sube al bucle (que lo registra y sigue)');
    A(latidos.filter((l) => l.f === 'begin').length === 1, '`begin` sale UNA sola vez en toda la vida del proceso');

    const mudo = crearCicloTiempoReal({ ciclo, latir: async () => { throw new Error('no debía latir'); }, marcarRamas: async () => { /* sin latido tampoco hay marca */ }, cadaMs: 10000, ahora, late: false });
    let callado = true;
    try { for (let i = 0; i < 60; i++) { await mudo({ full: false }); reloj += 200; } } catch { callado = false; }
    A(callado, 'sin destino de latido (`late=false`) no intenta latir');

    // ⛔ Lo no medido se DECLARA. La primera versión escribía «peor réplica→ODS 0 ms» con la cola
    // apagada en las 9 ramas (medido en prod a minutos de desplegar).
    const notaDe = async (cola, filasCola) => {
      const notas = [];
      const t = crearCicloTiempoReal({
        ciclo: async () => { reloj += 50; const s = [...filasCola]; s.fallas = []; s.marcas = []; s.cola = cola; return s; },
        latir: async (f, d) => { if (f === 'end') notas.push(d.note); }, marcarRamas: async () => { /* sin marcas en este caso */ }, cadaMs: 1000, ahora,
      });
      for (let i = 0; i < 6; i++) { await t({ full: false }); reloj += 200; }
      return notas[0] || '';
    };
    const apagada = await notaDe({ activas: 0, ramas: 9, faltan: ['06(kdm1:ausente,kdm2:ausente)'] }, []);
    A(/peor réplica→ODS sin medir/.test(apagada) && !/réplica→ODS 0 ms/.test(apagada), '⛔ sin cola activa la espera dice «sin medir», no «0 ms»');
    const quieta = await notaDe({ activas: 1, ramas: 9, faltan: [] }, [{ carril: 'cola', leidas: 0, escritas: 0, espera_max_ms: 0 }]);
    A(/sin movimientos en la ventana/.test(quieta) && !/réplica→ODS 0 ms/.test(quieta), '⛔ con cola pero sin entradas, dice «sin movimientos», no «0 ms»');
  }

  console.log(`\n${fail ? '✖' : '✔'} ${ok} ok · ${fail} fallas · ${noMedido} NO MEDIDO`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
