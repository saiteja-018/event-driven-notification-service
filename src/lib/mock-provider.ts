import config from '../config/config.js';
import { getLogger } from './logger.js';

const logger = getLogger('MockProvider');

export interface MockProviderResponse {
  success: boolean;
  messageId?: string;
  error?: string;
}

export class MockExternalProvider {
  private failureRate: number;

  constructor(failureRate: number = config.mockProvider.failureRate) {
    this.failureRate = failureRate;
  }

  /**
   * Simulate sending a notification to an external provider
   * Randomly fails based on configured failure rate
   */
  async send(
    type: string,
    recipient: string,
    message: string,
    correlationId: string
  ): Promise<MockProviderResponse> {
    // Simulate network delay
    await this.simulateDelay();

    // Simulate failure based on configured rate
    if (Math.random() < this.failureRate) {
      const error = this.getRandomError();
      logger.warn(
        { correlationId, type, recipient, error },
        'Mock provider simulated failure'
      );

      throw new Error(`Mock provider error: ${error}`);
    }

    logger.debug(
      { correlationId, type, recipient, messageLength: message.length },
      'Mock provider sent successfully'
    );

    return {
      success: true,
      messageId: `mock-${type}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    };
  }

  /**
   * Get random error message
   */
  private getRandomError(): string {
    const errors = [
      'TIMEOUT',
      'SERVICE_UNAVAILABLE',
      'INVALID_RECIPIENT',
      'RATE_LIMIT_EXCEEDED',
      'AUTHENTICATION_FAILED',
      'INTERNAL_ERROR',
    ];

    return errors[Math.floor(Math.random() * errors.length)];
  }

  /**
   * Simulate network delay (50-500ms)
   */
  private simulateDelay(): Promise<void> {
    const delay = Math.random() * 450 + 50;
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  /**
   * Set failure rate
   */
  setFailureRate(rate: number): void {
    if (rate < 0 || rate > 1) {
      throw new Error('Failure rate must be between 0 and 1');
    }
    this.failureRate = rate;
    logger.info({ failureRate: rate }, 'Mock provider failure rate updated');
  }

  /**
   * Get current failure rate
   */
  getFailureRate(): number {
    return this.failureRate;
  }
}

let provider: MockExternalProvider | null = null;

export function initializeMockProvider(failureRate?: number): MockExternalProvider {
  if (!provider) {
    provider = new MockExternalProvider(failureRate);
  }
  return provider;
}

export function getMockProvider(): MockExternalProvider {
  if (!provider) {
    throw new Error('MockExternalProvider not initialized');
  }
  return provider;
}

export default MockExternalProvider;
