/** Top bar view: hospital name, day/clock, funds, supplies, reputation, strain, speed and language switch. */
import type { Lang, Speed, Translate, WorldSnapshot } from '../../engine/contracts';
import { buildHud, hudSignature, sameSignature, type HudModel } from './hudModel';
import { el, Retranslator, setText } from './dom';

export interface TopBarHandlers {
  onSpeed(speed: Speed): void;
  onLang(lang: Lang): void;
}

const SPEEDS: readonly Speed[] = [0, 1, 2, 4];
const LANG_ORDER: readonly Lang[] = ['fi', 'en'];

export class TopBar {
  readonly root: HTMLElement;
  /** Empty container for the league rank badge (T-029). */
  readonly rankSlot: HTMLElement;
  private readonly rt = new Retranslator();
  private readonly f: Record<'name' | 'day' | 'clock' | 'funds' | 'supplies' | 'reputation' | 'strainText' | 'strainLabel', HTMLElement>;
  private readonly strainBar: HTMLElement;
  private readonly strainFill: HTMLElement;
  private readonly strainWrap: HTMLElement;
  private readonly fundsWrap: HTMLElement;
  private readonly speedBtns = new Map<Speed, HTMLButtonElement>();
  private readonly langBtns = new Map<Lang, HTMLButtonElement>();
  private lastSig: readonly (string | number)[] | null = null;
  private lastSnap: WorldSnapshot | null = null;
  private model: HudModel | null = null;

  constructor(doc: Document, container: HTMLElement, private t: Translate, private lang: Lang, handlers: TopBarHandlers) {
    this.root = container;
    const d = doc;
    const stat = (labelKey: string, valueClass: string): { wrap: HTMLElement; value: HTMLElement } => {
      const wrap = el(d, 'div', 'stat');
      const label = el(d, 'span', 'stat-label');
      this.rt.bind(label, labelKey);
      const value = el(d, 'span', `stat-value ${valueClass}`);
      wrap.append(label, value);
      return { wrap, value };
    };

    const name = el(d, 'h1', 'hospital-name');
    const time = el(d, 'div', 'stat time');
    const day = el(d, 'span', 'stat-value day');
    const clock = el(d, 'span', 'stat-value clock');
    time.append(day, clock);

    const funds = stat('hud.funds', 'funds');
    const supplies = stat('hud.supplies', 'supplies');
    const rep = stat('hud.reputation', 'reputation');
    this.fundsWrap = funds.wrap;

    this.strainWrap = el(d, 'div', 'stat strain');
    const sl = el(d, 'span', 'stat-label');
    this.rt.bind(sl, 'hud.strain');
    this.strainBar = el(d, 'div', 'bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' });
    this.rt.bind(this.strainBar, 'hud.strain', 'aria-label');
    this.strainFill = el(d, 'div', 'bar-fill');
    this.strainBar.append(this.strainFill);
    const strainText = el(d, 'span', 'stat-value strain-text');
    const strainLabel = el(d, 'span', 'strain-label');
    this.strainWrap.append(sl, this.strainBar, strainText, strainLabel);

    this.rankSlot = el(d, 'div', 'rank-slot', { 'data-slot': 'rankBadge' });

    const speeds = el(d, 'div', 'btn-group speeds', { role: 'group' });
    this.rt.bind(speeds, 'speed.group', 'aria-label');
    for (const sp of SPEEDS) {
      const b = el(d, 'button', 'btn speed-btn', { type: 'button', 'aria-pressed': 'false' });
      this.rt.bind(b, `speed.${sp}`);
      b.addEventListener('click', () => handlers.onSpeed(sp));
      this.speedBtns.set(sp, b);
      speeds.append(b);
    }

    const langs = el(d, 'div', 'btn-group langs', { role: 'group' });
    this.rt.bind(langs, 'lang.group', 'aria-label');
    for (const l of LANG_ORDER) {
      const b = el(d, 'button', 'btn lang-btn', { type: 'button', 'aria-pressed': 'false', lang: l });
      this.rt.bind(b, `lang.${l}.short`);
      this.rt.bind(b, `lang.${l}`, 'title');
      this.rt.bind(b, `lang.${l}`, 'aria-label');
      b.addEventListener('click', () => handlers.onLang(l));
      this.langBtns.set(l, b);
      langs.append(b);
    }

    container.append(name, time, funds.wrap, supplies.wrap, rep.wrap, this.strainWrap, this.rankSlot, speeds, langs);
    this.f = { name, day, clock, funds: funds.value, supplies: supplies.value, reputation: rep.value, strainText, strainLabel };
    this.refreshStatic();
  }

  /** Language changed: re-render labels and dynamic text. */
  setLanguage(t: Translate, lang: Lang): void {
    this.t = t;
    this.lang = lang;
    this.refreshStatic();
    this.lastSig = null;
    if (this.lastSnap) this.update(this.lastSnap);
  }

  private refreshStatic(): void {
    this.rt.refresh(this.t);
    for (const [l, b] of this.langBtns) b.setAttribute('aria-pressed', String(l === this.lang));
    if (!this.lastSnap) setText(this.f.name, this.t('common.defaultHospitalName'));
  }

  /** Cheap when nothing changed. */
  update(s: WorldSnapshot): void {
    this.lastSnap = s;
    const sig = hudSignature(s);
    if (sameSignature(this.lastSig, sig)) return;
    this.lastSig = sig;
    const m = buildHud(s, this.t, this.lang);
    const prev = this.model;
    this.model = m;
    setText(this.f.name, m.name);
    setText(this.f.day, m.day);
    setText(this.f.clock, m.clock);
    setText(this.f.funds, m.funds);
    setText(this.f.supplies, m.supplies);
    setText(this.f.reputation, m.reputation);
    setText(this.f.strainText, m.strainText);
    setText(this.f.strainLabel, m.strainLabel);
    if (!prev || prev.fundsNegative !== m.fundsNegative) this.fundsWrap.classList.toggle('negative', m.fundsNegative);
    if (!prev || prev.strainLevel !== m.strainLevel) this.strainWrap.setAttribute('data-level', m.strainLevel);
    if (!prev || prev.strainPct !== m.strainPct) {
      this.strainFill.style.width = `${m.strainPct}%`;
      this.strainBar.setAttribute('aria-valuenow', String(Math.round(m.strainPct)));
      this.strainBar.setAttribute('aria-valuetext', `${m.strainText}, ${m.strainLabel}`);
    }
    if (!prev || prev.speed !== m.speed) {
      for (const [sp, b] of this.speedBtns) b.setAttribute('aria-pressed', String(sp === m.speed));
    }
  }
}
