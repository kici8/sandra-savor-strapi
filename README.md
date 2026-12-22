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

## 🗂️ Media on Cloudflare R2

Uploads go to the R2 bucket `sandra-savorgnani-media`, under `uploads/`, and are served from `https://media.sandrasavorgnani.it` (`config/plugins.js`). Every file is stored with `Cache-Control: public, max-age=31536000, immutable`: its name is unique, so it never changes.

| Variable | Value |
| --- | --- |
| `R2_BUCKET` | `sandra-savorgnani-media` |
| `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| `R2_PUBLIC_URL` | `https://media.sandrasavorgnani.it` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | An R2 API token with Object Read & Write on that bucket only. Secret: kept only on Railway and in the password manager |

Without `R2_BUCKET`, as in local development, uploads stay in `public/uploads`.

Files uploaded before the move are on Cloudinary. To copy them to R2, set `MOVE_CLOUDINARY_TO_R2=true` on the Strapi service and redeploy: after the server starts, `src/move-cloudinary-files-to-r2.js` copies each file and its formats, then points it at the copy, and logs every step (`Cloudinary → R2: …`). The Cloudinary originals are left untouched, and running it again only touches files still on Cloudinary. Remove the variable when the log says `done`.
