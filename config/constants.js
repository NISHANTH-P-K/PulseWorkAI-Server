const path = require('path');

module.exports = {
  ROLES: {
    MEMBER: 'member',
    ADMIN: 'admin',
  },
  TASK_STATUSES: ['To do', 'Doing', 'Done'],
  TASK_PRIORITIES: ['Low', 'Medium', 'High', 'Urgent'],
  ALLOWED_MIME_TYPES: ['image/png', 'image/jpeg'],
  MAX_FILE_SIZE: 5 * 1024 * 1024, // 5 MB
  UPLOADS_DIR: path.join(__dirname, '..', 'uploads'),
};
