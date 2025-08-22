# Interactive Blob (React + Three.js + Vite + TypeScript)

Controls (dat.GUI):

- Color: blob material color
- Size: scales the blob radius
- Speed: deformation and rotation speed

Getting started:

1. Install dependencies
   npm install

   # if you prefer pnpm or yarn:

   # pnpm install

   # yarn

2. Start dev server
   npm run dev

3. Open the URL printed in the terminal (Vite will usually open the browser automatically).

Project structure:

- package.json: scripts and deps
- tsconfig.json / tsconfig.node.json: TS configs
- vite.config.ts: Vite + React plugin config
- index.html: App entry HTML
- src/
  - main.tsx: React entry
  - App.tsx: Shell that renders BlobCanvas
  - three/Blob.tsx: Three.js scene + dat.GUI
  - styles.css: Basic page styling

Notes:

- Type errors in editor before installing dependencies are expected (React/Three types missing). After npm install they should resolve.
- If GUI overlaps, you can drag the dat.GUI panel.
