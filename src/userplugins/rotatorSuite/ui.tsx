/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { HeaderBarButton } from "@api/HeaderBar";
import { UserAreaButton } from "@api/UserArea";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { ModalContent, ModalFooter, ModalHeader, ModalProps, ModalRoot, openModal } from "@utils/modal";
import { useForceUpdater } from "@utils/react";
import { React } from "@webpack/common";
import { settings } from "./settings";
import type { TabId } from "./shared";
import { C, S, bcrIsValidHex, computeRunning, emitNow, guildPronounsTimers, nickTimers, subscribe } from "./shared";
import { AvatarTab, BannerTab } from "./tabsMedia";
import { ClanTab, ProfileTab, StatusTab } from "./tabsProfile";
import { DataTab, NicksTab } from "./tabsServers";

export function injectCSS() {
    if (document.getElementById("rs-css")) return;
    const s = document.createElement("style"); s.id = "rs-css";
    s.textContent = `
.rs-modal{width:760px;max-width:95vw}
.rs-modal input:not([type="range"]):not([type="file"]),.rs-modal textarea,.rs-modal select{background-color:rgba(10,0,30,.7)!important;border:1px solid rgba(124,77,255,.35)!important;outline:none!important;box-shadow:none!important;appearance:none!important}
.rs-modal input:not([type="range"]):not([type="file"]):focus,.rs-modal textarea:focus,.rs-modal select:focus{border-color:#9c67ff!important}
.rs-tab-bar{display:flex;border-bottom:2px solid rgba(124,77,255,.3);margin-bottom:11px}
.rs-tab{padding:6px 14px;font-size:12px;font-weight:700;border:none;background:none;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-2px;color:#9575cd;border-radius:4px 4px 0 0}
.rs-tab:hover{color:#ce93d8;background:rgba(124,77,255,.1)}
.rs-dot{border-radius:50%;flex-shrink:0;display:inline-block}
.rs-item{display:flex;align-items:center;gap:6px;padding:5px 9px;border-radius:7px;border:1px solid rgba(124,77,255,.2);margin-bottom:3px;background:rgba(20,5,50,.55)}
.rs-item:hover{background:rgba(124,77,255,.09)}
.rs-item.rs-over{border-color:#ffa726!important;background:rgba(255,167,38,.07)!important}
.rs-item.rs-dragging{opacity:.3;border-style:dashed}
.rs-item-compact{padding:4px 8px}
.rs-drag{cursor:grab;color:#5a4a7a;font-size:14px;user-select:none;flex-shrink:0;line-height:1;padding:0 3px}
.rs-drag:hover{color:#ce93d8}
.rs-item-icon{font-size:14px;flex-shrink:0;min-width:18px;text-align:center;color:#ce93d8}
.rs-item-text{flex:1;font-size:12px;color:#f0eaff;cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-item-text:hover{color:#ce93d8}
.rs-item-mono{flex:1;font-size:12px;font-family:monospace;color:#b0c4de;cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-item-input{flex:1;background:rgba(10,0,30,.7);border:1px solid #9c67ff;border-radius:5px;color:#f0eaff;font-size:12px;outline:none;font-family:inherit;min-width:0;caret-color:#9c67ff;padding:1px 6px}
.rs-status-draft{width:100%;box-sizing:border-box;resize:none;border-radius:6px;font-size:13px;padding:6px 9px;font-family:inherit;line-height:1.4;background:rgba(10,0,30,.85)!important;background-color:rgba(10,0,30,.85)!important;border:1px solid rgba(124,77,255,.45)!important;color:#f0eaff!important;outline:none!important;box-shadow:none!important;appearance:none!important}
.rs-status-draft:focus{border-color:#9c67ff!important}
.rs-pill-row{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px;min-height:20px}
.rs-pill{display:flex;align-items:center;gap:4px;padding:3px 9px 3px 11px;border-radius:20px;font-size:12px;font-weight:700;color:#f3e5ff}
.rs-pill button{background:none;border:none;cursor:pointer;color:rgba(243,229,255,.5);font-size:13px;padding:0;line-height:1}
.rs-pill button:hover{color:#fff}
.rs-row{display:flex;gap:7px;align-items:center;margin-top:7px}
.rs-row>*:first-child{flex:1}
.rs-empty{font-size:12px;color:#757575;font-style:italic;padding:3px 0}
.rs-btn-sm{font-size:12px!important;padding:4px 10px!important;min-height:unset!important;height:28px!important}
.rs-sort-btn{font-size:11px!important;padding:3px 9px!important;min-height:unset!important;height:26px!important;border-radius:6px!important}
.rs-divider{height:1px;background:rgba(124,77,255,.2);margin:9px 0}
.rs-toolbar{display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap}
.rs-toolbar>*:first-child{flex:1}
.rs-card{border-radius:9px;padding:9px 12px;margin-bottom:6px;border:1.5px solid rgba(124,77,255,.25);background:rgba(20,5,50,.55)}
.rs-card-header{display:flex;align-items:center;justify-content:space-between;gap:8px}
.rs-card-left{display:flex;align-items:center;gap:7px;min-width:0;flex:1}
.rs-server-name{font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e8d5ff;max-width:100%}
.rs-server-id{display:none}
.rs-badge{font-size:10px;padding:1px 7px;border-radius:8px;font-weight:700;flex-shrink:0;white-space:nowrap}
.rs-actions{display:flex;gap:5px;align-items:center;flex-shrink:0}
.rs-manual-add{border:2px dashed rgba(124,77,255,.25);border-radius:8px;padding:9px;margin:6px 0}
.rs-manual-add-title{font-size:11px;color:#9575cd;margin-bottom:6px}
.rs-count-badge{font-size:10px;background:rgba(124,77,255,.2);border-radius:8px;padding:2px 8px;color:#ce93d8}
.rs-count{font-size:10px;padding:2px 7px;border-radius:8px;font-weight:700;background:rgba(124,77,255,.18);color:#ce93d8}
.rs-sec-row{display:flex;align-items:center;justify-content:space-between;margin-bottom:7px}
.rs-bio-list{display:flex;flex-direction:column;gap:3px;margin-bottom:6px;max-height:220px;overflow-y:auto;padding-right:2px}
.rs-bio-item{display:flex;align-items:flex-start;border-radius:7px;border:1px solid rgba(124,77,255,.25);background:rgba(124,77,255,.06)}
.rs-bio-item.editing{border-color:#9c67ff;background:rgba(124,77,255,.13)}
.rs-bio-item.rs-over{border-color:#ffa726!important}
.rs-bio-item.rs-dragging{opacity:.3}
.rs-bio-view{flex:1;padding:6px 9px;font-size:12px;color:#e8d5ff;white-space:pre-wrap;word-break:break-word;line-height:1.4;font-family:monospace;cursor:pointer;min-height:24px;max-height:72px;overflow:hidden}
.rs-bio-view:hover{background:rgba(124,77,255,.07)}
.rs-bio-edit-area{flex:1;resize:vertical;min-height:60px;max-height:200px;font-size:12px;background:transparent;border:none;padding:6px 9px;color:#f0eaff;font-family:monospace;line-height:1.4;outline:none;width:0;caret-color:#9c67ff}
.rs-bio-btns{display:flex;flex-direction:column;border-left:1px solid rgba(124,77,255,.18)}
.rs-bio-btn{background:none;border:none;cursor:pointer;padding:4px 7px;color:#757575;font-size:12px;flex:1;white-space:nowrap}
.rs-bio-btn:hover{color:#e8d5ff;background:rgba(124,77,255,.12)}
.rs-bio-btn.save{color:#9c67ff}.rs-bio-btn.save:hover{color:#fff;background:#7c4dff}
.rs-bio-btn.del:hover{color:#ef9a9a;background:rgba(239,83,80,.1)}
.rs-add-row{display:flex;gap:6px;align-items:flex-start;margin-top:6px}
.rs-add-row textarea{flex:1;min-height:52px;resize:vertical;font-size:12px;background:rgba(15,5,40,.8);border:1px solid rgba(124,77,255,.3);border-radius:8px;padding:6px 9px;color:#f0eaff;font-family:monospace;box-sizing:border-box;caret-color:#9c67ff}
.rs-add-row textarea:focus{outline:none;border-color:#9c67ff}
.rs-add-row textarea::placeholder{color:#4a3a6a}
.rs-btn{padding:5px 13px;border-radius:7px;font-size:12px;font-weight:700;cursor:pointer;border:none;color:#f3e5ff}
.rs-btn:hover{filter:brightness(1.2)}
.rs-clearall{background:rgba(239,83,80,.15)!important;border:1px solid rgba(239,83,80,.3)!important;color:#ef9a9a!important;font-size:11px;padding:3px 9px;border-radius:6px;cursor:pointer;font-weight:700}
.rs-clearall:hover{background:rgba(239,83,80,.3)!important;color:#fff!important}
.rs-confirm-box{background:rgba(239,83,80,.1);border:1px solid rgba(239,83,80,.35);border-radius:8px;padding:8px 12px;margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rs-confirm-box span{font-size:12px;color:#ef9a9a;flex:1;min-width:120px}
.rs-hint{font-size:11px;color:#9e9e9e;margin-top:3px;line-height:1.5}
.rs-hint b{color:#ce93d8}
.rs-del-btn{background:none;border:none;cursor:pointer;color:#5a4a7a;padding:2px 5px;border-radius:4px;font-size:12px;flex-shrink:0}
.rs-del-btn:hover{color:#ef9a9a;background:rgba(239,83,80,.12)}
.rs-edit-btn{background:none;border:none;cursor:pointer;color:#5a4a7a;padding:2px 5px;border-radius:4px;font-size:11px;flex-shrink:0}
.rs-edit-btn:hover{color:#9c67ff;background:rgba(124,77,255,.15)}
.rs-data-card{border:1px solid rgba(124,77,255,.25);border-radius:9px;padding:11px;margin-bottom:8px;background:rgba(20,5,50,.55)}
.rs-data-title{font-size:11px;font-weight:800;color:#ffa726;margin-bottom:5px;text-transform:uppercase;letter-spacing:.7px}
.rs-data-desc{font-size:12px;color:#9e9e9e;margin-bottom:8px;line-height:1.5}
.rs-master-box{border:2px solid rgba(255,167,38,.35);border-radius:9px;padding:11px 13px;margin-bottom:8px;background:rgba(30,15,5,.5)}
.rs-master-title{font-size:13px;font-weight:800;color:#f0eaff;margin-bottom:3px}
.rs-master-sub{font-size:11px;color:#9e9e9e;line-height:1.5}
.rs-master-state{display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:800;padding:2px 9px;border-radius:10px;margin-top:6px;text-transform:uppercase;letter-spacing:.4px}
.rs-master-on{background:rgba(255,167,38,.15);color:#ffa726;border:1px solid rgba(255,167,38,.4)}
.rs-master-off{background:rgba(40,20,70,.5);color:#757575;border:1px solid rgba(100,80,140,.28)}
.rs-warn-box{background:rgba(255,152,0,.08);border:1px solid rgba(255,152,0,.3);border-radius:7px;padding:7px 11px;font-size:11px;color:#ffb74d;margin-top:7px;line-height:1.5}
.rs-footer-info{flex:1;font-size:11px;color:#9e9e9e;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.rs-footer-info b{color:#ce93d8}
.rs-import-status{font-size:12px;margin-bottom:7px;padding:6px 10px;border-radius:7px;border:1px solid}
.rs-summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:12px;color:#9e9e9e}
.rs-summary-grid b{color:#ce93d8}
.rs-nick-expand{margin-top:6px;border-top:1px solid rgba(124,77,255,.18);padding-top:7px}
.rs-nick-list{display:flex;flex-direction:column;gap:3px;margin-bottom:5px;max-height:150px;overflow-y:auto;padding-right:2px}
.rs-sec-hdr{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.rs-sec-hdr-line{flex:1;height:1px}
.rs-sec-hdr-label{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.8px}
.rs-settings-panel{border:1px solid rgba(124,77,255,.22);border-radius:9px;padding:8px 10px;margin-bottom:8px;background:rgba(20,5,50,.5)}
.rs-run-mode-row{display:flex;gap:4px;margin-bottom:4px}
.rs-run-mode-btn{flex:1;padding:5px 0;border-radius:6px;font-size:11px;font-weight:800;cursor:pointer;border:1.5px solid rgba(80,60,110,.4);background:rgba(15,5,35,.6);color:#5a4a7a;transition:all .15s;text-align:center}
.rs-run-mode-btn:hover{border-color:rgba(124,77,255,.5);color:#ce93d8}
.rs-run-mode-btn.active-all{background:rgba(76,175,80,.12);border-color:#4caf5088;color:#4caf50}
.rs-run-mode-btn.active-presets{background:rgba(124,77,255,.12);border-color:#9c67ff88;color:#ce93d8}
.rs-run-mode-btn.active-none{background:rgba(239,83,80,.1);border-color:#ef9a9a66;color:#ef9a9a}
.rs-preset-check-row{display:flex;flex-direction:column;gap:3px;margin-top:5px;padding:6px 8px;border-radius:7px;background:rgba(10,0,25,.4);border:1px solid rgba(124,77,255,.18)}
.rs-preset-check-item{display:flex;align-items:center;gap:7px;padding:4px 6px;border-radius:5px;cursor:pointer;transition:background .12s}
.rs-preset-check-item:hover{background:rgba(124,77,255,.1)}
.rs-preset-check-box{width:14px;height:14px;border-radius:3px;border:1.5px solid rgba(124,77,255,.5);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .12s}
.rs-preset-check-box.checked{background:#9c67ff;border-color:#9c67ff}
.rs-preset-check-label{font-size:12px;font-weight:600;flex:1}
.rs-preset-check-count{font-size:10px;color:#757575}
.rs-run-mode-hint{font-size:10px;color:#757575;margin-top:4px;line-height:1.4}
.rs-status-preview{border:1px solid rgba(124,77,255,.28);border-radius:10px;padding:9px 13px;margin-bottom:9px;background:rgba(20,5,50,.6);display:flex;align-items:center;gap:10px}
.rs-preview-avatar{width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid rgba(124,77,255,.3)}
.rs-preview-info{flex:1;min-width:0}
.rs-preview-name{font-size:12px;font-weight:700;color:#e8d5ff;margin-bottom:2px}
.rs-preview-row{display:flex;align-items:center;gap:4px}
.rs-preview-emoji{font-size:14px;flex-shrink:0}
.rs-preview-emoji-img{width:16px;height:16px;object-fit:contain;flex-shrink:0}
.rs-preview-text{font-size:12px;color:#b0a0cc;font-style:italic}
.rs-preview-label{font-size:9px;font-weight:800;color:#9c67ff;text-transform:uppercase;letter-spacing:.9px;margin-bottom:5px}
.rs-status-dot-indicator{width:10px;height:10px;border-radius:50%;flex-shrink:0}
.rs-status-type-row{display:flex;gap:4px;flex-wrap:wrap;margin:5px 0}
.rs-status-type-btn{display:flex;align-items:center;gap:4px;padding:2px 8px;border-radius:10px;border:1px solid rgba(124,77,255,.3);background:rgba(20,5,50,.6);cursor:pointer;font-size:11px;font-weight:700;color:#b0a0cc;transition:all .15s}
.rs-status-type-btn:hover{border-color:rgba(124,77,255,.6);color:#f0eaff}
.rs-status-type-btn.active{border-color:currentColor;color:#f0eaff;background:rgba(124,77,255,.18)}
.rs-status-type-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
.rs-entry-status-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;margin-left:1px}
.rs-preset-tag{font-size:10px;padding:1px 7px;border-radius:8px;background:rgba(124,77,255,.18);color:#ce93d8;font-weight:700;border:1px solid rgba(124,77,255,.28)}
.rs-preset-section{margin-bottom:6px;border-radius:8px;border:1px solid rgba(124,77,255,.2);overflow:hidden}
.rs-preset-header{display:flex;align-items:center;justify-content:space-between;padding:5px 10px;background:rgba(124,77,255,.07);cursor:pointer;user-select:none}
.rs-preset-header:hover{background:rgba(124,77,255,.12)}
.rs-preset-name{font-size:11px;font-weight:800;color:#ce93d8;text-transform:uppercase;letter-spacing:.5px}
.rs-preset-count{font-size:10px;background:rgba(124,77,255,.2);border-radius:8px;padding:1px 7px;color:#9575cd}
.rs-preset-body{padding:4px 6px 6px}
.rs-no-preset-label{font-size:10px;color:#5a4a7a;font-style:italic;padding:3px 0}
.rs-add-preset-row{display:flex;gap:5px;margin-top:5px}
.rs-preset-pill-row{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:7px}
.ar-card{border-radius:10px;overflow:hidden;margin-bottom:14px;background:var(--background-tertiary);border:1px solid rgba(255,255,255,.07)}
.ar-card-row{padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.07);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ar-card-row:last-child{border-bottom:none}
.ar-toggle{width:34px;height:18px;border-radius:9px;flex-shrink:0;cursor:pointer;position:relative;user-select:none}
.ar-toggle-knob{position:absolute;top:2px;width:14px;height:14px;border-radius:50%;background:#fff}
.ar-ext-btn{padding:3px 9px;border-radius:5px;font-size:11px;font-weight:700;cursor:pointer;outline:none;user-select:none}
.ar-avatar-card{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:8px;margin-bottom:4px;border:1px solid rgba(255,255,255,.07);user-select:none}
.ar-avatar-card:hover{background:rgba(156,103,255,.06)}
.ar-avatar-card.ar-drag-over{background:rgba(156,103,255,.09);border-color:#9c67ff}
.ar-avatar-card.ar-dragging{opacity:.3}
.ar-icon-btn{width:26px;height:26px;border-radius:6px;flex-shrink:0;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;outline:none}
.ar-upload-zone{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:12px 8px;border-radius:10px;cursor:pointer;user-select:none}
.ar-import-zone{width:120px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:12px 8px;border-radius:10px;cursor:pointer;user-select:none}
.bcr-sub-tab-bar{display:flex;border-bottom:1px solid rgba(255,255,255,.07);margin:0 -2px 8px}
.bcr-sub-tab{flex:1;text-align:center;font-size:10px;font-weight:700;padding:5px 0;cursor:pointer;user-select:none;border-bottom:2px solid transparent}
.bcr-mode-grid{display:grid;grid-template-columns:1fr 1fr;gap:3px;margin-bottom:6px}
.bcr-mode-item{display:flex;align-items:center;gap:5px;padding:5px 7px;border-radius:6px;cursor:pointer;user-select:none;border:1px solid}
.rs-collapse{margin:6px 0;border:1px solid rgba(124,77,255,.22);border-radius:8px;background:rgba(20,5,50,.4)}
.rs-collapse-h{display:flex;align-items:center;gap:7px;width:100%;padding:7px 10px;background:none;border:none;cursor:pointer;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.7px;text-align:left;outline:none;border-radius:8px}
.rs-collapse-h:hover{background:rgba(124,77,255,.1)}
.rs-collapse-b{padding:8px 10px 10px;border-top:1px solid rgba(124,77,255,.15)}
.rs-chev{font-size:10px;color:#9575cd;width:10px;display:inline-block}
.rs-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:10px;background:rgba(124,77,255,.12);white-space:nowrap}
.rs-chip i{width:7px;height:7px;border-radius:50%;display:inline-block}
.rs-x{background:none;border:none;cursor:pointer;color:#9575cd;padding:5px;border-radius:6px;display:flex;flex-shrink:0;outline:none}
.rs-x:hover{color:#fff;background:rgba(239,83,80,.3)}
`;
    document.head.appendChild(s);
}
export function useDrag(onReorder: (from: number, to: number) => void) {
    const dragRef = React.useRef<number | null>(null);
    const [overIdx, setOverIdx] = React.useState<number | null>(null);
    const props = (i: number) => ({
        draggable: true as const,
        onDragStart: (e: React.DragEvent) => { dragRef.current = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); },
        onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOverIdx(prev => prev !== i ? i : prev); },
        onDrop: (e: React.DragEvent) => { e.preventDefault(); const from = dragRef.current; if (from !== null && from !== i) onReorder(from, i); dragRef.current = null; setOverIdx(null); },
        onDragEnd: (e: React.DragEvent) => { e.preventDefault(); dragRef.current = null; setOverIdx(null); },
        onDragLeave: () => { setOverIdx(prev => prev === i ? null : prev); },
    });
    const cls = (i: number, base: string) =>
        `${base}${overIdx === i && dragRef.current !== i ? " rs-over" : ""}${dragRef.current === i ? " rs-dragging" : ""}`;
    return { props, cls };
}
export function ConfirmBox({ msg, onConfirm, onCancel }: { msg: string; onConfirm: () => void; onCancel: () => void }) {
    return (
        <div className="rs-confirm-box">
            <span>{msg}</span>
            <button className="rs-btn" style={{ background: "#c62828", fontSize: 11, padding: "3px 11px" }} onClick={onConfirm}>Yes, delete</button>
            <button className="rs-btn" style={{ background: "rgba(100,80,140,.35)", fontSize: 11, padding: "3px 11px" }} onClick={onCancel}>Cancel</button>
        </div>
    );
}
export function CloseX({ onClick }: { onClick: () => void }) {
    return (
        <button className="rs-x" onClick={onClick} title="Close" aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" /></svg>
        </button>
    );
}
export function Collapse({ title, color = "#9c67ff", badge, children }: { title: string; color?: string; badge?: string | number; children: any }) {
    const [open, setOpen] = React.useState(false);
    return (
        <div className="rs-collapse">
            <button className="rs-collapse-h" onClick={() => setOpen(o => !o)} aria-expanded={open}>
                <span className="rs-chev" style={{ transform: open ? "rotate(90deg)" : "none" }}>▸</span>
                <span style={{ color }}>{title}</span>
                {badge !== undefined && <span className="rs-count">{badge}</span>}
            </button>
            {open && <div className="rs-collapse-b">{children}</div>}
        </div>
    );
}
export function PanelToggle({ label, description, value, color, onChange, compact }: { label: string; description?: string; value: boolean; color?: string; onChange: (v: boolean) => void; compact?: boolean }) {
    const activeColor = color ?? C.enabled;
    return (
        <div
            onClick={() => onChange(!value)}
            style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: compact ? "4px 8px" : "7px 10px", borderRadius: 7, marginBottom: compact ? 0 : 4, cursor: "pointer",
                border: `1px solid ${value ? activeColor + "55" : "rgba(80,60,110,.35)"}`,
                background: value ? `${activeColor}12` : "rgba(15,5,35,.5)",
                transition: "border-color .15s, background .15s",
            }}>
            <div style={{ flex: 1, pointerEvents: "none" }}>
                <span style={{ fontSize: compact ? 11 : 12, fontWeight: 700, color: value ? activeColor : "#a99bc9" }}>{label}</span>
                {description && <div style={{ fontSize: 10, color: value ? "#9e9e9e" : "#8e82ad", marginTop: 1 }}>{description}</div>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, pointerEvents: "none" }}>
                <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".5px", color: value ? activeColor : "#8e82ad" }}>{value ? "ON" : "OFF"}</span>
                <div style={{
                    width: 36, height: 20, borderRadius: 10, position: "relative",
                    background: value ? activeColor : "#1a0f2e",
                    border: `1.5px solid ${value ? activeColor : "#5a4a7a"}`,
                    transition: "background .18s, border-color .18s",
                }}>
                    <span style={{
                        position: "absolute", top: 2, left: value ? 17 : 2,
                        width: 13, height: 13, borderRadius: "50%",
                        background: value ? "#fff" : "#8e82ad",
                        transition: "left .18s, background .18s", display: "block",
                        boxShadow: value ? "0 1px 3px rgba(0,0,0,.4)" : "none",
                    }} />
                </div>
            </div>
        </div>
    );
}
export function PanelInterval({ label, description, storeKey, onApply, disabled }: {
    label: string; description?: string;
    storeKey: keyof typeof settings.store & string;
    onApply?: () => void; disabled?: boolean;
}) {
    const [val, setVal] = React.useState(String((settings.store as any)[storeKey]));
    const commit = () => {
        const n = Math.max(1, parseFloat(val) || 1);
        (settings.store as any)[storeKey] = String(n);
        setVal(String(n));
        onApply?.();
    };
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", borderRadius: 7, border: "1px solid rgba(124,77,255,.18)", background: "rgba(20,5,50,.45)", marginBottom: 4, opacity: disabled ? .45 : 1 }}>
            <div style={{ flex: 1 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#f0eaff" }}>{label}</span>
                {description && <div style={{ fontSize: 10, color: "#757575", marginTop: 1 }}>{description}</div>}
            </div>
            <input
                value={val}
                onChange={e => setVal(e.target.value)}
                onBlur={commit}
                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") commit(); }}
                disabled={disabled}
                style={{ width: 52, background: "rgba(10,0,30,.7)", border: "1px solid rgba(124,77,255,.35)", borderRadius: 5, color: "#f0eaff", fontSize: 12, padding: "2px 6px", outline: "none", textAlign: "center", fontFamily: "monospace" }}
            />
            <span style={{ fontSize: 11, color: "#757575" }}>s</span>
        </div>
    );
}
export function RndBtn({ value, color, onChange }: { value: boolean; color: string; onChange: (v: boolean) => void }) {
    return (
        <button
            onClick={() => onChange(!value)}
            style={{
                display: "flex", alignItems: "center", gap: 5, padding: "3px 10px",
                borderRadius: 6, border: `1px solid ${value ? color + "55" : "rgba(80,60,110,.35)"}`,
                background: value ? `${color}20` : "rgba(15,5,35,.55)",
                color: value ? color : "#5a4a7a", cursor: "pointer",
                fontSize: 11, fontWeight: 800, flexShrink: 0,
                transition: "all .15s",
            }}>
            <span style={{ fontSize: 12 }}>{value ? "⟳" : "→"}</span>
            {value ? "Random" : "Sequential"}
        </button>
    );
}
export function SectionHeader({ label, color, count, enabled, onToggleEnabled, rndValue, onToggleRnd, enableColor }: {
    label: string; color: string; count?: number;
    enabled: boolean; onToggleEnabled: (v: boolean) => void;
    rndValue: boolean; onToggleRnd: (v: boolean) => void;
    enableColor?: string;
}) {
    const ec = enableColor ?? C.enabled;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <span style={{ fontSize: 10, fontWeight: 800, textTransform: "uppercase" as const, letterSpacing: ".8px", color }}>{label}</span>
            {count !== undefined && <span className="rs-count">{count}</span>}
            <div style={{ flex: 1, height: 1, background: `${color}33` }} />
            <RndBtn value={rndValue} color={color} onChange={onToggleRnd} />
            <button
                onClick={() => onToggleEnabled(!enabled)}
                style={{
                    display: "flex", alignItems: "center", gap: 4, padding: "3px 10px",
                    borderRadius: 6, border: `1px solid ${enabled ? ec + "55" : "rgba(80,60,110,.35)"}`,
                    background: enabled ? `${ec}20` : "rgba(15,5,35,.55)",
                    color: enabled ? ec : "#5a4a7a", cursor: "pointer",
                    fontSize: 11, fontWeight: 800, flexShrink: 0,
                    transition: "all .15s",
                }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: enabled ? ec : "#3a2a5a", display: "inline-block", flexShrink: 0 }} />
                {enabled ? "Enabled" : "Disabled"}
            </button>
        </div>
    );
}
export function RotatorSuiteModal({ modalProps }: { modalProps: ModalProps }) {
    const forceUpdate = useForceUpdater();
    const [tab, setTab] = React.useState<TabId>("status");
    const [notActive] = React.useState(!S.pluginActive);
    React.useEffect(() => subscribe(forceUpdate), []);
    const tabs: { id: TabId; label: string; color: string }[] = [
        { id: "status", label: "Status", color: C.status },
        { id: "clan", label: "Clan", color: C.clan },
        { id: "profile", label: "Profile", color: C.bio },
        { id: "avatar", label: "Avatar", color: "#9c67ff" },
        { id: "colorbanner", label: "ColorBanner", color: "#c084fc" },
        { id: "servers", label: "Server Profiles", color: C.nick },
        { id: "data", label: "Settings", color: C.data },
    ];
    const isGlobalSync = settings.store.globalSync;
    const st = settings.store;
    const rows: [string, boolean, string | number, string][] = [
        ["Status", st.statusEnabled, st.statusIntervalSeconds, C.status], ["Clan", st.clanEnabled, st.clanIntervalSeconds, C.clan],
        ["DisplayName", st.globalNickEnabled, st.globalNickIntervalSeconds, C.nick], ["DisplayPronoun", st.profilePronounsEnabled, st.pronounsIntervalSeconds, C.pronoun],
        ["Bio", st.profileBioEnabled, st.bioIntervalSeconds, C.bio], ["Avatar", st.avatarEnabled, st.avatarIntervalSeconds, "#9c67ff"],
        ["ColorBanner", st.bannerEnabled, st.bannerIntervalSeconds, "#c084fc"], ["Nicks", st.nickEnabled, st.nickIntervalSeconds, C.nick],
        ["Pronouns", st.serverPronounsEnabled, st.serverPronounsIntervalSeconds, C.pronoun],
    ];
    const foot: [string, string | number, string][] = isGlobalSync
        ? [["Sync", st.globalSyncSeconds, C.data], ...rows.filter(r => r[0] === "Clan" && r[1]).map(r => [r[0], r[2], r[3]] as [string, string | number, string])]
        : rows.filter(r => r[1]).map(r => [r[0], r[2], r[3]] as [string, string | number, string]);
    const totalActive = nickTimers.size + guildPronounsTimers.size + (S.statusTimer ? 1 : 0) + (S.clanTimer ? 1 : 0) + (S.bioTimer ? 1 : 0) + (S.pronounsTimer ? 1 : 0) + (S.globalNickTimer ? 1 : 0) + (S.globalSyncTimer ? 1 : 0) + (S.arRotatorTimer ? 1 : 0) + (S.bcrRotatorTimer ? 1 : 0);
    return (
        <ModalRoot {...modalProps} className="rs-modal">
            <ModalHeader>
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                    <div className="rs-dot" style={{ width: 8, height: 8, background: totalActive > 0 ? "#9c67ff" : "#2a1a4a" }} />
                    <Heading tag="h2" style={{ margin: 0, flex: 1, background: "linear-gradient(90deg,#9c67ff,#b24df7,#7c4dff)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                        Rotator Suite
                    </Heading>
                    {isGlobalSync && (
                        <div style={{ fontSize: 10, padding: "2px 9px", borderRadius: 10, background: "rgba(255,167,38,.15)", color: C.data, fontWeight: 800, border: `1px solid rgba(255,167,38,.35)` }}>
                            SYNC · {settings.store.globalSyncSeconds}s
                        </div>
                    )}
                    <span className="rs-count-badge">{totalActive} timer{totalActive !== 1 ? "s" : ""}</span>
                    <CloseX onClick={modalProps.onClose} />
                </div>
            </ModalHeader>
            <ModalContent style={{ padding: "11px 15px", overflowY: "auto", maxHeight: "65vh" }}>
                {notActive && (
                    <div style={{ background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.4)", borderRadius: 8, padding: "8px 13px", marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 18 }}>⚠️</span>
                        <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: "#ef9a9a" }}>Plugin is disabled</div>
                            <div style={{ fontSize: 11, color: "#9e9e9e", marginTop: 2 }}>
                                Rotator Suite is not currently running. Enable it in <b style={{ color: "#f0eaff" }}>Settings → Plugins → Rotator Suite</b>. The panel may display stale or empty data until the plugin is active.
                            </div>
                        </div>
                    </div>
                )}
                <div className="rs-tab-bar">
                    {tabs.map(t => (
                        <button key={t.id} className="rs-tab"
                            style={tab === t.id ? { color: t.color, borderBottomColor: t.color } : {}}
                            onClick={() => setTab(t.id)}>{t.label}</button>
                    ))}
                </div>
                {tab === "status" && <StatusTab forceUpdate={emitNow} />}
                {tab === "clan" && <ClanTab forceUpdate={emitNow} />}
                {tab === "profile" && <ProfileTab forceUpdate={emitNow} />}
                {tab === "avatar" && <AvatarTab forceUpdate={emitNow} />}
                {tab === "colorbanner" && <BannerTab forceUpdate={emitNow} />}
                {tab === "servers" && <NicksTab forceUpdate={emitNow} />}
                {tab === "data" && <DataTab forceUpdate={emitNow} />}
            </ModalContent>
            <ModalFooter>
                <div style={{ display: "flex", gap: 8, width: "100%", alignItems: "center", flexWrap: "wrap" as const }}>
                    {(S.isManualStop || S.wasInvisible) && (
                        <div style={{ width: "100%", padding: "5px 10px", borderRadius: 7, background: "rgba(239,83,80,.1)", border: "1px solid rgba(239,83,80,.3)", fontSize: 11, color: "#ef9a9a", fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                            {S.wasInvisible && !S.isManualStop ? "⛔ PAUSED - Invisible status" : S.isManualStop && S.globalStopEndTime ? `⏸ STOPPED - Go to Settings tab to resume` : "⏸ MANUALLY STOPPED - Go to Settings tab to resume"}
                        </div>
                    )}
                    {settings.store.stopOnInvisible && !S.wasInvisible && !S.isManualStop && (
                        <div style={{ width: "100%", padding: "4px 10px", borderRadius: 7, background: "rgba(124,77,255,.07)", border: "1px solid rgba(124,77,255,.18)", fontSize: 10, color: "#9575cd" }}>
                            👁 Stop-on-Invisible is active - rotators pause automatically when you go invisible.
                        </div>
                    )}
                    <div className="rs-footer-info">
                        {foot.length
                            ? foot.map(([name, sec, color]) => <span key={name} className="rs-chip"><i style={{ background: color }} />{name} <b style={{ color }}>{sec}s</b></span>)
                            : <span>No rotator enabled</span>}
                        {st.bannerShowCurrentColor && S.bcrCurrentColor && bcrIsValidHex(S.bcrCurrentColor) && (
                            <span className="rs-chip"><i style={{ background: S.bcrCurrentColor, borderRadius: 2 }} /><span style={{ fontFamily: "monospace", fontSize: 10, color: "#c084fc" }}>{S.bcrCurrentColor}</span></span>
                        )}
                    </div>
                    <Button variant="none" onClick={modalProps.onClose}>Close</Button>
                </div>
            </ModalFooter>
        </ModalRoot>
    );
}
export const RSHeaderIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/>
    </svg>
);
export const RSRunningIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/>
        <circle cx="18" cy="6" r="4" fill="#9c67ff" stroke="none" />
    </svg>
);
export const RSIdleIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/>
    </svg>
);
export function RSHeaderButton() {
    const s = settings.use(["showHeaderButton"]);
    const [running, setRunning] = React.useState<boolean>(() => computeRunning());
    React.useEffect(() => subscribe(() => setRunning(computeRunning())), []);
    if (!s.showHeaderButton) return null;
    return (
        <HeaderBarButton
            icon={running ? RSRunningIcon : RSIdleIcon}
            tooltip={running ? "Rotator Suite - [Running]" : "Rotator Suite"}
            onClick={() => openModal(props => <RotatorSuiteModal modalProps={props} />)}
        />
    );
}
export function RSUserAreaButton() {
    const s = settings.use(["showButton"]);
    const [running, setRunning] = React.useState<boolean>(() => computeRunning());
    React.useEffect(() => subscribe(() => setRunning(computeRunning())), []);
    if (!s.showButton) return null;
    return (
        <UserAreaButton
            tooltipText={running ? "Rotator Suite - [Running]" : "Rotator Suite"}
            icon={running ? <RSRunningIcon /> : <RSIdleIcon />}
            onClick={() => openModal(props => <RotatorSuiteModal modalProps={props} />)}
        />
    );
}
