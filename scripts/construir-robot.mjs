// Empaqueta el robot de Perú en un solo archivo que el servidor descarga desde la app.
import { build } from 'esbuild';
await build({
  entryPoints: ['robot/robot-peru.ts'],
  bundle: true, platform: 'node', format: 'esm', target: 'node18',
  outfile: 'web/robot/robot-peru.mjs', minify: true, legalComments: 'none',
  banner: { js: '// Alerta Remates – robot de Perú (generado con scripts/construir-robot.mjs; no editar a mano)' },
});
console.log('robot empaquetado en web/robot/robot-peru.mjs');
