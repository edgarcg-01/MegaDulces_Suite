import {
  avisoDeDatoViejo, estaPendiente, pesos, porQueNoFirmo, puedeFirmarse, puedePedirse,
  reversoEnUnaFrase, semanaEnPalabras,
} from './caja-de-ahorro-formato';
import type { BandejaDeSemanasHttp, ReversoDeSemanaHttp, SemanaEnLaBandejaHttp } from '@megadulces/contracts';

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

/** `[CAH.1.3]` Quién puede qué con el reverso, y cómo se dice su estado. */
describe('[CAH.1.3] deshacer: quién puede y qué se dice', () => {
  const r = (x: Partial<ReversoDeSemanaHttp> = {}): ReversoDeSemanaHttp => ({
    semana: '2026-10-17', estado: 'asentada', asientos: [],
    porPedir: 2, porAutorizar: 0, yaRevertidos: 0,
    centavosPorRevertir: '30000', centavosRevertidos: '0',
    motivo: null, pedidaPor: null, ...x,
  });

  describe('⛔⛔ quien pidió no firma: lo exige la base, no la cortesía', () => {
    const firmable = r({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 2, pedidaPor: 'ana.lopez' });

    it('la misma persona no firma lo suyo', () => {
      expect(puedeFirmarse(firmable, true, 'ana.lopez')).toBe(false);
      expect(porQueNoFirmo(firmable, true, 'ana.lopez')).toContain('otra persona');
    });

    it('ni escrita con otras mayúsculas o con espacios de más', () => {
      expect(puedeFirmarse(firmable, true, ' ANA.Lopez ')).toBe(false);
    });

    it('otra persona sí, y entonces no hay nada que explicar', () => {
      expect(puedeFirmarse(firmable, true, 'beto.ruiz')).toBe(true);
      expect(porQueNoFirmo(firmable, true, 'beto.ruiz')).toBeNull();
    });

    it('⛔ sin saber quién pidió se deja intentar: el servidor es el guardia', () => {
      expect(puedeFirmarse(r({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, pedidaPor: null }), true, 'beto.ruiz')).toBe(true);
    });

    it('⛔ a quien no tiene la llave no se le explica un acto que no es suyo', () => {
      expect(puedeFirmarse(firmable, false, 'beto.ruiz')).toBe(false);
      expect(porQueNoFirmo(firmable, false, 'ana.lopez')).toBeNull();
    });

    it('sin nada esperando firma tampoco se ofrece', () => {
      expect(puedeFirmarse(r({ porAutorizar: 0 }), true, 'beto.ruiz')).toBe(false);
      expect(puedeFirmarse(null, true, 'beto.ruiz')).toBe(false);
    });
  });

  describe('pedir', () => {
    it('se ofrece sólo con la llave y con algo que pedir', () => {
      expect(puedePedirse(r({ porPedir: 2 }), true)).toBe(true);
      expect(puedePedirse(r({ porPedir: 2 }), false)).toBe(false);
      expect(puedePedirse(r({ porPedir: 0 }), true)).toBe(false);
      expect(puedePedirse(null, true)).toBe(false);
    });
  });

  describe('⛔ la frase de cada estado dice SU universo, y no se promedia', () => {
    it('sin asentar: no hay nada que deshacer', () => {
      expect(reversoEnUnaFrase(r({ estado: 'sin_asentar' }))).toContain('no hay nada que deshacer');
    });

    it('deshecha: dice lo que YA volvió, no lo que falta', () => {
      const f = reversoEnUnaFrase(r({ estado: 'revertida', porPedir: 0, yaRevertidos: 3, centavosRevertidos: '45000', centavosPorRevertir: '0' }));
      expect(f).toContain('3 movimientos');
      expect(f).toContain('$450.00');
    });

    it('esperando firma: dice lo que falta firmar, no el total', () => {
      const f = reversoEnUnaFrase(r({ estado: 'reversa_pedida', porPedir: 0, porAutorizar: 1, centavosPorRevertir: '15000' }));
      expect(f).toContain('1 movimiento ');
      expect(f).toContain('segunda firma');
    });

    it('⛔ a medias: nombra los DOS lados, porque cualquiera solo sería falso', () => {
      const f = reversoEnUnaFrase(r({ estado: 'mixta', porPedir: 2, porAutorizar: 1, yaRevertidos: 4 }));
      expect(f).toContain('4 movimientos ya se deshicieron');
      expect(f).toContain('3 movimientos siguen');
    });

    it('un importe ilegible se declara, no se pinta en cero', () => {
      expect(reversoEnUnaFrase(r({ centavosPorRevertir: 'no es un número' }))).toContain('—');
    });

    it('sin reverso, no inventa una frase', () => {
      expect(reversoEnUnaFrase(null)).toBe('');
    });
  });
});
