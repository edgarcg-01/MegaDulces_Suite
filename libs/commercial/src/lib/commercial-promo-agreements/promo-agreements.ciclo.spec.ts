import { describe, it, expect } from 'vitest';
import {
  etapaDe,
  diasEsperando,
  revisarAutorizar,
  revisarCerrar,
  revisarNoCumplio,
  revisarCancelar,
  revisarCodigo,
  revisarSubida,
  rangosSeCruzan,
  formatearFolio,
  numeroDeFolio,
  type AcuerdoEnCiclo,
  type CruceDeCodigo,
} from './promo-agreements.ciclo';

/**
 * `[MKT.35]` — Los cinco caminos del anexo (feliz, sin evidencia, «hasta agotar», cancelada,
 * cerrada que intenta reabrirse) más los bordes de fecha. Fechas fijas: la regla recibe `hoy`.
 */
const HOY = '2026-11-21';
const vig = (desde: string, hasta: string | null, status: AcuerdoEnCiclo['status'] = 'autorizado'): AcuerdoEnCiclo => ({
  status,
  vigencia_desde: desde,
  vigencia_hasta: hasta,
});

describe('[MKT.35] etapaDe — se deriva de la vigencia, sin botón', () => {
  it('borrador y las terminales salen de su estado, sin mirar fechas', () => {
    expect(etapaDe(vig('2026-11-01', '2026-11-30', 'borrador'), HOY)).toBe('borrador');
    expect(etapaDe(vig('2026-11-01', '2026-11-30', 'cerrado'), HOY)).toBe('cerrada');
    expect(etapaDe(vig('2026-11-01', '2026-11-30', 'no_cumplio'), HOY)).toBe('no_cumplio');
    expect(etapaDe(vig('2026-11-01', '2026-11-30', 'cancelado'), HOY)).toBe('cancelada');
  });

  it('autorizada: por iniciar → activa → esperando al proveedor, con los bordes incluidos', () => {
    expect(etapaDe(vig('2026-11-22', '2026-11-30'), HOY)).toBe('por_iniciar');
    expect(etapaDe(vig('2026-11-21', '2026-11-30'), HOY)).toBe('activa'); // empieza hoy
    expect(etapaDe(vig('2026-11-01', '2026-11-21'), HOY)).toBe('activa'); // termina hoy
    expect(etapaDe(vig('2026-11-01', '2026-11-20'), HOY)).toBe('esperando_proveedor');
  });

  it('el estado viejo `vigente` se lee igual que `autorizado`', () => {
    expect(etapaDe(vig('2026-11-01', '2026-11-20', 'vigente'), HOY)).toBe('esperando_proveedor');
  });

  it('«hasta agotar» (sin fecha de fin) queda activa: no se inventa un fin', () => {
    expect(etapaDe(vig('2026-01-01', null), HOY)).toBe('activa');
    expect(diasEsperando(vig('2026-01-01', null), HOY)).toBeNull();
  });

  it('la fecha llega con hora (timestamp de pg) y no se corre un día', () => {
    expect(etapaDe(vig('2026-11-01T00:00:00.000Z', '2026-11-21T00:00:00.000Z'), HOY)).toBe('activa');
  });

  it('un «hoy» mal formado truena en vez de decidir con basura', () => {
    expect(() => etapaDe(vig('2026-11-01', '2026-11-30'), '21/11/2026')).toThrow();
  });

  it('días esperando: cuenta desde el día siguiente al fin de la vigencia', () => {
    expect(diasEsperando(vig('2026-11-01', '2026-11-11'), HOY)).toBe(10);
    expect(diasEsperando(vig('2026-11-01', '2026-11-30'), HOY)).toBeNull();
  });
});

describe('[MKT.35] autorizar — no sin la aprobación del proveedor', () => {
  it('camino feliz: borrador con aprobación y canal', () => {
    expect(revisarAutorizar({ status: 'borrador', aprobaciones: 1, canales: 2 })).toEqual({ ok: true });
  });

  it('sin evidencia del proveedor → rechazo con su motivo', () => {
    const v = revisarAutorizar({ status: 'borrador', aprobaciones: 0, canales: 2 });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.codigo).toBe('sin_aprobacion');
  });

  it('sin canales → rechazo (sería una promoción que no le llega a nadie)', () => {
    const v = revisarAutorizar({ status: 'borrador', aprobaciones: 1, canales: 0 });
    expect(!v.ok && v.codigo).toBe('sin_canales');
  });

  it('ya autorizada no se autoriza otra vez (no saca un segundo folio)', () => {
    const v = revisarAutorizar({ status: 'autorizado', aprobaciones: 1, canales: 1 });
    expect(!v.ok && v.codigo).toBe('estado');
  });
});

describe('[MKT.35] cerrar — no sin la prueba de cumplimiento', () => {
  it('camino feliz: autorizada con prueba', () => {
    expect(revisarCerrar({ status: 'autorizado', cumplimientos: 1 })).toEqual({ ok: true });
    expect(revisarCerrar({ status: 'vigente', cumplimientos: 3 })).toEqual({ ok: true });
  });

  it('sin prueba → rechazo', () => {
    const v = revisarCerrar({ status: 'autorizado', cumplimientos: 0 });
    expect(!v.ok && v.codigo).toBe('sin_cumplimiento');
  });

  it('un borrador no se cierra', () => {
    const v = revisarCerrar({ status: 'borrador', cumplimientos: 1 });
    expect(!v.ok && v.codigo).toBe('estado');
  });

  it('cerrada que intenta reabrirse/cerrarse otra vez → terminada, en las tres terminales', () => {
    for (const s of ['cerrado', 'no_cumplio', 'cancelado'] as const) {
      const v = revisarCerrar({ status: s, cumplimientos: 5 });
      expect(!v.ok && v.codigo).toBe('terminada');
      expect(!revisarAutorizar({ status: s, aprobaciones: 1, canales: 1 }).ok).toBe(true);
    }
  });
});

describe('[MKT.35] no cumplió (D13) y cancelar — dos desenlaces distintos', () => {
  it('no cumplió: ya empezó y trae motivo', () => {
    expect(revisarNoCumplio({ ...vig('2026-11-01', '2026-11-10'), motivo: 'Ya no responde' }, HOY)).toEqual({ ok: true });
    expect(revisarNoCumplio({ ...vig('2026-11-01', '2026-11-30'), motivo: 'Se negó a darlo' }, HOY)).toEqual({ ok: true });
  });

  it('no cumplió sin motivo (o puro espacio) → rechazo', () => {
    const v = revisarNoCumplio({ ...vig('2026-11-01', '2026-11-10'), motivo: '   ' }, HOY);
    expect(!v.ok && v.codigo).toBe('sin_motivo');
  });

  it('no cumplió antes de empezar → se manda a cancelar', () => {
    const v = revisarNoCumplio({ ...vig('2026-12-01', '2026-12-31'), motivo: 'x' }, HOY);
    expect(!v.ok && v.codigo).toBe('no_ha_empezado');
  });

  it('motivo de más de 60 caracteres → rechazo (cabe en la columna)', () => {
    const v = revisarNoCumplio({ ...vig('2026-11-01', '2026-11-10'), motivo: 'x'.repeat(61) }, HOY);
    expect(!v.ok && v.codigo).toBe('dato_invalido');
  });

  it('cancelar: todavía no empieza y trae motivo', () => {
    expect(revisarCancelar({ ...vig('2026-12-01', '2026-12-31'), motivo: 'Se retractó' }, HOY)).toEqual({ ok: true });
  });

  it('cancelar una que ya empezó → rechazo (es cerrar o «no cumplió»)', () => {
    const v = revisarCancelar({ ...vig('2026-11-01', '2026-11-30'), motivo: 'Se retractó' }, HOY);
    expect(!v.ok && v.codigo).toBe('ya_empezo');
  });

  it('un borrador no se cancela: no tiene folio, se descarta', () => {
    const v = revisarCancelar({ ...vig('2026-12-01', '2026-12-31', 'borrador'), motivo: 'x' }, HOY);
    expect(!v.ok && v.codigo).toBe('estado');
  });
});

describe('[MKT.35] códigos de Kepler — siempre con su vigencia', () => {
  const otro = (code: string, desde: string, hasta: string | null): CruceDeCodigo => ({
    agreement_id: 'otro', folio: 'MKT-0003', code, vigencia_desde: desde, vigencia_hasta: hasta,
  });

  it('rangos: se tocan en un día → se cruzan; contiguos → no', () => {
    expect(rangosSeCruzan({ desde: '2026-11-01', hasta: '2026-11-10' }, { desde: '2026-11-10', hasta: '2026-11-20' })).toBe(true);
    expect(rangosSeCruzan({ desde: '2026-11-01', hasta: '2026-11-09' }, { desde: '2026-11-10', hasta: '2026-11-20' })).toBe(false);
    expect(rangosSeCruzan({ desde: '2026-11-01', hasta: null }, { desde: '2027-01-01', hasta: '2027-01-02' })).toBe(true);
  });

  it('mismo código en fechas que se pisan → cruce; en otras fechas → libre (se reutiliza)', () => {
    const existentes = [otro('40123', '2026-10-01', '2026-10-31'), otro('40123', '2026-11-15', '2026-11-30')];
    const r = revisarCodigo({ code: ' 40123 ', vigencia_desde: '2026-11-01', vigencia_hasta: '2026-11-20' }, { status: 'autorizado' }, existentes);
    expect(r.veredicto.ok).toBe(true);
    expect(r.cruces.map((c) => c.vigencia_desde)).toEqual(['2026-11-15']);
    expect(r.codigo?.code).toBe('40123');
  });

  it('«hasta» antes de «desde», o sin «desde» → rechazo', () => {
    expect(revisarCodigo({ code: '1', vigencia_desde: '2026-11-18', vigencia_hasta: '2026-11-13' }, { status: 'autorizado' }, []).veredicto.ok).toBe(false);
    expect(revisarCodigo({ code: '1', vigencia_desde: null, vigencia_hasta: null }, { status: 'autorizado' }, []).veredicto.ok).toBe(false);
    expect(revisarCodigo({ code: '', vigencia_desde: '2026-11-01', vigencia_hasta: null }, { status: 'autorizado' }, []).veredicto.ok).toBe(false);
  });

  it('se anota antes o después de autorizar (D5), pero no en una terminada', () => {
    expect(revisarCodigo({ code: '9', vigencia_desde: '2026-11-01', vigencia_hasta: null }, { status: 'borrador' }, []).veredicto.ok).toBe(true);
    const v = revisarCodigo({ code: '9', vigencia_desde: '2026-11-01', vigencia_hasta: null }, { status: 'cerrado' }, []).veredicto;
    expect(!v.ok && v.codigo).toBe('terminada');
  });
});

describe('[MKT.38] revisarSubida — qué archivo va a qué promoción', () => {
  it('la aprobación del proveedor entra en borrador y autorizada', () => {
    expect(revisarSubida({ status: 'borrador', kind: 'negociacion' }).ok).toBe(true);
    expect(revisarSubida({ status: 'autorizado', kind: 'negociacion' }).ok).toBe(true);
  });

  it('la prueba de cumplimiento sólo a una autorizada', () => {
    expect(revisarSubida({ status: 'autorizado', kind: 'cumplimiento' }).ok).toBe(true);
    const v = revisarSubida({ status: 'borrador', kind: 'cumplimiento' });
    expect(!v.ok && v.codigo).toBe('estado');
  });

  it('a una terminada no se le sube nada', () => {
    for (const s of ['cerrado', 'no_cumplio', 'cancelado'] as const) {
      expect(revisarSubida({ status: s, kind: 'negociacion' }).ok).toBe(false);
    }
  });
});

describe('[MKT.35] folio MKT-NNNN (D1)', () => {
  it('formato y lectura', () => {
    expect(formatearFolio(1)).toBe('MKT-0001');
    expect(formatearFolio(12345)).toBe('MKT-12345');
    expect(numeroDeFolio('MKT-0042')).toBe(42);
  });

  it('los folios viejos del contador de pedidos no cuentan', () => {
    expect(numeroDeFolio('MK-2026-0007')).toBeNull();
    expect(numeroDeFolio(null)).toBeNull();
  });

  it('cero o negativos no son folio', () => {
    expect(() => formatearFolio(0)).toThrow();
    expect(() => formatearFolio(-3)).toThrow();
  });
});
