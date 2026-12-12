/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalRoot, openModal } from "@utils/modal";
import definePlugin from "@utils/types";
import { React } from "@webpack/common";

const SCAM_LIST_URL = "https://cdn.jsdelivr.net/gh/Discord-AntiScam/scam-links@main/list.txt";

let scamDomains = new Set<string>();
/** Non-null only while a download is in flight. */
let pending: AbortController | null = null;

async function loadScamList(): Promise<void> {
    if (pending) return;
    const controller = pending = new AbortController();

    try {
        const res = await fetch(SCAM_LIST_URL, { signal: controller.signal });
        if (!res.ok) return;
        const text = await res.text();
        if (controller.signal.aborted) return;

        const domains = new Set<string>();
        for (const line of text.split("\n")) {
            const domain = line.trim().toLowerCase();
            if (domain) domains.add(domain);
        }
        scamDomains = domains;
    } catch {
        // Offline or aborted: the next link click tries again.
    } finally {
        if (pending === controller) pending = null;
    }
}

/** Checks the host and every parent domain: a.b.evil.com, b.evil.com, evil.com. */
function isScamHost(hostname: string): boolean {
    let host = hostname.toLowerCase().replace(/\.+$/, "");

    while (host.includes(".")) {
        if (scamDomains.has(host)) return true;
        host = host.slice(host.indexOf(".") + 1);
    }
    return false;
}

function ScamWarningModal({ url, onConfirm, modalProps }: {
    url: string;
    onConfirm: () => void;
    modalProps: any;
}) {
    return (
        <ModalRoot {...modalProps} size="small">
            <ModalHeader>
                <Heading tag="h2" style={{ color: "#ed4245", margin: 0 }}>
                    ⚠️ Scam Link Detected
                </Heading>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>
            <ModalContent style={{ padding: "16px" }}>
                <Paragraph style={{ marginBottom: 8 }}>
                    This link is flagged as a <strong>scam or phishing site</strong>.
                </Paragraph>
                <Paragraph
                    style={{
                        wordBreak: "break-all",
                        background: "var(--background-secondary)",
                        padding: "8px",
                        borderRadius: 4,
                        color: "#ed4245",
                        marginBottom: 8,
                        fontFamily: "monospace",
                        fontSize: 13
                    }}
                >
                    {url}
                </Paragraph>
                <Paragraph>
                    Opening this site may compromise your account or steal your information.
                    Do you still want to proceed?
                </Paragraph>
            </ModalContent>
            <ModalFooter style={{ gap: 8 }}>
                <Button variant="secondary" onClick={modalProps.onClose}>
                    Go Back (Safe)
                </Button>
                <Button variant="dangerPrimary" onClick={onConfirm}>
                    Open Anyway
                </Button>
            </ModalFooter>
        </ModalRoot>
    );
}

function handleLinkClick(e: MouseEvent): void {
    // auxclick also fires for right click and side buttons: only middle click opens links
    if (e.type === "auxclick" && e.button !== 1) return;

    const anchor = (e.target as Element).closest?.("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return;

    if (scamDomains.size === 0) {
        void loadScamList();
        return;
    }

    if (!isScamHost(anchor.hostname)) return;

    const { href } = anchor;

    e.preventDefault();
    e.stopImmediatePropagation();

    openModal(props => (
        <ScamWarningModal
            url={href}
            modalProps={props}
            onConfirm={() => {
                props.onClose();
                window.open(href, "_blank", "noopener,noreferrer");
            }}
        />
    ));
}

export default definePlugin({
    name: "AntiScamLinks",
    description: "Warns you before opening scam links. List from https://github.com/Discord-AntiScam/scam-links, loaded at startup.",
    authors: [
        { name: "irritably", id: 928787166916640838n },
        { name: "zfrancesck1", id: 456195985404592149n },
    ],
    tags: ["Privacy", "Chat", "Security", "Adblock"],
    enabledByDefault: true,

    start() {
        void loadScamList();
        document.addEventListener("click", handleLinkClick, true);
        document.addEventListener("auxclick", handleLinkClick, true);
    },

    stop() {
        document.removeEventListener("click", handleLinkClick, true);
        document.removeEventListener("auxclick", handleLinkClick, true);
        pending?.abort();
        pending = null;
        scamDomains = new Set();
    }
});