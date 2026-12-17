
import { referenciaDelDepositante } from './referencia-del-depositante';

/** Formas reales de la descarga de noviembre y diciembre de 2026; las claves son inventadas. */
describe('[CSU.51] la referencia que tecleó quien depositó', () => {
  it.each([
    ['DEPOSITO EN EFECTIVO/0021314000C9024', '000C9024', 'C9024'],
    ['DEPOSITO EN EFECTIVO/0000000000C9017', '000C9017', 'C9017'],
    ['DEPOSITO EN EFECTIVO/002080900090870', '00090870', '90870'],
    ['DEPOSITO EN EFECTIVO/002131400081203', '00081203', '81203'],
    ['deposito en efectivo/0021449SELA GOM ', 'SELA GOM', 'SELA GOM'],
    ['Abono por cobranza Sucursal: 154 Referencia Númerica: Referencia Alfanúmerica: C9039 Autorización: 00849988', 'C9039', 'C9039'],
    ['Abono por cobranza Sucursal: 4376 Referencia Númerica: 90880 Referencia Alfanúmerica: 90880 Autorización: 00792659', '90880', '90880'],
  ])('%s', (concepto, campo, texto) => expect(referenciaDelDepositante(concepto)).toEqual({ campo, texto }));

  it.each([
    'DEPOSITO EN EFECTIVO/0021314', // sólo el folio del banco
    'DEPOSITO EN EFECTIVO/002131400000000', // la referencia, en ceros
    'DEPOSITO EN EFECTIVO', // Santander
    'DEPOSITO EFECTIVO PRACTIC/******4176 NOV20 19:29 PRAC 7216 FOLIO:3305',
    'Abono por cobranza Sucursal: 327 Referencia Númerica: Referencia Alfanúmerica: Autorización: 00867368', // vacía
    'Abono Interbancario Sucursal: 870 Referencia Númerica: 20261119 Referencia Alfanúmerica: PCOMP 0859 Autorización: 00005610',
    'DEP.EFECTIVO REF0 NSC20261119000000006542IDND8493', '', null,
  ])('sin referencia: %s', (concepto) => expect(referenciaDelDepositante(concepto)).toBeNull());
});
