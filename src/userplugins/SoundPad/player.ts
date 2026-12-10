/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface SoundPadSound {
    id: string;
    name: string;
    size: number;
    url: string;
}

interface Playback {
    soundId: string;
    outputs: HTMLAudioElement[];
}

const sounds: SoundPadSound[] = [];
const playbacks = new Map<string, Set<Playback>>();
const listeners = new Set<() => void>();
let microphoneStream: MediaStream | null = null;
let microphoneOutput: HTMLAudioElement | null = null;
let microphoneRequest: symbol | null = null;

function emitChange() {
    for (const listener of listeners) listener();
}

function toSinkId(deviceId: string) {
    return deviceId === "default" ? "" : deviceId;
}

function releaseAudio(audio: HTMLAudioElement) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.srcObject = null;
    audio.removeAttribute("src");
    audio.load();
}

function isActive(playback: Playback) {
    return playbacks.get(playback.soundId)?.has(playback) === true;
}

function destroyPlayback(playback: Playback) {
    const group = playbacks.get(playback.soundId);
    if (!group?.delete(playback)) return;
    if (group.size === 0) playbacks.delete(playback.soundId);
    for (const audio of playback.outputs) releaseAudio(audio);
    emitChange();
}

function releaseGroup(soundId: string) {
    const group = playbacks.get(soundId);
    if (!group) return false;
    playbacks.delete(soundId);
    for (const playback of group) for (const audio of playback.outputs) releaseAudio(audio);
    return true;
}

function releaseAll() {
    if (playbacks.size === 0) return false;
    for (const group of playbacks.values()) for (const playback of group) for (const audio of playback.outputs) releaseAudio(audio);
    playbacks.clear();
    return true;
}

function releaseMicrophone() {
    if (microphoneRequest === null && microphoneStream === null && microphoneOutput === null) return false;
    microphoneRequest = null;
    if (microphoneStream) for (const track of microphoneStream.getTracks()) {
        track.onended = null;
        track.stop();
    }
    if (microphoneOutput) releaseAudio(microphoneOutput);
    microphoneStream = null;
    microphoneOutput = null;
    return true;
}

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getSounds() {
    return sounds;
}

export function isPlaying(soundId: string) {
    return playbacks.has(soundId);
}

export function isMicrophoneActive() {
    return microphoneRequest !== null;
}

export function setVolume(volume: number) {
    const value = volume / 100;
    for (const group of playbacks.values()) for (const playback of group) for (const audio of playback.outputs) audio.volume = value;
}

export async function startMicrophone(inputDeviceId: string, sinkId: string, volume: number) {
    releaseMicrophone();
    const request = microphoneRequest = Symbol();
    emitChange();

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                deviceId: inputDeviceId === "default" ? void 0 : { exact: inputDeviceId },
                autoGainControl: false,
                echoCancellation: false,
                noiseSuppression: false
            }
        });
        if (microphoneRequest !== request) {
            for (const track of stream.getTracks()) track.stop();
            return false;
        }

        microphoneStream = stream;
        for (const track of stream.getTracks()) {
            track.onended = () => {
                if (microphoneRequest === request) stopMicrophone();
            };
        }

        const output = microphoneOutput = new Audio();
        output.volume = volume / 100;
        await output.setSinkId(toSinkId(sinkId));
        if (microphoneRequest !== request) return false;

        output.srcObject = stream;
        await output.play();
        return microphoneRequest === request;
    } catch (error) {
        if (microphoneRequest !== request) return false;
        stopMicrophone();
        throw error;
    }
}

export function setMicrophoneVolume(volume: number) {
    if (microphoneOutput) microphoneOutput.volume = volume / 100;
}

export function stopMicrophone() {
    if (releaseMicrophone()) emitChange();
}

export function addSound(file: File) {
    const sound = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        url: URL.createObjectURL(file)
    };

    sounds.push(sound);
    emitChange();
    return sound;
}

export async function playSound(sound: SoundPadSound, sinkId: string, volume: number, monitorLocally: boolean) {
    const value = volume / 100;
    const routedAudio = new Audio();
    routedAudio.volume = value;

    const outputs = [routedAudio];
    if (monitorLocally && sinkId !== "default") {
        const monitor = new Audio();
        monitor.volume = value;
        outputs.push(monitor);
    }

    const playback: Playback = { soundId: sound.id, outputs };
    routedAudio.onended = routedAudio.onerror = () => destroyPlayback(playback);

    let group = playbacks.get(sound.id);
    if (!group) playbacks.set(sound.id, group = new Set());
    group.add(playback);
    emitChange();

    try {
        await routedAudio.setSinkId(toSinkId(sinkId));
        if (!isActive(playback)) return;
        for (const audio of outputs) audio.src = sound.url;
        await Promise.all(outputs.map(audio => audio.play()));
    } catch (error) {
        if (!isActive(playback)) return;
        destroyPlayback(playback);
        throw error;
    }
}

export function stopSound(soundId: string) {
    if (releaseGroup(soundId)) emitChange();
}

export function removeSound(sound: SoundPadSound) {
    releaseGroup(sound.id);
    const index = sounds.indexOf(sound);
    if (index !== -1) sounds.splice(index, 1);
    URL.revokeObjectURL(sound.url);
    emitChange();
}

export function stopAll() {
    if (releaseAll()) emitChange();
}

export function dispose() {
    releaseMicrophone();
    releaseAll();
    for (const sound of sounds.splice(0)) URL.revokeObjectURL(sound.url);
    listeners.clear();
}