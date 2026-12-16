import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type {
  CobroLlegada, CorteCobro, CorteLlegada, CorteRow, CortesSucursalesResponse, FacturaContado, FacturaCorte, FacturaEstadoCorte,
  FacturasContadoResponse, FacturasContadoTipo,
} from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import {
  FILTROS_FACTURAS, FinanzasFacturasContadoComponent, SUCURSALES_POS, aDondeFactura, camposBuscablesDeFactura, celdaFactura,
  cumpleFiltroFactura, respuestaDelRastro, resumenDeFacturas,
} from './finanzas-facturas-contado.component';
import { FinanzasCortesSucursalesComponent } from './finanzas-cortes-sucursales.component';
import { celdaLlegada, consultaDeCortes, ligaAlCorte, ligaAlRastro } from './cortes-sucursales.shared';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

/**
 * `[CSU.32]` «Facturas de contado»: de cada factura, su ticket, el corte de su turno y si el dinero de ese corte llegó
 * (anexo FB §12). Lo que este candado cuida es lo que puede MENTIR:
 * - una cifra que no lleva a sus facturas (CSU.UI.2): cada indicador, cada número de «Además» y cada opción de
 *   «Mostrar» abren una lista del MISMO tamaño;
 * - atribuir una cuenta a una factura cuyo corte se repartió en varias (Kepler liga el depósito al CORTE);
 * - «no llegó» dicho cuando la llegada no se midió;
 * - dos facturas con el mismo folio y distinto tipo confundidas (159 casos medidos en noviembre).
 * Vectores SINTÉTICOS (el repo es público), con la forma de los casos medidos en prod.
 */
const HOY = '2026-11-29';

const lleg = (p: Partial<CobroLlegada>): CobroLlegada => ({
  estado: 'en_banco', cuenta: '1111', renglones: [], caja_general: [], cuenta_bancos: 'CUENTA A', libro_hasta: '2026-11-25', total_deposito: null, ...p,
});
const cobro = (folio: string, monto: number, cuenta: string): CorteCobro => ({
  doc_prefix: 'UA0501', folio, fecha: '2026-11-03', monto, forma_pago: 'deposito', concepto: 'DEPOSITO', medio_cobro: 'banco',
  cuenta_tesoreria: `BANCO ${cuenta}`, llegada: lleg({ cuenta_bancos: cuenta, renglones: [{ cuenta, fecha: '2026-11-03', monto, concepto: 'VENTA', pareo: 'motor-tes', debil: false, ligado_en: null }] }),
});
const llegada = (p: Partial<CorteLlegada>): CorteLlegada => ({
  estado: 'llego', llego: 0, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 0, edad_dias: null, ...p,
});
const corte = (folio: string, p: Partial<FacturaCorte>): FacturaCorte => ({
  clave: `08-UD2301-${folio}`, sucursal: '08', documento: `UD2301-${folio}`, folio, fecha: '2026-11-02', referencia: 'Caja 3-39',
  caja: '3', turno: '39', monto: 1000, cuadre: 'cuadra', diferencia: 0, cobros: [], llegada: null, venta_turno: null, venta_sin_forma_de_pago: null, ...p,
});

// Un corte a UNA cuenta, uno repartido en DOS, uno sin depósito, uno por saber, uno parcial y uno sin conciliar.
const K1 = corte('0000001', { cobros: [cobro('0000101', 1000, 'CUENTA A')], llegada: llegada({ llego: 1000 }) });
const K2 = corte('0000002', { cobros: [cobro('0000102', 600, 'CUENTA A'), cobro('0000103', 400, 'CUENTA BETA')], llegada: llegada({ llego: 1000 }) });
const K3 = corte('0000003', { llegada: llegada({ estado: 'sin_deposito', sin_deposito: 1000, edad_dias: 5 }) });
const K4 = corte('0000004', { cobros: [cobro('0000104', 1000, 'CUENTA C')], llegada: llegada({ estado: 'por_saber', por_saber: 1000 }) });
const K5 = corte('0000005', { cobros: [cobro('0000105', 500, 'CUENTA A')], llegada: llegada({ estado: 'parcial', llego: 500, sin_deposito: 500, edad_dias: 1 }) });
const K6 = corte('0000006', { cobros: [cobro('0000106', 1000, 'CUENTA A')], llegada: llegada({ estado: 'sin_conciliar', sin_conciliar: 1000 }) });
const CORTES: Record<string, FacturaCorte> = Object.fromEntries([K1, K2, K3, K4, K5, K6].map((k) => [k.clave, k]));

const ticket = (caja: string, folio: string, fecha = '2026-11-02') => ({ caja, folio, fecha, turno: '39', total: 100, pago: { pago: 100, cambio: 0 } });
const factura = (tipo: number, folio: string, total: number, corteDe: FacturaCorte | null, p: Partial<FacturaContado> = {}): FacturaContado => {
  const estado: FacturaEstadoCorte = corteDe ? (corteDe.llegada?.estado ?? 'no_medido') : (p.sin_corte ?? 'sin_corte');
  return {
    sucursal: '08', tipo, tipo_nombre: tipo === 12 ? 'Factura Cont No Fiscal' : 'Factura TK Contado', folio, fecha: '2026-11-02',
    cliente: 'CLIENTE UNO', total, notas: [], notas_total: 0, neto: total, ticket: ticket('3', '0005114'),
    corte: corteDe?.clave ?? null, sin_corte: corteDe ? null : (p.sin_corte ?? 'sin_corte'), estado, ...p,
  };
};
const F1 = factura(12, '0000376', 500, K1, { notas: [{ doc_prefix: 'UA2501', folio: '0000017', fecha: '2026-11-02', monto: 100, motivo: 'ERROR DE COBRO' }], notas_total: 100, neto: 400 });
const F2 = factura(5, '0000376', 300, K2, { ticket: ticket('2', '0007000') }); // el MISMO folio, otro tipo
const F3 = factura(12, '0000377', 200, K3);
const F4 = factura(12, '0000378', 150, K4, { fecha: '2026-11-05' }); // facturada otro día que su ticket
const F5 = factura(5, '0000379', 120, K5);
const F6 = factura(12, '0000380', 80, null, { sin_corte: 'otro_periodo', ticket: ticket('3', '0004000', '2026-10-20') });
const F7 = factura(5, '0000381', 60, K6);
const F8 = factura(12, '0000382', 40, null, { sin_corte: 'sin_ticket', ticket: null });
const FACTURAS = [F1, F2, F3, F4, F5, F6, F7, F8];

function tipos(fs: FacturaContado[]): FacturasContadoTipo[] {
  const m = new Map<number, FacturasContadoTipo>();
  for (const f of fs) {
    const t = m.get(f.tipo) ?? { tipo: f.tipo, tipo_nombre: f.tipo_nombre, facturas: 0, monto: 0, notas: 0, notas_monto: 0, neto: 0, por_corte: {} as FacturasContadoTipo['por_corte'] };
    t.facturas++; t.monto += f.total; t.notas += f.notas.length; t.notas_monto += f.notas_total; t.neto += f.neto;
    const e = (t.por_corte[f.estado] ??= { facturas: 0, monto: 0 }); e.facturas++; e.monto += f.total;
    m.set(f.tipo, t);
  }
  return [...m.values()];
}
const RESPUESTA = (p: Partial<FacturasContadoResponse> = {}): FacturasContadoResponse => ({
  periodo: { from: '2026-11-01', to: '2026-11-30' }, alcance: { todas: true, sucursales: [] }, sucursal: null, corte: null,
  tipos: tipos(FACTURAS), facturas: FACTURAS, cortes: CORTES, cortes_desde: '2026-10-31', cortes_hasta: '2026-12-01', llegada_medida: true, plazo_cobro_dias: 3, ...p,
});

describe('[CSU.32] las facturas y sus filtros', () => {
  it('cada filtro cuenta lo que su lista trae (la misma regla para la cifra y para la lista)', () => {
    const r = resumenDeFacturas(FACTURAS);
    for (const k of FILTROS_FACTURAS) expect([k, r[k].facturas]).toEqual([k, FACTURAS.filter((f) => cumpleFiltroFactura(f, k)).length]);
    expect(r.todas).toEqual({ facturas: 8, monto: 1450, notas: 100 });
    expect(r.llego.facturas).toBe(2);
    expect(r.espera.facturas).toBe(2); // sin depósito + parcial
    expect(r.sin_corte.facturas).toBe(2);
    expect(r.con_nota).toEqual({ facturas: 1, monto: 500, notas: 100 });
    expect(r.otro_dia.facturas).toBe(2); // la facturada después y la de ticket de octubre
  });

  it('«A dónde»: la cuenta cuando el corte fue a UNA; «N cuentas» cuando se repartió (nunca se atribuye una)', () => {
    expect(aDondeFactura(K1)).toBe('CUENTA A');
    expect(aDondeFactura(K2)).toBe('2 cuentas');
    expect(aDondeFactura(K3)).toBe('—');
    expect(aDondeFactura(null)).toBe('—');
  });

  it('«¿Llegó?» es la celda del corte (la de Cortes / Sucursales); sin corte dice por qué', () => {
    expect(celdaFactura(F1, K1, HOY, 3)).toEqual(celdaLlegada(K1, HOY, 3));
    expect(celdaFactura(F3, K3, HOY, 3)).toEqual({ label: 'Sin capturar en Kepler · 5 días hábiles', sev: 'warn' });
    expect(celdaFactura(F6, null, HOY, 3).label).toBe('Su corte es de otro periodo');
    expect(celdaFactura(F8, null, HOY, 3).label).toBe('Sin ticket en Kepler');
    expect(celdaFactura(F1, { ...K1, llegada: null }, HOY, 3).label).toBe('Llegada no medida');
  });

  it('el rastro: con UNA cuenta dice que ahí quedó; repartido, dice todas y que no se sabe en cuál', () => {
    expect(respuestaDelRastro(F1, K1)).toContain('llegó a CUENTA A');
    expect(respuestaDelRastro(F1, K1)).toContain('ahí quedó la factura');
    const rep = respuestaDelRastro(F2, K2);
    expect(rep).toContain('repartido en 2 cuentas (CUENTA A, CUENTA BETA)');
    expect(rep).toContain('no dice en cuál de ellas quedó esta');
    expect(rep).not.toContain('ahí quedó');
  });

  it('el rastro sin llegada, sin depósito o sin corte dice lo que pasa (nunca «no llegó»)', () => {
    expect(respuestaDelRastro(F1, { ...K1, llegada: null })).toContain('no se pudo medir');
    expect(respuestaDelRastro(F3, K3)).toContain('Kepler no le ha aplicado ningún depósito');
    expect(respuestaDelRastro(F6, null)).toContain('20/10/26, fuera de este periodo');
    expect(respuestaDelRastro(F8, null)).toContain('Kepler no tiene el ticket');
    expect(respuestaDelRastro({ ...F6, sin_corte: 'antes_del_corte_pos' }, null)).toContain('antes del 1-oct-2026');
    expect(respuestaDelRastro({ ...F6, sin_corte: 'ambiguo' }, null)).toContain('no se elige uno');
  });

  it('el buscador: el folio solo trae los DOS tipos; con su tipo, sólo uno; también por ticket, corte y cuenta', () => {
    const buscar = (q: string) => filtrarPorBusqueda(FACTURAS, consultaDeCortes(q), (f) => camposBuscablesDeFactura(f, f.corte ? CORTES[f.corte] : null))
      .map((f) => `${f.tipo}-${f.folio}`);
    expect(buscar('376')).toEqual(['12-0000376', '5-0000376']);
    expect(buscar('ud121-376')).toEqual(['12-0000376']);
    expect(buscar('UD0501-0000376')).toEqual(['5-0000376']);
    expect(buscar('3-5114').length).toBeGreaterThan(0);
    expect(buscar('2-7000')).toEqual(['5-0000376']);
    expect(buscar('beta')).toEqual(['5-0000376']);
    expect(buscar('ua2501-17')).toEqual(['12-0000376']); // por su nota de crédito
    // ⛔ [negativa] el folio 37 no trae el 376 ni el 377 (el `#` cierra el número).
    expect(buscar('ud1201-37')).toEqual([]);
  });

  it('las ligas de ida y vuelta: corte → rastro en el mes de la factura; rastro → corte en el mes del corte', () => {
    expect(ligaAlRastro({ ...F4, fecha: '2026-12-01' })).toEqual({ month: '2026-12', sucursal: '08', factura: '12-0000378' });
    expect(ligaAlCorte({ ...K1, fecha: '2026-10-31' })).toEqual({ month: '2026-10', sucursal: '08', corte: '08-UD2301-0000001' });
  });

  it('las sucursales del selector: las 8 con caja, sin CEDIS y sin repetir', () => {
    const codigos = SUCURSALES_POS.map((s) => s.codigo);
    expect(codigos).toHaveLength(8);
    expect(new Set(codigos).size).toBe(8);
    expect(codigos).not.toContain('00');
    expect(codigos.every((c) => /^\d{2}$/.test(c))).toBe(true);
  });
});

// ─── La pantalla montada ─────────────────────────────────────────────────────────────────────────────────────
function montar(query: Record<string, string> = {}, resp: FacturasContadoResponse | { status: number } = RESPUESTA()) {
  TestBed.configureTestingModule({
    imports: [FinanzasFacturasContadoComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      { provide: PermissionsService, useValue: { isAdmin: () => true, isSuperadmin: () => false, has: () => true, hasExplicit: () => true, hasAny: () => true } }],
  });
  const fixture = TestBed.createComponent(FinanzasFacturasContadoComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const req = http.expectOne((r) => r.url.includes('/finance/cortes-sucursales/facturas?'));
  const url = req.request.url;
  if ('status' in resp) req.flush('no', { status: resp.status, statusText: 'Error' }); else req.flush(resp);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const c = fixture.componentInstance;
  const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const render = () => fixture.detectChanges();
  return { c, el, http, url, texto, render };
}

describe('[CSU.32] la pantalla', () => {
  it('⭐ cada indicador y cada número de «Además» abre una lista de SU tamaño (CSU.UI.2)', () => {
    const { c, el, render } = montar();
    const kpis = c.kpis().filter((k) => k.drill);
    expect(kpis.map((k) => k.drill)).toEqual(['todas', 'llego', 'espera', 'con_nota']);
    for (const k of kpis) {
      c.q.set('algo que no existe');
      c.ponerFiltro(k.drill as never, true); render();
      expect([k.label, c.visibles().length]).toEqual([k.label, k.value]);
    }
    const botones = [...el.querySelectorAll<HTMLButtonElement>('.fc-resto button')];
    expect(botones.map((b) => b.textContent?.trim())).toEqual(['1 por saber', '1 sin conciliar', '2 sin corte en este periodo', '2 facturadas otro día que su ticket']);
    for (const b of botones) {
      b.click(); render();
      expect([b.textContent?.trim(), c.visibles().length]).toEqual([b.textContent?.trim(), Number(b.textContent?.trim().split(' ')[0])]);
    }
  });

  it('cada opción de «Mostrar» lleva el número de su lista', () => {
    const { c } = montar();
    for (const o of c.opcionesFiltro()) {
      c.ponerFiltro(o.value, true);
      expect(o.label).toContain(`(${c.visibles().length})`);
    }
  });

  it('tocar un tipo deja sólo sus facturas, y las cifras pasan a ser las de ese tipo', () => {
    const { c } = montar();
    c.ponerTipo(5);
    expect(c.visibles().every((r) => r.f.tipo === 5)).toBe(true);
    expect(c.kpis()[0].value).toBe(3);
    c.ponerTipo(5); // otra vez el mismo: todos
    expect(c.kpis()[0].value).toBe(8);
  });

  it('?factura=5-0000376 abre el rastro de la de TIPO 5 (no la 12 del mismo folio), con sus pasos', () => {
    const { c, el } = montar({ factura: '5-0000376' });
    expect(c.sel()?.f.tipo).toBe(5);
    // El panel lateral puede pintarse fuera del componente: se lee el documento.
    expect((el.ownerDocument.body.textContent ?? '').replace(/\s+/g, ' ')).toContain('repartido en 2 cuentas');
    expect([...el.ownerDocument.querySelectorAll('.fc-step h3')].map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim()))
      .toEqual(['1 La factura', '2 El ticket de donde salió', '3 El corte de su turno', '4 Los depósitos del corte y dónde está cada uno']);
  });

  it('[CSU.34] el rastro usa la misma nota que Cortes (CSU.UI.15): el depósito repartido dice a qué corte fue el resto, y cuándo lo ligó Bancos', () => {
    const b = K1.cobros[0];
    const K1R: FacturaCorte = { ...K1, cobros: [{ ...b, llegada: { ...b.llegada!, total_deposito: 1300, renglones: [{ ...b.llegada!.renglones[0], monto: 1300, ligado_en: '2026-11-04T10:05' }] } }] };
    const K7 = corte('0000007', { cobros: [{ ...b, monto: 300 }] });
    const { el } = montar({ factura: '12-0000376' }, RESPUESTA({ cortes: { ...CORTES, [K1R.clave]: K1R, [K7.clave]: K7 } }));
    const notas = [...el.ownerDocument.querySelectorAll('.fc-via-nota')].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(notas).toEqual(['El depósito es de $1,300.00; $300.00 se aplicaron al corte 0000007']);
    expect((el.ownerDocument.body.textContent ?? '').replace(/\s+/g, ' ')).toContain('Bancos lo ligó el 04/11/26 a las 10:05');
    expect((el.ownerDocument.body.textContent ?? '')).not.toContain('cubre este y otros');
    const liga = el.ownerDocument.querySelector<HTMLAnchorElement>('.fc-via-nota a');
    expect(liga?.getAttribute('href')).toContain('corte=08-UD2301-0000007');
  });

  it('⛔ [negativa] una factura que no está en el periodo no abre otra: lo dice', () => {
    const { c, texto } = montar({ factura: '12-0009999' });
    expect(c.sel()).toBeNull();
    expect(texto()).toContain('La factura 0009999 no está entre las facturas de este periodo');
  });

  it('elegir sucursal la pide al servidor; «Todas» la quita', () => {
    const { c, http } = montar();
    c.pickSucursal('08');
    expect(http.expectOne((r) => r.url.includes('/facturas?')).request.url).toContain('sucursal=08');
    c.pickSucursal('todas');
    expect(http.expectOne((r) => r.url.includes('/facturas?')).request.url).not.toContain('sucursal=');
  });

  it('⛔ sin la llegada medida: «No medido», los filtros de llegada apagados y ninguna factura dice «llegó»', () => {
    const sinLlegada = FACTURAS.map((f) => ({ ...f, estado: (f.corte ? 'no_medido' : f.estado) as FacturaEstadoCorte }));
    const cortes = Object.fromEntries(Object.entries(CORTES).map(([k, v]) => [k, { ...v, llegada: null }]));
    const { c } = montar({}, RESPUESTA({ llegada_medida: false, facturas: sinLlegada, cortes, tipos: tipos(sinLlegada) }));
    expect(c.kpis()[1]).toMatchObject({ value: 'No medido', state: 'no_medido' });
    expect(c.opcionesFiltro().find((o) => o.value === 'llego')?.disabled).toBe(true);
    expect(c.filas().some((r) => r.celda.label === 'Llegó')).toBe(false);
  });

  it('una sucursal fuera de alcance (403) lo dice, no pinta una lista vacía', () => {
    const { c, texto } = montar({ sucursal: '05' }, { status: 403 });
    expect(c.err()).toBe('Esa sucursal no está en tu alcance.');
    expect(texto()).toContain('Esa sucursal no está en tu alcance.');
  });
});

// ─── La vuelta: el rastro abre su corte en Cortes / Sucursales ──────────────────────────────────────────────────
describe('[CSU.32] Cortes / Sucursales abre el corte que pide el rastro (?corte=)', () => {
  const fila = (folio: string, fecha: string): CorteRow => ({
    ...corte(folio, { fecha }), sucursal_nombre: 'Sucursal Ocho', cobrado: 1000, saldo: 0, estado_cobro: 'cobrado', cobros_cancelados: [],
    devoluciones: [], devoluciones_total: 0, arqueo: null, sin_cuadrar: false,
  }) as CorteRow;
  const RESP = {
    periodo: { from: '2026-11-01', to: '2026-11-30' }, alcance: { todas: true, sucursales: [] },
    totales: { cortes: 2, vendido: 2000, cobrado: 2000, pendiente: 0, sin_cobro: 0, con_diferencia: 0, sin_arqueo: 2, contado_igual_esperado: 0, con_declaracion_cajero: 0 },
    sucursales: [{ sucursal: '08', sucursal_nombre: 'Sucursal Ocho', cortes: 2, vendido: 2000, cobrado: 2000, pendiente: 0 }],
    cortes: [fila('0000001', '2026-11-02'), fila('0000002', '2026-11-03')], conteos_fuera_de_corte: [], cortes_en_blanco: 0,
    ultimo_corte: '2026-11-03', umbral_descuadre: 50, plazo_cobro_dias: 3,
  } as unknown as CortesSucursalesResponse;
  function montarCortes(query: Record<string, string>) {
    TestBed.configureTestingModule({
      imports: [FinanzasCortesSucursalesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: PermissionsService, useValue: { isAdmin: () => true, isSuperadmin: () => false, has: () => true, hasExplicit: () => true, hasAny: () => true } }],
    });
    const fixture = TestBed.createComponent(FinanzasCortesSucursalesComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne((r) => r.url.includes('/finance/cortes-sucursales?')).flush(RESP);
    http.match(() => true);
    fixture.detectChanges();
    return fixture.componentInstance;
  }
  it('?corte=… → su sucursal elegida, su día abierto y su detalle', () => {
    const c = montarCortes({ month: '2026-11', sucursal: '08', corte: '08-UD2301-0000002' });
    expect(c.selCorte()?.clave).toBe('08-UD2301-0000002');
    expect(c.selSuc()?.sucursal).toBe('08');
    expect(c.diasAbiertos()['2026-11-03|08']).toBe(true);
  });
  it('⛔ [negativa] un corte que no está en el periodo no abre otro', () => {
    const c = montarCortes({ month: '2026-11', corte: '08-UD2301-0009999' });
    expect(c.selCorte()).toBeNull();
  });
});
