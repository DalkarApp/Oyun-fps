// node_modules/three içinden tarayıcının kullandığı dosyaları vendor/ klasörüne kopyalar.
import { cpSync, mkdirSync } from 'node:fs';
const src = 'node_modules/three/';
mkdirSync('vendor/three/addons/objects', { recursive: true });
cpSync(src + 'build/three.module.js', 'vendor/three/three.module.js');
cpSync(src + 'build/three.core.js', 'vendor/three/three.core.js');
cpSync(src + 'examples/jsm/objects/Sky.js', 'vendor/three/addons/objects/Sky.js');
console.log('three.js vendor dosyaları güncellendi');
