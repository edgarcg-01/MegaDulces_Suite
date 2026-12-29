import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Acto } from './libro-caja';
import { CLAVE_USADOS, comprobarSinRed, conAutorizacion, leerLlaves, claveLlaves, sinValidar, verificarFirmaWeb, type LlavesGuardadas } from './autorizacion-caja';
import { crearLlave, firmarCodigo, nombreDelEquipo } from './telefono-autoriza';
import { textoDeQuienAutorizo } from './excepciones-caja.service';

/**
 * `[PDV.QR]` Sin red, la caja comprueba con WebCrypto de verdad el código que firma el teléfono: el bueno pasa una vez; el
 * vencido, el alterado, el de otro teléfono y el de la misma cajera no.
 */
const AHORA = Date.UTC(2026, 11, 23, 18, 0, 0);
// jsdom no trae `subtle`; el de Node es el mismo estándar que el del navegador.
beforeAll(() => { if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); });
function almacen() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}
async function escena(desfaseCaja = 0) {
  const t = await crearLlave(), alm = almacen();
  const llaves: LlavesGuardadas = {
    warehouse_code: '04', hay_pin: false, generated_at: new Date(AHORA).toISOString(), data_as_of: new Date(AHORA).toISOString(), desfase_ms: desfaseCaja,
    llaves: [{ key_code: t.key_code, public_key: t.publica, username: 'ANA', nombre: 'Ana Ruiz' }],
  };
  const codigo = (ms = AHORA) => firmarCodigo({ key_code: t.key_code, privada: t.privada, desfase_ms: 0 }, ms);
  const comprueba = (texto: string, yo = 'CAJERA', ahora = AHORA) => comprobarSinRed(texto, { llaves, yo, ahora, alm, verificar: verificarFirmaWeb });
  return { t, alm, llaves, codigo, comprueba };
}
const mensaje = (r: Awaited<ReturnType<typeof comprobarSinRed>>) => (r.ok ? 'ok' : r.mensaje);

describe('[PDV.QR] la caja comprueba el código sin red', () => {
  it('el código bueno autoriza con el nombre de quien lo firmó, y guarda el código para volver a comprobarlo', async () => {
    const e = await escena(), c = await e.codigo();
    expect(await e.comprueba(c)).toEqual({ ok: true, sello: { autorizacion: 'qr_sin_red', authorized_by: 'ANA', quien: 'autorizó Ana Ruiz', extra: { codigo_autorizacion: c } } });
    expect(mensaje(await e.comprueba(c))).toContain('ya se usó');
    expect(mensaje(await e.comprueba(await e.codigo(AHORA + 1000)))).toBe('ok');
  });

  it('NEGATIVA: vencido, alterado, de otro teléfono, de la misma persona o cortado', async () => {
    const e = await escena(), otro = await escena(), c = await e.codigo();
    expect(mensaje(await e.comprueba(c, 'CAJERA', AHORA + 61_000))).toContain('venció');
    const alterado = c.slice(0, 40) + (c[40] === 'A' ? 'B' : 'A') + c.slice(41);
    expect(mensaje(await e.comprueba(alterado))).toContain('no es válido');
    expect(mensaje(await e.comprueba(await otro.codigo()))).toContain('no está registrado');
    expect(mensaje(await e.comprueba(c, ' ana '))).toContain('la misma persona');
    expect(mensaje(await e.comprueba(c.slice(0, 80)))).toContain('no se leyó completo');
    expect(e.alm.m.has(CLAVE_USADOS)).toBe(false); // ningún rechazo gasta el código
  });

  it('el reloj de la caja atrasado cinco minutos no rechaza el código: usa la hora de la central', async () => {
    const e = await escena(300_000);
    expect(mensaje(await e.comprueba(await e.codigo(), 'CAJERA', AHORA - 300_000))).toBe('ok');
  });

  it('sin llaves bajadas lo dice y ofrece el PIN; una copia de otra sucursal o rota no se usa', async () => {
    const e = await escena(), alm = almacen();
    expect(mensaje(await comprobarSinRed(await e.codigo(), { llaves: null, yo: 'C', ahora: AHORA, alm, verificar: verificarFirmaWeb }))).toContain('PIN de respaldo');
    alm.setItem(claveLlaves('07'), JSON.stringify(e.llaves));
    expect(leerLlaves(alm, '07')).toBeNull();
    alm.setItem(claveLlaves('04'), '{roto');
    expect(leerLlaves(alm, '04')).toBeNull();
    alm.setItem(claveLlaves('04'), JSON.stringify(e.llaves));
    expect(leerLlaves(alm, '04')?.llaves.length).toBe(1);
  });

  it('el acto lleva quién y cómo, sin perder lo que ya decía', () => {
    const acto = { kind: 'renglon_quitado', actor: 'C', authorized_by: null, payload: { folio: 'P-1', autorizacion: 'pin_sin_validar' } } as unknown as Acto;
    expect(conAutorizacion(acto, { autorizacion: 'qr', authorized_by: 'ANA', quien: 'autorizó Ana', extra: { autorizacion_id: 'i' } }))
      .toMatchObject({ authorized_by: 'ANA', payload: { folio: 'P-1', autorizacion: 'qr', autorizacion_id: 'i' } });
    const s = sinValidar('sin_red');
    expect(s.ok && conAutorizacion(acto, s.sello)).toMatchObject({ authorized_by: null, payload: { autorizacion: 'pin_sin_validar', autorizacion_motivo: 'sin_red' } });
  });

  it('en Arqueos se lee quién autorizó y qué no se comprobó; lo de antes no dice nada', () => {
    expect(textoDeQuienAutorizo({ autorizo: 'Ana Ruiz', autorizacion_comprobada: 'central' })).toBe(' · autorizó Ana Ruiz');
    expect(textoDeQuienAutorizo({ autorizo: 'Ana Ruiz', autorizacion_comprobada: 'caja' })).toBe(' · autorizó Ana Ruiz (comprobado sin conexión)');
    expect(textoDeQuienAutorizo({ autorizo: null, autorizacion_comprobada: 'nadie' })).toBe(' · PIN sin comprobar');
    expect(textoDeQuienAutorizo({})).toBe('');
  });

  it('el equipo se nombra como lo conoce la persona', () => {
    expect(nombreDelEquipo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('iPhone');
    expect(nombreDelEquipo('Mozilla/5.0 (Linux; Android 14) Mobile Safari')).toBe('Teléfono Android');
    expect(nombreDelEquipo('Mozilla/5.0 (Windows NT 10.0)')).toBe('Computadora');
  });
});
