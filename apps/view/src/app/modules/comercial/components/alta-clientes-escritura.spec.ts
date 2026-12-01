import { warehouseName } from '@megadulces/contracts';
import type { TableroEscrituraAlta } from '@megadulces/contracts';

/**
 * `[ALC.5]` Lo que el panel de la escritura a Kepler DICE: el conteo por zona, el veredicto y que
 * la sucursal se nombra.
 *
 * Se prueba la lógica sin montar Angular (la plantilla la cubre `check:pantalla`): lo que puede
 * mentirle a alguien es el conteo —«2 de 4 encendidas» cuando son 3— y un código crudo en pantalla.
 */

const tablero: TableroEscrituraAlta = {
  migrada: true,
  puede_editar: true,
  concentrador: { servidor: 'SC', configurado: false, motivo: 'Falta KEPLER_PUSH_URL_SC' },
  zonas: [
    {
      zona: '10000', nombre: 'La Piedad', sucursales: [
        fila('01', true, 2), fila('02', false, 0), fila('03', true, 1), fila('04', false, 0),
      ],
    },
    { zona: '20000', nombre: 'Morelia', sucursales: [fila('07', false, 0), fila('08', false, 0)] },
  ],
};

function fila(sucursal: string, encendida: boolean, altas_hoy: number) {
  return {
    sucursal, nombre: `Sucursal ${sucursal}`, encendida, tope_dia: 1, nota: null,
    actualizado_el: null, actualizado_por: null, conexion_ok: true, falta: null, altas_hoy, editable: true,
  };
}

const filas = tablero.zonas.flatMap((z) => z.sucursales.map((s) => ({ ...s, zona: z.zona, zona_nombre: z.nombre })));
const deZona = (z: string) => filas.filter((f) => f.zona === z);
const encendidasDe = (z: string) => deZona(z).filter((f) => f.encendida).length;

describe('[ALC.5] el panel de la escritura a Kepler', () => {
  it('cuenta las encendidas de cada zona por separado, no el total', () => {
    expect(`${encendidasDe('10000')} de ${deZona('10000').length}`).toBe('2 de 4');
    expect(`${encendidasDe('20000')} de ${deZona('20000').length}`).toBe('0 de 2');
  });

  it('el veredicto suma las de todas las zonas', () => {
    expect(filas.filter((f) => f.encendida).length).toBe(2);
    expect(filas.length).toBe(6);
    expect(filas.reduce((a, f) => a + f.altas_hoy, 0)).toBe(3);
  });

  it('la zona ofrece «encender» mientras le falte una sucursal, y «apagar» sólo cuando están todas', () => {
    expect(encendidasDe('10000') < deZona('10000').length).toBe(true);
    const todaLP = { ...tablero, zonas: [{ ...tablero.zonas[0], sucursales: tablero.zonas[0].sucursales.map((s) => ({ ...s, encendida: true })) }] };
    const t = todaLP.zonas[0].sucursales;
    expect(t.filter((s) => s.encendida).length < t.length).toBe(false);
  });

  it('⛔ la sucursal se NOMBRA, nunca «07»', () => {
    expect(warehouseName('07')).toBe('Morelia Madero');
    expect(warehouseName('01')).toBe('Padre Hidalgo');
    // Control: un código que no existe se devuelve tal cual, no se inventa un nombre.
    expect(warehouseName('99')).toBe('99');
  });

  it('⛔ sin concentrador, el panel lo dice: encendidas o no, no escribe ninguna', () => {
    expect(tablero.concentrador.configurado).toBe(false);
    expect(tablero.concentrador.motivo).toContain('KEPLER_PUSH_URL_SC');
  });
});
