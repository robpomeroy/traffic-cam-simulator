import { vi } from 'vitest';

export function mountAppDom(): void {
  document.body.innerHTML = `
    <div id="app-shell">
      <img id="scene-backdrop" />
      <canvas id="cam-canvas-3d"></canvas>
      <canvas id="cam-canvas-2d"></canvas>
      <span id="cam-badge-text"></span>
      <button id="btn-scene"><span class="btn-label"></span></button>
      <button id="btn-pace"><span class="btn-label"></span></button>
      <button id="btn-pause"><span class="btn-icon"></span><span class="btn-label"></span></button>
      <button id="btn-random"></button>
      <button id="btn-reset"></button>
      <button id="btn-watch"></button>
      <button id="btn-exit-watch"></button>
      <button id="btn-settings"></button>
      <button id="btn-about"></button>
      <button id="btn-close-popup"></button>
      <button id="btn-retry-load"></button>
      <div id="load-error-banner" hidden></div>
      <p id="render-mode-hint"></p>
      <dialog id="settings-dialog">
        <button data-scene="abbey-road"></button>
        <button data-scene="car-park"></button>
        <button data-scene="motorway"></button>
        <button data-scene="country-lane"></button>
        <input id="quality-range" type="range" min="0" max="3" />
        <span id="quality-label"></span>
        <button data-render-mode="2.5d"></button>
        <button data-render-mode="3d"></button>
        <button data-side="left"></button>
        <button data-side="right"></button>
        <button data-speed="pause"></button>
        <button data-speed="0.5"></button>
        <button data-speed="1"></button>
        <button data-speed="1.5"></button>
        <button data-plate-scale="1"></button>
        <button data-plate-scale="1.35"></button>
        <button data-plate-preset="uk-standard"></button>
        <button data-plate-preset="uk-classic"></button>
        <button data-audio="off"></button>
        <button data-audio="on"></button>
        <input id="audio-volume-range" type="range" min="0" max="100" step="5" value="50" />
        <span id="audio-volume-label">50%</span>
      </dialog>
      <dialog id="about-dialog"></dialog>
      <div id="plate-popup" hidden>
        <canvas id="popup-plate-canvas"></canvas>
        <p id="plate-popup-meta"></p>
      </div>
    </div>
  `;
  for (const dlg of document.querySelectorAll('dialog')) {
    dlg.showModal = vi.fn(() => {
      dlg.setAttribute('open', '');
    });
    dlg.close = vi.fn(() => {
      dlg.removeAttribute('open');
    });
  }
}
