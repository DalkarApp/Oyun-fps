// Ortak parçacık sistemi: çamur sıçraması, toz, kan, kıvılcım, duman, su sıçraması.
import * as THREE from 'three';

const MAX = 3000;
export class Particles {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.grav = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.i = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexColors: true,
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*300.0/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 d=gl_PointCoord-0.5; float r=length(d); if(r>0.5) discard; gl_FragColor=vec4(vC, (1.0-r*2.0)*0.9); }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    for (let k = 0; k < MAX; k++) this.pos[k * 3 + 1] = -9999;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, r, g, b, life = 1, size = 0.15, grav = 9.8) {
    const k = this.i; this.i = (this.i + 1) % MAX;
    this.pos.set([x, y, z], k * 3); this.vel.set([vx, vy, vz], k * 3); this.col.set([r, g, b], k * 3);
    this.life[k] = life; this.size[k] = size; this.grav[k] = grav;
  }
  burst(x, y, z, n, spread, up, color, life = 0.8, size = 0.12, grav = 9.8) {
    for (let k = 0; k < n; k++) {
      const c = color;
      this.emit(x, y, z, (Math.random() - 0.5) * spread, Math.random() * up, (Math.random() - 0.5) * spread, c[0] * (0.8 + Math.random() * 0.4), c[1] * (0.8 + Math.random() * 0.4), c[2] * (0.8 + Math.random() * 0.4), life * (0.5 + Math.random() * 0.8), size, grav);
    }
  }
  blood(x, y, z) { this.burst(x, y, z, 14, 2, 2, [0.5, 0.02, 0.02], 0.7, 0.09); }
  sparks(x, y, z) { this.burst(x, y, z, 8, 3, 3, [1, 0.8, 0.3], 0.3, 0.05); }
  dust(x, y, z, c = [0.6, 0.55, 0.45]) { this.burst(x, y, z, 6, 1.5, 1, c, 0.6, 0.18, 1); }
  update(dt) {
    for (let k = 0; k < MAX; k++) {
      if (this.life[k] <= 0) continue;
      this.life[k] -= dt;
      const o = k * 3;
      if (this.life[k] <= 0) { this.pos[o + 1] = -9999; continue; }
      this.vel[o + 1] -= this.grav[k] * dt;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.grav[k] < 0) this.size[k] += dt * 0.6; // duman büyür
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    this.points.geometry.attributes.size.needsUpdate = true;
  }
}
