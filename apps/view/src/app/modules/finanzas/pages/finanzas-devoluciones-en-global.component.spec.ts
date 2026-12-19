import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { GlobalDeMasDto, GlobalDeMasListaDto, GrupoDeNotasDto, TicketDeMasDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasDevolucionesEnGlobalComponent } from './finanzas-devoluciones-en-global.component';

/** `[NCC.R1]` La pestaña «Devoluciones en la global» contra la API simulada con la forma del contrato. Cifras inventadas. */
const tasa16 = (total: number, base: number, iva: number) => ({ iva: 16, ieps: 0, base, impuesto_ieps: 0, impuesto_iva: iva, total });
const global = (x: Partial<GlobalDeMasDto>): GlobalDeMasDto => ({
  sucursal: '04', folio: '0000312', fecha: '2026-11-10', uuid: 'ABCD-1', cfdi_cancelado: false, tickets: 1, importe: 116, por_tasa: [tasa16(116, 100, 16)],
  estado: 'falta', notas: [], grupo: null, ...x,
});
const ticket = (x: Partial<TicketDeMasDto>): TicketDeMasDto => ({
  sucursal: '04', caja: 1, folio: '0000101', fecha: '2026-11-09', notas: ['UA2501-0000007'], facturas: ['UD1201-0000050'], global: '0000312', importe: 116,
  importe_repetido: 0, repetido: false, ...x,
});
const nota = { serie: '04UA2601', folio: '0000001', fecha: '2026-12-01', cita_fuera: 0 };
const grupo = (x: Partial<GrupoDeNotasDto>): GrupoDeNotasDto => ({ id: 'N-0', globales: 1, importe: 58, notas: 1, total: 58, falta: 0, ...x });
const LISTA: GlobalDeMasListaDto = {
  alcance: { todas: true, sucursales: [] },
  sucursales: ['04'],
  periodo: { from: '2026-11-01', to: '2026-12-17' },
  comprobantes_al: '2026-12-16T23:59:59.000Z',
  meses: [
    { sucursal: '04', mes: '2026-11', estado: 'falta', globales: 2, tickets: 2, importe: 174, por_tasa: [tasa16(174, 150, 24)] },
    { sucursal: '04', mes: '2026-11', estado: 'no_alcanza', globales: 1, tickets: 1, importe: 58, por_tasa: [tasa16(58, 50, 8)] },
    { sucursal: '04', mes: '2026-11', estado: 'compensada', globales: 1, tickets: 1, importe: 58, por_tasa: [tasa16(58, 50, 8)] },
  ],
  globales: [
    global({}),
    global({ folio: '0000315', fecha: '2026-11-13', importe: 58, uuid: null, por_tasa: [tasa16(58.01, 50.01, 8)] }),
    global({ folio: '0000318', fecha: '2026-11-16', importe: 58, uuid: 'ABCD-3', por_tasa: [tasa16(58, 50, 8)], estado: 'no_alcanza',
      notas: [{ ...nota, uuid: 'N-0', total: 1 }], grupo: grupo({ total: 1, falta: 57 }) }),
    global({ folio: '0000320', fecha: '2026-11-20', importe: 58, por_tasa: [tasa16(58, 50, 8)], estado: 'compensada',
      notas: [{ ...nota, folio: '0000002', uuid: 'N-1', total: 58 }], grupo: grupo({ id: 'N-1' }) }),
  ],
  tickets: [
    ticket({}),
    ticket({ caja: 2, folio: '0000102', fecha: '2026-11-12', global: '0000315', importe: 58, importe_repetido: 12, repetido: true, facturas: [] }),
    ticket({ folio: '0000103', fecha: '2026-11-15', global: '0000318', importe: 58 }),
    ticket({ folio: '0000104', fecha: '2026-11-19', global: '0000320', importe: 58 }),
  ],
};
/** La 0000315 con su CFDI cancelado, como la manda el servidor: sin folio fiscal, sin notas y en su propio renglón del mes. */
const CANCELADA: GlobalDeMasListaDto = {
  ...LISTA,
  meses: [
    { ...LISTA.meses[0], globales: 1, tickets: 1, importe: 116, por_tasa: [tasa16(116, 100, 16)] },
    { sucursal: '04', mes: '2026-11', estado: 'cfdi_cancelado', globales: 1, tickets: 1, importe: 58, por_tasa: [tasa16(58, 50, 8)] },
    ...LISTA.meses.slice(1),
  ],
  globales: LISTA.globales.map((g) => (g.folio === '0000315' ? { ...g, cfdi_cancelado: true, estado: 'cfdi_cancelado' as const } : g)),
};
const RUTA = '/finance/cortes-sucursales/global-de-mas';

function montar(query: Record<string, string> = {}, lista: GlobalDeMasListaDto = LISTA) {
  TestBed.configureTestingModule({
    imports: [FinanzasDevolucionesEnGlobalComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load({ FINANCE_CORTES_VER: true }, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasDevolucionesEnGlobalComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const req = http.expectOne((r) => r.url.endsWith(RUTA));
  req.flush(lista);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, req, http, texto: () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '' };
}
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('FinanzasDevolucionesEnGlobalComponent', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('entra en «Falta compensar»: sólo lo que va en una nota nueva, con su total y sus días; la nota corta y las compensadas, a un clic', () => {
    const { c, req, texto } = montar();
    expect(req.request.params.keys()).toEqual([]);
    expect(c.meses().map((m) => [m.mes_largo, m.importe])).toEqual([['noviembre de 2026', 174]]);
    expect(c.sumaMeses()).toEqual({ globales: 2, tickets: 2, importe: 174 });
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000312', '0000315']);
    expect(c.sumaGlobales()).toMatchObject({ tickets: 2, importe: 174, repetido: 12, falta: { importe: 0 } });
    expect(c.kpis()[0]).toMatchObject({ label: 'Falta compensar, con impuestos', value: 174 });
    expect(c.kpis()[0].state).toBeUndefined();
    for (const x of ['Falta compensar (2)', 'La nota no alcanza (1)', 'Compensadas (1)', 'Sin folio fiscal en la Suite', '1 nota si es una por mes · del 01/11/26 al 17/12/26',
      'además repitieron $12.00, aparte']) {
      expect(texto()).toContain(x);
    }
    expect(texto()).not.toContain('CFDI cancelado (');
  });

  it('la tarjeta «La nota no alcanza» suma lo que le falta a la nota, no lo que llevan sus globales, y abre su vista con esa misma cifra; otra vez, vuelve', () => {
    const { c, fixture, texto } = montar();
    expect(c.kpis().find((k) => k.drill === 'corta')).toMatchObject({
      value: 57, sub: 'con impuestos: lo que le falta a 1 nota para 1 global',
      drillLabel: 'La nota no alcanza: $57.00, con impuestos: lo que le falta a 1 nota para 1 global. Ver las globales que citan notas que no alcanzan',
    });
    c.q.set('0000312');
    c.drill('corta');
    fixture.detectChanges();
    expect(c.q()).toBe('');
    expect(c.vista()).toBe('corta');
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000318']);
    expect(c.sumaGlobales().falta.importe).toBe(57);
    expect(texto()).toMatch(/04UA2601-0000001\s*le faltan \$57\.00/);
    expect(texto()).toContain('Le faltan $57.00');
    expect(TestBed.inject(Location).path()).toContain('vista=corta');
    c.drill('corta');
    expect(c.vista()).toBe('pend');
  });

  it('«Compensadas» enseña la global con la nota que la compensa, y su mes no ofrece copiar folios', () => {
    const { c, fixture, texto } = montar();
    c.ponerVista('comp');
    fixture.detectChanges();
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000320']);
    expect(texto()).toContain('04UA2601-0000002');
    expect(texto()).not.toContain('le faltan');
    c.abrirMes(c.meses()[0]);
    fixture.detectChanges();
    expect(texto()).toContain('Ya las compensan sus notas de crédito.');
    expect(texto()).not.toContain('Copiar folios fiscales');
  });

  it('el pie de «Por mes» cuenta una vez el ticket repartido entre globales de dos meses', () => {
    const dosMeses: GlobalDeMasListaDto = {
      ...LISTA,
      meses: [
        { sucursal: '04', mes: '2026-10', estado: 'falta', globales: 1, tickets: 1, importe: 58, por_tasa: [tasa16(58, 50, 8)] },
        { sucursal: '04', mes: '2026-11', estado: 'falta', globales: 1, tickets: 1, importe: 58, por_tasa: [tasa16(58, 50, 8)] },
      ],
      globales: [global({ folio: '0000300', fecha: '2026-10-31', importe: 58 }), global({ folio: '0000301', fecha: '2026-11-01', importe: 58 })],
      tickets: [ticket({ global: '0000300', importe: 58 }), ticket({ global: '0000301', importe: 58 })],
    };
    const { c } = montar({}, dosMeses);
    expect(c.sumaMeses()).toEqual({ globales: 2, tickets: 1, importe: 116 });
  });

  it('la tarjeta de lo repetido dice cuánto y de dónde, deja sólo esas globales y lo suma; otra vez, las enseña todas', () => {
    const { c, fixture, texto } = montar();
    expect(c.kpis().find((k) => k.drill === 'repetidos')).toMatchObject({
      label: 'Además repitieron', value: 12, sub: 'con impuestos, en 1 global por compensar · no es devolución: va aparte',
    });
    c.drill('repetidos');
    fixture.detectChanges();
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000315']);
    expect(c.sumaGlobales().repetido).toBe(12);
    expect(texto()).toContain('1 de 2 globales · Sólo las que además repitieron tickets');
    expect(texto()).toContain('Además repitió $12.00: va aparte');
    expect(TestBed.inject(Location).path()).toContain('filtro=repetidos');
    c.drill('repetidos');
    expect(c.visibles().length).toBe(2);
  });

  it('el mes da su desglose, copia los folios fiscales que hay y dice cuántos faltan; de ahí se abre una global, la siguiente y se vuelve, y el foco no se pierde', () => {
    const { c, fixture, texto } = montar();
    c.abrirMes(c.meses()[0]);
    fixture.detectChanges();
    expect(c.globalesDelMesAbierto().map((g) => g.folio)).toEqual(['0000312', '0000315']);
    expect(c.foliosDelMes()).toEqual({ texto: 'ABCD-1', n: 1, sinLlegar: 1 });
    expect(texto()).toContain('Copiar folios fiscales (1)');
    expect(texto()).toContain('1 global no tiene su folio fiscal en la Suite');
    expect(texto()).toContain('IVA 16 %');
    c.abrirGlobal(c.globalesDelMesAbierto()[0], c.meses()[0]);
    fixture.detectChanges();
    expect(c.ticketsAbiertos().map((t) => t.folio)).toEqual(['0000101']);
    expect((document.activeElement as HTMLElement | null)?.textContent).toContain('$116.00');
    expect(c.siguiente()?.folio).toBe('0000315');
    const s = c.siguiente();
    if (s) c.irA(s);
    fixture.detectChanges();
    expect((document.activeElement as HTMLElement | null)?.textContent).toContain('$58.00');
    const dm = c.desdeMes();
    expect(dm).toEqual({ sucursal: '04', mes: '2026-11' });
    if (dm) c.volverAlMes(dm);
    fixture.detectChanges();
    expect(c.mesAbierto()?.mes).toBe('2026-11');
    expect((document.activeElement as HTMLElement | null)?.classList.contains('dg-cifra')).toBe(true);
  });

  it('la global dice aparte lo que además repitió, el documento como se lee, que sin folio fiscal no se sabe de sus notas y la diferencia del desglose sólo cuando la hay', () => {
    const { c, fixture, texto } = montar({ abre: '04', global: '0000315' });
    fixture.detectChanges();
    expect(texto()).toContain('Además repitió $12.00 de tickets que ya había facturado');
    expect(texto()).toContain('U-A-25 0000007 · caja 1');
    expect(texto()).toContain('Llevó más de lo vendido');
    expect(texto()).toContain('Sin factura');
    expect(texto()).toContain('Sin folio fiscal en la Suite: su CFDI no ha llegado');
    expect(texto()).toContain('Sin dato: sin su folio fiscal no se sabe si una nota la cita.');
    expect(texto()).not.toContain('Ninguna todavía');
    expect(texto()).toContain('El desglose da $0.01 más que la suma de los tickets. Capturada por tasa, la nota lleva $58.01.');
    expect(c.ligaGlobalAbierta()).toEqual({ vista: 'hist', sucursal: '04', q: '0000315', desde: '2026-11-07', hasta: '2026-11-13' });
    c.irA(c.visibles()[0]);
    fixture.detectChanges();
    expect(texto()).toContain('U-D-12 0000050 · caja 1');
    expect(texto()).toContain('Ninguna todavía');
    expect(texto()).not.toContain('El desglose da');
    expect(texto()).not.toContain('de tickets que ya había facturado');
  });

  it('las notas que citan la global se ven con su total, lo que suman contra lo de la lista, lo que les falta y lo que citan fuera de ella', () => {
    const fuera: GlobalDeMasListaDto = {
      ...LISTA, globales: LISTA.globales.map((g) => (g.folio === '0000318' ? { ...g, notas: g.notas.map((x) => ({ ...x, cita_fuera: 2 })) } : g)),
    };
    const una = montar({ abre: '04', global: '0000318' }, fuera);
    una.fixture.detectChanges();
    expect(una.texto()).toContain('04UA2601-0000001');
    expect(una.texto()).toContain('$1.00 el CFDI completo');
    expect(una.texto()).toContain('La nota lleva $1.00 contra $58.00 de lo de más de 1 global de esta lista que cita.');
    expect(una.texto()).toContain('No alcanza: le faltan $57.00');
    expect(una.texto()).toContain('Cita además 2 comprobantes que no están en esta lista');
    TestBed.resetTestingModule();
    const dos: GlobalDeMasListaDto = {
      ...LISTA, globales: LISTA.globales.map((g) => (g.folio === '0000318'
        ? { ...g, notas: [...g.notas, { ...nota, folio: '0000003', uuid: 'N-2', total: 20 }], grupo: grupo({ id: 'N-0,N-2', notas: 2, total: 21, falta: 37 }) } : g)),
    };
    const { c, fixture, texto } = montar({ abre: '04', global: '0000318' }, dos);
    fixture.detectChanges();
    expect(texto()).toContain('Las 2 notas suman $21.00 contra $58.00 de lo de más de 1 global de esta lista que citan.');
    expect(texto()).toContain('No alcanzan: les faltan $37.00');
    expect(c.kpis().find((k) => k.drill === 'corta')).toMatchObject({ value: 37, sub: 'con impuestos: lo que les falta a 2 notas para 1 global' });
  });

  it('una global con el CFDI cancelado va en su propia vista, con su tarjeta; no cuenta como «sin folio fiscal» ni ofrece copiar folios', () => {
    const { c, fixture, texto } = montar({}, CANCELADA);
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000312']);
    expect(c.kpis().find((k) => k.drill === 'sin_uuid')).toBeUndefined();
    expect(c.kpis().find((k) => k.drill === 'canc')).toMatchObject({ label: 'CFDI cancelado', value: 58, sub: 'con impuestos, en 1 global: ninguna nota puede citarlas' });
    expect(texto()).toContain('CFDI cancelado (1)');
    c.drill('canc');
    fixture.detectChanges();
    expect(c.vista()).toBe('canc');
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000315']);
    expect(texto()).toContain('CFDI cancelado en el SAT');
    expect(TestBed.inject(Location).path()).toContain('vista=canc');
    c.abrirMes(c.meses()[0]);
    fixture.detectChanges();
    expect(texto()).toContain('Su CFDI está cancelado en el SAT: una nota no puede citarlas');
    expect(texto()).not.toContain('Copiar folios fiscales');
    c.irA(c.visibles()[0]);
    fixture.detectChanges();
    expect(texto()).toContain('Su CFDI está cancelado en el SAT: la nota no puede citarlo.');
    expect(texto()).toContain('No se buscan: su CFDI está cancelado.');
    expect(texto()).not.toContain('Capturada por tasa');
    c.drill('canc');
    expect(c.vista()).toBe('pend');
  });

  it('sin globales sin nota, «Por mes» no pinta el visto si quedan notas que no alcanzan; sólo si de veras no falta nada', () => {
    const sinFalta: GlobalDeMasListaDto = { ...LISTA, meses: LISTA.meses.slice(1), globales: LISTA.globales.slice(2) };
    const corta = montar({}, sinFalta);
    expect(corta.c.vacioMes()).toEqual({ texto: 'Ninguna global sin nota en estos días', visto: false });
    expect(corta.texto()).toContain('Ninguna global sin nota en estos días');
    TestBed.resetTestingModule();
    const nada = montar({}, { ...LISTA, meses: LISTA.meses.slice(2), globales: LISTA.globales.slice(3) });
    expect(nada.c.vacioMes()).toEqual({ texto: 'Nada por compensar en estos días', visto: true });
  });

  it('la barra para ordenar la tabla apilada dice en qué orden va cada columna', () => {
    const { fixture } = montar();
    const boton = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.dt-orden button');
    expect(boton()?.getAttribute('aria-label')).toBe('Mes, sin ordenar');
    boton()?.click();
    fixture.detectChanges();
    expect(boton()?.getAttribute('aria-label')).toBe('Mes, de menor a mayor');
    boton()?.click();
    fixture.detectChanges();
    expect(boton()?.getAttribute('aria-label')).toBe('Mes, de mayor a menor');
  });

  it('la búsqueda encuentra una global por el folio de su ticket o su factura y dice «1 de 2»; el lector de pantalla lo oye al dejar de teclear', async () => {
    const { c, fixture, texto } = montar();
    await esperar(800);
    expect(c.anuncio()).toBe('');
    c.q.set('0000102');
    fixture.detectChanges();
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000315']);
    expect(texto()).toContain('1 de 2 globales');
    expect(c.anuncio()).toBe('');
    await esperar(800);
    expect(c.anuncio()).toBe('1 de 2 globales');
    c.q.set('U-D-12 0000050');
    fixture.detectChanges();
    expect(c.visibles().map((g) => g.folio)).toEqual(['0000312']);
  });

  it('la dirección guarda la vista, el rango y la global abierta, y al volver a entrar la abre', () => {
    const { c, fixture } = montar({ vista: 'comp', desde: '2026-11-01', hasta: '2026-11-30', abre: '04', global: '0000320' });
    expect(c.vista()).toBe('comp');
    expect(c.globalAbierta()?.folio).toBe('0000320');
    fixture.detectChanges();
    expect(TestBed.inject(Location).path()).toContain('global=0000320');
  });

  it('un rango de 92 días o más no se pide: lo dice junto al campo', () => {
    const { c, http } = montar();
    c.cambiarRango([new Date(2026, 8, 1), new Date(2026, 11, 2)]);
    expect(c.avisoRango()).toBe('Escoge 92 días o menos.');
    http.expectNone((r) => r.url.endsWith(RUTA));
  });

  it('sin sucursales no se leyó nada, y dice por qué en vez de «ninguna global»', () => {
    const vacia = { ...LISTA, sucursales: [], comprobantes_al: null, meses: [], globales: [], tickets: [] };
    const sinFicha = montar({}, { ...vacia, alcance: { todas: false, sucursales: [] } });
    expect(sinFicha.texto()).toContain('Tu ficha no tiene una sucursal asignada');
    expect(sinFicha.texto()).not.toContain('Ninguna global facturó');
    TestBed.resetTestingModule();
    const cedis = montar({}, { ...vacia, alcance: { todas: false, sucursales: [{ codigo: '00', nombre: 'CEDIS' }] } });
    expect(cedis.texto()).toContain('Tu sucursal no vende de contado');
  });

  it('si no se sabe hasta cuándo llegaron los comprobantes, la pastilla lo dice', () => {
    const { texto } = montar({}, { ...LISTA, comprobantes_al: null });
    expect(texto()).toContain('comprobantes sin medir');
  });
});
