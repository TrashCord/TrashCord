/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { RestAPI, showToast } from "@webpack/common";
import { arHasNitro, bcrNitroBlocked, netTouch } from "./engine";
import { settings } from "./settings";
import type { ArStoreData, AvatarEntry, BcrCycleMode, BcrStoreData, CropParams } from "./shared";
import { AR_CIRC_D, AR_DEFAULT_S, AR_EXP_S, AR_GIF_CROP, AR_GIF_MAX_FRAMES, AR_GIF_S, AR_SK, BCR_DEFAULT_S, BCR_SK, S, bcrBuildBatch, bcrHexToHsv, bcrHslToHex, bcrIsValidHex, bcrRandomHex, bcrSfShuffle, emit, emitNow } from "./shared";

export const arSaveMeta = (): Promise<void> => DataStore.set(AR_SK + "_meta", { seqIndex: S.arSeqIndex, shuffleQueue: S.arShuffleQueue });
const AR_IDX = "AvatarRotator_v7";
const arDataKey = (id: string) => `${AR_IDX}:${id}`;
const arHeader = (d: string) => d.match(/^data:[^,]*,/)?.[0] ?? "data:image/png;base64,";
let arSaveChain: Promise<void> = Promise.resolve();
export async function arFullData(e: AvatarEntry): Promise<string> {
    if (!e.stored) return e.data;
    return (await DataStore.get(arDataKey(e.id))) ?? e.data;
}
async function arSaveExec(): Promise<void> {
    const list = S.arAvatars;
    for (const e of list) {
        if (e.stored) continue;
        const full = e.data;
        await DataStore.set(arDataKey(e.id), full);
        if (settings.store.enableLogs) console.log(`[RS/Avatar] stored ${e.id} (${Math.round(full.length / 1024)} KB base64)`);
        if (!e.previewData) { try { e.previewData = await arGenPreview(full, e.cropParams); } catch { /* resta in RAM, riprova al prossimo salvataggio */ continue; } }
        e.data = arHeader(full); e.stored = true;
    }
    await DataStore.set(AR_IDX, {
        avatars: list.map(({ id, label, data, cropParams, previewData, stored }) => ({ id, label, data: stored ? data : arHeader(data), cropParams, previewData })),
        seqIndex: S.arSeqIndex, shuffleQueue: S.arShuffleQueue,
    });
    const keep = new Set(list.map(e => arDataKey(e.id)));
    for (const k of await DataStore.keys()) if (typeof k === "string" && k.startsWith(AR_IDX + ":") && !keep.has(k)) await DataStore.del(k);
    emitNow();
}
export const arSaveData = (): Promise<void> => {
    emit(); void arSaveMeta();
    const run = arSaveChain.then(arSaveExec);
    arSaveChain = run.catch(() => {});
    return run;
};
export async function arLoad(): Promise<void> {
    const idx: any = await DataStore.get(AR_IDX);
    const meta: any = await DataStore.get(AR_SK + "_meta");
    if (idx) {
        S.arAvatars = (idx.avatars ?? []).map((a: AvatarEntry) => ({ ...a, stored: true }));
        S.arSeqIndex = meta?.seqIndex ?? idx.seqIndex ?? 0;
        S.arShuffleQueue = meta?.shuffleQueue ?? idx.shuffleQueue ?? [];
        return;
    }
    const old: ArStoreData = (await DataStore.get(AR_SK)) ?? { avatars: [], seqIndex: 0, shuffleQueue: [] };
    S.arAvatars = old.avatars ?? [];
    S.arSeqIndex = meta?.seqIndex ?? old.seqIndex ?? 0;
    S.arShuffleQueue = meta?.shuffleQueue ?? old.shuffleQueue ?? [];
    if (S.arAvatars.length) {
        if (settings.store.enableLogs) console.log(`[RS/Avatar] migrating ${S.arAvatars.length} avatar(s) to one-key-per-image storage`);
        await arSaveData();
    }
}
export function arGetExcluded(): string[] {
    return settings.store.avatarExcludedExtensions.split(",").map((s: string) => s.trim().toLowerCase()).filter(Boolean);
}
export function arSetExcluded(arr: string[]) { settings.store.avatarExcludedExtensions = arr.join(","); }
export function arSfShuffle(len: number): number[] {
    const a = Array.from({ length: len }, (_, i) => i);
    for (let i = len - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}
export function arToast(msg: string, type: "default" | "success" | "critical" | "failure" | "message" = "success") {
    if (!settings.store.avatarShowToast) return;
    showToast({ text: msg, variant: type === "failure" ? "critical" : type === "message" ? "default" : type });
}
export function arGetExt(data: string): string {
    const m = data.match(/^data:image\/([a-z0-9]+);/i);
    if (!m) return "?";
    return m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
}
export function arIsGif(data: string) { return /^data:image\/gif;/i.test(data); }
export function arStampGifFast(data: string): string | null {
    const comma = data.indexOf(",");
    if (comma < 0) return null;
    const b64 = data.slice(comma + 1);
    if (b64.length < 64 || b64.length % 4 !== 0 || !b64.startsWith("R0lG")) return null;
    const cut = b64.length - 16;
    const tail = atob(b64.slice(cut));
    if (tail.charCodeAt(tail.length - 1) !== 0x3B) return null;
    const stamp = Date.now().toString(36);
    const ext = "\x21\xFE" + String.fromCharCode(stamp.length) + stamp + "\x00";
    return "data:image/gif;base64," + b64.slice(0, cut) + btoa(tail.slice(0, -1) + ext + "\x3B");
}
export function arStampGif(data: string): string {
    const fast = arStampGifFast(data);
    if (fast) return fast;
    try {
        const b64 = data.split(",")[1];
        if (!b64) return data;
        const raw = atob(b64);
        const n = raw.length;
        const src = new Uint8Array(n);
        for (let i = 0; i < n; i++) src[i] = raw.charCodeAt(i);
        if (src[0] !== 0x47 || src[1] !== 0x49 || src[2] !== 0x46) return data;
        let tp = n - 1;
        while (tp > 6 && src[tp] !== 0x3B) tp--;
        if (tp <= 6) return data;
        const stamp = new TextEncoder().encode(Date.now().toString(36));
        const sLen = Math.min(stamp.length, 255);
        const ext = new Uint8Array(sLen + 4);
        ext[0] = 0x21; ext[1] = 0xFE; ext[2] = sLen;
        ext.set(stamp.subarray(0, sLen), 3); ext[sLen + 3] = 0x00;
        const out = new Uint8Array(tp + ext.length + 1);
        out.set(src.subarray(0, tp)); out.set(ext, tp); out[out.length - 1] = 0x3B;
        const C = 0x8000;
        let bin = "";
        for (let i = 0; i < out.length; i += C) bin += String.fromCharCode(...out.subarray(i, Math.min(i + C, out.length)));
        return "data:image/gif;base64," + btoa(bin);
    } catch { return data; }
}
export function arFmtSec(s: number): string {
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60), r = s % 60;
    if (s < 3600) return r === 0 ? `${m}m` : `${m}m ${r}s`;
    const h = Math.floor(s / 3600), mr = Math.floor((s % 3600) / 60);
    return mr === 0 ? `${h}h` : `${h}h ${mr}m`;
}
export function arFmtPreset(s: number) {
    if (s % 3600 === 0) return `${s / 3600}h`;
    if (s % 60 === 0) return `${s / 60}m`;
    return `${s}s`;
}
export function arUid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
export function arReorderArr<T>(arr: T[], from: number, to: number): T[] { const r = [...arr]; const [x] = r.splice(from, 1); r.splice(to, 0, x); return r; }
export async function arBlobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob); });
}
export async function arPrepareForDiscord(data: string): Promise<string> {
    const ext = arGetExt(data);
    if (ext === "gif") return data;
    const okExts = ["png", "jpg", "jpeg", "webp"];
    const bytes = (data.split(",")[1]?.length ?? 0) * 0.75;
    if (okExts.includes(ext) && bytes < 8_000_000) return data;
    return new Promise<string>((res, rej) => {
        const img = new Image();
        img.onload = () => {
            let w = img.naturalWidth, h = img.naturalHeight;
            const MAX = 1024;
            if (w > MAX || h > MAX) { const s = MAX / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
            const c = document.createElement("canvas"); c.width = w; c.height = h;
            c.getContext("2d")!.drawImage(img, 0, 0, w, h);
            res(c.toDataURL("image/png"));
        };
        img.onerror = rej; img.src = data;
    });
}
export async function arGifFirstFramePng(data: string, cropParams?: CropParams): Promise<string> {
    const S = AR_EXP_S;
    return new Promise<string>((res, rej) => {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement("canvas"); c.width = S; c.height = S;
            const ctx = c.getContext("2d")!;
            if (cropParams) {
                const ratio = S / AR_CIRC_D;
                ctx.save();
                ctx.translate(S / 2 + cropParams.ox * ratio, S / 2 + cropParams.oy * ratio);
                ctx.rotate(cropParams.rot * Math.PI / 180);
                ctx.scale(cropParams.zoom * ratio, cropParams.zoom * ratio);
                ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
                ctx.restore();
            } else {
                ctx.drawImage(img, 0, 0, S, S);
            }
            res(c.toDataURL("image/png"));
        };
        img.onerror = rej;
        img.src = data;
    });
}
export async function arGenPreview(data: string, cropParams?: CropParams): Promise<string> {
    const S = 76;
    return new Promise<string>((res) => {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement("canvas"); c.width = S; c.height = S;
            const ctx = c.getContext("2d")!;
            if (cropParams) {
                const ratio = S / AR_CIRC_D;
                ctx.save();
                ctx.translate(S / 2 + cropParams.ox * ratio, S / 2 + cropParams.oy * ratio);
                ctx.rotate(cropParams.rot * Math.PI / 180);
                ctx.scale(cropParams.zoom * ratio, cropParams.zoom * ratio);
                ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
                ctx.restore();
            } else { ctx.drawImage(img, 0, 0, S, S); }
            res(c.toDataURL("image/png"));
        };
        img.onerror = () => res(data);
        img.src = data;
    });
}
export function arHasCrop(cp: CropParams | undefined): boolean {
    if (!cp) return false;
    return cp.ox !== 0 || cp.oy !== 0 || cp.rot !== 0;
}
export async function arApplyAvatar(entry: AvatarEntry): Promise<void> {
    const run = S.arApplyPromise.then(() => arApplyAvatarExec(entry));
    S.arApplyPromise = run.catch(() => {});
    return run;
}
export async function arApplyAvatarExec(entry: AvatarEntry): Promise<void> {
    try {
        const full = await arFullData(entry);
        const isGif = arIsGif(full);
        if (isGif) {
            const uploadData = arStampGif(full);
            try {
                await RestAPI.patch({ url: "/users/@me", body: { avatar: uploadData } });
                if (!S.pluginActive) return;
                arToast(`Avatar → ${entry.label}`);
                return;
            } catch (gifErr: any) {
                const code = gifErr?.body?.code ?? gifErr?.status;
                const isNitroErr = code === 50035 || code === 10002 || String(gifErr?.body?.message ?? "").toLowerCase().includes("nitro");
                if (!isNitroErr) throw gifErr;
                const fb = await arGifFirstFramePng(full, entry.cropParams);
                if (!S.pluginActive) return;
                await RestAPI.patch({ url: "/users/@me", body: { avatar: fb } });
                if (!S.pluginActive) return;
                arToast(`Avatar → ${entry.label} (static, Nitro required for animated)`);
                return;
            }
        }
        const data = await arPrepareForDiscord(full);
        if (!S.pluginActive) return;
        if (!data?.split(",")[1] || data.split(",")[1].length < 10) throw new Error("Invalid image data");
        await RestAPI.patch({ url: "/users/@me", body: { avatar: data } });
        if (!S.pluginActive) return;
        arToast(`Avatar → ${entry.label}`);
    } catch (e: any) {
        const msg = e?.body?.errors?.avatar?._errors?.[0]?.message ?? e?.body?.message ?? e?.message ?? "Unknown";
        arToast(`Failed: ${msg}`, "failure");
    }
}
export function arGetActive(): AvatarEntry[] {
    const excl = arGetExcluded();
    const noNitroBlock = settings.store.avatarNitroCheck && !arHasNitro();
    return S.arAvatars.filter(a => {
        const ext = arGetExt(a.data);
        if (excl.includes(ext)) return false;
        if (ext === "gif" && noNitroBlock) return false;
        return true;
    });
}
export async function arRotateNext(): Promise<void> {
    if (!S.pluginActive || S.isManualStop || S.wasInvisible || S.netGuardPaused) return;
    const active = arGetActive();
    if (!active.length) { arSchedule(); return; }
    let idx: number;
    if (settings.store.avatarRandom) { if (!S.arShuffleQueue.length) S.arShuffleQueue = arSfShuffle(active.length); idx = S.arShuffleQueue.shift()!; }
    else { idx = S.arSeqIndex % active.length; S.arSeqIndex = (S.arSeqIndex + 1) % active.length; }
    if (idx >= active.length) idx = 0;
    await arApplyAvatar(active[idx]);
    if (!S.pluginActive || S.isManualStop || S.wasInvisible || S.netGuardPaused) return;
    await arSaveMeta();
    if (!S.pluginActive || S.isManualStop || S.wasInvisible || S.netGuardPaused) return;
    arSchedule();
}
export function arSchedule() {
    netTouch();
    if (S.arRotatorTimer) clearTimeout(S.arRotatorTimer);
    S.arRotatorTimer = null;
    if (!settings.store.avatarEnabled || !S.pluginActive || S.isManualStop || S.wasInvisible || S.netGuardPaused || !arGetActive().length) return;
    const ms = Math.max(1, settings.store.avatarIntervalSeconds || AR_DEFAULT_S) * 1000;
    S.arRotatorTimer = setTimeout(arRotateNext, S.netGuardMultiplier > 1 ? ms * S.netGuardMultiplier : ms);
    emit();
}
export function arStartRotator(immediate = false) {
    if (!S.pluginActive) return;
    if (S.arRotatorTimer) clearTimeout(S.arRotatorTimer);
    const active = arGetActive();
    if (settings.store.avatarRandom) S.arShuffleQueue = arSfShuffle(active.length);
    if (immediate && active.length) arRotateNext(); else arSchedule();
    emit();
    arToast("Avatar Rotator started");
}
export function arStopRotator() {
    if (S.arRotatorTimer) { clearTimeout(S.arRotatorTimer); S.arRotatorTimer = null; }
    emit();
}
export async function arExportJSON() {
    const avatars = await Promise.all(S.arAvatars.map(async e => ({ label: e.label, data: await arFullData(e) })));
    const a = Object.assign(document.createElement("a"), {
        href: "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify({ version: 6, avatars }, null, 2)),
        download: "avatar-rotator.json",
    });
    a.click(); arToast("Exported");
}
export async function arImportJSON(file: File): Promise<AvatarEntry[]> {
    const obj = JSON.parse(await file.text());
    const raw = Array.isArray(obj) ? obj : (obj.avatars ?? []);
    return raw.filter((x: any) => typeof x.data === "string" && typeof x.label === "string").map((x: any) => ({ id: arUid(), label: x.label, data: x.data }));
}
export const arGifCropOk = (): boolean => AR_GIF_CROP && typeof (globalThis as any).ImageDecoder === "function";
export interface GifCtl { cancelled: boolean; }
function gifPalette(hist: Uint32Array, maxColors: number): { pal: Uint8Array; map: Uint8Array } {
    const ch = (b: number, c: number) => c === 0 ? (b >> 10) & 31 : c === 1 ? (b >> 5) & 31 : b & 31;
    const bins: number[] = [];
    for (let i = 0; i < 32768; i++) if (hist[i]) bins.push(i);
    const boxes: number[][] = [bins];
    const weight = (bx: number[]) => { let w = 0; for (const b of bx) w += hist[b]; return w; };
    while (boxes.length < maxColors) {
        let bi = -1, bw = 0;
        for (let i = 0; i < boxes.length; i++) { if (boxes[i].length < 2) continue; const w = weight(boxes[i]); if (w > bw) { bw = w; bi = i; } }
        if (bi < 0) break;
        const bx = boxes[bi];
        let best = 0, bestR = -1;
        for (let c = 0; c < 3; c++) { let mn = 31, mx = 0; for (const b of bx) { const v = ch(b, c); if (v < mn) mn = v; if (v > mx) mx = v; } if (mx - mn > bestR) { bestR = mx - mn; best = c; } }
        bx.sort((a, b) => ch(a, best) - ch(b, best));
        const half = bw / 2; let acc = 0, cut = bx.length - 1;
        for (let i = 0; i < bx.length - 1; i++) { acc += hist[bx[i]]; if (acc >= half) { cut = i + 1; break; } }
        boxes.splice(bi, 1, bx.slice(0, cut), bx.slice(cut));
    }
    const pal = new Uint8Array(768), map = new Uint8Array(32768);
    boxes.forEach((bx, n) => {
        let w = 0, r = 0, g = 0, b = 0;
        for (const k of bx) { const h = hist[k]; w += h; r += ((k >> 10) & 31) * h; g += ((k >> 5) & 31) * h; b += (k & 31) * h; map[k] = n; }
        w = w || 1;
        pal[n * 3] = Math.round(r / w * 255 / 31); pal[n * 3 + 1] = Math.round(g / w * 255 / 31); pal[n * 3 + 2] = Math.round(b / w * 255 / 31);
    });
    return { pal, map };
}
const LZ_HS = 8192;
const lzKeys = new Int32Array(LZ_HS), lzVals = new Int16Array(LZ_HS);
function gifLzw(px: Uint8Array): Uint8Array {
    const buf = new Uint8Array(px.length * 2 + 1024); let bp = 0;
    let acc = 0, nb = 0, nBits = 9, maxcode = 511, free = 258, clearFlag = false;
    const CLEAR = 256, EOI = 257;
    const output = (code: number) => {
        acc |= code << nb; nb += nBits;
        while (nb >= 8) { buf[bp++] = acc & 255; acc >>>= 8; nb -= 8; }
        if (free > maxcode || clearFlag) {
            if (clearFlag) { nBits = 9; maxcode = 511; clearFlag = false; }
            else { nBits++; maxcode = nBits === 12 ? 4096 : (1 << nBits) - 1; }
        }
    };
    lzKeys.fill(-1);
    output(CLEAR);
    let ent = px[0];
    for (let i = 1; i < px.length; i++) {
        const c = px[i], key = (c << 12) | ent;
        let h = Math.imul(key, 2654435761) >>> 19, hit = -1;
        while (lzKeys[h] !== -1) { if (lzKeys[h] === key) { hit = lzVals[h]; break; } h = (h + 1) & (LZ_HS - 1); }
        if (hit >= 0) { ent = hit; continue; }
        output(ent); ent = c;
        if (free < 4096) { lzKeys[h] = key; lzVals[h] = free++; }
        else { lzKeys.fill(-1); free = 258; clearFlag = true; output(CLEAR); }
    }
    output(ent); output(EOI);
    if (nb > 0) buf[bp++] = acc & 255;
    return buf.subarray(0, bp);
}
export function gifEncode(frames: Uint16Array[], delaysCs: number[], size: number, hist: Uint32Array, hasAlpha: boolean): Uint8Array[] {
    const { pal, map } = gifPalette(hist, hasAlpha ? 255 : 256);
    const lo = size & 255, hi = size >> 8;
    const out: Uint8Array[] = [];
    const head = new Uint8Array(13 + 768 + 19);
    head.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, lo, hi, lo, hi, 0xF7, 0, 0]);
    head.set(pal, 13);
    head.set([0x21, 0xFF, 0x0B, 0x4E, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2E, 0x30, 0x03, 0x01, 0, 0, 0], 13 + 768);
    out.push(head);
    const idx = new Uint8Array(size * size);
    frames.forEach((f, n) => {
        for (let p = 0; p < f.length; p++) idx[p] = f[p] & 0x8000 ? 255 : map[f[p]];
        const d = Math.max(2, delaysCs[n] | 0);
        out.push(new Uint8Array([0x21, 0xF9, 0x04, hasAlpha ? 0x09 : 0x04, d & 255, d >> 8, hasAlpha ? 255 : 0, 0, 0x2C, 0, 0, 0, 0, lo, hi, lo, hi, 0, 8]));
        const data = gifLzw(idx);
        for (let o = 0; o < data.length; o += 255) { const n2 = Math.min(255, data.length - o); const blk = new Uint8Array(n2 + 1); blk[0] = n2; blk.set(data.subarray(o, o + n2), 1); out.push(blk); }
        out.push(new Uint8Array([0]));
    });
    out.push(new Uint8Array([0x3B]));
    return out;
}
const gifYield = () => new Promise<void>(r => setTimeout(r, 0));
export async function arCropGif(src: string, cp: CropParams, onProgress?: (done: number, total: number) => void, ctl: GifCtl = { cancelled: false }): Promise<string> {
    const ID = (globalThis as any).ImageDecoder;
    if (!AR_GIF_CROP || !ID) throw new Error("GIF crop non supportato in questo browser");
    const raw = atob(src.split(",")[1] ?? "");
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const dec = new ID({ data: bytes, type: "image/gif" });
    try {
        await dec.tracks.ready;
        const total: number = dec.tracks.selectedTrack.frameCount;
        if (!total) throw new Error("GIF vuota");
        const step = Math.max(1, Math.ceil(total / AR_GIF_MAX_FRAMES));
        const t0 = performance.now();
        if (settings.store.enableLogs) console.log(`[RS/GifCrop] ${total} frames, keeping every ${step}`);
        const S = AR_GIF_S, ratio = S / AR_CIRC_D;
        const cv = document.createElement("canvas"); cv.width = S; cv.height = S;
        const ctx = cv.getContext("2d", { willReadFrequently: true })!;
        const hist = new Uint32Array(32768), frames: Uint16Array[] = [], delays: number[] = [];
        let hasAlpha = false;
        for (let i = 0; i < total; i++) {
            if (ctl.cancelled) return "";
            const { image } = await dec.decode({ frameIndex: i });
            const cs = Math.round((image.duration || 100000) / 10000);
            if (i % step === 0) {
                ctx.clearRect(0, 0, S, S);
                ctx.save();
                ctx.translate(S / 2 + cp.ox * ratio, S / 2 + cp.oy * ratio);
                ctx.rotate(cp.rot * Math.PI / 180);
                ctx.scale(cp.zoom * ratio, cp.zoom * ratio);
                ctx.drawImage(image, -image.displayWidth / 2, -image.displayHeight / 2, image.displayWidth, image.displayHeight);
                ctx.restore();
                const px = ctx.getImageData(0, 0, S, S).data, q = new Uint16Array(S * S);
                for (let p = 0, o = 0; p < q.length; p++, o += 4) {
                    if (px[o + 3] < 128) { q[p] = 0x8000; hasAlpha = true; }
                    else { const k = ((px[o] >> 3) << 10) | ((px[o + 1] >> 3) << 5) | (px[o + 2] >> 3); q[p] = k; hist[k]++; }
                }
                frames.push(q); delays.push(0);
                await gifYield();
            }
            delays[delays.length - 1] += cs;
            image.close();
            onProgress?.(i + 1, total);
        }
        if (ctl.cancelled) return "";
        const parts = gifEncode(frames, delays, S, hist, hasAlpha);
        const size = parts.reduce((a, b) => a + b.length, 0);
        if (size > 9_500_000) throw new Error(`GIF troppo grande dopo il crop (${(size / 1e6).toFixed(1)} MB)`);
        const url = await arBlobToDataUrl(new Blob(parts as BlobPart[], { type: "image/gif" }));
        if (settings.store.enableLogs) console.log(`[RS/GifCrop] done: ${frames.length} frames, ${(size / 1024) | 0} KB, ${Math.round(performance.now() - t0)} ms`);
        return url;
    } finally { try { dec.close(); } catch { /* già chiuso */ } }
}
export function bcrPickFromFavs(): string {
    if (!S.bcrFavorites.length) return bcrRandomHex();
    const available = S.bcrFavorites.filter(c => !S.bcrUsedFavs.includes(c));
    if (!available.length) { S.bcrUsedFavs = []; return bcrPickFromFavs(); }
    const color = available[Math.floor(Math.random() * available.length)];
    S.bcrUsedFavs = [...S.bcrUsedFavs, color]; return color;
}
export function bcrGetBaseHsv(): [number, number, number] {
    const base = settings.store.bannerCustomBaseColor ?? "#c084fc";
    return bcrIsValidHex(base) ? bcrHexToHsv(base) : [270, 0.48, 0.79];
}
export function bcrFavsAvgHue(): number | null {
    if (!S.bcrFavorites.length) return null;
    let x = 0, y = 0;
    for (const hex of S.bcrFavorites) {
        const rad = bcrHexToHsv(hex)[0] * Math.PI / 180;
        x += Math.cos(rad); y += Math.sin(rad);
    }
    let deg = Math.atan2(y, x) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
}
export async function bcrGetAvatarHue(fallback?: number): Promise<number> {
    if (S.bcrCachedHue !== null) return S.bcrCachedHue;
    const rnd = () => fallback ?? Math.random() * 360;
    try {
        const me = await RestAPI.get({ url: "/users/@me" });
        const { avatar, id } = me?.body ?? {};
        if (!avatar || !id) return rnd();
        return await new Promise<number>(res => {
            const img = new Image(); img.crossOrigin = "anonymous";
            img.onload = () => {
                const cv = document.createElement("canvas"); cv.width = 8; cv.height = 8;
                const ctx = cv.getContext("2d")!; ctx.drawImage(img, 0, 0, 8, 8);
                const d = ctx.getImageData(0, 0, 8, 8).data;
                let rS = 0, gS = 0, bS = 0, n = 0;
                for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 128) { rS += d[i]; gS += d[i + 1]; bS += d[i + 2]; n++; } }
                if (!n) { res(rnd()); return; }
                const hex = "#" + [rS, gS, bS].map(x => Math.round(x / n).toString(16).padStart(2, "0")).join("");
                S.bcrCachedHue = bcrHexToHsv(hex)[0]; res(S.bcrCachedHue!);
            };
            img.onerror = () => res(rnd());
            img.src = `https://cdn.discordapp.com/avatars/${id}/${avatar}.webp?size=32`;
        });
    } catch { return rnd(); }
}
export function bcrBuildShadeSequence(lightFirst: boolean): string[] {
    const [h, s] = bcrGetBaseHsv(); const steps = 20; const seq: string[] = [];
    for (let i = 0; i < steps; i++) { const t = i / (steps - 1); const l = lightFirst ? 88 - t * 83 : 5 + t * 83; seq.push(bcrHslToHex(h, s * 100, l)); }
    return seq;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const BCR_GEN: Partial<Record<BcrCycleMode, () => string>> = {
    full_random: bcrRandomHex,
    warm: () => bcrHslToHex(rnd(0, 60), rnd(55, 100), rnd(20, 70)),
    cool: () => bcrHslToHex(rnd(180, 300), rnd(50, 100), rnd(20, 65)),
    pastel: () => bcrHslToHex(rnd(0, 360), rnd(25, 60), rnd(70, 88)),
    dark: () => bcrHslToHex(rnd(0, 360), rnd(40, 95), rnd(4, 20)),
    vivid: () => bcrHslToHex(rnd(0, 360), rnd(88, 100), rnd(38, 60)),
    earth: () => bcrHslToHex([25, 32, 40, 50, 20, 15][Math.floor(Math.random() * 6)] + rnd(-7, 7), rnd(30, 70), rnd(18, 58)),
    neon: () => bcrHslToHex(rnd(0, 360), 100, rnd(50, 62)),
    sunset: () => bcrHslToHex(rnd(0, 55), rnd(70, 100), rnd(28, 66)),
    ocean: () => bcrHslToHex(rnd(175, 225), rnd(50, 95), rnd(18, 60)),
};
export async function bcrPickNextColor(): Promise<string> {
    const mode = (settings.store.bannerMode ?? "full_random") as BcrCycleMode;
    const R = Math.max(1, Math.min(180, settings.store.bannerHueRadius ?? 35));
    const gen = BCR_GEN[mode];
    if (gen) { if (!S.bcrRandomBatch.length) S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(32, gen)); return S.bcrRandomBatch.shift()!; }
    if (mode === "avatar_hue") {
        if (!S.bcrRandomBatch.length) { const hue = await bcrGetAvatarHue(); S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(32, () => bcrHslToHex(hue + (Math.random() * 2 - 1) * R, 40 + Math.random() * 55, 20 + Math.random() * 50))); }
        return S.bcrRandomBatch.shift()!;
    }
    if (mode === "mono_cycle") {
        if (S.bcrMonoBaseHue === null || !S.bcrRandomBatch.length) { const [h] = bcrGetBaseHsv(); S.bcrMonoBaseHue = h; S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(32, () => bcrHslToHex(S.bcrMonoBaseHue!, 25 + Math.random() * 70, 10 + Math.random() * 75))); }
        return S.bcrRandomBatch.shift()!;
    }
    if (mode === "gradient_walk") {
        if (!S.bcrGradientState) S.bcrGradientState = [Math.random() * 360, 50 + Math.random() * 40, 25 + Math.random() * 40];
        S.bcrGradientState = [(S.bcrGradientState[0] + 12 + Math.random() * 28) % 360, Math.max(30, Math.min(95, S.bcrGradientState[1] + (Math.random() - 0.5) * 20)), Math.max(14, Math.min(76, S.bcrGradientState[2] + (Math.random() - 0.5) * 14))];
        return bcrHslToHex(...S.bcrGradientState);
    }
    if (mode === "chromatic") {
        if (!S.bcrSeqBatch.length) { const STEPS = 24; S.bcrSeqBatch = Array.from({ length: STEPS }, (_, i) => bcrHslToHex((S.bcrSeqBaseHue + (360 / STEPS) * i) % 360, 75, 42)); S.bcrSeqBaseHue = (S.bcrSeqBaseHue + 15) % 360; }
        return S.bcrSeqBatch.shift()!;
    }
    if (mode === "rgb_loop") {
        if (!S.bcrSeqBatch.length) { const r2: string[] = Array.from({ length: 8 }, (_, i) => bcrHslToHex(0, 55 + i * 5, 20 + i * 7)); const g2: string[] = Array.from({ length: 8 }, (_, i) => bcrHslToHex(120, 55 + i * 5, 20 + i * 7)); const b2: string[] = Array.from({ length: 8 }, (_, i) => bcrHslToHex(240, 55 + i * 5, 20 + i * 7)); S.bcrSeqBatch = [...r2, ...g2, ...b2]; }
        return S.bcrSeqBatch.shift()!;
    }
    if (mode === "complementary") {
        if (!S.bcrSeqBatch.length) { const h0 = Math.random() * 360; S.bcrSeqBatch = bcrSfShuffle([...Array.from({ length: 8 }, () => bcrHslToHex(h0 + (Math.random() - 0.5) * 10, 50 + Math.random() * 40, 25 + Math.random() * 40)), ...Array.from({ length: 8 }, () => bcrHslToHex((h0 + 180) % 360 + (Math.random() - 0.5) * 10, 50 + Math.random() * 40, 25 + Math.random() * 40))]); }
        return S.bcrSeqBatch.shift()!;
    }
    if (mode === "triadic") {
        if (!S.bcrSeqBatch.length) { const h0 = Math.random() * 360; S.bcrSeqBatch = bcrSfShuffle([...Array.from({ length: 6 }, () => bcrHslToHex(h0 + (Math.random() - 0.5) * 8, 55 + Math.random() * 35, 28 + Math.random() * 35)), ...Array.from({ length: 6 }, () => bcrHslToHex((h0 + 120) % 360 + (Math.random() - 0.5) * 8, 55 + Math.random() * 35, 28 + Math.random() * 35)), ...Array.from({ length: 6 }, () => bcrHslToHex((h0 + 240) % 360 + (Math.random() - 0.5) * 8, 55 + Math.random() * 35, 28 + Math.random() * 35))]); }
        return S.bcrSeqBatch.shift()!;
    }
    if (mode === "analogous") {
        if (!S.bcrRandomBatch.length) { const hue = await bcrGetAvatarHue(); S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(24, () => bcrHslToHex(hue + (Math.random() * 2 - 1) * Math.min(R, 60), 45 + Math.random() * 50, 22 + Math.random() * 48))); }
        return S.bcrRandomBatch.shift()!;
    }
    if (mode === "shade_light_dark") { if (!S.bcrSeqBatch.length) { S.bcrSeqBatch = bcrBuildShadeSequence(true); S.bcrShadeStep = 0; } const out1 = S.bcrSeqBatch[S.bcrShadeStep % S.bcrSeqBatch.length]; S.bcrShadeStep++; if (S.bcrShadeStep >= S.bcrSeqBatch.length) S.bcrSeqBatch = []; return out1; }
    if (mode === "shade_dark_light") { if (!S.bcrSeqBatch.length) { S.bcrSeqBatch = bcrBuildShadeSequence(false); S.bcrShadeStep = 0; } const out2 = S.bcrSeqBatch[S.bcrShadeStep % S.bcrSeqBatch.length]; S.bcrShadeStep++; if (S.bcrShadeStep >= S.bcrSeqBatch.length) S.bcrSeqBatch = []; return out2; }
    if (mode === "shade_oscillate") { if (!S.bcrSeqBatch.length) { S.bcrSeqBatch = bcrBuildShadeSequence(true); S.bcrShadeStep = 0; S.bcrShadeDir = 1; } const out3 = S.bcrSeqBatch[Math.max(0, Math.min(S.bcrSeqBatch.length - 1, S.bcrShadeStep))]; S.bcrShadeStep += S.bcrShadeDir; if (S.bcrShadeStep >= S.bcrSeqBatch.length - 1) S.bcrShadeDir = -1; if (S.bcrShadeStep <= 0) S.bcrShadeDir = 1; return out3; }
    if (mode === "favs_sequential") { if (!S.bcrFavorites.length) return bcrRandomHex(); if (!S.bcrSeqBatch.length) S.bcrSeqBatch = [...S.bcrFavorites]; return S.bcrSeqBatch.shift()!; }
    if (mode === "favorites_only") return bcrPickFromFavs();
    if (mode === "favorites_mix") { if (S.bcrFavorites.length && Math.random() < 0.5) return bcrPickFromFavs(); if (!S.bcrRandomBatch.length) S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(32, bcrRandomHex)); return S.bcrRandomBatch.shift()!; }
    if (mode === "favorites_hue") { if (S.bcrFavorites.length && Math.random() < 0.5) return bcrPickFromFavs(); if (!S.bcrRandomBatch.length) { const hue = await bcrGetAvatarHue(bcrFavsAvgHue() ?? undefined); S.bcrRandomBatch = bcrSfShuffle(bcrBuildBatch(32, () => bcrHslToHex(hue + (Math.random() * 2 - 1) * R, 40 + Math.random() * 55, 20 + Math.random() * 50))); } return S.bcrRandomBatch.shift()!; }
    if (mode === "favs_shade") { const base = S.bcrFavorites.length ? bcrPickFromFavs() : bcrRandomHex(); const [hF, sF, vF] = bcrHexToHsv(base); const lF = vF * 100; return bcrHslToHex(hF, sF * 100, Math.max(8, Math.min(88, lF + (Math.random() * 2 - 1) * 40))); }
    return bcrRandomHex();
}
export async function bcrApplyColor(hex: string): Promise<void> {
    const p = (async () => {
        try {
            await RestAPI.patch({ url: "/users/@me", body: { banner_color: hex } });
            if (!S.pluginActive) return;
            S.bcrCurrentColor = hex; S.bcrOnColorApplied?.(hex); if (settings.store.bannerShowCurrentColor) emitNow();
            if (settings.store.bannerShowToast) showToast({ text: `Banner → ${hex}`, variant: "success" });
            await bcrSaveData();
        } catch (e: any) {
            if (settings.store.bannerShowToast) showToast({ text: `Banner failed: ${e?.body?.message ?? "Unknown"}`, variant: "critical" });
        }
    })();
    S.bcrApplyPromise = p;
    await p;
}
export async function bcrRotateNext(): Promise<void> { if (!S.pluginActive || S.isManualStop || S.wasInvisible) return; await bcrApplyColor(await bcrPickNextColor()); if (!S.pluginActive || S.isManualStop || S.wasInvisible) return; bcrSchedule(); }
export function bcrSchedule() { netTouch(); if (S.bcrRotatorTimer) clearTimeout(S.bcrRotatorTimer); S.bcrRotatorTimer = null; if (!S.pluginActive || S.isManualStop || S.wasInvisible || bcrNitroBlocked()) return; const ms = Math.max(1, settings.store.bannerIntervalSeconds ?? BCR_DEFAULT_S) * 1000; S.bcrRotatorTimer = setTimeout(bcrRotateNext, S.netGuardMultiplier > 1 ? ms * S.netGuardMultiplier : ms); emit(); }
export function bcrStartRotator(immediate = false) {
    if (!S.pluginActive) return;
    if (S.bcrRotatorTimer) clearTimeout(S.bcrRotatorTimer);
    S.bcrRandomBatch = []; S.bcrSeqBatch = []; S.bcrUsedFavs = []; S.bcrGradientState = null; S.bcrMonoBaseHue = null; S.bcrSeqBaseHue = 0; S.bcrShadeStep = 0; S.bcrShadeDir = 1;
    if (immediate) void bcrRotateNext(); else S.bcrRotatorTimer = setTimeout(bcrRotateNext, Math.max(1, settings.store.bannerIntervalSeconds ?? BCR_DEFAULT_S) * 1000);
    emit();
}
export function bcrStopRotator() { if (S.bcrRotatorTimer) { clearTimeout(S.bcrRotatorTimer); S.bcrRotatorTimer = null; } void bcrSaveData(); emit(); }
export const bcrSaveData = (): Promise<void> => { emit(); return DataStore.set(BCR_SK, { favorites: S.bcrFavorites, usedFavs: S.bcrUsedFavs, wasRunning: S.bcrRotatorTimer !== null, currentColor: S.bcrCurrentColor } as BcrStoreData); };
