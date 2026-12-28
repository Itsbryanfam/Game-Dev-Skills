---
name: release-build
description: Package a game for release. Use when exporting, bundling or uploading a build.
---

# Release build

- Build from a clean checkout, so nothing local ends up in the package.
- Give each release a version number and a short list of what changed.
- Keep the download small: strip debug files and assets the game never loads.
