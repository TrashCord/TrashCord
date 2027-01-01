/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { DataStore } from "@api/index";
import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { ImageIcon } from "@components/Icons";
import { Text } from "@components/Text";
import { ModalCloseButton, ModalContent, ModalHeader, ModalRoot, ModalSize, openModal } from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy, findComponentByCodeLazy } from "@webpack";
import { Alerts, Menu, React, useEffect, useMemo, useReducer, useRef, UserStore, useState } from "@webpack/common";

const PanelButton = findComponentByCodeLazy(".GREEN,positionKeyStemOverride:");
const ChannelStoreMod = findByPropsLazy("getChannel", "getDMFromUserId");
const SelectedChannelStoreMod = findByPropsLazy("getVoiceChannelId");
const TokenMod = findByPropsLazy("getToken");
const SuperPropsMod = findByPropsLazy("getSuperProperties");
const LocaleMod = findByPropsLazy("getLocale");

const DATASTORE_KEY_PROFILES = "CustomStreamTopQ_Profiles";
const DATASTORE_KEY_SLIDESHOW = "CustomStreamTopQ_Slideshow";
const DATASTORE_KEY_INDEX = "CustomStreamTopQ_SlideIndex";
const DATASTORE_KEY = "CustomStreamTopQ_ImageData";
const DATASTORE_KEY_STATE = "CustomStreamTopQ_State";
const DATASTORE_KEY_LIBRARY = "CustomStreamTopQ_Library";
const imageKey = (id: string) => `CustomStreamTopQ_Image_${id}`;
const MAX_IMAGES_PER_PROFILE = 100;
const MAX_PROFILES = 10;
const DEFAULT_PROFILE_ID = "default";
const MAX_THUMB_BYTES = 190 * 1024;
const THUMB_SIZES = [[1280, 720], [960, 540], [640, 360], [512, 288]];
const RETRY_STEPS = [2000, 8000, 30000];
const KEEPALIVE_MAX_MS = 300000;
const MIN_INTERVAL_SEC = 5;
const MAX_INTERVAL_SEC = 86400;

interface Profile {
    id: string;
    name: string;
    imageIds: string[];
    dataUris: string[];
    loaded: boolean;
    currentIndex: number;
    intervalSec: number;
}

interface StoredImage { type: string; data: number[]; }

interface StoredProfile {
    id: string;
    name: string;
    dataUris?: string[];
    images?: StoredImage[];
    currentIndex: number;
    intervalSec?: number;
}

interface StoredProfilesData {
    version?: number;
    profiles: StoredProfile[];
    activeProfileId: string;
}

interface LibraryMeta {
    version: 3;
    activeId: string;
    profiles: { id: string; name: string; imageIds: string[]; currentIndex: number; intervalSec?: number; }[];
}

interface LegacyLibrary {
    list: { id: string; name: string; uris: string[]; currentIndex: number; }[];
    activeId: string;
}

type Timer = ReturnType<typeof setTimeout> | null;

const profiles = new Map<string, Profile>();
let activeProfileId = DEFAULT_PROFILE_ID;
let cachedDataUris: string[] = [];
let currentSlideIndex = 0;
let randomQueue: number[] = [];
let loadedOrder: string[] = [];
let switchToken = 0;
let storageReady = false;
let legacyPresent = false;
let metaTimer: Timer = null;
let session = 0;
let loading = Promise.resolve();

let isStreamActive = false;
let nativeSeen = false;
let capturedStreamKey: string | null = null;
let actualStreamImageUri: string | null = null;
let lastSlideChangeTime = 0;
let lastAdvanceAt = 0;
let instantTimer: Timer = null;

let forceAbort: AbortController | null = null;
let forcePending = false;
let forceRetries = 0;
let forceRetryTimer: Timer = null;
let blockedUntil = 0;
let lastForcedAt = 0;
let lastForcedImage: string | null = null;
let lastStatus = 0;
let lastError = "";

const settings = definePluginSettings({
    replaceEnabled: {
        type: OptionType.BOOLEAN,
        description: "Use custom preview instead of screen capture",
        default: true
    },
    bypassPreviewToggle: {
        type: OptionType.BOOLEAN,
        description: "Force-send custom preview even when 'Show Stream Previews' toggle is OFF",
        default: true
    },
    slideshowEnabled: {
        type: OptionType.BOOLEAN,
        description: "Slideshow: switch the image automatically every interval below",
        default: false
    },
    slideshowRandom: {
        type: OptionType.BOOLEAN,
        description: "Random slide order",
        default: false
    },
    showInfoBadges: {
        type: OptionType.BOOLEAN,
        description: "Show info badges in modal (count, selected, timer)",
        default: true
    },
    showPanelButton: {
        type: OptionType.BOOLEAN,
        description: "Show button in user area (account panel)",
        default: false
    },
    instantSlideshowInterval: {
        type: OptionType.NUMBER,
        description: "Default slideshow interval in seconds for profiles without their own (5 to 86400; under 300 is test mode)",
        default: 120
    }
});

const PANEL_KEYS: ("replaceEnabled" | "slideshowEnabled" | "slideshowRandom")[] = ["replaceEnabled", "slideshowEnabled", "slideshowRandom"];
const SHOW_PANEL_KEY: "showPanelButton"[] = ["showPanelButton"];
const MODAL_KEYS: (typeof PANEL_KEYS[number] | "bypassPreviewToggle" | "showInfoBadges" | "instantSlideshowInterval")[] = [...PANEL_KEYS, "bypassPreviewToggle", "showInfoBadges", "instantSlideshowInterval"];

const imageChangeListeners = new Set<() => void>();

function notifyImageChange() {
    imageChangeListeners.forEach(fn => fn());
}

function useTick() {
    const [, tick] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
        imageChangeListeners.add(tick);
        return () => { imageChangeListeners.delete(tick); };
    }, []);
}

const clampIndex = (i: number, n: number) => (n === 0 || !Number.isInteger(i) || i < 0 ? 0 : Math.min(i, n - 1));

function newProfile(id: string, name: string, extra?: Partial<Profile>): Profile {
    return { id, name, imageIds: [], dataUris: [], loaded: true, currentIndex: 0, intervalSec: 0, ...extra };
}

function sanitizeInterval(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) && n >= MIN_INTERVAL_SEC ? Math.min(Math.round(n), MAX_INTERVAL_SEC) : 0;
}

function getActiveProfile(): Profile {
    let profile = profiles.get(activeProfileId);
    if (!profile) {
        profile = newProfile(DEFAULT_PROFILE_ID, "Default");
        profiles.set(DEFAULT_PROFILE_ID, profile);
    }
    return profile;
}

function ensureDefaultProfile() {
    if (!profiles.has(DEFAULT_PROFILE_ID)) profiles.set(DEFAULT_PROFILE_ID, newProfile(DEFAULT_PROFILE_ID, "Default"));
    if (!profiles.has(activeProfileId)) activeProfileId = DEFAULT_PROFILE_ID;
}

function replaceProfiles(next: Profile[], activeId: string) {
    profiles.clear();
    next.forEach(p => profiles.set(p.id, p));
    activeProfileId = activeId;
    ensureDefaultProfile();
}

function syncCacheWithActiveProfile() {
    const profile = getActiveProfile();
    cachedDataUris = profile.dataUris;
    currentSlideIndex = profile.currentIndex;
    randomQueue = [];
}

function buildMeta(): LibraryMeta {
    return {
        version: 3,
        activeId: activeProfileId,
        profiles: Array.from(profiles.values(), ({ id, name, imageIds, currentIndex, intervalSec }) => ({ id, name, imageIds: imageIds.slice(), currentIndex, intervalSec }))
    };
}

async function writeMeta(): Promise<void> {
    if (!storageReady || profiles.size === 0) return;
    await DataStore.set(DATASTORE_KEY_LIBRARY, buildMeta()).catch(() => { });
}

function persistState() {
    if (metaTimer) clearTimeout(metaTimer);
    metaTimer = setTimeout(() => {
        metaTimer = null;
        void writeMeta();
    }, 400);
}

function commitActive() {
    syncCacheWithActiveProfile();
    notifyImageChange();
    persistState();
}

const allImageIds = () => Array.from(profiles.values()).flatMap(p => p.imageIds);

function dropImages(ids: string[]) {
    if (storageReady && ids.length > 0) DataStore.delMany(ids.map(imageKey)).catch(() => { });
}

async function storeImages(entries: [string, string][]): Promise<boolean> {
    try {
        for (let i = 0; i < entries.length; i += 10) await DataStore.setMany(entries.slice(i, i + 10));
        return true;
    } catch {
        DataStore.delMany(entries.map(e => e[0])).catch(() => { });
        return false;
    }
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function estimateSizeFromDataUri(uri: string): number {
    const comma = uri.indexOf(",");
    return comma === -1 ? 0 : Math.round((uri.length - comma - 1) * 0.75);
}

async function encodeImage(url: string, qualities: number[]): Promise<string> {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { naturalWidth: w0, naturalHeight: h0 } = img;
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    let last: Blob | null = null;
    try {
        for (const [w, h] of THUMB_SIZES) {
            c.width = w;
            c.height = h;
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, w, h);
            const scale = Math.max(w / w0, h / h0);
            ctx.drawImage(img, (w - w0 * scale) / 2, (h - h0 * scale) / 2, w0 * scale, h0 * scale);
            for (const q of qualities) {
                const b = await new Promise<Blob | null>(res => c.toBlob(res, "image/jpeg", q));
                if (!b) continue;
                last = b;
                if (b.size <= MAX_THUMB_BYTES) return await blobToDataUrl(b);
            }
        }
    } finally {
        c.width = c.height = 0;
    }
    if (!last) throw new Error("Failed to convert image");
    return blobToDataUrl(last);
}

async function processImage(blob: Blob): Promise<string> {
    const url = URL.createObjectURL(blob);
    try {
        return await encodeImage(url, [0.7, 0.5, 0.3]);
    } finally {
        URL.revokeObjectURL(url);
    }
}

const shrinking = new WeakSet<Profile>();

async function shrinkOversized(p: Profile): Promise<void> {
    if (shrinking.has(p)) return;
    shrinking.add(p);
    try {
        for (const id of p.imageIds.slice()) {
            if (!p.loaded || profiles.get(p.id) !== p) return;
            let idx = p.imageIds.indexOf(id);
            const cur = idx === -1 ? undefined : p.dataUris[idx];
            if (typeof cur !== "string" || estimateSizeFromDataUri(cur) <= MAX_THUMB_BYTES) continue;
            try {
                const small = await encodeImage(cur, [0.55, 0.45, 0.35, 0.3]);
                if (!p.loaded || profiles.get(p.id) !== p) return;
                idx = p.imageIds.indexOf(id);
                if (idx === -1) continue;
                p.dataUris[idx] = small;
                if (storageReady) await DataStore.set(imageKey(id), small).catch(() => { });
                if (p.id === activeProfileId && profiles.get(p.id) === p) {
                    notifyImageChange();
                    if (p.imageIds.indexOf(id) === p.currentIndex) forceNow();
                }
            } catch { }
        }
    } finally {
        shrinking.delete(p);
    }
}

async function loadProfileImages(p: Profile): Promise<boolean> {
    try {
        let wanted: string[], values: (string | undefined)[];
        do {
            wanted = p.imageIds.slice();
            values = await DataStore.getMany<string | undefined>(wanted.map(imageKey));
        } while (wanted.length !== p.imageIds.length);
        const ok = values.map(v => typeof v === "string" && v.length > 0);
        p.imageIds = wanted.filter((_, i) => ok[i]);
        p.dataUris = values.filter((_, i) => ok[i]) as string[];
        p.loaded = true;
        p.currentIndex = clampIndex(p.currentIndex, p.dataUris.length);
        if (p.imageIds.length !== wanted.length) persistState();
        void shrinkOversized(p);
        return true;
    } catch {
        return false;
    }
}

function touchLoaded(id: string) {
    loadedOrder = [id, ...loadedOrder.filter(x => x !== id)];
    while (loadedOrder.length > 2) {
        const old = profiles.get(loadedOrder.pop()!);
        if (old && old.id !== activeProfileId) {
            old.dataUris = [];
            old.loaded = false;
        }
    }
}

async function activateProfile(id: string): Promise<boolean> {
    const p = profiles.get(id);
    if (!p) return false;
    const token = ++switchToken;
    if (!p.loaded && !(await loadProfileImages(p))) return false;
    if (token !== switchToken || !profiles.has(id)) return false;
    activeProfileId = id;
    touchLoaded(id);
    syncCacheWithActiveProfile();
    notifyImageChange();
    rescheduleKeepAlive();
    return true;
}

async function addImagesToProfile(target: Profile, uris: string[]): Promise<boolean> {
    const ids = uris.map(() => crypto.randomUUID() as string);
    if (storageReady && !(await storeImages(ids.map((id, i) => [imageKey(id), uris[i]])))) return false;
    if (profiles.get(target.id) !== target) {
        DataStore.delMany(ids.map(imageKey)).catch(() => { });
        return false;
    }
    target.imageIds.push(...ids);
    if (target.loaded) target.dataUris.push(...uris);
    if (target.id === activeProfileId) syncCacheWithActiveProfile();
    notifyImageChange();
    await writeMeta();
    return true;
}

async function removeProfile(profileId: string): Promise<void> {
    const p = profiles.get(profileId);
    if (!p || p.imageIds.length > 0 || profileId === DEFAULT_PROFILE_ID) return;
    profiles.delete(profileId);
    loadedOrder = loadedOrder.filter(x => x !== profileId);
    if (activeProfileId === profileId) await activateProfile(DEFAULT_PROFILE_ID);
    notifyImageChange();
    persistState();
}

function deleteAllImages() {
    const profile = getActiveProfile();
    dropImages(profile.imageIds);
    profile.imageIds = [];
    profile.dataUris = [];
    profile.currentIndex = 0;
    lastForcedImage = null;
    commitActive();
}

function deleteImageAtIndex(index: number) {
    const profile = getActiveProfile();
    if (index < 0 || index >= profile.dataUris.length) return;
    dropImages(profile.imageIds.splice(index, 1));
    profile.dataUris.splice(index, 1);
    profile.currentIndex = clampIndex(profile.currentIndex - (index < profile.currentIndex ? 1 : 0), profile.dataUris.length);
    commitActive();
}

function moveImage(from: number, to: number) {
    const profile = getActiveProfile();
    const n = profile.dataUris.length;
    if (from === to || from < 0 || from >= n || to < 0 || to >= n) return;
    for (const list of [profile.dataUris, profile.imageIds]) [list[from], list[to]] = [list[to], list[from]];
    if (profile.currentIndex === from) profile.currentIndex = to;
    else if (profile.currentIndex === to) profile.currentIndex = from;
    commitActive();
}

async function legacyToUris(images: StoredImage[] = []): Promise<string[]> {
    const uris: string[] = [];
    for (const { data, type } of images) uris.push(await blobToDataUrl(new Blob([new Uint8Array(data)], { type })));
    return uris;
}

async function readLegacy(): Promise<LegacyLibrary | null> {
    const result: LegacyLibrary = { list: [], activeId: DEFAULT_PROFILE_ID };
    const data = await DataStore.get<StoredProfilesData>(DATASTORE_KEY_PROFILES);
    if (data?.profiles?.length) {
        for (const s of data.profiles) {
            const uris = s.dataUris ?? await legacyToUris(s.images);
            result.list.push({ id: s.id, name: s.name, uris: uris.filter(u => typeof u === "string" && u.length > 0), currentIndex: s.currentIndex ?? 0 });
        }
        result.activeId = data.activeProfileId || DEFAULT_PROFILE_ID;
    } else {
        const old = await DataStore.get<{ images: StoredImage[]; }>(DATASTORE_KEY_SLIDESHOW);
        if (!old?.images?.length) return null;
        result.list.push({ id: DEFAULT_PROFILE_ID, name: "Default", uris: await legacyToUris(old.images), currentIndex: (await DataStore.get<number>(DATASTORE_KEY_INDEX)) ?? 0 });
    }
    const st = await DataStore.get<{ activeProfileId?: string; indices?: Record<string, number>; }>(DATASTORE_KEY_STATE);
    if (st) {
        if (st.activeProfileId && result.list.some(p => p.id === st.activeProfileId)) result.activeId = st.activeProfileId;
        for (const p of result.list) {
            const i = st.indices?.[p.id];
            if (typeof i === "number") p.currentIndex = i;
        }
    }
    return result;
}

async function migrateLegacy(): Promise<boolean> {
    const legacy = await readLegacy();
    if (!legacy) return false;

    const entries: [string, string][] = [];
    const next = legacy.list.map(({ id, name, uris, currentIndex }) => {
        const imageIds = uris.map((_, i) => `m_${id}_${i}`);
        imageIds.forEach((imageId, i) => entries.push([imageKey(imageId), uris[i]]));
        return newProfile(id, name, { imageIds, loaded: false, currentIndex: clampIndex(currentIndex, uris.length) });
    });

    try {
        for (let i = 0; i < entries.length; i += 10) {
            const chunk = entries.slice(i, i + 10);
            await DataStore.setMany(chunk);
            const back = await DataStore.getMany<string | undefined>(chunk.map(e => e[0]));
            if (back.some((v, j) => typeof v !== "string" || v.length !== chunk[j][1].length)) throw new Error("verify");
        }
        replaceProfiles(next, legacy.activeId);
        await DataStore.set(DATASTORE_KEY_LIBRARY, buildMeta());
        storageReady = legacyPresent = true;
    } catch {
        next.forEach((p, i) => Object.assign(p, { dataUris: legacy.list[i].uris, loaded: true }));
        replaceProfiles(next, legacy.activeId);
    }
    return true;
}

async function loadLibrary(): Promise<void> {
    profiles.clear();
    storageReady = legacyPresent = false;
    try {
        const meta = await DataStore.get<LibraryMeta>(DATASTORE_KEY_LIBRARY);
        if (meta?.version === 3 && Array.isArray(meta.profiles)) {
            replaceProfiles(meta.profiles.map(m => newProfile(m.id, m.name, {
                imageIds: Array.isArray(m.imageIds) ? m.imageIds : [],
                loaded: false,
                currentIndex: m.currentIndex ?? 0,
                intervalSec: sanitizeInterval(m.intervalSec)
            })), meta.activeId);
            storageReady = await loadProfileImages(getActiveProfile());
            if (storageReady) legacyPresent = (await DataStore.keys().catch(() => [] as IDBValidKey[])).includes(DATASTORE_KEY_PROFILES);
        } else if (await migrateLegacy()) {
            if (storageReady) storageReady = await loadProfileImages(getActiveProfile());
        } else {
            storageReady = true;
        }
    } catch { }
    ensureDefaultProfile();
    loadedOrder = [activeProfileId];
    syncCacheWithActiveProfile();
    notifyImageChange();
}

function unloadLibrary() {
    if (metaTimer) clearTimeout(metaTimer);
    metaTimer = null;
    storageReady = false;
    profiles.clear();
    activeProfileId = DEFAULT_PROFILE_ID;
    cachedDataUris = [];
    currentSlideIndex = 0;
    randomQueue = [];
    loadedOrder = [];
}

async function cleanupLegacy(): Promise<void> {
    if (!storageReady) return;
    try {
        await DataStore.delMany([DATASTORE_KEY_PROFILES, DATASTORE_KEY_SLIDESHOW, DATASTORE_KEY_INDEX, DATASTORE_KEY, DATASTORE_KEY_STATE]);
        legacyPresent = false;
    } catch { }
    notifyImageChange();
}

async function buildBackup(): Promise<Blob> {
    const parts: BlobPart[] = ['{"version":2,"profiles":['];
    for (const { id, name, imageIds, dataUris, loaded, currentIndex, intervalSec } of Array.from(profiles.values())) {
        const uris = loaded ? dataUris : (await DataStore.getMany<string | undefined>(imageIds.map(imageKey))).filter(v => typeof v === "string");
        parts.push(new Blob([parts.length > 1 ? "," : "", JSON.stringify({ id, name, dataUris: uris, currentIndex, intervalSec })]));
    }
    parts.push(`],"activeProfileId":${JSON.stringify(activeProfileId)}}`);
    return new Blob(parts, { type: "application/json" });
}

async function finishReplace(oldIds: string[]): Promise<void> {
    loadedOrder = [activeProfileId];
    lastForcedImage = null;
    syncCacheWithActiveProfile();
    notifyImageChange();
    await writeMeta();
    dropImages(oldIds);
}

async function applyBackup(data: StoredProfilesData): Promise<boolean> {
    const next = new Map<string, Profile>();
    const loadedUris = new Map<string, string[]>();
    const entries: [string, string][] = [];

    for (const s of data.profiles.slice(0, MAX_PROFILES)) {
        if (typeof s?.id !== "string" || typeof s.name !== "string") continue;
        const uris = (s.dataUris ?? []).filter(u => typeof u === "string" && u.startsWith("data:")).slice(0, MAX_IMAGES_PER_PROFILE);
        const imageIds = uris.map(() => crypto.randomUUID() as string);
        imageIds.forEach((id, i) => entries.push([imageKey(id), uris[i]]));
        loadedUris.set(s.id, uris);
        next.set(s.id, newProfile(s.id, s.name.slice(0, 40), { imageIds, loaded: false, currentIndex: clampIndex(s.currentIndex ?? 0, uris.length), intervalSec: sanitizeInterval(s.intervalSec) }));
    }

    const mine = session;
    if (storageReady && !(await storeImages(entries))) return false;
    if (mine !== session) {
        DataStore.delMany(entries.map(e => e[0])).catch(() => { });
        return false;
    }

    const oldIds = allImageIds();
    replaceProfiles(Array.from(next.values()), data.activeProfileId);
    const active = getActiveProfile();
    active.dataUris = loadedUris.get(active.id) ?? [];
    active.loaded = true;
    void shrinkOversized(active);
    await finishReplace(oldIds);
    return true;
}

async function resetLibrary(): Promise<void> {
    const oldIds = allImageIds();
    replaceProfiles([], DEFAULT_PROFILE_ID);
    await finishReplace(oldIds);
}

function formatTime(seconds: number): string {
    if (seconds < 60) return `${seconds} sec`;
    const secs = seconds % 60;
    return `${Math.floor(seconds / 60)}${secs === 0 ? " min" : `:${secs.toString().padStart(2, "0")}`}`;
}

function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const C = { blue: "#5865F2", green: "#3ba55c", red: "#ed4245", gray: "#2b2d31", mid: "#6d6f78", on: "#4e5058", redDk: "#8f2f33", amber: "#faa61a", dark: "#111214" };

function Chip({ label, on, color, onClick, disabled, title }: {
    label: string;
    on?: boolean;
    color?: string;
    onClick?: () => void;
    disabled?: boolean;
    title?: string;
}) {
    return (
        <div
            title={title}
            onClick={disabled ? undefined : onClick}
            style={{
                padding: "5px 10px",
                borderRadius: 4,
                fontSize: 12,
                fontWeight: 600,
                lineHeight: "16px",
                color: on ? "#fff" : "#b5bac1",
                whiteSpace: "nowrap",
                userSelect: "none",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.4 : 1,
                background: on ? (color ?? C.on) : C.gray
            }}
        >
            {label}
        </div>
    );
}

function LiveCard({ replaceOn }: { replaceOn: boolean; }) {
    const live = isStreamActive;
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!live) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [live]);
    const wanted = cachedDataUris.length > 0 ? cachedDataUris[Math.min(currentSlideIndex, cachedDataUris.length - 1)] : null;
    const sent = live && replaceOn && wanted !== null ? actualStreamImageUri : null;
    const shown = replaceOn && wanted !== null ? (sent ?? wanted) : null;
    const pending = live && replaceOn && wanted !== null && wanted !== sent;
    const ago = live && lastSlideChangeTime > 0 ? formatTime(Math.max(0, Math.floor((now - lastSlideChangeTime) / 1000))) : null;
    const waitSec = blockedUntil > now ? Math.ceil((blockedUntil - now) / 1000) : 0;
    const slideIn = live && settings.store.slideshowEnabled && cachedDataUris.length > 1 && lastAdvanceAt > 0 ? Math.max(0, Math.ceil((lastAdvanceAt + getIntervalMs() - now) / 1000)) : 0;
    let text = !replaceOn ? "Replace OFF - Discord uses your screen" : wanted === null ? "Profile empty - Discord uses your screen" : "Sent as soon as you start streaming";
    if (live) {
        if (!replaceOn) text = "Replace OFF - Discord sends your screen";
        else if (wanted === null) text = "Profile empty - Discord sends your screen";
        else if (pending) {
            const state = waitSec > 0
                ? ` - Discord limit, retry in ${formatTime(waitSec)}`
                : forceRetryTimer
                    ? ` - retry ${forceRetries}/${RETRY_STEPS.length}`
                    : lastStatus > 0
                        ? " - stopped, click an image to retry"
                        : " - sending";
            const err = lastStatus > 0 ? ` - error ${lastStatus}${lastError ? ` (${lastError})` : ""}` : "";
            text = `Not sent yet${state}${err}${sent ? " - viewers see the old one" : ""}`;
        }
        else if (sent) text = `Sent${ago ? ` ${ago} ago` : ""} - viewers may need ~2 min${slideIn > 0 ? ` - next slide in ${formatTime(slideIn)}` : ""}`;
        else text = "Waiting for the first upload";
    }
    return (
        <div style={{ display: "flex", gap: 10, alignItems: "center", padding: 8, borderRadius: 6, background: "var(--background-secondary)" }}>
            <div style={{ width: 112, height: 63, flex: "none", boxSizing: "border-box", borderRadius: 4, overflow: "hidden", background: "#000", border: `2px solid ${pending ? C.amber : sent ? C.green : C.mid}`, display: "grid", placeItems: "center" }}>
                {shown
                    ? <img src={shown} alt="" decoding="async" style={fill} />
                    : <span style={{ color: "#80848e", fontSize: 11 }}>{replaceOn ? "empty" : "screen"}</span>}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: live ? C.red : "var(--text-muted)" }}>{live ? "● LIVE" : "○ Not streaming"}</span>
                <span style={{ fontSize: 12, color: "var(--text-normal)", wordBreak: "break-word" }}>{text}</span>
            </div>
        </div>
    );
}

const UNIT_SEC = { s: 1, m: 60, h: 3600 };

type Unit = keyof typeof UNIT_SEC;

function splitInterval(sec: number): { value: string; unit: Unit; } {
    const unit = sec % 3600 === 0 ? "h" : sec % 60 === 0 ? "m" : "s";
    return { value: String(sec / UNIT_SEC[unit]), unit };
}

function IntervalEditor({ seconds, custom, profileName }: { seconds: number; custom: boolean; profileName: string; }) {
    const init = splitInterval(seconds);
    const [text, setText] = useState(init.value);
    const [unit, setUnit] = useState<Unit>(init.unit);
    const [hint, setHint] = useState("");

    const restore = () => {
        setText(init.value);
        setUnit(init.unit);
    };
    useEffect(restore, [seconds]);

    const apply = (sec: number) => {
        getActiveProfile().intervalSec = sec;
        persistState();
        notifyImageChange();
        restartKeepAlive();
    };

    const commit = (t: string, u: Unit) => {
        const n = Number(t.trim().replace(",", "."));
        const sec = Math.round(n * UNIT_SEC[u]);
        if (!Number.isFinite(n) || sec < MIN_INTERVAL_SEC || sec > MAX_INTERVAL_SEC) {
            setHint("Enter a value between 5 seconds and 24 hours");
            restore();
            return;
        }
        setHint("");
        if (sec !== seconds || !custom) apply(sec);
    };

    const tag = seconds < 300
        ? { label: "[TEST] - Forced Upload", color: C.amber }
        : seconds === 300
            ? { label: "DISCORD DEFAULT", color: C.green }
            : { label: "SLOWER THAN DISCORD", color: "#949ba4" };

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 6, background: "var(--background-secondary)" }}>
            <div style={row}>
                <Text size="sm" weight="semibold" style={{ color: "var(--header-primary)" }}>Image every</Text>
                <input
                    type="text"
                    inputMode="decimal"
                    value={text}
                    onChange={e => setText(e.target.value)}
                    onBlur={() => commit(text, unit)}
                    onKeyDown={e => {
                        if (e.key === "Enter") commit(text, unit);
                    }}
                    style={{ width: 60, padding: "4px 8px", borderRadius: 4, border: `1px solid ${C.mid}`, background: "var(--background-tertiary)", color: "var(--text-normal)", fontSize: 13, fontWeight: 600, textAlign: "center", outline: "none" }}
                />
                {(["s", "m", "h"] as const).map(u => (
                    <Chip key={u} on={unit === u} label={u === "s" ? "sec" : u === "m" ? "min" : "hours"} onClick={() => { setUnit(u); commit(text, u); }} />
                ))}
                <Chip on={seconds === 120} label="Default 2 min" title="Faster updates (test mode: below Discord's 5 min minimum)" onClick={() => { setHint(""); apply(120); }} />
                <Chip on={seconds === 300} label="Recommended 5 min" title="Discord's default: 5 minutes" onClick={() => { setHint(""); apply(300); }} />
                <span style={{ fontSize: 11, fontWeight: 700, color: tag.color }}>{tag.label}</span>
            </div>
            {hint && <div style={{ fontSize: 12, fontWeight: 600, color: C.red }}>{hint}</div>}
            <div style={{ padding: "6px 10px", borderRadius: 4, background: "var(--background-tertiary)", borderLeft: `3px solid ${C.amber}`, fontSize: 11, lineHeight: 1.5, color: "var(--text-muted)" }}>
                <span style={{ color: "var(--header-primary)", fontWeight: 600 }}>"{profileName} Profile"</span>
                <span>{" | "}</span>
                <span style={{ color: C.amber, fontWeight: 700 }}>Discord min 5m</span>
                <span>{" - "}</span>
                <span style={{ color: C.amber, fontWeight: 700 }}>Below = Forced Upload</span>
                <span>{" (Rate-Limit Risk, ~2m stale)"}</span>
            </div>
        </div>
    );
}

const fill: React.CSSProperties = { display: "block", width: "100%", height: "100%", objectFit: "cover" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 };
const tileBtn: React.CSSProperties = { width: 24, height: 24, borderRadius: 4, background: C.dark, color: "#fff", fontSize: 12, display: "grid", placeItems: "center", cursor: "pointer" };
const closeBtn: React.CSSProperties = { padding: "8px 18px", borderRadius: 6, border: "1px solid var(--background-modifier-accent)", background: "transparent", color: "var(--text-normal)", fontSize: 14, fontWeight: 600, cursor: "pointer" };
const infoBadge: React.CSSProperties = { padding: "2px 8px", borderRadius: 3, background: "var(--background-secondary)", color: "var(--text-normal)", fontSize: 11, fontWeight: 600 };
const badge = (pos: React.CSSProperties, background: string, color = "#fff", fontWeight = 700): React.CSSProperties => ({ position: "absolute", ...pos, padding: "2px 6px", borderRadius: 4, background, color, fontSize: 11, fontWeight });

function download(href: string, name: string) {
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.click();
}

interface TileProps {
    src: string;
    i: number;
    frame: string;
    isCurrent: boolean;
    isNext: boolean;
    isLive: boolean;
    isPending: boolean;
    isDrop: boolean;
    isDragged: boolean;
}

function Tile(props: TileProps) {
    return useMemo(() => {
        const { src, i, frame, isCurrent, isNext, isLive, isPending, isDrop, isDragged } = props;
        return (
            <div
                data-i={i}
                draggable
                style={{
                    position: "relative",
                    aspectRatio: "16 / 9",
                    borderRadius: 6,
                    overflow: "hidden",
                    cursor: "pointer",
                    background: "#000",
                    opacity: isDragged ? 0.4 : 1,
                    contentVisibility: "auto",
                    containIntrinsicSize: "auto 85px"
                }}
            >
                <img src={src} alt="" draggable={false} loading="lazy" decoding="async" style={fill} />
                {(isCurrent || isNext || isDrop) && (
                    <div style={{ position: "absolute", inset: 0, boxSizing: "border-box", borderRadius: 6, pointerEvents: "none", border: `3px ${isDrop ? "dashed" : "solid"} ${isDrop ? C.amber : isCurrent ? frame : "#949ba4"}` }} />
                )}
                {isPending && <div style={badge({ bottom: 4, left: 4 }, C.amber, "#000")}>⏳ pending</div>}
                {isLive && <div style={badge({ bottom: 4, left: 4 }, C.red)}>● LIVE</div>}
                <div style={badge({ top: 4, left: 4 }, isCurrent ? frame : isNext ? C.on : C.dark)}>
                    {isCurrent ? "▶ " : isNext ? "→ " : ""}#{i + 1}
                </div>
                <div style={{ position: "absolute", top: 4, right: 4, display: "flex", gap: 4 }}>
                    <div title="View" data-act="view" style={tileBtn}>🔍</div>
                    <div title="Download" data-act="save" style={tileBtn}>⬇</div>
                    <div title="Delete" data-act="delete" style={tileBtn}>✕</div>
                </div>
                <div style={badge({ bottom: 4, right: 4 }, C.dark, "#fff", 600)}>
                    📦 {formatFileSize(estimateSizeFromDataUri(src))}
                </div>
            </div>
        );
    }, Object.values(props));
}

function tileData(e: React.SyntheticEvent): { i: number; act?: string; } {
    const node = e.target as Node;
    const el = node instanceof Element ? node : node.parentElement;
    return { i: Number(el?.closest<HTMLElement>("[data-i]")?.dataset.i ?? -1), act: el?.closest<HTMLElement>("[data-act]")?.dataset.act };
}

function ImagePickerModal({ rootProps }: { rootProps: any; }) {
    useTick();
    const s = settings.use(MODAL_KEYS);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [zoom, setZoom] = useState<string | null>(null);
    const [dragFrom, setDragFrom] = useState<number | null>(null);
    const [dropOn, setDropOn] = useState<number | null>(null);
    const [fileOver, setFileOver] = useState(false);
    const [naming, setNaming] = useState<"new" | "rename" | null>(null);
    const [nameValue, setNameValue] = useState("");
    const singleInput = useRef<HTMLInputElement>(null);
    const multiInput = useRef<HTMLInputElement>(null);
    const backupInput = useRef<HTMLInputElement>(null);

    const profile = getActiveProfile();
    const profileList = Array.from(profiles.values());
    const images = profile.dataUris;
    const count = images.length;
    const selected = count === 0 ? 0 : Math.min(Math.max(profile.currentIndex, 0), count - 1);
    const randomOk = count > 2;
    const nextIndex = count > 1 && s.slideshowEnabled && !(s.slideshowRandom && randomOk) ? (selected + 1) % count : -1;
    const canDeleteProfile = profile.id !== DEFAULT_PROFILE_ID && count === 0;
    const frame = s.replaceEnabled ? C.green : C.mid;
    const profileSec = getIntervalSec(profile);
    const pendingSend = isStreamActive && s.replaceEnabled && count > 0 && images[selected] !== actualStreamImageUri;
    const totalBytes = images.reduce((n, u) => n + estimateSizeFromDataUri(u), 0);

    const confirm = (title: string, body: string, confirmText: string, onConfirm: () => void) =>
        Alerts.show({ title, body, confirmText, cancelText: "Cancel", confirmColor: "red", onConfirm });

    const switchTo = async (id: string) => {
        if (id === activeProfileId) return;
        if (!(await activateProfile(id))) return;
        const p = getActiveProfile();
        lastForcedImage = null;
        if (p.dataUris.length === 0) actualStreamImageUri = null;
        persistState();
        notifyImageChange();
        restartKeepAlive();
        forceNow();
    };

    const selectImage = (index: number) => {
        profile.currentIndex = index;
        currentSlideIndex = index;
        randomQueue = [];
        notifyImageChange();
        persistState();
        restartKeepAlive();
        forceNow();
    };

    const addFiles = async (files: File[]) => {
        const target = getActiveProfile();
        const room = MAX_IMAGES_PER_PROFILE - target.dataUris.length;
        if (room <= 0) {
            setError(`Limit of ${MAX_IMAGES_PER_PROFILE} images reached`);
            return;
        }
        setBusy(true);
        setError("");
        const fresh: string[] = [];
        let failed = false;
        try {
            for (const file of files) {
                if (fresh.length >= room) break;
                if (!file.type.startsWith("image/") || file.type === "image/gif" || file.size > 8 * 1024 * 1024) continue;
                fresh.push(await processImage(file));
            }
        } catch {
            failed = true;
            setError("File processing error");
        }
        const added = fresh.length;
        if (added > 0) {
            if (await addImagesToProfile(target, fresh)) forceNow();
            else {
                failed = true;
                setError("Could not save the images");
            }
        }
        if (!failed && added < files.length) setError(`Added ${added} of ${files.length} (images only, max 8 MB, ${MAX_IMAGES_PER_PROFILE} per profile)`);
        setBusy(false);
    };

    const pickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length > 0) void addFiles(files);
    };

    const submitName = async () => {
        const name = nameValue.trim();
        if (name.length > 40) {
            setError("Profile name too long (max 40 characters)");
            return;
        }
        if (name && naming === "new") {
            if (profiles.size >= MAX_PROFILES) setError(`Maximum ${MAX_PROFILES} profiles allowed`);
            else {
                const id = `profile_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
                profiles.set(id, newProfile(id, name));
                await writeMeta();
                await switchTo(id);
            }
        } else if (name) {
            profile.name = name;
            await writeMeta();
        }
        setNaming(null);
        setNameValue("");
    };

    const onTileClick = (e: React.MouseEvent) => {
        const { i, act } = tileData(e);
        if (i < 0) return;
        if (act === "view") setZoom(images[i]);
        else if (act === "save") download(images[i], `stream-preview-${i + 1}.jpg`);
        else if (act === "delete") {
            deleteImageAtIndex(i);
            if (cachedDataUris.length > 0) forceNow();
        } else selectImage(i);
    };

    const endDrag = () => {
        setDragFrom(null);
        setDropOn(null);
    };

    const exportBackup = async () => {
        try {
            const url = URL.createObjectURL(await buildBackup());
            download(url, `customstream-backup-${Date.now()}.json`);
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch {
            setError("Could not read every image for the backup");
        }
    };

    const importBackup = async (file: File) => {
        try {
            const data: StoredProfilesData = JSON.parse(await file.text());
            if (!Array.isArray(data.profiles)) {
                setError("Invalid backup file");
                return;
            }
            confirm("Import backup?", `This replaces ALL current profiles with ${data.profiles.length} profile(s) from the file.`, "Import", async () => {
                if (await applyBackup(data)) forceNow();
                else setError("Import failed, nothing was changed");
            });
        } catch {
            setError("Failed to read backup file");
        }
    };

    return (
        <ModalRoot {...rootProps} size={ModalSize.LARGE}>
            <ModalHeader>
                <Text size="xl" weight="semibold" style={{ flexGrow: 1 }}>Stream Preview</Text>
                <ModalCloseButton onClick={rootProps.onClose} />
            </ModalHeader>
            <ModalContent>
                <div
                    style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 4px 0", borderRadius: 8, outline: fileOver ? `2px dashed ${C.blue}` : "2px solid transparent" }}
                    onDragOver={e => {
                        if (dragFrom === null && e.dataTransfer.types.includes("Files")) {
                            e.preventDefault();
                            setFileOver(true);
                        }
                    }}
                    onDragLeave={e => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileOver(false);
                    }}
                    onDrop={e => {
                        if (e.dataTransfer.files.length > 0) {
                            e.preventDefault();
                            setFileOver(false);
                            void addFiles(Array.from(e.dataTransfer.files));
                        }
                    }}
                >
                    <LiveCard replaceOn={s.replaceEnabled} />

                    <div style={row}>
                        <Chip on={s.replaceEnabled} title="Sends your own image as the stream preview instead of your screen" label={s.replaceEnabled ? "Replace: ON" : "Replace: OFF"} onClick={() => { settings.store.replaceEnabled = !s.replaceEnabled; if (!s.replaceEnabled) forceNow(); }} />
                        <Chip on={s.bypassPreviewToggle} title="Also sends your image when 'Show stream previews' is OFF in Discord" label={s.bypassPreviewToggle ? "Bypass: ON" : "Bypass: OFF"} onClick={() => { settings.store.bypassPreviewToggle = !s.bypassPreviewToggle; }} />
                        <Chip on={s.slideshowEnabled} title="Changes the image automatically" label={s.slideshowEnabled ? "Slideshow: ON" : "Slideshow: OFF"} onClick={() => { settings.store.slideshowEnabled = !s.slideshowEnabled; randomQueue = []; restartKeepAlive(); }} />
                        <Chip on={s.slideshowEnabled && s.slideshowRandom && randomOk} disabled={!s.slideshowEnabled || !randomOk} title={randomOk ? "Random order" : "Random needs 3+ images"} label={s.slideshowRandom && randomOk ? "Random: ON" : "Random: OFF"} onClick={() => { settings.store.slideshowRandom = !s.slideshowRandom; randomQueue = []; }} />
                    </div>
                    {s.slideshowEnabled && (
                        <IntervalEditor seconds={profileSec} custom={profile.intervalSec > 0} profileName={profile.name} />
                    )}

                    <div style={{ padding: 8, borderRadius: 6, background: "var(--background-secondary)" }}>
                        <div style={{ ...row, marginBottom: naming ? 6 : 0 }}>
                            <Text size="sm" weight="semibold" style={{ color: "var(--header-primary)" }}>Profiles {profileList.length}/{MAX_PROFILES}</Text>
                            {profileList.map(x => (
                                <Chip key={x.id} on={x.id === activeProfileId} label={`${x.name} - ${x.imageIds.length}`} onClick={() => switchTo(x.id)} />
                            ))}
                            {profileList.length < MAX_PROFILES && <Chip label="+ New" onClick={() => { setNaming("new"); setNameValue(""); }} />}
                            <Chip label="Rename" onClick={() => { setNaming("rename"); setNameValue(profile.name); }} />
                            {canDeleteProfile && <Chip on color={C.redDk} label="Delete profile" onClick={() => confirm(`Delete profile "${profile.name}"?`, "This cannot be undone.", "Delete", () => { void removeProfile(profile.id); })} />}
                        </div>
                        {naming && (
                            <div style={row}>
                                <input
                                    type="text"
                                    autoFocus
                                    maxLength={40}
                                    placeholder="Profile name"
                                    value={nameValue}
                                    onChange={e => setNameValue(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") void submitName();
                                        if (e.key === "Escape") setNaming(null);
                                    }}
                                    style={{ width: 200, padding: "5px 8px", borderRadius: 4, border: `1px solid ${C.mid}`, background: "var(--background-tertiary)", color: "var(--text-normal)", fontSize: 13, outline: "none" }}
                                />
                                <Chip on label="OK" onClick={() => void submitName()} />
                                <Chip label="Cancel" onClick={() => setNaming(null)} />
                            </div>
                        )}
                    </div>

                    {s.showInfoBadges && (
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, padding: "6px 8px", borderRadius: 4, background: "var(--background-tertiary)", border: "1px solid var(--background-modifier-accent)" }}>
                            <span style={{ ...infoBadge, color: "var(--header-primary)" }}>
                                {count}/{MAX_IMAGES_PER_PROFILE} Images
                            </span>
                            {count > 0 && (
                                <span style={{ ...infoBadge, fontWeight: 700 }}>
                                    #{selected + 1} Selected
                                </span>
                            )}
                            {count > 1 && s.slideshowEnabled && s.replaceEnabled && (
                                <span style={infoBadge}>
                                    Slideshow every {formatEvery(profileSec)}
                                </span>
                            )}
                            {count > 0 && (
                                <span style={infoBadge}>
                                    Profile Size {formatFileSize(totalBytes)}
                                </span>
                            )}
                        </div>
                    )}

                    <div style={row}>
                        <Chip on label={busy ? "Working..." : "Add Image"} disabled={busy || count >= MAX_IMAGES_PER_PROFILE} onClick={() => singleInput.current?.click()} />
                        <Chip on label="Add Multiple" disabled={busy || count >= MAX_IMAGES_PER_PROFILE} onClick={() => multiInput.current?.click()} />
                        <Chip on color={C.redDk} label="Delete All" disabled={count === 0} onClick={() => confirm(`Delete all images from "${profile.name}"?`, `All ${count} images will be removed.`, "Delete all", deleteAllImages)} />
                        <Chip label="Export" title="Save all profiles and timers to a file" onClick={exportBackup} />
                        <Chip label="Import" title="Replace everything with a backup file" onClick={() => backupInput.current?.click()} />
                        <Chip on color={C.redDk} label="Reset All" onClick={() => confirm("Reset all data?", "This permanently deletes ALL profiles and images.", "Reset", resetLibrary)} />
                        {legacyPresent && storageReady && <Chip label="🧹 Free Old Backup" title="Your images were copied to the new storage. This deletes the old copy" onClick={() => confirm("Delete the old backup?", "Your images are already in the new storage. This removes the old duplicate copy to free disk space.", "Delete old copy", cleanupLegacy)} />}
                    </div>

                    {!storageReady && (
                        <div style={{ padding: "5px 10px", borderRadius: 4, background: C.amber, color: "#000", fontSize: 12, fontWeight: 700 }}>Storage unavailable: changes will not be saved</div>
                    )}

                    {error && (
                        <div style={{ padding: "5px 10px", borderRadius: 4, background: C.redDk, color: "#fff", fontSize: 12, fontWeight: 600 }}>{error}</div>
                    )}

                    {count > 0 ? (
                        <div
                            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6, maxHeight: 340, overflowY: "auto", padding: 6, borderRadius: 6 }}
                            onClick={onTileClick}
                            onDragStart={e => {
                                const { i } = tileData(e);
                                if (i < 0) return;
                                setDragFrom(i);
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", String(i));
                            }}
                            onDragOver={e => {
                                const { i } = tileData(e);
                                if (i < 0 || dragFrom === null) return;
                                e.preventDefault();
                                setDropOn(i);
                            }}
                            onDrop={e => {
                                const { i } = tileData(e);
                                if (i < 0) return;
                                if (dragFrom !== null) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    moveImage(dragFrom, i);
                                }
                                endDrag();
                            }}
                            onDragEnd={endDrag}
                        >
                            {images.map((src, i) => {
                                const isLive = isStreamActive && s.replaceEnabled && src === actualStreamImageUri;
                                return (
                                    <Tile
                                        key={profile.imageIds[i]}
                                        src={src}
                                        i={i}
                                        frame={frame}
                                        isCurrent={i === selected}
                                        isNext={i === nextIndex}
                                        isLive={isLive}
                                        isPending={i === selected && pendingSend && !isLive}
                                        isDrop={dropOn === i}
                                        isDragged={dragFrom === i}
                                    />
                                );
                            })}
                        </div>
                    ) : (
                        <div
                            onClick={() => singleInput.current?.click()}
                            style={{ padding: "28px 16px", borderRadius: 8, border: "2px dashed var(--background-modifier-accent)", textAlign: "center", cursor: "pointer", color: "var(--text-muted)", fontSize: 14 }}
                        >
                            No images - drop them here or click to add
                        </div>
                    )}

                    <input ref={singleInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickFiles} />
                    <input ref={multiInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={pickFiles} />
                    <input
                        ref={backupInput}
                        type="file"
                        accept=".json"
                        hidden
                        onChange={e => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) void importBackup(file);
                        }}
                    />
                    <div style={{ position: "sticky", bottom: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "8px 0 4px", background: "var(--modal-background, var(--background-primary))" }}>
                        <Text size="xs" weight="normal" style={{ color: "var(--text-muted)" }}>
                            Click = Send Now | Drag = Reorder | Saved Locally
                        </Text>
                        <button type="button" onClick={rootProps.onClose} style={closeBtn}>Close</button>
                    </div>
                </div>
            </ModalContent>

            {zoom && (
                <div onClick={() => setZoom(null)} style={{ position: "fixed", inset: 0, zIndex: 10000, display: "grid", placeItems: "center", background: "#000", cursor: "zoom-out", padding: 40 }}>
                    <img src={zoom} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 8 }} />
                    <div style={{ position: "absolute", bottom: 20, left: "50%", transform: "translateX(-50%)", padding: "8px 16px", borderRadius: 8, background: C.dark, color: "#fff", fontSize: 13 }}>
                        1280×720 (16:9) - click to close
                    </div>
                </div>
            )}
        </ModalRoot>
    );
}

function openImagePicker() {
    openModal((props: any) => <ImagePickerModal rootProps={props} />);
}

function StreamPreviewIcon() {
    useTick();
    const s = settings.use(PANEL_KEYS);
    const count = cachedDataUris.length;
    const slideshow = count > 1 && s.slideshowEnabled && s.replaceEnabled;
    const accent = s.replaceEnabled ? "var(--status-positive)" : "currentColor";
    return (
        <div style={{ position: "relative" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path fill="currentColor" d="M21 3H3C1.9 3 1 3.9 1 5V17C1 18.1 1.9 19 3 19H8V21H16V19H21C22.1 19 23 18.1 23 17V5C23 3.9 22.1 3 21 3ZM21 17H3V5H21V17Z" />
                <path fill={accent} d="M12 7C10.34 7 9 8.34 9 10C9 11.66 10.34 13 12 13C13.66 13 15 11.66 15 10C15 8.34 13.66 7 12 7Z" />
                <path fill={accent} d="M18 14L15 11L12 14L9 11L6 14V15H18V14Z" />
            </svg>
            {slideshow && (
                <div style={{ position: "absolute", top: "-4px", right: "-6px", backgroundColor: "var(--status-positive)", color: "white", fontSize: "9px", fontWeight: "bold", borderRadius: "6px", minWidth: "12px", height: "12px", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px" }}>
                    {count}
                </div>
            )}
            {slideshow && isRandomActive() && (
                <div style={{ position: "absolute", bottom: "-4px", right: "-6px", fontSize: "10px", lineHeight: "1" }}>🎲</div>
            )}
        </div>
    );
}

function getTooltip(): string {
    const count = cachedDataUris.length;
    const { replaceEnabled, slideshowEnabled } = settings.store;
    if (count === 0) return "Select Stream Preview";
    if (!replaceEnabled) return `Stream preview (disabled, ${count} images)`;
    const time = !isStreamActive ? "\n⚫ Stream not active" : lastSlideChangeTime > 0 ? `\n⏱️ sent ${formatTime(Math.floor((Date.now() - lastSlideChangeTime) / 1000))} ago` : "";
    if (count === 1) return `Stream preview (1 image)${time}`;
    if (!slideshowEnabled) return `Stream preview (${count} images)${time}`;
    return `Stream preview (${count} images, ${isRandomActive() ? "random" : "slideshow"})\n📍 Current: #${currentSlideIndex + 1}${time}`;
}

function LiveTooltip() {
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", alignItems: "center" }}>
            <div style={{ width: "160px", height: "90px", borderRadius: "4px", overflow: "hidden", border: "2px solid var(--status-positive)", boxShadow: "0 0 8px rgba(59, 165, 92, 0.5)" }}>
                <img src={actualStreamImageUri ?? undefined} alt="Preview" style={fill} />
            </div>
            <div style={{ whiteSpace: "pre-line", textAlign: "center", fontSize: "12px", lineHeight: "1.4" }}>{getTooltip()}</div>
        </div>
    );
}

function ActivePanelButton({ plated }: { plated: boolean; }) {
    useTick();
    const { replaceEnabled } = settings.use(PANEL_KEYS);
    return (
        <PanelButton
            tooltipText={actualStreamImageUri && replaceEnabled && cachedDataUris.length > 0 && isStreamActive ? <LiveTooltip /> : getTooltip()}
            icon={StreamPreviewIcon}
            onClick={openImagePicker}
            plated={plated}
        />
    );
}

function StreamPreviewPanelButton(props: { nameplate?: any; }) {
    return settings.use(SHOW_PANEL_KEY).showPanelButton ? <ActivePanelButton plated={props?.nameplate != null} /> : null;
}

function addMenuItem(children: any[], id: string, anchors?: string[]) {
    const item = <Menu.MenuItem id={id} label="Custom Stream Preview" icon={ImageIcon} action={openImagePicker} />;
    const group = anchors && findGroupChildrenByChildId(anchors, children);
    if (group) group.push(item);
    else children.push(<Menu.MenuSeparator />, item);
}

const streamContextMenuPatch: NavContextMenuPatchCallback = (children, { stream }: { stream: { ownerId: string; }; }) => {
    const currentUser = UserStore.getCurrentUser();
    if (currentUser && stream.ownerId === currentUser.id) addMenuItem(children, "custom-stream-preview", ["fullscreen", "popout"]);
};

function isRandomActive(): boolean {
    return settings.store.slideshowRandom && cachedDataUris.length > 2;
}

function nextRandom(): number {
    if (randomQueue.length === 0) {
        randomQueue = cachedDataUris.map((_, i) => i);
        for (let i = randomQueue.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [randomQueue[i], randomQueue[j]] = [randomQueue[j], randomQueue[i]];
        }
        randomQueue = randomQueue.filter(i => i !== currentSlideIndex);
    }
    return randomQueue.shift() ?? 0;
}

function advanceSlide() {
    currentSlideIndex = isRandomActive() ? nextRandom() : (currentSlideIndex + 1) % cachedDataUris.length;
    getActiveProfile().currentIndex = currentSlideIndex;
    notifyImageChange();
    persistState();
}

async function getRetryAfterMs(res: Response): Promise<number> {
    let sec = Number(res.headers.get("retry-after"));
    if (!(sec > 0)) {
        try {
            sec = Number((await res.json())?.retry_after);
        } catch {
            sec = 0;
        }
    }
    return Math.min(Math.max(sec > 0 ? sec : 5, 1), 330) * 1000 + 250;
}

async function readError(res: Response): Promise<string> {
    try {
        const j = await res.json();
        const detail = j?.errors ? JSON.stringify(j.errors) : "";
        return `${j?.message ?? ""}${j?.code ? ` [${j.code}]` : ""} ${detail}`.trim().slice(0, 160);
    } catch {
        return "";
    }
}

function spammerActive(): boolean {
    try {
        const g = window as any;
        return (g.Vencord ?? g.Equicord)?.Plugins?.plugins?.ScreenshareSpammer?.isSpamming === true;
    } catch {
        return false;
    }
}

function isStreamingHere(): boolean {
    if (!isStreamActive || spammerActive()) return false;
    if (nativeSeen) return true;
    const voiceChannelId = SelectedChannelStoreMod?.getVoiceChannelId?.();
    if (!voiceChannelId) return false;
    const parts = capturedStreamKey?.split(":");
    const keyChannel = parts && parts.length >= 3 ? parts[parts.length - 2] : null;
    return !keyChannel || keyChannel === voiceChannelId;
}

function formatEvery(sec: number): string {
    const { value, unit } = splitInterval(sec);
    return value + unit;
}

function getIntervalSec(p: Profile = getActiveProfile()): number {
    return p.intervalSec > 0 ? p.intervalSec : (settings.store.instantSlideshowInterval || 300);
}

function getIntervalMs(): number {
    return Math.max(1000, getIntervalSec() * 1000);
}

function clearKeepAlive() {
    if (instantTimer) clearTimeout(instantTimer);
    instantTimer = null;
}

function restartKeepAlive() {
    clearKeepAlive();
    lastAdvanceAt = Date.now();
    if (isStreamingHere()) scheduleKeepAlive();
}

function rescheduleKeepAlive() {
    if (!instantTimer) return;
    clearKeepAlive();
    if (isStreamingHere()) scheduleKeepAlive();
}

function scheduleKeepAlive() {
    if (instantTimer) return;
    const intervalMs = getIntervalMs();
    if (lastAdvanceAt === 0) lastAdvanceAt = Date.now();
    const untilSlide = settings.store.slideshowEnabled ? Math.max(500, lastAdvanceAt + intervalMs - Date.now()) : intervalMs;
    instantTimer = setTimeout(() => {
        instantTimer = null;
        if (!isStreamActive || spammerActive()) return;
        const due = settings.store.slideshowEnabled && Date.now() >= lastAdvanceAt + getIntervalMs() - 250;
        if (due) lastAdvanceAt = Date.now();
        if (isStreamingHere() && cachedDataUris.length > 0) {
            if (due && cachedDataUris.length > 1) {
                advanceSlide();
                forceNow();
            } else if (settings.store.bypassPreviewToggle) void forceUploadPreview();
        }
        scheduleKeepAlive();
    }, Math.min(untilSlide, KEEPALIVE_MAX_MS));
}

function clearForceRetry() {
    if (forceRetryTimer) clearTimeout(forceRetryTimer);
    forceRetryTimer = null;
}

function scheduleForceRetry(ms: number) {
    forceRetryTimer ??= setTimeout(() => {
        forceRetryTimer = null;
        void forceUploadPreview();
    }, Math.max(500, ms));
}

function retryLater() {
    if (forceRetries < RETRY_STEPS.length) scheduleForceRetry(RETRY_STEPS[forceRetries++]);
}

function forceNow() {
    forceRetries = 0;
    clearForceRetry();
    void forceUploadPreview();
}

function markSent(image: string) {
    actualStreamImageUri = lastForcedImage = image;
    lastForcedAt = lastSlideChangeTime = Date.now();
    lastStatus = 0;
    lastError = "";
    forceRetries = 0;
    clearForceRetry();
    notifyImageChange();
}

function getStreamKey(): string | null {
    if (capturedStreamKey) return capturedStreamKey;
    const channelId = SelectedChannelStoreMod?.getVoiceChannelId?.();
    const channel = channelId && ChannelStoreMod?.getChannel?.(channelId);
    const userId = UserStore.getCurrentUser()?.id;
    if (!channel || !userId) return null;
    if (channel.type === 2) return `guild:${channel.guild_id ?? channel.getGuildId?.() ?? ""}:${channelId}:${userId}`;
    return channel.type === 1 || channel.type === 3 ? `call:${channelId}:${userId}` : null;
}

async function forceUploadPreview() {
    if (cachedDataUris.length === 0 || !settings.store.replaceEnabled || !isStreamingHere() || forceRetryTimer) return;
    if (forceAbort) {
        forcePending = true;
        return;
    }
    const image = cachedDataUris[currentSlideIndex] ?? cachedDataUris[0];
    const now = Date.now();
    if (now < blockedUntil) {
        scheduleForceRetry(blockedUntil - now);
        return;
    }
    const sameWindow = Math.max(20000, Math.min(240000, getIntervalSec() * 800));
    if (image === lastForcedImage && now - lastForcedAt < sameWindow) return;

    const token = TokenMod?.getToken?.();
    const superProps = SuperPropsMod?.getSuperPropertiesBase64?.();
    const streamKey = getStreamKey();
    if (!token || !superProps || !streamKey) return;

    const { signal } = forceAbort = new AbortController();
    let ok = false;
    try {
        const res = await fetch(`https://discord.com/api/v10/streams/${streamKey.replaceAll(":", "%3A")}/preview`, {
            method: "POST",
            headers: {
                "Authorization": token,
                "Content-Type": "application/json",
                "X-Debug-Options": "bugReporterEnabled",
                "X-Discord-Locale": LocaleMod?.getLocale?.() ?? "en-US",
                "X-Discord-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
                "X-Super-Properties": superProps,
            },
            body: JSON.stringify({ thumbnail: image }),
            signal
        });
        const delay = res.status === 429 ? await getRetryAfterMs(res) : 0;
        const error = res.ok || delay ? "" : await readError(res);
        if (signal.aborted) return;
        if (res.ok) {
            ok = true;
            markSent(image);
            return;
        }
        lastStatus = res.status;
        if (delay) {
            blockedUntil = Date.now() + delay;
            scheduleForceRetry(delay);
        } else {
            lastError = error;
            if (res.status === 400) forceRetries = RETRY_STEPS.length;
            else retryLater();
        }
        notifyImageChange();
    } catch {
        if (signal.aborted) return;
        retryLater();
        notifyImageChange();
    } finally {
        if (!signal.aborted) {
            const again = forcePending && ok;
            forceAbort = null;
            forcePending = false;
            if (again) void forceUploadPreview();
        }
    }
}

function resetStream() {
    isStreamActive = nativeSeen = false;
    capturedStreamKey = actualStreamImageUri = lastForcedImage = null;
    lastAdvanceAt = 0;
    lastStatus = 0;
    lastError = "";
    clearKeepAlive();
    clearForceRetry();
    forceAbort?.abort();
    forceAbort = null;
    forcePending = false;
    forceRetries = 0;
    blockedUntil = 0;
}

function isBypassEnabled(): boolean {
    return settings.store.bypassPreviewToggle && isStreamingHere();
}

function getCustomThumbnail(originalThumbnail: string): string {
    if (spammerActive()) return originalThumbnail;
    isStreamActive = nativeSeen = true;
    scheduleKeepAlive();
    if (!settings.store.replaceEnabled || cachedDataUris.length === 0) {
        actualStreamImageUri = null;
        notifyImageChange();
        return originalThumbnail;
    }
    const image = cachedDataUris[Math.min(currentSlideIndex, cachedDataUris.length - 1)];
    markSent(image);
    return image;
}

function ownStreamKey(e: any): string | null {
    const key: string = e?.streamKey ?? "";
    return key.split(":").pop() === UserStore.getCurrentUser()?.id ? key : null;
}

function touchStream(key: string) {
    const changed = !isStreamActive || capturedStreamKey !== key;
    capturedStreamKey = key;
    isStreamActive = true;
    if (changed) notifyImageChange();
    if (isStreamingHere()) scheduleKeepAlive();
}

function onStreamCreate(e: any) {
    const key = ownStreamKey(e);
    if (!key || spammerActive()) return;
    lastForcedImage = null;
    blockedUntil = 0;
    touchStream(key);
    forceNow();
}

function onStreamDelete(e: any) {
    if (!ownStreamKey(e)) return;
    resetStream();
    notifyImageChange();
}

export default definePlugin({
    name: "CustomStreamTopQ",
    description: "Custom stream preview images with profiles & slideshow. Reworked from this GitHub: https://github.com/MrTopQ/customStream-Vencord",
    authors: [{ name: "TopQ", id: 523800559791374356n }, { name: "zfrancesck1", id: 456195985404592149n }],
    tags: ["Voice", "Media"],
    enabledByDefault: false,

    settings,

    patches: [
        {
            find: "#{intl::USER_PROFILE_ACCOUNT_POPOUT_BUTTON_A11Y_LABEL}",
            replacement: {
                match: /(children:\[)(.{0,150}?)(accountContainerRef)/,
                replace: "$1$self.StreamPreviewPanelButton(arguments[0]),$2$3"
            }
        },
        {
            find: "\"ApplicationStreamPreviewUploadManager\"",
            all: true,
            replacement: [
                {
                    match: /body:\{thumbnail:(\i)\}/,
                    replace: "body:{thumbnail:$self.getCustomThumbnail($1)}"
                },
                {
                    match: /\{thumbnail:(\i)\}/,
                    replace: "{thumbnail:$self.getCustomThumbnail($1)}"
                }
            ]
        },
        {
            find: "showStreamPreview",
            replacement: {
                match: /showStreamPreview:(\i\.\i===\i)/,
                replace: "showStreamPreview:$1||$self.isBypassEnabled()"
            }
        }
    ],

    toolboxActions: {
        "Select Stream Preview": openImagePicker
    },

    StreamPreviewPanelButton: ErrorBoundary.wrap(StreamPreviewPanelButton, { noop: true }),
    getCustomThumbnail,
    isBypassEnabled,

    contextMenus: {
        "stream-context": streamContextMenuPatch,
        "manage-streams": children => addMenuItem(children, "custom-stream-preview-manage", ["manage-streams-stop-streaming", "manage-streams-change-windows"]),
        "stream-options": children => addMenuItem(children, "custom-stream-preview-options")
    },

    flux: {
        RTC_CONNECTION_VIDEO(e: any) {
            if (e?.context !== "stream" || e.streamId == null || e.userId !== UserStore.getCurrentUser()?.id || spammerActive()) return;
            touchStream(capturedStreamKey ?? (e.guildId ? `guild:${e.guildId}:${e.channelId}:${e.userId}` : `call:${e.channelId}:${e.userId}`));
            void forceUploadPreview();
        },
        STREAM_CREATE: onStreamCreate,
        STREAM_START_NOTIFY_SHOULD_SHOW: onStreamCreate,
        STREAM_UPDATE(e: any) {
            const key = ownStreamKey(e);
            if (!key || spammerActive()) return;
            touchStream(key);
            void forceUploadPreview();
        },
        STREAM_DELETE: onStreamDelete,
        STREAM_STOP: onStreamDelete
    },

    start() {
        const mine = ++session;
        loading = loading.then(async () => {
            if (mine !== session) return;
            await loadLibrary();
            if (mine === session) forceNow();
            else unloadLibrary();
        });
    },

    stop() {
        session++;
        if (metaTimer) void writeMeta();
        resetStream();
        lastSlideChangeTime = 0;
        unloadLibrary();
    }
});
