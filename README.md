# Hospital Manager

An isometric hospital ward management game (Finnish / English). Keep patients treated in time, keep the ward from collapsing, and climb the Helsinki hospital league.

## Run the game

Requires Node.js 22+.

```bash
npm install
npm run dev
```

Open **http://127.0.0.1:5173**

**Through the workshop proxy (CloudFront):** use `npm run dev:proxy` instead, then open
`https://d1urjb0jdf724q.cloudfront.net/code/ports/5173/` (hard reload: Ctrl+Shift+R).

Only one dev server can run at a time (port 5173).

## URL options

| Option | Effect |
|---|---|
| `?lang=fi` / `?lang=en` | Finnish or English |
| `?seed=42` | Same patients every time |
| `?autostart=1` | Skip the menu |

## Controls

| Key | Action |
|---|---|
| Space | Pause / resume |
| 1 / 2 / 3 | Game speed |
| Esc | Pause menu (save, quit) |
| A | Admit the next patient |
| L | League table |
| Arrows, right-drag | Move the camera |
| Mouse wheel | Zoom |
| F | Fit the ward to the screen |

**Tip:** order supplies early on day 1 and rest tired staff.

## Other commands

```bash
npm test            # tests
npm run build       # production build
npm run smoke       # headless browser check
npm run sim:report -- --seed 1 --days 10   # balance report
```
