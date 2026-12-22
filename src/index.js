'use strict';

const moveCloudinaryFilesToR2 = require('./move-cloudinary-files-to-r2');

module.exports = {
  register(/*{ strapi }*/) {},

  /**
   * Runs on every start, so the settings below come back even if someone
   * changes them in the admin panel.
   */
  async bootstrap({ strapi }) {
    // Only the admin panel edits content: nobody can sign up as a site user,
    // so no one outside can get a role that might upload files.
    const store = strapi.store({ type: 'plugin', name: 'users-permissions' });
    const advanced = await store.get({ key: 'advanced' });
    if (advanced && advanced.allow_register) {
      await store.set({ key: 'advanced', value: { ...advanced, allow_register: false } });
      strapi.log.info('Public sign-ups turned off.');
    }

    // One-off: with MOVE_CLOUDINARY_TO_R2=true, copy the files still on
    // Cloudinary to R2 in the background, after the server is up.
    if (process.env.MOVE_CLOUDINARY_TO_R2 === 'true') {
      setImmediate(() => {
        moveCloudinaryFilesToR2(strapi).catch((error) =>
          strapi.log.error(`Cloudinary → R2: stopped. ${error.stack || error}`)
        );
      });
    }
  },
};
