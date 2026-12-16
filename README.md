<div align="center">

<img src="public/icon.png" alt="How is Hell" width="96">

# How is Hell

**A Windows desktop panel to manage multiple Discord accounts — voice, Rich Presence, Deep OSINT, live monitoring, backups and more.**

[![Platform](https://img.shields.io/badge/platform-Windows-0ea5e9?style=flat-square&logo=windows&logoColor=white)](#)
[![Electron](https://img.shields.io/badge/Electron-33-47848f?style=flat-square&logo=electron&logoColor=white)](#)
[![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](#)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white)](#)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

</div>

## Screenshots

| Overview | Deep OSINT — IP Lookup |
|:--:|:--:|
| ![Overview](docs/screenshots/overview.png) | ![Deep OSINT IP lookup](docs/screenshots/deep-osint-ip.png) |
| **Account Control** | **Rich Presence** |
| ![Account control](docs/screenshots/controle-exercito.png) | ![Rich Presence](docs/screenshots/rich-presence.png) |

<p align="center">
  <img src="docs/screenshots/configuracoes.png" alt="Themes and appearance" width="720">
  <br>
  <sub>Themes, card styles and appearance settings</sub>
</p>

## Features

| Area | Highlights |
|:--|:--|
| **Overview** | Connection status, loaded accounts, friends and servers counters, running tasks, quick actions and recent activity. |
| **Account Control** | Account cards with live status, safety mode, mass sync of status/activity, mass actions, multi-account voice and separate token accounts kept out of the main panel. |
| **Profile** | Public account data, avatar, banner, badges and subscription info, with live updates in the background. |
| **Voice** | Multi-account voice sessions with DAVE/E2EE support, join/leave call, audio playback across several accounts, per-account connect and disconnect. |
| **Messages & Cleanup** | Tools to clear DMs, close open DMs, clear friend DMs, package cleanup and related maintenance actions. |
| **Server Tools** | Server cloning with source/destination preview and proxies, icon scraper with HTTPS webhook delivery, friend/server cleanup. |
| **Deep OSINT** | Public profile dossier, avatar timeline, indexed messages, social and invite lookup, IP/domain lookup (IPv4/IPv6/DNS, ASN, flags, map), batch queries, history, archives and tracked targets. |
| **Live Monitoring** | Real-time event feed, sessions, messages, media and per-user views. |
| **Rich Presence** | Custom Discord Rich Presence with application ID, text lines, images, buttons and a live activity card that follows the current page. |
| **Backups & Tasks** | Local backups, task queue with progress and notifications, built-in terminal and analytics. |
| **Interface** | Multiple themes, custom background, flat/glass/bordered cards, font size and bloom controls, command palette (`Ctrl+K`). |

## Tech Stack

- **Desktop:** Electron + electron-builder
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Backend:** Node.js, Express, WebSocket
- **Voice:** `@discordjs/voice` + `@snazzah/davey` (DAVE/E2EE)
- **Presence:** Discord RPC

## Getting Started

Requirements: Windows, Node.js 20+ and npm.

```bash
npm install
npm run dev            # start the Vite dev server
npm run dev:electron   # run the desktop app in development
npm run build          # build the web frontend
npm run build:electron # build the Windows installer and portable app
```

Optional: set `DISCORD_BOT_TOKEN` in the environment to enable bot-backed features without storing a token in the source code.

## Disclaimer

How is Hell is intended for use with accounts you own and for authorized diagnostics only. Automating user accounts may violate Discord's Terms of Service — use it at your own risk.

## License

MIT — see [LICENSE](LICENSE).
