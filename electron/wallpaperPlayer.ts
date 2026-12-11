import path from 'node:path'
import { wallpaperOrigin, type WallpaperFiles } from './wallpaperLibrary'

export const wallpaperRuntimeScript = `'use strict';
const root = document.documentElement;
const maxFps = Number(root.dataset.maxFps);
let setFocusPaused = () => {};
window.setWallpaperFocusPaused = (paused, snapshot) => setFocusPaused(paused, snapshot);
const ready = () => {
  if (!root.dataset.wallpaperState) root.dataset.wallpaperState = 'ready';
};
const failed = () => { root.dataset.wallpaperState = 'failed' };

async function load(url, format, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  return format === 'json' ? response.json() : new Uint8Array(await response.arrayBuffer());
}

async function startScene(element) {
  const sceneEntry = decodeURIComponent(element.dataset.entry || '');
  const source = {
    project: signal => load('/scene-project', 'json', signal),
    scenePkg: async signal => {
      const bytes = await load('/scene-package', 'bytes', signal);
      if (!bytes) throw new Error('Missing scene package');
      return bytes;
    }
  };
  if (sceneEntry) {
    source.sceneDir = async () => ({
      entry: sceneEntry,
      read: (name, signal) => load('/scene-assets/' + name.split('/').map(encodeURIComponent).join('/'), 'bytes', signal)
    });
  }
  const instance = await WebWallGL.mount(element, {
    source, fit: 'cover', fps: maxFps || 30, renderDpr: 1, volume: 0, scripts: false,
    localAssets: 'off', audio: null, media: null, bake: false, readyTimeoutMs: 12000
  });
  setFocusPaused = paused => {
    if (paused) instance.pause();
    else instance.resume();
  };
  ready();
}

function capVideoPresentation(video) {
  const canvas = document.querySelector('[data-wallpaper-video]');
  const noPresentation = { start() {}, stop() {} };
  if (!canvas) return noPresentation;
  const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!context) { video.removeAttribute('data-fps-limited'); canvas.remove(); return noPresentation; }
  let timer, dimensionsChanged = true, lastFrame = 0;
  const resize = () => { dimensionsChanged = true; };
  window.addEventListener('resize', resize);
  video.addEventListener('resize', resize);
  function draw() {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return;
    const frame = video.getVideoPlaybackQuality().totalVideoFrames;
    if (!dimensionsChanged && frame > 0 && frame === lastFrame) return;
    if (dimensionsChanged) {
      const { videoWidth: width, videoHeight: height } = video;
      const fit = devicePixelRatio * Math.max(innerWidth / width, innerHeight / height);
      const scale = Math.min(1, fit, 4096 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      dimensionsChanged = false;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    lastFrame = frame;
  }
  const stop = () => { clearInterval(timer); timer = undefined; };
  return {
    start() {
      if (timer !== undefined) return;
      draw();
      timer = setInterval(() => {
        if (root.dataset.wallpaperState === 'failed') { stop(); return; }
        if (!video.paused || dimensionsChanged) draw();
      }, Math.ceil(1000 / maxFps));
    },
    stop,
  };
}

const scene = document.getElementById('scene');
const video = document.querySelector('video');
const image = document.querySelector('img');
const frame = document.querySelector('iframe');
if (scene) startScene(scene).catch(error => { console.warn('Scene unavailable', error); failed(); });
else if (video) {
  const stream = video.hasAttribute('data-stream');
  const present = capVideoPresentation(video);
  let stallTimer, retried = false, presented = false, suspended = false, playRevision = 0;
  const clearStall = () => { clearTimeout(stallTimer); stallTimer = undefined; };
  const onFrame = () => {
    if (!presented) {
      presented = true;
      present.start();
      ready();
    }
    if (!video.paused && !video.seeking && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) clearStall();
  };
  const retryOrFail = () => {
    clearStall();
    if (suspended) return;
    if (!stream || !presented || retried) return failed();
    retried = true;
    video.load();
    stallTimer = setTimeout(failed, 7000);
    startPlayback();
  };
  const startPlayback = () => {
    const revision = ++playRevision;
    video.play().then(() => {
      if (revision !== playRevision) return;
      // Hidden windows can decode data before Chromium presents frames to the compositor.
      if (video.videoWidth && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) onFrame();
      if (presented) present.start();
    }, () => { if (revision === playRevision) failed(); });
  };
  setFocusPaused = paused => {
    if (paused === suspended) return;
    suspended = paused;
    if (paused) {
      playRevision++;
      video.pause();
      clearStall();
      present.stop();
    } else startPlayback();
  };
  video.addEventListener('error', retryOrFail);
  video.addEventListener('timeupdate', () => {
    if (video.currentTime > 0) onFrame();
  });
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame);
  if (stream) video.addEventListener('waiting', () => {
    if (!suspended && presented && !stallTimer) stallTimer = setTimeout(retryOrFail, 7000);
  });
  if (video.error) failed();
  else startPlayback();
} else if (image) image.decode().then(ready, failed);
else if (frame) {
  let snapshot, suspended = false;
  const loadFrame = () => {
    frame.addEventListener('load', () => {
      ready();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!suspended && snapshot) { snapshot.remove(); snapshot = undefined; }
      }));
    }, { once: true });
    frame.src = frame.dataset.entry;
    if (!frame.isConnected) document.body.prepend(frame);
  };
  setFocusPaused = async (paused, source) => {
    suspended = paused;
    if (!paused) {
      if (!frame.isConnected) loadFrame();
      return;
    }
    if (!snapshot) {
      if (!source) return;
      const image = new Image();
      image.className = 'wallpaper-frozen-frame';
      image.alt = '';
      image.src = source;
      await image.decode();
      if (!suspended || snapshot) return;
      document.body.append(image);
      snapshot = image;
    }
    frame.remove();
  };
  loadFrame();
} else failed();
`

export function wallpaperPlayerPage(wallpaper: WallpaperFiles, still: boolean, maxFps = 0) {
  const origin = wallpaperOrigin(wallpaper.item.id)
  let content = '', externalScript = ''
  if ((still || wallpaper.item.kind === 'image') && wallpaper.picture) content = '<img src="/preview" alt="">'
  else if (wallpaper.source || wallpaper.remoteVideo) {
    content = `<video src="/video" loop muted playsinline${wallpaper.remoteVideo ? ' data-stream' : ''}${maxFps ? ' data-fps-limited' : ''}></video>`
    if (maxFps) content += '<canvas data-wallpaper-video></canvas>'
  }
  else if (wallpaper.webEntry) {
    const relative = path.relative(wallpaper.root, wallpaper.webEntry).split(path.sep).map(encodeURIComponent).join('/')
    content = `<iframe title="Wallpaper" data-entry="/web/${relative}" sandbox="allow-scripts"></iframe>`
  } else if (wallpaper.scene) {
    const file = wallpaper.scene.packed ? '' : path.relative(wallpaper.root, wallpaper.scene.file).split(path.sep).join('/')
    content = `<main id="scene" data-entry="${encodeURIComponent(file)}"></main>`
    externalScript = '<script src="/scene-renderer.js" defer></script>'
  }
  return new Response(`<!doctype html><html data-max-fps="${maxFps}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    html,body{height:100%;margin:0;overflow:hidden;background:#0a0a0c}
    img,video,canvas[data-wallpaper-video],iframe,#scene{border:0;width:100%;height:100%;display:block;object-fit:cover;object-position:center}
    video[data-fps-limited]{position:fixed;width:1px;height:1px;opacity:0;pointer-events:none}
    .wallpaper-frozen-frame{position:absolute;inset:0;object-fit:fill;pointer-events:none}
    </style>${externalScript}<script src="/player.js" defer></script>${content}`, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; script-src ${origin}; style-src 'unsafe-inline'; img-src ${origin} blob: data:; media-src ${origin} blob:; frame-src ${origin}; connect-src ${origin} blob:; worker-src blob:; font-src ${origin} blob:; base-uri 'none'; form-action 'none'`,
  } })
}
