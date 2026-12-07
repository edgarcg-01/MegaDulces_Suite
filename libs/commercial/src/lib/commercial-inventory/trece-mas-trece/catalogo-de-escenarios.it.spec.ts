/**
 * ⭐⭐ `[ICR.13+13.O7]` **El catálogo de escenarios, corrido contra los servicios reales.**
 *
 * Aceptación de O7 (especificación §9): «Todos en verde o declarados NO MEDIDOS. Cada regla clave rota a
 * propósito pone alguna prueba en rojo.»
 *
 * Cada escenario pasa la REVISIÓN GENERAL (`revision-del-catalogo.arnes-it.ts`). Las fallas simples (F) pasan
 * además su revisión PARTICULAR (`respuestas-de-las-fallas.arnes-it.ts`): qué hizo el sistema con esa falla
 * —frena, corrige, avisa o no la cubre—, con el código con el que frenó y el camino por el que corrigió.
 *
 * Donde lo medido no es lo que la especificación pide hay una prueba «debe», en ROJO y declarada en
 * `scripts/check-pruebas-del-inventario.deuda.json` con el objetivo que la saca.
 *
 * Qué corre:
 *   sin nada              las fallas simples, los controles del instrumento y una muestra fija de las otras familias
 *   SIM13_CATALOGO=1      el catálogo completo (minutos). Se parte con SIM13_PARTE=i/n
 *   SIM13_Y=1             además, la repetición de Yurécuaro de tamaño real (decenas de minutos)
 *   SIM13_SOLO=F-06,N-    sólo esos IDs o prefijos
 *   SIM13_SALIDA=<archivo>  un renglón JSON por escenario
 *   SIM13_VOLCADO=<carpeta> un archivo por escenario con lo que pasó
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Todo corre en una base DESECHABLE.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { catalogo, seleccionar, type Entrada } from './catalogo-de-escenarios.arnes-it';
import { RESPUESTAS, type Vista } from './respuestas-de-las-fallas.arnes-it';
import { DEFECTOS_CONOCIDOS, explicar, renglonDe, revisar, type Renglon, type Revision } from './revision-del-catalogo.arnes-it';
import { correrEscenario, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.O7] NO MEDIDO: sin TP_IT_DB el catálogo de escenarios no corre.');

const pedido = { completo: process.env.SIM13_CATALOGO === '1', pesado: process.env.SIM13_Y === '1', solo: process.env.SIM13_SOLO, parte: process.env.SIM13_PARTE };
const todas = catalogo();
let elegidas = seleccionar(todas, pedido);
// Las fallas simples se comparan contra su control: si corre alguna, sus controles corren primero.
const controles = todas.filter((e) => e.id === 'F-00' || e.id === 'F-00b');
if (elegidas.some((e) => e.familia === 'F')) elegidas = [...controles, ...elegidas.filter((e) => !controles.includes(e))];
const noPedidas = todas.length - elegidas.length;
if (noPedidas) console.log(`[ICR.13+13.O7] NO MEDIDO en esta corrida: ${noPedidas} de ${todas.length} escenarios del catálogo (${pedido.completo ? '' : 'el catálogo completo se pide con SIM13_CATALOGO=1; '}la repetición de Yurécuaro de tamaño real, con SIM13_Y=1).`);
/** Los controles del instrumento necesitan a TODAS las fallas simples corridas en esta misma base. */
const todaLaF = todas.filter((e) => e.familia === 'F').every((e) => elegidas.includes(e));
if (!todaLaF) console.log('[ICR.13+13.O7] NO MEDIDO en esta corrida: los controles del instrumento (piden la familia F completa).');

const SALIDA = process.env.SIM13_SALIDA;
const VOLCADO = process.env.SIM13_VOLCADO;
function volcar(e: Entrada, esc: Escenario, r: ResultadoDelPiso, problemas: string[]): void {
  if (!VOLCADO) return;
  mkdirSync(VOLCADO, { recursive: true });
  const texto = [
    `${e.id} · ${e.titulo}`, `semilla ${e.semilla} · siembra: ${e.siembra.join(', ') || '—'}`, `turnos ${r.turnos} · llamadas ${r.llamadas} · ${r.ms} ms`, '',
    '— problemas —', ...problemas, '', '— intentos —', ...r.intentos.map((i) => `${i.turno}|${i.por}|${i.que} → ${i.status ?? ''} ${i.codigo ?? 'aceptado'} ${i.mensaje ?? ''} ${i.detalle ?? ''}`), '',
    '— idos —', ...r.idos.map((x) => JSON.stringify(x)), '', '— desvíos —', ...explicar(esc, r).map((d) => JSON.stringify(d)), '',
    '— veredictos —', ...Object.entries(r.veredictos).map(([p, v]) => `${p}: ${JSON.stringify(v)}`), '', '— acta —', JSON.stringify(r.acta, null, 1), '',
    '— tropiezos —', ...r.tropiezos, '', '— errores del sistema —', ...r.errores_del_sistema, '', '— fuera del folio —', ...r.fuera_del_folio, '', '— guion —', ...r.guion, '', '— huella —', ...r.huella,
  ].join('\n');
  writeFileSync(join(VOLCADO, `${e.id}.txt`), texto);
}

interface Corrido {
  e: Entrada;
  esc: Escenario;
  r: ResultadoDelPiso;
  rev: Revision;
  renglon: Renglon;
}

suite('[ICR.13+13.O7] el catálogo de escenarios, contra los servicios reales', () => {
  let bd: BaseDesechable;
  const corridos = new Map<string, Corrido>();
  const vistaDe = (c: Corrido): Vista => ({ esc: c.esc, r: c.r, conocidos: c.rev.conocidos });
  const corrido = (id: string): Corrido => {
    const c = corridos.get(id);
    if (!c) throw new Error(`${id} no corrió en esta base: lo que sigue no se puede medir`);
    return c;
  };

  beforeAll(async () => {
    bd = await crearBaseDesechable(URL, `cat_${(pedido.parte ?? 'u').replace('/', 'de')}`);
    if (SALIDA) writeFileSync(SALIDA, '');
  }, 120_000);

  afterAll(async () => {
    await bd?.destruir();
    // El resumen por familia: lo que se midió en ESTA corrida.
    const porFamilia = new Map<string, Renglon[]>();
    for (const { renglon } of corridos.values()) porFamilia.set(renglon.familia, [...(porFamilia.get(renglon.familia) ?? []), renglon]);
    for (const [fam, rs] of [...porFamilia].sort()) {
      const suma = (f: (r: Renglon) => number) => rs.reduce((a, r) => a + f(r), 0);
      const desvios: Record<string, number> = {};
      const conocidos: Record<string, number> = {};
      for (const r of rs) {
        for (const [c, n] of Object.entries(r.desvios)) desvios[c] = (desvios[c] ?? 0) + n;
        for (const [c, n] of Object.entries(r.conocidos)) conocidos[c] = (conocidos[c] ?? 0) + (n ?? 0);
      }
      console.log(
        `[ICR.13+13.O7] familia ${fam}: ${rs.length} escenarios, ${rs.filter((r) => r.pasa).length} pasan · ${suma((r) => r.productos)} productos, ${suma((r) => r.en_su_verdad)} en su verdad · ` +
          `desvíos ${JSON.stringify(desvios)} · defectos declarados ${JSON.stringify(conocidos)} · ${Math.round(suma((r) => r.ms) / 1000)} s`,
      );
    }
  }, 120_000);

  // ── Los escenarios ────────────────────────────────────────────────────────────────────────────────────────────
  for (const e of elegidas) {
    const tope = e.corrida === 'pesado' ? 3_600_000 : e.familia === 'N' || e.familia === 'C' || e.familia === 'Y' ? 600_000 : 120_000;
    it(`${e.id} · ${e.titulo}`, async () => {
      const esc = e.armar();
      const r = await correrEscenario(bd.knex, esc);
      const rev = revisar(e, esc, r);
      const problemas = [...rev.problemas];
      const particular = e.familia === 'F' ? RESPUESTAS[e.id] : undefined;
      if (e.familia === 'F' && !particular) problemas.push(`${e.id} no tiene revisión particular`);
      if (particular) problemas.push(...particular.hoy({ esc, r, conocidos: rev.conocidos }).map((p) => `particular: ${p}`));
      const renglon: Renglon = { ...renglonDe(e, esc, r, rev), pasa: problemas.length === 0, problemas, ...(particular ? { respuesta: particular.respuesta, por: particular.por } : {}) };
      corridos.set(e.id, { e, esc, r, rev, renglon });
      volcar(e, esc, r, problemas);
      if (SALIDA) appendFileSync(SALIDA, `${JSON.stringify(renglon)}\n`);
      expect(problemas, `${e.id} (semilla ${e.semilla})`).toEqual([]);
    }, tope);
  }

  // ── Lo que la especificación pide y hoy no pasa: en rojo, declarado ───────────────────────────────────────────
  for (const e of elegidas) {
    const debe = e.familia === 'F' ? RESPUESTAS[e.id]?.debe : undefined;
    if (!debe) continue;
    it(`${e.id} · debe: ${debe.pide} (${debe.hallazgo}: ${DEFECTOS_CONOCIDOS[debe.hallazgo].que})`, () => {
      expect(debe.revisar(vistaDe(corrido(e.id))), `${e.id} · ${debe.hallazgo} · lo arregla ${DEFECTOS_CONOCIDOS[debe.hallazgo].arregla}`).toEqual([]);
    });
  }

  // ── Los controles del instrumento (regla 12) ──────────────────────────────────────────────────────────────────
  const control = todaLaF ? describe : describe.skip;
  control('controles del instrumento', () => {
    it('cada falla simple tiene su revisión particular, y ninguna revisión está de más', () => {
      const delCatalogo = todas.filter((e) => e.familia === 'F').map((e) => e.id).sort();
      expect(Object.keys(RESPUESTAS).sort()).toEqual(delCatalogo);
      // Cada defecto declarado tiene su prueba «debe», y al revés.
      const conDebe = Object.entries(RESPUESTAS).filter(([, p]) => p.debe).map(([id, p]) => `${p.debe!.hallazgo} ← ${id}`);
      for (const [d, x] of Object.entries(DEFECTOS_CONOCIDOS)) expect(conDebe, `${d} no tiene prueba «debe»`).toContain(`${d} ← ${x.falla}`);
    });

    it('la revisión particular de cada falla da ROJO sobre el piso SIN la falla', () => {
      const pasanSinSuFalla: string[] = [];
      for (const [id, p] of Object.entries(RESPUESTAS)) {
        if (p.respuesta === 'control') continue;
        const c = corrido(id);
        const sin = corrido(c.esc.contadores === 1 ? 'F-00' : 'F-00b');
        if (p.hoy({ esc: sin.esc, r: sin.r, conocidos: sin.rev.conocidos }).length === 0) pasanSinSuFalla.push(id);
        if (p.debe && p.debe.revisar({ esc: sin.esc, r: sin.r, conocidos: sin.rev.conocidos }).length === 0) pasanSinSuFalla.push(`${id} (debe)`);
      }
      expect(pasanSinSuFalla, 'estas revisiones pasan sin que su falla esté sembrada: no revisan nada').toEqual([]);
    });

    it('la revisión general se rompe a propósito: un desvío sin causa, una causa no admitida, un intento que no llega, un perdón que no es el exacto, un tropiezo y uno que se va', () => {
      const sano = corrido('F-00');
      expect(revisar(sano.e, sano.esc, sano.r).problemas, 'el punto de partida').toEqual([]);
      // 1 · un producto termina fuera de su verdad y ninguna falla sembrada lo explica.
      const torcido = { ...sano.r, finales: { ...sano.r.finales, P00001: sano.r.verdad.P00001 + 9 } };
      expect(revisar(sano.e, sano.esc, torcido).problemas.join('\n')).toMatch(/P00001: terminó en \d+.*causa «SIN_CAUSA»/);
      // 2 · la causa existe pero el escenario no la admite.
      const tol = corrido('F-02');
      expect(revisar({ ...tol.e, admite: [] }, tol.esc, tol.r).problemas.join('\n')).toMatch(/causa «dentro_de_tolerancia», que este escenario no admite/);
      // 3 · la falla sembrada no llegó al piso.
      const freno = corrido('F-13');
      expect(revisar(freno.e, freno.esc, { ...freno.r, intentos: [] }).problemas.join('\n')).toMatch(/se sembró «captura en el anaquel de» y nadie lo intentó/);
      // 4 · el defecto declarado sólo perdona SU violación: la misma captura tardía, hecha por otra persona, es un rojo.
      const tardia = corrido('F-12');
      expect(tardia.rev.conocidos['O7-1'], 'F-12 ya no encuentra el defecto O7-1').toBe(1);
      const deOtro = { ...tardia.r, intentos: tardia.r.intentos.map((i) => ({ ...i, por: 'c9' })) };
      expect(revisar(tardia.e, tardia.esc, deOtro).problemas.join('\n')).toMatch(/regla 3 \(en la base\): captura de c1 en A001\|2 después de que cerró su anaquel/);
      // 5 · un servicio falló sin que el guion lo esperara.
      expect(revisar(sano.e, sano.esc, { ...sano.r, tropiezos: ['c1 capturar P00001 en A001-1: 500 SIN_CODIGO boom'] }).problemas.join('\n')).toMatch(/500 SIN_CODIGO boom/);
      // 6 · alguien se fue y nadie le soltó lo que traía.
      const seFue = corrido('F-15');
      expect(revisar(seFue.e, seFue.esc, { ...seFue.r, idos: seFue.r.idos.map((x) => ({ ...x, soltado_en: null })) }).problemas.join('\n')).toMatch(/se fue con anaquel A\d+ y nadie se lo soltó/);
    });

    it('aislamiento: una falla da la misma huella sola, en otra base, que corrida después de las demás', async () => {
      const aqui = corrido('F-06');
      const otra = await crearBaseDesechable(URL, 'cat_sola');
      try {
        const sola = await correrEscenario(otra.knex, aqui.e.armar());
        expect(sola.huella).toEqual(aqui.r.huella);
      } finally {
        await otra.destruir();
      }
    }, 240_000);
  });
});
