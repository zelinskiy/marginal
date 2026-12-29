import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const pdfjs = 'node_modules/pdfjs-dist';

if (process.argv.includes('--test')) {
  rmSync('dist-test', { recursive: true, force: true });
  await esbuild.build({
    entryPoints: readdirSync('test').filter(f => f.endsWith('.test.ts')).map(f => `test/${f}`),
    outdir: 'dist-test', bundle: true, platform: 'node', format: 'esm',
    outExtension: { '.js': '.mjs' },
  });
  process.exit(0);
}

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/pdfjs', { recursive: true });
mkdirSync('build', { recursive: true });
cpSync(`${pdfjs}/legacy/build/pdf.worker.min.mjs`, 'dist/pdfjs/pdf.worker.min.mjs');
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`${pdfjs}/${dir}`, `dist/pdfjs/${dir}`, { recursive: true });
}
cpSync(`${pdfjs}/LICENSE`, 'dist/pdfjs/LICENSE');

const builds = [
  { entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', external: ['vscode'], loader: { '.html': 'text' } },
  {
    entryPoints: { viewer: 'webview/main.ts' }, outdir: 'dist', platform: 'browser', format: 'esm',
    loader: { '.svg': 'dataurl', '.gif': 'dataurl', '.png': 'dataurl' },
    // pdf_viewer.mjs reads pdf.js from a global, which webview/pdfjs.ts sets first.
  },
].map(o => ({ bundle: true, target: 'es2022', minify: true, logLevel: 'info', ...o }));

if (process.argv.includes('--watch')) {
  for (const o of builds) await (await esbuild.context(o)).watch();
} else {
  await Promise.all(builds.map(o => esbuild.build(o)));
}
