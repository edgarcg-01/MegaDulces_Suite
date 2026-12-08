import { folioAdmiteConteo } from './conteo-folio-vivo';

describe('[ICR.PB.4] el folio que admite capturas', () => {
  it('el preconteo (open), el conteo y la revisión admiten capturas', () => {
    for (const s of ['open', 'counting', 'review']) expect(folioAdmiteConteo(s), s).toBe(true);
  });

  it('NEGATIVA: cerrado, conciliando o cancelado no admiten (sus rechazadas se descartan)', () => {
    for (const s of ['ready_to_reconcile', 'closed', 'cancelled', 'reconciled']) expect(folioAdmiteConteo(s), s).toBe(false);
  });
});
