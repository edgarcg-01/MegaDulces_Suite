import { computed, inject, Injectable, signal } from '@angular/core';
import type { BuyFromLineSupplier, BuyFromProduct } from '@megadulces/contracts';
import { ComprasService } from './compras.service';
import { type CostoComprarA, costoDeProveedor, type GrupoProveedores, gruposDeProveedores, type ProveedorRef, proveedorDe } from './pedido-comprar-a';

/** Un producto de la mesa, con su línea. */
export interface ProductoDeMesa { product_id: string; supplier_id: string | null; supplier_name: string | null }
interface Par { product_id: string; warehouse_id: string }
const llave = (pid: string, otro: string): string => `${pid}|${otro}`;

/**
 * `[PQ.203]` Lo elegido en «Se le compra a», mientras se arma el pedido. Vive con la pantalla (se provee en ella).
 * Con ninguna línea encendida no pide ni cambia nada: la mesa trabaja como siempre.
 */
@Injectable()
export class PedidoComprarAStore {
  private readonly api = inject(ComprasService);

  /** Las líneas encendidas. Si no se pudieron leer queda vacío: el servidor rechaza el pedido y dice que se recargue. */
  private readonly lineas = signal<ReadonlySet<string>>(new Set());
  private readonly ofertas = signal<ReadonlyMap<string, BuyFromProduct>>(new Map());
  private readonly entregan = signal<readonly BuyFromLineSupplier[]>([]);
  private readonly fallaron = signal<ReadonlySet<string>>(new Set());
  private readonly enCurso = new Set<string>();
  private readonly elegidos = signal<Readonly<Record<string, ProveedorRef>>>({});
  private readonly capturados = signal<Readonly<Record<string, number>>>({});

  private readonly porProducto = computed(() => {
    const m = new Map<string, BuyFromProduct>();
    for (const o of this.ofertas().values()) if (!m.has(o.product_id)) m.set(o.product_id, o);
    return m;
  });

  cargarLineas(): void {
    // Opcional a propósito: las pruebas anteriores montan la mesa con un servicio que no trae esta llamada.
    (this.api as Partial<ComprasService>).openSupplierLines?.().subscribe({
      next: (r) => this.lineas.set(new Set(r.lines.map((l) => l.supplier_id))),
      error: () => this.lineas.set(new Set()),
    });
  }

  abierta(r: ProductoDeMesa): boolean { return !!r.supplier_id && this.lineas().has(r.supplier_id); }

  /** Pide lo que falte. Lo que falló no se repite solo: espera a `reintentar`. */
  pedir(pares: readonly Par[]): void {
    const faltan = pares.filter((p) => {
      const k = llave(p.product_id, p.warehouse_id);
      return !this.ofertas().has(k) && !this.enCurso.has(k) && !this.fallaron().has(k);
    });
    if (!faltan.length) return;
    const llaves = faltan.map((p) => llave(p.product_id, p.warehouse_id));
    for (const k of llaves) this.enCurso.add(k);
    const fin = () => { for (const k of llaves) this.enCurso.delete(k); };
    this.api.buyFromOptions(faltan).subscribe({
      next: (r) => {
        fin();
        if (!r.enabled) { this.cargarLineas(); return; }   // se apagó con la pantalla abierta
        const m = new Map(this.ofertas());
        for (const p of r.products) m.set(llave(p.product_id, p.warehouse_id), p);
        this.ofertas.set(m);
        const ya = new Set(r.suppliers.map((s) => llave(s.line_supplier_id, s.supplier_id)));
        this.entregan.update((xs) => [...xs.filter((s) => !ya.has(llave(s.line_supplier_id, s.supplier_id))), ...r.suppliers]);
        this.fallaron.update((s) => new Set([...s, ...llaves.filter((k) => !m.has(k))]));
      },
      error: () => { fin(); this.fallaron.update((s) => new Set([...s, ...llaves])); },
    });
  }
  reintentar(): void { this.fallaron.set(new Set()); }
  /** El servidor rechazó el pedido: lo leído puede ser viejo. Lo elegido se conserva. */
  refrescar(): void { this.ofertas.set(new Map()); this.reintentar(); this.cargarLineas(); }

  proveedor(pid: string): ProveedorRef | null { return proveedorDe(this.porProducto().get(pid), this.elegidos()[pid]); }
  /** Lo eligió la persona (no es la propuesta). */
  loEligio(pid: string): ProveedorRef | null { return this.elegidos()[pid] ?? null; }

  costo(pid: string, warehouseId: string | undefined): CostoComprarA {
    const k = llave(pid, warehouseId ?? '');
    if (!warehouseId || this.fallaron().has(k)) return { estado: 'error' };
    const o = this.ofertas().get(k);
    if (!o) return { estado: 'cargando' };
    const p = this.proveedor(pid);
    return p ? costoDeProveedor(o, p.id, this.capturados()[llave(pid, p.id)]) : { estado: 'sin_proveedor' };
  }
  capturado(pid: string): number | null {
    const p = this.proveedor(pid);
    return p ? this.capturados()[llave(pid, p.id)] ?? null : null;
  }

  opciones(r: ProductoDeMesa, todos: readonly ProveedorRef[]): GrupoProveedores[] {
    const o = this.porProducto().get(r.product_id)?.options ?? [];
    const suyos = o.filter((x) => x.supplier_id).map((x) => ({ id: x.supplier_id as string, name: x.name ?? x.code }));
    return gruposDeProveedores(suyos, this.deLaLinea(r), todos, o.filter((x) => !x.supplier_id).map((x) => x.name ?? x.code));
  }
  /** Para la orden completa: quien entrega la línea, y los demás. */
  opcionesDeLinea(r: ProductoDeMesa, todos: readonly ProveedorRef[]): GrupoProveedores[] {
    return gruposDeProveedores([], this.deLaLinea(r), todos);
  }
  private deLaLinea(r: ProductoDeMesa): ProveedorRef[] {
    const xs = this.entregan().filter((s) => s.line_supplier_id === r.supplier_id).map((s) => ({ id: s.supplier_id, name: s.name }));
    return r.supplier_id ? [...xs, { id: r.supplier_id, name: r.supplier_name ?? '' }] : xs;
  }

  elegir(pids: readonly string[], p: ProveedorRef): void {
    this.elegidos.update((m) => ({ ...m, ...Object.fromEntries(pids.map((pid) => [pid, p])) }));
  }
  capturar(pid: string, monto: number | null): void {
    const p = this.proveedor(pid);
    if (!p) return;
    const m = { ...this.capturados() };
    if (monto != null && monto > 0) m[llave(pid, p.id)] = monto; else delete m[llave(pid, p.id)];
    this.capturados.set(m);
  }

  /** Para el borrador: sólo lo que hizo la persona. */
  foto(): { e: Record<string, ProveedorRef>; c: Record<string, number> } { return { e: { ...this.elegidos() }, c: { ...this.capturados() } }; }
  restaurar(f: unknown): void {
    const x = f as Partial<ReturnType<PedidoComprarAStore['foto']>> | null | undefined;
    if (x?.e && typeof x.e === 'object') this.elegidos.set(x.e);
    if (x?.c && typeof x.c === 'object') this.capturados.set(x.c);
  }
  olvidar(pids?: ReadonlySet<string>): void {
    const quedan = <T>(m: Readonly<Record<string, T>>) =>
      Object.fromEntries(pids ? Object.entries(m).filter(([k]) => !pids.has(k.split('|')[0])) : []) as Record<string, T>;
    // Lo recién generado puede traer un costo capturado: la siguiente vez se vuelve a leer, para que se proponga.
    if (pids) this.ofertas.update((m) => new Map([...m].filter(([k]) => !pids.has(k.split('|')[0]))));
    this.elegidos.set(quedan(this.elegidos()));
    this.capturados.set(quedan(this.capturados()));
  }
}
