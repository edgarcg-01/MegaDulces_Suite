/**
 * `[ICR.13+13.O2→O4]` Un piso simulado para el modelo: un almacén con su VERDAD (qué hay en cada nivel), gente
 * que cuenta con errores sembrados, y un recorrido completo del 13+13 hasta el acta.
 *
 * Es el germen del simulador de O4: hoy maneja el MODELO; O4 le pone enfrente los servicios reales con las
 * mismas acciones. Todo sale de una semilla: el mismo escenario da la misma bitácora dos veces.
 */
import { generadorConSemilla } from '@megadulces/platform-core';
import { Folio1313, Rechazo, type Persona, type Sku } from './modelo';
import type { Parametros13 } from './reglas';

export interface Almacen {
  anaqueles: { id: string; niveles: { nivel: string; productos: Record<Sku, number> }[] }[];
  kepler: Record<Sku, number>;
}

export interface OpcionesAlmacen {
  anaqueles: number;
  niveles: number;
  productos: number;
  /** Proporción de niveles vacíos. */
  vacios?: number;
  /** Proporción de productos que están en DOS anaqueles. */
  enDos?: number;
  /** Proporción de productos donde Kepler difiere de la verdad (diferencia REAL de inventario). */
  keplerDifiere?: number;
  /** Proporción de productos que Kepler tiene y no están en el piso. */
  fantasmas?: number;
  /** `[ICR.13+13.O4]` Piezas mínimas por lugar (1 si falta). Con 10, un error de ±2 a ±9 nunca cabe en la tolerancia ni llega a cero. */
  minimo?: number;
}

export function generarAlmacen(semilla: string, o: OpcionesAlmacen): Almacen {
  const rnd = generadorConSemilla(`${semilla}|almacen`);
  const ent = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const anaqueles: Almacen['anaqueles'] = [];
  for (let a = 0; a < o.anaqueles; a++) {
    const niveles: Almacen["anaqueles"][number]["niveles"] = [];
    for (let n = 0; n < o.niveles; n++) niveles.push({ nivel: String(n + 1), productos: {} as Record<Sku, number> });
    anaqueles.push({ id: `A${String(a + 1).padStart(3, '0')}`, niveles });
  }
  const todos = anaqueles.flatMap((a) => a.niveles.map((n) => ({ a, n })));
  const vacios = new Set<number>();
  for (let i = 0; i < todos.length; i++) if (rnd() < (o.vacios ?? 0.05)) vacios.add(i);
  const llenos = todos.map((_, i) => i).filter((i) => !vacios.has(i));
  const verdad: Record<Sku, number> = {};
  for (let p = 0; p < o.productos; p++) {
    const sku = `P${String(p + 1).padStart(5, '0')}`;
    const lugares = rnd() < (o.enDos ?? 0.2) ? 2 : 1;
    for (let l = 0; l < lugares; l++) {
      const { n } = todos[llenos[ent(0, llenos.length - 1)]];
      const q = ent(o.minimo ?? 1, 60);
      n.productos[sku] = (n.productos[sku] ?? 0) + q;
      verdad[sku] = (verdad[sku] ?? 0) + q;
    }
  }
  const kepler: Record<Sku, number> = {};
  for (const [sku, q] of Object.entries(verdad)) kepler[sku] = rnd() < (o.keplerDifiere ?? 0.1) ? Math.max(0, q + (rnd() < 0.5 ? -1 : 1) * ent(3, 12)) : q;
  const fantasmas = Math.round(o.productos * (o.fantasmas ?? 0.03));
  for (let f = 0; f < fantasmas; f++) kepler[`F${String(f + 1).padStart(5, '0')}`] = ent(1, 20);
  return { anaqueles, kepler };
}

export interface Conducta {
  /** Probabilidad de que un contador anote mal una cantidad (por contador; si falta, `errorBase`). */
  errorPorContador?: Record<Persona, number>;
  errorBase?: number;
  /** Probabilidad de brincarse un producto que sí está (error de completitud). */
  omision?: number;
  /**
   * `[ICR.13+13.O4]` Lo que se teclea en un LUGAR, lo cuente quien lo cuente: `anaquel|nivel|sku` → cantidad
   * (`null` = se lo brinca). Gana sobre el azar. Para escenarios de resultado conocido: qué anaquel le toca a
   * quién lo decide la cola, así que el error se siembra en el lugar y no en la persona.
   */
  fijo?: Record<string, number | null>;
}

/** `[ICR.13+13.O4]` Cómo contesta quien RECUENTA. Sin nada, contesta la verdad física (lo que se mide es el sistema). */
export interface ConductaDeRecuento {
  /**
   * Lo que contesta en una tarea, por su llave con nombres (`dirigido|P00001`, `busqueda|F00001`,
   * `muestra|A001|1|P00001`). Gana sobre la verdad. Es el control negativo del simulador: un recontador que
   * miente tiene que dejar un número final que NO es la verdad.
   */
  miente?: Record<string, number>;
  /** `[ICR.13+13.O7]` Probabilidad de que un recontador se equivoque en un recuento (dirigido, muestra, escalamiento, anaquel). */
  error?: number;
  /** `[ICR.13+13.O7]` Probabilidad de que el supervisor se equivoque en un tercer conteo. */
  errorDelSupervisor?: number;
}

export interface Personal {
  contadores: Persona[];
  recontadores: Persona[];
  supervisores: Persona[];
  firmante: Persona;
}

export function personal(contadores: number, recontadores: number): Personal {
  return {
    contadores: Array.from({ length: contadores }, (_, i) => `c${i + 1}`),
    recontadores: Array.from({ length: recontadores }, (_, i) => `r${i + 1}`),
    supervisores: ['sup1'],
    firmante: 'edgar',
  };
}

/**
 * Corre el 13+13 completo sobre el almacén: conteo → reparto → recuentos → muestra → barrido → búsqueda.
 * Los recontadores cuentan BIEN (la verdad): así lo que se mide es el sistema, no a ellos.
 * No firma: devuelve el folio para que la prueba decida.
 */
/** `[ICR.RD1]` `parametros`: con `PARAMETROS_DIFERENCIAS`, el mismo piso corre el conteo y reconteo de diferencias. */
export function correr13mas13(semilla: string, almacen: Almacen, gente: Personal, conducta: Conducta = {}, parametros?: Parametros13): Folio1313 {
  const rnd = generadorConSemilla(`${semilla}|piso`);
  const folio = new Folio1313({
    folio: `SIM-${semilla}`,
    semilla,
    anaqueles: almacen.anaqueles.map((a) => ({ id: a.id, niveles: a.niveles.map((n) => n.nivel) })),
    kepler: almacen.kepler,
    ...gente,
    ...(parametros ? { parametros } : {}),
  });
  const verdadNivel = new Map<string, Record<Sku, number>>();
  // La verdad, sumada una sola vez: por producto y por (anaquel, producto).
  const verdadPorProducto = new Map<Sku, number>();
  const verdadPorAnaquel = new Map<string, number>();
  for (const a of almacen.anaqueles)
    for (const n of a.niveles) {
      verdadNivel.set(`${a.id}|${n.nivel}`, n.productos);
      for (const [sku, q] of Object.entries(n.productos)) {
        verdadPorProducto.set(sku, (verdadPorProducto.get(sku) ?? 0) + q);
        verdadPorAnaquel.set(`${a.id}|${sku}`, (verdadPorAnaquel.get(`${a.id}|${sku}`) ?? 0) + q);
      }
    }
  const verdadProducto = (sku: Sku) => verdadPorProducto.get(sku) ?? 0;
  const verdadEnAnaquel = (anaquel: string, sku: Sku) => verdadPorAnaquel.get(`${anaquel}|${sku}`) ?? 0;
  /** Dónde se anotó cada producto (lo que el recuento dirigido recorre). */
  const anotadoEn = new Map<Sku, Set<string>>();
  let envio = 0;
  let minuto = 0;
  const contar = (persona: Persona, anaquel: string, nivel: string) => {
    const productos = verdadNivel.get(`${anaquel}|${nivel}`) ?? {};
    const pe = conducta.errorPorContador?.[persona] ?? conducta.errorBase ?? 0;
    let anoto = 0;
    for (const [sku, real] of Object.entries(productos).sort()) {
      if (rnd() < (conducta.omision ?? 0)) continue;
      const q = rnd() < pe ? Math.max(0, real + (rnd() < 0.5 ? -1 : 1) * (2 + Math.floor(rnd() * 8))) : real;
      const id = `e${++envio}`;
      folio.enviar(persona, id, { anaquel, nivel, sku, cantidad: q });
      if (!anotadoEn.has(sku)) anotadoEn.set(sku, new Set());
      anotadoEn.get(sku)!.add(anaquel);
      folio.recibir(id);
      anoto++;
    }
    if (anoto) folio.terminarNivel(persona, anaquel, nivel);
    else folio.declararVacio(persona, anaquel, nivel, true);
  };

  // Conteo: cada contador pide anaquel, cuenta nivel por nivel y cierra; al no haber más, termina.
  const activos = new Set(gente.contadores);
  while (activos.size) {
    for (const c of [...activos]) {
      minuto++;
      let a: string | null;
      try {
        a = folio.pedirAnaquel(c, minuto);
      } catch (e) {
        if (e instanceof Rechazo && e.codigo === 'ALTO_TEMPRANO') continue;
        throw e;
      }
      if (!a) {
        folio.terminarTrabajo(c, minuto);
        activos.delete(c);
        continue;
      }
      const niveles = almacen.anaqueles.find((x) => x.id === a)!.niveles.map((n) => n.nivel);
      for (const n of niveles) contar(c, a, n);
      folio.cerrarAnaquel(c, a, 0, minuto);
    }
    atender();
  }
  // Recuentos hasta que no quede nada.
  for (let vuelta = 0; vuelta < 1000 && folio.pendientes().length; vuelta++) atender();
  return folio;

  function atender() {
    for (const t of folio.pendientes()) {
      // La lista es una foto: una tarea pudo cancelarse mientras se atendía otra (el 2.º error corta la muestra).
      if (folio.estadoDe(t.id) !== 'pendiente') continue;
      minuto++;
      const quien = (t.tipo === 'tercer_conteo' ? gente.supervisores : gente.recontadores).find((p) => !t.excluidos.includes(p));
      if (!quien) throw new Error(`nadie puede hacer ${t.id} (${t.tipo}): todos lo contaron`);
      folio.tomar(quien, t.id);
      if (t.tipo === 'busqueda') folio.buscar(quien, t.id, verdadProducto(t.sku!));
      else if (t.tipo === 'barrido') {
        const vistos: { nivel: string; sku: Sku; cantidad: number }[] = [];
        for (const n of almacen.anaqueles.find((x) => x.id === t.anaquel)!.niveles) for (const [sku, q] of Object.entries(n.productos)) vistos.push({ nivel: n.nivel, sku, cantidad: q });
        folio.barrer(quien, t.id, vistos);
      } else if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo') {
        // El recuento dirigido cuenta el producto en los anaqueles donde se anotó (y así lo pide el anexo).
        const anaqueles = anotadoEn.get(t.sku!) ?? new Set<string>();
        let q = 0;
        for (const a of anaqueles) q += verdadEnAnaquel(a, t.sku!);
        folio.recontar(quien, t.id, q, minuto);
      } else {
        const [anaquel, nivel, sku] = t.renglon!.split('|');
        const q = sku === '∅' ? 0 : (verdadNivel.get(`${anaquel}|${nivel}`) ?? {})[sku] ?? 0;
        folio.recontar(quien, t.id, q, minuto);
      }
    }
  }
}
