import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';

// Claro u oscuro, como esté el equipo.
const oscuro = window.matchMedia('(prefers-color-scheme: dark)');
const pintar = () => { for (const e of [document.documentElement, document.body]) e.classList.toggle('theme-monochrome', oscuro.matches); };
pintar();
oscuro.addEventListener('change', pintar);

bootstrapApplication(AppComponent, appConfig).catch((err) => console.error(err));
