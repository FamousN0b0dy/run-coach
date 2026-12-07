# Run Coach

A free, self-hosted alternative to Runna for half-marathon training. It runs in Safari, you add it to your iPhone home screen, and everything stays on your phone.

## What it does

- **Builds a plan** from your race date, goal time, runs per week (3–5) and current fitness. It has base, build and race-specific phases, a lighter week every fourth week, and a two-week taper.
- **Lets you pick the days.** Each week is a list of sessions you can do whenever suits you.
- **Tracks runs with GPS** and shows a live map, distance, current and average pace, and a voice split every km.
- **Guides you through sessions** with voice cues for every warm-up, rep, recovery and pace change.
- **Adapts the plan to how you run:**
  - Beat your target pace in two hard sessions in a row, and it offers quicker paces.
  - Fall well short of target, or log runs that feel hard, and it offers gentler paces and less distance next week.
  - Miss sessions, and it eases two weeks back to 80% rather than making you cram.
  - Run your easy runs too fast, and it tells you to slow down.
- **Shows each run's route on a map,** with km splits and GPX export.
- **Tracks progress:** planned vs actual distance per week, and a predicted finish time.
- **Backs up and restores** everything to a file. Do this now and then.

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
