/** `[CPK.1.7.2]` Lo que comparten los armadores de precio de esta carpeta. No sale en el barril de la librería. */
export const n = (v: string | null | undefined): number => (v == null || String(v).trim() === '' ? NaN : Number(v));
export const mismo = (a: string | null, b: string | null): boolean =>
  a != null && b != null && String(a).trim() !== '' && String(b).trim() !== '' && Number(a) === Number(b);
