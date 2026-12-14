import { BASE_PATH } from "./site";

// Spread into pdfjs.getDocument(). These point at the copies made by
// scripts/copy-pdfjs-assets.mjs, so CJK / non-embedded fonts, JPEG2000, JBIG2 and ICC
// profiles all work offline instead of silently degrading.
const root = `${BASE_PATH}/pdfjs/`;

export const PDFJS_ASSET_OPTIONS = {
  cMapUrl: `${root}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${root}standard_fonts/`,
  wasmUrl: `${root}wasm/`,
  iccUrl: `${root}iccs/`,
};
