// Look reads the example files from this project.
// The bundler uses the same project root.
import { fileURLToPath } from 'node:url';

export function laid() {
  return fileURLToPath(new URL('..', import.meta.url));
}
