/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { findByProps } from "@webpack";

export interface CropParams { ox: number; oy: number; zoom: number; rot: number; }
export interface AvatarEntry { id: string; label: string; data: string; cropParams?: CropParams; previewData?: string;  stored?: boolean; }
export interface ArStoreData { avatars: AvatarEntry[]; seqIndex: number; shuffleQueue: number[]; }
export interface WxCache { emoji: string; tempC: string; tempF: string; city: string; condition: string; fetchedAt: number; }
export type BcrCycleMode =
    | "full_random" | "avatar_hue" | "mono_cycle" | "warm" | "cool" | "pastel"
    | "dark" | "vivid" | "gradient_walk" | "chromatic" | "rgb_loop" | "complementary"
    | "triadic" | "analogous" | "earth" | "neon" | "sunset" | "ocean"
    | "shade_light_dark" | "shade_dark_light" | "shade_oscillate"
    | "favs_sequential" | "favorites_only" | "favorites_mix" | "favorites_hue" | "favs_shade";
export interface BcrStoreData { favorites: string[]; usedFavs: string[]; wasRunning: boolean; currentColor: string | null; }
export type StatusType = "online" | "idle" | "dnd" | "invisible" | "auto";
export type NickMode = "custom" | "global" | "both";
export interface GuildEntry {
    id: string; name: string; nicks: string[]; enabled: boolean; seqIndex: number;
    manual: boolean; nickMode: NickMode; lastNickVal?: string | null;
    guildPronouns: string[]; guildPronounsEnabled: boolean;
    guildPronounsSeqIdx: number; guildPronounsLastVal: string | null;
    guildPronounsMode: NickMode; voiceActivated: boolean;
    nickVoiceEnabled: boolean;
    pronounsVoiceEnabled: boolean;
}
export interface StatusEntry {
    emojiName: string | null; emojiId: string | null; text: string;
    animated?: boolean; status?: StatusType; preset?: string;
    clearAfter?: number;
}
export interface StatusPreset { id: string; name: string; clearAfter?: number; }
export interface StoreData {
    createdAt: string; globalNicks: string[]; guilds: GuildEntry[];
    bioEntries: string[]; pronounsList: string;
    statusEntries: StatusEntry[]; statusPresets: StatusPreset[];
    statuses?: string;
    clanIds: string[];
    statusSeqIdx: number; clanSeqIdx: number; bioSeqIdx: number; prSeqIdx: number;
    statusLastVal?: string | null; clanLastVal?: string | null;
    bioLastVal?: string | null; prLastVal?: string | null;
    globalNickEntries: string[]; globalNickSeqIdx: number; globalNickLastVal?: string | null;
    globalGuildPronouns: string[];
    clanServerNames?: Record<string, { name: string; tag: string | null }>;
}
export type TabId = "status" | "clan" | "profile" | "avatar" | "colorbanner" | "servers" | "data";
export type SortMode = "name" | "enabled" | "nicks" | "running" | "pronouns";
export const SK = "RS_v1";
export const AR_SK = "AvatarRotator_v6";
export const RS_CLOSE_SK = "RS_closeConfig_v1";
export const RS_CLOSE_LS = "rs_close_v1";
export const AR_DEFAULT_S = 300;
export const AR_WARN_S = 60;
export const AR_CIRC_R = 115;
export const AR_CIRC_D = AR_CIRC_R * 2;
export const AR_CONT_H = 300;
export const AR_EXP_S = 512;
export const AR_GIF_CROP = true;
export const AR_GIF_S = 256;
export const AR_GIF_MAX_FRAMES = 100;
export const AR_ACCEPT = ".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif";
export const AR_ALL_EXTS = ["png", "jpg", "jpeg", "jfif", "gif", "webp", "avif"] as const;
export const AR = {
    bg1: "var(--background-tertiary)",
    bg2: "rgba(156,103,255,.09)",
    line: "rgba(255,255,255,.07)",
    accent: "#9c67ff",
    aD: "rgba(156,103,255,.18)",
    green: "#3ba55c",
    red: "#ed4245",
    text: "#e0d8ff",
    sub: "var(--text-muted)",
    warn: "#faa61a",
};
export const AR_EXT_COLORS: Record<string, string> = {
    png: "#5865f2", jpg: "#43b581", jpeg: "#43b581", jfif: "#4a9e70",
    gif: "#faa61a", webp: "#9c67ff", avif: "#00b0f4",
};
export const PALETTE = ["#7c4dff","#9c67ff","#b24df7","#6a1fff","#a855f7","#8b5cf6","#7e22ce","#c084fc","#d946ef","#a21caf","#6d28d9","#4c1d95"];
export const UNICODE_EMOJI_RE = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})\s*/u;
export const CUSTOM_EMOJI_RE = /^:([^:]+):(\d{17,20}):\s*/;
export const DISCORD_EMOJI_RE = /<a?:([^:]+):(\d+)>/;
export const WX_EMOJI: Record<number, string> = {
    113:"☀️",116:"⛅",119:"☁️",122:"☁️",143:"🌫️",176:"🌦️",179:"🌨️",182:"🌧️",185:"🌧️",
    200:"⛈️",227:"🌨️",230:"❄️",248:"🌫️",260:"🌫️",263:"🌦️",266:"🌦️",281:"🌧️",284:"🌧️",
    293:"🌧️",296:"🌧️",299:"🌧️",302:"🌧️",305:"🌧️",308:"🌧️",311:"🌧️",314:"🌧️",317:"🌨️",
    320:"🌨️",323:"🌨️",326:"🌨️",329:"❄️",332:"❄️",335:"❄️",338:"❄️",350:"🌨️",353:"🌧️",
    356:"🌧️",359:"🌧️",362:"🌨️",365:"🌨️",368:"🌨️",371:"❄️",374:"🌨️",377:"🌨️",
    386:"⛈️",389:"⛈️",392:"⛈️",395:"⛈️",
};
export const BCR_SK = "BannerColorRotator_v3";
export const BCR_DEFAULT_S = 300;
export const BCR_MODES: { id: BcrCycleMode; emoji: string; label: string; desc: string; needsBase?: boolean; needsHueR?: boolean }[] = [
    { id: "full_random", emoji: "🎲", label: "Full Random", desc: "Any hex, 32-batch no repeats" },
    { id: "avatar_hue", emoji: "🖼", label: "Avatar Hue", desc: "Near your avatar color", needsHueR: true },
    { id: "mono_cycle", emoji: "🔵", label: "Mono Cycle", desc: "All shades of base color", needsBase: true },
    { id: "warm", emoji: "🔥", label: "Warm", desc: "Reds, oranges, yellows" },
    { id: "cool", emoji: "❄️", label: "Cool", desc: "Blues, purples, teals" },
    { id: "pastel", emoji: "🌸", label: "Pastel", desc: "Soft high-lightness tones" },
    { id: "dark", emoji: "🌑", label: "Dark", desc: "Very dark shades" },
    { id: "vivid", emoji: "⚡", label: "Vivid", desc: "High saturation" },
    { id: "gradient_walk", emoji: "🌈", label: "Gradient Walk", desc: "Smooth hue drift" },
    { id: "chromatic", emoji: "🎡", label: "Chromatic", desc: "Full hue wheel sweep" },
    { id: "rgb_loop", emoji: "🔴", label: "RGB Loop", desc: "R→G→B shades" },
    { id: "complementary", emoji: "🔄", label: "Complementary", desc: "Opposite hues 180°" },
    { id: "triadic", emoji: "△", label: "Triadic", desc: "Three hues 120° apart" },
    { id: "analogous", emoji: "〰", label: "Analogous", desc: "Near avatar hue", needsHueR: true },
    { id: "earth", emoji: "🌍", label: "Earth Tones", desc: "Browns, ochres" },
    { id: "neon", emoji: "💡", label: "Neon", desc: "100% saturation" },
    { id: "sunset", emoji: "🌅", label: "Sunset", desc: "Warm reds, golds" },
    { id: "ocean", emoji: "🌊", label: "Ocean", desc: "Deep teals and blues" },
    { id: "shade_light_dark", emoji: "⬛", label: "Shade L→D", desc: "Base light to dark", needsBase: true },
    { id: "shade_dark_light", emoji: "⬜", label: "Shade D→L", desc: "Base dark to light", needsBase: true },
    { id: "shade_oscillate", emoji: "↕️", label: "Shade Oscillate", desc: "Base bouncing L↔D", needsBase: true },
    { id: "favs_sequential", emoji: "📋", label: "Favs Sequential", desc: "Favorites in order" },
    { id: "favorites_only", emoji: "⭐", label: "Favs Only", desc: "Favorites shuffled" },
    { id: "favorites_mix", emoji: "🎨", label: "Favs + Random", desc: "50/50 favs & random" },
    { id: "favorites_hue", emoji: "🎯", label: "Favs + Hue", desc: "Favs or near-avatar hue", needsHueR: true },
    { id: "favs_shade", emoji: "🎭", label: "Favs Shade", desc: "Each fav with shade variation" },
];
export const STATUS_OPTIONS: { value: StatusType; label: string; color: string; hint: string }[] = [
    { value: "online", label: "Online", color: "#23a55a", hint: "Sets your presence to Online - you appear active and available to everyone." },
    { value: "idle", label: "Idle", color: "#f0b232", hint: "Sets your presence to Idle - shows you as away (crescent moon icon)." },
    { value: "dnd", label: "DND", color: "#f23f43", hint: "Do Not Disturb - suppresses all notifications and marks you as busy." },
    { value: "invisible", label: "Invis", color: "#80848e", hint: "Invisible - you appear fully offline to others while still using Discord." },
    { value: "auto", label: "Auto", color: "#9c67ff", hint: "Auto - keeps your current presence unchanged; only updates the status text/emoji." },
];
export const NM_NEXT: Record<NickMode, NickMode> = { custom: "global", global: "both", both: "custom" };
export const NM_LABEL: Record<NickMode, string> = { custom: "Custom", global: "Global", both: "Both" };
export const NM_COLOR: Record<NickMode, string> = { custom: "#9575cd", global: "#4dd0e1", both: "#f48fb1" };
export const C = {
    status: "#4caf50", clan: "#42a5f5", bio: "#ce93d8", pronoun: "#f48fb1",
    nick: "#4dd0e1", data: "#ffa726", enabled: "#66bb6a", text: "#f0eaff",
    hint: "#9e9e9e", muted: "#5a4a7a", del: "#ef9a9a",
};
export const ACT = "#43a047";
export const INACT = "#e53935";
export const GLOBAL_NICK_MIN_MS = 429000;
export const RS_EVAL = "eval ";
export const EVAL_SNIPPETS: { cat: string; items: [string, string][] }[] = [
    { cat: "🕐 Time", items: [
        ["HH:MM:SS", "eval var f=t=>(t<10?'0':'')+t,d=new Date();`${f(d.getHours())}:${f(d.getMinutes())}:${f(d.getSeconds())}`"],
        ["HH:MM", "eval var f=t=>(t<10?'0':'')+t,d=new Date();`${f(d.getHours())}:${f(d.getMinutes())}`"],
        ["H:MM am/pm", "eval new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})"],
        ["Full time", "eval new Date().toLocaleTimeString()"],
        ["Hour :00", "eval new Date().getHours()+':00'"],
    ]},
    { cat: "📅 Date", items: [
        ["Short date", "eval new Date().toLocaleDateString()"],
        ["DD/MM/YYYY", "eval var d=new Date();`${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`"],
        ["DD/MM", "eval var d=new Date();`${d.getDate()}/${d.getMonth()+1}`"],
        ["Month/Year", "eval var d=new Date();`${d.getMonth()+1}/${d.getFullYear()}`"],
        ["Day name", "eval ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date().getDay()]"],
        ["Day short", "eval ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()]"],
        ["Date+Time", "eval new Date().toLocaleString()"],
        ["Month name", "eval ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][new Date().getMonth()]"],
    ]},
    { cat: "🕛 Emoji clock", items: [
        ["Clock emoji", "eval ['🕛','🕐','🕑','🕒','🕓','🕔','🕕','🕖','🕗','🕘','🕙','🕚'][new Date().getHours()%12]"],
        ["Moon phase", "eval ['🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘'][Math.floor(new Date().getDate()/3.75)%8]"],
        ["Day emoji", "eval ['☀️','🌙','🌙','🌙','☀️','☀️','☀️'][new Date().getDay()]"],
        ["AM/PM emoji", "eval new Date().getHours()<12?'🌅':'🌆'"],
    ]},
    { cat: "🎲 Fun", items: [
        ["Random 1-100", "eval Math.floor(Math.random()*100)+1"],
        ["Coin flip", "eval Math.random()<.5?'heads':'tails'"],
        ["Dice 🎲", "eval ['⚀','⚁','⚂','⚃','⚄','⚅'][Math.floor(Math.random()*6)]"],
        ["Random color", "eval '#'+Math.floor(Math.random()*0xFFFFFF).toString(16).padStart(6,'0')"],
        ["Magic 8-ball", "eval ['Yes','No','Maybe','Ask later','Definitely','Unlikely'][Math.floor(Math.random()*6)]"],
        ["Slot 🎰", "eval ['🍒','🍋','🔔','⭐','💎','7️⃣'][Math.floor(Math.random()*6)]+['🍒','🍋','🔔','⭐','💎','7️⃣'][Math.floor(Math.random()*6)]+['🍒','🍋','🔔','⭐','💎','7️⃣'][Math.floor(Math.random()*6)]"],
        ["Random flag", "eval ['🇮🇹','🇺🇸','🇬🇧','🇫🇷','🇩🇪','🇯🇵','🇪🇸','🇧🇷'][Math.floor(Math.random()*8)]"],
    ]},
    { cat: "📊 System", items: [
        ["Memory MB", "eval Math.round(performance.memory?.usedJSHeapSize/1048576||0)+'MB'"],
        ["Timestamp", "eval Date.now()"],
        ["ISO time", "eval new Date().toISOString().slice(11,19)"],
        ["UTC offset", "eval 'UTC'+(new Date().getTimezoneOffset()>0?'-':'+')+Math.abs(new Date().getTimezoneOffset()/60)"],
    ]},
    { cat: "🌤️ Weather", items: [
        ["Temp °C", "eval (window.__rsWx?.emoji??'?')+' '+(window.__rsWx?.tempC??'?')+'°C'"],
        ["Temp °F", "eval (window.__rsWx?.emoji??'?')+' '+(window.__rsWx?.tempF??'?')+'°F'"],
        ["Wx + City", "eval (window.__rsWx?.emoji??'?')+' '+(window.__rsWx?.tempC??'?')+'°C · '+(window.__rsWx?.city??'?')"],
        ["Wx + Cond", "eval (window.__rsWx?.emoji??'?')+' '+(window.__rsWx?.tempC??'?')+'°C '+(window.__rsWx?.condition??'')"],
        ["Wx+City+Time", "eval var f=t=>(t<10?'0':'')+t,d=new Date();`${window.__rsWx?.emoji??'?'} ${window.__rsWx?.tempC??'?'}°C · ${window.__rsWx?.city??'?'} | ${f(d.getHours())}:${f(d.getMinutes())}:${f(d.getSeconds())}`"],
        ["Full combo", "eval var f=t=>(t<10?'0':'')+t,d=new Date();`${window.__rsWx?.emoji??'?'} ${window.__rsWx?.tempC??'?'}°C · ${window.__rsWx?.city??'?'} | 𖤍 | ${f(d.getHours())}:${f(d.getMinutes())}:${f(d.getSeconds())}`"],
    ]},
];
export const EVAL_TOKENS: { label: string; code: string; pad: boolean }[] = [
    { label: "HH:MM:SS", code: "${f(d.getHours())}:${f(d.getMinutes())}:${f(d.getSeconds())}", pad: true },
    { label: "HH:MM", code: "${f(d.getHours())}:${f(d.getMinutes())}", pad: true },
    { label: "H:MM am/pm", code: "${new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}", pad: false },
    { label: "Day name", code: "${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()]}", pad: false },
    { label: "DD/MM/YYYY", code: "${new Date().toLocaleDateString()}", pad: false },
    { label: "DD/MM", code: "${new Date().getDate()}/${new Date().getMonth()+1}", pad: false },
    { label: "Month name", code: "${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][new Date().getMonth()]}", pad: false },
    { label: "Year", code: "${new Date().getFullYear()}", pad: false },
    { label: "Clock emoji", code: "${['🕛','🕐','🕑','🕒','🕓','🕔','🕕','🕖','🕗','🕘','🕙','🕚'][new Date().getHours()%12]}", pad: false },
    { label: "Moon phase", code: "${['🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘'][Math.floor(new Date().getDate()/3.75)%8]}", pad: false },
    { label: "Random 1-100", code: "${Math.floor(Math.random()*100)+1}", pad: false },
    { label: "Dice 🎲", code: "${['⚀','⚁','⚂','⚃','⚄','⚅'][Math.floor(Math.random()*6)]}", pad: false },
    { label: "Magic 8-ball", code: "${['Yes','No','Maybe','Ask later','Definitely','Unlikely'][Math.floor(Math.random()*6)]}", pad: false },
    { label: "Random flag", code: "${['🇮🇹','🇺🇸','🇬🇧','🇫🇷','🇩🇪','🇯🇵','🇪🇸','🇧🇷'][Math.floor(Math.random()*8)]}", pad: false },
    { label: "Random color", code: "${'#'+Math.floor(Math.random()*0xFFFFFF).toString(16).padStart(6,'0')}", pad: false },
    { label: "🌤 Wx emoji", code: "${window.__rsWx?.emoji??'?'}", pad: false },
    { label: "🌡 Temp °C", code: "${window.__rsWx?.tempC??'?'}°C", pad: false },
    { label: "🌡 Temp °F", code: "${window.__rsWx?.tempF??'?'}°F", pad: false },
    { label: "📍 Wx city", code: "${window.__rsWx?.city??'?'}", pad: false },
    { label: "💬 Wx cond", code: "${window.__rsWx?.condition??'?'}", pad: false },
];
export const S = {
    arAvatars: [] as AvatarEntry[],
    arSeqIndex: 0,
    arShuffleQueue: [] as number[],
    arRotatorTimer: null as ReturnType<typeof setTimeout> | null,
    arApplyPromise: Promise.resolve() as Promise<void>,
    bcrFavorites: [] as string[],
    bcrUsedFavs: [] as string[],
    bcrRandomBatch: [] as string[],
    bcrSeqBatch: [] as string[],
    bcrRotatorTimer: null as ReturnType<typeof setTimeout> | null,
    bcrCachedHue: null as number | null,
    bcrGradientState: null as [number, number, number] | null,
    bcrMonoBaseHue: null as number | null,
    bcrSeqBaseHue: 0,
    bcrShadeStep: 0,
    bcrShadeDir: 1,
    bcrCurrentColor: null as string | null,
    bcrOnColorApplied: null as ((hex: string) => void) | null,
    storeCreatedAt: "",
    globalNicks: [] as string[],
    guilds: [] as GuildEntry[],
    bioEntries: [] as string[],
    pronounsList: "",
    statusEntries: [] as StatusEntry[],
    statusPresets: [] as StatusPreset[],
    clanIds: [] as string[],
    clanServerNames: {} as Record<string, { name: string; tag: string | null }>,
    statusSeqIdx: 0,
    clanSeqIdx: 0,
    bioSeqIdx: 0,
    prSeqIdx: 0,
    statusLastVal: null as string | null,
    clanLastVal: null as string | null,
    bioLastVal: null as string | null,
    prLastVal: null as string | null,
    globalNickEntries: [] as string[],
    globalNickSeqIdx: 0,
    globalNickLastVal: null as string | null,
    globalGuildPronouns: [] as string[],
    wxCache: null as WxCache | null,
    wxTimer: null as ReturnType<typeof setTimeout> | null,
    cachedToken: null as any,
    cachedGuildStore: null as any,
    cachedClanGuilds: [] as string[],
    lastClanFetch: 0,
    statusTimer: null as ReturnType<typeof setTimeout> | null,
    clanTimer: null as ReturnType<typeof setTimeout> | null,
    clanAbortCtrl: null as AbortController | null,
    bcrApplyPromise: Promise.resolve() as Promise<void>,
    bioTimer: null as ReturnType<typeof setTimeout> | null,
    pronounsTimer: null as ReturnType<typeof setTimeout> | null,
    globalNickTimer: null as ReturnType<typeof setTimeout> | null,
    globalSyncTimer: null as ReturnType<typeof setTimeout> | null,
    lastGlobalNickApply: 0,
    pluginActive: false,
    lastVoiceGuildId: null as string | null,
    cachedVoiceStateStore: null as any,
    cachedChannelStore: null as any,
    globalStopTimer: null as ReturnType<typeof setTimeout> | null,
    globalStopEndTime: null as number | null,
    isManualStop: false,
    invisibleWatchInterval: null as ReturnType<typeof setInterval> | null,
    wasInvisible: false,
    cachedPresenceStore: null as any,
    netGuardMultiplier: 1,
    netGuardPaused: false,
    _netHighCount: 0,
    _consolePatched: false,
    _origConsoleErr: null as typeof console.error | null,
    _origConsoleWarn: null as typeof console.warn | null,
    _consoleErrCount: 0,
    _consoleClearTimer: null as ReturnType<typeof setInterval> | null,
    _consoleErrHandler: null as ((e: Event) => void) | null,
    _consoleRejHandler: null as ((e: Event) => void) | null,
    closeStatusEnabled: false,
    closeStatusText: "",
    closeStatusEmoji: "",
    closeStatusType: "auto" as StatusType,
    closeClanEnabled: false,
    closeClanId: "",
    closeBannerEnabled: false,
    closeBannerColor: "#111214",
    statusBlockedUntil: 0,
    statusApplyChain: Promise.resolve() as Promise<void>,
};
export const domTagCache = new Map<string, string>();
export const clanRejected = new Set<string>();
export const nickTimers = new Map<string, ReturnType<typeof setTimeout>>();
export const guildPronounsTimers = new Map<string, ReturnType<typeof setTimeout>>();
export const sleepTimers = new Map<ReturnType<typeof setTimeout>, () => void>();
export function rsSleep(ms: number): Promise<void> {
    return new Promise(resolve => {
        const timeout = setTimeout(() => {
            sleepTimers.delete(timeout);
            resolve();
        }, ms);
        sleepTimers.set(timeout, resolve);
    });
}
export function clearSleepTimers() {
    for (const [timeout, resolve] of sleepTimers) {
        clearTimeout(timeout);
        resolve();
    }
    sleepTimers.clear();
}
export const uiSubscribers = new Set<() => void>();
export function subscribe(fn: () => void): () => void {
    uiSubscribers.add(fn);
    return () => { uiSubscribers.delete(fn); };
}
let emitSig = "";
let emitTimer: ReturnType<typeof setTimeout> | null = null;
const uiSig = () => [nickTimers.size, guildPronounsTimers.size, S.statusTimer !== null, S.clanTimer !== null, S.bioTimer !== null, S.pronounsTimer !== null, S.globalNickTimer !== null, S.globalSyncTimer !== null, S.arRotatorTimer !== null, S.bcrRotatorTimer !== null, S.isManualStop, S.wasInvisible, S.netGuardPaused, S.netGuardMultiplier, S.wxCache?.fetchedAt, S.globalStopEndTime, S.pluginActive].join("|");
export function emitNow() { if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; } emitSig = uiSig(); for (const fn of uiSubscribers) fn(); }
export function emit() { if (emitTimer !== null || !S.pluginActive) return; emitTimer = setTimeout(() => { emitTimer = null; if (uiSig() !== emitSig) emitNow(); }, 300); }
export function cancelEmit() { if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; } }
export function computeRunning(): boolean {
    return nickTimers.size > 0
        || guildPronounsTimers.size > 0
        || S.statusTimer !== null
        || S.clanTimer !== null
        || S.bioTimer !== null
        || S.pronounsTimer !== null
        || S.globalNickTimer !== null
        || S.globalSyncTimer !== null
        || S.arRotatorTimer !== null
        || S.bcrRotatorTimer !== null;
}
const writeStore = (): Promise<void> => DataStore.set(SK, {
    createdAt: S.storeCreatedAt, globalNicks: S.globalNicks,
    guilds: S.guilds.map(g => { const { lastNickVal: _, ...rest } = g as any; return rest; }),
    bioEntries: S.bioEntries, pronounsList: S.pronounsList, statusEntries: S.statusEntries, statusPresets: S.statusPresets, clanIds: S.clanIds,
    statusSeqIdx: S.statusSeqIdx, clanSeqIdx: S.clanSeqIdx, bioSeqIdx: S.bioSeqIdx, prSeqIdx: S.prSeqIdx,
    statusLastVal: S.statusLastVal, clanLastVal: S.clanLastVal, bioLastVal: S.bioLastVal, prLastVal: S.prLastVal,
    globalNickEntries: S.globalNickEntries, globalNickSeqIdx: S.globalNickSeqIdx, globalNickLastVal: S.globalNickLastVal,
    globalGuildPronouns: S.globalGuildPronouns, clanServerNames: S.clanServerNames,
} as StoreData);
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveDue = 0;
export const saveDataNow = (): Promise<void> => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } emit(); return writeStore(); };
export const saveData = (delay = 800): void => {
    emit();
    const due = Date.now() + delay;
    if (saveTimer && saveDue <= due) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveDue = due;
    saveTimer = setTimeout(() => { saveTimer = null; void writeStore(); }, delay);
};
export const flushSave = (): void => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; void writeStore(); } };
export const hooks = { netTouch: () => {} };
export function bcrIsValidHex(v: string): boolean { return /^#[0-9a-fA-F]{6}$/.test(v); }
export function bcrHsvToHex(h: number, s: number, v: number): string {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); v = Math.max(0, Math.min(1, v));
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    const toB = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
    return "#" + toB(r) + toB(g) + toB(b);
}
export function bcrHexToHsv(hex: string): [number, number, number] {
    const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d !== 0) {
        switch (max) {
            case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
            case g: h = ((b - r) / d + 2) * 60; break;
            case b: h = ((r - g) / d + 4) * 60; break;
        }
    }
    return [h, max === 0 ? 0 : d / max, max];
}
export function bcrHslToHex(h: number, s: number, l: number): string {
    s /= 100; l /= 100;
    const v = l + s * Math.min(l, 1 - l);
    return bcrHsvToHex(h, v === 0 ? 0 : 2 * (1 - l / v), v);
}
export function bcrRandomHex(): string { return "#" + Math.floor(Math.random() * 0xFFFFFF).toString(16).padStart(6, "0"); }
export function bcrSfShuffle<T>(arr: T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}
export function bcrBuildBatch(size: number, gen: () => string): string[] {
    const set = new Set<string>(); let tries = 0;
    while (set.size < size && tries++ < size * 8) set.add(gen());
    return [...set];
}
export type LoopKey = "statusTimer" | "clanTimer" | "bioTimer" | "pronounsTimer" | "globalNickTimer" | "globalSyncTimer";
interface LoopOpts {
    skip: () => boolean;
    enabled: () => boolean;
    ms: () => number;
    tick: () => void;
    save?: boolean;
}
export function makeLoop(key: LoopKey, o: LoopOpts) {
    const schedule = () => {
        if (S[key] !== null) return;
        S[key] = setTimeout(() => {
            S[key] = null;
            if (o.skip()) return;
            o.tick();
            if (o.save !== false) saveData(1000);
            if (o.enabled()) schedule();
        }, o.ms());
        emit();
    };
    const stop = () => { if (S[key]) { clearTimeout(S[key]!); S[key] = null; } emit(); };
    return { schedule, stop };
}
export function getToken(): string | null { if (!S.cachedToken) S.cachedToken = findByProps("getToken"); return S.cachedToken?.getToken?.() ?? null; }
export function getGuildStore() { if (!S.cachedGuildStore) S.cachedGuildStore = findByProps("getGuilds"); return S.cachedGuildStore; }
export function getDiscordGuilds(): { id: string; name: string }[] {
    try { return Object.values(getGuildStore()?.getGuilds?.() ?? {}).map((x: any) => ({ id: x.id, name: x.name })); }
    catch { return []; }
}
export function syncGuildsFromDiscord() {
    for (const { id, name } of getDiscordGuilds())
        if (!S.guilds.find(g => g.id === id))
            S.guilds.push({ id, name, nicks: [], enabled: false, seqIndex: 0, manual: false, nickMode: "both", guildPronouns: [], guildPronounsEnabled: false, guildPronounsSeqIdx: 0, guildPronounsLastVal: null, guildPronounsMode: "both", voiceActivated: false, nickVoiceEnabled: false, pronounsVoiceEnabled: false });
}
