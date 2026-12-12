/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalRoot, ModalSize, openModal } from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy } from "@webpack";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Text } from "@components/Text";
import {
    Constants,
    FluxDispatcher,
    GuildStore,
    React,
    RestAPI,
    TextInput,
    UserStore,
    showToast,
} from "@webpack/common";

interface Attachment { url: string; proxy_url?: string; }
interface Mention    { id: string; }
interface Embed { type?: string; url?: string; }
interface Message {
    id: string;
    channel_id: string;
    author?: { id: string };
    content?: string;
    attachments?: Attachment[];
    mentions?: Mention[];
    mention_everyone?: boolean;
    embeds?: Embed[];
}
interface SearchHit {
    id: string;
    channel_id: string;
    author?: { id: string };
    attachments?: Attachment[];
    content?: string;
    mentions?: Mention[];
    mention_everyone?: boolean;
}
interface LinkInfo { any: boolean; hit: boolean; }
interface ChanRing { ring: Float64Array; head: number; count: number; last: number; }

const GuildChannelStore    = findByPropsLazy("getChannels", "getDefaultChannel");
const PrivateChannelsStore = findByPropsLazy("getSortedPrivateChannels");

const DEF_BLACKLIST = "u.to";
const DEF_WHITELIST = "discord.com,discord.gg,media.discordapp.net,tenor.com,giphy.com,store.steampowered.com,google.com,youtube.com,spotify.com,open.spotify.com";

const CHAN_BUF_MAX     = 30;
const PURGE_WINDOW     = 60_000;
const BLOCK_TTL_MS     = 30_000;
const BLOCK_PRUNE_SIZE = 256;
const TRACK_LIMIT      = 128;
const RING_STALE_MS    = 300_000;
const SCAM_RETRY_MS    = 600_000;
const URL_RE           = /https?:\/\/[^\s<>()[\]|*]+/gi;
const TRAILING_RE      = /[._,;:!?'"~`]+$/;
const DOT_END_RE       = /\.$/;
const EVERYONE_RE      = /(?:^|\s)@(?:everyone|here)\b/;
const NO_LINKS: LinkInfo = { any: false, hit: false };
const EMPTY_SET: Set<string> = new Set();

const settings = definePluginSettings({
    maxMessages: {
        type: OptionType.NUMBER,
        description: "Max suspicious messages in the time window before rate-limit trigger",
        default: 10,
    },
    windowMs: {
        type: OptionType.NUMBER,
        description: "Rolling window size (ms) for rate-limit trigger",
        default: 8000,
    },
    minMentions: {
        type: OptionType.NUMBER,
        description: "Min @mentions (excluding self, including @everyone/@here) to flag as spam",
        default: 10,
    },
    requireMentions: {
        type: OptionType.BOOLEAN,
        description: "Skip messages with zero effective mentions - requires mention+attachment/link in the SAME message",
        default: true,
    },
    requireAttachmentsOrLinks: {
        type: OptionType.BOOLEAN,
        description: "Require image attachment OR blacklisted link in the same message as the mentions to flag",
        default: true,
    },
    minAttachmentsPerMessage: {
        type: OptionType.NUMBER,
        description: "A message with this many attachments or more (default 3 = more than 2) is treated as spam-grade on its own, even with zero mentions - this is what lets image floods spread across many DMs/servers get caught, not just repeats in the same chat. Set to 0 to disable",
        default: 3,
    },
    channelCooldownHours: {
        type: OptionType.NUMBER,
        description: "Hours to ignore a channel after purge mode ends (0 = disabled)",
        default: 8,
    },
    autoDelete: {
        type: OptionType.BOOLEAN,
        description: "Auto-delete detected spam via API",
        default: true,
    },
    hideFromUI: {
        type: OptionType.BOOLEAN,
        description: "Instantly hide spam messages from the chat UI",
        default: true,
    },
    spamImageHashes: {
        type: OptionType.STRING,
        description: "Comma-separated attachment ID fragments or hash fragments to match CDN URLs - paste the numeric ID from a spam attachment's URL for a permanent match",
        default: "b859ab74,2a97e2fb,10aa26b3,ea80b33a",
    },
    blacklistDomains: {
        type: OptionType.STRING,
        description: "Domains always treated as spam links (used in live detection + purge scan)",
        default: DEF_BLACKLIST,
    },
    whitelistDomains: {
        type: OptionType.STRING,
        description: "Domains never treated as spam links (whitelist overrides blacklist)",
        default: DEF_WHITELIST,
    },
    autoCleanHistory: {
        type: OptionType.BOOLEAN,
        description: "When live detection triggers, also scan and delete matching messages already sent earlier in that channel",
        default: true,
    },
    autoCleanPages: {
        type: OptionType.NUMBER,
        description: "Max pages (x100 msgs) to check per channel during auto-cleanup - keep low on slow PCs",
        default: 2,
    },
    scamListEnabled: {
        type: OptionType.BOOLEAN,
        description: "Fetch the community Discord-AntiScam domain list and block links matching it (live + purge)",
        default: true,
        onChange: (enabled: boolean) => {
            if (enabled) {
                refreshScamList(true);
                return;
            }

            scamDomainSet = new Set();
            scamListNextAttempt = 0;
        },
    },
    scamListUrl: {
        type: OptionType.STRING,
        description: "URL of the scam-domain JSON list (array of domain strings)",
        default: "https://cdn.jsdelivr.net/gh/Discord-AntiScam/scam-links@main/list.json",
    },
    scamListRefreshHours: {
        type: OptionType.NUMBER,
        description: "Hours between re-downloads of the scam-domain list",
        default: 12,
    },
    globalMinChannels: {
        type: OptionType.NUMBER,
        description: "Distinct channels/DMs with suspicious content within the global window before treating it as account-wide compromise (catches spam spread thin across many DMs/servers)",
        default: 3,
    },
    globalWindowMs: {
        type: OptionType.NUMBER,
        description: "Rolling window (ms) for the cross-channel spread check",
        default: 15000,
    },
    deleteCooldownMs: {
        type: OptionType.NUMBER,
        description: "Delay between bulk-delete API calls (ms) - raise on slow PCs",
        default: 1200,
    },
    maxPagesPerChannel: {
        type: OptionType.NUMBER,
        description: "Max pages (x100 msgs) per channel during purge - more = thorough but slower",
        default: 10,
    },
});

const channelRings      = new Map<string, ChanRing>();
const channelBuf        = new Map<string, string[]>();
const channelPurge      = new Map<string, number>();
const channelCool       = new Map<string, number>();
const recentChannelHits = new Map<string, number>();
const blocked           = new Map<string, number>();
const sweepingChannels  = new Set<string>();

let epoch          = 0;
let cachedUid      = "";
let lastBlockPrune = 0;

let cachedBlStr: string | null = null;
let cachedWlStr: string | null = null;
let cachedBlSet: Set<string>   = EMPTY_SET;
let cachedWlSet: Set<string>   = EMPTY_SET;

let scamDomainSet: Set<string> = EMPTY_SET;
let scamListNextAttempt = 0;
let scamListAttemptUrl  = "";
let scamListFetching    = false;

let abortPurge    = false;
let purgeRunning  = false;
let purgeDeleted  = 0;
let purgeStatus   = "Ready.";
let purgeListeners: Array<(status: string, deleted: number, done: boolean) => void> = [];

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

function getUid(): string {
    if (!cachedUid) cachedUid = UserStore.getCurrentUser()?.id ?? "";
    return cachedUid;
}

function isPurging(cid: string): boolean {
    const t = channelPurge.get(cid);
    if (!t) return false;
    if (Date.now() < t) return true;
    channelPurge.delete(cid);
    return false;
}

function isCooled(cid: string): boolean {
    const t = channelCool.get(cid);
    if (!t) return false;
    if (Date.now() < t) return true;
    channelCool.delete(cid);
    return false;
}

function trimState(now: number): void {
    if (channelRings.size > TRACK_LIMIT) {
        const stale = Math.max(RING_STALE_MS, settings.store.windowMs * 2);
        for (const [cid, r] of channelRings) {
            if (now - r.last > stale) {
                channelRings.delete(cid);
                channelBuf.delete(cid);
            }
        }
    }

    if (channelCool.size > TRACK_LIMIT)
        for (const [cid, t] of channelCool) if (t <= now) channelCool.delete(cid);

    if (channelPurge.size > TRACK_LIMIT)
        for (const [cid, t] of channelPurge) if (t <= now) channelPurge.delete(cid);
}

function startPurge(cid: string): void {
    const now = Date.now();
    channelPurge.set(cid, now + PURGE_WINDOW);
    const h = settings.store.channelCooldownHours;
    if (h > 0) channelCool.set(cid, now + PURGE_WINDOW + h * 3_600_000);
    trimState(now);
}

function markGlobalHit(cid: string, now: number): number {
    recentChannelHits.set(cid, now);
    const windowMs = settings.store.globalWindowMs;
    let count = 0;
    for (const [c, t] of recentChannelHits) {
        if (now - t > windowMs) recentChannelHits.delete(c);
        else count++;
    }
    return count;
}

function bufferMsg(cid: string, id: string): void {
    let buf = channelBuf.get(cid);
    if (!buf) { buf = []; channelBuf.set(cid, buf); }
    buf.push(id);
    if (buf.length > CHAN_BUF_MAX) buf.shift();
}

function flushBuf(cid: string): string[] {
    const buf = channelBuf.get(cid) ?? [];
    channelBuf.delete(cid);
    return buf;
}

function pushTsChan(cid: string, now: number): void {
    let r = channelRings.get(cid);
    if (!r) {
        r = { ring: new Float64Array(64), head: 0, count: 0, last: now };
        channelRings.set(cid, r);
    }
    r.ring[r.head] = now;
    r.head = (r.head + 1) & 63;
    if (r.count < 64) r.count++;
    r.last = now;
}

function countRecentChan(cid: string, now: number, windowMs: number): number {
    const r = channelRings.get(cid);
    if (!r) return 0;
    let n = 0;
    for (let i = 0; i < r.count; i++) {
        if (now - r.ring[(r.head - 1 - i + 64) & 63] >= windowMs) break;
        n++;
    }
    return n;
}

function toArr<T>(x: any): T[] {
    if (!x) return [];
    if (Array.isArray(x)) return x;
    if (typeof x.toArray === "function") return x.toArray();
    if (typeof x[Symbol.iterator] === "function") return Array.from(x);
    return [];
}

function countMentions(mentions: unknown, everyone: boolean | undefined, content: string): number {
    const uid = getUid();
    let n = 0;
    for (const m of toArr<Mention>(mentions)) if (m.id !== uid) n++;
    return everyone || EVERYONE_RE.test(content) ? n + 1 : n;
}

function parseDomains(raw: string): Set<string> {
    const out = new Set<string>();
    for (const part of (raw ?? "").split(",")) {
        const d = part.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/^\*?\./, "");
        if (d) out.add(d);
    }
    return out;
}

function getBlSet(): Set<string> {
    const raw = settings.store.blacklistDomains ?? "";
    if (raw !== cachedBlStr) {
        cachedBlStr = raw;
        cachedBlSet = parseDomains(raw);
    }
    return cachedBlSet;
}

function getWlSet(): Set<string> {
    const raw = settings.store.whitelistDomains ?? "";
    if (raw !== cachedWlStr) {
        cachedWlStr = raw;
        cachedWlSet = parseDomains(raw);
    }
    return cachedWlSet;
}

function hostInSet(host: string, set: ReadonlySet<string>): boolean {
    if (!set.size) return false;
    if (set.has(host)) return true;
    let h = host;
    for (let i = h.indexOf("."); i !== -1; i = h.indexOf(".")) {
        h = h.slice(i + 1);
        if (h.indexOf(".") === -1) return false;
        if (set.has(h)) return true;
    }
    return false;
}

function getHost(url: string): string {
    try {
        return new URL(url.replace(TRAILING_RE, "")).hostname.replace(DOT_END_RE, "");
    } catch {
        return "";
    }
}

function scanLinks(content: string | undefined, bl?: Set<string>, wl?: Set<string>): LinkInfo {
    if (!content) return NO_LINKS;
    const urls = content.match(URL_RE);
    if (!urls) return NO_LINKS;

    const blSet = bl ?? getBlSet();
    const wlSet = wl ?? getWlSet();
    let any = false;
    let hit = false;

    for (const url of urls) {
        const host = getHost(url);
        if (!host) {
            any = true;
        } else {
            if (hostInSet(host, scamDomainSet)) hit = true;
            if (!hostInSet(host, wlSet)) {
                any = true;
                if (hostInSet(host, blSet)) hit = true;
            }
        }
        if (any && hit) break;
    }

    return { any, hit };
}

async function refreshScamList(force = false): Promise<void> {
    if (!settings.store.scamListEnabled || scamListFetching) return;

    const url = settings.store.scamListUrl;
    const now = Date.now();
    if (!force && url === scamListAttemptUrl && now < scamListNextAttempt) return;

    const ep = epoch;
    scamListFetching    = true;
    scamListAttemptUrl  = url;
    scamListNextAttempt = now + SCAM_RETRY_MS;

    try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (ep !== epoch || !Array.isArray(data) || !data.length) return;

        const next = new Set<string>();
        for (const d of data) {
            const s = String(d).trim().toLowerCase();
            if (s) next.add(s);
        }

        if (next.size) {
            scamDomainSet       = next;
            scamListNextAttempt = Date.now() + Math.max(1, settings.store.scamListRefreshHours) * 3_600_000;
        }
    } catch { }
    finally { scamListFetching = false; }
}

function dispatchDelete(channelId: string, id: string): void {
    FluxDispatcher.dispatch({ type: "MESSAGE_DELETE", channelId, id });
}

function block(id: string): void {
    const now = Date.now();
    if (blocked.size > BLOCK_PRUNE_SIZE && now - lastBlockPrune > 5000) {
        lastBlockPrune = now;
        for (const [k, exp] of blocked) if (exp <= now) blocked.delete(k);
    }
    blocked.set(id, now + BLOCK_TTL_MS);
}

function isBlocked(id: string): boolean {
    if (!blocked.size) return false;
    const exp = blocked.get(id);
    if (exp === undefined) return false;
    if (exp > Date.now()) return true;
    blocked.delete(id);
    return false;
}

async function deleteMessage(channelId: string, id: string, ep: number): Promise<boolean> {
    for (let i = 0; i < 4; i++) {
        if (ep !== epoch) return false;
        try {
            await RestAPI.del({ url: Constants.Endpoints.MESSAGE(channelId, id) });
            return true;
        } catch (e: any) {
            if (e?.status === 404) return true;
            if (e?.status === 429) await sleep(((e?.body?.retry_after ?? 1) * 1000) + 200);
            else return false;
        }
    }
    return false;
}

async function deleteBatch(cid: string, ids: string[], ep: number): Promise<void> {
    for (const id of ids) {
        if (ep !== epoch) return;
        await deleteMessage(cid, id, ep);
    }
}

async function getMessages(cid: string, before: string | undefined, ep: number): Promise<SearchHit[] | null> {
    const query: Record<string, string> = { limit: "100" };
    if (before) query.before = before;

    for (let i = 0; i < 3; i++) {
        if (ep !== epoch) return null;
        try {
            const res = await RestAPI.get({ url: `/channels/${cid}/messages`, query });
            return (res?.body ?? []) as SearchHit[];
        } catch (e: any) {
            if (e?.status === 429) await sleep(((e?.body?.retry_after ?? 1) * 1000) + 200);
            else return null;
        }
    }
    return null;
}

function blockIds(cid: string, ids: string[]): void {
    const hide = settings.store.hideFromUI;
    for (const id of ids) {
        block(id);
        if (hide) dispatchDelete(cid, id);
    }
    if (settings.store.autoDelete) deleteBatch(cid, ids, epoch);
}

function getSpamHashes(raw: string): string[] {
    const out: string[] = [];
    for (const s of (raw ?? "").split(",")) {
        const t = s.trim();
        if (t) out.push(t);
    }
    return out;
}

function urlHit(url: string, hashes: string[]): boolean {
    if (!url) return false;
    for (const h of hashes) if (url.includes(h)) return true;
    return false;
}

function hasSpamAttachment(atts: Attachment[], hashes: string[]): boolean {
    if (!hashes.length) return false;
    for (const a of atts) if (urlHit(a.url, hashes) || urlHit(a.proxy_url ?? "", hashes)) return true;
    return false;
}

function matchesSpam(m: SearchHit, hashes: string[], minAttach: number, bl: Set<string>, wl: Set<string>): boolean {
    const atts = toArr<Attachment>(m.attachments);
    if (minAttach > 0 && atts.length >= minAttach) return true;
    if (hasSpamAttachment(atts, hashes)) return true;

    const content = m.content ?? "";
    const links = scanLinks(content, bl, wl);
    if (links.hit) return true;
    if (!atts.length && !links.any) return false;

    return countMentions(m.mentions, m.mention_everyone, content) > 0;
}

async function autoSweepChannel(cid: string, excludeIds: string[]): Promise<void> {
    if (!settings.store.autoCleanHistory || !settings.store.autoDelete) return;
    if (sweepingChannels.has(cid) || !RestAPI?.get) return;
    sweepingChannels.add(cid);

    const ep        = epoch;
    const uid       = getUid();
    const hashes    = getSpamHashes(settings.store.spamImageHashes);
    const bl        = getBlSet();
    const wl        = getWlSet();
    const exclude   = new Set(excludeIds);
    const maxP      = Math.max(1, settings.store.autoCleanPages);
    const delay     = settings.store.deleteCooldownMs;
    const minAttach = settings.store.minAttachmentsPerMessage;

    try {
        let before: string | undefined;
        for (let page = 0; page < maxP; page++) {
            if (ep !== epoch) return;

            const msgs = await getMessages(cid, before, ep);
            if (!msgs || !msgs.length) break;
            before = msgs[msgs.length - 1].id;

            for (const m of msgs) {
                if (ep !== epoch) return;
                if (m.author?.id !== uid || exclude.has(m.id) || isBlocked(m.id)) continue;
                if (!matchesSpam(m, hashes, minAttach, bl, wl)) continue;

                block(m.id);
                dispatchDelete(cid, m.id);
                await deleteMessage(cid, m.id, ep);
                await sleep(delay);
            }

            if (msgs.length < 100) break;
        }
    } catch { }
    finally {
        sweepingChannels.delete(cid);
    }
}

function onMessage({ message: msg }: { message: Message }): void {
    if (!msg?.author || msg.author.id !== getUid()) return;

    refreshScamList();

    const cid     = msg.channel_id;
    const content = msg.content ?? "";
    const links   = scanLinks(content);

    if (links.hit) {
        blockIds(cid, [msg.id]);
        showToast({ text: "⚠️ Plugin: malicious/scam link removed.", variant: "critical" });
        autoSweepChannel(cid, [msg.id]);
        return;
    }

    const atts   = toArr<Attachment>(msg.attachments);
    const embeds = toArr<Embed>(msg.embeds);
    const hasFile = atts.length > 0 || embeds.length > 0;

    if (isPurging(cid)) {
        if (hasFile || links.any) {
            blockIds(cid, [msg.id]);
            showToast({ text: "⚠️ Plugin: purge mode active - message removed.", variant: "critical" });
        }
        return;
    }

    if (isCooled(cid)) return;

    let imageEmbeds = 0;
    for (const e of embeds) if (e.type === "image") imageEmbeds++;

    const minAttach  = settings.store.minAttachmentsPerMessage;
    const eff        = countMentions(msg.mentions, msg.mention_everyone, content);
    const hasSus     = links.any || hasFile;
    const manyImages = minAttach > 0 && atts.length + imageEmbeds >= minAttach;
    const now        = Date.now();

    if (manyImages || (hasSus && eff > 0)) {
        const distinctChannels = markGlobalHit(cid, now);
        if (distinctChannels >= settings.store.globalMinChannels) {
            blockIds(cid, [msg.id]);
            let swept = 0;
            for (const hitCid of recentChannelHits.keys()) {
                startPurge(hitCid);
                if (swept < 5) { autoSweepChannel(hitCid, [msg.id]); swept++; }
            }
            showToast({
                text: `⚠️ Plugin: spam detected across ${distinctChannels} channels/DMs at once - your account is very likely hacked. Run a malware scan (Malwarebytes & AdwCleaner), change your password now even with 2FA on, and check other accounts on this PC.`,
                variant: "critical"
            });
            return;
        }
    }

    if (settings.store.requireMentions && eff === 0 && !manyImages) return;
    if (settings.store.requireAttachmentsOrLinks && !hasSus) return;

    if (!channelBuf.get(cid)?.includes(msg.id)) {
        bufferMsg(cid, msg.id);
        pushTsChan(cid, now);
        trimState(now);
    }

    const meetsThreshold = eff >= settings.store.minMentions &&
        (!settings.store.requireAttachmentsOrLinks || hasSus);

    const meetsRateLimit = countRecentChan(cid, now, settings.store.windowMs) >= settings.store.maxMessages;

    if (meetsThreshold || meetsRateLimit) {
        const toDelete = flushBuf(cid);
        if (!toDelete.includes(msg.id)) toDelete.push(msg.id);
        blockIds(cid, toDelete);
        startPurge(cid);
        showToast({
            text: `⚠️ Plugin: blocked ${toDelete.length} spam message(s) - your account may be hacked. Run a malware scan (Malwarebytes and AdwCleaner), change your password now even with 2FA on, and check other accounts on this PC. This only blocks new spam, not messages sent before detection.`,
            variant: "critical"
        });
        autoSweepChannel(cid, toDelete);
    }
}

function notifyListeners(status: string, deleted: number, done: boolean): void {
    purgeStatus  = status;
    purgeDeleted = deleted;
    for (const fn of purgeListeners) fn(status, deleted, done);
}

async function purgeSpamMessages(
    hashesRaw: string,
    blacklistRaw: string,
    whitelistRaw: string,
    scanDMs: boolean,
    scanGuilds: boolean,
): Promise<void> {
    if (purgeRunning) return;

    const ep = epoch;
    const stopped = () => abortPurge || ep !== epoch;
    abortPurge   = false;
    purgeRunning = true;
    purgeDeleted = 0;

    const uid = getUid();
    if (!uid) {
        purgeRunning = false;
        notifyListeners("❌ Not logged in", 0, true);
        return;
    }

    let deleted = 0;
    let errors  = 0;

    try {
        await refreshScamList();

        const hashes    = getSpamHashes(hashesRaw);
        const bl        = parseDomains(blacklistRaw);
        const wl        = parseDomains(whitelistRaw);
        const delay     = settings.store.deleteCooldownMs;
        const maxP      = Math.max(1, settings.store.maxPagesPerChannel);
        const minAttach = settings.store.minAttachmentsPerMessage;
        const channelIds = new Set<string>();

        if (scanDMs) {
            try {
                for (const c of (PrivateChannelsStore.getSortedPrivateChannels() ?? []) as { id: string }[])
                    channelIds.add(c.id);
            } catch { }
        }

        if (scanGuilds) {
            try {
                for (const g of Object.values(GuildStore.getGuilds()) as { id: string }[]) {
                    try {
                        const chans = GuildChannelStore.getChannels(g.id);
                        const selectable = (chans?.SELECTABLE ?? []) as { channel: { id: string } }[];
                        for (const { channel } of selectable) channelIds.add(channel.id);
                    } catch { }
                }
            } catch { }
        }

        notifyListeners(`🔍 Scanning ${channelIds.size} channels…`, 0, false);

        for (const cid of channelIds) {
            if (stopped()) break;

            let before: string | undefined;
            for (let page = 0; page < maxP; page++) {
                if (stopped()) break;

                const msgs = await getMessages(cid, before, ep);
                if (!msgs) {
                    if (!stopped()) errors++;
                    break;
                }
                if (!msgs.length) break;
                before = msgs[msgs.length - 1].id;

                for (const m of msgs) {
                    if (stopped()) break;
                    if (m.author?.id !== uid || !matchesSpam(m, hashes, minAttach, bl, wl)) continue;

                    if (await deleteMessage(cid, m.id, ep)) {
                        deleted++;
                        dispatchDelete(cid, m.id);
                        notifyListeners(`🗑️ Deleted ${deleted} message(s)…`, deleted, false);
                    } else if (!stopped()) {
                        errors++;
                    }

                    await sleep(delay);
                }

                if (msgs.length < 100) break;
                await sleep(200);
            }
        }
    } catch {
        errors++;
    }

    if (ep !== epoch) return;

    purgeRunning = false;
    const finalMsg = abortPurge
        ? `🛑 Stopped - ${deleted} deleted.`
        : `✅ Finished - ${deleted} deleted, ${errors} error(s).`;

    notifyListeners(finalMsg, deleted, true);
    showToast({ text: finalMsg, variant: abortPurge ? "default" : "success" });
}

function Toggle({ checked, onChange, disabled }: {
    checked: boolean;
    onChange: (v: boolean) => void;
    disabled?: boolean;
}): JSX.Element {
    return (
        <div
            onClick={() => !disabled && onChange(!checked)}
            style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.5 : 1,
                userSelect: "none",
            }}
        >
            <div style={{
                width: 40,
                height: 22,
                borderRadius: 11,
                background: checked ? "var(--brand-experiment, #5865f2)" : "var(--background-modifier-accent, #4f545c)",
                position: "relative",
                flexShrink: 0,
            }}>
                <div style={{
                    position: "absolute",
                    top: 3,
                    left: checked ? 21 : 3,
                    width: 16,
                    height: 16,
                    borderRadius: "50%",
                    background: "#fff",
                }} />
            </div>
            <span style={{
                fontSize: 12,
                fontWeight: 700,
                color: checked ? "var(--brand-experiment, #5865f2)" : "var(--text-normal, #dcddde)",
                minWidth: 28,
            }}>
                {checked ? "ON" : "OFF"}
            </span>
        </div>
    );
}

function PurgeModal({ modalProps }: { modalProps: any; }): JSX.Element {
    const [status,    setStatus]    = React.useState<string>(purgeStatus);
    const [running,   setRunning]   = React.useState(purgeRunning);
    const [done,      setDone]      = React.useState(false);
    const [deleted,   setDeleted]   = React.useState(purgeDeleted);
    const [scanDMs,   setScanDMs]   = React.useState(true);
    const [scanG,     setScanG]     = React.useState(true);
    const [hashes,    setHashes]    = React.useState(settings.store.spamImageHashes);
    const [blacklist, setBlacklist] = React.useState(settings.store.blacklistDomains);
    const [whitelist, setWhitelist] = React.useState(settings.store.whitelistDomains);

    React.useEffect(() => {
        const listener = (s: string, d: number, isDone: boolean) => {
            setStatus(s);
            setDeleted(d);
            setRunning(!isDone);
            if (isDone) setDone(true);
        };
        purgeListeners.push(listener);
        return () => { purgeListeners = purgeListeners.filter(f => f !== listener); };
    }, []);

    function start() {
        if (purgeRunning) return;
        setDone(false);
        setDeleted(0);
        setStatus("Starting…");
        setRunning(true);
        purgeSpamMessages(hashes, blacklist, whitelist, scanDMs, scanG);
    }

    function stop() {
        abortPurge = true;
    }

    const row = (label: string, checked: boolean, set: (v: boolean) => void) => (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ color: "var(--text-normal, #dcddde)", fontSize: 14 }}>{label}</span>
            <Toggle checked={checked} onChange={set} disabled={running} />
        </div>
    );

    const statusColor  = done ? "#3ba55d" : running ? "#00b0f4" : "var(--text-normal, #dcddde)";
    const statusBorder = done ? "1px solid #3ba55d" : running ? "1px solid #00b0f4" : "1px solid var(--background-modifier-accent, #4f545c)";

    return (
        <ModalRoot {...modalProps} size={ModalSize.LARGE}>
            <ModalHeader separator>
                <Text size="xl" weight="semibold" style={{ flexGrow: 1, color: "var(--header-primary, #fff)" }}>
                    🧹 Purge Hack Spam Messages
                </Text>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent style={{ padding: "16px 16px 8px", overflowX: "hidden" }}>
                <div style={{
                    background: "rgba(250, 166, 26, 0.1)",
                    border: "1px solid #faa61a",
                    borderRadius: 6,
                    padding: "10px 12px",
                    marginBottom: 14,
                    fontSize: 13,
                    color: "var(--text-normal, #dcddde)",
                }}>
                    ⚠️ Experimental. This scan depends on internal Discord APIs that change over time and may miss
                    messages, especially older ones or messages in servers with many channels. Always double-check
                    important channels yourself after running it.
                </div>

                <section>
                    <Heading style={{ color: "var(--header-secondary, #b9bbbe)" }}>Image Hashes</Heading>
                    <Paragraph style={{ marginBottom: 6, color: "var(--text-normal, #dcddde)" }}>
                        Comma-separated hash fragments or attachment ID fragments matched against CDN URLs.
                        Paste the numeric ID from a spam attachment's URL for a match that won't expire.
                    </Paragraph>
                    <TextInput value={hashes} onChange={setHashes} placeholder="b859ab74,1548028513221615666,…" disabled={running} />
                </section>

                <Divider style={{ margin: "12px 0" }} />

                <section>
                    <Heading style={{ color: "var(--header-secondary, #b9bbbe)" }}>Blacklisted Domains</Heading>
                    <Paragraph style={{ marginBottom: 6, color: "var(--text-normal, #dcddde)" }}>
                        Links from these domains are flagged as spam during live detection and deleted in purge scans.
                        ⚙️ More settings enabled = better detection accuracy.
                    </Paragraph>
                    <TextInput value={blacklist} onChange={setBlacklist} placeholder="u.to,…" disabled={running} />
                </section>

                <Divider style={{ margin: "12px 0" }} />

                <section>
                    <Heading style={{ color: "var(--header-secondary, #b9bbbe)" }}>Whitelisted Domains</Heading>
                    <Paragraph style={{ marginBottom: 6, color: "var(--text-normal, #dcddde)" }}>
                        These domains are never treated as spam - whitelist always overrides blacklist.
                    </Paragraph>
                    <TextInput value={whitelist} onChange={setWhitelist} placeholder="discord.com,tenor.com,…" disabled={running} />
                </section>

                <Divider style={{ margin: "12px 0" }} />

                <section>
                    <Heading style={{ color: "var(--header-secondary, #b9bbbe)" }}>Scan Targets</Heading>
                    {row("Scan DMs", scanDMs, setScanDMs)}
                    {row("Scan Servers", scanG, setScanG)}
                </section>

                <Divider style={{ margin: "12px 0" }} />

                <section>
                    <Heading style={{ color: "var(--header-secondary, #b9bbbe)" }}>Status</Heading>
                    <div style={{
                        background: "var(--background-secondary-alt, #292b2f)",
                        borderRadius: 6,
                        padding: "10px 14px",
                        fontFamily: "var(--font-code, monospace)",
                        fontSize: 13,
                        fontWeight: done ? 600 : 400,
                        color: statusColor,
                        minHeight: 38,
                        border: statusBorder,
                    }}>
                        {status}
                    </div>
                    {(running || done) && (
                        <span style={{ display: "block", marginTop: 6, fontSize: 13, fontWeight: 600, color: "#3ba55d" }}>
                            Messages deleted: {deleted}
                        </span>
                    )}
                </section>
            </ModalContent>

            <ModalFooter style={{ display: "flex", gap: 8 }}>
                {running
                    ? <Button variant="dangerPrimary" onClick={stop}>🛑 Stop</Button>
                    : <Button
                        variant={done ? "positive" : "primary"}
                        onClick={start}
                        disabled={!hashes.trim() && !blacklist.trim()}
                      >
                        {done ? "✓ Done - Run Again" : "🗑️ Start Purge"}
                      </Button>
                }
                <Button variant="none" onClick={modalProps.onClose}>
                    {running ? "Close (scan continues in background)" : "Close"}
                </Button>
            </ModalFooter>
        </ModalRoot>
    );
}

export default definePlugin({
    name: "AntiHackSpam",
    description: "Blocks & deletes spam from hacked account (image floods + mass mentions). Includes bulk-purge tool.",
    authors: [{ name: "zfrxncesck1", id: 456195985404592149n }],
    tags: ["Chat", "Privacy", "Utility"],
    enabledByDefault: false,
    settings,

    settingsAboutComponent() {
        return (
            <div style={{ marginTop: 8 }}>
                <Paragraph style={{ marginBottom: 10, color: "var(--text-normal, #dcddde)" }}>
                    ⚙️ Default behavior: a message is flagged when it has 3+ attachments (configurable via
                    <b> Min Attachments</b>) OR a mention + attachment/link together, AND the same pattern repeats
                    across multiple different chats within a short window (<b>Global Min Channels</b>/<b>Global Window</b>) -
                    this is what catches spam spread thin across many DMs/servers, not just repeats in one chat.
                    Everything is adjustable in the settings below.
                </Paragraph>
                <Button
                    variant="primary"
                    onClick={() => openModal(props => <PurgeModal modalProps={props} />)}
                >
                    🧹 Open Purge Tool
                </Button>
                <Paragraph style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted, #72767d)" }}>
                    ⚠️ Purge Tool is experimental and may not catch every old message.
                </Paragraph>
            </div>
        );
    },

    patches: [
        {
            find: "renderSingleMessage",
            replacement: {
                match: /(\i\.renderSingleMessage\((\i)\))/,
                replace: "$self.shouldRender($2) ? $1 : null",
            },
        },
    ],

    toolboxActions: {
        "Purge Hack Spam"() {
            openModal(props => <PurgeModal modalProps={props} />);
        },
    },

    shouldRender(msg: Message): boolean {
        return !msg?.id || !isBlocked(msg.id);
    },

    start() {
        cachedUid = "";
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.subscribe("MESSAGE_UPDATE", onMessage);
        refreshScamList();
    },

    stop() {
        epoch++;
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.unsubscribe("MESSAGE_UPDATE", onMessage);
        channelRings.clear();
        channelBuf.clear();
        channelPurge.clear();
        channelCool.clear();
        recentChannelHits.clear();
        blocked.clear();
        sweepingChannels.clear();
        cachedUid = "";
        abortPurge = true;
        purgeRunning = false;
        purgeDeleted = 0;
        purgeStatus = "Ready.";
        purgeListeners = [];
        cachedBlStr = cachedWlStr = null;
        cachedBlSet = cachedWlSet = EMPTY_SET;
        scamDomainSet = EMPTY_SET;
        scamListNextAttempt = 0;
        scamListAttemptUrl = "";
        scamListFetching = false;
    },
});