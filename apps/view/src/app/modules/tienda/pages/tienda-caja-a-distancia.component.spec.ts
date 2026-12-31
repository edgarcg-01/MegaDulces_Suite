import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import type { EstadoSolicitud, PedirADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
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
 * `[PDV.DIS]` El día que la encargada descansa: un turno completo sin nadie en la tienda que autorice, sobre la pantalla REAL
 * y su libro REAL (en memoria). Sólo se simula lo de afuera: la central, los precios, la impresora y la gaveta.
 *
 * El jefe de zona es `contesta()`: cambia el estado de la solicitud en la central simulada, y la caja se entera preguntando.
 */
const SUC = '04';
let almacen: AlmacenEnMemoria, libro: LibroCaja, fx: ComponentFixture<TiendaCajaComponent>;
let solicitudes: (PedirADistancia & { estado: EstadoSolicitud })[], prendida: boolean, caida: boolean, noPide: string | null;

const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function pinta(n = 4) { for (let i = 0; i < n; i++) { fx.detectChanges(); await espera(); } }
const texto = () => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
const actos = (): EventoCaja[] => [...almacen.eventos.values()].map((e) => e.ev).sort((a, b) => a.seq - b.seq);
const ultimo = (kind: string) => actos().filter((e) => e.kind === kind).at(-1);
const viva = () => solicitudes.at(-1)!;
/** El jefe de zona contesta, y la caja pregunta otra vez (cada 2 s). */
async function contesta(estado: EstadoSolicitud) { viva().estado = estado; await vi.waitFor(async () => { await pinta(1); expect(fx.componentInstance.espera.viva()).toBeNull(); }, { timeout: 4000 }); await pinta(6); }

async function tecla(key: string, o: KeyboardEventInit = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
  await pinta();
}
async function teclear(t: string, key = 'Enter') {
  const c = fx.nativeElement.querySelector('#cj-cmd') as HTMLInputElement;
  c.value = t; c.dispatchEvent(new Event('input')); fx.detectChanges();
  await tecla(key);
}
/** Piezas por valor; lo demás, cero. */
async function contar(p: Record<number, number>) {
  const vistos = new Set<number>();
  for (const d of fx.componentInstance.denomsMx) { const n = vistos.has(d.valor) ? 0 : p[d.valor] ?? 0; vistos.add(d.valor); await teclear(n ? String(n) : ''); }
}

const http = {
  get: vi.fn((url: string) => {
    if (caida) return throwError(() => new HttpErrorResponse({ status: 0 }));
    if (url.endsWith('/approvals/keys')) return of({ warehouse_code: SUC, llaves: [], hay_pin: true, a_distancia: prendida, generated_at: new Date().toISOString() });
    const s = solicitudes.find((x) => url.endsWith('/remote-approvals/' + x.id));
    if (s) return of({ id: s.id, estado: s.estado, a_quien: ['Ivette'], contesto: ['autorizada', 'rechazada'].includes(s.estado) ? { username: 'IVETTE', nombre: 'Ivette' } : null, vence_en_s: 200 });
    return throwError(() => new HttpErrorResponse({ status: 404 }));
  }),
  post: vi.fn((url: string, b: PedirADistancia & { pin?: string; id: string }) => {
    if (caida) return throwError(() => new HttpErrorResponse({ status: 0 }));
    if (url.endsWith('/remote-approvals')) {
      if (noPide) return of({ ok: false, motivo: 'sin_quien', mensaje: noPide });
      solicitudes.push({ ...b, estado: 'pendiente' });
      return of({ ok: true, id: b.id, estado: 'pendiente', a_quien: ['Ivette'], contesto: null, vence_en_s: 300 });
    }
    const s = solicitudes.find((x) => url.endsWith('/remote-approvals/' + x.id + '/cancel'));
    if (s) { if (s.estado === 'pendiente') s.estado = 'anulada'; return of({}); }
    if (url.endsWith('/approvals') && b.pin === '482915') return of({ ok: true, id: b.id, metodo: 'pin', username: 'ROSA', nombre: null });
    return throwError(() => new HttpErrorResponse({ status: 404 }));
  }),
};

async function entrar() {
  const resumen = signal({ identidad: await libro.registrada(SUC, 'Caja 1'), conteo: {}, ultimaSubida: null, ultimaRespuestaAt: null, subiendo: false, sinRespuesta: null });
  const libroSvc = {
    resumen, iniciar: async () => undefined, anotar: (a: Parameters<LibroCaja['anotar']>[0]) => libro.anotar(a), turnoAbierto: () => libro.turnoAbierto(),
    siguienteFolio: () => libro.siguienteFolio(), eventosDelTurno: () => libro.eventosDelTurno(),
  };
  const producto = { codigo: '10001', nombre: 'PALETA FRESA', iva_pct: 16, ieps_pct: 8, mayoreo: [], contenido: null, product_id: null, unidades: [{ u: 'PZA', factor: 1, precio_con_iva: 7.5, precio_sin_iva: 5.99 }] };
  const precios = {
    snapshot: signal(null), sucursales: () => of([]), asegurarSnapshot: () => of(null), descargarSnapshot: () => of(null), ponerAlDia: async () => 'igual', buscarEnCatalogo: async () => [],
    buscarEnEquipo: async (c: string) => (c === '10001' ? { estado: 'encontrado', origen: 'equipo', producto, snapshotAl: null } : { estado: 'no_encontrado', origen: 'equipo', codigo: c, snapshotAl: null }),
  };
  const cajon = { soportado: true, estado: signal('desconectada'), apertura: signal(null), abiertaDesde: signal(null), sensorCaido: signal(null), reconectar: async () => undefined, abrir: async () => null, conectar: async () => null, declararCerrada: () => undefined };
  const agente = { estado: signal('ausente'), impresora: signal(null), version: signal(null), responde: signal(null), columnas: signal(42), emparejada: () => false, detectar: async () => 'ausente', enviar: async () => null };
  const clientes = { generado: signal(null), lista: signal([]), celulares: signal([]), origen: signal(null), cargar: async () => undefined };
  const alcance = new Proxy({}, { get: (_, k) => (k === 'ngOnDestroy' || typeof k === 'symbol' ? undefined : () => () => []) });
  TestBed.configureTestingModule({
    imports: [TiendaCajaComponent],
    providers: [
      { provide: HttpClient, useValue: http }, { provide: DataScopeService, useValue: alcance },
      { provide: AuthService, useValue: { user: () => ({ username: 'ANA', warehouse_code: SUC }) } },
      { provide: PermissionsService, useValue: { has: (p: string) => ['STORE_ARQUEO_CAPTURAR', 'STORE_POS_LIBRO_SUBIR'].includes(p) } },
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
  Element.prototype.scrollIntoView ??= () => undefined;
  solicitudes = []; prendida = true; caida = false; noPide = null;
  almacen = new AlmacenEnMemoria();
  let n = 0;
  libro = new LibroCaja(almacen, {
    sha256: async (t: string) => sha256HexJs(t), uuid: () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'), ahora: () => new Date(),
    candado: (_: string, f: () => Promise<unknown>) => f(), subir: async () => { throw new Error('sin subir'); },
  } as unknown as ConstructorParameters<typeof LibroCaja>[1]);
  await libro.identidad();
});
afterEach(() => { fx?.destroy(); TestBed.resetTestingModule(); document.body.innerHTML = ''; });

async function turnoConPin() { await entrar(); await contar({ 500: 1 }); await teclear('482915'); expect(ultimo('turno_abierto')?.authorized_by).toBe('ROSA'); }

describe('[PDV.DIS] un turno sin nadie en la tienda que autorice', () => {
  it('abre, vende, cancela un ticket y corta: cada acto queda en el libro con quién lo autorizó y su solicitud', async () => {
    await entrar(); await contar({ 500: 1 });
    expect(texto()).toContain('Pedir a distancia');
    await tecla('F9');
    expect(viva()).toMatchObject({ acto: 'apertura', warehouse_code: SUC, detalle: { monto: 500, motivo: null } });
    expect(texto()).toContain('Se le pidió a Ivette'); expect(texto()).toContain('vence en 5:00');
    expect(ultimo('turno_abierto')).toBeUndefined(); // nada pasa hasta que contesten
    await contesta('autorizada');
    expect(ultimo('turno_abierto')).toMatchObject({ authorized_by: 'IVETTE', payload: { autorizacion: 'a_distancia', autorizacion_id: viva().id } });

    // 4 paletas de $7.50 = $30.00: se cancela.
    await teclear('4*10001');
    await tecla('Delete', { ctrlKey: true }); await tecla('4'); await tecla('F9');
    expect(viva()).toMatchObject({ acto: 'cancelar', detalle: { monto: 30, de_espera: false, renglones: ['4 PZA PALETA FRESA · $30.00'] } });
    expect(viva().detalle.motivo).toBeTruthy(); expect(viva().detalle.folio).toBeTruthy();
    await contesta('autorizada');
    expect(ultimo('ticket_cancelado')).toMatchObject({ authorized_by: 'IVETTE', payload: { total_con_impuestos: 30, autorizacion: 'a_distancia', autorizacion_id: viva().id } });

    // 10 paletas = $75.00, cobradas exactas. Al corte: $575.
    await teclear('10*10001'); await teclear('75', 'F12');
    await vi.waitFor(async () => { await pinta(1); expect(ultimo('ticket_cerrado')).toBeDefined(); });
    await espera(1100);
    await tecla('F7'); await contar({ 500: 1, 50: 1, 20: 1, 5: 1 }); await tecla('F9');
    expect(viva()).toMatchObject({ acto: 'corte', detalle: { monto: 575 } });
    expect(viva().detalle.motivo).toContain('Turno de ANA');
    await contesta('autorizada');
    expect(ultimo('corte')).toMatchObject({ authorized_by: 'IVETTE', payload: { contado: 575, esperado: 575, autorizacion: 'a_distancia' } });
    expect(actos().at(-1)?.kind).toBe('turno_cerrado');
    expect(solicitudes.map((s) => s.estado)).toEqual(['autorizada', 'autorizada', 'autorizada']);
  }, 30_000);

  it('quitar piezas pide sólo lo que sale; devolver, el ticket con su importe', async () => {
    await turnoConPin();
    await teclear('5*10001'); await tecla('F10'); await tecla('2'); // se escaneó de más
    expect(texto()).not.toContain('Pedir a distancia');             // falta decir cuántas quedan
    await teclear('3'); await tecla('F9');
    expect(viva()).toMatchObject({ acto: 'quitar', detalle: { monto: 15, renglones: ['2 PZA PALETA FRESA · $15.00'] } });
    await contesta('autorizada');
    // Lo que se pidió es lo que queda en el libro: si no, Prevención vería «Otro importe» en un acto bien hecho.
    expect(ultimo('renglon_quitado')).toMatchObject({ authorized_by: 'IVETTE', payload: { accion: 'quitar', renglon: { importe_con_impuestos: 15 } } });
    await teclear('22.5', 'F12');
    await vi.waitFor(async () => { await pinta(1); expect(ultimo('ticket_cerrado')).toBeDefined(); });
    await espera(1100);
    await tecla('F2'); await tecla('F10'); await tecla('1'); await tecla('F9');
    expect(viva()).toMatchObject({ acto: 'devolver', detalle: { monto: 22.5 } });
    await contesta('autorizada');
    expect(ultimo('ticket_devuelto')).toMatchObject({ authorized_by: 'IVETTE', payload: { autorizacion: 'a_distancia' } });
  }, 30_000);
});

describe('[PDV.DIS] lo que no debe pasar', () => {
  it('rechazada, vencida o anulada: no se hace nada y la ventana sigue lista para el PIN', async () => {
    await turnoConPin(); await teclear('4*10001');
    await tecla('Delete', { ctrlKey: true }); await tecla('4');
    await tecla('F9'); await contesta('rechazada');
    expect(texto()).toContain('Ivette rechazó la solicitud.');
    await tecla('F9'); await contesta('vencida');
    expect(texto()).toContain('Nadie contestó en 5 minutos');
    await tecla('F9'); await tecla('Escape');
    expect(viva().estado).toBe('anulada'); expect(texto()).toContain('Solicitud anulada');
    expect(fx.componentInstance.auth()).not.toBeNull(); // Esc anuló la solicitud, no la ventana
    expect(ultimo('ticket_cancelado')).toBeUndefined();
    await teclear('482915');
    expect(ultimo('ticket_cancelado')).toMatchObject({ authorized_by: 'ROSA', payload: { autorizacion: 'pin' } }); // el control
  }, 30_000);

  it('vale lo primero que llegue: con el PIN la solicitud se anula y el acto queda una sola vez', async () => {
    await turnoConPin(); await teclear('4*10001');
    await tecla('Delete', { ctrlKey: true }); await tecla('4'); await tecla('F9');
    await teclear('482915');
    expect(viva().estado).toBe('anulada');
    viva().estado = 'autorizada'; await espera(2300); await pinta(); // la respuesta tardía no hace nada
    expect(actos().filter((e) => e.kind === 'ticket_cancelado').length).toBe(1);
    expect(ultimo('ticket_cancelado')?.authorized_by).toBe('ROSA');
  }, 30_000);

  it('si el conteo cambia después de pedir, la solicitud se anula: lo autorizado vale para ese importe', async () => {
    await entrar(); await contar({ 500: 1 }); await tecla('F9');
    const primera = viva();
    await tecla('ArrowUp'); await pinta();
    expect(primera.estado).toBe('anulada'); expect(fx.componentInstance.espera.viva()).toBeNull();
    primera.estado = 'autorizada'; await espera(2300); await pinta();
    expect(ultimo('turno_abierto')).toBeUndefined();
  }, 30_000);

  it('el retiro no se ofrece a distancia; apagada en la sucursal o sin internet, tampoco', async () => {
    await turnoConPin();
    await tecla('F8'); await contar({ 100: 1 }); await tecla('F9');
    expect(texto()).toContain('Quien recibe'); expect(texto()).not.toContain('Pedir a distancia'); expect(solicitudes).toEqual([]);
    await tecla('Escape'); await tecla('F7'); await contar({ 100: 1 });
    expect(texto()).toContain('Pedir a distancia'); // el control
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); dispatchEvent(new Event('offline')); await pinta();
    expect(texto()).not.toContain('Pedir a distancia');
    vi.restoreAllMocks(); dispatchEvent(new Event('online'));
    fx.destroy(); TestBed.resetTestingModule(); document.body.innerHTML = '';
    prendida = false; await entrar(); await tecla('F7'); await contar({ 100: 1 }); await tecla('F9');
    expect(texto()).not.toContain('Pedir a distancia'); expect(solicitudes).toEqual([]);
  }, 30_000);

  it('si la central no la recibe o no hay a quién pedirle, lo dice; al salir de la caja se anula', async () => {
    await entrar(); await contar({ 500: 1 });
    noPide = 'Ni el jefe de zona ni Dirección han registrado su teléfono.'; await tecla('F9');
    expect(texto()).toContain(noPide);
    noPide = null; caida = true; await tecla('F9');
    expect(texto()).toContain('Sin conexión con la Suite'); expect(fx.componentInstance.espera.viva()).toBeNull();
    caida = false; await tecla('F9'); expect(viva().estado).toBe('pendiente');
    fx.destroy();
    expect(viva().estado).toBe('anulada');
  }, 30_000);
});
