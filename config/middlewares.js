// The admin shows thumbnails from R2's public domain, and from Cloudinary for
// files not moved yet.
const mediaHosts = ['res.cloudinary.com'];
if (process.env.R2_PUBLIC_URL) mediaHosts.push(new URL(process.env.R2_PUBLIC_URL).host);

module.exports = [
  'strapi::errors',
  {
    name: 'strapi::security',
    config: {
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'connect-src': ["'self'", 'https:'],
          'img-src': ["'self'", 'data:', 'blob:', ...mediaHosts],
          'media-src': ["'self'", 'data:', 'blob:', ...mediaHosts],
          upgradeInsecureRequests: null,
        },
      },
    },
  },
  'strapi::cors',
  'strapi::poweredBy',
  'strapi::logger',
  'strapi::query',
  {
    name: 'strapi::body',
    // Same limit as the upload plugin (config/plugins.js).
    config: { formidable: { maxFileSize: 25 * 1024 * 1024 } },
  },
  'strapi::session',
  'strapi::favicon',
  'strapi::public',
];
