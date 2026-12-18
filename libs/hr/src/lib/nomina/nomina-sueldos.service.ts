import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type {
  HrCambiaSueldoDto, HrHistoriaSueldoDto, HrImportesSueldoDto, HrResultadoSueldoDto, HrSueldoSinPersonaDto,
  HrSueldosDto, HrSueldoVigenteDto, HrTramoSueldoDto,
} from '@megadulces/contracts';
import { cambiarSueldo, type ImportesDeSueldo, type TramoDeSueldo } from './sueldo-pactado';

/** Un renglón de `hr.agreed_salaries`, como lo devuelve la base. */
interface FilaSueldo {
  id: string;
  user_id: string | null;
  access_code: string | null;
  access_name: string | null;
  weekly_pay_minor: string;
  base_minor: string;
  pantry_minor: string;
  punctuality_minor: string;
  attendance_minor: string;
  bank_minor: string;
  source: 'access' | 'suite';
  authority: string;
  valid_from: string;
  valid_to: string | null;
  ended_note: string | null;
  idempotency_key: string | null;
  created_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CENTAVOS = /^\d{1,12}$/;

/**
 * Fase RH · frente NE · `[NE.4.4]` R4a — **el sueldo pactado, con vigencia y dueño RH**.
 *
 * Lo que la persona recibe a la semana (banco + efectivo). Con D4, el efectivo de cada semana será
 * `pactado − neto real del banco` (R5): por eso el pactado vive aquí, con fecha y con quién lo
 * decidió, y no en el catálogo de un Access.
 *
 *  · **Cambiar es relevar**: el vigente se cierra el día antes y se abre otro, en una transacción.
 *    La app no puede editar un importe (no tiene UPDATE sobre esas columnas): la base lo garantiza.
 *  · **Repetir no duplica** (ley 6): la pantalla manda una llave por intento; la segunda llamada
 *    devuelve el mismo tramo.
 *  · **Lo que llegó del Access sin persona** se liga aquí, una vez: un sueldo que ya es de alguien
 *    no cambia de persona (disparador de la base).
 *
 * Sueldo por persona: todo va detrás de `HR_SUELDO_GESTIONAR` (tania_solorio y jesus_carrillo).
 */
@Injectable()
export class HrNominaSueldosService {
  private readonly logger = new Logger(HrNominaSueldosService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private run<T>(fn: (trx: Knex.Transaction, tenant: string) => Promise<T>): Promise<T> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, (trx) => fn(trx, tenant));
  }

  private quien(): string {
    const q = this.tenantCtx.get()?.userId;
    if (!q) throw new BadRequestException('Un sueldo se cambia con firma: no se pudo saber quién lo hace.');
    return String(q);
  }

  private static importes(f: FilaSueldo): HrImportesSueldoDto {
    return {
      weeklyPayMinor: String(f.weekly_pay_minor), baseMinor: String(f.base_minor), pantryMinor: String(f.pantry_minor),
      punctualityMinor: String(f.punctuality_minor), attendanceMinor: String(f.attendance_minor), bankMinor: String(f.bank_minor),
    };
  }

  private static tramo(f: FilaSueldo): HrTramoSueldoDto {
    return {
      id: f.id, ...HrNominaSueldosService.importes(f), validFrom: f.valid_from, validTo: f.valid_to,
      endedNote: f.ended_note, authority: f.authority, source: f.source, createdAt: f.created_at,
    };
  }

  private static aTramoDeDominio(f: FilaSueldo): TramoDeSueldo {
    return {
      weeklyPayMinor: BigInt(f.weekly_pay_minor), baseMinor: BigInt(f.base_minor), pantryMinor: BigInt(f.pantry_minor),
      punctualityMinor: BigInt(f.punctuality_minor), attendanceMinor: BigInt(f.attendance_minor), bankMinor: BigInt(f.bank_minor),
      validFrom: f.valid_from, validTo: f.valid_to, authority: f.authority,
    };
  }

  private static columnas(trx: Knex.Transaction): Array<string | Knex.Raw> {
    return [
      'id', 'user_id', 'access_code', 'access_name', 'weekly_pay_minor', 'base_minor', 'pantry_minor', 'punctuality_minor',
      'attendance_minor', 'bank_minor', 'source', 'authority', 'ended_note', 'idempotency_key',
      trx.raw(`to_char(valid_from, 'YYYY-MM-DD') AS valid_from`),
      trx.raw(`to_char(valid_to, 'YYYY-MM-DD') AS valid_to`),
      trx.raw(`to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at`),
    ];
  }

  /** Lo vigente hoy, con quién lo cobra, y lo que llegó del Access sin persona. No escribe. */
  async listar(): Promise<HrSueldosDto> {
    const al = todayMx();
    return this.run(async (trx) => {
      const vig: Array<FilaSueldo & { nombre: string | null }> = await trx('hr.agreed_salaries as s')
        .leftJoin('identity.users as u', function on() { this.on('u.id', '=', 's.user_id').andOn('u.tenant_id', '=', 's.tenant_id'); })
        .whereNull('s.deleted_at').whereNotNull('s.user_id')
        .where('s.valid_from', '<=', al)
        .andWhere((q) => q.whereNull('s.valid_to').orWhere('s.valid_to', '>=', al))
        .select(
          's.id', 's.user_id', 's.access_code', 's.access_name', 's.weekly_pay_minor', 's.base_minor', 's.pantry_minor',
          's.punctuality_minor', 's.attendance_minor', 's.bank_minor', 's.source', 's.authority', 's.ended_note', 's.idempotency_key',
          trx.raw(`to_char(s.valid_from, 'YYYY-MM-DD') AS valid_from`),
          trx.raw(`to_char(s.valid_to, 'YYYY-MM-DD') AS valid_to`),
          trx.raw(`to_char(s.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at`),
          'u.nombre',
        );
      const sin: FilaSueldo[] = await trx('hr.agreed_salaries')
        .whereNull('deleted_at').whereNull('user_id').whereNull('valid_to')
        .orderBy('access_name').select(HrNominaSueldosService.columnas(trx));

      const vigentes: HrSueldoVigenteDto[] = vig
        .map((f) => ({ ...HrNominaSueldosService.tramo(f), userId: String(f.user_id), nombre: String(f.nombre ?? '') }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      const sinPersona: HrSueldoSinPersonaDto[] = sin.map((f) => ({
        id: f.id, ...HrNominaSueldosService.importes(f), accessCode: String(f.access_code), accessName: f.access_name, validFrom: f.valid_from,
      }));
      const semanal = vig.reduce((s, f) => s + BigInt(f.weekly_pay_minor), 0n);
      return { al, vigentes, sinPersona, resumen: { conSueldo: vigentes.length, sinPersona: sinPersona.length, semanalMinor: semanal.toString() } };
    });
  }

  /** Todos los tramos de una persona, del más nuevo al más viejo. */
  async historia(userId: string): Promise<HrHistoriaSueldoDto> {
    if (!UUID.test(String(userId ?? ''))) throw new BadRequestException('La persona no es válida.');
    return this.run(async (trx) => {
      const u = await trx('identity.users').where({ id: userId }).first('id', 'nombre');
      if (!u) throw new NotFoundException('No existe esa persona.');
      const filas: FilaSueldo[] = await trx('hr.agreed_salaries').where({ user_id: userId }).whereNull('deleted_at')
        .orderBy('valid_from', 'desc').select(HrNominaSueldosService.columnas(trx));
      return { userId, nombre: String(u.nombre ?? ''), tramos: filas.map(HrNominaSueldosService.tramo) };
    });
  }

  /** Lee y valida los importes que manda la pantalla: centavos enteros en texto. */
  static leerImportes(b: Partial<HrImportesSueldoDto>): ImportesDeSueldo {
    const campos: Array<[keyof HrImportesSueldoDto, keyof ImportesDeSueldo]> = [
      ['weeklyPayMinor', 'weeklyPayMinor'], ['baseMinor', 'baseMinor'], ['pantryMinor', 'pantryMinor'],
      ['punctualityMinor', 'punctualityMinor'], ['attendanceMinor', 'attendanceMinor'], ['bankMinor', 'bankMinor'],
    ];
    const out: Partial<ImportesDeSueldo> = {};
    for (const [dto, dom] of campos) {
      const v = String(b?.[dto] ?? '').trim();
      if (!CENTAVOS.test(v)) throw new BadRequestException(`El importe «${dto}» tiene que ser centavos enteros.`);
      out[dom] = BigInt(v);
    }
    return out as ImportesDeSueldo;
  }

  /**
   * **Cambiar el sueldo** de una persona desde una fecha (o darle el primero). Una transacción:
   * cierra el vigente el día antes y abre el nuevo, o no escribe nada. Repetir con la misma llave
   * devuelve lo que ya se escribió.
   */
  async cambiar(userId: string, body: Partial<HrCambiaSueldoDto>): Promise<HrResultadoSueldoDto> {
    if (!UUID.test(String(userId ?? ''))) throw new BadRequestException('La persona no es válida.');
    const llave = String(body?.idempotencyKey ?? '');
    if (!UUID.test(llave)) throw new BadRequestException('Falta la llave del intento (idempotencyKey).');
    const importes = HrNominaSueldosService.leerImportes(body ?? {});
    const quien = this.quien();

    return this.run(async (trx, tenant) => {
      const repetida: FilaSueldo | undefined = await trx('hr.agreed_salaries').where({ idempotency_key: llave })
        .first(HrNominaSueldosService.columnas(trx));
      if (repetida) {
        if (repetida.user_id !== userId) throw new ConflictException('Esa llave ya se usó para otra persona.');
        return { tramo: HrNominaSueldosService.tramo(repetida), cerrado: null, repetida: true };
      }
      const u = await trx('identity.users').where({ id: userId }).whereNull('deleted_at').first('id');
      if (!u) throw new NotFoundException('No existe esa persona.');

      // Bloquea los tramos de la persona: dos cambios a la vez no se pisan.
      const filas: FilaSueldo[] = await trx('hr.agreed_salaries').where({ user_id: userId }).whereNull('deleted_at')
        .forUpdate().select(HrNominaSueldosService.columnas(trx));
      const r = cambiarSueldo(filas.map(HrNominaSueldosService.aTramoDeDominio), {
        ...importes, desde: String(body?.desde ?? ''), authority: String(body?.autoridad ?? ''),
      });
      if (!r.ok) throw new BadRequestException(r.razon);

      let cerrado: HrResultadoSueldoDto['cerrado'] = null;
      if (r.valor.cierre) {
        const vigente = filas.find((f) => f.valid_to === null);
        if (!vigente) throw new ConflictException('El sueldo vigente cambió mientras se guardaba. Vuelve a cargar.');
        await trx('hr.agreed_salaries').where({ id: vigente.id }).update({
          valid_to: r.valor.cierre.validTo, ended_note: `Relevado por el sueldo desde ${r.valor.alta.validFrom}`,
          updated_at: trx.fn.now(), updated_by: quien,
        });
        cerrado = { id: vigente.id, validTo: r.valor.cierre.validTo };
      }
      const a = r.valor.alta;
      const [nuevo]: FilaSueldo[] = await trx('hr.agreed_salaries').insert({
        tenant_id: tenant, user_id: userId,
        weekly_pay_minor: a.weeklyPayMinor.toString(), base_minor: a.baseMinor.toString(), pantry_minor: a.pantryMinor.toString(),
        punctuality_minor: a.punctualityMinor.toString(), attendance_minor: a.attendanceMinor.toString(),
        bank_minor: a.bankMinor.toString(),
        source: 'suite', authority: a.authority, valid_from: a.validFrom, idempotency_key: llave, created_by: quien, updated_by: quien,
      }).returning(HrNominaSueldosService.columnas(trx));
      this.logger.log(`[NE.4.4] sueldo de ${userId} desde ${a.validFrom}${cerrado ? ` (cierra ${cerrado.id})` : ' (primero)'}`);
      return { tramo: HrNominaSueldosService.tramo(nuevo), cerrado, repetida: false };
    });
  }

  /**
   * **Ligar con su persona** un sueldo que llegó del Access sin ella. Se rechaza si la persona ya
   * tiene un sueldo que se cruce en fechas: dos sueldos el mismo día no se arbitran a ciegas.
   */
  async ligar(id: string, userId: string): Promise<HrResultadoSueldoDto> {
    if (!UUID.test(String(id ?? '')) || !UUID.test(String(userId ?? ''))) throw new BadRequestException('El sueldo o la persona no son válidos.');
    const quien = this.quien();
    return this.run(async (trx) => {
      const fila: FilaSueldo | undefined = await trx('hr.agreed_salaries').where({ id }).whereNull('deleted_at')
        .forUpdate().first(HrNominaSueldosService.columnas(trx));
      if (!fila) throw new NotFoundException('No existe ese sueldo.');
      if (fila.user_id) {
        if (fila.user_id === userId) return { tramo: HrNominaSueldosService.tramo(fila), cerrado: null, repetida: true };
        throw new ConflictException('Ese sueldo ya es de otra persona: no se cambia de persona.');
      }
      const u = await trx('identity.users').where({ id: userId }).whereNull('deleted_at').first('id');
      if (!u) throw new NotFoundException('No existe esa persona.');
      const cruza = await trx('hr.agreed_salaries').where({ user_id: userId }).whereNull('deleted_at')
        .andWhere((q) => q.whereNull('valid_to').orWhere('valid_to', '>=', fila.valid_from)).first('id');
      if (cruza) throw new ConflictException('Esa persona ya tiene un sueldo en esas fechas. Revisa su historia antes de ligar otro.');
      const [ligado]: FilaSueldo[] = await trx('hr.agreed_salaries').where({ id }).update({
        user_id: userId, linked_by: quien, linked_at: trx.fn.now(), updated_at: trx.fn.now(), updated_by: quien,
      }).returning(HrNominaSueldosService.columnas(trx));
      this.logger.log(`[NE.4.4] sueldo ${id} (Access ${fila.access_code}) ligado a ${userId}`);
      return { tramo: HrNominaSueldosService.tramo(ligado), cerrado: null, repetida: false };
    });
  }
}
