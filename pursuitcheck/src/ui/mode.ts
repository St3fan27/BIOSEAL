import type { BotKind, PhoneBotKind } from '../types';

export interface Mode {
  /** ?debug: grafice, valori brute, ținta percepută (model), buton de calibrare */
  debug: boolean;
  /** ?collect: export JSON al înregistrării, pentru calibrare */
  collect: boolean;
  /** ?bot=perfect|delayed|humanlike|simhuman: boți pentru testul cu cercul */
  bot: BotKind | null;
  /** ?bot=still|shaker|injectedTap: boți pentru modulul telefon (merg și pe laptop) */
  phoneBot: PhoneBotKind | null;
  /** ?simon: rulează modulul telefon și pe un dispozitiv care nu pare telefon */
  forceSimon: boolean;
}

const BOTS: BotKind[] = ['perfect', 'delayed', 'humanlike', 'simhuman'];
const PHONE_BOTS: PhoneBotKind[] = ['still', 'shaker', 'injectedTap'];

export function readMode(): Mode {
  const p = new URLSearchParams(location.search);
  const b = p.get('bot') ?? '';
  return {
    debug: p.has('debug'),
    collect: p.has('collect'),
    bot: (BOTS as string[]).includes(b) ? (b as BotKind) : null,
    phoneBot: (PHONE_BOTS as string[]).includes(b) ? (b as PhoneBotKind) : null,
    forceSimon: p.has('simon'),
  };
}

/** Telefon/tabletă: ecran tactil principal și API de senzori. Pe laptop, modulul nu rulează. */
export function isPhoneDevice(): boolean {
  return window.matchMedia('(pointer: coarse)').matches && 'DeviceMotionEvent' in window;
}

export function shouldRunSimon(mode: Mode): boolean {
  if (mode.phoneBot) return true;
  if (mode.bot) return false;
  return mode.forceSimon || isPhoneDevice();
}
