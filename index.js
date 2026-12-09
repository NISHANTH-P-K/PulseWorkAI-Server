require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const { UPLOADS_DIR, ROLES } = require('./config/constants');
const authRoutes = require('./routes/authRoutes');
const taskRoutes = require('./routes/taskRoutes');
const adminRoutes = require('./routes/adminRoutes');
const errorHandler = require('./middleware/errorMiddleware');
const User = require('./models/User');

const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json());
app.use('/uploads', express.static(UPLOADS_DIR));

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'PulseWorks AI API' });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use((_req, res) => {
  res.status(404).json({ message: 'Endpoint not found' });
});

app.use(errorHandler);

const seedDefaultAdmin = async () => {
  try {
    const existingAdmin = await User.findOne({ role: ROLES.ADMIN });
    if (!existingAdmin) {
      await User.create({
        name: 'Workspace Admin',
        workspaceName: 'PulseWorks HQ',
        email: 'admin@pulseworks.ai',
        password: 'Admin@123',
        role: ROLES.ADMIN,
      });
      console.log('Seeded default admin: admin@pulseworks.ai / Admin@123');
    }
  } catch (err) {
    console.error('Admin seed check failed:', err.message);
  }
};

const PORT = process.env.PORT || 5000;

connectDB().then(async () => {
  await seedDefaultAdmin();
  app.listen(PORT, () => {
    console.log(`PulseWorks AI server running on http://localhost:${PORT}`);
  });
});
