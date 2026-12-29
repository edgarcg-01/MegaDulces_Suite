import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mundo, prender, registrado, type Mundo } from './prueba-caja-ruta';
import { avisoDelRespaldo, causaDelFallo } from './respaldo-ruta.service';

const PZA = '7501000000011';
let m: Mundo;
beforeEach(() => { localStorage.clear(); m = mundo(); });
const locales = async () => m.almacen.desdeElUltimo([]);

describe('[RD.CAJA.4] el respaldo', () => {
  it('sin registrar vende igual, no llama a la central y lo dice', async () => {
    const v = await prender(m); await v.empezarDia({}); await v.leer(PZA); await v.cobrarEfectivo(10);
    expect(v.guardadas()).toBe(1); await v.respaldo.subir();
    expect(m.central.llamadas).toBe(0); expect(v.respaldo.aviso().texto).toContain('no está registrado');
  });
  it('registrado: cada acto sube solo, marcado de práctica, y queda «Todo respaldado»', async () => {
    await registrado(m); const v = await prender(m); await v.empezarDia({ '200': 1 }); await v.leer(PZA); await v.cobrarEfectivo(10);
    await vi.waitFor(() => expect(v.respaldo.aviso().texto).toBe('Todo respaldado'));
    expect([...m.central.eventos.values()].map((e) => e.kind)).toEqual(['turno_abierto', 'ticket_cerrado']);
    expect([...m.central.eventos.values()].every((e) => e.payload['practica'] === true)).toBe(true);
  });
  it('sin señal todo el día y al volver sube una sola vez cada acto', async () => {
    await registrado(m); m.offline.set(true); const v = await prender(m); await v.empezarDia({});
    for (let i = 0; i < 5; i++) { await v.leer(PZA); await v.cobrarEfectivo(10); v.siguienteVenta(); }
    await v.respaldo.subir(); expect(v.respaldo.aviso().texto).toContain('6 movimientos por respaldar. Se suben solos al volver la señal.');
    m.offline.set(false); window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(v.respaldo.estado().pendientes).toBe(0));
    expect(m.central.eventos.size).toBe(6);
  });
  it('si la respuesta se pierde, reenvía y no duplica', async () => {
    await registrado(m); m.central.pierde = 2; const v = await prender(m); await v.empezarDia({}); await v.leer(PZA); await v.cobrarEfectivo(10);
    await vi.waitFor(async () => { await v.respaldo.subir(); expect(v.respaldo.estado().pendientes).toBe(0); });
    expect(m.central.eventos.size).toBe((await locales()).length); expect(v.respaldo.estado().rechazados).toBe(0);
  });
  it('la sesión vencida no detiene la venta y dice qué hacer', async () => {
    await registrado(m); m.central.falla = 401; const v = await prender(m); await v.empezarDia({}); await v.leer(PZA); await v.cobrarEfectivo(10);
    await v.respaldo.subir();
    expect(v.guardadas()).toBe(1); expect(v.respaldo.aviso()).toMatchObject({ tono: 'mal' }); expect(v.respaldo.aviso().texto).toContain('sesión venció');
  });
  it('lo vendido antes de registrar el equipo también sube al registrarlo', async () => {
    m.permisos = ['STORE_POS_CAJA_REGISTRAR']; const v = await prender(m); await v.empezarDia({}); await v.leer(PZA); await v.cobrarEfectivo(10);
    expect(v.puedeRegistrar()).toBe(true);
    await v.registrarEquipo('06', '501'); expect(m.central.equipos.size).toBe(0); expect(v.aviso()?.texto).toContain('Padre Hidalgo');
    await v.registrarEquipo('01', '21'); expect(v.aviso()?.texto).toContain('Ruta 21'); expect(v.numeroDeRuta()).toBe('21');
    await vi.waitFor(() => expect(m.central.eventos.size).toBe(2)); expect(v.puedeRegistrar()).toBe(false);
  });
  it('sin el permiso no se ofrece registrar; un equipo de otra sucursal no vende', async () => {
    expect((await prender(m)).puedeRegistrar()).toBe(false);
    await registrado(m, '06'); const v = await prender(m);
    expect(v.vista()).toBe('detenida'); expect(v.motivoDetenida()).toContain('Canindo');
  });
  it('un rechazo de la central se muestra y no se tira', async () => {
    await registrado(m); m.central.equipos.forEach((e) => { e.sucursal = '06'; }); const v = await prender(m); await v.empezarDia({});
    await vi.waitFor(() => expect(v.respaldo.aviso().tono).toBe('mal'));
    expect(v.respaldo.aviso().texto).toContain('Sistemas'); expect(await locales()).toHaveLength(1);
  });
  it('la causa de un fallo', () => {
    expect([0, 504, 401, 403, 500].map((status) => causaDelFallo({ status }, true))).toEqual(['sin_red', 'sin_red', 'sin_sesion', 'sin_permiso', 'falla']);
    expect(avisoDelRespaldo({ registrada: true, pendientes: 1, rechazados: 0, causa: null, ultimo: null }).texto).toContain('1 movimiento por');
  });
});
