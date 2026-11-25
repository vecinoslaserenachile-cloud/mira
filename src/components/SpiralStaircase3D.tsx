import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  Eye,
  EyeOff,
  Hand,
  Layers,
  ListFilter,
  Move3d,
  PieChart,
  RotateCcw,
  RotateCw,
  Table2,
  TrendingUp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PostFormat, RankedAccount } from '../types/intel.ts';

export type VisualizationMode = 'staircase' | 'bars3d' | 'lines3d' | 'pie3d';

interface SpiralStaircase3DProps {
  accounts: RankedAccount[];
  selectedAccountId: number;
  hoveredAccountId: number | null;
  onSelectAccount: (id: number) => void;
  onHoverAccount: (id: number | null) => void;
  onStepScreenPos: (pos: { x: number; y: number; visible: boolean } | null) => void;
  pulseNonce: number;
}

const MODE_OPTIONS: Array<{ id: VisualizationMode; label: string; icon: typeof Layers }> = [
  { id: 'staircase', label: 'Escalera 3D', icon: Layers },
  { id: 'bars3d', label: 'Barras 3D', icon: BarChart3 },
  { id: 'lines3d', label: 'Líneas 3D', icon: TrendingUp },
  { id: 'pie3d', label: 'Torta 3D', icon: PieChart },
];

const _vec3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _panRight = new THREE.Vector3();
const _panUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _moveDelta = new THREE.Vector3();

function createMarqueeTexture(account: RankedAccount, isSelected: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const r = 18;
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, r);
  ctx.fillStyle = isSelected ? '#0C213D' : '#0A1428';
  ctx.fill();

  ctx.lineWidth = isSelected ? 5 : 2.5;
  ctx.strokeStyle =
    account.rank === 1 ? '#00F0FF' : account.rank === 2 ? '#10B981' : account.rank === 3 ? '#F59E0B' : isSelected ? '#38BDF8' : '#334155';
  ctx.stroke();

  ctx.beginPath();
  ctx.roundRect(22, 24, 96, 128, 12);
  ctx.fillStyle = account.rank === 1 ? '#00F0FF' : account.rank === 2 ? '#10B981' : account.rank === 3 ? '#F59E0B' : '#1E293B';
  ctx.fill();

  ctx.fillStyle = account.rank <= 3 ? '#070D1B' : '#F8FAFC';
  ctx.font = 'bold 46px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${account.rank}`, 70, 88);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 31px "Outfit", sans-serif';
  const shortName = account.name.length > 29 ? `${account.name.slice(0, 28)}…` : account.name;
  ctx.fillText(shortName, 140, 68);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '24px "JetBrains Mono", monospace';
  ctx.fillText(`${account.handle}  ·  ${account.dominant_format}`, 140, 108);

  ctx.fillStyle = '#00F0FF';
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.fillText(`ER ${account.latest_er.toFixed(2)}%`, 140, 146);

  ctx.fillStyle = '#F59E0B';
  ctx.fillText(`PPI ${account.latest_ppi.toFixed(1)} pts`, 370, 146);

  const deltaPrefix = account.er_delta_pts >= 0 ? '+' : '';
  ctx.fillStyle = account.er_delta_pts >= 0 ? '#10B981' : '#FB7185';
  ctx.fillText(`${deltaPrefix}${account.er_delta_pts.toFixed(2)} pts`, 585, 146);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPlinthLabelTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = color;
  ctx.font = 'bold 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPieBadgeTexture(
  label: string,
  metricSub: string,
  sharePct: number,
  accentColor: number,
  isSelected: boolean,
  isHovered = false,
  formatBadge?: string,
  formatBadgeColor?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 496;
  canvas.height = 124;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.shadowColor = isSelected ? 'rgba(0, 240, 255, 0.42)' : 'rgba(2, 6, 23, 0.5)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.roundRect(8, 6, canvas.width - 16, canvas.height - 14, 18);
  ctx.fillStyle = isSelected ? '#FFFFFF' : isHovered ? '#F8FAFC' : '#EAF0F7';
  ctx.fill();
  ctx.restore();

  const hex = `#${accentColor.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = isSelected ? 4 : 2;
  ctx.strokeStyle = isSelected ? '#00C8FF' : '#CBD5E1';
  ctx.beginPath();
  ctx.roundRect(8, 6, canvas.width - 16, canvas.height - 14, 18);
  ctx.stroke();

  // Left vertical color bar
  ctx.beginPath();
  ctx.roundRect(22, 22, 9, 76, 4.5);
  ctx.fillStyle = hex;
  ctx.fill();

  // Optional format tag pill top-right
  if (formatBadge) {
    const tagBg = formatBadgeColor || hex;
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    const tw = ctx.measureText(formatBadge.toUpperCase()).width;
    const pillW = Math.max(66, tw + 18);
    const pillX = canvas.width - 26 - pillW;
    ctx.beginPath();
    ctx.roundRect(pillX, 18, pillW, 26, 7);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = tagBg;
    ctx.stroke();
    ctx.fillStyle = tagBg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatBadge.toUpperCase(), pillX + pillW / 2, 31.5);
  }

  // Title
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px "Outfit", sans-serif';
  const maxTitleLen = formatBadge ? 17 : 23;
  const shortName = label.length > maxTitleLen ? `${label.slice(0, maxTitleLen - 1)}…` : label;
  ctx.fillText(shortName, 44, 50);

  // Percentage share primary + metric readout
  const pctStr = `${sharePct.toFixed(1).replace('.', ',')}%`;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.fillText(pctStr, 44, 92);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillText(metricSub, canvas.width - 26, 91);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPieCenterHubTexture(
  kicker: string,
  bigMetric: string,
  subtitle: string,
  accentHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 360, 360);

  ctx.beginPath();
  ctx.arc(180, 180, 162, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 13, 27, 0.94)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(180, 180, 146, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 22px "JetBrains Mono", monospace';
  const shortKicker = kicker.length > 20 ? `${kicker.slice(0, 19)}…` : kicker;
  ctx.fillText(shortKicker, 180, 122);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 58px "JetBrains Mono", monospace';
  ctx.fillText(bigMetric, 180, 182);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = 'bold 21px "Outfit", sans-serif';
  const shortSub = subtitle.length > 24 ? `${subtitle.slice(0, 23)}…` : subtitle;
  ctx.fillText(shortSub, 180, 240);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSliceHatchTexture(colorHex: number, patternIdx: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const baseHex = `#${colorHex.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  const variant = patternIdx % 6;
  ctx.lineCap = 'square';

  if (variant === 0) {
    // Forward diagonal architectural hatch (/)
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.34)';
    ctx.lineWidth = 4;
    for (let i = -128; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.5;
    for (let i = -120; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
    }
  } else if (variant === 1) {
    // Reverse diagonal hatch (\)
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.34)';
    ctx.lineWidth = 4;
    for (let i = -128; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.5;
    for (let i = -120; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
  } else if (variant === 2) {
    // Cross-hatch diamond mesh (X)
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.3)';
    ctx.lineWidth = 3;
    for (let i = -128; i < 256; i += 20) {
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.2;
    for (let i = -118; i < 256; i += 20) {
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
    }
  } else if (variant === 3) {
    // Tight double diagonal stripe + micro-dots
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.36)';
    ctx.lineWidth = 5;
    for (let i = -128; i < 256; i += 24) {
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    for (let x = 8; x < 128; x += 16) {
      for (let y = 8; y < 128; y += 16) {
        ctx.beginPath();
        ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (variant === 4) {
    // Orthogonal crisp grid (+)
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.32)';
    ctx.lineWidth = 3.2;
    for (let i = 0; i < 128; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(128, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.2;
    for (let i = 8; i < 128; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
    }
  } else {
    // Bold angled banding
    ctx.strokeStyle = 'rgba(7, 13, 27, 0.38)';
    ctx.lineWidth = 7;
    for (let i = -128; i < 256; i += 22) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2;
    for (let i = -117; i < 256; i += 22) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createActorRimTagTexture(
  rank: number,
  handle: string,
  sharePct: number,
  sliceHex: string,
  isSelected: boolean,
  isFormatHighlighted = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 408;
  canvas.height = 88;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.shadowColor = isSelected ? 'rgba(0, 240, 255, 0.45)' : 'rgba(2, 6, 23, 0.65)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 14);
  ctx.fillStyle = isSelected ? '#0F2747' : isFormatHighlighted ? '#0C1B36' : '#081122';
  ctx.fill();
  ctx.restore();

  ctx.lineWidth = isSelected ? 3.5 : isFormatHighlighted ? 2.5 : 1.8;
  ctx.strokeStyle = isSelected ? '#00F0FF' : isFormatHighlighted ? sliceHex : '#334155';
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 14);
  ctx.stroke();

  // Left color swatch bar matching slice
  ctx.beginPath();
  ctx.roundRect(16, 16, 12, 56, 5);
  ctx.fillStyle = sliceHex;
  ctx.fill();

  // Rank badge
  ctx.beginPath();
  ctx.roundRect(36, 24, 52, 40, 8);
  ctx.fillStyle = isSelected ? '#00F0FF' : '#162440';
  ctx.fill();
  ctx.fillStyle = isSelected ? '#070D1B' : sliceHex;
  ctx.font = 'bold 21px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${rank}`, 62, 44.5);

  // Handle label
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 21px "Outfit", sans-serif';
  const cleanHandle = handle.startsWith('@') ? handle : `@${handle}`;
  const shortHandle = cleanHandle.length > 16 ? `${cleanHandle.slice(0, 15)}…` : cleanHandle;
  ctx.fillText(shortHandle, 98, 44);

  // Share percentage
  ctx.textAlign = 'right';
  ctx.fillStyle = isSelected ? '#00F0FF' : sliceHex;
  ctx.font = 'bold 21px "JetBrains Mono", monospace';
  ctx.fillText(`${sharePct.toFixed(1).replace('.', ',')}%`, canvas.width - 20, 44.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPieWedgeGeometry(
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
  height: number,
  bevel = 0.06
): THREE.BufferGeometry {
  const aMin = Math.min(startAngle, endAngle);
  const aMax = Math.max(startAngle, endAngle);
  const span = Math.max(0.015, aMax - aMin);
  const segs = Math.max(14, Math.ceil(span * 52));
  const b = Math.min(bevel, height * 0.24, (outerR - innerR) * 0.24);
  const outerTop = outerR - b;
  const hRim = height - b;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    nx?: number, ny?: number, nz?: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(
      ax * 0.44 + ay * 0.16, az * 0.44 + ay * 0.16,
      bx * 0.44 + by * 0.16, bz * 0.44 + by * 0.16,
      cx * 0.44 + cy * 0.16, cz * 0.44 + cy * 0.16
    );
    if (nx !== undefined && ny !== undefined && nz !== undefined) {
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    } else {
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let fnx = uy * vz - uz * vy;
      let fny = uz * vx - ux * vz;
      let fnz = ux * vy - uy * vx;
      const len = Math.hypot(fnx, fny, fnz) || 1;
      fnx /= len; fny /= len; fnz /= len;
      normals.push(fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz);
    }
  };

  for (let i = 0; i < segs; i++) {
    const t0 = aMin + (i / segs) * span;
    const t1 = aMin + ((i + 1) / segs) * span;
    const c0 = Math.cos(t0), s0 = Math.sin(t0);
    const c1 = Math.cos(t1), s1 = Math.sin(t1);

    // Top flat cap (+Y)
    const i0x = c0 * innerR, i0z = -s0 * innerR;
    const i1x = c1 * innerR, i1z = -s1 * innerR;
    const o0x = c0 * outerTop, o0z = -s0 * outerTop;
    const o1x = c1 * outerTop, o1z = -s1 * outerTop;
    if (innerR <= 0.001) {
      pushTri(0, height, 0, o0x, height, o0z, o1x, height, o1z, 0, 1, 0);
    } else {
      pushTri(i0x, height, i0z, o0x, height, o0z, o1x, height, o1z, 0, 1, 0);
      pushTri(i0x, height, i0z, o1x, height, o1z, i1x, height, i1z, 0, 1, 0);
    }

    // Bottom flat cap (-Y)
    const b0x = c0 * outerR, b0z = -s0 * outerR;
    const b1x = c1 * outerR, b1z = -s1 * outerR;
    if (innerR <= 0.001) {
      pushTri(0, 0, 0, b1x, 0, b1z, b0x, 0, b0z, 0, -1, 0);
    } else {
      pushTri(i0x, 0, i0z, b1x, 0, b1z, b0x, 0, b0z, 0, -1, 0);
      pushTri(i0x, 0, i0z, i1x, 0, i1z, b1x, 0, b1z, 0, -1, 0);
    }

    // Top chamfer bevel rim
    pushTri(o0x, height, o0z, b0x, hRim, b0z, b1x, hRim, b1z);
    pushTri(o0x, height, o0z, b1x, hRim, b1z, o1x, height, o1z);

    // Outer smooth curved cylinder wall
    positions.push(
      b0x, hRim, b0z, b0x, 0, b0z, b1x, 0, b1z,
      b0x, hRim, b0z, b1x, 0, b1z, b1x, hRim, b1z
    );
    uvs.push(
      t0 * 2.1, hRim * 0.45, t0 * 2.1, 0, t1 * 2.1, 0,
      t0 * 2.1, hRim * 0.45, t1 * 2.1, 0, t1 * 2.1, hRim * 0.45
    );
    normals.push(
      c0, 0, -s0, c0, 0, -s0, c1, 0, -s1,
      c0, 0, -s0, c1, 0, -s1, c1, 0, -s1
    );

    // Inner curved wall if hollow
    if (innerR > 0.001) {
      positions.push(
        i0x, height, i0z, i1x, height, i1z, i1x, 0, i1z,
        i0x, height, i0z, i1x, 0, i1z, i0x, 0, i0z
      );
      uvs.push(
        t0 * 1.2, height * 0.45, t1 * 1.2, height * 0.45, t1 * 1.2, 0,
        t0 * 1.2, height * 0.45, t1 * 1.2, 0, t0 * 1.2, 0
      );
      normals.push(
        -c0, 0, s0, -c1, 0, s1, -c1, 0, s1,
        -c0, 0, s0, -c1, 0, s1, -c0, 0, s0
      );
    }
  }

  // Start radial cut face (aMin)
  {
    const c = Math.cos(aMin), s = Math.sin(aMin);
    const ix = c * innerR, iz = -s * innerR;
    const oxTop = c * outerTop, ozTop = -s * outerTop;
    const oxOut = c * outerR, ozOut = -s * outerR;
    const nx = s, nz = c;
    pushTri(ix, 0, iz, oxOut, 0, ozOut, oxOut, hRim, ozOut, nx, 0, nz);
    pushTri(ix, 0, iz, oxOut, hRim, ozOut, oxTop, height, ozTop, nx, 0, nz);
    pushTri(ix, 0, iz, oxTop, height, ozTop, ix, height, iz, nx, 0, nz);
  }

  // End radial cut face (aMax)
  {
    const c = Math.cos(aMax), s = Math.sin(aMax);
    const ix = c * innerR, iz = -s * innerR;
    const oxTop = c * outerTop, ozTop = -s * outerTop;
    const oxOut = c * outerR, ozOut = -s * outerR;
    const nx = -s, nz = -c;
    pushTri(ix, 0, iz, oxOut, hRim, ozOut, oxOut, 0, ozOut, nx, 0, nz);
    pushTri(ix, 0, iz, oxTop, height, ozTop, oxOut, hRim, ozOut, nx, 0, nz);
    pushTri(ix, 0, iz, ix, height, iz, oxTop, height, ozTop, nx, 0, nz);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

const FORMAT_ORDER: PostFormat[] = ['Reel', 'Video', 'Carrusel', 'Imagen'];

const FORMAT_PIE_META: Record<PostFormat, { colorHex: number; hexStr: string; label: string }> = {
  Reel: { colorHex: 0x00f0ff, hexStr: '#00F0FF', label: 'Reel' },
  Video: { colorHex: 0xf59e0b, hexStr: '#F59E0B', label: 'Video' },
  Carrusel: { colorHex: 0x10b981, hexStr: '#10B981', label: 'Carrusel' },
  Imagen: { colorHex: 0xa78bfa, hexStr: '#A78BFA', label: 'Imagen' },
};

const PIE_FORMAT_IDS: Record<PostFormat, number> = {
  Reel: -101,
  Video: -102,
  Carrusel: -103,
  Imagen: -104,
};

const FORMAT_BY_PIE_ID: Record<number, PostFormat> = {
  [-101]: 'Reel',
  [-102]: 'Video',
  [-103]: 'Carrusel',
  [-104]: 'Imagen',
};

const PIE_COLORS = [
  0x00f0ff, 0x38bdf8, 0x10b981, 0xf59e0b, 0xa78bfa, 0xf472b6, 0x2dd4bf, 0xfb923c,
  0xf43f5e, 0x14b8a6, 0x60a5fa, 0xf97316, 0xc084fc, 0x84cc16, 0x22d3ee, 0xeab308,
  0xec4899, 0x7dd3fc, 0x4ade80, 0xfb7185, 0x818cf8, 0xfacc15, 0x34d399, 0xfdba74,
  0xd946ef, 0x0ea5e9, 0xa3e635, 0x6366f1,
];

const ACTOR_SLICE_PALETTE = [
  0x00f0ff, 0xf59e0b, 0x10b981, 0xf43f5e, 0xa78bfa, 0x38bdf8, 0xf97316, 0xeab308,
  0xec4899, 0x2dd4bf, 0x84cc16, 0x60a5fa, 0xfb7185, 0xc084fc, 0x14b8a6, 0xfacc15,
  0x4ade80, 0x0ea5e9, 0xd946ef, 0xfb923c, 0x22d3ee, 0x818cf8, 0xa3e635, 0xf472b6,
  0x34d399, 0x7dd3fc, 0xfdba74, 0x6366f1,
];

const PIE_OTROS_ID = -999;

export function SpiralStaircase3D({
  accounts,
  selectedAccountId,
  hoveredAccountId,
  onSelectAccount,
  onHoverAccount,
  onStepScreenPos,
  pulseNonce,
}: SpiralStaircase3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [vizMode, setVizMode] = useState<VisualizationMode>('staircase');
  const [vizMetric, setVizMetric] = useState<'PPI' | 'ER'>('PPI');
  const [pieGroupMode, setPieGroupMode] = useState<'format' | 'grouped' | 'all'>('format');
  const [pieWeightMode, setPieWeightMode] = useState<'actors' | 'ppi' | 'er'>('actors');
  const [selectedPieFormat, setSelectedPieFormat] = useState<PostFormat | null>(null);
  const [showPieTable, setShowPieTable] = useState(true);
  const [showPieLegend, setShowPieLegend] = useState(true);
  const [hiddenActorIds, setHiddenActorIds] = useState<number[]>([]);
  const [pieOtrosSelected, setPieOtrosSelected] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<'overview' | 'summit' | 'plinth'>('overview');
  const [autoRotate, setAutoRotate] = useState(false);
  const [freeOrbit, setFreeOrbit] = useState(false);
  const [dragTool, setDragTool] = useState<'rotate' | 'pan'>('rotate');
  const [webglError, setWebglError] = useState(false);

  const hiddenActorSet = useMemo(() => new Set(hiddenActorIds), [hiddenActorIds]);
  const hiddenSignature = useMemo(
    () => hiddenActorIds.slice().sort((a, b) => a - b).join(','),
    [hiddenActorIds]
  );

  const toggleActorVisibility = (actorId: number) => {
    setHiddenActorIds((prev) =>
      prev.includes(actorId) ? prev.filter((id) => id !== actorId) : [...prev, actorId]
    );
  };

  const activeAccountId = hoveredAccountId ?? selectedAccountId;

  const callbacksRef = useRef({
    onSelectAccount,
    onHoverAccount,
    onStepScreenPos,
  });
  callbacksRef.current = { onSelectAccount, onHoverAccount, onStepScreenPos };

  const activeAccountRef = useRef(activeAccountId);
  activeAccountRef.current = activeAccountId;

  const selectedAccountRef = useRef(selectedAccountId);
  selectedAccountRef.current = selectedAccountId;

  const freeOrbitRef = useRef(freeOrbit);
  freeOrbitRef.current = freeOrbit;

  const pieOtrosRef = useRef(pieOtrosSelected);
  pieOtrosRef.current = pieOtrosSelected;

  const sceneControlRef = useRef<{
    focusAccount: (id: number, triggerFlash: boolean) => void;
    setPreset: (preset: 'overview' | 'summit' | 'plinth') => void;
    setAutoRotate: (enabled: boolean) => void;
    setFreeOrbitConfig: (enabled: boolean, tool: 'rotate' | 'pan') => void;
    panCamera: (dx: number, dy: number) => void;
    zoomCamera: (factor: number) => void;
    updatePlinthData: (account: RankedAccount | undefined) => void;
  } | null>(null);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) ?? accounts[0],
    [accounts, activeAccountId]
  );

  const accountSignature = useMemo(
    () => accounts.map((a) => `${a.id}:${a.rank}:${a.latest_er}:${a.latest_ppi}:${a.dominant_format}`).join('|'),
    [accounts]
  );

  const sortedByRank = useMemo(
    () => [...accounts].sort((a, b) => a.rank - b.rank),
    [accounts]
  );

  const actorRankColorMap = useMemo(() => {
    const map = new Map<
      number,
      { rankIdx: number; colorHex: number; hexStr: string; patternIdx: number }
    >();
    sortedByRank.forEach((acc, idx) => {
      const colorHex = ACTOR_SLICE_PALETTE[idx % ACTOR_SLICE_PALETTE.length];
      map.set(acc.id, {
        rankIdx: idx,
        colorHex,
        hexStr: `#${colorHex.toString(16).padStart(6, '0')}`,
        patternIdx: idx % 6,
      });
    });
    return map;
  }, [sortedByRank]);

  const pieSlicesData = useMemo(() => {
    const sorted = sortedByRank.filter((a) => !hiddenActorSet.has(a.id));

    interface ActorPieSliceItem {
      account: RankedAccount;
      weight: number;
      sharePct: number;
      colorHex: number;
      hexStr: string;
      patternIdx: number;
      format: PostFormat;
    }

    interface PieGroupEntry {
      id: number;
      label: string;
      metricSub: string;
      weight: number;
      sharePct: number;
      colorHex: number;
      hexStr: string;
      isOtros: boolean;
      isFormatGroup: boolean;
      format?: PostFormat;
      formatBadge?: string;
      formatBadgeColor?: string;
      avgEr: number;
      avgPpi: number;
      primaryAccount: RankedAccount;
      memberAccounts: RankedAccount[];
      actorSlices: ActorPieSliceItem[];
    }

    if (pieGroupMode === 'format') {
      const getMemberWeight = (acc: RankedAccount) => {
        if (pieWeightMode === 'er') return Math.max(0.05, acc.latest_er);
        if (pieWeightMode === 'ppi') return Math.max(1, acc.latest_ppi);
        return 1;
      };

      const groupedByFmt = FORMAT_ORDER.map((fmt) => {
        const members = sorted.filter((a) => a.dominant_format === fmt);
        const avgEr =
          members.length > 0
            ? members.reduce((s, a) => s + a.latest_er, 0) / members.length
            : 0;
        const avgPpi =
          members.length > 0
            ? members.reduce((s, a) => s + a.latest_ppi, 0) / members.length
            : 0;
        const rawWeight = members.reduce((s, a) => s + getMemberWeight(a), 0);
        return { fmt, members, avgEr, avgPpi, rawWeight };
      })
        .filter((g) => g.members.length > 0)
        .sort((a, b) => b.rawWeight - a.rawWeight);

      const totalVal = groupedByFmt.reduce((sum, g) => sum + g.rawWeight, 0) || 1;
      const actorSliceById = new Map<number, ActorPieSliceItem>();

      const entries: PieGroupEntry[] = groupedByFmt.map((g) => {
        const meta = FORMAT_PIE_META[g.fmt];
        const metricSub =
          pieWeightMode === 'actors'
            ? `${g.members.length} de ${sorted.length} act.`
            : pieWeightMode === 'er'
              ? `prom ${g.avgEr.toFixed(2)}% ER`
              : `prom ${g.avgPpi.toFixed(1)} PPI`;

        const actorSlices: ActorPieSliceItem[] = g.members.map((acc) => {
          const w = getMemberWeight(acc);
          const rankColor = actorRankColorMap.get(acc.id);
          const colorHex = rankColor?.colorHex ?? ACTOR_SLICE_PALETTE[0];
          const hexStr = rankColor?.hexStr ?? '#00F0FF';
          const patternIdx = rankColor?.patternIdx ?? 0;
          const item: ActorPieSliceItem = {
            account: acc,
            weight: w,
            sharePct: (w / totalVal) * 100,
            colorHex,
            hexStr,
            patternIdx,
            format: g.fmt,
          };
          actorSliceById.set(acc.id, item);
          return item;
        });

        return {
          id: PIE_FORMAT_IDS[g.fmt],
          label: `Formato ${meta.label}`,
          metricSub,
          weight: g.rawWeight,
          sharePct: (g.rawWeight / totalVal) * 100,
          colorHex: meta.colorHex,
          hexStr: meta.hexStr,
          isOtros: false,
          isFormatGroup: true,
          format: g.fmt,
          formatBadge: `${g.members.length} ACT.`,
          formatBadgeColor: meta.hexStr,
          avgEr: g.avgEr,
          avgPpi: g.avgPpi,
          primaryAccount: g.members[0],
          memberAccounts: g.members,
          actorSlices,
        };
      });

      return { entries, totalVal, useGrouped: false, isFormatMode: true, actorSliceById, visibleCount: sorted.length };
    }

    const getVal = (acc: RankedAccount) => {
      if (pieWeightMode === 'er') return Math.max(0.05, acc.latest_er);
      if (pieWeightMode === 'ppi') return Math.max(1, acc.latest_ppi);
      return Math.max(10, acc.total_likes + acc.total_comments);
    };
    const totalVal = sorted.reduce((sum, a) => sum + getVal(a), 0) || 1;
    const useGrouped = pieGroupMode === 'grouped' && sorted.length > 8;
    const actorSliceById = new Map<number, ActorPieSliceItem>();

    const entries: PieGroupEntry[] = [];
    const directList = useGrouped ? sorted.slice(0, 7) : sorted;
    directList.forEach((acc) => {
      const w = getVal(acc);
      const rankColor = actorRankColorMap.get(acc.id);
      const colorHex = rankColor?.colorHex ?? ACTOR_SLICE_PALETTE[0];
      const hexStr = rankColor?.hexStr ?? '#00F0FF';
      const patternIdx = rankColor?.patternIdx ?? 0;
      const fmtMeta = FORMAT_PIE_META[acc.dominant_format];
      const sharePct = (w / totalVal) * 100;
      const metricSub =
        pieWeightMode === 'er'
          ? `${acc.latest_er.toFixed(2)}% ER`
          : pieWeightMode === 'ppi'
            ? `${acc.latest_ppi.toFixed(1)} PPI`
            : `${(acc.total_likes + acc.total_comments).toLocaleString('es-419')} int.`;

      actorSliceById.set(acc.id, {
        account: acc,
        weight: w,
        sharePct,
        colorHex,
        hexStr,
        patternIdx,
        format: acc.dominant_format,
      });

      entries.push({
        id: acc.id,
        label: acc.name,
        metricSub,
        weight: w,
        sharePct,
        colorHex,
        hexStr,
        isOtros: false,
        isFormatGroup: false,
        format: acc.dominant_format,
        formatBadge: acc.dominant_format,
        formatBadgeColor: fmtMeta.hexStr,
        avgEr: acc.latest_er,
        avgPpi: acc.latest_ppi,
        primaryAccount: acc,
        memberAccounts: [acc],
        actorSlices: [],
      });
    });

    if (useGrouped) {
      const rest = sorted.slice(7);
      const restWeight = rest.reduce((s, a) => s + getVal(a), 0);
      const avgEr = rest.reduce((s, a) => s + a.latest_er, 0) / Math.max(1, rest.length);
      const avgPpi = rest.reduce((s, a) => s + a.latest_ppi, 0) / Math.max(1, rest.length);
      const fmtCounts = FORMAT_ORDER.map((fmt) => ({
        fmt,
        c: rest.filter((a) => a.dominant_format === fmt).length,
      })).sort((a, b) => b.c - a.c);
      const topRestFmt = fmtCounts[0]?.fmt ?? 'Reel';
      rest.forEach((acc) => {
        const w = getVal(acc);
        const rankColor = actorRankColorMap.get(acc.id);
        actorSliceById.set(acc.id, {
          account: acc,
          weight: w,
          sharePct: (w / totalVal) * 100,
          colorHex: rankColor?.colorHex ?? 0x94a3b8,
          hexStr: rankColor?.hexStr ?? '#94A3B8',
          patternIdx: rankColor?.patternIdx ?? 0,
          format: acc.dominant_format,
        });
      });
      const metricSub =
        pieWeightMode === 'er'
          ? `prom ${avgEr.toFixed(2)}% ER`
          : pieWeightMode === 'ppi'
            ? `prom ${avgPpi.toFixed(1)} PPI`
            : `${Math.round(restWeight).toLocaleString('es-419')} int.`;
      entries.push({
        id: PIE_OTROS_ID,
        label: `Otros ${rest.length} perfiles`,
        metricSub,
        weight: restWeight,
        sharePct: (restWeight / totalVal) * 100,
        colorHex: 0x94a3b8,
        hexStr: '#94A3B8',
        isOtros: true,
        isFormatGroup: false,
        format: topRestFmt,
        formatBadge: `LÍDER ${topRestFmt.toUpperCase()}`,
        formatBadgeColor: FORMAT_PIE_META[topRestFmt].hexStr,
        avgEr,
        avgPpi,
        primaryAccount: rest[0],
        memberAccounts: rest,
        actorSlices: [],
      });
    }
    return { entries, totalVal, useGrouped, isFormatMode: false, actorSliceById, visibleCount: sorted.length };
  }, [sortedByRank, hiddenActorSet, actorRankColorMap, pieGroupMode, pieWeightMode]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    const container = containerRef.current;
    if (!mount || !container || accounts.length === 0) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.domElement.setAttribute('data-p4-webgl', 'true');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 520;
    renderer.setSize(width, height);
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070D1B');
    scene.fog = new THREE.FogExp2('#070D1B', 0.015);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const isDense = accounts.length > 14;
    const defaultCam =
      vizMode === 'staircase'
        ? isDense
          ? new THREE.Vector3(20.5, 16.5, 27.5)
          : new THREE.Vector3(16.5, 13.5, 22.5)
        : vizMode === 'pie3d'
          ? new THREE.Vector3(0, 12.4, 21.5)
          : isDense
            ? new THREE.Vector3(0, 10.8, 25.0)
            : new THREE.Vector3(0, 9.6, 20.5);

    const defaultTarget =
      vizMode === 'staircase'
        ? isDense
          ? new THREE.Vector3(0, 5.4, 0)
          : new THREE.Vector3(0, 4.2, 0)
        : vizMode === 'pie3d'
          ? new THREE.Vector3(0, 1.45, 0)
          : new THREE.Vector3(0, 3.8, 0);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    camera.position.copy(defaultCam);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.enableRotate = true;
    controls.screenSpacePanning = true;
    controls.zoomSpeed = 1.2;
    controls.panSpeed = 1.25;
    controls.rotateSpeed = 0.95;
    controls.minDistance = 2.0;
    controls.maxDistance = 95;
    controls.minPolarAngle = 0.03;
    controls.maxPolarAngle = freeOrbitRef.current ? Math.PI * 0.92 : Math.PI * 0.62;
    controls.target.copy(defaultTarget);

    // Studio 3-point lighting + central plinth warm-cyan accent fill
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.92);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
    keyLight.position.set(14, 24, 16);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00f0ff, 1.2);
    rimLight.position.set(-16, 12, -14);
    scene.add(rimLight);

    const coreAccentLight = new THREE.PointLight(0x00f0ff, 3.2, 24, 1.5);
    coreAccentLight.position.set(0, 4.2, 0);
    scene.add(coreAccentLight);

    const disposables: Array<{ dispose: () => void }> = [];

    // Ground multi-tiered architectural stage with concentric telemetry rings
    const stageGeo = new THREE.CylinderGeometry(14.0, 14.8, 0.44, 72);
    const stageMat = new THREE.MeshStandardMaterial({
      color: 0x091224,
      roughness: 0.65,
      metalness: 0.42,
    });
    const stageMesh = new THREE.Mesh(stageGeo, stageMat);
    stageMesh.position.y = -0.24;
    stageMesh.receiveShadow = true;
    scene.add(stageMesh);
    disposables.push(stageGeo, stageMat);

    const stageBezelGeo = new THREE.TorusGeometry(14.02, 0.08, 12, 96);
    stageBezelGeo.rotateX(Math.PI / 2);
    const stageBezelMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      emissive: 0x00f0ff,
      emissiveIntensity: 0.28,
      roughness: 0.25,
      metalness: 0.85,
    });
    const stageBezel = new THREE.Mesh(stageBezelGeo, stageBezelMat);
    stageBezel.position.y = -0.02;
    scene.add(stageBezel);
    disposables.push(stageBezelGeo, stageBezelMat);

    const ringRadii: Array<[number, number, number]> = [
      [5.35, 5.45, 0.26],
      [8.65, 8.75, 0.18],
      [11.9, 12.06, 0.3],
    ];
    ringRadii.forEach(([rIn, rOut, op]) => {
      const rGeo = new THREE.RingGeometry(rIn, rOut, 96);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: op,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.position.y = 0.015;
      scene.add(rMesh);
      disposables.push(rGeo, rMat);
    });

    // Subtle 12-spoke architectural compass dial lines on stage floor
    const radialPts: THREE.Vector3[] = [];
    for (let s = 0; s < 12; s++) {
      const a = (s / 12) * Math.PI * 2;
      radialPts.push(
        new THREE.Vector3(Math.cos(a) * 4.5, 0.015, Math.sin(a) * 4.5),
        new THREE.Vector3(Math.cos(a) * 12.1, 0.015, Math.sin(a) * 12.1)
      );
    }
    const radialGeo = new THREE.BufferGeometry().setFromPoints(radialPts);
    const radialMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14 });
    scene.add(new THREE.LineSegments(radialGeo, radialMat));
    disposables.push(radialGeo, radialMat);

    const stepGroups = new Map<
      number,
      {
        group: THREE.Group;
        anchor: THREE.Vector3;
        ringMesh: THREE.Mesh;
        ringMat: THREE.MeshBasicMaterial;
        trimMat: THREE.MeshStandardMaterial;
        beaconMat?: THREE.MeshBasicMaterial;
        marqueeSprite: THREE.Sprite;
        account: RankedAccount;
        angle: number;
        radius: number;
        y: number;
        baseOffset?: THREE.Vector3;
        wedgeGroup?: THREE.Group;
        piePushDir?: THREE.Vector3;
        pieTargetPop?: number;
        pieCurrentPop?: number;
        pieLabel?: string;
        pieMetricSub?: string;
        pieStemMat?: THREE.MeshStandardMaterial;
        isPieBadge?: boolean;
        isActorRimTag?: boolean;
        parentFormat?: PostFormat;
        pieColorHex?: number;
        pieHexStr?: string;
        pieSharePct?: number;
        pieFormatBadge?: string;
        pieFormatBadgeColor?: string;
      }
    >();
    const clickableMeshes: THREE.Object3D[] = [];

    const shockRingGeo = new THREE.RingGeometry(1.4, 1.85, 48);
    shockRingGeo.rotateX(-Math.PI / 2);
    disposables.push(shockRingGeo);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const total = accounts.length;
    const sortedAsc = [...accounts].sort((a, b) => b.rank - a.rank); // Base -> Summit
    const sortedDesc = [...accounts].sort((a, b) => a.rank - b.rank); // #1 -> #N

    const getMetricVal = (acc: RankedAccount) => (vizMetric === 'ER' ? acc.latest_er : acc.latest_ppi);
    const maxMetricVal = Math.max(...accounts.map(getMetricVal), vizMetric === 'ER' ? 6 : 95);
    const minMetricVal = Math.min(...accounts.map(getMetricVal), 0);

    // Plinth tracking (used in staircase mode)
    const actualBars: THREE.Mesh[] = [];
    const prevBars: THREE.Mesh[] = [];
    const actualTargets = [1, 1, 1, 1];
    const prevTargets = [1, 1, 1, 1];
    const actualLinePts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const prevLinePts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let actualLineGeo: THREE.BufferGeometry | null = null;
    let prevLineGeo: THREE.BufferGeometry | null = null;

    if (vizMode === 'staircase') {
      const spinePoints: THREE.Vector3[] = [];
      const outerRailPoints: THREE.Vector3[] = [];
      const stepShape = new THREE.Shape();
      stepShape.moveTo(-1.78, -0.75);
      stepShape.lineTo(1.78, -0.75);
      stepShape.lineTo(2.02, 0.78);
      stepShape.lineTo(-2.02, 0.78);
      stepShape.closePath();

      const stepGeo = new THREE.ExtrudeGeometry(stepShape, {
        depth: 0.36,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.06,
        bevelThickness: 0.06,
      });
      stepGeo.rotateX(Math.PI / 2);

      const underChassisGeo = new THREE.BoxGeometry(3.48, 0.16, 1.32);
      const trimGeo = new THREE.BoxGeometry(4.04, 0.12, 0.14);
      const sideRailGeo = new THREE.BoxGeometry(0.11, 0.18, 1.56);
      const collarGeo = new THREE.CylinderGeometry(0.26, 0.34, 0.18, 16);
      const stanchionUnitGeo = new THREE.CylinderGeometry(0.055, 0.075, 1, 10);
      stanchionUnitGeo.translate(0, 0.5, 0);
      const beaconGeo = new THREE.CylinderGeometry(0.45, 1.45, 3.6, 24, 1, true);
      const hitboxGeo = new THREE.BoxGeometry(4.6, 1.9, 2.5);
      disposables.push(
        stepGeo,
        underChassisGeo,
        trimGeo,
        sideRailGeo,
        collarGeo,
        stanchionUnitGeo,
        beaconGeo,
        hitboxGeo
      );

      const railAlloyMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.22,
        metalness: 0.9,
      });
      const chassisAlloyMat = new THREE.MeshStandardMaterial({
        color: 0x0b162a,
        roughness: 0.28,
        metalness: 0.85,
      });
      const stanchionMat = new THREE.MeshStandardMaterial({
        color: 0x162542,
        roughness: 0.35,
        metalness: 0.78,
      });
      disposables.push(railAlloyMat, chassisAlloyMat, stanchionMat);

      const stepScale = isDense ? 0.78 : 1.0;
      const turns = isDense ? 3.25 : 2.15;
      const spriteScaleX = isDense ? 3.55 : 4.5;
      const spriteScaleY = isDense ? 0.82 : 1.04;

      sortedAsc.forEach((acc, idx) => {
        const progress = total > 1 ? idx / (total - 1) : 1;
        const angle = progress * Math.PI * turns - Math.PI * 0.65;
        const radius = THREE.MathUtils.lerp(isDense ? 10.8 : 9.6, 2.8, progress);
        const y = 0.95 + progress * (isDense ? 11.4 : 9.2);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        spinePoints.push(new THREE.Vector3(x, y - 0.38, z));
        // Outer forward nose handrail point along radial outward arc
        const outerR = radius + 1.15 * stepScale;
        outerRailPoints.push(new THREE.Vector3(Math.cos(angle) * outerR, y + 0.16, Math.sin(angle) * outerR));

        const group = new THREE.Group();
        group.position.set(x, y, z);

        const stepBodyGroup = new THREE.Group();
        stepBodyGroup.rotation.y = -angle + Math.PI / 2;
        stepBodyGroup.scale.set(stepScale, stepScale, stepScale);

        const tierColor =
          acc.rank === 1 ? 0x00f0ff : acc.rank === 2 ? 0x10b981 : acc.rank === 3 ? 0xf59e0b : 0x38bdf8;

        // 1) Beveled slate tread deck
        const treadMat = new THREE.MeshStandardMaterial({
          color: acc.rank === 1 ? 0x102d50 : 0x111d36,
          roughness: 0.36,
          metalness: 0.48,
        });
        const treadMesh = new THREE.Mesh(stepGeo, treadMat);
        treadMesh.castShadow = !isSoftwareGl;
        treadMesh.receiveShadow = true;
        stepBodyGroup.add(treadMesh);

        // 2) Metallic under-chassis frame
        const underMesh = new THREE.Mesh(underChassisGeo, chassisAlloyMat);
        underMesh.position.set(0, -0.34, 0);
        stepBodyGroup.add(underMesh);

        // 3) Luminous front tier rail
        const trimMat = new THREE.MeshStandardMaterial({
          color: tierColor,
          emissive: tierColor,
          emissiveIntensity: acc.rank <= 3 ? 0.72 : 0.24,
          roughness: 0.18,
          metalness: 0.88,
        });
        const trimMesh = new THREE.Mesh(trimGeo, trimMat);
        trimMesh.position.set(0, 0.04, 0.8);
        stepBodyGroup.add(trimMesh);

        // 4) Brushed titanium side cheek rails
        const leftRail = new THREE.Mesh(sideRailGeo, railAlloyMat);
        leftRail.position.set(-1.92, 0.05, 0);
        const rightRail = new THREE.Mesh(sideRailGeo, railAlloyMat);
        rightRail.position.set(1.92, 0.05, 0);
        stepBodyGroup.add(leftRail, rightRail);

        // 5) Under-tread collar + grounded stanchion column down to y = 0 stage
        const collarMesh = new THREE.Mesh(collarGeo, railAlloyMat);
        collarMesh.position.set(0, -0.48, 0);
        stepBodyGroup.add(collarMesh);
        group.add(stepBodyGroup);

        const stanchionH = Math.max(0.25, y - 0.36 * stepScale);
        const stanchion = new THREE.Mesh(stanchionUnitGeo, stanchionMat);
        stanchion.position.set(0, -y, 0);
        stanchion.scale.y = stanchionH;
        group.add(stanchion);

        // Soft vertical selection spotlight cone (only visible on active selection)
        const isInitialSel = acc.id === selectedAccountRef.current;
        const beaconMat = new THREE.MeshBasicMaterial({
          color: tierColor,
          transparent: true,
          opacity: isInitialSel ? 0.13 : 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
        beaconMesh.position.y = 1.9;
        group.add(beaconMesh);

        const ringMat = new THREE.MeshBasicMaterial({
          color: acc.rank === 3 ? 0xf59e0b : 0x00f0ff,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
        ringMesh.position.y = -0.15;
        group.add(ringMesh);

        const tex = createMarqueeTexture(acc, isInitialSel);
        tex.anisotropy = maxAniso;
        const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(0, isDense ? 1.15 : 1.35, 0);
        sprite.scale.set(spriteScaleX, spriteScaleY, 1);
        group.add(sprite);

        const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
        hitbox.position.set(0, 0.65, 0);
        hitbox.layers.set(1);
        hitbox.userData.accountId = acc.id;
        group.add(hitbox);
        clickableMeshes.push(hitbox);

        scene.add(group);
        disposables.push(treadMat, trimMat, beaconMat, ringMat, tex, spriteMat, hitboxMat);

        stepGroups.set(acc.id, {
          group,
          anchor: new THREE.Vector3(x, y, z),
          ringMesh,
          ringMat,
          trimMat,
          beaconMat,
          marqueeSprite: sprite,
          account: acc,
          angle,
          radius,
          y,
        });
      });

      if (spinePoints.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(spinePoints);
        const tubeGeo = new THREE.TubeGeometry(curve, 112, 0.14, 12, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: 0x1e3a5f,
          emissive: 0x00f0ff,
          emissiveIntensity: 0.3,
          roughness: 0.25,
          metalness: 0.85,
        });
        scene.add(new THREE.Mesh(tubeGeo, tubeMat));
        disposables.push(tubeGeo, tubeMat);

        // Outer architectural helical handrail ribbon
        const railCurve = new THREE.CatmullRomCurve3(outerRailPoints);
        const outerRailGeo = new THREE.TubeGeometry(railCurve, 128, 0.045, 10, false);
        const outerRailMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x00f0ff,
          emissiveIntensity: 0.42,
          roughness: 0.2,
          metalness: 0.9,
        });
        scene.add(new THREE.Mesh(outerRailGeo, outerRailMat));
        disposables.push(outerRailGeo, outerRailMat);
      }

      // 4 perimeter framing pylons around the central base plinth
      const pylonGeo = new THREE.CylinderGeometry(0.055, 0.08, 3.6, 12);
      const pylonCapGeo = new THREE.SphereGeometry(0.11, 12, 12);
      const pylonCapMat = new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x00f0ff,
        emissiveIntensity: 0.85,
      });
      for (let p = 0; p < 4; p++) {
        const pa = (p * Math.PI) / 2 + Math.PI / 4;
        const px = Math.cos(pa) * 4.55;
        const pz = Math.sin(pa) * 4.55;
        const pylon = new THREE.Mesh(pylonGeo, railAlloyMat);
        pylon.position.set(px, 1.8, pz);
        const cap = new THREE.Mesh(pylonCapGeo, pylonCapMat);
        cap.position.set(px, 3.65, pz);
        scene.add(pylon, cap);
      }
      disposables.push(pylonGeo, pylonCapGeo, pylonCapMat);

      // Dynamic 3D Base Plinth
      const plinthGroup = new THREE.Group();
      plinthGroup.position.set(0, 0.02, 0);
      scene.add(plinthGroup);

      const plinthBaseGeo = new THREE.CylinderGeometry(4.2, 4.6, 0.36, 48);
      const plinthBaseMat = new THREE.MeshStandardMaterial({
        color: 0x0e1a33,
        roughness: 0.35,
        metalness: 0.72,
      });
      const plinthBase = new THREE.Mesh(plinthBaseGeo, plinthBaseMat);
      plinthBase.position.y = 0.18;
      plinthBase.receiveShadow = true;
      plinthGroup.add(plinthBase);
      disposables.push(plinthBaseGeo, plinthBaseMat);

      const plinthRingGeo = new THREE.RingGeometry(4.05, 4.18, 64);
      plinthRingGeo.rotateX(-Math.PI / 2);
      const plinthRingMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      });
      const plinthRing = new THREE.Mesh(plinthRingGeo, plinthRingMat);
      plinthRing.position.y = 0.37;
      plinthGroup.add(plinthRing);
      disposables.push(plinthRingGeo, plinthRingMat);

      const barGeo = new THREE.BoxGeometry(0.46, 1, 0.46);
      barGeo.translate(0, 0.5, 0);
      disposables.push(barGeo);

      const actualBarMat = new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x00f0ff,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.65,
      });
      const prevBarMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.3,
        roughness: 0.35,
        metalness: 0.6,
      });
      disposables.push(actualBarMat, prevBarMat);

      for (let w = 0; w < 4; w++) {
        const bx = (w - 1.5) * 1.65;
        const barAct = new THREE.Mesh(barGeo, actualBarMat);
        barAct.position.set(bx - 0.28, 0.38, 0.26);
        plinthGroup.add(barAct);
        actualBars.push(barAct);

        const barPrev = new THREE.Mesh(barGeo, prevBarMat);
        barPrev.position.set(bx + 0.28, 0.38, -0.26);
        plinthGroup.add(barPrev);
        prevBars.push(barPrev);

        const lblTex = createPlinthLabelTexture(`Sem ${w + 1}`, '#CBD5E1');
        const lblMat = new THREE.SpriteMaterial({ map: lblTex, transparent: true });
        const lblSprite = new THREE.Sprite(lblMat);
        lblSprite.position.set(bx, 0.52, 1.15);
        lblSprite.scale.set(1.25, 0.32, 1);
        plinthGroup.add(lblSprite);
        disposables.push(lblTex, lblMat);
      }

      actualLineGeo = new THREE.BufferGeometry().setFromPoints(actualLinePts);
      prevLineGeo = new THREE.BufferGeometry().setFromPoints(prevLinePts);
      const actualLineMat = new THREE.LineBasicMaterial({ color: 0x00f0ff });
      const prevLineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
      const actualLine = new THREE.Line(actualLineGeo, actualLineMat);
      const prevLine = new THREE.Line(prevLineGeo, prevLineMat);
      plinthGroup.add(actualLine, prevLine);
      disposables.push(actualLineGeo, prevLineGeo, actualLineMat, prevLineMat);
    } else if (vizMode === 'bars3d') {
      // 3D Column Amphitheater arranged by rank
      const gridHelper = new THREE.GridHelper(isDense ? 28 : 22, 16, 0x1e3a5f, 0x0f203d);
      gridHelper.position.y = 0.02;
      scene.add(gridHelper);
      disposables.push(gridHelper);

      const barW = isDense ? 0.72 : 1.35;
      const baseBarGeo = new THREE.BoxGeometry(barW, 1, barW);
      baseBarGeo.translate(0, 0.5, 0);
      const capGeo = new THREE.BoxGeometry(barW + 0.06, 0.14, barW + 0.06);
      const hitboxGeo = new THREE.BoxGeometry(barW + 0.5, 10, barW + 0.6);
      disposables.push(baseBarGeo, capGeo, hitboxGeo);

      const span = isDense ? 13.0 : 9.5;
      sortedDesc.forEach((acc, idx) => {
        const spread = total > 1 ? (idx / (total - 1)) * 2 - 1 : 0; // -1..+1
        const x = spread * span;
        const rowZ = isDense ? (idx % 2 === 0 ? 1.5 : -1.5) : 1.2;
        const z = -Math.cos(spread * Math.PI * 0.45) * 2.2 + rowZ;
        const val = getMetricVal(acc);
        const h = Math.max(1.2, (val / maxMetricVal) * 8.4);

        const group = new THREE.Group();
        group.position.set(x, 0, z);

        const tierColor =
          acc.rank === 1 ? 0x00f0ff : acc.rank === 2 ? 0x10b981 : acc.rank === 3 ? 0xf59e0b : 0x38bdf8;

        const barMat = new THREE.MeshStandardMaterial({
          color: acc.rank === 1 ? 0x0d3252 : 0x132444,
          roughness: 0.32,
          metalness: 0.55,
        });
        const barMesh = new THREE.Mesh(baseBarGeo, barMat);
        barMesh.scale.y = h;
        barMesh.castShadow = !isSoftwareGl;
        barMesh.receiveShadow = true;
        group.add(barMesh);

        const trimMat = new THREE.MeshStandardMaterial({
          color: tierColor,
          emissive: tierColor,
          emissiveIntensity: acc.rank <= 3 ? 0.7 : 0.28,
          roughness: 0.18,
          metalness: 0.85,
        });
        const capMesh = new THREE.Mesh(capGeo, trimMat);
        capMesh.position.y = h + 0.06;
        group.add(capMesh);

        const ringMat = new THREE.MeshBasicMaterial({
          color: tierColor,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
        ringMesh.position.y = 0.08;
        group.add(ringMesh);

        const tex = createMarqueeTexture(acc, acc.id === selectedAccountRef.current);
        tex.anisotropy = maxAniso;
        const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(0, h + (isDense ? (idx % 2 === 0 ? 0.95 : 1.75) : 1.15), 0);
        sprite.scale.set(isDense ? 2.65 : 3.8, isDense ? 0.62 : 0.88, 1);
        group.add(sprite);

        const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
        hitbox.position.set(0, h * 0.5, 0);
        hitbox.layers.set(1);
        hitbox.userData.accountId = acc.id;
        group.add(hitbox);
        clickableMeshes.push(hitbox);

        scene.add(group);
        disposables.push(barMat, trimMat, ringMat, tex, spriteMat, hitboxMat);

        stepGroups.set(acc.id, {
          group,
          anchor: new THREE.Vector3(x, h, z),
          ringMesh,
          ringMat,
          trimMat,
          marqueeSprite: sprite,
          account: acc,
          angle: Math.atan2(z, x),
          radius: Math.hypot(x, z),
          y: h,
        });
      });
    } else if (vizMode === 'lines3d') {
      // Polished 3D Trend Curves comparing Actual vs Anterior across actors
      const gridHelper = new THREE.GridHelper(isDense ? 28 : 22, 16, 0x1e3a5f, 0x0f203d);
      gridHelper.position.y = 0.02;
      scene.add(gridHelper);
      disposables.push(gridHelper);

      const nodeGeo = new THREE.SphereGeometry(0.13, 20, 20);
      const prevNodeGeo = new THREE.SphereGeometry(0.08, 14, 14);
      const pillarGeo = new THREE.CylinderGeometry(0.016, 0.016, 1, 8);
      pillarGeo.translate(0, 0.5, 0);
      const hitboxGeo = new THREE.SphereGeometry(1.15, 12, 12);
      disposables.push(nodeGeo, prevNodeGeo, pillarGeo, hitboxGeo);

      const actualCurvePts: THREE.Vector3[] = [];
      const prevCurvePts: THREE.Vector3[] = [];

      const maxPrevMetric = Math.max(
        ...accounts.map((a) => (vizMetric === 'ER' ? a.prev_er : a.prev_ppi)),
        maxMetricVal
      );

      const prevNodeMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.65,
      });
      disposables.push(prevNodeMat);

      const lineSpan = isDense ? 13.0 : 9.5;
      sortedDesc.forEach((acc, idx) => {
        const spread = total > 1 ? (idx / (total - 1)) * 2 - 1 : 0;
        const x = spread * lineSpan;
        const valAct = getMetricVal(acc);
        const valPrev = vizMetric === 'ER' ? acc.prev_er : acc.prev_ppi;
        const yAct = 1.4 + ((valAct - minMetricVal * 0.4) / Math.max(1, maxPrevMetric)) * 7.0;
        const yPrev = 1.2 + ((valPrev - minMetricVal * 0.4) / Math.max(1, maxPrevMetric)) * 7.0;

        actualCurvePts.push(new THREE.Vector3(x, yAct, 0.9));
        prevCurvePts.push(new THREE.Vector3(x, yPrev, -1.2));

        const prevDot = new THREE.Mesh(prevNodeGeo, prevNodeMat);
        prevDot.position.set(x, yPrev, -1.2);
        scene.add(prevDot);

        const group = new THREE.Group();
        group.position.set(x, 0, 0.9);

        const tierColor =
          acc.rank === 1 ? 0x00f0ff : acc.rank === 2 ? 0x10b981 : acc.rank === 3 ? 0xf59e0b : 0x38bdf8;

        const trimMat = new THREE.MeshStandardMaterial({
          color: tierColor,
          emissive: tierColor,
          emissiveIntensity: 0.58,
          roughness: 0.16,
          metalness: 0.78,
        });
        const nodeMesh = new THREE.Mesh(nodeGeo, trimMat);
        nodeMesh.position.y = yAct;
        nodeMesh.scale.setScalar(isDense ? 0.85 : 1.0);
        group.add(nodeMesh);

        const pillarMat = new THREE.MeshBasicMaterial({ color: tierColor, transparent: true, opacity: 0.22 });
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.scale.y = yAct;
        group.add(pillar);

        const ringMat = new THREE.MeshBasicMaterial({
          color: tierColor,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
        ringMesh.position.y = 0.06;
        group.add(ringMesh);

        const tex = createMarqueeTexture(acc, acc.id === selectedAccountRef.current);
        tex.anisotropy = maxAniso;
        const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(0, yAct + (isDense ? (idx % 2 === 0 ? 0.68 : 1.38) : 0.95), 0);
        sprite.scale.set(isDense ? 2.45 : 3.45, isDense ? 0.56 : 0.78, 1);
        group.add(sprite);

        const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
        hitbox.position.set(0, yAct, 0);
        hitbox.layers.set(1);
        hitbox.userData.accountId = acc.id;
        group.add(hitbox);
        clickableMeshes.push(hitbox);

        scene.add(group);
        disposables.push(trimMat, pillarMat, ringMat, tex, spriteMat, hitboxMat);

        stepGroups.set(acc.id, {
          group,
          anchor: new THREE.Vector3(x, yAct, 0.9),
          ringMesh,
          ringMat,
          trimMat,
          marqueeSprite: sprite,
          account: acc,
          angle: 0,
          radius: 9,
          y: yAct,
        });
      });

      if (actualCurvePts.length >= 2) {
        const actCurve = new THREE.CatmullRomCurve3(actualCurvePts);
        const actTubeGeo = new THREE.TubeGeometry(actCurve, 128, 0.055, 12, false);
        const actTubeMat = new THREE.MeshStandardMaterial({
          color: 0x00f0ff,
          emissive: 0x00f0ff,
          emissiveIntensity: 0.52,
          roughness: 0.22,
          metalness: 0.65,
        });
        scene.add(new THREE.Mesh(actTubeGeo, actTubeMat));
        disposables.push(actTubeGeo, actTubeMat);

        const prevCurve = new THREE.CatmullRomCurve3(prevCurvePts);
        const prevTubeGeo = new THREE.TubeGeometry(prevCurve, 128, 0.036, 10, false);
        const prevTubeMat = new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.32,
          roughness: 0.35,
          metalness: 0.55,
        });
        scene.add(new THREE.Mesh(prevTubeGeo, prevTubeMat));
        disposables.push(prevTubeGeo, prevTubeMat);
      }
    }

    let pieCenterHubSprite: THREE.Sprite | null = null;
    const pieCenterEntryMeta = new Map<number, { kicker: string; bigMetric: string; subtitle: string; accentHex: string }>();

    if (vizMode === 'pie3d') {
      // 2-Tier Sunburst / Subdivided Pie 3D:
      // Inner Ring = Format Area Allocation; Outer Ring = Hatched & Colored Actor Sub-Wedges + Staggered Actor Nameplates
      const pieEntries = pieSlicesData.entries;
      const nSlices = pieEntries.length;
      const minSweep = pieSlicesData.isFormatMode
        ? Math.min(0.14, (Math.PI * 2 * 0.14) / Math.max(1, nSlices))
        : pieSlicesData.useGrouped
          ? Math.min(0.11, (Math.PI * 2 * 0.16) / Math.max(1, nSlices))
          : Math.min(0.036, (Math.PI * 2 * 0.22) / Math.max(1, nSlices));
      const propPool = Math.max(0.1, Math.PI * 2 - minSweep * nSlices);
      const weightSum = pieEntries.reduce((s, e) => s + e.weight, 0) || 1;

      const pieR = 5.65;
      const innerPieR = 1.58;
      const midInR = 2.98;
      const midOutR = 3.12;
      const basePieY = 0.28;

      const platterGeo = new THREE.CylinderGeometry(pieR + 0.6, pieR + 0.72, 0.28, 96);
      const platterMat = new THREE.MeshStandardMaterial({
        color: 0x131d31,
        roughness: 0.42,
        metalness: 0.58,
      });
      const platterMesh = new THREE.Mesh(platterGeo, platterMat);
      platterMesh.position.y = 0.14;
      platterMesh.receiveShadow = true;
      scene.add(platterMesh);

      const platterRimGeo = new THREE.TorusGeometry(pieR + 1.08, 0.088, 18, 128);
      platterRimGeo.rotateX(Math.PI / 2);
      const platterRimMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.48,
        roughness: 0.2,
        metalness: 0.72,
      });
      const platterRim = new THREE.Mesh(platterRimGeo, platterRimMat);
      platterRim.position.y = 0.21;
      scene.add(platterRim);

      const innerCollarGeo = new THREE.TorusGeometry(innerPieR - 0.05, 0.036, 12, 64);
      innerCollarGeo.rotateX(Math.PI / 2);
      const innerCollarMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        roughness: 0.28,
        metalness: 0.8,
      });
      const innerCollar = new THREE.Mesh(innerCollarGeo, innerCollarMat);
      innerCollar.position.y = basePieY + 0.04;
      scene.add(innerCollar);

      // Center Telemetry Hub Disc + Floating HUD Sprite
      const hubBaseGeo = new THREE.CylinderGeometry(innerPieR - 0.14, innerPieR - 0.1, 0.22, 64);
      const hubBaseMat = new THREE.MeshStandardMaterial({
        color: 0x091326,
        roughness: 0.35,
        metalness: 0.75,
      });
      const hubBase = new THREE.Mesh(hubBaseGeo, hubBaseMat);
      hubBase.position.y = basePieY + 0.11;
      scene.add(hubBase);

      const activeSelectedAcc = accounts.find((a) => a.id === selectedAccountRef.current);
      const initHubActor =
        pieSlicesData.isFormatMode && activeSelectedAcc
          ? pieSlicesData.actorSliceById.get(activeSelectedAcc.id)
          : undefined;
      const firstEntry = pieEntries[0];

      const initHubTex = pieEntries.length === 0
        ? createPieCenterHubTexture('SIN DATOS', '0%', 'Activa actores', '#64748B')
        : initHubActor
          ? createPieCenterHubTexture(
              `${initHubActor.format.toUpperCase()} · #${initHubActor.account.rank}`,
              `${initHubActor.sharePct.toFixed(1).replace('.', ',')}%`,
              initHubActor.account.handle,
              initHubActor.hexStr
            )
          : createPieCenterHubTexture(
              firstEntry ? firstEntry.label.toUpperCase() : 'MUESTRA',
              firstEntry ? `${firstEntry.sharePct.toFixed(1).replace('.', ',')}%` : '100%',
              firstEntry ? firstEntry.metricSub : `${accounts.length} actores`,
              firstEntry ? firstEntry.hexStr : '#00F0FF'
            );
      initHubTex.anisotropy = maxAniso;
      const hubSpriteMat = new THREE.SpriteMaterial({ map: initHubTex, transparent: true, depthTest: false });
      pieCenterHubSprite = new THREE.Sprite(hubSpriteMat);
      pieCenterHubSprite.position.set(0, basePieY + 1.05, 0);
      pieCenterHubSprite.scale.set(2.4, 2.4, 1);
      scene.add(pieCenterHubSprite);

      disposables.push(
        platterGeo,
        platterMat,
        platterRimGeo,
        platterRimMat,
        innerCollarGeo,
        innerCollarMat,
        hubBaseGeo,
        hubBaseMat,
        initHubTex,
        hubSpriteMat
      );

      const pinHeadGeo = new THREE.CylinderGeometry(0.068, 0.085, 0.036, 16);
      const pinStemUnitGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 10);
      pinStemUnitGeo.translate(0, 0.5, 0);
      disposables.push(pinHeadGeo, pinStemUnitGeo);

      if (pieSlicesData.isFormatMode) {
        const dividerRingGeo = new THREE.TorusGeometry((midInR + midOutR) * 0.5, 0.025, 10, 128);
        dividerRingGeo.rotateX(Math.PI / 2);
        const dividerRingMat = new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.25,
          roughness: 0.35,
          metalness: 0.85,
        });
        const dividerRing = new THREE.Mesh(dividerRingGeo, dividerRingMat);
        dividerRing.position.y = basePieY + 0.16;
        scene.add(dividerRing);
        disposables.push(dividerRingGeo, dividerRingMat);
      }

      let cursorAngle = Math.PI * 0.5;
      const formatInnerStemHeights = [1.85, 2.55, 2.0, 2.65];
      const groupedStemHeights = [1.25, 2.35, 3.45, 1.55, 2.65, 3.75, 1.85, 1.35];
      const groupedPinRadii = [3.15, 4.45, 3.15, 4.45, 3.15, 4.45, 3.15, 3.85];

      const isSelectedInOtros =
        pieSlicesData.useGrouped &&
        (pieOtrosRef.current || pieEntries.find((e) => e.isOtros)?.memberAccounts.some((m) => m.id === selectedAccountRef.current));

      let globalActorTagIdx = 0;

      pieEntries.forEach((entry, idx) => {
        const sweep = minSweep + (entry.weight / weightSum) * propPool;
        const areaGap = pieSlicesData.isFormatMode ? Math.min(0.048, sweep * 0.06) : Math.min(0.022, sweep * 0.08);
        const startA = cursorAngle + areaGap * 0.5;
        const endA = cursorAngle + sweep - areaGap * 0.5;
        const midA = (startA + endA) * 0.5;
        cursorAngle += sweep;

        if (pieSlicesData.isFormatMode) {
          // 1) Inner Format Area Sector (assigns the proportional angular territory for each format)
          const innerSliceH = 1.48;
          const innerSliceGeo = createPieWedgeGeometry(innerPieR, midInR, startA, endA, innerSliceH, 0.05);
          const isFmtSelected = selectedPieFormat
            ? entry.format === selectedPieFormat
            : activeSelectedAcc?.dominant_format === entry.format;

          const innerMat = new THREE.MeshPhysicalMaterial({
            color: entry.colorHex,
            emissive: entry.colorHex,
            emissiveIntensity: isFmtSelected ? 0.34 : 0.1,
            roughness: 0.22,
            metalness: 0.24,
            clearcoat: 0.8,
            clearcoatRoughness: 0.14,
            reflectivity: 0.88,
          });

          const fmtGroup = new THREE.Group();
          const fmtWedgeGroup = new THREE.Group();
          const fmtPushDir = new THREE.Vector3(Math.cos(midA), 0, -Math.sin(midA));
          const initFmtPop = selectedPieFormat && entry.format === selectedPieFormat ? 0.34 : 0;
          fmtWedgeGroup.position.copy(fmtPushDir).multiplyScalar(initFmtPop);
          fmtWedgeGroup.position.y = initFmtPop > 0 ? 0.14 : 0;

          const innerMesh = new THREE.Mesh(innerSliceGeo, innerMat);
          innerMesh.position.y = basePieY;
          innerMesh.castShadow = !isSoftwareGl;
          innerMesh.receiveShadow = true;
          innerMesh.layers.enable(1);
          innerMesh.userData.accountId = entry.id;
          clickableMeshes.push(innerMesh);
          fmtWedgeGroup.add(innerMesh);

          const pinR = (innerPieR + midInR) * 0.5;
          const stemH = formatInnerStemHeights[idx % formatInnerStemHeights.length];
          const pinX = Math.cos(midA) * pinR;
          const pinZ = -Math.sin(midA) * pinR;
          const sliceTopY = basePieY + innerSliceH;

          const ringMat = new THREE.MeshBasicMaterial({
            color: entry.colorHex,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
          ringMesh.position.set(pinX, basePieY + 0.04, pinZ);
          fmtWedgeGroup.add(ringMesh);

          const stemMat = new THREE.MeshStandardMaterial({
            color: isFmtSelected ? 0x38bdf8 : 0xcbd5e1,
            emissive: isFmtSelected ? entry.colorHex : 0x64748b,
            emissiveIntensity: isFmtSelected ? 0.6 : 0.2,
            roughness: 0.22,
            metalness: 0.78,
          });
          const footMesh = new THREE.Mesh(pinHeadGeo, stemMat);
          footMesh.position.set(pinX, sliceTopY + 0.01, pinZ);
          fmtWedgeGroup.add(footMesh);

          const stemMesh = new THREE.Mesh(pinStemUnitGeo, stemMat);
          stemMesh.position.set(pinX, sliceTopY, pinZ);
          stemMesh.scale.y = stemH;
          stemMesh.layers.enable(1);
          stemMesh.userData.accountId = entry.id;
          clickableMeshes.push(stemMesh);
          fmtWedgeGroup.add(stemMesh);

          const fmtTex = createPieBadgeTexture(
            entry.label,
            entry.metricSub,
            entry.sharePct,
            entry.colorHex,
            Boolean(isFmtSelected),
            false,
            entry.formatBadge,
            entry.formatBadgeColor
          );
          fmtTex.anisotropy = maxAniso;
          const fmtSpriteMat = new THREE.SpriteMaterial({ map: fmtTex, transparent: true, depthTest: true });
          const fmtSprite = new THREE.Sprite(fmtSpriteMat);
          fmtSprite.position.set(pinX, sliceTopY + stemH + 0.34, pinZ);
          fmtSprite.scale.set(2.38, 0.62, 1);
          fmtSprite.layers.enable(1);
          fmtSprite.userData.accountId = entry.id;
          clickableMeshes.push(fmtSprite);
          fmtWedgeGroup.add(fmtSprite);

          fmtGroup.add(fmtWedgeGroup);
          scene.add(fmtGroup);
          disposables.push(innerSliceGeo, innerMat, ringMat, stemMat, fmtTex, fmtSpriteMat);

          pieCenterEntryMeta.set(entry.id, {
            kicker: entry.label.toUpperCase(),
            bigMetric: `${entry.sharePct.toFixed(1).replace('.', ',')}%`,
            subtitle: `${entry.metricSub} · prom ${entry.avgEr.toFixed(2)}%`,
            accentHex: entry.hexStr,
          });

          stepGroups.set(entry.id, {
            group: fmtGroup,
            wedgeGroup: fmtWedgeGroup,
            anchor: new THREE.Vector3(pinX, sliceTopY + 0.15, pinZ),
            ringMesh,
            ringMat,
            trimMat: innerMat,
            marqueeSprite: fmtSprite,
            account: entry.primaryAccount,
            angle: midA,
            radius: pinR,
            y: sliceTopY,
            piePushDir: fmtPushDir,
            pieTargetPop: initFmtPop,
            pieCurrentPop: initFmtPop,
            pieLabel: entry.label,
            pieMetricSub: entry.metricSub,
            pieStemMat: stemMat,
            isPieBadge: true,
            pieColorHex: entry.colorHex,
            pieSharePct: entry.sharePct,
            pieFormatBadge: entry.formatBadge,
            pieFormatBadgeColor: entry.formatBadgeColor,
          });

          // 2) Outer Subdivided Hatched & Multi-Colored Actor Wedges inside this Format Area's angular span
          const areaSpan = Math.max(0.05, endA - startA);
          const actorWeightSum = entry.actorSlices.reduce((s, a) => s + a.weight, 0) || 1;
          let actorCursorA = startA;

          entry.actorSlices.forEach((aSlice, aIdx) => {
            const aSweep = (aSlice.weight / actorWeightSum) * areaSpan;
            const aGap = Math.min(0.016, aSweep * 0.11);
            const aStart = actorCursorA + aGap * 0.5;
            const aEnd = actorCursorA + aSweep - aGap * 0.5;
            const aMid = (aStart + aEnd) * 0.5;
            actorCursorA += aSweep;

            const acc = aSlice.account;
            const actorH = Math.max(1.42, 1.88 - Math.min(18, acc.rank - 1) * 0.022);
            const actorGeo = createPieWedgeGeometry(midOutR, pieR, aStart, aEnd, actorH, 0.048);

            const hatchTex = createSliceHatchTexture(aSlice.colorHex, aSlice.patternIdx);
            hatchTex.anisotropy = maxAniso;

            const isAccSel = acc.id === selectedAccountRef.current && !selectedPieFormat;
            const isInSelFmt = Boolean(selectedPieFormat && entry.format === selectedPieFormat);

            const actorMat = new THREE.MeshPhysicalMaterial({
              color: 0xffffff,
              map: hatchTex,
              emissive: aSlice.colorHex,
              emissiveIntensity: isAccSel ? 0.32 : isInSelFmt ? 0.16 : 0.06,
              roughness: 0.28,
              metalness: 0.18,
              clearcoat: 0.72,
              clearcoatRoughness: 0.16,
              reflectivity: 0.85,
            });

            const actorGroup = new THREE.Group();
            const actorWedgeGroup = new THREE.Group();
            const aPushDir = new THREE.Vector3(Math.cos(aMid), 0, -Math.sin(aMid));
            const initAPop = isAccSel ? 0.54 : isInSelFmt ? 0.24 : 0;
            actorWedgeGroup.position.copy(aPushDir).multiplyScalar(initAPop);
            actorWedgeGroup.position.y = (initAPop / 0.56) * 0.24;

            const actorMesh = new THREE.Mesh(actorGeo, actorMat);
            actorMesh.position.y = basePieY;
            actorMesh.castShadow = !isSoftwareGl;
            actorMesh.receiveShadow = true;
            actorMesh.layers.enable(1);
            actorMesh.userData.accountId = acc.id;
            clickableMeshes.push(actorMesh);
            actorWedgeGroup.add(actorMesh);

            const wedgePinR = 4.65 + (aIdx % 2) * 0.42;
            const wedgePinX = Math.cos(aMid) * wedgePinR;
            const wedgePinZ = -Math.sin(aMid) * wedgePinR;
            const actorTopY = basePieY + actorH;

            const actorRingMat = new THREE.MeshBasicMaterial({
              color: aSlice.colorHex,
              transparent: true,
              opacity: 0,
              side: THREE.DoubleSide,
              depthWrite: false,
            });
            const actorRingMesh = new THREE.Mesh(shockRingGeo, actorRingMat);
            actorRingMesh.position.set(wedgePinX, basePieY + 0.04, wedgePinZ);
            actorWedgeGroup.add(actorRingMesh);

            const actorFootMat = new THREE.MeshStandardMaterial({
              color: isAccSel ? 0x00f0ff : aSlice.colorHex,
              emissive: aSlice.colorHex,
              emissiveIntensity: isAccSel ? 0.7 : 0.28,
              roughness: 0.25,
              metalness: 0.7,
            });
            const actorFoot = new THREE.Mesh(pinHeadGeo, actorFootMat);
            actorFoot.position.set(wedgePinX, actorTopY + 0.01, wedgePinZ);
            actorWedgeGroup.add(actorFoot);

            // Staggered outer rim tag placement on 3 radial/vertical tiers so all actors remain readable
            const tier = globalActorTagIdx % 3;
            globalActorTagIdx += 1;
            const rimTagR = tier === 0 ? 6.28 : tier === 1 ? 7.38 : 8.48;
            const rimTagY = tier === 0 ? 1.78 : tier === 1 ? 2.55 : 3.34;
            const tagX = Math.cos(aMid) * rimTagR;
            const tagZ = -Math.sin(aMid) * rimTagR;

            const leaderPts = [
              new THREE.Vector3(wedgePinX, actorTopY + 0.02, wedgePinZ),
              new THREE.Vector3(Math.cos(aMid) * (pieR + 0.22), actorTopY + 0.24, -Math.sin(aMid) * (pieR + 0.22)),
              new THREE.Vector3(tagX, rimTagY - 0.16, tagZ),
            ];
            const leaderGeo = new THREE.BufferGeometry().setFromPoints(leaderPts);
            const leaderMat = new THREE.LineBasicMaterial({
              color: aSlice.colorHex,
              transparent: true,
              opacity: isAccSel ? 0.95 : 0.62,
            });
            const leaderLine = new THREE.Line(leaderGeo, leaderMat);
            actorWedgeGroup.add(leaderLine);

            const tagTex = createActorRimTagTexture(
              acc.rank,
              acc.handle,
              aSlice.sharePct,
              aSlice.hexStr,
              isAccSel,
              isInSelFmt
            );
            tagTex.anisotropy = maxAniso;
            const tagMat = new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: true });
            const tagSprite = new THREE.Sprite(tagMat);
            tagSprite.position.set(tagX, rimTagY, tagZ);
            tagSprite.scale.set(1.62, 0.36, 1);
            tagSprite.layers.enable(1);
            tagSprite.userData.accountId = acc.id;
            clickableMeshes.push(tagSprite);
            actorWedgeGroup.add(tagSprite);

            actorGroup.add(actorWedgeGroup);
            scene.add(actorGroup);
            disposables.push(
              actorGeo,
              hatchTex,
              actorMat,
              actorRingMat,
              actorFootMat,
              leaderGeo,
              leaderMat,
              tagTex,
              tagMat
            );

            pieCenterEntryMeta.set(acc.id, {
              kicker: `${aSlice.format.toUpperCase()} · #${acc.rank}`,
              bigMetric: `${aSlice.sharePct.toFixed(1).replace('.', ',')}%`,
              subtitle: `${acc.handle} · ${acc.latest_er.toFixed(2)}% ER`,
              accentHex: aSlice.hexStr,
            });

            stepGroups.set(acc.id, {
              group: actorGroup,
              wedgeGroup: actorWedgeGroup,
              anchor: new THREE.Vector3(wedgePinX, actorTopY + 0.15, wedgePinZ),
              ringMesh: actorRingMesh,
              ringMat: actorRingMat,
              trimMat: actorMat,
              marqueeSprite: tagSprite,
              account: acc,
              angle: aMid,
              radius: wedgePinR,
              y: actorTopY,
              piePushDir: aPushDir,
              pieTargetPop: initAPop,
              pieCurrentPop: initAPop,
              pieLabel: acc.handle,
              pieMetricSub: `${acc.latest_er.toFixed(2)}% ER`,
              pieStemMat: actorFootMat,
              isPieBadge: true,
              isActorRimTag: true,
              parentFormat: aSlice.format,
              pieColorHex: aSlice.colorHex,
              pieHexStr: aSlice.hexStr,
              pieSharePct: aSlice.sharePct,
            });
          });
          return;
        }

        const sliceH = entry.isOtros
          ? 1.44
          : idx === 0
            ? 1.96
            : idx === 1
              ? 1.72
              : Math.max(1.38, 1.66 - idx * 0.032);

        const sliceGeo = createPieWedgeGeometry(innerPieR, pieR, startA, endA, sliceH, 0.065);
        const isSel = entry.isOtros ? Boolean(isSelectedInOtros) : entry.id === selectedAccountRef.current;

        const hatchTex = createSliceHatchTexture(entry.colorHex, idx % 6);
        hatchTex.anisotropy = maxAniso;

        const trimMat = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          map: hatchTex,
          emissive: entry.colorHex,
          emissiveIntensity: isSel ? 0.34 : 0.08,
          roughness: 0.25,
          metalness: 0.2,
          clearcoat: 0.76,
          clearcoatRoughness: 0.14,
          reflectivity: 0.88,
        });

        const group = new THREE.Group();
        const wedgeGroup = new THREE.Group();
        const pushDir = new THREE.Vector3(Math.cos(midA), 0, -Math.sin(midA));
        const initPop = isSel ? 0.54 : 0;
        wedgeGroup.position.copy(pushDir).multiplyScalar(initPop);
        wedgeGroup.position.y = isSel ? 0.24 : 0;

        const sliceMesh = new THREE.Mesh(sliceGeo, trimMat);
        sliceMesh.position.y = basePieY;
        sliceMesh.castShadow = !isSoftwareGl;
        sliceMesh.receiveShadow = true;
        sliceMesh.layers.enable(1);
        sliceMesh.userData.accountId = entry.id;
        clickableMeshes.push(sliceMesh);
        wedgeGroup.add(sliceMesh);

        const pinR = pieSlicesData.useGrouped
          ? groupedPinRadii[idx % groupedPinRadii.length]
          : [2.75, 3.85, 4.85][idx % 3];
        const stemH = pieSlicesData.useGrouped
          ? groupedStemHeights[idx % groupedStemHeights.length]
          : 1.0 + (idx % 4) * 0.78;

        const pinX = Math.cos(midA) * pinR;
        const pinZ = -Math.sin(midA) * pinR;
        const sliceTopY = basePieY + sliceH;

        const ringMat = new THREE.MeshBasicMaterial({
          color: entry.colorHex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
        ringMesh.position.set(pinX, basePieY + 0.04, pinZ);
        wedgeGroup.add(ringMesh);

        const stemMat = new THREE.MeshStandardMaterial({
          color: isSel ? 0x38bdf8 : 0xcbd5e1,
          emissive: isSel ? 0x00f0ff : 0x64748b,
          emissiveIntensity: isSel ? 0.65 : 0.18,
          roughness: 0.22,
          metalness: 0.78,
        });
        const footMesh = new THREE.Mesh(pinHeadGeo, stemMat);
        footMesh.position.set(pinX, sliceTopY + 0.01, pinZ);
        wedgeGroup.add(footMesh);

        const stemMesh = new THREE.Mesh(pinStemUnitGeo, stemMat);
        stemMesh.position.set(pinX, sliceTopY, pinZ);
        stemMesh.scale.y = stemH;
        stemMesh.layers.enable(1);
        stemMesh.userData.accountId = entry.id;
        clickableMeshes.push(stemMesh);
        wedgeGroup.add(stemMesh);

        const tex = createPieBadgeTexture(
          entry.label,
          entry.metricSub,
          entry.sharePct,
          entry.colorHex,
          isSel,
          false,
          entry.formatBadge,
          entry.formatBadgeColor
        );
        tex.anisotropy = maxAniso;
        const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
        const sprite = new THREE.Sprite(spriteMat);
        const cardScaleX = pieSlicesData.useGrouped ? 2.58 : 2.02;
        const cardScaleY = pieSlicesData.useGrouped ? 0.65 : 0.5;
        sprite.position.set(pinX, sliceTopY + stemH + cardScaleY * 0.44, pinZ);
        sprite.scale.set(cardScaleX, cardScaleY, 1);
        sprite.layers.enable(1);
        sprite.userData.accountId = entry.id;
        clickableMeshes.push(sprite);
        wedgeGroup.add(sprite);

        group.add(wedgeGroup);
        scene.add(group);
        disposables.push(sliceGeo, hatchTex, trimMat, ringMat, stemMat, tex, spriteMat);

        pieCenterEntryMeta.set(entry.id, {
          kicker: entry.formatBadge
            ? `${entry.formatBadge.toUpperCase()} · #${entry.primaryAccount.rank}`
            : entry.label.toUpperCase(),
          bigMetric: `${entry.sharePct.toFixed(1).replace('.', ',')}%`,
          subtitle: entry.label,
          accentHex: entry.hexStr,
        });

        stepGroups.set(entry.id, {
          group,
          wedgeGroup,
          anchor: new THREE.Vector3(pinX, sliceTopY + 0.15, pinZ),
          ringMesh,
          ringMat,
          trimMat,
          marqueeSprite: sprite,
          account: entry.primaryAccount,
          angle: midA,
          radius: pinR,
          y: sliceTopY,
          piePushDir: pushDir,
          pieTargetPop: initPop,
          pieCurrentPop: initPop,
          pieLabel: entry.label,
          pieMetricSub: entry.metricSub,
          pieStemMat: stemMat,
          isPieBadge: true,
          pieColorHex: entry.colorHex,
          pieSharePct: entry.sharePct,
          pieFormatBadge: entry.formatBadge,
          pieFormatBadgeColor: entry.formatBadgeColor,
        });
      });
    }

    const updatePlinthData = (acc: RankedAccount | undefined) => {
      if (!acc || vizMode !== 'staircase') return;
      const series = acc.weekly_series;
      const maxEr = Math.max(...series.flatMap((s) => [s.actual_er, s.anterior_er]), 5);
      series.forEach((s, i) => {
        actualTargets[i] = Math.max(0.35, (s.actual_er / maxEr) * 3.1);
        prevTargets[i] = Math.max(0.35, (s.anterior_er / maxEr) * 3.1);
      });
    };
    updatePlinthData(accounts.find((a) => a.id === activeAccountRef.current) ?? accounts[0]);

    let cameraAnimating = false;
    let rippleTime = 0;
    let rippleAccountId = selectedAccountRef.current;

    const triggerCameraPreset = (preset: 'overview' | 'summit' | 'plinth') => {
      if (preset === 'overview') {
        _targetCamPos.copy(defaultCam);
        _targetLookAt.copy(defaultTarget);
      } else if (preset === 'summit') {
        const leader = accounts[0];
        const info = leader ? stepGroups.get(leader.id) : null;
        if (info) {
          _targetCamPos.set(info.anchor.x + 5.5, Math.max(4.5, info.anchor.y + 4.2), info.anchor.z + 7.5);
          _targetLookAt.copy(info.anchor).add(new THREE.Vector3(0, 0.3, 0));
        }
      } else {
        if (vizMode === 'staircase') {
          _targetCamPos.set(0, 4.5, 11.2);
          _targetLookAt.set(0, 1.4, 0);
        } else if (vizMode === 'pie3d') {
          _targetCamPos.set(0, 4.4, 15.4);
          _targetLookAt.set(0, 1.15, 0);
        } else {
          _targetCamPos.set(0, 6.2, 20.5);
          _targetLookAt.set(0, 2.8, 0);
        }
      }
      cameraAnimating = true;
      requestRender();
    };

    const focusAccount = (id: number, triggerFlash: boolean) => {
      let targetId = id;
      if (!stepGroups.has(id) && vizMode === 'pie3d') {
        const accMatch = accounts.find((a) => a.id === id);
        const fmtId = accMatch ? PIE_FORMAT_IDS[accMatch.dominant_format] : undefined;
        if (fmtId !== undefined && stepGroups.has(fmtId)) {
          targetId = fmtId;
        } else if (stepGroups.has(PIE_OTROS_ID)) {
          targetId = PIE_OTROS_ID;
        }
      }
      const info = stepGroups.get(targetId);
      if (!info) return;

      const selectedFmtMatch = FORMAT_BY_PIE_ID[targetId] ?? null;
      const targetParentFmt = info.parentFormat ?? selectedFmtMatch;

      stepGroups.forEach((sInfo, stepId) => {
        const isDirectSel = stepId === targetId;
        const isFmtGroupEntry = Boolean(FORMAT_BY_PIE_ID[stepId]);
        const isMemberOfFocusedFmt =
          Boolean(selectedFmtMatch) && Boolean(sInfo.isActorRimTag) && sInfo.parentFormat === selectedFmtMatch;
        const isParentFmtOfSelectedActor =
          !selectedFmtMatch && Boolean(isFmtGroupEntry) && FORMAT_BY_PIE_ID[stepId] === targetParentFmt;

        const isSel = isDirectSel || isParentFmtOfSelectedActor;
        const oldMap = sInfo.marqueeSprite.material.map;
        const newTex = sInfo.isActorRimTag
          ? createActorRimTagTexture(
              sInfo.account.rank,
              sInfo.account.handle,
              sInfo.pieSharePct ?? 0,
              sInfo.pieHexStr ?? '#00F0FF',
              isDirectSel,
              isMemberOfFocusedFmt
            )
          : sInfo.isPieBadge
            ? createPieBadgeTexture(
                sInfo.pieLabel ?? sInfo.account.name,
                sInfo.pieMetricSub ?? '',
                sInfo.pieSharePct ?? 0,
                sInfo.pieColorHex ?? 0x38bdf8,
                isSel,
                false,
                sInfo.pieFormatBadge,
                sInfo.pieFormatBadgeColor
              )
            : createMarqueeTexture(sInfo.account, isDirectSel);
        newTex.anisotropy = maxAniso;
        sInfo.marqueeSprite.material.map = newTex;
        sInfo.marqueeSprite.material.needsUpdate = true;
        oldMap?.dispose();

        if (vizMode === 'pie3d' && sInfo.piePushDir) {
          if (pieSlicesData.isFormatMode) {
            if (isDirectSel) {
              sInfo.pieTargetPop = sInfo.isActorRimTag ? 0.56 : 0.34;
            } else if (isMemberOfFocusedFmt) {
              sInfo.pieTargetPop = 0.24;
            } else {
              sInfo.pieTargetPop = 0;
            }
            sInfo.trimMat.emissiveIntensity = isDirectSel
              ? 0.36
              : isMemberOfFocusedFmt || isParentFmtOfSelectedActor
                ? 0.2
                : 0.08;
          } else {
            sInfo.pieTargetPop = isDirectSel ? 0.56 : 0;
            sInfo.trimMat.emissiveIntensity = isDirectSel ? 0.36 : 0.08;
          }
          if (sInfo.pieStemMat) {
            sInfo.pieStemMat.color.setHex(isDirectSel ? 0x00f0ff : sInfo.pieColorHex ?? 0xcbd5e1);
            sInfo.pieStemMat.emissive.setHex(isDirectSel ? 0x00f0ff : sInfo.pieColorHex ?? 0x64748b);
            sInfo.pieStemMat.emissiveIntensity = isDirectSel ? 0.72 : 0.24;
          }
        } else {
          sInfo.trimMat.emissiveIntensity = isDirectSel ? 1.15 : sInfo.account.rank <= 3 ? 0.65 : 0.22;
          if (sInfo.beaconMat) {
            sInfo.beaconMat.opacity = isDirectSel ? 0.14 : 0;
          }
        }
      });

      if (vizMode === 'pie3d' && pieCenterHubSprite) {
        const hubMeta = pieCenterEntryMeta.get(targetId);
        if (hubMeta) {
          const oldHubMap = pieCenterHubSprite.material.map;
          const nextHubTex = createPieCenterHubTexture(
            hubMeta.kicker,
            hubMeta.bigMetric,
            hubMeta.subtitle,
            hubMeta.accentHex
          );
          nextHubTex.anisotropy = maxAniso;
          pieCenterHubSprite.material.map = nextHubTex;
          pieCenterHubSprite.material.needsUpdate = true;
          oldHubMap?.dispose();
        }
      }

      if (triggerFlash) {
        rippleAccountId = targetId;
        rippleTime = 1.0;
        if (!freeOrbitRef.current) {
          if (vizMode === 'staircase') {
            const dirAngle = info.angle + 0.35;
            const camDist = Math.max(12.5, info.radius + 7.5);
            _targetCamPos.set(
              Math.cos(dirAngle) * camDist,
              Math.max(4.5, info.anchor.y + 3.6),
              Math.sin(dirAngle) * camDist
            );
            _targetLookAt.set(info.anchor.x * 0.45, info.anchor.y * 0.72 + 1.0, info.anchor.z * 0.45);
          } else if (vizMode === 'pie3d') {
            _targetCamPos.set(info.anchor.x * 0.42, 7.8, info.anchor.z * 0.28 + 14.8);
            _targetLookAt.set(info.anchor.x * 0.18, 1.35, info.anchor.z * 0.18);
          } else {
            _targetCamPos.set(info.anchor.x * 0.75 + 2.5, Math.max(6.2, info.anchor.y + 3.2), 18.5);
            _targetLookAt.set(info.anchor.x * 0.6, Math.max(2.0, info.anchor.y * 0.55), info.anchor.z * 0.4);
          }
          cameraAnimating = true;
        }
      }
      requestRender();
    };

    controls.addEventListener('start', () => {
      cameraAnimating = false;
    });

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let inFrameUpdate = false;
    let disposed = false;
    let lastTime = performance.now();
    let lastProj: { x: number; y: number; visible: boolean } | null | undefined = undefined;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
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

    function emitSelectedStepProjection() {
      const info = stepGroups.get(selectedAccountRef.current);
      if (!info || !container) {
        if (lastProj !== null) {
          lastProj = null;
          callbacksRef.current.onStepScreenPos(null);
        }
        return;
      }
      _vec3.copy(info.anchor).add(info.group.position);
      if (info.wedgeGroup) {
        _vec3.add(info.wedgeGroup.position);
      }
      if (vizMode === 'staircase') {
        _vec3.copy(info.anchor);
        _vec3.y += 0.35;
      }
      _vec3.project(camera);
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const visible = _vec3.z >= -1 && _vec3.z <= 1;
      const x = Math.round((((_vec3.x + 1) / 2) * cw) * 2) / 2;
      const y = Math.round(((-(_vec3.y - 1) / 2) * ch) * 2) / 2;
      if (
        lastProj &&
        lastProj.visible === visible &&
        Math.abs(lastProj.x - x) < 0.5 &&
        Math.abs(lastProj.y - y) < 0.5
      ) {
        return;
      }
      const nextProj = { x, y, visible };
      lastProj = nextProj;
      callbacksRef.current.onStepScreenPos(nextProj);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.08, (now - lastTime) / 1000);
        lastTime = now;

        let needsMoreFrames = false;

        if (cameraAnimating) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 4.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 4.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 4.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 4.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 4.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 4.5, dt);

          if (camera.position.distanceTo(_targetCamPos) < 0.08 && controls.target.distanceTo(_targetLookAt) < 0.08) {
            cameraAnimating = false;
          } else {
            needsMoreFrames = true;
          }
        }

        if (vizMode === 'staircase' && actualLineGeo && prevLineGeo) {
          for (let i = 0; i < 4; i++) {
            const actB = actualBars[i];
            const prevB = prevBars[i];
            const nextAct = THREE.MathUtils.damp(actB.scale.y, actualTargets[i], 7, dt);
            const nextPrev = THREE.MathUtils.damp(prevB.scale.y, prevTargets[i], 7, dt);
            if (Math.abs(nextAct - actualTargets[i]) > 0.01 || Math.abs(nextPrev - prevTargets[i]) > 0.01) {
              needsMoreFrames = true;
            }
            actB.scale.y = nextAct;
            prevB.scale.y = nextPrev;
            actualLinePts[i].set(actB.position.x, 0.42 + nextAct, actB.position.z);
            prevLinePts[i].set(prevB.position.x, 0.42 + nextPrev, prevB.position.z);
          }
          actualLineGeo.setFromPoints(actualLinePts);
          prevLineGeo.setFromPoints(prevLinePts);
        }

        if (vizMode === 'pie3d') {
          stepGroups.forEach((sInfo) => {
            if (!sInfo.wedgeGroup || !sInfo.piePushDir) return;
            const targetPop = sInfo.pieTargetPop ?? 0;
            const currentPop = sInfo.pieCurrentPop ?? 0;
            const nextPop = isSoftwareGl ? targetPop : THREE.MathUtils.damp(currentPop, targetPop, 9, dt);
            if (Math.abs(nextPop - targetPop) > 0.005) {
              needsMoreFrames = true;
            }
            sInfo.pieCurrentPop = nextPop;
            sInfo.wedgeGroup.position.copy(sInfo.piePushDir).multiplyScalar(nextPop);
            sInfo.wedgeGroup.position.y = (nextPop / 0.56) * 0.24;
          });
        }

        if (rippleTime > 0) {
          rippleTime = Math.max(0, rippleTime - dt * 1.15);
          const info = stepGroups.get(rippleAccountId);
          if (info) {
            const p = 1 - rippleTime;
            const scale = 1 + p * 1.65;
            info.ringMesh.scale.set(scale, scale, 1);
            info.ringMat.opacity = Math.sin(rippleTime * Math.PI) * 0.85;
          }
          if (rippleTime > 0) needsMoreFrames = true;
        }

        if (controls.autoRotate && !isSoftwareGl) {
          needsMoreFrames = true;
        }

        inFrameUpdate = true;
        const controlsMoved = controls.update();
        inFrameUpdate = false;
        if (controlsMoved && !isSoftwareGl) {
          needsMoreFrames = true;
        }
        renderer.render(scene, camera);
        emitSelectedStepProjection();

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlsChange = () => {
      if (!inFrameUpdate) {
        requestRender();
      }
    };
    controls.addEventListener('change', onControlsChange);

    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let lastHoverCheck = 0;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitId = Number(hits[0].object.userData.accountId);
        renderer.domElement.style.cursor = 'pointer';
        if (hitId !== PIE_OTROS_ID && !FORMAT_BY_PIE_ID[hitId]) {
          callbacksRef.current.onHoverAccount(hitId);
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        callbacksRef.current.onHoverAccount(null);
      }
    };

    const onClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitId = Number(hits[0].object.userData.accountId);
        const fmtMatch = FORMAT_BY_PIE_ID[hitId];
        if (fmtMatch) {
          setSelectedPieFormat(fmtMatch);
          setPieOtrosSelected(false);
          setShowPieTable(true);
          const entry = pieSlicesData.entries.find((e) => e.id === hitId);
          if (entry) {
            callbacksRef.current.onSelectAccount(entry.primaryAccount.id);
          }
          focusAccount(hitId, true);
        } else if (hitId === PIE_OTROS_ID) {
          setSelectedPieFormat(null);
          setPieOtrosSelected(true);
          setShowPieTable(true);
          focusAccount(PIE_OTROS_ID, true);
        } else {
          setSelectedPieFormat(null);
          setPieOtrosSelected(false);
          callbacksRef.current.onSelectAccount(hitId);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => onResize())
      : null;
    resizeObserver?.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const panCamera = (dx: number, dy: number) => {
      cameraAnimating = false;
      camera.getWorldDirection(_camFwd);
      _panRight.crossVectors(_camFwd, camera.up).normalize();
      _panUp.crossVectors(_panRight, _camFwd).normalize();
      const distScale = Math.max(0.6, camera.position.distanceTo(controls.target) * 0.11);
      _moveDelta
        .set(0, 0, 0)
        .addScaledVector(_panRight, dx * distScale)
        .addScaledVector(_panUp, dy * distScale);
      camera.position.add(_moveDelta);
      controls.target.add(_moveDelta);
      inFrameUpdate = true;
      controls.update();
      inFrameUpdate = false;
      requestRender();
    };

    const zoomCamera = (factor: number) => {
      cameraAnimating = false;
      _moveDelta.copy(camera.position).sub(controls.target);
      const nextLen = THREE.MathUtils.clamp(_moveDelta.length() * factor, controls.minDistance, controls.maxDistance);
      _moveDelta.setLength(nextLen);
      camera.position.copy(controls.target).add(_moveDelta);
      inFrameUpdate = true;
      controls.update();
      inFrameUpdate = false;
      requestRender();
    };

    const setFreeOrbitConfig = (enabled: boolean, tool: 'rotate' | 'pan') => {
      controls.maxPolarAngle = enabled ? Math.PI * 0.92 : Math.PI * 0.62;
      controls.minDistance = enabled ? 1.8 : 2.5;
      controls.maxDistance = enabled ? 110 : 75;
      if (enabled && tool === 'pan') {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        controls.touches = {
          ONE: THREE.TOUCH.PAN,
          TWO: THREE.TOUCH.DOLLY_ROTATE,
        };
      } else {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
        controls.touches = {
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
      }
      inFrameUpdate = true;
      controls.update();
      inFrameUpdate = false;
      requestRender();
    };

    sceneControlRef.current = {
      focusAccount,
      setPreset: triggerCameraPreset,
      setAutoRotate: (enabled: boolean) => {
        controls.autoRotate = isSoftwareGl ? false : enabled;
        controls.autoRotateSpeed = 0.85;
        requestRender();
      },
      setFreeOrbitConfig,
      panCamera,
      zoomCamera,
      updatePlinthData,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      sceneControlRef.current = null;
    };
  }, [accountSignature, vizMode, vizMetric, pieGroupMode, pieWeightMode, hiddenSignature]);

  useEffect(() => {
    sceneControlRef.current?.updatePlinthData(activeAccount);
    if (vizMode === 'pie3d' && pieGroupMode === 'format') {
      if (selectedPieFormat) {
        sceneControlRef.current?.focusAccount(PIE_FORMAT_IDS[selectedPieFormat], pulseNonce > 0);
      } else {
        sceneControlRef.current?.focusAccount(selectedAccountId, pulseNonce > 0);
      }
    } else if (vizMode === 'pie3d' && pieOtrosSelected) {
      sceneControlRef.current?.focusAccount(PIE_OTROS_ID, pulseNonce > 0);
    } else {
      sceneControlRef.current?.focusAccount(selectedAccountId, pulseNonce > 0);
    }
  }, [selectedAccountId, activeAccount, pulseNonce, pieOtrosSelected, selectedPieFormat, pieGroupMode, pieSlicesData, accounts, vizMode]);

  useEffect(() => {
    sceneControlRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  useEffect(() => {
    sceneControlRef.current?.setFreeOrbitConfig(freeOrbit, dragTool);
  }, [freeOrbit, dragTool, vizMode]);

  const activeFormatInPie: PostFormat =
    selectedPieFormat ??
    accounts.find((a) => a.id === selectedAccountId)?.dominant_format ??
    pieSlicesData.entries[0]?.format ??
    'Reel';

  const modeTitle =
    vizMode === 'staircase'
      ? 'Escalera Espiral Cónica 3D · Plinto Semanal Base'
      : vizMode === 'bars3d'
        ? `Gráfico de Barras 3D · Comparativa ${vizMetric === 'ER' ? 'ER%' : 'PPI'}`
        : vizMode === 'lines3d'
          ? `Curva de Tendencia 3D · ${vizMetric === 'ER' ? 'ER%' : 'PPI'} Actual vs Anterior`
          : pieGroupMode === 'format'
            ? `Torta 3D · Formato Representativo de Actores Muestreados (${
                pieWeightMode === 'actors' ? `${accounts.length} actores` : pieWeightMode === 'er' ? 'ER%' : 'PPI'
              })`
            : `Torta 3D Interactiva · Distribución ${
                pieWeightMode === 'actors' ? 'Interacciones' : pieWeightMode === 'er' ? 'ER%' : 'PPI'
              } (${pieSlicesData.useGrouped ? 'Top 7 + Otros' : `${accounts.length} actores`})`;

  return (
    <div className="rounded-xl overflow-hidden bg-[#070D1B] border border-slate-800/90 flex flex-col">
      {/* Top Mode Submenu ("Calugas" de Modalidades de Visualización) */}
      <div className="bg-[#0A1224] border-b border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Modalidades de visualización 3D">
          {MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = vizMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setVizMode(opt.id);
                  setPieOtrosSelected(false);
                  setCameraPreset('overview');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-cyan-400 text-[#070D1B] font-bold'
                    : 'bg-[#0D162B] text-slate-300 border border-slate-800 hover:border-cyan-400/50 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>

        {vizMode !== 'staircase' && (
          <div className="flex flex-wrap items-center gap-2">
            {vizMode === 'pie3d' && (
              <div className="inline-flex items-center rounded-lg bg-[#0D162B] border border-slate-800 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setPieGroupMode('format');
                    setPieOtrosSelected(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                    pieGroupMode === 'format' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <PieChart className="w-3 h-3" />
                  Formato Rep.
                </button>
                {accounts.length > 8 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPieGroupMode('grouped');
                      setSelectedPieFormat(null);
                      setPieOtrosSelected(false);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                      pieGroupMode === 'grouped' ? 'bg-sky-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ListFilter className="w-3 h-3" />
                    Top 7 + Otros
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPieGroupMode('all');
                    setSelectedPieFormat(null);
                    setPieOtrosSelected(false);
                  }}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                    pieGroupMode === 'all' ? 'bg-sky-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Todos ({accounts.length})
                </button>
              </div>
            )}

            {vizMode === 'pie3d' && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPieLegend((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    showPieLegend
                      ? 'bg-emerald-400/15 border-emerald-400/50 text-emerald-300'
                      : 'bg-[#0D162B] border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {showPieLegend ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  Leyenda ({pieSlicesData.visibleCount}/{accounts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowPieTable((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    showPieTable
                      ? 'bg-cyan-400/15 border-cyan-400/50 text-cyan-300'
                      : 'bg-[#0D162B] border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  {showPieTable ? 'Ocultar datos' : 'Mostrar datos'}
                </button>
              </div>
            )}

            {vizMode === 'pie3d' ? (
              <div className="inline-flex items-center rounded-lg bg-[#0D162B] border border-slate-800 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPieWeightMode('actors')}
                  className={`px-2.5 py-1 rounded-md font-mono cursor-pointer transition-colors whitespace-nowrap ${
                    pieWeightMode === 'actors' ? 'bg-emerald-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {pieGroupMode === 'format' ? 'Muestra (N)' : 'Interacciones'}
                </button>
                <button
                  type="button"
                  onClick={() => setPieWeightMode('ppi')}
                  className={`px-2.5 py-1 rounded-md font-mono cursor-pointer transition-colors ${
                    pieWeightMode === 'ppi' ? 'bg-amber-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  PPI
                </button>
                <button
                  type="button"
                  onClick={() => setPieWeightMode('er')}
                  className={`px-2.5 py-1 rounded-md font-mono cursor-pointer transition-colors ${
                    pieWeightMode === 'er' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ER%
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center rounded-lg bg-[#0D162B] border border-slate-800 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setVizMetric('PPI')}
                  className={`px-2.5 py-1 rounded-md font-mono cursor-pointer transition-colors ${
                    vizMetric === 'PPI' ? 'bg-amber-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  PPI
                </button>
                <button
                  type="button"
                  onClick={() => setVizMetric('ER')}
                  className={`px-2.5 py-1 rounded-md font-mono cursor-pointer transition-colors ${
                    vizMetric === 'ER' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ER%
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Interactive 3D Viewport + External Ranking Legend (for Torta 3D) */}
      <div className={vizMode === 'pie3d' ? 'flex flex-col lg:flex-row bg-[#070D1B]' : 'bg-[#070D1B]'}>
        <div
          ref={containerRef}
          tabIndex={0}
          onKeyDown={(e) => {
            if (!freeOrbit) return;
            if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
              e.preventDefault();
              sceneControlRef.current?.panCamera(-1.2, 0);
            } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
              e.preventDefault();
              sceneControlRef.current?.panCamera(1.2, 0);
            } else if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
              e.preventDefault();
              sceneControlRef.current?.panCamera(0, 1.2);
            } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
              e.preventDefault();
              sceneControlRef.current?.panCamera(0, -1.2);
            } else if (e.key === '+' || e.key === '=' || e.key.toLowerCase() === 'e') {
              e.preventDefault();
              sceneControlRef.current?.zoomCamera(0.84);
            } else if (e.key === '-' || e.key === '_' || e.key.toLowerCase() === 'q') {
              e.preventDefault();
              sceneControlRef.current?.zoomCamera(1.18);
            } else if (e.key.toLowerCase() === 'r') {
              e.preventDefault();
              setCameraPreset('overview');
              sceneControlRef.current?.setPreset('overview');
            }
          }}
          className="relative flex-1 min-w-0 h-[460px] lg:h-[540px] bg-[#070D1B] focus:outline-none"
        >
          <div ref={canvasMountRef} className="w-full h-full" />

          {webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070D1B] p-6 text-center">
              <p className="text-sm font-semibold text-white mb-1">Vista 3D en modo de compatibilidad</p>
              <p className="text-xs text-slate-400 max-w-md">
                El navegador suspendió el contexto WebGL. Utiliza la lista inferior de actores y la serie temporal sincronizada.
              </p>
            </div>
          )}

          {vizMode === 'pie3d' && pieSlicesData.visibleCount === 0 && !webglError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070D1B]/75 backdrop-blur-xs p-6 text-center z-10">
              <p className="text-sm font-semibold text-white mb-1.5">Todos los actores están ocultos</p>
              <p className="text-xs text-slate-400 max-w-sm mb-3">
                Haz clic en cualquier actor de la leyenda externa o restaura todos los perfiles para volver a visualizar la torta.
              </p>
              <button
                type="button"
                onClick={() => setHiddenActorIds([])}
                className="px-3 py-1.5 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 transition-colors cursor-pointer"
              >
                Restaurar todos ({accounts.length})
              </button>
            </div>
          )}

          {/* Minimal Top-Left Title Badge */}
          <div className="absolute top-3.5 left-3.5 pointer-events-none select-none bg-[#0D162B]/90 border border-slate-700/80 rounded-lg px-3.5 py-2">
            <div className="text-[11px] font-mono text-cyan-300">{modeTitle}</div>
            <div className="text-xs text-slate-300 mt-0.5">
              Actor activo: <span className="font-semibold text-white">{activeAccount?.name}</span>
            </div>
            {freeOrbit && (
              <div className="text-[10px] font-mono text-emerald-300 mt-0.5">
                Órbita Libre · Arrastra para {dragTool === 'pan' ? 'mover' : 'rotar'} · Rueda zoom · Flechas / WASD
              </div>
            )}
          </div>

          {/* Collapsible Bottom Control Dock */}
          <div
            className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[96%] transition-transform duration-200 ${
              dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
            }`}
          >
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#0D162B] border border-b-0 border-slate-700/80 text-[11px] font-medium text-slate-200 hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {dockCollapsed ? 'Mostrar Controles 3D' : 'Ocultar Controles 3D'}
            </button>

            <div className="flex flex-col items-center gap-2 px-3 py-2 rounded-xl bg-[#0D162B] border border-slate-700/80 shadow-xl">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCameraPreset('overview');
                    sceneControlRef.current?.setPreset('overview');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cameraPreset === 'overview' && !freeOrbit
                      ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" />
                  Panorámica
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCameraPreset('summit');
                    sceneControlRef.current?.setPreset('summit');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cameraPreset === 'summit' && !freeOrbit
                      ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  Cima Podio
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCameraPreset('plinth');
                    sceneControlRef.current?.setPreset('plinth');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cameraPreset === 'plinth' && !freeOrbit
                      ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  {vizMode === 'staircase' ? 'Plinto Base' : 'Vista Frontal'}
                </button>

                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    autoRotate
                      ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/40'
                      : 'text-slate-300 hover:text-white border border-transparent'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Auto-Órbita
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFreeOrbit((prev) => {
                      const next = !prev;
                      if (next) setAutoRotate(false);
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    freeOrbit
                      ? 'bg-cyan-400 text-[#070D1B]'
                      : 'bg-[#070D1B] text-cyan-200 border border-cyan-400/40 hover:bg-cyan-400/15'
                  }`}
                >
                  <Move3d className="w-3.5 h-3.5" />
                  Órbita Libre
                </button>
              </div>

              {freeOrbit && (
                <div className="w-full pt-1.5 border-t border-slate-800 flex flex-wrap items-center justify-center gap-1.5">
                  <div className="inline-flex rounded-lg bg-[#070D1B] border border-slate-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDragTool('rotate')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                        dragTool === 'rotate' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <RotateCw className="w-3 h-3" />
                      Rotar
                    </button>
                    <button
                      type="button"
                      onClick={() => setDragTool('pan')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                        dragTool === 'pan' ? 'bg-emerald-400 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Hand className="w-3 h-3" />
                      Mover
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 bg-[#070D1B] border border-slate-800 rounded-lg px-1.5 py-0.5">
                    <button
                      type="button"
                      title="Mover a la izquierda (← / A)"
                      onClick={() => sceneControlRef.current?.panCamera(-1.2, 0)}
                      className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Mover arriba (↑ / W)"
                      onClick={() => sceneControlRef.current?.panCamera(0, 1.2)}
                      className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Mover abajo (↓ / S)"
                      onClick={() => sceneControlRef.current?.panCamera(0, -1.2)}
                      className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Mover a la derecha (→ / D)"
                      onClick={() => sceneControlRef.current?.panCamera(1.2, 0)}
                      className="p-1.5 rounded text-slate-300 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 bg-[#070D1B] border border-slate-800 rounded-lg px-1.5 py-0.5">
                    <button
                      type="button"
                      title="Acercar (+ / E)"
                      onClick={() => sceneControlRef.current?.zoomCamera(0.8)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-200 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      Acercar
                    </button>
                    <button
                      type="button"
                      title="Alejar (- / Q)"
                      onClick={() => sceneControlRef.current?.zoomCamera(1.24)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-200 hover:text-cyan-300 hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                      Alejar
                    </button>
                    <button
                      type="button"
                      title="Restablecer vista (R)"
                      onClick={() => {
                        setCameraPreset('overview');
                        sceneControlRef.current?.setPreset('overview');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-amber-300 hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Centrar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* External Ranking Legend for 3D Pie (matching actor colors by ranking + click to toggle visibility) */}
        {vizMode === 'pie3d' && showPieLegend && (
          <aside
            aria-label="Leyenda externa de actores por ranking"
            className="w-full lg:w-[276px] shrink-0 bg-[#0A1224] border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col max-h-[300px] lg:max-h-[540px]"
          >
            <div className="px-3 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">Leyenda · Orden Ranking</div>
                <div className="text-[10px] text-slate-400 leading-tight">
                  Clic para alternar visibilidad ({pieSlicesData.visibleCount}/{accounts.length})
                </div>
              </div>
              {hiddenActorIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHiddenActorIds([])}
                  className="px-2 py-1 rounded-md bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 text-[10px] font-semibold hover:bg-cyan-400/25 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Mostrar todos
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {sortedByRank.map((acc) => {
                const isHidden = hiddenActorSet.has(acc.id);
                const rankColor = actorRankColorMap.get(acc.id);
                const hexStr = rankColor?.hexStr ?? '#00F0FF';
                const patternIdx = rankColor?.patternIdx ?? 0;
                const sliceInfo = pieSlicesData.actorSliceById.get(acc.id);
                const isActive = acc.id === selectedAccountId && !isHidden;

                return (
                  <button
                    key={acc.id}
                    type="button"
                    aria-pressed={!isHidden}
                    onClick={() => toggleActorVisibility(acc.id)}
                    onMouseEnter={() => {
                      if (!isHidden) onHoverAccount(acc.id);
                    }}
                    onMouseLeave={() => onHoverAccount(null)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                      isHidden
                        ? 'bg-[#070D1B]/45 border-slate-800/60 text-slate-500 opacity-60 hover:opacity-85'
                        : isActive
                          ? 'bg-[#102446] border-cyan-400/75 text-white'
                          : 'bg-[#0D162B]/90 border-slate-800/90 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-[3px] shrink-0 border border-slate-950/70 transition-opacity"
                        style={{
                          backgroundColor: isHidden ? '#334155' : hexStr,
                          backgroundImage: isHidden
                            ? 'none'
                            : patternIdx % 2 === 0
                              ? 'repeating-linear-gradient(135deg, rgba(7,13,27,0.4) 0px, rgba(7,13,27,0.4) 2px, transparent 2px, transparent 5px)'
                              : 'repeating-linear-gradient(45deg, rgba(7,13,27,0.4) 0px, rgba(7,13,27,0.4) 2px, transparent 2px, transparent 5px)',
                        }}
                      />
                      <div className="min-w-0">
                        <div className={`text-[11px] font-semibold truncate ${isHidden ? 'line-through' : ''}`}>
                          <span className="font-mono text-[10px] mr-1" style={{ color: isHidden ? '#64748B' : hexStr }}>
                            #{acc.rank}
                          </span>
                          {acc.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {acc.dominant_format} · {acc.latest_er.toFixed(2)}% ER
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className="text-[10px] font-mono font-bold tabular-nums"
                        style={{ color: isHidden ? '#64748B' : hexStr }}
                      >
                        {isHidden
                          ? 'Oculto'
                          : sliceInfo
                            ? `${sliceInfo.sharePct.toFixed(1).replace('.', ',')}%`
                            : '—'}
                      </span>
                      {isHidden ? (
                        <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Interactive Drilldown Data Strip for 3D Pie (Formato Representativo + Desglose de Actores Muestreados) */}
      {vizMode === 'pie3d' && (showPieTable || pieOtrosSelected) && (
        <div className="bg-[#0A1224] border-t border-slate-800 px-4 py-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">
                {pieGroupMode === 'format'
                  ? `Distribución por Formato Representativo de Actores Muestreados (${accounts.length} cuentas)`
                  : pieOtrosSelected && pieSlicesData.useGrouped
                    ? `Desglose interactivo: Otros (${pieSlicesData.entries.find((e) => e.isOtros)?.memberAccounts.length ?? 0} perfiles)`
                    : `Conectores y Secciones de Torta 3D · ${
                        pieWeightMode === 'actors' ? 'Interacciones' : pieWeightMode === 'er' ? 'ER%' : 'PPI'
                      }`}
              </div>
              <div className="text-[11px] text-slate-400">
                {pieGroupMode === 'format'
                  ? 'Cada área de formato subdivide, tacha y distribuye su espacio en distintos colores identificando a los actores representados.'
                  : 'Haz clic en cualquier sección o perfil para extraer su gajo 3D y sincronizar su formato representativo.'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {pieSlicesData.useGrouped && (
                <button
                  type="button"
                  onClick={() => {
                    setPieGroupMode('all');
                    setPieOtrosSelected(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 text-[11px] font-medium hover:bg-cyan-400/25 cursor-pointer"
                >
                  Expandir todos en 3D ({accounts.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowPieTable(false);
                  setPieOtrosSelected(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="Cerrar panel de datos"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {pieGroupMode === 'format' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {pieSlicesData.entries.map((entry) => {
                const isFmtSelected = entry.format === activeFormatInPie;
                return (
                  <div
                    key={entry.id}
                    className={`rounded-lg border overflow-hidden flex flex-col transition-colors ${
                      isFmtSelected
                        ? 'bg-[#0C1D3A] border-cyan-400/75'
                        : 'bg-[#0D162B] border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (entry.format) {
                          setSelectedPieFormat(entry.format);
                          onSelectAccount(entry.primaryAccount.id);
                        }
                      }}
                      className="p-3 text-left hover:bg-[#102446]/70 transition-colors cursor-pointer space-y-2 border-b border-slate-800/90"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0"
                            style={{ backgroundColor: entry.hexStr }}
                          />
                          <span className="text-xs font-bold text-white truncate">{entry.label}</span>
                        </div>
                        <span
                          className="text-xs font-mono font-bold tabular-nums"
                          style={{ color: entry.hexStr }}
                        >
                          {entry.sharePct.toFixed(1).replace('.', ',')}%
                        </span>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(4, Math.min(100, entry.sharePct))}%`,
                            backgroundColor: entry.hexStr,
                          }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>{entry.memberAccounts.length} actores</span>
                        <span>
                          ER {entry.avgEr.toFixed(2)}% · {entry.avgPpi.toFixed(1)} PPI
                        </span>
                      </div>
                    </button>

                    <div className="p-2 space-y-1 max-h-56 overflow-y-auto bg-[#070D1B]/70">
                      {entry.actorSlices.map((aSlice) => {
                        const acc = aSlice.account;
                        const isAccSelected = acc.id === selectedAccountId && !selectedPieFormat;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setSelectedPieFormat(null);
                              onSelectAccount(acc.id);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                              isAccSelected
                                ? 'bg-[#102446] border-cyan-400/75 text-white'
                                : 'bg-[#0D162B]/80 border-slate-800/80 hover:border-slate-700 text-slate-200'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-3 h-3 rounded-[3px] shrink-0 border border-slate-950/60"
                                style={{
                                  backgroundColor: aSlice.hexStr,
                                  backgroundImage:
                                    aSlice.patternIdx % 2 === 0
                                      ? 'repeating-linear-gradient(135deg, rgba(7,13,27,0.38) 0px, rgba(7,13,27,0.38) 2px, transparent 2px, transparent 5px)'
                                      : 'repeating-linear-gradient(45deg, rgba(7,13,27,0.38) 0px, rgba(7,13,27,0.38) 2px, transparent 2px, transparent 5px)',
                                }}
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] font-semibold truncate">
                                  #{acc.rank} {acc.name}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 truncate">
                                  {acc.handle}
                                </div>
                              </div>
                            </div>
                            <div className="text-right font-mono text-[10px] tabular-nums shrink-0">
                              <div className="font-bold" style={{ color: aSlice.hexStr }}>
                                {aSlice.sharePct.toFixed(1).replace('.', ',')}%
                              </div>
                              <div className="text-slate-400">{acc.latest_er.toFixed(2)}% ER</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-52 overflow-y-auto pr-1">
              {(pieOtrosSelected && pieSlicesData.useGrouped
                ? pieSlicesData.entries.find((e) => e.isOtros)?.memberAccounts ?? []
                : pieSlicesData.entries
              ).map((item) => {
                const isEntry = 'memberAccounts' in item;
                const entry = isEntry ? item : null;
                const acc = entry ? entry.primaryAccount : (item as RankedAccount);
                const hexStr = entry ? entry.hexStr : FORMAT_PIE_META[acc.dominant_format].hexStr;
                const getActorWeight = (a: RankedAccount) =>
                  pieWeightMode === 'er'
                    ? Math.max(0.05, a.latest_er)
                    : pieWeightMode === 'ppi'
                      ? Math.max(1, a.latest_ppi)
                      : Math.max(10, a.total_likes + a.total_comments);
                const share = entry
                  ? entry.sharePct
                  : (getActorWeight(acc) / pieSlicesData.totalVal) * 100;
                const isSelected = entry
                  ? entry.isOtros
                    ? pieOtrosSelected
                    : acc.id === selectedAccountId && !pieOtrosSelected
                  : acc.id === selectedAccountId;

                return (
                  <button
                    key={entry ? entry.id : acc.id}
                    type="button"
                    onClick={() => {
                      if (entry?.isOtros) {
                        setPieOtrosSelected(true);
                      } else {
                        setPieOtrosSelected(false);
                        onSelectAccount(acc.id);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#102446] border-cyan-400/70 text-white'
                        : 'bg-[#0D162B] border-slate-800 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-1.5 h-7 rounded-full shrink-0" style={{ backgroundColor: hexStr }} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {entry ? entry.label : `#${acc.rank} ${acc.name}`}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {entry
                            ? `${entry.format ?? acc.dominant_format} · ${entry.metricSub}`
                            : `${acc.dominant_format} · ${
                                pieWeightMode === 'er'
                                  ? `${acc.latest_er.toFixed(2)}% ER`
                                  : pieWeightMode === 'ppi'
                                    ? `${acc.latest_ppi.toFixed(1)} PPI`
                                    : `${(acc.total_likes + acc.total_comments).toLocaleString('es-419')} int.`
                              }`}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold text-cyan-300 shrink-0 tabular-nums">
                      {share.toFixed(1).replace('.', ',')}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
