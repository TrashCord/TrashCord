/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { makeLazy } from "@utils/lazy";
import { sleep } from "@utils/misc";
import { React, UserStore } from "@webpack/common";

import type { SentTrailMediaItem, SentTrailRecord } from "./types";

type Signal = (removed?: Set<string>) => void;

const STORAGE_PREFIX = "kamidere-send-trail:";
const CACHE_LIMIT = 200;
const RECOVERY_BATCH = 250;
const getLegacyStore = makeLazy(() => DataStore.createStore(IS_REPORTER ? "VencordDataReporter" : "VencordData", "VencordStore"));
const getStore = makeLazy(() => {
    const databaseName = IS_REPORTER ? "SendTrailDataReporter" : "SendTrailData";
    let store = DataStore.createStore(databaseName, "SendTrailStore");
    const retryStore: DataStore.UseStore = async (mode, callback) => {
        let opened = false;
        try {
            return await store(mode, objectStore => {
                opened = true;
                return callback(objectStore);
            });
        } catch (error) {
            if (!(error instanceof DOMException) || error.name !== "UnknownError") throw error;
            if (!opened) store = DataStore.createStore(databaseName, "SendTrailStore");
            await sleep(250);
            return store(mode, callback).catch((cause: unknown) => {
                throw new Error("Could not access the separate Send Trail history database after retrying.", { cause });
            });
        }
    };
    return retryStore;
});
const migrations = new Map<string, Promise<void>>();
const knownKeys = new Map<string, Set<string>>();
const loadingKeys = new Map<string, Promise<Set<string>>>();
const signals = new Set<Signal>();
const recordCache = new Map<string, SentTrailRecord>();
const pendingWrites = new Map<string, Promise<void>>();
let generation = 0;

function isLostFile(error: unknown) {
    return error instanceof DOMException && error.name === "NotReadableError" && error.message.includes("irrecoverable");
}

function sameMedia(left: SentTrailMediaItem, right: SentTrailMediaItem) {
    return left.source === right.source && left.kind === right.kind && left.url === right.url;
}

function getStorageKey(userId: string) {
    return `${STORAGE_PREFIX}${userId}`;
}

function getRecordKey(userId: string, channelId: string, messageId: string) {
    return `${STORAGE_PREFIX}${userId}:${channelId}:${messageId}`;
}

function getRecordRange(userId: string) {
    const prefix = `${STORAGE_PREFIX}${userId}:`;
    return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

function emit(removed?: Set<string>) {
    for (const signal of signals) signal(removed);
}

function remember(key: string, record: SentTrailRecord) {
    recordCache.delete(key);
    recordCache.set(key, record);
    if (recordCache.size > CACHE_LIMIT) recordCache.delete(recordCache.keys().next().value!);
}

function migrateRecords(userId: string) {
    let migration = migrations.get(userId);
    if (migration) return migration;

    migration = (async () => {
        const key = getStorageKey(userId);
        let lost = false;
        const current = await DataStore.get<SentTrailRecord[] | true>(key, getStore()).catch((error: unknown) => {
            if (!isLostFile(error)) throw error;
            lost = true;
            return undefined;
        });
        if (current === true) return;

        let unreadable = false;
        const records = Array.isArray(current) || lost ? current : await DataStore.get<SentTrailRecord[]>(key, getLegacyStore()).catch((error: unknown) => {
            if (!(error instanceof DOMException) || (error.name !== "UnknownError" && !isLostFile(error))) throw error;
            unreadable = true;
            return undefined;
        });

        await getStore()("readwrite", store => {
            if (Array.isArray(records)) for (const record of records)
                store.put(record, getRecordKey(userId, record.channelId, record.messageId));
            store.put(true, key);
            return DataStore.promisifyRequest(store.transaction);
        });

        if (unreadable || lost) {
            void showNotification({
                title: "Send Trail uses a separate archive",
                body: "The previous history could not be read and was left unchanged. New messages will be saved in a separate archive.",
            }).catch(() => { });
        }
    })().catch((error: unknown) => {
        migrations.delete(userId);
        throw error;
    });
    migrations.set(userId, migration);
    return migration;
}

function loadKeys(userId: string) {
    const known = knownKeys.get(userId);
    if (known) return Promise.resolve(known);

    let loading = loadingKeys.get(userId);
    if (loading) return loading;

    const run = generation;
    loading = migrateRecords(userId)
        .then(() => getStore()("readonly", store => DataStore.promisifyRequest(store.getAllKeys(getRecordRange(userId)) as IDBRequest<string[]>)))
        .then(keys => {
            const set = knownKeys.get(userId) ?? new Set<string>();
            for (const key of keys) set.add(key);
            if (run === generation) knownKeys.set(userId, set);
            return set;
        })
        .finally(() => {
            if (loadingKeys.get(userId) === loading) loadingKeys.delete(userId);
        });
    loadingKeys.set(userId, loading);
    return loading;
}

function track(key: string, promise: Promise<void>) {
    pendingWrites.set(key, promise);
    const clear = () => {
        if (pendingWrites.get(key) === promise) pendingWrites.delete(key);
    };
    promise.then(clear, clear);
    return promise;
}

function putRecord(key: string, record: SentTrailRecord) {
    return getStore()("readwrite", store => {
        store.put(record, key);
        return DataStore.promisifyRequest(store.transaction);
    });
}

function updateRecord(key: string, updater: (current: SentTrailRecord | undefined) => SentTrailRecord | undefined) {
    return getStore()("readwrite", store => new Promise<SentTrailRecord | undefined>((resolve, reject) => {
        let result: SentTrailRecord | undefined;
        const request = store.get(key);
        request.onsuccess = request.onerror = (event: Event) => {
            if (request.error) {
                if (!isLostFile(request.error)) return;
                event.preventDefault();
            }
            try {
                result = updater(request.error ? recordCache.get(key) : request.result);
                if (result) store.put(result, key);
            } catch (error) {
                store.transaction.abort();
                reject(error);
            }
        };
        DataStore.promisifyRequest(store.transaction).then(() => resolve(result), reject);
    }));
}

function deleteKeys(keys: string[]) {
    return getStore()("readwrite", store => {
        for (const key of keys) store.delete(key);
        return DataStore.promisifyRequest(store.transaction);
    });
}

export function hasSentTrailRecord(userId: string | null, channelId: string, messageId: string) {
    return !!userId && knownKeys.get(userId)?.has(getRecordKey(userId, channelId, messageId)) === true;
}

export function mayHaveSentTrailRecord(userId: string | null, channelId: string, messageId: string) {
    if (!userId) return false;
    const known = knownKeys.get(userId);
    const key = getRecordKey(userId, channelId, messageId);
    return !known || known.has(key) || pendingWrites.has(key);
}

export async function getSentTrailRecords(userId: string | null) {
    if (!userId) return [];
    const run = generation;
    await migrateRecords(userId);

    const range = getRecordRange(userId);
    const records = await getStore()("readonly", store => DataStore.promisifyRequest(store.getAll(range) as IDBRequest<SentTrailRecord[]>))
        .catch(async (error: unknown) => {
            if (!isLostFile(error)) throw error;
            const keys = await getStore()("readonly", store => DataStore.promisifyRequest(store.getAllKeys(range) as IDBRequest<string[]>));
            const recovered: SentTrailRecord[] = [];
            for (let offset = 0; offset < keys.length; offset += RECOVERY_BATCH) {
                const batch = await Promise.all(keys.slice(offset, offset + RECOVERY_BATCH).map(key =>
                    DataStore.get<SentTrailRecord>(key, getStore()).catch(() => recordCache.get(key))));
                for (const record of batch) if (record) recovered.push(record);
            }
            return recovered;
        });

    records.sort((left, right) => right.timestamp - left.timestamp);

    if (run === generation) {
        const set = knownKeys.get(userId) ?? new Set<string>();
        for (const record of records) set.add(getRecordKey(userId, record.channelId, record.messageId));
        knownKeys.set(userId, set);
        for (let index = Math.min(records.length, CACHE_LIMIT) - 1; index >= 0; index--) {
            const record = records[index];
            remember(getRecordKey(userId, record.channelId, record.messageId), record);
        }
    }

    return records;
}

export function appendSentTrailRecord(record: SentTrailRecord) {
    const userId = UserStore.getCurrentUser()?.id;
    if (!userId) return Promise.resolve();
    const key = getRecordKey(userId, record.channelId, record.messageId);
    return track(key, writeRecord(userId, key, record));
}

async function writeRecord(userId: string, key: string, record: SentTrailRecord) {
    const run = generation;
    const keys = await loadKeys(userId);

    let next: SentTrailRecord | undefined = record;
    if (keys.has(key)) next = await updateRecord(key, current => current ? { ...current, ...record } : record);
    else await putRecord(key, record);

    if (!next || run !== generation) return;
    keys.add(key);
    remember(key, next);
    emit();
}

export async function mergeSentTrailRecordMedia(
    channelId: string,
    messageId: string,
    media: SentTrailMediaItem[],
    metadata?: Partial<Pick<SentTrailRecord, "guildId" | "jumpLink" | "channelNameSnapshot" | "guildNameSnapshot" | "recipientUserIds">>,
) {
    const userId = UserStore.getCurrentUser()?.id;
    if (!userId || media.length === 0) return;

    const key = getRecordKey(userId, channelId, messageId);
    await pendingWrites.get(key)?.catch(() => { });
    if (!(await loadKeys(userId)).has(key)) return;

    const cached = recordCache.get(key);
    if (cached && media.every(item => cached.media.some(existing => sameMedia(existing, item)))) return;

    const run = generation;
    const next = await updateRecord(key, current => {
        if (!current) return;

        let nextMedia = current.media;
        for (const item of media) {
            if (nextMedia.some(existing => sameMedia(existing, item))) continue;
            if (nextMedia === current.media) nextMedia = [...current.media];
            nextMedia.push(item);
        }

        const nextRecord: SentTrailRecord = {
            ...current,
            media: nextMedia,
            hasMedia: nextMedia.length > 0,
            guildId: metadata?.guildId ?? current.guildId,
            jumpLink: metadata?.jumpLink ?? current.jumpLink,
            channelNameSnapshot: metadata?.channelNameSnapshot ?? current.channelNameSnapshot,
            guildNameSnapshot: metadata?.guildNameSnapshot ?? current.guildNameSnapshot,
            recipientUserIds: metadata?.recipientUserIds ?? current.recipientUserIds,
        };

        if (
            nextRecord.hasMedia === current.hasMedia &&
            nextRecord.media === current.media &&
            nextRecord.jumpLink === current.jumpLink &&
            nextRecord.guildId === current.guildId &&
            nextRecord.channelNameSnapshot === current.channelNameSnapshot &&
            nextRecord.guildNameSnapshot === current.guildNameSnapshot &&
            (nextRecord.recipientUserIds?.join(",") ?? "") === (current.recipientUserIds?.join(",") ?? "")
        ) {
            remember(key, current);
            return;
        }

        return nextRecord;
    });

    if (next && run === generation) {
        remember(key, next);
        emit();
    }
}

export async function clearSentTrailRecords(userId: string | null) {
    if (!userId) return;
    await migrateRecords(userId);
    const range = getRecordRange(userId);
    await getStore()("readwrite", store => {
        store.delete(range);
        return DataStore.promisifyRequest(store.transaction);
    });
    knownKeys.get(userId)?.clear();
    for (const key of recordCache.keys()) if (range.includes(key)) recordCache.delete(key);
    emit();
}

export async function clearSentTrailRecordsWhere(userId: string | null, predicate: (record: SentTrailRecord) => boolean) {
    if (!userId) return;
    const keys = await loadKeys(userId);
    const removed = new Set<string>();
    await getStore()("readwrite", store => new Promise<void>((resolve, reject) => {
        const request = store.openCursor(getRecordRange(userId));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            const record = cursor.value as SentTrailRecord;
            if (predicate(record)) {
                cursor.delete();
                keys.delete(cursor.key as string);
                recordCache.delete(cursor.key as string);
                removed.add(`${record.channelId}:${record.messageId}`);
            }
            cursor.continue();
        };
        DataStore.promisifyRequest(store.transaction).then(() => resolve(), reject);
    }));
    if (removed.size) emit(removed);
}

export async function removeSentTrailRecords(userId: string | null, channelId: string, messageIds: Iterable<string>) {
    if (!userId) return;
    const ids = [...messageIds];
    await Promise.all(ids.map(id => pendingWrites.get(getRecordKey(userId, channelId, id))?.catch(() => { })));
    const keys = await loadKeys(userId);
    const targets: string[] = [];
    const removed = new Set<string>();
    for (const messageId of ids) {
        const key = getRecordKey(userId, channelId, messageId);
        if (!keys.has(key)) continue;
        targets.push(key);
        removed.add(`${channelId}:${messageId}`);
    }
    if (!targets.length) return;

    await deleteKeys(targets);
    for (const key of targets) {
        keys.delete(key);
        recordCache.delete(key);
    }
    emit(removed);
}

export function removeSentTrailRecord(userId: string | null, channelId: string, messageId: string) {
    return removeSentTrailRecords(userId, channelId, [messageId]);
}

export function stopStore() {
    generation++;
    recordCache.clear();
    pendingWrites.clear();
    knownKeys.clear();
    loadingKeys.clear();
    migrations.clear();
}

export function useSentTrailRecords(userId: string | null) {
    const [records, setRecords] = React.useState<SentTrailRecord[]>([]);
    const [pending, setPending] = React.useState(() => !!userId);

    React.useEffect(() => {
        let alive = true;
        let loading = false;
        let dirty = false;

        const load = () => {
            if (loading) {
                dirty = true;
                return;
            }
            loading = true;
            dirty = false;
            getSentTrailRecords(userId).then(next => {
                if (!alive) return;
                setRecords(next);
                setPending(false);
            }, () => {
                if (alive) setPending(false);
            }).finally(() => {
                loading = false;
                if (alive && dirty) load();
            });
        };

        const signal: Signal = removed => {
            if (removed) setRecords(current => current.filter(record => !removed.has(`${record.channelId}:${record.messageId}`)));
            else load();
        };

        setRecords([]);
        setPending(!!userId);
        signals.add(signal);
        load();

        return () => {
            alive = false;
            signals.delete(signal);
        };
    }, [userId]);

    return [records, pending] as const;
}
