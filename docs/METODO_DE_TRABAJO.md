# Método de trabajo — fases, capas, objetivos y planeación

> Decidido por Edgar el 2026-10-14, sobre medición del estado real (abajo). **Manda sobre la costumbre.**
> Las reglas duras de git, prod y datos NO se repiten acá: viven en [`CLAUDE.md`](../CLAUDE.md), [`docs/GOTCHAS.md`](GOTCHAS.md) y [`docs/VERDAD_ABSOLUTA.md`](VERDAD_ABSOLUTA.md). Este archivo dice **cómo se ordena el trabajo**, no cómo se escribe el código.

---

## A. Cómo trabajamos juntos, de cualquier tamaño

> Precedente pedido por Edgar el 2026-12-08, la noche del primer 13+13 real: *«dime cómo debemos trabajar
> en conjunto a la hora de generar un módulo, submódulo, cualquier proyecto, pantalla, por más mínimo o
> grande que sea, en base a nuestra experiencia»*. **Se lee entera antes de generar cualquier cosa**:
> código, pantalla o documento. Vale para Claude y para cada dev con su Claude. El resto de este archivo
> ordena las fases; esta sección ordena cada pieza de trabajo.
>
> Desde el 2026-12-09 las reglas 10 a 26 de `CLAUDE.md` que cita esta sección se fundieron en sus 16 leyes
> (ADR-134); la equivalencia, regla por regla, está en
> [`HISTORIA_DE_LAS_REGLAS.md`](HISTORIA_DE_LAS_REGLAS.md#2026-12-09--las-26-reglas-se-funden-en-16-leyes).

### A.1 Por qué

El 13+13 entró en un solo commit de 101 archivos, «probado en local, nada más», y **ninguna pieza se usó
con gente real antes del día en que se usó en real**. Ese día hubo 26 errores. Rastreados por el proceso
que los produjo, salen de ocho procesos distintos con algo en común: **se validó la pieza** (que compile,
que pase sus pruebas) **y no el proceso donde vive**: la persona con el teléfono, la pieza vieja de al
lado, el dato real, la regla de negocio y el día del evento. Además, casi todo estaba escrito antes:
generar le cuesta poco a Claude, y leer, decidir y verificar lo hacen personas, que es lo caro
([el análisis, error por error](IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#el-proceso-detrás-de-cada-error)).

**La regla de esta sección:** nada llega a uso real sin que antes lo haya usado la persona que lo va a
usar, con su papel, en su equipo y con datos reales. Y nada se genera sin saber quién lo va a usar o a
leer.

### A.2 Quién hace qué

«Quien construye» es Claude, o el dev con su Claude.

| Momento | Edgar | Quien construye |
|---|---|---|
| **Pedir** | Dice el acto (qué se tiene que poder hacer y por qué), quién lo usa y **cuándo se usa en real** | Devuelve la **ficha** (A.4) antes de escribir código, con el tamaño contado |
| **Decidir** | Contesta «sí» o corrige cada decisión | Trae todas las decisiones juntas, cada una con su recomendación y la cifra que la sostiene. Las de herramienta, diseño y proceso las toma él y las anuncia |
| **Construir** | — | Mide primero, construye por rebanadas y **se detiene** si algo no está medido o decidido |
| **Probar** | Consigue a la persona de cada papel y fija la fecha del ensayo | Verifica en la pantalla viva, con datos reales y con la cuenta de cada papel; prepara las cuentas, el equipo y los datos del ensayo |
| **Sacar** | En lo grande, dice «sale» | Lo suelta fuera de la veda y vigila el primer uso con controles de respuesta conocida |
| **Cerrar** | Lee una página: estado, lo que frena, lo que decide | Mide antes y después, escribe una bitácora corta y lleva cada lección a su estructura |

### A.3 Los ocho pasos

Son los mismos para un rótulo y para un módulo; lo que cambia con el tamaño es la profundidad (A.5).

1. **La ficha antes que el código.** Si un renglón no se puede llenar, lo primero es medirlo, no
   construir alrededor del hueco.
2. **Medir el mundo (C0).** Con datos de prod en sólo lectura: el volumen y el estado de hoy, lo que ya
   existe y se va a tocar, y **cada cantidad con su unidad y su factor, contrastados contra un testigo**.
   *Cifra: el factor de caja del ERP coincide con el del catálogo en el 4.1 % de los casos, y el mapa de
   ubicaciones no se contrastó con Kepler: el día del inventario hubo 772 búsquedas.*
3. **Decidir antes de construir.** Cada regla de negocio que la pieza necesita va como D1…Dn con
   recomendación, y se firma antes de construir la rebanada que la usa. *Cifra: cinco errores del 8-dic
   venían de reglas sin decidir; quién recuenta cuando no hay más gente se decidió a las 2 pm, con el
   inventario ya abierto.*
4. **Construir por rebanadas.** Una rebanada es lo mínimo que una persona puede usar de verdad y decir si
   le sirve, y **recorre las cinco capas, de C0 a C4** (§1); la siguiente se construye cuando la anterior ya
   se usó. Antes de cada una se listan los
   comportamientos que hereda de lo que ya existe, se prueba la combinación (regla 26) y se busca la
   lección ya escrita de su tema (regla 22). *Cifra: cinco errores del 8-dic vivían en la frontera con
   piezas viejas, y «Recontar» no heredó la unidad que «Contar» ya cumplía.*
5. **Probar y simular, antes de que lo use una persona** ([A.3b](#a3b-probar-y-simular)). En cada
   rebanada, pruebas automáticas por capa; en lo mediano, además, la simulación del proceso con sus
   fallas; en lo grande, además, a escala real y con un simulacro con gente. Todo en el CI o en una copia,
   nunca sobre lo vivo. *Cifra: el 8-dic la prueba se hizo en prod; su folio ocupó el candado del almacén
   y no dejó abrir el real (E5), y le apareció a una persona ajena en «Contar» (E14).*
6. **Verificar como la persona.** En la pantalla viva, con datos reales, con la cuenta del papel que la
   usa y en su equipo (el teléfono, si es de piso). Lo que no se pudo ver **frena o se firma** (regla
   21); no sale con una nota. *Cifra: 12 de 18 commits de pantalla del inventario salieron declarando
   algo sin ver o sin medir.*
7. **Ensayar con la persona, y vigilar al sacar.** Antes de anunciarlo, la persona de cada papel lo usa
   con su cuenta y sus datos (en lo grande, el simulacro de A.3b); lo que falle ahí se arregla antes, no en vivo. Al sacarlo: fuera de la veda
   (regla 23), sin tocar nada por fuera del sistema (regla 25) y con alguien que mira, el primer día, los
   números que pueden salir mal. *Cifra: 9 de los 26 errores eran de pantallas que nadie había usado con
   su papel.*
8. **Cerrar.** Se cierra cuando la persona ya lo usó, la métrica se movió y alguien **miró el
   resultado** (A.8); no cuando pasó sus pruebas: 🧪 no es cerrar. La bitácora es corta, y cada lección apunta a la estructura que la hace cumplir o se
   marca «todavía no aprendida».

### A.3b Probar y simular

> Edgar, 2026-12-09: *«jamás vi la etapa de pruebas y simulación»*. Existía, pero sólo dentro del código del
> 13+13 —un simulador de piso, un catálogo de fallas y una batería contra base real— y en ninguna regla; por
> eso ninguna otra pieza la pedía. Desde ese día es el paso 5.

Lo que se prueba sale de la ficha: el acto, cada papel, la fecha y las fallas que el proceso tiene que aguantar
(renglón 9). Son tres niveles, y el tamaño (A.5) dice cuántos se corren. La máquina prueba el motor; sólo la
gente prueba la pantalla y el proceso. Por eso ningún nivel reemplaza al siguiente.

**1. Pruebas automáticas, por capa.** Siempre, en cada rebanada.
- **C0 · dato:** la fuente contra su testigo, con la unidad y el factor probados de los dos lados.
- **C1 · dominio:** cada regla con un caso que la cumple y otro que la rompe. Dinero y cantidades, además,
  con pruebas de propiedades (`[MET.PRECEDENTE.15]`).
- **C2 · API:** todo lo que escribe corre contra una base real en el CI, con el rol de la app y lo que manda
  la pantalla, y repetir la llamada no duplica.
- **El valor esperado sale de un testigo o de una cuenta a mano**, nunca de correr el código y copiar lo que
  dio.
- **La batería contra base real del módulo entra al sello**, como la del inventario (`[MET.PRECEDENTE.13]`).
  Una prueba que se salta sola no cuenta como verde.

**2. Simulación del proceso.** En lo mediano y lo grande; en el CI, nunca sobre lo vivo.
- **Un catálogo de escenarios:** el día normal y cada falla que el proceso tiene que aguantar (alguien se
  brinca un renglón, cuenta dos veces, captura tarde, se le cae la red, dos personas tocan lo mismo).
- **Cada escenario declara su respuesta:** *frena*, *corrige*, *avisa* o *no cubre*. «No cubre» es una
  decisión de Edgar con su D*n*, no un hueco callado.
- **Un control por familia de fallas:** el mismo escenario sin la falla tiene que pasar. Una revisión que
  también pasa sin su falla no está revisando nada.
- **A escala real** del primer lugar donde se usa (personas, productos, ubicaciones), con el tiempo medido
  contra la meta del acto.
- **Corre en el CI, entera o por partes.** Una simulación que sólo se corre a mano envejece con cada commit:
  lo que todavía no cabe en el CI se declara con el commit de su última corrida, y antes de un evento se
  vuelve a correr con el commit que se va a usar.
- **La pieza ya existe:** el simulador de piso y el catálogo de escenarios del 13+13
  (`libs/commercial/src/lib/commercial-inventory/trece-mas-trece/`). Pasan a `libs/` como pieza compartida
  para cualquier módulo; mientras no pasen, son deuda con nombre (`[MET.PRECEDENTE.19]`).

**3. Simulacro con gente.** En lo grande y en todo evento; es el ensayo del paso 7.
- Cada papel, con su cuenta, en su equipo y con datos reales, en una copia de la Suite. Nunca sobre lo vivo
  con gente operando.
- Cronometrado contra la meta, a más tardar dos días antes del evento (D-2).
- **Aprobado por Edgar por escrito, con el commit que corrió.** Sin aprobación se mueve la fecha o se recorta
  el alcance (la veda).
- ⚠️ Hoy no hay una copia de la Suite que la gente pueda abrir desde su equipo: en el clúster sólo viven
  `prod` e `ingesta`. Mientras Edgar no decida (`[MET.PRECEDENTE.20]`), el simulacro va en prod con un
  folio de prueba que no comparte almacén, candado ni personas con nada vivo, y se cancela con una acción
  del sistema al terminar.

**Cuándo se pasa al paso 6:** cada escenario dio la respuesta que declaraba, la escala está medida dentro de
la meta y, en lo grande, el simulacro está aprobado. Lo que no se corrió se declara y **frena**; no sale con
una nota.

*Cifra: la simulación del tamaño de La Piedad (2,500 productos, 12 contadores) terminó con el 99.5 % de los
productos en su verdad y el acta cumplida. El día real hubo 26 errores, y 9 eran de pantallas que nadie había
usado con su papel: la máquina probó el motor, no a la gente. Además, en el CI sólo corre una muestra del
catálogo: la última corrida escrita del catálogo entero y de la escala es del 6-dic, y después entraron 36
commits del inventario.*

### A.4 La ficha

```
FICHA: <nombre>
1. Acto:       qué se tiene que poder hacer al terminar, en una frase sin «y»
2. Quién:      cada papel que lo usa · en qué equipo · dónde · cuántas personas
3. Cuándo:     la fecha en que se usa en real, y si es un evento con gente a la vez
4. Tamaño:     chico | mediano | grande, con las respuestas de A.5
5. Datos:      de dónde sale cada dato, medido hoy; cada cantidad con unidad, factor y testigo
6. Heredado:   qué piezas existentes toca y qué hacen hoy que pueda chocar
7. Decisiones: las de Edgar, D1…Dn, cada una con recomendación; y lo que esto no puede resolver
8. Rebanadas:  en qué orden se entrega y quién usa cada una primero (mediano y grande)
9. Pruebas:    qué fallas y escenarios, a qué escala, y la fecha del simulacro (mediano y grande; A.3b)
```

En lo chico, la ficha va en el chat y en el mensaje del commit. En lo mediano va en el chat, y no se
escribe código hasta el «sí» de Edgar. En lo grande va arriba de su doc de fase
([plantilla](IMPLEMENTACION/FASES/_PLANTILLA_FASE.md)). Si además cambia una pantalla, el commit lleva su
ficha de pantalla de ocho preguntas; el `commit-msg` exige las cinco primeras.

### A.5 El tamaño se cuenta, no se supone

*«No pensamos lo grande que era»* (Edgar, 2026-12-08). Se cuenta con cinco preguntas:

| Pregunta | Si la respuesta es sí |
|---|---|
| ¿Lo usan dos papeles o más? | mediano, por lo menos |
| ¿Escribe algo, o maneja cantidades o dinero? | mediano, por lo menos |
| ¿Cambia una regla o un dato que otra pieza ya lee? | mediano, por lo menos |
| ¿Es un módulo o submódulo nuevo, lo usan tres papeles o más, o escribe en Kepler? | grande |
| ¿Se usa en un evento con gente a la vez (inventario, corte, arranque)? | grande, con veda |

Si todas son «no», es chico; si hay duda, se toma el de arriba. *El 13+13 contestaba que sí a las cinco
(cinco papeles, escribe cantidades con unidad, se montó sobre el conteo de junio y lo usó una cuadrilla a
la vez) y se trató como chico: un commit probado en local.*

| | Chico | Mediano | Grande |
|---|---|---|---|
| **Ficha** | en el chat y en el commit; se sigue | el «sí» de Edgar antes del código | arriba del doc de fase, firmada |
| **Decisiones** | las toma quien construye y las anuncia | las de negocio, firmadas antes | todas, firmadas antes de la rebanada que las usa |
| **Probar y simular** | pruebas automáticas de lo que toca, en el CI | lo mismo, más la simulación del proceso con sus fallas y su control | lo mismo, a escala real y contra la meta, y el simulacro con gente aprobado |
| **Verificar** | pantalla viva con datos reales | lo mismo, con la cuenta de cada papel | lo mismo, en el equipo de cada papel |
| **Ensayo** | — | una persona del papel lo usa antes de anunciarlo | D-7 sin alcance nuevo; D-2, el simulacro por papel con cuentas reales (A.3b), aprobado por escrito |
| **Sacar** | al pasar el CI | fuera de las horas en que se usa | con veda; el día del evento, sólo el arreglo pedido |
| **Cerrar** | commit y tracker | lo mismo, y la persona ya lo usó | lo mismo, más métrica antes/después, bitácora y lecciones a estructura |

### A.6 Cómo hablamos

- **Edgar pide en una frase y recibe la ficha**, no un plan de diez páginas. «No medido» y «no sé» son
  respuestas válidas; rellenar no lo es.
- **Las preguntas a Edgar van juntas, al final y con recomendación**, y sólo las que son suyas: dinero,
  personas, prioridad, y lo irreversible o hacia afuera.
- **Una advertencia es un alto o una pregunta para firmar**, nunca un párrafo (regla 21). Un riesgo que
  nadie firma detiene el trabajo ahí.
- **El avance se reporta en rebanadas usadas e items cerrados**, con pocas cifras y en palabras. Un
  documento nuevo sólo entra si reemplaza o cierra otro (regla 24).
- **Lo urgente**, algo roto con gente operando, se hace de punta a punta y al momento. Pero es sólo el
  arreglo que se pidió, verificado con datos reales, y no se tocan datos, papeles ni estados por fuera
  del sistema sin una orden expresa de Edgar (regla 25).
- **Un «sí» vale para lo que se preguntó**, no para lo que sigue.

### A.7 Lo que ya no se hace, porque ya costó

| Lo que no se hace | Lo que costó |
|---|---|
| Construir lo grande de una vez y probarlo sólo en local | 101 archivos en un commit; 26 errores el día del uso real |
| Construir o cambiar en la víspera o el día del evento | 22 commits del inventario el 8-dic con la gente contando; la precaptura, diseñada la víspera, salió vacía (E16) |
| Hacer una segunda pieza para algo que ya existe | «Recontar» no heredó la unidad de «Contar» (E25); ocho fases inventaron cada una su bandeja de hallazgos |
| Arreglar en vivo por la API o la base | 136 recuentos cancelados y un folio abierto a una persona ajena (E13, E14) |
| Marcar todo como crítico | 1,529 marcas ⛔/⭐ en el código del inventario: si todo es crítico, nada lo es |
| Analizar en vez de frenar | la fase llegó al evento con 29 documentos (1.2 MB) y 2 de sus 24 items cerrados |
| Dar por cumplido lo que existe sin leer lo que contesta | la batería del inventario contra base real estuvo roja en todas las corridas de `main` del 8 y el 9-dic sin que nadie la leyera (A.8) |

### A.8 Terminado es haber mirado el resultado

> Edgar, 2026-12-09: *«nos debemos enfocar en lo que hicimos mal, en no ponerle atención al detalle»*.
> El caso completo está en la
> [bitácora](IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#lo-que-hicimos-mal-no-ponerle-atención-al-detalle).

Cumplir la forma no es terminar. Una ficha, una prueba, una compuerta o un `health ok` prueban que la
pieza **existe**; no dicen qué contestó. Algo está terminado cuando alguien **miró su resultado** y puede
decir qué vio:

- **El CI completo, job por job**, no sólo el sello ni el despliegue. Un rojo se lee el mismo día, y
  tiene tres salidas: se arregla, se declara deuda con nombre o frena (regla 21). Nadie empuja encima de
  un rojo que no leyó.
- **La pantalla**, abierta con la cuenta del papel y en su equipo, de punta a punta; no el diff.
- **La cifra**, contra su testigo.
- **Lo que el propio commit dice que falta.** Un «NO MEDIDO» en el mensaje es un alto, no una nota.

Cada cierre lo dice en una línea: «Miré: …». Si no se miró, se escribe «no miré», y el trabajo no se da
por hecho.

Y dos reglas de atención:
- **Una cosa mirada antes de la siguiente.** Se empieza algo nuevo cuando lo anterior ya tiene su
  resultado visto.
- **Un nombre que miente es un defecto**, en una pantalla o en una herramienta nuestra. El paso que se
  llama «bloquea» y no bloquea se arregla igual que un rótulo falso.

*Cifra: la batería del inventario contra base real funcionaba, y estuvo roja en todas las corridas de
`main` desde el 8-dic a las 3 pm (20 hasta las 10:30 am del 9-dic), mientras entraban 17 commits del
inventario. Tres de esos commits eran de la sesión que escribía el análisis de fondo.*

### A.9 Qué lo hace cumplir hoy, y qué falta

Hoy lo empujan cinco cosas:
- `CLAUDE.md`, que cada sesión carga y que enlaza aquí.
- El hook `recuerda-diseno.js`, que le pone enfrente a la sesión el criterio de diseño en tres momentos: cuando
  el mensaje habla de una interfaz, antes de crear una maqueta o un artefacto y al tocar una pantalla.
- El hook `frena-maqueta.js`, que no deja subir una maqueta de la suite sin su `ficha.md` de ocho preguntas ni sin
  que un agente nuevo haya visto sus capturas.
- El `commit-msg`, que frena un commit de pantalla sin las cinco primeras preguntas de su ficha
  (`check-ficha-pantalla.js`).
- Las compuertas del `pre-push` y del CI.

Lo que falta para que deje de ser una intención (regla 12):
- `[MET.PRECEDENTE.1]`: el despliegue automático no suelta nada mientras haya un folio de inventario en
  conteo. Espera la firma de Edgar.
- `[MET.PRECEDENTE.2]`: abrir un folio real exige el ensayo aprobado con el commit que corre.
- `[MET.PRECEDENTE.3]`: la revisión de preparación del día anterior, en rojo o verde.
- `[MET.PRECEDENTE.4]`: toda captura de una cantidad pasa por una sola pieza, con unidad y factor.
- `[MET.PRECEDENTE.7]`: la ficha de A.4 no tiene instrumento. Nada impide escribir código de algo
  mediano o grande sin ficha; hoy la piden esta sección y la plantilla de fase.
- `[MET.PRECEDENTE.9]`: el job del inventario contra base real se llama «bloquea» y no bloquea. O el
  sello lo exige, o deja de llamarse así; y su rojo le llega a una persona con nombre el mismo día.
- `[MET.PRECEDENTE.10]`: nada pide el «Miré: …» de A.8 al cerrar una sesión o un item.

Y lo que trajo la investigación del 2026-12-09, firmado por Edgar (D1–D5, ADR-134):
- `[MET.PRECEDENTE.12]`: en la sesión que implementa, push y editar una prueba que ya existe piden
  confirmación; las pruebas y las listas de excepciones quedan fuera de su alcance (ley 16).
- `[MET.PRECEDENTE.13]`: la batería contra base real entra al sello y cuenta los casos que corrieron. Antes, cada
  rojo de hoy se lee y se arregla o se declara deuda con nombre (une a `[MET.PRECEDENTE.9]`).
- `[MET.PRECEDENTE.14]`: más reglas por carpeta, el MCP de PrimeNG y un lint de diseño con su lista de
  excepciones, que sólo baja (leyes 10 y 14).
- `[MET.PRECEDENTE.15]`: un solo tipo para el dinero y la cantidad, y pruebas de propiedades y de mutación sobre lo
  que cambia en inventario y finanzas (leyes 2, 4 y 16).
- `[MET.PRECEDENTE.16]`: las 72 vistas que leen tablas con RLS como superusuario pasan a `security_invoker`, con una
  prueba que corre con el rol de la app (ley 8). Antes del segundo tenant.
- `[MET.PRECEDENTE.17]`: la revisión del experimento de las rebanadas de C0 a C4, el 2027-01-08.

Y lo que pidió Edgar al ver que faltaba la etapa de pruebas (2026-12-09, A.3b):
- `[MET.PRECEDENTE.19]`: el simulador de piso y el catálogo de escenarios del 13+13 pasan a `libs/` para
  cualquier módulo, y su corrida entera (el catálogo completo y la escala real) entra al CI, entera o por
  partes. Hoy el CI corre una muestra y lo demás se pide a mano.
- `[MET.PRECEDENTE.20]`: una copia de la Suite para el simulacro con gente. Espera la decisión de Edgar.
- Nada pide todavía el renglón 9 de la ficha: es la misma falta de instrumento que `[MET.PRECEDENTE.7]`.

---

## 0. Por qué — lo que se midió el 2026-10-14

| Medición | Valor |
|---|---|
| Fases abiertas a la vez (🔨 14 + 🧪 12) | **26**, para 4 devs |
| Docs en `FASES/` vs filas en el roadmap | **181 vs 48** → 133 sin fila |
| Docs de fase sin tocar hace +60 días | 59 (tocados en 3 días: 25) |
| Tracker — ✅ en prod | 395 |
| Tracker — 🧪 **construido y detenido** | **330** |
| Tracker — ⚠️ BLOCKED | **271** |
| Compuertas `check:*` con prueba negativa `:self` | ~25 |

⭐ **El estado más grande del tracker no es «hecho» ni «por hacer»: es «probado y sin aterrizar» (330) más «bloqueado» (271) — 601 contra 395 en prod.** Y ya existen ~25 compuertas técnicas, cada una con su prueba negativa.

**El cuello NO es la calidad del código. Es que se abre más de lo que se cierra, y nada limitaba cuánto podía estar abierto.** Todo lo que sigue ataca eso y nada más.

---

## 1. Las capas — el eje que secuencia

**Cada rebanada recorre las cinco capas, de C0 a C4, delgada y verificada, antes de abrir la siguiente; dentro de
la rebanada, una capa no sube hasta que la de abajo está verificada.** Esto explica los 330 🧪: pantallas
construidas sobre datos que nunca cerraron.

> **Cambió el 2026-12-09** (Edgar, D3; ADR-134). Del 2026-10-14 a ese día la regla se aplicaba **a lo ancho de la
> fase**: toda la C0, luego toda la C1, y así. Eso reproduce la construcción horizontal: el 13+13 llegó a su día
> con capas enteras verificadas y pantallas que nadie había usado con su papel. Con agentes, el lote tiende a
> crecer y la estabilidad a caer (DORA 2024 y 2025; un estudio de Carnegie Mellon sobre proyectos que adoptaron un
> asistente midió más advertencias y más complejidad); el contrapeso que todas las fuentes repiten es la rebanada
> fina con un terminado que se ejecuta. ⚠️ **Es un experimento**: la evidencia a favor de las rebanadas es
> indirecta, sin estudio controlado. Se revisa el 2027-01-08 (`[MET.PRECEDENTE.17]`) con dos cifras: cuántas
> rebanadas llegaron a C4 y cuántos 🧪 salieron.

| Capa | Qué es | Está verificada cuando… |
|---|---|---|
| **C0 · Dato** | El origen. Vista `derive-no-copy` sobre `kepler_ods.*` / `wincaja.*` | El origen está documentado, **la unidad probada de ambos lados**, y la cifra **arbitrada contra un testigo independiente** del mismo ERP y grano (ADR-059 · `VERDAD_ABSOLUTA.md`). ⛔ Sin importer (regla principal de `CLAUDE.md`) |
| **C1 · Dominio** | `libs/<dominio>` — regla de negocio y tipos en `libs/contracts` | La regla tiene prueba que la ejerce; si cambiaste un tipo de `contracts`, **recorriste todos sus consumidores, plantillas incluidas** |
| **C2 · API** | Endpoint NestJS, permiso, `tenant_id` + RLS | ⛔ Si **escribe**: una prueba lo ejerció **contra base real con el payload que manda la pantalla**. El permiso es una CLAVE (ADR-054). Nunca la laptop contra prod |
| **C3 · UI** | Pantalla Angular | Skill `diseno` cargada **antes**, `npm run check:pantalla -- <módulo>` **antes y después** sin fallas nuevas, sidebar + permiso propio, carga **<500 ms** |
| **C4 · Proceso** | La persona del papel, en su equipo | Lo usó la persona de cada papel, con su cuenta, en su equipo (el teléfono, si es de piso) y con datos reales; lo nuevo se apaga por sucursal; alguien **miró el resultado** (§A.8) |

**Regla de la capa:** si C0 no está arbitrada, **no se escribe C3**. El dato que no se pudo verificar **se declara** (`status: 'unknown'`, `measured: false`) — nunca se dibuja como cero ni como verde (ADR-056).

---

## 2. El objetivo — sin número medible no se abre la fase

Toda fase declara, **antes de la primera línea de código**, en la cabecera de su doc:

```
OBJETIVO: <una frase: qué cambia para quién>
MÉTRICA:  <nombre del número> — HOY: <valor medido, con fecha> → META: <valor> para <fecha>
CAPA TOPE: C0 | C1 | C2 | C3 | C4
ÁREA:      Comercial | Finanzas | Logística | RH | Plataforma | Trade
DUEÑO:     <nombre>
```

- **«HOY» es un valor medido, no estimado.** Si no se puede medir hoy, el primer item de la fase es medirlo.
- Al cerrar se publica el **antes/después** con la misma consulta. Un commit que cambia un número no se cierra sin esa medición, y **optimizar es un commit aparte de cambiar alcance de negocio**.
- Una fase sin métrica no se abre. Queda ⬜ hasta que la tenga.

---

## 3. El límite — no es cuántas se abren, es que se cierren

⛔⛔ **NO hay tope de fases 🔨** (Edgar, 2026-11-27). Hubo uno —4, una por dev— del 2026-10-14 al
2026-11-27, y **se retira porque no limitaba nada**.

> ⭐ **La cifra que lo mató, medida el día que se quitó.** En los **90 días** anteriores entraron
> **12 fases a 🔨 y salieron CERO**; en los **30 días**, 8 entraron y 2 salieron (las dos a ⏸️, por
> cupo, no por terminadas). El tope estuvo vigente todo ese tiempo y **se saltó ocho veces** —cada
> una con su renglón «abierta por encima del cupo»— sin que cerrara una sola fase. Un límite que
> todos saltan no es un límite: es papeleo que documenta su propio incumplimiento, y además
> **desplaza la atención** del problema real hacia una discusión sobre el número.

**El cuello nunca fue cuántas hay abiertas. Es que entra más de lo que sale.** Un tope de trabajo en
curso sólo funciona si quien lo firma no se lo puede saltar gratis; acá sí puede, y debe poder —las
prioridades del negocio no esperan a que se desocupe un casillero. Así que se mide la variable
correcta y se publica, en vez de bloquear.

### 3.0 Lo que reemplaza al tope: el FLUJO, publicado (2026-11-27)

```bash
node .claude/skills/pm/tablero.js         # fases por estado + abren vs cierran a 30 y 90 días
node .claude/skills/pm/tablero.js --self  # prueba negativa: 7 controles del flujo
```

El tablero dice, en cada corrida, **cuántas fases entraron a 🔨 y cuántas salieron** en los últimos
30 y 90 días, y el saldo. Si el saldo es positivo, lo dice con todas las letras: *«el tablero CRECIÓ
N: entra más trabajo del que sale»*. **No bloquea a nadie y no hay nada que pedir permiso para
saltar.** Es un termómetro, no una barrera — pero sale en pantalla cada vez que alguien mira el
tablero, que es más de lo que el tope conseguía.

⭐ **Una fase 🔨 que desaparece de la tabla cuenta como cerrada**, no como humo: el 2026-11-06 se
retiraron 23 fases entregadas de una vez. (Medido: de esas 23, **0 estaban 🔨** — el saldo de arriba
no está inflado por eso, y el control que lo comprueba vive en `--self`.)

### 3.0b Lo que SÍ sigue en pie: la caducidad (2026-11-20)

Quitar el tope **no quita la fecha**. Lo que hace que 🔨 signifique algo no es que haya pocas, es
que cada una tenga **dueño** y **cierre comprometido**.

> ⭐ **Por qué hizo falta.** El límite de 4 existía desde el 2026-10-14 y aun así el tablero llegó a
> **9 fases 🔨**. Al medirlo salió la causa: la regla que debía cortar («sin dueño o sin fecha cae a
> ⏸️ sola») **nunca podía dispararse, porque su gatillo era el único campo que nadie llenaba**:
> «Cierre comprometido» estaba en **6 de 64 tarjetas, y en 0 de las 9 fases 🔨**. Un límite de
> trabajo en curso sin condición de término no limita nada: si nada tiene fecha, nada llega tarde
> nunca, y entonces nada se cierra ni se pausa. Es la misma raíz de los 330 🧪.

**1 · Sin fecha no se entra.** Una fase pasa a 🔨 sólo con **dueño** y **cierre comprometido** en su
tarjeta. Sin los dos se queda en «Por hacer». Es el único campo que se vuelve requisito de entrada:
los demás (área, prioridad, dinero, esfuerzo) ya se llenan solos en la mitad o más de las tarjetas.

**2 · La caducidad la ejecuta un script, no una persona.**

```bash
node .claude/skills/pm/caducidad.js            # informe: qué se sostiene y qué cae (NO escribe)
node .claude/skills/pm/caducidad.js --aplicar  # mueve a «En pausa» lo que no se sostiene
node .claude/skills/pm/caducidad.js --self     # prueba negativa: 7 controles, tiene que salir rojo si mide mal
```

⚠️ Se llamaba `cupo.js` y medía dos cosas a la vez. Al quitarse el tope quedó **sólo la caducidad**,
y por eso cambió de nombre: un script llamado «cupo» que ya no mide un cupo manda a la siguiente
persona a buscar una regla que no existe. Uno de sus controles comprueba justamente que **15 fases
con dueño y fecha se sostengan todas** — si alguna vez vuelve a caer una por ser «demasiadas», el
tope volvió por la ventana y ese control se pone rojo.

⛔ **Antes de la primera corrida con `--aplicar`, los dueños ponen su fecha.** Una compuerta que se
dispara sobre un campo que nunca se recolectó no castiga el problema, castiga a la persona: pausaría
trabajo que sí está vivo sólo porque a su tarjeta le falta un dato. Se avisa, se da plazo, y recién
después muerde.

**3 · ⏸️ no borra nada**, sólo dice «hoy no»: la fase pausada conserva su doc intacto.

**4 · 🧪 no es cerrar.** Cierra llegar a ✅ (prod) o a ⏸️/❌ declarados. Esto es a propósito — 330
items 🧪 son exactamente lo que pasa cuando «probado» cuenta como terminado, y es la razón por la
que el flujo de §3.0 cuenta 🧪 del lado de lo abierto.

### 3.0c El embudo — lo que espera al PM se MIDE (Edgar, 2026-12-01: «quitemos el embudo»)

> ⭐ **El cuello no desapareció al quitar el tope: se movió.** El 2026-11-27 se retiró el cupo porque
> se abría más de lo que se cerraba. Cuatro días después, cuatro sesiones distintas terminaban su
> turno con una lista de cosas que esperaban a Edgar — y una de ellas era **agregar una fila a un
> `.md`**, que no es una decisión de nadie. El tablero dejó de ser el cuello y lo pasó a ser el PM.

```bash
node .claude/skills/pm/embudo.js          # lo pendiente, por tipo
node .claude/skills/pm/embudo.js --todo   # el detalle, renglón por renglón
node .claude/skills/pm/embudo.js --self   # prueba negativa: 12 controles
```

⛔ **Y la primera lección es sobre el instrumento, no sobre el embudo.** Medir esto con `grep` falla
en las dos direcciones, y las dos pasaron el mismo día: el primer intento contó **69** porque tomó
el vocabulario del negocio («el vale espera firma», «pólizas sin firmar») por decisiones pendientes;
el segundo contó **228** porque no separó el tiempo verbal y sumó la historia («Edgar firmó D9 el
2026-11-22»). Por eso el informe publica un **PISO** y lo dice: *un piso honesto vale más que un
total inventado*.

**Lo medido el 2026-12-01: 56 renglones en 33 docs de fase.** Repartidos así:

| | Tipo | Qué se hace |
|---:|---|---|
| **37** | **Negocio** — dinero, personas, prioridad, lo irreversible | **Se queda.** Es suya |
| **6** | **Credencial** — cuentas, API keys, qué rotar (regla 7) | Suya, pero **se junta en UNA pasada**: hoy llega a goteo, una por fase |
| **9** | **Ratificación** de trabajo **ya construido y probado** | **Se elimina como categoría** (abajo) |
| **4** | **Cupo** — «¿abro ahora o espero a liberar cupo?» | **Se cierran sin el PM**: esa regla murió el 2026-11-27 |

⭐⭐ **El dato incómodo, y es el que manda: 43 de 56 SÍ son suyas.** La hipótesis cómoda —«le llegan
cosas que no le tocan»— explica sólo **13 de 56 (23 %)**. Quitarlas ayuda y hay que hacerlo, pero
**no resuelve el embudo**: lo que lo produce es el VOLUMEN de decisiones legítimas. Por eso las tres
reglas de abajo no van sobre *quién* decide sino sobre *cuánto cuesta* decidir.

**1 · Ninguna decisión llega en blanco.** Toda pregunta al PM se presenta con **la recomendación y su
porqué medido**. Decidir pasa a ser decir «sí» o corregir, no analizar desde cero. Una decisión sin
recomendación es trabajo sin terminar: se devuelve a quien la hizo.

**2 · ⛔ La ratificación retroactiva se elimina.** Si el trabajo **ya está construido y probado**, no se
pide firma después: esa firma no protege ninguna decisión, porque el código ya existe y nadie lo va a
tirar. Lo que se protege es la decisión **antes** de construir. *Cifra: 9 de los 56 renglones son
exactamente eso — ALC y MKT llevan semanas en 🧪 esperando que alguien ratifique lo que ya corre.*

**3 · Silencio con plazo.** Una decisión presentada con recomendación queda **firme a los 3 días
hábiles** si el PM no la objeta, y se registra quién la tomó y cuándo. ⛔ **Esperan firma explícita,
sin plazo:** dinero arriba del umbral, personas, y lo irreversible o hacia afuera (clientes,
proveedores, SAT, bancos, escritura en Kepler vivo). Es la misma lista de siempre, ahora escrita.

> ⚠️ **Falta que Edgar fije el umbral de dinero** del punto 3 — y esa sí es suya.

### 3.1 Qué entra primero — dinero en juego × esfuerzo (Edgar, 2026-10-21)

**Mucho dinero y poco esfuerzo va primero; mucho esfuerzo y poco dinero, al final.** Cada fase o
tarjeta activa del [tablero PM](https://github.com/users/edgarcg-01/projects/2) lleva **Dinero en
juego** (Alto ≥ \$1 M o una cifra que decide dinero · Medio \$100 mil–\$1 M · Bajo), **Esfuerzo**
(S ≤ 1 día · M ≤ 1 semana · L 2–4 semanas · XL > 1 mes) y la **Prioridad** que sale de la tabla:

| | S | M | L | XL |
|---|---|---|---|---|
| **Alto** | 1 | 1 | 2 | 2 |
| **Medio** | 2 | 3 | 3 | 4 |
| **Bajo** | 3 | 4 | 4 | 4 |

- **0 · Riesgo de seguridad** va antes que todo.
- El dinero sale de una **medición** (con su fuente en la tarjeta); el esfuerzo es una **estimación** que corrige el dueño.
- Una tarjeta Alto + L/XL se **parte**: su pedazo S/M que se lleva el dinero sube a prioridad 1.
- Si se decide abrir algo de prioridad 3–4 antes que uno de 1–2, **se escribe por qué** en la tarjeta.
- Detalle y casos en la skill `pm` (`.claude/skills/pm/references/criterios.md` §1).

### 3.2 Todo cambio se comunica (Edgar, 2026-10-21) — regla para todos

**Cada título de commit lleva el código de su tarjeta:** `tipo([CÓDIGO]): qué cambia`
(`feat([CGA-A.16]): …`, `fix([OPS]): …`, `docs([ADR-095]): …`). De esos títulos se genera sola, cada
día a las 19:00, la **[bitácora de cambios del equipo](https://github.com/edgarcg-01/MegaDulces_PM/blob/main/CAMBIOS.md)**:
qué cambió cada persona, por día y por tarjeta. Nadie escribe dos veces.

- **Se cobra, no se pide:** `.githooks/commit-msg` **no deja crear** un commit sin código (y el
  `pre-push` avisa si alguno se coló). Requiere `npm run hooks:install` en cada máquina.
- **¿No hay tarjeta?** Se usa el código del área (`[OPS]`, `[CI]`, `[DOCS]`) o se crea la tarjeta.
- ⛔ **Lo que llegue sin código no se reescribe** (`--amend`/`rebase` están prohibidos en el
  checkout compartido): queda en la bitácora como **«sin tarjeta»**, con su autor.
- Medido al ponerla: ya la cumplía el 91–98 % de los commits de cada persona.

---

## 4. El ciclo de vida de una fase

| # | Paso | Estado | Qué lo cierra |
|---|---|---|---|
| 0 | **Ficha** | ⬜ | La ficha de §A.4, firmada por Edgar (desde el 2026-12-08) |
| 1 | **Objetivo** | ⬜ | El bloque de §2 completo, con el «HOY» medido |
| 2 | **Plan** | ⬜ | Doc de fase desde [`_PLANTILLA_FASE.md`](IMPLEMENTACION/FASES/_PLANTILLA_FASE.md) + **fila en el estado de las fases** (arriba de [`00_ROADMAP_FASES_DETALLE.md`](IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md), entre marcadores; vivía en `CLAUDE.md` hasta el 2026-12-09). Sin fila no existe |
| 3 | **Capas** | 🔨 | Items del tracker agrupados por rebanada, y dentro de cada una por C0→C4, en ese orden |
| 4 | **Ejecución** | 🔨 | Commit con pathspec por item cerrado, `feat([XX.N]): …` |
| 5 | **Aterrizaje** | 🧪→🚀 | CI verde → `ci-green` → `auto-deploy.sh`. Migraciones una por una |
| 6 | **Cierre** | ✅ | La Definición de Terminado de §5, completa |

---

## 5. Definición de Terminado (DoD) — las 8, todas

Una fase se marca ✅ sólo cuando:

1. **La métrica de §2 se midió otra vez** y se publicó el antes/después.
2. **Cada capa quedó verificada o declarada NO MEDIDA.** Nunca cero ni verde dibujado (ADR-056).
3. **Todo endpoint que escribe fue ejercido** por una prueba contra base real con el payload de la pantalla. ⛔ Cero filas por defecto es indistinguible de cero filas por desuso — descartar el defecto antes de culpar a la gente. En lo mediano y lo grande, además, **los escenarios de falla corrieron con su control y a escala real**, y en lo grande el simulacro con gente quedó aprobado (§A.3b).
4. **Toda compuerta nueva se rompió a propósito una vez** y se verificó el rojo. Un gate sin prueba negativa es una intención.
5. **Todo primitivo genérico inventado vive en `libs/` compartido** o quedó como deuda **con nombre** en el tracker (ADR-056).
6. **Tracker, `03_LOG_REVISIONES.md` y el estado de las fases del roadmap reflejan el estado real**, y la decisión técnica relevante tiene su ADR.
7. **Está en prod y ya lo usó la persona que lo va a usar** (§A, desde el 2026-12-08), o está escrito explícitamente **por qué no** y qué falta.
8. **Ninguna advertencia abierta** (2026-12-08). Cada «NO MEDIDO», «sin validación visual» o riesgo que dejó la fase es un **candado que frena** o una **decisión del PM por escrito** que lo asume; y cada lección de su bitácora apunta a la **estructura** que la hace cumplir (pieza en `libs/`, candado o prueba con el caso real). Lo que sólo quedó escrito cuenta como no hecho. Ver §5b.

---

## 5b. Lo que se escribe obliga — el precedente del 2026-12-08

> Edgar, la noche del primer 13+13 real (La Piedad Abastos): *«necesitamos cambiar la forma de trabajar,
> y de ahora en adelante cada sesión aprenderá de nuestro error»*. Detalle y mediciones en la
> [bitácora del día](IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#por-qué-lo-escrito-no-frenó-nada--el-análisis-de-fondo).

**Lo que pasó.** No faltó análisis: sobró, y no frenó nada. Cada falla del día estaba escrita entre dos y
cuatro días antes: «sin ensayo aprobado, la apertura falla o se mueve la fecha», «con la gente que hoy
tiene cuenta no alcanza», «27 de 28 contadores van a recuento completo», «NO MEDIDO si el croquis
corresponde al piso». La tabla para decidir pieza por pieza quedó en borrador y el ensayo con gente real
nunca se hizo. Mientras tanto, la fase acumuló 29 documentos (1.2 MB) y llegó al evento con 2 de sus 24
items cerrados.

**El mecanismo.** Generar (código, documentos, advertencias) es casi gratis para una sesión de Claude;
leer, decidir y verificar lo hacen personas, y es caro. Sin un límite, el volumen crece hasta diluir la
atención y lo importante queda enterrado. Escribir el análisis se siente como avanzar, nada conecta una
advertencia con un alto, y con una fecha fija cada advertencia se vuelve negociable. Es el mismo defecto
que se le diagnosticó al producto en Yurécuaro —«los controles avisaban en vez de frenar»—, viviendo en la
forma de trabajar.

**Las reglas que salen de aquí** (la 21 a la 26 de `CLAUDE.md`; desde el 2026-12-09, fundidas en sus leyes y en «Nunca» 10 y 11):

| # | Regla | Cómo se cumple en una fase |
|---|---|---|
| 21 | **Una advertencia frena o se firma** | Cada «NO MEDIDO» o riesgo de algo que va a uso real se convierte en candado, o en un renglón firmado por el PM («asumo este riesgo»). La tercera categoría, «quedó documentado», no existe |
| 22 | **Una lección es estructura o no está aprendida** | Cada lección de la bitácora lleva la ruta de su pieza compartida, candado o prueba. Sin ella se marca «todavía no aprendida». Antes de construir una pieza se busca la lección ya escrita de su tema |
| 23 | **Un evento en vivo tiene veda** | D-7: no entra nada nuevo a su alcance. D-2: ensayo con gente real aprobado con ese código, equipo y permisos verificados, tabla pieza por pieza firmada; si falta algo, se mueve la fecha o se recorta el alcance, decidido de antemano. Día D: sólo el arreglo que se pidió |
| 24 | **Antes de generar, quién lo lee y cuándo** | Un documento nuevo reemplaza o cierra otro. Cada fase tiene una página para el PM: estado, lo que frena y lo que decide. El avance se reporta en items cerrados |
| 25 | **Con gente operando, no se interviene por fuera del sistema** | Ni datos, ni papeles, ni estados por la API o la base: una acción del sistema, o se ensaya antes en una copia |
| 26 | **Lo nuevo sobre lo viejo: se recorre lo heredado** | Al montar sobre una pieza existente se listan los comportamientos que hereda y se prueba la combinación |

**El ensayo de D-2 es por papel, en teléfono y con cuentas reales**: contador, precapturista, recontador,
supervisor, capitán y cuenta sin acceso. La pantalla que no se recorrió así no sale. *Nueve de los 26
errores del 8-dic eran de pantallas que nadie había usado con su papel.*

**El análisis que lo sustenta, error por error y por el proceso que lo produjo** —no por su resultado—:
[«El proceso detrás de cada error»](IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#el-proceso-detrás-de-cada-error).
En una frase: el proceso validó la **pieza** (que compile, que pase sus pruebas) y no el **proceso** donde
la pieza vive (la persona con el teléfono, la pieza vieja de al lado, el dato real, la regla de negocio,
el día del evento).

⛔ **Pendiente: que estas reglas se EJECUTEN, no sólo se pidan** (regla 22 aplicada a sí misma). Los
candados propuestos, por orden: (1) el despliegue automático se niega a soltar mientras haya un folio de
inventario en conteo; (2) abrir un folio real exige el ensayo aprobado con el commit que corre; (3) la
revisión de preparación del día anterior (cuentas, mapa contra Kepler, factores, volumen esperado de
recuentos); (4) toda captura de una cantidad pasa por una sola pieza con unidad y factor. Hasta que
existan, estas reglas son una intención (regla 12).

---

## 6. Qué skill en qué paso

| Paso | Skill | Por qué |
|---|---|---|
| Objetivo vago → fase | `spec` | Convierte intención en spec ejecutable antes de codear |
| Revisar el plan | `plan-eng-review` · `autoplan` | Antes de la primera línea, no después |
| Revisar el plan (diseño, antes de C3) | **`auditoria-diseno` §9** | Un rótulo que miente se corrige en el plan con una línea; en la pantalla, con una reescritura |
| Navegar 181 docs | `graphify` | El repo no cabe en una ventana de contexto |
| Causa raíz de un bug | `investigate` | Investigar el proceso REAL antes de concluir |
| Frontend (C3) | **`diseno`** ⛔ obligatoria | Reemplaza a todas las skills de diseño genéricas |
| Antes de empujar | `code-review` · `security-review` | Más los `check:*` que sólo corren en CI |
| Cierre de sprint | `retro` → `03_LOG_REVISIONES.md` | |
| Aprendizaje nuevo | `learn` → `docs/GOTCHAS.md` | |
| Relevo entre sesiones | `context-save` / `context-restore` | Varias sesiones sobre un solo árbol |
| Alcance acotado | `freeze` / `guard` | El árbol es compartido |

⛔ **Prohibidas acá, por regla del proyecto y no por gusto:**
- `ship` · `land-and-deploy` · `canary` · `setup-deploy` — asumen un flujo de PR y despliegue propios. Acá manda `ci-green` + [`ops/prod/auto-deploy.sh`](../ops/prod/auto-deploy.sh).
- `qa` · `qa-only` · `browse` · `benchmark` · `open-gstack-browser` · `pair-agent` — **exigen levantar la app en local**, que choca de frente con la prohibición medida del 2026-10-02 (6 conexiones a prod desde una laptop; 22 min de candado de migraciones para nada).
- `health` · `devex-review` — duplican las ~25 compuertas `check:*` que ya existen y ya tienen prueba negativa.
- `design-consultation` · `design-html` · `design-shotgun` · `design-review` y las 14 de `.claude/skills-desactivadas/` — las reemplaza `diseno` + [`DESIGN.md`](../DESIGN.md).

---

## 7. Fase 0 — la campaña de aterrizaje (antes de abrir nada nuevo)

⚠️ **Esto ya no bloquea abrir fases** (2026-11-27, con el tope). La frase era «no se abre ninguna
fase nueva hasta terminar esto», y entre el 2026-10-28 y el 2026-11-27 **se abrieron 8** con la
campaña sin terminar. Sigue siendo el trabajo más valioso del tablero —lo construido y no aterrizado
es inversión parada, y por eso es **prioridad 3** en `criterios.md`—, pero se compite por tiempo,
no por un portón.

| # | Item | Salida |
|---|---|---|
| **0.1** | Clasificar los **330 items 🧪**: a prod (🚀), a ⏸️, o a ❌ muerto | Tracker sin 🧪 huérfano |
| **0.2** | Los **271 ⚠️ BLOCKED**: cada uno gana **dueño + causa**, o se cierra | Ningún bloqueo anónimo |
| **0.3** | Los **133 docs de `FASES/` sin fila en el roadmap**: fila, o a `FASES/archivo/` | 1 doc vivo = 1 fila |
| **0.4** | Cada fase 🔨 con su **objetivo medido** de §2, su **dueño** y su **cierre comprometido** | `caducidad.js` en verde |

Al terminar, entrada en [`03_LOG_REVISIONES.md`](IMPLEMENTACION/03_LOG_REVISIONES.md) con las cifras de §0 remedidas.
