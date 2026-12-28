const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();
// Reload trigger v7

const authRoutes = require('./routes/auth');
const subscriptionRoutes = require('./routes/subscriptions');
const vehicleRoutes = require('./routes/vehicles');
const customerRoutes = require('./routes/customers');
const repairRoutes = require('./routes/repairs');
const inventoryRoutes = require('./routes/inventory');
const staffRoutes = require('./routes/staff');
const appointmentRoutes = require('./routes/appointments');
const settingsRoutes = require('./routes/settings');
const superAdminRoutes = require('./routes/superAdmin');
const ownerSecurityRoutes = require('./routes/ownerSecurity');
const materialRequestRoutes = require('./routes/materialRequests');
const trackerRoutes = require('./routes/trackers');
const employeeRoutes = require('./routes/employees');
const attendanceRoutes = require('./routes/attendances');
const leaveRequestRoutes = require('./routes/leaveRequests');
const salaryStructureRoutes = require('./routes/salaryStructures');
const salaryPeriodRoutes = require('./routes/salaryPeriods');
const salaryCalculationRoutes = require('./routes/salaryCalculations');
const salaryPaymentRoutes = require('./routes/salaryPayments');
const payrollAnalyticsRoutes = require('./routes/payrollAnalytics');
const revenueRoutes = require('./routes/revenue');
const invoiceRoutes = require('./routes/invoices');
const paymentAccountRoutes = require('./routes/paymentAccounts');
const bonusRoutes = require('./routes/bonuses');
const financialReportRoutes = require('./routes/financialReports');
const userRoutes = require('./routes/users');
const messageRoutes = require('./routes/messages');
const garageRoutes = require('./routes/garages');
const supportRoutes = require('./routes/support');
const notificationRoutes = require('./routes/notifications');
const expenseRoutes = require('./routes/expenses');
const maintenanceMiddleware = require('./middleware/maintenance');

const { globalErrorHandler } = require('./middleware/errorHandler');

const app = express();

const frontendUrl = process.env.FRONTEND_URL;
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
];

if (frontendUrl) {
  const cleanUrl = frontendUrl.trim().replace(/\/$/, '');
  allowedOrigins.push(cleanUrl);
  if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
    allowedOrigins.push(`https://${cleanUrl}`);
    allowedOrigins.push(`http://${cleanUrl}`);
  }
}

app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (mobile apps, curl, Postman, same-origin)
    if (!origin) return cb(null, true);
    if (process.env.NODE_ENV !== 'production') return cb(null, true);
    
    // Check exact match or check if origin is in allowed origins
    const isAllowed = allowedOrigins.some(allowed => 
      origin === allowed || 
      origin === allowed.replace(/\/$/, '') ||
      allowed.includes(origin) ||
      origin.includes('onrender.com') ||
      origin.includes('vercel.app') ||
      origin.includes('netlify.app')
    );

    if (isAllowed) return cb(null, true);
    console.warn(`[CORS Blocked] Origin: ${origin}. Allowed:`, allowedOrigins);
    // Return true with CORS warning instead of crashing request in production
    return cb(null, true);
  },
  credentials: true
}));

app.use(express.json({ limit: '50mb' })); // Allow large payloads for image receipts

// Serve uploaded message media (audio, images, video) as static files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Platform-wide Maintenance Mode enforcement (allows health, settings, super-admin, and coder tokens)
app.use(maintenanceMiddleware);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/repairs', repairRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/super-admin/security', ownerSecurityRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/material-requests', materialRequestRoutes);
app.use('/api/trackers', trackerRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/attendances', attendanceRoutes);
app.use('/api/leave-requests', leaveRequestRoutes);
app.use('/api/salary-structures', salaryStructureRoutes);
app.use('/api/salary-periods', salaryPeriodRoutes);
app.use('/api/salary-calculations', salaryCalculationRoutes);
app.use('/api/salary-payments', salaryPaymentRoutes);
app.use('/api/payroll-analytics', payrollAnalyticsRoutes);
app.use('/api/revenue', revenueRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/payment-accounts', paymentAccountRoutes);
app.use('/api/bonuses', bonusRoutes);
app.use('/api/financial-reports', financialReportRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/garages', garageRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/expenses', expenseRoutes);

// Global error handler — logs full error server-side, returns safe generic message to client
app.use(globalErrorHandler);

const http = require('http');
const server = http.createServer(app);

// Initialize WebSockets
const initWebsocket = require('./websocket');
initWebsocket(server);

// Share broadcast methods and sendToUser/sendToRole with REST routes
app.set('broadcastTrackerUpdate', server.broadcastTrackerUpdate);
app.set('broadcastNewTracker', server.broadcastNewTracker);
app.set('sendToUser', server.sendToUser);
app.set('sendToRole', server.sendToRole);
app.set('broadcastAll', server.broadcastAll);
app.set('sendToRole', server.sendToRole);

const PORT = process.env.PORT || 5000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Garage API Server running on http://0.0.0.0:${PORT}`);
});
