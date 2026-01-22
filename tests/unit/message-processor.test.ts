import { beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockGetByCorrelationId = jest.fn();
const mockUpdateStatus = jest.fn();
const mockSend = jest.fn();
const mockExecute = jest.fn();

jest.unstable_mockModule('../../src/lib/notification-repository.js', async () => {
  const NotificationStatus = {
    QUEUED: 'QUEUED',
    SENT: 'SENT',
    FAILED: 'FAILED',
    RATE_LIMITED: 'RATE_LIMITED',
    CIRCUIT_OPEN: 'CIRCUIT_OPEN',
  } as const;

  return {
    NotificationStatus,
    getNotificationRepository: () => ({
      getByCorrelationId: mockGetByCorrelationId,
      updateStatus: mockUpdateStatus,
    }),
  };
});

jest.unstable_mockModule('../../src/lib/mock-provider.js', async () => ({
  getMockProvider: () => ({
    send: mockSend,
  }),
}));

jest.unstable_mockModule('../../src/lib/circuit-breaker.js', async () => ({
  CircuitBreaker: jest.fn().mockImplementation(() => ({
    execute: mockExecute,
    getMetrics: jest.fn(),
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let MessageProcessor: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let NotificationStatus: any;

beforeAll(async () => {
  const module = await import('../../src/consumer/services/message-processor.js');
  MessageProcessor = module.MessageProcessor;

  const repoModule = await import('../../src/lib/notification-repository.js');
  NotificationStatus = repoModule.NotificationStatus;
});

describe('MessageProcessor', () => {
  const sampleMessage = {
    correlationId: 'corr-123',
    userId: 'user-1',
    type: 'email',
    recipient: 'user@example.com',
    message: 'hello world',
    timestamp: new Date().toISOString(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockExecute.mockImplementation(async (fn: any) => fn());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockGetByCorrelationId.mockResolvedValue as any)({
      status: NotificationStatus.QUEUED,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockSend.mockResolvedValue as any)({ success: true, messageId: 'msg-1' });
  });

  it('ignores duplicate SENT notifications', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockGetByCorrelationId.mockResolvedValue as any)({ status: NotificationStatus.SENT });

    const processor = new MessageProcessor();
    await processor.process(sampleMessage);

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  it('marks notification as SENT on success', async () => {
    const processor = new MessageProcessor();
    await processor.process(sampleMessage);

    expect(mockSend).toHaveBeenCalledWith(
      sampleMessage.type,
      sampleMessage.recipient,
      sampleMessage.message,
      sampleMessage.correlationId
    );
    expect(mockUpdateStatus).toHaveBeenCalledWith(
      sampleMessage.correlationId,
      NotificationStatus.SENT
    );
  });

  it('marks notification as CIRCUIT_OPEN when breaker is open', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockExecute.mockRejectedValue as any)(new Error('Circuit breaker is OPEN'));

    const processor = new MessageProcessor();

    await expect(processor.process(sampleMessage)).rejects.toThrow('Circuit breaker is OPEN');

    expect(mockUpdateStatus).toHaveBeenCalledWith(
      sampleMessage.correlationId,
      NotificationStatus.CIRCUIT_OPEN,
      'Circuit breaker is open - provider unavailable'
    );
  });

  it('marks notification as FAILED when provider fails', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockExecute.mockImplementation(async (fn: any) => fn());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mockSend.mockRejectedValue as any)(new Error('Mock provider error: TIMEOUT'));

    const processor = new MessageProcessor();

    await expect(processor.process(sampleMessage)).rejects.toThrow('Mock provider error: TIMEOUT');

    expect(mockUpdateStatus).toHaveBeenCalledWith(
      sampleMessage.correlationId,
      NotificationStatus.FAILED,
      'Mock provider error: TIMEOUT'
    );
  });
});
