/**
 * ⭐⭐ `[ICR.13+13.O4]` **El simulador de piso: el 13+13 de punta a punta, sin gente, con los servicios reales.**
 *
 * Aceptación de O4 (especificación §9): «Un escenario de resultado conocido da ese resultado. La misma semilla da
 * lo mismo dos veces.» El resultado esperado de cada escenario se calcula A MANO o por un camino propio desde la
 * verdad física del almacén, nunca con el modelo (S8).
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Cada corrida vive en una base DESECHABLE
 * (copia de la de prueba) que se borra al terminar: en la base de prueba no queda nada.
 * ⚠️ No se ejercen los guards ni RLS (superusuario), ni dos acciones a la vez, ni el teléfono sin red.
 *
 * Para leer lo que pasó en una corrida: `SIM13_VOLCADO=<carpeta>` deja un archivo por escenario (guion y huella).
 * K5 (tamaño La Piedad) tarda minutos: sólo corre con `SIM13_K5=1`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { posicionAtras } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import type { Knex } from 'knex';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { VACIO } from './modelo';
import { generarAlmacen, type Almacen } from './piso';
import { contraLaVerdad, correrEscenario, leerElPiso, porQueNoEstaSano, type Escenario, type ResultadoDelPiso, type TareaLeida } from './simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('el simulador de piso no corre', '[ICR.13+13.O4]').medir ? describe : describe.skip;

const conK5 = process.env.SIM13_K5 === '1';
/**
 * K5 tarda cinco minutos y se corre a pedido. Si no se pidió NO se registra: para la compuerta del inventario una prueba
 * saltada es deuda que alguien tiene que sacar, y esto no es deuda, es una medición que se pide.
 */
const describeK5: typeof describe = conK5
  ? describe
  : (((nombre: string) => console.log(`[ICR.13+13.O4] NO MEDIDO: «${nombre}» no se pidió.`)) as unknown as typeof describe);

// ── Caminos propios (S8): nada de esto sale del simulador ni del modelo ──────────────────────────────────────────
/** La verdad física por producto, sumada del almacén. */
const verdadDe = (a: Almacen): Record<string, number> => {
  const v: Record<string, number> = {};
  for (const an of a.anaqueles) for (const n of an.niveles) for (const [s, q] of Object.entries(n.productos)) v[s] = (v[s] ?? 0) + q;
  return v;
};
/** La verdad por renglón: `anaquel|nivel|sku` → piezas. */
const renglonesDe = (a: Almacen): Map<string, number> => {
  const m = new Map<string, number>();
  for (const an of a.anaqueles) for (const n of an.niveles) for (const [s, q] of Object.entries(n.productos)) m.set(`${an.id}|${n.nivel}|${s}`, q);
  return m;
};
/** Piezas que hay en un nivel (lo que encuentra quien recuenta un «nivel vacío»). */
const piezasDelNivel = (a: Almacen, anaquel: string, nivel: string): number =>
  Object.values(a.anaqueles.find((x) => x.id === anaquel)?.niveles.find((n) => n.nivel === nivel)?.productos ?? {}).reduce((x, y) => x + y, 0);
/** El límite inferior de Wilson al 95 %, reescrito aquí a propósito. */
const Z95 = 1.959963984540054;
const wilsonInferior = (aciertos: number, n: number): number => {
  const p = aciertos / n;
  const z2 = Z95 * Z95;
  return Math.max(0, ((p + z2 / (2 * n)) - Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n));
};
/** D-F2: ±2 % o 1 pieza. */
const fueraDeTolerancia = (a: number, b: number) => Math.abs(a - b) > Math.max(Math.max(Math.abs(a), Math.abs(b)) * 0.02, 1);

// ── Lectura del resultado ────────────────────────────────────────────────────────────────────────────────────────
const tareasDe = (r: ResultadoDelPiso, llave: string) => r.tareas.filter((t) => t.llave === llave);
const deTipo = (r: ResultadoDelPiso, tipo: string) => r.tareas.filter((t) => t.tipo === tipo);
/** `muestra|A001|1|P00001` → `A001|1|P00001`. */
const renglonDe = (t: TareaLeida) => t.llave.split('|').slice(1).join('|');
/** Lo que anotó cada contador, de la base: `persona → [anaquel|nivel|sku, cantidad]` (los vacíos, con `∅` y 0). */
const anotadoPor = (r: ResultadoDelPiso): Map<string, Map<string, number>> => {
  const m = new Map<string, Map<string, number>>();
  const de = (p: string) => m.get(p) ?? m.set(p, new Map()).get(p)!;
  for (const c of r.capturas) {
    const [p, anaquel, nivel, sku, q, slot] = c.split('|');
    if (slot !== 'count_1') continue;
    const k = `${anaquel}|${nivel}|${sku}`;
    de(p).set(k, (de(p).get(k) ?? 0) + Number(q));
  }
  for (const v of r.vacios) {
    const [anaquel, nivel, p] = v.split('|');
    de(p).set(`${anaquel}|${nivel}|${VACIO}`, 0);
  }
  return m;
};
/**
 * Por qué un producto no terminó en su verdad, por un camino propio: la verdad física LUGAR POR LUGAR contra lo que
 * quedó anotado en la base. `lugar_sin_anotar`: el producto está en un lugar donde nadie lo anotó (se lo brincaron).
 * `anotado_mal`: está anotado en todos sus lugares y alguna cantidad no es la que hay. `otra`: ninguna de las dos.
 */
type Causa = 'lugar_sin_anotar' | 'anotado_mal' | 'otra';
const causaDe = (a: Almacen, r: ResultadoDelPiso, sku: string): { causa: Causa; lugares: number; sin_anotar: number; perdidos: string[] } => {
  const anotado = new Map<string, number>();
  for (const c of r.capturas) {
    const [, anaquel, nivel, s, q, slot] = c.split('|');
    if (slot !== 'count_1' || s !== sku) continue;
    anotado.set(`${anaquel}|${nivel}`, (anotado.get(`${anaquel}|${nivel}`) ?? 0) + Number(q));
  }
  const lugares = [...renglonesDe(a)].filter(([k]) => k.endsWith(`|${sku}`)).map(([k, q]) => ({ lugar: k.slice(0, posicionAtras(k, '|')), q }));
  const sin = lugares.filter((l) => !anotado.has(l.lugar)).length;
  const causa: Causa = sin > 0 ? 'lugar_sin_anotar' : lugares.some((l) => anotado.get(l.lugar) !== l.q) ? 'anotado_mal' : 'otra';
  return { causa, lugares: lugares.length, sin_anotar: sin, perdidos: lugares.filter((l) => !anotado.has(l.lugar)).map((l) => l.lugar) };
};
/** Para leer un fallo: lo que pasó, en orden. */
const contar = (r: ResultadoDelPiso) => `\n${r.guion.slice(-60).join('\n')}\n— no sano —\n${porQueNoEstaSano(r).join('\n')}`;
const volcar = (nombre: string, r: ResultadoDelPiso, almacen?: Almacen) => {
  const carpeta = process.env.SIM13_VOLCADO;
  if (!carpeta) return;
  mkdirSync(carpeta, { recursive: true });
  const tiempos = Object.entries(r.tiempos).map(([k, t]) => `${k}: ${t.n} × ${(t.total_ms / t.n).toFixed(1)} ms (máx ${t.max_ms})`);
  writeFileSync(
    join(carpeta, `${nombre}.txt`),
    [`${r.turnos} turnos · ${r.llamadas} llamadas · ${r.ms} ms`, JSON.stringify(r.alto), '— guion —', ...r.guion, '— no sano —', ...porQueNoEstaSano(r), '— contra la verdad —', JSON.stringify(contraLaVerdad(r)), '— tiempos —', ...tiempos, '— huella —', ...r.huella, '— verdad física —', ...(almacen ? [...renglonesDe(almacen)].map(([k, q]) => `${k}|${q}`) : ['(no se pidió)'])].join('\n'),
  );
};
const resumen = (nombre: string, r: ResultadoDelPiso) => console.log(`[ICR.13+13.O4] ${nombre}: ${r.turnos} turnos, ${r.llamadas} llamadas, ${r.ms} ms`);

// ── K2 · Respuesta conocida, a mano ───────────────────────────────────────────────────────────────────────────────
// Cada producto es un caso de §2. La verdad física está abajo; lo que se teclea mal, en `fijo`.
const A = 'P00001'; // bien contado: 10, Kepler 10
const B = 'P00002'; // contado de MÁS: hay 10, se teclean 14, Kepler 10        → recuento dirigido: vale Kepler (10)
const C = 'P00003'; // Kepler mal: hay 12, se teclean 12, Kepler 20           → recuento dirigido: vale lo contado (12)
const D = 'P00004'; // los tres distintos: hay 10, se teclean 18, Kepler 14   → tercer conteo del supervisor (10)
const E = 'P00005'; // bien contado: 8, Kepler 8
const G = 'P00006'; // está y el contador se lo brincó: hay 5, Kepler 5       → búsqueda: aparece (5)
const F = 'F00001'; // Kepler lo tiene (7) y no está en el piso               → búsqueda: no aparece (0)
const ALMACEN_K2: Almacen = {
  anaqueles: [
    { id: 'A001', niveles: [{ nivel: '1', productos: { [A]: 10, [B]: 10, [D]: 10 } }, { nivel: '2', productos: {} }] },
    { id: 'A002', niveles: [{ nivel: '1', productos: { [C]: 12 } }, { nivel: '2', productos: { [G]: 5 } }, { nivel: '3', productos: { [E]: 8 } }] },
  ],
  kepler: { [A]: 10, [B]: 10, [C]: 20, [D]: 14, [E]: 8, [G]: 5, [F]: 7 },
};
const K2: Escenario = {
  id: 'K2',
  semilla: 'k2-respuesta-conocida',
  almacen: ALMACEN_K2,
  contadores: 1,
  recontadores: 1,
  conducta: { fijo: { [`A001|1|${B}`]: 14, [`A001|1|${D}`]: 18, [`A002|2|${G}`]: null } },
};
const VERDAD_K2 = { [A]: 10, [B]: 10, [C]: 12, [D]: 10, [E]: 8, [G]: 5, [F]: 0 };

// ── K1 · Piso perfecto ───────────────────────────────────────────────────────────────────────────────────────────
// Kepler tiene lo que hay y nadie se equivoca. Seis contadores: 6 × 13 = 78 renglones de muestra, lo mínimo para
// que un conteo sin un solo error llegue al 95 % (hallazgo M2 del modelo: con 3 contadores no firma).
const ALMACEN_K1 = generarAlmacen('almacen-k1', { anaqueles: 12, niveles: 3, productos: 220, vacios: 0.08, enDos: 0.2, keplerDifiere: 0, fantasmas: 0, minimo: 5 });
const K1: Escenario = { id: 'K1', semilla: 'k1-piso-perfecto', almacen: ALMACEN_K1, contadores: 6, recontadores: 3 };

// ── K3 · El que se equivoca siempre ──────────────────────────────────────────────────────────────────────────────
// Dos contadores con más de 26 renglones. c1 anota mal TODO (de 2 a 9 piezas de diferencia sobre 10 o más: nunca
// cabe en la tolerancia ni llega a cero); c2, todo bien. Cada producto está en un solo lugar y Kepler tiene la verdad.
const ALMACEN_K3 = generarAlmacen('almacen-k3', { anaqueles: 4, niveles: 3, productos: 70, vacios: 0, enDos: 0, keplerDifiere: 0, fantasmas: 0, minimo: 10 });
const K3: Escenario = { id: 'K3', semilla: 'k3-el-que-se-equivoca', almacen: ALMACEN_K3, contadores: 2, recontadores: 2, conducta: { errorPorContador: { c1: 1 } } };

// ── K4 · Alto temprano ───────────────────────────────────────────────────────────────────────────────────────────
// Cinco contadores; cuatro se equivocan siempre. El quinto va despacio (actúa cada 3 turnos): cuando los otros se
// quedan sin anaquel libre, él todavía cuenta. Es el mejor caso para que la pausa encuentre algo que pausar.
const ALMACEN_K4 = generarAlmacen('almacen-k4', { anaqueles: 9, niveles: 3, productos: 150, vacios: 0, enDos: 0, keplerDifiere: 0, fantasmas: 0, minimo: 10 });
const K4: Escenario = {
  id: 'K4',
  semilla: 'k4-alto-temprano',
  almacen: ALMACEN_K4,
  contadores: 5,
  recontadores: 3,
  conducta: { errorPorContador: { c1: 1, c2: 1, c3: 1, c4: 1 } },
  lentos: { c5: 3 },
};

// ── K5 · La Piedad ───────────────────────────────────────────────────────────────────────────────────────────────
const ALMACEN_K5 = generarAlmacen('almacen-k5', { anaqueles: 60, niveles: 5, productos: 2500, vacios: 0.05, enDos: 0.2, keplerDifiere: 0.1, fantasmas: 0.03, minimo: 1 });
const K5: Escenario = { id: 'K5', semilla: 'k5-la-piedad', almacen: ALMACEN_K5, contadores: 12, recontadores: 4, supervisores: 2, conducta: { errorBase: 0.03, omision: 0.01 } };

class Revertir extends Error {}

suite('[ICR.13+13.O4] El simulador de piso (servicios reales, base desechable, una transacción por acción)', () => {
  let base: BaseDesechable;

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'o4');
    console.log(`[ICR.13+13.O4] base desechable ${base.nombre}: copia en ${base.ms_copia} ms`);
  }, 180_000);

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  describe('K2 · respuesta conocida, a mano', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K2);
      resumen('K2', r);
      volcar('K2', r);
    }, 180_000);

    it('CONTROL: la verdad física del escenario es la que se escribió a mano', () => {
      expect(r.verdad).toEqual({ [A]: 10, [B]: 10, [C]: 12, [D]: 10, [E]: 8, [G]: 5 });
      expect(r.kepler[F]).toBe(7);
    });

    it('⭐ el piso termina sano: nada tropezó, nada quedó a medias y las 8 reglas están intactas en la base', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
    });

    it('⭐⭐ cada producto termina en su verdad', () => {
      expect(r.finales, contar(r)).toEqual(VERDAD_K2);
      expect(contraLaVerdad(r)).toEqual([]);
    });

    it('contado de MÁS (B): lo decide el recuento dirigido de otra persona', () => {
      expect(tareasDe(r, `dirigido|${B}`)).toMatchObject([{ estado: 'hecha', por: 'r1', cantidad: 10 }]);
      expect(tareasDe(r, `tercer_conteo|${B}`)).toEqual([]);
    });

    it('los tres testigos distintos (D): tercer conteo, y lo hace el supervisor', () => {
      expect(tareasDe(r, `dirigido|${D}`)).toMatchObject([{ estado: 'hecha', por: 'r1', cantidad: 10 }]);
      expect(tareasDe(r, `tercer_conteo|${D}`)).toMatchObject([{ estado: 'hecha', por: 'sup1', cantidad: 10 }]);
    });

    it('Kepler mal y el conteo bien (C): el recuento confirma lo contado', () => {
      expect(tareasDe(r, `dirigido|${C}`)).toMatchObject([{ estado: 'hecha', por: 'r1', cantidad: 12 }]);
      expect(tareasDe(r, `tercer_conteo|${C}`)).toEqual([]);
    });

    it('⛔ regla 2: lo que no está (F) termina en cero CON su búsqueda hecha; lo que sí estaba (G) aparece', () => {
      expect(tareasDe(r, `busqueda|${F}`)).toMatchObject([{ estado: 'hecha', por: 'r1', cantidad: 0 }]);
      expect(tareasDe(r, `busqueda|${G}`)).toMatchObject([{ estado: 'hecha', por: 'r1', cantidad: 5 }]);
    });

    it('con 26 renglones o menos, lo del contador se recuenta completo: sus 7 renglones, vacíos incluidos', () => {
      expect(r.veredictos).toEqual({ c1: { ronda: 1, errores: 0, veredicto: 'recuento_completo' } });
      const completos = deTipo(r, 'recuento_completo');
      expect(completos.map((t) => t.llave).sort()).toEqual(
        [`A001|1|${A}`, `A001|1|${B}`, `A001|1|${D}`, `A001|2|${VACIO}`, `A002|1|${C}`, `A002|2|${VACIO}`, `A002|3|${E}`].map((x) => `recuento_completo|${x}`).sort(),
      );
      expect(completos.every((t) => t.estado === 'hecha' && t.por === 'r1' && t.de === 'c1')).toBe(true);
      // El nivel que el contador declaró vacío y no lo estaba: quien lo recuenta encuentra las 5 piezas.
      expect(tareasDe(r, `recuento_completo|A002|2|${VACIO}`)[0].cantidad).toBe(5);
      expect(tareasDe(r, `recuento_completo|A001|2|${VACIO}`)[0].cantidad).toBe(0);
    });

    it('el acta cumple las cinco condiciones, todas MEDIDAS', () => {
      expect(r.acta.condiciones.map((c) => [c.numero, c.medida, c.cumple]), contar(r)).toEqual([1, 2, 3, 4, 5].map((n) => [n, true, true]));
      expect(r.acta.cumple).toBe(true);
      // Todo quedó verificado (resuelto o con todos sus renglones recontados): la exactitud no se estima, es 1.
      expect(r.acta.exactitud).toMatchObject({ medida: true, inferior: 1, sin_verificar: 0, universo: 7 });
      expect(deTipo(r, 'barrido').length).toBeGreaterThanOrEqual(1);
    });

    it('lo que el servicio le dice al supervisor coincide con lo que se leyó de la base', () => {
      expect(r.estado?.motor).toEqual({ al_dia: true, faltan: 0, sobran: 0 });
      expect(r.estado?.acta.cumple).toBe(true);
      expect(r.estado?.contadores.every((c) => c.termino !== null)).toBe(true);
    });

    // ── Controles del instrumento (regla 12): la base se rompe a propósito y el veredicto tiene que cambiar ──
    describe('⛔ CONTROLES: sobre este folio sano, cada rotura de la base cambia el veredicto por su causa', () => {
      /** Rompe dentro de una transacción, lee el piso ahí mismo y revierte. Devuelve por qué no está sano. */
      const romper = async (como: (trx: Knex.Transaction) => Promise<number>): Promise<string[]> => {
        let motivos: string[] = [];
        await base.knex
          .transaction(async (trx) => {
            const tocadas = await como(trx);
            // Si la rotura no tocó ninguna fila, el control no probó nada.
            expect(tocadas, 'la rotura no tocó ninguna fila').toBeGreaterThan(0);
            motivos = porQueNoEstaSano(await leerElPiso(trx, r.contexto));
            throw new Revertir();
          })
          .catch((e) => {
            if (!(e instanceof Revertir)) throw e;
          });
        return motivos;
      };
      const renglon = (sku: string) => `(SELECT id FROM commercial.inventory_count_items WHERE count_id = '${r.contexto.folio}' AND product_id = '${r.contexto.productoDe[sku]}')`;
      const folio = () => r.contexto.folio;

      it('CONTROL del control: leído dentro de una transacción y sin romper nada, el folio está sano', async () => {
        let motivos = ['sin leer'];
        await base.knex.transaction(async (trx) => {
          motivos = porQueNoEstaSano(await leerElPiso(trx, r.contexto));
        });
        expect(motivos).toEqual([]);
      });

      it('regla 2 · se borra la búsqueda hecha de lo que no apareció: el motor la vuelve a pedir', async () => {
        const m = await romper(async (trx) => (await trx.raw(`DELETE FROM commercial.inventory_count_recounts WHERE count_id = ? AND list = 'busqueda' AND item_id = ${renglon(F)}`, [folio()])).rowCount);
        expect(m).toContain(`motor: falta la tarea busqueda|${F}`);
      });

      it('regla 5 · poner el recuento de B a nombre de quien lo contó: la BASE misma lo rechaza', async () => {
        let error: { code?: string; constraint?: string } | null = null;
        await romper(
          async (trx) =>
            (await trx.raw(`UPDATE commercial.inventory_count_recounts SET taken_by = ?, recounted_by = ? WHERE count_id = ? AND list = 'dirigido' AND item_id = ${renglon(B)}`, [r.contexto.usuario['c1'], r.contexto.usuario['c1'], folio()]))
              .rowCount,
        ).catch((e) => {
          error = e;
        });
        expect(error).toMatchObject({ code: '23514', constraint: 'ck_inv_recounts_13_ciego' });
      });

      it('regla 5 · y si además se borra de la tarea quién lo contó (la base ya no lo frena), la lectura lo ve', async () => {
        const m = await romper(
          async (trx) =>
            (
              await trx.raw(
                `UPDATE commercial.inventory_count_recounts SET excluded_user_ids = '{}', taken_by = ?, recounted_by = ? WHERE count_id = ? AND list = 'dirigido' AND item_id = ${renglon(B)}`,
                [r.contexto.usuario['c1'], r.contexto.usuario['c1'], folio()],
              )
            ).rowCount,
        );
        expect(m.filter((x) => x.startsWith('inconsistencia:') && x.includes('c1')).length, m.join('\n')).toBeGreaterThan(0);
      });

      it('regla 6 · queda huella de que el recontador vio el teórico de B antes de recontarlo', async () => {
        const m = await romper(
          async (trx) =>
            (
              await trx.raw(
                `INSERT INTO commercial.inventory_count_book_views (tenant_id, count_id, product_id, user_id, seen_at, source, created_by, updated_by)
                 SELECT c.tenant_id, c.id, ?, ?, (SELECT min(t.taken_at) - interval '1 second' FROM commercial.inventory_count_recounts t WHERE t.count_id = c.id AND t.list = 'dirigido' AND t.item_id = ${renglon(B)}), 'sim13/rotura', ?, ?
                   FROM commercial.inventory_counts c WHERE c.id = ?`,
                [r.contexto.productoDe[B], r.contexto.usuario['r1'], r.contexto.usuario['r1'], r.contexto.usuario['r1'], folio()],
              )
            ).rowCount,
        );
        expect(m.filter((x) => x.includes('RECONTADOR_VIO_EL_TEORICO')).length, m.join('\n')).toBeGreaterThan(0);
      });

      it('regla 1 · una captura cambia en la base después de aceptada: ya no es lo que el teléfono mandó', async () => {
        const m = await romper(
          async (trx) => (await trx.raw(`UPDATE commercial.inventory_count_scan_log SET quantity = quantity + 5, quantity_native = quantity_native + 5 WHERE count_id = ? AND slot = 'count_1' AND item_id = ${renglon(A)}`, [folio()])).rowCount,
        );
        expect(m.filter((x) => x.startsWith('regla 1:') && x.includes(A) && x.includes('quedó 15')).length, m.join('\n')).toBe(1);
        expect(m.filter((x) => x.startsWith('capturas contra count_1:') && x.includes(A)).length, m.join('\n')).toBe(1);
      });

      it('regla 3 · se borra el «vacío» de un nivel de un anaquel cerrado', async () => {
        const m = await romper(async (trx) => (await trx.raw(`DELETE FROM commercial.inventory_count_level_state WHERE count_id = ? AND bin_id = ?`, [folio(), r.contexto.nivelDe['A001|2']])).rowCount);
        expect(m).toContain('regla 3 (en la base): A001|2 está en un anaquel cerrado, sin captura ni «vacío» declarado');
      });

      it('regla 4 · una captura queda a nombre de alguien que nunca tuvo ese anaquel', async () => {
        const m = await romper(
          async (trx) => (await trx.raw(`UPDATE commercial.inventory_count_scan_log SET applied_by = ? WHERE count_id = ? AND slot = 'count_1' AND item_id = ${renglon(E)}`, [r.contexto.usuario['r1'], folio()])).rowCount,
        );
        expect(m).toContain('regla 4 (en la base): A002|3: r1 contó ahí y nunca tuvo ese anaquel');
      });

      it('se reabre un anaquel ya cerrado: el folio deja de estar sano', async () => {
        const m = await romper(
          async (trx) =>
            (
              await trx.raw(`UPDATE commercial.inventory_count_rack_state SET status = 'taken', holder_id = ?, finished_at = NULL, finished_by = NULL, closed_empty = NULL WHERE count_id = ? AND pass = 1 AND aisle_id = ?`, [
                r.contexto.usuario['c1'],
                folio(),
                r.contexto.anaquelDe['A002'],
              ])
            ).rowCount,
        );
        // Con A002 abierto, el motor nunca habría pedido lo que se hizo DESPUÉS de cerrarlo (su barrido, la búsqueda
        // de lo que no apareció): esos recuentos hechos quedan sin tarea que los explique.
        const sinExplicar = m.filter((x) => x.startsWith('inconsistencia: TAREA_QUE_EL_MODELO_NO_PIDE'));
        expect(sinExplicar.filter((x) => x.includes('(barrido|A002)')).length, m.join('\n')).toBe(1);
        expect(sinExplicar.filter((x) => x.includes(`(busqueda|${F})`)).length, m.join('\n')).toBe(1);
      });

      it('CONTROL: después de todas las roturas (revertidas), el folio sigue sano en la base', async () => {
        expect(porQueNoEstaSano(await leerElPiso(base.knex, r.contexto))).toEqual([]);
      });
    });
  });

  describe('⛔ CONTROL: un recontador que miente deja un número que no es la verdad, y sólo la comparación lo ve', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      // r1 «recuenta» B y teclea 14, lo mismo que el contador: el sistema lo toma como diferencia real.
      r = await correrEscenario(base.knex, { ...K2, id: 'K2-miente', recuento: { miente: { [`dirigido|${B}`]: 14 } } });
      volcar('K2-miente', r);
    }, 180_000);

    it('el sistema no tiene cómo saberlo (el piso queda sano), y la comparación contra la verdad señala a B', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
      expect(contraLaVerdad(r)).toEqual([{ sku: B, final: 14, verdad: 10, kepler: 10 }]);
    });
  });

  describe('K1 · piso perfecto (6 contadores)', () => {
    let r: ResultadoDelPiso;
    const verdad = verdadDe(ALMACEN_K1);
    const renglones = renglonesDe(ALMACEN_K1);
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K1);
      resumen('K1', r);
      volcar('K1', r);
    }, 600_000);

    it('CONTROL: Kepler tiene la verdad, y cada contador anotó más de 26 renglones (si no, no hay muestra de 13)', () => {
      expect(ALMACEN_K1.kepler).toEqual(verdad);
      const anotado = anotadoPor(r);
      expect([...anotado.keys()].sort()).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
      for (const [p, suyos] of anotado) expect(suyos.size, p).toBeGreaterThan(26);
    });

    it('⭐ el piso termina sano', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
    });

    it('⭐⭐ cada número final es la verdad, y nadie tuvo que recontar un producto, buscarlo ni escalar a nadie', () => {
      expect(r.finales).toEqual(verdad);
      // `barrido_hallazgo` es lo que cada barrido VIO, renglón por renglón (no «algo nuevo»): se revisa abajo.
      expect([...new Set(r.tareas.map((t) => t.tipo))].sort()).toEqual(['barrido', 'barrido_hallazgo', 'muestra']);
    });

    it('toda la muestra acierta: 13 renglones por contador, de otra persona, con lo que de verdad hay', () => {
      const muestra = deTipo(r, 'muestra');
      expect(muestra).toHaveLength(6 * 13);
      for (const c of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) expect(muestra.filter((t) => t.de === c), c).toHaveLength(13);
      for (const t of muestra) {
        const [anaquel, nivel, sku] = renglonDe(t).split('|');
        expect([t.estado, t.ronda, t.cantidad], t.llave).toEqual(['hecha', 1, sku === VACIO ? piezasDelNivel(ALMACEN_K1, anaquel, nivel) : renglones.get(renglonDe(t))]);
        expect(['r1', 'r2', 'r3'], t.llave).toContain(t.por);
      }
      expect(Object.values(r.veredictos)).toEqual(Array.from({ length: 6 }, () => ({ ronda: 1, errores: 0, veredicto: 'aprobado' })));
    });

    it('el barrido (1 de cada 10 anaqueles: 2 de 12) no encuentra nada que nadie hubiera anotado', () => {
      const barridos = deTipo(r, 'barrido');
      expect(barridos).toHaveLength(2);
      expect(barridos.every((t) => t.estado === 'hecha')).toBe(true);
      expect(r.fuera_del_folio).toEqual([]);
      // Lo que el barrido vio es, renglón por renglón, lo que hay Y lo que el contador ya había anotado.
      const anotado = new Map([...anotadoPor(r).values()].flatMap((m) => [...m]));
      const vistos = deTipo(r, 'barrido_hallazgo');
      const barridosDe = new Set(barridos.map((t) => t.llave.split('|')[1]));
      const deEsosAnaqueles = [...renglones].filter(([k]) => barridosDe.has(k.split('|')[0]));
      expect(vistos.map((t) => [renglonDe(t), t.cantidad]).sort()).toEqual(deEsosAnaqueles.map(([k, q]) => [k, q]).sort());
      for (const t of vistos) expect(anotado.get(renglonDe(t)), t.llave).toBe(t.cantidad);
    });

    it('el acta CUMPLE, y la exactitud es la que da la cuenta a mano: 78 de 78 en la muestra', () => {
      expect(r.acta.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual([1, 2, 3, 4, 5].map((n) => [n, true, true]));
      expect(r.acta.exactitud.muestra).toEqual({ aciertos: 78, revisados: 78 });
      // A mano: un producto está verificado si TODOS sus renglones se revisaron; lo demás se estima con el límite
      // inferior de Wilson de la muestra (78 de 78 → 95.3 %).
      const revisados = new Set(deTipo(r, 'muestra').map(renglonDe));
      const porProducto = new Map<string, string[]>();
      for (const k of renglones.keys()) porProducto.set(k.split('|')[2], [...(porProducto.get(k.split('|')[2]) ?? []), k]);
      const verificados = [...porProducto.values()].filter((suyos) => suyos.every((k) => revisados.has(k))).length;
      const universo = porProducto.size;
      const w = wilsonInferior(78, 78);
      expect(w).toBeGreaterThan(0.95);
      expect(r.acta.exactitud).toMatchObject({ medida: true, universo, verificados, sin_verificar: universo - verificados });
      expect(r.acta.exactitud.inferior).toBeCloseTo((verificados + (universo - verificados) * w) / universo, 9);
      expect(r.acta.cumple).toBe(true);
    });
  });

  describe('K3 · el que se equivoca siempre', () => {
    let r: ResultadoDelPiso;
    const verdad = verdadDe(ALMACEN_K3);
    const renglones = renglonesDe(ALMACEN_K3);
    let anotado: Map<string, Map<string, number>>;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K3);
      resumen('K3', r);
      volcar('K3', r);
      anotado = anotadoPor(r);
    }, 600_000);

    it('CONTROL: c1 anotó mal TODOS sus productos y c2 ninguno; los dos, más de 26 renglones', () => {
      expect(ALMACEN_K3.kepler).toEqual(verdad);
      expect([...anotado.keys()].sort()).toEqual(['c1', 'c2']);
      for (const p of ['c1', 'c2']) expect(anotado.get(p)!.size, p).toBeGreaterThan(26);
      for (const [k, q] of anotado.get('c1')!) if (!k.endsWith(VACIO)) expect(fueraDeTolerancia(q, renglones.get(k)!), k).toBe(true);
      for (const [k, q] of anotado.get('c2')!) if (!k.endsWith(VACIO)) expect(q, k).toBe(renglones.get(k));
    });

    it('⭐ el piso termina sano', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
    });

    it('⭐⭐ los números finales son la verdad, aunque la mitad del almacén se anotó mal', () => {
      expect(r.finales).toEqual(verdad);
      expect(contraLaVerdad(r)).toEqual([]);
    });

    it('cada producto de c1 se arregló con un recuento dirigido de otra persona; ninguno de c2 lo necesitó', () => {
      const deC1 = [...anotado.get('c1')!.keys()].filter((k) => !k.endsWith(VACIO)).map((k) => k.split('|')[2]).sort();
      const dirigidos = deTipo(r, 'dirigido');
      expect(dirigidos.map((t) => t.llave.split('|')[1]).sort()).toEqual(deC1);
      for (const t of dirigidos) {
        expect([t.estado, t.cantidad], t.llave).toEqual(['hecha', verdad[t.llave.split('|')[1]]]);
        expect(['r1', 'r2'], t.llave).toContain(t.por);
      }
      // El recuento coincidió con Kepler: nadie tuvo que desempatar ni buscar.
      expect(deTipo(r, 'tercer_conteo')).toEqual([]);
      expect(deTipo(r, 'busqueda')).toEqual([]);
    });

    it('c1 sale ESCALADO al segundo error y lo que faltaba de su muestra se cancela; c2 aprueba con 13 de 13', () => {
      expect(r.veredictos).toEqual({ c1: { ronda: 1, errores: 2, veredicto: 'escalado' }, c2: { ronda: 1, errores: 0, veredicto: 'aprobado' } });
      const de = (p: string, estado: string) => deTipo(r, 'muestra').filter((t) => t.de === p && t.estado === estado);
      expect([de('c1', 'hecha').length, de('c1', 'cancelada').length]).toEqual([2, 11]);
      expect(de('c2', 'hecha')).toHaveLength(13);
      for (const t of de('c2', 'hecha')) {
        const [anaquel, nivel, sku] = renglonDe(t).split('|');
        expect(t.cantidad, t.llave).toBe(sku === VACIO ? piezasDelNivel(ALMACEN_K3, anaquel, nivel) : renglones.get(renglonDe(t)));
      }
    });

    it('TODO lo de c1 se recuenta (lo que su muestra no alcanzó a revisar), y sus anaqueles se barren', () => {
      const enMuestra = new Set(deTipo(r, 'muestra').filter((t) => t.de === 'c1' && t.estado === 'hecha').map(renglonDe));
      const faltaban = [...anotado.get('c1')!.keys()].filter((k) => !enMuestra.has(k)).sort();
      const escalamiento = deTipo(r, 'escalamiento');
      expect(escalamiento.map(renglonDe).sort()).toEqual(faltaban);
      for (const t of escalamiento) {
        const [anaquel, nivel, sku] = renglonDe(t).split('|');
        expect([t.estado, t.de, t.cantidad], t.llave).toEqual(['hecha', 'c1', sku === VACIO ? piezasDelNivel(ALMACEN_K3, anaquel, nivel) : renglones.get(renglonDe(t))]);
      }
      // «Un anaquel con 2 errores se recuenta completo y se barre»: sus renglones ya iban por el escalamiento
      // (no se duplican como tarea de anaquel), y cada anaquel de c1 tiene su barrido hecho.
      expect(deTipo(r, 'anaquel')).toEqual([]);
      const anaquelesDeC1 = r.cierres.filter((x) => x.endsWith('|c1')).map((x) => x.split('|')[0]).sort();
      expect(anaquelesDeC1.length).toBeGreaterThanOrEqual(2);
      const barridos = deTipo(r, 'barrido').filter((t) => t.estado === 'hecha').map((t) => t.llave.split('|')[1]);
      for (const a of anaquelesDeC1) expect(barridos, a).toContain(a);
    });

    it('el acta NO cumple, y sólo por la exactitud: con 2 contadores la muestra no alcanza para afirmar 95 % (M2)', () => {
      expect(r.acta.condiciones.map((c) => [c.numero, c.medida, c.cumple])).toEqual([
        [1, true, true],
        [2, true, true],
        [3, true, false],
        [4, true, true],
        [5, true, true],
      ]);
      expect(r.acta.cumple).toBe(false);
      // La muestra: los 2 errores de c1 (ahí se cortó) y los 13 aciertos de c2.
      expect(r.acta.exactitud.muestra).toEqual({ aciertos: 13, revisados: 15 });
      // Lo de c1 quedó verificado (resuelto por su recuento); lo de c2 que no cayó en su muestra se estima.
      const w = wilsonInferior(13, 15);
      expect(r.acta.exactitud.inferior!).toBeGreaterThan(w);
      expect(r.acta.exactitud.inferior!).toBeLessThan(0.95);
    });
  });

  describe('K4 · alto temprano', () => {
    let r: ResultadoDelPiso;
    const verdad = verdadDe(ALMACEN_K4);
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K4);
      resumen('K4', r);
      volcar('K4', r);
      console.log(`[ICR.13+13.O4] K4 · el alto temprano llegó así: ${JSON.stringify(r.alto)} · tareas canceladas en la mano: ${r.canceladas_en_la_mano.length}`);
    }, 900_000);

    it('CONTROL: los cuatro que se equivocan anotaron más de 26 renglones cada uno', () => {
      const anotado = anotadoPor(r);
      for (const p of ['c1', 'c2', 'c3', 'c4']) expect(anotado.get(p)?.size ?? 0, p).toBeGreaterThan(26);
    });

    it('⭐ el piso termina sano y los números finales son la verdad', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
      expect(r.finales).toEqual(verdad);
    });

    it('los cuatro salen escalados y la pausa SE ESCRIBE (4 de los primeros 5 veredictos)', () => {
      for (const p of ['c1', 'c2', 'c3', 'c4']) expect(r.veredictos[p], p).toEqual({ ronda: 1, errores: 2, veredicto: 'escalado' });
      expect(r.veredictos['c5']?.veredicto).not.toBe('escalado');
      expect(r.alto).not.toBeNull();
      expect(r.pausado).toBe(true);
    });

    it('⚠️ MEDIDO, y es decisión pendiente: cuando la pausa llega ya no queda ningún anaquel por asignar', () => {
      // La muestra de un contador se sortea cuando la cola ya no tiene nada que darle, o sea cuando no quedan
      // anaqueles libres; y su veredicto llega después, cuando alguien recuenta esos renglones. Por eso la pausa
      // de «la asignación de anaqueles» (paso 7) llega cuando ya no hay asignación que pausar.
      // Esta prueba FIJA lo que hoy pasa. Si el paso 7 se rediseña (decisión del PM), esta prueba cambia con él.
      expect(r.alto).toMatchObject({ anaqueles: 9, anaqueles_libres: 0, alguien_espero: false });
    });
  });

  describe('La misma semilla da lo mismo dos veces', () => {
    let otra: BaseDesechable;
    let primera: ResultadoDelPiso;
    let segunda: ResultadoDelPiso;
    let conOtraSemilla: ResultadoDelPiso;
    beforeAll(async () => {
      // Otra base desechable, otra copia: nada en común con la primera salvo el escenario y su semilla.
      otra = await crearBaseDesechable(URL, 'o4_bis');
      primera = await correrEscenario(base.knex, { ...K3, id: 'K3-repetible' });
      segunda = await correrEscenario(otra.knex, { ...K3, id: 'K3-repetible' });
      conOtraSemilla = await correrEscenario(otra.knex, { ...K3, id: 'K3-repetible', semilla: 'otra-semilla' });
    }, 900_000);
    afterAll(async () => {
      await otra?.destruir();
    }, 60_000);

    it('CONTROL: son dos bases distintas y las dos corridas están sanas', () => {
      expect(otra.nombre).not.toBe(base.nombre);
      expect(porQueNoEstaSano(primera), contar(primera)).toEqual([]);
      expect(porQueNoEstaSano(segunda), contar(segunda)).toEqual([]);
      expect(primera.huella.length).toBeGreaterThan(200);
    });

    it('⭐⭐ misma semilla, dos bases: la huella —todo lo que pasó y todo lo que quedó— es idéntica', () => {
      expect(segunda.huella).toEqual(primera.huella);
    });

    it('hasta los identificadores que generó el sistema son los mismos (por eso el sorteo se repite)', () => {
      expect(segunda.contexto.folio).toBe(primera.contexto.folio);
    });

    it('con otra semilla el sorteo es otro: la muestra de c2 (que anota todo bien) cae en otros renglones', () => {
      const muestraDeC2 = (x: ResultadoDelPiso) => deTipo(x, 'muestra').filter((t) => t.de === 'c2').map(renglonDe).sort();
      expect(muestraDeC2(conOtraSemilla)).toHaveLength(13);
      expect(muestraDeC2(conOtraSemilla)).not.toEqual(muestraDeC2(primera));
      expect(conOtraSemilla.huella).not.toEqual(primera.huella);
      // Y sigue llegando a la verdad.
      expect(contraLaVerdad(conOtraSemilla)).toEqual([]);
    });
  });

  /**
   * `[ICR.13+13.O8]` Hallado al correr el plan B sobre el folio real de Yurécuaro: el motor repartía con `quantity`
   * (lo TECLEADO, en la unidad que eligió quien contó) y no con `quantity_native` (lo convertido a la unidad de
   * Kepler, que es lo que el servicio suma en `count_1`). «7 cajas de 10» contra un Kepler de 70 se iba a recontar.
   * El simulador no lo veía porque nunca tecleó en cajas: aquí teclea, por el servicio real.
   */
  describe('⛔ Contar en CAJAS no cambia el reparto (K3, la misma semilla: una corrida en piezas y otra en cajas de 2)', () => {
    let otra: BaseDesechable;
    let enPiezas: ResultadoDelPiso;
    let enCajas: ResultadoDelPiso;
    let tecleadasEnCajas = { piezas: -1, cajas: -1 };
    beforeAll(async () => {
      otra = await crearBaseDesechable(URL, 'o8_cajas');
      enPiezas = await correrEscenario(base.knex, { ...K3, id: 'K3-unidad' });
      enCajas = await correrEscenario(otra.knex, { ...K3, id: 'K3-unidad', enCajasDe: 2 });
      const cuantas = async (k: Knex, folio: string) =>
        Number((await k('commercial.inventory_count_scan_log').where({ count_id: folio, unit_factor: 2 }).count('* as n'))[0].n);
      tecleadasEnCajas = { piezas: await cuantas(base.knex, enPiezas.contexto.folio), cajas: await cuantas(otra.knex, enCajas.contexto.folio) };
      resumen('K3 en cajas', enCajas);
      volcar('K3-en-cajas', enCajas);
    }, 900_000);
    afterAll(async () => {
      await otra?.destruir();
    }, 60_000);

    it('CONTROL: en una corrida nadie tecleó en cajas y en la otra sí; lo anotado, en la unidad de Kepler, es lo mismo', () => {
      expect(tecleadasEnCajas.piezas).toBe(0);
      expect(tecleadasEnCajas.cajas).toBeGreaterThan(20);
      expect(enCajas.capturas).toEqual(enPiezas.capturas);
      expect(porQueNoEstaSano(enPiezas), contar(enPiezas)).toEqual([]);
    });

    it('⭐ el piso en cajas termina sano: lo que el motor reconstruye cuadra con el count_1 que escribió el servicio', () => {
      expect(enCajas.salud.no_cuadran).toEqual([]);
      expect(porQueNoEstaSano(enCajas), contar(enCajas)).toEqual([]);
    });

    it('⭐⭐ el reparto es el mismo: las mismas tareas, los mismos veredictos, la misma acta y los mismos números finales', () => {
      expect(enCajas.tareas).toEqual(enPiezas.tareas);
      expect(enCajas.veredictos).toEqual(enPiezas.veredictos);
      expect(enCajas.acta).toEqual(enPiezas.acta);
      expect(enCajas.finales).toEqual(enPiezas.finales);
      expect(contraLaVerdad(enCajas)).toEqual([]);
    });
  });

  describeK5('K5 · tamaño La Piedad (60 anaqueles, 2,500 productos, 12 contadores) — sólo con SIM13_K5=1', () => {
    let r: ResultadoDelPiso;
    beforeAll(async () => {
      r = await correrEscenario(base.knex, K5);
      resumen('K5', r);
      volcar('K5', r, ALMACEN_K5);
      const tiempos = Object.entries(r.tiempos)
        .map(([k, t]) => `${k}: ${t.n} × ${(t.total_ms / t.n).toFixed(0)} ms (máx ${t.max_ms})`)
        .join(' · ');
      console.log(`[ICR.13+13.O4] K5 · tiempos por acción → ${tiempos}`);
      console.log(`[ICR.13+13.O4] K5 · acta: ${JSON.stringify(r.acta.condiciones.map((c) => [c.numero, c.medida, c.cumple, c.detalle]))} · exactitud ${JSON.stringify(r.acta.exactitud)}`);
      console.log(`[ICR.13+13.O4] K5 · contra la verdad: ${contraLaVerdad(r).length} de ${Object.keys(r.finales).length} productos no terminaron en su verdad · alto: ${JSON.stringify(r.alto)}`);
      const porCausa = contraLaVerdad(r).map((m) => ({ ...m, ...causaDe(ALMACEN_K5, r, m.sku), tareas: r.tareas.filter((t) => t.llave.endsWith(m.sku)).map((t) => t.tipo).sort().join('+') || 'ninguna' }));
      console.log(`[ICR.13+13.O4] K5 · por qué → ${porCausa.map((m) => `${m.sku}: ${m.causa} (${m.sin_anotar} de ${m.lugares} lugares sin anotar; final ${m.final}, verdad ${m.verdad}, Kepler ${m.kepler}; tareas: ${m.tareas})`).join(' · ')}`);
      // `[ICR.13+13.O5]` Dónde vio un barrido a cada producto que no terminó en su verdad, y qué lugares tiene de verdad.
      console.log(`[ICR.13+13.O5] K5 · hallazgos de barrido de los que no terminaron en su verdad → ${porCausa.map((m) => `${m.sku}: lugares ${[...renglonesDe(ALMACEN_K5)].filter(([k]) => k.endsWith(`|${m.sku}`)).map(([k, q]) => `${k.slice(0, k.lastIndexOf('|'))}=${q}`).join(',')} · tareas ${r.tareas.filter((t) => t.llave.endsWith(`|${m.sku}`)).map((t) => `${t.llave}:${t.estado}`).join(',') || 'ninguna'}`).join(' ·· ')}`);
      console.log(`[ICR.13+13.O4] K5 · búsquedas: ${deTipo(r, 'busqueda').length} (productos que Kepler tiene y NO están: ${Object.keys(ALMACEN_K5.kepler).filter((s) => !(s in verdadDe(ALMACEN_K5))).length})`);
      const deMenos = Object.keys(r.finales).filter((s) => {
        const k = ALMACEN_K5.kepler[s] ?? 0;
        const f = r.finales[s] ?? 0;
        return f > 0 && k - f > Math.max(k * 0.02, 1) && r.tareas.some((t) => t.llave === `dirigido|${s}` && t.estado === 'hecha');
      });
      console.log(`[ICR.13+13.O4] K5 · productos que terminaron DEBAJO de Kepler con su recuento dirigido hecho: ${deMenos.length} (de ellos, con un lugar que nadie anotó: ${deMenos.filter((s) => causaDe(ALMACEN_K5, r, s).causa === 'lugar_sin_anotar').length})`);
    }, 3_600_000);

    it('⭐ el piso termina sano, con las 8 reglas intactas', () => {
      expect(porQueNoEstaSano(r), contar(r)).toEqual([]);
    });

    it('⚠️ MEDIDO, y es decisión pendiente: 12 de 2,575 productos no terminan en su verdad, TODOS de menos, y 10 son un lugar que nadie anotó y ningún barrido pisó', () => {
      const malos = contraLaVerdad(r).map((m) => ({ ...m, ...causaDe(ALMACEN_K5, r, m.sku), tareas: r.tareas.filter((t) => t.llave.endsWith(`|${m.sku}`)) }));
      // `[ICR.13+13.O5]` Eran 13 hasta el arreglo de O7-10 (D8): P00604 era el que un barrido SÍ vio y se perdió.
      expect([Object.keys(r.finales).length, malos.length]).toEqual([2575, 12]);
      expect(malos.map((m) => m.sku)).not.toContain('P00604');
      // Todos quedaron de MENOS: el desvío va hacia dar de baja mercancía que está en el piso.
      expect(malos.filter((m) => (m.final ?? 0) >= m.verdad).map((m) => m.sku)).toEqual([]);
      expect(malos.filter((m) => m.causa === 'otra').map((m) => m.sku)).toEqual([]);

      // 10 · El producto está en DOS lugares y en uno se lo brincaron. El recuento dirigido SE HIZO: volvió al lugar
      // donde sí se anotó, confirmó esa parte, y el método la dio por «diferencia real». Las piezas del otro lugar se
      // dan de baja estando ahí. Sólo las encuentra el barrido, que pasa por 1 de cada 10 anaqueles.
      const brincados = malos.filter((m) => m.causa === 'lugar_sin_anotar');
      expect(brincados.length).toBe(10);
      // `[ICR.13+13.O5]` Lo que un barrido VE ya no se pierde: ninguno de los 10 lugares perdidos está en un anaquel
      // barrido. En cinco de ellos el barrido pasó por el OTRO lugar del producto, que por eso sí quedó anotado.
      const barridos = new Set(deTipo(r, 'barrido').filter((t) => t.estado === 'hecha').map((t) => t.llave.split('|')[1]));
      expect(barridos.size).toBe(11);
      expect(brincados.flatMap((m) => m.perdidos.filter((l) => barridos.has(l.split('|')[0])).map((l) => `${m.sku}@${l}`))).toEqual([]);
      expect(brincados.filter((m) => m.tareas.some((t) => t.tipo === 'barrido_hallazgo')).map((m) => m.sku).sort()).toEqual(['P00539', 'P01324', 'P01908', 'P02016', 'P02123']);
      expect(brincados.filter((m) => m.lugares !== 2 || m.sin_anotar !== 1).map((m) => m.sku)).toEqual([]);
      expect(brincados.filter((m) => !m.tareas.some((t) => t.tipo === 'dirigido' && t.estado === 'hecha')).map((m) => m.sku)).toEqual([]);
      // CONTROL: lo que se brincaron en TODOS sus lugares sí lo encuentra el método, con la búsqueda (regla 2).
      const fantasmas = Object.keys(ALMACEN_K5.kepler).filter((s) => !(s in verdadDe(ALMACEN_K5))).length;
      expect([fantasmas, deTipo(r, 'busqueda').filter((t) => t.estado === 'hecha').length]).toEqual([75, 87]);

      // 2 · Anotados mal, y el número malo coincidió con Kepler (que también estaba mal): nadie tuvo por qué revisarlos.
      expect(malos.filter((m) => m.causa === 'anotado_mal').map((m) => [m.sku, m.final, m.kepler, m.verdad, m.tareas.length])).toEqual([
        ['P02034', 86, 87, 93, 0],
        ['P02369', 0, 0, 2, 0],
      ]);
    });

    it('la exactitud REAL (productos que terminaron en su verdad) no es menor que el límite inferior que dice el acta', () => {
      const universo = Object.keys(r.finales).length;
      const real = (universo - contraLaVerdad(r).length) / universo;
      expect(r.acta.exactitud.medida).toBe(true);
      expect(real).toBeGreaterThanOrEqual(r.acta.exactitud.inferior!);
    });
  });
});
