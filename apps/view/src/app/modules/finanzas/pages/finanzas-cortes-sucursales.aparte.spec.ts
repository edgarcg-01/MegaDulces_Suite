import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { CobroLlegada, CorteCobro, CorteLlegada, CorteRow, CortesLlegadaAnexo, CortesSucursalesResponse } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasCortesSucursalesComponent, fraseDelPeriodo, type TrozoFrase } from './finanzas-cortes-sucursales.component';
import { aplicarAnexo } from './cortes-sucursales.shared';

/**
 * `[CSU.33]` La lista de cortes no espera a la llegada. Medido en prod el 2026-11-30: la consulta del mes tardaba
 * 1.6–1.9 s y el anexo (llegada al banco + venta del turno) era 0.44–0.52 s de eso. La pantalla pide la lista con
 * `llegada=aparte` y el anexo a `…/llegada`, EN PARALELO; mientras el anexo no llega dice «midiendo», nunca «no se
 * pudo medir» ni un cero. Datos inventados.
 */
const lleg = (p: Partial<CobroLlegada> = {}): CobroLlegada => ({
  estado: 'en_banco', cuenta: '1111', renglones: [{ cuenta: 'CUENTA A', fecha: '2026-11-04', monto: 700, concepto: 'DEPOSITO', pareo: 'motor-tes', debil: false, ligado_en: '2026-11-05T10:00' }],
  caja_general: [], cuenta_bancos: 'CUENTA A', libro_hasta: '2026-11-25', total_deposito: 700, ...p,
});
const cobro = (folio: string, monto: number): CorteCobro => ({
  doc_prefix: 'UA0501', folio, fecha: '2026-11-04', monto, forma_pago: 'otro', concepto: 'VENTAS', medio_cobro: 'banco', cuenta_tesoreria: 'BANCO 1111', llegada: null,
});
const llegaCorte = (p: Partial<CorteLlegada> = {}): CorteLlegada => ({ estado: 'llego', llego: 700, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 0, edad_dias: null, ...p });
function corte(folio: string, p: Partial<CorteRow> = {}): CorteRow {
  return {
    clave: `03-UD2301-${folio}`, sucursal: '03', sucursal_nombre: 'Sucursal Tres', documento: `UD2301-${folio}`, folio, fecha: '2026-11-03', referencia: 'Caja 3-27',
    caja: '3', turno: '27', monto: 700, cobrado: 700, saldo: 0, estado_cobro: 'cobrado', cobros: [cobro('0000501', 700)], cobros_cancelados: [], devoluciones: [],
    devoluciones_total: 0, arqueo: null, cuadre: 'cuadra', diferencia: 0, sin_cuadrar: false, llegada: null, venta_turno: null, venta_sin_forma_de_pago: null, ...p,
  } as CorteRow;
}
const LISTA = (p: Partial<CortesSucursalesResponse> = {}): CortesSucursalesResponse => ({
  periodo: { from: '2026-11-01', to: '2026-11-30' }, alcance: { todas: true, sucursales: [] },
  totales: { cortes: 2, vendido: 1400, cobrado: 1400, pendiente: 0, sin_cobro: 0, con_diferencia: 0, sin_arqueo: 2, contado_igual_esperado: 0, con_declaracion_cajero: 0 },
  sucursales: [{ sucursal: '03', sucursal_nombre: 'Sucursal Tres', cortes: 2, vendido: 1400, cobrado: 1400, pendiente: 0 }],
  cortes: [corte('0000011'), corte('0000012', { cobros: [cobro('0000502', 700)] })],
  conteos_fuera_de_corte: [], cortes_en_blanco: 0, ultimo_corte: '2026-11-03', umbral_descuadre: 50, plazo_cobro_dias: 3,
  llegada: null, venta_sin_forma_de_pago: null, llegada_aparte: true, ...p,
} as CortesSucursalesResponse);
const ANEXO = (): CortesLlegadaAnexo => ({
  periodo: { from: '2026-11-01', to: '2026-11-30' },
  cortes: {
    '03-UD2301-0000011': { llegada: llegaCorte(), venta_turno: null, venta_sin_forma_de_pago: null, cobros: { 'UA0501|0000501': lleg() } },
    '03-UD2301-0000012': { llegada: llegaCorte({ estado: 'por_saber', llego: 0, por_saber: 700 }), venta_turno: null, venta_sin_forma_de_pago: null, cobros: { 'UA0501|0000502': lleg({ estado: 'banco_sin_libro', renglones: [] }) } },
  },
  llegada: { aplicado: 1400, llego: 700, por_saber: 700, sin_conciliar: 0, puente: 0, sin_deposito: 0, cortes: { llego: 1, por_saber: 1, sin_conciliar: 0, parcial: 0, sin_deposito: 0 } },
  venta_sin_forma_de_pago: { cortes: 0, monto: 0 },
});

describe('[CSU.33] aplicarAnexo: la lista + su anexo = la lista de siempre', () => {
  it('cuelga la llegada y la venta del turno de cada corte y de cada depósito, y los resúmenes; quita la bandera', () => {
    const d = aplicarAnexo(LISTA(), ANEXO());
    expect(d.llegada_aparte).toBeUndefined();
    expect(d.llegada?.llego).toBe(700);
    expect(d.venta_sin_forma_de_pago).toEqual({ cortes: 0, monto: 0 });
    expect(d.cortes[0].llegada?.estado).toBe('llego');
    expect(d.cortes[0].cobros[0].llegada?.total_deposito).toBe(700);
    expect(d.cortes[1].cobros[0].llegada?.estado).toBe('banco_sin_libro');
  });
  it('⛔ un corte o un depósito que el anexo no trae queda en null (no medido), nunca «no llegó»', () => {
    const a = ANEXO();
    delete a.cortes['03-UD2301-0000012'];
    a.cortes['03-UD2301-0000011'].cobros = {};
    const d = aplicarAnexo(LISTA(), a);
    expect(d.cortes[1].llegada).toBeNull();
    expect(d.cortes[0].cobros[0].llegada).toBeNull();
  });
  it('no toca la lista que recibió (la pantalla vuelve a calcular con una respuesta nueva)', () => {
    const l = LISTA();
    const d = aplicarAnexo(l, ANEXO());
    expect(l.llegada_aparte).toBe(true);
    expect(l.cortes[0].llegada).toBeNull();
    expect(d.cortes[0]).not.toBe(l.cortes[0]);
  });
});

function montar() {
  TestBed.configureTestingModule({
    imports: [FinanzasCortesSucursalesComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: { isAdmin: () => true, isSuperadmin: () => false, has: () => true, hasExplicit: () => true, hasAny: () => true } }],
  });
  const fixture = TestBed.createComponent(FinanzasCortesSucursalesComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const lista = (): TestRequest => http.expectOne((r) => r.url.includes('/finance/cortes-sucursales?'));
  const anexo = (): TestRequest => http.expectOne((r) => r.url.includes('/finance/cortes-sucursales/llegada?'));
  const el = fixture.nativeElement as HTMLElement;
  const c = fixture.componentInstance;
  const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const render = () => fixture.detectChanges();
  const kpi = (l: string) => [...el.querySelectorAll('.ms-item')].find((x) => (x.textContent ?? '').includes(l))?.textContent?.replace(/\s+/g, ' ') ?? '';
  return { c, el, http, lista, anexo, texto, render, kpi };
}

describe('[CSU.33] la pantalla pide la lista y su anexo en paralelo', () => {
  it('⭐ dos pedidos a la vez, con el mismo periodo: la lista con llegada=aparte y el anexo', () => {
    const { lista, anexo, c } = montar();
    const l = lista(), a = anexo();
    expect(l.request.url).toContain('llegada=aparte');
    const mes = c.mes();
    expect(l.request.url).toContain(`month=${mes}`);
    expect(a.request.url).toContain(`month=${mes}`);
    expect(a.request.url).not.toContain('llegada=aparte');
  });

  it('⭐ la lista se pinta sin esperar: «midiendo» donde va la llegada, nunca «no se pudo medir» ni un cero', () => {
    const { lista, c, texto, render, kpi } = montar();
    lista().flush(LISTA()); render();
    expect(c.anexo()).toBe('midiendo');
    expect(c.cortes()).toHaveLength(2);
    expect(kpi('Llegó a la empresa')).toContain('Midiendo…');
    expect(kpi('Llegó a la empresa')).toContain('midiendo cuánto llegó y cuánto queda por saber');
    expect(kpi('Sin cuadrar')).toContain('midiendo la venta sin forma de pago');
    expect(kpi('Sin cuadrar')).not.toContain('corte, cajero o desglose');
    expect(texto()).toContain('Midiendo si ese dinero ya llegó al banco o a Caja General');
    expect(texto()).not.toContain('No se pudo medir');
    expect(texto()).not.toContain('no se pudo medir');
    expect(texto()).toContain('midiendo…');
    const op = c.opcionesFiltro().find((o) => o.value === 'con_llegada')!;
    expect(op.disabled).toBe(true);
    expect(op.label).toContain('midiendo…');
  });

  it('⭐ CLS 0: mientras se mide, la frase guarda el lugar de lo que va a decir (esqueleto oculto a los lectores); al llegar, se va', () => {
    const { lista, anexo, el, render } = montar();
    lista().flush(LISTA()); render();
    const reservas = [...el.querySelectorAll('.cs-respuesta .cs-reserva')];
    expect(reservas.length).toBeGreaterThanOrEqual(2); // la llegada (por saber y sin conciliar) y la venta sin forma de pago
    for (const r of reservas) expect(r.getAttribute('aria-hidden')).toBe('true');
    // [CSU.33b] cada número que la frase medida vuelve enlace se reserva con la caja del enlace (44 px al dedo)
    expect(el.querySelectorAll('.cs-respuesta .cs-reserva.cs-reserva-cifra')).toHaveLength(3);
    anexo().flush(ANEXO()); render();
    expect(el.querySelectorAll('.cs-reserva')).toHaveLength(0);
  });

  it('⛔ si el anexo falla, la reserva también se va: no queda un hueco que parezca un dato', () => {
    const { lista, anexo, el, render } = montar();
    lista().flush(LISTA()); render();
    anexo().flush('falló', { status: 500, statusText: 'Error' }); render();
    expect(el.querySelectorAll('.cs-reserva')).toHaveLength(0);
  });

  it('y cuando llega el anexo, se cuelga: la cifra, las celdas y los filtros de llegada', () => {
    const { lista, anexo, c, texto, render, kpi } = montar();
    lista().flush(LISTA()); render();
    anexo().flush(ANEXO()); render();
    expect(c.anexo()).toBe('medido');
    expect(kpi('Llegó a la empresa')).toContain('$700.00');
    expect(texto()).toContain('ya están en el banco o en Caja General');
    expect(texto()).not.toContain('midiendo…');
    expect(c.opcionesFiltro().find((o) => o.value === 'con_llegada')!.disabled).toBe(false);
  });

  it('el anexo que llega ANTES que la lista se cuelga en cuanto llega la lista', () => {
    const { lista, anexo, c, kpi, render } = montar();
    const l = lista();
    anexo().flush(ANEXO());
    l.flush(LISTA()); render();
    expect(c.anexo()).toBe('medido');
    expect(kpi('Llegó a la empresa')).toContain('$700.00');
  });

  it('⛔ si el anexo falla se DECLARA «no medido» (la lista sigue) y un filtro de llegada puesto se quita', () => {
    const { lista, anexo, c, render, kpi, texto } = montar();
    lista().flush(LISTA()); render();
    c.ponerFiltro('con_llegada', false); render();
    anexo().flush('falló', { status: 500, statusText: 'Error' }); render();
    expect(c.anexo()).toBe('no_medido');
    expect(kpi('Llegó a la empresa')).toContain('No medido');
    expect(texto()).toContain('No se pudo medir si ese dinero llegó');
    expect(c.filtro()).toBe('todos');
    expect(c.cortes()).toHaveLength(2);
  });

  it('una API que no conoce llegada=aparte manda la lista completa: se usa tal cual y el anexo se cancela', () => {
    const { lista, http, c, kpi, render } = montar();
    const a = http.expectOne((r) => r.url.includes('/finance/cortes-sucursales/llegada?'));
    const completa = aplicarAnexo(LISTA(), ANEXO());
    lista().flush(completa); render();
    expect(c.anexo()).toBe('completa');
    expect(a.cancelled).toBe(true);
    expect(kpi('Llegó a la empresa')).toContain('$700.00');
  });

  it('⛔ el anexo de una carga anterior no se cuelga de la nueva (cambiar de mes lo cancela)', () => {
    const { lista, anexo, http, c, render } = montar();
    const a1 = anexo();
    lista().flush(LISTA()); render();
    c.pickMes('2026-10'); render();
    expect(a1.cancelled).toBe(true);
    const l2 = http.expectOne((r) => r.url.includes('/finance/cortes-sucursales?') && r.url.includes('2026-10'));
    l2.flush(LISTA({ periodo: { from: '2026-10-01', to: '2026-10-31' } })); render();
    expect(c.anexo()).toBe('midiendo');
  });

  it('con un filtro de llegada puesto mientras se mide, la lista no dice «ningún corte»: dice que se está midiendo', () => {
    const { lista, c, texto, render } = montar();
    c.ponerFiltro('con_llegada', false);
    lista().flush(LISTA()); render();
    expect(c.filtro()).toBe('con_llegada'); // no se quita: el anexo viene en camino
    expect(texto()).toContain('Midiendo «Con dinero que ya llegó»…');
    expect(texto()).toContain('aparece en cuanto termine');
    expect(texto()).not.toContain('Ningún corte en «Con dinero que ya llegó»');
  });

  it('el corte abierto mientras se mide dice «midiendo», y con el anexo se vuelve a tomar: dice dónde llegó', () => {
    const { lista, anexo, c, texto, render, http } = montar();
    lista().flush(LISTA()); render();
    c.selCorte.set(c.data()!.cortes[0]); render();
    http.match((r) => r.url.includes('/facturas?'));
    expect(texto()).toContain('Midiendo si el dinero del corte llegó…');
    expect(texto()).toContain('Midiendo si llegó…');
    anexo().flush(ANEXO()); render();
    expect(c.selCorte()?.llegada?.estado).toBe('llego');
    expect(texto()).toContain('En el banco');
    expect(texto()).not.toContain('Midiendo si llegó…');
  });
});

/**
 * `[CSU.33b]` Medido en prod el 2026-12-04 (noviembre, toda la red): la reserva fija de CSU.33 se quedaba corta por
 * 92 caracteres. Faltaban la cifra que llegó con su %, las devoluciones, una segunda cuenta por saber y cifras más
 * anchas, y la tabla bajaba 21 px (CLS 0.275). La reserva tiene que cubrir la frase MÁS larga que puede salir; si la
 * final resulta más corta, la pantalla no la deja encogerse sola. Lo que se compara son caracteres, no píxeles: el ancho
 * de cada letra lo mide la prueba visual.
 */
describe('[CSU.33b] la reserva de la frase cubre lo más que la frase medida puede decir', () => {
  const ctx = (midiendo: boolean, donde: string | null) => ({
    hoy: '2026-12-04', plazo: 3, llegadaMedida: !midiendo, ventaMedida: !midiendo, donde, diasConFuera: new Set<string>(), midiendo,
  });
  const texto = (t: TrozoFrase[]) => t.map((x) => x.texto).join('');
  /** Cortes con TODO lo que alarga la frase: por saber en varias cuentas, sin conciliar, devoluciones, saldo y venta sin forma de pago. */
  const red = (cuentas: string[]): CorteRow[] =>
    Array.from({ length: 12 }, (_, i) => corte(String(1000 + i).padStart(7, '0'), {
      monto: 3_150_000.55, cobrado: 3_100_000.25, saldo: 50_000.3,
      cobros: [{ ...cobro(String(500 + i).padStart(7, '0'), 3_100_000.25), llegada: lleg({ estado: 'banco_sin_libro', renglones: [], cuenta_bancos: cuentas[i % cuentas.length], libro_hasta: '2026-11-10' }) }],
      llegada: llegaCorte({ estado: 'por_saber', llego: 2_000_000.11, por_saber: 900_000.12, sin_conciliar: 150_000.01, puente: 50_000.01 }),
      venta_sin_forma_de_pago: 49_999.99,
    }));
  /** Lo que llega con la lista aparte: sin nada del anexo. */
  const sinAnexo = (cs: CorteRow[]): CorteRow[] => cs.map((c) => ({ ...c, llegada: null, venta_sin_forma_de_pago: null, cobros: c.cobros.map((b) => ({ ...b, llegada: null })) }));

  const CASOS: [string, string[], string | null][] = [
    ['dos cuentas por saber, toda la red (lo que vio prod)', ['STDR 1604', 'BBVA 2182'], null],
    ['tres cuentas («y otras»)', ['STDR 1604', 'BBVA 2182', 'BTE 7133'], null],
    ['una sucursal elegida', ['STDR 1604', 'BBVA 2182'], 'Morelia Abastos'],
  ];
  for (const [nombre, cuentas, donde] of CASOS) {
    it(`⭐ ${nombre}: «midiendo» + su reserva ocupa al menos lo que la frase medida`, () => {
      const cs = red(cuentas);
      const final = texto(fraseDelPeriodo(cs, ctx(false, donde)));
      const midiendo = fraseDelPeriodo(sinAnexo(cs), ctx(true, donde));
      expect(midiendo.filter((t) => t.reserva).length).toBeGreaterThanOrEqual(2);
      // tantas cifras reservadas como enlaces agrega la frase medida (por saber, sin conciliar, venta sin forma de pago)
      const enlaces = (x: TrozoFrase[]) => x.filter((t) => t.filtro).length;
      expect(midiendo.filter((t) => t.cifra).length).toBeGreaterThanOrEqual(enlaces(fraseDelPeriodo(cs, ctx(false, donde))) - enlaces(midiendo));
      expect(texto(midiendo).length).toBeGreaterThanOrEqual(final.length);
    });
  }

  it('los casos sí tocan lo que alarga la frase (si no, la comparación de arriba no probaría nada)', () => {
    const final = texto(fraseDelPeriodo(red(['STDR 1604', 'BBVA 2182', 'BTE 7133']), ctx(false, null)));
    expect(final).toContain('son devoluciones o ajustes');
    expect(final).toContain('; y otras)');
    expect(final).toContain('sin conciliar');
    expect(final).toContain('venta sin forma de pago');
  });

  it('CONTROL: con la reserva fija de CSU.33, el caso de prod queda corto (la comparación ve el defecto)', () => {
    const RESERVA_FIJA = ' $0,000,000.00 no se pueden saber todavía: Bancos no tiene el estado de cuenta de esa fecha (XXXX 0000 llega al 00/00/00), en 00 cortes. 00 cortes tienen $000,000.00 sin conciliar: sin renglón del banco ni entrada de Caja General que los respalde.';
    const VENTA_FIJA = ' 00 cortes tienen venta sin forma de pago por $000,000.00.';
    const cs = red(['STDR 1604', 'BBVA 2182']);
    const final = texto(fraseDelPeriodo(cs, ctx(false, null)));
    const antes = texto(fraseDelPeriodo(sinAnexo(cs), ctx(true, null)).filter((t) => !t.reserva)) + RESERVA_FIJA + VENTA_FIJA;
    expect(antes.length).toBeLessThan(final.length);
  });
});

describe('[CSU.33b] al colgar el anexo, la frase y las cifras no encogen la pantalla solas', () => {
  /** jsdom no mide: el alto de la frase y las cifras se finge como lo daría el navegador. */
  const fingirAlto = (el: HTMLElement, h: number) => {
    const p = el.querySelector('.cs-respuesta-y-cifras') as HTMLElement;
    p.getBoundingClientRect = () => ({ height: h, width: 800, top: 0, left: 0, right: 800, bottom: h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    return p;
  };

  it('⭐ conserva el alto que tenía midiendo; el siguiente clic lo suelta', () => {
    const { lista, anexo, el, render, c } = montar();
    lista().flush(LISTA()); render();
    const p = fingirAlto(el, 84.5);
    expect(p.style.minHeight).toBe('');
    anexo().flush(ANEXO()); render();
    expect(c.anexo()).toBe('medido');
    expect(el.querySelector('.cs-respuesta-y-cifras')).toBe(p); // el mismo contenedor: no se vuelve a crear
    expect(p.style.minHeight).toBe('84.5px');
    document.dispatchEvent(new Event('pointerdown')); render();
    expect(p.style.minHeight).toBe('');
  });

  it('una tecla también lo suelta', () => {
    const { lista, anexo, el, render } = montar();
    lista().flush(LISTA()); render();
    const p = fingirAlto(el, 63);
    anexo().flush(ANEXO()); render();
    expect(p.style.minHeight).toBe('63px');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })); render();
    expect(p.style.minHeight).toBe('');
  });

  it('si el anexo falla, «no se pudo medir» tampoco encoge la pantalla sola', () => {
    const { lista, anexo, el, render } = montar();
    lista().flush(LISTA()); render();
    const p = fingirAlto(el, 63);
    anexo().flush('falló', { status: 500, statusText: 'Error' }); render();
    expect(el.textContent).toContain('No se pudo medir');
    expect(p.style.minHeight).toBe('63px');
  });

  it('una carga nueva suelta el alto de la anterior', () => {
    const { lista, anexo, el, render, c } = montar();
    lista().flush(LISTA()); render();
    fingirAlto(el, 63);
    anexo().flush(ANEXO()); render();
    expect(c.altoDeLaRespuesta()).toBe(63);
    c.reload();
    expect(c.altoDeLaRespuesta()).toBeNull();
  });
});
