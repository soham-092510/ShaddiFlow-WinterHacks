import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const LAMBDAS = [
  'rsvpProcessor',
  'invitationValidator',
  'guestImporter',
  'slotAllocator',
  'seatingOptimizer',
  'constraintValidator',
  'reportGenerator',
  'notificationDispatcher',
  'organizerApi',
];

const outRoot = path.resolve(process.cwd(), 'dist-lambdas');
fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(outRoot, { recursive: true });

for (const name of LAMBDAS) {
  const entry = path.resolve(process.cwd(), 'server', 'lambdas', `${name}.ts`);
  const dir = path.join(outRoot, name);
  fs.mkdirSync(dir, { recursive: true });

  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    outfile: path.join(dir, 'index.mjs'),
    sourcemap: false,
    minify: true,
    // Externalize AWS SDK v3 (provided by AWS Lambda Node.js 22 runtime)
    // and Node built-ins (including lazy-loaded node:sqlite for local dev only).
    external: [
      'node:*',
      '@aws-sdk/*',
    ],
  });

  // Mark bundle directory explicitly as ESM for Lambda runtime
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: `shaadiflow-lambda-${name.toLowerCase()}`, version: '1.0.0', type: 'module' }, null, 2)
  );

  const kb = (fs.statSync(path.join(dir, 'index.mjs')).size / 1024).toFixed(1);
  console.log(`Bundled ${name} -> dist-lambdas/${name}/index.mjs (${kb} KB)`);
}
