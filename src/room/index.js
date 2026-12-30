'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { errors } = require('@strapi/utils');
const sharp = require('sharp');
const { renderRoom, LARGEST } = require('./render');

/**
 * Every work with a front picture and its size gets one more: the work hanging
 * in a room, to scale. It's made whenever a work is saved, if something it
 * depends on has changed, and put in `roomImage`.
 */

const WORK = 'api::work.work';
const FILE = 'plugin::upload.file';
const FOLDER = 'plugin::upload.folder';

/** Where these pictures are kept in the Media Library. */
const FOLDER_NAME = 'Ambientazioni';

/** To be raised when the room or the way it's drawn changes: each work gets
 * its new picture the next time it's saved. */
const VERSION = 1;

/** How far the front picture's proportions may be from the size's: a tape
 * measure isn't that precise. */
const TOLERANCE = 0.04;

/** Named after everything they depend on, so that the same one is never made
 * twice. */
const NAME = /^ambientazione-.+-[0-9a-f]{12}\.jpg$/;

const isNil = (value) => value === undefined || value === null;

/** The id of the file a media field is being set to: null for none, undefined
 * if the field isn't being set. */
function mediaId(value) {
  const media = Array.isArray(value) ? (value[0] ?? null) : value;
  return media && typeof media === 'object' ? media.id : media;
}

/** The file as it was uploaded. */
async function read(strapi, file) {
  if (file.url.startsWith('/')) {
    return fs.readFile(path.join(strapi.dirs.static.public, file.url));
  }
  // A file replaced in the Media Library keeps its address, which is cached
  // for a year: its size asks for the new one.
  const response = await fetch(`${file.url}?size=${file.size}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${file.url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function folderId(strapi) {
  const folder =
    (await strapi.db.query(FOLDER).findOne({ where: { name: FOLDER_NAME, parent: null } })) ??
    (await strapi.plugin('upload').service('folder').create({ name: FOLDER_NAME, parent: null }));
  return folder.id;
}

async function upload(strapi, name, buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'room-'));
  try {
    const filepath = path.join(directory, name);
    await fs.writeFile(filepath, buffer);
    const [file] = await strapi
      .plugin('upload')
      .service('upload')
      .upload({
        data: { fileInfo: { name, folder: await folderId(strapi) } },
        files: { filepath, originalFilename: name, mimetype: 'image/jpeg', size: buffer.length },
      });
    return file;
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

const decimal = (number) => String(Math.round(number * 10) / 10).replace('.', ',');

/** Stops the save, saying why, rather than showing a work in the wrong size. */
async function check(image, { width, height }) {
  // As it's seen: photos from a phone are often stored lying on a side.
  const { autoOrient } = await sharp(image).metadata();
  const photo = autoOrient.width / autoOrient.height;
  if (Math.abs(photo / (width / height) - 1) > TOLERANCE) {
    throw new errors.ApplicationError(
      `La foto frontale e le dimensioni non hanno le stesse proporzioni: con una larghezza di ${decimal(width)} cm, ` +
        `la foto fa pensare a un'altezza di circa ${decimal(width / photo)} cm, non ${decimal(height)}. ` +
        'Controlla le misure, e che la foto sia dritta e ritagliata ai bordi dell\'opera. ' +
        'Per salvare senza ambientazione, togli la foto frontale.',
    );
  }
  if (width > LARGEST.width || height > LARGEST.height) {
    throw new errors.ApplicationError(
      `L'opera è troppo grande per la parete dell'ambientazione (al massimo ${LARGEST.width} × ${LARGEST.height} cm). ` +
        'Per salvare senza ambientazione, togli la foto frontale.',
    );
  }
}

/** The id of the picture for a work about to be saved, or null for none. */
async function roomImageFor(strapi, { documentId, data }) {
  // None of these fields is translated: any language's draft has them.
  const saved = documentId
    ? await strapi.db.query(WORK).findOne({
      where: { documentId, publishedAt: null },
      populate: { frontImage: true, dimensions: true },
    })
    : null;

  const frontId = data.frontImage === undefined ? saved?.frontImage?.id : mediaId(data.frontImage);
  const size =
    data.dimensions === undefined
      ? saved?.dimensions
      : data.dimensions && { ...saved?.dimensions, ...data.dimensions };
  const width = Number(size?.width);
  const height = Number(size?.height);
  const depth = Number(size?.depth) || 0;
  const frame = data.frame ?? saved?.frame ?? 'NONE';
  if (isNil(frontId) || !(width > 0) || !(height > 0)) return null;

  const front = await strapi.db.query(FILE).findOne({ where: { id: frontId } });
  if (!front) return null;

  const key = createHash('sha256')
    .update(JSON.stringify([VERSION, front.hash, front.size, width, height, depth, frame]))
    .digest('hex')
    .slice(0, 12);
  const made = await strapi.db.query(FILE).findOne({ where: { name: { $endsWith: `-${key}.jpg` } } });
  if (made) return made.id;

  const started = Date.now();
  try {
    const image = await read(strapi, front);
    await check(image, { width, height });
    const room = await renderRoom({ image, width, height, depth, frame });
    const slug = data.slug || saved?.slug || 'opera';
    const file = await upload(strapi, `ambientazione-${slug}-${key}.jpg`, room);
    strapi.log.info(`Room picture for "${slug}" made in ${Date.now() - started} ms.`);
    return file.id;
  } catch (error) {
    if (error instanceof errors.ApplicationError) throw error;
    strapi.log.error('Room picture failed', error);
    throw new errors.ApplicationError(
      'Non sono riuscito a creare l\'ambientazione. Riprova tra poco, oppure ricarica la foto frontale in JPG. ' +
        'Per salvare senza ambientazione, togli la foto frontale.',
    );
  }
}

/** Deletes the pictures no work has any more, neither in its draft nor in what's
 * online. Before a work is published, never after: until it's built again, the
 * site still shows the picture that work had. */
async function deleteUnused(strapi) {
  const files = await strapi.db.query(FILE).findMany({
    where: {
      name: { $startsWith: 'ambientazione-' },
      // The newest may belong to a work that is just being saved.
      createdAt: { $lt: new Date(Date.now() - 60 * 60 * 1000) },
    },
    populate: { related: true },
  });
  for (const file of files) {
    if (!NAME.test(file.name) || file.related.length > 0) continue;
    await strapi.plugin('upload').service('upload').remove(file);
    strapi.log.info(`Deleted ${file.name}: no work has it any more.`);
  }
}

/** Called once, when Strapi starts. */
function registerRoom(strapi) {
  strapi.documents.use(async (context, next) => {
    if (context.uid !== WORK) return next();
    const { action, params } = context;
    if ((action === 'create' || action === 'update') && params.data) {
      // Whatever comes from the form: this field is only ever set here.
      params.data.roomImage = await roomImageFor(strapi, params);
    }
    if (action === 'publish') {
      await deleteUnused(strapi).catch((error) =>
        strapi.log.warn(`Unused room pictures not deleted: ${error.message}`),
      );
    }
    return next();
  });
}

/** What the new fields are called in the admin panel, and what they're for. */
const FIELDS = {
  frontImage: {
    label: 'Foto frontale',
    description:
      'L\'opera intera, dritta e ritagliata ai bordi. Con larghezza e altezza crea da sola l\'ambientazione. Lasciala vuota se non serve.',
  },
  frame: {
    label: 'Cornice dell\'ambientazione',
    description: 'NONE: nessuna. OAK: rovere. WALNUT: noce.',
  },
  roomImage: {
    label: 'Ambientazione',
    description: 'L\'opera in una stanza, in scala. Si crea al salvataggio, non va caricata a mano.',
    editable: false,
  },
};

/** Labels are kept in the database, not in the schema. Set only while a field
 * has no description, so they can be changed from the admin panel. */
async function labelFields(strapi) {
  const service = strapi.plugin('content-manager').service('content-types');
  const work = service.findContentType(WORK);
  const { uid, ...configuration } = await service.findConfiguration(work);
  let changed = false;
  for (const [name, texts] of Object.entries(FIELDS)) {
    const metadata = configuration.metadatas[name];
    if (!metadata || metadata.edit.description) continue;
    metadata.edit = { ...metadata.edit, ...texts };
    metadata.list = { ...metadata.list, label: texts.label };
    changed = true;
  }
  if (changed) await service.updateConfiguration(work, configuration);
}

module.exports = { registerRoom, labelFields };
