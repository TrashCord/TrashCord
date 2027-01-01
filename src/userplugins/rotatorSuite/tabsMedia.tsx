/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ModalContent, ModalFooter, ModalHeader, ModalRoot, openModal } from "@utils/modal";
import { React } from "@webpack/common";
import { arHasNitro, saveCloseConfig, startAvatarNitroWatcher, startNitroWatcher, stopAvatarNitroWatcher, stopNitroWatcher } from "./engine";
import type { GifCtl } from "./media";
import { arApplyAvatar, arBlobToDataUrl, arBytes, arCropGif, arExportJSON, arFmtPreset, arFmtSec, arFullData, arGenPreview, arGetExcluded, arGetExt, arGifCropOk, arHasCrop, arImportJSON, arIsGif, arRenderCrop, arRotateNext, arSaveData, arSchedule, arSetExcluded, arSfShuffle, arStartRotator, arStopRotator, arToast, arUid, bcrApplyColor, bcrPickNextColor, bcrResetCycle, bcrSaveData, bcrSchedule, bcrStartRotator, bcrStopRotator } from "./media";
import { log, reorder, settings } from "./settings";
import type { AvatarEntry, BcrCycleMode, CropParams } from "./shared";
import { AR, AR_ACCEPT, AR_ALL_EXTS, AR_CIRC_D, AR_CIRC_R, AR_CONT_H, AR_DEFAULT_S, AR_EXT_COLORS, AR_WARN_S, BCR_DEFAULT_S, BCR_MODES, S, bcrHexToHsv, bcrHsvToHex, bcrIsValidHex, emitNow } from "./shared";
import { CloseX, EditInput, PanelToggle, useDrag } from "./ui";

export function ArCropModal({ src, onApply, onSkip, modalProps }: { src: string; onApply: (d: string, cropParams?: CropParams) => void; onSkip: () => void; modalProps: any; }) {
    const [loaded, setLoaded] = React.useState(false);
    const [view, setView] = React.useState({ x: 0, y: 0, z: 1, r: 0 });
    const cur = React.useRef(view);
    const nat = React.useRef({ w: 1, h: 1, min: 1 });
    const drag = React.useRef<{ x: number; y: number } | null>(null);
    const maskId = React.useRef("cm-" + arUid());
    const gif = arIsGif(src);
    const [busy, setBusy] = React.useState<{ done: number; total: number } | null>(null);
    const [err, setErr] = React.useState<string | null>(null);
    const ctl = React.useRef<GifCtl>({ cancelled: false });
    React.useEffect(() => () => { ctl.current.cancelled = true; }, []);
    const update = (change: Partial<typeof view>) => {
        const n = { ...cur.current, ...change }, { w, h, min } = nat.current;
        n.z = Math.max(min, Math.min(min * 4, n.z));
        const cos = Math.abs(Math.cos(n.r * Math.PI / 180)), sin = Math.abs(Math.sin(n.r * Math.PI / 180));
        const mx = Math.max(0, (w * cos + h * sin) * n.z / 2 - AR_CIRC_R), my = Math.max(0, (w * sin + h * cos) * n.z / 2 - AR_CIRC_R);
        n.x = Math.max(-mx, Math.min(mx, n.x)); n.y = Math.max(-my, Math.min(my, n.y));
        cur.current = n; setView(n);
    };
    const reset = () => update({ x: 0, y: 0, z: nat.current.min, r: 0 });
    const doApply = async () => {
        const cp: CropParams = { ox: cur.current.x, oy: cur.current.y, zoom: cur.current.z, rot: cur.current.r };
        if (gif) {
            if (busy) return;
            ctl.current = { cancelled: false }; setErr(null); setBusy({ done: 0, total: 0 });
            try {
                const out = await arCropGif(src, cp, (done, total) => { if (done === total || done % 3 === 0) setBusy({ done, total }); }, ctl.current);
                if (!out) { setBusy(null); return; }
                onApply(out); modalProps.onClose();
            } catch (e: any) { setBusy(null); setErr(String(e?.message ?? e)); log("error", "[RS/GifCrop]", e); }
            return;
        }
        onApply(await arRenderCrop(src, cp), cp);
        modalProps.onClose();
    };
    return (
        <ModalRoot {...modalProps} size="medium">
            <ModalHeader separator={false}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: AR.aD, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
                            <circle cx="12" cy="12" r="9" stroke={AR.accent} strokeWidth="2"/>
                            <circle cx="12" cy="12" r="4" fill={AR.accent}/>
                        </svg>
                    </div>
                    <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: AR.text }}>Edit Avatar</div>
                        <div style={{ fontSize: 11, color: AR.sub }}>Drag to reposition · Scroll or slider to zoom · Rotate</div>
                    </div>
                    <CloseX onClick={() => { ctl.current.cancelled = true; modalProps.onClose(); }} />
                </div>
            </ModalHeader>
            <ModalContent style={{ padding: 0, overflow: "hidden" }}>
                <div style={{ width: "100%", height: AR_CONT_H, background: "#0b0b0e", position: "relative", cursor: loaded ? "grab" : "default", userSelect: "none", overflow: "hidden" }}
                    onPointerDown={e => { if (!loaded) return; drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
                    onPointerMove={e => { const d = drag.current; if (!d) return; drag.current = { x: e.clientX, y: e.clientY }; update({ x: cur.current.x + e.clientX - d.x, y: cur.current.y + e.clientY - d.y }); }}
                    onPointerUp={() => { drag.current = null; }}
                    onPointerCancel={() => { drag.current = null; }}
                    onWheel={e => { if (loaded) update({ z: cur.current.z * (e.deltaY < 0 ? 1.08 : 0.92) }); }}
                >
                    <div style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0, transform: `translate(${view.x}px, ${view.y}px)` }}>
                        <img src={src} draggable={false}
                        onLoad={e => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; nat.current = { w, h, min: Math.max(AR_CIRC_D / w, AR_CIRC_D / h) }; reset(); setLoaded(true); }}
                        style={{ position: "absolute", maxWidth: "none", visibility: loaded ? "visible" : "hidden", transform: `translate(-50%, -50%) rotate(${view.r}deg) scale(${view.z})`, transformOrigin: "center center", pointerEvents: "none", userSelect: "none" }} />
                    </div>
                    {!loaded && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: AR.sub, fontSize: 13 }}>Loading…</div>}
                    <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
                        <defs><mask id={maskId.current}><rect width="100%" height="100%" fill="white"/><circle cx="50%" cy="50%" r={AR_CIRC_R} fill="black"/></mask></defs>
                        <rect width="100%" height="100%" fill="rgba(0,0,0,.72)" mask={`url(#${maskId.current})`}/>
                        <circle cx="50%" cy="50%" r={AR_CIRC_R} fill="none" stroke="rgba(255,255,255,.85)" strokeWidth="2.5"/>
                    </svg>
                </div>
                <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill={AR.sub}><path fillRule="evenodd" clipRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm13.35 8.13 3.5 4.67c.37.5.02 1.2-.6 1.2H5.81a.75.75 0 0 1-.59-1.22l1.86-2.32a1.5 1.5 0 0 1 2.34 0l.5.64 2.23-2.97a2 2 0 0 1 3.2 0Z"/></svg>
                        <input type="range" min={nat.current.min} max={nat.current.min * 4} step={0.0005} value={view.z} disabled={!loaded}
                            onChange={e => update({ z: parseFloat(e.target.value) })}
                            style={{ flex: 1, accentColor: AR.accent, cursor: loaded ? "pointer" : "default" } as React.CSSProperties} />
                        <svg width="19" height="19" viewBox="0 0 24 24" fill={AR.sub}><path fillRule="evenodd" clipRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm13.35 8.13 3.5 4.67c.37.5.02 1.2-.6 1.2H5.81a.75.75 0 0 1-.59-1.22l1.86-2.32a1.5 1.5 0 0 1 2.34 0l.5.64 2.23-2.97a2 2 0 0 1 3.2 0Z"/></svg>
                    </div>
                    <div>
                        <button disabled={!loaded} onClick={() => update({ r: (cur.current.r + 90) % 360 })}
                            style={{ padding: "6px 14px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: loaded ? "pointer" : "not-allowed", outline: "none", border: `1px solid ${AR.accent}44`, background: AR.aD, color: AR.accent, opacity: loaded ? 1 : 0.45 }}>
                            ↻ 90°
                        </button>
                    </div>
                    {(busy || err) && (
                        <div style={{ padding: "8px 11px", borderRadius: 7, background: err ? `${AR.red}15` : `${AR.accent}15`, border: `1px solid ${err ? AR.red : AR.accent}40`, fontSize: 11, color: err ? AR.red : AR.accent, lineHeight: 1.5 }}>
                            {err ? `GIF crop failed: ${err}` : busy!.total ? `Processing GIF… ${busy!.done}/${busy!.total}` : "Processing GIF…"}
                        </div>
                    )}
                </div>
            </ModalContent>
            <ModalFooter separator={false}>
                <div style={{ display: "flex", width: "100%", alignItems: "center" }}>
                    <button disabled={!loaded} onClick={reset}
                        style={{ background: "none", border: "none", color: loaded ? AR.text : AR.sub, cursor: loaded ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 500, padding: "0 4px", outline: "none" }}>
                        Reset
                    </button>
                    <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                        <button onClick={() => { if (busy) { ctl.current.cancelled = true; setBusy(null); return; } onSkip(); modalProps.onClose(); }}
                            style={{ padding: "8px 18px", borderRadius: 7, fontSize: 13, fontWeight: 500, background: "transparent", border: `1px solid ${AR.line}`, color: AR.sub, cursor: "pointer", outline: "none" }}>
                            {busy ? "Cancel" : "Skip"}
                        </button>
                        <button disabled={!loaded || !!busy} onClick={doApply}
                            style={{ padding: "8px 18px", borderRadius: 7, fontSize: 13, fontWeight: 600, border: "none", cursor: loaded ? "pointer" : "not-allowed", background: loaded ? AR.accent : "rgba(156,103,255,.3)", color: "#fff", outline: "none", opacity: loaded ? 1 : 0.45 }}>
                            {busy ? "Processing…" : "Apply"}
                        </button>
                    </div>
                </div>
            </ModalFooter>
        </ModalRoot>
    );
}
export function arOpenCropFor(data: string, onDone: (d: string, cropParams?: CropParams) => void) {
    if (arIsGif(data) && !arGifCropOk()) { onDone(data); return; }
    openModal(p => <ArCropModal src={data} onApply={onDone} onSkip={() => onDone(data)} modalProps={p} />);
}
export function ArExtBadge({ ext, excluded }: { ext: string; excluded?: boolean }) {
    const color = excluded ? "#6b7280" : (AR_EXT_COLORS[ext] ?? "#6b7280");
    return (
        <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.5, padding: "1px 5px", borderRadius: 4, background: color + "28", color, border: `1px solid ${color}55`, textTransform: "uppercase" as const, flexShrink: 0, textDecoration: excluded ? "line-through" : "none" }}>
            {ext}
        </span>
    );
}
export function ArExtFilterChips({ excluded, onChange }: { excluded: string[]; onChange: (e: string[]) => void }) {
    return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {AR_ALL_EXTS.map(ext => {
                const isEx = excluded.includes(ext);
                const color = isEx ? "#6b7280" : (AR_EXT_COLORS[ext] ?? "#6b7280");
                return (
                    <button key={ext} onClick={() => onChange(isEx ? excluded.filter(e => e !== ext) : [...excluded, ext])}
                        style={{ padding: "3px 9px", borderRadius: 5, fontSize: 11, fontWeight: 700, cursor: "pointer", outline: "none", border: `1px solid ${color}55`, background: color + "22", color, textDecoration: isEx ? "line-through" : "none", userSelect: "none" as const }}>
                        {ext.toUpperCase()}{isEx ? " ✕" : ""}
                    </button>
                );
            })}
        </div>
    );
}
export function ArExtFilterSection({ excluded, onChange }: { excluded: string[]; onChange: (e: string[]) => void }) {
    return (
        <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <div>
                    <div style={{ fontSize: 13, color: AR.text, fontWeight: 600 }}>Skip Extensions During Rotation</div>
                    <div style={{ fontSize: 11, color: AR.sub, marginTop: 2 }}>Tagged avatars stay in list but are skipped when cycling</div>
                </div>
                {excluded.length > 0 && (
                    <button onClick={() => onChange([])} style={{ fontSize: 11, color: AR.red, background: "none", border: "none", cursor: "pointer", outline: "none" }}>Clear all</button>
                )}
            </div>
            <ArExtFilterChips excluded={excluded} onChange={onChange} />
        </div>
    );
}
export function ArImageViewer({ entry, modalProps }: { entry: AvatarEntry; modalProps: any }) {
    const [url, setUrl] = React.useState<string | null>(null);
    const [meta, setMeta] = React.useState({ kb: 0, w: 0, h: 0 });
    const [actual, setActual] = React.useState(false);
    React.useEffect(() => {
        let alive = true, u = "";
        void arFullData(entry).then(full => {
            if (!alive) return;
            const bytes = arBytes(full);
            u = URL.createObjectURL(new Blob([bytes], { type: /^data:([^;,]+)/.exec(full)?.[1] ?? "image/png" }));
            setMeta(m => ({ ...m, kb: Math.round(bytes.length / 1024) }));
            setUrl(u);
        });
        return () => { alive = false; if (u) URL.revokeObjectURL(u); };
    }, []);
    return (
        <ModalRoot {...modalProps} size="large">
            <ModalHeader separator={false}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: AR.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.label}</div>
                        <div style={{ fontSize: 11, color: AR.sub }}>{arGetExt(entry.data).toUpperCase()}{meta.w ? ` · ${meta.w}×${meta.h}` : ""}{meta.kb ? ` · ${meta.kb} KB` : ""} · click the image for {actual ? "fit" : "100%"}</div>
                    </div>
                    <CloseX onClick={modalProps.onClose} />
                </div>
            </ModalHeader>
            <ModalContent style={{ padding: 0 }}>
                <div style={{ height: "70vh", overflow: actual ? "auto" : "hidden", display: "flex", alignItems: actual ? "flex-start" : "center", justifyContent: actual ? "flex-start" : "center", background: "repeating-conic-gradient(rgba(255,255,255,.05) 0% 25%, transparent 0% 50%) 50% / 20px 20px" }}>
                    {url
                        ? <img src={url} alt="" draggable={false} onClick={() => setActual(a => !a)}
                            onLoad={e => { const im = e.currentTarget; setMeta(m => ({ ...m, w: im.naturalWidth, h: im.naturalHeight })); }}
                            style={actual ? { cursor: "zoom-out", flexShrink: 0 } : { cursor: "zoom-in", width: "100%", height: "100%", objectFit: "contain" }} />
                        : <span style={{ color: AR.sub, fontSize: 13 }}>Loading…</span>}
                </div>
            </ModalContent>
        </ModalRoot>
    );
}
export function ArAvatarCard({ entry, drag, isDragged, isDragOver, isExcluded, onRemove, onCrop, onRename }: {
    entry: AvatarEntry; drag: ReturnType<ReturnType<typeof useDrag>["props"]>;
    isDragged: boolean; isDragOver: boolean; isExcluded: boolean;
    onRemove: () => void; onCrop: () => void; onRename: (l: string) => void;
}) {
    const [editing, setEditing] = React.useState(false);
    const ext = arGetExt(entry.data);
    const gifNoCrop = arIsGif(entry.data) && !arGifCropOk();
    const gifUrl = React.useRef<string | null>(null);
    const alive = React.useRef(true);
    React.useEffect(() => () => { alive.current = false; if (gifUrl.current) { URL.revokeObjectURL(gifUrl.current); gifUrl.current = null; } }, []);
    return (
        <div {...drag} draggable={!editing}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 9px", borderRadius: 8, marginBottom: 4, background: isDragOver ? AR.bg2 : AR.bg1, border: `1px solid ${isDragOver ? AR.accent : AR.line}`, opacity: isDragged ? 0.3 : isExcluded ? 0.5 : 1, cursor: editing ? "default" : "grab", userSelect: "none" as const }}>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="var(--text-muted)" style={{ flexShrink: 0 }}>
                <rect y="1" width="12" height="1.8" rx="0.9"/>
                <rect y="5" width="12" height="1.8" rx="0.9"/>
                <rect y="9" width="12" height="1.8" rx="0.9"/>
            </svg>
            <div style={{ position: "relative", flexShrink: 0, width: 38, height: 38, borderRadius: "50%", overflow: "hidden", border: `2px solid ${isExcluded ? "#6b7280" : ext === "gif" ? AR.warn : AR.accent}`, cursor: "zoom-in" }} title="Click to enlarge" onClick={e => { e.stopPropagation(); openModal(p => <ArImageViewer entry={entry} modalProps={p} />); }}>
                <img
                    src={entry.previewData ?? entry.data}
                    alt=""
                    draggable={false}
                    onMouseEnter={arIsGif(entry.data) ? e => {
                        const img = e.currentTarget as HTMLImageElement;
                        const cp = entry.cropParams;
                        if (cp && arHasCrop(cp)) {
                            const r = 38 / AR_CIRC_D;
                            img.style.cssText = `position:absolute;top:50%;left:50%;width:${entry.previewData ? 38 : "auto"}px;height:${entry.previewData ? 38 : "auto"}px;max-width:none;max-height:none;transform:translate(-50%,-50%) translate(${cp.ox * r}px,${cp.oy * r}px) rotate(${cp.rot}deg) scale(${cp.zoom * r});`;
                        }
                        img.dataset.hover = "1";
                        void arFullData(entry).then(full => {
                            if (!alive.current || img.dataset.hover !== "1") return;
                            if (gifUrl.current) URL.revokeObjectURL(gifUrl.current);
                            img.src = gifUrl.current = URL.createObjectURL(new Blob([arBytes(full)], { type: "image/gif" }));
                        });
                    } : undefined}
                    onMouseLeave={arIsGif(entry.data) ? e => {
                        const img = e.currentTarget as HTMLImageElement;
                        delete img.dataset.hover;
                        if (gifUrl.current) { URL.revokeObjectURL(gifUrl.current); gifUrl.current = null; }
                        img.src = entry.previewData ?? entry.data;
                        img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
                    } : undefined}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
                {isExcluded && <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center" }}><span style={{ fontSize: 14 }}>⛔</span></div>}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
                {editing
                    ? <EditInput value={entry.label} onCancel={() => setEditing(false)} onSave={v => { setEditing(false); if (v && v !== entry.label) onRename(v); }}
                        style={{ width: "100%", boxSizing: "border-box", color: AR.text, padding: "2px 6px", borderRadius: 6 }} />
                    : (
                        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                            <span title="Double-click to rename" onDoubleClick={e => { e.stopPropagation(); setEditing(true); }}
                                style={{ fontSize: 13, color: isExcluded ? AR.sub : AR.text, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: "text" }}>
                                {entry.label}
                            </span>
                            <ArExtBadge ext={ext} excluded={isExcluded} />
                            {ext === "gif" && !isExcluded && <span style={{ fontSize: 10, color: AR.warn, flexShrink: 0 }}>⚠ Nitro</span>}
                            {isExcluded && <span style={{ fontSize: 10, color: AR.sub, flexShrink: 0 }}>skipped</span>}
                        </div>
                    )}
            </div>
            <div style={{ display: "flex", gap: 3, flexShrink: 0 }}>
                {[
                    { color: AR.accent, title: "Use now", onClick: () => void arApplyAvatar(entry), icon: <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/> },
                    { color: gifNoCrop ? "#4a5568" : "#00b0f4", title: gifNoCrop ? "GIF crop not supported here" : "Edit/Crop", onClick: gifNoCrop ? undefined : onCrop, icon: <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/> },
                    { color: AR.red, title: "Remove", onClick: onRemove, icon: <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/> },
                ].map(({ color, title, onClick, icon }) => (
                    <button key={title} onClick={e => { e.stopPropagation(); onClick?.(); }} title={title}
                        style={{ width: 26, height: 26, borderRadius: 6, flexShrink: 0, border: `1px solid ${color}33`, background: `${color}18`, color, cursor: onClick ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", outline: "none", padding: 0, opacity: onClick ? 1 : 0.4 }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">{icon}</svg>
                    </button>
                ))}
            </div>
        </div>
    );
}
const arInput: React.CSSProperties = { flex: 1, background: "rgba(0,0,0,.38)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 6, color: AR.text, fontSize: 13, padding: "6px 10px", outline: "none", minWidth: 0 };
function ArAddUrl({ loading, setLoading, onLoaded }: { loading: boolean; setLoading: (v: boolean) => void; onLoaded: (data: string, label: string, msg: string) => void }) {
    const [urlInput, setUrlInput] = React.useState("");
    const [labelInput, setLabelInput] = React.useState("");
    const handleAddUrl = async () => {
        const url = urlInput.trim();
        if (!url) { arToast("Please enter a URL", "failure"); return; }
        let parsed: URL;
        try { parsed = new URL(url); if (!["http:", "https:"].includes(parsed.protocol)) throw new Error(); }
        catch { arToast("Invalid URL - must start with http:// or https://", "failure"); return; }
        const label = labelInput.trim() || parsed.pathname.split("/").pop()?.replace(/\.[^.]+$/, "") || "Avatar";
        setLoading(true);
        arToast("Fetching image…", "message");
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
            if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
            const ct = res.headers.get("content-type") ?? "";
            if (ct && !ct.startsWith("image/") && !ct.startsWith("application/octet")) throw new Error(`Not an image (${ct})`);
            const blob = await res.blob();
            if (!blob.size) throw new Error("Empty response");
            if (blob.size > 10_000_000) throw new Error("Image too large (>10 MB)");
            const data = await arBlobToDataUrl(blob);
            if (!data.startsWith("data:image/")) throw new Error("Could not read image data");
            arToast("Image loaded");
            setUrlInput(""); setLabelInput("");
            onLoaded(data, label, `Added "${label}"`);
        } catch (e: any) {
            arToast(e?.name === "TimeoutError" ? "Request timed out (15s)" : `Failed: ${e.message ?? "Unknown"}`, "failure");
        }
        setLoading(false);
    };
    return (
            <div style={{ display: "flex", gap: 6, marginTop: 6, marginBottom: 8, flexWrap: "wrap" as const }}>
                <input placeholder="https://example.com/avatar.png" value={urlInput} onChange={e => setUrlInput(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") handleAddUrl(); }} style={arInput} />
                <input placeholder="Label (optional)" value={labelInput} onChange={e => setLabelInput(e.target.value)} style={{ ...arInput, flex: "none", width: 130 }} />
                <button onClick={handleAddUrl} disabled={loading || !urlInput.trim()}
                    style={{ padding: "6px 16px", borderRadius: 6, fontSize: 13, fontWeight: 700, background: loading || !urlInput.trim() ? "rgba(156,103,255,.15)" : `linear-gradient(135deg, #7c3aed, ${AR.accent})`, border: `1px solid ${AR.accent}55`, color: loading || !urlInput.trim() ? AR.sub : "#fff", cursor: (loading || !urlInput.trim()) ? "not-allowed" : "pointer", outline: "none", flexShrink: 0 }}>
                    {loading ? "…" : "Add URL"}
                </button>
            </div>
    );
}
export function AvatarTab() {
    const [list, setList] = React.useState<AvatarEntry[]>([...S.arAvatars]);
    const [loading, setLoading] = React.useState(false);
    const [running, setRunning] = React.useState(() => S.arRotatorTimer !== null);
    const [lSecStr, setLSecStr] = React.useState(() => String(settings.store.avatarIntervalSeconds ?? AR_DEFAULT_S));
    const [lRandom, setLRandom] = React.useState(() => settings.store.avatarRandom ?? true);
    const [lToast, setLToast] = React.useState(() => settings.store.avatarShowToast ?? true);
    const [excluded, setExcludedS] = React.useState(() => arGetExcluded());
    const sec = parseInt(lSecStr) || AR_DEFAULT_S;
    const activeCount = list.filter(a => !excluded.includes(arGetExt(a.data))).length;
    const warnSec = sec > 0 && sec < AR_WARN_S;
    const hasGifs = list.some(e => arIsGif(e.data) && !excluded.includes("gif"));
    const commit = (next: AvatarEntry[]) => { S.arAvatars = next; setList(next); void arSaveData(); };
    const addCropped = (data: string, label: string, msg: string) => arOpenCropFor(data, async (cropped, cropParams) => {
        const previewData = await arGenPreview(cropped, cropParams);
        commit([...S.arAvatars, { id: arUid(), label, data: cropped, cropParams, previewData }]); arToast(msg);
    });
    const { props: dProps, over, dragging } = useDrag((f, t) => commit(reorder(S.arAvatars, f, t)));
    const setExcl = (arr: string[]) => {
        setExcludedS(arr); arSetExcluded(arr);
        if (S.arRotatorTimer) arSchedule();
    };
    const applyInterval = (s: number) => {
        settings.store.avatarIntervalSeconds = s;
        if (S.arRotatorTimer) arSchedule();
    };
    const validateApply = () => {
        const s = Math.max(1, parseInt(lSecStr) || AR_DEFAULT_S);
        setLSecStr(String(s)); applyInterval(s);
    };
    const setPreset = (s: number) => { setLSecStr(String(s)); applyInterval(s); };
    const toggleEnabled = () => {
        const next = !running;
        settings.store.avatarEnabled = next;
        if (next && activeCount > 0) {
            if (settings.store.avatarNitroCheck) startAvatarNitroWatcher();
            arStartRotator(false); setRunning(true);
        } else {
            stopAvatarNitroWatcher(); arStopRotator(); setRunning(false);
        }
        emitNow();
    };
    const toggleRandom = () => {
        const n = !lRandom; setLRandom(n); settings.store.avatarRandom = n;
        if (n) S.arShuffleQueue = arSfShuffle(activeCount);
    };
    const toggleToast = () => {
        const n = !lToast; setLToast(n); settings.store.avatarShowToast = n;
    };
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);
        if (!files.length) return;
        setLoading(true);
        const name = (f: File) => f.name.replace(/\.[^.]+$/, "");
        const entries: AvatarEntry[] = [];
        for (const f of files) try { entries.push({ id: arUid(), label: name(f), data: await arBlobToDataUrl(f) }); } catch {}
        setLoading(false);
        if (!entries.length) arToast("Failed to read file", "failure");
        else if (files.length === 1) addCropped(entries[0].data, entries[0].label, "Added");
        else { commit([...S.arAvatars, ...entries]); arToast(`Added ${entries.length} avatar(s)`); }
        e.target.value = "";
    };
    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0]; if (!f) return;
        setLoading(true);
        try { const imp = await arImportJSON(f); if (!imp.length) arToast("No valid avatars in file", "message"); else { commit([...S.arAvatars, ...imp]); arToast(`Imported ${imp.length}`); } }
        catch { arToast("Import failed - invalid JSON", "failure"); }
        setLoading(false); e.target.value = "";
    };
    const removeEntry = (id: string) => {
        const next = S.arAvatars.filter(a => a.id !== id);
        S.arShuffleQueue = next.length ? arSfShuffle(next.filter(a => !excluded.includes(arGetExt(a.data))).length) : [];
        commit(next);
        if (!next.filter(a => !excluded.includes(arGetExt(a.data))).length && running) { arStopRotator(); setRunning(false); emitNow(); }
    };
    return (
        <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 10, marginBottom: 14, background: running ? `${AR.green}0f` : AR.bg1, border: `1px solid ${running ? AR.green + "2e" : AR.line}` }}>
                <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: running ? AR.green : AR.text, marginBottom: 2 }}>{running ? "Rotation active" : "Rotation stopped"}</div>
                    <div style={{ fontSize: 12, color: AR.sub }}>
                        {running ? `Cycling every ${arFmtSec(sec)} - ${lRandom ? "Random" : "Sequential"} - ${activeCount} active` : activeCount === 0 ? "Add avatars or unexclude extensions to start" : "Press Start to begin cycling"}
                    </div>
                </div>
                <button onClick={toggleEnabled} disabled={!running && !activeCount}
                    style={{ padding: "9px 22px", borderRadius: 8, fontWeight: 700, fontSize: 14, border: "none", outline: "none", background: running ? AR.red : AR.green, color: "#fff", cursor: (!running && !activeCount) ? "not-allowed" : "pointer", opacity: (!running && !activeCount) ? 0.4 : 1 }}>
                    {running ? "Stop" : "Start"}
                </button>
            </div>
            <div className="ar-card">
                <div className="ar-card-row">
                    <div style={{ flexShrink: 0 }}>
                        <div style={{ fontSize: 13, color: AR.text }}>Interval</div>
                        <div style={{ fontSize: 10, color: AR.sub, opacity: 0.7 }}>recommended min: 60s</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" as const }}>
                        <input type="number" min={1} value={lSecStr}
                            onChange={e => setLSecStr(e.target.value)}
                            onFocus={e => e.target.select()}
                            onBlur={validateApply}
                            onKeyDown={e => { if (e.key === "Enter") { validateApply(); (e.target as HTMLInputElement).blur(); } e.stopPropagation(); }}
                            style={{ ...arInput, flex: "none", width: 72, textAlign: "center", padding: "3px 6px" }} />
                        <span style={{ fontSize: 12, color: AR.sub }}>sec</span>
                        <div style={{ display: "flex", gap: 3 }}>
                            {[60, 120, 300, 600, 900].map(s => (
                                <button key={s} onClick={() => setPreset(s)}
                                    style={{ padding: "3px 7px", borderRadius: 5, fontSize: 11, cursor: "pointer", outline: "none", border: `1px solid ${sec === s ? AR.accent : AR.line}`, background: sec === s ? AR.aD : "transparent", color: sec === s ? AR.accent : AR.sub }}>
                                    {arFmtPreset(s)}
                                </button>
                            ))}
                        </div>
                    </div>
                    {warnSec && (
                        <div style={{ width: "100%", marginTop: 4, padding: "5px 9px", borderRadius: 6, background: `${AR.warn}14`, border: `1px solid ${AR.warn}33`, fontSize: 11, color: AR.warn }}>
                            ⚠ Below 60s - Discord rate-limits changes (~2 per 10 min).
                        </div>
                    )}
                </div>
                <div className="ar-card-row">
                    <span style={{ fontSize: 13, color: AR.text }}>{lRandom ? "🔀 Random (no repeats)" : "🔁 Sequential"}</span>
                    <BcrToggle value={lRandom} color={AR.accent} onChange={toggleRandom} />
                </div>
                <div className="ar-card-row">
                    <span style={{ fontSize: 13, color: AR.text }}>Toast notifications</span>
                    <BcrToggle value={lToast} color={AR.accent} onChange={toggleToast} />
                </div>
                <div className="ar-card-row">
                    <span style={{ fontSize: 13, color: AR.text }}>
                        🔍 Nitro Check - skip GIFs if no Nitro
                        <span style={{ fontSize: 10, color: arHasNitro() ? "#23a55a" : "#faa61a", marginLeft: 6 }}>
                            {settings.store.avatarNitroCheck ? (arHasNitro() ? "Nitro ✓ - GIFs included" : "No Nitro - GIFs auto-skipped") : "disabled"}
                        </span>
                    </span>
                    <BcrToggle value={settings.store.avatarNitroCheck} color={AR.accent} onChange={() => {
                        const n = settings.store.avatarNitroCheck = !settings.store.avatarNitroCheck;
                        if (running) { if (n) startAvatarNitroWatcher(); else stopAvatarNitroWatcher(); }
                        emitNow();
                    }} />
                </div>
            </div>
            <div style={{ background: AR.bg1, border: `1px solid ${AR.line}`, borderRadius: 10, padding: "12px 14px", marginBottom: 14 }}>
                <ArExtFilterSection excluded={excluded} onChange={setExcl} />
            </div>
            <div style={{ height: 1, background: AR.line, margin: "12px 0" }} />
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.2, color: AR.sub, textTransform: "uppercase" as const, marginBottom: 6 }}>Add Avatar</div>
            <ArAddUrl loading={loading} setLoading={setLoading} onLoaded={addCropped} />
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <label style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, padding: "12px 8px", borderRadius: 10, cursor: loading ? "not-allowed" : "pointer", userSelect: "none" as const, background: "linear-gradient(135deg, rgba(88,101,242,.14), rgba(156,103,255,.14))", border: `1.5px dashed ${AR.accent}70` }}>
                    <input type="file" multiple accept={AR_ACCEPT} style={{ display: "none" }} onChange={handleFileUpload} disabled={loading} />
                    <span style={{ fontSize: 22 }}>📁</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: AR.accent }}>{loading ? "Loading…" : "Upload Images"}</span>
                    <span style={{ fontSize: 9, color: AR.sub, textAlign: "center", lineHeight: 1.4 }}>jpg · jpeg · jfif · png · gif · webp · avif</span>
                </label>
                <label style={{ width: 120, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, padding: "12px 8px", borderRadius: 10, cursor: loading ? "not-allowed" : "pointer", userSelect: "none" as const, background: "linear-gradient(135deg, rgba(59,165,92,.12), rgba(156,103,255,.10))", border: `1.5px dashed ${AR.green}60` }}>
                    <input type="file" accept="application/json" style={{ display: "none" }} onChange={handleImport} disabled={loading} />
                    <span style={{ fontSize: 22 }}>📥</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: AR.green }}>Import JSON</span>
                </label>
            </div>
            {hasGifs && (
                <div style={{ padding: "7px 11px", borderRadius: 8, marginBottom: 8, background: `${AR.warn}12`, border: `1px solid ${AR.warn}33`, fontSize: 12, color: AR.warn }}>
                    ⚠ GIF avatars require <b>Nitro</b> to animate on Discord.
                </div>
            )}
            <div style={{ padding: "7px 11px", borderRadius: 8, marginBottom: 10, background: "rgba(88,101,242,.09)", border: "1px solid rgba(88,101,242,.22)", fontSize: 12, color: "#90caf9" }}>
                ✏️ Double-click a name to rename - ✏ to edit/crop - Drag ⠿ to reorder
            </div>
            <div style={{ height: 1, background: AR.line, margin: "12px 0" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.2, color: AR.sub, textTransform: "uppercase" as const }}>Avatar List ({list.length})</span>
                {list.length > 0 && (
                    <div style={{ display: "flex", gap: 5 }}>
                        <button onClick={arExportJSON} style={{ padding: "3px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer", border: `1px solid ${AR.accent}44`, background: AR.aD, color: AR.accent, outline: "none" }}>📤 Export</button>
                        <button onClick={() => { commit([]); S.arSeqIndex = 0; S.arShuffleQueue = []; if (running) { arStopRotator(); setRunning(false); settings.store.avatarEnabled = false; } emitNow(); }}
                            style={{ padding: "3px 10px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer", border: `1px solid ${AR.red}44`, background: `${AR.red}18`, color: AR.red, outline: "none" }}>Clear all</button>
                    </div>
                )}
            </div>
            <div style={{ maxHeight: 230, overflowY: "auto", paddingRight: 2 }}>
                {list.length === 0
                    ? <div style={{ textAlign: "center", padding: "24px 0", color: AR.sub, fontSize: 13 }}><div style={{ fontSize: 26, marginBottom: 6 }}>🖼️</div>No avatars yet - add some above</div>
                    : list.map((entry, i) => (
                        <ArAvatarCard key={entry.id} entry={entry}
                            drag={dProps(i)} isDragged={dragging(i)} isDragOver={over(i)}
                            isExcluded={excluded.includes(arGetExt(entry.data))}
                            onRemove={() => removeEntry(entry.id)}
                            onCrop={() => void arFullData(entry).then(full => arOpenCropFor(full, async (d, cropParams) => { const previewData = await arGenPreview(d, cropParams); commit(S.arAvatars.map(a => a.id === entry.id ? { ...a, data: d, stored: false, cropParams, previewData } : a)); arToast("Updated"); }))}
                            onRename={l => commit(S.arAvatars.map(a => a.id === entry.id ? { ...a, label: l } : a))}
                        />
                    ))
                }
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, paddingTop: 10, borderTop: `1px solid ${AR.line}` }}>
                <button onClick={() => void arRotateNext()} disabled={!activeCount}
                    style={{ padding: "8px 18px", borderRadius: 7, fontSize: 13, fontWeight: 600, background: activeCount ? AR.aD : "rgba(156,103,255,.1)", border: `1px solid ${AR.accent}44`, color: activeCount ? AR.accent : AR.sub, cursor: !activeCount ? "not-allowed" : "pointer", opacity: !activeCount ? 0.5 : 1, outline: "none" }}>
                    ⏭ Skip
                </button>
                <span style={{ fontSize: 11, color: AR.sub }}>{running ? `● Cycling every ${arFmtSec(sec)} - ${activeCount} active` : "○ Not running"}</span>
            </div>
        </div>
    );
}
export function OnCloseBannerPanel() {
    const [enabled, setEnabled] = React.useState(S.closeBannerEnabled);
    const [color, setColor] = React.useState(S.closeBannerColor);
    const save = () => { S.closeBannerColor = color.trim(); saveCloseConfig(); emitNow(); };
    return (
        <div>
            <PanelToggle label="On-Close Banner" description="Apply a fixed banner color when Discord closes (beforeunload - not fired on crash/kill)"
                value={enabled} color="#c084fc"
                onChange={v => { S.closeBannerEnabled = v; setEnabled(v); saveCloseConfig(); }} />
            {enabled && (
                <div style={{ display: "flex", flexDirection: "column", gap: 5, padding: "7px 10px", border: "1px solid rgba(192,132,252,.25)", borderRadius: 7, background: "rgba(10,0,30,.5)", marginTop: 3 }}>
                    <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
                        <div style={{ width: 22, height: 22, borderRadius: 4, background: bcrIsValidHex(color) ? color : "#333", border: "1.5px solid rgba(255,255,255,.18)", flexShrink: 0 }} />
                        <input value={color} onChange={e => setColor(e.target.value)} onBlur={save}
                            onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") save(); }}
                            placeholder="#rrggbb"
                            maxLength={7}
                            style={{ flex: 1, background: "rgba(10,0,30,.7)", border: `1px solid ${bcrIsValidHex(color) ? "rgba(192,132,252,.44)" : "rgba(239,83,80,.5)"}`, borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "3px 7px", outline: "none", fontFamily: "monospace" }} />
                        <button onClick={() => { const c = S.bcrCurrentColor ?? "#111214"; setColor(c); S.closeBannerColor = c; saveCloseConfig(); emitNow(); }}
                            style={{ padding: "3px 9px", borderRadius: 5, border: "1px solid rgba(192,132,252,.3)", background: "rgba(192,132,252,.12)", color: "#c084fc", cursor: "pointer", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                            Use current
                        </button>
                    </div>
                    {color.trim() && !bcrIsValidHex(color.trim()) && (
                        <div style={{ fontSize: 10, color: "#ef9a9a" }}>⚠ Invalid hex - must be #rrggbb format.</div>
                    )}
                    {bcrIsValidHex(color.trim()) && (
                        <div style={{ fontSize: 10, color: "#c084fc", opacity: .8 }}>Banner will be set to <b>{color.trim()}</b> upon closure.</div>
                    )}
                </div>
            )}
        </div>
    );
}
export function BcrHr() { return <div style={{ height: 1, background: "rgba(255,255,255,.07)", margin: "7px 0" }} />; }
export function BcrSwatch({ color, size = 22, active, onClick, title: t }: { color: string; size?: number; active?: boolean; onClick?: () => void; title?: string }) {
    return <div title={t ?? color} onClick={onClick} style={{ width: size, height: size, borderRadius: 5, background: bcrIsValidHex(color) ? color : "#333", flexShrink: 0, cursor: onClick ? "pointer" : "default", border: active ? "2px solid #c084fc" : "1.5px solid rgba(255,255,255,.18)", boxSizing: "border-box" }} />;
}
export function BcrToggle({ value, onChange, color = "#c084fc" }: { value: boolean; onChange: () => void; color?: string }) {
    return <div onClick={onChange} style={{ width: 34, height: 18, borderRadius: 9, flexShrink: 0, cursor: "pointer", background: value ? color : "rgba(255,255,255,.13)", position: "relative", userSelect: "none" }}><div style={{ position: "absolute", top: 2, left: value ? 16 : 2, width: 14, height: 14, borderRadius: "50%", background: "#fff" }} /></div>;
}
export function BcrHsvPicker({ value, onChange, onCommit }: { value: string; onChange: (hex: string) => void; onCommit?: (hex: string) => void }) {
    const W = 200, H = 110;
    const cvRef = React.useRef<HTMLCanvasElement>(null);
    const hsvR = React.useRef<[number, number, number]>(bcrIsValidHex(value) ? bcrHexToHsv(value) : [270, 0.48, 0.79]);
    const dragCv = React.useRef(false); const dragHue = React.useRef(false);
    const [hsv, setHsv] = React.useState<[number, number, number]>(hsvR.current);
    const [hex, setHex] = React.useState(bcrIsValidHex(value) ? value : "#c084fc");
    const draw = (hue: number) => { const cv = cvRef.current; if (!cv) return; const ctx = cv.getContext("2d")!; const gH = ctx.createLinearGradient(0, 0, W, 0); gH.addColorStop(0, "#fff"); gH.addColorStop(1, bcrHsvToHex(hue, 1, 1)); ctx.fillStyle = gH; ctx.fillRect(0, 0, W, H); const gV = ctx.createLinearGradient(0, 0, 0, H); gV.addColorStop(0, "rgba(0,0,0,0)"); gV.addColorStop(1, "#000"); ctx.fillStyle = gV; ctx.fillRect(0, 0, W, H); };
    React.useEffect(() => { draw(hsvR.current[0]); }, []);
    React.useEffect(() => { if (!bcrIsValidHex(value)) return; const vl = value.toLowerCase(); if (vl !== bcrHsvToHex(...hsvR.current)) { const h = bcrHexToHsv(vl); hsvR.current = h; setHsv([...h]); setHex(vl); draw(h[0]); } }, [value]);
    const emit = (h: number, s: number, v: number) => { hsvR.current = [h, s, v]; setHsv([h, s, v]); const out = bcrHsvToHex(h, s, v); setHex(out); onChange(out); };
    const onSvPtr = (e: React.PointerEvent<HTMLCanvasElement>) => { const rect = cvRef.current!.getBoundingClientRect(); emit(hsvR.current[0], Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height))); };
    const onHuePtr = (e: React.PointerEvent<HTMLDivElement>) => { const rect = (e.currentTarget as HTMLElement).getBoundingClientRect(); const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)); const h = t * 360; draw(h); emit(h, hsvR.current[1], hsvR.current[2]); };
    const end = () => { if (dragCv.current || dragHue.current) onCommit?.(bcrHsvToHex(...hsvR.current)); dragCv.current = dragHue.current = false; };
    const HUE_GRAD = "linear-gradient(to right,#f00 0%,#ff0 17%,#0f0 33%,#0ff 50%,#00f 67%,#f0f 83%,#f00 100%)";
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ position: "relative", width: W, height: H, borderRadius: 5, overflow: "hidden", cursor: "crosshair", flexShrink: 0 }}>
                <canvas ref={cvRef} width={W} height={H} style={{ display: "block" }}
                    onPointerDown={e => { dragCv.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); onSvPtr(e); }}
                    onPointerMove={e => { if (dragCv.current) onSvPtr(e); }}
                    onPointerUp={end} onPointerCancel={end} />
                <div style={{ position: "absolute", top: Math.max(4, Math.min(H - 4, (1 - hsv[2]) * H)) - 4, left: Math.max(4, Math.min(W - 4, hsv[1] * W)) - 4, width: 8, height: 8, borderRadius: "50%", border: "2px solid #fff", pointerEvents: "none", boxSizing: "border-box" }} />
            </div>
            <div style={{ position: "relative", height: 14, borderRadius: 7, background: HUE_GRAD, cursor: "pointer" }}
                onPointerDown={e => { dragHue.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); onHuePtr(e); }}
                onPointerMove={e => { if (dragHue.current) onHuePtr(e); }}
                onPointerUp={end} onPointerCancel={end}>
                <div style={{ position: "absolute", top: 1, left: `${(hsv[0] / 360) * 100}%`, width: 12, height: 12, borderRadius: "50%", background: bcrHsvToHex(hsv[0], 1, 1), border: "2px solid #fff", transform: "translateX(-50%)", pointerEvents: "none", boxSizing: "border-box" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 22, height: 22, borderRadius: 4, background: bcrIsValidHex(hex) ? hex : "#333", border: "1.5px solid rgba(255,255,255,.18)", flexShrink: 0 }} />
                <input value={hex} onChange={e => { const v = e.target.value; setHex(v); if (bcrIsValidHex(v)) { const h = bcrHexToHsv(v); hsvR.current = h; setHsv([...h]); draw(h[0]); onChange(v); onCommit?.(v); } }} maxLength={7} style={{ flex: 1, background: "rgba(0,0,0,.4)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 5, color: "#f0e6ff", fontSize: 12, padding: "3px 7px", outline: "none", fontFamily: "monospace" }} />
            </div>
        </div>
    );
}
export function BcrHueRadiusSlider({ value, onChange, onCommit }: { value: number; onChange: (v: number) => void; onCommit: () => void }) {
    const pct = ((value - 1) / 179) * 100;
    const dragRef = React.useRef(false);
    const end = () => { dragRef.current = false; onCommit(); };
    const onPtr = (e: React.PointerEvent<HTMLDivElement>) => { const rect = (e.currentTarget as HTMLElement).getBoundingClientRect(); const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)); onChange(Math.round(1 + t * 179)); };
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 10, color: "#9e9e9e" }}>Hue Radius</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: "#c084fc", fontFamily: "monospace" }}>{value}°</span>
            </div>
            <div style={{ position: "relative", height: 20, cursor: "pointer" }}
                onPointerDown={e => { dragRef.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); onPtr(e); }}
                onPointerMove={e => { if (dragRef.current) onPtr(e); }}
                onPointerUp={end} onPointerCancel={end}>
                <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 4, borderRadius: 2, background: "rgba(255,255,255,.12)", transform: "translateY(-50%)" }} />
                <div style={{ position: "absolute", top: "50%", left: 0, width: `${pct}%`, height: 4, borderRadius: 2, background: "#c084fc", transform: "translateY(-50%)" }} />
                <div style={{ position: "absolute", top: "50%", left: `${pct}%`, width: 14, height: 14, borderRadius: "50%", background: "#c084fc", border: "2px solid #fff", transform: "translate(-50%,-50%)", boxShadow: "0 0 4px rgba(0,0,0,.5)" }} />
            </div>
        </div>
    );
}
export function FavsReorderList({ favs, commitFavs, setPreview, setSubTab }: {
    favs: string[];
    commitFavs: (nf: string[]) => Promise<void>;
    setPreview: (hex: string) => void;
    setSubTab: (t: "color" | "cycle" | "favs") => void;
}) {
    const { props: dProps, over, dragging } = useDrag((f, t) => void commitFavs(reorder(favs, f, t)));
    const [editIdx, setEditIdx] = React.useState<number | null>(null);
    const [editVal, setEditVal] = React.useState("");
    const startEdit = (i: number) => { setEditIdx(i); setEditVal(favs[i]); };
    const saveHexEdit = (i: number) => {
        const v = editVal.trim().toLowerCase();
        if (bcrIsValidHex(v) && v !== favs[i]) void commitFavs(favs.map((f, j) => j === i ? v : f));
        setEditIdx(null);
    };
    return (
        <div style={{ maxHeight: 280, overflowY: "auto", paddingRight: 2 }}>
            {favs.map((hex, i) => {
                const isDragged = dragging(i), isOver = over(i);
                return (
                    <div key={`${hex}_${i}`} {...dProps(i)} draggable={editIdx !== i}
                        style={{ display: "flex", alignItems: "center", gap: 7, padding: "5px 8px", borderRadius: 7, marginBottom: 3, background: isOver ? "rgba(192,132,252,.09)" : "rgba(255,255,255,.03)", border: `1px solid ${isOver ? "rgba(192,132,252,.5)" : "rgba(255,255,255,.07)"}`, opacity: isDragged ? 0.3 : 1, cursor: editIdx === i ? "default" : "grab", userSelect: "none" }}>
                        <svg width="10" height="10" viewBox="0 0 12 12" fill="rgba(255,255,255,.3)" style={{ flexShrink: 0 }}>
                            <rect y="1" width="12" height="1.8" rx="0.9"/>
                            <rect y="5" width="12" height="1.8" rx="0.9"/>
                            <rect y="9" width="12" height="1.8" rx="0.9"/>
                        </svg>
                        <div style={{ width: 18, height: 18, borderRadius: 4, background: editIdx === i ? (bcrIsValidHex(editVal) ? editVal : "#333") : hex, border: "1.5px solid rgba(255,255,255,.18)", flexShrink: 0, cursor: "pointer" }}
                            onClick={() => { if (editIdx !== i) { setPreview(hex); setSubTab("color"); } }} title="Edit in Color tab" />
                        {editIdx === i
                            ? <input autoFocus className="rs-item-input"
                                value={editVal} maxLength={7}
                                onChange={e => setEditVal(e.target.value)}
                                onKeyDown={(e: React.KeyboardEvent) => { e.stopPropagation(); if (e.key === "Enter") saveHexEdit(i); if (e.key === "Escape") setEditIdx(null); }}
                                onBlur={() => saveHexEdit(i)}
                                style={{ flex: 1, fontFamily: "monospace", fontSize: 11, userSelect: "text" }} />
                            : <span style={{ flex: 1, fontSize: 11, color: "#f0e6ff", fontFamily: "monospace", userSelect: "all", cursor: "text" }}
                                onDoubleClick={e => { e.stopPropagation(); startEdit(i); }}>{hex}</span>
                        }
                        <button className="rs-edit-btn" title="Edit hex" onClick={e => { e.stopPropagation(); startEdit(i); }}>&#9998;</button>
                        <button onClick={e => { e.stopPropagation(); if (editIdx === i) setEditIdx(null); void commitFavs(favs.filter((_, j) => j !== i)); }}
                            style={{ background: "none", border: "none", cursor: "pointer", color: "rgba(255,255,255,.3)", fontSize: 12, padding: 0, outline: "none", lineHeight: 1, flexShrink: 0 }}>✕</button>
                    </div>
                );
            })}
        </div>
    );
}
export function BannerTab() {
    const [running, setRunning] = React.useState(S.bcrRotatorTimer !== null);
    const [subTab, setSubTab] = React.useState<"color" | "cycle" | "favs">("color");
    const [mode, setMode] = React.useState<BcrCycleMode>((settings.store.bannerMode as BcrCycleMode) ?? "full_random");
    const [sec, setSec] = React.useState(settings.store.bannerIntervalSeconds ?? BCR_DEFAULT_S);
    const [secStr, setSecStr] = React.useState(String(settings.store.bannerIntervalSeconds ?? BCR_DEFAULT_S));
    const [hueR, setHueR] = React.useState(settings.store.bannerHueRadius ?? 35);
    const [baseColor, setBase] = React.useState(settings.store.bannerCustomBaseColor ?? "#c084fc");
    const [favs, setFavs] = React.useState<string[]>([...S.bcrFavorites]);
    const [preview, setPreview] = React.useState(S.bcrCurrentColor ?? "#111214");
    const [applying, setApplying] = React.useState(false);
    const PRESET_HEX = ["#111214", "#5865f2", "#3ba55c", "#ed4245", "#faa61a", "#c084fc", "#00b0f4", "#ff6b6b", "#1e3a5f", "#2d1b69", "#701a75", "#065f46"];
    const PRESET_S = [30, 60, 120, 300, 600, 1800, 3600];
    const commitFavs = async (nf: string[]) => { S.bcrFavorites = nf; setFavs([...nf]); S.bcrUsedFavs = S.bcrUsedFavs.filter(c => nf.includes(c)); await bcrSaveData(); };
    const handleModeChange = (m: BcrCycleMode) => { setMode(m); settings.store.bannerMode = m; bcrResetCycle(); if (running) bcrSchedule(); };
    const applySec = (v: number) => { setSec(v); setSecStr(String(v)); settings.store.bannerIntervalSeconds = v; if (running) bcrSchedule(); };
    const handleSecBlur = (raw: string) => applySec(Math.max(5, parseInt(raw) || BCR_DEFAULT_S));
    const commitHueR = () => { settings.store.bannerHueRadius = hueR; S.bcrRandomBatch = []; };
    const commitBase = (hex: string) => { settings.store.bannerCustomBaseColor = hex; S.bcrRandomBatch = []; S.bcrSeqBatch = []; S.bcrShadeStep = 0; S.bcrShadeDir = 1; };
    const handleToggle = () => {
        if (running) {
            bcrStopRotator(); settings.store.bannerEnabled = false; setRunning(false);
            if (settings.store.bannerNitroCheck) stopNitroWatcher();
        } else {
            bcrStartRotator(true); settings.store.bannerEnabled = true; setRunning(true);
            if (settings.store.bannerNitroCheck) startNitroWatcher();
        }
        emitNow();
    };
    const applyNow = async () => { if (applying || !bcrIsValidHex(preview)) return; setApplying(true); await bcrApplyColor(preview); setApplying(false); };
    const skipNow = async () => { const color = await bcrPickNextColor(); setPreview(color); await bcrApplyColor(color); if (running) bcrSchedule(); };
    const prevLower = preview.toLowerCase();
    const curMode = BCR_MODES.find(m => m.id === mode);
    const needsBase = curMode?.needsBase;
    const needsHueR = curMode?.needsHueR;
    const fmtS = (s: number) => s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
    return (
        <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 8, marginBottom: 8, background: "rgba(192,132,252,.07)", border: `1px solid ${running ? "rgba(192,132,252,.4)" : "rgba(192,132,252,.18)"}` }}>
                <div style={{ width: 10, height: 10, borderRadius: "50%", background: running ? "#c084fc" : "#3a2a5a", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: running ? "#f0e6ff" : "#6a5a8a" }}>Color Banner Rotator</span>
                    <div style={{ fontSize: 10, color: "#9e9e9e", marginTop: 1 }}>{running ? `${fmtS(sec)} · ${curMode?.emoji} ${curMode?.label}` : "Stopped"}</div>
                </div>
                <BcrToggle value={running} onChange={handleToggle} />
            </div>
            <div className="bcr-sub-tab-bar">
                {([["color", "🎨 Color"], ["cycle", "⚙ Cycle"], ["favs", "⭐ Favs"]] as const).map(([id, label]) => (
                    <div key={id} className="bcr-sub-tab" onClick={() => setSubTab(id)}
                        style={{ color: subTab === id ? "#c084fc" : "var(--text-muted)", borderBottomColor: subTab === id ? "#c084fc" : "transparent" }}>
                        {label}
                    </div>
                ))}
            </div>
            {subTab === "color" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <BcrHsvPicker value={preview} onChange={setPreview} />
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                        {PRESET_HEX.map(p => <BcrSwatch key={p} color={p} active={prevLower === p} onClick={() => setPreview(p)} />)}
                    </div>
                    <div style={{ display: "flex", gap: 5 }}>
                        <button onClick={applyNow} disabled={applying || !bcrIsValidHex(preview)}
                            style={{ flex: 1, padding: "6px 0", borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: applying ? "wait" : "pointer", background: "rgba(192,132,252,.18)", border: "1px solid rgba(192,132,252,.44)", color: "#c084fc", outline: "none", opacity: !bcrIsValidHex(preview) ? 0.4 : 1 }}>
                            {applying ? "Applying…" : "Apply Now"}
                        </button>
                        <button onClick={() => { if (bcrIsValidHex(preview) && !favs.includes(prevLower)) void commitFavs([...favs, prevLower]); }}
                            disabled={!bcrIsValidHex(preview) || favs.includes(prevLower)}
                            style={{ flex: 1, padding: "6px 0", borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: "pointer", background: "rgba(59,165,92,.13)", border: "1px solid rgba(59,165,92,.38)", color: "#3ba55c", outline: "none", opacity: (!bcrIsValidHex(preview) || favs.includes(prevLower)) ? 0.4 : 1 }}>
                            {favs.includes(prevLower) ? "✓ Saved" : "★ Save to Favs"}
                        </button>
                        <button onClick={() => void skipNow()} style={{ padding: "6px 12px", borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: "pointer", background: "rgba(192,132,252,.1)", border: "1px solid rgba(192,132,252,.28)", color: "#c084fc", outline: "none" }}>⏭</button>
                    </div>
                    {needsBase && (
                        <div style={{ padding: "8px 10px", borderRadius: 6, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)" }}>
                            <div style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>Base Color for cycle mode</div>
                            <BcrHsvPicker value={baseColor} onChange={setBase} onCommit={commitBase} />
                        </div>
                    )}
                    <div style={{ padding: "5px 8px", borderRadius: 5, background: "rgba(250,166,26,.09)", border: "1px solid rgba(250,166,26,.22)", fontSize: 10, color: "#faa61a" }}>
                        ⚠ Banner color is free - no Nitro required
                    </div>
                </div>
            )}
            {subTab === "cycle" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    <div className="bcr-mode-grid">
                        {BCR_MODES.map(m => {
                            const active = mode === m.id;
                            return (
                                <div key={m.id} className="bcr-mode-item" onClick={() => handleModeChange(m.id)}
                                    style={{ background: active ? "rgba(192,132,252,.18)" : "rgba(255,255,255,.03)", borderColor: active ? "rgba(192,132,252,.55)" : "rgba(255,255,255,.07)" }}>
                                    <span style={{ fontSize: 11, flexShrink: 0 }}>{m.emoji}</span>
                                    <div style={{ minWidth: 0 }}>
                                        <div style={{ fontSize: 10, fontWeight: 700, color: active ? "#f0e6ff" : "var(--text-muted)" }}>{m.label}</div>
                                        <div style={{ fontSize: 9, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.desc}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    {needsHueR && (
                        <>
                            <BcrHr />
                            <div style={{ padding: "7px 10px", borderRadius: 6, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)" }}>
                                <BcrHueRadiusSlider value={hueR} onChange={setHueR} onCommit={commitHueR} />
                            </div>
                        </>
                    )}
                    <BcrHr />
                    <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1, color: "var(--text-muted)", textTransform: "uppercase" }}>Interval</div>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {PRESET_S.map(p => { const label = p < 60 ? `${p}s` : p < 3600 ? `${p / 60}m` : `${p / 3600}h`; const active = sec === p; return <button key={p} onClick={() => applySec(p)} style={{ padding: "3px 8px", borderRadius: 5, fontSize: 10, fontWeight: 600, cursor: "pointer", outline: "none", border: `1px solid ${active ? "rgba(192,132,252,.55)" : "rgba(255,255,255,.07)"}`, background: active ? "rgba(192,132,252,.18)" : "rgba(255,255,255,.03)", color: active ? "#c084fc" : "var(--text-muted)", userSelect: "none" }}>{label}</button>; })}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <input type="number" min={5} value={secStr} onChange={e => setSecStr(e.target.value)} onBlur={e => handleSecBlur(e.target.value)} onKeyDown={e => e.key === "Enter" && handleSecBlur((e.target as HTMLInputElement).value)} style={{ width: 62, background: "rgba(0,0,0,.4)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 5, color: "#f0e6ff", fontSize: 12, padding: "4px 7px", outline: "none" }} />
                        <span style={{ fontSize: 10, color: "var(--text-muted)" }}>sec = {fmtS(sec)}</span>
                    </div>
                    <BcrHr />
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {([["bannerShowToast", "Toast on each change"], ["bannerShowCurrentColor", "Show active color in footer (ColorBanner:)"]] as ["bannerShowToast" | "bannerShowCurrentColor", string][]).map(([key, label]) => (
                            <div key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                <span style={{ fontSize: 11, color: "#f0e6ff" }}>{label}</span>
                                <BcrToggle value={settings.store[key]} onChange={() => { settings.store[key] = !settings.store[key]; void bcrSaveData(); emitNow(); }} />
                            </div>
                        ))}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            <span style={{ fontSize: 11, color: "#f0e6ff" }}>
                                🔍 Nitro Check - pause banner if Nitro detected
                                <span style={{ fontSize: 9, color: arHasNitro() ? "#ef9a9a" : "#23a55a", marginLeft: 5 }}>
                                    {settings.store.bannerNitroCheck
                                        ? (arHasNitro() ? "Nitro detected - banner paused ⚠" : "No Nitro - banner running ✓")
                                        : "disabled - banner runs regardless"}
                                </span>
                            </span>
                            <BcrToggle value={!!settings.store.bannerNitroCheck} onChange={() => {
                                const n = !settings.store.bannerNitroCheck;
                                settings.store.bannerNitroCheck = n;
                                if (n) { startNitroWatcher(); }
                                else { stopNitroWatcher(); }
                                emitNow();
                            }} />
                        </div>
                    </div>
                    <BcrHr />
                    <OnCloseBannerPanel />
                </div>
            )}
            {subTab === "favs" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    {favs.length === 0
                        ? <div style={{ textAlign: "center", padding: "20px 0", color: "var(--text-muted)", fontSize: 11 }}><div style={{ fontSize: 20, marginBottom: 4 }}>🎨</div>No favorites yet - pick a color and save it</div>
                        : <>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span style={{ fontSize: 10, color: "var(--text-muted)" }}>Drag to reorder · click swatch to edit</span>
                                <button onClick={() => void commitFavs([])} style={{ fontSize: 10, color: "#ed4245", background: "none", border: "none", cursor: "pointer", outline: "none" }}>Clear all</button>
                            </div>
                            <FavsReorderList favs={favs} commitFavs={commitFavs} setPreview={setPreview} setSubTab={setSubTab} />
                        </>
                    }
                </div>
            )}
        </div>
    );
}
