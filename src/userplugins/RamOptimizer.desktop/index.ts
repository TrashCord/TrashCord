/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, sendBotMessage } from "@api/Commands";
import { definePluginSettings, migratePluginSetting, PlainSettings, Settings } from "@api/Settings";
import definePlugin, { OptionType, type PluginNative } from "@utils/types";
import { findStoreLazy } from "@webpack";
import * as Common from "@webpack/common";

import { getMemoryRecommendations } from "../ClientDiagnostics";
import type { MemorySnapshot, OptimizationResult } from "./native";

const Native = VencordNative.pluginHelpers.RamOptimizer as PluginNative<typeof import("./native")>;

interface ActivityStore {
    addChangeListener?(callback: () => void): void;
    removeChangeListener?(callback: () => void): void;
}

const rtcStore = (Common as any).RTCConnectionStore as (ActivityStore & { getState?(): string; }) | undefined;
const callStore = findStoreLazy("IncomingCallStore") as ActivityStore & { hasIncomingCalls?(): boolean; };
const streamStore = (Common as any).ApplicationStreamingStore as (ActivityStore & { getAllActiveStreams?(): unknown[]; }) | undefined;

const stores: ActivityStore[] = [rtcStore, callStore, streamStore].filter((s): s is ActivityStore => s != null);
const ignore = () => { };

let started = false;
let busy = false;

migratePluginSetting("RamOptimizer", "minimumTotalMemoryMb", "minimumMemoryMb");
migratePluginSetting("RamOptimizer", "imageAnimationPolicy", "limitAnimatedImages");
const previousImagePolicy: unknown = PlainSettings.plugins.RamOptimizer?.imageAnimationPolicy;
if (typeof previousImagePolicy === "boolean") {
    Settings.plugins.RamOptimizer.imageAnimationPolicy = previousImagePolicy ? "animateOnce" : "animate";
}

function hasRealtimeActivity() {
    try {
        const state = rtcStore?.getState?.();
        if (state !== undefined && state !== "DISCONNECTED") return true;
        if (callStore?.hasIncomingCalls?.()) return true;
        const streams = streamStore?.getAllActiveStreams?.();
        return streams !== undefined && streams.length !== 0;
    } catch {
        return false;
    }
}

function syncActivity() {
    const next = hasRealtimeActivity();
    if (next === busy) return;

    busy = next;
    Native.setBusy(next).catch(ignore);
}

function applySettings() {
    if (!started) return;

    const s = settings.store;
    Native.configure(
        s.imageAnimationPolicy ?? "animateOnce",
        s.disableSpellChecker,
        s.backgroundDelaySeconds,
        s.repeatCleanupMinutes,
        s.minimumTotalMemoryMb,
        s.minimumSystemFreePercent,
        busy
    ).catch(ignore);
}

function formatSnapshot(snapshot: MemorySnapshot) {
    const processes = snapshot.processes
        .slice(0, 8)
        .map(p => `• ${p.name} (${p.type}): ${p.memoryMb} MB`)
        .join("\n");

    const recommendations = getMemoryRecommendations(3);
    const pluginSignals = recommendations.length === 0
        ? "**Plugin signals:** Client Diagnostics has not observed meaningful heap growth yet."
        : `**Plugin signals:**\n${recommendations.map(plugin =>
            `• ${plugin.name}: ${(plugin.heapGrowthBytes / 1048576).toFixed(1)} MB observed heap growth`
        ).join("\n")}`;

    return [
        `**Discord:** ${snapshot.totalMb} MB total, ${snapshot.rendererMb} MB renderer.`,
        `**System:** ${snapshot.systemFreeMb} MB free of ${snapshot.systemTotalMb} MB (${snapshot.systemFreePercent}%).`,
        `**Largest processes:**\n${processes}`,
        pluginSignals
    ].join("\n");
}

function formatResult(result: OptimizationResult) {
    switch (result.status) {
        case "optimized":
            return `${result.aggressive ? "Aggressive" : "Adaptive"} memory cleanup completed.\n**Discord memory before and after:** ${result.beforeMb} MB → ${result.snapshot.totalMb} MB. Measurements may take time to reflect the cleanup.\n${formatSnapshot(result.snapshot)}`;
        case "belowThreshold":
            return `No cleanup was needed.\n${formatSnapshot(result.snapshot)}`;
        case "debuggerBusy":
            return `Memory cleanup was skipped because DevTools or another debugger is active.\n${formatSnapshot(result.snapshot)}`;
        case "audioActive":
            return `Memory cleanup was skipped because Discord is playing audio.\n${formatSnapshot(result.snapshot)}`;
        case "error":
            return result.error;
    }
}

const settings = definePluginSettings({
    backgroundDelaySeconds: {
        type: OptionType.SLIDER,
        description: "Wait before releasing unused memory after Discord is minimized or hidden.",
        markers: [15, 30, 60, 120, 300],
        default: 60,
        onChange: applySettings
    },
    repeatCleanupMinutes: {
        type: OptionType.SLIDER,
        description: "Check for memory pressure again while Discord stays in the background. 0 disables it.",
        markers: [0, 5, 15, 30, 60],
        default: 15,
        onChange: applySettings
    },
    minimumTotalMemoryMb: {
        type: OptionType.SLIDER,
        description: "Only clean up automatically when Discord exceeds this memory usage and system memory is low.",
        markers: [512, 768, 1024, 1536, 2048],
        default: 768,
        onChange: applySettings
    },
    minimumSystemFreePercent: {
        type: OptionType.SLIDER,
        description: "Only clean up automatically when free system memory falls to this percentage.",
        markers: [5, 10, 15, 20, 25],
        default: 15,
        onChange: applySettings
    },
    aggressiveCleanup: {
        type: OptionType.BOOLEAN,
        description: "Force V8 garbage collection during manual cleanup. This can briefly stutter Discord.",
        default: false
    },
    imageAnimationPolicy: {
        type: OptionType.SELECT,
        description: "Choose how newly loaded animated images play. Reload Discord to apply this to existing images.",
        options: [
            { label: "Play normally", value: "animate" },
            { label: "Play once", value: "animateOnce", default: true },
            { label: "Keep still", value: "noAnimation" }
        ] as const,
        onChange: applySettings
    },
    disableSpellChecker: {
        type: OptionType.BOOLEAN,
        description: "Disable Electron's spell checker to save some memory.",
        default: false,
        onChange: applySettings
    }
});

export default definePlugin({
    name: "RamOptimizer",
    description: "Adaptively reduces memory used by Discord's Electron processes while in the background.",
    authors: [{ name: "irritably", id: 928787166916640838n }, { name: "zFrxncesck1", id: 456195985404592149n }],
    tags: ["Utility", "Performance"],
    enabledByDefault: false,
    searchTerms: ["memory", "ram", "electron", "performance"],
    settings,
    commands: [
        {
            name: "optimize-ram",
            description: "Release unused Discord memory.",
            inputType: ApplicationCommandInputType.BUILT_IN,
            async execute(_, ctx) {
                if (hasRealtimeActivity()) {
                    sendBotMessage(ctx.channel.id, { content: "Memory cleanup was skipped because a call or stream is active." });
                    return;
                }

                const result = await Native.optimize(
                    settings.store.minimumTotalMemoryMb,
                    settings.store.minimumSystemFreePercent,
                    true,
                    settings.store.aggressiveCleanup
                );
                sendBotMessage(ctx.channel.id, { content: formatResult(result) });
            }
        },
        {
            name: "ram-status",
            description: "Show memory used by Discord's Electron processes.",
            inputType: ApplicationCommandInputType.BUILT_IN,
            async execute(_, ctx) {
                sendBotMessage(ctx.channel.id, { content: formatSnapshot(await Native.getMemorySnapshot()) });
            }
        }
    ],

    start() {
        started = true;
        busy = hasRealtimeActivity();
        for (const store of stores) store.addChangeListener?.(syncActivity);
        applySettings();
    },

    stop() {
        started = false;
        for (const store of stores) store.removeChangeListener?.(syncActivity);
        Native.restore().catch(ignore);
    }
});