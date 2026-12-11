/**
 * `[CC.38]` — **Cancelar en Kepler un cobro CFDI que escribió la Suite y que Kepler no pudo timbrar.**
 *
 * Puro: decide, sobre lo que se releyó del Kepler vivo con candado, si el cobro se puede cancelar y qué se deshace.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────────────────────
 * El 2026-12-10 la Suite escribió `08/U-A-7/0000667` con su ficha de CFDI (R0) y la pantalla de timbrado de Kepler
 * (`FE4Cobro`) lo rechazó: *«El CFDI asignado a este documento KEPLER, no puede ser procesado por esta página.
 * Versión CFDI: (vacío)»*. Un cobro así queda con el dinero aplicado y SIN complemento de pago: hay que deshacerlo y
 * que una persona lo capture por el camino de Kepler, que captura y timbra de un tirón.
 *
 * ── Por qué se CANCELA y no se borra ────────────────────────────────────────────────────────────────────────
 * Es lo que hace Kepler con sus propios cobros CFDI que no llegaron a timbrarse (medido en la 08, `0000002`–`0000006`):
 * `kdm1` en `C` con total y saldo en cero, `kdue` en cero, sin aplicaciones (`kdm5`) ni póliza, y **la ficha sin
 * timbrar se queda**. Es también la forma en que Kepler cancela un `U-A-5` (`cancelar-duplicado.ts`, medido sobre 666
 * cancelaciones): `kdc126` se resta en los dos juegos. Cancelar no deja hueco en el folio y cumple la ley 3 (lo
 * asentado se cancela, no se borra). Los dos borrados anteriores (`cc29_…0000886`, `cc34_…0000900`) son de antes de
 * saber esto.
 *
 * ── Qué NO se cancela aquí ─────────────────────────────────────────────────────────────────────────────────
 * Lo que no escribió la Suite, lo que trae otra referencia, y sobre todo **un cobro cuya ficha tenga folio fiscal o
 * sello**: ése tiene un CFDI vivo ante el SAT y se cancela por Kepler, con su motivo, nunca desde aquí.
 */


/** El `U-A-7` tal como se releyó del Kepler vivo, dentro de la transacción y con candado. */
export interface CobroSinTimbreVivo {
  /** `kdm1.c43`: `N` vigente, `C` cancelado. */
  estatus: string;
  /** `kdm1.c67`. */
  capturista: string;
  /** `kdm1.c11`: la referencia con que la Suite lo escribió (su llave de idempotencia). */
  referencia: string;
  /** `kdm1.c16`. */
  total: number;
  /** Las aplicaciones (`kdm5`): a qué documento (`c8-c9-c10-c11`) y cuánto (`c12`). */
  aplicaciones: { c8: string; c9: number; c10: number; c11: string; c12: number }[];
  /** Sus renglones de póliza, de las tablas del mes donde se buscaron. */
  poliza: { tabla: string; poliza: number; cuenta: string; ca: string; importe: number }[];
  /** Cuántos renglones tiene en `kdue` (la cartera): uno. */
  kdue: number;
  /** Sus fichas de CFDI (`kdfe33m1`, tipo U-A-7, mismo folio): folio fiscal y sello. */
  fichas: { uuid: string; sello: string }[];
}

export interface PlanCancelacionSinTimbre {
  tabla: string;
  poliza: number;
  /** El mes de la póliza (1–12): de él salen las columnas de `kdc126`. */
  mes: number;
  /** Lo que se resta de `kdc126`, por cuenta. */
  kdc126: { cuenta: string; cargo: number; abono: number }[];
  /** Los documentos que recuperan su saldo, y cuánto. */
  documentos: { tipo: number; serie: number; folio: string; aplicado: number }[];
  total: number;
  renglonesPoliza: number;
  aplicaciones: number;
}

export type ResultadoPlanSinTimbre =
  | { ok: true; plan: PlanCancelacionSinTimbre }
  | { ok: false; yaCancelado: boolean; motivo: string };

const cent = (n: number): number => Math.round(n * 100);

/** Lo que queda en `kdm1.c11` y `kdue.c16`: en el ODS se lee quién lo canceló y por qué. Cabe en 20. */
export function referenciaSinTimbre(folio: string): string {
  return `SIN TIMBRE ${folio}`;
}

/**
 * `[CC.38]` ¿Cancelar este cobro deja todo como estaba antes de que la Suite lo escribiera? Si algo no es como lo
 * deja el escritor de la Suite (un documento vigente, suyo, con esa referencia, aplicado a documentos por su total,
 * con la póliza 102/115 cuadrada y la ficha sin timbrar), no se cancela: se dice por qué.
 */
export function planCancelacionSinTimbre(
  v: CobroSinTimbreVivo,
  e: { folio: string; referencia: string; /** `YYYY-MM-DD` de hoy: `kdc126` es del año en curso. */ hoy: string },
): ResultadoPlanSinTimbre {
  const no = (motivo: string): ResultadoPlanSinTimbre => ({ ok: false, yaCancelado: false, motivo: `El U-A-7 ${e.folio} no se cancela: ${motivo}` });
  if (v.estatus === 'C') return { ok: false, yaCancelado: true, motivo: `El U-A-7 ${e.folio} ya está cancelado en Kepler.` };
  if (v.estatus !== 'N') return no(`su estado en Kepler es «${v.estatus}», no vigente.`);
  if (v.capturista !== 'SUITE') return no(`lo capturó «${v.capturista}», no la Suite: lo cancela una persona en Kepler.`);
  if (!e.referencia || v.referencia !== e.referencia) return no(`su referencia es «${v.referencia}» y se pidió «${e.referencia}».`);

  // ⛔⛔ Un CFDI vivo no se toca desde aquí.
  if (v.fichas.length > 1) return no(`tiene ${v.fichas.length} fichas de CFDI y se esperaba una.`);
  const timbrada = v.fichas.find((f) => f.uuid || f.sello);
  if (timbrada) return no(`su ficha de CFDI tiene folio fiscal${timbrada.uuid ? ` (${timbrada.uuid})` : ''} o sello: es un CFDI vivo y se cancela por Kepler ante el SAT.`);

  if (v.kdue !== 1) return no(`tiene ${v.kdue} renglones en la cartera (kdue) y se esperaba uno.`);
  if (!v.aplicaciones.length) return no('no está aplicado a ningún documento.');
  const raras = v.aplicaciones.filter((a) => a.c8 !== 'D');
  if (raras.length) return no(`está aplicado a algo que no es un documento de cargo (${raras.map((a) => `${a.c8}-${a.c9}-${a.c11}`).join(', ')}).`);
  const aplicado = v.aplicaciones.reduce((s, a) => s + cent(Number(a.c12)), 0);
  if (aplicado !== cent(v.total)) return no(`aplica ${(aplicado / 100).toFixed(2)} y su total es ${v.total.toFixed(2)}.`);

  const tablas = [...new Set(v.poliza.map((p) => `${p.tabla}|${p.poliza}`))];
  if (tablas.length !== 1) return no(tablas.length ? `su póliza aparece en ${tablas.length} lugares (${tablas.join(', ')}).` : 'no se encontró su póliza.');
  const ctas = new Set(v.poliza.map((p) => `${p.cuenta}${p.ca}`));
  if ([...ctas].some((x) => x !== '102C' && x !== '115A')) return no(`su póliza trae cuentas que no son 102 cargo y 115 abono (${[...ctas].join(', ')}).`);
  const cargo = v.poliza.filter((p) => p.ca === 'C').reduce((s, p) => s + cent(p.importe), 0);
  const abono = v.poliza.filter((p) => p.ca === 'A').reduce((s, p) => s + cent(p.importe), 0);
  if (cargo !== cent(v.total) || abono !== cent(v.total)) return no(`su póliza carga ${(cargo / 100).toFixed(2)} y abona ${(abono / 100).toFixed(2)} contra un total de ${v.total.toFixed(2)}.`);
  const [tabla, pol] = tablas[0].split('|');
  const m = /^kdc2(\d{2})(\d{2})$/.exec(tabla);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return no(`la tabla de su póliza «${tabla}» no dice el mes.`);
  if (m[1] !== e.hoy.slice(2, 4)) return no(`su póliza es de otro año (${tabla}).`);

  const porDoc = new Map<string, { tipo: number; serie: number; folio: string; aplicado: number }>();
  for (const a of v.aplicaciones) {
    const folio = String(a.c11).trim();
    const k = `${Number(a.c9)}|${Number(a.c10)}|${folio}`;
    const d = porDoc.get(k) ?? { tipo: Number(a.c9), serie: Number(a.c10), folio, aplicado: 0 };
    d.aplicado += cent(Number(a.c12));
    porDoc.set(k, d);
  }
  const porCuenta = new Map<string, { cargo: number; abono: number }>();
  for (const p of v.poliza) {
    const x = porCuenta.get(p.cuenta) ?? { cargo: 0, abono: 0 };
    if (p.ca === 'C') x.cargo += cent(p.importe); else x.abono += cent(p.importe);
    porCuenta.set(p.cuenta, x);
  }
  return {
    ok: true,
    plan: {
      tabla, poliza: Number(pol), mes: Number(m[2]), total: v.total,
      renglonesPoliza: v.poliza.length, aplicaciones: v.aplicaciones.length,
      documentos: [...porDoc.values()].map((d) => ({ ...d, aplicado: d.aplicado / 100 })),
      kdc126: [...porCuenta.entries()].map(([cuenta, x]) => ({ cuenta, cargo: x.cargo / 100, abono: x.abono / 100 })),
    },
  };
}
