import { webcrypto } from 'node:crypto';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deBase32 } from '@megadulces/contracts/pos/autorizacion-caja';
import { mensajeDeRespuesta, type ContenidoSolicitud, type ContestarADistancia, type SolicitudPorContestar } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { AuthService } from '../../../core/services/auth.service';
import { verificarFirmaWeb } from '../caja-libro/autorizacion-caja';
import { TelefonoAutorizaService, crearLlave } from '../caja-libro/telefono-autoriza';
import { GUARDA_TOQUE_MS, TiendaSolicitudesCajaComponent } from './tienda-solicitudes-caja.component';

/** `[PDV.DIS]` La pantalla del jefe de zona, con una llave de verdad: lo que firma tiene que ser lo que le enseñó. */
const CONTENIDO: ContenidoSolicitud = {
  v: 1, acto: 'cancelar', warehouse_code: '04', caja: 'Caja 1', cajera: 'ANA', cajera_nombre: 'Ana Ruiz', monto: 184.5, motivo: 'El cliente se arrepintió', folio: 'C1-000123',
  renglones: Array.from({ length: 8 }, (_, i) => `${i + 1} PZA PRODUCTO ${i + 1} · $10.00`), de_espera: true, renglones_de_mas: 0,
};
const solicitud = (id: string, c: Partial<ContenidoSolicitud> = {}, s: Partial<SolicitudPorContestar> = {}): SolicitudPorContestar =>
  ({ id, contenido: JSON.stringify({ ...CONTENIDO, ...c }), estado: 'pendiente', pedida_at: '2027-01-05T18:00:00.000Z', vence_en_s: 240, pedidas_hoy: 1, contesto: null, ...s });

let fx: ComponentFixture<TiendaSolicitudesCajaComponent>, publica: string, conLlave: boolean, mandadas: { url: string; b: ContestarADistancia }[];
let bandeja: { pendientes: SolicitudPorContestar[]; cerradas_hoy: SolicitudPorContestar[]; me_llegan_de: string[] }, responde: object, caida: boolean;
const texto = () => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
const boton = (t: string) => [...fx.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) => b.textContent?.includes(t)) as HTMLButtonElement;
async function pinta(n = 6) { for (let i = 0; i < n; i++) { fx.detectChanges(); await new Promise((r) => setTimeout(r)); } }

async function abrir() {
  const n = await crearLlave(); publica = n.publica;
  TestBed.configureTestingModule({
    imports: [TiendaSolicitudesCajaComponent],
    providers: [
      provideRouter([]), { provide: AuthService, useValue: { user: () => ({ username: 'ivette' }) } },
      { provide: TelefonoAutorizaService, useValue: { soportado: () => true, leer: async (u: string) => (conLlave && u === 'IVETTE' ? { username: u, nombre: 'Ivette', key_code: n.key_code, privada: n.privada, desfase_ms: 0 } : null) } },
      { provide: HttpClient, useValue: {
        get: () => (caida ? throwError(() => new HttpErrorResponse({ status: 0 })) : of({ ...bandeja, generated_at: '', data_as_of: '' })),
        post: (url: string, b: ContestarADistancia) => { mandadas.push({ url, b }); return of(responde); },
      } },
    ],
  });
  fx = TestBed.createComponent(TiendaSolicitudesCajaComponent);
  await vi.waitFor(async () => { await pinta(2); expect(fx.componentInstance.cargando()).toBe(false); });
  await pinta();
}

beforeAll(() => { if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); });
beforeEach(() => { conLlave = true; mandadas = []; caida = false; responde = { ok: true, estado: 'autorizada' }; bandeja = { pendientes: [solicitud('s1')], cerradas_hoy: [], me_llegan_de: ['04'] }; });
afterEach(() => { fx?.destroy(); TestBed.resetTestingModule(); });

describe('[PDV.DIS] Solicitudes de caja', () => {
  it('dice dónde, qué, cuánto, quién y por qué; lo largo se puede abrir completo', async () => {
    await abrir();
    for (const t of ['Cancelar el ticket', '$184.50', 'con impuestos', 'Ana Ruiz', 'Caja 1', 'C1-000123', 'El cliente se arrepintió', 'estuvo en espera', 'vence en 4:00']) expect(texto()).toContain(t);
    expect(texto()).not.toContain(' 04 '); // la sucursal, por su nombre
    expect(texto()).not.toContain('PRODUCTO 8'); boton('Ver los 8 productos').click(); await pinta();
    expect(texto()).toContain('PRODUCTO 8');
  });

  it('«Autorizar» firma esta solicitud, esta decisión y este contenido; NEGATIVA: esa firma no sirve para otra cosa', async () => {
    await abrir(); boton('Autorizar').click(); await pinta(10);
    expect(mandadas.length).toBe(1); expect(mandadas[0].url).toMatch(/\/remote-approvals\/s1\/answer$/);
    const { decision, firma } = mandadas[0].b, f = deBase32(firma)!, c = bandeja.pendientes[0].contenido;
    expect(decision).toBe('autorizar');
    expect(await verificarFirmaWeb(publica, mensajeDeRespuesta('s1', 'autorizar', c), f)).toBe(true);
    expect(await verificarFirmaWeb(publica, mensajeDeRespuesta('s1', 'rechazar', c), f)).toBe(false);
    expect(await verificarFirmaWeb(publica, mensajeDeRespuesta('s1', 'autorizar', c.replace('184.5', '18.45')), f)).toBe(false);
    expect(texto()).toContain('Autorizaste: ');
  });

  it('dos toques seguidos mandan una respuesta', async () => {
    await abrir(); const b = boton('Autorizar'); b.click(); b.click(); await pinta(10);
    expect(mandadas.length).toBe(1);
  });

  it('si otra persona contestó antes, dice quién y qué', async () => {
    responde = { ok: false, motivo: 'ya_contestada', mensaje: 'Esa solicitud ya se cerró.', contesto: { username: 'GUILLERMO', nombre: 'Guillermo' }, estado: 'rechazada' };
    await abrir(); boton('Autorizar').click(); await pinta(10);
    expect(texto()).toContain('Ya la contestó Guillermo: rechazada.');
  });

  it('al irse una tarjeta, el toque que iba para ella no cae en la de abajo', async () => {
    bandeja.pendientes = [solicitud('s1'), solicitud('s2', { acto: 'corte', monto: 9000 })];
    await abrir();
    bandeja.pendientes = [bandeja.pendientes[1]]; fx.componentInstance.alCambiarVista(); await pinta();
    boton('Autorizar').click(); await pinta(); expect(mandadas).toEqual([]);
    await new Promise((r) => setTimeout(r, GUARDA_TOQUE_MS + 20));
    boton('Autorizar').click(); await pinta(10); expect(mandadas[0].url).toContain('/s2/'); // el control
  });

  it('sin el teléfono registrado se ve pero no se contesta; una versión que no entiende, tampoco', async () => {
    conLlave = false; await abrir();
    expect(texto()).toContain('no está registrado'); expect(boton('Autorizar').disabled).toBe(true);
    fx.destroy(); TestBed.resetTestingModule();
    conLlave = true; bandeja.pendientes = [{ ...solicitud('s9'), contenido: '{"v":2}' }]; await abrir();
    expect(texto()).toContain('versión más nueva'); expect(boton('Autorizar')).toBeUndefined();
  });

  it('vacía dice de dónde le llegan, o que a esa persona no le llegan; sin red no finge estar al día', async () => {
    bandeja = { pendientes: [], cerradas_hoy: [solicitud('s0', {}, { estado: 'vencida' })], me_llegan_de: ['04'] }; await abrir();
    expect(texto()).toContain('Nadie espera tu autorización'); expect(texto()).toContain('Te llegan aquí solas las de');
    boton('Ver las cerradas de hoy (1)').click(); await pinta(); expect(texto()).toContain('Venció sin respuesta');
    caida = true; fx.componentInstance.alCambiarVista(); await pinta(); expect(texto()).toContain('Sin conexión');
    fx.destroy(); TestBed.resetTestingModule();
    caida = false; bandeja = { pendientes: [], cerradas_hoy: [], me_llegan_de: [] }; await abrir();
    expect(texto()).toContain('A ti no te llegan solicitudes');
  });
});
