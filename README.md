# Strapi example

This example deploys self-hosted version of [Strapi](https://strapi.io/). Internally it uses a PostgreSQL database to store the data.

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new/template/strapi?referralCode=milo)

## ✨ Features

- Strapi
- Postgres

## 💁‍♀️ How to use

- Click the Railway button 👆
- Add the environment variables
  - Without the R2 environment variables (see below), uploads stay on the local disk, which Railway does not keep between deploys.

## 💻 Developing locally

When developing locally this Strapi template will connect to the Postgres server from its public [TCP Proxy](https://docs.railway.app/deploy/exposing-your-app#tcp-proxying)

- Clone the repository locally
- Install the dependencies with `pnpm install` (requires [pnpm](https://pnpm.io/installation), or run `corepack enable` — Node ships Corepack and will use the pinned version from `package.json`)
- Install the Railway CLI, instructions for that can be found [here](https://docs.railway.app/develop/cli#installation)
    - If this is your first time using the CLI make sure to login with `railway login`
- Within the local repository run `railway link` to link the local repository to the Strapi service on Railway
- Start Strapi for development with `railway run pnpm run develop`
    - This command run Strapi in development mode with the service variables available locally
- Open your browser to `http://127.0.0.1:1337/admin`

## 📝 Notes

- After your app is deployed, visit the `/admin` endpoint to create your admin user.
- Railway's filesystem is ephemeral which is why any changes to the filesystem are not persisted between deploys. This is why uploads go to Cloudflare R2.

## 🔍 Preview and site rebuilds

The site (`kici8/sandra-savor-astro`) is static, on Cloudflare Workers.

- **Preview button on works**: configured in `config/admin.js`. It needs two Railway variables:
  - `CLIENT_URL`: the site's address, `https://www.sandrasavorgnani.it`
  - `PREVIEW_SECRET`: the same value as the site's `PREVIEW_SECRET` build variable on Cloudflare
  Without them the button stays off.
- **Rebuild on publish**: a Strapi webhook (Settings › Webhooks) calls the Cloudflare deploy hook on publish, unpublish and delete. The deploy hook URL is a credential: it lives only in that webhook and in the password manager.

## 🖼️ Works in a room, to scale

A work with a front picture (`frontImage`) and its width and height gets a picture of itself hanging in a room, to scale (`roomImage`). It's made when the work is saved, by `src/room/`, with [sharp](https://sharp.pixelplumbing.com) only: one or two seconds, no other service.

- **Front picture**: the whole work, straight on and cropped at its edges. Without one there's no room: leave it empty for the illustrations.
- **Frame** (`frame`): `NONE`, `OAK` or `WALNUT`. A thin strip of wood, whatever the work's size.
- A save is refused, and the panel says why, when the picture's proportions aren't the size's (4% apart at most) or when the work is larger than the wall (160 × 180 cm).
- The same picture is never made twice: its name ends with a code for everything it depends on. The ones no work has any more are deleted when a work is published.
- To change the room or how it's drawn, raise `VERSION` in `src/room/index.js`: each work gets its new picture the next time it's saved.

`wall.jpg` is the empty room and `scene.json` its measures. They were made once, from photos and a 3D scan of the real room; the scripts and the originals are not in this repository, but in Daniele's `ambientazioni/stanza` folder.

## 🗂️ Media on Cloudflare R2

Uploads go to the R2 bucket `sandra-savorgnani-media`, under `uploads/`, and are served from `https://media.sandrasavorgnani.it` (`config/plugins.js`). Every file is stored with `Cache-Control: public, max-age=31536000, immutable`: its name is unique, so it never changes.

| Variable | Value |
| --- | --- |
| `R2_BUCKET` | `sandra-savorgnani-media` |
| `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| `R2_PUBLIC_URL` | `https://media.sandrasavorgnani.it` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | An R2 API token with Object Read & Write on that bucket only. Secret: kept only on Railway and in the password manager |

Without `R2_BUCKET`, as in local development, uploads stay in `public/uploads`.

Until December 2026 uploads went to Cloudinary. All of them were copied to R2 on 22 December 2026 by a one-off script (see the history of `src/move-cloudinary-files-to-r2.js`).
