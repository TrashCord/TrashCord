/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { getUserSettingLazy } from "@api/UserSettings";
import { RestAPI } from "@webpack/common";
import { getMyVoiceGuildId } from "./engine";
import { getMs, guildTag, parseList, pickItem, settings } from "./settings";
import type { GuildEntry, NickMode, StatusEntry } from "./shared";
import { CUSTOM_EMOJI_RE, DISCORD_EMOJI_RE, GLOBAL_NICK_MIN_MS, RS_EVAL, S, UNICODE_EMOJI_RE, clanRejected, emit, getGuildStore, getToken, guildPronounsTimers, makeLoop, nickTimers, rsSleep, saveData } from "./shared";

export function nickModeOf(g: GuildEntry): NickMode { return g.nickMode ?? ((g as any).useGlobal ? "global" : "custom"); }
export function nicksForGuild(g: GuildEntry): string[] {
    const m = nickModeOf(g);
    if (m === "global") return S.globalNicks;
    if (m === "both") return [...new Set([...S.globalNicks, ...g.nicks])];
    return g.nicks.length ? g.nicks : S.globalNicks;
}
export async function applyNick(guildId: string, nick: string): Promise<number | null> {
    try {
        await RestAPI.patch({ url: `/guilds/${guildId}/members/@me`, body: { nick } });
        if (settings.store.enableLogs) console.log(`[RS/Nick] [${guildId}] -> "${nick}"`);
        return null;
    } catch (err: any) {
        const st = err?.status ?? err?.response?.status ?? 0;
        if (st === 429) {
            const ra = Math.max(parseFloat(err?.body?.retry_after ?? err?.retry_after ?? "5") || 5, 1);
            if (settings.store.enableLogs) console.warn(`[RS/Nick] 429 retry ${ra}s`);
            return ra;
        }
        if (settings.store.enableLogs) console.error("[RS/Nick] err:", err);
        return null;
    }
}
export function scheduleNickTick(g: GuildEntry, ms: number) {
    const id = setTimeout(async () => {
        if (nickTimers.get(g.id) !== id) return;
        nickTimers.delete(g.id);
        if (!S.pluginActive || !g.enabled || !settings.store.nickEnabled) return;
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            if (getMyVoiceGuildId() !== g.id) return;
        }
        const nks = nicksForGuild(g);
        if (!nks.length) return;
        if (g.seqIndex < 0 || g.seqIndex > nks.length * 2) g.seqIndex = 0;
        const { val: nick, next, lastPicked } = pickItem(nks, g.seqIndex, settings.store.nickRandomize, g.lastNickVal);
        g.seqIndex = next; g.lastNickVal = lastPicked;
        if (nick) {
            const retry = await applyNick(g.id, nick);
            if (!S.pluginActive || !g.enabled || nickTimers.has(g.id)) return;
            if (retry !== null) {
                scheduleNickTick(g, retry * 1000 + 429);
                return;
            }
        }
        saveData(1000);
        if (!settings.store.globalSync && S.pluginActive && g.enabled && settings.store.nickEnabled && !nickTimers.has(g.id))
            scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
    }, ms);
    nickTimers.set(g.id, id);
    emit();
}
export function startNickGuild(g: GuildEntry) {
    if (!nickTimers.has(g.id) && !settings.store.globalSync && settings.store.nickEnabled)
        scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds) + Math.floor(Math.random() * 8000));
}
export function stopNickGuild(id: string) { const t = nickTimers.get(id); if (t) { clearTimeout(t); nickTimers.delete(id); } emit(); }
export function stopAllNicks() { [...nickTimers.keys()].forEach(stopNickGuild); }
export async function tickAllNicks() {
    if (!settings.store.nickEnabled) return;
    const vcGuildId = (settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal)
        ? getMyVoiceGuildId() : null;
    for (const g of S.guilds.filter(x => x.enabled)) {
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            if (vcGuildId !== g.id) continue;
        }
        const nks = nicksForGuild(g);
        if (!nks.length) continue;
        if (g.seqIndex < 0 || g.seqIndex > nks.length * 2) g.seqIndex = 0;
        const { val: nick, next, lastPicked } = pickItem(nks, g.seqIndex, settings.store.nickRandomize, g.lastNickVal);
        g.seqIndex = next; g.lastNickVal = lastPicked;
        if (nick) { void applyNick(g.id, nick); await rsSleep(400); if (!S.pluginActive) return; }
    }
}
export function pronounsForGuild(g: GuildEntry): string[] {
    const m: NickMode = g.guildPronounsMode ?? "custom";
    if (m === "global") return S.globalGuildPronouns;
    if (m === "both") return [...new Set([...S.globalGuildPronouns, ...(g.guildPronouns ?? [])])];
    const local = g.guildPronouns ?? [];
    return local.length > 0 ? local : S.globalGuildPronouns;
}
export function scheduleGuildPronounsTick(g: GuildEntry, ms: number) {
    const tid = setTimeout(async () => {
        if (guildPronounsTimers.get(g.id) !== tid) return;
        guildPronounsTimers.delete(g.id);
        if (!S.pluginActive || !g.guildPronounsEnabled || !settings.store.serverPronounsEnabled) return;
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            if (getMyVoiceGuildId() !== g.id) return;
        }
        const pool = pronounsForGuild(g);
        if (!pool.length) return;
        const { val: pr, next, lastPicked } = pickItem(pool, g.guildPronounsSeqIdx ?? 0, settings.store.serverPronounsRandomize, g.guildPronounsLastVal);
        g.guildPronounsSeqIdx = next; g.guildPronounsLastVal = lastPicked;
        if (pr) await applyGuildPronoun(g.id, pr);
        saveData(1000);
        if (S.pluginActive && g.guildPronounsEnabled && settings.store.serverPronounsEnabled && !settings.store.globalSync && !guildPronounsTimers.has(g.id))
            scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds));
    }, ms) as ReturnType<typeof setTimeout>;
    guildPronounsTimers.set(g.id, tid);
    emit();
}
export function startGuildPronouns(g: GuildEntry) {
    if (!guildPronounsTimers.has(g.id) && !settings.store.globalSync && g.guildPronounsEnabled && settings.store.serverPronounsEnabled && pronounsForGuild(g).length > 0)
        scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds) + Math.floor(Math.random() * 8000));
}
export function stopGuildPronouns(id: string) { const t = guildPronounsTimers.get(id); if (t) { clearTimeout(t); guildPronounsTimers.delete(id); } emit(); }
export function stopAllGuildPronouns() { [...guildPronounsTimers.keys()].forEach(stopGuildPronouns); }
export async function tickAllGuildPronouns() {
    if (!settings.store.serverPronounsEnabled) return;
    const vcGuildId = (settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal)
        ? getMyVoiceGuildId() : null;
    for (const g of S.guilds.filter(x => x.guildPronounsEnabled && pronounsForGuild(x).length > 0)) {
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            if (vcGuildId !== g.id) continue;
        }
        const pool = pronounsForGuild(g);
        const { val: pr, next, lastPicked } = pickItem(pool, g.guildPronounsSeqIdx ?? 0, settings.store.serverPronounsRandomize, g.guildPronounsLastVal);
        g.guildPronounsSeqIdx = next; g.guildPronounsLastVal = lastPicked;
        if (pr) { void applyGuildPronoun(g.id, pr); await rsSleep(400); if (!S.pluginActive) return; }
    }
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
export function statusKey(e: StatusEntry): string { return `${e.emojiId ?? ""}|${e.emojiName ?? ""}|${e.text}`; }
export async function resolveField(value: string): Promise<string> {
    if (!value.startsWith(RS_EVAL)) return value;
    try {
        const _eval = globalThis.eval;
        const result = _eval(value.slice(RS_EVAL.length));
        return String(result ?? "");
    } catch (e: any) {
        if (settings.store.enableLogs) console.error("[RS/eval]", e?.message ?? e);
        return "";
    }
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
export async function resolveStatusEntry(entry: StatusEntry): Promise<StatusEntry> {
    const [text, emojiName] = await Promise.all([
        resolveField(entry.text ?? ""),
        entry.emojiName ? resolveField(entry.emojiName) : Promise.resolve(entry.emojiName),
    ]);
    return { ...entry, text, emojiName: emojiName as string | null };
}
export const CustomStatusSetting = getUserSettingLazy<{ text: string; emojiId: string; emojiName: string; expiresAtMs: string; createdAtMs: string }>("status", "customStatus");
export const PresenceSetting = getUserSettingLazy<string>("status", "status");
export function applyStatus(entry: StatusEntry, retries = 3): Promise<void> {
    const run = S.statusApplyChain.then(() => applyStatusExec(entry, retries));
    S.statusApplyChain = run.catch(() => {});
    return run;
}
export function statusBlock(e: any, fallbackSec: number) {
    const ra = Math.max(parseFloat(e?.body?.retry_after ?? e?.retry_after ?? String(fallbackSec)) || fallbackSec, 1);
    S.statusBlockedUntil = Date.now() + ra * 1000 + 500;
    if (settings.store.enableLogs) console.warn(`[RS/Status] 429 cooldown ${ra}s`);
}
export async function applyStatusExec(entry: StatusEntry, retries: number): Promise<void> {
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
            if (settings.store.enableLogs) console.log(`[RS/Status] -> "${entry.text}" [${entry.status ?? "auto"}]`);
            return;
        } catch (e: any) {
            const st = e?.status ?? e?.response?.status ?? 0;
            if (st === 429) { statusBlock(e, 30); return; }
            if (settings.store.enableLogs) console.warn("[RS/Status] UserSetting fallback RestAPI:", e);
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
            if (settings.store.enableLogs) console.log(`[RS/Status] -> "${entry.text}" [${entry.status ?? "auto"}]`);
            return;
        } catch (e: any) {
            const st = e?.status ?? e?.response?.status ?? 0;
            if (st === 429) { statusBlock(e, 60); return; }
            if (settings.store.enableLogs) console.error(`[RS/Status] attempt=${attempt + 1} err:`, e);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (!S.pluginActive) return;
            }
        }
    }
}
export function getActiveStatusPool(): StatusEntry[] {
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
    return !!(e.text?.startsWith("eval ") || e.emojiName?.startsWith("eval "));
}
export function tickStatus() {
    if (!settings.store.statusEnabled) return;
    const pool = getActiveStatusPool();
    if (!pool.length) return;
    if (pool.length === 1 && isEvalEntry(pool[0])) {
        resolveStatusEntry(pool[0]).then(resolved => applyStatus(resolved));
        return;
    }
    const { val: entry, next, lastPicked } = pickItem(pool, S.statusSeqIdx, settings.store.statusRandomize, pool.find(e => statusKey(e) === S.statusLastVal) ?? null);
    S.statusSeqIdx = next; S.statusLastVal = lastPicked ? statusKey(lastPicked) : null;
    if (entry) resolveStatusEntry(entry).then(resolved => applyStatus(resolved));
}
const statusLoop = makeLoop("statusTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.statusEnabled,
    ms: () => getMs(settings.store.statusIntervalSeconds),
    tick: tickStatus,
});
export const scheduleStatusLoop = statusLoop.schedule;
export const stopStatusTimer = statusLoop.stop;
export function getActiveClanIds(): string[] {
    if (!settings.store.clanAutoDetect) return S.clanIds;
    const refreshMs = Math.max(10000, (parseFloat(settings.store.clanAutoDetectRefreshSeconds) || 180) * 1000);
    const now = Date.now();
    if (!S.cachedClanGuilds.length || now - S.lastClanFetch >= refreshMs) {
        const store = getGuildStore()?.getGuilds?.() ?? {};
        S.cachedClanGuilds = Object.values(store)
            .filter((g: any) => !!guildTag(g))
            .map((g: any) => g.id);
        S.lastClanFetch = now;
        if (settings.store.enableLogs) console.log(`[RS/Clan] Auto-detect: ${S.cachedClanGuilds.length} clan-eligible guilds`);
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
            if (res.ok) { if (settings.store.enableLogs) console.log(`[RS/Clan] -> ${id} attempt=${attempt + 1}`); return; }
            if (res.status === 403 || res.status === 404) {
                clanRejected.add(id);
                if (settings.store.enableLogs) console.warn(`[RS/Clan] ${res.status} for ${id} - guild has no clan tag / not eligible, skipping`);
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
            if (settings.store.enableLogs) console.error(`[RS/Clan] HTTP ${res.status} attempt=${attempt + 1}`);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (signal?.aborted || !S.pluginActive) return;
            }
        } catch (e) {
            if (signal?.aborted) return;
            if (settings.store.enableLogs) console.error(`[RS/Clan] attempt=${attempt + 1} err:`, e);
            if (attempt < retries - 1) {
                await rsSleep(1500);
                if (signal?.aborted || !S.pluginActive) return;
            }
        }
    }
}
export function tickClan() {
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
const clanLoop = makeLoop("clanTimer", {
    skip: () => !S.pluginActive || S.isManualStop || S.wasInvisible,
    enabled: () => settings.store.clanEnabled,
    ms: () => getMs(settings.store.clanIntervalSeconds),
    tick: tickClan,
});
export const scheduleClanLoop = clanLoop.schedule;
export function stopClanTimer() {
    if (S.clanTimer) { clearTimeout(S.clanTimer); S.clanTimer = null; }
    if (S.clanAbortCtrl) { S.clanAbortCtrl.abort(); S.clanAbortCtrl = null; }
    emit();
}
export async function patchProfile(body: Record<string, string>) {
    try {
        await RestAPI.patch({ url: "/users/@me/profile", body });
        if (settings.store.enableLogs) console.log("[RS/Profile] ->", body);
    } catch (e: any) { if (settings.store.enableLogs) console.error("[RS/Profile]:", e); }
}
export async function applyGlobalNick(displayName: string, retries = 3): Promise<void> {
    for (let attempt = 0; attempt < retries; attempt++) {
        if (!S.pluginActive) return;
        try {
            await RestAPI.patch({ url: "/users/@me", body: { global_name: displayName } });
            if (settings.store.enableLogs) console.log(`[RS/GlobalNick] -> "${displayName}"`);
            return;
        } catch (e: any) {
            const st = e?.status ?? e?.response?.status ?? 0;
            if (st === 429) {
                const ra = Math.max(parseFloat(e?.body?.retry_after ?? e?.retry_after ?? "300") || 300, 10);
                if (settings.store.enableLogs) console.warn(`[RS/GlobalNick] 429 retry ${ra}s`);
                await rsSleep(ra * 1000 + 500);
                if (!S.pluginActive) return;
                continue;
            }
            if (settings.store.enableLogs) console.error(`[RS/GlobalNick] attempt=${attempt + 1}:`, e);
            if (attempt < retries - 1) {
                await rsSleep(2000);
                if (!S.pluginActive) return;
            }
        }
    }
}
export async function applyGuildPronoun(guildId: string, pronouns: string): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            await RestAPI.patch({ url: `/users/@me/guilds/${guildId}/profile`, body: { pronouns } });
            if (settings.store.enableLogs) console.log(`[RS/GuildPronouns] [${guildId}] -> "${pronouns}"`);
            return;
        } catch (e: any) {
            const st = e?.status ?? e?.response?.status ?? 0;
            if (st === 429) {
                const ra = Math.max(parseFloat(e?.body?.retry_after ?? e?.retry_after ?? "5") || 5, 1);
                if (settings.store.enableLogs) console.warn(`[RS/GuildPronouns] 429 [${guildId}] retry ${ra}s`);
                await rsSleep(ra * 1000 + 300);
                if (!S.pluginActive) return;
                continue;
            }
            if (st === 403 || st === 404) {
                if (settings.store.enableLogs) console.warn(`[RS/GuildPronouns] [${guildId}] HTTP ${st} - server pronouns not supported for this server`);
                return;
            }
            if (settings.store.enableLogs) console.error("[RS/GuildPronouns]:", e);
            return;
        }
    }
}
export function tickBio() {
    if (!settings.store.profileBioEnabled || !S.bioEntries.length) return;
    const { val, next, lastPicked } = pickItem(S.bioEntries, S.bioSeqIdx, settings.store.bioRandomize, S.bioLastVal);
    S.bioSeqIdx = next; S.bioLastVal = lastPicked;
    if (val) patchProfile({ bio: val });
}
const bioLoop = makeLoop("bioTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.profileBioEnabled,
    ms: () => getMs(settings.store.bioIntervalSeconds),
    tick: tickBio,
});
export const scheduleBioLoop = bioLoop.schedule;
export const stopBioTimer = bioLoop.stop;
export function tickPronouns() {
    if (!settings.store.profilePronounsEnabled) return;
    const pList = parseList(S.pronounsList);
    if (!pList.length) return;
    const { val, next, lastPicked } = pickItem(pList, S.prSeqIdx, settings.store.pronounsRandomize, S.prLastVal);
    S.prSeqIdx = next; S.prLastVal = lastPicked;
    if (val) patchProfile({ pronouns: val });
}
const pronounsLoop = makeLoop("pronounsTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.profilePronounsEnabled,
    ms: () => getMs(settings.store.pronounsIntervalSeconds),
    tick: tickPronouns,
});
export const schedulePronounsLoop = pronounsLoop.schedule;
export const stopPronounsTimer = pronounsLoop.stop;
export function tickGlobalNick() {
    if (!settings.store.globalNickEnabled || !S.globalNickEntries.length) return;
    const now = Date.now();
    if (now - S.lastGlobalNickApply < GLOBAL_NICK_MIN_MS) return;
    S.lastGlobalNickApply = now;
    const { val, next, lastPicked } = pickItem(S.globalNickEntries, S.globalNickSeqIdx, settings.store.globalNickRandomize, S.globalNickLastVal);
    S.globalNickSeqIdx = next; S.globalNickLastVal = lastPicked;
    if (val) applyGlobalNick(val);
}
const globalNickLoop = makeLoop("globalNickTimer", {
    skip: () => !S.pluginActive || settings.store.globalSync,
    enabled: () => settings.store.globalNickEnabled,
    ms: () => Math.max(429000, getMs(settings.store.globalNickIntervalSeconds)),
    tick: tickGlobalNick,
});
export const scheduleGlobalNickLoop = globalNickLoop.schedule;
export const stopGlobalNickTimer = globalNickLoop.stop;
export function globalTick() { tickStatus(); tickBio(); tickPronouns(); tickGlobalNick(); tickAllNicks(); tickAllGuildPronouns(); saveData(1000); }
const globalSyncLoop = makeLoop("globalSyncTimer", {
    skip: () => !S.pluginActive || !settings.store.globalSync,
    enabled: () => true,
    ms: () => getMs(settings.store.globalSyncSeconds),
    tick: globalTick,
    save: false,
});
export const scheduleGlobalLoop = globalSyncLoop.schedule;
export const stopGlobalTimer = globalSyncLoop.stop;
