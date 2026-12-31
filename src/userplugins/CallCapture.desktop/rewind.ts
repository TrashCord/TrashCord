/*
 * TrashCord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { muxMp4 } from "./mp4";
import { muxMatroska, type MuxPacket } from "./mux";
import { makeWav, muxOggOpus, type OpusPacket } from "./ogg";
import { emitState } from "./shared";

export interface ReplayConfig {
    audio: MediaStream;
    video: MediaStream | null;
    seconds: number;
    kbps: number;
    fps: number;
    videoKbps: number;
    format: string;
    onFail(): void;
}

export interface ClipResult {
    blob: Blob;
    ext: string;
    seconds: number;
}

interface Entry {
    data: Uint8Array;
    time: number;
    dur: number;
    key: boolean;
}

interface Source {
    byteLength: number;
    copyTo(destination: AllowSharedBufferSource): void;
}

const MAX_VIDEO_BYTES = 536870912;
const KEEP_US = 3000000;
const KEY_US = 2000000;
const GAP_US = 40000;
const GAP_CHECK_US = 1000000;
const MAX_FILL_US = 600000000;
const GONE: Entry = { data: new Uint8Array(0), time: 0, dur: 0, key: false };

const AVC_LEVELS: Array<[string, number, number, number]> = [
    ["1f", 3600, 108000, 17500],
    ["20", 5120, 216000, 25000],
    ["28", 8192, 245760, 25000],
    ["2a", 8704, 522240, 62500],
    ["32", 22080, 589824, 168750],
    ["33", 36864, 983040, 300000],
    ["34", 36864, 2073600, 300000]
];

const VP9_LEVELS: Array<[string, number, number]> = [
    ["31", 983040, 36864000],
    ["40", 2228224, 83558400],
    ["41", 2228224, 160432128],
    ["50", 8912896, 311951360],
    ["51", 8912896, 588251136],
    ["52", 8912896, 1176502272],
    ["60", 35651584, 1176502272]
];

class Ring {
    list: Entry[] = [];
    first = 0;
    total = 0;
    bytes = 0;

    reset() {
        this.list = [];
        this.first = 0;
        this.total = 0;
        this.bytes = 0;
    }

    get count() {
        return this.list.length - this.first;
    }

    push(src: Source, time: number, dur: number, key: boolean) {
        const data = new Uint8Array(src.byteLength);
        src.copyTo(data);
        this.list.push({ data, time, dur, key });
        this.bytes += data.length;
        this.total += dur;
    }

    trim(drop: (entry: Entry) => boolean) {
        while (this.first < this.list.length - 1 && drop(this.list[this.first])) {
            const entry = this.list[this.first];
            this.total -= entry.dur;
            this.bytes -= entry.data.length;
            this.list[this.first++] = GONE;
        }

        if (this.first >= 512) {
            this.list.splice(0, this.first);
            this.first = 0;
        }
    }

    entries(): Entry[] {
        return this.list.slice(this.first);
    }
}

const audio = new Ring();
const video = new Ring();

let aReader: ReadableStreamDefaultReader<any> | null = null;
let aEncoder: AudioEncoder | null = null;
let vReader: ReadableStreamDefaultReader<any> | null = null;
let vEncoder: VideoEncoder | null = null;
let vTrack: MediaStreamTrack | null = null;
let vNext = 0;
let head: Uint8Array | undefined;
let vDesc: Uint8Array | undefined;
let vCodec: "avc" | "vp8" | "vp9" = "vp8";
let vLevel = 0;
let vFormat = "mp4";
let vWidth = 0;
let vHeight = 0;
let channels = 2;
let sampleRate = 48000;
let aAnchor = 0;
let aSkipped = 0;
let vBase = 0;
let vAnchor = 0;
let newestVideo = 0;
let limitUs = 60000000;
let origin = 0;
let token = 0;

const nowUs = () => Math.round((performance.now() - origin) * 1000);

export function isRewinding(): boolean {
    return aReader !== null;
}

export function setRewindSeconds(seconds: number) {
    const s = Number(seconds);
    limitUs = (Number.isFinite(s) ? Math.max(0, s) : 60) * 1000000;
}

function toBytes(desc: AllowSharedBufferSource): Uint8Array {
    const view = ArrayBuffer.isView(desc)
        ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
        : new Uint8Array(desc);
    return view.slice();
}

function avcLevel(width: number, height: number, fps: number, kbps: number): string {
    const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
    const rate = mbs * fps;
    return (AVC_LEVELS.find(l => mbs <= l[1] && rate <= l[2] && kbps <= l[3]) ?? AVC_LEVELS[AVC_LEVELS.length - 1])[0];
}

function vp9Level(width: number, height: number, fps: number): string {
    const px = width * height;
    const rate = px * fps;
    return (VP9_LEVELS.find(l => px <= l[1] && rate <= l[2]) ?? VP9_LEVELS[VP9_LEVELS.length - 1])[0];
}

function onAudioPacket(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) {
    if (!aReader) return;

    const desc = meta?.decoderConfig?.description;
    if (desc && !head) head = toBytes(desc);

    const dur = chunk.duration ?? 20000;
    audio.push(chunk, chunk.timestamp + aSkipped, dur, true);

    if (limitUs > 0) audio.trim(e => audio.total - e.dur > limitUs + (vReader ? KEEP_US : 0));
}

function onVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) {
    if (!vReader) return;

    const desc = meta?.decoderConfig?.description;
    if (desc && !vDesc) vDesc = toBytes(desc);

    const time = chunk.timestamp - vBase;
    video.push(chunk, time, 0, chunk.type === "key");
    newestVideo = time;

    video.trim(e => video.bytes > MAX_VIDEO_BYTES || (limitUs > 0 && newestVideo - e.time > limitUs + KEEP_US));
    if (limitUs === 0) audio.trim(e => aAnchor + e.time + e.dur < vAnchor + video.list[video.first].time);
}

function failRewind(my: number, cfg: ReplayConfig) {
    if (my !== token) return;
    stopRewind();
    cfg.onFail();
}

function createAudioEncoder(my: number, rate: number, count: number, cfg: ReplayConfig): AudioEncoder | null {
    try {
        const enc = new AudioEncoder({
            output: onAudioPacket,
            error: () => failRewind(my, cfg)
        });
        enc.configure({ codec: "opus", sampleRate: rate, numberOfChannels: count, bitrate: cfg.kbps * 1000 });
        return enc;
    } catch {
        return null;
    }
}

async function createVideoEncoder(my: number, frame: VideoFrame, cfg: ReplayConfig): Promise<VideoEncoder | null> {
    const width = frame.displayWidth & ~1;
    const height = frame.displayHeight & ~1;
    const base = { width, height, bitrate: cfg.videoKbps * 1000, framerate: cfg.fps, latencyMode: "realtime" };
    const level = avcLevel(width, height, cfg.fps, cfg.videoKbps);
    const avc: any[] = ["6400", "4d00", "4200"].flatMap(profile =>
        ["prefer-hardware", "no-preference"].flatMap(hw =>
            ["constant", "variable"].map(mode => ({
                ...base,
                bitrateMode: mode,
                codec: `avc1.${profile}${level}`,
                avc: { format: "avc" },
                hardwareAcceleration: hw
            }))
        )
    );
    const vp9 = { ...base, bitrateMode: "constant", codec: `vp09.00.${vp9Level(width, height, cfg.fps)}.08` };
    const vp8 = { ...base, bitrateMode: "constant", codec: "vp8" };

    const candidates: any[] = cfg.format === "webm"
        ? [vp8]
        : cfg.format === "mp4" ? [...avc, vp9, vp8] : [...avc, vp8];

    for (; vNext < candidates.length; vNext++) {
        const config = candidates[vNext];
        try {
            if (!(await VideoEncoder.isConfigSupported(config)).supported) continue;

            const enc = new VideoEncoder({
                output: onVideoChunk,
                error: () => {
                    if (my !== token || enc !== vEncoder) return;
                    vNext++;
                    resetVideo();
                }
            });
            enc.configure(config);

            vCodec = config.codec.startsWith("avc") ? "avc" : config.codec.startsWith("vp09") ? "vp9" : "vp8";
            vLevel = vCodec === "vp9" ? Number(config.codec.split(".")[2]) : 0;
            vWidth = width;
            vHeight = height;
            return enc;
        } catch { }
    }

    return null;
}

async function pumpAudio(my: number, rd: ReadableStreamDefaultReader<any>, cfg: ReplayConfig) {
    let enc: AudioEncoder | null = null;
    let samples = new Float32Array(0);
    let block = 0;
    let filled = 0;
    let base = 0;
    let sent = 0;
    let lagUs = Infinity;
    let checkAt = GAP_CHECK_US;
    let dropUs = 0;

    const toUs = (frames: number) => frames * 1000000 / sampleRate;

    const add = (out: AudioEncoder, frames: number, value?: AudioData) => {
        for (let done = 0; done < frames;) {
            const n = Math.min(frames - done, block - filled);
            for (let c = 0; c < channels; c++) {
                const part = samples.subarray(c * block + filled, c * block + filled + n);
                if (value) value.copyTo(part, { planeIndex: c, frameOffset: done, frameCount: n, format: "f32-planar" });
                else part.fill(0);
            }

            done += n;
            filled += n;
            sent += n;
            if (filled < block) continue;

            filled = 0;
            const data = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: block, numberOfChannels: channels, timestamp: Math.round(toUs(sent - block)), data: samples });
            out.encode(data);
            data.close();
        }
    };

    try {
        for (; ;) {
            const { done, value } = await rd.read();
            if (done || !value) break;

            try {
                if (my !== token) return;

                if (!enc) {
                    base = value.timestamp;
                    aAnchor = Infinity;
                    aSkipped = 0;
                    sampleRate = value.sampleRate;
                    channels = value.numberOfChannels;
                    block = sampleRate / 10;
                    samples = new Float32Array(block * channels);
                    enc = createAudioEncoder(my, sampleRate, channels, cfg);
                    if (!enc) break;
                    aEncoder = enc;
                }

                const at = value.timestamp - base;
                aAnchor = Math.min(aAnchor, nowUs() - at);
                lagUs = Math.min(lagUs, at - aSkipped - toUs(sent));

                if (at >= checkAt) {
                    const lag = lagUs;
                    checkAt = at + GAP_CHECK_US;
                    lagUs = Infinity;
                    dropUs = lag < -GAP_US ? -lag : 0;

                    if (lag > GAP_US) {
                        const fill = Math.min(lag, limitUs > 0 ? limitUs + KEEP_US : MAX_FILL_US);
                        aSkipped += lag - fill;
                        add(enc, Math.round(fill * sampleRate / 1000000));
                    }
                }

                if (dropUs > 0) dropUs -= toUs(value.numberOfFrames);
                else add(enc, value.numberOfFrames, value);
            } finally {
                value.close();
            }
        }
    } catch { }

    failRewind(my, cfg);
}

async function pumpVideo(my: number, rd: ReadableStreamDefaultReader<any>, cfg: ReplayConfig) {
    let started = false;
    let lastKey = 0;

    try {
        for (; ;) {
            const { done, value } = await rd.read();
            if (done || !value) break;

            try {
                if (my !== token) return;

                if (!started) {
                    started = true;
                    vBase = value.timestamp;
                    vAnchor = Infinity;
                }
                vAnchor = Math.min(vAnchor, nowUs() - (value.timestamp - vBase));

                const fresh = !vEncoder;
                if (!vEncoder) {
                    const enc = await createVideoEncoder(my, value, cfg);
                    if (my !== token) {
                        enc?.close();
                        return;
                    }
                    if (!enc) break;
                    vEncoder = enc;
                }

                if (vEncoder.encodeQueueSize > 4) continue;

                const keyFrame = fresh || value.timestamp - lastKey >= KEY_US;
                if (keyFrame) lastKey = value.timestamp;
                vEncoder.encode(value, { keyFrame });
            } finally {
                value.close();
            }
        }
    } catch { }

    if (my === token) dropVideo();
}

function dropVideo() {
    const rd = vReader;
    vReader = null;
    if (rd) rd.cancel().catch(() => { });

    vTrack?.stop();
    vTrack = null;
    resetVideo();
}

function resetVideo() {
    const enc = vEncoder;
    vEncoder = null;
    if (enc && enc.state !== "closed") {
        try {
            enc.close();
        } catch { }
    }

    video.reset();
    vDesc = undefined;
    newestVideo = 0;
}

export function startRewind(cfg: ReplayConfig): boolean {
    stopRewind();

    const track = cfg.audio.getAudioTracks()[0];
    const Processor = (window as any).MediaStreamTrackProcessor;
    if (!track || !Processor || typeof AudioEncoder === "undefined") return false;

    try {
        origin = performance.now();
        vFormat = cfg.format;
        setRewindSeconds(cfg.seconds);
        audio.reset();
        aReader = new Processor({ track, maxBufferSize: 256 }).readable.getReader();

        const my = ++token;
        void pumpAudio(my, aReader!, cfg);

        const videoTrack = cfg.video?.getVideoTracks()[0];
        if (videoTrack && typeof VideoEncoder !== "undefined") {
            vTrack = videoTrack;
            vNext = 0;
            vReader = new Processor({ track: videoTrack, maxBufferSize: 3 }).readable.getReader();
            void pumpVideo(my, vReader!, cfg);
        }

        emitState();
        return true;
    } catch {
        stopRewind();
        return false;
    }
}

export function stopRewind() {
    token++;

    const rd = aReader;
    aReader = null;
    if (rd) rd.cancel().catch(() => { });

    const enc = aEncoder;
    aEncoder = null;
    if (enc && enc.state !== "closed") {
        try {
            enc.close();
        } catch { }
    }

    dropVideo();
    audio.reset();
    head = undefined;

    if (rd) emitState();
}

function buildVideoClip(): ClipResult | null {
    if (!vEncoder || !vWidth || (vCodec === "avc" && !vDesc)) return null;

    const vs = video.entries().map(e => ({ ...e, time: e.time + vAnchor }));
    if (!vs.length) return null;

    const as = audio.entries().map(e => ({ ...e, time: e.time + aAnchor }));
    const last = as[as.length - 1];
    const end = Math.max(vs[vs.length - 1].time, last ? last.time + last.dur : 0);
    const wanted = limitUs > 0 ? end - limitUs : -Infinity;

    let start = -1;
    for (let i = 0; i < vs.length; i++) {
        if (!vs[i].key) continue;
        if (start < 0 || vs[i].time <= wanted) start = i;
        else break;
    }
    if (start < 0) return null;

    const startUs = vs[start].time;
    const videoPackets: MuxPacket[] = vs.slice(start).map(e => ({ data: e.data, time: e.time, key: e.key }));
    const audioPackets: MuxPacket[] = as.filter(e => e.time + e.dur > startUs).map(e => ({ data: e.data, time: e.time, key: true, dur: e.dur }));

    const mp4 = vFormat === "mp4" && vCodec !== "vp8";
    const info = { codec: vCodec, width: vWidth, height: vHeight, description: vDesc, level: vLevel };

    if (mp4) {
        return { blob: muxMp4(info, videoPackets, audioPackets, head, channels, startUs, wanted), ext: "mp4", seconds: (end - Math.max(startUs, wanted)) / 1000000 };
    }

    return {
        blob: muxMatroska(info, videoPackets, audioPackets, head, channels, startUs),
        ext: vCodec === "avc" ? "mkv" : "webm",
        seconds: (end - startUs) / 1000000
    };
}

export async function buildClip(format: "ogg" | "wav"): Promise<ClipResult | null> {
    await Promise.race([aEncoder?.flush().catch(() => { }), new Promise(resolve => setTimeout(resolve, 5000))]);
    if (audio.count === 0) return null;

    const withVideo = buildVideoClip();
    if (withVideo) return withVideo;

    const entries = audio.entries();
    let total = audio.total;
    while (limitUs > 0 && entries.length > 1 && total - entries[0].dur > limitUs) total -= entries.shift()!.dur;

    const list: OpusPacket[] = entries.map(e => ({ data: e.data, duration: e.dur }));
    const seconds = total / 1000000;
    const ogg = muxOggOpus(list, channels, head);

    if (format !== "wav") return { blob: ogg, ext: "ogg", seconds };

    try {
        const ctx = new OfflineAudioContext(2, 1, sampleRate);
        const decoded = await ctx.decodeAudioData(await ogg.arrayBuffer());
        return { blob: makeWav(decoded), ext: "wav", seconds };
    } catch {
        return { blob: ogg, ext: "ogg", seconds };
    }
}