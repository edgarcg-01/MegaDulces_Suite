import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import type { DetalleReunion, InvitacionReunion, ReunionVista } from '@megadulces/contracts';
import { InvitacionReunionComponent } from './invitacion-reunion.component';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { AuthService } from '../../../core/services/auth.service';

/** `[PQ.3.12]` La sección «Invitación por correo» del detalle de una reunión, montada. */
const reunion = (o: Partial<ReunionVista> = {}): ReunionVista => ({
  id: 'r1', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', kind: 'executive', status: 'scheduled', situacion: 'agendada',
  acciones: ['editar', 'cancelar'], date: '2026-12-03', start_time: '10:00', end_time: '11:00', starts_at: '2026-12-03T16:00:00Z',
  ends_at: '2026-12-03T17:00:00Z', mode: 'in_person', location: null, topics: [], work_plan_year: null,
  organizer: { user_id: 'U-OTRO', nombre: 'Otra Persona' },
  participants: [
    { id: 'p1', side: 'internal', user_id: 'U-YO', nombre: 'Yo Compras', area: 'compras', job_title: null, email: null, con_correo: false },
    { id: 'p2', side: 'supplier', user_id: null, nombre: 'Luis', area: null, job_title: null, email: 'luis@prov.mx', con_correo: true },
  ],
  minutes: null, minutes_by: null, minutes_at: null, cancelled_reason: null, cancelled_by: null, cancelled_at: null, choques: [], ...o,
});
const invitacion = (o: Partial<InvitacionReunion> = {}): InvitacionReunion => ({
  ultima: { motivo: 'agendada', estado: 'sent', a: [{ nombre: 'Luis', lado: 'supplier' }], faltan: [{ nombre: 'Yo Compras', lado: 'internal' }],
    por_que: null, cuando: '2026-12-02T18:00:00Z', por: 'Otra Persona' },
  sin_correo: [{ nombre: 'Yo Compras', lado: 'internal' }], se_puede_mandar: true, no_se_puede: null, ...o,
});

function montar(o: { detalle?: Partial<DetalleReunion>; agendar?: boolean; miCorreo?: string | null; errorCorreo?: boolean } = {}) {
  const api = {
    miCorreo: vi.fn(() => (o.errorCorreo ? throwError(() => ({ status: 403 })) : of({ email: o.miCorreo === undefined ? null : o.miCorreo }))),
    guardarMiCorreo: vi.fn((email: string) => of({ email })),
    calendario: vi.fn(() => of(new Blob(['BEGIN:VCALENDAR'], { type: 'text/calendar' }))),
    mandarInvitacion: vi.fn(() => of({ motivo: 'reenvio', estado: 'sent', a: [{ nombre: 'Luis', lado: 'supplier' }], faltan: [], por_que: null, cuando: '2026-12-02T19:00:00Z', por: 'Yo' })),
  };
  TestBed.configureTestingModule({
    imports: [InvitacionReunionComponent],
    providers: [{ provide: CitasProveedoresService, useValue: api }, { provide: AuthService, useValue: { user: signal({ sub: 'U-YO' }) } }],
  });
  const f = TestBed.createComponent(InvitacionReunionComponent);
  f.componentRef.setInput('detalle', { reunion: reunion(), anterior: null, invitacion: invitacion(), ...o.detalle } as DetalleReunion);
  f.componentRef.setInput('puedeAgendar', o.agendar ?? true);
  const cambios: number[] = [];
  f.componentInstance.cambio.subscribe(() => cambios.push(1));
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api, cambios };
}
const texto = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');
const botones = (el: Element, etiqueta: string) => [...el.querySelectorAll('button')].filter((b) => texto(b).trim() === etiqueta);

describe('[PQ.3.12] Invitación por correo · el detalle', () => {
  it('dice si llegó, a quién no le llega y ofrece agregarla y mandarla; ningún correo se publica', () => {
    const { el } = montar({ miCorreo: 'yo@md.mx' });
    const t = texto(el);
    expect(t).toContain('La invitación se mandó el miércoles 2 de diciembre (al agendarla, Otra Persona) a 1 persona.');
    expect(t).toContain('No le llega a Yo Compras: no tiene correo registrado.');
    expect(botones(el, 'Agregar a mi calendario')).toHaveLength(1);
    expect(botones(el, 'Mandar la invitación')).toHaveLength(1);
    expect(t).not.toContain('luis@prov.mx');
  });

  it('a mí, que voy y no tengo correo, me lo pide aquí (DC63); lo guarda en minúsculas y la reunión se vuelve a leer', () => {
    const { f, el, c, api, cambios } = montar({ miCorreo: null });
    expect(el.querySelector('#ir-mi-correo')).not.toBeNull();
    c.fCorreo = '  Yo@MegaDulces.com.mx ';
    c.guardarCorreo();
    expect(api.guardarMiCorreo).toHaveBeenCalledWith('yo@megadulces.com.mx');
    expect(cambios).toEqual([1]);
    f.detectChanges();
    expect(el.querySelector('#ir-mi-correo')).toBeNull();
    expect(c.aviso()).toMatch(/^Tu correo quedó guardado/);
  });

  it('un correo sin forma no se manda; si no se pudo leer mi correo, no se pide (no se adivina)', () => {
    const { c, api } = montar({ miCorreo: null });
    c.fCorreo = 'yo@md';
    c.guardarCorreo();
    expect(api.guardarMiCorreo).not.toHaveBeenCalled();
    expect(c.error()).toBe('Tu correo no tiene la forma nombre@dominio.mx.');
    TestBed.resetTestingModule();
    const sin = montar({ errorCorreo: true });
    expect(sin.el.querySelector('#ir-mi-correo')).toBeNull();
  });

  it('«Agregar a mi calendario» descarga el .ics de la reunión', () => {
    const crear = vi.fn(() => 'blob:x');
    const soltar = vi.fn();
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: soltar });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { c, api } = montar({ miCorreo: 'yo@md.mx' });
    c.agregar();
    expect(api.calendario).toHaveBeenCalledWith('r1');
    expect(crear).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(c.aviso()).toMatch(/^Se descargó la reunión/);
    click.mockRestore();
  });

  it('«Mandar la invitación»: llama a la API y la reunión se vuelve a leer; lo que pasó lo dice el estado, que se anuncia (sin repetirlo en un aviso)', () => {
    const { c, el, api, cambios } = montar({ miCorreo: 'yo@md.mx' });
    c.aviso.set('algo de antes');
    c.mandar();
    expect(api.mandarInvitacion).toHaveBeenCalledWith('r1');
    expect(c.aviso()).toBeNull();
    expect(cambios).toEqual([1]);
    expect(el.querySelector('.ir-estado')?.getAttribute('role')).toBe('status');
  });

  it('quien sólo consulta no la manda; una reunión que ya pasó no se agrega ni se manda', () => {
    const consulta = montar({ agendar: false, miCorreo: 'yo@md.mx' });
    expect(botones(consulta.el, 'Mandar la invitación')).toHaveLength(0);
    expect(botones(consulta.el, 'Agregar a mi calendario')).toHaveLength(1);
    TestBed.resetTestingModule();
    const paso = montar({ miCorreo: null, detalle: { reunion: reunion({ situacion: 'realizada', status: 'held' }), invitacion: invitacion({ se_puede_mandar: false, no_se_puede: 'La reunión ya se realizó.' }) } });
    expect(botones(paso.el, 'Agregar a mi calendario')).toHaveLength(0);
    expect(botones(paso.el, 'Mandar la invitación')).toHaveLength(0);
    // Ni me pide el correo para una reunión que ya pasó, ni dice a quién no le llega (ya no le sirve a nadie).
    expect(paso.el.querySelector('#ir-mi-correo')).toBeNull();
    expect(texto(paso.el)).not.toContain('No le llega');
    TestBed.resetTestingModule();
    const cancelada = montar({ miCorreo: 'yo@md.mx', detalle: { reunion: reunion({ situacion: 'cancelada', status: 'cancelled' }), invitacion: invitacion({ se_puede_mandar: false, no_se_puede: 'La reunión está cancelada.' }) } });
    expect(texto(cancelada.el)).not.toContain('No le llega');
    expect(texto(cancelada.el)).toContain('La invitación se mandó el miércoles 2 de diciembre');
  });
});
