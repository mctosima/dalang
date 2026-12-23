// The twelve figures, drawn part by part. Every figure faces right. Body canvas: 900 × 1500 units,
// arms: 260 × 460 units with the joint at (130, 60). All shapes are original designs in the
// general idiom of Javanese shadow puppets.
import { CAST } from './cast';
import { BONE, GOLD, Hide, INK, ellipse, mix, ribbon, smooth, spiral, type P, type Pattern } from './pen';

type Face = 'alus' | 'putri' | 'gagah' | 'buta' | 'lucu' | 'sepuh';
interface Look {
  face: Face;
  torso: 'ramping' | 'tegap' | 'gemuk' | 'putri' | 'bungkuk';
  lower: 'dodot' | 'jarik' | 'celana' | 'sarung';
  cloth: Pattern;
}
const LOOKS: Look[] = [
  { face: 'alus', torso: 'ramping', lower: 'dodot', cloth: 'truntum' },
  { face: 'putri', torso: 'putri', lower: 'jarik', cloth: 'kawung' },
  { face: 'gagah', torso: 'tegap', lower: 'sarung', cloth: 'parang' },
  { face: 'sepuh', torso: 'putri', lower: 'jarik', cloth: 'ceplok' },
  { face: 'lucu', torso: 'gemuk', lower: 'sarung', cloth: 'kotak' },
  { face: 'buta', torso: 'gemuk', lower: 'celana', cloth: 'urat' },
  { face: 'putri', torso: 'putri', lower: 'jarik', cloth: 'sisik' },
  { face: 'sepuh', torso: 'ramping', lower: 'jarik', cloth: 'truntum' },
  { face: 'gagah', torso: 'tegap', lower: 'dodot', cloth: 'sisik' },
  { face: 'sepuh', torso: 'bungkuk', lower: 'jarik', cloth: 'anyam' },
  { face: 'gagah', torso: 'tegap', lower: 'dodot', cloth: 'parang' },
  { face: 'alus', torso: 'ramping', lower: 'celana', cloth: 'urat' },
];

const taper = (a: number, b: number, p = 1) => (t: number) => a + (b - a) * t ** p;
const leafy = (w: number, tip = 2) => (t: number) => Math.max(tip, Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)) * w);

const rounded = (t: number) => Math.sqrt(Math.min(1, t * 9 + 0.05)) * Math.sqrt(Math.min(1, (1 - t) * 9 + 0.05));

function curl(h: Hide, pts: P[], w: (t: number) => number, color: string, holes = 11) {
  h.plate(ribbon(pts, w), color, { bands: 3, width: 14, edge: 4, holes, inset: 9, dot: 2.2 });
}

// ---------- behind the body ----------
function back(h: Hide, i: number) {
  const [a, b, , d] = CAST[i].colors;
  switch (i) {
    case 0: // comet tail of cloth
      for (let k = 0; k < 4; k++)
        curl(h, [[350, 590], [230 - k * 26, 640 + k * 50], [150 - k * 12, 760 + k * 70], [190 - k * 30, 880 + k * 86]], leafy(58), k % 2 ? b : a);
      break;
    case 1: // dancing scarf
      curl(h, [[330, 830], [180, 860], [90, 980], [170, 1110], [80, 1240], [120, 1360]], taper(74, 26), b);
      curl(h, [[340, 810], [210, 780], [120, 690], [60, 760]], taper(56, 14), d);
      break;
    case 2: { // the gong on his back
      h.plate(ellipse(270, 730, 215), b, { bands: 6, width: 90, holes: 15, inset: 16, dot: 3.4 });
      h.line(ellipse(270, 730, 168), GOLD, 5).dots(ellipse(270, 730, 150), 17, 0.01, 3.2);
      h.plate(ellipse(270, 730, 112), mix(b, GOLD, 0.45), { bands: 5, width: 50, holes: 14, inset: 14 });
      h.plate(ellipse(270, 730, 46), GOLD, { bands: 4, width: 26, holes: 0 });
      break;
    }
    case 3: { // basket of bottles
      for (let k = 0; k < 4; k++) {
        const x = 130 + k * 62;
        const y = 540 - (k % 2) * 34;
        h.plate(`M${x - 24} ${y + 130}V${y + 20}Q${x - 24} ${y - 8} ${x - 10} ${y - 20}V${y - 62}H${x + 10}V${y - 20}Q${x + 24} ${y - 8} ${x + 24} ${y + 20}V${y + 130}Z`,
          [d, '#e8b84a', b, '#7fae4a'][k], { bands: 3, width: 14, edge: 4, holes: 12, inset: 9, dot: 2.2 });
        h.plate(ellipse(x, y - 66, 13, 9), '#7a5230', { holes: 0, edge: 3, width: 6 });
      }
      h.plate('M80 640Q226 604 372 640L338 850Q226 884 116 850Z', '#b98245', { pattern: 'anyam', scale: 0.8, bands: 4, holes: 14 });
      break;
    }
    case 5: // wild mane down the back
      for (let k = 0; k < 6; k++)
        curl(h, [[330, 430 + k * 34], [200 - k * 8, 470 + k * 62], [110 + k * 6, 560 + k * 74], [150 - k * 12, 660 + k * 72]], leafy(60 - k * 3), mix(a, INK, 0.25));
      break;
    case 6: // firefly wings
      for (const [cx, cy, rx, ry, r] of [[190, 640, 92, 236, -0.55], [170, 900, 74, 178, -1.05], [300, 520, 60, 200, -0.18]] as const) {
        const pts: P[] = Array.from({ length: 16 }, (_, k): P => {
          const t = (k / 16) * Math.PI * 2;
          const x = Math.cos(t) * rx * (1 - 0.32 * Math.sin(t));
          const y = Math.sin(t) * ry;
          return [cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)];
        });
        h.plate(smooth(pts), d, { bands: 5, width: 46, pattern: 'ceplok', scale: 0.9, angle: r, light: '#fff3c4' });
      }
      break;
    case 7: // cloud cape
      for (let k = 0; k < 5; k++) curl(h, spiral(200 + k * 14, 620 + k * 128, 92, 10, 0.4, 1.3), taper(50, 14), k % 2 ? b : a, 13);
      break;
    case 8: // paddle across the back
      h.plate(ribbon([[60, 1180], [420, 420]], () => 26), '#8a5a30', { holes: 0, width: 12 });
      h.plate(smooth([[390, 500], [372, 370], [440, 190], [520, 150], [540, 230], [500, 400], [430, 490]]), '#b9793e', { pattern: 'urat', bands: 4 });
      break;
    case 9: { // spinning wheel
      h.plate(ellipse(220, 800, 180), b, { bands: 3, width: 40, holes: 16, inset: 15 });
      h.cut(ellipse(220, 800, 118));
      for (let k = 0; k < 8; k++) {
        const t = (k / 8) * Math.PI * 2;
        h.line(`M220 800L${220 + Math.cos(t) * 125} ${800 + Math.sin(t) * 125}`, INK, 17);
      }
      break;
    }
    case 10: // round shield
      h.plate(ellipse(250, 800, 190, 226), b, { bands: 5, width: 70, holes: 15, inset: 16 });
      h.plate(ellipse(250, 800, 118, 142), a, { bands: 4, width: 40, pattern: 'ceplok', scale: 0.95 });
      h.plate(ellipse(250, 800, 40, 46), GOLD, { holes: 0, width: 24 });
      break;
    case 11: { // quiver
      for (let k = 0; k < 4; k++) {
        const x = 196 + k * 34;
        h.plate(ribbon([[x + 60, 700], [x - 50, 300 + k * 18]], () => 11), '#8a5a30', { holes: 0, width: 5, edge: 2 });
        h.plate(smooth([[x - 50, 262 + k * 18, 1], [x - 18, 330 + k * 18], [x - 34, 392 + k * 18, 1], [x - 74, 340 + k * 18]]), k % 2 ? d : a, { bands: 3, width: 10, edge: 3, holes: 0 });
      }
      h.plate('M212 560L364 520L420 850Q356 900 292 876Z', b, { pattern: 'kawung', scale: 0.7 });
    }
  }
}

// ---------- cloth and legs ----------
function foot(h: Hide, x: number, y: number, skin: string, big = 1) {
  h.plate(smooth([[x - 26, y - 80], [x + 24, y - 80], [x + 30, y - 24], [x + 96 * big, y - 2], [x + 118 * big, y + 16], [x + 60, y + 24], [x - 30, y + 24], [x - 42, y - 2]]),
    skin, { bands: 3, width: 14, edge: 4, holes: 0 });
  h.plate(ribbon([[x - 34, y - 62], [x, y - 52], [x + 34, y - 62]], () => 20), GOLD, { holes: 9, inset: 9, dot: 2, edge: 3, width: 8 });
  for (let k = 0; k < 4; k++) h.cut(`M${x + 58 * big + k * 13} ${y + 4 + k * 2}l9 10`, 2.4);
}

function lower(h: Hide, i: number) {
  const [a, b, skin] = CAST[i].colors;
  const face = i === 4 ? '#e9b27a' : skin;
  const { lower: kind, cloth } = LOOKS[i];
  if (kind === 'dodot') {
    h.plate(ribbon([[360, 960], [330, 1160], [300, 1370]], taper(116, 58)), face, { bands: 4, width: 26, holes: 0 });
    h.plate(ribbon([[500, 960], [570, 1160], [590, 1370]], taper(124, 60)), face, { bands: 4, width: 26, holes: 0 });
    foot(h, 296, 1420, face);
    foot(h, 592, 1420, face);
    curl(h, [[330, 900], [190, 960], [90, 1090], [130, 1230], [60, 1320]], taper(150, 26), b);
    h.plate(smooth([[318, 806, 1], [560, 806, 1], [640, 930], [668, 1090], [610, 1180, 1], [520, 1120], [440, 1190, 1], [360, 1120], [262, 1180, 1], [240, 1040], [270, 900]]), a,
      { pattern: cloth, bands: 5, width: 34 });
    h.plate(smooth([[455, 830], [520, 860], [530, 1060], [490, 1290, 1], [440, 1060]]), b, { bands: 4, holes: 12 });
  } else if (kind === 'jarik') {
    curl(h, [[330, 1180], [220, 1290], [120, 1370], [40, 1400]], taper(120, 20), b);
    foot(h, 420, 1424, face, 0.8);
    foot(h, 540, 1424, face, 0.8);
    h.plate(smooth([[322, 806, 1], [548, 806, 1], [606, 940], [600, 1140], [626, 1386, 1], [470, 1402], [300, 1386, 1], [306, 1180], [268, 960]]), a,
      { pattern: cloth, bands: 5, width: 36 });
    for (let k = 0; k < 3; k++)
      h.plate(ribbon([[540 - k * 24, 840], [572 - k * 22, 1080], [604 - k * 26, 1380]], taper(20, 42)), k % 2 ? a : b, { bands: 3, width: 12, holes: 15, inset: 11, edge: 4, dot: 2.2 });
  } else if (kind === 'sarung') {
    h.plate(ribbon([[370, 1120], [350, 1370]], taper(84, 60)), face, { holes: 0 });
    h.plate(ribbon([[520, 1120], [540, 1370]], taper(84, 60)), face, { holes: 0 });
    foot(h, 350, 1420, face, 1.05);
    foot(h, 545, 1420, face, 1.05);
    h.plate(smooth([[290, 806, 1], [586, 806, 1], [650, 960], [660, 1210, 1], [450, 1240], [236, 1210, 1], [244, 960]]), a, { pattern: cloth, bands: 4, width: 32, scale: 1.1 });
    h.plate(smooth([[420, 820], [560, 830], [600, 1000], [560, 1200, 1], [480, 1040]]), b, { bands: 4, holes: 13 });
  } else {
    h.plate(ribbon([[360, 1180], [330, 1370]], taper(74, 56)), face, { holes: 0 });
    h.plate(ribbon([[540, 1180], [580, 1370]], taper(74, 56)), face, { holes: 0 });
    foot(h, 326, 1420, face, i === 5 ? 1.25 : 1);
    foot(h, 584, 1420, face, i === 5 ? 1.25 : 1);
    h.plate(smooth([[300, 806, 1], [580, 806, 1], [660, 960], [650, 1150], [620, 1230, 1], [500, 1226, 1], [446, 1010], [400, 1226, 1], [280, 1230, 1], [240, 1130], [246, 940]]), a,
      { pattern: cloth, bands: 5, width: 34 });
    curl(h, [[330, 850], [220, 930], [180, 1060], [90, 1100]], taper(80, 18), b);
  }
  // belt and hanging pendant
  h.plate(ribbon([[306, 812], [440, 838], [572, 812]], () => 46), GOLD, { bands: 3, width: 16, holes: 13, inset: 12 });
  h.plate(smooth([[440, 806], [492, 852], [440, 926, 1], [388, 852]]), b, { holes: 10, inset: 10, width: 14 }).flower(440, 852, 17);
}

// ---------- torso ----------
function torso(h: Hide, i: number) {
  const [a, b, skin, d] = CAST[i].colors;
  const s = i === 4 ? '#e9b27a' : skin;
  const kind = LOOKS[i].torso;
  const shape: Record<Look['torso'], P[]> = {
    ramping: [[398, 500], [476, 500], [520, 540], [610, 548], [628, 590], [556, 660], [506, 760], [560, 830], [320, 830], [374, 760], [328, 660], [262, 600], [276, 552], [360, 538]],
    tegap: [[394, 496], [486, 496], [540, 536], [650, 540], [676, 596], [590, 690], [540, 770], [584, 830], [300, 830], [348, 770], [292, 690], [214, 604], [234, 546], [346, 534]],
    gemuk: [[390, 500], [490, 500], [548, 544], [640, 560], [672, 620], [690, 730], [640, 840], [280, 840], [250, 730], [240, 620], [262, 560], [340, 540]],
    putri: [[402, 500], [470, 500], [508, 546], [580, 560], [594, 600], [540, 660], [500, 750], [552, 830], [324, 830], [382, 750], [340, 660], [286, 606], [300, 562], [364, 544]],
    bungkuk: [[420, 520], [500, 520], [530, 566], [590, 590], [590, 640], [540, 720], [550, 830], [310, 830], [300, 740], [262, 660], [266, 590], [340, 540]],
  };
  h.plate(smooth(shape[kind]), s, { bands: 5, width: 40, holes: 0 });
  if (kind === 'putri' || kind === 'bungkuk') {
    h.plate(smooth([[322, 640, 1], [440, 676], [566, 634, 1], [520, 740], [556, 822, 1], [440, 838], [322, 822, 1], [368, 740]]), b, { pattern: 'truntum', scale: 0.8, bands: 4 });
  } else if (kind === 'gemuk') {
    h.cut(ellipse(470, 742, 8, 11));
    h.cut('M350 690Q440 720 560 684', 3.5).cut('M340 790Q450 826 600 780', 3.5);
  } else {
    h.cut('M392 640Q440 664 494 638', 3.5).cut('M442 670V790', 3);
  }
  if (i === 5) for (let k = 0; k < 14; k++) h.cut(`M${330 + (k % 7) * 40} ${600 + (k > 6 ? 40 : 0)}q8 14 2 26`, 3);
  // collar: three rows of pierced gold
  h.plate(smooth([[352, 520], [440, 560], [530, 520], [600, 566], [530, 640], [440, 678], [350, 640], [286, 570]]), GOLD, { bands: 3, width: 20, holes: 12, inset: 12 });
  h.plate(smooth([[372, 524], [440, 552], [512, 524], [552, 562], [500, 612], [440, 634], [382, 612], [330, 566]]), a, { bands: 3, width: 16, holes: 11, inset: 10 });
  h.flower(440, 592, 20, 8, d);
  h.plate(ribbon([[404, 470], [440, 492], [480, 470]], () => 34), GOLD, { holes: 10, inset: 9, width: 10, dot: 2.2 });
}

// ---------- head ----------
const HEADS: Record<Face, P[]> = {
  alus: [[420, 262], [520, 262], [562, 316], [682, 396, 1], [612, 404], [622, 420, 1], [596, 426, 1], [606, 444], [574, 476], [506, 484], [488, 540], [402, 540], [400, 440], [372, 350]],
  putri: [[424, 268], [512, 268], [552, 322], [654, 398, 1], [598, 404], [608, 420, 1], [586, 426, 1], [594, 442], [562, 472], [500, 480], [478, 540], [408, 540], [404, 440], [380, 350]],
  gagah: [[412, 256], [530, 262], [566, 314], [648, 344], [688, 384], [664, 412], [622, 414], [640, 432, 1], [606, 440, 1], [622, 462], [588, 502], [512, 506], [494, 550], [392, 550], [390, 440], [366, 346]],
  buta: [[380, 236], [530, 236], [580, 300], [640, 300], [708, 338], [700, 398], [646, 412], [690, 424, 1], [640, 446, 1], [680, 486, 1], [620, 536], [520, 544], [500, 566], [380, 566], [362, 440], [340, 330]],
  lucu: [[396, 246], [520, 246], [572, 304], [610, 316], [676, 340], [684, 396], [630, 410], [650, 424, 1], [606, 440, 1], [636, 462], [606, 512], [530, 526], [496, 552], [390, 552], [372, 450], [350, 340]],
  sepuh: [[416, 258], [520, 258], [560, 318], [640, 356], [672, 420, 1], [614, 408], [604, 426, 1], [580, 432, 1], [622, 452], [604, 486], [514, 492], [488, 542], [398, 542], [396, 440], [372, 346]],
};

function head(h: Hide, i: number) {
  const { face } = LOOKS[i];
  const skin = CAST[i].colors[2];
  h.plate(smooth(HEADS[face]), skin, { bands: 4, width: 24, edge: 4, holes: 0 });
  const eye = (x: number, y: number, round: number) => {
    if (round) {
      h.fill(ellipse(x, y, round), BONE).line(ellipse(x, y, round), INK, 4).line(ellipse(x, y, round + 7), GOLD, 3);
      h.cut(`M${x - round - 8} ${y}a${round + 8} ${round + 8} 0 0 1 ${2 * round + 14} -4`, 4);
      h.fill(ellipse(x + round * 0.25, y, round * 0.5), INK).fill(ellipse(x + round * 0.4, y - round * 0.2, round * 0.14), BONE);
    } else {
      const d = `M${x - 42} ${y - 12}Q${x - 4} ${y - 34} ${x + 44} ${y + 16}Q${x} ${y + 12} ${x - 42} ${y - 12}Z`;
      h.fill(d, BONE).line(d, INK, 4).cut(`M${x - 50} ${y - 20}Q${x - 6} ${y - 48} ${x + 50} ${y + 6}`, 4);
      h.fill(ellipse(x + 4, y - 8, 8, 10), INK);
    }
  };
  const brow = (x: number, y: number, w: number) => h.line(`M${x - 40} ${y}Q${x} ${y - 26} ${x + 44} ${y + 12}`, INK, w);
  switch (face) {
    case 'alus':
    case 'putri':
      eye(520, 352, 0);
      brow(520, 312, face === 'alus' ? 7 : 5);
      h.cut('M556 422Q580 430 602 424', 3.6).line('M560 436Q580 444 598 436', '#a03324', 6).cut('M622 392l14 4', 3.4);
      if (face === 'putri') h.fill(ellipse(560, 330, 5), '#c23a2a');
      break;
    case 'gagah':
      eye(532, 346, 19);
      brow(530, 300, 11);
      h.line('M668 408Q610 402 566 420Q540 432 520 418', INK, 13).cut('M560 442Q590 450 620 440', 4).cut('M640 392q14 -2 18 8', 3.6);
      h.cut('M470 470Q520 492 570 484', 3);
      break;
    case 'buta':
      eye(540, 326, 34);
      brow(536, 268, 18);
      h.fill('M560 420L694 424L648 446L684 488Q620 500 556 462Z', '#5a120c');
      for (let k = 0; k < 5; k++) h.fill(`M${574 + k * 22} 424l9 22l9 -22Z`, BONE);
      h.fill('M600 484l14 -44l16 42Z', BONE).line('M600 484l14 -44l16 42', INK, 3);
      h.cut('M660 372q20 -6 26 10', 5).cut('M560 408Q620 392 690 412', 4);
      break;
    case 'lucu':
      eye(536, 336, 17);
      brow(532, 286, 9);
      h.plate(ellipse(646, 368, 40, 36), '#e0533a', { holes: 0, width: 18, edge: 3 });
      h.fill('M540 432Q600 470 650 428Q640 500 580 496Q548 480 540 432Z', '#7a1c12');
      for (let k = 0; k < 3; k++) h.fill(`M${572 + k * 24} 448h15v14h-15Z`, BONE);
      h.cut('M536 428Q596 462 652 422', 4).fill(ellipse(520, 424, 24, 17), '#e98b6a');
      break;
    case 'sepuh':
      eye(524, 350, 0);
      brow(520, 306, 9);
      for (let k = 0; k < 3; k++) h.cut(`M${482 + k * 6} ${386 + k * 16}q24 10 40 2`, 2.8);
      h.cut('M556 432Q580 442 602 432', 4).cut('M470 292q30 -12 60 0', 2.6);
  }
  // ear with a flower ornament
  h.plate(smooth([[424, 352], [452, 340], [462, 380], [444, 424], [424, 402]]), skin, { holes: 0, width: 10, edge: 3 });
  h.flower(432, 440, 17, 7, CAST[i].colors[3]);
}

// ---------- headdress ----------
function crown(h: Hide, i: number) {
  const [a, b, , d] = CAST[i].colors;
  const hair = '#231510';
  const band = () => {
    h.plate(ribbon([[372, 300], [450, 246], [556, 280]], () => 44), GOLD, { bands: 3, width: 14, holes: 12, inset: 11 });
    h.plate(smooth([[528, 262, 1], [548, 200], [586, 162, 1], [590, 220], [572, 286, 1]]), b, { holes: 10, inset: 9, width: 14 });
  };
  const star = (x: number, y: number, r: number, color: string, n = 8) => {
    const pts = Array.from({ length: n * 2 }, (_, k) => {
      const t = (k / (n * 2)) * Math.PI * 2 - Math.PI / 2;
      const q = k % 2 ? r * 0.45 : r;
      return `${x + Math.cos(t) * q} ${y + Math.sin(t) * q}`;
    });
    h.plate(`M${pts.join('L')}Z`, color, { holes: 0, width: r * 0.4, edge: 4 }).flower(x, y, r * 0.3, 6);
  };
  switch (i) {
    case 0: // hair swept into one great curl that carries a star
      curl(h, [...spiral(300, 176, 14, 128, -0.6, -1.25).slice(0, -2), [430, 236], [470, 268]] as P[], taper(30, 104), hair, 13);
      band();
      star(300, 176, 62, d);
      break;
    case 1: // bun with garlands
      h.plate(ellipse(334, 262, 96, 88), hair, { bands: 5, width: 44, holes: 13, inset: 14, light: '#3d2418' });
      for (let k = 0; k < 7; k++) h.flower(262 + k * 25, 190 - Math.sin((k / 6) * Math.PI) * 62, 17, 7, k % 2 ? BONE : d);
      for (let s = 0; s < 2; s++) for (let k = 0; k < 9; k++) h.plate(ellipse(276 + s * 34 - k * 3, 340 + k * 26, 11, 13), k % 3 ? BONE : d, { holes: 0, width: 6, edge: 3 });
      band();
      break;
    case 2: // knotted head cloth
      h.plate(smooth([[360, 330], [352, 230], [420, 168], [520, 190], [572, 270], [560, 306, 1], [470, 268]]), a, { pattern: 'parang', scale: 0.8 });
      curl(h, [[380, 210], [320, 130], [250, 120], [222, 60]], leafy(72), b);
      curl(h, [[372, 240], [280, 210], [204, 236], [160, 200]], leafy(62), a);
      h.plate(ribbon([[366, 318], [460, 262], [564, 296]], () => 36), b, { holes: 11, inset: 10, width: 12 });
      break;
    case 3: // market head scarf
      h.plate(smooth([[356, 340], [330, 236], [400, 160], [500, 176], [566, 270], [552, 304, 1], [470, 270], [410, 330]]), d, { pattern: 'ceplok', scale: 0.8 });
      curl(h, [[366, 330], [312, 380], [300, 470]], taper(66, 14), d);
      curl(h, [[366, 316], [280, 330], [232, 400]], taper(54, 10), b);
      break;
    case 4: // glass chimney of a lamp, flame inside
      h.plate(smooth([[380, 306], [384, 236], [440, 212], [512, 226], [548, 280], [532, 306, 1]]), b, { pattern: 'kotak', scale: 0.8 });
      h.plate('M404 222Q360 160 410 100Q424 78 420 20H496Q492 78 508 100Q556 160 514 224Z', '#cfe3df', { bands: 3, width: 20, holes: 13, inset: 12 });
      h.cut('M460 196Q418 160 456 96Q500 150 460 196Z');
      h.plate(ribbon([[396, 224], [460, 236], [522, 226]], () => 30), GOLD, { holes: 10, inset: 9, width: 10 });
      break;
    case 5: // wild curls and small horns
      for (let k = 0; k < 9; k++) {
        const t = -2.95 + k * 0.3;
        curl(h, [[440, 290], [440 + Math.cos(t) * 130, 270 + Math.sin(t) * 120], ...spiral(440 + Math.cos(t) * 200, 262 + Math.sin(t) * 176, 40, 8, t, 1)], taper(62, 14), k % 2 ? hair : '#4a2a18', 14);
      }
      curl(h, [[500, 226], [548, 170], [540, 96]], taper(44, 6), BONE, 0);
      band();
      break;
    case 6: // antennae and a small crown
      curl(h, spiral(604, 70, 40, 6, 2.4, 1.2).reverse().concat([[560, 130], [520, 230]]) as P[], taper(10, 24), a, 0);
      curl(h, spiral(480, 40, 38, 6, 2.4, 1.2).reverse().concat([[450, 110], [452, 230]]) as P[], taper(10, 24), a, 0);
      h.plate(ellipse(350, 290, 74, 84), hair, { bands: 4, width: 36, holes: 13, inset: 13, light: '#33241a' });
      for (let k = 0; k < 5; k++)
        h.plate(smooth([[384 + k * 34, 270 - k * 4, 1], [376 + k * 36, 200], [404 + k * 36, 128 + Math.abs(k - 2) * 22, 1], [426 + k * 34, 200], [416 + k * 34, 270, 1]]), k % 2 ? b : d, { holes: 10, inset: 9, width: 14, edge: 4 });
      band();
      break;
    case 7: // layered turban
      for (let k = 0; k < 5; k++)
        h.plate(ribbon([[352 + k * 8, 316 - k * 34], [450, 236 - k * 36], [566 - k * 12, 300 - k * 40]], () => 58), k % 2 ? b : a, { holes: 13, inset: 13, width: 18 });
      h.plate(smooth([[430, 120], [470, 60], [500, 20, 1], [512, 90], [486, 136]]), d, { holes: 10, inset: 9 });
      break;
    case 8: // hat like a small sail boat
      h.plate(smooth([[300, 232, 1], [450, 262], [640, 218, 1], [580, 312], [450, 326], [350, 306]]), '#8a5a30', { pattern: 'urat', scale: 0.8 });
      h.plate(smooth([[440, 236, 1], [430, 120], [470, 14, 1], [560, 110], [590, 214, 1]]), b, { bands: 4, holes: 13, pattern: 'truntum', scale: 0.9 });
      h.plate(smooth([[424, 236, 1], [414, 130], [440, 40, 1], [360, 130], [326, 222, 1]]), d, { bands: 4, holes: 13 });
      break;
    case 9: // grey bun crossed by spindles
      h.plate(smooth([[368, 340], [348, 250], [410, 196], [500, 210], [560, 282], [470, 268], [410, 330]]), '#b9b2a6', { bands: 5, width: 26, holes: 13 });
      for (const [x, y] of [[180, 120], [260, 60]] as const) {
        h.plate(ribbon([[x, y], [440, 330 - (x - 180) * 0.5]], taper(8, 14)), '#8a5a30', { holes: 0, width: 6, edge: 3 });
        h.plate(ellipse(x + 26, y + 22, 34, 24), d, { bands: 3, width: 12, holes: 9, inset: 8 });
      }
      h.plate(ellipse(322, 250, 80, 72), '#a49c90', { bands: 5, width: 34, holes: 12, inset: 12 });
      break;
    case 10: // buffalo horns
      for (const s of [0, 1])
        curl(h, [[440 + s * 44, 236], [330 + s * 220, 190], [250 + s * 370, 90], [300 + s * 330, 0]], taper(84, 8), s ? '#5a4a3c' : '#453a32', 16);
      h.plate(smooth([[364, 330], [366, 220], [440, 160], [530, 186], [576, 280], [548, 308, 1], [460, 280]]), a, { pattern: 'sisik', scale: 0.8 });
      band();
      break;
    case 11: // crown of leaves
      for (let k = 0; k < 7; k++) {
        const t = -2.75 + k * 0.36;
        const c = Math.cos(t);
        const s = Math.sin(t);
        const line: P[] = [[450 + c * 40, 280 + s * 40], [450 + c * 140, 270 + s * 130], [450 + c * 236, 280 + s * 250]];
        h.plate(ribbon(line, leafy(74, 1)), k % 2 ? a : d, { bands: 4, width: 20, holes: 12, inset: 11 });
        h.cut(smooth(line, false), 3);
      }
      band();
  }
  if (i === 7) // beard
    for (let k = 0; k < 4; k++) curl(h, [[600 - k * 26, 474], [610 - k * 24, 560], [570 - k * 30, 650 + k * 12], [600 - k * 34, 730 - k * 20]], taper(44, 6), '#e8e4d8', 14);
}

/** The horn rod that holds the figure, seen through the leather. */
export const ROD: P[] = [[452, 420], [436, 560], [452, 760], [434, 960], [450, 1160], [440, 1380], [440, 1500]];

export function drawBody(h: Hide, i: number) {
  back(h, i);
  lower(h, i);
  torso(h, i);
  head(h, i);
  crown(h, i);
  h.finish();
}

// ---------- arms: joint at (130, 60) ----------
export const ARM = { upper: 250, fore: 236 };
export function drawUpperArm(h: Hide, i: number) {
  const [a, , skin, d] = CAST[i].colors;
  const s = i === 4 ? '#e9b27a' : skin;
  const thick = i === 5 || i === 4 ? 1.35 : 1;
  h.plate(ribbon([[130, 14], [136, 150], [130, 60 + ARM.upper + 22]], (t) => rounded(t) * (68 - 26 * t) * thick), s, { bands: 4, width: 20, holes: 0 });
  h.plate(ribbon([[96, 146], [132, 160], [168, 146]], () => 38), GOLD, { holes: 10, inset: 10, width: 12 });
  h.plate(smooth([[110, 150, 1], [92, 100], [132, 56, 1], [172, 100], [154, 150, 1]]), a, { holes: 10, inset: 9, width: 14 }).flower(132, 118, 13, 7, d);
  h.finish();
}

export function drawForearm(h: Hide, i: number, prop: boolean) {
  const [a, b, skin, d] = CAST[i].colors;
  const s = i === 4 ? '#e9b27a' : skin;
  const thick = i === 5 || i === 4 ? 1.35 : 1;
  const y = 60 + ARM.fore;
  if (prop) heldThing(h, i, 130, y + 26, [a, b, d]);
  h.plate(ribbon([[130, 36], [126, 160], [130, y]], (t) => rounded(t) * (46 - 16 * t) * thick), s, { bands: 4, width: 16, holes: 0 });
  // long, elegant fingers; a closed hand when it holds something
  if (prop) h.plate(smooth([[112, y - 6], [150, y - 6], [160, y + 26], [142, y + 54], [112, y + 52], [102, y + 24]]), s, { bands: 3, width: 12, holes: 0, edge: 4 }).cut(`M110 ${y + 18}h40M108 ${y + 32}h42`, 2.4);
  else {
    h.plate(smooth([[114, y - 8], [148, y - 8], [156, y + 28], [138, y + 46], [112, y + 40]]), s, { bands: 3, width: 12, holes: 0, edge: 4 });
    for (let k = 0; k < 4; k++) curl(h, [[118 + k * 9, y + 30], [122 + k * 12, y + 74 + k * 4], [146 + k * 15, y + 112 - k * 8]], taper(14 * thick, 5), s, 0);
    curl(h, [[148, y + 6], [176, y + 24], [190, y + 54]], taper(15 * thick, 5), s, 0);
  }
  for (const q of [0, 22]) h.plate(ribbon([[104, y - 44 + q], [130, y - 36 + q], [156, y - 44 + q]], () => 17), GOLD, { holes: 8, inset: 7, width: 7, dot: 1.8, edge: 3 });
  h.finish();
}

/** The object in the hand lies across the forearm, so it stands upright when the elbow bends. */
function heldThing(h: Hide, i: number, x: number, y: number, [a, b, d]: string[]) {
  const wood = '#8a5a30';
  const stick = (from: number, to: number, w = 14) => h.plate(`M${x + from} ${y - w / 2}H${x + to}V${y + w / 2}H${x + from}Z`, wood, { holes: 0, width: 6, edge: 3 });
  switch (i) {
    case 1: // folding fan
      for (let k = 0; k < 7; k++) h.plate(ribbon([[x, y], [x + Math.cos(-0.75 + k * 0.25) * 112, y + Math.sin(-0.75 + k * 0.25) * 112]], taper(8, 34)), k % 2 ? a : d, { holes: 12, inset: 10, width: 9, edge: 3, dot: 2 });
      break;
    case 2: // mallet
      stick(-50, 80);
      h.plate(ellipse(x + 92, y, 30, 38), b, { holes: 9, inset: 9, width: 14 });
      break;
    case 6: // lantern
      stick(-30, 60, 10);
      h.plate(smooth([[x + 50, y - 34], [x + 84, y - 44], [x + 118, y - 26], [x + 118, y + 26], [x + 84, y + 44], [x + 50, y + 34]]), d, { holes: 11, inset: 9, width: 14 }).cut(ellipse(x + 86, y, 14, 20));
      break;
    case 7: // staff with a drop of dew
      stick(-110, 96, 13);
      h.plate(smooth([[x + 90, y - 22], [x + 126, y, 1], [x + 90, y + 22], [x + 72, y]]), d, { holes: 0, width: 12 });
      break;
    case 9: // spindle
      stick(-60, 100, 9);
      h.plate(smooth([[x - 6, y - 8], [x + 36, y - 28], [x + 78, y - 8], [x + 78, y + 8], [x + 36, y + 28], [x - 6, y + 8]]), a, { holes: 10, inset: 9, width: 12 });
      break;
    case 10: // spear head
      stick(-112, 60);
      h.plate(smooth([[x + 54, y - 20], [x + 126, y, 1], [x + 54, y + 20], [x + 66, y]]), '#c9ccd0', { holes: 0, width: 10 });
      break;
    default: // a flower stem
      stick(-40, 60, 9);
      h.flower(x + 78, y, 26, 9, i === 0 ? d : b);
  }
}
