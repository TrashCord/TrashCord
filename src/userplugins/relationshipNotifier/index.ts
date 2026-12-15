/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";

import { onChannelCreate, onChannelDelete, onGuildDelete, onRelationshipRemove, removeFriend, removeGroup, removeGuild } from "./functions";
import settings from "./settings";
import { hasCheckedThisSession, scheduleFriendsSync, scheduleGuildsSync, stopSync, syncAndRunChecks } from "./utils";

let startTimer: ReturnType<typeof setTimeout> | undefined;

export default definePlugin({
    name: "RelationshipNotifier",
    description: "Notifies you when a friend, group chat, or server removes you.",
    authors: [Devs.nick, { name: "zfrancesck1", id: 456195985404592149n }],
    tags: ["Friends", "Notifications"],
    enabledByDefault: false,
    settings,

    patches: [
        {
            find: "removeRelationship:(",
            replacement: {
                match: /removeRelationship:\((\i)(?:,\i)*\)=>/,
                replace: "$&($self.removeFriend($1),0)||"
            }
        },
        {
            find: "async leaveGuild(",
            replacement: {
                match: /(leaveGuild\((\i)\){)/,
                replace: "$1$self.removeGuild($2);"
            }
        },
        {
            find: "},closePrivateChannel(",
            replacement: {
                match: /(closePrivateChannel\((\i)\){)/,
                replace: "$1$self.removeGroup($2);"
            }
        }
    ],

    flux: {
        GUILD_CREATE: scheduleGuildsSync,
        GUILD_DELETE: onGuildDelete,
        CHANNEL_CREATE: onChannelCreate,
        CHANNEL_DELETE: onChannelDelete,
        RELATIONSHIP_ADD: scheduleFriendsSync,
        RELATIONSHIP_UPDATE: scheduleFriendsSync,
        RELATIONSHIP_REMOVE(e) {
            onRelationshipRemove(e);
            scheduleFriendsSync();
        },
        CONNECTION_OPEN: syncAndRunChecks
    },

    start() {
        startTimer = setTimeout(() => {
            startTimer = undefined;
            if (!hasCheckedThisSession()) syncAndRunChecks();
        }, 5000);
    },

    stop() {
        if (startTimer) {
            clearTimeout(startTimer);
            startTimer = undefined;
        }

        stopSync();
    },

    removeFriend,
    removeGroup,
    removeGuild
});