/**
 * `[CAH.1.8]` La transferencia de una baja o de un socio en el cierre se confirma con la MISMA regla que la
 * del préstamo. Lo que esta prueba agrega: el nombre de lo que se liga en cada frase, la ventana que empieza
 * en `desdeEl` (no en una autorización que la baja no tiene) y un movimiento que ya atestigua OTRA cosa.
 */
import { claveDeBaja, claveDeCierre } from './efectivo-de-prestamo';
import { revisarLiga, revisarLigaDeTransferencia, type MovimientoParaLigar, type TransferenciaParaLigar } from './entrega-de-prestamo';

const CTA = '00000000-0000-0000-0000-0000000000c1';
const REGISTRADA = new Date('2027-02-03T16:00:00-06:00');
const ENTREGADA = new Date('2027-02-04T10:00:00-06:00');

const baja = (x: Partial<TransferenciaParaLigar> = {}): TransferenciaParaLigar => ({
  clave: claveDeBaja('BCA-2027-0001'), enPalabras: 'la baja BCA-2027-0001', entregada: true, medio: 'transferencia',
  cuentaId: CTA, importeMinor: 120_000n, desdeEl: REGISTRADA, entregadoEl: ENTREGADA, movimientoLigado: null, ...x,
});
const mov = (x: Partial<MovimientoParaLigar> = {}): MovimientoParaLigar =>
  ({ id: 'm1', cuentaId: CTA, fecha: '2027-02-04', salidaMinor: 120_000n, entradaMinor: 0n, usadoPor: null, ...x });
const razon = (t: TransferenciaParaLigar, m: MovimientoParaLigar) => {
  const r = revisarLigaDeTransferencia(t, m);
  return r.ok ? null : r;
};

describe('revisarLigaDeTransferencia', () => {
  it('liga la salida de la misma cuenta, por el mismo importe y dentro de las fechas', () => {
    expect(revisarLigaDeTransferencia(baja(), mov())).toEqual({ ok: true });
  });

  it('la ventana empieza el día que pudo salir el dinero y termina cinco días después de marcarla', () => {
    expect(razon(baja(), mov({ fecha: '2027-02-03' }))).toBeNull();
    expect(razon(baja(), mov({ fecha: '2027-02-09' }))).toBeNull();
    expect(razon(baja(), mov({ fecha: '2027-02-02' }))?.motivo).toBe('fuera_de_fechas');
    expect(razon(baja(), mov({ fecha: '2027-02-10' }))?.motivo).toBe('fuera_de_fechas');
  });

  it('sin el día desde el que pudo salir no hay ventana: no se liga', () => {
    expect(razon(baja({ desdeEl: null }), mov())?.motivo).toBe('no_entregado');
  });

  it('las frases nombran lo que se liga, con mayúscula al empezar', () => {
    expect(razon(baja({ entregada: false, entregadoEl: null }), mov())?.razon)
      .toBe('La baja BCA-2027-0001 todavía no se entrega: no hay transferencia que ligar.');
    expect(razon(baja({ medio: 'efectivo' }), mov())?.razon).toBe('La baja BCA-2027-0001 se entregó en efectivo: no se liga con el banco.');
    expect(razon(baja({ movimientoLigado: 'm0' }), mov())?.razon).toBe('La baja BCA-2027-0001 ya tiene ligado su movimiento del banco.');
    const cierre = baja({ clave: claveDeCierre('CCA-2027-0001', '0412'), enPalabras: 'lo de Ana Ruiz en el cierre CCA-2027-0001' });
    expect(razon(cierre, mov({ salidaMinor: 1n }))?.razon).toBe('El importe de ese movimiento no es el de lo de Ana Ruiz en el cierre CCA-2027-0001.');
  });

  it('⛔ un movimiento que ya atestigua otra cosa no se usa dos veces, y dice cuál', () => {
    const r = razon(baja(), mov({ usadoPor: { clave: 'PCA-2027-0009', enPalabras: 'la entrega del préstamo PCA-2027-0009' } }));
    expect(r?.motivo).toBe('movimiento_usado');
    expect(r?.razon).toBe('Ese movimiento ya es la entrega del préstamo PCA-2027-0009.');
    const envio = razon(baja(), mov({ usadoPor: { clave: 'envio:2027-01-30', enPalabras: 'el envío al fondo de la semana del 2027-01-30' } }));
    expect(envio?.motivo).toBe('movimiento_usado');
  });

  it('⛔ el importe igual no basta: otra cuenta, una entrada o un centavo de diferencia no son', () => {
    expect(razon(baja(), mov({ cuentaId: 'otra' }))?.motivo).toBe('otra_cuenta');
    expect(razon(baja(), mov({ salidaMinor: 0n, entradaMinor: 120_000n }))?.motivo).toBe('no_es_salida');
    expect(razon(baja(), mov({ salidaMinor: 120_001n }))?.motivo).toBe('importe_distinto');
  });
});

describe('revisarLiga del préstamo sigue diciendo lo mismo', () => {
  it('con el préstamo nombrado por su folio', () => {
    const p = {
      folio: 'PCA-2027-0001', estado: 'entregado', medio: 'transferencia', cuentaId: CTA, importeMinor: 500_000n,
      autorizadoEl: REGISTRADA, entregadoEl: ENTREGADA, movimientoLigado: null,
    };
    const m = { id: 'm1', cuentaId: CTA, fecha: '2027-02-04', salidaMinor: 500_000n, entradaMinor: 0n, ligadoA: 'PCA-2027-0002' };
    const r = revisarLiga(p, m);
    expect(r.ok ? null : r.razon).toBe('Ese movimiento ya es la entrega del préstamo PCA-2027-0002.');
    expect(revisarLiga(p, { ...m, ligadoA: null })).toEqual({ ok: true });
    const sin = revisarLiga({ ...p, estado: 'autorizado' }, { ...m, ligadoA: null });
    expect(sin.ok ? null : sin.razon).toBe('El préstamo PCA-2027-0001 todavía no se entrega: no hay transferencia que ligar.');
  });
});
