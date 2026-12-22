/**
 * Subtle theme-aware background doodle canvas for Delta.
 *
 * Draws minimalist line-art goal/skill doodles that react softly to cursor
 * movement on desktop and touch ripples anywhere on mobile.
 */

const DOODLE_TYPES = [
  "target",
  "delta",
  "check",
  "book",
  "clock",
  "chart",
  "note",
  "code",
  "pencil",
  "flag",
  "compass",
  "star",
  "bulb",
  "trophy",
  "dumbbell",
  "mountain",
  "bolt",
  "headphones",
  "cap",
  "hourglass",
  "globe",
  "camera",
  "atom",
  "brush",
];

function drawSymbol(ctx, type, r) {
  ctx.beginPath();
  switch (type) {
    case "target":
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.moveTo(r * 0.62, 0);
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.moveTo(r * 0.24, 0);
      ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      break;
    case "delta":
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.92, r * 0.8);
      ctx.lineTo(-r * 0.92, r * 0.8);
      ctx.closePath();
      break;
    case "check":
      ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx.moveTo(-r * 0.42, r * 0.02);
      ctx.lineTo(-r * 0.1, r * 0.34);
      ctx.lineTo(r * 0.46, -r * 0.32);
      break;
    case "book":
      ctx.rect(-r * 0.9, -r * 0.65, r * 1.8, r * 1.3);
      ctx.moveTo(0, -r * 0.65);
      ctx.lineTo(0, r * 0.65);
      ctx.moveTo(-r * 0.6, -r * 0.22);
      ctx.lineTo(-r * 0.2, -r * 0.22);
      ctx.moveTo(r * 0.2, -r * 0.22);
      ctx.lineTo(r * 0.6, -r * 0.22);
      break;
    case "clock":
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r * 0.5);
      ctx.moveTo(0, 0);
      ctx.lineTo(r * 0.38, r * 0.2);
      break;
    case "chart":
      ctx.moveTo(-r * 0.85, r * 0.72);
      ctx.lineTo(r * 0.85, r * 0.72);
      ctx.moveTo(-r * 0.6, r * 0.72);
      ctx.lineTo(-r * 0.6, r * 0.15);
      ctx.moveTo(0, r * 0.72);
      ctx.lineTo(0, -r * 0.3);
      ctx.moveTo(r * 0.6, r * 0.72);
      ctx.lineTo(r * 0.6, -r * 0.72);
      break;
    case "note":
      ctx.arc(-r * 0.28, r * 0.55, r * 0.28, 0, Math.PI * 2);
      ctx.moveTo(0, r * 0.55);
      ctx.lineTo(0, -r * 0.78);
      ctx.lineTo(r * 0.62, -r * 0.45);
      ctx.lineTo(r * 0.62, -r * 0.1);
      ctx.lineTo(0, -r * 0.42);
      break;
    case "code":
      ctx.moveTo(-r * 0.38, -r * 0.55);
      ctx.lineTo(-r * 0.9, 0);
      ctx.lineTo(-r * 0.38, r * 0.55);
      ctx.moveTo(r * 0.38, -r * 0.55);
      ctx.lineTo(r * 0.9, 0);
      ctx.lineTo(r * 0.38, r * 0.55);
      ctx.moveTo(r * 0.18, -r * 0.68);
      ctx.lineTo(-r * 0.18, r * 0.68);
      break;
    case "pencil":
      ctx.moveTo(-r * 0.75, r * 0.75);
      ctx.lineTo(-r * 0.52, r * 0.2);
      ctx.lineTo(r * 0.48, -r * 0.8);
      ctx.lineTo(r * 0.8, -r * 0.48);
      ctx.lineTo(-r * 0.2, r * 0.52);
      ctx.closePath();
      break;
    case "flag":
      ctx.moveTo(-r * 0.5, r * 0.85);
      ctx.lineTo(-r * 0.5, -r * 0.85);
      ctx.lineTo(r * 0.72, -r * 0.42);
      ctx.lineTo(-r * 0.5, 0);
      break;
    case "compass":
      ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
      ctx.moveTo(r * 0.38, -r * 0.38);
      ctx.lineTo(r * 0.12, r * 0.12);
      ctx.lineTo(-r * 0.38, r * 0.38);
      ctx.lineTo(-r * 0.12, -r * 0.12);
      ctx.closePath();
      break;
    case "bulb":
      ctx.arc(0, -r * 0.2, r * 0.52, Math.PI * 0.78, Math.PI * 2.22);
      ctx.lineTo(r * 0.26, r * 0.52);
      ctx.lineTo(-r * 0.26, r * 0.52);
      ctx.closePath();
      ctx.moveTo(-r * 0.24, r * 0.76);
      ctx.lineTo(r * 0.24, r * 0.76);
      ctx.moveTo(0, -r * 0.98);
      ctx.lineTo(0, -r * 0.82);
      ctx.moveTo(r * 0.74, -r * 0.6);
      ctx.lineTo(r * 0.6, -r * 0.48);
      ctx.moveTo(-r * 0.74, -r * 0.6);
      ctx.lineTo(-r * 0.6, -r * 0.48);
      break;
    case "trophy":
      ctx.moveTo(-r * 0.5, -r * 0.72);
      ctx.lineTo(r * 0.5, -r * 0.72);
      ctx.lineTo(r * 0.36, -r * 0.05);
      ctx.arc(0, -r * 0.05, r * 0.36, 0, Math.PI);
      ctx.closePath();
      ctx.moveTo(0, r * 0.31);
      ctx.lineTo(0, r * 0.72);
      ctx.moveTo(-r * 0.4, r * 0.72);
      ctx.lineTo(r * 0.4, r * 0.72);
      ctx.moveTo(-r * 0.5, -r * 0.56);
      ctx.quadraticCurveTo(-r * 0.88, -r * 0.45, -r * 0.42, -r * 0.14);
      ctx.moveTo(r * 0.5, -r * 0.56);
      ctx.quadraticCurveTo(r * 0.88, -r * 0.45, r * 0.42, -r * 0.14);
      break;
    case "dumbbell":
      ctx.moveTo(-r * 0.52, 0);
      ctx.lineTo(r * 0.52, 0);
      ctx.rect(-r * 0.88, -r * 0.36, r * 0.22, r * 0.72);
      ctx.rect(-r * 0.62, -r * 0.24, r * 0.14, r * 0.48);
      ctx.rect(r * 0.48, -r * 0.24, r * 0.14, r * 0.48);
      ctx.rect(r * 0.66, -r * 0.36, r * 0.22, r * 0.72);
      break;
    case "mountain":
      ctx.moveTo(-r * 0.92, r * 0.66);
      ctx.lineTo(-r * 0.22, -r * 0.62);
      ctx.lineTo(r * 0.22, r * 0.12);
      ctx.lineTo(r * 0.48, -r * 0.32);
      ctx.lineTo(r * 0.92, r * 0.66);
      ctx.closePath();
      ctx.moveTo(-r * 0.44, -r * 0.2);
      ctx.lineTo(-r * 0.22, -r * 0.04);
      ctx.lineTo(-r * 0.02, -r * 0.26);
      break;
    case "bolt":
      ctx.moveTo(r * 0.18, -r * 0.9);
      ctx.lineTo(-r * 0.46, r * 0.08);
      ctx.lineTo(r * 0.05, r * 0.08);
      ctx.lineTo(-r * 0.18, r * 0.9);
      ctx.lineTo(r * 0.48, -r * 0.1);
      ctx.lineTo(-r * 0.05, -r * 0.1);
      ctx.closePath();
      break;
    case "headphones":
      ctx.arc(0, -r * 0.04, r * 0.72, Math.PI, 0);
      ctx.rect(-r * 0.86, -r * 0.04, r * 0.28, r * 0.66);
      ctx.rect(r * 0.58, -r * 0.04, r * 0.28, r * 0.66);
      break;
    case "cap":
      ctx.moveTo(0, -r * 0.64);
      ctx.lineTo(r * 0.92, -r * 0.16);
      ctx.lineTo(0, r * 0.32);
      ctx.lineTo(-r * 0.92, -r * 0.16);
      ctx.closePath();
      ctx.moveTo(-r * 0.52, r * 0.08);
      ctx.lineTo(-r * 0.52, r * 0.52);
      ctx.quadraticCurveTo(0, r * 0.78, r * 0.52, r * 0.52);
      ctx.lineTo(r * 0.52, r * 0.08);
      ctx.moveTo(r * 0.82, -r * 0.1);
      ctx.lineTo(r * 0.82, r * 0.44);
      break;
    case "hourglass":
      ctx.moveTo(-r * 0.56, -r * 0.78);
      ctx.lineTo(r * 0.56, -r * 0.78);
      ctx.moveTo(-r * 0.56, r * 0.78);
      ctx.lineTo(r * 0.56, r * 0.78);
      ctx.moveTo(-r * 0.46, -r * 0.78);
      ctx.lineTo(r * 0.46, r * 0.78);
      ctx.moveTo(r * 0.46, -r * 0.78);
      ctx.lineTo(-r * 0.46, r * 0.78);
      break;
    case "globe":
      ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
      ctx.moveTo(-r * 0.84, 0);
      ctx.lineTo(r * 0.84, 0);
      ctx.moveTo(0, -r * 0.84);
      ctx.quadraticCurveTo(r * 0.42, 0, 0, r * 0.84);
      ctx.moveTo(0, -r * 0.84);
      ctx.quadraticCurveTo(-r * 0.42, 0, 0, r * 0.84);
      break;
    case "camera":
      ctx.rect(-r * 0.84, -r * 0.48, r * 1.68, r * 1.12);
      ctx.moveTo(-r * 0.36, -r * 0.48);
      ctx.lineTo(-r * 0.22, -r * 0.72);
      ctx.lineTo(r * 0.22, -r * 0.72);
      ctx.lineTo(r * 0.36, -r * 0.48);
      ctx.moveTo(r * 0.32, r * 0.08);
      ctx.arc(0, r * 0.08, r * 0.32, 0, Math.PI * 2);
      break;
    case "atom":
      ctx.ellipse(0, 0, r * 0.86, r * 0.34, 0, 0, Math.PI * 2);
      ctx.moveTo(Math.cos(Math.PI / 3) * r * 0.86, Math.sin(Math.PI / 3) * r * 0.86);
      ctx.ellipse(0, 0, r * 0.86, r * 0.34, Math.PI / 3, 0, Math.PI * 2);
      ctx.moveTo(Math.cos(-Math.PI / 3) * r * 0.86, Math.sin(-Math.PI / 3) * r * 0.86);
      ctx.ellipse(0, 0, r * 0.86, r * 0.34, -Math.PI / 3, 0, Math.PI * 2);
      ctx.moveTo(r * 0.14, 0);
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      break;
    case "brush":
      ctx.moveTo(-r * 0.72, r * 0.72);
      ctx.lineTo(r * 0.28, -r * 0.28);
      ctx.moveTo(r * 0.28, -r * 0.28);
      ctx.quadraticCurveTo(r * 0.56, -r * 0.76, r * 0.82, -r * 0.66);
      ctx.quadraticCurveTo(r * 0.74, -r * 0.34, r * 0.42, -r * 0.14);
      ctx.closePath();
      break;
    default: {
      // star
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const b = a + Math.PI / 5;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        const qx = Math.cos(b) * r * 0.42;
        const qy = Math.sin(b) * r * 0.42;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        ctx.lineTo(qx, qy);
      }
      ctx.closePath();
      break;
    }
  }
  ctx.stroke();
}

export function startDoodleBackground(canvasId = "doodle-canvas") {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;
  let accentColor = "#1f3a52";
  let mutedColor = "#4b545d";

  const pointer = { x: -9999, y: -9999, active: false };
  const ripples = [];
  let doodles = [];

  const readThemeColors = () => {
    const styles = getComputedStyle(document.documentElement);
    accentColor = styles.getPropertyValue("--accent").trim() || "#1f3a52";
    mutedColor = styles.getPropertyValue("--text-muted").trim() || "#4b545d";
  };

  const makeDoodle = (idx, total, w, h) => {
    const cols = Math.max(3, Math.ceil(Math.sqrt((total * w) / Math.max(1, h))));
    const rows = Math.ceil(total / cols);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cellW = w / cols;
    const cellH = h / rows;
    return {
      type: DOODLE_TYPES[idx % DOODLE_TYPES.length],
      x: cellW * (col + 0.18 + Math.random() * 0.64),
      y: cellH * (row + 0.18 + Math.random() * 0.64),
      vx: (Math.random() - 0.5) * 0.16,
      vy: (Math.random() - 0.5) * 0.16,
      radius: 15 + Math.random() * 11,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 0.0024,
      energy: 0,
    };
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = width <= 860 ? 22 : 36;
    doodles = Array.from({ length: count }, (_, idx) => makeDoodle(idx, count, width, height));
    readThemeColors();
  };

  const spawnRipple = (x, y, burst = false) => {
    ripples.push({
      x,
      y,
      r: 8,
      maxR: burst ? 200 : 120,
      alpha: burst ? 0.3 : 0.18,
    });
    if (burst) {
      for (const d of doodles) {
        const dx = d.x - x;
        const dy = d.y - y;
        const dist = Math.hypot(dx, dy);
        if (dist < 240) {
          const factor = 1 - dist / 240;
          d.energy = Math.min(1, d.energy + factor * 1.15);
          if (!reducedMotion && dist > 1) {
            d.vx += (dx / dist) * factor * 0.7;
            d.vy += (dy / dist) * factor * 0.7;
          }
        }
      }
    }
    if (ripples.length > 10) ripples.shift();
  };

  let lastMoveRipple = 0;
  const onPointerMove = (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
    const now = performance.now();
    if (!reducedMotion && now - lastMoveRipple > 240) {
      lastMoveRipple = now;
      spawnRipple(event.clientX, event.clientY, false);
    }
  };

  const onPointerLeave = () => {
    pointer.active = false;
  };

  const onPointerDown = (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
    spawnRipple(event.clientX, event.clientY, true);
  };

  const onTouchStart = (event) => {
    if (!event.touches || event.touches.length === 0) return;
    const t = event.touches[0];
    pointer.x = t.clientX;
    pointer.y = t.clientY;
    pointer.active = true;
    spawnRipple(t.clientX, t.clientY, true);
  };

  const drawFrame = () => {
    if (document.hidden) {
      rafId = requestAnimationFrame(drawFrame);
      return;
    }

    ctx.clearRect(0, 0, width, height);

    // Expanding soft ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += reducedMotion ? 6 : 2.6;
      rp.alpha *= 0.955;
      if (rp.r >= rp.maxR || rp.alpha < 0.01) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = rp.alpha;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Doodles
    for (const d of doodles) {
      if (!reducedMotion) {
        d.x += d.vx;
        d.y += d.vy;
        d.angle += d.vAngle + d.energy * 0.012;
        d.vx *= 0.985;
        d.vy *= 0.985;
        if (Math.hypot(d.vx, d.vy) < 0.08) {
          d.vx += (Math.random() - 0.5) * 0.025;
          d.vy += (Math.random() - 0.5) * 0.025;
        }
        // Soft wrap edges
        const pad = 36;
        if (d.x < -pad) d.x = width + pad;
        if (d.x > width + pad) d.x = -pad;
        if (d.y < -pad) d.y = height + pad;
        if (d.y > height + pad) d.y = -pad;
      }

      if (pointer.active) {
        const dx = d.x - pointer.x;
        const dy = d.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 175) {
          const proximity = 1 - dist / 175;
          d.energy = Math.max(d.energy, proximity);
          if (!reducedMotion && dist > 1) {
            d.vx += (dx / dist) * proximity * 0.045;
            d.vy += (dy / dist) * proximity * 0.045;
          }
        }
      }

      d.energy *= 0.96;
      const scale = 1 + d.energy * 0.28;
      const alpha = 0.075 + d.energy * 0.26;

      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.scale(scale, scale);
      ctx.strokeStyle = d.energy > 0.14 ? accentColor : mutedColor;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = d.energy > 0.14 ? 1.8 : 1.3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      drawSymbol(ctx, d.type, d.radius);
      ctx.restore();
    }

    rafId = requestAnimationFrame(drawFrame);
  };

  // Observe theme/mode attribute changes so doodles recolor immediately.
  const observer = new MutationObserver(readThemeColors);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-mode"],
  });

  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerleave", onPointerLeave, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("touchstart", onTouchStart, { passive: true });

  resize();
  rafId = requestAnimationFrame(drawFrame);

  return () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    observer.disconnect();
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("touchstart", onTouchStart);
  };
}
