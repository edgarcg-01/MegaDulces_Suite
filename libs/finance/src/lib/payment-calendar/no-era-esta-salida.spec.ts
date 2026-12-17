import { claseDeCargo } from './comision-o-tarjeta';
import { motivoParaNoEraEstaSalida, nombreDeLaClase } from './no-era-esta-salida';
import type { KeplerDelPago, PagoParaRebotar } from './pago-rebotado';

/**
 * `[PGP.263]` R3 (D6). Los conceptos son la forma medida en prod el 2026-12-16 y 17 (dígitos y comercios cambiados). La clase
 * la decide la regla de R1 (`claseDeCargo`), no esta prueba: así lo que se regresa es exactamente lo que R1 ya no casa.
 */
const pagado: PagoParaRebotar = { status: 'executed', probado_por_el_banco: true, partido: false, de_contrato: false, ejercio_presupuesto: false };
const sinKepler: KeplerDelPago = { estado: 'sin_documento' };

const COMISION_08 = 'COMISION 00000000DAPLICACION DE TASAS DE DESCUENTO DE DEBITO; FAMILIA:VENTAS AL DETALLE (RETAIL)';
const GASOLINA = 'Compra - Disposicion por POS por (1000.00) mxn en GASOLINERA DE PRUEBA | Recibo # 0';
const SPEI = 'SPEI ENVIADO BANCO/0000000000 000 0000000';
const LUZ = 'COMISION FEDERAL DE ELECTRICIDAD';

describe('[PGP.263] R3 · «No era esta salida»', () => {
  it('⭐ el caso del 17-dic: pagado por una comisión de la terminal, sin X-D-26 → se regresa', () => {
    expect(claseDeCargo(COMISION_08)).toBe('comision');
    expect(motivoParaNoEraEstaSalida(pagado, claseDeCargo(COMISION_08), sinKepler)).toBeNull();
  });

  it('la compra con tarjeta (la gasolina de la caja chica) también se regresa', () => {
    expect(motivoParaNoEraEstaSalida(pagado, claseDeCargo(GASOLINA), sinKepler)).toBeNull();
  });

  it('⛔ control: un SPEI sí pudo ser su salida → se niega', () => {
    expect(claseDeCargo(SPEI)).toBeNull();
    expect(motivoParaNoEraEstaSalida(pagado, claseDeCargo(SPEI), sinKepler)).toMatch(/no es una comisión ni una compra con tarjeta/);
  });

  it('⛔ el recibo de luz («COMISION FEDERAL…») es un pago, no una comisión → se niega', () => {
    expect(motivoParaNoEraEstaSalida(pagado, claseDeCargo(LUZ), sinKepler)).toMatch(/pudo ser la suya/);
  });

  it('⛔ el cargo de un contrato SÍ se cobra como comisión → se niega', () => {
    expect(motivoParaNoEraEstaSalida({ ...pagado, de_contrato: true }, 'comision', sinKepler)).toMatch(/cargo de contrato/);
  });

  it('⛔ sólo un pago ya pagado y marcado por el banco', () => {
    expect(motivoParaNoEraEstaSalida({ ...pagado, status: 'pending' }, 'comision', sinKepler)).toMatch(/ya pagado/);
    expect(motivoParaNoEraEstaSalida({ ...pagado, probado_por_el_banco: false }, 'comision', sinKepler)).toMatch(/no lo marcó una salida del banco/);
  });

  it('⛔ lo que la Suite no sabe regresar: partido en transferencias o con partida ejercida', () => {
    expect(motivoParaNoEraEstaSalida({ ...pagado, partido: true }, 'comision', sinKepler)).toMatch(/varias transferencias/);
    expect(motivoParaNoEraEstaSalida({ ...pagado, ejercio_presupuesto: true }, 'comision', sinKepler)).toMatch(/partida/);
  });

  it('⛔ Kepler: con el X-D-26 vivo (01 0000775 y 08 0001284 de la ficha) se cancela primero allá', () => {
    expect(motivoParaNoEraEstaSalida(pagado, 'comision', { estado: 'vivo', documento: 'XD2601-0000775' })).toMatch(/Cancélalo primero en Kepler/);
    expect(motivoParaNoEraEstaSalida(pagado, 'comision', { estado: 'escribiendo' })).toMatch(/está escribiendo/);
    expect(motivoParaNoEraEstaSalida(pagado, 'comision', { estado: 'no_se_ve', documento: 'XD2601-1' })).toMatch(/no encuentra/);
    expect(motivoParaNoEraEstaSalida(pagado, 'comision', { estado: 'sin_ligar', documento: 'XD2601-2' })).toMatch(/Si sí se pagó así/);
  });

  it('con el X-D-26 ya cancelado en Kepler (el de Telmex de la ficha) → se regresa', () => {
    expect(motivoParaNoEraEstaSalida(pagado, 'tarjeta', { estado: 'cancelado', documento: 'XD2601-0024876' })).toBeNull();
  });

  it('la bitácora nombra la clase en palabras', () => {
    expect(nombreDeLaClase('comision')).toBe('una comisión del banco');
    expect(nombreDeLaClase('tarjeta')).toBe('una compra con tarjeta');
  });
});
