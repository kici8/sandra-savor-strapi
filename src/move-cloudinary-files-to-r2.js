'use strict';

/**
 * Copies every file still on Cloudinary to the current upload provider (R2),
 * with its formats, and points the file at the copy. The Cloudinary
 * originals stay untouched, so a failed or partial run loses nothing.
 *
 * Safe to run more than once: only files whose provider is still
 * "cloudinary" are touched, one at a time.
 */
module.exports = async function moveCloudinaryFilesToR2(strapi) {
  const provider = strapi.plugin('upload').provider;
  const targetProvider = strapi.config.get('plugin::upload.provider');
  if (targetProvider === 'cloudinary') {
    strapi.log.warn('Cloudinary → R2: the upload provider is still Cloudinary, nothing to do.');
    return;
  }

  const files = await strapi.db
    .query('plugin::upload.file')
    .findMany({ where: { provider: 'cloudinary' }, orderBy: { id: 'asc' } });
  strapi.log.info(`Cloudinary → R2: ${files.length} files to move.`);

  // Downloads one stored file (the original or a format) and uploads it
  // under the same name; returns the new URL.
  const copy = async (entry) => {
    const response = await fetch(entry.url);
    if (!response.ok) throw new Error(`download ${response.status}: ${entry.url}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    const file = {
      name: entry.name,
      hash: entry.hash,
      ext: entry.ext,
      mime: entry.mime,
      size: entry.size,
      buffer,
    };
    await provider.upload(file);
    return file.url;
  };

  let moved = 0;
  let failed = 0;
  for (const file of files) {
    try {
      const url = await copy(file);
      let formats = file.formats;
      if (formats) {
        formats = {};
        for (const [name, format] of Object.entries(file.formats)) {
          formats[name] = { ...format, url: await copy(format), provider_metadata: null };
        }
      }
      await strapi.db.query('plugin::upload.file').update({
        where: { id: file.id },
        data: { url, formats, provider: targetProvider, provider_metadata: null },
      });
      moved += 1;
      strapi.log.info(`Cloudinary → R2: ${file.id} ${file.name} → ${url}`);
    } catch (error) {
      failed += 1;
      strapi.log.error(`Cloudinary → R2: ${file.id} ${file.name} failed, left on Cloudinary. ${error.message}`);
    }
  }
  strapi.log.info(`Cloudinary → R2: done, ${moved} moved, ${failed} failed.`);
};
