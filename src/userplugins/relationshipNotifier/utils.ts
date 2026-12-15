/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { NoticeColors, showNotice } from "@api/Notices";
import { showNotification } from "@api/Notifications";
import { getUniqueUsername, openUserProfile } from "@utils/discord";
import { ChannelType, RelationshipType } from "@vencord/discord-types/enums";
import { ChannelStore, GuildAvailabilityStore, GuildMemberStore, GuildStore, RelationshipStore, UserStore, UserUtils } from "@webpack/common";

import settings from "./settings";
import { SimpleGroupChannel, SimpleGuild } from "./types";

const SYNC_DELAY_MS = 1000;
const noop = () => { };

const guilds = new Map<string, SimpleGuild>();
const groups = new Map<string, SimpleGroupChannel>();
const friends = {
    friends: [] as string[],
    requests: [] as string[]
};

let guildsTimer: ReturnType<typeof setTimeout> | undefined;
let groupsTimer: ReturnType<typeof setTimeout> | undefined;
let friendsTimer: ReturnType<typeof setTimeout> | undefined;
let migrated = false;
let checking = false;
let checked = false;
let session = 0;

const guildsKey = () => `relationship-notifier-guilds-${UserStore.getCurrentUser().id}`;
const groupsKey = () => `relationship-notifier-groups-${UserStore.getCurrentUser().id}`;
const friendsKey = () => `relationship-notifier-friends-${UserStore.getCurrentUser().id}`;

async function runMigrations() {
    if (migrated) return;
    migrated = true;
    await DataStore.delMany(["relationship-notifier-guilds", "relationship-notifier-groups", "relationship-notifier-friends"]).catch(noop);
}

export function hasCheckedThisSession() {
    return checked;
}

export function scheduleGuildsSync() {
    if (guildsTimer) return;
    guildsTimer = setTimeout(() => {
        guildsTimer = undefined;
        syncGuilds().catch(noop);
    }, SYNC_DELAY_MS);
}

export function scheduleGroupsSync() {
    if (groupsTimer) return;
    groupsTimer = setTimeout(() => {
        groupsTimer = undefined;
        syncGroups().catch(noop);
    }, SYNC_DELAY_MS);
}

export function scheduleFriendsSync() {
    if (friendsTimer) return;
    friendsTimer = setTimeout(() => {
        friendsTimer = undefined;
        syncFriends().catch(noop);
    }, SYNC_DELAY_MS);
}

export function stopSync() {
    session++;

    if (guildsTimer) clearTimeout(guildsTimer);
    if (groupsTimer) clearTimeout(groupsTimer);
    if (friendsTimer) clearTimeout(friendsTimer);
    guildsTimer = groupsTimer = friendsTimer = undefined;

    guilds.clear();
    groups.clear();
    friends.friends = [];
    friends.requests = [];

    migrated = false;
    checking = false;
    checked = false;
}

export async function syncAndRunChecks() {
    if (checking) return;
    checking = true;
    const ep = session;

    try {
        await runMigrations();
        if (UserStore.getCurrentUser() == null || ep !== session) return;

        const [oldGuilds, oldGroups, oldFriends] = await DataStore.getMany([
            guildsKey(),
            groupsKey(),
            friendsKey()
        ]) as [Map<string, SimpleGuild> | undefined, Map<string, SimpleGroupChannel> | undefined, Record<"friends" | "requests", string[]> | undefined];

        await Promise.all([syncGuilds(), syncGroups(), syncFriends()]);
        if (ep !== session) return;
        checked = true;

        if (!settings.store.offlineRemovals) return;

        if (settings.store.groups && oldGroups?.size) {
            for (const [id, group] of oldGroups) {
                if (!groups.has(id))
                    notify(`You are no longer in the group ${group.name}.`, group.iconURL);
            }
        }

        if (settings.store.servers && oldGuilds?.size) {
            for (const [id, guild] of oldGuilds) {
                if (!guilds.has(id) && !GuildAvailabilityStore.isUnavailable(id))
                    notify(`You are no longer in the server ${guild.name}.`, guild.iconURL);
            }
        }

        if (settings.store.friends && oldFriends?.friends.length) {
            const currentFriends = new Set(friends.friends);

            for (const id of oldFriends.friends) {
                if (currentFriends.has(id)) continue;

                const user = await UserUtils.getUser(id).catch(() => void 0);
                if (ep !== session) return;
                if (user)
                    notify(
                        `You are no longer friends with ${getUniqueUsername(user)}.`,
                        user.getAvatarURL(undefined, undefined, false),
                        () => openUserProfile(user.id)
                    );
            }
        }

        if (settings.store.friendRequestCancels && oldFriends?.requests?.length) {
            const currentRequests = new Set(friends.requests);

            for (const id of oldFriends.requests) {
                if (
                    currentRequests.has(id) ||
                    [RelationshipType.FRIEND, RelationshipType.BLOCKED, RelationshipType.OUTGOING_REQUEST].includes(RelationshipStore.getRelationshipType(id))
                ) continue;

                const user = await UserUtils.getUser(id).catch(() => void 0);
                if (ep !== session) return;
                if (user)
                    notify(
                        `Friend request from ${getUniqueUsername(user)} has been revoked.`,
                        user.getAvatarURL(undefined, undefined, false),
                        () => openUserProfile(user.id)
                    );
            }
        }
    } catch { }
    finally {
        if (ep === session) checking = false;
    }
}

export function notify(text: string, icon?: string, onClick?: () => void) {
    if (settings.store.notices)
        showNotice({
            message: text,
            color: NoticeColors.WARNING
        });

    showNotification({
        title: "Relationship Notifier",
        body: text,
        icon,
        onClick
    });
}

export function getGuild(id: string) {
    return guilds.get(id);
}

export function deleteGuild(id: string) {
    guilds.delete(id);
    scheduleGuildsSync();
}

export async function syncGuilds() {
    guilds.clear();

    const me = UserStore.getCurrentUser().id;
    for (const [id, { name, icon }] of Object.entries(GuildStore.getGuilds())) {
        if (GuildMemberStore.isMember(id, me))
            guilds.set(id, {
                id,
                name,
                iconURL: icon && `https://cdn.discordapp.com/icons/${id}/${icon}.png`
            });
    }
    await DataStore.set(guildsKey(), guilds);
}

export function getGroup(id: string) {
    return groups.get(id);
}

export function deleteGroup(id: string) {
    groups.delete(id);
    scheduleGroupsSync();
}

export async function syncGroups() {
    groups.clear();

    for (const { type, id, name, rawRecipients, icon } of ChannelStore.getSortedPrivateChannels()) {
        if (type === ChannelType.GROUP_DM)
            groups.set(id, {
                id,
                name: name || rawRecipients.map(r => r.username).join(", "),
                iconURL: icon && `https://cdn.discordapp.com/channel-icons/${id}/${icon}.png`
            });
    }

    await DataStore.set(groupsKey(), groups);
}

export async function syncFriends() {
    friends.friends = [];
    friends.requests = [];

    const relationShips = RelationshipStore.getMutableRelationships();
    for (const [id, type] of relationShips) {
        switch (type) {
            case RelationshipType.FRIEND:
                friends.friends.push(id);
                break;
            case RelationshipType.INCOMING_REQUEST:
                friends.requests.push(id);
                break;
        }
    }

    await DataStore.set(friendsKey(), friends);
}