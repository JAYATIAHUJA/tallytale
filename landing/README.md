# Tallytale landing page

Marketing site for Tallytale, built with Vite and React.

- Hero: dreamy illustrated landscape with a large serif headline.
- Below it: bold one-page layout with giant condensed type, a cut-out rider over the title, stats, scene cards, a yellow and pink split panel, quick start and footer.

## Run

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in dist/
npm run preview   # serve the build
```

Fonts (Anton, DM Serif Display, Inter) are bundled through Fontsource, so the page works offline.

## Images

`src/assets/` holds AI-generated images, converted to WebP:

- `hero.webp`: hero landscape
- `rider.webp`: rider cut-out (green background keyed out with ffmpeg)
- `walker.webp`: split-panel photo
