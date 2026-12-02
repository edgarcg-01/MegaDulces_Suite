import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { AcuerdoVista, LigaMktn, ListaAcuerdos, MktnDelAcuerdo, OpcionesCitas } from '@megadulces/contracts';
import { ComprasAcuerdosComponent } from './compras-acuerdos.component';
import { AcuerdosProveedoresService } from '../acuerdos-proveedores.service';
import { CitasProveedoresService } from '../citas-proveedores.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[PQ.3.10]` Acuerdos · C3 — la pestaña montada: la respuesta primero, lo vencido arriba, «Míos» desde «Mi trabajo»,
 * los botones que dice la API y sólo con la llave de agendar, y el cierre siempre con nota. (Los tipos de la plantilla
 * los compila el build de la vista, no este TestBed.)
 */
const HOY = '2026-11-27';

const acuerdo = (o: Partial<AcuerdoVista> = {}): AcuerdoVista => ({
  id: 'a1', meeting_id: 'r1', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', meeting_date: '2026-11-24', area: 'supplier',
  description: 'Mandar la lista de precios 2027', supplier_contact: 'Ejecutivo', assigned_to: { user_id: 'U-YO', nombre: 'Compras Prueba' },
  due_date: '2026-11-25', status: 'pending', situacion: 'vencido', acciones: ['iniciar', 'cumplir', 'cancelar', 'editar'],
  closed_by: null, closed_at: null, closing_note: null, assigned_by: 'Compras Prueba', assigned_at: '2026-11-24T17:00:00Z', mktn001: null, ...o,
});

/** `[PQ.3.10.2]` Un MKTN001 de prueba y la respuesta de «su liga». */
const mktn = (o: Partial<MktnDelAcuerdo> = {}): MktnDelAcuerdo => ({
  id: 'p1', folio: 'MKT-0001', status: 'vigente', proveedor: 'Dulcería de Prueba', mismo_proveedor: true, fecha_negociacion: '2026-11-20',
  vigencia_desde: '2026-12-01', vigencia_hasta: '2026-12-31', vigencia_hasta_texto: null, mecanica: '3x2 en la línea navideña', borrado: false, ...o,
});
const ligaDe = (o: Partial<LigaMktn> = {}): LigaMktn => ({
  acuerdo_id: 'a2', supplier_code: 'PRV01', supplier_name: 'Dulcería de Prueba', no_se_liga: null, ligado: null, en_la_suite: 0,
  candidatos: { total: 0, tope: 200, mktn: [] }, fuera: { otro_proveedor: 0, cancelados: 0, de_otro_acuerdo: 0 }, ...o,
});

const lista = (): ListaAcuerdos => ({
  hoy: HOY,
  abiertos: {
    total: 2, tope: 500, por_situacion: { vencido: 1, vence_hoy: 0, esta_semana: 1, al_dia: 0 },
    acuerdos: [
      acuerdo(),
      acuerdo({ id: 'a2', area: 'marketing', description: 'Armar la exhibición de diciembre', supplier_contact: null, due_date: '2026-12-01',
        situacion: 'esta_semana', assigned_to: { user_id: 'U-LUIS', nombre: 'Luis Mercadotecnia' } }),
    ],
  },
  cerrados: { total: 1, tope: 100, acuerdos: [acuerdo({ id: 'c1', status: 'done', situacion: 'cumplido', acciones: [], closed_by: 'Compras Prueba',
    closed_at: '2026-11-26T18:00:00Z', closing_note: 'Llegó el viernes.' })] },
});

function montar(o: {
  agendar?: boolean; error?: boolean; query?: Record<string, string>; liga?: LigaMktn; mkt?: boolean; lista?: () => ListaAcuerdos;
} = {}) {
  const api = {
    lista: vi.fn(() => (o.error ? throwError(() => ({ status: 500 })) : of((o.lista ?? lista)()))),
    // [PQ.3.10.2] Su MKTN001.
    liga: vi.fn(() => of(o.liga ?? ligaDe())), ligar: vi.fn(() => of({ id: 'a2' })), quitarLiga: vi.fn(() => of({ id: 'a2' })),
    deReunion: vi.fn(), capturar: vi.fn(), editar: vi.fn(() => of({ id: 'a2' })),
    iniciar: vi.fn(() => of({ id: 'a1' })), cumplir: vi.fn(() => of({ id: 'a1' })), cancelar: vi.fn(() => of({ id: 'a1' })),
    // [PQ.3.11] El plan de trabajo (vive en esta pestaña): un año sin planes.
    planes: vi.fn((anio?: number) => of({ hoy: '2026-11-30', anio: anio ?? 2026, anios: [2026, 2027], peso: { measured: true, note: null, umbral_pct: 80 },
      conteos: { deben: 0, faltan: 0, con_plan: 0, con_vencidos: 0 }, planes: [], mercadotecnia: { measured: false, note: 'Se declara (DC46).' } })),
  };
  const citas = { opciones: vi.fn(() => of({ personas: [{ user_id: 'U-LUIS', nombre: 'Luis Mercadotecnia', puesto: 'mkt', area: 'marketing' }] } as OpcionesCitas)) };
  const agendar = o.agendar ?? true;
  const perms = {
    has$: (p: string) => signal(p === Permission.COMPRAS_CITAS_AGENDAR ? agendar : true), has: () => true, isAdmin: () => false,
    // [PQ.3.10.2] Las llaves de Promociones MKT (para la liga a su pantalla).
    hasAny$: () => signal(o.mkt ?? true),
  };
  TestBed.configureTestingModule({
    imports: [ComprasAcuerdosComponent],
    providers: [
      provideRouter([]), { provide: AcuerdosProveedoresService, useValue: api }, { provide: CitasProveedoresService, useValue: citas },
      { provide: PermissionsService, useValue: perms }, { provide: AuthService, useValue: { user: signal({ sub: 'U-YO' }) } },
      ...(o.query ? [{ provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.query) } } }] : []),
    ],
  });
  const f = TestBed.createComponent(ComprasAcuerdosComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, api };
}

const texto = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');
const botones = (el: HTMLElement, etiqueta: string) => [...el.querySelectorAll('button')].filter((b) => texto(b).trim() === etiqueta);
const filas = (el: HTMLElement) => [...el.querySelectorAll('tbody tr')].map((f) => texto(f.querySelector('.ac-link') as Element).trim());

describe('[PQ.3.10] Acuerdos · la pestaña', () => {
  it('abre con la respuesta y lo vencido arriba (el orden de la API, sin reordenar)', () => {
    const { el } = montar();
    expect(texto(el.querySelector('.ac-respuesta') as Element).trim()).toBe('1 acuerdo venció sin cumplirse, 1 vence esta semana. 2 acuerdos abiertos en total.');
    expect(filas(el)).toEqual(['Mandar la lista de precios 2027', 'Armar la exhibición de diciembre']);
    expect(texto(el.querySelector('tbody tr') as Element)).toContain('Venció hace 2 días');
    // El del proveedor dice quién de él se comprometió y quién lo sigue en la Suite.
    expect(texto(el.querySelector('tbody tr') as Element)).toContain('Ejecutivo (proveedor)');
    expect(texto(el.querySelector('tbody tr') as Element)).toContain('Lo sigue Compras Prueba');
  });

  it('con error no dibuja la respuesta ni un cero', () => {
    const { el } = montar({ error: true });
    expect(el.querySelector('.ac-respuesta')).toBeNull();
    expect(el.querySelector('app-metric-strip')).toBeNull();
  });

  it('[PQ.3.9] la ficha de Revisión llega con ?q=<clave>: el buscador puesto', () => {
    const { c, el } = montar({ query: { q: 'PRV01' } });
    expect(c.q()).toBe('PRV01');
    expect(filas(el)).toHaveLength(2);
    TestBed.resetTestingModule();
    const otro = montar({ query: { q: 'NADIE' } });
    expect(otro.c.filtrados()).toEqual([]);
  });

  it('«Mi trabajo» llega con ?de=mios: sólo los de quien mira', () => {
    const { el } = montar({ query: { de: 'mios' } });
    expect(filas(el)).toEqual(['Mandar la lista de precios 2027']);
  });

  it('la cifra filtra: «Vencidos» deja sólo los vencidos; el chip lo quita', () => {
    const { c, f, el } = montar();
    c.irA('vencido');
    f.detectChanges();
    expect(filas(el)).toEqual(['Mandar la lista de precios 2027']);
    c.situacion.set(null);
    f.detectChanges();
    expect(filas(el)).toHaveLength(2);
    c.irA('cerrados');
    f.detectChanges();
    expect(filas(el)).toEqual(['Mandar la lista de precios 2027']); // el cerrado c1 tiene el mismo texto
    expect(c.vista()).toBe('cerrados');
  });

  it('«Cumplido» sólo con la llave de agendar', () => {
    const con = montar();
    expect(botones(con.el, 'Cumplido')).toHaveLength(2);
    TestBed.resetTestingModule();
    const sin = montar({ agendar: false });
    expect(botones(sin.el, 'Cumplido')).toHaveLength(0);
  });

  it('cumplir exige nota y manda la nota; después recarga', () => {
    const { c, api } = montar();
    const a = c.lista()!.abiertos.acuerdos[0];
    c.abrirCierre(a, 'cumplir');
    c.fNota = '   ';
    c.guardarCierre();
    expect(api.cumplir).not.toHaveBeenCalled();
    c.fNota = 'Llegó el viernes';
    c.guardarCierre();
    expect(api.cumplir).toHaveBeenCalledWith('a1', 'Llegó el viernes');
    expect(api.lista).toHaveBeenCalledTimes(2);
    expect(c.aviso()).toContain('Acuerdo cumplido');
  });

  it('?acuerdo= abre ese acuerdo en el detalle, con la liga a su reunión en Citas', () => {
    const { f, c, el } = montar({ query: { acuerdo: 'a2' } });
    f.detectChanges();
    expect(c.sel()?.id).toBe('a2');
    expect(texto(el)).toContain('Abrir la reunión en Citas');
    expect(el.querySelector('a[href*="reunion=r1"]')).not.toBeNull();
  });

  it('?acuerdo= de uno cerrado cambia a «Cerrados»; uno que no llegó lo dice', () => {
    const cerrado = montar({ query: { acuerdo: 'c1' } });
    expect(cerrado.c.vista()).toBe('cerrados');
    expect(cerrado.c.sel()?.id).toBe('c1');
    TestBed.resetTestingModule();
    const nada = montar({ query: { acuerdo: 'no-existe' } });
    expect(nada.c.sel()).toBeNull();
    expect(nada.c.aviso()).toContain('no está entre los que se cargaron');
  });
});

describe('[PQ.3.10.2] Acuerdos · el de Mercadotecnia y su MKTN001 (DC55, DC56)', () => {
  /** La lista con el de Mercadotecnia (a2) ya ligado. */
  const conLiga = (): ListaAcuerdos => {
    const l = lista();
    const [a1, a2] = l.abiertos.acuerdos;
    return { ...l, abiertos: { ...l.abiertos, acuerdos: [a1, { ...a2, mktn001: { ...mktn(), linked_by: 'Compras Prueba', linked_at: '2026-11-27T18:00:00Z' } }] } };
  };

  it('sin MKTN001 en toda la Suite lo dice, sin botón que no lleve a nada', () => {
    const { el, api } = montar({ query: { acuerdo: 'a2' } });
    expect(api.liga).toHaveBeenCalledWith('a2');
    expect(texto(el)).toContain('Su MKTN001 (Mercadotecnia)');
    expect(texto(el)).toContain('Sin MKTN001 ligado.');
    expect(texto(el)).toContain('Mercadotecnia todavía no ha dado de alta ningún MKTN001 en la Suite');
    expect(botones(el, 'Ligar su MKTN001')).toHaveLength(0);
  });

  it('uno de otra área no pide ni muestra MKTN001', () => {
    const { el, api } = montar({ query: { acuerdo: 'a1' } });
    expect(api.liga).not.toHaveBeenCalled();
    expect(texto(el)).not.toContain('Su MKTN001');
  });

  it('con candidatos: «Ligar su MKTN001»; ligar manda el MKTN001 elegido y recarga', () => {
    const liga = ligaDe({ en_la_suite: 3, candidatos: { total: 2, tope: 200, mktn: [mktn(), mktn({ id: 'p2', folio: null, status: 'borrador', mismo_proveedor: null, proveedor: 'DULCERIA PRUEBA' })] },
      fuera: { otro_proveedor: 1, cancelados: 0, de_otro_acuerdo: 0 } });
    const { el, c, api } = montar({ query: { acuerdo: 'a2' }, liga });
    expect(texto(el)).toContain('Hay 2 MKTN001 que se pueden ligar.');
    expect(botones(el, 'Ligar su MKTN001')).toHaveLength(1);
    c.abrirLiga();
    expect(c.dlgLiga()).toBe(true);
    expect(c.elegido()).toBeNull(); // con dos, nadie elige por la persona
    expect(c.fuera(liga)).toBe('1 de otro proveedor');
    c.qMktn.set('borrador');
    expect(c.candidatos().map((m) => m.id)).toEqual(['p2']);
    c.ligarElegido();
    expect(api.ligar).not.toHaveBeenCalled(); // sin elegir no manda nada
    c.elegido.set('p2');
    c.ligarElegido();
    expect(api.ligar).toHaveBeenCalledWith('a2', 'p2');
    expect(api.lista).toHaveBeenCalledTimes(2);
    expect(c.aviso()).toContain('Quedó ligado al MKTN001 en borrador');
  });

  it('con UNO solo, ya viene elegido (sigue pidiendo «Ligar»)', () => {
    const { c, api } = montar({ query: { acuerdo: 'a2' }, liga: ligaDe({ en_la_suite: 1, candidatos: { total: 1, tope: 200, mktn: [mktn()] } }) });
    c.abrirLiga();
    expect(c.elegido()).toBe('p1');
    expect(api.ligar).not.toHaveBeenCalled();
  });

  it('sin la llave de agendar no hay botón: dice quién lo liga', () => {
    const { el } = montar({ agendar: false, query: { acuerdo: 'a2' }, liga: ligaDe({ en_la_suite: 1, candidatos: { total: 1, tope: 200, mktn: [mktn()] } }) });
    expect(botones(el, 'Ligar su MKTN001')).toHaveLength(0);
    expect(texto(el)).toContain('Lo liga quien agenda Citas.');
  });

  it('ligado: folio, vigencia, quién lo ligó y «Quitar la liga» (sin pedir su liga otra vez)', () => {
    const { el, c, api } = montar({ query: { acuerdo: 'a2' }, lista: conLiga });
    expect(api.liga).not.toHaveBeenCalled();
    expect(texto(el)).toContain('MKT-0001 · Vigente');
    expect(texto(el)).toContain('Del mar 1 dic al jue 31 dic de 2026 · Mismo proveedor');
    expect(texto(el)).toContain('Lo ligó Compras Prueba el');
    expect(el.querySelector('a[href="/mkt/acuerdos"]')).not.toBeNull();
    const abierto = c.sel();
    expect(abierto?.id).toBe('a2');
    c.quitarLiga(abierto as AcuerdoVista);
    expect(api.quitarLiga).toHaveBeenCalledWith('a2');
    expect(c.aviso()).toBe('Se quitó la liga con el MKTN001 MKT-0001.');
  });

  it('sin las llaves de Promociones MKT no se ofrece ir a su pantalla (rebotaría)', () => {
    const { el } = montar({ query: { acuerdo: 'a2' }, lista: conLiga, mkt: false });
    expect(texto(el)).toContain('MKT-0001 · Vigente');
    expect(el.querySelector('a[href="/mkt/acuerdos"]')).toBeNull();
  });

  it('la respuesta tardía de otro acuerdo no se pinta en el abierto', () => {
    const { c } = montar({ query: { acuerdo: 'a2' }, liga: ligaDe({ acuerdo_id: 'otro' }) });
    expect(c.liga()).toBeNull();
  });
});

describe('[PQ.3.11] Acuerdos · la vista «Plan de trabajo» en la misma pestaña', () => {
  it('abre en la lista de acuerdos; el plan no se pide hasta elegirlo', () => {
    const { el, api } = montar();
    expect(el.querySelector('app-plan-de-trabajo')).toBeNull();
    expect(api.planes).not.toHaveBeenCalled();
  });

  it('?modo=plan&anio=2027 abre el plan de ese año (y no la lista)', () => {
    const { el, api, c } = montar({ query: { modo: 'plan', anio: '2027' } });
    expect(c.modo()).toBe('plan');
    expect(el.querySelector('app-plan-de-trabajo')).not.toBeNull();
    expect(el.querySelector('.ac-respuesta')).toBeNull();
    expect(api.planes).toHaveBeenCalledWith(2027);
  });

  it('elegir «Plan de trabajo» lo pide sin año (el en curso); un modo raro no cambia nada', () => {
    const { f, c, el, api } = montar();
    c.cambiarModo('otra_cosa');
    expect(c.modo()).toBe('acuerdos');
    c.cambiarModo('plan');
    f.detectChanges();
    expect(el.querySelector('app-plan-de-trabajo')).not.toBeNull();
    expect(api.planes).toHaveBeenCalledWith(undefined);
  });

  it('«Ver sus acuerdos en la lista» regresa a la lista con el buscador en la clave', () => {
    const { f, c } = montar({ query: { modo: 'plan' } });
    c.verAcuerdosDe('PRV01');
    f.detectChanges();
    expect(c.modo()).toBe('acuerdos');
    expect(c.q()).toBe('PRV01');
  });
});

describe('[PQ.3.13] Acuerdos · pedir visita por WhatsApp desde un acuerdo abierto', () => {
  it('lleva a Citas › Visitas con el proveedor, el acuerdo y lo acordado como motivo; sin agendar, no se ofrece', () => {
    const con = montar({ query: { acuerdo: 'a2' } });
    const a = [...con.el.querySelectorAll('a')].find((x) => texto(x).trim() === 'Pedir visita al proveedor por WhatsApp');
    const href = a?.getAttribute('href') ?? '';
    for (const x of ['/compras/citas', 'vista=visitas', 'visita=pedir', 'proveedor=PRV01', 'acuerdo=a2', 'motivo=Armar']) expect(href).toContain(x);
    TestBed.resetTestingModule();
    const sin = montar({ agendar: false, query: { acuerdo: 'a2' } });
    expect([...sin.el.querySelectorAll('a')].some((x) => texto(x).includes('Pedir visita'))).toBe(false);
  });
});
