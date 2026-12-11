import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

process.env.PORT = '5173';
process.env.BASE_PATH = './';

await build({
  configFile: path.join(projectRoot, '..', 'vite.config.ts'),
  mode: 'production',
});
