// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga: compuerta spec-vivo).
import type { ReunionVista } from '@megadulces/contracts';
import { armarIcs } from '@megadulces/platform-core';
import { cambiosDeParticipantes, correoOpcional, validarParticipantes } from './supplier-meetings.domain';
import {
  correoDeInvitacion, cuandoEnPalabras, destinatarios, estadoIcs, eventoDeReunion, porQueNoSalio, quitados, secuenciaDe, sePuedeMandar,
  textoDeReunion, uidDeReunion, type Destinatario, type RegistroPrevio,
} from './supplier-meetings.invitacion';

const U1 = '11111111-1111-4111-8111-111111111111';
const reunion = (o: Partial<ReunionVista> = {}): ReunionVista => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', kind: 'executive',
  status: 'scheduled', situacion: 'agendada', acciones: [], date: '2026-12-03', start_time: '10:00', end_time: '11:00',
  starts_at: '2026-12-03T16:00:00Z', ends_at: '2026-12-03T17:00:00Z', mode: 'in_person', location: 'Oficinas, sala 2',
  topics: ['Precios de enero', 'Exhibición'], work_plan_year: null, organizer: { user_id: U1, nombre: 'Ana Compras' },
  participants: [
    { id: 'p1', side: 'internal', user_id: U1, nombre: 'Ana Compras', area: 'compras', job_title: null, email: null, con_correo: true },
    { id: 'p2', side: 'supplier', user_id: null, nombre: 'Luis Ejecutivo', area: null, job_title: 'Gerente', email: 'luis@prov.mx', con_correo: true },
  ],
  minutes: null, minutes_by: null, minutes_at: null, cancelled_reason: null, cancelled_by: null, cancelled_at: null, choques: [],
  ...o,
});
const d = (nombre: string, correo: string, lado: 'internal' | 'supplier' = 'internal'): Destinatario => ({ nombre, lado, correo });
const previo = (reason: RegistroPrevio['reason'], sequence: number, status: RegistroPrevio['status'], recipients: Destinatario[] = []): RegistroPrevio =>
  ({ reason, sequence, status, recipients });

describe('[PQ.3.12] El correo de quien va por el proveedor (DC62)', () => {
  it('se normaliza a minúsculas; vacío es nulo; sin forma de correo, rechazado con su nombre', () => {
    expect(correoOpcional('  Luis@Prov.MX ', 'Luis')).toBe('luis@prov.mx');
    expect(correoOpcional('  ', 'Luis')).toBeNull();
    expect(correoOpcional(null, 'Luis')).toBeNull();
    expect(() => correoOpcional('luis@prov', 'Luis')).toThrow('El correo de Luis no tiene la forma nombre@dominio.mx.');
    expect(() => correoOpcional(`${'a'.repeat(196)}@x.mx`, 'Luis')).toThrow(/máximo 200/);
  });

  it('del proveedor se guarda; el de Mega Dulces es el de su usuario y no se captura en la reunión (DC63)', () => {
    const ps = validarParticipantes([
      { side: 'internal', user_id: U1, area: 'compras' },
      { side: 'supplier', name: 'Luis', email: 'LUIS@prov.mx' },
    ]);
    expect(ps[1].email).toBe('luis@prov.mx');
    expect(ps[0].email).toBeNull();
    expect(() => validarParticipantes([{ side: 'internal', user_id: U1, area: 'compras', email: 'ana@md.mx' }]))
      .toThrow('El correo de una persona de Mega Dulces es el de su usuario: no se captura en la reunión.');
  });

  it('al editar, cambiar el correo es cambiar al participante (se quita y se agrega)', () => {
    const guardados = [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', side: 'supplier' as const, user_id: null, area: null, name: 'Luis', job_title: null, email: null }];
    const [igual] = validarParticipantes([{ side: 'internal', user_id: U1, area: 'compras' }, { id: guardados[0].id, side: 'supplier', name: 'Luis' }]).slice(1);
    expect(cambiosDeParticipantes(guardados, [igual])).toEqual({ quitar: [], agregar: [] });
    const [conCorreo] = validarParticipantes([{ side: 'internal', user_id: U1, area: 'compras' }, { id: guardados[0].id, side: 'supplier', name: 'Luis', email: 'l@p.mx' }]).slice(1);
    const c = cambiosDeParticipantes(guardados, [conCorreo]);
    expect(c.quitar).toEqual([guardados[0].id]);
    expect(c.agregar[0]).toMatchObject({ id: null, email: 'l@p.mx' });
  });
});

describe('[PQ.3.12] A quién le llega (DC62)', () => {
  it('la gente con correo, sin repetir; quien organiza también; quien no tiene correo se dice una vez', () => {
    const r = destinatarios([
      { nombre: 'Ana', lado: 'internal', correo: 'ANA@md.mx' },
      { nombre: 'Beto', lado: 'internal', correo: null },
      { nombre: 'Luis', lado: 'supplier', correo: 'luis@prov.mx' },
      { nombre: 'Luis (otra vez)', lado: 'supplier', correo: 'luis@prov.mx' },
    ], { nombre: 'Carla', lado: 'internal', correo: 'carla@md.mx' });
    expect(r.a.map((x) => x.correo)).toEqual(['ana@md.mx', 'luis@prov.mx', 'carla@md.mx']);
    expect(r.faltan).toEqual([{ nombre: 'Beto', lado: 'internal' }]);
  });

  it('quien organiza y ya va no se duplica; sin correo se dice como los demás, una vez', () => {
    const conCorreo = destinatarios([{ nombre: 'Ana', lado: 'internal', correo: 'ana@md.mx' }], { nombre: 'Ana', lado: 'internal', correo: 'ana@md.mx' });
    expect(conCorreo.a).toHaveLength(1);
    const sin = destinatarios([{ nombre: 'Ana', lado: 'internal', correo: null }], { nombre: 'Ana', lado: 'internal', correo: null });
    expect(sin).toEqual({ a: [], faltan: [{ nombre: 'Ana', lado: 'internal' }] });
  });
});

describe('[PQ.3.12] La secuencia y quién la tenía (DC64)', () => {
  it('sube con cada versión; mandarla otra vez y avisar a quien se quitó usan la vigente', () => {
    expect(secuenciaDe([], 'agendada')).toBe(0);
    const ps = [previo('agendada', 0, 'failed'), previo('reprogramada', 1, 'sent'), previo('quitado', 1, 'sent'), previo('reenvio', 1, 'sent')];
    expect(secuenciaDe(ps, 'reprogramada')).toBe(2);
    expect(secuenciaDe(ps, 'cancelada')).toBe(2);
    expect(secuenciaDe(ps, 'reenvio')).toBe(1);
    expect(secuenciaDe(ps, 'quitado')).toBe(1);
  });

  it('en una reunión de antes de PQ.3.12, el cambio que sigue a «mandarla otra vez» sube la secuencia (lo encontró la prueba visual)', () => {
    // La primera invitación fue un reenvío con secuencia 0: la nueva hora no puede viajar con 0 otra vez.
    const ps = [previo('reenvio', 0, 'failed'), previo('reenvio', 0, 'sent')];
    expect(secuenciaDe(ps, 'reprogramada')).toBe(1);
    expect(secuenciaDe(ps, 'confirmada')).toBe(1);
    expect(secuenciaDe(ps, 'reenvio')).toBe(0);
    const despues = [...ps, previo('reprogramada', 1, 'sent'), previo('reprogramada', 2, 'sent'), previo('quitado', 2, 'sent'), previo('confirmada', 3, 'sent')];
    expect(secuenciaDe(despues, 'cancelada')).toBe(4);
    expect(secuenciaDe(despues, 'reenvio')).toBe(3);
  });

  it('se le avisa la cancelación sólo a quien pudo tenerla (salió o no contestó) y ya no va', () => {
    const antes = [d('Ana', 'ana@md.mx'), d('Luis', 'luis@prov.mx', 'supplier')];
    expect(quitados([previo('agendada', 0, 'sent', antes)], [d('Ana', 'ana@md.mx')])).toEqual([antes[1]]);
    expect(quitados([previo('agendada', 0, 'timeout', antes)], [d('Ana', 'ana@md.mx')])).toEqual([antes[1]]);
    // Si no salió, nadie la tiene: no hay a quién cancelarle.
    expect(quitados([previo('agendada', 0, 'failed', antes)], [])).toEqual([]);
    expect(quitados([previo('agendada', 0, 'off', antes)], [])).toEqual([]);
    expect(quitados([], [])).toEqual([]);
  });

  it('la tiene quien la recibió por «mandarla otra vez», aunque no haya sido en una versión', () => {
    const ana = d('Ana', 'ana@md.mx');
    const luis = d('Luis', 'luis@prov.mx', 'supplier');
    const beto = d('Beto', 'beto@md.mx');
    // Reunión de antes de PQ.3.12: su única invitación fue un reenvío.
    expect(quitados([previo('reenvio', 0, 'sent', [ana, luis])], [ana])).toEqual([luis]);
    // Beto registró su correo y le llegó por «mandarla otra vez»: si lo quitan, le llega su cancelación.
    expect(quitados([previo('agendada', 0, 'sent', [ana]), previo('reenvio', 0, 'sent', [ana, beto])], [ana])).toEqual([beto]);
    // Si la versión que siguió no salió, quien tenía la anterior la sigue teniendo.
    expect(quitados([previo('agendada', 0, 'sent', [ana, luis]), previo('reprogramada', 1, 'failed', [ana])], [ana])).toEqual([luis]);
  });

  it('a quien ya se le canceló no se le cancela otra vez; la mayúscula no hace a otra persona', () => {
    const ana = d('Ana', 'ana@md.mx');
    const luis = d('Luis', 'luis@prov.mx', 'supplier');
    expect(quitados([previo('agendada', 0, 'sent', [ana, luis]), previo('reprogramada', 1, 'sent', [ana]), previo('quitado', 1, 'sent', [luis])], [ana])).toEqual([]);
    expect(quitados([previo('agendada', 0, 'sent', [ana]), previo('cancelada', 1, 'sent', [ana])], [])).toEqual([]);
    // Un aviso de cancelación que no salió no le quita la cita a nadie.
    expect(quitados([previo('agendada', 0, 'sent', [ana, luis]), previo('quitado', 1, 'failed', [luis])], [ana])).toEqual([luis]);
    expect(quitados([previo('agendada', 0, 'sent', [ana, luis])], [ana, d('Luis', 'LUIS@prov.mx', 'supplier')])).toEqual([]);
  });
});

describe('[PQ.3.12] La cita en el calendario', () => {
  it('por confirmar va tentativa; cancelada, cancelada', () => {
    expect(estadoIcs('to_confirm', 'agendada')).toBe('TENTATIVE');
    expect(estadoIcs('scheduled', 'agendada')).toBe('CONFIRMED');
    expect(estadoIcs('scheduled', 'quitado')).toBe('CANCELLED');
    expect(estadoIcs('cancelled', 'reenvio')).toBe('CANCELLED');
  });

  it('título, cuándo, temas y quién va; el lugar o la modalidad', () => {
    const t = textoDeReunion(reunion());
    expect(t.titulo).toBe('Cita con ejecutivo con Dulcería de Prueba');
    expect(t.descripcion).toContain('Temas:\n1) Precios de enero\n2) Exhibición');
    expect(t.descripcion).toContain('Luis Ejecutivo (Dulcería de Prueba, Gerente)');
    expect(t.lugar).toBe('Oficinas, sala 2');
    expect(textoDeReunion(reunion({ location: null, mode: 'video', status: 'to_confirm' }))).toMatchObject({ lugar: 'Videollamada', titulo: 'Cita con ejecutivo con Dulcería de Prueba (por confirmar)' });
    expect(cuandoEnPalabras(reunion())).toBe('jueves 3 de diciembre, de 10:00 a 11:00');
  });

  it('el correo dice qué pasó: invitación, cambio, cancelación con su motivo, o que ya no va', () => {
    expect(correoDeInvitacion(reunion(), 'agendada').asunto).toBe('Invitación: Cita con ejecutivo con Dulcería de Prueba · jueves 3 de diciembre, de 10:00 a 11:00');
    expect(correoDeInvitacion(reunion(), 'reprogramada').asunto.startsWith('Cambió: ')).toBe(true);
    const c = correoDeInvitacion(reunion({ status: 'cancelled', cancelled_reason: 'El proveedor no puede' }), 'cancelada');
    expect(c.asunto.startsWith('Cancelada: ')).toBe(true);
    expect(c.texto.startsWith('Se canceló: El proveedor no puede')).toBe(true);
    expect(correoDeInvitacion(reunion(), 'quitado').texto.startsWith('Ya no está en la lista')).toBe(true);
  });

  it('el evento arma un .ics válido con el UID de la reunión (el mismo en todas sus versiones)', () => {
    const ics = armarIcs(eventoDeReunion(reunion(), {
      metodo: 'REQUEST', motivo: 'agendada', secuencia: 3, sello: '2026-12-02T20:00:00Z',
      organizador: { nombre: 'Ana Compras', correo: 'ana@md.mx' }, asistentes: [{ nombre: 'Luis', correo: 'luis@prov.mx' }],
    })).replace(/\r\n /g, '');
    expect(ics).toContain(`UID:${uidDeReunion(reunion().id)}`);
    expect(ics).toContain('SEQUENCE:3');
    expect(ics).toContain('DTSTART:20261203T160000Z');
    expect(ics).toContain('STATUS:CONFIRMED');
  });
});

describe('[PQ.3.12] Lo que no salió se dice (nunca finge que avisó)', () => {
  it('el error de Google sin contraseña de aplicación, en palabras; el crudo no se publica', () => {
    const google = 'Invalid login: 534-5.7.9 Application-specific password required. For more information, go to https://support.google.com/mail/?p=InvalidSecondFactor';
    expect(porQueNoSalio('failed', google)).toBe('el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)');
    expect(porQueNoSalio('failed', 'connect ECONNREFUSED 1.2.3.4:465')).toBe('no se pudo conectar con el servidor de correo');
    expect(porQueNoSalio('failed', '550 5.1.1 The email account that you tried to reach does not exist')).toBe('el servidor de correo rechazó una de las direcciones');
    expect(porQueNoSalio('failed', 'algo raro')).toBe('el servidor de correo la rechazó');
    expect(porQueNoSalio('off', null)).toMatch(/apagado/);
    expect(porQueNoSalio('no_recipients', null)).toBe('nadie de la reunión tiene correo registrado');
    expect(porQueNoSalio('timeout', 'x')).toMatch(/puede que haya salido/);
    expect(porQueNoSalio('sent', null)).toBeNull();
  });

  it('se puede mandar otra vez sólo si está abierta, sin terminar y con alguien con correo', () => {
    const r = reunion();
    expect(sePuedeMandar(r, '2026-12-02T20:00:00Z', 2)).toEqual({ si: true, no: null });
    expect(sePuedeMandar(r, '2026-12-03T17:00:00Z', 2)).toEqual({ si: false, no: 'La reunión ya pasó.' });
    expect(sePuedeMandar({ ...r, status: 'cancelled' }, '2026-12-02T20:00:00Z', 2).no).toBe('La reunión está cancelada.');
    expect(sePuedeMandar({ ...r, status: 'held' }, '2026-12-02T20:00:00Z', 2).no).toBe('La reunión ya se realizó.');
    expect(sePuedeMandar(r, '2026-12-02T20:00:00Z', 0).no).toBe('Nadie de la reunión tiene correo registrado.');
  });
});
