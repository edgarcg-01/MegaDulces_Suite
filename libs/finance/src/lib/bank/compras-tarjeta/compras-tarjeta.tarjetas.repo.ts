import type { Knex } from 'knex';
import {
  ESTADOS_VIGENTES_DE_NOMINA,
  type AsignarTarjetaBody, type BajaDeTarjetaBody, type EstadoTarjetaDto, type GuardarTarjetaDto, type PersonaParaTarjetaDto,
  type TarjetaDeEmpresaDto, type TarjetasDeEmpresaDto, type TramoDeTarjetaDto,
} from '@megadulces/contracts';
import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';

import { existe, leerAsignaciones, NOMINA, TABLA_TARJETAS, type Asignacion } from './compras-tarjeta.asignaciones';
import { compraDeTarjeta, type CompraTarjeta } from './compras-tarjeta.armador';
import { casados, gastosDeLosPagos, renglonesDeCompra } from './compras-tarjeta.query';
import {
  estadoDeLaTarjeta, pasoDeAsignacion, pasoDeBaja, pistaDeLaTarjeta, revisarAsignacion, revisarBaja, sucursalDeLaTarjeta,
} from './compras-tarjeta.tarjetas';

/**
 * `[CB.118]` C2 — la lectura y la escritura de **qué tarjeta es cada una, de qué sucursal y quién la trae**
 * (`finance.bank_card_assignments`). Nada de aquí escribe en Kepler.
 *
 * ⛔ No es un catálogo que alguien tenga que mantener al día: las tarjetas salen de la descarga del banco (una nueva aparece
 * sola con su primera compra) y aquí sólo se guarda lo que ningún sistema dice. El nombre sale de la nómina en el momento
 * (`contpaqi_ods.v_nomina_empleado`); se guarda la clave, no una copia. Sólo quien no está en la nómina va escrito.
 */

type Db = Knex | Knex.Transaction;
/** Hasta dónde se busca una tarjeta en la descarga: una que no compra en un año ya no está en uso. */
const DIAS_DE_BUSQUEDA = 365;
/** La ventana del conteo y del importe: los mismos tres meses de la lista de compras. */
const DIAS_DE_LA_CUENTA = 92;

const t = (v: unknown): string => String(v ?? '').trim();
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const llaveDe = (cuenta: string, tarjeta: string): string => `${cuenta}|${tarjeta}`;

/** Quién trabaja hoy aquí, para elegir. Sólo clave y nombre: ni puesto, ni sueldo, ni cómo cobra. */
export async function leerPersonas(db: Db): Promise<PersonaParaTarjetaDto[]> {
  if (!(await existe(db, NOMINA))) return [];
  return ((await db.raw(`SELECT employee_code AS codigo, full_name AS nombre FROM ${NOMINA} WHERE status = ANY(?::text[]) AND btrim(coalesce(full_name, '')) <> '' ORDER BY full_name, employee_code`,
    [[...ESTADOS_VIGENTES_DE_NOMINA]])).rows as PersonaParaTarjetaDto[]).map((p) => ({ codigo: t(p.codigo), nombre: nombrePropio(p.nombre) }));
}

const tramo = (a: Asignacion): TramoDeTarjetaDto => ({
  id: a.id, uso: a.uso, sucursal: a.sucursal, empleado: a.empleado, nombre: a.nombre, desde: a.desde, hasta: a.hasta,
  cierre: a.cierre === 'correccion' ? null : a.cierre, confirmada_por: a.confirmada_por, confirmada_en: a.confirmada_en,
});

const ORDEN: Record<EstadoTarjetaDto, number> = { usada_tras_baja: 0, sin_persona: 1, por_confirmar: 2, confirmada: 3, baja: 4 };

/** Los gastos de Kepler detrás de cada tarjeta: de qué sucursal son y qué texto les puso quien los tecleó. */
async function gastosPorTarjeta(db: Db, compras: readonly CompraTarjeta[]): Promise<Map<string, { sucursales: string[]; textos: string[] }>> {
  const casado = await casados(db, compras.map((c) => c.id));
  const pagos = compras.flatMap((c) => { const m = casado.get(c.id); return m && m.tipo === 'X-D-26' && m.suc ? [{ c, suc: m.suc, pago: m.folio }] : []; });
  const gastosDe = await gastosDeLosPagos(db, pagos);
  const llaves = [...new Set(pagos.flatMap((p) => (gastosDe.get(`${p.suc}|${p.pago}`) ?? []).map((g) => `${p.suc}|${g}`)))];
  const texto = new Map(!llaves.length ? [] : ((await db.raw(`
    SELECT k.sucursal || '|' || btrim(k.c6) AS k, btrim(coalesce(k.c24, '')) AS texto FROM kepler_ods.kdm1 k
     WHERE k.c2 = 'X' AND k.c3 = 'A' AND k.c4 = 10 AND k.c43 <> 'C' AND (k.sucursal || '|' || btrim(k.c6)) = ANY(?::text[])`, [llaves])).rows as { k: string; texto: string }[]).map((x) => [x.k, x.texto]));
  const out = new Map<string, { sucursales: string[]; textos: string[]; vistos: Set<string> }>();
  for (const p of pagos) for (const g of gastosDe.get(`${p.suc}|${p.pago}`) ?? []) {
    const k = llaveDe(p.c.cuenta, p.c.tarjeta), doc = `${p.suc}|${g}`, tx = texto.get(doc);
    if (tx === undefined) continue;
    const o = out.get(k) ?? out.set(k, { sucursales: [], textos: [], vistos: new Set() }).get(k)!;
    o.sucursales.push(p.suc);
    // Un gasto de varias compras se lee una vez, y lo que escribió la propia Suite no es una pista.
    if (tx && !o.vistos.has(doc) && !/^TARJETA \d{4} COMPRA\b/i.test(tx)) o.textos.push(tx);
    o.vistos.add(doc);
  }
  return out;
}

/** Lo que hace falta de Kepler para armar la lista; `null` = está todo. Se mira ANTES de guardar: después ya no se puede contestar. */
async function faltaKepler(db: Db): Promise<string | null> {
  for (const x of ['kepler_ods.kdm1', 'analytics.kepler_kdm5_vigente']) if (!(await existe(db, x))) return 'No se pudo leer Kepler: no se sabe de qué sucursal es cada tarjeta. Vuelve a intentar.';
  return null;
}

/** Las compras del último año que trae el banco: de ahí sale qué tarjetas hay. */
async function comprasDelBanco(db: Db, tenantId: string, hoy: string, solo?: { cuenta: string; tarjeta: string }): Promise<CompraTarjeta[]> {
  return (await renglonesDeCompra(db, tenantId, masDias(hoy, -DIAS_DE_BUSQUEDA), hoy)).flatMap((f) => {
    const r = compraDeTarjeta(f);
    return r?.ok && (!solo || (r.compra.cuenta === solo.cuenta && r.compra.tarjeta === solo.tarjeta)) ? [r.compra] : [];
  });
}

export async function leerTarjetas(db: Db, tenantId: string, hoy: string, solo?: { cuenta: string; tarjeta: string }): Promise<TarjetasDeEmpresaDto> {
  const desde = masDias(hoy, -DIAS_DE_LA_CUENTA);
  const base = { desde, hasta: hoy, sucursales: await sucursalesElegibles(db, tenantId) };
  const falta = await faltaKepler(db);
  if (falta) return { ...base, medido: false, motivo: falta, tarjetas: [] };
  const compras = await comprasDelBanco(db, tenantId, hoy, solo);
  const asignaciones = await leerAsignaciones(db, tenantId, solo);
  const gastos = await gastosPorTarjeta(db, compras);
  const grupos = new Map<string, CompraTarjeta[]>();
  for (const c of compras) { const k = llaveDe(c.cuenta, c.tarjeta); grupos.set(k, [...(grupos.get(k) ?? []), c]); }
  for (const a of asignaciones) if (!grupos.has(llaveDe(a.cuenta, a.tarjeta))) grupos.set(llaveDe(a.cuenta, a.tarjeta), []);

  const tarjetas = [...grupos].map(([k, xs]): TarjetaDeEmpresaDto => {
    const [cuenta, tarjeta] = k.split('|');
    const suyas = asignaciones.filter((a) => !a.anulada && a.cuenta === cuenta && a.tarjeta === tarjeta);
    const vigente = suyas.find((a) => !a.hasta) ?? null;
    const dias = xs.map((c) => c.fechaCompra).sort();
    const ultima = dias[dias.length - 1] ?? null;
    const estado: EstadoTarjetaDto = vigente?.empleado_vigente === false ? 'sin_persona' : estadoDeLaTarjeta(suyas, ultima);
    const enCuenta = xs.filter((c) => c.fechaBanco >= desde);
    const g = gastos.get(k);
    const pista = pistaDeLaTarjeta(tarjeta, g?.textos ?? []);
    const suc = sucursalDeLaTarjeta(g?.sucursales ?? []);
    return {
      cuenta, tarjeta, estado, compras: enCuenta.length, importe_con_iva: Math.round(enCuenta.reduce((s, c) => s + Math.round(c.importe * 100), 0)) / 100,
      primera: dias[0] ?? null, ultima, vigente: vigente ? tramo(vigente) : null, anteriores: suyas.filter((a) => a.hasta).map(tramo),
      pista: { uso: pista.uso, nombra: pista.nombra, textos: pista.textos, sucursal: suc.sucursal, sucursales: suc.reparto },
    };
  });
  tarjetas.sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || b.compras - a.compras || a.tarjeta.localeCompare(b.tarjeta));
  return { ...base, medido: true, motivo: null, tarjetas };
}

/** Las sucursales con el interruptor de compras con tarjeta: las nueve que tienen su base de Kepler. */
async function sucursalesElegibles(db: Db, tenantId: string): Promise<string[]> {
  return ((await db.raw(`SELECT DISTINCT btrim(sucursal) AS s FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = 'compras_tarjeta' ORDER BY 1`, [tenantId])).rows as { s: string }[]).map((x) => x.s);
}

export interface QuienConfirma { id: string | null; nombre: string }

/** Una sola escritura a la vez por tarjeta; el segundo clic encuentra lo que dejó el primero. */
async function tomarTarjeta(db: Db, tenantId: string, cuenta: string, tarjeta: string): Promise<Asignacion[]> {
  await db.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`tarjeta:${tenantId}:${cuenta}:${tarjeta}`]);
  return (await leerAsignaciones(db, tenantId, { cuenta, tarjeta })).filter((a) => !a.anulada);
}

async function yaSeGuardo(db: Db, tenantId: string, llave: string): Promise<boolean> {
  return !!(await db.raw(`SELECT 1 AS si FROM ${TABLA_TARJETAS} WHERE tenant_id = ? AND (idempotency_key = ?::uuid OR ended_key = ?::uuid) LIMIT 1`, [tenantId, llave, llave])).rows.length;
}

async function respuesta(db: Db, tenantId: string, hoy: string, cuenta: string, tarjeta: string): Promise<GuardarTarjetaDto> {
  const r = await leerTarjetas(db, tenantId, hoy, { cuenta, tarjeta });
  return r.tarjetas[0] ? { ok: true, tarjeta: r.tarjetas[0] } : { ok: false, motivos: [r.motivo ?? 'La tarjeta no aparece en el estado de cuenta'] };
}

const SIN_TABLA: GuardarTarjetaDto = { ok: false, motivos: ['Todavía no se puede guardar: falta terminar de instalar esta parte. Avisa a Sistemas.'] };

/** Confirma, cambia o corrige. ⛔ No confía en la pantalla: la tarjeta tiene que venir en el banco y la persona, en la nómina. */
export async function asignarTarjeta(db: Db, tenantId: string, body: Partial<AsignarTarjetaBody> | null | undefined, quien: QuienConfirma, hoy: string): Promise<GuardarTarjetaDto> {
  if (!(await existe(db, TABLA_TARJETAS))) return SIN_TABLA;
  const r = revisarAsignacion(body ?? {}, await sucursalesElegibles(db, tenantId), hoy);
  if (!r.ok) return r;
  const n = r.valor;
  const falta = await faltaKepler(db);
  if (falta) return { ok: false, motivos: [falta] };
  const historial = await tomarTarjeta(db, tenantId, n.cuenta, n.tarjeta);
  if (await yaSeGuardo(db, tenantId, n.llave)) return respuesta(db, tenantId, hoy, n.cuenta, n.tarjeta);
  if (!historial.length && !(await comprasDelBanco(db, tenantId, hoy, n)).length) return { ok: false, motivos: [`El estado de cuenta no trae ninguna compra con la tarjeta ${n.tarjeta}`] };
  if (n.empleado) {
    const e = (await db.raw(`SELECT status FROM ${NOMINA} WHERE employee_code = ? LIMIT 1`, [n.empleado])).rows[0] as { status: string } | undefined;
    if (!e) return { ok: false, motivos: ['Esa persona no está en la nómina: escribe su nombre'] };
    if (!ESTADOS_VIGENTES_DE_NOMINA.includes(t(e.status))) return { ok: false, motivos: ['Esa persona ya es baja en la nómina: elige a quien trae la tarjeta hoy'] };
  }
  const paso = pasoDeAsignacion(historial, n);
  if (paso.hacer === 'no') return { ok: false, motivos: [paso.motivo] };
  if (paso.hacer === 'cambiar') {
    await db.raw(`UPDATE ${TABLA_TARJETAS} SET valid_to = ?::date, ended_reason = 'cambio', updated_at = now(), updated_by = ? WHERE tenant_id = ? AND id = ?::uuid`, [paso.hasta, quien.id, tenantId, paso.cerrar]);
  } else if (paso.hacer === 'corregir') {
    // Lo confirmado no se borra: queda anulado, con quién y cuándo.
    await db.raw(`UPDATE ${TABLA_TARJETAS} SET deleted_at = now(), deleted_by = ?, ended_reason = 'correccion', updated_at = now(), updated_by = ? WHERE tenant_id = ? AND id = ?::uuid`, [quien.id, quien.id, tenantId, paso.anular]);
    if (paso.recortar) await db.raw(`UPDATE ${TABLA_TARJETAS} SET valid_to = ?::date, updated_at = now(), updated_by = ? WHERE tenant_id = ? AND id = ?::uuid`, [paso.recortar.hasta, quien.id, tenantId, paso.recortar.id]);
  }
  if (paso.hacer !== 'nada') {
    await db.raw(`
      INSERT INTO ${TABLA_TARJETAS} (tenant_id, account_label, card_last4, usage_label, kepler_branch, holder_employee_code, holder_name, valid_from, confirmed_by_name, idempotency_key, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?::date, ?, ?::uuid, ?, ?)`,
    [tenantId, n.cuenta, n.tarjeta, n.uso, n.sucursal, n.empleado, n.nombre, n.desde, t(quien.nombre) || 'sin nombre', n.llave, quien.id, quien.id] as Knex.RawBinding[]);
  }
  return respuesta(db, tenantId, hoy, n.cuenta, n.tarjeta);
}

/** La tarjeta ya no se usa (se perdió, se canceló). Si el banco trae otra compra después, la lista lo dice primero. */
export async function darDeBaja(db: Db, tenantId: string, body: Partial<BajaDeTarjetaBody> | null | undefined, quien: QuienConfirma, hoy: string): Promise<GuardarTarjetaDto> {
  if (!(await existe(db, TABLA_TARJETAS))) return SIN_TABLA;
  const r = revisarBaja(body ?? {}, hoy);
  if (!r.ok) return r;
  const { cuenta, tarjeta, ultimo, llave } = r.valor;
  const falta = await faltaKepler(db);
  if (falta) return { ok: false, motivos: [falta] };
  const historial = await tomarTarjeta(db, tenantId, cuenta, tarjeta);
  if (await yaSeGuardo(db, tenantId, llave)) return respuesta(db, tenantId, hoy, cuenta, tarjeta);
  const paso = pasoDeBaja(historial, ultimo);
  if (!paso.ok) return { ok: false, motivos: [paso.motivo] };
  await db.raw(`UPDATE ${TABLA_TARJETAS} SET valid_to = ?::date, ended_reason = 'baja', ended_key = ?::uuid, updated_at = now(), updated_by = ? WHERE tenant_id = ? AND id = ?::uuid`, [ultimo, llave, quien.id, tenantId, paso.cerrar] as Knex.RawBinding[]);
  return respuesta(db, tenantId, hoy, cuenta, tarjeta);
}
