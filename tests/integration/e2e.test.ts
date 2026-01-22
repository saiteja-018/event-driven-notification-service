import { beforeAll, describe, expect, it } from '@jest/globals';
import supertest from 'supertest';
import APIService from '../../src/api/index';
import ConsumerService, { startConsumerService } from '../../src/consumer/index';
import { runMigrations } from '../../db/init';
import { getMockProvider } from '../../src/lib/mock-provider';
import { NotificationStatus } from '../../src/lib/notification-repository';
import config from '../../src/config/config';

const BASE_URL = `http://localhost:${config.api.port}`;
type SupertestResponse = supertest.Response;
const client = supertest(BASE_URL);

async function waitForCondition(
  fn: () => Promise<boolean>,
  timeoutMs = 30000,
  intervalMs = 500
): Promise<void> {
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (await fn()) return;
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timeout waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

describe('Integration: end-to-end notification flow', () => {
  let apiService: APIService;
  let consumerStarted = false;
  let consumerService: ConsumerService | null = null;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await runMigrations();

    apiService = new APIService();
    await apiService.start();

    consumerService = await startConsumerService();
    consumerStarted = true;
  }, 120000);

  afterAll(async () => {
    if (consumerService) {
      await consumerService.stop();
    }

    if (apiService) {
      await apiService.stop();
    }
  });

  it('queues and processes a notification end-to-end', async () => {
    const payload = {
      userId: 'int-user-e2e',
      type: 'email',
      message: 'Integration test message',
      recipient: 'int@example.com',
    };

    const sendRes = await client
      .post('/api/notifications/send')
      .set('Content-Type', 'application/json')
      .send(payload)
      .expect(202);

    const correlationId: string = sendRes.body.data.correlationId;
    expect(correlationId).toBeTruthy();

    let finalStatus: NotificationStatus | undefined;

    await waitForCondition(async () => {
      const statusRes = await client
        .get(`/api/notifications/status/${correlationId}`)
        .expect(200);

      finalStatus = statusRes.body.data.status as NotificationStatus;
      return finalStatus !== NotificationStatus.QUEUED;
    }, 40000, 1000);

    expect([
      NotificationStatus.SENT,
      NotificationStatus.FAILED,
      NotificationStatus.CIRCUIT_OPEN,
    ]).toContain(finalStatus);
  }, 60000);

  it('enforces rate limiting per user/type', async () => {
    const userId = `int-user-rate-${Date.now()}`;
    const payload = {
      userId,
      type: 'email',
      message: 'Rate limit test',
      recipient: 'rate@example.com',
    };

    const requests: Array<Promise<SupertestResponse>> = [];
    for (let i = 0; i < 15; i++) {
      requests.push(
        client
          .post('/api/notifications/send')
          .set('Content-Type', 'application/json')
          .send(payload)
      );
    }

    const responses = await Promise.all(requests);
    const statusCodes = responses.map((r: SupertestResponse) => r.status);

    const accepted = statusCodes.filter((c: number) => c === 202).length;
    const limited = statusCodes.filter((c: number) => c === 429).length;

    expect(accepted).toBeGreaterThan(0);
    expect(limited).toBeGreaterThan(0);
  }, 30000);

  it('opens the circuit breaker after repeated provider failures', async () => {
    if (!consumerStarted) {
      return;
    }

    // Force provider to fail for this test
    const provider = getMockProvider();
    provider.setFailureRate(1); // 100% failure

    const userId = `int-user-cb-${Date.now()}`;
    const payload = {
      userId,
      type: 'email',
      message: 'Circuit breaker test',
      recipient: 'cb@example.com',
    };

    // Send enough requests to trip the breaker (threshold default 5)
    const attempts: Array<Promise<SupertestResponse>> = [];
    let lastCorrelationId = '';
    for (let i = 0; i < 6; i++) {
      const req = client
        .post('/api/notifications/send')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(202)
        .then((res: SupertestResponse) => {
          if (res.body?.data?.correlationId) {
            lastCorrelationId = res.body.data.correlationId;
          }
          return res;
        });
      attempts.push(req);
    }
    await Promise.all(attempts);

    let finalStatus: NotificationStatus | undefined;

    await waitForCondition(async () => {
      // Check latest message status
      if (!lastCorrelationId) return false;

      const statusRes = await client
        .get(`/api/notifications/status/${lastCorrelationId}`)
        .catch(() => null);

      if (!statusRes || !statusRes.body?.data) return false;
      finalStatus = statusRes.body.data.status as NotificationStatus;
      return finalStatus === NotificationStatus.CIRCUIT_OPEN;
    }, 40000, 1000);

    expect(finalStatus).toBe(NotificationStatus.CIRCUIT_OPEN);
  }, 60000);
});
