# [<img src="https://github.com/TrashCord/main/blob/main/host/icons/TrashCord_icon.png?raw=true" width="40" align="left" alt="TrashCord">](https://github.com/TrashCord/TrashCord) TrashCord

[![TrashCordInstaller](https://img.shields.io/badge/TrashCordInstaller-grey?style=flat)](https://github.com/TrashCord/TrashCordInstaller)
[![My Discord](https://img.shields.io/discord/981560666915745842?color=768AD4&label=Discord&logo=discord&logoColor=white)](https://discord.gg/WhEJFWxNnX)

> 🖤 **TrashCord** is an underground fork of Equicord & Vencord, built for those who create without limits.
> Inspired by the **TRASH GANG** - design, music, experimentation.
> No censorship, no arbitrary rules: every plugin is welcome, every idea takes shape.

TrashCord is based on [Equicord](https://github.com/Equicord/Equicord), which is itself a fork of [Vencord](https://github.com/Vendicated/Vencord).

---

![TrashCord settings](https://github.com/TrashCord/main/blob/main/host/images/TrashCordSettings.png?raw=true)

All Vencord and Equicord plugins plus custom ones made for TrashCord.
**That’s over 850+ plugins in total**.
Check out the full list in the [`src/plugins`](./src/plugins), [`src/equicordplugins`](./src/equicordplugins) and [`src/userplugins`](./src/userplugins) folders.

## 🩸 Features

- 🕷️ 850+ plugins, including everything from Vencord and Equicord plus TrashCord exclusives
- 📦 Easy to install with the [TrashCordInstaller](https://github.com/TrashCord/TrashCordInstaller)
- 📜 In-app changelog that shows newly added plugins
- 🌐 Browser support through an extension or userscript
- 🎨 Custom CSS and themes
- 🛡️ Blocks Discord analytics out of the box
- 🔄 Optional settings sync between devices

---

## ⬇️ Installation / Uninstallation

### 🪟 Windows

| | X64 | ARM64 |
| :--- | :---: | :---: |
| **GUI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller.exe) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-arm64.exe) |
| **CLI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli.exe) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-arm64.exe) |

### 🍎 macOS

| | Universal | X64 | ARM64 |
| :--- | :---: | :---: | :---: |
| **GUI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller.dmg) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-x64.dmg) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-arm64.dmg) |
| **CLI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-universal) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-x64) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-arm64) |

> ⚠️ **Note for macOS users:** The macOS builds are not signed with an Apple Developer certificate. To open the installer, you must right-click (or Control-click) the app and select **Open**, then click **Open** again in the dialog. Alternatively, run `xattr -dr com.apple.quarantine /Applications/TrashCordInstaller.app` in your Terminal.

The CLI builds are plain binaries, so run `chmod +x <file>` after downloading.

### 🐧 Linux

| | X64 | ARM64 |
| :--- | :---: | :---: |
| **Combined GUI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-arm64) |
| **X11 GUI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-x11) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-x11-arm64) |
| **Wayland GUI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-wayland) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstaller-wayland-arm64) |
| **CLI** | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-linux) | [Download](https://github.com/TrashCord/TrashCordInstaller/releases/latest/download/TrashCordInstallerCli-linux-arm64) |

---

## 🧪 Installing TrashCord Devbuild

<details>
<summary>🔧 Show instructions</summary>

### Dependencies

- [Git](https://git-scm.com/download)
- [Node.js LTS](https://nodejs.org/)

Install `pnpm` (may need to run as admin/root):

```shell
npm i -g pnpm
```

> [!WARNING]
> After this step, close and reopen your terminal and **do not** run any further commands as admin/root. Using elevated privileges **will** mess up your Discord/TrashCord installation and you will most likely have to reinstall.

### Clone the repository

```shell
git clone https://github.com/TrashCord/TrashCord
cd TrashCord
```

### Install dependencies and build

```shell
pnpm install --frozen-lockfile
pnpm build
```

### Inject TrashCord into Discord desktop client

```shell
pnpm inject
```

To un-inject:

```shell
pnpm uninject
```

### For the web (browser extension)

```shell
pnpm buildWeb
```

You'll find the ZIP file in the `dist` folder. Follow your browser’s guide for installing custom extensions. The Firefox ZIP requires Firefox Developer Edition.

</details>

---

## 👁️ Join our Community Server

[![Join Discord](https://img.shields.io/badge/Join%20the%20server-discord.gg%2FWhEJFWxNnX-768AD4?style=flat&logo=discord&logoColor=white)](https://discord.gg/WhEJFWxNnX)

---

## 🖤 Credits

TrashCord exists thanks to the work of many developers. Special thanks to:

- [Vendicated](https://github.com/Vendicated) for [Vencord](https://github.com/Vendicated/Vencord)
- [Equicord](https://github.com/Equicord/Equicord) for the solid base
- [verticalsync](https://github.com/verticalsync) for [Suncord](https://github.com/verticalsync/Suncord), now merged into Equicord
- [Nightcord](https://nightcord.ru/) for the plugins and the community work that inspired and fed this project
- [Testcord](https://git.testcord.dev/testcord-devs/testcord) for the plugins and the community work that inspired and fed this project
- [ImHisako](https://github.com/ImHisako) for [Illegalcord](https://github.com/ImHisako/Illegalcord) - inspiration and code contributions
- [TRASH GANG](https://trash-gang.com) for the underground spirit

### 🧬 Plugin authors

Many plugins in this repository were originally written by other developers and then adapted, reworked, optimized or merged for TrashCord. Original authorship is preserved: every plugin credits its creators through the `authors` field in its own source, and those entries must be kept intact.

If you are an author and your work is missing credit, is credited incorrectly, or you want it removed, open an [Issue](https://github.com/TrashCord/TrashCord/issues) and it will be fixed promptly.

Credit to a project or person does not imply that they endorse or are affiliated with TrashCord.

---

## ⚖️ Disclaimer

Discord is a trademark of Discord Inc., and is mentioned solely for descriptive purposes.
Mentioning it does not imply any affiliation with or endorsement by Discord Inc.

TrashCord is an independently maintained fork of Equicord and Vencord.

### ☠️ Third-party plugins and responsibility

TrashCord includes plugins written by many independent developers, as well as community-contributed plugins whose behavior is determined solely by their authors. The maintainers of TrashCord do not guarantee that any plugin complies with the Terms of Service, Community Guidelines or Developer Policy of Discord Inc. or of any other service.

Some plugins interact with Discord or third-party services in ways that may go beyond what those services permit. Their presence in this repository is not an endorsement and is not encouragement to use them. You are solely responsible for reviewing, enabling and using any plugin, and for the consequences of doing so, including warnings, restrictions, suspension or termination of your account.

TrashCord is provided "as is", without warranty of any kind, express or implied. To the maximum extent permitted by law, the maintainers and contributors are not liable for any damage, data loss, account action or other claim arising from the use of this software.

TrashCord must not be used to harass others, to violate the privacy of others, to commit fraud, or to break the law. Use of any plugin for such purposes is not supported and is entirely the responsibility of the user.

<details>
<summary>🚨 Using TrashCord violates Discord's terms of service</summary>

Client modifications are against Discord's Terms of Service.

There are no known cases of bans for using Vencord/Equicord/TrashCord, but avoid posting screenshots showing the mod in servers that may be hostile to client modifications.

If your account is essential to you and getting disabled would be a disaster for you, you should probably not use any client mods, just to be safe. Also avoid plugins that implement abusive behaviour.

</details>

---

## 🛠️ Development & Contributions

For bug reports, takedown or credit requests, or suggestions, use [Issues](https://github.com/TrashCord/TrashCord/issues).

---

<div align="center">

**TrashCord - code like a vandal, create like an artist.**

</div>
