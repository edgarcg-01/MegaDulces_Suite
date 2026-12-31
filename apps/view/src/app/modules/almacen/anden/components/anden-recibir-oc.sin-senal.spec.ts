/** `[PQ.112.23]` Recibir sin señal (DR46): se sigue escaneando, nada se pierde, y al volver sale una sola vez cada cosa. */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { MessageService } from 'primeng/api';
import type { LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, RegistrarRecibidoRequest, RegistrarRecibidoResponse } from '@megadulces/contracts';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { SenalDelAndenService } from '../senal-del-anden.service';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';

const cant = (cajas: number) => ({ cajas, sueltas: 0, kilos: null, base: cajas * 40 });
const vale = (trae: number, falta: number) => ({ trae: cant(trae), falta: cant(falta) });
const DETALLE = {
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', vale: { folio: 'V-9' }, vales: 1, fuera_de_oc: [],
  productos: [
    { sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null, unidad_base: 'PZA', vale: vale(12, 12) },
    { sku: 'PQ7', nombre: 'Regaliz rojo', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null, unidad_base: 'PZA', vale: vale(2, 2) },
  ],
} as unknown as OcParaRecibirDetalle;
const producto = (sku: string, nombre: string, n: number): LecturaEnLaOc => ({
  tipo: 'producto', sku, nombre, unidad_pedida: 'CJA', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false, vale: { folio: 'V-9', ...vale(n, n) },
});
const CHICLE = producto('PQ2', 'Chicle menta', 12);
const REGALIZ = producto('PQ7', 'Regaliz rojo', 2);
const NADA = { sucursal: '01', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] } as unknown as LoRecibidoEnLaOcResponse;
const LISTA = { sucursal: '01', tope: 50, has_more: false, cuenta: { por_llegar: 1, recibiendo: 0, detenida: 0, completada: 0, cancelada: 0 }, ocs: [{ folio: '0001234', estado: 'por_llegar', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', productos: 2, recibidos: 0, dias: 1, motivo: null }] };
const guardado = (p: RegistrarRecibidoRequest) => ({ recibido: { id: 'r3', sku: p.sku, nombre: p.sku, sueltas: 0, kilos: null, estado: 'vigente' }, cajas: [], etiquetas: [], repetido: false }) as unknown as RegistrarRecibidoResponse;
const tick = () => new Promise((r) => setTimeout(r, 0));
const MES = `${new Date().getFullYear() + 1}-08`;
const CAIDO = () => throwError(() => ({ status: 0 }));

describe('Recibir compra sin señal', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let hay: boolean;
  const toast = { add: vi.fn() };
  const texto = () => ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  const ver = async () => { for (let i = 0; i < 3; i++) { fixture.detectChanges(); await tick(); } fixture.detectChanges(); };
  const si = <T>(f: (...a: never[]) => T) => vi.fn((...a: never[]) => (hay ? of(f(...a)) : CAIDO()));
  const pedidos = () => api['registrar'].mock.calls.map((c) => ({ folio: c[0] as string, ...(c[1] as RegistrarRecibidoRequest) }));
  const vuelve = async () => { hay = true; TestBed.inject(SenalDelAndenService).intento.update((n) => n + 1); await ver(); await ver(); };
  const pasar = async (codigo: string) => { cmp.escaneo.set(codigo); await cmp.leer(); await ver(); };
  const guardar = async (codigo: string) => { await pasar(codigo); cmp.anotar(MES); await ver(); const r = await cmp.guardar(); await ver(); return r; };
  async function montar(): Promise<void> {
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '01');
    await ver();
  }
  async function abrir(): Promise<void> { cmp.abrirOc('0001234'); await ver(); }

  beforeEach(async () => {
    localStorage.clear();
    toast.add.mockReset();
    hay = true;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: si(() => LISTA), oc: si(() => DETALLE), recibido: si(() => NADA), entrada: vi.fn(CAIDO),
      lecturas: si(() => ({ lecturas: [{ codigos: ['7502'], producto: CHICLE }, { codigos: ['7507'], producto: REGALIZ }] })),
      leer: si(((_f: string, _s: string, c: string) => (c === '7507' ? REGALIZ : CHICLE)) as never),
      producto: si(((_f: string, _s: string, s: string) => (s === 'PQ7' ? REGALIZ : CHICLE)) as never),
      registrar: si(((_f: string, p: RegistrarRecibidoRequest) => guardado(p)) as never),
      cierre: vi.fn(() => of({ cierre: null, renglones: [], diferencias: [], vales: 1, vale: null })),
    };
    await TestBed.configureTestingModule({ imports: [AndenRecibirOcComponent], providers: [{ provide: RecepcionOcService, useValue: api }, { provide: MessageService, useValue: toast }] }).compileComponents();
    vi.spyOn(AndenRecibirOcComponent.prototype, 'usuario').mockReturnValue('ana');
    await montar();
  });
  afterEach(() => { fixture?.destroy(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('⭐⭐ se va la señal a media orden: se sigue leyendo y guardando en el equipo, y al volver sale cada cosa una vez', async () => {
    await abrir();
    hay = false;
    // La primera falla se nota al leer: el código está en la orden y se reconoce igual.
    await pasar('7502');
    expect(cmp.enCurso()?.sku).toBe('PQ2');
    cmp.anotar(MES);
    await ver();
    expect(await cmp.guardar()).toBe(true);
    await ver();
    expect(cmp.enCurso()).toBeNull();
    expect(texto()).toContain('Sin conexión desde las');
    expect(texto()).toContain('Guardado sólo en este equipo · 1');
    expect(await guardar('7507')).toBe(true);
    expect(texto()).toContain('Guardado sólo en este equipo · 2');
    const [a, b] = [pedidos()[0], pedidos()[1]];
    api['registrar'].mockClear();
    await vuelve();
    expect(pedidos().map((p) => [p.folio, p.sku, p.request_key, p.cajas.length])).toEqual([['0001234', 'PQ2', a.request_key, 12], ['0001234', 'PQ7', b.request_key, 2]]);
    expect(texto()).not.toContain('Guardado sólo en este equipo');
    expect(texto()).not.toContain('Sin conexión');
    await vuelve();
    expect(pedidos()).toHaveLength(2);
  });

  it('⛔ sin señal, el mismo producto ya no se vuelve a llenar con lo que se acaba de guardar en el equipo', async () => {
    await abrir();
    hay = false;
    await guardar('7502');
    await pasar('7502');
    expect(cmp.enCurso()?.vale?.falta.base ?? 0).toBe(0);
    expect(cmp.enCarreta().filter((p) => p.sku === 'PQ2' && p.cajas.length === 12)).toHaveLength(0);
  });

  it('⛔ un código que no está en la orden se dice: no se inventa el producto', async () => {
    await abrir();
    hay = false;
    await pasar('7502');
    cmp.anotar(MES);
    await cmp.guardar();
    await pasar('999');
    expect(cmp.enCurso()).toBeNull();
    expect(texto()).toContain('Este código no está en la orden. Aparta la caja y pásala cuando vuelva la señal.');
  });

  it('⛔ sin señal no se cierra', async () => {
    api['recibido'] = si(() => ({ ...NADA, total: 1, renglones: [{ id: 'r1', sku: 'PQ7', nombre: 'Regaliz rojo', cajas: 2, sueltas: 0, kilos: null, estado: 'vigente', caducidades: [], registrado_por: 'ana', registrado_at: '2026-12-31T17:00:00.000Z' }] }));
    TestBed.inject(RecepcionOcService);
    await abrir();
    const cerrar = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.includes('Cerrar recepción'));
    if (cerrar()) expect(cerrar()!.disabled).toBe(false);
    hay = false;
    await cmp.cargarOc(true);
    await ver();
    expect(!cerrar() || cerrar()!.disabled).toBe(true);
  });

  it('⭐ se cierra la app sin señal y se vuelve a abrir: la orden sigue, lo guardado sigue, y se envía aunque no se entre a ella', async () => {
    await abrir();
    hay = false;
    await guardar('7502');
    const llave = pedidos()[0].request_key;
    fixture.destroy();
    await montar();
    expect(texto()).toContain('Guardado sólo en este equipo');
    await abrir();
    expect(texto()).toContain('Regaliz rojo');
    expect(texto()).toContain('Guardado sólo en este equipo · 1');
    cmp.cerrarOc(true);
    await ver();
    api['registrar'].mockClear();
    await vuelve();
    expect(pedidos().map((p) => [p.folio, p.request_key])).toEqual([['0001234', llave]]);
    expect(cmp.sinGuardar().size).toBe(0);
  });

  it('⛔ si al volver el servidor dice que no, no se tira: regresa a la orden y se dice por qué', async () => {
    await abrir();
    hay = false;
    await guardar('7502');
    api['registrar'].mockReturnValue(throwError(() => ({ status: 409, error: { message: 'La recepción ya está cerrada.' } })));
    await vuelve();
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'error', sticky: true, detail: expect.stringContaining('La recepción ya está cerrada.') }));
    expect(cmp.enEspera()).toHaveLength(0);
    expect(cmp.enCarreta().map((p) => [p.sku, p.cajas.length || p.totalTecleado])).toHaveLength(1);
    const n = api['registrar'].mock.calls.length;
    await vuelve();
    expect(api['registrar'].mock.calls.length).toBe(n);
  });
});
