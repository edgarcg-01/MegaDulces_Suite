import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileRules, classifyWith, type ClassifyRuleRow } from './classify-rules';

/**
 * `[CB.133]` Tres cargos del banco que quedaban sin categoría. Las reglas son LAS DE LA MIGRACIÓN (se importan, no
 * se copian), y compiten con las reglas por concepto de prod, copiadas tal cual el 2026-12-12. La descarga sólo trae
 * el concepto: se clasifica con tipo y código vacíos, como `leerReglaDelLibro`.
 */
const req = createRequire(__filename);
const MIG = req(join(__dirname, '../../../../../database/migrations-newdb/20261212120553_bank_rules_cargos_del_banco_sin_categoria.js')) as {
  REGLAS: ClassifyRuleRow[];
};

const c = (priority: number, match_concept: string, category_code: string): ClassifyRuleRow =>
  ({ priority, match_type: null, match_code: null, match_concept, category_code });
/** Las reglas de prod que sólo miran el concepto (las únicas que alcanzan a la descarga). */
const PROD: ClassifyRuleRow[] = [
  c(54, '^IVA TASA DE DES', 'iva_acreditable'),
  c(55, 'TASA DE DES(C)? (CREDITO|DEBITO)', 'comision_bancaria'),
  c(56, 'CAJA DE AHORRO|CAJA AHORRO', 'caja_ahorro'),
  c(160, 'PAGO INTERES|INTERESES?\\b|ABONO AL? PRESTAMO|ABONO PRESTAMO', 'pago_credito'),
  c(161, '\\bTDC\\b|\\bAMEX\\b|AMERICAN EXPRESS|CONSUMOS TDC', 'compra_tarjeta'),
  c(162, 'REFRENDO', 'impuestos'),
  c(163, 'VIATICOS|VIÁTICOS|TRANSPORTE PERSONAL|TRANSPORTE DE PERSONAL|REGALOS|POSADA|\\bBONO\\b', 'gasto_admin'),
  c(164, 'COMISION|COMISIÓN|COMISIONES', 'comisiones_venta'),
  c(170, '\\bSAT\\b', 'impuestos'),
  c(171, '\\bPEAJE\\b|\\bCASETA(S)?\\b', 'gasto_admin'),
  c(172, 'QUALITAS|ASEGURAD|\\bSEGURO(S)?\\b|POLIZA DE SEGURO', 'gasto_admin'),
  c(173, 'CAJA CHICA|REPOSICION (DE )?CAJA', 'gasto_admin'),
  c(174, 'VERIFICACION (VEHIC|HUMO)|VERIFICACION AMBIENTAL', 'gasto_admin'),
  c(900, 'NOMINA|NÓMINA|\\bNOM\\b|\\bNOM ?[0-9]', 'nomina'),
  c(901, 'PAN ?AMERICANO|ARMO?STRONG|ARMORED|TRASLADO DE VALORES', 'traslado_valores'),
  c(902, '\\bSUA\\b|\\bIMSS\\b', 'imss_sua'),
  c(903, 'PAGO DE (CAPITAL|INTERES)', 'pago_credito'),
];
const con = (reglas: ClassifyRuleRow[]) => { const k = compileRules(reglas); return (x: string) => classifyWith(k, '', '', x); };
const cls = con([...PROD, ...MIG.REGLAS]);
const sinLasNuevas = con(PROD);

describe('[CB.133] cargos del banco que quedaban sin categoría', () => {
  it('CONTROL: sin las reglas nuevas, los tres textos (tal como los trae la descarga) quedan sin categoría', () => {
    expect(sinLasNuevas('COBRO AUTOMATICO RECIBO/0012345678 PREST. 0098765 1')).toBe('sin_clasificar');
    expect(sinLasNuevas('EMISION DE CHEQUERA PROTECCION DE CHEQUES CHEQUE CERTIFICADO VENTANILLA')).toBe('sin_clasificar');
    expect(sinLasNuevas('FACTURACION 1234567PENALIZACION POR BAJA FACTURACION')).toBe('sin_clasificar');
  });

  it('con las reglas: préstamo → pago_credito; chequera y penalización → comision_bancaria', () => {
    expect(cls('COBRO AUTOMATICO RECIBO/0012345678 PREST. 0098765 1')).toBe('pago_credito');
    expect(cls('EMISION DE CHEQUERA PROTECCION DE CHEQUES CHEQUE CERTIFICADO VENTANILLA')).toBe('comision_bancaria');
    expect(cls('FACTURACION 1234567PENALIZACION POR BAJA FACTURACION')).toBe('comision_bancaria');
  });

  it('⛔ lo que NO entra: el cheque certificado (su valor), la línea de crédito y los teléfonos siguen sin categoría', () => {
    expect(cls('VENTA CHEQUE CERTIFICADO')).toBe('sin_clasificar');
    expect(cls('CREDITO LIQUIDO DISP./0012345678 COBRO DEL PERIODO TASA 12.5254')).toBe('sin_clasificar');
    expect(cls('CARGO POR PAGO CONCENTRACION TELEFONOS DE ME 12345 AL RFC TME840315KT6')).toBe('sin_clasificar');
  });

  it('⛔ no pisan a las de antes: un préstamo que dice «intereses» sigue en la 160, y una comisión de venta en la 164', () => {
    expect(cls('COBRO AUTOMATICO RECIBO PREST INTERESES')).toBe('pago_credito');
    expect(cls('COMISION PENALIZACION POR BAJA FACTURACION')).toBe('comisiones_venta');
  });

  it('las tres en 175–177, sin tipo ni código, y sin chocar con una prioridad de prod', () => {
    expect(MIG.REGLAS.map((r) => r.priority)).toEqual([175, 176, 177]);
    expect(MIG.REGLAS.every((r) => r.match_type === null && r.match_code === null)).toBe(true);
    const usadas = new Set([...PROD.map((r) => r.priority), 10, 20, 30, 40, 50, 60, 61, 70, 80, 81, 82, 90, 100, 110, 120, 130, 131, 132, 133, 140, 141, 142, 143, 144, 150, 151, 880, 881, 882, 883, 890]);
    expect(MIG.REGLAS.filter((r) => usadas.has(r.priority))).toEqual([]);
  });
});
