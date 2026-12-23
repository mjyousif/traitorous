/**
 * Rewrites a map's SVG markup from its parsed elements, so the page draws only the shapes, text
 * and paint servers map art may use. `backend/security/map_assets.py` applies the same element
 * list when a map is saved.
 */

const ALLOWED_ELEMENTS = `
  svg g defs symbol use switch title desc
  path rect circle ellipse line polyline polygon text tspan textPath
  linearGradient radialGradient stop pattern clipPath mask marker filter
  feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting
  feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR
  feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting
  feSpotLight feTile feTurbulence
`;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const MAX_DEPTH = 100;

const canonicalNames = new Map(
  ALLOWED_ELEMENTS.trim()
    .split(/\s+/)
    .map((name) => [name.toLowerCase(), name]),
);
const LOCAL_REF = /^#[\w.\-:]+$/;
const CSS_LOADS =
  /\\|@import|expression\(|javascript:|behavior:|image-set\(|image\(|src\(/i;
const LOCAL_CSS_URL = /url\(\s*(['"]?)#[\w.\-:]+\1\s*\)/gi;

function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSafeValue(name: string, value: string): boolean {
  if (name.startsWith('on')) return false;
  if (['href', 'src', 'action', 'formaction'].includes(name)) {
    return LOCAL_REF.test(value.trim());
  }
  return (
    !CSS_LOADS.test(value) && !/url\(/i.test(value.replace(LOCAL_CSS_URL, ''))
  );
}

function writeAttributes(el: Element): string {
  const kept = new Map<string, string>();
  for (const attr of el.attributes) {
    let name = attr.localName;
    if (attr.namespaceURI === XLINK_NS && name === 'href') {
      if (el.hasAttribute('href')) continue;
    } else if (attr.namespaceURI === XML_NS) {
      name = `xml:${name}`;
    } else if (attr.namespaceURI !== null) {
      continue;
    }
    if (isSafeValue(attr.localName.toLowerCase(), attr.value)) {
      kept.set(name, attr.value);
    }
  }
  return [...kept].map(([k, v]) => ` ${k}="${escapeMarkup(v)}"`).join('');
}

function writeChildren(el: Element, textOnly: boolean, depth: number): string {
  let out = '';
  for (const node of el.childNodes) {
    if (
      node.nodeType === Node.TEXT_NODE ||
      node.nodeType === Node.CDATA_SECTION_NODE
    ) {
      out += escapeMarkup(node.nodeValue ?? '');
    } else if (node.nodeType === Node.ELEMENT_NODE && !textOnly) {
      out += writeElement(node as Element, depth + 1);
    }
  }
  return out;
}

function writeElement(el: Element, depth: number): string {
  const name = canonicalNames.get(el.localName.toLowerCase());
  const isSvg = el.namespaceURI === SVG_NS || el.namespaceURI === null;
  if (!name || !isSvg || depth > MAX_DEPTH) return '';
  const inner = writeChildren(el, name === 'title' || name === 'desc', depth);
  const open = `<${name}${writeAttributes(el)}`;
  return inner ? `${open}>${inner}</${name}>` : `${open}/>`;
}

const cache = new Map<string, string>();

/** The markup (a document or a run of elements) rewritten, or `''` when it is not valid XML. */
export function cleanSvg(markup: string): string {
  const hit = cache.get(markup);
  if (hit !== undefined) return hit;
  const body = markup.replace(/^\uFEFF?\s*<\?xml[^>]*\?>/, '');
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}">${body}</svg>`,
    'image/svg+xml',
  );
  const failed = doc.getElementsByTagName('parsererror').length > 0;
  const out = failed ? '' : writeChildren(doc.documentElement, false, 0);
  if (cache.size >= 64) cache.clear();
  cache.set(markup, out);
  return out;
}
