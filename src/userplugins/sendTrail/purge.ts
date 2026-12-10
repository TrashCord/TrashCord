/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const listeners = new Set<() => void>();
let runningSince: number | null = null;

function emit() {
    for (const listener of listeners) listener();
}

export function subscribePurge(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getPurgeStartedAt() {
    return runningSince;
}

export function startPurge(startedAt: number) {
    runningSince = startedAt;
    emit();
}

export function endPurge(startedAt?: number) {
    if (runningSince === null || (startedAt !== undefined && runningSince !== startedAt)) return;
    runningSince = null;
    emit();
}
