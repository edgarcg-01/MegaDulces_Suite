# Censo de cajas de mostrador (`[PDV.6]`)

La caja de la Suite (`/tienda/caja`) necesita saber, de cada una de las 37 cajas, con qué hardware cuenta antes de
decidir cómo maneja la gaveta y la impresora (D-I3 en
[`FASE_PDV_ANEXO_IMPLEMENTACION.md`](../../docs/IMPLEMENTACION/FASES/FASE_PDV_ANEXO_IMPLEMENTACION.md)).

## En cada caja (lo corre el encargado, ~2 minutos)

1. Copiar `censo-caja.ps1` a la caja (o abrirlo desde la carpeta compartida).
2. Abrir **PowerShell** (no ISE) y correr:

   ```powershell
   powershell -ExecutionPolicy Bypass -File censo-caja.ps1
   ```

3. Contestar sucursal, caja, nombre, si el cajón va a la impresora y si hay báscula, y **escanear un producto**
   cuando lo pida (así se mide si el lector termina con Enter).
   Después, **pasar por el lector el QR de prueba en la pantalla de un teléfono** (`qr-prueba.gif`, mandado por
   WhatsApp, con el brillo al máximo). Mide si el lector lee QR desde una pantalla y si lo teclea completo
   (`[PDV.QR.0]`: el supervisor autorizará con un QR de su teléfono, DH). El texto esperado son 154 caracteres:
   `MDQRPRUEBA` seguido de `0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ` cuatro veces.
4. Mandar el `censo-<sucursal>-<caja>-<equipo>.json` que deja junto al script, con **una foto** de la impresora, el
   cajón y el lector.

**Sólo lee**: no abre la gaveta, no imprime, no instala nada. Corre en PowerShell 2 en adelante (Windows 7+).

## Juntar las fichas

```bash
node ops/cajas/consolidar-censo.js <carpeta-con-las-fichas> --universo 37
```

Da la tabla por caja y los conteos que deciden: cuántas tienen la impresora por COM (la gaveta va por el navegador),
cuántas necesitan el agente local, cuántas tienen el navegador a menos de 1280 px (`PDV.UI.8`), lector con Enter y
segunda pantalla para el cliente.

⛔ La tabla lleva nombres de equipo y el repo es público: al doc de la fase va **sólo el resumen por conteos**.

## Qué no mide

- **Si el cajón tiene sensor**: eso lo dice la prueba con la gaveta (abrirla y leer el estado), que sí la abre;
  no va en el censo.
- **La impresora de tickets se reconoce por su nombre**: la que no reconoce sale como «no identificada» y se revisa
  con la foto.
- **La compatibilidad con PowerShell 2 no se probó en un Windows 7 real** (2026-11-03: sólo en Windows 11 con PS 5.1).

## El programa de la caja (`[PDV.AGT]`)

Lleva el ticket y el pulso de la gaveta de la caja de la Suite a la impresora de su PC, y le pregunta si la gaveta está
abierta. Escucha sólo en la propia PC (`127.0.0.1:17411`), así que funciona sin red hacia el servidor. Plan:
[`FASE_PDV_PUNTO_DE_VENTA.md` §0.1g](../../docs/IMPLEMENTACION/FASES/FASE_PDV_PUNTO_DE_VENTA.md). Hoy maneja impresoras
de **red** (R1); las de USB son R2.

### Armar la carpeta del instalador (Sistemas, una vez, con internet)

```bash
node ops/cajas/agente/armar-instalador.js <carpeta-vacía>
```

Baja `node.exe` (Node 24 para Windows de 64 bits) de nodejs.org y lo compara con la huella que nodejs.org publica; si
no coincide, no arma nada. La carpeta (~90 MB) se lleva a cada caja en una USB o por la carpeta compartida.

### En cada caja (lo hace Sistemas, ~1 minuto)

En PowerShell, desde esa carpeta:

```powershell
powershell -ExecutionPolicy Bypass -File instalar.ps1 -Impresora 192.168.0.240   # instala o actualiza
powershell -ExecutionPolicy Bypass -File instalar.ps1 -Buscar                    # no sabes la IP de la impresora
powershell -ExecutionPolicy Bypass -File instalar.ps1 -Reemparejar               # la caja se empareja de nuevo
```

- `-Columnas 42` (con `-Impresora`): caracteres por renglón de la impresora; la caja arma el ticket a ese ancho. La Star
  de red imprime 42; otra impresora se mide con un ticket de prueba antes de instalar (`[PDV.TKT]` DT1). Sin él, 42.

- Queda en `%LOCALAPPDATA%\MegaDulces\CajaAgente` y arranca solo al entrar a Windows (acceso directo en la carpeta
  Inicio). Está hecho para no pedir administrador (sin probar todavía). Si se cae, su vigilante (`iniciar.ps1`) lo vuelve a levantar a los 5 s.
- Al terminar dice si la impresora contesta. Después, en la caja de la Suite: **Turno y equipo › Conectar gaveta** y
  **Permitir** al aviso de Chrome (una vez por PC). El menú «Turno y equipo» dice la versión del programa y si la
  impresora contesta.
- Para quitarlo: `desinstalar.ps1`, que está en la misma carpeta del programa.
- Reservar en el router la IP de cada impresora de red: si cambia, el programa deja de encontrarla.

### Lo que pide y lo que no está medido

- **Windows 10 u 11 de 64 bits** (Node 24). En Windows 7, 8 o de 32 bits el instalador se niega y lo dice. El censo
  (versión 3) cuenta cuántas cajas pueden instalarlo y cuántas ya lo tienen.
- ⚠️ **La Star BSC10 de red acepta una sola conexión, y de fábrica no tiene tiempo límite** («9100 Data Timeout 0»).
  Si el programa se cierra de golpe (lo matan, se cae, se va la luz de la PC), la Star puede quedarse ocupada: medido
  el 2026-12-17, 2 de 5 cierres forzados la dejaron sin aceptar al programa 126 s y más de 200 s. Dos remedios:
  - el instalador y el desinstalador le piden salir en orden (4 de 4 reinstalaciones sin espera);
  - ⭐ **en cada Star de red, poner «#9100 Data Timeout» en 30** (el mínimo que ofrece): su página web › Login ›
    System Configuration, y después Save › «Save → Restart device». Con 30, 11 de 11 cierres forzados volvieron a
    imprimir en 7 s, y la conexión viva no se corta (el programa le pregunta su estado cada 0.3 s). Un corte de luz de
    la PC no se probó.
- ⚠️ **La página de configuración de la Star de Sistemas aceptaba la contraseña de fábrica**: cualquiera en la red podía
  cambiarle la IP o la configuración. Al instalar, cambiarla y guardarla fuera del repo.
- Sólo probado en Windows 11 con la Star de red de Sistemas. No se probó en una caja de sucursal ni sin permisos de
  administrador.
