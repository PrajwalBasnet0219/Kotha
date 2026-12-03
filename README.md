# Kotha Studio

Draw a room to scale, stand inside it in 3D, and hand over a buildable plan.

Kotha Studio is a capstone project built during the Gritfeat Solution internship. It turns a
hand-drawn floor plan into a room you can walk through and furnish to scale. The product sells the
**blueprint and a 3D preview** of the space — not furniture, and it does not upload or host plan
photos.

## What is built

- A crafted landing page: blueprint wordmark intro, paper-unfold showcase, scroll-built 3D room.
- Auth for client, designer and admin roles, with role-aware profiles and a photo editor.
- Studio workspace and a per-project blueprint editor:
  - 100 mm grid, 15° snapping, two-point calibration
  - walls, rooms, stairs, doors, windows and a furniture catalogue
  - trim/extend/offset/mirror/copy/rotate/scale/array and a command line
  - object snaps, layers, live dimensions, hatches, blocks, undo/redo
  - multi-floor plans, stacked 3D preview, material estimate
  - SVG / PDF / CSV / JSON export with author watermark
- Live co-op rooms: share a link, see presence and each other's cursors, draw together.
- A publishing pipeline: draft → submit → automated checks → sealed version → review → publish.
- Marketplace, admin review queue, account lifecycle and soft-delete tombstones.
- Background music with fade in/out on the public pages.

## Repository layout

```
kotha-studio/
  client/            React 19 + Vite + TypeScript front end
  server/            Express + TypeScript + Mongoose API and Socket.IO co-op relay
  packages/shared/   Zod schemas and shared types
```

## Run locally

```bash
cd kotha-studio
npm install
npm run dev -w @kotha/client     # http://localhost:5173
```

The API needs MongoDB and a `.env` file. Copy `kotha-studio/.env.example` to
`kotha-studio/.env` and fill in the secrets, then:

```bash
npm run dev -w @kotha/server     # http://localhost:4000
```

## Build and check

```bash
npm run typecheck -w @kotha/client
npm run build -w @kotha/client
npm run typecheck -w @kotha/server
```

## Notes

- The client works offline on localStorage; the API adapter is documented in the server code.
- Admin accounts are provisioned with an invite code; there are no demo accounts.
- Fonts are loaded from Google Fonts at runtime; the app otherwise ships no external assets.

Built by **Prajwal Basnet**, supervised by **Abiral Khadka** at **Gritfeat Solution**.
