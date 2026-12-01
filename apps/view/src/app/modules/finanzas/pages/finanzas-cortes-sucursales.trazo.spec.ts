import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { CobroLlegada, CobroRenglonBanco, CorteArqueo, CorteCobro, CorteConteoCajero, CorteDeclaracionCajero, CorteLlegada, CorteRow, CortesSucursalesResponse } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasCortesSucursalesComponent, celdaDelCajero, conteoDelTrazo } from './finanzas-cortes-sucursales.component';
import { CENTAVOS_DE_DIFERENCIA, ligadoPorBancos, notasDelDeposito, otrosCortesDelDeposito } from './cortes-sucursales.shared';

/**
 * `[CSU.34]` El detalle del corte en un trazo: corte → conteo → depósito → dónde llegó. Pedido de Francisco al
 * revisar en prod (2026-11-30). Y CSU.UI.15: la nota «un abono que cubre este y otros depósitos» comparaba el banco
 * contra lo APLICADO a este corte; en noviembre salía 588 veces y era cierta en 14 (476 eran un depósito repartido
 * entre cortes; 98, centavos). Datos inventados: el repo es público.
 */

const renglon = (p: Partial<CobroRenglonBanco>): CobroRenglonBanco => ({
  cuenta: 'CUENTA A', fecha: '2026-11-23', monto: 1000, concepto: 'DEPOSITO EN EFECTIVO', pareo: 'motor-tes', debil: false, ligado_en: '2026-11-25T15:37', ...p,
});
const lleg = (p: Partial<CobroLlegada>): CobroLlegada => ({
  estado: 'en_banco', cuenta: '1111', renglones: [renglon({})], caja_general: [], cuenta_bancos: 'CUENTA A', libro_hasta: '2026-11-27', total_deposito: 1000, ...p,
});
const cobro = (folio: string, monto: number, llegada: CobroLlegada | null): CorteCobro => ({
  doc_prefix: 'UA0501', folio, fecha: '2026-11-23', monto, forma_pago: 'otro', concepto: 'VENTAS 22/11', medio_cobro: 'banco', cuenta_tesoreria: 'BANCO 1111', llegada,
});
const llegadaCorte = (p: Partial<CorteLlegada>): CorteLlegada => ({
  estado: 'llego', llego: 0, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 0, edad_dias: null, ...p,
});
function corte(p: Partial<CorteRow>): CorteRow {
  const folio = p.folio ?? '0000011';
  return {
    clave: `${p.sucursal ?? '03'}-UD2301-${folio}`, sucursal: '03', sucursal_nombre: 'Sucursal Tres', documento: `UD2301-${folio}`, folio,
    fecha: '2026-11-22', referencia: 'Caja 3-27', caja: '3', turno: '27', monto: 700, cobrado: 700, saldo: 0, estado_cobro: 'cobrado',
    cobros: [], cobros_cancelados: [], devoluciones: [], devoluciones_total: 0, arqueo: null, cuadre: 'cuadra', diferencia: 0,
    sin_cuadrar: false, llegada: null, venta_turno: null, venta_sin_forma_de_pago: null, ...p,
  } as CorteRow;
}

// El depósito 0000501 de $1,000.00: $700.00 al corte 0000011 y $300.00 al 0000012 (mismo caso que el de prod, en chico).
const D501 = (monto: number) => cobro('0000501', monto, lleg({}));
const C11 = corte({ folio: '0000011', monto: 700, cobros: [D501(700)], llegada: llegadaCorte({ llego: 700 }) });
const C12 = corte({ folio: '0000012', referencia: 'Caja 2-14', monto: 500, cobros: [D501(300), cobro('0000502', 200, lleg({ total_deposito: 200, renglones: [renglon({ monto: 200, ligado_en: null })] }))], llegada: llegadaCorte({ llego: 500 }) });

describe('[CSU.34] CSU.UI.15 — la nota de un depósito se compara contra su TOTAL, no contra lo aplicado al corte', () => {
  const otros = otrosCortesDelDeposito([C11, C12], C11, C11.cobros[0]);

  it('⭐ un depósito repartido entre cortes dice a cuál fue el resto, y NO que el abono cubre otros depósitos', () => {
    const n = notasDelDeposito(C11.cobros[0], otros);
    expect(n).toEqual([{ tipo: 'repartido', texto: 'El depósito es de $1,000.00; $300.00 se aplicaron al corte', cortes: [{ clave: '03-UD2301-0000012', folio: '0000012', fecha: '2026-11-22', aplicado: 300 }] }]);
    expect(n.map((x) => x.texto).join(' ')).not.toContain('cubre este y otros');
  });
  it('sin el otro corte a la vista no afirma que fue a un corte: Kepler lo aplicó fuera de éste', () => {
    expect(notasDelDeposito(C11.cobros[0], [])).toEqual([{ tipo: 'repartido', texto: 'El depósito es de $1,000.00; Kepler aplicó $300.00 fuera de este corte', cortes: [] }]);
  });
  it('lo que del resto no está en los cortes cargados se dice aparte', () => {
    const n = notasDelDeposito(C11.cobros[0], [{ clave: 'x', folio: '0000012', fecha: '2026-11-22', aplicado: 200 }]);
    expect(n[0].fuera).toBe(100);
  });
  it('la frase «cubre este y otros depósitos» queda sólo donde es cierta: la conciliación casó el abono por lote o grupo', () => {
    for (const pareo of ['motor-tes-lote', 'motor-tes-group', 'motor-tes-group-acreedor']) {
      const b = cobro('0000601', 1000, lleg({ renglones: [renglon({ monto: 5000, pareo })] }));
      expect(notasDelDeposito(b)).toEqual([{ tipo: 'varios', texto: 'Un abono del banco que cubre este y otros depósitos' }]);
    }
  });
  it('centavos de diferencia (redondeo o comisión) se dicen como centavos, de más o de menos', () => {
    expect(notasDelDeposito(cobro('1', 1000, lleg({ renglones: [renglon({ monto: 999.9, pareo: 'motor-tes-tol' })] }))))
      .toEqual([{ tipo: 'centavos', texto: 'El banco registró $999.90: $0.10 menos que el depósito' }]);
    expect(notasDelDeposito(cobro('1', 1000, lleg({ renglones: [renglon({ monto: 1000.06, pareo: 'motor-tes-tol' })] }))))
      .toEqual([{ tipo: 'centavos', texto: 'El banco registró $1,000.06: $0.06 más que el depósito' }]);
  });
  it('el tope de los centavos es el medido ($1.00): un centavo más ya es «distinto» y se dicen los dos montos, sin explicar', () => {
    expect(CENTAVOS_DE_DIFERENCIA).toBe(1);
    expect(notasDelDeposito(cobro('1', 1000, lleg({ renglones: [renglon({ monto: 1001 })] })))[0].tipo).toBe('centavos');
    expect(notasDelDeposito(cobro('1', 1000, lleg({ renglones: [renglon({ monto: 1001.01 })] }))))
      .toEqual([{ tipo: 'distinto', texto: 'El banco registró $1,001.01 y el depósito es de $1,000.00' }]);
  });
  it('dos renglones del banco para un depósito se suman antes de comparar (los dos dan el depósito: sin nota)', () => {
    expect(notasDelDeposito(cobro('1', 1000, lleg({ renglones: [renglon({ monto: 600 }), renglon({ monto: 400 })] })))).toEqual([]);
  });
  it('repartido y casado por grupo a la vez: las dos notas', () => {
    const b = cobro('0000501', 700, lleg({ renglones: [renglon({ monto: 4000, pareo: 'motor-tes-lote' })] }));
    expect(notasDelDeposito(b, otros).map((x) => x.tipo)).toEqual(['repartido', 'varios']);
  });
  it('⛔ sin el total del depósito (no se midió) no se afirma nada del banco — antes decía «cubre otros depósitos» sin saberlo', () => {
    expect(notasDelDeposito(cobro('1', 700, lleg({ total_deposito: null, renglones: [renglon({ monto: 5000 })] })))).toEqual([]);
  });
  it('⛔ sin llegada medida, sin notas; y banco = depósito = lo aplicado, sin notas', () => {
    expect(notasDelDeposito(cobro('1', 700, null))).toEqual([]);
    expect(notasDelDeposito(cobro('1', 1000, lleg({})))).toEqual([]);
  });
});

describe('[CSU.34] los otros cortes de un depósito y cuándo lo ligó Bancos', () => {
  it('encuentra el otro corte de la misma sucursal con el mismo depósito, sin contarse a sí mismo', () => {
    expect(otrosCortesDelDeposito([C11, C12], C11, C11.cobros[0]).map((o) => [o.folio, o.aplicado])).toEqual([['0000012', 300]]);
  });
  it('⛔ el mismo folio en OTRA sucursal es otro depósito; otro documento con el mismo folio, también', () => {
    const otraSuc = corte({ sucursal: '05', folio: '0000099', cobros: [D501(300)] });
    const otroDoc = corte({ folio: '0000098', cobros: [{ ...D501(300), doc_prefix: 'UA0701' }] });
    expect(otrosCortesDelDeposito([C11, otraSuc, otroDoc], C11, C11.cobros[0])).toEqual([]);
  });
  it('dos aplicaciones del mismo depósito a un corte se suman; los cortes salen por fecha', () => {
    const dos = corte({ folio: '0000013', fecha: '2026-11-21', cobros: [D501(100), D501(50)] });
    expect(otrosCortesDelDeposito([C12, dos, C11], C11, C11.cobros[0]).map((o) => [o.folio, o.aplicado])).toEqual([['0000013', 150], ['0000012', 300]]);
  });
  it('la fecha de la liga en palabras, con su hora; sin fecha (o mal formada), nada', () => {
    expect(ligadoPorBancos({ ligado_en: '2026-11-25T15:37' })).toBe('Bancos lo ligó el 25/11/26 a las 15:37');
    expect(ligadoPorBancos({ ligado_en: null })).toBeNull();
    expect(ligadoPorBancos({ ligado_en: '25/11/2026' })).toBeNull();
  });
});

// ─── El conteo del trazo ────────────────────────────────────────────────────────────────────────────────────
const conteo = (tipo: 'retiro' | 'cierre', usuario: string | null): CorteConteoCajero =>
  ({ id: `${tipo}-${Math.random()}`, tipo, fecha: '2026-11-22', hora: '15:00', total: 100, usuario, nota: null, piezas: [], piezas_diferencia: null, medios: [], ligado: 'folio' }) as CorteConteoCajero;
const decl = (p: Partial<CorteDeclaracionCajero>): CorteDeclaracionCajero =>
  ({ cajon: 100, cajon_billetes: null, cajon_monedas: null, retiros: 900, retiros_n: 4, retiros_kepler: 900, retiros_sin_verificar: 0, documentos: 0, efectivo: 1000, tarjeta: null, transferencia: null, electronico: null, total: 1000, diferencia: 0, ...p }) as CorteDeclaracionCajero;
const arqueo = (p: Partial<CorteArqueo>): CorteArqueo =>
  ({ cajero: '40X', cajero_nombre: 'NOMBRE EN KEPLER', declaracion_cajero: null, conteos_cajero: [], conteos_cajero_sin_ligar: 0, ...p }) as unknown as CorteArqueo;

describe('[CSU.34] el conteo del trazo usa el MISMO veredicto que la columna «Cajero»', () => {
  it('quién contó, cuántos retiros y el cierre, el efectivo declarado y su veredicto', () => {
    const a = arqueo({ declaracion_cajero: decl({}), conteos_cajero: [conteo('retiro', 'Cajera Uno'), conteo('cierre', 'Cajera Uno')] });
    expect(conteoDelTrazo({ arqueo: a }, 50)).toEqual({ texto: 'Cajera Uno · 4 retiros y el cierre · efectivo $1,000.00', veredicto: { label: 'Cuadra', sev: 'success' } });
  });
  it('⭐ el veredicto es el de la lista en cada caso (no hay una segunda regla)', () => {
    const casos = [
      arqueo({ declaracion_cajero: decl({ diferencia: -120 }) }), arqueo({ declaracion_cajero: decl({ diferencia: 30 }) }),
      arqueo({ declaracion_cajero: decl({ cajon: null, efectivo: null, diferencia: null }) }), arqueo({}), arqueo({ conteos_cajero_sin_ligar: 2 }),
    ];
    for (const a of casos) expect(conteoDelTrazo({ arqueo: a }, 50).veredicto).toEqual(celdaDelCajero(a, 50));
  });
  it('sólo el cierre, o retiros sin cierre, se dicen así', () => {
    expect(conteoDelTrazo({ arqueo: arqueo({ declaracion_cajero: decl({ retiros_n: 0 }) }) }, 50).texto).toBe('NOMBRE EN KEPLER · sólo el cierre · efectivo $1,000.00');
    const sinCierre = conteoDelTrazo({ arqueo: arqueo({ declaracion_cajero: decl({ retiros_n: 2, cajon: null, efectivo: null, diferencia: null }) }) }, 50);
    expect(sinCierre).toEqual({ texto: 'NOMBRE EN KEPLER · 2 retiros, sin cierre', veredicto: { label: 'Sin cierre', sev: 'secondary' } });
  });
  it('sin declaración del cajero se dice por qué, con el veredicto de la lista', () => {
    expect(conteoDelTrazo({ arqueo: arqueo({}) }, 50)).toEqual({ texto: 'El cajero no hizo arqueo ciego de este turno', veredicto: { label: 'No contó', sev: 'secondary' } });
    expect(conteoDelTrazo({ arqueo: arqueo({ conteos_cajero_sin_ligar: 2 }) }, 50).texto).toBe('Sin declaración del cajero para este turno');
  });
  it('⛔ sin arqueo del turno: «sin medir», nunca un veredicto', () => {
    expect(conteoDelTrazo({ arqueo: null }, 50)).toEqual({ texto: 'No se encontró el arqueo del turno: sin medir', veredicto: null });
  });
});

// ─── La pantalla montada ─────────────────────────────────────────────────────────────────────────────────────
const SIN_CAJERO = { esperado_neto: 700, esperado_total: 700, efectivo_esperado: 700, tarjeta_esperado: 0, transfer_esperado: 0, conteo_fisico: null, electronico_kepler: null,
  fisico_diferencia: null, arqueo_declarado: false, declaracion_cajero: null, desglose_kepler: null, conteos_cajero: [], conteos_cajero_sin_ligar: 0 } as unknown as CorteArqueo;
const CORTES = [{ ...C11, arqueo: SIN_CAJERO }, C12, corte({ folio: '0000014', monto: 300, cobrado: 0, saldo: 300, estado_cobro: 'sin_cobro', llegada: llegadaCorte({ estado: 'sin_deposito', sin_deposito: 300, edad_dias: 8 }) })];
const RESPUESTA = {
  periodo: { from: '2026-11-01', to: '2026-11-30' }, alcance: { todas: true, sucursales: [] },
  totales: { cortes: 3, vendido: 1500, cobrado: 1200, pendiente: 300, sin_cobro: 1, con_diferencia: 0, sin_arqueo: 2, contado_igual_esperado: 0, con_declaracion_cajero: 0 },
  sucursales: [{ sucursal: '03', sucursal_nombre: 'Sucursal Tres', cortes: 3, vendido: 1500, cobrado: 1200, pendiente: 300 }],
  cortes: CORTES, conteos_fuera_de_corte: [], cortes_en_blanco: 0, ultimo_corte: '2026-11-22', umbral_descuadre: 50, plazo_cobro_dias: 3,
  llegada: { aplicado: 1200, llego: 1200, por_saber: 0, sin_conciliar: 0, puente: 0, sin_deposito: 300, cortes: { llego: 2, por_saber: 0, sin_conciliar: 0, parcial: 0, sin_deposito: 1 } },
  venta_sin_forma_de_pago: { cortes: 0, monto: 0 },
} as unknown as CortesSucursalesResponse;

function montar() {
  TestBed.configureTestingModule({
    imports: [FinanzasCortesSucursalesComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: { isAdmin: () => true, isSuperadmin: () => false, has: () => true, hasExplicit: () => true, hasAny: () => true } }],
  });
  const fixture = TestBed.createComponent(FinanzasCortesSucursalesComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne((r) => r.url.includes('/finance/cortes-sucursales?')).flush(RESPUESTA);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const c = fixture.componentInstance;
  const render = () => { fixture.detectChanges(); http.match(() => true); };
  // Los nodos de texto del trazo, separados: las piezas de una fila van en flex y la pantalla las separa con aire.
  const trazo = () => {
    const r = el.querySelector('.cs-trazo');
    if (!r) return '';
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    const xs: string[] = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) xs.push(n.textContent ?? '');
    return xs.join(' ').replace(/\s+/g, ' ');
  };
  // La nota es texto corrido: su textContent es lo que se lee (aquí sí importa cada espacio).
  const notas = () => [...el.querySelectorAll('.cs-trazo .cs-via-nota')].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
  const paradas = () => [...el.querySelectorAll('.cs-trazo .cs-via-q')].map((x) => (x.textContent ?? '').trim());
  return { c, el, render, trazo, paradas, notas };
}

describe('[CSU.34] la pantalla: «Del corte al banco»', () => {
  it('⭐ el trazo va antes del desglose, en el orden del dinero, y reemplaza al paso 3', () => {
    const { c, el, render, paradas } = montar();
    c.selCorte.set(c.data()!.cortes[0]); render();
    expect([...el.querySelectorAll('.cs-step h3')].map((h) => (h.textContent ?? '').replace(/\s+/g, ' ').trim()))
      .toEqual(['Del corte al banco', '1 La venta del turno', '2 Corte contra el arqueo del turno']);
    expect(paradas()).toEqual(['Corte', 'Conteo', 'Depósito']);
  });
  it('cada parada dice lo suyo: el corte, el conteo con el veredicto de la lista, el depósito y dónde llegó con la hora de la liga', () => {
    const { c, render, trazo } = montar();
    c.selCorte.set(c.data()!.cortes[0]); render();
    expect(trazo()).toContain('22/11/26 · Caja 3-27 $700.00');
    expect(trazo()).toContain('El cajero no hizo arqueo ciego de este turno No contó');
    expect(trazo()).toContain('UA0501-0000501 · otro · 23/11/26');
    expect(trazo()).toContain('En el banco');
    expect(trazo()).toContain('CUENTA A · 23/11/26 · $1,000.00 · «DEPOSITO EN EFECTIVO»');
    expect(trazo()).toContain('Bancos lo ligó el 25/11/26 a las 15:37');
    expect(trazo()).toContain('Llegó, de lo aplicado al corte $700.00 de $700.00');
  });
  it('⛔ CSU.UI.15: el depósito repartido NO dice «cubre este y otros depósitos»; dice a qué corte fue el resto, y ese corte se abre', () => {
    const { c, el, render, trazo, notas } = montar();
    c.selCorte.set(c.data()!.cortes[0]); render();
    expect(trazo()).not.toContain('cubre este y otros');
    // El espacio antes del folio es de verdad: Angular recorta el del inicio de un bloque, por eso va con &ngsp;.
    expect(notas()).toEqual(['El depósito es de $1,000.00; $300.00 se aplicaron al corte 0000012']);
    const liga = [...el.querySelectorAll<HTMLButtonElement>('.cs-trazo .cs-via-nota button')].find((b) => b.textContent?.trim() === '0000012')!;
    expect(c.algunDiaAbierto()).toBe(false);
    liga.click(); render();
    expect(c.selCorte()?.clave).toBe('03-UD2301-0000012');
    expect(c.algunDiaAbierto()).toBe(true); // su día queda desplegado en la lista, como con la liga ?corte=
  });
  it('varios depósitos: cada uno es su parada («Depósito 1 de 2»), y uno sin fecha de liga no inventa una', () => {
    const { c, render, paradas, trazo } = montar();
    c.selCorte.set(c.data()!.cortes[1]); render();
    expect(paradas()).toEqual(['Corte', 'Conteo', 'Depósito 1 de 2', 'Depósito 2 de 2']);
    expect(trazo()).toContain('No se encontró el arqueo del turno: sin medir');
    expect(trazo().match(/Bancos lo ligó/g)).toHaveLength(1);
  });
  it('un corte sin depósitos lo dice en su parada, y su saldo al pie', () => {
    const { c, render, trazo } = montar();
    c.selCorte.set(c.data()!.cortes[2]); render();
    expect(trazo()).toContain('Ningún cobro aplicado a este corte.');
    expect(trazo()).toContain('Saldo del corte $300.00');
  });
  it('«Corte» baja a la venta del turno: su encabezado es el ancla, y se puede enfocar', () => {
    const { c, el, render } = montar();
    c.selCorte.set(c.data()!.cortes[0]); render();
    const ancla = el.querySelector<HTMLElement>('#cs-venta-t');
    expect(ancla?.getAttribute('tabindex')).toBe('-1');
    expect(el.querySelector('.cs-trazo .cs-via-b')?.getAttribute('aria-label')).toContain('ver la venta del turno');
  });
});
