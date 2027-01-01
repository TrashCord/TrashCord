/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React, TextInput } from "@webpack/common";
import { _netApply, _netGetRtt, doGlobalResume, doGlobalStop, getMyVoiceGuildId, startAllRotators, startConsoleCleaner, startInvisibleWatcher, startNetGuard, startVoiceWatcher, stopAllRotators, stopConsoleCleaner, stopInvisibleWatcher, stopNetGuard, stopVoiceWatcher } from "./engine";
import { arFullData, arGetActive, arSaveData, bcrSaveData, downloadJSON } from "./media";
import { isEvalEntry, nickModeOf, nicksForGuild, parseLegacyStatuses, pronounsForGuild, scheduleGuildPronounsTick, scheduleNickTick, startGuildPronouns, startNickGuild, stopAllGuildPronouns, stopAllNicks, stopGuildPronouns, stopNickGuild, voiceOnly } from "./rotators";
import { colorFor, getMs, parseList, settings } from "./settings";
import type { GuildEntry, NickMode, SortMode, StatusEntry } from "./shared";
import { ACT, C, INACT, NM_COLOR, NM_LABEL, NM_NEXT, S, bcrIsValidHex, clanRejected, commit, emitNow, guildPronounsTimers, halted, newGuild, nickTimers, saveDataNow, syncGuildsFromDiscord } from "./shared";
import { Collapse, ConfirmBox, PanelInterval, PanelToggle, SectionHeader, StringList, useMore } from "./ui";

const MODES: NickMode[] = ["both", "custom", "global"];
const VOICE = "#7986cb";
const pill = (color: string, bg = "18", padding = "2px 9px", borderRadius = 5): React.CSSProperties => ({ padding, borderRadius, border: `1px solid ${color}44`, background: color + bg, color, cursor: "pointer", fontSize: 10, fontWeight: 800 });
const noBtn = (padding: string, borderRadius: number): React.CSSProperties => ({ ...pill("#9e9e9e", "", padding, borderRadius), border: "1px solid rgba(80,60,110,.4)", background: "rgba(15,5,35,.6)" });
const caption = (color: string, minWidth: number): React.CSSProperties => ({ fontSize: 9, fontWeight: 900, textTransform: "uppercase", letterSpacing: ".8px", color, minWidth });
const resetNick = { seqIndex: 0, lastNickVal: null }, resetPr = { guildPronounsSeqIdx: 0, guildPronounsLastVal: null };
const inVoiceOf = (g: GuildEntry) => getMyVoiceGuildId() === g.id;
const startNick = (g: GuildEntry) => { if (S.pluginActive && settings.store.nickEnabled && !nickTimers.has(g.id)) scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds)); };
const startPr = (g: GuildEntry) => { if (S.pluginActive && settings.store.serverPronounsEnabled && !guildPronounsTimers.has(g.id)) scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds)); };
const startGuild = (g: GuildEntry) => { if (S.pluginActive && g.enabled) { startNickGuild(g); startGuildPronouns(g); } };
const stopGuild = (g: GuildEntry) => { stopNickGuild(g.id); stopGuildPronouns(g.id); };
const startAllNicks = () => { if (S.pluginActive) S.guilds.filter(g => g.enabled).forEach(startNickGuild); };
const startAllPronouns = () => { if (S.pluginActive) S.guilds.forEach(startGuildPronouns); };
const forAll = (fn: (g: GuildEntry) => void) => { S.guilds.forEach(fn); commit(); };

function toggleGuild(g: GuildEntry) {
    g.enabled = !g.enabled;
    if (!g.enabled) stopGuild(g);
    else if (!voiceOnly(g) && !settings.store.globalSync) { startNick(g); startGuildPronouns(g); }
    commit();
}
function toggleNickActive(g: GuildEntry) {
    if (voiceOnly(g)) {
        g.nickVoiceEnabled = !g.nickVoiceEnabled;
        if (!g.nickVoiceEnabled) stopNickGuild(g.id);
        else if (inVoiceOf(g)) startNick(g);
    } else if (nickTimers.has(g.id)) stopNickGuild(g.id);
    else if (!settings.store.globalSync) startNick(g);
    commit();
}
function togglePronounsActive(g: GuildEntry) {
    if (voiceOnly(g)) {
        g.pronounsVoiceEnabled = !g.pronounsVoiceEnabled;
        if (!g.pronounsVoiceEnabled) stopGuildPronouns(g.id);
        else if (inVoiceOf(g)) startPr(g);
    } else {
        g.guildPronounsEnabled = !g.guildPronounsEnabled;
        if (!g.guildPronounsEnabled) stopGuildPronouns(g.id);
        else if (S.pluginActive) startGuildPronouns(g);
    }
    commit();
}
function toggleVoice(g: GuildEntry) {
    g.voiceActivated = !g.voiceActivated;
    if (!g.voiceActivated) startGuild(g);
    else if (!inVoiceOf(g)) stopGuild(g);
    commit();
}
const BULK: { label: string; color: string; minWidth: number; buttons: [string, string, string, (g: GuildEntry) => void, string?][] }[][] = [
    [{
        label: "Nicks", color: C.nick, minWidth: 48, buttons: [
            ["All Active Nicks", "All Active", ACT, g => {
                if (!g.enabled) return;
                if (voiceOnly(g)) { g.nickVoiceEnabled = true; if (inVoiceOf(g)) startNick(g); }
                else if (!settings.store.globalSync) startNick(g);
            }],
            ["All Inactive Nicks", "All Inactive", INACT, g => { stopNickGuild(g.id); if (g.voiceActivated) g.nickVoiceEnabled = false; }, "15"],
        ]
    }, {
        label: "Pronouns", color: C.pronoun, minWidth: 56, buttons: [
            ["All Active Pronouns", "All Active", ACT, g => {
                if (voiceOnly(g)) { g.pronounsVoiceEnabled = true; if (inVoiceOf(g) && pronounsForGuild(g).length) startPr(g); }
                else { g.guildPronounsEnabled = true; if (S.pluginActive) startGuildPronouns(g); }
            }],
            ["All Inactive Pronouns", "All Inactive", INACT, g => { stopGuildPronouns(g.id); if (voiceOnly(g)) g.pronounsVoiceEnabled = false; else g.guildPronounsEnabled = false; }, "15"],
        ]
    }],
    [{ label: "Nick Mode", color: C.nick, minWidth: 72, buttons: MODES.map(m => [`All Nick ${NM_LABEL[m]}`, `All ${NM_LABEL[m]}`, NM_COLOR[m], g => { Object.assign(g, resetNick, { nickMode: m }); }]) }],
    [{ label: "Pr Mode", color: C.pronoun, minWidth: 72, buttons: MODES.map(m => [`All Pr ${NM_LABEL[m]}`, `All ${NM_LABEL[m]}`, NM_COLOR[m], g => { Object.assign(g, resetPr, { guildPronounsMode: m }); }]) }],
    [{
        label: "Voice", color: VOICE, minWidth: 48, buttons: [
            ["All VC-Only", "All VC-Only", VOICE, g => { g.voiceActivated = true; stopGuild(g); }],
            ["All Always", "All Always", "#80cbc4", g => { g.voiceActivated = false; startGuild(g); }],
        ]
    }],
];
const ALL_ACTIONS: [string, React.ComponentProps<typeof Button>["variant"], string, string, string, (g: GuildEntry) => void][] = [
    ["Enable All", "positive", "Enable all servers?", ACT, "67,160,71", g => { if (!g.enabled) { g.enabled = true; startGuild(g); } }],
    ["Disable All", "secondary", "Disable all servers?", "#bdbdbd", "120,120,120", g => { g.enabled = false; stopGuild(g); }],
    ["Reset All Nicks", "dangerPrimary", "Reset ALL server nick lists?", INACT, "239,83,80", g => { Object.assign(g, resetNick, { nicks: [] }); }],
];
function SourceHeader({ label, color, mode, count, title, onMode, enabled, active, onActive }: { label: string; color: string; mode: NickMode; count: number; title: string; onMode: () => void; enabled: boolean; active: boolean; onActive: () => void }) {
    const c = active ? ACT : INACT, btn = { display: "flex", alignItems: "center", gap: 4, flexShrink: 0 };
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
            <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color }}>{label}</span>
            <div style={{ flex: 1, height: 1, background: `${color}22` }} />
            <span className="rs-count" style={{ background: `${color}18`, color }}>{count}</span>
            <button style={{ ...pill(NM_COLOR[mode], "18", "3px 9px", 6), ...btn }} title={title} onClick={onMode}>{NM_LABEL[mode]}</button>
            <button style={{ ...pill(c, active ? "20" : "15", "3px 9px", 6), ...btn, border: `1px solid ${c}${active ? "55" : "44"}`, cursor: enabled ? "pointer" : "not-allowed", opacity: enabled ? 1 : 0.4 }}
                onClick={() => { if (enabled) onActive(); }}>
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: c, display: "inline-block" }} />
                {enabled ? (active ? "Active" : "Inactive") : "Disabled"}
            </button>
        </div>
    );
}
function GuildCard({ g }: { g: GuildEntry }) {
    const { nickEnabled, serverPronounsEnabled, voiceActivateEnabled, voiceActivateGlobal } = settings.store;
    const color = colorFor(g.id), running = nickTimers.has(g.id) && nickEnabled, byVoice = voiceOnly(g);
    const mode = nickModeOf(g), prMode: NickMode = g.guildPronounsMode ?? "custom";
    const nickCount = mode === "custom" ? g.nicks.length : nicksForGuild(g).length;
    const local = g.guildPronouns ?? [], prCount = pronounsForGuild(g).length, pool = S.globalGuildPronouns.length;
    const badge = (m: NickMode, text: string) => <span className="rs-badge" style={{ background: `${NM_COLOR[m]}30`, color: NM_COLOR[m], border: `1px solid ${NM_COLOR[m]}55` }}>{NM_LABEL[m]} · {text}</span>;
    return (
        <div className="rs-card" style={{ borderColor: (g.enabled && nickEnabled) ? `${color}60` : "rgba(124,77,255,.2)" }}>
            <div className="rs-card-header">
                <div className="rs-card-left">
                    <div className="rs-dot" title={g.id} style={{ width: 8, height: 8, background: running ? color : "#2a1a4a", cursor: "help", flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <span className="rs-server-name" title={g.name}>{g.name}</span>
                        <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 3, marginTop: 2 }}>
                            {badge(mode, `${nickCount}n`)}
                            {g.guildPronounsEnabled && badge(prMode, `${prCount}pr`)}
                            {g.manual && <span className="rs-badge" style={{ background: "rgba(120,120,120,.2)", color: "#bdbdbd", border: "1px solid rgba(120,120,120,.35)" }}>manual</span>}
                        </div>
                    </div>
                </div>
                <div className="rs-actions">
                    {voiceActivateEnabled && !voiceActivateGlobal && (
                        <button
                            style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 6, border: `1px solid ${g.voiceActivated ? VOICE + "55" : "rgba(80,60,110,.3)"}`, background: g.voiceActivated ? VOICE + "22" : "rgba(15,5,35,.5)", color: g.voiceActivated ? VOICE : "#5a4a7a", cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0 }}
                            title="Toggle: Voice-only activates nicks+pronouns only when in this server's voice"
                            onClick={() => toggleVoice(g)}>
                            🔊 {g.voiceActivated ? "VC-only" : "Always"}
                        </button>
                    )}
                    <Button size="small" variant={g.enabled ? "positive" : "secondary"} className="rs-btn-sm" onClick={() => toggleGuild(g)}>{g.enabled ? "ON" : "OFF"}</Button>
                    {g.manual && <button className="rs-del-btn" onClick={() => { stopGuild(g); S.guilds = S.guilds.filter(x => x.id !== g.id); commit(); }}>&#10005;</button>}
                </div>
            </div>
            {g.enabled && (
                <div className="rs-nick-expand">
                    <SourceHeader label="Nicks" color={NM_COLOR[mode]} mode={mode} count={nickCount} title="Cycle: Custom → Global → Both"
                        onMode={() => { Object.assign(g, resetNick, { nickMode: NM_NEXT[mode] }); commit(); }}
                        enabled={nickEnabled} active={byVoice ? g.nickVoiceEnabled : running} onActive={() => toggleNickActive(g)} />
                    <div className="rs-hint" style={{ marginBottom: 5, color: NM_COLOR[mode] }}>
                        {mode === "custom" ? "Server-specific nicks only (falls back to global if empty)" : mode === "global" ? "Global pool only" : "Global pool + server-specific, merged"}
                    </div>
                    {mode === "global"
                        ? <div className="rs-hint">Using global pool (<b style={{ color: C.nick }}>{S.globalNicks.length} nicks</b>). Switch to Custom or Both to add server-specific nicks.</div>
                        : <StringList items={g.nicks} color={color} placeholder="Add a custom nick for this server..." clearMsg={`Clear all custom nicks for ${g.name}?`}
                            onChange={(nicks, reset) => { Object.assign(g, { nicks }, reset && resetNick); commit(); }}
                            empty={<span className="rs-empty">{mode === "custom" ? `No custom nicks - using global pool (${S.globalNicks.length}).` : "No custom nicks yet."}</span>} />}
                    <div style={{ marginTop: 8, borderTop: `1px solid ${C.pronoun}22`, paddingTop: 7 }}>
                        <SourceHeader label="Pronouns" color={C.pronoun} mode={prMode} count={prCount} title="Cycle pronoun‑source mode: Custom → Global → Both"
                            onMode={() => { Object.assign(g, resetPr, { guildPronounsMode: NM_NEXT[prMode] }); commit(); }}
                            enabled={serverPronounsEnabled} active={byVoice ? g.pronounsVoiceEnabled : g.guildPronounsEnabled} onActive={() => togglePronounsActive(g)} />
                        {prMode === "custom" && local.length === 0 && prCount > 0 && (
                            <div className="rs-hint" style={{ marginBottom: 4, color: C.pronoun }}>No local entries - using {prCount} from the global pronoun pool.</div>
                        )}
                        {prMode === "global" && (
                            <div className="rs-hint" style={{ marginBottom: 4, color: NM_COLOR.global }}>Using global pool only (<b>{pool} entries</b>). Switch to Custom or Both to use local.</div>
                        )}
                        {prMode === "both" && (
                            <div className="rs-hint" style={{ marginBottom: 4, color: NM_COLOR.both }}>Merged: {pool} global + {local.length} local = <b>{prCount} total</b>.</div>
                        )}
                        {prCount === 0 && (
                            <div className="rs-empty" style={{ marginBottom: 4 }}>No pronouns set - add local entries or fill the global pronoun pool above.</div>
                        )}
                        <StringList items={local} color={C.pronoun} max={40} height={130} rowStyle={{ marginTop: 4 }} placeholder="Add a pronoun for this server (max 40)..." clearMsg={`Clear all local pronouns for ${g.name}?`}
                            onChange={(guildPronouns, reset) => { Object.assign(g, { guildPronouns }, reset && resetPr); commit(); }} />
                    </div>
                </div>
            )}
        </div>
    );
}
const SORTS: Record<SortMode, (a: GuildEntry, b: GuildEntry) => number> = {
    enabled: (a, b) => Number(b.enabled) - Number(a.enabled),
    name: (a, b) => a.name.localeCompare(b.name),
    nicks: (a, b) => b.nicks.length - a.nicks.length,
    pronouns: (a, b) => (b.guildPronouns?.length ?? 0) - (a.guildPronouns?.length ?? 0),
    running: (a, b) => Number(nickTimers.has(b.id)) - Number(nickTimers.has(a.id)),
};
function ServerList() {
    const [filter, setFilter] = React.useState("");
    const [sort, setSort] = React.useState<SortMode>("enabled");
    const q = filter.toLowerCase();
    const sorted = S.guilds.filter(g => !q || g.name.toLowerCase().includes(q) || g.id.includes(q)).sort(SORTS[sort]);
    const { limit, onScroll } = useMore(sorted.length);
    return (
        <>
            <div className="rs-toolbar">
                <TextInput placeholder="Filter servers..." value={filter} onChange={setFilter} />
                {(Object.keys(SORTS) as SortMode[]).map(m => (
                    <button key={m} className="rs-sort-btn"
                        style={{ background: sort === m ? "rgba(124,77,255,.35)" : "rgba(124,77,255,.1)", border: "1px solid rgba(124,77,255,.25)", color: sort === m ? "#e8d5ff" : "#757575", cursor: "pointer" }}
                        onClick={() => setSort(m)}>{m}</button>
                ))}
            </div>
            {sorted.length === 0 && <div className="rs-empty">No servers found.</div>}
            <div style={{ maxHeight: 520, overflowY: "auto", paddingRight: 2 }} onScroll={onScroll}>
                {sorted.slice(0, limit).map(g => <GuildCard key={g.id} g={g} />)}
            </div>
        </>
    );
}
function ManualAdd() {
    const [id, setId] = React.useState("");
    const [name, setName] = React.useState("");
    const add = () => {
        const v = id.trim();
        if (!/^\d{17,20}$/.test(v) || S.guilds.some(g => g.id === v)) return;
        S.guilds.push(newGuild(v, name.trim() || v, true));
        setId(""); setName(""); commit();
    };
    return (
        <div className="rs-manual-add">
            <div className="rs-manual-add-title">Add server manually</div>
            <div style={{ display: "flex", gap: 6 }}>
                <TextInput placeholder="Server ID (17-20 digits)" value={id} onChange={setId} style={{ flex: 1 }} />
                <TextInput placeholder="Label (optional)" value={name} onChange={setName} style={{ flex: 1 }} />
                <Button size="small" variant="primary" className="rs-btn-sm" onClick={add}>Add</Button>
            </div>
        </div>
    );
}
function BulkActions() {
    const [confirm, setConfirm] = React.useState<[string, (g: GuildEntry) => void] | null>(null);
    return (
        <div style={{ display: "flex", flexDirection: "column" as const, gap: 5, marginBottom: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(124,77,255,.18)", background: "rgba(10,5,30,.5)" }}>
            {confirm && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 8px", borderRadius: 6, background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.3)" }}>
                    <span style={{ flex: 1, fontSize: 11, color: "#ef9a9a", fontWeight: 700 }}>Apply "{confirm[0]}" to all servers?</span>
                    <button onClick={() => { forAll(confirm[1]); setConfirm(null); }} style={pill(ACT, "18", "2px 10px")}>Yes</button>
                    <button onClick={() => setConfirm(null)} style={noBtn("2px 10px", 5)}>No</button>
                </div>
            )}
            {BULK.map((row, i) => (i < 3 || (settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal)) && (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
                    {row.map((s, j) => (
                        <React.Fragment key={s.label}>
                            {j > 0 && <div style={{ width: 1, height: 14, background: "rgba(124,77,255,.25)" }} />}
                            <span style={caption(s.color, s.minWidth)}>{s.label}</span>
                            {s.buttons.map(([name, label, color, fn, bg]) => <button key={name} onClick={() => setConfirm([name, fn])} style={pill(color, bg)}>{label}</button>)}
                        </React.Fragment>
                    ))}
                </div>
            ))}
        </div>
    );
}
function AllServers() {
    const [confirm, setConfirm] = React.useState("");
    return (
        <div style={{ display: "flex", gap: 6, marginTop: 7, flexWrap: "wrap" as const, alignItems: "center" }}>
            {ALL_ACTIONS.map(([label, variant, question, color, rgb, fn]) => confirm === label
                ? <div key={label} style={{ display: "flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, background: `rgba(${rgb},.1)`, border: `1px solid rgba(${rgb},.3)` }}>
                    <span style={{ fontSize: 11, color, fontWeight: 700 }}>{question}</span>
                    <button onClick={() => { forAll(fn); setConfirm(""); }} style={pill(color, "18", "1px 8px", 4)}>Yes</button>
                    <button onClick={() => setConfirm("")} style={noBtn("1px 8px", 4)}>No</button>
                </div>
                : <Button key={label} variant={variant} onClick={() => setConfirm(label)} className="rs-btn-sm">{label}</Button>)}
        </div>
    );
}
export function NicksTab() {
    const s = settings.store, voice = s.voiceActivateEnabled;
    const state = (on: boolean) => <b style={{ color: on ? C.enabled : "#ef9a9a" }}>{on ? "on" : "off"}</b>;
    return (
        <div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Server Nicknames" color={C.nick}
                    enabled={s.nickEnabled} onToggleEnabled={v => { s.nickEnabled = v; if (v) startAllNicks(); else stopAllNicks(); }}
                    rndValue={s.nickRandomize} onToggleRnd={v => { s.nickRandomize = v; }}
                    enableColor={C.nick}
                />
                <PanelInterval label="Nickname Interval" description="Seconds between nickname changes per server (ignored when Master Sync is ON)"
                    storeKey="nickIntervalSeconds" disabled={s.globalSync} onApply={() => { stopAllNicks(); startAllNicks(); }} />
                <div className="rs-hint" style={{ marginTop: 5 }}>
                    Nick source mode per server - <b style={{ color: NM_COLOR.custom }}>Custom</b>: server-specific only · <b style={{ color: NM_COLOR.global }}>Global</b>: shared pool · <b style={{ color: NM_COLOR.both }}>Both</b>: merged
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Server Pronouns" color={C.pronoun}
                    enabled={s.serverPronounsEnabled} onToggleEnabled={v => { s.serverPronounsEnabled = v; if (v) startAllPronouns(); else stopAllGuildPronouns(); }}
                    rndValue={s.serverPronounsRandomize} onToggleRnd={v => { s.serverPronounsRandomize = v; }}
                    enableColor={C.pronoun}
                />
                <PanelInterval label="Pronouns Interval" description="Seconds between pronoun changes per server (ignored when Master Sync is ON)"
                    storeKey="serverPronounsIntervalSeconds" disabled={s.globalSync} onApply={() => { stopAllGuildPronouns(); startAllPronouns(); }} />
                <div className="rs-hint" style={{ marginTop: 5 }}>Each server can have its own pronoun list. Servers with no local entries fall back to the <b style={{ color: C.pronoun }}>Global Pronoun Pool</b>.</div>
                <div className="rs-warn-box" style={{ marginTop: 6 }}>
                    ⚠️ Server pronouns use <b>/users/@me/guilds/&#123;id&#125;/profile</b> - Discord may return 403/404 on servers where this is restricted. 429 errors in console during cycles are expected and handled automatically.
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8, border: "1.5px solid rgba(121,134,203,.3)", background: "rgba(10,10,40,.5)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                    <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color: VOICE }}>Voice Activation</span>
                    <div style={{ flex: 1, height: 1, background: "rgba(121,134,203,.2)" }} />
                    <button
                        style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 10px", borderRadius: 6, border: `1px solid ${voice ? VOICE + "55" : "rgba(80,60,110,.3)"}`, background: voice ? VOICE + "20" : "rgba(15,5,35,.5)", color: voice ? VOICE : "#5a4a7a", cursor: "pointer", fontSize: 11, fontWeight: 800 }}
                        onClick={() => { s.voiceActivateEnabled = !voice; if (S.pluginActive) { stopVoiceWatcher(); if (voice) startAllRotators(); else if (!halted()) startVoiceWatcher(); } emitNow(); }}>
                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: voice ? VOICE : "#3a2a5a", display: "inline-block" }} />
                        {voice ? "Enabled" : "Disabled"}
                    </button>
                </div>
                {voice && (
                    <div style={{ display: "flex", flexDirection: "column" as const, gap: 4 }}>
                        <PanelToggle label="Global Voice" description="Join ANY voice/call/DM → start ALL enabled server nick+pronoun cycles. Leave → stop all. Overrides per-server."
                            value={s.voiceActivateGlobal} color={VOICE}
                            onChange={v => { s.voiceActivateGlobal = v; if (S.pluginActive) startAllRotators(); }} />
                        <div className="rs-hint">
                            {s.voiceActivateGlobal
                                ? "Global: all server nicks+pronouns activate on any voice join, deactivate on leave."
                                : "Per-server: use the 🔊 VC-only / Always button (left of ON/OFF) on each server card to set its mode."
                            }
                        </div>
                    </div>
                )}
            </div>
            <Collapse title="Global nick pool" color={C.nick} badge={S.globalNicks.length}>
                <StringList items={S.globalNicks} onChange={v => { S.globalNicks = v; commit(); }} color={C.nick} clearTop rowStyle={{ marginTop: 5, marginBottom: 10 }}
                    placeholder="Add to global nick pool..." clearMsg="Clear all global nicks?" empty={<span className="rs-empty">No shared nicks yet.</span>}
                    hint={<div className="rs-hint" style={{ marginBottom: 5 }}>Shared nicknames for servers in <b style={{ color: NM_COLOR.global }}>Global</b> or <b style={{ color: NM_COLOR.both }}>Both</b> mode. Drag to reorder, click to edit.</div>} />
            </Collapse>
            <Collapse title="Global pronoun pool" color={C.pronoun} badge={S.globalGuildPronouns.length}>
                <StringList items={S.globalGuildPronouns} onChange={v => { S.globalGuildPronouns = v; commit(); }} color={C.pronoun} max={40} clearTop rowStyle={{ marginTop: 5, marginBottom: 10 }}
                    placeholder="Add to global pronoun pool (max 40)..." clearMsg="Clear all global pronouns?" empty={<span className="rs-empty">No global pronouns yet.</span>}
                    hint={<div className="rs-hint" style={{ marginBottom: 5 }}>Fallback pool for servers with no local pronouns. Drag to reorder, click to edit.</div>} />
            </Collapse>
            <Collapse title="Bulk actions (all servers)" color="#9c67ff"><BulkActions /></Collapse>
            <ServerList />
            <ManualAdd />
            <AllServers />
            <div className="rs-hint" style={{ marginTop: 6 }}>
                Nicks: {state(s.nickEnabled)} · {nickTimers.size} running · {S.guilds.filter(g => g.enabled).length} servers enabled
                <br />Pronouns: {state(s.serverPronounsEnabled)} · {guildPronounsTimers.size} running · {s.serverPronounsIntervalSeconds}s interval
            </div>
        </div>
    );
}
function ThresholdInput({ storeKey, fallback, width, rgb, onApply }: { storeKey: "netGuardRttThreshold" | "consoleCleanThreshold"; fallback: number; width: number; rgb: string; onApply?: () => void }) {
    const [val, setVal] = React.useState(String(threshold(storeKey, fallback)));
    const save = () => { const n = Math.max(50, parseFloat(val) || fallback); settings.store[storeKey] = n; setVal(String(n)); onApply?.(); emitNow(); };
    return <input type="number" min={50} value={val} onChange={e => setVal(e.target.value)} onBlur={save}
        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") save(); }}
        style={{ width, background: "rgba(10,0,30,.7)", border: `1px solid rgba(${rgb},.35)`, borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "2px 7px", outline: "none", textAlign: "center" }} />;
}
const threshold = (key: "netGuardRttThreshold" | "consoleCleanThreshold", fallback: number) => Math.max(50, Number(settings.store[key]) || fallback);
export function StopAllPanel() {
    const [durVal, setDurVal] = React.useState("30");
    const [durUnit, setDurUnit] = React.useState<"s" | "m" | "h">("m");
    const [now, setNow] = React.useState(Date.now());
    const stopped = S.isManualStop || S.wasInvisible;
    React.useEffect(() => {
        if (!S.globalStopEndTime) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [S.globalStopEndTime]);
    function toMs(): number {
        const n = Math.max(1, parseFloat(durVal) || 1);
        if (durUnit === "h") return n * 3600000;
        if (durUnit === "m") return n * 60000;
        return n * 1000;
    }
    function remaining(): string {
        if (!S.globalStopEndTime) return "";
        const diff = S.globalStopEndTime - now;
        if (diff <= 0) return "";
        const s = Math.ceil(diff / 1000);
        if (s < 60) return `${s}s`;
        const m = Math.floor(s / 60); const rs = s % 60;
        if (m < 60) return `${m}m ${rs}s`;
        const h = Math.floor(m / 60); const rm = m % 60;
        return `${h}h ${rm}m`;
    }
    const rem = remaining();
    const invisPaused = S.wasInvisible && !S.isManualStop;
    return (
        <div style={{ marginTop: 10 }}>
            <div className="rs-divider" style={{ margin: "8px 0" }} />
            <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: "#e57373", marginBottom: 6 }}>Rotator Control</div>
            {stopped && (
                <div style={{ padding: "7px 11px", borderRadius: 8, background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.35)", marginBottom: 8, fontSize: 11, color: "#ef9a9a", lineHeight: 1.6 }}>
                    {invisPaused
                        ? "⛔ All rotators paused - invisible status detected. They will resume when you become visible."
                        : rem
                            ? `⏸ All rotators stopped - resuming in ${rem}.`
                            : "⏸ All rotators manually stopped. Press Resume to restart."
                    }
                </div>
            )}
            {!stopped && (
                <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" as const, marginBottom: 8 }}>
                    <span style={{ fontSize: 11, color: "#9e9e9e" }}>Stop for:</span>
                    <input type="number" min={1} value={durVal}
                        onChange={e => setDurVal(e.target.value)}
                        onFocus={e => e.target.select()}
                        onKeyDown={e => e.stopPropagation()}
                        style={{ width: 56, background: "rgba(10,0,30,.7)", border: "1px solid rgba(239,83,80,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "3px 7px", outline: "none", textAlign: "center" }} />
                    {(["s", "m", "h"] as const).map(u => (
                        <button key={u} onClick={() => setDurUnit(u)}
                            style={{ padding: "3px 9px", borderRadius: 5, fontSize: 11, fontWeight: 700, cursor: "pointer", border: `1px solid ${durUnit === u ? "rgba(239,83,80,.6)" : "rgba(239,83,80,.25)"}`, background: durUnit === u ? "rgba(239,83,80,.18)" : "rgba(10,0,30,.6)", color: durUnit === u ? "#ef9a9a" : "#5a4a7a" }}>
                            {u}
                        </button>
                    ))}
                    <button onClick={() => { doGlobalStop(toMs()); emitNow(); }}
                        style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(239,83,80,.4)", background: "rgba(239,83,80,.15)", color: "#ef9a9a" }}>
                        ⏹ Stop
                    </button>
                    <button onClick={() => { doGlobalStop(null); emitNow(); }}
                        style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(171,71,188,.45)", background: "rgba(171,71,188,.14)", color: "#ce93d8" }}>
                        ⏹ Stop ∞
                    </button>
                </div>
            )}
            <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" as const }}>
                {stopped && !invisPaused && (
                    <button onClick={() => { doGlobalResume(); emitNow(); }}
                        style={{ padding: "4px 14px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(67,160,71,.5)", background: "rgba(67,160,71,.15)", color: "#81c784" }}>
                        ▶ Resume Now
                    </button>
                )}
                <Button variant="primary" onClick={() => { if (!S.isManualStop && !S.wasInvisible) { startAllRotators(); emitNow(); } }} className="rs-btn-sm"
                    style={{ opacity: (S.isManualStop || S.wasInvisible) ? 0.4 : 1 }}>
                    ↺ Restart All Rotators
                </Button>
                <span className="rs-hint">Use after changing interval values in other tabs.</span>
            </div>
        </div>
    );
}
export function NetGuardCard() {
    const enabled = settings.store.netGuardEnabled;
    const rtt = _netGetRtt();
    const th = threshold("netGuardRttThreshold", 200);
    const [statusColor, statusLabel] = rtt === 0 ? ["#9e9e9e", "unknown (no API)"]
        : S.netGuardPaused ? ["#ef9a9a", `PAUSED - ${rtt}ms`]
        : S.netGuardMultiplier > 1 ? ["#faa61a", `SLOW ×${S.netGuardMultiplier} - ${rtt}ms`]
        : ["#66bb6a", `${rtt}ms`];
    return (
        <div className="rs-data-card" style={{ borderColor: "rgba(38,198,218,.28)" }}>
            <div className="rs-data-title" style={{ color: "#26c6da" }}>Network Guard</div>
            <div className="rs-data-desc" style={{ marginBottom: 7 }}>Slows (×3–×5) or pauses rotators when RTT is high - reduces rate-limit spam on bad connections.</div>
            <PanelToggle label="Network Guard" color="#26c6da"
                description={enabled ? `Slow ×3 above threshold · Slow ×5 above 1.5× · Pause above 2.5×` : "All rotators run at full speed regardless of connection"}
                value={enabled}
                onChange={v => {
                    settings.store.netGuardEnabled = v;
                    if (v) startNetGuard();
                    else { stopNetGuard(); if (!S.isManualStop && !S.wasInvisible && S.pluginActive) startAllRotators(); }
                }} />
            {enabled && (
                <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 11, color: "#9e9e9e", flexShrink: 0 }}>RTT threshold:</span>
                        <ThresholdInput storeKey="netGuardRttThreshold" fallback={200} width={62} rgb="38,198,218" onApply={_netApply} />
                        <span style={{ fontSize: 11, color: "#9e9e9e" }}>ms</span>
                        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}>
                            <div style={{ width: 7, height: 7, borderRadius: "50%", background: statusColor, flexShrink: 0 }} />
                            <span style={{ fontSize: 11, color: statusColor, fontFamily: "monospace" }}>{statusLabel}</span>
                        </div>
                    </div>
                    <div style={{ fontSize: 10, color: "#5a8a9a", lineHeight: 1.5 }}>
                        {`Slow ×3 at >${th}ms · Slow ×5 at >${Math.round(th * 1.5)}ms · Pause at >${Math.round(th * 2.5)}ms`}
                    </div>
                </div>
            )}
        </div>
    );
}
export function ConsoleCleanerCard() {
    const enabled = settings.store.consoleCleanerEnabled;
    const th = threshold("consoleCleanThreshold", 500);
    const pct = Math.min(100, Math.round((S._consoleErrCount / th) * 100));
    const barColor = pct > 80 ? "#ef9a9a" : pct > 50 ? "#faa61a" : "#66bb6a";
    return (
        <div className="rs-data-card" style={{ borderColor: "rgba(102,187,106,.28)" }}>
            <div className="rs-data-title" style={{ color: "#66bb6a" }}>Console Cleaner</div>
            <div className="rs-data-desc" style={{ marginBottom: 7 }}>
                Clears the console when JS errors/warns (console.error/warn + unhandled rejections) exceed the threshold - prevents Discord crash from log overflow.
            </div>
            <PanelToggle label="Auto-Clear Console" color="#66bb6a"
                description={enabled ? `Clears at ${th} JS errors/warns` : "Console grows unbounded"}
                value={enabled}
                onChange={v => {
                    settings.store.consoleCleanerEnabled = v;
                    if (v) startConsoleCleaner(); else stopConsoleCleaner();
                }} />
            {enabled && (
                <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 11, color: "#9e9e9e", flexShrink: 0 }}>Clear at:</span>
                        <ThresholdInput storeKey="consoleCleanThreshold" fallback={500} width={70} rgb="102,187,106" />
                        <span style={{ fontSize: 11, color: "#9e9e9e" }}>JS errors</span>
                        <button onClick={() => { console.clear(); S._consoleErrCount = 0; emitNow(); }}
                            style={{ marginLeft: "auto", padding: "3px 10px", borderRadius: 5, fontSize: 11, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(102,187,106,.4)", background: "rgba(102,187,106,.12)", color: "#66bb6a" }}>
                            Clear Now
                        </button>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <span style={{ fontSize: 10, color: "#9e9e9e" }}>JS errors since last clear</span>
                            <span style={{ fontSize: 10, fontFamily: "monospace", color: barColor }}>{S._consoleErrCount} / {th}</span>
                        </div>
                        <div style={{ height: 4, borderRadius: 2, background: "rgba(255,255,255,.08)", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: barColor, borderRadius: 2 }} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
export function DataTab() {
    const [importMsg, setImportMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
    const [confirmReset, setConfirmReset] = React.useState(false);
    const isGlobalSync = settings.store.globalSync;
    async function doExport() {
        const avatars = await Promise.all(S.arAvatars.map(async e => { const { stored, ...rest } = e; return { ...rest, data: await arFullData(e) }; }));
        downloadJSON(`rotator-suite-${new Date().toISOString().slice(0, 10)}.json`, {
            exportedAt: new Date().toISOString(), createdAt: S.storeCreatedAt,
            globalNicks: S.globalNicks, guilds: S.guilds, bioEntries: S.bioEntries, pronounsList: S.pronounsList, statusEntries: S.statusEntries, statusPresets: S.statusPresets, clanIds: S.clanIds,
            statusSeqIdx: S.statusSeqIdx, clanSeqIdx: S.clanSeqIdx, bioSeqIdx: S.bioSeqIdx, prSeqIdx: S.prSeqIdx,
            globalNickEntries: S.globalNickEntries, globalNickSeqIdx: S.globalNickSeqIdx, globalGuildPronouns: S.globalGuildPronouns,
            avatars, avatarSeqIndex: S.arSeqIndex,
            bannerFavorites: S.bcrFavorites,
            bannerMode: settings.store.bannerMode,
            bannerIntervalSeconds: settings.store.bannerIntervalSeconds,
            bannerHueRadius: settings.store.bannerHueRadius,
            bannerCustomBaseColor: settings.store.bannerCustomBaseColor,
            bannerShowToast: settings.store.bannerShowToast,
            bannerShowCurrentColor: settings.store.bannerShowCurrentColor,
        });
    }
    function resetPositions() {
        clanRejected.clear();
        S.statusSeqIdx = S.clanSeqIdx = S.bioSeqIdx = S.prSeqIdx = S.globalNickSeqIdx = 0;
        S.statusLastVal = S.clanLastVal = S.bioLastVal = S.prLastVal = S.globalNickLastVal = null;
    }
    const flash = (ok: boolean, text: string) => { setImportMsg({ ok, text }); setTimeout(() => setImportMsg(null), 5000); };
    function doImport() {
        const inp = Object.assign(document.createElement("input"), { type: "file", accept: ".json" });
        inp.onchange = async () => {
            const file = inp.files?.[0]; if (!file) return;
            try {
                const p = JSON.parse(await file.text());
                if (Array.isArray(p.globalNicks)) S.globalNicks = p.globalNicks;
                if (Array.isArray(p.guilds)) S.guilds = p.guilds.map((g: any) => ({ ...g, nickMode: g.nickMode ?? (g.useGlobal ? "global" : "custom"), lastNickVal: null, nickVoiceEnabled: g.nickVoiceEnabled ?? g.enabled, pronounsVoiceEnabled: g.pronounsVoiceEnabled ?? g.guildPronounsEnabled }));
                if (Array.isArray(p.bioEntries)) S.bioEntries = p.bioEntries;
                if (typeof p.pronounsList === "string") S.pronounsList = p.pronounsList;
                if (Array.isArray(p.statusEntries)) S.statusEntries = p.statusEntries.filter((e: StatusEntry) => !isEvalEntry(e));
                else if (typeof p.statuses === "string") S.statusEntries = parseLegacyStatuses(p.statuses);
                if (Array.isArray(p.statusPresets)) S.statusPresets = p.statusPresets;
                if (Array.isArray(p.clanIds)) S.clanIds = p.clanIds;
                resetPositions();
                if (Array.isArray(p.globalNickEntries)) S.globalNickEntries = p.globalNickEntries;
                if (Array.isArray(p.globalGuildPronouns)) S.globalGuildPronouns = p.globalGuildPronouns;
                if (Array.isArray(p.avatars)) {
                    S.arAvatars = p.avatars.filter((a: any) => typeof a.id === "string" && typeof a.label === "string" && typeof a.data === "string");
                    S.arSeqIndex = typeof p.avatarSeqIndex === "number" ? p.avatarSeqIndex : 0;
                    S.arShuffleQueue = [];
                    await arSaveData();
                }
                if (Array.isArray(p.bannerFavorites)) {
                    S.bcrFavorites = p.bannerFavorites.filter((x: any) => typeof x === "string" && bcrIsValidHex(x));
                    S.bcrUsedFavs = []; await bcrSaveData();
                }
                for (const [k, type] of Object.entries({ bannerMode: "string", bannerIntervalSeconds: "number", bannerHueRadius: "number", bannerCustomBaseColor: "string", bannerShowToast: "boolean", bannerShowCurrentColor: "boolean" }))
                    if (typeof p[k] === type && (k !== "bannerCustomBaseColor" || bcrIsValidHex(p[k]))) settings.store[k] = p[k];
                await saveDataNow(); startAllRotators();
                const d = p.exportedAt ? new Date(p.exportedAt).toLocaleString() : "unknown";
                flash(true, `Imported successfully (exported ${d})`); emitNow();
            } catch {
                flash(false, "Import failed - invalid or corrupt JSON");
            }
        };
        inp.click();
    }
    function doResetAll() {
        stopAllRotators();
        S.globalNicks = []; S.guilds = []; S.bioEntries = [];
        S.pronounsList = ""; S.statusEntries = []; S.statusPresets = []; S.clanIds = [];
        resetPositions();
        S.globalNickEntries = [];
        S.globalGuildPronouns = [];
        S.arAvatars = []; S.arSeqIndex = 0; S.arShuffleQueue = [];
        S.bcrFavorites = []; S.bcrUsedFavs = []; S.bcrCurrentColor = null;
        S.storeCreatedAt = new Date().toISOString();
        S.cachedClanGuilds = []; S.lastClanFetch = 0;
        syncGuildsFromDiscord();
        arSaveData(); bcrSaveData(); startAllRotators(); commit(); setConfirmReset(false);
    }
    const activeLabels = [
        settings.store.statusEnabled && "Status",
        settings.store.clanEnabled && "Clan",
        settings.store.profileBioEnabled && "Bio",
        settings.store.profilePronounsEnabled && "Pronouns",
        settings.store.globalNickEnabled && "Display Name",
        settings.store.nickEnabled && S.guilds.some(g => g.enabled) && "Server Nicks",
        S.guilds.some(g => g.guildPronounsEnabled && (g.guildPronouns?.length ?? 0) > 0) && "Server Pronouns",
        settings.store.avatarEnabled && arGetActive().length > 0 && "Avatar",
        settings.store.bannerEnabled && "ColorBanner",
    ].filter(Boolean) as string[];
    return (
        <div>
            <div className="rs-data-card rs-master-box">
                <div className="rs-data-title">Master Sync</div>
                <div style={{ marginBottom: 7, fontSize: 11, color: "#9e9e9e", lineHeight: 1.5 }}>
                    <b style={{ color: "#f0eaff" }}>ON:</b> all rotators fire together every N seconds. Clan always runs independently.
                    <br /><b style={{ color: "#f0eaff" }}>OFF:</b> each rotator uses its own timer. Changes apply immediately.
                </div>
                <PanelToggle label="Master Sync" description={isGlobalSync ? `All rotators fire every ${settings.store.globalSyncSeconds}s` : "Each rotator runs on its own independent timer"} value={isGlobalSync} color={C.data}
                    onChange={v => { settings.store.globalSync = v; if (S.pluginActive) startAllRotators(); }} />
                <PanelInterval label="Master Sync Interval" description="Unified interval in seconds (only used when Master Sync is ON)"
                    storeKey="globalSyncSeconds" disabled={!isGlobalSync}
                    onApply={() => { if (S.pluginActive && isGlobalSync) startAllRotators(); }} />
                {isGlobalSync && settings.store.globalNickEnabled && parseFloat(settings.store.globalSyncSeconds) < 429 && (
                    <div className="rs-warn-box" style={{ marginTop: 5 }}>
                        ⚠️ Master Sync interval ({settings.store.globalSyncSeconds}s) is below 429s while Display Name rotation is enabled. Display name changes are automatically throttled to 1 per 429s to avoid rate limits - but going below 429s here is not recommended and may cause repeated 429 errors on /users/@me.
                    </div>
                )}
                <div className="rs-divider" style={{ margin: "8px 0" }} />
                <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: "#ab47bc", marginBottom: 5 }}>Random Behavior</div>
                <PanelToggle label="No-Duplicate Random" description="Never pick the same entry twice in a row (applies to all rotators)" value={settings.store.noDuplicateRandom}
                    onChange={v => { settings.store.noDuplicateRandom = v; }} />
                <div className="rs-divider" style={{ margin: "8px 0" }} />
                <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: "#9e9e9e", marginBottom: 5 }}>Misc</div>
                <PanelToggle label="Show User Area Button" description="Show the Rotator Suite button in the bottom-left user area" value={settings.store.showButton}
                    onChange={v => { settings.store.showButton = v; }} />
                <PanelToggle label="Show Header Bar Button" description="Show the Rotator Suite button in the Discord header bar (top-right, near inbox)" value={settings.store.showHeaderButton}
                    onChange={v => { settings.store.showHeaderButton = v; }} />
                <PanelToggle label="Console Logs" description="Print all rotator activity and errors to the browser console (F12)" value={settings.store.enableLogs}
                    onChange={v => { settings.store.enableLogs = v; }} />
                <PanelToggle label="Stop When Invisible" description="Automatically pause all rotators when your status is set to Invisible (resumes on visible)" value={settings.store.stopOnInvisible}
                    onChange={v => { settings.store.stopOnInvisible = v; if (v || settings.store.noStartInvisible) startInvisibleWatcher(); else stopInvisibleWatcher(); }} />
                <PanelToggle label="Don't Start When Invisible" description="Do not start rotators on plugin start/enable while invisible (they start once you become visible)" value={settings.store.noStartInvisible}
                    onChange={v => { settings.store.noStartInvisible = v; if (v) startInvisibleWatcher(); else if (!settings.store.stopOnInvisible) stopInvisibleWatcher(); }} />
                {activeLabels.length > 0 && (
                    <div style={{ fontSize: 11, color: "#9e9e9e", marginTop: 8 }}>
                        Active: <b style={{ color: C.enabled }}>{activeLabels.join(" · ")}</b>
                    </div>
                )}
                <StopAllPanel />
            </div>
            <NetGuardCard />
            <ConsoleCleanerCard />
            <div className="rs-data-card">
                <div className="rs-data-title">Import / Export</div>
                <div className="rs-data-desc">Export everything to JSON (including avatars). Import to fully restore any config.</div>
                {S.storeCreatedAt && <div className="rs-hint" style={{ marginBottom: 8 }}>Data created: <b>{new Date(S.storeCreatedAt).toLocaleString()}</b></div>}
                {importMsg && (
                    <div className="rs-import-status" style={{
                        background: importMsg.ok ? "rgba(67,160,71,.1)" : "rgba(239,83,80,.1)",
                        borderColor: importMsg.ok ? "rgba(67,160,71,.3)" : "rgba(239,83,80,.3)",
                        color: importMsg.ok ? "#81c784" : "#ef9a9a",
                    }}>{importMsg.text}</div>
                )}
                <div style={{ display: "flex", gap: 7 }}>
                    <Button variant="primary" onClick={doExport} className="rs-btn-sm">Export JSON</Button>
                    <Button variant="secondary" onClick={doImport} className="rs-btn-sm">Import JSON</Button>
                </div>
            </div>
            <div className="rs-data-card" style={{ borderColor: "rgba(239,83,80,.28)" }}>
                <div className="rs-data-title" style={{ color: "#ef9a9a" }}>Reset All Data</div>
                <div className="rs-data-desc">Permanently deletes ALL entries: nicks, bio, statuses, clans, pronouns, avatars. Servers are re-synced from Discord. Cannot be undone.</div>
                {confirmReset
                    ? <ConfirmBox msg="Permanently delete ALL data? This cannot be undone." onConfirm={doResetAll} onCancel={() => setConfirmReset(false)} />
                    : <button className="rs-clearall" style={{ fontSize: 12, padding: "4px 12px" }} onClick={() => setConfirmReset(true)}>Reset All</button>
                }
            </div>
            <div className="rs-data-card">
                <div className="rs-data-title">Overview</div>
                <div className="rs-summary-grid">
                    <span>Global nicks (server): <b>{S.globalNicks.length}</b></span>
                    <span>Nick servers: <b>{S.guilds.length}</b></span>
                    <span>Bio entries: <b>{S.bioEntries.length}</b></span>
                    <span>Global pronouns: <b>{parseList(S.pronounsList).length}</b></span>
                    <span>Display names: <b>{S.globalNickEntries.length}</b></span>
                    <span>Status entries: <b>{S.statusEntries.length}</b></span>
                    <span>Clan IDs: <b>{settings.store.clanAutoDetect ? "auto" : S.clanIds.length}</b></span>
                    <span>Servers w/ guild pronouns: <b>{S.guilds.filter(g => (g.guildPronouns?.length ?? 0) > 0).length}</b></span>
                    <span>Avatars: <b>{S.arAvatars.length}</b></span>
                    <span>Banner favorites: <b>{S.bcrFavorites.length}</b></span>
                </div>
            </div>
        </div>
    );
}
