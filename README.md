# Viewmodel FK Lab

A tiny browser-based animation workbench for first-person viewmodels.

## The problem

Tuning FPS viewmodel animations inside a game is slow: every hand pose, reload stage,
or bolt pull requires editing code, rebuilding, and jumping back into the game to see
if it reads correctly. Full rigging tools are powerful, but heavy for quick FK iteration.

## The idea

This project isolates that workflow into a standalone tool. Load up to four OBJ files,
organize their parts into a lightweight FK hierarchy, scrub a normalized 0–1 timeline,
pose joints directly with a gizmo or sliders, and export a self-contained JSON clip
that the game runtime can apply to its existing nodes.

It was extracted from a browser FPS prototype as a dev-only module: the editor never
ships with the game build.

## Features

- Import up to 4 OBJ files (5 MB per file / 12 MB total), with multiple named objects
- Joint tree built from the imported hierarchy
- Direct FK posing: move, rotate, scale; single or Ctrl/Cmd multi-selection
- Normalized 0–1 timeline with keyframes, add/duplicate/remove, drag markers, playback speed
- Space to play/pause, Delete/Backspace to remove a stage, Ctrl+Z / Ctrl+Shift+Z undo/redo
- Free orbit camera, auto-fit on load, reset camera
- Export/import JSON clips with node hierarchy, rest pose and keyframed transforms

## Input

- The editor starts empty; load up to 4 `.obj` files in the browser (no server upload)
- Multiple named objects inside one OBJ are supported
- Limits: 5 MB per file, 12 MB total, 150k triangles total
- Local development only: an ignored `src/models/entry.ts` exporting
  `createModel(): ImportedModel` can auto-load project models on startup

## Output

```json
{
  "version": 1,
  "clip": "reload",
  "joints": ["root", "weapon", "leftHand"],
  "nodes": [
    {
      "id": "weapon",
      "label": "weapon",
      "parent": "root",
      "rest": { "p": [0, 0, 0], "q": [0, 0, 0, 1], "s": [1, 1, 1] }
    }
  ],
  "keyframes": [
    {
      "time": 0,
      "pose": {
        "weapon": { "p": [0, 0, 0], "q": [0, 0, 0, 1], "s": [1, 1, 1] }
      }
    }
  ]
}
```

The runtime adapter maps node IDs (`weapon`, `leftHand`, `forearm`, `magazine`,
`bolt`, etc.) to the game's existing nodes and interpolates position, quaternion and
scale between keyframes.

## Non-goals

- Not a full DCC / weight-painting / auto-rigging suite
- Not a game engine
- Not bundled into production builds

## Development

```bash
npm install
npm run dev
npm run build
```

## Credits

- Created by Neves.
- Built with Three.js and Vite (MIT).
