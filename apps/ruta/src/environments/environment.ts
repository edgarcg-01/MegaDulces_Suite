import { Capacitor } from '@capacitor/core';

/**
 * [RD.CAJA.9] A qué servidor le habla la app. Instalada, sus pantallas viven DENTRO del equipo: no hay servidor web que
 * complete una dirección relativa, así que va completa. En un navegador (sólo para desarrollar) se queda relativa.
 */
export const environment = {
  apiUrl: Capacitor.isNativePlatform() ? 'https://megadulcessuite.com/api' : '/api',
};
