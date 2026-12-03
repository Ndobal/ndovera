import { buildPrintDocument } from './printElement';

test('the print document holds only the element and the page styles, in the light theme', () => {
  const element = document.createElement('div');
  element.innerHTML = '<h1>Result of Ada</h1><table><tr><td>Mathematics</td><td>78</td></tr></table>';
  const html = buildPrintDocument(element, { title: 'Ada — First term', styles: ['<style>.x{color:red}</style>'], baseUrl: 'https://school.ndovera.com/' });
  expect(html).toContain('<base href="https://school.ndovera.com/">');
  expect(html).toContain('<title>Ada — First term</title>');
  expect(html).toContain('.x{color:red}');
  expect(html).toContain('Result of Ada');
  expect(html).toMatch(/@page \{ size: A4/);
  expect(html).toMatch(/overflow: visible !important/);
  expect(html).not.toMatch(/<html[^>]*class="[^"]*dark/);
});
