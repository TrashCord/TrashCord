/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { PlusIcon } from "@components/Icons";
import { resolveError } from "@components/settings/tabs/plugins/components/Common";
import { debounce } from "@shared/debounce";
import { confirmAction } from "@utils/discord";
import { ActivityType } from "@vencord/discord-types/enums";
import { Select, TextInput, useEffect, useState } from "@webpack/common";

import { ActivityPreview, refresh, RpcProfile, selectedProfile, selectProfile, settings, source, tick, TimestampMode, writeSource } from ".";

type SettingsKey = keyof RpcProfile;

interface TextOption<T> {
    settingsKey: SettingsKey;
    label: string;
    hint?: string;
    disabled?: boolean;
    transform?: (value: string) => T;
    isValid?: (value: T) => true | string;
}

interface SelectOption<T> {
    settingsKey: SettingsKey;
    label: string;
    disabled?: boolean;
    options: { label: string; value: T; default?: boolean; }[];
}

const column: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.6em" };
const pair: React.CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6em", width: "100%", alignItems: "start" };
const hintStyle: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.85em" };

const noop = () => { };
let rerender = noop;

const makeValidator = (maxLength: number, isRequired = false) => (value: string) => {
    if (isRequired && !value) return "This field is required.";
    if (value.length > maxLength) return `Must be not longer than ${maxLength} characters.`;
    return true;
};

const maxLength128 = makeValidator(128);

function isAppIdValid(value: string) {
    if (value && !/^\d{16,21}$/.test(value)) return "Must be a valid Discord ID.";
    return true;
}

const updateRPC = debounce(() => refresh());

function editProfile(changes: Partial<RpcProfile>) {
    const selected = selectedProfile()!;
    writeSource({ profiles: source().profiles!.map(p => p.id === selected.id ? { ...p, ...changes } : p) });
    rerender();
    updateRPC();
}

function isStreamLinkValid(value: string) {
    if (!/https?:\/\/(www\.)?(twitch\.tv|youtube\.com)\/\w+/.test(value)) return "Streaming link must be a valid URL.";
    if (value && value.length > 512) return "Streaming link must be not longer than 512 characters.";
    return true;
}

function parseNumber(value: string) {
    return value ? parseInt(value, 10) : 0;
}

function isNumberValid(value: number) {
    if (isNaN(value)) return "Must be a number.";
    if (value < 0) return "Must be a positive number.";
    return true;
}

function isSecondsValid(value: number) {
    if (isNaN(value)) return "Must be a number.";
    if (value !== 0 && value < 5) return "Minimum is 5 seconds (0 = use the default interval).";
    return true;
}

function isUrlValid(value: string) {
    if (value && !/^https?:\/\/.+/.test(value)) return "Must be a valid URL.";
    return true;
}

function isImageKeyValid(value: string) {
    if (/https?:\/\/(cdn|media)\.discordapp\.(com|net)\//.test(value)) return "Don't use a Discord link. Use an Imgur image link instead.";
    if (/https?:\/\/(?!i\.)?imgur\.com\//.test(value)) return "Imgur link must be a direct link to the image (e.g. https://i.imgur.com/...). Right click the image and click 'Copy image address'";
    if (/https?:\/\/(?!media\.)?tenor\.com\//.test(value)) return "Tenor link must be a direct link to the image (e.g. https://media.tenor.com/...). Right click the GIF and click 'Copy image address'";
    return true;
}

function PairSetting<T>(props: { data: [TextOption<T>, TextOption<T>]; }) {
    const [left, right] = props.data;

    return (
        <div style={pair}>
            <SingleSetting {...left} />
            <SingleSetting {...right} />
        </div>
    );
}

function SingleSetting<T>({ settingsKey, label, hint, disabled, isValid, transform }: TextOption<T>) {
    const [state, setState] = useState(selectedProfile()![settingsKey] ?? "");
    const [error, setError] = useState<string | null>(null);

    function handleChange(newValue: any) {
        if (transform) newValue = transform(newValue);

        const valid = isValid?.(newValue) ?? true;

        setState(newValue);
        setError(resolveError(valid));

        if (valid === true) {
            editProfile({ [settingsKey]: newValue });
        }
    }

    return (
        <div style={{ display: "grid", gap: "0.4em", opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : undefined }}>
            <Heading>{label}</Heading>
            <TextInput
                type="text"
                placeholder="Enter a value"
                value={state}
                onChange={handleChange}
                disabled={disabled}
            />
            {hint && <div style={hintStyle}>{hint}</div>}
            {error && <div style={{ color: "var(--text-feedback-critical)" }}>{error}</div>}
        </div>
    );
}

function SelectSetting<T>({ settingsKey, label, options, disabled }: SelectOption<T>) {
    return (
        <div style={{ display: "grid", gap: "0.4em", opacity: disabled ? 0.5 : 1, cursor: disabled ? "not-allowed" : undefined }}>
            <Heading>{label}</Heading>
            <Select
                placeholder="Select an option"
                options={options}
                maxVisibleItems={5}
                closeOnSelect={true}
                select={v => {
                    editProfile({ [settingsKey]: v });
                }}
                isSelected={v => v === selectedProfile()![settingsKey]}
                serialize={v => String(v)}
                isDisabled={disabled}
            />
        </div>
    );
}

function Section({ title, hint }: { title: string; hint?: string; }) {
    return (
        <div style={{ display: "grid", gap: "0.2em", marginTop: "0.4em" }}>
            <Heading tag="h3" weight="bold">{title}</Heading>
            {hint && <div style={hintStyle}>{hint}</div>}
        </div>
    );
}

export function RPCSettings() {
    const [, setCount] = useState(0);
    rerender = () => setCount(n => n + 1);
    useEffect(() => () => { rerender = noop; }, []);

    const { syncCustomRPC } = settings.use(["syncCustomRPC"]);
    const { profiles = [] } = source();
    const profile = selectedProfile();
    const inRotation = profiles.filter(p => p.appName && !p.skip).length;

    function addProfile() {
        const id = crypto.randomUUID();
        writeSource({ profiles: [...(source().profiles ?? []), { id, label: "New profile" }] });
        selectProfile(id);
        rerender();
    }

    function deleteProfile(target: RpcProfile) {
        confirmAction({
            title: "Delete profile",
            subtitle: `Delete "${target.label}"?`,
            confirmText: "Delete",
            onConfirm() {
                writeSource({ profiles: source().profiles!.filter(p => p.id !== target.id) });
                writeSource({ selectedProfileId: selectedProfile()?.id });
                refresh();
                rerender();
            }
        });
    }

    return (
        <div style={column}>
            <div style={hintStyle}>
                {syncCustomRPC
                    ? "Profiles are shared with CustomRPC: every change made here also updates CustomRPC."
                    : "Profiles are stored only in this plugin."}
                {` ${inRotation} of ${profiles.length} profiles in rotation.`}
            </div>

            <Flex gap=".5em">
                <Button variant="secondary" onClick={tick}>Next profile now</Button>
            </Flex>

            <Section title="Profile" hint="Pick the profile to edit, or add a new one." />
            <Select
                placeholder="Select a profile"
                options={[
                    ...profiles.map(p => ({ label: (p.label || "Unnamed profile") + (p.skip ? " (skipped)" : ""), value: p.id })),
                    { label: "Add profile", value: "add" }
                ]}
                renderOptionLabel={({ label, value }) => value === "add"
                    ? <Flex alignItems="center" gap=".5em"><PlusIcon width={16} height={16} />{label}</Flex>
                    : label
                }
                select={id => {
                    if (id === "add") {
                        addProfile();
                    } else {
                        selectProfile(id);
                        rerender();
                    }
                }}
                isSelected={id => id === profile?.id}
                serialize={id => id}
                closeOnSelect
            />

            {profile && (
                <Card key={profile.id} defaultPadding>
                    <div style={column}>
                        <Heading>Profile name</Heading>
                        <TextInput value={profile.label} onChange={label => editProfile({ label })} />

                        <Section title="Rotation" hint="Choose if this profile takes part in the rotation and for how long." />
                        <div style={pair}>
                            <div style={{ display: "grid", gap: "0.4em" }}>
                                <Heading>In rotation</Heading>
                                <Button variant={profile.skip ? "secondary" : "primary"} onClick={() => editProfile({ skip: !profile.skip })}>
                                    {profile.skip ? "Skipped (click to include)" : "Included (click to skip)"}
                                </Button>
                            </div>
                            <SingleSetting
                                settingsKey="seconds"
                                label="Show for (seconds)"
                                hint="0 = use the default interval, minimum 5"
                                transform={parseNumber}
                                isValid={isSecondsValid}
                            />
                        </div>

                        <Section title="Preview" />
                        <ActivityPreview profile={profile} />

                        <ActivityEditor profile={profile} />

                        <Divider />
                        <Button variant="dangerSecondary" onClick={() => deleteProfile(profile)}>
                            Delete profile
                        </Button>
                    </div>
                </Card>
            )}
        </div>
    );
}

function ActivityEditor({ profile: s }: { profile: RpcProfile; }) {
    return (
        <div style={column}>
            <Section title="Activity" hint="What other people see: type, app name and the two text lines." />
            <SelectSetting
                settingsKey="type"
                label="Activity Type"
                options={[
                    { label: "Playing", value: ActivityType.PLAYING, default: true },
                    { label: "Streaming", value: ActivityType.STREAMING },
                    { label: "Listening", value: ActivityType.LISTENING },
                    { label: "Watching", value: ActivityType.WATCHING },
                    { label: "Competing", value: ActivityType.COMPETING }
                ]}
            />

            <PairSetting data={[
                { settingsKey: "appID", label: "Application ID (optional)", isValid: isAppIdValid },
                { settingsKey: "appName", label: "Application Name", hint: "Required: profiles without a name are never shown", isValid: makeValidator(128, true) },
            ]} />

            <PairSetting data={[
                { settingsKey: "details", label: "Detail (line 1)", isValid: maxLength128 },
                { settingsKey: "detailsURL", label: "Detail URL", isValid: isUrlValid },
            ]} />

            <PairSetting data={[
                { settingsKey: "state", label: "State (line 2)", isValid: maxLength128 },
                { settingsKey: "stateURL", label: "State URL", isValid: isUrlValid },
            ]} />

            <SingleSetting
                settingsKey="streamLink"
                label="Stream Link"
                hint="Twitch or YouTube link, only used when the type is Streaming"
                disabled={s.type !== ActivityType.STREAMING}
                isValid={isStreamLinkValid}
            />

            <PairSetting data={[
                {
                    settingsKey: "partySize",
                    label: "Party Size",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.type !== ActivityType.PLAYING,
                },
                {
                    settingsKey: "partyMaxSize",
                    label: "Maximum Party Size",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.type !== ActivityType.PLAYING,
                },
            ]} />

            <Divider />
            <Section title="Images" hint="Use a direct image link (for example i.imgur.com) or an asset key of your application." />

            <PairSetting data={[
                { settingsKey: "imageBig", label: "Large Image URL/Key", isValid: isImageKeyValid },
                { settingsKey: "imageBigTooltip", label: "Large Image Text", isValid: maxLength128 },
            ]} />
            <SingleSetting settingsKey="imageBigURL" label="Large Image clickable URL" isValid={isUrlValid} />

            <PairSetting data={[
                { settingsKey: "imageSmall", label: "Small Image URL/Key", isValid: isImageKeyValid },
                { settingsKey: "imageSmallTooltip", label: "Small Image Text", isValid: maxLength128 },
            ]} />
            <SingleSetting settingsKey="imageSmallURL" label="Small Image clickable URL" isValid={isUrlValid} />

            <Divider />
            <Section title="Buttons" hint="Up to two buttons, text maximum 31 characters." />

            <PairSetting data={[
                { settingsKey: "buttonOneText", label: "Button 1 Text", isValid: makeValidator(31) },
                { settingsKey: "buttonOneURL", label: "Button 1 URL", isValid: isUrlValid },
            ]} />
            <PairSetting data={[
                { settingsKey: "buttonTwoText", label: "Button 2 Text", isValid: makeValidator(31) },
                { settingsKey: "buttonTwoURL", label: "Button 2 URL", isValid: isUrlValid },
            ]} />

            <Divider />
            <Section title="Timestamp" hint="The elapsed or remaining time shown under the activity." />

            <SelectSetting
                settingsKey="timestampMode"
                label="Timestamp Mode"
                options={[
                    { label: "None", value: TimestampMode.NONE, default: true },
                    { label: "Since this profile became active", value: TimestampMode.NOW },
                    { label: "Same as your current time (not reset after 24h)", value: TimestampMode.TIME },
                    { label: "Custom", value: TimestampMode.CUSTOM }
                ]}
            />

            <PairSetting data={[
                {
                    settingsKey: "startTime",
                    label: "Start Timestamp (in milliseconds)",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.timestampMode !== TimestampMode.CUSTOM,
                },
                {
                    settingsKey: "endTime",
                    label: "End Timestamp (in milliseconds)",
                    transform: parseNumber,
                    isValid: isNumberValid,
                    disabled: s.timestampMode !== TimestampMode.CUSTOM,
                },
            ]} />
        </div>
    );
}