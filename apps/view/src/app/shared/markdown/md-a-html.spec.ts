import { mdAHtml } from './md-a-html';

describe('[PAS.3.1] mdAHtml: lo que escribe el modelo no se vuelve código', () => {
  it('⛔ NEGATIVA: una etiqueta llega escapada', () => {
    const html = mdAHtml('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('⛔ NEGATIVA: una comilla en la liga no abre un atributo', () => {
    const html = mdAHtml('[ver](/a"onmouseover="alert(1))');
    expect(html).not.toMatch(/"\s*onmouseover=/);
    expect(html).toContain('&quot;');
  });

  it('⛔ NEGATIVA: javascript: no se vuelve liga', () => {
    expect(mdAHtml('[x](javascript:alert(1))')).not.toContain('<a ');
  });

  it('arma tabla, negritas y ligas', () => {
    const html = mdAHtml('**4,181** pedidos\n\n| Sucursal | Pedidos |\n|---|---|\n| Padre Hidalgo | 10 |\n\n[pedidos](/comercial/pedidos)');
    expect(html).toContain('<strong>4,181</strong>');
    expect(html).toContain('<table class="tc-table">');
    expect(html).toContain('<a href="/comercial/pedidos" data-internal');
  });
});

describe('[PAS.3.1] ligas que parecen internas y no lo son', () => {
  it('⛔ NEGATIVA: //dominio y /\\dominio no salen como ligas internas', () => {
    expect(mdAHtml('[x](//evil.com/a)')).not.toContain('data-internal');
    expect(mdAHtml('[x](/\\evil.com)')).not.toContain('data-internal');
  });
  it('una liga externa dice a qué dominio va', () => {
    expect(mdAHtml('[doc](https://example.com/a/b)')).toContain('(example.com)');
  });
  it('los encabezados son encabezados y la tabla se recorre con teclado', () => {
    const html = mdAHtml('# Título\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h3 class="tc-md-h tc-md-h1">');
    expect(html).toContain('tabindex="0"');
  });
});
