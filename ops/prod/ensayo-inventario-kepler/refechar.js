/* eslint-disable no-console */
'use strict';
/**
 * `[ICR.K8b]` Lleva un ajuste de inventario físico YA APLICADO en Kepler a la fecha del corte.
 *
 * Caso que lo pidió: INV-2026-00023 (Yurécuaro) se aplicó el 2026-12-03 09:51 con fecha de ese día, y entre
 * el cierre del 2-dic y el ajuste hubo ventas. Las CANTIDADES ya están bien (el ajuste es una diferencia
 * contra la foto del corte); lo que está mal es la FECHA, y con ella el orden del kárdex.
 *
 * Qué cambia (nada más):
 *   1. kdm1.c9/c18/c68 y kdm2.c32 de los 3 documentos (acta, entrada, salida) → fecha del corte; kdm1.c69 → hora.
 *   2. kdij.c10 de los renglones del ajuste → fecha del corte.
 *   3. kdij.c17 («existencia ANTES»): en el ajuste pasa a ser la existencia al cierre del corte; en cada
 *      movimiento del día siguiente que ocurrió ANTES del ajuste se le suma la diferencia (ahora el ajuste va
 *      primero). Lo que pasó después del ajuste ya la incluía y no se toca.
 *   4. kdil.c6/c7 y kdik.c14/c15 (fecha de la última entrada/salida) → fecha del corte, sólo si el ajuste
 *      es el ÚNICO movimiento de esa naturaleza en la fecha vieja.
 * Ninguna cantidad ni importe se toca, y el control lo comprueba.
 *
 * Dónde cae el ajuste en la cadena de cada SKU NO se adivina por la hora: se prueba cada posición y se
 * queda la ÚNICA en que todas las existencias previas medidas cuadran. Si ninguna cuadra, el SKU no se
 * toca y se reporta (fail-closed en `aplicar`).
 *
 * stdin: 1) URL de kepler_push · 2) JSON { modo: "ensayo"|"aplicar", sucursal, marca, fecha_vieja, fecha_nueva, hora }
 * Salida: una línea JSON. Códigos: 0 verde · 1 fallas (y ROLLBACK) · 2 ⛔ el ensayo dejó algo escrito.
 */
const readline = require('node:readline');
const { Client } = require('pg');

const r3 = (v) => Math.round(Number(v) * 1000) / 1000;
const igual = (a, b) => Math.abs(Number(a) - Number(b)) < 0.0005;

async function main() {
  const ent = [];
  for await (const l of readline.createInterface({ input: process.stdin })) ent.push(l);
  const url = (ent[0] || '').trim();
  const cfg = JSON.parse(ent.slice(1).join('\n'));
  const { sucursal: s, marca, fecha_vieja: fv, fecha_nueva: fn, hora } = cfg;
  if (!url || !/^\d{2}$/.test(s) || !String(marca).startsWith('INV-') || !/^\d{4}-\d\d-\d\d$/.test(fv) || !/^\d{4}-\d\d-\d\d$/.test(fn) || !/^\d\d:\d\d$/.test(hora)) {
    throw new Error('Entrada incompleta');
  }
  const c = new Client({ connectionString: url, statement_timeout: 60000 });
  await c.connect();
  const fallas = [];
  const out = { modo: cfg.modo, sucursal: s, marca, fecha_vieja: fv, fecha_nueva: fn };
  try {
    await c.query('BEGIN');
    // 1 · los documentos, bloqueados
    const docs = (await c.query(
      `SELECT c2, c3, btrim(c4::text) g, btrim(c5::text) serie, c6 folio, c9::date::text fecha
         FROM md.kdm1 WHERE c1=$1 AND c2='N' AND btrim(c24)=$2 ORDER BY c3, c4 FOR UPDATE`, [s, marca])).rows;
    out.documentos = docs.map((d) => `${d.c2}-${d.c3}-${d.g} ${d.folio} ${d.fecha}`);
    const acta = docs.find((d) => d.c3 === 'A' && d.g === '45');
    const mov = docs.filter((d) => d.g === '30');
    if (docs.length !== 3 || !acta || mov.length !== 2) throw new Error(`Se esperaban 3 documentos (acta + 2 movimientos), hay ${docs.length}`);
    if (docs.every((d) => d.fecha === fn)) { out.ya_estaba = true; await c.query('ROLLBACK'); console.log(JSON.stringify(out)); return 0; }
    if (!docs.every((d) => d.fecha === fv)) throw new Error(`Los documentos no están todos en ${fv}: ${out.documentos.join(' · ')}`);

    // 2 · renglones de kárdex del ajuste
    const kAj = (await c.query(
      `SELECT ctid::text id, btrim(c3) sku, c5 nat, c11::float q, c17::float antes FROM md.kdij
        WHERE c1=$1 AND c4='N' AND btrim(c6::text)='30' AND btrim(c19)=$2 AND c10::date=$3::date
          AND (c5, btrim(c7::text), c8) IN (SELECT c3, btrim(c5::text), c6 FROM md.kdm1 WHERE c1=$1 AND c2='N' AND btrim(c24)=$4 AND btrim(c4::text)='30')
        FOR UPDATE`, [s, acta.folio, fv, marca])).rows;
    const porSku = new Map();
    for (const k of kAj) {
      if (porSku.has(k.sku)) throw new Error(`El SKU ${k.sku} tiene más de un renglón de kárdex en el ajuste`);
      porSku.set(k.sku, { aj: k, dif: k.nat === 'A' ? k.q : -k.q });
    }
    const skus = [...porSku.keys()];
    out.renglones_kardex_ajuste = kAj.length;

    // 4 · existencia y valuación ANTES, BLOQUEADAS antes de leer el kárdex: una venta que entre a la mitad espera
    //     (el programa mueve kdil) en vez de dejar una cadena a medias. Control: no deben moverse.
    const saldo = async (bloquear) => new Map((await c.query(
      `SELECT btrim(l.c3) sku, (l.c4+l.c8-l.c9)::float e, (k.c4+k.c5-k.c6)::float kq, (k.c7+k.c8-k.c9)::float kv
         FROM md.kdil l JOIN md.kdik k ON k.c1=l.c1 AND btrim(k.c2)=btrim(l.c3)
        WHERE l.c1=$1 AND btrim(l.c3)=ANY($2)${bloquear ? ' FOR UPDATE OF l, k' : ''}`, [s, skus])).rows.map((x) => [x.sku, x]));
    const antes = await saldo(true);

    // 3 · los demás movimientos de esos SKU en la fecha vieja, con la hora de su encabezado
    const otros = (await c.query(
      `SELECT j.ctid::text id, btrim(j.c3) sku, j.c4||'-'||j.c5||'-'||btrim(j.c6::text) doc, j.c8 folio, j.c9 ren, j.c5 nat,
              j.c11::float q, j.c17::float antes, coalesce(nullif(btrim(m.c69),''), nullif(btrim(m.c62),''), '99:99') hora
         FROM md.kdij j
         LEFT JOIN md.kdm1 m ON m.c1=j.c1 AND m.c2=j.c4 AND m.c3=j.c5 AND btrim(m.c4::text)=btrim(j.c6::text)
                            AND btrim(m.c5::text)=btrim(j.c7::text) AND m.c6=j.c8
        WHERE j.c1=$1 AND j.c10::date=$2::date AND btrim(j.c3)=ANY($3)
          AND NOT (j.c4='N' AND btrim(j.c6::text)='30' AND btrim(j.c19)=$4)
        FOR UPDATE OF j`, [s, fv, skus, acta.folio])).rows;
    const otrosPorSku = new Map();
    for (const o of otros) (otrosPorSku.get(o.sku) || otrosPorSku.set(o.sku, []).get(o.sku)).push(o);

    // 5 · dónde cae el ajuste en la cadena de cada SKU (por valor, no por hora)
    const anomalias = [];
    const cambiosC17 = []; // [ctid, nuevo]
    let antesDelAjuste = 0;
    for (const sku of skus) {
      const { aj, dif } = porSku.get(sku);
      const os = (otrosPorSku.get(sku) || []).slice()
        .sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : (a.nat === b.nat ? (a.nat === 'D' ? b.antes - a.antes : a.antes - b.antes) : 0)));
      const sig = (o) => (o.nat === 'A' ? o.q : -o.q);
      const eAhora = antes.get(sku)?.e;
      if (eAhora == null) { anomalias.push({ sku, motivo: 'sin saldo kdil/kdik' }); continue; }
      // E2 = existencia al cierre del corte = ahora − diferencia − movimientos del día viejo.
      const e2 = eAhora - dif - os.reduce((t, o) => t + sig(o), 0);
      const posibles = [];
      for (let p = 0; p <= os.length; p++) {
        // cadena VIEJA: los p primeros antes del ajuste, el ajuste, el resto
        let e = e2; let ok = true;
        for (let i = 0; i < p && ok; i++) { ok = igual(os[i].antes, e); e += sig(os[i]); }
        ok = ok && igual(aj.antes, e); e += dif;
        for (let i = p; i < os.length && ok; i++) { ok = igual(os[i].antes, e); e += sig(os[i]); }
        if (ok) posibles.push(p);
      }
      if (posibles.length === 0) { anomalias.push({ sku, motivo: 'ninguna posición del ajuste cuadra la cadena', aj_antes: aj.antes, e2: r3(e2), otros: os.map((o) => [o.doc, o.folio, o.hora, o.q, o.antes]) }); continue; }
      // varias posiciones posibles sólo si dif = 0 o hay movimientos que se cancelan: tomar la primera
      // es seguro si TODAS dan la misma cadena nueva; si no, anomalía.
      const nuevas = posibles.map((p) => {
        const n = [[aj.id, e2]]; let e = e2 + dif;
        for (const o of os) { n.push([o.id, e]); e += sig(o); }
        return { p, n };
      });
      const cambios = nuevas[0].n;
      // la cadena nueva no depende de p (el ajuste va primero siempre); lo que depende de p es CUÁLES cambian
      const p = Math.min(...posibles);
      if (posibles.length > 1 && dif !== 0 && os.slice(posibles[0], posibles[posibles.length - 1]).some((o) => sig(o) !== 0)) {
        anomalias.push({ sku, motivo: 'más de una posición posible', posibles }); continue;
      }
      antesDelAjuste += p;
      for (const [id, v] of cambios) {
        const viejo = id === aj.id ? aj.antes : os.find((o) => o.id === id).antes;
        if (!igual(viejo, v)) cambiosC17.push([id, r3(v)]);
      }
    }
    out.movimientos_del_dia_viejo = otros.length;
    out.movimientos_que_pasaron_antes_del_ajuste = antesDelAjuste;
    out.c17_a_cambiar = cambiosC17.length;
    out.anomalias = anomalias.length;
    out.anomalias_ejemplos = anomalias.slice(0, 10);
    if (anomalias.length) fallas.push(`${anomalias.length} SKU con la cadena del kárdex sin cuadrar: no se cambia nada`);

    if (!fallas.length) {
      // 6 · escribir
      // ⛔ Cada fila se actualiza UNA vez: un UPDATE le da a la fila un ctid nuevo, y el segundo UPDATE
      // por el ctid viejo no la encuentra (ensayo 1: 1,208 de 1,230). c10 del ajuste y c17 van juntos.
      const c17De = new Map(cambiosC17);
      const esAjuste = new Set(kAj.map((k) => k.id));
      let n10 = 0;
      for (const id of new Set([...esAjuste, ...c17De.keys()])) {
        const u = await c.query(
          `UPDATE md.kdij SET c10 = CASE WHEN $2 THEN $3::date ELSE c10 END, c17 = COALESCE($4::float, c17) WHERE ctid=$1::tid`,
          [id, esAjuste.has(id), fn, c17De.has(id) ? c17De.get(id) : null]);
        if (u.rowCount !== 1) throw new Error(`kdij ${id}: ${u.rowCount} filas`);
        if (esAjuste.has(id)) n10++;
      }
      if (n10 !== kAj.length) throw new Error(`kdij c10: ${n10} de ${kAj.length}`);
      let nDocs = 0; let nRen = 0;
      for (const d of docs) {
        const k = [s, d.c2, d.c3, d.g, d.serie, d.folio];
        nDocs += (await c.query(`UPDATE md.kdm1 SET c9=$7::date, c18=$7::date, c68=$7::date, c69=$8
            WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4 AND btrim(c5::text)=$5 AND c6=$6`, [...k, fn, hora])).rowCount;
        nRen += (await c.query(`UPDATE md.kdm2 SET c32=$7::date
            WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4 AND btrim(c5::text)=$5 AND c6=$6`, [...k, fn])).rowCount;
      }
      if (nDocs !== 3) throw new Error(`kdm1: ${nDocs} de 3`);
      out.kdm2_renglones = nRen;
      // 7 · fechas de última entrada/salida, sólo donde el ajuste es el único movimiento de esa naturaleza
      const solo = (nat) => skus.filter((k) => {
        const { aj } = porSku.get(k);
        return aj.nat === nat && !(otrosPorSku.get(k) || []).some((o) => o.nat === nat);
      });
      const sA = solo('A'); const sD = solo('D');
      out.kdil_c6 = (await c.query(`UPDATE md.kdil SET c6=$3::date WHERE c1=$1 AND btrim(c3)=ANY($2) AND c6::date=$4::date`, [s, sA, fn, fv])).rowCount;
      out.kdil_c7 = (await c.query(`UPDATE md.kdil SET c7=$3::date WHERE c1=$1 AND btrim(c3)=ANY($2) AND c7::date=$4::date`, [s, sD, fn, fv])).rowCount;
      out.kdik_c14 = (await c.query(`UPDATE md.kdik SET c14=$3::date WHERE c1=$1 AND btrim(c2)=ANY($2) AND c14::date=$4::date`, [s, sA, fn, fv])).rowCount;
      out.kdik_c15 = (await c.query(`UPDATE md.kdik SET c15=$3::date WHERE c1=$1 AND btrim(c2)=ANY($2) AND c15::date=$4::date`, [s, sA, fn, fv])).rowCount;
      out.skus_solo_ajuste = { entrada: sA.length, salida: sD.length };

      // 8 · control: cantidades y valuación intactas; cadena nueva coherente; documentos en la fecha nueva
      const despues = await saldo();
      const movidos = skus.filter((k) => { const a = antes.get(k), b = despues.get(k); return !a || !b || !igual(a.e, b.e) || !igual(a.kq, b.kq) || Math.abs(a.kv - b.kv) > 0.005; });
      if (movidos.length) fallas.push(`${movidos.length} SKU cambiaron cantidad o valuación (no debía)`);
      const cad = (await c.query(
        `SELECT btrim(j.c3) sku, j.c5 nat, j.c11::float q, j.c17::float antes, j.c10::date::text f, (j.c4='N' AND btrim(j.c19)=$4) es_aj,
                coalesce(nullif(btrim(m.c69),''), nullif(btrim(m.c62),''), '99:99') hora
           FROM md.kdij j LEFT JOIN md.kdm1 m ON m.c1=j.c1 AND m.c2=j.c4 AND m.c3=j.c5 AND btrim(m.c4::text)=btrim(j.c6::text)
                                             AND btrim(m.c5::text)=btrim(j.c7::text) AND m.c6=j.c8
          WHERE j.c1=$1 AND btrim(j.c3)=ANY($2) AND j.c10::date BETWEEN $3::date AND $5::date`, [s, skus, fn, acta.folio, fv])).rows;
      const rotas = [];
      const g = new Map();
      for (const x of cad) (g.get(x.sku) || g.set(x.sku, []).get(x.sku)).push(x);
      for (const sku of skus) {
        // sólo el tramo que reescribimos: el ajuste y lo del día viejo, en orden (ajuste primero)
        const xs = (g.get(sku) || []).filter((x) => x.es_aj || x.f === fv)
          .sort((a, b) => (a.es_aj !== b.es_aj ? (a.es_aj ? -1 : 1) : a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : (a.nat === 'D' ? b.antes - a.antes : a.antes - b.antes)));
        let e = xs[0]?.antes;
        for (const x of xs) { if (!igual(x.antes, e)) { rotas.push(sku); break; } e += x.nat === 'A' ? x.q : -x.q; }
        if (!rotas.includes(sku) && !igual(e, despues.get(sku)?.e)) rotas.push(sku);
      }
      if (rotas.length) fallas.push(`${rotas.length} SKU con la cadena nueva sin cuadrar: ${rotas.slice(0, 5).join(',')}`);
      const quedan = (await c.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1=$1 AND c2='N' AND btrim(c24)=$2 AND c9::date=$3::date`, [s, marca, fn])).rows[0].n;
      if (quedan !== 3) fallas.push(`sólo ${quedan} de 3 documentos quedaron en ${fn}`);
      out.control = { skus: skus.length, cantidad_o_valor_movido: movidos.length, cadena_rota: rotas.length, documentos_en_fecha_nueva: quedan };
    }

    if (cfg.modo === 'aplicar' && !fallas.length) { await c.query('COMMIT'); out.confirmado = true; } else { await c.query('ROLLBACK'); out.confirmado = false; }
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    fallas.push(e.message);
  }
  // control externo: después de un ensayo, nada en la fecha nueva
  let codigo = fallas.length ? 1 : 0;
  if (cfg.modo === 'ensayo') {
    const n = (await c.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1=$1 AND c2='N' AND btrim(c24)=$2 AND c9::date=$3::date`, [s, marca, fn])).rows[0].n;
    if (n && !out.ya_estaba) { fallas.push(`⛔ después del ROLLBACK hay ${n} documento(s) en ${fn}`); codigo = 2; }
  }
  await c.end();
  out.fallas = fallas;
  console.log(JSON.stringify(out, null, 1));
  return codigo;
}

main().then((c) => process.exit(c)).catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1); });
