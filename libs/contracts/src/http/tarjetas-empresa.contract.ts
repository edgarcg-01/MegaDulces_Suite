/**
 * `[CB.118]` **Las tarjetas de la empresa** (`finance/bank/tarjetas`): qué tarjeta es cada una, de qué sucursal y quién la
 * trae. El controlador declara estos tipos, así que si el servidor cambia y esto no, el chequeo de tipos lo dice.
 */

/** Un tramo de la vida de la tarjeta. `desde` y `hasta` son días completos, los dos incluidos. */
export interface TramoDeTarjetaDto {
  id: string;
  /** Qué unidad o ruta es, en palabras. */
  uso: string;
  sucursal: string;
  /** La clave de nómina de quien la trae; `null` si no está en la nómina o se queda en la sucursal. */
  empleado: string | null;
  /** Quien la trae; `null` = se queda en la sucursal. */
  nombre: string | null;
  desde: string;
  /** `null` = vigente. */
  hasta: string | null;
  cierre: 'cambio' | 'baja' | null;
  confirmada_por: string;
  confirmada_en: string;
}

/**
 * - `usada_tras_baja`: el banco trae una compra posterior a su baja.
 * - `por_confirmar`: nadie ha dicho qué es ni quién la trae.
 * - `sin_persona`: quien la trae ya es baja en la nómina.
 * - `confirmada` / `baja`.
 */
export type EstadoTarjetaDto = 'usada_tras_baja' | 'por_confirmar' | 'sin_persona' | 'confirmada' | 'baja';

export interface TarjetaDeEmpresaDto {
  cuenta: string;
  /** Últimos 4 dígitos. */
  tarjeta: string;
  estado: EstadoTarjetaDto;
  /** Compras e importe (con impuestos) de la ventana. */
  compras: number;
  importe_con_iva: number;
  /** El primer y el último día con compra que trae el banco. `null` = ninguna. */
  primera: string | null;
  ultima: string | null;
  vigente: TramoDeTarjetaDto | null;
  /** Lo que ya no vale, lo más reciente primero. No trae las correcciones. */
  anteriores: TramoDeTarjetaDto[];
  /** Lo que dicen de ella sus gastos en Kepler. `uso` y `sucursal` se proponen sólo si nada los contradice. */
  pista: {
    uso: string | null;
    nombra: { uso: string; veces: number }[];
    textos: number;
    sucursal: string | null;
    sucursales: { sucursal: string; gastos: number }[];
  };
}

export interface TarjetasDeEmpresaDto {
  /** `false` = no se pudo leer: la lista vacía NO significa «no hay tarjetas». */
  medido: boolean;
  motivo: string | null;
  /** La ventana de `compras` e `importe_con_iva`. */
  desde: string;
  hasta: string;
  tarjetas: TarjetaDeEmpresaDto[];
  /** Las sucursales que se pueden elegir. */
  sucursales: string[];
}

/** Una persona de la nómina que trabaja hoy aquí. */
export interface PersonaParaTarjetaDto { codigo: string; nombre: string }

/** `holder`: una persona de la nómina, un nombre que no está en ella, o la sucursal (nadie en particular). */
export interface AsignarTarjetaBody {
  account: string;
  card: string;
  usage: string;
  kepler_branch: string;
  holder: { employee_code: string } | { name: string } | 'branch';
  valid_from: string;
  idempotency_key: string;
}

export interface BajaDeTarjetaBody { account: string; card: string; last_day: string; idempotency_key: string }

export type GuardarTarjetaDto = { ok: true; tarjeta: TarjetaDeEmpresaDto } | { ok: false; motivos: string[] };
