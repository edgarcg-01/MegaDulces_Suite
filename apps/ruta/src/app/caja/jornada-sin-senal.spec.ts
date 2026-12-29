/**
 * `[RD.CAJA.4]` Un día entero sin señal, apagando el equipo en CADA punto en que escribe algo: justo antes y justo después.
 * Se cierra cuando ningún ticket se pierde ni se duplica. El valor esperado sale de la lista de ventas del caso, no del código.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mundo, prender, registrado, type Mundo } from './prueba-caja-ruta';
import type { VentaRutaService } from './venta-ruta.service';

const PZA = '7501000000011', CJA = '7501000000012', CHICLE = '7501000000028';
const CODIGO: Record<string, string> = { [PZA]: 'A1PZA', [CJA]: 'A1CJA', [CHICLE]: 'B2PZA' };
/** Cinco clientes: lo que cada uno se lleva y lo que paga, sumado a mano con el catálogo de prueba. */
const VENTAS = [
  { lleva: [PZA, PZA], total: 20 }, { lleva: [CHICLE, CJA], total: 95.5 }, { lleva: [PZA], total: 10 },
  { lleva: [CJA], total: 90, devuelve: true }, { lleva: [CHICLE, CHICLE, CHICLE], total: 16.5 },
];

/** Corta la corriente en la escritura número `en`. Desde ahí el equipo ya no escribe nada hasta que se vuelve a prender. */
class Corriente {
  escrituras = 0; muerto = false; private apagar: () => void = () => undefined; apagon = new Promise<void>((r) => { this.apagar = r; });
  constructor(private readonly en: number, private readonly despues: boolean) {}
  escribir(fn: () => void): void {
    if (this.muerto) return;
    const toca = ++this.escrituras === this.en;
    if (!toca || this.despues) fn();
    if (toca) { this.muerto = true; this.apagar(); }
  }
  prender(): void { this.muerto = false; this.apagon = new Promise<void>((r) => { this.apagar = r; }); }
}

const nunca = () => new Promise<never>(() => undefined);

function conectar(m: Mundo, c: Corriente): () => void {
  const a = m.almacen as any;
  for (const k of ['agregar', 'guardarIdentidad', 'marcar']) {
    const real = a[k].bind(a);
    a[k] = async (...x: unknown[]) => { let r: unknown; c.escribir(() => { r = real(...x); }); await r; return c.muerto ? nunca() : undefined; };
  }
  const set = vi.spyOn(Storage.prototype, 'setItem'), del = vi.spyOn(Storage.prototype, 'removeItem');
  const crudo = new Map<string, string>();
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => crudo.get(k) ?? null);
  set.mockImplementation((k, v) => c.escribir(() => crudo.set(k, String(v))));
  del.mockImplementation((k) => c.escribir(() => crudo.delete(k)));
  return () => { set.mockRestore(); del.mockRestore(); get.mockRestore(); };
}

/** Quien vende: hace el día y, si el equipo se apaga, lo prende, mira la pantalla y sigue donde se quedó. */
async function jornada(m: Mundo, c: Corriente): Promise<{ v: VentaRutaService; apagones: number }> {
  let v = await prender(m), apagones = 0;
  const hacer = async (fn: () => Promise<unknown>): Promise<boolean> => {
    const seApago = await Promise.race([c.muerto ? Promise.resolve(true) : fn().then(() => c.muerto), c.apagon.then(() => true)]);
    if (seApago) { apagones++; c.prender(); v = await prender(m); }
    return !seApago;
  };
  for (const venta of VENTAS) {
    let folio = '';
    for (let vuelta = 0; ; vuelta++) {
      if (vuelta > 20) throw new Error('quien vende no pudo terminar la venta');
      if (v.vista() === 'empezar') { await hacer(() => v.empezarDia({ '200': 2 })); continue; }
      if (v.vista() === 'cobrado') v.siguienteVenta();
      if (folio && v.tickets().some((t) => t.folio === folio)) break; // el cliente ya está cobrado
      folio = v.folio();
      const faltan = [...venta.lleva];
      for (const l of v.lineas()) for (let i = 0; i < l.cantidad; i++) {
        const k = faltan.findIndex((x) => CODIGO[x] === l.codigo + l.unidad);
        if (k < 0) throw new Error('entró un producto que el cliente no lleva'); else faltan.splice(k, 1);
      }
      if (faltan.length) { await hacer(() => v.leer(faltan[0])); continue; }
      await hacer(() => v.cobrarEfectivo(venta.total));
    }
    if (venta.devuelve) for (;;) {
      const t = v.tickets().find((x) => x.folio === folio)!;
      if (t.devuelto) break;
      v.pedirDevolver(t); await hacer(() => v.devolver('Salió dañado'));
    }
  }
  for (let i = 0; !v.corte(); i++) {
    if (i > 20) throw new Error('no se pudo entregar el corte');
    if (v.vista() === 'cobrado') v.siguienteVenta();
    if (!v.conteo()['200']) v.contar({ '200': 2, '100': 1, '20': 2, '2': 1 });
    await hacer(() => v.entregarCorte());
  }
  return { v, apagones };
}

async function revisar(m: Mundo): Promise<void> {
  const evs = await m.almacen.desdeElUltimo([]);
  const cobrados = evs.filter((e) => e.kind === 'ticket_cerrado');
  expect(cobrados.map((e) => Number(e.payload['total_con_impuestos']))).toEqual(VENTAS.map((x) => x.total));
  expect(new Set(cobrados.map((e) => e.payload['ticket_id'])).size).toBe(VENTAS.length);
  expect(new Set(cobrados.map((e) => e.payload['folio'])).size).toBe(VENTAS.length);
  expect(evs.filter((e) => e.kind === 'turno_abierto')).toHaveLength(1);
  expect(evs.filter((e) => e.kind === 'ticket_devuelto')).toHaveLength(1);
  expect(evs.filter((e) => e.kind === 'corte')).toHaveLength(1);
  expect(evs.map((e) => e.seq)).toEqual(evs.map((_, i) => i + 1));
  // Fondo 400 + ventas 232 − devuelta 90.
  expect(evs.at(-1)!.payload['esperado']).toBe(542);
}

beforeEach(() => { localStorage.clear(); });

describe('[RD.CAJA.4] jornada sin señal', () => {
  it('sin apagones, el día cuadra (y así se cuentan las escrituras)', async () => {
    const m = mundo(); m.offline.set(true); await registrado(m);
    const c = new Corriente(0, false), soltar = conectar(m, c);
    try { const r = await jornada(m, c); expect(r.apagones).toBe(0); await revisar(m); expect(c.escrituras).toBeGreaterThan(25); } finally { soltar(); }
  });

  it.each([['antes de escribir', false], ['después de escribir', true]])('apagándolo en cada escritura, %s: nada se pierde ni se duplica, y todo sube al volver la señal', async (_n, despues) => {
    let apagados = 0;
    for (let en = 1; en < 400; en++) {
      const m = mundo(); m.offline.set(true); await registrado(m);
      const c = new Corriente(en, despues), soltar = conectar(m, c);
      try {
        const { v, apagones } = await jornada(m, c).catch((e) => { throw new Error('apagón en la escritura ' + en + ': ' + e.message); });
        if (!apagones) break;
        apagados++;
        await revisar(m).catch((e) => { throw new Error('apagón en la escritura ' + en + ': ' + e.message); });
        m.offline.set(false);
        await v.respaldo.subir();
        expect(m.central.eventos.size, 'escritura ' + en).toBe((await m.almacen.desdeElUltimo([])).length);
        expect(v.respaldo.estado()).toMatchObject({ pendientes: 0, rechazados: 0 });
      } finally { soltar(); }
    }
    expect(apagados).toBeGreaterThan(25);
  }, 60_000);
});
