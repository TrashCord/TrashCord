/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { app, BrowserWindow, type IpcMainInvokeEvent, type WebContents } from "electron";

export type ImageAnimationPolicy = "animate" | "animateOnce" | "noAnimation";

export interface ProcessMemory {
    name: string;
    type: string;
    memoryMb: number;
}

export interface MemorySnapshot {
    totalMb: number;
    rendererMb: number;
    systemFreeMb: number;
    systemTotalMb: number;
    systemFreePercent: number;
    processes: ProcessMemory[];
}

export type OptimizationResult =
    | { status: "optimized"; snapshot: MemorySnapshot; beforeMb: number; aggressive: boolean; }
    | { status: "belowThreshold"; snapshot: MemorySnapshot; }
    | { status: "debuggerBusy"; snapshot: MemorySnapshot; }
    | { status: "audioActive"; snapshot: MemorySnapshot; }
    | { status: "error"; error: string; };

interface RendererState {
    spellChecker: boolean;
    hidden: boolean;
    busy: boolean;
    delayMs: number;
    repeatMs: number;
    minimumTotalMemoryMb: number;
    minimumSystemFreePercent: number;
    timer: ReturnType<typeof setTimeout> | undefined;
    sync(): void;
    dispose(): void;
}

const CLEANUP_COOLDOWN_MS = 5 * 60_000;
const WINDOW_EVENTS = ["hide", "show", "minimize", "restore"];
const states = new Map<number, RendererState>();
const ignore = () => { };
let lastCleanupAt = 0;

function toMb(kilobytes: number) {
    return Math.round(kilobytes / 1024);
}

function inRange(value: unknown, min: number, max: number): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isPolicy(value: unknown): value is ImageAnimationPolicy {
    return value === "animate" || value === "animateOnce" || value === "noAnimation";
}

function createMemorySnapshot(sender: WebContents): MemorySnapshot {
    const rendererPid = sender.getOSProcessId();
    const system = process.getSystemMemoryInfo();
    const processes = app.getAppMetrics().map(metric => ({
        name: metric.name ?? metric.serviceName ?? metric.type,
        type: metric.pid === rendererPid ? "Renderer" : metric.type,
        memoryMb: toMb(metric.memory.privateBytes ?? metric.memory.workingSetSize)
    })).sort((a, b) => b.memoryMb - a.memoryMb);

    let totalMb = 0;
    let rendererMb = 0;
    for (const p of processes) {
        totalMb += p.memoryMb;
        if (rendererMb === 0 && p.type === "Renderer") rendererMb = p.memoryMb;
    }

    return {
        totalMb,
        rendererMb,
        systemFreeMb: toMb(system.free),
        systemTotalMb: toMb(system.total),
        systemFreePercent: Math.round(system.free / system.total * 1000) / 10,
        processes
    };
}

async function runOptimization(
    sender: WebContents,
    minimumTotalMemoryMb: number,
    minimumSystemFreePercent: number,
    force: boolean,
    aggressive: boolean
): Promise<OptimizationResult> {
    if (!inRange(minimumTotalMemoryMb, 0, 65_536)) return { status: "error", error: "The Discord memory threshold is invalid." };
    if (!inRange(minimumSystemFreePercent, 0, 100)) return { status: "error", error: "The system memory threshold is invalid." };
    if (typeof force !== "boolean" || typeof aggressive !== "boolean" || sender.isDestroyed()) {
        return { status: "error", error: "The Discord renderer is not available." };
    }

    const chromeDebugger = sender.debugger;
    let attachedByPlugin = false;

    try {
        const snapshot = createMemorySnapshot(sender);
        if (!force && (snapshot.systemFreePercent > minimumSystemFreePercent || snapshot.totalMb < minimumTotalMemoryMb)) {
            return { status: "belowThreshold", snapshot };
        }
        if (sender.isCurrentlyAudible()) return { status: "audioActive", snapshot };
        if (sender.isDevToolsOpened() || chromeDebugger.isAttached()) return { status: "debuggerBusy", snapshot };

        const heavy = force && aggressive;
        chromeDebugger.attach();
        attachedByPlugin = true;
        await chromeDebugger.sendCommand("Memory.simulatePressureNotification", { level: heavy ? "critical" : "moderate" });
        if (heavy && !sender.isCurrentlyAudible()) await chromeDebugger.sendCommand("HeapProfiler.collectGarbage");
        lastCleanupAt = Date.now();
        return { status: "optimized", snapshot: createMemorySnapshot(sender), beforeMb: snapshot.totalMb, aggressive: heavy };
    } catch {
        return { status: "error", error: "Chromium could not release unused memory." };
    } finally {
        if (attachedByPlugin && !sender.isDestroyed() && chromeDebugger.isAttached()) chromeDebugger.detach();
    }
}

function clearTimer(state: RendererState) {
    if (state.timer === undefined) return;
    clearTimeout(state.timer);
    state.timer = undefined;
}

function schedule(sender: WebContents, state: RendererState, delayMs = state.delayMs) {
    clearTimer(state);
    if (!state.hidden || state.busy) return;

    state.timer = setTimeout(() => {
        state.timer = undefined;
        if (!state.hidden || state.busy || sender.isDestroyed()) return;
        runOptimization(sender, state.minimumTotalMemoryMb, state.minimumSystemFreePercent, false, false).catch(ignore).finally(() => {
            if (state.repeatMs !== 0 && state.timer === undefined && states.get(sender.id) === state) schedule(sender, state, state.repeatMs);
        });
    }, Math.max(delayMs, lastCleanupAt + CLEANUP_COOLDOWN_MS - Date.now()));
}

function getState(sender: WebContents) {
    const existing = states.get(sender.id);
    if (existing) return existing;

    const id = sender.id;
    const window = BrowserWindow.fromWebContents(sender);
    const windowEmitter: NodeJS.EventEmitter | null = window;
    const senderEmitter: NodeJS.EventEmitter = sender;

    const state: RendererState = {
        spellChecker: sender.session.isSpellCheckerEnabled(),
        hidden: false,
        busy: false,
        delayMs: 60_000,
        repeatMs: 0,
        minimumTotalMemoryMb: 768,
        minimumSystemFreePercent: 15,
        timer: undefined,
        sync() {
            state.hidden = window !== null && !window.isDestroyed() && (window.isMinimized() || !window.isVisible());
            schedule(sender, state);
        },
        dispose() {
            clearTimer(state);
            if (windowEmitter && window && !window.isDestroyed()) {
                for (const name of WINDOW_EVENTS) windowEmitter.removeListener(name, state.sync);
            }
            senderEmitter.removeListener("destroyed", state.dispose);
            states.delete(id);
        }
    };

    if (windowEmitter) for (const name of WINDOW_EVENTS) windowEmitter.on(name, state.sync);
    senderEmitter.once("destroyed", state.dispose);
    states.set(id, state);
    return state;
}

export function getMemorySnapshot(event: IpcMainInvokeEvent) {
    return createMemorySnapshot(event.sender);
}

export function configure(
    event: IpcMainInvokeEvent,
    imageAnimationPolicy: ImageAnimationPolicy,
    disableSpellChecker: boolean,
    backgroundDelaySeconds: number,
    repeatCleanupMinutes: number,
    minimumTotalMemoryMb: number,
    minimumSystemFreePercent: number,
    busy: boolean
) {
    const { sender } = event;
    if (!isPolicy(imageAnimationPolicy) || typeof disableSpellChecker !== "boolean" || typeof busy !== "boolean") return false;
    if (!inRange(backgroundDelaySeconds, 0, 3600) || !inRange(repeatCleanupMinutes, 0, 1440) || !inRange(minimumTotalMemoryMb, 0, 65_536) || !inRange(minimumSystemFreePercent, 0, 100)) return false;
    if (sender.isDestroyed()) return false;

    try {
        const state = getState(sender);
        state.delayMs = backgroundDelaySeconds * 1000;
        state.repeatMs = repeatCleanupMinutes * 60_000;
        state.minimumTotalMemoryMb = minimumTotalMemoryMb;
        state.minimumSystemFreePercent = minimumSystemFreePercent;
        state.busy = busy;
        sender.setImageAnimationPolicy(imageAnimationPolicy);
        sender.session.setSpellCheckerEnabled(disableSpellChecker ? false : state.spellChecker);
        state.sync();
        return true;
    } catch {
        return false;
    }
}

export function setBusy(event: IpcMainInvokeEvent, busy: boolean) {
    const state = states.get(event.sender.id);
    if (!state || typeof busy !== "boolean" || state.busy === busy) return false;

    state.busy = busy;
    schedule(event.sender, state);
    return true;
}

export function restore(event: IpcMainInvokeEvent) {
    const { sender } = event;
    const state = states.get(sender.id);
    if (!state) return false;

    state.dispose();
    if (sender.isDestroyed()) return false;

    try {
        sender.setImageAnimationPolicy("animate");
        sender.session.setSpellCheckerEnabled(state.spellChecker);
        return true;
    } catch {
        return false;
    }
}

export function optimize(
    event: IpcMainInvokeEvent,
    minimumTotalMemoryMb: number,
    minimumSystemFreePercent: number,
    force: boolean,
    aggressive: boolean
) {
    return runOptimization(event.sender, minimumTotalMemoryMb, minimumSystemFreePercent, force, aggressive);
}