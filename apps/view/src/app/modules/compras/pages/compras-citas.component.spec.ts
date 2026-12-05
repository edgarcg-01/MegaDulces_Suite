import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { AcuerdosDeReunion, AgendaCitas, ContactoProveedor, ContactosDelProveedor, DetalleReunion, OpcionesCitas, ReunionVista } from '@megadulces/contracts';
import { ComprasCitasComponent } from './compras-citas.component';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { AcuerdosProveedoresService } from '../acuerdos-proveedores.service';
import { VisitasProveedoresService } from '../visitas-proveedores.service';
import { ContactosProveedorService } from '../contactos-proveedor.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PQ.3.8]` Citas · C3 — la pantalla montada: la respuesta primero, la semana por día, los botones que dice la API y
 * sólo con la llave de agendar. (Los tipos de la plantilla los compila `check:templates-types`, no este TestBed.)
 */
const HOY = '2026-11-26';

const reunion = (o: Partial<ReunionVista> = {}): ReunionVista => ({
  id: 'r1', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', kind: 'executive', status: 'scheduled', situacion: 'agendada',
  acciones: ['editar', 'cancelar'], date: '2026-11-27', start_time: '10:00', end_time: '11:00', starts_at: '2026-11-27T16:00:00Z',
  ends_at: '2026-11-27T17:00:00Z', mode: 'in_person', location: 'Sala de juntas', topics: ['Precios 2027'], work_plan_year: null,
  organizer: { user_id: 'U-YO', nombre: 'Compras Prueba' },
  participants: [
    { id: 'p1', side: 'internal', user_id: 'U-YO', nombre: 'Compras Prueba', area: 'compras', job_title: null, email: null, con_correo: true, contact_role: null },
    { id: 'p2', side: 'supplier', user_id: null, nombre: 'Ejecutivo', area: null, job_title: 'Gerente', email: 'ejecutivo@prov.mx', con_correo: true, contact_role: null },
  ],
  minutes: null, minutes_by: null, minutes_at: null, cancelled_reason: null, cancelled_by: null, cancelled_at: null, choques: [], ...o,
});

const agenda = (o: Partial<AgendaCitas> = {}): AgendaCitas => ({
  hoy: HOY, semana: { desde: '2026-11-23', hasta: '2026-11-29' }, por_confirmar: 0,
  reuniones: [
    reunion(),
    reunion({ id: 'r2', start_time: '12:00', end_time: '13:00', starts_at: '2026-11-27T18:00:00Z', ends_at: '2026-11-27T19:00:00Z', supplier_name: 'Botanas de Prueba' }),
    reunion({ id: 'r3', date: '2026-11-25', situacion: 'sin_minuta', acciones: ['minuta', 'editar', 'cancelar'], supplier_name: 'Chocolates de Prueba' }),
  ],
  sin_minuta: { total: 1, tope: 50, reuniones: [reunion({ id: 'r3', date: '2026-11-25', situacion: 'sin_minuta', acciones: ['minuta', 'editar', 'cancelar'], supplier_name: 'Chocolates de Prueba' })] },
  ...o,
});

/** `[PQ.3.32.2]` La ficha del proveedor: ejecutivo con correo, cobranza sin correo, Mercadotecnia y gerente sin nadie. */
const contacto = (papel: ContactoProveedor['papel'], nombre: string | null, email: string | null): ContactoProveedor =>
  ({ papel, guardado: !!nombre, nombre, email, whatsapp: null, actualizado_por: null, actualizado: null });
const ficha = (): ContactosDelProveedor => ({ supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba',
  contactos: [contacto('ejecutivo', 'Ana Ejecutiva', 'ana@prov.mx'), contacto('cobranza', 'Luis Cobranza', null), contacto('mercadotecnia', null, null), contacto('gerente', null, null)],
  kepler: { measured: true, correo: null, telefonos: [], note: '' } });

function montar(o: { agenda?: AgendaCitas; agendar?: boolean; error?: boolean; reunion?: string; query?: Record<string, string>; detalle?: Partial<ReunionVista> } = {}) {
  const api = {
    agenda: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of(o.agenda ?? agenda()))),
    // [PQ.3.12] Con su invitación: la última no salió (Google sin contraseña) y a Beto no le llega.
    detalle: vi.fn((): ReturnType<CitasProveedoresService['detalle']> => of({ reunion: reunion(o.detalle), anterior: null, invitacion: { ultima: { motivo: 'agendada', estado: 'failed', a: [{ nombre: 'Compras Prueba', lado: 'internal' }, { nombre: 'Ejecutivo', lado: 'supplier' }], faltan: [{ nombre: 'Beto Prueba', lado: 'internal' }],
      por_que: 'el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)', cuando: '2026-11-26T18:00:00Z', por: 'Compras Prueba' },
      sin_correo: [{ nombre: 'Beto Prueba', lado: 'internal' }], se_puede_mandar: true, no_se_puede: null } } as DetalleReunion)),
    opciones: vi.fn(() => of({ personas: [{ user_id: 'U-YO', nombre: 'Compras Prueba', puesto: 'gerente_compras', area: 'compras' }] } as OpcionesCitas)),
    proveedores: vi.fn(() => of({ proveedores: [], tope: 20 })),
    agendar: vi.fn(() => of({ id: 'nueva', choques: [], invitacion: { motivo: 'agendada', estado: 'off', a: [{ nombre: 'Compras Prueba', lado: 'internal' }], faltan: [],
      por_que: 'el correo de la Suite está apagado (sin configurar): no se intentó', cuando: '2026-11-26T18:00:00Z', por: 'Compras Prueba' } })),
    // [PQ.3.12] Mi correo (de Mesa de Servicio), «agregar a mi calendario» y mandar la invitación.
    miCorreo: vi.fn(() => of({ email: 'compras@prueba.mx' })), guardarMiCorreo: vi.fn(), calendario: vi.fn(), mandarInvitacion: vi.fn(),
    editar: vi.fn(), confirmar: vi.fn(() => of({ id: 'r1' })), minuta: vi.fn(() => of({ id: 'r3' })), cancelar: vi.fn(() => of({ id: 'r1' })),
  };
  // `[PQ.3.10]` Los acuerdos de la reunión que se abre (el detalle los pide a su propio servicio).
  const deReunion: AcuerdosDeReunion = {
    hoy: HOY, meeting_id: 'r1', meeting_date: '2026-11-27', no_recibe: 'Esta reunión todavía no pasa. Cuando se reúnan, escribe su minuta: con eso queda realizada y aquí mismo capturas sus acuerdos.',
    organizer: { user_id: 'U-YO', nombre: 'Compras Prueba' }, acuerdos: [],
    del_proveedor: { total: 1, tope: 50, acuerdos: [{
      id: 'a1', meeting_id: 'r0', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', meeting_date: '2026-11-20', area: 'supplier',
      description: 'Mandar la lista de precios 2027', supplier_contact: 'Ejecutivo', assigned_to: { user_id: 'U-YO', nombre: 'Compras Prueba' },
      due_date: '2026-11-25', status: 'pending', situacion: 'vencido', acciones: ['iniciar', 'cumplir', 'cancelar', 'editar'],
      closed_by: null, closed_at: null, closing_note: null, assigned_by: 'Compras Prueba', assigned_at: '2026-11-20T18:00:00Z', mktn001: null,
    }] },
  };
  const acuerdos = { deReunion: vi.fn(() => of(deReunion)), capturar: vi.fn() };
  // `[PQ.3.13]` La vista de visitas por WhatsApp (sólo se monta en `?vista=visitas`): nada espera respuesta.
  const visitas = {
    lista: vi.fn(() => of({ hoy: HOY, esperando: [], recientes: { total: 0, tope: 30, ofertas: [] },
      mi_horario: { user_id: 'U-YO', nombre: 'Compras Prueba', rangos: [], actualizado_por: null, actualizado_at: null } })),
    huecos: vi.fn(() => of({ host: { user_id: 'U-YO', nombre: 'Compras Prueba' }, kind: 'executive', duracion_min: 60, huecos: [], falta: 'Sin horario.' })),
    contacto: vi.fn(() => of({ supplier_code: 'PRV01', supplier_name: null, ejecutivo: null, telefonos_kepler: [] })),
  };
  const contactos = { leer: vi.fn(() => of(ficha())), guardar: vi.fn() };
  const agendar = o.agendar ?? true;
  const perms = { has$: (p: string) => signal(p === Permission.COMPRAS_CITAS_AGENDAR ? agendar : true), has: () => true, isAdmin: () => false };
  TestBed.configureTestingModule({
    imports: [ComprasCitasComponent],
    providers: [
      provideRouter([]), { provide: CitasProveedoresService, useValue: api }, { provide: PermissionsService, useValue: perms },
      { provide: AuthService, useValue: { user: signal({ sub: 'U-YO' }) } },
      { provide: AcuerdosProveedoresService, useValue: acuerdos },
      { provide: VisitasProveedoresService, useValue: visitas },
      { provide: ContactosProveedorService, useValue: contactos },
      ...(o.reunion || o.query
        ? [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.query ?? { reunion: o.reunion as string }) } } }]
        : []),
    ],
  });
  const f = TestBed.createComponent(ComprasCitasComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api, acuerdos, visitas, contactos };
}

const texto = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');
const botones = (el: HTMLElement, etiqueta: string) => [...el.querySelectorAll('button')].filter((b) => texto(b).trim() === etiqueta);

describe('[PQ.3.8] Citas · la pantalla', () => {
  it('abre con la respuesta: la semana y lo pendiente de antes', () => {
    const { el } = montar();
    expect(texto(el.querySelector('.ct-respuesta') as HTMLElement)).toBe('Esta semana: 3 reuniones. 1 reunión ya pasó sin minuta.');
  });

  it('la semana por hora, con el día pintado sólo en el primer renglón de cada día', () => {
    const { el } = montar();
    const filas = [...el.querySelectorAll('tbody tr')];
    expect(filas).toHaveLength(3);
    // El orden lo da la API (por inicio); la pantalla no reordena.
    expect(filas.map((f) => texto(f.querySelector('.ct-link') as HTMLElement).trim())).toEqual(['Dulcería de Prueba', 'Botanas de Prueba', 'Chocolates de Prueba']);
    expect(filas.map((f) => !!f.querySelector('.ct-dia'))).toEqual([true, false, true]);
  });

  it('los botones son los que dice la API, y sólo con la llave de agendar', () => {
    const conLlave = montar();
    expect(botones(conLlave.el, 'Escribir minuta')).toHaveLength(1); // sólo la que ya pasó
    expect(botones(conLlave.el, 'Agendar reunión').length).toBeGreaterThanOrEqual(1);
    TestBed.resetTestingModule();
    const sinLlave = montar({ agendar: false });
    expect(botones(sinLlave.el, 'Escribir minuta')).toHaveLength(0);
    expect(botones(sinLlave.el, 'Agendar reunión')).toHaveLength(0);
  });

  it('«Sin minuta» muestra lo pendiente de cualquier semana, con cuánto hace', () => {
    const { c, f, el } = montar();
    c.irAVista('sin_minuta');
    f.detectChanges();
    const filas = [...el.querySelectorAll('tbody tr')];
    expect(filas).toHaveLength(1);
    expect(texto(filas[0])).toContain('ayer'); // del 25, vista el 26
  });

  it('con error, no dibuja la respuesta ni un cero: lo dice', () => {
    const { el } = montar({ error: true });
    expect(el.querySelector('.ct-respuesta')).toBeNull();
    expect(el.querySelector('app-metric-strip')).toBeNull();
  });

  it('semana vacía: lo dice y ofrece agendar (a quien puede)', () => {
    const { el } = montar({ agenda: agenda({ reuniones: [], sin_minuta: { total: 0, tope: 50, reuniones: [] } }) });
    expect(texto(el)).toContain('Sin reuniones en esta semana');
    expect(texto(el.querySelector('.ct-respuesta') as HTMLElement)).toBe('Esta semana: sin reuniones.');
  });

  it('agendar manda el payload que espera la API (hora de México en texto, gente con área)', () => {
    const { c, api } = montar();
    c.abrirNueva();
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.fFecha = new Date(2026, 11, 2);
    c.fInicio = '10:00';
    c.fFin = '11:30';
    c.fTemas = ['Precios 2027', '  '];
    c.fProveedorGente = [{ id: null, name: 'Ejecutivo', job_title: '', email: ' Ejecutivo@Prov.mx ', contact_role: null }];
    expect(c.falta()).toBeNull();
    c.guardar();
    expect(api.agendar).toHaveBeenCalledWith({
      supplier_code: 'PRV01', kind: 'executive', status: 'scheduled', date: '2026-12-02', start_time: '10:00', end_time: '11:30',
      mode: 'in_person', location: null, topics: ['Precios 2027'], work_plan_year: null,
      participants: [
        { id: null, side: 'internal', user_id: 'U-YO', area: 'compras' },
        { id: null, side: 'supplier', name: 'Ejecutivo', job_title: null, email: 'Ejecutivo@Prov.mx', contact_role: null },
      ],
    });
    // [PQ.3.12] El aviso dice qué pasó con la invitación.
    expect(c.aviso()).toBe('Reunión agendada. La invitación no salió: el correo de la Suite está apagado (sin configurar): no se intentó.');
  });

  it('un renglón nuevo que nadie llenó no cuenta: no frena ni se manda; uno a medias sí se revisa', () => {
    const { c, api } = montar();
    c.abrirNueva();
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.fFecha = new Date(2026, 11, 2);
    c.fInternos.push({ id: null, user_id: null, area: null });
    expect(c.fProveedorGente).toEqual([{ id: null, name: '', job_title: '', email: '', contact_role: null }]);
    expect(c.falta()).toBeNull();
    c.guardar();
    expect(api.agendar.mock.calls[0][0].participants).toEqual([{ id: null, side: 'internal', user_id: 'U-YO', area: 'compras' }]);
    c.fProveedorGente = [{ id: null, name: '', job_title: 'Gerente', email: '', contact_role: null }];
    expect(c.falta()).toBe('Escribe el nombre de cada quien va por el proveedor (o quita el renglón).');
  });

  it('[PQ.3.32.2] al elegir el proveedor de una reunión nueva, va su ejecutivo de la ficha (con su correo y su papel); el resto, a un clic', () => {
    const { f, c, el, contactos } = montar();
    c.abrirNueva();
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.proveedorElegido();
    f.detectChanges();
    expect(contactos.leer).toHaveBeenCalledWith('PRV01');
    expect(c.fProveedorGente).toEqual([{ id: null, name: 'Ana Ejecutiva', job_title: '', email: 'ana@prov.mx', contact_role: 'ejecutivo' }]);
    // Ya está el ejecutivo: de la ficha queda la cobranza (los papeles sin nadie no se ofrecen).
    expect(c.deLaFicha().map((x) => x.papel)).toEqual(['cobranza']);
    expect(texto(document.body.querySelector('.ct-ficha') as HTMLElement)).toContain('+ Cobranza: Luis Cobranza (sin correo)');
    void el;
    c.agregarDeFicha(c.deLaFicha()[0]);
    expect(c.fProveedorGente.map((p) => [p.name, p.contact_role])).toEqual([['Ana Ejecutiva', 'ejecutivo'], ['Luis Cobranza', 'cobranza']]);
    expect(c.deLaFicha()).toEqual([]);
  });

  it('[PQ.3.32.2] si ya escribieron a alguien del proveedor, la ficha no lo pisa; y el papel viaja en lo que se guarda', () => {
    const { c, api } = montar();
    c.abrirNueva();
    c.fProveedorGente = [{ id: null, name: 'Otro', job_title: '', email: 'otro@prov.mx', contact_role: 'gerente' }];
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.proveedorElegido();
    expect(c.fProveedorGente.map((p) => p.name)).toEqual(['Otro']);
    c.fFecha = new Date(2026, 11, 2);
    c.guardar();
    expect(api.agendar.mock.calls[0][0].participants[1]).toEqual({ id: null, side: 'supplier', name: 'Otro', job_title: null, email: 'otro@prov.mx', contact_role: 'gerente' });
  });

  it('[PQ.3.32.2] lo propuesto de un proveedor que nadie tocó se reemplaza al cambiar de proveedor', () => {
    const { c, contactos } = montar();
    c.abrirNueva();
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.proveedorElegido();
    contactos.leer.mockReturnValueOnce(of({ ...ficha(), supplier_code: 'PRV02', contactos: [contacto('ejecutivo', 'Beto Otro', null), contacto('cobranza', null, null), contacto('mercadotecnia', null, null), contacto('gerente', null, null)] }));
    c.fProveedor = { code: 'PRV02', name: 'Otro proveedor', etiqueta: 'Otro proveedor · PRV02' };
    c.proveedorElegido();
    expect(c.fProveedorGente.map((p) => [p.name, p.contact_role])).toEqual([['Beto Otro', 'ejecutivo']]);
  });

  it('[PQ.3.32.2] dos con el mismo papel: lo dice antes de mandar (el mismo texto que la API)', () => {
    const { c, api } = montar();
    c.abrirNueva();
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.fFecha = new Date(2026, 11, 2);
    c.fProveedorGente = [{ id: null, name: 'Uno', job_title: '', email: '', contact_role: 'cobranza' }, { id: null, name: 'Dos', job_title: '', email: '', contact_role: 'cobranza' }];
    expect(c.falta()).toBe('Dos personas del proveedor con el papel «Cobranza»: la ficha guarda una por papel.');
    c.guardar();
    expect(api.agendar).not.toHaveBeenCalled();
  });

  it('[PQ.3.32.2] el detalle dice el papel de la gente del proveedor', () => {
    const { f, el } = montar({ reunion: 'r1', detalle: { participants: [
      { id: 'p1', side: 'internal', user_id: 'U-YO', nombre: 'Compras Prueba', area: 'compras', job_title: null, email: null, con_correo: true, contact_role: null },
      { id: 'p2', side: 'supplier', user_id: null, nombre: 'Ana Ejecutiva', area: null, job_title: null, email: 'ana@prov.mx', con_correo: true, contact_role: 'ejecutivo' },
    ] } });
    f.detectChanges();
    expect(texto(el.querySelector('.ct-gente') as HTMLElement)).toContain('Ana Ejecutiva · Proveedor, Ejecutivo de ventas');
  });

  it('[PQ.3.10] ?reunion= abre esa reunión, con sus acuerdos: si no recibe, dice por qué; y lo abierto con el proveedor', () => {
    const { f, el, api, acuerdos } = montar({ reunion: 'r1' });
    f.detectChanges();
    expect(api.detalle).toHaveBeenCalledWith('r1');
    expect(acuerdos.deReunion).toHaveBeenCalledWith('r1');
    const t = texto(el);
    expect(t).toContain('Acuerdos de esta reunión');
    expect(t).toContain('Esta reunión todavía no pasa. Cuando se reúnan, escribe su minuta');
    expect(t).toContain('Sigue abierto con este proveedor, de otras reuniones (1)');
    expect(t).toContain('Mandar la lista de precios 2027');
    // Agendada: no se ofrece capturar (la misma regla que frena la escritura).
    expect(botones(el, 'Capturar acuerdo')).toHaveLength(0);
  });

  it('[PQ.3.12] el detalle dice si la invitación llegó y por qué no, a quién no le llega, y ofrece agregarla y mandarla', () => {
    const { f, el, api } = montar({ reunion: 'r1' });
    f.detectChanges();
    const t = texto(el);
    expect(t).toContain('Invitación por correo');
    expect(t).toContain('La invitación no salió el jueves 26 de noviembre (al agendarla, Compras Prueba): el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas).');
    expect(t).toContain('No le llega a Beto Prueba: no tiene correo registrado.');
    expect(botones(el, 'Agregar a mi calendario')).toHaveLength(1);
    expect(botones(el, 'Mandar la invitación')).toHaveLength(1);
    expect(api.miCorreo).toHaveBeenCalled();
    // Ningún correo se publica en el detalle (el del proveedor se ve al editar).
    expect(t).not.toContain('ejecutivo@prov.mx');
  });

  it('[PQ.3.12] editar conserva el correo de quien va por el proveedor (sin él, se borraría en silencio)', () => {
    const { c } = montar();
    c.abrirEditar(reunion());
    expect(c.fProveedorGente).toEqual([{ id: 'p2', name: 'Ejecutivo', job_title: 'Gerente', email: 'ejecutivo@prov.mx', contact_role: null }]);
  });

  it('[PQ.3.32.2] editar conserva el papel; no propone a nadie, la ficha queda a un clic', () => {
    const { c, contactos } = montar();
    c.abrirEditar(reunion({ participants: [
      { id: 'p1', side: 'internal', user_id: 'U-YO', nombre: 'Compras Prueba', area: 'compras', job_title: null, email: null, con_correo: true, contact_role: null },
      { id: 'p2', side: 'supplier', user_id: null, nombre: 'Luis Cobranza', area: null, job_title: null, email: null, con_correo: false, contact_role: 'cobranza' },
    ] }));
    expect(contactos.leer).toHaveBeenCalledWith('PRV01');
    expect(c.fProveedorGente).toEqual([{ id: 'p2', name: 'Luis Cobranza', job_title: '', email: '', contact_role: 'cobranza' }]);
    expect(c.deLaFicha().map((x) => x.papel)).toEqual(['ejecutivo']);
  });

  it('sin proveedor no se puede guardar (y no llama a la API)', () => {
    const { c, api } = montar();
    c.abrirNueva();
    c.fFecha = new Date(2026, 11, 2);
    expect(c.falta()).toBe('Elige el proveedor.');
    c.guardar();
    expect(api.agendar).not.toHaveBeenCalled();
  });

  it('[PQ.3.9] ?agendar= (desde Revisión) abre «Agendar» con el proveedor y la revisión de negocio; un tipo raro no; sin la llave, nada', () => {
    const { c } = montar({ query: { agendar: 'PRV01', nombre: 'Dulcería de Prueba', tipo: 'business_review' } });
    expect(c.dlg()).toBe(true);
    expect(c.fProveedor).toEqual({ code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' });
    expect(c.fTipo).toBe('business_review');
    TestBed.resetTestingModule();
    const raro = montar({ query: { agendar: 'PRV01', tipo: 'otra_cosa' } });
    expect(raro.c.fTipo).toBe('executive');
    expect(raro.c.fProveedor?.etiqueta).toBe('Clave PRV01');
    TestBed.resetTestingModule();
    const sin = montar({ agendar: false, query: { agendar: 'PRV01', tipo: 'business_review' } });
    expect(sin.c.dlg()).toBe(false);
  });

  it('[PQ.3.10.2] el día en que se escribió la minuta es el de México: a las 20:50 del martes 1 no dice «miércoles 2»', () => {
    const { f, el } = montar({ reunion: 'r1', detalle: { status: 'held', minutes: 'Se revisaron precios.', minutes_by: 'Compras Prueba', minutes_at: '2026-12-02T02:50:00Z' } });
    f.detectChanges();
    expect(texto(el)).toContain('La escribió Compras Prueba el martes 1 de diciembre.');
  });

  it('[PQ.3.10.1] guardar la minuta desde la LISTA abre el detalle de esa reunión: ahí se capturan sus acuerdos', () => {
    const { c, api } = montar();
    expect(c.abierta()).toBeNull();
    const r3 = c.agenda()!.sin_minuta.reuniones[0];
    c.abrirMinuta(r3);
    c.fMinuta = 'Se revisó la lista de precios.';
    c.guardarMinuta();
    expect(api.minuta).toHaveBeenCalledWith('r3', 'Se revisó la lista de precios.');
    expect(api.detalle).toHaveBeenCalledWith('r3');
    expect(c.dlgMinuta()).toBe(false);
    expect(c.aviso()).toBe('Minuta guardada: la reunión con Chocolates de Prueba quedó realizada. Ya puedes capturar sus acuerdos en su detalle.');
  });

  it('[PQ.3.11] ?tipo=work_plan&anio= (desde el plan de trabajo) pone el plan con su año; un año que Citas no ofrece se queda con el propuesto', () => {
    const base = montar({ query: { agendar: 'PRV01', tipo: 'work_plan' } });
    const [y0, y1] = base.c.anios();
    expect(base.c.fAnio).toBe(y1); // sin año, el propuesto (el siguiente)
    TestBed.resetTestingModule();
    const con = montar({ query: { agendar: 'PRV01', nombre: 'Dulcería de Prueba', tipo: 'work_plan', anio: String(y0) } });
    expect(con.c.fTipo).toBe('work_plan');
    expect(con.c.fAnio).toBe(y0);
    TestBed.resetTestingModule();
    const raro = montar({ query: { agendar: 'PRV01', tipo: 'work_plan', anio: '2099' } });
    expect(raro.c.fAnio).toBe(y1);
  });
});

describe('[PQ.3.13] Citas · la vista «Visitas por WhatsApp»', () => {
  it('abre en la semana; las visitas no se piden hasta elegirlas', () => {
    const { el, visitas } = montar();
    expect(el.querySelector('app-visitas-whatsapp')).toBeNull();
    expect(visitas.lista).not.toHaveBeenCalled();
  });

  it('?vista=visitas la abre en lugar de la agenda (su respuesta es la suya) y dice cuántas esperan en el conteo', () => {
    const { el, c, visitas } = montar({ query: { vista: 'visitas' } });
    expect(c.vista()).toBe('visitas');
    expect(el.querySelector('app-visitas-whatsapp')).not.toBeNull();
    expect(el.querySelector('.ct-respuesta')).toBeNull();
    expect(el.querySelector('.ct-table')).toBeNull();
    expect(visitas.lista).toHaveBeenCalled();
    expect(c.opcionesVista().find((o) => o.value === 'visitas')?.count).toBe(0);
  });

  it('el enlace de Revisión o de un acuerdo (&visita=pedir&proveedor=) abre las visitas con el pedido', () => {
    const { c } = montar({ query: { visita: 'pedir', proveedor: 'PRV01', motivo: 'Revisar el surtido' } });
    expect(c.vista()).toBe('visitas');
    expect(c.pedidoVisita).toEqual({ origin: 'mega_dulces', proveedor: { code: 'PRV01', name: null }, tipo: null, acuerdo: null, motivo: 'Revisar el surtido' });
  });

  it('al agendar una visita, la agenda se vuelve a leer y la visita se abre en su detalle', () => {
    const { c, api } = montar();
    c.visitaAgendada('m9');
    expect(api.agenda).toHaveBeenCalledTimes(2);
    expect(api.detalle).toHaveBeenCalledWith('m9');
  });

  it('«Ver la visita» de una cerrada la abre en su detalle sin salir de la vista (prueba visual: el enlace no la abría)', () => {
    const { f, c, api } = montar({ query: { vista: 'visitas' } });
    const hijo = f.debugElement.query((d) => d.name === 'app-visitas-whatsapp');
    expect(hijo).not.toBeNull();
    hijo.componentInstance.verVisita.emit('m7');
    expect(api.detalle).toHaveBeenCalledWith('m7');
    expect(c.vista()).toBe('visitas');
  });
});
