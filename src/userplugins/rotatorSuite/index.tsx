/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { Button } from "@components/Button";
import definePlugin from "@utils/types";
import { React } from "@webpack/common";
import { clearGlobalStop, rsBeforeUnload, saveCloseConfig, startAllRotators, startAvatarNitroWatcher, startConsoleCleaner, startInvisibleWatcher, startNetGuard, startNitroWatcher, stopAllRotators, stopAvatarNitroWatcher, stopConsoleCleaner, stopInvisibleWatcher, stopNetGuard, stopNitroWatcher } from "./engine";
import { arGetActive, arLoad, arStartRotator, bcrStartRotator } from "./media";
import { parseLegacyStatuses } from "./rotators";
import { settings } from "./settings";
import type { BcrStoreData, NickMode, StoreData } from "./shared";
import { BCR_SK, RS_CLOSE_SK, S, SK, cancelEmit, clanRejected, clearSleepTimers, domTagCache, flushSave, saveDataNow, setCloseConfig, syncGuildsFromDiscord, uiSubscribers } from "./shared";
import { RSHeaderButton, RSHeaderIcon, RSUserAreaButton, injectCSS, openPanel } from "./ui";

let startRun = 0;

export default definePlugin({
    name: "Rotator Suite",
    description: "All-in-one Discord identity rotator. Cycles status, clan, bio, global pronouns, display name, server nicknames, per-server pronouns, avatar, and banner color (26 modes, HSV picker, favorites). Master Sync, DataStore-persisted, drag-to-reorder, JSON import/export.",
    authors: [{ name: "zfrancesck1", id: 456195985404592149n }],
    tags: ["Appearance", "Customisation"],
    enabledByDefault: false,
    settings,
    dependencies: ["UserAreaAPI"],
    headerBarButton: {
        icon: RSHeaderIcon,
        render: RSHeaderButton,
        priority: 5
    },
    toolboxActions: {
        "Open Rotator Suite": openPanel,
    },
    settingsAboutComponent: () => (
        <div style={{ marginTop: 10 }}>
            <Button variant="primary" onClick={openPanel}>
                Open Rotator Suite Panel
            </Button>
            <div style={{ marginTop: 8, padding: "8px 12px", borderRadius: 8, background: "rgba(239,83,80,.08)", border: "1px solid rgba(239,83,80,.25)" }}>
                <span style={{ fontSize: 12, color: "#ef9a9a", fontWeight: 700 }}>⚠️ Note: </span>
                <span style={{ fontSize: 12, color: "#9e9e9e" }}>The panel may show stale or empty data if the plugin was just enabled. Reload Discord or toggle the plugin off/on if something looks wrong.</span>
            </div>
        </div>
    ),
    async start() {
        const run = ++startRun;
        injectCSS();
        S.cachedToken = null; S.cachedGuildStore = null; S.cachedClanGuilds = []; S.lastClanFetch = 0;
        S.pluginActive = true;
        window.addEventListener("beforeunload", rsBeforeUnload);
        if (settings.store.stopOnInvisible || settings.store.noStartInvisible) startInvisibleWatcher();
        const [data, bcrStored, closeStored] = await Promise.all([DataStore.get<Partial<StoreData>>(SK), DataStore.get<Partial<BcrStoreData>>(BCR_SK), DataStore.get(RS_CLOSE_SK), arLoad()]);
        if (run !== startRun) return;
        const stored = data ?? {};
        S.storeCreatedAt = stored.createdAt ?? new Date().toISOString();
        S.globalNicks = stored.globalNicks ?? [];
        S.guilds = (stored.guilds ?? []).map((g: any) => ({
            ...g,
            nickMode: g.nickMode ?? (g.useGlobal ? "global" : "custom") as NickMode,
            lastNickVal: null,
            guildPronouns: g.guildPronouns ?? [],
            guildPronounsEnabled: g.guildPronounsEnabled ?? false,
            guildPronounsSeqIdx: g.guildPronounsSeqIdx ?? 0,
            guildPronounsLastVal: g.guildPronounsLastVal ?? null,
            guildPronounsMode: g.guildPronounsMode ?? "custom" as NickMode,
            voiceActivated: g.voiceActivated ?? false,
            nickVoiceEnabled: g.nickVoiceEnabled ?? g.enabled,
            pronounsVoiceEnabled: g.pronounsVoiceEnabled ?? g.guildPronounsEnabled,
        }));
        S.bioEntries = stored.bioEntries ?? [];
        S.pronounsList = stored.pronounsList ?? "";
        if (Array.isArray(stored.statusEntries)) {
            S.statusEntries = stored.statusEntries;
        } else if (typeof stored.statuses === "string") {
            S.statusEntries = parseLegacyStatuses(stored.statuses);
        }
        S.statusPresets = Array.isArray(stored.statusPresets) ? stored.statusPresets : [];
        S.clanIds = stored.clanIds ?? [];
        S.clanServerNames = stored.clanServerNames ?? {};
        S.statusSeqIdx = stored.statusSeqIdx ?? 0;
        S.clanSeqIdx = stored.clanSeqIdx ?? 0;
        S.bioSeqIdx = stored.bioSeqIdx ?? 0;
        S.prSeqIdx = stored.prSeqIdx ?? 0;
        S.statusLastVal = stored.statusLastVal ?? null;
        S.clanLastVal = stored.clanLastVal ?? null;
        S.bioLastVal = stored.bioLastVal ?? null;
        S.prLastVal = stored.prLastVal ?? null;
        S.globalNickEntries = stored.globalNickEntries ?? [];
        S.globalNickSeqIdx = stored.globalNickSeqIdx ?? 0;
        S.globalNickLastVal = stored.globalNickLastVal ?? null;
        S.globalGuildPronouns = stored.globalGuildPronouns ?? [];
        syncGuildsFromDiscord();
        void saveDataNow();
        S.bcrFavorites = bcrStored?.favorites ?? [];
        S.bcrUsedFavs = bcrStored?.usedFavs ?? [];
        S.bcrCurrentColor = bcrStored?.currentColor ?? null;
        setCloseConfig(closeStored);
        saveCloseConfig();
        Vencord.Api.UserArea.addUserAreaButton("rotator-suite", () => <RSUserAreaButton />);
        if (settings.store.autoStart) startAllRotators();
        else if (!S.wasInvisible) {
            if (settings.store.avatarEnabled && arGetActive().length) arStartRotator(false);
            if (bcrStored?.wasRunning || settings.store.bannerEnabled) bcrStartRotator(false);
        }
        if (settings.store.bannerNitroCheck) startNitroWatcher();
        if (settings.store.avatarEnabled && settings.store.avatarNitroCheck) startAvatarNitroWatcher();
        startNetGuard();
        startConsoleCleaner();
    },
    stop() {
        startRun++;
        flushSave();
        cancelEmit();
        S.pluginActive = false;
        window.removeEventListener("beforeunload", rsBeforeUnload);
        S.statusBlockedUntil = 0;
        S.lastGlobalNickApply = 0;
        S.cachedToken = null; S.cachedGuildStore = null; S.cachedVoiceStateStore = null; S.cachedChannelStore = null;
        S.isManualStop = false; S.wasInvisible = false;
        domTagCache.clear();
        clanRejected.clear();
        clearGlobalStop();
        S.cachedPresenceStore = null;
        stopInvisibleWatcher();
        stopNitroWatcher();
        stopAvatarNitroWatcher();
        stopNetGuard();
        stopConsoleCleaner();
        stopAllRotators();
        clearSleepTimers();
        S.arAvatars = []; S.arSeqIndex = 0; S.arShuffleQueue = [];
        S.bcrFavorites = []; S.bcrUsedFavs = []; S.bcrRandomBatch = []; S.bcrSeqBatch = [];
        S.bcrCachedHue = null; S.bcrGradientState = null;
        S.bcrCurrentColor = null;
        Vencord.Api.UserArea.removeUserAreaButton("rotator-suite");
        document.getElementById("rs-css")?.remove();
        S.wxCache = null;
        delete (window as any).__rsWx;
        for (const fn of uiSubscribers) { try { fn(); } catch {} }
    },
});
