'use strict';

const {
  connectBlobs,
  deleteInput,
  getInput,
  getJob,
  mutateJob,
  verifyToken,
} = require('./job-store');

exports.handler = async event => {
  let request;
  try {
    request = JSON.parse(event.body || '{}');
  } catch {
    return;
  }

  const id = event.queryStringParameters?.jobId || request.jobId;
  const token = event.headers?.['x-audit-token'] ||
    event.headers?.['X-Audit-Token'] ||
    request.jobToken;
  if (!id || !token) {
    console.error('[audit-background] missing job credentials', {
      hasJobId: Boolean(id),
      hasJobToken: Boolean(token),
      isBase64Encoded: Boolean(event.isBase64Encoded),
    });
    return;
  }

  await connectBlobs(event);
  const initial = await getJob(id);
  if (!initial || !verifyToken(initial, token) ||
      ['running', 'complete', 'failed', 'cancelled'].includes(initial.status)) return;

  const input = await getInput(id);
  if (!input) {
    await mutateJob(id, current => ({
      ...current,
      status: 'failed',
      finishedAt: new Date().toISOString(),
      error: {
        code: 'job_input_missing',
        message: 'The audit input is no longer available.',
      },
    }));
    return;
  }

  const shouldCancel = async () => {
    const current = await getJob(id);
    return !current || current.status === 'cancelled';
  };

  const onProgress = async progress => {
    await mutateJob(id, current => {
      if (current.status === 'cancelled') return null;
      return {
        ...current,
        status: 'running',
        progress,
      };
    });
  };

  try {
    await onProgress({
      percent: 5,
      phase: 'starting',
      stage: 'A iniciar a auditoria',
      stageEn: 'Starting the audit',
      currentUrl: input.urls[0],
      device: '—',
      processed: 0,
      total: input.urls.length,
    });

    const { runAudit } = require('./audit-core');
    const result = await runAudit(input, { onProgress, shouldCancel });
    await mutateJob(id, current => {
      if (current.status === 'cancelled') return null;
      return {
        ...current,
        status: 'complete',
        finishedAt: new Date().toISOString(),
        progress: {
          percent: 100,
          phase: 'complete',
          stage: 'Relatório concluído',
          stageEn: 'Report complete',
          currentUrl: '—',
          device: '—',
          processed: input.urls.length,
          total: input.urls.length,
        },
        result,
      };
    });
  } catch (error) {
    if (error.code !== 'cancelled') {
      console.error('[audit-background] audit failed', {
        jobId: id,
        code: error.code || 'audit_failed',
        status: error.status || 500,
        message: error.message || 'Unknown audit error',
        stack: error.stack,
      });
      await mutateJob(id, current => {
        if (current.status === 'cancelled') return null;
        return {
          ...current,
          status: 'failed',
          finishedAt: new Date().toISOString(),
          error: {
            code: error.code || 'audit_failed',
            message: error.message || 'The audit could not be completed.',
            status: error.status || 500,
          },
          progress: {
            ...current.progress,
            phase: 'failed',
            stage: 'Não foi possível concluir a auditoria',
            stageEn: 'The audit could not be completed',
          },
        };
      });
    }
  } finally {
    await deleteInput(id).catch(() => {});
  }
};
