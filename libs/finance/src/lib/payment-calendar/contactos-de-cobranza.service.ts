import { BadRequestException, ForbiddenException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  MAXIMO_CONTACTOS, ordenarPorFaltante, propuestaDeKepler, validarContactoEditado,
  type ContactoCobranza, type ContactosDelDia, type ContactosGuardados, type GuardarContactosDeCobranza, type PropuestaDeKepler, type ProveedorPorAvisar,
} from '@megadulces/contracts/finance/contactos-de-cobranza';
import { SQL_FACTURAS_DEL_AVISO } from './aviso-de-pago.sql';
import { SQL_LLAVES_DE_RENGLONES } from './cfdi-factura.sql';
import {
  SQL_CONTACTOS_DE_COBRANZA, SQL_FICHA_EN_KEPLER, SQL_GUARDAR_CONTACTO, SQL_NOMBRES_DE_PROVEEDORES, SQL_RENGLONES_DEL_DIA,
} from './contactos-de-cobranza.sql';

interface Renglon { pago_id: string; item_id: string; codigo: string | null; proveedor: string | null; beneficiario: string | null }
interface FichaKepler { codigo: string; nombre: string | null; correo: string | null; tel1: string | null; tel2: string | null; tel3: string | null }
interface FilaContacto extends ContactoCobranza { codigo: string }

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const SIN_PROPUESTA: PropuestaDeKepler = { correo: null, telefonos: [] };
const esFecha = (f: string) => FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`)) && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;

/**
 * `[PGP.261]` **Los contactos de cobranza de los proveedores de un día** (anexo AV §9, rebanada R3a).
 *
 * Lee de una vez a quién se le paga por transferencia ese día y a quién de cobranza se le avisa, y guarda varios juntos.
 * El directorio es el de la ficha del proveedor (`[PQ.3.32]`): aquí sólo se lee y se escribe su papel «cobranza».
 *
 * ⛔ No manda ningún aviso ni toca el pago: sólo el contacto.
 * ⛔ Cada proveedor se guarda o se rechaza por su cuenta; lo que no llegó en la petición no se toca.
 */
@Injectable()
export class ContactosDeCobranzaService {
  private readonly logger = new Logger(ContactosDeCobranzaService.name);

  constructor(private readonly tk: TenantKnexService, private readonly tenantCtx: TenantContextService) {}

  async delDia(fecha: string): Promise<ContactosDelDia> {
    if (!esFecha(fecha || '')) throw new BadRequestException('La fecha va como AAAA-MM-DD.');
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      await this.exigirDirectorio(trx);
      const renglones = (await trx.raw(SQL_RENGLONES_DEL_DIA, [tenantId, fecha])).rows as Renglon[];
      const { pagosDe, nombreDe, sinProveedor } = await this.proveedoresDe(trx, tenantId, renglones);
      const codigos = [...pagosDe.keys()];
      const catalogo = codigos.length ? (await trx.raw(SQL_NOMBRES_DE_PROVEEDORES, [tenantId, codigos])).rows as { codigo: string; nombre: string | null }[] : [];
      const contactos = await this.leerContactos(trx, tenantId, codigos);
      const kepler = await this.leerKepler(trx, codigos);
      const enCatalogo = new Map(catalogo.map((c) => [c.codigo, c.nombre?.trim() || null]));

      const proveedores: ProveedorPorAvisar[] = codigos.map((codigo) => ({
        codigo,
        nombre: enCatalogo.get(codigo) || nombreDe.get(codigo) || kepler.nombres.get(codigo) || codigo,
        pagos: pagosDe.get(codigo)?.size ?? 0,
        contacto: contactos.get(codigo) ?? null,
        kepler: kepler.propuestas.get(codigo) ?? SIN_PROPUESTA,
      }));
      return { fecha, proveedores: ordenarPorFaltante(proveedores), sin_proveedor: sinProveedor, kepler_medido: kepler.medido };
    });
  }

  async guardar(dto: GuardarContactosDeCobranza, actor: string | undefined): Promise<ContactosGuardados> {
    if (!actor) throw new ForbiddenException('No se pudo identificar quién guarda los contactos.');
    const contactos = dto?.contactos;
    if (!Array.isArray(contactos) || !contactos.length) throw new BadRequestException('No llegó ningún contacto que guardar.');
    if (contactos.length > MAXIMO_CONTACTOS) throw new BadRequestException(`Son demasiados contactos juntos: hasta ${MAXIMO_CONTACTOS}.`);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      await this.exigirDirectorio(trx);
      const codigos = [...new Set(contactos.map((c) => String(c?.codigo ?? '').trim()).filter(Boolean))];
      const conocidos = await this.existentes(trx, tenantId, codigos);
      const guardados: { codigo: string; contacto: ContactoCobranza }[] = [];
      const fallidos: { codigo: string; motivo: string }[] = [];
      const vistos = new Set<string>();
      // En orden de clave: dos guardados a la vez bloquean las filas en el mismo orden y no se esperan en círculo.
      for (const c of [...contactos].sort((a, b) => String(a?.codigo ?? '').localeCompare(String(b?.codigo ?? '')))) {
        const codigo = String(c?.codigo ?? '').trim();
        if (!codigo || !conocidos.has(codigo)) { fallidos.push({ codigo, motivo: 'Esa clave no es de un proveedor.' }); continue; }
        if (vistos.has(codigo)) { fallidos.push({ codigo, motivo: 'Ese proveedor venía dos veces: se guardó sólo el primero.' }); continue; }
        vistos.add(codigo);
        const v = validarContactoEditado(c);
        if ('error' in v) { fallidos.push({ codigo, motivo: v.error }); continue; }
        guardados.push({ codigo, contacto: await this.escribir(trx, tenantId, codigo, v.datos, actor) });
      }
      this.logger.log(`[PGP.261] contactos de cobranza: ${guardados.length} guardados, ${fallidos.length} rechazados · por ${actor}`);
      return { guardados, fallidos };
    });
  }

  /** Lo que llegó encima de lo que había: un campo que no llegó conserva lo suyo. */
  private async escribir(
    trx: Knex.Transaction, tenantId: string, codigo: string, datos: { nombre?: string | null; email?: string | null; whatsapp?: string | null }, actor: string,
  ): Promise<ContactoCobranza> {
    const antes = (await trx.raw(`${SQL_CONTACTOS_DE_COBRANZA} FOR UPDATE`, [tenantId, [codigo]])).rows[0] as FilaContacto | undefined;
    const queda: ContactoCobranza = {
      nombre: datos.nombre === undefined ? antes?.nombre ?? null : datos.nombre,
      email: datos.email === undefined ? antes?.email ?? null : datos.email,
      whatsapp: datos.whatsapp === undefined ? antes?.whatsapp ?? null : datos.whatsapp,
    };
    // Sin fila y sin nada que poner no se crea una vacía; con fila, vaciarla es quitar el contacto (queda quién y cuándo).
    if (antes || queda.nombre || queda.email || queda.whatsapp) {
      await trx.raw(SQL_GUARDAR_CONTACTO, [tenantId, codigo, queda.nombre, queda.email, queda.whatsapp, actor, actor] as Knex.RawBinding[]);
    }
    return queda;
  }

  /** De qué proveedor es cada pago: el acreedor de su factura en Kepler o, en un anticipo, el de la obligación. */
  private async proveedoresDe(trx: Knex.Transaction, tenantId: string, renglones: readonly Renglon[]) {
    const ids = renglones.map((r) => r.item_id);
    const llaves = ids.length ? (await trx.raw(SQL_LLAVES_DE_RENGLONES, [tenantId, ids])).rows as { item_id: string; oid: string | null }[] : [];
    const oidDe = new Map(llaves.map((l) => [l.item_id, l.oid]));
    const oids = [...new Set(llaves.map((l) => l.oid).filter((o): o is string => !!o))];
    const docs = oids.length ? (await trx.raw(SQL_FACTURAS_DEL_AVISO, [oids])).rows as { oid: string; acreedor: string | null }[] : [];
    const acreedorDe = new Map(docs.map((d) => [d.oid, d.acreedor || null]));

    const pagosDe = new Map<string, Set<string>>();
    const nombreDe = new Map<string, string>();
    const sueltos = new Map<string, string | null>();
    const conProveedor = new Set<string>();
    for (const r of renglones) {
      const codigo = acreedorDe.get(oidDe.get(r.item_id) ?? '') ?? r.codigo;
      if (!codigo) { if (!sueltos.get(r.pago_id)) sueltos.set(r.pago_id, r.beneficiario?.trim() || null); continue; }
      if (r.codigo === codigo && r.proveedor) nombreDe.set(codigo, r.proveedor.trim());
      const suyos = pagosDe.get(codigo) ?? new Set<string>();
      suyos.add(r.pago_id);
      pagosDe.set(codigo, suyos);
      conProveedor.add(r.pago_id);
    }
    for (const p of conProveedor) sueltos.delete(p);
    const beneficiarios = [...new Set([...sueltos.values()].filter((b): b is string => !!b))].sort((a, b) => a.localeCompare(b, 'es'));
    return { pagosDe, nombreDe, sinProveedor: { pagos: sueltos.size, beneficiarios } };
  }

  private async leerContactos(trx: Knex.Transaction, tenantId: string, codigos: string[]): Promise<Map<string, ContactoCobranza>> {
    if (!codigos.length) return new Map();
    const filas = (await trx.raw(SQL_CONTACTOS_DE_COBRANZA, [tenantId, codigos])).rows as FilaContacto[];
    return new Map(filas.map(({ codigo, nombre, email, whatsapp }) => [codigo, { nombre, email, whatsapp }]));
  }

  /** La propuesta de Kepler. Si no se puede leer, se dice (`medido: false`) y la lista sale igual, sin propuestas. */
  private async leerKepler(trx: Knex.Transaction, codigos: string[]) {
    const nombres = new Map<string, string>();
    const propuestas = new Map<string, PropuestaDeKepler>();
    if (!codigos.length) return { medido: true, nombres, propuestas };
    await trx.raw('SAVEPOINT pgp261_kepler');
    let filas: FichaKepler[];
    try {
      filas = (await trx.raw(SQL_FICHA_EN_KEPLER, [codigos])).rows as FichaKepler[];
      await trx.raw('RELEASE SAVEPOINT pgp261_kepler');
    } catch (e) {
      await trx.raw('ROLLBACK TO SAVEPOINT pgp261_kepler');
      this.logger.warn(`[PGP.261] no se pudo leer la ficha de Kepler: ${(e as Error).message}`);
      return { medido: false, nombres, propuestas };
    }
    for (const codigo of codigos) {
      const suyas = filas.filter((f) => f.codigo === codigo);
      const nombre = suyas.find((f) => f.nombre)?.nombre;
      if (nombre) nombres.set(codigo, nombre);
      propuestas.set(codigo, propuestaDeKepler(suyas.map((f) => ({ correo: f.correo, telefonos: [f.tel1, f.tel2, f.tel3] }))));
    }
    return { medido: true, nombres, propuestas };
  }

  /** Las claves que sí son de un proveedor: en el catálogo o en Kepler. */
  private async existentes(trx: Knex.Transaction, tenantId: string, codigos: string[]): Promise<Set<string>> {
    if (!codigos.length) return new Set();
    const catalogo = (await trx.raw(SQL_NOMBRES_DE_PROVEEDORES, [tenantId, codigos])).rows as { codigo: string }[];
    const si = new Set(catalogo.map((c) => c.codigo));
    const faltan = codigos.filter((c) => !si.has(c));
    if (faltan.length) for (const c of (await this.leerKepler(trx, faltan)).nombres.keys()) si.add(c);
    return si;
  }

  /** Sin las migraciones de `[PGP.193]` y `[PQ.3.32]` no hay directorio por papel: se dice, no truena. */
  private async exigirDirectorio(trx: Knex.Transaction): Promise<void> {
    const { rows: [r] } = await trx.raw(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'finance'
      AND table_name = 'supplier_collection_contacts' AND column_name = 'role') AS ok`);
    if (r?.ok !== true) throw new ServiceUnavailableException('Falta aplicar la migración del directorio de contactos (PQ.3.32).');
  }
}
