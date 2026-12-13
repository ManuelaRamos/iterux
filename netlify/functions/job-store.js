'use strict';

const crypto = require('crypto');

const STORE_NAME = 'iterux-audits';
const STORE_REGION = 'eu-central-1';
let blobsModulePromise;
let storePromise;

async function loadBlobsModule() {
  if (!blobsModulePromise) blobsModulePromise = import('@netlify/blobs');
  return blobsModulePromise;
}

async function connectBlobs(event) {
  const { connectLambda } = await loadBlobsModule();
  connectLambda(event);
}

async function getAuditStore() {
  if (!storePromise) {
    const { getStore } = await loadBlobsModule();
    storePromise = getStore(STORE_NAME, { region: STORE_REGION });
  }
  return storePromise;
}

function jobKey(id) {
  return `job:${id}`;
}

function inputKey(id) {
  return `input:${id}`;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function verifyToken(job, token) {
  if (!job || typeof job.tokenHash !== 'string' || typeof token !== 'string') return false;
  const expected = Buffer.from(job.tokenHash, 'hex');
  const actual = Buffer.from(hashToken(token), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

async function getJob(id) {
  const store = await getAuditStore();
  return store.get(jobKey(id), { type: 'json', consistency: 'strong' });
}

async function createJob(job, input) {
  const store = await getAuditStore();
  const created = await store.setJSON(jobKey(job.id), job, { onlyIfNew: true });
  if (!created.modified) throw new Error('job_conflict');
  try {
    await store.setJSON(inputKey(job.id), input, { onlyIfNew: true });
  } catch (error) {
    await store.delete(jobKey(job.id));
    throw error;
  }
}

async function getInput(id) {
  const store = await getAuditStore();
  return store.get(inputKey(id), { type: 'json', consistency: 'strong' });
}

async function deleteInput(id) {
  const store = await getAuditStore();
  await store.delete(inputKey(id));
}

async function mutateJob(id, updater) {
  const store = await getAuditStore();
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await store.getWithMetadata(jobKey(id), {
      type: 'json',
      consistency: 'strong',
    });
    if (!current || !current.data) return null;
    const next = updater(current.data);
    if (!next) return current.data;
    const updated = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    const result = await store.setJSON(jobKey(id), updated, {
      onlyIfMatch: current.etag,
    });
    if (result.modified) return updated;
  }
  throw new Error('job_update_conflict');
}

async function removeJob(id) {
  const store = await getAuditStore();
  await Promise.allSettled([store.delete(jobKey(id)), store.delete(inputKey(id))]);
}

module.exports = {
  connectBlobs,
  createJob,
  deleteInput,
  getInput,
  getJob,
  hashToken,
  mutateJob,
  removeJob,
  verifyToken,
};
