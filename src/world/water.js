// Deniz ve göl: rüzgâr şiddetine ve yönüne göre dalgalanan su yüzeyi. Standart PBR malzeme
// kullanıldığı için güneş hangi yönden vuruyorsa yansıma (parlama) o tarafta oluşur.
import * as THREE from 'three';
import { SHARED } from './environment.js';
import { WATER_LEVEL } from './terrain.js';

export function buildWater() {
  const geo = new THREE.PlaneGeometry(1800, 1800, 300, 300);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1d5a78, roughness: 0.14, metalness: 0.0, transparent: true, opacity: 0.88, envMapIntensity: 0.45,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: SHARED.uTime, uWind: SHARED.uWind, uWindDir: SHARED.uWindDir, uSnow: SHARED.uSnow });
    const waves = `
uniform float uTime; uniform float uWind; uniform vec2 uWindDir;
vec3 gerst(vec2 p, vec2 dir, float amp, float len, float spd, inout vec3 tan, inout vec3 bit){
  float k = 6.2831/len; float f = k*(dot(dir,p) - spd*uTime);
  float a = amp; float q = 0.6;
  tan += vec3(-dir.x*dir.x*q*k*a*sin(f), dir.x*k*a*cos(f), -dir.x*dir.y*q*k*a*sin(f));
  bit += vec3(-dir.x*dir.y*q*k*a*sin(f), dir.y*k*a*cos(f), -dir.y*dir.y*q*k*a*sin(f));
  return vec3(dir.x*q*a*cos(f), a*sin(f), dir.y*q*a*cos(f));
}`;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + waves + '\nvarying vec3 vWP;')
      .replace('#include <beginnormal_vertex>', `
  vec3 wpos0 = (modelMatrix * vec4(position,1.0)).xyz;
  vec3 tan = vec3(1,0,0), bit = vec3(0,0,1);
  float W = 0.15 + uWind;
  vec2 d1 = uWindDir; vec2 d2 = normalize(uWindDir + vec2(0.4,-0.3)); vec2 d3 = normalize(uWindDir + vec2(-0.5,0.6));
  vec3 off = gerst(wpos0.xz, d1, 0.32*W, 18.0, 4.0, tan, bit)
           + gerst(wpos0.xz, d2, 0.18*W, 9.0, 3.0, tan, bit)
           + gerst(wpos0.xz, d3, 0.08*W, 4.5, 2.2, tan, bit)
           + gerst(wpos0.xz, -d2, 0.04*W, 2.3, 1.5, tan, bit);
  vec3 objectNormal = normalize(cross(bit, tan));`)
      .replace('#include <begin_vertex>', `vec3 transformed = position + off; vWP = wpos0 + off;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWind; uniform float uSnow; varying vec3 vWP;
float wh(vec2 p){ return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5); }
float wn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  // küçük dalgacıklar için normal pertürbasyonu
  vec2 q = vWP.xz*0.9 + uTime*0.6;
  float e = 0.15;
  float n0 = wn(q) + wn(q*2.7+3.1)*0.5;
  float nx = wn(q+vec2(e,0.0)) + wn((q+vec2(e,0.0))*2.7+3.1)*0.5;
  float nz = wn(q+vec2(0.0,e)) + wn((q+vec2(0.0,e))*2.7+3.1)*0.5;
  normal = normalize(normal + (viewMatrix * vec4(n0-nx, 0.0, n0-nz, 0.0)).xyz * (0.25 + uWind*0.35));`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float foam = smoothstep(0.35, 0.7, vWP.y - ${WATER_LEVEL.toFixed(1)}) * min(uWind, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85,0.9,0.95), foam*0.6);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return mesh;
}
