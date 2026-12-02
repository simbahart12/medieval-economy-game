// A pixel-art canvas: draws into a small backbuffer, then scales it up with no smoothing.
// Handles panning (drag), zooming (wheel or buttons) and turning clicks into world coordinates.

export function createView(canvas, { onClick, onHover, draw, onZoom }) {
  const back = document.createElement('canvas');
  const bctx = back.getContext('2d');
  const view = { cam: { x: 0, y: 0 }, zoom: 2, dirty: true, canvas, back, bctx };
  let drag = null;

  function scale() {
    return view.zoom * (window.devicePixelRatio || 1);
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    back.width = Math.ceil(canvas.width / scale());
    back.height = Math.ceil(canvas.height / scale());
    view.dirty = true;
  }

  // CSS pixel position on the canvas -> world art pixel.
  view.toWorld = (cx, cy) => {
    const dpr = window.devicePixelRatio || 1;
    return {
      x: (cx * dpr) / scale() - back.width / 2 + view.cam.x,
      y: (cy * dpr) / scale() - back.height / 2 + view.cam.y,
    };
  };

  view.setZoom = (z) => {
    const next = Math.max(1, Math.min(5, z));
    const changed = next !== view.zoom;
    view.zoom = next;
    resize();
    if (changed) onZoom?.(next);
  };

  view.center = (x, y) => {
    view.cam.x = x;
    view.cam.y = y;
    view.dirty = true;
  };

  function local(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // Pointers currently down, for drag (one finger or mouse) and pinch (two fingers).
  const pointers = new Map();
  let pinch = null;
  const dist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) {
      drag = null;
      pinch = { base: dist() };
    } else if (pointers.size === 1) {
      drag = { start: local(e), cam: { ...view.cam }, moved: false, touch: e.pointerType === 'touch' };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) {
      // Pixel art keeps whole-number zoom steps, so a pinch steps once it has moved far enough.
      const r = dist() / pinch.base;
      if (r > 1.3 && view.zoom < 5) { view.setZoom(view.zoom + 1); pinch.base = dist(); }
      else if (r < 0.77 && view.zoom > 1) { view.setZoom(view.zoom - 1); pinch.base = dist(); }
      return;
    }
    if (drag) {
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      if (Math.abs(dx) + Math.abs(dy) > (drag.touch ? 12 : 5)) drag.moved = true;
      if (drag.moved) {
        view.cam.x = drag.cam.x - dx / view.zoom;
        view.cam.y = drag.cam.y - dy / view.zoom;
        view.dirty = true;
      }
    }
    if (e.pointerType !== 'touch') onHover?.(view.toWorld(p.x, p.y), p);
  });
  const up = (e) => {
    const p = local(e);
    if (drag && !drag.moved && !pinch && e.type === 'pointerup') onClick?.(view.toWorld(p.x, p.y), e);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) drag = null;
    else if (pointers.size === 1) {
      // One finger left after a pinch: carry on as a drag from here, without a tap.
      const [rest] = [...pointers.values()];
      drag = { start: rest, cam: { ...view.cam }, moved: true, touch: true };
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') onHover?.(null); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    view.setZoom(view.zoom + (e.deltaY < 0 ? 1 : -1));
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  new ResizeObserver(resize).observe(canvas);
  resize();

  function frame() {
    if (view.dirty && back.width > 1) {
      view.dirty = false;
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.imageSmoothingEnabled = false;
      bctx.clearRect(0, 0, back.width, back.height);
      bctx.translate(Math.round(back.width / 2 - view.cam.x), Math.round(back.height / 2 - view.cam.y));
      draw(bctx, view);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(back, 0, 0, back.width * scale(), back.height * scale());
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return view;
}
