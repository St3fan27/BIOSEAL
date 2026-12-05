// Ecranul de start și ecranul de rezultat (HTML peste canvas).

import type { CommandResult, FinalResult } from '../analysis/combine';
import type { Analysis, Features } from '../analysis/features';
import { measureNoise } from '../analysis/phoneTremor';
import type { ScoreResult } from '../analysis/score';
import { BOT_LABELS } from '../bots/bots';
import { PHONE_BOT_LABELS } from '../bots/phoneBots';
import type { FeatureKey } from '../config';
import { DeviceMotionSource, PERMISSION_MESSAGES, requestMotionPermission } from '../input/motion';
import { clearCalibration, loadCalibration, saveCalibration } from '../phone/calibration';
import type { SimonResult } from '../phone/simon';
import { sleep } from '../phone/ui';
import type { Recording } from '../types';
import { renderDebug, renderPhoneDebug } from './debug';
import { isPhoneDevice, type Mode, shouldRunSimon } from './mode';

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function modeBadges(mode: Mode): string {
  const b: string[] = [];
  const bot = mode.bot ?? mode.phoneBot;
  if (bot) b.push(`<span class="badge bot">bot: ${esc(bot)}</span>`);
  if (mode.debug) b.push('<span class="badge">debug</span>');
  if (mode.collect) b.push('<span class="badge">colectare date</span>');
  if (mode.forceSimon) b.push('<span class="badge">Simon forțat</span>');
  return b.length ? `<div class="badges">${b.join('')}</div>` : '';
}

function calibrationText(): string {
  const c = loadCalibration();
  if (!c) return 'Necalibrat: se folosesc pragurile implicite.';
  const parts = [];
  if (c.gyroNoise !== undefined) parts.push(`giroscop ${c.gyroNoise.toFixed(3)} °/s`);
  if (c.accelNoise !== undefined) parts.push(`accelerometru ${c.accelNoise.toFixed(4)} m/s²`);
  return `Calibrat (zgomot pe masă): ${parts.join(', ') || '–'}.`;
}

export function renderStart(root: HTMLElement, mode: Mode, message: string | null, onStart: () => void): void {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const how = coarse ? 'cu degetul' : 'cu cursorul';
  const simon = shouldRunSimon(mode);
  const botName = mode.bot ?? mode.phoneBot;
  const steps = mode.phoneBot
    ? `<li>Botul „${esc(mode.phoneBot)}” simulează senzorii unui telefon și apasă singur.</li>
       <li>Rulează doar modulul „Simon spune”: ține-l nemișcat + atinge cercul.</li>`
    : `<li>Urmărește cercul galben ${how}, timp de 12 secunde.</li>
       <li>Nu trebuie să fii precis. <strong>Cine e perfect pică.</strong></li>
       <li>Din când în când fundalul o să alunece. Ignoră-l și urmărește doar cercul.</li>
       ${simon ? '<li>Apoi urmează două comenzi scurte „Simon spune”. Ține telefonul în mână.</li>' : ''}`;
  root.innerHTML = `
    <main class="card start">
      ${modeBadges(mode)}
      <p class="eyebrow">CAPTCHA pentru anul 2080</p>
      <h1>PursuitCheck</h1>
      <p class="tagline">Nu testăm ce vezi. Testăm cum te minte creierul.</p>
      ${message ? `<p class="notice">${esc(message)}</p>` : ''}
      <ol class="steps">${steps}</ol>
      <button class="primary" id="start">${botName ? `Pornește botul „${esc(botName)}”` : 'Începe testul'}</button>
      <p class="fine">Totul rulează local, în browser. Nu trimitem nicio mișcare nicăieri. Nu folosim camera și nici microfonul.${
        simon && !mode.phoneBot ? ' Pe telefon îți cerem acces la senzorii de mișcare.' : ''
      }</p>
      ${
        mode.debug && isPhoneDevice()
          ? `<section class="calib">
              <button id="calibrate">Calibrează senzorii</button>
              <button id="calib-reset">Resetează</button>
              <p class="fine" id="calib-status">${esc(calibrationText())}</p>
            </section>`
          : ''
      }
      <nav class="demo">
        <span>Demo cerc:</span>
        <a href="?bot=perfect&debug">perfect</a>
        <a href="?bot=delayed&debug">cu întârziere</a>
        <a href="?bot=humanlike&debug">„aproape uman”</a>
      </nav>
      <nav class="demo sub">
        <span>Demo telefon:</span>
        <a href="?bot=still&debug">pe masă</a>
        <a href="?bot=shaker&debug">shaker 10 Hz</a>
        <a href="?bot=injectedTap&debug">atingeri injectate</a>
      </nav>
      <nav class="demo sub">
        <span>Moduri:</span>
        <a href="?debug">debug</a>
        <a href="?collect">colectare date</a>
        <a href="?simon&debug">forțează „Simon spune”</a>
        ${mode.bot || mode.phoneBot || mode.debug || mode.collect || mode.forceSimon ? '<a href="?">normal</a>' : ''}
      </nav>
    </main>`;
  root.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', onStart);

  const calBtn = root.querySelector<HTMLButtonElement>('#calibrate');
  if (calBtn) {
    const status = root.querySelector<HTMLElement>('#calib-status')!;
    root.querySelector<HTMLButtonElement>('#calib-reset')!.addEventListener('click', () => {
      clearCalibration();
      status.textContent = calibrationText();
    });
    calBtn.addEventListener('click', () => {
      const perm = requestMotionPermission(); // direct din click (iOS)
      void (async () => {
        const p = await perm;
        if (p !== 'granted') {
          status.textContent = PERMISSION_MESSAGES[p];
          return;
        }
        calBtn.disabled = true;
        const src = new DeviceMotionSource();
        src.start();
        status.textContent = 'Pune telefonul pe masă și nu-l atinge…';
        await sleep(1500);
        const t0 = performance.now();
        for (let i = 3; i > 0; i--) {
          status.textContent = `Măsor zgomotul senzorilor… ${i}`;
          await sleep(1000);
        }
        src.stop();
        const cal = measureNoise(src.window(t0, t0 + 3000));
        calBtn.disabled = false;
        if (cal.gyroNoise === undefined && cal.accelNoise === undefined) {
          status.textContent = 'Nu am primit date de la senzori.';
          return;
        }
        saveCalibration(cal);
        status.textContent = calibrationText();
      })();
    });
  }
}

const LABELS: Record<FeatureKey, string> = {
  illusionBias: 'Iluzia optică',
  lag: 'Întârzierea urmăririi',
  jumpReaction: 'Reacția la salturi',
  submovements: 'Corecții (submișcări)',
  velocityProfile: 'Forma corecțiilor',
  tremorPower: 'Tremor fiziologic 8–12 Hz',
  variability: 'Variabilitate',
  rmsError: 'Eroarea medie (doar verificare)',
};

function detail(k: FeatureKey, f: Features, px: number): string {
  const ms = (s: number | null) => (s === null ? '–' : `${Math.round(s * 1000)} ms`);
  const p = (v: number | null) => (v === null ? '–' : `${(v * px).toFixed(1)} px`);
  switch (k) {
    case 'illusionBias': {
      const i = f.illusion;
      if (i.bias === null) return 'nu am avut destule date în segmentele cu iluzie';
      return `deviație ${p(i.bias)} spre direcția opusă fundalului (z = ${i.z!.toFixed(1)}, ${Math.round(i.consistency * 100)}% din segmente)`;
    }
    case 'lag':
      return `${ms(f.lag.mean)} în medie, variază cu ±${ms(f.lag.windowStd)}`;
    case 'jumpReaction': {
      const r = f.jumps.filter((j) => j.reaction !== null);
      if (!r.length) return 'nicio reacție măsurabilă';
      return r.map((j) => `${ms(j.reaction)} (corecție ${ms(j.duration)})`).join(', ');
    }
    case 'submovements':
      return `${f.submovements.rate.toFixed(1)} pe secundă, neregularitate ${f.submovements.intervalCV?.toFixed(2) ?? '–'}`;
    case 'velocityProfile':
      return f.velocityProfile.meanCorr === null
        ? 'prea puține corecții'
        : `asemănare cu profilul în formă de clopot: ${f.velocityProfile.meanCorr.toFixed(2)} (${f.velocityProfile.n} corecții)`;
    case 'tremorPower':
      return f.tremor.ratio === null
        ? 'fără semnal'
        : `raport bandă/referință ${f.tremor.ratio.toFixed(2)}, amplitudine ${p(f.tremor.bandRms)}`;
    case 'variability':
      return f.variability.value === null ? '–' : f.variability.value.toFixed(2);
    case 'rmsError':
      return p(f.rmsError);
  }
}

function headline(s: ScoreResult, f: Features, px: number, isBot: boolean): string {
  if (s.insufficient)
    return 'Prea puține date: ține cursorul sau degetul pe ecran pe toată durata testului.';
  if (s.verdict === 'HUMAN') {
    const b = f.illusion.bias! * px;
    return `Creierul tău a fost păcălit de fundal: ai deviat în medie cu ${b.toFixed(1)} px în direcția opusă mișcării lui. Exact asta face un om.`;
  }
  const low = (Object.keys(s.scores) as FeatureKey[])
    .filter((k) => k !== 'illusionBias' && s.weights[k] > 0.04 && s.scores[k] < 0.35)
    .sort((a, b) => s.scores[a] - s.scores[b]);
  const why: Partial<Record<FeatureKey, string>> = {
    lag: 'urmărește fără întârzierea variabilă a unui om',
    jumpReaction: 'reacționează la salturi instantaneu sau prea brusc',
    submovements: 'nu face corecțiile mici, neregulate, ale unei mâini',
    velocityProfile: 'corecțiile nu au forma de clopot a unei mișcări musculare',
    tremorPower: 'lipsește tremorul fiziologic',
    variability: 'răspunde prea constant',
    rmsError: 'e mai precis decât poate fi un om',
  };
  const reasons = low.slice(0, 3).map((k) => why[k]).filter(Boolean);
  if (s.illusionGateFailed && !low.length)
    return isBot
      ? 'Mișcarea arată perfect umană, dar iluzia optică nu a avut niciun efect. Urmărește poziția REALĂ a cercului, nu pe cea percepută. Nu trece.'
      : 'Mișcarea pare umană, dar nu am văzut efectul iluziei optice. Repetă testul sau verifică-te printr-un nivel superior (telefon, token).';
  if (s.verdict === 'BOT')
    return `Comportament nenatural: ${reasons.join('; ')}${s.illusionGateFailed ? '; iluzia optică nu a avut niciun efect' : ''}.`;
  return `Nu suntem siguri${reasons.length ? `: ${reasons.join('; ')}` : ''}. Repetă testul sau verifică-te printr-un nivel superior (telefon, token).`;
}

const VERDICT_TEXT = { HUMAN: 'OM', UNSURE: 'NESIGUR', BOT: 'BOT' } as const;

const STATUS_TEXT: Record<CommandResult['status'], string> = {
  HUMAN: 'OM',
  UNSURE: 'NESIGUR',
  BOT: 'BOT',
  SKIPPED: 'SĂRIT',
  RETRY: 'DE REPETAT',
};

export interface ResultArgs {
  circle: { rec: Recording; analysis: Analysis; score: ScoreResult } | null;
  simon: SimonResult | null;
  final: FinalResult;
  mode: Mode;
  onRetry(): void;
}

function phoneSection(simon: SimonResult): string {
  const rows = simon.commands
    .map((c) => {
      const v = c.score ?? 0;
      const lvl = c.status === 'SKIPPED' ? 'skip' : v >= 0.6 ? 'good' : v >= 0.35 ? 'mid' : 'bad';
      return `
      <li class="feat">
        <div class="feat-head">
          <span class="feat-name">${esc(c.title)}</span>
          <span class="chip s-${c.status.toLowerCase()}">${STATUS_TEXT[c.status]}</span>
        </div>
        ${c.status === 'SKIPPED' ? '' : `<div class="bar"><span class="${lvl}" style="width:${Math.round(v * 100)}%"></span></div>`}
        <div class="feat-detail">${esc(c.message)}</div>
      </li>`;
    })
    .join('');
  return `
    <h3 class="section-title">Modulul telefon: „Simon spune”</h3>
    ${simon.skippedReason ? `<p class="fine">${esc(simon.skippedReason)} Modulul e marcat SĂRIT, nu BOT.</p>` : ''}
    <ul class="features">${rows}</ul>`;
}

function phoneHeadline(simon: SimonResult): string | null {
  const bad = simon.commands.find((c) => c.status === 'BOT');
  if (bad) return `${bad.title}: ${bad.message}`;
  const unsure = simon.commands.find((c) => c.status === 'UNSURE');
  if (unsure) return `${unsure.title}: ${unsure.message}`;
  return null;
}

export function renderResult(root: HTMLElement, a: ResultArgs): void {
  const { circle, simon, final, mode } = a;
  const bot = mode.bot ?? mode.phoneBot;
  const botLabel = mode.bot ? BOT_LABELS[mode.bot] : mode.phoneBot ? PHONE_BOT_LABELS[mode.phoneBot] : null;

  let circleHtml = '';
  const lines: string[] = [];
  if (circle) {
    const { rec, analysis, score } = circle;
    const f = analysis.features;
    const px = rec.viewport.minSide;
    lines.push(headline(score, f, px, rec.source.startsWith('bot:')));
    const keys = (Object.keys(score.weights) as FeatureKey[]).sort((x, y) => score.weights[y] - score.weights[x]);
    const rows = keys
      .map((k) => {
        const v = score.scores[k];
        const lvl = v >= 0.6 ? 'good' : v >= 0.35 ? 'mid' : 'bad';
        return `
        <li class="feat ${k === 'illusionBias' ? 'key' : ''}">
          <div class="feat-head">
            <span class="feat-name">${LABELS[k]}</span>
            <span class="feat-weight">pondere ${Math.round(score.weights[k] * 100)}%</span>
          </div>
          <div class="bar"><span class="${lvl}" style="width:${Math.round(v * 100)}%"></span></div>
          <div class="feat-detail">${esc(detail(k, f, px))}</div>
        </li>`;
      })
      .join('');
    circleHtml = `
      ${simon ? `<h3 class="section-title">Testul cu cercul <span class="chip s-${score.verdict.toLowerCase()}">${VERDICT_TEXT[score.verdict]} · ${score.total.toFixed(2)}</span></h3>` : ''}
      <ul class="features">${rows}</ul>`;
  }
  if (simon) {
    const ph = phoneHeadline(simon);
    if (ph && (final.verdict !== 'HUMAN' || !circle)) lines.push(ph);
    if (!ph && !circle && simon.verdict === 'HUMAN') lines.push('Senzorii confirmă un om real, cu telefonul în mână.');
  }
  if (!lines.length) lines.push('Nu avem destule date pentru un verdict. Repetă testul.');

  root.innerHTML = `
    <main class="card result v-${final.verdict.toLowerCase()}">
      ${modeBadges(mode)}
      ${botLabel ? `<p class="bot-note">${esc(botLabel)}</p>` : ''}
      <div class="verdict">
        <span class="verdict-label">${VERDICT_TEXT[final.verdict]}</span>
        ${final.total !== null ? `<span class="verdict-score">scor de umanitate <strong>${final.total.toFixed(2)}</strong></span>` : ''}
      </div>
      ${lines.map((l) => `<p class="headline">${esc(l)}</p>`).join('')}
      ${circleHtml}
      ${simon ? phoneSection(simon) : ''}
      <p class="fine">Scorul e o probabilitate, nu o dovadă absolută. Nu penalizăm imprecizia, tremorul sau mișcarea lentă, ci doar comportamentul nenatural. Dacă rezultatul e „nesigur”, urmează un nivel superior: telefon sau token.</p>
      <div class="actions">
        <button class="primary" id="retry">${bot ? 'Rulează din nou' : 'Reia testul'}</button>
        ${mode.collect ? '<button id="copy">Copiază JSON</button><button id="download">Descarcă JSON</button>' : ''}
      </div>
      ${mode.collect ? '<p class="fine">Înregistrarea conține doar traiectoriile (normalizate), datele brute ale senzorilor, dimensiunea ecranului și tipul de pointer. Nu conține date personale.</p>' : ''}
      <div id="debug-slot"></div>
    </main>`;

  root.querySelector<HTMLButtonElement>('#retry')!.addEventListener('click', a.onRetry);
  if (mode.collect) {
    const json = () =>
      JSON.stringify({
        version: 2,
        createdAt: new Date().toISOString(),
        circle: circle?.rec ?? null,
        phone: simon ? { verdict: simon.verdict, score: simon.score, commands: simon.commands, recordings: simon.recordings } : null,
      });
    const copyBtn = root.querySelector<HTMLButtonElement>('#copy')!;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(json());
        copyBtn.textContent = 'Copiat ✓';
      } catch {
        copyBtn.textContent = 'Nu am putut copia. Folosește Descarcă';
      }
    });
    root.querySelector<HTMLButtonElement>('#download')!.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `pursuitcheck-${bot ?? 'human'}-${Date.now()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  if (mode.debug) {
    const slot = root.querySelector<HTMLElement>('#debug-slot')!;
    if (circle) renderDebug(slot, circle.analysis, circle.rec);
    if (simon) renderPhoneDebug(slot, simon);
  }
  root.scrollTop = 0;
}
