// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanSvg } from './cleanSvg';
import { splitLongStrokes } from './splitLongStrokes';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const mapsDir = join(srcDir, '..', '..', 'maps');

function filesUnder(dir: string, ext: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full, ext);
    return entry.name.endsWith(ext) ? [full] : [];
  });
}

/** Every element's name, attributes and own text, in document order, as the page draws them. */
function shape(markup: string) {
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  host.innerHTML = markup;
  return [...host.querySelectorAll('*')].map((el) => [
    el.namespaceURI,
    el.tagName,
    [...el.attributes]
      .filter((a) => a.name !== 'xmlns')
      .map((a) => [a.name, a.value]),
    el.children.length ? '' : el.textContent,
  ]);
}

describe('cleanSvg', () => {
  it('keeps every bundled map drawing as it is', () => {
    const files = filesUnder(mapsDir, '.svg');
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const markup = readFileSync(file, 'utf8');
      expect(shape(cleanSvg(markup)), file).toEqual(shape(markup));
    }
  });

  it('writes only what the XML parser read as elements and text', () => {
    expect(
      cleanSvg(
        '<!-- note --><?tool x?><g><![CDATA[a < b]]><!-- <path/> --></g>',
      ),
    ).toBe('<g>a &lt; b</g>');
  });

  it('leaves out elements and attributes map art may not use', () => {
    expect(
      cleanSvg(
        '<style>g{}</style><div>x</div><g onclick="x" fill="red"><image href="#a"/></g>',
      ),
    ).toBe('<g fill="red"/>');
    expect(cleanSvg('<title>A<g/></title>')).toBe('<title>A</title>');
  });

  it('keeps references inside the drawing and drops others', () => {
    expect(
      cleanSvg(
        '<g xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/><use href="https://x.example/a"/><rect fill="url(#g)" style="fill:url(https://x.example/a)"/></g>',
      ),
    ).toBe('<g><use href="#a"/><use/><rect fill="url(#g)"/></g>');
  });

  it('reads a document with an XML declaration, and draws nothing for broken markup', () => {
    expect(cleanSvg('<?xml version="1.0"?>\n<svg><g/></svg>')).toBe(
      '\n<svg><g/></svg>',
    );
    expect(cleanSvg('<g>')).toBe('');
    expect(cleanSvg('</svg><g/>')).toBe('');
  });

  it('gives splitLongStrokes every attribute, whichever quotes it used', () => {
    const d = `M0,0${Array.from({ length: 100 }, (_, i) => `L${i},${i % 2}`).join('')}`;
    const note = 'a id="b" c';
    const path = `<path data-note='${note}' stroke='red' fill="none" d="${d}"/>`;
    const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    host.innerHTML = splitLongStrokes(cleanSvg(path));
    const group = host.firstElementChild;
    expect(group?.tagName).toBe('g');
    expect(
      [...(group?.attributes ?? [])].map((a) => [a.name, a.value]),
    ).toEqual([
      ['data-note', note],
      ['stroke', 'red'],
      ['fill', 'none'],
    ]);
  });

  it('is the only way inline markup reaches the page', () => {
    const users = filesUnder(srcDir, '.tsx')
      .filter((file) => !file.endsWith('.test.tsx'))
      .filter((file) =>
        readFileSync(file, 'utf8').includes('dangerouslySetInnerHTML='),
      )
      .map((file) => relative(srcDir, file).split('\\').join('/'));
    expect(users).toEqual(['components/ui/InlineSvg.tsx']);
  });
});
