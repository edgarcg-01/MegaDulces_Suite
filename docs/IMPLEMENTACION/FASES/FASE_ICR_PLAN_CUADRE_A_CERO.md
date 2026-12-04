<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 64 KB, 689 líneas, 24 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 36 | 68 | 2 | Fase ICR — Inventario físico total trimestral con «cuadre a cero»: qué se busca, etapa por etapa |
| 69 | 80 | 1 | Por qué, en cinco datos |
| 81 | 96 | 1 | Las nueve etapas |
| 97 | 113 | 1 | Etapa 0 · Reglas madre |
| 114 | 134 | 2 | Etapa 1 · Planeación (4 a 2 semanas antes) |
| 135 | 155 | 2 | Etapa 2 · Preparación física (2 semanas a 1 día antes) |
| 156 | 173 | 1 | Etapa 3 · Corte (la hora cero) |
| 174 | 194 | 2 | Etapa 4 · Conteo |
| 195 | 213 | 2 | Etapa 5 · Cobertura y auditoría (antes de liberar a la cuadrilla) |
| 214 | 240 | 2 | Etapa 6 · Conciliación: cero diferencias sin explicar (mismo día o al siguiente) |
| 241 | 262 | 2 | Etapa 7 · Ajuste y cierre contable y fiscal (día +1 a +10) |
| 263 | 287 | 2 | Etapa 8 · Indicadores y lecciones (antes de 14 días, y cada trimestre) |
| 288 | 303 | 1 | 9. Errores típicos y la etapa que los previene |
| 304 | 317 | 1 | 10. Lo que no tiene evidencia (y cómo se va a medir) |
| 318 | 328 | 1 | 11. Cómo se va a expandir este plan |
| 329 | 370 | 3 | 12. Cómo se construye: Claude de PM, agentes de desarrollo |
| 371 | 420 | 4 | 13. Cómo se evalúa una interfaz de esta fase |
| 421 | 483 | 8 | 14. Capa 2 · Desarrollo, etapa por etapa |
| 484 | 514 | 3 | 15. Dos principios que atraviesan todo el trabajo |
| 515 | 542 | 3 | 16. Capa 3 · Usuarios e interfaces (resumen y decisiones del PM) |
| 543 | 577 | 5 | 17. Capa 4 · Diseño por usuario (resumen y decisiones del PM) |
| 578 | 667 | 11 | 18. Las preguntas de Edgar del 2026-12-01, y dónde se resuelven |
| 668 | 716 | 3 | 19. Cuántos supervisores y qué hacen (Edgar, 2026-12-01) |
| 717 | 725 | 2 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# Fase ICR — Inventario físico total trimestral con «cuadre a cero»: qué se busca, etapa por etapa

> **Qué es este documento.** El plan de **qué se busca en cada etapa** de un inventario físico total
> con cuadre a cero, de las reglas madre a los indicadores. Es la **primera capa** de un plan que se
> va a expandir tres veces (§11): (2) las capas de desarrollo de cada etapa, (3) los usuarios y las
> interfaces que cada etapa necesita, y (4) el diseño de interfaz según el usuario.
>
> **De dónde sale cada cosa.**
> - **[I]**: la [investigación](FASE_ICR_ANEXO_INVESTIGACION_CUADRE_A_CERO_2026-12-01.md), con fuentes públicas (GAO-02-447G, ISA/NIA 501, LISR/CFF/LIVA/RLISR, NIF C-4, estudios académicos, firmas de conteo).
> - **[A1]…[A9]**: el [análisis de línea base](FASE_ICR_ANEXO_ANALISIS_LINEA_BASE_2026-12-01.md), generado contra prod en sólo lectura por [`analisis-cuadre-a-cero.js`](../../../database/scripts/icr/analisis-cuadre-a-cero.js).
> - **[A10]**: la medición del evento, que todavía no existe.
> - **[R]**: recomendación propia, sin fuente directa.
> - Una cifra sin corchete **no existe**: se escribe **NO MEDIDO**.
>
> Reemplaza a [`FASE_ICR_INVENTARIO_POR_RECORRIDO`](FASE_ICR_INVENTARIO_POR_RECORRIDO.md), que queda
> como historia. Pedido por Edgar el 2026-12-01: *«necesito primero un plan de lo que se busca etapa
> por etapa»*.

```
OBJETIVO: que cada tienda cierre su inventario físico total trimestral con «cuadre a cero» —la
          existencia queda en lo contado y nada no contado conserva saldo—, sin borrar mercancía
          real y con cada peso de diferencia explicado o declarado.
MÉTRICA:  Inventarios totales cerrados en la Suite con cuadre a cero — HOY: 0 de 14 folios
          (12 cancelados, 2 abiertos, 0 reconciliados) [A6] → META: 1 en la piloto, luego las 8
          tiendas. Fechas: <por fijar — Edgar>.
ÁREA:      Comercial (Operaciones de tienda) + Contraloría/Fiscal
DUEÑO:     Claude como PM, por delegación de Edgar (2026-12-01) · Edgar suelta a prod
CIERRE:    piloto con cuadre a cero en Yurécuaro el domingo 28-feb-2027 (trimestral de febrero)
ESTADO:    🔨 · capa 1 (qué se busca) escrita · capas 2–4 ⬜
```

---

## Por qué, en cinco datos

| # | Dato | Medición |
|---|---|---|
| 1 | **Ya se hace un trimestral, pero en Kepler, y cuadra poco**: en septiembre, entre **23.3 % y 61.1 %** de los productos contados no llevaron ajuste. La referencia publicada es 95–98 % | [A1] · [I: GAO] |
| 2 | ⭐ **Lo no contado conserva su saldo y casi todo es fantasma**: después del último inventario, **48–550 productos por tienda** no se contaron y siguen en positivo; **77–95 %** no se ha vendido desde entonces, contra **10–23 %** de lo que sí se contó (control) | [A3] |
| 3 | **Hay 191–794 productos en negativo por tienda** | [A2] |
| 4 | ⛔ **El valor de las diferencias de Kepler no es confiable**: un producto de 60 g quedó valuado a $949.25 la pieza (costo de caja) | [A1b] |
| 5 | **La Suite nunca terminó un inventario**: 14 folios, 0 reconciliados | [A6] |

---

## Las nueve etapas

| Etapa | Qué se busca | Cuándo |
|---|---|---|
| **0 · Reglas madre** | Que todos cuenten con las mismas reglas | Se fijan una vez |
| **1 · Planeación** | Que el día del conteo no haya improvisación | T-4 a T-2 semanas |
| **2 · Preparación física** | Que lo que se va a contar esté ordenado, separado y sin pendientes | T-2 semanas a T-1 día |
| **3 · Corte** | Saber exactamente qué cifra se compara y qué movimientos quedan fuera | El día, hora cero |
| **4 · Conteo** | Contar todo lo que existe, una sola vez, sin ver el teórico | El día |
| **5 · Cobertura y auditoría** | **Probar que no se saltó nada** antes de aplicar el cero | El día, antes de liberar a la cuadrilla |
| **6 · Conciliación** | Que cada diferencia tenga su causa | Mismo día o el siguiente |
| **7 · Ajuste y cierre** | Que el resultado quede en el ERP, en la contabilidad y defendible ante el SAT | Día +1 a +10 |
| **8 · Indicadores y lecciones** | Saber si mejoró, y por qué | Antes de 14 días, y cada trimestre |

---

## Etapa 0 · Reglas madre

**Qué se busca:** que el método esté fijado **antes** de cualquier conteo, y que nadie lo reinterprete el día del evento.

| Regla | Qué dice | Por qué |
|---|---|---|
| **Cuadre a cero** | La existencia final es exactamente lo contado. Lo no contado queda en **0**. Un negativo no encontrado pasa a **0**. El ajuste es absoluto | Definición de Edgar (2026-12-01). Dato 2 y dato 3 [A3, A2] |
| **La cobertura es el control principal** | El cero no se aplica sin probar que se recorrieron **todas** las ubicaciones | Con cuadre a cero, un rack saltado **borra mercancía real** [R]; ante el SAT, un faltante se presume venta (LIVA arts. 8 y 11; CFF art. 59 fr. V) [I] |
| **Separación de funciones** | Quien custodia la mercancía no cuenta, no captura el ajuste y no lo aprueba | El control más fuerte del GAO [I] |
| **No se ajusta antes de investigar** | Primero recuentos e investigación, después el ajuste | GAO, textual [I] |
| **Cero diferencias sin explicar** | Cada peso tiene una causa. Lo que no se explica se declara como **merma desconocida**; nunca se fuerza | Conciliación bancaria; un ajuste sin causa es señal de fraude [I] |
| **Neta y bruta, juntas** | Se publican la diferencia neta y la bruta | Un faltante y un sobrante se cancelan y esconden errores [I] |

**Terminada cuando:** las seis reglas están escritas en el instructivo y firmadas por Edgar. La primera ya la firmó (2026-12-01).

---

## Etapa 1 · Planeación (4 a 2 semanas antes)

**Qué se busca:** que el día del conteo **no haya ninguna decisión pendiente**: quién, cuándo, dónde, cuántos y con qué reglas.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Un responsable único del evento** | Un coordinador para la red y un capitán por evento, de **otra** sucursal u oficina | [I: GAO] |
| **Fecha con la tienda cerrada** | **Domingo**: en 90 días hubo 5 documentos de venta en domingo, contra 1,825–5,053 los otros días | [A8] |
| **Instructivo escrito** | Método, corte, roles, unidades, tolerancias, causas, qué no se cuenta. Se revisa cada 1–2 años | [I: GAO, NIA 501 A4] |
| **Mapa de la tienda** | Cada mueble, rack y nivel con número único: **tienda, bodega, andén, zonas de dañado, devolución y consignación, y camionetas de ruta**. Se corrigen ubicaciones duplicadas. El capitán **cuenta las ubicaciones físicas** para tener contra qué comparar el mapa | [I: Rally House, RGIS] · hoy sólo 2 de 8 tiendas tienen ubicaciones dadas de alta [A5] |
| **Cuadrilla dimensionada con el ritmo propio** | No hay estándar público confiable: el ritmo se mide en la piloto | [I] · ritmo propio **NO MEDIDO** (27 capturas en el arranque [A7]) |
| **Roles** | Coordinador, capitán, supervisor (**1 por cada 8 contadores**), contadores, recuento, mesa de control, encargado (sólo atestigua), Contraloría | [I: GAO] |
| **Equipo de recuento dimensionado** | Por el tamaño esperado de la lista de «pasan a cero»: **48–550 productos por tienda** | [A3] |
| **Tolerancias** | Clase A: investigar **todo** (281–811 productos por tienda). B y C: doble llave (%, pesos o unidades) | [A9] · [I: 4 de 6 sitios del GAO investigaban todo] |
| **Varias tiendas: una tras otra** | Piloto primero; corregir el instructivo; luego las demás. Contadores de otras sucursales | [R] |
| **Convenio con un banco de alimentos** | Para caduco y dañado: evita avisar al SAT caso por caso | RLISR art. 109 [I] |

**Terminada cuando:** fecha, capitán, cuadrilla, mapa aprobado y tolerancias firmadas; instructivo entregado a la cuadrilla.

---

## Etapa 2 · Preparación física (2 semanas a 1 día antes)

**Qué se busca:** que **lo que se va a contar esté ordenado, separado y sin pendientes**, para que el día del conteo sólo se cuente.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Etiquetas en cada ubicación** | Se ponen sólo con el mapa aprobado; después no se mueve ningún mueble | [I] |
| **Orden** | Juntar cajas abiertas del mismo producto; frente uniforme | [I] |
| **Separar lo que no es venta normal** | Dañado, caduco, devoluciones, consignación, mercancía de terceros y lo facturado sin entregar, cada uno en su ubicación del mapa y con letrero | [I: GAO, NIA 501] |
| ⭐ **Pre-conteo de cajas cerradas** | Unos días antes se cuentan y se **sellan** con la cantidad escrita en la cinta. Si el sello está roto el día del conteo, se recuenta | [I: AccountingTools, SURA] |
| **Lento movimiento y obsoleto** | Se pre-cuenta el día anterior | [I] |
| **Tabla de presentaciones verificada** | Caja, display y pieza con su factor, **verificado abriendo una caja por familia** | [I] · ⚠️ La regla «diferencia múltiplo del empaque = error de unidad» **no tiene señal** en nuestros datos [A4]: la tabla se verifica en el anaquel, no se deduce |
| **Dulce a granel** | Báscula; peso promedio con muestra de 50–100 piezas, sin el envase | [I: Mettler Toledo, proveedor] |
| **Promociones armadas** | Se desarman antes, o se convierten en el sistema | [R] |
| **Saneamiento de registros** | Revisar los negativos (191–794 por tienda) y capturar recepciones, traspasos y devoluciones pendientes **antes** del conteo | [A2] · [I: GAO] |
| **Congelar traspasos** | Desde 1–2 días antes, desde y hacia la tienda | [R] |

**Terminada cuando:** ubicaciones etiquetadas = mapa = cuenta física; preconteos firmados; zonas especiales separadas; negativos revisados; traspasos congelados.

---

## Etapa 3 · Corte (la hora cero)

**Qué se busca:** saber **exactamente contra qué cifra** se compara lo contado y **qué movimientos quedan fuera**, para que ningún documento se cuente dos veces ni se pierda.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Hora de corte** | Fija, con la tienda cerrada | [I] |
| **Último y primer folio** | Por tipo de documento (venta, recepción, traspaso de salida y de entrada, devolución): el último antes del corte y el primero después | [I: AccountingTools, NIA 501] |
| **Recepciones** | Lo recibido antes, sellado «antes del inventario». Lo que llega después se aparta **sin abrir** como «después del inventario» | [I] |
| **Embarques** | Lo que no salió sigue en inventario; lo surtido sin facturar se lista por documento | [I] |
| **Tránsito entre tiendas** | No cuenta en ninguna de las dos hasta que se recibe; se lista por folio | [I: modelo retail] |
| **Foto del teórico** | Se congela **en el corte**, con **todos** los productos con existencia distinta de cero, **negativos incluidos** | [I: SAP] · [A2] |
| **Tienda y bodega** | Nada se mueve entre ellas hasta que las dos estén contadas | [I] |

**Terminada cuando:** acta de inicio firmada con la hora, los folios de corte y la foto del teórico guardada.

---

## Etapa 4 · Conteo

**Qué se busca:** **contar todo lo que existe, una sola vez, sin ver el teórico**, dejando dicho dónde estaba cada cosa y quién la contó.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Por ubicación, en recorrido** | Rack por rack siguiendo el mapa; cada ubicación tiene un solo dueño a la vez | [I: GAO, 9 de 12 sitios] |
| **Ciego** | El contador nunca ve el teórico | [I: GAO, 10 de 12 sitios] |
| **Cada ubicación se cierra, aunque esté vacía** | El vacío se captura como **0 a propósito**; no capturar no es lo mismo que cero | [I: PICS] |
| **Se escanea el producto que se tiene en la mano** | Nunca se elige de una lista ni se toma de la etiqueta del anaquel | [I] |
| **Se anota lo que se ve** | «3 cajas + 2 displays + 7 piezas», y el sistema convierte con el factor verificado | [R] |
| **Caja abierta, por pieza** | Un exhibidor con varios productos se cuenta producto por producto | [I] |
| **Productos parecidos** | Al anotar se confirma sabor y tamaño, no sólo la marca | [I: guía MX] |
| **Bandera física** | Tarjeta de color en el rack: contado o auditado | [I] |
| **Segundo conteo** | Por otra persona, ciego. ¿Todo, o sólo lo dirigido (lista de «pasan a cero», sobrantes y muestra)? **Se decide con el dato de la piloto** | [I] · **NO MEDIDO**: ningún folio tiene segunda vuelta [A6] |
| **Supervisión** | 1 supervisor por cada 8 contadores; ve qué ubicación tiene cada quien y desde hace cuánto | [I: GAO] |

**Terminada cuando:** todas las ubicaciones del mapa tienen captura o están cerradas como vacías, en cada vuelta que se haya decidido.

---

## Etapa 5 · Cobertura y auditoría (antes de liberar a la cuadrilla)

**Qué se busca:** **probar que no se saltó nada** antes de aplicar el cero. Con cuadre a cero, ésta es la etapa que más importa.

| Control | Detalle | Fuente |
|---|---|---|
| **100 % de ubicaciones cerradas** | Contra el mapa: ninguna abierta | [I: GAO, PICS] |
| ⭐ **Lista de «pasan a cero»** | Todo producto con existencia en la foto y sin captura (o capturado en 0) se **recuenta por otro equipo en todas sus ubicaciones posibles** antes de borrarlo. Se espera del orden de **48–550 por tienda** | [I: PICS, «la bandera roja más útil»] · [A3] |
| **Cómo se prioriza esa lista** | **Primero lo que SÍ se vendió** desde el último conteo, y después por valor: haberse vendido prueba que la mercancía existía, así que es lo que más probablemente estaba en un lugar saltado. Lo que no se vende desde entonces (77–95 % de lo no contado, contra 10–23 % de control) es lo más probablemente fantasma y va al final. *Corregido el 2026-12-01 por la observación ICR.UI.5 de la capa 4: el orden anterior era el inverso de lo que protege* | [A3] · capa 4 |
| **Lista de sobrantes** | Lo encontrado que el sistema no tenía o tenía en negativo. Es el espejo de la anterior | [R] |
| **Muestra en dos sentidos** | Del anaquel a la captura (lo físico quedó capturado) y de la captura al anaquel (lo capturado existe). Mitad al azar y mitad dirigida (clase A, familias parecidas, granel) | [I: NIA 501 A7] |
| **La zona que falla la muestra se recuenta entera** | Por otro equipo | [I: práctica de firmas] |
| **Reconteo rápido** | En menos de 8 horas; si la diferencia sigue grande, se cuenta el producto en **todas** sus ubicaciones | [I: GAO] |
| **Lo que está fuera del recorrido** | Tránsito, mercancía en manos de terceros y camionetas de ruta, declarados antes del cero | [I] |

**Terminada cuando:** las cinco condiciones —cobertura 100 %, «pasan a cero» recontados, sobrantes revisados, fuera de recorrido declarado y la muestra por zona aprobada (§17)— están cumplidas y el **acta de cobertura** está firmada. **Sin acta, el cero no se aplica.**

---

## Etapa 6 · Conciliación: cero diferencias sin explicar (mismo día o al siguiente)

**Qué se busca:** que **cada diferencia tenga una causa**, y que lo que no la tenga quede declarado.

**La ecuación, por producto:** inventario inicial + entradas − salidas = teórico, comparado contra lo físico [I].

**Orden de investigación** (de lo barato a lo caro) [I: AccountingTools] [R]:

1. **Recuento** por otra persona.
2. **Corte**: un documento del lado equivocado de la hora.
3. **Producto parecido**: faltante de uno y sobrante de otro de la misma familia → una reclasificación, no dos ajustes.
4. **Mal ubicado**: otra ubicación u otra tienda → traspaso, no merma.
5. **Unidad o costo**: contra la tabla verificada en la etapa 2. ⚠️ El múltiplo del empaque **no** sirve como pista en nuestros datos [A4].
6. **Captura**: dígitos cambiados, renglón doble.
7. **Merma conocida** no registrada (caducidad, daño).
8. Lo que queda es **merma desconocida**, declarada con nombre y monto.

| Regla | Detalle | Fuente |
|---|---|---|
| **Código de causa obligatorio** | De un catálogo cerrado (un sitio del GAO usaba 22) | [I: GAO] |
| **Investigación en 24 horas** | El mismo día o al siguiente | [I: GAO] |
| ⛔ **Documento previo al corte que aparece después** | **No mueve la existencia**: la mercancía ya está en lo contado. Sólo cambia la causa de la diferencia | [R] |

**Terminada cuando:** cada renglón con diferencia tiene causa y evidencia, y la suma de las causas más la merma desconocida declarada es igual a la diferencia bruta.

---

## Etapa 7 · Ajuste y cierre contable y fiscal (día +1 a +10)

**Qué se busca:** que el resultado **quede en el ERP y en la contabilidad**, aprobado por quien no contó, y **defendible ante el SAT**.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Aprobación escalonada por monto** | Aprueba quien no contó; captura un tercero; actas de inicio y de cierre firmadas | [I: GAO] |
| **El inventario termina con el último ajuste**, no con el último conteo | | [I: guía MX] |
| **Ajuste contra la foto del corte** | Se calcula `conteo − foto` y se aplica como diferencia: el efecto es el cero al corte, sin borrar lo vendido después | [R] |
| ⛔ **Valuación con costo coherente** | A costo, **sin IVA** y dicho; sólo con un costo cuya unidad coincide con la cantidad. Lo que no tenga costo coherente se declara | [I: NIF C-4] · [A1b] |
| **Un ajuste aprobado no se edita** | Se corrige con un contraajuste ligado | [R] |
| **Contabilidad** | Toda pérdida va a costo de ventas del periodo; valuación al menor entre costo y valor neto de realización | [I: NIF C-4] |
| **Riesgo fiscal del faltante** | Se presume venta (LIVA arts. 8 y 11) e ingreso (CFF art. 59 fr. V); si lo omitido pasa del 3 % del costo del inventario, el SAT puede estimar la utilidad (CFF art. 55 fr. III c) | [I] |
| **Robo** | Acta ante el Ministerio Público (LISR art. 25 fr. V y art. 37) | [I] |
| **Caduco o dañado** | Donación primero, con aviso (RLISR art. 108); destrucción con aviso de 30 días (art. 107); o el convenio (art. 109) | [I] |
| **Obligación legal** | Un inventario físico **total** al año, al cierre (LISR art. 76 fr. IV; RLISR art. 110). El trimestral del 4.º trimestre puede serlo, con roll-forward al 31-dic | [I] |
| **Evidencia** | Instructivo, actas, capturas, bitácora del corte, reporte de diferencias, reconteos y aprobaciones. Se conservan 5 años (CFF art. 30) | [I] |

**Terminada cuando:** ajuste aprobado y con **acuse de Kepler**; póliza entregada a Contabilidad; expediente fiscal completo.

---

## Etapa 8 · Indicadores y lecciones (antes de 14 días, y cada trimestre)

**Qué se busca:** saber **si el inventario mejoró el registro, y por qué**, con números generados por el sistema y comparados contra la línea base.

| Indicador | Cómo se mide | Línea base hoy | Fuente de la medición |
|---|---|---|---|
| **Cobertura** | Ubicaciones cerradas / ubicaciones del mapa | Debe ser 100 %; sin mapa en 6 de 8 tiendas | [A5] → [A10] |
| **Exactitud por renglón** | Productos sin diferencia / productos contados; también por clase ABC | **23.3–61.1 %** (sept.) | [A1] → [A10] |
| **No contados con existencia después del inventario** | Productos con existencia que no se contaron | **48–550 por tienda**; debe ser **0** con cuadre a cero | [A3] |
| **Negativos** | Productos con existencia negativa | **191–794 por tienda**; debe ser 0 al cerrar | [A2] |
| **Pasan a cero y sobrantes** | Cuántos, cuánto valen y qué % confirmó el recuento | NO MEDIDO | [A10] |
| **Diferencia bruta y neta** | A costo coherente, % del inventario | **No confiable hoy** | [A1b] → [A10] |
| **% de la diferencia bruta explicada** | Explicada por causa / bruta | NO MEDIDO | [A10] |
| **Merma conocida y desconocida** | Por separado | NO MEDIDO; referencia 1.6 % de la venta (ANTAD, NRF) | [I] → [A10] |
| **Faltante sin explicar / costo del inventario** | Contra el 3 % del CFF art. 55 | NO MEDIDO | [A10] |
| **Ritmo** | Renglones por hora-persona | NO MEDIDO (27 capturas) | [A7] → [A10] |
| **Tiempo del corte al ajuste** | Horas | NO MEDIDO | [A10] |
| **Renglones que cambian entre vueltas** | % — decide si el segundo conteo es total o dirigido | NO MEDIDO | [A10] |

**Lecciones:** reunión con la lista de diferencias por causa y cambios al instructivo antes de la siguiente tienda [R].

**Terminada cuando:** el análisis del evento está corrido y publicado contra la línea base, y las acciones de la reunión tienen dueño.

---

## 9. Errores típicos y la etapa que los previene

| Error | Lo previene | Etapa |
|---|---|---|
| ⛔ **Rack saltado, que con cuadre a cero borra mercancía real** | Mapa + cuenta física + 100 % cerrado + lista de «pasan a cero» recontada | 1, 4, 5 |
| Doble conteo | Ubicación con dueño único + nada se mueve entre tienda y bodega | 3, 4 |
| Caja contada como pieza | Tabla de presentaciones **verificada** + se anota lo que se ve | 2, 4 |
| Sabor o tamaño cruzado | Escanear lo que se tiene en la mano + reclasificar pares | 4, 6 |
| Documento del otro lado del corte | Folios antes y después + lo recibido tarde se aparta sin abrir | 3 |
| Contar lo que no es nuestro | Separado y con letrero antes del conteo | 2 |
| Valor de la diferencia falso | Costo coherente con la unidad [A1b] | 7 |
| Ajustar sin investigar | No se ajusta hasta terminar + código de causa obligatorio | 0, 6 |
| Quien contó, aprueba | Separación de funciones | 0, 7 |

---

## 10. Lo que no tiene evidencia (y cómo se va a medir)

| Hueco | Cómo se cierra |
|---|---|
| Ritmo de conteo propio | [A10] en la piloto |
| Si el segundo conteo debe ser total | [A10]: % de renglones que cambian entre vueltas |
| Cuántas ubicaciones físicas tiene cada tienda | Cuenta física del capitán (etapa 1) |
| Cuántos costos vienen en otra unidad | Nueva consulta del análisis |
| Umbrales de auditoría de las firmas de conteo | No los publican [I]; se fijan con el dato de la piloto |
| Cómo cuentan las cadenas mexicanas | Información interna; no se encontró [I] |
| Merma de ANTAD posterior a 2018 | No se encontró [I] |

---

## 11. Cómo se va a expandir este plan

| Capa | Qué agrega a cada etapa | Estado |
|---|---|---|
| **1 · Qué se busca** | Este documento | ✅ 2026-12-01 |
| **2 · Capas de desarrollo** | Por etapa: dato (C0), reglas (C1), servicios (C2) y pantallas (C3) que la sostienen, con lo que ya existe en la Suite y lo que falta | ✅ 2026-12-01 → **§14** |
| **3 · Usuarios e interfaces** | Por etapa: qué persona actúa, qué tiene que ver y hacer, y en qué interfaz | ✅ 2026-12-01 → **§16** y su [anexo](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md) |
| **4 · Diseño de interfaz por usuario** | Por usuario: las cinco preguntas de `diseno` §0b, densidad, dispositivo y orden de lectura | ✅ 2026-12-01 → **§17** y su [anexo](FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md) |

---

## 12. Cómo se construye: Claude de PM, agentes de desarrollo

> Propuesta del 2026-12-01 (Edgar: *«necesito que tú seas el PM y pongas agentes desarrolladores»*).
> Se ejerce cuando Edgar firme P1–P4.

### 12.1 Los papeles

| Papel | Quién | Hace | No hace |
|---|---|---|---|
| **PM / integrador** | Claude (sesión principal) | Escribe la spec de cada item con sus criterios de aceptación; reparte; revisa cada diff; corre las compuertas; **commitea con pathspec**; actualiza tracker, log y ADR | Escribir el código que él mismo aprueba |
| **Analista** | Agente de sólo lectura | Capas 2 y 3 del plan: qué existe en el código, qué falta, qué puesto actúa ([`MATRIZ_ACCESOS`](../../MATRIZ_ACCESOS.md)) | Editar |
| **Desarrollador** | Un agente por item | Implementa **un** item dentro de una lista cerrada de archivos, con sus pruebas (incluida la negativa) | Commitear, empujar, tocar archivos fuera de su lista, levantar el backend, Python |
| **Verificador** | Agente independiente | Recibe **el código, no la conclusión**, e intenta refutarlo: rompe la compuerta, recorre todos los caminos que insertan (regla 14), recorre los consumidores de `libs/contracts` | Arreglar lo que encuentra: lo reporta |
| **Diseño** | Agente con la skill `diseno` | Capa 4; las cinco preguntas por escrito; revisión del plan con `auditoria-diseno` §9 antes de C3 | Construir pantallas sin las cinco preguntas |

### 12.2 El ciclo de cada item

1. **Spec** (PM): criterios verificables, archivos permitidos, compuertas que debe pasar.
2. **Desarrollo** (agente): código + prueba que lo ejerce + prueba negativa.
3. **Verificación** (otro agente): intenta refutar; sin hallazgos críticos, sigue.
4. **Integración** (PM): diff revisado línea por línea (el árbol compartido trae versiones viejas), compuertas locales, `git commit -- <rutas>`, tracker.
5. **Aterrizaje**: lo suelta Edgar (regla 6), carril de la skill `entrega`; testigo único `/api/health`.

### 12.3 La compuerta de calidad, por capa

| Capa | No sube sin |
|---|---|
| **Plan (capas 2–4)** | `plan-eng-review` del plan y `auditoria-diseno` §9 sobre las pantallas |
| **C0 · dato** | Vista `derive-no-copy` sobre el ODS (sin importer, sin copia); cifra contrastada contra un testigo independiente del mismo grano; unidad probada; migración generada con `nueva-migracion.js`, idempotente, `check:mig-colisiones`; antes/después si cambia un número (regla 15) |
| **C1 · reglas** | En `libs/`; prueba con control y con negativa; la compuerta **rota a propósito** una vez |
| **C2 · servicios** | Todo endpoint que escribe, ejercido contra Postgres real (CI o stack de desarrollo, **nunca la laptop contra prod**) con el payload de la pantalla; `design:paramtypes` si se toca un decorador |
| **C3 · pantallas** | Skill `diseno` + cinco preguntas; `check:pantalla` antes y después sin fallas nuevas; `check:montos` y `check:unidades`; <500 ms; lo no visto se declara «sin validación visual» |
| **Fase** | Las 7 de la Definición de Terminado del método |

### 12.4 Lo que el repo impone a los agentes

- **Un solo árbol compartido, sin ramas ni worktrees** (regla 8): los agentes trabajan en paralelo **sólo sobre archivos que no se tocan entre sí**; dos items sobre el mismo archivo van en serie. Sólo el PM commitea.
- **No se compila ni se levanta el backend** (regla 3): lo que no puede probarse sin levantarlo se declara y lo prueba el CI.
- Las capas van **en orden** (C0 → C1 → C2 → C3): dentro de una capa hay paralelo; entre capas, no.

---

## 13. Cómo se evalúa una interfaz de esta fase

> Propuesta del 2026-12-01 (Edgar: *«las interfaces son bastante importantes y muchas veces no se
> les da el valor que necesitan; ¿cómo vamos a evaluar una buena interfaz?»*). La ley es
> [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md); los valores, [`VALORES.md`](../../../.claude/skills/auditoria-diseno/VALORES.md).
> Lo que esta sección agrega es **el cuarto momento**, que hoy no existe: medir la interfaz **en uso**.

**Una buena interfaz, en una frase:** *nada afirma lo que no es, todo lo que importa se alcanza, y
la persona termina su tarea sin ayuda, sin repetir trabajo y sin dudar.*

### 13.1 Los cuatro momentos

| Momento | Qué se evalúa | Con qué | Quién | Si falla |
|---|---|---|---|---|
| **1 · Antes de construir** (capas 3 y 4) | Por usuario: las cinco preguntas de `diseno` §0b, la prueba de la frase, los 8 entregables del diseño (todos los estados, casos de borde, texto literal) y **la tarea con su criterio de éxito escrito antes** | `auditoria-diseno` §9 sobre el plan | Agente de diseño escribe; **otro** agente revisa | No se abre C3 |
| **2 · Al construir** | Lo que una máquina puede comprobar | `check:pantalla`, `check:cifra`, `check:montos`, `check:unidades`, `check:teclado`, `check:estilos` | El desarrollador; el PM al integrar | No se commitea. ⚠️ Necesarias, no suficientes: miden **presencia**, no verdad |
| **3 · Antes de soltar** | Las 5 capas del estándar en **pantalla viva** (nivel A) con la tabla de valores, más la ficha de carga, comprensión, accesibilidad y retrabajo | `auditoria-diseno` completa; veredicto **por capa, nunca promedio** | Agente auditor que **no** la construyó | 🔴 en Veracidad, Visibilidad o pérdida de trabajo: no sale a prod |
| **4 · En uso** ⭐ nuevo | ¿La gente termina su tarea, rápido, sin repetir y sin ayuda? | **Métricas generadas por el sistema** (sección de interfaz en [A10]) + observación en la piloto | El análisis; Edgar lee | Se reabre la pantalla con el dato |

### 13.2 Qué significa «buena» para cada usuario de esta fase

| Usuario | Dónde | Su tarea | Buena es… | Se mide con |
|---|---|---|---|---|
| **Contador** | Teléfono y escáner, de pie, en el pasillo | Contar una ubicación y cerrarla | Toma su rack sin elegir, escanea y captura sin mirar dos veces, sabe siempre qué le falta subir, no pierde nada sin red | Segundos por captura y por ubicación; **% de capturas corregidas o pisadas** (11 de 24, 46 %, en la bitácora de capturas medida el 2026-11-30); rechazos del servidor; cola sin subir al terminar |
| **Supervisor** | Tableta o laptop | Saber si va a tiempo y quién está detenido | Contesta «¿puedo cerrar, y si no qué falta?» **de un vistazo** | Tiempo desde que abre la pantalla hasta liberar o reasignar; ubicaciones tomadas > X min sin capturas |
| **Mesa de control** | Laptop | Pasar la compuerta | Ve las 4 condiciones y cada lista sin buscar | Tiempo del fin del conteo al acta de cobertura |
| **Contraloría** | Escritorio | Investigar y aprobar | Cada diferencia trae su sospecha; cada monto dice su base; nada se aprueba dos veces | Renglones investigados por hora; % aprobados sin causa (debe ser 0) |
| **Capitán / Edgar** | Cualquiera | Saber si el inventario sirvió | Ve el antes y después contra la línea base | Que la pantalla y el análisis den la misma cifra |

### 13.3 Las métricas de uso que hay que construir (no existen hoy)

La suite **no mide** tiempo de tarea, éxito ni abandono (`VALORES.md` §16). Para esta fase se agregan
a [A10], generadas de lo que el sistema ya registra (capturas, toma y liberación de racks, rechazos)
y, donde falte, de eventos nuevos:

- **Éxito de tarea**: ubicaciones cerradas / tomadas; liberadas por el supervisor = abandono.
- **Tiempo de tarea**: por captura, por ubicación, del corte al acta, del acta al ajuste.
- **Retrabajo**: capturas corregidas o pisadas, reenvíos, códigos ambiguos, unidad no declarada.
- **Lo que no llegó**: capturas que quedaron en el teléfono al terminar.
- ⛔ Cada métrica arranca con su **control** (una respuesta conocida por otro camino), como manda el estándar.

### 13.4 En la piloto, además, con personas

Tres a cinco contadores reales, una tarea cada uno, observados sin ayudarles. Se anota: si terminaron,
cuánto tardaron, dónde dudaron. Al final, la facilidad de la tarea en escala 1–7 (referencia de la
industria: **5.5**, `VALORES.md` §16). Con cinco personas aparecen la mayoría de los problemas de uso;
con más se repiten.

---

## 14. Capa 2 · Desarrollo, etapa por etapa

> **Base:** lo que corre en prod, `origin/main` `a60facf67` (verificado en `/api/health`), leído en
> sólo lectura por tres analistas. El detalle con `archivo:línea` está en los anexos de brecha:
> [backend](FASE_ICR_ANEXO_BRECHA_BACKEND_2026-12-01.md) ·
> [pantallas](FASE_ICR_ANEXO_BRECHA_PANTALLAS_2026-12-01.md) ·
> [decisiones del piloto](FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md).
>
> **Veredicto general:** de lo construido en el frente rápido (M1–M59), cerca de **40 piezas se
> conservan, 15 se mejoran y 3 se reemplazan**. Lo que falta construir son las etapas **1 a 3 y 5 a 7**.
> El conteo mismo (etapa 4) es lo más avanzado.

### 14.1 Cinco principios de orden, y por qué

| # | Principio | Por qué |
|---|---|---|
| 1 | **La red de seguridad va primero**: prueba contra base real para los 7 endpoints que escriben y no la tienen (`open`, `count`, `compute`, `resolve`, `reconcile`, `advance-pass`, `assignments`), **antes** de cambiar su lógica | Sólo los 4 de la cola de racks la tienen. Cambiar una regla sin red es adivinar si se rompió algo |
| 2 | **La compuerta antes del cero**: la regla «un no contado no es cero» no se toca hasta que la compuerta exista y se haya roto a propósito | El código ya tiene `advance-pass {forzar:true}`, que avanza sin motivo. Hoy no mueve dinero porque `reconcile` frena; si se quita el freno primero, `forzar` borra lo no recorrido |
| 3 | **La foto del corte va aparte**: la siembra lee una vista nueva, sin piso en 0, y **no se toca** `analytics.v_erp_stock_on_hand` | Esa vista alimenta otras pantallas; quitarle el `GREATEST(...,0)` cambiaría números ajenos |
| 4 | **El cuadre a cero sólo aplica a folios totales** (`full`, trimestral) | Los cíclicos conservan su regla actual |
| 5 | **Nada escribe en Kepler sin fecha del corte y sin ser idempotente**; `reconcile` deja de escribir en `commercial.stock` | El escritor actual calcula contra el Kepler vivo (borraría lo vendido después del corte), no está registrado en el módulo y escribe la diferencia contraria si corre dos veces. `commercial.stock` está muerta desde el 2026-11-25 |

### 14.2 Por etapa: qué existe, veredicto y qué se construye

| Etapa | Existe hoy | Veredicto | Se construye |
|---|---|---|---|
| **0 · Reglas** | «Un no contado no es cero»: bloqueos por `sin_contar` y `continue` en `reconcile`; el contrato del escritor a Kepler lo dice textual; specs que congelan la regla | **Reconstruir**, después de la compuerta | C1: regla del cuadre a cero para folios `full`; reescribir las specs que fijan la regla vieja |
| **1 · Planeación** | No hay evento, calendario, capitán ni hora de corte. El reparto por pasillo valida contra el catálogo viejo y **probablemente da 500** (NO VERIFICADO) | **Falta** | C0: evento (fecha, hora de corte, capitán, tolerancias). C3: calendario y alta del evento |
| **2 · Preparación** | El mapa son las ubicaciones del almacén (Yurécuaro: 286 de tienda y 38 de bodega [A5]); **faltan los tipos** devolución, consignación, terceros y ruta. Factor de caja declarado por quien cuenta (M44). No hay preconteo | **Mejorar** el mapa · **Falta** el preconteo | C0: tipos de ubicación; mapa contra cuenta física. C2/C3: preconteo sellado. Resolver la contradicción del factor (4.1 % según M44 contra 17 de 17 según M56) |
| **3 · Corte** | La foto es el teórico al abrir; la siembra es `qty > 0` ∪ ubicados (M26), sobre una vista que aplasta negativos | **Reconstruir** la siembra · **Falta** el corte | C0: vista de existencia sin piso; documentos del corte (último y primer folio, tránsito). C2: abrir el evento |
| **4 · Conteo** | Cola de racks con dueño (M8b), captura sin red, conteo ciego, unidad declarada (M44). **Lo más sólido** | **Conservar y mejorar** | C1: cerrar una ubicación **vacía como 0 a propósito**; en folios `full`, la cola recorre **todos** los racks del mapa (hoy deja fuera 8 de 56 en Yurécuaro); identidad de captura por **nivel**; captura con varias unidades. Medición: hora de la captura en el teléfono (hoy sólo la de subida); «borrar» deja de guardarse como «contado en 0» |
| **5 · Cobertura** | La «cobertura» se cuenta por productos × vueltas, no por ubicaciones. `forzar:true` avanza sin motivo | **Reconstruir** | C1: la compuerta de 4 condiciones, las listas de «pasan a cero» y sobrantes, `forzar` no salta la compuerta y exige motivo. C2: acta de cobertura. C3: pantalla de la compuerta |
| **6 · Conciliación** | Dos catálogos de causa distintos; la causa es opcional; la discrepancia se califica sola (M53) | **Mejorar** | C1: un solo catálogo, obligatorio en `full`; sospechas sugeridas; regla del documento previo al corte. C3: investigación por causa |
| **7 · Ajuste** | `reconcile` escribe en `commercial.stock`; el escritor a Kepler existe pero no está registrado ni probado; exportación y acuse sin pantalla; valúa sin mirar el aviso de costo contradicho; costo faltante como $0 | **Reconstruir** | C1: ajuste contra la foto; separación custodio ≠ aprobador y por monto; costo coherente. C2: escritor con fecha del corte, idempotente y registrado. C3: aprobación y exportación con acuse |
| **8 · Indicadores** | Cobertura por producto; el IRA toma $0 cuando falta el costo | **Reconstruir** | [A10] y `ICR.Z.A3`; eventos de uso (§13.3) |

### 14.3 Las tandas de construcción

| Tanda | Qué | Cambia el método | Requisito para empezar |
|---|---|---|---|
| **T0 · Higiene y defectos vivos** | El rótulo «sin unidad» que se pinta siempre (un `@if (false)` del commit de M46); el avance que publica «0/0» cuando la consulta falla; los errores 4xx que se reintentan para siempre mientras la pantalla promete que «se sube solo»; «avanzar igual» y «cancelar» sin motivo; el posible 500 del reparto por pasillo; la pestaña «Pasillos» que lee un catálogo muerto; las filas M13–M59 que faltan en el tracker y el `ICR.M12` duplicado; **la red de seguridad** del principio 1 | No | Árbol al día con `origin` |
| **T1 · Dato (C0)** | Vista sin piso para la siembra; tipos de ubicación; documentos del corte; costo coherente (consulta A11); familias; evento | No | T0 |
| **T2 · Reglas (C1)** | Cierre explícito de ubicación; identidad por nivel y varias unidades; unirse partiendo por niveles; **compuerta**, listas y `forzar`; un solo catálogo de causas; separación de funciones ampliada; **y al final** la regla del cuadre a cero, el ajuste contra la foto y las specs nuevas | **Sí, al final** | T1; compuerta rota a propósito antes de la regla |
| **T3 · Servicios (C2)** | Endpoints nuevos; escritor a Kepler con fecha del corte, idempotente y registrado; exportación; [A10] | — | T2 |
| **T4 · Pantallas (C3)** | Contador y supervisor (mejorar); compuerta, investigación, aprobación y exportación, mapa contra cuenta física, evento y calendario, indicadores (nuevas) | — | T3 **y las capas 3 y 4 del plan escritas** |

Entre tandas manda la compuerta de calidad de §12.3.

### 14.4 Conflictos con lo que se decidió en el piloto, resueltos por el PM

| # | Decisión del piloto | Choca con | Resolución |
|---|---|---|---|
| K1 | Los negativos no entran al folio | Cuadre a cero (D-Z1) | **Entran**, por la vista nueva sin piso (principio 3) |
| K2 | El escritor a Kepler calcula contra el Kepler vivo | Ajuste contra la foto | Se calcula **contra la foto del corte** y se aplica como diferencia |
| K3 | La cola deja fuera los racks sin productos asignados (M24) | Cobertura del 100 % | En folios `full` entran **todos** los racks del mapa; en los cíclicos se queda como está |
| K4 | «Un no contado nunca es cero» | Cuadre a cero | Se conserva **hasta el acta de cobertura**; después, sólo en folios `full`, una acción lleva a 0 lo que ya se recontó |
| K5 | El que queda libre puede unirse a un rack ocupado | Un dueño por ubicación | Se conserva **partiendo el rack por niveles**: cada nivel tiene un solo dueño |
| K6 | Una captura en el mismo rack reemplaza a la anterior | «3 cajas + 2 displays + 7 piezas» y producto en dos repisas (3 de 61 se pierden) | La identidad baja al **nivel** y una captura acepta **varias unidades** |
| K7 | Cuentan oficinas **y la propia sucursal** | Quien custodia no cuenta | Se conserva con los controles del GAO: **el encargado nunca cuenta**; la gente de la tienda cuenta sólo **en pareja con alguien de fuera**; el recuento de «pasan a cero» lo hace siempre personal ajeno a la tienda |
| K8 | Excepción para probar desde la laptop contra prod | «Nunca la laptop contra prod» | **No se repite** en esta fase: las pruebas van al CI o al stack de desarrollo. El folio `INV-2026-00011` (68 renglones con teórico falso) se declara dato de prueba |

---

## 15. Dos principios que atraviesan todo el trabajo

> Edgar, 2026-12-01: *«todo trabajo debe involucrar 2 cosas importantes: 1. la menor cantidad de
> clics, tratar de optimizar el siguiente paso del usuario. 2. automatizar todo proceso que se pueda
> generar en automático para dejar lo menos posible al error humano»*. Aplica a cada item, cada
> pantalla y cada brief a un agente. Una entrega que no los cumple no pasa la integración.

| Principio | Qué exige | Cómo se comprueba |
|---|---|---|
| **1 · Menos clics y el siguiente paso listo** | Cada pantalla deja **preparado** lo siguiente: el próximo rack, la próxima diferencia, la acción por defecto con el foco puesto. Ningún clic sólo para confirmar lo que el sistema ya sabe | Clics o toques de la tarea **con N registros**, antes → después, en cada entrega (anexo de valores §11) |
| **2 · Lo que el sistema puede hacer, lo hace** | Antes de diseñar un paso humano: *¿lo puede hacer el sistema solo?* Si sí, se automatiza y la persona sólo decide la **excepción** | Cada tarea humana se marca **DECISIÓN** (se queda) o **CAPTURA/CONFIRMACIÓN** (se automatiza o se justifica) |

⚠️ **El límite**: se automatiza el acto, no un control que frena dinero. La aprobación del ajuste,
el motivo de «avanzar igual» y la causa de una diferencia sin evidencia **son decisiones** y se quedan
humanas.

### 15.1 Lo que el sistema hace solo, etapa por etapa

| Etapa | Lo hace el sistema | Lo decide una persona |
|---|---|---|
| **1 · Planeación** | Propone fecha (domingo [A8]), cuadrilla con el ritmo medido y tamaño del equipo de recuento con [A3] | Confirmar fecha y nombres |
| **2 · Preparación** | Lista de negativos a sanear [A2], de cajas a preconteo y de ubicaciones sin etiqueta; congela traspasos al acercarse el corte | Corregir lo que tiene documento |
| **3 · Corte** | Al llegar la hora: **toma la foto, registra el último y primer folio de cada tipo y la lista de tránsito**, sin que nadie los capture | — |
| **4 · Conteo** | Asigna la ubicación, entrega la siguiente al cerrar, preselecciona la unidad del código escaneado, manda la segunda vuelta a otra persona | Contar, y decir «vacía» |
| **5 · Cobertura** | Calcula la compuerta en vivo, arma las listas de «pasan a cero» y sobrantes, **reparte los recuentos** a personal ajeno, genera la muestra por zona | Firmar el acta |
| **6 · Conciliación** | Calcula las diferencias, **propone la causa** (documento del corte, par en la familia, sin venta desde el último conteo) y la aplica sola cuando la evidencia es un documento | Confirmar o elegir la causa sin evidencia |
| **7 · Ajuste** | Arma el ajuste contra la foto, lo valúa, y **al aprobarse lo exporta a Kepler, arma la póliza y el expediente** | Aprobar |
| **8 · Indicadores** | **Corre el análisis al cerrar** y lo compara con la línea base | Las lecciones |

---

## 16. Capa 3 · Usuarios e interfaces (resumen y decisiones del PM)

> El detalle —diez papeles, matriz etapa × usuario, 23 interfaces con sus cinco preguntas, clics y
> siguiente paso, y la separación de funciones— está en el
> [anexo de la capa 3](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md).

**Lo que encontró:**
- **El sistema sólo conoce 3 de los 10 papeles**: hay llave para contar, supervisar y reconciliar. Coordinador, capitán, mesa de control, recuento, encargado como testigo, aprobador por monto y Fiscal no tienen llave.
- **Dos llaves juntan oficios que el plan separa**: «supervisar» abre, vigila, ve el teórico, resuelve y fuerza; «reconciliar» aprueba, exporta y acusa.
- **12 puntos donde hoy no se cumple la separación de funciones**. Los más caros: el encargado de la tienda arma el equipo que cuenta su propia tienda y puede dar de baja ubicaciones del mapa (con cuadre a cero, eso es el universo de lo que se borra).
- **23 interfaces**: 5 se conservan, 4 se mejoran, el folio actual se parte en cuatro, 1 se retira («Pasillos»), 1 por decidir (expedientes de Prevención) y **11 son nuevas**. La más importante es la **compuerta de cobertura**, de la mesa de control.
- **11 decisiones humanas por evento**; todo lo demás lo hace el sistema (§15) o es testigo (contar, recontar, la cuenta física del capitán), que por definición no se automatiza.

**Decisiones del PM (se agregan a la capa 2):**

| # | Decisión | Por qué |
|---|---|---|
| U1 | **Las llaves se parten por papel**: se crean las que faltan (coordinar, mesa de control, recontar, aprobar ajuste por monto, exportar a Kepler) y «supervisar» y «reconciliar» dejan de juntar oficios | Sin llaves separadas, la separación de funciones no se puede expresar (ADR-054: el permiso es una clave). Va a T2, con la regla 20: no está entregado hasta que la llave está **repartida** en prod |
| U2 | **El equipo de una tienda no lo arma su encargado**: asignar se acota por sucursal y el custodio no puede asignarse ni asignar a su gente como contadores sin pareja externa (K7) | Hoy lo puede hacer; es el punto más caro de los 12 |
| U3 | **Dar de baja una ubicación del mapa durante un evento abierto queda bloqueado**, y fuera de él lo hace quien no custodia la tienda | Con cuadre a cero, borrar una ubicación borra lo que había en ella |
| U4 | **El folio admite el papel «recuento»** además de contador y supervisor | El recuento dirigido tiene que ir a personal ajeno, y hoy no hay cómo nombrarlo |
| U5 | **Dirección ve los indicadores sin la llave de supervisar** | Hoy sólo entra por superadmin |
| U6 | **Los expedientes de Prevención se integran a la investigación por causa** como su catálogo de causa raíz, en vez de convivir como tercer catálogo | Un solo catálogo (§14, etapa 6); la integración se detalla en T2 |

**Lo que sigue siendo de Edgar**, y no bloquea nada hasta la piloto: los **nombres** de coordinador, capitán, mesa, investigación y aprobación; los **montos** de la aprobación escalonada (después de medir los costos, D-Z4); quién atiende lo Fiscal; y quién captura el acuse en Kepler.

---

## 17. Capa 4 · Diseño por usuario (resumen y decisiones del PM)

> Las 11 interfaces prioritarias, cada una con su frase, las cinco preguntas, orden de lectura con
> tokens, esqueleto para el dispositivo de su usuario, todos los estados, clics hoy → meta, lo que hace
> el sistema solo y el texto literal: [anexo de la capa 4](FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md).
> Nivel C: lo visual queda NO MEDIDO hasta construir.

**Decisiones del diseño que el PM adopta:**

| # | Decisión | Por qué |
|---|---|---|
| G1 | **El supervisor nunca ve el teórico ni las diferencias durante el conteo**; las diferencias aparecen en la etapa 6, para quien investiga | El supervisor habla con los contadores: si ve el teórico, la ceguera se rompe por voz. Contradice el «nivel 2» del [anexo del supervisor](FASE_ICR_ANEXO_SUPERVISOR_2026-12-01.md); gana este plan, que es más nuevo |
| G2 | **«Sin señal» se distingue de «detenido»** en la supervisión | Un teléfono sin red no está detenido; reasignar su ubicación duplicaría el conteo |
| G3 | **La cuenta física del capitán es ciega**: el número del mapa aparece después de que cuenta la zona | Si ve el número antes, la cuenta deja de ser testigo |
| G4 | **La ubicación se cierra escaneando su cartel**, con «Cerrar sin cartel» y «Reabrir» como excepción | Cero clics extra en el caso normal, y el cierre prueba que la persona estaba ahí |
| G5 | **Una captura admite varias presentaciones del mismo producto** | Es lo que se ve en el anaquel («3 cajas + 2 displays + 7 piezas») |

**Sus 4 observaciones 🔴 entran como items obligatorios antes de que una pantalla salga a prod:**

| # | Observación | Resolución del PM | Tanda |
|---|---|---|---|
| ICR.UI.1 | La firma del acta podía quedar hecha con la sesión de la mesa y no la del capitán | El acta la firma **la persona** con su propia autenticación en ese momento, no la sesión abierta | T3 |
| ICR.UI.2 | «Detenido» es falso sin red: el servidor guarda la hora de subida, no la de captura | **La captura viaja con su hora de captura** del teléfono, y la supervisión se calcula con ella | T2 |
| ICR.UI.3 | La compuerta podría habilitar el acta con datos viejos o con una lectura fallida | La compuerta se calcula **en el servidor, en el momento de firmar**; con una lectura vieja o fallida el botón se apaga y lo dice | T2 |
| ICR.UI.4 | «Cobertura» cuenta dos universos distintos | **Cobertura = ubicaciones del mapa cerradas.** La cifra vieja (productos × vueltas) se renombra o se retira | T2 |

**Además:**
- **ICR.UI.5** 🟠 corrigió el orden de la lista de «pasan a cero» (etapa 5): primero lo que sí se vendió.
- **ICR.UI.7** 🟠: **la muestra por zona aprobada pasa a ser la quinta condición del acta.** No ataba a nada.
- ⭐⭐ **ICR.UI.8** 🔴 (Edgar, 2026-12-01: *«hacer notorio el rack que se está escribiendo; hacer aún más notorio el cambio de rack, [tu rack ahora es E…] con ventana emergente»*). En la pantalla de prod el rack es un chip chico junto a «Terminé», y al cambiar de rack el código cambia **en silencio**: el contador puede seguir capturando en el anaquel anterior y la captura queda en el rack equivocado. Resolución: (1) **el rack es el ancla de la pantalla**: arriba, en tipografía grande, siempre visible mientras se escanea, con la vuelta; (2) **el cambio de rack es una ventana que bloquea**: «Tu anaquel ahora es **TC061** (Tienda · pasillo C)», con «Ya estoy ahí» que, con `ICR.Z.P2`, se cumple **escaneando la etiqueta del anaquel** (un toque menos y sin poder confirmarlo de lejos); (3) **una captura que no corresponde al rack** (el mapa dice que el producto vive en otro) avisa en el momento (`ICR.Z1.13`). Criterio del auditor: *el contexto en el que se escribe (dónde estoy, qué vuelta) se lee de un vistazo, y todo cambio de contexto se anuncia y se confirma; nunca cambia en silencio.* | T1
- ⭐ **Comida entre vueltas** (Edgar, 2026-12-01): la cuadrilla come entre fases para bajar la fatiga, pero no todos terminan la vuelta 1 al mismo tiempo. La cola ya suelta la vuelta 2 **por anaquel** (quien termina no espera), así que la comida va **en dos turnos** que decide el capitán cuando el tablero muestra la vuelta 1 sin anaqueles por empezar; antes de comer se termina el anaquel y se toca «Terminé». En T2 el tablero del supervisor separa vuelta 1 y vuelta 2 y avisa «la vuelta 1 terminó» (dato para el turno de comida y para la compuerta), sin botón de «iniciar vuelta 2» para los contadores.
- **Contraste:** dos combinaciones de tokens fallan AA: `--fg-3` sobre fila seleccionada en oscuro (4.41) y `--border-color` como único borde de un campo (1.27 en claro, 1.19 en oscuro). Cambiar `tokens.css` necesita aprobación (`DESIGN.md`), así que va como **deuda con nombre** a resolver antes de T4: los campos de estas pantallas llevan un borde que sí pase 3:1.

---

## 18. Las preguntas de Edgar del 2026-12-01, y dónde se resuelven

> Medido ese día contra prod en sólo lectura (`system_identifier` verificado) para contestar con
> números, no de memoria.

### 18.1 ¿Todas las fuentes salen del ODS y están verificadas?

**No todas salen del ODS, y es correcto que no.** Hay dos familias:

| Familia | Qué es | Estado |
|---|---|---|
| **Del ERP, por el ODS** | Foto del libro (`v_inventory_count_book`), documentos del corte (`v_inventory_cut_documents`), costo, factor, historia de inventarios | ✅ Verificadas con testigo: puente producto por producto con 0 diferencias en 8 sucursales [A2]; existencia = kardex con traspasos 99.79–100 % [A12]; factor = ficha 770 de 771 [A13]; costo coherente ~98 % [A11]. **Las dos vistas ya están aplicadas en prod** (2026-12-01 21:49) y dan lo verificado (Yurécuaro: 2,029 positivos y 217 negativos) |
| **Datos propios de la Suite** | El mapa (`warehouse_bins`), qué producto va en qué ubicación (`bin_assignments`), el folio, las capturas, la cola de racks | Son datos que el ERP no tiene; nacen aquí (regla del proyecto: tabla real sólo para datos propios). **Su calidad NO está verificada** contra lo físico: eso es la cuenta del capitán (etapa 1) |

**Lo que NO está verificado y dónde se cierra:** el «Balance de inventario» de Kepler contra el ODS en tiendas [A12, NO MEDIDO] → T1; 69–394 productos por sucursal sin costo juzgable [A11] → se declaran en la valuación (etapa 7, T2); 78 códigos de caja con factor de relleno [A13] → tabla de presentaciones verificada (etapa 2); el mapa contra la realidad → cuenta física del capitán (etapa 1, F2).

### 18.2 ¿Ya se planteó la relación de las tablas?

**A medias.** Existen la anatomía de Kepler (acta, entrada y salida) y los tres anexos de brecha con `archivo:línea`, pero **no hay un mapa único del modelo de datos del inventario**: 18 objetos entre tablas y vistas (`inventory_counts`, `inventory_count_items` 24 mil renglones, `inventory_count_scan_log`, `inventory_count_rack_state`, `inventory_count_assignments`, `warehouse_bins` 800, `bin_assignments` 2 mil, las vistas de existencia y ubicación, y el catálogo muerto `warehouse_aisles`). → **Nuevo item `ICR.Z0.7` · Mapa de datos del inventario** (T1): cada tabla con su grano, sus llaves, quién escribe, quién lee y qué queda muerto.

### 18.3 ¿Qué pasa cuando un producto está en varias ubicaciones?

**Es la norma, no la excepción.** En Yurécuaro, de 1,644 productos ubicados, **358 (22 %) están en 2 o más ubicaciones**, 294 en 2 o más racks, **227 en tienda Y bodega**, y uno llega a 5 ubicaciones.

- **Lo que ya está resuelto en el diseño:** se cuenta **por ubicación** y la existencia del producto es la **suma** de todas sus ubicaciones (`ICR.Z1.1`); cada ubicación tiene un solo dueño (`ICR.Z1.2`) y la identidad de la captura baja al nivel (`ICR.Z1.3`), así que dos repisas no se pisan.
- ⛔ **El hueco que la pregunta destapa:** si el producto se cuenta en la tienda pero **se olvida en la bodega**, no llega a cero y **no aparece en la lista de «pasan a cero»**: se borra la parte de la bodega en silencio. → **Nuevo item `ICR.Z1.12` · «Faltó en una de sus ubicaciones»** (etapa 5, T2): la compuerta agrega una lista por (producto × ubicación conocida): un producto asignado a una ubicación que se cerró **sin capturarlo**, y con diferencia negativa, se recuenta **en esa ubicación** antes del cero. Con 227 productos en tienda y bodega en una sola sucursal, sin esta lista el cuadre a cero no es seguro.

**Yurécuaro, la piloto, medido el 2026-12-01** (Edgar: *«Yurécuaro es el que está al 100 % con
ubicaciones»*): el **mapa** está completo —324 ubicaciones, 286 de tienda y 38 de bodega—, pero la
**asignación de productos a ubicaciones** no: de 2,029 productos con existencia, **1,542 (76 %)**
tienen ubicación; 487 no. De los 217 negativos, sólo 35 tienen ubicación. Hay 71 ubicaciones sin
ningún producto asignado (55 de tienda, 16 de bodega) y 67 productos asignados sin existencia.
- Contar no depende de la asignación: se cuenta lo que hay en cada ubicación, esté asignado o no.
- ⛔ **Pero el REPARTO sí dependía de ella** (medido el 2026-12-01 en el código de prod `c02e0ef60`): la cola sólo siembra los racks que tienen algún producto del folio asignado, así que en un folio total de Yurécuaro **8 de 56 racks no se le darían a nadie** (BA02–BA04 en bodega; TB15 y TC06–TC09 en tienda) — y un rack que nadie visita es justo lo «no contado» que el cuadre a cero existe para eliminar. Edgar: *«lo importante es que todo sea escaneado, no dónde se encuentre»*. → **Nuevo item `ICR.Z1.15` (T1): la cola reparte TODAS las ubicaciones activas del mapa**, tengan o no asignación; un rack vacío se cierra «vacío a propósito» (pieza `closed_empty` de la compuerta) y lo que se escanee ahí propone su asignación (`ICR.Z0.8`). Para el 2-dic se cubre en el procedimiento (guía).
- Lo que sí depende: dirigir el recuento de «pasan a cero» y la lista de `ICR.Z1.12`. Para los 487 sin ubicación, el recuento tiene que **buscar**, no ir a un lugar.
- ⭐ **Decisión del PM (principio 2): la captura completa el mapa sola** → nuevo item **`ICR.Z0.8`**. Cada producto contado en una ubicación donde no estaba asignado queda propuesto como asignación, con su origen «encontrado en el conteo». Después de la piloto, el mapa de productos de Yurécuaro sale casi completo sin que nadie lo capture.
- **Lotes y caducidad (N4):** quedan **fuera de la piloto** y se evalúan con el ritmo ya medido; decisión del PM por defecto, Edgar la puede revertir.

#### 18.3b El mismo producto, otra vez en el MISMO anaquel: ¿reemplaza o suma? (Edgar, 2026-12-01: *«en vez de reemplazar es mejor sumarlos»*)

**Hoy (prod `c02e0ef60`):** la segunda captura de la misma persona, en el mismo rack y la misma vuelta, **reemplaza** a la primera; la pantalla dice «reemplazó tu captura de 12» y ofrece **«Sumar: 12 + 6 = 18»** en un toque (`ICR.M33`). Sin señal el aviso llega hasta que vuelve.

**Medido el 2026-12-01** (folios 00016 y 00017, `inventory_count_scan_log`): **48 recapturas** de ese tipo; **21 traen la MISMA cantidad**, la mayoría a menos de 30 s de la anterior (doble toque o doble escaneo); el resto son correcciones (1,000,000 → 9; 130 → 0; 7 → 0) o casos ambiguos (60 → 8 a los 7 min). ⚠️ Universo chico y en parte de prueba: el 00016 se canceló.

**Decisión del PM: Edgar tiene razón en el destino, no en sumar a ciegas.**
- Sumar es lo que pasa en el piso (el producto está en el frente y al fondo, en dos repisas) y **le quita al contador la suma de cabeza**; además hace la cola sin red **independiente del orden** (sumar no depende de cuál sube primero), que es la clase de defecto que costó cuatro rechazos del verificador en T0.
- Pero sumar a ciegas convierte en conteo de más las 21 repeticiones idénticas y cada corrección. Por eso → **nuevo item `ICR.Z1.14` (T1): sumar por defecto con dos candados**: (1) la pantalla muestra el acumulado del producto en ese anaquel, «llevas 18 (12 + 6)», con **«Deshacer»** de la última captura en un toque; (2) **misma cantidad, mismo producto y anaquel en menos de 60 s** → pregunta «¿otra vez 9?» con **«Sumar» / «Era el mismo»**. Corregir un número queda en **«Corregir»**, explícito. La ventana de 60 s se calibra con las recapturas del conteo del 2-dic.
- **Mañana 2-dic no cambia** (nada se suelta antes del conteo, P5): la guía dice contar todo el producto del anaquel antes de capturarlo y tocar «Sumar» si aparece más.

### 18.4 ¿Cómo sabe el contador lo que ya contó y no se brinca a otro rack por accidente?

| Riesgo | Control | Dónde |
|---|---|---|
| Contar en el rack equivocado | La ubicación **se abre y se cierra escaneando su cartel** (G4); las capturas quedan en la ubicación del cartel, no en la que el sistema creía | Etapa 4 · T2/T4 |
| Escanear un producto que el mapa pone en otro lado | **Aviso, no negación** (regla de Edgar): «Este producto también está en B-03; ¿estás en T-12?» — dice **dónde**, nunca **cuánto** | Etapa 4 · nuevo `ICR.Z1.13` |
| Cerrar un rack a medias | Al cerrar, **«faltan 3 del mapa en este rack»** antes de confirmar (ya existe, `[ICR.M20]`) | Etapa 4 · conservar |
| No saber qué ya contó | La lista de **lo recién contado en ese rack**, con corregir o borrar (ya existe, `[ICR.M37]`) | Etapa 4 · conservar |
| Que dos personas cuenten lo mismo | Dueño único por ubicación y nivel; unirse parte el rack por niveles (K5) | Etapa 4 · T2 |
| Saltarse un rack entero | La compuerta: cobertura 100 % de ubicaciones | Etapa 5 · T2 |

⛔ **Requisito físico que no estaba escrito:** para cerrar escaneando el cartel, **cada ubicación necesita una etiqueta con código de barras impresa por el sistema**. → **Nuevo item `ICR.Z.P2` · Impresión de carteles de ubicación** (etapa 2).

### 18.5 ¿Cuánto control humano necesita el sistema?

Lo midió la capa 3: **11 decisiones humanas por inventario**, más los **testigos**, que por definición no se automatizan: contar, recontar y la cuenta física del capitán. Todo lo demás lo hace el sistema (§15.1).

| Tipo | Cuántas | Ejemplos |
|---|---|---|
| **Decisión** (se queda humana) | 11 | Fecha y nombres, firmar el acta de cobertura, causa de una diferencia sin evidencia, aprobar el ajuste, motivo de «avanzar igual» |
| **Testigo** (humano por definición) | 3 | Contar, recontar, contar las ubicaciones del mapa |
| **Excepción** | según el día | «Ubicación vacía», reenviar una captura rechazada, elegir un producto ambiguo |
| **Automático** | todo lo demás | Corte, foto, folios, reparto de racks, listas de la compuerta, causa con documento, exportación, análisis |

### 18.6 Lo que todavía no se había planteado

| # | Hueco | Etapa · tanda |
|---|---|---|
| N1 | **Producto olvidado en una de sus ubicaciones** (18.3) | 5 · T2 · `ICR.Z1.12` |
| N2 | **Carteles de ubicación con código de barras** para abrir y cerrar escaneando (18.4) | 2 · T3 · `ICR.Z.P2` |
| N3 | **Mapa de datos del inventario** (18.2) | — · T1 · `ICR.Z0.7` |
| N4 | **Lotes y caducidad**: el dulce caduca y ya existen lotes FEFO en la Suite; el conteo no los captura | 4 · decidir si entra al trimestral |
| N5 | **Contingencia del día**: sin internet en toda la tienda, batería, teléfonos y escáneres de repuesto, a quién llamar | 1 · procedimiento |
| N6 | **El portal B2B y los pedidos** que entran el domingo del conteo: congelarlos o declararlos como fuera del corte | 3 · T1 |
| N7 | **Limpiar los datos de prueba en prod** (folio `INV-2026-00011` con teórico falso) antes de medir la piloto | — · T0 |
| N8 | **La prueba contra Postgres real es informativa en el CI**: una red de seguridad que no bloquea se ignora | — · decisión del PM: obligatoria para los archivos de `commercial-inventory` |
| N9 | **Retirar lo muerto**: catálogo `warehouse_aisles`, escritura en `commercial.stock`, la prueba HTTP del reparto por pasillo | — · T2 |
| N10 | **Capacitación y aviso a las sucursales** antes de la piloto | 1 · procedimiento |

---

## 19. Cuántos supervisores y qué hacen (Edgar, 2026-12-01)

> *«Evaluando el funcionamiento del sistema, idealmente cuántos supervisores deben existir y cuál es
> su rol a la hora de trabajar?»* Respuesta para Yurécuaro, con lo medido y lo que todavía no.

### 19.1 El tamaño del trabajo, medido

| Dato | Cifra | Medición |
|---|---|---|
| Ubicaciones a recorrer | 324 (286 tienda, 38 bodega) | [A5] |
| Productos con existencia, más negativos | 2,029 + 217 | [A2], vista del libro |
| Capturas esperadas por vuelta (producto × ubicación) | **~2,500**: 2,029 asignaciones vivas más los 487 productos sin ubicación | §18.3 |
| Ritmo de captura | **~62 por hora-persona**, provisional: muestra de 27 capturas | [A7] — NO MEDIDO de verdad hasta la piloto |

### 19.2 La cuadrilla que sale de esos números (estimación; se recalcula con [A10] después de la piloto)

~2,500 capturas ÷ 62 por hora ≈ **40 horas-persona por vuelta**. En un domingo con ~8 horas de conteo:

| Papel | Con segunda vuelta total | Con un conteo + muestra + recuento dirigido (D-Z2) |
|---|---|---|
| Contadores | ~10 | ~6 |
| **Supervisores de zona** | **2** (1 por cada 8 contadores [I: GAO]) | **1–2** |
| Equipo de recuento | 2 (una pareja) | 2 |
| Mesa de control | 1 | 1 |
| Capitán | 1 | 1 |

**Recomendación del PM para la piloto: 2 supervisores de zona**, uno para la tienda (286 ubicaciones, muchas y chicas) y uno para la bodega (38 ubicaciones, pocas pero con cajas cerradas y pesadas, donde más pesa el error de unidad). Ninguno de los dos supervisa la zona de su propia tienda si es personal de ella (K7).

### 19.3 Qué hace un supervisor de zona mientras se cuenta

**Lo que el sistema ya hace por él** (§15): repartir los racks, entregar el siguiente al cerrar, mandar la segunda vuelta a otra persona, detectar quién lleva mucho tiempo con un rack.

**Lo que le queda, en orden de frecuencia:**

| # | Tarea | Por qué es suya |
|---|---|---|
| 1 | **Ver el veredicto de su zona**: «faltan 12 ubicaciones; nadie detenido» o «Juan lleva 25 min en B-07» | Es la única pregunta que contesta su pantalla (P3a, capa 4) |
| 2 | **Distinguir «detenido» de «sin señal»** antes de actuar | Reasignar a alguien que sólo perdió la señal duplica el conteo (G2) |
| 3 | **Liberar o reasignar una ubicación** cuando de verdad alguien se fue o no avanza | Es una decisión: el sistema no sabe por qué se detuvo |
| 4 | **Hacer la muestra por zona** en los dos sentidos (anaquel → captura y captura → anaquel) | Es la quinta condición del acta (§17). Si su zona no pasa, manda recontarla entera con otro equipo |
| 5 | **Resolver dudas en el piso**: un producto que nadie reconoce, una caja abierta, mercancía que no es de la tienda | Atención en persona; no se automatiza |
| 6 | Avisar a la mesa de control cuando su zona está cerrada | Alimenta la compuerta |

**Lo que NO hace:** contar su propia zona; ver el teórico o las diferencias durante el conteo (G1: rompería el conteo ciego por voz); aprobar el ajuste; firmar el acta (la firma el capitán).

⚠️ **Hoy la empresa tiene un solo «Supervisor de inventarios»** (capa 3) y en el ensayo del 1-dic supervisó Prevención, que choca con «quien audita no opera». Para la piloto hacen falta **dos personas con la llave de supervisar** que no sean de Prevención ni encargados de la tienda. Los nombres son de Edgar.

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-03 | **Auditoría del proceso** ([anexo](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md)): las compuertas de este plan (§12.4 capas en orden y archivo compartido en serie, §14.1 la red primero, §14.3 tandas T0→T4, l.625 nada se suelta antes del conteo, CIERRE en febrero) **no se ejercieron**: el plan se construyó entero la noche del 1-dic y se usó en Yurécuaro el 2-dic. Doce patrones de error de ingeniería con evidencia y once cambios de proceso con criterio verificable | Claude, pedido por Edgar |
| 2026-12-01 | **Capa 2 escrita** (§14) sobre tres análisis de brecha contra `origin/main` `a60facf67`: ~40 piezas se conservan, 15 se mejoran, 3 se reemplazan; faltan las etapas 1–3 y 5–7. Cinco principios de orden (red de seguridad, compuerta antes del cero, foto aparte, sólo folios totales, Kepler con fecha del corte), cinco tandas T0–T4 y ocho conflictos con el piloto resueltos por el PM (K1–K8). Edgar delegó la conducción de la fase: *«tú eres el PM… sólo consúltame en caso de preguntas muy complejas»* | Claude (PM) |
| 2026-12-01 | **Capa 1: qué se busca, etapa por etapa.** Edgar pidió partir del resumen de la investigación (etapas 0–8 del inventario) y expandir después con capas de desarrollo, usuarios e interfaces, y diseño por usuario. Cada etapa con su qué se busca, técnicas con fuente, cifras del análisis y criterio de terminado. La versión anterior, organizada por fases de construcción, se reutilizará en la capa 2 | Claude, pedido por Edgar |
| 2026-12-01 | Análisis de línea base A1–A9 generado contra prod; D-Z1 (adoptar el cuadre a cero) firmada por Edgar | Claude, pedido por Edgar |
