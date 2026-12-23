# 🎄 The Great Christmas Heist: GM Assistant

A small local web app that helps two Game Masters run **The Great Christmas Heist**, an office gift-exchange game for about 10–12 players. It has three rounds: unwrap, betray, then a secret finale.

It has two screens that stay in sync live:

| Screen | URL | Who sees it |
| --- | --- | --- |
| **GM Console** | `http://localhost:5173/` | GM 2's laptop only. Runs the game, records every exchange, and holds the secret Heist Deck. |
| **Display** | `http://localhost:5173/display` | The projector or TV. Shows the player ring with current gifts, whose turn it is, card flips, the spin wheel, dice and announcements. |

There's nothing to install (no npm dependencies, no database, no build step) and it needs no internet connection.

> 🤫 **Never show the console on the projector.** It reveals the Heist Deck.

---

## Quick start

Requires **Node.js 18+**.

```bash
git clone <this-repo>
cd christmas-heist
npm start            # or: node server.js
```

The server prints its URLs:

```text
🎄  The Great Christmas Heist is running!
   GM console : http://localhost:5173/
   Display    : http://localhost:5173/display
   On Wi-Fi   : http://192.168.x.x:5173/display
```

- **Port 5173 busy?** The server tries 5174, 5175 and so on automatically. To pick a port yourself, run `PORT=8080 npm start`.
- **Stop it:** press `Ctrl+C`. Your game is not lost (see [Where the data lives](#where-the-data-lives)).

### On game night

1. Open the **GM Console** on the GM laptop.
2. Click **🖥 Open Display**, drag that window onto the projector, and press **F** for fullscreen.
3. Click **🔇 Sound** on the display once. Browsers need a click before they can play audio.
4. To use a smart TV or another laptop as the display, open the **On Wi-Fi** URL on it. It must be on the same network.

---

## How each round works in the console

### Setup

- Type the player names **in clockwise seating order**, one per line. Pass left/right depends on this order.
- **Round 2 cards:** the default uses your **printed cards**. You can switch to the app's own Chaos Deck instead.
- **Heist Deck (Round 3):** each card is a tile you can edit. Switch a card **on** to put it in the random draw. Cards switched off stay available as extras you can pick on the spot.

### Round 1: Acquisition

- Type in the numbers drawn from the bowl, or use the digital draw.
- Go turn by turn and type what each player unwrapped. The display reveals it.

### Round 2: The Betrayal

- Turns go from **#1 up to the last number**, and the table goes round **twice**. A "Lap 2!" screen shows when it goes back to #1.
- Players draw and read your printed cards. For each turn the console shows **⇄ swap with…** and **Done, next player**.
- **More tools** has: two other players swap, pass left/right, rotate three gifts, a shield card, and undo.
- When a shielded player is targeted, the console offers their shield automatically. All shields expire when Round 2 ends.

### Round 3: The Final Heartbreak (secret)

1. The display pretends the game is over ("That's a wrap!") and shows a group photo screen.
2. **😈 Reveal the Heist** plays a siren screen while GM 1 reads the line.
3. **🎡 Spin the bowl** picks a player. Then **🃏 draw a random card**, or **🎯 pick any card on the spot**, including the extras.
4. GM 2 records what the card does, then clicks **Done** for the next draw.

- **5 draws by default.** Change it with − / +. If you draw more times than there are cards, the deck reshuffles.
- No protection applies in Round 3.

### Final

Shows who ends up with which gift, plus fun stats: the most-wanted gift and the most-betrayed player.

---

## Heist Deck (default cards)

**In the random deck:**

| Card | Effect |
| --- | --- |
| ☯️ **Karma Is a B\*tch** | Take back a gift that was stolen from you, from whoever holds it now. The console lists those gifts. |
| 💥 **Collateral Damage** | You and two players you pick rotate your three gifts, in a direction you choose. |
| 🎲 **Roll of Fate** | Roll a die and get X. X random players shuffle their gifts so nobody keeps their own. |
| ⚖️ **The Judge** | Another player becomes the Judge and decides who you swap with. |
| 👕 **SEEK Squad** | Everyone wearing a SEEK T-shirt shuffles their gifts among themselves. |

**Extras (off by default, pick on the spot or switch on in Setup):**

| Card | Effect |
| --- | --- |
| ⚡ **The Override** | Swap with anyone. No protection. |
| 🌟 **Christmas Miracle** | Nothing happens and the game ends immediately. |
| 🛷 **Sleigh Ride** | Everyone passes their gift one seat. |
| 🎭 **The Double Cross** | Force two other players to swap with each other. |
| 🗳️ **Public Vote** | The room points at the best gift, and you swap with its holder. |
| 🥾 **Kick Them While They're Down** | Swap with the most-robbed player. The console finds them. |
| 🦝 **Thief of Thieves** | Swap with the biggest thief of the night. The console finds them. |
| 🎯 **Most Wanted** | Take the most-stolen gift of the night. The console finds it. |
| 🏠 **Finders Keepers** | Take back the gift you unwrapped in Round 1. |
| 🎰 **Gift Roulette** | Spin the wheel and swap with whoever it lands on. |
| ❄️ **Snow Globe** | Every gift in the room is shuffled at random. |
| ⏳ **Time Machine** | Undo the last 3 exchanges. |
| 👑 **The Dictator** | Hand out any three players' gifts however you like. |
| 💼 **Hostile Takeover** | Swap with anyone, then your victim swaps with someone else. |

To change the defaults, edit `DEFAULT_HEIST` in [`public/js/data.js`](public/js/data.js). You can also edit the cards in Setup on the night.

---

## Tools available any time

- **⇄ Swap gifts** (right panel): records an exchange in any phase. It is logged, so **⏪ Undo last** and Karma still work.
- **Board** (right panel): **click a player's name** to fix a typo, or **click a gift** to rename it. The new name updates everywhere, including the exchange log.
- **🧰 Tools:** a spin wheel with custom entries, coin flip, die roll, rock-paper-scissors countdown, and custom announcements. Each one can show on the display.
- **Top bar:** click a phase to jump there and fix the flow. **Clear screen** dismisses whatever is showing on the display.

---

## Where the data lives

There is **no database**.

- **Browser `localStorage`** (key `christmas-heist-state-v1`) on the GM console is the real copy. It is saved on every change, so refreshing or restarting is safe.
- **Server memory** holds only a relay copy that pushes live updates to the displays (Server-Sent Events). It is never written to disk.

As a result:

- Run the console in **one browser on one laptop**, not in incognito mode, and don't clear site data during the game.
- Restarting the server is fine. The console sends its saved state back when it reloads.
- **Reset** in the top bar is the only thing that wipes the game. It offers to keep the names and decks.

---

## Project structure

```text
server.js              Zero-dependency Node server: static files, /api/state, /api/events (SSE)
public/
  index.html           GM Console
  display.html         Projector display
  css/console.css      Console styles
  css/display.css      Display styles
  js/controller.js     Console logic: phases, exchanges, undo, Heist actions, Setup editors
  js/display.js        Display rendering and overlays (cards, wheel, dice, confetti…)
  js/data.js           Game text, Chaos and Heist card definitions, sample names
  js/shared.js         Helpers used by both screens (lookups, stats, Round 2 lap maths)
  js/store.js          Save/load (localStorage + server sync)
  js/wheel.js          Canvas spin wheel
  js/sfx.js            Synthesized sound effects (WebAudio)
  js/util.js           Small utilities (random, shuffle, escape)
```

The app is plain ES modules with no framework and no bundler. Edit a file and refresh.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `EADDRINUSE` / port busy | The server moves to the next free port automatically. Check the URL it prints. |
| Display isn't updating | Check the dot in the bottom-right corner of the display. Make sure the server is running, then refresh the display. |
| No sound | Click **🔇 Sound** on the display once. |
| Changes not showing after `git pull` | Restart the server and hard-refresh both pages. |
| Started a game by mistake | Use **Reset** in the top bar. |
