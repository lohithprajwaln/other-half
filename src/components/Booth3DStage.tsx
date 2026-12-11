import React, {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Image as ImageIcon,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {FilterId} from '../types/booth';
import {encodeFramesToGifBlob} from '../utils/gifEncoder';
import {renderCompositeStripCanvas} from '../utils/photoStrip';
import {OtherHalfBrandIcon, ShutterLoader} from './ShutterLoader';

interface Booth3DStageProps {
  leftPhotos: (string | null)[];
  rightPhotos: (string | null)[];
  filterId: FilterId;
  footerLabel?: string;
  onSavePng: () => void;
  onClose: () => void;
}

type CameraPreset = 'angle' | 'front' | 'strip';
type PaperFinish = 'matte' | 'glossy';

const _vec3 = new THREE.Vector3();
const _targetVec = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function createStarShape(outerR: number, innerR: number, points = 8): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  return shape;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    grad.addColorStop(0, 'rgba(17, 17, 17, 0.36)');
    grad.addColorStop(0.55, 'rgba(17, 17, 17, 0.14)');
    grad.addColorStop(1, 'rgba(17, 17, 17, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedNoiseTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d8d5cf';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      const v = 205 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export const Booth3DStage: React.FC<Booth3DStageProps> = ({
  leftPhotos,
  rightPhotos,
  filterId,
  footerLabel,
  onSavePng,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>('angle');
  const [paperFinish, setPaperFinish] = useState<PaperFinish>('matte');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [exportingMotion, setExportingMotion] = useState<
    'video' | 'gif' | null
  >(null);
  const [motionNotice, setMotionNotice] = useState<string | null>(null);

  const presetRef = useRef<CameraPreset>('angle');
  const transitionActiveRef = useRef<boolean>(true);
  const dispenseProgressRef = useRef<number>(0);
  const stripMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const stripTexRef = useRef<THREE.CanvasTexture | null>(null);
  const triggerRenderRef = useRef<(() => void) | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const zoomControlRef = useRef<((factor: number) => void) | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const exportingMotionRef = useRef(false);

  useEffect(() => {
    presetRef.current = preset;
    transitionActiveRef.current = true;
    triggerRenderRef.current?.();
  }, [preset]);

  useEffect(() => {
    const mat = stripMatRef.current;
    if (!mat) return;
    if (paperFinish === 'glossy') {
      mat.roughness = 0.28;
      mat.clearcoat = 0.78;
      mat.clearcoatRoughness = 0.14;
    } else {
      mat.roughness = 0.84;
      mat.clearcoat = 0.04;
      mat.clearcoatRoughness = 0.5;
    }
    mat.needsUpdate = true;
    triggerRenderRef.current?.();
  }, [paperFinish]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const initialAspect = width / Math.max(1, height);
    const initialAspectScale =
      initialAspect < 0.85
        ? Math.min(1.6, 0.88 / Math.max(initialAspect, 0.42))
        : 1;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f0ec);
    scene.fog = new THREE.FogExp2(0xf3f0ec, 0.045);

    const camera = new THREE.PerspectiveCamera(38, initialAspect, 0.1, 60);
    camera.position.set(
      2.8 * initialAspectScale,
      2.55,
      6.2 * initialAspectScale,
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    rendererRef.current = renderer;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored,
    );

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Studio Lighting Rig: Warm key + Cool hemisphere fill + subtle rim
    const hemiLight = new THREE.HemisphereLight(0xeef2f7, 0xc9c2b8, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.85);
    keyLight.position.set(3.6, 5.2, 4.4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -3.6;
    keyLight.shadow.camera.right = 3.6;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -1.5;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdce6f2, 0.75);
    rimLight.position.set(-4.2, 3.2, -3.5);
    scene.add(rimLight);

    // Studio floor & soft contact shadow
    const floorGeo = new THREE.PlaneGeometry(36, 36);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xf3f0ec,
      roughness: 0.94,
      metalness: 0.0,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const contactTex = createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(3.8, 2.8);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.75,
    });
    const contactPlane = new THREE.Mesh(contactGeo, contactMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.set(0, 0.006, 0.1);
    scene.add(contactPlane);

    // Composite 10-Part Photobooth Dispenser Assembly (pivoted bottom-center at y=0)
    const boothGroup = new THREE.Group();
    scene.add(boothGroup);

    const brushedMap = createBrushedNoiseTexture();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    brushedMap.anisotropy = maxAniso;

    const matEnamel = new THREE.MeshStandardMaterial({
      color: 0xfaf8f4,
      roughness: 0.72,
      metalness: 0.06,
    });
    const matAluminum = new THREE.MeshPhysicalMaterial({
      color: 0xd6d3cd,
      roughness: 0.25,
      metalness: 0.88,
      roughnessMap: brushedMap,
      anisotropy: 0.75,
    });
    const matChrome = new THREE.MeshStandardMaterial({
      color: 0xebebeb,
      roughness: 0.14,
      metalness: 0.95,
    });
    const matDarkFelt = new THREE.MeshStandardMaterial({
      color: 0x161616,
      roughness: 0.96,
      metalness: 0.0,
    });
    const matRubber = new THREE.MeshStandardMaterial({
      color: 0x222222,
      roughness: 0.9,
      metalness: 0.04,
    });
    const matGunmetal = new THREE.MeshStandardMaterial({
      color: 0x191919,
      roughness: 0.3,
      metalness: 0.82,
    });
    const matLens = new THREE.MeshPhysicalMaterial({
      color: 0x1e242b,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      ior: 1.52,
      transmission: isSoftwareGl ? 0 : 0.75,
      transparent: true,
      opacity: isSoftwareGl ? 0.82 : 1,
    });

    const disposableGeos: THREE.BufferGeometry[] = [floorGeo, contactGeo];
    const disposableMats: THREE.Material[] = [
      floorMat,
      contactMat,
      matEnamel,
      matAluminum,
      matChrome,
      matDarkFelt,
      matRubber,
      matGunmetal,
      matLens,
    ];
    const disposableTexs: THREE.Texture[] = [contactTex, brushedMap];

    // 1. 4 Rubber Feet (bottom flush at y=0, height=0.08)
    const footGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.08, 20);
    disposableGeos.push(footGeo);
    const footOffsets: [number, number][] = [
      [-0.86, -0.45],
      [0.86, -0.45],
      [-0.86, 0.45],
      [0.86, 0.45],
    ];
    for (const [fx, fz] of footOffsets) {
      const foot = new THREE.Mesh(footGeo, matRubber);
      foot.position.set(fx, 0.04, fz);
      foot.castShadow = true;
      foot.receiveShadow = true;
      boothGroup.add(foot);
    }

    // 2. Pedestal Stand Column + Arch Base (connects feet to dispenser head at y=2.6..3.7)
    const basePlinthGeo = new THREE.ExtrudeGeometry(
      createRoundedRectShape(2.1, 1.25, 0.14),
      {depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3},
    );
    basePlinthGeo.rotateX(-Math.PI / 2);
    disposableGeos.push(basePlinthGeo);
    const basePlinth = new THREE.Mesh(basePlinthGeo, matEnamel);
    basePlinth.position.set(0, 0.1, 0);
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    boothGroup.add(basePlinth);

    // 3. Twin Rear Support Pillars (giving clear clearance for the 2.75u photo strip to hang!)
    const pillarGeo = new THREE.CylinderGeometry(0.065, 0.075, 2.95, 20);
    disposableGeos.push(pillarGeo);
    for (const px of [-0.78, 0.78]) {
      const pillar = new THREE.Mesh(pillarGeo, matAluminum);
      pillar.position.set(px, 1.68, -0.32);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      boothGroup.add(pillar);
    }

    // 4. Upper Dispenser Housing (Beveled ExtrudeGeometry, centered at y=3.35)
    const headShape = createRoundedRectShape(2.15, 0.92, 0.14);
    const headGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.88,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 4,
    });
    headGeo.translate(0, 0, -0.44);
    disposableGeos.push(headGeo);
    const headMesh = new THREE.Mesh(headGeo, matEnamel);
    headMesh.position.set(0, 3.45, -0.02);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    boothGroup.add(headMesh);

    // 5. Brushed Aluminum Front Fascia Plate
    const fasciaGeo = new THREE.ExtrudeGeometry(
      createRoundedRectShape(1.94, 0.72, 0.08),
      {depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2},
    );
    disposableGeos.push(fasciaGeo);
    const fascia = new THREE.Mesh(fasciaGeo, matAluminum);
    fascia.position.set(0, 3.45, 0.45);
    fascia.castShadow = true;
    boothGroup.add(fascia);

    // 6. Dark Felt Recess & Chrome Paper Chute Lip (at bottom-front of head, y=3.02)
    const chuteLipGeo = new THREE.ExtrudeGeometry(
      createRoundedRectShape(1.32, 0.14, 0.03),
      {depth: 0.12, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2},
    );
    chuteLipGeo.rotateX(Math.PI / 2);
    disposableGeos.push(chuteLipGeo);
    const chuteLip = new THREE.Mesh(chuteLipGeo, matChrome);
    chuteLip.position.set(0, 3.01, 0.22);
    chuteLip.castShadow = true;
    boothGroup.add(chuteLip);

    const slotVoidGeo = new THREE.BoxGeometry(1.16, 0.09, 0.08);
    disposableGeos.push(slotVoidGeo);
    const slotVoid = new THREE.Mesh(slotVoidGeo, matDarkFelt);
    slotVoid.position.set(0, 2.95, 0.22);
    boothGroup.add(slotVoid);

    // 7. Engraved 8-Point Star Crest on Front Fascia
    const starGeo = new THREE.ExtrudeGeometry(createStarShape(0.14, 0.055, 8), {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    disposableGeos.push(starGeo);
    const starCrest = new THREE.Mesh(starGeo, matGunmetal);
    starCrest.position.set(-0.56, 3.45, 0.505);
    boothGroup.add(starCrest);

    // 8. Optical Camera Lens Ring + Glass Jewel on Front Fascia
    const lensRingGeo = new THREE.TorusGeometry(0.11, 0.022, 16, 32);
    const lensGlassGeo = new THREE.SphereGeometry(0.095, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    lensGlassGeo.rotateX(Math.PI / 2);
    disposableGeos.push(lensRingGeo, lensGlassGeo);

    const lensRing = new THREE.Mesh(lensRingGeo, matChrome);
    lensRing.position.set(0.56, 3.45, 0.505);
    boothGroup.add(lensRing);

    const lensGlass = new THREE.Mesh(lensGlassGeo, matLens);
    lensGlass.position.set(0.56, 3.45, 0.49);
    boothGroup.add(lensGlass);

    // 9. Side Knurled Tension Dial (LatheGeometry)
    const knobPoints = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.13, 0),
      new THREE.Vector2(0.13, 0.09),
      new THREE.Vector2(0.09, 0.12),
      new THREE.Vector2(0, 0.12),
    ];
    const knobGeo = new THREE.LatheGeometry(knobPoints, 24);
    knobGeo.rotateZ(-Math.PI / 2);
    disposableGeos.push(knobGeo);
    const knobMesh = new THREE.Mesh(knobGeo, matGunmetal);
    knobMesh.position.set(1.11, 3.45, -0.02);
    knobMesh.castShadow = true;
    boothGroup.add(knobMesh);

    // 10. Dynamic Curved 3D Photo Strip Mesh (emerging from slot at y=2.94, z=0.22)
    const stripW = 1.06;
    const stripH = 2.52;
    const stripGeo = new THREE.PlaneGeometry(stripW, stripH, 4, 36);
    // Shift origin to top edge so y=0 is top of strip emerging from chute
    stripGeo.translate(0, -stripH / 2, 0);
    // Apply subtle natural archival paper curve along height
    const posAttr = stripGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const py = posAttr.getY(i);
      const t = Math.abs(py) / stripH; // 0 at top -> 1 at bottom
      const curveZ = Math.sin(t * Math.PI * 0.85) * 0.085 + t * t * 0.04;
      posAttr.setZ(i, curveZ);
    }
    stripGeo.computeVertexNormals();
    disposableGeos.push(stripGeo);

    const stripMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.0,
      clearcoat: 0.04,
      side: THREE.DoubleSide,
    });
    stripMatRef.current = stripMat;
    disposableMats.push(stripMat);

    const stripMesh = new THREE.Mesh(stripGeo, stripMat);
    stripMesh.position.set(0, 2.94, 0.22);
    stripMesh.castShadow = true;
    stripMesh.receiveShadow = true;
    boothGroup.add(stripMesh);

    // Subtle matte winter snow dust (InstancedMesh, 42 flakes)
    const flakeCount = 42;
    const flakeGeo = new THREE.IcosahedronGeometry(0.022, 0);
    const flakeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
    });
    disposableGeos.push(flakeGeo);
    disposableMats.push(flakeMat);

    const flakes = new THREE.InstancedMesh(flakeGeo, flakeMat, flakeCount);
    flakes.frustumCulled = false;
    const flakeSeeds = Array.from({length: flakeCount}, (_, i) => ({
      x: (Math.sin(i * 17.3) * 0.5 + (Math.random() - 0.5) * 0.5) * 6.5,
      y: Math.random() * 4.8 + 0.3,
      z: (Math.cos(i * 11.7) * 0.5 + (Math.random() - 0.5) * 0.5) * 4.5,
      speed: 0.14 + Math.random() * 0.16,
      phase: Math.random() * Math.PI * 2,
      scale: 0.7 + Math.random() * 0.7,
    }));
    scene.add(flakes);

    // Generate high-res composite CanvasTexture for the 3D strip
    let disposed = false;
    void renderCompositeStripCanvas(leftPhotos, rightPhotos, {
      scale: 1,
      paperColor: '#FAF8F5',
      filterId,
      footerLabel,
    }).then((stripCanvas) => {
      if (disposed) return;
      const tex = new THREE.CanvasTexture(stripCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      stripTexRef.current = tex;
      disposableTexs.push(tex);
      stripMat.map = tex;
      stripMat.needsUpdate = true;
      triggerRenderRef.current?.();
    });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.2;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.target.set(0, 1.85, 0.1);
    controls.update();

    controls.addEventListener('start', () => {
      transitionActiveRef.current = false;
    });

    zoomControlRef.current = (factor: number) => {
      transitionActiveRef.current = false;
      const offset = _vec3.copy(camera.position).sub(controls.target);
      const dist = offset.length();
      const nextDist = THREE.MathUtils.clamp(
        dist * factor,
        controls.minDistance,
        controls.maxDistance,
      );
      if (dist > 0.0001) {
        offset.multiplyScalar(nextDist / dist);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      }
    };

    resetViewRef.current = () => {
      presetRef.current = 'angle';
      setPreset('angle');
      transitionActiveRef.current = true;
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;

    function getPresetTargets(p: CameraPreset): {
      pos: [number, number, number];
      target: [number, number, number];
    } {
      const aspect = camera.aspect || 1;
      const aspectScale =
        aspect < 0.85 ? Math.min(1.6, 0.88 / Math.max(aspect, 0.42)) : 1;

      if (p === 'front') {
        return {
          pos: [0, 2.05, 6.4 * aspectScale],
          target: [0, 1.82, 0.15],
        };
      }
      if (p === 'strip') {
        return {
          pos: [0.38 * aspectScale, 1.72, 3.65 * aspectScale],
          target: [0, 1.66, 0.25],
        };
      }
      return {
        pos: [2.8 * aspectScale, 2.55, 6.2 * aspectScale],
        target: [0, 1.85, 0.1],
      };
    }

    function afterDraw(cb: () => void): void {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick(): void {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      // Smoothly dispense strip downward (from 0.06 scale inside chute to 1.0 full length)
      dispenseProgressRef.current = THREE.MathUtils.damp(
        dispenseProgressRef.current,
        1,
        2.6,
        dt,
      );
      const prog = Math.max(0.05, dispenseProgressRef.current);
      stripMesh.scale.set(1, prog, 1);

      // Gentle camera preset glide when active
      if (transitionActiveRef.current) {
        const {pos, target} = getPresetTargets(presetRef.current);
        _vec3.set(pos[0], pos[1], pos[2]);
        _targetVec.set(target[0], target[1], target[2]);
        const alpha = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(_vec3, alpha);
        controls.target.lerp(_targetVec, alpha);
        if (
          camera.position.distanceTo(_vec3) < 0.015 &&
          controls.target.distanceTo(_targetVec) < 0.015
        ) {
          transitionActiveRef.current = false;
        }
      }

      // Gentle falling snow particles
      for (let i = 0; i < flakeCount; i++) {
        const s = flakeSeeds[i];
        s.y -= s.speed * dt;
        if (s.y < 0.1) s.y = 4.9;
        _dummy.position.set(
          s.x + Math.sin(elapsed * 0.6 + s.phase) * 0.14,
          s.y,
          s.z + Math.cos(elapsed * 0.5 + s.phase) * 0.12,
        );
        _dummy.rotation.set(elapsed * 0.4 + s.phase, elapsed * 0.3, 0);
        _dummy.scale.setScalar(s.scale);
        _dummy.updateMatrix();
        flakes.setMatrixAt(i, _dummy.matrix);
      }
      flakes.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    triggerRenderRef.current = () => {
      // Continuous loop already picks up updates
    };

    tick();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      rendererRef.current = null;
      zoomControlRef.current = null;
      resetViewRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost,
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      controls.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      disposableTexs.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [leftPhotos, rightPhotos, filterId, footerLabel]);

  const handleReprint = () => {
    dispenseProgressRef.current = 0.05;
  };

  const deliverBlobFile = async (blob: Blob, filename: string, title: string) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const file = new File([blob], filename, {type: blob.type});
        const canShareFiles =
          typeof navigator.canShare === 'function'
            ? navigator.canShare({files: [file]})
            : false;
        if (canShareFiles) {
          await navigator.share({files: [file], title});
          return;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup error
      }
    }, 30000);
  };

  const handleExportVideo = async () => {
    if (exportingMotionRef.current) return;
    const canvas = rendererRef.current?.domElement;
    if (
      !canvas ||
      typeof canvas.captureStream !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMotionNotice(
        'Video recording is unavailable in this browser — try Save GIF instead.',
      );
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    const mimeType =
      mimeCandidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';

    exportingMotionRef.current = true;
    setExportingMotion('video');
    setMotionNotice(null);
    dispenseProgressRef.current = 0.04;

    let stream: MediaStream | null = null;
    try {
      stream = canvas.captureStream(30);
      const recorder = mimeType
        ? new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 3_000_000,
          })
        : new MediaRecorder(stream);

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const recordedBlob = await new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          const outType = recorder.mimeType || mimeType || 'video/webm';
          resolve(new Blob(chunks, {type: outType}));
        };
        recorder.onerror = () =>
          reject(new Error('Could not capture 3D video stream.'));
        recorder.start(150);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 3200);
      });

      const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
      await deliverBlobFile(
        recordedBlob,
        `other-half-3d-${Date.now()}.${ext}`,
        'other half — 3D Keepsake Video',
      );
    } catch {
      setMotionNotice(
        'Could not record 3D video on this device — try Save GIF instead.',
      );
    } finally {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      exportingMotionRef.current = false;
      setExportingMotion(null);
    }
  };

  const handleExportGif = async () => {
    if (exportingMotionRef.current) return;
    const glCanvas = rendererRef.current?.domElement;
    if (!glCanvas || glCanvas.width === 0 || glCanvas.height === 0) {
      setMotionNotice('3D canvas is still warming up. Please try again.');
      return;
    }

    exportingMotionRef.current = true;
    setExportingMotion('gif');
    setMotionNotice(null);
    dispenseProgressRef.current = 0.04;

    try {
      const targetW = Math.min(340, glCanvas.width);
      const rawH = Math.round((glCanvas.height / glCanvas.width) * targetW);
      const targetH = Math.max(2, rawH % 2 === 0 ? rawH : rawH + 1);

      const offscreen = document.createElement('canvas');
      offscreen.width = targetW;
      offscreen.height = targetH;
      const ctx = offscreen.getContext('2d', {willReadFrequently: true});
      if (!ctx) throw new Error('2D canvas unavailable');

      const frames: ImageData[] = [];
      const totalFrames = 24;
      for (let i = 0; i < totalFrames; i++) {
        ctx.drawImage(glCanvas, 0, 0, targetW, targetH);
        frames.push(ctx.getImageData(0, 0, targetW, targetH));
        await new Promise((r) => window.setTimeout(r, 105));
      }

      const gifBlob = encodeFramesToGifBlob(frames, 10);
      await deliverBlobFile(
        gifBlob,
        `other-half-3d-${Date.now()}.gif`,
        'other half — 3D Keepsake GIF',
      );
    } catch {
      setMotionNotice('Could not encode animated GIF. Try Save PNG.');
    } finally {
      exportingMotionRef.current = false;
      setExportingMotion(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F3F0EC] select-none">
      {/* Isolated WebGL Container */}
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label="Interactive 3D photobooth dispenser and photo strip"
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F3F0EC] text-[#111111] p-6 text-center">
          <div className="max-w-sm border border-[#111111]/20 bg-[#FAF8F5] p-6">
            <p className="font-display text-2xl uppercase tracking-tight">
              3D Studio Paused
            </p>
            <p className="mt-2 text-sm text-[#5A5650]">
              Graphics context was suspended. Return to 2D print view or download
              your completed strip.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 min-h-[44px] w-full bg-[#111111] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white"
            >
              Back to 2D Print
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top Bar */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 z-10 flex items-center justify-between px-4 py-4 sm:px-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto flex items-center gap-2.5 bg-[#F3F0EC]/95 border border-[#111111]/15 px-3.5 py-2">
          <OtherHalfBrandIcon className="h-6 w-6 text-[#111111]" />
          <span className="font-display text-xl font-bold tracking-tight text-[#111111]">
            other half
          </span>
          <span className="text-xs text-[#5A5650] font-mono">
            3D KEEPSAKE
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto inline-flex min-h-[44px] items-center gap-2 border border-[#111111] bg-[#111111] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" />
          <span>Back to 2D</span>
        </button>
      </div>

      {/* Collapsible Bottom Control Dock (Solid surface, no backdrop-filter over WebGL) */}
      <div className="fixed bottom-4 left-1/2 z-10 w-[min(860px,95vw)] -translate-x-1/2 pb-[env(safe-area-inset-bottom)]">
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 border border-b-0 border-[#111111]/20 bg-[#F3F0EC]/95 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#111111] hover:bg-white transition-colors cursor-pointer"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Show Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Hide Controls</span>
              </>
            )}
          </button>
        </div>

        {!dockCollapsed && (
          <div className="border border-[#111111]/20 bg-[#F3F0EC]/95 p-3 sm:px-4 sm:py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Camera Angles */}
              <div className="flex items-center gap-1">
                {(
                  [
                    ['angle', '3/4 View'],
                    ['front', 'Front'],
                    ['strip', 'Strip Close'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs font-medium uppercase tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      preset === key
                        ? 'bg-[#111111] text-white'
                        : 'bg-white/80 text-[#111111] border border-[#111111]/15 hover:bg-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Camera Zoom & Reset */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => zoomControlRef.current?.(1.18)}
                  aria-label="Zoom out 3D camera"
                  className="inline-flex min-h-[40px] items-center gap-1 border border-[#111111]/15 bg-white/85 px-2.5 py-1.5 text-xs font-medium uppercase tracking-wide text-[#111111] hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Zoom Out</span>
                </button>
                <button
                  type="button"
                  onClick={() => zoomControlRef.current?.(0.84)}
                  aria-label="Zoom in 3D camera"
                  className="inline-flex min-h-[40px] items-center gap-1 border border-[#111111]/15 bg-white/85 px-2.5 py-1.5 text-xs font-medium uppercase tracking-wide text-[#111111] hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Zoom In</span>
                </button>
                <button
                  type="button"
                  onClick={() => resetViewRef.current?.()}
                  aria-label="Reset 3D camera"
                  className="inline-flex min-h-[40px] items-center gap-1 border border-[#111111]/15 bg-white/85 px-2.5 py-1.5 text-xs font-medium uppercase tracking-wide text-[#111111] hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Reset</span>
                </button>
              </div>

              {/* Paper Finish */}
              <div className="flex items-center gap-1">
                {(
                  [
                    ['matte', 'Matte'],
                    ['glossy', 'Glossy'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPaperFinish(key)}
                    className={`min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs font-medium uppercase tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      paperFinish === key
                        ? 'bg-[#111111] text-white'
                        : 'bg-white/80 text-[#111111] border border-[#111111]/15 hover:bg-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleReprint}
                  disabled={exportingMotion !== null}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#111111]/25 bg-white px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#111111] hover:bg-[#EAE5DD] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reprint</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportVideo()}
                  disabled={exportingMotion !== null}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#111111] bg-white px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#111111] hover:bg-[#EAE5DD] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>
                    {exportingMotion === 'video' ? 'Recording...' : 'Save Video'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportGif()}
                  disabled={exportingMotion !== null}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#111111] bg-white px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#111111] hover:bg-[#EAE5DD] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>
                    {exportingMotion === 'gif' ? 'Making GIF...' : 'Save GIF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onSavePng}
                  className="inline-flex min-h-[40px] items-center gap-1.5 bg-[#111111] px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white hover:bg-[#262626] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Save PNG</span>
                </button>
              </div>
            </div>

            {exportingMotion && (
              <div className="mt-2.5 flex items-center justify-center border-t border-[#111111]/12 pt-2">
                <ShutterLoader
                  compact
                  label={
                    exportingMotion === 'video'
                      ? 'Recording 3D print motion...'
                      : 'Encoding 3D animated GIF...'
                  }
                />
              </div>
            )}

            {motionNotice && (
              <p className="mt-2 text-center font-mono text-xs text-[#5A5650]">
                {motionNotice}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
