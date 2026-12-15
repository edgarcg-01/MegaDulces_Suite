import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { ThemeService } from '../../../core/services/theme.service';
import { HapticService } from '../../../core/services/haptic.service';
import { ActivatedRoute, Router } from '@angular/router';
import { AVISO_SESION_VENCIDA, volverSeguro } from '../../../core/http/sesion-vencida';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './login.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.css'],
})
export class LoginComponent implements OnInit {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  public themeService = inject(ThemeService);
  private haptic = inject(HapticService);

  loginForm = this.fb.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  errorMessage: string | null = null;
  isLoading = false;

  ngOnInit() {
    // Theme is managed globally by ThemeService

    // El vendorGuard redirige acá con ?denied=vendor cuando el rol no tiene
    // acceso a la app de vendedor (en vez del antiguo loop infinito).
    if (this.route.snapshot.queryParamMap.get('denied') === 'vendor') {
      this.errorMessage =
        'Tu usuario no tiene acceso a la app de vendedor. Pide a tu administrador el permiso "Acceso a App Vendedor".';
    } else if (this.route.snapshot.queryParamMap.get('vence') === '1') {
      // `[VTK.29]` Llegó aquí porque la sesión venció a media ruta: se le dice, no se le deja adivinar.
      this.errorMessage = AVISO_SESION_VENCIDA;
    }
  }

  toggleTheme() {
    this.haptic.selection();
    this.themeService.toggleMonochrome();
  }

  onSubmit() {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;
    this.errorMessage = null;

    // Multi-tenant login (auth-mt). En beta Mega Dulces es el único tenant, así
    // que tenant_slug está hardcoded. El JWT resultante incluye tenant_id, sin
    // el cual todos los endpoints /commercial/* fallan con 500 porque el
    // TenantContextInterceptor del backend no puede resolver el contexto.
    this.authService
      .loginMt({
        tenant_slug: 'mega_dulces',
        username: this.loginForm.value.username!,
        password: this.loginForm.value.password!,
      })
      .subscribe({
        next: () => {
          this.isLoading = false;
          this.haptic.notification('success');
          // App del vendedor: a su home (vendorGuard valida el rol). `[VTK.29]` Si llegó por una
          // sesión vencida, de regreso a la pantalla donde estaba (sólo rutas /vendor: `volverSeguro`).
          const volver = volverSeguro(this.route.snapshot.queryParamMap.get('volver'));
          if (volver) this.router.navigateByUrl(volver);
          else this.router.navigate(['/vendor']);
        },
        error: (err) => {
          this.isLoading = false;
          this.haptic.notification('error');
          if (err.status === 401) {
            this.errorMessage =
              'Credenciales incorrectas. Verifica tu usuario y contraseña.';
          } else if (err.status === 429) {
            // `[VTK.29]` El login acepta 5 intentos por minuto por red: no es la señal, es esperar.
            this.errorMessage = 'Hubo muchos intentos desde esta red. Espera un minuto y vuelve a intentar.';
          } else {
            this.errorMessage = 'Error de conexión. Inténtalo de nuevo.';
          }
        },
      });
  }
}
