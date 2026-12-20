# ADR 0020: GitHub Pages as a non-production preview host

- Status: accepted (owner decision, 2026-12-20)
- Issue: #163
- Related: ADR 0011 (production hosting on AWS Lightsail), ADR 0006 (single player in a worker)

## Context

Until the Lightsail go-live (#24) there is no deployed site, and the owner reviews from a phone.
The single-player client is a static bundle (about 20 MB without sourcemaps) that needs no game
server. The repository is public, and the owner approved a public preview URL.

## Decision

1. **GitHub Pages hosts a preview of the single-player client** at
   `https://<owner>.github.io/<repo>/`. It is a preview, not a second production host: the bible's
   hosting decision (Lightsail, ADR 0011) is unchanged, and nothing may depend on the preview.
2. **The base path is a build setting.** `FCH_BASE_PATH` sets Vite's `base` (default `/`). The
   client resolves everything through it: Vite handles bundles, workers, WASM and fonts;
   `resolveAssetUrl` prefixes the root-relative asset manifest URLs (models, textures, audio);
   the Basis transcoder and the Rapier WASM are hashed Vite assets under the base (ADR 0025; the
   Draco decoder is no longer shipped); the router strips and adds the base path. The workflow derives the sub-path from the repository name.
3. **No game server in the preview.** `VITE_MULTIPLAYER=off` makes Host, Join, `/join/{CODE}` and
   seat resumption show "Multiplayer needs the live server" instead of trying to connect.
   Production builds are unchanged (multiplayer on).
4. **Look-dev in the preview.** `VITE_LOOKDEV=on` includes the look-dev scene (#108) at
   `/lookdev`, which until now was dev-only. Outside dev it opens only after the 18+
   confirmation; before that the link shows the menu behind the content warning. Production
   builds leave it out, as before.
5. **Deep links:** every build writes `404.html` as a copy of `index.html`; GitHub Pages serves it
   for unknown paths, so `/join/{CODE}` boots the app (behind the 18+ gate) rather than a
   GitHub 404. Caddy in production keeps its own SPA fallback and ignores the file.
6. **No sourcemaps in the preview** (`FCH_SOURCEMAPS=false`); the workflow fails if any `.map`
   file or `sourceMappingURL` comment reaches the artifact. The production build writes hidden
   sourcemaps to `dist-sourcemaps/`, outside the deployed `dist` (ADR 0025).
7. **Deploys** run from `.github/workflows/preview-pages.yml` on push to `main` and manual runs
   on `main` only (`actions/upload-pages-artifact` + `actions/deploy-pages`, with `pages: write`
   and `id-token: write` on the deploy job alone). Pull requests that touch the client run the
   build and the sub-path smoke test (`pnpm e2e:pages`), so they never depend on Pages. The
   existing CI and deploy workflows are unchanged.

## Consequences

- Anyone can play the latest single-player `main` build. It shows the 18+ content warning first,
  as the real game does.
- A path that ignores the base (a hard-coded `/assets/...`) fails the smoke test, which rejects
  any request outside the base path and any file answered with the HTML fallback.
- Moving the preview elsewhere (or to a custom domain) only changes `FCH_BASE_PATH`.
