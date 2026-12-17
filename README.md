# Midi QOL DAS HUD

*Adapted from [DAS · Combat UI](https://github.com/Darshyne/darsh-dnd-ui) by Darshyne. Not made or endorsed by Darshyne.*

A turn HUD for midi-qol: an action bar, party portraits and an initiative strip, running on midi's action economy,
movement and turn model. What it shows comes from midi: the action, bonus action and reaction, movement left, attacks
left, and why an action is greyed out.

Version 14.20.0 is the first release.

## Requirements

- Foundry VTT 14
- dnd5e 6.1.0 or later
- midi-qol 14.20.0 or later (midi-next)

It conflicts with BG3 Inspired HUD (`bg3-hud-core`), Combat Tracker Dock, Party Monitor Dock (each would be shown
twice) and DAS · Combat UI itself (`darsh-dnd-ui`, the same bar on DAS's engine).

## Installation

In Foundry, *Install Module* and paste the manifest URL:

    https://github.com/tposney/midi-das-hud/releases/download/latest-next-beta/module.json

It is published on the same beta line as midi-qol 14.20 (`latest-next-beta`): Foundry offers its later releases to
those who installed from this URL.

## Choosing it

midi's **Turn HUD** setting has three roles, each chosen separately: the action bar, the party portraits and the turn
order. DAS HUD registers one piece for each (*DAS HUD*, *DAS HUD: party portraits*, *DAS HUD: initiative strip*), and a
piece is shown only while it is chosen there. The bar has a button to switch HUD.

## What it supplies

- **Action bar** (bottom of the screen): tabbed actions (default view, common, class, items, passives, custom) with a
  drag-and-drop layout saved per character, upcast choices for spells, weapon sets, the d20 panel (checks,
  saves, skills), and an end turn button with a movement ring. Pips show the action, bonus action and reaction, and
  any budget another module registers with midi (legendary actions...). An action midi won't allow is greyed out
  with midi's reason in its tooltip.
  - **Weapon sets** are midi's hands: switching sets is midi's switch, with its cost and equipping.
  - **Multiattack**: the cells glow for the attacks midi's open Multiattack allows next and grey for those used.
  - **Click to attack**: an attack used from the bar with no target is primed in midi; the next click on a token makes
    it.
  - Keybindings for the bar's custom cells, the next/previous weapon set, hiding the bar, pinning a tooltip and the
    basic actions (Dash, Disengage, Dodge, Hide, Search, Help, Ready, Escape).
- **Party portraits** (a column at the screen edge): hit points and pips. Hovering a portrait of a character you own
  (the GM: any) opens a roll panel for its checks, saves and skills; its menu (right-click) can whisper
  to its players or mark the player away (AFK, shown on the strip too). Who belongs
  is a world setting (active, owned or assigned characters, with or without companions and summons).
- **Initiative strip** (top of the screen, in combat): the turn order with each combatant's pips, weapon attacks made
  and left in the tooltip, disposition as Foundry's token border colours, and turn, round and end-combat controls.
  While it shows it hides calendar displays at the top of the screen (dnd5e's calendar HUD, Ember's calendar); a
  button swaps back for the combat.
- **Board**: path styles for movement, smooth movement and a camera that follows your token.
- **Interface colours**: built-in themes (BG3, Gothic Mist, Parchment, Shadow Parchment) or your own, saved by name and
  exported or imported as JSON. Each user picks a theme or follows the table's.

Its settings are in midi's Turn HUD settings window, in tabs (Appearance, Action bar, Initiative strip, Party, Board);
a role's tab shows only while DAS HUD fills that role. Most settings are per user and follow the player to any
browser; world settings (what players see of creature hit points and initiative, party membership, locking the bar for
players) are the GM's.

More on midi-next's companion modules: the
[midi-qol wiki](https://github.com/tposney/midi-qol/wiki/midi-next-Companion-Modules).

## Credit

DAS HUD is **[DAS · Combat UI](https://github.com/Darshyne/darsh-dnd-ui)** by **Darshyne**, part of Darshyne's
Automation Suite ([website](https://darshyne.github.io)), adapted to midi-qol. The design, the bar, the party portraits,
the strip and most of the code are Darshyne's work, used under the MIT licence (LICENSE). See NOTICE.md for what
changed.

DAS HUD is not made, maintained or endorsed by Darshyne: report its problems here, not to DAS.


## Releasing

As midi-qol: raise `version` in `package.json` (and `module.json`'s), add the changelog entry, then
`npm run release` (writes `package/module.json` and `package/midi-das-hud-v<version>.zip`), commit `package/`, and
`npm run tag`. The tag starts `.github/workflows/release.yml`: the GitHub release for the version and the
`latest-next-beta` manifest. A line that isn't a beta is also published to foundryvtt.com (the `foundry`
environment's `FOUNDRY_API_TOKEN`).

## Licence

MIT (LICENSE): Darshyne's original copyright and licence, unchanged, with a copyright line added for the changes made for midi-qol.
