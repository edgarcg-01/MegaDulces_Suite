# Inventario de Yurécuaro — guía de capacitación (miércoles 2 de diciembre de 2026)

> **Para quién es:** las personas que van a capacitar a las 6 am y que después bajan las
> indicaciones a su equipo: capitán, supervisores y encargado de la tienda.
> **Qué describe:** cómo funciona HOY el sistema (la versión que está en producción), paso a paso,
> desde cada papel. Donde el sistema tiene un defecto conocido, se dice cómo evitarlo.
> **Cuánto tarda leerla:** 15 minutos. **Cuánto tarda explicársela a un contador:** 10 minutos.

---

## 1. Las cinco reglas de oro (dilas primero y repítelas al final)

1. **Escanea el producto que tienes en la mano.** Nunca lo elijas de una lista ni copies la etiqueta del anaquel.
2. **Cuenta sólo tu anaquel**, el que te dio el sistema. Cuando termines, toca **«Terminé»** y te da el siguiente.
3. **No ves cuánto «debería» haber.** Es a propósito: cuentas lo que ves, no lo que esperas.
4. **Trabaja con señal.** Si se va la señal puedes seguir contando, pero **no corrijas ni borres nada hasta que vuelva la señal**.
5. **Nunca cierres sesión ni borres datos del navegador** mientras tengas capturas sin subir. Tu conteo vive en el teléfono hasta que sube.

---

## 2. El equipo de 30 personas

| Papel | Cuántos | Qué hace |
|---|---:|---|
| **Capitán** | 1 | Dirige el día; decide las excepciones; no cuenta |
| **Supervisores** | 3 (2 en tienda, 1 en bodega) | Vigilan el avance, ayudan en el piso, revisan diferencias; no cuentan su zona |
| **Registro / mesa** | 1 | Lleva la lista de personas, teléfonos y quién tiene qué anaquel; anota las excepciones |
| **Recuento** | 2 | Recuentan lo que salga distinto, con otra persona que no lo contó |
| **Contadores** | ~23 | Cuentan anaquel por anaquel |

**Estimación del tiempo** (se medirá mañana para ajustar los siguientes inventarios): unas 2,500 capturas por vuelta; con unas 23 personas contando, **cada vuelta toma entre 2 y 3 horas**. Son dos vueltas.

## 2b. El día, etapa por etapa (así lo manda el plan)

El método es **cuadre a cero**: al final, la existencia es exactamente lo contado, y lo que nadie encontró queda en cero, pero sólo después de que **otra persona lo buscó y confirmó que no está**. Cada diferencia termina con su causa.

**Reglas del método, para los líderes:** quien cuida la mercancía no la cuenta ni aprueba el ajuste · no se ajusta nada antes de recontar e investigar · cada diferencia lleva su causa; lo que no se explica se declara «merma desconocida» · se reporta la diferencia neta **y** la bruta.

| Etapa | Qué se hace mañana | Quién | Con qué |
|---|---|---|---|
| 2 · Preparación | Apartar con letrero lo dañado, las devoluciones y lo ajeno; juntar cajas abiertas; teléfonos cargados y con catálogo descargado | Encargado y supervisores | Esta guía |
| 3 · Corte | Cerrar la tienda; cancelar el folio de prueba; **abrir el folio total en ese momento** (la foto); generar el **acta de corte** | Capitán y Sistemas | `database/scripts/icr/acta-de-corte.js` + firmas |
| 4 · Conteo, vueltas 1 y 2 | Conteo ciego por anaquel (§4). **La vuelta 2 de cada anaquel empieza sola** en cuanto se termina su vuelta 1, con otra persona; nadie espera. Comida en dos turnos | Contadores | Pantalla de conteo |
| 5 · Cobertura | **Al acabarse los anaqueles de cada vuelta**: los recontadores (§4b) buscan lo que nadie encontró con la hoja de «pasan a cero»; si está, lo capturan; **si no, capturan 0 a propósito**, siempre alguien que no lo contó. Muestra por zona y acta de cobertura firmadas; entonces el supervisor avanza el folio | Recontadores, supervisores, capitán | `database/scripts/icr/pasan-a-cero.js` + filtros «Pendientes» / «Contados» + §10 |
| 6 · Conciliación | Lo que no cuadra entre vueltas se recuenta por un tercero; lo que siga sin cuadrar se resuelve con cantidad final y **causa** | Supervisores | Pantalla del folio + §10 |
| 7 · Ajuste | Reconciliar quien no contó ni resolvió; **no recalcular después**; Sistemas lleva a lo contado todo lo que Kepler traía en **negativo** (se haya contado o no) con una entrada N-A-30, **generada con la tienda todavía cerrada**, y genera el archivo para Kepler | Capitán, Contraloría, Sistemas | `database/scripts/icr/cierre-negativos-y-sobrantes.js` |
| 8 · Indicadores | Ritmo, tiempo por anaquel y exactitud contra la línea base (61.1 % en septiembre) | Sistemas | `database/scripts/icr/medir-cuadrilla.js` |

**Para Sistemas: los cuatro comandos del día** (sólo lectura; cada uno tarda alrededor de un segundo; `<FOLIO>` es el del folio total):

| Cuándo | Comando | Qué entrega |
|---|---|---|
| Al abrir el folio | `node database/scripts/icr/acta-de-corte.js 04 '2026-12-02 HH:MM' acta.md` | Último documento antes del corte por tipo (venta por caja, traspasos, compras, ajustes) y el tránsito |
| Al terminar cada vuelta | `node database/scripts/icr/pasan-a-cero.js <FOLIO> hoja.md --vuelta=N` | Hoja ciega de recuento: primero lo que sí se vendió, con dónde buscar y quién NO debe recontarlo; resumen con valores sólo para el capitán |
| Antes del ajuste, con la tienda cerrada | `node database/scripts/icr/cierre-negativos-y-sobrantes.js <FOLIO> cierre.md` | Renglones de la N-A-30 (negativos que pasan a lo contado) y sobrantes a revisar |
| Al final | `node database/scripts/icr/medir-cuadrilla.js <FOLIO> cuadrilla.md` | Ritmo por persona, tiempo por anaquel e intervenciones |


---

## 3. Antes de empezar (lo hace el capitán con Sistemas, antes de las 6 am)

- [ ] **Tienda cerrada** y sin recibir ni enviar mercancía mientras se cuenta.
- [ ] **Cada persona tiene su usuario** y puede entrar a la Suite desde su teléfono. Nadie comparte usuario: el sistema necesita saber quién contó qué.
- [ ] ⛔ **Cancelar el folio de prueba `INV-2026-00017`** (cíclico, 259 productos, abierto el 1-dic). Mientras siga vivo, **el sistema no deja abrir el total**: un producto no puede estar en dos folios vivos a la vez. Lo decide el capitán con Sistemas, confirmando que nadie lo está usando.
- [ ] **Ubicaciones sin etiqueta pegada: desactivadas** (Almacén → Ubicaciones). Si alguna se queda y tiene mercancía, **asígnale al menos un producto real**. ⛔ **Todo cambio de ubicaciones va ANTES de abrir el folio**: la cola de anaqueles se arma una sola vez (con el primer «Iniciar conteo» o al abrir el detalle del folio) y lo que cambie después ya no entra.
- [ ] **El folio de inventario TOTAL está abierto** (ver §5, paso 1), ya con la tienda cerrada.
- [ ] **El equipo está asignado al folio** (contadores y supervisores).
- [ ] **Cada supervisor sabe su zona** (lista impresa: 2 en tienda, 1 en bodega). Hoy el sistema le muestra todo el folio; él atiende sólo su zona y el capitán ve todo.
- [ ] **Cada teléfono abrió la pantalla de conteo con señal al menos una vez** (para que descargue el catálogo).
- [ ] **Cada anaquel con su etiqueta de código de barras visible.**
- [ ] **Cargadores y teléfonos de repuesto** a la mano; un responsable de ellos.
- [ ] **Lista impresa** de personas con su papel, para la mesa.

---

## 4. Si eres CONTADOR — paso a paso

**Dónde:** en el teléfono, menú **Almacén → Conteo de inventario**.

1. **Elige el folio.** Sólo te aparecen los folios en los que estás asignado. Si no aparece ninguno («No tienes folios para contar»), avisa al supervisor: no estás asignado.
2. **Toca «Iniciar conteo».** Queda registrada tu hora de entrada.
3. **El sistema te da un anaquel.** Tú no lo eliges. Ve a ese anaquel y **confirma que el código de su etiqueta es el que dice la pantalla**. Si no coincide, no cuentes: avisa al supervisor. No escanees la etiqueta del anaquel en el campo del producto.
4. **Escanea** el código de barras del producto (o tecléalo; también acepta el SKU o el nombre).
   - Si el sistema reconoce **un** producto, lo muestra: **confirma que es el que tienes en la mano**, con su sabor y su tamaño.
   - Si reconoce **varios**, te pregunta cuál: elige el que tienes en la mano.
   - Si dice **«Código no reconocido»**, intenta teclear el nombre; si no aparece, apártalo y avisa al supervisor.
5. **Teclea la cantidad** y **elige la unidad** que de verdad estás contando (piezas, cajas, paquetes, kilos).
   - Si cuentas en **cajas**, la pantalla te muestra la cuenta, por ejemplo «3 CJA × 24 = 72». **Revísala:** si dice «× 1» o un número que no te parece, **avisa al supervisor** antes de seguir.
   - Una **caja abierta** se cuenta por pieza.
6. **Confirma.** La captura se guarda en tu teléfono y sube sola.
7. **Cuenta TODO ese producto en el anaquel antes de capturarlo** (frente, fondo y todas las repisas), y captúralo una sola vez.
   - **Si después encuentras más del mismo en el mismo anaquel:** captura **sólo lo que encontraste**. La pantalla dice «reemplazó tu captura de 12» y te ofrece el botón **«Sumar: 12 + 6 = 18»**: **tócalo**. Si no lo tocas, se pierden las 12.
   - **Si te equivocaste de número:** captura el número bueno y **no** toques «Sumar» (o usa «Corregir»).
   - Sin señal el botón no aparece hasta que vuelva: **anota en papel** lo que encontraste y súmalo al regresar la señal.
   - **Mismo producto en otro anaquel:** se **suma** solo (el producto está en dos lugares) y la pantalla te avisa dónde más se contó, sin decirte cuánto.
8. **¿Te equivocaste?** En la lista de lo que acabas de contar tienes **«Corregir»** y **«Borrar»**. ⚠️ **Hazlo sólo con señal.**
9. **Cuando el anaquel esté completo, toca «Terminé» en ese momento.** Nunca te quedes con un anaquel ya contado. Te llega el siguiente: **puede ser de la segunda vuelta** (alguien más ya contó ahí la primera): no importa, cuéntalo igual, a ciegas. El sistema nunca te da la segunda vuelta de un anaquel que tú contaste.
10. **Comida:** antes de ir, **termina tu anaquel y toca «Terminé»**. Al regresar, sigue con el que te tocó.
11. **Si el supervisor anuncia «¡Fase 2!»:** toca la bandera **«Terminar»** y luego **«Volver a contar esta fase»**, hasta que tu pantalla diga **Fase 2**. Sigue contando.
12. **Si la barra dice «No quedan racks libres»** o **«Sin rack»**, avisa al supervisor: te va a poner de recontador (§4b).
13. **Al final del día, toca «Terminar»** para cerrar tu jornada. Antes, **mira que no te queden capturas sin subir**.

**El sistema no te deja contar en la segunda vuelta un producto que tú contaste en la primera**: si te lo rechaza, es correcto. Sigue con lo demás y avisa al supervisor para que lo cuente otra persona.

### Lo que puede pasarte y qué haces

| Te pasa | Qué haces |
|---|---|
| Ves la etiqueta **«sin unidad»** en todos los productos | **Ignórala.** Es un defecto conocido de la pantalla; no significa nada. Elige la unidad igual |
| El avance dice **«0/0»** | Es que no pudo leer el avance, no que vas en cero. Revisa tu señal; se corrige solo |
| Se fue la señal | Sigue contando. **No corrijas ni borres** hasta que vuelva. Cuando vuelva, todo sube solo |
| El número de capturas sin subir **no baja** aunque tienes señal | Avisa al supervisor. **No cierres sesión ni borres nada** |
| Se te acabó la batería | Cambia de teléfono con el supervisor. Lo que capturaste está guardado en el teléfono viejo: no lo apagues sin avisar |
| Tienes que irte a media tarea | **Toca «Terminé» en tu anaquel antes de irte**, aunque te falte. Avisa al supervisor qué te faltó |

---

## 4b. Si eres RECONTADOR — los productos que nadie encontró (el «cuadre a cero»)

El folio **no avanza** hasta que **cada producto** tiene un conteo en esa vuelta. Lo que nadie encontró se busca y, si no está, **se captura 0 a propósito**. Eso es lo que hace que lo no contado no se quede en positivo. *(Procedimiento probado contra el sistema de hoy, 6 de 6 pruebas.)*

**Vuelta 1** (cuando ya no quedan anaqueles de la vuelta 1 por repartir):
1. Tu barra debe decir **«Sin rack»** o **«No quedan racks libres»**. ⛔ **Si tu barra muestra un código de anaquel (como BA03), NO captures ceros**: ese anaquel puede ser de la segunda vuelta y tu captura caería en la vuelta equivocada. Avisa al supervisor.
2. El supervisor te da la **hoja de «pasan a cero»** (impresa por Sistemas) o te dicta la lista del filtro **«Pendientes»**. Empieza por arriba: primero lo que sí se vendió.
3. **Busca cada producto** donde dice la hoja (o en toda la tienda si dice «sin ubicación»). Escanéalo y captura **la cantidad que encontraste**; **si no está, captura 0**. No recuentes un producto que diga que tú lo contaste.
4. Marca en la hoja: cantidad, «No está» o «Recontó», y tu nombre. Al acabar la lista, **entonces sí** toca «Terminé».

**Vuelta 2** (con la pantalla ya en **Fase 2**): igual, con la lista del filtro **«Contados»** que te da el supervisor (son los que no tienen segundo conteo). Puedes estar en cualquier anaquel o sin anaquel. **Lo hace una persona distinta de quien puso el primer conteo**: si el sistema te lo rechaza, pásaselo a otro recontador.

## 5. Si eres SUPERVISOR — paso a paso

**Dónde:** en tableta o computadora, menú **Almacén → Inventarios físicos**.

1. **Abrir el folio** (lo hace el capitán o el supervisor principal, una sola vez, con la tienda ya cerrada):
   - **«Abrir folio»** → **Almacén:** Yurécuaro.
   - **Tipo de conteo:** **Total**.
   - **Doble conteo ciego:** **encendido**.
   - **Congelar movimientos:** **encendido**.
   - **Umbral de recuento:** **5 %** (no lo dejes vacío; el sistema no abre sin él).
   - Toca **«Abrir»**. El sistema toma la foto de la existencia en ese momento: **por eso se abre ya con la tienda cerrada**, no antes.
2. **Asignar el equipo:** en la fila del folio, **«Asignar»** → **Contadores** (los ~23) y **Supervisores responsables**. ⚠️ **Ningún supervisor debe estar también como contador**: si alguien está como contador, el sistema le esconde las pantallas de supervisión de ese folio.
3. **Durante la primera vuelta**, abre el folio y mira **«Anaqueles»**:
   - Quién tiene cada anaquel, cuántos productos lleva y **hace cuánto no captura**. Arriba de 15 minutos aparece como **detenido**: ve a ver qué pasa (puede ser que se quedó sin señal, no que se detuvo).
   - **«En vivo»**: las capturas conforme entran, con quién y a qué hora. **No verás cantidades**: es a propósito.
   - **No toques «Calcular discrepancias» mientras se cuenta.** Manda el folio a revisión y no hay vuelta atrás.
4. **Resuelve las dudas del piso**: códigos no reconocidos, cajas raras («× 1»), mercancía que no es de la tienda, dos productos que se parecen.
5. **La segunda vuelta empieza sola, anaquel por anaquel**: cuando alguien toca «Terminé» en un anaquel de la vuelta 1, su vuelta 2 queda libre y la cola se la da a **otra persona**. No hay botón para iniciarla y **nadie espera** a que los demás terminen. Tú cuidas que cada quien toque «Terminé» al acabar.
6. **La comida, en dos turnos**: el capitán la da cuando en «Anaqueles» ya no quedan de la vuelta 1 por empezar.
7. **Los ceros de la vuelta 1** (cuando ya no quedan anaqueles de la vuelta 1 por repartir): quien vea «Sin rack» / «No quedan racks libres» pasa a **recontador** (§4b). Pide a Sistemas la hoja de «pasan a cero» o usa el filtro **«Pendientes»**. Cada producto: cantidad encontrada o **0 a propósito**, siempre por alguien que no lo contó.
   - **Los dos casos que revisa el supervisor al cerrar cada vuelta:** (a) **Kepler dice que hay y nadie lo contó** → hoja de «pasan a cero» (arriba). (b) **Se contó y Kepler no lo tiene** (o dice 0 o negativo) → **lista de sobrantes**, que Sistemas saca con `cierre-negativos-y-sobrantes.js <FOLIO> --vuelta=N`: manda a **otra persona** a verlo físicamente (¿es ese producto, esa unidad, es de la tienda o es devolución/ajeno?). Lo que se confirme pasa a la conciliación con su causa. Un producto que no estaba en la lista del folio **sí se puede capturar**: el sistema lo agrega solo.
8. **Avanzar el folio a Fase 2**: cuando diga **«100 % cubierto»**, toca **«Avanzar a Fase 2 (conteo ciego)»**. Si sale la lista de faltantes, mándalos contar o, sólo con el OK del capitán y el motivo en la bitácora, **«Avanzar igual»**. Con 99.9 % o menos **no hay botón**: faltan productos; usa «Pendientes». Antes de avanzar: **muestra de tu zona** y **acta de cobertura** firmadas (§10). **Al avanzar, anuncia «¡Fase 2!»**: todos tocan «Terminar» y «Volver a contar esta fase» hasta ver **Fase 2**.
9. **Los ceros de la vuelta 2**: filtro **«Contados»** (los que no tienen segundo conteo); un recontador **distinto** de quien puso el primero captura la cantidad o 0. Con 100 % toca **«Cerrar conteo y revisar»**.
10. **Revisión de diferencias** (al terminar la segunda vuelta): el sistema compara las dos vueltas solo.
   - Donde coinciden, queda confirmado.
   - Donde no coinciden, o se alejan mucho de lo esperado, aparece como **diferencia**: mándala a **recontar con alguien que no contó ese producto**.
   - Si después de recontar sigue sin cuadrar, **resuélvela a mano** con el lápiz: **cantidad final y motivo**.
11. **Reconciliar (cerrar)**: lo hace **una persona con la llave de cierre que NO contó ni resolvió diferencias**. Si el sistema no deja cerrar, te dice por qué (falta contar algo, hay diferencias abiertas, etc.). ⛔ **Después de reconciliar, nadie vuelve a tocar «Calcular discrepancias»**: hoy reabre el folio y el ajuste se aplicaría dos veces.
12. **Después del cierre**: el archivo para Kepler lo genera Sistemas y alguien lo captura en Kepler. **Hasta que se capture, el inventario no está terminado.**

### Lo que NO hace el supervisor

- No cuenta su propia zona.
- No le dice a los contadores cuánto «debería» haber.
- No cierra el inventario si contó o resolvió diferencias.
- No usa la pantalla de «Equipos por pasillo»: **el reparto lo hace solo la cola de anaqueles**.
- **No cancela el folio**: si algo grave pasa, se habla con el capitán y con Sistemas.

---

## 6. Si eres el ENCARGADO DE LA TIENDA

- **Tu papel es de testigo y guía**: conoces dónde está cada cosa. Ayudas a encontrar mercancía, abres bodegas y resuelves dudas de producto.
- **No cuentas tu tienda**, no capturas ni apruebas el ajuste. Es la regla que hace confiable el resultado.
- Antes de empezar: tienda cerrada, nada entra ni sale; mercancía dañada, devoluciones y lo que no es de la tienda, **apartado y con letrero**.
- Al final: firmas el acta junto con el capitán.

---

## 7. Si eres el CAPITÁN

- Abres el día con las cinco reglas de oro.
- Decides las excepciones: «avanzar igual», alguien que se tiene que ir, un producto que nadie reconoce.
- Llevas la **bitácora de la mesa**: hora de inicio de cada vuelta, excepciones y sus motivos.
- Al final: verificas que el folio quedó **reconciliado** y que Sistemas tiene lo necesario para capturar en Kepler.

---

## 8. Defectos conocidos de hoy (para no sorprenderse)

| Defecto | Cómo se evita mañana | Cuándo se corrige |
|---|---|---|
| La etiqueta «sin unidad» sale en todos los productos | Ignorarla | Ya corregido; sale en la siguiente versión |
| El avance dice «0/0» si no pudo leerse | Revisar la señal; se corrige solo | Ya corregido; siguiente versión |
| Sin señal, una corrección puede perder contra la captura vieja | **No corregir ni borrar sin señal** | En corrección |
| Una captura que el servidor rechaza se queda «sin subir» para siempre | Avisar al supervisor si el número no baja | En corrección |
| No hay botón para liberar un anaquel de alguien que se fue | **«Terminé» antes de irse** | En corrección |
| «Calcular discrepancias» reabre un folio ya reconciliado y el ajuste se aplicaría dos veces | **Después de reconciliar, nadie lo vuelve a tocar** | Corregido; siguiente versión |

---

## 9. Qué vamos a medir mañana

Con el conteo de mañana se medirá, por primera vez con datos reales, **cuántas capturas hace una persona por hora, cuánto tarda cada anaquel y cuántas veces tuvo que intervenir un supervisor**. Con eso se calcula cuánta gente hace falta en las demás tiendas. Por eso importa **trabajar con señal**: el sistema registra la hora en que cada captura llega.

---

## 10. Formatos para imprimir

### Acta de corte
La genera Sistemas a la hora de corte: el último documento de cada tipo antes del corte, el primero después y lo que está en tránsito. Se imprime y la firman el capitán y el encargado, con la hora.

### Acta de cobertura (al terminar cada vuelta)

| Condición | Cifra | ¿Cumplida? |
|---|---|---|
| 1. Todos los anaqueles cerrados, incluidos los vacíos | __ de __ | |
| 2. Cada producto de «pasan a cero» recontado por otra persona | __ de __ | |
| 3. Sobrantes revisados | __ de __ | |
| 4. Lo que está fuera del recorrido declarado: tránsito, camionetas, mercancía de terceros | sí / no | |
| 5. Muestra por zona aprobada (tienda y bodega) | __ de 2 | |

Sin las cinco cumplidas no se avanza. Firman: capitán y supervisores.

### Muestra por zona (un supervisor por zona)
Por zona, 20 productos: 10 al azar y 10 de los más caros o que se confunden. La mitad del anaquel a la pantalla (lo que ves está capturado) y la mitad de la pantalla al anaquel (lo capturado existe). **Si fallan más de 2 de 20, esa zona se recuenta entera con otro equipo.**

| # | Producto | Sentido | Anaquel | ¿Coincide? |
|---|---|---|---|---|
| 1 | | | | |

### Orden de investigación de una diferencia
1. Recontar con otra persona.
2. Documento del lado equivocado del corte (ver el acta de corte).
3. Unidad o caja mal convertida.
4. Producto parecido: faltante de uno y sobrante de otro del mismo tipo.
5. Está en otro anaquel o en otra sucursal.
6. Error de captura.
7. Merma conocida no registrada: caducidad o daño.
8. Lo que queda es **merma desconocida**, declarada con su monto.

### Bitácora de excepciones (la lleva la mesa)

| Hora | Qué pasó | Quién decidió | Motivo |
|---|---|---|---|
| | | | |
