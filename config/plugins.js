// Largest file the admin can upload. Also set in config/middlewares.js (strapi::body).
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

module.exports = ({ env }) => ({
  "users-permissions": {
    config: {
      jwtSecret: env("JWT_SECRET"),
    },
  },
  upload: {
    config: {
      sizeLimit: MAX_UPLOAD_BYTES,
      provider: "cloudinary",
      providerOptions: {
        cloud_name: env("CLOUDINARY_NAME"),
        api_key: env("CLOUDINARY_KEY"),
        api_secret: env("CLOUDINARY_SECRET"),
      },
      actionOptions: {
        upload: {},
        delete: {},
      },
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
