import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { HuecosVisita, ListaVisitas, OfertaVisita } from '@megadulces/contracts';
import { VisitasWhatsappComponent } from './visitas-whatsapp.component';
import { VisitasProveedoresService } from '../visitas-proveedores.service';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { AuthService } from '../../../core/services/auth.service';
import type { PedidoDeVisita } from '../visitas-proveedores';

/**
 * `[PQ.3.13]` Visitas por WhatsApp · C3 — la vista montada: la respuesta y mi horario arriba, «Eligió este» sólo en lo que
 * no ha pasado y sólo a quien agenda, ofrecer/pedir con lo que falta dicho antes de mandar, el mensaje listo con su liga, el
 * horario y cancelar con nota. (Los tipos de la plantilla los compila el build de la vista, no este TestBed.)
 */
const oferta = (o: Partial<OfertaVisita> = {}): OfertaVisita => ({
  id: 'o1', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', kind: 'executive', work_plan_year: null, origin: 'supplier', reason: null,
  host: { user_id: 'U-YO', nombre: 'Ana Compras' }, executive_name: 'Luis Ejecutivo', executive_whatsapp: '523312345678', status: 'waiting',
  situacion: 'esperando',
  horarios: [
    { id: 's1', position: 1, date: '2026-12-01', start_time: '10:00', end_time: '11:00', paso: true },
    { id: 's2', position: 2, date: '2026-12-08', start_time: '10:00', end_time: '11:00', paso: false },
    { id: 's3', position: 3, date: '2026-12-08', start_time: '11:00', end_time: '12:00', paso: false },
  ],
  mensaje: 'Hola, Luis Ejecutivo.', whatsapp_url: 'https://wa.me/523312345678?text=Hola', meeting_id: null, agreement_id: null,
  created_by: 'Ana Compras', created_at: '2026-12-01T18:00:00Z', closed_by: null, closed_at: null, closing_note: null, ...o,
});

const lista = (o: Partial<ListaVisitas> = {}): ListaVisitas => ({
  hoy: '2026-12-02',
  esperando: [oferta(), oferta({ id: 'o2', supplier_name: 'Botanas de Prueba', origin: 'mega_dulces', reason: 'Revisar el surtido', situacion: 'vencida',
    horarios: [{ id: 's9', position: 1, date: '2026-12-01', start_time: '09:00', end_time: '10:00', paso: true }] })],
  recientes: { total: 3, tope: 30, ofertas: [oferta({ id: 'o3', status: 'scheduled', situacion: 'agendada', meeting_id: 'm1', closed_at: '2026-12-01T19:00:00Z', closed_by: 'Ana Compras' })] },
  mi_horario: { user_id: 'U-YO', nombre: 'Ana Compras', rangos: [{ weekday: 2, start_time: '10:00', end_time: '14:00' }, { weekday: 4, start_time: '10:00', end_time: '14:00' }], actualizado_por: 'Ana Compras', actualizado_at: '2026-12-01T18:00:00Z' },
  ...o,
});

const huecos = (o: Partial<HuecosVisita> = {}): HuecosVisita => ({
  host: { user_id: 'U-YO', nombre: 'Ana Compras' }, kind: 'executive', duracion_min: 60,
  huecos: [{ date: '2026-12-08', start_time: '10:00', end_time: '11:00' }, { date: '2026-12-08', start_time: '11:00', end_time: '12:00' }, { date: '2026-12-10', start_time: '10:00', end_time: '11:00' }],
  falta: null, ...o,
});

function montar(o: { agendar?: boolean; lista?: ListaVisitas; error?: boolean; huecos?: HuecosVisita; pedido?: PedidoDeVisita | null } = {}) {
  const api = {
    lista: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of(o.lista ?? lista()))),
    huecos: vi.fn(() => of(o.huecos ?? huecos())),
    contacto: vi.fn((code: string) => of({ supplier_code: code, supplier_name: 'Dulcería de Prueba',
      ejecutivo: { supplier_code: code, name: 'Luis Guardado', whatsapp: '523311112222', updated_by: 'Ana', updated_at: '2026-12-01T18:00:00Z' }, telefonos_kepler: ['33 3333 3333'] })),
    ofrecer: vi.fn(() => of(oferta({ id: 'nueva', mensaje: 'Hola, Luis Guardado. Le escribe Ana Compras…' }))),
    elegir: vi.fn(() => of({ id: 'm9', choques: [], oferta: oferta({ status: 'scheduled', situacion: 'agendada' }) })),
    cancelar: vi.fn(() => of(oferta({ status: 'cancelled', situacion: 'cancelada' }))),
    guardarHorario: vi.fn((rangos: unknown) => of({ user_id: 'U-YO', nombre: 'Ana Compras', rangos, actualizado_por: 'Ana', actualizado_at: 'x' })),
    horario: vi.fn(),
  };
  const citas = {
    opciones: vi.fn(() => of({ personas: [
      { user_id: 'U-YO', nombre: 'Ana Compras', puesto: 'gerente_compras', area: 'compras', agenda: true },
      { user_id: 'U-DIR', nombre: 'Dirección', puesto: 'direccion', area: 'direccion', agenda: false },
    ] })),
    proveedores: vi.fn(() => of({ proveedores: [{ code: 'PRV01', name: 'Dulcería de Prueba' }], tope: 20 })),
  };
  TestBed.configureTestingModule({
    imports: [VisitasWhatsappComponent],
    providers: [
      provideRouter([]), { provide: VisitasProveedoresService, useValue: api }, { provide: CitasProveedoresService, useValue: citas },
      { provide: AuthService, useValue: { user: signal({ sub: 'U-YO' }) } },
    ],
  });
  const f = TestBed.createComponent(VisitasWhatsappComponent);
  f.componentRef.setInput('puedeAgendar', o.agendar ?? true);
  if (o.pedido !== undefined) f.componentRef.setInput('pedido', o.pedido);
  const agendadas: string[] = [];
  const cuantas: number[] = [];
  f.componentInstance.agendada.subscribe((x) => agendadas.push(x));
  f.componentInstance.cuantas.subscribe((x) => cuantas.push(x));
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api, citas, agendadas, cuantas };
}

const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const botones = (el: Element, etiqueta: string) => [...el.querySelectorAll('button')].filter((b) => texto(b).trim() === etiqueta);

describe('[PQ.3.13] Visitas por WhatsApp · la vista', () => {
  it('abre con la respuesta, mi horario en una línea y cuántas esperan (para el conteo de Citas)', () => {
    const { el, cuantas } = montar();
    expect(texto(el.querySelector('.vw-respuesta')).trim()).toBe('1 visita espera respuesta del proveedor; 1 se venció: sus horarios pasaron sin respuesta.');
    expect(texto(el.querySelector('.vw-horario'))).toContain('Tu horario de visitas: martes y jueves de 10:00 a 14:00.');
    expect(cuantas).toEqual([2]);
  });

  it('con error no dibuja la respuesta (ni un cero)', () => {
    const { el } = montar({ error: true });
    expect(el.querySelector('.vw-respuesta')).toBeNull();
  });

  it('sin horario lo dice y ofrece declararlo', () => {
    const { el } = montar({ lista: lista({ mi_horario: { user_id: 'U-YO', nombre: 'Ana', rangos: [], actualizado_por: null, actualizado_at: null } }) });
    expect(texto(el.querySelector('.vw-horario'))).toContain('No tienes horario de visitas: sin él no se pueden ofrecer horarios.');
    expect(botones(el, 'Declarar mi horario')).toHaveLength(1);
  });

  it('«Eligió este» sólo en los horarios que no han pasado, y sólo a quien agenda; lo que pasó se dice', () => {
    const con = montar();
    const fila = con.el.querySelector('.vw-table tbody tr') as Element;
    expect(botones(fila, 'Eligió este')).toHaveLength(2);
    expect(texto(fila)).toContain('ya pasó');
    expect(texto(fila)).toContain('Luis Ejecutivo');
    expect(con.el.querySelector('a[href^="https://wa.me/523312345678"]')).not.toBeNull();
    TestBed.resetTestingModule();
    const sin = montar({ agendar: false });
    expect(botones(sin.el, 'Eligió este')).toHaveLength(0);
    expect(botones(sin.el, 'Ofrecer horarios')).toHaveLength(0);
  });

  it('marcar el que eligió: manda el horario, avisa y entrega la reunión a Citas', () => {
    const { c, api, agendadas } = montar();
    const o = c.esperando()[0];
    c.elegir(o, o.horarios[1]);
    expect(api.elegir).toHaveBeenCalledWith('o1', 's2');
    expect(c.aviso()).toBe('Visita agendada con Dulcería de Prueba el martes 8 de diciembre, de 10:00 a 11:00.');
    expect(agendadas).toEqual(['m9']);
    expect(api.lista).toHaveBeenCalledTimes(2);
  });

  it('[PQ.3.12.1] la visita elegida dice qué pasó con la invitación por correo, con la frase de Citas', () => {
    const inv = (estado: 'sent' | 'off' | 'failed', por_que: string | null) => ({
      motivo: 'agendada' as const, estado, a: [{ nombre: 'Ana Compras', lado: 'internal' as const }, { nombre: 'Beto Compras', lado: 'internal' as const }],
      faltan: [{ nombre: 'Luis Ejecutivo', lado: 'supplier' as const }], por_que, cuando: '2026-12-03T18:00:00Z', por: 'Ana Compras',
    });
    const casos: [ReturnType<typeof inv> | null, string][] = [
      [inv('sent', null), ' La invitación salió a 2 personas.'],
      [inv('off', 'el correo de la Suite está apagado (sin configurar): no se intentó'),
        ' La invitación no salió: el correo de la Suite está apagado (sin configurar): no se intentó.'],
      [null, ''],
    ];
    for (const [invitacion, cola] of casos) {
      const { c, api } = montar();
      api.elegir.mockReturnValueOnce(of({ id: 'm9', choques: [], invitacion, oferta: oferta({ status: 'scheduled', situacion: 'agendada' }) }) as never);
      const o = c.esperando()[0];
      c.elegir(o, o.horarios[1]);
      expect(c.aviso()).toBe(`Visita agendada con Dulcería de Prueba el martes 8 de diciembre, de 10:00 a 11:00.${cola}`);
      TestBed.resetTestingModule();
    }
  });

  it('las cerradas hace poco: «Ver la visita» le pide a Citas abrir su detalle (un enlace a la misma página no la abría)', () => {
    const { f, el } = montar();
    const vistas: string[] = [];
    f.componentInstance.verVisita.subscribe((x) => vistas.push(x));
    expect(texto(el.querySelector('.vw-cerradas'))).toContain('Se agendó el martes 1 de diciembre por Ana Compras.');
    expect(el.querySelector('.vw-cerradas a[href*="reunion="]')).toBeNull();
    const b = botones(el.querySelector('.vw-cerradas') as Element, 'Ver la visita');
    expect(b).toHaveLength(1);
    b[0].click();
    expect(vistas).toEqual(['m1']);
    expect(texto(el)).toContain('Se ven las 1 cerradas más recientes de 3.');
  });

  it('el horario de visitas sólo a quien las recibe (quien agenda): Dirección, que consulta, no lo ve', () => {
    const { el } = montar({ agendar: false });
    expect(el.querySelector('.vw-respuesta')).not.toBeNull();
    expect(el.querySelector('.vw-horario')).toBeNull();
  });
});

describe('[PQ.3.13] ofrecer horarios y pedir visita', () => {
  it('pedir visita: lo que falta se dice antes de mandar; con todo, manda el payload de la API y muestra el mensaje', () => {
    const { c, api } = montar();
    c.abrirOferta('mega_dulces');
    expect(c.dlgOferta()).toBe(true);
    expect(c.fHost).toBe('U-YO'); // quien recibe: yo, que agendo (Dirección no agenda: no se ofrece)
    expect(c.personasOpciones().map((p) => p.value)).toEqual(['U-YO']);
    expect(c.falta()).toBe('Elige el proveedor.');
    c.fProveedor = { code: 'PRV01', name: 'Dulcería de Prueba', etiqueta: 'Dulcería de Prueba · PRV01' };
    c.elegirProveedor();
    expect(c.fEjecutivo).toBe('Luis Guardado'); // el ejecutivo guardado (DC58)
    expect(c.fWhatsapp).toBe('3311112222');
    expect(c.telefonosKepler()).toEqual(['33 3333 3333']);
    expect(c.falta()).toBe('Escribe el motivo: para qué necesitamos que venga.');
    c.guardarOferta();
    expect(api.ofrecer).not.toHaveBeenCalled();
    c.fMotivo = 'Revisar el surtido de diciembre';
    expect(c.falta()).toBeNull();
    c.guardarOferta();
    expect(api.ofrecer).toHaveBeenCalledWith({
      supplier_code: 'PRV01', kind: 'executive', work_plan_year: null, origin: 'mega_dulces', reason: 'Revisar el surtido de diciembre',
      host_user_id: 'U-YO', executive: { name: 'Luis Guardado', whatsapp: '3311112222' }, agreement_id: null,
    });
    expect(c.hecha()?.mensaje).toContain('Le escribe Ana Compras');
  });

  it('sin huecos no se puede mandar: dice por qué (sin horario, la Suite no inventa)', () => {
    const { c } = montar({ huecos: huecos({ huecos: [], falta: 'Ana Compras no tiene horario de visitas declarado: sin él la Suite no inventa huecos.' }) });
    c.abrirOferta('supplier');
    c.fProveedor = { code: 'PRV01', name: null, etiqueta: 'Clave PRV01' };
    c.fEjecutivo = 'Luis';
    expect(c.falta()).toBe('Ana Compras no tiene horario de visitas declarado: sin él la Suite no inventa huecos.');
  });

  it('el plan de trabajo pide su año; cambiar el tipo vuelve a pedir los huecos', () => {
    const { c, api } = montar();
    c.abrirOferta('supplier');
    const antes = api.huecos.mock.calls.length;
    c.cambiarTipo('work_plan');
    expect(c.fAnio).toBe(2027);
    expect(api.huecos.mock.calls.length).toBe(antes + 1);
    expect(api.huecos).toHaveBeenLastCalledWith('U-YO', 'work_plan');
  });

  it('el enlace de un acuerdo abre «Pedir visita» con el proveedor, el acuerdo y el motivo puestos', () => {
    const { c, api } = montar({ pedido: { origin: 'mega_dulces', proveedor: { code: 'PRV01', name: 'Dulcería de Prueba' }, tipo: null, acuerdo: 'a1', motivo: 'Armar la exhibición' } });
    expect(c.dlgOferta()).toBe(true);
    expect(c.fOrigin).toBe('mega_dulces');
    expect(c.fProveedor?.code).toBe('PRV01');
    expect(c.fMotivo).toBe('Armar la exhibición');
    expect(api.contacto).toHaveBeenCalledWith('PRV01');
    c.guardarOferta();
    expect(api.ofrecer).toHaveBeenCalledWith(expect.objectContaining({ agreement_id: 'a1', origin: 'mega_dulces' }));
  });

  it('el enlace no abre nada a quien no agenda', () => {
    const { c } = montar({ agendar: false, pedido: { origin: 'mega_dulces', proveedor: { code: 'PRV01', name: null }, tipo: null, acuerdo: null, motivo: null } });
    expect(c.dlgOferta()).toBe(false);
  });
});

describe('[PQ.3.13] mi horario y cancelar', () => {
  it('el horario abre con el vigente; agregar y quitar rangos; guardar manda la lista completa', () => {
    const { c, api } = montar();
    c.abrirHorario();
    expect(c.fRangos.map((r) => r.weekday)).toEqual([2, 4]);
    c.agregarRango();
    expect(c.fRangos[2]).toEqual({ weekday: 5, start_time: '10:00', end_time: '14:00' });
    c.quitarRango(0);
    c.guardarHorario();
    expect(api.guardarHorario).toHaveBeenCalledWith([{ weekday: 4, start_time: '10:00', end_time: '14:00' }, { weekday: 5, start_time: '10:00', end_time: '14:00' }]);
    expect(c.aviso()).toBe('Tu horario de visitas quedó guardado.');
  });

  it('cancelar exige nota y la manda', () => {
    const { c, api } = montar();
    c.abrirCancelar(c.esperando()[0]);
    c.fNota = '  ';
    c.guardarCancelar();
    expect(api.cancelar).not.toHaveBeenCalled();
    c.fNota = 'Ya no vendrá';
    c.guardarCancelar();
    expect(api.cancelar).toHaveBeenCalledWith('o1', 'Ya no vendrá');
    expect(c.aviso()).toBe('Oferta cancelada: los horarios de Dulcería de Prueba quedaron libres.');
  });
});
