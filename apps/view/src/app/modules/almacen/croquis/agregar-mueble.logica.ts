/**
 * `[UB.PL.20]` R6b — Lo que la ventana «Agregar mueble» decide sin preguntarle a nadie (regla 7 de la
 * hoja: lo que el sistema ya sabe se propone hecho). Sin Angular, para probarlo solo.
 *
 * - La letra que se propone es la primera que ningún mueble de la zona usa y que tampoco tiene
 *   ubicaciones sueltas (sin mueble): ésas se ofrecen aparte, porque escribirlas suma esos códigos.
 * - Los racks y los niveles que se proponen son los que más se repiten en los muebles de ese tipo de la
 *   zona; si no hay ninguno de ese tipo, los de cualquiera; si la zona está vacía, uno y cuatro.
 * - Una caja o un mostrador no llevan letra: se proponen con un nombre que nadie usa («Caja 2»).
 * - Una letra o un nombre repetido se dice al escribirlo; la letra, con el mismo texto que el servidor.
 */
import { FIXTURE_KINDS, nombrePieza, type FixtureKind, type LocationZone, type SimularAltaResult, type WarehouseFixture } from '@megadulces/contracts';

export const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Lo que la ventana manda al servidor, ya limpio. */
export interface BorradorMueble {
  tipo: FixtureKind;
  pasillo: string | null;
  racks: number | null;
  niveles: number | null;
  label: string | null;
}

/** El que más se repite; en empate, el menor. `null` si no hay ninguno. */
function moda(valores: readonly number[]): number | null {
  const n = new Map<number, number>();
  for (const v of valores) if (Number.isInteger(v) && v > 0) n.set(v, (n.get(v) ?? 0) + 1);
  let mejor: number | null = null;
  let veces = 0;
  for (const [v, k] of [...n.entries()].sort((a, b) => a[0] - b[0])) {
    if (k > veces) {
      mejor = v;
      veces = k;
    }
  }
  return mejor;
}

const mayus = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** Las letras con ubicaciones sin mueble que ningún mueble de la zona usa: escribirlas las suma. */
export function letrasSueltas(piezas: readonly WarehouseFixture[], zona: LocationZone, sueltas: readonly string[]): string[] {
  const usadas = new Set(piezas.filter((p) => p.zona === zona && p.pasillo).map((p) => mayus(p.pasillo)));
  return [...new Set(sueltas.map(mayus))].filter((l) => /^[A-Z]$/.test(l) && !usadas.has(l)).sort();
}

/** La primera letra que no usa ningún mueble de la zona ni tiene ubicaciones sueltas. */
export function letraLibre(piezas: readonly WarehouseFixture[], zona: LocationZone, sueltas: readonly string[] = []): string | null {
  const usadas = new Set([...piezas.filter((p) => p.zona === zona && p.pasillo).map((p) => mayus(p.pasillo)), ...sueltas.map(mayus)]);
  return [...LETRAS].find((l) => !usadas.has(l)) ?? null;
}

/** El motivo por el que esa letra no se puede, o `null` si se puede. El texto es el del servidor. */
export function motivoDeLaLetra(letraRaw: string | null, piezas: readonly WarehouseFixture[], zona: LocationZone): string | null {
  const letra = mayus(letraRaw);
  if (!letra) return 'Escribe la letra del mueble.';
  if (!/^[A-Z]$/.test(letra)) return 'Una sola letra de la A a la Z, sin Ñ.';
  const choca = piezas.find((p) => p.zona === zona && mayus(p.pasillo) === letra);
  return choca ? `La letra ${letra} ya es de ${nombrePieza(choca)}: dos piezas con la misma letra producen los mismos códigos.` : null;
}

/** El motivo por el que ese nombre no se puede (vacío o ya usado en la zona), o `null`. */
export function motivoDelNombre(labelRaw: string | null, piezas: readonly WarehouseFixture[], zona: LocationZone): string | null {
  const label = String(labelRaw ?? '').trim();
  if (!label) return 'Escribe cómo se llama, para distinguirlo de los demás.';
  const choca = piezas.find((p) => p.zona === zona && String(p.label ?? '').trim().toLowerCase() === label.toLowerCase());
  return choca ? `Ya hay un mueble que se llama ${String(choca.label).trim()}: ponle otro nombre.` : null;
}

/** El mueble que se propone al abrir la ventana o al cambiar de tipo. */
export function propuesta(tipo: FixtureKind, piezas: readonly WarehouseFixture[], zona: LocationZone, sueltas: readonly string[] = []): BorradorMueble {
  const forma = FIXTURE_KINDS[tipo];
  const deLaZona = piezas.filter((p) => p.zona === zona);
  if (!forma.generaCodigos) {
    const nombres = new Set(deLaZona.map((p) => String(p.label ?? '').trim().toLowerCase()));
    let n = deLaZona.filter((p) => p.tipo === tipo).length + 1;
    while (nombres.has(`${forma.label} ${n}`.toLowerCase())) n++;
    return { tipo, pasillo: null, racks: null, niveles: null, label: `${forma.label} ${n}` };
  }
  const conCodigos = deLaZona.filter((p) => FIXTURE_KINDS[p.tipo]?.generaCodigos);
  const mismas = conCodigos.filter((p) => p.tipo === tipo);
  const base = mismas.length ? mismas : conCodigos;
  const racks = Math.min(forma.racksMax, moda(base.map((p) => p.racks)) ?? 1);
  const niveles = Math.min(forma.nivelesMax, moda(base.map((p) => p.niveles)) ?? 4);
  return { tipo, pasillo: letraLibre(piezas, zona, sueltas), racks, niveles, label: null };
}

/** Racks fuera de su tope para ese tipo: el texto, o `null`. */
export function motivoDeRacks(b: BorradorMueble): string | null {
  const forma = FIXTURE_KINDS[b.tipo];
  const r = b.racks as number;
  return forma?.generaCodigos && !(Number.isInteger(r) && r >= 1 && r <= forma.racksMax) ? `${forma.label}: de 1 a ${forma.racksMax} racks.` : null;
}

/** Niveles fuera de su tope para ese tipo: el texto, o `null`. */
export function motivoDeNiveles(b: BorradorMueble): string | null {
  const forma = FIXTURE_KINDS[b.tipo];
  const n = b.niveles as number;
  return forma?.generaCodigos && !(Number.isInteger(n) && n >= 1 && n <= forma.nivelesMax) ? `${forma.label}: de 1 a ${forma.nivelesMax} niveles.` : null;
}

/** Lo que falta o sobra en el borrador, dicho en una línea; `null` si se puede mandar. */
export function motivoDelBorrador(b: BorradorMueble, piezas: readonly WarehouseFixture[], zona: LocationZone): string | null {
  const forma = FIXTURE_KINDS[b.tipo];
  if (!forma) return 'Elige qué es el mueble.';
  if (!forma.generaCodigos) return motivoDelNombre(b.label, piezas, zona);
  return motivoDeLaLetra(b.pasillo, piezas, zona) ?? motivoDeRacks(b) ?? motivoDeNiveles(b);
}

const ubic = (n: number) => (n === 1 ? '1 ubicación' : `${n} ubicaciones`);

/** La línea de «lo que va a pasar», con lo que contestó el servidor. */
export function loQueVaAPasar(tipo: FixtureKind, sim: SimularAltaResult | null, letra?: string | null): string {
  if (!FIXTURE_KINDS[tipo]?.generaCodigos) return 'No lleva ubicaciones: no guarda mercancía con código.';
  if (!sim) return 'Contando ubicaciones…';
  if (!sim.ok) return sim.motivo ?? 'Así no se puede agregar.';
  const partes: string[] = [];
  if (!sim.ya_existian) {
    partes.push(sim.nuevas === 1 ? 'Se crea 1 ubicación nueva.' : `Se crean ${sim.nuevas} ubicaciones nuevas.`);
  } else if (!sim.nuevas) {
    partes.push(sim.ya_existian === 1 ? 'No se crea ninguna ubicación: la que ya existía se suma a este mueble.' : `No se crea ninguna ubicación: las ${sim.ya_existian} ya existían y se suman a este mueble.`);
  } else {
    const nuevas = sim.nuevas === 1 ? 'Se crea 1 ubicación nueva' : `Se crean ${sim.nuevas} ubicaciones nuevas`;
    const ya = sim.ya_existian === 1 ? '1 ya existía y se suma a este mueble' : `${sim.ya_existian} ya existían y se suman a este mueble`;
    partes.push(`${nuevas}; ${ya}.`);
  }
  const baja = sim.de_baja ?? 0;
  if (baja) partes.push(baja === 1 ? 'De las que ya existían, 1 está dada de baja y sigue así.' : `De las que ya existían, ${baja} están dadas de baja y siguen así.`);
  const fuera = sim.quedan_fuera ?? 0;
  if (fuera) {
    const l = mayus(letra);
    partes.push(`${ubic(fuera)} de la letra ${l || 'elegida'} no ${fuera === 1 ? 'cabe' : 'caben'} en esos racks y niveles: ${fuera === 1 ? 'se queda' : 'se quedan'} sin mueble.`);
  }
  return partes.join(' ');
}

/** Lo que el editor dice cuando el mueble ya nació. */
export function textoDeAlta(nombre: string, nuevas: number, yaExistian: number, conCodigos: boolean): string {
  if (!conCodigos) return `${nombre} se agregó. Ya está en la mano: ponlo en el plano.`;
  const cuenta = [nuevas ? (nuevas === 1 ? '1 ubicación nueva' : `${nuevas} ubicaciones nuevas`) : '', yaExistian ? (yaExistian === 1 ? '1 que ya existía' : `${yaExistian} que ya existían`) : '']
    .filter(Boolean)
    .join(' y ');
  return `${nombre} se agregó${cuenta ? ` con ${cuenta}` : ''}. Ya está en la mano: ponlo en el plano.`;
}

/** El cuerpo que va al servidor: sólo lo que el tipo lleva, con la letra en mayúscula. */
export function cuerpoDelAlta(b: BorradorMueble, warehouseId: string, zona: LocationZone, llave: string) {
  const forma = FIXTURE_KINDS[b.tipo];
  return forma.generaCodigos
    ? { id: llave, warehouse_id: warehouseId, zona, tipo: b.tipo, pasillo: mayus(b.pasillo), racks: Number(b.racks), niveles: Number(b.niveles), label: null }
    : { id: llave, warehouse_id: warehouseId, zona, tipo: b.tipo, pasillo: null, racks: 1, niveles: 1, label: String(b.label ?? '').trim() };
}
