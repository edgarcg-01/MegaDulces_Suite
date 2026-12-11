import { avisoDeDatoViejo, estaPendiente, pesos, semanaEnPalabras } from './caja-de-ahorro-formato';
import type { BandejaDeSemanasHttp, SemanaEnLaBandejaHttp } from '@megadulces/contracts';

/** `[CAH.1.2]` Lo único de esta pantalla que puede estar mal sin que se vea. */
describe('[CAH.1.2] cómo se dice la semana de caja de ahorro', () => {
  describe('la semana en palabras', () => {
    it('corre de sábado a viernes dentro del mismo mes', () => {
      expect(semanaEnPalabras('2026-10-17')).toBe('Del 17 al 23 de octubre');
    });

    it('nombra los dos meses cuando cruza', () => {
      expect(semanaEnPalabras('2026-10-31')).toBe('Del 31 de octubre al 6 de noviembre');
    });

    it('nombra los dos años cuando cruza el año', () => {
      expect(semanaEnPalabras('2026-12-26')).toBe('Del 26 de diciembre de 2026 al 1 de enero de 2027');
    });

    it('no se corre por la zona horaria del equipo', () => {
      // ⛔ Con `new Date('2026-01-03')` y un equipo en México, el día se va al 2: la fecha se
      // parte a mano a propósito.
      expect(semanaEnPalabras('2026-01-03')).toBe('Del 3 al 9 de enero');
    });

    it('devuelve lo que recibe si no es una fecha', () => {
      expect(semanaEnPalabras('la semana pasada')).toBe('la semana pasada');
    });
  });

  describe('el dinero', () => {
    it('viene en centavos y se muestra en pesos', () => {
      expect(pesos('6235281')).toBe('$62,352.81');
    });

    it('un valor ilegible se dice, no se pinta en cero', () => {
      expect(pesos(null)).toBe('—');
      expect(pesos('')).toBe('—');
      expect(pesos('no es un número')).toBe('—');
    });

    it('cero es cero, no «sin dato»', () => {
      expect(pesos('0')).toBe('$0.00');
    });
  });

  describe('qué cuenta como pendiente', () => {
    const s = (estado: SemanaEnLaBandejaHttp['estado']): SemanaEnLaBandejaHttp =>
      ({ semana: '2026-10-17', personas: 1, ahorro: '0', prestamo: '0', conflictos: 0, asentados: 0, deberia: 1, estado });

    it('lo que falta por entrar', () => {
      expect(estaPendiente(s('lista'))).toBe(true);
      expect(estaPendiente(s('parcial'))).toBe(true);
    });

    it('⛔ una semana DETENIDA no es pendiente: no se puede registrar hasta que alguien la mire', () => {
      expect(estaPendiente(s('detenida'))).toBe(false);
    });

    it('lo ya registrado tampoco', () => {
      expect(estaPendiente(s('asentada'))).toBe(false);
    });
  });

  describe('⛔ el aviso de que el dato dejó de llegar', () => {
    const b = (ultima: string | null): BandejaDeSemanasHttp =>
      ({ semanas: [], desde: '2026-06-13', ultimaSemanaConDato: ultima, datoRecibidoEl: null });

    it('calla cuando el dato está al día', () => {
      expect(avisoDeDatoViejo(b('2026-12-05'), new Date(Date.UTC(2026, 11, 11)))).toBeNull();
    });

    it('calla con una semana de retraso: la nómina tarda en cerrarse', () => {
      expect(avisoDeDatoViejo(b('2026-11-28'), new Date(Date.UTC(2026, 11, 11)))).toBeNull();
    });

    it('avisa cuando lleva semanas sin llegar, y dice qué hacer', () => {
      const a = avisoDeDatoViejo(b('2026-10-17'), new Date(Date.UTC(2026, 11, 11)));
      expect(a).toContain('del 17 al 23 de octubre');
      expect(a).toContain('avisa a quien carga la nómina');
    });

    it('calla si no hay con qué medir, en vez de inventar un número', () => {
      expect(avisoDeDatoViejo(b(null))).toBeNull();
      expect(avisoDeDatoViejo(null)).toBeNull();
    });
  });
});
