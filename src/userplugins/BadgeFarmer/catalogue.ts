/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";
import { findStoreLazy } from "@webpack";
import { RestAPI } from "@webpack/common";

import type { DetectableApp } from "./farmer";

const DETECTABLE_URL = "https://discord.com/api/v10/applications/detectable";
const NEWEST_KEY = "BadgeFarmer_newest";
const CLAIMED_KEY = "BadgeFarmer_claimed";
const TIMEOUT_MS = 20_000;
const DISCORD_EPOCH = 1_420_070_400_000;

const GameStore: any = findStoreLazy("GameStore");

let promise: Promise<DetectableApp[]> | null = null;
let baseline: string | null = null;
let claimed = new Set<string>();
let dirty = false;

const newerThan = (a: string, b: string) => a.length === b.length ? a > b : a.length > b.length;

function merge(into: Map<string, DetectableApp>, raw: unknown): void {
    if (!Array.isArray(raw)) return;
    for (const app of raw) {
        const id = app?.id;
        if (typeof id !== "string" || !/^\d+$/.test(id) || !app.name || into.has(id)) continue;
        const executables: NonNullable<DetectableApp["executables"]> = [];
        for (const e of app.executables ?? []) {
            if (e?.os === "win32" && typeof e.name === "string") executables.push({ name: e.name, os: e.os, is_launcher: e.is_launcher });
        }
        if (executables.length > 0) into.set(id, { id, name: app.name, executables });
    }
}

async function fetchRemote(): Promise<unknown> {
    try {
        const { body } = await RestAPI.get({ url: "/applications/detectable" });
        if (Array.isArray(body) && body.length > 0) return body;
    } catch { }
    const response = await fetch(DETECTABLE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Discord returned ${response.status}`);
    return response.json();
}

async function build(): Promise<DetectableApp[]> {
    const found = new Map<string, DetectableApp>();
    let failure: unknown = null;

    try {
        merge(found, await fetchRemote());
    } catch (error) {
        failure = error;
    }
    try {
        merge(found, GameStore.games);
    } catch { }

    if (found.size === 0) throw failure ?? new Error("Empty game list");

    const apps = [...found.values()].sort((a, b) => (newerThan(a.id, b.id) ? -1 : 1));

    try {
        const [newest, saved] = await Promise.all([get<string>(NEWEST_KEY), get<string[]>(CLAIMED_KEY)]);
        baseline ??= newest ?? apps[0].id;
        claimed = new Set([...claimed, ...(saved ?? [])]);
        await set(NEWEST_KEY, apps[0].id);
    } catch { }

    return apps;
}

export function loadCatalogue(force = false): Promise<DetectableApp[]> {
    if (force) promise = null;
    promise ??= build().catch(error => {
        promise = null;
        throw error;
    });
    return promise;
}

export const addedAt = (id: string) => new Date(Number(BigInt(id) >> 22n) + DISCORD_EPOCH);

export const isNew = (id: string) => baseline != null && newerThan(id, baseline);

export const isClaimed = (id: string) => claimed.has(id);

export function markClaimed(id: string): void {
    if (claimed.has(id)) return;
    claimed.add(id);
    dirty = true;
}

export function saveClaimed(): void {
    if (!dirty) return;
    dirty = false;
    set(CLAIMED_KEY, [...claimed]).catch(() => { dirty = true; });
}

export function pickFresh(apps: DetectableApp[], count: number): DetectableApp[] {
    const fresh: DetectableApp[] = [];
    const used: DetectableApp[] = [];
    for (const app of apps) {
        if (claimed.has(app.id)) used.push(app);
        else if (fresh.push(app) >= count) return fresh;
    }
    return fresh.concat(used.slice(0, count - fresh.length));
}
