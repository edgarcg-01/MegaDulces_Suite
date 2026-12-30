/**
 * `[CPK.1.7.2]` **El plan de un cambio de precio por volumen, igual al que haría Kepler.** Fase CPK
 * (`docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.17). Capa C1: funciones puras, no tocan
 * ninguna base. Edgar validó D17–D21 el 2026-12-29. **En R1 no se escribe en Kepler**: el plan se captura a mano.
 *
 * ── De dónde sale cada regla ─────────────────────────────────────────────────────────────────
 * De la forma `pv_costos2` («Margen de Utilidad por Cantidad de Venta»), leída el 2026-12-29:
 *  · edita UNA unidad; se teclean desde, hasta y margen, y el precio sale del total guardado en la lista del proveedor
 *    (`kdpv_prov_prod`, c8/c9/c10 según el lugar de la unidad en la ficha) × margen × impuestos incluidos;
 *  · al guardar borra los niveles de la unidad y los escribe numerados desde 0. Por eso el plan trae la escala
 *    COMPLETA, también lo que no cambia, y el nivel que sobra va vacío («se quita»);
 *  · no revisa rangos encimados ni huecos, y no deja renglón en la bitácora. La Suite sí revisa los rangos.
 *
 * La escala es una para toda la red (D3), así que el markup se resuelve una vez y vale en las nueve. Una base que no
 * puede con él frena con su motivo.
 */
import {
  type CasillaDePrecio, despejarMarkup, type EstadoDePrecioEnServidor, frenosDeLaFicha, frenoSinCosto, lasUnidades, peldanos,
  type PlanDePrecioEnServidor, precioKepler, primerRenglonDeLista, redondearDecimal, type TramoKepler, tramoCumple,
} from './precio-producto.armador';
import { mismo, n } from './precio-kepler.interno';
import { nombreDeUnidad } from '@megadulces/contracts';

/** «En adelante»: lo que lleva «hasta» en el último nivel. Cotizaciones lee «hasta» como un tope real. */
export const EN_ADELANTE = 999999;
/** Kepler guarda hoy 9999, 99999, 999999 y 9999999 con ese mismo sentido (medido el 2026-12-24). */
export const esEnAdelante = (hasta: string | null | undefined): boolean => n(hasta) >= 9999;
export const NIVELES_MAXIMOS = 4;
const CAMPOS = ['c4', 'c5', 'c6', 'c7'] as const;

export interface NivelPropuesto {
  desde: string;
  /** `null` = «en adelante»; sólo en el último nivel. */
  hasta: string | null;
  /** Uno de los dos: el markup en porcentaje, o el precio tal como lo guarda la ficha (con sus impuestos incluidos). */
  markup: string | null;
  precio: string | null;
}
export interface UnidadConVolumen { unidad: string; niveles: NivelPropuesto[] }
export interface PropuestaDeVolumen { kind: 'volume'; unidades: UnidadConVolumen[] }

const ENTERO = /^\d{1,6}$/;
const DECIMAL = /^-?\d{1,9}(\.\d{1,6})?$/;
const texto = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());
/** «3.00» es el entero 3; «3.5» se queda como vino, para frenarlo con su valor. */
const sinCerosDecimales = (v: string): string => v.replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');
/** La unidad en palabras, para lo que lee la persona. */
const enPalabras = (unidad: string): string => nombreDeUnidad(unidad) || unidad;

/** «3 a 5» o «10 en adelante». */
export function rangoEnPalabras(desde: string | null | undefined, hasta: string | null | undefined): string {
  const d = Number.isFinite(n(desde)) ? String(n(desde)) : '—';
  if (hasta == null || esEnAdelante(hasta)) return `${d} en adelante`;
  return `${d} a ${Number.isFinite(n(hasta)) ? n(hasta) : '—'}`;
}

/**
 * La captura en su forma única (unidades y niveles ordenados, cantidades enteras, markup a 4 decimales y precio a 2) y
 * lo que le impide ser una escala. Repetir la misma captura en otro orden da el mismo resultado (ley 6). No mira
 * Kepler: eso es del plan.
 */
export function normalizarVolumen(entrada: unknown): { propuesta: PropuestaDeVolumen; errores: string[] } {
  const errores: string[] = [];
  const unidades: UnidadConVolumen[] = [];
  const lista = Array.isArray(entrada) ? entrada : [];
  if (!lista.length) errores.push('falta la unidad y sus niveles');
  for (const x of lista as Array<Partial<UnidadConVolumen> | null>) {
    const unidad = texto(x?.unidad)?.toUpperCase() ?? null;
    if (!unidad) { errores.push('un grupo de niveles no dice su unidad'); continue; }
    const u = enPalabras(unidad);
    if (unidades.some((y) => y.unidad === unidad)) { errores.push(`${u} viene dos veces`); continue; }
    const crudos = (Array.isArray(x?.niveles) ? x.niveles : []) as Array<Partial<NivelPropuesto> | null>;
    if (!crudos.length) { errores.push(`${u}: falta al menos un nivel; quitar todos los precios por volumen de una unidad no se hace desde aquí`); continue; }
    if (crudos.length > NIVELES_MAXIMOS) { errores.push(`${u}: caben hasta ${NIVELES_MAXIMOS} niveles`); continue; }

    let bueno = true;
    const mal = (m: string) => { errores.push(`${u}: ${m}`); bueno = false; };
    const niveles = crudos.map((c, i): NivelPropuesto => {
      const cual = `el nivel ${i + 1}`;
      const desde = sinCerosDecimales(texto(c?.desde) ?? '');
      const hastaCruda = texto(c?.hasta);
      const hasta = hastaCruda == null ? null : sinCerosDecimales(hastaCruda);
      if (!ENTERO.test(desde)) mal(`${cual} necesita un «desde» entero`);
      if (hasta != null && !/^\d{1,7}$/.test(hasta)) mal(`${cual} necesita un «hasta» entero, o «en adelante» si es el último`);
      const m = texto(c?.markup), p = texto(c?.precio);
      if ((m == null) === (p == null)) mal(`${cual} lleva markup o precio, uno de los dos`);
      else if (m != null && !(DECIMAL.test(m) && n(m) > -100 && n(m) < 10000)) mal(`el markup de ${cual} debe ser un número mayor que −100`);
      else if (p != null && !(DECIMAL.test(p) && n(redondear(p, 2)) > 0)) mal(`el precio de ${cual} debe ser mayor que cero`);
      return { desde, hasta: esEnAdelante(hasta) ? null : hasta, markup: m, precio: p };
    });
    if (!bueno) continue;

    niveles.sort((a, b) => n(a.desde) - n(b.desde));
    if (n(niveles[0].desde) < 2) mal('el primer nivel empieza en 2 o más: desde 1 taparía el precio normal');
    niveles.forEach((v, i) => {
      const r = rangoEnPalabras(v.desde, v.hasta), sig = niveles[i + 1];
      if (v.hasta != null && n(v.desde) > n(v.hasta)) mal(`en «${r}», «desde» es mayor que «hasta»`);
      if (!sig) { if (v.hasta != null) mal(`el último nivel es «en adelante», y «${r}» trae un tope`); return; }
      const s = rangoEnPalabras(sig.desde, sig.hasta);
      if (v.hasta == null || n(v.hasta) >= n(sig.desde)) mal(`«${r}» y «${s}» se enciman`);
      else if (n(v.hasta) + 1 < n(sig.desde)) mal(`entre «${r}» y «${s}» queda un hueco`);
    });
    if (!bueno) continue;
    unidades.push({
      unidad,
      niveles: niveles.map((v) => ({
        ...v, markup: v.markup == null ? null : redondear(v.markup, 4), precio: v.precio == null ? null : redondear(v.precio, 2),
      })),
    });
  }
  unidades.sort((a, b) => (a.unidad < b.unidad ? -1 : 1));
  return { propuesta: { kind: 'volume', unidades }, errores };
}
const redondear = (v: string, escala: number): string => redondearDecimal(v, escala);

/** Los niveles de una unidad como están hoy, de la menor cantidad a la mayor. */
const nivelesDe = (e: EstadoDePrecioEnServidor, unidad: string): TramoKepler[] =>
  e.tramos.filter((t) => t.unidad === unidad).sort((a, b) => n(a.desde) - n(b.desde) || n(a.nivel) - n(b.nivel));

/** Los lugares de la ficha que llevan esa unidad: la ficha puede repetirla (paquete, paquete y caja). */
const lugaresDe = (e: EstadoDePrecioEnServidor, unidad: string): number[] => {
  const { activos } = peldanos(e.ficha);
  return [0, 1, 2].filter((p) => activos[p] && e.ficha.unidades[p] === unidad);
};
/** El total de la lista con que Kepler calcula los niveles de esa unidad. `null` = no hay o no es uno solo. */
function costoDe(e: EstadoDePrecioEnServidor, unidad: string): string | null {
  const primero = primerRenglonDeLista(e.lista);
  const totales = [...new Set(lugaresDe(e, unidad).map((p) => n(primero?.totales[p])))];
  return totales.length === 1 && totales[0] > 0 ? redondear(String(totales[0]), 2) : null;
}

/**
 * El markup de un nivel, uno para toda la red. Si se tecleó el precio: primero el que ya tiene ese nivel en Kepler, si lo
 * da exacto (varios markups dan el mismo centavo, y cambiarlo sin necesidad ensucia el cambio); si no, el despejado.
 */
function markupDe(v: NivelPropuesto, unidad: string, estados: EstadoDePrecioEnServidor[]): string | null {
  if (v.markup != null) return v.markup;
  const bases = estados.flatMap((e) => { const costo = costoDe(e, unidad); return costo ? [{ e, costo }] : []; });
  const precio = v.precio as string;
  const candidatos = [
    ...estados.flatMap((e) => nivelesDe(e, unidad).filter((t) => t.markup != null && n(t.desde) === n(v.desde)).map((t) => redondear(t.markup as string, 4))),
    ...bases.flatMap(({ e, costo }) => despejarMarkup(precio, costo, e.ficha.iva, e.ficha.ieps) ?? []),
  ];
  return candidatos.find((m) => bases.every(({ e, costo }) => mismo(precioKepler(costo, m, e.ficha.iva, e.ficha.ieps).guardado, precio))) ?? null;
}

interface EscalaResuelta { unidad: string; niveles: Array<{ desde: string; hasta: string; markup: string | null; precio: string | null }> }

/** Las casillas de una unidad en una base: la escala completa numerada desde 0, y los niveles que se quitan. */
function casillasDe(e: EstadoDePrecioEnServidor, x: EscalaResuelta, costo: string): CasillaDePrecio[] {
  const hoy = e.tramos.filter((t) => t.unidad === x.unidad);
  const poner = (nivel: string, t: TramoKepler | undefined, valores: string[]): CasillaDePrecio[] =>
    CAMPOS.map((campo, i) => ({
      servidor: e.servidor, tabla: 'kdpv_prod_util', renglon: `${x.unidad}|${nivel}`, campo,
      anterior: t ? [t.desde, t.hasta, t.markup, t.precio][i] ?? '' : null, nuevo: valores[i],
    }));
  return [
    ...x.niveles.flatMap((v, i) => {
      const t = hoy.find((y) => n(y.nivel) === i);
      return poner(t?.nivel ?? String(i), t, [v.desde, v.hasta, v.markup as string, precioKepler(costo, v.markup as string, e.ficha.iva, e.ficha.ieps).guardado]);
    }),
    ...hoy.filter((t) => !(n(t.nivel) >= 0 && n(t.nivel) < x.niveles.length)).flatMap((t) => poner(t.nivel, t, ['', '', '', ''])),
  ];
}

/**
 * ¿Mueve algo? «999999» contra otro «en adelante» no; el precio a un centavo con el mismo markup tampoco: es el otro
 * camino de cálculo de Kepler (§2.1).
 */
function cambia(c: CasillaDePrecio): boolean {
  if (c.anterior == null || c.nuevo === '') return true;
  if (c.campo === 'c5' && esEnAdelante(c.anterior) && esEnAdelante(c.nuevo)) return false;
  if (c.campo === 'c7' && n(c.anterior) > 0) return Math.abs(Math.round(n(c.anterior) * 100) - Math.round(n(c.nuevo) * 100)) > 1;
  return !mismo(c.anterior, c.nuevo);
}

/** Lo que conviene saber de una unidad en una base, sin frenar (D20). */
function avisosDe(e: EstadoDePrecioEnServidor, x: EscalaResuelta, costo: string): string[] {
  const avisos: string[] = [], u = enPalabras(x.unidad);
  const normal = e.ficha.precios[lugaresDe(e, x.unidad)[0]];
  let previo: { precio: number; rango: string } | null = null;
  for (const v of x.niveles) {
    const rango = rangoEnPalabras(v.desde, v.hasta);
    const precio = n(precioKepler(costo, v.markup as string, e.ficha.iva, e.ficha.ieps).guardado);
    if (n(v.markup) < 0) avisos.push(`${u}, ${rango}: el precio queda bajo el costo`);
    if (precio > n(normal)) avisos.push(`${u}, ${rango}: el precio queda más caro que el precio normal`);
    if (previo && precio > previo.precio) avisos.push(`${u}, ${rango}: cuesta más que ${previo.rango}, con más cantidad`);
    previo = { precio, rango };
  }
  const hoy = nivelesDe(e, x.unidad);
  if (hoy.length && !hoy.some((t) => n(t.nivel) === 0))
    avisos.push(`${u}: Kepler va a numerar los niveles desde 0, y la Suite puede empezar a mostrar un precio por volumen que antes no mostraba`);
  return avisos;
}

/** La escala de una unidad como texto que se puede comparar entre bases: sin la numeración y con un solo «en adelante». */
const escalaComparable = (e: EstadoDePrecioEnServidor, unidad: string): string =>
  nivelesDe(e, unidad).map((t) => [n(t.desde), esEnAdelante(t.hasta) ? 'en adelante' : n(t.hasta), n(t.markup), n(t.precio)].join(':')).join('|');

/**
 * El plan de la red. Una unidad que ya está igual en todas las bases no entra; si cambia en una, entra completa en las
 * nueve, para que el testigo compare toda la escala. Recibe la propuesta ya normalizada, sin errores.
 */
export function armarPlanDeVolumen(estados: EstadoDePrecioEnServidor[], propuesta: PropuestaDeVolumen): PlanDePrecioEnServidor[] {
  const escalas: EscalaResuelta[] = propuesta.unidades.map((x) => ({
    unidad: x.unidad,
    niveles: x.niveles.map((v) => ({ desde: v.desde, hasta: v.hasta ?? String(EN_ADELANTE), markup: markupDe(v, x.unidad, estados), precio: v.precio })),
  }));

  const planes = estados.map((e): PlanDePrecioEnServidor => {
    const f = e.ficha, motivos = frenosDeLaFicha(f);
    const primero = primerRenglonDeLista(e.lista);
    if (!primero) motivos.push('el producto no tiene proveedor en la lista de proveedores');
    const sinCosto = primero ? frenoSinCosto(f, primero.totales) : null;
    if (sinCosto) motivos.push(sinCosto);
    if (motivos.length) return { servidor: e.servidor, casillas: [], motivos, avisos: [] };
    for (const x of escalas) {
      const u = enPalabras(x.unidad);
      if (!lugaresDe(e, x.unidad).length) { motivos.push(`la ficha no tiene ${u}: Kepler no deja editar sus precios por volumen`); continue; }
      if (!costoDe(e, x.unidad)) { motivos.push(`la ficha repite ${u} con costos distintos: no se sabe con cuál calcula Kepler`); continue; }
      const hoy = e.tramos.filter((t) => t.unidad === x.unidad);
      if (new Set(hoy.map((t) => n(t.nivel))).size !== hoy.length) motivos.push(`${u} tiene dos niveles con el mismo número: corrígelos en Kepler`);
      for (const v of x.niveles) {
        const r = rangoEnPalabras(v.desde, v.hasta);
        if (v.markup == null) motivos.push(`ningún markup da exactamente $${v.precio} por ${u}, ${r}: prueba con otro precio`);
        else if (!(n(precioKepler(costoDe(e, x.unidad) as string, v.markup, f.iva, f.ieps).guardado) > 0)) motivos.push(`${u}, ${r}: el precio queda en 0`);
      }
    }
    return { servidor: e.servidor, casillas: [], motivos, avisos: [] };
  });
  if (planes.some((p) => p.motivos.length)) return planes;

  // Con el mismo markup, un costo distinto en la lista de una sucursal daría otro precio: la escala ya no sería una (D3).
  for (const x of escalas) {
    if (new Set(estados.map((e) => n(costoDe(e, x.unidad)))).size > 1)
      planes.forEach((p) => p.motivos.push(`la lista del proveedor trae un costo distinto por ${enPalabras(x.unidad)} entre sucursales: el precio por volumen no quedaría igual en todas`));
  }
  if (planes.some((p) => p.motivos.length)) return planes;

  const porUnidad = escalas.map((x) => ({ x, casillas: estados.map((e) => casillasDe(e, x, costoDe(e, x.unidad) as string)) }));
  const vivas = porUnidad.filter(({ casillas }) => casillas.some((cs) => cs.some(cambia)));
  if (!vivas.length) return planes.map((p) => ({ ...p, avisos: ['los precios por volumen ya están así: no hay nada que cambiar'] }));

  const tocadas = new Set(vivas.map(({ x }) => x.unidad));
  return planes.map((p, i) => {
    const e = estados[i];
    const primero = primerRenglonDeLista(e.lista);
    const avisos = vivas.flatMap(({ x }) => avisosDe(e, x, costoDe(e, x.unidad) as string));
    for (const { x } of vivas)
      if (new Set(estados.map((o) => escalaComparable(o, x.unidad))).size > 1)
        avisos.push(`${enPalabras(x.unidad)}: hoy los niveles son distintos entre sucursales, y quedan iguales en todas`);
    const fuera = e.tramos.filter((t) => !tocadas.has(t.unidad) && tramoCumple(t, e.ficha, primero) === false);
    if (fuera.length) {
      const lugares = [0, 1, 2].filter((k) => fuera.some((t) => t.unidad === e.ficha.unidades[k]));
      avisos.push(`también hay un precio por volumen que no sale de su costo y su markup por ${lasUnidades(e.ficha, lugares)}: este cambio no lo toca`);
    }
    return { ...p, casillas: vivas.flatMap(({ casillas }) => casillas[i]), avisos };
  });
}
