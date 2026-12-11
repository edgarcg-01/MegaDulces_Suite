import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MessageService } from 'primeng/api';
import type { CargosSinContratoResponse, ContratoCargo, ContratosCargoResponse } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { todayMx } from '../../../core/utils/mx-date';
import { fechaCortaMx } from '@megadulces/contracts/finance/cfdi-factura';
import { ContratoCargoDetalleComponent } from '../components/contrato-cargo-detalle.component';
import { FinanzasContratosCargoComponent } from './finanzas-contratos-cargo.component';

/**
 * `[PGP.214]` **La pantalla de contratos de cargos del banco**, montada entera (compila la plantilla y el detalle). Cuida lo
 * que puede mentir o perder trabajo: que la cifra de arriba no se recorra (Cruce 1), que una lectura caída se pinte como
 * «$0 sin contrato», que una propuesta se confirme con lo que le falta, que lo corregido no viaje antes de confirmar, que el
 * doble clic confirme dos veces, y que «se guardó pero no se confirmó» se diga como éxito o como fracaso entero.
 *
 * Vectores SINTÉTICOS (el repo es público).
 */
const HOY = todayMx();
const MES = HOY.slice(0, 7);
const base = (id: string, p: Partial<ContratoCargo>): ContratoCargo => ({
  id, tipo: 'cuota_comision', estado: 'propuesto', origen: 'historia', acreedor: 'COMISION', referencia: null,
  cuenta: { id: 'a1', banco: 'BANCO X', etiqueta: '0001' }, cadencia: 'mensual', dia_desde: 1, dia_hasta: 3, inicio: '2026-01-01', fin: null,
  kepler_acreedor: null, sucursal: null, notas: null, documento: null, evidencia: [], renglones: [], faltan_para_confirmar: [],
  alta: { por: 'sistema', el: '2026-11-27T12:00:00Z' }, confirmado: null, terminado: null, rechazado: null, ...p,
});
const ren = (id: string, p: Partial<ContratoCargo['renglones'][number]> = {}): ContratoCargo['renglones'][number] => ({
  id, concepto: 'comision', descripcion: 'COMISION', cabeza_banco: null, regla_importe: 'fijo', importe_fijo: 50, cargos_por_periodo: 1,
  tasa_referencia: null, tasa_puntos: null, base_dias: null, series_key: null, orden: 1, tabla: [], ...p,
});
const evid = (key: string, ultimo: number) => ({
  series_key: key, regla: 'fixed_amount' as const, meses: 6, cargos: 6, primero: '2026-06-12', ultimo: '2026-11-12', importe_fijo: ultimo,
  ultimo_importe: ultimo, minimo: ultimo, maximo: ultimo, fechas: ['2026-06-12', '2026-11-12'], porque: 'el mismo importe 6 meses',
});
const P1 = base('p1', {
  tipo: 'por_clasificar', acreedor: 'DOMICILIACION PAGO SERVICIO', dia_desde: 12, dia_hasta: 14, evidencia: [evid('s1', 21291)],
  renglones: [ren('r1', { concepto: 'otro', descripcion: 'DOMICILIACION PAGO SERVICIO', importe_fijo: 21291, cargos_por_periodo: 2, series_key: 's1' })],
  faltan_para_confirmar: ['Falta decir qué es: arrendamiento, crédito, seguro, FONACOT, cuota de comisión, servicio o nómina.', 'Falta el PDF del contrato: arrendamiento, crédito, seguro y FONACOT lo llevan para confirmarse.'],
});
const P2 = base('p2', { acreedor: 'RENTA TERMINAL', renglones: [ren('r2')] });
const P3 = base('p3', {
  tipo: 'credito', acreedor: 'PAGO DE CAPITAL', dia_desde: 5, dia_hasta: 7, evidencia: [evid('s3', 12000)],
  renglones: [ren('r3a', { concepto: 'capital', descripcion: 'Capital', importe_fijo: 97500 }), ren('r3b', { concepto: 'interes', descripcion: 'Interés', regla_importe: 'estimado', importe_fijo: null, series_key: 's3' })],
  faltan_para_confirmar: ['Falta el PDF del contrato: arrendamiento, crédito, seguro y FONACOT lo llevan para confirmarse.'],
});
const V1 = base('v1', {
  tipo: 'arrendamiento', estado: 'confirmado', acreedor: 'ARRENDADORA DEMO', dia_desde: 4, dia_hasta: 6, documento: { nombre: 'contrato.pdf' },
  renglones: [ren('r4', { concepto: 'renta', descripcion: 'Renta', importe_fijo: 5000 })], confirmado: { por: 'tesoreria1', el: '2026-11-20T15:00:00Z' },
});
const T1 = base('t1', { estado: 'terminado', acreedor: 'SEGURO VIEJO', renglones: [ren('r5')], terminado: { por: 'tesoreria1', el: '2026-11-21T15:00:00Z', motivo: 'venció' } });
const X1 = base('x1', { estado: 'cancelado', acreedor: 'NO ES CONTRATO', renglones: [ren('r6')], rechazado: { por: 'tesoreria1', el: '2026-11-22T15:00:00Z', motivo: 'es un pago CIE' } });
const LISTA: ContratosCargoResponse = { contratos: [P1, P2, P3, V1, T1, X1], conteo: { propuesto: 3, confirmado: 1, terminado: 1, cancelado: 1 } };
const SIN: CargosSinContratoResponse = {
  desde: `${MES}-01`, hasta: HOY, total: 59, importe_total: 781570.77, limit: 1000, has_more: false,
  cargos: [
    { movimiento_id: 'm1', cuenta: { id: 'a1', banco: 'BANCO X', etiqueta: '0001' }, fecha: `${MES}-12`, importe: 21291, concepto: 'DOMICILIACION PAGO SERVICIO REF 123', cabeza: 'DOMICILIACION PAGO SERVICIO', serie: 's1', detectado_por: 'serie', contrato_id: 'p1', motivo: 'propuesta_sin_confirmar' },
    { movimiento_id: 'm2', cuenta: { id: 'a2', banco: 'BANCO Y', etiqueta: '0002' }, fecha: `${MES}-02`, importe: 25000, concepto: 'COBRO PRIMA DE SEGURO', cabeza: 'COBRO PRIMA DE', serie: null, detectado_por: 'concepto', contrato_id: null, motivo: 'sin_contrato' },
  ],
};

const llavesMock = (llaves: string[]) => ({
  isAdmin: () => false, isSuperadmin: () => false, has: (k: string) => llaves.includes(k), hasExplicit: (k: string) => llaves.includes(k),
  hasAny: (...ks: string[]) => ks.some((k) => llaves.includes(k)),
});
const GESTION = [Permission.FINANCE_PAYMENTS_VER, Permission.FINANCE_CHARGE_CONTRACTS_GESTIONAR];
const SOLO_VER = [Permission.FINANCE_PAYMENTS_VER];

const esLista = (r: { method: string; url: string }) => r.method === 'GET' && /\/finance\/charge-contracts$/.test(r.url);
const esSin = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/finance/charge-contracts/sin-contrato');
/** `[PGP.216.1]` Al abrir un contrato, su sección de Kepler pide la plantilla: eso es de su propia prueba
 *  (`contrato-cargo-kepler.component.spec.ts`), no de ésta. Lo demás tiene que quedar atendido. */
const esPlantilla = (r: { method: string; url: string }) => r.method === 'GET' && r.url.endsWith('/plantilla-kepler');
function verificar(http: HttpTestingController): void { http.match(esPlantilla); http.verify(); }

function montar(llaves: string[], o: { sin?: CargosSinContratoResponse | 'falla' } = {}) {
  TestBed.configureTestingModule({
    imports: [FinanzasContratosCargoComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: PermissionsService, useValue: llavesMock(llaves) }],
  });
  const fixture = TestBed.createComponent(FinanzasContratosCargoComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  servir(http, o.sin ?? SIN);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const toast = fixture.debugElement.injector.get(MessageService);
  const avisos: { severity?: string; summary?: string; detail?: string }[] = [];
  vi.spyOn(toast, 'add').mockImplementation((m) => { avisos.push(m); });
  return {
    fixture, c: fixture.componentInstance, http, el, avisos,
    texto: () => (el.textContent ?? '').replace(/\s+/g, ' '),
    boton: (t: string | RegExp) => [...el.querySelectorAll('button')].find((b) => (typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? ''))) as HTMLButtonElement | undefined,
    detalle: () => fixture.debugElement.query(By.directive(ContratoCargoDetalleComponent))?.componentInstance as ContratoCargoDetalleComponent | undefined,
  };
}
/** La lista y los «sin contrato» (lo demás que pinten las pestañas no es de esta prueba). */
function servir(http: HttpTestingController, sin: CargosSinContratoResponse | 'falla' = SIN, lista: ContratosCargoResponse = LISTA) {
  http.expectOne(esLista).flush(lista);
  const s = http.expectOne(esSin);
  expect(s.request.params.get('limit')).toBe('1000');
  if (sin === 'falla') s.flush({ message: 'se cayó' }, { status: 500, statusText: 'Error' }); else s.flush(sin);
  http.match((r) => !/charge-contracts/.test(r.url));
}

describe('[PGP.214] Contratos de cargos del banco — la lista', () => {
  afterEach(() => verificar(TestBed.inject(HttpTestingController)));

  it('abre con el faltante del mes y las propuestas; las de MÁS dinero al mes primero', () => {
    const { c, texto } = montar(GESTION);
    expect(texto()).toMatch(/Este mes el banco cobró \$781,570\.77 en 59 cargos sin contrato confirmado\. 3 propuestas esperan a Tesorería\./);
    expect(c.filasContrato().map((f) => f.c.id)).toEqual(['p3', 'p1', 'p2']);
    // Fijo × cargos del periodo; el crédito suma su capital y su interés estimado (y se dice que es estimado).
    expect(c.filasContrato().map((f) => [f.alMes.importe, f.alMes.estimado])).toEqual([[109500, true], [42582, false], [50, false]]);
    expect(texto()).toMatch(/≈ \$109,500\.00/);
    expect(texto()).toMatch(/qué es · el PDF/);
    expect(texto()).toMatch(/Lista para confirmar/);
  });

  it('⛔ CRUCE 1 — la cifra de arriba es la del SERVIDOR para todo el periodo, no la suma de lo que se pintó', () => {
    const { c } = montar(GESTION);
    const sin = c.kpis()[0];
    expect(sin).toMatchObject({ value: 781570.77, sub: '59 cargos', drill: 'sin' });
    expect(SIN.cargos.reduce((s, m) => s + m.importe, 0)).not.toBe(781570.77);   // control: la página pinta 2 de 59
  });

  it('con tope, dice cuántos se muestran de cuántos (no se recorre en silencio a medias)', () => {
    const { c, fixture, texto } = montar(GESTION, { sin: { ...SIN, total: 1500, has_more: true } });
    c.cambiarVista('sin');
    fixture.detectChanges();
    expect(texto()).toMatch(/Se muestran 2 de 1500 cargos \(los más nuevos\)\. Acota el periodo para ver el resto\./);
  });

  it('⛔ NEGATIVA — si no se pudo leer lo «sin contrato», NO se pinta $0: se declara no medido', () => {
    const { c, texto } = montar(GESTION, { sin: 'falla' });
    expect(c.kpis()[0]).toMatchObject({ value: '—', state: 'no_medido' });
    expect(texto()).toMatch(/No se pudo leer lo que el banco cobró sin contrato\./);
    expect(texto()).not.toMatch(/\$0\.00 en/);
  });

  it('las cifras filtran: tocar «vigentes» deja sólo los confirmados, ordenados por su próximo cargo', () => {
    const { c, fixture } = montar(GESTION);
    c.cambiarVista('vig');
    fixture.detectChanges();
    expect(c.filasContrato().map((f) => f.c.id)).toEqual(['v1']);
    expect(c.filasContrato()[0].proximo).toMatch(/^\d{4}-\d{2}-04$/);
    c.cambiarVista('cerrados');
    expect(c.filasContrato().map((f) => f.c.id)).toEqual(['x1', 't1']);
  });

  it('el buscador distingue las propuestas que se llaman igual por su importe', () => {
    const { c } = montar(GESTION);
    c.q.set('42,582');
    expect(c.filasContrato().map((f) => f.c.id)).toEqual(['p1']);
  });

  it('sin la llave: no hay «Dar de alta», la fila dice «Ver» y el detalle dice de quién es confirmar', () => {
    const { c, fixture, boton, texto } = montar(SOLO_VER);
    expect(boton(/Dar de alta/)).toBeUndefined();
    expect(boton('Ver')).toBeDefined();
    c.abrir(P2);
    fixture.detectChanges();
    expect(boton('Confirmar contrato')).toBeUndefined();
    expect(texto()).toMatch(/Confirmar, corregir o rechazar es de Tesorería y Finanzas\./);
  });

  it('un cargo sin contrato con propuesta abre ESA propuesta; uno sin nada abre el alta prellenada con la cuenta del banco', () => {
    const { c, fixture, http, boton } = montar(GESTION);
    c.cambiarVista('sin');
    fixture.detectChanges();
    boton('Ver la propuesta')!.click();
    fixture.detectChanges();
    expect(c.abiertoContrato()?.id).toBe('p1');
    c.cerrar();
    fixture.detectChanges();
    boton('Dar de alta su contrato')!.click();
    http.expectOne((r) => r.url.endsWith('/finance/payment-calendar/origin-accounts')).flush([{ id: 'a2', bank: 'BANCO Y', account_label: '0002', alias: null, kind: 'cheques' }]);
    fixture.detectChanges();
    expect(c.alta()).toBe(true);
    expect(c.prellenado()).toMatchObject({ cuenta_id: 'a2', dia_desde: 2 });
    expect(c.prellenado()?.renglones[0]).toMatchObject({ descripcion: 'COBRO PRIMA DE', importe_fijo: 25000 });
  });
});

describe('[PGP.214] Contratos de cargos del banco — confirmar, rechazar, terminar', () => {
  afterEach(() => verificar(TestBed.inject(HttpTestingController)));

  it('⛔ una propuesta con lo que le falta NO se puede confirmar (el botón se apaga y dice qué falta)', () => {
    const { c, fixture, boton, texto } = montar(GESTION);
    c.abrir(P1);
    fixture.detectChanges();
    expect(boton('Confirmar contrato')!.disabled).toBe(true);
    expect(texto()).toMatch(/Le falta para confirmarse.*Falta decir qué es/);
  });

  it('[PGP.216.1] por clasificar: ofrece lo que dice Kepler junto a «Qué es», y usarlo lo pone (y ya no se ofrece)', () => {
    const { c, fixture, http, boton, texto, detalle } = montar(GESTION);
    c.abrir(P1);
    fixture.detectChanges();
    expect(boton(/^Usar «/)).toBeUndefined();
    http.expectOne((r) => r.url.endsWith('/finance/charge-contracts/p1/plantilla-kepler')).flush({
      contrato_id: 'p1', medido: true, motivo: null, desde: '2025-12-09', hasta: '2026-12-09', renglones: [], cargos_sin_renglon: 0,
      tipo_sugerido: { tipo: 'arrendamiento', porque: 'arrendamiento vehicular, cuenta 602-001' },
      nombres: { acreedores: {}, conceptos: {}, proyectos: {}, departamentos: {} },
    });
    fixture.detectChanges();
    expect(texto()).toContain('Arrendamiento vehicular, cuenta 602-001.');
    boton('Usar «Arrendamiento»')!.click();
    fixture.detectChanges();
    expect(detalle()!.borrador().tipo).toBe('arrendamiento');
    expect(boton(/^Usar «/)).toBeUndefined();
  });

  it('sin correcciones, confirmar es UN POST con cuerpo vacío; el doble clic no confirma dos veces', () => {
    const { c, fixture, http, boton, avisos } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    const b = boton('Confirmar contrato')!;
    b.click(); b.click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/charge-contracts/p2/confirmar'));
    expect(req.request.body).toEqual({});
    http.expectNone((r) => r.method === 'PATCH');
    req.flush({ contrato: { ...P2, estado: 'confirmado' }, cargos: { generados: 2, ya_estaban: 0, omitidos: [] }, aviso: null });
    servir(http);
    expect(avisos.at(-1)).toMatchObject({ severity: 'success', summary: 'Contrato confirmado', detail: '2 cargos entraron al Calendario.' });
  });

  it('con correcciones, primero se GUARDAN (PATCH con sólo lo que cambió) y luego se confirma', () => {
    const { c, fixture, http, boton, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('acreedor', 'BANCO X SA');
    fixture.detectChanges();
    expect(c.sucio()).toBe(true);
    boton('Confirmar contrato')!.click();
    const patch = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/finance/charge-contracts/p2'));
    expect(patch.request.body).toMatchObject({ acreedor: 'BANCO X SA' });
    expect(patch.request.body).not.toHaveProperty('renglones');
    patch.flush({ contrato: { ...P2, acreedor: 'BANCO X SA' } });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/p2/confirmar')).flush({ contrato: { ...P2, estado: 'confirmado' }, cargos: { generados: 1, ya_estaban: 0, omitidos: [] } });
    servir(http);
  });

  it('⛔ guardado sí, confirmado no: se DICE así (rojo) y se vuelve a leer, porque la base sí cambió', () => {
    const { c, fixture, http, boton, detalle, avisos } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('notas', 'contrato de la cuenta');
    fixture.detectChanges();
    boton('Confirmar contrato')!.click();
    http.expectOne((r) => r.method === 'PATCH').flush({ contrato: P2 });
    http.expectOne((r) => r.url.endsWith('/p2/confirmar')).flush({ message: 'Solo una propuesta se confirma.' }, { status: 409, statusText: 'Conflict' });
    servir(http);
    expect(avisos.at(-1)).toMatchObject({ severity: 'error', summary: 'Se guardó lo corregido, pero NO se confirmó', detail: 'Solo una propuesta se confirma.' });
  });

  it('rechazar pide el motivo (3 letras o más) y lo manda', () => {
    const { c, fixture, http, boton } = montar(GESTION);
    c.abrir(P1);
    fixture.detectChanges();
    boton(/rechazar/)!.click();
    fixture.detectChanges();
    expect(boton('Rechazar propuesta')!.disabled).toBe(true);
    detalle(fixture)!.motivo.set('es un pago CIE');
    fixture.detectChanges();
    boton('Rechazar propuesta')!.click();
    const req: TestRequest = http.expectOne((r) => r.url.endsWith('/p1/rechazar'));
    expect(req.request.body).toEqual({ motivo: 'es un pago CIE' });
    req.flush({ contrato: { ...P1, estado: 'cancelado' } });
    servir(http);
  });

  it('terminar manda motivo y último día, y dice lo que salió del Calendario y lo que se quedó', () => {
    const { c, fixture, http, boton, avisos } = montar(GESTION);
    c.abrir(V1);
    fixture.detectChanges();
    boton('Terminar contrato')!.click();
    fixture.detectChanges();
    detalle(fixture)!.motivo.set('se liquidó');
    detalle(fixture)!.finTerminar.set('2026-11-30');
    fixture.detectChanges();
    boton('Terminar contrato')!.click();
    const req = http.expectOne((r) => r.url.endsWith('/v1/terminar'));
    expect(req.request.body).toEqual({ motivo: 'se liquidó', fin: '2026-11-30' });
    req.flush({ contrato: { ...V1, estado: 'terminado' }, cargos_retirados: { retirados: [{ allocation_id: 'x', fecha: '2026-12-04', periodo: '2026-12', importe: 5000 }], se_quedan: [{ allocation_id: 'y', fecha: '2026-12-05', motivo: 'su día ya está autorizado' }] } });
    servir(http);
    expect(avisos.at(-1)).toMatchObject({ severity: 'warn', summary: 'Contrato terminado' });
    expect(avisos.at(-1)?.detail).toMatch(/Salieron del Calendario 1 cargos .* 1 se quedan porque su día ya está autorizado/);
  });

  it('cerrar con algo tecleado PREGUNTA (el cajón recibe «sucio»)', () => {
    const { c, fixture, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('referencia', 'CTO-1');
    fixture.detectChanges();
    const peek = fixture.debugElement.query(By.css('app-side-peek')).componentInstance as { sucio: () => boolean };
    expect(peek.sucio()).toBe(true);
  });

  it('⛔ subir el PDF NO guarda lo tecleado: después de subirlo, el cajón sigue preguntando antes de cerrar', () => {
    const { c, fixture, http, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('referencia', 'CTO-1');
    fixture.detectChanges();
    const conPdf = { ...P2, documento: { nombre: 'contrato.pdf' } };
    detalle()!.escrito.emit({ contrato: conPdf, resumen: 'PDF guardado', detalle: 'contrato.pdf', tono: 'success' });
    servir(http, SIN, { ...LISTA, contratos: LISTA.contratos.map((x) => (x.id === 'p2' ? conPdf : x)) });
    fixture.detectChanges();
    expect(detalle()!.borrador().referencia).toBe('CTO-1');
    expect(c.sucio()).toBe(true);
  });

  it('guardar la corrección la vuelve la base: ya no queda nada «sin guardar» que preguntar', () => {
    const { c, fixture, http, boton, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('acreedor', 'BANCO X SA');
    fixture.detectChanges();
    expect(c.sucio()).toBe(true);
    boton('Guardar sin confirmar')!.click();
    const corregido = { ...P2, acreedor: 'BANCO X SA' };
    http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/finance/charge-contracts/p2')).flush({ contrato: corregido });
    servir(http, SIN, { ...LISTA, contratos: LISTA.contratos.map((x) => (x.id === 'p2' ? corregido : x)) });
    fixture.detectChanges();
    expect(detalle()!.borrador().acreedor).toBe('BANCO X SA');
    expect(detalle()!.sucio()).toBe(false);
    expect(c.sucio()).toBe(false);
  });

  it('lo que pasa al confirmar depende del contrato: el semanal provisiona, el que ya está en Kepler no programa nada', () => {
    const { c, fixture, texto, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    expect(texto()).toContain('su cargo de este mes y el del siguiente entran al Calendario');
    detalle()!.poner('kepler_acreedor', 'GS012');
    fixture.detectChanges();
    expect(texto()).toContain('Al confirmarlo no se programa ningún cargo');
    expect(texto()).toContain('Con él, el cargo del mes no se programa');
    detalle()!.poner('cadencia', 'semanal');
    detalle()!.poner('dia_desde', 5);
    fixture.detectChanges();
    // Las fechas se cuentan aquí, aparte de la regla: el viernes de esta semana si no ha pasado, y el de la siguiente.
    const d = new Date(`${HOY}T12:00:00Z`);
    const dow = d.getUTCDay() || 7;
    const viernes = (k: number) => fechaCortaMx(new Date(d.getTime() + (5 - dow + 7 * k) * 86_400_000).toISOString().slice(0, 10));
    expect(texto()).toContain(dow <= 5 ? `la provisión del ${viernes(0)} y la del ${viernes(1)} entran al Calendario` : `la provisión del ${viernes(1)} entra al Calendario`);
    expect(texto()).toContain('Con él, la semana cuyo gasto ya está en Kepler no se provisiona.');
  });

  it('⛔ [negativa] con un día de pago que no es de la semana, no promete fechas', () => {
    const { c, fixture, texto, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    detalle()!.poner('cadencia', 'semanal');
    detalle()!.poner('dia_desde', 15);
    fixture.detectChanges();
    expect(texto()).toContain('cada semana su provisión entra al Calendario antes del día de pago');
    expect(texto()).not.toContain('la provisión del');
  });

  it('⛔ la fecha del selector conserva su identidad al teclear otra cosa (un Date nuevo por ciclo = NG0103)', () => {
    // Medido 2026-11-29 en el navegador: con `[ngModel]="aFecha(...)"` cada ciclo entregaba un Date nuevo, el datepicker
    // lo reescribía y pedía otro ciclo — «Algo falló en esta pantalla» al abrir el detalle y en cada tecla.
    const { c, fixture, detalle } = montar(GESTION);
    c.abrir(P2);
    fixture.detectChanges();
    const d = detalle()!;
    const antes = d.inicioFecha();
    expect(antes?.getDate()).toBe(1);
    d.poner('notas', 'una nota');
    d.poner('referencia', 'CTO-2');
    fixture.detectChanges();
    expect(d.inicioFecha()).toBe(antes);
    d.poner('inicio', '2026-02-01');
    expect(d.inicioFecha()).not.toBe(antes);
    expect(d.inicioFecha()?.getMonth()).toBe(1);
  });
});

function detalle(fixture: { debugElement: { query: (p: unknown) => { componentInstance: unknown } | null } }) {
  return fixture.debugElement.query(By.directive(ContratoCargoDetalleComponent))?.componentInstance as ContratoCargoDetalleComponent | undefined;
}

describe('[PGP.214] la liga desde otra pantalla', () => {
  it('?vista=vig&contrato=v1 abre la vista y el contrato', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PermissionsService, useValue: llavesMock(GESTION) },
        provideRouter([{ path: 'contratos', component: FinanzasContratosCargoComponent }])],
    });
    const harness = await RouterTestingHarness.create();
    const c = await harness.navigateByUrl('/contratos?vista=vig&contrato=v1', FinanzasContratosCargoComponent);
    const http = TestBed.inject(HttpTestingController);
    servir(http);
    harness.detectChanges();
    expect(c.vista()).toBe('vig');
    expect(c.abiertoContrato()?.id).toBe('v1');
    expect((harness.routeNativeElement?.textContent ?? '').replace(/\s+/g, ' ')).toMatch(/Próximo cargo el .*Verlo en el Calendario/);
    verificar(http);
  });
});
