import { createHash, createPublicKey, randomBytes, scrypt, timingSafeEqual, verify } from 'node:crypto';
import { promisify } from 'node:util';
import { BadRequestException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  ACTOS_AUTORIZABLES, LARGO_PIN_RESPALDO, MAX_FALLOS_PIN, TEXTO_NO_AUTORIZA, claveDeLlave, leerCodigo, vigenciaDeCodigo,
  type LlaveDeAutorizacion, type MiAutorizacion, type MotivoNoAutoriza, type PedirAutorizacion, type RespuestaAutorizacion,
} from '@megadulces/contracts/pos/autorizacion-caja';

/**
 * `[PDV.QR]` DH — Quien supervisa autoriza en la caja con el QR de su teléfono; el PIN queda de respaldo.
 *
 * ⛔ `autorizar` NO lanza cuando dice que no: devuelve el motivo. Si lanzara, la transacción se revertiría y el intento
 * fallido no quedaría escrito, que es lo que cuenta el tope de PIN equivocados y lo que ve quien audita.
 *
 * Quién puede autorizar no se decide aquí: lo contesta `puede` (llave `STORE_POS_AUTORIZAR` + la sucursal en su alcance),
 * que el servicio arma con el caché de permisos y el alcance. Una llave registrada no autoriza a quien ya perdió el permiso.
 */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scryptAsync = promisify(scrypt) as (clave: string, sal: Buffer, largo: number) => Promise<Buffer>;

export type PuedeAutorizar = (userId: string, roleName: string) => Promise<boolean>;

interface Credencial {
  id: string; user_id: string; kind: 'phone' | 'pin'; key_code: string | null; public_key: string | null; pin_hash: string | null;
  label: string; created_at: Date | string; username: string; nombre: string | null; role_name: string;
}

/** Las credenciales vivas de personas vivas. */
export const vivas = async (trx: Knex.Transaction, tenantId: string, extra = '', params: Knex.RawBinding[] = []): Promise<Credencial[]> => (await trx.raw(
  `SELECT c.id, c.user_id, c.kind, c.key_code, c.public_key, c.pin_hash, c.label, c.created_at,
          upper(btrim(u.username)) AS username, nullif(btrim(u.nombre), '') AS nombre, u.role_name
     FROM commercial.pos_approver_credentials c
     JOIN identity.users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id AND u.activo AND u.deleted_at IS NULL
    WHERE c.tenant_id = ? AND c.revoked_at IS NULL ${extra}
    ORDER BY c.created_at`, [tenantId, ...params])).rows;

// ── La llave pública del teléfono (P-256 sin comprimir: 0x04 ‖ x ‖ y, en base64) ──
function llavePublica(b64: string) {
  const b = Buffer.from(b64, 'base64');
  if (b.length !== 65 || b[0] !== 4) throw new Error('no es una llave P-256 sin comprimir');
  return createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b.subarray(1, 33).toString('base64url'), y: b.subarray(33).toString('base64url') } });
}

export function firmaBuena(publicKey: string, mensaje: string, firma: Uint8Array): boolean {
  try {
    return verify('sha256', Buffer.from(mensaje, 'utf8'), { key: llavePublica(publicKey), dsaEncoding: 'ieee-p1363' }, firma);
  } catch { return false; }
}

// ── El PIN ──
export async function huellaPin(pin: string): Promise<string> {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${(await scryptAsync(pin, sal, 32)).toString('hex')}`;
}
async function pinCoincide(pin: string, guardado: string): Promise<boolean> {
  const [, sal, h] = guardado.split('$');
  const esperado = Buffer.from(h ?? '', 'hex');
  return esperado.length === 32 && timingSafeEqual(await scryptAsync(pin, Buffer.from(sal, 'hex'), 32), esperado);
}

// ── Lo mío: teléfono y PIN ──
interface Quien { tenantId: string; userId: string; username: string }

export async function miAutorizacion(trx: Knex.Transaction, q: Quien): Promise<MiAutorizacion> {
  const mias = await vivas(trx, q.tenantId, 'AND c.user_id = ?', [q.userId]);
  const tel = mias.find((c) => c.kind === 'phone'), pin = mias.find((c) => c.kind === 'pin');
  const iso = (v: Date | string) => new Date(v).toISOString();
  const leido = new Date().toISOString();
  const yo = mias[0] ?? (await trx('identity.users').where({ tenant_id: q.tenantId, id: q.userId }).first('nombre'));
  return {
    username: q.username, nombre: yo?.nombre?.trim() || null,
    telefono: tel ? { key_code: tel.key_code as string, label: tel.label, registrado_at: iso(tel.created_at) } : null,
    pin_desde: pin ? iso(pin.created_at) : null,
    generated_at: leido, data_as_of: leido,
  };
}

const revocar = (trx: Knex.Transaction, q: Quien, kind: 'phone' | 'pin', motivo: string) => trx('commercial.pos_approver_credentials')
  .where({ tenant_id: q.tenantId, user_id: q.userId, kind }).whereNull('revoked_at')
  .update({ revoked_at: trx.fn.now(), revoked_by: q.username, revoked_reason: motivo });

/** Uno a la vez por persona: dos registros a la vez no chocan con el índice de «una viva de cada tipo». */
const candado = (trx: Knex.Transaction, q: Quien) => trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos_approver:${q.tenantId}:${q.userId}`]);

/** Registra este teléfono; el anterior deja de servir. Repetir el envío con la misma llave no hace nada. */
export async function registrarTelefono(trx: Knex.Transaction, q: Quien, publicKey: unknown, label: unknown): Promise<void> {
  const pk = String(publicKey ?? '').trim();
  try { llavePublica(pk); } catch { throw new BadRequestException('La llave del teléfono no es válida. Vuelve a registrarlo.'); }
  const keyCode = claveDeLlave(createHash('sha256').update(Buffer.from(pk, 'base64')).digest());
  await candado(trx, q);
  const ya = (await vivas(trx, q.tenantId, 'AND c.key_code = ?', [keyCode]))[0];
  if (ya?.user_id === q.userId) return;
  const usada = await trx('commercial.pos_approver_credentials').where({ tenant_id: q.tenantId, key_code: keyCode }).first('id');
  if (usada) throw new BadRequestException('Esa llave ya se usó. Vuelve a registrar el teléfono.');
  await revocar(trx, q, 'phone', 'Registró otro teléfono');
  await trx('commercial.pos_approver_credentials').insert({
    tenant_id: q.tenantId, user_id: q.userId, kind: 'phone', key_code: keyCode, public_key: pk,
    label: String(label ?? '').trim().slice(0, 80) || 'Teléfono', created_by: q.username,
  });
}

export async function quitarTelefono(trx: Knex.Transaction, q: Quien): Promise<void> {
  await candado(trx, q);
  await revocar(trx, q, 'phone', 'Lo quitó');
}

/** Crea o cambia el PIN de respaldo. No puede ser fácil, ni el de otra persona: el PIN solo dice quién autorizó. */
export async function fijarPin(trx: Knex.Transaction, q: Quien, tecleado: unknown): Promise<void> {
  const pin = String(tecleado ?? '').trim();
  if (!new RegExp(`^\\d{${LARGO_PIN_RESPALDO}}$`).test(pin)) throw new BadRequestException(`El PIN son ${LARGO_PIN_RESPALDO} números.`);
  if (pinFacil(pin)) throw new BadRequestException('Ese PIN es muy fácil. Usa números que no vayan seguidos ni repetidos.');
  // Un solo candado para todos los PIN: dos personas no guardan el mismo a la vez.
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos_approver_pin:${q.tenantId}`]);
  for (const c of await vivas(trx, q.tenantId, `AND c.kind = 'pin' AND c.user_id <> ?`, [q.userId])) {
    if (await pinCoincide(pin, c.pin_hash as string)) throw new BadRequestException('Elige otro PIN: ése no se puede usar.');
  }
  await revocar(trx, q, 'pin', 'Cambió su PIN');
  await trx('commercial.pos_approver_credentials').insert({
    tenant_id: q.tenantId, user_id: q.userId, kind: 'pin', pin_hash: await huellaPin(pin), label: 'PIN de respaldo', created_by: q.username,
  });
}

export function pinFacil(pin: string): boolean {
  const pasos = [...pin].slice(1).map((d, i) => Number(d) - Number(pin[i]));
  return pasos.every((p) => p === 0) || pasos.every((p) => p === 1) || pasos.every((p) => p === -1);
}

/** Las llaves públicas de quienes autorizan en la sucursal, para que la caja compruebe sin red. */
export async function llavesDeSucursal(trx: Knex.Transaction, tenantId: string, puede: PuedeAutorizar): Promise<{ llaves: LlaveDeAutorizacion[]; hay_pin: boolean }> {
  const llaves: LlaveDeAutorizacion[] = [];
  let hay_pin = false;
  for (const c of await vivas(trx, tenantId)) {
    if (!(await puede(c.user_id, c.role_name))) continue;
    if (c.kind === 'pin') hay_pin = true;
    else llaves.push({ key_code: c.key_code as string, public_key: c.public_key as string, username: c.username, nombre: c.nombre });
  }
  return { llaves, hay_pin };
}

// ── Autorizar ──
export interface PeticionAutorizar extends Quien { p: PedirAutorizacion; puede: PuedeAutorizar; ahoraMs?: number }

export async function autorizar(trx: Knex.Transaction, a: PeticionAutorizar): Promise<RespuestaAutorizacion> {
  const { p, tenantId } = a;
  if (!UUID.test(String(p?.id ?? ''))) throw new BadRequestException('Falta el identificador de la autorización.');
  if (!(ACTOS_AUTORIZABLES as readonly string[]).includes(p.acto)) throw new BadRequestException('Ese acto no se autoriza en la caja.');
  if (p.device_id && !UUID.test(p.device_id)) throw new BadRequestException('El id de la caja no es un UUID.');
  if (!!p.codigo === !!p.pin) throw new BadRequestException('Manda el código del teléfono o el PIN, uno de los dos.');
  const metodo = p.codigo ? 'qr' as const : 'pin' as const;
  // Uno a la vez por usuario: sin esto, muchos PIN a la vez leen el mismo conteo de fallos y pasan el tope.
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos_approvals:${tenantId}:${a.userId}`]);

  // El mismo envío otra vez (la respuesta se perdió): contesta lo mismo.
  const ya = (await trx.raw(
    `SELECT ap.ok, ap.reason, ap.method, ap.asked_by, ap.act, upper(btrim(u.username)) AS username, nullif(btrim(u.nombre), '') AS nombre
       FROM commercial.pos_approvals ap LEFT JOIN identity.users u ON u.tenant_id = ap.tenant_id AND u.id = ap.approved_by
      WHERE ap.tenant_id = ? AND ap.id = ?`, [tenantId, p.id])).rows[0];
  if (ya) {
    if (ya.asked_by !== a.userId || ya.act !== p.acto) throw new BadRequestException('Ese identificador ya es de otra autorización.');
    return ya.ok ? { ok: true, id: p.id, metodo: ya.method, username: ya.username, nombre: ya.nombre } : { ok: false, motivo: ya.reason, mensaje: TEXTO_NO_AUTORIZA[ya.reason as MotivoNoAutoriza] };
  }

  const fila = { tenant_id: tenantId, id: p.id, warehouse_code: p.warehouse_code, device_id: p.device_id, act: p.acto, method: metodo, asked_by: a.userId };
  const no = async (motivo: MotivoNoAutoriza, mas: { code_ref?: string; credential_id?: string; approved_by?: string } = {}): Promise<RespuestaAutorizacion> => {
    await trx('commercial.pos_approvals').insert({ ...fila, ok: false, reason: motivo, ...mas });
    return { ok: false, motivo, mensaje: TEXTO_NO_AUTORIZA[motivo] };
  };
  const si = async (c: Credencial, codeRef: string | null): Promise<RespuestaAutorizacion> => {
    // El índice único es quien decide el «un solo uso», no una lectura previa: dos cajas a la vez, sólo una gana.
    const r = await trx.raw(
      `INSERT INTO commercial.pos_approvals (tenant_id, id, warehouse_code, device_id, act, method, asked_by, ok, code_ref, credential_id, approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, true, ?, ?, ?)
       ON CONFLICT (tenant_id, code_ref) WHERE ok AND code_ref IS NOT NULL DO NOTHING RETURNING id`,
      [tenantId, p.id, p.warehouse_code, p.device_id, p.acto, metodo, a.userId, codeRef, c.id, c.user_id]);
    if (!r.rows.length) return no('repetido', { code_ref: codeRef ?? undefined, credential_id: c.id, approved_by: c.user_id });
    return { ok: true, id: p.id, metodo, username: c.username, nombre: c.nombre };
  };

  if (metodo === 'qr') {
    const cod = leerCodigo(String(p.codigo));
    if (!cod) return no('mal_leido');
    const c = (await vivas(trx, tenantId, 'AND c.key_code = ?', [cod.key_code]))[0];
    if (!c) return no('desconocido', { code_ref: cod.mensaje });
    const de = { code_ref: cod.mensaje, credential_id: c.id, approved_by: c.user_id };
    if (!firmaBuena(c.public_key as string, cod.mensaje, cod.firma)) return no('firma_mala', { code_ref: cod.mensaje, credential_id: c.id });
    const v = vigenciaDeCodigo(cod.emitido_ms, a.ahoraMs ?? Date.now());
    if (v !== 'vigente') return no(v, de);
    if (c.user_id === a.userId) return no('misma_persona', de);
    if (!(await a.puede(c.user_id, c.role_name))) return no('sin_permiso', de);
    return si(c, cod.mensaje);
  }

  const fallos = Number((await trx.raw(
    `SELECT count(*)::int AS n FROM commercial.pos_approvals
      WHERE tenant_id = ? AND asked_by = ? AND NOT ok AND method = 'pin' AND reason = 'pin_malo' AND created_at > clock_timestamp() - interval '15 minutes'`,
    [tenantId, a.userId])).rows[0].n);
  if (fallos >= MAX_FALLOS_PIN) return no('pin_bloqueado');
  const deAqui: Credencial[] = [];
  for (const c of await vivas(trx, tenantId)) if (await a.puede(c.user_id, c.role_name)) deAqui.push(c);
  if (!deAqui.length) return no('sin_configurar');
  const pines = deAqui.filter((c) => c.kind === 'pin');
  if (!pines.length) return no('sin_pin');
  for (const c of pines) {
    if (!(await pinCoincide(String(p.pin), c.pin_hash as string))) continue;
    if (c.user_id === a.userId) return no('misma_persona', { credential_id: c.id, approved_by: c.user_id });
    return si(c, null);
  }
  return no('pin_malo');
}
