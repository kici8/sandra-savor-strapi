'use strict';

const path = require('node:path');
const sharp = require('sharp');
const { camera, lights } = require('./scene.json');

/**
 * Hangs a work on the wall of the room with the brick vault, to scale.
 *
 * The room never changes: wall.jpg is its picture, empty, and scene.json what
 * was measured of it once with a 3D scan: where the camera stood, and how much
 * light reaches the wall from each direction. Everything here is in cm, on the
 * wall: x to the right of the picture's middle, z up, y towards the wall. The
 * README says where the picture comes from.
 */

const WALL = path.join(__dirname, 'wall.jpg');

/** How high the middle of a work hangs from the floor. */
const HANGING_HEIGHT = 158;
/** The bare wall between the curtains, with some air around the work. */
const LARGEST = { width: 160, height: 180 };
/** For works with no depth in the CMS. */
const DEFAULT_DEPTH = 2;
/** Air behind a work, between it and the wall. */
const OFF_THE_WALL = 0.4;

/** A strip of wood around the work, which stands inside without touching it. */
const FRAME = { width: 1, gap: 0.5, protrusion: 0.4 };
/** Linear RGB, against the wall's white. */
const WOODS = { OAK: [0.62, 0.385, 0.19], WALNUT: [0.235, 0.135, 0.085] };
const GAP_COLOR = [0.03, 0.022, 0.015];

/** How far from the work its shadow is worked out, and every how many px: it's
 * so soft that what's in between can be guessed. */
const SHADOW = { reach: 45, step: 4 };
/** Points per px side: many along the edges, few inside. */
const SAMPLES = { edge: 5, inside: 2 };

/** The room's own exposure. */
const EXPOSURE = 0.97 * 2 ** -0.18;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const toByte = (v) => Math.round(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 255);

// The room's picture has its highlights compressed: to darken the wall, back to
// the light that was there, and then compress again.
const KNEE = 0.5;
const ROOM_ABOVE = 0.36;
const compress = (v) =>
  v > KNEE ? KNEE + ROOM_ABOVE * (1 - Math.exp((KNEE - v) / ROOM_ABOVE)) : v;
const expand = (v) =>
  v > KNEE ? KNEE - ROOM_ABOVE * Math.log(Math.max(1e-3, 1 - (v - KNEE) / ROOM_ABOVE)) : v;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Where a point of the room, in cm, falls on the picture, in px. */
function project(x, y, z) {
  const { position, axes, focal, center, distortion } = camera;
  const d = [x / 100 - position[0], y / 100 - position[1], z / 100 - position[2]];
  const [a, b, c] = [0, 1, 2].map((i) => axes[0][i] * d[0] + axes[1][i] * d[1] + axes[2][i] * d[2]);
  const [u, v] = [a / c, b / c];
  const k = 1 + distortion * (u * u + v * v);
  return [focal * u * k + center[0], focal * v * k + center[1]];
}

/** The perspective that takes four points to four others. */
function homography(from, to) {
  const m = from.flatMap(([x, y], i) => {
    const [u, v] = to[i];
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ];
  });
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const k = m[row][col] / m[col][col];
      for (let i = col; i < 9; i++) m[row][i] -= k * m[col][i];
    }
  }
  return m.map((row, i) => row[8] / row[i]);
}

/** A rectangle parallel to the wall, `distance` in front of it: its corners on
 * the picture, and back from a px to cm from its middle. */
function rectangle(width, height, distance) {
  const corners = [
    [-width / 2, height / 2],
    [width / 2, height / 2],
    [width / 2, -height / 2],
    [-width / 2, -height / 2],
  ];
  const px = corners.map(([x, z]) => project(x, -distance, HANGING_HEIGHT + z));
  const h = homography(px, corners);
  const xs = px.map(([x]) => x);
  const ys = px.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
    toCm(x, y) {
      const w = h[6] * x + h[7] * y + 1;
      return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
    },
  };
}

/** How much light is left on the wall, 0-1, at some cm from the middle of a
 * box hanging there. Each light draws the box's shadow sideways: all of them
 * together make it soft. */
function shadowOf(width, height, depth) {
  const RAYS = 45;
  const rays = lights.flatMap(([dx, dz, strength]) => {
    const slope = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);
    // A small fan for each light, or its shadow would have an edge.
    return Array.from({ length: RAYS }, (_, i) => {
      const s = slope * (0.72 + (0.6 * (i + 0.5)) / RAYS) * depth;
      const a = angle + 0.52 * (((i * 0.618034) % 1) - 0.5);
      return [s * Math.cos(a) || 1e-6, s * Math.sin(a) || 1e-6, strength / RAYS];
    });
  });
  return (x, z) => {
    let dark = 0;
    for (const [dx, dz, strength] of rays) {
      const x0 = (x - width / 2) / dx;
      const x1 = (x + width / 2) / dx;
      const z0 = (z - height / 2) / dz;
      const z1 = (z + height / 2) / dz;
      const enters = Math.max(Math.min(x0, x1), Math.min(z0, z1), 0);
      const leaves = Math.min(Math.max(x0, x1), Math.max(z0, z1), 1);
      if (leaves >= enters) dark += strength;
    }
    return Math.max(0.2, Math.min(1, 1.015 - dark) ** 1.7);
  };
}

const random = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The wood's grain, 0-1: long along the strip, thin across it. */
function grain(across, along) {
  const x = across * 4.2;
  const y = along * 0.12;
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [a, b] = [x - i, y - j];
  return (
    (random(i, j) * (1 - a) + random(i + 1, j) * a) * (1 - b) +
    (random(i, j + 1) * (1 - a) + random(i + 1, j + 1) * a) * b
  );
}

/**
 * @param {object} work
 * @param {Buffer} work.image  the work alone, straight on, cropped at its edges
 * @param {number} work.width  cm, like height and depth
 * @param {number} work.height
 * @param {number} [work.depth]
 * @param {'NONE' | 'OAK' | 'WALNUT'} [work.frame]
 * @returns {Promise<Buffer>} a JPEG
 */
async function renderRoom({ image, width, height, depth, frame }) {
  const thickness = depth || DEFAULT_DEPTH;
  const wood = WOODS[frame];
  const border = wood ? FRAME.width + FRAME.gap : 0;
  const outerWidth = width + 2 * border;
  const outerHeight = height + 2 * border;
  const outerDepth = thickness + (wood ? FRAME.protrusion : 0);

  const art = rectangle(width, height, thickness + OFF_THE_WALL);
  const front = rectangle(outerWidth, outerHeight, outerDepth + OFF_THE_WALL);
  const around = rectangle(outerWidth + 2 * SHADOW.reach, outerHeight + 2 * SHADOW.reach, 0);

  const room = await sharp(WALL).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data } = room;
  const { width: W, height: H } = room.info;

  // The work, twice as large as it will be there.
  const artWidth = Math.max(2, Math.round((art.right - art.left) * 2));
  const artHeight = Math.max(2, Math.round((artWidth * height) / width));
  const pixels = await sharp(image)
    .rotate()
    .resize(artWidth, artHeight, { fit: 'fill' })
    .flatten({ background: '#fff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const artColor = (u, v, channel) => {
    const x = clamp(u * artWidth - 0.5, 0, artWidth - 1.001);
    const y = clamp(v * artHeight - 0.5, 0, artHeight - 1.001);
    const a = x % 1;
    const b = y % 1;
    const i = (Math.floor(y) * artWidth + Math.floor(x)) * 3 + channel;
    const below = i + artWidth * 3;
    return (
      (LINEAR[pixels[i]] * (1 - a) + LINEAR[pixels[i + 3]] * a) * (1 - b) +
      (LINEAR[pixels[below]] * (1 - a) + LINEAR[pixels[below + 3]] * a) * b
    );
  };

  // The wall is a little brighter on one side: so are the work and its frame.
  const wallLight = (from) => {
    let sum = 0;
    let count = 0;
    for (let y = Math.floor(front.top); y < front.bottom; y += 2) {
      for (let x = Math.floor(from); x < from + 40; x += 2) {
        sum += expand(LINEAR[data[(y * W + x) * 3 + 1]]);
        count += 1;
      }
    }
    return sum / count;
  };
  const lightLeft = wallLight(front.left - 75);
  const lightRight = wallLight(front.right + 35);
  const lightMiddle = (lightLeft + lightRight) / 2;

  const x0 = clamp(Math.floor(around.left), 0, W);
  const x1 = clamp(Math.ceil(around.right), 0, W);
  const y0 = clamp(Math.floor(around.top), 0, H);
  const y1 = clamp(Math.ceil(around.bottom), 0, H);

  const shadow = shadowOf(outerWidth, outerHeight, outerDepth);
  const cols = Math.ceil((x1 - x0) / SHADOW.step) + 2;
  const rows = Math.ceil((y1 - y0) / SHADOW.step) + 2;
  const shadows = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      shadows[row * cols + col] = shadow(
        ...around.toCm(x0 + col * SHADOW.step, y0 + row * SHADOW.step),
      );
    }
  }
  const shadowAt = (x, y) => {
    const u = (x - x0) / SHADOW.step;
    const v = (y - y0) / SHADOW.step;
    const a = u % 1;
    const b = v % 1;
    const i = Math.floor(v) * cols + Math.floor(u);
    return (
      (shadows[i] * (1 - a) + shadows[i + 1] * a) * (1 - b) +
      (shadows[i + cols] * (1 - a) + shadows[i + cols + 1] * a) * b
    );
  };

  const color = [0, 0, 0];
  const sum = [0, 0, 0];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 3;
      const lit = shadowAt(x, y);
      for (let c = 0; c < 3; c++) color[c] = compress(expand(LINEAR[data[i + c]]) * lit);

      if (x > front.left - 2 && x < front.right + 2 && y > front.top - 2 && y < front.bottom + 2) {
        const light =
          lightLeft +
          (lightRight - lightLeft) * clamp((x - front.left) / (front.right - front.left), 0, 1);
        const artLight = EXPOSURE * (light / lightMiddle) ** 0.7;
        const [u, v] = front.toCm(x, y);
        const inside = Math.min(outerWidth / 2 - Math.abs(u), outerHeight / 2 - Math.abs(v));
        const n = inside > border + 0.5 ? SAMPLES.inside : SAMPLES.edge;
        sum.fill(0);
        for (let s = 0; s < n * n; s++) {
          // Not in rows: lines almost vertical, as these are, would show steps.
          const col = s % n;
          const row = Math.floor(s / n);
          const px = x + (col + (row + 0.5) / n) / n - 0.5;
          const py = y + (row + (col + 0.5) / n) / n - 0.5;
          const [fx, fz] = front.toCm(px, py);
          const fromSide = outerWidth / 2 - Math.abs(fx);
          const fromTop = outerHeight / 2 - Math.abs(fz);
          if (fromSide < 0 || fromTop < 0) {
            for (let c = 0; c < 3; c++) sum[c] += color[c];
          } else if (wood && Math.min(fromSide, fromTop) < FRAME.width) {
            const g = fromSide < fromTop ? grain(fx + 200, fz + 200) : grain(fz + 400, fx + 200);
            for (let c = 0; c < 3; c++) sum[c] += compress(light * wood[c] * (0.84 + 0.32 * g));
          } else {
            const [ax, az] = art.toCm(px, py);
            const onArt = !wood || (Math.abs(ax) <= width / 2 && Math.abs(az) <= height / 2);
            for (let c = 0; c < 3; c++) {
              sum[c] += onArt
                ? compress(artColor(ax / width + 0.5, 0.5 - az / height, c) * artLight)
                : light * GAP_COLOR[c];
            }
          }
        }
        for (let c = 0; c < 3; c++) color[c] = sum[c] / (n * n);
      }
      for (let c = 0; c < 3; c++) data[i + c] = toByte(color[c]);
    }
  }

  return sharp(data, { raw: { width: W, height: H, channels: 3 } })
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

module.exports = { renderRoom, LARGEST };
