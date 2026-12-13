'use strict';

const { connectBlobs, getJob, mutateJob, removeJob, verifyToken } = require('./job-store');

function reply(statusCode, body) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function publicJob(job) {
  const {
    tokenHash,
    ...safe
  } = job;
  return safe;
}

exports.handler = async event => {
  if (!['GET', 'DELETE'].includes(event.httpMethod)) {
    return reply(405, { error: 'method_not_allowed' });
  }

  const id = event.queryStringParameters?.jobId;
  const token = event.headers['x-audit-token'] || event.headers['X-Audit-Token'];
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || typeof token !== 'string') {
    return reply(400, { error: 'invalid_job' });
  }

  await connectBlobs(event);
  const job = await getJob(id);
  if (!job || !verifyToken(job, token)) {
    return reply(404, { error: 'job_not_found' });
  }

  if (Date.parse(job.expiresAt) <= Date.now()) {
    await removeJob(id);
    return reply(410, { error: 'job_expired' });
  }

  if (event.httpMethod === 'DELETE') {
    const cancelled = await mutateJob(id, current => {
      if (!verifyToken(current, token) || ['complete', 'failed', 'cancelled'].includes(current.status)) {
        return null;
      }
      return {
        ...current,
        status: 'cancelled',
        finishedAt: new Date().toISOString(),
        progress: {
          ...current.progress,
          phase: 'cancelled',
          stage: 'Auditoria cancelada',
          stageEn: 'Audit cancelled',
        },
      };
    });
    return reply(200, publicJob(cancelled || job));
  }

  return reply(200, publicJob(job));
};
