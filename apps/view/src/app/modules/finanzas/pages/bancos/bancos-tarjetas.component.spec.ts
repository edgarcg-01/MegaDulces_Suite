import { describe, expect, it, vi } from 'vitest';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { NEVER, of } from 'rxjs';
import { provideRouter } from '@angular/router';
import type { AsignarTarjetaBody, CompraTarjetaConEscrituraDto, ComprasTarjetaDto, TarjetaDeEmpresaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';

import { AuthService } from '../../../../core/services/auth.service';
import { ComprasTarjetaApi } from '../../compras-tarjeta.service';
import { TarjetasEmpresaApi } from '../../tarjetas-empresa.service';
import { BancosTarjetaComponent } from './bancos-tarjeta.component';
import { BancosTarjetasComponent } from './bancos-tarjetas.component';

/** `[CB.118]` La vista de tarjetas y su ida y vuelta con las compras. Tarjetas, personas e importes inventados. */
const tarjeta = (p: Partial<TarjetaDeEmpresaDto> = {}): TarjetaDeEmpresaDto => ({
  cuenta: '9999', tarjeta: '0001', estado: 'por_confirmar', compras: 3, importe_con_iva: 100.1, primera: '2026-10-05', ultima: '2026-12-20', vigente: null, anteriores: [],
  pista: { uso: 'Ruta 901', nombra: [{ uso: 'Ruta 901', veces: 4 }], textos: 4, sucursal: '01', sucursales: [{ sucursal: '01', gastos: 4 }] }, ...p,
});
const LISTA: TarjetasDeEmpresaDto = { medido: true, motivo: null, desde: '2026-10-01', hasta: '2026-12-31', tarjetas: [tarjeta(), tarjeta({ tarjeta: '0002', compras: 1, importe_con_iva: 50 })], sucursales: ['00', '01'] };
const guardada = (b: AsignarTarjetaBody): TarjetaDeEmpresaDto => ({
  ...LISTA.tarjetas.find((t) => t.tarjeta === b.card)!, estado: 'confirmada',
  vigente: { id: 'n', uso: b.usage, sucursal: b.kepler_branch, empleado: null, nombre: null, desde: b.valid_from, hasta: null, cierre: null, confirmada_por: 'finanzas', confirmada_en: '2026-12-31T12:00:00Z' },
});
const COMPRA: CompraTarjetaConEscrituraDto = {
  id: 'c1', cuenta: '9999', fecha_banco: '2026-12-20', importe: 500, estado: 'por_confirmar', motivo: null, escritura: null, no_se_escribe_sola: null, kepler_pago: null, asignacion: null,
  opciones_reparto: [], factura: null, compra: { comercio: 'GASOLINERA PRUEBA', rfc: 'AAA010101AAA', tarjeta: '0001', fechaCompra: '2026-12-19', fechaDe: 'renglon' },
  propuesta: { factura: { estado: 'ninguna' }, reparto: null, sucursal: { valor: '01' }, acreedor: { valor: 'P1' }, pendientes: ['la factura del comercio no ha llegado'], gasto_previo: null, pago_de_gasto: null },
} as unknown as CompraTarjetaConEscrituraDto;
const COMPRAS = {
  medido: true, desde: '2026-10-01', hasta: '2026-12-31', compras: [COMPRA],
  configuracion: { encendida: true, automatico: true, cuentas: ['9999'], sucursales_encendidas: ['00', '01'], tope_dia: 5 },
} as unknown as ComprasTarjetaDto;

const texto = (el: HTMLElement): string => (el.textContent ?? '').replace(/\s+/g, ' ');
const boton = (el: HTMLElement, dice: string): HTMLButtonElement => {
  const b = [...el.querySelectorAll('button')].find((x) => texto(x).trim() === dice);
  if (!b) throw new Error(`no hay botón «${dice}»`);
  return b as HTMLButtonElement;
};

function api() {
  return { leer: vi.fn(() => of(LISTA)), personas: vi.fn(() => of([{ codigo: 'E1', nombre: 'Ana Prueba' }])), asignar: vi.fn((b: AsignarTarjetaBody) => of({ ok: true as const, tarjeta: guardada(b) })), darDeBaja: vi.fn(() => NEVER) };
}

function montarTarjetas(puede: boolean, a = api()) {
  TestBed.configureTestingModule({ imports: [BancosTarjetasComponent], providers: [provideZonelessChangeDetection(), { provide: TarjetasEmpresaApi, useValue: a }] });
  const fx = TestBed.createComponent(BancosTarjetasComponent);
  fx.componentRef.setInput('lista', LISTA);
  fx.componentRef.setInput('puede', puede);
  fx.detectChanges();
  return { fx, a, el: fx.nativeElement as HTMLElement };
}

function montarCompras(a = api(), direccion = '/finanzas/bancos?view=tarjeta&period=2026-12') {
  const compras = { leer: vi.fn(() => of(COMPRAS)), confirmar: vi.fn(() => NEVER) };
  const location = { path: vi.fn(() => direccion), replaceState: vi.fn() };
  TestBed.configureTestingModule({
    imports: [BancosTarjetaComponent],
    providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: TarjetasEmpresaApi, useValue: a }, { provide: ComprasTarjetaApi, useValue: compras },
      { provide: AuthService, useValue: { user: () => ({ permissions: { FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR: true } }) } }],
  });
  TestBed.overrideComponent(BancosTarjetaComponent, { add: { providers: [{ provide: Location, useValue: location }] } });
  const fx = TestBed.createComponent(BancosTarjetaComponent);
  fx.detectChanges();
  return { fx, a, compras, location, el: fx.nativeElement as HTMLElement };
}

describe('[CB.118] Tarjetas de la empresa', () => {
  it('dice cuántas faltan, propone lo de Kepler como propuesta y suma lo que se ve', () => {
    const { el } = montarTarjetas(true);
    expect(texto(el)).toContain('2 de 2 tarjetas sin confirmar');
    expect(texto(el)).toContain('según Kepler');
    expect(texto(el.querySelector('tfoot') as HTMLElement)).toContain('$150.10');
  });

  it('confirmar manda el cuerpo una sola vez, dice qué quedó y abre la siguiente', () => {
    const { fx, a, el } = montarTarjetas(true);
    const emitidas: TarjetaDeEmpresaDto[] = [];
    fx.componentInstance.guardada.subscribe((t) => emitidas.push(t));
    boton(el, 'Confirmar').click();
    fx.detectChanges();
    expect(boton(el, 'Confirmar tarjeta').disabled).toBe(true);
    fx.componentInstance.elegirQuien('sucursal');
    fx.detectChanges();
    boton(el, 'Confirmar tarjeta').click();
    fx.detectChanges();
    expect(a.asignar).toHaveBeenCalledTimes(1);
    expect(a.asignar.mock.calls[0][0]).toMatchObject({ account: '9999', card: '0001', usage: 'Ruta 901', kepler_branch: '01', holder: 'branch', valid_from: '2026-10-05' });
    expect(emitidas.map((t) => t.tarjeta)).toEqual(['0001']);
    expect(fx.componentInstance.sel()?.tarjeta).toBe('0002');
    expect(fx.componentInstance.mensaje()?.texto).toMatch(/^Tarjeta 0001: Ruta 901.+Sigue la 0002\.$/);
  });

  it('el segundo clic no manda otra; y la llave cambia sólo si cambia lo elegido', () => {
    const a = api();
    a.asignar.mockImplementation((() => NEVER) as never);
    const { fx } = montarTarjetas(true, a);
    const c = fx.componentInstance;
    c.abrir(LISTA.tarjetas[0]);
    c.elegirQuien('sucursal');
    c.guardar();
    c.guardar();
    expect(a.asignar).toHaveBeenCalledTimes(1);
    c.guardando.set(false);
    c.guardar();
    c.guardando.set(false);
    c.elegir({ uso: 'Ruta 902' });
    c.guardar();
    const llaves = a.asignar.mock.calls.map((x) => x[0].idempotency_key);
    expect(llaves[0]).toBe(llaves[1]);
    expect(llaves[2]).not.toBe(llaves[1]);
  });

  it('lo que el servidor no acepta se dice y la ventana se queda con lo escrito', () => {
    const a = api();
    a.asignar.mockImplementation((() => of({ ok: false, motivos: ['Esa persona ya no está en la nómina'] })) as never);
    const { fx, el } = montarTarjetas(true, a);
    const c = fx.componentInstance;
    c.abrir(LISTA.tarjetas[0]);
    c.elegir({ quien: 'otra', nombre: 'Beto Prueba' });
    c.guardar();
    fx.detectChanges();
    expect(texto(el)).toContain('Esa persona ya no está en la nómina');
    expect(c.sel()?.tarjeta).toBe('0001');
    expect(c.eleccion().nombre).toBe('Beto Prueba');
  });

  it('control: sin la llave sólo se ve, y no se piden los nombres de la nómina', () => {
    const { fx, a, el } = montarTarjetas(false);
    boton(el, 'Ver').click();
    fx.detectChanges();
    expect(a.personas).not.toHaveBeenCalled();
    expect(el.querySelector('#te-guardar')).toBeNull();
    expect(texto(el)).toContain('Cambiarla pide la llave «Confirmar compras con tarjeta»');
  });
});

describe('[CB.118] De la compra a su tarjeta y de regreso', () => {
  it('arriba dice cuántas compras y cuántas tarjetas esperan; sin poder leerlas, no dice cero', () => {
    const { fx } = montarCompras();
    expect(fx.componentInstance.secciones().map((s) => s.count)).toEqual([1, 2]);
    TestBed.resetTestingModule();
    const a = api();
    a.leer.mockReturnValue(of({ ...LISTA, medido: false, tarjetas: [] }));
    expect(montarCompras(a).fx.componentInstance.secciones()[1].count).toBeUndefined();
  });

  it('desde la compra se confirma su tarjeta y se regresa a la misma compra, con lo elegido', () => {
    const { fx, a, compras, el } = montarCompras();
    const c = fx.componentInstance;
    boton(el, 'Resolver').click();
    c.elegir({ factura: 'sin' });
    fx.detectChanges();
    boton(el, 'Decir quién la trae').click();
    fx.detectChanges();
    const hija = fx.debugElement.query((d) => d.componentInstance instanceof BancosTarjetasComponent).componentInstance as BancosTarjetasComponent;
    expect(hija.sel()?.tarjeta).toBe('0001');
    hija.elegirQuien('sucursal');
    hija.guardar();
    fx.detectChanges();
    expect(a.asignar).toHaveBeenCalledTimes(1);
    expect(c.seccion()).toBe('compras');
    expect(c.sel()).toMatchObject({ tipo: 'pendiente', p: { compra: { id: 'c1' } } });
    expect(c.eleccion().factura).toBe('sin');
    expect(c.mensaje()?.texto).toContain('Sigue con la compra.');
    expect(c.secciones()[1].count).toBe(1);
    expect(compras.leer).toHaveBeenCalledTimes(2);
  });

  it('la vista y la búsqueda viven en la dirección, sin perder lo que ya traía', () => {
    const { fx, location } = montarCompras();
    const c = fx.componentInstance;
    c.irA('tarjetas');
    c.buscarTarjetas('ruta');
    expect(location.replaceState).toHaveBeenLastCalledWith('/finanzas/bancos', 'view=tarjeta&period=2026-12&lista=tarjetas&buscar=ruta');
    c.irA('compras');
    expect(location.replaceState).toHaveBeenLastCalledWith('/finanzas/bancos', 'view=tarjeta&period=2026-12');
    TestBed.resetTestingModule();
    const otra = montarCompras(api(), '/finanzas/bancos?view=tarjeta&lista=tarjetas&buscar=0002');
    expect(otra.fx.componentInstance.seccion()).toBe('tarjetas');
    expect(texto(otra.el)).toContain('1 de 2');
  });

  it('control: ver una tarjeta sin guardar no vuelve a leer las compras', () => {
    const { fx, compras } = montarCompras();
    fx.componentInstance.irA('tarjetas');
    fx.componentInstance.irA('compras');
    expect(compras.leer).toHaveBeenCalledTimes(1);
  });
});
