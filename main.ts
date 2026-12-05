import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';

function options(args: string[]): { input: string; output: string } {
  let input: string | undefined;
  let output: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    if (flag !== '--input' && flag !== '--output') {
      throw new Error(`Unknown argument: ${flag}`);
    }
    const value = args[++index];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} requires a path.`);
    if (flag === '--input') input = value;
    else output = value;
  }
  return {
    input: resolve(input ?? '/input'),
    output: resolve(output ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output'),
  };
}

function copyVisibleTree(source: string, destination: string): void {
  if (!existsSync(source)) return;
  if (!statSync(source).isDirectory()) throw new Error(`${source} must be a directory.`);
  mkdirSync(destination, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) copyVisibleTree(from, to);
    else if (entry.isFile()) cpSync(from, to);
  }
}

function run(): void {
  const { input, output } = options(process.argv.slice(2));
  const entryDirectory = dirname(fileURLToPath(import.meta.url));
  const inputFile = statSync(input).isDirectory() ? join(input, 'snapshot.json') : input;
  const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const problem = boardIssue(board, snapshot);
  if (problem !== null) {
    console.error(problem);
    process.exitCode = 1;
    return;
  }

  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(output, 'data.js'), dataScript(radar));
  copyVisibleTree(join(entryDirectory, 'dashboard'), join(output, 'dashboard'));
  copyVisibleTree(join(entryDirectory, 'screenshots'), join(output, 'screenshots'));

  const screenshotsDirectory = join(output, 'screenshots');
  const screenshotCount = existsSync(screenshotsDirectory)
    ? readdirSync(screenshotsDirectory, { withFileTypes: true }).filter(
        (entry) => entry.isFile() && !entry.name.startsWith('.'),
      ).length
    : 0;
  if (screenshotCount < 3) {
    console.error(`Expected at least 3 screenshots beside main.ts in screenshots/; found ${screenshotCount}.`);
    process.exitCode = 1;
    return;
  }

  const dossier = buildDossier(output, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  writeFileSync(join(output, 'dossier.json'), dossier);
}

try {
  run();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
