/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getUserSettingLazy } from "@api/UserSettings";
import { RestAPI } from "@webpack/common";
import { getMyVoiceGuildId } from "./engine";
import { getMs, guildTag, log, parseList, pickItem, settings } from "./settings";
import type { GuildEntry, NickMode, StatusEntry } from "./shared";
import { CUSTOM_EMOJI_RE, DISCORD_EMOJI_RE, GLOBAL_NICK_MIN_MS, RS_EVAL, S, SAVE_TICK_MS, UNICODE_EMOJI_RE, clanRejected, emit, getGuildStore, getToken, guildPronounsTimers, halted, makeLoop, nickTimers, rsSleep, saveData } from "./shared";

export function nickModeOf(g: GuildEntry): NickMode { return g.nickMode ?? ((g as any).useGlobal ? "global" : "custom"); }
export function nicksForGuild(g: GuildEntry): string[] {
    const m = nickModeOf(g);
    if (m === "global") return S.globalNicks;
    if (m === "both") return [...new Set([...S.globalNicks, ...g.nicks])];
    return g.nicks.length ? g.nicks : S.globalNicks;
}
const errStatus = (e: any): number => e?.status ?? e?.response?.status ?? 0;
const retryAfter = (e: any, fallback: number, min = 1) => Math.max(parseFloat(e?.body?.retry_after ?? e?.retry_after) || fallback, min);
export const voiceOnly = (g: GuildEntry) => g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal;
const voiceAway = (g: GuildEntry) => voiceOnly(g) && getMyVoiceGuildId() !== g.id;
function guildLoop(timers: Map<string, ReturnType<typeof setTimeout>>, run: (g: GuildEntry) => Promise<number>) {
    const schedule = (g: GuildEntry, ms: number) => {
        if (halted()) return;
        clearTimeout(timers.get(g.id));
        const id = setTimeout(async () => {
            const next = await run(g);
            if (timers.get(g.id) !== id) return;
            timers.delete(g.id);
            saveData(SAVE_TICK_MS);
            if (next) schedule(g, next);
        }, ms);
        timers.set(g.id, id);
        emit();
    };
    const stop = (id: string) => { clearTimeout(timers.get(id)); timers.delete(id); emit(); };
    return { schedule, stop, stopAll: () => [...timers.keys()].forEach(stop) };
}
function guildPass(ready: () => boolean, next: (g: GuildEntry) => string | null, apply: (id: string, val: string) => Promise<unknown>) {
    let busy = false;
    return async () => {
        if (busy || !ready()) return;
        busy = true;
        for (const g of [...S.guilds]) {
            const val = voiceAway(g) ? null : next(g);
            if (!val) continue;
            void apply(g.id, val);
            await rsSleep(400);
            if (halted() || !settings.store.globalSync) break;
        }
        busy = false;
    };
}
async function applyNick(guildId: string, nick: string): Promise<number> {
    try {
        await RestAPI.patch({ url: `/guilds/${guildId}/members/@me`, body: { nick } });
        log("log", `[RS/Nick] [${guildId}] -> "${nick}"`);
    } catch (err: any) {
        if (errStatus(err) === 429) {
            const ra = retryAfter(err, 5);
            log("warn", `[RS/Nick] 429 retry ${ra}s`);
            return ra;
        }
        log("error", "[RS/Nick] err:", err);
    }
    return 0;
}
function nextNick(g: GuildEntry): string | null {
    const nks = g.enabled ? nicksForGuild(g) : [];
    if (!nks.length) return null;
    if (g.seqIndex < 0 || g.seqIndex > nks.length * 2) g.seqIndex = 0;
    const { val, next, lastPicked } = pickItem(nks, g.seqIndex, settings.store.nickRandomize, g.lastNickVal);
    g.seqIndex = next; g.lastNickVal = lastPicked;
    return val;
}
const nickLoop = guildLoop(nickTimers, async g => {
    if (!S.pluginActive || !settings.store.nickEnabled || voiceAway(g)) return 0;
    const nick = nextNick(g);
    if (nick === null) return 0;
    const retry = nick && await applyNick(g.id, nick);
    if (retry) return retry * 1000 + 429;
    return settings.store.globalSync || !settings.store.nickEnabled ? 0 : getMs(settings.store.nickIntervalSeconds);
});
export const scheduleNickTick = nickLoop.schedule;
export const stopNickGuild = nickLoop.stop;
export const stopAllNicks = nickLoop.stopAll;
const tickAllNicks = guildPass(() => settings.store.nickEnabled, nextNick, applyNick);
export function startNickGuild(g: GuildEntry) {
    if (!nickTimers.has(g.id) && !settings.store.globalSync && settings.store.nickEnabled)
        scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds) + Math.floor(Math.random() * 8000));
}
export function pronounsForGuild(g: GuildEntry): string[] {
    const m: NickMode = g.guildPronounsMode ?? "custom";
    if (m === "global") return S.globalGuildPronouns;
    const local = g.guildPronouns ?? [];
    if (m === "both") return [...new Set([...S.globalGuildPronouns, ...local])];
    return local.length > 0 ? local : S.globalGuildPronouns;
}
function nextPronoun(g: GuildEntry): string | null {
    if (!g.guildPronounsEnabled) return null;
    const { val, next, lastPicked } = pickItem(pronounsForGuild(g), g.guildPronounsSeqIdx ?? 0, settings.store.serverPronounsRandomize, g.guildPronounsLastVal);
    g.guildPronounsSeqIdx = next; g.guildPronounsLastVal = lastPicked;
    return val;
}
const guildPronounsLoop = guildLoop(guildPronounsTimers, async g => {
    if (!S.pluginActive || !settings.store.serverPronounsEnabled || voiceAway(g)) return 0;
    const pr = nextPronoun(g);
    if (pr === null) return 0;
    if (pr) await applyGuildPronoun(g.id, pr);
    return settings.store.globalSync || !settings.store.serverPronounsEnabled ? 0 : getMs(settings.store.serverPronounsIntervalSeconds);
});
export const scheduleGuildPronounsTick = guildPronounsLoop.schedule;
export const stopGuildPronouns = guildPronounsLoop.stop;
export const stopAllGuildPronouns = guildPronounsLoop.stopAll;
const tickAllGuildPronouns = guildPass(() => settings.store.serverPronounsEnabled, nextPronoun, applyGuildPronoun);
export function startGuildPronouns(g: GuildEntry) {
    if (!guildPronounsTimers.has(g.id) && !settings.store.globalSync && g.guildPronounsEnabled && settings.store.serverPronounsEnabled && pronounsForGuild(g).length > 0)
        scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds) + Math.floor(Math.random() * 8000));
}
export function parseLegacyStatuses(raw: string): StatusEntry[] {
    return parseList(raw).map(line => {
        const cm = line.match(CUSTOM_EMOJI_RE);
        if (cm) return { emojiName: cm[1], emojiId: cm[2], text: line.slice(cm[0].length).trim() };
        const um = line.match(UNICODE_EMOJI_RE);
        if (um) return { emojiName: um[1], emojiId: null, text: line.slice(um[0].length).trim() };
        return { emojiName: null, emojiId: null, text: line };
    });
}
export function parseDiscordEmoji(input: string): Pick<StatusEntry, "text" | "emojiName" | "emojiId" | "animated"> {
    const dm = input.replace(/^\\/, "").match(DISCORD_EMOJI_RE);
    if (dm) return { text: input.replace(DISCORD_EMOJI_RE, "").trim(), emojiName: dm[1], emojiId: dm[2], animated: input.includes("<a:") };
    const cm = input.match(CUSTOM_EMOJI_RE);
    if (cm) return { text: input.slice(cm[0].length).trim(), emojiName: cm[1], emojiId: cm[2], animated: false };
    const um = input.match(UNICODE_EMOJI_RE);
    if (um) return { text: input.slice(um[0].length).trim(), emojiName: um[1], emojiId: null, animated: false };
    return { text: input, emojiName: null, emojiId: null, animated: false };
}
function statusKey(e: StatusEntry): string { return `${e.emojiId ?? ""}|${e.emojiName ?? ""}|${e.text}`; }
async function resolveField(value: string): Promise<string> {
    const { out, err } = await resolvePreviewField(value);
    if (!err) return out;
    log("error", "[RS/eval]", out);
    return "";
}
export async function resolvePreviewField(value: string): Promise<{ out: string; err: boolean }> {
    if (!value.startsWith(RS_EVAL)) return { out: value, err: false };
    try {
        const _eval = globalThis.eval;
        const result = _eval(value.slice(RS_EVAL.length));
        return { out: String(result ?? ""), err: false };
    } catch (e: any) {
        return { out: e?.message ?? "eval error", err: true };
    }
}
async function resolveStatusEntry(entry: StatusEntry): Promise<StatusEntry> {
    const [text, emojiName] = await Promise.all([
        resolveField(entry.text ?? ""),
        entry.emojiName ? resolveField(entry.emojiName) : Promise.resolve(entry.emojiName),
    ]);
    return { ...entry, text, emojiName: emojiName as string | null };
}
const CustomStatusSetting = getUserSettingLazy<{ text: string; emojiId: string; emojiName: string; expiresAtMs: string; createdAtMs: string }>("status", "customStatus");
const PresenceSetting = getUserSettingLazy<string>("status", "status");
let statusSeq = 0;
export function applyStatus(entry: StatusEntry, retries = 3): Promise<void> {
    const seq = ++statusSeq;
    const run = S.statusApplyChain.then(() => seq === statusSeq ? applyStatusExec(entry, retries) : undefined);
    S.statusApplyChain = run.catch(() => {});
    return run;
}
function statusBlock(e: any, fallbackSec: number) {
    const ra = retryAfter(e, fallbackSec);
    S.statusBlockedUntil = Date.now() + ra * 1000 + 500;
    log("warn", `[RS/Status] 429 cooldown ${ra}s`);
}
async function applyStatusExec(entry: StatusEntry, retries: number): Promise<void> {
    if (!S.pluginActive || Date.now() < S.statusBlockedUntil) return;
    const clearMs = entry.clearAfter ?? 0;
    const expiresAtMs = clearMs > 0 ? String(Date.now() + clearMs) : "0";
    const expiresAtIso = clearMs > 0 ? new Date(Date.now() + clearMs).toISOString() : null;
    if (CustomStatusSetting) {
        try {
            await CustomStatusSetting.updateSetting({
                text: entry.text || "",
                emojiName: entry.emojiName ?? "",
                emojiId: entry.emojiId ?? "0",
                createdAtMs: Date.now().toString(),
                expiresAtMs,
            });
            if (entry.status && entry.status !== "auto" && PresenceSetting) await PresenceSetting.updateSetting(entry.status);
            log("log", `[RS/Status] -> "${entry.text}" [${entry.status ?? "auto"}]`);
            return;
        } catch (e: any) {
            if (errStatus(e) === 429) { statusBlock(e, 30); return; }
            log("warn", "[RS/Status] UserSetting fallback RestAPI:", e);
        }
    }
    for (let attempt = 0; attempt < retries; attempt++) {
        try {
            const body: any = {
                custom_status: {
                    text: entry.text || null,
                    emoji_name: entry.emojiName ?? null,
                    emoji_id: entry.emojiId ?? null,
                    expires_at: expiresAtIso,
                },
            };
            if (entry.status && entry.status !== "auto") body.status = entry.status;
            await RestAPI.patch({ url: "/users/@me/settings", body });
            log("log", `[RS/Status] -> "${entry.text}" [${entry.status ?? "auto"}]`);
            return;
        } catch (e: any) {
            if (errStatus(e) === 429) { statusBlock(e, 60); return; }
            log("error", `[RS/Status] attempt=${attempt + 1} err:`, e);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (!S.pluginActive) return;
            }
        }
    }
}
function getActiveStatusPool(): StatusEntry[] {
    const mode = settings.store.statusRunMode as "all" | "presets" | "none";
    if (mode === "none") return [];
    if (mode !== "presets") return S.statusEntries;
    try {
        const sel: string[] = JSON.parse(settings.store.statusSelectedPresets || "[]");
        if (!sel.length) return S.statusEntries;
        return S.statusEntries.filter(e => e.preset && sel.includes(e.preset));
    } catch { return S.statusEntries; }
}
export function isEvalEntry(e: StatusEntry): boolean {
    return !!(e.text?.startsWith(RS_EVAL) || e.emojiName?.startsWith(RS_EVAL));
}
function tickStatus() {
    if (!settings.store.statusEnabled) return;
    const pool = getActiveStatusPool();
    if (!pool.length) return;
    const { val: entry, next, lastPicked } = pickItem(pool, S.statusSeqIdx, settings.store.statusRandomize, pool.find(e => statusKey(e) === S.statusLastVal) ?? null);
    S.statusSeqIdx = next; S.statusLastVal = lastPicked ? statusKey(lastPicked) : null;
    if (entry) resolveStatusEntry(entry).then(resolved => applyStatus(resolved));
}
export const statusLoop = makeLoop("statusTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.statusEnabled,
    ms: () => getMs(settings.store.statusIntervalSeconds),
    tick: tickStatus,
});
function getActiveClanIds(): string[] {
    if (!settings.store.clanAutoDetect) return S.clanIds;
    const refreshMs = Math.max(10000, (parseFloat(settings.store.clanAutoDetectRefreshSeconds) || 180) * 1000);
    const now = Date.now();
    if (!S.cachedClanGuilds.length || now - S.lastClanFetch >= refreshMs) {
        const store = getGuildStore()?.getGuilds?.() ?? {};
        S.cachedClanGuilds = Object.values(store)
            .filter((g: any) => !!guildTag(g))
            .map((g: any) => g.id);
        S.lastClanFetch = now;
        log("log", `[RS/Clan] Auto-detect: ${S.cachedClanGuilds.length} clan-eligible guilds`);
    }
    return S.cachedClanGuilds;
}
export async function applyClan(id: string, retries = 4, signal?: AbortSignal): Promise<void> {
    const token = getToken(); if (!token) return;
    for (let attempt = 0; attempt < retries; attempt++) {
        if (signal?.aborted) return;
        try {
            const res = await fetch("https://discord.com/api/v9/users/@me/clan", {
                method: "PUT",
                headers: { "authorization": token, "content-type": "application/json", "x-discord-locale": "en-US", "x-discord-timezone": "UTC" },
                body: JSON.stringify({ identity_enabled: true, identity_guild_id: id }),
                signal,
            });
            if (signal?.aborted) return;
            if (res.ok) { log("log", `[RS/Clan] -> ${id} attempt=${attempt + 1}`); return; }
            if (res.status === 403 || res.status === 404) {
                clanRejected.add(id);
                log("warn", `[RS/Clan] ${res.status} for ${id} - guild has no clan tag / not eligible, skipping`);
                return;
            }
            if (res.status === 429) {
                const json = await res.json().catch(() => ({}));
                if (signal?.aborted) return;
                const ra = Math.max((json?.retry_after ?? 3), 1);
                await rsSleep(ra * 1000 + 300);
                if (signal?.aborted || !S.pluginActive) return;
                continue;
            }
            log("error", `[RS/Clan] HTTP ${res.status} attempt=${attempt + 1}`);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (signal?.aborted || !S.pluginActive) return;
            }
        } catch (e) {
            if (signal?.aborted) return;
            log("error", `[RS/Clan] attempt=${attempt + 1} err:`, e);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (signal?.aborted || !S.pluginActive) return;
            }
        }
    }
}
function tickClan() {
    if (!settings.store.clanEnabled || !S.pluginActive || S.isManualStop || S.wasInvisible) return;
    const list = getActiveClanIds().filter(id => !clanRejected.has(id)); if (!list.length) return;
    const { val: id, next, lastPicked } = pickItem(list, S.clanSeqIdx, settings.store.clanRandomize, S.clanLastVal);
    S.clanSeqIdx = next; S.clanLastVal = lastPicked;
    if (id) {
        if (S.clanAbortCtrl) S.clanAbortCtrl.abort();
        S.clanAbortCtrl = new AbortController();
        applyClan(id, 4, S.clanAbortCtrl.signal);
    }
}
export const clanLoop = makeLoop("clanTimer", {
    skip: () => !S.pluginActive || S.isManualStop || S.wasInvisible,
    enabled: () => settings.store.clanEnabled,
    ms: () => getMs(settings.store.clanIntervalSeconds),
    tick: tickClan,
    onStop: () => { S.clanAbortCtrl?.abort(); S.clanAbortCtrl = null; },
});
async function patchProfile(body: Record<string, string>) {
    try {
        await RestAPI.patch({ url: "/users/@me/profile", body });
        log("log", "[RS/Profile] ->", body);
    } catch (e: any) { log("error", "[RS/Profile]:", e); }
}
async function applyGlobalNick(displayName: string, retries = 3): Promise<void> {
    for (let attempt = 0; attempt < retries; attempt++) {
        if (!S.pluginActive) return;
        try {
            await RestAPI.patch({ url: "/users/@me", body: { global_name: displayName } });
            log("log", `[RS/GlobalNick] -> "${displayName}"`);
            return;
        } catch (e: any) {
            if (errStatus(e) === 429) {
                const ra = retryAfter(e, 300, 10);
                log("warn", `[RS/GlobalNick] 429 retry ${ra}s`);
                await rsSleep(ra * 1000 + 500);
                if (halted()) return;
                continue;
            }
            log("error", `[RS/GlobalNick] attempt=${attempt + 1}:`, e);
            if (attempt < retries - 1) {
                await rsSleep(2000);
                if (!S.pluginActive) return;
            }
        }
    }
}
async function applyGuildPronoun(guildId: string, pronouns: string): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            await RestAPI.patch({ url: `/users/@me/guilds/${guildId}/profile`, body: { pronouns } });
            log("log", `[RS/GuildPronouns] [${guildId}] -> "${pronouns}"`);
            return;
        } catch (e: any) {
            const st = errStatus(e);
            if (st === 429) {
                const ra = retryAfter(e, 5);
                log("warn", `[RS/GuildPronouns] 429 [${guildId}] retry ${ra}s`);
                await rsSleep(ra * 1000 + 300);
                if (halted()) return;
                continue;
            }
            if (st === 403 || st === 404) {
                log("warn", `[RS/GuildPronouns] [${guildId}] HTTP ${st} - server pronouns not supported for this server`);
                return;
            }
            log("error", "[RS/GuildPronouns]:", e);
            return;
        }
    }
}
function tickBio() {
    if (!settings.store.profileBioEnabled || !S.bioEntries.length) return;
    const { val, next, lastPicked } = pickItem(S.bioEntries, S.bioSeqIdx, settings.store.bioRandomize, S.bioLastVal);
    S.bioSeqIdx = next; S.bioLastVal = lastPicked;
    if (val) patchProfile({ bio: val });
}
export const bioLoop = makeLoop("bioTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.profileBioEnabled,
    ms: () => getMs(settings.store.bioIntervalSeconds),
    tick: tickBio,
});
function tickPronouns() {
    if (!settings.store.profilePronounsEnabled) return;
    const pList = parseList(S.pronounsList);
    if (!pList.length) return;
    const { val, next, lastPicked } = pickItem(pList, S.prSeqIdx, settings.store.pronounsRandomize, S.prLastVal);
    S.prSeqIdx = next; S.prLastVal = lastPicked;
    if (val) patchProfile({ pronouns: val });
}
export const pronounsLoop = makeLoop("pronounsTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.profilePronounsEnabled,
    ms: () => getMs(settings.store.pronounsIntervalSeconds),
    tick: tickPronouns,
});
function tickGlobalNick() {
    if (!settings.store.globalNickEnabled || !S.globalNickEntries.length) return;
    const now = Date.now();
    if (now - S.lastGlobalNickApply < GLOBAL_NICK_MIN_MS) return;
    S.lastGlobalNickApply = now;
    const { val, next, lastPicked } = pickItem(S.globalNickEntries, S.globalNickSeqIdx, settings.store.globalNickRandomize, S.globalNickLastVal);
    S.globalNickSeqIdx = next; S.globalNickLastVal = lastPicked;
    if (val) applyGlobalNick(val);
}
export const globalNickLoop = makeLoop("globalNickTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.globalNickEnabled,
    ms: () => Math.max(429000, getMs(settings.store.globalNickIntervalSeconds)),
    tick: tickGlobalNick,
});
export function globalTick() { tickStatus(); tickBio(); tickPronouns(); tickGlobalNick(); tickAllNicks(); tickAllGuildPronouns(); saveData(SAVE_TICK_MS); }
export const globalSyncLoop = makeLoop("globalSyncTimer", {
    skip: () => !S.pluginActive || !settings.store.globalSync,
    enabled: () => true,
    ms: () => getMs(settings.store.globalSyncSeconds),
    tick: globalTick,
    save: false,
});
