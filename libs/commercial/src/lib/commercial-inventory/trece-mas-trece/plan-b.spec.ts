/**
 * `[ICR.13+13.O8]` El plan B, SIN base: que las copias de las reglas sigan siendo copias.
 *
 * `database/scripts/icr/plan-b-13-13.js` no usa el motor a propósito (si el motor es lo que falló, una lista que
 * dependa de él falla igual), así que trae su propia tolerancia, sus cajones, su pliegue de «deshacer» y su sorteo.
 * Dos implementaciones se separan solas con el tiempo: aquí cada copia se cruza con su original. El día que una
 * cambie y la otra no, esto se pone rojo.
 *
 * Las listas contra las tareas del motor, con base real, están en `plan-b.it.spec.ts`.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { generadorConSemilla, sortearConSemilla } from '@megadulces/platform-core';
import { capturasVivasConNivel, type CapturaConNivel } from '../niveles-del-rack';
import { clasificar, coinciden, PARAMETROS_13_13, tolerancia, type Parametros13 } from './reglas';

/* eslint-disable @typescript-eslint/no-explicit-any */
const planB = createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/scripts/icr/plan-b-13-13.js')) as any;

const CANTIDADES = [-5, -1, 0, 0.5, 1, 1.5, 2, 3, 9, 10, 11, 48, 49, 50, 51, 52, 98, 99, 100, 101, 102, 103, 250, 1000, 1019, 1020, 1021];

describe('[ICR.13+13.O8] el plan B (sin base): cada copia de una regla contra su original', () => {
  it('los parámetros que copia son los de la especificación', () => {
    for (const k of Object.keys(planB.PARAMETROS)) expect(planB.PARAMETROS[k], k).toBe(PARAMETROS_13_13[k as keyof Parametros13]);
    expect(Object.keys(planB.PARAMETROS).sort()).toEqual(['barrido_cada', 'muestra_por_ronda', 'recuento_completo_automatico', 'recuento_completo_hasta', 'tolerancia_min_piezas', 'tolerancia_pct']);
  });

  it('la tolerancia y «coinciden» dan lo mismo en toda la rejilla', () => {
    let n = 0;
    for (const a of CANTIDADES) {
      expect(planB.tolerancia(a), `tolerancia(${a})`).toBe(tolerancia(a));
      for (const b of CANTIDADES) {
        expect(planB.coinciden(a, b), `coinciden(${a}, ${b})`).toBe(coinciden(a, b));
        n++;
      }
    }
    expect(n).toBe(CANTIDADES.length ** 2);
  });

  it('los cajones dan lo mismo en toda la rejilla, con el piso abierto y con todo cerrado', () => {
    const vistos = new Set<string>();
    for (const contado of CANTIDADES.filter((x) => x >= 0)) {
      for (const kepler of CANTIDADES) {
        for (const cerrado of [false, true]) {
          const suyo = planB.clasificar(contado, kepler, cerrado);
          expect(suyo, `clasificar(${contado}, ${kepler}, ${cerrado})`).toBe(clasificar(contado, kepler, cerrado));
          vistos.add(suyo);
        }
      }
    }
    // La rejilla pasa por los seis: una rejilla que sólo diera «aceptado» no probaría nada.
    expect([...vistos].sort()).toEqual(['aceptado', 'buscar', 'cero_solo', 'espera', 'recontar', 'sobrante_por_verificar']);
  });

  it('con otros parámetros del folio, también da lo mismo', () => {
    const p = { ...PARAMETROS_13_13, tolerancia_pct: 0.1, tolerancia_min_piezas: 3 } as unknown as Parametros13;
    for (const contado of CANTIDADES.filter((x) => x >= 0)) for (const kepler of CANTIDADES) expect(planB.clasificar(contado, kepler, true, p), `${contado} contra ${kepler}`).toBe(clasificar(contado, kepler, true, p));
    // CONTROL: esos parámetros cambian algún cajón (si no, la prueba de arriba no mediría el paso del parámetro).
    expect(clasificar(103, 100, true, p)).not.toBe(clasificar(103, 100, true));
  });

  it('el pliegue de «deshacer» deja vivas las mismas capturas, en mil secuencias al azar', () => {
    const personas = ['ana', 'beto', null];
    const tipos = ['add', 'add', 'add', 'replace', null, 'undo', 'undo'];
    let conUndoQueSaca = 0;
    for (let caso = 0; caso < 1000; caso++) {
      const rnd = generadorConSemilla(`pliegue-${caso}`);
      const de = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
      const filas: CapturaConNivel[] = [];
      const largo = 2 + Math.floor(rnd() * 14);
      for (let i = 0; i < largo; i++) {
        const tipo = de(tipos);
        const previa = filas.length ? de(filas) : null;
        filas.push({
          scan_uuid: `s${String(i).padStart(2, '0')}`,
          item_id: de(['p1', 'p2']),
          slot: de(['count_1', 'count_1', 'count_2']),
          aisle_id: de(['a1', 'a2', null]),
          applied_by: de(personas),
          applied_at: new Date(Date.UTC(2026, 11, 8, 9, 0, i)).toISOString(),
          quantity_native: tipo === 'undo' ? null : rnd() < 0.1 ? null : 1 + Math.floor(rnd() * 20),
          capture_kind: tipo,
          undoes_scan_uuid: tipo === 'undo' ? (previa?.scan_uuid ?? 'no-existe') : null,
          bin_id: de(['n1', 'n2', null]),
        });
      }
      const original = capturasVivasConNivel(filas).map((f) => f.scan_uuid);
      const copia = (planB.capturasVivas(filas) as CapturaConNivel[]).map((f) => f.scan_uuid);
      expect(copia, `caso ${caso}`).toEqual(original);
      if (filas.some((f) => f.capture_kind === 'undo') && original.length < filas.filter((f) => f.capture_kind !== 'undo' && f.quantity_native != null).length) conUndoQueSaca++;
    }
    // Los casos ejercen de verdad el «deshacer» y el «reemplazar».
    expect(conUndoQueSaca).toBeGreaterThan(100);
  });

  it('el sorteo con semilla elige lo mismo, en el mismo orden', () => {
    let distintos = 0;
    for (const semilla of ['folio-1|muestra|u1|1', 'folio-1|muestra|u1|2', 'folio-2|barrido|0', 'ñ·á', '']) {
      for (const n of [0, 1, 2, 13, 14, 27, 60, 143]) {
        const poblacion = Array.from({ length: n }, (_, i) => ({ k: `a${(i * 7) % n}|n${i % 3}|p${String(i).padStart(3, '0')}` }));
        for (const cuantos of [0, 1, 13]) {
          const original = sortearConSemilla(poblacion, cuantos, semilla, (x) => x.k).map((x) => x.k);
          const copia = (planB.sortearConSemilla([...poblacion].reverse(), cuantos, semilla, (x: { k: string }) => x.k) as { k: string }[]).map((x) => x.k);
          expect(copia, `${semilla} · ${n} · ${cuantos}`).toEqual(original);
          if (n > 13 && cuantos === 13 && original.join() !== poblacion.slice(0, 13).map((x) => x.k).join()) distintos++;
        }
      }
    }
    // El sorteo baraja de verdad: no devuelve los primeros 13.
    expect(distintos).toBeGreaterThan(10);
    expect(() => planB.sortearConSemilla([{ k: 'x' }, { k: 'x' }], 1, 's', (x: { k: string }) => x.k)).toThrow(/repetida/);
  });
});

// ── Las listas, sobre un folio escrito a mano (sin base) ─────────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 11, 8, 15, 0, 0);
const hora = (min: number) => new Date(T0 + min * 60000).toISOString();
/** Un folio de dos anaqueles (dos niveles cada uno) y cuatro productos, contado por dos personas. */
function folioAMano() {
  const captura = (n: number, por: string, bin: string, aisle: string, item: string, cantidad: number, min: number, extra: Record<string, unknown> = {}) => ({
    scan_uuid: `s${String(n).padStart(2, '0')}`, item_id: item, slot: 'count_1', aisle_id: aisle, applied_by: por, applied_at: hora(min), quantity_native: cantidad, quantity: cantidad, capture_kind: 'add', undoes_scan_uuid: null as string | null, bin_id: bin, ...extra,
  });
  return {
    folio: { id: 'f1', folio: 'INV-PRUEBA', status: 'in_progress', method: 'trece_mas_trece', sample_seed: 'semilla-a-mano', parametros: null, base_con_metodo: true },
    racks: [
      { aisle_id: 'A1', status: 'done', finished_at: hora(30), finished_by: 'ana', codigo: 'TA01' },
      { aisle_id: 'A2', status: 'done', finished_at: hora(40), finished_by: 'beto', codigo: 'TA02' },
    ],
    niveles: [
      { aisle_id: 'A1', bin_id: 'A1n1', codigo: 'TA011' }, { aisle_id: 'A1', bin_id: 'A1n2', codigo: 'TA012' },
      { aisle_id: 'A2', bin_id: 'A2n1', codigo: 'TA021' }, { aisle_id: 'A2', bin_id: 'A2n2', codigo: 'TA022' },
    ],
    items: [
      { item_id: 'i-bien', product_id: 'p1', sku: 'K001', nombre: 'Paleta bien contada', expected_qty: 100 },
      { item_id: 'i-mas', product_id: 'p2', sku: 'K002', nombre: 'Chicle contado de más', expected_qty: 95 },
      { item_id: 'i-nadie', product_id: 'p3', sku: 'K003', nombre: 'Dulce que nadie anotó', expected_qty: 7 },
      { item_id: 'i-sobra', product_id: 'p4', sku: 'K004', nombre: 'Sobrante', expected_qty: 0 },
      { item_id: 'i-cero', product_id: 'p5', sku: 'K005', nombre: 'Nada y nada', expected_qty: 0 },
    ],
    capturas: [
      captura(1, 'ana', 'A1n1', 'A1', 'i-bien', 60, 5),
      captura(2, 'beto', 'A2n1', 'A2', 'i-bien', 41, 20),
      captura(3, 'ana', 'A1n2', 'A1', 'i-mas', 137, 10),
      captura(4, 'beto', 'A2n1', 'A2', 'i-sobra', 4, 25),
    ],
    vacios: [{ aisle_id: 'A2', bin_id: 'A2n2', declared_by: 'beto', declared_at: hora(35) }],
    roles: [{ user_id: 'ana', rol: 'counter', work_finished_at: null }, { user_id: 'beto', rol: 'counter', work_finished_at: null }, { user_id: 'rita', rol: 'recounter', work_finished_at: null }],
    tareas: [] as Record<string, unknown>[],
    personas: { ana: 'Ana', beto: 'Beto', rita: 'Rita' } as Record<string, string>,
  };
}
/** `[ICR.13+13.RC]` El mismo folio, abierto con la regla de antes (el recuento completo de quien contó poco, automático). */
function automatico<T extends { folio: { parametros: unknown } }>(l: T): T {
  return { ...l, folio: { ...l.folio, parametros: { ...planB.PARAMETROS, recuento_completo_automatico: 1 } } };
}

/** El folio a mano, con N productos anotados todos por Ana en el anaquel A1 (uno por renglón). */
function folioDeAna(n: number) {
  const l = folioAMano();
  l.capturas = Array.from({ length: n }, (_, i) => ({ ...l.capturas[0], scan_uuid: `m${String(i).padStart(2, '0')}`, item_id: `i-${String(i).padStart(2, '0')}`, bin_id: i % 2 ? 'A1n1' : 'A1n2', applied_at: hora(1 + i / 10) }));
  l.items = l.capturas.map((c, i) => ({ item_id: c.item_id, product_id: `p${i}`, sku: `K${100 + i}`, nombre: `Producto ${i}`, expected_qty: 60 }));
  l.vacios = [];
  return l;
}
const muestraDeAna = (r: any) => r.muestra.find((m: any) => m.persona === 'ana');
/** Todas las llaves y todos los valores de un objeto, a cualquier profundidad. */
function recorrer(x: unknown, ver: (llave: string, valor: unknown) => void, llave = ''): void {
  if (Array.isArray(x)) x.forEach((y) => recorrer(y, ver, llave));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) recorrer(v, ver, k);
  else ver(llave, x);
}

describe('[ICR.13+13.O8] el plan B (sin base): las listas de un folio escrito a mano', () => {
  it('reparte los cinco cajones: lo bien contado no sale, lo de más se recuenta, lo que nadie anotó se busca', () => {
    const r = planB.armar(folioAMano());
    expect(r.cajones).toEqual({ aceptado: 1, recontar: 1, sobrante_por_verificar: 1, espera: 0, buscar: 1, cero_solo: 1 });
    expect(r.recuento.map((x: any) => x.clave)).toEqual(['K002', 'K004']);
    expect(r.busqueda.map((x: any) => x.clave)).toEqual(['K003']);
    // 60 + 41 = 101 contra 100: cabe en la tolerancia. Es el TOTAL del producto, no el anaquel solo.
    expect(r.clave.find((c: any) => c.clave === 'K001')).toMatchObject({ contado: 101, kepler: 100, cajon: 'aceptado' });
  });

  it('regla 5: cada renglón dice quién NO lo recuenta (quien lo contó), y dónde se anotó', () => {
    const r = planB.armar(folioAMano());
    expect(r.recuento[0]).toMatchObject({ clave: 'K002', donde_se_anoto: [{ id: 'A1', codigo: 'TA01' }], no_lo_recuenta: [{ id: 'ana', nombre: 'Ana' }] });
    expect(r.recuento[1].no_lo_recuenta).toEqual([{ id: 'beto', nombre: 'Beto' }]);
  });

  it('⛔ reglas 5 y 6: las listas son CIEGAS — ni una cantidad, ni lo contado ni Kepler', () => {
    const r = planB.armar(folioAMano());
    const prohibidas = /contado|kepler|cantidad|expected|cajon|quantity/i;
    const numeros: string[] = [];
    const llaves: string[] = [];
    recorrer({ recuento: r.recuento, busqueda: r.busqueda, muestra: r.muestra, barrido: r.barrido }, (k, v) => {
      if (prohibidas.test(k)) llaves.push(k);
      if (typeof v === 'number' && !['bloque', 'ronda', 'renglones_suyos'].includes(k)) numeros.push(`${k}=${v}`);
    });
    expect(llaves).toEqual([]);
    expect(numeros).toEqual([]);
    for (const lista of ['recuento', 'busqueda', 'muestra', 'barrido']) {
      const texto = JSON.stringify(planB.filasDe(r, lista));
      for (const n of ['137', '95', '101', '41']) expect(texto.includes(n), `${lista} trae «${n}»`).toBe(false);
    }
    // CONTROL: la clave SÍ las trae (es la hoja de quien decide), y este mismo examen la ve.
    const clave = JSON.stringify(planB.filasDe(r, 'recuento', { conClave: true }));
    expect(clave).toContain('137');
    expect(clave).toContain('95');
    const enLaClave: string[] = [];
    recorrer(r.clave, (k) => { if (prohibidas.test(k)) enLaClave.push(k); });
    expect(enLaClave.length).toBeGreaterThan(0);
  });

  it('con un anaquel abierto, lo que salió de menos ESPERA y nada se manda a buscar; lo de más se recuenta ya', () => {
    const l = folioAMano();
    l.racks[1] = { ...l.racks[1], status: 'in_progress', finished_at: null as unknown as string };
    // Beto sigue contando A2 DESPUÉS de que cerró A1 (minuto 30): sus dos capturas todavía no entran al reparto.
    l.capturas[1] = { ...l.capturas[1], applied_at: hora(31) };
    l.capturas[3] = { ...l.capturas[3], applied_at: hora(33) };
    const r = planB.armar(l);
    expect(r.todo_cerrado).toBe(false);
    expect(r.busqueda).toEqual([]);
    expect(r.recuento.map((x: any) => x.clave)).toEqual(['K002']);
    // «Bien contada» lleva 60 de 100 al cierre de A1: espera. El sobrante se anotó después de ese cierre: no entra aún.
    expect(r.cajones).toMatchObject({ espera: 4, recontar: 1, buscar: 0, cero_solo: 0 });
    expect(r.declarado.join(' ')).toMatch(/2 captura\(s\) posteriores al último cierre/);
  });

  it('una captura hecha ANTES del último cierre entra al reparto aunque su anaquel siga abierto (así reparte el método)', () => {
    const l = folioAMano();
    l.racks[1] = { ...l.racks[1], status: 'in_progress', finished_at: null as unknown as string };
    const r = planB.armar(l);
    // El sobrante se anotó en A2 al minuto 25 y A1 cerró al 30: ya es «sobrante por verificar», con A2 abierto.
    expect(r.recuento.map((x: any) => x.clave)).toEqual(['K002', 'K004']);
    expect(r.cajones).toMatchObject({ aceptado: 1, espera: 2, sobrante_por_verificar: 1 });
  });

  it('sin ningún anaquel cerrado no hay reparto, y lo dice', () => {
    const l = folioAMano();
    l.racks = l.racks.map((x) => ({ ...x, status: 'in_progress', finished_at: null as unknown as string }));
    const r = planB.armar(l);
    expect([r.recuento.length, r.busqueda.length, r.barrido.length, r.ultimo_cierre]).toEqual([0, 0, 0, null]);
    expect(planB.resumenDe(r)).toMatch(/Ningún anaquel ha cerrado/);
  });

  it('⛔ la cantidad de una captura es la CONVERTIDA a la unidad de Kepler, no la tecleada: «6 cajas de 10» son 60', () => {
    const l = folioAMano();
    // Ana anota la paleta en cajas: teclea 6 (cajas de 10) → 60 piezas. Beto, 41 piezas. 101 contra 100: aceptado.
    Object.assign(l.capturas[0], { quantity: 6, quantity_native: 60, unit: 'CJA', unit_factor: 10 });
    const r = planB.armar(l);
    expect(r.clave.find((c: any) => c.clave === 'K001')).toMatchObject({ contado: 101, kepler: 100, cajon: 'aceptado' });
    expect(r.recuento.map((x: any) => x.clave)).toEqual(['K002', 'K004']);
    expect(r.declarado.join(' | ')).not.toMatch(/sin equivalencia/);
    // CONTROL: si de verdad hubiera anotado 6 piezas, son 47 contra 100: con todo cerrado, se recuenta.
    Object.assign(l.capturas[0], { quantity: 6, quantity_native: 6, unit: 'PZA', unit_factor: 1 });
    expect(planB.armar(l).clave.find((c: any) => c.clave === 'K001')).toMatchObject({ contado: 47, cajon: 'recontar' });
  });

  it('una captura SIN EQUIVALENCIA (unidad sin factor) entra con el número tecleado y se DECLARA', () => {
    const l = folioAMano();
    Object.assign(l.capturas[0], { quantity: 6, quantity_native: 6, unit: 'CJA', unit_factor: null });
    const r = planB.armar(l);
    expect(r.clave.find((c: any) => c.clave === 'K001')).toMatchObject({ contado: 47, cajon: 'recontar' });
    expect(r.declarado.join(' | ')).toMatch(/1 captura\(s\) sin equivalencia a la unidad de Kepler/);
  });

  it('una captura deshecha no cuenta; una sin nivel no entra y se DECLARA', () => {
    const l = folioAMano();
    const base = l.capturas[2];
    l.capturas.push({ ...base, scan_uuid: 's90', applied_by: 'ana', capture_kind: 'undo', undoes_scan_uuid: 's03', quantity_native: null as unknown as number, quantity: null as unknown as number, applied_at: hora(12) });
    l.capturas.push({ ...base, scan_uuid: 's92', applied_by: 'beto', bin_id: null as unknown as string, quantity: 500, quantity_native: 500, applied_at: hora(14) });
    // Con nivel, pero un nivel que no es del croquis de este folio (otro almacén, un nivel dado de baja).
    l.capturas.push({ ...base, scan_uuid: 's94', applied_by: 'beto', bin_id: 'NIVEL-DE-OTRO-LADO', aisle_id: 'A9', quantity: 500, quantity_native: 500, applied_at: hora(14.5) });
    l.capturas.sort((a, b) => (a.applied_at < b.applied_at ? -1 : 1));
    const r = planB.armar(l);
    // El 137 se deshizo y lo demás no entra: «contado de más» queda en cero contra 95 → se busca.
    expect(r.clave.find((c: any) => c.clave === 'K002')).toMatchObject({ contado: 0, cajon: 'buscar' });
    const d = r.declarado.join(' | ');
    expect(d).toMatch(/2 captura\(s\) sin nivel o en un nivel fuera del croquis/);
  });

  /**
   * `[ICR.13+13.E13]` (2026-12-08) El plan B sigue al motor: la captura de primer conteo de quien también es recontador
   * ENTRA (antes se tiraba, y en la prueba de La Piedad Abastos eso borró el primer conteo de los tres contadores).
   */
  it('⭐ la captura de quien también es recontador ENTRA al primer conteo, y se DECLARA', () => {
    const l = folioAMano();
    const base = l.capturas[2];
    const antes = planB.armar(l).clave.find((c: any) => c.clave === 'K002').contado;
    l.capturas.push({ ...base, scan_uuid: 's91', applied_by: 'rita', quantity: 500, quantity_native: 500, applied_at: hora(13) });
    l.capturas.sort((a, b) => (a.applied_at < b.applied_at ? -1 : 1));
    const r = planB.armar(l);
    expect(r.clave.find((c: any) => c.clave === 'K002').contado, 'los 500 de rita se suman a lo ya contado').toBe(antes + 500);
    expect(r.declarado.join(' | ')).toMatch(/1 captura\(s\) de primer conteo de quien también es recontador: ENTRAN/);
  });

  it('un nivel declarado vacío que YA tenía capturas no es un renglón vacío (el método tampoco lo toma)', () => {
    const l = folioAMano();
    const antes = muestraDeAna(planB.armar(l));
    // Ana anotó la paleta en A1n1 al minuto 5 y, al minuto 8, alguien declara vacío ese mismo nivel.
    l.vacios.push({ aisle_id: 'A1', bin_id: 'A1n1', declared_by: 'ana', declared_at: hora(8) });
    const ana = muestraDeAna(planB.armar(l));
    expect(ana.renglones_suyos).toBe(antes.renglones_suyos);
    expect(ana.renglones.filter((x: any) => !x.producto)).toEqual([]);
    // CONTROL: declarado ANTES de la captura (minuto 2), el nivel sí estaba vacío en ese momento y es un renglón más.
    const l2 = folioAMano();
    l2.vacios.push({ aisle_id: 'A1', bin_id: 'A1n1', declared_by: 'ana', declared_at: hora(2) });
    expect(muestraDeAna(planB.armar(l2)).renglones_suyos).toBe(antes.renglones_suyos + 1);
  });

  it('la muestra (folio de la regla automática): 26 renglones o menos se recuentan completos, y el nivel declarado vacío es un renglón de quien lo declaró', () => {
    const r = planB.armar(automatico(folioAMano()));
    const beto = r.muestra.find((m: any) => m.persona === 'beto');
    expect(beto).toMatchObject({ estado: 'recuento_completo', renglones_suyos: 3 });
    expect(beto.renglones.map((x: any) => `${x.nivel.codigo}|${x.producto?.clave ?? 'VACÍO'}`)).toEqual(['TA021|K001', 'TA021|K004', 'TA022|VACÍO']);
    expect(planB.filasDe(r, 'muestra').some((f: unknown[]) => String(f[5]).includes('NIVEL DECLARADO VACÍO'))).toBe(true);
    // Rita no contó: no tiene muestra.
    expect(r.muestra.map((m: any) => m.persona)).toEqual(['ana', 'beto']);
  });

  it('⛔ la frontera (folio de la regla automática): con 26 renglones exactos se recuenta TODO; con 27 ya es muestra de 13', () => {
    const con26 = muestraDeAna(planB.armar(automatico(folioDeAna(26))));
    expect(con26).toMatchObject({ estado: 'recuento_completo', renglones_suyos: 26 });
    expect(con26.renglones.length).toBe(26);
    const con27 = muestraDeAna(planB.armar(automatico(folioDeAna(27))));
    expect(con27).toMatchObject({ estado: 'muestra', renglones_suyos: 27 });
    expect(con27.renglones.length).toBe(13);
  });

  it('la muestra de quien contó más de 26: 13 con la semilla del folio; la segunda ronda son 13 más, sin repetir', () => {
    const l = folioAMano();
    l.capturas = Array.from({ length: 40 }, (_, i) => ({ ...l.capturas[0], scan_uuid: `m${String(i).padStart(2, '0')}`, item_id: `i-${String(i).padStart(2, '0')}`, bin_id: i % 2 ? 'A1n1' : 'A1n2', applied_at: hora(1 + i / 10) }));
    l.items = l.capturas.map((c, i) => ({ item_id: c.item_id, product_id: `p${i}`, sku: `K${100 + i}`, nombre: `Producto ${i}`, expected_qty: 60 }));
    l.vacios = [];
    const una = planB.armar(l).muestra.find((m: any) => m.persona === 'ana');
    expect(una).toMatchObject({ estado: 'muestra', renglones_suyos: 40, ronda: 1 });
    const primera = una.renglones.map((x: any) => x.llave);
    expect(primera.length).toBe(13);
    expect(planB.armar(l).muestra.find((m: any) => m.persona === 'ana').renglones.map((x: any) => x.llave)).toEqual(primera);
    const segunda = planB.armar(l, { ronda: 2 }).muestra.find((m: any) => m.persona === 'ana').renglones.map((x: any) => x.llave);
    expect(segunda.length).toBe(13);
    expect(segunda.filter((k: string) => primera.includes(k))).toEqual([]);
    // CONTROL: con otra semilla en el folio, la muestra es otra.
    const otra = planB.armar({ ...l, folio: { ...l.folio, sample_seed: 'otra-semilla' } }).muestra.find((m: any) => m.persona === 'ana').renglones.map((x: any) => x.llave);
    expect(otra).not.toEqual(primera);
  });

  it('⛔ la semilla del folio manda: una dada por argumento no cambia el sorteo, y se dice', () => {
    const l = folioAMano();
    const propio = planB.armar(l);
    const conOtra = planB.armar(l, { semilla: 'la-que-alguien-tecleo' });
    expect(conOtra.barrido).toEqual(propio.barrido);
    expect(conOtra.declarado.join(' ')).toMatch(/se usó la del folio/);
    // En la muestra, donde otra semilla SÍ se nota: 13 de 40 renglones.
    const l40 = folioDeAna(40);
    const llaves = (r: any) => muestraDeAna(r).renglones.map((x: any) => x.llave);
    const laDelFolio = llaves(planB.armar(l40));
    expect(llaves(planB.armar(l40, { semilla: 'la-que-alguien-tecleo' }))).toEqual(laDelFolio);
    // CONTROL: esa otra semilla, puesta en el folio, da otra muestra. Y sin semilla en el folio, la del argumento se usa.
    const conEsa = llaves(planB.armar({ ...l40, folio: { ...l40.folio, sample_seed: 'la-que-alguien-tecleo' } }));
    expect(conEsa).not.toEqual(laDelFolio);
    expect(llaves(planB.armar({ ...l40, folio: { ...l40.folio, sample_seed: null } }, { semilla: 'la-que-alguien-tecleo' }))).toEqual(conEsa);
    // Sin semilla en el folio y sin argumento: no se sortea y se dice (nunca una muestra inventada).
    const sin = planB.armar({ ...l, folio: { ...l.folio, sample_seed: null } });
    expect(sin.barrido).toEqual([]);
    expect(sin.declarado.join(' ')).toMatch(/Sin semilla no hay sorteo del barrido/);
  });

  it('el barrido: uno por bloque de anaqueles cerrados, y dice quién no lo barre', () => {
    const r = planB.armar(folioAMano());
    expect(r.barrido.length).toBe(1);
    expect(['TA01', 'TA02']).toContain(r.barrido[0].anaquel.codigo);
    const dueno = r.barrido[0].anaquel.codigo === 'TA01' ? 'ana' : 'beto';
    expect(r.barrido[0].no_lo_barre.map((x: any) => x.id)).toEqual([dueno]);
  });

  it('cada renglón dice cómo va su tarea en el sistema: la viva gana a la cancelada', () => {
    const l = folioAMano();
    l.tareas = [
      { list: 'dirigido', status: 'cancelada', item_id: 'i-mas', bin_id: null, aisle_id: null },
      { list: 'dirigido', status: 'tomada', item_id: 'i-mas', bin_id: null, aisle_id: null },
      { list: 'busqueda', status: 'hecha', item_id: 'i-nadie', bin_id: null, aisle_id: null },
    ];
    const r = planB.armar(l);
    expect(r.recuento.map((x: any) => `${x.clave}:${x.en_el_sistema}`)).toEqual(['K002:tomada', 'K004:sin tarea']);
    expect(r.busqueda[0].en_el_sistema).toBe('hecha');
  });
});

describe('[ICR.13+13.RC] plan B: el recuento completo de quien contó poco lo ordena el supervisor', () => {
  it('por omisión quien contó poco lleva su MUESTRA; con la orden del supervisor, recuento completo de todo lo suyo', () => {
    const sin = muestraDeAna(planB.armar(folioDeAna(20)));
    expect(sin).toMatchObject({ estado: 'muestra', renglones_suyos: 20 });
    expect(sin.renglones.length).toBe(13);
    const l = folioDeAna(20);
    const conOrden = { ...l, roles: l.roles.map((x: any) => (x.user_id === 'ana' && x.rol === 'counter' ? { ...x, full_recount_ordered_at: hora(30) } : x)) };
    const con = muestraDeAna(planB.armar(conOrden));
    expect(con).toMatchObject({ estado: 'recuento_completo', renglones_suyos: 20, ordenado_por_el_supervisor: true });
    expect(con.renglones.length).toBe(20);
    // La orden no estira el tope: con 27 renglones sigue siendo muestra.
    const l27 = folioDeAna(27);
    const orden27 = { ...l27, roles: l27.roles.map((x: any) => (x.user_id === 'ana' && x.rol === 'counter' ? { ...x, full_recount_ordered_at: hora(30) } : x)) };
    expect(muestraDeAna(planB.armar(orden27))).toMatchObject({ estado: 'muestra' });
  });
});
