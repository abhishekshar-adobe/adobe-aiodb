/*
 * Constants for content event processing
 */

const ACTION = {
  PUBLISH: 'publish',
  UPDATE: 'update',
  DELETE: 'delete',
};

const STATUS = {
  PENDING: 'pending',
  IN_PROCESS: 'in-process',
  SUCCESS: 'success',
  FAILED: 'failed',
};

module.exports = {
  ACTION,
  STATUS,
};
