// The project has no @types/node. These declare only what the tests that read files from disk
// call (styles/cssGuard.test.ts, fileCaseGuard.test.ts, webAppManifest.test.ts).
declare module 'node:fs' {
  interface DirEntry {
    name: string;
    isDirectory(): boolean;
  }
  export function readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): DirEntry[];
  export function readFileSync(
    path: string,
    encoding: 'utf8' | 'latin1',
  ): string;
}

declare module 'node:path' {
  export function dirname(path: string): string;
  export function join(...parts: string[]): string;
  export function relative(from: string, to: string): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string;
}
