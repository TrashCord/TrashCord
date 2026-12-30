<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:09090d,50:7f1d1d,100:dc2626&height=200&section=header&text=discordLyricsSpotifyStatus&fontSize=46&fontColor=f5f5f5&animation=fadeIn&fontAlignY=38&desc=TrashCord%20version&descAlignY=58&descSize=16&descColor=a3a3a3" width="100%"/>

<br/>

[![TrashCord](https://img.shields.io/badge/TrashCord-dc2626?style=for-the-badge&logo=discord&logoColor=white&labelColor=09090d)](https://github.com/TrashCord/TrashCord)
[![Original](https://img.shields.io/badge/Original-dc2626?style=for-the-badge&logo=github&logoColor=white&labelColor=09090d)](https://github.com/Shiin2ii/discordLyricsSpotifyStatus)
[![Naxiwow](https://img.shields.io/badge/Naxiwow-dc2626?style=for-the-badge&logo=github&logoColor=white&labelColor=09090d)](https://github.com/Naxiwow)

</div>

---

## About

Shows the synced lyrics of the song you are playing on Spotify as your Discord custom status, line by line.

This is the [TrashCord](https://github.com/TrashCord/TrashCord) version by zfrancesck1, based on the fork by [Naxiwow](https://github.com/Naxiwow) of [Shiin2ii/discordLyricsSpotifyStatus](https://github.com/Shiin2ii/discordLyricsSpotifyStatus).

I did **not** write the original plugin. All credit for it goes to [Tona Shiin](https://github.com/Shiin2ii).

---

## What changed in the TrashCord version

- **No polling** - the plugin reacts to Spotify and Discord events. When no music is playing, it has no repeating timers.
- **Native status updates** - the status goes through Discord's own settings, with the REST API only as a fallback.
- **Your status comes back** - your previous custom status, with its emoji and expiry, is restored when the music stops. If you change it while a song is playing, the new one is kept.
- **Automatic expiry** - by default every lyric has an expiry, so Discord can remove it if it closes or crashes during a song. The time is configurable.
- **Leftover cleanup** - a lyric left over from a previous session is removed when Discord connects or the plugin is turned on.
- **Pause while invisible** - no updates while nobody can see your status. The lyrics resume from the right line. Can be turned off.
- **Rotator Suite support** - uses its On-Close status when one is set, lets it continue when it is cycling, and restores your own status when it has no status to show.
- **Custom emoji and separate prefixes** - for lyrics, song titles and instrumental parts.
- **Less memory** - the lyrics of at most 25 songs are kept, and they are cleared when the plugin is turned off.

---

## Already in the earlier fork

<details>
<summary><b>Artist name normalization</b> - lrclib query fix</summary>

<br/>

Spotify sends featured artists as `"Rae Sremmurd, Gucci Mane"` - lrclib stores `"Rae Sremmurd feat. Gucci Mane"`. The original query returned 404 for any track with featured artists.

```diff
+ function primaryArtist(artistName: string): string {
+     return artistName.split(/,|\s+feat\.|\s+ft\./i)[0].trim();
+ }

  const params = new URLSearchParams({
      track_name: trackName,
-     artist_name: artistName,
+     artist_name: primaryArtist(artistName),
  });
```

</details>

<details>
<summary><b>Multi-attempt lyrics fetch</b> - fuzzy search fallback</summary>

<br/>

Original used only `/api/get` (exact match). Now tries three strategies in order:

```diff
- const res = await fetch(`${BASE_URL}/get?track_name=...&artist_name=...&album_name=...`);
- if (res.status === 404) return null;

+ // 1. exact match with primary artist + album
+ // 2. /search fuzzy with primary artist (no album)  
+ // 3. /search fuzzy with track name only
+ for (const { endpoint, params } of attempts) {
+     const res = await fetch(`${BASE_URL}/${endpoint}?${params}`);
+     if (res.status === 404) continue;
+     const data = await res.json();
+     const syncedLyrics = endpoint === "search"
+         ? data.find(r => r?.syncedLyrics)?.syncedLyrics
+         : data?.syncedLyrics;
+     if (syncedLyrics) return syncedLyrics;
+ }
```

</details>

<details>
<summary><b>CSP gate removed</b> - silent blocking fix</summary>

<br/>

Original gated all network access on `VencordNative.csp.isDomainAllowed`. If the domain wasn't pre-approved, lyrics were silently blocked forever - no error, no fallback attempt.

```diff
- const allowed = await VencordNative.csp.isDomainAllowed(url, directives).catch(() => false);
- if (!allowed) {
-     networkAccess = "blocked";
-     return null;  // silent, permanent failure
- }

+ // request override once, then fetch directly
+ // CSP errors are caught and logged - no silent permanent block
+ try {
+     await VencordNative.csp.requestAddOverride(url, directives, "DiscordLyricsSpotifyStatus");
+ } catch { /* VencordNative.csp may not exist in all builds */ }
```

</details>

<details>
<summary><b>Sync offset setting</b> - compensates for status latency</summary>

<br/>

A status update takes a moment to reach other people, so lyrics could look behind the music. `syncOffsetMs` moves the playback position forward before the scheduler starts.

```diff
- scheduler.start(track.progressMs);

+ scheduler.start(track.progressMs + settings.store.syncOffsetMs);
```

</details>

<details>
<summary><b>Fallback format</b> - aesthetic improvement</summary>

<br/>

When no synced lyrics are found, the status shows the song title and artist with `titlePrefix`, or `lyricPrefix` when it is empty.

```diff
- setCustomStatus(`${track.trackName} - ${track.artistName}`);
+ setCustomStatus(`${prefix} ${track.trackName} · ${track.artistName}`);
```

</details>

---

## Settings

| Setting | Type | Default | Description |
|---|---|---|---|
| `lyricPrefix` | string | `🎵` | Prefix before each lyric line. A custom emoji `<:name:id>` must be the whole value |
| `fallbackTrackText` | boolean | `true` | Show the song title when there are no synced lyrics |
| `titlePrefix` | string | `💿` | Prefix for the song title. Empty = use `lyricPrefix` |
| `cleanInstrumentals` | boolean | `true` | Replace `[Instrumental]` / empty lines with the prefix |
| `instrumentalPrefix` | string | empty | Prefix for instrumental parts. Empty = use `lyricPrefix` |
| `clearOnStop` | boolean | `true` | Clear the status when Spotify pauses or the plugin stops |
| `restoreStatusOnStop` | boolean | `true` | Put your previous status back instead of only clearing |
| `clearAfterMs` | select | 30 seconds | When a lyric expires, counted from the end of the song (30 seconds to 24 hours, or never) |
| `pauseWhenInvisible` | boolean | `true` | Pause the lyrics while you are invisible |
| `checkRotatorSuite` | boolean | `true` | Coordinate with Rotator Suite. Does nothing without it |
| `detectAnyStatusRotator` | boolean | `true` | If something else keeps changing your status, only remove the lyric |
| `syncOffsetMs` | slider | `300` | Timing offset in ms (0–1100). Increase it if lyrics appear too late |
| `forceRefreshOnTrackSwitch` | boolean | `true` | Bypass the lyrics cache on song change |
| `debugMode` | boolean | `false` | Detailed console logs |

---

## Installation

The plugin is included in [TrashCord](https://github.com/TrashCord/TrashCord). To build it from source, follow the [Devbuild instructions](https://github.com/TrashCord/TrashCord#-installing-trashcord-devbuild).

To update only this plugin in a source build, replace the `src/userplugins/discordLyricsSpotifyStatus` folder, then:

```bash
pnpm build
```

Restart Discord and enable **DiscordLyricsSpotifyStatus** in the plugin settings.

> First launch may prompt you to allow `lrclib.net` in CSP settings. Accept and restart Discord once.

---

## Credits

- [Tona Shiin](https://github.com/Shiin2ii) - original plugin author
- [Naxiwow](https://github.com/Naxiwow) - earlier Equicord fork
- zfrancesck1 - TrashCord version
- [lrclib.net](https://lrclib.net) - open-source synced lyrics API
- [TrashCord](https://github.com/TrashCord/TrashCord) - the client mod, based on [Equicord](https://github.com/Equicord/Equicord)

---

<div align="center">
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:dc2626,50:7f1d1d,100:09090d&height=120&section=footer" width="100%"/>
</div>
