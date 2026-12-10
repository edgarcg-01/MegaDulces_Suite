// `[CB.61]`: el motor vive aparte del servicio justo para poder ejercerlo sin cargarlo entero.
import { compileRules, classifyWith, type ClassifyRuleRow } from './classify-rules';

/**
 * `[CAH.0.0]` — **La caja de ahorro dejó de ser caja de ahorro porque el capturista le cambió el
 * código.**
 *
 * La dispersión semanal de la caja de ahorro del personal sale del banco con el número de semana
 * en el concepto (`N10 CAJA DE AHORRO RH`, `NOM 43 CAJA DE AHORRO`…). Medido en prod el
 * 2026-12-10 (`system_identifier` 7688376744939610156, sólo lectura, estado de cuenta 2026
 * completo: 68,910 movimientos):
 *
 *   · **34 movimientos** dicen «caja de ahorro», y **los 34 son salidas** — cero entradas.
 *   · Sólo **12** están en `caja_ahorro`. **21** quedaron en `nomina` y **1** en `cobranza`.
 *   · El corte no es de texto, es del **código `C`** que teclea una persona: los 12 bien
 *     clasificados traen `613` (ene–jun) y los mal clasificados traen `610` (jun–oct), `102`
 *     (8-sep) o ningún código (fines de oct). El concepto nunca cambió.
 *
 * ⚠️ **La causa es de colocación, igual que en `[CB.52.1]`.** La regla específica —`priority 150`,
 * `code ^613$` + concepto `CAJA DE AHORRO`— **exige el código**, mientras que la genérica
 * `priority 90` (`code ^610$` → `nomina`) no mira el concepto y se evalúa **sesenta puestos
 * antes**. En cuanto el código dejó de ser 613, el dinero empezó a caer en nómina sin que nada
 * se rompiera.
 *
 * ⚠️ **Y no es un error de etiqueta: la caja de ahorro carga a un PASIVO y la nómina no**
 * (`FASE_CP8_ATERRIZAJE.md`). El 65 % de ese dinero se está contabilizando por la cuenta que
 * no es.
 *
 * ⚠️ **El falso positivo que este candado cuida** es el «BONO POR AHORRO DE GASTO», que dice la
 * palabra ahorro y **no** es caja de ahorro: por eso la regla pide la frase `CAJA (DE )?AHORRO`
 * entera y no la palabra suelta.
 *
 * Las reglas de abajo son las de prod en el tramo que decide estos conceptos — no un catálogo
 * inventado para la prueba.
 */

/** La que agrega la migración `..._bank_rules_caja_de_ahorro`: por concepto, sin código. */
const REGLA_CAH: ClassifyRuleRow = {
  priority: 56,
  match_type: null,
  match_code: null,
  match_concept: 'CAJA DE AHORRO|CAJA AHORRO',
  category_code: 'caja_ahorro',
};

/** El tramo real del catálogo de prod que compite por estos conceptos. */
const REGLAS: ClassifyRuleRow[] = [
  { priority: 10, match_type: '^(TE|TI)$', match_code: null, match_concept: null, category_code: 'traspaso_entre_cuentas' },
  { priority: 50, match_type: '^ID$', match_code: null, match_concept: null, category_code: 'ingreso_devolucion' },
  { priority: 54, match_type: null, match_code: null, match_concept: '^IVA TASA DE DES', category_code: 'iva_acreditable' },
  { priority: 55, match_type: null, match_code: null, match_concept: 'TASA DE DES(C)? (CREDITO|DEBITO)', category_code: 'comision_bancaria' },
  REGLA_CAH,
  { priority: 60, match_type: '^I$', match_code: null, match_concept: 'DEV|DEVOLUC', category_code: 'ingreso_devolucion' },
  { priority: 61, match_type: '^I$', match_code: null, match_concept: null, category_code: 'cobranza' },
  { priority: 70, match_type: null, match_code: '^102$', match_concept: null, category_code: 'cobranza' },
  { priority: 90, match_type: null, match_code: '^610$', match_concept: null, category_code: 'nomina' },
  { priority: 120, match_type: null, match_code: '^621$', match_concept: null, category_code: 'gasto_admin' },
  { priority: 140, match_type: null, match_code: '^612$', match_concept: 'SUA|IMSS', category_code: 'imss_sua' },
  { priority: 142, match_type: null, match_code: '^612$', match_concept: 'CAPITAL|CREDITO|CRÉDITO|PRESTAMO|PRÉSTAMO', category_code: 'pago_credito' },
  { priority: 150, match_type: null, match_code: '^613$', match_concept: 'CAJA DE AHORRO|CAJA AHORRO', category_code: 'caja_ahorro' },
  { priority: 151, match_type: null, match_code: '^613$', match_concept: 'NOMINA|NÓMINA|\\bNOM\\b', category_code: 'nomina' },
  { priority: 881, match_type: null, match_code: '^(NOMINA|NÓMINA|NOM)\\b|^NOM ?[0-9]', match_concept: null, category_code: 'nomina' },
  { priority: 900, match_type: null, match_code: null, match_concept: 'NOMINA|NÓMINA|\\bNOM\\b|\\bNOM ?[0-9]', category_code: 'nomina' },
];

/** Conceptos textuales de prod, copiados tal cual del estado de cuenta de 2026. */
const CASOS: Array<{ nombre: string; M: string; C: string | null; concepto: string; espera: string }> = [
  {
    nombre: 'con su código 613 → caja de ahorro (los 12 que ya estaban bien siguen bien)',
    M: 'G', C: '613', concepto: 'N10 CAJA DE AHORRO RH', espera: 'caja_ahorro',
  },
  {
    nombre: 'sin número de semana, con 613 → caja de ahorro',
    M: 'G', C: '613', concepto: 'CAJA DE AHORRO3', espera: 'caja_ahorro',
  },
  {
    nombre: '⚠️ capturada con el código de NÓMINA → caja de ahorro, no nómina (13 movimientos)',
    M: 'G', C: '610', concepto: 'N17 CAJA DE AHORRO', espera: 'caja_ahorro',
  },
  {
    nombre: '⚠️ capturada con el código del DEPÓSITO → caja de ahorro, no cobranza (8-sep)',
    M: 'G', C: '102', concepto: 'NOMINA 36 CAJA DE AHORRO', espera: 'caja_ahorro',
  },
  {
    nombre: '⚠️ sin código de renglón → caja de ahorro (las últimas de octubre)',
    M: 'G', C: null, concepto: 'NOM 43 CAJA DE AHORRO', espera: 'caja_ahorro',
  },
  {
    nombre: 'la recuperación del préstamo de la caja → la misma cuenta, no un pago de crédito',
    M: 'G', C: null, concepto: 'NOM 44 PRESTAMO CAJA DE AHORRO', espera: 'caja_ahorro',
  },
  {
    nombre: 'el préstamo de la caja aunque venga con el código del crédito',
    M: 'G', C: '612', concepto: 'NOM 44 PRESTAMO CAJA DE AHORRO', espera: 'caja_ahorro',
  },
  {
    nombre: '⚠️ el BONO POR AHORRO DE GASTO NO es caja de ahorro: sigue siendo gasto',
    M: 'G', C: '621', concepto: 'BONO AHORRO DE GASTO JUL A DIC 2026', espera: 'gasto_admin',
  },
  {
    nombre: '⚠️ la nómina de verdad sigue siendo nómina',
    M: 'G', C: '610', concepto: 'NOMINA 44 SEMANA 44', espera: 'nomina',
  },
  {
    nombre: 'un cobro normal con código 102 sigue en cobranza (la regla 70 queda intacta)',
    M: 'I', C: '102', concepto: 'Deposito en Efectivo por 10,953.68 mxn | Recibo # 37070037600', espera: 'cobranza',
  },
  {
    nombre: 'el pago de capital del crédito sigue siendo pago de crédito',
    M: 'G', C: '612', concepto: 'PAGO DE CAPITAL 089386050', espera: 'pago_credito',
  },
  {
    nombre: 'el SUA sigue siendo IMSS',
    M: 'G', C: '612', concepto: 'PAGO SUA IMSS SEPTIEMBRE', espera: 'imss_sua',
  },
];

/** El concepto exacto que hoy, en prod, está clasificado como nómina. */
const CAH_CON_CODIGO_DE_NOMINA = 'N17 CAJA DE AHORRO';

describe('[CAH.0.0] la caja de ahorro la dice el concepto, no el código capturado', () => {
  const compiladas = compileRules(REGLAS);

  for (const caso of CASOS) {
    it(caso.nombre, () => {
      expect(classifyWith(compiladas, caso.M, caso.C, caso.concepto)).toBe(caso.espera);
    });
  }

  it('PRUEBA NEGATIVA: sin la regla nueva, la caja de ahorro con código 610 vuelve a caer en nómina', () => {
    const sinLaRegla = compileRules(REGLAS.filter((r) => r !== REGLA_CAH));
    expect(classifyWith(sinLaRegla, 'G', '610', CAH_CON_CODIGO_DE_NOMINA)).toBe('nomina');
  });

  it('PRUEBA NEGATIVA: sin la regla nueva, la del 8-sep vuelve a caer en cobranza', () => {
    const sinLaRegla = compileRules(REGLAS.filter((r) => r !== REGLA_CAH));
    expect(classifyWith(sinLaRegla, 'G', '102', 'NOMINA 36 CAJA DE AHORRO')).toBe('cobranza');
  });

  it('PRUEBA NEGATIVA: sin la regla nueva, la de octubre sin código vuelve a caer en nómina', () => {
    const sinLaRegla = compileRules(REGLAS.filter((r) => r !== REGLA_CAH));
    expect(classifyWith(sinLaRegla, 'G', null, 'NOM 43 CAJA DE AHORRO')).toBe('nomina');
  });

  it('PRUEBA NEGATIVA: la regla correcta colocada DEBAJO de la 90 no arregla nada, y el defecto queda invisible', () => {
    const degradada = compileRules([
      ...REGLAS.filter((r) => r !== REGLA_CAH),
      { ...REGLA_CAH, priority: 145 },
    ]);
    // Con el código de nómina sigue perdiéndose…
    expect(classifyWith(degradada, 'G', '610', CAH_CON_CODIGO_DE_NOMINA)).toBe('nomina');
    // …y con 613 funciona igual que antes: por eso mirar sólo el caso fácil no delata el defecto.
    expect(classifyWith(degradada, 'G', '613', 'N10 CAJA DE AHORRO RH')).toBe('caja_ahorro');
  });

  it('PRUEBA NEGATIVA: una regla escrita por la palabra AHORRO sola se llevaría el bono de gasto', () => {
    const anchaDeMas = compileRules([
      ...REGLAS.filter((r) => r !== REGLA_CAH),
      { ...REGLA_CAH, match_concept: 'AHORRO' },
    ]);
    expect(classifyWith(anchaDeMas, 'G', '621', 'BONO AHORRO DE GASTO JUL A DIC 2026')).toBe('caja_ahorro');
    // Con la frase entera, el bono se queda donde debe.
    expect(classifyWith(compiladas, 'G', '621', 'BONO AHORRO DE GASTO JUL A DIC 2026')).toBe('gasto_admin');
  });
});
