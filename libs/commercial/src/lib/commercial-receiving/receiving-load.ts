/**
 * `[PQ.190]` R1 — **De qué embarque es cada caja de una carga** (anexo T §10.9, DT23 y DT25 firmadas por Edgar el
 * 2026-12-15).
 *
 * Una carga son los vales de traspaso abiertos del mismo origen y el mismo destino: se reciben juntos (94 % de las
 * recepciones 08→07) y la persona los cuenta como uno solo. Cada vale conserva su cierre y su recepción en Kepler, así
 * que al terminar de contar alguien tiene que decir de cuál es cada caja. Lo dice esta regla, que es pura.
 *
 * **Se acomoda TODO al terminar, no lectura por lectura.** Mientras se cuenta, cada lectura queda en un vale provisional
 * que nadie ve. Al terminar se parte de cero con todas: así el resultado no depende del orden en que se escaneó, de lo
 * que se deshizo ni de quién contó, y volver a terminar sin leer nada más no mueve nada.
 *
 * Las reglas, en orden:
 *  1. **Un embarque llegó si se leyó algo que sólo en él cabe.** Los que llegaron se llenan primero, el más viejo antes
 *     (DT23). Es lo que impide que un embarque que no llegó «reciba» cajas sólo porque comparte un producto con otro que
 *     sí llegó: nacería con todo lo demás faltante, que es lo que DT25 prohíbe.
 *  2. Lo que ya no cabe en ellos dice que llegó otro: el que con eso queda completo y, si ninguno, el más viejo. Se vuelve
 *     a acomodar con él. (De 227 cargas reales con un embarque quitado, en una sólo esta preferencia acierta cuál faltó.)
 *  3. Dentro de un embarque, cada lectura va al renglón más chico donde quepa entera (la caja y la pieza del mismo
 *     producto pueden venir en renglones distintos: 41 casos en 29 embarques).
 *  4. Una lectura de varias iguales se parte entre embarques por empaques enteros.
 *  5. Lo que sobra se queda en un embarque que llegó: no hace llegar a otro.
 *  6. Lo que ningún embarque trae es sobrante y tampoco hace llegar a nadie.
 */

/** Un renglón de un vale: lo embarcado de un producto, en la unidad del renglón (`kdm2.c11`). */
export interface RenglonDeCarga {
  id: string;
  sku: string;
  esperado: number;
}

/** Un vale de la carga. Se pasan del más viejo al más nuevo: ese orden es el de DT23. */
export interface ValeDeCarga {
  id: string;
  renglones: RenglonDeCarga[];
}

/** Una lectura viva de la carga, entera aunque esté partida en varios renglones. */
export interface LecturaDeCarga {
  id: string;
  sku: string;
  /** El vale donde está hoy (el primero, si está partida). */
  vale: string;
  /** Cuántas de lo escaneado. */
  unidades: number;
  /** Cuántas unidades del renglón suma UNA en ese vale; `null` si ahí no puede ir (sin factor, o capturada en otro vale). */
  factorEn: (vale: string) => number | null;
}

/** Cuántas de una lectura van a un renglón. `renglon: null` es un sobrante: usa (o abre) el suyo en ese vale. */
export interface ParteDeLectura {
  lectura: string;
  vale: string;
  renglon: string | null;
  unidades: number;
}

export interface CargaAcomodada {
  partes: ParteDeLectura[];
  /** Los vales con algo suyo contado. Los demás no llegaron: no se cierran (DT25). */
  llegaron: Set<string>;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const clave = (sku: string): string => String(sku ?? '').trim().toUpperCase();

/** Cuántas de `quedan` caben en lo pendiente: empaques enteros, o la cantidad exacta si se cuenta en la unidad del renglón. */
function caben(pendiente: number, factor: number, quedan: number): number {
  if (pendiente <= 0) return 0;
  if (factor === 1) return Math.min(pendiente, quedan);
  return Math.min(Math.floor(r3(pendiente) / factor + 1e-9), Math.floor(quedan + 1e-9));
}

/** Llena los vales de `orden` con las lecturas de productos que alguno trae. Devuelve también lo que quedó pendiente por renglón. */
function llenar(
  orden: ValeDeCarga[], llegaron: ReadonlySet<string>, lecturas: LecturaDeCarga[],
): { partes: ParteDeLectura[]; pendiente: Map<string, number> } {
  const pendiente = new Map<string, number>();
  for (const v of orden) for (const r of v.renglones) pendiente.set(r.id, r.esperado);
  const partes = new Map<string, ParteDeLectura>();
  const poner = (l: LecturaDeCarga, vale: string, renglon: string, n: number, factor: number): void => {
    const k = `${l.id}|${renglon}`;
    const p = partes.get(k);
    if (p) p.unidades = r3(p.unidades + n);
    else partes.set(k, { lectura: l.id, vale, renglon, unidades: r3(n) });
    pendiente.set(renglon, r3((pendiente.get(renglon) ?? 0) - n * factor));
  };
  const suyos = (v: ValeDeCarga, sku: string): RenglonDeCarga[] => v.renglones.filter((r) => clave(r.sku) === sku && r.esperado > 0);
  const dondeCabe = (l: LecturaDeCarga) => orden
    .map((v) => ({ v, renglones: suyos(v, clave(l.sku)), factor: l.factorEn(v.id) }))
    .filter((c): c is typeof c & { factor: number } => c.renglones.length > 0 && c.factor != null && c.factor > 0);

  // Primero la que sólo cabe en un vale: si otra ocupa su lugar, ya no tiene a dónde ir. Luego la presentación más grande:
  // si la pieza ocupa el renglón de la caja, la caja ya no cabe.
  const enOrden = lecturas
    .map((l, i) => { const candidatos = dondeCabe(l); return { l, i, candidatos, f: Math.max(0, ...candidatos.map((c) => c.factor)) }; })
    .sort((a, b) => Number(a.candidatos.length > 1) - Number(b.candidatos.length > 1) || b.f - a.f || b.l.unidades - a.l.unidades || a.i - b.i);
  for (const { l, candidatos } of enOrden) {
    let quedan = l.unidades;
    for (const c of candidatos) {
      while (quedan > 0) {
        const cabe = c.renglones
          .map((r) => ({ r, n: caben(pendiente.get(r.id) ?? 0, c.factor, quedan), p: pendiente.get(r.id) ?? 0 }))
          .filter((x) => x.n > 0)
          .sort((a, b) => a.p - b.p)[0];
        if (!cabe) break;
        poner(l, c.v.id, cabe.r.id, cabe.n, c.factor);
        quedan = r3(quedan - cabe.n);
      }
    }
    if (quedan <= 0) continue;
    if (!candidatos.length) {
      // Ningún vale sabe pasarla a su unidad (el embarque cambió en Kepler después de leerla): no se pierde, se queda donde está.
      partes.set(`${l.id}|`, { lectura: l.id, vale: l.vale, renglon: null, unidades: quedan });
      continue;
    }
    // Lo que no cupo entero en ninguno. Primero en uno que llegó, para que lo que sobra no haga llegar a otro.
    const yaLlegados = candidatos.filter((c) => llegaron.has(c.v.id));
    const destino = yaLlegados.length ? yaLlegados : candidatos;
    const planos = destino.flatMap((c) => c.renglones.map((r) => ({ c, r })));
    while (quedan > 0) {
      // Mientras quede un renglón corto, de una en una: un empaque que rebasa por poco cubre lo que faltaba.
      const corto = planos.find((x) => (pendiente.get(x.r.id) ?? 0) > 0);
      const n = corto ? Math.min(1, quedan) : quedan;
      const x = corto ?? planos[0];
      poner(l, x.c.v.id, x.r.id, n, x.c.factor);
      quedan = r3(quedan - n);
    }
  }
  return { partes: [...partes.values()], pendiente };
}

/** De qué embarque es cada lectura de la carga, y qué embarques llegaron. `vales` y `lecturas`, de lo más viejo a lo más nuevo. */
export function acomodarCarga(vales: ValeDeCarga[], lecturas: LecturaDeCarga[]): CargaAcomodada {
  const quienTrae = new Map<string, string[]>();
  for (const v of vales)
    for (const sku of new Set(v.renglones.filter((r) => r.esperado > 0).map((r) => clave(r.sku))))
      quienTrae.set(sku, [...(quienTrae.get(sku) ?? []), v.id]);

  const propias: LecturaDeCarga[] = [];
  const sobrantes: LecturaDeCarga[] = [];
  for (const l of lecturas) (quienTrae.has(clave(l.sku)) ? propias : sobrantes).push(l);

  const llegaron = new Set<string>();
  for (const l of propias) {
    const quienes = quienTrae.get(clave(l.sku)) ?? [];
    const caben = quienes.filter((v) => (l.factorEn(v) ?? 0) > 0);
    if (quienes.length === 1) llegaron.add(quienes[0]);
    else if (caben.length === 1) llegaron.add(caben[0]);
  }

  /** Con los que llegaron por delante, luego `primero` (si se da) y al final los demás. */
  const intento = (primero?: ValeDeCarga): ReturnType<typeof llenar> => {
    const antes = vales.filter((v) => llegaron.has(v.id));
    const despues = vales.filter((v) => !llegaron.has(v.id) && v !== primero);
    return llenar([...antes, ...(primero ? [primero] : []), ...despues], llegaron, propias);
  };
  let partes: ParteDeLectura[];
  for (;;) {
    partes = intento().partes;
    const conAlgo = new Set(partes.filter((p) => p.renglon != null).map((p) => p.vale));
    const masViejo = vales.find((v) => !llegaron.has(v.id) && conAlgo.has(v.id));
    if (!masViejo) break;
    const completo = vales.find((v) => {
      if (llegaron.has(v.id) || !v.renglones.some((r) => r.esperado > 0)) return false;
      const { pendiente } = intento(v);
      return v.renglones.every((r) => (pendiente.get(r.id) ?? 0) <= 0);
    });
    llegaron.add((completo ?? masViejo).id);
  }

  // Un sobrante se queda donde está si ese vale llegó; si no, va con uno que sí. Sin ninguno, no se mueve.
  const primero = vales.find((v) => llegaron.has(v.id))?.id;
  for (const l of sobrantes)
    partes.push({ lectura: l.id, vale: llegaron.has(l.vale) ? l.vale : (primero ?? l.vale), renglon: null, unidades: l.unidades });
  return { partes, llegaron };
}

/** ¿El vale llegó? Tiene contado algo de lo que él trae. Un sobrante solo no cuenta (DT25). */
export function valeLlego(renglones: ReadonlyArray<{ esperado: number; recibido: number }>): boolean {
  return renglones.some((r) => r.esperado > 0 && r.recibido > 0);
}

/** Un renglón ya acomodado, para sacar las diferencias. */
export interface RenglonContado {
  sku: string;
  nombre: string | null;
  /** La unidad en que se cuenta (`kdm2.c11`, o la base de la ficha en un sobrante). */
  unidad: string | null;
  esperado: number;
  recibido: number;
  /** Con qué presentaciones se embarcó y cuántas unidades del renglón trae cada una, para decir «2 de 5 cajas». */
  empaques: Array<{ unidad: string; factor: number }>;
  /** DT18: el embarque y la ficha no dicen lo mismo de una presentación que se leyó. */
  discrepa: boolean;
  /** El folio del embarque. */
  embarque: string;
}

export interface DiferenciaContada {
  sku: string;
  nombre: string | null;
  tipo: 'faltante' | 'sobrante';
  unidad: string | null;
  esperado: number;
  contado: number;
  empaque: { unidad: string; factor: number } | null;
  discrepa: boolean;
  /** Los que lo traen: vacío en un producto que no venía en ninguno. */
  embarques: string[];
}

/** Los renglones con algo, juntos por producto y unidad: es como los ve quien contó. */
function porProducto(renglones: RenglonContado[]): Map<string, RenglonContado[]> {
  const grupos = new Map<string, RenglonContado[]>();
  for (const r of renglones) {
    if (r.esperado === 0 && r.recibido === 0) continue;
    const k = `${clave(r.sku)}|${clave(r.unidad ?? '')}`;
    grupos.set(k, [...(grupos.get(k) ?? []), r]);
  }
  return grupos;
}

const porNombre = (a: { sku: string; nombre: string | null }, b: { sku: string; nombre: string | null }): number =>
  String(a.nombre ?? a.sku).localeCompare(String(b.nombre ?? b.sku), 'es');

/**
 * Lo contado contra lo embarcado, por producto y unidad, sumando los vales que llegaron: es como lo ve quien contó, que
 * no sabe de qué embarque era cada caja. `iguales` son los productos que cuadraron. Faltantes primero.
 */
export function diferenciasDeCarga(renglones: RenglonContado[]): { diferencias: DiferenciaContada[]; iguales: number } {
  const grupos = porProducto(renglones);
  const diferencias: DiferenciaContada[] = [];
  let iguales = 0;
  for (const g of grupos.values()) {
    const esperado = r3(g.reduce((a, r) => a + r.esperado, 0));
    const contado = r3(g.reduce((a, r) => a + r.recibido, 0));
    if (esperado === contado) { iguales++; continue; }
    // El empaque sólo si es uno y las dos cantidades salen enteras en él: «2 de 5 cajas», no «2.3 de 5».
    const empaques = new Map(g.flatMap((r) => r.empaques).map((e) => [`${clave(e.unidad)}|${e.factor}`, e]));
    const e = empaques.size === 1 ? [...empaques.values()][0] : null;
    const entero = (n: number): boolean => !!e && Number.isInteger(r3(n / e.factor));
    diferencias.push({
      sku: g[0].sku,
      nombre: g.find((r) => r.nombre)?.nombre ?? null,
      tipo: contado < esperado ? 'faltante' : 'sobrante',
      unidad: g[0].unidad,
      esperado,
      contado,
      empaque: e && entero(esperado) && entero(contado) ? { unidad: e.unidad, factor: e.factor } : null,
      discrepa: g.some((r) => r.discrepa),
      embarques: [...new Set(g.filter((r) => r.esperado > 0).map((r) => r.embarque))].sort(),
    });
  }
  const orden = (d: DiferenciaContada): number => (d.tipo === 'faltante' ? 0 : 1);
  diferencias.sort((a, b) => orden(a) - orden(b) || porNombre(a, b));
  return { diferencias, iguales };
}

/** Un producto que le sobra a un embarque y le falta a otro. */
export interface CruceContado {
  sku: string;
  nombre: string | null;
  unidad: string | null;
  embarques: Array<{ embarque: string; esperado: number; contado: number }>;
}

/**
 * Los productos con algo de más en un embarque y de menos en otro. `diferenciasDeCarga` los suma y puede decir que cuadran;
 * el cierre es por vale y reclama lo que le falta al segundo, así que hay que enseñarlo antes. Sólo pasa con un producto que
 * viene en dos embarques y una caja que no cabe entera en lo que le faltaba a uno.
 */
export function crucesDeCarga(renglones: RenglonContado[]): CruceContado[] {
  const cruces: CruceContado[] = [];
  for (const g of porProducto(renglones).values()) {
    const embarques = new Map<string, { embarque: string; esperado: number; contado: number }>();
    for (const r of g) {
      const e = embarques.get(r.embarque) ?? { embarque: r.embarque, esperado: 0, contado: 0 };
      e.esperado = r3(e.esperado + r.esperado);
      e.contado = r3(e.contado + r.recibido);
      embarques.set(r.embarque, e);
    }
    const distintos = [...embarques.values()].filter((e) => e.contado !== e.esperado);
    if (!distintos.some((e) => e.contado > e.esperado) || !distintos.some((e) => e.contado < e.esperado)) continue;
    cruces.push({ sku: g[0].sku, nombre: g.find((r) => r.nombre)?.nombre ?? null, unidad: g[0].unidad, embarques: distintos });
  }
  return cruces.sort(porNombre);
}
