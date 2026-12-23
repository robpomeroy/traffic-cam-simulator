// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachDialogLightDismiss, requireEl } from '../src/client/dom';

describe('src/client/dom.ts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('requireEl returns the element when present and throws when missing', () => {
    const div = document.createElement('div');
    div.id = 'present';
    document.body.appendChild(div);

    expect(requireEl<HTMLDivElement>('present')).toBe(div);
    expect(() => requireEl('missing-id')).toThrow('Missing required element #missing-id');
  });

  it('attachDialogLightDismiss closes on pointerdown+pointerup outside dialog when closedBy is unsupported', () => {
    const orig = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'closedBy');
    if (orig) delete (HTMLDialogElement.prototype as unknown as Record<string, unknown>).closedBy;

    const dialog = document.createElement('dialog');
    const closeSpy = vi.fn();
    dialog.close = closeSpy;
    dialog.getBoundingClientRect = () => ({
      left: 100,
      right: 300,
      top: 100,
      bottom: 300,
      width: 200,
      height: 200,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });
    document.body.appendChild(dialog);

    attachDialogLightDismiss(dialog);

    // Inside click does not close
    dialog.dispatchEvent(new PointerEvent('pointerdown', { clientX: 150, clientY: 150 }));
    dialog.dispatchEvent(new PointerEvent('pointerup', { clientX: 150, clientY: 150 }));
    expect(closeSpy).not.toHaveBeenCalled();

    // Drag from inside to outside does not close
    dialog.dispatchEvent(new PointerEvent('pointerdown', { clientX: 150, clientY: 150 }));
    dialog.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 10 }));
    expect(closeSpy).not.toHaveBeenCalled();

    // Click outside closes
    dialog.dispatchEvent(new PointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
    dialog.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 10 }));
    expect(closeSpy).toHaveBeenCalledTimes(1);

    if (orig) Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', orig);
  });
});
