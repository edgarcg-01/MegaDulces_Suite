import type { DetalleDeSolicitud } from '@megadulces/contracts';
import { comoSeCalcula } from './pagos-viaje-documentos';

/**
 * [EMB.SIN-TRIPULACION] El PDF de la solicitud es lo que la persona firma (EMB.51). Su columna «Cómo se
 * calcula» dice lo mismo que la pantalla (Pagos a personas): un renglón por cerrar (o una maniobra por
 * registrar) no se pide todavía. Ya no lo marca «(Kepler)»: el chofer de ese renglón lo eligió Logística.
 * Folios, rutas y montos inventados.
 */
const d = (x: Partial<DetalleDeSolicitud>): DetalleDeSolicitud => ({
  fecha: '2026-12-20', sucursal: '06', guia: '0000107', destino: 'CLIENTE INVENTADO', rol: 'chofer', concepto: 'comision',
  codigo: '075', importe: 90, fuente: 'kepler', calculo: 'Tarifa de la ruta INVENTADA: $90.00 al chofer', ...x,
});

describe('[EMB.SIN-TRIPULACION] PDF de la solicitud: el renglón por cerrar ya no dice «(Kepler)»', () => {
  it('NEGATIVA: la comisión por cerrar dice que no se pide todavía, sin atribuírsela a Kepler', () => {
    const t = comoSeCalcula(d({}));
    expect(t).toBe('Chofer · 075 · por cerrar (no se pide todavía): Tarifa de la ruta INVENTADA: $90.00 al chofer');
    expect(t).not.toContain('Kepler');
  });

  it('NEGATIVA: la maniobra por registrar (carga) dice «por registrar», como la pantalla', () => {
    expect(comoSeCalcula(d({ rol: 'cargador', concepto: 'carga', codigo: '054', calculo: 'Su mitad de la maniobra' })))
      .toBe('Cargador · 054 · por registrar (no se pide todavía): Su mitad de la maniobra');
  });

  it('CONTROL: lo capturado (lo que sí se pide) no lleva marca', () => {
    expect(comoSeCalcula(d({ fuente: 'captura' }))).toBe('Chofer · 075: Tarifa de la ruta INVENTADA: $90.00 al chofer');
  });

  it('el texto cabe en Latin-1 (Helvetica del PDF no trae otros caracteres)', () => {
    for (const x of [d({}), d({ concepto: 'carga' }), d({ fuente: 'captura' })]) {
      expect([...comoSeCalcula(x)].every((ch) => ch.charCodeAt(0) <= 0xff)).toBe(true);
    }
  });
});
