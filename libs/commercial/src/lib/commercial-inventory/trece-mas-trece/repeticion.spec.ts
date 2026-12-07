// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
import type { ConfiguracionFolio, Folio1313 } from './modelo';
import { correr13mas13, generarAlmacen, personal, type Almacen, type Conducta, type Personal } from './piso';
import { entradasDeLaBitacora, repetir, tareasPorLlave, type Entrada } from './repeticion';

/** La configuración con la que el simulador abrió el folio (la misma que arma `correr13mas13`). */
const cfgDe = (semilla: string, alm: Almacen, gente: Personal): ConfiguracionFolio => ({
  folio: `SIM-${semilla}`,
  semilla,
  anaqueles: alm.anaqueles.map((a) => ({ id: a.id, niveles: a.niveles.map((n) => n.nivel) })),
  kepler: alm.kepler,
  ...gente,
});

/** Lo que un folio decidió: tareas (por llave y estado), veredictos, finales, acta y si hubo alto temprano. */
const loDecidido = (f: Folio1313) => ({
  tareas: tareasPorLlave(f.todas()),
  veredictos: f.veredictos(),
  finales: f.finales(),
  acta: f.acta(),
  alto: f.altoTempranoHasta() !== null,
});

const ESCENARIOS: { id: string; alm: Parameters<typeof generarAlmacen>[1]; gente: [number, number]; conducta: Conducta }[] = [
  { id: 'perfecto', alm: { anaqueles: 12, niveles: 4, productos: 90, keplerDifiere: 0, fantasmas: 0 }, gente: [3, 3], conducta: {} },
  { id: 'real', alm: { anaqueles: 30, niveles: 4, productos: 400, keplerDifiere: 0.15, fantasmas: 0.05, enDos: 0.3 }, gente: [4, 4], conducta: { errorPorContador: { c1: 0.25, c2: 0.02, c3: 0, c4: 0.12 }, omision: 0.01 } },
  { id: 'escala', alm: { anaqueles: 40, niveles: 4, productos: 500, keplerDifiere: 0, fantasmas: 0 }, gente: [3, 3], conducta: { errorPorContador: { c1: 0.3, c2: 0, c3: 0 } } },
  { id: 'alto', alm: { anaqueles: 60, niveles: 4, productos: 900, keplerDifiere: 0, fantasmas: 0 }, gente: [5, 4], conducta: { errorBase: 0.35, errorPorContador: { c5: 0 } } },
  { id: 'busca', alm: { anaqueles: 10, niveles: 3, productos: 60, keplerDifiere: 0, fantasmas: 0.1 }, gente: [2, 2], conducta: {} },
  { id: 'omite', alm: { anaqueles: 20, niveles: 4, productos: 200, keplerDifiere: 0, fantasmas: 0 }, gente: [3, 3], conducta: { omision: 0.15 } },
  { id: 'piedad', alm: { anaqueles: 60, niveles: 5, productos: 2500, vacios: 0.05, enDos: 0.2, keplerDifiere: 0.1, fantasmas: 0.03 }, gente: [12, 4], conducta: { errorBase: 0.03, omision: 0.01 } },
];

describe('[ICR.13+13.O6.C1] repetir lo que pasó da EL MISMO folio', () => {
  for (const e of ESCENARIOS) {
    it(`escenario «${e.id}»: mismas tareas (llave, estado, ronda, de quién, excluidos), veredictos, finales, acta y alto temprano`, () => {
      const alm = generarAlmacen(`s-${e.id}`, e.alm);
      const gente = personal(...e.gente);
      const piso = correr13mas13(e.id, alm, gente, e.conducta);
      const entradas = entradasDeLaBitacora(piso.bitacora);
      const r = repetir(cfgDe(e.id, alm, gente), entradas);
      expect(r.inconsistencias).toEqual([]);
      expect(loDecidido(r.folio)).toEqual(loDecidido(piso));
    });
  }
});

describe('[ICR.13+13.O6.C1] ⛔ la comparación ve cuando la repetición NO es lo que pasó', () => {
  const alm = generarAlmacen('s-neg', { anaqueles: 20, niveles: 4, productos: 200, keplerDifiere: 0.1, fantasmas: 0.05 });
  const gente = personal(3, 3);
  const piso = correr13mas13('neg', alm, gente, { errorBase: 0.1, omision: 0.05 });
  const entradas = entradasDeLaBitacora(piso.bitacora);
  const cfg = cfgDe('neg', alm, gente);

  it('control: sin tocar nada, sale igual', () => {
    const r = repetir(cfg, entradas);
    expect(r.inconsistencias).toEqual([]);
    expect(loDecidido(r.folio)).toEqual(loDecidido(piso));
  });

  it('sin una captura, el folio que sale es OTRO', () => {
    const i = entradas.findIndex((x) => x.k === 'captura');
    const r = repetir(cfg, [...entradas.slice(0, i), ...entradas.slice(i + 1)]);
    expect(loDecidido(r.folio)).not.toEqual(loDecidido(piso));
  });

  it('sin el último cierre, el anaquel queda abierto y lo que dependía de él se declara', () => {
    const i = entradas.map((x) => x.k).lastIndexOf('cierre');
    const r = repetir(cfg, [...entradas.slice(0, i), ...entradas.slice(i + 1)]);
    expect(r.folio.acta().condiciones[0].cumple).toBe(false);
    expect(r.inconsistencias.length).toBeGreaterThan(0);
  });

  it('una tarea que el modelo no pide se declara, y su recuento también (nada se aplica a ciegas)', () => {
    const extra: Entrada[] = [
      { k: 'tomar', en: 999, ref: 'base-1', llave: 'dirigido|NO-EXISTE', por: 'r1' },
      { k: 'recuento', en: 999, ref: 'base-1', por: 'r1', cantidad: 3 },
    ];
    const r = repetir(cfg, [...entradas, ...extra]);
    expect(r.inconsistencias.map((x) => x.codigo)).toEqual(['TAREA_QUE_EL_MODELO_NO_PIDE', 'TAREA_SIN_TOMAR']);
    expect(loDecidido(r.folio)).toEqual(loDecidido(piso));
  });

  it('regla 5: quien contó el renglón no puede tomar su recuento, aunque la base lo diga', () => {
    // Un contador toma una tarea de su propio renglón: el modelo la niega y queda declarada.
    const i = entradas.findIndex((x) => x.k === 'tomar');
    const tomar = entradas[i] as Extract<Entrada, { k: 'tomar' }>;
    const tarea = piso.todas().find((t) => t.id === tomar.ref)!;
    const quienContó = tarea.excluidos[0];
    expect(quienContó).toBeDefined();
    const mal = [...entradas];
    mal[i] = { ...tomar, por: quienContó };
    const r = repetir(cfg, mal);
    expect(r.inconsistencias[0].codigo).toMatch(/RECONTADOR_YA_LO_CONTO|NO_ES_RECONTADOR|NO_ES_SUPERVISOR/);
  });

  it('una captura fuera del croquis se declara (nunca se suma a un nivel inventado)', () => {
    const r = repetir(cfg, [{ k: 'captura', en: 0, envio: 'x-1', por: 'c1', anaquel: 'NO-HAY', nivel: '9', sku: 'S1', cantidad: 4 }, ...entradas]);
    expect(r.inconsistencias.map((x) => x.codigo)).toEqual(['NIVEL_DESCONOCIDO']);
    expect(loDecidido(r.folio)).toEqual(loDecidido(piso));
  });
});
