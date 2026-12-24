import type { FlagDesign, LoadedFlagAsset } from '../types/mapPack';

/** Generate a clean XML-valid `<svg viewBox="0 0 60 40">` flag from a design. */
export function buildProceduralFlagSvg(cfg: FlagDesign): string {
  const {
    pattern,
    primaryColor: c1,
    secondaryColor: c2,
    tertiaryColor: c3,
    emblem,
    emblemColor,
  } = cfg;
  let body = '';
  if (pattern === 'vertical-tricolor') {
    body = `<rect width="20" height="40" fill="${c1}"/><rect x="20" width="20" height="40" fill="${c2}"/><rect x="40" width="20" height="40" fill="${c3}"/>`;
  } else if (pattern === 'horizontal-tricolor') {
    body = `<rect width="60" height="13.4" fill="${c1}"/><rect y="13.3" width="60" height="13.4" fill="${c2}"/><rect y="26.6" width="60" height="13.4" fill="${c3}"/>`;
  } else if (pattern === 'bicolor-horizontal') {
    body = `<rect width="60" height="20" fill="${c1}"/><rect y="20" width="60" height="20" fill="${c2}"/>`;
  } else if (pattern === 'nordic-cross') {
    body = `<rect width="60" height="40" fill="${c1}"/><rect x="18" width="10" height="40" fill="${c2}"/><rect y="15" width="60" height="10" fill="${c2}"/><rect x="20" width="6" height="40" fill="${c3}"/><rect y="17" width="60" height="6" fill="${c3}"/>`;
  } else if (pattern === 'saltire') {
    body = `<rect width="60" height="40" fill="${c1}"/><path d="M0,0 L60,40 M60,0 L0,40" stroke="${c2}" stroke-width="8"/><path d="M0,0 L60,40 M60,0 L0,40" stroke="${c3}" stroke-width="4"/>`;
  } else {
    body = `<rect width="60" height="40" fill="${c1}"/><rect y="10" width="60" height="10" fill="${c2}"/><rect y="30" width="60" height="10" fill="${c2}"/><rect width="26" height="20" fill="${c3}"/>`;
  }

  let emblemSvg = '';
  if (emblem === 'star') {
    emblemSvg = `<polygon points="30,11 32.4,17.8 39.5,17.8 33.8,22 36,28.8 30,24.6 24,28.8 26.2,22 20.5,17.8 27.6,17.8" fill="${emblemColor}"/>`;
  } else if (emblem === 'crown') {
    emblemSvg = `<path d="M21,26 L21,17 L25,21 L30,14 L35,21 L39,17 L39,26 Z" fill="${emblemColor}"/>`;
  } else if (emblem === 'shield') {
    emblemSvg = `<path d="M23,12 L37,12 L37,22 C37,27 30,30 30,30 C30,30 23,27 23,22 Z" fill="${emblemColor}"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40">${body}${emblemSvg}</svg>`;
}

export function designedFlagAsset(design: FlagDesign): LoadedFlagAsset {
  return { kind: 'svg', svg: buildProceduralFlagSvg(design) };
}
