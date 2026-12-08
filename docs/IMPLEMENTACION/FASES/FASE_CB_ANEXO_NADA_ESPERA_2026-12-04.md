# `[CB.62]` Anexo — El motor escribe TODAS las comisiones. Nadie captura, no hay botón.

> **OBJETIVO** · Que cada cargo de comisión que cobra el banco se vuelva solicitud, gasto y pago en
> Kepler **solo, conforme va llegando**: sin que nadie lo capture, sin botón que apretar y sin
> esperar a ninguna persona ni área. **Finanzas observa: no captura y no opera.**
>
> **MÉTRICA** · HOY (2026-12-04): de 1,632 cargos de la descarga, **la Suite escribió el 2.2 %** y
> **Finanzas capturó a mano el 81.5 %**; la última corrida del motor dice **«0 de 6 escritos»** y la
> repite cada 60 s. → **META**: 100 % de los cargos posteriores al corte escritos por el motor, y
> **cero** cargos detenidos sin un dueño con nombre.
>
> **CAPA TOPE** C3 · **ÁREA** Finanzas / Bancos · **ESTADO** 🔨 · **DUEÑO** ⬜ falta · **CIERRE** ⬜ falta
>
> **Con qué se midió** · `pg-prod`, `system_identifier 7688376744939610156`, **sólo lectura**, el
> 2026-12-04, con el código de `origin/main` (`84e10d415`) extraído aparte — no con el árbol de
> trabajo, para que lo medido sea lo que corre. Ventana 2026-10-20 → 2026-12-04: la descarga **no
> tiene nada antes del 20-oct**, y por eso pedir 45 o 120 días da el mismo resultado.

---

## 1. La decisión que cambia el diseño

| # | Lo que se pidió (cita) | Fecha | Efecto |
|---|---|---|---|
| 1 | «necesito que este proceso se haga 100% automatizado sin intervención humana» | 2026-12-04 | El objetivo deja de ser destrabar el represamiento |
| 2 | «hoy se espera aprobación humana con clics o esperando a Finanzas; hoy nada debe esperar» | 2026-12-04 | Amplía a toda espera: clics, Finanzas **y** la captura del depósito en la sucursal |
| 3 | ✅ **D1 FIRMADA por Edgar** — «arranquemos con todas. **nadie captura ninguna comisión, todas las genera este motor, no existe botón.** todo es en automático conforme vayan llegando» | 2026-12-04 | **Invierte el diseño**: la Suite deja de ser seguidora y pasa a ser la única que escribe |
| 4 | ✅ **D3 FIRMADA por Edgar** — «**finanzas ya no se encarga de esto. solo observa**» | 2026-12-04 | Cierra el último freno: ningún pendiente de esta fase puede volver a apuntar a Finanzas |

**Qué deroga.** El marco del anexo del 2026-12-01 (*«lo represado es casi todo captura manual sin
terminar»*) queda derogado: describía el cuello con las cifras de ese día y con Finanzas capturando.
Sus items siguen vigentes; lo que se reemplaza es el marco, el orden y **el significado de los
candados** (§2).

---

## 2. ⭐⭐ Lo que D1 invierte: los candados cambian de sentido

El motor de hoy está construido para **no pisar a Finanzas**. `candadosDelDia` tiene tres, y los
tres convierten *«Finanzas ya tiene algo de ese día»* en **«no escribas, para siempre»**:

1. todos sus cargos tienen su `X-D-26` capturado → `ya_en_kepler`;
2. alguno tiene pago, o una comisión ya es renglón `611-003` de un documento de Finanzas → `parcial`;
3. Finanzas tiene **cualquier** solicitud o gasto a un banco de esa sucursal fechado ese día, aunque
   no case → `parcial`.

⛔ **Con D1 firmada, esa regla deja de ser un candado y pasa a ser una trampa.** Si nadie captura,
un documento de Finanzas con fecha posterior al corte ya no es «el trabajo hecho por otro»: es una
**anomalía**, y frenar el día para siempre es exactamente la espera que D1 prohíbe.

**El cambio, dicho con precisión:**

| | Antes del corte de esa cuenta | Después del corte |
|---|---|---|
| Finanzas tiene el día completo | `ya_en_kepler` — **no se escribe** (es historia suya) | **no debería existir**: se escribe lo que falte y se **reporta** con dueño |
| Finanzas tiene el día a medias | `parcial` — espera | el motor **completa** lo que falta y reporta la anomalía |
| Nadie tiene nada | `lista` — se escribe | `lista` — se escribe |

⭐ **El mecanismo del corte ya existe y está poblado**: `finance.bank_accounts.comisiones_kepler_desde`,
una fecha **por cuenta**. Medido hoy: **las 20 cuentas con etiqueta tienen fecha**, ninguna en `NULL`,
entre el 2026-10-31 y el 2026-11-27. D1 no pide inventar el mecanismo: pide **mover esa fecha** al
día en que Finanzas deja de capturar, y cambiar qué significa cruzarla.

### ⭐⭐ Y el rol de Finanzas queda escrito: **observa, no opera**

> *«finanzas ya no se encarga de esto. solo observa»* — Edgar, 2026-12-04 (**D3**)

Eso cierra D3 y **cambia de dueño el rezago**: después del corte, ninguna espera de esta fase
puede volver a apuntar a Finanzas. Lo único que sigue apuntando a una persona es el **GRANT**
(Sistemas). Lo que Finanzas hace con la pantalla es **ver y escalar**, y por eso lo no escrito
tiene que verse **con el nombre de quién lo destraba** (`[CB.62.42]`), nunca como silencio.

⛔ **Tiene una consecuencia que NO se resuelve quitando un permiso.** Los dos endpoints que
escriben (`POST generar` y `POST terminar-finanzas`) están guardados por
`Permission.FINANCE_BANK_GESTIONAR`, y esa clave **gobierna todo Bancos**: medido en
`origin/main`, **41 usos en 8 controladores** (conciliación, captura, estado de cuenta,
traspasos entre cuentas, Caja General, Maat, feed-notify). Quitarla para apagar la escritura de
comisiones apagaría el módulo entero. ⭐ **Entonces lo que se retira es la capacidad, no la
llave**: los endpoints de escritura dejan de existir (`[CB.62.41]`, **D6**). Un botón escondido
con el endpoint vivo no es «Finanzas sólo observa».

---

## 3. El universo medido, y el trabajo

Son dos números distintos y se dicen distintos.

**El universo** — todo lo que el banco cobró por terminal en la ventana: **1,632 cargos**,
**$156,140.67** en 255 días de venta, más **$25,011.15** en 154 bloques que aún no llegan a ser un día.

**Los cinco montones** que publica el propio motor (no se enciman y suman 1,632):

| montón | cargos | % | con D1, ¿qué pasa con él? |
|---|---:|---:|---|
| `ya_en_kepler` | 1,330 | 81.5 % | **desaparece hacia adelante**: nadie capturará. Lo anterior al corte queda como historia |
| `esperando_sucursal` | 116 | 7.1 % | **deja de esperar**: la terminal dice la sucursal (`[CB.62.33]`) |
| `gasto_capturado_sin_pago` | 84 | 5.1 % | **rezago**: se termina con `[CB.62.11b]`, no vuelve a aparecer |
| `por_revisar` | 66 | 4.0 % | baja a 2 bloques, que son un empate real y se declaran |
| `listos` | 36 | 2.2 % | **es todo lo que el motor escribe hoy** — y en la última corrida escribió 0 |

**El trabajo de la Suite hoy** (`finance.bank_commission_kepler_days`): **91 días escritos**, **4 en
reintento ($1,144.45)**. Hoy escribió 29, nueve de ellos terminando gastos sin pagar de Finanzas.

**El trabajo manual que D1 elimina** (medido ago–nov en el anexo anterior): del orden de **300 gastos
y 1,500 pagos al mes** capturados a mano.

---

## 4. Lo que creíamos, y lo que midió prod

| # | Lo que decía | Lo que midió prod el 2026-12-04 |
|---|---|---|
| 1 | «el motor ya escribe solo; falta alcance» | Escribe, **pero su última corrida dice `0 de 6` y la repite cada 60 s**. Los 6 llevan 22–26 intentos |
| 2 | «lo detenido espera a Finanzas o a la sucursal» | De los 6, **2 no esperan a nadie** (defecto) y **otros 2 nunca se intentaron**, sin dejar un solo renglón |
| 3 | «el tope se arregló subiéndolo a 20» | La **08 lleva 31 solicitudes `SUITE SG-` hoy contra un tope de 20, y sólo 10 son de comisiones**: el cupo se lo comió otro carril |
| 4 | «`COMISIONES_AUTO_DIAS=75` amplía la ventana» | Vale 45 (dos techos), **y da igual**: no hay descarga antes del 20-oct. El número miente, hoy sin costo |
| 5 | «el reintento se resuelve solo» | `next_at = null` en los 4: **sin espera entre intentos**, indefinidamente |
| 6 | «la Suite depende de Finanzas para proyecto y departamento» | **Falso**: salen de la **plantilla** de cada sucursal, y el armador **se niega a copiarlas de otra**. Medido: **plantilla en 255 de 255 días** y **0 días rechazados** |

⭐ **El control de esos dos últimos números**, porque un 255/255 y un 0 se auditan antes de
publicarse: el mismo instrumento **sí** sabe refusar — devolvió **154 bloques por revisar** y
**22 días `parcial`** en la misma corrida. No es un instrumento que diga que sí a todo.

---

## 5. Las esperas, con su dueño y su precio

| # | Qué espera | Cuánto (hoy) | A quién | Con D1 |
|---|---|---|---|---|
| **E1** | el **tope diario del carril**, gastado por otro proceso | 2 días de la 08, **$4,978.77**, **sin renglón en la bitácora** | **a nadie — defecto** | se quita: contar por carril |
| **E2** | la solicitud de Finanzas que la Suite **continúa**: el ODS dice un importe y Kepler otro | 2 días, **$459.70**, **61 intentos** (medido 2026-12-04; iban en 26) | **a nadie — defecto** | ✅ **sin causa desde `[CB.62.36]`**: la Suite escribe la suya. Las dos solicitudes son de Finanzas (`0000233`, `0000156`) y **cambiaron en Kepler** después de leerlas |
| **E3** | el **GRANT de Kepler** que se rompe cada mes (la 05 niega `kdc22610`) | 1 día, **$271.62** | **Sistemas** | sigue: `[CB.62.28]` |
| **E4** | renglón de Finanzas **sin proyecto ni departamento** (la 07, solicitud `0000208`) | 1 día, **$413.13**, 57 intentos | ~~Finanzas~~ | ✅ **sin causa desde `[CB.62.36]`**: la Suite usa su plantilla. Medido: la nuestra (`0000128`) trae proyecto y departamento en sus **3 de 3** renglones |
| **E5** | el **depósito `U-A-5`** de la sucursal | 154 bloques, **$25,011.15** | **la sucursal** | se quita: la terminal dice la sucursal (662 aciertos / 0 errores, placebo 14.5 %) |
| **E6** | gasto de Finanzas **sin pagos** | 19 días, **$9,895.61** | ~~Finanzas~~ → **el motor** | con D3 Finanzas no lo termina: lo **cierra el motor** y caduca (`[CB.62.39]`) |
| **E7** | documento de Finanzas de ese día **con otro importe** | 3 días, **$700.05** | ~~Finanzas~~ | ✅ **construido el 2026-12-04** (`[CB.62.38]`): se escribe y se **reporta** con su folio; ya no frena |
| **E8** | que Finanzas **deje de capturar** | 1,330 cargos (81.5 %) | ~~Edgar~~ | ✅ **decidido: deja de capturar** |

⭐ **Con D1 y D3, cuatro de las ocho esperas (E2, E4, E7 y E8) dejan de existir por diseño, no
por código** — y **E6 cambia de dueño**: la cierra el motor. De las ocho queda una sola apuntando
a una persona: **E3, el GRANT, a Sistemas**.

---

## 6. El plan por capas

> Regla del método: **una capa no sube hasta que la de abajo tiene árbitro verificado.**

### C0 — el dato que el motor necesita para decidir solo

| # | Qué | Estado medido hoy | Árbitro |
|---|---|---|---|
| `C0.1` | **La sucursal de cada cargo** | ✅ derivable sin el depósito: 10 terminales, una sucursal cada una | leave-one-out **662 / 0**; placebo con la terminal vecina **14.5 %** |
| `C0.2` | **El día de venta** | ⛔ **NO derivable**: desfase por cuenta+día **66.6 %**, día hábil anterior **66.5 %** | se usa **la fecha del cargo**, que es un hecho, y el documento lo **declara** (`CARGO`, no `VTA`) |
| `C0.3` | **Proyecto y departamento** | ✅ propios: **plantilla en 255 de 255 días** | el armador **rechaza** copiarlos de otra sucursal |
| `C0.4` | **La fecha de corte por cuenta** | ✅ existe y poblada: **20 de 20 cuentas**, ninguna `NULL` | `finance.bank_accounts.comisiones_kepler_desde` |
| `C0.5` | **El motor puede armar el documento** | ✅ **0 días rechazados** de 255 | control: el mismo instrumento refusó 154 bloques y 22 días `parcial` |
| `[CB.62.37]` | ⬜ **Cuánto de lo que capturó Finanzas habría podido escribir la Suite**, por sucursal | ⬜ NO MEDIDO | hace falta para dimensionar el corte, no para decidirlo |

⭐ **C0 está cerrado salvo `[CB.62.37]`**, que es dimensionamiento. Se puede subir a C1.

### C1 — el dominio: quitar las esperas que no esperan a nadie

| # | Item | Criterio verificable |
|---|---|---|
| `[CB.62.29]` | 🧪 **El tope cuenta SU carril** (`tope_alcance: 'acreedor'`) y el motor **publica por qué no escribió**, agrupado y con su cuenta | Un día de la 08 escrito con 31 solicitudes `SUITE SG-` ya puestas ese día; el log deja de decir «0 de 6» sin motivo |
| `[CB.62.33]` | 🧪 **La sucursal la dice la terminal**; el día se fecha con el **cargo** y el documento lo **declara** | `por_revisar` de 154 bloques a 2; `esperando_sucursal` a 0; el primer gasto por este camino, visto en Kepler |
| `[CB.62.35]` | 🧪 **El reintento tiene freno**: `next_at` siempre con valor y tope de 6 intentos; al agotarlo el día pasa a `declarado` **con dueño** y deja de reintentarse. ⛔ **La causa, medida:** la columna `next_at` **y su índice `(tenant_id, estado, next_at)`** existían desde que nació la tabla y **ningún renglón de código los tocaba** | ✅ **Medido contra prod, sólo lectura (2026-12-04):** el predicado nuevo declara los **4** días detenidos ($1,144.45) —que hoy ya van en **27 a 31** intentos, no 22 a 26: siguen quemando— y **cada uno sale con dueño con nombre** (Sistemas · Compras · el motor ×2). **Control**: 91 filas bajo el tope contra 4 encima, así que discrimina. **Prueba negativa corrida**: con el tope y el clasificador rotos a propósito, 4 de 11 pruebas en rojo; restaurado, 11 en verde |
| `[CB.62.36]` | 🧪 **La Suite deja de ADOPTAR la solicitud de Finanzas**: escribe la suya, con su plantilla. ⭐⭐ **Y la medición mostró que esa adopción era la CAUSA de E2 y E4, no una ayuda**: de los 4 días detenidos, **3 esperaban a una solicitud que no es nuestra** (`kdm1.c26` sin `SUITE SG-`). ⛔ La ajena **no se toca ni se borra**: se **nombra** en la bitácora con su folio y con quién la cierra. ⚠️ El camino `terminarDeFinanzas` **no se borra: se acota** — sobrevive sólo como carril de cierre del rezago anterior al corte (`[CB.62.39]`) y caduca con él | ✅ **Construido y probado** (6 pruebas nuevas, 179 verdes en el módulo; **prueba negativa corrida**: 5 de 6 en rojo al romperlo). El predicado de la migración que los devuelve a la cola, **corrido como SELECT contra prod**: devuelve **3 ($872.83)** y **deja 1** —el de la 05, que espera al GRANT (E3) y cuya causa sigue viva—, o sea discrimina. ⬜ Falta el canario: el día 07/2026-11-23 escrito sin tocar la solicitud 0000208, y E2 y E4 fuera de la bitácora |
| `[CB.62.36c]` | 🧪 **Cada folio se atribuye a quien lo escribió**: un documento de ese día puede ser de la **Suite** (un reintento anterior), y llamarle «de Finanzas» es afirmar lo que no es. *Medido el 2026-12-05: la 02 del 31-oct tiene 3 documentos `GB004` de esa fecha y **uno es nuestro** (`solicitud 0000398`, $586.13).* Además, el filtro que evitaba nombrar dos veces la solicitud continuada **nunca filtró nada** (comparaba el folio pelado con la etiqueta entera), y su prueba estaba verde porque le pasaban un dato que la consulta no produce. El **freno no cambia**: lo propio frena igual. |
| `[CB.62.45]` | ✅ **El origen del día llega hasta la bitácora, y diez centavos dejan de parar un día.** El armador separa los días por origen y la bitácora no podía guardarlo: el segundo grupo se ignoraba en silencio (**$13,325.50** de los $16,273.96 tienen su depósito capturado y cuadrando). Y la tolerancia del depósito pasa de medio centavo a **10**, medidos: 11 casos entran, 0 ambiguos; a un peso aparece el primer empate. Migración 20261205100337, **tramo 1 de 2**: la PK se cambia después de desplegar. ✅ **En prod el 2026-12-06** (`f34264186`): los dos únicos días que el motor escribió al encenderse son justo los dos que tenían su depósito a **10 ¢**, **$2,476.74 con IVA**; uno a $0.42 siguió afuera. ⬜ El camino `terminal` sigue sin ejercerse (123 de 123 son `deposito`). |

### C2 — el motor: escribir TODO, conforme llega

| # | Item | Criterio verificable |
|---|---|---|
| `[CB.62.38]` | 🧪 ⭐⭐ **El corte cambia de sentido** (§2): después de `comisiones_kepler_desde`, un documento de Finanzas de ese día **no frena**: el motor escribe lo que falte y **reporta la anomalía con su folio**. ⛔ Se levanta **1 candado de 3**, y es el que no protege de nada: los otros dos frenan porque escribir duplicaría un pago o un gasto, y eso vale antes y después del corte | ✅ **Construido y probado** (12 pruebas nuevas, 191 verdes; **prueba negativa corrida**: 4 en rojo al marcar también el candado que duplica y al escribir la nota siempre). ⭐ **La negativa del corte no hubo que inventarla**: un día ANTERIOR pasa el candado y después lo apaga `dialDeD3Cierra`, que no cambió — el candado **se mueve, no se quita**. ⬜ Falta el canario: un día posterior al corte con documento de Finanzas, escrito y reportado |
| `[CB.62.39]` | ⬜ **El rezago lo cierra el MOTOR, no Finanzas** (D3): los 19 días con gasto de Finanzas sin pagos (`[CB.62.11b]`) y los 22 `parcial`. Es el único uso que sobrevive del camino de continuación, y caduca al cerrarse | `gasto_capturado_sin_pago` y `parcial` llegan a 0 para fechas anteriores al corte, o cada uno queda con dueño. ⚠️ **Dos de esos días no pueden cuadrar solos** (el ODS dice $457.98 y Kepler $581.91; el ODS dice 2026-11-28 y Kepler 2026-11-30): salen por el tope de intentos de `[CB.62.35]`, **declarados**, no reintentando para siempre |
| `[CB.62.28]` | ⬜ **El GRANT mensual deja de romperse** o se detecta y se pide solo, con dueño | Enero pasa sin que ninguna sucursal caiga por permiso |
| `[CB.62.43]` | ⬜ **Deuda con nombre (ADR-056)**: la misma política de reintento vive dos veces — `ESPERAS_GASTO_MIN` en el carril de vales y `comisiones-kepler.reintento.ts` acá. No se unificaron de entrada porque **terminan distinto**: allá en `stuck` («lo reintenta una persona»), acá en `declarado` («espera a X»), y con D3 el de allá no sirve. Unificarlas en `libs/` exige decidir cuál gana | Una sola pieza, con las dos salidas, usada por los dos carriles |
| `[CB.62.44]` | ⬜ **Hueco que apareció al poner el freno**: un día que queda en `escribiendo` porque el proceso murió a mitad **no lo retoma nadie** — `escribiendo` no es retomable, a propósito, y ahora tampoco tiene cita. Hoy no hay ninguno; que no haya no es que no pueda haber | Un día en `escribiendo` más viejo que N minutos se declara o se retoma, con su prueba |
| `[CB.62.40]` | ⬜ **Ningún cargo sin destino**: cada cargo de la descarga está escrito, es rezago anterior al corte, o tiene **dueño con nombre**. Ninguno en silencio | Una consulta publica los cinco montones y **la suma cuadra con los cargos de la descarga**; `por_revisar` sin dueño = 0 |
| `[CB.62.46]` | ✅ 2026-12-07 **Los dos grupos del mismo día no comparten la solicitud**: la marca y la llave son del grupo (`llaveDelGrupo`), y los 7 días que se quedaron con los folios del otro grupo regresan a la cola. Edgar, 2026-12-07, con la pantalla de Comisiones ofreciendo «Generar en Kepler» para 7 días (≈ $1.7 mil): *«aquí aún pide escribir a mano cuando debe ser automático; nada debe pedir escribir a mano y nada debe estar rezagado»*. Medido en prod (sólo lectura): el motor SÍ los intentaba solo, con cada carga del banco, y fallaba siempre igual —«la factura debe 0.00 en Kepler»— hasta declararlos a los 6 intentos. La causa: desde `[CB.62.45]` un día puede tener dos grupos de cargos (con depósito capturado y ubicados por la terminal), pero la MARCA de la solicitud se armaba sólo con sucursal, día y acreedor; el grupo `terminal` encontraba en Kepler la solicitud del grupo `deposito` (misma marca), recibía su gasto («ya estaba») e intentaba pagar un gasto ya pagado. En **7 de 7** días con los dos grupos pasó lo mismo, y sus cargos seguían sin escribirse | El motor escribe los 7 días solo (bitácora `escrito` con su propia solicitud, su gasto y un pago por cargo), sin botón; la pantalla deja de ofrecer «Generar» para ellos |

### C3 — la pantalla: sin botones, es un tablero

> ⛔ Antes de tocarla, la skill `diseno` es obligatoria y van **las cinco preguntas por escrito**.

| # | Item | Criterio verificable |
|---|---|---|
| `[CB.62.41]` | ✅ **Se fueron los botones Y los endpoints de escribir.** «Generar» y «Terminar Finanzas» dejan de ser el camino: el motor ya corre por evento. ⛔ **Se retira la capacidad, no el permiso** — `FINANCE_BANK_GESTIONAR` gobierna 41 usos en 8 controladores de Bancos (§2). La pantalla pasa a **responder** «¿llegó todo, se escribió todo, y lo que no, de quién es?» | ✔ Ningún control que escriba · ✔ ningún endpoint de escritura (compuerta en el arranque) · ✔ el e2e verifica el **404** de los dos `POST` · ⬜ «un día recién llegado aparece escrito sin que nadie entre» **sigue NO MEDIDO**: el motor escribe 0 de 13 por causas propias (§6b) |
| `[CB.62.42]` | ⬜ **Lo que no se escribió se ve con su dueño y su monto**, agrupado por causa, no un renglón por día | Las 8 esperas de §5 se leen en la pantalla con su dueño; nada aparece como «por revisar» sin causa |

---

## 6b. `[CB.62.41]` Lo que reemplazó al botón, y las cinco preguntas (2026-12-07)

> *«la interfaz aún me pide "generar en kepler". te pide que todo sea 100 % automático»* — Edgar, 2026-12-07.
> Eso **firma D6**, que esperaba desde el 2026-12-04.

### Lo medido ese día, 10:01, antes de tocar nada

Los dos motores corren con cada aviso de la conciliación y **los dos escriben cero**:

| trabajo | latido | lo que publicó |
|---|---|---|
| `comisiones_kepler_auto` | `ok`, 0 filas | `0/13 escritos` · 9 días `declarado` + 4 apagados por D3 |
| `comisiones_terminar_finanzas_auto` | `ok`, 0 filas | `0/34 terminados` · «el gasto ya no tiene saldo» / «ya tiene pagos» |

⭐⭐ **Y ése es el argumento entero**: el botón llamaba al mismo `generar()`. Apretarlo habría corrido lo
mismo, contra los mismos candados, con el mismo resultado — **nada**. No era una capacidad: era una
promesa falsa, y encima trasladaba a quien mira la pantalla la culpa de que el trabajo no avanzara.

### ⛔ Pero quitar el botón sin más habría dejado algo PEOR

Una pantalla sin una sola acción, que tampoco dice **quién** hace el trabajo, se lee como abandonada.
Por eso entra el **testigo del motor**: `comisiones-kepler.motor.ts` lee el latido de los dos trabajos y
la propuesta lo trae en la misma lectura (dos llamadas podrían contradecirse por unos segundos).

⛔⛔ **La nota del motor viaja ENTERA.** `latirCron` marca `ok` cuando el job acepta que cero es
legítimo, así que un `ok` con cero escritos **no distingue** «no había nada que escribir» de «había 13 y
ninguno se pudo». Lo único que los separa es esa línea. Recortarla sería afirmar que lo que quedó fuera
no importaba, y es justo el caso en el que importa todo.

### Las cinco preguntas (skill `diseno` §0b), por escrito

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | **¿Qué ve al entrar, y en qué orden?** | Se conserva el orden que Edgar firmó el 2026-12-01: *¿dónde está atorada la comisión?* → el reparto a escala → la lista de trabajo. Lo único que cambia es **el renglón donde estaba el botón**: ahora dice qué espera y **qué hizo el motor la última vez**, con la edad de esa corrida |
| 2 | **¿Qué NO ve?** | «Generar en Kepler», «Ver cuáles se pueden terminar», «Escribir N en Kepler» y las **dos listas de resultado de un lote** — eran el eco de un clic, y ya no hay clic. ⛔ El porqué de cada día **no se perdió**: vive en la columna «Qué falta», que se llena sola |
| 3 | **¿Qué accesibilidad necesita?** | El latido con su **edad** (pastilla de frescura) y la nota **completa**, que es lo único que distingue los dos ceros. El estado no va sólo por color: el ícono cambia de forma y el texto dice qué pasó |
| 4 | **¿Está ligada a otro proceso?** | Sí: la dispara el **aviso de la conciliación**, que depende de que la descarga del banco se suba. Por eso el testigo dice «no ha corrido» y a quién avisar, en vez de callar |
| 5 | **¿Este proceso la debe ver?** | Sí, Bancos — pero **observando** (D3: *«finanzas ya no se encarga de esto. solo observa»*). Operar ya no le toca, y ahora la pantalla tampoco se lo ofrece |

### ⬜ Lo que esto NO arregla, dicho antes de que alguien lo suponga

**El motor escribe 0 de 13 por causas propias, no por falta de botón.** Retirar los controles hace que la
pantalla **diga** eso en vez de ofrecer un remedio que no remedia; destrabarlo es otro trabajo:

- **7 días** `declarado` del camino `terminal`: los cierra `[CB.62.46]`, que mide que su marca en Kepler
  era la misma que la del grupo `deposito` y por eso adoptaban su gasto ya pagado;
- **2 días** esperando el `GRANT` de Sistemas en los Kepler de la 05 y la 02 (uno lleva **63 intentos**);
- **4 días** apagados por D3 — ésos están **bien**: son atraso de Finanzas anterior al cambio de manos.

---

## 6c. `[CB.62.47]` Los 13 días que quedaron parados, y por qué no se destraban solos (2026-12-07)

> Edgar, al ver la pantalla el 2026-12-07: *«¿y todo esto?»*; y al oír el diagnóstico: *«resolvámoslo»*.

⭐⭐ **Lo primero, porque cambia el tamaño del problema: es un atraso CERRADO, no una falla en curso.**
El día más nuevo que aparece frenado en la pantalla es el **01/12**. De ahí en adelante el motor escribió
todo solo — medido en la bitácora ese día: **02/12** ocho grupos, **03/12** cuatro, **04/12** nueve y
**07/12** nueve, **todos `escrito`**; el 05 y el 06 son sábado y domingo. O sea que desde que rige D1
**nadie vuelve a ganarle la mano al motor**, y lo que se ve es lo que quedó de antes. Para dimensionarlo
contra lo que sí funciona: el motor lleva escritos **$110,731.52 con IVA** ($95,458.13 sin IVA) en 145
grupos.

**Por qué están frenados.** Los frena el **candado 2** de `candadosDelDia`: alguien de Finanzas ya
capturó **parte** del día en Kepler, y la Suite se niega a escribir encima. ⛔ **El candado está bien y no se
levanta**: escribir encima duplicaría un pago o un gasto, y eso vale antes y después del corte (§2). Lo que
falta no es quitarlo, es **completar sólo lo que falta** sin tocar lo que Finanzas ya hizo.

### Las dos familias, que parecen una y necesitan cosas distintas

⚠️ **Procedencia de estas dos filas:** salen de leer los 13 renglones que la propia pantalla publica
(columna «Qué falta»), no de una consulta propia a prod. Se verificó que son internamente consistentes —en
los 13, la columna «Cargos» es exactamente lo que queda sin pagar: `cargos − pagos capturados`— pero
**el reparto por familia y sus montos están LEÍDOS, no medidos**, y el primer item de abajo es medirlos.

| | Familia | Días | Cargos sin escribir | Monto **con IVA** | Qué le falta de verdad |
|---|---|---:|---:|---:|---|
| **A** | **Parcial**: Finanzas pagó una parte del día y dejó el resto | 6 | 16 | ~$1,573 | Un gasto **nuestro** por el resto. No duplica: lo pagado ya tiene su `X-D-26` |
| **B** | **Provisión sin pagar**: Finanzas hizo el gasto con **todas** las comisiones y **no pagó ninguna** | 7 | 24 | ~$1,335 | El **pago** (`X-D-26`) contra el gasto que Finanzas ya tiene. ⛔ Escribir un segundo gasto **sí** duplicaría |

⭐ **La familia B ya está medida y publicada, lo que no tiene es acción.** Es
`resumen.gasto_capturado_sin_pago`, que nace en `comisiones-kepler.query.ts`, viaja hasta
`bank.service.ts` y tiene una prueba que exige que los cinco montones **sumen el total**. Nadie la
inventó para esto: estaba contada desde antes y nadie la destrabó.

### Lo que hay que construir, por capas

- **C0 `[CB.62.47.1]`** — **medir las dos familias contra prod**, no contra la pantalla: por cada uno de
  los 13 grupos, cuántas comisiones tienen `kepler_gasto`, cuántos cargos `kepler_pago`, y si la
  comisión y su IVA viajan **siempre juntos**. ⛔ Si un día tiene la comisión capturada y su IVA no, ninguna
  de las dos curas aplica tal cual y hay una tercera familia: **se declara antes de tocar código**.
- **C1 `[CB.62.47.2]`** — el candado 2 deja de ser «sí o no» y pasa a **decir qué cargos quedan
  libres**: los que no tienen ni `kepler_pago` ni `kepler_gasto`. Función pura, probada sola, con
  su caso negativo (un día entero capturado sigue frenado).
- **C2 `[CB.62.47.3]`** — el motor escribe **lo que falta**: familia A, su propio gasto por el resto;
  familia B, el pago contra el gasto de Finanzas, **sólo si su saldo vivo en `kdxe.c20` respalda el
  importe**. Ejercido contra Kepler vivo con `ROLLBACK` antes de encenderse.
- **C3 `[CB.62.47.4]`** — la pantalla deja de decir sólo «no se escribe encima» y dice **qué queda y de
  quién es**. Sin botón: lo escribe el motor (D6).

### ⛔⛔ CORREGIDO el mismo día: el reparto de arriba estaba apoyado en un rótulo que MIENTE

**No se borra la tabla de arriba: se deja para que se vea de qué tamaño es el error de fiarse de la pantalla.**
Al medir contra prod lo que la tabla había leído de la pantalla (el C0 que el propio item pedía), el reparto
**no se sostuvo**, y la causa resultó ser un defecto del motivo que la pantalla publica.

⛔ **El motivo decía «Finanzas ya capturó» de documentos que escribió la SUITE.** `RenglonGastoCapturado`
—el renglón 611-003 con el que el candado 2 decide— llevaba sucursal, folio, fecha e importe y **no llevaba
dueño**, así que el texto atribuía a Finanzas todo lo que encontrara. Es **exactamente** el defecto que
`[CB.62.36c]` ya había corregido para el candado 3, y que a éste le faltaba. Lo arregla `[CB.62.48]`.

**El corte real de los 13 días, medido en Kepler el 2026-12-07** (marca `SUITE SG-` en `kdm1.c26`):

| | Qué los frena | Días | Cuál es la cura |
|---|---|---:|---|
| **1** | **Un gasto de la PROPIA SUITE** — Canindo 01/12 y 23/11, Morelia Madero 01/12, 28/11 y 26/11 | **5** | Ninguna de las dos firmadas. Es la Suite frenándose contra su propio documento: **hay que medir por qué**, y es lo que sigue |
| **2** | Un gasto de **Finanzas del MISMO día** — Canindo 20, 21 y 22/11; La Piedad Abastos 22/11 | **4** | ⭐ **Acá sí** aplican D7 y D8 |
| **3** | Un gasto de **Finanzas de OTRO día** (todos del 23/11, frenados por gastos del 21 o 22) | **4** | ⭐ **Ninguna: es correcto.** Ver abajo |

⭐ **Y una retractación, porque el error de en medio también enseña.** Al ver el grupo 3 se concluyó que era un
**falso positivo** —«un documento no puede ser el duplicado de dos días»— y se propuso estrechar la ventana de
±7 días del cruce. **Era falso.** Al leer `cruzarConGastos` se ve que el pareo es **uno a uno por RENGLÓN**
(un `Set` de usados impide que un renglón case dos veces) y que elige **la fecha más cercana**; y la ventana
ancha es deliberada y documentada, porque Finanzas captura días después y **junta varios días en un gasto**
(el gasto 0000317 de La Piedad Abastos tiene dos renglones, $106.18 y $72.14, uno por día). Estrecharla habría
**roto un candado que funciona**. ⛔ La lección, que vale más que el caso: **una coincidencia que parece imposible
se contrasta contra el algoritmo antes de llamarla defecto.**

### ⭐⭐ Y el corte definitivo de los 13, medido en la cuenta por pagar de Kepler

**Los 13 renglones piden algo de verdad: ninguno está completo.** Se midió el saldo vivo (`kdxe.c20`) de cada
gasto que frena, no el texto de la pantalla:

| | Qué les falta | Renglones | Monto **con IVA** | Decisión |
|---|---|---:|---:|---|
| **1** | El gasto de Finanzas existe y **nadie pagó un peso** (saldo vivo = importe entero) | 7 | **$3,248.02** | **D7** — la Suite escribe el `X-D-26` |
| **2** | El día está escrito **a medias**: 5 por la propia Suite, 1 por Finanzas (su gasto ya está pagado) | 6 | el resto del día | **D8** — gasto propio por lo que falta |

Los seis sin pagar: Canindo `0000338` $2,342.69 · `0000339` $662.16 · `0000340` $27.29 · La Piedad
Abastos `0000317` $206.85 · Yurécuaro `0000124` $3.36 y `0000125` $5.67. El séptimo renglón lo aporta
`0000317`, que frena dos días.

⛔ **Se corrige lo dicho antes en este mismo anexo:** se propuso *sacar de la lista* los días «completos» de Finanzas.
**No hay ninguno completo** — la pantalla decía «ningún pago capturado todavía» y eso es precisamente lo que falta.
La propuesta salió de leer la pantalla otra vez en vez de medir; medido, los 13 caben en D7 y D8.

### ⭐⭐ `[CB.62.50]` Por qué la Suite se frenaba a sí misma: re-adivinaba por importe lo que ella escribió

`cruzarConGastos` buscaba **cada** comisión como renglón 611-003 por **importe exacto ±7 días**, incluidos los
gastos que había escrito la propia Suite. Eso es adivinar un dato que ya se tiene: la bitácora guarda, por grupo, el
`id` exacto de cada cargo y el folio con que se escribió (`pagos` = `[{cargo, folio}]`).

*Medido en prod el 2026-12-07, el caso que lo muestra: en Canindo, el gasto `0000395` tiene **un** renglón de
**$759.96**, y en toda la ventana existe **un solo** cargo de ese importe —del 02/12, terminal 175096809— que la
bitácora asigna al grupo `deposito` del 01/12, ya escrito y pagado con los folios `0000740` y `0000741`.
El grupo `terminal` de ese mismo día se llevaba ese renglón y quedaba frenado.*

**El arreglo: identidad antes que importe.** Lo que la bitácora reclama se asigna por `id` de cargo y **consume**
su renglón; lo que nadie reclama se parea por importe como siempre. ⛔ El candado no se relaja: un cargo que sí está
escrito sigue frenando. Lo que deja de pasar es que lo tome **otro** cargo.

⚠️ **Lo que NO se pudo distinguir, y se dice:** si el grupo `terminal` contenía *ese mismo cargo* (los dos grupos
se solapan) o uno distinto al que el cruce le dio el renglón ajeno. Hacen falta los grupos que arma la propuesta, y no
se pudo reproducir fuera del servicio. **La cura no depende de cuál sea**: en los dos casos, consultar la bitácora en
vez de adivinar por importe da el resultado correcto. ⭐ Se declara porque **dos conclusiones de este mismo día salieron
mal por rellenar con un patrón lo que faltaba medir**.

⬜ **NO MEDIDO, y por eso se declara en vez de arreglarse de paso:** el mensaje de `ya_en_kepler`
(«Finanzas ya capturó estos pagos en Kepler») tiene **el mismo defecto por la misma razón** —los pagos salen de
`kdm1` sin que la consulta pida `c26`—, y la Suite **también escribe** `X-D-26`. No se tocó porque
no se midió cuántos casos hay; queda como `[CB.62.49]`.

⛔ **Lo que este item NO hace, y se dice antes de que alguien lo suponga:** no toca los 2 días que esperan el
`GRANT` de Sistemas, ni los 4 apagados por D3 —ésos están bien—, ni cambia el candado 1 (día entero ya
capturado). Y **no paga nada**: escribe el documento en Kepler; quien paga es el banco (§9).

---

## 7. El corte: cómo se apaga la captura manual sin perder un peso

⛔ **No se apaga en las ocho el mismo día.** El orden, y qué prueba cada paso:

| paso | qué | cuándo se pasa al siguiente |
|---|---|---|
| 1 | C1 completo y desplegado | el motor escribe los 6 días de hoy y el log dice el motivo de cada uno que no |
| 2 | **Canario en la 08**: se mueve `comisiones_kepler_desde` de sus cuentas al día de hoy y **Finanzas deja de capturar sólo esa sucursal** | 7 días corridos sin un cargo de la 08 escrito a mano y sin uno detenido sin dueño |
| 3 | **Las otras siete**, de a una | mismo criterio, por sucursal |
| 4 | El rezago anterior al corte se cierra (`[CB.62.39]`) | `parcial` y `gasto_capturado_sin_pago` en 0 para fechas previas |

⭐ **Por qué la 08 primero:** es donde la Suite ya escribe más (**56 días, $74,970.94** en 120 días)
y donde el tope ya reventó (31 de 20), así que es la que antes muestra si C1 funciona.

⚠️ **Lo que el software no puede impedir** y se avisa, no se programa: que alguien de Finanzas
capture una comisión por costumbre después del corte. Por eso `[CB.62.38]` la **reporta** en vez de
frenarse, y por eso el paso 2 mide siete días antes de seguir.

---

## 8. Lo que queda por decidir

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ✅ **FIRMADA (Edgar, 2026-12-04)**: nadie captura comisiones, las genera el motor, sin botón | — |
| **D2** | ✅ **Resuelta por D1, y construida el 2026-12-04**: la Suite no continúa la solicitud de Finanzas, escribe la suya. La ajena se **nombra**, no se toca | `[CB.62.36]` 🧪 |
| **D3** | ✅ **FIRMADA (Edgar, 2026-12-04)**: «finanzas ya no se encarga de esto. solo observa» — el documento posterior al corte se **escribe y se reporta**, no frena | `[CB.62.38]` · y E6 cambia de dueño |
| **D4** | **El tope diario: ¿separar por carril o subir el número?** | **Separar.** Subirlo ya se hizo hoy (1 → 20) y la 08 lo rebasó el mismo día: 31 de 20. Subir aplaza; contar por carril quita la causa |
| **D5** | ⬜ **¿Quién es el dueño y cuál la fecha de cierre de esta fase?** | Sin los dos, la fase cae a ⏸️ sola. **Es de Edgar** |
| **D7** | ✅ **FIRMADA por Edgar el 2026-12-07.** ¿Puede la Suite PAGAR un gasto que capturó una persona de Finanzas? (familia B: 7 días, ~$1,335 con IVA) | **Sí, y es distinto de lo que D2 retiró.** D2 retiró **adoptar una solicitud ajena para colgarle NUESTRO gasto**, que es lo que causaba las esperas. Acá el gasto ajeno **ya está bien y completo**: lo único que falta es su `X-D-26`, y escribir un segundo gasto sería el duplicado. Condición: sólo si el **saldo vivo** (`kdxe.c20`) respalda el importe. **Es de Edgar: la Suite pasa a pagar documentos que no escribió** |
| **D8** | ✅ **FIRMADA por Edgar el 2026-12-07.** ¿Escribe la Suite su propio gasto por el RESTO de un día parcialmente pagado? (familia A: 6 días, ~$1,573 con IVA) | **Sí.** No duplica —lo que Finanzas pagó ya tiene su `X-D-26` y no se toca—, y sin esto esos días no los escribe nadie: se quedan con su explicación para siempre. Deja **dos gastos** del mismo día, uno de Finanzas y uno nuestro, cada uno con sus renglones |
| **D6** | ✅ **FIRMADA por Edgar el 2026-12-07** (*«la interfaz aún me pide generar en kepler; que todo sea 100 % automático»*) y **hecha** ese día (`[CB.62.41]`, §6b). ¿La escritura de comisiones se RETIRA de la API, o queda apagada detrás de una bandera? | **Retirarla.** El permiso no se puede quitar (41 usos en 8 controladores); dejar el endpoint vivo detrás de una bandera conserva justo la capacidad que D3 quita, y la bandera se enciende sola el día que alguien tenga prisa. **Es de Edgar: para Finanzas es irreversible sin un despliegue** |

---

## 9. Qué NO incluye

- **Mover dinero.** La Suite escribe documentos en Kepler; quien paga es el banco.
- **Las cuotas fijas sin depósito** (renta de terminal, afiliación): fuera desde `[CB.62]`.
- **Lo anterior al 20-oct**: la descarga no lo tiene. Ampliarla es `[CB.62.1]`.
- **Credenciales y CORS**: regla del repo.
- ⭐ **La sucursal 00 (CEDIS) — medido, y está BIEN sin carril.** `comisiones_terminal` es el único
  tipo de `kepler_push_switch` con **ocho** renglones en vez de nueve, y parecía la única excepción
  sin razón escrita. Se le preguntó al dato: en 120 días la 00 **no aparece en ningún día de
  comisión** (las ocho que sí son 01–08, con 13 a 56 días cada una). El CEDIS no vende con terminal:
  el renglón **sobra, no falta**. ⛔ Queda dicho para que nadie «lo arregle» después.

---

## 10. Riesgos y bloqueos

| bloqueo | dueño | causa | qué lo destraba |
|---|---|---|---|
| El GRANT de Kepler por sucursal | **Sistemas** | se revoca cada mes | aplicar `ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql`, y `[CB.62.28]` para que no vuelva |
| El tope compartido con Compras | — | marca `SUITE SG-` común | `[CB.62.29]`, ya construido |
| Dueño y fecha de cierre | **Edgar** | D5 | una línea en el tablero |
| ⚠️ **El permiso no se puede quitar** | — | `FINANCE_BANK_GESTIONAR` gobierna 41 usos en 8 controladores de Bancos: quitarlo apaga el módulo entero | retirar los endpoints de escritura, no la llave (`[CB.62.41]`, D6) |
| ⚠️ **El corte sin C1 desplegado** | — | mover la fecha antes de quitar las esperas deja cargos sin escribir **y** sin quien los capture | el orden del §7, que no se saltea |

---

## 11. DoD

- [ ] C0 con árbitro (✅ salvo `[CB.62.37]`)
- [ ] C1 desplegado y midiendo
- [ ] C2 con prueba negativa en cada candado que cambia
- [ ] C3 con `diseno` + `check:pantalla` y las cinco preguntas por escrito
- [ ] Canario de la 08, 7 días
- [ ] Tracker y `CHANGELOG.md` al día
- [ ] Dueño y fecha de cierre

## 12. Bitácora

- **2026-12-06** · ✅ `[CB.62.45]` **tramo 2 APLICADO: la llave de la bitácora es de cinco columnas en
  prod.** Código `d6a7c5de5` desplegado **antes** de la migración `20261206155437`, en ese orden y no al
  revés: con la PK de cinco y el código viejo arriba, un `where` de cuatro alcanzaría dos renglones y
  `reclamar` diría «no se pudo» sin que nadie entienda por qué. Ése era el único escenario capaz de
  hacer daño, y no existió. **Medido al aplicar:** PK (tenant_id, sucursal, dia_venta, acreedor) →
  **(…, origen)** · **123 renglones conservados** · 0 claves foráneas · índice de cinco **promovido**, no
  reconstruido · sin índice huérfano · API viva · ningún día atascado (121 escritos, 2 declarados).
  ⭐ A diferencia de otra migración que se aplicó hoy en el mismo carril, ésta **declara cada cosa que
  movió**: no hubo que comprobar por fuera si había hecho algo. ⬜ **Sigue NO MEDIDO** el camino
  `terminal` (123 de 123 son `deposito`): la llave ya lo admite, pero no ha tenido que separar nada.

- **2026-12-06** · ⭐⭐ `[CB.62.45]` **tramo 2 (código): el origen entra en la llave — y recorrer los
  caminos destapó un defecto MAYOR que el de la PK.** La PK de cuatro hacía desaparecer el segundo
  grupo; pero `diasARetomar` —el que retoma lo que la Suite dejó a medias— casaba el renglón de la
  bitácora contra la propuesta con un `find` de **tres** campos, así que con los dos grupos presentes
  devolvía **el primero**: los pagos de un grupo se habrían escrito **contra el gasto del otro, en
  Kepler**, sin que nada avisara. Eso no lo arregla la llave de la base: vive en el código.
  **Lo construido:** `DiaEnReintento` gana `origen`, el `select` lo trae (un campo que no se lee no
  compara nada), el `find` lo compara, y las **tres** llaves de escritura —reclamar, anotar y el gasto
  de Finanzas— pasan a cinco columnas.
  ⭐ **Las pruebas viejas no medían nada y eso se arregló primero**: sus ayudantes no traían `origen`,
  así que comparaban `undefined` con `undefined` y pasaban. Ahora llevan valor concreto.
  **218 verdes · prueba negativa corrida: rompiendo los dos arreglos caen 4.** ⭐ Y la negativa dejó
  ver que **una de las seis pruebas nuevas NO discrimina** (con el `find` roto sigue pasando, porque el
  grupo que espera es justo el primero de la lista): acompaña, no prueba. La que prueba es la de los
  dos grupos juntos. Se dice acá en vez de contarla como cobertura.
  ⬜ **Deuda con nombre (ADR-056):** la etiqueta `sucursal|día|acreedor` de los resultados y el `vale`
  que se escribe en Kepler **siguen sin origen**, así que dos grupos del mismo día se ven iguales en el
  registro y en el ERP. No se tocó a propósito: ese texto se ESCRIBE en Kepler y cambiarlo pide medir
  el largo del campo y qué pasa con lo ya escrito.
- **2026-12-06** · La migración de la PK (`20261206155437`) queda **fuera de este commit, a propósito**:
  una migración pendiente congela al vigía, así que si viajara junto al código **nunca se desplegaría
  el código que debe ir primero**. Va después, y trae sus dos controles medidos en prod antes de
  escribirla: **0 claves foráneas** contra la tabla y el índice único de cinco **válido** — si falta
  alguno, para en vez de seguir. Promueve el índice que ya existe (`PRIMARY KEY USING INDEX`) en vez
  de reconstruirlo. Su `down` **se niega** si ya hay un día con sus dos grupos: volver exigiría borrar
  uno, y eso no lo decide una migración.

- **2026-12-06** · ⭐⭐ `[CB.62.45]` **en prod, y el efecto se midió con un control que DISTINGUE.** Contar días
  escritos no habría probado nada —pudo haberlos capturado alguien tarde—, así que la pregunta fue otra:
  *si la causa es la tolerancia, los días rescatados tienen que ser los del depósito desfasado*. Lo son, los
  dos: `U-A-5 0000479` (Morelia Abastos, $39,374.30 en Kepler contra $39,374.20 en el banco) y `U-A-5 0000404`
  (La Piedad Centro, $7,863.53 contra $7,863.43), **$2,476.74 con IVA** parados tres semanas. El resto de los
  depósitos de esos días cuadra al centavo, y uno a **$0.42 siguió afuera** — el borde es un borde.
  ⬜ **Declarado:** las 123 filas de la bitácora son `deposito`; **el camino `terminal` no se ha ejercido en prod**,
  así que la mitad del arreglo —la que separa los dos grupos de un mismo día— sigue NO MEDIDA.
  ⚠️ El **tramo 2** (la PK a cinco) ya tiene cumplida su condición: `8872426d1` está desplegado.
- **2026-12-06** · Del carril, para la próxima: el commit llegó a prod **sin que esta sesión lo soltara**. Mientras
  esperaba autorización, otra sesión aplicó la migración ajena que congelaba al vigía y soltó; `8872426d1`
  viajó dentro de `dca8811e9`. ⭐ **Antes de pedir permiso para una acción del carril, hay que volver a medir
  el carril**: `ci-green`, `prod-release` y `/api/health` se mueven solos, porque ocho sesiones comparten el mismo.

- **2026-12-05** · ⭐⭐ **Clasificar los $16,273.96 que nadie escribió terminó en dos defectos, no en un
  montón.** El camino: 221 cargos, 21 días, **todos BBVA**, **todos en el libro**, todas terminales que el
  motor sí escribe otros días y **todos con depósito ese mismo día** — ninguna causa fácil aplicaba. El caso
  del 17-nov (Morelia Abastos, terminal 5096838) mostró que los cargos sueltos eran **bloques completos**:
  mi primera clasificación los agrupó por día de CARGO, y un día de cargo mezcla ventas de varios días.
  ⛔ **(1)** El armador separa por `origen` y la bitácora no: `onConflict(...).ignore()` con una PK que no lo
  tiene hace **desaparecer** el segundo grupo. **$13,325.50 en 178 cargos** tienen su `U-A-5` al centavo.
  ⛔ **(2)** Medio centavo de tolerancia dejó **$917.98** tres semanas sin escribir por **diez centavos**
  (`U-A-5 0000479`: $39,374.30 en Kepler, $39,374.20 en el banco).
- **2026-12-05** · `[CB.62.45]` **construido**: tolerancia de 10 ¢ con su cifra (644 exactos, 11 dentro de 10 ¢
  sin ambigüedad, el primer empate al peso), el origen viajando hasta la bitácora y `onConflict()` sin
  columnas. La migración es el **tramo 1**: agrega columna, CHECK e índice único de cinco **sin tocar la
  PK**, porque cambiarla rompería la API desplegada. ⭐ La prueba negativa delató una prueba mía que no
  medía —comparaba el resultado con la entrada y pasaba con ambas en `undefined`—; se cambió por un valor
  concreto y el campo pasó a ser obligatorio en el tipo, que es donde el defecto no puede volver.

- **2026-12-05** · ⭐⭐ **Verificado en prod, y la verificación encontró lo que las pruebas no.** `[CB.62.36b]` llegó
  en `1e1fdd8d5` (`/api/health` lo confirma) y el motor cerró **7 días de la 08 por $12,124.29** con el código
  nuevo; los 7 sin nota, que es lo correcto —ninguno tenía documento ajeno, control: los 14 documentos
  `GB%` de esas fechas llevan marca `SUITE SG-`—. ⛔ Pero quedaron **dos defectos que harían mentir a la
  nota**: el documento de ese día **puede ser nuestro** (la 02 del 31-oct tiene `solicitud 0000398`, $586.13, de la
  Suite, junto a dos de Finanzas) y el filtro de la solicitud continuada **nunca filtró nada**. Los dos se
  arreglan en `[CB.62.36c]`. ⭐ **La lección del segundo**: su prueba estaba verde porque el DATO del test era
  falso —el folio pelado, una forma que la consulta no produce—. Una aserción correcta sobre una entrada
  que nadie manda no prueba nada: **al test se le pasa lo que el productor realmente produce.**
- **2026-12-05** · `[CB.62.36c]` **construido**: cada captura viaja con su dueño (marca `kdm1.c26`), el motivo
  separa «Finanzas ya tiene…» de «la Suite ya escribió…», `ajenos_del_dia` publica sólo lo de Finanzas y la
  solicitud continuada se nombra una vez. El **freno no cambia** y se prueba en los dos sentidos. La
  migración `20261205083944` repone el aviso en los 3 días que cerraron mudos el 4-dic: las 3 solicitudes de
  Finanzas **siguen vivas** en Kepler, **$996.76** en provisiones que nadie estaba mirando. ⬜ **NO MEDIDO:**
  el camino con documento ajeno **todavía no se ejerció en prod** — la bitácora entera no tiene una sola nota
  de esa familia, así que el positivo sigue esperando a que cierre un día con uno.

- **2026-12-04** · Anexo abierto y re-estructurado el mismo día tras **D1**. Universo re-medido con
  el código de `origin/main`. ⛔ **Dos ceros de este anexo fueron del instrumento, no del dato**, y
  se corrigieron antes de publicar: `por_revisar` leído con el nombre de propiedad equivocado (daba
  0, son 154 bloques) y el conteo del tope filtrado por columnas que en el ODS no existen (daba 0,
  son 101 ese día). Regla que queda: **un instrumento que no puede devolver un resultado distinto
  del que devolvió no midió nada.**
- **2026-12-04** · `[CB.62.38]` **construido**: después del corte, un documento de Finanzas de ese día deja
  de frenar y pasa a reportarse con su folio. Se levanta **un** candado de tres —el que frena por
  coincidencia de fecha, no el que evita duplicar un pago o un gasto— y la prueba negativa está de los dos
  lados. ⭐ El corte salió del escritor a su pieza propia `comisiones-kepler.corte.ts` (ADR-056), porque
  desde hoy lo usan la consulta y el escritor.
- **2026-12-04** · `[CB.62.36]` **construido**: la Suite deja de adoptar la solicitud de Finanzas.
  ⭐ Lo que encontró al medir: **3 de los 4 días detenidos esperaban a una solicitud que no es nuestra**
  (`kdm1.c26` sin `SUITE SG-`) — o sea que adoptar documentos ajenos **era** la causa de E2 y E4, no un
  atajo útil. La ajena no se toca: se nombra, con su folio y con quién la cierra. Migración que devuelve
  a la cola los 3 ($872.83) y deja el de la 05, cuya causa (el GRANT) sigue viva.
- **2026-12-04** · `[CB.62.35]` **construido y medido contra prod en sólo lectura**: política pura
  con 11 pruebas y su control negativo, migración que **ensancha** el CHECK de `estado` con
  `declarado` (compatible con la API desplegada: se aplica antes), y los dos frenos cableados en el
  **reclamo**. ⭐ Lo que encontró: `next_at` y su índice llevaban desde el nacimiento de la tabla
  **sin que una sola línea los escribiera ni los leyera** — el freno no estaba roto, nunca se
  conectó. Nacen `[CB.62.43]` (la política está dos veces) y `[CB.62.44]` (`escribiendo` colgado).
- **2026-12-04** · **D3 firmada**: *«finanzas ya no se encarga de esto. solo observa»*. Se
  re-asignaron E6 y E7, el rezago pasó al motor, y al recorrer la consecuencia apareció lo que no
  estaba escrito: **el permiso de escritura no se puede quitar** (`FINANCE_BANK_GESTIONAR`, 41
  usos en 8 controladores de Bancos). Lo que se retira es el endpoint. Nace **D6**.
- **2026-12-07** · Edgar, 2026-12-07, con la pantalla de Comisiones ofreciendo «Generar en Kepler» para 7 días (≈ $1.7 mil): *«aquí aún pide escribir a mano cuando debe ser automático; nada debe pedir escribir a mano y nada debe estar rezagado»*. Medido en prod (sólo lectura): el motor SÍ los intentaba solo, con cada carga del banco, y fallaba siempre igual —«la factura debe 0.00 en Kepler»— hasta declararlos a los 6 intentos. La causa: desde `[CB.62.45]` un día puede tener dos grupos de cargos (con depósito capturado y ubicados por la terminal), pero la MARCA de la solicitud se armaba sólo con sucursal, día y acreedor; el grupo `terminal` encontraba en Kepler la solicitud del grupo `deposito` (misma marca), recibía su gasto («ya estaba») e intentaba pagar un gasto ya pagado. En **7 de 7** días con los dos grupos pasó lo mismo, y sus cargos seguían sin escribirse. **`[CB.62.46]`**: la marca y la llave son del GRUPO (`llaveDelGrupo`): el grupo `terminal` lleva su origen; el `deposito` conserva la de siempre, porque sus solicitudes ya escritas la llevan. Y la migración `20261207100847` regresa a la cola, de una vez, los 7 días que se quedaron con los folios del otro grupo (idempotente; ejercida en un Postgres local: mueve sólo esos, deja el control, la segunda corrida da 0 y el `down` restaura). Pruebas: 3 nuevas (la marca de siempre para el depósito, la distinta para la terminal, y que `entregasDelDia` la pase; su mutante, sin el origen, la pone en rojo); 221 de 221 en comisiones.
- **2026-12-07** · **`[CB.62.46]` en prod** (`140ea7e74`). La migración se aplicó en el mismo minuto que se soltó: no podía ir después, porque el vigía no despliega con una migración pendiente (la compuerta la declara sin medir: sólo hace `UPDATE`). Se midió antes que una corrida del motor viejo en esa ventana dejaba el día en `reintento` sin escribir nada; no hizo falta: el motor viejo no corrió. En la primera corrida del nuevo (11:38), **los 7 días quedaron escritos con su propia solicitud y su propio gasto**, y la suma es la misma que la migración midió (≈ $1.7 mil). La pantalla de Comisiones deja de ofrecerlos.
