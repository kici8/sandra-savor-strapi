// Section of the site that holds the works, per locale (see the Astro repo, src/lib/i18n.ts).
const WORK_SECTION = { it: 'opere', en: 'works' };

module.exports = ({ env }) => {
  const clientUrl = env('CLIENT_URL');
  const previewSecret = env('PREVIEW_SECRET');

  return {
    auth: {
      secret: env('ADMIN_JWT_SECRET'),
    },
    apiToken: {
      salt: env('API_TOKEN_SALT'),
    },
    transfer: {
      token: {
        salt: env('TRANSFER_TOKEN_SALT'),
      },
    },
    // "Open preview" button on works: loads the site's /preview page, which renders
    // the draft (or redirects to the published page) after checking the secret.
    preview: {
      enabled: Boolean(clientUrl && previewSecret),
      config: {
        allowedOrigins: clientUrl,
        async handler(uid, { documentId, locale, status }) {
          if (uid !== 'api::work.work') return null;
          const loc = WORK_SECTION[locale] ? locale : 'it';
          const document = await strapi
            .documents(uid)
            .findOne({ documentId, locale: loc, status, fields: ['slug'] });
          if (!document?.slug) return null;

          const params = new URLSearchParams({
            secret: previewSecret,
            path: `/${loc}/${WORK_SECTION[loc]}/${document.slug}/`,
            status,
          });
          return `${clientUrl}/preview?${params}`;
        },
      },
    },
  };
};
