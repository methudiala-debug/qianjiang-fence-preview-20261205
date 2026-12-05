'use strict';

(() => {
  const items = window.FENCE_IMAGES;
  const $ = id => document.getElementById(id);
  const colors = { 1: '#3267cc', 2: '#0b806b' };
  const world = $('map-world');
  const viewport = $('map-viewport');
  const svg = $('connectors');
  const thumbs = $('thumbnails');
  const ns = 'http://www.w3.org/2000/svg';
  let activeIndex = 0;
  let lastTrigger = null;
  let previewRequest = 0;
  let currentPreviewSize = [1, 1];
  let detailRequested = false;

  function panZoom(element, target, getSize, onRender) {
    const state = { scale: 1, fitScale: 1, x: 0, y: 0 };
    let drag = null;
    const render = () => {
      target.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
      onRender(state);
    };
    const fit = () => {
      const { width, height } = getSize();
      if (!width || !height || !element.clientWidth || !element.clientHeight) return;
      const pad = element.clientWidth < 600 ? 20 : 44;
      state.fitScale = Math.max(0.01, Math.min((element.clientWidth - pad) / width, (element.clientHeight - pad) / height));
      state.scale = state.fitScale;
      state.x = (element.clientWidth - width * state.scale) / 2;
      state.y = (element.clientHeight - height * state.scale) / 2;
      render();
    };
    const zoom = (factor, cx = element.clientWidth / 2, cy = element.clientHeight / 2) => {
      const next = Math.min(state.fitScale * 12, Math.max(state.fitScale * 0.7, state.scale * factor));
      const ratio = next / state.scale;
      state.x = cx - (cx - state.x) * ratio;
      state.y = cy - (cy - state.y) * ratio;
      state.scale = next;
      render();
    };
    element.addEventListener('wheel', event => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY * 0.0018), event.clientX - rect.left, event.clientY - rect.top);
    }, { passive: false });
    element.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, tx: state.x, ty: state.y };
      element.setPointerCapture(event.pointerId);
      element.classList.add('dragging');
    });
    element.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      state.x = drag.tx + event.clientX - drag.x;
      state.y = drag.ty + event.clientY - drag.y;
      render();
    });
    const release = () => { drag = null; element.classList.remove('dragging'); };
    element.addEventListener('pointerup', release);
    element.addEventListener('pointercancel', release);
    element.addEventListener('lostpointercapture', release);
    element.addEventListener('dblclick', event => { if (!event.target.closest('button')) fit(); });
    return { fit, zoom, state };
  }

  items.forEach((item, index) => {
    const path = document.createElementNS(ns, 'polyline');
    path.setAttribute('points', item.line.map(point => point.join(',')).join(' '));
    path.setAttribute('stroke', colors[item.zone]);
    path.setAttribute('class', 'connector');
    svg.append(path);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'thumbnail';
    button.dataset.imageId = item.id;
    button.style.cssText = `left:${item.x}px;top:${item.y}px;width:${item.width}px;--accent:${colors[item.zone]}`;
    button.setAttribute('aria-label', `预览${item.area} ${item.length} × 2.5米围挡图片`);
    button.setAttribute('aria-haspopup', 'dialog');
    button.title = `${item.area} · ${item.length} × 2.5 m`;
    const image = new Image();
    image.src = item.thumb;
    image.alt = `${item.area} ${item.length}米小图`;
    image.draggable = false;
    image.decoding = 'async';
    const caption = document.createElement('span');
    caption.textContent = `${item.length} m`;
    button.append(image, caption);
    button.addEventListener('click', () => { lastTrigger = button; openPreview(index); });
    thumbs.append(button);
  });

  const map = panZoom(viewport, world, () => ({ width: 6350, height: 4490 }), state => {
    world.style.setProperty('--scale', state.scale);
    $('map-percent').value = `${Math.round(state.scale / state.fitScale * 100)}%`;
    if (!detailRequested && state.scale / state.fitScale >= 2) {
      detailRequested = true;
      const detail = new Image();
      detail.decoding = 'async';
      detail.onload = () => { $('plan-image').src = detail.src; };
      detail.onerror = () => { detailRequested = false; };
      detail.src = 'assets/plan-detail-v2.webp';
    }
  });
  $('map-in').addEventListener('click', () => map.zoom(1.3));
  $('map-out').addEventListener('click', () => map.zoom(1 / 1.3));
  $('map-fit').addEventListener('click', map.fit);
  viewport.addEventListener('keydown', event => {
    if (event.target.closest('button')) return;
    if (event.key === '+' || event.key === '=') { event.preventDefault(); map.zoom(1.3); }
    if (event.key === '-') { event.preventDefault(); map.zoom(1 / 1.3); }
    if (event.key === '0') map.fit();
  });
  new ResizeObserver(map.fit).observe(viewport);

  const dialog = $('preview-dialog');
  const previewImage = $('preview-image');
  previewImage.decoding = 'async';
  const viewer = panZoom($('preview-viewport'), previewImage, () => ({ width: currentPreviewSize[0], height: currentPreviewSize[1] }), state => {
    $('preview-percent').value = `${Math.round(state.scale / state.fitScale * 100)}%`;
  });
  function openPreview(index) {
    const request = ++previewRequest;
    activeIndex = (index + items.length) % items.length;
    const item = items[activeIndex];
    currentPreviewSize = item.previewSize;
    previewImage.style.width = `${currentPreviewSize[0]}px`;
    previewImage.style.height = `${currentPreviewSize[1]}px`;
    $('preview-area').textContent = item.area;
    $('preview-area').style.color = colors[item.zone];
    $('preview-title').textContent = `${item.length} × 2.5 m`;
    $('preview-name').textContent = item.filename;
    $('preview-count').value = `${activeIndex + 1} / ${items.length}`;
    $('preview-error').hidden = true;
    $('preview-loading').hidden = false;
    previewImage.alt = `${item.area} ${item.length} × 2.5米围挡完整预览`;
    previewImage.src = item.thumb;
    if (!dialog.open) dialog.showModal();
    viewer.fit();
    const sharp = new Image();
    sharp.decoding = 'async';
    sharp.onload = async () => {
      try { if (sharp.decode) await sharp.decode(); } catch (_) { /* The browser can still display a loaded image. */ }
      if (request !== previewRequest || !dialog.open) return;
      previewImage.src = sharp.src;
      $('preview-loading').hidden = true;
    };
    sharp.onerror = () => {
      if (request !== previewRequest || !dialog.open) return;
      $('preview-loading').hidden = true;
      $('preview-error').hidden = false;
    };
    sharp.src = item.preview;
    $('preview-close').focus();
  }
  $('preview-close').addEventListener('click', () => dialog.close());
  $('preview-prev').addEventListener('click', () => openPreview(activeIndex - 1));
  $('preview-next').addEventListener('click', () => openPreview(activeIndex + 1));
  $('preview-in').addEventListener('click', () => viewer.zoom(1.4));
  $('preview-out').addEventListener('click', () => viewer.zoom(1 / 1.4));
  $('preview-fit').addEventListener('click', viewer.fit);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); openPreview(activeIndex - 1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); openPreview(activeIndex + 1); }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); viewer.zoom(1.4); }
    if (event.key === '-') { event.preventDefault(); viewer.zoom(1 / 1.4); }
    if (event.key === '0') viewer.fit();
  });
  dialog.addEventListener('close', () => { ++previewRequest; if (lastTrigger) lastTrigger.focus({ preventScroll: true }); });
  new ResizeObserver(() => { if (dialog.open) viewer.fit(); }).observe($('preview-viewport'));
  requestAnimationFrame(map.fit);
})();
