// Entorno de pruebas de Angular sobre Vitest, igual que las otras apps (ver apps/vendor/src/test-setup.ts).
import '@analogjs/vitest-angular/setup-zone';
import { setupTestBed } from '@analogjs/vitest-angular/setup-testbed';

setupTestBed({ zoneless: false });
