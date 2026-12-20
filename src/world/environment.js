// Gökyüzü, güneşin gün içindeki hareketi, ışık/gölge, bulutlar, hava olayları (yağmur, kar,
// fırtına, şimşek), rüzgâr ve mevsimler. Rüzgâr değerleri tüm gölgelendiricilerle paylaşılır.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { lerp, clamp, rand, pick } from '../util.js';

// Tüm rüzgârla oynayan gölgelendiricilerin (çim, ağaç, saç, su, bayrak) ortak değerleri
export const SHARED = {
  uTime: { value: 0 },
  uWind: { value: 0.4 },                       // 0 sakin .. 1.5 fırtına
  uWindDir: { value: new THREE.Vector2(1, 0.3).normalize() },
  uSnow: { value: 0 },                         // kar örtüsü 0..1
  uLeaf: { value: new THREE.Color(0.22, 0.42, 0.12) },
  uLeaf2: { value: new THREE.Color(0.30, 0.50, 0.15) },
  uGrass: { value: new THREE.Color(0.30, 0.50, 0.14) },
  uGrassTip: { value: new THREE.Color(0.55, 0.70, 0.25) },
  uLeafDensity: { value: 1.0 },                // kışın yapraklar dökülür
  uNight: { value: 0 },                        // gece pencere ışıkları
  uPlayerPos: { value: new THREE.Vector3() },
};

export const SEASONS = ['ilkbahar', 'yaz', 'sonbahar', 'kis'];
export const SEASON_NAME = { ilkbahar: 'İlkbahar', yaz: 'Yaz', sonbahar: 'Sonbahar', kis: 'Kış' };
const SEASON_COLORS = {
  ilkbahar: { leaf: [0.25, 0.55, 0.15], leaf2: [0.85, 0.62, 0.75], grass: [0.28, 0.55, 0.15], tip: [0.55, 0.78, 0.28], density: 1 },
  yaz: { leaf: [0.18, 0.40, 0.10], leaf2: [0.26, 0.48, 0.12], grass: [0.32, 0.50, 0.13], tip: [0.62, 0.70, 0.28], density: 1 },
  sonbahar: { leaf: [0.80, 0.42, 0.08], leaf2: [0.75, 0.18, 0.06], grass: [0.48, 0.45, 0.18], tip: [0.72, 0.62, 0.30], density: 0.75 },
  kis: { leaf: [0.85, 0.88, 0.92], leaf2: [0.40, 0.33, 0.25], grass: [0.50, 0.52, 0.42], tip: [0.85, 0.87, 0.85], density: 0.25 },
};
export const WEATHER_NAME = { acik: 'Açık', bulutlu: 'Bulutlu', yagmur: 'Yağmurlu', firtina: 'Fırtına', kar: 'Karlı', sis: 'Sisli' };

export class Environment {
  constructor(scene, renderer, terrain, audio) {
    this.scene = scene; this.renderer = renderer; this.terrain = terrain; this.audio = audio;
    this.time = 8.5;          // saat
    this.day = 1;
    this.daysPerSeason = 3;
    this.seasonIndex = 1;     // yaz ile başla
    this.timeScale = 1 / 60;  // gerçek 1 sn = oyun 1 dk  (1 oyun saati = 1 gerçek dakika)
    this.weather = 'acik';
    this.weatherTimer = 120;
    this.cloudiness = 0.2; this.targetCloud = 0.2;
    this.rainAmt = 0; this.snowAmt = 0; this.targetRain = 0; this.targetSnow = 0;
    this.windTarget = 0.4;
    this.fogTarget = 0.0012;
    this.flash = 0;
    this.lightningTimer = 5;
    this._initSky();
    this._initLights();
    this._initClouds();
    this._initPrecip();
    this.applySeason(true);
  }

  get season() { return SEASONS[this.seasonIndex]; }

  _initSky() {
    const sky = new Sky();
    sky.scale.setScalar(4500);
    const u = sky.material.uniforms;
    u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    this.sky = sky;
    this.scene.add(sky);
    // Gökyüzünden çevre haritası: su, araba boyası, cam ve metal yüzeyler gökyüzünü ve güneşi yansıtır
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envScene = new THREE.Scene();
    const sky2 = new Sky(); sky2.material = sky.material; sky2.scale.setScalar(4500);
    this.envScene.add(sky2);
    this.envT = 0; this.envRT = null;
    this.scene.fog = new THREE.FogExp2(0xbfd1e5, 0.0012);
  }

  _initLights() {
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4030, 0.7);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const S = 70;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 500 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.sun = sun;
    this.scene.add(sun); this.scene.add(sun.target);
    this.sunDir = new THREE.Vector3();
  }

  _initClouds() {
    const geo = new THREE.PlaneGeometry(6000, 6000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uTime: SHARED.uTime, uWindDir: SHARED.uWindDir, uCover: { value: 0.3 }, uDark: { value: 0 }, uSunCol: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform float uTime; uniform vec2 uWindDir; uniform float uCover; uniform float uDark; uniform vec3 uSunCol; varying vec2 vUv; varying vec3 vW;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
        void main(){ vec2 p=vW.xz*0.0012 + uWindDir*uTime*0.004;
          float c=fbm(p); c=smoothstep(1.0-uCover-0.1, 1.0-uCover+0.35, c);
          float edge=1.0-smoothstep(1500.0,2900.0,length(vW.xz-cameraPosition.xz));
          vec3 col=mix(uSunCol, vec3(0.35,0.37,0.42), uDark*0.85 + (1.0-c)*0.1);
          gl_FragColor=vec4(col, c*edge*0.92); }`,
    });
    this.clouds = new THREE.Mesh(geo, this.cloudMat);
    this.clouds.position.y = 420;
    this.clouds.renderOrder = -1;
    this.scene.add(this.clouds);
  }

  _initPrecip() {
    // Yağmur: kameranın etrafında düşen çizgiler
    const RN = 7000;
    const rp = new Float32Array(RN * 6);
    this.rainSpeed = new Float32Array(RN);
    for (let i = 0; i < RN; i++) {
      const x = rand(-40, 40), y = rand(0, 40), z = rand(-40, 40);
      rp.set([x, y, z, x, y - 0.6, z], i * 6);
      this.rainSpeed[i] = rand(18, 26);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.45 }));
    this.rain.frustumCulled = false; this.rain.visible = false;
    this.scene.add(this.rain);
    // Kar: noktalar
    const SN = 6000;
    const sp = new Float32Array(SN * 3);
    for (let i = 0; i < SN; i++) sp.set([rand(-45, 45), rand(0, 40), rand(-45, 45)], i * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.9 }));
    this.snow.frustumCulled = false; this.snow.visible = false;
    this.scene.add(this.snow);
  }

  applySeason(immediate = false) {
    const s = this.season;
    const c = SEASON_COLORS[s];
    SHARED.uLeaf.value.setRGB(...c.leaf, THREE.SRGBColorSpace);
    SHARED.uLeaf2.value.setRGB(...c.leaf2, THREE.SRGBColorSpace);
    SHARED.uGrass.value.setRGB(...c.grass, THREE.SRGBColorSpace);
    SHARED.uGrassTip.value.setRGB(...c.tip, THREE.SRGBColorSpace);
    SHARED.uLeafDensity.value = c.density;
    this.terrain.season = s;
    const snow = s === 'kis' ? 0.85 : 0;
    this.terrain.snowCover = snow;
    SHARED.uSnow.value = snow;
    this.terrain.recolor();
    if (!immediate) this.onSeasonChange && this.onSeasonChange(s);
    this.pickWeather(true);
  }

  setSeason(name) { this.seasonIndex = SEASONS.indexOf(name); this.day = 1; this.applySeason(); }

  pickWeather(force) {
    if (this.firstWeather === undefined) { this.firstWeather = false; this.setWeather('acik'); this.weatherTimer = 300; return; }
    const s = this.season;
    const table = {
      ilkbahar: ['acik', 'acik', 'bulutlu', 'yagmur', 'yagmur', 'sis'],
      yaz: ['acik', 'acik', 'acik', 'bulutlu', 'firtina'],
      sonbahar: ['bulutlu', 'yagmur', 'firtina', 'sis', 'acik'],
      kis: ['kar', 'kar', 'bulutlu', 'acik', 'sis', 'firtina'],
    }[s];
    this.setWeather(pick(table));
    this.weatherTimer = rand(150, 360);
  }

  setWeather(w) {
    this.weather = w;
    const winter = this.season === 'kis';
    const presets = {
      acik: { cloud: 0.15, rain: 0, snow: 0, wind: 0.3, fog: 0.0010 },
      bulutlu: { cloud: 0.65, rain: 0, snow: 0, wind: 0.6, fog: 0.0016 },
      yagmur: { cloud: 0.85, rain: 0.7, snow: 0, wind: 0.75, fog: 0.0028 },
      firtina: { cloud: 1.0, rain: winter ? 0 : 1, snow: winter ? 1 : 0, wind: 1.5, fog: 0.0036 },
      kar: { cloud: 0.8, rain: 0, snow: 0.8, wind: 0.5, fog: 0.0035 },
      sis: { cloud: 0.5, rain: 0, snow: 0, wind: 0.15, fog: 0.012 },
    };
    const p = presets[w];
    this.targetCloud = p.cloud; this.targetRain = p.rain; this.targetSnow = p.snow;
    this.windTarget = p.wind; this.fogTarget = p.fog;
    const a = rand(0, Math.PI * 2);
    this.windDirTarget = new THREE.Vector2(Math.cos(a), Math.sin(a));
  }

  update(dt, camPos) {
    // Zaman
    this.time += dt * this.timeScale;
    if (this.time >= 24) {
      this.time -= 24; this.day++;
      if (this.day > this.daysPerSeason) { this.day = 1; this.seasonIndex = (this.seasonIndex + 1) % 4; this.applySeason(); }
    }
    SHARED.uTime.value += dt;
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) this.pickWeather();

    const k = 1 - Math.exp(-dt * 0.25);
    this.cloudiness = lerp(this.cloudiness, this.targetCloud, k);
    this.rainAmt = lerp(this.rainAmt, this.targetRain, k);
    this.snowAmt = lerp(this.snowAmt, this.targetSnow, k);
    // Rüzgâr: hedefe yaklaş + esintiler
    const gust = Math.sin(SHARED.uTime.value * 0.7) * 0.12 + Math.sin(SHARED.uTime.value * 2.3) * 0.06;
    SHARED.uWind.value = lerp(SHARED.uWind.value, this.windTarget, k) + gust * this.windTarget * 0.4;
    SHARED.uWind.value = Math.max(0.02, SHARED.uWind.value);
    if (this.windDirTarget) SHARED.uWindDir.value.lerp(this.windDirTarget, k * 0.3).normalize();
    this.scene.fog.density = lerp(this.scene.fog.density, this.fogTarget, k);

    // Güneş konumu: 6'da doğar, 18'de batar
    const t = (this.time - 6) / 12; // 0..1 gündüz
    const elev = Math.sin(t * Math.PI) * 62 * Math.PI / 180;
    const az = lerp(-1.9, 1.9, t);
    this.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev) * 0.6 - 0.3).normalize();
    const day = clamp(this.sunDir.y * 4 + 0.2, 0, 1);
    const night = 1 - day;
    SHARED.uNight.value = clamp(night * 1.2 - 0.1, 0, 1);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sky.material.uniforms.rayleigh.value = lerp(0.4, 1.6 + this.cloudiness, day);
    this.sky.material.uniforms.turbidity.value = 4 + this.cloudiness * 10;

    const overcast = this.cloudiness;
    const lowSun = clamp(1 - this.sunDir.y * 3, 0, 1);
    this.sun.color.setRGB(1, lerp(0.96, 0.62, lowSun), lerp(0.9, 0.38, lowSun));
    this.sun.intensity = day * lerp(2.8, 0.7, overcast) + this.flash * 6;
    this.hemi.intensity = lerp(0.12, 0.85, day) * lerp(1, 0.8, overcast) + this.flash * 2;
    this.hemi.color.setRGB(lerp(0.25, 0.75, day), lerp(0.3, 0.85, day), lerp(0.5, 1.0, day));
    const fogDay = new THREE.Color().setRGB(lerp(0.72, 0.62, overcast), lerp(0.80, 0.65, overcast), lerp(0.90, 0.68, overcast), THREE.SRGBColorSpace);
    const fogNight = new THREE.Color(0.04, 0.05, 0.09);
    this.scene.fog.color.copy(fogNight).lerp(fogDay, day);
    if (this.weather === 'sis') this.scene.fog.color.lerp(new THREE.Color(0.75, 0.77, 0.8), day * 0.8);
    this.renderer.toneMappingExposure = lerp(0.35, 0.55, day) * lerp(1, 0.85, overcast) + this.flash;

    // çevre haritasını ara sıra yenile
    this.envT -= dt;
    if (this.envT <= 0) {
      this.envT = 4;
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 6000);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = lerp(0.02, 0.16, day) * lerp(1, 0.7, overcast);
    }
    // Ay ışığı: gece güneş yerine soluk mavi ay
    if (this.sunDir.y < 0.05) {
      this.sun.color.setRGB(0.55, 0.65, 1.0);
      this.sun.intensity = lerp(0.35, 0.08, overcast) + this.flash * 6;
    }
    this.hemi.intensity = Math.max(this.hemi.intensity, 0.32);
    this.renderer.toneMappingExposure = Math.max(this.renderer.toneMappingExposure, 0.48);

    // Gölge kamerası oyuncuyu takip eder
    const L = this.sunDir.y > 0.02 ? this.sunDir : new THREE.Vector3(-0.4, 0.8, 0.3).normalize();
    this.sun.position.copy(camPos).addScaledVector(L, 200);
    this.sun.target.position.copy(camPos);
    // gölge haritası titremesin diye texel'e yuvarla
    this.sun.target.updateMatrixWorld();

    // Bulutlar
    this.clouds.position.x = camPos.x; this.clouds.position.z = camPos.z;
    this.cloudMat.uniforms.uCover.value = 0.15 + this.cloudiness * 0.75;
    this.cloudMat.uniforms.uDark.value = clamp(this.rainAmt + this.snowAmt * 0.5 + (this.weather === 'firtina' ? 0.4 : 0), 0, 1);
    this.cloudMat.uniforms.uSunCol.value.setRGB(lerp(0.12, 1, day), lerp(0.12, 0.97, day), lerp(0.16, 0.95, day));

    // Yağış
    this._updatePrecip(dt, camPos);

    // Şimşek
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.weather === 'firtina') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.flash = 1.2; this.lightningTimer = rand(6, 18);
        const delay = rand(0.3, 2.5);
        setTimeout(() => this.audio && this.audio.thunder(), delay * 1000);
      }
    }
    // Ortam sesleri
    if (this.audio) this.audio.setAmbience({ wind: SHARED.uWind.value, rain: this.rainAmt, night: SHARED.uNight.value });
  }

  _updatePrecip(dt, cam) {
    const indoor = this.indoor;
    this.rain.visible = this.rainAmt > 0.03 && !indoor;
    this.snow.visible = this.snowAmt > 0.03 && !indoor;
    const wind = SHARED.uWindDir.value, ws = SHARED.uWind.value;
    if (this.rain.visible) {
      this.rain.material.opacity = 0.45 * this.rainAmt;
      const p = this.rain.geometry.attributes.position.array;
      const n = this.rainSpeed.length;
      const active = Math.floor(n * this.rainAmt);
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        if (i >= active) { p[o + 1] = -999; p[o + 4] = -999; continue; }
        let y = p[o + 1] - this.rainSpeed[i] * dt;
        let x = p[o] + wind.x * ws * 6 * dt, z = p[o + 2] + wind.y * ws * 6 * dt;
        if (y < cam.y - 15 || y < -100) { y = cam.y + rand(10, 30); x = cam.x + rand(-40, 40); z = cam.z + rand(-40, 40); }
        if (Math.abs(x - cam.x) > 40) x = cam.x + rand(-40, 40);
        if (Math.abs(z - cam.z) > 40) z = cam.z + rand(-40, 40);
        p[o] = x; p[o + 1] = y; p[o + 2] = z;
        p[o + 3] = x - wind.x * ws * 0.25; p[o + 4] = y - 0.7; p[o + 5] = z - wind.y * ws * 0.25;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow.visible) {
      this.snow.material.opacity = 0.9 * this.snowAmt;
      const p = this.snow.geometry.attributes.position.array;
      const t = SHARED.uTime.value;
      for (let i = 0; i < p.length; i += 3) {
        let y = p[i + 1] - (1.2 + (i % 7) * 0.12) * dt;
        let x = p[i] + (wind.x * ws * 3 + Math.sin(t + i) * 0.4) * dt;
        let z = p[i + 2] + (wind.y * ws * 3 + Math.cos(t * 0.8 + i) * 0.4) * dt;
        if (y < cam.y - 10) { y = cam.y + rand(10, 30); x = cam.x + rand(-45, 45); z = cam.z + rand(-45, 45); }
        if (Math.abs(x - cam.x) > 45) x = cam.x + rand(-45, 45);
        if (Math.abs(z - cam.z) > 45) z = cam.z + rand(-45, 45);
        p[i] = x; p[i + 1] = y; p[i + 2] = z;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
  }

  windSpeedKmh() { return SHARED.uWind.value * 30; }
  timeString() {
    const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  // Gün sayısını ve saati ilerlet (uyumak için)
  skipHours(h) {
    this.time += h;
    while (this.time >= 24) { this.time -= 24; this.day++; if (this.day > this.daysPerSeason) { this.day = 1; this.seasonIndex = (this.seasonIndex + 1) % 4; this.applySeason(); } }
  }
}
