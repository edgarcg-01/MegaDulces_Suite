import {
  altaDesdeLaLista, avisoDeNoSocios, centavosDePesos, cuotaEnPalabras, periodoEnPalabras,
  pesosParaTeclear, porInscribirVisibles, porQueNoSePuedeCambiar, primerCampoVacio,
  queLeFaltaAlAlta, semanaCorta, siguienteNumeroDeSocio, sociosVisibles,
} from './caja-de-ahorro-padron-formato';
import type { PadronDelFondoHttp, PorInscribirHttp, SocioHttp } from '@megadulces/contracts';

/** Un socio con lo mínimo; cada caso cambia sólo lo que mira. */
function socio(p: Partial<SocioHttp> = {}): SocioHttp {
  return {
    employeeCode: 'E100', nombre: 'Ana Ruiz', memberNo: 7, joinedOn: '2026-01-03',
    leftOn: null, leftReason: null, estado: 'activo', motivoDelEstado: null,
    cuotaMinor: '50000', cuotaDesde: '2026-01-03', autoridad: 'Dirección', ...p,
  };
}
const padron = (p: Partial<PadronDelFondoHttp> = {}): PadronDelFondoHttp => ({
  socios: [], activos: 0, suspendidos: 0, dadosDeBaja: 0, descuentanSinSerSocios: 0,
  ventana: null, porInscribir: [], ...p,
});
/** Una persona por inscribir; cada caso cambia sólo lo que mira. */
function pendiente(p: Partial<PorInscribirHttp> = {}): PorInscribirHttp {
  return { employeeCode: '1200', nombre: 'Rosa Gil', ultimaSemana: '2026-12-11', ultimoDescuentoMinor: '20000', ...p };
}
const NOVIEMBRE_DICIEMBRE = { desde: '2026-11-14', hasta: '2026-12-11' };
const cuatro = [pendiente({ employeeCode: '1' }), pendiente({ employeeCode: '2' }),
  pendiente({ employeeCode: '3' }), pendiente({ employeeCode: '4' })];

describe('[CAH.1.0a-d] el padrón de la caja de ahorro, en pantalla', () => {
  describe('el aviso de quien descuenta sin estar inscrito', () => {
    it('no dice nada cuando no hay ninguna: un aviso que siempre está no se lee', () => {
      expect(avisoDeNoSocios(padron({ ventana: NOVIEMBRE_DICIEMBRE }))).toBeNull();
      expect(avisoDeNoSocios(null)).toBeNull();
    });
    it('dice cuántas son, de qué periodo y qué hacer', () => {
      expect(avisoDeNoSocios(padron({ ventana: NOVIEMBRE_DICIEMBRE, porInscribir: cuatro, descuentanSinSerSocios: 4 })))
        .toBe('A 4 personas se les descontó caja de ahorro entre el 14 de noviembre y el 11 de diciembre, y no están inscritas. Inscríbelas antes de registrar la semana.');
    });
    it('habla en singular cuando es una sola', () => {
      expect(avisoDeNoSocios(padron({ ventana: NOVIEMBRE_DICIEMBRE, porInscribir: [pendiente()] })))
        .toContain('A 1 persona se le descontó caja de ahorro entre el 14 de noviembre');
    });
    it('⛔ cuenta a quien está en la lista, no un número aparte que pueda decir otra cosa', () => {
      expect(avisoDeNoSocios(padron({ ventana: NOVIEMBRE_DICIEMBRE, porInscribir: cuatro, descuentanSinSerSocios: 500 })))
        .toContain('A 4 personas');
    });
  });

  describe('el periodo del aviso', () => {
    it('sin año cuando las dos puntas son del mismo', () => {
      expect(periodoEnPalabras(NOVIEMBRE_DICIEMBRE)).toBe('entre el 14 de noviembre y el 11 de diciembre');
    });
    it('con año en las dos puntas cuando cruza de año', () => {
      expect(periodoEnPalabras({ desde: '2026-12-19', hasta: '2027-01-15' }))
        .toBe('entre el 19 de diciembre de 2026 y el 15 de enero de 2027');
    });
    it('la semana de la fila, corta y sin correrse un día por la zona', () => {
      expect(semanaCorta('2026-12-01')).toBe('1 dic');
      expect(semanaCorta('2027-01-31')).toBe('31 ene');
    });
  });

  describe('la lista por inscribir', () => {
    const lista = [pendiente({ employeeCode: '12', nombre: 'Luz Vera' }), pendiente({ employeeCode: '1', nombre: 'Rosa Gil' })];
    it('sin búsqueda, todas', () => {
      expect(porInscribirVisibles(padron({ porInscribir: lista }), '  ')).toHaveLength(2);
    });
    it('busca por nombre por parte', () => {
      expect(porInscribirVisibles(padron({ porInscribir: lista }), 'VERA').map((f) => f.employeeCode)).toEqual(['12']);
    });
    it('⛔ la clave se busca exacta: «1» no trae a la 12', () => {
      expect(porInscribirVisibles(padron({ porInscribir: lista }), '1').map((f) => f.employeeCode)).toEqual(['1']);
    });
    it('sin padrón, vacía', () => {
      expect(porInscribirVisibles(null, '')).toEqual([]);
    });
  });

  describe('el alta que se propone desde la lista', () => {
    const vacio = { desde: '', autoridad: '' };
    it('trae la clave y, como cuota, su último descuento', () => {
      const a = altaDesdeLaLista(pendiente({ employeeCode: '1200', ultimoDescuentoMinor: '20000' }), [], vacio);
      expect(a.empleado).toBe('1200');
      expect(a.cuota).toBe('200.00');
    });
    it('propone el número siguiente, contando las bajas', () => {
      const salido = socio({ memberNo: 40, leftOn: '2026-05-01', estado: null });
      expect(altaDesdeLaLista(pendiente(), [socio({ memberNo: 5 }), salido], vacio).memberNo).toBe(41);
    });
    it('⛔ en la primera alta NO inventa la fecha ni quién lo autorizó', () => {
      const a = altaDesdeLaLista(pendiente(), [], vacio);
      expect(a.desde).toBe('');
      expect(a.autoridad).toBe('');
    });
    it('repite la fecha y la autoridad de la alta anterior de la sesión', () => {
      const a = altaDesdeLaLista(pendiente(), [], { desde: '2026-12-15', autoridad: 'Acuerdo del fondo' });
      expect(a.desde).toBe('2026-12-15');
      expect(a.autoridad).toBe('Acuerdo del fondo');
    });
    it('sin importe legible, la cuota queda vacía: no se propone un cero', () => {
      expect(altaDesdeLaLista(pendiente({ ultimoDescuentoMinor: null }), [], vacio).cuota).toBe('');
    });
    it('lo propuesto es justo lo que se guarda: la cuota vuelve a los mismos centavos', () => {
      for (const c of ['1', '5', '99', '100', '20050', '123456789']) {
        expect(centavosDePesos(pesosParaTeclear(c))).toBe(c);
      }
    });
  });

  describe('a dónde va el foco al abrir el alta', () => {
    const lleno = { empleado: '1200', memberNo: 3, desde: '2026-12-15', cuota: '200.00', autoridad: 'Fondo' };
    it('desde la lista, la primera vez: a la fecha, que es lo primero que falta', () => {
      expect(primerCampoVacio({ ...lleno, desde: '', autoridad: '' })).toBe('pd-desde');
    });
    it('sin persona: a la clave', () => {
      expect(primerCampoVacio({ ...lleno, empleado: ' ' })).toBe('pd-emp');
    });
    it('con todo puesto: al botón, para que baste Enter', () => {
      expect(primerCampoVacio(lleno)).toBe('pd-inscribir');
    });
  });

  describe('el número que se propone para el alta', () => {
    it('es el más alto más uno', () => {
      expect(siguienteNumeroDeSocio([socio({ memberNo: 3 }), socio({ memberNo: 11 })])).toBe(12);
    });
    it('⛔ CUENTA a los dados de baja: su número NO se reutiliza', () => {
      const salido = socio({ memberNo: 40, leftOn: '2026-05-01', leftReason: 'renuncia', estado: null });
      expect(siguienteNumeroDeSocio([socio({ memberNo: 5 }), salido])).toBe(41);
    });
    it('empieza en 1 cuando el padrón está vacío', () => {
      expect(siguienteNumeroDeSocio([])).toBe(1);
    });
  });

  describe('qué socios se ven', () => {
    const activa = socio({ employeeCode: 'E1', nombre: 'Zoe Mora', memberNo: 1 });
    const suspendida = socio({ employeeCode: 'E2', nombre: 'Beto Ríos', memberNo: 2, estado: 'suspendido', motivoDelEstado: 'incapacidad' });
    const baja = socio({ employeeCode: 'E3', nombre: 'Ana Paz', memberNo: 3, leftOn: '2026-03-01', leftReason: 'renuncia', estado: null });

    it('las bajas no se ven si no se piden: son historia, no trabajo', () => {
      expect(sociosVisibles([activa, baja], false, '').map((s) => s.employeeCode)).toEqual(['E1']);
    });
    it('quien pide atención va primero, y el resto por nombre', () => {
      const orden = sociosVisibles([activa, suspendida], false, '').map((s) => s.nombre);
      expect(orden).toEqual(['Beto Ríos', 'Zoe Mora']);
    });
    it('al pedir las bajas, quedan al final', () => {
      const orden = sociosVisibles([baja, activa, suspendida], true, '').map((s) => s.nombre);
      expect(orden).toEqual(['Beto Ríos', 'Zoe Mora', 'Ana Paz']);
    });
    it('busca por nombre sin importar acentos de mayúscula ni el orden de las palabras del rótulo', () => {
      expect(sociosVisibles([activa, suspendida], false, 'ZOE').map((s) => s.nombre)).toEqual(['Zoe Mora']);
    });
    it('busca por número de socio exacto, no por parecido', () => {
      const n12 = socio({ employeeCode: 'E12', nombre: 'Luz Vera', memberNo: 12 });
      expect(sociosVisibles([activa, n12], false, '1').map((s) => s.memberNo)).toEqual([1]);
    });
    it('busca por la clave de la persona', () => {
      expect(sociosVisibles([activa, suspendida], false, 'e2').map((s) => s.employeeCode)).toEqual(['E2']);
    });
    it('no muta la lista que recibe', () => {
      const lista = [activa, suspendida];
      sociosVisibles(lista, false, '');
      expect(lista.map((s) => s.nombre)).toEqual(['Zoe Mora', 'Beto Ríos']);
    });
  });

  describe('qué le falta al alta', () => {
    const alta = { empleado: 'E9', memberNo: 5, desde: '2026-01-03', cuota: '500', autoridad: 'Dirección' };
    it('no le falta nada cuando está completa', () => {
      expect(queLeFaltaAlAlta(alta)).toBeNull();
    });
    it('nombra UNA sola cosa, la primera que falta', () => {
      expect(queLeFaltaAlAlta({ ...alta, empleado: '  ', autoridad: '' })).toBe('Elige a la persona.');
    });
    it('pide el número de socio cuando no hay', () => {
      expect(queLeFaltaAlAlta({ ...alta, memberNo: null })).toBe('Escribe el número de socio.');
    });
    it('⛔ una cuota de cero NO es una cuota', () => {
      expect(queLeFaltaAlAlta({ ...alta, cuota: '0' })).toBe('Escribe la cuota semanal.');
    });
    it('pide quién lo autorizó: es la última, y se exige igual', () => {
      expect(queLeFaltaAlAlta({ ...alta, autoridad: '   ' })).toBe('Escribe quién lo autorizó.');
    });
  });

  describe('los pesos tecleados se vuelven centavos', () => {
    it('acepta lo que sale de copiar una celda', () => {
      expect(centavosDePesos('$1,250.00')).toBe('125000');
      expect(centavosDePesos(' 500 ')).toBe('50000');
    });
    it('completa los centavos que faltan', () => {
      expect(centavosDePesos('500.5')).toBe('50050');
    });
    it('rechaza lo que no es un importe', () => {
      expect(centavosDePesos('quinientos')).toBeNull();
      expect(centavosDePesos('')).toBeNull();
      expect(centavosDePesos('-500')).toBeNull();
      expect(centavosDePesos('500.555')).toBeNull();
    });
    it('rechaza el cero, en todas sus formas', () => {
      expect(centavosDePesos('0')).toBeNull();
      expect(centavosDePesos('0.00')).toBeNull();
    });
  });

  describe('la cuota de la fila', () => {
    it('dice que es por semana', () => {
      expect(cuotaEnPalabras(socio({ cuotaMinor: '50000' }))).toBe('$500.00 por semana');
    });
    it('sin cuota dictada, una raya: no un cero', () => {
      expect(cuotaEnPalabras(socio({ cuotaMinor: null }))).toBe('—');
    });
  });

  describe('por qué no se puede cambiar una fila', () => {
    it('sin la llave, se dice en vez de mostrar un botón muerto', () => {
      expect(porQueNoSePuedeCambiar(socio(), false)).toBe('No tienes permiso para cambiar el padrón.');
    });
    it('a quien ya salió no se le cambia nada', () => {
      expect(porQueNoSePuedeCambiar(socio({ leftOn: '2026-05-01' }), true)).toBe('Ya está dado de baja.');
    });
    it('con la llave y la membresía abierta, se puede', () => {
      expect(porQueNoSePuedeCambiar(socio(), true)).toBeNull();
    });
  });
});
