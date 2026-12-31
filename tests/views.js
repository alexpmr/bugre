import { readFileSync } from 'node:fs';
/** Nomes das câmeras lidos do código, porque viewer.js só roda no navegador. */
export const VIEWNAMES = () => [...readFileSync(new URL('../js/viewer.js', import.meta.url), 'utf8').match(/VIEWS = \{([\s\S]*?)\};/)[1].matchAll(/(\w+): \[\[/g)].map(m => m[1]);
