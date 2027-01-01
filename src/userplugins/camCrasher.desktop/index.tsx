/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { HeaderBarButton } from "@api/HeaderBar";
import { definePluginSettings } from "@api/Settings";
import { UserAreaButton } from "@api/UserArea";
import ErrorBoundary from "@components/ErrorBoundary";
import { openPluginModal } from "@components/settings";
import definePlugin, { OptionType, type PluginNative } from "@utils/types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { FluxDispatcher, Menu, Popout, Select, SelectedChannelStore, showToast, useEffect, UserStore, useRef, useState, useStateFromStores, VoiceStateStore } from "@webpack/common";
import { bindKeybind, cancelRecording, IDS, recordAccelerator, unbindKeybind } from "./keybind";

const Native = VencordNative.pluginHelpers.CamCrasher as PluginNative<typeof import("./native")>;
const MediaEngineStore = findStoreLazy("MediaEngineStore");
const MediaEngineActions = findByPropsLazy("setVideoDevice");

const BUTTON_ID = "cam-crasher-account-button";

function notify(message: string, type: string) {
    if (settings.store.toasts) showToast(message, type);
}

let hidden = false;
let suppress = false;
let previousDevice: string | null = null;
let lastSwitchAt = 0;
let lastFire = 0;
let lastChannel: string | null = null;
let keybindActive = false;
let watching = false;

// Weak, so connections Discord has closed can be freed while the camera stays hidden.
const heldBroadcast = new WeakMap<any, any>();
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach(fn => fn());
    syncKeybind();
}

function useCamState() {
    const { isEnabled } = settings.use(["isEnabled"]);
    const [switched, setSwitched] = useState(previousDevice !== null);
    useEffect(() => {
        const fn = () => setSwitched(previousDevice !== null);
        fn();
        listeners.add(fn);
        return () => void listeners.delete(fn);
    }, []);
    return { isEnabled, switched, active: isEnabled || switched };
}

const useCameraState = () => useStateFromStores([MediaEngineStore, SelectedChannelStore, VoiceStateStore], cameraState);

function inCall() {
    return !!SelectedChannelStore.getVoiceChannelId();
}

function cameraState(): "on" | "fake" | "off" {
    if (!inCall()) return "off";
    const me = UserStore.getCurrentUser()?.id;
    if (!me || !VoiceStateStore.getVoiceStateForUser?.(me)?.selfVideo) return "off";
    return MediaEngineStore.isVideoEnabled?.() ? "on" : "fake";
}

function listDevices(): any[] {
    return Object.values<any>(MediaEngineStore.getVideoDevices?.() ?? {});
}

function backupName() {
    return (settings.store.manualCamera || settings.store.safeCameraName || "").trim();
}

const relay = { register: (a: string) => Native.registerKeybind(a), unregister: () => Native.unregisterKeybind() };

async function registerKeybind(accelerator: string) {
    if (!(await bindKeybind(IDS.cam, accelerator, () => CamCrasherPlugin.onKeybind(), relay)))
        notify("Keybind unavailable, pick another one", "failure");
}

const suspendKeybind = () => unbindKeybind(IDS.cam, relay);
const resumeKeybind = () => { if (keybindActive) void registerKeybind(settings.store.keybind); };

async function recordKeybind() {
    await suspendKeybind();
    notify("Press a key combo (Esc to cancel)", "clock");
    const acc = await recordAccelerator();
    if (acc && acc !== settings.store.keybind) {
        settings.store.keybind = acc;
        notify(`Keybind set to ${acc}`, "success");
    } else {
        if (!acc) notify("Keybind recording cancelled", "clock");
        resumeKeybind();
    }
}

function syncKeybind() {
    if (!watching) return;
    const want = settings.store.keybindEnabled && cameraState() === "on";
    if (want === keybindActive) return;
    keybindActive = want;
    if (want) void registerKeybind(settings.store.keybind);
    else void suspendKeybind();
}

function onStoreChange() {
    syncKeybind();
    syncCamera();
}

function onVoiceState(data: any) {
    const me = UserStore.getCurrentUser()?.id;
    if (me && data?.voiceStates?.some((v: any) => v.userId === me)) onStoreChange();
}

function startWatch() {
    if (watching) return;
    watching = true;
    MediaEngineStore.addChangeListener(onStoreChange);
    FluxDispatcher.subscribe("VOICE_STATE_UPDATES", onVoiceState);
    FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", onStoreChange);
    FluxDispatcher.subscribe("RTC_CONNECTION_STATE", onStoreChange);
}

function stopWatch() {
    if (!watching) return;
    watching = false;
    MediaEngineStore.removeChangeListener(onStoreChange);
    FluxDispatcher.unsubscribe("VOICE_STATE_UPDATES", onVoiceState);
    FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", onStoreChange);
    FluxDispatcher.unsubscribe("RTC_CONNECTION_STATE", onStoreChange);
}

// One context shared by overlapping sounds, closed as soon as the last one ends.
let toneCtx: AudioContext | null = null;
let sounds = 0;

function closeTone() {
    toneCtx?.close().catch(() => { });
    toneCtx = null;
    sounds = 0;
}

function playToggleSound(on: boolean) {
    if (!settings.store.soundEnabled || suppress || !inCall()) return;
    try {
        const ctx = toneCtx ??= new AudioContext({ sinkId: "communications" } as any);
        sounds++;
        ctx.resume().then(() => {
            const t = ctx.currentTime;
            const gain = ctx.createGain();
            gain.connect(ctx.destination);
            const done = () => { if (toneCtx === ctx && !--sounds) closeTone(); };

            if (on) {
                const len = Math.floor(ctx.sampleRate * 0.028);
                const buf = ctx.createBuffer(1, len, ctx.sampleRate);
                const data = buf.getChannelData(0);
                for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

                const filter = ctx.createBiquadFilter();
                filter.type = "highpass";
                filter.frequency.value = 2400;
                filter.connect(gain);
                gain.gain.value = 0.06;

                for (const delay of [0, 0.085]) {
                    const click = ctx.createBufferSource();
                    click.buffer = buf;
                    click.connect(filter);
                    click.start(t + delay);
                    if (delay) click.onended = done;
                }
            } else {
                const osc = ctx.createOscillator();
                osc.type = "sine";
                osc.frequency.setValueAtTime(420, t);
                osc.frequency.exponentialRampToValueAtTime(150, t + 0.14);
                gain.gain.setValueAtTime(0.15, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
                osc.connect(gain);
                osc.start(t);
                osc.stop(t + 0.20);
                osc.onended = done;
            }
        }).catch(() => { if (toneCtx === ctx) closeTone(); });
    } catch { }
}

function videoConnections(): any[] {
    try {
        const conns = MediaEngineStore.getMediaEngine?.()?.connections;
        return conns ? Array.from(conns as Iterable<any>).filter(c => c && c.context !== "stream") : [];
    } catch {
        return [];
    }
}

function hideSupported() {
    return videoConnections().some(c => typeof c.setVideoBroadcast === "function");
}

function holdBroadcast(on: boolean, onlyNew = false) {
    let acted = false;
    for (const c of videoConnections()) {
        if (typeof c.setVideoBroadcast !== "function" || onlyNew && heldBroadcast.has(c)) continue;
        try {
            if (on) {
                if (!heldBroadcast.has(c)) {
                    const original = c.setVideoBroadcast;
                    heldBroadcast.set(c, original);
                    c.setVideoBroadcast = function (this: any, value: boolean) {
                        return original.call(this, hidden ? false : value);
                    };
                }
                heldBroadcast.get(c).call(c, false);
                acted = true;
            } else if (heldBroadcast.has(c)) {
                const original = heldBroadcast.get(c);
                heldBroadcast.delete(c);
                c.setVideoBroadcast = original;
                original.call(c, cameraState() === "on");
                acted = true;
            }
        } catch { }
    }
    return acted;
}

function pickBackupDevice(current: string | undefined) {
    const needle = (backupName() || "virtual").toLowerCase();
    return listDevices().find(d => d.id !== current && (d.id === needle || d.name?.toLowerCase().includes(needle)));
}

function switchCamera() {
    const current = MediaEngineStore.getVideoDeviceId?.();
    const target = pickBackupDevice(current);
    if (!target) {
        notify("Backup camera not found. Pick one in the camera menu or type it in settings", "failure");
        return;
    }
    previousDevice = current ?? "";
    lastSwitchAt = Date.now();
    MediaEngineActions.setVideoDevice(target.id);
    playToggleSound(true);
    emit();
}

function restoreCamera(silent = false) {
    const id = previousDevice;
    previousDevice = null;
    if (id) {
        lastSwitchAt = Date.now();
        MediaEngineActions.setVideoDevice(id);
        if (!silent) playToggleSound(false);
    }
    emit();
}

let buttonAdded = false;

function syncButton() {
    const want = settings.store.buttonLocation === "account";
    if (want === buttonAdded) return;
    buttonAdded = want;
    if (want) Vencord.Api.UserArea.addUserAreaButton(BUTTON_ID, () => <CamButton />);
    else Vencord.Api.UserArea.removeUserAreaButton(BUTTON_ID);
}

function showQuietly() {
    suppress = true;
    settings.store.isEnabled = false;
    suppress = false;
}

function applyHidden(val: boolean) {
    hidden = val;
    const acted = holdBroadcast(val);

    if (val && !acted) {
        hidden = false;
        showQuietly();
        notify("Hide Camera is not supported on this Discord build, use the backup camera", "failure");
        emit();
        return;
    }

    if (acted) playToggleSound(val);
    if (val) lastChannel = SelectedChannelStore.getVoiceChannelId() ?? null;
    emit();
}

function panic() {
    if (hidden || previousDevice !== null) {
        const on = cameraState() === "on";
        if (!on) suppress = true;
        if (hidden) settings.store.isEnabled = false;
        if (previousDevice !== null) restoreCamera(!on);
        suppress = false;
        return;
    }
    if (cameraState() !== "on") {
        notify("Turn on your camera first", "failure");
        return;
    }
    if (settings.store.panicAction === "switch") switchCamera();
    else settings.store.isEnabled = true;
}

function syncCamera() {
    if (previousDevice !== null && cameraState() !== "on" && Date.now() - lastSwitchAt >= 2000) restoreCamera(true);
    if (!hidden) return;
    const moved = cameraState() !== "on" || (SelectedChannelStore.getVoiceChannelId() ?? null) !== lastChannel;
    if (moved && settings.store.autoDisableOnCamera && Date.now() - lastSwitchAt >= 2000) showQuietly();
    else holdBroadcast(true, true); // a reconnect creates a new connection: keep it hidden too
}

function setBackup(name: string) {
    settings.store.safeCameraName = name;
    settings.store.manualCamera = "";
}

const ui = {
    panel: { padding: "12px 14px", borderRadius: 8, marginBottom: 8, background: "var(--background-base-lower, var(--background-secondary))" },
    row: { display: "flex", alignItems: "center", gap: 10 },
    title: { flex: 1, fontWeight: 600, color: "var(--text-strong, var(--header-primary))" },
    sub: { marginTop: 6, fontSize: 12, color: "var(--text-subtle, var(--text-muted))" },
    button: { padding: "4px 14px", border: 0, borderRadius: 6, cursor: "pointer", fontWeight: 500, color: "#fff", background: "var(--brand-500, #5865f2)" },
    label: { marginBottom: 6, fontSize: 12, fontWeight: 600, textTransform: "uppercase" as const, color: "var(--text-strong, var(--header-secondary))" }
};

function StatusPanel() {
    const { isEnabled, switched, active } = useCamState();
    const state = useCameraState();
    const usable = active || state === "on";
    const title = isEnabled ? "Camera hidden" : switched ? "Backup camera active" : state === "on" ? "Camera visible" : state === "fake" ? "Fake camera active" : "Camera off";
    const hint = usable
        ? hideSupported() ? "Hide Camera is ready" : "Hide Camera is not supported here, use the backup camera"
        : state === "fake" ? "Fake Camera is on, your real camera is off" : "Join a call and turn on your camera to use CamCrasher";

    return (
        <div style={ui.panel}>
            <div style={ui.row}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: active ? "var(--status-danger, #f23f43)" : state === "on" ? "var(--status-positive, #23a55a)" : "var(--interactive-muted, #4e5058)" }} />
                <span style={ui.title}>{title}</span>
                <button type="button" disabled={!usable} style={{ ...ui.button, opacity: usable ? 1 : 0.5, cursor: usable ? "pointer" : "not-allowed" }} onClick={panic}>{active ? "Restore" : "Test"}</button>
            </div>
            <div style={ui.sub}>{hint}</div>
        </div>
    );
}

function BackupCameraPicker() {
    const { safeCameraName } = settings.use(["safeCameraName"]);
    const devices = useStateFromStores([MediaEngineStore], () => MediaEngineStore.getVideoDevices?.());
    const options = Object.values<any>(devices ?? {}).map(d => ({ label: d.name, value: d.name }));

    return (
        <div style={{ marginBottom: 8 }}>
            <div style={ui.label}>Backup Camera</div>
            <Select
                options={options}
                placeholder="Select a detected camera"
                isSelected={(v: string) => v === safeCameraName}
                select={setBackup}
                serialize={(v: string) => v}
            />
            <div style={ui.sub}>The camera Discord swaps to for "Switch to Backup Camera", e.g. OBS Virtual Camera showing a clean scene.</div>
        </div>
    );
}

export const settings = definePluginSettings({
    status: {
        type: OptionType.COMPONENT,
        component: StatusPanel
    },
    panicAction: {
        type: OptionType.SELECT,
        description: "What the button and the keybind do",
        options: [
            { label: "Hide Camera", value: "hide", default: true },
            { label: "Switch to Backup Camera", value: "switch" }
        ]
    },
    safeCameraName: {
        type: OptionType.COMPONENT,
        component: BackupCameraPicker
    },
    manualCamera: {
        type: OptionType.STRING,
        description: "Backup camera name typed manually (overrides the detected one, partial match)",
        default: "",
        placeholder: "OBS Virtual Camera"
    },
    buttonLocation: {
        type: OptionType.SELECT,
        description: "Where to place the button (applies instantly)",
        options: [
            { label: "Hidden (keybind / context menu only)", value: "none", default: true },
            { label: "Account Section", value: "account" },
            { label: "Header Bar", value: "header" } 
        ],
        onChange: () => syncButton()
    },
    keybindEnabled: {
        type: OptionType.BOOLEAN,
        description: "Global keybind, active only while your camera is on in a call (works even when Discord is not focused)",
        default: true,
        onChange: () => syncKeybind()
    },
    keybind: {
        type: OptionType.STRING,
        description: "Global keybind accelerator. Use 'Set Keybind' in the right-click menu to record it by pressing keys, or type one manually (e.g. Control+F3). Default only, empty = off. Windows official client: native, key passes through. CustomDiscordClient/macOS/Linux: TCP, key is captured (avoid in-game keys).",
        default: "F7",
        onChange: val => { if (keybindActive) void registerKeybind(val); }
    },
    soundEnabled: {
        type: OptionType.BOOLEAN,
        description: "Play a sound when the camera is hidden or shown",
        default: true
    },
    toasts: {
        type: OptionType.BOOLEAN,
        description: "Show toast notifications",
        default: false
    },
    autoDisableOnCamera: {
        type: OptionType.BOOLEAN,
        description: "Show the camera again when it is turned on or off, or when you change voice channel",
        default: true
    },
    isEnabled: {
        type: OptionType.BOOLEAN,
        description: "Camera hidden",
        default: false,
        hidden: true,
        onChange: val => applyHidden(val)
    }
});

const CamIcon = ({ active }: { active: boolean; }) => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <path
            fill={active ? "var(--status-danger)" : "currentColor"}
            fillRule="evenodd"
            clipRule="evenodd"
            d="M4 5h9.5A3.5 3.5 0 0 1 17 8.5v7a3.5 3.5 0 0 1-3.5 3.5H4A3.5 3.5 0 0 1 .5 15.5v-7A3.5 3.5 0 0 1 4 5zM8.75 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z"
        />
        <path
            fill={active ? "var(--status-danger)" : "currentColor"}
            d="M18.5 10.4l3-1.9a.9.9 0 0 1 1.4.77v5.46a.9.9 0 0 1-1.4.77l-3-1.9z"
        />
        {active && (
            <>
                <path d="M3 21 21 3" stroke="var(--background-base-lowest, #1e1f22)" strokeWidth="4.5" strokeLinecap="round" />
                <path d="M3 21 21 3" stroke="var(--status-danger)" strokeWidth="2" strokeLinecap="round" />
            </>
        )}
    </svg>
);

const SettingsIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
        <path d="M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.04 7.04 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.49.37 1.03.7 1.62.94l.36 2.54c.05.24.26.41.48.41h3.84c.22 0 .43-.17.48-.41l.36-2.54c.59-.24 1.13-.57 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 15.6 12 3.6 3.6 0 0 1 12 15.6z" />
    </svg>
);

function buildItems(prefix: string) {
    const { isEnabled, panicAction } = settings.store;
    const switched = previousDevice !== null;
    const backup = backupName().toLowerCase();
    const devices = listDevices();
    const id = (name: string) => ({ key: `${prefix}-${name}`, id: `${prefix}-${name}` });

    return [
        <Menu.MenuCheckboxItem
            {...id("toggle")}
            label={isEnabled ? "Show Camera" : switched ? "Back to Main Camera" : panicAction === "switch" ? "Switch to Backup Camera" : "Hide Camera"}
            checked={isEnabled || switched}
            action={panic}
        />,
        <Menu.MenuItem {...id("action")} label="Panic Action">
            <Menu.MenuCheckboxItem
                id={`${prefix}-action-hide`}
                label="Hide Camera"
                checked={panicAction !== "switch"}
                action={() => { settings.store.panicAction = "hide"; }}
            />
            <Menu.MenuCheckboxItem
                id={`${prefix}-action-switch`}
                label="Switch to Backup Camera"
                checked={panicAction === "switch"}
                action={() => { settings.store.panicAction = "switch"; }}
            />
        </Menu.MenuItem>,
        <Menu.MenuItem {...id("backup")} label="Backup Camera">
            {devices.length === 0
                ? <Menu.MenuItem id={`${prefix}-backup-none`} label="No cameras found" disabled />
                : devices.map(d => (
                    <Menu.MenuCheckboxItem
                        key={d.id}
                        id={`${prefix}-backup-${d.id}`}
                        label={d.name}
                        checked={!!backup && d.name?.toLowerCase().includes(backup)}
                        action={() => setBackup(d.name)}
                    />
                ))}
        </Menu.MenuItem>,
        <Menu.MenuItem
            {...id("keybind")}
            label={`Set Keybind (${settings.store.keybind || "F7"})`}
            action={recordKeybind}
        />,
        <Menu.MenuItem
            {...id("settings")}
            label="CamCrasher Settings"
            icon={SettingsIcon}
            action={() => openPluginModal(CamCrasherPlugin)}
        />
    ];
}

const CamCrasherPatch: NavContextMenuPatchCallback = children => {
    if (!hidden && previousDevice === null && cameraState() !== "on") return;
    children.push(<Menu.MenuSeparator />, ...buildItems("vcc"));
};

function PopoutMenu({ closePopout }: { closePopout: () => void; }) {
    settings.use(["isEnabled", "panicAction", "keybind", "safeCameraName", "manualCamera"]);
    useStateFromStores([MediaEngineStore], () => MediaEngineStore.getVideoDevices?.());
    useCamState();

    return (
        <Menu.Menu navId="cam-crasher-context" onClose={closePopout}>
            {buildItems("ccp")}
        </Menu.Menu>
    );
}

const HeaderCamIcon = () => <CamIcon active={useCamState().active} />;
const StaticCamIcon = () => <CamIcon active={false} />;

const CamButton = ErrorBoundary.wrap(({ header }: { header?: boolean; }) => {
    const buttonRef = useRef<HTMLDivElement>(null);
    const { active } = useCamState();
    if (useCameraState() !== "on" && !active) return null;

    const tooltip = `${active ? "Show" : "Hide"} Camera (right-click for options)`;

    return (
        <Popout
            position={header ? "bottom" : "top"}
            align={header ? "center" : "left"}
            animation={Popout.Animation.NONE}
            spacing={4}
            targetElementRef={buttonRef}
            renderPopout={({ closePopout }) => <PopoutMenu closePopout={closePopout} />}
        >
            {({ onClick: openPopout }) => header
                ? (
                    <div ref={buttonRef} onContextMenu={openPopout} style={{ display: "flex", alignItems: "center" }}>
                        <HeaderBarButton icon={HeaderCamIcon} tooltip={tooltip} onClick={panic} />
                    </div>
                ) : (
                    <div ref={buttonRef} className="vc-cc-wrap">
                        <UserAreaButton
                            tooltipText={tooltip}
                            icon={<CamIcon active={active} />}
                            role="switch"
                            aria-checked={active}
                            onClick={panic}
                            onContextMenu={openPopout}
                            className={`vc-camcrasher-btn${active ? " danger" : ""}`}
                        />
                    </div>
                )}
        </Popout>
    );
}, { noop: true });

const CamButtonHeader = () => settings.use(["buttonLocation"]).buttonLocation === "header" ? <CamButton header /> : null;

const styles = `.vc-camcrasher-btn { color: var(--interactive-normal); margin-left: 4px; } .vc-cc-wrap { width: fit-content; min-width: 0; }`;

const CamCrasherPlugin = definePlugin({
    name: "CamCrasher",
    description: "Instantly hide your webcam from everyone in the call with a global keybind, or switch to a backup camera like OBS Virtual Camera.",
    authors: [{ name: "zfrancesck1", id: 456195985404592149n }],
    tags: ["Voice", "Privacy", "Utility"],
    enabledByDefault: false,
    searchTerms: ["CameraCrasher", "HideCamera", "WebcamPanic", "CameraPanic"],
    settings,
    styles,

    headerBarButton: {
        icon: StaticCamIcon,
        render: CamButtonHeader,
        priority: 7,
    },

    contextMenus: {
        "video-device-context": CamCrasherPatch
    },

    start() {
        showQuietly();
        hidden = false;
        previousDevice = null;
        keybindActive = false;
        if (!settings.store.keybind || settings.store.keybind === "F8") settings.store.keybind = "F7";

        startWatch();
        syncKeybind();
        syncButton();
    },

    stop() {
        stopWatch();
        cancelRecording();
        showQuietly();
        hidden = false;
        holdBroadcast(false);
        if (previousDevice !== null) restoreCamera(true);
        keybindActive = false;
        void suspendKeybind();
        if (buttonAdded) {
            buttonAdded = false;
            Vencord.Api.UserArea.removeUserAreaButton(BUTTON_ID);
        }
        closeTone();
    },

    onKeybind() {
        if (cameraState() !== "on") return;
        const now = Date.now();
        if (now - lastFire < 300) return;
        lastFire = now;
        panic();
    }
});

export default CamCrasherPlugin;