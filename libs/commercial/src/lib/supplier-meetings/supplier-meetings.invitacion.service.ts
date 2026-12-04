import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  MAILER_PORT,
  type DestinoInvitacion, type EstadoEnvioInvitacion, type MailerPort, type MotivoInvitacion, type ResultadoInvitacion, type ReunionVista,
} from '@megadulces/contracts';
import { armarIcs, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CitasError } from './supplier-meetings.domain';
import {
  correoDeInvitacion, destinatarios, eventoDeReunion, quitados, secuenciaDe, sePuedeMandar, type Destinatario, type Invitable,
} from './supplier-meetings.invitacion';
import { comoPrevios, comoResultado, genteParaInvitar, intentosDe, registrarIntento } from './supplier-meetings.invitacion.repo';
import { leerUna, type Quien } from './supplier-meetings.repo';

/** Lo más que se espera al servidor de correo: la persona está esperando la respuesta de «Agendar». */
export const ESPERA_CORREO_MS = 15_000;

interface Aviso {
  readonly motivo: MotivoInvitacion;
  readonly metodo: 'REQUEST' | 'CANCEL';
  readonly para: readonly Destinatario[];
  readonly faltan: readonly DestinoInvitacion[];
}

/**
 * `[PQ.3.12]` Compras › Proveedores › Citas — la invitación de calendario por correo (anexo C §9.5 y §10.26; DC61–DC64).
 *
 * Sale DESPUÉS de que la reunión quedó guardada (otra transacción) y nunca la frena: si el correo no sale, se escribe por
 * qué y la pantalla lo dice. Cada intento queda en `commercial.supplier_meeting_invitations`. Sin correo configurado
 * (`MAILER_PORT` apagado) se registra «apagado», no se finge.
 */
@Injectable()
export class SupplierMeetingInvitationsService {
  private readonly logger = new Logger('InvitacionCitas');
  /** Lo más que se espera al correo (las pruebas lo acortan para medir el «no contestó»). */
  espera = ESPERA_CORREO_MS;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(MAILER_PORT) private readonly mailer?: MailerPort,
  ) {}

  /** Después de agendar, cambiar, confirmar o cancelar. Nunca lanza: la reunión ya quedó guardada. */
  async despues(quien: Quien, meetingId: string, motivo: MotivoInvitacion): Promise<ResultadoInvitacion | null> {
    try {
      return await this.mandar(quien, meetingId, motivo);
    } catch (e) {
      this.logger.error(`[PQ.3.12] la invitación de ${meetingId} (${motivo}) no se pudo registrar: ${(e as Error).message}`);
      return null;
    }
  }

  /** `POST …/:id/invitacion` — mandarla otra vez: abierta, sin terminar y con alguien con correo. */
  async reenviar(quien: Quien, meetingId: string): Promise<ResultadoInvitacion> {
    const tenant = this.tenantCtx.requireTenantId();
    const { reunion, ahora, cuantos } = await this.tk.run(async (trx: Knex.Transaction) => {
      const { reunion, ahora } = await leerUna(trx, tenant, meetingId);
      const { gente, organizador } = await genteParaInvitar(trx, tenant, reunion);
      return { reunion, ahora, cuantos: destinatarios(gente, organizador).a.length };
    });
    const puede = sePuedeMandar(reunion, ahora, cuantos);
    if (!puede.si) throw new CitasError('invalida', puede.no ?? 'No se puede mandar la invitación.');
    return this.mandar(quien, meetingId, 'reenvio');
  }

  /**
   * `GET …/:id/calendario` — la cita para «agregar a mi calendario» (`PUBLISH`, sin invitados ni correos), con el UID y
   * la secuencia vigentes: si la reunión cambia y se vuelve a descargar, el calendario la actualiza.
   */
  async calendario(meetingId: string): Promise<{ nombre: string; ics: string }> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      const { reunion, ahora } = await leerUna(trx, tenant, meetingId);
      const previos = comoPrevios(await intentosDe(trx, tenant, meetingId));
      const ics = armarIcs(eventoDeReunion(reunion, {
        metodo: 'PUBLISH', motivo: reunion.status === 'cancelled' ? 'cancelada' : 'reenvio', secuencia: secuenciaDe(previos, 'reenvio'),
        sello: ahora, organizador: null, asistentes: [],
      }));
      return { nombre: `reunion-${reunion.date}.ics`, ics };
    });
  }

  private async mandar(quien: Quien, meetingId: string, motivo: MotivoInvitacion): Promise<ResultadoInvitacion> {
    const tenant = this.tenantCtx.requireTenantId();
    const d = await this.tk.run(async (trx: Knex.Transaction) => {
      const { reunion, ahora } = await leerUna(trx, tenant, meetingId);
      const { gente, organizador } = await genteParaInvitar(trx, tenant, reunion);
      return { reunion, ahora, gente, organizador, previos: comoPrevios(await intentosDe(trx, tenant, meetingId)) };
    });
    const { a, faltan } = destinatarios(d.gente, d.organizador);
    // La secuencia de ESTA versión; el aviso a quien se quitó usa la misma (más alta que la que tenía).
    const secuencia = secuenciaDe(d.previos, motivo);
    const avisos: Aviso[] = [{ motivo, metodo: motivo === 'cancelada' ? 'CANCEL' : 'REQUEST', para: a, faltan }];
    if (motivo === 'reprogramada') {
      const q = quitados(d.previos, a);
      if (q.length) avisos.push({ motivo: 'quitado', metodo: 'CANCEL', para: q, faltan: [] });
    }
    let principal: ResultadoInvitacion | null = null;
    for (const av of avisos) {
      const envio = await this.enviar(d.reunion, av, secuencia, d.organizador, d.ahora);
      const fila = await this.tk.run((trx: Knex.Transaction) => registrarIntento(trx, tenant, quien.userId, {
        meetingId, motivo: av.motivo, metodo: av.metodo, secuencia, estado: envio.estado, a: av.para, faltan: av.faltan, error: envio.error,
      }));
      principal ??= comoResultado(fila);
    }
    return principal as ResultadoInvitacion;
  }

  /** Arma y manda un aviso. Nunca lanza: lo que falle se vuelve su estado y su porqué. */
  private async enviar(
    reunion: ReunionVista, av: Aviso, secuencia: number, organizador: Invitable, sello: string,
  ): Promise<{ estado: EstadoEnvioInvitacion; error: string | null }> {
    if (!av.para.length) return { estado: 'no_recipients', error: null };
    if (!this.mailer || !this.mailer.isConfigured()) return { estado: 'off', error: null };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Sin organizador no hay invitación (RFC 5546): el de quien agenda o, si no tiene, el buzón de la Suite.
      const correoOrg = organizador.correo ?? this.mailer.remitente?.() ?? null;
      if (!correoOrg) return { estado: 'failed', error: 'sin organizador: ni quien agendó ni la Suite tienen correo' };
      const ics = armarIcs(eventoDeReunion(reunion, {
        metodo: av.metodo, motivo: av.motivo, secuencia, sello,
        organizador: { nombre: organizador.nombre, correo: correoOrg },
        asistentes: av.para.map((p) => ({ nombre: p.nombre, correo: p.correo })),
      }));
      const { asunto, texto } = correoDeInvitacion(reunion, av.motivo);
      const tarde = new Promise<'tarde'>((res) => { timer = setTimeout(() => res('tarde'), this.espera); });
      const r = await Promise.race([
        this.mailer.send({ to: av.para.map((p) => p.correo), subject: asunto, text: texto, calendario: { metodo: av.metodo, ics } }),
        tarde,
      ]);
      if (r === 'tarde') return { estado: 'timeout', error: `el servidor de correo no contestó en ${Math.round(this.espera / 100) / 10} s` };
      return r.ok ? { estado: 'sent', error: null } : { estado: 'failed', error: r.error || 'el servidor de correo no dio detalle' };
    } catch (e) {
      return { estado: 'failed', error: (e as Error).message || 'error al armar la invitación' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
