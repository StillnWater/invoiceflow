import dotenv from 'dotenv';

// Load .env BEFORE importing anything that reads env at module scope
// (ESM imports are hoisted, so a dynamic import is required here).
dotenv.config();

const { default: mongoose } = await import('mongoose');
const { default: app } = await import('./src/app.js');

const { runSchedules } = await import("./src/services/recurrence.js");
const { runReminders } = await import('./src/services/reminders.js');
const PORT = process.env.PORT || 3000;

// Connect to DB first, then listen
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    const tick = () => runSchedules().catch(console.error);
    const remind = () => runReminders().catch(console.error);
    remind();
    setInterval(remind, 15 * 60000).unref();
    tick();
    setInterval(tick, 60000).unref();
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });