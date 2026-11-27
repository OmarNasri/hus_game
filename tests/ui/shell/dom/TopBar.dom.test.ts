// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../../../src/ui/i18n';
import { TopBar } from '../../../../src/ui/shell/TopBar';
import { snap } from './helpers';

let container: HTMLElement;
const onSpeed = vi.fn();
const onLang = vi.fn();
function make(lang: 'fi' | 'en' = 'en'): { bar: TopBar; i: ReturnType<typeof createI18n> } {
  const i = createI18n({ navigatorLanguage: lang, search: '' });
  return { bar: new TopBar(document, container, i.t, lang, { onSpeed, onLang }), i };
}
beforeEach(() => {
  document.body.innerHTML = '';
  container = document.createElement('header');
  document.body.append(container);
  onSpeed.mockClear();
  onLang.mockClear();
});

describe('TopBar (DOM)', () => {
  it('shows the values', () => {
    const { bar } = make();
    bar.update(snap({ funds: -50 }));
    expect(container.querySelector('.hospital-name')?.textContent).toBe('Kaupunginsairaala');
    expect(container.querySelector('.funds')?.textContent).toBe('-€50');
    expect(container.querySelector('.supplies')?.textContent).toBe('40');
    expect(container.querySelector('.reputation')?.textContent).toBe('48');
    expect(container.querySelector('.stat:has(.funds)')?.classList.contains('negative')).toBe(true);
  });

  it('strain level comes from snapshot.strainLevel, not the number', () => {
    const { bar } = make();
    const wrap = container.querySelector('.strain')!;
    bar.update(snap({ strain: 99, strainLevel: 'ok' }));
    expect(wrap.getAttribute('data-level')).toBe('ok');
    bar.update(snap({ strain: 1, strainLevel: 'critical' }));
    expect(wrap.getAttribute('data-level')).toBe('critical');
    expect(container.querySelector('.strain-label')?.textContent).toBe('Critical');
  });

  it('speed buttons call onSpeed and reflect the current speed', () => {
    const { bar } = make();
    bar.update(snap({ speed: 2 }));
    const btns = [...container.querySelectorAll<HTMLButtonElement>('.speed-btn')];
    expect(btns.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false']);
    btns[3]!.click();
    btns[0]!.click();
    expect(onSpeed.mock.calls.map((c) => c[0])).toEqual([4, 0]);
  });

  it('FI/EN switch invokes onLang and setLanguage re-renders', () => {
    const { bar } = make('en');
    bar.update(snap());
    container.querySelector<HTMLButtonElement>('.lang-btn[lang="fi"]')!.click();
    expect(onLang).toHaveBeenCalledWith('fi');
    const fi = createI18n({ navigatorLanguage: 'fi', search: '' });
    bar.setLanguage(fi.t, 'fi');
    expect(container.querySelector('.day')?.textContent).toBe('Päivä 3');
    expect(container.querySelector('.lang-btn[lang="fi"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.lang-btn[lang="en"]')?.getAttribute('aria-pressed')).toBe('false');
  });
});
