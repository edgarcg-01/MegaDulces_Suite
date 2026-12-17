import { normalizaFolio, validarFolioImss } from './folio-imss';

describe('[NE.4.3] validarFolioImss — el folio del IMSS de una incapacidad', () => {
  it('acepta la forma que llega del papel y la deja como la guarda NomiPAQ', () => {
    expect(normalizaFolio(' ab-123 456 ')).toBe('AB123456');
    expect(validarFolioImss('incapacidad', 'ab-123 456', 'inicial')).toEqual({ ok: true, folio: 'AB123456', caso: 'inicial' });
    expect(validarFolioImss('maternidad', 'XY000001', 'subsecuente')).toEqual({ ok: true, folio: 'XY000001', caso: 'subsecuente' });
  });

  it('vacío es válido: el folio puede llegar después', () => {
    expect(validarFolioImss('incapacidad', '', undefined)).toEqual({ ok: true, folio: null, caso: null });
    expect(validarFolioImss('vacaciones', null, null)).toEqual({ ok: true, folio: null, caso: null });
  });

  it('⛔ no adivina: lo que no son dos letras y seis números se rechaza', () => {
    for (const malo of ['AB12345', 'AB1234567', '12345678', 'A1234567', 'ABC12345']) {
      expect(validarFolioImss('incapacidad', malo, 'inicial').ok).toBe(false);
    }
  });

  it('⛔ con folio pide el caso, y sin folio no acepta un caso suelto', () => {
    expect(validarFolioImss('incapacidad', 'AB123456', '')).toMatchObject({ ok: false, error: expect.stringMatching(/inicial/) });
    expect(validarFolioImss('incapacidad', '', 'inicial').ok).toBe(false);
    expect(validarFolioImss('incapacidad', 'AB123456', 'recaida').ok).toBe(false);
  });

  it('⛔ no va en un tipo que no es incapacidad', () => {
    expect(validarFolioImss('vacaciones', 'AB123456', 'inicial')).toMatchObject({ ok: false, error: expect.stringMatching(/sólo va/) });
  });
});
