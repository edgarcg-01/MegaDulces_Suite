import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client, type PoolClient } from 'pg';

import { cajaFichaKepler, factorFichaKepler } from './ficha-kepler';
import { KeplerRequisitionSinkAdapter, plazoDeKepler, textoKepler } from './kepler-requisition-sink.adapter';

/**
 * `[KR.16]` ENSAYO contra los Kepler REALES: corre `entregar()` completo —plantilla, proveedor,
 * tope, folio, los tres UPDATE con sus tipos— y en vez de los dos INSERT + COMMIT hace ROLLBACK.
 * No escribe nada en el ERP: todo lo que toca son tablas temporales de la sesión.
 *
 * Existe porque el 2026-10-24 el canario de Yurécuaro reventó con «tipos de dato inconsistentes
 * para el parámetro $5»: `c12` es numeric y `c57` varchar en los nueve servidores, y el código
 * mandaba el mismo parámetro a las dos. Ningún doble lo habría visto — sólo Postgres de verdad.
 *
 * ⛔ Sólo corre con `KEPLER_ENSAYO=1` y el maestro de `ops/prod/kepler-push-secretos.js`. Sin eso,
 * los casos se declaran NO MEDIDO (se saltan), no verdes. En CI no hay ERP: se saltan siempre.
 *
 *   KEPLER_ENSAYO=1 npx vitest run --config vitest.config.ts \
 *     src/lib/commercial-replenishment/kepler-requisition-sink.ensayo.spec.ts
 */
const DIR = process.env.KEPLER_PUSH_SECRETOS || path.join(os.homedir(), 'kepler-push-secretos');
const MAESTRO = path.join(DIR, 'kepler-push.env');
const ACTIVO = process.env.KEPLER_ENSAYO === '1' && fs.existsSync(MAESTRO);

/** Carga el maestro, incluidas las líneas comentadas (servidores apagados en prod). */
function cargarMaestro(): string[] {
  const servidores: string[] = [];
  for (const line of fs.readFileSync(MAESTRO, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^#?\s*(KEPLER_[A-Z_]+_(\d{2}))=(\S+)\s*$/);
    if (!m) continue;
    process.env[m[1]] = m[3];
    if (m[1].startsWith('KEPLER_PUSH_URL_')) servidores.push(m[2]);
  }
  return servidores;
}

/**
 * El adaptador real, con el único paso que escribe reemplazado por ROLLBACK. Antes de deshacer,
 * revisa sobre `_h`/`_l` que lo arrastrable de la plantilla quedó con valores DEL PEDIDO
 * (`[KR.17]`): las reglas medidas sobre >30 mil renglones reales.
 */
class AdaptadorEnsayo extends KeplerRequisitionSinkAdapter {
  public fallas: string[] = [];
  public ultimoC10: string | undefined;
  public ultimosRenglones: Array<{ c9: number; c11: string; c51: string; c55: string; c56: string; c58: string }> = [];
  protected override async confirmar(c: PoolClient, conOrden = false): Promise<void> {
    const h = (await c.query(`SELECT count(*) OVER ()::int n, c9::date f, c18::date entrega, btrim(c10) c10, c14::text c14, c15::text c15,
                                     btrim(c67) c67, c69, btrim(c43) c43, btrim(c2) c2, c16::text c16, c42::text c42,
                                     btrim(c11::text) c11 FROM _h`)).rows;
    const l = (await c.query(`SELECT c7::text ren, c9::float8 cant, c24::float8 pend, btrim(c56) c56, btrim(c25) c25, c32::date f,
                                     btrim(c11) u, btrim(c55) uc, btrim(c57) c57, btrim(c58) c58, c13::float8 imp, btrim(c17::text) c17, c18::float8 c18,
                                     btrim(c51::text) c51, btrim(c28::text) c28,
                                     btrim(c52::text) c52, btrim(c53::text) c53, btrim(c54::text) c54 FROM _l ORDER BY c7`)).rows;
    this.ultimosRenglones = l.map((r) => ({ c9: r.cant, c11: r.u, c51: r.c51, c55: r.uc, c56: r.c56, c58: r.c58 }));
    const no: string[] = [];
    if (h.length !== 1) no.push(`_h tiene ${h.length} filas`);
    if (!l.length) no.push('_l vacío');
    const H = h[0] ?? {};
    const mismo = (a: unknown, b: unknown) => String(a) === String(b);
    if (!mismo(H.entrega?.toISOString?.(), H.f?.toISOString?.())) no.push(`c18 ${H.entrega} ≠ fecha ${H.f}`);
    // `[PQ.21]` c42 (saldo pendiente) = c16 en todo documento abierto: si no, Kepler no lo ofrece.
    // `[PQ.22]` Con OC escrita la requisición nace CONVERTIDA: c42 0, c43 F, c24 0.
    if (conOrden) { if (Number(H.c42) !== 0) no.push(`req convertida con c42 ${H.c42}`); }
    else if (Number(H.c42) !== Number(H.c16)) no.push(`c42 ${H.c42} ≠ c16 ${H.c16} (no aparecería al generar la OC)`);
    if (H.c2 === 'U') {
      if (Number(H.c14) !== 0 || Number(H.c15) !== 0) no.push(`c14/c15 = ${H.c14}/${H.c15}`);
    } else {
      // Compra: la fórmula de Kepler sobre los renglones que se van a escribir.
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const sub = l.reduce((t, r) => t + r.imp, 0);
      const iva = r2(l.reduce((t, r) => t + r2(r.imp * Number(r.c17) / 100), 0));
      const ieps = r2(l.reduce((t, r) => t + r2(r.imp * r.c18 / 100), 0));
      if (Math.abs(Number(H.c14) - iva) > 0.005) no.push(`c14 ${H.c14} ≠ IVA ${iva}`);
      if (Math.abs(Number(H.c15) - ieps) > 0.005) no.push(`c15 ${H.c15} ≠ IEPS ${ieps}`);
      if (Math.abs(Number(H.c16) - r2(sub + iva + ieps)) > 0.005) no.push(`c16 ${H.c16} ≠ ${r2(sub + iva + ieps)}`);
      for (const r of l) if (Number(r.c17) < 0 || r.c18 < 0) no.push(`ren ${r.ren}: tasa negativa ${r.c17}/${r.c18}`);
    }
    if (H.c2 === 'X') {
      // `[PQ.146]` El plazo y su texto son los de la ficha del proveedor en ESTE servidor, no los del molde.
      const f = (await c.query('SELECT c16::text d FROM md.kdxd WHERE btrim(c2)=$1 LIMIT 1', [H.c10])).rows[0];
      const esperado = plazoDeKepler(f?.d);
      const p = (await c.query('SELECT btrim(c17::text) c17, btrim(c30) c30 FROM _h')).rows[0];
      if (!esperado.ok) no.push(`ficha de ${H.c10}: ${esperado.motivo}`);
      else if (Number(p.c17) !== Number(esperado.valor.dias) || p.c30 !== esperado.valor.condicion)
        no.push(`plazo ${p.c17}/«${p.c30}» ≠ ficha ${esperado.valor.dias}/«${esperado.valor.condicion}»`);
      if (conOrden) {
        const po = (await c.query('SELECT btrim(c17::text) c17, btrim(c30) c30 FROM _oh')).rows[0];
        if (po.c17 !== p.c17 || po.c30 !== p.c30) no.push(`OC plazo ${po.c17}/«${po.c30}» ≠ requisición ${p.c17}/«${p.c30}»`);
      }
    }
    if (H.c67 !== 'SUITE') no.push(`c67 = ${H.c67}`);
    if (!/^\d{2}:\d{2}$/.test(String(H.c69))) no.push(`c69 = ${H.c69}`);
    if (H.c43 !== (conOrden ? 'F' : 'N')) no.push(`c43 = ${H.c43}`);
    for (const r of l) {
      if (conOrden ? r.pend !== 0 : r.pend !== r.cant) no.push(`ren ${r.ren}: c24 ${r.pend} ≠ c9 ${r.cant} (quedaría «referenciado»)`);
      // `[PQ.197]` En el traspaso `c56` es lo que se LEVANTÓ (3 cajas) y `c9` lo mismo en unidad base (3 × c58).
      if (H.c2 !== 'U' && Number(r.c56) !== r.cant) no.push(`ren ${r.ren}: c56 ${r.c56} ≠ c9 ${r.cant}`);
      if (r.c25 !== H.c10) no.push(`ren ${r.ren}: c25 ${r.c25} ≠ c10 ${H.c10}`);
      if (!mismo(r.f?.toISOString?.(), H.f?.toISOString?.())) no.push(`ren ${r.ren}: c32 ${r.f} ≠ fecha`);
      if (H.c2 === 'U') {
        // `[PQ.135]` Traspaso: `c51` (cantidad pedida) y `c28` (estado del renglón) los escribe el
        // sink; antes los heredaba del renglón molde — el `c51` de otro pedido y el `c28` de otro
        // estado. Medido en la 08: `c51 = c56` en 145 de 145 y `c28` sigue al encabezado.
        if (r.c51 !== r.c56) no.push(`ren ${r.ren}: c51 ${r.c51} ≠ c56 ${r.c56} (lo heredó del molde)`);
        if (r.c28 !== H.c11) no.push(`ren ${r.ren}: c28 ${r.c28} ≠ estado del documento ${H.c11}`);
        // `[PQ.197]` DT31: la línea va en unidad BASE (`c11`) y la presentación es la que se LEVANTÓ. Hasta
        // `[PQ.19]` se exigía la base también en la presentación, y por eso el pedido llegaba en paquetes.
        const f = Number(r.c58);
        if (!(f >= 1) || Math.abs(Number(r.c56) * f - r.cant) > 0.0001) no.push(`ren ${r.ren}: c56 ${r.c56} × c58 ${r.c58} ≠ c9 ${r.cant}`);
        if (!r.uc || (f === 1) !== (r.uc === r.u)) no.push(`ren ${r.ren}: unidad ${r.u}/${r.uc}/${r.c58}`);
        // `[PQ.197]` DT33: lo surtido, checado y embarcado nace vacío.
        if (r.c52 !== '' || r.c53 !== '' || r.c54 !== '') no.push(`ren ${r.ren}: surtido/checado/embarcado «${r.c52}»/«${r.c53}»/«${r.c54}» (lo heredó del molde)`);
      } else if (r.u !== 'CJA' || r.uc !== 'CJA' || r.c58 !== '1') no.push(`ren ${r.ren}: unidad ${r.u}/${r.uc}/${r.c58}`);
    }
    if (conOrden) {
      // `[PQ.22]` La OC: liga a la requisición y abierta (reglas medidas en 1,142 pares).
      const req = (await c.query('SELECT c6, btrim(c5::text) c5 FROM _h')).rows[0];
      const o = (await c.query(`SELECT btrim(c4::text) c4, c6, btrim(c31) c31, btrim(c63) c63, btrim(c36) c36, btrim(c37::text) c37,
                                       btrim(c38::text) c38, btrim(c39) c39, c16::text c16, c42::text c42, btrim(c43) c43 FROM _oh`)).rows;
      const ol = (await c.query(`SELECT c7::text ren, btrim(c4::text) c4, c6, btrim(c19) c19, btrim(c20::text) c20, btrim(c21::text) c21,
                                        btrim(c22) c22, btrim(c23::text) c23, c31::float8 c31, c9::float8 c9, c24::float8 c24 FROM _ol ORDER BY c7`)).rows;
      const O = o[0] ?? {};
      if (o.length !== 1) no.push(`_oh tiene ${o.length} filas`);
      if (O.c4 !== '35' || O.c31 !== 'Ord' || O.c63 !== 'XA3501-') no.push(`OC c4/c31/c63 = ${O.c4}/${O.c31}/${O.c63}`);
      if (O.c36 !== 'A' || O.c37 !== '30' || O.c38 !== req.c5 || O.c39 !== req.c6) no.push(`OC liga ${O.c36}/${O.c37}/${O.c38}/${O.c39} ≠ A/30/${req.c5}/${req.c6}`);
      if (O.c43 !== 'N' || Number(O.c42) !== Number(O.c16)) no.push(`OC no abierta: c43 ${O.c43} c42 ${O.c42} c16 ${O.c16}`);
      if (ol.length !== l.length) no.push(`OC ${ol.length} renglones ≠ ${l.length}`);
      for (const r of ol) {
        if (r.c4 !== '35' || r.c6 !== O.c6) no.push(`OC ren ${r.ren}: c4/c6 ${r.c4}/${r.c6}`);
        if (r.c19 !== 'A' || r.c20 !== '30' || r.c21 !== req.c5 || r.c22 !== req.c6 || r.c23 !== r.ren) no.push(`OC ren ${r.ren}: liga ${r.c19}/${r.c20}/${r.c21}/${r.c22}/${r.c23}`);
        if (r.c31 !== r.c9 || r.c24 !== r.c9) no.push(`OC ren ${r.ren}: c31 ${r.c31} c24 ${r.c24} ≠ c9 ${r.c9}`);
      }
    }
    this.fallas = no;
    this.ultimoC10 = H.c10;
    await c.query('ROLLBACK');
  }
}

const servidores = ACTIVO ? cargarMaestro() : [];

describe('textoKepler — el formato de c57', () => {
  it('como lo guarda Kepler: sin relleno, hasta dos decimales', () => {
    expect(textoKepler(791)).toBe('791');
    expect(textoKepler(373.76)).toBe('373.76');
    expect(textoKepler(0.1 + 0.2)).toBe('0.3');
    expect(textoKepler(1037.875)).toBe('1037.88');
  });
});

describe.skipIf(!ACTIVO)('ensayo contra los Kepler reales (ROLLBACK, no escribe)', () => {
  // El ensayo no escribe, así que el tope diario no aplica: si no, un servidor que ya usó su
  // documento del día (Yurécuaro el 2026-10-24) quedaría sin ensayar.
  for (const s of servidores) process.env[`KEPLER_PUSH_MAX_DIA_${s}`] = '999';
  const adapter = ACTIVO ? new AdaptadorEnsayo() : null;
  afterAll(async () => { await adapter?.onModuleDestroy(); });

  const contar = async (k: Client, s: string, g: string, n: string, gr: string) =>
    (await k.query(`SELECT count(*)::int n FROM md.kdm1 WHERE c1=$1 AND c2=$2 AND c3=$3 AND btrim(c4::text)=$4`, [s, g, n, gr])).rows[0].n as number;

  for (const s of servidores) {
    it(`compra en ${s}: SQL completo, columnas del pedido y ROLLBACK`, async (ctx) => {
      if (!process.env[`KEPLER_REQ_TEMPLATE_FOLIO_${s}`] && s !== '00') ctx.skip(); // sin plantilla: NO MEDIDO
      const k = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${s}`], statement_timeout: 20000 });
      await k.connect();
      // Proveedor y producto REALES de ese servidor: su última orden de compra.
      const muestra = (await k.query(
        `SELECT btrim(m.c10) prov, btrim(d.c8) sku, btrim(d.c10) nombre
           FROM md.kdm1 m JOIN md.kdm2 d ON d.c1=m.c1 AND d.c2=m.c2 AND d.c3=m.c3 AND d.c4=m.c4 AND d.c5=m.c5 AND d.c6=m.c6
           JOIN md.kdii k ON btrim(k.c1) = btrim(d.c8)
          WHERE m.c1=$1 AND m.c2='X' AND m.c3='A' AND btrim(m.c4::text) IN ('30','35') AND btrim(m.c11) NOT LIKE 'RQ-%'
            -- [PQ.112.8] un producto cuya ficha tiene CJA: sin ella el sink rechaza, y eso no es lo que mide este caso.
            AND 'CJA' IN (upper(btrim(k.c11)), upper(btrim(k.c80)), upper(btrim(k.c83)))
          ORDER BY m.c9 DESC LIMIT 1`, [s])).rows[0];
      expect(muestra, `el servidor ${s} no tiene ninguna compra de la que tomar proveedor`).toBeTruthy();
      const antes = await contar(k, s, 'X', 'A', '30');

      const r = await adapter!.entregar({
        requisition_id: '00000000-0000-0000-0000-000000000000', folio_suite: 'RQ-ENSAYO-KR17', tipo: 'compra',
        sucursal: s, proveedor_code: muestra.prov, fecha: new Date().toISOString().slice(0, 10),
        lineas: [{ sku: muestra.sku, nombre: muestra.nombre, cajas: 3, costo_caja: 373.76, importe: 1121.28 }], total: 1121.28,
      });
      expect(r.motivo ?? '', `servidor ${s}`).toBe('');
      expect(r.estado).toBe('entregada');
      expect(adapter!.fallas, `servidor ${s}: columnas arrastradas de la plantilla`).toEqual([]);
      expect(await contar(k, s, 'X', 'A', '30')).toBe(antes);   // no escribió
      await k.end();
    }, 60000);

    it(`[PQ.22] compra + OC en ${s}: requisición convertida, OC ligada y ROLLBACK`, async (ctx) => {
      if (!process.env[`KEPLER_REQ_TEMPLATE_FOLIO_${s}`] && s !== '00') ctx.skip();
      const k = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${s}`], statement_timeout: 20000 });
      await k.connect();
      const muestra = (await k.query(
        `SELECT btrim(m.c10) prov, btrim(d.c8) sku, btrim(d.c10) nombre
           FROM md.kdm1 m JOIN md.kdm2 d ON d.c1=m.c1 AND d.c2=m.c2 AND d.c3=m.c3 AND d.c4=m.c4 AND d.c5=m.c5 AND d.c6=m.c6
           JOIN md.kdii k ON btrim(k.c1) = btrim(d.c8)
          WHERE m.c1=$1 AND m.c2='X' AND m.c3='A' AND btrim(m.c4::text) IN ('30','35') AND btrim(m.c11) NOT LIKE 'RQ-%'
            -- [PQ.112.8] un producto cuya ficha tiene CJA: sin ella el sink rechaza, y eso no es lo que mide este caso.
            AND 'CJA' IN (upper(btrim(k.c11)), upper(btrim(k.c80)), upper(btrim(k.c83)))
          ORDER BY m.c9 DESC LIMIT 1`, [s])).rows[0];
      const antes = await contar(k, s, 'X', 'A', '35');
      const r = await adapter!.entregar({
        requisition_id: '00000000-0000-0000-0000-000000000000', folio_suite: 'RQ-ENSAYO-PQ22', tipo: 'compra', generar_orden: true,
        sucursal: s, proveedor_code: muestra.prov, fecha: new Date().toISOString().slice(0, 10),
        lineas: [{ sku: muestra.sku, nombre: muestra.nombre, cajas: 3, costo_caja: 373.76, importe: 1121.28 }], total: 1121.28,
      });
      expect(r.motivo ?? '', `servidor ${s}`).toBe('');
      expect(r.orden?.folio, `servidor ${s}: sin folio de OC`).toMatch(/^[0-9]{7}$/);
      expect(adapter!.fallas, `servidor ${s}: OC o requisición convertida`).toEqual([]);
      expect(await contar(k, s, 'X', 'A', '35')).toBe(antes);   // no escribió
      await k.end();
    }, 60000);

    // `[PQ.24]` El catálogo de la Suite trae a CUERITOS FRYEN activo con `168`; Kepler sólo
    // conoce `CC031`. El nombre exacto en kdxd resuelve la clave; un nombre desconocido rechaza.
    it(`[PQ.24] proveedor con clave vieja en ${s}: se escribe con la clave de Kepler`, async (ctx) => {
      if (!process.env[`KEPLER_REQ_TEMPLATE_FOLIO_${s}`] && s !== '00') ctx.skip();
      const k = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${s}`], statement_timeout: 20000 });
      await k.connect();
      // [PQ.112.8] con CJA en la ficha: sin ella el sink rechaza por la unidad, no por el proveedor que mide este caso.
      const sku = (await k.query(`SELECT btrim(c1) sku, btrim(c2) nombre FROM md.kdii
        WHERE c18 IS NOT NULL AND 'CJA' IN (upper(btrim(c11)), upper(btrim(c80)), upper(btrim(c83))) LIMIT 1`)).rows[0];
      await k.end();
      const base = {
        requisition_id: '00000000-0000-0000-0000-000000000000', folio_suite: 'RQ-ENSAYO-PQ24', tipo: 'compra' as const,
        sucursal: s, fecha: new Date().toISOString().slice(0, 10),
        lineas: [{ sku: sku.sku, nombre: sku.nombre, cajas: 1, costo_caja: 100, importe: 100 }], total: 100,
      };
      adapter!.ultimoC10 = undefined;
      const r = await adapter!.entregar({ ...base, proveedor_code: '168', proveedor_nombre: 'CUERITOS FRYEN' });
      expect(r.motivo ?? '', `servidor ${s}`).toBe('');
      expect(adapter!.ultimoC10).toBe('CC031');
      // Control negativo: ni la clave ni el nombre existen → rechazada, sin escribir.
      const no = await adapter!.entregar({ ...base, proveedor_code: 'ZZ999', proveedor_nombre: 'PROVEEDOR QUE NO EXISTE PQ24' });
      expect(no.estado).toBe('rechazada');
      expect(no.motivo).toContain('ZZ999');
    }, 60000);

    it(`traspaso desde ${s}: SQL completo, columnas del pedido y ROLLBACK`, async (ctx) => {
      if (!process.env[`KEPLER_PED_TEMPLATE_FOLIO_${s}`]) ctx.skip(); // sin plantilla de traspaso: NO MEDIDO
      const k = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${s}`], statement_timeout: 20000 });
      await k.connect();
      const muestra = (await k.query(
        `SELECT btrim(d.c8) sku, btrim(d.c10) nombre, i.c11, i.c77, i.c78, i.c79, i.c80, i.c81, i.c83, i.c84
           FROM md.kdm2 d JOIN md.kdii i ON btrim(i.c1)=btrim(d.c8)
          WHERE d.c1=$1 AND d.c2='U' AND d.c3='D' AND btrim(d.c4::text)='40' ORDER BY d.c32 DESC LIMIT 1`, [s])).rows[0];
      // ⛔ `[PQ.19]` Todo renglón de traspaso se escribe en la unidad BASE, así que la entrada
      // necesita `piezas_por_caja`: sin él `piezasEnterasDe` da `null` y el adapter rechaza el
      // documento entero. El ensayo lo mandaba sin él desde PQ.19 y por eso no podía pasar — como
      // además se salta sin plantilla, nadie lo vio fallar.
      // `[PQ.197]` La caja sale de la FICHA, que es contra lo que el sink la revisa. Se tomaba del `c58` del
      // último renglón, que dice la presentación de ese pedido: si fue en piezas (1), el ensayo rebotaba solo.
      const porCaja = factorFichaKepler(muestra).factor ?? 1;
      const base = {
        requisition_id: '00000000-0000-0000-0000-000000000000', folio_suite: 'RQ-ENSAYO-KR17', tipo: 'traspaso' as const,
        sucursal: s, destino_sucursal: s === '01' ? '00' : '01', fecha: new Date().toISOString().slice(0, 10),
        lineas: [{ sku: muestra.sku, nombre: muestra.nombre, cajas: 4, piezas_por_caja: porCaja, costo_caja: 100, importe: 400 }],
        total: 400,
      };
      const antes = await contar(k, s, 'U', 'D', '40');
      const r = await adapter!.entregar(base);
      expect(r.motivo ?? '', `servidor ${s}`).toBe('');
      expect(r.estado).toBe('entregada');
      expect(adapter!.fallas, `servidor ${s}: columnas arrastradas de la plantilla`).toEqual([]);
      // Sin unidad guardada (requisición anterior a `[PQ.197]`) sale como antes: en la base, factor 1.
      for (const q of adapter!.ultimosRenglones) expect([q.c55, q.c58, Number(q.c56)], `servidor ${s}`).toEqual([q.c11, '1', q.c9]);
      expect(await contar(k, s, 'U', 'D', '40')).toBe(antes);   // no escribió

      // `[PQ.135]`/`[DT5]` El estado pedido explícitamente da el MISMO documento que el default:
      // D1 se cerró en `AUTORIZADO` (2026-11-22), así que las dos puertas llegan al mismo lugar y
      // los renglones lo siguen (lo revisa `confirmar`: `c28` = `c11` del encabezado).
      const explicito = await adapter!.entregar({ ...base, folio_suite: 'RQ-ENSAYO-PQ135', estado_inicial: 'AUTORIZADO' });
      expect(explicito.motivo ?? '', `servidor ${s} (AUTORIZADO explícito)`).toBe('');
      expect(adapter!.fallas, `servidor ${s}: el documento con estado explícito`).toEqual([]);

      // NEGATIVA: un estado que el tipo no declara se rechaza, y no escribe nada. `CREADO` entra
      // acá a propósito: era la decisión original del PM y la medición la revirtió.
      for (const estado of ['CREADO', 'EMBARCADO']) {
        const malo = await adapter!.entregar({ ...base, estado_inicial: estado });
        expect(malo.estado, `servidor ${s}: ${estado}`).toBe('rechazada');
        expect(malo.motivo).toContain(estado);
      }
      expect(await contar(k, s, 'U', 'D', '40')).toBe(antes);
      await k.end();
    }, 60000);

    it(`[PQ.197] traspaso levantado en cajas desde ${s}: sale en la caja de SU ficha y ROLLBACK`, async (ctx) => {
      if (!process.env[`KEPLER_PED_TEMPLATE_FOLIO_${s}`]) ctx.skip(); // sin plantilla de traspaso: NO MEDIDO
      const k = new Client({ connectionString: process.env[`KEPLER_PUSH_URL_${s}`], statement_timeout: 20000 });
      await k.connect();
      // Un producto con caja en la ficha de ESTE servidor, tomado de lo último que se capturó ahí.
      const filas = (await k.query(
        `SELECT btrim(i.c1) sku, btrim(i.c2) nombre, i.c11, i.c77, i.c78, i.c79, i.c80, i.c81, i.c83, i.c84
           FROM (SELECT d.c8, max(d.c32) f FROM md.kdm2 d
                  WHERE d.c1=$1 AND d.c2='U' AND d.c3='D' AND btrim(d.c4::text)='40' GROUP BY d.c8 ORDER BY max(d.c32) DESC LIMIT 200) u
           JOIN md.kdii i ON btrim(i.c1)=btrim(u.c8)`, [s])).rows;
      const p = filas.map((f) => ({ f, caja: cajaFichaKepler(f) }))
        .find((x) => x.caja && x.caja.factor > 1 && Number.isInteger(x.caja.factor) && x.caja.unidad !== 'sin rótulo');
      expect(p, `el servidor ${s} no tiene un producto con caja entre los últimos 200 de traspaso`).toBeTruthy();
      const caja = p!.caja!;
      const base = {
        requisition_id: '00000000-0000-0000-0000-000000000000', folio_suite: 'RQ-ENSAYO-PQ197', tipo: 'traspaso' as const,
        sucursal: s, destino_sucursal: s === '01' ? '00' : '01', fecha: new Date().toISOString().slice(0, 10), total: 300,
      };
      const linea = { sku: p!.f.sku, nombre: p!.f.nombre, cajas: 3, piezas_por_caja: caja.factor, costo_caja: 100, importe: 300 };
      const antes = await contar(k, s, 'U', 'D', '40');

      const r = await adapter!.entregar({ ...base, lineas: [{ ...linea, pedido: { cantidad: 3, unidad: caja.unidad, factor: caja.factor } }] });
      expect(r.motivo ?? '', `servidor ${s}`).toBe('');
      expect(r.estado).toBe('entregada');
      expect(adapter!.fallas, `servidor ${s}: columnas del renglón levantado en cajas`).toEqual([]);
      // Lo que lee quien surte: 3 cajas de N, no 3 × N sueltas.
      expect(adapter!.ultimosRenglones).toEqual([{
        c9: 3 * caja.factor, c11: String(p!.f.c11).trim(), c51: '3', c55: caja.unidad, c56: '3', c58: String(caja.factor),
      }]);

      // NEGATIVAS: una fracción de caja, y una caja que no es la de la ficha de este servidor. (Con otro rótulo y
      // el MISMO factor sí sale: la Suite le dice `CJA` a lo que la ficha puede llamar `BTO`.)
      for (const pedido of [
        { cantidad: 2.5, unidad: caja.unidad, factor: caja.factor },
        { cantidad: 3, unidad: 'ZZZ', factor: caja.factor + 1 },
      ]) {
        const malo = await adapter!.entregar({ ...base,
          lineas: [{ ...linea, cajas: pedido.cantidad, piezas_por_caja: pedido.factor, pedido }] });
        expect(malo.estado, `servidor ${s}: ${pedido.cantidad} ${pedido.unidad}`).toBe('rechazada');
        expect(malo.lineas?.[0]?.sku).toBe(linea.sku);
      }
      expect(await contar(k, s, 'U', 'D', '40')).toBe(antes);   // no escribió
      await k.end();
    }, 60000);
  }
});
