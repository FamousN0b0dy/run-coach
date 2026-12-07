# Run Coach

**iPhone app:** see [`mobile/`](mobile/README.md). It has background GPS, Apple Health, pausing for illness or injury, and strength sessions. The web app below still works too.

A free, self-hosted alternative to Runna for half-marathon training. It runs in Safari, you add it to your iPhone home screen, and everything stays on your phone.

## What it does

**A plan built around you.** A six-step setup asks about:

- your race date and how experienced you are
- whether you're coming back from a break or a niggle
- what you're running now
- any recent race or parkrun time
- your goal: finish strong, or a target time
- how many runs a week you can do, and how long a weekday run can be

From your answers it works out your current fitness. If your goal is beyond what's realistic in the time you have, it tells you before you start.

**How the plan is shaped:**

- **Your experience sets the rest.** It decides how fast your weekly distance grows, how often a lighter week comes round, and how long your longest run gets.
- **New runners start with run/walk.**
- **If you're coming back from a break,** the plan builds slowly and holds off hard sessions for the first three weeks.
- **Weekday runs fit the time you have.**
- **The long run grows evenly** and peaks just before the taper.
- **Your paces get faster gradually,** from today's fitness towards your goal, never faster than is realistic.

**It adapts as you go.** After each run you tap how it felt, and it compares your pace on the hard parts with the target. Then it suggests changes, and nothing changes until you tap "Adjust my plan":

- Beat your targets in hard sessions, and it offers quicker paces.
- A strong run you weren't asked to do counts too, and can also make your paces quicker.
- Struggle, or log runs that feel hard, and it offers gentler paces and a lighter next week.
- If a hard session felt too hard, it offers to make your next one shorter.
- Miss sessions, and it eases two weeks back to 80% instead of making you cram.
- Run easy days too fast, or run far more than planned, and it warns you.

**Check-ins.** Every 3 runs (or 6, or never) a pop-up asks how the plan is fitting your life. You can build up faster or ease off, add a run, drop one, or change how much weekday time you have. Each option shows its effect before you pick it, for example "Longest run rises to 17.4 km (+4)". The app suggests the option that helps most, based on how your recent runs felt and how many sessions you've completed.

**Progression style.** Cautious follows the 2025 single-run research strictly. Standard is the default and is close to Higdon-style plans. Ambitious is for runners who recover well.

**You stay in control.** Any session can be made shorter, swapped for an easy run, or skipped, and every change can be undone.

**Run tracking:**

- **Before you set off:** it waits for a GPS signal, then counts you in with 3-2-1.
- **On the screen:** a live map, distance and pace, plus a bar showing whether you're on target pace.
- **Voice cues:** a split every km, every step of the session, and a nudge if you drift off target.
- **Auto-pause** when you stop on free runs.
- **Hold to finish,** so a tap in your pocket can't end your run.
- **After the run:** a summary with your km splits, a short coach note, and your route on a map.

**Everything else:** a progress page with your predicted finish time, GPX import and export, and backup and restore. All your data stays on your phone.

## How plans are built (and checked)

The plan engine (`plan.js`) follows evidence-based rules. Each rule is listed with its source at the top of the file and in the app under **Plan → How your plan is built**.

`node tools/audit.js` builds plans for 11 different runner profiles, from total beginners to 5-runs-a-week runners, and checks every week against those rules. It also prints each plan next to published benchmarks (Higdon, Pfitzinger) so the comparison can be read side by side.

`node tools/fuzz.js 2000` builds plans for randomly generated runners and checks every rule. It also runs sanity checks: no run over your weekday time limit, no easy run longer than the long run, at most one hard session a week, a taper and a race present, and a warning shown whenever the long run peaks below 16 km. Add `--show 3` to print full plans to read through, or `--case N` to inspect one runner.

## Install on iPhone

1. Open the GitHub Pages link in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open it from the home screen and allow location when asked.

## Running with it on iPhone

- **Keep the app open with the screen on.** iOS stops GPS for web apps when the screen locks or you switch apps. The app keeps the screen awake while you run.
- **Turn the brightness down** to save battery.
- **If iOS closes the app mid-run,** reopen it and tap **Resume it**.
- **Gaps:** if the app was in the background for part of a run, that stretch may be missing or cut short as a straight line.

## Hosting (GitHub Pages)

Settings → Pages → Build and deployment → Source: *Deploy from a branch* → Branch: `main` / `(root)` → Save. The site appears at `https://<username>.github.io/<repo>/` within a minute or two.

## Credits

Maps © OpenStreetMap contributors, drawn with [Leaflet](https://leafletjs.com) (BSD-2, bundled in `vendor/`).
