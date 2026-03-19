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
  SUCCESS: 'success',
  FAILED: 'failed',
};

module.exports = {
  ACTION,
  STATUS,
};
