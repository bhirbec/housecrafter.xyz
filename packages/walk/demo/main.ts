import { deserialize } from '@housecrafter/domain';
import { mountWalk } from '../src/index.ts';
import sample from './sample-house.json';

const parsed = deserialize(JSON.stringify(sample));
if (!parsed.ok) throw new Error(`Sample house is invalid: ${parsed.error.message}`);

// The demo's Vite config serves the textures package's assets/ at the site root.
const walk = mountWalk(document.getElementById('walk-root')!, parsed.house, { textureBaseUrl: '' });
(window as unknown as { walk: typeof walk }).walk = walk; // for the headless smoke
