import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { GameObject, ShapeType, ParticleData } from '../types';
import { Timer, Zap, Clock, Bomb, ZapOff } from 'lucide-react';

interface GameEngineProps {
  onGameOver: (score: number) => void;
}

// --- Configuration ---
const GRAVITY = -12;
const GAME_DURATION = 60;
const MAX_PARTICLES = 300;
const COMBO_WINDOW = 800;

// Blade Config
const TRAIL_LENGTH = 20; // Longer trail for smoother curves
const BLADE_WIDTH = 0.5;
const LERP_FACTOR = 0.35; // Higher = Snappier, Lower = Smoother. 0.35 is a good balance.

// --- Audio Manager ---
class SlicerSound {
    ctx: AudioContext;
    
    constructor() {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        this.ctx = new AC();
    }

    playTone(freq: number, type: OscillatorType, dur: number, vol: number = 0.1) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        osc.type = type;
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + dur);
    }

    playSlice() {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.setValueAtTime(600 + Math.random() * 200, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.15);
        osc.type = 'sawtooth';
        gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.15);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.15);
    }

    playBomb() {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.setValueAtTime(150, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.5);
        osc.type = 'square';
        gain.gain.setValueAtTime(0.5, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.5);
    }

    playCombo(count: number) {
        const base = 400 + (count * 100);
        this.playTone(base, 'sine', 0.3, 0.2);
    }
}

// --- Blade Manager (Ribbon Mesh) ---
class Blade {
    mesh: THREE.Mesh;
    positions: number[];
    colors: number[];
    maxPoints: number;
    color: THREE.Color;

    constructor(scene: THREE.Scene, maxPoints: number, colorHex: number) {
        this.maxPoints = maxPoints;
        this.color = new THREE.Color(colorHex);
        
        // Double the vertices for triangle strip (2 verts per point)
        const vertexCount = maxPoints * 2;
        this.positions = new Array(vertexCount * 3).fill(0);
        this.colors = new Array(vertexCount * 3).fill(0);

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.positions), 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.colors), 3));
        
        // Usage: DynamicDraw for frequent updates
        geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        geometry.attributes.color.setUsage(THREE.DynamicDrawUsage);

        const material = new THREE.MeshBasicMaterial({
            side: THREE.DoubleSide,
            vertexColors: true,
            transparent: true,
            opacity: 0.8,
            blending: THREE.AdditiveBlending,
            depthWrite: false, // Glow effect usually doesn't write depth
        });

        this.mesh = new THREE.Mesh(geometry, material);
        // Frustum culling can be tricky with dynamic meshes, sometimes better to disable or set bounding sphere large
        this.mesh.frustumCulled = false; 
        scene.add(this.mesh);
    }

    update(path: THREE.Vector3[]) {
        if (path.length < 2) {
            this.mesh.visible = false;
            return;
        }
        this.mesh.visible = true;

        // Curve fitting for extra smoothness (optional, but path is already smoothed via LERP)
        // We'll stick to the raw LERP'd points to keep it responsive, but generate the ribbon geometry.

        const positions = this.mesh.geometry.attributes.position.array as Float32Array;
        const colors = this.mesh.geometry.attributes.color.array as Float32Array;

        let vertIdx = 0;
        let colIdx = 0;

        // Path is Ordered: [Oldest ... Newest]
        for (let i = 0; i < path.length; i++) {
            const curr = path[i];
            
            // Determine direction for width extrusion
            // Use previous point or next point to calculate tangent
            let dir = new THREE.Vector3();
            if (i < path.length - 1) {
                dir.subVectors(path[i+1], curr);
            } else if (i > 0) {
                dir.subVectors(curr, path[i-1]);
            } else {
                dir.set(0, 1, 0); // Default
            }
            dir.normalize();

            // Perpendicular vector in 2D plane (Z is mostly constant)
            // (x, y) -> (-y, x)
            const perp = new THREE.Vector3(-dir.y, dir.x, 0).normalize();

            // Tapering: 
            // Tail (index 0) = width 0
            // Head (index len-1) = width MAX
            const fraction = i / (path.length - 1);
            // Non-linear taper for sharper look? 
            // Let's do a simple linear taper
            const halfWidth = (BLADE_WIDTH * fraction) * 0.5;

            const p1 = new THREE.Vector3().copy(curr).addScaledVector(perp, halfWidth);
            const p2 = new THREE.Vector3().copy(curr).addScaledVector(perp, -halfWidth);

            positions[vertIdx++] = p1.x;
            positions[vertIdx++] = p1.y;
            positions[vertIdx++] = p1.z;
            
            positions[vertIdx++] = p2.x;
            positions[vertIdx++] = p2.y;
            positions[vertIdx++] = p2.z;

            // Colors
            // Fade out alpha effectively by darkening color
            const intensity = Math.pow(fraction, 1.5); // Power curve for fading tail faster
            const r = this.color.r * intensity;
            const g = this.color.g * intensity;
            const b = this.color.b * intensity;

            colors[colIdx++] = r; colors[colIdx++] = g; colors[colIdx++] = b;
            colors[colIdx++] = r; colors[colIdx++] = g; colors[colIdx++] = b;
        }

        // Draw Logic: Triangle Strip
        // N points = 2N vertices
        // We need to set drawRange
        this.mesh.geometry.setDrawRange(0, path.length * 2);
        this.mesh.geometry.attributes.position.needsUpdate = true;
        this.mesh.geometry.attributes.color.needsUpdate = true;
    }
}

export const GameEngine: React.FC<GameEngineProps> = ({ onGameOver }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION);
  const [isReady, setIsReady] = useState(false);
  const [combo, setCombo] = useState(0);

  // THREE refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const objectsGroupRef = useRef<THREE.Group | null>(null);
  const particleMeshRef = useRef<THREE.InstancedMesh | null>(null);
  
  // Blades
  const leftBladeRef = useRef<Blade | null>(null);
  const rightBladeRef = useRef<Blade | null>(null);

  // Game Logic Refs
  const gameObjectsRef = useRef<GameObject[]>([]);
  const particlesRef = useRef<ParticleData[]>([]);
  
  // Hand State
  const handTrailsRef = useRef<{ left: THREE.Vector3[]; right: THREE.Vector3[] }>({ left: [], right: [] });
  // Target is where MediaPipe says hand is
  const targetHandPosRef = useRef<{ left: THREE.Vector3; right: THREE.Vector3 }>({ 
      left: new THREE.Vector3(-10, -10, 0), 
      right: new THREE.Vector3(10, -10, 0) 
  });
  // Smoothed is where the blade/physics is
  const smoothedHandPosRef = useRef<{ left: THREE.Vector3; right: THREE.Vector3 }>({ 
      left: new THREE.Vector3(-10, -10, 0), 
      right: new THREE.Vector3(10, -10, 0) 
  });
  const handVelRef = useRef<{ left: number; right: number }>({ left: 0, right: 0 });

  const lastSpawnTimeRef = useRef(0);
  const spawnIntervalRef = useRef(800);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const animationFrameRef = useRef(0);
  const lastTimeRef = useRef(0);
  const audioRef = useRef<SlicerSound | null>(null);
  
  // Logic State Refs
  const scoreRef = useRef(0);
  const timeLeftRef = useRef(GAME_DURATION);
  const isGameOverRef = useRef(false);
  const comboCountRef = useRef(0);
  const lastHitTimeRef = useRef(0);
  const shakeIntensityRef = useRef(0);

  // --- Geometry Cache ---
  const geometriesRef = useRef<Record<string, THREE.BufferGeometry>>({});

  useEffect(() => {
    // Standard Geometries
    const box = new THREE.BoxGeometry(1.2, 1.2, 1.2);
    const sphere = new THREE.SphereGeometry(0.8, 12, 12);
    const cone = new THREE.ConeGeometry(0.8, 1.5, 12);
    const torus = new THREE.TorusGeometry(0.7, 0.25, 12, 24);
    const bomb = new THREE.DodecahedronGeometry(1.0, 0); 
    
    // Heart Shape
    const heartShape = new THREE.Shape();
    heartShape.moveTo(0.25, 0.25);
    heartShape.bezierCurveTo(0.25, 0.25, 0.20, 0, 0, 0);
    heartShape.bezierCurveTo(-0.30, 0, -0.30, 0.35, -0.30, 0.35);
    heartShape.bezierCurveTo(-0.30, 0.55, -0.10, 0.77, 0.25, 0.95);
    heartShape.bezierCurveTo(0.60, 0.77, 0.80, 0.55, 0.80, 0.35);
    heartShape.bezierCurveTo(0.80, 0.35, 0.80, 0, 0.50, 0);
    heartShape.bezierCurveTo(0.35, 0, 0.25, 0.25, 0.25, 0.25);
    const heartExtrude = new THREE.ExtrudeGeometry(heartShape, { depth: 0.3, bevelEnabled: false, steps: 1 });
    heartExtrude.center();

    geometriesRef.current = {
        'BOX': box,
        'SPHERE': sphere,
        'CONE': cone,
        'TORUS': torus,
        'HEART': heartExtrude,
        'BOMB': bomb
    };

    audioRef.current = new SlicerSound();
  }, []);

  // --- 1. Three.js Setup (with Particles) ---
  useEffect(() => {
      if (!containerRef.current) return;

      const scene = new THREE.Scene();
      const aspect = containerRef.current.clientWidth / containerRef.current.clientHeight;
      const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 100);
      camera.position.set(0, 1, 14); 

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      containerRef.current.appendChild(renderer.domElement);

      const ambient = new THREE.AmbientLight(0xffffff, 0.8);
      scene.add(ambient);
      const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
      dirLight.position.set(5, 10, 10);
      scene.add(dirLight);

      const objectsGroup = new THREE.Group();
      scene.add(objectsGroup);
      objectsGroupRef.current = objectsGroup;

      // Initialize Blades
      leftBladeRef.current = new Blade(scene, TRAIL_LENGTH + 5, 0x00ffff); // Cyan
      rightBladeRef.current = new Blade(scene, TRAIL_LENGTH + 5, 0xff0088); // Magenta

      // --- Particle System (Instanced) ---
      const pGeo = new THREE.TetrahedronGeometry(0.4, 0);
      const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
      pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(pMesh);
      particleMeshRef.current = pMesh;

      // Initialize inactive particles
      const dummy = new THREE.Object3D();
      dummy.position.set(0, -1000, 0);
      dummy.updateMatrix();
      for (let i = 0; i < MAX_PARTICLES; i++) {
          pMesh.setMatrixAt(i, dummy.matrix);
          particlesRef.current.push({
              position: new THREE.Vector3(0, -1000, 0),
              velocity: new THREE.Vector3(),
              life: 0,
              color: new THREE.Color(),
              scale: 0
          });
      }

      sceneRef.current = scene;
      cameraRef.current = camera;
      rendererRef.current = renderer;

      const handleResize = () => {
          if (!containerRef.current || !cameraRef.current || !rendererRef.current) return;
          const w = containerRef.current.clientWidth;
          const h = containerRef.current.clientHeight;
          cameraRef.current.aspect = w / h;
          cameraRef.current.updateProjectionMatrix();
          rendererRef.current.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      return () => {
          window.removeEventListener('resize', handleResize);
          renderer.dispose();
          if (containerRef.current) containerRef.current.innerHTML = '';
      };
  }, []);

  // --- 2. MediaPipe ---
  useEffect(() => {
      const initMP = async () => {
          const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
          const landmarker = await HandLandmarker.createFromOptions(vision, {
              baseOptions: {
                  modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
                  delegate: "GPU"
              },
              runningMode: "VIDEO",
              numHands: 2
          });
          handLandmarkerRef.current = landmarker;

          const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
          if (videoRef.current) {
              videoRef.current.srcObject = stream;
              videoRef.current.onloadedmetadata = () => {
                  videoRef.current?.play();
                  setIsReady(true);
              };
          }
      };
      initMP();
  }, []);

  // --- Helper: Spawn Particles ---
  const spawnExplosion = (pos: THREE.Vector3, color: THREE.Color, count: number = 8) => {
      let spawned = 0;
      for (let i = 0; i < MAX_PARTICLES; i++) {
          if (spawned >= count) break;
          const p = particlesRef.current[i];
          if (p.life <= 0) {
              p.active = true;
              p.life = 1.0;
              p.position.copy(pos);
              // Explosion burst
              p.velocity.set(Math.random()-0.5, Math.random()-0.5, Math.random()-0.5).normalize().multiplyScalar(5 + Math.random() * 5);
              p.color.copy(color);
              p.scale = 1.0;
              spawned++;
          }
      }
  };

  // --- 3. Spawn Logic (Waves) ---
  const spawnObject = () => {
      if (!sceneRef.current || !objectsGroupRef.current) return;

      const isBomb = Math.random() < 0.2; // 20% chance
      const type: ShapeType = isBomb ? 'BOMB' : (['BOX', 'SPHERE', 'CONE', 'TORUS', 'HEART'] as ShapeType[])[Math.floor(Math.random() * 5)];
      
      const startX = (Math.random() - 0.5) * 12;
      const velocityY = 19 + Math.random() * 5; 
      const biasToCenter = -startX * 0.2; 
      const velocityX = biasToCenter + (Math.random() - 0.5) * 4;

      const rotVel = new THREE.Vector3(Math.random()-0.5, Math.random()-0.5, Math.random()-0.5).multiplyScalar(isBomb ? 1 : 4);
      
      // Visuals
      const color = isBomb ? new THREE.Color(0x222222) : new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
      const geo = geometriesRef.current[type];
      
      let mat;
      if (isBomb) {
          mat = new THREE.MeshStandardMaterial({ 
              color: 0x111111, 
              emissive: 0xff0000, 
              emissiveIntensity: 0.5,
              roughness: 0.4
          });
      } else {
          mat = new THREE.MeshPhongMaterial({ color, shininess: 90, specular: 0x666666 });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(startX, -10, 0);
      objectsGroupRef.current.add(mesh);

      gameObjectsRef.current.push({
          id: Math.random().toString(),
          type,
          position: mesh.position,
          velocity: new THREE.Vector3(velocityX, velocityY, 0),
          rotation: mesh.rotation,
          rotationSpeed: rotVel,
          color,
          scale: 1,
          active: true
      });
      
      mesh.userData = { id: gameObjectsRef.current[gameObjectsRef.current.length-1].id };
      
      if (!isBomb) audioRef.current?.playTone(150, 'triangle', 0.1, 0.05); // Subtle launch sound
  };

  // --- 4. Game Loop ---
  useEffect(() => {
      if (!isReady) return;

      const loop = (time: number) => {
          if (isGameOverRef.current) return;
          animationFrameRef.current = requestAnimationFrame(loop);
          const dt = Math.min((time - lastTimeRef.current) / 1000, 0.1);
          lastTimeRef.current = time;

          // A. Timer & Shake
          timeLeftRef.current -= dt;
          if (timeLeftRef.current <= 0) {
              isGameOverRef.current = true;
              onGameOver(scoreRef.current);
              return;
          }
          const roundedTime = Math.ceil(timeLeftRef.current);
          setTimeLeft((prev) => prev !== roundedTime ? roundedTime : prev);

          // Screen Shake Decay
          if (shakeIntensityRef.current > 0 && cameraRef.current) {
              const s = shakeIntensityRef.current;
              cameraRef.current.position.set(
                  (Math.random() - 0.5) * s,
                  1 + (Math.random() - 0.5) * s,
                  14 + (Math.random() - 0.5) * s
              );
              shakeIntensityRef.current = Math.max(0, s - dt * 2.0);
          } else if (cameraRef.current) {
              cameraRef.current.position.set(0, 1, 14); // Reset
          }

          // Combo Decay
          if (time - lastHitTimeRef.current > COMBO_WINDOW) {
             comboCountRef.current = 0;
             setCombo(0);
          }

          // B. Hands Detection
          if (videoRef.current && handLandmarkerRef.current && videoRef.current.currentTime > 0) {
              const nowMs = performance.now();
              const results = handLandmarkerRef.current.detectForVideo(videoRef.current, nowMs);
              
              const detectedHands = { left: false, right: false };
              if (results.landmarks) {
                  for (const [index, landmarks] of results.landmarks.entries()) {
                      const isRight = results.handedness[index][0].categoryName === 'Right';
                      const side = isRight ? 'right' : 'left';
                      detectedHands[side] = true;

                      const rawX = landmarks[9].x; 
                      const rawY = landmarks[9].y;
                      // Z-Project: Scale to match Z=0 plane from Z=14 camera
                      const x = (0.5 - rawX) * 28; 
                      const y = (0.5 - rawY) * 20;
                      
                      targetHandPosRef.current[side].set(x, y, 0);
                  }
              }
              
              // C. Smoothing & Trail Update (Physics Step)
              ['left', 'right'].forEach(sideStr => {
                  const side = sideStr as 'left'|'right';
                  
                  if (detectedHands[side]) {
                      // Smooth Interpolation
                      smoothedHandPosRef.current[side].lerp(targetHandPosRef.current[side], LERP_FACTOR);
                      
                      // Calculate Velocity based on smoothed pos
                      const trail = handTrailsRef.current[side];
                      const currentPos = smoothedHandPosRef.current[side];
                      
                      // Check last pos for velocity
                      if (trail.length > 0) {
                          const lastPos = trail[trail.length - 1];
                          const dist = currentPos.distanceTo(lastPos);
                          handVelRef.current[side] = dist / dt; // Speed units/sec
                      }

                      // Update Trail (Only add if moved slightly to avoid piling)
                      if (trail.length === 0 || currentPos.distanceTo(trail[trail.length-1]) > 0.05) {
                          trail.push(currentPos.clone());
                          if (trail.length > TRAIL_LENGTH) trail.shift();
                      }
                  } else {
                      // Hand lost: clear trail rapidly
                      const trail = handTrailsRef.current[side];
                      if (trail.length > 0) trail.shift(); 
                      if (trail.length > 0) trail.shift(); // Double speed decay
                  }

                  // Update Blade Visuals
                  const blade = side === 'left' ? leftBladeRef.current : rightBladeRef.current;
                  blade?.update(handTrailsRef.current[side]);
              });
          }

          // D. Physics & Game Logic (Use SMOOTHED POS)
          if (time - lastSpawnTimeRef.current > spawnIntervalRef.current) {
              spawnObject();
              lastSpawnTimeRef.current = time;
              spawnIntervalRef.current = Math.max(300, spawnIntervalRef.current * 0.99); // Cap speed
          }

          const activeObjs = gameObjectsRef.current;
          for (let i = activeObjs.length - 1; i >= 0; i--) {
              const obj = activeObjs[i];
              const mesh = objectsGroupRef.current?.children.find(c => c.userData.id === obj.id) as THREE.Mesh;

              if (obj.active) {
                  obj.velocity.y += GRAVITY * dt;
                  obj.position.addScaledVector(obj.velocity, dt);
                  
                  if (mesh) {
                      mesh.position.copy(obj.position);
                      mesh.rotation.x += obj.rotationSpeed.x * dt;
                      mesh.rotation.y += obj.rotationSpeed.y * dt;
                      
                      if (obj.type === 'BOMB') {
                           // Pulse bomb
                           const s = 1.0 + Math.sin(time * 0.01) * 0.1;
                           mesh.scale.set(s, s, s);
                      }
                  }

                  if (obj.position.y < -12) {
                      obj.active = false;
                      if (mesh) objectsGroupRef.current?.remove(mesh);
                      activeObjs.splice(i, 1);
                  }

                  // Collision
                  ['left', 'right'].forEach(side => {
                      const handPos = smoothedHandPosRef.current[side as 'left'|'right'];
                      const handSpeed = handVelRef.current[side as 'left'|'right'];
                      
                      if (handSpeed > 8) { // Slicing speed threshold
                          const dist = handPos.distanceTo(obj.position);
                          if (dist < 1.8) {
                              obj.active = false;
                              if (mesh) objectsGroupRef.current?.remove(mesh);
                              activeObjs.splice(i, 1);
                              
                              if (obj.type === 'BOMB') {
                                  // Penalty
                                  scoreRef.current = Math.max(0, scoreRef.current - 50);
                                  shakeIntensityRef.current = 1.5; // Big shake
                                  audioRef.current?.playBomb();
                                  comboCountRef.current = 0;
                                  setCombo(0);
                                  spawnExplosion(obj.position, new THREE.Color(0xff0000), 20);
                              } else {
                                  // Success
                                  comboCountRef.current++;
                                  lastHitTimeRef.current = time;
                                  setCombo(comboCountRef.current);
                                  
                                  const multiplier = Math.min(Math.ceil(comboCountRef.current / 5), 5);
                                  scoreRef.current += 10 * multiplier;
                                  
                                  audioRef.current?.playSlice();
                                  if (comboCountRef.current % 5 === 0) audioRef.current?.playCombo(multiplier);
                                  
                                  spawnExplosion(obj.position, obj.color);
                              }
                              setScore(scoreRef.current);
                          }
                      }
                  });
              }
          }

          // E. Update Particles (Instanced)
          if (particleMeshRef.current) {
              const dummy = new THREE.Object3D();
              let activeCount = 0;
              particlesRef.current.forEach((p, i) => {
                  if (p.life > 0) {
                      p.life -= dt * 1.5; // Fade speed
                      p.position.addScaledVector(p.velocity, dt);
                      p.velocity.y += GRAVITY * dt * 0.5; // Particles have gravity
                      
                      dummy.position.copy(p.position);
                      const s = p.life * p.scale;
                      dummy.scale.set(s, s, s);
                      dummy.rotation.x += dt * 5;
                      dummy.updateMatrix();
                      
                      particleMeshRef.current!.setMatrixAt(i, dummy.matrix);
                      particleMeshRef.current!.setColorAt(i, p.color);
                      activeCount++;
                  } else {
                      // Hide
                      dummy.position.set(0, -1000, 0);
                      dummy.scale.set(0,0,0);
                      dummy.updateMatrix();
                      particleMeshRef.current!.setMatrixAt(i, dummy.matrix);
                  }
              });
              particleMeshRef.current.instanceMatrix.needsUpdate = true;
              if (particleMeshRef.current.instanceColor) particleMeshRef.current.instanceColor.needsUpdate = true;
          }

          rendererRef.current?.render(sceneRef.current!, cameraRef.current!);
      };

      const raf = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(raf);
  }, [isReady, onGameOver]);

  return (
    <div className="relative w-full h-full">
        <div ref={containerRef} className="absolute inset-0 z-0" />
        <video ref={videoRef} className="absolute opacity-0 pointer-events-none" autoPlay playsInline muted />

        {/* HUD */}
        <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-start pointer-events-none z-10">
            <div className="flex flex-col gap-2">
                <div className="bg-black/50 backdrop-blur-md px-6 py-4 rounded-r-2xl border-l-4 border-cyan-500 shadow-[0_0_20px_rgba(6,182,212,0.4)]">
                    <div className="text-cyan-400 font-cyber text-xs tracking-widest mb-1">SCORE</div>
                    <div className="text-6xl text-white font-black font-mono leading-none">{score}</div>
                </div>
                {combo > 1 && (
                    <div className="animate-bounce ml-4">
                        <div className="text-yellow-400 font-black text-4xl italic drop-shadow-[0_0_10px_rgba(250,204,21,0.8)]">
                            {combo}x COMBO!
                        </div>
                    </div>
                )}
            </div>
            
            <div className={`bg-black/50 backdrop-blur-md px-6 py-4 rounded-l-2xl border-r-4 transition-all ${timeLeft <= 10 ? 'border-red-600 bg-red-900/40 shadow-[0_0_30px_rgba(220,38,38,0.6)]' : 'border-purple-500'}`}>
                <div className="text-right">
                    <div className={`text-xs font-cyber tracking-widest mb-1 ${timeLeft <= 10 ? 'text-red-400' : 'text-purple-400'}`}>
                        TIME LEFT
                    </div>
                    <div className={`text-6xl font-black font-mono leading-none ${timeLeft <= 10 ? 'text-red-500 animate-pulse' : 'text-white'}`}>
                        {timeLeft}
                    </div>
                </div>
            </div>
        </div>
        
        {!isReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/90 z-50">
                <div className="text-cyan-400 text-2xl font-cyber animate-pulse flex flex-col items-center gap-4">
                    <Zap className="w-12 h-12" />
                    <span>CALIBRATING SENSORS...</span>
                </div>
            </div>
        )}
    </div>
  );
};