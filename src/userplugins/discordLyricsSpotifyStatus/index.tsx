/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get } from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { getUserSettingLazy } from "@api/UserSettings";
import { localStorage } from "@utils/localStorage";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher, PresenceStore, RestAPI, SelfPresenceStore, SpotifyStore, UserStore } from "@webpack/common";

interface LyricLine {
    timeMs: number;
    text: string;
}

interface SpotifyTrackState {
    isPlaying: boolean;
    trackId: string;
    trackName: string;
    artistName: string;
    albumName: string;
    progressMs: number;
    durationMs: number;
}

class LyricScheduler {
    private readonly lyrics: LyricLine[];
    private readonly onLineChange: (line: LyricLine) => void;
    private timers: number[] = [];
    private startedAt = 0;
    private startProgressMs = 0;

    constructor(lyrics: LyricLine[], onLineChange: (line: LyricLine) => void) {
        this.lyrics = lyrics;
        this.onLineChange = onLineChange;
    }

    private scheduleLine(line: LyricLine, delay: number) {
        this.timers.push(window.setTimeout(() => this.onLineChange(line), delay));
    }

    start(progressMs: number) {
        this.stop();
        this.startedAt = Date.now();
        this.startProgressMs = progressMs;

        const passed = this.lyrics.filter(l => l.timeMs <= progressMs);
        const hasCurrentLine = passed.length > 0;
        if (hasCurrentLine) this.scheduleLine(passed[passed.length - 1], 0);

        for (const line of this.lyrics) {
            const delay = line.timeMs - progressMs;
            if (delay <= 0) continue;
            this.scheduleLine(line, delay);
        }
        return hasCurrentLine;
    }

    stop() {
        for (const timer of this.timers) window.clearTimeout(timer);
        this.timers = [];
    }

    restart(newProgressMs: number) {
        return this.start(newProgressMs);
    }

    get estimatedProgressMs() {
        return this.startProgressMs + (Date.now() - this.startedAt);
    }
}

const settings = definePluginSettings({
    lyricPrefix: {
        type: OptionType.STRING,
        description: "Prefix before each lyric line. Plain text/emoji, or a Discord custom emoji <:name:id> (animated: <a:name:id>) used as the ENTIRE value to set it as the status icon - Discord can't render <:name:id> inline mixed with other text. Leave empty for none.",
        default: "🎵",
        restartNeeded: false,
    },
    fallbackTrackText: {
        type: OptionType.BOOLEAN,
        description: "Show track name when synced lyrics are unavailable",
        default: true,
        restartNeeded: false,
    },
    titlePrefix: {
        type: OptionType.STRING,
        description: "Separate prefix for the song title status only, same rules as lyricPrefix (custom emoji <:name:id>/<a:name:id> must be the whole value to render as the icon). Leave empty to reuse lyricPrefix",
        default: "💿",
        restartNeeded: false,
    },
    cleanInstrumentals: {
        type: OptionType.BOOLEAN,
        description: "Replace empty/instrumental sections with just the prefix instead of showing garbage",
        default: true,
        restartNeeded: false,
    },
    instrumentalPrefix: {
        type: OptionType.STRING,
        description: "Separate prefix for instrumental/empty lyric sections only, same rules as lyricPrefix (custom emoji <:name:id>/<a:name:id> must be the whole value to render as the icon). Leave empty to reuse lyricPrefix",
        default: "",
        restartNeeded: false,
    },
    clearOnStop: {
        type: OptionType.BOOLEAN,
        description: "Clear custom status when Spotify pauses or plugin stops",
        default: true,
        restartNeeded: false,
    },
    restoreStatusOnStop: {
        type: OptionType.BOOLEAN,
        description: "Restore your previous custom status when the song stops, instead of just clearing it (falls back to Clear custom status when disabled or blocked)",
        default: true,
        restartNeeded: false,
    },
    clearAfterMs: {
        type: OptionType.SELECT,
        description: "Let Discord remove the lyric by itself if it closes or crashes while music is playing. The time counts from the end of the song, so it never disappears while the song is still playing",
        options: [
            { label: "30 seconds after the song", value: 30000, default: true },
            { label: "1 minute after the song", value: 60000 },
            { label: "5 minutes after the song", value: 300000 },
            { label: "15 minutes after the song", value: 900000 },
            { label: "30 minutes after the song", value: 1800000 },
            { label: "1 hour after the song", value: 3600000 },
            { label: "4 hours after the song", value: 14400000 },
            { label: "24 hours after the song", value: 86400000 },
            { label: "Never", value: 0 },
        ],
        restartNeeded: false,
    },
    pauseWhenInvisible: {
        type: OptionType.BOOLEAN,
        description: "Pause the lyrics while you are invisible, since nobody can see them, and continue from the right line when you are visible again",
        default: true,
        restartNeeded: false,
        onChange: () => syncPlayback(),
    },
    checkRotatorSuite: {
        type: OptionType.BOOLEAN,
        description: "Coordinate with Rotator Suite: prefer its On-Close status for restore when configured, just remove the lyric if its Cycle Status is rotating with no On-Close set, otherwise restore normally. Does nothing if Rotator Suite isn't found",
        default: true,
        restartNeeded: false,
    },
    detectAnyStatusRotator: {
        type: OptionType.BOOLEAN,
        description: "Generic detection (name-independent): if any status text keeps changing on its own - any rotator plugin, script, or manual habit - just remove the lyric and let it continue instead of restoring your old status",
        default: true,
        restartNeeded: false,
    },
    syncOffsetMs: {
        type: OptionType.SLIDER,
        description: "Sync offset (ms) - increase if lyrics appear too late, decrease if too early. Lower than before now that status updates apply natively (near-instant) instead of over REST",
        markers: [0, 50, 100, 150, 200, 250, 300, 350, 400, 500, 600, 750, 800, 900, 1000, 1100],
        default: 300,
        stickToMarkers: true,
        restartNeeded: false,
    },
    forceRefreshOnTrackSwitch: {
        type: OptionType.BOOLEAN,
        description: "Bypass lyrics cache when switching tracks",
        default: true,
        restartNeeded: false,
    },
    debugMode: {
        type: OptionType.BOOLEAN,
        description: "Detailed debug logs in console",
        default: false,
        restartNeeded: false,
    },
});

const TRACK_END_GRACE_MS = 1500;
const UNKNOWN_DURATION_MS = 3600000;
const SEEK_THRESHOLD_MS = 2000;
const MIN_LYRIC_LENGTH = 2;
const INSTRUMENTAL_RE = /^(\[.*\]|♪+|🎵+|\s*)$/i;
const CUSTOM_EMOJI_RE = /^<(a)?:(\w+):(\d{15,21})>$/;
const EMBEDDED_CUSTOM_EMOJI_RE = /<a?:\w+:\d{15,21}>/;
const CUSTOM_EMOJI_ANYWHERE_RE = /<a?:(\w+):(\d{15,21})>/;
const STATUS_MARKER = "\u200B";
const ROTATOR_SUITE_CLOSE_LS_KEY = "rs_close_v1";
const ROTATOR_SUITE_DATA_KEY = "RS_v1";

interface CustomStatus {
    text: string;
    emojiId: string;
    emojiName: string;
    expiresAtMs: string;
    createdAtMs: string;
}

const CustomStatusSetting = getUserSettingLazy<CustomStatus | undefined>("status", "customStatus");
const PresenceSetting = getUserSettingLazy<string>("status", "status");
const PresenceExpirySetting = getUserSettingLazy<string>("status", "statusExpiresAtMs");

const PRELOADED_SETTINGS_TYPE = 1;
let lastPresence: string | undefined;
let unconfirmedPresence: { status: string; expiresAtMs: string; } | undefined;

function isPausedByInvisible() {
    return settings.store.pauseWhenInvisible
        && (unconfirmedPresence?.status ?? SelfPresenceStore.getStatus()) === "invisible";
}

function keepPresenceChange(local: boolean, wasSaved: boolean) {
    const status = PresenceSetting?.getSetting();
    const expiresAtMs = PresenceExpirySetting?.getSetting();
    if (!status || !expiresAtMs) return;
    if (local) {
        if (lastPresence !== undefined && status !== lastPresence)
            unconfirmedPresence = { status, expiresAtMs };
    } else if (wasSaved && unconfirmedPresence) {
        const lost = unconfirmedPresence;
        if (status === lost.status) {
            unconfirmedPresence = undefined;
        } else {
            lastPresence = lost.status;
            Promise.all([PresenceSetting?.updateSetting(lost.status), PresenceExpirySetting?.updateSetting(lost.expiresAtMs)])
                .catch(err => debugLogStatus("Presence resend failed", err))
                .finally(() => {
                    if (unconfirmedPresence === lost) unconfirmedPresence = undefined;
                });
            return;
        }
    }
    lastPresence = status;
}

function getLiveStatus() {
    try {
        return CustomStatusSetting?.getSetting();
    } catch {}
}

function isOwnStatusLive() {
    try {
        return !!CustomStatusSetting?.getSetting()?.text?.includes(STATUS_MARKER);
    } catch {
        return lastText !== null;
    }
}

const EXTERNAL_STATUS_ROTATORS: { plugin: string; settingKey: string; }[] = [
    { plugin: "Rotator Suite", settingKey: "statusEnabled" },
];

const GENERIC_ROTATOR_WINDOW_MS = 20000;
const GENERIC_ROTATOR_MIN_HITS = 4;
let lastSeenExternalStatusText: string | null = null;
let externalStatusChangeTimestamps: number[] = [];

function trackExternalStatusChanges() {
    if (isOwnStatusLive()) return;
    const live = getLiveStatus();
    if (statusManaged && live && (live.text || live.emojiName)
        && (live.text !== originalStatus?.text || live.emojiName !== originalStatus?.emojiName || live.expiresAtMs !== originalStatus?.expiresAtMs)) {
        originalStatus = toOriginalStatus(live);
        saveOriginalStatus(originalStatus);
    }

    const text = live?.text ?? "";
    if (text === lastSeenExternalStatusText) return;

    if (lastSeenExternalStatusText !== null) {
        const now = Date.now();
        externalStatusChangeTimestamps = externalStatusChangeTimestamps.filter(t => now - t <= GENERIC_ROTATOR_WINDOW_MS);
        externalStatusChangeTimestamps.push(now);
    }
    lastSeenExternalStatusText = text;
}

function getGenericRotatorSignal(): { active: boolean; avgIntervalMs: number | null; } {
    if (!settings.store.detectAnyStatusRotator) return { active: false, avgIntervalMs: null };

    const now = Date.now();
    const recent = externalStatusChangeTimestamps.filter(t => now - t <= GENERIC_ROTATOR_WINDOW_MS);
    if (recent.length < GENERIC_ROTATOR_MIN_HITS) return { active: false, avgIntervalMs: null };

    const deltas: number[] = [];
    for (let i = 1; i < recent.length; i++) deltas.push(recent[i] - recent[i - 1]);
    const avgIntervalMs = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : null;
    return { active: true, avgIntervalMs };
}

function isExternalStatusRotatorActive(): boolean {
    if (!settings.store.checkRotatorSuite) return false;
    try {
        const pluginSettings = (window as any)?.Vencord?.Settings?.plugins;
        if (!pluginSettings) return false;
        for (const { plugin, settingKey } of EXTERNAL_STATUS_ROTATORS) {
            const entry = pluginSettings[plugin];
            if (entry?.enabled && entry?.[settingKey]) return true;
        }
    } catch {}
    return false;
}

async function hasRotatorSuiteStatuses() {
    try {
        const { statusRunMode, statusSelectedPresets } = (window as any).Vencord.Settings.plugins["Rotator Suite"];
        if (statusRunMode === "none") return false;
        const entries: { preset?: string; }[] = (await get(ROTATOR_SUITE_DATA_KEY))?.statusEntries ?? [];
        const presets: string[] = statusRunMode === "presets" ? JSON.parse(statusSelectedPresets || "[]") : [];
        return entries.some(e => !presets.length || (e.preset && presets.includes(e.preset)));
    } catch {
        return true;
    }
}

function getRotatorSuiteCloseStatus(): { text: string; emojiName: string; emojiId: string; } | null {
    if (!settings.store.checkRotatorSuite) return null;
    try {
        const raw = localStorage.getItem(ROTATOR_SUITE_CLOSE_LS_KEY);
        if (!raw) return null;
        const cfg = JSON.parse(raw);
        if (!cfg?.closeStatusEnabled) return null;

        const text = String(cfg.closeStatusText ?? "").trim();
        const emojiRaw = String(cfg.closeStatusEmoji ?? "").trim();
        if (!text && !emojiRaw) return null;

        const combined = `${emojiRaw}${text ? ` ${text}` : ""}`.trim();
        const match = combined.match(CUSTOM_EMOJI_ANYWHERE_RE);
        if (match) return { text: combined.replace(match[0], "").trim(), emojiName: match[1], emojiId: match[2] };

        return { text: combined, emojiName: "", emojiId: "0" };
    } catch {
        return null;
    }
}

let currentTrackId: string | null = null;
let scheduler: LyricScheduler | null = null;
let lastProgressMs = 0;
let lastSyncTime = 0;
let endTimer: number | undefined;
let trackEndsAt = 0;
let running = false;
let trackLoadToken = 0;

const BASE_URL = "https://lrclib.net/api";
const MAX_CACHED_TRACKS = 25;
const cache = new Map<string, LyricLine[] | null>();
let lyricsRequest: AbortController | undefined;
let cspRequested = false;
let debugEnabled = false;

function debugLog(msg: string, extra?: unknown) {
    if (!debugEnabled) return;
    extra === undefined
        ? console.info(`[LyricsStatus] ${msg}`)
        : console.info(`[LyricsStatus] ${msg}`, extra);
}

function setLyricsDebugMode(enabled: boolean) { debugEnabled = enabled; }
function clearLyricsCache(trackId?: string) {
    if (trackId) { cache.delete(trackId); return; }
    cache.clear();
}

function cacheAndReturn(trackId: string, value: LyricLine[] | null) {
    cache.set(trackId, value);
    for (const oldest of cache.keys()) {
        if (cache.size <= MAX_CACHED_TRACKS) break;
        cache.delete(oldest);
    }
    return value;
}

async function initLyricsNetworkAccess() {
    if (cspRequested) return;
    cspRequested = true;
    const url = "https://lrclib.net";
    const directives = ["connect-src"];
    try {
        const allowed = await VencordNative.csp.isDomainAllowed(url, directives);
        if (!allowed) {
            const result = await VencordNative.csp.requestAddOverride(url, directives, "DiscordLyricsSpotifyStatus");
            if (result === "ok") debugLog("CSP granted for lrclib.net. Restart Discord to apply.");
        }
    } catch {}
}

function parseLrc(lrc: string): LyricLine[] {
    const lines: LyricLine[] = [];
    const regex = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
    for (const rawLine of lrc.split("\n")) {
        const match = rawLine.trim().match(regex);
        if (!match) continue;
        const [, mm, ss, cs, text] = match;
        const ms = parseInt(mm, 10) * 60000 + parseInt(ss, 10) * 1000
            + (cs.length === 3 ? parseInt(cs, 10) : parseInt(cs, 10) * 10);
        lines.push({ timeMs: ms, text: text.trim() });
    }
    return lines.sort((a, b) => a.timeMs - b.timeMs);
}

function primaryArtist(artistName: string): string {
    return artistName.split(/,|\s+feat\.|\s+ft\./i)[0].trim();
}

async function fetchSynced(trackName: string, artistName: string, albumName: string, durationMs: number): Promise<string | null> {
    const attempts: { endpoint: string; params: URLSearchParams; }[] = [
        {
            endpoint: "get",
            params: new URLSearchParams({
                track_name: trackName,
                artist_name: primaryArtist(artistName),
                ...(albumName ? { album_name: albumName } : {}),
                ...(durationMs > 0 ? { duration: Math.round(durationMs / 1000).toString() } : {}),
            }),
        },
        {
            endpoint: "search",
            params: new URLSearchParams({ track_name: trackName, artist_name: primaryArtist(artistName) }),
        },
        {
            endpoint: "search",
            params: new URLSearchParams({ track_name: trackName }),
        },
    ];

    lyricsRequest = new AbortController();
    const { signal } = lyricsRequest;
    for (const { endpoint, params } of attempts) {
        const res = await fetch(`${BASE_URL}/${endpoint}?${params}`, { signal });
        if (res.status === 404) continue;
        if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
        const data = await res.json();

        if (endpoint === "search") {
            const hit = (Array.isArray(data) ? data : []).find((r: any) => r?.syncedLyrics);
            if (hit?.syncedLyrics) return hit.syncedLyrics;
        } else {
            if (data?.syncedLyrics) return data.syncedLyrics;
        }
    }
    return null;
}

async function getLyrics(
    trackId: string,
    trackName: string,
    artistName: string,
    albumName = "",
    durationMs = 0,
    forceRefresh = false,
): Promise<LyricLine[] | null> {
    if (forceRefresh) cache.delete(trackId);
    if (cache.has(trackId)) return cache.get(trackId) ?? null;
    try {
        const syncedLyrics = await fetchSynced(trackName, artistName, albumName, durationMs);
        if (!syncedLyrics) return cacheAndReturn(trackId, null);

        const lines = parseLrc(syncedLyrics);
        debugLog("Lyrics loaded", { trackId, lines: lines.length, artist: primaryArtist(artistName) });
        return cacheAndReturn(trackId, lines);
    } catch (err: any) {
        if (err?.message?.includes("CSP") || err?.message?.includes("net::ERR_BLOCKED")) {
            debugLog("lrclib.net blocked by CSP - add https://lrclib.net (connect-src) in Equicord Settings → CSP");
        } else {
            debugLog("Fetch error", err?.message);
        }
        return null;
    }
}

type QueueEntry = { body: any; label: string; fallbackBody?: any; };
const queue: QueueEntry[] = [];
let processing = false;
let lastText: string | null = null;
let lastEmojiKey: string | null = null;
let statusDebugEnabled = false;

function setStatusDebugMode(enabled: boolean) { statusDebugEnabled = enabled; }

function debugLogStatus(msg: string, extra?: unknown) {
    if (!statusDebugEnabled) return;
    extra === undefined
        ? console.info(`[DiscordLyricsSpotifyStatus] ${msg}`)
        : console.info(`[DiscordLyricsSpotifyStatus] ${msg}`, extra);
}

function enqueueLatest(entry: QueueEntry) {
    if (!processing) {
        queue.length = 0;
        queue.push(entry);
        debugLogStatus("Queued update", { label: entry.label });
        return;
    }
    const hasHead = queue.length > 0;
    queue.length = hasHead ? 1 : 0;
    queue.push(entry);
    debugLogStatus("Replaced stale queue", { label: entry.label });
}

function enqueueClear(entry: QueueEntry) {
    queue.push(entry);
    debugLogStatus("Queued clear");
}

async function processQueue() {
    if (processing) return;
    processing = true;

    while (queue.length > 0) {
        const entry = queue[0];
        try {
            await RestAPI.patch({ url: "/users/@me/settings", body: entry.body });
            debugLogStatus(`Status: ${entry.label}`);
            queue.shift();
        } catch (error: any) {
            const retryAfterMs = Math.ceil((error?.body?.retry_after ?? 1) * 1000);
            if (error?.status === 429) {
                if (queue.length > 1) { queue.shift(); continue; }
                debugLogStatus(`Rate limited, retrying in ${retryAfterMs}ms`);
                await new Promise(resolve => setTimeout(resolve, retryAfterMs));
                continue;
            }
            if (entry.fallbackBody) {
                queue[0] = { body: entry.fallbackBody, label: entry.label };
                continue;
            }
            debugLogStatus("Failed to update status", error);
            queue.shift();
        }
    }
    processing = false;
}

const SETTLE_WINDOW_MS = 60000;
let settledStatus: CustomStatus | undefined;
let settleTimer: number | undefined;
let unconfirmedStatus: CustomStatus | undefined;

function resendLostStatus() {
    const status = unconfirmedStatus;
    if (!status || !isOwnStatusLive() || getLiveStatus()?.text === status.text) return;
    unconfirmedStatus = undefined;
    CustomStatusSetting?.updateSetting(status).catch(err => debugLogStatus("Resend failed", err));
}

function reapplySettledStatus() {
    if (isOwnStatusLive()) CustomStatusSetting?.updateSetting(settledStatus).catch(err => debugLogStatus("Reapply failed", err));
}

function stopSettling() {
    window.clearTimeout(settleTimer);
    FluxDispatcher.unsubscribe("USER_SETTINGS_PROTO_UPDATE", reapplySettledStatus);
    settledStatus = undefined;
}

function guardStatus(status: CustomStatus | undefined) {
    stopSettling();
    unconfirmedStatus = undefined;
    resetStatusCache();
    lastSeenExternalStatusText = status?.text ?? "";
    settledStatus = status;
    FluxDispatcher.subscribe("USER_SETTINGS_PROTO_UPDATE", reapplySettledStatus);
    settleTimer = window.setTimeout(stopSettling, SETTLE_WINDOW_MS);
}

async function settleStatus(status: CustomStatus | undefined) {
    guardStatus(status);
    await CustomStatusSetting?.updateSetting(status);
}

async function setCustomStatus(text: string, emojiName: string | null = null, emojiId: string | null = null) {
    const emojiKey = `${emojiName ?? ""}|${emojiId ?? ""}`;
    if (text === lastText && emojiKey === lastEmojiKey) return;
    stopSettling();
    lastText = text;
    lastEmojiKey = emojiKey;
    const sentText = text.slice(0, 127) + STATUS_MARKER;
    const { clearAfterMs } = settings.store;
    const expiresAtMs = clearAfterMs ? trackEndsAt + clearAfterMs : 0;

    if (CustomStatusSetting) {
        try {
            unconfirmedStatus = {
                text: sentText,
                emojiName: emojiName || "",
                emojiId: emojiId || "0",
                createdAtMs: Date.now().toString(),
                expiresAtMs: String(expiresAtMs),
            };
            await CustomStatusSetting.updateSetting(unconfirmedStatus);
            debugLogStatus(`Status (native): ${text}`);
            return;
        } catch (err) {
            debugLogStatus("Native status update failed, falling back to REST", err);
        }
    }

    const expiresAt = expiresAtMs ? new Date(expiresAtMs).toISOString() : null;
    enqueueLatest({
        body: { custom_status: { text: sentText, emoji_name: emojiName, emoji_id: emojiId, expires_at: expiresAt } },
        fallbackBody: { customStatus: { text: sentText, emojiName, emojiId, expiresAt } },
        label: text,
    });
    void processQueue();
}

function clearCustomStatus() {
    debugLogStatus("Clearing status", { ownStatusLive: isOwnStatusLive() });
    if (!isOwnStatusLive()) {
        if (lastText !== null) guardStatus(getLiveStatus());
        return;
    }
    settleStatus(undefined).catch(err => {
        debugLogStatus("Native clear failed, falling back to REST", err);
        enqueueClear({
            body: { custom_status: null },
            fallbackBody: { customStatus: null },
            label: "(clear)",
        });
        void processQueue();
    });
}

function resetStatusCache() { lastText = null; lastEmojiKey = null; }

let statusManaged = false;
type OriginalStatus = Omit<CustomStatus, "createdAtMs">;
let originalStatus: OriginalStatus | null = null;
let statusGeneration = 0;

const SAVED_STATUS_LS_KEY = "DiscordLyricsSpotifyStatus_original";

function toOriginalStatus(status: OriginalStatus): OriginalStatus {
    return { text: status.text || "", emojiName: status.emojiName || "", emojiId: status.emojiId || "0", expiresAtMs: status.expiresAtMs || "0" };
}

function saveOriginalStatus(status: OriginalStatus | null) {
    if (status) localStorage.setItem(SAVED_STATUS_LS_KEY, JSON.stringify({ userId: UserStore.getCurrentUser()?.id, status }));
    else localStorage.removeItem(SAVED_STATUS_LS_KEY);
}

function loadOriginalStatus(): OriginalStatus | null {
    const saved = JSON.parse(localStorage.getItem(SAVED_STATUS_LS_KEY) ?? "null");
    return saved && saved.userId === UserStore.getCurrentUser()?.id ? saved.status : null;
}

function captureOriginalStatusIfNeeded() {
    if (statusManaged) return;
    statusManaged = true;
    try {
        const current = isOwnStatusLive() ? settledStatus ?? loadOriginalStatus() : getLiveStatus();
        const generic = getGenericRotatorSignal();

        if (generic.active) {
            originalStatus = null;
            saveOriginalStatus(null);
            debugLogStatus(`Skipped capture - another status source appears to be cycling (~${Math.round((generic.avgIntervalMs ?? 0) / 1000)}s interval)`, current);
            return;
        }

        originalStatus = current ? toOriginalStatus(current) : null;
        saveOriginalStatus(originalStatus);
    } catch {
        originalStatus = null;
    }
    debugLogStatus("Captured original status", originalStatus);
}

function shouldRestoreStatus(): boolean {
    return settings.store.restoreStatusOnStop;
}

async function restoreOriginalStatus() {
    const myGeneration = statusGeneration;
    const snap = originalStatus;
    const rotatorActive = isExternalStatusRotatorActive() && await hasRotatorSuiteStatuses();
    if (myGeneration !== statusGeneration) return;
    saveOriginalStatus(null);
    statusManaged = false;
    originalStatus = null;

    const liveNow = getLiveStatus();
    if ((liveNow?.text || liveNow?.emojiName) && !isOwnStatusLive()) {
        debugLogStatus("Status was changed externally since we last set it - leaving it alone", liveNow);
        guardStatus(liveNow);
        return;
    }

    const closeStatus = getRotatorSuiteCloseStatus();
    const skipSnap = getGenericRotatorSignal().active || rotatorActive
        || (snap !== null && snap.expiresAtMs !== "0" && Number(snap.expiresAtMs) <= Date.now());
    const target = closeStatus ? { ...closeStatus, expiresAtMs: "0" } : skipSnap ? null : snap;

    if (!target || (!target.text && !target.emojiName && (!target.emojiId || target.emojiId === "0"))) {
        if (myGeneration === statusGeneration) clearCustomStatus();
        return;
    }

    debugLogStatus(closeStatus ? "Restoring using Rotator Suite On-Close status" : "Restoring captured original status", target);

    if (CustomStatusSetting) {
        try {
            await settleStatus({ ...target, createdAtMs: Date.now().toString() });
            debugLogStatus("Restored previous status (native)", target);

            if (myGeneration !== statusGeneration) {
                debugLogStatus("A newer track started during restore - re-applying its status");
                const liveTrack = getCurrentTrack();
                if (liveTrack?.isPlaying) setFallbackTrackStatus(liveTrack);
            }
            return;
        } catch (err) {
            debugLogStatus("Native restore failed, falling back to REST", err);
        }
    }

    if (myGeneration !== statusGeneration) {
        debugLogStatus("A newer track started before the REST restore fallback - skipping");
        return;
    }

    const expiresAt = target.expiresAtMs !== "0" ? new Date(Number(target.expiresAtMs)).toISOString() : null;
    const restEmojiId = target.emojiId && target.emojiId !== "0" ? target.emojiId : null;
    enqueueLatest({
        body: { custom_status: { text: target.text || null, emoji_name: target.emojiName || null, emoji_id: restEmojiId, expires_at: expiresAt } },
        fallbackBody: { customStatus: { text: target.text || null, emojiName: target.emojiName || null, emojiId: restEmojiId, expiresAt } },
        label: "(restore previous status)",
    });
    void processQueue();
}

function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
}

function buildTrackId(state: any) {
    const trackId = state.track?.id;
    if (trackId) return trackId;
    const title = state.track?.name ?? "";
    const artist = state.track?.artists?.map((a: any) => a.name).join(", ") ?? "";
    return `${title}::${artist}`.toLowerCase().replace(/\s+/g, "-");
}

function getTrackFromPresence(): SpotifyTrackState | null {
    const me = UserStore.getCurrentUser?.();
    if (!me?.id) return null;

    const activities = PresenceStore.getActivities?.(me.id) ?? [];
    const spotifyActivity = activities.find((a: any) =>
        a?.name === "Spotify" && (a?.details || a?.sync_id)
    );
    if (!spotifyActivity) return null;

    const now = Date.now();
    const start = Number(spotifyActivity?.timestamps?.start ?? now);
    const end = Number(spotifyActivity?.timestamps?.end ?? start);
    const durationMs = Math.max(0, end - start);
    const progressMs = durationMs > 0 ? clamp(now - start, 0, durationMs) : 0;
    const fallbackTrackId = `${spotifyActivity.details || ""}::${spotifyActivity.state || ""}`;

    return {
        isPlaying: durationMs > 0 ? now < (end + TRACK_END_GRACE_MS) : true,
        trackId: spotifyActivity.sync_id || fallbackTrackId,
        trackName: spotifyActivity.details || "",
        artistName: spotifyActivity.state || "",
        albumName: "",
        progressMs,
        durationMs,
    };
}

function getCurrentTrack(): SpotifyTrackState | null {
    const accountId = SpotifyStore.getActiveSocketAndDevice?.()?.socket?.accountId;
    if (!accountId) return getTrackFromPresence();
    const state: any = SpotifyStore.getPlayerState(accountId);
    if (!state?.track) return null;

    const durationMs = state.track.duration ?? 0;
    const progressMs = clamp(Date.now() - state.startTime, 0, durationMs);
    const artistName = (state.track.artists ?? []).map((a: any) => a.name).filter(Boolean).join(", ");

    return {
        isPlaying: state.isPlaying !== false,
        trackId: buildTrackId(state),
        trackName: state.track.name ?? "",
        artistName,
        albumName: state.track.album?.name ?? "",
        progressMs,
        durationMs,
    };
}

function resolvePrefix(raw: string): { emojiName: string | null; emojiId: string | null; text: string; } {
    const trimmed = raw.trim();
    if (!trimmed) return { emojiName: null, emojiId: null, text: "" };

    const match = trimmed.match(CUSTOM_EMOJI_RE);
    if (match) return { emojiName: match[2], emojiId: match[3], text: "" };

    if (EMBEDDED_CUSTOM_EMOJI_RE.test(trimmed)) {
        debugLogStatus("Custom Discord emoji only renders as the status icon when it's the entire prefix value, not mixed with other text - falling back to plain text", trimmed);
    }

    return { emojiName: null, emojiId: null, text: trimmed };
}

function resolveInstrumentalPrefix(): { text: string; emojiName: string | null; emojiId: string | null; } {
    const raw = settings.store.instrumentalPrefix?.trim() ? settings.store.instrumentalPrefix : settings.store.lyricPrefix;
    const resolved = resolvePrefix(raw ?? "");
    const text = resolved.text || (resolved.emojiId ? "" : "♪");
    return { text, emojiName: resolved.emojiName, emojiId: resolved.emojiId };
}

function normalizeLyricLine(line: LyricLine): { text: string; emojiName: string | null; emojiId: string | null; } {
    const raw = line.text?.trim() ?? "";

    if ((settings.store.cleanInstrumentals && INSTRUMENTAL_RE.test(raw)) || raw.length < MIN_LYRIC_LENGTH) {
        const placeholder = resolveInstrumentalPrefix();
        return { text: placeholder.text, emojiName: placeholder.emojiName, emojiId: placeholder.emojiId };
    }

    const prefix = resolvePrefix(settings.store.lyricPrefix ?? "");
    const text = prefix.text ? `${prefix.text} ${raw}` : raw;
    return { text: text.slice(0, 128), emojiName: prefix.emojiName, emojiId: prefix.emojiId };
}

function stopScheduler() {
    lyricsRequest?.abort();
    if (!scheduler) return;
    scheduler.stop();
    scheduler = null;
}

function onLineChange(line: LyricLine) {
    const { text, emojiName, emojiId } = normalizeLyricLine(line);
    void setCustomStatus(text, emojiName, emojiId);
}

function resetRuntimeState() {
    currentTrackId = null;
    lastProgressMs = 0;
    lastSyncTime = 0;
    statusManaged = false;
    originalStatus = null;
}

function setFallbackTrackStatus(track: SpotifyTrackState) {
    if (!settings.store.fallbackTrackText) { clearCustomStatus(); return; }
    const raw = settings.store.titlePrefix?.trim() ? settings.store.titlePrefix : settings.store.lyricPrefix;
    const prefix = resolvePrefix(raw ?? "");
    const text = prefix.text
        ? `${prefix.text} ${track.trackName} · ${track.artistName}`
        : `${track.trackName} · ${track.artistName}`;
    void setCustomStatus(text.slice(0, 128), prefix.emojiName, prefix.emojiId);
}

function shouldIgnore(loadToken: number, trackId: string) {
    return loadToken !== trackLoadToken || currentTrackId !== trackId;
}

async function handleTrackChange(track: SpotifyTrackState) {
    debugLog("Track changed", { from: currentTrackId, to: track.trackId, name: track.trackName });

    stopScheduler();
    statusGeneration++;
    currentTrackId = track.trackId;
    const loadToken = ++trackLoadToken;
    const requestStartedAt = Date.now();

    try {
        captureOriginalStatusIfNeeded();
    } catch (err) {
        debugLogStatus("captureOriginalStatusIfNeeded failed, continuing anyway", err);
    }

    setFallbackTrackStatus(track);

    const lyrics = await getLyrics(
        track.trackId,
        track.trackName,
        track.artistName,
        track.albumName,
        track.durationMs,
        settings.store.forceRefreshOnTrackSwitch,
    );

    const liveTrack = getCurrentTrack();
    if (!liveTrack?.isPlaying || liveTrack.trackId !== track.trackId) {
        debugLog("Dropping lyrics - track changed during fetch");
        return;
    }
    if (shouldIgnore(loadToken, track.trackId)) {
        debugLog("Ignoring stale lyric response");
        return;
    }
    if (!lyrics?.length) {
        debugLog("No synced lyrics found, keeping fallback");
        return;
    }

    const rawProgress = liveTrack.progressMs || (track.progressMs + (Date.now() - requestStartedAt));
    const freshProgressMs = rawProgress + (settings.store.syncOffsetMs ?? 50);
    scheduler = new LyricScheduler(lyrics, onLineChange);
    scheduler.start(freshProgressMs);
    debugLog("Scheduler started", { lines: lyrics.length, progress: freshProgressMs });
}

function syncSchedulerDrift(track: SpotifyTrackState, now: number) {
    if (lastSyncTime <= 0) return;
    const drift = Math.abs(track.progressMs - (lastProgressMs + (now - lastSyncTime)));
    if (drift <= SEEK_THRESHOLD_MS) return;
    debugLog("Drift detected, resyncing", { drift, progress: track.progressMs });
    resetStatusCache();
    if (!scheduler?.restart(track.progressMs + (settings.store.syncOffsetMs ?? 50))) setFallbackTrackStatus(track);
}

function releaseStatus() {
    if (shouldRestoreStatus()) {
        void restoreOriginalStatus();
    } else {
        saveOriginalStatus(null);
        statusManaged = false;
        if (settings.store.clearOnStop) clearCustomStatus();
    }
}

function releaseLeftoverStatus() {
    const saved = loadOriginalStatus();
    const live = getLiveStatus();
    if (isOwnStatusLive() || (saved && !live?.text && !live?.emojiName)) {
        originalStatus = settledStatus ?? saved;
        releaseStatus();
    } else saveOriginalStatus(null);
}

function syncPlayback() {
    if (!running) return;
    const track = getCurrentTrack();
    const now = Date.now();

    if (!track?.isPlaying || isPausedByInvisible()) {
        window.clearTimeout(endTimer);
        if (currentTrackId !== null) {
            debugLogStatus("Playback stopped", { hasTrack: !!track, rotatorEnabled: isExternalStatusRotatorActive() });
            stopScheduler();
            currentTrackId = null;
            releaseStatus();
        }
        lastSyncTime = now;
        return;
    }

    const remainingMs = track.durationMs - track.progressMs;
    trackEndsAt = now + (track.durationMs > 0 ? remainingMs : UNKNOWN_DURATION_MS);
    if (remainingMs > 0) {
        window.clearTimeout(endTimer);
        endTimer = window.setTimeout(syncPlayback, remainingMs + TRACK_END_GRACE_MS + 50);
    }

    if (track.trackId !== currentTrackId) {
        void handleTrackChange(track);
    } else {
        syncSchedulerDrift(track, now);
    }

    lastProgressMs = track.progressMs;
    lastSyncTime = now;
}

function forceRefresh() {
    if (!currentTrackId) return;
    clearLyricsCache(currentTrackId);
    trackLoadToken++;
    currentTrackId = null;
    syncPlayback();
}

export default definePlugin({
    name: "DiscordLyricsSpotifyStatus",
    description: "Shows synced Spotify lyrics as your Discord custom status in real time - by Naxiwow (github.com/Naxiwow)",
    authors: [{ name: "Naxiwow", id: 875342291001278504n }, { name: "zfrancesck1", id: 456195985404592149n }],
    tags: ["Spotify","Media","Appearance","Customisation"],
    enabledByDefault: false,
    requiresRestart: false,
    dependencies: ["UserSettingsAPI"],
    settings,

    flux: {
        SELF_PRESENCE_STORE_UPDATE: syncPlayback,
        USER_SETTINGS_PROTO_UPDATE({ settings: { type }, local, wasSaved }) {
            if (type !== PRELOADED_SETTINGS_TYPE) return;
            trackExternalStatusChanges();
            resendLostStatus();
            keepPresenceChange(local, wasSaved);
        },
        CONNECTION_OPEN() {
            if (currentTrackId === null) releaseLeftoverStatus();
            lastSeenExternalStatusText = null;
            trackExternalStatusChanges();
            syncPlayback();
        },
    },

    start() {
        void initLyricsNetworkAccess();
        (globalThis as any).discordLyricsSpotifyStatusForceRefresh = forceRefresh;
        resetRuntimeState();
        resetStatusCache();
        setLyricsDebugMode(settings.store.debugMode);
        setStatusDebugMode(settings.store.debugMode);
        trackExternalStatusChanges();
        lastPresence = undefined;
        unconfirmedPresence = undefined;
        releaseLeftoverStatus();
        running = true;
        SpotifyStore.addChangeListener(syncPlayback);
        syncPlayback();
    },

    stop() {
        running = false;
        SpotifyStore.removeChangeListener(syncPlayback);
        window.clearTimeout(endTimer);
        stopScheduler();
        clearLyricsCache();
        currentTrackId = null;
        trackLoadToken++;
        delete (globalThis as any).discordLyricsSpotifyStatusForceRefresh;
        releaseStatus();
    },
});
