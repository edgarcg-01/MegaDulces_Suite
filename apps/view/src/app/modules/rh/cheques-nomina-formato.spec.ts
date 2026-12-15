import type { HrRenglonChequeDto, HrSemanaChequesDto } from '@megadulces/contracts';
import {
  EnviosEnVuelo, aplicarRenglon, bloqueoEnPalabras, fechaEnPalabras, motivoEnPalabras, netoEnPesos,
  notaLista, ordenarRenglones, puedeConfirmarse, puedeDescartarse, puedeDeshacerse, separarLista,
  siguientePorDecidir,
} from './cheques-nomina-formato';

function renglon(p: Partial<HrRenglonChequeDto> & { employeeCode: string }): HrRenglonChequeDto {
  return {
    nombre: p.employeeCode, motivo: 'alta_reciente', motivoEnLista: null, estado: 'propuesta',
    netoCentavos: 250000, documento: 'doc', bloqueo: null, dias: 5, ...p,
  };
}

/** `[NE.3.3]` / `[PGP.172]` R1 — lo único de la pantalla de cheques que puede estar mal sin que se vea. */
describe('[NE.3.3] la lista de cheques de nómina en pantalla', () => {
  describe('el orden', () => {
    it('lo que se puede confirmar va primero, luego lo bloqueado, lo confirmado y lo descartado', () => {
      const r = ordenarRenglones([
        renglon({ employeeCode: 'D', nombre: 'Ana', estado: 'descartada' }),
        renglon({ employeeCode: 'C', nombre: 'Beto', estado: 'confirmada' }),
        renglon({ employeeCode: 'B', nombre: 'Ana', bloqueo: 'sin_recibo', netoCentavos: null }),
        renglon({ employeeCode: 'A', nombre: 'Zoe' }),
      ]);
      expect(r.map((x) => x.employeeCode)).toEqual(['A', 'B', 'C', 'D']);
    });

    it('dentro del mismo grupo, por nombre', () => {
      const r = ordenarRenglones([
        renglon({ employeeCode: '2', nombre: 'Óscar' }),
        renglon({ employeeCode: '1', nombre: 'Beatriz' }),
      ]);
      expect(r.map((x) => x.nombre)).toEqual(['Beatriz', 'Óscar']);
    });

    it('no muta la lista que recibe', () => {
      const entrada = [renglon({ employeeCode: 'B', estado: 'confirmada' }), renglon({ employeeCode: 'A' })];
      ordenarRenglones(entrada);
      expect(entrada.map((x) => x.employeeCode)).toEqual(['B', 'A']);
    });
  });

  describe('qué se puede hacer con cada renglón', () => {
    it('una propuesta con un único neto se confirma', () => {
      expect(puedeConfirmarse(renglon({ employeeCode: 'A' }))).toBe(true);
    });

    it('sin recibo o con netos distintos NO se confirma, pero sí se descarta', () => {
      for (const bloqueo of ['sin_recibo', 'recibos_distintos'] as const) {
        const r = renglon({ employeeCode: 'A', bloqueo, netoCentavos: null });
        expect(puedeConfirmarse(r)).toBe(false);
        expect(puedeDescartarse(r)).toBe(true);
      }
    });

    it('lo decidido no se vuelve a decidir: se deshace', () => {
      for (const estado of ['confirmada', 'descartada'] as const) {
        const r = renglon({ employeeCode: 'A', estado });
        expect(puedeConfirmarse(r)).toBe(false);
        expect(puedeDescartarse(r)).toBe(false);
        expect(puedeDeshacerse(r)).toBe(true);
      }
      expect(puedeDeshacerse(renglon({ employeeCode: 'A' }))).toBe(false);
    });
  });

  describe('el doble clic no manda dos veces', () => {
    it('la segunda toma de la misma llave se niega hasta que el servidor respondió', () => {
      const v = new EnviosEnVuelo();
      expect(v.tomar('1001')).toBe(true);
      expect(v.tomar('1001')).toBe(false);
      expect(v.tomar('1002')).toBe(true);           // otro renglón no espera al primero
      v.soltar('1001');
      expect(v.tomar('1001')).toBe(true);
    });
  });

  describe('el dinero', () => {
    it('el neto se dice en pesos', () => {
      expect(netoEnPesos({ netoCentavos: 123456789 })).toBe('$1,234,567.89');
    });

    it('sin neto no se pinta un cero: se dice por qué', () => {
      expect(netoEnPesos({ netoCentavos: null })).toBeNull();
      expect(bloqueoEnPalabras({ bloqueo: 'sin_recibo' })).toBe('Sin recibo timbrado esta semana');
      expect(bloqueoEnPalabras({ bloqueo: 'recibos_distintos' })).toContain('NomiPAQ');
    });
  });

  describe('después de decidir', () => {
    const semana: HrSemanaChequesDto = {
      pago: '2026-12-11', semanas: ['2026-12-11'], repo: 'r',
      renglones: [renglon({ employeeCode: 'A' }), renglon({ employeeCode: 'B', netoCentavos: 100000 })],
      resumen: { propuestas: 2, confirmadas: 0, descartadas: 0, bloqueadas: 0, confirmadoCentavos: 0 },
    };

    it('el renglón del servidor reemplaza al viejo y el resumen se recalcula', () => {
      const s = aplicarRenglon(semana, 'B', renglon({ employeeCode: 'B', netoCentavos: 100000, estado: 'confirmada' }));
      expect(s.renglones).toHaveLength(2);
      expect(s.resumen).toEqual({ propuestas: 1, confirmadas: 1, descartadas: 0, bloqueadas: 0, confirmadoCentavos: 100000 });
    });

    it('si el servidor dice que ya no sale, se quita', () => {
      expect(aplicarRenglon(semana, 'A', null).renglones.map((r) => r.employeeCode)).toEqual(['B']);
    });

    it('el foco pasa al siguiente por decidir, nunca al mismo ni a uno bloqueado', () => {
      const antes = ordenarRenglones([
        renglon({ employeeCode: 'A', nombre: 'A' }),
        renglon({ employeeCode: 'B', nombre: 'B', bloqueo: 'sin_recibo', netoCentavos: null }),
        renglon({ employeeCode: 'C', nombre: 'C' }),
      ]);
      expect(siguientePorDecidir(antes, 'A')?.employeeCode).toBe('C');
      expect(siguientePorDecidir(antes, 'C')?.employeeCode).toBe('A');
      expect(siguientePorDecidir([antes[0]], 'A')).toBeNull();
    });
  });

  describe('las palabras', () => {
    it('la fecha de pago no se corre por la zona horaria del equipo', () => {
      expect(fechaEnPalabras('2026-12-11')).toBe('viernes 11 de diciembre');
      expect(fechaEnPalabras('2026-12-11', false)).toBe('11 de diciembre');
    });

    it('el motivo dice cuántos días y hacia dónde', () => {
      expect(motivoEnPalabras(renglon({ employeeCode: 'A', dias: 12 }))).toEqual({ motivo: 'Alta reciente', detalle: 'entró 12 días antes del pago' });
      expect(motivoEnPalabras(renglon({ employeeCode: 'A', motivo: 'baja', dias: 6 })).detalle).toBe('baja 6 días después del pago');
      expect(motivoEnPalabras(renglon({ employeeCode: 'A', motivo: 'baja', dias: -1 })).detalle).toBe('baja 1 día antes del pago');
      expect(motivoEnPalabras(renglon({ employeeCode: 'A', motivo: 'en_lista', motivoEnLista: 'permanente', dias: null })))
        .toEqual({ motivo: 'En la lista', detalle: 'permanente' });
    });

    it('la nota pide al menos 4 caracteres sin contar espacios de los lados', () => {
      expect(notaLista('  ok  ')).toBe(false);
      expect(notaLista('cuenta')).toBe(true);
    });
  });

  it('la lista de RH: vigentes por nombre, las que salieron de la más reciente', () => {
    const v = (id: string, nombre: string, hasta: string | null) => ({
      id, employeeCode: id, nombre, motivo: 'permanente' as const, desde: '2026-01-01', hasta, nota: null, notaDeCierre: null,
    });
    const { vigentes, cerradas } = separarLista([
      v('1', 'Zoe', null), v('2', 'Ana', null), v('3', 'X', '2026-10-01'), v('4', 'Y', '2026-11-01'),
    ]);
    expect(vigentes.map((x) => x.nombre)).toEqual(['Ana', 'Zoe']);
    expect(cerradas.map((x) => x.id)).toEqual(['4', '3']);
  });
});
