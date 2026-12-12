import type { NextFunction, Request, Response } from 'express';

/**
 * `[OPS.SEC.1]` La documentacion de la API (Swagger) no contesta a internet.
 *
 * Medido el 2026-12-11 desde afuera: `https://megadulcessuite.com/api/docs` y `/api/docs-json`
 * contestaban 200 sin sesion, con 884 KB que describen las 2,381 rutas de la API. Las rutas siguen
 * pidiendo sesion, pero el mapa entero quedaba a la vista de cualquiera.
 *
 * Lo que entra de internet pasa por el tunel de Cloudflare, que pone `cf-connecting-ip` en cada
 * peticion (y reemplaza el que mande el cliente). A esas se les contesta 404, igual que a una ruta
 * que no existe. Desde la red de la oficina (`192.168.0.222:30080`) no hay tunel ni encabezado y
 * Swagger sigue igual: los devs no levantan la API en local y lo consultan ahi.
 */
export function swaggerSoloEnLaRed(prefijo: string) {
  const ruta = `/${prefijo}/docs`;
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.path.startsWith(ruta) && req.headers['cf-connecting-ip']) {
      res.status(404).json({ message: `Cannot GET ${req.path}`, error: 'Not Found', statusCode: 404 });
      return;
    }
    next();
  };
}
