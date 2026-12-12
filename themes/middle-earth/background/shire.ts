import { clamp, fillSky, glow, lerp, type SceneCreate } from '@dash/ui/scene-kit';
import { puff, smooth, starField, twoTone, type Pt, type Rand } from './ink.js';

/** Rolling green hills with round doors in them, a winding lane and a party tree. Smoke from a chimney; fireflies and lit windows at night. */
export const createShire: SceneCreate = (setup) => {
  const { w, h, rand } = setup;
  const u = clamp(Math.min(w, h) / 800, 0.6, 1.6);

  // The big hill on the right and the round door set into it.
  const hill = { cx: w * 0.76, rx: w * 0.34, top: h * 0.43, base: h * 1.04 };
  const domeY = (x: number): number => {
    const q = clamp((x - hill.cx) / hill.rx, -1, 1);
    return hill.base - (hill.base - hill.top) * Math.pow(1 - q * q, 0.62);
  };
  const door = { x: w * 0.735, y: h * 0.79, r: h * 0.075 };
  const win = { x: w * 0.595, y: h * 0.73, r: h * 0.036 };
  const chimney = { x: w * 0.9, y: domeY(w * 0.9) + 4 * u };
  const tree = { x: w * 0.19, base: h * 0.69 };
  const lanterns: Array<[number, number]> = [
    [tree.x - w * 0.11, tree.base - h * 0.3],
    [tree.x - w * 0.06, tree.base - h * 0.27],
    [tree.x + w * 0.02, tree.base - h * 0.3],
    [tree.x + w * 0.085, tree.base - h * 0.25],
    [tree.x + w * 0.125, tree.base - h * 0.2],
    [tree.x - w * 0.025, tree.base - h * 0.17],
  ];
  const stars = starField(rand, w, h, Math.round((w * h) / 4800), h * 0.42);
  const moon = { x: w * 0.4, y: h * 0.16, r: Math.min(w, h) * 0.032 };
  const clouds = Array.from({ length: 5 }, () => ({ x: rand() * w, y: h * (0.08 + rand() * 0.2), s: 0.7 + rand() * 0.8, v: 3 + rand() * 4 }));
  const flies = Array.from({ length: 34 }, () => ({
    x: w * (0.08 + rand() * 0.86),
    y: h * (0.6 + rand() * 0.34),
    ax: (14 + rand() * 38) * u,
    ay: (8 + rand() * 18) * u,
    f: 0.15 + rand() * 0.3,
    p: rand() * 6.28,
    b: 0.5 + rand() * 1.4,
  }));

  const sky = twoTone(setup, 'middle-earth/shire-sky', (c, night, r) => {
    if (night) {
      fillSky(c, w, h, ['#040818', '#0b1432', '#18274f', '#2c3a62']);
      glow(c, w * 0.5, h * 0.62, w * 0.6, '#586fa6', 0.3);
    } else {
      fillSky(c, w, h, ['#d3dfc2', '#e8e8c4', '#f4eac4', '#f6e9c2']);
      glow(c, w * 0.82, h * 0.16, w * 0.45, '#ffe9a8', 0.55);
      for (let i = 0; i < 30; i++) glow(c, r() * w, r() * h * 0.6, (50 + r() * 180) * u, '#c9b57a', 0.04 + r() * 0.05);
    }
  });

  const ridge = (c: CanvasRenderingContext2D, y: number, amp: number, fill: string, ink: string, lw: number, seed: number): ((x: number) => number) => {
    const f = (x: number): number => y + Math.sin(x / w * 5.2 + seed) * amp + Math.sin(x / w * 11 + seed * 2.3) * amp * 0.4;
    const pts: Pt[] = Array.from({ length: 26 }, (_, i) => [(i / 25) * (w + 80) - 40, f((i / 25) * (w + 80) - 40)]);
    c.beginPath();
    smooth(c, pts);
    c.lineTo(w + 40, h + 10);
    c.lineTo(-40, h + 10);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = lw;
    c.lineJoin = 'round';
    c.beginPath();
    smooth(c, pts);
    c.stroke();
    return f;
  };
  const grass = (c: CanvasRenderingContext2D, r: Rand, top: (x: number) => number, bottom: number, step: number, len: number, colour: string): void => {
    c.strokeStyle = colour;
    c.lineWidth = 0.9 * u;
    c.lineCap = 'round';
    c.beginPath();
    for (let y = bottom; y > 0 && y < h + 20; y += step) {
      for (let x = r() * step * 2; x < w; x += step * 2 * (0.6 + r() * 0.8)) {
        if (y < top(x) + 4) continue;
        const l = len * (0.7 + r() * 0.7);
        c.moveTo(x, y);
        c.lineTo(x + l * 0.3, y - l);
        c.moveTo(x + 2 * u, y);
        c.lineTo(x + 2 * u - l * 0.15, y - l * 0.8);
      }
    }
    c.stroke();
  };

  const land = twoTone(setup, 'middle-earth/shire-land', (c, night, r) => {
    const ink = night ? '#02040b' : '#2a2a18';
    const P = night
      ? { far: '#1c2c46', mid: '#16273d', near: '#10203a', meadow: '#0d1c32', tick: 'rgba(120,160,190,0.3)', leaf: '#142a34', leaf2: '#0f2230', trunk: '#1b1a24', lane: '#2c3548', hill: '#0f2236', hill2: '#0b1a2c', flower: '#6a7aa0' }
      : { far: '#b5c79a', mid: '#9fba78', near: '#8bb064', meadow: '#7ea457', tick: 'rgba(52,86,32,0.55)', leaf: '#5d8a3c', leaf2: '#74a24a', trunk: '#6b4f33', lane: '#dcc98f', hill: '#7da74e', hill2: '#6a9640', flower: '#e8c64a' };

    // Distant downs.
    ridge(c, h * 0.5, h * 0.025, P.far, `rgba(${night ? '5,8,20' : '42,42,24'},0.55)`, 1 * u, 0.4);
    const fb = ridge(c, h * 0.57, h * 0.03, P.mid, `rgba(${night ? '5,8,20' : '42,42,24'},0.7)`, 1.1 * u, 2.1);
    grass(c, r, fb, h * 0.6, 7 * u, 4 * u, P.tick);
    // A copse on the middle downs.
    for (let i = 0; i < 9; i++) {
      const x = w * (0.44 + i * 0.012 + r() * 0.01);
      const y = fb(x) + (4 + r() * 10) * u;
      c.fillStyle = night ? '#0d1d2a' : '#4f7a35';
      c.strokeStyle = ink;
      c.lineWidth = 0.9 * u;
      c.beginPath();
      c.arc(x, y - 8 * u, (7 + r() * 5) * u, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    const fc = ridge(c, h * 0.64, h * 0.025, P.near, `rgba(${night ? '5,8,20' : '42,42,24'},0.8)`, 1.2 * u, 4.4);
    grass(c, r, fc, h * 0.68, 7.5 * u, 5 * u, P.tick);
    // Hedgerows: a dotted line of small round bushes along the near down.
    for (let x = w * 0.02; x < w * 0.5; x += (11 + r() * 9) * u) {
      const y = fc(x) + 14 * u;
      c.fillStyle = night ? '#0c1c28' : '#5d8a3c';
      c.strokeStyle = ink;
      c.lineWidth = 0.8 * u;
      c.beginPath();
      c.arc(x, y, (5 + r() * 3) * u, Math.PI, 0);
      c.fill();
      c.stroke();
    }

    // The meadow.
    const meadowTop = h * 0.7;
    const mg = c.createLinearGradient(0, meadowTop, 0, h);
    mg.addColorStop(0, night ? '#10223a' : '#8fb266');
    mg.addColorStop(1, night ? '#08142a' : '#6d9648');
    c.fillStyle = mg;
    c.fillRect(0, meadowTop - 4, w, h);
    grass(c, r, () => meadowTop, h, 8 * u, 6 * u, P.tick);
    // Wildflowers.
    for (let i = 0; i < 160; i++) {
      const y = h * (0.72 + Math.pow(r(), 0.8) * 0.27);
      const x = r() * w;
      const s = (1.2 + ((y / h - 0.7) / 0.3) * 2) * u;
      c.fillStyle = night ? P.flower : ['#e8c64a', '#f3efdc', '#d96a4a', '#f3efdc'][i % 4]!;
      c.beginPath();
      c.arc(x, y, s, 0, Math.PI * 2);
      c.fill();
    }

    // The party tree on its rise.
    {
      c.beginPath();
      c.moveTo(-20, h * 0.78);
      c.quadraticCurveTo(tree.x * 0.5, tree.base - 5 * u, tree.x, tree.base - 12 * u);
      c.quadraticCurveTo(tree.x * 1.7, tree.base - 6 * u, w * 0.5, h * 0.84);
      c.lineTo(w * 0.5, h + 10);
      c.lineTo(-20, h + 10);
      c.closePath();
      c.fillStyle = P.hill;
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = 1.3 * u;
      c.beginPath();
      c.moveTo(-20, h * 0.78);
      c.quadraticCurveTo(tree.x * 0.5, tree.base - 5 * u, tree.x, tree.base - 12 * u);
      c.quadraticCurveTo(tree.x * 1.7, tree.base - 6 * u, w * 0.5, h * 0.84);
      c.stroke();
      grass(c, r, (x) => tree.base - 10 * u + Math.abs(x - tree.x) * 0.1, h * 0.86, 8 * u, 5 * u, P.tick);

      // Trunk and boughs.
      const [tx, ty] = [tree.x, tree.base - 8 * u];
      c.fillStyle = P.trunk;
      c.strokeStyle = ink;
      c.lineWidth = 1.5 * u;
      c.beginPath();
      c.moveTo(tx - 22 * u, ty);
      c.quadraticCurveTo(tx - 10 * u, ty - h * 0.1, tx - 12 * u, ty - h * 0.2);
      c.lineTo(tx - 52 * u, ty - h * 0.27);
      c.lineTo(tx - 40 * u, ty - h * 0.29);
      c.lineTo(tx - 6 * u, ty - h * 0.24);
      c.lineTo(tx + 6 * u, ty - h * 0.3);
      c.lineTo(tx + 20 * u, ty - h * 0.29);
      c.lineTo(tx + 8 * u, ty - h * 0.22);
      c.lineTo(tx + 56 * u, ty - h * 0.25);
      c.lineTo(tx + 52 * u, ty - h * 0.23);
      c.lineTo(tx + 12 * u, ty - h * 0.17);
      c.quadraticCurveTo(tx + 14 * u, ty - h * 0.08, tx + 26 * u, ty);
      c.closePath();
      c.fill();
      c.stroke();
      c.strokeStyle = night ? 'rgba(0,0,0,0.5)' : 'rgba(30,20,10,0.55)';
      c.lineWidth = 1 * u;
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const y = ty - i * h * 0.012;
        c.moveTo(tx - 16 * u + r() * 20 * u, y);
        c.lineTo(tx - 14 * u + r() * 24 * u, y - 14 * u);
      }
      c.stroke();
      // Crown: big overlapping domes of leaves, darker below.
      const blobs: Array<[number, number, number]> = [];
      for (let i = 0; i < 26; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r());
        blobs.push([tx + Math.cos(a) * d * w * 0.115, ty - h * 0.3 + Math.sin(a) * d * h * 0.095, (0.034 + r() * 0.03) * h]);
      }
      blobs.sort((a, b) => b[1] - a[1]);
      blobs.forEach(([bx, by, br], i) => {
        c.fillStyle = i % 3 === 0 ? P.leaf2 : P.leaf;
        c.strokeStyle = ink;
        c.lineWidth = 1.1 * u;
        c.beginPath();
        c.arc(bx, by, br, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.beginPath();
        c.arc(bx + br * 0.15, by + br * 0.25, br * 0.6, 0.15 * Math.PI, 0.85 * Math.PI);
        c.strokeStyle = night ? 'rgba(0,0,0,0.5)' : 'rgba(30,50,20,0.55)';
        c.stroke();
      });
      // Leaf flecks.
      c.strokeStyle = night ? 'rgba(130,170,200,0.3)' : 'rgba(40,70,25,0.5)';
      c.lineWidth = 0.9 * u;
      c.beginPath();
      for (let i = 0; i < 140; i++) {
        const [bx, by, br] = blobs[Math.floor(r() * blobs.length)]!;
        const a = r() * 6.28;
        c.moveTo(bx + Math.cos(a) * br * 0.7, by + Math.sin(a) * br * 0.7);
        c.lineTo(bx + Math.cos(a) * br * 0.7 + 4 * u, by + Math.sin(a) * br * 0.7 + 3 * u);
      }
      c.stroke();
      // Bunting between the boughs and lanterns hanging on strings.
      const strings: Array<[Pt, Pt, number]> = [[[tx - w * 0.115, ty - h * 0.26], [tx + w * 0.02, ty - h * 0.325], h * 0.05], [[tx + w * 0.02, ty - h * 0.325], [tx + w * 0.13, ty - h * 0.22], h * 0.06], [[tx - w * 0.115, ty - h * 0.26], [tx - w * 0.03, ty - h * 0.13], h * 0.05]];
      const flag = ['#b4382a', '#e8b83a', '#f3ead0', '#3f7a3c', '#c7522f'];
      strings.forEach(([a, b, sag], si) => {
        const at = (q: number): Pt => [lerp(a[0], b[0], q), lerp(a[1], b[1], q) + Math.sin(q * Math.PI) * sag];
        c.strokeStyle = ink;
        c.lineWidth = 1 * u;
        c.beginPath();
        for (let i = 0; i <= 24; i++) {
          const [px, py] = at(i / 24);
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.stroke();
        for (let i = 1; i < 16; i++) {
          const [px, py] = at(i / 16);
          c.fillStyle = flag[(i + si) % flag.length]!;
          c.beginPath();
          c.moveTo(px - 5 * u, py);
          c.lineTo(px + 5 * u, py);
          c.lineTo(px, py + 12 * u);
          c.closePath();
          c.fill();
          c.stroke();
        }
      });
      for (const [lx, ly] of lanterns) {
        c.strokeStyle = ink;
        c.lineWidth = 1 * u;
        c.beginPath();
        c.moveTo(lx, ly - 26 * u);
        c.lineTo(lx, ly - 9 * u);
        c.stroke();
        c.fillStyle = night ? '#ffd682' : '#e8a33a';
        c.beginPath();
        c.ellipse(lx, ly, 7 * u, 9 * u, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(lx - 3 * u, ly - 8 * u);
        c.lineTo(lx + 3 * u, ly - 8 * u);
        c.moveTo(lx - 7 * u, ly);
        c.lineTo(lx + 7 * u, ly);
        c.stroke();
      }
      // The long table beneath it.
      c.fillStyle = night ? '#1a1620' : '#a37c4c';
      c.beginPath();
      c.rect(tx - w * 0.1, ty + h * 0.035, w * 0.2, 6 * u);
      c.fill();
      c.stroke();
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const lx = tx - w * 0.095 + i * (w * 0.19 / 5);
        c.moveTo(lx, ty + h * 0.035 + 6 * u);
        c.lineTo(lx - 3 * u, ty + h * 0.075);
        c.moveTo(lx + 9 * u, ty + h * 0.035);
        c.lineTo(lx + 9 * u, ty + h * 0.035 - 8 * u);
      }
      c.stroke();
      c.fillStyle = night ? '#ffd682' : '#f3ead0';
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.arc(tx - w * 0.085 + i * (w * 0.19 / 5), ty + h * 0.035 - 3 * u, 3.4 * u, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
    }

    // The big hill with its round door.
    c.beginPath();
    const dome: Pt[] = Array.from({ length: 41 }, (_, i) => {
      const x = hill.cx - hill.rx + (i / 40) * hill.rx * 2;
      return [x, domeY(x) + Math.sin(i * 1.7) * 1.5 * u];
    });
    smooth(c, dome);
    c.lineTo(hill.cx + hill.rx, h + 10);
    c.lineTo(hill.cx - hill.rx, h + 10);
    c.closePath();
    const hg = c.createLinearGradient(0, hill.top, 0, h);
    hg.addColorStop(0, night ? '#14304a' : '#8db85a');
    hg.addColorStop(1, night ? '#0a1a2e' : '#6b9744');
    c.fillStyle = hg;
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = 1.5 * u;
    c.beginPath();
    smooth(c, dome);
    c.stroke();
    grass(c, r, domeY, h, 8 * u, 6.5 * u, P.tick);
    // Contour strokes following the swell of the hill.
    c.strokeStyle = night ? 'rgba(2,6,16,0.35)' : 'rgba(40,70,24,0.3)';
    c.lineWidth = 1.1 * u;
    for (let k = 1; k <= 6; k++) {
      c.beginPath();
      let open = false;
      for (let x = hill.cx - hill.rx; x <= hill.cx + hill.rx; x += 8 * u) {
        const y = domeY(x) + k * h * 0.075 + Math.sin(x / 60 + k) * 2 * u;
        if (y < h && x > hill.cx - hill.rx * (1 - k * 0.05) && x < hill.cx + hill.rx * 0.97) {
          if (open) c.lineTo(x, y);
          else c.moveTo(x, y);
          open = true;
        }
      }
      c.stroke();
    }
    // Daisies on the hill.
    for (let i = 0; i < 70; i++) {
      const x = hill.cx + (r() - 0.5) * hill.rx * 1.8;
      const y = domeY(x) + 14 * u + r() * h * 0.5;
      if (y > h) continue;
      c.fillStyle = night ? P.flower : ['#f3efdc', '#e8c64a', '#f3efdc', '#d96a4a'][i % 4]!;
      c.beginPath();
      c.arc(x, y, (1.6 + r() * 1.4) * u, 0, Math.PI * 2);
      c.fill();
    }

    // The lane: from far on the downs, bending to the round door.
    const ctl: Pt[] = [[w * 0.475, h * 0.655], [w * 0.45, h * 0.7], [w * 0.405, h * 0.765], [w * 0.43, h * 0.83], [w * 0.52, h * 0.868], [w * 0.62, h * 0.885], [door.x - w * 0.02, door.y + door.r * 1.38]];
    const lane = (t: number): { x: number; y: number; half: number } => {
      // Catmull-Rom through the control points.
      const f = clamp(t) * (ctl.length - 1 - 1e-9);
      const i = Math.floor(f);
      const q = f - i;
      const [p0, p1, p2, p3] = [ctl[Math.max(0, i - 1)]!, ctl[i]!, ctl[i + 1]!, ctl[Math.min(ctl.length - 1, i + 2)]!];
      const cr = (a: number, b: number, c2: number, d: number): number => 0.5 * (2 * b + (-a + c2) * q + (2 * a - 5 * b + 4 * c2 - d) * q * q + (-a + 3 * b - 3 * c2 + d) * q * q * q);
      return { x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]), half: (1.5 + Math.pow(clamp((cr(p0[1], p1[1], p2[1], p3[1]) - h * 0.655) / (h * 0.245)), 1.4) * 40 * (t > 0.88 ? 1 - ((t - 0.88) / 0.12) * 0.75 : 1)) * u };
    };
    const edgeL: Pt[] = [];
    const edgeR: Pt[] = [];
    for (let i = 0; i <= 60; i++) {
      const p = lane(i / 60);
      const q = lane(Math.min(1, (i + 1) / 60));
      const o = lane(Math.max(0, (i - 1) / 60));
      const len = Math.hypot(q.x - o.x, q.y - o.y) || 1;
      // Edges lie along the normal, flattened a little: the ground is seen at a slant.
      const [nx, ny] = [-(q.y - o.y) / len, (q.x - o.x) / len];
      edgeL.push([p.x - nx * p.half, p.y - ny * p.half * 0.6]);
      edgeR.push([p.x + nx * p.half, p.y + ny * p.half * 0.6]);
    }
    c.beginPath();
    smooth(c, edgeL);
    smooth(c, edgeR.slice().reverse(), false);
    c.closePath();
    c.fillStyle = P.lane;
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = 1.2 * u;
    c.beginPath();
    smooth(c, edgeL);
    c.moveTo(edgeR[0]![0], edgeR[0]![1]);
    smooth(c, edgeR, false);
    c.stroke();
    // Wheel ruts and pebbles.
    c.strokeStyle = night ? 'rgba(10,14,30,0.55)' : 'rgba(90,64,28,0.5)';
    c.lineWidth = 1 * u;
    for (const off of [-0.38, 0.38]) {
      c.beginPath();
      for (let i = 6; i <= 60; i++) {
        const p = lane(i / 60);
        if (i === 6) c.moveTo(p.x + p.half * off, p.y);
        else c.lineTo(p.x + p.half * off, p.y);
      }
      c.stroke();
    }
    c.fillStyle = night ? 'rgba(120,140,180,0.5)' : 'rgba(110,90,50,0.55)';
    for (let i = 0; i < 70; i++) {
      const p = lane(0.15 + r() * 0.85);
      c.beginPath();
      c.ellipse(p.x + (r() - 0.5) * p.half * 1.6, p.y + (r() - 0.5) * 4, (1 + r()) * u * (0.5 + p.half / 50), (0.6 + r() * 0.5) * u, 0, 0, Math.PI * 2);
      c.fill();
    }

    // The window.
    {
      const { x, y, r: wr } = win;
      c.fillStyle = night ? '#ffcf70' : '#a9c4c8';
      c.strokeStyle = ink;
      c.lineWidth = 2 * u;
      c.beginPath();
      c.arc(x, y, wr * 1.3, 0, Math.PI * 2);
      c.fillStyle = night ? '#2a2018' : '#7b6a49';
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(x, y, wr, 0, Math.PI * 2);
      c.fillStyle = night ? '#ffcf70' : '#a9c4c8';
      c.fill();
      c.lineWidth = 1.4 * u;
      c.stroke();
      c.beginPath();
      c.moveTo(x - wr, y);
      c.lineTo(x + wr, y);
      c.moveTo(x, y - wr);
      c.lineTo(x, y + wr);
      c.stroke();
      // Little sill with a pot of flowers.
      c.fillStyle = night ? '#1c1a22' : '#7b6a49';
      c.fillRect(x - wr * 1.5, y + wr * 1.3, wr * 3, 4 * u);
      c.strokeRect(x - wr * 1.5, y + wr * 1.3, wr * 3, 4 * u);
      c.fillStyle = night ? '#9a5a60' : '#d9544a';
      for (let i = -2; i <= 2; i++) {
        c.beginPath();
        c.arc(x + i * wr * 0.5, y + wr * 1.3 - 2 * u, 2.4 * u, 0, Math.PI * 2);
        c.fill();
      }
    }
    // The door: stone-and-timber ring, planks, strap hinges, brass knob.
    {
      const { x, y, r: dr } = door;
      c.fillStyle = night ? '#241e1c' : '#8c7a56';
      c.strokeStyle = ink;
      c.lineWidth = 2 * u;
      c.beginPath();
      c.arc(x, y, dr * 1.22, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = night ? '#16301f' : '#3f7a44';
      c.beginPath();
      c.arc(x, y, dr, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.clip();
      c.strokeStyle = night ? 'rgba(0,0,0,0.6)' : 'rgba(10,30,12,0.6)';
      c.lineWidth = 1.2 * u;
      c.beginPath();
      for (let i = -4; i <= 4; i++) {
        c.moveTo(x + (i * dr) / 4.5, y - dr);
        c.lineTo(x + (i * dr) / 4.5, y + dr);
      }
      c.stroke();
      c.fillStyle = night ? '#0a0a10' : '#2a2a22';
      for (const dy of [-0.5, 0.5]) c.fillRect(x - dr, y + dr * dy - 3 * u, dr * 2, 6 * u);
      c.restore();
      c.lineWidth = 2 * u;
      c.beginPath();
      c.arc(x, y, dr, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = night ? '#b8872c' : '#e2b343';
      c.beginPath();
      c.arc(x, y + dr * 0.08, dr * 0.13, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 1.2 * u;
      c.stroke();
      // Step and flagstones.
      c.fillStyle = night ? '#252a3a' : '#cfc3a0';
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.ellipse(x - dr * 0.8 + i * dr * 0.5, y + dr * 1.32 + (i % 2) * 3 * u, dr * 0.3, dr * 0.1, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
    }
    // The chimney.
    c.fillStyle = night ? '#241d1d' : '#a65b3a';
    c.strokeStyle = ink;
    c.lineWidth = 1.4 * u;
    c.beginPath();
    c.rect(chimney.x - 9 * u, chimney.y - 34 * u, 18 * u, 38 * u);
    c.fill();
    c.stroke();
    c.beginPath();
    c.rect(chimney.x - 12 * u, chimney.y - 38 * u, 24 * u, 7 * u);
    c.fill();
    c.stroke();
    c.beginPath();
    for (let i = 1; i < 4; i++) {
      c.moveTo(chimney.x - 9 * u, chimney.y - 34 * u + i * 9 * u);
      c.lineTo(chimney.x + 9 * u, chimney.y - 34 * u + i * 9 * u);
    }
    c.stroke();

    // Fence along the near left, posts and two rails.
    c.strokeStyle = ink;
    c.fillStyle = night ? '#1b1a24' : '#b58f5b';
    c.lineWidth = 1.2 * u;
    for (let x = -10 * u; x < w * 0.3; x += 34 * u) {
      const y = h * 0.945 + Math.sin(x / 120) * 3 * u;
      c.beginPath();
      c.rect(x, y - 36 * u, 7 * u, 44 * u);
      c.fill();
      c.stroke();
    }
    for (const dy of [28, 12]) {
      c.beginPath();
      c.moveTo(-10 * u, h * 0.945 - dy * u);
      c.lineTo(w * 0.3 + 20 * u, h * 0.945 - dy * u + 4 * u);
      c.stroke();
    }

    // Vignette of the page.
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.5, w / 2, h / 2, Math.max(w, h) * 0.8);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, night ? 'rgba(0,0,10,0.45)' : 'rgba(80,70,20,0.25)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });

  return (ctx, f) => {
    sky(ctx, f.night);
    stars(ctx, f.t, f.night, '#eef2ff');
    if (f.night > 0.02) {
      glow(ctx, moon.x, moon.y, moon.r * 8, '#a9bde8', 0.45 * f.night);
      ctx.fillStyle = `rgba(238,243,255,${f.night.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(moon.x, moon.y, moon.r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Day: a few unhurried clouds.
    if (f.night < 0.98) {
      for (const cl of clouds) {
        const span = w + 400 * u;
        const x = (((cl.x + f.t * cl.v) % span) + span) % span - 200 * u;
        const a = 0.75 * (1 - f.night);
        for (const [dx, dy, r] of [[0, 0, 60], [-60, 12, 42], [64, 10, 46], [20, -22, 40], [-20, 14, 50]] as const) puff(ctx, x + dx * cl.s * u, cl.y + dy * cl.s * u, r * cl.s * u, r * cl.s * u * 0.55, '#fffaf0', a * 0.6);
      }
    }
    land(ctx, f.night);

    // Warm light from the window and door at night.
    if (f.night > 0.02) {
      const flick = f.animate ? 0.9 + 0.1 * Math.sin(f.t * 2.3 + 1) * Math.sin(f.t * 0.7) : 1;
      glow(ctx, win.x, win.y, win.r * 6, '#ffbf5a', 0.7 * f.night * flick);
      glow(ctx, door.x, door.y, door.r * 5, '#ffc86a', 0.5 * f.night * flick);
      glow(ctx, door.x, door.y + door.r * 1.6, door.r * 4, '#ffb04a', 0.18 * f.night);
      for (const [lx, ly] of lanterns) glow(ctx, lx, ly, 26 * u * (1 + 0.05 * Math.sin(f.t * 2 + lx)), '#ffc65a', 0.85 * f.night);
    }
    // Smoke, always: a thin curl climbing from the chimney and leaning with the wind.
    {
      const puffs = f.animate ? 9 : 6;
      for (let i = 0; i < puffs; i++) {
        const age = ((f.t * 0.09 + i / puffs) % 1 + 1) % 1;
        const x = chimney.x + Math.sin(age * 5 + i) * 10 * u * age + age * 70 * u;
        const y = chimney.y - 44 * u - age * h * 0.24;
        const r = (6 + age * 28) * u;
        puff(ctx, x, y, r, r, f.night > 0.5 ? '#a9b8d6' : '#ece6d2', (1 - age) * 0.95 * (f.night > 0.5 ? 0.5 : 0.85));
      }
    }
    // Fireflies.
    if (f.night > 0.05) {
      const count = f.animate ? flies.length : Math.round(flies.length * 0.6);
      for (let i = 0; i < count; i++) {
        const fl = flies[i]!;
        const x = fl.x + Math.sin(f.t * fl.f + fl.p) * fl.ax + Math.sin(f.t * fl.f * 2.3 + fl.p * 2) * fl.ax * 0.3;
        const y = fl.y + Math.cos(f.t * fl.f * 0.8 + fl.p) * fl.ay;
        const blink = Math.max(0, Math.sin(f.t * fl.b + fl.p * 3));
        glow(ctx, x, y, 11 * u, '#e8ff7a', f.night * (0.25 + 0.75 * blink));
        ctx.fillStyle = `rgba(250,255,190,${(f.night * (0.3 + 0.7 * blink)).toFixed(3)})`;
        ctx.fillRect(x - 1, y - 1, 2 * u, 2 * u);
      }
    }
  };
};
