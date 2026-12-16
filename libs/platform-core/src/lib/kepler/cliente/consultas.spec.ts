/**
 * `[CSU.GL.2]` Las consultas de una pantalla de Kepler. El testigo es el TAMAÑO de los turnos capturados el 2026-12-14: su
 * texto no se guardó, sus bytes sí. Un argumento de más, un nombre de columna distinto o un carácter que falte lo cambian.
 * Los folios son otros, del mismo largo.
 */
import { CODIGO_CONSULTA, comandoAbrirTablas, comandoBusqueda, comandoEjecutarConsulta, comandoProcedimiento } from './consultas';
import { escribirComandos } from './mensaje';

const bytes = (...c: Parameters<typeof escribirComandos>[0]) => escribirComandos(c).length;

describe('consultas del cliente de Kepler', () => {
  it('la lista de documentos que ofrece la ventana pesa lo que pesó: 532 bytes', () => {
    const pedir = (fechas: string) => bytes(comandoProcedimiento('k_doctosPrv', 'dat', [fechas, '04', 'CONTADO', 'U', 'D', '10', '', '', '', '', '']), comandoEjecutarConsulta());
    expect(pedir("fec:'2026-12-01'-'2026-12-31'")).toBe(532);
    expect(pedir("fec:'2026-12-1'-'2026-12-31'")).not.toBe(532);
  });

  it('el primer turno abre antes las tablas que va a leer: sus comandos pesan lo que pesaron, 708 bytes', () => {
    const turno = (...abrir: string[]) => bytes(
      ...abrir.map(comandoAbrirTablas), comandoProcedimiento('k_doctosPrv', 'dat', ["fec:'2026-12-01'-'2026-12-31'", '04', 'CONTADO', 'U', 'D', '10', '', '', '', '', '']), comandoEjecutarConsulta(),
    );
    expect(turno('m,kdmm', 'c,kdm1,z,kdpv_folio_caja')).toBe(708);
    expect(turno('m,kdmm,c,kdm1,z,kdpv_folio_caja')).not.toBe(708);
  });

  it('la búsqueda de la apertura de una caja pesa lo que pesó: 160 bytes', () => {
    expect(bytes(comandoBusqueda("cz0,z,1,0,'04','3','100',&,z1...z4"), comandoEjecutarConsulta())).toBe(160);
  });

  it('un argumento que sale de una celda viaja con el nombre de su columna; uno suelto, sin nombre', () => {
    expect(comandoProcedimiento('k_docto', 'dat0', [{ columna: 'k_folio', valor: '0000001' }, '1'])).toEqual({
      codigo: CODIGO_CONSULTA,
      nodo: {
        nombre: 'sp', valor: '',
        hijos: [['', 'k_docto'], ['', 'dat0'], ['k_folio', '0000001'], ['', '1']].map(([nombre, valor]) => ({ tipo: 'elm', nodo: { nombre, valor, hijos: [] } })),
      },
    });
  });
});
