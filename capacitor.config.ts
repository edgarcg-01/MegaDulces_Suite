import type { CapacitorConfig } from '@capacitor/cli';

/**
 * [RD.CAJA.9] La app instalable de Ruta Directa (Android). Sus pantallas viajan dentro: abre y vende sin señal.
 * ⛔ `appId` y `androidScheme` no se cambian nunca: con otro valor, Android abre una app vacía y el libro de ventas del equipo
 * queda fuera de alcance.
 */
const config: CapacitorConfig = {
  appId: 'com.megadulces.ruta',
  appName: 'Ruta Directa',
  webDir: 'dist/apps/ruta/browser',
  loggingBehavior: 'debug',
  server: { androidScheme: 'https' },
  android: { path: 'apps/ruta/android', includePlugins: ['@capacitor/app'] },
};

export default config;
