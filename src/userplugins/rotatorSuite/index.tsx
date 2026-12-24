/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DataStore } from "@api/index";
import { Button } from "@components/Button";
import { openModal } from "@utils/modal";
import definePlugin from "@utils/types";
import { React } from "@webpack/common";
import { rsBeforeUnload, startAllRotators, startAvatarNitroWatcher, startConsoleCleaner, startInvisibleWatcher, startNetGuard, startNitroWatcher, stopAllRotators, stopAvatarNitroWatcher, stopConsoleCleaner, stopInvisibleWatcher, stopNetGuard, stopNitroWatcher, wxStop } from "./engine";
import { arGetActive, arLoad, arStartRotator, bcrStartRotator } from "./media";
import { parseLegacyStatuses } from "./rotators";
import { settings } from "./settings";
import type { BcrStoreData, NickMode, StoreData } from "./shared";
import { BCR_SK, RS_CLOSE_LS, RS_CLOSE_SK, S, SK, cancelEmit, clanRejected, clearSleepTimers, domTagCache, flushSave, saveDataNow, syncGuildsFromDiscord, uiSubscribers } from "./shared";
import { RSHeaderButton, RSHeaderIcon, RSUserAreaButton, RotatorSuiteModal, injectCSS } from "./ui";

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
        "Open Rotator Suite"() {
            openModal(props => <RotatorSuiteModal modalProps={props} />);
        },
    },
    settingsAboutComponent: () => (
        <div style={{ marginTop: 10 }}>
            <Button variant="primary" onClick={() => openModal(props => <RotatorSuiteModal modalProps={props} />)}>
                Open Rotator Suite Panel
            </Button>
            <div style={{ marginTop: 8, padding: "8px 12px", borderRadius: 8, background: "rgba(239,83,80,.08)", border: "1px solid rgba(239,83,80,.25)" }}>
                <span style={{ fontSize: 12, color: "#ef9a9a", fontWeight: 700 }}>⚠️ Note: </span>
                <span style={{ fontSize: 12, color: "#9e9e9e" }}>The panel may show stale or empty data if the plugin was just enabled. Reload Discord or toggle the plugin off/on if something looks wrong.</span>
            </div>
        </div>
    ),
    async start() {
        injectCSS();
        S.cachedToken = null; S.cachedGuildStore = null; S.cachedClanGuilds = []; S.lastClanFetch = 0;
        S.statusLastVal = null; S.clanLastVal = null; S.bioLastVal = null; S.prLastVal = null;
        S.pluginActive = true;
        window.addEventListener("beforeunload", rsBeforeUnload);
        if (settings.store.stopOnInvisible || settings.store.noStartInvisible) startInvisibleWatcher();
        const defaults: StoreData = {
            createdAt: new Date().toISOString(), globalNicks: [], guilds: [], bioEntries: [],
            pronounsList: "", statusEntries: [], statusPresets: [],
            clanIds: [], statusSeqIdx: 0, clanSeqIdx: 0, bioSeqIdx: 0, prSeqIdx: 0,
            globalNickEntries: [], globalNickSeqIdx: 0,
            globalGuildPronouns: [],
        };
        const stored: StoreData = (await DataStore.get(SK)) ?? defaults;
        S.storeCreatedAt = stored.createdAt ?? defaults.createdAt;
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
        if (Array.isArray((stored as any).statusEntries)) {
            S.statusEntries = (stored as any).statusEntries;
        } else if (typeof (stored as any).statuses === "string") {
            S.statusEntries = parseLegacyStatuses((stored as any).statuses);
        }
        S.statusPresets = Array.isArray((stored as any).statusPresets) ? (stored as any).statusPresets : [];
        S.clanIds = stored.clanIds ?? [];
        S.clanServerNames = (stored as any).clanServerNames ?? {};
        S.statusSeqIdx = stored.statusSeqIdx ?? 0;
        S.clanSeqIdx = stored.clanSeqIdx ?? 0;
        S.bioSeqIdx = stored.bioSeqIdx ?? 0;
        S.prSeqIdx = stored.prSeqIdx ?? 0;
        S.statusLastVal = (stored as any).statusLastVal ?? null;
        S.clanLastVal = (stored as any).clanLastVal ?? null;
        S.bioLastVal = (stored as any).bioLastVal ?? null;
        S.prLastVal = (stored as any).prLastVal ?? null;
        S.globalNickEntries = (stored as any).globalNickEntries ?? [];
        S.globalNickSeqIdx = (stored as any).globalNickSeqIdx ?? 0;
        S.globalNickLastVal = (stored as any).globalNickLastVal ?? null;
        S.globalGuildPronouns = (stored as any).globalGuildPronouns ?? [];
        syncGuildsFromDiscord();
        await saveDataNow();
        await arLoad();
        if (settings.store.avatarEnabled && arGetActive().length && !S.wasInvisible) arStartRotator(false);
        const bcrStored: BcrStoreData = (await DataStore.get(BCR_SK)) ?? { favorites: [], usedFavs: [], wasRunning: false, currentColor: null };
        S.bcrFavorites = bcrStored.favorites ?? [];
        S.bcrUsedFavs = bcrStored.usedFavs ?? [];
        S.bcrCurrentColor = bcrStored.currentColor ?? null;
        if ((bcrStored.wasRunning || settings.store.bannerEnabled) && !S.wasInvisible) bcrStartRotator(false);
        const closeStored = (await DataStore.get(RS_CLOSE_SK)) ?? {};
        S.closeStatusEnabled = closeStored.closeStatusEnabled ?? false;
        S.closeStatusText = closeStored.closeStatusText ?? "";
        S.closeStatusEmoji = closeStored.closeStatusEmoji ?? "";
        S.closeStatusType = closeStored.closeStatusType ?? "auto";
        S.closeClanEnabled = closeStored.closeClanEnabled ?? false;
        S.closeClanId = closeStored.closeClanId ?? "";
        S.closeBannerEnabled = closeStored.closeBannerEnabled ?? false;
        S.closeBannerColor = closeStored.closeBannerColor ?? "#111214";
        try { localStorage.setItem(RS_CLOSE_LS, JSON.stringify({ closeStatusEnabled: S.closeStatusEnabled, closeStatusText: S.closeStatusText, closeStatusEmoji: S.closeStatusEmoji, closeStatusType: S.closeStatusType, closeClanEnabled: S.closeClanEnabled, closeClanId: S.closeClanId, closeBannerEnabled: S.closeBannerEnabled, closeBannerColor: S.closeBannerColor })); } catch {}
        Vencord.Api.UserArea.addUserAreaButton("rotator-suite", () => <RSUserAreaButton />);
        if (settings.store.autoStart) {
            startAllRotators();
        }
        if (settings.store.bannerNitroCheck) startNitroWatcher();
        if (settings.store.avatarEnabled && settings.store.avatarNitroCheck) startAvatarNitroWatcher();
        startNetGuard();
        startConsoleCleaner();
    },
    stop() {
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
        if (S.globalStopTimer) { clearTimeout(S.globalStopTimer); S.globalStopTimer = null; }
        S.globalStopEndTime = null; S.cachedPresenceStore = null;
        stopInvisibleWatcher();
        stopNitroWatcher();
        stopAvatarNitroWatcher();
        stopNetGuard();
        stopConsoleCleaner();
        stopAllRotators();
        clearSleepTimers();
        S.arAvatars = []; S.arSeqIndex = 0; S.arShuffleQueue = [];
        S.bcrFavorites = []; S.bcrUsedFavs = []; S.bcrRandomBatch = []; S.bcrSeqBatch = [];
        S.bcrCachedHue = null; S.bcrGradientState = null; S.bcrMonoBaseHue = null;
        S.bcrCurrentColor = null; S.bcrOnColorApplied = null;
        Vencord.Api.UserArea.removeUserAreaButton("rotator-suite");
        document.getElementById("rs-css")?.remove();
        wxStop();
        S.wxCache = null;
        delete (window as any).__rsWx;
        for (const fn of uiSubscribers) { try { fn(); } catch {} }
    },
});
