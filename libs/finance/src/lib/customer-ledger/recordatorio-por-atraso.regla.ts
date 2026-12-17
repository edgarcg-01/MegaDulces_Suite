/**
 * `[CAU.5]` **A quién se le manda hoy el recordatorio por atraso.** La parte pura: sin base, sin correo, sin Nest.
 *
 * La política es un dato del secreto (ley 5, como el tope de CAU.1.8), y **sin ella completa no sale nada**: un
 * número que falta no se adivina. Lo que se lee:
 *  · `CAU_RECORDATORIO_<NN>=encendido` — por sucursal; la `00` (base anterior al corte, D9) nunca.
 *  · `CAU_RECORDATORIO_DIAS_VENCIDO` — días de atraso de la factura más vieja para que se mande.
 *  · `CAU_RECORDATORIO_CADA_DIAS` — días mínimos entre dos recordatorios a la misma cuenta.
 *  · `CAU_RECORDATORIO_TOPE_DIA` — cuántos como máximo en un día, en todas las sucursales.
 *  · `CAU_RECORDATORIO_HORA_DESDE` — `HH:MM` de México: antes no sale (el recálculo del día corre de madrugada).
 *  · `CAU_RECORDATORIO_ENSAYO_A` — opcional: si está, **todos** salen a ese buzón y no al cliente.
 *  · `CAU_RECORDATORIO_RESPONDER_A` — opcional: a dónde llega la respuesta del cliente.
 */

export interface PoliticaRecordatorio {
  sucursales: string[];
  diasVencido: number;
  cadaDias: number;
  topeDia: number;
  horaDesde: string;
  ensayoA: string | null;
  responderA: string | null;
}

export type LecturaPolitica = { ok: true; politica: PoliticaRecordatorio } | { ok: false; motivo: string };

const CORREO = /^[^@\s;,<>]+@[^@\s;,<>]+\.[a-z]{2,}$/i;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Las direcciones válidas de un campo de Kepler que a veces trae varias (`a@x.com; b@y.com`), sin repetir. */
export function correosDe(campo: string | null | undefined): string[] {
  const vistos = new Set<string>();
  for (const p of String(campo ?? '').split(/[;,\s]+/)) {
    const c = p.trim().toLowerCase();
    if (CORREO.test(c)) vistos.add(c);
  }
  return [...vistos];
}

const entero = (v: string | undefined, min: number): number | null => {
  const t = String(v ?? '').trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= min ? n : null;
};

export function leerPolitica(env: Record<string, string | undefined>): LecturaPolitica {
  const sucursales = Object.keys(env)
    .map((k) => /^CAU_RECORDATORIO_(\d{2})$/.exec(k))
    .filter((m): m is RegExpExecArray => !!m && m[1] !== '00' && String(env[m[0]] ?? '').trim().toLowerCase() === 'encendido')
    .map((m) => m[1])
    .sort();
  if (!sucursales.length) return { ok: false, motivo: 'apagado: ninguna sucursal tiene encendido el recordatorio' };
  const diasVencido = entero(env['CAU_RECORDATORIO_DIAS_VENCIDO'], 1);
  const cadaDias = entero(env['CAU_RECORDATORIO_CADA_DIAS'], 1);
  const topeDia = entero(env['CAU_RECORDATORIO_TOPE_DIA'], 0);
  const horaDesde = String(env['CAU_RECORDATORIO_HORA_DESDE'] ?? '').trim();
  const falta = [
    diasVencido == null && 'los días de atraso',
    cadaDias == null && 'cada cuántos días',
    topeDia == null && 'el tope diario',
    !HORA.test(horaDesde) && 'la hora desde',
  ].filter(Boolean);
  if (falta.length) return { ok: false, motivo: `apagado: a la política le falta ${falta.join(', ')}` };
  const ensayo = String(env['CAU_RECORDATORIO_ENSAYO_A'] ?? '').trim();
  if (ensayo && correosDe(ensayo).length !== 1) return { ok: false, motivo: 'apagado: el buzón de ensayo no es un correo' };
  const responder = correosDe(env['CAU_RECORDATORIO_RESPONDER_A']);
  return {
    ok: true,
    politica: {
      sucursales, diasVencido: diasVencido!, cadaDias: cadaDias!, topeDia: topeDia!, horaDesde,
      ensayoA: ensayo ? ensayo.toLowerCase() : null, responderA: responder[0] ?? null,
    },
  };
}

/** `HH:MM` de México contra la hora de la política. */
export function yaEsHora(horaMx: string, politica: Pick<PoliticaRecordatorio, 'horaDesde'>): boolean {
  return horaMx.slice(0, 5) >= politica.horaDesde;
}

/** Una cuenta con algo vencido, como la lee la pasada. Importes con impuestos. */
export interface CuentaVencida {
  sucursal: string;
  cliente_code: string;
  /** El campo de correo de la ficha de Kepler (`kdud.c11`), tal cual. */
  correo: string | null;
  /** Lo vencido según la cartera (`vencido` de la lista de Cartera). */
  vencido: number;
  /** El saldo neto: descuenta los pagos no asignados a una factura. Lo vencido que se cobra no pasa de aquí. */
  saldo: number;
  /** Días de atraso de la factura vencida más vieja. */
  dias: number;
  /** Sólo se le escribe a un cliente: nunca a una cuenta interna o de ruta (`cuenta_kind` de la cartera). */
  cliente_final: boolean;
  /** Todo lo vencido es resto de centavos (`solo_resto_vencido`): no se cobra con un correo. */
  solo_resto: boolean;
}

export interface RecordatorioPorMandar {
  sucursal: string;
  cliente_code: string;
  /** A dónde sale: los del cliente o, en ensayo, el buzón de ensayo. */
  para: string[];
  correos_cliente: string[];
  ensayo: boolean;
  vencido: number;
  dias: number;
}

export type MotivoOmitido = 'sin_correo' | 'poco_atraso' | 'reciente' | 'tope' | 'no_es_cliente' | 'solo_centavos';

export interface PlanRecordatorios {
  mandar: RecordatorioPorMandar[];
  omitidos: Record<MotivoOmitido, number>;
}

const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/**
 * Los de hoy. `ultimos`: el último día con un recordatorio **enviado** por cuenta (`sucursal|cliente`). `yaHoy`: los
 * que ya se anotaron hoy (cuentan contra el tope). Primero el atraso más viejo y, a igual atraso, el saldo mayor.
 */
export function planearRecordatorios(
  cuentas: readonly CuentaVencida[],
  politica: PoliticaRecordatorio,
  ultimos: ReadonlyMap<string, string>,
  hoy: string,
  yaHoy: number,
): PlanRecordatorios {
  const omitidos: Record<MotivoOmitido, number> = { sin_correo: 0, poco_atraso: 0, reciente: 0, tope: 0, no_es_cliente: 0, solo_centavos: 0 };
  const candidatos: RecordatorioPorMandar[] = [];
  for (const c of cuentas) {
    if (c.sucursal === '00' || !politica.sucursales.includes(c.sucursal)) continue;
    const vencido = Math.min(Number(c.vencido) || 0, Number(c.saldo) || 0);
    if (!(vencido > 0.005)) continue;
    if (!c.cliente_final) { omitidos.no_es_cliente++; continue; }
    if (c.solo_resto) { omitidos.solo_centavos++; continue; }
    if (!(c.dias >= politica.diasVencido)) { omitidos.poco_atraso++; continue; }
    const correos = correosDe(c.correo);
    if (!correos.length) { omitidos.sin_correo++; continue; }
    const ultimo = ultimos.get(`${c.sucursal}|${c.cliente_code}`);
    if (ultimo && diasEntre(ultimo, hoy) < politica.cadaDias) { omitidos.reciente++; continue; }
    candidatos.push({
      sucursal: c.sucursal, cliente_code: c.cliente_code, correos_cliente: correos,
      para: politica.ensayoA ? [politica.ensayoA] : correos, ensayo: !!politica.ensayoA,
      vencido: Math.round(vencido * 100) / 100, dias: c.dias,
    });
  }
  candidatos.sort((a, b) => b.dias - a.dias || b.vencido - a.vencido || `${a.sucursal}${a.cliente_code}`.localeCompare(`${b.sucursal}${b.cliente_code}`));
  const cupo = Math.max(0, politica.topeDia - yaHoy);
  omitidos.tope = Math.max(0, candidatos.length - cupo);
  return { mandar: candidatos.slice(0, cupo), omitidos };
}

/** Lo que el correo necesita decir. Importes con impuestos. */
export interface DatosDelMensaje {
  nombre: string;
  cliente_code: string;
  vencido: number;
  dias: number;
  /** `MD` + sucursal + código (`referenciaDePagoDeCliente`); null si el código no cabe en una referencia. */
  referencia: string | null;
}

const pesos = (n: number): string =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 }).format(n);
const escHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** El correo del recordatorio, en texto y en HTML: lo mismo en los dos. */
export function mensajeRecordatorio(d: DatosDelMensaje): { asunto: string; texto: string; html: string } {
  const asunto = `Su estado de cuenta: saldo vencido de ${pesos(d.vencido)}`;
  const lineas = [
    `Estimado cliente ${d.nombre}:`,
    `Le recordamos que su cuenta ${d.cliente_code} tiene un saldo vencido de ${pesos(d.vencido)}; la factura más antigua lleva ${d.dias} ${d.dias === 1 ? 'día' : 'días'} de atraso. Le adjuntamos su estado de cuenta.`,
    d.referencia
      ? `Al pagar por transferencia o depósito, escriba en la referencia o el concepto: ${d.referencia}. Así su pago se aplica a su cuenta sin que nos envíe nada.`
      : null,
    'Si ya realizó su pago, le agradecemos y puede ignorar este mensaje. Si tiene alguna aclaración, responda a este correo.',
    'Mega Dulces · Crédito y Cobranza',
  ].filter((l): l is string => !!l);
  const html = lineas
    .map((l) => {
      const e = escHtml(l);
      return `<p>${d.referencia ? e.replace(escHtml(d.referencia), `<b style="font-family:monospace;font-size:1.15em">${escHtml(d.referencia)}</b>`) : e}</p>`;
    })
    .join('\n');
  return { asunto, texto: lineas.join('\n\n'), html };
}
