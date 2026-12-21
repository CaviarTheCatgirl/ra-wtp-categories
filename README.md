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

## Updating

Once the script is installed from the link above, it **updates itself**. Your userscript manager checks for a new version on its own, usually once a day, and installs it in the background. Your categories and settings are kept.

To see which version you have, open **Settings** in the category bar. The **About** row at the bottom shows the version and a link back to this page.

### Get an update right away

- **Tampermonkey:** click the Tampermonkey icon in your browser toolbar → **Check for userscript updates**
- **Violentmonkey:** open the dashboard → click the **Check for updates** (refresh) icon

Then reload the RetroAchievements page.

> A new version can take a few minutes to become available after it's published. If the check finds nothing, try again a little later.

### How often it checks

- **Tampermonkey:** Dashboard → **Settings** → *Script Update* → **Check Interval**. Make sure it isn't set to *Never*.
- **Violentmonkey:** Dashboard → **Settings** → *Check for updates every … days*.

### It never updates?

Some older or hand-copied installs point to the wrong place, or don't point anywhere, so they never find an update. This applies if:
- you installed a version **older than 1.16**,
- you installed **1.16.0** (its update link had a placeholder name), or
- you copied the code into a new script by hand.

**Fix:** open the [install link](https://raw.githubusercontent.com/CaviarTheCatgirl/ra-wtp-categories/main/ra-wtp-categories.user.js) once more and click **Update** / **Reinstall**. Your categories stay. Updates are automatic from then on.

Alternatively, in Tampermonkey open the script → its own **Settings** tab → *Updates*. Make sure **Check for updates** is ticked, and that **Update URL** is either empty or the install link above.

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
