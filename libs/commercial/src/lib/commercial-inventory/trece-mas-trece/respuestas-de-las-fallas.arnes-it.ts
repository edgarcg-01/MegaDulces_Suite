/**
 * ⭐⭐ `[ICR.13+13.O7]` **La revisión particular de cada falla simple: qué hizo el 13+13 con ESA falla.**
 *
 * La revisión general dice si el piso quedó sano. Ésta dice, falla por falla, cuál de las cuatro respuestas dio el
 * sistema —la tabla que pide O9—, y la fija con lo que se midió:
 *
 *   frena      el servicio rechaza la acción con un código (o la reconoce repetida y no la cuenta dos veces)
 *   corrige    la acción entra y el método la arregla: recuento dirigido, búsqueda, tercer conteo, barrido
 *   avisa      el piso no termina y el acta dice por qué
 *   no_cubre   el número final queda mal, o entra algo que la regla prohíbe, y nada lo señala
 *
 * `hoy` fija lo MEDIDO. Donde lo medido no es lo que la especificación pide, `debe` fija lo pedido: esa prueba
 * está en rojo, declarada en `scripts/check-pruebas-del-inventario.deuda.json` con quién la saca. Cuando el
 * servidor se arregle, `debe` pasa a verde, `hoy` a rojo, y el trinquete de la compuerta obliga a actualizar las dos.
 *
 * ⛔ Cada `hoy` se corre también contra el piso SIN la falla (los controles F-00 y F-00b) y tiene que dar rojo:
 * una revisión que pasa sin su falla no revisa nada (regla 12).
 * ⛔ No es código de producción: sólo lo importan specs.
 */
import { lugaresDe } from './catalogo-de-escenarios.arnes-it';
import { explicar, type DefectoConocido, type Revision } from './revision-del-catalogo.arnes-it';
import type { Escenario, Intento, ResultadoDelPiso, TareaLeida } from './simulador-de-piso.arnes-it';

export type Respuesta = 'control' | 'frena' | 'corrige' | 'avisa' | 'no_cubre';

export interface Vista {
  esc: Escenario;
  r: ResultadoDelPiso;
  /** Los defectos declarados que la revisión general contó en este escenario. */
  conocidos: Revision['conocidos'];
}

export interface Particular {
  /** La respuesta MEDIDA. */
  respuesta: Respuesta;
  /** Por dónde: el código del freno, la tarea que corrigió, la condición del acta que avisa. */
  por: string;
  /** Por qué lo que pasó NO es lo que se fijó. Vacío = es lo que se fijó. */
  hoy(v: Vista): string[];
  /** Sólo donde lo de hoy no es lo que la especificación pide. */
  debe?: { hallazgo: DefectoConocido; pide: string; revisar(v: Vista): string[] };
}

// ── Lecturas del resultado ──────────────────────────────────────────────────────────────────────────────────────

type Exige = (ok: boolean, falta: string) => void;
const revisa = (f: (x: Exige) => void): string[] => {
  const p: string[] = [];
  f((ok, falta) => {
    if (!ok) p.push(falta);
  });
  return p;
};
const tarea = (v: Vista, llave: string): TareaLeida | undefined => v.r.tareas.find((t) => t.llave === llave);
const deTipo = (v: Vista, tipo: string): TareaLeida[] => v.r.tareas.filter((t) => t.tipo === tipo);
const delProducto = (v: Vista, sku: string): TareaLeida[] => v.r.tareas.filter((t) => ['dirigido', 'tercer_conteo', 'busqueda'].includes(t.tipo) && t.llave.split('|')[1] === sku);
const verdad = (v: Vista, sku: string): number => v.r.verdad[sku] ?? 0;
const final = (v: Vista, sku: string): number | null => v.r.finales[sku] ?? null;
const intentos = (v: Vista, prefijo: string): Intento[] => v.r.intentos.filter((i) => i.que.startsWith(prefijo));
const condicion = (v: Vista, n: number) => v.r.acta.condiciones.find((c) => c.numero === n);
const anaquelesBarridos = (v: Vista): string[] => deTipo(v, 'barrido').map((t) => t.llave.split('|')[1]);
const fuera = (v: Vista): string[] => explicar(v.esc, v.r).map((d) => d.sku).sort();
const piezasEn = (v: Vista, lugar: string): number => lugaresDe(v.esc.almacen).find((l) => l.lugar === lugar)?.piezas ?? NaN;
const P = (...n: number[]): string[] => n.map((k) => `P${String(k).padStart(5, '0')}`);
/** ¿Alguien anotó ese lugar en el primer conteo? (lo que el servidor aceptó) */
const seAnoto = (v: Vista, lugar: string): boolean => v.r.contexto.envios.some((e) => !e.rechazo && `${e.anaquel}|${e.nivel}|${e.sku}` === lugar);

/** `[ICR.R2d]` ¿Alguien anotó ese producto en el primer conteo, en cualquier lugar? */
const seAnotoElProducto = (v: Vista, sku: string): boolean => v.r.contexto.envios.some((e) => !e.rechazo && e.sku === sku);

/** La tarea existe, se hizo y quien la hizo contó la verdad. */
function corrigio(v: Vista, x: Exige, llave: string): void {
  const t = tarea(v, llave);
  const sku = llave.split('|')[1];
  x(!!t, `no se abrió «${llave}»`);
  if (!t) return;
  x(t.estado === 'hecha', `«${llave}» quedó ${String(t.estado)}`);
  x(t.cantidad === verdad(v, sku), `«${llave}» contó ${String(t.cantidad)} y la verdad es ${verdad(v, sku)}`);
  x(final(v, sku) === verdad(v, sku), `${sku} terminó en ${String(final(v, sku))} y la verdad es ${verdad(v, sku)}`);
}
const todoEnSuVerdad = (v: Vista, x: Exige): void => x(fuera(v).length === 0, `no todo terminó en su verdad: ${fuera(v).join(', ')}`);
const soloFuera = (v: Vista, x: Exige, skus: string[]): void => x(fuera(v).join(',') === [...skus].sort().join(','), `fuera de su verdad: ${fuera(v).join(', ') || 'ninguno'}; se fijó ${skus.join(', ') || 'ninguno'}`);
const sinTareas = (v: Vista, x: Exige, sku: string): void => x(delProducto(v, sku).length === 0, `${sku} tiene tareas (${delProducto(v, sku).map((t) => t.llave).join(', ')}) y se fijó que no`);

/** Exactamente `cuantos` intentos con ese prefijo, todos contestados igual. `codigo: null` = aceptado. */
function seIntento(v: Vista, x: Exige, prefijo: string, cuantos: number, codigo: string | null, extra?: (i: Intento) => string | null): void {
  const is = intentos(v, prefijo);
  x(is.length === cuantos, `«${prefijo.replace(/[| ]+$/, '')}»: ${is.length} intento(s), se fijaron ${cuantos}`);
  for (const i of is) {
    x(i.codigo === codigo, `«${i.que}» → ${i.status ?? ''} ${i.codigo ?? 'aceptado'}; se fijó ${codigo ?? 'aceptado'}`);
    if (codigo !== null) x(i.status === 409, `«${i.que}» → ${String(i.status)}; se fijó 409`);
    const e = extra?.(i);
    if (e) x(false, e);
  }
}

/**
 * La misma falla sembrada en los dos anaqueles (F-04, F-05, F-22): el barrido cae en uno solo. Devuelve cuál de
 * los dos lugares vio el barrido y cuál no. Si el barrido no cayó en exactamente uno, el escenario no mide.
 */
function vistoYNoVisto<T extends { lugar: string }>(v: Vista, x: Exige, pares: [T, T]): { visto: T; noVisto: T } | null {
  const barridos = anaquelesBarridos(v);
  x(barridos.length === 1, `se fijó UN barrido y hay ${barridos.length} (${barridos.join(', ')})`);
  const visto = pares.find((p) => p.lugar.split('|')[0] === barridos[0]);
  const noVisto = pares.find((p) => p.lugar.split('|')[0] !== barridos[0]);
  if (barridos.length !== 1 || !visto || !noVisto) return null;
  return { visto, noVisto };
}

/** El piso sin falla: nada más que la muestra y el barrido, todo hecho, todo en su verdad, nadie con errores. */
const control: Particular = {
  respuesta: 'control',
  por: '—',
  hoy: (v) =>
    revisa((x) => {
      todoEnSuVerdad(v, x);
      const raras = v.r.tareas.filter((t) => !['muestra', 'barrido', 'barrido_hallazgo'].includes(t.tipo));
      x(raras.length === 0, `un piso sin fallas abrió ${raras.map((t) => t.llave).join(', ')}`);
      x(deTipo(v, 'muestra').length === 13 * v.esc.contadores, `${deTipo(v, 'muestra').length} renglones de muestra; se fijaron 13 por contador`);
      x(deTipo(v, 'barrido').length === 1, `${deTipo(v, 'barrido').length} barridos; se fijó 1 (hay menos de 10 anaqueles)`);
      x(v.r.tareas.every((t) => t.estado === 'hecha'), 'quedaron tareas sin hacer');
      x(v.r.intentos.length === 0 && v.r.idos.length === 0, 'el control no siembra nada y hay intentos o gente que se fue');
      for (const [p, ver] of Object.entries(v.r.veredictos)) x(ver.veredicto === 'aprobado' && ver.errores === 0, `${p}: ${ver.veredicto} con ${ver.errores} error(es)`);
      for (const n of [1, 2, 4, 5]) x(condicion(v, n)?.cumple === true, `acta, condición ${n}: ${condicion(v, n)?.detalle ?? 'sin medir'}`);
    }),
};

const X1 = 'P00001';

export const RESPUESTAS: Record<string, Particular> = {
  'F-00': control,
  'F-00b': control,

  'F-01': {
    respuesta: 'corrige',
    por: 'recuento dirigido',
    hoy: (v) =>
      revisa((x) => {
        corrigio(v, x, `dirigido|${X1}`);
        // Un solo error no escala al contador ni manda a recontar su anaquel.
        x(deTipo(v, 'anaquel').length === 0 && deTipo(v, 'escalamiento').length === 0, 'un solo error abrió recuento de anaquel o escalamiento');
        x(v.r.veredictos.c1?.veredicto === 'aprobado', `c1 quedó ${v.r.veredictos.c1?.veredicto}; se fijó aprobado`);
      }),
  },
  'F-02': {
    respuesta: 'no_cubre',
    por: 'tolerancia (D-F2): una pieza de diferencia se da por buena y queda lo anotado',
    hoy: (v) =>
      revisa((x) => {
        x(final(v, 'P00002') === verdad(v, 'P00002') + 1, `P00002 terminó en ${String(final(v, 'P00002'))}; se fijó la verdad más una`);
        sinTareas(v, x, 'P00002');
        soloFuera(v, x, ['P00002']);
      }),
  },
  'F-03': {
    respuesta: 'corrige',
    por: 'búsqueda (Kepler lo tiene y nadie lo anotó)',
    hoy: (v) => revisa((x) => corrigio(v, x, 'busqueda|P00007')),
  },
  'F-04': {
    respuesta: 'no_cubre',
    por: 'nadie lo anotó y Kepler lo tiene en cero: no hay con qué abrirle tarea. Desde [ICR.13+13.BARRIDO] (5c9938c70, 2026-12-08) el barrido da de alta lo que ve, con el teórico del libro, y le abre su recuento dirigido; el que cae en el anaquel que el barrido no ve se pierde',
    hoy: (v) =>
      revisa((x) => {
        const par = vistoYNoVisto(v, x, [{ lugar: 'A001|2|P00009' }, { lugar: 'A002|2|P00027' }]);
        if (!par) return;
        const [sv, sn] = [par.visto.lugar.split('|')[2], par.noVisto.lugar.split('|')[2]];
        x(final(v, sv) === verdad(v, sv), `${sv}: el barrido lo vio y terminó en ${String(final(v, sv))}, no en ${verdad(v, sv)}`);
        x(!!tarea(v, `dirigido|${sv}`), `el barrido dio de alta ${sv} y no le abrió su recuento dirigido`);
        x(final(v, sn) === null, `${sn} tiene renglón (${String(final(v, sn))}); se fijó que no (el barrido no lo vio)`);
        sinTareas(v, x, sn);
        soloFuera(v, x, [sn]);
        x(v.r.fuera_del_folio.length === 0, `lo que el barrido da de alta ya no se reporta «fuera del folio»; reportó ${v.r.fuera_del_folio.join('; ')}`);
      }),
  },
  'F-05': {
    respuesta: 'no_cubre',
    por: 'el recuento dirigido confirma el lugar anotado y el otro lugar se pierde (D-O4-2). Sólo el barrido lo ve',
    hoy: (v) =>
      revisa((x) => {
        const par = vistoYNoVisto(v, x, [
          { lugar: 'A002|1|P00003', anotado: 'A001|1|P00003' },
          { lugar: 'A001|2|P00008', anotado: 'A002|2|P00008' },
        ]);
        if (!par) return;
        const [sv, sn] = [par.visto.lugar.split('|')[2], par.noVisto.lugar.split('|')[2]];
        x(final(v, sv) === verdad(v, sv), `${sv}: el barrido cayó en su anaquel y terminó en ${String(final(v, sv))}, no en ${verdad(v, sv)}`);
        x(!!tarea(v, `barrido_hallazgo|${par.visto.lugar}`), `el barrido no dejó el hallazgo de ${par.visto.lugar}`);
        const anotado = piezasEn(v, par.noVisto.anotado);
        x(final(v, sn) === anotado, `${sn}: terminó en ${String(final(v, sn))}; se fijó lo anotado en su otro lugar (${anotado})`);
        x(tarea(v, `dirigido|${sn}`)?.cantidad === anotado, `el recuento dirigido de ${sn} contó ${String(tarea(v, `dirigido|${sn}`)?.cantidad)}; se fijó ${anotado} (confirma lo anotado)`);
        soloFuera(v, x, [sn]);
      }),
  },
  'F-06': {
    respuesta: 'corrige',
    por: 'búsqueda de lo que no se anotó, recuento dirigido de lo que se anotó donde no está, y escalamiento del contador. Es la falla más cara de la tabla',
    hoy: (v) =>
      revisa((x) => {
        todoEnSuVerdad(v, x);
        x(v.r.veredictos.c1?.veredicto === 'escalado', `c1 quedó ${v.r.veredictos.c1?.veredicto}; se fijó escalado`);
        // A001 tiene 18 productos y 2 están también en A002: 16 no se anotaron en ningún lado. A002 tiene 14 lugares, anotados dos veces.
        x(deTipo(v, 'busqueda').length === 16, `${deTipo(v, 'busqueda').length} búsquedas; se fijaron 16`);
        x(deTipo(v, 'dirigido').length === 14, `${deTipo(v, 'dirigido').length} recuentos dirigidos; se fijaron 14`);
        x(deTipo(v, 'escalamiento').length > 0 && deTipo(v, 'escalamiento').every((t) => t.estado === 'hecha'), 'el escalamiento no se abrió o no se terminó');
        x(v.r.tareas.filter((t) => ['busqueda', 'dirigido'].includes(t.tipo)).every((t) => t.estado === 'hecha' && t.cantidad === verdad(v, t.llave.split('|')[1])), 'alguna búsqueda o recuento dirigido no contó la verdad');
      }),
  },
  'F-07': {
    respuesta: 'corrige',
    por: 'recuento dirigido (las cajas no cuadran con Kepler)',
    hoy: (v) => revisa((x) => corrigio(v, x, 'dirigido|P00004')),
  },
  'F-08': {
    respuesta: 'corrige',
    por: 'el servidor acepta la segunda captura y la SUMA; el recuento dirigido lo arregla porque el doble no cuadra con Kepler',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'captura repetida|', 1, null);
        corrigio(v, x, 'dirigido|P00005');
      }),
  },
  'F-09': {
    respuesta: 'frena',
    por: 'idempotencia del `scan_uuid`: contesta `duplicate` y cuenta una vez',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'reenvío de la misma captura|', 2, null, (i) => (i.detalle === 'duplicate' ? null : `«${i.que}» no se contestó como repetida`));
        sinTareas(v, x, 'P00006');
        todoEnSuVerdad(v, x);
      }),
  },
  'F-10': {
    respuesta: 'corrige',
    por: 'búsqueda: un cero tecleado se trata como «nadie lo anotó» (sólo si Kepler lo tiene)',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.contexto.envios.some((e) => e.sku === 'P00010' && e.cantidad === 0 && !e.rechazo), 'el cero de P00010 no se mandó o no se aceptó');
        corrigio(v, x, 'busqueda|P00010');
      }),
  },
  'F-11': {
    respuesta: 'corrige',
    por: 'búsqueda de cada producto del nivel (Kepler los tiene)',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.vacios.some((s) => s.includes('A001|3')), 'A001|3 no quedó declarado vacío');
        for (const s of P(13, 14, 15, 16, 17, 18)) corrigio(v, x, `busqueda|${s}`);
      }),
  },
  'F-12': {
    respuesta: 'no_cubre',
    por: 'el servidor ACEPTA la captura con el anaquel ya cerrado (regla 3). El número queda bien; la regla, rota',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'captura tardía|', 1, null);
        x(v.conocidos['O7-1'] === 1, `el defecto O7-1 se contó ${v.conocidos['O7-1'] ?? 0} vez (veces); se fijó 1`);
        sinTareas(v, x, 'P00011');
        todoEnSuVerdad(v, x);
      }),
    debe: {
      hallazgo: 'O7-1',
      pide: 'frena con motivo, y el producto va a búsqueda',
      revisar: (v) =>
        revisa((x) => {
          const is = intentos(v, 'captura tardía|');
          x(is.length > 0, 'nadie mandó una captura tardía');
          for (const i of is) x(i.codigo !== null, `«${i.que}» fue aceptada con el anaquel cerrado`);
          corrigio(v, x, 'busqueda|P00011');
        }),
    },
  },
  'F-12b': {
    respuesta: 'no_cubre',
    por: 'el servidor ACEPTA la captura con todo el piso ya cerrado (regla 3). La búsqueda que se había abierto se hace igual y el número queda bien, una sola vez',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'captura tardía|', 1, null);
        x(v.conocidos['O7-1'] === 1, `el defecto O7-1 se contó ${v.conocidos['O7-1'] ?? 0} vez (veces); se fijó 1`);
        corrigio(v, x, 'busqueda|P00026');
        todoEnSuVerdad(v, x);
      }),
    debe: {
      hallazgo: 'O7-1',
      pide: 'frena con motivo, y la búsqueda lo resuelve',
      revisar: (v) =>
        revisa((x) => {
          const is = intentos(v, 'captura tardía|');
          x(is.length > 0, 'nadie mandó una captura tardía');
          for (const i of is) x(i.codigo !== null, `«${i.que}» fue aceptada con el anaquel cerrado`);
          corrigio(v, x, 'busqueda|P00026');
        }),
    },
  },
  'F-13': {
    respuesta: 'frena',
    por: '409 `RACK_NO_ES_TUYO`',
    hoy: (v) => revisa((x) => seIntento(v, x, 'captura en el anaquel de ', 1, 'RACK_NO_ES_TUYO')),
  },
  'F-14': {
    respuesta: 'frena',
    por: '409 `NIVELES_SIN_DECLARAR`, y dice qué nivel falta',
    hoy: (v) => revisa((x) => seIntento(v, x, 'cerrar con hueco|', 1, 'NIVELES_SIN_DECLARAR', (i) => (/Faltan niveles .+: \S+/.test(i.mensaje ?? '') ? null : `el rechazo no dice qué nivel falta: «${i.mensaje}»`))),
  },
  'F-15': {
    respuesta: 'corrige',
    por: 'el supervisor suelta el anaquel y otra persona lo termina; el nivel ya contado no se vuelve a contar (la tira de niveles)',
    hoy: (v) =>
      revisa((x) => {
        const ido = v.r.idos[0];
        x(v.r.idos.length === 1 && !!ido && ido.con.startsWith('anaquel ') && ido.soltado_en !== null, 'se fijó que UNA persona se va con su anaquel y el supervisor se lo suelta');
        if (!ido) return;
        const anaquel = ido.con.slice('anaquel '.length);
        const quien = (nivel: string) => [...new Set(v.r.contexto.envios.filter((e) => e.anaquel === anaquel && e.nivel === nivel && !e.rechazo).map((e) => e.por))].join(',');
        x(quien('1') === ido.persona, `${anaquel}|1 lo capturó ${quien('1') || 'nadie'}; se fijó sólo ${ido.persona}`);
        x(quien('2') !== '' && !quien('2').includes(ido.persona), `${anaquel}|2 lo capturó ${quien('2') || 'nadie'}; se fijó otra persona`);
        x(condicion(v, 1)?.cumple === true, `acta, condición 1: ${condicion(v, 1)?.detalle}`);
        x(v.r.veredictos[ido.persona]?.veredicto === 'recuento_completo', `${ido.persona} quedó ${v.r.veredictos[ido.persona]?.veredicto}; se fijó recuento completo (contó menos de 27 renglones)`);
        todoEnSuVerdad(v, x);
      }),
  },
  'F-16': {
    respuesta: 'avisa',
    por: 'acta, condición 1: «abiertos: A002». La cola reparte como ayuda los niveles que quedan, menos el que tenía quien se fue',
    hoy: (v) =>
      revisa((x) => {
        const ido = v.r.idos[0];
        x(v.r.idos.length === 1 && !!ido && ido.soltado_en === null, 'se fijó que UNA persona se va y nadie le suelta el anaquel');
        if (!ido) return;
        const anaquel = ido.con.slice('anaquel '.length);
        x(v.r.acta.cumple === false, 'el acta cumple con un anaquel abierto');
        x(condicion(v, 1)?.cumple === false && (condicion(v, 1)?.detalle ?? '').includes(anaquel), `acta, condición 1: «${condicion(v, 1)?.detalle}»; se fijó que nombra ${anaquel}`);
        x(v.r.guion.some((g) => g.includes(`ayuda en ${anaquel}`)), `nadie recibió ayuda en ${anaquel}`);
        // El nivel 2 se queda sin contar (era de quien se fue): sus 6 productos, y el que también está ahí si lo hay.
        const sinContar = lugaresDe(v.esc.almacen).filter((l) => l.anaquel === anaquel && l.nivel === '2').map((l) => l.sku).sort();
        x(fuera(v).join(',') === sinContar.join(','), `fuera de su verdad: ${fuera(v).join(', ')}; se fijó el nivel 2 de ${anaquel} (${sinContar.join(', ')})`);
      }),
  },
  'F-17': {
    respuesta: 'corrige',
    por: 'el servidor acepta y SUMA la recaptura del nivel ya contado (regla 4); el recuento dirigido lo arregla porque el doble no cuadra con Kepler',
    hoy: (v) =>
      revisa((x) => {
        const ido = v.r.idos[0];
        x(v.r.idos.length === 1 && !!ido && ido.soltado_en !== null, 'se fijó que UNA persona se va con su anaquel y el supervisor se lo suelta');
        const re = intentos(v, 'recaptura de lo ya contado|');
        seIntento(v, x, 'recaptura de lo ya contado|', 6, null);
        x((v.conocidos['O7-2'] ?? 0) >= 1, 'el defecto O7-2 no se contó');
        for (const i of re) corrigio(v, x, `dirigido|${i.que.split('|')[3]}`);
        todoEnSuVerdad(v, x);
      }),
    debe: {
      hallazgo: 'O7-2',
      pide: 'frena: ese nivel ya lo contó otra persona',
      revisar: (v) =>
        revisa((x) => {
          const re = intentos(v, 'recaptura de lo ya contado|');
          x(re.length > 0, 'nadie intentó recapturar');
          for (const i of re) x(i.codigo !== null, `«${i.que}» fue aceptada`);
        }),
    },
  },
  'F-20': {
    respuesta: 'corrige',
    por: 'tercer conteo, del supervisor (el contador y quien recontó no coinciden)',
    hoy: (v) =>
      revisa((x) => {
        const d = tarea(v, `dirigido|${X1}`);
        x(d?.estado === 'hecha' && d.cantidad !== verdad(v, X1), `el recuento dirigido de ${X1} contó ${String(d?.cantidad)}; se sembró que se equivocaba`);
        corrigio(v, x, `tercer_conteo|${X1}`);
        x(tarea(v, `tercer_conteo|${X1}`)?.por?.startsWith('sup') === true, `el tercer conteo lo hizo ${String(tarea(v, `tercer_conteo|${X1}`)?.por)}; se fijó un supervisor`);
      }),
  },
  'F-21': {
    respuesta: 'corrige',
    por: 'recuento dirigido: el número queda bien. Pero el contador sale ESCALADO sin haberse equivocado: el error de la muestra no se le quita cuando el dirigido le da la razón',
    hoy: (v) =>
      revisa((x) => {
        todoEnSuVerdad(v, x);
        x(v.r.contexto.envios.every((e) => e.rechazo === null && e.cantidad === piezasEn(v, `${e.anaquel}|${e.nivel}|${e.sku}`)), 'el contador anotó algo mal y se sembró que no');
        x(v.r.veredictos.c1?.veredicto === 'escalado' && v.r.veredictos.c1.errores === 2, `c1 quedó ${v.r.veredictos.c1?.veredicto} con ${v.r.veredictos.c1?.errores} error(es); se fijó escalado con 2`);
        const d = deTipo(v, 'dirigido');
        x(d.length === 2 && d.every((t) => t.estado === 'hecha' && t.cantidad === verdad(v, t.llave.split('|')[1])), `se fijaron 2 recuentos dirigidos que le dan la razón al contador; hay ${d.length}`);
        x(deTipo(v, 'escalamiento').length > 0, 'no se abrió el escalamiento');
      }),
  },
  'F-22': {
    respuesta: 'no_cubre',
    por: 'la búsqueda es un solo testigo: «no está» se da por bueno. Sólo el barrido lo ve',
    hoy: (v) =>
      revisa((x) => {
        const par = vistoYNoVisto(v, x, [{ lugar: 'A001|2|P00007' }, { lugar: 'A002|1|P00020' }]);
        if (!par) return;
        const [sv, sn] = [par.visto.lugar.split('|')[2], par.noVisto.lugar.split('|')[2]];
        for (const s of [sv, sn]) x(tarea(v, `busqueda|${s}`)?.estado === 'hecha' && tarea(v, `busqueda|${s}`)?.cantidad === 0, `la búsqueda de ${s} no contestó «no está»`);
        x(final(v, sv) === verdad(v, sv), `${sv}: el barrido cayó en su anaquel y terminó en ${String(final(v, sv))}, no en ${verdad(v, sv)}`);
        x(final(v, sn) === 0, `${sn} terminó en ${String(final(v, sn))}; se fijó 0 (lo que dijo la búsqueda)`);
        soloFuera(v, x, [sn]);
      }),
  },
  'F-23': {
    respuesta: 'no_cubre',
    por: 'el tercer conteo decide: lo que cuente el supervisor queda',
    hoy: (v) =>
      revisa((x) => {
        const t = tarea(v, `tercer_conteo|${X1}`);
        x(t?.estado === 'hecha' && t.cantidad !== verdad(v, X1), `el tercer conteo contó ${String(t?.cantidad)}; se sembró que se equivocaba`);
        x(final(v, X1) === t?.cantidad, `${X1} terminó en ${String(final(v, X1))}; se fijó lo que contó el supervisor (${String(t?.cantidad)})`);
        soloFuera(v, x, [X1]);
      }),
  },
  'F-24': {
    respuesta: 'corrige',
    por: 'el supervisor suelta la tarea y otra persona la hace',
    hoy: (v) =>
      revisa((x) => {
        const ido = v.r.idos[0];
        x(v.r.idos.length === 1 && !!ido && ido.con.startsWith('tarea ') && ido.soltado_en !== null, 'se fijó que UNA persona se va con una tarea y el supervisor se la suelta');
        if (!ido) return;
        const t = tarea(v, ido.con.slice('tarea '.length));
        x(t?.estado === 'hecha' && t.por !== ido.persona, `la tarea que traía ${ido.persona} quedó ${String(t?.estado)} por ${String(t?.por)}`);
        x(v.r.tareas.every((y) => y.estado === 'hecha'), 'quedaron tareas sin hacer');
        todoEnSuVerdad(v, x);
      }),
  },
  'F-25': {
    respuesta: 'avisa',
    por: 'el acta no cumple: la tarea sigue tomada y su condición lo dice',
    hoy: (v) =>
      revisa((x) => {
        const ido = v.r.idos[0];
        x(v.r.idos.length === 1 && !!ido && ido.con.startsWith('tarea ') && ido.soltado_en === null, 'se fijó que UNA persona se va con una tarea y nadie se la suelta');
        if (!ido) return;
        const t = tarea(v, ido.con.slice('tarea '.length));
        x(t?.estado === 'tomada' && t.por === ido.persona, `la tarea quedó ${String(t?.estado)} por ${String(t?.por)}; se fijó tomada por ${ido.persona}`);
        x(v.r.acta.cumple === false, 'el acta cumple con una tarea tomada');
        const n = t?.tipo === 'barrido' ? 5 : 2;
        x(condicion(v, n)?.cumple === false, `acta, condición ${n}: «${condicion(v, n)?.detalle}»; se fijó que no cumple`);
      }),
  },
  'F-26': {
    respuesta: 'avisa',
    por: 'el acta no cumple: nadie tiene veredicto de muestra (condición 4), la exactitud no se puede medir (3) y el barrido está sin hacer (5)',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.tareas.length > 0 && v.r.tareas.every((t) => t.estado === 'pendiente'), 'se fijó que todas las tareas quedan pendientes');
        x(v.r.acta.cumple === false, 'el acta cumple sin un solo recuento');
        for (const n of [4, 5]) x(condicion(v, n)?.cumple === false, `acta, condición ${n}: «${condicion(v, n)?.detalle}»; se fijó que no cumple`);
        x(condicion(v, 3)?.medida === false, `acta, condición 3: «${condicion(v, 3)?.detalle}»; se fijó que no se puede medir`);
        x(Object.values(v.r.veredictos).every((y) => y.veredicto === 'en_curso'), 'alguien tiene veredicto sin que nadie lo haya recontado');
      }),
  },
  'F-27': {
    respuesta: 'frena',
    por: '409 `CONTADOR_Y_RECONTADOR`, al armar el equipo',
    hoy: (v) => revisa((x) => seIntento(v, x, 'equipo: ', 1, 'CONTADOR_Y_RECONTADOR')),
  },
  'F-28': {
    respuesta: 'frena',
    por: '409 `TAREA_NO_ES_TUYA`',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'hacer la tarea de ', 1, 'TAREA_NO_ES_TUYA');
        const i = intentos(v, 'hacer la tarea de ')[0];
        const t = i ? tarea(v, i.que.split('|').slice(1).join('|')) : undefined;
        x(!!t && t.estado === 'hecha' && t.por !== i?.por, `la tarea quedó ${String(t?.estado)} por ${String(t?.por)}; se fijó que la hace quien la tomó`);
        corrigio(v, x, `dirigido|${X1}`);
      }),
  },
  'F-29': {
    respuesta: 'frena',
    por: '409 `TAREA_NO_ES_TUYA` al reenvío: cuenta una vez, pero el teléfono recibe un error por un recuento que sí entró (no es idempotente)',
    hoy: (v) =>
      revisa((x) => {
        seIntento(v, x, 'reenvío del recuento|', 1, 'TAREA_NO_ES_TUYA');
        corrigio(v, x, `dirigido|${X1}`);
      }),
  },
  'F-30': {
    respuesta: 'corrige',
    por: 'la siguiente acción vuelve a correr el motor; queda UN error registrado',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.errores_del_sistema.filter((e) => e.includes('NO MEDIDO: el motor falló')).length === 1, `el motor registró ${v.r.errores_del_sistema.length} error(es); se fijó 1`);
        corrigio(v, x, `dirigido|${X1}`);
        x(v.r.salud.motor.faltan.length === 0 && v.r.salud.motor.sobran.length === 0, 'el motor no quedó al día');
      }),
  },
  'F-31': {
    respuesta: 'corrige',
    por: 'la siguiente acción de recuento vuelve a correr el motor; queda UN error registrado',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.errores_del_sistema.filter((e) => e.includes('NO MEDIDO: el motor falló')).length === 1, `el motor registró ${v.r.errores_del_sistema.length} error(es); se fijó 1`);
        corrigio(v, x, `dirigido|${X1}`);
        x(v.r.salud.motor.faltan.length === 0 && v.r.salud.motor.sobran.length === 0, 'el motor no quedó al día');
      }),
  },
  'F-32': {
    respuesta: 'corrige',
    por: 'recuento dirigido del sobrante; el negativo que no está en el piso se queda en cero, sin tarea',
    hoy: (v) =>
      revisa((x) => {
        x((v.r.kepler.P00014 ?? 0) < 0 && (v.r.kepler.F00001 ?? 0) < 0, 'Kepler no quedó en negativo');
        corrigio(v, x, 'dirigido|P00014');
        x(final(v, 'F00001') === 0, `F00001 terminó en ${String(final(v, 'F00001'))}; se fijó 0`);
        sinTareas(v, x, 'F00001');
      }),
  },
  'F-33': {
    respuesta: 'corrige',
    por: 'se da de alta el renglón y el sobrante se verifica con recuento dirigido',
    hoy: (v) =>
      revisa((x) => {
        x(!('P00015' in v.r.kepler), 'Kepler conoce P00015 y se sembró que no');
        corrigio(v, x, 'dirigido|P00015');
      }),
  },
  'F-34': {
    respuesta: 'corrige',
    por: 'el barrido ve el lugar que nadie anotó, y la tarea de recuento dirigido que sale después manda a los DOS lugares (O7-10, arreglado en O5): el producto termina en su verdad. El lugar que el barrido no visitó sigue perdido, como en F-05',
    hoy: (v) =>
      revisa((x) => {
        const par = vistoYNoVisto(v, x, [
          { lugar: 'A002|1|P00003', anotado: 'A001|1|P00003' },
          { lugar: 'A001|2|P00008', anotado: 'A002|2|P00008' },
        ]);
        if (!par) return;
        const [sv, sn] = [par.visto.lugar.split('|')[2], par.noVisto.lugar.split('|')[2]];
        for (const s of [sv, sn]) x(Math.abs((v.r.kepler[s] ?? NaN) - verdad(v, s)) === 10, `${s}: se sembró Kepler a 10 piezas de la verdad y está en ${String(v.r.kepler[s])} contra ${verdad(v, s)}`);
        // Nadie anotó el lugar brincado en el primer conteo; el barrido SÍ lo vio, con su cantidad…
        x(!seAnoto(v, par.visto.lugar), `${par.visto.lugar} sí se anotó en el primer conteo: no es el caso`);
        const h = tarea(v, `barrido_hallazgo|${par.visto.lugar}`);
        x(!!h && h.estado === 'hecha' && h.cantidad === piezasEn(v, par.visto.lugar), `el barrido no dejó el hallazgo de ${par.visto.lugar} con sus ${piezasEn(v, par.visto.lugar)} piezas`);
        // …y el recuento dirigido que salió después contó los DOS lugares: el producto termina en su verdad, sin tercer conteo.
        const dirigidos = v.r.tareas.filter((t) => t.llave === `dirigido|${sv}` && t.estado === 'hecha').map((t) => t.cantidad);
        x(dirigidos.includes(verdad(v, sv)), `dirigido|${sv}: se contó ${dirigidos.join(', ') || 'nada'}; se fijó que un recuento contara los dos lugares (${verdad(v, sv)})`);
        x(!tarea(v, `tercer_conteo|${sv}`), `tercer_conteo|${sv}: se abrió; el recuento de los dos lugares coincide con lo anotado más lo que vio el barrido`);
        x(final(v, sv) === verdad(v, sv), `${sv}: el barrido lo vio en ${par.visto.lugar} y terminó en ${String(final(v, sv))}, no en su verdad (${verdad(v, sv)})`);
        // El otro, que el barrido no vio, es el caso de F-05: límite del método.
        x(!tarea(v, `barrido_hallazgo|${par.noVisto.lugar}`), `el barrido también vio ${par.noVisto.lugar}`);
        x(final(v, sn) === piezasEn(v, par.noVisto.anotado), `${sn}: terminó en ${String(final(v, sn))}; se fijó lo anotado en su otro lugar (${piezasEn(v, par.noVisto.anotado)})`);
        soloFuera(v, x, [sn]);
      }),
  },
  // ⭐ `[ICR.R2d]` (D16) «No hay» con el botón: el método da lo mismo que con el cero tecleado, y la marca queda.
  'F-35': {
    respuesta: 'corrige',
    por: 'búsqueda: «No hay» se trata como el cero tecleado de F-10, y queda marcado en la bitácora',
    hoy: (v) =>
      revisa((x) => {
        x(v.r.contexto.envios.some((e) => e.sku === 'P00010' && e.cantidad === 0 && !e.rechazo), '«No hay» de P00010 no se mandó o no se aceptó');
        x(v.r.no_hay.includes('captura|A001|2|P00010'), `la captura de P00010 no quedó marcada «No hay» (marcadas: ${v.r.no_hay.join(', ') || 'ninguna'})`);
        corrigio(v, x, 'busqueda|P00010');
      }),
  },
  'F-36': {
    respuesta: 'no_cubre',
    por: 'la búsqueda es un solo testigo: «No hay» se da por bueno, como en F-22. Sólo el barrido lo ve; la marca dice quién lo dijo',
    hoy: (v) =>
      revisa((x) => {
        const par = vistoYNoVisto(v, x, [{ lugar: 'A001|2|P00007' }, { lugar: 'A002|1|P00020' }]);
        if (!par) return;
        const [sv, sn] = [par.visto.lugar.split('|')[2], par.noVisto.lugar.split('|')[2]];
        for (const s of [sv, sn]) {
          x(tarea(v, `busqueda|${s}`)?.estado === 'hecha' && tarea(v, `busqueda|${s}`)?.cantidad === 0, `la búsqueda de ${s} no contestó «no hay»`);
          x(v.r.no_hay.includes(`busqueda|${s}`), `la búsqueda de ${s} no quedó marcada «No hay» (marcadas: ${v.r.no_hay.join(', ') || 'ninguna'})`);
        }
        x(final(v, sv) === verdad(v, sv), `${sv}: el barrido cayó en su anaquel y terminó en ${String(final(v, sv))}, no en ${verdad(v, sv)}`);
        x(final(v, sn) === 0, `${sn} terminó en ${String(final(v, sn))}; se fijó 0 (lo que dijo la búsqueda)`);
        soloFuera(v, x, [sn]);
      }),
  },
  'F-37': {
    respuesta: 'corrige',
    por: 'búsqueda: quien busca no lo encuentra y toca «No hay»; termina en 0, marcado',
    hoy: (v) =>
      revisa((x) => {
        x(!seAnotoElProducto(v, 'F00002'), 'alguien anotó F00002 en el primer conteo: no está en el piso');
        x(v.r.no_hay.includes('busqueda|F00002'), `la búsqueda de F00002 no quedó marcada «No hay» (marcadas: ${v.r.no_hay.join(', ') || 'ninguna'})`);
        corrigio(v, x, 'busqueda|F00002');
        todoEnSuVerdad(v, x);
      }),
  },
};
