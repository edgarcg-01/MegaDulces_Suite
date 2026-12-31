/**
 * DESIGN §P — Diccionario de negocio para la ayuda contextual (`<app-context-help>`).
 * FUENTE ÚNICA y versionada de las explicaciones de reglas/jerga por módulo. NO se
 * redactan descripciones ad-hoc en los templates: se agregan aquí. Cada `topic` = un
 * apartado; sus definiciones se muestran en el cajón lateral de ayuda.
 *
 * Definiciones ancladas al comportamiento real del sistema (backend libs/fiscal, etc.),
 * no inventadas.
 */
// `[E.29]` Los tipos de descuento salen de UNA fuente (quote-units), la misma que la leyenda del papel
// de la cotización: la ayuda y el PDF no pueden explicar distinto el mismo descuento.
import { FUENTE_PRECIO, TIPOS_DE_DESCUENTO } from '../../modules/televenta/quote-units';

export interface HelpEntry { term: string; def: string; }
export interface HelpGroup { heading: string; entries: HelpEntry[]; }
/** Bloque "cómo se resuelve": pasos accionables. kind='fix' = se corrige (en Kepler/aquí);
 *  kind='info' = no requiere acción (se explica por qué). */
export interface HelpResolveBlock { heading: string; kind?: 'fix' | 'info'; intro?: string; steps: string[]; }
export interface HelpTopic { title: string; intro?: string; groups?: HelpGroup[]; resolve?: HelpResolveBlock[]; }

export const CONTEXT_HELP: Record<string, HelpTopic> = {
  // `[E.29]` Los renglones de una cotización (alta y detalle: la misma tabla). Lo lee el operador de
  // telemarketing y, a veces, el cliente por encima de su hombro: palabra llana.
  'cotizacion-descuentos': {
    title: 'Cotización — de dónde sale cada precio',
    intro: 'Cada renglón se cotiza como lo cobraría Kepler: con la presentación que se captura (pieza, paquete, caja), su precio de lista, su precio por volumen y su promoción. La columna «De dónde sale» dice cuál se aplicó y, abajo, qué es en concreto. El descuento del cliente no va en el renglón: se resta del total.',
    groups: [
      {
        heading: 'Tipos de descuento (columna «De dónde sale»)',
        entries: TIPOS_DE_DESCUENTO.map((t) => ({ term: FUENTE_PRECIO[t.clave] ?? t.clave, def: t.def })),
      },
      {
        heading: 'Las columnas',
        entries: [
          { term: 'Existencia hoy', def: 'Lo que la sucursal tiene en Kepler, convertido a la presentación del renglón, con la edad del dato arriba. «Faltan N» es lo que no alcanza para surtir lo pedido; «sin dato» es que Kepler no lo tiene registrado, que no es lo mismo que cero.' },
          { term: 'Lista', def: 'El precio de la presentación antes de cualquier descuento. Contra él se calcula el porcentaje.' },
          { term: 'Precio', def: 'Lo que se cobra por unidad de la presentación, ya con volumen o promoción. Entre paréntesis, lo que sale cada unidad menor (por ejemplo, cada paquete dentro de la caja).' },
          { term: 'Porcentaje', def: 'Cuánto baja el precio contra la lista: (lista − precio) ÷ lista. Es la misma cuenta antes y después de guardar la cotización.' },
          { term: 'Línea gris', def: 'Los pasos del precio, de la lista al precio final: «lista $26.94 → volumen $24.79».' },
          { term: 'Importe', def: 'Cantidad por precio, a centavos como Kepler (el precio se guarda por unidad base). Si el cliente tiene descuento, el importe ya trae su parte —repartida para que la suma sea el total, igual que en la hoja— y abajo se ve el de Kepler antes del %.' },
        ],
      },
    ],
  },
  // `[AB.PM.4]` El pedido a mano de Autoabasto (anexo PM del 2026-11-26). Lo lee quien pide en la
  // sucursal: palabra llana. Cada definición está anclada a la cuenta real (`alcanceDelRenglon`,
  // `propuestaDelRenglon`, `rechazoDelTraspaso`, `partirCaptura`), no a lo que la etiqueta sugiere.
  'almacen-autoabasto-a-mano': {
    title: 'Pedir a mano — lo que el sugerido no pidió',
    intro: 'Aquí pides lo que tú sabes y el sistema no: un pedido grande de un cliente, algo nuevo, algo que se acabó hoy. Eliges a qué sucursal se lo pides, buscas el producto y lo agregas. Al mandarlo, cada sucursal recibe su pedido en Kepler ya autorizado y entra a Surtido, Checado y Embarque, igual que el que hoy tecleas allá. Todo se guarda solo.',
    groups: [
      {
        heading: 'Lo que ves de cada producto',
        entries: [
          { term: 'Alcance', def: 'Cuántos días te dura lo que tienes, más lo que ya viene, más lo que pides, al ritmo de venta de los últimos 30 días (venta de 30 días ÷ 30.4 = venta de un día). Es la misma cuenta de Pedido de Compras. Se ve como «hoy → con lo que pides». Sin venta en 30 días no se mide: no es cero.' },
          { term: 'Tope de 45 días', def: 'Ningún renglón debería dejarte más de 45 días de mercancía. Si lo pasa, el renglón lo dice, pero no te impide pedirlo: el tope gobierna lo que el sistema sugiere, no lo que tú decides.' },
          { term: 'Hay allá', def: 'Lo que tiene la sucursal a la que le pides, en su unidad base. Es un dato, no un candado: puedes pedir aunque allá haya poco.' },
          { term: 'Ya viene', def: 'Lo que ya te pidieron a otra sucursal (pedido abierto de 7 días o menos) y lo embarcado que todavía no recibes. Cuenta para el alcance. El folio y por dónde va se ven en «Lo que te va a llegar» de tu mesa.' },
          { term: 'Lo que te proponemos', def: 'Lo que falta para cubrir los días que pide tu sucursal (21 en las que no surten a otras), con la regla de media caja de Pedido de Compras: media caja o más, en cajas cerradas; menos, en la unidad más chica, entera. Lo puedes cambiar.' },
        ],
      },
      {
        heading: 'Reglas',
        entries: [
          { term: 'Un producto, una vez', def: 'Si un producto ya va en tu pedido sugerido y lo pides aquí, sale del sugerido para que no te llegue dos veces. Si lo quitas de aquí, vuelve al sugerido.' },
          { term: 'Sólo unidades enteras', def: 'Se pide en las presentaciones de Kepler (caja, paquete, pieza, kilo), en números enteros. Una presentación que no da unidades enteras —como un bulto de 19.75 kilos— no se ofrece: el pedido se escribe en la unidad base y Kepler sólo la acepta entera.' },
          { term: 'Kepler lo rechazaría', def: 'Para escribir el pedido, la caja que usa la Suite en tu sucursal tiene que ser la misma de la ficha de la sucursal que surte. Si no lo es (o si falta), Kepler rechazaría el pedido ENTERO. Por eso ese renglón se queda fuera del envío y lo dice, para no tumbar a los demás. Se corrige la ficha en Kepler o se pide a otra sucursal.' },
          { term: 'Compras', def: 'Lo que ninguna sucursal tiene se le pide a Compras. Por ahora se queda en tu pedido a mano con «ruta por confirmar»: no sale hasta que Compras pueda confirmar a quién se le pide.' },
          { term: 'Si te equivocas', def: 'Un pedido ya mandado se cancela en Kepler: la Suite todavía no cancela un pedido de sucursal.' },
        ],
      },
    ],
  },
  // `[AB.28]` La mesa de Autoabasto (`/almacen/autoabasto`). La lee el almacenista y el encargado de
  // sucursal: palabra llana, nada de nombres de columna. Cada definición está anclada a la cuenta real
  // (`armarRenglon` en libs/contracts y FASE_AB §16.8), no a lo que la etiqueta sugiere.
  'almacen-autoabasto': {
    title: 'Autoabasto — qué le falta a tu almacén y qué pides',
    intro: 'Una sola pantalla: producto por producto, cuánto le falta a tu almacén para llegar a su objetivo, qué parte ya viene en camino, a quién se le pide y cuánto va en tu pedido. El sistema ya armó el pedido; tú corriges con − / + lo que haga falta y lo mandas a Compras.',
    groups: [
      {
        heading: 'Tu pedido',
        entries: [
          { term: 'A pedir', def: 'Lo que falta neto, redondeado a la unidad en que se captura en Kepler (cajas completas si es media caja o más; si no, la unidad menor). Lo puedes teclear o mover con − / +. Con el teclado, como en el pedido de Compras: ↑ ↓ o Enter cambian de renglón y ← → suben o bajan uno. Si te alejas más de 20% de lo sugerido, eliges el motivo. Cada cambio se guarda solo.' },
          { term: 'Venta por mes', def: 'Al tocar la venta de 30 días se abre la venta de los últimos 13 meses de ese producto en tu almacén, contra el mismo mes del año anterior: la barra es la venta en pesos y el número, las cajas. Es el mismo globo que usa Compras en su pedido.' },
          { term: '¿Hasta dónde pides?', def: 'Qué posiciones entran al pedido: agotado, bajo mínimo, bajo reorden u otros. Lo que no marques se ve en «Todos», pero no se pide ni se manda.' },
          { term: 'En tu pedido', def: 'Lo que entra al pedido ahora: posición marcada, con cantidad y que no hayas mandado ya a Compras. Es lo que sale con «Enviar a Compras» y en el PDF del pedido.' },
          { term: 'Mínimo, reorden y máximo', def: 'La política del almacén para ese producto, en cajas. Debajo del mínimo está en riesgo; debajo del reorden toca pedir; arriba del máximo sobra. Explican la posición.' },
          { term: 'Entrega', def: 'Cuándo vuelve a surtir quien se lo pide, según la cadencia de su canal. Sirve para saber si alcanza lo que hay hasta entonces.' },
        ],
      },
      {
        heading: 'Las columnas',
        entries: [
          { term: 'Objetivo', def: 'Lo que el almacén debería tener: la venta diaria del producto por los días de cobertura del almacén (21 en sucursales, 30 en matrices y CEDIS), ajustada por temporada.' },
          { term: 'Falta', def: 'Objetivo menos existencia. Es lo que falta antes de contar lo que ya viene en camino.' },
          { term: 'Ya viene', def: 'Lo que ya está pedido a tu matriz (pedido abierto de 7 días o menos) más lo que ya se embarcó y todavía no recibes. Se resta de lo que falta. En «Lo que te va a llegar», cada pedido o embarque se abre para ver qué productos trae y cuánto, como se capturó en Kepler.' },
          { term: 'Falta neta', def: 'Lo que falta después de restar lo que ya viene. Es lo que de verdad hay que pedir.' },
          { term: 'Surte', def: 'A quién se le pide este producto: tu matriz (traspaso) o el proveedor (compra), según el canal configurado. «Sin ruta» quiere decir que no hay canal: no se sabe a quién pedírselo.' },
          { term: 'Posición', def: 'Dónde está la existencia contra la política del almacén: agotado, bajo mínimo, bajo reorden, sano o sobrestock. Decide qué tan urgente es.' },
        ],
      },
      {
        heading: 'Los estados',
        entries: [
          { term: 'Falta por pedir', def: 'Le falta y lo que ya viene no alcanza: lo que queda nadie lo ha pedido todavía (ni pedido abierto, ni embarque en camino, ni plan de Compras). Puede que ya venga una parte; la explicación del renglón dice cuánto. Es lo primero que hay que revisar.' },
          { term: 'Lo pediste a Compras', def: 'La sucursal ya lo mandó a Compras con «Enviar a Compras» y la requisición sigue viva: por aprobar, o aprobada hace 7 días o menos. No se resta (cuenta hasta que esté en Kepler) y no se puede volver a mandar. Si Compras la rechaza, vuelve a «Falta por pedir» y en «Lo que te llega» se ve el motivo.' },
          { term: 'Compras lo planeó', def: 'Le falta y Compras ya lo planeó en su pedido general, pero todavía no es un pedido en Kepler. No se resta: mientras no esté en Kepler, la matriz no lo surte.' },
          { term: 'Estado «Ya viene»', def: 'Lo que ya está pedido o en camino cubre todo lo que falta. No hay que hacer nada más que recibirlo.' },
          { term: 'Valor sin medir', def: 'Cuando el costo de compra de un producto no cuadra con su unidad, su valor no se suma: se cuenta aparte. Las cantidades sí son válidas.' },
        ],
      },
    ],
  },
  // `[PR.V4]` El motor habla con siete verbos y cinco grados de certeza, y ninguno es obvio.
  // Siete roles lo leen (compras, finanzas, marketing, direccion, gerente_compras y dos mas) y
  // ninguno es tecnico, asi que el registro de TODO este topico es palabra llana: nada de
  // "veredicto", "coeficiente" ni nombres de columna. Cada definicion esta anclada a la regla
  // real de `analytics.v_price_action`, no a lo que la etiqueta sugiere.
  // `[PR.X2]` Para qué sirve el módulo y cómo se encadenan sus tres pantallas. Es un topico
  // aparte del vocabulario (`motor-margen`) y del de la medición externa (`competencia`): esos
  // dos explican QUÉ significa cada palabra, y éste explica QUÉ HACÉS, en qué orden y con quién.
  // Se escribió porque la pregunta llegó tal cual: «¿y para qué sirve este motor?».
  'control-de-margen': {
    title: 'Control de margen — para qué sirve y cómo se usa',
    intro: 'Cada producto tiene su propio precio en cada plaza, y son decenas de miles de combinaciones: nadie puede revisarlas una por una. El módulo las mira todas una vez al día y dice UNA sola cosa de cada una — qué se puede hacer con ese precio, cuánto vale hacerlo, y qué tan en firme está esa afirmación. No cambia ningún precio: la captura sigue siendo en Kepler, a mano. Es un triage, no un ejecutor.',
    groups: [
      {
        heading: 'Las tres pantallas, y por qué son tres',
        entries: [
          { term: 'Motor', def: 'Dice QUÉ MOVER. Revisa cada producto en cada plaza y propone una acción, con el dinero que mueve y la certeza que tiene. Es por donde se empieza.' },
          { term: 'Competencia', def: 'Dice SI EL MERCADO TE ACOMPAÑA. El motor mira sólo números propios: puede proponerte subir un precio en una categoría donde ya venías perdiendo terreno. Esta pantalla trae la medición mensual de afuera para que esa decisión no se tome a ciegas.' },
          { term: 'Experimentos', def: 'Dice SI TE ANIMÁS. Es lo ÚNICO que convierte una acción de "efecto no medido" a medida. Sin esto, subir precio es una apuesta razonada; con esto, es una decisión con evidencia.' },
        ],
      },
      {
        heading: 'Lo que hay que leer del tablero, y casi nadie lee',
        entries: [
          { term: 'Que la mayoría no diga nada está BIEN', def: 'Medido el 2026-10-01: de 86,233 combinaciones, 64,062 — tres de cada cuatro — salen como "sin acción defendible". No es que el motor falle: es que prefiere callarse antes que inventar una recomendación. Un motor que propone algo en todas las filas no sirve para priorizar.' },
          { term: 'La acción que más dinero mueve es la MENOS segura', def: 'Medido el mismo día: "subir el precio" mueve $333 mil, más que las otras tres juntas — y su certeza es "efecto no medido". La cuenta supone que el cliente sigue comprando igual después del alza, y eso nadie lo comprobó. Por eso existe la pestaña de Experimentos.' },
          { term: 'Las acciones aritméticas son las que se pueden tomar hoy', def: 'Revisar el costo y corregir la escalera no dependen de adivinar qué hace el cliente: la cuenta se cierra sola. ⚠️ La escalera no tiene un monto de 30 días: lo que se publica es la venta que queda expuesta, y por eso va aparte y sin barra. Aterrizar el precio ya no está aquí (decisión del 2026-10-30): el alza es tan chica que se supone que no se nota, pero nadie midió si el volumen se mueve.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'El proceso del Motor — de la cola a Kepler',
        kind: 'fix',
        intro: 'Todo se captura en Kepler. Esta pantalla no escribe ningún precio.',
        steps: [
          'El motor lee una vez al día el costo, el precio, la venta de 30 días y la existencia, directo del ERP. La pantalla dice a qué hora se calculó.',
          'Para cada producto en cada plaza prueba sus reglas EN ORDEN y se queda con la primera que aplica. Por eso cada renglón dice una sola cosa y no una lista de sugerencias.',
          'Le pone precio a esa acción: cuántos pesos mueve. Y le pone certeza, que es lo que decide si le crees.',
          'Ordena la cola por dinero, de mayor a menor, y de entrada muestra sólo lo que se puede mover hoy. Las bloqueadas se cuentan y se ven con «Incluir bloqueadas».',
          'Tú abres el renglón: ahí está la historia del costo contra la venta, y qué pasó las veces anteriores que se tocó ese precio.',
          'Simulas un precio nuevo. El simulador te dice el margen que quedaría, dónde aterriza el número, y cuánto volumen tendrías que perder para que el cambio te deje peor que como estás.',
          'Si convence, lo capturas en Kepler. El motor lo ve en la corrida siguiente.',
        ],
      },
      {
        heading: 'El proceso del Experimento — por qué hace falta y cómo corre',
        kind: 'info',
        intro: 'Sirve para una sola pregunta: si subo el precio, ¿deja de comprar? Diseñar NO cambia ningún precio.',
        steps: [
          'Eliges la terminación a probar y en qué rangos de precio. El motor parte las celdas elegibles en dos mitades parejas.',
          'Una mitad es TRATAMIENTO y lleva el precio nuevo. La otra es CONTROL y se queda exactamente igual. El control es lo que compra el calendario: si subes en diciembre y la venta sube, sin control no sabes si fue el precio o fue diciembre.',
          'El reparto es al azar pero REPRODUCIBLE: la semilla queda guardada, así que cualquiera puede rehacerlo y verificar que no se eligieron a dedo las celdas convenientes.',
          'Capturas en Kepler SÓLO las del tratamiento, y vas marcando cada una conforme la aplicas.',
          'Pasada la ventana, el sistema compara el volumen de las dos mitades y da uno de cuatro resultados: no inferior, inferior, no concluyente, o abortado.',
          'Los rangos marcados NO ALCANZA no se corren a propósito: arriba de $100 el margen que el negocio tolera es tan chico que harían falta más de cien mil celdas por mitad, y hay mil. Correrlo igual daría "no concluyente", que se lee como "no funciona" y no es lo mismo.',
        ],
      },
      {
        heading: 'El proceso de Competencia — qué preguntarle antes de mover un precio',
        kind: 'info',
        intro: 'Sale de la medición mensual de ISCAM, que mide a un panel de mayoristas y nos incluye. Restando lo nuestro queda lo que vendió el resto del canal.',
        steps: [
          '¿Cuánto peso tengo en esa categoría? Con una parte grande el precio lo pones tú; con una chica lo tomas del mercado. No es lo mismo decidir que seguir.',
          '¿Estoy caro o barato en esa marca? La pantalla compara nuestro precio implícito contra el del resto del canal, y dice con palabras si la comparación se sostiene o si vendemos tan poco de esa marca que el número es ruido.',
          '¿El terreno se está moviendo? Si el mercado de esa categoría creció y nosotros caímos, subir el precio ahí empuja en la dirección en la que ya venías perdiendo.',
          '¿Hay marcas que el canal compra y nosotros no vendemos? Ahí no hay nada que corregir de precio: es surtido, y es una conversación con compras.',
          'Lo que esta pantalla NO puede decirte es QUIÉN vende a ese precio: el panel esconde los nombres. Los competidores con nombre y domicilio salen de otra fuente y esa no dice cuánto vende nadie.',
        ],
      },
    ],
  },
  competencia: {
    title: 'Competencia — de dónde sale cada número',
    intro: 'Todo lo de esta pantalla viene de ISCAM, la medición de mercado que llega una vez al mes. ISCAM mide a un panel de mayoristas, nos incluye a nosotros, y devuelve cuánto se vendió de cada marca. Restando lo nuestro queda lo que vendió el resto del canal: eso es "la competencia" acá.',
    groups: [
      {
        heading: 'Qué quiere decir cada columna',
        entries: [
          { term: 'Competencia', def: 'Lo que vendió TODO EL RESTO del canal bajo esa marca: el mercado medido menos lo nuestro. Cuando el panel mide menos mercado que venta nuestra, los dos números se contradicen y la resta no significa nada: ahí dice un guion, no cero.' },
          { term: 'Precio nuestro / Precio competencia', def: 'No es un precio de lista ni de etiqueta. Es el precio IMPLÍCITO: el dinero dividido entre las unidades. ISCAM no publica precios, así que éste se deduce. Sirve para comparar nuestra marca contra la misma marca en el resto del canal, y para nada más: dos marcas distintas no se pueden comparar entre sí porque la unidad en que se mide cada una no está verificada.' },
          { term: 'Dif.', def: 'Cuánto por ciento más caro o más barato vendemos nosotros esa marca, contra lo que cobró el resto del canal.' },
          { term: 'Share', def: 'Qué parte de esa marca o categoría vendimos nosotros. Con 16% de una categoría el precio lo ponemos; con 2% lo tomamos. Es la diferencia entre fijar precio y seguirlo.' },
          { term: 'Creció la competencia', def: 'Cuántos pesos MÁS vendió el resto del canal contra el mes anterior. Se ordena por esto y no por tamaño de mercado, porque el tamaño pondría arriba a los gigantes donde este mes no pasó nada.' },
        ],
      },
      {
        heading: 'Qué tan en firme está el precio',
        entries: [
          { term: 'Medida', def: 'Vendemos suficiente de esa marca como para que nuestro precio promedio sea estable. Es el caso en que la comparación se sostiene.' },
          { term: 'Poca venta nuestra', def: 'Vendemos tan poco de esa marca que nuestro precio promedio salta con cualquier movimiento. El número se publica igual, pero con esta marca al lado: la diferencia contra la competencia puede ser real o puede ser ruido. Medido: con menos del 10% de participación la dispersión se cuadruplica.' },
          { term: 'No calculable', def: 'Falta uno de los dos lados de la división. Se dice así en vez de mostrar un cero, porque un cero se leería como "vendemos al mismo precio".' },
        ],
      },
      {
        heading: 'Lo que esta pantalla NO puede decirte',
        entries: [
          { term: 'Quién vende a ese precio', def: 'ISCAM esconde los nombres de los mayoristas de su panel. Sabemos cuánto vende la competencia en total, nunca cuál de ellos. Los competidores con nombre y domicilio salen de otra fuente (el censo de INEGI), y esa fuente no dice cuánto vende nadie. No hay manera de cruzarlas, y no se inventó una.' },
          { term: 'El precio de anaquel', def: 'Nadie publica los precios del mayoreo de dulce. Se buscó: PROFECO no trae código de barras, mide en supermercados y de nuestras plazas sólo cubre Morelia; Mercado Libre bloquea el acceso.' },
          { term: 'Por qué el share cambia según el filtro', def: 'Porque hay dos universos y los dos son ciertos. En Mayoreo Puro, que es donde vendemos, la participación es más alta; en el mayoreo total es más baja, porque incluye subcanales donde no vendemos nada. Cuál de los dos se publica es una decisión que todavía no se tomó.' },
          { term: 'Qué tanto confiar en lo nuestro', def: 'A ISCAM se le mandan todas las salidas, traspasos entre sucursales incluidos. Comparado contra nuestros libros, sobre las mismas sucursales, nos sobra alrededor de un 10% que sigue sin explicarse.' },
        ],
      },
    ],
  },
  'motor-margen': {
    title: 'Motor de margen — qué significa cada cosa',
    intro: 'La pantalla mira cada producto en cada plaza y dice UNA cosa que se puede hacer con su precio, cuánto vale y qué tan en firme está. No cambia ningún precio: la captura sigue siendo en Kepler.',
    groups: [
      {
        heading: 'Las siete cosas que puede decir, en el orden en que las decide',
        entries: [
          { term: 'Corregir la escalera', def: 'La caja sale MÁS CARA por pieza que comprar sueltas. Es un error de catálogo: le estás cobrando más a quien compra más. ⚠️ Hoy la alarma se dispara también por diferencias de UN CENTAVO, que no se pueden corregir porque los precios se guardan al centavo: 248 de los 696 casos difieren un centavo o menos (la más chica, seis diezmilésimas de peso) y se llevan $76,610 de la cola, contra $2,138 de las 349 que sí están rotas de verdad, algunas por más de $340 por pieza.' },
          { term: 'Revisar el costo', def: 'El costo de hoy se apartó 5% o más del costo con el que se fijó el precio, y nadie tocó el precio en 90 días. No dice cuánto subir: dice que el número con el que se decidió ya no es el de ahora.' },
          { term: 'Liberar capital', def: 'El producto está en sobrestock o parado, y hay inventario que se puede mover bajando el precio. Es una regla de almacén, no una medición de precio: el motor no sabe cuánto hay que bajar, y por eso no propone un precio.' },
          { term: 'Precio atípico', def: 'Para llegar al siguiente precio redondo habría que subirlo más del 20%. No es mercancía ordinaria: suelen ser recargas, servicios o productos de paso. Se aparta a propósito y no se propone nada, porque falta la marca de PRECIO PACTADO, que no existe en el sistema.' },
          { term: 'Aterrizar el precio', def: 'El precio está a un pelo de un número redondo y la subida queda por debajo de lo que solemos mover ese precio. Por ejemplo, de $6.95 a $6.99. Es la de menor riesgo de las que suben precio. ⚠️ Que el cliente no lo note es un supuesto: el efecto en el volumen no se ha medido, y por eso su certeza es «efecto no medido». Lo mide el experimento.' },
          { term: 'Subir el precio', def: 'Hay espacio hasta el siguiente precio redondo y el producto vende. ⚠️ No se sabe qué pasa con el volumen: el motor calcula cuánto ganarías si nadie deja de comprar, pero no si alguien deja de comprar. Es lo mismo que en aterrizar, con un alza que sí se nota.' },
          { term: 'Sin acción defendible', def: 'Ninguna de las seis anteriores aplica. Es el resultado de la mayoría de los renglones, y está bien que lo sea: el motor prefiere callarse a inventar una recomendación.' },
        ],
      },
      {
        heading: 'Qué tan en firme está lo que dice',
        entries: [
          { term: 'Aritmética', def: 'La cuenta se cierra sola y no depende de adivinar nada. Si el motor dice esto, el número es el número.' },
          { term: 'Efecto no medido', def: 'La cuenta está bien, pero supone que el cliente compra lo mismo después del cambio. Nadie lo ha comprobado: el experimento que lo mediría existe y no se ha corrido.' },
          { term: 'Regla de operación', def: 'No sale de medir precios sino de una política de inventario. Vale, pero el motor no puede calcular cuánto conviene mover.' },
          { term: 'Fuera de alcance', def: 'El motor detecta algo raro y se declara incompetente a propósito, porque le falta un dato que nadie captura.' },
          { term: 'Sin evidencia', def: 'No hay con qué sostener una recomendación. No significa que el precio esté bien: significa que no se sabe.' },
        ],
      },
      {
        heading: 'Las palabras de las columnas',
        entries: [
          { term: 'En juego 30 días', def: 'Lo que cambia en 30 días si se toma la acción. Al aterrizar o subir: la venta por el alza al precio propuesto. Al revisar el costo: la venta por lo que se movió el costo. ⚠️ Supone que se vende lo mismo; sirve para ordenar, no para prometer. En la escalera dice «venta» y en el inventario «saldo»: son otras unidades y no se comparan con éstas.' },
          { term: 'Margen vs meta', def: 'El margen que de verdad se cobró, contra el que la ficha del producto fija como objetivo. La diferencia va en puntos: +2 pp significa dos puntos de margen arriba de la meta.' },
          { term: 'Escalera', def: 'Los escalones de venta del mismo producto: pieza, paquete, caja. Cada escalón tiene su precio, y el de arriba debería salir más barato por pieza.' },
          { term: 'Umbral de percepción', def: 'Cuánto solemos mover un precio en ese rango: la mediana de nuestros propios cambios (0.16 % abajo de $10; 6.48 % entre $100 y $500). Separa aterrizar de subir. ⚠️ No es una medición de cómo reacciona el cliente: se supone que un alza menor no se distingue del movimiento habitual.' },
          { term: 'Inventario en sobrestock', def: 'La existencia de esos productos, valuada al costo con el que Kepler valúa el inventario. Es un saldo, no dinero que se mueve en 30 días: por eso va aparte y sin barra. ⚠️ Es la existencia ENTERA, no lo que sobra: cuánto de eso es excedente depende de una cobertura objetivo que nadie ha fijado. Para compararlo con los otros montos haría falta saber cuánto cuesta tener el dinero parado, y ese dato tampoco existe.' },
          { term: 'Con bloqueo', def: 'El renglón tiene una razón para no tocarse ahora: por ejemplo sin existencia, o el precio se movió hace menos de 21 días. De entrada la cola no las muestra, porque tapaban lo que sí se puede mover (de los primeros 200 renglones, 137 estaban bloqueados). Se cuentan siempre y se ven con «Incluir bloqueadas».' },
          { term: 'Pierde terreno en su categoría', def: 'Frena SÓLO «Subir el precio». Según ISCAM, en esa categoría nuestra participación bajó mientras la competencia creció: el terreno que perdemos se lo lleva otro, y subir el precio empuja en esa dirección. El dato es de ISCAM, llega una vez al mes, y el bloqueo dice de qué mes es. ⚠️ Cubre los productos cuyo código de barras está en la taxonomía de ISCAM (cerca del 40 % de la venta de «subir»); el resto no tiene ese dato, lo que no quiere decir que no pierda terreno.' },
          { term: 'En N plazas de esta página', def: 'El mismo producto con la misma decisión y el mismo precio en varias plazas, juntas en un renglón. Dice de esta página porque agrupa sólo lo que cabe en ella: las plazas que venden poco pueden quedar fuera del corte.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Cómo se corrige cada cosa',
        kind: 'fix',
        intro: 'Todo se captura en Kepler. Esta pantalla no escribe nada.',
        steps: [
          'Escalera: ajustar el precio de la caja para que, dividido entre las piezas que trae, quede por debajo del precio de la pieza suelta.',
          'Costo: revisar el costo del producto en la ficha y, si cambió de verdad, volver a decidir el precio con el número nuevo.',
          'Aterrizar o subir: cambiar el precio en la ficha de esa plaza. El motor propone el número redondo más cercano hacia arriba.',
          'Liberar capital: es decisión de compras y almacén, no de precio a secas.',
        ],
      },
      {
        heading: 'Lo que esta pantalla NO puede responder',
        kind: 'info',
        steps: [
          'Qué precio tiene la competencia en ESTE producto: ISCAM lo mide por marca, no por producto (está en la pestaña Competencia), y de precio de anaquel no hay fuente — el catálogo público de PROFECO cubre el 0% de nuestros productos.',
          'Cuánto volumen se pierde al subir un precio: el experimento que lo mediría está construido y no se ha corrido.',
          'Cuánto cuesta tener el dinero parado: nadie ha fijado esa tasa, y por eso el capital no se puede ordenar contra los demás montos.',
        ],
      },
    ],
  },

  // IC.12 — la pantalla acumuló cuatro vistas y cada una trajo su propio vocabulario. Cuatro
  // roles la leen (almacén cuenta, compras concilia, prevención investiga, dirección mira el
  // total) y ninguno usa las mismas palabras para lo mismo.
  'inventario-diferencias': {
    title: 'Diferencias de inventario — guía',
    intro: 'Cuatro preguntas sobre el mismo hecho: qué descuadró (Diferencias), qué toca contar (Programa), qué descuadra SIEMPRE (Reincidencia) y a dónde se fue la mercancía (Conciliación). Todo sale del ERP: acá no se captura nada.',
    groups: [
      {
        heading: 'Lo básico, que no significa lo que parece',
        entries: [
          { term: 'Sobrante', def: 'Se contó MÁS de lo que el sistema decía. Suena bueno y casi nunca lo es: suele ser una entrada sin registrar, una unidad mal declarada o un error de captura.' },
          { term: 'Faltante', def: 'Se contó MENOS. Es lo que normalmente se llama merma, pero cuidado: el descuadre contra el ERP arrastra errores viejos. El faltante REAL del período está en Conciliación.' },
          { term: 'Carga inicial', def: 'Cuando una sucursal migra de Wincaja a Kepler, el ERP emite una captura y una entrada que cuadran línea por línea. NO es un conteo ni un descuadre: son $30.8M en el histórico y por eso están fuera por default.' },
          { term: 'Cobertura', def: 'Cuántos SKUs con existencia quedaron SIN contar en ese evento. Sin este número, el descuadre se lee como si fuera el del almacén entero, y el trimestral de Kepler deja fuera entre el 7% y el 31% según la sucursal.' },
          { term: 'Debía haber', def: 'DERIVADO, no un dato de Kepler: el ERP guarda lo contado y emite la diferencia, nunca el teórico. Se reconstruye restando. Sale con guion cuando el ajuste excede lo capturado, que pasa en el 7% de los casos.' },
        ],
      },
      {
        heading: 'Reincidencia — dos ejes, y hacen falta los dos',
        entries: [
          { term: 'Retiene', def: 'Cuánto del descuadre NO se compensó entre un conteo y otro. Un SKU puede mover millones y devolverlos: eso es unidad o captura, no mercancía perdida.' },
          { term: 'Se compensa', def: 'Entra y sale: el dinero vuelve. Huele a error de captura o a unidad mal declarada, no a faltante. Mandar a alguien al anaquel por uno de estos es perder el día.' },
          { term: 'Merma', def: 'Falta siempre y no vuelve. Es el caso que sí hay que ir a ver.' },
          { term: 'Sobra', def: 'Sobra siempre y no vuelve: entradas sin registrar, o una unidad declarada más chica de la real.' },
          { term: 'Un evento / sostenido', def: 'El segundo eje, y el que decide a quién se persigue. «Un evento» = un solo conteo explica casi todo el desvío, o sea un hecho puntual (una captura mal hecha). «Sostenido» = pasa en todos los conteos. Descuadrar seguido y perder seguido NO son lo mismo.' },
        ],
      },
      {
        heading: 'Conciliación — a dónde se fue la mercancía',
        entries: [
          { term: 'La cadena', def: 'Había (lo contado la vez anterior) + Entró (compras y traspasos recibidos) − Salió (ventas y traspasos enviados) = Debía quedar. Contra lo que se contó ahora.' },
          { term: 'Falta sin explicar', def: 'La diferencia que los movimientos NO justifican. Ésta sí es la merma del período: mercancía que estaba, se movió y no llegó. Es distinta del faltante contra el ERP.' },
          { term: 'Sin recontar', def: 'Estaba en el primer conteo y no en el segundo. Su diferencia es DESCONOCIDA, no cero. Si son la mayoría, el total de arriba no mide el almacén — el peor período tiene 2,265 de 2,403.' },
          { term: 'Debía quedar imposible', def: 'Salió más de lo que el conteo anterior decía que había, así que el resultado da negativo. Significa que falta una entrada sin capturar. No es simétrico: sólo puede inflar el sobrante, nunca la merma.' },
          { term: 'Sin comparación posible', def: 'Un almacén necesita DOS conteos del MISMO almacén para conciliarse. Padre Hidalgo tiene dos capturas pero una es de la tienda y otra de la Ruta 28: compararlas sería mezclar cosas distintas.' },
        ],
      },
      {
        heading: 'Programa — qué toca contar',
        entries: [
          { term: 'Los tres ritmos', def: 'Trimestral lo hace Kepler solo y nosotros lo LEEMOS. Semanal es la ola rotativa. Diario son los de clase A del ABC.' },
          { term: 'La ola', def: 'El catálogo se parte en olas y cada una se cuenta en su turno, de modo que en un ciclo completo se cubra todo sin contar todo el mismo día.' },
          { term: 'Score', def: 'Prioridad de 0 a 1 combinando cuatro señales: clase ABC, venta reciente, inventario parado y descuadre histórico. Los pesos se reparten sólo entre las señales DISPONIBLES, para que un almacén sin historia no salga siempre al final.' },
          { term: 'Señales n/4', def: 'Cuántas de las cuatro se pudieron medir para ese SKU. Con menos señales el score es menos confiable, y por eso se muestra.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Encontré un faltante grande. ¿Qué hago?',
        kind: 'fix',
        steps: [
          'Mira primero la Conciliación de ese almacén: si el movimiento lo explica, no hay nada que investigar.',
          'Si sigue sin explicarse, revisa en Reincidencia si ese SKU es «sostenido» o «un evento». Un evento aislado casi siempre es una captura, y se resuelve mirando ESE conteo.',
          'Si es sostenido y siempre falta, ahí sí corresponde abrir expediente en Prevención.',
        ],
      },
      {
        heading: '¿Por qué un número sale con guion?',
        kind: 'info',
        steps: [
          'Un guion NUNCA es cero: significa que ese dato no se pudo medir, y el motivo aparece al pasar el cursor.',
          'Los tres motivos habituales: el SKU no se volvió a contar, el ajuste del ERP excede lo capturado, o no hay suficientes conteos para calcular una tasa.',
          'Un cero sí es un cero medido. La diferencia importa: «no había» y «no se sabe» son afirmaciones distintas.',
        ],
      },
    ],
  },

  // RE.16 — la pantalla con más jerga del proyecto no tenía ninguna ayuda. Cuatro roles
  // distintos leen los mismos números y cada uno les daba un nombre propio.
  'compras-entradas': {
    title: 'Facturas de entrada — guía',
    intro: 'Cada orden de entrada de Kepler necesita su factura del proveedor en PDF. La sucursal la captura, un revisor la valida o la devuelve, y Orden de entrada mira la red completa. No escribe nada en Kepler: es evidencia.',
    groups: [
      {
        heading: 'Los cuatro estados del papel (mismos nombres en todas las pantallas)',
        entries: [
          { term: 'Sin factura', def: 'Kepler registró la entrada y todavía no hay PDF. Es lo que le toca a la sucursal.' },
          { term: 'Por revisar', def: 'Ya se subió el PDF y espera decisión del revisor. El reloj ahora es de él, no de la sucursal.' },
          { term: 'Validada', def: 'El revisor la aceptó: el expediente cierra y sostiene el pago.' },
          { term: 'Devuelta', def: 'El revisor la rechazó con un motivo (ilegible, no corresponde, el total no cuadra, falta una hoja, duplicada). Vuelve a la sucursal, que la corrige y la sube de nuevo. Es el único camino de regreso.' },
        ],
      },
      {
        heading: 'Descartada — la salida para lo que nunca va a tener factura',
        entries: [
          { term: 'Para qué está', def: 'Devolver le pide a la sucursal que suba algo que sí existe. Pero un traspaso entre sucursales o una entrada en $0 no tienen proveedor externo que facture: sin esta salida se quedan Sin factura para siempre e inflan el atraso de esa sucursal.' },
          { term: 'Quién puede', def: 'Sólo quien valida. Si el que tiene que subir la factura pudiera declarar que no hace falta, la cobertura sería autoevaluación.' },
          { term: 'Los motivos', def: 'Traspaso entre sucursales (el proveedor es otra sucursal, código TI…) · Cancelada o capturada por error en el ERP · Ya está capturada en otra orden · Entrada sin costo ($0: muestra, bonificación, corrección) · Otro, que obliga a escribir por qué.' },
          { term: 'Qué le pasa al número', def: 'Sale del denominador del % comprobado, pero se sigue contando aparte en su propia columna. Si sólo restara, descartar sería el camino más corto al 100%.' },
          { term: 'Reactivar', def: 'Deshace el descarte y la entrada vuelve a pedir factura. Pasa: se descarta como traspaso y después aparece el papel. Las dos decisiones quedan en el historial.' },
          { term: 'No se descarta con factura subida', def: 'Si el PDF ya está, la respuesta es validarlo o devolverlo. Descartarlo borraría del tablero un expediente que sí existe.' },
        ],
      },
      {
        heading: 'El cuadre',
        entries: [
          { term: 'Cuadra', def: 'El total que el OCR leyó en la factura coincide con el de Kepler dentro de la tolerancia (configurable en Ajustes, hoy centavos).' },
          { term: 'Δ (descuadre)', def: 'La diferencia entre el papel del proveedor y lo que Kepler registró. No siempre es error: puede ser una nota de crédito o una devolución posterior.' },
          { term: 'Cuadra con oficinas', def: 'El importe no casa con la captura de la sucursal pero sí con la de oficinas de la misma recepción. Se acepta: es la misma compra vista por dos capturas.' },
          { term: 'Vencida', def: 'Pasó su plazo. Hay dos plazos distintos a propósito: el de la sucursal para subir y el del revisor para decidir (Ajustes).' },
        ],
      },
      {
        heading: 'Capturada dos veces (gemelas)',
        entries: [
          { term: 'Por qué pasa', def: 'La misma recepción se captura en el Kepler de la sucursal y otra vez en el de oficinas (servidor 9.95, sucursal 00). La de la sucursal es la buena: trae los productos y movió inventario.' },
          { term: 'Par', def: 'Las dos copias enlazadas. Mientras andan sueltas, esa compra se cuenta dos veces y a la sucursal se le puede pedir evidencia de algo ya cubierto.' },
          { term: 'Automático vs por dictaminar', def: 'El motor corre cada 5 minutos y enlaza solo lo que puede defender (mismo importe, día y proveedor, o un solo renglón de concepto). Lo dudoso queda esperando que una persona decida, y esa decisión el motor nunca la sobrescribe.' },
          { term: 'Es la misma / Son distintas', def: 'Confirmar deja de contar la copia de oficinas. Rechazar la devuelve a contar como compra propia de oficinas y el motor no la vuelve a proponer.' },
        ],
      },
      {
        heading: 'Cobertura por sucursal',
        entries: [
          { term: '% comprobado', def: 'Órdenes con factura sobre el total del periodo. Se mira por sucursal y no en global: CEDIS pesa el 74% del volumen y puede tapar a una sucursal que lleva tres semanas sin subir nada.' },
          { term: 'Quién sube', def: 'Las personas con permiso de subir en esa sucursal. Vacío no significa que nadie trabaja: significa que falta el permiso, y son dos conversaciones distintas.' },
          { term: 'Antigüedad p50 / p90', def: 'La mitad de lo pendiente lleva p50 días o más; el 10% peor, p90. El promedio esconde la cola larga, que es la que hay que perseguir.' },
          { term: 'Rezago', def: 'Órdenes anteriores al arranque del proceso. Nunca van a tener comprobante, así que se cuentan aparte: si entraran al %, el número dejaría de servir para exigirle a nadie.' },
        ],
      },
      {
        heading: 'El documento',
        entries: [
          { term: 'Sólo PDF', def: 'Un expediente que sostiene un pago no se sostiene con una foto torcida de una hoja de tres. El escáner de oficina ya produce PDF; desde el celular, la app de Archivos o Cámara escanea a PDF, endereza la hoja y junta varias en un archivo.' },
          { term: 'Varias hojas', def: 'Todas en el mismo PDF, o agregadas una por una al mismo expediente.' },
          { term: 'Lote', def: 'Soltar varios PDFs de una sola vez sobre la tabla de pendientes. Se enlazan por folio y sólo se confirma. No hay pantalla aparte: es la misma.' },
        ],
      },
    ],
  },
  'compras-descuentos': {
    title: 'Descuentos y apoyos — guía',
    intro: 'Hace visible lo que la recepción no mostraba: los ajustes de compra de Kepler (notas de crédito y devoluciones) clasificados por su motivo, más detectores de facturas duplicadas y de descuento no capturado. Es lectura (evidencia), no edita el ERP.',
    groups: [
      {
        heading: 'Qué es cada documento',
        entries: [
          { term: 'Nota de crédito (X-D-55)', def: 'Ajuste a favor sobre una compra: descuento comercial, apoyo de marca o pronto pago que el proveedor reconoce después de facturar.' },
          { term: 'Devolución de compra (X-D-40)', def: 'Mercancía que se regresa al proveedor (faltante, mal estado, no solicitada); baja el costo de la compra.' },
          { term: 'Motivo', def: 'Texto capturado en el documento (campo c24 de Kepler) del que se deduce la categoría y el grupo.' },
        ],
      },
      {
        heading: 'Grupos (clasificación del motivo)',
        entries: [
          { term: 'Descuentos y apoyos', def: 'Comercial: pronto pago, apoyo de marca, descuento comercial. Es dinero a favor, el foco de esta pantalla.' },
          { term: 'Faltantes / devoluciones', def: 'Operacional: faltante, mal estado, no solicitado, cambios. Corrige la compra, no es un beneficio.' },
          { term: 'Errores de captura', def: 'Factura duplicada o diferencia de monto: sospecha de captura equivocada; revisar.' },
          { term: 'Sin clasificar', def: 'El motivo no permitió deducir la categoría. Requiere revisión manual.' },
        ],
      },
      {
        heading: 'Las 4 vistas',
        entries: [
          { term: 'Ajustes', def: 'El listado de todas las notas/devoluciones con su grupo, categoría, proveedor y monto, más el resumen por grupo arriba.' },
          { term: 'Posibles duplicados', def: 'Detector: un mismo proveedor facturó el MISMO monto exacto ≥2 veces dentro de la ventana (30 días). Señal de captura doble del comprobante. "$ en riesgo" = lo que se pagaría de más si son duplicados reales.' },
          { term: 'Reconciliación', def: 'De dónde viene el descuento de cada proveedor: por canal de pago (al liquidar) vs por nota de crédito. "Usan ambos canales" marca posible doble conteo.' },
          { term: 'Descuento no capturado', def: 'Fuga: proveedores que SÍ dan descuento pero tienen pagos liquidados sin él. Oportunidad = tasa habitual × monto pagado completo.' },
        ],
      },
      {
        heading: 'Términos de reconciliación',
        entries: [
          { term: 'Canal pago (c84)', def: 'Descuento aplicado al momento de pagar (pronto pago), registrado en el documento de pago de Kepler (campo c84).' },
          { term: 'Canal nota (X-D-55)', def: 'Descuento que llegó como nota de crédito separada, después de la factura.' },
          { term: '% compras', def: 'El descuento total del proveedor como porcentaje de lo que le compraste en el periodo.' },
        ],
      },
    ],
  },
  // MR.5 — la pantalla publica DOS márgenes distintos en la misma tira de KPIs y
  // ninguno se explicaba solo. La confusión cara es leer "negociado" como si ya
  // trajera todo: le faltan las tres restas del margen integral.
  rentabilidad: {
    title: 'Rentabilidad — guía',
    intro: 'Mide el margen sobre la venta REAL —lo que cobró el punto de venta— y explica de dónde viene y dónde se pierde. Es lectura: no edita Kepler ni el catálogo.',
    groups: [
      {
        heading: 'Los márgenes (van en cascada, en este orden)',
        entries: [
          { term: 'Por unidad', def: 'El más simple: cuánto se le gana a UNA unidad vendida (precio menos costo, los dos en la unidad en que cobra el punto de venta). Sólo aparece en la vista por Producto: promediar el precio de un paquete con el de un kilo no significa nada. Cuando la equivalencia de caja es confiable, muestra también lo que deja la caja completa.' },
          { term: 'Comercial bruto', def: 'Venta menos costo, sobre la parte de la venta que trae costo. Es el mismo margen de arriba pero acumulado, y existe por producto, marca, categoría y proveedor. Dueño: Comercial + Compras.' },
          { term: 'Negociado', def: 'El bruto MÁS lo que el proveedor devuelve (notas de crédito y descuento al pagar). Dueño: Compras. Sólo existe a nivel total y por proveedor: repartir una nota de crédito a cada SKU todavía no está construido.' },
          { term: 'Integral', def: 'El negociado menos lo que le devolvemos al cliente. Se publica marcado como INCOMPLETO porque le faltan dos restas que hoy no tienen fuente: las promociones que absorbemos y el costo logístico. Se listan al pie de la cascada en vez de omitirlas en silencio — un integral que se calla un componente es peor que uno incompleto y honesto. Dueño: Dirección.' },
        ],
      },
      {
        heading: 'Las 5 palancas del proveedor (lo que suma el negociado)',
        entries: [
          { term: 'Descuento comercial', def: 'Lo que el proveedor reconoce por nota de crédito después de facturar. Es la palanca más grande. Dueño: Compras.' },
          { term: 'Apoyo de marca', def: 'Aportación promocional del proveedor. Dueño: Compras + Marketing.' },
          { term: 'Pronto pago', def: 'Descuento por pagar antes, cobrado como nota de crédito. Dueño: Compras + Finanzas.' },
          { term: 'Bonificación', def: 'Saldo a favor que el proveedor reconoce. Dueño: Compras.' },
          { term: 'Descuento al pagar', def: 'El que se toma en el momento de liquidar, no por nota (campo c84 de Kepler). Si un proveedor da pronto pago por los DOS canales, puede ser el mismo descuento contado dos veces: la ficha del proveedor lo avisa.' },
          { term: 'Negociado vs "a margen"', def: 'Son dos columnas distintas a propósito. El descuento se gana sobre lo que COMPRÁS y el margen se mide sobre lo que VENDÉS, así que a margen sólo entra la parte de esa compra que ya se vendió. Sumar el monto crudo daría un margen imposible.' },
        ],
      },
      {
        heading: 'La brecha, descompuesta (quién debe cada punto)',
        entries: [
          { term: 'Para qué', def: 'Decir "faltan 3.5 puntos" no le sirve a nadie si no se sabe de dónde salen ni quién los debe. La cascada llega hasta el objetivo y cada renglón tiene un dueño y una acción.' },
          { term: 'Es aditiva', def: 'Los renglones suman y restan puntos sobre la MISMA venta, y el último es el residuo: bruto + palancas − descuento al cliente + no cobrado + sin fuente = objetivo, exacto. Si no cerrara, serían cinco números sueltos y cada área discutiría el suyo.' },
          { term: 'No cobrado', def: 'Lo que faltó cobrarle al proveedor comparado con la tasa que ÉL suele dar. Es la palanca accionable de Compras y el renglón lista quién deja más dinero sobre la mesa.' },
          { term: 'Tasa habitual, no contrato', def: 'La referencia es la tasa observada de cada proveedor, no un acuerdo firmado. La brecha se lee "está dando menos de lo que suele dar", no "incumple lo pactado". La diferencia importa antes de sentarse a reclamar.' },
          { term: 'Techo', def: 'Hasta dónde llegaría el margen si se cobrara todo lo habitual. Lo que queda debajo del objetivo después de eso es lo que ninguna palanca medible explica.' },
          { term: 'Sin fuente todavía', def: 'El residuo, de Dirección. No es "lo que falta negociar": es lo que hoy no se puede atribuir a nada medible. Puede ser precio, mezcla de producto, o un componente que todavía no tiene dato.' },
          { term: 'Doble conteo', def: 'Cuando un proveedor da pronto pago por nota de crédito Y por descuento al pagar, parte puede ser el mismo dinero contado dos veces. La pantalla lo acota (el mínimo de ambos canales) y lo avisa: acota el número, no lo invalida.' },
        ],
      },
      {
        heading: 'Las 6 vistas (el mismo margen, cortado distinto)',
        entries: [
          { term: 'Producto', def: 'La vista de trabajo. Es la única con el margen por unidad y con el detalle de qué marca, proveedor y clase ABC tiene cada renglón.' },
          { term: 'Marca · Categoría · Proveedor', def: 'Resúmenes por lo que se vende. Proveedor abre la ficha con sus palancas negociadas; marca baja a sus productos.' },
          { term: 'Sucursal · Canal', def: 'Cortan por DÓNDE se vendió, no por qué. Contestan "¿qué sucursal gana y cuál no?" y "¿qué canal deja más?". Un clic baja a los productos de esa sucursal o canal.' },
          { term: 'Todas cuadran', def: 'Las seis miden el mismo universo: el total de cualquier vista da el mismo margen que el resumen de arriba. Si alguna no cuadrara, sería un error, no un matiz.' },
          { term: 'Inventario por canal', def: 'Dice "n/a" a propósito: la existencia vive en la sucursal, no en el canal. Un $0 se leería como "no hay stock" en vez de "esta pregunta no aplica acá".' },
        ],
      },
      {
        heading: 'Objetivo, brecha y bandas',
        entries: [
          { term: 'Objetivo', def: 'El margen contra el que se mide todo. Es editable arriba a la derecha, y los cortes de las bandas se mueven con él.' },
          { term: 'Brecha (pp)', def: 'Distancia al objetivo en puntos porcentuales. La del resumen ya descuenta las palancas: es lo que de verdad falta resolver.' },
          { term: 'Brecha $', def: 'Los pesos que faltaron para llegar al objetivo. Ordena por esta columna para atacar por tamaño del problema y no por porcentaje: un producto al 2% que vende poco pesa menos que uno al 13% que vende mucho.' },
          { term: 'Bandas', def: 'Cada contador es un filtro: haz clic y la tabla se acota a esa banda. "Bajo costo" es margen negativo; los demás cortes salen del objetivo, no son fijos.' },
        ],
      },
      {
        heading: 'Capital y rotación',
        entries: [
          { term: 'Capital en inventario', def: 'Existencia por costo de catálogo, sobre TODO el stock. La columna de la tabla sólo cubre productos con venta en la ventana, por eso el indicador dice aparte cuánto es stock sin movimiento: así los dos números cuadran.' },
          { term: 'GMROI', def: 'Margen anualizado por cada peso invertido en inventario. Un producto al 10% que rota rápido puede rendir más que uno al 20% parado. Queda en blanco cuando el costo con que se valúa no es confiable.' },
          { term: 'Promo', def: 'Beneficio de la promoción vigente del producto, en CRUDO. La unidad no está confirmada —el campo sólo toma los valores 2, 3, 4 y 5—, así que no se publica como porcentaje ni se resta del margen.' },
        ],
      },
      {
        heading: 'De dónde salen los números',
        entries: [
          { term: 'Venta y costo', def: 'La venta es el sell-out real. El costo NO es homogéneo: en los canales Wincaja es el que registró la caja en la transacción, pero en los canales Kepler (la mitad de la venta) se despeja del markup del catálogo, así que ahí el margen no reacciona a los descuentos. No compares el margen de un canal Kepler contra uno Wincaja.' },
          { term: 'Por qué no el catálogo', def: 'El costo de catálogo viene por CAJA en buena parte del catálogo y las unidades vendidas vienen por PIEZA. Multiplicarlos mezclaba unidades: inflaba el costo de unos pocos productos y movía el margen de toda la empresa más de 3 puntos.' },
          { term: 'Cobertura', def: 'Qué parte de la venta trae costo con qué juzgarla. Lo que no lo trae queda fuera del margen y se dice; no se esconde en el promedio.' },
          { term: 'Por unidad vendida', def: 'La unidad en que factura el punto de venta: según el producto puede ser la pieza o el paquete. No se nombra más fino a propósito, porque la unidad del catálogo se contradice con la de Kepler en más de la mitad de los productos. Los que se venden a granel dicen "por kilo".' },
          { term: 'Datos al', def: 'Hasta qué día llega el sell-out. Las compras y los pagos se leen hasta hoy, así que al arranque del mes pueden ir un paso adelante.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Un renglón trae un triángulo en Inventario y "n/d" en GMROI',
        kind: 'fix',
        intro: 'El costo de catálogo de ese producto contradice al que cobra el punto de venta: está capturado en otra unidad (caja contra pieza). El margen no lo usa —sale del sell-out— pero la valuación de su inventario sí, y por eso no se publica su GMROI.',
        steps: [
          'Abre el producto en el catálogo y compara su costo contra el precio al que se vende.',
          'Si el costo es el de la caja, corrígelo a la unidad en que se vende (o registra el factor de caja).',
          'El aviso de arriba dice cuánto capital total está valuado así: sirve para priorizar cuáles corregir primero.',
        ],
      },
      {
        heading: 'Dice que no hay ajustes de compra cargados',
        kind: 'fix',
        intro: 'Las cuatro palancas por categoría aparecen en cero porque la fuente no tiene datos, no porque el mes no haya tenido descuentos. Son dos cosas distintas y la pantalla lo distingue a propósito.',
        steps: [
          'Verifica que el feed de ajustes de compra haya corrido.',
          'Mientras tanto, lee el margen negociado como incompleto: sólo trae el descuento tomado al pagar.',
          'El detalle documento por documento vive en Compras → Descuentos y apoyos.',
        ],
      },
      {
        heading: 'El margen negociado es casi igual al bruto',
        kind: 'info',
        intro: 'No siempre es un problema. Puede significar tres cosas distintas y conviene descartarlas en este orden.',
        steps: [
          'Que la fuente de ajustes esté vacía: la pantalla lo avisa arriba de la cascada.',
          'Que se compró poco en la ventana: el descuento se gana sobre las compras, así que con poca compra el efecto en margen es chico aunque la tasa sea buena.',
          'Que efectivamente no se esté cobrando lo pactado: abre un proveedor y compara "Lo pactado" contra lo que se cobró.',
        ],
      },
    ],
  },
  'ventas-generales': {
    title: 'Ventas generales — guía',
    intro: 'Consulta la venta global de la red y desglosala como quieras (métrica × dimensión). Los números salen tal cual de la base — la interfaz solo los ordena y grafica; no calcula ni inventa. Venta REAL (POS/ERP), no pedidos B2B.',
    groups: [
      {
        heading: 'Qué estás viendo',
        entries: [
          { term: 'Venta real vs pedidos', def: 'Esta pantalla mide la venta REAL registrada (POS/ERP), no el pipeline de pedidos B2B. Por eso puede diferir de "Pedidos".' },
          { term: 'Ventas ($)', def: 'Monto vendido. Es la métrica por default: es la más confiable.' },
          { term: 'Unidades', def: 'Cantidad vendida. OJO: tiene ruido conocido desde oct-2025 (quiebre de captura) — úsala con criterio, el monto es la verdad.' },
          { term: 'Margen y cobertura de costo', def: 'Margen = ventas − costo. Solo aplica a lo que tiene costo capturado; el % de "cobertura de costo" te dice qué tan completo está — si es bajo, el margen es parcial.' },
          { term: 'Ticket promedio', def: 'Ventas ÷ tickets (número de operaciones).' },
        ],
      },
      {
        heading: 'Cómo preguntar',
        entries: [
          { term: 'Métrica × dimensión', def: 'Elige qué medir (ventas/margen/unidades/tickets) y por qué cortarlo (canal, marca, categoría, sucursal, producto, cliente o tiempo).' },
          { term: 'Participación (Part.)', def: 'Cuánto pesa cada fila sobre el total del corte (share %).' },
          { term: 'Ver en Sell-Out / Salidas', def: 'El botón lleva al reporte especializado con más detalle y export, filtrado por lo que estás viendo.' },
        ],
      },
    ],
  },
  'compras-360': {
    title: 'Aplicación — guía',
    intro: 'Aquí se revisa la factura de cada compra antes de entregarla a Finanzas: abre en «Por revisar», las que ya se subieron y nadie ha validado. Una fila por compra —la orden de entrada de Kepler— con su OC, la factura, el ajuste ligado y el neto que realmente se pagó. Es la MISMA lista que Orden de entrada › Listado: allá abre en «Sin papel» (¿falta subir?), acá en «Por revisar» (¿está bien lo que se subió?). Antes se llamaba «Costo por compra».',
    groups: [
      {
        heading: 'Qué es cada columna',
        entries: [
          { term: 'Orden de entrada (XA2001)', def: 'El documento de Kepler "Aplica Orden Entrada": la recepción de mercancía que se firma y se factura. Cada fila es una de estas.' },
          { term: 'OC', def: 'Folio de la Orden de Compra que originó la entrada. Puede venir vacío si la entrada no se ligó a una OC en Kepler.' },
          { term: 'Vale', def: 'Vale de entrada (X-A-37) intermedio de la cadena de recepción. Referencia de trazabilidad.' },
          { term: 'Factura', def: 'Monto facturado por el proveedor para esa entrada (con IVA), tal como quedó en Kepler.' },
          { term: 'Ajuste', def: 'Suma de devoluciones (X-D-40) y notas de crédito (X-D-55) ligadas a la entrada. Se muestra en negativo porque baja el costo.' },
          { term: 'Neto', def: 'Lo que realmente costó la entrada = Factura − Ajuste. Es el número a usar para el costo real de compra.' },
        ],
      },
      {
        heading: 'Cómo se liga el ajuste',
        entries: [
          { term: 'Match exacto', def: 'La devolución/nota apunta al mismo folio de entrada en Kepler. Es una liga confiable.' },
          { term: 'Match proveedor+fecha (heurístico)', def: 'Kepler no ligó la nota a la entrada; se asocia por mismo proveedor dentro de una ventana de fechas (±15 días). Es una estimación — revisar antes de darla por cierta.' },
          { term: 'Solo con ajuste', def: 'Filtro que deja solo las recepciones que tienen alguna devolución o nota ligada (las filas marcadas con la línea ámbar).' },
        ],
      },
    ],
  },
  'compras-costo-neto': {
    title: 'Costo por proveedor — guía',
    intro: 'Tu costo neto con cada proveedor: lo comprado menos los descuentos que de verdad conseguiste. Sirve para decidir el reabasto con el costo verdadero, no con el de lista. Es lectura sobre datos de Kepler, no edita nada. Compra por compra (factura, ajuste y neto de cada orden de entrada) está en Cadena de compra › Aplicación.',
    groups: [
      {
        heading: 'Los números',
        entries: [
          { term: 'Compras (bruto)', def: 'Total facturado por el proveedor en el periodo, antes de cualquier descuento o devolución.' },
          { term: 'Descuento efectivo', def: 'Lo que realmente te descontaron = pronto pago al pagar (campo c84 de Kepler) + notas de crédito comerciales. NO incluye devoluciones de mercancía.' },
          { term: '% (tasa efectiva)', def: 'Descuento efectivo ÷ compras. Es cuánto más barato te sale ese proveedor vs su lista.' },
          { term: 'Costo neto', def: 'Compras − descuento efectivo. El costo real de comprarle a ese proveedor.' },
        ],
      },
      {
        heading: 'Cómo leerlo',
        entries: [
          { term: 'Tasa anómala (⚠ >20%)', def: 'Un % muy alto casi nunca es "puro descuento": suele arrastrar devoluciones o errores de captura. La fila se marca con línea ámbar y ⚠ — revísala (clic → Descuentos del proveedor) antes de usar ese % como costo.' },
          { term: 'Para reabasto', def: 'Costo real de un producto ≈ costo de lista × (1 − %). Úsalo para comparar proveedores y decidir a quién comprar.' },
          { term: 'Solo con compras ≥ $100k', def: 'Filtra al ruido: deja solo proveedores con volumen relevante. Quítalo para ver todos.' },
        ],
      },
    ],
  },
  // [PQ.97] Compras › Temporadas › «En curso»: qué es cada cifra (regla 15: en la pantalla no se explica, aquí sí).
  'temporadas-en-curso': {
    title: 'Temporada en curso — qué es cada cifra',
    intro: 'Cuánto falta y cuánto va a sobrar de los productos confirmados de la temporada, con lo que se vende hoy. Sólo lee: cada cifra lleva a donde se actúa.',
    groups: [
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Falta', def: 'Lo que se espera vender de hoy al cierre y no alcanza con lo que hay y lo que viene en camino. A precio de venta, con impuestos.' },
          { term: 'Sobra', def: 'Lo que queda al cierre si se vende lo que se espera. A costo, sin impuestos.' },
          { term: 'Remate', def: 'De lo que sobra, lo que queda aun después de lo que se sigue vendiendo ya en remate. A costo, sin impuestos.' },
          { term: 'Movible', def: 'Lo que sobra en una tienda y le falta a otra. A costo, sin impuestos.' },
          { term: 'Por decidir', def: 'Productos que la venta propone para la temporada y nadie ha confirmado ni descartado. Pesan su existencia a costo, sin impuestos.' },
          { term: 'Sin dato', def: 'Confirmados sin año anterior con qué medir, o que se vendieron sin que ningún almacén tenga registrada su existencia.' },
          { term: 'Menores', def: 'Lo de menos de $1,000 y las faltas de menos de una pieza: a un clic, con cuántos son y cuánto suman.' },
        ],
      },
      {
        heading: 'Con qué se cuenta',
        entries: [
          { term: 'Lo que se espera vender', def: 'El ritmo de los últimos 14 días completos, con la forma que tuvo la misma temporada el año pasado en las sucursales que la vendieron los dos años.' },
          { term: 'En camino', def: 'Se cuenta con la probabilidad de que llegue a tiempo.' },
          { term: 'Quién cubre una falta', def: 'Primero lo que sobra en otra tienda; después, el CEDIS.' },
          { term: 'Una sucursal', def: 'Al elegirla, las cifras y la lista son de esa sucursal; la frase de arriba sigue siendo de toda la red.' },
        ],
      },
    ],
  },
  // [MX.3.2] Incidencias: sólo lo que el motor no pudo dar por bueno.
  'sucursal-pendientes': {
    title: 'Pendientes de sucursal — guía',
    intro: 'Todo lo que la Suite tiene abierto de tu sucursal: recibir, surtir, caja, inventario y administración. Toda la sucursal ve lo mismo, y cada quien puede decir «yo lo resuelvo». Si tu ficha tiene sucursal ves la tuya; en oficinas eliges la sucursal arriba. El total suma lo que le toca a la sucursal; lo que atiende otra área se ve abajo y no suma.',
    groups: [
      {
        heading: 'Cómo se lee',
        entries: [
          { term: 'Tipo de pendiente', def: 'Cada bloque de la pantalla (por ejemplo, «Turnos de caja cerrados sin arqueo»). Dice cuántos hay, desde cuándo espera el más viejo y qué hacer. Los números de arriba, por proceso, filtran al darles clic.' },
          { term: 'Resolver', def: 'Lleva a la pantalla donde se hace. Sólo aparece si tu puesto abre esa pantalla; si no, ves el pendiente pero lo resuelve alguien que sí la abra.' },
          { term: 'Yo lo resuelvo', def: 'Te atribuyes el pendiente: toda la sucursal ve que lo tienes tú. Un pendiente lo tiene una sola persona; si ya lo tomó alguien, aparece su nombre. Sólo quien lo tomó lo puede soltar.' },
          { term: 'Días', def: 'Cuántos días lleva esperando a la sucursal, contados en hora de México. En un gasto devuelto cuenta desde que Finanzas lo devolvió; en uno que espera factura, desde que se aprobó (si no se sabe cuándo, «—»).' },
          { term: 'Ventana', def: 'Algunos tipos de pendiente miran sólo un periodo (por ejemplo, «últimos 7 días» en caja). Se dice al lado del nombre.' },
          { term: 'Al día', def: 'Tipos de pendiente que hoy están en cero. Se nombran en una línea para que sepas que se revisaron.' },
        ],
      },
      {
        heading: 'Lo que no suma',
        entries: [
          { term: 'Lo atiende otra área', def: 'Está abierto en tu sucursal pero lo resuelve alguien más: Compras (faltantes, requisiciones), Prevención (existencia negativa), Finanzas (gastos en revisión), Reparto (domicilio) o la sucursal que te surte (pedidos sin embarcar).' },
          { term: 'Lo que no se pudo leer', def: 'Se dice, y el total de arriba no lo incluye. No quiere decir que esté en cero.' },
          { term: 'Lo que no aparece aquí', def: 'Al final de la pantalla está la lista de lo que se buscó en la Suite y no entra, con su porqué.' },
        ],
      },
    ],
  },
  'almacen-incidencias': {
    title: 'Incidencias de movimientos — guía',
    intro: 'Aquí llega sólo lo que el motor no pudo dar por bueno al comparar cada salida con su recepción. Lo que cuadra no se audita a mano: está en el Diario de movimientos como reporte.',
    groups: [
      {
        heading: 'Tipos de incidencia',
        entries: [
          { term: 'Diferencia', def: 'La salida y su recepción no traen las mismas piezas o los mismos productos.' },
          { term: 'Sin acuse', def: 'Salió hacia un almacén hace más de 15 días y nadie registró la recepción en Kepler. A ruta o a cliente no aplica: ahí nunca hay recepción.' },
          { term: 'Sin origen', def: 'Una recepción sin una salida que la respalde.' },
          { term: 'Ajustes del día', def: 'Todos los ajustes de inventario de una tienda en un día, juntos en una sola incidencia: lo que entró, lo que salió y el neto. Un conteo físico suele capturarse como dos ajustes (lo que sobró entra, lo que faltó sale) y lo que importa es el neto. Siempre se revisan, y se resuelven todos sus folios a la vez; si después llega otro ajuste de ese día, vuelve a pendientes.' },
          { term: 'Importe incompleto', def: 'El documento trae renglones con costo 0 en Kepler: su importe no los incluye.' },
        ],
      },
      {
        heading: 'Cómo leer el importe',
        entries: [
          { term: 'Unidad del importe', def: 'A una sucursal, el importe es valor de traspaso; a un cliente, precio de venta; a una ruta, costo y precio mezclados. Por eso el total se da separado por unidad.' },
          { term: 'Abrir en el Diario', def: 'Desde el panel de una incidencia: abre el documento completo con su contraparte, todos sus renglones y su estado.' },
        ],
      },
      {
        heading: 'Revisar y resolver',
        entries: [
          { term: 'Dónde está el error', def: 'Cada incidencia nombra el producto y las piezas que la explican (por ejemplo: «salieron 840 y no llegó»). El panel compara la salida contra su recepción producto por producto; primero lo que no cuadra, por el dinero que mueve.' },
          { term: 'Marcar resuelta', def: 'Se elige un motivo (corregido en Kepler, faltante confirmado, error de captura…) y, si el motivo lo pide, una nota. La incidencia sale de Pendientes y queda en Resueltas con quién y cuándo.' },
          { term: 'Reabrir', def: 'Quita la resolución: si el motor la sigue viendo, vuelve a Pendientes.' },
          { term: 'Auditada sin motivo', def: 'Un documento marcado «auditado» en el Diario no cuenta como resuelto: no dice por qué. Sigue en Pendientes hasta que alguien le ponga motivo.' },
        ],
      },
    ],
  },
  // [MKT.11] Ranking de promociones (antes el Excel «RANKING SEMANA NN» de Mercadotecnia).
  'mkt-ranking': {
    title: 'Ranking de promociones — cómo se calcula',
    intro: 'Mide qué tanto se aplicaron las promociones de la semana en cada sucursal o vendedor. Las promociones y su venta salen solas de Kepler (las mismas que ve la app de vendedor): lo único que captura Mercadotecnia es el objetivo, si quiere uno distinto del dinámico.',
    groups: [
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Venta (pz)', def: 'Las veces que se aplicó el código de la promoción en Kepler, de lunes a domingo, en piezas. En Kepler la caja de un código de promoción es de 1 pieza, así que en cajas da lo mismo; las cajas que sí cambian son las del producto que la activa, debajo de cada promoción cuando se identifica. En sucursales cuenta el mostrador; vecinal, rutas y televenta tienen su propio ranking.' },
          { term: 'Proveedor', def: 'El que asignó Mercadotecnia en Objetivos o, si no asignó, el del producto que activa la promoción, marcado «del producto» (sólo cuando todos sus productos son de un mismo proveedor). El código de la promoción en Kepler no sirve: está a nombre de «PROMOCIONES MKT». Las que no tienen ninguno se cuentan y se filtran como «Sin proveedor asignado».' },
          { term: 'Quién la vendió', def: 'En vecinal, rutas y televenta, el vendedor de Kepler. En el mostrador Kepler no lo sabe: lo escriben las cajeras en «Arqueo › Promociones vendidas», y el detalle de cada promoción dice cuánto de su venta ya tiene vendedora.' },
          { term: 'Objetivo', def: 'Cuántas veces debe aplicarse por semana. Si Mercadotecnia fija uno, gana el suyo; si no, va el dinámico.' },
          { term: 'Dinámico', def: 'El objetivo que se calcula solo cada semana: el promedio de lo aplicado en las 4 semanas anteriores (desde que la promoción empezó a venderse), hacia arriba y mínimo 1. Sin ninguna semana de historia no hay dinámico: la promoción queda sin objetivo.' },
          { term: 'Producto', def: 'El producto que activa la promoción y lo vendido de él en la semana. Kepler no liga el código con el producto: se deduce de los tickets donde se aplicó y de su nombre; si no se puede, dice «sin identificar».' },
          { term: 'Por promoción', def: 'El mismo cálculo visto al revés: cada promoción con el cubrimiento promedio de las sucursales o vendedores que la tienen, y cuántos llegaron a su objetivo.' },
          { term: 'Cubrimiento', def: 'Venta entre objetivo, con tope de 100 % por promoción: cumplir de más una promoción no tapa las que no se cumplieron.' },
          { term: 'Lugar', def: 'El promedio del cubrimiento de las promociones CON objetivo. Las que no tienen objetivo se cuentan aparte y no como cero; quien no tiene ningún objetivo queda sin lugar.' },
          { term: 'Regalos en existencia', def: 'La existencia del código de la promoción según Kepler (los regalos disponibles). No es un conteo físico.' },
        ],
      },
      {
        heading: 'Qué promociones cuentan',
        entries: [
          { term: 'Las de la semana', def: 'Toda promoción de Kepler («= GRATIS») que se vendió esa semana en ese canal. Nadie las da de alta. Cada una cuenta en las sucursales o vendedores que la vendieron esa semana o en las 4 anteriores.' },
          { term: 'Código reutilizado', def: 'Si Kepler vendió el código con otra descripción, el detalle lo avisa: puede ser otra promoción con el mismo código.' },
        ],
      },
    ],
  },
  // [MKT.18] Pestaña del arqueo: quién vendió cada ticket con promoción.
  'arqueo-promos': {
    title: '¿Quién vendió las promociones?',
    intro: 'Kepler sabe qué promociones llevó cada ticket, pero en el mostrador no sabe quién lo vendió: todo sale a nombre de «piso». Aquí lo dices tú, ticket por ticket. No es obligatorio y no cambia tu arqueo.',
    groups: [
      {
        heading: 'Cómo se llena',
        entries: [
          { term: 'Los tickets', def: 'Los de tu sucursal que llevan una promoción de Kepler, tal como los registró: folio, caja, cajero y cuántas veces se aplicó cada promoción. No hay que teclear cantidades.' },
          { term: 'La persona', def: 'Sale de quien checó en el reloj de tu sucursal en los últimos 30 días. Si alguien no aparece, es que no ha checado: avisa a RH.' },
          { term: 'Asignar los vacíos', def: 'Pone a la misma persona en todos los tickets que todavía no tienen. Revisa antes de guardar: puedes cambiar cualquiera.' },
          { term: 'Guardar', def: 'Nada se guarda hasta que presionas «Guardar». Si sales con cambios, la pantalla te avisa.' },
        ],
      },
    ],
  },
  // [MKT.14] Incentivos de venta (antes los bloques «PESOS POR CAJAS» del Excel).
  'mkt-incentivos': {
    title: 'Incentivos de venta — cómo se calcula el pago',
    intro: 'Lo que se le paga a cada vendedor por vender ciertos productos. La regla se captura una vez y el pago sale de la venta de Kepler. Esta pantalla calcula; no paga ni escribe en nómina.',
    groups: [
      {
        heading: 'Cómo se paga',
        entries: [
          { term: 'Por caja vendida', def: 'Las unidades vendidas entre el factor de caja de la ficha de Kepler de esa sucursal. Si la ficha no tiene factor, esas ventas se muestran aparte y no se pagan hasta corregirla.' },
          { term: 'Por cada monto vendido', def: 'El importe vendido (con impuestos) entre el monto de la regla. Ejemplo:  por cada 20.' },
          { term: 'Por cliente distinto', def: 'Clientes distintos a los que se les vendió en la semana; se mide y se paga por semana.' },
          { term: 'Por exhibidor colocado', def: 'Kepler no lo registra: Mercadotecnia lo captura por vendedor cada semana.' },
          { term: 'Sólo unidades completas', def: 'Si se marca, no se pagan fracciones (2.9 cajas pagan 2). Sin marcar se paga la fracción, como en el Excel.' },
        ],
      },
      {
        heading: 'Semana y acumulado',
        entries: [
          { term: 'Acumulado', def: 'Lo ganado desde que empezó el incentivo hasta el domingo de la semana elegida.' },
          { term: 'A pagar esta semana', def: 'La diferencia entre el acumulado de esta semana y el de la anterior.' },
        ],
      },
    ],
  },
  // `[GP.RF.22]` El Tablero de pedidos del almacén (/almacen/pedidos). Lo que antes iba en la pantalla
  // como párrafo, leyenda o `title` (sólo lectura, qué es cada etapa, unidades, importe), va aquí.
  'almacen-pedidos': {
    title: 'Pedidos del almacén — cómo leer el Tablero',
    intro: 'Los pedidos de Kepler (telemarketing y sucursal) y los de preventa del periodo, con la etapa en que va cada uno dentro del almacén. Es de sólo lectura: el pedido se avanza en Kepler. Abre en «Por hacer», lo que sigue en el almacén; «Todos» y cada etapa están a un clic.',
    groups: [
      {
        heading: 'Etapas',
        entries: [
          { term: 'Por hacer', def: 'Lo que sigue dentro del almacén: de autorizado a checado. No incluye lo creado (aún no autorizado), lo embarcado ni lo cancelado.' },
          { term: 'Todos', def: 'Todos los pedidos del periodo menos los cancelados, que tienen su propio botón.' },
          { term: 'Creado', def: 'Capturado en Kepler pero todavía no autorizado: el almacén aún no lo trabaja.' },
          { term: 'Autorizado', def: 'Kepler lo autorizó y nadie lo ha empezado a surtir.' },
          { term: 'En cola y Surtiendo', def: 'Ya está en una ola de surtido de la Suite: esperando surtidor, o con alguien surtiéndolo. Kepler no tiene estas etapas.' },
          { term: 'Surtido, Checando y Checado', def: 'Lo que registró Kepler o el piso en la Suite, lo que vaya más adelante. Si uno va atrás del otro, la fila lo dice abajo de la etapa («Kepler aún dice…»).' },
          { term: 'Embarcado', def: 'Ya salió del almacén. En preventa: cobrado en Kepler, en una guía de carga impresa o entregado.' },
        ],
      },
      {
        heading: 'Columnas',
        entries: [
          { term: 'Fecha', def: 'Día y hora en que se creó el pedido en Kepler; en preventa, el día de entrega. Abajo, «hace…» cuenta desde que se creó, no desde su última etapa: Kepler no guarda cuándo cambió de estatus.' },
          { term: 'Reng. · volumen', def: 'Cuántos renglones tiene el pedido y, abajo, las cantidades sumadas por unidad de presentación.' },
          { term: 'CJA, BTO, CUB, PAQ, PZA, KG', def: 'Caja, bulto, cubeta, paquete, pieza y kilo, como vienen en el renglón de Kepler.' },
          { term: '«de 500», «de 250»', def: 'Kepler guarda el gramaje de la bolsa en lugar del nombre de la unidad: «6 de 500» son seis unidades de 500.' },
          { term: 'SIN UNIDAD', def: 'El renglón de Kepler no trae unidad de presentación; la cantidad se suma aparte para no mezclarla.' },
          { term: 'Guía', def: 'Aparece abajo de la etapa cuando Kepler ya tiene el número de guía de carga del pedido.' },
        ],
      },
      {
        heading: 'Importe (al pie de la lista)',
        entries: [
          { term: 'A clientes', def: 'Telemarketing, preventa y mostrador: lo que se le va a cobrar a un cliente.' },
          { term: 'Traspaso a sucursales', def: 'Pedidos cuyo cliente en Kepler es otra sucursal (TI001, TI004…). No se factura: es mercancía que cambia de lugar, no venta.' },
          { term: 'Carga a ruta', def: 'Pedidos cuyo cliente es un camión de ruta (RD 502, RUTA 21…). La venta ocurre después, en la ruta.' },
        ],
      },
    ],
  },
  // [RE.ETQ.3.x] Etiquetas de caja de la orden de entrada (TSC TE200).
  'almacen-etiquetas-caja': {
    title: 'Etiquetas de caja — guía',
    intro: 'Cada orden de entrada que se captura en Kepler aparece aquí unos minutos después, con sus productos en caja (CJA, bulto o cubeta). Se imprime una etiqueta por caja en la TSC, con un código que el lector sí lee. Reemplaza «Imprimir Etiquetas» de Kepler.',
    groups: [
      {
        heading: 'Qué dice la etiqueta',
        entries: [
          { term: 'Consecutivo', def: 'La caja de cuántas: 7:20 es la séptima de veinte cajas de ese producto en la orden.' },
          { term: 'UXC', def: 'Unidades por caja, tal como vienen en la orden de entrada de Kepler (no en el catálogo, que tiene el factor en 0 en muchos productos).' },
          { term: 'Fecha', def: 'El día en que la etiqueta se envía por primera vez, en la cuenta de Kepler: días desde el 1 de enero (el 1 de enero es 0) y el año. 322-26 es el 19 de noviembre de 2026. Una reimpresión sale con la misma fecha.' },
          { term: 'Código', def: 'C y la clave del producto, como en Kepler. La Suite lo lee siempre; Kepler sólo si el producto tiene ese código de caja en su catálogo.' },
          { term: 'Caja incompleta', def: 'Si llegaron piezas sueltas (media caja), la última etiqueta lo dice en negativo con sus piezas. Kepler no le imprimía etiqueta.' },
        ],
      },
      {
        heading: 'Imprimir y reimprimir',
        entries: [
          { term: 'Imprimir', def: 'Manda todas las etiquetas que faltan de la orden. Desde el detalle se pueden elegir los productos.' },
          { term: 'Enviada', def: 'Se mandó a la impresora. El navegador no avisa si la impresión se canceló o salió mal: en ese caso se reimprime.' },
          { term: 'Reimprimir', def: 'Desde el detalle de la orden, se escribe qué etiquetas: 7, o 3-5. Salen iguales a la primera vez, aunque Kepler haya cambiado algo después.' },
        ],
      },
    ],
  },
  'almacen-etiquetas-catalogo': {
    title: 'Catálogo de Kepler en lo recibido — guía',
    intro: 'Productos que llegaron en caja con el catálogo de Kepler mal. La etiqueta se imprime igual con lo de la orden de entrada; esta lista es para que Compras lo corrija en Kepler (la Suite no escribe en Kepler).',
    groups: [
      {
        heading: 'Qué puede estar mal',
        entries: [
          { term: 'Sin código de caja', def: 'El producto no tiene C y su clave como código de caja en Kepler: las pantallas de Kepler no leen la etiqueta (la Suite sí).' },
          { term: 'Factor de caja en 0', def: 'Kepler no sabe cuántas piezas trae la caja del producto.' },
          { term: 'Factor distinto al recibido', def: 'La orden de entrada trajo otra cantidad por caja que la que dice el catálogo.' },
          { term: 'La caja es otra unidad', def: 'El producto llegó en caja pero en Kepler su unidad de caja es otra (o no tiene).' },
        ],
      },
    ],
  },
  'almacen-existencia-negativa': {
    title: 'Existencia negativa — guía',
    intro: 'Productos que Kepler tiene en negativo hoy en una sucursal: salió más de lo que entró. Kepler deja vender sin existencia y la pantalla de Existencia lo muestra como 0, así que aquí es donde se ve. Se corrige en Kepler; aquí se registra qué pasó.',
    groups: [
      {
        heading: 'Causas',
        entries: [
          { term: 'Entrada sin aplicar', def: 'Hay mercancía que todavía no suma al inventario de Kepler, en una de dos formas: un vale de entrada sin su orden de entrada, o un traspaso que otra sucursal envió y aquí no se ha capturado la recepción. Al aplicarla o recibirla, la existencia queda en lo que dice la fila. Es la única causa que el dato prueba.' },
          { term: 'Salió sin existencia', def: 'Se vendió o se mandó más de lo que había y ningún vale ni traspaso pendiente lo explica. El dato no dice por qué: puede ser una venta con otra clave, una entrada que nunca se capturó o un faltante real.' },
          { term: 'Rezago', def: 'En negativo y sin entradas ni salidas en 30 días: un negativo viejo. Va aparte para revisarse en bloque, no mezclado con lo que pasa hoy.' },
        ],
      },
      {
        heading: 'Cómo leer las cifras',
        entries: [
          { term: 'Existencia en Kepler', def: 'Inventario inicial + entradas − salidas, la misma fórmula del reporte de existencias de Kepler.' },
          { term: 'Valor a costo', def: 'Las piezas que faltan por el costo de Kepler de esa sucursal. Un producto sin costo en Kepler no suma, y la cifra lo dice.' },
          { term: 'Sucursal', def: 'Prevención ve todas las sucursales; el encargado de tienda ve sólo la suya.' },
        ],
      },
      {
        heading: 'Revisar y resolver',
        entries: [
          { term: 'Marcar resuelta', def: 'Se elige qué pasó (se aplicó la entrada, se contó y ajustó, error de captura, faltante real…) y, si el motivo lo pide, una nota. Se guarda la existencia de Kepler de ese momento.' },
          { term: 'Volvió', def: 'Una resuelta regresa a «Por atender» si Kepler quedó más negativo (se siguió vendiendo sin existencia) o si entró mercancía después y sigue en negativo.' },
          { term: 'Reabrir', def: 'Quita la resolución; si sigue en negativo, vuelve a «Por atender». La resolución anterior queda en el historial.' },
        ],
      },
    ],
  },
  'almacen-kardex-negativo': {
    title: 'Kardex del producto — guía',
    intro: 'Los movimientos de Kepler de este producto en esta sucursal, con el saldo después de cada uno. Sirve para encontrar cuándo y por qué quedó en negativo. Las pistas son evidencia, no un veredicto: lo que pasó lo confirma quien revisa.',
    groups: [
      {
        heading: 'Cómo leerlo',
        entries: [
          { term: 'Saldo', def: 'La existencia después de ese movimiento. En rojo, cuando está en negativo.' },
          { term: 'Cayó a negativo', def: 'El día en que empezó la racha negativa actual. Lo que salió desde ese día salió sin existencia registrada.' },
          { term: 'Tickets de mostrador', def: 'Se agrupan por día y caja (Ticket Contado Caja 2 · 3 tickets), separados por unidad.' },
          { term: 'Control', def: 'Los movimientos tienen que sumar lo mismo que la existencia de Kepler. Si no suman igual, la pantalla lo dice y no calcula el día de cruce ni las pistas.' },
        ],
      },
      {
        heading: 'Pistas',
        entries: [
          { term: 'Unidad o factor', def: 'Ventas que descontaron muchas más piezas de las que cobraron, o entradas que sumaron menos de las que se pagaron, comparadas con el precio de siempre del producto. Suele ser una caja capturada como pieza o un factor mal puesto. Dice en cuánto quedaría la existencia sin ese error.' },
          { term: 'Entrada tardía', def: 'Ya estuvo en negativo antes y se corrigió sola cuando entró mercancía: señal de que se vende antes de capturar la entrada.' },
          { term: 'Último conteo', def: 'Si cayó a negativo después del último conteo físico, la diferencia está en lo que se capturó desde ese conteo.' },
        ],
      },
    ],
  },
  'almacen-movimientos': {
    title: 'Diario de movimientos — guía',
    intro: 'Entradas y salidas de inventario por día (mejora del reporte de Kepler). Abre un día para ver sus documentos, y un documento para validar contra su contraparte. La pestaña "Cuadre de traspasos" concilia que cada salida entre sucursales tenga su recepción. Es sólo lectura: no mueve inventario ni se audita aquí — las diferencias se resuelven en Incidencias.',
    groups: [
      {
        heading: 'Diario',
        entries: [
          { term: 'Documento y contraparte', def: 'Un traspaso genera una salida en el origen (TrsfShip) y una recepción en el destino (TrsfRcv). Al abrir uno se muestra el otro al lado para verificar que lo enviado = lo recibido.' },
          { term: 'Destino (sucursal/ruta/cliente)', def: 'A dónde va el traspaso. Por defecto se muestran los tres; puedes acotar a solo sucursales para conciliar traspasos entre tiendas.' },
          { term: 'Estado', def: 'En tránsito (salió a un almacén hace 15 días o menos y aún no se recibe), Sin acuse (a un almacén, más de 15 días sin recepción), A ruta o cliente (no emite recepción), Completado (mismas piezas y mismos productos) o Con diferencia.' },
          { term: 'Auditado', def: 'Marca que se ponía en el Diario antes de que existiera Incidencias (queda quién y cuándo). Ya no se pone aquí: lo que no cuadra se resuelve en Incidencias, con motivo.' },
        ],
      },
      {
        heading: 'Cuadre de traspasos',
        entries: [
          { term: 'Mayor 515', def: 'Cuenta puente de Kepler "Ajuste traspasos internos". Cada salida (515-002) debe tener su entrada (515-001) → el mayor debe netear $0. Δ ≠ 0 = traspasos sin cuadrar o en tránsito al corte.' },
          { term: '515-001 / 515-002', def: 'Subcuentas: 001 = entrada (recepción), 002 = salida (despacho). Se comparan por importe.' },
          { term: 'Sin rastro', def: 'Una póliza con documento (recepción o embarque) cuya cadena recepción → embarque → póliza no se encontró. Es lo que hay que localizar en Kepler. Las pólizas manuales sin documento van aparte.' },
          { term: 'Pareo por documento', def: 'La póliza trae el documento que la generó: la recepción lleva a su embarque (folio padre) y el embarque a su póliza de salida. Si la salida se contabilizó en 401 (ventas) en lugar de 515-002, se marca «como venta».' },
          { term: 'Cuadre Kepler → Wincaja', def: 'Las tiendas 30/32/50 no están en Kepler; su recepción vive en Wincaja. Se cuadra por totales en $ (la unidad de Wincaja ≠ piezas de Kepler), no línea a línea.' },
        ],
      },
    ],
  },
  // La pantalla que más se va a comparar contra otra. Lo primero que va a preguntar todo el
  // mundo es "¿por qué no coincide con Pedido?", así que eso va PRIMERO, no al final.
  existencia: {
    title: 'Existencia — guía',
    intro: 'Una fila por producto y una columna por almacén: cuánto hay, dónde, en qué unidad y cuánto vale. Sale del ERP (del ODS), que es la fuente que acierta. Es una pantalla de CONSULTA: la decisión de comprar vive en Compras › Pedido, y el ajuste de saldo en Kepler.',
    groups: [
      {
        heading: 'Por qué no coincide con otras pantallas',
        entries: [
          { term: 'vs. Pedido (Compras)', def: 'Las dos tienen razón. Existencia lee el ERP directo cada vez que abres la pantalla; Pedido lee una foto que se recalcula cada 15-30 minutos, porque además necesita venta, tránsito y estacionalidad. Si acabas de mover mercancía, Existencia lo ve antes.' },
          { term: 'vs. Existencia y apartados (Almacén)', def: 'Las dos leen la misma existencia del ERP. Aquélla la da en lista, por sucursal, y le suma lo que apartan los pedidos de la app. Hasta el 19 de noviembre de 2026 se llamaba «Ajustes de stock» y leía el libro interno de la app, que discrepaba del punto de venta alrededor del 9%.' },
          { term: '¿Y el apartado?', def: 'Aquí no se muestra: lo apartan los pedidos de la app, no el ERP, y se ve en Almacén › Existencia y apartados. Medido el 19 de noviembre de 2026: 1 producto con 15 unidades en toda la red.' },
        ],
      },
      {
        heading: 'La edad del dato',
        entries: [
          { term: 'Frescura por rama', def: 'Los almacenes no se actualizan al mismo ritmo, así que hay una edad por grupo y un aviso en cada columna. Sucursales 01-06 vienen de Kepler; el CEDIS 00 y los de Morelia (MD-30 / MD-32) vienen de Wincaja.' },
          { term: '¿Por qué no dice "en vivo"?', def: 'Porque no siempre lo está. La pantalla consulta el ERP al momento, pero el ERP se alimenta de feeds que a veces se atrasan horas. En vez de prometer frescura, se publica la edad real y tú decides si sirve.' },
        ],
      },
      {
        heading: 'Cuando una celda no dice cajas',
        entries: [
          { term: 'Por ejemplo "2,679 kg ⚠"', def: 'Ahí no se pudo convertir a cajas con confianza: el costo que se pagó por esa unidad contradice el divisor que usaríamos. La cantidad suelta SÍ es verdad —hay 2,679 kg— así que se muestra tal cual, con el rótulo que usa el ERP.' },
          { term: 'Por qué el dinero sale en raya', def: 'Porque valuar exige multiplicar cantidad por costo, y si no se sabe en qué unidad está la cantidad el resultado sería inventado. Raya significa "no se está midiendo", nunca "vale cero".' },
          { term: 'La cifra "de referencia"', def: 'Es lo que ese inventario valdría según el costo que efectivamente se pagó. Sirve para dimensionar el hueco y priorizar la revisión; no es una cifra publicable ni entra en los totales.' },
        ],
      },
      {
        heading: 'Las columnas',
        entries: [
          { term: 'Existencia (cajas)', def: 'La cantidad del almacén dividida entre las unidades que ese almacén mete en una caja. El divisor es por almacén y producto, no por producto: Kepler y Wincaja no guardan la existencia en la misma unidad.' },
          { term: 'Estado', def: 'Compara la existencia contra la política de reorden de ESE almacén: agotado, bajo mínimo, bajo reorden, sano o sobrestock. Vacío = ese producto no tiene política ahí, así que no hay contra qué compararlo.' },
          { term: 'Valor', def: 'Existencia × costo unitario, sumando sólo los almacenes cuya unidad está verificada. El encabezado dice cuántos quedaron fuera.' },
          { term: 'Total (cajas)', def: 'Σ de las columnas medibles. No se suman las unidades crudas: sumar kilos con paquetes y con piezas da un número que no está en ninguna unidad.' },
        ],
      },
    ],
  },
  // [EX.H2] Cada definicion sale de la regla vigente de existencia-historico.contract.ts: lo que la
  // pantalla no hace, aca tampoco se afirma.
  'existencia-historico': {
    title: 'Consulta históricos — guía',
    intro: 'Cuánto valía el inventario de cada sucursal al cierre de cada día. Sale de la foto que la Suite toma todos los días a las 23:50, y se valúa a costo estándar de Kepler, sin impuesto. Reemplaza la hoja de inventario por sucursal de Compras, con el mismo acomodo: sucursales en renglones, cierres en columnas, total abajo.',
    groups: [
      {
        heading: 'Qué significa cada celda',
        entries: [
          { term: 'Una cifra', def: 'El valor de lo que SÍ se pudo valuar en esa sucursal al cierre de ese día. Al tocarla se abren sus productos, con su existencia, su costo estándar y su valor: suman lo mismo que la celda.' },
          { term: '+N sin valuar', def: 'Productos con existencia que no entran a la suma: no tienen costo estándar, o su unidad no casa con la del ERP en ninguna presentación (pieza, paquete o caja). Se cuentan aparte en vez de sumarlos con un costo equivocado.' },
          { term: 'sin foto', def: 'Ese día no se tomó la foto de esa sucursal. No es cero: no se sabe.' },
          { term: 'pendiente', def: 'El cierre de hoy: la foto se toma a las 23:50.' },
          { term: 'no confiable', def: 'El CEDIS antes de su paso a Kepler (30 de septiembre de 2026): operaba en Wincaja y la foto repetía el mismo saldo todos los días. La existencia de Wincaja no casa con la de Kepler (otra unidad, otros productos), así que no se reconstruye. Se puede abrir, pero no entra al total.' },
          { term: 'CEDIS reconstruido', def: 'Del 30 de septiembre de 2026 hasta que la foto empezó a leer la existencia del ERP, la foto del CEDIS también estaba congelada. Los días de ese tramo que sí tienen foto, su existencia se reconstruye con el kardex de Kepler: la existencia de hoy menos lo que se movió después de ese día. Sí entra al total; el aviso de arriba y el desglose lo dicen.' },
          { term: 'Total', def: 'Suma sólo las sucursales medidas ese día. Si alguna no entró, el total lo dice y nombra cuáles.' },
          { term: 'Existencia (en el desglose)', def: 'La cantidad de ese cierre en la unidad del ERP de esa sucursal: pieza, paquete o caja según el producto. El costo estándar va en la MISMA unidad, por eso existencia × costo da el valor.' },
          { term: 'Ícono de reloj', def: 'El producto se valuó con un estándar posterior a ese día: antes del 17 de octubre de 2026 no hay historia del estándar y se usa el primero conocido.' },
        ],
      },
      {
        heading: 'El costo',
        entries: [
          { term: 'Costo estándar', def: 'El costo de la ficha de Kepler, sin impuesto, en la misma unidad que la existencia de cada sucursal. Es el que fija el precio.' },
          { term: 'Costo reconstruido', def: 'En los días anteriores a que la foto guardara su propio costo, el valor se arma con la historia del estándar (existe desde el 17 de octubre de 2026; antes se usa el primer estándar conocido). Puede moverse un poco si se vuelve a consultar. Desde que la foto guarda su costo, el valor de un día ya no cambia.' },
          { term: '¿Por qué no coincide con Existencia?', def: 'Existencia valúa HOY con el costo de la última entrada del ERP; esta consulta valúa cada cierre con el estándar. Son dos costos distintos y los dos son verdaderos.' },
        ],
      },
      {
        heading: 'Si vienes de la hoja de Compras',
        entries: [
          { term: 'Nombres', def: 'Las sucursales llevan su nombre de la Suite: lo que la hoja llama «Zamora» es Canindo, y «Dámaso» es Zamora Centro.' },
          { term: 'Morelia Madero', def: 'Se cuenta una sola vez: el almacén viejo de Wincaja de Morelia Madero ya no existe y no se suma.' },
          { term: 'Topes', def: 'Todavía no se muestran: falta decidir dónde se definen y cuál manda cuando los topes por sucursal no suman el objetivo de la red.' },
        ],
      },
    ],
  },
  // [RA-UX.7] Reescrito el 2026-10-21 tras la auditoria de interaccion de /compras/pedido. La
  // version anterior decia que el transito «se resta del pedido para no pedir de mas» -falso desde
  // el 2026-10-09 (politica 'ignorar'), y es justo lo que hace pedir dos veces- y describia los
  // botones Desglosar / Englobar, retirados en RA-PRO.47. Cada definicion sale del rotulo o del
  // codigo vigente de compras-pedido-real; lo que la pantalla no dice, aca tampoco se afirma.
  'pedido-compras': {
    title: 'Pedido — guía',
    intro: 'Una fila por producto con su total de red. Abre una fila para ver y capturar por sucursal. Lo que escribas se agrega a la requisición en armado (la barra de abajo); «Generar requisición» la crea toda junta y, antes de crear nada, te muestra cuántos documentos van a salir. Todo está en cajas.',
    groups: [
      {
        heading: 'Cómo sale el sugerido',
        entries: [
          { term: 'Sugerido', def: 'Venta diaria × estacionalidad × días de cobertura − existencia, ajustado por el cumplimiento del proveedor (sube hasta +30 %) y topado a 45 días de cobertura. Se propone en cajas cerradas, o en piezas si no llega a media caja. Es el valor inicial: lo que escribas le gana.' },
          { term: 'Cobertura', def: 'Cuántos días de venta quieres cubrir. Al cambiarla se recalcula el sugerido; lo que ya escribiste a mano se respeta.' },
          { term: 'En camino', def: 'Órdenes de compra abiertas en Kepler. NO se restan del sugerido: en Kepler la orden se captura al recibir, así que una OC puede llevar meses abierta sin mercancía en viaje. Lo que pidas se SUMA a esto: revísalo antes de pedir (clic en la cifra para ver folios y fechas).' },
          { term: 'Ya requisado', def: 'Cajas de este producto que ya están en requisiciones pendientes o aprobadas. Tampoco se restan del sugerido. Si dice «N veces», ya se pidió lo mismo más de una vez.' },
          { term: 'Rutas', def: 'La venta de las rutas cuenta en su sucursal madre.' },
        ],
      },
      {
        heading: 'Columnas de la tabla',
        entries: [
          { term: 'Unidad', def: 'Las unidades del artículo según Kepler (1, 2 o 3): cuánto trae la unidad mayor y el paquete del medio, si existe.' },
          { term: 'Costo/Cja', def: 'Costo por caja del producto.' },
          { term: 'Tend.', def: 'Si la demanda acelera (▲), está estable (═) o desacelera (▼): ritmo de los últimos 30 días contra los 30 anteriores, más el año contra año. Es informativa: no cambia el sugerido.' },
          { term: 'Est.', def: 'Estacionalidad: cuánto se vende en los próximos 30 días contra los últimos 30, según la historia. El sugerido ya la lleva. «—» = mes plano.' },
          { term: 'Surt.', def: 'Qué tanto surte el proveedor lo que se le pide (orden de compra contra entrada en Kepler, ponderado por dinero). El sugerido ya viene ajustado por esto, hasta +30 %. «—» = no se pudo medir y el sugerido no se tocó.' },
          { term: 'Exist. red', def: 'Existencia sumada de las sucursales, en cajas. Un triángulo avisa que alguna sucursal no se pudo convertir a cajas y no está sumada.' },
          { term: 'XYZ', def: 'Estabilidad de la demanda: X estable · Y variable · Z errático (el peor caso entre sucursales).' },
          { term: 'Reorden / Máx', def: 'Punto de reorden y máximo de la red, en cajas.' },
          { term: 'Σ Ped. / Σ Base', def: 'Lo que vas a pedir del producto: la suma viva del desglose, en cajas y en la unidad base (pz, paq, kg…). Se mueve al editar.' },
          { term: '$ Pedido', def: 'Lo que cuesta ese pedido, con el costo de caja de cada sucursal.' },
          { term: 'Valor venta / Valor exist.', def: 'Venta de 30 días y existencia, en pesos.' },
        ],
      },
      {
        heading: 'Al abrir una fila',
        entries: [
          { term: 'V30d / Máx', def: 'Venta de 30 días de esa sucursal contra su máximo, en cajas. Clic para ver la venta de 12 meses contra el año anterior.' },
          { term: 'Pedido ✎', def: 'Lo que se le pide para esa sucursal; arranca en el sugerido. Teclado: ↑ ↓ o Enter cambian de renglón (como en Excel) · ← → restan o suman uno · escribe para reemplazar. En celular, botones − y +.' },
          { term: 'Unidad (de captura)', def: 'En qué unidad escribes ese renglón. Sólo cambia cómo se teclea: el pedido, los días y el valor siempre se calculan en cajas.' },
          { term: 'Días inv.', def: 'Cuánto dura el inventario con lo que pidas: (existencia + pedido) ÷ venta diaria. Se mueve mientras escribes. «—» = sin venta, no hay cobertura que calcular.' },
          { term: 'Entrega', def: 'Sucursal = el proveedor entrega ahí. Consolidado = entrega en un CEDIS y de ahí baja por traspaso; al armar se crean los dos documentos.' },
          { term: 'Traspasos', def: 'La otra pestaña: lo que conviene bajar desde el CEDIS a cada sucursal, con cantidad editable.' },
        ],
      },
      {
        heading: 'Armar y exportar',
        entries: [
          { term: 'Agregar a la requisición', def: 'El botón del producto abierto, o su casilla en la fila: lo suma a la requisición en armado, con lo que capturaste. Escribir una cantidad también lo agrega. La casilla de arriba agrega todos los productos de la consulta que tienen pedido, de todas las páginas.' },
          { term: 'Requisición en armado', def: 'La barra de abajo: cuántos productos, de cuántos proveedores y cuánto. «Ver» abre el detalle por proveedor, con su subtotal y si va por debajo de su pedido típico; ahí se quita un producto o se vacía (vaciar no borra lo que escribiste).' },
          { term: 'Generar requisición (N)', def: 'Crea la requisición en armado: una requisición por proveedor y punto de entrega, más sus traspasos. Primero muestra el plan; al confirmar entra todo o no entra nada. Quedan esperando aprobación en Compras › Requisiciones. Lo generado sale de la requisición en armado. Si ya generaste lo mismo en la última hora, avisa y pide confirmarlo.' },
          { term: 'PDF requisición', def: 'La requisición en armado en PDF, como borrador sin folio. No guarda nada.' },
          { term: 'XLSX (N) / XLSX sugerido', def: 'Con productos en la requisición exporta esos, con las cantidades que escribiste. Con la requisición vacía exporta el sugerido del sistema para todo el filtro, sin tus cantidades.' },
          { term: 'Solo con pedido', def: 'Oculta lo que no tiene sugerido.' },
        ],
      },
      {
        heading: 'Las otras vistas',
        entries: [
          { term: 'Ciclo', def: 'A qué proveedor le toca pedir hoy en cada sucursal, por la cadencia de sus entregas reales. «Armar» abre el Pedido con ese proveedor y esa sucursal.' },
          { term: 'Sobrante', def: 'Dónde está parado el inventario y qué de lo que se compró no volvió a salir.' },
          { term: 'Stock muerto', def: 'Productos con existencia y sin rotación: capital inmovilizado.' },
          { term: 'Flujo', def: 'De la requisición a la orden de compra en Kepler y a la entrada.' },
        ],
      },
    ],
  },
  'route-activity': {
    title: 'Actividad de flota — guía',
    intro: 'Reconstruye el día de cada unidad a partir del rastro GPS: viajes, paradas y tiempos. Las paradas se matchean a la tienda/cliente más cercano por coordenadas. Si el proceso nocturno aún no corrió, "Reconstruir día" recalcula todo desde las posiciones crudas.',
    groups: [
      {
        heading: 'Tiempos del día',
        entries: [
          { term: 'En movimiento', def: 'Minutos con el vehículo desplazándose (ignición + velocidad).' },
          { term: 'Detenido', def: 'Minutos parado con señal (incluye paradas productivas y esperas).' },
          { term: 'Tiempo muerto', def: 'Detenido improductivo: paradas largas (≥20 min) que no cayeron en un cliente/tienda. Es el desperdicio a vigilar.' },
          { term: 'Sin señal', def: 'Minutos sin posición GPS (equipo apagado, sin cobertura o desconectado).' },
        ],
      },
      {
        heading: 'Paradas',
        entries: [
          { term: 'Paradas en tienda', def: 'Paradas que matchearon a una tienda de trade por cercanía.' },
          { term: 'Paradas con cliente', def: 'Paradas que matchearon a un cliente (flota de logística).' },
          { term: 'Paradas muertas', def: 'Paradas largas sin cliente/tienda cerca — tiempo muerto en forma de conteo.' },
          { term: 'Auditadas', def: 'Paradas en tienda donde además se levantó captura de auditoría (foto/checklist), no solo el paso del camión. Se muestra auditadas / paradas en tienda.' },
          { term: 'Sin captura', def: 'Paró en la tienda pero no se registró captura de auditoría.' },
        ],
      },
      {
        heading: 'Productividad',
        entries: [
          { term: 'Km/entrega', def: 'Kilómetros recorridos ÷ paradas con cliente. Más bajo = ruta más eficiente (menos km por entrega).' },
          { term: 'Reconstruir día', def: 'Recalcula paradas y resumen desde el rastro GPS crudo. Útil si el proceso nocturno aún no corrió o si acaban de llegar posiciones.' },
        ],
      },
    ],
  },
  // `[FCU.3]` Logística › Costo por unidad: reemplaza la hoja «TRANSPORTES 2026 - COSTOS DE TRANSPORTE».
  // Lo leen Logística y Finanzas. Cada definición está anclada a `armarUnidad`
  // (libs/logistics/.../costo-unidad.logic.ts) y a RUBROS_COSTO_UNIDAD (libs/contracts), no a la hoja.
  'costo-unidad': {
    title: 'Costo por unidad — de dónde sale cada peso',
    intro: 'Por cada unidad de Transportes: lo que costó en el periodo contra lo presupuestado, rubro por rubro. El gasto sale de Kepler (los gastos X-A-10 de los conceptos de flota), los km del GPS (o del odómetro si no tiene GPS) y las comisiones de sus guías. Lo que no existe en ninguna fuente —salario del chofer, nómina administrativa, valor de compra— se captura aquí.',
    groups: [
      {
        heading: 'De dónde sale (cada rubro lo dice)',
        entries: [
          { term: 'Kepler', def: 'La suma de los gastos de Kepler de ese rubro que son de esta unidad: los confirmados y los sugeridos por el texto. Si ninguno la nombra, el real es $0 y el rubro te manda a «Gastos sin unidad».' },
          { term: 'Calculado', def: 'Comisiones: cada guía de la unidad por la tarifa de su ruta para el chofer (la misma regla de Pagos de viaje, sin ayudantes). Depreciación de una unidad propia: (valor de compra − residual) ÷ vida útil, por los días del periodo.' },
          { term: 'Capturado', def: 'Lo que se escribió aquí: el salario mensual del chofer (ficha) o la nómina administrativa del mes, repartida entre las unidades.' },
          { term: 'Falta capturar', def: 'El dato no está en ninguna fuente y nadie lo ha escrito (por ejemplo, el salario del chofer o la nómina de un mes). No suma al real y se cuenta arriba como «faltan datos».' },
          { term: 'Sin medir', def: 'Debería haber un gasto y no se pudo atribuir: una unidad arrendada sin ningún pago de renta en Kepler que la nombre en el periodo. No suma al real.' },
          { term: 'Restringido', def: 'El salario y la nómina administrativa sólo los ve quien gestiona Costo por unidad. Para los demás no suman ni al real ni al presupuesto, y se avisa arriba.' },
        ],
      },
      {
        heading: 'Los gastos de Kepler',
        entries: [
          { term: 'Sugerido por el texto', def: 'Kepler no tiene un campo de unidad. El sistema lee el texto del gasto y lo compara con los nombres de la ficha («Cómo se escribe en los gastos de Kepler»). Suma al real, pero queda por confirmar en «Gastos sin unidad».' },
          { term: 'Nombra dos unidades', def: 'El texto coincide con más de una unidad: no se adivina. No suma a ninguna hasta que alguien la asigne.' },
          { term: 'No es de flota', def: 'Alguien dijo que ese gasto no es de una unidad (por ejemplo, una refacción de montacargas). Ya no aparece en la bandeja.' },
        ],
      },
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Presupuesto del periodo', def: 'El presupuesto anual de cada rubro (pestaña Presupuesto) por los días del periodo ÷ 365.' },
          { term: 'Expresado por mes, catorcena, día…', def: 'Las columnas de la hoja: el monto del periodo llevado a ese corte (monto × 365 ÷ días del periodo ÷ cortes por año). Sirve para comparar un mes contra lo que la hoja dice por mes.' },
          { term: '$/km real', def: 'El real del periodo ÷ los km del periodo. Sin km (sin GPS ni lecturas de odómetro) no se calcula: no se divide entre un supuesto.' },
          { term: '$/km hoja', def: 'El presupuesto anual de la unidad ÷ los km presupuestados al año de su ficha. Es el número que traía la hoja.' },
        ],
      },
    ],
  },
  'route-compliance': {
    title: 'Cumplimiento de ruta — guía',
    intro: 'Cruza el PLAN de la ruta (las tiendas que la unidad debía servir ese día) contra lo REAL (dónde paró el camión según GPS, matcheado a cada cliente). Solo se puede evaluar una unidad si el día tiene posiciones GPS y su ruta tiene tiendas con coordenadas.',
    groups: [
      {
        heading: 'Estado de la unidad',
        entries: [
          { term: 'Evaluable', def: 'La unidad se detuvo en tiendas geolocalizadas de una ruta ese día, así que su plan se puede comparar contra el recorrido real.' },
          { term: 'Sin plan evaluable', def: 'No hay con qué comparar: la unidad no paró en tiendas geolocalizadas de una ruta (sin GPS ese día, sin ruta asignada, o sus tiendas no tienen coordenadas).' },
        ],
      },
      {
        heading: 'Métricas',
        entries: [
          { term: 'Cobertura', def: 'Tiendas visitadas ÷ tiendas del plan con coordenadas, en %. Verde ≥85%, ámbar 60–84%, rojo <60%.' },
          { term: 'Visitadas', def: 'Tiendas del plan (con coordenadas) donde el camión efectivamente paró. Se muestra visitadas / plan.' },
          { term: 'Auditadas', def: 'De las visitadas, en cuántas además hubo una captura de auditoría de ejecución (foto/checklist), no solo el paso del camión.' },
          { term: 'Saltadas', def: 'Tiendas del plan con coordenadas donde el camión NO paró.' },
          { term: 'Fuera de ruta', def: 'Paradas del camión en tiendas que no pertenecen a la ruta planeada de ese día.' },
        ],
      },
      {
        heading: 'Tiendas del plan (detalle)',
        entries: [
          { term: 'Capturada', def: 'Visitada y con captura de auditoría registrada.' },
          { term: 'Sin captura', def: 'El camión paró en la tienda pero no se levantó captura de auditoría.' },
          { term: 'Sin coords', def: 'La tienda no tiene coordenadas, así que no se puede confirmar la parada por GPS — queda fuera del cálculo de cobertura.' },
          { term: 'Saltada', def: 'Tienda del plan con coordenadas que el camión no visitó.' },
        ],
      },
    ],
  },
  // `[GP.R.4]` La explicación vivía SÓLO en el `title` del tag «Redondeo» de la cartera: sin mouse no existía.
  restos_cliente: {
    title: 'Centavos sueltos de un cliente',
    intro: 'Cuando un cliente paga su factura y quedan unos centavos, esa factura sigue abierta en Kepler aunque ya se cobró. Aquí qué son, cómo se cierran y qué no cierra el cierre.',
    groups: [
      {
        heading: 'Qué es',
        entries: [
          { term: 'Resto de centavos', def: 'Lo que quedó debiendo una factura que YA recibió un cobro, hasta diez pesos. Una factura que nunca recibió un cobro no es un resto aunque deba ocho centavos: ésa es una factura sin pagar, y no entra aquí.' },
          { term: 'Por qué aparece', def: 'El cliente deposita una cantidad redonda y se aplica a varias facturas; en la última queda la diferencia. No es un error de nadie.' },
          { term: 'Hasta diez pesos', def: 'Arriba de eso ya no es redondeo, es deuda, y se cobra. El tope lo firmó Dirección y no se puede subir desde aquí.' },
        ],
      },
      {
        heading: 'Cómo se cierran',
        entries: [
          { term: 'Ajuste Abono', def: 'El documento que Kepler ya trae para esto. Un solo ajuste cierra de una vez todas las facturas con centavos de ese cliente, cada una por su resto exacto.' },
          { term: 'Por qué no con un cobro', def: 'Un cobro dice que entró dinero. Si se capturan ocho centavos que nadie pagó, la caja del día y la cobranza del vendedor quedan diciendo algo que no pasó. El ajuste no afirma que entró dinero: afirma que se perdona el resto.' },
          { term: 'Queda registrado', def: 'Quién lo cerró, por qué, sobre cuáles facturas y qué contestó Kepler. Es lo que permite explicarlo tres meses después.' },
        ],
      },
      {
        heading: 'Lo que NO cierra',
        entries: [
          { term: 'La factura ante el SAT', def: 'El Ajuste Abono no emite factura ni complemento de pago. La factura queda saldada en Kepler y ante el SAT sigue apareciendo con esos centavos pendientes, porque la suma de sus complementos ya no llega al total. La pantalla te lo dice cuando se puede medir.' },
          { term: 'Por qué no se puede desde aquí', def: 'Cerrarlo ante el SAT pide una nota de crédito, y ésa la timbra Kepler, no la Suite. Está en revisión con Contabilidad.' },
        ],
      },
    ],
  },
  cfdi: {
    title: 'CFDI — ¿qué significan las claves?',
    intro: 'Comprobantes fiscales digitales (CFDI 4.0) del SAT. Aquí el significado de cada clave que ves en los filtros y la tabla.',
    groups: [
      {
        heading: 'Rol',
        entries: [
          { term: 'Recibidas', def: 'CFDI que tus proveedores te emitieron a ti (gastos y compras).' },
          { term: 'Emitidas', def: 'CFDI que tú emitiste a tus clientes (ventas).' },
        ],
      },
      {
        heading: 'Tipo de comprobante',
        entries: [
          { term: 'I — Ingreso', def: 'Factura de venta: dinero que entra (lo que cobras a un cliente).' },
          { term: 'E — Egreso', def: 'Nota de crédito: devoluciones, descuentos o bonificaciones sobre una factura previa.' },
          { term: 'P — Pago (REP)', def: 'Complemento de recepción de pagos: acredita el pago de una factura a crédito (PPD). No lleva importe propio.' },
          { term: 'N — Nómina', def: 'Recibo de nómina emitido a los empleados.' },
          { term: 'T — Traslado', def: 'Movimiento de mercancía sin venta (p. ej. entre sucursales o al transportista).' },
        ],
      },
      {
        heading: 'Método de pago',
        entries: [
          { term: 'PUE', def: 'Pago en Una sola Exhibición: se paga de contado al emitir. No genera complemento de pago.' },
          { term: 'PPD', def: 'Pago en Parcialidades o Diferido: es a crédito; cada pago posterior se documenta con un CFDI tipo P (REP).' },
        ],
      },
      {
        heading: 'Estatus ante el SAT',
        entries: [
          { term: 'Vigente', def: 'El CFDI está activo y es válido ante el SAT.' },
          { term: 'Cancelado', def: 'El emisor lo canceló; no tiene efectos fiscales.' },
          { term: 'Sin verificar', def: 'Aún no se ha consultado su estatus real ante el SAT.' },
        ],
      },
    ],
  },

  facturar: {
    title: 'Facturación — guía',
    intro: 'Emisión y timbrado de CFDI 4.0 vía PAC (SW/Conectia). Aquí el significado de cada opción.',
    groups: [
      {
        heading: 'Tipo de factura',
        entries: [
          { term: 'Global (mostrador)', def: 'Un solo CFDI a PÚBLICO EN GENERAL (XAXX010101000) que agrupa las ventas de mostrador del periodo. Lleva nodo de Información Global.' },
          { term: 'Nominativa', def: 'Factura a un cliente específico con sus datos fiscales (RFC, razón social, régimen, CP, uso de CFDI).' },
        ],
      },
      {
        heading: 'Método de pago',
        entries: [
          { term: 'PUE', def: 'Pago en Una Exhibición: se paga de contado al emitir.' },
          { term: 'PPD', def: 'Pago en Parcialidades o Diferido: a crédito; cada pago se documenta después con un REP.' },
        ],
      },
      {
        heading: 'Forma de pago (SAT)',
        entries: [
          { term: '01', def: 'Efectivo.' },
          { term: '03', def: 'Transferencia electrónica de fondos.' },
          { term: '04', def: 'Tarjeta de crédito.' },
          { term: '28', def: 'Tarjeta de débito.' },
          { term: '99', def: 'Por definir (habitual en PPD).' },
        ],
      },
      {
        heading: 'Motivo de cancelación (SAT)',
        entries: [
          { term: '01', def: 'Comprobante con errores CON relación: requiere el UUID del CFDI que lo sustituye.' },
          { term: '02', def: 'Comprobante con errores SIN relación (el más común).' },
          { term: '03', def: 'No se llevó a cabo la operación.' },
          { term: '04', def: 'Operación nominativa incluida en una factura global.' },
        ],
      },
      {
        heading: 'Notas',
        entries: [
          { term: 'NC (Egreso)', def: 'Nota de crédito: CFDI de Egreso relacionado (01) a una factura, para devoluciones/descuentos/bonificaciones.' },
          { term: 'REP', def: 'Complemento de recepción de pagos: acredita el pago de una factura a crédito (PPD).' },
        ],
      },
    ],
  },

  conciliacion: {
    title: 'Conciliación fiscal — guía',
    intro: 'Cruce determinista de lo descargado del SAT contra tus pagos y tu contabilidad. Solo cubre periodos ya descargados.',
    groups: [
      {
        heading: 'Vistas',
        entries: [
          { term: 'REP por reclamar', def: 'Facturas a crédito (PPD) que ya pagamos y cuyo REP no ha llegado, por proveedor. «Copiar para el correo» arma el reclamo; «Marcar reclamado» deja constancia de que se pidió.' },
          { term: 'Vista «Saldo insoluto»', def: 'Facturas PPD con pagos parciales y saldo pendiente.' },
          { term: 'CFDI ↔ póliza', def: 'Cruza los CFDI descargados contra los gastos registrados en la contabilidad (heurístico).' },
        ],
      },
      {
        heading: 'Complementos de pago (REP)',
        entries: [
          { term: 'PUE', def: 'Pago en Una Exhibición: se pagó de contado; no requiere REP.' },
          { term: 'PPD', def: 'Pago en Parcialidades o Diferido: a crédito; cada pago debe documentarse con un REP.' },
          { term: 'Sin ligar', def: 'Factura sin REP que no está ligada a un pago en Kepler ni tiene egreso en ContPAQi: no se sabe si ya se pagó.' },
          { term: 'Vencida', def: 'Factura con pago en Kepler o egreso en ContPAQi cuyo REP no llegó y ya pasó su límite: el día 5 del mes siguiente al pago. Es lo que se reclama.' },
          { term: 'Por vencer', def: 'Factura con pago en Kepler o egreso en ContPAQi que todavía está dentro del plazo del REP. Se ve, no se reclama.' },
          { term: 'Sin pago', def: 'Factura sin ningún pago registrado en Kepler ni egreso en ContPAQi: el proveedor todavía no debe REP.' },
          { term: 'Reclamado', def: 'Contabilidad ya le pidió el REP al proveedor. «Facturas nuevas desde entonces» son las que ese reclamo no incluyó.' },
          { term: 'Saldo insoluto', def: 'Parte de una factura PPD que todavía no se ha pagado (total − pagado).' },
        ],
      },
      {
        heading: 'Cruce CFDI ↔ póliza',
        entries: [
          { term: 'Gastos sin CFDI', def: 'Egreso registrado en la póliza sin un CFDI que lo respalde: riesgo de no poder deducir.' },
          { term: 'CFDI sin póliza', def: 'Comprobante recibido del SAT que aún no está registrado en la contabilidad.' },
        ],
      },
    ],
  },

  diagnostico: {
    title: 'Diagnóstico de facturación — guía',
    intro: 'Errores de timbrado/cancelación/REP traducidos con la base de conocimiento SAT/PAC, con su causa y solución.',
    groups: [
      {
        heading: 'Tipo de error',
        entries: [
          { term: 'Timbrado', def: 'Falló el sellado/timbrado de una factura ante el PAC/SAT.' },
          { term: 'Nota de crédito', def: 'Falló la emisión de un CFDI de Egreso (devolución/descuento).' },
          { term: 'Complemento de pago (REP)', def: 'Falló la emisión del complemento que acredita el pago de una PPD.' },
          { term: 'Cancelación', def: 'Falló la solicitud de cancelación de un CFDI ante el SAT.' },
        ],
      },
      {
        heading: 'Severidad',
        entries: [
          { term: 'Crítico', def: 'Bloquea la operación fiscal; requiere atención inmediata.' },
          { term: 'Aviso', def: 'Debe resolverse pero no bloquea del todo.' },
          { term: 'Info', def: 'Informativo; útil para contexto.' },
        ],
      },
      {
        heading: 'Cómo funciona',
        entries: [
          { term: 'Auto-registro', def: 'Cada error se registra solo cuando falla un timbrado/cancelación/REP.' },
          { term: 'Auto-resolución', def: 'Se marca resuelto cuando un intento posterior tiene éxito.' },
          { term: 'Reintentar', def: 'Vuelve a intentar el timbrado de los pedidos pendientes; es idempotente (no duplica).' },
        ],
      },
    ],
  },

  diot: {
    title: 'DIOT / IVA — guía',
    intro: 'Declaración Informativa de Operaciones con Terceros + resumen de IVA, calculado con flujo efectivo sobre los CFDI.',
    groups: [
      {
        heading: 'Tipo de tercero',
        entries: [
          { term: '04 Nacional', def: 'Proveedor con RFC mexicano.' },
          { term: '05 Extranjero', def: 'Proveedor del extranjero (sin RFC mexicano).' },
          { term: '15 Global', def: 'Operaciones agrupadas con público en general.' },
        ],
      },
      {
        heading: 'IVA',
        entries: [
          { term: 'IVA trasladado', def: 'El IVA que cobras en tus ventas (emitidas).' },
          { term: 'IVA acreditable', def: 'El IVA que pagas en tus compras y puedes descontar (recibidas).' },
          { term: 'IVA a cargo', def: 'Trasladado − acreditable, cuando es positivo: es lo que pagas al SAT.' },
          { term: 'IVA a favor', def: 'Cuando el acreditable supera al trasladado: queda saldo a favor.' },
        ],
      },
      {
        heading: 'Flujo efectivo',
        entries: [
          { term: 'PUE', def: 'Pago en Una Exhibición: el IVA cuenta en el mes de emisión.' },
          { term: 'PPD', def: 'Parcialidades/Diferido: el IVA cuenta cuando se paga (al recibirse el REP), no al emitir.' },
        ],
      },
    ],
  },

  impuestos: {
    title: 'Impuestos provisionales — guía',
    intro: 'Cálculo de APOYO del pago provisional mensual (ISR + IVA). Siempre valida con tu contador antes de declarar.',
    groups: [
      {
        heading: 'ISR provisional',
        entries: [
          { term: 'Coeficiente de utilidad', def: 'Factor de tu declaración anual del año pasado; estima la utilidad a partir de los ingresos (ingresos × coeficiente).' },
          { term: 'Ingresos nominales acum.', def: 'Ingresos del ejercicio acumulados hasta el mes, sin ajuste inflacionario.' },
          { term: 'Base gravable', def: 'Utilidad estimada − PTU pagada − pérdidas pendientes. Sobre esto se aplica la tasa.' },
          { term: 'PTU pagada', def: 'Participación de los Trabajadores en las Utilidades pagada en el año; se resta de la base.' },
          { term: 'Pérdidas pendientes', def: 'Pérdidas fiscales de años anteriores por amortizar; se restan de la base.' },
          { term: 'Tasa ISR', def: 'Tasa aplicable (30% para personas morales).' },
          { term: 'Pagos previos / retenido', def: 'Pagos provisionales de meses anteriores e ISR que te retuvieron; se acreditan contra el ISR causado.' },
        ],
      },
      {
        heading: 'IVA (flujo efectivo)',
        entries: [
          { term: 'IVA trasladado', def: 'El IVA que cobraste y que efectivamente se pagó (PUE, o PPD con REP).' },
          { term: 'IVA acreditable', def: 'El IVA que pagaste en compras y puedes descontar.' },
          { term: 'IVA a cargo / a favor', def: 'Trasladado − acreditable − retenido: si es positivo pagas al SAT; si es negativo queda a favor.' },
        ],
      },
    ],
  },

  materialidad: {
    title: 'Materialidad — guía',
    intro: 'Expediente de defensa por proveedor: demuestra que la operación fue real. Crítico si el proveedor aparece en listas negras del SAT.',
    groups: [
      {
        heading: 'Listas negras del SAT',
        entries: [
          { term: 'EFOS 69-B', def: 'Empresas que Facturan Operaciones Simuladas: el SAT presume que sus facturas son falsas. Comprar a un EFOS pone en riesgo tu deducción.' },
          { term: 'Art. 69', def: 'Contribuyentes con incumplimientos publicados (no localizados, créditos firmes, etc.).' },
        ],
      },
      {
        heading: 'Cadena de suministro',
        entries: [
          { term: 'Orden → Recepción → Factura → Pago', def: 'La secuencia que prueba que la operación existió.' },
          { term: 'Recepción', def: 'La entrada física a almacén: es la evidencia MÁS fuerte de materialidad.' },
          { term: 'Materialidad', def: 'Demostrar con documentos y hechos que el bien/servicio realmente se recibió y se pagó.' },
        ],
      },
      {
        heading: 'Conciliación CFDI ↔ operación',
        entries: [
          { term: 'Confirmada', def: 'Ligaste el CFDI a una operación real: cuenta como evidencia.' },
          { term: 'Sugerida', def: 'El motor propone el enlace por RFC + importe (±$1) + fecha (±5 días); falta que confirmes.' },
          { term: 'Match débil / sin RFC', def: 'La operación no trae RFC; se cruzó solo por importe+fecha. Verifica el nombre antes de confirmar.' },
          { term: 'Sin operación', def: 'No hay operación que respalde el CFDI en el rango: es un riesgo.' },
        ],
      },
      {
        heading: 'Veredicto',
        entries: [
          { term: 'Sólida / Revisar / Crítico', def: 'Nivel de defensa del expediente según listas negras, % de recepción física y completitud de la cadena.' },
        ],
      },
    ],
  },

  credenciales: {
    title: 'Credenciales SAT — guía',
    intro: 'Bóveda de la e.firma para autorizar la descarga masiva del SAT. El material privado se cifra y nunca se devuelve por la API.',
    groups: [
      {
        heading: 'Qué es cada cosa',
        entries: [
          { term: 'e.firma (FIEL)', def: 'Firma Electrónica Avanzada: identifica al contribuyente ante el SAT. Autoriza la descarga masiva de CFDI. (No es el CSD del timbrado, ese vive en el PAC.)' },
          { term: '.cer', def: 'El certificado (parte pública) de la e.firma.' },
          { term: '.key', def: 'La llave privada de la e.firma — el material secreto; se cifra en reposo.' },
          { term: 'Contraseña de la llave', def: 'La clave que protege el archivo .key.' },
          { term: 'CIEC', def: 'Clave de acceso al portal web del SAT (usuario/contraseña). Opcional aquí.' },
        ],
      },
      {
        heading: 'Estado',
        entries: [
          { term: 'Vigente / Vencida', def: 'Si el certificado sigue válido según su fecha de vencimiento.' },
          { term: 'Días', def: 'Días restantes antes de que venza el certificado (se marca en rojo si faltan menos de 30).' },
        ],
      },
      {
        heading: 'Seguridad',
        entries: [
          { term: 'AES-256-GCM', def: 'El .key y las contraseñas se cifran en reposo; solo se descifran un instante al firmar ante el SAT.' },
        ],
      },
    ],
  },

  'listas-sat': {
    title: 'Listas SAT — guía',
    intro: 'Proveedores tuyos que aparecen en las listas negras del SAT, cruzados contra tus egresos. El triage alimenta a Maat.',
    groups: [
      {
        heading: 'Listas',
        entries: [
          { term: 'EFOS 69-B', def: 'Empresas que Facturan Operaciones Simuladas: el SAT presume factura falsa. Comprarles arriesga tu deducción.' },
          { term: 'Art. 69', def: 'Contribuyentes con incumplimientos publicados (no localizados, créditos firmes, etc.).' },
        ],
      },
      {
        heading: 'Situación (severidad)',
        entries: [
          { term: 'Definitivo / Firme', def: 'Crítico: el estatus en la lista es definitivo. Máximo riesgo fiscal.' },
          { term: 'Presunto / No localizado / Exigible', def: 'Medio: aún no definitivo, pero requiere revisión.' },
          { term: 'Otros', def: 'Informativo.' },
        ],
      },
      {
        heading: 'Triage',
        entries: [
          { term: 'Confirmado', def: 'Revisaste y el riesgo es real; queda registrado para defensa/decisión.' },
          { term: 'Descartado', def: 'Falso positivo (p. ej. RFC homónimo); no se vuelve a marcar.' },
          { term: 'RFC con problema', def: 'RFC con formato inválido o genérico en tus egresos: corrige la captura.' },
        ],
      },
    ],
  },

  'polizas-cuadre': {
    title: 'Auditor de pólizas — guía',
    intro: 'Verifica que cada póliza cuadre (cargos = abonos) y detecta las que se subieron mal. Fuente: ContPAQi (libros fiscales) y Kepler (por sucursal).',
    groups: [
      {
        heading: 'Qué detecta',
        entries: [
          { term: 'No cuadra', def: 'La suma de cargos ≠ suma de abonos. Toda póliza debe cuadrar (partida doble).' },
          { term: 'Cuenta no afectable', def: 'Se posteó a una cuenta de agrupación en vez de una de detalle (hoja).' },
          { term: 'Periodo equivocado', def: 'La fecha de la póliza cae en un mes/año distinto al que se registró.' },
          { term: 'Duplicado', def: 'Misma referencia + cuenta + importe en folios distintos el mismo mes.' },
          { term: 'Importe ≠ CFDI', def: 'El importe posteado no coincide con el total del CFDI vinculado por UUID.' },
        ],
      },
      {
        heading: 'Fuentes',
        entries: [
          { term: 'ContPAQi', def: 'Libros fiscales (verdad del contador y el SAT). Trae el cuadre y el UUID del CFDI.' },
          { term: 'Kepler', def: 'Operación por sucursal (lo que ContPAQi consolida).' },
        ],
      },
    ],
  },
  'contabilidad-e': {
    title: 'Contabilidad electrónica — guía',
    intro: 'Genera los XML que exige el SAT (contabilidad electrónica 1.3) desde tu balanza contable.',
    groups: [
      {
        heading: 'Documentos',
        entries: [
          { term: 'Catálogo de cuentas', def: 'Estructura de tus cuentas con nivel, naturaleza y código agrupador SAT.' },
          { term: 'Balanza de comprobación', def: 'Saldo inicial, cargos (Debe), abonos (Haber) y saldo final por cuenta.' },
        ],
      },
      {
        heading: 'Código agrupador SAT',
        entries: [
          { term: 'Qué es', def: 'Clave del catálogo estándar del SAT (formato NNN o NNN.NN) a la que se mapea cada cuenta mayor tuya. Hace el catálogo 100% válido.' },
          { term: 'Cuenta mayor', def: 'Tu cuenta contable de primer nivel.' },
          { term: 'Naturaleza (D/A)', def: 'Deudora (D) o Acreedora (A).' },
          { term: 'manual / auto', def: 'Origen del mapeo: capturado por ti (manual) o auto-sugerido (conviene revisarlo).' },
        ],
      },
      {
        heading: 'Tipo de envío',
        entries: [
          { term: 'Normal', def: 'Primer envío del periodo.' },
          { term: 'Complementaria', def: 'Corrige una balanza ya enviada del mismo periodo.' },
        ],
      },
    ],
  },

  descarga: {
    title: 'Descarga masiva — ¿cómo funciona?',
    intro: 'Solicitudes de descarga de CFDI ante el SAT. El pipeline corre en segundo plano firmando con tu e.firma; el estado avanza solo.',
    groups: [
      {
        heading: 'Estado de la solicitud',
        entries: [
          { term: 'Nueva / Solicitada', def: 'Se registró y se pidió al SAT; esperando que la acepte.' },
          { term: 'En proceso', def: 'El SAT está generando los paquetes. Puede tardar minutos u horas.' },
          { term: 'Terminada', def: 'El SAT terminó de generar los paquetes; listos para descargar.' },
          { term: 'Descargada', def: 'Los paquetes se bajaron y sus CFDI ya están en el almacén.' },
          { term: 'Error / Rechazada / Vencida', def: 'La solicitud falló, el SAT la rechazó, o pasó la ventana de 72 h para descargar.' },
        ],
      },
      {
        heading: 'Requisitos',
        entries: [
          { term: 'e.firma', def: 'Se requiere la e.firma (FIEL) del RFC cargada en Credenciales para firmar la solicitud.' },
          { term: 'Ventana de 72 h', def: 'El SAT limita a 72 horas la descarga de los paquetes una vez generados.' },
        ],
      },
    ],
  },

  // [CV.24] El verificador de mostrador: la clienta ve el precio, así que las dos reglas
  // que importan son de dónde salió la cifra y qué unidad está cotizando.
  verificador: {
    title: 'Verificador de precios — guía',
    intro: 'Consulta el precio de venta de un producto por su clave o su código de barras. El precio sale del ERP en el momento; si no hay red, sale del respaldo descargado en esta máquina y la pantalla lo advierte.',
    groups: [
      {
        heading: 'De dónde sale el precio',
        entries: [
          { term: 'Precio en línea', def: 'Se consultó al ERP en ese instante. Es el precio vigente.' },
          { term: 'Precio de respaldo', def: 'No hubo red (o tardó más de 2.5 segundos) y el precio salió del catálogo descargado en esta máquina. Puede haber cambiado desde entonces: antes de cobrar, confirma en caja.' },
          { term: 'Sin conexión y sin respaldo', def: 'No hay red y esta máquina nunca descargó el catálogo, así que no hay con qué contestar. No significa que el producto no exista.' },
          { term: 'Respaldo local', def: 'Copia del catálogo de precios de ESTA sucursal guardada en el navegador. Se actualiza sola al entrar si tiene más de 12 horas, y con el botón Actualizar respaldo cuando haga falta.' },
        ],
      },
      {
        heading: 'Qué precio se muestra',
        entries: [
          { term: 'IVA incluido', def: 'La cifra grande es lo que paga el público. El IVA y el IEPS que le aplican se anotan debajo.' },
          { term: 'Unidad', def: 'El precio va por unidad de venta (pieza, paquete, caja). Si el producto se vende en varias, las demás aparecen listadas debajo con su equivalencia.' },
          { term: 'Sin precio cargado', def: 'El producto existe pero el ERP no tiene precio de venta para él: no se puede verificar y hay que preguntar en caja.' },
        ],
      },
      {
        heading: 'La sucursal importa',
        entries: [
          { term: 'Por qué se elige sucursal', def: 'El mismo código puede tener precio distinto entre plazas. La pantalla usa la sucursal de tu cuenta; si la máquina del mostrador no tiene cuenta propia, se le pasa la sucursal en la dirección (?sucursal=NN).' },
          { term: 'Datos hace N', def: 'Hace cuánto se revisaron por última vez los precios de esa sucursal contra el ERP (se revisan cada pocos segundos, cambien o no). Si dice horas, el precio pudo cambiar y aún no llegar.' },
          { term: 'Frescura del ERP sin medir', def: 'El sistema no tiene registro de que esa sucursal se haya revisado contra el ERP. No significa que el precio esté mal: significa que nadie puede afirmar que esté al día. Es dato para Sistemas.' },
        ],
      },
      {
        // [VAC.U15] Lo que el mostrador ve en la tarjeta y no es obvio. Cada definición está
        // anclada a la regla real de KpService (guardas del mayoreo) y de la pantalla.
        heading: 'Mayoreo y ahorro',
        entries: [
          { term: 'Precio por mayoreo', def: 'El precio que se cobra cuando el cliente lleva al menos la cantidad indicada ("Llevando 3 o más piezas"). Sólo se muestra si el ERP trae una cantidad mínima real y el precio es más barato que el normal; si falta cualquiera de las dos, no se muestra mayoreo.' },
          { term: 'Ahorras $X por unidad', def: 'Cuánto menos paga el cliente por cada unidad a precio de mayoreo, comparado con el precio normal. Debajo va el total que ahorra si lleva justo la cantidad mínima. El porcentaje es el descuento por unidad, no del total.' },
          { term: 'Equivale a N piezas', def: 'El mínimo del mayoreo de paquete contado en piezas, para poder compararlo con el de pieza (12 paquetes de 12 piezas son 144 piezas). Si el sistema no pudo calcularlo, la línea no aparece.' },
          { term: 'Dos mayoreos en la misma tarjeta', def: 'Pieza y paquete tienen cada uno su propia cantidad mínima y su propio precio. Son dos condiciones de compra distintas, separadas por una línea: aplica la que el cliente cumpla.' },
        ],
      },
      {
        heading: 'Avisos que hay que leer antes de cobrar',
        entries: [
          { term: 'Este precio acaba de cambiar', def: 'Mientras el precio estaba en pantalla, el ERP lo modificó. Se muestra el anterior para ver la diferencia. Confirma en caja antes de cobrar. En modo kiosco este aviso no se muestra: es para quien atiende, no para el cliente.' },
          { term: 'Ese código está en N productos', def: 'El mismo código de barras está registrado en más de un producto del catálogo. Lo que se ve es UNO de ellos, elegido por orden, no una afirmación: confirma cuál tienes en la mano. Es dato para corregir el catálogo.' },
          { term: 'Precios distintos entre plazas', def: 'El producto tiene precio diferente en distintas sucursales y no se pudo acotar a la tuya. Confírmalo en caja.' },
          { term: 'Tu sucursal no tiene este producto cargado', def: 'El producto existe, pero no en tu plaza: el precio mostrado es de otra sucursal y puede no ser el tuyo.' },
          { term: 'El código que escaneaste es de [unidad]', def: 'Cada unidad (pieza, paquete, caja) tiene su propio código de barras. La cifra grande es el precio de la unidad que se escaneó; las demás aparecen debajo.' },
        ],
      },
      {
        heading: 'Modo kiosco y cámara',
        entries: [
          { term: 'Modo kiosco', def: 'Pantalla completa para que el cliente consulte solo. Oculta el botón de cámara y los datos internos del producto (código, origen del precio, aviso de cambio). Se activa y se sale con el botón de la esquina.' },
          { term: 'Escanear con la cámara', def: 'En un celular o tableta, el botón "Escanea tu Producto" abre la cámara para leer el código de barras. No aparece en modo kiosco, donde se usa el lector del mostrador.' },
        ],
      },
    ],
  },
  arqueo: {
    title: 'Arqueo de caja — guía',
    intro: 'Conteo del efectivo físico en la caja. Es CIEGO: cuentas por denominación sin ver el monto esperado; al guardar, el sistema revela tu diferencia real. Solo ves tu sucursal.',
    groups: [
      {
        heading: 'Tipo de arqueo',
        entries: [
          { term: 'Cierre de día', def: 'Conteo final de la jornada de una caja; se compara contra el corte del sistema.' },
          { term: 'Relevo (cambio de turno)', def: 'Entrega de la caja de un cajero saliente a uno entrante; se sella el monto entregado.' },
        ],
      },
      {
        heading: 'Resultado',
        entries: [
          { term: 'Contado', def: 'La suma del efectivo que capturaste por denominación.' },
          { term: 'Esperado', def: 'Lo que el sistema (corte) dice que debería haber en la caja. No lo ves hasta guardar.' },
          { term: 'Faltante', def: 'Contaste MENOS de lo esperado (diferencia positiva): falta dinero en la caja.' },
          { term: 'Sobrante', def: 'Contaste MÁS de lo esperado (diferencia negativa): sobra dinero en la caja.' },
          { term: 'Cuadrado', def: 'Contado = esperado: la caja cuadra exacto.' },
          { term: 'Sin corte aún', def: 'Se guardó tu conteo pero todavía no hay corte del sistema para comparar; la diferencia aparecerá cuando se procese.' },
        ],
      },
      {
        heading: 'Por qué es ciego',
        entries: [
          { term: 'Arqueo ciego', def: 'Cuentas sin ver el esperado para que el conteo sea honesto y no se ajuste al número objetivo. La diferencia se revela solo al final.' },
        ],
      },
    ],
  },
  bancos: {
    title: 'Conciliación bancaria — guía',
    intro: 'Reemplaza el Excel manual de bancos. Cada mes: subes los estados de cuenta, el motor clasifica los movimientos contra un catálogo alineado a Kepler, y la pantalla te dice si TODO cuadra — y si no, exactamente qué falta y dónde.',
    groups: [
      {
        heading: 'Las vistas',
        entries: [
          { term: 'Cierre', def: 'La respuesta del mes: ¿cuadra o no? Arriba el veredicto y el resumen del dinero; abajo la lista de "qué falta", ordenada por impacto, con un botón que te lleva al lugar exacto de arreglarlo.' },
          { term: 'Movimientos', def: 'Todos los ingresos y egresos del periodo. Aquí clasificas (asignas categoría) lo que el motor dejó "sin clasificar".' },
          { term: 'Concentrado', def: 'Pivote cuenta × grupo (ingresos, compras, gastos, traspasos…): en qué se movió el dinero por banco.' },
          { term: 'Conciliación', def: 'Cruce contra Kepler: cuántos retiros ya tienen su pago en el mayor, y qué quedó sin conciliar por ambos lados.' },
          { term: 'Cuentas', def: 'Cuadre de saldos por cuenta. Clic en una cuenta para ver sus movimientos.' },
        ],
      },
      {
        heading: 'Cuadre de saldos',
        entries: [
          { term: 'Cuadre', def: 'Saldo inicial + depósitos − retiros debe dar el saldo final del estado de cuenta. Si no da, falta capturar un movimiento o el saldo está mal tecleado.' },
          { term: 'Δ (delta)', def: 'La diferencia entre el saldo calculado y el saldo final real. Δ = 0 (o ±$1,000 de tolerancia) = cuadra.' },
          { term: 'Renglón donde salta', def: 'Cuando una cuenta no cuadra, la fila expande el/los movimiento(s) exactos donde el saldo del banco salta más de lo que explica el movimiento: ahí está el error.' },
          { term: 'TI = TE', def: 'Traspasos internos: dinero movido entre cuentas propias. Lo que entra (TI) debe ser igual a lo que sale (TE) y netear a cero. Si no netean, falta el otro lado del traspaso.' },
        ],
      },
      {
        heading: 'Conciliación vs Kepler',
        entries: [
          { term: '102', def: 'La cuenta contable única con la que Kepler agrupa TODOS los bancos. El workbook es el detalle por banco que Kepler colapsa en ese 102.' },
          { term: 'Conciliado / sin conciliar', def: 'Un retiro del banco se "concilia" cuando se encuentra su pago equivalente en el 102 de Kepler (mismo monto ± fecha). "Sin conciliar" = aún no se le encontró par.' },
          { term: 'Caja (control-total)', def: 'Compara el total de depósitos/retiros del banco contra los cargos/abonos del 102. Excluye traspasos internos.' },
          { term: 'Retiros vs depósitos', def: 'El lado de RETIROS (banco vs abonos del 102) es la conciliación real: cada diferencia se persigue. El lado de DEPÓSITOS es un memo — mezcla banco + CAJA GENERAL (efectivo) + cobranza de otra sucursal, y el 102 no es su espejo, así que ese Δ no se persigue 1 a 1.' },
          { term: 'Factoraje', def: 'Financiamiento de compras. Los pagos por factoraje reducen el pasivo en Kepler (cuenta 210), NO son abono al 102 — por eso nunca concilian contra el 102 y no son un gap.' },
        ],
      },
      {
        heading: 'Clasificación',
        entries: [
          { term: 'Sin clasificar', def: 'Movimiento sin categoría asignada. No entra a ningún grupo del cuadre → hay que clasificarlo (a mano o creando una regla).' },
          { term: 'Regla', def: 'Patrón (código + concepto → categoría) que el motor aplica automáticamente al importar. Editable en ⚙ Config. "Reclasificar" re-aplica las reglas respetando lo que marcaste a mano.' },
          { term: 'Categoría', def: 'Etiqueta limpia alineada a una cuenta contable de Kepler (nómina, compra_mercancia, comisión_bancaria…).' },
        ],
      },
    ],
  },
  // [BFU.4.5.13] Bancos › Ingresos y egresos: qué es «explicado» y de dónde sale cada grupo.
  bancos_ingresos_egresos: {
    title: 'Ingresos y egresos: de dónde viene y a dónde va cada peso',
    intro: 'Cada renglón de la descarga del banco del mes, separado en lo que entró y lo que salió. Lo que entró se agrupa por su ORIGEN (el documento de Kepler con el que está casado); lo que salió, por el ÁREA que lo explica. La cifra grande es lo que todavía falta explicar.',
    groups: [
      {
        heading: 'Qué cuenta como explicado',
        entries: [
          { term: 'Explicado', def: 'Tiene su documento de Kepler, su pago del Calendario, su cliente declarado o una categoría con evidencia. Un depósito que el motor llamó «cobranza» sólo por ser depósito NO está explicado.' },
          { term: 'Falta explicar', def: 'Lo que no está explicado. Arriba se dice en pesos; en las tablas, en movimientos («Movs. por explicar»; «todos» cuando no hay ninguno explicado). Al abrirlo ves cada movimiento con su motivo.' },
          { term: 'Tarde', def: 'Lleva más de 5 días hábiles sin ligar: Kepler ya tuvo tiempo de capturarlo.' },
          { term: 'Los colores', def: 'Verde con palomita: explicado. Ámbar: falta explicar y todavía está a tiempo. Rojo: tarde. La barra de cada tabla reparte sus movimientos (sin lo de entre tus cuentas) en esos tres estados.' },
          { term: 'Sin clasificar', def: 'Movimientos del libro (banco y caja) que todavía no tienen categoría contable. Es otra lista: un movimiento puede estar explicado y sin categoría, o al revés.' },
        ],
      },
      {
        heading: 'De dónde vino lo que entró',
        entries: [
          { term: 'Venta de tienda', def: 'El depósito casado con el cobro de un corte de caja de la sucursal. Se abre por sucursal y cada una lleva a sus cortes de caja.' },
          { term: 'Cobranza de facturas', def: 'El depósito casado con el cobro de una factura a un cliente.' },
          { term: 'SPEI devuelto', def: 'Una transferencia que enviaste y el banco regresó. No es lo mismo que «Devolución» en Sin documento: ahí el banco sólo dice «devolución» y falta saber de qué.' },
          { term: 'Entre tus cuentas', def: 'Dinero que pasó de una cuenta tuya a otra. No es ingreso ni egreso: va en su propio renglón, debajo del total de cada tabla, y no se suma a él.' },
          { term: 'Sin documento', def: 'Depósitos que no casan con ningún documento de Kepler. El grupo es lo que escribe el banco (tarjeta, efectivo, transferencia, préstamo): una pista para ligarlo, no una explicación.' },
        ],
      },
      {
        heading: 'Quién explica lo que salió',
        entries: [
          { term: 'De un área', def: 'El área dueña de la categoría del retiro (Compras, Tesorería, Recursos Humanos…).' },
          { term: 'Todavía de nadie', def: '«En plazo de captura»: Kepler todavía puede capturarlo. «Por asignar»: Kepler no lo tiene y Tesorería decide de quién es.' },
        ],
      },
    ],
  },
  // ── Abouts enfocados por sección del tablero de bancos (CB.13.1) ──
  bancos_caja: {
    title: 'Cuadre de caja: cómo cerrarlo',
    intro: 'Compara lo que entró/salió del banco contra el 102 de Kepler. El lado de RETIROS es la conciliación real (cada diferencia se persigue); el de DEPÓSITOS es un memo. El número rojo del lado retiros NO es todo error de Kepler — se parte en tres cosas, y solo una se captura en Kepler.',
    resolve: [
      {
        heading: 'Depósitos (Δ del lado que entra) — memo',
        kind: 'info',
        intro: 'No es un gap. Los depósitos mezclan banco + efectivo de CAJA GENERAL (que Kepler asienta en caja, no en el 102) + cobranza que entra por otra sucursal. La columna de depósitos no es espejo del mayor 102.',
        steps: [
          'No se corrige contra el 102: es informativo.',
          'Si se quiere cuadrar, se hace por caja/sucursal por separado, no contra el 102 de banco.',
        ],
      },
      {
        heading: 'Retiros ① — Factoraje',
        kind: 'info',
        intro: 'Los pagos por factoraje reducen el pasivo en Kepler (cuenta 210); no son abono al 102, así que nunca concilian contra el 102.',
        steps: [
          'En Kepler confirma que el pago esté en 210 (acreedor factoraje).',
          'Si está en 210, es correcto — no se toca.',
        ],
      },
      {
        heading: 'Retiros ② — Nómina, comisiones y tarjeta',
        kind: 'info',
        intro: 'Kepler los agrupa en una póliza mensual (nómina en 601, comisiones bancarias en 611-003), no transfer por transfer. El dinero YA está en el 102, solo que agrupado.',
        steps: [
          'No se corrige: es diferencia de granularidad de captura.',
          'Por eso el cuadre casa por monto pero no 1 a 1 por conteo.',
        ],
      },
      {
        heading: 'Retiros ③ — Pagos a proveedor sin póliza en el 102',
        kind: 'fix',
        intro: 'Éste SÍ se captura en Kepler: pagos de mercancía que salieron del banco pero no tienen egreso aplicado en el 102.',
        steps: [
          'En Kepler abre el auxiliar del 102 (bancos) del periodo.',
          'Busca la póliza de egreso por beneficiario + monto + fecha.',
          'Si NO existe → captúrala: abono al 102 / cargo al proveedor (aplica el pago a su factura).',
          'Si existe pero en otra cuenta de banco → reclasifícala al 102 correcto.',
          'La lista exacta por proveedor está en el tab Conciliación → "Pagos Kepler (102) sin conciliar".',
        ],
      },
    ],
  },

  bancos_sin_clasificar: {
    title: 'Movimientos sin clasificar',
    intro: 'Movimientos del banco a los que el motor aún no les asignó categoría. Por ahora la clasificación NO se edita aquí — para el cuadre lo que importa es que el movimiento esté bien registrado en Kepler.',
    resolve: [
      {
        heading: 'Qué hacer en Kepler',
        kind: 'fix',
        steps: [
          'En Kepler, busca cada movimiento por monto + fecha en el auxiliar del 102 (o en la cuenta del beneficiario).',
          'La contracuenta que usó Kepler te dice su naturaleza: nómina 601, servicios 603, comisión bancaria 611-003, etc.',
          'Si el movimiento NO está registrado en Kepler, captúralo en la cuenta correcta — ese es el gap real que cierra el cuadre.',
          'Los patrones que más pesan salen listados abajo (código + concepto) para ubicarlos rápido.',
        ],
      },
    ],
  },

  // [CB.62] Bancos › Contra Kepler › Comisiones.
  bancos_comisiones: {
    title: 'Comisiones del banco que faltan en Kepler',
    intro: 'Por cada venta con tarjeta, el banco cobra una comisión y su IVA. Hoy Finanzas los captura a mano en Kepler: una solicitud y un gasto por sucursal, banco y día de venta, y un pago por cada cargo del banco. Esta vista los saca de la descarga del banco y dice cuáles faltan. Todavía no escribe en Kepler.',
    groups: [
      {
        heading: 'Cómo leerla',
        entries: [
          { term: 'Día de venta', def: 'El día en que se vendió, no el día en que el banco cobró. El banco no lo dice: lo dice el depósito de esa venta, que la sucursal captura en Kepler («VTA DEL 02-11-26»). Por eso los cargos de un lunes se reparten en viernes, sábado y domingo.' },
          { term: 'Listos', def: 'Días que Finanzas no ha tocado en Kepler y que la Suite puede armar completos: solicitud, gasto, un pago por cargo (igual al banco, al centavo) y su póliza.' },
          { term: 'Finanzas los dejó a medias', def: 'Finanzas ya capturó la solicitud o el gasto de ese día, pero no todos sus pagos. La Suite no escribe encima: se terminan en Kepler.' },
          { term: 'Esperando a la sucursal', def: 'La sucursal todavía no captura en Kepler el depósito de esa venta, y sin él no se sabe de qué sucursal ni de qué día es. Suele tardar de 0 a 5 días; pasados 10, pasa a revisión.' },
          { term: 'Por revisar', def: 'Algo no cuadra y la Suite no adivina: el depósito dice un día imposible, Finanzas tiene un gasto de ese día con otros importes, o el IVA no es el 16 % de su comisión. Cada renglón dice por qué.' },
        ],
      },
    ],
  },

  bancos_traspasos: {
    title: 'Traspasos entre tus cuentas',
    intro: 'Cuando el dinero pasa de una cuenta de la empresa a otra, el banco deja dos movimientos: la salida en una cuenta y la entrada en la otra. Kepler lo registra como una «Transferencia bancaria» (N-A-26) de la sucursal de oficinas. Esta vista junta las dos piernas, dice si Kepler ya lo tiene y, si no, la Suite lo escribe sola con un PDF de soporte.',
    groups: [
      {
        heading: 'Cómo leerla',
        entries: [
          { term: 'Por qué es traspaso', def: 'Lo que une las dos piernas: la salida nombra la cuenta destino (por su CLABE o su número), la entrada nombra la de origen, o las dos traen la misma clave de rastreo o referencia. Con eso, en los meses que Kepler tiene completos, 98 de cada 100 coinciden con lo que se tecleó a mano.' },
          { term: 'Por confirmar', def: 'Las dos piernas coinciden en importe y día, pero nada más las une (sólo dicen el banco, o sólo la marca de Tesorería en su libro). La Suite no lo escribe sola: una persona lo confirma con un clic.' },
          { term: 'Kepler con otra cuenta', def: 'Kepler ya tiene un traspaso de ese importe y ese día, pero con una cuenta distinta a la que dice el banco. Casi siempre es un tecleo equivocado: se corrige en Kepler. La Suite no escribe otro para no mover el dinero dos veces.' },
          { term: 'Piernas sin pareja', def: 'El banco movió una sola cuenta: la otra no tiene estado de cuenta en la Suite ese día, el banco regresó el SPEI, o el dinero fue a una cuenta que no es de la empresa. Cada una dice por qué.' },
          { term: 'PDF de soporte', def: 'Las dos piernas tal como las entregó el banco, por qué la Suite sabe que es traspaso y lo que quedó en Kepler (folio y póliza). Sale de lo que se guardó al escribirlo: siempre el mismo.' },
        ],
      },
    ],
  },

  bancos_cobros_clientes: {
    title: 'Cobros de clientes',
    intro: 'Cada depósito de un cliente de crédito que el banco permite reconocer: por su clave en la referencia (MD, la sucursal y la clave, como MD06C1001) o por el RFC de quien transfiere. La Suite propone el cobro sólo si una factura de ese cliente debía exactamente ese importe el día del depósito. Por ahora sólo lo muestra: quien registra sigue siendo Crédito y Cobranza en Kepler, y aquí se compara lo que haría la Suite con lo que se tecleó.',
    groups: [
      {
        heading: 'Cómo leerla',
        entries: [
          { term: 'Se registrarían solos', def: 'Depósitos con un solo cliente reconocido, una sola factura que debía ese importe exacto y forma de pago clara (efectivo o transferencia).' },
          { term: 'Kepler dice otra cosa', def: 'La persona registró ese importe en Kepler, hasta 5 días antes o después, pero a otra factura o a otro cliente. Uno de los dos está mal: se revisa antes de que la Suite registre sola.' },
          { term: 'Nadie lo ha registrado', def: 'Todavía no hay un cobro en Kepler por ese depósito. Es lo que la Suite registraría primero cuando se encienda.' },
          { term: 'A mano', def: 'Depósitos que traen una clave o un RFC, pero no alcanza para registrarlos solos: se dice por qué y qué cliente se leyó. Los que no traen ni clave ni RFC no se muestran.' },
        ],
      },
    ],
  },
  // `[CAU.8.3]` Crédito › Depósitos. Lo lee Crédito y Cobranza (y Tesorería): qué dice cada clase y qué hacer con ella.
  credito_depositos: {
    title: 'Depósitos',
    intro: 'De cada cobro de crédito que se registró en Kepler, si el dinero ya está en el banco. Lo dice la conciliación de bancos (Tesorería liga cada movimiento del estado de cuenta con su documento de Kepler): un cobro está en el banco cuando la conciliación lo ligó a un movimiento. Los importes llevan impuestos. Se ven los pagos de las fechas elegidas y, además, lo de antes que todavía no está confirmado en el banco.',
    groups: [
      {
        heading: 'Qué quiere decir cada tarjeta',
        entries: [
          { term: 'Falta depositar', def: 'El estado de cuenta de esa cuenta ya llega a días posteriores al pago y el cobro no aparece, ni hay un depósito del mismo importe sin ligar. Es lo que hay que buscar con el vendedor o el cliente.' },
          { term: 'Falta ligar', def: 'La conciliación no ligó el cobro, pero en el banco hay un depósito del mismo importe, al centavo, a 10 días o menos, que tampoco está ligado a nada. Probablemente es ese: se pide a Tesorería que lo ligue. No es prueba, sólo coincide el importe.' },
          { term: 'Todavía no se sabe', def: 'No se puede decir si llegó: el estado de cuenta de esa cuenta no está cargado hasta después del pago, la cuenta no se concilia, o la conciliación no encuentra el documento. No es «falta»: hay que esperar o pedir el estado de cuenta.' },
          { term: 'En el banco', def: 'La conciliación lo ligó a uno o más movimientos del banco. Un depósito que pagó varios cobros aparece en cada uno con su importe entero.' },
          { term: 'En el banco, probable', def: 'La conciliación lo ligó con un pase débil (uno que la Suite no usa para decidir sola). Lo más seguro es que esté, pero conviene que Tesorería lo confirme.' },
          { term: 'En otra cuenta', def: 'El cobro se capturó en Kepler a una cuenta que no es de banco: una caja, Caja General o una cuenta puente. La conciliación de bancos no lo sigue, así que no se puede decir aquí si llegó al banco.' },
          { term: 'Antes del periodo', def: 'Un cobro con fecha anterior a las fechas elegidas que todavía no está confirmado en el banco. Se muestra siempre, para que lo viejo no se pierda al cambiar las fechas.' },
        ],
      },
    ],
  },
  bancos_efectivo_tienda: {
    title: 'Efectivo de las tiendas',
    intro: 'Cada tienda deposita el efectivo de su venta con una referencia de seis dígitos: su clave, el mes y el día de la venta, sin espacios. La venta del 11 de diciembre de la tienda 06 se deposita con 061211, aunque se deposite el 12. Con esa referencia la Suite sabe de qué tienda y de qué día es cada depósito.',
    groups: [
      {
        heading: 'Cómo leerla',
        entries: [
          { term: 'Con la referencia de la tienda', def: 'Depósitos en efectivo cuya referencia dice una tienda que existe y un día de venta de 0 a 7 días antes del depósito. Cualquier otro número del banco no cuenta.' },
          { term: 'Sin referencia', def: 'Depósitos en efectivo que no traen la referencia: de una tienda que todavía no la escribe, o de un cliente. No se sabe de qué tienda son.' },
          { term: 'Cobro de la tienda', def: 'El cobro (U-A-5) que la tienda tecleó en Kepler por el mismo importe, en la misma cuenta, hasta 3 días antes o después. Si dice otra tienda u otro día que la referencia, uno de los dos está mal.' },
          { term: 'No cuadra', def: 'El día de venta cuyo depósito no es el efectivo que espera su arqueo, o cuyo arqueo no tiene ese día. Cuenta sólo los depósitos del mes que se está viendo.' },
        ],
      },
    ],
  },

  bancos_cobros_terminal: {
    title: 'Cobros de tarjeta de las tiendas',
    intro: 'Cada venta con tarjeta de una tienda llega al banco como uno o varios depósitos de la terminal, uno o varios días después. En Kepler, ese dinero se registra como un cobro (U-A-5) aplicado al corte de caja de la tienda. Hoy lo teclea la tienda; la Suite puede escribirlo sola cuando el banco y el arqueo del POS prueban juntos, al centavo, de qué día de venta es cada depósito.',
    groups: [
      {
        heading: 'Cómo leerla',
        entries: [
          { term: 'Escritos por la Suite', def: 'Depósitos cuyo cobro escribió la Suite en Kepler, con su folio y su póliza. Cada uno lleva en su referencia la marca SUITE-DT para ubicarlo. El cobro de terminal no tiene PDF ni factura.' },
          { term: 'Cedidos a la tienda', def: 'La Suite iba a escribirlo, volvió a mirar Kepler justo antes y la tienda ya lo había tecleado: no escribe encima.' },
          { term: 'Días detenidos', def: 'Días de venta cuyo día no se pudo probar. Cada uno dice por qué y quién lo destraba: unos se destraban solos (falta la descarga del banco, hay cajas sin cerrar), otros piden a alguien (un corte que no está en Kepler) y otros no tienen arreglo hoy (la tarjeta que registró el POS no iguala lo que depositó el banco: espera el detalle del banco).' },
          { term: 'Cobro doble', def: 'La Suite escribió el cobro de un depósito y después la tienda tecleó otro por lo mismo: el corte quedó cobrado dos veces. Se cancela uno en Kepler. Puede ser un aviso falso si dos depósitos distintos tienen casi el mismo importe: por eso se muestran los dos importes.' },
          { term: 'Encendida o apagada', def: 'La escritura se enciende tienda por tienda. Apagada, la Suite no escribe nada, pero esta vista sigue diciendo qué haría y sigue vigilando lo que ya escribió.' },
        ],
      },
    ],
  },

  bancos_saldo_no_cuadra: {
    title: 'El saldo de una cuenta no cierra',
    intro: 'Saldo inicial + depósitos − retiros debería dar el saldo final del estado de cuenta. Si no da, falta capturar un movimiento o un saldo/monto está mal tecleado.',
    resolve: [
      {
        heading: 'Encontrar y corregir el error',
        kind: 'fix',
        steps: [
          'La fila expande el/los renglón(es) donde el saldo del banco salta más de lo que explica el movimiento: ahí está el error.',
          'Si falta un movimiento, captúralo (o vuelve a subir el estado de cuenta si el Excel venía incompleto).',
          'Si el saldo inicial/final está mal tecleado, corrígelo en la fuente y reimporta.',
        ],
      },
    ],
  },

  bancos_traspaso_descuadre: {
    title: 'Los traspasos internos no netean',
    intro: 'Los traspasos entre cuentas propias (TI = entra, TE = sale) deben netear a cero: lo que sale de una cuenta entra en otra.',
    resolve: [
      {
        heading: 'Qué hacer en Kepler',
        kind: 'fix',
        steps: [
          'Si TI ≠ TE, en Kepler revisa que el traspaso tenga sus DOS lados capturados (cuenta origen y cuenta destino).',
          'Si falta un lado, captúralo en Kepler.',
          'Los traspasos reales (TI/TE) ya se miden aparte y netean a cero; un Spei u otro movimiento mal etiquetado como traspaso también descuadra — en Kepler verifica su cuenta real.',
        ],
      },
    ],
  },

  bancos_cuenta_sin_cargar: {
    title: 'Cuenta sin estado de cuenta',
    intro: 'La cuenta existe en el catálogo pero no tiene estado de cuenta cargado en este periodo, así que su movimiento no entra al cuadre.',
    resolve: [
      {
        heading: 'Cargarla o desactivarla',
        kind: 'fix',
        steps: [
          'Sube el estado de cuenta del periodo para esa cuenta.',
          'Si la cuenta ya no aplica, desactívala en Admin → Cuentas.',
          'CAJA GENERAL tiene un layout de columnas distinto — puede requerir su importador propio.',
        ],
      },
    ],
  },

  bancos_retiros_sin_casar: {
    title: 'Retiros del banco sin conciliar',
    intro: 'Retiros que salieron del banco y no encontraron su pago equivalente en el 102 de Kepler. NO todos son un error — mira la columna "Categoría": según qué sean, se resuelven distinto (o no requieren nada).',
    resolve: [
      {
        heading: '① Pago a factoraje / Compra con factoraje',
        kind: 'info',
        intro: 'Reducen el pasivo de factoraje en Kepler (cuenta 210); no son abono al 102, por eso nunca concilian.',
        steps: [
          'En Kepler confirma que el pago esté en 210 (acreedor factoraje).',
          'Si está en 210, es correcto — no se toca.',
        ],
      },
      {
        heading: '② Nómina, comisión bancaria, tarjeta/TPV',
        kind: 'info',
        intro: 'Kepler los agrupa en una póliza mensual (nómina 601, comisión 611-003), no transfer por transfer. El dinero YA está en el 102, solo agrupado.',
        steps: [
          'No se corrige: es diferencia de granularidad, no un gap.',
        ],
      },
      {
        heading: '③ Compra de mercancía / gasto directo',
        kind: 'fix',
        intro: 'Éstos SÍ se capturan en Kepler: pagos que salieron del banco sin egreso aplicado en el 102 (p. ej. REM BOLSAS, SWEETS DIMENSION, CANEL\'S).',
        steps: [
          'En Kepler abre el auxiliar del 102 (bancos) del periodo.',
          'Busca la póliza de egreso por beneficiario + monto + fecha.',
          'Si NO existe → captúrala: abono al 102 / cargo al proveedor (aplica el pago a su factura).',
          'Si existe pero en otra cuenta de banco → reclasifícala al 102 correcto.',
        ],
      },
    ],
  },

  bancos_kepler_sin_casar: {
    title: 'Pagos de Kepler (102) sin conciliar',
    intro: 'El lado inverso: pagos que Kepler registró en el 102 pero que no encontraron su retiro equivalente en el banco (por monto + fecha). Kepler dice que pagó; el banco no lo muestra o no casó.',
    resolve: [
      {
        heading: 'Qué hacer en Kepler',
        kind: 'fix',
        steps: [
          'Abre cada póliza por su folio (columna Doc) y mira contra qué banco y fecha se registró.',
          'Si salió de OTRA cuenta de banco (o de caja/factoraje) → es correcto, solo no casó contra este banco.',
          'Si tiene fecha/monto mal capturado o está duplicada en Kepler → corrígela ahí.',
          'Si de verdad no salió del banco → revisa si es una provisión / cuenta por pagar que todavía no se paga.',
        ],
      },
    ],
  },

  egresos: {
    title: 'Egresos contables — guía',
    intro: 'Todo lo que sale (pólizas de cargo del mayor de Kepler): compras a proveedor, gastos operativos, compra de activo fijo y gastos financieros e impuestos. Puedes ver el árbol por cuenta, la tendencia mensual, el ranking de proveedores y hacer drill hasta el documento y su cadena.',
    groups: [
      {
        heading: 'Familia del egreso',
        entries: [
          { term: 'Compra', def: 'Pago/registro de mercancía a proveedor (cuenta 511/510 y afines). Es el grueso del egreso.' },
          { term: 'Gasto', def: 'Egreso operativo que no es mercancía: nómina, servicios, comisiones, renta, viáticos (cuentas 6xx).' },
          { term: 'Activo no circulante', def: 'Compra que NO se gasta: se capitaliza como activo fijo (cuenta 150 — mobiliario, equipo de cómputo y reparto, edificio, terrenos, licencias). El dinero sale igual, por eso cuenta acá; en el P&L no es gasto sino depreciación posterior.' },
          { term: 'Financiero e impuesto', def: 'Intereses y comisiones bancarias (702) e impuestos propios: IMSS/SUA (762), ISR (761), estatales (760), cedular (763), PTU (764). NO incluye la 701 PRODUCTOS FINANCIEROS, que es ingreso.' },
        ],
      },
      {
        heading: 'Cómo leer',
        entries: [
          { term: 'Cuenta', def: 'Cuenta contable de Kepler (código + nombre). Agrupa el gasto por su naturaleza.' },
          { term: 'Beneficiario', def: 'A quién se le pagó (proveedor o tercero). El drill por beneficiario acumula el filtro de cuenta.' },
          { term: 'Póliza / documento', def: 'El asiento contable concreto. Su detalle abre la cadena pedido → factura → pago (materialidad de la operación).' },
          { term: 'Δ vs periodo previo', def: 'Variación del gasto contra el mes anterior. ▲ = subió, ▼ = bajó.' },
        ],
      },
    ],
  },
  hallazgos: {
    title: 'Hallazgos de Maat — guía',
    intro: 'Patrones que el motor detecta en los libros. Tú confirmas o descartas cada uno: ese veredicto ENTRENA la precisión de la regla (las reglas ruidosas se auto-suprimen). El motor decide, tú validas, el LLM queda fuera del número.',
    groups: [
      {
        heading: 'Clase de hallazgo',
        entries: [
          { term: 'Riesgo', def: 'Posible pérdida o exposición (pago sin soporte, duplicado, descuadre). Máxima prioridad.' },
          { term: 'Error de captura', def: 'Dato mal tecleado o inconsistente (saldo que no cierra, sin clasificar). Se corrige en la fuente.' },
          { term: 'Oportunidad', def: 'Ahorro o mejora detectable (descuento no aplicado, condición mejor).' },
        ],
      },
      {
        heading: 'Severidad',
        entries: [
          { term: 'Crítico', def: 'Impacto alto ($ grande o riesgo serio) — atender primero.' },
          { term: 'Alerta', def: 'Impacto medio — revisar.' },
          { term: 'Info', def: 'Bajo impacto / informativo.' },
        ],
      },
      {
        heading: 'Triage (tu veredicto entrena)',
        entries: [
          { term: 'Confirmar', def: 'Es real y útil → sube la precisión de esa regla y queda para seguimiento.' },
          { term: 'Descartar (falso positivo)', def: 'No aplica → baja la precisión; si una regla acumula falsos, se auto-suprime.' },
          { term: 'Precisión de regla', def: '% de aciertos según tu feedback. Reglas de baja precisión se silencian salvo que las fijes (pin).' },
        ],
      },
    ],
  },
  reembolsos: {
    title: 'Reembolsos / comprobaciones — guía',
    intro: 'Comprobación de gastos: ligas la evidencia (facturas, tickets, XMLs) a una solicitud de gasto de Kepler para que el egreso quede soportado.',
    groups: [
      {
        heading: 'Estado',
        entries: [
          { term: 'Recibida', def: 'Se subió la comprobación; falta validarla.' },
          { term: 'Validada', def: 'Revisada y aceptada como soporte del gasto.' },
          { term: 'Rechazada', def: 'No cumple; se indica el motivo para recapturar.' },
        ],
      },
      {
        heading: 'Archivos',
        entries: [
          { term: 'Comprobante por rol', def: 'Cada gasto puede pedir distintos documentos (factura, ticket, XML). Sube el archivo en su casilla.' },
          { term: 'Solicitud (Kepler)', def: 'El folio de gasto autorizado en Kepler al que se liga la comprobación.' },
        ],
      },
    ],
  },
  solicitudes: {
    title: 'Solicitudes de gasto — guía',
    intro: 'Solicitudes de gasto capturadas en Kepler. Desde aquí ves su estado y saltas a comprobarlas (subir soporte) o a ver el egreso ya contabilizado.',
    groups: [
      {
        heading: 'Estado de la solicitud',
        entries: [
          { term: 'Nueva', def: 'Capturada, pendiente de aprobación.' },
          { term: 'Aprobada', def: 'Autorizada; puede ejercerse el gasto.' },
          { term: 'Cerrada / ejercida', def: 'Gasto realizado y contabilizado.' },
          { term: 'Cancelada', def: 'Anulada; no procede.' },
        ],
      },
      {
        heading: 'Acciones',
        entries: [
          { term: 'Comprobar', def: 'Ir a Reembolsos con el folio y proveedor precargados para subir el soporte.' },
          { term: 'Ver gasto', def: 'Abrir el egreso contable ligado a esta solicitud (si ya se contabilizó).' },
          { term: 'Comprobante recibido/validado', def: 'Indicador de si la solicitud ya tiene soporte cargado y en qué estado está.' },
        ],
      },
    ],
  },

  // `[AU.14]` Las tres pantallas de la organización comparten un vocabulario que no
  // se explica en ningún otro lado, y del que depende entender por qué alguien ve
  // o no ve algo.
  'tareas-puesto': {
    title: 'Tareas del manual por puesto — guía',
    intro:
      'Cada puesto tiene un manual (los Manuales Corporativos de Operación 2026) que dice qué revisar cada día. Aquí se entrega lo que el manual pide, con su evidencia.',
    groups: [
      {
        heading: 'Cómo se cuenta',
        entries: [
          { term: 'Hecho', def: 'Un punto está hecho cuando tiene su evidencia: al menos una foto subida, o el texto o la lista si el punto se prueba por escrito. Marcarlo no basta.' },
          { term: 'Justificado', def: 'Al entregar con puntos sin evidencia hay que escribir por qué. Esos puntos quedan justificados, que NO es lo mismo que hechos: no suman al cumplimiento.' },
          { term: 'Vencida', def: 'La tarea pasó su hora límite sin entregarse. Se puede entregar hasta 7 días después; queda marcada como entrega tarde.' },
          { term: 'Sin empezar', def: 'La tarea que el manual te pide hoy y todavía no abres. Nadie la crea por ti: aparece porque tu puesto la tiene en su manual.' },
        ],
      },
      {
        heading: 'De dónde sale',
        entries: [
          { term: 'Tu puesto', def: 'Lo que te toca sale del puesto que tienes en el organigrama. Si no tienes puesto, no hay manual que aplicarte: pide que te lo asignen.' },
          { term: 'Versión', def: 'Cuando el manual cambia se agrega una versión nueva con fecha y motivo. Cada entrega guarda la versión con la que se revisó, así que un cambio no mueve lo ya entregado.' },
          { term: 'Tu equipo', def: 'Las personas cuyo puesto depende del tuyo en el organigrama, y de tu sucursal si tienes una. Ves su avance y sus entregas; no puedes entregar por ellas.' },
          { term: 'Lo que todavía no sabe', def: 'Los días de descanso de cada persona son de Recursos Humanos y aún no están aquí: un día de descanso muestra las tareas como pendientes.' },
        ],
      },
    ],
  },
  'vales-servicio': {
    title: 'Vales de servicio — guía',
    intro:
      'El vale es la constancia de un servicio: quién lo pidió, para qué área, quién lo atendió, qué se hizo y con qué. Es el mismo formato del talonario de papel y continúa su folio. No es la Mesa de Servicio.',
    groups: [
      {
        heading: 'Cómo avanza',
        entries: [
          { term: 'Abierto', def: 'Se levantó y nadie lo atiende todavía. Quien atiende lo puede tomar; quien coordina lo puede asignar.' },
          { term: 'En proceso', def: 'Ya tiene responsable. Sólo esa persona (o quien coordina) captura el trabajo y lo cierra.' },
          { term: 'Completado', def: 'Se cerró escribiendo el trabajo que se hizo. Las firmas no son obligatorias, pero una firma puesta ya no se quita.' },
          { term: 'Cancelado', def: 'No procedió. Siempre lleva su motivo, y quien coordina lo puede reabrir con otro motivo: nada se borra del historial.' },
        ],
      },
      {
        heading: 'Lo que ves',
        entries: [
          { term: 'Míos', def: 'Los vales que pediste o que tienes a tu cargo.' },
          { term: 'Cola', def: 'Los vales abiertos que nadie ha tomado. Sólo la ve quien atiende.' },
          { term: 'Folio', def: 'Seis dígitos, consecutivo, como el talonario. Se busca sin los ceros: «513» encuentra el 000513.' },
        ],
      },
    ],
  },
  'organizacion-personas': {
    title: 'Personas, puestos y responsabilidades — guía',
    intro:
      'Una persona ocupa un puesto, y del puesto salen su perfil de acceso, su jefe y de qué responde. Apartarse de lo que el puesto propone se puede, dejando escrito el motivo.',
    groups: [
      {
        heading: 'Los tres ejes que NO se mezclan',
        entries: [
          { term: 'Permiso', def: 'Decide si puedes ABRIR una pantalla. Sale del rol, y se edita en Roles y permisos.' },
          { term: 'Responsabilidad', def: 'Decide si un trabajo ES TUYO. No abre nada: si el puesto responde de una bandeja que su perfil no abre, lo que corresponde es arreglar el rol.' },
          { term: 'Tarea', def: 'Dice que alguien te asignó algo en concreto. Es lo que aparece en Mi trabajo.' },
          { term: 'Por qué separados', def: 'Juntarlos crearía un cuarto sistema de autorización. Ya pasó: se midieron cuatro compuertas muertas por tener la autorización en dos lugares.' },
        ],
      },
      {
        heading: 'El puesto',
        entries: [
          { term: 'Lo que propone', def: 'Perfil de acceso, complementos, jefe y responsabilidades. Propone: no otorga. Quien concede sigue siendo el rol de la persona.' },
          { term: 'Motivo de apartarse', def: 'Si se elige un perfil distinto del que propone el puesto, hay que escribir por qué. Queda en la bitácora de la persona.' },
          { term: 'Raíz', def: 'Un puesto que no cuelga de ningún otro. Algunos lo son a propósito (Dirección); otros quedaron sueltos y su escalamiento no llega a nadie.' },
          { term: 'Vacante', def: 'Un puesto sin nadie. Un jefe declarado sobre un puesto vacante es una cadena correcta que no despierta a ninguna persona.' },
        ],
      },
      {
        heading: 'Dónde opera, y por qué importa',
        entries: [
          { term: 'Eje de alcance', def: 'Qué se le pregunta para saber qué filas ve: su ruta, su tienda, su plaza, o nada si es de oficina (red). Sale del puesto, o del departamento si el puesto no lo declara.' },
          { term: 'Fail-closed', def: 'Sin regla de alcance, no ve NADA. Es a propósito: es preferible que alguien pida acceso a que vea de más sin que nadie se entere.' },
          { term: 'La cadena es por zona', def: 'El mismo puesto existe varias veces con jefes distintos. Por eso el jefe se declara entre PUESTOS y la zona desempata cuál de ellos corresponde.' },
        ],
      },
      {
        heading: 'El estado de una cuenta',
        entries: [
          { term: 'Invitada', def: 'Creada y todavía no entró.' },
          { term: 'Activa', def: 'En uso.' },
          { term: 'Suspendida', def: 'Baja temporal: vuelve.' },
          { term: 'Dada de baja', def: 'Ya no trabaja acá. Conserva su historial; no es lo mismo que suspendida.' },
          { term: 'Sesión larga', def: 'Una credencial que dura meses. Es para un kiosco o una tableta que nadie vuelve a desbloquear, no para una persona.' },
        ],
      },
    ],
  },

  // CE.9 — DESIGN §P + §Q.7. La pantalla tenía las definiciones sueltas en un Record del
  // template, que es justo lo que §P prohíbe: la fuente de la explicación es este diccionario.
  // Los siete veredictos son el vocabulario que decide a quién se persigue, y tres de ellos
  // son AUSENCIAS distintas entre sí — confundirlas es el error que la vista existe para evitar.
  'negociacion-costos': {
    title: 'Costo y negociación — guía',
    intro: 'Lo que necesitas para hablar con el proveedor antes de mandar el pedido. Todo sale de Kepler y de los pagos registrados: acá no se captura nada. «Historial y costos» y «Descuentos» se abren en un panel lateral, sin salir del pedido.',
    groups: [
      {
        heading: 'Los tres costos',
        entries: [
          { term: 'Costo estándar', def: 'El costo capturado en la ficha del producto en Kepler. No es un promedio ni cambia con cada compra: cambia de golpe cuando alguien edita la ficha. Es el que FIJA EL PRECIO: precio = estándar × (1 + margen de la ficha) × (1 + impuesto), y esa fórmula cuadra al centavo en el 97.75 % del catálogo. Si se queda por debajo de lo que pagas, la ficha anuncia un margen que no existe.' },
          { term: 'Costo de hoy', def: 'Lo que costó la última entrada en Kepler (costo de reposición). Con él se valúa el pedido y se calcula el margen real.' },
          { term: 'Lo pagado', def: 'El promedio de lo que le pagaste al proveedor en sus entradas de 12 meses, mes por mes y una por una en «Historial y costos». Las bonificaciones a centavo no entran.' },
        ],
      },
      {
        heading: 'Los dos márgenes',
        entries: [
          { term: 'Margen de la ficha', def: 'El que calcula Kepler con el costo estándar. Es el que ves en la ficha.' },
          { term: 'Margen real', def: 'Precio sin impuesto ÷ costo de hoy − 1. Si es menor que el de la ficha, el estándar quedó viejo: negocia el costo o sube el precio.' },
        ],
      },
      {
        heading: 'La calculadora y el proveedor',
        entries: [
          { term: 'Caja a $', def: 'Escribe el costo que te ofrece el proveedor (o usa «estándar» o «mín. del año») y ve el margen y cuánto ahorras en este pedido y en un año comprando lo mismo que en los últimos 12 meses.' },
          { term: 'Pronto pago no tomado', def: 'Pagos que salieron sin el descuento por pronto pago. La tasa casi siempre es OBSERVADA (sale de los pagos que sí lo llevaron): el monto es un estimado, no un contrato.' },
          { term: 'Pedido típico', def: 'Lo que llevas de este proveedor contra el tamaño de sus pedidos de siempre. No es un mínimo que el proveedor exija.' },
          { term: 'Reclamos «sin registro»', def: 'Nadie ha capturado reclamos de recepción todavía. Un cero ahí no quiere decir que no haya faltado nada.' },
        ],
      },
    ],
  },
  'costo-estandar': {
    title: 'Costo estándar — guía',
    intro: 'Con qué costo está poniendo precio Kepler, y si se parece a lo que cuesta reponer hoy. Todo sale del ERP: acá no se captura ni se corrige nada.',
    groups: [
      {
        heading: 'Los dos costos que se comparan',
        entries: [
          { term: 'Costo estándar', def: 'El que vive en la ficha del producto de Kepler. NO es un promedio: cambia de golpe cuando alguien edita la ficha. Es el que FIJA EL PRECIO — precio = costo x (1 + margen) x (1 + impuesto) cuadra en el 97.75% del catálogo.' },
          { term: 'Costo de reposición', def: 'Lo que el ERP dice que cuesta reponer esa pieza en ESA plaza hoy. Es el testigo contra el que se juzga la ficha.' },
          { term: 'Último costo', def: 'Lo último que se pagó, con su fecha. Contexto, no árbitro: una compra puntual no desmiente al costo de reposición.' },
          { term: 'Desviación', def: 'Cuánto se aleja la reposición de la ficha, en porcentaje SOBRE LA FICHA. Positiva = reponer cuesta más de lo que dice la ficha.' },
          { term: 'Impacto 30 d', def: 'La desviación por unidad multiplicada por lo que se vendió en la ventana. Es el dinero real en juego. Sale vacío cuando las dos magnitudes no están en la misma unidad.' },
        ],
      },
      {
        heading: 'El peldaño — por qué a veces no se puede restar',
        entries: [
          { term: 'Peldaño', def: 'Kepler guarda hasta tres unidades por producto (pieza, paquete, caja) con su factor. El testigo del ERP no siempre viene en la misma que el costo estándar.' },
          { term: 'base', def: 'El testigo vino en la unidad base, la misma del costo estándar. Se puede restar: la cifra es comparable.' },
          { term: 'no resuelve', def: 'El testigo no cae en ninguno de los tres peldaños. Restarlo inventaría una desviación de 10x o 20x, así que NO se resta: la fila sale sin cifra. Es el 4.17% de los pares.' },
          { term: 'Sin valorar', def: 'Cuántas filas quedaron FUERA de las sumas de dinero. Va siempre pegado al total: leer la suma sin este acompañante afirma más de lo que el dato sostiene.' },
        ],
      },
      {
        heading: 'Los siete veredictos — y las tres ausencias que NO son la misma',
        entries: [
          { term: 'Estándar por debajo', def: 'La ficha cuesta menos que reponer. Es el que cuesta dinero: subdeclara el costo de lo vendido e INFLA el margen publicado.' },
          { term: 'Estándar por encima', def: 'La ficha cuesta más que reponer. Sobredeclara el costo. Compensa parcialmente al anterior, por eso se publica el neto y no sólo una mitad.' },
          { term: 'Al día', def: 'Ficha y reposición coinciden dentro de un centavo.' },
          { term: 'No comparable', def: 'AUSENCIA 1 de 3. Hay testigo pero viene en otro peldaño. No es un hueco de datos: es una unidad que no empata, y se declara en vez de estimarse.' },
          { term: 'Sin costo en el ERP', def: 'AUSENCIA 2 de 3, y el HUECO REAL: el producto SÍ vendió y el ERP no le tiene costo en esa plaza. Son pocos y estaban enterrados bajo 125 veces su tamaño hasta que se separaron de la siguiente.' },
          { term: 'Sin operación en la plaza', def: 'AUSENCIA 3 de 3, y no es un hueco: la ficha existe en las 9 plazas aunque el producto no se maneje ahí. Es el maestro replicado, y son más de la mitad de las filas. Por eso están escondidas por default.' },
          { term: 'Sin costo estándar', def: 'La ficha no tiene costo capturado. Sin eso, el precio de ese producto no se puede explicar.' },
        ],
      },
      {
        heading: 'El cuadre del precio',
        entries: [
          { term: 'Precio que no cuadra', def: 'La fórmula de Kepler reconstruida no da el precio que tiene la ficha. Algo de los tres insumos (costo, margen, impuesto) no es el que se usó.' },
          { term: 'No medible', def: 'No alcanza para juzgar, y se dice el motivo. El caso típico: sin venta en la ventana no hay tasa de impuesto observada, y un producto sin venta NO es un producto exento — por eso va vacío y nunca en cero.' },
          { term: 'Tasas distintas', def: 'El mismo producto cobró más de una tasa en la ventana. El impuesto que se usa es la moda, y la pantalla lo avisa en el detalle.' },
        ],
      },
      {
        heading: 'Hasta dónde llega lo que ves',
        entries: [
          { term: 'Ventana de actividad', def: 'Los últimos 30 días, sostenidos por una vista materializada. Si no se refrescó, esa frase deja de ser cierta — por eso la fecha de corte se imprime en pantalla y no en un log.' },
          { term: 'Alcance del tablero', def: 'Los mosaicos y los chips miden la sucursal + el texto del buscador, igual que la tabla. El chip de veredicto NO se aplica a los conteos: los chips son el selector, y tienen que seguir mostrando el reparto completo.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Cómo se corrige un costo estándar',
        kind: 'fix',
        intro: 'Esta pantalla es de sólo lectura sobre el ERP. El costo estándar se edita en Kepler, que es el sistema de registro del catálogo.',
        steps: [
          'Ordena por Impacto 30 d: arriba está el dinero, no el porcentaje más feo. Una desviación del 300% sobre algo que no se vende no es el problema.',
          'Abre la fila y mira la escalera: si el testigo dice otro peldaño, lo que hay que arreglar es la UNIDAD de la ficha, no el número del costo.',
          'Mira el mismo producto en todas las plazas. La ficha se mantiene por sucursal: si sólo una divergió, se corrige esa; si divergieron todas, el criterio cambió.',
          'Corrige la ficha en Kepler. El cambio llega acá por el ODS, y la fila se recalcula sola en el siguiente refresco.',
        ],
      },
      {
        heading: 'Cuando la fila dice No comparable',
        kind: 'info',
        steps: [
          'No hay nada que corregir en el costo: los dos números son correctos y están en unidades distintas.',
          'Si te interesa la cifra, el arreglo de fondo es declarar bien el peldaño del producto en Kepler; mientras tanto la fila se queda sin desviación a propósito.',
        ],
      },
    ],
  },

  // `[RD.13]` La pantalla publica un CUADRE, no un dato suelto, y eso no es obvio: quien la abre
  // espera "cuanto trae el camion" y se encuentra con dos columnas y un saldo partido en dos.
  // Cada definicion esta anclada a lo MEDIDO contra prod (2026-10-02), no a lo que la etiqueta
  // sugiere. Registro llano: lo leen rutas, compras y direccion, y ninguno es tecnico.
  'inventario-de-ruta': {
    title: 'Inventario de ruta — que es este numero y que no es',
    intro: 'Kepler no guarda en ningun lado cuanto trae un camion: guarda los papeles. Asi que esta pantalla no consulta una existencia, la RECONSTRUYE — suma lo que la sucursal le cargo y le resta lo que vendio. Por eso se presenta como una cuenta que cierra, y no como una cifra suelta: si las dos columnas no cuadran, el numero no vale.',
    groups: [
      {
        heading: 'Lo primero que hay que entender',
        entries: [
          { term: 'Esto es una cuenta, no una existencia', def: 'Lo cargado menos lo vendido es igual al inventario. Esa resta cierra al centavo en las dos columnas, y el tablero lo dice en voz alta. Si algun dia dijera que NO cierra, el resto de la pantalla no se puede usar: significa que algo se valuo con dos varas distintas.' },
          { term: 'Los camiones no acumulan', def: 'Medido: el saldo que queda es apenas 1 a 4 por ciento de todo lo que se les cargo. Venden practicamente lo que se les sube. Eso es un hallazgo util: dice que no hay mercancia escondida en la flota.' },
          { term: 'No hay conteo inicial', def: 'A ningun camion se le hizo un inventario fisico de arranque. La cuenta empieza el dia de la primera carga que quedo documentada — 15 de julio en Padre Hidalgo, 14 de agosto en Canindo. Todo lo que el camion ya traia antes de esa fecha no esta contado.' },
        ],
      },
      {
        heading: 'Por que el inventario viene partido en dos',
        entries: [
          { term: 'A favor', def: 'Productos de los que se le cargo mas de lo que vendio. Es lo que, en principio, deberia seguir arriba del camion.' },
          { term: 'En contra', def: 'Productos de los que vendio mas de lo que se le cargo en la ventana. No es un error de la cuenta: es mercancia que el camion ya traia desde antes de que empezaramos a mirar. Se comprobo que no lo provoca la unidad de medida — de 229 productos en contra de una ruta, solo UNO tenia saldo a favor en otra presentacion.' },
          { term: 'Por que no se restan entre si', def: 'Porque restarlos da casi cero y tapa las dos cosas. Un camion puede tener mucho a favor y mucho en contra al mismo tiempo, y eso dice algo distinto que un camion con poco de ambos.' },
        ],
      },
      {
        heading: 'Las dos formas de ver el dinero',
        entries: [
          { term: 'A costo', def: 'Lo que la mercancia le costo a la empresa, tomado del propio documento de embarque: lo que la sucursal le cargo al camion. Es la cuenta del camion contra su sucursal.' },
          { term: 'A venta', def: 'A cuanto se vendio realmente ese mismo producto en esa misma ruta durante el periodo. No es un precio de lista: es el precio al que de verdad salio.' },
          { term: 'Hay dos costos y se eligio uno', def: 'El ERP guarda ADEMAS su propio costo en cada linea de venta, y no coincide con el del embarque: sobre lo mismo, uno da 17 por ciento mas alto que el otro. No es un impuesto — se comprobo. Se usa el del embarque porque es el unico con el que la cuenta cierra, y porque es lo que la sucursal efectivamente le cobro al camion. El otro se muestra aparte, rotulado, y nunca se suma con este.' },
        ],
      },
      {
        heading: 'Que NO esta aqui',
        entries: [
          { term: 'Morelia 321 y 322', def: 'No aparecen. En Kepler no existe un documento de embarque hacia esas rutas, asi que no hay con que empezar la cuenta. Preferimos que falten a inventarles una entrada.' },
          { term: 'Las rutas vecinales', def: 'Tampoco. Venden del almacen de su sucursal madre: no son un camion con mercancia propia arriba.' },
          { term: 'La devolucion del camion', def: 'No existe ningun papel con el que el camion regrese mercancia. Si algo baja sin documento, se queda sumando del lado de "a favor". Es una de las cosas que este numero deja ver.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Si queres que el numero sea una existencia de verdad',
        kind: 'fix',
        intro: 'Hoy es un movimiento desde la primera carga. Se vuelve existencia absoluta con un solo paso, una sola vez por camion:',
        steps: [
          'Contar fisicamente lo que trae cada camion, un dia, al cierre.',
          'Capturar ese conteo como inventario de arranque de esa ruta.',
          'De ahi en adelante la misma cuenta ya da el saldo real, sin volver a contar.',
        ],
      },
      {
        heading: 'Si una ruta muestra mucho "en contra"',
        kind: 'info',
        steps: [
          'Revisar desde cuando esta documentada su carga: mientras mas tarde empiece, mas mercancia previa queda sin contar.',
          'Abrir el detalle y mirar los productos uno por uno: si son pocos y grandes, es carga vieja; si son muchos y chicos, puede ser que se este bajando mercancia sin papel.',
        ],
      },
    ],
  },

  // `[CG.45]` Regla P. Caja General es la pantalla de finanzas con mas jerga: corte, arqueo,
  // fondo inicial, veredicto, contracuenta, ventana, rezago, CAOS. Todo lo de aca esta
  // VERIFICADO contra el codigo y contra prod en la auditoria por capas del 2026-10-06; no se
  // redacta de memoria. Las cifras que envejecen NO se escriben: lo que vale es el criterio.
  'caja-general': {
    title: 'Caja General — guia',
    intro: 'Dos trabajos distintos en una pantalla. Arriba: rendir cuentas de la jornada (cuanto entro, cuanto salio, cuanto hay). En medio: confirmar los movimientos que Kepler ya registro, para que nazcan en el libro con su cuenta contable. El libro es nuestro; los documentos son del ERP y no se escriben desde aca.',
    groups: [
      {
        heading: 'La bandeja: que significa "se confirma de un clic"',
        entries: [
          { term: 'Por confirmar', def: 'Movimientos de efectivo que Kepler ya registro y que todavia no existen en nuestro libro. No se capturan de cero: se confirman. Lo unico que a veces hay que escribir es lo CONTADO, si se conto distinto de lo que dice el documento.' },
          { term: 'Se confirma de un clic', def: 'La fila ya sabe a que cuenta contable va, asi que entra en lote sin elegir nada. Si no lo sabe, queda marcada con su motivo y hay que abrirla.' },
          { term: 'Como sabe la cuenta', def: 'Tres caminos, en orden. 1) RUTA: el cliente del cobro tiene su cuenta firmada. 2) REGLA: el beneficiario del gasto tiene una regla declarada. 3) CONTRACUENTA: la propia poliza del documento en Kepler dice contra que cuenta se movio el dinero. El tercero resuelve la mayoria, y su cuenta es AUTORITATIVA: por eso se muestra bloqueada.' },
          { term: 'Elegir concepto', def: 'No es "faltan datos". La cuenta ya vino del documento; falta cual de sus conceptos aplica. Es una eleccion acotada a esa cuenta, no un buscador en blanco.' },
          { term: 'Ventana', def: 'Cuantos dias hacia atras mira la bandeja. Existe porque sin ella la lista trae todo lo que el ERP registro desde que hay datos, y eso se lee como si alguien llevara veinte meses de atraso sobre un libro que no existia.' },
          { term: 'Rezago', def: 'Lo que queda ANTES de la ventana. No es trabajo del dia: es lo que el sistema anterior ya registro. Hasta donde se trae es una decision aparte, no una tarea de la caja.' },
          { term: 'Fecha posterior a hoy', def: 'Un documento fechado adelante casi siempre es un error de captura del ERP, no un hecho futuro. Queda fuera del lote y se corrige EN KEPLER; aca se actualiza solo.' },
        ],
      },
      {
        heading: 'El corte: rendir cuentas de la jornada',
        entries: [
          { term: 'Corte', def: 'El acto de cerrar la caja de un dia: se abre, se cuenta el efectivo, se sella el conteo, se cierra y alguien mas lo autoriza.' },
          { term: 'Fondo inicial', def: 'Con cuanto arranco la caja (el fondo de cambio). Puede quedar SIN MEDIR, y entonces se dice: afirmar que arranco en cero cuando nadie lo conto haria aparecer un sobrante del tamano exacto del fondo, todos los dias.' },
          { term: 'Conteo ciego', def: 'Quien cuenta NO ve lo esperado hasta sellar su conteo. Es a proposito: si se ve el numero antes, se cuenta hacia el numero.' },
          { term: 'Doble llave', def: 'Quien cierra el corte no puede autorizarlo. Son dos personas y dos permisos distintos; el candado real vive en la base, no en el boton.' },
          { term: 'Esperado', def: 'Fondo inicial + ingresos - gastos - depositos. Es contra lo que se compara lo contado, y solo se revela al sellar.' },
          { term: 'Cajero (CAOS)', def: 'La caja fuerte inteligente. Cuenta el efectivo por su cuenta, asi que sirve de segundo testigo del dia. De ella se cuadra el FLUJO (lo que entro y salio), no su contenido.' },
        ],
      },
      {
        heading: 'El veredicto del arqueo',
        entries: [
          { term: 'Cuadra', def: 'Lo contado coincide con lo esperado, al centavo.' },
          { term: 'Sobra / Falta', def: 'Hay mas o menos efectivo del esperado. Son los dos unicos resultados que responden a "cuadra".' },
          { term: 'Sin contar', def: 'Nadie conto. NO es "cuadra": un dia sin conteo que devolviera cero contra cero se veria igual que uno que cuadro perfecto.' },
          { term: 'Sin fondo medido', def: 'Se conto, pero nadie midio con cuanto arranco la caja. La pregunta no tiene respuesta, porque lo esperado parte de un supuesto. Tampoco es un faltante: mandar a alguien a buscar ese dinero es perder el dia.' },
        ],
      },
      {
        heading: 'De donde sale cada cosa',
        entries: [
          { term: 'Cuenta y concepto de Kepler', def: 'El par contable con el que nace el movimiento. Es POR SUCURSAL: el mismo par tiene nombre distinto en cada plaza.' },
          { term: 'Espejo del Access', def: 'El libro que hoy se captura en la aplicacion Control. Se lee, no se escribe: sirve para comparar lo que la plataforma registra contra lo que el metodo viejo registro.' },
          // `[CG.136]` Estas dos vivian en un `title=` fijo, o sea que solo existian para quien
          // tiene mouse. Regla P: una definicion va al diccionario, no a un tooltip.
          { term: 'Autorrellenado', def: 'La etiqueta de una fila del libro: parte de ese movimiento lo propuso el sistema, no se tecleo entero. No dice que este mal -- dice de donde salio, que es otra cosa. Lo que se propone es la cuenta y el concepto; el importe se escribe siempre a mano.' },
          { term: 'Viendo: los mios / Todo el libro', def: 'El mismo boton en sus dos estados: alterna entre todo lo que la caja registro en el periodo y solo lo que capturaste tú. Filtra por tu identidad, nunca por tu nombre -- en esta base hay dos personas que se llaman igual, y un apellido mal tecleado devolveria el libro de otra.' },
          { term: 'Frescura', def: 'De cuando son los datos de la bandeja. Sale del servidor, no del reloj del navegador. Si el carril que alimenta la lista se cae, la foto se congela SIN dar error y esta es la unica senal.' },
          // `[CG.180]` La jerga nueva entra al diccionario el mismo dia que entra a la pantalla:
          // "copia del historial" no significa nada para quien captura si no esta explicada.
          { term: 'Autollenado', def: 'Lo que propone la cuenta y el concepto antes de que los teclees. Mira tres cosas, en orden: lo que la empresa DECLARO a mano para ese beneficiario, lo que la contabilidad ya hizo con el (la copia del historial), y la propia poliza del documento. Nunca propone el importe.' },
          { term: 'Copia del historial', def: 'La tabla donde se resume que cuenta uso la contabilidad para cada beneficiario. Es una COPIA: se rehace sola cada tanto. Si esta vacia, el autollenado no tiene con que proponer y dice "sin propuesta" en cada captura -- eso NO significa que el beneficiario no tenga historia, significa que la copia no se armo. Lo resuelve Sistemas, no quien captura.' },
          { term: 'El carril nunca corrio', def: 'El proceso que rehace la copia del historial no se ejecuto ni una vez. Es distinto de "corrio y esta viejo" y de "corrio y fallo": en los tres casos no hay propuesta, pero solo uno se arregla esperando.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Si una fila no se puede confirmar',
        kind: 'fix',
        intro: 'El motivo dice cual de los tres caminos falto. Ninguno se arregla adivinando una cuenta.',
        steps: [
          'Dice "elegir concepto": abrirla con Capturar. La cuenta ya viene del documento y esta bloqueada; solo se elige el concepto entre los de esa cuenta.',
          'Dice que el beneficiario no tiene cuenta declarada: declararla ahi mismo, con la casilla de la captura. Queda como regla y los proximos pagos de ese beneficiario entran solos.',
          'Dice que la ruta no esta firmada: la cuenta de ese cliente se declara una vez; despues sus cobros se confirman en lote.',
          'Dice fecha posterior a hoy: no se toca aca. Se corrige el documento en Kepler y la fila sale sola de la lista.',
        ],
      },
      {
        heading: 'Si el cuadre del dia no cierra',
        kind: 'info',
        steps: [
          'Mirar primero QUE no se pudo medir: la pantalla lista aparte lo no medido y lo que este cuadre no cubre. Un hueco no es un descuadre.',
          'Comparar contra el cajero (CAOS): si el libro y la boveda se contradicen, el problema es de registro, no de efectivo.',
          'Si el veredicto dice "sin fondo medido", no hay nada que buscar: falta el dato de apertura, no el dinero.',
        ],
      },
    ],
  },

  // ⭐⭐ `[CGS.2]` La pestaña «Arqueos». Todo lo de acá está medido sobre los 7 cortes del 12 al
  // 19-oct-2026 contra prod, no redactado de memoria.
  //
  // ⛔ La primera versión de este tópico explicaba la comparación EQUIVOCADA: decía que el arqueo
  // es la Suite contra Control. Edgar lo corrigió el 2026-10-20 — *«el arqueo se compara contra lo
  // que dice el sistema, contra la fórmula»* — y el tópico se reescribió entero. Una ayuda que
  // explica otra comparación es peor que no tenerla: enseña a leer mal la pantalla.
  'caja-arqueos': {
    title: 'Arqueos — lo contado contra lo que el libro dice',
    intro: 'Arquear es contar el cajón y compararlo contra lo que el sistema dice que debería haber. Ese «debería haber» no se teclea: sale de una fórmula con seis términos, y la pantalla los muestra uno por uno para que una diferencia se pueda investigar en vez de sólo mirarse.',
    groups: [
      {
        heading: 'Las dos cifras que se comparan',
        entries: [
          { term: 'Se contó', def: 'El efectivo que alguien contó físicamente en el cajón al cerrar el día, pieza por pieza. Queda sellado: después de sellar ya no se puede cambiar, sólo recontar, y el reconteo pide motivo y deja rastro.' },
          { term: 'Debería haber', def: 'Lo que el libro calcula que tendría que estar en el cajón. Es un CÁLCULO, no un conteo: si alguien no capturó un movimiento, esta cifra está mal aunque el cajón esté bien.' },
          { term: 'Diferencia', def: 'Lo contado menos lo que debería haber. Positivo sobra, negativo falta. Sólo significa algo cuando el «debería haber» es un número posible.' },
          { term: 'Conteo ciego', def: 'Quien cuenta NO ve el «debería haber» hasta sellar su conteo. Es a propósito: si se ve el número antes, se cuenta hacia el número y el arqueo deja de medir nada.' },
        ],
      },
      {
        heading: 'Los seis términos de la fórmula',
        entries: [
          { term: 'Fondo inicial', def: 'Con cuánto arrancó la caja. Casi siempre es el conteo con el que cerró el día anterior. Puede quedar SIN MEDIR, y entonces se dice: afirmar que arrancó en cero cuando nadie lo contó haría aparecer un faltante del tamaño exacto del fondo, todos los días.' },
          { term: 'Ingresos capturados', def: 'Todo lo que entró y alguien registró en el libro ese día: cobros de ruta, préstamos, venta de piso. En bruto, sin descontar nada.' },
          { term: 'Gastos', def: 'Todo lo que salió y se registró: pagos, nómina, compras en efectivo.' },
          { term: 'Depósitos', def: 'El efectivo que salió del cajón hacia el banco. Hoy esta columna vale cero en todos los cortes porque la captura manual de depósitos está apagada — y eso es parte de por qué varios «debería haber» salen negativos.' },
          { term: 'La caja fuerte dispensó al cajón', def: 'Billetes que la máquina (CAOS) sacó de la bóveda y dejaron de estar ahí para quedar en el cajón. SUMA, porque ese dinero está donde se cuenta.' },
          { term: 'Se depositó en la caja fuerte', def: 'Efectivo que salió del cajón y se lo tragó la máquina. RESTA, porque ya no está donde se cuenta. Un cobro de ruta entra partido: los billetes se los queda la máquina y sólo la morralla llega al cajón, porque el aparato no acepta monedas.' },
        ],
      },
      {
        heading: 'Los veredictos',
        entries: [
          { term: 'Cuadra al centavo', def: 'Lo contado coincide con lo que debería haber, con tolerancia de un centavo.' },
          { term: 'Sobra / Falta efectivo', def: 'Hay más o menos de lo que debería. Son los dos únicos resultados que de verdad responden «¿cuadra?».' },
          { term: 'No se puede arquear', def: 'El «debería haber» salió NEGATIVO, y un cajón no debe dinero. Con esa cifra bajo cero, lo contado menos lo esperado sale positivo SIEMPRE, así que la pantalla diría «sobra» justo donde la cuenta está más rota. No es un sobrante: es una pierna mal cruzada. Medido el 20-oct-2026: pasa en 4 de los 7 cortes.' },
          { term: 'Sin fondo medido', def: 'Se contó, pero nadie midió con cuánto arrancó la caja. La pregunta no tiene respuesta porque el cálculo parte de un supuesto. Tampoco es un faltante: mandar a alguien a buscar ese dinero es perder el día.' },
          { term: 'Nadie contó', def: 'No hubo conteo. NO es «cuadra»: un día sin conteo que devolviera cero contra cero se vería igual que uno que cuadró perfecto.' },
        ],
      },
      {
        heading: 'Lo demás que trae cada día',
        entries: [
          { term: 'Segunda llave', def: 'Quien cierra el corte no puede autorizarlo: son dos personas y dos permisos distintos, y el candado vive en la base, no en el botón. Medido el 20-oct-2026: 7 cortes cerrados y cero autorizados.' },
          { term: 'Segundo testigo (Control)', def: 'La aplicación Control arquea el mismo cajón por su cuenta. Cuando discrepa del conteo de la Suite eso es una PISTA, no un veredicto: cuál de los dos manda no está decidido, así que la pantalla publica los dos. El 19-oct-2026 difirieron $500 y resultó ser un billete mal clasificado: la Suite anotó un $1,000 donde Control anotó un $500.' },
          { term: 'Los movimientos de ese día', def: 'Cada movimiento que Control registró, con su ticket por denominación. Antes vivía en una pantalla aparte; está aquí porque es lo que explica los términos de arriba.' },
          { term: 'Morralla', def: 'El suelto menor a 50¢. Se cuenta como un importe, no por pieza, así que no aparece en el desglose de denominaciones.' },
          { term: 'Dotar y vaciar', def: 'La caja fuerte también recibe efectivo de afuera (dotar) y se lo llevan (vaciar). Esas dos NO entran en la fórmula: entran y salen por fuera del cajón, y meterlas movería el arqueo por dinero que nunca pasó por aquí.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Si el día dice «No se puede arquear»',
        kind: 'fix',
        intro: 'No hay efectivo que buscar: hay una cuenta que arreglar. El orden importa.',
        steps: [
          'Abrir el día y mirar los seis términos: casi siempre hay uno desproporcionado contra los otros.',
          'Si los gastos son enormes contra los ingresos, revisar si una salida se registró sin su entrada.',
          'Si «se depositó en la caja fuerte» es enorme, puede que el mismo dinero esté contado dos veces: una como ingreso y otra como depósito a la bóveda.',
          'Los depósitos al banco en cero son sospechosos por sí solos: si el efectivo salió al banco y nadie lo registró, el cálculo lo sigue dando por dentro del cajón.',
        ],
      },
      {
        heading: 'Si sobra o falta de verdad',
        kind: 'fix',
        steps: [
          'Mirar el conteo pieza por pieza: una sola denominación que cargue toda la diferencia suele ser una pieza mal clasificada, no dinero que falte.',
          'Comparar con el segundo testigo: si Control contó lo mismo que la Suite, el problema está en la cuenta, no en el conteo.',
          'Revisar los movimientos del día: una diferencia redonda casi siempre tiene un movimiento del mismo monto.',
          'El conteo sellado no se edita. Si está mal, se recuenta en Captura y quedan los dos conteos registrados.',
        ],
      },
      {
        heading: 'Si nadie autorizó',
        kind: 'fix',
        steps: [
          'La autorización es la única revisión que tiene el efectivo, y la hace una persona distinta de la que cerró.',
          'Se autoriza desde Captura, sobre el corte de ese día.',
          'Quien revisa los arqueos se configura por rol en /admin/roles, con el permiso de autorizar caja.',
        ],
      },
    ],
  },

  // `[LE.2.13]` La Ventanilla: qué decide si un pago sale (D27, D29).
  'caja-ventanilla': {
    title: 'Ventanilla — qué decide si un pago sale',
    intro: 'Pagar es registrar: el pago queda en el libro en el mismo acto. Lo que lo respalda lo dice Kepler, y una sola autorización basta.',
    groups: [
      {
        heading: 'Lo que respalda un pago',
        entries: [
          { term: 'Compra', def: 'El X-D-26 paga órdenes de entrada de mercancía. La compra ya fue la autorización: sale sin otra firma, si ninguna entrada queda pagada de más.' },
          { term: 'Gasto aprobado', def: 'El X-D-26 paga gastos cuya solicitud aprobó una persona en Aprobación de gastos. «Validado» sólo por el cierre de Kepler no cuenta: ahí el dinero ya había salido.' },
          { term: 'Firma Tesorería', def: 'Kepler no dice qué gasto o compra paga. Sale, pero sólo con la firma de Tesorería desde su teléfono.' },
        ],
      },
      {
        heading: 'Lo detenido',
        entries: [
          { term: 'Gasto sin aprobar o sin expediente', def: 'Se arregla en Aprobación de gastos: se sube la solicitud y la aprueba una persona. Después sale solo.' },
          { term: 'Gasto rechazado', def: 'Lo rechazaron en Aprobación de gastos: no se paga, ni con firma.' },
          { term: 'Compra pagada de más', def: 'Una de sus entradas ya estaba pagada. Se aclara en Kepler.' },
        ],
      },
      {
        heading: 'Lo que se recibe',
        entries: [
          { term: 'Cobro de ruta', def: 'Lo que la ruta entrega en el cajón, contado por pieza. Baja lo que esa ruta debe rendir; si faltó, la ruta lo sigue debiendo.' },
          { term: 'Cobro de sucursal', def: 'Un cobro de una sucursal que no es ruta. Entra como otro ingreso, con su sucursal.' },
          { term: 'Ya se depositó en la máquina', def: 'No se cuenta aquí: lo registra la máquina. Contarlo también en el cajón lo contaría dos veces.' },
          { term: 'La diferencia', def: 'Lo contado contra lo que Kepler espera. Se declara, nunca se ajusta sola; menos de 50 centavos son los que no se cuentan en monedas.' },
        ],
      },
      {
        heading: 'El dinero',
        entries: [
          { term: 'Máquina', def: 'Los billetes los entrega la máquina con el código del pago; vale hasta el fin del día.' },
          { term: 'Cajón', def: 'Lo de menos de $20 sale del cajón en monedas, contadas por pieza. Se paga al medio peso y el redondeo queda declarado.' },
        ],
      },
    ],
  },
  // `[LE.6.38]` El estado de cuenta de Caja General. Las definiciones salen de
  // `estado-cuenta-caja.util.ts` y de la fórmula del corte (`cash-cut.engine.ts`).
  'caja-estado-cuenta': {
    title: 'Estado de cuenta de Caja General',
    intro: 'Lo que un banco entrega, para el efectivo de Caja General: con cuánto arrancó el periodo, cada entrada y salida con su saldo, y con cuánto terminó. Sale de la Captura y de los cortes ya sellados.',
    groups: [
      {
        heading: 'El resumen',
        entries: [
          { term: 'Saldo inicial', def: 'El fondo con que arrancó el primer corte del periodo: lo contado al cerrar el día anterior.' },
          { term: 'Saldo final', def: 'Lo que se contó, pieza por pieza, al cerrar el último corte del periodo. Es efectivo contado, no un cálculo.' },
          { term: 'Caja fuerte (neto)', def: 'Lo que la caja fuerte (CAOS) dejó en el cajón menos lo que se llevó. Entra a la cuenta del día aunque nadie lo haya capturado como movimiento.' },
          { term: 'Diferencias de arqueo', def: 'Lo contado menos lo que debía haber, sumado día por día. Negativo es faltante; positivo, sobrante.' },
          { term: 'Otros ajustes', def: 'Lo que el corte resta o suma fuera de la fórmula de seis términos: efectivo en custodia de alguien, cheques o documentos que no son billetes.' },
          { term: 'Fondo que no arranca del cierre anterior', def: 'Un día empezó con un fondo distinto a lo que se contó la noche anterior. Se publica porque es dinero que apareció o desapareció entre dos cortes.' },
        ],
      },
      {
        heading: 'El detalle',
        entries: [
          { term: 'Saldo por movimiento', def: 'El fondo del día más cada entrada y menos cada salida, en orden. Sólo se publica si los movimientos listados suman exactamente lo que selló el corte.' },
          { term: 'Fecha del movimiento', def: 'La de su documento. Puede ser anterior al corte en que entró (hasta 16 días, medido): por eso cada movimiento va con su corte y no con su fecha.' },
          { term: 'Sin corte', def: 'Movimientos capturados que todavía no entran a ningún corte. No están en estos saldos.' },
        ],
      },
    ],
  },
  // `[CGA-A.67]` El Cuadre de la caja. Las definiciones salen de `conciliacionWorkbook` (servidor) y
  // del contrato de la cola (`cajaColaDelLibroSql`), que es la misma de la bandeja de Captura.
  // `[LE.CU.4]` El Cuadre pasó del día al HUECO: cada peso sin explicación, con su dueño. Los
  // términos salen del motor (`caja-huecos.engine.ts`) y de `VERDAD_ABSOLUTA.md` §36.
  'caja-cuadre': {
    title: 'Cuadre — el efectivo sin explicación',
    intro: 'Cada peso que entra o sale de Caja General debería verlo más de un testigo: la venta, el corte, el cobro de Kepler, la bóveda, el libro y el Control. Esta pantalla junta lo que todavía no tiene explicación, de quién es y qué se hace. No es el arqueo: el arqueo cuenta el cajón; esto busca de dónde viene cada peso.',
    groups: [
      {
        heading: 'Lo de arriba',
        entries: [
          { term: 'Falta explicar', def: 'El dinero que ningún testigo explica todavía: un cobro de Kepler sin captura, una captura sin documento, una venta de ruta sin cobro, un corte que nadie cobró. Cada peso cuenta una sola vez, en el dueño que primero puede cerrarlo.' },
          { term: 'Por ligar', def: 'Ya está capturado en el libro, pero sin decir de qué documento es. Si se reconoció por la ruta y el día, ya está explicado y va aparte. Si sólo coincide el importe, sigue contando en lo que falta.' },
          { term: 'Sin contar', def: 'Lo que se tecleó como morralla sin desglose de piezas. Nadie lo contó, así que no se sabe si falta: se declara aparte, nunca se suma como efectivo.' },
          { term: 'Efectivo contado contra el libro', def: 'Lo que hay (cajón contado pieza por pieza más la bóveda) contra lo que debería haber según el libro. Es el único testigo que no depende de que alguien capture.' },
          { term: 'No medido todavía', def: 'Lo que esta versión aún no busca. No aparece en la cifra, pero eso no quiere decir que no exista.' },
        ],
      },
      {
        heading: 'Los testigos (la cadena)',
        entries: [
          { term: 'Venta', def: 'Lo que la camioneta vendió ese día, según su Kepler.' },
          { term: 'Corte', def: 'El corte de caja de la sucursal o la ruta (U-D-23).' },
          { term: 'Cobro', def: 'El documento con que Kepler recibe ese corte en una cuenta (U-A-5). «Lo tiene distinto» = lo cobró a otra cuenta o por otro importe.' },
          { term: 'Bóveda', def: 'El depósito o el retiro de la caja fuerte, con su hora.' },
          { term: 'Libro', def: 'La captura en el libro de efectivo (folios CI- y CG-).' },
          { term: 'Control', def: 'El renglón del Access de la cajera, que se sigue capturando.' },
        ],
      },
      {
        heading: 'La certeza',
        entries: [
          { term: 'Alta', def: 'Casó por el documento (el mismo folio de los dos lados) o por identidad (la misma ruta y el mismo día), o dos testigos dicen lo mismo.' },
          { term: 'Media', def: 'Un solo testigo lo sostiene.' },
          { term: 'Por confirmar', def: 'Casó sólo por importe. Un importe igual no se distingue de una coincidencia, así que no se da por explicado.' },
        ],
      },
      {
        heading: 'Los días: la caja contra Kepler',
        entries: [
          { term: 'Caja', def: 'Hasta el día anterior al primer corte del libro, lo que registró el Control (el Access). Desde ese día, el libro nuevo, por la fecha del documento.' },
          { term: 'Kepler', def: 'La Caja General del ERP (cuenta 0011) más los cobros de camioneta que van a esa cuenta.' },
          { term: 'Tolerancia', def: 'Diez centavos por movimiento del día, nunca menos de cinco pesos. Cubre el redondeo, no diferencias reales.' },
        ],
      },
      {
        heading: 'Los estados de un día',
        entries: [
          { term: 'Cuadra', def: 'Ingresos y gastos coinciden con Kepler dentro de la tolerancia.' },
          { term: 'Falta capturar', def: 'La diferencia es exactamente lo que la cola de Captura tiene de ese día: al capturarlo, el día cuadra. Es trabajo pendiente, no dinero perdido. El enlace lleva a la cola.' },
          { term: 'No cuadra', def: 'Aun capturando todo lo que la cola tiene, queda una diferencia. Ésa es la que hay que investigar: se abre el día y se ve, movimiento por movimiento, qué tiene un lado y no el otro.' },
          { term: 'Sin Kepler', def: 'Kepler no tiene nada ese día. No se compara: un día sin contra qué medir no cuadra ni descuadra.' },
        ],
      },
      {
        heading: 'Dentro de un día',
        entries: [
          { term: 'Casado por documento', def: 'El movimiento del libro trae el folio de Kepler, así que se liga con certeza.' },
          { term: 'Casado por importe', def: 'El Control no guarda el folio de Kepler: se liga por importe dentro de la tolerancia, y por eso dice «por confirmar». La virgulilla (~) marca que había más de un candidato con el mismo importe.' },
          { term: 'Por identidad', def: 'La venta de ruta declara la ruta y el día de los dos lados, así que se liga sin tolerancia.' },
          { term: 'En Kepler, sin caja', def: 'Lo que el ERP registró y la caja no. Si dice «por capturar», está en la cola; si dice «en libro», ya se capturó en otra fecha.' },
        ],
      },
    ],
  },

  // `[AUD.1]` Las comisiones de Ruta Directa. Este topico nace de una auditoria que midio que
  // la pantalla publicaba SIETE explicaciones dentro de atributos `title` -- o sea, sólo
  // alcanzables con el mouse encima. En tactil no hay hover: para quien abre esto en una
  // tablet, esas siete explicaciones no existian. Las definiciones NO se inventaron aca: se
  // subieron tal cual de `etiquetaVeredicto`, `etiquetaCosto`, `tipCosto`, `tipDias` y
  // `tipMarkup` del propio componente, que es donde ya vivian.
  // `[CAT-COSTO.7]` Los tres costos de Kepler. Definiciones de Compras (2026-10-14/15), verificadas
  // contra el ERP en `analytics.mv_kepler_costos` (mig 20261015115146). Lo de «última entrada» se
  // escribe porque la documentación anterior la llamaba promedio, y no lo es.
  // `[CAT-PRECIO.2]`–`[CAT-PRECIO.4]` El catálogo de precios de una sucursal. Margen verificado contra el
  // «%Margen» de la ficha de Kepler el 2026-10-16 (85 % unidad base y 2, 97.6 % unidad 3).
  'precios-catalogo': {
    title: 'Precios — el catálogo de precios',
    intro: 'Los precios de venta de la ficha de Kepler de UNA sucursal: el de cada unidad y su cambio automático. Da clic en un precio para ver cómo ha cambiado. No corrige nada: los precios se capturan en Kepler.',
    groups: [
      {
        heading: 'Qué ves',
        entries: [
          { term: 'Unidad base, 2 y 3', def: 'Las unidades de la ficha (pieza, paquete, caja…) con su precio de venta, impuestos incluidos.' },
          { term: 'Cambio automático', def: 'El precio estándar por volumen (nivel 0) de cada unidad: desde cuántas unidades aplica y a cuánto. Los niveles 1 a 3 no se muestran porque Kepler no dice cuándo se aplican.' },
          { term: 'Margen', def: 'El de Kepler: cuánto se gana sobre el costo estándar de esa unidad, con el precio sin impuestos. Se ve en pantalla para que el vendedor lo entienda; el PDF para el cliente sale sin margen ni costo. Puede no coincidir con el «%Margen» guardado en la ficha cuando ese campo quedó viejo.' },
          { term: 'IVA e IEPS', def: '«incl.» quiere decir que el precio ya lo incluye (en Kepler, la tasa es negativa).' },
        ],
      },
      {
        heading: 'Cambios e historia',
        entries: [
          { term: 'Sólo los que cambiaron', def: 'Deja los productos que movieron precio ese día en esa sucursal, con el precio anterior y el % de ajuste. Se ocultan los cambios de un centavo: Kepler recalcula y no mueven la etiqueta.' },
          { term: 'Historia de un precio', def: 'Cada cambio de ese precio en la bitácora de Kepler, del más nuevo al más viejo, con su gráfica. La bitácora empieza en octubre de 2024 y tiene meses sin registro; la historia los dice en vez de suponer que el precio no cambió.' },
        ],
      },
    ],
  },
  // `[NP.20]` Productos nuevos (Compras › Catálogo › Productos nuevos). Desde 2026-11-03 contesta «¿el lanzamiento
  // funcionó?» y ya no si hay que comprar (eso es de Productos: un solo motor de compra, decisión de David).
  'productos-nuevos': {
    title: 'Productos nuevos — ¿el lanzamiento funcionó?',
    intro: 'Cada código nuevo se sigue desde su primera entrada o venta en Kepler (hasta el día 180). En Productos › Mostrar › Productos nuevos la lista dice si el lanzamiento funcionó, y al abrir un producto su sección «Lanzamiento» trae los cortes de 30, 60 y 90 días y cada sucursal. Si hay que comprarlo, y cuánto, lo dice «Qué hacer» en la vista Detallado. Es preliminar: la fecha de alta de Kepler no está decodificada, así que lo nuevo se reconoce por su primera entrada o venta y pueden entrar códigos que no son productos nuevos.',
    groups: [
      {
        heading: 'El resultado de cada producto',
        entries: [
          { term: 'Se queda', def: 'Se vende de forma sostenida y la venta no cayó. El lanzamiento funcionó. Hay que venderse 8 o más de los últimos 28 días (el criterio vigente lo calcula el servidor).' },
          { term: 'Revisar', def: 'Se vende pocos días, la venta de las últimas 4 semanas cayó fuerte contra las 4 anteriores, o en el último corte la venta contra lo invertido quedó fuera de la tolerancia que fijó Compras.' },
          { term: 'Sacar', def: 'Nunca se vendió, o dejó de venderse hace semanas, y sí hay mercancía donde se vendía. Es la señal para pensar en quitarlo del catálogo.' },
          { term: 'Agotado: no se juzga', def: 'No hay existencia donde se vendía. Que no se venda no dice nada del producto: no se puede vender lo que no hay. Para saber si hay que comprarlo, ve Productos.' },
          { term: 'Aún es pronto', def: 'Lleva muy pocos días en el catálogo: hay muy poca venta para juzgar.' },
        ],
      },
      {
        heading: 'Cómo se mide',
        entries: [
          { term: 'Venta por cada $1 invertido', def: 'La venta sin IVA ni IEPS contra lo comprado sin impuestos (si Kepler trae el impuesto dentro de la compra, se le quita). Lo mismo con lo mismo.' },
          { term: 'Cortes de 30, 60 y 90 días', def: 'Definitivo: el corte ya se cumplió y su cifra sale de la historia de Kepler de esos días (si Kepler corrige después un documento, se recalcula). En curso: el tramo de hoy. Todavía no llega: aún no se cumple, va con guion. Lo que no se guarda es qué recomendaba la pantalla aquel día: no se puede reconstruir.' },
          { term: 'Meta de Compras', def: 'La recuperación de lo invertido sólo entra al resultado contra la meta que Compras registre para cada corte. Mientras no la registre, el corte dice «Sin meta» y no cambia el resultado.' },
          { term: 'Lo que no se ve', def: 'Sólo cuenta lo que registra Kepler: la venta de las tiendas y las entradas de mercancía. No incluye Wincaja ni la venta de camionetas que no se registra en Kepler.' },
        ],
      },
      {
        heading: 'Lo que cambió el 3 de noviembre de 2026',
        entries: [
          { term: 'Antes decía Recomprar', def: 'Recomprar y Esperar ahora son «Se queda»; No recomprar es «Sacar», o «Agotado» si lo que faltaba era mercancía. La compra la contesta Productos, para que dos pantallas no digan cosas distintas del mismo producto.' },
        ],
      },
    ],
  },
  // `[CAT-PRECIO.1]` Diferencias de la ficha de venta entre sucursales. Columnas de `kdii` verificadas
  // el 2026-10-16 contra la ficha 02073 en pantalla de Kepler («Productos POS»).
  'precios-sucursales': {
    title: 'Precios — diferencias entre sucursales',
    intro: 'La ficha de venta de un producto («Productos POS» en Kepler) tiene que ser la misma en todas las sucursales. Esta pantalla la compara campo por campo y dice qué sucursal se sale. No corrige nada: la corrección se captura en Kepler.',
    groups: [
      {
        heading: 'Contra qué se compara',
        entries: [
          { term: 'La mayoría (provisional)', def: 'Lo que manda es el Sistema Concentrador de Kepler, pero su base todavía no llega a la Suite: sólo llegan las sucursales. Mientras tanto, la referencia es el valor que comparten la mayoría de las sucursales que venden al público. La mayoría puede estar equivocada: si una sola sucursal ya tiene el precio nuevo, las demás son la mayoría con el precio viejo.' },
          { term: 'Cambió al último', def: 'La última vez que esa sucursal cambió un precio de ese producto, según la bitácora de precios de Kepler. Sirve para no mandar a corregir el precio bueno: la sucursal que cambió al último suele ser la que trae el precio nuevo.' },
          { term: 'Sin mayoría', def: 'Dos o más valores empatan (por ejemplo, cuatro sucursales con uno y cuatro con otro). La pantalla no elige: hay que ver en el Concentrador cuál es el bueno.' },
          { term: 'Igualdad exacta', def: 'Los precios se comparan al centavo. A diferencia de los costos, un precio no tiene tolerancia: el cliente paga el número impreso.' },
        ],
      },
      {
        heading: 'Los campos',
        entries: [
          { term: 'Precio por unidad', def: 'El precio de venta de cada unidad de la ficha (base, unidad 2 y unidad 3), con impuestos incluidos.' },
          { term: 'Precio por volumen', def: 'El precio estándar por volumen (nivel 0): desde cuántas unidades y a cuánto. Los niveles 1 a 3 no se comparan porque Kepler no dice cuándo se aplican.' },
          { term: 'Unidades y factores', def: 'Qué unidades tiene la ficha y cuántas unidades base trae cada una. Si una sucursal tiene otra unidad, sus precios tampoco son comparables.' },
          { term: 'IVA e IEPS', def: 'Las tasas de la ficha. En Kepler, una tasa negativa quiere decir que el precio de venta ya la incluye.' },
          { term: 'Línea, tipo y grupo', def: 'La clasificación del producto en Kepler. «NO APLICA» es el valor que trae la ficha cuando no se clasificó en esa sucursal.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Qué hacer con una diferencia',
        kind: 'fix',
        steps: [
          'Abrí el producto: ves qué tiene cada sucursal en cada campo y cuál cambió al último.',
          'Confirmá en el Concentrador cuál es el valor bueno: la mayoría no siempre lo es.',
          'Corregí la ficha en Kepler. La pantalla avisa cuando entra el cambio; recargá para verlo.',
        ],
      },
    ],
  },
  'costos-kepler': {
    title: 'Costos — los tres costos de Kepler',
    intro: 'Kepler maneja tres costos distintos para el mismo producto, y cada uno contesta una pregunta distinta. Esta pantalla los pone lado a lado, en la unidad base del catálogo y sin impuesto. No corrige nada: los costos se corrigen en Kepler.',
    groups: [
      {
        heading: 'Los tres costos',
        entries: [
          { term: 'Costo estándar', def: 'El del catálogo de productos de Kepler. Sobre él se aplica el margen para sacar el precio, así que si queda viejo, el precio queda armado sobre un costo que ya no existe. Sólo cambia cuando alguien edita la ficha.' },
          { term: 'Último costo', def: 'Lo que costó la última compra, tomado de la XA2001 «Aplica Orden Entrada». Los traspasos entre sucursales y los ajustes de inventario NO lo mueven: no son compras. Si la sucursal nunca compró ese producto, se muestra la última compra de otra sucursal y se dice de cuál.' },
          { term: 'Costo promedio', def: 'El que Kepler recalcula con cada entrada de mercancía y le pone a cada venta. Es contra el que Kepler mide la utilidad.' },
          { term: 'Costo de la última entrada', def: 'Lo que costó la última mercancía que entró, sea compra, traspaso o ajuste. Es el que muestra Kepler en la valuación y el que la Suite usaba como «promedio»; no lo es. Aquí sólo es referencia.' },
        ],
      },
      {
        heading: 'Cómo leer «Contra último costo»',
        entries: [
          { term: 'Estándar abajo del último', def: 'La última compra costó más que el estándar (más de 1 %). El precio se armó con un costo menor al que hoy se paga: el margen planeado sale más alto que el real. Es lo primero que hay que revisar, sobre todo si la compra es reciente.' },
          { term: 'Estándar arriba del último', def: 'La última compra costó menos que el estándar. Puede ser una compra con descuento o un estándar que no se bajó.' },
          { term: 'Unidad no clara', def: 'La compra está registrada en una unidad que la ficha del catálogo no declara (por ejemplo, la ficha dice pieza y la compra dice paquete, sin decir cuántas piezas trae). No se puede comparar sin adivinar: va a la lista a depurar del catálogo.' },
          { term: 'Sin compra', def: 'No hay ninguna XA2001 de ese producto en toda la red: no hay con qué comparar el estándar.' },
          { term: 'Antigüedad', def: 'Qué tan vieja es la última compra. Una diferencia con compra de los últimos 90 días es una señal fresca; con una compra de hace más de 180 días, el último costo puede ya no ser lo que se paga hoy.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Qué hacer con «Estándar abajo del último»',
        kind: 'fix',
        steps: [
          'Abrí el producto: el historial muestra cuándo cambió el estándar y cuándo cada compra.',
          'Si la compra reciente es el precio nuevo del proveedor, actualizá el costo estándar en la ficha de Kepler.',
          'Ojo: en Kepler, cambiar el costo estándar casi siempre cambia el precio de venta (pasó en 3 de cada 4 cambios). Es una decisión de precio, no un ajuste de datos.',
        ],
      },
    ],
  },
  'comisiones-rd': {
    title: 'Comisiones de Ruta Directa — guía',
    intro: 'La quincena de 14 días, ruta por ruta. La comisión se calcula sobre el SUBTOTAL (sin IVA, que es la base del costo) y la compuerta que decide si paga se abre con la VENTA TOTAL. Son dos cifras distintas a propósito: usar la venta como base inflaría el porcentaje ~16 puntos sin que nada se vea raro.',
    groups: [
      {
        heading: 'Las dos cifras de la venta',
        entries: [
          { term: 'Subtotal', def: 'La venta sin IVA. Es la BASE sobre la que se calcula la comisión, porque es la única conmensurable con el costo.' },
          { term: 'Venta', def: 'La venta con IVA. Es la COMPUERTA: decide si la ruta alcanza el escalón, pero no se usa para multiplicar.' },
          { term: 'Markup sobre costo', def: '(subtotal / costo − 1) × 100. NO es margen sobre venta: el margen divide entre la venta y éste entre el costo, así que el mismo renglón da dos números distintos.' },
        ],
      },
      {
        heading: 'Días con venta',
        entries: [
          { term: 'N / M', def: 'Días en que esa ruta vendió, contra los que trabajaron sus hermanas de la misma plaza.' },
          { term: 'Días cortos', def: 'Vendió menos días que sus hermanas. Puede ser que el camión no salió, o que la fuente perdió el día: el motor NO los distingue, porque la fuente es el único testigo de las dos cosas.' },
          { term: 'Sin fuente', def: 'Esa ruta no tuvo fuente en el periodo. No es que vendiera cero: es que no hay con qué medirla.' },
        ],
      },
      {
        heading: 'Por qué una ruta no paga',
        entries: [
          { term: 'Bajo umbral', def: 'Vendió, pero no alcanzó el escalón mínimo de la escala.' },
          { term: 'Sin dato en la fuente', def: 'No hay venta registrada para esa ruta en el periodo.' },
          { term: 'No es ruta de camión', def: 'El tipo de ruta la deja fuera del esquema de Ruta Directa.' },
          { term: 'Camión sin configurar', def: 'Es un camión, pero nadie lo dio de alta en la configuración de comisiones.' },
          { term: 'Sin embarque documentado', def: 'No hay identidad de embarque que respalde lo que cargó.' },
          { term: 'Configuración inactiva', def: 'Su configuración existe pero está apagada.' },
          { term: 'Tipo de ruta sin declarar', def: 'Falta decir qué clase de ruta es; mientras tanto no entra.' },
        ],
      },
      {
        // `[AUD]` La pestaña «Cobro vs venta» publica cuatro veredictos derivados y el estado de
        // la fuente. Entró sin About, que es la misma falla que `check:pantalla` ya marca en la
        // pantalla hermana (regla P): jerga derivada sin dónde consultarla.
        heading: 'Cobro vs venta — cuando el padrón y la venta no coinciden',
        entries: [
          { term: 'De dónde sale', def: 'Del padrón derivado: TODAS las rutas que existen, comisionen o no, con su venta de los últimos 30 días. NO sale de la quincena, así que no cambia al elegir otro periodo ni necesita que haya corrida. Es otra pregunta que la pestaña «No comisionan», que sí habla sólo del periodo elegido.' },
          { term: 'Comisiona', def: 'Si la ruta está dada de alta y encendida en la configuración de nómina de Ruta Directa. Es una decisión escrita, no algo que se deduzca de si vendió.' },
          { term: 'Fuente viva / rezagada / muerta', def: 'Qué tan nuevo es el último día de venta que llegó de esa ruta: viva hasta 3 días, rezagada hasta 30, muerta más allá. «Sin fuente» es distinto: nunca llegó nada, y por eso no publica número de días en vez de publicar un cero.' },
          { term: 'Cobra y su fuente no da señal', def: 'La ruta está encendida para cobrar y hace semanas que no llega su venta. El tabulador es escalonado, así que sin días no se paga «un poco menos»: se paga CERO. Es lo único de esta lista que mueve un depósito.' },
          { term: 'Le faltan días', def: 'Cobra y su fuente llegó, pero rezagada. Puede ser que el camión no salió o que la fuente perdió el día: desde acá no se distinguen.' },
          { term: 'Vende y no comisiona', def: 'Vendió en los últimos 30 días y no está en el esquema de Ruta Directa ni es vecinal. El monto va al lado para que la exclusión se pueda revisar en vez de ser una lista de códigos raros.' },
          { term: 'Comisiona, pero el cálculo no tiene su tabulador', def: 'Una ruta vecinal que vende. Las vecinales sí comisionan, pero esta pantalla todavía no tiene su tabulador ni sabe quién cobra: su comisión se paga fuera de la suite y aquí no aparece. Las dos reglas están en Definiciones de negocio.' },
          { term: 'Trae venta con fecha futura', def: 'Llegó una venta fechada después de hoy, que es un dato imposible. Se denuncia aparte de la frescura: si se mezclaran, esa ruta se vería como la MÁS fresca de todas en vez de como la que tiene el dato roto.' },
          { term: 'Subtotal (30 d)', def: 'La venta SIN IVA de los últimos 30 días — la misma base con la que se calcula la comisión. No es la venta con IVA: las dos difieren alrededor de 6%.' },
        ],
      },
      {
        heading: 'La calidad del costo',
        entries: [
          { term: 'Sin costo', def: 'No hay costo en la fuente para esos días: el markup no se puede medir y el bono del supervisor no paga.' },
          { term: 'Costo inestable', def: 'El único costo disponible es el que Wincaja re-expresa cada noche, así que el markup de un mes YA CERRADO puede cambiar solo.' },
          { term: 'Costo de una fuente', def: 'El markup descansa en una sola fuente de costo, sin un segundo testigo que lo arbitre.' },
          { term: 'Corte', def: 'La quincena cruza un cambio de sistema: la venta de esos días viene de dos capturas distintas. Medido: no comparten folio, así que no se están contando dos veces.' },
        ],
      },
    ],
  },

  // `[CG.58.7]` El panel enlaza la ruta con SU dinero, y la cadena no es obvia: el repartidor
  // deposita en una caja fuerte que no es Caja General, y la entrada en Caja General la captura
  // otra persona más tarde. Cifras medidas contra prod el 2026-10-14 (749 depósitos, $18,360,140).
  'deposito-ruta-caos': {
    title: 'El depósito de la ruta — de la caja fuerte a Caja General',
    intro: 'Las rutas directas no depositan en un banco: dejan el efectivo en una caja fuerte que cuenta los billetes sola, llamada CAOS. Esa caja registra cada depósito con el texto que la persona teclea al hacerlo. Después, alguien captura ese depósito como una entrada en Caja General. Este panel muestra las dos mitades y quién es el dueño de cada peso.',
    groups: [
      {
        heading: 'Lo primero que hay que entender',
        entries: [
          { term: 'De quién es el depósito lo dice el texto', def: 'La caja fuerte no sabe de rutas: guarda lo que se teclea. Si dice "rd 28 13 10 26" sabemos ruta y día; si dice "rd can" sabemos la plaza pero no cuál de sus cinco rutas; si no dice nada, no hay dueño. Se atribuye al nivel que el texto aguanta y ni uno más fino: elegir una ruta concreta donde el texto sólo nombra la plaza le cobraría el depósito a un camión que no fue.' },
          { term: 'La liga con Caja General es exacta', def: 'Cuando la entrada se captura desde el depósito, Caja General guarda de qué depósito salió. Por eso el folio es un enlace y no una coincidencia: no se está adivinando por monto ni por fecha.' },
          { term: 'Δ (la diferencia de monto)', def: 'La entrada en Caja General casi nunca vale lo mismo que el depósito, y está bien: el depósito es efectivo contado en billetes, que salen en múltiplos de diez, mientras que la entrada es el cobro completo con sus centavos y su morralla. La columna la publica para que nadie la descubra después y la confunda con un faltante.' },
          { term: 'Sin capturar', def: 'El dinero ya está en la caja fuerte y todavía nadie hizo su entrada en Caja General. No es un faltante ni un descuadre: es captura pendiente. Medido el 14 de octubre de 2026: 18 depósitos de 749 están capturados, porque Caja General arrancó hace días.' },
        ],
      },
      {
        heading: 'Lo que se declara aparte y por qué',
        entries: [
          { term: 'Sin ruta (sólo la plaza)', def: 'El texto nombra Canindo o Morelia pero no la ruta. A nivel plaza el número cierra bien, y a nivel ruta sería inventado. Medido: 76 depósitos, $5,173,790.' },
          { term: 'Sin declarar', def: 'El texto no nombra ruta ni plaza, así que ese dinero no tiene dueño en este reporte. Se muestra en vez de repartirlo entre las rutas. Medido: 69 depósitos, $2,030,000.' },
          { term: 'Ruta vecinal', def: 'La vecinal es otro circuito: cobra en una caja registradora de la sucursal y su dinero se cuenta en el arqueo de esa caja. Tiene su propio panel más arriba en esta misma pantalla. Medido: 21 depósitos, $640,410.' },
          { term: 'Sucursal sin resolver', def: 'El número de ruta se busca contra las rutas que de verdad venden en el reporte. Si ese número no existe en ninguna, o si vende en dos almacenes a la vez, la columna lo dice en vez de elegir uno. Medido: hay un depósito a una "ruta 226" que no existe.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Si un depósito aparece sin capturar',
        kind: 'fix',
        intro: 'El dinero ya entró a la caja fuerte; falta registrarlo en Caja General. El camino es:',
        steps: [
          'Abrir Finanzas › Caja General y usar el buscador de depósitos de la caja fuerte, que los lista pendientes con su texto y su monto.',
          'Capturar la entrada eligiendo ese depósito, para que quede ligado y aparezca aquí con su folio.',
          'Si el texto del depósito no dice de quién es, preguntar en la sucursal antes de capturarlo: una entrada sin dueño no se puede atribuir después.',
        ],
      },
      {
        heading: 'Si el texto del depósito no declara la ruta',
        kind: 'info',
        intro: 'No hay forma de deducirlo desde aquí: se intentó cazarlo por monto y fecha y no funciona.',
        steps: [
          'Medido sobre 551 depósitos que sí declaran su fecha, escondiéndosela al buscador: con una tolerancia de doscientos pesos acierta 195, se equivoca 28 y no encuentra candidato en 297.',
          'El camino que sí sirve es de ida: pedir en la sucursal que al depositar se teclee siempre la ruta y el día.',
        ],
      },
    ],
  },

  // `[VEC.10]` El panel publica un CUADRE entre dos cosas que la empresa no tenía conectadas, y
  // eso no es obvio: quien lo abre espera "la venta de la vecinal" y se encuentra con una tabla
  // por CAJA. Cada definición está anclada a lo medido contra prod (2026-10-13). Registro llano:
  // lo leen sucursales, finanzas y dirección.
  'conciliacion-vecinal': {
    title: 'La vecinal contra el dinero — qué cuadra con qué',
    intro: 'La ruta vecinal no cobra con una libreta aparte: cada venta suya se timbra en una caja registradora de la sucursal, igual que una venta de mostrador. Por eso su dinero no aparece en Caja General — aparece en el arqueo de esa caja, cuando al cierre alguien cuenta el efectivo. Este panel pone las dos mitades una al lado de la otra.',
    groups: [
      {
        heading: 'Lo primero que hay que entender',
        entries: [
          { term: 'Se compara por CAJA, no por ruta', def: 'El efectivo se cuenta por caja al cerrar el turno, y una misma caja puede cobrar varias rutas y además mostrador. Así que un faltante pertenece a la caja, no a una ruta en particular. Sólo cuando la columna "% vecinal" dice 100 el descuadre es, con seguridad, de la vecinal.' },
          { term: '% vecinal', def: 'Qué parte de todo lo que vendió esa caja ese día fue de rutas vecinales. En 100 la caja es sólo de la vecinal. Más abajo, el descuadre se reparte con el mostrador y no se puede atribuir.' },
          { term: 'Venta de la caja', def: 'Lo que el propio arqueo declara que vendió la caja completa. No lo calculamos nosotros: lo declara el cierre de turno.' },
          { term: 'Efectivo', def: 'Lo que se esperaba en la caja menos lo que se contó. Positivo significa que falta; negativo, que sobra. Un sobrante no es una buena noticia: es tan descuadre como un faltante.' },
        ],
      },
      {
        heading: 'Los estados, y quién resuelve cada uno',
        entries: [
          { term: 'Cuadra', def: 'Lo contado y lo esperado no se separan más de un peso. La diferencia de centavos es morralla de redondeo.' },
          { term: 'Falta efectivo / Sobra efectivo', def: 'El arqueo no cuadró. Lo resuelve la sucursal, revisando ese turno.' },
          { term: 'Cero contado', def: 'El arqueo declara que se contaron cero pesos de efectivo, habiendo venta en efectivo. Desde afuera no se puede saber si nadie puso el número o si de verdad faltó todo, así que no se llama faltante: llamarlo así inventaría la causa. Medido en toda la historia: 43 cortes, $416,406.67. Lo resuelve quien cierra la caja.' },
          { term: 'Sin arqueo', def: 'Nadie cerró esa caja ese día, así que no hay con qué juzgar el dinero. No es un cero: es una ausencia, y por eso la columna aparece vacía en vez de en cero.' },
          { term: 'La caja declara menos', def: 'El arqueo dice que la caja vendió menos de lo que la vecinal sola facturó ahí. Es una anomalía: normalmente el turno cerró antes de que la ruta terminara de capturar.' },
          { term: 'Día en curso', def: 'El día todavía no termina. No se juzga: se espera.' },
        ],
      },
      {
        heading: 'Lo que lleva código de ruta vecinal y NO suma',
        entries: [
          { term: 'Re-factura', def: 'Es el mismo ticket emitido otra vez como factura no fiscal. No es una segunda venta: de cada cien renglones, noventa y nueve son copia exacta de un ticket que ya está contado. La prueba decisiva es la caja — el día que Padre Hidalgo facturó $21,430.96 de re-factura, el arqueo contó exactamente los $21,430.83 del ticket original. Si fuera venta de verdad, habría contado el doble.' },
          { term: 'Telemarketing', def: 'Facturas de telemarketing emitidas con el código de una ruta vecinal. Son venta real, pero de otro canal: no pasan por esta caja y no se cobran aquí. Se muestran aparte porque explican por qué otros reportes dan una cifra más alta.' },
          { term: 'Por qué otros reportes dan más', def: 'El reporte de sell-out suma las dos cosas de arriba. Por eso en septiembre publicó $3,150,428.68 donde esta pantalla dice $1,943,014.72. La diferencia no es venta que falte aquí: es venta contada dos veces allá.' },
        ],
      },
    ],
    resolve: [
      {
        heading: 'Si una caja aparece con faltante o sobrante',
        kind: 'fix',
        intro: 'El dato sale del cierre de turno de la sucursal. El camino es:',
        steps: [
          'Mirar la columna "% vecinal": si no dice 100, la caja también cobró mostrador y el descuadre no es sólo de la ruta.',
          'Abrir ese turno en Finanzas › Cortes/Sucursales, que trae el corte, los cobros aplicados y el arqueo completo.',
          'Preguntar en la sucursal por ese turno y esa caja, con la fecha y el número de caja de este renglón.',
        ],
      },
      {
        heading: 'Si aparece "cero contado"',
        kind: 'fix',
        intro: 'Casi siempre es que el cierre quedó sin capturar el efectivo, no que falte el dinero. Antes de escalarlo:',
        steps: [
          'Confirmar con la sucursal si ese turno se contó y no se capturó, o si de verdad no se contó.',
          'Capturar el arqueo de ese turno. En cuanto el número exista, el renglón pasa solo a cuadra, falta o sobra.',
        ],
      },
    ],
  },

  // `[CG.163]` La pantalla de la caja fuerte publica cuatro palabras que no se explican solas y
  // que la auditoría del 2026-10-15 encontró leídas al revés: «sin respaldo» se entendió como
  // una acusación a la gente cuando era un defecto nuestro, y «balance» se leyó como el saldo de
  // la máquina cuando es una resta de dos de sus siete tipos de movimiento.
  'caja-fuerte': {
    title: 'Caja Fuerte (CAOS) — qué dice cada número',
    intro: 'CAOS es el dispositivo que recibe y entrega el efectivo de OFICINAS. Esta pantalla es un espejo de lo que la máquina registró: no corrige nada, no escribe nada y no decide nada. Cuando un número no se pudo calcular, lo dice en vez de poner cero.',
    groups: [
      {
        heading: '¿Cuánto hay en la caja fuerte? — tres testigos, separados',
        entries: [
          { term: 'En la caja fuerte', def: 'Lo que la máquina dice tener: la última lectura de su reporte «Contenidos», casete por casete. Si después de esa lectura entraron movimientos, se le suman o restan y la línea de abajo lo dice.' },
          { term: 'Cuadre con los movimientos', def: 'Cada lectura nueva de «Contenidos» se compara contra la anterior más lo que se movió entre las dos, billete por billete. «12 de 12» quiere decir que la máquina nunca cambió sin un movimiento que lo explique. Un descuadre aparece con su monto y sus denominaciones.' },
          { term: 'Sin registrar en Caja General', def: 'Depósitos y dispensaciones de la caja fuerte que el libro de Caja General todavía no tiene, contados desde el día en que se registró el primero (el 9 de octubre de 2026). Antes de esa fecha no se registraban: contarlos sería acusar de un faltante que no existe.' },
          { term: 'Conteo físico', def: 'Una persona contando los billetes. Hoy no existe en ningún dato, y por eso dice «sin medir»: que la máquina y sus movimientos coincidan no prueba que el billete esté adentro — en septiembre la propia máquina corrigió su registro por −$25,420. Se cierra contando a ciegas lo que salga en el próximo «Vaciar Stocks».' },
        ],
      },
      {
        heading: 'La tira del rango',
        entries: [
          { term: 'Movimientos', def: 'Todo lo que la máquina registró en el rango, de cualquier tipo. Los «Fin de Dia» se cuentan aparte: son lecturas del contenido que hace la propia máquina al cerrar el día, no dinero.' },
          { term: 'Dotar − vaciar', def: 'Mantenimiento de casetes en el rango: Dotar los carga (suma) y Vaciar Stocks saca su contenido (resta). Aparece sólo cuando hubo.' },
          { term: 'Neto del rango', def: 'Lo que entró menos lo que salió en las fechas elegidas, con el signo de cada tipo medido contra la máquina (Depósito y Dotar suman; Dispensar y Vaciar Stocks restan). Es un flujo, NO el saldo: el rango casi nunca empieza con la máquina vacía. Si hubo Cambio o Contenido Modificado —cuya dirección no está probada— lo dice aparte con su monto.' },
          { term: 'Fecha y hora', def: 'Cuándo pasó el movimiento en la máquina, en hora de México. Hasta el 2026-10-20 la columna mostraba sólo el día y lo calculaba en hora UTC: lo de después de las 18:00 aparecía con el día siguiente.' },
          { term: 'Caja General (columna)', def: 'El folio con el que ese depósito o dispensación quedó registrado en Caja General. «Sin registrar» quiere decir que el libro todavía no tiene ese movimiento: o falta capturarlo, o falta enlazarlo al gasto que pagó.' },
          { term: 'El color del tipo', def: 'Verde entra, rojo sale, gris es una lectura del contenido (no mueve dinero) y ámbar es un tipo cuya dirección no está decodificada. Pasando el cursor por la celda se ve por qué.' },
          { term: 'La píldora de frescura', def: 'La edad del DATO, no la de la pantalla: mide la última vez que el carril trajo movimientos de la máquina. Si se pone ámbar, lo que ves puede estar viejo aunque la página se acabe de cargar.' },
        ],
      },
      {
        heading: 'El panel de atribución, y las dos ausencias que no son la misma',
        entries: [
          { term: 'Sin respaldo', def: 'Un depósito que ningún cobro ANTERIOR de Kepler explica. Lo revisa quien maneja el efectivo. ⚠️ Antes de leerlo como un problema de la gente, mirá el renglón del carril: si está en rojo, el reparto no corrió y este número no describe nada.' },
          { term: 'Cobrado y no depositado', def: 'Al revés que el anterior: cobros que Kepler ya registró y cuyo efectivo todavía no entró a la máquina. Lo revisa quien cobra en la calle. No es lo mismo que "sin respaldo" y lo arregla gente distinta — por eso van en renglones separados y nunca sumados.' },
          { term: 'El carril corre solo, cada hora', def: 'La atribución no tiene botón a propósito: un botón que alguien tiene que acordarse de apretar fue exactamente como la tabla se quedó meses en cero. Lo que se publica es el latido — cuándo corrió y si falló —, porque una automatización que no se ve se lee igual que una que no existe.' },
        ],
      },
      {
        heading: 'El panel por ruta: el grano',
        entries: [
          { term: 'Grano', def: 'Hasta dónde alcanza a declarar el texto que el operador escribió en el depósito. Es el nivel al que se puede atribuir ese dinero sin inventar nada.' },
          { term: 'ruta_dia', def: 'El texto declara la ruta Y el día de la venta. Es el grano más fino que existe y el que permite cuadrar contra un día concreto.' },
          { term: 'ruta', def: 'El texto declara la ruta pero no el día. El dinero es de esa ruta; a qué jornada corresponde, no se sabe.' },
          { term: 'plaza', def: 'El texto nombra la plaza (Canindo, Morelia) y no la ruta. Es exacto a nivel plaza. Elegir una de sus rutas sería inventar, y una ruta inventada le cobra el depósito a un camión que no fue.' },
          { term: 'Vecinal (otro circuito)', def: 'El texto sí declara de quién es, pero la vecinal se arquea en su propia caja. No es dinero sin dueño: es dinero de otro circuito, y por eso se muestra separado de "sin ruta declarada".' },
          { term: 'sin ruta declarada', def: 'El texto no dice ni ruta ni plaza. El dinero queda sin dueño hasta que alguien lo reclame. Se declara así, no se reparte por parecido.' },
          { term: 'sin clasificar todavía', def: 'El depósito existe pero el carril que lee su texto no lo ha visto aún. Es distinto de "no declara nada": acá todavía no se miró.' },
        ],
      },
      {
        heading: 'El cuadre contra la Caja General',
        entries: [
          { term: 'Cobertura', def: 'Qué fracción del efectivo de la Caja General de Kepler pasó por la máquina. NO es un cuadre: por CAOS pasa una parte del efectivo y el resto se maneja fuera. Una cobertura menor a 100% no es un faltante.' },
          { term: 'Por qué el último día suele verse descuadrado', def: 'El carril de CAOS es más fresco que el contable de Kepler. El día en curso puede mostrar movimiento en la máquina y todavía nada en el contable: es rezago del otro lado, no un error.' },
          { term: 'Por qué este panel tarda', def: 'El cuadre recorre el contable de Kepler, que es una derivación grande del ERP: cerca de un segundo. Por eso se pide al abrir el panel y no al entrar a la pantalla.' },
        ],
      },
      {
        heading: 'El detalle por denominación',
        entries: [
          { term: 'Suma del desglose', def: 'Lo que suman los billetes contados. Se muestra junto al total declarado porque no siempre coinciden: hay movimientos donde el dispositivo reporta un total y un desglose que no cuadran entre sí.' },
          { term: 'Cuando el desglose no suma el total', def: 'La pantalla lo avisa y no corrige ninguno de los dos: ambos vienen del dispositivo y no hay forma de saber cuál miente. Es un dato para reclamarle a la máquina, no para ajustar a mano.' },
        ],
      },
    ],
  },
  // `[MCP.3.7]` Visitas del día (supervisor de ventas). Antes esto era un párrafo fijo de tres
  // renglones en el cuerpo de la pantalla; se mudó acá para que la tabla quede arriba. Anclado a
  // `visit-protocol.engine.ts` (radio de 80 m = VISIT_RADIUS_M; búsqueda de GPS acotada a ~2 km).
  'visitas-del-dia': {
    title: 'Visitas del día — qué es una falta',
    intro: 'Por cada cliente de la ruta del día se dice qué pasó: si el vendedor lo abrió en la app, con qué resultado, y si no lo abrió, si pasó cerca. Nada se captura aparte: sale de las visitas, los pedidos y el GPS que la app ya manda.',
    groups: [
      {
        heading: 'Faltas',
        entries: [
          { term: 'Falta', def: 'Un cliente de la ruta que el vendedor no abrió, cuando sí se puede saber que no lo atendió. Hay dos: se fue sin abrir y no pasó. Se calcula cuando el vendedor finaliza su ruta, o al día siguiente.' },
          { term: 'Se fue sin abrir', def: 'Según su GPS estuvo a menos de 80 m del cliente y no lo abrió en la app.' },
          { term: 'No pasó', def: 'Tuvo GPS durante la jornada y nunca entró a 80 m del cliente.' },
        ],
      },
      {
        heading: 'Lo que no se puede saber (nunca cuenta como falta)',
        entries: [
          { term: 'Sin ubicación', def: 'El cliente no tiene coordenadas capturadas: no hay contra qué medir si el vendedor pasó. Los que además no se visitaron se agrupan al final de cada vendedor en una sola línea.' },
          { term: 'Sin GPS del vendedor', def: 'El celular no mandó ubicación ese día. Sin GPS no se puede decir si pasó o no.' },
          { term: 'Sin GPS suficiente', def: 'El celular mandó menos de dos puntos, o todos al mismo minuto: no alcanza para saber por dónde anduvo.' },
          { term: 'Pendiente', def: 'La ruta sigue abierta: el cliente todavía puede visitarse. Su falta, si la hay, se calcula al finalizar.' },
        ],
      },
      {
        heading: 'Otras marcas',
        entries: [
          { term: 'Lejos', def: 'Abrió al cliente a más de 80 m de donde está registrado. La visita cuenta, pero conviene revisar si la ubicación del cliente está bien o si la abrió desde otro lado.' },
          { term: 'Agenda vigente', def: 'Para un día pasado, la ruta sale de la agenda semanal de HOY (no se guarda la historia de la agenda). Si el vendedor escogió su ruta ese día, manda la que escogió.' },
          { term: 'Rutas vecinales', def: 'Un puesto de Ruta Vecinal sólo ve rutas declaradas como vecinales, y a los vendedores que ese día tienen alguna.' },
        ],
      },
    ],
  },
  // `[MCP.3.9]` Tablero del supervisor de ventas (Cartera de ventas › Mis vendedores).
  'tablero-supervisor': {
    title: 'Mis vendedores — de dónde sale cada cifra',
    intro: 'Una fila por vendedor de tu equipo y de tu tipo de ruta. Nada se captura aparte, salvo la meta.',
    groups: [
      {
        heading: 'Venta',
        entries: [
          { term: 'Venta cobrada', def: 'Sólo lo que Kepler registra como cobrado (con impuestos). Un pedido levantado que todavía no se cobra no suma.' },
          { term: 'Catorcena', def: 'Dos semanas de nómina seguidas, de sábado a viernes. La venta de la catorcena va del sábado de inicio al día consultado.' },
          { term: 'Sin medir', def: 'No se pudo leer la venta de ese vendedor; el motivo se muestra al pasar el cursor o en su detalle. No es cero: es que no se sabe.' },
        ],
      },
      {
        heading: 'Meta y avance',
        entries: [
          { term: 'Meta', def: 'Pesos que el vendedor debe cobrar en la catorcena. La captura el supervisor; si nadie la ha capturado se dice «Sin meta».' },
          { term: 'Avance', def: 'Venta cobrada de la catorcena entre la meta. Sólo existe si hay las dos cosas.' },
        ],
      },
      {
        heading: 'Ruta y clientes',
        entries: [
          { term: 'Inicio y fin', def: 'La hora en que el vendedor inició y finalizó su ruta en la app.' },
          { term: 'Visitados', def: 'Clientes de su ruta del día que abrió en la app, con o sin pedido.' },
        ],
      },
    ],
  },
  // `[CP.8.77]` La pantalla del puente quedó con sólo el foco de cada paso (pedido del PM: «reducir el texto
  // para no saturar»). Lo que explicaba cada paso vive aquí, anclado a lo que hace el backend
  // (`libs/finance/src/lib/contpaqi/`).
  'contpaqi-puente': {
    title: 'Pólizas de egresos para ContPAQi — cómo se usa',
    intro: 'Arma las pólizas de lo que sale de los bancos en el mes, para cargarlas en ContPAQi. Nada se manda solo: tú descargas el archivo y lo importas. Se trabaja en cuatro pasos; cada uno dice lo que le falta y la pantalla abre en el primero que tiene trabajo.',
    groups: [
      {
        heading: 'Los cuatro pasos',
        entries: [
          { term: '1 · Reglas de cuenta', def: 'A qué cuenta de gasto va cada tipo de gasto (comisiones, servicios, tarjeta…). Al firmar, los movimientos de ese tipo salen en el archivo. Queda tu nombre y se puede quitar la firma.' },
          { term: '2 · Proveedores', def: 'El banco escribe el nombre del proveedor a su manera. Eliges su cuenta en ContPAQi una vez y queda para los meses siguientes.' },
          { term: '3 · Pagos a proveedor', def: 'La mayoría de los pagos se arman solos con lo que aplicó Kepler. Los que no, esperan que marques qué facturas (y notas de crédito) paga cada uno. Se confirma sólo cuando las facturas menos las notas dan lo pagado, con menos de $1 de diferencia.' },
          { term: '4 · Revisar y entregar', def: 'Descarga el archivo, impórtalo en ContPAQi y después márcalo aquí con ese mismo archivo. La Suite revisa que las pólizas aparezcan en ContPAQi y avisa de las que no aparezcan en el plazo.' },
        ],
      },
      {
        heading: 'Lo que conviene saber',
        entries: [
          { term: 'Pista', def: 'Una cuenta que sale de pólizas que ya están en ContPAQi. Es una sugerencia, no viene elegida: revísala antes de firmar, porque una cuenta equivocada cuadra igual y no se nota hasta la balanza.' },
          { term: 'Candidatos de proveedor', def: 'Se ordenan por palabras en común con el nombre del banco. Son una pista: confirma el que sea.' },
          { term: 'Movs', def: 'Cuántos movimientos de banco del mes hay detrás de la fila. Haz clic en la cifra para verlos uno por uno.' },
          { term: 'Descargar no es entregar', def: 'Bajar el archivo no marca nada. Sólo «Ya lo cargué», con el mismo archivo que importaste, registra la entrega.' },
          { term: 'Una póliza por banco y día', def: 'Así arma contabilidad los egresos. Los pagos a proveedor llevan una póliza cada uno, con el UUID de cada factura y nota.' },
          { term: 'Fuera de banco', def: 'Movimientos de cuentas que no son bancos (Caja General, factoraje). No entran a estas pólizas y se cuentan aparte.' },
          { term: 'Sin categoría', def: 'Un egreso sin categoría no entra al archivo. Usa «Categorizar» en su renglón. Con «y todos los que empiecen con», el nombre queda recordado: los pagos que ya están y los de los próximos estados de cuenta toman la misma categoría. Antes de guardar ves cuáles toma. Solo llena lo vacío; una categoría que ya existe no se cambia aquí.' },
        ],
      },
    ],
  },

  // `[CP.8.97]` El dictamen llega a la pantalla de entrega: tres veredictos y una palabra («frenada») que no se
  // entienden solos.
  'contpaqi-dictamen': {
    title: 'El dictamen — qué revisa antes de entregar',
    intro: 'Antes de que una póliza salga en el archivo, la Suite la revisa como lo haría contabilidad: que cuadre, que sus cuentas existan y acepten movimientos, que la fecha caiga en el mes, que sus facturas sean válidas y que contabilidad no la haya capturado ya.',
    groups: [
      {
        heading: 'Los veredictos',
        entries: [
          { term: 'Lista', def: 'Pasa todas las revisiones. Sale en el archivo.' },
          { term: 'Por revisar', def: 'Sale en el archivo, pero algo pide una mirada (una factura con retención, un redondeo grande, una captura parecida en ContPAQi). Ábrela y decide antes de importar el archivo.' },
          { term: 'Frenada', def: 'No sale en el archivo. Importarla duplicaría algo o ContPAQi la rechazaría: ya está capturada, no cuadra, usa una cuenta dada de baja o su fecha está fuera del mes. Al corregir la causa vuelve a salir sola.' },
          { term: 'Ya entregada', def: 'Ya se marcó como cargada en ContPAQi. No se dictamina ni vuelve a salir, aunque cambie después.' },
        ],
      },
    ],
  },

  // `[PGP.1]` La pantalla de cuentas de pago estrena una sección con jerga derivada —cobertura,
  // el 80 %, «pagado por banco»— y ninguna de las tres se entiende por su nombre. Se escribe acá
  // y no en un `title` porque una definición dentro de un `title` sólo existe para quien tiene
  // mouse.
  'cuentas-de-pago': {
    title: 'A quién le falta cuenta — qué significa cada cifra',
    intro: 'Para pagarle a un proveedor por transferencia hay que tener registrada su cuenta. Sin ella, el pago no se puede preparar; y un día de pago con un solo pago sin preparar no se puede autorizar completo. Esta sección dice a quién le falta, empezando por el que más dinero mueve.',
    groups: [
      {
        heading: 'Las cifras de arriba',
        entries: [
          { term: 'Cuentas por dar de alta para cubrir el 80 %', def: 'Cuántos proveedores hay que registrar, empezando por los de más dinero, para que ocho de cada diez pesos que salen por banco se puedan pagar desde la plataforma. No son todos: unos pocos proveedores concentran casi todo el monto.' },
          { term: 'Dinero ya cubierto', def: 'Qué parte del dinero pagado por banco en la ventana corresponde a proveedores que ya tienen su cuenta registrada. Sube conforme se dan de alta; es la forma de ver el avance.' },
          { term: 'Pagado por banco sin cuenta registrada', def: 'Lo que se pagó por transferencia a proveedores que todavía no tienen cuenta en la plataforma. Es el trabajo que queda, medido en pesos.' },
        ],
      },
      {
        heading: 'La tabla',
        entries: [
          { term: 'Cobertura si se da de alta', def: 'A cuánto llegaría el dinero cubierto si se registraran todas las cuentas desde arriba hasta ese renglón. La línea marcada es donde se cruza el 80 %.' },
          { term: 'Último pago', def: 'Fecha e importe del último pago por banco a ese proveedor. Sirve para ubicarlo en la banca en línea buscando por monto: el nombre con el que el banco lo conoce no siempre es el del ERP.' },
          { term: 'Pagado', def: 'Suma de lo pagado por banco a ese proveedor dentro de la ventana que dice el pie. No es su deuda ni su saldo: es lo que ya salió.' },
        ],
      },
      {
        heading: 'De dónde sale',
        entries: [
          { term: 'Por banco', def: 'El medio se toma de la cuenta de tesorería con la que se registró el pago, no del tipo de documento. Es la diferencia entre decir «transferencia» y que de verdad haya salido del banco.' },
          { term: 'Proveedores fuera del catálogo', def: 'Si a alguien se le pagó por banco y su clave no existe en el catálogo de la plataforma, su dinero se sigue contando en el total pero no se le puede abrir la solicitud desde aquí. Se avisa en el pie en vez de esconderlo.' },
          { term: 'Toda alta pasa por autorización', def: 'Quien solicita la cuenta no es quien la aprueba. El botón de cada renglón abre la solicitud con el proveedor ya puesto; la cuenta queda activa cuando alguien con permiso de autorizar la aprueba.' },
        ],
      },
    ],
  },

  // `[PGP.7]` La pantalla absorbió a Pronto pago y quedó como el único lugar donde se hace un
  // pago. Sin esta entrada, lo absorbido llega sin explicación: el chip del descuento vivía con
  // su definición metida en un `title`, que sólo existe para quien tiene mouse (regla P).
  // `[PGP.118]` Anticipos a proveedor: qué hacer con cada X-D-60 sin aplicar. Palabra llana.
  // `[PGP.229]` La bandeja de las facturas fuera de norma fiscal (anexo NF).
  'facturas-fuera-de-norma': {
    title: 'Facturas fuera de norma — qué se decide y por qué',
    intro:
      'Una factura recibida que no cumple la norma fiscal de la empresa no se paga hasta que Administración o Contabilidad diga si se usa o no. Basta una firma, y queda quién, cuándo y por qué. Sin esa decisión el Calendario de pagos la deja programar, pero no autorizar.',
    groups: [
      {
        heading: 'Lo que pide decisión',
        entries: [
          { term: 'Uso S01 (sin efectos fiscales)', def: 'El proveedor timbró la factura diciendo que no tiene efectos fiscales: no es deducible. Se decide si de todos modos se paga. Las comisiones que el banco cobra solo (BBVA, Banorte) no piden decisión, ni los traslados.' },
          { term: 'Régimen distinto de 612', def: 'La empresa es persona física con actividad empresarial (régimen 612). Una factura timbrada a nuestro nombre con otro régimen hay que aceptarla o pedir que la vuelvan a timbrar. El IMSS es excepción por regla: timbra con 606 y no re-timbra.' },
        ],
      },
      {
        heading: 'Lo que no tiene salida aquí',
        entries: [
          { term: 'PUE de un mes anterior', def: 'Una PUE pagada por transferencia o cheque después del mes de la factura no se paga: el proveedor la sustituye por una PPD. No se autoriza en esta pantalla.' },
          { term: 'Cancelada o sin verificar', def: 'La cancelada se reemplaza por la que la sustituye. La que el SAT todavía no verifica se paga cuando el escáner nocturno la verifique.' },
        ],
      },
    ],
  },
  // `[PGP.214]` Contratos de cargos del banco (anexo CR): qué es una propuesta, qué pide confirmarla y qué pasa después.
  'contratos-de-cargo': {
    title: 'Contratos de cargos del banco — qué se confirma y qué pasa después',
    intro:
      'Hay cargos que el banco cobra solo, sin que nadie los programe: la renta de una arrendadora, el capital y los intereses de un crédito, un seguro, las comisiones fijas de una cuenta. Cada uno tiene que estar sustentado por un contrato. El sistema los propone con lo que ve en el banco; Tesorería los confirma, y desde ahí su cargo de cada mes entra solo al Calendario de pagos, antes de que el banco lo cobre.',
    groups: [
      {
        heading: 'Los estados',
        entries: [
          { term: 'Por confirmar (propuesta)', def: 'El sistema vio la misma cuenta, el mismo concepto y el mismo importe en tres meses o más, y armó el contrato con eso. El acreedor que trae es el concepto del banco: hay que escribir quién cobra de verdad. Una propuesta no entra al Calendario.' },
          { term: 'Vigente', def: 'Tesorería lo confirmó. Su cargo de este mes y el del siguiente quedan programados en el Calendario como cargo automático, ya autorizados: la firma es la del contrato, no se vuelve a firmar cada mes. Cuando el banco lo cobra, el pago se cierra solo.' },
          { term: 'Terminado', def: 'El contrato ya no cobra (se pagó el crédito, venció el arrendamiento). Lo programado después de su último día sale del Calendario; lo de antes se queda, porque el banco llega a cobrar hasta 9 días tarde.' },
          { term: 'Rechazado', def: 'La propuesta no era un contrato. No se vuelve a proponer, y sus cargos siguen apareciendo como «sin contrato».' },
        ],
      },
      {
        heading: 'Lo que pide confirmar',
        entries: [
          { term: 'Qué es', def: 'Arrendamiento, crédito, seguro, FONACOT, cuota de comisión, servicio o nómina. El concepto del banco no lo dice (la domiciliación de una arrendadora y la de un seguro se ven iguales), por eso una propuesta puede llegar «por clasificar».' },
          { term: 'El PDF del contrato', def: 'Obligatorio para arrendamiento, crédito, seguro y FONACOT. Una cuota de comisión no tiene contrato aparte: es el de la cuenta.' },
          { term: 'Importe fijo, por tabla o estimado', def: 'Fijo: el mismo importe cada vez (con cuántos cargos al mes). Por tabla: la tabla de amortización del contrato, una fila por pago. Estimado: lo último que cobró el banco; en un crédito, el interés se calcula con el saldo, la tasa y los días, y se recalcula un día antes del cargo.' },
        ],
      },
      {
        heading: 'Sin contrato',
        entries: [
          { term: 'Cargo sin contrato', def: 'Un cargo que el banco cobró solo y que ningún contrato vigente sustenta: no tiene contrato, su propuesta no se ha confirmado, se rechazó, cobró un importe distinto o cayó fuera de la vigencia. Es un hallazgo para Tesorería, no un gasto que se da por bueno.' },
          { term: 'Lo que NO es un cargo automático', def: 'Los pagos referenciados que hace la empresa (impuestos, luz, teléfono, FONACOT por CIE) y las compras con tarjeta de débito. Esos no llevan contrato aquí.' },
        ],
      },
    ],
  },
  'notas-sat-sin-kepler': {
    title: 'Notas del SAT sin Kepler — qué significa cada caso',
    intro:
      'El proveedor timbra ante el SAT una nota de crédito que rebaja una de sus facturas. ContPAQi la recibe (y la contadora la registra en una póliza), pero si nadie la captura en Kepler la factura sigue debiendo el total y se paga completa. Esta pantalla sigue cada nota hasta SU factura (el CFDI de la nota dice qué factura rebaja) y compara lo que el SAT rebajó contra lo que Kepler rebajó a esa misma factura. Todos los importes son con impuestos. Sólo lee Kepler: capturar la nota lo hace Cuentas por pagar en Kepler.',
    groups: [
      {
        heading: 'Lo que Kepler no tiene',
        entries: [
          { term: 'Sigue debiendo la nota', def: 'Kepler no rebajó la nota y la factura todavía está abierta: al pagarla, descontar la nota. Es lo único que todavía se puede no pagar.' },
          { term: 'Se pagó completa', def: 'Kepler no rebajó la nota y la factura ya se pagó por el total (con transferencia, cheque o anticipo): lo de la nota se cobra al proveedor o se aplica en la siguiente factura.' },
          { term: 'Una parte ya se pagó', def: 'Parte de lo que falta sigue en la factura abierta y parte ya se pagó.' },
          { term: 'Anula la factura y se pagó', def: 'La nota es por el total de la factura (el proveedor la anuló con una nota) y Kepler la pagó con dinero. Hay que confirmar si timbró otra factura en su lugar.' },
          { term: 'Falta', def: 'Lo que el SAT rebajó menos lo que Kepler rebajó a esas facturas (con notas o capturándolas por debajo del CFDI).' },
          { term: 'Neto del proveedor', def: 'Lo que falta, menos lo que Kepler le rebajó de más en OTRAS facturas: una nota aplicada a la factura equivocada aparece como «falta» en una y «de más» en otra. Es la cifra conservadora.' },
        ],
      },
      {
        heading: 'Lo demás',
        entries: [
          { term: 'Probablemente en Kepler', def: 'Kepler no la aplicó a su factura, pero tiene una nota suelta del mismo importe del mismo proveedor. Casi siempre es la misma; se confirma en el estado de cuenta.' },
          { term: 'No se puede decir', def: 'La nota no se pudo seguir hasta Kepler: el RFC del proveedor no es el de ningún acreedor de Kepler, la nota no dice qué factura rebaja, no tenemos el CFDI de su factura, o su factura no tiene pareja en Kepler. No quiere decir que esté bien.' },
          { term: 'En ContPAQi', def: 'La nota ya está en una póliza de ContPAQi (la marca del propio ContPAQi o su UUID en una póliza).' },
          { term: 'La marca', def: 'Quien prepara pagos deja dicho qué se hizo: capturada en Kepler, reclamada al proveedor o no aplica (con su motivo). Cambiarla o quitarla deja la anterior como historia. Cuando Kepler refleja la nota, sale sola de la lista.' },
        ],
      },
      {
        heading: 'En el estado de cuenta del acreedor',
        entries: [
          { term: 'La franja bajo la factura', def: 'La factura abierta que el proveedor ya rebajó ante el SAT con una nota que Kepler no tiene: al pagarla, descontar la nota. «Revisar» abre la misma nota y la misma marca de la pestaña «Notas del SAT».' },
          { term: 'Saldo si Kepler las descontara', def: 'Una cuenta de la Suite, no un saldo de Kepler: el saldo de Kepler menos el neto de lo que falta de las notas del SAT de este acreedor (las de facturas abiertas y las de facturas ya pagadas, menos lo que Kepler le rebajó de más en otras facturas). No resta las marcadas «no aplica» ni las de facturas que Kepler movió después de leer las notas (no se sabe si ya las descontó); lo que deja fuera lo dice al lado. Con «todo el periodo» no se dibuja, porque ese saldo es sólo del periodo.' },
          { term: 'No se pueden buscar', def: 'El acreedor no tiene RFC en Kepler, así que sus notas del SAT no se pueden encontrar. No quiere decir que no falte ninguna: hay que corregir su RFC en el catálogo de Kepler.' },
        ],
      },
    ],
  },
  'cajas-chicas': {
    title: 'Cajas chicas — qué significa cada estado',
    intro:
      'Cada sucursal guarda efectivo para sus gastos del día. Esta pantalla dice cuánto tiene cada una según la Suite, y cuáles todavía no se han contado nunca.',
    groups: [
      {
        heading: 'Los estados',
        entries: [
          { term: 'Sin abrir', def: 'Nadie ha contado esa caja todavía, así que la Suite no sabe cuánto tiene. No quiere decir que esté vacía. Mientras siga así, lo que esa sucursal gasta no puede entrar.' },
          { term: 'Abierta', def: 'Alguien contó el efectivo y otra persona lo firmó. Desde ese momento la Suite lleva la cuenta sola: cada gasto baja el saldo y cada reposición lo sube.' },
          { term: 'Abrir caja', def: 'La primera cuenta de una caja. Se teclean las piezas que hay y la Suite saca el total. No es un arqueo y no señala a nadie: es el punto de partida.' },
          { term: 'Efectivo', def: 'Lo que la Suite dice que debe haber en esa caja ahora. Es billete contado: no lleva impuestos.' },
          { term: 'Fondo', def: 'La cantidad fija con la que se decidió que trabaje esa caja. «Sin dato» quiere decir que nadie la ha fijado todavía.' },
          { term: 'Último conteo', def: 'Cuándo se contó esa caja por última vez. «—» quiere decir que no se ha contado desde que se abrió.' },
        ],
      },
      {
        heading: 'Quién hace qué',
        entries: [
          { term: 'Quien cuenta', def: 'La persona de la sucursal que abre el cajón y captura las piezas.' },
          { term: 'Quien firma', def: 'Otra persona, desde Captura. Nadie abre su propia caja solo.' },
        ],
      },
    ],
  },
  'anticipos-proveedor': {
    title: 'Anticipos a proveedor — qué hacer con cada uno',
    intro:
      'Un anticipo es dinero que se le adelantó a un proveedor antes de tener su factura. En Kepler es el documento «Anticipo» (X-D-60). Mientras no se aplica a una factura, es saldo a nuestro favor. Esta pantalla sólo lee Kepler: aplicar el anticipo lo hace Cuentas por pagar en Kepler.',
    groups: [
      {
        heading: 'Los grupos',
        entries: [
          { term: 'Aplicable hoy', def: 'El acreedor tiene facturas abiertas en la MISMA sucursal del anticipo (Kepler no aplica un anticipo contra una factura de otra sucursal). Al programar una de esas facturas en el Calendario de pagos, el botón «Aplicar anticipo» lo resta de lo que se transfiere; Cuentas por pagar lo aplica después en Kepler.' },
          { term: 'Se puede aplicar hoy', def: 'Por acreedor y sucursal, lo menor entre lo que tiene a favor y lo que le debemos ahí. Nunca más que ninguno de los dos.' },
          { term: 'Sin contra qué', def: 'El acreedor no tiene ninguna factura abierta en la sucursal del anticipo: hay que pedirle la factura o que regrese el dinero.' },
          { term: 'Ya apartado en el Calendario', def: 'La parte del anticipo que ya se aplicó a una factura en un pago del Calendario y que Kepler todavía no registra. Queda apartada para que no se use dos veces; cuando Cuentas por pagar la aplica en Kepler, deja de contarse aquí.' },
          { term: 'No es anticipo de mercancía', def: 'Gasto (acreedores G…) o tarjeta (TC…) capturados en Kepler como anticipo. Se muestran para que el total cuadre con Kepler, pero no se aplican contra compras.' },
          { term: 'Calculando', def: 'Todavía no llega lo que les debemos a esos acreedores (se lee aparte porque tarda casi medio segundo). No quiere decir que no se les deba nada.' },
        ],
      },
      {
        heading: 'Las cifras',
        entries: [
          { term: 'A favor', def: 'Lo que queda del anticipo sin aplicar. Es el mismo remanente que guarda Kepler en el documento: el 13 de noviembre de 2026 coincidió en los 64 anticipos.' },
          { term: 'Días', def: 'Desde la fecha del documento. Pasados 90 días se marca: ese anticipo ya debería tener factura o reembolso.' },
          { term: 'Sin referencia en Kepler', def: 'Quien capturó el anticipo dejó vacía la referencia: no se puede saber a qué compra corresponde sin preguntarle.' },
        ],
      },
    ],
  },

  // `[PGP.144]` El embudo de los anticipos que pide Compras (Francisco, 2026-11-17). Palabra llana.
  'embudo-anticipos': {
    title: 'Anticipos solicitados — de la solicitud de Compras al anticipo aplicado',
    intro:
      'Cada anticipo que pide Compras (con su orden de compra de Kepler, la cotización del proveedor y la cuenta) recorre cinco pasos. El embudo dice cuántos llegaron a cada paso y cuántos siguen ahí: donde se juntan, ahí se atora el proceso. Antes no había rastro: Compras pedía la cotización, conseguía la firma de Finanzas y esperaba a que alguien lo agregara a mano.',
    groups: [
      {
        heading: 'Los pasos',
        entries: [
          { term: 'Solicitado', def: 'Compras lo pidió y todavía no tiene día en el Calendario de pagos. Los días cuentan desde que se pidió.' },
          { term: 'Programado', def: 'Ya está en un pago del Calendario. Sólo cuenta como atorado si su día ya pasó y no se pagó.' },
          { term: 'Cubierto', def: 'El programa de pagos ya lo pagó. Falta que Cuentas por pagar capture su anticipo (X-D-60) en Kepler; los días cuentan desde que se pagó.' },
          { term: 'En Kepler', def: 'Kepler ya tiene su anticipo: mismo proveedor, misma sucursal e importe (±$1). Falta que se aplique a la factura cuando llegue la mercancía.' },
          { term: 'Aplicado', def: 'Kepler ya lo aplicó entero a una factura: el anticipo terminó.' },
        ],
      },
      {
        heading: 'Fuera del embudo',
        entries: [
          { term: 'En Kepler sin solicitud', def: 'Anticipos de mercancía que están en Kepler y que nadie pidió en la Suite: se pagaron por fuera del proceso. Gasto y tarjeta no entran (no se piden aquí).' },
          { term: 'Cancelado', def: 'Se pidió y se canceló antes de pagarse. No cuenta en ningún paso.' },
        ],
      },
    ],
  },

  // `[PGP.97]` Salidas del banco: la guía de quien elabora el pago en Kepler. Palabra llana.
  'salidas-del-banco': {
    title: 'Salidas del banco — lo que salió, contra Kepler y contra el programa',
    intro:
      'Cada transferencia o cheque que Tesorería marcó en el workbook de bancos como pago a proveedor se busca en Kepler y en el Calendario de pagos. Nada de esto se escribe: la pantalla sólo lee el banco, Kepler y el Calendario.',
    groups: [
      {
        heading: 'Contra Kepler',
        entries: [
          { term: 'En Kepler', def: 'Kepler tiene un pago (transferencia, cheque o anticipo) en la misma cuenta, por el mismo importe (±$1) y a 5 días o menos. Medido en octubre de 2026: así se encuentran 239 de 244 salidas, casi todas el mismo día; con las fechas corridas un mes no se encuentra ninguna.' },
          { term: 'En espera', def: 'Todavía no está en Kepler, pero salió hace 7 días o menos. Kepler suele capturar un pago 2 días después (9 de cada 10, en 6 días); antes de 7 días no es un faltante.' },
          { term: 'Falta', def: 'Salió del banco hace más de 7 días y Kepler no tiene su pago. Hay que elaborarlo en Kepler: la deuda sigue viva allá y el proveedor aparece como no pagado.' },
          { term: 'Varios documentos', def: 'A veces Kepler captura UNA transferencia como un documento por sucursal, o como transferencia más anticipo. Si juntos suman lo que salió del banco, la salida está en Kepler: se listan todos.' },
          { term: 'Por corregir', def: 'Kepler sí tiene el pago, pero con otra cuenta de tesorería o con un importe poco distinto; o Kepler tiene un pago y el banco —cargado ese día y 3 días después— no muestra la salida (captura doble, envío devuelto). No se captura otra vez: se corrige.' },
        ],
      },
      {
        heading: 'A quién se le pagó (cuando Kepler todavía no lo dice)',
        entries: [
          { term: 'Evidencia fuerte', def: 'El concepto del banco apunta a un solo acreedor (porque ese mismo concepto ya le pagó antes, o porque se parece a su nombre) y sus facturas vivas suman el importe. En octubre acertó en todos los casos.' },
          { term: 'Evidencia débil', def: 'Una sola señal: el nombre o el importe de una factura. Acierta 8 de cada 10: revísala antes de capturar.' },
          { term: 'Facturas que salda', def: 'Facturas vivas en Kepler del acreedor propuesto que, solas o juntas (hasta 4), suman el importe al centavo.' },
        ],
      },
      {
        heading: 'Contra el programa',
        entries: [
          { term: 'Pasó por el programa', def: 'Alguna factura que el pago saldó estaba en el Calendario para ese día (3 días antes o después) y se programó antes de pagarla.' },
          { term: 'Fuera del programa', def: 'Se pagó sin estar programada: nunca estuvo, estaba para otro día, se quitó del día y se pagó igual, o se programó después de pagar. La meta es que el 100 % pase por el programa.' },
          { term: 'Anticipo', def: 'Un pago que no salda ninguna factura. Hoy el Calendario no programa anticipos, así que siempre quedan fuera.' },
        ],
      },
    ],
    resolve: [
      { heading: 'Si dice «Falta»', kind: 'fix', steps: ['Ubica la transferencia en la banca en línea por la fecha, la cuenta y el importe.', 'Confirma el acreedor y las facturas propuestas. Si el renglón avisa que Kepler ya tiene un pago de ese acreedor ese día que no cuadra, revísalo antes: puede ser el mismo pago capturado distinto.', 'Elabora el pago en Kepler con esa cuenta de tesorería, ese importe y la fecha valor de la salida del banco (no la de hoy). Cuando Kepler ya lo tiene, el renglón sale de «Sin pago en Kepler»; si se pagó sin programarlo, pasa a «Pagado fuera del programa».'] },
      { heading: 'Si no hay renglones', kind: 'info', steps: ['Mira hasta qué día están cargados los bancos (arriba). Un día sin estado de cuenta no es un día sin pendientes.'] },
    ],
  },
  'calendario-de-pagos': {
    title: 'Calendario de pagos — todo el pago, en un solo lugar',
    intro:
      'Acá se arma el día de pago y cada pago avanza solo: se prepara, se autoriza, se paga y se liga con el documento del ERP. Al entrar ves los pagos por ETAPA (de todos los días); «Por día» es donde se arma, con la semana y el tope. Desde octubre de 2026 también muestra qué factura está por perder su descuento por pronto pago, que antes era una pantalla aparte: el dato es el mismo y la decisión es la misma, así que se toma sin cambiar de lugar.',
    groups: [
      {
        heading: 'Los pasos de cada pago, y de quién es cada uno',
        entries: [
          { term: 'Por etapa · Por día', def: 'Por etapa: los pagos de todos los días según lo que les falta (por preparar, por autorizar, por pagar, por registrar en Kepler, pagados). Por día: la semana con su tope, para armar. Es la misma tabla y el mismo desglose; cambia sólo qué pagos se ven.' },
          { term: '1 · Armar el día', def: 'Elegís qué facturas se pagan y a qué día. Una factura puede venir de cuatro lugares: la deuda viva del ERP, una obligación de compra, un gasto autorizado por Presupuestos o un compromiso financiero. Un pago es UNA transferencia a UNA cuenta, así que no se pueden juntar facturas de beneficiarios distintos.' },
          { term: '2 · Preparar', def: 'Le pones el método, la cuenta de donde sale el dinero y la cuenta a donde llega. Es de Tesorería. Cada pago se prepara solo: uno sin preparar ya no frena a los demás.' },
          { term: '3 · Autorizar el pago', def: 'Cada pago se autoriza solo (desde noviembre de 2026; antes se autorizaba el día completo). Lo hace quien tiene el permiso de autorizar, y tiene que caber en el tope de su día. Autorizado, ya no cambia: para corregirlo se le quita la autorización y se vuelve a autorizar.' },
          { term: '4 · Pagar y ligar', def: '«Pagado» se habilita cuando el estado de cuenta muestra la salida y está su comprobante. Después se liga con su documento del ERP (X-D-26). Si Tesorería ya lo capturó en Kepler, el pago aparece en «Pagados» aunque nadie lo haya marcado en la Suite.' },
        ],
      },
      {
        // [PGP.13] El vocabulario que cambió al rediseñar, y lo que la pantalla TODAVÍA no hace.
        // Declararlo acá es lo que impide que alguien lea la pantalla como si ya lo hiciera.
        heading: 'El tope del día, y lo que falta construir',
        entries: [
          { term: 'Tope del día', def: 'Lo máximo que puede salir ese día. Lo fija Presupuestos a partir del ingreso esperado. ⚠️ Antes esta pantalla lo llamaba «presupuesto» y Presupuestos lo llama «capacidad»: es el MISMO valor con tres nombres, y por eso acá se dice «tope» en todos lados. Un día sin tope fijado no es un día con tope cero: se puede armar, pero no se puede autorizar.' },
          { term: 'Libre del tope', def: 'El tope menos lo ya comprometido. Es la cifra que la cola de días muestra a la derecha de cada día, SIEMPRE — antes mostraba lo comprometido cuando el día tenía pagos y lo libre cuando no, así que el día con más espacio se leía como el más apretado.' },
          { term: 'Por confirmar antes de programar', def: 'Facturas de sucursal anteriores al corte del 1 de octubre de 2026. Varias se pagaron desde Oficinas sin que la sucursal las aplicara, así que programarlas puede pagarlas dos veces. Se ven, no se agregan, hasta que Finanzas las revise. ⚠️ El grupo se arma por FECHA, no con una marca del ERP: es una aproximación conservadora, no un dictamen.' },
          { term: 'Quién autoriza (y qué falta)', def: 'Se autoriza PAGO POR PAGO, y lo hace quien tiene el permiso de autorizar. ⚠️ Debe ser alguien distinto de quien lo armó o preparó, y la Suite todavía NO lo impide: la confirmación dice quién lo armó. ⚠️ La decisión D2 —firma según el monto, hasta $100,000 Tesorería y arriba Dirección— está firmada pero NO está construida.' },
          { term: 'Kepler (X-D-26)', def: 'El pago se sigue capturando A MANO en el ERP. La escritura automática está apagada. Si la pantalla no lo dijera, quien captura dejaría de hacerlo creyendo que la Suite lo escribe.' },
          { term: 'Trae $X a favor sin aplicar', def: 'Ese acreedor tiene notas de crédito, devoluciones, bonificaciones o anticipos que Kepler todavía NO neteó contra ninguna factura. ⛔ No bloquea el pago —netear es una decisión de Finanzas con el proveedor, no una regla automática—, pero pagar la factura completa deja ese dinero ahí. Medido el 2026-10-26: $8,264,176 sin aplicar en 201 documentos, de los cuales $4,484,249 son de 54 acreedores a los que además les debemos. Varios quedarían en CERO: un proveedor debe $149,640 y trae $2,000,820 a favor. ⚠️ Es un PISO, no un dictamen: el casamiento del ERP sobre-cuenta lo aplicado, así que lo pendiente real puede ser mayor.' },
          { term: 'Qué SÍ se aplica solo', def: 'Las notas de crédito: 1,801 documentos por $110.6M, prácticamente todas neteadas por Kepler. Ese proceso funciona y la deuda que ves ya nace con el descuento hecho. Lo que se queda sin aplicar son los ANTICIPOS (58% aplicado) y las DEVOLUCIONES (40%): 6 de cada 10 devoluciones nunca se netearon contra una factura.' },
          { term: 'Se adelanta N días: cuesta $X', def: 'Lo que cuesta pagar una factura ANTES de su vencimiento: el dinero sale de la cuenta antes de tiempo. La regla es pagar lo más cerca posible del vencimiento. Medido el 2026-10-26 (Oficinas, 90 días, 8,835 pagos casados contra el vencimiento de su factura): el 17.9% del dinero —$29,714,126— sale antes de tiempo, 6 días antes en promedio, lo que cuesta unos $73,704 por trimestre. La mediana sí está bien: 1 día después del vencimiento. ⛔ No bloquea nada, y se calla cuando el descuento por pronto pago gana más de lo que cuesta adelantar: ahí adelantar es lo correcto. ⚠️ La tasa con la que se calcula (12% anual) es un SUPUESTO para comparar, no el costo real del dinero de Mega Dulces.' },
          { term: 'Lo que compone el importe', def: 'En Kepler, el total de la factura trae su subtotal, su IVA (16%) y, en los dulces, el IEPS (8% sobre el subtotal, por ser alimento de alta densidad calórica). Eso NO es un descuento: es la composición del documento. Lo que reduce lo que sale del banco son otras cuatro cosas: el pronto pago, el crédito a favor sin aplicar, lo que Kepler ya neteó, y no adelantar el pago.' },
        ],
      },
      {
        heading: 'El descuento por pronto pago',
        entries: [
          { term: 'Ahorra $X (Y %)', def: 'Lo que se dejaría de pagar si esa factura se liquida dentro de la ventana. El monto dice cuánto se gana; el porcentaje sirve para compararlo contra lo que cuesta adelantar el dinero.' },
          { term: 'Antes del <fecha>', def: 'La fecha límite estimada. ⚠️ Es OBSERVADA, no pactada: sale de los pagos a ese proveedor que de hecho obtuvieron descuento, no de una condición acordada. El acuerdo con el proveedor no existe como dato en ningún sistema. Es una guía defendible, no una promesa.' },
          { term: 'Por vencer', def: 'Le quedan cinco días o menos de ventana. Es un aviso para que no se pierda por olvido, no una regla de negocio.' },
          { term: 'Fuera de ventana', def: 'Se pasó la mediana de lo que históricamente funcionó con ese proveedor. ⚠️ NO quiere decir «perdido»: todavía se puede pedir, y tratarlo como perdido haría que nadie lo intente.' },
          { term: 'Sin medir', def: 'No hay observaciones suficientes de ese proveedor para estimar una ventana. ⚠️ No es lo mismo no saber que saber que no da descuento: por eso el renglón no muestra nada en vez de mostrar cero.' },
          { term: 'Ordenar por descuento', def: 'Cambia el orden de la lista: en vez de por fecha de pago, por fecha límite del descuento y, a igualdad, por lo que se gana. Es el orden que tenía la pantalla de Pronto pago, porque cada factura pierde el privilegio en su propio día y agruparlas esconde la que vence mañana.' },
          // [PGP.91] La captura vive en el desglose del pago («Descuento» en cada factura de mercancía).
          { term: 'Descuento al pagar', def: 'El que el proveedor concede en el momento de pagar (pronto pago, volumen u otro), capturado en el desglose del pago, factura por factura. Se transfiere el neto; lo que este pago cubre de la factura queda cubierto (neto + descuento) y no se vuelve a ofrecer (con «Agregar con otro importe» es sólo esa parte, no la factura completa); la nota de crédito la emite el proveedor después en Kepler. El % va sobre lo que este pago cubre de la factura, con IVA; los pesos se escriben con punto en los centavos (1,166.40). Al elegir «Pronto pago» se sugiere la tasa OBSERVADA de ese proveedor en los últimos 12 meses, no la pactada: hay que confirmarla con él. Ojo: si Kepler ya trae la nota de crédito de ese descuento, no se captura aquí: se descontaría dos veces. Sólo aplica a facturas de proveedor de mercancía, y sólo en un día sin autorizar.' },
        ],
      },
      {
        heading: 'Lo que ya no está acá, y dónde quedó',
        entries: [
          { term: 'Pronto pago (la pantalla)', def: 'Salió del menú en octubre de 2026. Lo que servía para decidir —cuánto se gana, hasta cuándo y en qué estado está la ventana— está en esta pantalla. Su otra mitad, los hallazgos de descuento ya perdido, llevaba 55 días sin producirse. La dirección sigue funcionando si la tenés guardada.' },
          { term: 'Programa de pagos', def: 'Salió del menú en octubre de 2026: era el Excel de Tesorería importado y su última carga fue del 8 de agosto. Lo que de verdad se pagó se consulta en «Pagos a proveedor», que sale del ERP y está al día. La dirección sigue funcionando si la tenés guardada.' },
          { term: 'Cuánto se debe', def: 'Esta pantalla muestra lo que se va a pagar. Para ver la deuda documento por documento, con sus pagos y notas aplicadas, está «Estado de cuenta acreedores»; para el cuadre contable, «Cuadre y deuda».' },
        ],
      },
      {
        heading: 'Lo que ya salió ese día',
        entries: [
          { term: 'Salió $X · N', def: 'Lo que el ERP registra que de verdad se pagó ese día, con cuántos pagos fueron. ⚠️ Es OTRO universo que lo de arriba: se suma por fecha, no se casa renglón por renglón con los pagos del calendario. Sirve para comparar totales, no para dar por cuadrado un pago.' },
          { term: 'Un día sin nada', def: 'Si el día ya pasó y no aparece ningún monto, es que no salió dinero ese día — un sábado, por ejemplo. El dato viene del ERP y se actualiza solo, así que el cero significa cero.' },
          { term: 'Sin medir', def: 'Aparece sólo si el espejo del ERP no trae fecha de corte. Entonces el cero no se puede leer: no se sabe si no hubo pagos o si el dato no se actualizó. Se avisa en vez de pintar un cero que nadie midió.' },
          { term: 'Antes lo traía un Excel', def: 'Hasta octubre de 2026 este contraste salía del libro de Tesorería, que alguien cargaba a mano: llevaba 77 días sin cargarse y, cuando estaba al día, registraba menos de la mitad (en agosto, 157 pagos contra los 530 del ERP). Ahora sale del ERP y no depende de que nadie lo cargue.' },
        ],
      },
    ],
  },
  // `[CGA-A.65]` La hoja de gastos de zona (el Excel «Formato de autorización de gastos», armado de Kepler).
  hoja_gastos_zona: {
    title: 'La hoja de gastos de zona',
    intro: 'La hoja de gastos diarios que antes se llenaba en Excel, armada sola con los pagos de Kepler. La zona la cierra, finanzas la aprueba y Caja General la paga con un solo retiro de CAOS. Sin aprobación no se paga.',
    groups: [
      {
        heading: 'Qué entra',
        entries: [
          { term: 'Hoja abierta', def: 'Los pagos que la zona hizo con el efectivo de su venta (Kepler X-D-26 contra su caja 0011) y que todavía no van en ninguna hoja. Se actualiza sola cuando Kepler registra un pago.' },
          { term: 'Qué no va', def: 'La nómina (se repone con su propio retiro), el apoyo a proveedores (Capitán de marca, bonos), las comisiones de ventas y los pagos de compras registradas en Kepler (referencia C-… o COMPRA …). Se ven abajo, con su motivo.' },
          { term: 'Pagados sin hoja', def: 'Lo que ya salió de Caja General del cajón, o ligado a un retiro sin hoja, también va abajo: ya está pagado y no entra a la hoja.' },
          { term: 'Proveedor o gasto', def: 'Lo dice la clave del beneficiario en Kepler: C… es un proveedor de contado (el pago queda aplicado a su compra y la mercancía entró con su orden de entrada); G… es un gasto (caja chica, combustible).' },
        ],
      },
      {
        heading: 'Cómo se paga',
        entries: [
          { term: 'Un solo movimiento', def: 'La hoja aprobada se paga de un clic con UN retiro de CAOS: todos sus pagos quedan ligados a él. La pantalla propone el retiro libre que cuadra con la hoja (no pasa de ella y el cajón pone menos de $500); lo confirma quien paga, que no puede ser quien la aprobó.' },
          { term: 'Retiro, cajón y depósito', def: 'De CAOS sale lo que la máquina da en billetes, el cajón pone el resto y se deposita el total de la hoja en la cuenta de reposición de la zona. Por excepción, la hoja entera se puede pagar con el cajón: se ve aparte.' },
          { term: 'Sin aprobación no se paga', def: 'Un pago que va en la hoja no se puede capturar suelto en Caja General, ni ligar a otro retiro: entra al libro sólo cuando su hoja se paga.' },
          { term: 'Folio HG', def: 'Si escribes el folio de la hoja (por ejemplo HG-12) en la referencia del retiro de CAOS, ese retiro se propone primero.' },
          { term: 'Depositada', def: 'El depósito se reconoce solo cuando uno o dos depósitos de esa cuenta, del día del retiro a siete días después, suman el total (± 50 centavos). Si hay más de una forma de llegar al total, lo liga una persona.' },
        ],
      },
    ],
  },
  // `[CSU.21]` Finanzas › Cortes/Sucursales. Lo lee quien revisa los cortes de caja de las tiendas.
  'cortes-sucursales': {
    title: 'Cortes de caja de las sucursales',
    intro: 'Cada renglón es un corte de caja de Kepler (cliente CONTADO): lo que vendió una caja en un turno, cuánto ya se cobró en Kepler, si el dinero cuadra y si ya llegó al banco o a Caja General. Para saber si cuadra hay tres testigos, y cada uno dice de dónde sale.',
    groups: [
      {
        heading: 'De dónde sale cada número',
        entries: [
          { term: 'Caja 3-407', def: 'La caja y el número de turno en Kepler: caja 3, turno 407. Es el mismo número que el cajero ve al abrir y cerrar su caja.' },
          { term: 'Esperado', def: 'Lo que Kepler dice que debe haber en la caja al cerrar, por forma de pago, ya restadas las devoluciones que se pagaron del cajón.' },
          { term: 'Declarado (cajero)', def: 'Lo que contó el cajero en su arqueo ciego de la Suite: el cajón al cerrar, más los retiros del turno, más los créditos y cheques que tiene en lugar de billetes.' },
          { term: 'Desglose (Kepler)', def: 'Los billetes, monedas y retiros que capturó Kepler al cerrar. En algunas cajas no cuenta los créditos y cheques: si el cajero los declaró, la pantalla los suma antes de comparar.' },
          { term: '= esperado', def: 'El corte salió igual a lo esperado porque Kepler registró como contado lo mismo que esperaba. No es una medición: para saber si cuadró, mira al cajero o al desglose.' },
        ],
      },
      {
        heading: 'Qué revisar',
        entries: [
          { term: 'Sin cuadrar', def: 'El corte no coincide con lo esperado, o el cajero (si no contó, el desglose de Kepler) se separa de lo esperado por 50 pesos o más. Debajo de 50 pesos es redondeo y se pinta en gris.' },
          { term: 'En plazo', def: 'Un corte cuyo depósito todavía no se captura en Kepler y tiene 5 días hábiles o menos, de lunes a viernes; es el mismo plazo de Bancos. Pasado ese plazo dice «sin capturar» y el saldo va en rojo.' },
          { term: 'Sin ligar', def: 'El cajero contó algo en esa caja ese día, pero su captura apunta a otro turno, o no había turno a esa hora. No se usa para el corte; se lista abajo, en «Contado fuera de un corte».' },
          { term: 'Contado fuera de un corte', def: 'Conteos de efectivo que no quedaron en ningún corte: constancias sin caja (fondo, depósito al banco, la venta del día anterior) y retiros o cierres sin turno. No suman ni restan a los cortes.' },
        ],
      },
      {
        // [CSU.31] Anexo FB: de la factura al banco.
        heading: '¿Llegó el dinero?',
        entries: [
          { term: 'Llegó', def: 'El depósito que Kepler aplicó al corte está en el estado de cuenta de su banco (lo casó la conciliación de Bancos) o tiene su entrada en Caja General. El testigo es el renglón del banco, no la cuenta que escribió Kepler.' },
          { term: 'Por saber', def: 'El depósito está en una cuenta cuyo estado de cuenta Bancos todavía no tiene completo para esa fecha: no lo tiene, o lo tiene sólo hasta ese mismo día (el último día del estado de cuenta suele venir incompleto). No es «no llegó»: se sabrá cuando Bancos cargue los días siguientes. La pantalla dice la cuenta y hasta qué día llega su estado de cuenta.' },
          { term: 'Sin conciliar', def: 'Bancos ya tiene el estado de cuenta de días después del depósito y la conciliación no lo casó, o es un depósito a caja sin su entrada en Caja General. Falta el testigo, no necesariamente el dinero: se revisa y se liga en Bancos.' },
          { term: 'Sin capturar en Kepler', def: 'Kepler todavía no le aplicó ningún depósito al corte. No quiere decir que falte el dinero: lo más común es que ya esté en el banco y falte que la tienda lo capture. Dice cuántos días hábiles tiene el corte; pasado el plazo se marca en ámbar.' },
          { term: 'Falta capturar', def: 'Kepler ya le aplicó una parte al corte y falta el resto. El monto es lo que falta aplicar en Kepler.' },
          { term: 'Venta sin forma de pago', def: 'El corte pasa lo que la caja registró cobrado, y es igual a los tickets del turno menos sus devoluciones: hubo tickets que se cerraron sin decir cómo se pagaron. Antes se veía como «Corte distinto». Cuenta dentro de «Sin cuadrar».' },
          { term: 'Mostrar', def: 'Lo que ve la lista. Cada opción lleva su número, el mismo que la cifra de arriba que la abre: tocar una cifra o un número de la frase es lo mismo que elegirlo aquí.' },
        ],
      },
    ],
  },
  // [CSU.32] Anexo FB: la pestaña «Facturas de contado» y el rastro de una factura.
  'facturas-contado': {
    title: 'Facturas de contado',
    intro: 'Cada factura de contado sale de un ticket de caja, y el dinero de ese ticket lo trae el corte de su turno. Aquí se ven las facturas por tipo, con sus notas de crédito, y si el dinero de su corte llegó al banco o a Caja General. Tocar una factura abre su rastro: factura → ticket → corte → depósitos → banco.',
    groups: [
      {
        heading: 'Qué entra',
        entries: [
          { term: 'TK Contado y Cont No Fiscal', def: 'Las facturas de Kepler U-D-5 («Factura TK Contado») y U-D-12 («Factura Cont No Fiscal»): las que salen de un ticket de caja. La factura global (U-D-6), las de Telemarketing (U-D-8) y las de crédito no salen de un ticket y no entran aquí.' },
          { term: 'Monto con impuestos', def: 'El importe de la factura en Kepler, con IVA e IEPS: lo que pagó el cliente.' },
          { term: 'Nota de crédito', def: 'La nota de crédito de Kepler ligada a la factura (U-A-21 fiscal, U-A-25 no fiscal), con su motivo. El neto es la factura menos sus notas. El corte ya la descuenta como devolución del turno.' },
          { term: 'Las facturas no suman a la venta', def: 'Una factura de contado es un ticket que ya está en la venta de su turno: sumarla aparte contaría dos veces el mismo dinero.' },
        ],
      },
      {
        heading: '¿Llegó su dinero?',
        entries: [
          { term: 'El estado es el de su corte', def: 'Kepler liga el depósito al corte, no al ticket ni a la factura. Por eso cada factura dice lo que pasó con el dinero de su corte: llegó, por saber, falta capturar, sin conciliar o sin capturar en Kepler (mismas palabras que en Cortes / Sucursales).' },
          { term: 'A dónde', def: 'La cuenta a la que Kepler aplicó los depósitos del corte. Si el corte se depositó en varias cuentas, dice cuántas: no se puede saber en cuál quedó una factura, y la pantalla no lo adivina.' },
          { term: 'Sin corte', def: 'La factura no tiene corte en este periodo: su ticket es de otro mes (su corte se ve en ese mes), de antes del 1-oct-2026 (no existía el corte de caja en Kepler), no hay corte de su turno, o dos cortes casan con su turno.' },
          { term: 'Rastro', def: 'Los cinco pasos de una factura hasta el banco: la factura y sus notas, el ticket de donde salió, el corte de su turno, los depósitos que Kepler aplicó a ese corte y dónde está cada uno (el renglón del estado de cuenta o la entrada de Caja General).' },
        ],
      },
    ],
  },

  // [CSU.42] Anexo TF: la pestaña «Tickets sin factura» y su conversión a factura no fiscal (UD1201, ADR-129).
  'tickets-sin-factura': {
    title: 'Tickets sin factura',
    // [CSU.45] Desde el 2026-12-07 se ven también los del día en curso: el límite es el corte cerrado, no 3 días.
    intro: 'Todo ticket de contado debe terminar en una factura. Aquí se ven, por día —el de hoy incluido—, los tickets que ninguna factura viva cubre (lo mismo que Kepler ofrece en «Docto previo» de Alta de factura directa), y se pueden convertir en factura no fiscal sin capturarlos uno por uno en cuanto su corte de caja está cerrado. En algunas sucursales también se ven los tickets de un cliente con nombre: la pestaña lo dice abajo de la lista de días.',
    groups: [
      {
        heading: 'Qué es cada ticket',
        entries: [
          { term: 'Se puede convertir', def: 'El ticket está sin factura, sus importes cuadran, Kepler registra el total pagado en efectivo y el ticket pertenece a un corte cerrado. Si es de un cliente con nombre, además su cliente tiene ficha en Kepler y su grupo dice su cuenta de ventas.' },
          { term: 'Ya facturado', def: 'Una factura viva ya lo cubre. Kepler puede seguir mostrándole saldo y estado abierto: es un saldo que no es real, y facturarlo otra vez lo facturaría dos veces. No se toca.' },
          { term: 'No cuadra', def: 'Sus renglones no suman su total, o Kepler dice que un renglón ya se facturó y ninguna factura lo cubre. Se revisa en Kepler, a mano.' },
          { term: 'Sin costo estándar', def: 'Se podría convertir, pero un producto no tiene costo estándar en la ficha de la sucursal en Kepler (o la sucursal no tiene su ficha). La factura no fiscal lleva el costo de cada producto, y la Suite no escribe uno inventado. El ticket dice qué producto es; se convierte en cuanto la ficha tenga su costo.' },
          { term: 'Corte por confirmar', def: 'Su corte de caja todavía no está cerrado en Kepler (lo normal en los tickets del día), o no se identificó uno solo. Se convierte en cuanto el corte cierra.' },
          { term: 'Del día en curso', def: 'Se pueden convertir en cuanto su corte cierra, sin esperar la factura global del día. Lo que se convierte ya no entra a esa global: Kepler no ofrece en «Docto previo» un ticket que una factura viva ya cubre.' },
          { term: 'Fecha posterior a hoy', def: 'Kepler le puso al ticket una fecha que todavía no llega. No se convierte: se revisa en Kepler.' },
          // [CSU.46] Los tickets de un cliente con nombre, sólo donde la sucursal los convierte.
          { term: 'A nombre de un cliente', def: 'Un ticket de un cliente registrado, no del cliente genérico de contado. Ninguna factura global lo toma, así que si nadie lo factura se queda sin factura. Se convierte igual que uno de contado, pero la factura no fiscal va a nombre del cliente, con el nombre de su ficha en Kepler, y su póliza a la cuenta de ventas de su grupo. Su escritura se habilita aparte, sucursal por sucursal: mientras no se habilita, lo convertido queda en cola, y ya habilitada sale un número fijo de facturas por día, del ticket más viejo al más nuevo. Se buscan con «cliente», su nombre, su clave o su RFC.' },
          { term: 'Cliente sin ficha', def: 'El cliente del ticket no está en el catálogo de clientes de la sucursal en Kepler, o está dos veces: no hay a nombre de quién facturar. El ticket dice qué cliente es. Se corrige el catálogo en Kepler.' },
          { term: 'Grupo sin cuenta', def: 'El grupo del cliente no dice en Kepler a qué cuenta de ventas va la póliza. El ticket dice qué grupo es. Se corrige el catálogo de grupos en Kepler.' },
        ],
      },
      {
        heading: 'La conversión',
        entries: [
          // [CSU.43] El acto ya no es confirmar el día entero: se marcan los tickets, se validan y se convierten.
          { term: 'Corte de caja', def: 'Elige un corte para marcar sus tickets. Antes de que Kepler emitiera UD2301, el grupo se identifica como cierre histórico de caja. La opción «Todos los tickets del día» muestra las causas sin activar la selección.' },
          { term: 'Marcar', def: 'Cada ticket convertible del corte activo lleva su casilla. «Marcar los N que se pueden convertir» marca sólo ese corte. Pide el permiso «Convertir tickets sin factura».' },
          { term: 'Validar', def: 'Revisa los marcados con lo que hay ahora, sin escribir nada: que sigan sin factura, que cuadren, que sus productos tengan costo estándar, que no estén ya en la conversión y, en uno de un cliente con nombre, que su cliente tenga ficha y su grupo, cuenta. Dice de cada uno si está listo o por qué no, y la póliza de los listos. Si cambias una marca, hay que volver a validar. Lee la réplica de Kepler: si alguien convirtió un ticket a mano hace un minuto, todavía puede salir listo, y al escribir la Suite lo detecta y no le escribe otra factura.' },
          { term: 'Convertir a factura contado no fiscal', def: 'Se enciende sólo con la validación de los marcados de ahora. Pone en cola los que pasaron (los demás no se mandan y lo dicen en su renglón), y la Suite escribe en Kepler una factura no fiscal (UD1201) por ticket, con la fecha y los importes del ticket, uno por uno y sin capturar nada.' },
          { term: 'Póliza', def: 'Cada factura lleva su póliza de diario en el mes del ticket: cargo al total con impuestos, abono al IVA, al IEPS y a la venta sin impuestos (en un ticket con nombre, a la cuenta de ventas de su grupo). Si el mes ya pasó, Contabilidad lo ve en «Pólizas escritas».' },
          { term: 'Estados', def: 'En cola: espera su turno; el renglón dice si espera a que se habilite su escritura o al tope de facturas del día. Escrita: Kepler ya la tiene (con su folio UD1201). No se escribió: Kepler la rechazó y dice por qué (por ejemplo, alguien la convirtió a mano antes). Espera el encendido: la escritura de esa sucursal está apagada (en un ticket con nombre, la de los tickets con nombre).' },
          { term: 'Dar de baja', def: 'Una factura que escribió la Suite se da de baja en Kepler, como cualquier otra: el ticket regresa a como estaba. Si el cliente de un ticket convertido pide su factura con CFDI, primero se da de baja su factura no fiscal: mientras esté viva, Kepler no ofrece el ticket en «Docto previo».' },
        ],
      },
    ],
  },

  // [CSU.GL.1] y [CSU.GL.4] Anexo TF §8i: la pestaña «Factura global» (D2, D3 y D4 firmadas el 2026-12-14).
  'factura-global': {
    title: 'Factura global',
    intro: 'Cada sucursal factura una vez al día, en un solo documento, los tickets de contado que nadie pidió facturar. Aquí se ve qué día falta, qué tickets deben entrar y, en las ya timbradas, si Kepler tomó lo que debía. La factura la hace Kepler; en las sucursales encendidas, Contabilidad se la pide desde aquí.',
    groups: [
      {
        heading: 'Qué tickets entran',
        entries: [
          { term: 'Deben entrar', def: 'Los tickets de contado del día cuya caja ya cerró y que ninguna otra factura viva cubre. Si una factura cubre sólo una parte del ticket, entra el resto.' },
          { term: 'Esperan su corte', def: 'Los de una caja que no ha cerrado. Entran en cuanto cierre; mientras, el total del día es «hasta ahora».' },
          { term: 'Ya con factura', def: 'Los que ya cubre otra factura. No entran en la global. Cada uno dice su motivo y sus documentos.' },
          { term: 'Tuvo devolución', def: 'Cuando se devuelve algo de un ticket de contado, todo o una parte, la caja primero convierte el ticket en factura y luego hace la devolución contra ella. Ese ticket ya tiene factura: en la global quedaría facturado dos veces.' },
          { term: 'Día de venta', def: 'La fecha del ticket, no la de la factura. La global se timbra al día siguiente, cuando todas las cajas cerraron; por eso el periodo termina ayer. En una sucursal que timbra por semana, el renglón es la semana entera y su panel la abre día por día.' },
        ],
      },
      {
        heading: 'Timbrarla desde aquí',
        entries: [
          { term: 'Timbrar global', def: 'Le pide a Kepler la factura del día con los tickets que deben entrar, ni uno más. Kepler la hace con su folio y su póliza, y la timbra ante el SAT. Pide el permiso «Timbrar la factura global». Se puede desde el día siguiente a la venta y hasta 2 días después, dentro del mismo mes. Antes de mandarla se vuelve a revisar el día: si algo cambió, no se pide y dice qué.' },
          { term: 'Timbrando', def: 'Ya se pidió y Kepler la está haciendo; un día con cientos de tickets tarda minutos. Puedes cerrar la pantalla. Si en una hora no se mandó, se cancela sola y no se timbra nada.' },
          { term: 'Por confirmar', def: 'Se mandó y Kepler no alcanzó a contestar: puede estar hecha o no. No se vuelve a pedir sola. «Buscar en Kepler» lo aclara. Sólo se puede descartar 15 minutos después y si Kepler dice que no la tiene.' },
          { term: 'Recién timbrada', def: 'Kepler ya contestó con su folio y la factura todavía viene en camino a la Suite.' },
          { term: 'Semana abierta', def: 'En una sucursal que timbra por semana, la global lleva de lunes a domingo, cortada al fin de mes. Mientras la semana no cierra se ve lo vendido hasta ayer, y no se timbra. Se timbra desde el lunes siguiente y hasta 2 días después de su cierre, aunque ya sea el mes siguiente.' },
        ],
      },
      {
        heading: 'Cómo quedó la timbrada',
        entries: [
          { term: 'Cuadra', def: 'La global tomó los tickets que debían entrar y ninguno más.' },
          { term: 'De más', def: 'Tickets que quedaron facturados dos veces: en la global y en su propia factura, o en dos globales. Casi siempre tuvieron una devolución.' },
          { term: 'De menos', def: 'Tickets que debían entrar y no están en ninguna factura. En Kepler caben en otra global; en «Tickets sin factura» se convierten en factura no fiscal, sin CFDI.' },
          { term: 'Difiere', def: 'El total de la factura no es lo que suman sus tickets de ese día. Puede traer tickets de otro día o que no son de contado. Hasta 1 peso, o 5 centavos por ticket, es el redondeo de impuestos de Kepler y no se marca.' },
          { term: 'Sin renglones', def: 'La factura ya existe en Kepler, pero sus renglones no han llegado a la Suite: no se sabe qué tickets lleva. No la timbres otra vez.' },
          { term: 'Sin XML', def: 'El CFDI de esa factura no ha llegado a la Suite: no se puede comparar su total ni abrir la factura desde aquí.' },
          { term: 'Lo que no se ve', def: 'Una devolución hecha sin decir de qué factura salió: Kepler no guarda la liga y aquí no aparece.' },
        ],
      },
    ],
  },

  // [NCC.R1] La pestaña «Devoluciones en la global» (FASE_NCC §3 y D3, firmadas el 2026-12-17).
  'devoluciones-en-global': {
    title: 'Devoluciones en la global',
    intro: 'Cuando la caja devuelve piezas de un ticket, primero lo convierte en factura y devuelve contra ella. Esa noche la factura global vuelve a facturar las piezas devueltas. Aquí está lo que cada global facturó así, para compensarlo con una nota de crédito en Kepler que cite su folio fiscal: una por mes o una por global, lo decide Contabilidad.',
    groups: [
      {
        heading: 'Qué falta y qué ya está',
        entries: [
          { term: 'Falta compensar', def: 'Ninguna nota de crédito vigente cita el folio fiscal de la global: es lo que lleva una nota nueva. Sólo cuenta lo devuelto: si la global además repitió el ticket, esa parte va aparte.' },
          { term: 'La nota no alcanza', def: 'Notas vigentes citan la global, pero juntas no cubren lo de más de las globales de esta lista que citan. Las notas y las globales que se citan entre sí se cuentan juntas: dos notas pueden completar una global, y una nota por mes cubre varias. Va aparte, con lo que les falta, y no entra en una nota nueva por todo su importe (se compensaría dos veces): esas notas se completan o se rehacen.' },
          { term: 'Compensada', def: 'Las notas de crédito vigentes que la citan, sumadas con las de las globales que comparten, cubren lo de más, con unos centavos de holgura por global. Una nota cancelada no cuenta.' },
          { term: 'Llevó más de lo vendido', def: 'Una global facturó ese renglón más veces de las que se vendió. Lo devuelto sí entra aquí; lo repetido no, y se revisa con Kepler.' },
          { term: 'CFDI cancelado', def: 'El único CFDI de la global que llegó a la Suite está cancelado en el SAT: una nota no puede citarlo. Va en su propia vista, no entra en la nota del mes, y se revisa en Factura global antes de compensar.' },
        ],
      },
      {
        heading: 'Para hacer la nota',
        entries: [
          { term: 'Por mes', def: 'Lo de más de las globales de una sucursal en un mes: es lo que lleva una sola nota si se hace una por mes, con su desglose por tasa y los folios fiscales que ya llegaron a la Suite. El de una global cuyo CFDI no ha llegado se toma de Kepler.' },
          { term: 'Por tasa', def: 'La base, el IEPS y el IVA salen del total con impuestos, como los calcula Kepler. Cada tasa se redondea aparte: si su suma difiere de la de los tickets, se dice.' },
          { term: 'Con impuestos', def: 'La parte del total de cada ticket que toca a las piezas devueltas, como la lleva el XML timbrado de la global.' },
        ],
      },
      {
        heading: 'Lo que no se ve',
        entries: [
          { term: 'Una nota recién hecha', def: 'Sale de «Falta compensar» cuando su CFDI llega a la Suite. Arriba dice hasta cuándo llegaron los comprobantes emitidos.' },
          { term: 'Fuera del periodo', def: 'Al entrar se ven los tres meses de calendario hasta hoy; se puede escoger otro rango de hasta 92 días. Una nota que cita comprobantes que no están en la lista lo dice: su total puede ir repartido.' },
          { term: 'La global repetida', def: 'Una global que llevó todos sus tickets dos veces se corrige aparte, con Contabilidad.' },
        ],
      },
    ],
  },

  // `[GP.A.5]` Crédito de clientes › Por autorizar. Lo lee Crédito y cobranza al decidir un pedido de
  // telemarketing. Cada cifra está medida en producción (anexo EA de GP, 19 al 23 de noviembre de 2026).
  /** `[PGP.253]` La cola del gasto aplicado en Kepler que todavía no se pagó. */
  'gastos-por-pagar': {
    title: 'Gastos por pagar — qué es esta cola',
    intro: 'Un gasto pasa por dos actos distintos en Kepler: primero se APLICA (queda registrado y el acreedor queda con saldo) y después se PAGA (sale el dinero). Esta lista trae los que se aplicaron y todavía no tienen pago. El vale de quien lo levantó ya cerró: lo que falta es de Tesorería.',
    groups: [
      {
        heading: 'Los dos actos',
        entries: [
          { term: 'Gasto aplicado', def: 'Kepler registró el gasto contra un acreedor. Es lo que cierra el vale en «Mis gastos» y lo que la pantalla llama folio de comprobación. No mueve el efectivo ni el banco.' },
          { term: 'Pago', def: 'El documento que salda el gasto y saca el dinero: de la caja de la sucursal o de una cuenta de banco. Mientras no exista, el gasto sigue en esta cola y no aparece en la reposición de Caja General.' },
        ],
      },
      {
        heading: 'Las columnas',
        entries: [
          { term: 'Esperando', def: 'Días desde que Kepler aplicó el gasto. Se marca en rojo cuando pasa de lo que suele tardar esa misma sucursal (su mediana, abajo en la tabla de ritmo), no contra un número inventado.' },
          { term: 'Importe con impuestos', def: 'El total del documento de Kepler, impuestos incluidos. Es lo que el acreedor espera recibir.' },
          { term: 'Quién lo puede pagar', def: 'Se decide con el historial del acreedor en esa sucursal, no por su nombre: si todos sus pagos salieron de la caja, es de caja; si alguno salió por banco, el pago se programa en el Calendario. Con menos de cinco pagos se dice «sin historial» en vez de adivinar.' },
          { term: 'De caja, falta encender', def: 'El gasto es de caja y la Suite sabría escribir su pago en Kepler, pero esa escritura nace apagada y la enciende Contabilidad. Hasta entonces el pago se teclea en Kepler como siempre.' },
        ],
      },
    ],
  },
  'por-autorizar': {
    title: 'Por autorizar — qué decide cada cosa',
    intro: 'Un pedido de telemarketing nace sin autorizar y el almacén no lo surte hasta que alguien lo autoriza. Esta lista trae los que esperan tu decisión, con lo que Kepler sabe del cliente y por qué el sistema no lo dejó pasar solo.',
    groups: [
      {
        heading: 'Las decisiones',
        entries: [
          { term: 'Autorizar', def: 'Pasa el pedido de «creado» a «autorizado» en Kepler, que es lo único que cambia: ni existencias, ni cartera, ni los renglones del pedido. A partir de ahí el almacén puede surtirlo. Queda registrado quién lo autorizó, cuándo y con qué números a la vista — eso Kepler no lo guarda.' },
          { term: 'Rechazar', def: 'No cancela el pedido: en Kepler sigue sin autorizar, igual que antes. Lo que cambia es que la Suite deja de pedirte la decisión y guarda tu motivo. Cancelarlo se sigue haciendo en Kepler.' },
          { term: 'Motivo', def: 'Obligatorio en toda decisión de una persona, y queda con tu nombre y la hora. Es lo que permite explicar después por qué se autorizó un pedido que excedía el límite.' },
          { term: 'Pasar a Dirección', def: 'Tampoco toca Kepler: el pedido sigue sin autorizar y sale de tu lista con tu motivo, a nombre de Dirección General. Se usa cuando la decisión no te toca a ti. Queda en «Ya decididos», que Dirección sí puede abrir; por ahora autorizarlo se sigue haciendo desde Crédito y cobranza o en Kepler.' },
          { term: 'Regresar a CREADO', def: 'Deshace una autorización que hizo la Suite: el pedido vuelve a «creado» en Kepler y vuelve a esperar decisión. Sólo aparece en los que autorizó la Suite y siguen sin surtirse; lo que se autorizó dentro de Kepler se deshace allá.' },
          { term: 'Rechazar varios de una vez', def: 'En cualquier lista puedes marcar pedidos y rechazarlos juntos con un solo motivo, que queda en cada uno con tu nombre. Es para limpiar los que ya nadie va a surtir. Autorizar no se puede en bloque: eso escribe en Kepler y se decide de uno en uno.' },
          { term: 'Ya decididos', def: 'Pedidos que ya decidiste y que Kepler todavía muestra sin autorizar (el ERP tarda unos minutos en reflejarse). No esperan nada; si hay que reconsiderar uno, se abre y se decide otra vez.' },
        ],
      },
      {
        heading: 'Los números del cliente',
        entries: [
          { term: 'Por cobrar en Kepler', def: 'El mismo número que ves en Kepler: la suma de lo que se le cargó al cliente, sin los tickets de contado, menos todo lo que ha abonado. Se verificó contra la pantalla de Kepler en los nueve clientes de una captura, al centavo.' },
          { term: 'Por qué Kepler cuenta de más', def: 'Cuando Kepler dice más que la cartera de la Suite, casi siempre son facturas hechas sobre un ticket ya cobrado: el ticket se cerró, pero a la factura nadie le aplicó el abono, así que Kepler la sigue contando. En la red hay unos 2.2 millones de pesos así, casi todos anteriores a junio.' },
          { term: 'Límite', def: 'El crédito que el cliente tiene capturado en Kepler para esa sucursal. «Sin límite» quiere decir que Kepler no tiene ninguno capturado, que no es lo mismo que cero: por eso esos pedidos no pasan solos y los decide una persona.' },
          { term: 'Otros pedidos sin facturar', def: 'Lo que el cliente ya tiene pedido y todavía no se le factura, de los últimos 30 días. Kepler no lo suma a lo que debe; la Suite sí lo pone a la vista, porque también compromete su crédito.' },
          { term: 'Cómo paga', def: 'De sus facturas ya pagadas: a cuántos días suele pagar, cuántas pagó dentro de su plazo y cuál fue su peor atraso. Es lo que separa a un cliente que se pasa del límite y paga, de uno que se pasa y no paga.' },
        ],
      },
      {
        heading: 'Por qué no pasó solo',
        entries: [
          { term: 'Excede', def: 'Lo que debe, más sus otros pedidos, más éste, no cabe en su límite. La frase dice por cuánto se pasa. Si se pasa seguido y paga bien, sale más barato subirle el límite en Kepler que autorizarlo a mano cada vez.' },
          { term: 'Vencido', def: 'Tiene facturas vencidas fuera del plazo de gracia. Los restos de centavos no cuentan: hay clientes que se ven morosos sólo por unos centavos de una factura vieja.' },
          { term: 'NO TOCAR', def: 'La marca de un cliente bloqueado. En Kepler no hay un campo para eso: la marca vive al principio del nombre del cliente y es por sucursal. A un cliente marcado no se le autoriza; si la marca ya no aplica, se quita en Kepler.' },
          { term: 'Ruta vecinal', def: 'El pedido lo capturó una ruta vecinal con el canal de telemarketing. No es un pedido de telemarketing ni pasa por esta bandeja: se lista aparte.' },
          { term: 'Viejo', def: 'Lleva más de dos días sin autorizarse. Medido en producción: un pedido de telemarketing se autoriza el mismo día o al siguiente; lo que sigue sin autorizar después es un uno por ciento que ya nadie va a surtir. Esos se listan aparte y no se autorizan solos.' },
          { term: 'Contado', def: 'Venta de contado: no usa crédito, así que las condiciones de límite y vencido no le aplican. Tiene su propia tarjeta arriba, «Pedidos de contado», que abre su lista; si no aparece, es que no hay ninguno esperando.' },
        ],
      },
      {
        heading: 'La autorización automática',
        entries: [
          { term: 'Qué autoriza sola', def: 'Sólo lo que cumple todas las condiciones: con límite, dentro de él, sin vencido fuera de gracia, sin la marca NO TOCAR, con datos recientes y en una sucursal encendida y con tope del día. Lo que no cumple una sola condición llega a esta bandeja con la condición que falló.' },
          { term: 'Encendida por sucursal', def: 'Se enciende sucursal por sucursal, y encendida quiere decir que puedes autorizar desde aquí. Mientras esté apagada en una, autorizar desde la Suite no está disponible ahí y se sigue haciendo en Kepler; rechazar sí queda registrado aquí.' },
          { term: 'Tope del día', def: 'Cuántos pedidos puede autorizar sola la regla en un día en esa sucursal. Sin tope no autoriza ninguno: encender el carril habilita la decisión a mano, no la automática. Arriba de la lista dice si hoy alguna sucursal autoriza sola; si ninguna lo hace, todos los pedidos esperan tu decisión aunque cumplan todo.' },
          { term: 'La regla propuesta', def: 'Los números con los que decide (gracia de días sobre el vencimiento, a cuántos días un pedido es viejo) son todavía una propuesta: Crédito y cobranza no los ha firmado. Mientras no estén firmados, la pantalla lo dice arriba de la lista.' },
        ],
      },
    ],
  },
  // [ICR.Z.K] Informe final del inventario total (agente K).
  'comercial-inventory-informe': {
    title: 'Informe de inventario físico total — cómo leerlo',
    intro: 'El informe dice cuánto cambió el valor del inventario al contarlo, de dónde salió cada diferencia y qué se hace con ella. Todo está a costo sin IVA; la venta, sin impuestos. Lo que el sistema no pudo medir dice «No medido» y por qué: nunca se pinta como cero.',
    groups: [
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Diferencia neta', def: 'Sobrantes menos faltantes, a costo sin IVA: cuánto subió o bajó el valor del inventario. Es lo que se ajusta en Kepler. Un faltante y un sobrante se compensan; por eso también está la bruta.' },
          { term: 'Diferencia bruta', def: 'Faltantes más sobrantes sin compensar, a costo sin IVA: cuánto estaba mal el registro. Una neta chica con una bruta grande quiere decir mucho desorden que se cancela.' },
          { term: '% de la venta', def: 'La diferencia neta contra el costo de lo que la sucursal vendió desde el inventario anterior. Si el costo no se pudo leer a tiempo, contra la venta sin impuestos, y lo dice: así sale más bajo.' },
          { term: 'Bruta explicada', def: 'La parte de la diferencia bruta cuya causa es merma conocida o un error administrativo. Lo que nadie explicó es merma desconocida.' },
          { term: 'Cobertura', def: 'Cuántas ubicaciones del mapa se recorrieron y cerraron. Sin el 100 % no se lleva a cero lo que no se encontró.' },
        ],
      },
      {
        heading: 'La merma',
        entries: [
          { term: 'Merma conocida', def: 'Pérdida con causa probada: caducado, dañado, robo comprobado, o lo contado en las ubicaciones de devoluciones, dañado y no vendible.' },
          { term: 'Merma desconocida', def: 'Diferencia que nadie pudo explicar. Se declara con nombre y monto y no se reparte entre robo y error sin evidencia.' },
          { term: 'Error administrativo', def: 'No es mercancía perdida: un documento sin capturar, una unidad o un costo equivocado, el negativo que traía Kepler. Se corrige en el papel.' },
        ],
      },
      {
        heading: 'Versión y firmas',
        entries: [
          { term: 'Versión firmada', def: 'La primera firma congela el informe. Si después cambia algo, se abre la versión siguiente diciendo qué cambió; la firmada queda como estaba.' },
          { term: 'Papeles que firman', def: 'Capitán del inventario, encargado de la sucursal como testigo, Prevención, Contraloría y Dirección General de enterado. Una persona firma un solo papel.' },
        ],
      },
    ],
  },
  // [ICR.13+13.O6.C3] El panel del supervisor del 13+13. Las definiciones siguen a
  // docs/IMPLEMENTACION/FASES/FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md §1–§3: si la regla cambia allá, cambia acá.
  'inventario-13-13': {
    title: 'Inventario 13+13 — cómo leer el panel',
    intro: 'El 13+13 se cuenta una sola vez, a ciegas. Lo dudoso lo recuenta otra persona, también a ciegas, y de cada contador se recuentan 13 renglones al azar. El panel dice qué detiene el acta y qué espera. No muestra el teórico ni las diferencias mientras se cuenta.',
    groups: [
      {
        heading: 'Lo que espera',
        entries: [
          { term: 'Sin tomar · tomada · hecha', def: 'Sin tomar: la tarea espera a alguien. Tomada: una persona la tiene en su teléfono. Hecha: ya se contó. Las tareas las reparte el sistema; el supervisor no las asigna.' },
          { term: 'Recuento dirigido', def: 'El total de un producto no coincidió con Kepler y lo cuenta otra persona, sin ver el primer conteo ni Kepler.' },
          { term: 'Tercer conteo', def: 'El primer conteo, el recuento y Kepler dieron tres números distintos. Lo cuenta un supervisor del folio que no haya visto el teórico de ese producto.' },
          { term: 'Búsqueda', def: 'Kepler dice que hay y nadie lo encontró. Otra persona lo busca; sólo pasa a cero si no aparece.' },
          { term: 'Muestra', def: 'De lo que contó cada persona se sortean 13 renglones y los recuenta gente de fuera. Con un error se sortean 13 más.' },
          { term: 'Recuento de escalados', def: 'La muestra de un contador salió con dos errores: se recuenta todo lo suyo que faltaba de revisar.' },
          { term: 'Recuento completo', def: 'El contador anotó tan pocos renglones que no alcanza para sortear una muestra: se recuenta todo lo suyo.' },
          { term: 'Recuento de anaquel', def: 'Un anaquel juntó dos errores y se recuenta completo.' },
          { term: 'Barrido', def: 'En uno de cada diez anaqueles cerrados, otra persona escanea todo lo que ve. Atrapa lo que estaba ahí y nadie anotó.' },
          { term: 'Tomada hace más de 15 minutos', def: 'Alguien tomó la tarea y no la ha terminado. «Soltar» la devuelve a la cola para que la tome otra persona.' },
        ],
      },
      {
        heading: 'El acta',
        entries: [
          { term: 'En el recuento de diferencias', def: 'Para firmar bastan dos: todos los anaqueles cerrados, y el recuento de diferencias terminado o cerrado. La exactitud se reporta y no frena la firma. Lo que no se resolvió pasa a Prevención.' },
          { term: 'Las cinco condiciones', def: 'El acta se firma sólo si se cumplen las cinco: todos los anaqueles cerrados; recuentos, búsquedas y terceros conteos resueltos; exactitud de 95 % o más; nadie escalado con recuento pendiente; y el barrido hecho.' },
          { term: 'NO MEDIDA', def: 'La condición todavía no se puede calcular; por ejemplo, la exactitud sin muestra revisada. No es «cumple» ni «falta», y el acta no cumple mientras una esté así.' },
          { term: 'Exactitud, límite inferior', def: 'De los renglones revisados en la muestra, la parte que coincidió al recontarlos. Se toma el extremo bajo de su intervalo: con pocos renglones revisados el número sale más bajo.' },
          { term: 'Conteo en pausa', def: 'Si 4 de los primeros 5 contadores salen escalados, se detiene 15 minutos el reparto de anaqueles para repasar los errores más frecuentes. Los recuentos siguen.' },
        ],
      },
      {
        heading: 'El teórico',
        entries: [
          { term: 'Ver el teórico de un producto', def: 'Lo que Kepler dice que hay de ese producto. Queda registrado quién lo vio, y esa persona ya no puede hacer su tercer conteo: lo hará otro supervisor.' },
          { term: 'El motor no está al día', def: 'El sistema todavía no termina de repartir lo capturado. Lo que el panel muestra puede estar incompleto; se actualiza solo cada minuto.' },
        ],
      },
    ],
  },
  // `[NE.3.4]` R2 El costo de nomina por sucursal y area. Lo leen Direccion y RH: palabra llana. Cada
  // definicion esta anclada a la cuenta real (`costoDeNomina` en libs/hr y `costo-nomina-formato`).
  'rh-costo-nomina': {
    title: 'Costo de nómina — cómo leer el tablero',
    intro: 'Cuánto cuesta la nómina desde 2026, por mes, sucursal y área. Cada importe se abre a las personas que lo forman, y cada persona a sus semanas de pago.',
    groups: [
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Costo', def: 'Percepciones más cuotas patronales. La nómina no lleva IVA. Es lo que le cuesta a la empresa, no el neto que recibe la persona.' },
          { term: 'Percepciones', def: 'Lo que NomiPAQ registra como percepción de la persona, antes de deducciones. El ISR y el IMSS del trabajador salen de ahí: no se suman aparte.' },
          { term: 'Cuotas patronales', def: 'Lo que la empresa paga encima del sueldo por cada persona, como las cuotas del IMSS a cargo de la empresa.' },
          { term: 'Mes', def: 'Por la fecha de pago. La nómina se paga por semana, así que un mes con cinco viernes de pago cuesta más que uno con cuatro.' },
          { term: 'Al día de corte', def: 'El último mes puede ir a medias: «al 11» bajo el mes dice que hay nómina hasta el día 11, y no se compara como un mes completo.' },
          { term: 'Personas', def: 'Se cuentan dentro de cada celda (un mes, una sucursal y un área). No se suman entre celdas: la misma persona aparece en varios meses.' },
        ],
      },
      {
        heading: 'De dónde sale la sucursal y el área',
        entries: [
          { term: 'Departamento del recibo', def: 'Cada semana, la persona cuenta en el departamento de su recibo timbrado de esa semana. Si cambió de departamento, cada semana va a donde estaba.' },
          { term: 'Departamento de hoy', def: 'Si esa semana no hubo recibo timbrado, se usa el departamento que la persona tiene hoy.' },
          { term: 'Asignación propuesta', def: 'RH lleva qué sucursal y qué área corresponde a cada departamento. Mientras RH no la confirme, es una propuesta y las cifras pueden moverse.' },
          { term: 'Sin área', def: 'Departamentos que sólo dicen la sucursal: esperan que RH diga a qué área van. No es cero: es dinero que todavía no tiene área.' },
          { term: 'Sin sucursal', def: 'Departamentos que dicen el área pero no la sucursal.' },
          { term: 'Sin asignar', def: 'Departamentos que no tienen sucursal ni área en la fecha del pago. Se muestran aparte y también cuentan en «Sin área» y «Sin sucursal».' },
        ],
      },
      {
        heading: 'Fuera del costo',
        entries: [
          { term: 'Subtotal', def: 'Un concepto que es la suma de otros, como «I.M.S.S. empresa». Sumarlo contaría dos veces el IMSS, por eso queda fuera.' },
          { term: 'Sin clasificar', def: 'Una cuota de la empresa que RH no ha dicho si es costo. Mientras no se clasifique, el costo está incompleto y la pantalla lo avisa arriba.' },
        ],
      },
    ],
  },
  // `[NE.4.1]` La cola del puente de nomina: la atiende RH (D6). Palabra llana; cada definicion esta
  // anclada a `nomina-cola-formato.ts` y a `HrNominaColaService`.
  'rh-nomina-sin-persona': {
    title: 'Nómina sin persona — qué es ligar',
    intro: 'Quién cobra en NomiPAQ y la Suite no sabe quién es. Mientras no se liga, su asistencia no se cruza con su nómina.',
    groups: [
      {
        heading: 'Por qué aparece',
        entries: [
          { term: 'Nadie se llama así en la Suite', def: 'Ninguna persona de la Suite tiene ese nombre. Puede estar escrito distinto (sin segundo apellido, con otro orden) o no estar dada de alta.' },
          { term: 'Varias personas se llaman así', def: 'Hay más de una persona con ese nombre y la Suite no sabe cuál es. Hay que elegir.' },
          { term: 'En la Suite está de baja', def: 'Sigue cobrando, pero en la Suite figura como baja. Se puede ligar igual; conviene revisar su baja.' },
          { term: 'Sólo coinciden apellidos y primer nombre', def: 'Hay una persona con los mismos apellidos y el mismo primer nombre, pero no con el nombre completo. Puede ser ella: decides tú.' },
          { term: 'Otra persona de la nómina se llama igual', def: 'Dos personas distintas de la nómina caen en la misma persona de la Suite. Sólo una puede ser ella: la Suite la muestra, pero no la marca.' },
        ],
      },
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Último pago', def: 'La fecha de su pago de nómina más reciente en los últimos 90 días.' },
          { term: 'Pagos en 90 días', def: 'Cuántas fechas de pago tuvo en los últimos 90 días. Quien cobra cada semana tiene 13 o 14.' },
          { term: 'Cobraron la última semana', def: 'Quienes cobraron en los 7 días que terminan con el último pago de nómina: son los que la nómina de esta semana necesita primero.' },
        ],
      },
      {
        heading: 'Ligar',
        entries: [
          { term: 'Ligar', def: 'Decir que ese código de nómina es esa persona de la Suite. Lo que la persona checa en el reloj se cruza desde entonces con su nómina, también lo de semanas anteriores.' },
          { term: 'La nota', def: 'Es la firma: por qué es esa persona (por ejemplo, la misma CURP en su expediente). Queda guardada con tu nombre y la fecha.' },
          { term: 'Corregir', def: 'Si se ligó a quien no era, se corrige desde «Ligadas» o «Por nombre». La liga anterior no se borra: queda guardada como corregida.' },
        ],
      },
      {
        heading: 'Por nombre',
        entries: [
          { term: 'Por nombre', def: 'Quienes se llaman igual en la nómina y en la Suite. La Suite los liga sola; guardar la liga la deja fija.' },
          { term: 'Sin guardar', def: 'Su nombre liga con una persona de la Suite, pero esa liga no está guardada. «Ligas sin guardar» las cuenta.' },
          { term: 'Guardar ligas', def: 'Guarda de una vez las ligas por nombre que faltan, con tu nombre y la fecha. Si después cambia un nombre en la nómina o en la Suite, la liga guardada sigue igual.' },
          { term: 'Guardada', def: 'La liga está guardada con la persona que dice su nombre. Si la guardó «Guardar ligas», su porqué dice «Mismo nombre en la nómina y en la Suite».' },
          { term: 'Guardada con otra persona', def: 'Su nombre liga con una persona, pero la liga guardada es con otra. Manda la guardada: «Guardar ligas» no la cambia; si está mal, se corrige.' },
        ],
      },
    ],
  },
  'rh-prenomina': {
    title: 'Prenómina contra NomiPAQ — cómo leerla',
    intro: 'Las incidencias que la Suite mandaría a NomiPAQ por lo que checó cada persona, contra las que RH tecleó en NomiPAQ esa semana. No manda nada: sirve para ver cuándo las dos ya dicen lo mismo.',
    groups: [
      {
        heading: 'Las cifras',
        entries: [
          { term: 'Coinciden', def: 'Incidencias tecleadas en NomiPAQ que la Suite también tiene, el mismo día y del mismo tipo.' },
          { term: 'Difieren', def: 'Personas con al menos una incidencia de un solo lado, o con una incidencia de la Suite que NomiPAQ no tiene.' },
          { term: 'Sin checador', def: 'Personas ligadas a la Suite que no checan en ningún reloj esa semana: la Suite no tiene sus días.' },
          { term: 'Sin persona en la Suite', def: 'Personas de NomiPAQ que la Suite no sabe quiénes son. Se ligan en «Nómina sin persona».' },
          { term: 'Cuadran', def: 'Personas en las que la Suite y NomiPAQ dicen lo mismo. Incluye a quien no tiene ninguna incidencia de ningún lado.' },
        ],
      },
      {
        heading: 'Los días',
        entries: [
          { term: 'En las dos', def: 'La incidencia está en NomiPAQ y en la Suite.' },
          { term: 'Sólo en la Suite', def: 'La Suite la mandaría y RH no la tecleó. Puede faltar en NomiPAQ, o la Suite puede estar mal.' },
          { term: 'Sólo en NomiPAQ', def: 'RH la tecleó y la Suite no la tiene.' },
          { term: 'Sin medir', def: 'De lo que sólo está en NomiPAQ, lo que cae en un día sin checadas en la Suite: es un hueco, no un desacuerdo.' },
          { term: 'Día sin checar', def: 'Un día de trabajo sin checadas ni justificante: la Suite lo cuenta como falta injustificada.' },
        ],
      },
      {
        heading: 'Lo que todavía no cierra',
        entries: [
          { term: 'Equivalencias sin confirmar', def: 'Qué incidencia de la Suite es cuál de NomiPAQ lo propuso la Suite. Hasta que RH lo confirme, una diferencia puede venir de ahí. Se confirman o se cambian en «Revisar equivalencias».' },
          { term: 'Cambiar una equivalencia', def: 'Una propuesta corregida cuenta desde el principio: las semanas pasadas se vuelven a comparar con la clave nueva. Una ya confirmada cambia desde hoy, y la anterior queda con su motivo.' },
          { term: 'La semana', def: 'NomiPAQ paga de sábado a viernes; la asistencia se cierra de jueves a miércoles. Aquí se compara de sábado a viernes.' },
        ],
      },
    ],
  },
};
