// node_modules/three içinden tarayıcının kullandığı dosyaları (ve bağımlılıklarını) vendor/ klasörüne kopyalar.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
const src = 'node_modules/three/';
mkdirSync('vendor/three/addons', { recursive: true });
cpSync(src + 'build/three.module.js', 'vendor/three/three.module.js');
cpSync(src + 'build/three.core.js', 'vendor/three/three.core.js');
const want = [
  'objects/Sky.js', 'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/OutputPass.js',
  'postprocessing/UnrealBloomPass.js', 'postprocessing/GTAOPass.js', 'postprocessing/SMAAPass.js',
  'geometries/RoundedBoxGeometry.js', 'utils/BufferGeometryUtils.js',
];
const done = new Set();
const copy = (rel) => {
  rel = normalize(rel); if (done.has(rel)) return; done.add(rel);
  const from = join(src, 'examples/jsm', rel), to = join('vendor/three/addons', rel);
  mkdirSync(dirname(to), { recursive: true }); cpSync(from, to);
  for (const m of readFileSync(from, 'utf8').matchAll(/from\s+'(\.[^']+)'/g)) copy(join(dirname(rel), m[1]));
};
want.forEach(copy);
console.log('three.js vendor dosyaları güncellendi:', [...done].join(', '));
