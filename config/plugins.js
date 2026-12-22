// Largest file the admin can upload. Also set in config/middlewares.js (strapi::body).
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

// Every stored file has a unique name, so browsers and Cloudflare may keep it for a year.
const CACHE_CONTROL = "public, max-age=31536000, immutable";

const r2Upload = (env) => ({
  provider: "aws-s3",
  providerOptions: {
    baseUrl: env("R2_PUBLIC_URL"),
    // Every file under /uploads/: Cloudflare's image Sources and the rate
    // limiting rule match this prefix.
    rootPath: "uploads",
    s3Options: {
      endpoint: env("R2_ENDPOINT"),
      region: "auto",
      credentials: {
        accessKeyId: env("R2_ACCESS_KEY_ID"),
        secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
      },
      // R2 does not take the checksums newer AWS SDKs add by default.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // R2 has no ACLs: the bucket is public only through its custom domain.
      params: { Bucket: env("R2_BUCKET"), ACL: undefined },
    },
  },
  actionOptions: {
    upload: { CacheControl: CACHE_CONTROL },
    uploadStream: { CacheControl: CACHE_CONTROL },
    delete: {},
  },
});

module.exports = ({ env }) => ({
  "users-permissions": {
    config: {
      jwtSecret: env("JWT_SECRET"),
    },
  },
  upload: {
    config: {
      sizeLimit: MAX_UPLOAD_BYTES,
      // Uploads go to the R2 bucket, served from the client's own subdomain
      // (R2_PUBLIC_URL). Without R2 settings, as in local development, they
      // stay on disk in public/uploads.
      ...(env("R2_BUCKET") ? r2Upload(env) : { provider: "local" }),
    },
  },
  graphql: {
    config: {
      endpoint: "/graphql",
      shadowCRUD: true,
      // The playground only in local development (`strapi develop`), never on the live server.
      landingPage: () => process.env.NODE_ENV === "development",
      depthLimit: 7,
      amountLimit: 100,
      apolloServer: {
        tracing: false,
        // The site's GraphQL types are generated from the schema (Astro repo, src/lib/graphql).
        introspection: true,
      },
    },
  },
});
