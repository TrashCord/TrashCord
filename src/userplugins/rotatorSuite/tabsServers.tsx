/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React, TextInput } from "@webpack/common";
import { _netApply, _netGetRtt, doGlobalResume, doGlobalStop, getMyVoiceGuildId, startAllRotators, startConsoleCleaner, startInvisibleWatcher, startNetGuard, startVoiceWatcher, stopAllRotators, stopConsoleCleaner, stopInvisibleWatcher, stopNetGuard, stopVoiceWatcher } from "./engine";
import { arFullData, arGetActive, arSaveData, arStopRotator, bcrSaveData } from "./media";
import { isEvalEntry, nickModeOf, nicksForGuild, parseLegacyStatuses, pronounsForGuild, scheduleGuildPronounsTick, scheduleNickTick, startGuildPronouns, startNickGuild, stopAllGuildPronouns, stopAllNicks, stopGuildPronouns, stopNickGuild } from "./rotators";
import { colorFor, getMs, parseList, reorder, settings } from "./settings";
import type { GuildEntry, NickMode, SortMode, StatusEntry } from "./shared";
import { ACT, C, INACT, NM_COLOR, NM_LABEL, NM_NEXT, S, bcrIsValidHex, clanRejected, guildPronounsTimers, nickTimers, saveData, saveDataNow, syncGuildsFromDiscord } from "./shared";
import { Collapse, ConfirmBox, PanelInterval, PanelToggle, SectionHeader, useDrag } from "./ui";

export function NicksTab({ forceUpdate }: { forceUpdate: () => void }) {
    const [filter, setFilter] = React.useState("");
    const [sort, setSort] = React.useState<SortMode>("enabled");
    const [nickInputs, setNickInputs] = React.useState<Record<string, string>>({});
    const [nickEdit, setNickEdit] = React.useState<Record<string, { idx: number; val: string } | null>>({});
    const [manualId, setManualId] = React.useState("");
    const [manualName, setManualName] = React.useState("");
    const [confirmBulk, setConfirmBulk] = React.useState<string | null>(null);
    const [confirmClear, setConfirmClear] = React.useState<string | null>(null);
    const { props: gnDProps, cls: gnCls } = useDrag((f, t) => {
        S.globalNicks = reorder(S.globalNicks, f, t); saveData(); forceUpdate();
    });
    const { props: gpDProps, cls: gpCls } = useDrag((f, t) => {
        S.globalGuildPronouns = reorder(S.globalGuildPronouns, f, t); saveData(); forceUpdate();
    });
    function addNick(g: GuildEntry) { const v = (nickInputs[g.id] ?? "").trim(); if (!v || g.nicks.includes(v)) return; g.nicks = [...g.nicks, v]; saveData(); setNickInputs(p => ({ ...p, [g.id]: "" })); forceUpdate(); }
    function removeNick(g: GuildEntry, i: number) { g.nicks = g.nicks.filter((_, j) => j !== i); g.seqIndex = 0; g.lastNickVal = null; saveData(); forceUpdate(); }
    function saveNickEdit(g: GuildEntry) {
        const es = nickEdit[g.id]; if (!es) return;
        const v = es.val.trim();
        setNickEdit(p => ({ ...p, [g.id]: null }));
        if (!v) return;
        g.nicks = [...g.nicks]; g.nicks[es.idx] = v; saveData(); forceUpdate();
    }
    function toggleGuild(g: GuildEntry) {
        g.enabled = !g.enabled;
        if (g.enabled) {
            const voiceOnly = g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal;
            if (!voiceOnly && !settings.store.globalSync) {
                if (settings.store.nickEnabled) scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
                if (g.guildPronounsEnabled && pronounsForGuild(g).length > 0) startGuildPronouns(g);
            }
        } else {
            stopNickGuild(g.id); stopGuildPronouns(g.id);
        }
        saveData(); forceUpdate();
    }
    function toggleNickActive(g: GuildEntry) {
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            g.nickVoiceEnabled = !g.nickVoiceEnabled;
            saveData();
            if (S.pluginActive) {
                const inVoice = getMyVoiceGuildId() === g.id;
                if (g.nickVoiceEnabled && inVoice && settings.store.nickEnabled && !nickTimers.has(g.id)) {
                    scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
                } else if (!g.nickVoiceEnabled && nickTimers.has(g.id)) {
                    stopNickGuild(g.id);
                }
            }
            forceUpdate();
            return;
        }
        if (nickTimers.has(g.id)) stopNickGuild(g.id);
        else if (settings.store.nickEnabled && !settings.store.globalSync) scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
        forceUpdate();
    }
    function toggleGuildPronounsActive(g: GuildEntry) {
        if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
            g.pronounsVoiceEnabled = !g.pronounsVoiceEnabled;
            saveData();
            if (S.pluginActive) {
                const inVoice = getMyVoiceGuildId() === g.id;
                if (g.pronounsVoiceEnabled && inVoice && settings.store.serverPronounsEnabled && !guildPronounsTimers.has(g.id)) {
                    scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds));
                } else if (!g.pronounsVoiceEnabled && guildPronounsTimers.has(g.id)) {
                    stopGuildPronouns(g.id);
                }
            }
            forceUpdate();
            return;
        }
        if (!settings.store.serverPronounsEnabled) return;
        g.guildPronounsEnabled = !g.guildPronounsEnabled;
        if (S.pluginActive) {
            if (g.guildPronounsEnabled) startGuildPronouns(g);
            else stopGuildPronouns(g.id);
        }
        saveData(); forceUpdate();
    }
    function cycleMode(g: GuildEntry) { g.nickMode = NM_NEXT[nickModeOf(g)]; g.seqIndex = 0; g.lastNickVal = null; saveData(); forceUpdate(); }
    function addManual() {
        const id = manualId.trim(); const name = manualName.trim() || id;
        if (!id || !/^\d{17,20}$/.test(id) || S.guilds.find(g => g.id === id)) return;
        S.guilds.push({ id, name, nicks: [], enabled: false, seqIndex: 0, manual: true, nickMode: "both", guildPronouns: [], guildPronounsEnabled: false, guildPronounsSeqIdx: 0, guildPronounsLastVal: null, guildPronounsMode: "both", voiceActivated: false, nickVoiceEnabled: false, pronounsVoiceEnabled: false });
        saveData(); setManualId(""); setManualName(""); forceUpdate();
    }
    function removeGuild(g: GuildEntry) { stopNickGuild(g.id); S.guilds = S.guilds.filter(x => x.id !== g.id); saveData(); forceUpdate(); }
    function enableAll() { S.guilds.forEach(g => { if (!g.enabled) { g.enabled = true; if (!settings.store.globalSync) { startNickGuild(g); startGuildPronouns(g); } } }); saveData(); forceUpdate(); }
    function disableAll() { S.guilds.forEach(g => { g.enabled = false; stopNickGuild(g.id); }); saveData(); forceUpdate(); }
    function resetAllNicks() { S.guilds.forEach(g => { g.nicks = []; g.seqIndex = 0; g.lastNickVal = null; }); saveData(); forceUpdate(); }
    function allActiveNicks() {
        S.guilds.forEach(g => {
            if (!g.enabled) return;
            if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
                g.nickVoiceEnabled = true;
                if (S.pluginActive && getMyVoiceGuildId() === g.id && settings.store.nickEnabled && !nickTimers.has(g.id))
                    scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
            } else {
                if (S.pluginActive && settings.store.nickEnabled && !settings.store.globalSync && !nickTimers.has(g.id))
                    scheduleNickTick(g, getMs(settings.store.nickIntervalSeconds));
            }
        });
        saveData(); forceUpdate();
    }
    function allInactiveNicks() {
        S.guilds.forEach(g => { stopNickGuild(g.id); if (g.voiceActivated) g.nickVoiceEnabled = false; });
        saveData(); forceUpdate();
    }
    function allActivePronouns() {
        S.guilds.forEach(g => {
            if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) {
                g.pronounsVoiceEnabled = true;
                if (S.pluginActive && getMyVoiceGuildId() === g.id && settings.store.serverPronounsEnabled && pronounsForGuild(g).length > 0 && !guildPronounsTimers.has(g.id))
                    scheduleGuildPronounsTick(g, getMs(settings.store.serverPronounsIntervalSeconds));
            } else {
                g.guildPronounsEnabled = true;
                if (S.pluginActive && settings.store.serverPronounsEnabled && !settings.store.globalSync && pronounsForGuild(g).length > 0 && !guildPronounsTimers.has(g.id))
                    startGuildPronouns(g);
            }
        });
        saveData(); forceUpdate();
    }
    function allInactivePronouns() {
        S.guilds.forEach(g => {
            stopGuildPronouns(g.id);
            if (g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal) g.pronounsVoiceEnabled = false;
            else g.guildPronounsEnabled = false;
        });
        saveData(); forceUpdate();
    }
    function allVCOnly() {
        S.guilds.forEach(g => { g.voiceActivated = true; stopNickGuild(g.id); stopGuildPronouns(g.id); });
        saveData(); forceUpdate();
    }
    function allAlways() {
        S.guilds.forEach(g => {
            g.voiceActivated = false;
            if (S.pluginActive && g.enabled && !settings.store.globalSync) {
                if (settings.store.nickEnabled && !nickTimers.has(g.id)) startNickGuild(g);
                if (g.guildPronounsEnabled && pronounsForGuild(g).length > 0 && !guildPronounsTimers.has(g.id)) startGuildPronouns(g);
            }
        });
        saveData(); forceUpdate();
    }
    function allBoth() { S.guilds.forEach(g => { g.nickMode = "both"; g.seqIndex = 0; g.lastNickVal = null; }); saveData(); forceUpdate(); }
    function allCustom() { S.guilds.forEach(g => { g.nickMode = "custom"; g.seqIndex = 0; g.lastNickVal = null; }); saveData(); forceUpdate(); }
    function allGlobal() { S.guilds.forEach(g => { g.nickMode = "global"; g.seqIndex = 0; g.lastNickVal = null; }); saveData(); forceUpdate(); }
    function allPrBoth() { S.guilds.forEach(g => { g.guildPronounsMode = "both"; g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; }); saveData(); forceUpdate(); }
    function allPrCustom() { S.guilds.forEach(g => { g.guildPronounsMode = "custom"; g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; }); saveData(); forceUpdate(); }
    function allPrGlobal() { S.guilds.forEach(g => { g.guildPronounsMode = "global"; g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; }); saveData(); forceUpdate(); }
    let sorted = [...S.guilds];
    if (filter) sorted = sorted.filter(g => g.name.toLowerCase().includes(filter.toLowerCase()) || g.id.includes(filter));
    if (sort === "enabled") sorted.sort((a, b) => Number(b.enabled) - Number(a.enabled));
    else if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "nicks") sorted.sort((a, b) => b.nicks.length - a.nicks.length);
    else if (sort === "running") sorted.sort((a, b) => Number(nickTimers.has(b.id)) - Number(nickTimers.has(a.id)));
    else if (sort === "pronouns") sorted.sort((a, b) => (b.guildPronouns?.length ?? 0) - (a.guildPronouns?.length ?? 0));
    const activeCount = nickTimers.size;
    const enabledCount = S.guilds.filter(g => g.enabled).length;
    const bulkFns: Record<string, () => void> = {
        "All Active Nicks": allActiveNicks,
        "All Inactive Nicks": allInactiveNicks,
        "All Active Pronouns": allActivePronouns,
        "All Inactive Pronouns": allInactivePronouns,
        "All Nick Both": allBoth,
        "All Nick Custom": allCustom,
        "All Nick Global": allGlobal,
        "All Pr Both": allPrBoth,
        "All Pr Custom": allPrCustom,
        "All Pr Global": allPrGlobal,
        "All VC-Only": allVCOnly,
        "All Always": allAlways,
    };
    return (
        <div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Server Nicknames" color={C.nick}
                    enabled={settings.store.nickEnabled}
                    onToggleEnabled={v => { settings.store.nickEnabled = v; if (S.pluginActive) { if (v) { for (const g of S.guilds.filter(x => x.enabled)) startNickGuild(g); } else stopAllNicks(); } forceUpdate(); }}
                    rndValue={settings.store.nickRandomize} onToggleRnd={v => { settings.store.nickRandomize = v; forceUpdate(); }}
                    enableColor={C.nick}
                />
                <PanelInterval label="Nickname Interval" description="Seconds between nickname changes per server (ignored when Master Sync is ON)"
                    storeKey="nickIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.nickEnabled && !settings.store.globalSync) { stopAllNicks(); for (const g of S.guilds.filter(x => x.enabled)) startNickGuild(g); } }} />
                <div className="rs-hint" style={{ marginTop: 5 }}>
                    Nick source mode per server - <b style={{ color: NM_COLOR.custom }}>Custom</b>: server-specific only · <b style={{ color: NM_COLOR.global }}>Global</b>: shared pool · <b style={{ color: NM_COLOR.both }}>Both</b>: merged
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Server Pronouns" color={C.pronoun}
                    enabled={settings.store.serverPronounsEnabled}
                    onToggleEnabled={v => { settings.store.serverPronounsEnabled = v; if (S.pluginActive) { if (v) { for (const g of S.guilds.filter(x => x.guildPronounsEnabled && pronounsForGuild(x).length > 0)) startGuildPronouns(g); } else stopAllGuildPronouns(); } forceUpdate(); }}
                    rndValue={settings.store.serverPronounsRandomize} onToggleRnd={v => { settings.store.serverPronounsRandomize = v; forceUpdate(); }}
                    enableColor={C.pronoun}
                />
                <PanelInterval label="Pronouns Interval" description="Seconds between pronoun changes per server (ignored when Master Sync is ON)"
                    storeKey="serverPronounsIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.serverPronounsEnabled && !settings.store.globalSync) { stopAllGuildPronouns(); for (const g of S.guilds.filter(x => x.guildPronounsEnabled && pronounsForGuild(x).length > 0)) startGuildPronouns(g); } }} />
                <div className="rs-hint" style={{ marginTop: 5 }}>Each server can have its own pronoun list. Servers with no local entries fall back to the <b style={{ color: C.pronoun }}>Global Pronoun Pool</b>.</div>
                <div className="rs-warn-box" style={{ marginTop: 6 }}>
                    ⚠️ Server pronouns use <b>/users/@me/guilds/&#123;id&#125;/profile</b> - Discord may return 403/404 on servers where this is restricted. 429 errors in console during cycles are expected and handled automatically.
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8, border: "1.5px solid rgba(121,134,203,.3)", background: "rgba(10,10,40,.5)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                    <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color: "#7986cb" }}>Voice Activation</span>
                    <div style={{ flex: 1, height: 1, background: "rgba(121,134,203,.2)" }} />
                    <button
                        style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 10px", borderRadius: 6, border: `1px solid ${settings.store.voiceActivateEnabled ? "#7986cb55" : "rgba(80,60,110,.3)"}`, background: settings.store.voiceActivateEnabled ? "#7986cb20" : "rgba(15,5,35,.5)", color: settings.store.voiceActivateEnabled ? "#7986cb" : "#5a4a7a", cursor: "pointer", fontSize: 11, fontWeight: 800 }}
                        onClick={() => { settings.store.voiceActivateEnabled = !settings.store.voiceActivateEnabled; if (S.pluginActive) { stopVoiceWatcher(); if (settings.store.voiceActivateEnabled) startVoiceWatcher(); else startAllRotators(); } forceUpdate(); }}>
                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: settings.store.voiceActivateEnabled ? "#7986cb" : "#3a2a5a", display: "inline-block" }} />
                        {settings.store.voiceActivateEnabled ? "Enabled" : "Disabled"}
                    </button>
                </div>
                {settings.store.voiceActivateEnabled && (
                    <div style={{ display: "flex", flexDirection: "column" as const, gap: 4 }}>
                        <PanelToggle label="Global Voice" description="Join ANY voice/call/DM → start ALL enabled server nick+pronoun cycles. Leave → stop all. Overrides per-server."
                            value={settings.store.voiceActivateGlobal} color="#7986cb"
                            onChange={v => { settings.store.voiceActivateGlobal = v; if (S.pluginActive) startAllRotators(); forceUpdate(); }} />
                        <div className="rs-hint">
                            {settings.store.voiceActivateGlobal
                                ? "Global: all server nicks+pronouns activate on any voice join, deactivate on leave."
                                : "Per-server: use the 🔊 VC-only / Always button (left of ON/OFF) on each server card to set its mode."
                            }
                        </div>
                    </div>
                )}
            </div>
            <Collapse title="Global nick pool" color={C.nick} badge={S.globalNicks.length}>
            {S.globalNicks.length > 0 && <div className="rs-sec-row" style={{ justifyContent: "flex-end" }}><button className="rs-clearall" onClick={() => setConfirmClear("global-nicks")}>Clear</button></div>}
            {confirmClear === "global-nicks" && <ConfirmBox msg="Clear all global nicks?" onConfirm={() => { S.globalNicks = []; saveData(); forceUpdate(); setConfirmClear(null); }} onCancel={() => setConfirmClear(null)} />}
            <div className="rs-hint" style={{ marginBottom: 5 }}>Shared nicknames for servers in <b style={{ color: NM_COLOR.global }}>Global</b> or <b style={{ color: NM_COLOR.both }}>Both</b> mode. Drag to reorder, click to edit.</div>
            <div className="rs-nick-list">
                {S.globalNicks.length === 0 && <span className="rs-empty">No shared nicks yet.</span>}
                {S.globalNicks.map((n, ni) => {
                    const es = nickEdit["__g"];
                    return (
                        <div key={`gn_${ni}`} {...gnDProps(ni)} className={gnCls(ni, "rs-item rs-item-compact")}>
                            <span className="rs-drag">⠿</span>
                            {es && es.idx === ni
                                ? <input autoFocus className="rs-item-input" value={es.val}
                                    onChange={e => setNickEdit(p => ({ ...p, __g: { idx: ni, val: e.target.value } }))}
                                    onKeyDown={(e: React.KeyboardEvent) => {
                                        if (e.key === "Enter") { const v = es.val.trim(); if (v) { S.globalNicks = [...S.globalNicks]; S.globalNicks[ni] = v; saveData(); } setNickEdit(p => ({ ...p, __g: null })); forceUpdate(); }
                                        if (e.key === "Escape") setNickEdit(p => ({ ...p, __g: null }));
                                    }}
                                    onBlur={() => { const v = es.val.trim(); if (v) { S.globalNicks = [...S.globalNicks]; S.globalNicks[ni] = v; saveData(); } setNickEdit(p => ({ ...p, __g: null })); forceUpdate(); }} />
                                : <span className="rs-item-text" style={{ fontWeight: 600, color: C.nick }}>{n}</span>
                            }
                            <button className="rs-edit-btn" onClick={() => setNickEdit(p => ({ ...p, __g: { idx: ni, val: n } }))}>&#9998;</button>
                            <button className="rs-del-btn" onClick={() => { S.globalNicks = S.globalNicks.filter((_, j) => j !== ni); saveData(); forceUpdate(); }}>&#10005;</button>
                        </div>
                    );
                })}
            </div>
            <div className="rs-row" style={{ marginTop: 5, marginBottom: 10 }}>
                <TextInput placeholder="Add to global nick pool..." value={nickInputs.__g ?? ""} onChange={(v: string) => setNickInputs(p => ({ ...p, __g: v }))}
                    onKeyDown={(e: React.KeyboardEvent) => {
                        if (e.key === "Enter") { const v = (nickInputs.__g ?? "").trim(); if (v && !S.globalNicks.includes(v)) { S.globalNicks = [...S.globalNicks, v]; saveData(); setNickInputs(p => ({ ...p, __g: "" })); forceUpdate(); } }
                    }} />
                <Button size="small" variant="primary" className="rs-btn-sm" onClick={() => {
                    const v = (nickInputs.__g ?? "").trim();
                    if (v && !S.globalNicks.includes(v)) { S.globalNicks = [...S.globalNicks, v]; saveData(); setNickInputs(p => ({ ...p, __g: "" })); forceUpdate(); }
                }}>Add</Button>
            </div>
            </Collapse>
            <Collapse title="Global pronoun pool" color={C.pronoun} badge={S.globalGuildPronouns.length}>
            {S.globalGuildPronouns.length > 0 && <div className="rs-sec-row" style={{ justifyContent: "flex-end" }}><button className="rs-clearall" onClick={() => setConfirmClear("global-pronouns")}>Clear</button></div>}
            {confirmClear === "global-pronouns" && <ConfirmBox msg="Clear all global pronouns?" onConfirm={() => { S.globalGuildPronouns = []; saveData(); forceUpdate(); setConfirmClear(null); }} onCancel={() => setConfirmClear(null)} />}
            <div className="rs-hint" style={{ marginBottom: 5 }}>Fallback pool for servers with no local pronouns. Drag to reorder, click to edit.</div>
            <div className="rs-nick-list">
                {S.globalGuildPronouns.length === 0 && <span className="rs-empty">No global pronouns yet.</span>}
                {S.globalGuildPronouns.map((pr, pi) => {
                    const key = `__gpr_${pi}`;
                    const es = nickEdit[key];
                    return (
                        <div key={`ggpr_${pi}`} {...gpDProps(pi)} className={gpCls(pi, "rs-item rs-item-compact")}>
                            <span className="rs-drag">⠿</span>
                            {es
                                ? <input autoFocus className="rs-item-input" value={es.val} maxLength={40}
                                    onChange={e => setNickEdit(p => ({ ...p, [key]: { idx: pi, val: e.target.value } }))}
                                    onKeyDown={(e: React.KeyboardEvent) => {
                                        if (e.key === "Enter") { const v = es.val.trim(); if (v) { S.globalGuildPronouns = [...S.globalGuildPronouns]; S.globalGuildPronouns[pi] = v; saveData(); } setNickEdit(p => ({ ...p, [key]: null })); forceUpdate(); }
                                        if (e.key === "Escape") setNickEdit(p => ({ ...p, [key]: null }));
                                    }}
                                    onBlur={() => { const v = es.val.trim(); if (v) { S.globalGuildPronouns = [...S.globalGuildPronouns]; S.globalGuildPronouns[pi] = v; saveData(); } setNickEdit(p => ({ ...p, [key]: null })); forceUpdate(); }} />
                                : <span className="rs-item-text" style={{ fontWeight: 600, color: C.pronoun }}
                                    onDoubleClick={() => setNickEdit(p => ({ ...p, [key]: { idx: pi, val: pr } }))}>{pr}</span>
                            }
                            <button className="rs-edit-btn" onClick={() => setNickEdit(p => ({ ...p, [key]: { idx: pi, val: pr } }))}>&#9998;</button>
                            <button className="rs-del-btn" onClick={() => { S.globalGuildPronouns = S.globalGuildPronouns.filter((_, j) => j !== pi); saveData(); forceUpdate(); }}>&#10005;</button>
                        </div>
                    );
                })}
            </div>
            <div className="rs-row" style={{ marginTop: 5, marginBottom: 10 }}>
                <TextInput placeholder="Add to global pronoun pool (max 40)..." value={nickInputs.__gpr ?? ""} onChange={(v: string) => setNickInputs(p => ({ ...p, __gpr: v.slice(0, 40) }))}
                    onKeyDown={(e: React.KeyboardEvent) => {
                        if (e.key === "Enter") { const v = (nickInputs.__gpr ?? "").trim(); if (v && !S.globalGuildPronouns.includes(v)) { S.globalGuildPronouns = [...S.globalGuildPronouns, v]; saveData(); setNickInputs(p => ({ ...p, __gpr: "" })); forceUpdate(); } }
                    }} />
                <Button size="small" variant="primary" className="rs-btn-sm" onClick={() => {
                    const v = (nickInputs.__gpr ?? "").trim();
                    if (v && !S.globalGuildPronouns.includes(v)) { S.globalGuildPronouns = [...S.globalGuildPronouns, v]; saveData(); setNickInputs(p => ({ ...p, __gpr: "" })); forceUpdate(); }
                }}>Add</Button>
            </div>
            </Collapse>
            <Collapse title="Bulk actions (all servers)" color="#9c67ff">
            <div style={{ display: "flex", flexDirection: "column" as const, gap: 5, marginBottom: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(124,77,255,.18)", background: "rgba(10,5,30,.5)" }}>
                {confirmBulk && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 8px", borderRadius: 6, background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.3)" }}>
                        <span style={{ flex: 1, fontSize: 11, color: "#ef9a9a", fontWeight: 700 }}>Apply "{confirmBulk}" to all servers?</span>
                        <button onClick={() => { const fn = bulkFns[confirmBulk!]; if (fn) fn(); setConfirmBulk(null); }} style={{ padding: "2px 10px", borderRadius: 5, border: `1px solid ${ACT}44`, background: `${ACT}18`, color: ACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>Yes</button>
                        <button onClick={() => setConfirmBulk(null)} style={{ padding: "2px 10px", borderRadius: 5, border: "1px solid rgba(80,60,110,.4)", background: "rgba(15,5,35,.6)", color: "#9e9e9e", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>No</button>
                    </div>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.nick, minWidth: 48 }}>Nicks</span>
                    <button onClick={() => setConfirmBulk("All Active Nicks")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${ACT}44`, background: `${ACT}18`, color: ACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Active</button>
                    <button onClick={() => setConfirmBulk("All Inactive Nicks")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${INACT}44`, background: `${INACT}15`, color: INACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Inactive</button>
                    <div style={{ width: 1, height: 14, background: "rgba(124,77,255,.25)" }} />
                    <span style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.pronoun, minWidth: 56 }}>Pronouns</span>
                    <button onClick={() => setConfirmBulk("All Active Pronouns")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${ACT}44`, background: `${ACT}18`, color: ACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Active</button>
                    <button onClick={() => setConfirmBulk("All Inactive Pronouns")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${INACT}44`, background: `${INACT}15`, color: INACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Inactive</button>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.nick, minWidth: 72 }}>Nick Mode</span>
                    <button onClick={() => setConfirmBulk("All Nick Both")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.both}44`, background: `${NM_COLOR.both}18`, color: NM_COLOR.both, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Both</button>
                    <button onClick={() => setConfirmBulk("All Nick Custom")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.custom}44`, background: `${NM_COLOR.custom}18`, color: NM_COLOR.custom, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Custom</button>
                    <button onClick={() => setConfirmBulk("All Nick Global")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.global}44`, background: `${NM_COLOR.global}18`, color: NM_COLOR.global, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Global</button>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.pronoun, minWidth: 72 }}>Pr Mode</span>
                    <button onClick={() => setConfirmBulk("All Pr Both")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.both}44`, background: `${NM_COLOR.both}18`, color: NM_COLOR.both, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Both</button>
                    <button onClick={() => setConfirmBulk("All Pr Custom")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.custom}44`, background: `${NM_COLOR.custom}18`, color: NM_COLOR.custom, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Custom</button>
                    <button onClick={() => setConfirmBulk("All Pr Global")} style={{ padding: "2px 9px", borderRadius: 5, border: `1px solid ${NM_COLOR.global}44`, background: `${NM_COLOR.global}18`, color: NM_COLOR.global, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Global</button>
                </div>
                {settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" as const }}>
                        <span style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase" as const, letterSpacing: ".8px", color: "#7986cb", minWidth: 48 }}>Voice</span>
                        <button onClick={() => setConfirmBulk("All VC-Only")} style={{ padding: "2px 9px", borderRadius: 5, border: "1px solid #7986cb44", background: "#7986cb18", color: "#7986cb", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All VC-Only</button>
                        <button onClick={() => setConfirmBulk("All Always")} style={{ padding: "2px 9px", borderRadius: 5, border: "1px solid #80cbc444", background: "#80cbc418", color: "#80cbc4", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>All Always</button>
                    </div>
                )}
            </div>
            </Collapse>
            <div className="rs-toolbar">
                <TextInput placeholder="Filter servers..." value={filter} onChange={setFilter} />
                {(["enabled", "name", "nicks", "pronouns", "running"] as SortMode[]).map(m => (
                    <button key={m} className="rs-sort-btn"
                        style={{ background: sort === m ? "rgba(124,77,255,.35)" : "rgba(124,77,255,.1)", border: "1px solid rgba(124,77,255,.25)", color: sort === m ? "#e8d5ff" : "#757575", cursor: "pointer" }}
                        onClick={() => setSort(m)}>{m}</button>
                ))}
            </div>
            {sorted.length === 0 && <div className="rs-empty">No servers found.</div>}
            <div style={{ maxHeight: 520, overflowY: "auto", paddingRight: 2 }}>
            {sorted.map(g => {
                const color = colorFor(g.id);
                const running = nickTimers.has(g.id) && settings.store.nickEnabled;
                const mode = nickModeOf(g);
                const effective = [...new Set(nicksForGuild(g))];
                const es = nickEdit[g.id] ?? null;
                const gPrList = g.guildPronouns ?? [];
                const effectivePrList = pronounsForGuild(g);
                const isNickActive = g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal
                    ? g.nickVoiceEnabled
                    : running;
                const isPronounsActive = g.voiceActivated && settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal
                    ? g.pronounsVoiceEnabled
                    : g.guildPronounsEnabled;
                return (
                    <div key={g.id} className="rs-card" style={{ borderColor: (g.enabled && settings.store.nickEnabled) ? `${color}60` : "rgba(124,77,255,.2)" }}>
                        <div className="rs-card-header">
                            <div className="rs-card-left">
                                <div className="rs-dot" title={g.id} style={{ width: 8, height: 8, background: running ? color : "#2a1a4a", cursor: "help", flexShrink: 0 }} />
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <span className="rs-server-name" title={g.name}>{g.name}</span>
                                    <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 3, marginTop: 2 }}>
                                        <span className="rs-badge" style={{ background: `${NM_COLOR[mode]}30`, color: NM_COLOR[mode], border: `1px solid ${NM_COLOR[mode]}55` }}>
                                            {NM_LABEL[mode]} · {mode === "global" ? S.globalNicks.length : mode === "both" ? effective.length : g.nicks.length}n
                                        </span>
                                        {g.guildPronounsEnabled && (
                                            <span className="rs-badge" style={{ background: `${NM_COLOR[g.guildPronounsMode ?? "custom"]}30`, color: NM_COLOR[g.guildPronounsMode ?? "custom"], border: `1px solid ${NM_COLOR[g.guildPronounsMode ?? "custom"]}55` }}>
                                                {NM_LABEL[g.guildPronounsMode ?? "custom"]} · {effectivePrList.length}pr
                                            </span>
                                        )}
                                        {g.manual && <span className="rs-badge" style={{ background: "rgba(120,120,120,.2)", color: "#bdbdbd", border: "1px solid rgba(120,120,120,.35)" }}>manual</span>}
                                    </div>
                                </div>
                            </div>
                            <div className="rs-actions">
                                {settings.store.voiceActivateEnabled && !settings.store.voiceActivateGlobal && (
                                    <button
                                        style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 6, border: `1px solid ${g.voiceActivated ? "#7986cb55" : "rgba(80,60,110,.3)"}`, background: g.voiceActivated ? "#7986cb22" : "rgba(15,5,35,.5)", color: g.voiceActivated ? "#7986cb" : "#5a4a7a", cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0 }}
                                        title="Toggle: Voice-only activates nicks+pronouns only when in this server's voice"
                                        onClick={() => {
                                            g.voiceActivated = !g.voiceActivated;
                                            saveData();
                                            if (S.pluginActive) {
                                                if (g.voiceActivated) {
                                                    const inVoice = getMyVoiceGuildId() === g.id;
                                                    if (!inVoice) { stopNickGuild(g.id); stopGuildPronouns(g.id); }
                                                } else {
                                                    if (g.enabled && !settings.store.globalSync) {
                                                        if (settings.store.nickEnabled && !nickTimers.has(g.id)) startNickGuild(g);
                                                        if (g.guildPronounsEnabled && pronounsForGuild(g).length > 0 && !guildPronounsTimers.has(g.id)) startGuildPronouns(g);
                                                    }
                                                }
                                            }
                                            forceUpdate();
                                        }}>
                                        🔊 {g.voiceActivated ? "VC-only" : "Always"}
                                    </button>
                                )}
                                <Button size="small" variant={g.enabled ? "positive" : "secondary"} className="rs-btn-sm"
                                    onClick={() => toggleGuild(g)}>{g.enabled ? "ON" : "OFF"}</Button>
                                {g.manual && <button className="rs-del-btn" onClick={() => removeGuild(g)}>&#10005;</button>}
                            </div>
                        </div>
                        {g.enabled && (
                            <div className="rs-nick-expand">
                                <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
                                    <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: NM_COLOR[mode] }}>Nicks</span>
                                    <div style={{ flex: 1, height: 1, background: `${NM_COLOR[mode]}22` }} />
                                    <span className="rs-count" style={{ background: `${NM_COLOR[mode]}18`, color: NM_COLOR[mode] }}>
                                        {mode === "global" ? S.globalNicks.length : mode === "both" ? effective.length : g.nicks.length}
                                    </span>
                                    <button
                                        style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 6, border: `1px solid ${NM_COLOR[mode]}44`, background: `${NM_COLOR[mode]}18`, color: NM_COLOR[mode], cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0, transition: "all .15s" }}
                                        title="Cycle: Custom → Global → Both" onClick={() => cycleMode(g)}>{NM_LABEL[mode]}
                                    </button>
                                    <button
                                        style={{
                                            display: "flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 6,
                                            border: `1px solid ${isNickActive ? ACT + "55" : INACT + "44"}`,
                                            background: isNickActive ? `${ACT}20` : `${INACT}15`,
                                            color: isNickActive ? ACT : INACT,
                                            cursor: settings.store.nickEnabled ? "pointer" : "not-allowed",
                                            fontSize: 10, fontWeight: 800, flexShrink: 0,
                                            opacity: settings.store.nickEnabled ? 1 : 0.4
                                        }}
                                        onClick={() => { if (settings.store.nickEnabled) toggleNickActive(g); }}>
                                        <span style={{ width: 6, height: 6, borderRadius: "50%", background: isNickActive ? ACT : INACT, display: "inline-block" }} />
                                        {settings.store.nickEnabled ? (isNickActive ? "Active" : "Inactive") : "Disabled"}
                                    </button>
                                </div>
                                <div className="rs-hint" style={{ marginBottom: 5, color: NM_COLOR[mode] }}>
                                    {mode === "custom" ? "Server-specific nicks only (falls back to global if empty)" : mode === "global" ? "Global pool only" : "Global pool + server-specific, merged"}
                                </div>
                                {(mode === "custom" || mode === "both") && (
                                    <>
                                        {confirmClear === `nicks-${g.id}` && <ConfirmBox msg={`Clear all custom nicks for ${g.name}?`} onConfirm={() => { g.nicks = []; g.seqIndex = 0; g.lastNickVal = null; saveData(); forceUpdate(); setConfirmClear(null); }} onCancel={() => setConfirmClear(null)} />}
                                        <div className="rs-nick-list">
                                            {g.nicks.length === 0
                                                ? <span className="rs-empty">{mode === "custom" ? `No custom nicks - using global pool (${S.globalNicks.length}).` : "No custom nicks yet."}</span>
                                                : g.nicks.map((n, ni) => (
                                                    <div key={`${g.id}_n_${ni}`}
                                                        draggable
                                                        onDragStart={de => { de.dataTransfer.effectAllowed = "move"; de.dataTransfer.setData("text/plain", `NICK:${g.id}:${ni}`); }}
                                                        onDragOver={de => de.preventDefault()}
                                                        onDrop={de => {
                                                            de.preventDefault();
                                                            const [type, dGid, dI] = de.dataTransfer.getData("text/plain").split(":");
                                                            if (type === "NICK" && dGid === g.id) { const from = parseInt(dI, 10); if (!isNaN(from) && from !== ni) { g.nicks = reorder(g.nicks, from, ni); g.seqIndex = 0; g.lastNickVal = null; saveData(); forceUpdate(); } }
                                                        }}
                                                        className="rs-item rs-item-compact">
                                                        <span className="rs-drag">⠿</span>
                                                        {es && es.idx === ni
                                                            ? <input autoFocus className="rs-item-input" value={es.val}
                                                                onChange={e2 => setNickEdit(p => ({ ...p, [g.id]: { idx: ni, val: e2.target.value } }))}
                                                                onKeyDown={(e2: React.KeyboardEvent) => { if (e2.key === "Enter") saveNickEdit(g); if (e2.key === "Escape") setNickEdit(p => ({ ...p, [g.id]: null })); }}
                                                                onBlur={() => saveNickEdit(g)} />
                                                            : <span className="rs-item-text" style={{ color: color, fontWeight: 600 }}>{n}</span>
                                                        }
                                                        <button className="rs-edit-btn" onClick={() => setNickEdit(p => ({ ...p, [g.id]: { idx: ni, val: n } }))}>&#9998;</button>
                                                        <button className="rs-del-btn" onClick={() => removeNick(g, ni)}>&#10005;</button>
                                                    </div>
                                                ))}
                                        </div>
                                        <div className="rs-row">
                                            <TextInput value={nickInputs[g.id] ?? ""} onChange={(v: string) => setNickInputs(p => ({ ...p, [g.id]: v }))}
                                                placeholder="Add a custom nick for this server..."
                                                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") addNick(g); }} />
                                            <Button size="small" variant="primary" onClick={() => addNick(g)} className="rs-btn-sm">Add</Button>
                                            {g.nicks.length > 0 && <button className="rs-clearall" onClick={() => setConfirmClear(`nicks-${g.id}`)}>Clear</button>}
                                        </div>
                                    </>
                                )}
                                {mode === "global" && (
                                    <div className="rs-hint">Using global pool (<b style={{ color: C.nick }}>{S.globalNicks.length} nicks</b>). Switch to Custom or Both to add server-specific nicks.</div>
                                )}
                                <div style={{ marginTop: 8, borderTop: `1px solid ${C.pronoun}22`, paddingTop: 7 }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
                                        <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: C.pronoun }}>Pronouns</span>
                                        <div style={{ flex: 1, height: 1, background: `${C.pronoun}22` }} />
                                        <span className="rs-count" style={{ background: `${C.pronoun}18`, color: C.pronoun }}>
                                            {effectivePrList.length}
                                        </span>
                                        <button
                                            style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 6, border: `1px solid ${NM_COLOR[g.guildPronounsMode ?? "custom"]}44`, background: `${NM_COLOR[g.guildPronounsMode ?? "custom"]}18`, color: NM_COLOR[g.guildPronounsMode ?? "custom"], cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0, transition: "all .15s" }}
                                            title="Cycle pronoun‑source mode: Custom → Global → Both"
                                            onClick={() => { const cur: NickMode = g.guildPronounsMode ?? "custom"; g.guildPronounsMode = NM_NEXT[cur]; g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; saveData(); forceUpdate(); }}>
                                            {NM_LABEL[g.guildPronounsMode ?? "custom"]}
                                        </button>
                                        <button
                                            style={{
                                                display: "flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 6,
                                                border: `1px solid ${isPronounsActive ? ACT + "55" : INACT + "44"}`,
                                                background: isPronounsActive ? `${ACT}20` : `${INACT}15`,
                                                color: isPronounsActive ? ACT : INACT,
                                                cursor: settings.store.serverPronounsEnabled ? "pointer" : "not-allowed",
                                                fontSize: 10, fontWeight: 800, flexShrink: 0,
                                                opacity: settings.store.serverPronounsEnabled ? 1 : 0.4
                                            }}
                                            onClick={() => { if (settings.store.serverPronounsEnabled) toggleGuildPronounsActive(g); }}>
                                            <span style={{ width: 6, height: 6, borderRadius: "50%", background: isPronounsActive ? ACT : INACT, display: "inline-block" }} />
                                            {settings.store.serverPronounsEnabled ? (isPronounsActive ? "Active" : "Inactive") : "Disabled"}
                                        </button>
                                    </div>
                                    {(g.guildPronounsMode ?? "custom") === "custom" && gPrList.length === 0 && effectivePrList.length > 0 && (
                                        <div className="rs-hint" style={{ marginBottom: 4, color: C.pronoun }}>No local entries - using {effectivePrList.length} from the global pronoun pool.</div>
                                    )}
                                    {(g.guildPronounsMode ?? "custom") === "global" && (
                                        <div className="rs-hint" style={{ marginBottom: 4, color: NM_COLOR.global }}>Using global pool only (<b>{S.globalGuildPronouns.length} entries</b>). Switch to Custom or Both to use local.</div>
                                    )}
                                    {(g.guildPronounsMode ?? "custom") === "both" && (
                                        <div className="rs-hint" style={{ marginBottom: 4, color: NM_COLOR.both }}>Merged: {S.globalGuildPronouns.length} global + {gPrList.length} local = <b>{effectivePrList.length} total</b>.</div>
                                    )}
                                    {effectivePrList.length === 0 && (
                                        <div className="rs-empty" style={{ marginBottom: 4 }}>No pronouns set - add local entries or fill the global pronoun pool above.</div>
                                    )}
                                    {confirmClear === `pr-${g.id}` && <ConfirmBox msg={`Clear all local pronouns for ${g.name}?`} onConfirm={() => { g.guildPronouns = []; g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; saveData(); forceUpdate(); setConfirmClear(null); }} onCancel={() => setConfirmClear(null)} />}
                                    <div style={{ maxHeight: 130, overflowY: "auto", paddingRight: 2 }}>
                                    {gPrList.map((pr, pi) => (
                                        <div key={`${g.id}_pr_${pi}`}
                                            draggable
                                            onDragStart={de => { de.dataTransfer.effectAllowed = "move"; de.dataTransfer.setData("text/plain", `PR:${g.id}:${pi}`); }}
                                            onDragOver={de => de.preventDefault()}
                                            onDrop={de => {
                                                de.preventDefault();
                                                const parts = de.dataTransfer.getData("text/plain").split(":");
                                                if (parts[0] === "PR" && parts[1] === g.id) { const from = parseInt(parts[2], 10); if (!isNaN(from) && from !== pi) { g.guildPronouns = reorder(gPrList, from, pi); g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; saveData(); forceUpdate(); } }
                                            }}
                                            className="rs-item rs-item-compact" style={{ marginBottom: 2 }}>
                                            <span className="rs-drag">⠿</span>
                                            {nickEdit[`__pr_${g.id}_${pi}`]
                                                ? <input autoFocus className="rs-item-input" value={(nickEdit[`__pr_${g.id}_${pi}`] as any).val} maxLength={40}
                                                    onChange={e2 => setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: { idx: pi, val: e2.target.value } }))}
                                                    onKeyDown={(e2: React.KeyboardEvent) => {
                                                        if (e2.key === "Enter") { const v = (nickEdit[`__pr_${g.id}_${pi}`] as any).val.trim(); if (v) { g.guildPronouns = [...gPrList]; g.guildPronouns[pi] = v; saveData(); } setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: null })); forceUpdate(); }
                                                        if (e2.key === "Escape") setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: null }));
                                                    }}
                                                    onBlur={() => { const ek = nickEdit[`__pr_${g.id}_${pi}`]; const v = (ek as any)?.val?.trim(); if (v) { g.guildPronouns = [...gPrList]; g.guildPronouns[pi] = v; saveData(); } setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: null })); forceUpdate(); }} />
                                                : <span className="rs-item-text" style={{ color: C.pronoun, fontWeight: 600 }}
                                                    onDoubleClick={() => setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: { idx: pi, val: pr } }))}>{pr}</span>
                                            }
                                            <button className="rs-edit-btn" onClick={() => setNickEdit(p => ({ ...p, [`__pr_${g.id}_${pi}`]: { idx: pi, val: pr } }))}>&#9998;</button>
                                            <button className="rs-del-btn" onClick={() => { g.guildPronouns = gPrList.filter((_, j) => j !== pi); g.guildPronounsSeqIdx = 0; g.guildPronounsLastVal = null; saveData(); forceUpdate(); }}>&#10005;</button>
                                        </div>
                                    ))}
                                    </div>
                                    <div className="rs-row" style={{ marginTop: 4 }}>
                                        <TextInput value={nickInputs[`__pr_${g.id}`] ?? ""} onChange={(v: string) => setNickInputs(p => ({ ...p, [`__pr_${g.id}`]: v.slice(0, 40) }))}
                                            placeholder="Add a pronoun for this server (max 40)..."
                                            onKeyDown={(e: React.KeyboardEvent) => {
                                                if (e.key === "Enter") { const v = (nickInputs[`__pr_${g.id}`] ?? "").trim(); if (v && !gPrList.includes(v)) { g.guildPronouns = [...gPrList, v]; saveData(); setNickInputs(p => ({ ...p, [`__pr_${g.id}`]: "" })); forceUpdate(); } }
                                            }} />
                                        <Button size="small" variant="primary" className="rs-btn-sm" onClick={() => {
                                            const v = (nickInputs[`__pr_${g.id}`] ?? "").trim();
                                            if (v && !gPrList.includes(v)) { g.guildPronouns = [...gPrList, v]; saveData(); setNickInputs(p => ({ ...p, [`__pr_${g.id}`]: "" })); forceUpdate(); }
                                        }}>Add</Button>
                                        {gPrList.length > 0 && <button className="rs-clearall" onClick={() => setConfirmClear(`pr-${g.id}`)}>Clear</button>}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })}
            </div>
            <div className="rs-manual-add">
                <div className="rs-manual-add-title">Add server manually</div>
                <div style={{ display: "flex", gap: 6 }}>
                    <TextInput placeholder="Server ID (17-20 digits)" value={manualId} onChange={setManualId} style={{ flex: 1 }} />
                    <TextInput placeholder="Label (optional)" value={manualName} onChange={setManualName} style={{ flex: 1 }} />
                    <Button size="small" variant="primary" className="rs-btn-sm" onClick={addManual}>Add</Button>
                </div>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 7, flexWrap: "wrap" as const, alignItems: "center" }}>
                {confirmClear === "__enableAll"
                    ? <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, background: "rgba(67,160,71,.1)", border: "1px solid rgba(67,160,71,.3)" }}>
                        <span style={{ fontSize: 11, color: ACT, fontWeight: 700 }}>Enable all servers?</span>
                        <button onClick={() => { enableAll(); setConfirmClear(null); }} style={{ padding: "1px 8px", borderRadius: 4, border: `1px solid ${ACT}44`, background: `${ACT}18`, color: ACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>Yes</button>
                        <button onClick={() => setConfirmClear(null)} style={{ padding: "1px 8px", borderRadius: 4, border: "1px solid rgba(80,60,110,.4)", background: "rgba(15,5,35,.6)", color: "#9e9e9e", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>No</button>
                      </div>
                    : <Button variant="positive" onClick={() => setConfirmClear("__enableAll")} className="rs-btn-sm">Enable All</Button>
                }
                {confirmClear === "__disableAll"
                    ? <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, background: "rgba(120,120,120,.1)", border: "1px solid rgba(120,120,120,.3)" }}>
                        <span style={{ fontSize: 11, color: "#bdbdbd", fontWeight: 700 }}>Disable all servers?</span>
                        <button onClick={() => { disableAll(); setConfirmClear(null); }} style={{ padding: "1px 8px", borderRadius: 4, border: "1px solid #bdbdbd44", background: "#bdbdbd18", color: "#bdbdbd", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>Yes</button>
                        <button onClick={() => setConfirmClear(null)} style={{ padding: "1px 8px", borderRadius: 4, border: "1px solid rgba(80,60,110,.4)", background: "rgba(15,5,35,.6)", color: "#9e9e9e", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>No</button>
                      </div>
                    : <Button variant="secondary" onClick={() => setConfirmClear("__disableAll")} className="rs-btn-sm">Disable All</Button>
                }
                {confirmClear === "__resetNicks"
                    ? <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 6, background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.3)" }}>
                        <span style={{ fontSize: 11, color: INACT, fontWeight: 700 }}>Reset ALL server nick lists?</span>
                        <button onClick={() => { resetAllNicks(); setConfirmClear(null); }} style={{ padding: "1px 8px", borderRadius: 4, border: `1px solid ${INACT}44`, background: `${INACT}18`, color: INACT, cursor: "pointer", fontSize: 10, fontWeight: 800 }}>Yes</button>
                        <button onClick={() => setConfirmClear(null)} style={{ padding: "1px 8px", borderRadius: 4, border: "1px solid rgba(80,60,110,.4)", background: "rgba(15,5,35,.6)", color: "#9e9e9e", cursor: "pointer", fontSize: 10, fontWeight: 800 }}>No</button>
                      </div>
                    : <Button variant="dangerPrimary" onClick={() => setConfirmClear("__resetNicks")} className="rs-btn-sm">Reset All Nicks</Button>
                }
            </div>
            <div className="rs-hint" style={{ marginTop: 6 }}>
                Nicks: <b style={{ color: settings.store.nickEnabled ? C.enabled : "#ef9a9a" }}>{settings.store.nickEnabled ? "on" : "off"}</b> · {activeCount} running · {enabledCount} servers enabled
                <br />Pronouns: <b style={{ color: settings.store.serverPronounsEnabled ? C.enabled : "#ef9a9a" }}>{settings.store.serverPronounsEnabled ? "on" : "off"}</b> · {guildPronounsTimers.size} running · {settings.store.serverPronounsIntervalSeconds}s interval
            </div>
        </div>
    );
}
export function StopAllPanel({ forceUpdate }: { forceUpdate: () => void }) {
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
                    <button onClick={() => { doGlobalStop(toMs()); forceUpdate(); }}
                        style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(239,83,80,.4)", background: "rgba(239,83,80,.15)", color: "#ef9a9a" }}>
                        ⏹ Stop
                    </button>
                    <button onClick={() => { doGlobalStop(null); forceUpdate(); }}
                        style={{ padding: "4px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(171,71,188,.45)", background: "rgba(171,71,188,.14)", color: "#ce93d8" }}>
                        ⏹ Stop ∞
                    </button>
                </div>
            )}
            <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" as const }}>
                {stopped && !invisPaused && (
                    <button onClick={() => { doGlobalResume(); forceUpdate(); }}
                        style={{ padding: "4px 14px", borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1px solid rgba(67,160,71,.5)", background: "rgba(67,160,71,.15)", color: "#81c784" }}>
                        ▶ Resume Now
                    </button>
                )}
                <Button variant="primary" onClick={() => { if (!S.isManualStop && !S.wasInvisible) { startAllRotators(); forceUpdate(); } }} className="rs-btn-sm"
                    style={{ opacity: (S.isManualStop || S.wasInvisible) ? 0.4 : 1 }}>
                    ↺ Restart All Rotators
                </Button>
                <span className="rs-hint">Use after changing interval values in other tabs.</span>
            </div>
        </div>
    );
}
export function NetGuardCard({ forceUpdate }: { forceUpdate: () => void }) {
    const enabled = !!(settings.store as any).netGuardEnabled;
    const rtt = _netGetRtt();
    const th = Math.max(50, Number((settings.store as any).netGuardRttThreshold) || 200);
    const [thVal, setThVal] = React.useState(String(th));
    let statusColor = "#66bb6a";
    let statusLabel = "OK";
    if (rtt === 0) { statusColor = "#9e9e9e"; statusLabel = "unknown (no API)"; }
    else if (S.netGuardPaused) { statusColor = "#ef9a9a"; statusLabel = `PAUSED - ${rtt}ms`; }
    else if (S.netGuardMultiplier > 1) { statusColor = "#faa61a"; statusLabel = `SLOW ×${S.netGuardMultiplier} - ${rtt}ms`; }
    else { statusColor = "#66bb6a"; statusLabel = `${rtt}ms`; }
    const commitTh = (v: string) => {
        const n = Math.max(50, parseFloat(v) || 200);
        (settings.store as any).netGuardRttThreshold = n;
        setThVal(String(n));
        if (enabled) _netApply();
    };
    return (
        <div className="rs-data-card" style={{ borderColor: "rgba(38,198,218,.28)" }}>
            <div className="rs-data-title" style={{ color: "#26c6da" }}>Network Guard</div>
            <div className="rs-data-desc" style={{ marginBottom: 7 }}>Slows (×3–×5) or pauses rotators when RTT is high - reduces rate-limit spam on bad connections.</div>
            <PanelToggle label="Network Guard" color="#26c6da"
                description={enabled ? `Slow ×3 above threshold · Slow ×5 above 1.5× · Pause above 2.5×` : "All rotators run at full speed regardless of connection"}
                value={enabled}
                onChange={v => {
                    (settings.store as any).netGuardEnabled = v;
                    if (v) startNetGuard();
                    else { stopNetGuard(); if (!S.isManualStop && !S.wasInvisible && S.pluginActive) startAllRotators(); }
                    forceUpdate();
                }} />
            {enabled && (
                <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 11, color: "#9e9e9e", flexShrink: 0 }}>RTT threshold:</span>
                        <input type="number" min={50} value={thVal}
                            onChange={e => setThVal(e.target.value)}
                            onBlur={e => commitTh(e.target.value)}
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") commitTh((e.target as HTMLInputElement).value); }}
                            style={{ width: 62, background: "rgba(10,0,30,.7)", border: "1px solid rgba(38,198,218,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "2px 7px", outline: "none", textAlign: "center" }} />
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
export function ConsoleCleanerCard({ forceUpdate }: { forceUpdate: () => void }) {
    const enabled = !!(settings.store as any).consoleCleanerEnabled;
    const th = Math.max(50, Number((settings.store as any).consoleCleanThreshold) || 500);
    const [thVal, setThVal] = React.useState(String(th));
    const commitTh = (v: string) => {
        const n = Math.max(50, parseFloat(v) || 500);
        (settings.store as any).consoleCleanThreshold = n;
        setThVal(String(n));
    };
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
                    (settings.store as any).consoleCleanerEnabled = v;
                    if (v) startConsoleCleaner(); else stopConsoleCleaner();
                    forceUpdate();
                }} />
            {enabled && (
                <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 11, color: "#9e9e9e", flexShrink: 0 }}>Clear at:</span>
                        <input type="number" min={50} value={thVal}
                            onChange={e => setThVal(e.target.value)}
                            onBlur={e => commitTh(e.target.value)}
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") commitTh((e.target as HTMLInputElement).value); }}
                            style={{ width: 70, background: "rgba(10,0,30,.7)", border: "1px solid rgba(102,187,106,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "2px 7px", outline: "none", textAlign: "center" }} />
                        <span style={{ fontSize: 11, color: "#9e9e9e" }}>JS errors</span>
                        <button onClick={() => { console.clear(); S._consoleErrCount = 0; forceUpdate(); }}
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
                            <div style={{ height: "100%", width: `${pct}%`, background: barColor, transition: "width .3s, background .3s", borderRadius: 2 }} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
export function DataTab({ forceUpdate }: { forceUpdate: () => void }) {
    const [importMsg, setImportMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
    const [confirmReset, setConfirmReset] = React.useState(false);
    const isGlobalSync = settings.store.globalSync;
    async function doExport() {
        const avatars = await Promise.all(S.arAvatars.map(async e => { const { stored, ...rest } = e; return { ...rest, data: await arFullData(e) }; }));
        const blob = new Blob([JSON.stringify({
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
        }, null, 2)], { type: "application/json" });
        const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `rotator-suite-${new Date().toISOString().slice(0, 10)}.json` });
        a.click(); URL.revokeObjectURL(a.href);
    }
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
                clanRejected.clear();
                S.statusSeqIdx = 0; S.clanSeqIdx = 0; S.bioSeqIdx = 0; S.prSeqIdx = 0;
                S.statusLastVal = null; S.clanLastVal = null; S.bioLastVal = null; S.prLastVal = null;
                if (Array.isArray(p.globalNickEntries)) S.globalNickEntries = p.globalNickEntries;
                S.globalNickSeqIdx = 0; S.globalNickLastVal = null;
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
                if (typeof p.bannerMode === "string") (settings.store as any).bannerMode = p.bannerMode;
                if (typeof p.bannerIntervalSeconds === "number") (settings.store as any).bannerIntervalSeconds = p.bannerIntervalSeconds;
                if (typeof p.bannerHueRadius === "number") (settings.store as any).bannerHueRadius = p.bannerHueRadius;
                if (typeof p.bannerCustomBaseColor === "string" && bcrIsValidHex(p.bannerCustomBaseColor)) (settings.store as any).bannerCustomBaseColor = p.bannerCustomBaseColor;
                if (typeof p.bannerShowToast === "boolean") (settings.store as any).bannerShowToast = p.bannerShowToast;
                if (typeof p.bannerShowCurrentColor === "boolean") (settings.store as any).bannerShowCurrentColor = p.bannerShowCurrentColor;
                await saveDataNow(); startAllRotators();
                const d = p.exportedAt ? new Date(p.exportedAt).toLocaleString() : "unknown";
                setImportMsg({ ok: true, text: `Imported successfully (exported ${d})` });
                forceUpdate(); setTimeout(() => setImportMsg(null), 5000);
            } catch {
                setImportMsg({ ok: false, text: "Import failed - invalid or corrupt JSON" });
                setTimeout(() => setImportMsg(null), 5000);
            }
        };
        inp.click();
    }
    function doResetAll() {
        stopAllRotators();
        S.globalNicks = []; S.guilds = []; S.bioEntries = [];
        S.pronounsList = ""; S.statusEntries = []; S.statusPresets = []; S.clanIds = [];
        clanRejected.clear();
        S.statusSeqIdx = 0; S.clanSeqIdx = 0; S.bioSeqIdx = 0; S.prSeqIdx = 0;
        S.statusLastVal = null; S.clanLastVal = null; S.bioLastVal = null; S.prLastVal = null;
        S.globalNickEntries = []; S.globalNickSeqIdx = 0; S.globalNickLastVal = null;
        S.globalGuildPronouns = [];
        S.arAvatars = []; S.arSeqIndex = 0; S.arShuffleQueue = []; arStopRotator();
        S.bcrFavorites = []; S.bcrUsedFavs = []; S.bcrCurrentColor = null;
        S.storeCreatedAt = new Date().toISOString();
        S.cachedClanGuilds = []; S.lastClanFetch = 0;
        syncGuildsFromDiscord();
        saveData(); arSaveData(); bcrSaveData(); startAllRotators(); forceUpdate(); setConfirmReset(false);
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
                    onChange={v => { settings.store.globalSync = v; if (S.pluginActive) startAllRotators(); forceUpdate(); }} />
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
                    onChange={v => { settings.store.showButton = v; forceUpdate(); }} />
                <PanelToggle label="Show Header Bar Button" description="Show the Rotator Suite button in the Discord header bar (top-right, near inbox)" value={settings.store.showHeaderButton}
                    onChange={v => { settings.store.showHeaderButton = v; forceUpdate(); }} />
                <PanelToggle label="Console Logs" description="Print all rotator activity and errors to the browser console (F12)" value={settings.store.enableLogs}
                    onChange={v => { settings.store.enableLogs = v; }} />
                <PanelToggle label="Stop When Invisible" description="Automatically pause all rotators when your status is set to Invisible (resumes on visible)" value={settings.store.stopOnInvisible}
                    onChange={v => { settings.store.stopOnInvisible = v; if (v || settings.store.noStartInvisible) startInvisibleWatcher(); else stopInvisibleWatcher(); forceUpdate(); }} />
                <PanelToggle label="Don't Start When Invisible" description="Do not start rotators on plugin start/enable while invisible (they start once you become visible)" value={settings.store.noStartInvisible}
                    onChange={v => { settings.store.noStartInvisible = v; if (v) startInvisibleWatcher(); else if (!settings.store.stopOnInvisible) stopInvisibleWatcher(); forceUpdate(); }} />
                {activeLabels.length > 0 && (
                    <div style={{ fontSize: 11, color: "#9e9e9e", marginTop: 8 }}>
                        Active: <b style={{ color: C.enabled }}>{activeLabels.join(" · ")}</b>
                    </div>
                )}
                <StopAllPanel forceUpdate={forceUpdate} />
            </div>
            <NetGuardCard forceUpdate={forceUpdate} />
            <ConsoleCleanerCard forceUpdate={forceUpdate} />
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
