/**
 * ⭐ `[ICR.R6b]` **La escala del inventario**: los cuatro casos reales de Yurécuaro (R-1 a R-4) y la escala de La Piedad
 * (L-001), contra los servicios reales. D47: el CI los corre cuando un commit toca el inventario, y frenan el sello.
 *
 * Dos partes:
 *   · SIN BASE, siempre: cada escenario mide lo que dice su testigo (las cifras del 8-dic en La Piedad y las del anexo de
 *     errores de Yurécuaro, §2), y esa revisión se pone en rojo con cada escenario torcido a propósito.
 *   · CONTRA LA BASE, sólo con `SIM13_ESCALA=1` (o `SIM13_SOLO=R-2,L-`): cada escenario de punta a punta, con la revisión
 *     general del catálogo y la cuenta de lo sembrado que llegó al piso.
 *
 * Sin `SIM13_ESCALA` la segunda parte NO se registra: no deja pruebas saltadas que la batería tendría que perdonar. Que no
 * se midió lo dice el job del CI en su resumen, no un `console.log` que vitest no muestra.
 *   SIM13_SALIDA=<archivo>  un renglón JSON por escenario corrido
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`). Todo corre en una base DESECHABLE.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { CASOS_REALES_DE_YURECUARO, ESCALA_DE_LA_PIEDAD, catalogo, escenariosDeEscala, lugaresDe, marcaDe, seleccionar, type Entrada } from './catalogo-de-escenarios.arnes-it';
import { explicar, renglonDe, revisar } from './revision-del-catalogo.arnes-it';
import { correrEscenario, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const escala = escenariosDeEscala();
const una = (id: string): Entrada => {
  const e = escala.find((x) => x.id === id);
  if (!e) throw new Error(`la escala no tiene ${id}`);
  return e;
};
/** Una caja de Milky Way trae 20 paquetes (anexo de Yurécuaro: 19 paquetes como cajas, unas 3,600 piezas de más). */
const PAQUETES_POR_CAJA = 20;

/**
 * Por qué el escenario armado NO es el de su testigo. Vacío = lo es. Las cifras salen del testigo (`ESCALA_DE_LA_PIEDAD`,
 * `CASOS_REALES_DE_YURECUARO`), nunca de contar lo que el propio escenario sembró.
 */
function contraSuTestigo(id: string, esc: Escenario): string[] {
  const p: string[] = [];
  const lugares = lugaresDe(esc.almacen);
  const piezasDe = new Map(lugares.map((l) => [l.lugar, l.piezas]));
  const fijo = esc.conducta?.fijo ?? {};
  const cajas = esc.enCajasEn ?? {};
  const distintos = (ls: string[]) => new Set(ls.map((l) => l.split('|')[2])).size;
  const C = CASOS_REALES_DE_YURECUARO;
  switch (id) {
    case 'L-001': {
      const T = ESCALA_DE_LA_PIEDAD;
      if (esc.almacen.anaqueles.length !== T.anaqueles) p.push(`${esc.almacen.anaqueles.length} anaqueles, el 8-dic fueron ${T.anaqueles}`);
      if (Math.abs(lugares.length - T.renglones) > T.renglones * 0.03) p.push(`${lugares.length} renglones, el 8-dic fueron ${T.renglones} (±3 %)`);
      const personas = esc.contadores + esc.recontadores + (esc.supervisores ?? 1);
      if (personas !== T.personas) p.push(`${personas} personas, el 8-dic fueron ${T.personas}`);
      const enCajas = Object.keys(cajas);
      if (enCajas.length !== T.enOtraUnidad) p.push(`${enCajas.length} renglones en cajas, el 8-dic fueron ${T.enOtraUnidad}`);
      for (const l of enCajas) {
        const q = piezasDe.get(l);
        if (q === undefined) p.push(`en cajas en ${l}, que el piso no tiene`);
        else if (q % cajas[l] !== 0 || fijo[l] !== q) p.push(`${l}: ${q} piezas no son cajas de ${cajas[l]}, o no se teclea lo que hay (${String(fijo[l])})`);
      }
      break;
    }
    case 'R-1': {
      const ls = esc.fallas?.cajaContraPaquete ?? [];
      if (ls.length !== C.caja_contra_paquete || distintos(ls) !== C.caja_contra_paquete) p.push(`${ls.length} lugares (${distintos(ls)} productos) con paquetes como cajas; en Yurécuaro fueron ${C.caja_contra_paquete} productos`);
      for (const l of ls) {
        const q = piezasDe.get(l);
        const caja = cajas[l];
        const porPaquete = caja / PAQUETES_POR_CAJA;
        if (q === undefined) p.push(`paquetes como cajas en ${l}, que el piso no tiene`);
        else if (!Number.isInteger(porPaquete) || q % porPaquete !== 0 || fijo[l] !== (q / porPaquete) * caja) p.push(`${l}: ${q} piezas en paquetes de ${porPaquete}; se teclea ${String(fijo[l])} con cajas de ${caja}`);
      }
      break;
    }
    case 'R-2': {
      const nulos = Object.entries(fijo).filter(([, q]) => q === null).map(([l]) => l);
      const n = distintos(nulos);
      const porNivel = Math.max(...esc.almacen.anaqueles.flatMap((a) => a.niveles.map((nv) => Object.keys(nv.productos).length)));
      if (n < C.anaquel_a_medias || n >= C.anaquel_a_medias + porNivel) p.push(`${n} productos sin contar; en Yurécuaro fueron ${C.anaquel_a_medias} (se deja un nivel entero: hasta ${porNivel} de más)`);
      for (const nivel of new Set(nulos.map((l) => l.split('|').slice(0, 2).join('|')))) {
        const [an, nv] = nivel.split('|');
        const a = esc.almacen.anaqueles.find((x) => x.id === an);
        const niveles = a?.niveles ?? [];
        if (Number(nv) <= Math.ceil(niveles.length / 2)) p.push(`${nivel} no es de la mitad de arriba`);
        const resto = Object.keys(niveles.find((x) => x.nivel === nv)?.productos ?? {}).filter((s) => fijo[`${nivel}|${s}`] !== null);
        if (resto.length) p.push(`${nivel} quedó contado a medias: ${resto.join(', ')}`);
      }
      break;
    }
    case 'R-3': {
      const todos = Object.entries(esc.fallas?.tambienEn ?? {}).flatMap(([nivel, xs]) => xs.map((x) => ({ nivel, ...x })));
      if (todos.length !== C.en_dos_anaqueles || new Set(todos.map((x) => x.sku)).size !== C.en_dos_anaqueles) p.push(`${todos.length} anotaciones de más; en Yurécuaro fueron ${C.en_dos_anaqueles} productos`);
      for (const x of todos) {
        const [an, nv] = x.nivel.split('|');
        const nivel = esc.almacen.anaqueles.find((a) => a.id === an)?.niveles.find((y) => y.nivel === nv);
        if (!nivel || !Object.keys(nivel.productos).length) p.push(`${x.sku} anotado en ${x.nivel}, que no existe o está vacío`);
        else if (x.sku in nivel.productos) p.push(`${x.sku} anotado en ${x.nivel}, donde SÍ está: eso no es anotarlo de más`);
        const suyo = lugares.find((l) => l.sku === x.sku);
        if (!suyo || suyo.anaquel === an || suyo.piezas !== x.cantidad) p.push(`${x.sku}: se anota ${x.cantidad} en ${x.nivel}; su lugar es ${suyo?.lugar ?? 'ninguno'} con ${String(suyo?.piezas)}`);
      }
      break;
    }
    case 'R-4': {
      const rep = esc.fallas?.repetidas ?? {};
      const ls = Object.keys(rep);
      if (ls.length !== C.capturado_dos_veces || distintos(ls) !== C.capturado_dos_veces) p.push(`${ls.length} lugares capturados dos veces; en Yurécuaro fueron ${C.capturado_dos_veces} productos`);
      for (const l of ls) if (!piezasDe.has(l) || rep[l] !== 1) p.push(`${l}: se repite ${rep[l]} vez/veces en un lugar que ${piezasDe.has(l) ? 'sí' : 'NO'} existe`);
      break;
    }
    default:
      p.push(`${id} no tiene testigo`);
  }
  return p;
}

/** Cada escenario torcido a propósito: le quita UNA pieza de lo que su testigo exige. */
const TORCIDOS: Record<string, (esc: Escenario) => Escenario> = {
  'L-001': (esc) => {
    const [quitar, ...resto] = Object.keys(esc.enCajasEn ?? {});
    void quitar;
    return { ...esc, enCajasEn: Object.fromEntries(resto.map((l) => [l, esc.enCajasEn![l]])) };
  },
  'R-1': (esc) => ({ ...esc, fallas: { ...esc.fallas, cajaContraPaquete: (esc.fallas?.cajaContraPaquete ?? []).slice(1) } }),
  'R-2': (esc) => {
    const primero = Object.entries(esc.conducta?.fijo ?? {}).find(([, q]) => q === null)![0];
    return { ...esc, conducta: { ...esc.conducta, fijo: { ...esc.conducta?.fijo, [primero]: 5 } } };
  },
  'R-3': (esc) => {
    const [nivel, xs] = Object.entries(esc.fallas?.tambienEn ?? {})[0];
    return { ...esc, fallas: { ...esc.fallas, tambienEn: { ...esc.fallas?.tambienEn, [nivel]: xs.slice(1) } } };
  },
  'R-4': (esc) => ({ ...esc, fallas: { ...esc.fallas, repetidas: Object.fromEntries(Object.entries(esc.fallas?.repetidas ?? {}).slice(1)) } }),
};

describe('[ICR.R6b] la escala del inventario, sin base: cada escenario es el de su testigo', () => {
  it('son los cuatro casos reales de Yurécuaro y la escala de La Piedad, todos de la corrida «escala»', () => {
    expect(escala.map((e) => `${e.id} ${e.familia} ${e.corrida}`)).toEqual(['R-1 R escala', 'R-2 R escala', 'R-3 R escala', 'R-4 R escala', 'L-001 L escala']);
  });

  it('ningún ID ni ninguna marca choca con el catálogo, y armar dos veces da lo mismo', () => {
    const todas = [...catalogo(), ...escala];
    expect(new Set(todas.map((e) => e.id)).size).toBe(todas.length);
    const marcas = todas.map((e) => marcaDe(e.id, e.semilla));
    expect(new Set(marcas).size).toBe(marcas.length);
    expect(escala.filter((e) => JSON.stringify(e.armar()) !== JSON.stringify(e.armar())).map((e) => e.id)).toEqual([]);
  });

  for (const e of escala)
    it(`${e.id} mide lo que dice su testigo`, () => {
      expect(contraSuTestigo(e.id, e.armar())).toEqual([]);
    });

  it('la revisión contra el testigo se pone en rojo con cada escenario torcido a propósito', () => {
    const pasanTorcidos = escala.filter((e) => contraSuTestigo(e.id, TORCIDOS[e.id](e.armar())).length === 0).map((e) => e.id);
    expect(pasanTorcidos).toEqual([]);
    expect(contraSuTestigo('X-9', una('R-4').armar())).toEqual(['X-9 no tiene testigo']);
  });
});

// ── Contra la base: sólo si se pide ───────────────────────────────────────────────────────────────────────────────
const URL = process.env.TP_IT_DB ?? '';
const pedidas = process.env.SIM13_SOLO ? seleccionar(escala, { solo: process.env.SIM13_SOLO }) : process.env.SIM13_ESCALA === '1' ? escala : [];
const SALIDA = process.env.SIM13_SALIDA;

/** Lo sembrado que tiene que llegar al piso, aceptado, por escenario: el intento y cuántas veces (de su testigo). */
const LLEGA: Record<string, { intento: string; veces: number }> = {
  'L-001': { intento: 'en cajas|', veces: ESCALA_DE_LA_PIEDAD.enOtraUnidad },
  'R-1': { intento: 'caja contra paquete|', veces: CASOS_REALES_DE_YURECUARO.caja_contra_paquete },
  'R-3': { intento: 'anotado también en|', veces: CASOS_REALES_DE_YURECUARO.en_dos_anaqueles },
  'R-4': { intento: 'captura repetida|', veces: CASOS_REALES_DE_YURECUARO.capturado_dos_veces },
};
/**
 * `[ICR.R6b]` (D49, firmada el 2026-12-16) Lo que R-2 DEBERÍA dar y hoy no da: en Yurécuaro el anaquel quedó a medias y
 * los productos de los niveles sin contar se quedaron cortos. El método hoy lo admite como «lugar sin anotar» (D-O4-2);
 * esta prueba dice lo que se espera, está en rojo y declarada como deuda (`parte: "R-"`) hasta que el método lo cierre.
 */
const R2_DEBE = 'R-2 · debe: ningún producto del anaquel a medias se queda corto por un lugar que nadie anotó';
/** R-2 no deja intento: lo que llega al piso son los niveles declarados vacíos al cerrar. */
const aceptados = (r: ResultadoDelPiso, prefijo: string) => r.intentos.filter((i) => i.que.startsWith(prefijo) && i.codigo === null).length;

if (pedidas.length) {
  const suite = baseRealDisponible('la escala del inventario no corre', '[ICR.R6b]').medir ? describe : describe.skip;
  suite('[ICR.R6b] la escala del inventario, contra los servicios reales', () => {
    let bd: BaseDesechable;
    beforeAll(async () => {
      bd = await crearBaseDesechable(URL, 'escala');
      if (SALIDA) writeFileSync(SALIDA, '');
    }, 120_000);
    afterAll(async () => {
      await bd?.destruir();
    }, 120_000);

    const corridas = new Map<string, { esc: Escenario; r: ResultadoDelPiso }>();
    for (const e of pedidas)
      it(`${e.id} · ${e.titulo}`, async () => {
        const esc = e.armar();
        const r = await correrEscenario(bd.knex, esc);
        corridas.set(e.id, { esc, r });
        const rev = revisar(e, esc, r);
        const problemas = [...rev.problemas];
        const llega = LLEGA[e.id];
        if (llega && aceptados(r, llega.intento) !== llega.veces) problemas.push(`llegaron al piso ${aceptados(r, llega.intento)} «${llega.intento.slice(0, -1)}» aceptados; el testigo dice ${llega.veces}`);
        if (SALIDA) appendFileSync(SALIDA, `${JSON.stringify({ ...renglonDe(e, esc, r, rev), pasa: problemas.length === 0, problemas })}\n`);
        expect(problemas, `${e.id} (semilla ${e.semilla})`).toEqual([]);
      }, e.familia === 'L' ? 3_600_000 : 1_800_000);

    if (pedidas.some((e) => e.id === 'R-2'))
      it(R2_DEBE, () => {
        const c = corridas.get('R-2');
        expect(c, 'R-2 no llegó a correr').toBeDefined();
        const cortos = explicar(c!.esc, c!.r).filter((d) => d.causa === 'lugar_sin_anotar').map((d) => d.sku);
        expect(cortos, `${cortos.length} productos cortos por un lugar que nadie anotó`).toEqual([]);
      });
  });
}
