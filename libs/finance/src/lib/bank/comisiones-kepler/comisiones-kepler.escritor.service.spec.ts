import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';
import { conLaAjena, dialDeD3Cierra, diasARetomar, escrituraDeComisionesEncendida, ESTADOS_RETOMABLES, fechaDelDial, loAjenoDelDia, motivoDeNoReclamar, notaDeDocumentosAjenos, notaDeSolicitudAjena, TIPO_INTERRUPTOR_COMISIONES, type DialDeCuenta } from './comisiones-kepler.escritor.service';

/**
 * `[CB.62.4]` Los diales del escritor. El que importa es **D3**: el cambio de manos va cuenta por cuenta
 * (firmado por Edgar el 2026-11-10, empezando por BBVA 4885) y con FECHA, no con un sí/no.
 */

const diales = (m: Record<string, string | null>): Map<string, DialDeCuenta> =>
  new Map(Object.entries(m).map(([k, v]) => [k, { account_label: k, comisiones_kepler_desde: v }]));

const cargo = (cuenta: string, fecha: string): { cuenta: string; fecha: string } => ({ cuenta, fecha });

/**
 * ⛔ El `Date` que `pg` entrega para una columna `date`: **medianoche del día en la zona del PROCESO**.
 *
 * `dateDePg('2026-11-17')` no sirve acá, y durante cinco días nadie lo vio: es medianoche de **quien
 * corre la prueba**. La API de prod corre con `TZ=America/Mexico_City` (medido dentro del pod el
 * 2026-12-02), así que ahí coincide; el runner del CI corre en **UTC**, y esa misma medianoche, al
 * pasar por `toMxDateKey`, cae en el día ANTERIOR: `expected '2026-11-16' to be '2026-11-17'`.
 * La prueba fallaba por la zona de la máquina, no por el código.
 *
 * ⭐ El offset de MX se **mide** con `Intl` en vez de suponer −6, para que no haya que volver acá si
 * México reinstala el horario de verano. Verificado en UTC, en MX y en Asia/Tokyo: mismo instante.
 */
const dateDePg = (dia: string): Date => {
  const horaMx = Number(
    new Date(dia + 'T12:00:00Z').toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour12: false, hour: '2-digit' }),
  );
  return new Date(dia + 'T' + String(12 - horaMx).padStart(2, '0') + ':00:00Z');
};

describe('[CB.62.4] el dial de D3', () => {
  it('una cuenta SIN fecha la sigue capturando Finanzas: no se escribe', () => {
    const r = dialDeD3Cierra([cargo('4885', '2026-11-20')], diales({ '4885': null }));
    expect(r).toContain('todavía la captura Finanzas');
  });

  it('una cuenta que no está en el padrón tampoco se escribe (falla cerrada)', () => {
    expect(dialDeD3Cierra([cargo('9999', '2026-11-20')], diales({ '4885': '2026-11-26' }))).toContain('9999');
  });

  it('con su fecha puesta y el cargo posterior, pasa', () => {
    expect(dialDeD3Cierra([cargo('4885', '2026-11-26'), cargo('4885', '2026-11-27')], diales({ '4885': '2026-11-26' }))).toBeNull();
  });

  it('⛔ un cargo ANTERIOR al cambio de manos es atraso de Finanzas: no se escribe', () => {
    const r = dialDeD3Cierra([cargo('4885', '2026-11-25'), cargo('4885', '2026-11-27')], diales({ '4885': '2026-11-26' }));
    expect(r).toContain('anteriores al cambio de manos');
    expect(r).toContain('2026-11-26');
  });

  it('⛔ un día con cargos de dos cuentas necesita que las DOS hayan pasado: el gasto es uno y no se parte', () => {
    const d = diales({ '4885': '2026-11-26', '7744': null });
    expect(dialDeD3Cierra([cargo('4885', '2026-11-27'), cargo('7744', '2026-11-27')], d)).toContain('7744');
    expect(dialDeD3Cierra([cargo('4885', '2026-11-27')], d)).toBeNull();
  });

  it('el día mismo del cambio de manos SÍ entra (la fecha es desde, no después de)', () => {
    expect(dialDeD3Cierra([cargo('4885', '2026-11-26')], diales({ '4885': '2026-11-26' }))).toBeNull();
  });
});

describe('[CB.62.4] el freno global', () => {
  it('nace apagado: sin la variable, ni con cualquier otro valor', () => {
    expect(escrituraDeComisionesEncendida({})).toBe(false);
    expect(escrituraDeComisionesEncendida({ KEPLER_COMISIONES_TERMINAL: 'true' })).toBe(false);
    expect(escrituraDeComisionesEncendida({ KEPLER_COMISIONES_TERMINAL: '1' })).toBe(false);
    expect(escrituraDeComisionesEncendida({ KEPLER_COMISIONES_TERMINAL: 'ENCENDIDA' })).toBe(false);
  });

  it('se enciende con la palabra exacta (con espacios alrededor también)', () => {
    expect(escrituraDeComisionesEncendida({ KEPLER_COMISIONES_TERMINAL: 'encendida' })).toBe(true);
    expect(escrituraDeComisionesEncendida({ KEPLER_COMISIONES_TERMINAL: '  encendida  ' })).toBe(true);
  });

  it('el tipo del interruptor por sucursal es el que siembra la migración', () => {
    expect(TIPO_INTERRUPTOR_COMISIONES).toBe('comisiones_terminal');
  });
});

/**
 * ⛔⛔ La FRONTERA base→código, que es donde estuvo el defecto y donde ninguna prueba pura miraba.
 *
 * El 2026-11-26, con los cinco diales abiertos, el canario NO escribió: «2 cargo(s) de la cuenta 4885
 * son anteriores al cambio de manos (Tue Nov 17)». Los cargos eran del 17/11 y D3 era el 17/11. La
 * causa: `pg` entrega un `date` como objeto `Date`, y el código hacía `String(valor).slice(0, 10)`,
 * que da `'Tue Nov 1'`. Como `'2' < 'T'` en ASCII, TODO cargo quedaba como atraso de Finanzas y
 * ninguna cuenta podía escribir nunca.
 */
describe('[CB.62.4] la fecha de D3 tal como la devuelve la base', () => {
  it('un Date de pg se vuelve YYYY-MM-DD, no «Tue Nov 1»', () => {
    // Medianoche del día en la zona del proceso, que es como pg construye un `date`.
    expect(fechaDelDial(dateDePg('2026-11-17'))).toBe('2026-11-17');
  });

  it('un string ya en YYYY-MM-DD no se toca', () => {
    expect(fechaDelDial('2026-11-17')).toBe('2026-11-17');
  });

  it('sin fecha, la cuenta la sigue capturando Finanzas', () => {
    expect(fechaDelDial(null)).toBeNull();
    expect(fechaDelDial(undefined)).toBeNull();
  });

  it('⭐ el caso del canario: un cargo DEL MISMO día del cambio de manos SÍ se escribe', () => {
    const desde = fechaDelDial(dateDePg('2026-11-17'));
    expect(dialDeD3Cierra([cargo('4885', '2026-11-17')], diales({ '4885': desde }))).toBeNull();
  });

  it('y el del día ANTERIOR sigue siendo atraso de Finanzas', () => {
    const desde = fechaDelDial(dateDePg('2026-11-17'));
    expect(dialDeD3Cierra([cargo('4885', '2026-11-16')], diales({ '4885': desde }))).toContain('atraso de Finanzas');
  });
});

/**
 * `[CB.62.4]` El reclamo del día: qué se puede retomar y qué se DICE cuando no.
 *
 * Tercer defecto del canario del 2026-11-26: el día de la 05 quedó en `rechazado` por el renglón
 * AMPARA, y al reintentar —ya con ese arreglo puesto— la pantalla decía «Otro proceso está
 * escribiendo este día (o ya lo escribió)». No había otro proceso: era su propio renglón de la
 * bitácora, y el día quedaba bloqueado PARA SIEMPRE con un aviso que mandaba a buscar donde no era.
 */
describe('[CB.62.4] el reclamo del día', () => {
  it('un día RECHAZADO se puede retomar: el rechazo no escribió nada', () => {
    expect(ESTADOS_RETOMABLES).toContain('rechazado');
  });

  it('⛔ pero «escrito» y «en_duda» NO se retoman', () => {
    expect(ESTADOS_RETOMABLES).not.toContain('escrito');
    expect(ESTADOS_RETOMABLES).not.toContain('en_duda');
  });

  it('el aviso dice el estado REAL, no una causa inventada', () => {
    expect(motivoDeNoReclamar('escrito')).toMatch(/ya se escribió/);
    expect(motivoDeNoReclamar('escribiendo')).toMatch(/Otro proceso/);
    expect(motivoDeNoReclamar('en_duda')).toMatch(/EN DUDA/);
  });

  it('⭐ «en duda» manda a BUSCARLO en Kepler antes de reintentar, no a reintentar', () => {
    expect(motivoDeNoReclamar('en_duda')).toMatch(/Búscalo en Kepler antes de reintentar/);
  });

  it('un estado que no conocemos se dice tal cual, no se disfraza', () => {
    expect(motivoDeNoReclamar('loquesea')).toContain('loquesea');
  });
});

/**
 * `[CB.62.4]` **Terminar lo que la Suite dejó a medias.** Quinto hallazgo del canario del 2026-11-26.
 *
 * El gasto 0000116 de la 05 se escribió y el pago reventó por el `c11`. Al reintentar, el día ya NO
 * era `lista` —el armador lo ve capturado, y es verdad— así que dejó de ser candidato y nadie iba a
 * escribir sus pagos nunca: la CxP quedaba abierta esperando a una persona.
 */
const diaParcial = (over: Record<string, unknown> = {}): never => ({
  // `[CB.62.45]` El origen va con valor CONCRETO, nunca ausente: dos `undefined` se comparan iguales
  // y dejarían pasar justo el defecto que estas pruebas existen para cazar.
  sucursal: '05', dia_venta: '2026-11-15', acreedor: 'GB004', banco: 'BBVA', estado: 'parcial', origen: 'deposito',
  motivos: [], total: 21.3, iva: 2.94, plan: null, plantilla: {},
  cargos: [
    { id: 'c1', cuenta: '4885', concepto: '', fecha: '2026-11-17', importe: 18.36, tipo: 'comision', kepler_pago: null, kepler_sucursal: null, kepler_gasto: 'gasto 0000116', kepler_ajuste_centavos: null },
    { id: 'c2', cuenta: '4885', concepto: '', fecha: '2026-11-17', importe: 2.94, tipo: 'iva', kepler_pago: null, kepler_sucursal: null, kepler_gasto: null, kepler_ajuste_centavos: null },
  ],
  ...over,
} as never);
const enBitacora = (over: Record<string, unknown> = {}): never =>
  ({ sucursal: '05', dia_venta: '2026-11-15', acreedor: 'GB004', origen: 'deposito', gasto_folio: '0000116', pagos: [], ...over } as never);

describe('[CB.62.4] terminar lo que la Suite dejó a medias', () => {
  it('⭐ un día cuyo gasto escribimos NOSOTROS se retoma, aunque ya no sea «lista»', () => {
    const r = diasARetomar([diaParcial()], [enBitacora()]);
    expect(r).toHaveLength(1);
    expect(r[0].yaPagados.size).toBe(0);
  });

  it('⛔ si el gasto del día es OTRO, no se toca: sería escribir encima de Finanzas', () => {
    const ajeno = diaParcial({ cargos: [{ id: 'c1', cuenta: '4885', fecha: '2026-11-17', importe: 18.36, tipo: 'comision', kepler_pago: null, kepler_gasto: 'gasto 0000999', kepler_ajuste_centavos: null, concepto: '', kepler_sucursal: null }] });
    expect(diasARetomar([ajeno], [enBitacora()])).toHaveLength(0);
  });

  it('⛔ sin gasto escrito no hay nada a medias: vuelve por la vía normal', () => {
    expect(diasARetomar([diaParcial()], [enBitacora({ gasto_folio: null })])).toHaveLength(0);
  });

  it('un día que YA volvió a «lista» no se retoma: entra como candidato normal', () => {
    expect(diasARetomar([diaParcial({ estado: 'lista' })], [enBitacora()])).toHaveLength(0);
  });

  it('los pagos ya escritos se conservan y no se repiten', () => {
    const r = diasARetomar([diaParcial()], [enBitacora({ pagos: [{ cargo: 'c1', folio: '0000500' }] })]);
    expect(r).toHaveLength(1);
    expect(r[0].yaPagados.get('c1')).toBe('0000500');
  });

  it('⛔ si TODOS los cargos ya tienen su pago, no queda nada que terminar', () => {
    const r = diasARetomar([diaParcial()], [enBitacora({ pagos: [{ cargo: 'c1', folio: '1' }, { cargo: 'c2', folio: '2' }] })]);
    expect(r).toHaveLength(0);
  });
});

/**
 * ⛔⛔ **La misma frontera, el mismo día, el mismo error.** `dia_venta` es una columna `date`, así que
 * `pg` la entrega como objeto `Date`, y la propuesta trae un string `YYYY-MM-DD`. Compararlos con
 * `===` falla SIEMPRE y en silencio: el día no se retoma y nada avisa.
 *
 * Pasó el 2026-11-27 con el retome recién desplegado, después de haber arreglado esa misma trampa esa
 * misma sesión en `comisiones_kepler_desde` («Tue Nov 1»). Por eso la prueba va con un `Date` de
 * verdad: un caso escrito con strings no habría visto nada.
 */
describe('[CB.62.4] el retome cuando la bitácora entrega Date, que es lo que hace pg', () => {
  it('⭐ un dia_venta que llega como Date encuentra su día igual', () => {
    const r = diasARetomar([diaParcial()], [enBitacora({ dia_venta: dateDePg('2026-11-15') })]);
    expect(r).toHaveLength(1);
  });

  it('y un Date de OTRO día no lo encuentra: la normalización no puede volverse un comodín', () => {
    const r = diasARetomar([diaParcial()], [enBitacora({ dia_venta: dateDePg('2026-11-16') })]);
    expect(r).toHaveLength(0);
  });
});

/**
 * `[CB.62.36]` **La Suite ya no adopta la solicitud de Finanzas, y lo que queda abierto se NOMBRA.**
 *
 * Medido en prod el 2026-12-04 (sólo lectura, `system_identifier 7688376744939610156`): de los 4 días
 * detenidos, **3 esperaban a una solicitud que no es nuestra** — `kdm1.c26` sin la marca `SUITE SG-`:
 * la `0000208` de la 07 (su renglón 7 sin proyecto ni departamento, 57 intentos) y las `0000233` de la
 * 01 y `0000156` de la 04, que **cambiaron en Kepler** después de que la Suite las leyera (61 intentos
 * cada una). Control de que el instrumento distingue: desde el 31-oct hay **238 solicitudes con marca
 * de la Suite contra 1,286 sin ella**, repartidas en las 9 sucursales — no dice «todas de Finanzas».
 */
describe('[CB.62.36] la solicitud ajena se nombra, no se adopta ni se borra', () => {
  it('⭐ la nota dice el folio, la sucursal y el día: un documento abierto sin nombre es lo que la Ley 0 prohíbe', () => {
    const n = notaDeSolicitudAjena('0000208', '07', '2026-11-23');
    expect(n).toContain('0000208');
    expect(n).toContain('07/2026-11-23');
  });

  it('⛔ dice que la Suite escribió la SUYA y que NO tocó la ajena', () => {
    const n = notaDeSolicitudAjena('0000208', '07', '2026-11-23');
    expect(n).toMatch(/escribió la SUYA/);
    expect(n).toMatch(/no tocó esa/);
  });

  it('⛔ y NO manda a Finanzas: con D3 Finanzas observa, la cierra el carril del rezago', () => {
    const n = notaDeSolicitudAjena('0000156', '04', '2026-11-28');
    expect(n).toContain('[CB.62.39]');
    expect(n).toMatch(/no una persona/);
  });

  it('⭐ el folio viaja a la nota tal cual: dos días distintos no pueden dar la misma', () => {
    const a = notaDeSolicitudAjena('0000208', '07', '2026-11-23');
    const b = notaDeSolicitudAjena('0000233', '01', '2026-11-23');
    expect(a).not.toBe(b);
  });

  it('sin solicitud ajena, el motivo del día queda intacto', () => {
    expect(conLaAjena('Gasto: lo que sea', null)).toBe('Gasto: lo que sea');
  });

  it('⭐ con solicitud ajena, el motivo NO se pierde: se le engancha, no se reemplaza', () => {
    const r = conLaAjena('Gasto: lo que sea', notaDeSolicitudAjena('0000208', '07', '2026-11-23'));
    expect(r).toContain('Gasto: lo que sea');
    expect(r).toContain('0000208');
  });
});

/**
 * `[CB.62.38]` **El corte cambia de sentido: después de él, un documento de Finanzas no frena, se reporta.**
 *
 * Es la única cosa de esta fase que el software no puede impedir —que alguien capture por costumbre después
 * del corte—, así que se avisa en vez de frenarse (§7 del plan). ⛔ Y se avisa **sólo cuando hay algo**: una
 * nota que se escribe siempre no informa nada.
 */
describe('[CB.62.38] el documento de Finanzas posterior al corte se reporta, no frena', () => {
  it('sin nada ajeno, no hay nota: una advertencia que aparece siempre deja de leerse', () => {
    expect(notaDeDocumentosAjenos([], '07', '2026-11-23')).toBeNull();
    expect(loAjenoDelDia(null, null, '07', '2026-11-23')).toBeNull();
  });

  it('⛔ y una lista de folios vacíos o en blanco tampoco inventa una nota', () => {
    expect(notaDeDocumentosAjenos(['', '   '], '07', '2026-11-23')).toBeNull();
  });

  it('⭐ con documentos ajenos, la nota dice cuántos, cuáles y de qué día', () => {
    const n = notaDeDocumentosAjenos(['gasto 0000321', 'solicitud 0000210'], '08', '2026-12-02');
    expect(n).toContain('2 documento(s)');
    expect(n).toContain('gasto 0000321');
    expect(n).toContain('solicitud 0000210');
    expect(n).toContain('08/2026-12-02');
  });

  it('los folios repetidos se cuentan una vez: el conteo tiene que poder creerse', () => {
    const n = notaDeDocumentosAjenos(['gasto 0000321', 'gasto 0000321'], '08', '2026-12-02');
    expect(n).toContain('1 documento(s)');
  });

  // ⛔⛔ `[CB.62.36c]` **Este test pasaba con una entrada que la consulta NO produce.** Decía `['0000208']`,
  // el folio pelado; lo que llega de verdad es `'solicitud 0000208 ($413.13)'`. Con el folio pelado la
  // igualdad coincidía y el filtro parecía funcionar — con la etiqueta real no coincide nunca. El dato del
  // test valía más que la aserción: pasarle lo que el productor realmente manda es parte de la prueba.
  it('⭐ la solicitud que ya se nombró NO se repite como documento suelto', () => {
    const n = loAjenoDelDia({ folio: '0000208' }, ['solicitud 0000208 ($413.13)'], '07', '2026-11-23');
    expect(n).toContain('0000208');
    expect(n).not.toContain('documento(s)');
  });

  it('⭐ y cuando hay de las dos clases, la nota lleva LAS DOS: ninguna tapa a la otra', () => {
    const n = loAjenoDelDia({ folio: '0000208' }, ['gasto 0000321'], '07', '2026-11-23');
    expect(n).toContain('0000208');
    expect(n).toContain('gasto 0000321');
    expect(n).toContain('[CB.62.39]');
  });
});

/**
 * `[CB.62.38]` ⭐⭐ **La prueba negativa del corte, que es la que vale**: levantar el candado de «Finanzas
 * tiene un documento de esa fecha» NO puede abrir la puerta a escribir atraso de Finanzas. Quien lo impide
 * es `dialDeD3Cierra`, que corre después y no cambió — por eso el candado se MUEVE, no se quita.
 */
describe('[CB.62.38] el candado se mueve, no se quita: lo anterior al corte sigue sin escribirse', () => {
  it('⛔ un día ANTERIOR al corte de su cuenta sigue apagado, con el motivo escrito', () => {
    const r = dialDeD3Cierra([cargo('4885', '2026-11-20')], diales({ '4885': '2026-11-26' }));
    expect(r).toContain('anteriores al cambio de manos');
  });

  it('y el mismo día POSTERIOR al corte pasa: es lo que [CB.62.38] habilita', () => {
    expect(dialDeD3Cierra([cargo('4885', '2026-11-27')], diales({ '4885': '2026-11-26' }))).toBeNull();
  });
});

/**
 * ⛔⛔ `[CB.62.36b]` **La nota de lo ajeno tiene que sobrevivir al ÉXITO, que es el caso que más importa.**
 *
 * El camino de éxito escribía `nota: null`, así que borraba el aviso justo cuando el día cerraba — y la
 * solicitud de Finanzas quedaba **abierta en Kepler, en silencio**. Medido en prod el 2026-12-04, cinco
 * minutos después del despliegue: los 3 días de `[CB.62.36]` se escribieron con solicitud **propia**
 * (`0000278`, `0000236`, `0000178`, las tres con marca `SUITE SG-` en `kdm1.c26`) y los tres quedaron
 * **«sin nota»**, con las de Finanzas (`0000233`, `0000208`, `0000156`) abiertas y sin que nadie las nombrara.
 *
 * ⭐ Lo encontró la verificación contra prod, **no una prueba**: las 191 seguían verdes. Por eso ésta no
 * prueba la nota otra vez, sino **que el día que cierra la conserva** — que es donde se perdía.
 */
describe('[CB.62.36b] el día que SE ESCRIBE no pierde el aviso del documento ajeno', () => {
  it('⛔ un día que cerró bien, pero con solicitud ajena abierta, sigue nombrándola', () => {
    const n = loAjenoDelDia({ folio: '0000208' }, null, '07', '2026-11-23');
    expect(n).not.toBeNull();
    expect(n).toContain('0000208');
  });

  it('⭐ y un día que cerró sin nada ajeno NO inventa una nota: el renglón limpio queda limpio', () => {
    expect(loAjenoDelDia(null, null, '08', '2026-12-02')).toBeNull();
  });

  /**
   * ⛔⛔ **Las dos de arriba NO cazan el defecto, y lo comprobé**: volví a poner `nota: null` en el cierre y
   * siguieron en verde, porque prueban `loAjenoDelDia`, que ya estaba bien. Lo que fallaba era el CABLEADO —
   * que el cierre la llamara— y eso no se puede probar sin base: `desdeLaSolicitud` habla con Kepler.
   *
   * ⭐ Así que esta mira el ARCHIVO. Es fea y es honesta: es la única forma, sin una base real, de que romper
   * esa línea dé rojo. El día que el módulo tenga una prueba contra base, ésta se tira.
   */
  it('⛔ el anotar del día ESCRITO del camino propio no puede volver a llevar nota: null', () => {
    const src = readFileSync(join(__dirname, 'comisiones-kepler.escritor.service.ts'), 'utf8');
    const cierre = tramoDe(src, "estado: 'escrito', solicitud_folio: solicitud");
    expect(cierre.slice(0, 400)).toContain('loAjenoDelDia');
    expect(cierre.slice(0, 400)).not.toContain('nota: null');
  });
});

/**
 * `[CB.62.36c]` **El filtro que debía evitar nombrar dos veces la solicitud continuada nunca filtró nada.**
 * Las dos listas no hablan el mismo idioma: `continuar.folio` es el número pelado (`0000233`) y
 * `ajenos_del_dia` trae la etiqueta entera (`solicitud 0000233 ($581.91)`). Comparadas por igualdad **jamás**
 * coinciden, así que la misma solicitud salía nombrada en las dos mitades de la nota y el conteo
 * («Finanzas capturó N documento(s)») contaba de más.
 */
describe('[CB.62.36c] la solicitud continuada se nombra UNA vez', () => {
  it('⛔ la que se continúa no vuelve a aparecer en la lista de documentos sueltos', () => {
    const n = loAjenoDelDia({ folio: '0000233' }, ['solicitud 0000233 ($581.91)'], '01', '2026-11-23') ?? '';
    expect(n).toMatch(/dejó abierta la solicitud 0000233/);
    expect(n).not.toMatch(/Finanzas capturó/);
  });

  it('⭐ y los OTROS documentos del día sí se nombran, con su conteo real', () => {
    const n = loAjenoDelDia({ folio: '0000233' }, ['solicitud 0000233 ($581.91)', 'gasto 0000084 ($17.32)'], '01', '2026-11-23') ?? '';
    expect(n).toMatch(/dejó abierta la solicitud 0000233/);
    expect(n).toMatch(/Finanzas capturó 1 documento\(s\)/);
    expect(n).toMatch(/gasto 0000084/);
  });

  it('⛔ un importe que contiene el folio NO se confunde con el documento', () => {
    const n = loAjenoDelDia({ folio: '0000233' }, ['gasto 0000084 ($10000233.00)'], '01', '2026-11-23') ?? '';
    expect(n).toMatch(/Finanzas capturó 1 documento\(s\)/);
    expect(n).toMatch(/gasto 0000084/);
  });

  it('sin solicitud continuada, la lista pasa entera', () => {
    const n = loAjenoDelDia(null, ['solicitud 0000233 ($581.91)', 'gasto 0000084 ($17.32)'], '01', '2026-11-23') ?? '';
    expect(n).toMatch(/Finanzas capturó 2 documento\(s\)/);
  });
});

/**
 * ⛔⛔ `[CB.62.45]` tramo 2 — **El origen entra en la llave, y acá se prueba POR QUÉ hacía falta.**
 *
 * El armador agrupa los cargos con `sucursal|día|acreedor|origen`, a propósito: un día medido por su
 * depósito y uno derivado de su terminal **afirman cosas distintas**. Pero `diasARetomar` casaba el
 * renglón de la bitácora contra la propuesta con un `find` de tres campos, así que cuando un mismo día
 * producía sus dos grupos el `find` devolvía **el primero**. Consecuencia concreta: los pagos de un
 * grupo se escribían contra el gasto del otro, en Kepler, sin que nada avisara.
 *
 * ⭐ La prueba que importa es la tercera: dos días del MISMO trío con orígenes distintos. Es la única
 * que puede salir mal si alguien quita la comparación — las otras dos la acompañan, no la sustituyen.
 */
describe('[CB.62.45] tramo 2 · el origen distingue los dos grupos de un mismo día', () => {
  it('⛔ un renglón de bitácora «terminal» NO retoma el día «deposito»: no son el mismo trabajo', () => {
    expect(diasARetomar([diaParcial()], [enBitacora({ origen: 'terminal' })])).toHaveLength(0);
  });

  it('⛔ y al revés tampoco: la comparación no tiene un lado preferido', () => {
    expect(diasARetomar([diaParcial({ origen: 'terminal' })], [enBitacora()])).toHaveLength(0);
  });

  it('⭐⭐ con los DOS grupos del mismo día, cada renglón retoma EL SUYO (y no el primero de la lista)', () => {
    const porDeposito = diaParcial();
    const porTerminal = diaParcial({
      origen: 'terminal',
      cargos: [
        { id: 't1', cuenta: '4885', concepto: '', fecha: '2026-11-17', importe: 50, tipo: 'comision', kepler_pago: null, kepler_sucursal: null, kepler_gasto: 'gasto 0000777', kepler_ajuste_centavos: null },
        { id: 't2', cuenta: '4885', concepto: '', fecha: '2026-11-17', importe: 8, tipo: 'iva', kepler_pago: null, kepler_sucursal: null, kepler_gasto: null, kepler_ajuste_centavos: null },
      ],
    });
    // El día por depósito va PRIMERO en la lista: con la llave de tres, el `find` se lo llevaba siempre.
    const r = diasARetomar([porDeposito, porTerminal], [enBitacora({ origen: 'terminal', gasto_folio: '0000777' })]);
    expect(r).toHaveLength(1);
    expect(r[0].dia.origen).toBe('terminal');
    expect(r[0].gastoPropio).toBe('0000777');
  });

  it('⭐ y el renglón del depósito sigue retomando el suyo: separar no es romper lo que ya andaba', () => {
    const r = diasARetomar([diaParcial(), diaParcial({ origen: 'terminal' })], [enBitacora()]);
    expect(r).toHaveLength(1);
    expect(r[0].dia.origen).toBe('deposito');
    expect(r[0].gastoPropio).toBe('0000116');
  });

  it('⛔ la bitácora se LEE con su origen: un campo que no se selecciona no puede comparar nada', () => {
    const src = readFileSync(join(__dirname, 'comisiones-kepler.escritor.service.ts'), 'utf8');
    expect(src).toMatch(/select<DiaEnReintento\[\]>\('sucursal', 'dia_venta', 'acreedor', 'origen'/);
  });

  it('⛔ y las TRES llaves de escritura llevan el origen: reclamar, anotar y el gasto de Finanzas', () => {
    const src = readFileSync(join(__dirname, 'comisiones-kepler.escritor.service.ts'), 'utf8');
    // Si una sola se queda en cuatro columnas, ese camino sigue pisando al grupo vecino.
    expect(src.match(/acreedor: e\.solicitud\.acreedor, origen: e\.origen/g) ?? []).toHaveLength(2);
    expect(src).toMatch(/acreedor: d\.acreedor, origen: d\.origen/);
  });
});
