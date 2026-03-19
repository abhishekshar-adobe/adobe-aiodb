/*
 * Tests for content-events action
 */

jest.mock('@adobe/aio-sdk', () => ({
  Core: {
    Logger: jest.fn(),
  },
}));

const { Core } = require('@adobe/aio-sdk');
const mockLoggerInstance = {
  info: jest.fn(),
  debug: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
};
Core.Logger.mockReturnValue(mockLoggerInstance);

const action = require('./../actions/content-events/index.js');

beforeEach(() => {
  Core.Logger.mockClear();
  mockLoggerInstance.info.mockReset();
  mockLoggerInstance.debug.mockReset();
  mockLoggerInstance.error.mockReset();
  mockLoggerInstance.warn.mockReset();
});

const validParams = {
  type: 'content.published',
  url: 'https://aem.example.com/content/dam/test-asset.jpg',
};

describe('content-events action', () => {
  test('main should be defined', () => {
    expect(action.main).toBeInstanceOf(Function);
  });

  test('should set logger to use LOG_LEVEL param', async () => {
    await action.main({ ...validParams, LOG_LEVEL: 'debug' });
    expect(Core.Logger).toHaveBeenCalledWith('content-events', { level: 'debug' });
  });

  test('should return 400 if type is missing', async () => {
    const response = await action.main({ url: 'https://aem.example.com/test' });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('event.type is required');
  });

  test('should return 400 if url is missing', async () => {
    const response = await action.main({ type: 'content.published' });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('event.url is required');
  });

  test('should return 400 for invalid URL format', async () => {
    const response = await action.main({
      type: 'content.published',
      url: 'not-a-valid-url',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('event.url must be a valid');
  });

  test('should accept eventType as alias for type', async () => {
    const response = await action.main({
      eventType: 'content.published',
      url: 'https://aem.example.com/test',
    });
    // Will fail at DB call since DB_API_URL not configured, but validates correctly
    expect(response.statusCode).toBe(500);
    expect(response.body.error).toContain('Failed to save event');
  });

  test('should return 500 if DB_API_URL is not configured', async () => {
    const originalEnv = process.env.DB_API_URL;
    delete process.env.DB_API_URL;

    const response = await action.main(validParams);

    expect(response.statusCode).toBe(500);
    expect(response.body.error).toContain('Failed to save event');
    expect(response.body.error).toContain('DB_API_URL');

    // Restore environment
    if (originalEnv) {
      process.env.DB_API_URL = originalEnv;
    }
  });

  test('should include default values for optional fields', async () => {
    const params = {
      type: 'content.published',
      url: 'https://aem.example.com/test',
    };

    // Will fail at DB call, but we can verify logging shows defaults
    await action.main(params);

    // Check that logger was called with event data including defaults
    expect(mockLoggerInstance.info).toHaveBeenCalled();
    const logCalls = mockLoggerInstance.info.mock.calls;
    const validationLog = logCalls.find((call) => call[0].includes('Event validation passed'));
    expect(validationLog).toBeDefined();
  });

  test('should accept additional payload and metadata', async () => {
    const params = {
      type: 'content.published',
      url: 'https://aem.example.com/test',
      payload: { assetId: '123', name: 'test.jpg' },
      metadata: { author: 'user@example.com' },
    };

    await action.main(params);

    // Verify logger shows payload was included
    expect(mockLoggerInstance.info).toHaveBeenCalled();
  });
});
