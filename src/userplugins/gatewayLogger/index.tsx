/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType, StartAt } from "@utils/types";

const logger = new Logger("GatewayLogger");

const settings = definePluginSettings({
    includePayloads: {
        type: OptionType.BOOLEAN,
        description: "Include gateway payloads (truncated to 2048 characters) in console logs. This uses more CPU and memory.",
        default: false
    }
});

const MAX_ENTRIES = 32;
const MAX_CHARS = 131_072;
const MAX_PAYLOAD_CHARS = 2048;

const pending: string[] = [];
let pendingChars = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let active = false;

function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!pending.length) return;
    logger.log(pending.join("\n"));
    pending.length = 0;
    pendingChars = 0;
}

export default definePlugin({
    name: "GatewayLogger",
    description: "Logs gateway events to the console with optional full payloads.",
    authors: [
        { id: 253302259696271360n, name: "zastix" },
        { id: 1003477997728313405n, name: "Death" }
    ],
    tags: ["Developers", "Utility"],
    enabledByDefault: false,
    settings,
    // start early so the first events (READY) are not skipped
    startAt: StartAt.Init,
    patches: [
        {
            find: "[FAST CONNECT] successfully took over websocket",
            replacement: [{
                // wraps the existing unpack call, so each packet is decoded only once
                match: /(?<![\w$.])\i(?:\.\i){0,2}\.unpack\(\i\)/,
                replace: "$self.log($&)"
            }]
        }
    ],

    start() {
        active = true;
    },

    stop() {
        active = false;
        flush();
    },

    // runs inside Discord's gateway handler: must never throw and must return the packet
    log(packet: any) {
        if (!active || packet?.op !== 0) return packet;

        let entry = `${packet.t} (${packet.s})`;
        if (settings.plain.includePayloads) {
            try {
                entry += ` ${JSON.stringify(packet.d)?.slice(0, MAX_PAYLOAD_CHARS)}`;
            } catch {
                entry += " [payload not serializable]";
            }
        }

        if (pendingChars + entry.length > MAX_CHARS) flush();
        pending.push(entry);
        pendingChars += entry.length;

        if (pending.length >= MAX_ENTRIES || pendingChars >= MAX_CHARS) flush();
        else timer ??= setTimeout(flush, 250);

        return packet;
    }
});