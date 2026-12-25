import type { Save } from '../platform/storage';
import { defaultTuning, TUNING_FIELDS, type ControlMode } from '../sim/tuning';

export interface PanelHooks {
  save: Save;
  onChange: () => void;
  onClose: () => void;
  onRestart: () => void;
  onMode: (mode: ControlMode) => void;
  /** Extra facts included when settings are copied. */
  report: () => Record<string, unknown>;
  graphics: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}

/** The hidden tuning panel. Hold the distance counter for one second to open. */
export class Panel {
  constructor(private readonly root: HTMLElement, private readonly hooks: PanelHooks) {}

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.render();
    this.root.hidden = false;
    this.root.scrollTop = 0;
  }

  close(): void {
    this.root.hidden = true;
    this.hooks.onClose();
  }

  private render(): void {
    const { save, onChange } = this.hooks;
    const kids: Node[] = [
      el('header', {}, el('h2', { textContent: 'Tuning' }), el('button', { type: 'button', textContent: 'Done', onclick: () => this.close() })),
    ];
    const names: Record<ControlMode, string> = { combo: 'Combo', flick: 'Flick', drag: 'Drag' };
    const modes = el('div', { className: 'modes' });
    for (const m of Object.keys(names) as ControlMode[]) {
      const b = el('button', { type: 'button', textContent: names[m] });
      b.setAttribute('aria-pressed', String(save.mode === m));
      b.onclick = () => {
        this.hooks.onMode(m);
        for (const other of modes.children) other.setAttribute('aria-pressed', String(other === b));
      };
      modes.append(b);
    }
    kids.push(el('h3', { textContent: 'Controls' }), modes);

    kids.push(
      el('h3', { textContent: 'Sound' }),
      el('p', { textContent: 'Plays alongside your audiobook and never stops it.' }),
      ...this.switches([['sounds', 'Sounds'], ['music', 'Music']]),
    );

    let group = '';
    for (const f of TUNING_FIELDS) {
      if (f.group !== group) {
        group = f.group;
        kids.push(el('h3', { textContent: group }));
        if (f.nextRun) kids.push(el('p', { textContent: 'Speed changes apply from your next run.' }));
      }
      const digits = f.step < 0.01 ? 3 : f.step < 1 ? 2 : 0;
      const show = (v: number): string => `${v.toFixed(digits)} ${f.unit}`;
      const out = el('output', { textContent: show(save.tuning[f.key]) });
      const input = el('input', { type: 'range', min: `${f.min}`, max: `${f.max}`, step: `${f.step}` });
      input.value = `${save.tuning[f.key]}`;
      input.oninput = () => {
        save.tuning[f.key] = Number(input.value);
        out.textContent = show(save.tuning[f.key]);
        onChange();
      };
      kids.push(el('label', {}, f.label, out, input));
    }

    kids.push(
      el('h3', { textContent: 'Display' }),
      ...this.switches([['showFps', 'Show frames per second'], ['showAim', 'Show aim marker']]),
    );

    const copy = el('button', { type: 'button', className: 'main', textContent: 'Copy settings' });
    const actions = el('div', { className: 'actions' }, copy);
    copy.onclick = () => void this.copy(copy, actions);
    actions.append(
      el('button', { type: 'button', textContent: 'Start a new run', onclick: () => { this.root.hidden = true; this.hooks.onRestart(); } }),
      el('button', {
        type: 'button', textContent: 'Reset to defaults',
        onclick: () => {
          Object.assign(save.tuning, defaultTuning());
          onChange();
          const at = this.root.scrollTop;
          this.render();
          this.root.scrollTop = at;
        },
      }),
    );
    kids.push(actions);

    const forced = new URLSearchParams(location.search).has('webgl2');
    const swap = el('button', { type: 'button', textContent: forced ? 'Reload with automatic graphics' : 'Reload using WebGL2' });
    swap.onclick = () => location.assign(forced ? location.pathname : `${location.pathname}?webgl2`);
    kids.push(
      el('h3', { textContent: 'Graphics' }),
      el('p', { textContent: `Now using ${this.hooks.graphics}. Build ${__BUILD__}.` }),
      el('div', { className: 'actions' }, swap),
    );
    this.root.replaceChildren(...kids);
  }

  private switches(list: readonly (readonly ['sounds' | 'music' | 'showFps' | 'showAim', string])[]): Node[] {
    const { save, onChange } = this.hooks;
    return list.map(([key, text]) => {
      const box = el('input', { type: 'checkbox', className: 'switch', checked: save[key] });
      box.onchange = () => {
        save[key] = box.checked;
        onChange();
      };
      return el('label', {}, text, box);
    });
  }

  private async copy(button: HTMLButtonElement, actions: HTMLElement): Promise<void> {
    const text = JSON.stringify({ ...this.hooks.report(), tuning: this.hooks.save.tuning }, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy settings'), 1500);
    } catch {
      // Copying was refused, so show the text to select by hand.
      this.root.querySelector('textarea')?.remove();
      const area = el('textarea', { value: text, readOnly: true });
      actions.after(area);
      area.focus();
      area.select();
    }
  }
}
