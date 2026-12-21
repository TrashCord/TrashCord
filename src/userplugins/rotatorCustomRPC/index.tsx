import { isPluginEnabled, plugins, startPlugin, stopPlugin } from "@api/PluginManager";
import { definePluginSettings } from "@api/Settings";
import { getUserSettingLazy } from "@api/UserSettings";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { isTruthy } from "@utils/guards";
import { useAwaiter } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import { Activity } from "@vencord/discord-types";
import { ActivityType } from "@vencord/discord-types/enums";
import { findByCodeLazy, findComponentByCodeLazy } from "@webpack";
import { ApplicationAssetUtils, FluxDispatcher, Menu, React, UserStore } from "@webpack/common";

import { RPCSettings } from "./RpcSettings";

const useProfileThemeStyle = findByCodeLazy("profileThemeStyle:", "--profile-gradient-primary-color");
const ActivityView = findComponentByCodeLazy(".party?(0", "USER_PROFILE_ACTIVITY");
const ShowCurrentGame = getUserSettingLazy<boolean>("status", "showCurrentGame")!;

const SOCKET = "RotatorCustomRPC";
const assets = new Map<string, string>();

let timer: ReturnType<typeof setTimeout> | undefined;
let revision = 0;
let lastId: string | undefined;
let active = false;
let stoppedCustom = false;

export const enum TimestampMode {
    NONE,
    NOW,
    TIME,
    CUSTOM,
}

export interface ActivityConfig {
    appID?: string;
    appName?: string;
    details?: string;
    detailsURL?: string;
    state?: string;
    stateURL?: string;
    type?: ActivityType;
    streamLink?: string;
    timestampMode?: TimestampMode;
    startTime?: number;
    endTime?: number;
    imageBig?: string;
    imageBigURL?: string;
    imageBigTooltip?: string;
    imageSmall?: string;
    imageSmallURL?: string;
    imageSmallTooltip?: string;
    buttonOneText?: string;
    buttonOneURL?: string;
    buttonTwoText?: string;
    buttonTwoURL?: string;
    partySize?: number;
    partyMaxSize?: number;
}

export interface RpcProfile extends ActivityConfig {
    id: string;
    label: string;
    skip?: boolean;
    seconds?: number;
}

export const settings = definePluginSettings({
    enablePresence: {
        type: OptionType.BOOLEAN,
        description: "Show the presence",
        default: true,
        onChange: () => { refresh(); }
    },
    rotate: {
        type: OptionType.BOOLEAN,
        description: "Rotate between profiles automatically (off shows only the selected profile)",
        default: true,
        onChange: () => { refresh(); }
    },
    randomize: {
        type: OptionType.BOOLEAN,
        description: "Random order (never repeats the previous profile)",
        default: false
    },
    intervalSeconds: {
        type: OptionType.NUMBER,
        description: "Default seconds between rotations (minimum 5)",
        default: 60,
        onChange: () => { schedule(); }
    },
    keepCustomRPC: {
        type: OptionType.BOOLEAN,
        description: "Keep CustomRPC running alongside this plugin (two activities at once)",
        default: false,
        onChange: () => { if (active) applyReplace(); }
    },
    config: {
        type: OptionType.COMPONENT,
        component: RPCSettings
    }
}).withPrivateSettings<{
    profiles?: RpcProfile[];
    selectedProfileId?: string;
}>();

export function selectedProfile() {
    const { profiles, selectedProfileId } = settings.plain;
    return profiles?.find(profile => profile.id === selectedProfileId) ?? profiles?.[0];
}

export function selectProfile(id: string | undefined) {
    settings.store.selectedProfileId = id;
    if (!settings.store.rotate) refresh();
}

function pool() {
    return (settings.plain.profiles ?? []).filter(p => p.appName && !p.skip);
}

function pick(list: RpcProfile[]) {
    if (list.length < 2) return list[0];
    if (settings.store.randomize) {
        const rest = list.filter(p => p.id !== lastId);
        return rest[Math.floor(Math.random() * rest.length)];
    }
    return list[(list.findIndex(p => p.id === lastId) + 1) % list.length];
}

async function resolveAsset(appId: string, key: string) {
    const cacheKey = appId + "|" + key;
    let value = assets.get(cacheKey);
    if (!value) {
        value = (await ApplicationAssetUtils.fetchAssetIds(appId, [key]))[0];
        if (value) assets.set(cacheKey, value);
    }
    return value;
}

async function createActivity(profile: RpcProfile): Promise<Activity | undefined> {
    if (!profile.appName) return;

    const {
        appID, appName, details, detailsURL, state, stateURL, type, streamLink,
        startTime, endTime, imageBig, imageBigURL, imageBigTooltip,
        imageSmall, imageSmallURL, imageSmallTooltip, buttonOneText, buttonOneURL,
        buttonTwoText, buttonTwoURL, partyMaxSize, partySize, timestampMode
    } = profile;

    const applicationId = appID || "0";
    const activity: Activity = {
        application_id: applicationId,
        name: appName,
        state,
        details,
        type: type ?? ActivityType.PLAYING,
        flags: 1 << 0,
    };

    if (type === ActivityType.STREAMING) activity.url = streamLink;

    const now = Date.now();
    switch (timestampMode) {
        case TimestampMode.NOW:
            activity.timestamps = { start: now };
            break;
        case TimestampMode.TIME: {
            const d = new Date();
            activity.timestamps = { start: now - (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) * 1000 };
            break;
        }
        case TimestampMode.CUSTOM:
            if (startTime || endTime) {
                activity.timestamps = {};
                if (startTime && endTime && endTime > startTime) {
                    activity.timestamps.start = now;
                    activity.timestamps.end = now + (endTime - startTime);
                } else {
                    if (startTime) activity.timestamps.start = startTime;
                    if (endTime) activity.timestamps.end = endTime;
                }
            }
            break;
    }

    if (detailsURL) activity.details_url = detailsURL;
    if (stateURL) activity.state_url = stateURL;

    if (buttonOneText) {
        activity.buttons = [buttonOneText, buttonTwoText].filter(isTruthy);
        activity.metadata = { button_urls: [buttonOneURL, buttonTwoURL].filter(isTruthy) };
    }

    if (imageBig) {
        activity.assets = {
            large_image: await resolveAsset(applicationId, imageBig),
            large_text: imageBigTooltip || undefined,
            large_url: imageBigURL || undefined
        };
    }

    if (imageSmall) {
        activity.assets = {
            ...activity.assets,
            small_image: await resolveAsset(applicationId, imageSmall),
            small_text: imageSmallTooltip || undefined,
            small_url: imageSmallURL || undefined
        };
    }

    if (partyMaxSize && partySize) {
        activity.party = { size: [partySize, partyMaxSize] };
    }

    for (const k in activity) {
        if (k === "type") continue;
        const v = activity[k];
        if (!v || v.length === 0) delete activity[k];
    }

    return activity;
}

async function publish(profile?: RpcProfile) {
    const rev = ++revision;
    let activity: Activity | undefined;
    if (profile) {
        try {
            activity = await createActivity(profile);
        } catch { }
    }
    if (rev !== revision) return;
    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        socketId: SOCKET,
        activity: activity ?? null
    });
}

function schedule() {
    clearTimeout(timer);
    timer = undefined;
    const s = settings.store;
    if (!active || !s.enablePresence || !s.rotate) return;
    const list = pool();
    if (list.length < 2) return;
    const cur = list.find(p => p.id === lastId);
    const sec = Math.max(5, cur?.seconds || Number(s.intervalSeconds) || 60);
    timer = setTimeout(tick, sec * 1000);
}

export function tick() {
    const s = settings.store;
    if (!active || !s.enablePresence || !s.rotate) return;
    const next = pick(pool());
    lastId = next?.id;
    void publish(next);
    schedule();
}

export function refresh() {
    if (!active) return;
    const s = settings.store;
    if (!s.enablePresence) {
        clearTimeout(timer);
        timer = undefined;
        void publish();
        return;
    }
    const cur = s.rotate
        ? pool().find(p => p.id === lastId) ?? pick(pool())
        : selectedProfile();
    lastId = cur?.id;
    void publish(cur);
    schedule();
}

function restoreCustom() {
    if (!stoppedCustom) return;
    stoppedCustom = false;
    if (isPluginEnabled("CustomRPC")) startPlugin(plugins.CustomRPC);
}

function applyReplace() {
    if (settings.store.keepCustomRPC) {
        restoreCustom();
        return;
    }
    const custom = plugins.CustomRPC;
    if (custom?.started) {
        stoppedCustom = true;
        stopPlugin(custom);
    }
}

export function ActivityPreview({ profile }: { profile: RpcProfile; }) {
    const [activity] = useAwaiter(() => createActivity(profile), { fallbackValue: undefined, deps: [profile] });
    const { profileThemeStyle } = useProfileThemeStyle({});
    const user = UserStore.getCurrentUser();

    if (!activity) return null;

    return (
        <div style={{ width: "284px", maxWidth: "100%", ...profileThemeStyle, borderRadius: 8, background: "var(--background-mod-muted)" }}>
            <ActivityView activity={activity} user={user} currentUser={user} />
        </div>
    );
}

export default definePlugin({
    name: "RotatorCustomRPC",
    description: "Rotates between multiple custom Rich Presence profiles automatically, with per-profile duration, random order and optional coexistence with CustomRPC",
    tags: ["Activity", "Customisation"],
    authors: [{ name: "zfrancesck1", id: 456195985404592149n }],
    dependencies: ["UserSettingsAPI"],
    requiresRestart: false,
    settings,

    toolboxActions() {
        const { enablePresence, rotate } = settings.use(["enablePresence", "rotate"]);

        return (
            <Menu.MenuGroup>
                <Menu.MenuCheckboxItem
                    id="rotator-rpc-toggle"
                    label="Show Rotator RPC"
                    checked={enablePresence}
                    action={() => {
                        settings.store.enablePresence = !enablePresence;
                        refresh();
                    }}
                />
                <Menu.MenuCheckboxItem
                    id="rotator-rpc-rotate"
                    label="Rotate RPC profiles"
                    checked={rotate}
                    action={() => {
                        settings.store.rotate = !rotate;
                        refresh();
                    }}
                />
                <Menu.MenuItem
                    id="rotator-rpc-next"
                    label="Next RPC profile"
                    action={tick}
                />
            </Menu.MenuGroup>
        );
    },

    start() {
        active = true;
        applyReplace();
        refresh();
    },

    stop() {
        active = false;
        clearTimeout(timer);
        timer = undefined;
        ++revision;
        lastId = undefined;
        assets.clear();
        FluxDispatcher.dispatch({
            type: "LOCAL_ACTIVITY_UPDATE",
            socketId: SOCKET,
            activity: null
        });
        restoreCustom();
    },

    flux: {
        START_SESSION() {
            FluxDispatcher.wait(() => {
                if (!active) return;
                applyReplace();
                refresh();
            });
        }
    },

    settingsAboutComponent: () => {
        const shown = ShowCurrentGame.useSetting();
        if (shown) return null;

        return (
            <Card variant="danger">
                <Flex flexDirection="column" gap=".5em" alignItems="flex-start">
                    <Heading tag="h4" weight="bold">Activity Sharing disabled</Heading>
                    <Paragraph>Activity Sharing isn't enabled, so nobody will see your presence.</Paragraph>
                    <Button variant="overlayPrimary" onClick={() => ShowCurrentGame.updateSetting(true)}>
                        Enable Activity Sharing
                    </Button>
                </Flex>
            </Card>
        );
    }
});