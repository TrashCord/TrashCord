/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { React, TextInput, UserStore } from "@webpack/common";
import { saveCloseConfig, wxBuildText, wxFetch, wxStart, wxStop } from "./engine";
import { parseDiscordEmoji, resolvePreviewField, scheduleBioLoop, scheduleClanLoop, scheduleGlobalNickLoop, schedulePronounsLoop, scheduleStatusLoop, stopBioTimer, stopClanTimer, stopGlobalNickTimer, stopPronounsTimer, stopStatusTimer } from "./rotators";
import { colorFor, getAvatarUrl, getEmojiUrl, guildTag, minutesToMs, msToLabel, parseList, reorder, settings } from "./settings";
import type { StatusEntry, StatusPreset, StatusType } from "./shared";
import { ACT, C, EVAL_SNIPPETS, EVAL_TOKENS, INACT, S, STATUS_OPTIONS, clanRejected, domTagCache, getDiscordGuilds, getGuildStore, saveData } from "./shared";
import { Collapse, ConfirmBox, PanelInterval, PanelToggle, SectionHeader, useDrag } from "./ui";

export function EvalSnippetPanel({ setDraft }: { setDraft: (v: string) => void }) {
    const [cat, setCat] = React.useState(0);
    const [builderOpen, setBuilderOpen] = React.useState(false);
    const [bLeft, setBLeft] = React.useState("");
    const [bToken, setBToken] = React.useState(0);
    const [bMid, setBMid] = React.useState("");
    const [bToken2, setBToken2] = React.useState(-1);
    const [bRight, setBRight] = React.useState("");
    const buildExpr = () => {
        const t1 = EVAL_TOKENS[bToken];
        const t2 = bToken2 >= 0 ? EVAL_TOKENS[bToken2] : null;
        const needsPad = t1.pad || (t2?.pad ?? false);
        const body = `${bLeft}${t1.code}${t2 ? bMid : ""}${t2 ? t2.code : ""}${bRight}`;
        return needsPad ? `eval var f=t=>(t<10?'0':'')+t,d=new Date();\`${body}\`` : `eval \`${body}\``;
    };
    const btnStyle = (active: boolean): React.CSSProperties => ({
        display: "inline-flex", alignItems: "center", margin: "2px 2px 2px 0", padding: "2px 7px",
        borderRadius: 5, border: `1px solid ${active ? "rgba(255,167,38,.6)" : "rgba(255,167,38,.25)"}`,
        background: active ? "rgba(255,167,38,.2)" : "rgba(255,167,38,.07)",
        color: active ? "#ffd580" : "#c8a050", cursor: "pointer", fontSize: 10, fontWeight: 700, outline: "none",
    });
    const selStyle: React.CSSProperties = { background: "rgba(10,0,30,.85)", border: "1px solid rgba(255,167,38,.4)", borderRadius: 5, color: "#ffa726", fontSize: 11, padding: "3px 6px", outline: "none" };
    const txtStyle: React.CSSProperties = { flex: 1, minWidth: 70, background: "rgba(10,0,30,.7)", border: "1px solid rgba(255,167,38,.3)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "3px 7px", outline: "none", fontFamily: "monospace" };
    return (
        <div>
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 2, marginBottom: 5 }}>
                {EVAL_SNIPPETS.map((s, ci) => (
                    <button key={s.cat} style={btnStyle(cat === ci)} onClick={() => setCat(ci)}>{s.cat}</button>
                ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap" as const, gap: 2 }}>
                {EVAL_SNIPPETS[cat].items.map(([label, snippet]) => (
                    <button key={label} title={snippet} onClick={() => setDraft(snippet)}
                        style={{ display: "inline-flex", alignItems: "center", margin: "2px 2px 2px 0", padding: "2px 8px", borderRadius: 5, border: "1px solid rgba(255,167,38,.3)", background: "rgba(255,167,38,.1)", color: "#faa61a", cursor: "pointer", fontSize: 10, fontWeight: 600, outline: "none" }}>
                        {label}
                    </button>
                ))}
            </div>
            <div style={{ marginTop: 6, borderTop: "1px solid rgba(255,167,38,.15)", paddingTop: 5 }}>
                <button onClick={() => setBuilderOpen(o => !o)}
                    style={{ fontSize: 10, fontWeight: 800, color: builderOpen ? "#ffd580" : "#c8a050", background: "none", border: "none", cursor: "pointer", outline: "none", padding: 0 }}>
                    {builderOpen ? "▾" : "▸"} Text builder - mix text with up to 2 dynamic parts
                </button>
                {builderOpen && (
                    <div style={{ marginTop: 5, display: "flex", flexDirection: "column" as const, gap: 5 }}>
                        <div style={{ fontSize: 10, color: "#9e9e9e" }}>
                            Write text around one or two dynamic parts. Example: <span style={{ fontFamily: "monospace", color: "#faa61a", userSelect: "all" as const }}>🖤 ... | HH:MM:SS ... · ... | Random flag</span>
                        </div>
                        <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" as const }}>
                            <input value={bLeft} onChange={e => setBLeft(e.target.value)} placeholder="text before..." style={txtStyle} />
                            <select value={bToken} onChange={e => setBToken(Number(e.target.value))} style={selStyle}>
                                {EVAL_TOKENS.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
                            </select>
                            {bToken2 >= 0 && (
                                <>
                                    <input value={bMid} onChange={e => setBMid(e.target.value)} placeholder="text between..." style={txtStyle} />
                                    <select value={bToken2} onChange={e => setBToken2(Number(e.target.value))} style={selStyle}>
                                        {EVAL_TOKENS.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
                                    </select>
                                </>
                            )}
                            <input value={bRight} onChange={e => setBRight(e.target.value)} placeholder="text after..." style={txtStyle} />
                        </div>
                        <div>
                            {bToken2 >= 0
                                ? <button onClick={() => { setBToken2(-1); setBMid(""); }}
                                    style={{ fontSize: 10, fontWeight: 700, color: "#c8a050", background: "none", border: "1px solid rgba(255,167,38,.25)", borderRadius: 5, padding: "2px 8px", cursor: "pointer", outline: "none" }}>
                                    − Remove 2nd dynamic part
                                </button>
                                : <button onClick={() => setBToken2(bToken === 0 ? 1 : 0)}
                                    style={{ fontSize: 10, fontWeight: 700, color: "#c8a050", background: "none", border: "1px solid rgba(255,167,38,.25)", borderRadius: 5, padding: "2px 8px", cursor: "pointer", outline: "none" }}>
                                    + Add 2nd dynamic part
                                </button>}
                        </div>
                        <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                            <span style={{ flex: 1, fontSize: 10, color: "#9e9e9e", fontFamily: "monospace", wordBreak: "break-all" as const, userSelect: "all" as const }}>{buildExpr()}</span>
                            <button onClick={() => setDraft(buildExpr())}
                                style={{ padding: "3px 11px", borderRadius: 5, border: "1px solid rgba(255,167,38,.5)", background: "rgba(255,167,38,.18)", color: "#ffd580", cursor: "pointer", fontSize: 10, fontWeight: 800, outline: "none", flexShrink: 0 }}>
                                Insert ↑
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
export function StatusLivePreview({ entry, statusType }: { entry: Pick<StatusEntry, "emojiId" | "emojiName" | "animated" | "text">; statusType: StatusType }) {
    const user = UserStore.getCurrentUser() as any;
    const dot = STATUS_OPTIONS.find(s => s.value === statusType)?.color ?? "#23a55a";
    const isEvalText = !!entry.text?.startsWith("eval ");
    const isEvalEmoji = !entry.emojiId && !!entry.emojiName?.startsWith("eval ");
    const [live, setLive] = React.useState<{ text: string; emojiName: string | null; err: boolean }>({ text: entry.text ?? "", emojiName: entry.emojiName ?? null, err: false });
    React.useEffect(() => {
        if (!isEvalText && !isEvalEmoji) {
            setLive({ text: entry.text ?? "", emojiName: entry.emojiName ?? null, err: false });
            return;
        }
        let alive = true;
        const run = async () => {
            const [t, en] = await Promise.all([
                isEvalText ? resolvePreviewField(entry.text!) : Promise.resolve({ out: entry.text ?? "", err: false }),
                isEvalEmoji ? resolvePreviewField(entry.emojiName!) : Promise.resolve({ out: entry.emojiName ?? null, err: false }),
            ]);
            if (alive) setLive({ text: t.out, emojiName: en.out, err: t.err || en.err });
        };
        run();
        const id = setInterval(run, 1000);
        return () => { alive = false; clearInterval(id); };
    }, [entry.text, entry.emojiName, isEvalText, isEvalEmoji]);
    return (
        <div className="rs-status-preview">
            <div style={{ position: "relative", flexShrink: 0 }}>
                <img className="rs-preview-avatar"
                    src={user ? getAvatarUrl(user.id, user.avatar) : undefined}
                    alt="" />
                <span style={{ position: "absolute", bottom: 0, right: 0, width: 10, height: 10, borderRadius: "50%", background: dot === "#9c67ff" ? "linear-gradient(135deg,#9c67ff,#6a1fff)" : dot, border: "2px solid rgba(20,5,50,.9)", display: "block" }} />
            </div>
            <div className="rs-preview-info">
                <div className="rs-preview-label">PREVIEW{(isEvalText || isEvalEmoji) && <span style={{ color: live.err ? "#ef9a9a" : "#ffa726", marginLeft: 5 }}>· {live.err ? "eval error" : "live eval"}</span>}</div>
                <div className="rs-preview-name">{user?.username ?? "user"}</div>
                <div className="rs-preview-row">
                    {entry.emojiId
                        ? <img className="rs-preview-emoji-img" src={getEmojiUrl(entry.emojiId, entry.animated)} alt="" />
                        : live.emojiName
                            ? <span className="rs-preview-emoji">{live.emojiName}</span>
                            : null}
                    <span className="rs-preview-text" style={live.err ? { color: "#ef9a9a", fontFamily: "monospace", fontSize: 11 } : undefined}>{live.text || <em>No text set...</em>}</span>
                </div>
            </div>
        </div>
    );
}
export function StatusTypeSelector({ value, onChange }: { value: StatusType; onChange: (v: StatusType) => void }) {
    const hint = STATUS_OPTIONS.find(s => s.value === value)?.hint ?? "";
    return (
        <div>
            <div className="rs-status-type-row">
                {STATUS_OPTIONS.map(s => (
                    <button key={s.value}
                        title={s.hint}
                        className={`rs-status-type-btn${value === s.value ? " active" : ""}`}
                        style={value === s.value ? { color: s.color, borderColor: s.color } : {}}
                        onClick={() => onChange(s.value)}>
                        <span className="rs-status-type-dot" style={{ background: s.color }} />
                        {s.label}
                    </button>
                ))}
            </div>
            {hint && <div style={{ fontSize: 10, color: "#757575", marginTop: 3, lineHeight: 1.4, paddingLeft: 2 }}>{hint}</div>}
        </div>
    );
}
export function ClearAfterSelector({ value, onChange }: { value: number; onChange: (v: number) => void }) {
    const [raw, setRaw] = React.useState(value > 0 ? String(Math.round(value / 60000)) : "");
    const commit = () => onChange(minutesToMs(raw));
    return (
        <div style={{ margin: "4px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 11, color: C.hint, flexShrink: 0 }}>Clear after:</span>
                <input value={raw} onChange={e => setRaw(e.target.value)} onBlur={commit}
                    onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") commit(); }}
                    placeholder="0 = never"
                    style={{ width: 72, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "2px 6px", outline: "none", fontFamily: "monospace" }} />
                <span style={{ fontSize: 11, color: "#757575" }}>min</span>
            </div>
            <div style={{ fontSize: 10, color: "#8174a3", marginTop: 2, lineHeight: 1.4 }}>Wipes this status back to blank N minutes after it's set - leave 0 to keep it until the next rotation.</div>
        </div>
    );
}
export function StatusRunModeSelector({ presets, forceUpdate }: { presets: StatusPreset[]; forceUpdate: () => void }) {
    const mode = settings.store.statusRunMode as "all" | "presets" | "none";
    const getSel = (): string[] => { try { return JSON.parse(settings.store.statusSelectedPresets || "[]"); } catch { return []; } };
    const setSel = (v: string[]) => { settings.store.statusSelectedPresets = JSON.stringify(v); forceUpdate(); };
    const selected = getSel();
    const setMode = (m: "all" | "presets" | "none") => {
        settings.store.statusRunMode = m;
        if (S.pluginActive) { stopStatusTimer(); if (settings.store.statusEnabled && m !== "none" && !settings.store.globalSync) scheduleStatusLoop(); }
        forceUpdate();
    };
    const togglePreset = (name: string) => {
        const next = selected.includes(name) ? selected.filter(x => x !== name) : [...selected, name];
        setSel(next);
        if (S.pluginActive && settings.store.statusEnabled && !settings.store.globalSync) { stopStatusTimer(); scheduleStatusLoop(); }
    };
    const MODES: { key: "all" | "presets" | "none"; label: string; cls: string; hint: string }[] = [
        { key: "all", label: "All Entries", cls: "active-all", hint: "Cycle through every status entry regardless of preset" },
        { key: "presets", label: "Selected Presets", cls: "active-presets", hint: "Only cycle entries belonging to the checked presets below" },
        { key: "none", label: "None", cls: "active-none", hint: "Status rotator is paused - no entries will be cycled" },
    ];
    const activeHint = MODES.find(m => m.key === mode)?.hint ?? "";
    const pool = (() => {
        if (mode === "none") return 0;
        if (mode !== "presets") return S.statusEntries.length;
        return S.statusEntries.filter(e => e.preset && selected.includes(e.preset)).length;
    })();
    return (
        <div style={{ marginBottom: 4 }}>
            <div style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".7px", color: C.status, marginBottom: 5 }}>
                Run Mode - pool: <span style={{ color: pool > 0 ? C.enabled : C.del }}>{pool} entries</span>
            </div>
            <div className="rs-run-mode-row">
                {MODES.map(m => (
                    <button key={m.key}
                        className={`rs-run-mode-btn${mode === m.key ? ` ${m.cls}` : ""}`}
                        onClick={() => setMode(m.key)}>
                        {m.label}
                    </button>
                ))}
            </div>
            <div className="rs-run-mode-hint">{activeHint}</div>
            {mode === "presets" && (
                <div className="rs-preset-check-row">
                    {presets.length === 0 && <span style={{ fontSize: 11, color: "#8174a3", fontStyle: "italic" }}>No presets yet - create one below.</span>}
                    {presets.map(p => {
                        const cnt = S.statusEntries.filter(e => e.preset === p.name).length;
                        const checked = selected.includes(p.name);
                        return (
                            <div key={p.id} className="rs-preset-check-item" onClick={() => togglePreset(p.name)}>
                                <div className={`rs-preset-check-box${checked ? " checked" : ""}`}>
                                    {checked && <svg width="9" height="9" viewBox="0 0 24 24" fill="#fff"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>}
                                </div>
                                <span className="rs-preset-check-label" style={{ color: checked ? "#e8d5ff" : "#6a5a8a" }}>{p.name}</span>
                                <span className="rs-preset-check-count">{cnt} {cnt === 1 ? "entry" : "entries"}</span>
                            </div>
                        );
                    })}
                    {presets.length > 0 && (
                        <div style={{ display: "flex", gap: 6, marginTop: 4, paddingTop: 4, borderTop: "1px solid rgba(124,77,255,.15)" }}>
                            <button className="rs-btn" style={{ background: "rgba(124,77,255,.25)", fontSize: 10, padding: "2px 9px" }}
                                onClick={() => setSel(presets.map(p => p.name))}>Select All</button>
                            <button className="rs-btn" style={{ background: "rgba(80,60,110,.25)", fontSize: 10, padding: "2px 9px" }}
                                onClick={() => setSel([])}>Clear</button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
export function OnCloseStatusPanel({ forceUpdate }: { forceUpdate: () => void }) {
    const [enabled, setEnabled] = React.useState(S.closeStatusEnabled);
    const [text, setText] = React.useState(S.closeStatusText);
    const [emoji, setEmoji] = React.useState(S.closeStatusEmoji);
    const [type, setType] = React.useState<StatusType>(S.closeStatusType);
    const save = () => {
        S.closeStatusText = text.trim(); S.closeStatusEmoji = emoji.trim(); S.closeStatusType = type;
        void saveCloseConfig(); forceUpdate();
    };
    return (
        <div>
            <PanelToggle label="On-Close Status" description="Apply a fixed status when Discord closes (beforeunload - not fired on crash/kill)"
                value={enabled} color="#64b5f6"
                onChange={v => { S.closeStatusEnabled = v; setEnabled(v); void saveCloseConfig(); forceUpdate(); }} />
            {enabled && (
                <div style={{ display: "flex", flexDirection: "column", gap: 5, padding: "7px 10px", border: "1px solid rgba(100,181,246,.2)", borderRadius: 7, background: "rgba(10,20,50,.5)", marginTop: 3 }}>
                    <StatusTypeSelector value={type} onChange={v => { setType(v); S.closeStatusType = v; void saveCloseConfig(); }} />
                    <div style={{ display: "flex", gap: 6 }}>
                        <input value={emoji} onChange={e => setEmoji(e.target.value)} onBlur={save}
                            placeholder="Emoji (opt.)"
                            style={{ width: 110, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "3px 7px", outline: "none", fontFamily: "monospace" }} />
                        <input value={text} onChange={e => setText(e.target.value)} onBlur={save}
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") save(); }}
                            placeholder="Status text..."
                            style={{ flex: 1, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "3px 7px", outline: "none" }} />
                    </div>
                    <div style={{ fontSize: 10, color: "#64b5f6", opacity: .7 }}>
                        <b>Auto</b> = keep current presence, only update text. Leave text empty to clear status on close.
                    </div>
                </div>
            )}
        </div>
    );
}
export function WeatherPanel({ forceUpdate }: { forceUpdate: () => void }) {
    const s = settings.store as any;
    const [city, setCity] = React.useState<string>(s.weatherCity ?? "");
    const [template, setTemplate] = React.useState<string>(s.weatherTemplate ?? "{emoji} {temp} · {city}");
    const [fetching, setFetching] = React.useState(false);
    const [localUnit, setLocalUnit] = React.useState<string>(s.weatherUnit ?? "C");
    const useF = localUnit === "F";
    const preview = S.wxCache ? wxBuildText(S.wxCache, template, useF) : null;
    const doFetch = async () => {
        const c = city.trim(); if (!c) return;
        setFetching(true);
        const r = await wxFetch(c);
        if (r) {
            S.wxCache = r;
            (window as any).__rsWx = { emoji: r.emoji, tempC: r.tempC, tempF: r.tempF, city: r.city, condition: r.condition };
        }
        setFetching(false); forceUpdate();
    };
    const toggleUnit = () => {
        const next = localUnit === "C" ? "F" : "C";
        s.weatherUnit = next; setLocalUnit(next); forceUpdate();
    };
    const rowStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, margin: "5px 0" };
    const inputBase: React.CSSProperties = { background: "rgba(10,0,30,.7)", border: "1px solid rgba(100,181,246,.3)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "3px 7px", outline: "none" };
    const btnBase: React.CSSProperties = { padding: "3px 10px", borderRadius: 6, border: "1px solid rgba(100,181,246,.4)", background: "rgba(100,181,246,.1)", color: "#64b5f6", cursor: "pointer", fontSize: 11, fontWeight: 800 as const, outline: "none", flexShrink: 0 };
    return (
        <div style={{ border: "1px solid rgba(100,181,246,.28)", borderRadius: 9, padding: "9px 11px", marginTop: 6, background: "rgba(10,20,50,.45)" }}>
            <PanelToggle label="Keep weather updated" description="Keep weather data cached - enables window.__rsWx in eval snippets"
                value={s.weatherEnabled} color="#64b5f6"
                onChange={v => { s.weatherEnabled = v; if (v) wxStart(); else wxStop(); forceUpdate(); }} />
            <div style={rowStyle}>
                <input value={city} onChange={e => setCity(e.target.value)}
                    onBlur={() => { s.weatherCity = city.trim(); }}
                    onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") { s.weatherCity = city.trim(); void doFetch(); } }}
                    placeholder="City (e.g. Rome, New York)"
                    style={{ ...inputBase, flex: 1, fontSize: 12 }} />
                <button onClick={toggleUnit} style={btnBase}>°{localUnit}</button>
                <button onClick={doFetch} disabled={fetching || !city.trim()}
                    style={{ ...btnBase, opacity: (fetching || !city.trim()) ? .45 : 1 }}>
                    {fetching ? "…" : "Fetch"}
                </button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0" }}>
                <span style={{ fontSize: 11, color: "#757575", flexShrink: 0 }}>Refresh every</span>
                <input type="number" defaultValue={s.weatherIntervalMin ?? 15}
                    onBlur={(e: React.FocusEvent<HTMLInputElement>) => { s.weatherIntervalMin = Math.max(1, parseInt(e.target.value) || 15); if (S.pluginActive && s.weatherEnabled) wxStart(); }}
                    style={{ ...inputBase, width: 52, textAlign: "center", fontFamily: "monospace" }} />
                <span style={{ fontSize: 11, color: "#757575" }}>min</span>
            </div>
            {S.wxCache && (
                <div style={{ fontSize: 10, color: "#64b5f6", margin: "5px 0", padding: "5px 9px", borderRadius: 5, background: "rgba(100,181,246,.07)", border: "1px solid rgba(100,181,246,.18)", lineHeight: 1.5 }}>
                    <b style={{ color: "#4fc3f7" }}>{S.wxCache.emoji} {S.wxCache.tempC}°C / {S.wxCache.tempF}°F</b> · {S.wxCache.city}
                    {S.wxCache.condition ? <span style={{ color: "#9e9e9e" }}> - {S.wxCache.condition}</span> : null}
                </div>
            )}
            <div style={{ borderTop: "1px solid rgba(100,181,246,.15)", marginTop: 8, paddingTop: 8 }}>
                <PanelToggle label="Standalone Weather Status" description="Set Discord status directly from weather (independent from rotator)"
                    value={s.weatherStandaloneEnabled} color="#4fc3f7" compact
                    onChange={v => { s.weatherStandaloneEnabled = v; forceUpdate(); }} />
                {s.weatherStandaloneEnabled && (
                    <div style={{ marginTop: 5, display: "flex", flexDirection: "column", gap: 5 }}>
                        <div style={{ fontSize: 10, color: "#9e9e9e" }}>
                            Tokens: <span style={{ fontFamily: "monospace", color: "#ffd580" }}>{"{emoji}  {temp}  {city}  {condition}"}</span>
                        </div>
                        <input value={template} onChange={e => setTemplate(e.target.value)}
                            onBlur={() => { s.weatherTemplate = template; }}
                            placeholder="{emoji} {temp} · {city}"
                            style={{ ...inputBase, width: "100%", boxSizing: "border-box" as const, fontFamily: "monospace" }} />
                        <div style={{ fontSize: 10, color: "#4fc3f7", padding: "4px 8px", borderRadius: 5, background: "rgba(79,195,247,.07)", border: "1px solid rgba(79,195,247,.15)" }}>
                            Preview: {preview ?? <em style={{ color: "#8174a3" }}>fetch weather first</em>}
                        </div>
                    </div>
                )}
            </div>
            <div style={{ fontSize: 10, color: "#8174a3", marginTop: 8, lineHeight: 1.6 }}>
                Eval tokens: <span style={{ fontFamily: "monospace", color: "#faa61a" }}>window.__rsWx?.emoji</span> · <span style={{ fontFamily: "monospace", color: "#faa61a" }}>tempC</span> · <span style={{ fontFamily: "monospace", color: "#faa61a" }}>tempF</span> · <span style={{ fontFamily: "monospace", color: "#faa61a" }}>city</span> · <span style={{ fontFamily: "monospace", color: "#faa61a" }}>condition</span>
            </div>
        </div>
    );
}
export function PresetClearAfterRow({ preset, currentMs, onApply }: { preset: StatusPreset; currentMs: number; onApply: (ms: number) => void }) {
    const [rawMin, setRawMin] = React.useState(currentMs > 0 ? String(Math.round(currentMs / 60000)) : "");
    const commit = () => onApply(minutesToMs(rawMin));
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
            <span style={{ fontSize: 10, color: "#757575", flexShrink: 0 }}>Auto-clear all:</span>
            <input value={rawMin} onChange={e => setRawMin(e.target.value)} onBlur={commit}
                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") commit(); }}
                placeholder="0 = never"
                style={{ width: 64, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.3)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "2px 6px", outline: "none", fontFamily: "monospace" }} />
            <span style={{ fontSize: 11, color: "#757575" }}>min</span>
            <button className="rs-btn" style={{ background: "rgba(124,77,255,.25)", fontSize: 10, padding: "2px 9px" }} onClick={commit}>Apply to "{preset.name}"</button>
        </div>
    );
}
export function StatusTab({ forceUpdate }: { forceUpdate: () => void }) {
    const [draft, setDraft] = React.useState("");
    const [draftStatusType, setDraftStatusType] = React.useState<StatusType>("online");
    const [draftPreset, setDraftPreset] = React.useState("");
    const [draftClearAfter, setDraftClearAfter] = React.useState(0);
    const [newPresetName, setNewPresetName] = React.useState("");
    const [editIdx, setEditIdx] = React.useState<number | null>(null);
    const [editText, setEditText] = React.useState("");
    const [editStatusType, setEditStatusType] = React.useState<StatusType>("online");
    const [editPreset, setEditPreset] = React.useState("");
    const [editClearAfter, setEditClearAfter] = React.useState(0);
    const [confirm, setConfirm] = React.useState(false);
    const [filterPreset, setFilterPreset] = React.useState<string | null>(null);
    const [presetEditIdx, setPresetEditIdx] = React.useState<number | null>(null);
    const [presetEditVal, setPresetEditVal] = React.useState("");
    const [presetDelConfirm, setPresetDelConfirm] = React.useState<string | null>(null);
    const list = S.statusEntries;
    const presets = S.statusPresets;
    const filteredList = filterPreset ? list.filter(e => e.preset === filterPreset) : list;
    const previewEntry = editIdx !== null && list[editIdx] ? list[editIdx] : parseDiscordEmoji(draft);
    const previewStatus = editIdx !== null && list[editIdx] ? (list[editIdx].status ?? "online") : draftStatusType;
    const { props: dProps, cls } = useDrag((f, t) => {
        const realF = list.indexOf(filteredList[f]);
        const realT = list.indexOf(filteredList[t]);
        if (realF !== -1 && realT !== -1) {
            S.statusEntries = reorder(list, realF, realT);
            S.statusSeqIdx = 0; S.statusLastVal = null;
            saveData(); forceUpdate();
        }
    });
    const { props: presetDProps, cls: presetCls } = useDrag((f, t) => {
        S.statusPresets = reorder(presets, f, t);
        saveData(); forceUpdate();
    });
    function add() {
        const v = draft.trim(); if (!v) return;
        const parsed = parseDiscordEmoji(v);
        if (!parsed.text && !parsed.emojiId && !parsed.emojiName) return;
        S.statusEntries = [...list, { ...parsed, status: draftStatusType, preset: draftPreset.trim() || undefined, clearAfter: draftClearAfter || undefined }];
        S.statusSeqIdx = 0; S.statusLastVal = null;
        saveData(); setDraft(""); setDraftPreset(""); setDraftClearAfter(0); forceUpdate();
    }
    function remove(i: number) {
        S.statusEntries = list.filter((_, j) => j !== i);
        S.statusSeqIdx = 0; S.statusLastVal = null;
        saveData(); forceUpdate();
    }
    function startEdit(i: number) {
        const e = list[i];
        const raw = e.emojiId
            ? `<${e.animated ? "a" : ""}:${e.emojiName}:${e.emojiId}> ${e.text}`
            : e.emojiName ? `${e.emojiName} ${e.text}` : e.text;
        setEditIdx(i); setEditText(raw.trim()); setEditStatusType(e.status ?? "online"); setEditPreset(e.preset ?? ""); setEditClearAfter(e.clearAfter ?? 0);
    }
    function saveEdit(i: number) {
        const v = editText.trim(); if (!v) { setEditIdx(null); return; }
        const parsed = parseDiscordEmoji(v);
        const updated = [...list];
        updated[i] = { ...parsed, status: editStatusType, preset: editPreset.trim() || undefined, clearAfter: editClearAfter || undefined };
        S.statusEntries = updated; saveData(); setEditIdx(null); forceUpdate();
    }
    function addPreset() {
        const name = newPresetName.trim(); if (!name) return;
        if (S.statusPresets.some(p => p.name.toLowerCase() === name.toLowerCase())) return;
        S.statusPresets = [...S.statusPresets, { id: Date.now().toString(), name }];
        setNewPresetName(""); saveData(); forceUpdate();
    }
    function removePreset(id: string) {
        const pName = presets.find(p => p.id === id)?.name;
        S.statusPresets = presets.filter(p => p.id !== id);
        if (pName) S.statusEntries = list.map(e => e.preset === pName ? { ...e, preset: undefined } : e);
        if (filterPreset === pName) setFilterPreset(null);
        saveData(); forceUpdate();
    }
    function renamePreset(i: number) {
        const old = presets[i];
        const name = presetEditVal.trim();
        setPresetEditIdx(null);
        if (!old || !name || name === old.name) return;
        if (presets.some((p, j) => j !== i && p.name.toLowerCase() === name.toLowerCase())) return;
        S.statusPresets = presets.map((p, j) => j === i ? { ...p, name } : p);
        S.statusEntries = list.map(e => e.preset === old.name ? { ...e, preset: name } : e);
        try {
            const sel: string[] = JSON.parse(settings.store.statusSelectedPresets || "[]");
            if (sel.includes(old.name)) settings.store.statusSelectedPresets = JSON.stringify(sel.map(s => s === old.name ? name : s));
        } catch {}
        if (filterPreset === old.name) setFilterPreset(name);
        if (draftPreset === old.name) setDraftPreset(name);
        if (editPreset === old.name) setEditPreset(name);
        saveData(); forceUpdate();
    }
    function applyPresetClearAfter(presetName: string, ms: number) {
        S.statusEntries = list.map(e => e.preset === presetName ? { ...e, clearAfter: ms || undefined } : e);
        saveData(); forceUpdate();
    }
    return (
        <div>
            <div className="rs-settings-panel">
                <PanelToggle label="Enabled" description="Automatically cycle your Discord custom status" value={settings.store.statusEnabled} color={C.status}
                    onChange={v => { settings.store.statusEnabled = v; if (S.pluginActive) { stopStatusTimer(); if (v && !settings.store.globalSync) scheduleStatusLoop(); } }} />
                <PanelToggle label="Randomize" description="Pick randomly instead of cycling in order" value={settings.store.statusRandomize} color={C.status}
                    onChange={v => { settings.store.statusRandomize = v; }} />
                <PanelInterval label="Interval" description="Seconds between status changes (ignored when Master Sync is ON)"
                    storeKey="statusIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.statusEnabled && !settings.store.globalSync) { stopStatusTimer(); scheduleStatusLoop(); } }} />
                <div className="rs-divider" style={{ margin: "6px 0" }} />
                <StatusRunModeSelector presets={S.statusPresets} forceUpdate={forceUpdate} />
                <div className="rs-divider" style={{ margin: "6px 0" }} />
                <OnCloseStatusPanel forceUpdate={forceUpdate} />
            </div>
            <div className="rs-divider" style={{ margin: "8px 0" }} />
            <Collapse title="🌤 Weather integration" color="#64b5f6"><WeatherPanel forceUpdate={forceUpdate} /></Collapse>
            <div className="rs-divider" style={{ margin: "8px 0" }} />
            <StatusLivePreview entry={previewEntry} statusType={previewStatus} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.status }}>Add Status</span>
            </div>
            <textarea className="rs-status-draft" value={draft} onChange={e => setDraft(e.target.value)}
                placeholder="Status text... or Discord emoji <:name:id> + text" rows={2}
                onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter") { e.preventDefault(); if (e.ctrlKey) add(); } }} />
            <Collapse title="⚡ Eval prefix - dynamic JS" color="#faa61a">
<div style={{ userSelect: "text" as const }}>
                <div style={{ fontSize: 10, color: "#9e9e9e", marginBottom: 5 }}>
                    Prefix with <span style={{ fontFamily: "monospace", background: "rgba(255,167,38,.2)", padding: "0px 5px", borderRadius: 3, color: "#ffd580", userSelect: "all" as const, letterSpacing: 1 }}>eval&nbsp;</span> to evaluate JS live. Click snippet to insert:
                </div>
                <EvalSnippetPanel setDraft={setDraft} />
            </div></Collapse>
            <StatusTypeSelector value={draftStatusType} onChange={setDraftStatusType} />
            <ClearAfterSelector value={draftClearAfter} onChange={setDraftClearAfter} />
            {presets.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
                    <span style={{ fontSize: 11, color: C.hint }}>Preset:</span>
                    <select value={draftPreset} onChange={e => setDraftPreset(e.target.value)}
                        style={{ flex: 1, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.3)", borderRadius: 6, color: "#f0eaff", fontSize: 11, padding: "2px 6px", outline: "none" }}>
                        <option value="">- none -</option>
                        {presets.map(p => <option key={p.id} value={p.name} style={{ color: "#000" }}>{p.name}</option>)}
                    </select>
                </div>
            )}
            <div style={{ marginBottom: 8 }}>
                <button className="rs-btn" style={{ background: C.status }} onClick={add}>+ Add</button>
            </div>
            <div className="rs-divider" />
            <Collapse title="Preset groups" color={C.status} badge={presets.length}>
            <div className="rs-hint" style={{ marginBottom: 5 }}>
                Group entries to cycle only a chosen subset (Run Mode above) or to share a bulk auto-clear timer. Drag ⠿ to reorder, click name to filter the list below, ✎ to rename.
            </div>
            <div className="rs-preset-pill-row">
                <button className="rs-preset-tag"
                    style={{ cursor: "pointer", opacity: filterPreset === null ? 1 : .5 }}
                    onClick={() => setFilterPreset(null)}>All ({list.length})</button>
            </div>
            {presets.length === 0 && <div className="rs-empty" style={{ marginBottom: 6 }}>No presets yet. Add one below.</div>}
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }}>
                {presets.map((p, i) => {
                    const cnt = list.filter(e => e.preset === p.name).length;
                    const curMs = list.find(e => e.preset === p.name)?.clearAfter ?? 0;
                    return (
                        <div key={p.id} {...presetDProps(i)} className={presetCls(i, "rs-item rs-item-compact")}
                            style={{ flexDirection: "column", alignItems: "stretch" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span className="rs-drag">⠿</span>
                                {presetEditIdx === i ? (
                                    <input autoFocus className="rs-item-input" maxLength={32} value={presetEditVal}
                                        onChange={e => setPresetEditVal(e.target.value)}
                                        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") renamePreset(i); if (e.key === "Escape") setPresetEditIdx(null); }}
                                        onBlur={() => renamePreset(i)} />
                                ) : (
                                    <span className="rs-preset-tag" style={{ cursor: "pointer", flex: 1, opacity: filterPreset === p.name ? 1 : .6 }}
                                        onClick={() => setFilterPreset(filterPreset === p.name ? null : p.name)}
                                        onDoubleClick={() => { setPresetEditIdx(i); setPresetEditVal(p.name); }}>
                                        {p.name} ({cnt})
                                    </span>
                                )}
                                <button className="rs-edit-btn" onClick={() => { setPresetEditIdx(i); setPresetEditVal(p.name); }} title="Rename preset">&#9998;</button>
                                <button className="rs-del-btn" onClick={() => setPresetDelConfirm(p.id)} title="Delete preset">✕</button>
                            </div>
                            {presetDelConfirm === p.id
                                ? <ConfirmBox msg={`Delete preset "${p.name}"?`} onConfirm={() => { removePreset(p.id); setPresetDelConfirm(null); }} onCancel={() => setPresetDelConfirm(null)} />
                                : <PresetClearAfterRow preset={p} currentMs={curMs} onApply={ms => applyPresetClearAfter(p.name, ms)} />}
                        </div>
                    );
                })}
            </div>
            <div className="rs-add-preset-row">
                <TextInput value={newPresetName} onChange={setNewPresetName} placeholder="New preset name..."
                    onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") addPreset(); }} />
                <Button size="small" variant="primary" onClick={addPreset} className="rs-btn-sm">+ Preset</Button>
            </div>
            </Collapse>
            <div className="rs-divider" style={{ margin: "8px 0" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 5 }}>
                <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.status }}>
                    List {filterPreset ? `"${filterPreset}"` : "- All"}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="rs-count">{filteredList.length}</span>
                    {list.length > 0 && <button className="rs-clearall" onClick={() => setConfirm(true)}>Clear All</button>}
                </div>
            </div>
            {filteredList.length === 0 && <div className="rs-empty">No entries yet. Add one above.</div>}
            <div style={{ maxHeight: 280, overflowY: "auto", paddingRight: 2 }}>
            {filteredList.map((entry, fi) => {
                const i = list.indexOf(entry);
                const isEdit = editIdx === i;
                const dot = STATUS_OPTIONS.find(s => s.value === (entry.status ?? "online"))?.color ?? "#23a55a";
                return (
                    <div key={`st_${i}`} {...dProps(fi)} className={cls(fi, "rs-item")}>
                        <span className="rs-drag">⠿</span>
                        {entry.emojiId
                            ? <img style={{ width: 16, height: 16, objectFit: "contain", flexShrink: 0 }} src={getEmojiUrl(entry.emojiId, entry.animated)} alt="" />
                            : entry.emojiName
                                ? <span className="rs-item-icon">{entry.emojiName}</span>
                                : null}
                        {isEdit ? (
                            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
                                <input autoFocus className="rs-item-input" value={editText}
                                    onChange={e => setEditText(e.target.value)}
                                    onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") saveEdit(i); if (e.key === "Escape") setEditIdx(null); }} />
                                <StatusTypeSelector value={editStatusType} onChange={setEditStatusType} />
                                <ClearAfterSelector value={editClearAfter} onChange={setEditClearAfter} />
                                {presets.length > 0 && (
                                    <select value={editPreset} onChange={e => setEditPreset(e.target.value)}
                                        style={{ background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.3)", borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "2px 5px", outline: "none" }}>
                                        <option value="">- no preset -</option>
                                        {presets.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                                    </select>
                                )}
                                <div style={{ display: "flex", gap: 4 }}>
                                    <button className="rs-btn" style={{ background: C.status, fontSize: 11, padding: "2px 9px" }} onClick={() => saveEdit(i)}>✓ Save</button>
                                    <button className="rs-btn" style={{ background: "rgba(100,80,140,.35)", fontSize: 11, padding: "2px 9px" }} onClick={() => setEditIdx(null)}>✕</button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <span className="rs-item-text" style={{ flex: 1 }} onClick={() => startEdit(i)}>
                                    {entry.text || <em style={{ color: "#8174a3" }}>(emoji only)</em>}
                                </span>
                                {(entry.text?.startsWith("eval ") || entry.emojiName?.startsWith("eval ")) && (
                                    <span style={{ fontSize: 9, padding: "1px 5px", borderRadius: 6, background: "rgba(255,167,38,.15)", color: "#ffa726", fontWeight: 800, border: "1px solid rgba(255,167,38,.3)", flexShrink: 0 }}>EVAL</span>
                                )}
                                <span className="rs-entry-status-dot" style={{ background: dot }} title={entry.status ?? "online"} />
                                {entry.clearAfter && entry.clearAfter > 0 && (
                                    <span style={{ fontSize: 9, padding: "1px 5px", borderRadius: 6, background: "rgba(66,165,245,.12)", color: "#64b5f6", fontWeight: 800, border: "1px solid rgba(66,165,245,.25)", flexShrink: 0 }}>
                                        {msToLabel(entry.clearAfter)}
                                    </span>
                                )}
                                {entry.preset && <span className="rs-preset-tag" style={{ fontSize: 9 }}>{entry.preset}</span>}
                            </>
                        )}
                        {!isEdit && <button className="rs-del-btn" onClick={() => remove(i)}>✕</button>}
                    </div>
                );
            })}
            </div>
            {confirm && <ConfirmBox msg="Delete all status entries?" onConfirm={() => { S.statusEntries = []; S.statusSeqIdx = 0; S.statusLastVal = null; saveData(); forceUpdate(); setConfirm(false); }} onCancel={() => setConfirm(false)} />}
            <div className="rs-hint" style={{ marginTop: 6 }}>
                Ctrl+Enter to add · Drag ⠿ to reorder · Click text to rename · <b style={{ color: settings.store.statusEnabled ? C.enabled : "#757575" }}>{settings.store.statusEnabled ? "Enabled" : "Disabled"}</b>, swapping status text every <b style={{ color: C.data }}>{settings.store.statusIntervalSeconds}s</b> {settings.store.statusRandomize ? <>in <b style={{ color: "#ab47bc" }}>random</b> order</> : <>in <b style={{ color: "#ab47bc" }}>sequential</b> order</>}. The blue badge on an entry is its own auto-clear timer (wipes that one status after N minutes); the "Auto-clear all" box on a preset sets that timer for every entry in the group at once.
            </div>
        </div>
    );
}
export function OnCloseClanPanel({ forceUpdate }: { forceUpdate: () => void }) {
    const [enabled, setEnabled] = React.useState(S.closeClanEnabled);
    const [id, setId] = React.useState(S.closeClanId);
    const save = () => { S.closeClanId = id.trim(); void saveCloseConfig(); forceUpdate(); };
    const resolved = React.useMemo((): { name: string; tag: string | null } | null => {
        const v = id.trim();
        if (!/^\d{17,20}$/.test(v)) return null;
        try {
            updateDomTagCache();
            const gs = getGuildStore()?.getGuilds?.() ?? {};
            const g = gs[v];
            if (g) {
                const storeTag = guildTag(g);
                const tag = (storeTag ?? domTagCache.get(v) ?? S.clanServerNames[v]?.tag ?? null) as string | null;
                return { name: g.name as string, tag };
            }
            const saved = S.clanServerNames[v];
            if (saved) return saved;
        } catch {}
        return null;
    }, [id]);
    return (
        <div>
            <PanelToggle label="On-Close Clan" description="Switch to a specific clan server when Discord closes (beforeunload - not fired on crash/kill)"
                value={enabled} color={C.clan}
                onChange={v => { S.closeClanEnabled = v; setEnabled(v); void saveCloseConfig(); forceUpdate(); }} />
            {enabled && (
                <div style={{ display: "flex", flexDirection: "column", gap: 5, padding: "7px 10px", border: `1px solid ${C.clan}33`, borderRadius: 7, background: "rgba(10,20,50,.5)", marginTop: 3 }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <span style={{ fontSize: 11, color: C.hint, flexShrink: 0 }}>Clan Server ID:</span>
                        <input value={id} onChange={e => setId(e.target.value)} onBlur={save}
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") save(); }}
                            placeholder="Server ID (17-20 digits)..."
                            style={{ flex: 1, background: "rgba(10,0,30,.7)", border: `1px solid ${C.clan}44`, borderRadius: 5, color: "#f0eaff", fontSize: 11, padding: "3px 7px", outline: "none", fontFamily: "monospace" }} />
                    </div>
                    {id.trim() && !/^\d{17,20}$/.test(id.trim()) && (
                        <div style={{ fontSize: 10, color: "#ef9a9a" }}>⚠ Invalid ID - must be 17-20 digits.</div>
                    )}
                    {resolved && (
                        <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 8px", borderRadius: 5, background: `${C.clan}10`, border: `1px solid ${C.clan}30` }}>
                            <span style={{ fontSize: 10, color: C.clan, fontWeight: 700 }}>✓ Detected:</span>
                            <span style={{ fontSize: 11, color: "#e8d5ff", fontWeight: 600, flex: 1 }}>{resolved.name}</span>
                            {resolved.tag
                                ? <span style={{ fontSize: 9, padding: "1px 6px", borderRadius: 8, background: `${C.clan}30`, color: C.clan, border: `1px solid ${C.clan}55`, fontWeight: 800 }}>[{resolved.tag}]</span>
                                : <span style={{ fontSize: 9, color: "#5a7a9a", opacity: .7 }}>no tag</span>
                            }
                        </div>
                    )}
                    {id.trim() && /^\d{17,20}$/.test(id.trim()) && !resolved && (
                        <div style={{ fontSize: 10, color: "#faa61a", opacity: .8 }}>⚠ Server not found in your guild list or cache.</div>
                    )}
                    <div style={{ fontSize: 10, color: C.hint, opacity: .7 }}>Paste the ID of the server whose clan badge you want to show upon closure.</div>
                </div>
            )}
        </div>
    );
}
export function updateDomTagCache(): void {
    try {
        document.querySelectorAll<HTMLImageElement>('img[src*="/clan-badges/"]').forEach(img => {
            const m = img.src.match(/clan-badges\/(\d{17,20})\//);
            if (!m) return;
            const id = m[1];
            if (domTagCache.has(id)) return;
            const labeled = img.closest('[aria-label]');
            if (labeled) {
                const al = labeled.getAttribute('aria-label') ?? '';
                const am = al.match(/[:\uff1a]\s*(.+)$/);
                if (am?.[1]?.trim()) { domTagCache.set(id, am[1].trim()); return; }
            }
            const par = img.parentElement;
            if (!par) return;
            for (const sp of Array.from(par.querySelectorAll('span'))) {
                const t = sp.textContent?.trim() ?? '';
                if (t && t.length >= 1 && t.length <= 16 && !sp.querySelector('img') && !sp.querySelector('span')) {
                    domTagCache.set(id, t); return;
                }
            }
        });
    } catch {}
}
export function ClanTab({ forceUpdate }: { forceUpdate: () => void }) {
    const [input, setInput] = React.useState("");
    const [editIdx, setEditIdx] = React.useState<number | null>(null);
    const [editVal, setEditVal] = React.useState("");
    const [confirm, setConfirm] = React.useState(false);
    const [showBrowser, setShowBrowser] = React.useState(false);
    const [browserFilter, setBrowserFilter] = React.useState("");
    const autoDetect = settings.store.clanAutoDetect;
    const detected = autoDetect ? getDiscordGuilds() : [];
    const { props: dProps, cls } = useDrag((f, t) => {
        S.clanIds = reorder(S.clanIds, f, t); S.clanSeqIdx = 0; S.clanLastVal = null;
        saveData(); forceUpdate();
    });
    function add() {
        const v = input.trim();
        if (!v || !/^\d{17,20}$/.test(v) || S.clanIds.includes(v)) return;
        clanRejected.delete(v);
        const g = allDiscordGuilds.find(x => x.id === v);
        if (g) S.clanServerNames[v] = { name: g.name, tag: g.tag };
        S.clanIds = [...S.clanIds, v]; saveData(); setInput(""); forceUpdate();
    }
    function remove(id: string) { clanRejected.delete(id); S.clanIds = S.clanIds.filter(c => c !== id); S.clanSeqIdx = 0; S.clanLastVal = null; saveData(); forceUpdate(); }
    function saveEdit(i: number) {
        const v = editVal.trim(); if (!v || !/^\d{17,20}$/.test(v)) { setEditIdx(null); return; }
        const oldId = S.clanIds[i];
        if (oldId !== v) { delete S.clanServerNames[oldId]; clanRejected.delete(oldId); }
        clanRejected.delete(v);
        const g = allDiscordGuilds.find(x => x.id === v);
        if (g) S.clanServerNames[v] = { name: g.name, tag: g.tag };
        const n = [...S.clanIds]; n[i] = v; S.clanIds = n; saveData(); setEditIdx(null); forceUpdate();
    }
    const allDiscordGuilds = React.useMemo(() => {
        updateDomTagCache();
        try {
            const raw = Object.values(getGuildStore()?.getGuilds?.() ?? {}) as any[];
            const result = raw.map((g: any) => {
                const storeTag = guildTag(g);
                const tag = (storeTag ?? domTagCache.get(g.id) ?? null) as string | null;
                return { id: g.id as string, name: g.name as string, tag };
            });
            for (const g of result) {
                if (S.clanIds.includes(g.id)) S.clanServerNames[g.id] = { name: g.name, tag: g.tag };
            }
            return result;
        } catch { return []; }
    }, [showBrowser, autoDetect]);
    const clanGuilds = React.useMemo(() => allDiscordGuilds.filter(g => !!g.tag), [allDiscordGuilds]);
    const browserGuilds = React.useMemo(() => {
        const source = allDiscordGuilds;
        if (!browserFilter.trim()) return source;
        const f = browserFilter.toLowerCase();
        return source.filter(g => g.name.toLowerCase().includes(f) || g.id.includes(f));
    }, [allDiscordGuilds, browserFilter]);
    return (
        <div>
            <div className="rs-settings-panel">
                <PanelToggle label="Enabled" description="Rotate your visible clan badge through server IDs" value={settings.store.clanEnabled} color={C.clan}
                    onChange={v => { settings.store.clanEnabled = v; if (S.pluginActive) { stopClanTimer(); if (v) scheduleClanLoop(); } }} />
                <PanelToggle label="Randomize" description="Pick clan randomly instead of in order" value={settings.store.clanRandomize} color={C.clan}
                    onChange={v => { settings.store.clanRandomize = v; }} />
                <PanelToggle label="Auto-Detect" description="Automatically cycle through all your joined servers" value={settings.store.clanAutoDetect} color={C.clan}
                    onChange={v => { settings.store.clanAutoDetect = v; S.cachedClanGuilds = []; S.lastClanFetch = 0; forceUpdate(); }} />
                <PanelInterval label="Interval" description="Seconds between clan changes (always independent timer)"
                    storeKey="clanIntervalSeconds"
                    onApply={() => { if (S.pluginActive && settings.store.clanEnabled) { stopClanTimer(); scheduleClanLoop(); } }} />
                {settings.store.clanAutoDetect && (
                    <PanelInterval label="Auto-Detect Refresh" description="How often to re-fetch your server list (seconds)"
                        storeKey="clanAutoDetectRefreshSeconds" />
                )}
                <div className="rs-divider" style={{ margin: "6px 0" }} />
                <OnCloseClanPanel forceUpdate={forceUpdate} />
            </div>
            <div className="rs-divider" style={{ margin: "8px 0" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
                <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color: C.clan }}>Clan IDs</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="rs-count">{autoDetect ? "auto" : `${S.clanIds.length}`}</span>
                    {!autoDetect && S.clanIds.length > 0 && <button className="rs-clearall" onClick={() => setConfirm(true)}>Clear All</button>}
                </div>
            </div>
            <div className="rs-hint" style={{ marginBottom: 8 }}>
                {autoDetect ? <span>Auto-Detect <b style={{ color: C.enabled }}>ON</b> - cycling all joined servers.</span>
                    : <span>Server IDs to rotate clan tag. Click ID to edit inline.</span>}
            </div>
            {confirm && <ConfirmBox msg="Delete all clan IDs?" onConfirm={() => { S.clanIds = []; S.clanSeqIdx = 0; S.clanLastVal = null; saveData(); forceUpdate(); setConfirm(false); }} onCancel={() => setConfirm(false)} />}
            {autoDetect ? (
                <div style={{ padding: "8px 10px", border: "1px solid rgba(66,165,245,.2)", borderRadius: 8, marginBottom: 8, background: "rgba(10,20,50,.6)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                        <span className="rs-hint" style={{ flex: 1 }}>Cycling <b style={{ color: C.clan }}>{allDiscordGuilds.length}</b> servers {clanGuilds.length > 0 && <span style={{ color: "#5a7a9a" }}>({clanGuilds.length} with clan tag)</span>}</span>
                        <TextInput placeholder="Filter..." value={browserFilter} onChange={setBrowserFilter} />
                    </div>
                    <div style={{ maxHeight: 200, overflowY: "auto" as const }}>
                        {browserGuilds.length === 0 && <div className="rs-empty">No servers found.</div>}
                        {browserGuilds.map(g => (
                            <div className="rs-item rs-item-compact" key={g.id} style={{ marginBottom: 2 }}>
                                <div style={{ width: 6, height: 6, borderRadius: "50%", background: colorFor(g.id), flexShrink: 0 }} />
                                <span className="rs-item-text" style={{ flex: 1 }}>{g.name}</span>
                                {g.tag && <span style={{ fontSize: 9, padding: "1px 6px", borderRadius: 8, background: `${C.clan}22`, color: C.clan, border: `1px solid ${C.clan}33`, fontWeight: 800, flexShrink: 0 }}>[{g.tag}]</span>}
                                <span style={{ fontSize: 9, color: "#5a7a9a", fontFamily: "monospace", flexShrink: 0, userSelect: "text" as const, cursor: "text" }}>{g.id}</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : (
                <>
                    {S.clanIds.length === 0 && <div className="rs-empty" style={{ marginBottom: 6 }}>No clan IDs yet.</div>}
                    <div style={{ maxHeight: 220, overflowY: "auto", paddingRight: 2 }}>
                        {S.clanIds.map((id, i) => {
                            const currentG = allDiscordGuilds.find(x => x.id === id);
                            const saved = S.clanServerNames[id];
                            const inGuild = !!currentG;
                            const displayName = currentG?.name ?? saved?.name ?? null;
                            const displayTag = currentG?.tag ?? saved?.tag ?? null;
                            return (
                            <div key={id} {...dProps(i)} className={cls(i, "rs-item")}>
                                <span className="rs-drag">⠿</span>
                                {editIdx === i
                                    ? <input autoFocus className="rs-item-input" value={editVal}
                                        onChange={e => setEditVal(e.target.value)}
                                        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") saveEdit(i); if (e.key === "Escape") setEditIdx(null); }}
                                        onBlur={() => saveEdit(i)} />
                                    : <span className="rs-item-mono" onClick={() => { setEditIdx(i); setEditVal(id); }}>{id}</span>
                                }
                                <span style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0, maxWidth: 220, overflow: "hidden" }}>
                                    {displayTag && <span style={{ fontSize: 9, padding: "1px 5px", borderRadius: 8, background: `${C.clan}30`, color: C.clan, border: `1px solid ${C.clan}55`, fontWeight: 800, flexShrink: 0 }}>[{displayTag}]</span>}
                                    {displayName
                                        ? <span style={{ fontSize: 10, color: inGuild ? C.text : "#faa61a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const, maxWidth: 160 }} title={displayName}>{displayName}</span>
                                        : <span style={{ fontSize: 9, color: "#5a7a9a", fontStyle: "italic", flexShrink: 0 }}>? not found</span>
                                    }
                                    {!inGuild && displayName && <span style={{ fontSize: 8, color: "#faa61a", fontWeight: 800, flexShrink: 0, padding: "1px 4px", borderRadius: 4, background: "rgba(250,166,26,.12)", border: "1px solid rgba(250,166,26,.25)" }}>left</span>}
                                </span>
                                <button className="rs-del-btn" onClick={() => remove(id)}>✕</button>
                            </div>
                            );
                        })}
                    </div>
                    <div className="rs-row" style={{ marginTop: 6 }}>
                        <TextInput value={input} onChange={setInput} placeholder="Server ID (17-20 digits)..."
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") add(); }} />
                        <Button size="small" variant="primary" onClick={add} className="rs-btn-sm">Add</Button>
                    </div>
                </>
            )}
            <div className="rs-hint" style={{ marginTop: 6 }}>
                Enabled: <b style={{ color: settings.store.clanEnabled ? C.enabled : "#757575" }}>{settings.store.clanEnabled ? "yes" : "no"}</b> · Interval: <b style={{ color: C.data }}>{settings.store.clanIntervalSeconds}s</b> · Mode: <b style={{ color: "#ab47bc" }}>{settings.store.clanRandomize ? "random" : "seq"}</b>
            </div>
            {!autoDetect && (
                <div style={{ marginTop: 10 }}>
                    <button
                        onClick={() => { setShowBrowser(!showBrowser); setBrowserFilter(""); }}
                        style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "7px 12px", borderRadius: 8, border: `1px solid ${showBrowser ? C.clan + "55" : "rgba(66,165,245,.2)"}`, background: showBrowser ? `${C.clan}14` : "rgba(10,20,50,.5)", color: showBrowser ? C.clan : "#5a7a9a", cursor: "pointer", fontSize: 11, fontWeight: 800, textAlign: "left" as const }}>
                        <span style={{ fontSize: 13 }}>{showBrowser ? "▾" : "▸"}</span>
                        Browse Clan Servers
                        <span style={{ fontSize: 9, fontWeight: 700, padding: "1px 6px", borderRadius: 10, background: `${C.clan}22`, color: C.clan, marginLeft: 4 }}>{clanGuilds.length > 0 ? `${clanGuilds.length} with tag` : `${allDiscordGuilds.length} servers`}</span>
                        {!showBrowser && <span style={{ fontSize: 9, color: "#5a7a9a", fontWeight: 600, marginLeft: "auto" }}>hidden by default</span>}
                    </button>
                    {showBrowser && (
                        <div style={{ marginTop: 6, padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.clan}33`, background: "rgba(5,15,40,.7)" }}>
                            <div className="rs-hint" style={{ marginBottom: 4 }}>
                                <b style={{ color: C.clan }}>+</b> to add · <b style={{ color: ACT }}>✕</b> to remove
                            </div>
                            <div style={{ fontSize: 10, color: "#faa61a", padding: "3px 7px", borderRadius: 5, background: "rgba(250,166,26,.08)", border: "1px solid rgba(250,166,26,.18)", marginBottom: 6 }}>
                                ⚠ Tag detection uses the internal store + DOM scan. Tags may not appear if Discord hasn't rendered the clan selector yet.
                            </div>
                            <TextInput placeholder="Filter by name or ID..." value={browserFilter} onChange={setBrowserFilter} />
                            <div style={{ marginTop: 6, maxHeight: 260, overflowY: "auto" as const }}>
                                {browserGuilds.length === 0 && <div className="rs-empty">No servers match your filter.</div>}
                                {browserGuilds.map(g => {
                                    const inList = S.clanIds.includes(g.id);
                                    return (
                                        <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 6px", borderRadius: 6, marginBottom: 2, background: inList ? `${ACT}0e` : "rgba(255,255,255,.02)", border: `1px solid ${inList ? ACT + "33" : "transparent"}` }}>
                                            <div style={{ width: 6, height: 6, borderRadius: "50%", background: colorFor(g.id), flexShrink: 0 }} title={g.id} />
                                            <span style={{ flex: 1, fontSize: 11, color: inList ? ACT : C.text, fontWeight: inList ? 700 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }} title={g.name}>{g.name}</span>
                                            {g.tag
                                                ? <span style={{ fontSize: 9, padding: "1px 5px", borderRadius: 8, background: `${C.clan}35`, color: C.clan, border: `1px solid ${C.clan}55`, fontWeight: 800, flexShrink: 0 }}>[{g.tag}]</span>
                                                : <span style={{ fontSize: 9, color: "#5a7a9a", fontWeight: 600, flexShrink: 0, opacity: 0.6 }}>?tag</span>
                                            }
                                            <span style={{ fontSize: 9, color: "#5a7a9a", fontFamily: "monospace", flexShrink: 0, userSelect: "all" as const, cursor: "text", padding: "1px 4px", borderRadius: 3, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.06)" }} title="Click to select ID">{g.id}</span>
                                            {inList
                                                ? <button onClick={() => { S.clanIds = S.clanIds.filter(c => c !== g.id); clanRejected.delete(g.id); S.clanSeqIdx = 0; S.clanLastVal = null; saveData(); forceUpdate(); }}
                                                    style={{ padding: "2px 8px", borderRadius: 5, border: `1px solid ${INACT}44`, background: `${INACT}18`, color: INACT, cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0 }}>✕</button>
                                                : <button onClick={() => { clanRejected.delete(g.id); S.clanIds = [...S.clanIds, g.id]; saveData(); forceUpdate(); }}
                                                    style={{ padding: "2px 8px", borderRadius: 5, border: `1px solid ${C.clan}44`, background: `${C.clan}18`, color: C.clan, cursor: "pointer", fontSize: 10, fontWeight: 800, flexShrink: 0 }}>+</button>
                                            }
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
export function ProfileTab({ forceUpdate }: { forceUpdate: () => void }) {
    const [bioDraft, setBioDraft] = React.useState("");
    const [bioEditIdx, setBioEditIdx] = React.useState<number | null>(null);
    const [bioEditVal, setBioEditVal] = React.useState("");
    const [prDraft, setPrDraft] = React.useState("");
    const [prEditIdx, setPrEditIdx] = React.useState<number | null>(null);
    const [prEditVal, setPrEditVal] = React.useState("");
    const [gnDraft, setGnDraft] = React.useState("");
    const [gnEditIdx, setGnEditIdx] = React.useState<number | null>(null);
    const [gnEditVal, setGnEditVal] = React.useState("");
    const [confirmBio, setConfirmBio] = React.useState(false);
    const [confirmPr, setConfirmPr] = React.useState(false);
    const [confirmGn, setConfirmGn] = React.useState(false);
    const prList = parseList(S.pronounsList);
    const { props: bioDProps, cls: bioCls } = useDrag((f, t) => { S.bioEntries = reorder(S.bioEntries, f, t); S.bioSeqIdx = 0; S.bioLastVal = null; saveData(); forceUpdate(); });
    const { props: prDProps, cls: prCls } = useDrag((f, t) => { S.pronounsList = reorder(prList, f, t).join("§"); S.prSeqIdx = 0; S.prLastVal = null; saveData(); forceUpdate(); });
    const { props: gnDProps, cls: gnCls } = useDrag((f, t) => { S.globalNickEntries = reorder(S.globalNickEntries, f, t); S.globalNickSeqIdx = 0; S.globalNickLastVal = null; saveData(); forceUpdate(); });
    function addBio() { const v = bioDraft.trim(); if (!v) return; S.bioEntries = [...S.bioEntries, v]; saveData(); setBioDraft(""); forceUpdate(); }
    function removeBio(i: number) { S.bioEntries = S.bioEntries.filter((_, j) => j !== i); if (bioEditIdx === i) setBioEditIdx(null); S.bioSeqIdx = 0; S.bioLastVal = null; saveData(); forceUpdate(); }
    function saveBioEdit(i: number) { const v = bioEditVal.trim(); if (!v) { setBioEditIdx(null); return; } S.bioEntries = [...S.bioEntries]; S.bioEntries[i] = v; saveData(); setBioEditIdx(null); forceUpdate(); }
    function addPronoun() { const v = prDraft.trim(); if (!v || prList.includes(v)) return; S.pronounsList = [...prList, v].join("§"); saveData(); setPrDraft(""); forceUpdate(); }
    function removePronoun(i: number) { S.pronounsList = prList.filter((_, j) => j !== i).join("§"); S.prSeqIdx = 0; S.prLastVal = null; saveData(); forceUpdate(); }
    function savePrEdit(i: number) { const v = prEditVal.trim(); if (!v) { setPrEditIdx(null); return; } const n = [...prList]; n[i] = v; S.pronounsList = n.join("§"); saveData(); setPrEditIdx(null); forceUpdate(); }
    function addGn() { const v = gnDraft.trim(); if (!v || S.globalNickEntries.includes(v)) return; S.globalNickEntries = [...S.globalNickEntries, v]; saveData(); setGnDraft(""); forceUpdate(); }
    function removeGn(i: number) { S.globalNickEntries = S.globalNickEntries.filter((_, j) => j !== i); S.globalNickSeqIdx = 0; S.globalNickLastVal = null; saveData(); forceUpdate(); }
    function saveGnEdit(i: number) { const v = gnEditVal.trim(); if (!v) { setGnEditIdx(null); return; } S.globalNickEntries = [...S.globalNickEntries]; S.globalNickEntries[i] = v; saveData(); setGnEditIdx(null); forceUpdate(); }
    return (
        <div>
            <div className="rs-card">
                <SectionHeader
                    label="Global Display Name" color={C.nick} count={S.globalNickEntries.length}
                    enabled={settings.store.globalNickEnabled}
                    onToggleEnabled={v => { settings.store.globalNickEnabled = v; if (S.pluginActive) { stopGlobalNickTimer(); if (v && !settings.store.globalSync) scheduleGlobalNickLoop(); } forceUpdate(); }}
                    rndValue={settings.store.globalNickRandomize} onToggleRnd={v => { settings.store.globalNickRandomize = v; forceUpdate(); }}
                    enableColor={C.nick}
                />
                <PanelInterval label="Display Name Interval" description="Seconds between display name changes. Min enforced: 429s. Uses /users/@me global_name - separate endpoint from bio/pronouns."
                    storeKey="globalNickIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.globalNickEnabled && !settings.store.globalSync) { stopGlobalNickTimer(); scheduleGlobalNickLoop(); } }} />
                <div className="rs-hint" style={{ margin: "4px 0 6px" }}>
                    Changes your <b style={{ color: C.nick }}>global display name</b> via <b style={{ color: C.hint }}>/users/@me</b> (global_name). Max 32 chars. Minimum interval: 429s.
                </div>
                <div className="rs-divider" style={{ margin: "5px 0 6px" }} />
                {confirmGn && <ConfirmBox msg="Delete all display name entries?" onConfirm={() => { S.globalNickEntries = []; S.globalNickSeqIdx = 0; S.globalNickLastVal = null; saveData(); forceUpdate(); setConfirmGn(false); }} onCancel={() => setConfirmGn(false)} />}
                {S.globalNickEntries.length === 0 && <div className="rs-empty" style={{ marginBottom: 5 }}>No display name entries yet.</div>}
                <div style={{ maxHeight: 180, overflowY: "auto", paddingRight: 2 }}>
                {S.globalNickEntries.map((n, i) => (
                    <div key={`gn_${i}_${n}`} {...gnDProps(i)} className={gnCls(i, "rs-item rs-item-compact")}>
                        <span className="rs-drag">⠿</span>
                        {gnEditIdx === i
                            ? <input autoFocus className="rs-item-input" value={gnEditVal}
                                onChange={e => setGnEditVal(e.target.value)}
                                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") saveGnEdit(i); if (e.key === "Escape") setGnEditIdx(null); }}
                                onBlur={() => saveGnEdit(i)} maxLength={32} />
                            : <span className="rs-item-text" style={{ fontWeight: 600, color: C.nick }} onClick={() => { setGnEditIdx(i); setGnEditVal(n); }}>{n}</span>
                        }
                        <span style={{ fontSize: 9, color: "#757575" }}>{n.length}/32</span>
                        <button className="rs-edit-btn" onClick={() => { setGnEditIdx(i); setGnEditVal(n); }}>&#9998;</button>
                        <button className="rs-del-btn" onClick={() => removeGn(i)}>&#10005;</button>
                    </div>
                ))}
                </div>
                <div className="rs-row" style={{ marginTop: 5 }}>
                    <TextInput value={gnDraft} onChange={(v: string) => setGnDraft(v.slice(0, 32))} placeholder="Add display name (max 32)..."
                        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") addGn(); }} />
                    <Button size="small" variant="primary" onClick={addGn} className="rs-btn-sm">Add</Button>
                    {S.globalNickEntries.length > 0 && <button className="rs-clearall" onClick={() => setConfirmGn(true)}>Clear</button>}
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Global Pronouns" color={C.pronoun} count={prList.length}
                    enabled={settings.store.profilePronounsEnabled}
                    onToggleEnabled={v => { settings.store.profilePronounsEnabled = v; if (S.pluginActive) { stopPronounsTimer(); if (v && !settings.store.globalSync) schedulePronounsLoop(); } forceUpdate(); }}
                    rndValue={settings.store.pronounsRandomize} onToggleRnd={v => { settings.store.pronounsRandomize = v; forceUpdate(); }}
                    enableColor={C.pronoun}
                />
                <PanelInterval label="Pronouns Interval" description="Seconds between global pronoun changes (ignored when Master Sync is ON)"
                    storeKey="pronounsIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.profilePronounsEnabled && !settings.store.globalSync) { stopPronounsTimer(); schedulePronounsLoop(); } }} />
                <div className="rs-hint" style={{ margin: "4px 0 6px" }}>Applied globally via <b style={{ color: C.hint }}>/users/@me/profile</b>. Drag to reorder.</div>
                <div className="rs-divider" style={{ margin: "5px 0 6px" }} />
                {confirmPr && <ConfirmBox msg="Delete all pronouns?" onConfirm={() => { S.pronounsList = ""; S.prSeqIdx = 0; S.prLastVal = null; saveData(); forceUpdate(); setConfirmPr(false); }} onCancel={() => setConfirmPr(false)} />}
                {prList.length === 0 && <div className="rs-empty" style={{ marginBottom: 5 }}>No pronouns yet.</div>}
                <div style={{ maxHeight: 160, overflowY: "auto", paddingRight: 2 }}>
                {prList.map((p, i) => (
                    <div key={`pr_${i}_${p}`} {...prDProps(i)} className={prCls(i, "rs-item rs-item-compact")}>
                        <span className="rs-drag">⠿</span>
                        {prEditIdx === i
                            ? <input autoFocus className="rs-item-input" value={prEditVal} maxLength={40}
                                onChange={e => setPrEditVal(e.target.value)}
                                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") savePrEdit(i); if (e.key === "Escape") setPrEditIdx(null); }}
                                onBlur={() => savePrEdit(i)} />
                            : <span className="rs-item-text" style={{ flex: 1, fontSize: 12, color: C.pronoun, fontWeight: 600 }}
                                onClick={() => { setPrEditIdx(i); setPrEditVal(p); }}
                                onDoubleClick={() => { setPrEditIdx(i); setPrEditVal(p); }}>{p}</span>
                        }
                        <button className="rs-edit-btn" onClick={() => { setPrEditIdx(i); setPrEditVal(p); }}>&#9998;</button>
                        <button className="rs-del-btn" onClick={() => removePronoun(i)}>&#10005;</button>
                    </div>
                ))}
                </div>
                <div className="rs-row" style={{ marginTop: 5 }}>
                    <TextInput value={prDraft} onChange={setPrDraft} placeholder="Add pronoun (e.g. he/him)..."
                        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") addPronoun(); }} />
                    <Button size="small" variant="primary" onClick={addPronoun} className="rs-btn-sm">Add</Button>
                    {prList.length > 0 && <button className="rs-clearall" onClick={() => setConfirmPr(true)}>Clear</button>}
                </div>
            </div>
            <div className="rs-card" style={{ marginBottom: 8 }}>
                <SectionHeader
                    label="Bio" color={C.bio} count={S.bioEntries.length}
                    enabled={settings.store.profileBioEnabled}
                    onToggleEnabled={v => { settings.store.profileBioEnabled = v; if (S.pluginActive) { stopBioTimer(); if (v && !settings.store.globalSync) scheduleBioLoop(); } forceUpdate(); }}
                    rndValue={settings.store.bioRandomize} onToggleRnd={v => { settings.store.bioRandomize = v; forceUpdate(); }}
                    enableColor={C.bio}
                />
                <PanelInterval label="Bio Interval" description="Seconds between bio changes (ignored when Master Sync is ON)"
                    storeKey="bioIntervalSeconds" disabled={settings.store.globalSync}
                    onApply={() => { if (S.pluginActive && settings.store.profileBioEnabled && !settings.store.globalSync) { stopBioTimer(); scheduleBioLoop(); } }} />
                <div className="rs-divider" style={{ margin: "7px 0 6px" }} />
                {confirmBio && <ConfirmBox msg="Delete all bio entries?" onConfirm={() => { S.bioEntries = []; S.bioSeqIdx = 0; S.bioLastVal = null; saveData(); forceUpdate(); setConfirmBio(false); }} onCancel={() => setConfirmBio(false)} />}
                <div className="rs-bio-list">
                    {S.bioEntries.length === 0 && <div className="rs-empty">No bio entries - add below.</div>}
                    {S.bioEntries.map((e, i) => (
                        <div key={`bio_${i}_${e.slice(0, 8)}`} {...bioDProps(i)} className={bioCls(i, `rs-bio-item${bioEditIdx === i ? " editing" : ""}`)}>
                            <span className="rs-drag" style={{ padding: "5px 3px", display: "flex", alignItems: "center", alignSelf: "stretch" }}>⠿</span>
                            {bioEditIdx === i
                                ? <textarea autoFocus className="rs-bio-edit-area" value={bioEditVal}
                                    onChange={ev => setBioEditVal(ev.target.value)}
                                    onKeyDown={(ev: React.KeyboardEvent) => { if (ev.key === "Enter" && ev.ctrlKey) saveBioEdit(i); if (ev.key === "Escape") setBioEditIdx(null); }} />
                                : <div className="rs-bio-view" onClick={() => { setBioEditIdx(i); setBioEditVal(e); }}>{e}</div>
                            }
                            <div className="rs-bio-btns">
                                {bioEditIdx === i
                                    ? (<><button className="rs-bio-btn save" onClick={() => saveBioEdit(i)}>&#10004;</button><button className="rs-bio-btn" onClick={() => setBioEditIdx(null)}>&#10005;</button></>)
                                    : (<><button className="rs-bio-btn" onClick={() => { setBioEditIdx(i); setBioEditVal(e); }}>&#9998;</button><button className="rs-bio-btn del" onClick={() => removeBio(i)}>&#10005;</button></>)
                                }
                            </div>
                        </div>
                    ))}
                </div>
                <div className="rs-add-row">
                    <textarea value={bioDraft} onChange={e => setBioDraft(e.target.value)} placeholder="New bio entry... (multi-line OK)"
                        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); addBio(); } }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <button className="rs-btn" style={{ background: C.bio }} onClick={addBio}>Add</button>
                        {S.bioEntries.length > 0 && <button className="rs-clearall" onClick={() => setConfirmBio(true)}>Clear</button>}
                    </div>
                </div>
                <div className="rs-hint" style={{ marginTop: 3 }}>Click to edit · Drag to reorder · Ctrl+Enter to add · Interval: <b style={{ color: C.data }}>{settings.store.bioIntervalSeconds}s</b></div>
            </div>
        </div>
    );
}
