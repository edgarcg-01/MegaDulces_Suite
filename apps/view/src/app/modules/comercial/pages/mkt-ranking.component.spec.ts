import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';

import { MktRankingComponent } from './mkt-ranking.component';
import { PromoVenta, VendedorVenta, VentaComplemento, VentaSemana } from '../mkt-ranking.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { environment } from '../../../../environments/environment';

/**
 * `[MKT.30]`/`[MKT.31]` La pantalla de los dos rankings (maqueta v14). Lo que se prueba: lo que ve
 * Mercadotecnia, lo que pide al servidor y lo que escribe (objetivos), con datos sintéticos.
 */
const VENTA = `${environment.apiUrl}/commercial/mkt-ranking/venta`;
const OBJ = (id: string) => `${environment.apiUrl}/commercial/mkt-ranking/promos/${id}/objetivos`;

const promo = (over: Partial<PromoVenta>): PromoVenta => ({
  promo_id: 'k-62253', code: '62253', nombre: '3 PROD LA ROSA', paquetes: 157, dinero: 27464.8, objetivo: 200, avance: 0.785,
  por_canal: [{ canal: 'mostrador', paquetes: 100, dinero: 17000 }, { canal: 'preventa', paquetes: 57, dinero: 10464.8 }],
  por_sucursal: [
    { warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 90, dinero: 15000, objetivo: 100 },
    { warehouse_code: '02', nombre: 'Abastos', zona: 'LA PIEDAD RD', paquetes: 40, dinero: 7000, objetivo: 60 },
    { warehouse_code: '04', nombre: 'Yurécuaro', zona: 'Sin zona', paquetes: 27, dinero: 5464.8, objetivo: null },
  ],
  productos_nombres: ['PELLERZ LA ROSA'], productos_skus: ['R1'], proveedor: 'DULCES DEMO SA', productos_metodo: 'ticket_y_nombre',
  objetivo_sucursal: { fijo: null, mixto: false, automatico: 25, sucursales: ['01', '02'] },
  ...over,
});
const vendedor = (over: Partial<VendedorVenta>): VendedorVenta => ({
  clave: 'mostrador|01|P7', canal: 'mostrador', warehouse_code: '01', warehouse_name: 'Padre Hidalgo', vendedor: 'P7',
  nombre: 'VENDEDORA DEMO', detalle: 'Padre Hidalgo · le asignaron 3 tickets', fuente: 'cajera',
  paquetes: 9, tickets: 3, total: 1574.46, promos_sin_dato: 0,
  promos: [{ code: '62253', nombre: '3 PROD LA ROSA', paquetes: 9, precio: 174.94, total: 1574.46 }],
  ...over,
});
const venta = (over: Partial<VentaSemana> = {}): VentaSemana => ({
  semana: { lunes: '2026-11-09', domingo: '2026-11-15', numero: 46, hasta: '2026-11-15', en_curso: false },
  filtro: { canal: null, sucursal: null, zona: null },
  sucursales_lista: [{ code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD' }, { code: '04', nombre: 'Yurécuaro', zona: 'Sin zona' }],
  zonas_lista: ['LA PIEDAD RD', 'Sin zona'],
  totales: { paquetes: 186, objetivo: 200, dinero: 27464.8, promos: 2, promos_sin_dato: 1 },
  sucursal_top: { warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 90 },
  promos: [
    promo({}),
    promo({ promo_id: 'k-00126', code: '00126', nombre: 'KISSES = GRATIS 1', paquetes: 29, dinero: null, objetivo: null, avance: null,
      productos_nombres: [], productos_skus: [], proveedor: null, productos_metodo: 'sin_identificar', por_canal: [{ canal: 'mostrador', paquetes: 29, dinero: null }],
      por_sucursal: [{ warehouse_code: '01', nombre: 'Padre Hidalgo', zona: 'LA PIEDAD RD', paquetes: 29, dinero: null, objetivo: null }],
      objetivo_sucursal: { fijo: 4, mixto: false, automatico: 3, sucursales: ['01'] } }),
  ],
  codigos_barras: { R1: ['7501000000017'] },
  vendedores: [
    vendedor({ clave: 'preventa|06|06:1V001', canal: 'preventa', nombre: 'VENDEDOR VECINAL DEMO', detalle: 'Ruta 1V001 · Canindo', fuente: 'asignacion', paquetes: 30, total: 5000 }),
    vendedor({}),
  ],
  mostrador: { tickets_con_promo: 10, tickets_asignados: 4 },
  dinero_contrastado: { mostrador: true, preventa: false, ruta: false, mayoreo: false },
  criterio: 'criterio', consultado_at: '2026-11-19T06:00:00Z',
  ...over,
});

/** Lo que la pantalla y sus piezas le preguntan a los permisos (page-tabs pregunta isAdmin y hasAny). */
const permisos = (gestiona: boolean) => ({
  has: () => gestiona, hasAny: () => gestiona, hasExplicit: () => gestiona, isAdmin: () => false, isSuperadmin: () => false, cargado: () => true,
});

/**
 * `[MKT.58]` La pantalla hace DOS consultas (el ranking y el complemento). `c = null` deja el complemento
 * sin responder (el caso «todavía no llega»); entonces no se espera a `whenStable`, que nunca llegaría.
 */
async function montar(d: VentaSemana, gestiona = true, c: VentaComplemento | null = complementoVacio()) {
  TestBed.configureTestingModule({
    imports: [MktRankingComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService,
      { provide: PermissionsService, useValue: permisos(gestiona) }],
  });
  const fixture = TestBed.createComponent(MktRankingComponent);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((req) => req.url === VENTA).flush(d);
  if (c) {
    http.expectOne((req) => req.url === COMPLEMENTO).flush(c);
    await fixture.whenStable();
  } else {
    await new Promise((ok) => setTimeout(ok, 0));
  }
  fixture.detectChanges();
  return { fixture, http, comp: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}
// `Element` y no `HTMLElement`: `querySelectorAll(...)` entrega `Element[]` (tsconfig.spec lo marcaba en cada `.map(texto)`).
const texto = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');

describe('[MKT.30] Ranking de promociones: toda la venta', () => {
  it('pide la semana GLOBAL (sin canal) y ordena por paquetes, con dinero y objetivo', async () => {
    TestBed.configureTestingModule({
      imports: [MktRankingComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService, { provide: PermissionsService, useValue: permisos(true) }],
    });
    const fixture = TestBed.createComponent(MktRankingComponent);
    fixture.detectChanges();
    const req = TestBed.inject(HttpTestingController).expectOne((r) => r.url === VENTA);
    expect(req.request.params.keys()).toEqual([]);
    req.flush(venta());
    TestBed.inject(HttpTestingController).expectOne((r) => r.url === COMPLEMENTO).flush(complementoVacio());
    await fixture.whenStable(); fixture.detectChanges();
    const filas = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tr.vt-fila')].map(texto);
    expect(filas[0]).toContain('3 PROD LA ROSA');
    expect(filas[0]).toContain('157');
    expect(filas[0]).toContain('$27,464.80');
    expect(filas[0]).toContain('79 %');
  });

  it('[MKT.31] sin producto identificado dice «sin dato», nunca $0', async () => {
    const { el } = await montar(venta());
    const kisses = [...el.querySelectorAll('tr.vt-fila')].map(texto).find((t) => t.includes('KISSES'))!;
    expect(kisses).toContain('sin dato');
    expect(kisses).not.toContain('$0.00');
    expect(kisses).toContain('Producto sin identificar');
  });

  it('[MKT.31] declara el dinero de los canales sin contrastar; filtrando Sucursales ya no', async () => {
    const { el, comp, fixture, http } = await montar(venta());
    expect(texto(el)).toContain('Dinero de Ruta vecinal, Ruta directa, Telemarketing: todavía sin contrastar');
    comp.elegirCanal('mostrador');
    fixture.detectChanges();
    http.expectOne((r) => r.url === VENTA && r.params.get('canal') === 'mostrador').flush(venta({ filtro: { canal: 'mostrador', sucursal: null, zona: null } }));
    http.expectOne((r) => r.url === COMPLEMENTO && r.params.get('canal') === 'mostrador').flush(complementoVacio());
    await fixture.whenStable(); fixture.detectChanges();
    expect(texto(el)).not.toContain('todavía sin contrastar');
  });

  it('los filtros los aplica el servidor: canal, sucursal y zona viajan como parámetros', async () => {
    const { comp, fixture, http } = await montar(venta());
    comp.elegirCanal('preventa'); comp.elegirSucursal('01'); comp.elegirZona('Sin zona');
    fixture.detectChanges();
    const req = http.expectOne((r) => r.url === VENTA && r.params.get('canal') === 'preventa');
    expect(req.request.params.get('sucursal')).toBe('01');
    expect(req.request.params.get('zona')).toBe('Sin zona');
    req.flush(venta());
  });

  it('buscar filtra filas pero NO renumera: el lugar es el de la semana', async () => {
    const { el, comp, fixture } = await montar(venta());
    comp.busqueda.set('kisses');
    fixture.detectChanges();
    const filas = [...el.querySelectorAll('tr.vt-fila')].map(texto);
    expect(filas).toHaveLength(1);
    expect(filas[0].trim().startsWith('2')).toBe(true);
  });

  it('[MKT.27] la pistola: un código de barras encuentra la promo de su producto; también el proveedor', async () => {
    const { el, comp, fixture } = await montar(venta());
    comp.busqueda.set('7501000000017');
    fixture.detectChanges();
    expect([...el.querySelectorAll('tr.vt-fila')].map(texto)).toEqual([expect.stringContaining('3 PROD LA ROSA')]);
    comp.busqueda.set('dulces demo');
    expect(comp.filasPromos().map((p) => p.code)).toEqual(['62253']);
  });

  it('[negativa] sin códigos de barras leídos, lo dice en vez de «ninguna coincide»', async () => {
    const { el, comp, fixture } = await montar(venta({ codigos_barras: null }));
    comp.busqueda.set('7501000000017');
    fixture.detectChanges();
    expect(texto(el)).toContain('No se pudieron leer los códigos de barras');
  });

  it('la promo abre DÓNDE se vendió: por canal y, por zona, suma sus sucursales', async () => {
    const { el, comp, fixture } = await montar(venta());
    comp.abrirPromo(comp.datos()!.promos[0]);
    fixture.detectChanges();
    expect(texto(el)).toContain('Dónde se vendió');
    expect(texto(el)).toContain('Ruta vecinal');
    expect(texto(el)).not.toContain('Quién la vendió');
    comp.desglose.set('zona');
    expect(comp.filasDesglose()).toEqual([
      { clave: 'LA PIEDAD RD', nombre: 'LA PIEDAD RD', zona: 'LA PIEDAD RD', paquetes: 130, objetivo: 160, dinero: 22000, avance: null, semaforo: null },
      { clave: 'Sin zona', nombre: 'Sin zona', zona: 'Sin zona', paquetes: 27, objetivo: null, dinero: 5464.8, avance: null, semaforo: null },
    ]);
  });
});

describe('[MKT.30] Ranking de vendedores: lo que se le cargó', () => {
  it('lista a los vendedores de todos los canales (el ranking de siempre, ahora en la vista Vendedores)', async () => {
    const { el, comp, fixture } = await montar(venta());
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    const filas = [...el.querySelectorAll('tr.vt-fila')].map(texto);
    expect(filas[0]).toContain('VENDEDOR VECINAL DEMO');
    expect(filas[0]).toContain('Ruta vecinal');
    expect(filas[1]).toContain('VENDEDORA DEMO');
  });

  it('[MKT.58] el mostrador sin asignar sale como «piso» y se dice cuántos asignó la cajera', async () => {
    const piso = vendedor({ clave: 'mostrador|01|piso:01:10003', vendedor: 'piso:01:10003', nombre: 'Padre Hidalgo · piso', fuente: 'piso',
      detalle: 'Padre Hidalgo · Kepler lo registra a nombre del piso: sin vendedora asignada', paquetes: 40, tickets: 6 });
    const { el, comp, fixture } = await montar(venta({ vendedores: [piso], mostrador: { tickets_con_promo: 10, tickets_asignados: 4 } }));
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    expect(texto(el)).toContain('Padre Hidalgo · piso');
    expect(texto(el)).toContain('asignó vendedora a 4 de 10 tickets con promoción');
    comp.abrirVendedor(comp.datos()!.vendedores[0]);
    fixture.detectChanges();
    expect(texto(el)).toContain('No es una persona: es el piso de la tienda');
    expect(texto(el)).not.toContain('Se lo asignó la cajera');
  });

  it('el vendedor abre sus promociones con precio por paquete y total', async () => {
    const { el, comp, fixture } = await montar(venta());
    comp.elegirVista('vendedores');
    comp.abrirVendedor(comp.datos()!.vendedores[1]);
    fixture.detectChanges();
    const t = texto(el);
    expect(t).toContain('Lo que vendió');
    expect(t).toContain('$174.94');
    expect(t).toContain('$1,574.46');
    expect(t).toContain('Se lo asignó la cajera en su arqueo: 3 tickets');
  });
});

describe('[MKT.30] Objetivos: en un solo lugar', () => {
  it('guarda el mismo objetivo en cada sucursal donde se vende (mostrador) con el endpoint de siempre', async () => {
    const { comp, http, fixture } = await montar(venta());
    const rosa = comp.datos()!.promos[0];
    comp.editarObjetivo(rosa, '30');
    expect(comp.cambios().size).toBe(1);
    const p = comp.guardarObjetivos();
    const req = http.expectOne(OBJ('k-62253'));
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ items: [
      { warehouse_code: '01', canal: 'mostrador', vendor_code: '', objetivo_semanal: 30 },
      { warehouse_code: '02', canal: 'mostrador', vendor_code: '', objetivo_semanal: 30 },
    ] });
    req.flush({ guardados: 2, quitados: 0 });
    await p;
    fixture.detectChanges();
    http.expectOne((r) => r.url === VENTA).flush(venta()); // recarga
    expect(comp.cambios().size).toBe(0);
  });

  it('borrar el número = volver al automático (se manda null)', async () => {
    const { comp, http, fixture } = await montar(venta());
    const kisses = comp.datos()!.promos[1];
    expect(comp.valorObjetivo(kisses)).toBe('4');
    comp.editarObjetivo(kisses, '');
    const p = comp.guardarObjetivos();
    const req = http.expectOne(OBJ('k-00126'));
    expect(req.request.body.items[0].objetivo_semanal).toBeNull();
    req.flush({ guardados: 0, quitados: 1 });
    await p;
    fixture.detectChanges();
    http.expectOne((r) => r.url === VENTA).flush(venta()); // recarga
  });

  it('[negativa] escribir lo mismo que ya tenía no cuenta como cambio', async () => {
    const { comp } = await montar(venta());
    comp.editarObjetivo(comp.datos()!.promos[1], '4');
    expect(comp.cambios().size).toBe(0);
  });

  it('[negativa] si falla el guardado, lo escrito se queda', async () => {
    const { comp, http } = await montar(venta());
    comp.editarObjetivo(comp.datos()!.promos[0], '30');
    const p = comp.guardarObjetivos();
    http.expectOne(OBJ('k-62253')).flush({ message: 'x' }, { status: 500, statusText: 'Error' });
    await p;
    expect(comp.cambios().get('k-62253')).toBe('30');
  });

  it('[negativa] sin permiso de Mercadotecnia, los objetivos se ven pero no se cambian', async () => {
    const { el, comp, fixture } = await montar(venta(), false);
    comp.objetivosAbierto.set(true);
    fixture.detectChanges();
    await fixture.whenStable(); fixture.detectChanges();
    const inputs = [...el.querySelectorAll<HTMLInputElement>('input.vt-obj')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.disabled)).toBe(true);
    expect(texto(el)).toContain('hace falta permiso de Mercadotecnia');
  });
});

/** `[MKT.58]` Las vistas: Activas (el ranking) · Vigentes · No activas · Vendedores, y el calendario de dos modos. */
const COMPLEMENTO = `${environment.apiUrl}/commercial/mkt-ranking/venta/complemento`;
const complemento = (over: Partial<VentaComplemento> = {}): VentaComplemento => ({
  semana: venta().semana,
  no_activas: [
    { code: '09095', nombre: '3 PROD ANAHUAC = GRATIS 1 EXH', ultima_venta: '2026-07-17', tipo_mecanica: 'compra_y_regalo' as VentaComplemento['no_activas'][number]['tipo_mecanica'] },
    { code: '00523', nombre: '1 CJ WINIS = GRATIS 5 TIRAS', ultima_venta: null, tipo_mecanica: 'compra_y_regalo' as VentaComplemento['no_activas'][number]['tipo_mecanica'] },
  ],
  vendedores_actividad: [
    { clave: 'preventa|06|06:1V001', canal: 'preventa', warehouse_code: '06', warehouse_name: 'Canindo', vendedor: '06:1V001', nombre: 'VENDEDOR VECINAL DEMO', detalle: 'Ruta 1V001', fuente: 'asignacion', tickets: 120 },
    { clave: 'mostrador|01|P7', canal: 'mostrador', warehouse_code: '01', warehouse_name: 'Padre Hidalgo', vendedor: 'P7', nombre: 'VENDEDORA DEMO', detalle: 'd', fuente: 'cajera', tickets: 12 },
    { clave: 'mayoreo|02|02:TLMKT01', canal: 'mayoreo', warehouse_code: '02', warehouse_name: 'Abastos', vendedor: '02:TLMKT01', nombre: 'TELEMARKETING DEMO', detalle: 'Ruta TLMKT01', fuente: 'kepler', tickets: 33 },
  ],
  fuera: { desactivadas: 0, otros_canales: 0 },
  consultado_at: '2026-11-19T06:00:00Z',
  ...over,
});
/** Con vigente: la Kisses en 0 (no vendió en el periodo, sí en las 4 semanas previas). */
const conVigente = () => venta({
  promos: [venta().promos[0], { ...venta().promos[1], paquetes: 0, dinero: null, ultima_venta: '2026-11-03', vendia_en: ['01', '04'], por_canal: [], por_sucursal: [] }],
});
const complementoVacio = () => complemento({ no_activas: [], vendedores_actividad: [] });
const montarCon = (d: VentaSemana, c: VentaComplemento | null) => montar(d, true, c);

describe('[MKT.58] las vistas de Promociones', () => {
  it('⭐ Activas es el ranking: sólo las que vendieron; las vigentes en 0 van aparte con su conteo', async () => {
    const { el, comp } = await montarCon(conVigente(), complemento());
    expect([...el.querySelectorAll('tr.vt-fila')].map(texto)).toEqual([expect.stringContaining('3 PROD LA ROSA')]);
    expect(comp.opcionesVista().map((o) => [o.value, o.count])).toEqual([['activas', 1], ['vigentes', 1], ['no_activas', 2], ['vendedores', 3]]);
  });

  it('Vigentes: la que no vendió, con su última venta y dónde vendía', async () => {
    const { el, comp, fixture } = await montarCon(conVigente(), complemento());
    comp.elegirVista('vigentes');
    fixture.detectChanges();
    const filas = [...el.querySelectorAll('tr.vt-fila')].map(texto);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toContain('KISSES');
    expect(filas[0]).toContain('3 nov');
    expect(filas[0]).toContain('Padre Hidalgo · Yurécuaro');
  });

  it('No activas: por tramo de su última venta; la nunca vendida se dice así, no con una fecha', async () => {
    const { el, comp, fixture } = await montarCon(venta(), complemento());
    comp.elegirVista('no_activas');
    fixture.detectChanges();
    const t = texto(el);
    expect(t).toContain('2 de 2 promociones');
    expect(t).toContain('Nunca vendidas (1)');
    expect(t).toContain('sin venta en el ODS');
    expect(t).toContain('Canal, sucursal y zona no aplican');
  });

  it('⭐ Vendedores: también los que vendieron sin promociones, con tickets y % de los suyos', async () => {
    const { el, comp, fixture } = await montarCon(venta(), complemento());
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    const t = texto(el);
    expect(t).toContain('Sin promociones en el periodo (1)');
    expect(t).toContain('TELEMARKETING DEMO');
    // La vendedora: 3 tickets con promo de 12 = 25 %.
    expect([...el.querySelectorAll('tr.vt-fila')].map(texto).find((x) => x.includes('VENDEDORA DEMO'))).toContain('25 %');
  });

  it('[negativa] mientras la actividad no llega, NO se pinta 0: no hay conteo de Vendedores ni sección «sin promociones»', async () => {
    const { el, comp, fixture } = await montarCon(venta(), null);
    expect(comp.opcionesVista().find((o) => o.value === 'vendedores')?.count).toBeUndefined();
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    expect(texto(el)).toContain('Buscando a quienes vendieron sin promociones');
    expect(texto(el)).not.toContain('Sin promociones en el periodo');
  });

  it('el complemento pide el mismo periodo y filtros que el ranking', async () => {
    const { comp, http, fixture } = await montarCon(venta(), complemento());
    comp.elegirCanal('preventa');
    fixture.detectChanges();
    const r = http.expectOne((x) => x.url === COMPLEMENTO);
    expect(r.request.params.get('canal')).toBe('preventa');
  });

  it('el calendario abre en el modo de lo que se ve (semana o rango), y cambia de modo limpio', async () => {
    const { comp } = await montarCon(venta(), complemento());
    comp.abrirCalendario();
    expect(comp.modoCal()).toBe('semana');
    comp.cambiarModoCal('rango');
    expect(comp.modoCal()).toBe('rango');
    expect(comp.rangoTmp()).toBeNull();
    TestBed.resetTestingModule();
    const rango = await montarCon(venta({ semana: { ...venta().semana, rango: true } as VentaSemana['semana'] }), complemento());
    rango.comp.abrirCalendario();
    expect(rango.comp.modoCal()).toBe('rango');
  });

  it('con un rango elegido, el complemento pide el MISMO rango (desde/hasta), no la semana', async () => {
    const { comp, http, fixture } = await montarCon(venta(), complemento());
    comp.rangoTmp.set([new Date(2026, 10, 10), new Date(2026, 10, 24)]);
    expect(comp.aplicarRango()).toBe(true);
    fixture.detectChanges();
    const r = http.expectOne((x) => x.url === COMPLEMENTO);
    expect([r.request.params.get('desde'), r.request.params.get('hasta'), r.request.params.get('semana')]).toEqual(['2026-11-10', '2026-11-24', null]);
  });

  it('[negativa] si el complemento falla: «sin dato» y Reintentar, nunca «cargando…» para siempre', async () => {
    const { el, comp, http, fixture } = await montar(venta(), true, null);
    http.expectOne((r) => r.url === COMPLEMENTO).flush('boom', { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    const t = texto(el);
    expect(t).toContain('No se pudo leer la actividad de todos los vendedores');
    expect(t).toContain('Reintentar');
    expect(t).not.toContain('cargando…');
    expect(t).not.toContain('Buscando a quienes vendieron sin promociones');
  });

  it('Activas vacía por falta de venta lo dice (y manda a Vigentes), no «ninguna coincide con «»»', async () => {
    const { el } = await montarCon(conVigente(), complemento());
    // La búsqueda vacía con las dos promos: sólo la Rosa vendió, así que hay filas. Probamos el caso sin activas:
    TestBed.resetTestingModule();
    const solo = await montarCon(venta({ promos: [conVigente().promos[1]] }), complemento());
    expect(texto(solo.el)).toContain('Ninguna promoción ha vendido en este periodo; 1 vigente está en «Vigentes»');
    expect(texto(solo.el)).not.toContain('coincide con «»');
    void el;
  });

  it('[negativa] el estado vacío del ranking no tapa Vendedores: sin promos, la actividad se ve', async () => {
    const { el, comp, fixture } = await montarCon(venta({ promos: [], vendedores: [] }), complemento());
    comp.elegirVista('vendedores');
    fixture.detectChanges();
    expect(texto(el)).toContain('Sin promociones en el periodo (3)');
  });

  it('el «Lugar» del detalle es entre las que vendieron; una vigente no tiene lugar', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.abrirPromo(comp.datos()!.promos[1]);
    expect(comp.metricasPromo().find((m) => m.label === 'Lugar')?.value).toBe('sin venta en el periodo');
    comp.abrirPromo(comp.datos()!.promos[0]);
    expect(comp.metricasPromo().find((m) => m.label === 'Lugar')?.value).toBe('#1 de 1');
  });

  it('«Quien más paquetes vendió» nunca es el piso (no es una persona)', async () => {
    const piso = vendedor({ clave: 'mostrador|01|piso:01:10003', vendedor: 'piso:01:10003', nombre: 'Padre Hidalgo · piso', fuente: 'piso', paquetes: 999 });
    const { comp } = await montarCon(venta({ vendedores: [piso, vendedor({})] }), complemento());
    expect(comp.metricasVendedores().find((m) => m.label === 'Quien más paquetes vendió')?.value).toBe('VENDEDORA DEMO');
  });

  it('[negativa] cambiar de vista limpia la mecánica (un filtro que ya no se ve no sigue filtrando)', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.mecanica.set('combo');
    comp.elegirVista('vigentes');
    expect(comp.mecanica()).toBeNull();
  });

  it('los pisos no cuentan como vendedores: se dicen aparte', async () => {
    const piso = vendedor({ clave: 'mostrador|01|piso:01:10003', vendedor: 'piso:01:10003', nombre: 'Padre Hidalgo · piso', fuente: 'piso', paquetes: 999 });
    const act = complemento({ vendedores_actividad: [...complemento().vendedores_actividad,
      { clave: 'mostrador|01|piso:01:10003', canal: 'mostrador', warehouse_code: '01', warehouse_name: 'Padre Hidalgo', vendedor: 'piso:01:10003', nombre: 'Padre Hidalgo · piso', detalle: 'd', fuente: 'piso', tickets: 4000 }] });
    const { comp } = await montarCon(venta({ vendedores: [piso, vendedor({})] }), act);
    const m = comp.metricasVendedores();
    expect(m.find((x) => x.label === 'Vendedores en estas zonas')).toMatchObject({ value: 3, sub: 'vendieron algo en el periodo · más 1 piso de tienda' });
    expect(m.find((x) => x.label === 'Vendieron promociones')?.value).toBe(1);
  });

});

describe('[MKT.59] el reporte: lo arma quien lo saca', () => {
  beforeEach(() => { try { localStorage.removeItem('mkt-reporte:config:v1'); } catch { /* */ } });

  it('un solo botón «Reporte» (ya no «PDF» ni «Reporte para proveedor»)', async () => {
    const { el } = await montarCon(conVigente(), complemento());
    const botones = [...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(botones).toContain('Reporte');
    expect(botones).not.toContain('PDF');
    expect(botones).not.toContain('Reporte para proveedor');
  });

  it('⭐ el armador lleva TODO lo de la página: Activas, Vigentes, No activas, Vendedores…', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.usarPlantilla('todo');
    const r = comp.reporteArmado()!;
    expect(r.secciones.map((s) => s.id)).toEqual(['resumen', 'activas', 'vigentes', 'no_activas', 'vendedores', 'sin_promos', 'detalle_vendedores']);
    expect(r.secciones.find((s) => s.id === 'vigentes')!.renglones).toBe(1);
  });

  it('las plantillas, el orden, las secciones y las columnas cambian lo que sale', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.usarPlantilla('ranking');
    expect(comp.reporteArmado()!.secciones.map((s) => s.id)).toEqual(['resumen', 'activas']);
    comp.moverSeccion(1, -1);
    expect(comp.reporteArmado()!.secciones.map((s) => s.id)).toEqual(['activas', 'resumen']);
    comp.alternarSeccion('resumen');
    expect(comp.reporteArmado()!.secciones.map((s) => s.id)).toEqual(['activas']);
    comp.alternarColumna('activas', 'dinero');
    expect(comp.reporteArmado()!.secciones[0].tablas[0].head).not.toContain('Dinero');
    comp.todasLasColumnas('activas');
    expect(comp.reporteArmado()!.secciones[0].tablas[0].head).toContain('Por canal');
  });

  it('«Empezar de una plantilla» conserva el proveedor; «Empezar de nuevo» vuelve a todos, sin título', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.cambiarCfg({ proveedor: 'PROVEEDOR X', titulo: 'T' });
    comp.usarPlantilla('proveedor');
    expect(comp.repCfg().proveedor).toBe('PROVEEDOR X');
    comp.empezarDeNuevo();
    expect(comp.repCfg()).toMatchObject({ proveedor: '__todos__', titulo: '' });
  });

  it('prender «un renglón por sucursal» marca la columna Sucursal', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.usarPlantilla('proveedor');
    comp.alternarPorSucursal('activas');
    expect(comp.repCfg().secciones.find((s) => s.id === 'activas')!.columnas).toContain('sucursal');
  });

  it('⭐ la búsqueda de la pantalla se aplica si se pide, y si no, sale todo', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.usarPlantilla('proveedor');
    comp.busqueda.set('no existe nada así');
    expect(comp.hayFiltrosPantalla()).toBe(true);
    expect(comp.reporteArmado()!.secciones.every((s) => s.renglones === 0)).toBe(true);
    comp.cambiarCfg({ filtrosPantalla: false });
    expect(comp.reporteArmado()!.secciones.find((s) => s.id === 'activas')!.renglones).toBe(1);
  });

  it('lo que se arma se recuerda en este navegador, y lo guardado roto no rompe la pantalla', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.cambiarCfg({ titulo: 'Junta del lunes' });
    expect(JSON.parse(localStorage.getItem('mkt-reporte:config:v1')!).titulo).toBe('Junta del lunes');
    TestBed.resetTestingModule();
    localStorage.setItem('mkt-reporte:config:v1', '{roto');
    const otra = await montarCon(conVigente(), complemento());
    expect(otra.comp.repCfg().secciones.filter((s) => s.incluir).map((s) => s.id)).toEqual(['resumen', 'activas']);
  });

  it('[negativa] sin nada que imprimir no genera el PDF', async () => {
    const { comp } = await montarCon(conVigente(), complemento());
    comp.cambiarCfg({ secciones: comp.repCfg().secciones.map((s) => ({ ...s, incluir: false })) });
    expect(comp.reporteArmado()!.vacio).toBe(true);
    await comp.generarReporte();
    expect(comp.generando()).toBe(false);
  });

  it('⭐ el armador avisa si un reporte para un proveedor lleva datos de vendedores', async () => {
    const { comp, el, fixture } = await montarCon(conVigente(), complemento());
    comp.usarPlantilla('vendedores');
    comp.cambiarCfg({ proveedor: 'PROVEEDOR X' });
    comp.abrirReporte();
    fixture.detectChanges();
    expect(document.body.textContent ?? '').toContain('lleva datos de vendedores');
    void el;
  });
});

/**
 * `[MKT.52]` `[MKT.70]` `[MKT.71]` Los objetivos en el panel de la promoción: arriba (antes de «Dónde se vendió»),
 * agrupados por sucursal (pulido), con el objetivo GLOBAL aparte, y todo se guarda con un solo botón.
 */
describe('[MKT.71] objetivos en el panel de la promoción', () => {
  const GLOBAL = (id: string) => `${environment.apiUrl}/commercial/mkt-ranking/promos/${id}/objetivo-global`;
  const part = (over: Partial<NonNullable<PromoVenta['por_participante']>[number]>) => ({
    warehouse_code: '01', nombre: 'Padre Hidalgo', canal: 'mostrador' as const, vendor_code: '', paquetes: 0,
    objetivo: null as number | null, objetivo_semanal: null as number | null, fijo: false, avance: null as number | null, semaforo: null, ...over,
  });
  const conPanel = (over: Partial<PromoVenta> = {}) => venta({
    promos: [promo({
      por_participante: [
        part({ paquetes: 20, objetivo: 20, objetivo_semanal: 20, fijo: true, avance: 1 }),
        part({ canal: 'preventa', vendor_code: '01:1V001', paquetes: 5, objetivo: 10, objetivo_semanal: 10, avance: 0.5 }),
        part({ warehouse_code: '02', nombre: 'Abastos', paquetes: 3, objetivo: 5, objetivo_semanal: 5, avance: 0.6 }),
      ],
      objetivo: 35, objetivo_renglones: 35, objetivo_global_semanal: null, objetivo_fuente: 'renglones',
      ...over,
    })],
  });
  const abrir = async (d = conPanel(), gestiona = true) => {
    const m = await montar(d, gestiona);
    (m.el.querySelector('tr.vt-fila') as HTMLElement).click();
    m.fixture.detectChanges();
    return m;
  };
  const escribir = (m: Awaited<ReturnType<typeof abrir>>, input: HTMLInputElement, v: string) => {
    input.value = v; input.dispatchEvent(new Event('input')); m.fixture.detectChanges();
  };
  const panel = () => document.querySelector('app-side-peek') as HTMLElement;

  it('«Objetivos» va arriba: antes de «Dónde se vendió»', async () => {
    await abrir();
    const h3 = [...panel().querySelectorAll('h3.vt-h3')].map((h) => texto(h as HTMLElement).trim());
    expect(h3.indexOf('Objetivos')).toBeGreaterThanOrEqual(0);
    expect(h3.indexOf('Objetivos')).toBeLessThan(h3.findIndex((t) => t.startsWith('Dónde se vendió')));
  });

  it('pulido: cada sucursal una vez con su subtotal, sus canales debajo; el fijo con caja, el automático sin ella', async () => {
    await abrir();
    const suc = [...panel().querySelectorAll('tr.vt-og-suc')].map((r) => texto(r as HTMLElement));
    expect(suc).toHaveLength(2);
    expect(suc[0]).toContain('Padre Hidalgo');
    expect(suc[0]).toContain('25'); // 20 + 5 paquetes
    expect(suc[0]).toContain('30'); // 20 + 10 de objetivo
    expect(panel().querySelectorAll('tr.vt-og-can')).toHaveLength(3);
    const cajas = [...panel().querySelectorAll('input.vt-obj--fila')] as HTMLInputElement[];
    expect(cajas[0].classList.contains('vt-obj--fijo')).toBe(true);
    expect(cajas[1].classList.contains('vt-obj--fijo')).toBe(false);
    expect(cajas[1].placeholder).toBe('10'); // sin «auto»: lo dice el encabezado una vez
    expect(texto(panel())).toContain('vacío = automático');
  });

  it('el global dice con qué se mide la promoción (sin global: la suma de los renglones)', async () => {
    await abrir();
    expect(texto(panel().querySelector('#vt-obj-global-txt') as HTMLElement)).toContain('suma de los renglones (35)');
    const m2 = conPanel({ objetivo: 120, objetivo_global_semanal: 120, objetivo_fuente: 'global', avance: 157 / 120 });
    TestBed.resetTestingModule();
    await abrir(m2);
    expect((panel().querySelector('#vt-obj-global') as HTMLInputElement).value).toBe('120');
    expect(texto(panel().querySelector('#vt-obj-global-txt') as HTMLElement)).toContain('Manda el global · los renglones suman 35');
  });

  it('guarda el GLOBAL y el renglón con el mismo botón: primero el global (crea el renglón de una promo de Kepler)', async () => {
    const m = await abrir();
    escribir(m, panel().querySelector('#vt-obj-global') as HTMLInputElement, '120');
    escribir(m, panel().querySelectorAll('input.vt-obj--fila')[1] as HTMLInputElement, '15');
    expect(texto(panel())).toContain('2 cambios sin guardar');
    const boton = [...panel().querySelectorAll('button')].find((b) => texto(b as HTMLElement).includes('Guardar objetivos')) as HTMLButtonElement;
    boton.click();
    const g = m.http.expectOne(GLOBAL('k-62253'));
    expect(g.request.method).toBe('PUT');
    expect(g.request.body).toEqual({ objetivo_semanal: 120 });
    g.flush({ promo_id: 'uuid-nuevo', objetivo_global_semanal: 120 });
    await new Promise((ok) => setTimeout(ok, 0));
    const o = m.http.expectOne(OBJ('k-62253'));
    expect(o.request.body).toEqual({ items: [{ warehouse_code: '01', canal: 'preventa', vendor_code: '01:1V001', objetivo_semanal: 15 }] });
    o.flush({ guardados: 1, quitados: 0 });
    await new Promise((ok) => setTimeout(ok, 0));
    m.http.match((r) => r.url === VENTA || r.url === COMPLEMENTO).forEach((r) => r.flush(r.request.url === VENTA ? conPanel() : complementoVacio()));
    m.fixture.detectChanges();
    expect(m.comp.nCambiosP()).toBe(0);
  });

  it('[negativa] si el global falla, no se mandan los renglones y lo escrito se queda', async () => {
    const m = await abrir();
    escribir(m, panel().querySelector('#vt-obj-global') as HTMLInputElement, '120');
    const boton = [...panel().querySelectorAll('button')].find((b) => texto(b as HTMLElement).includes('Guardar objetivos')) as HTMLButtonElement;
    boton.click();
    m.http.expectOne(GLOBAL('k-62253')).flush({ message: 'x' }, { status: 400, statusText: 'Bad Request' });
    await new Promise((ok) => setTimeout(ok, 0));
    m.http.expectNone(OBJ('k-62253'));
    expect(m.comp.cambioGlobal()).toBe('120');
    expect(m.comp.nCambiosP()).toBe(1);
  });

  it('vaciar el global lo QUITA (manda null), no lo deja en 0', async () => {
    TestBed.resetTestingModule();
    const m = await abrir(conPanel({ objetivo: 120, objetivo_global_semanal: 120, objetivo_fuente: 'global' }));
    escribir(m, panel().querySelector('#vt-obj-global') as HTMLInputElement, '');
    ([...panel().querySelectorAll('button')].find((b) => texto(b as HTMLElement).includes('Guardar objetivos')) as HTMLButtonElement).click();
    expect(m.http.expectOne(GLOBAL('k-62253')).request.body).toEqual({ objetivo_semanal: null });
  });

  it('sin permiso de gestionar: se ven, pero el global y los renglones no se editan', async () => {
    await abrir(conPanel(), false);
    expect((panel().querySelector('#vt-obj-global') as HTMLInputElement).disabled).toBe(true);
    expect(([...panel().querySelectorAll('input.vt-obj--fila')] as HTMLInputElement[]).every((i) => i.disabled)).toBe(true);
    expect(texto(panel())).toContain('hace falta permiso de Mercadotecnia');
  });
});
