# Playing a browser game

- **Serve it.** Start a local static server in the game's folder (for example `python3 -m http.server 8000`) and open the page from it, so modules and fetches work as they will for players.
- **Drive a real browser.** Playwright or Puppeteer with Chromium. Send input through the page (`page.keyboard.down`, `up` and `press`, `page.mouse`), never by calling the game's functions.
- **Holds and key repeat.** A held key doesn't repeat by itself. To hold one, call `keyboard.down` once, then again about every 33 ms after a 500 ms wait; Playwright marks the later events as repeats. Release with `keyboard.up`.
- **Focus.** A page that Playwright launches keeps believing it has focus, so switching windows fires no blur, and a blur event you dispatch yourself only imitates focus loss. For this check, start Chrome separately under the virtual display with `--remote-debugging-port`, send keys with `xdotool` (see `native-window.md`) and read the state with raw calls over the DevTools port: attaching Playwright to that Chrome turns its focus emulation back on. Move focus to another window mid-hold, release the key there, and come back. If you can only imitate it, say so at hand-over.
- **Window size.** Set the viewport before the page loads, then change it during play with `page.setViewportSize`.
- **State as text.** Turn the state hook on with its switch, such as a URL parameter, then read one console line per event with `page.on('console', ...)`, or a state object the game exposes.
- **Frames.** `page.screenshot` around each check.
- **Repeatable runs.** Seed `Math.random` before the game's scripts run, with `page.addInitScript`, and keep the script of key and mouse events you sent, with their times, so you can send it again after the fix.
- **Sound.** Browsers start audio only after the first input, so press a key or click before listening for it.
