import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgenteCajaService } from './agente-caja.service';

/**
 * `[PDV.AGT]` R3 — Cómo se encuentra la caja con el programa de su PC. Lo que podría romperse en silencio al reinstalar:
 *  1. el programa reinstalado no tiene llave y la caja guarda la vieja → se vuelve a emparejar sola (antes se quedaba
 *     en «sin llave» para siempre);
 *  2. control de 1: con el programa emparejado con ESTA caja, no se pide otra llave;
 *  3. el programa lo emparejó otro navegador → «sin llave», no «sin programa»;
 *  4. sin programa → «sin programa».
 */
const LLAVE = 'md-caja-agente-llave';

/** Un programa de la caja de mentira, del otro lado de `fetch`. */
class ProgramaFalso {
  llave: string | null = null;
  emparejos = 0;
  apagado = false;
  responde = true;
  fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (this.apagado) throw new TypeError('Failed to fetch');
    const ruta = new URL(url).pathname;
    const suya = (init.headers as Record<string, string> | undefined)?.['X-Caja-Llave'];
    const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status });
    if (ruta === '/v1/hola') return json(200, { version: '1.1.0', emparejado: !!this.llave, impresora: 'red 192.168.0.240:9100', responde: this.responde });
    if (ruta === '/v1/emparejar') {
      if (this.llave) return json(409, { error: 'ya_emparejado' });
      this.emparejos++;
      this.llave = 'nueva-' + this.emparejos;
      return json(200, { llave: this.llave });
    }
    if (!this.llave || suya !== this.llave) return json(401, { error: 'llave' });
    if (ruta === '/v1/estado') return json(200, { impresora: 'red', conectada: true, responde: true, byte: 0x16, byteAt: 1 });
    return json(404, {});
  });
}

describe('AgenteCajaService.detectar', () => {
  let prog: ProgramaFalso;
  let svc: AgenteCajaService;

  beforeEach(() => {
    localStorage.clear();
    prog = new ProgramaFalso();
    vi.stubGlobal('fetch', prog.fetch);
    svc = new AgenteCajaService();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('programa reinstalado (sin llave) y la caja con la llave vieja: se vuelve a emparejar y queda lista', async () => {
    localStorage.setItem(LLAVE, 'vieja');
    expect(await svc.detectar()).toBe('listo');
    expect(prog.emparejos).toBe(1);
    expect(localStorage.getItem(LLAVE)).toBe('nueva-1');
    expect(svc.version()).toBe('1.1.0');
    expect(svc.responde()).toBe(true);
  });

  it('control: con el programa emparejado con esta caja, no pide otra llave', async () => {
    prog.llave = 'mia';
    localStorage.setItem(LLAVE, 'mia');
    expect(await svc.detectar()).toBe('listo');
    expect(prog.emparejos).toBe(0);
    expect(localStorage.getItem(LLAVE)).toBe('mia');
  });

  it('el programa lo emparejó otro navegador: «sin llave», no «sin programa»', async () => {
    prog.llave = 'de-otro';
    localStorage.setItem(LLAVE, 'mia');
    expect(await svc.detectar()).toBe('sin_llave');
    expect(localStorage.getItem(LLAVE)).toBe('mia');
  });

  it('sin programa en la PC: «sin programa», y no inventa versión', async () => {
    prog.apagado = true;
    expect(await svc.detectar()).toBe('sin_programa');
    expect(svc.version()).toBeNull();
  });

  it('el saludo dice que la impresora no contesta: queda dicho para el menú', async () => {
    prog.responde = false;
    await svc.detectar();
    expect(svc.responde()).toBe(false);
  });
});
