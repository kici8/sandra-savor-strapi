'use strict';

const { registerRoom, labelFields } = require('./room');

module.exports = {
  register({ strapi }) {
    registerRoom(strapi);
  },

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

    await labelFields(strapi);
  },
};
