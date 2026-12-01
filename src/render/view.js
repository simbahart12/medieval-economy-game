// A pixel-art canvas: draws into a small backbuffer, then scales it up with no smoothing.
// Handles panning (drag), zooming (wheel or buttons) and turning clicks into world coordinates.

export function createView(canvas, { onClick, onHover, draw }) {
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
    view.zoom = Math.max(1, Math.min(5, z));
    resize();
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

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { start: local(e), cam: { ...view.cam }, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (drag) {
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
      if (drag.moved) {
        view.cam.x = drag.cam.x - dx / view.zoom;
        view.cam.y = drag.cam.y - dy / view.zoom;
        view.dirty = true;
      }
    }
    onHover?.(view.toWorld(p.x, p.y), p);
  });
  canvas.addEventListener('pointerup', (e) => {
    const p = local(e);
    if (drag && !drag.moved) onClick?.(view.toWorld(p.x, p.y), e);
    drag = null;
  });
  canvas.addEventListener('pointerleave', () => onHover?.(null));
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
