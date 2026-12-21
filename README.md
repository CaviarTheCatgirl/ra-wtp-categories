# RA Want to Play – Custom Categories

A userscript that lets you sort your [RetroAchievements](https://retroachievements.org) **Want to Play Games** list into your own categories. You can drag and drop games yourself, or have the script sort them by genre or hub.

> **⚠️ Disclaimer:** This script was written with the help of AI (Claude by Anthropic). I tested it and use it myself, but it may still have bugs. Use it at your own risk.
>
> This is a fan-made tool. It is not affiliated with or endorsed by RetroAchievements.

## Install

1. Install a userscript manager in your browser:
   - [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Firefox, Edge, Safari, Opera)
   - [Violentmonkey](https://violentmonkey.github.io/) (Chrome, Firefox, Edge)
2. Click this link and confirm the install:

   **[➜ Install RA Want to Play – Custom Categories](https://raw.githubusercontent.com/CaviarTheCatgirl/ra-wtp-categories/main/ra-wtp-categories.user.js)**

3. Open your [Want to Play Games list](https://retroachievements.org/game-list/play). The category bar shows up under the filters.

### Updates

Your userscript manager updates the script automatically (usually about once a day). To get an update straight away:
- **Tampermonkey:** Dashboard → *Check for userscript updates*
- **Violentmonkey:** Dashboard → *Check for updates*

> If you installed a version **older than 1.16** from a file, it has no update link and will never update by itself. Install it once more from the link above.

## Features

- **Your own categories:** create, rename, delete and reorder them, and collapse the ones you don't need.
- **Turn categories on/off:** click the eye on a category to hide it from the list. Its button stays in the bar, see-through, so you can turn it back on. This works for every category: yours, *Uncategorized* and auto-sorted ones.
- **Drag & drop:** long-press a game or category, then drag it. A *Move to* panel appears while you drag, so you can drop a game straight into any category or onto the next or previous page.
- **Auto-sort:** sort games by their **Genre** line, their **Misc.** line, or any kind of **hub** (series, developer, perspective …), read from each game's page.
- **Copies:** a game that fits several categories can appear in all of them. One entry is the real one and the others are copies. You choose how copies look.
- **Views:** keep several separate sets of categories (for example "My categories", "By genre", "By series") and switch between them.
- **Whole list at once:** the script loads every page of your list, so all your games are in one place. You can show them as one long list or split them into pages.
- **Colour-coding** for categories made from genres, Misc. entries and hubs.
- **Export / Import** to move your setup to another browser or device.
- **Custom order** toggle: switch back to the site's normal sorting at any time.

## Where your data is stored

Everything is saved **locally in your browser**, inside your userscript manager. Nothing is sent anywhere, and your Want to Play list on RetroAchievements is never changed (except when you remove a game yourself).

Because the data is per browser, use **Settings → Export** and **Import** to copy your setup to another device.

## Feedback & bugs

Open an [issue](https://github.com/CaviarTheCatgirl/ra-wtp-categories/issues).
