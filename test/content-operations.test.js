/*
 * Tests for content-operations action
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

const action = require('./../actions/content-operations/index.js');

beforeEach(() => {
  Core.Logger.mockClear();
  mockLoggerInstance.info.mockReset();
  mockLoggerInstance.debug.mockReset();
  mockLoggerInstance.error.mockReset();
  mockLoggerInstance.warn.mockReset();
});

describe('content-operations action', () => {
  test('main should be defined', () => {
    expect(action.main).toBeInstanceOf(Function);
  });

  test('should set logger to use LOG_LEVEL param', async () => {
    // Test with invalid params to trigger quick validation failure
    await action.main({ LOG_LEVEL: 'debug' });
    expect(Core.Logger).toHaveBeenCalledWith('content-operations', { level: 'debug' });
  });

  test('should return 400 if required parameters are missing', async () => {
    const response = await action.main({});
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('Validation errors');
  });

  test('should return 400 if assetId is missing', async () => {
    const response = await action.main({
      url: 'https://aem.example.com/test',
      eventType: 'publish',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('assetId');
  });

  test('should return 400 if url is missing', async () => {
    const response = await action.main({
      assetId: 'test-123',
      eventType: 'publish',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('url');
  });

  test('should return 400 if eventType is missing', async () => {
    const response = await action.main({
      assetId: 'test-123',
      url: 'https://aem.example.com/test',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('eventType');
  });

  test('should return 400 for invalid eventType', async () => {
    const response = await action.main({
      assetId: 'test-123',
      url: 'https://aem.example.com/test',
      eventType: 'invalid-type',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('eventType must be one of');
  });

  test('should return 400 for invalid URL format', async () => {
    const response = await action.main({
      assetId: 'test-123',
      url: 'not-a-valid-url',
      eventType: 'publish',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('url must be a valid');
  });

  test('should return 500 if DB_API_URL is not configured', async () => {
    const originalEnv = process.env.DB_API_URL;
    delete process.env.DB_API_URL;

    const response = await action.main({
      assetId: 'test-123',
      url: 'https://aem.example.com/test',
      eventType: 'publish',
    });

    expect(response.statusCode).toBe(500);
    expect(response.body.error).toContain('Failed to save operation');

    // Restore environment
    if (originalEnv) {
      process.env.DB_API_URL = originalEnv;
    }
  });
});

beforeEach(() => {
  Core.Logger.mockClear();
  mockLoggerInstance.info.mockReset();
  mockLoggerInstance.debug.mockReset();
  mockLoggerInstance.error.mockReset();
  mockLoggerInstance.warn.mockReset();

  // Reset all mocks
  mockValidateParams.mockReset();
  mockSanitizeParams.mockReset();
  mockSaveOperationToDb.mockReset();
  mockUpdateOperationStatus.mockReset();
  mockFetchAssetDetails.mockReset();
  mockTransformAssetForElasticsearch.mockReset();
  mockProcessDocumentByEventType.mockReset();
});

const validParams = {
  assetId: 'asset-123',
  url: 'https://aem.example.com/content/dam/test-asset',
  eventType: 'publish',
};

describe('content-operations action', () => {
  test('main should be defined', () => {
    expect(action.main).toBeInstanceOf(Function);
  });

  test('should set logger to use LOG_LEVEL param', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: false, errors: ['test error'] });

    await action.main({ ...validParams, LOG_LEVEL: 'debug' });

    expect(Core.Logger).toHaveBeenCalledWith('content-operations', { level: 'debug' });
  });

  test('should return 400 if validation fails', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({
      isValid: false,
      errors: ['assetId is required', 'url is required'],
    });

    const response = await action.main({});

    expect(response.statusCode).toBe(400);
    expect(response.body.error).toContain('Validation errors');
  });

  test('should return 500 if database save fails', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockRejectedValue(new Error('DB connection failed'));

    const response = await action.main(validParams);

    expect(response.statusCode).toBe(500);
    expect(response.body.error).toContain('Failed to save operation');
  });

  test('should return 502 if AEM fetch fails', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockResolvedValue({ operationId: 'op-123' });
    mockFetchAssetDetails.mockRejectedValue(new Error('AEM API timeout'));

    const response = await action.main(validParams);

    expect(response.statusCode).toBe(502);
    expect(response.body.error).toContain('Failed to fetch asset from AEM');
    expect(mockUpdateOperationStatus).toHaveBeenCalledWith(
      'op-123',
      expect.objectContaining({ status: 'failed' }),
      expect.anything()
    );
  });

  test('should return 502 if Elasticsearch operation fails', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockResolvedValue({ operationId: 'op-123' });
    mockFetchAssetDetails.mockResolvedValue({ id: 'asset-123', name: 'Test Asset' });
    mockTransformAssetForElasticsearch.mockReturnValue({ id: 'asset-123', name: 'Test Asset' });
    mockProcessDocumentByEventType.mockRejectedValue(new Error('ES cluster unavailable'));

    const response = await action.main(validParams);

    expect(response.statusCode).toBe(502);
    expect(response.body.error).toContain('Elasticsearch operation failed');
    expect(mockUpdateOperationStatus).toHaveBeenCalledWith(
      'op-123',
      expect.objectContaining({ status: 'failed' }),
      expect.anything()
    );
  });

  test('should successfully complete operation for publish event', async () => {
    const mockAssetData = {
      id: 'asset-123',
      name: 'Test Asset',
      path: '/content/dam/test',
    };

    const mockTransformedData = {
      id: 'asset-123',
      name: 'Test Asset',
      path: '/content/dam/test',
      type: 'image/jpeg',
    };

    const mockEsResult = {
      result: 'created',
      _id: 'asset-123',
      _version: 1,
    };

    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockResolvedValue({ operationId: 'op-123' });
    mockFetchAssetDetails.mockResolvedValue(mockAssetData);
    mockTransformAssetForElasticsearch.mockReturnValue(mockTransformedData);
    mockProcessDocumentByEventType.mockResolvedValue(mockEsResult);
    mockUpdateOperationStatus.mockResolvedValue({ operationId: 'op-123', status: 'completed' });

    const response = await action.main(validParams);

    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.operationId).toBe('op-123');
    expect(response.body.assetId).toBe('asset-123');
    expect(response.body.eventType).toBe('publish');
    expect(response.body.details.elasticsearch.result).toBe('created');

    // Verify all steps were called in correct order
    expect(mockSanitizeParams).toHaveBeenCalledWith(validParams);
    expect(mockValidateParams).toHaveBeenCalledWith(validParams);
    expect(mockSaveOperationToDb).toHaveBeenCalledWith(validParams, expect.anything());
    expect(mockFetchAssetDetails).toHaveBeenCalledWith(validParams.url, expect.anything());
    expect(mockTransformAssetForElasticsearch).toHaveBeenCalledWith(mockAssetData);
    expect(mockProcessDocumentByEventType).toHaveBeenCalledWith(
      'publish',
      mockTransformedData,
      expect.anything()
    );
    expect(mockUpdateOperationStatus).toHaveBeenCalledWith(
      'op-123',
      expect.objectContaining({ status: 'completed' }),
      expect.anything()
    );
  });

  test('should handle delete event type', async () => {
    const deleteParams = { ...validParams, eventType: 'delete' };
    const mockEsResult = { result: 'deleted', _id: 'asset-123' };

    mockSanitizeParams.mockReturnValue(deleteParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockResolvedValue({ operationId: 'op-456' });
    mockFetchAssetDetails.mockResolvedValue({ id: 'asset-123' });
    mockTransformAssetForElasticsearch.mockReturnValue({ id: 'asset-123' });
    mockProcessDocumentByEventType.mockResolvedValue(mockEsResult);
    mockUpdateOperationStatus.mockResolvedValue({});

    const response = await action.main(deleteParams);

    expect(response.statusCode).toBe(200);
    expect(response.body.eventType).toBe('delete');
    expect(mockProcessDocumentByEventType).toHaveBeenCalledWith(
      'delete',
      expect.anything(),
      expect.anything()
    );
  });

  test('should continue if final status update fails', async () => {
    mockSanitizeParams.mockReturnValue(validParams);
    mockValidateParams.mockReturnValue({ isValid: true, errors: [] });
    mockSaveOperationToDb.mockResolvedValue({ operationId: 'op-789' });
    mockFetchAssetDetails.mockResolvedValue({ id: 'asset-123' });
    mockTransformAssetForElasticsearch.mockReturnValue({ id: 'asset-123', name: 'Test' });
    mockProcessDocumentByEventType.mockResolvedValue({
      result: 'created',
      _id: 'asset-123',
      _version: 1,
    });
    mockUpdateOperationStatus.mockRejectedValue(new Error('DB write failed'));

    const response = await action.main(validParams);

    // Should still return success even if final status update fails
    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
    expect(mockLoggerInstance.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to update operation status')
    );
  });
});
