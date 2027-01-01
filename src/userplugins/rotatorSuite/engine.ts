/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { findByProps } from "@webpack";
import { FluxDispatcher, UserStore, showToast } from "@webpack/common";
import { arGetActive, arSchedule, arStartRotator, arStopRotator, arToast, bcrApplyColor, bcrStartRotator, bcrStopRotator } from "./media";
import { applyClan, applyStatus, bioLoop, clanLoop, globalNickLoop, globalSyncLoop, globalTick, parseDiscordEmoji, pronounsForGuild, pronounsLoop, scheduleGuildPronounsTick, scheduleNickTick, startGuildPronouns, startNickGuild, statusLoop, stopAllGuildPronouns, stopAllNicks, stopGuildPronouns, stopNickGuild } from "./rotators";
import { getMs, log, settings } from "./settings";
import type { WxCache } from "./shared";
import { RS_CLOSE_LS, RS_CLOSE_SK, S, WX_EMOJI, bcrIsValidHex, closeConfig, emit, flushSave, getToken, guildPronounsTimers, halted, nickTimers, setCloseConfig } from "./shared";

function stopRotators() {
    stopAllNicks(); stopAllGuildPronouns();
    for (const loop of [statusLoop, clanLoop, bioLoop, pronounsLoop, globalNickLoop, globalSyncLoop]) loop.stop();
    stopVoiceWatcher(); bcrStopRotator(); arStopRotator();
}
export function stopAllRotators() { stopRotators(); wxStop(); }
export function startAllRotators() {
    stopAllRotators();
    if (halted()) return;
    if (settings.store.avatarEnabled && arGetActive().length) arStartRotator(false);
    if (settings.store.clanEnabled) clanLoop.schedule();
    if (settings.store.globalSync) {
        globalTick(); globalSyncLoop.schedule();
    } else {
        if (settings.store.statusEnabled) statusLoop.schedule();
        if (settings.store.profileBioEnabled) bioLoop.schedule();
        if (settings.store.profilePronounsEnabled) pronounsLoop.schedule();
        if (settings.store.globalNickEnabled) globalNickLoop.schedule();
        if (!settings.store.voiceActivateGlobal) {
            if (settings.store.nickEnabled)
                for (const g of S.guilds.filter(x => x.enabled && !x.voiceActivated)) startNickGuild(g);
            for (const g of S.guilds.filter(x => x.guildPronounsEnabled && !x.voiceActivated && pronounsForGuild(x).length > 0))
                startGuildPronouns(g);
        }
    }
    if (settings.store.voiceActivateEnabled) startVoiceWatcher();
    if (settings.store.bannerEnabled) bcrStartRotator(false);
    if (settings.store.weatherEnabled) wxStart();
    emit();
}
function formatStopDuration(ms: number): string {
    if (ms < 60000) return `${Math.round(ms / 1000)}s`;
    if (ms < 3600000) return `${Math.round(ms / 60000)}m`;
    return `${Math.round(ms / 3600000)}h`;
}
export function clearGlobalStop() {
    if (S.globalStopTimer) clearTimeout(S.globalStopTimer);
    S.globalStopTimer = null; S.globalStopEndTime = null;
}
export function doGlobalStop(durationMs: number | null) {
    S.isManualStop = true;
    stopAllRotators();
    void applyOnCloseAll();
    clearGlobalStop();
    if (durationMs !== null && durationMs > 0) {
        S.globalStopEndTime = Date.now() + durationMs;
        S.globalStopTimer = setTimeout(() => {
            S.isManualStop = false; S.globalStopEndTime = null; S.globalStopTimer = null;
            if (S.pluginActive && !S.wasInvisible) startAllRotators();
            showToast({ text: "All Rotators resumed (timer ended)", variant: "success" });
        }, durationMs);
    }
    emit();
    showToast({ text: durationMs ? `Rotators stopped for ${formatStopDuration(durationMs)}` : "All Rotators stopped" });
}
export function doGlobalResume() {
    S.isManualStop = false;
    clearGlobalStop();
    if (S.pluginActive) startAllRotators();
    emit();
    showToast({ text: "All Rotators resumed", variant: "success" });
}
function getMyCurrentStatus(): string {
    try {
        if (!S.cachedPresenceStore) S.cachedPresenceStore = findByProps("getStatus", "getActivities");
        const user = UserStore.getCurrentUser();
        if (!user) return "unknown";
        return S.cachedPresenceStore?.getStatus?.(user.id) ?? "unknown";
    } catch { return "unknown"; }
}
let invisWatching = false;
let presenceStore: any = null;
function checkInvisible() {
    if (!S.pluginActive) return;
    const nowInvis = getMyCurrentStatus() === "invisible";
    if (nowInvis && !S.wasInvisible) {
        if (!settings.store.stopOnInvisible) return;
        S.wasInvisible = true;
        log("log", `[RS/Presence] invisible: rotators paused`);
        stopAllRotators();
        void applyOnCloseAll();
        emit();
        showToast({ text: "Invisible detected - Rotators paused" });
    } else if (!nowInvis && S.wasInvisible) {
        S.wasInvisible = false;
        log("log", `[RS/Presence] visible: rotators resumed`);
        if (!S.isManualStop && S.pluginActive) startAllRotators();
        emit();
        showToast({ text: "Status visible - Rotators resumed", variant: "success" });
    }
}
export function startInvisibleWatcher() {
    if (invisWatching) return;
    invisWatching = true;
    const cur = getMyCurrentStatus();
    S.wasInvisible = !!settings.store.noStartInvisible && cur === "invisible";
    presenceStore = S.cachedPresenceStore;
    if (presenceStore?.addChangeListener) presenceStore.addChangeListener(checkInvisible);
    else S.invisibleWatchInterval = setInterval(checkInvisible, 5000);
}
export function stopInvisibleWatcher() {
    if (invisWatching) { presenceStore?.removeChangeListener?.(checkInvisible); presenceStore = null; invisWatching = false; }
    if (S.invisibleWatchInterval) { clearInterval(S.invisibleWatchInterval); S.invisibleWatchInterval = null; }
    S.wasInvisible = false;
}
export function getMyVoiceGuildId(): string | null {
    try {
        const user = UserStore.getCurrentUser(); if (!user) return null;
        if (!S.cachedVoiceStateStore) S.cachedVoiceStateStore = findByProps("getVoiceStateForUser", "getVoiceStatesForChannel");
        const state = S.cachedVoiceStateStore?.getVoiceStateForUser?.(user.id);
        if (!state?.channelId) return null;
        if (!S.cachedChannelStore) S.cachedChannelStore = findByProps("getChannel", "getDMFromUserId");
        const ch = S.cachedChannelStore?.getChannel?.(state.channelId);
        return ch ? (ch.guild_id ?? "DM") : null;
    } catch { return null; }
}
function onVoiceJoin(guildId: string | null) {
    if (!S.pluginActive || settings.store.globalSync) return;
    if (settings.store.voiceActivateGlobal) {
        if (settings.store.nickEnabled)
            for (const g of S.guilds.filter(x => x.enabled && !nickTimers.has(x.id)))
                scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
        if (settings.store.serverPronounsEnabled)
            for (const g of S.guilds.filter(x => x.guildPronounsEnabled && pronounsForGuild(x).length > 0 && !guildPronounsTimers.has(x.id)))
                scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds));
        return;
    }
    if (!guildId || guildId === "DM") return;
    const g = S.guilds.find(x => x.id === guildId && x.voiceActivated);
    if (!g) return;
    if (settings.store.nickEnabled && g.enabled && g.nickVoiceEnabled && !nickTimers.has(g.id))
        scheduleNickTick(g, 300);
    if (g.guildPronounsEnabled && pronounsForGuild(g).length > 0 && settings.store.serverPronounsEnabled && g.pronounsVoiceEnabled && !guildPronounsTimers.has(g.id))
        scheduleGuildPronounsTick(g, 300);
}
function onVoiceLeave(prevGuildId: string | null) {
    if (!S.pluginActive) return;
    if (settings.store.voiceActivateGlobal) { stopAllNicks(); stopAllGuildPronouns(); return; }
    if (!prevGuildId || prevGuildId === "DM") return;
    const g = S.guilds.find(x => x.id === prevGuildId && x.voiceActivated);
    if (g) { stopNickGuild(prevGuildId); stopGuildPronouns(prevGuildId); }
}
let voiceWatching = false;
let voiceTimer: ReturnType<typeof setTimeout> | null = null;
function checkVoice() {
    voiceTimer = null;
    if (!S.pluginActive || !voiceWatching) return;
    const curr = getMyVoiceGuildId();
    if (curr === S.lastVoiceGuildId) return;
    const prev = S.lastVoiceGuildId; S.lastVoiceGuildId = curr;
    log("log", `[RS/Voice] ${prev ?? "-"} -> ${curr ?? "-"}`);
    if (curr && !prev) onVoiceJoin(curr);
    else if (!curr && prev) onVoiceLeave(prev);
    else { onVoiceLeave(prev); onVoiceJoin(curr); }
}
function onVoiceEvent(e?: any) {
    if (!voiceWatching || voiceTimer !== null) return;
    if (e?.voiceStates) {
        const me = UserStore.getCurrentUser()?.id;
        if (!e.voiceStates.some((v: any) => v.userId === me)) return;
    }
    voiceTimer = setTimeout(checkVoice, 150);
}
export function startVoiceWatcher() {
    if (voiceWatching) return;
    voiceWatching = true;
    S.lastVoiceGuildId = getMyVoiceGuildId();
    if (S.lastVoiceGuildId) onVoiceJoin(S.lastVoiceGuildId);
    FluxDispatcher.subscribe("VOICE_STATE_UPDATES", onVoiceEvent);
    FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", onVoiceEvent);
}
export function stopVoiceWatcher() {
    if (voiceWatching) {
        voiceWatching = false;
        FluxDispatcher.unsubscribe("VOICE_STATE_UPDATES", onVoiceEvent);
        FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", onVoiceEvent);
    }
    if (voiceTimer) { clearTimeout(voiceTimer); voiceTimer = null; }
    S.lastVoiceGuildId = null;
}
function checkBannerNitro() {
    if (!settings.store.bannerNitroCheck) return;
    if (arHasNitro()) {
        if (S.bcrRotatorTimer === null) return;
        bcrStopRotator();
        arToast("Nitro detected - ColorBanner paused. Disable Nitro Check in Banner tab to override.", "failure");
    } else if (settings.store.bannerEnabled && S.bcrRotatorTimer === null && !halted()) {
        bcrStartRotator(false);
        arToast("Nitro no longer detected - ColorBanner resumed.");
    }
}
export function startNitroWatcher() {
    stopNitroWatcher();
    if (!settings.store.bannerNitroCheck) return;
    checkBannerNitro();
    UserStore.addChangeListener(checkBannerNitro);
}
export const stopNitroWatcher = () => UserStore.removeChangeListener(checkBannerNitro);
let lastHasNitro = false;
function checkAvatarNitro() {
    if (!settings.store.avatarNitroCheck) return;
    const has = arHasNitro();
    if (has !== lastHasNitro) {
        lastHasNitro = has;
        if (!has) arToast("No Nitro detected - GIFs excluded from avatar rotation.", "failure");
        else arToast("Nitro detected - GIFs re-included in avatar rotation.");
    }
    if (settings.store.avatarEnabled && !S.arRotatorTimer) arSchedule();
}
export function startAvatarNitroWatcher() {
    stopAvatarNitroWatcher();
    if (!settings.store.avatarNitroCheck) return;
    lastHasNitro = arHasNitro();
    checkAvatarNitro();
    UserStore.addChangeListener(checkAvatarNitro);
}
export const stopAvatarNitroWatcher = () => UserStore.removeChangeListener(checkAvatarNitro);
export function arHasNitro(): boolean {
    try {
        const u = UserStore.getCurrentUser() as any;
        return (u?.premiumType ?? 0) >= 1 || u?.premium === true;
    } catch { return false; }
}
export function bcrNitroBlocked(): boolean {
    return !!settings.store.bannerNitroCheck && arHasNitro();
}
let pingEl: HTMLElement | null = null;
let pingScan = 0;
export function _netGetRtt(): number {
    try {
        if (!pingEl?.isConnected && Date.now() - pingScan > 30000) { pingScan = Date.now(); pingEl = document.querySelector('[class*="clickablePing"]') as HTMLElement | null; }
        const btn = pingEl?.isConnected ? pingEl : null;
        if (btn) {
            const id = btn.getAttribute("aria-describedby");
            const span = id ? document.getElementById(id) : null;
            if (span) {
                const ms = parseInt(span.textContent ?? "");
                if (ms > 0) return ms;
            }
        }
    } catch {}
    try {
        const c = (navigator as any).connection;
        if (c && typeof c.rtt === "number" && c.rtt > 0) return c.rtt;
    } catch {}
    return 0;
}
function _netEval() {
    if (!S.pluginActive || !settings.store.netGuardEnabled) return;
    const rtt = _netGetRtt();
    const th = Math.max(50, Number(settings.store.netGuardRttThreshold) || 200);
    if (rtt === 0 || rtt <= th) {
        S._netHighCount = 0;
        if (S.netGuardPaused || S.netGuardMultiplier > 1) {
            S.netGuardPaused = false;
            S.netGuardMultiplier = 1;
            if (!S.isManualStop && !S.wasInvisible) startAllRotators();
        }
    } else {
        S._netHighCount = Math.min(S._netHighCount + 1, 10);
        if (S._netHighCount < 2) return;
        if (rtt > th * 2.5) {
            if (!S.netGuardPaused) {
                S.netGuardPaused = true;
                S.netGuardMultiplier = 0;
                stopRotators();
            }
        } else {
            const newM = rtt > th * 1.5 ? 5 : 3;
            if (!S.netGuardPaused && S.netGuardMultiplier !== newM) {
                S.netGuardMultiplier = newM;
            }
        }
    }
}
let netTimer: ReturnType<typeof setTimeout> | null = null;
let netLast = 0;
let netPrev = "ok";
export function _netApply() {
    netLast = Date.now();
    if (netTimer) { clearTimeout(netTimer); netTimer = null; }
    _netEval();
    const netNow = S.netGuardPaused ? "paused" : S.netGuardMultiplier > 1 ? `slow x${S.netGuardMultiplier}` : "ok";
    if (netNow !== netPrev) { netPrev = netNow; log("log", `[RS/Net] ${netNow} (rtt ${_netGetRtt()}ms)`); }
    if (S.pluginActive && settings.store.netGuardEnabled && (S.netGuardPaused || S.netGuardMultiplier > 1 || S._netHighCount > 0))
        netTimer = setTimeout(_netApply, 4000);
}
export function netTouch() {
    if (!settings.store.netGuardEnabled || netTimer !== null || Date.now() - netLast < 5000) return;
    netLast = Date.now();
    setTimeout(_netApply, 0);
}
const netConnection = (): any => (navigator as any).connection;
export function stopNetGuard() {
    if (netTimer) { clearTimeout(netTimer); netTimer = null; }
    netConnection()?.removeEventListener("change", _netApply);
    S.netGuardPaused = false; S.netGuardMultiplier = 1; S._netHighCount = 0;
}
export function startNetGuard() {
    if (!settings.store.netGuardEnabled) return;
    stopNetGuard();
    _netApply();
    netConnection()?.addEventListener("change", _netApply);
}
function consoleHit() {
    if (++S._consoleErrCount < Math.max(50, Number(settings.store.consoleCleanThreshold) || 500)) return;
    S._consoleErrCount = 0; console.clear();
}
let origConsole: Pick<Console, "error" | "warn"> | null = null;
export function stopConsoleCleaner() {
    window.removeEventListener("error", consoleHit, true);
    window.removeEventListener("unhandledrejection", consoleHit, true);
    if (origConsole) { Object.assign(console, origConsole); origConsole = null; }
    S._consoleErrCount = 0;
}
export function startConsoleCleaner() {
    if (!settings.store.consoleCleanerEnabled) return;
    stopConsoleCleaner();
    window.addEventListener("error", consoleHit, true);
    window.addEventListener("unhandledrejection", consoleHit, true);
    const { error, warn } = origConsole = { error: console.error, warn: console.warn };
    console.error = (...a: any[]) => { consoleHit(); error.apply(console, a); };
    console.warn = (...a: any[]) => { consoleHit(); warn.apply(console, a); };
}
export async function wxFetch(city: string): Promise<WxCache | null> {
    try {
        const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, { headers: { "Accept": "application/json" } });
        if (!res.ok) return null;
        const data = await res.json();
        const c = data?.current_condition?.[0];
        if (!c) return null;
        const code = parseInt(c.weatherCode, 10);
        return { emoji: WX_EMOJI[code] ?? "🌡️", tempC: c.temp_C, tempF: c.temp_F, city, condition: c.weatherDesc?.[0]?.value ?? "", fetchedAt: Date.now() };
    } catch { return null; }
}
export function wxBuildText(cache: WxCache, template: string, useF: boolean): string {
    return template
        .replace(/\{emoji\}/g, cache.emoji)
        .replace(/\{temp\}/g, useF ? `${cache.tempF}°F` : `${cache.tempC}°C`)
        .replace(/\{city\}/g, cache.city)
        .replace(/\{condition\}/g, cache.condition)
        .slice(0, 128);
}
export function wxApply(w: WxCache) {
    S.wxCache = w;
    const { fetchedAt: _, ...rest } = w;
    (window as any).__rsWx = rest;
}
let wxRun = 0;
async function wxLoop(run: number) {
    const city = settings.store.weatherCity?.trim();
    const result = city ? await wxFetch(city) : null;
    if (run !== wxRun) return;
    if (result) {
        wxApply(result);
        if (settings.store.weatherStandaloneEnabled) {
            const text = wxBuildText(result, settings.store.weatherTemplate || "{emoji} {temp} · {city}", settings.store.weatherUnit === "F");
            if (text) void applyStatus({ emojiName: null, emojiId: null, text });
        }
        emit();
    }
    S.wxTimer = setTimeout(wxLoop, Math.max(1, Number(settings.store.weatherIntervalMin) || 15) * 60_000, run);
}
export function wxStart() {
    wxStop();
    if (S.pluginActive && settings.store.weatherEnabled) void wxLoop(wxRun);
}
export function wxStop() {
    wxRun++;
    if (S.wxTimer) { clearTimeout(S.wxTimer); S.wxTimer = null; }
}
export const saveCloseConfig = () => {
    const cfg = closeConfig();
    void DataStore.set(RS_CLOSE_SK, cfg);
    try { localStorage.setItem(RS_CLOSE_LS, JSON.stringify(cfg)); } catch {}
};
function closeActions() {
    const text = `${S.closeStatusEmoji.trim()} ${S.closeStatusText.trim()}`.trim();
    const clan = S.closeClanId.trim(), banner = S.closeBannerColor.trim();
    return {
        status: S.closeStatusEnabled && text ? parseDiscordEmoji(text) : null,
        presence: S.closeStatusType === "auto" ? undefined : S.closeStatusType,
        clan: S.closeClanEnabled && /^\d{17,20}$/.test(clan) ? clan : null,
        banner: S.closeBannerEnabled && bcrIsValidHex(banner) && !bcrNitroBlocked() ? banner : null,
    };
}
async function applyOnCloseAll(): Promise<void> {
    const { status, presence, clan, banner } = closeActions();
    if (status) void applyStatus({ ...status, status: presence });
    if (clan) void applyClan(clan);
    if (banner) { await S.bcrApplyPromise; void bcrApplyColor(banner); }
}
function fireCloseKeepalive(): void {
    const token = getToken(); if (!token) return;
    const send = (path: string, body: object, method = "PATCH") => void fetch(`https://discord.com/api/v9/users/@me${path}`, {
        method, keepalive: true, body: JSON.stringify(body),
        headers: { "authorization": token, "content-type": "application/json", "x-discord-locale": "en-US", "x-discord-timezone": "UTC" },
    });
    const { status, presence, clan, banner } = closeActions();
    if (status) {
        send("/settings", { custom_status: { text: status.text || null, emoji_name: status.emojiName, emoji_id: status.emojiId, expires_at: null } });
        if (presence) send("/settings", { status: presence });
    }
    if (clan) send("/clan", { identity_enabled: true, identity_guild_id: clan }, "PUT");
    if (banner) send("", { banner_color: banner });
}
export const rsBeforeUnload = () => {
    if (!S.pluginActive) return;
    flushSave();
    try { const raw = localStorage.getItem(RS_CLOSE_LS); if (raw) setCloseConfig(JSON.parse(raw)); } catch {}
    void applyOnCloseAll(); fireCloseKeepalive();
};
