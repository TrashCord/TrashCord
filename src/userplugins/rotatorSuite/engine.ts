/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { findByProps } from "@webpack";
import { FluxDispatcher, UserStore, showToast } from "@webpack/common";
import { arGetActive, arSchedule, arStartRotator, arStopRotator, arToast, bcrApplyColor, bcrStartRotator, bcrStopRotator } from "./media";
import { applyClan, applyStatus, globalTick, parseDiscordEmoji, pronounsForGuild, scheduleBioLoop, scheduleClanLoop, scheduleGlobalLoop, scheduleGlobalNickLoop, scheduleGuildPronounsTick, scheduleNickTick, schedulePronounsLoop, scheduleStatusLoop, startGuildPronouns, startNickGuild, stopAllGuildPronouns, stopAllNicks, stopBioTimer, stopClanTimer, stopGlobalNickTimer, stopGlobalTimer, stopGuildPronouns, stopNickGuild, stopPronounsTimer, stopStatusTimer } from "./rotators";
import { getMs, settings } from "./settings";
import type { WxCache } from "./shared";
import { RS_CLOSE_LS, RS_CLOSE_SK, S, WX_EMOJI, bcrIsValidHex, emit, flushSave, getToken, guildPronounsTimers, hooks, nickTimers } from "./shared";

export function stopAllRotators() {
    stopAllNicks(); stopAllGuildPronouns();
    stopStatusTimer(); stopClanTimer();
    stopBioTimer(); stopPronounsTimer(); stopGlobalNickTimer();
    stopGlobalTimer(); stopVoiceWatcher(); bcrStopRotator(); arStopRotator();
    wxStop();
    emit();
}
export function startAllRotators() {
    stopAllRotators();
    if (!S.pluginActive) return;
    if (S.isManualStop || S.wasInvisible || S.netGuardPaused) return;
    if (settings.store.avatarEnabled && arGetActive().length) arStartRotator(false);
    if (settings.store.clanEnabled) scheduleClanLoop();
    if (settings.store.globalSync) {
        globalTick(); scheduleGlobalLoop();
    } else {
        if (settings.store.statusEnabled) scheduleStatusLoop();
        if (settings.store.profileBioEnabled) scheduleBioLoop();
        if (settings.store.profilePronounsEnabled) schedulePronounsLoop();
        if (settings.store.globalNickEnabled) scheduleGlobalNickLoop();
        if (!settings.store.voiceActivateGlobal) {
            if (settings.store.nickEnabled)
                for (const g of S.guilds.filter(x => x.enabled && !x.voiceActivated)) startNickGuild(g);
            for (const g of S.guilds.filter(x => x.guildPronounsEnabled && !x.voiceActivated && pronounsForGuild(x).length > 0))
                startGuildPronouns(g);
        }
    }
    if (settings.store.voiceActivateEnabled) startVoiceWatcher();
    if (settings.store.bannerEnabled) bcrStartRotator(false);
    if ((settings.store as any).weatherEnabled) wxStart();
    emit();
}
export function formatStopDuration(ms: number): string {
    if (ms < 60000) return `${Math.round(ms / 1000)}s`;
    if (ms < 3600000) return `${Math.round(ms / 60000)}m`;
    return `${Math.round(ms / 3600000)}h`;
}
export function doGlobalStop(durationMs: number | null) {
    S.isManualStop = true;
    stopAllRotators();
    void applyOnCloseAll();
    if (S.globalStopTimer) { clearTimeout(S.globalStopTimer); S.globalStopTimer = null; }
    if (durationMs !== null && durationMs > 0) {
        S.globalStopEndTime = Date.now() + durationMs;
        S.globalStopTimer = setTimeout(() => {
            S.isManualStop = false; S.globalStopEndTime = null; S.globalStopTimer = null;
            if (S.pluginActive && !S.wasInvisible) startAllRotators();
            showToast({ text: "All Rotators resumed (timer ended)", variant: "success" });
        }, durationMs);
    } else {
        S.globalStopEndTime = null;
    }
    emit();
    showToast({ text: durationMs ? `Rotators stopped for ${formatStopDuration(durationMs)}` : "All Rotators stopped" });
}
export function doGlobalResume() {
    S.isManualStop = false;
    if (S.globalStopTimer) { clearTimeout(S.globalStopTimer); S.globalStopTimer = null; }
    S.globalStopEndTime = null;
    if (S.pluginActive) startAllRotators();
    emit();
    showToast({ text: "All Rotators resumed", variant: "success" });
}
export function getMyCurrentStatus(): string {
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
        if (settings.store.enableLogs) console.log(`[RS/Presence] invisible: rotators paused`);
        stopAllRotators();
        void applyOnCloseAll();
        emit();
        showToast({ text: "Invisible detected - Rotators paused" });
    } else if (!nowInvis && S.wasInvisible) {
        S.wasInvisible = false;
        if (settings.store.enableLogs) console.log(`[RS/Presence] visible: rotators resumed`);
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
export function onVoiceJoin(guildId: string | null) {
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
export function onVoiceLeave(prevGuildId: string | null) {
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
    if (settings.store.enableLogs) console.log(`[RS/Voice] ${prev ?? "-"} -> ${curr ?? "-"}`);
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
export function startNitroWatcher() {
    stopNitroWatcher();
    if (!settings.store.bannerNitroCheck) return;
    const check = () => {
        if (!S.pluginActive || !settings.store.bannerNitroCheck) return;
        if (arHasNitro()) {
            if (S.bcrRotatorTimer !== null) {
                bcrStopRotator();
                emit();
                arToast("Nitro detected - ColorBanner paused. Disable Nitro Check in Banner tab to override.", "failure");
            }
        } else if (settings.store.bannerEnabled && S.bcrRotatorTimer === null && !S.isManualStop && !S.wasInvisible) {
            bcrStartRotator(false);
            emit();
            arToast("Nitro no longer detected - ColorBanner resumed.");
        }
    };
    check();
    UserStore.addChangeListener(check);
    (startNitroWatcher as any)._cleanup = () => UserStore.removeChangeListener(check);
}
export function startAvatarNitroWatcher() {
    stopAvatarNitroWatcher();
    if (!settings.store.avatarNitroCheck) return;
    let lastHasNitro = arHasNitro();
    const check = () => {
        if (!S.pluginActive || !settings.store.avatarNitroCheck) return;
        const has = arHasNitro();
        if (has !== lastHasNitro) {
            lastHasNitro = has;
            if (!has) arToast("No Nitro detected - GIFs excluded from avatar rotation.", "failure");
            else arToast("Nitro detected - GIFs re-included in avatar rotation.");
        }
        if (settings.store.avatarEnabled && !S.arRotatorTimer && arGetActive().length) arSchedule();
    };
    check();
    UserStore.addChangeListener(check);
    (startAvatarNitroWatcher as any)._cleanup = () => UserStore.removeChangeListener(check);
}
export function stopAvatarNitroWatcher() {
    if ((startAvatarNitroWatcher as any)._cleanup) { (startAvatarNitroWatcher as any)._cleanup(); delete (startAvatarNitroWatcher as any)._cleanup; }
}
export function stopNitroWatcher() {
    if ((startNitroWatcher as any)._cleanup) { (startNitroWatcher as any)._cleanup(); delete (startNitroWatcher as any)._cleanup; }
}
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
    if (!S.pluginActive || !(settings.store as any).netGuardEnabled) return;
    const rtt = _netGetRtt();
    const th = Math.max(50, Number((settings.store as any).netGuardRttThreshold) || 200);
    if (rtt === 0 || rtt <= th) {
        S._netHighCount = 0;
        if (S.netGuardPaused) {
            S.netGuardPaused = false;
            S.netGuardMultiplier = 1;
            if (!S.isManualStop && !S.wasInvisible) startAllRotators();
        } else if (S.netGuardMultiplier > 1) {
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
                stopAllNicks(); stopAllGuildPronouns();
                stopStatusTimer(); stopClanTimer();
                stopBioTimer(); stopPronounsTimer(); stopGlobalNickTimer();
                stopGlobalTimer(); stopVoiceWatcher(); bcrStopRotator(); arStopRotator();
                emit();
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
    if (netNow !== netPrev) { netPrev = netNow; if (settings.store.enableLogs) console.log(`[RS/Net] ${netNow} (rtt ${_netGetRtt()}ms)`); }
    if (S.pluginActive && (settings.store as any).netGuardEnabled && (S.netGuardPaused || S.netGuardMultiplier > 1 || S._netHighCount > 0))
        netTimer = setTimeout(_netApply, 4000);
}
export function netTouch() {
    if (!(settings.store as any).netGuardEnabled || netTimer !== null || Date.now() - netLast < 5000) return;
    netLast = Date.now();
    setTimeout(_netApply, 0);
}
hooks.netTouch = netTouch;
export function stopNetGuard() {
    if (netTimer) { clearTimeout(netTimer); netTimer = null; }
    try {
        const c = (navigator as any).connection;
        if (c && (c as any)._rsNG) { c.removeEventListener("change", (c as any)._rsNG); delete (c as any)._rsNG; }
    } catch {}
    if (S.netGuardPaused || S.netGuardMultiplier !== 1) { S.netGuardPaused = false; S.netGuardMultiplier = 1; }
    S._netHighCount = 0;
}
export function startNetGuard() {
    if (!(settings.store as any).netGuardEnabled) return;
    stopNetGuard();
    _netApply();
    try {
        const c = (navigator as any).connection;
        if (c) { (c as any)._rsNG = () => { if (S.pluginActive) _netApply(); }; c.addEventListener("change", (c as any)._rsNG); }
    } catch {}
}
export function _consoleOnHit() {
    S._consoleErrCount++;
    const th = Math.max(50, Number((settings.store as any).consoleCleanThreshold) || 500);
    if (S._consoleErrCount >= th) { S._consoleErrCount = 0; console.clear(); }
}
export function stopConsoleCleaner() {
    if (S._consoleClearTimer) { clearInterval(S._consoleClearTimer); S._consoleClearTimer = null; }
    if (S._consoleErrHandler) { window.removeEventListener("error", S._consoleErrHandler, true); S._consoleErrHandler = null; }
    if (S._consoleRejHandler) { window.removeEventListener("unhandledrejection", S._consoleRejHandler, true); S._consoleRejHandler = null; }
    if (S._consolePatched) {
        S._consolePatched = false;
        if (S._origConsoleErr) { console.error = S._origConsoleErr; S._origConsoleErr = null; }
        if (S._origConsoleWarn) { console.warn = S._origConsoleWarn; S._origConsoleWarn = null; }
    }
    S._consoleErrCount = 0;
}
export function startConsoleCleaner() {
    if (!(settings.store as any).consoleCleanerEnabled) return;
    stopConsoleCleaner();
    S._consoleErrHandler = () => _consoleOnHit();
    S._consoleRejHandler = () => _consoleOnHit();
    window.addEventListener("error", S._consoleErrHandler, true);
    window.addEventListener("unhandledrejection", S._consoleRejHandler, true);
    if (!S._consolePatched) {
        S._consolePatched = true;
        S._origConsoleErr = console.error;
        S._origConsoleWarn = console.warn;
        const oe = S._origConsoleErr, ow = S._origConsoleWarn;
        console.error = function(...a: any[]) { _consoleOnHit(); oe.apply(console, a); };
        console.warn = function(...a: any[]) { _consoleOnHit(); ow.apply(console, a); };
    }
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
export async function wxUpdate() {
    if (!S.pluginActive) return;
    const city = (settings.store as any).weatherCity?.trim();
    if (!city) return;
    const result = await wxFetch(city);
    if (!result) return;
    S.wxCache = result;
    (window as any).__rsWx = { emoji: result.emoji, tempC: result.tempC, tempF: result.tempF, city: result.city, condition: result.condition };
    if ((settings.store as any).weatherStandaloneEnabled) {
        const tpl = (settings.store as any).weatherTemplate || "{emoji} {temp} · {city}";
        const text = wxBuildText(result, tpl, (settings.store as any).weatherUnit === "F");
        if (text) void applyStatus({ emojiName: null, emojiId: null, text });
    }
    emit();
}
export function wxSchedule() {
    if (S.wxTimer) { clearTimeout(S.wxTimer); S.wxTimer = null; }
    if (!S.pluginActive || !(settings.store as any).weatherEnabled) return;
    const ms = Math.max(1, Number((settings.store as any).weatherIntervalMin) || 15) * 60_000;
    S.wxTimer = setTimeout(() => { S.wxTimer = null; void wxUpdate().then(() => { if (S.pluginActive) wxSchedule(); }); }, ms);
}
export function wxStart() {
    wxStop();
    if (!(settings.store as any).weatherEnabled) return;
    void wxUpdate().then(() => { if (S.pluginActive) wxSchedule(); });
}
export function wxStop() {
    if (S.wxTimer) { clearTimeout(S.wxTimer); S.wxTimer = null; }
}
export const saveCloseConfig = () => {
    const cfg = { closeStatusEnabled: S.closeStatusEnabled, closeStatusText: S.closeStatusText, closeStatusEmoji: S.closeStatusEmoji, closeStatusType: S.closeStatusType, closeClanEnabled: S.closeClanEnabled, closeClanId: S.closeClanId, closeBannerEnabled: S.closeBannerEnabled, closeBannerColor: S.closeBannerColor };
    DataStore.set(RS_CLOSE_SK, cfg);
    try { localStorage.setItem(RS_CLOSE_LS, JSON.stringify(cfg)); } catch {}
};
export async function applyOnCloseAll(): Promise<void> {
    if (S.closeStatusEnabled) {
        const raw = S.closeStatusText.trim(); const emojiRaw = S.closeStatusEmoji.trim();
        if (raw || emojiRaw) {
            const parsed = parseDiscordEmoji(emojiRaw + (raw ? " " + raw : ""));
            void applyStatus({ ...parsed, status: S.closeStatusType === "auto" ? undefined : S.closeStatusType, clearAfter: undefined });
        }
    }
    if (S.closeClanEnabled) {
        const id = S.closeClanId.trim();
        if (id && /^\d{17,20}$/.test(id)) void applyClan(id);
    }
    if (S.closeBannerEnabled) {
        try {
            if (settings.store.bannerNitroCheck && arHasNitro()) {}
            else {
                const hex = S.closeBannerColor.trim();
                if (bcrIsValidHex(hex)) { await S.bcrApplyPromise.catch(() => {}); void bcrApplyColor(hex); }
            }
        } catch {}
    }
}
export function loadCloseConfigSync(): void {
    try {
        const raw = localStorage.getItem(RS_CLOSE_LS);
        if (!raw) return;
        const c = JSON.parse(raw);
        S.closeStatusEnabled = c.closeStatusEnabled ?? false;
        S.closeStatusText = c.closeStatusText ?? "";
        S.closeStatusEmoji = c.closeStatusEmoji ?? "";
        S.closeStatusType = c.closeStatusType ?? "auto";
        S.closeClanEnabled = c.closeClanEnabled ?? false;
        S.closeClanId = c.closeClanId ?? "";
        S.closeBannerEnabled = c.closeBannerEnabled ?? false;
        S.closeBannerColor = c.closeBannerColor ?? "#111214";
    } catch {}
}
export function fireCloseKeepalive(): void {
    const token = getToken(); if (!token) return;
    const hdrs = { "authorization": token, "content-type": "application/json", "x-discord-locale": "en-US", "x-discord-timezone": "UTC" };
    if (S.closeStatusEnabled) {
        const raw = S.closeStatusText.trim(); const emojiRaw = S.closeStatusEmoji.trim();
        if (raw || emojiRaw) {
            const parsed = parseDiscordEmoji(emojiRaw + (raw ? " " + raw : ""));
            fetch("https://discord.com/api/v9/users/@me/settings", { method: "PATCH", keepalive: true, headers: hdrs,
                body: JSON.stringify({ custom_status: { text: parsed.text || null, emoji_name: parsed.emojiName ?? null, emoji_id: parsed.emojiId ?? null, expires_at: null } }) });
            if (S.closeStatusType && S.closeStatusType !== "auto")
                fetch("https://discord.com/api/v9/users/@me/settings", { method: "PATCH", keepalive: true, headers: hdrs, body: JSON.stringify({ status: S.closeStatusType }) });
        }
    }
    if (S.closeClanEnabled) {
        const id = S.closeClanId.trim();
        if (id && /^\d{17,20}$/.test(id))
            fetch("https://discord.com/api/v9/users/@me/clan", { method: "PUT", keepalive: true, headers: hdrs, body: JSON.stringify({ identity_enabled: true, identity_guild_id: id }) });
    }
    if (S.closeBannerEnabled) {
        try {
            if (settings.store.bannerNitroCheck && arHasNitro()) {}
            else { const hex = S.closeBannerColor.trim(); if (bcrIsValidHex(hex)) fetch("https://discord.com/api/v9/users/@me", { method: "PATCH", keepalive: true, headers: hdrs, body: JSON.stringify({ banner_color: hex }) }); }
        } catch {}
    }
}
export const rsBeforeUnload = () => { if (!S.pluginActive) return; flushSave(); loadCloseConfigSync(); void applyOnCloseAll(); fireCloseKeepalive(); };
