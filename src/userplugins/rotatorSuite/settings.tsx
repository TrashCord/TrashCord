/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { openModal } from "@utils/modal";
import { OptionType } from "@utils/types";
import { React } from "@webpack/common";
import { startAllRotators, startVoiceWatcher, stopVoiceWatcher } from "./engine";
import { AR_DEFAULT_S, BCR_DEFAULT_S, C, PALETTE, S, hooks } from "./shared";
import { RotatorSuiteModal } from "./ui";

export function msToLabel(ms: number): string {
    if (!ms) return "";
    const m = Math.round(ms / 60000);
    return m >= 60 ? `${Math.round(m / 60)}h` : `${m}m`;
}
export function minutesToMs(raw: string): number {
    const n = parseFloat(raw);
    return isNaN(n) || n <= 0 ? 0 : Math.round(n * 60000);
}
export function parseList(raw: string): string[] { return raw.split("§").map(s => s.trim()).filter(Boolean); }
export function reorder<T>(arr: T[], from: number, to: number): T[] {
    const r = [...arr]; const [x] = r.splice(from, 1); r.splice(to, 0, x); return r;
}
export function colorFor(id: string): string {
    let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
}
export function guildTag(g: any): string | null {
    return g?.profile?.tag ?? null;
}
export function getMs(sec: string): number { hooks.netTouch(); const base = Math.max(1000, (parseFloat(sec) || 30) * 1000); return S.netGuardMultiplier > 1 ? base * S.netGuardMultiplier : base; }
export function pickItem<T>(list: T[], idx: number, rnd: boolean, lastVal: T | null | undefined): { val: T | null; next: number; lastPicked: T | null } {
    if (!list.length) return { val: null, next: idx, lastPicked: lastVal ?? null };
    if (!rnd) { const i = idx % list.length; return { val: list[i], next: idx + 1, lastPicked: list[i] }; }
    if (list.length === 1) return { val: list[0], next: idx, lastPicked: list[0] };
    if (settings.store.noDuplicateRandom && lastVal != null) {
        const pool = list.filter(v => v !== lastVal);
        if (pool.length > 0) { const v = pool[Math.floor(Math.random() * pool.length)]; return { val: v, next: idx, lastPicked: v }; }
    }
    const v = list[Math.floor(Math.random() * list.length)];
    return { val: v, next: idx, lastPicked: v };
}
export function getAvatarUrl(userId: string, avatar: string | null): string {
    return avatar
        ? `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=64`
        : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(userId) >> 22n) % 6}.png`;
}
export function getEmojiUrl(id: string, animated?: boolean): string {
    return `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}`;
}
export function SettingsSep({ title, color = "#9c67ff" }: { title: string; color?: string }) {
    return (
        <div style={{ margin: "14px 0 2px", display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ flex: 1, height: 1, background: `${color}55` }} />
            <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "1px", color, whiteSpace: "nowrap" }}>{title}</span>
            <div style={{ flex: 1, height: 1, background: `${color}55` }} />
        </div>
    );
}
export const settings = definePluginSettings({
    _sOpen: {
        type: OptionType.COMPONENT, description: "",
        component: () => (
            <div style={{ marginTop: 4 }}>
                <Button variant="primary" onClick={() => openModal(props => <RotatorSuiteModal modalProps={props} />)}>
                    Open Rotator Suite Panel
                </Button>
                <div style={{ fontSize: 11, color: "#9e9e9e", marginTop: 6, lineHeight: 1.5 }}>
                    All rotator settings (intervals, enable/disable, randomize, Master Sync) are configured directly inside the panel tabs.
                </div>
            </div>
        )
    },
    _sSyncGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Master Sync" color={C.data} /> },
    globalSync: { type: OptionType.BOOLEAN, default: false, description: "Master Sync (configure in Settings tab).", onChange: () => { if (S.pluginActive) startAllRotators(); } },
    globalSyncSeconds: { type: OptionType.STRING, default: "500", description: "Master Sync interval seconds (configure in Settings tab)." },
    noDuplicateRandom: { type: OptionType.BOOLEAN, default: true, description: "No-Duplicate Random (configure in Settings tab)." },
    _sStatusGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Status" color={C.status} /> },
    statusEnabled: { type: OptionType.BOOLEAN, default: false, description: "Status rotator enabled (configure in Status tab)." },
    statusIntervalSeconds: { type: OptionType.STRING, default: "10", description: "Status interval seconds (configure in Status tab)." },
    statusRandomize: { type: OptionType.BOOLEAN, default: true, description: "Status randomize (configure in Status tab)." },
    statusRunMode: { type: OptionType.STRING, default: "all", description: "Status run mode: all | presets | none (configure in Status tab)." },
    statusSelectedPresets: { type: OptionType.STRING, default: "[]", description: "JSON array of preset names to include when run mode is presets." },
    _sClanGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Clan" color={C.clan} /> },
    clanEnabled: { type: OptionType.BOOLEAN, default: false, description: "Clan switcher enabled (configure in Clan tab)." },
    clanIntervalSeconds: { type: OptionType.STRING, default: "5", description: "Clan interval seconds (configure in Clan tab)." },
    clanAutoDetect: { type: OptionType.BOOLEAN, default: false, description: "Clan auto-detect (configure in Clan tab)." },
    clanAutoDetectRefreshSeconds: { type: OptionType.STRING, default: "429", description: "Clan auto-detect refresh seconds (configure in Clan tab)." },
    clanRandomize: { type: OptionType.BOOLEAN, default: true, description: "Clan randomize (configure in Clan tab)." },
    _sProfileGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Profile" color={C.bio} /> },
    globalNickEnabled: { type: OptionType.BOOLEAN, default: false, description: "Global display name rotation enabled (Profile tab)." },
    globalNickRandomize: { type: OptionType.BOOLEAN, default: true, description: "Randomize global display name rotation order (Profile tab)." },
    globalNickIntervalSeconds: { type: OptionType.STRING, default: "429", description: "Seconds between display name changes. Discord rate-limits /users/@me - minimum enforced at 429." },
    profilePronounsEnabled: { type: OptionType.BOOLEAN, default: false, description: "Global pronouns rotation enabled (Profile tab)." },
    pronounsRandomize: { type: OptionType.BOOLEAN, default: true, description: "Randomize global pronouns rotation order (Profile tab)." },
    pronounsIntervalSeconds: { type: OptionType.STRING, default: "30", description: "Seconds between global pronoun changes (Profile tab)." },
    profileBioEnabled: { type: OptionType.BOOLEAN, default: false, description: "Bio rotation enabled (Profile tab)." },
    bioRandomize: { type: OptionType.BOOLEAN, default: true, description: "Randomize bio rotation order (Profile tab)." },
    bioIntervalSeconds: { type: OptionType.STRING, default: "60", description: "Seconds between bio changes (Profile tab)." },
    _sAvatarGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Avatar" color="#9c67ff" /> },
    avatarEnabled: { type: OptionType.BOOLEAN, default: false, description: "Avatar rotator enabled (configure in Avatar tab)." },
    avatarIntervalSeconds: { type: OptionType.NUMBER, default: AR_DEFAULT_S, description: "Seconds between avatar changes (min 60 recommended - Discord rate-limits)." },
    avatarRandom: { type: OptionType.BOOLEAN, default: true, description: "Random avatar order - no repeats until all shown once." },
    avatarShowToast: { type: OptionType.BOOLEAN, default: false, description: "Show toast notifications for avatar changes." },
    avatarNitroCheck: { type: OptionType.BOOLEAN, default: true, description: "Skip GIF avatars automatically if no Nitro detected. Toggle in the Avatar tab." },
    avatarExcludedExtensions: { type: OptionType.STRING, default: "", description: "Comma-separated extensions to skip during avatar rotation (e.g. gif,avif)." },
    _sBannerGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Banner Color" color="#c084fc" /> },
    bannerEnabled: { type: OptionType.BOOLEAN, default: false, description: "Banner color rotator enabled (configure in Banner tab)." },
    bannerIntervalSeconds: { type: OptionType.NUMBER, default: BCR_DEFAULT_S, description: "Seconds between banner color changes." },
    bannerMode: { type: OptionType.STRING, default: "full_random", description: "Banner color cycle mode (configure in Banner tab)." },
    bannerHueRadius: { type: OptionType.NUMBER, default: 35, description: "Hue spread for avatar-hue based modes (1-180)." },
    bannerCustomBaseColor: { type: OptionType.STRING, default: "#c084fc", description: "Base color for shade/mono modes (configure in Banner tab)." },
    bannerShowToast: { type: OptionType.BOOLEAN, default: false, description: "Show toast on each banner color change." },
    bannerShowCurrentColor: { type: OptionType.BOOLEAN, default: false, description: "Show active color hex+swatch in the footer next to ColorBanner (updates live)." },
    bannerNitroCheck: { type: OptionType.BOOLEAN, default: true, description: "Auto-pause ColorBanner cycle when Nitro is detected (you can use animated banners instead). Toggle in the Banner tab." },
    _sServerProfilesGroup: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Server Profiles" color={C.nick} /> },
    nickEnabled: { type: OptionType.BOOLEAN, default: false, description: "Server nicknames master switch - when OFF, no nick timers run even if servers are toggled on." },
    nickIntervalSeconds: { type: OptionType.STRING, default: "30", description: "Seconds between server nickname changes (Server Profiles tab)." },
    nickRandomize: { type: OptionType.BOOLEAN, default: true, description: "Randomize server nickname order (Server Profiles tab)." },
    serverPronounsEnabled: { type: OptionType.BOOLEAN, default: false, description: "Server pronouns master switch - when OFF, no server pronoun timers run." },
    serverPronounsRandomize: { type: OptionType.BOOLEAN, default: true, description: "Randomize server pronoun order (Server Profiles tab)." },
    serverPronounsIntervalSeconds: { type: OptionType.STRING, default: "30", description: "Seconds between server pronoun changes (Server Profiles tab)." },
    _sVoice: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Voice Activation" color="#7986cb" /> },
    voiceActivateEnabled: { type: OptionType.BOOLEAN, default: false, description: "Enable voice-based activation (configure in Server Profiles tab).", onChange: v => { if (S.pluginActive) { stopVoiceWatcher(); if (v) startVoiceWatcher(); else startAllRotators(); } } },
    voiceActivateGlobal: { type: OptionType.BOOLEAN, default: false, description: "Global: activate ALL server nick+pronoun rotators when in any voice/call. Overrides per-server." },
    _sMisc: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Misc" color={C.hint} /> },
    showButton: { type: OptionType.BOOLEAN, default: true, description: "Show the Rotator Suite button in the user area (bottom-left)." },
    showHeaderButton: { type: OptionType.BOOLEAN, default: false, description: "Show the Rotator Suite button in the header bar." },
    autoStart: { type: OptionType.BOOLEAN, default: true, description: "Auto-start all enabled rotators when Discord loads." },
    enableLogs: { type: OptionType.BOOLEAN, default: false, description: "Print rotator activity and errors to the console (F12)." },
    stopOnInvisible: { type: OptionType.BOOLEAN, default: true, description: "Pause all rotators automatically when status is set to invisible." },
    noStartInvisible: { type: OptionType.BOOLEAN, default: true, description: "Do not start rotators on plugin start or enable if your status is invisible. They start automatically once you become visible." },
    _sNetGuard: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Network Guard" color="#26c6da" /> },
    netGuardEnabled: { type: OptionType.BOOLEAN, default: true, description: "Throttle or pause rotators when RTT is high (bufferbloat protection)." },
    netGuardRttThreshold: { type: OptionType.NUMBER, default: 200, description: "RTT ms threshold. Above this → slow ×3/×5. Above 2.5× → full pause." },
    _sConsoleCleaner: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Console Cleaner" color="#66bb6a" /> },
    consoleCleanerEnabled: { type: OptionType.BOOLEAN, default: true, description: "Intercept console.error/warn and auto-clear after N entries to prevent Discord crash." },
    consoleCleanThreshold: { type: OptionType.NUMBER, default: 500, description: "Error+warn count before threshold-clear (min 50)." },
    _sWeather: { type: OptionType.COMPONENT, description: "", component: () => <SettingsSep title="Weather" color="#64b5f6" /> },
    weatherEnabled: { type: OptionType.BOOLEAN, default: false, description: "Enable weather data polling (used in eval and standalone status)." },
    weatherCity: { type: OptionType.STRING, default: "", description: "City for weather data (e.g. Rome, New York, Tokyo)." },
    weatherUnit: { type: OptionType.STRING, default: "C", description: "Temperature unit: C or F." },
    weatherIntervalMin: { type: OptionType.NUMBER, default: 25, description: "Minutes between weather data refreshes." },
    weatherStandaloneEnabled: { type: OptionType.BOOLEAN, default: false, description: "Apply weather as standalone Discord status (independent from rotator)." },
    weatherTemplate: { type: OptionType.STRING, default: "{emoji} {temp} · {city}", description: "Standalone weather status template. Tokens: {emoji} {temp} {city} {condition}" },
});
