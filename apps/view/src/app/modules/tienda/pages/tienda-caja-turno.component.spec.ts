import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { AuthService } from '../../../core/services/auth.service';
import { DataScopeService } from '../../../core/services/data-scope.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AgenteCajaService } from '../agente-caja.service';
import { ClientesCajaService } from '../caja-libro/clientes-caja';
import { AlmacenEnMemoria, LibroCaja } from '../caja-libro/libro-caja';
import { LibroCajaService } from '../caja-libro/libro-caja.service';
import { sha256HexJs } from '../caja-libro/huella';
import { GavetaService } from '../gaveta.service';
import { VerificadorService } from '../verificador.service';
import { TiendaCajaComponent } from './tienda-caja.component';

/**
 * `[PDV.SIM]` Un turno como en la operación real, sobre la pantalla REAL de la caja y su libro REAL (en memoria): entra la
 * cajera, cuenta, la encargada confirma, vende, retira y corta. Sólo se simula lo que está fuera de la caja: la central, la
 * lista de precios, la impresora y la gaveta. Los importes esperados se calculan a mano aquí, no con el código de la caja.
 *
 * La central simulada aplica las reglas de `pos-autorizaciones.ts`: el PIN es de una persona, y nadie se autoriza a sí mismo.
 */
const SUC = '04';
const PINES: Record<string, string> = { '482915': 'ROSA', '731846': 'LUIS' };
const VENDE = ['STORE_ARQUEO_CAPTURAR', 'STORE_POS_LIBRO_SUBIR'];

let almacen: AlmacenEnMemoria, libro: LibroCaja, fx: ComponentFixture<TiendaCajaComponent>;
let pedidas: { acto: string; pin?: string }[], hayAutorizadores: boolean, central: 'bien' | 'caida' | 'sesion_vencida';

const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function pinta(n = 4) { for (let i = 0; i < n; i++) { fx.detectChanges(); await espera(); } }
const texto = () => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
const actos = (): EventoCaja[] => [...almacen.eventos.values()].map((e) => e.ev).sort((a, b) => a.seq - b.seq);
const clases = () => actos().map((e) => e.kind);
const ultimo = (kind: string) => actos().filter((e) => e.kind === kind).at(-1)!;

async function tecla(key: string, o: KeyboardEventInit = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
  await pinta();
}
async function teclear(t: string, key = 'Enter') {
  const c = fx.nativeElement.querySelector('#cj-cmd') as HTMLInputElement;
  c.value = t; c.dispatchEvent(new Event('input')); fx.detectChanges();
  await tecla(key);
}
/** Cuenta $500 en un billete y deja el conteo en el paso de quien autoriza. Las denominaciones van de mayor a menor. */
async function contar(billetesDe500: number) {
  const n = fx.componentInstance.denomsMx.length;
  for (let i = 0; i < n; i++) await teclear(fx.componentInstance.denomsMx[i].valor === 500 ? String(billetesDe500) : '');
}

const http = {
  get: vi.fn((url: string) => {
    if (url.endsWith('/approvals/keys')) return of({ warehouse_code: SUC, llaves: [], hay_pin: hayAutorizadores, generated_at: new Date().toISOString() });
    return throwError(() => new HttpErrorResponse({ status: 404 }));
  }),
  post: vi.fn((url: string, b: { id: string; acto: string; pin?: string }) => {
    if (!url.endsWith('/approvals')) return throwError(() => new HttpErrorResponse({ status: 404 }));
    pedidas.push({ acto: b.acto, pin: b.pin });
    if (central === 'caida') return throwError(() => new HttpErrorResponse({ status: 0 }));
    if (central === 'sesion_vencida') return throwError(() => new HttpErrorResponse({ status: 401 }));
    if (!hayAutorizadores) return of({ ok: false, motivo: 'sin_configurar', mensaje: 'Nadie de esta sucursal ha registrado su teléfono ni su PIN.' });
    const quien = PINES[b.pin ?? ''];
    if (!quien) return of({ ok: false, motivo: 'pin_malo', mensaje: 'Ese PIN no es de nadie que autorice aquí.' });
    if (quien === usuario) return of({ ok: false, motivo: 'misma_persona', mensaje: 'No puedes autorizarte: pídelo a otra persona.' });
    return of({ ok: true, id: b.id, metodo: 'pin', username: quien, nombre: null });
  }),
};

let usuario = 'ANA';
async function entrar(o: { como?: string; sucursal?: string | null; permisos?: string[] } = {}) {
  fx?.destroy(); TestBed.resetTestingModule(); document.body.innerHTML = '';
  usuario = o.como ?? 'ANA';
  const permisos = o.permisos ?? VENDE;
  const resumen = signal({ identidad: await libro.identidad(), conteo: {}, ultimaSubida: null, ultimaRespuestaAt: null, subiendo: false, sinRespuesta: null });
  const libroSvc = {
    resumen, iniciar: async () => undefined, anotar: (a: Parameters<LibroCaja['anotar']>[0]) => libro.anotar(a), turnoAbierto: () => libro.turnoAbierto(),
    siguienteFolio: () => libro.siguienteFolio(), eventosDelTurno: () => libro.eventosDelTurno(),
    registrarEn: async (s: string) => { const id = await libro.registrada(s, 'Caja 1'); resumen.update((r) => ({ ...r, identidad: id })); return id; },
  };
  const producto = {
    codigo: '10001', nombre: 'PALETA FRESA', iva_pct: 16, ieps_pct: 8, mayoreo: [], contenido: null, product_id: null,
    unidades: [{ u: 'PZA', factor: 1, precio_con_iva: 7.5, precio_sin_iva: 5.99 }],
  };
  const precios = {
    snapshot: signal(null), sucursales: () => of([]), asegurarSnapshot: () => of(null), descargarSnapshot: () => of(null), ponerAlDia: async () => 'igual', buscarEnCatalogo: async () => [],
    buscarEnEquipo: async (c: string) => (c === '10001' ? { estado: 'encontrado', origen: 'equipo', producto, snapshotAl: null } : { estado: 'no_encontrado', origen: 'equipo', codigo: c, snapshotAl: null }),
  };
  const cajon = { soportado: true, estado: signal('desconectada'), apertura: signal(null), abiertaDesde: signal(null), sensorCaido: signal(null), reconectar: async () => undefined, abrir: async () => null, conectar: async () => null, declararCerrada: () => undefined };
  const agente = { estado: signal('ausente'), impresora: signal(null), version: signal(null), responde: signal(null), columnas: signal(42), emparejada: () => false, detectar: async () => 'ausente', enviar: async () => null };
  const clientes = { generado: signal(null), lista: signal([]), celulares: signal([]), origen: signal(null), cargar: async () => undefined };
  const alcance = new Proxy({}, { get: (_, k) => (k === 'ngOnDestroy' || typeof k === 'symbol' ? undefined : () => () => []) }); // el selector de sucursal, sin red
  TestBed.configureTestingModule({
    imports: [TiendaCajaComponent],
    providers: [
      { provide: HttpClient, useValue: http }, { provide: DataScopeService, useValue: alcance },
      { provide: AuthService, useValue: { user: () => ({ username: usuario, warehouse_code: o.sucursal === undefined ? SUC : o.sucursal }) } },
      { provide: PermissionsService, useValue: { has: (p: string) => permisos.includes(p) } },
      { provide: LibroCajaService, useValue: libroSvc }, { provide: VerificadorService, useValue: precios },
      { provide: GavetaService, useValue: cajon }, { provide: AgenteCajaService, useValue: agente }, { provide: ClientesCajaService, useValue: clientes },
    ],
  });
  fx = TestBed.createComponent(TiendaCajaComponent);
  document.body.appendChild(fx.nativeElement);
  await pinta();
}

beforeEach(async () => {
  localStorage.clear();
  Element.prototype.scrollIntoView ??= () => undefined; // jsdom no lo trae
  pedidas = []; hayAutorizadores = true; central = 'bien';
  almacen = new AlmacenEnMemoria();
  let n = 0;
  libro = new LibroCaja(almacen, {
    sha256: async (t: string) => sha256HexJs(t), uuid: () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'), ahora: () => new Date(),
    candado: (_: string, f: () => Promise<unknown>) => f(), subir: async () => { throw new Error('sin subir'); },
  } as unknown as ConstructorParameters<typeof LibroCaja>[1]);
  await libro.identidad();
});
afterEach(() => { fx?.destroy(); TestBed.resetTestingModule(); document.body.innerHTML = ''; });

const registrada = () => libro.registrada(SUC, 'Caja 1');
async function turnoAbierto() { await registrada(); await entrar(); await contar(1); await teclear('482915'); }

describe('[PDV.SIM] un turno como en la operación real', () => {
  it('de punta a punta: fondo, venta, retiro y corte; la encargada queda en la apertura, el retiro y el corte', async () => {
    await turnoAbierto();
    expect(texto()).toContain('Turno abierto con $500.00 de fondo.');
    await teclear('10*10001');            // 10 paletas de $7.50 = $75.00
    await teclear('100', 'F12');          // paga con $100: cambio $25.00
    await vi.waitFor(async () => { await pinta(1); expect(clases()).toContain('ticket_cerrado'); });
    expect(ultimo('ticket_cerrado').payload['total_con_impuestos']).toBe(75);

    await espera(1100);                   // la caja no toma como «siguiente» el Enter pegado al cobro
    await tecla('F8'); await contar(1); await teclear('731846');
    expect(ultimo('retiro').payload['monto']).toBe(500);
    expect(ultimo('retiro').authorized_by).toBe('LUIS');

    await tecla('F7'); await contar(0);
    // Contó cero: no hay corte en cero. Se cuenta otra vez con lo que hay: $75 = 1 de $50, 1 de $20 y 1 de $5.
    await tecla('Escape'); await tecla('F7');
    for (const d of fx.componentInstance.denomsMx) await teclear([50, 5].includes(d.valor) || d.key === '20' ? '1' : '');
    await teclear('482915');
    const corte = ultimo('corte');
    expect(corte.authorized_by).toBe('ROSA');
    expect([corte.payload['cajera'], corte.payload['esperado'], corte.payload['contado']]).toEqual(['ANA', 75, 75]);
    expect(clases().at(-1)).toBe('turno_cerrado');
    expect(ultimo('turno_abierto').authorized_by).toBe('ROSA');
    expect(pedidas.map((p) => p.acto)).toEqual(['apertura', 'retiro', 'corte']);
    expect(texto()).toContain('Abrir turno · cuenta el fondo que recibes');
  });

  it('NEGATIVA: sin la encargada no hay turno: vacío, PIN malo o el PIN propio', async () => {
    await registrada(); await entrar({ como: 'ROSA' }); await contar(1);
    await teclear(''); expect(texto()).toContain('Quien autoriza confirma el fondo');
    await teclear('111111'); expect(texto()).toContain('Ese PIN no es de nadie');
    await teclear('482915'); expect(texto()).toContain('No puedes autorizarte');
    expect(clases()).toEqual([]);
    await teclear('731846'); expect(ultimo('turno_abierto').authorized_by).toBe('LUIS');
  });

  it('NEGATIVA: si nadie se ha registrado, ya no pasa cualquier PIN, y la caja lo dice desde que se cuenta', async () => {
    hayAutorizadores = false;
    await registrada(); await entrar();
    expect(texto()).toContain('todavía no consta nadie que autorice');
    await contar(1); await teclear('1234');
    expect(texto()).toContain('Nadie de esta sucursal ha registrado su teléfono ni su PIN. Lo hace la encargada, el jefe de zona o Dirección en su teléfono');
    expect(clases()).toEqual([]);
  });

  it('NEGATIVA: con la sesión vencida un PIN no pasa; sin conexión pasa y queda «sin validar» en el libro', async () => {
    central = 'sesion_vencida';
    await registrada(); await entrar(); await contar(1); await teclear('9999');
    expect(texto()).toContain('La Suite no aceptó comprobar el PIN'); expect(clases()).toEqual([]);
    central = 'caida'; await teclear('9999');
    const t = ultimo('turno_abierto');
    expect([t.authorized_by, t.payload['autorizacion'], t.payload['autorizacion_motivo']]).toEqual([null, 'pin_sin_validar', 'sin_red']);
  });

  it('una caja sin registrar no abre turno ni vende; quien puede, la registra ahí mismo y empieza a contar', async () => {
    await entrar();
    expect(texto()).toContain('Esta caja no está registrada'); expect(texto()).toContain('Pide a la encargada');
    await teclear('10001');
    expect(fx.componentInstance.lineas()).toHaveLength(0);
    await entrar({ permisos: [...VENDE, 'STORE_POS_CAJA_REGISTRAR'] });
    [...(fx.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Registrar caja')!.click();
    await pinta();
    expect(texto()).toContain('Abrir turno · cuenta el fondo que recibes');
  });

  it('quien no trabaja en la sucursal, o no tiene el permiso, entra a ver y no vende', async () => {
    await registrada();
    localStorage.setItem('md.caja.sucursal', SUC);
    for (const o of [{ sucursal: null }, { permisos: ['STORE_LIVE_VER'] }]) {
      await entrar(o);
      expect(texto()).toContain('Con tu usuario sólo se ve la caja');
      expect(texto()).not.toContain('Abrir turno ·');
      await teclear('10001'); expect(fx.componentInstance.lineas()).toHaveLength(0);
    }
  });

  it('el turno es de quien lo abrió: otra persona no vende ni retira; hace el corte con la encargada y abre el suyo', async () => {
    await turnoAbierto();
    await entrar({ como: 'BETO' });
    expect(texto()).toContain('El turno abierto es de ANA');
    await teclear('10001'); expect(fx.componentInstance.lineas()).toHaveLength(0);
    await tecla('F8'); expect(fx.componentInstance.conteo()).toBeNull();
    await tecla('F7'); await contar(1); await teclear('482915');
    const c = ultimo('corte');
    expect([c.actor, c.payload['cajera'], c.authorized_by]).toEqual(['BETO', 'ANA', 'ROSA']);
    await contar(1); await teclear('482915');
    expect(ultimo('turno_abierto').actor).toBe('BETO');
    await teclear('10001'); expect(fx.componentInstance.lineas()).toHaveLength(1);
  });

  it('un ticket que dejó otra persona no se cobra: se cancela con la encargada y entonces se corta', async () => {
    await turnoAbierto();
    await teclear('10001'); expect(fx.componentInstance.lineas()).toHaveLength(1);
    await entrar({ como: 'BETO' });
    expect(fx.componentInstance.lineas()).toHaveLength(1);
    await teclear('100', 'F12'); expect(clases()).not.toContain('ticket_cerrado');
    await tecla('Delete', { ctrlKey: true }); await tecla('1'); await teclear('482915');
    expect(ultimo('ticket_cancelado').authorized_by).toBe('ROSA');
    await tecla('F7'); expect(fx.componentInstance.conteo()?.tipo).toBe('corte');
  });

  it('al recargar, la misma cajera sigue en su turno sin volver a contar', async () => {
    await turnoAbierto();
    await entrar();
    expect(texto()).toContain('Turno de ANA'); expect(fx.componentInstance.conteo()).toBeNull();
    await teclear('10001'); expect(fx.componentInstance.lineas()).toHaveLength(1);
  });

  it('lo simulado sigue marcado en todos los actos: no se cuenta ni se factura como venta', async () => {
    await turnoAbierto();
    expect(actos().every((e) => e.payload['practica'] === true)).toBe(true);
  });
});
