'use strict';

(() => {
  const plans = window.FENCE_PLANS;
  let currentPlan = plans[0];
  let items = currentPlan.items;
  let previewItems = items.filter(item => !item.missing);
  const $ = id => document.getElementById(id);
  let colors = Object.fromEntries(currentPlan.groups.map(group => [group.id, group.color]));
  const world = $('map-world');
  const viewport = $('map-viewport');
  const svg = $('connectors');
  const thumbs = $('thumbnails');
  const ns = 'http://www.w3.org/2000/svg';
  let activeIndex = 0;
  let lastTrigger = null;
  let previewRequest = 0;
  let cancelPreviewLoad = null;
  const previewCache = new Map();
  let currentPreviewSize = [1, 1];
  let detailRequested = false;
  let detailShown = false;
  let planRequest = 0;
  const fastCache = new Map([[plans[0].id, $('plan-image').src]]);
  const detailCache = new Map();
  const planButtons = new Map();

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

  function renderItems() {
    svg.replaceChildren();
    thumbs.replaceChildren();
    items.forEach(item => {
    const path = document.createElementNS(ns, 'polyline');
    path.setAttribute('points', item.line.map(point => point.join(',')).join(' '));
    path.setAttribute('stroke', colors[item.zone]);
    path.setAttribute('class', 'connector');
    svg.append(path);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = item.missing ? 'thumbnail thumbnail-missing' : 'thumbnail';
    button.dataset.imageId = item.id;
    button.style.cssText = `left:${item.x}px;top:${item.y}px;width:${item.width}px;--accent:${colors[item.zone]}`;
    button.setAttribute('aria-label', `${item.missing ? '待补图' : '预览'}${item.area} ${item.length} × 2.5米围挡图片`);
    button.title = `${item.area} · ${item.length} × 2.5 m${item.missing ? ' · 待补图' : ''}`;
    if (item.missing) {
      button.disabled = true;
      const pending = document.createElement('span');
      pending.className = 'missing-artwork';
      pending.textContent = '待补图';
      button.append(pending);
    } else {
      button.setAttribute('aria-haspopup', 'dialog');
      const image = new Image();
      image.src = item.thumb;
      image.alt = `${item.area} ${item.length}米小图`;
      image.draggable = false;
      image.decoding = 'async';
      button.append(image);
      button.addEventListener('click', () => { lastTrigger = button; openPreview(previewItems.indexOf(item)); });
    }
    const caption = document.createElement('span');
    caption.textContent = item.caption || `${item.length} m`;
    button.append(caption);
    thumbs.append(button);
    });
  }

  const map = panZoom(viewport, world, () => ({ width: currentPlan.width, height: currentPlan.height }), state => {
    world.style.setProperty('--scale', state.scale);
    $('map-percent').value = `${Math.round(state.scale / state.fitScale * 100)}%`;
    if (!detailRequested && state.scale / state.fitScale >= 2) {
      detailRequested = true;
      const requestedPlan = currentPlan;
      const request = planRequest;
      if (detailCache.has(requestedPlan.id)) {
        $('plan-image').src = detailCache.get(requestedPlan.id);
        detailShown = true;
        return;
      }
      const detail = new Image();
      detail.decoding = 'async';
      detail.onload = () => {
        detailCache.set(requestedPlan.id, detail.src);
        if (request !== planRequest) return;
        $('plan-image').src = detail.src;
        detailShown = true;
      };
      detail.onerror = () => { if (request === planRequest) detailRequested = false; };
      detail.src = requestedPlan.detail;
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
  function previewSource(path, retry = false) {
    if (path.startsWith('data:')) return path;
    const url = new URL(path, document.baseURI);
    url.searchParams.set('v', '5');
    if (retry) url.searchParams.set('retry', String(Date.now()));
    return url.href;
  }
  function loadPreviewSource(source) {
    const sharp = new Image();
    sharp.decoding = 'async';
    let cancel;
    const promise = new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sharp.onload = null;
        sharp.onerror = null;
        if (error) {
          sharp.src = '';
          reject(error);
        } else resolve(sharp);
      };
      cancel = () => finish(new Error('Preview cancelled'));
      sharp.onload = () => finish();
      sharp.onerror = () => finish(new Error('Preview failed'));
      timer = setTimeout(() => finish(new Error('Preview timed out')), 12000);
      sharp.src = source;
    });
    return { promise, cancel };
  }
  async function loadClearPreview(item, request) {
    const isCurrent = () => request === previewRequest && dialog.open;
    const showClear = loaded => {
      if (!isCurrent()) return;
      previewImage.src = loaded.src;
      $('preview-loading').hidden = true;
      $('preview-error').hidden = true;
      $('preview-quality').textContent = `清晰图已加载 · ${loaded.width} × ${loaded.height} px`;
    };
    if (previewCache.has(item.preview)) {
      showClear(previewCache.get(item.preview));
      return;
    }
    const sources = [previewSource(item.preview)];
    if (item.previewFallback) sources.push(previewSource(item.previewFallback));
    sources.push(previewSource(item.preview, true));
    for (let attempt = 0; attempt < sources.length; attempt++) {
      if (!isCurrent()) return;
      $('preview-loading').textContent = attempt ? '正在重试清晰大图…' : '正在载入清晰大图…';
      const loading = loadPreviewSource(sources[attempt]);
      cancelPreviewLoad = loading.cancel;
      try {
        const sharp = await loading.promise;
        if (!isCurrent()) return;
        const loaded = { src: sharp.src, width: sharp.naturalWidth, height: sharp.naturalHeight };
        previewCache.set(item.preview, loaded);
        showClear(loaded);
        return;
      } catch (_) {
        if (!isCurrent()) return;
      } finally {
        if (cancelPreviewLoad === loading.cancel) cancelPreviewLoad = null;
      }
    }
    if (!isCurrent()) return;
    $('preview-loading').hidden = true;
    $('preview-error').hidden = false;
    $('preview-quality').textContent = '当前为小图预览';
  }
  function beginPreviewLoad() {
    const request = ++previewRequest;
    if (cancelPreviewLoad) cancelPreviewLoad();
    cancelPreviewLoad = null;
    $('preview-error').hidden = true;
    $('preview-loading').hidden = false;
    $('preview-quality').textContent = '正在加载清晰图';
    void loadClearPreview(previewItems[activeIndex], request);
  }
  function openPreview(index) {
    if (!previewItems.length) return;
    activeIndex = (index + previewItems.length) % previewItems.length;
    const item = previewItems[activeIndex];
    currentPreviewSize = item.previewSize;
    previewImage.style.width = `${currentPreviewSize[0]}px`;
    previewImage.style.height = `${currentPreviewSize[1]}px`;
    $('preview-area').textContent = item.area;
    $('preview-area').style.color = colors[item.zone];
    $('preview-title').textContent = `${item.length} × 2.5 m`;
    $('preview-name').textContent = item.filename;
    $('preview-count').value = `${activeIndex + 1} / ${previewItems.length}`;
    previewImage.alt = `${item.area} ${item.length} × 2.5米围挡完整预览`;
    previewImage.src = item.thumb;
    if (!dialog.open) dialog.showModal();
    viewer.fit();
    beginPreviewLoad();
    $('preview-close').focus();
  }
  $('preview-close').addEventListener('click', () => dialog.close());
  $('preview-retry').addEventListener('click', beginPreviewLoad);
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
  dialog.addEventListener('close', () => {
    ++previewRequest;
    if (cancelPreviewLoad) cancelPreviewLoad();
    cancelPreviewLoad = null;
    if (lastTrigger) lastTrigger.focus({ preventScroll: true });
  });
  new ResizeObserver(() => { if (dialog.open) viewer.fit(); }).observe($('preview-viewport'));
  function loadFastPlan() {
    const requestedPlan = currentPlan;
    const request = planRequest;
    const status = $('map-loading');
    if (fastCache.has(requestedPlan.id)) {
      if (!detailShown) $('plan-image').src = fastCache.get(requestedPlan.id);
      status.hidden = true;
      return;
    }
    status.textContent = '正在加载清晰位置图…';
    status.hidden = false;
    const fast = new Image();
    fast.decoding = 'async';
    fast.onload = async () => {
      try { if (fast.decode) await fast.decode(); } catch (_) { /* A loaded image remains usable. */ }
      fastCache.set(requestedPlan.id, fast.src);
      if (request !== planRequest) return;
      if (!detailShown) $('plan-image').src = fast.src;
      status.hidden = true;
    };
    fast.onerror = () => {
      if (request !== planRequest) return;
      status.textContent = '位置图尚未加载完成，点击重试';
      status.hidden = false;
    };
    fast.src = requestedPlan.fast;
  }

  function selectPlan(id) {
    if (dialog.open) dialog.close();
    ++planRequest;
    currentPlan = plans.find(plan => plan.id === String(id)) || plans[0];
    items = currentPlan.items;
    previewItems = items.filter(item => !item.missing);
    colors = Object.fromEntries(currentPlan.groups.map(group => [group.id, group.color]));
    detailRequested = false;
    detailShown = false;
    world.style.width = `${currentPlan.width}px`;
    world.style.height = `${currentPlan.height}px`;
    svg.setAttribute('width', currentPlan.width);
    svg.setAttribute('height', currentPlan.height);
    svg.setAttribute('viewBox', `0 0 ${currentPlan.width} ${currentPlan.height}`);
    $('plan-image').width = currentPlan.width;
    $('plan-image').height = currentPlan.height;
    $('plan-image').alt = `${currentPlan.label}，围挡位置与尺寸示意图`;
    $('plan-image').src = currentPlan.overview;
    viewport.setAttribute('aria-labelledby', `plan-tab-${currentPlan.id}`);
    for (const [planId, button] of planButtons) {
      const active = planId === currentPlan.id;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
    const legend = $('plan-legend');
    legend.replaceChildren();
    for (const group of currentPlan.groups) {
      const label = document.createElement('span');
      label.className = 'zone-key';
      label.style.setProperty('--group-color', group.color);
      const ready = items.filter(item => item.zone === group.id && !item.missing).length;
      const pending = items.filter(item => item.zone === group.id && item.missing).length;
      label.textContent = `${group.label} · ${ready} 张${pending ? ` · ${pending} 张待补` : ''}`;
      legend.append(label);
    }
    const height = document.createElement('span');
    height.className = 'height-note';
    height.textContent = '高度 2.5 m';
    legend.append(height);
    renderItems();
    map.fit();
    loadFastPlan();
    const url = new URL(window.location.href);
    url.searchParams.set('plan', currentPlan.id);
    window.history.replaceState({ plan: currentPlan.id }, '', url);
  }

  plans.forEach((plan, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `plan-tab-${plan.id}`;
    button.textContent = plan.label;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'map-viewport');
    button.addEventListener('click', () => selectPlan(plan.id));
    button.addEventListener('keydown', event => {
      let target;
      if (event.key === 'ArrowRight') target = (index + 1) % plans.length;
      if (event.key === 'ArrowLeft') target = (index + plans.length - 1) % plans.length;
      if (event.key === 'Home') target = 0;
      if (event.key === 'End') target = plans.length - 1;
      if (target !== undefined) {
        event.preventDefault();
        selectPlan(plans[target].id);
        planButtons.get(plans[target].id).focus();
      }
    });
    planButtons.set(plan.id, button);
    $('plan-switcher').append(button);
  });
  viewport.setAttribute('role', 'tabpanel');
  $('map-loading').addEventListener('click', loadFastPlan);
  selectPlan(new URL(window.location.href).searchParams.get('plan') || plans[0].id);
})();
