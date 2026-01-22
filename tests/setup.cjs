// Test setup - runs before all tests
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../.env.test') });

// Ensure hostnames resolve consistently on Windows environments
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
process.env.RABBITMQ_HOST = process.env.RABBITMQ_HOST || '127.0.0.1';

// Set test timeout to 30 seconds
jest.setTimeout(30000);

// Preserve original console methods
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

beforeAll(() => {
  // Uncomment to silence logs during tests
  // console.log = jest.fn();
  // console.error = jest.fn();
  // console.warn = jest.fn();
});

afterAll(() => {
  console.log = originalLog;
  console.error = originalError;
  console.warn = originalWarn;
});
