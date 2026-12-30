import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { computed, provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import type { BandejaAutorizacion, PedidoPorAutorizar, ResultadoAutorizacion, ResultadoDecisionPedido } from '@megadulces/contracts';
import { FinanzasPorAutorizarComponent, ordenarPorRiesgo, riesgoDe } from './finanzas-por-autorizar.component';
import { AutorizacionPedidosService } from '../autorizacion-pedidos.service';
import { CarteraService } from '../cartera.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[CAU.8.4]` Por autorizar con D25–D26 (Edgar, 2026-12-26) y D-H3 (2026-12-29, reemplaza a D27): lo de más riesgo
 * arriba, la razón en el renglón, autorizar sin motivo salvo en riesgo alto. El umbral esperado (más de 120 días de
 * vencido) sale de la firma.
 */
const excede = [{ condicion: 2 as const, texto: 'excede $500.00 su límite' }];
const res = (o: Partial<ResultadoAutorizacion['numeros']> = {}): ResultadoAutorizacion => ({
  decision: 'bandeja', bloqueado: false, motivos: excede,
  numeros: { limite: 10_000, comprometido: 10_500, excedente: 500, vencido_fuera_de_gracia: 0, dias_vencido_max: null, resto_ignorado: 0, dias_sin_movimiento: 1, ...o },
  cubierto_por_saldo_a_favor: false,
});
const ped = (folio: string, o: Partial<ResultadoAutorizacion['numeros']> = {}, p: Partial<PedidoPorAutorizar> = {}): PedidoPorAutorizar => ({
  sucursal: '08', sucursal_nombre: 'Morelia Abastos', serie: 1, folio, fecha: '2026-12-20', dias_esperando: 0,
  cliente: 'C' + folio, cliente_nombre: 'Cliente ' + folio, es_contado: false, ruta_vecinal: false, importe: 1_000, resultado: res(o),
  limite: 10_000, plazo_dias: 15, por_cobrar_kepler: 9_500, saldo_cartera: 9_500, otros_pedidos: 0,
  pago: { facturas_pagadas: 10, mediana_dias: 14, a_tiempo: 8, peor_atraso: 20 },
  otros_pedidos_detalle: [], decision: null, ...p,
});
const vencido91 = { vencido_fuera_de_gracia: 2_000, dias_vencido_max: 91 };
const vencido121 = { vencido_fuera_de_gracia: 2_000, dias_vencido_max: 121 };
const vencido150 = { vencido_fuera_de_gracia: 2_000, dias_vencido_max: 150 };
const cuatroVeces = { limite: 1_000, comprometido: 4_000 };

describe('[CAU.8.4] riesgoDe y ordenarPorRiesgo', () => {
  it('dice las razones de riesgo alto en palabras, o null', () => {
    expect(riesgoDe(ped('1', vencido121))).toBe('vencido desde hace 121 días (más de 120)');
    expect(riesgoDe(ped('2', cuatroVeces))).toBeNull();
    expect(riesgoDe(ped('5', vencido91))).toBeNull();
    expect(riesgoDe(ped('3'))).toBeNull();
  });

  it('una venta de contado nunca es riesgo alto: no usa crédito', () => {
    expect(riesgoDe(ped('4', vencido150, { es_contado: true }))).toBeNull();
  });

  it('arriba lo de más riesgo (el vencido más viejo primero) y el resto en su orden', () => {
    const orden = ordenarPorRiesgo([ped('a'), ped('b', vencido121), ped('c'), ped('d', vencido150), ped('e', cuatroVeces)]);
    expect(orden.map((p) => p.folio)).toEqual(['d', 'b', 'a', 'c', 'e']);
  });
});

describe('[CAU.8.4] la pantalla Por autorizar con D25, D26 y D-H3', () => {
  let enviado: Array<{ folio: string; accion: string; motivo: string }>;
  function crear(pendientes: PedidoPorAutorizar[]) {
    enviado = [];
    const b: BandejaAutorizacion = {
      hoy: '2026-12-26',
      freshness: { data_as_of: '2026-12-26T18:00:00Z', status: 'fresh', stale: false, age_human: '2 min', inputs: [] },
      parametros: { graciaDias: 15, pedidoViejoDias: 2, abiertosHorizonteDias: 30, frescuraMaxMin: 15, origen: 'propuesta' },
      pendientes, aparte: [], contado: [], decididos: [], sucursales_encendidas: ['08'], sucursales_automaticas: [], autorizados_hoy: 0,
    };
    TestBed.configureTestingModule({
      imports: [FinanzasPorAutorizarComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: AutorizacionPedidosService,
          useValue: {
            bandeja: () => of(b), automaticos: () => of([]), acusarAutomaticos: () => of({ vistos: 0 }),
            historialAutomaticos: () => of({ dias: 30, pedidos: [], topado: false }),
            decidir: (p: PedidoPorAutorizar, accion: string, motivo: string) => {
              enviado.push({ folio: p.folio, accion, motivo });
              return of({ id: 'x', accion, estado: 'escrito', mensaje: 'Autorizado en Kepler.', reintentable: false } as ResultadoDecisionPedido);
            },
          },
        },
        { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
        { provide: CarteraService, useValue: { detalle: () => of(null), estadoCuentaPdf: () => of(new Blob()) } },
        { provide: PermissionsService, useValue: { isAdmin: () => true, has$: () => computed(() => true) } },
      ],
    });
    const f = TestBed.createComponent(FinanzasPorAutorizarComponent);
    f.detectChanges();
    return f;
  }
  afterEach(() => TestBed.resetTestingModule());
  const texto = (f: { nativeElement: HTMLElement }) => (f.nativeElement as HTMLElement).textContent ?? '';

  it('D26: la lista abre con el riesgo alto arriba, y el renglón dice por qué pide motivo', () => {
    const f = crear([ped('1'), ped('2', vencido150)]);
    expect(f.componentInstance.lista().map((p) => p.folio)).toEqual(['2', '1']);
    expect(texto(f)).toContain('Riesgo alto: pide motivo · vencido desde hace 150 días (más de 120)');
  });

  it('D25: sin riesgo alto, Autorizar sin escribir nada se manda, con el motivo vacío', () => {
    const f = crear([ped('1')]);
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    expect(texto(f)).toContain('Para autorizar no hace falta escribir');
    c.decidir(c.lista()[0], 'autorizar');
    expect(enviado).toEqual([{ folio: '1', accion: 'autorizar', motivo: '' }]);
  });

  it('D-H3: en riesgo alto, Autorizar sin motivo no manda nada y marca el campo; con motivo, sí', () => {
    const f = crear([ped('2', vencido121)]);
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    expect(texto(f)).toContain('Riesgo alto (vencido desde hace 121 días (más de 120)): para autorizar escribe el motivo.');
    c.decidir(c.lista()[0], 'autorizar');
    expect(enviado).toEqual([]);
    expect(c.motivoInvalido()).toBe(true);
    c.escribirMotivo('abonó ayer, deposita el lunes');
    c.decidir(c.lista()[0], 'autorizar');
    expect(enviado).toEqual([{ folio: '2', accion: 'autorizar', motivo: 'abonó ayer, deposita el lunes' }]);
  });

  it('rechazar sigue pidiendo motivo aunque no haya riesgo', () => {
    const f = crear([ped('1')]);
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.decidir(c.lista()[0], 'rechazar');
    expect(enviado).toEqual([]);
  });
});
