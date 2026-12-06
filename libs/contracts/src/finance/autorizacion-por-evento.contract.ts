/**
 * `[GP.A.3.a]` **Qué hace el carril por evento en una pasada, como función pura.**
 *
 * El carril (`AutorizacionPorEventoService`) es plomería: escucha, espera, lee la bandeja. **Lo que
 * decide hacer con lo que leyó vive acá**, sin base y sin reloj, para que se pueda probar con sus
 * controles (ADR-056: un primitivo que se prueba no se esconde dentro de un servicio).
 *
 * ── El orden es el de `FASE_GP_ANEXO_AUTORIZACION_PEDIDOS.md` §5f ──────────────────────────────────
 *  1. **SANEAR** los restos de centavos en Kepler, para que los dos sistemas vean la misma cartera.
 *  2. **DECIDIR** con la regla, sobre la cartera ya saneada.
 *  3. **EJECUTAR** lo que la regla manda autorizar, hasta el tope del día.
 *
 * ⭐ **De dónde sale la lista de saneo, sin una consulta nueva.** La regla ya calcula
 * `resultado.numeros.resto_ignorado`: los centavos que NO contó como vencido (`[GP.R.1]`). O sea que
 * **la tolerancia de la Suite es exactamente el disparador del saneo**: donde la Suite se perdonó un
 * saldo, Kepler lo sigue cobrando, y ése es el que hay que cerrar. Eso es §5f regla 2 — la tolerancia
 * deja de ser una política y pasa a ser la señal de que falta trabajo.
 *
 * ⛔ **Esta función no escribe nada y no mira el reloj.** Devuelve el plan; quién lo ejecuta es
 * `GP.A.3.b`, y lo hace bajo los interruptores que ya existen.
 */

import type { BandejaAutorizacion, PedidoPorAutorizar } from './autorizacion-pedido.contract';

/** Un cliente con centavos abiertos que Kepler sigue cobrando y la regla ya perdonó. */
export interface ClientePorSanear {
  sucursal: string;
  cliente: string;
  cliente_nombre: string | null;
  /** Lo que la regla ignoró, sumado sobre los pedidos de ese cliente en la bandeja. */
  pesos: number;
  /** Cuántos pedidos suyos traían el perdón (no cuántas facturas: eso lo mide el armador del ajuste). */
  pedidos: number;
}

/** Lo que una pasada del carril se propone hacer en UNA sucursal. */
export interface PlanDePasada {
  sucursal: string;
  /** `[D-A16]` Encendida. El tope del día dejó de ser requisito: `null` es «sin tope», no «no corras». */
  puede_automatico: boolean;
  tope_dia: number | null;
  autorizados_hoy: number;
  /** `[D-A16]` Lo que todavía cabe hoy: `tope − autorizados`, nunca negativo. **Sin tope = todos los que mandan autorizar.** */
  cupo: number;
  /** Paso 1: los clientes cuyos centavos hay que cerrar en Kepler. */
  sanear: ClientePorSanear[];
  /** Paso 3: lo que la regla manda autorizar, ya recortado al cupo, lo más viejo primero. */
  autorizar: PedidoPorAutorizar[];
  /** Los que la regla mandó autorizar y NO caben hoy por el tope. Se dicen, no se esconden. */
  aplazados: number;
  /** Lo que sigue esperando a una persona (la bandeja de Crédito y cobranza). */
  esperan_persona: number;
  /** Por qué la pasada no hace nada, cuando no hace nada. `null` = sí hay trabajo. */
  motivo: string | null;
  /**
   * ⛔ Control: el carril que recibió el plan y el que vio la regla **tienen que decir lo mismo**. Si no,
   * el plan estaría por actuar sobre un interruptor distinto del que decidió, que es exactamente el
   * defecto que `[GP.A.5e]` cerró en la pantalla. No se corrige en silencio: se declara y la pasada
   * no autoriza nada.
   */
  desacuerdo_carril: string | null;
}

/** El renglón de `commercial.kepler_push_switch` (tipo `autorizacion`) de esta sucursal. */
export interface CarrilDeSucursal {
  sucursal: string;
  encendida: boolean;
  /** `[D-A16]` `null` = SIN tope: el automático corre sin límite de cuántos al día. El freno son las condiciones 1-3. */
  tope_dia: number | null;
}

/** Suma redondeada a dos decimales, para no arrastrar el error binario al reporte. */
const r2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * El plan de una pasada para UNA sucursal, a partir de la bandeja que ya se leyó.
 *
 * @param b la bandeja completa (`armarBandeja`), que puede traer varias sucursales
 * @param carril el renglón del interruptor de esa sucursal — el MISMO que leyó la regla
 */
export function planearPasada(b: BandejaAutorizacion, carril: CarrilDeSucursal): PlanDePasada {
  const sucursal = carril.sucursal;
  const mios = (xs: PedidoPorAutorizar[]): PedidoPorAutorizar[] => xs.filter((p) => p.sucursal === sucursal);
  // `aparte` (viejos y ruta vecinal) y `decididos` quedan fuera a propósito: la regla ya dijo que no
  // son trabajo del día, y el automático nunca los toca.
  const vivos = [...mios(b.pendientes), ...mios(b.contado)];

  // ── Paso 1: a quién hay que sanear ──────────────────────────────────────────────────────────────
  // Va ANTES del tope y del interruptor del automático: cerrar un resto es correcto por sí mismo
  // (§5f regla 4), y es justo lo que destraba a los clientes que Kepler frena por centavos.
  const porCliente = new Map<string, ClientePorSanear>();
  for (const p of vivos) {
    const resto = p.resultado.numeros.resto_ignorado;
    if (!(resto > 0)) continue;
    const c = porCliente.get(p.cliente) ?? {
      sucursal, cliente: p.cliente, cliente_nombre: p.cliente_nombre, pesos: 0, pedidos: 0,
    };
    // El mismo cliente puede traer varios pedidos con el mismo perdón: se cuenta UNA vez, con el
    // mayor de sus restos. Sumarlos contaría las mismas facturas tantas veces como pedidos tenga.
    c.pesos = Math.max(c.pesos, resto);
    c.pedidos++;
    porCliente.set(p.cliente, c);
  }
  const sanear = [...porCliente.values()]
    .map((c) => ({ ...c, pesos: r2(c.pesos) }))
    .sort((x, y) => y.pesos - x.pesos || x.cliente.localeCompare(y.cliente));

  // ── Paso 3: qué se autorizaría ──────────────────────────────────────────────────────────────────
  // `[D-A16]` Basta con que esté ENCENDIDA. Hasta el 2026-12-04 hacía falta además un tope del día (D-A14), y
  // como `tope_dia` estaba NULL en las 9 sucursales eso significaba que el automático **no corría en ninguna**:
  // 0 automáticas en 660 decisiones de 30 días. Edgar lo cambió: «no hay tope mientras haya saldo disponible».
  const segunCarril = carril.encendida;
  const segunRegla = b.sucursales_automaticas.includes(sucursal);
  const desacuerdo = segunCarril === segunRegla ? null
    : `el interruptor dice ${segunCarril ? 'que SÍ' : 'que NO'} puede automático y la bandeja dice lo contrario`
      + ` (encendida=${carril.encendida}, tope=${carril.tope_dia ?? 'sin tope'})`;
  // Ante el desacuerdo no se autoriza: lo que no se pudo verificar no se da por bueno (ADR-056).
  const puede = segunCarril && segunRegla;
  const tope = puede ? carril.tope_dia : null;
  const hoy = b.autorizados_hoy;

  // Lo más viejo primero: si el tope recorta, que recorte a los que acaban de llegar, no a los que
  // llevan esperando. `dias_esperando` puede ser null (fecha ilegible): ése va al final.
  const mandaAutorizar = vivos
    .filter((p) => p.resultado.decision === 'autorizar')
    .sort((x, y) => (y.dias_esperando ?? -1) - (x.dias_esperando ?? -1));
  // Sin tope el cupo es «todos los que mandan autorizar», no infinito ni cero: así `cupo` sigue siendo un
  // número publicable y el recorte de abajo es el mismo en los dos casos.
  const cupo = tope == null ? mandaAutorizar.length : Math.max(0, tope - hoy);
  const autorizar = puede ? mandaAutorizar.slice(0, cupo) : [];
  const aplazados = puede ? mandaAutorizar.length - autorizar.length : 0;

  const esperan = vivos.filter((p) => p.resultado.decision !== 'autorizar').length;

  let motivo: string | null = null;
  if (!vivos.length) motivo = 'no hay pedidos esperando en esta sucursal';
  else if (desacuerdo) motivo = `no autorizo nada: ${desacuerdo}`;
  else if (!sanear.length && !puede) motivo = 'la autorización automática está apagada en esta sucursal';
  else if (!sanear.length && !mandaAutorizar.length) motivo = 'ningún pedido cumple todas las condiciones';
  // `[D-A16]` Sólo hay cupo agotado si hay un tope configurado; sin tope, `cupo === 0` significa que no había
  // ninguno que mandara autorizar, y ése es el motivo de arriba.
  else if (!sanear.length && puede && tope != null && cupo === 0) motivo = `ya se autorizaron ${hoy} hoy: es el tope del día`;

  return {
    sucursal,
    puede_automatico: puede,
    tope_dia: tope,
    autorizados_hoy: hoy,
    cupo,
    sanear,
    autorizar,
    aplazados,
    esperan_persona: esperan,
    motivo,
    desacuerdo_carril: desacuerdo,
  };
}
