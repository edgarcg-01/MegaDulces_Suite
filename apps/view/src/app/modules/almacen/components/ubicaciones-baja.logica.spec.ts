import { describe, expect, it } from 'vitest';
import {
  avisoDeLaBaja, contarElAlta, contarLaBaja, cuerpo, fraseDeLaCuenta, fraseDelAlta, loQueSeBorra,
  nombreDelAlcance, porQueNoSePuede, porQueNoSePuedeAlta,
} from './ubicaciones-baja.logica';

describe('[UB.VN.9] la cuenta por delante de una baja', () => {
  it('cuenta las que caen, las que traen producto y las que YA estaban de baja', () => {
    expect(contarLaBaja([
      { code: 'TA011', estado: 'activa', productos: 3 },
      { code: 'TA012', estado: 'activa', productos: 0 },
      { code: 'TA013', estado: 'bloqueada', productos: 2 },
      { code: 'TA014', estado: 'baja', productos: 9 },
    ])).toEqual({ caen: 3, conProducto: 2, productos: 5, yaDeBaja: 1 });
  });

  it('⛔ una ubicación YA de baja no cuenta ni sus productos: si contara, la frase prometería perder lo que ya se perdió', () => {
    expect(contarLaBaja([{ code: 'TA011', estado: 'baja', productos: 50 }]))
      .toEqual({ caen: 0, conProducto: 0, productos: 0, yaDeBaja: 1 });
  });

  it('la frase dice lo que se pierde ANTES de confirmar, y que deshacer no lo devuelve', () => {
    const c = contarLaBaja([{ code: 'TA011', estado: 'activa', productos: 3 }, { code: 'TA012', estado: 'activa', productos: 0 }]);
    const f = fraseDeLaCuenta(c, 'el rack TA01');
    expect(f).toContain('Se dan de baja 2 ubicaciones de el rack TA01');
    expect(f).toContain('1 tiene producto asignado');
    expect(f).toContain('3 productos se quedan sin lugar');
    expect(f).toContain('deshacer NO los devuelve');
  });

  it('sin producto asignado la frase NO amenaza con perder nada', () => {
    const f = fraseDeLaCuenta(contarLaBaja([{ code: 'TA011', estado: 'activa', productos: 0 }]), 'TA011');
    expect(f).toBe('Se dan de baja 1 ubicación de TA011. Ninguna tiene producto asignado.');
    expect(f).not.toContain('deshacer');
  });

  it('si todo ya estaba de baja, lo dice y no ofrece nada', () => {
    const c = contarLaBaja([{ code: 'TA011', estado: 'baja' }, { code: 'TA012', estado: 'baja' }]);
    expect(fraseDeLaCuenta(c, 'el rack TA01')).toContain('las 2 ubicaciones ya están de baja');
    expect(porQueNoSePuede(c, 'un motivo largo')).toBe('No hay ninguna ubicación que dar de baja.');
  });
});

describe('[UB.VN.9] cuándo se puede confirmar', () => {
  const c = contarLaBaja([{ code: 'TA011', estado: 'activa', productos: 0 }]);
  it('⛔ sin motivo no, y con motivo corto dice CUÁNTOS faltan', () => {
    expect(porQueNoSePuede(c, '')).toBe('Escribe por qué se dan de baja.');
    expect(porQueNoSePuede(c, '   ')).toBe('Escribe por qué se dan de baja.');
    expect(porQueNoSePuede(c, 'corto')).toBe('El motivo es muy corto: faltan 3 caracteres.');
  });
  it('⛔ el tope también se dice, por cuántos se pasa', () => {
    expect(porQueNoSePuede(c, 'x'.repeat(201))).toBe('El motivo se pasa por 1 caracteres.');
  });
  it('con motivo suficiente, sí', () => {
    expect(porQueNoSePuede(c, 'No existe en el piso')).toBeNull();
    expect(porQueNoSePuede(c, 'x'.repeat(8))).toBeNull();
  });
});

describe('[UB.VN.9] el alcance y lo que se manda', () => {
  it('se nombra como lo lee la persona, nunca por id', () => {
    expect(nombreDelAlcance({ tipo: 'pasillo', pasillo: 'TA' })).toBe('el pasillo TA');
    expect(nombreDelAlcance({ tipo: 'rack', rack: 'TA01' })).toBe('el rack TA01');
    expect(nombreDelAlcance({ tipo: 'niveles', binIds: ['u1'], codes: ['TA011'] })).toBe('TA011');
    expect(nombreDelAlcance({ tipo: 'niveles', binIds: ['u1', 'u2'], codes: ['TA011', 'TA012'] })).toBe('2 ubicaciones');
  });

  it('la baja manda motivo y confirmo; UNA sola forma de alcance, nunca mezcladas', () => {
    expect(cuerpo('w1', { tipo: 'rack', rack: 'TA01' }, 'baja', '  No existe en el piso  '))
      .toEqual({ warehouse_id: 'w1', estado: 'baja', motivo: 'No existe en el piso', confirmo: true, racks: ['TA01'] });
    expect(cuerpo('w1', { tipo: 'pasillo', pasillo: 'TA' }, 'baja', 'No existe en el piso'))
      .toEqual({ warehouse_id: 'w1', estado: 'baja', motivo: 'No existe en el piso', confirmo: true, pasillos: ['TA'] });
    expect(cuerpo('w1', { tipo: 'niveles', binIds: ['u1', 'u2'], codes: ['TA011', 'TA012'] }, 'baja', 'No existe en el piso'))
      .toEqual({ warehouse_id: 'w1', estado: 'baja', motivo: 'No existe en el piso', confirmo: true, bin_ids: ['u1', 'u2'] });
  });

  it('⛔ volver a dar de alta NO manda motivo ni confirmo: la baja es la que se confirma, no el alta', () => {
    expect(cuerpo('w1', { tipo: 'rack', rack: 'TA01' }, 'activa'))
      .toEqual({ warehouse_id: 'w1', estado: 'activa', racks: ['TA01'] });
  });
});

describe('[UB.VN.9] el aviso de después, y lo que su botón promete', () => {
  it('⛔ el botón NO se llama «Deshacer»: devuelve el lugar y no el contenido, y lo dice', () => {
    const a = avisoDeLaBaja({ cambiadas: 24, asignaciones_quitadas: 3 }, 'el rack TA01');
    expect(a.titulo).toBe('24 ubicaciones de baja');
    expect(a.accion).toBe('Volver a darlas de alta');
    expect(a.accion).not.toContain('Deshacer');
    expect(a.detalle).toContain('3 productos se quedaron sin lugar');
    expect(a.detalle).toContain('NO los devuelve');
  });

  it('sin asignaciones quitadas, el aviso no habla de productos', () => {
    const a = avisoDeLaBaja({ cambiadas: 1, asignaciones_quitadas: 0 }, 'TA011');
    expect(a.titulo).toBe('1 ubicación de baja');
    expect(a.detalle).toBe('TA011. No había producto asignado.');
  });

  it('si no cambió nada, no se ofrece volver a dar de alta', () => {
    expect(avisoDeLaBaja({ cambiadas: 0, asignaciones_quitadas: 0 }, 'TA011').accion).toBeNull();
  });
});

describe('[UB.VN.12] la cuenta por delante de un ALTA', () => {
  it('cuenta las que suben, las que ya estaban activas y junta los motivos distintos', () => {
    expect(contarElAlta([
      { code: 'TH011', estado: 'baja', motivo_estado: 'MAL UBICADO' },
      { code: 'TH012', estado: 'baja', motivo_estado: 'MAL UBICADO' },
      { code: 'TH021', estado: 'baja', motivo_estado: 'porque no existe esta ubicación' },
      { code: 'TH031', estado: 'activa', motivo_estado: null },
    ])).toEqual({ suben: 3, yaActivas: 1, motivos: ['MAL UBICADO', 'porque no existe esta ubicación'] });
  });

  it('⛔ una BLOQUEADA no sube: sólo la baja se reactiva, y contarla prometería un cambio que no ocurre', () => {
    expect(contarElAlta([{ code: 'TA011', estado: 'bloqueada', motivo_estado: 'se cayó el anaquel' }]))
      .toEqual({ suben: 0, yaActivas: 1, motivos: [] });
  });

  it('un motivo vacío o en blanco no entra en la lista', () => {
    expect(contarElAlta([
      { code: 'TA011', estado: 'baja', motivo_estado: '   ' },
      { code: 'TA012', estado: 'baja', motivo_estado: null },
    ]).motivos).toEqual([]);
  });

  it('la frase dice que el lugar vuelve VACÍO: lo asignado no regresa', () => {
    const f = fraseDelAlta(contarElAlta([{ code: 'TH011', estado: 'baja' }]), 'TH01');
    expect(f).toContain('1 ubicación de TH01');
    expect(f).toContain('vuelve vacío');
  });

  it('si no hay ninguna de baja, lo dice y no promete un cambio', () => {
    const c = contarElAlta([{ code: 'TA011', estado: 'activa' }]);
    expect(fraseDelAlta(c, 'TA01')).toContain('ya está');
    expect(porQueNoSePuedeAlta(c)).toBe('No hay ninguna ubicación que dar de alta.');
  });

  it('⛔ loQueSeBorra NOMBRA cada razón: el servidor la pone en null y no hay historial donde buscarla', () => {
    const t = loQueSeBorra(contarElAlta([
      { code: 'TH011', estado: 'baja', motivo_estado: 'MAL UBICADO' },
      { code: 'TH021', estado: 'baja', motivo_estado: 'porque no existe esta ubicación' },
    ]));
    expect(t).toContain('«MAL UBICADO»');
    expect(t).toContain('«porque no existe esta ubicación»');
  });

  it('⛔ y NO dice que se borra nada cuando no hay motivo escrito: sería afirmar algo falso', () => {
    expect(loQueSeBorra(contarElAlta([{ code: 'TA011', estado: 'baja', motivo_estado: null }]))).toBeNull();
  });

  it('el cuerpo del alta no manda motivo ni confirmo: el servidor los rechaza o los ignora', () => {
    expect(cuerpo('w1', { tipo: 'rack', rack: 'TH01' }, 'activa'))
      .toEqual({ warehouse_id: 'w1', estado: 'activa', racks: ['TH01'] });
  });
});
