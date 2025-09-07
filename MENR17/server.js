
const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const session = require('express-session');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Session configuration
app.use(session({
  secret: process.env.SESSION_SECRET || 'merac-session-secret-key-2024-secure',
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// Database file path
const DATA_FILE = path.join(__dirname, 'data.json');

// Helper functions
function readData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const data = fs.readFileSync(DATA_FILE, 'utf8');
      return JSON.parse(data);
    }
    return { users: [] };
  } catch (error) {
    console.error('Error reading data:', error);
    return { users: [] };
  }
}

function writeData(data) {
  try {
    // Create backup before writing
    if (fs.existsSync(DATA_FILE)) {
      const backupFile = DATA_FILE + '.backup';
      fs.copyFileSync(DATA_FILE, backupFile);
    }
    
    // Write data atomically
    const tempFile = DATA_FILE + '.tmp';
    fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempFile, DATA_FILE);
    
    console.log('✅ Data saved successfully');
    return true;
  } catch (error) {
    console.error('❌ Error writing data:', error);
    return false;
  }
}

function generateUserId() {
  return Date.now().toString() + Math.random().toString(36).substr(2, 5);
}

function generateReferralCode() {
  return 'MRC' + Math.random().toString(36).substr(2, 6).toUpperCase();
}

// Security questions in Arabic
const SECURITY_QUESTIONS = [
  "ما هو اسم صديقك المفضل؟",
  "ما هو أول نوع سيارة اشتريتها؟",
  "ما هو حيوانك المفضل؟"
];

// Routes

// Serve main page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  try {
    const data = readData();
    res.json({
      success: true,
      status: 'healthy',
      server: 'running',
      database: 'connected',
      users: data.users.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Status page
app.get('/status', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'status.html'));
});

// Registration endpoint
app.post('/api/register', async (req, res) => {
  try {
    console.log('Registration request received');
    console.log('Request body:', JSON.stringify(req.body, null, 2));
    
    const { 
      fullName, 
      email, 
      phone, 
      country, 
      password, 
      confirmPassword,
      referralCode,
      securityAnswers
    } = req.body;

    console.log('Extracted fields:', {
      fullName: fullName || 'MISSING',
      email: email || 'MISSING',
      phone: phone || 'MISSING', 
      country: country || 'MISSING',
      password: password ? 'PRESENT' : 'MISSING',
      confirmPassword: confirmPassword ? 'PRESENT' : 'MISSING',
      securityAnswers: securityAnswers || 'MISSING'
    });

    // More detailed validation
    const missingFields = [];
    if (!fullName || fullName.trim() === '') missingFields.push('الاسم الكامل');
    if (!email || email.trim() === '') missingFields.push('البريد الإلكتروني');
    if (!phone || phone.trim() === '') missingFields.push('رقم الهاتف');
    if (!country || country.trim() === '') missingFields.push('الدولة');
    if (!password || password.trim() === '') missingFields.push('كلمة المرور');
    if (!confirmPassword || confirmPassword.trim() === '') missingFields.push('تأكيد كلمة المرور');

    if (missingFields.length > 0) {
      console.log('Missing fields:', missingFields);
      return res.status(400).json({ 
        success: false, 
        message: `الحقول التالية مطلوبة: ${missingFields.join(', ')}` 
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ 
        success: false, 
        message: 'كلمات المرور غير متطابقة' 
      });
    }

    if (!securityAnswers || securityAnswers.length !== 3) {
      return res.status(400).json({ 
        success: false, 
        message: 'يجب الإجابة على جميع أسئلة الأمان' 
      });
    }

    const data = readData();

    // Check if email already exists
    if (data.users.find(user => user.email === email)) {
      return res.status(400).json({ 
        success: false, 
        message: 'البريد الإلكتروني مسجل بالفعل' 
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // Hash security answers
    const hashedSecurityAnswers = await Promise.all(
      securityAnswers.map(answer => bcrypt.hash(answer.toLowerCase(), 10))
    );

    // Create new user
    const newUser = {
      id: generateUserId(),
      fullName,
      email,
      phone,
      country,
      password: hashedPassword,
      referralCode: generateReferralCode(),
      referredBy: referralCode || null,
      securityAnswers: hashedSecurityAnswers,
      withdrawPassword: hashedPassword, // Default to same as login password
      balance: 0,
      totalDeposits: 0,
      totalWithdrawals: 0,
      activeInvestments: [],
      withdrawalHistory: [],
      depositHistory: [],
      status: 'active',
      registrationDate: new Date().toISOString(),
      lastLogin: null,
      canWithdraw: false, // Users need to make investment first
      withdrawalTimeLeft: null
    };

    data.users.push(newUser);

    if (writeData(data)) {
      res.json({ 
        success: true, 
        message: 'تم تسجيل الحساب بنجاح! يمكنك الآن تسجيل الدخول',
        userId: newUser.id
      });
    } else {
      res.status(500).json({ 
        success: false, 
        message: 'حدث خطأ في حفظ البيانات' 
      });
    }

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'حدث خطأ في الخادم' 
    });
  }
});

// Login endpoint
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ 
        success: false, 
        message: 'البريد الإلكتروني وكلمة المرور مطلوبان' 
      });
    }

    const data = readData();
    const user = data.users.find(u => u.email === email);

    if (!user) {
      return res.status(401).json({ 
        success: false, 
        message: 'بيانات الدخول غير صحيحة' 
      });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      return res.status(401).json({ 
        success: false, 
        message: 'بيانات الدخول غير صحيحة' 
      });
    }

    // Update last login
    user.lastLogin = new Date().toISOString();
    writeData(data);

    // Set session
    req.session.userId = user.id;
    req.session.userEmail = user.email;

    res.json({ 
      success: true, 
      message: 'تم تسجيل الدخول بنجاح',
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        balance: user.balance,
        status: user.status,
        canWithdraw: user.canWithdraw,
        withdrawalTimeLeft: user.withdrawalTimeLeft
      }
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'حدث خطأ في الخادم' 
    });
  }
});

// Get user profile
app.get('/api/profile', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ 
      success: false, 
      message: 'يجب تسجيل الدخول أولاً' 
    });
  }

  const data = readData();
  const user = data.users.find(u => u.id === req.session.userId);

  if (!user) {
    return res.status(404).json({ 
      success: false, 
      message: 'المستخدم غير موجود' 
    });
  }

  res.json({
    success: true,
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      country: user.country,
      balance: user.balance,
      totalDeposits: user.totalDeposits,
      totalWithdrawals: user.totalWithdrawals,
      referralCode: user.referralCode,
      status: user.status,
      canWithdraw: user.canWithdraw,
      withdrawalTimeLeft: user.withdrawalTimeLeft,
      activeInvestments: user.activeInvestments || [],
      withdrawalHistory: user.withdrawalHistory || [],
      depositHistory: user.depositHistory || []
    }
  });
});

// Change withdrawal password
app.post('/api/change-withdraw-password', async (req, res) => {
  try {
    if (!req.session.userId) {
      return res.status(401).json({ 
        success: false, 
        message: 'يجب تسجيل الدخول أولاً' 
      });
    }

    const { securityAnswers, newPassword } = req.body;

    if (!securityAnswers || securityAnswers.length !== 3 || !newPassword) {
      return res.status(400).json({ 
        success: false, 
        message: 'جميع الحقول مطلوبة' 
      });
    }

    const data = readData();
    const user = data.users.find(u => u.id === req.session.userId);

    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: 'المستخدم غير موجود' 
      });
    }

    // Verify security answers
    for (let i = 0; i < 3; i++) {
      const answerMatch = await bcrypt.compare(
        securityAnswers[i].toLowerCase(), 
        user.securityAnswers[i]
      );
      if (!answerMatch) {
        return res.status(401).json({ 
          success: false, 
          message: 'إجابات أسئلة الأمان غير صحيحة' 
        });
      }
    }

    // Update withdrawal password
    user.withdrawPassword = await bcrypt.hash(newPassword, 10);
    writeData(data);

    res.json({ 
      success: true, 
      message: 'تم تغيير كلمة مرور السحب بنجاح' 
    });

  } catch (error) {
    console.error('Change withdraw password error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'حدث خطأ في الخادم' 
    });
  }
});

// Investment endpoint
app.post('/api/invest', (req, res) => {
  try {
    if (!req.session.userId) {
      return res.status(401).json({ 
        success: false, 
        message: 'يجب تسجيل الدخول أولاً' 
      });
    }

    const { planName, amount, txid } = req.body;

    if (!planName || !amount || !txid) {
      return res.status(400).json({ 
        success: false, 
        message: 'جميع الحقول مطلوبة' 
      });
    }

    const data = readData();
    const user = data.users.find(u => u.id === req.session.userId);

    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: 'المستخدم غير موجود' 
      });
    }

    // Create investment record
    const investment = {
      id: generateUserId(),
      planName,
      amount: parseFloat(amount),
      txid,
      status: 'pending',
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() // 30 days
    };

    if (!user.activeInvestments) user.activeInvestments = [];
    if (!user.depositHistory) user.depositHistory = [];

    user.activeInvestments.push(investment);
    user.depositHistory.push({
      ...investment,
      type: 'deposit'
    });

    // Enable withdrawal after first investment
    user.canWithdraw = true;
    user.withdrawalTimeLeft = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours

    writeData(data);

    res.json({ 
      success: true, 
      message: 'تم تسجيل الاستثمار بنجاح. سيتم مراجعته خلال 24 ساعة',
      investment
    });

  } catch (error) {
    console.error('Investment error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'حدث خطأ في الخادم' 
    });
  }
});

// Withdrawal endpoint
app.post('/api/withdraw', async (req, res) => {
  try {
    if (!req.session.userId) {
      return res.status(401).json({ 
        success: false, 
        message: 'يجب تسجيل الدخول أولاً' 
      });
    }

    const { amount, walletAddress, withdrawPassword } = req.body;

    if (!amount || !walletAddress || !withdrawPassword) {
      return res.status(400).json({ 
        success: false, 
        message: 'جميع الحقول مطلوبة' 
      });
    }

    const data = readData();
    const user = data.users.find(u => u.id === req.session.userId);

    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: 'المستخدم غير موجود' 
      });
    }

    // Check if user can withdraw
    if (!user.canWithdraw) {
      return res.status(403).json({ 
        success: false, 
        message: 'يجب القيام باستثمار أولاً لتفعيل خاصية السحب' 
      });
    }

    // Check withdrawal time limit
    if (user.withdrawalTimeLeft && new Date() < new Date(user.withdrawalTimeLeft)) {
      return res.status(403).json({ 
        success: false, 
        message: 'لم يحن وقت السحب بعد. يرجى الانتظار حتى انتهاء المدة المحددة' 
      });
    }

    // Verify withdrawal password
    const passwordMatch = await bcrypt.compare(withdrawPassword, user.withdrawPassword);
    if (!passwordMatch) {
      return res.status(401).json({ 
        success: false, 
        message: 'كلمة مرور السحب غير صحيحة' 
      });
    }

    const withdrawAmount = parseFloat(amount);
    if (withdrawAmount > user.balance) {
      return res.status(400).json({ 
        success: false, 
        message: 'الرصيد غير كافي' 
      });
    }

    // Create withdrawal record
    const withdrawal = {
      id: generateUserId(),
      amount: withdrawAmount,
      walletAddress,
      status: 'pending',
      date: new Date().toISOString(),
      fee: withdrawAmount * 0.02 // 2% fee
    };

    if (!user.withdrawalHistory) user.withdrawalHistory = [];
    user.withdrawalHistory.push(withdrawal);

    // Update balance
    user.balance -= withdrawAmount;
    user.totalWithdrawals = (user.totalWithdrawals || 0) + withdrawAmount;

    // Set next withdrawal time (24 hours)
    user.withdrawalTimeLeft = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    writeData(data);

    res.json({ 
      success: true, 
      message: 'تم تسجيل طلب السحب بنجاح. سيتم المراجعة خلال 24 ساعة',
      withdrawal
    });

  } catch (error) {
    console.error('Withdrawal error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'حدث خطأ في الخادم' 
    });
  }
});

// Get security questions
app.get('/api/security-questions', (req, res) => {
  res.json({
    success: true,
    questions: SECURITY_QUESTIONS
  });
});

// Logout endpoint
app.post('/api/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ 
        success: false, 
        message: 'حدث خطأ في تسجيل الخروج' 
      });
    }
    res.json({ 
      success: true, 
      message: 'تم تسجيل الخروج بنجاح' 
    });
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ 
    success: false, 
    message: 'حدث خطأ في الخادم' 
  });
});

// Initialize data file if it doesn't exist
if (!fs.existsSync(DATA_FILE)) {
  const initialData = { users: [] };
  fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
  console.log('✅ Created initial data.json file');
}

// Start server
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log('🚀 MERAC Server started successfully!');
  console.log(`📍 Server running on: http://0.0.0.0:${PORT}`);
  console.log(`🌐 Access via browser: http://localhost:${PORT}`);
  console.log('✅ All systems ready!');
});

// Handle server errors
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ Port ${PORT} is already in use!`);
    process.exit(1);
  } else {
    console.error('❌ Server error:', err);
  }
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🔄 Shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed successfully');
    process.exit(0);
  });
});
